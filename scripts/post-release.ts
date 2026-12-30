#!/usr/bin/env bun
/**
 * The local post-release sweep, run by the owner with `gh` as themselves on their Mac after a tool's release workflow
 * has built, tested, signed and published an immutable GitHub release:
 *
 *   scripts/post-release.ts [--dry-run] <tool> [<tag>]
 *
 * 1. Tap: in a scratch worktree of the tap's `main`, of its own under the temporary folder, moves the tap's own
 *    `.github/ki-version` to the tag for `ki` in one commit, then advances `Formula/<tool>.rb` in the next with the tap's
 *    `scripts/propose-tool-release.rb`, which downloads each new release URL and writes its checksum. It runs the quick
 *    checks, which touch nothing installed: `ki repo audit`, the two Ruby tests and `brew style` on the formula file.
 *    Only if they pass, it pushes the exact commit it checked straight to `main` as an ordinary fast-forward, with no
 *    pull request and no GitHub run; if `main` moved meanwhile the push is refused and nothing changes. Then, and also
 *    when the formula was already at the release, it runs a normal `brew update`, `brew upgrade` (or `brew install`)
 *    and `brew test` of the formula on this Mac and checks that Homebrew installed the release. A failure names the
 *    command and the formula commit, and points to the tap's formula releases guide for the revert.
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
 * success only checks Homebrew again; a tag older than the tap's formula ends the sweep before the website and pins.
 * `--dry-run` fetches, then prints the same lines as "would" without writing, checking, pushing or touching Homebrew.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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

export interface Options {
  readonly tool: string
  readonly tag?: string
  readonly dryRun: boolean
}

export interface Context {
  readonly run: Run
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
const GUIDE = 'docs/guides/maintainer/formula-releases.md'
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
 * The tap's own ki pin at the base commit when it must move to `tag` with the `ki` formula, or undefined when the tool
 * is not `ki`, the tap carries no pin, or the pin is not older. The tap's CI workflow installs the ki this pin names to
 * audit the tap, so the pin moves with the formula it was released beside.
 */
function tapPinBehind(context: Context, tap: string, base: string, tool: string, tag: string): string | undefined {
  if (tool !== 'ki') return undefined
  const remote = context.run(['git', 'show', `${base}:${PIN}`], { cwd: tap })
  if (remote.code !== 0) return undefined
  const pin = remote.stdout.trim()
  if (!VERSION.test(pin)) throw new StepError(`the tap's ${PIN} holds ${JSON.stringify(pin)}, not vX.Y.Z`)
  return compareVersions(pin, tag) < 0 ? pin : undefined
}

/** The Homebrew tap name for a tap repository, such as `knowledgeislands/tap` for `knowledgeislands/homebrew-tap`. */
export function tapName(identity: string): string {
  const [owner = '', name = ''] = identity.split('/')
  return `${owner}/${name.replace(/^homebrew-/, '')}`
}

/** No second update after the run's own `brew update`, and no hints in the output. */
const BREW_ENV: Readonly<Record<string, string>> = { HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_ENV_HINTS: '1' }

/** A Ruby backtrace line, as Homebrew prints after a failure's message; left out of the quoted tail. */
const BACKTRACE = /^\s*\S+\.rb:\d+:in /

/** Runs a command and returns its output, or throws naming it and quoting the last 20 lines of its output. */
function check(context: Context, command: readonly string[], options: CommandOptions = {}): string {
  const result = context.run(command, { ...options, env: BREW_ENV })
  if (result.code === 0) return result.stdout
  const tail = `${result.stdout}\n${result.stderr}`
    .trim()
    .split('\n')
    .filter((line) => !BACKTRACE.test(line))
    .slice(-20)
    .join('\n')
  throw new StepError(`${command.join(' ')} failed (exit ${result.code})${tail ? `\n${tail}` : ''}`)
}

/**
 * Commits the pin and the formula in a scratch worktree of the `base` commit, runs the quick checks on them and pushes
 * the exact commit checked to `branch`, a fast-forward of `base`. Returns the formula commit. The scratch folder is the
 * run's own and sits outside every hidden folder, where Homebrew's formula style rules apply; it is removed whatever
 * happens.
 */
function landFormula(
  context: Context,
  tap: string,
  formula: string,
  release: Release,
  branch: string,
  base: string,
  pin: string | undefined
): string {
  const tool = formula.slice('Formula/'.length, -'.rb'.length)
  const scratch = mkdtempSync(join(tmpdir(), 'ki-post-release-'))
  const worktree = join(scratch, TAP)
  try {
    must(context, ['git', 'worktree', 'add', '--quiet', '--detach', worktree, base], { cwd: tap })
    const commit = (message: string, path: string) =>
      must(context, ['git', 'commit', '--quiet', '-m', message, '--', path], { cwd: worktree })
    if (pin !== undefined) {
      writeFileSync(join(worktree, PIN), `${release.tag_name}\n`)
      commit(`chore(ci): install ki ${release.tag_name}`, PIN)
    }
    must(context, ['ruby', 'scripts/propose-tool-release.rb', formula, '/dev/stdin'], {
      cwd: worktree,
      input: JSON.stringify(release)
    })
    commit(`chore(formula): advance ${tool} to ${release.tag_name}`, formula)
    const sha = must(context, ['git', 'rev-parse', 'HEAD'], { cwd: worktree }).trim()
    const checks = [
      ['ki', 'repo', 'audit', '--repo', worktree],
      ['ruby', 'test/tool-release-events-test.rb'],
      ['ruby', 'test/propose-tool-release-test.rb'],
      ['brew', 'style', join(worktree, formula)]
    ]
    for (const command of checks) check(context, command, { cwd: worktree })
    context.log(`tap: quick checks passed on ${sha.slice(0, 12)} (ki repo audit, Ruby tests, brew style)`)
    const pushed = context.run(['git', 'push', '--quiet', 'origin', `${sha}:refs/heads/${branch}`], { cwd: worktree })
    if (pushed.code !== 0)
      throw new StepError(
        `the push of ${sha.slice(0, 12)} to ${branch} was refused, so ${branch} is as it was; if ${branch} moved since this run began, run again: ${(pushed.stderr || pushed.stdout).trim()}`
      )
    return sha
  } finally {
    context.run(['git', 'worktree', 'remove', '--force', worktree], { cwd: tap })
    rmSync(scratch, { recursive: true, force: true })
  }
}

/**
 * After the push, or when the formula was already at the release: a normal Homebrew update, upgrade (or install) and
 * test of the formula on this Mac, all idempotent, then a check that the version Homebrew installed is the release's. A
 * failure names the command and the formula commit on `branch`, and points to the guide that reverts it.
 */
function upgradeHomebrew(context: Context, name: string, tag: string, branch: string, formulaCommit: string): void {
  const installed = context.run(['brew', 'list', '--versions', name], { env: BREW_ENV }).code === 0
  try {
    check(context, ['brew', 'update', '--quiet'])
    check(context, ['brew', installed ? 'upgrade' : 'install', name])
    check(context, ['brew', 'test', name])
    const info = check(context, ['brew', 'info', '--json=v2', name])
    const linked = (JSON.parse(info || '{}') as { formulae?: { linked_keg?: string }[] }).formulae?.[0]?.linked_keg
    const version = linked?.replace(/_\d+$/, '')
    if (`v${version}` !== tag)
      throw new StepError(`brew info ${name} reports ${version ?? 'no linked version'}, not ${tag}`)
  } catch (error) {
    throw new StepError(
      [
        `the formula is on ${branch} at ${formulaCommit}, but ${error instanceof Error ? error.message : String(error)}`,
        `If the formula is at fault, revert that commit as the tap's ${GUIDE} sets; the other mend is a new release.`
      ].join('\n')
    )
  }
  context.log(`tap: ${installed ? 'upgraded' : 'installed'}, tested and found ${name} at ${tag} on this Mac`)
}

/** Step 1: brings the tap's formula to the release, checked, pushed straight to main, then upgraded on this Mac. */
export function advanceTap(context: Context, options: Options, registry: readonly RegistryEntry[]): Release {
  const entry = registry.find((candidate) => candidate.key === TAP)
  const tap = repositoryPath(context, TAP)
  if (!entry || !tap) throw new StepError(`${TAP} is not checked out in the local KI registry`)
  const formula = `Formula/${options.tool}.rb`
  const name = `${tapName(entry.identity)}/${options.tool}`
  const branch = defaultBranch(context, tap)
  must(context, ['git', 'fetch', '--quiet', 'origin'], { cwd: tap })
  const base = must(context, ['git', 'rev-parse', `origin/${branch}`], { cwd: tap }).trim()
  const onMain = context.run(['git', 'show', `${base}:${formula}`], { cwd: tap })
  if (onMain.code !== 0) throw new StepError(`${entry.identity} has no ${formula} on ${branch}`)
  const current = formulaRelease(context, tap, onMain.stdout)
  const release = resolveRelease(context, current.source_repository, options.tag)
  const tag = release.tag_name
  const order = compareVersions(current.version, tag)
  if (order > 0)
    throw new StepError(`${formula} is at ${current.version}, newer than ${tag}, so nothing is swept for ${tag}`)
  const pin = order < 0 ? tapPinBehind(context, tap, base, options.tool, tag) : undefined
  if (order === 0) context.log(`tap: ${formula} already at ${tag}`)
  if (options.dryRun) {
    if (pin) context.log(`tap: would move the tap's ${PIN} ${pin} -> ${tag}, before the formula`)
    if (order < 0)
      context.log(`tap: would advance ${formula} ${current.version} -> ${tag}, check and push to ${branch}`)
    context.log(`tap: would upgrade, test and check ${name} on this Mac`)
    return release
  }
  let formulaCommit: string
  if (order < 0) {
    formulaCommit = landFormula(context, tap, formula, release, branch, base, pin)
    if (pin) context.log(`tap: pushed ${branch} moving the tap's ${PIN} ${pin} -> ${tag}`)
    context.log(
      `tap: pushed ${branch} at ${formulaCommit.slice(0, 12)} advancing ${formula} ${current.version} -> ${tag}`
    )
  } else formulaCommit = must(context, ['git', 'log', '-1', '--format=%H', base, '--', formula], { cwd: tap }).trim()
  upgradeHomebrew(context, name, tag, branch, formulaCommit)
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
      context.log(`website: would advance ${tool} ${listed} -> ${tag} once the tap push lands, commit and push`)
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
export function postRelease(context: Context, options: Options): number {
  let registry: RegistryEntry[]
  let release: Release
  try {
    registry = readRegistry(context)
    release = advanceTap(context, options, registry)
  } catch (error) {
    context.log(`tap: failed, ${error instanceof Error ? error.message : String(error)}`)
    context.log('website: not attempted, since the tap step did not finish')
    if (options.tool === 'ki') context.log('pin: not attempted, since the tap step did not finish')
    return 1
  }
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
  const context: Context = { run: runProcess, log: (line) => process.stdout.write(`${line}\n`) }
  process.exitCode = postRelease(context, options)
}
