#!/usr/bin/env bun
/**
 * The local post-release sweep, run by the owner with `gh` as themselves after a tool's release workflow has published
 * an immutable GitHub release:
 *
 *   scripts/post-release.ts [--dry-run] <tool> [<tag>]
 *
 * 1. Tap: advances `Formula/<tool>.rb` with the tap's own `scripts/propose-tool-release.rb` on a scratch worktree of the
 *    tap's `main`, checks it on this Mac and, only if every check passes, pushes it straight to `main`, with no pull
 *    request and no CI run. For `ki`, the tap's own `.github/ki-version` moves to the tag first, in its own commit before
 *    the formula's. The checks are those of the tap's CI workflow: `ki repo audit`, the two Ruby tests and `brew style`
 *    side by side, then, one at a time, `brew audit --strict --online`, `brew install --build-from-source` and
 *    `brew test`. For the last three the installed tap's checkout (under Homebrew's Taps folder) is pointed at the new
 *    commits, and afterwards it is put back on its branch and the formula's kegs and links are put back as they were,
 *    on every path; a run stopped part-way leaves a record under ki's state folder that the next run restores from
 *    first. The scratch worktree lives there too, outside every checkout. A failed check leaves `main`, local and remote, untouched and reports the check and the tail
 *    of its output.
 * 2. Website: advances the tool's entry in the website's project registry with the website's own synchronizer,
 *    `apps/site/scripts/sync-tool-release.ts`, given the full tap commit that carries the formula for the tag, and
 *    commits that registry file alone on the website's default branch and pushes it. A tool without a released-tool
 *    entry there is skipped, since first-time entries are human-authored.
 * 3. Pin, for `ki` only: moves `.github/ki-version` to the tag in every checkout in the local KI registry that carries
 *    one, committing that path alone on the default branch and pushing it. The tap's own pin has already moved with its
 *    formula in step 1.
 *
 * The tool's source repository comes from its formula's release URLs, through the tap's
 * `scripts/tool-release-events.rb`; repository paths come from the local KI registry through `ki`. The default tag is the
 * source repository's latest release, which must be immutable. Every step reads before it writes, so a second run after
 * success is a no-op and one after a failure starts the tap step afresh from `main`; `--dry-run` prints the same lines
 * as "would" without writing anything or running the checks.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { resolveKiPaths } from '../src/core/paths.ts'

export interface CommandResult {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

export interface CommandOptions {
  readonly cwd?: string
  readonly input?: string
  /** Extra environment variables, laid over this process's own. */
  readonly env?: Readonly<Record<string, string>>
}

export type Run = (command: readonly string[], options?: CommandOptions) => CommandResult

/** Starts a command without waiting, so independent checks run side by side. */
export type Start = (command: readonly string[], options?: CommandOptions) => Promise<CommandResult>

export interface Options {
  readonly tool: string
  readonly tag?: string
  readonly dryRun: boolean
}

export interface Context {
  readonly run: Run
  readonly start: Start
  readonly log: (line: string) => void
}

interface RegistryEntry {
  readonly key: string
  readonly identity: string
  readonly state: string
}

interface Release {
  readonly tag_name: string
  readonly draft: boolean
  readonly prerelease: boolean
  readonly immutable?: boolean
}

const TOOL = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const VERSION = /^v(\d+)\.(\d+)\.(\d+)$/
const TAP = 'homebrew-tap'
const PIN = '.github/ki-version'
const WEBSITE = 'apps-knowledgeislands.info'
const WEBSITE_REGISTRY = 'apps/site/src/_data/projects.json5'
const SYNCHRONIZER = 'apps/site/scripts/sync-tool-release.ts'
const SYNCHRONIZER_TEST = 'apps/site/scripts/sync-tool-release.test.ts'
export const USAGE = 'usage: scripts/post-release.ts [--dry-run] <tool> [<tag>]'

export class StepError extends Error {}

export const runProcess: Run = (command, options = {}) => {
  const [program, ...rest] = command
  if (!program) throw new StepError('empty command')
  const env = options.env ? { ...process.env, ...options.env } : undefined
  const result = spawnSync(program, rest, { cwd: options.cwd, input: options.input, env, encoding: 'utf8' })
  if (result.error) return { code: 127, stdout: '', stderr: result.error.message }
  return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr }
}

export const startProcess: Start = (command, options = {}) =>
  new Promise((resolve) => {
    const [program, ...rest] = command
    if (!program) throw new StepError('empty command')
    const env = options.env ? { ...process.env, ...options.env } : undefined
    const child = spawn(program, rest, { cwd: options.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', (error) => resolve({ code: 127, stdout, stderr: error.message }))
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }))
    child.stdin.end(options.input ?? '')
  })

export function parseArgs(argv: readonly string[]): Options {
  const dryRun = argv.includes('--dry-run')
  const positional = argv.filter((argument) => argument !== '--dry-run')
  const unknown = positional.find((argument) => argument.startsWith('-'))
  if (unknown) throw new StepError(`unknown option ${unknown}\n${USAGE}`)
  const [tool, tag, ...extra] = positional
  if (!tool || extra.length > 0) throw new StepError(USAGE)
  if (!TOOL.test(tool)) throw new StepError(`invalid tool name: ${tool}`)
  if (tag !== undefined && !VERSION.test(tag)) throw new StepError(`tag must be an exact vX.Y.Z: ${tag}`)
  return tag === undefined ? { tool, dryRun } : { tool, tag, dryRun }
}

/** Negative when `a` is older than `b`, zero when equal, positive when newer. */
export function compareVersions(a: string, b: string): number {
  const parse = (version: string): number[] => {
    const match = VERSION.exec(version)
    if (!match) throw new StepError(`not an exact vX.Y.Z version: ${version}`)
    return match.slice(1).map(Number)
  }
  const left = parse(a)
  const right = parse(b)
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

function must(context: Context, command: readonly string[], options?: CommandOptions): string {
  const result = context.run(command, options)
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout).trim().split('\n').slice(-3).join(' / ')
    throw new StepError(`${command.slice(0, 3).join(' ')} failed${detail ? `: ${detail}` : ''}`)
  }
  return result.stdout
}

/**
 * The local KI registry. `ki registry list` exits 1 while any entry is unavailable on this machine, but still prints the
 * whole versioned document, so the document decides rather than the exit status.
 */
function readRegistry(context: Context): RegistryEntry[] {
  const result = context.run(['ki', 'registry', 'list', '--format', 'json'])
  let document: { schema?: string; repositories?: RegistryEntry[] } = {}
  try {
    document = JSON.parse(result.stdout) as typeof document
  } catch {
    // Reported below.
  }
  if (document.schema !== 'ki/registry/v1' || !Array.isArray(document.repositories))
    throw new StepError(`ki registry list gave no registry document: ${(result.stderr || result.stdout).trim()}`)
  return document.repositories
}

function repositoryPath(context: Context, key: string): string | undefined {
  const result = context.run(['ki', 'repo', 'path', key])
  return result.code === 0 ? result.stdout.trim() : undefined
}

function defaultBranch(context: Context, path: string): string {
  const result = context.run(['git', 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: path })
  return result.code === 0 ? result.stdout.trim().replace(/^origin\//, '') : 'main'
}

/**
 * Why a checkout cannot take a commit on its default branch, or undefined when it can. A checkout that only trails its
 * remote is fast-forwarded first (in a real run).
 */
function checkoutProblem(context: Context, path: string, branch: string, dryRun: boolean): string | undefined {
  const current = context.run(['git', 'symbolic-ref', '--short', 'HEAD'], { cwd: path })
  if (current.code !== 0 || current.stdout.trim() !== branch) return `not on ${branch}`
  const dirty = must(context, ['git', 'status', '--porcelain', '--untracked-files=no'], { cwd: path }).trim()
  if (dirty) return `dirty checkout (${dirty.split('\n').length} changed tracked file(s))`
  const counts = must(context, ['git', 'rev-list', '--left-right', '--count', `HEAD...origin/${branch}`], { cwd: path })
  const [ahead, behind] = counts.trim().split(/\s+/).map(Number)
  if (ahead) return behind ? `diverged from origin/${branch}` : `${ahead} unpushed commit(s) on ${branch}`
  if (behind && !dryRun) must(context, ['git', 'merge', '--ff-only', '--quiet', `origin/${branch}`], { cwd: path })
  return undefined
}

function resolveRelease(context: Context, repository: string, tag: string | undefined): Release {
  const endpoint = tag ? `repos/${repository}/releases/tags/${tag}` : `repos/${repository}/releases/latest`
  const release = JSON.parse(must(context, ['gh', 'api', endpoint])) as Release
  if (!VERSION.test(release.tag_name))
    throw new StepError(`${repository}: release tag ${release.tag_name} is not vX.Y.Z`)
  if (release.draft || release.prerelease || release.immutable !== true)
    throw new StepError(`${repository} ${release.tag_name}: release is not published and immutable`)
  return release
}

interface FormulaRelease {
  readonly source_repository: string
  readonly version: string
}

/** The source repository and version a formula's release URLs name, read by the tap's own extractor. */
function formulaRelease(context: Context, tap: string, source: string): FormulaRelease {
  const output = must(context, ['ruby', 'scripts/tool-release-events.rb', 'release', '/dev/stdin'], {
    cwd: tap,
    input: source
  })
  return JSON.parse(output) as FormulaRelease
}

/**
 * The tap's own ki pin on its default branch when it must move to `tag` with the `ki` formula, or undefined when the tool
 * is not `ki`, the tap carries no pin, or the pin is not older. The tap's CI workflow installs the ki this pin names to
 * audit the tap, so the pin moves with the formula it was released beside.
 */
function tapPinBehind(context: Context, tap: string, base: string, tool: string, tag: string): string | undefined {
  if (tool !== 'ki') return undefined
  const remote = context.run(['git', 'show', `origin/${base}:${PIN}`], { cwd: tap })
  if (remote.code !== 0) return undefined
  const pin = remote.stdout.trim()
  if (!VERSION.test(pin)) throw new StepError(`the tap's ${PIN} holds ${JSON.stringify(pin)}, not vX.Y.Z`)
  return compareVersions(pin, tag) < 0 ? pin : undefined
}

/** Homebrew settings for every check: no auto-update (it would move the installed tap) and no cleanup of older kegs. */
const BREW_ENV: Readonly<Record<string, string>> = {
  HOMEBREW_NO_AUTO_UPDATE: '1',
  HOMEBREW_NO_INSTALL_CLEANUP: '1',
  HOMEBREW_NO_ENV_HINTS: '1'
}
/** Lines of a failed check's output quoted in the report. */
const TAIL_LINES = 20

interface Check {
  readonly command: readonly string[]
  readonly cwd?: string
}

/** The Homebrew tap name for a tap repository, such as `knowledgeislands/tap` for `knowledgeislands/homebrew-tap`. */
export function tapName(identity: string): string {
  const [owner = '', name = ''] = identity.split('/')
  return `${owner}/${name.replace(/^homebrew-/, '')}`
}

const label = (check: Check) => check.command.join(' ')

/** A Ruby backtrace line, as Homebrew prints after a failure's message; left out of the quoted tail. */
const BACKTRACE = /^\s*\S+\.rb:\d+:in /

function failure(check: Check, result: CommandResult): string {
  const output = `${result.stdout}\n${result.stderr}`
    .trim()
    .split('\n')
    .filter((line) => !BACKTRACE.test(line))
    .slice(-TAIL_LINES)
    .join('\n')
  return `check failed: ${label(check)} (exit ${result.code})${output ? `\n${output}` : ''}`
}

/** What Homebrew holds for a formula: its keg versions, the linked one and the one `opt` points at. */
export interface HomebrewState {
  readonly kegs: readonly string[]
  readonly linked?: string
  readonly opt?: string
}

function linkTarget(path: string): string | undefined {
  try {
    return basename(readlinkSync(path))
  } catch {
    return undefined
  }
}

export function homebrewState(cellar: string, prefix: string, tool: string): HomebrewState {
  const rack = join(cellar, tool)
  const kegs = existsSync(rack) ? readdirSync(rack).filter((name) => !name.startsWith('.')) : []
  const linked = linkTarget(join(prefix, 'var', 'homebrew', 'linked', tool))
  const opt = linkTarget(join(prefix, 'opt', tool))
  return { kegs: kegs.sort(), ...(linked ? { linked } : {}), ...(opt ? { opt } : {}) }
}

const describeState = (state: HomebrewState) =>
  state.kegs.length ? `kegs ${state.kegs.join(', ')}, linked ${state.linked ?? 'none'}` : 'not installed'

const sameState = (a: HomebrewState, b: HomebrewState) =>
  a.kegs.join('\n') === b.kegs.join('\n') && a.linked === b.linked && a.opt === b.opt

/**
 * What the Homebrew checks change and must put back: the installed tap's checkout, which they point at the new commits,
 * and the formula's kegs and links, which the install changes. Written to the tap checkout's git directory before the
 * first change and removed once everything is back, so a run stopped part-way is put right by the next.
 */
interface HomebrewRecord {
  readonly tapDir: string
  readonly branch: string
  readonly head: string
  readonly cellar: string
  readonly prefix: string
  readonly tool: string
  readonly before: HomebrewState
}

/** Puts the installed tap and the formula's kegs back as the record holds them; returns what it could not restore. */
function restoreHomebrew(context: Context, record: HomebrewRecord): string[] {
  const problems: string[] = []
  const { tapDir, branch, head, cellar, prefix, tool, before } = record
  const git = (...args: string[]) => context.run(['git', ...args], { cwd: tapDir })
  if (git('symbolic-ref', '--short', 'HEAD').stdout.trim() !== branch) git('checkout', '--quiet', branch)
  if (
    git('symbolic-ref', '--short', 'HEAD').stdout.trim() !== branch ||
    git('rev-parse', 'HEAD').stdout.trim() !== head ||
    git('status', '--porcelain', '--untracked-files=no').stdout.trim()
  )
    problems.push(`the installed tap at ${tapDir} is not back on ${branch} at ${head}`)

  const after = homebrewState(cellar, prefix, tool)
  if (!sameState(before, after)) {
    const brew = (...args: string[]) => context.run(['brew', ...args], { env: BREW_ENV })
    if (before.kegs.length === 0) brew('uninstall', '--force', tool)
    else {
      if (after.linked) brew('unlink', tool)
      for (const keg of after.kegs)
        if (!before.kegs.includes(keg)) rmSync(join(cellar, tool, keg), { recursive: true, force: true })
      if (before.linked) brew('link', tool)
    }
    const now = homebrewState(cellar, prefix, tool)
    if (!sameState(before, now))
      problems.push(`Homebrew ${tool} has ${describeState(now)}, not ${describeState(before)} as before the checks`)
  }
  return problems
}

/**
 * The run's own folder under ki's state home, outside every checkout and Git directory: it holds the scratch worktree
 * of the tap and the Homebrew record.
 */
function scratchRoot(): string {
  const root = join(resolveKiPaths(process.env).state, 'post-release')
  mkdirSync(root, { recursive: true })
  return root
}

const recordPath = () => join(scratchRoot(), 'homebrew.json')

/** Restores what a run stopped during its Homebrew checks left behind, before anything else touches Homebrew. */
function recoverHomebrew(context: Context, dryRun: boolean): void {
  const path = recordPath()
  if (!existsSync(path)) return
  if (dryRun) {
    context.log('tap: would first restore the Homebrew state a stopped run left')
    return
  }
  const problems = restoreHomebrew(context, JSON.parse(readFileSync(path, 'utf8')) as HomebrewRecord)
  if (problems.length)
    throw new StepError(`a stopped run left Homebrew changed and it could not be restored: ${problems.join('; ')}`)
  rmSync(path, { force: true })
  context.log('tap: restored the Homebrew state a stopped run left')
}

interface InstalledTap {
  readonly name: string
  readonly tapDir: string
  readonly branch: string
  readonly head: string
}

/** The installed tap's checkout under Homebrew's Taps folder, which must be on a branch with no local changes. */
function installedTap(context: Context, name: string): InstalledTap {
  const tapDir = must(context, ['brew', '--repository', name], { env: BREW_ENV }).trim()
  const git = (...args: string[]) => context.run(['git', ...args], { cwd: tapDir })
  if (!existsSync(join(tapDir, '.git'))) throw new StepError(`${name} is not tapped on this Mac; brew tap it first`)
  const branch = git('symbolic-ref', '--short', 'HEAD').stdout.trim()
  if (!branch) throw new StepError(`the installed tap at ${tapDir} is not on a branch; check out its main first`)
  if (git('status', '--porcelain', '--untracked-files=no').stdout.trim())
    throw new StepError(`the installed tap at ${tapDir} has local changes; tidy it first`)
  return { name, tapDir, branch, head: git('rev-parse', 'HEAD').stdout.trim() }
}

/**
 * The checks the tap's CI workflow runs, against the new commits on the scratch worktree. The installed tap's checkout
 * is pointed at those commits first, so Homebrew reads the new formula, and is put back afterwards with the formula's
 * kegs and links, whatever happens, interruption included. The KI audit, the two Ruby tests and `brew style` run side
 * by side, since they change no Homebrew state; then `brew audit`, `brew install` and `brew test` run one at a time.
 */
export async function runTapChecks(
  context: Context,
  worktree: string,
  identity: string,
  tool: string,
  tag: string
): Promise<void> {
  const { name, tapDir, branch, head } = installedTap(context, tapName(identity))
  const cellar = must(context, ['brew', '--cellar'], { env: BREW_ENV }).trim()
  const prefix = must(context, ['brew', '--prefix'], { env: BREW_ENV }).trim()
  const before = homebrewState(cellar, prefix, tool)
  const formula = `${name}/${tool}`
  const present = before.kegs.some((keg) => keg === tag.slice(1) || keg.startsWith(`${tag.slice(1)}_`))
  const side: Check[] = [
    { command: ['ki', 'repo', 'audit', '--repo', worktree] },
    { command: ['ruby', 'test/tool-release-events-test.rb'], cwd: worktree },
    { command: ['ruby', 'test/propose-tool-release-test.rb'], cwd: worktree },
    // Inside the installed tap, so Homebrew styles it with its tap configuration, as on CI.
    { command: ['brew', 'style', join(tapDir, 'Formula', `${tool}.rb`)] }
  ]
  const serial: Check[] = [
    { command: ['brew', 'audit', '--strict', '--online', formula] },
    { command: ['brew', present ? 'reinstall' : 'install', '--build-from-source', formula] },
    { command: ['brew', 'test', formula] }
  ]

  const record: HomebrewRecord = { tapDir, branch, head, cellar, prefix, tool, before }
  const path = recordPath()
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`)
  let interrupted = false
  const onSignal = () => {
    interrupted = true
    context.log('tap: interrupted; restoring Homebrew before stopping')
  }
  const stopIfInterrupted = () => {
    if (interrupted) throw new StepError('interrupted before the checks finished')
  }
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
  for (const signal of signals) process.on(signal, onSignal)
  let failed: Error | undefined
  try {
    must(context, ['git', 'fetch', '--quiet', worktree, 'HEAD'], { cwd: tapDir })
    must(context, ['git', 'checkout', '--quiet', '--detach', 'FETCH_HEAD'], { cwd: tapDir })
    const results = await Promise.all(
      side.map((check) => context.start(check.command, { ...(check.cwd ? { cwd: check.cwd } : {}), env: BREW_ENV }))
    )
    stopIfInterrupted()
    const failures = side.flatMap((check, index) => {
      const result = results[index] ?? { code: 1, stdout: '', stderr: 'no result' }
      return result.code === 0 ? [] : [failure(check, result)]
    })
    if (failures.length) throw new StepError(failures.join('\n'))
    context.log(`tap: checks passed (${side.map(label).join('; ')})`)
    for (const check of serial) {
      stopIfInterrupted()
      const result = context.run(check.command, { env: BREW_ENV })
      if (result.code !== 0) throw new StepError(failure(check, result))
    }
    stopIfInterrupted()
    context.log(`tap: Homebrew checks passed (${serial.map(label).join('; ')})`)
  } catch (error) {
    failed = error instanceof Error ? error : new StepError(String(error))
  } finally {
    for (const signal of signals) process.off(signal, onSignal)
    const problems = restoreHomebrew(context, record)
    if (problems.length) {
      for (const problem of problems) context.log(`tap: not restored, ${problem}; the next run tries again`)
      failed ??= new StepError('the checks passed but Homebrew could not be restored, so nothing was pushed')
    } else rmSync(path, { force: true })
  }
  if (failed) throw failed
}

/**
 * Writes the advanced formula on a detached worktree of origin/main, runs the tap's checks against it and, only if they
 * all pass, pushes it straight to main. When `pin` is given, the tap's own `.github/ki-version` moves to the tag in a
 * commit before the formula's. A failure leaves main, local and remote, as it was.
 */
async function landFormula(
  context: Context,
  tap: string,
  identity: string,
  formula: string,
  release: Release,
  base: string,
  pin: string | undefined
): Promise<void> {
  const tool = formula.slice('Formula/'.length, -'.rb'.length)
  const worktree = join(scratchRoot(), `${TAP}-${tool}`)
  if (existsSync(worktree)) must(context, ['git', 'worktree', 'remove', '--force', worktree], { cwd: tap })
  context.run(['git', 'worktree', 'prune'], { cwd: tap })
  must(context, ['git', 'worktree', 'add', '--quiet', '--detach', worktree, `origin/${base}`], { cwd: tap })
  try {
    if (pin !== undefined) {
      writeFileSync(join(worktree, PIN), `${release.tag_name}\n`)
      must(context, ['git', 'commit', '--quiet', '-m', `chore(ci): install ki ${release.tag_name}`, '--', PIN], {
        cwd: worktree
      })
    }
    must(context, ['ruby', 'scripts/propose-tool-release.rb', formula, '/dev/stdin'], {
      cwd: worktree,
      input: JSON.stringify(release)
    })
    must(
      context,
      ['git', 'commit', '--quiet', '-m', `chore(formula): advance ${tool} to ${release.tag_name}`, '--', formula],
      { cwd: worktree }
    )
    await runTapChecks(context, worktree, identity, tool, release.tag_name)
    const pushed = context.run(['git', 'push', '--quiet', 'origin', `HEAD:refs/heads/${base}`], { cwd: worktree })
    if (pushed.code !== 0)
      throw new StepError(
        `the checks passed but the push to ${base} was refused, so ${base} is as it was: ${(pushed.stderr || pushed.stdout).trim()}`
      )
  } finally {
    context.run(['git', 'worktree', 'remove', '--force', worktree], { cwd: tap })
  }
}

/** Step 1: brings the tap's formula to the release, checked on this Mac and pushed straight to main. */
export async function advanceTap(
  context: Context,
  options: Options,
  registry: readonly RegistryEntry[]
): Promise<Release | undefined> {
  const entry = registry.find((candidate) => candidate.key === TAP)
  const tap = repositoryPath(context, TAP)
  if (!entry || !tap) throw new StepError(`${TAP} is not checked out in the local KI registry`)
  const repo = entry.identity
  const formula = `Formula/${options.tool}.rb`
  const base = defaultBranch(context, tap)
  must(context, ['git', 'fetch', '--quiet', 'origin'], { cwd: tap })
  const onMain = context.run(['git', 'show', `origin/${base}:${formula}`], { cwd: tap })
  if (onMain.code !== 0) throw new StepError(`${repo} has no ${formula} on ${base}`)
  const current = formulaRelease(context, tap, onMain.stdout)
  const release = resolveRelease(context, current.source_repository, options.tag)
  const tag = release.tag_name
  const order = compareVersions(current.version, tag)
  if (order === 0) {
    context.log(`tap: ${formula} already at ${tag}`)
    return release
  }
  if (order > 0) {
    context.log(`tap: ${formula} at ${current.version} is newer than ${tag}; left as it is`)
    return release
  }
  const pin = tapPinBehind(context, tap, base, options.tool, tag)
  recoverHomebrew(context, options.dryRun)
  if (options.dryRun) {
    if (pin) context.log(`tap: would move the tap's ${PIN} ${pin} -> ${tag}, before the formula`)
    context.log(`tap: would advance ${formula} ${current.version} -> ${tag}`)
    context.log(`tap: would run the tap's checks on this Mac and, only if all pass, push to ${base}`)
    return release
  }
  await landFormula(context, tap, repo, formula, release, base, pin)
  if (pin) context.log(`tap: pushed ${base} moving the tap's ${PIN} ${pin} -> ${tag}`)
  context.log(`tap: pushed ${base} advancing ${formula} ${current.version} -> ${tag}`)
  must(context, ['git', 'fetch', '--quiet', 'origin'], { cwd: tap })
  const problem = checkoutProblem(context, tap, base, false)
  context.log(
    problem ? `tap: local checkout not fast-forwarded: ${problem}` : `tap: local checkout level with origin/${base}`
  )
  return release
}

export interface WebsiteEntry {
  readonly kind?: string
  readonly repository?: string
  readonly version?: string
}

/**
 * The top-level `kind`, `repository` and `version` of a tool's entry in the website's project registry, or undefined
 * when there is none. It finds the entry's block as the website's synchronizer does: from the `slug: '<tool>'` line to
 * the entry's closing brace.
 */
export function websiteEntry(source: string, tool: string): WebsiteEntry | undefined {
  const start = source.indexOf(`\n    slug: '${tool}',\n`)
  if (start < 0) return undefined
  const end = source.indexOf('\n  }', start)
  const block = source.slice(start, end < 0 ? undefined : end)
  const field = (name: string) => new RegExp(`\\n    ${name}: '([^']*)'`).exec(block)?.[1]
  const entry: { kind?: string; repository?: string; version?: string } = {}
  for (const name of ['kind', 'repository', 'version'] as const) {
    const value = field(name)
    if (value !== undefined) entry[name] = value
  }
  return entry
}

/** Puts every tracked file the website step changed back to the checkout's HEAD. */
function restoreWebsite(context: Context, site: string): void {
  const changed = context.run(['git', 'diff', '--name-only', 'HEAD'], { cwd: site }).stdout.trim()
  if (changed) context.run(['git', 'checkout', '--quiet', 'HEAD', '--', ...changed.split('\n')], { cwd: site })
}

/**
 * Step 2: advances the tool's entry in the website's project registry to the tag with the website's own synchronizer,
 * given the tap commit that carries the formula for the tag, then commits that file alone and pushes it. On any
 * failure before the commit, the website checkout is put back as it was.
 */
export function advanceWebsite(
  context: Context,
  tool: string,
  tag: string,
  dryRun: boolean,
  registry: readonly RegistryEntry[]
): void {
  const available = registry.some((entry) => entry.key === WEBSITE && entry.state === 'available')
  const site = available ? repositoryPath(context, WEBSITE) : undefined
  if (!site || !existsSync(site)) throw new StepError(`${WEBSITE} is not checked out on this machine`)
  must(context, ['git', 'fetch', '--quiet', 'origin'], { cwd: site })
  const branch = defaultBranch(context, site)
  const entry = websiteEntry(
    must(context, ['git', 'show', `origin/${branch}:${WEBSITE_REGISTRY}`], { cwd: site }),
    tool
  )
  if (!entry) {
    context.log(`website: ${tool} has no entry in ${WEBSITE_REGISTRY}; nothing to advance`)
    return
  }
  if (entry.kind !== 'tool') {
    context.log(`website: ${tool} is a ${entry.kind ?? 'kindless'} entry, not a released tool; nothing to advance`)
    return
  }
  const listed = entry.version ?? ''
  if (!VERSION.test(listed)) throw new StepError(`${tool} has version ${JSON.stringify(listed)}, not vX.Y.Z`)
  const order = compareVersions(listed, tag)
  if (order === 0) {
    context.log(`website: ${tool} already at ${tag}`)
    return
  }
  if (order > 0) {
    context.log(`website: ${tool} at ${listed} is newer than ${tag}; left as it is`)
    return
  }

  const tap = repositoryPath(context, TAP)
  if (!tap) throw new StepError(`${TAP} is not checked out in the local KI registry`)
  const formula = `Formula/${tool}.rb`
  const tapBase = defaultBranch(context, tap)
  const tapCommit = must(context, ['git', 'log', '-1', '--format=%H', `origin/${tapBase}`, '--', formula], {
    cwd: tap
  }).trim()
  const atTap = formulaRelease(context, tap, must(context, ['git', 'show', `${tapCommit}:${formula}`], { cwd: tap }))
  const problem = checkoutProblem(context, site, branch, dryRun)
  if (problem) throw new StepError(problem)
  if (atTap.version !== tag) {
    if (dryRun && compareVersions(atTap.version, tag) < 0) {
      context.log(`website: would advance ${tool} ${listed} -> ${tag} once the tap merge lands, commit and push`)
      return
    }
    throw new StepError(`${formula} on the tap's ${tapBase} is at ${atTap.version}, not ${tag}`)
  }
  if (dryRun) {
    context.log(`website: would advance ${tool} ${listed} -> ${tag} with tap commit ${tapCommit}, commit and push`)
    return
  }

  const token = must(context, ['gh', 'auth', 'token']).trim()
  try {
    must(context, ['bun', 'install', '--frozen-lockfile'], { cwd: site })
    must(context, ['bun', 'test', SYNCHRONIZER_TEST], { cwd: site })
    must(
      context,
      [
        'bun',
        SYNCHRONIZER,
        '--tool',
        tool,
        '--version',
        tag,
        '--source-repository',
        atTap.source_repository,
        '--tap-commit',
        tapCommit,
        '--formula-path',
        formula
      ],
      { cwd: site, env: { GITHUB_TOKEN: token, GH_TOKEN: token } }
    )
    const changed = must(context, ['git', 'diff', '--name-only', 'HEAD'], { cwd: site }).trim()
    if (!changed) {
      context.log(`website: ${tool} already at ${tag}`)
      return
    }
    if (changed !== WEBSITE_REGISTRY)
      throw new StepError(`the synchronizer changed an unexpected path: ${changed.split('\n').join(', ')}`)
    must(
      context,
      ['git', 'commit', '--quiet', '-m', `chore(tooling): advertise ${tool} ${tag}`, '--', WEBSITE_REGISTRY],
      {
        cwd: site
      }
    )
  } catch (error) {
    restoreWebsite(context, site)
    throw error
  }
  if (context.run(['git', 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], { cwd: site }).code !== 0)
    throw new StepError(`committed ${tool} ${listed} -> ${tag} but the push failed; push it by hand`)
  context.log(`website: advanced ${tool} ${listed} -> ${tag}, pushed`)
}

/** Step 3, for `ki`: moves `.github/ki-version` in every registered checkout that carries one. Returns the skip count. */
export function bumpPins(context: Context, tag: string, dryRun: boolean, registry: readonly RegistryEntry[]): number {
  let attention = 0
  const skip = (key: string, reason: string) => {
    attention++
    context.log(`pin ${key}: skipped, ${reason}`)
  }
  for (const entry of registry) {
    const path = entry.state === 'available' ? repositoryPath(context, entry.key) : undefined
    if (!path || !existsSync(path)) {
      context.log(`pin ${entry.key}: not checked out on this machine; not checked`)
      continue
    }
    if (!existsSync(join(path, PIN))) continue
    try {
      if (context.run(['git', 'fetch', '--quiet', 'origin'], { cwd: path }).code !== 0) {
        skip(entry.key, 'fetch failed')
        continue
      }
      const branch = defaultBranch(context, path)
      const remote = context.run(['git', 'show', `origin/${branch}:${PIN}`], { cwd: path })
      if (remote.code !== 0) {
        skip(entry.key, `no ${PIN} on origin/${branch}`)
        continue
      }
      const pin = remote.stdout.trim()
      if (!VERSION.test(pin)) {
        skip(entry.key, `${PIN} holds ${JSON.stringify(pin)}, not vX.Y.Z`)
        continue
      }
      const order = compareVersions(pin, tag)
      if (order === 0) {
        context.log(`pin ${entry.key}: already at ${tag}`)
        continue
      }
      if (order > 0) {
        context.log(`pin ${entry.key}: at ${pin}, newer than ${tag}; left as it is`)
        continue
      }
      const problem = checkoutProblem(context, path, branch, dryRun)
      if (problem) {
        skip(entry.key, problem)
        continue
      }
      if (dryRun) {
        context.log(`pin ${entry.key}: would move ${pin} -> ${tag}, commit and push`)
        continue
      }
      writeFileSync(join(path, PIN), `${tag}\n`)
      const commit = context.run(['git', 'commit', '--quiet', '-m', `chore(ci): install ki ${tag}`, '--', PIN], {
        cwd: path
      })
      if (commit.code !== 0) {
        context.run(['git', 'checkout', '--', PIN], { cwd: path })
        skip(entry.key, `commit refused: ${(commit.stderr || commit.stdout).trim().split('\n').pop() ?? ''}`)
        continue
      }
      if (context.run(['git', 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], { cwd: path }).code !== 0) {
        skip(entry.key, `committed ${pin} -> ${tag} but the push failed; push it by hand`)
        continue
      }
      context.log(`pin ${entry.key}: moved ${pin} -> ${tag}, pushed`)
    } catch (error) {
      skip(entry.key, error instanceof Error ? error.message : String(error))
    }
  }
  return attention
}

/** Runs the sweep and returns the process exit code: 0 when everything is done or already current. */
export async function postRelease(context: Context, options: Options): Promise<number> {
  let registry: RegistryEntry[]
  let release: Release | undefined
  try {
    registry = readRegistry(context)
    release = await advanceTap(context, options, registry)
  } catch (error) {
    context.log(`tap: failed, ${error instanceof Error ? error.message : String(error)}`)
    context.log('website: not attempted, since the tap step did not finish')
    if (options.tool === 'ki') context.log('pin: not attempted, since the tap step did not finish')
    return 1
  }
  if (!release) return 0
  let attention = 0
  try {
    advanceWebsite(context, options.tool, release.tag_name, options.dryRun, registry)
  } catch (error) {
    attention++
    context.log(`website: failed, ${error instanceof Error ? error.message : String(error)}`)
  }
  if (options.tool === 'ki') attention += bumpPins(context, release.tag_name, options.dryRun, registry)
  if (attention > 0) context.log(`post-release: ${attention} repository(ies) need attention`)
  return attention > 0 ? 1 : 0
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
    start: startProcess,
    log: (line) => process.stdout.write(`${line}\n`)
  }
  process.exitCode = await postRelease(context, options)
}
