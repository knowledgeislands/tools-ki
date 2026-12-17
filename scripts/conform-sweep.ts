#!/usr/bin/env bun
/**
 * The estate-wide conform sweep, run by the owner when a canonical file changes in a skill (for instance the pre-push
 * hook of `ki-repo-mcp`) and `ki repo audit` warns in many repositories until `ki repo conform` runs:
 *
 *   scripts/conform-sweep.ts --skill <skill> --path <repo-relative path>... [--message <subject>]
 *                            [--dry-run] [--json] [--only <name>]... [--exclude <name>]...
 *
 * For each available checkout in the local KI registry, one at a time (the machine stays light):
 *
 * 1. Excluded repositories (the `tn` territory, the FHM sites, Techmedix, the data room, mystory) are left alone.
 * 2. A checkout in which any named path is not committed is `absent` (for the pre-push hook, "no hook").
 * 3. A checkout that is dirty, off `main`, ahead of or diverged from its remote, or mid-rebase/merge is skipped and
 *    named, untouched. One that only trails `origin/main` is fast-forwarded first.
 * 4. `ki repo conform --dry-run --skill <skill>` is read first. No writes means the repository is `level`. Any write
 *    (or bind or command) beyond the named paths makes it `other-writes`, listed and untouched.
 * 5. Otherwise `ki repo conform --skill <skill>` runs and the changed paths are checked: if anything beyond the named
 *    paths changed, only what conform wrote is put back and the repository is skipped. Otherwise the named paths are
 *    committed by explicit path with `--message` (default `chore(hooks): update pre-push for git lfs`), fast-forwarded
 *    and pushed to `origin main`.
 *
 * `--dry-run` runs only steps 1 to 4. A second run finds the repositories level. The exit code is 0 unless a repository
 * failed.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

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
  readonly skill: string
  readonly paths: readonly string[]
  readonly message: string
  readonly dryRun: boolean
  readonly json: boolean
  readonly only: readonly string[]
  readonly exclude: readonly string[]
}

export interface Context {
  readonly run: Run
  readonly log: (line: string) => void
  readonly now: () => number
  /** Milliseconds each repository may take. */
  readonly budgetMs: number
}

export type Status = 'updated' | 'level' | 'absent' | 'skipped' | 'other-writes' | 'failed'

export interface Outcome {
  readonly key: string
  readonly status: Status
  readonly reason?: string
  /** For `other-writes`: what conform would write beyond the named paths. */
  readonly writes?: readonly string[]
  readonly commit?: string
}

interface RegistryEntry {
  readonly key: string
  readonly state: string
}

export const USAGE =
  'usage: scripts/conform-sweep.ts --skill <skill> --path <repo-relative path>... [--message <subject>] [--dry-run] [--json] [--only <name>]... [--exclude <name>]...'
export const DEFAULT_MESSAGE = 'chore(hooks): update pre-push for git lfs'
export const DEFAULT_EXCLUDES: readonly string[] = [
  'tn-principal',
  'tn-principal-legacy',
  'tn-agent-backpack',
  'apps-uk.me.kris.mystory',
  'apps-uk.co.techmedix',
  'apps-uk.co.techmedix.fhm',
  'apps-uk.co.techmedix.preview-fhm',
  'packages-dataroom'
]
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
  let skill = ''
  let message = DEFAULT_MESSAGE
  let dryRun = false
  let json = false
  const paths: string[] = []
  const only: string[] = []
  const exclude: string[] = []
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index] as string
    if (argument === '--dry-run') dryRun = true
    else if (argument === '--json') json = true
    else if (['--skill', '--path', '--message', '--only', '--exclude'].includes(argument)) {
      const value = argv[++index]
      if (!value || (value.startsWith('-') && argument !== '--message')) throw new SweepError(`${argument} needs a value\n${USAGE}`)
      if (argument === '--skill') skill = value
      else if (argument === '--message') message = value
      else if (argument === '--path') {
        if (value.startsWith('/') || value.split('/').includes('..'))
          throw new SweepError(`--path must be repository-relative: ${value}`)
        paths.push(value)
      } else (argument === '--only' ? only : exclude).push(value)
    } else throw new SweepError(`unknown argument ${argument}\n${USAGE}`)
  }
  if (!skill) throw new SweepError(`--skill is required\n${USAGE}`)
  if (paths.length === 0) throw new SweepError(`at least one --path is required\n${USAGE}`)
  return { skill, paths, message, dryRun, json, only, exclude }
}

/** The paths `ki repo conform --dry-run` would write, and the other actions (binds, commands, removals) it would take. */
export function plannedWrites(output: string): { paths: string[]; other: string[] } {
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '')
  const paths: string[] = []
  const other: string[] = []
  for (const raw of plain.split('\n')) {
    const line = raw.replace(/^[\s│├╰─]+/, '').trim()
    const write = /^would (?:apply write|write|stage) (\S+)/.exec(line)
    if (write?.[1]) {
      if (!paths.includes(write[1])) paths.push(write[1])
    } else if (/^would (?:remove|bind|run) /.test(line)) other.push(line)
  }
  return { paths, other }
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
  return document.repositories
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

/** Files git reports as changed or new (staged, unstaged or untracked), by path. */
function changedPaths(context: Context, path: string): string[] {
  const result = git(context, path, ['status', '--porcelain', '--untracked-files=all', '-z'])
  const entries = result.stdout.split('\0').filter(Boolean)
  const files: string[] = []
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index] as string
    files.push(entry.slice(3))
    if (/^[RC]/.test(entry)) index++ // a rename lists its origin as the next entry
  }
  return files
}

/** Puts back only the named files: tracked ones from HEAD, new ones removed. */
function restore(context: Context, path: string, files: readonly string[]): void {
  for (const file of files) {
    if (git(context, path, ['cat-file', '-e', `HEAD:${file}`]).code === 0) git(context, path, ['checkout', 'HEAD', '--', file])
    else {
      git(context, path, ['rm', '--cached', '--quiet', '--force', '--ignore-unmatch', '--', file])
      context.run(['rm', '-f', '--', join(path, file)])
    }
  }
}

function lastLines(result: CommandResult): string {
  return (result.stderr || result.stdout).trim().split('\n').slice(-2).join(' / ')
}

function conformArguments(options: Options, dryRun: boolean): string[] {
  return [
    'ki',
    'repo',
    'conform',
    ...(dryRun ? ['--dry-run'] : []),
    '--skill',
    options.skill,
    '--reporter-levels',
    'all',
    '--progress',
    'never'
  ]
}

function sweepOne(context: Context, key: string, path: string, options: Options): Outcome {
  const deadline = context.now() + context.budgetMs
  const left = () => Math.max(1000, deadline - context.now())
  const skipped = (reason: string): Outcome => ({ key, status: 'skipped', reason })
  const failed = (reason: string): Outcome => ({ key, status: 'failed', reason })

  const missing = options.paths.filter((file) => git(context, path, ['ls-files', '--error-unmatch', '--', file]).code !== 0)
  if (missing.length > 0) return { key, status: 'absent', reason: `no committed ${missing.join(', ')}` }
  const problem = checkoutProblem(context, path, options.dryRun)
  if (problem) return skipped(problem)

  const planned = context.run(conformArguments(options, true), { cwd: path, timeoutMs: left() })
  const plan = plannedWrites(`${planned.stdout}\n${planned.stderr}`)
  const planWrites = [...plan.paths, ...plan.other]
  if (planned.code !== 0 && planWrites.length === 0) return skipped(`conform dry run refused: ${lastLines(planned)}`)
  if (planWrites.length === 0) return { key, status: 'level' }
  const stray = [...plan.paths.filter((file) => !options.paths.includes(file)), ...plan.other]
  if (stray.length > 0) return { key, status: 'other-writes', reason: 'conform would write more than the named paths', writes: stray }
  if (options.dryRun) return { key, status: 'updated', reason: 'would update' }

  // Untracked files that were already there are the owner's, not conform's: they are never counted or put back.
  const existing = changedPaths(context, path)
  const applied = context.run(conformArguments(options, false), { cwd: path, timeoutMs: left() })
  const changed = changedPaths(context, path).filter((file) => !existing.includes(file))
  const extra = changed.filter((file) => !options.paths.includes(file))
  if (extra.length > 0) {
    restore(context, path, changed)
    return skipped(`conform wrote other paths (put back): ${extra.join(', ')}`)
  }
  if (applied.code !== 0) {
    restore(context, path, changed)
    return failed(`conform failed: ${lastLines(applied)}`)
  }
  const touched = options.paths.filter((file) => changed.includes(file))
  if (touched.length === 0) return { key, status: 'level', reason: 'conform changed nothing' }

  for (const file of touched)
    if (git(context, path, ['ls-files', '--error-unmatch', '--', file]).code !== 0) git(context, path, ['add', '--', file])
  const committed = git(context, path, ['commit', '--quiet', '-m', options.message, '--', ...touched])
  if (committed.code !== 0) {
    restore(context, path, touched)
    return failed(`commit refused: ${lastLines(committed)}`)
  }
  const sha = git(context, path, ['rev-parse', '--short', 'HEAD']).stdout.trim()
  const pulled = git(context, path, ['pull', '--ff-only', '--quiet'])
  const pushed = pulled.code === 0 ? git(context, path, ['push', '--quiet', 'origin', `HEAD:refs/heads/${BRANCH}`]) : pulled
  if (pushed.code !== 0) return failed(`committed ${sha} but the pull or push failed; push it by hand: ${lastLines(pushed)}`)
  return { key, status: 'updated', commit: sha }
}

function policyExclusion(key: string, path: string, options: Options): string | undefined {
  if (options.exclude.includes(key)) return 'excluded (--exclude)'
  if (DEFAULT_EXCLUDES.includes(key) || /\/kis\/tn\//.test(`${path}/`)) return 'excluded (estate policy)'
  return undefined
}

export function sweep(context: Context, options: Options): Outcome[] {
  const outcomes: Outcome[] = []
  const keys = readRegistry(context)
    .filter((entry) => entry.state === 'available')
    .map((entry) => entry.key)
  for (const key of keys) {
    if (options.only.length > 0 && !options.only.includes(key)) continue
    const path = repositoryPath(context, key)
    if (!path || !existsSync(join(path, '.git'))) continue
    const excludedBecause = policyExclusion(key, path, options)
    let outcome: Outcome
    if (excludedBecause) outcome = { key, status: 'skipped', reason: excludedBecause }
    else {
      try {
        outcome = sweepOne(context, key, path, options)
      } catch (error) {
        outcome = { key, status: 'failed', reason: error instanceof Error ? error.message : String(error) }
      }
    }
    outcomes.push(outcome)
    const detail = outcome.reason ? ` (${outcome.reason})` : ''
    context.log(`${key}: ${outcome.status}${detail}${outcome.commit ? ` ${outcome.commit}` : ''}`)
  }
  return outcomes
}

const STATUSES: readonly Status[] = ['updated', 'level', 'absent', 'skipped', 'other-writes', 'failed']

export function renderTable(outcomes: readonly Outcome[], dryRun: boolean): string {
  const label = (status: Status) => (dryRun && status === 'updated' ? 'would update' : status)
  const rows = outcomes.map((outcome) => [
    outcome.key,
    label(outcome.status),
    [outcome.reason ?? '', outcome.writes?.length ? `writes: ${outcome.writes.join(', ')}` : ''].filter(Boolean).join('; ')
  ])
  const header = ['repository', 'result', 'detail']
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => (row[column] as string).length)))
  const line = (cells: readonly string[]) =>
    cells
      .map((cell, column) => cell.padEnd(widths[column] as number))
      .join('  ')
      .trimEnd()
  const counts = STATUSES.map((status) => `${label(status)}=${outcomes.filter((outcome) => outcome.status === status).length}`).join(' ')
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
    budgetMs: 10 * 60 * 1000
  }
  const outcomes = sweep(context, options)
  process.stdout.write(
    options.json
      ? `${JSON.stringify({ dryRun: options.dryRun, outcomes }, null, 2)}\n`
      : `${renderTable(outcomes, options.dryRun)}\n`
  )
  process.exitCode = exitCode(outcomes)
}
