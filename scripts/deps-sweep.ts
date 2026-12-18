#!/usr/bin/env bun
/**
 * The estate-wide dependency sweep, run by the owner when `ki repo audit` fails DEPS-1 (a dependency has a newer release
 * past the 14-day adoption window) in several repositories at once:
 *
 *   scripts/deps-sweep.ts [--dry-run] [--json] [--ahead-days <n>] [--only <name>]... [--exclude <name>]...
 *   scripts/deps-sweep.ts --due [--only <name>]... [--exclude <name>]...
 *
 * `--due` is the fast check an hourly Orca precheck runs: it audits the checkouts the sweep could act on, several at a
 * time, changes nothing, prints each repository whose DEPS-1 fails, and exits 0 when there is one, 1 when none. A daily
 * sweep alone leaves a dependency red for up to a day after its 14-day window closes; the hourly run takes it at once.
 *
 * For each checkout in the local KI registry that has a `package.json`, one at a time (the machine stays light, and
 * bun's own cache serves the installs):
 *
 * 1. Excluded repositories (the `tn` territory, the FHM sites, Techmedix, the data room, mystory) are left alone.
 * 2. A checkout that is dirty, off `main`, ahead of or diverged from its remote, or mid-rebase/merge is skipped and
 *    named, untouched. One that only trails `origin/main` is fast-forwarded first.
 * 3. `ki repo audit --skill ki-engineering` decides whether DEPS-1 fails, or whether a dependency is within
 *    `--ahead-days` (default 3) of the 14-day adoption window, so the estate never turns red on a date. Neither is
 *    reported as level and nothing runs.
 * 4. Otherwise `bun run ki:deps:update` (never `bun update`, so declared holds in `.ki.toml` stay) runs, then the
 *    repository's own checks: `self:typecheck`, `self:lint`, `self:check`, `typecheck`, `lint`, `check`, `test`, `build`,
 *    whichever its `package.json` declares. Green checks commit the files the update changed, by explicit path, as
 *    `chore(deps): update dependencies`, fast-forward and push. A failing check puts the changed files back and runs
 *    that check on the untouched baseline: only a check that passes without the update is blamed ("update breaks
 *    checks", reverted, nothing left on main); one that is red either way is recorded as `baselineRed` and the update
 *    is committed.
 * 5. The audit runs again and the remaining FAILs other than DEPS-1 are recorded, with any dependency still within
 *    `--ahead-days` of the window. `ki:deps:update` runs under the repository's `bunfig.toml` release age of 14 days, so
 *    it cannot take a release younger than the window: such a dependency is reported as `ahead`, not forced.
 *
 * Each repository has a ten-minute budget, and `tools-ki` itself goes last. `--dry-run` reads and audits but changes
 * nothing. A second run finds the repositories level and does nothing. The exit code is 0 unless a repository failed, so
 * it runs unattended on a schedule.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export interface CommandResult {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

export interface CommandOptions {
  readonly cwd?: string
  /** Kill the command after this many milliseconds; it then fails with code 124. */
  readonly timeoutMs?: number
}

export type Run = (command: readonly string[], options?: CommandOptions) => CommandResult

export interface Options {
  readonly dryRun: boolean
  readonly json: boolean
  readonly only: readonly string[]
  readonly exclude: readonly string[]
  /** A dependency this many days short of the adoption window counts as due. */
  readonly aheadDays: number
  /** Only list the repositories whose DEPS-1 fails (a quick, parallel check); exit 0 when there are any. */
  readonly due: boolean
}

export interface Context {
  readonly run: Run
  readonly log: (line: string) => void
  readonly now: () => number
  /** The `package.json` text of a checkout, or undefined when it has none. */
  readonly readPackage: (path: string) => string | undefined
  /** Milliseconds each repository may take, audits and checks included. */
  readonly budgetMs: number
}

export type Status = 'updated' | 'level' | 'skipped' | 'failed'

export interface Outcome {
  readonly key: string
  readonly status: Status
  readonly reason?: string
  /** Rule ids still failing after the sweep, other than DEPS-1. */
  readonly otherFails: readonly string[]
  /** True when DEPS-1 still fails afterwards (for instance a stale Bun runtime, which moves by hand). */
  readonly deps1Remains?: boolean
  /** Dependencies within `--ahead-days` of the window that `ki:deps:update` cannot yet take. */
  readonly ahead?: readonly string[]
  readonly commit?: string
  /** What the sweep left on main: the commit it pushed, or nothing when it reverted or skipped. */
  readonly onMain?: string
  /** Checks that fail on the untouched baseline as well, so the update is not blamed for them. */
  readonly baselineRed?: readonly string[]
}

interface RegistryEntry {
  readonly key: string
  readonly state: string
}

export const USAGE =
  'usage: scripts/deps-sweep.ts [--dry-run | --due] [--json] [--ahead-days <n>] [--only <name>]... [--exclude <name>]...'
export const DEFAULT_AHEAD_DAYS = 3
export const DEFAULT_EXCLUDES: readonly string[] = [
  'tn-principal',
  'tn-principal-legacy',
  'tn-agent-backpack',
  'apps-uk.me.kris.mystory',
  'apps-uk.co.techmedix.fhm',
  'apps-uk.co.techmedix.preview-fhm',
  'packages-dataroom'
]
export const CHECKS: readonly string[] = [
  'self:typecheck',
  'self:lint',
  'self:check',
  'typecheck',
  'lint',
  'check',
  'test',
  'build'
]
const LOCKFILES = ['bun.lock', 'bun.lockb', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']
const SELF = 'tools-ki'
const BRANCH = 'main'

export class SweepError extends Error {}

export const runProcess: Run = (command, options = {}) => {
  const [program, ...rest] = command
  if (!program) throw new SweepError('empty command')
  const result = spawnSync(program, rest, {
    cwd: options.cwd,
    encoding: 'utf8',
    timeout: options.timeoutMs,
    maxBuffer: 64 * 1024 * 1024
  })
  if (result.error) {
    const timedOut = (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT'
    return { code: timedOut ? 124 : 127, stdout: result.stdout ?? '', stderr: result.error.message }
  }
  return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr }
}

export function parseArgs(argv: readonly string[]): Options {
  let dryRun = false
  let json = false
  let due = false
  const only: string[] = []
  const exclude: string[] = []
  let aheadDays = DEFAULT_AHEAD_DAYS
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index] as string
    if (argument === '--dry-run') dryRun = true
    else if (argument === '--json') json = true
    else if (argument === '--due') due = true
    else if (argument === '--ahead-days') {
      const value = argv[++index] ?? ''
      if (!/^\d+$/.test(value)) throw new SweepError(`--ahead-days needs a whole number of days\n${USAGE}`)
      aheadDays = Number(value)
    } else if (argument === '--only' || argument === '--exclude') {
      const value = argv[++index]
      if (!value || value.startsWith('-')) throw new SweepError(`${argument} needs a repository name\n${USAGE}`)
      ;(argument === '--only' ? only : exclude).push(value)
    } else throw new SweepError(`unknown argument ${argument}\n${USAGE}`)
  }
  return { dryRun, json, only, exclude, aheadDays, due }
}

/** The rule ids of the FAIL findings in `ki repo audit` output, such as `DEPS-1`. */
export function failedRules(output: string): string[] {
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '')
  const rules: string[] = []
  for (const line of plain.split('\n')) {
    const match = /\bfail\s+\[[^\]]*\(([A-Z][A-Z0-9]*-\d+)\)\]/.exec(line)
    if (match?.[1] && !rules.includes(match[1])) rules.push(match[1])
  }
  return rules
}

/**
 * The dependencies the audit's DEPS-1 information lists as inside the adoption window and at least `aheadDays` days old
 * in it, such as `knip 6.50.0 → 6.51.0 (available 13 days)`: within `aheadDays` of becoming a failure.
 */
export function aheadOfWindow(output: string, aheadDays: number): string[] {
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '')
  const ahead: string[] = []
  for (const line of plain.split('\n')) {
    const window = /within the (\d+)-day adoption window: (.*)$/.exec(line)
    if (!window?.[1] || !window[2]) continue
    const days = Number(window[1])
    for (const item of window[2].split(/,\s+(?=\S+ \S+ → )/)) {
      const age = /^(.*?) \(available (\d+) days?\)\s*$/.exec(item.trim())
      if (age?.[1] && Number(age[2]) >= days - aheadDays) ahead.push(age[1])
    }
  }
  return ahead
}

function scriptsOf(packageText: string): Record<string, string> {
  return (JSON.parse(packageText) as { scripts?: Record<string, string> }).scripts ?? {}
}

/** The checks a package declares, in running order. */
export function checksFor(packageText: string): string[] {
  const scripts = scriptsOf(packageText)
  return CHECKS.filter((name) => typeof scripts[name] === 'string')
}

export function hasUpdateScript(packageText: string): boolean {
  return typeof scriptsOf(packageText)['ki:deps:update'] === 'string'
}

function readRegistry(context: Context): RegistryEntry[] {
  const result = context.run(['ki', 'registry', 'list', '--format', 'json'])
  let document: { schema?: string; repositories?: RegistryEntry[] } = {}
  try {
    document = JSON.parse(result.stdout) as typeof document
  } catch {
    // Reported below.
  }
  if (document.schema !== 'ki/registry/v1' || !Array.isArray(document.repositories))
    throw new SweepError(`ki registry list gave no registry document: ${(result.stderr || result.stdout).trim()}`)
  // The JSON report projects GitHub identities, so it leaves local-only repositories out; the text list names every
  // registered checkout, and each one the report missed is swept under its folder name.
  const known = new Set(document.repositories.map((entry) => entry.key))
  const listed = context.run(['ki', 'registry', 'list'])
  const localOnly = (listed.code === 0 ? listed.stdout.split('\n') : [])
    .map((line) => line.trim())
    .filter((line) => line.startsWith('/'))
    .map((line) => basename(line))
    .filter((key) => !known.has(key))
  return [...document.repositories, ...localOnly.map((key) => ({ key, state: 'available' }))]
}

function repositoryPath(context: Context, key: string): string | undefined {
  const result = context.run(['ki', 'repo', 'path', key])
  return result.code === 0 ? result.stdout.trim() : undefined
}

function git(context: Context, path: string, args: readonly string[]): CommandResult {
  return context.run(['git', ...args], { cwd: path })
}

/** Why a checkout cannot take a commit on main, or undefined when it can. A checkout that only trails is fast-forwarded. */
function checkoutProblem(context: Context, path: string, dryRun: boolean): string | undefined {
  const current = git(context, path, ['symbolic-ref', '--short', 'HEAD'])
  if (current.code !== 0 || current.stdout.trim() !== BRANCH) return `not on ${BRANCH}`
  for (const marker of ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
    const where = git(context, path, ['rev-parse', '--path-format=absolute', '--git-path', marker])
    if (where.code === 0 && existsSync(where.stdout.trim()))
      return `mid-work (${marker.replace(/_HEAD$/, '').toLowerCase()} in progress)`
  }
  const status = git(context, path, ['status', '--porcelain', '--untracked-files=no'])
  if (status.code !== 0) return 'git status failed'
  if (status.stdout.trim()) return `dirty (${status.stdout.trim().split('\n').length} changed tracked file(s))`
  if (git(context, path, ['fetch', '--quiet', 'origin']).code !== 0) return 'git fetch failed'
  const counts = git(context, path, ['rev-list', '--left-right', '--count', `HEAD...origin/${BRANCH}`])
  if (counts.code !== 0) return `no origin/${BRANCH}`
  const [ahead, behind] = counts.stdout.trim().split(/\s+/).map(Number)
  if (ahead) return behind ? `diverged from origin/${BRANCH}` : `${ahead} unpushed commit(s)`
  if (behind && !dryRun && git(context, path, ['merge', '--ff-only', '--quiet', `origin/${BRANCH}`]).code !== 0)
    return 'fast-forward failed'
  return undefined
}

interface Audit {
  readonly available: boolean
  /** True when the repository does not declare ki-engineering, so DEPS-1 cannot apply to it. */
  readonly noEngineering?: boolean
  readonly rules: readonly string[]
  readonly ahead: readonly string[]
}

function audit(context: Context, path: string, timeoutMs: number, aheadDays: number): Audit {
  const result = context.run(
    ['ki', 'repo', 'audit', '--skill', 'ki-engineering', '--reporter-levels', 'FAIL,INFO', '--progress', 'never'],
    { cwd: path, timeoutMs }
  )
  const text = `${result.stdout}\n${result.stderr}`
  const rules = failedRules(text)
  // Exit 0 is a pass; a non-zero exit with FAIL findings is a verdict; anything else did not run an audit.
  const noEngineering = /--skill must name one declared resolved skill/.test(text)
  return { available: result.code === 0 || rules.length > 0, noEngineering, rules, ahead: aheadOfWindow(text, aheadDays) }
}

function changedFiles(context: Context, path: string): string[] {
  const tracked = git(context, path, ['diff', '--name-only']).stdout.split('\n').filter(Boolean)
  const untracked = git(context, path, ['ls-files', '--others', '--exclude-standard'])
    .stdout.split('\n')
    .filter((file) => LOCKFILES.includes(file))
  return [...tracked, ...untracked]
}

/** Puts the named tracked files back, then node_modules in step with the restored lockfile (best effort). */
function revert(context: Context, path: string, files: readonly string[]): void {
  const tracked = files.filter((file) => git(context, path, ['ls-files', '--error-unmatch', file]).code === 0)
  if (tracked.length > 0) git(context, path, ['checkout', '--', ...tracked])
  context.run(['bun', 'install', '--frozen-lockfile'], { cwd: path, timeoutMs: 300_000 })
}

/**
 * Leaves a checkout clean after a failed or timed-out update. A timeout kills only the script `bun run` started, so
 * what it spawned can write `package.json` and the lockfile after the first revert; wait, then revert again until
 * nothing changes. Only called once the sweep knows the checkout was clean when it started.
 */
function settle(context: Context, path: string): void {
  context.run(['sleep', '3'], { cwd: path })
  for (let attempt = 0; attempt < 4; attempt++) {
    const stray = changedFiles(context, path)
    if (stray.length === 0) return
    revert(context, path, stray)
    context.run(['sleep', '2'], { cwd: path })
  }
}

function lastLines(result: CommandResult): string {
  return (result.stderr || result.stdout).trim().split('\n').slice(-2).join(' / ')
}

function sweepOne(context: Context, key: string, path: string, options: Options): Outcome {
  const deadline = context.now() + context.budgetMs
  const left = () => Math.max(1000, deadline - context.now())
  const skipped = (reason: string, otherFails: readonly string[] = []): Outcome => ({
    key,
    status: 'skipped',
    reason,
    otherFails
  })
  const failed = (reason: string, otherFails: readonly string[] = []): Outcome => ({
    key,
    status: 'failed',
    reason,
    otherFails
  })

  const problem = checkoutProblem(context, path, options.dryRun)
  if (problem) return skipped(problem)

  const packageText = context.readPackage(path) as string
  const before = audit(context, path, left(), options.aheadDays)
  if (before.noEngineering) return skipped('no ki-engineering profile declared (documents only), so DEPS-1 does not apply')
  if (!before.available) return skipped('audit did not run')
  const others = before.rules.filter((rule) => rule !== 'DEPS-1')
  if (!before.rules.includes('DEPS-1') && before.ahead.length === 0) return { key, status: 'level', otherFails: others }
  if (!hasUpdateScript(packageText)) return skipped('no ki:deps:update script', others)
  if (options.dryRun) return { key, status: 'updated', reason: 'would update', otherFails: others, ahead: before.ahead }

  const update = context.run(['bun', 'run', 'ki:deps:update'], { cwd: path, timeoutMs: left() })
  const files = changedFiles(context, path)
  if (update.code !== 0) {
    revert(context, path, files)
    settle(context, path)
    const why = update.code === 124 ? 'timed out' : lastLines(update)
    return failed(`ki:deps:update failed: ${why}`, others)
  }
  if (files.length === 0)
    return {
      key,
      status: 'level',
      reason: before.rules.includes('DEPS-1') ? 'update changed nothing' : 'only dependencies ahead of the window; none installable yet',
      otherFails: others,
      deps1Remains: before.rules.includes('DEPS-1'),
      ahead: before.ahead
    }

  const checks = checksFor(packageText)
  const failing: { check: string; why: string }[] = []
  for (const check of checks) {
    const result = context.run(['bun', 'run', check], { cwd: path, timeoutMs: left() })
    if (result.code !== 0) failing.push({ check, why: result.code === 124 ? 'timed out' : lastLines(result) })
  }
  let baselineRed: string[] = []
  if (failing.length > 0) {
    // Put the update back and run the failing checks on the untouched baseline: only failures the update causes count.
    revert(context, path, [...files, ...changedFiles(context, path)])
    const stray = changedFiles(context, path)
    if (stray.length > 0) git(context, path, ['checkout', '--', ...stray])
    baselineRed = failing
      .filter(({ check }) => context.run(['bun', 'run', check], { cwd: path, timeoutMs: left() }).code !== 0)
      .map(({ check }) => check)
    const caused = failing.filter(({ check }) => !baselineRed.includes(check))
    const leftover = changedFiles(context, path)
    if (leftover.length > 0) revert(context, path, leftover)
    if (caused.length > 0) {
      const first = caused[0] as { check: string; why: string }
      return failed(
        `update breaks checks: ${first.check}${first.why ? ` (${first.why})` : ''}; reverted, nothing left on main`,
        others
      )
    }
    // Every failure is already there without the update: take the update again and go on.
    const again = context.run(['bun', 'run', 'ki:deps:update'], { cwd: path, timeoutMs: left() })
    if (again.code !== 0 || changedFiles(context, path).length === 0) {
      revert(context, path, changedFiles(context, path))
      settle(context, path)
      return failed('update could not be applied again after the baseline run; reverted, nothing left on main', others)
    }
    files.splice(0, files.length, ...changedFiles(context, path))
  }
  // A check that rewrote other tracked files leaves them out of the commit and puts them back.
  const stray = changedFiles(context, path).filter((file) => !files.includes(file))
  if (stray.length > 0) git(context, path, ['checkout', '--', ...stray])

  for (const file of files) git(context, path, ['add', '-N', '--', file])
  const committed = git(context, path, ['commit', '--quiet', '-m', 'chore(deps): update dependencies', '--', ...files])
  if (committed.code !== 0) {
    revert(context, path, files)
    return failed(`commit refused: ${lastLines(committed)}`, others)
  }
  const sha = git(context, path, ['rev-parse', '--short', 'HEAD']).stdout.trim()
  const pulled = git(context, path, ['pull', '--ff-only', '--quiet'])
  const pushed =
    pulled.code === 0 ? git(context, path, ['push', '--quiet', 'origin', `HEAD:refs/heads/${BRANCH}`]) : pulled
  if (pushed.code !== 0) return failed(`committed ${sha} but the pull or push failed; push it by hand`, others)

  const after = audit(context, path, left(), options.aheadDays)
  return {
    key,
    status: 'updated',
    commit: sha,
    onMain: `pushed ${sha} to ${BRANCH}`,
    baselineRed: baselineRed.length > 0 ? baselineRed : undefined,
    reason: baselineRed.length > 0 ? `checks red before the update too, not caused by it: ${baselineRed.join(', ')}` : undefined,
    otherFails: after.available ? after.rules.filter((rule) => rule !== 'DEPS-1') : others,
    deps1Remains: after.rules.includes('DEPS-1'),
    ahead: after.ahead
  }
}

function policyExclusion(key: string, path: string, options: Options): string | undefined {
  if (options.exclude.includes(key)) return 'excluded (--exclude)'
  if (DEFAULT_EXCLUDES.includes(key) || /\/kis\/tn\//.test(`${path}/`)) return 'excluded (estate policy)'
  return undefined
}

export function sweep(context: Context, options: Options): Outcome[] {
  const outcomes: Outcome[] = []
  // tools-ki, which may be under edit, goes last.
  const keys = readRegistry(context)
    .filter((entry) => entry.state === 'available')
    .map((entry) => entry.key)
    .sort((a, b) => Number(a === SELF) - Number(b === SELF))
  for (const key of keys) {
    if (options.only.length > 0 && !options.only.includes(key)) continue
    const path = repositoryPath(context, key)
    if (!path || !context.readPackage(path)) continue
    const excludedBecause = policyExclusion(key, path, options)
    let outcome: Outcome
    if (excludedBecause) outcome = { key, status: 'skipped', reason: excludedBecause, otherFails: [] }
    else {
      try {
        outcome = sweepOne(context, key, path, options)
      } catch (error) {
        outcome = {
          key,
          status: 'failed',
          reason: error instanceof Error ? error.message : String(error),
          otherFails: []
        }
      }
    }
    outcomes.push(outcome)
    const detail = outcome.reason ? ` (${outcome.reason})` : ''
    context.log(`${key}: ${outcome.status}${detail}${outcome.commit ? ` ${outcome.commit}` : ''}`)
  }
  return outcomes
}

export type RunAsync = (command: readonly string[], options?: CommandOptions) => Promise<CommandResult>

export const runProcessAsync: RunAsync = (command, options = {}) =>
  new Promise((resolve) => {
    const [program, ...rest] = command
    if (!program) throw new SweepError('empty command')
    const child = spawn(program, rest, { cwd: options.cwd, timeout: options.timeoutMs })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => resolve({ code: 127, stdout, stderr: error.message }))
    child.on('close', (code, signal) => resolve({ code: signal ? 124 : (code ?? 1), stdout, stderr }))
  })

/**
 * The repositories the sweep could act on whose DEPS-1 fails now, audited `concurrency` at a time. A checkout the sweep
 * would skip (dirty, off `main`, diverged) is left out, so one that stays red cannot wake the hourly run for ever.
 */
export async function dueRepositories(
  context: Context,
  runAsync: RunAsync,
  options: Options,
  concurrency = 8
): Promise<string[]> {
  const candidates: { key: string; path: string }[] = []
  for (const entry of readRegistry(context).filter((candidate) => candidate.state === 'available')) {
    const key = entry.key
    if (options.only.length > 0 && !options.only.includes(key)) continue
    const path = repositoryPath(context, key)
    if (!path || !context.readPackage(path) || policyExclusion(key, path, options)) continue
    if (checkoutProblem(context, path, true)) continue
    candidates.push({ key, path })
  }
  const due: string[] = []
  let next = 0
  const worker = async () => {
    while (next < candidates.length) {
      const candidate = candidates[next++] as { key: string; path: string }
      const result = await runAsync(
        ['ki', 'repo', 'audit', '--skill', 'ki-engineering', '--reporter-levels', 'FAIL', '--progress', 'never'],
        { cwd: candidate.path, timeoutMs: context.budgetMs }
      )
      if (failedRules(`${result.stdout}\n${result.stderr}`).includes('DEPS-1')) due.push(candidate.key)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, worker))
  return due.sort()
}

export function renderTable(outcomes: readonly Outcome[], dryRun: boolean): string {
  const label = (status: Status) => (dryRun && status === 'updated' ? 'would update' : status)
  const rows = outcomes.map((outcome) => [
    outcome.key,
    label(outcome.status),
    [outcome.reason ?? '', outcome.ahead?.length ? `ahead: ${outcome.ahead.length}` : ''].filter(Boolean).join('; '),
    outcome.otherFails.join(' ') || '-'
  ])
  const header = ['repository', 'result', 'detail', 'other FAILs']
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => (row[column] as string).length))
  )
  const line = (cells: readonly string[]) =>
    cells
      .map((cell, column) => cell.padEnd(widths[column] as number))
      .join('  ')
      .trimEnd()
  const counts = (['updated', 'level', 'skipped', 'failed'] as const)
    .map((status) => `${label(status)}=${outcomes.filter((outcome) => outcome.status === status).length}`)
    .join(' ')
  return [line(header), ...rows.map(line), '', counts].join('\n')
}

/** The process exit code: 1 when any repository failed. */
export function exitCode(outcomes: readonly Outcome[]): number {
  return outcomes.some((outcome) => outcome.status === 'failed') ? 1 : 0
}

if (import.meta.main) {
  let options: Options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(2)
  }
  const context: Context = {
    run: runProcess,
    log: (line) => process.stderr.write(`${line}\n`),
    now: () => Date.now(),
    readPackage: (path) =>
      existsSync(join(path, 'package.json')) ? readFileSync(join(path, 'package.json'), 'utf8') : undefined,
    budgetMs: 10 * 60 * 1000
  }
  if (options.due) {
    const due = await dueRepositories(context, runProcessAsync, options)
    process.stdout.write(due.length > 0 ? `${due.join('\n')}\n` : 'none due\n')
    process.exit(due.length > 0 ? 0 : 1)
  }
  const outcomes = sweep(context, options)
  process.stdout.write(
    options.json
      ? `${JSON.stringify({ dryRun: options.dryRun, outcomes }, null, 2)}\n`
      : `${renderTable(outcomes, options.dryRun)}\n`
  )
  process.exitCode = exitCode(outcomes)
}
