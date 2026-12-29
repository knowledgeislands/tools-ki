import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
  advanceTap,
  advanceWebsite,
  bumpPins,
  type CommandResult,
  type Context,
  compareVersions,
  type HomebrewState,
  homebrewState,
  parseArgs,
  postRelease,
  type Run,
  runProcess,
  tapName,
  websiteEntry
} from '../../scripts/post-release.ts'
import { tempDir } from './temp-dir.ts'

// The post-release script drives real git against throwaway bare remotes here; `ki`, `gh`, `brew`, the tap's Ruby
// scripts and tests and the website's Bun synchronizer are faked, since they reach the local registry, GitHub, Homebrew
// and release downloads. The fake Homebrew keeps its Cellar and links in a throwaway folder, and its installed tap is a
// clone of the tap's bare remote, so the tests can see what the checks read and what they leave behind.

const ENV_KEYS = [
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_NOSYSTEM',
  'KI_STATE_HOME'
] as const
const saved = new Map<string, string | undefined>()

beforeAll(() => {
  const values: Record<(typeof ENV_KEYS)[number], string> = {
    GIT_AUTHOR_NAME: 'post-release test',
    GIT_AUTHOR_EMAIL: 'post-release@ki.invalid',
    GIT_COMMITTER_NAME: 'post-release test',
    GIT_COMMITTER_EMAIL: 'post-release@ki.invalid',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    // The scratch worktree and the Homebrew record live here, never in the real state folder.
    KI_STATE_HOME: tempDir('ki-post-release-state-')
  }
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key])
    process.env[key] = values[key]
  }
})

afterAll(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

const ok = (stdout = ''): CommandResult => ({ code: 0, stdout, stderr: '' })
const fail = (stderr = 'failed'): CommandResult => ({ code: 1, stdout: '', stderr })

function git(cwd: string, ...args: string[]): string {
  const result = runProcess(['git', ...args], { cwd })
  if (result.code !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  return result.stdout.trim()
}

interface Repo {
  readonly bare: string
  readonly work: string
}

/** A bare remote with `main` and a clone of it, seeded with the given files in one commit. */
function makeRepo(root: string, name: string, files: Record<string, string>): Repo {
  const bare = join(root, 'remotes', `${name}.git`)
  const work = join(root, 'checkouts', name)
  runProcess(['mkdir', '-p', bare, join(root, 'checkouts')])
  git(bare, 'init', '--quiet', '--bare', '-b', 'main')
  git(join(root, 'checkouts'), 'clone', '--quiet', bare, name)
  git(work, 'symbolic-ref', 'HEAD', 'refs/heads/main')
  for (const [path, content] of Object.entries(files)) {
    runProcess(['mkdir', '-p', join(work, path, '..')])
    writeFileSync(join(work, path), content)
  }
  git(work, 'add', '.')
  git(work, 'commit', '--quiet', '-m', 'seed')
  git(work, 'push', '--quiet', '-u', 'origin', 'main')
  git(work, 'remote', 'set-head', 'origin', 'main')
  return { bare, work }
}

/** Commits a change straight to the remote's main through a second clone, so the first checkout trails it. */
function advanceRemote(root: string, repo: Repo, path: string, content: string): void {
  const other = join(root, 'others', repo.bare.split('/').pop() ?? 'other')
  runProcess(['mkdir', '-p', join(root, 'others')])
  git(join(root, 'others'), 'clone', '--quiet', repo.bare, other)
  writeFileSync(join(other, path), content)
  git(other, 'commit', '--quiet', '-am', 'remote change')
  git(other, 'push', '--quiet', 'origin', 'main')
}

interface Fakes {
  readonly registry: { key: string; identity: string; state: string; path?: string }[]
  readonly gh?: (args: readonly string[]) => CommandResult
  /** Stands in for the website's synchronizer; by default it moves the entry's four version pins as the real one does. */
  readonly sync?: (args: readonly string[], cwd: string) => CommandResult
  readonly brew?: FakeBrew
  /** Checks that fail, by the start of their command line, such as `brew audit`. */
  readonly failing?: readonly string[]
}

/** A fake Homebrew: an installed tap checkout, a Cellar and a prefix holding the `opt` and `linked` links. */
interface FakeBrew {
  readonly tapDir: string
  readonly cellar: string
  readonly prefix: string
  /** The formula versions each Homebrew-state check saw in the installed tap, as `<verb> <version>`. */
  readonly seen: string[]
  /** When set, `brew install` creates the keg and then fails, as a broken formula would. */
  installBreaks?: boolean
}

const keg = (version: string) => version.replace(/^v/, '')

function linkKeg(brew: FakeBrew, tool: string, version: string): void {
  const linked = join(brew.prefix, 'var/homebrew/linked', tool)
  const opt = join(brew.prefix, 'opt', tool)
  for (const path of [linked, opt]) {
    rmSync(path, { force: true })
    mkdirSync(join(path, '..'), { recursive: true })
  }
  symlinkSync(join('../../../Cellar', tool, version), linked)
  symlinkSync(join('../Cellar', tool, version), opt)
}

function fakeBrew(brew: FakeBrew, args: readonly string[]): CommandResult {
  const [verb, ...rest] = args
  const target = rest.at(-1) ?? ''
  const tool = target.split('/').pop() ?? ''
  const tapVersion = () =>
    /\/download\/(v\d+\.\d+\.\d+)\//.exec(readFileSync(join(brew.tapDir, 'Formula', `${tool}.rb`), 'utf8'))?.[1] ?? ''
  const kegs = () => homebrewState(brew.cellar, brew.prefix, tool).kegs
  switch (verb) {
    case '--repository':
      return ok(`${brew.tapDir}\n`)
    case '--cellar':
      return ok(`${brew.cellar}\n`)
    case '--prefix':
      return ok(`${brew.prefix}\n`)
    case 'style':
      brew.seen.push(`style ${/\/download\/(v\d+\.\d+\.\d+)\//.exec(readFileSync(target, 'utf8'))?.[1] ?? ''}`)
      return ok()
    case 'audit':
    case 'test':
      brew.seen.push(`${verb} ${tapVersion()}`)
      return ok()
    case 'install':
    case 'reinstall': {
      const version = tapVersion()
      brew.seen.push(`${verb} ${version}`)
      mkdirSync(join(brew.cellar, tool, keg(version), 'bin'), { recursive: true })
      if (brew.installBreaks) return fail('Error: An exception occurred within a child process')
      linkKeg(brew, tool, keg(version))
      return ok()
    }
    case 'unlink':
      rmSync(join(brew.prefix, 'var/homebrew/linked', target), { force: true })
      return ok()
    case 'link': {
      const latest = [...kegs()].sort((a, b) => compareVersions(`v${a}`, `v${b}`)).pop()
      if (latest) linkKeg(brew, target, latest)
      return ok()
    }
    case 'uninstall':
      for (const path of [
        join(brew.cellar, target),
        join(brew.prefix, 'opt', target),
        join(brew.prefix, 'var/homebrew/linked', target)
      ])
        rmSync(path, { recursive: true, force: true })
      return ok()
    default:
      return fail(`unexpected brew ${args.join(' ')}`)
  }
}

const REGISTRY = 'apps/site/src/_data/projects.json5'

/** The real synchronizer's edit: every occurrence of the listed version in the tool's block becomes the new one. */
function syncRegistry(args: readonly string[], cwd: string): CommandResult {
  const value = (name: string) => args[args.indexOf(`--${name}`) + 1] ?? ''
  const path = join(cwd, REGISTRY)
  const source = readFileSync(path, 'utf8')
  const start = source.indexOf(`slug: '${value('tool')}'`)
  const end = source.indexOf('\n  }', start)
  const listed = websiteEntry(source, value('tool'))?.version ?? ''
  const block = source.slice(start, end).replaceAll(listed, value('version'))
  writeFileSync(path, `${source.slice(0, start)}${block}${source.slice(end)}`)
  return ok(`${value('tool')} ${value('version')}: registry update prepared\n`)
}

/** Real git; `ki`, `gh`, `ruby` and `bun` faked. Records every command. */
function fakeRun(fakes: Fakes, calls: string[][], envs: (Record<string, string> | undefined)[] = []): Run {
  return (command, options) => {
    calls.push([...command])
    envs.push(options?.env ? { ...options.env } : undefined)
    const [program, ...args] = command
    if (program === 'bun') {
      if (args[0] === 'install' || args[0] === 'test') return ok()
      return (fakes.sync ?? syncRegistry)(args, options?.cwd ?? '')
    }
    if (program === 'gh' && args[0] === 'auth') return ok('gho_token\n')
    const failing = fakes.failing?.find((prefix) => command.join(' ').startsWith(prefix))
    if (failing) return { code: 1, stdout: `${failing}: first line\n${failing}: the reason`, stderr: '' }
    if (program === 'brew') return fakes.brew ? fakeBrew(fakes.brew, args) : fail('brew not expected')
    if (program === 'ki' && args[1] === 'audit') return ok('summary: PASS\n')
    if (program === 'ki') {
      if (args[0] === 'registry') {
        const document = JSON.stringify({
          schema: 'ki/registry/v1',
          repositories: fakes.registry.map(({ key, identity, state }) => ({ key, identity, state }))
        })
        // Like the real command, exit 1 while an entry is unavailable but still print the document.
        const unavailable = fakes.registry.some((entry) => entry.state !== 'available')
        return { code: unavailable ? 1 : 0, stdout: document, stderr: '' }
      }
      const entry = fakes.registry.find((candidate) => candidate.key === args[2])
      return entry?.path ? ok(`${entry.path}\n`) : fail('not registered')
    }
    if (program === 'gh') return fakes.gh?.(args) ?? fail('gh not expected')
    if (program === 'ruby') {
      if (args[0]?.startsWith('test/')) return ok('0 failures\n')
      const source = options?.input ?? ''
      if (args[0] === 'scripts/tool-release-events.rb') {
        const match = /github\.com\/([^/]+\/[^/]+)\/releases\/download\/(v\d+\.\d+\.\d+)\//.exec(source)
        return match ? ok(JSON.stringify({ source_repository: match[1], version: match[2] })) : fail('bad formula')
      }
      const tag = (JSON.parse(source) as { tag_name: string }).tag_name
      const path = join(options?.cwd ?? '', args[1] ?? '')
      writeFileSync(path, readFileSync(path, 'utf8').replace(/v\d+\.\d+\.\d+/g, tag))
      return ok()
    }
    return runProcess(command, options)
  }
}

function context(run: Run, lines: string[]): Context {
  return { run, start: async (command, options) => run(command, options), log: (line) => lines.push(line) }
}

const release = (tag: string, immutable = true) =>
  ok(JSON.stringify({ tag_name: tag, draft: false, prerelease: false, immutable }))

const formula = (version: string) =>
  `class Ki < Formula\n  url "https://github.com/knowledgeislands/tools-ki/releases/download/${version}/ki-${version}-darwin-arm64.tar.gz"\n  sha256 "${'0'.repeat(64)}"\nend\n`

const toolBlock = (slug: string, version: string, kind = 'tool') =>
  [
    '  {',
    `    slug: '${slug}',`,
    `    kind: '${kind}',`,
    `    repository: 'https://github.com/knowledgeislands/tools-${slug}',`,
    `    version: '${version}',`,
    `    installer: 'https://raw.githubusercontent.com/knowledgeislands/tools-${slug}/${version}/install.sh',`,
    `    manual: 'https://github.com/knowledgeislands/tools-${slug}/blob/${version}/README.md',`,
    `    changelog: 'https://github.com/knowledgeislands/tools-${slug}/blob/${version}/CHANGELOG.md'`,
    '  }'
  ].join('\n')

/** The website's project registry, holding a `ki` tool entry at the given version and an `mcp-x` entry. */
const projects = (version: string) =>
  `// Projects.\n[\n${toolBlock('ki', version)},\n${toolBlock('mcp-x', 'v1.0.0', 'mcp')}\n]\n`

/** A tap whose `ki` formula is at the given version and a website whose `ki` entry is at the other, both registered. */
function siteFixture(tapVersion: string, siteVersion: string) {
  const root = tempDir('ki-post-release-site-')
  const tap = makeRepo(root, 'homebrew-tap', { 'Formula/ki.rb': formula(tapVersion) })
  const site = makeRepo(root, 'apps-knowledgeislands.info', { [REGISTRY]: projects(siteVersion), 'README.md': 'x\n' })
  const registry = [
    { key: 'homebrew-tap', identity: 'knowledgeislands/homebrew-tap', state: 'available', path: tap.work },
    {
      key: 'apps-knowledgeislands.info',
      identity: 'knowledgeislands/apps-knowledgeislands.info',
      state: 'available',
      path: site.work
    }
  ]
  return { root, tap, site, registry }
}

describe('arguments', () => {
  test('takes a tool, an optional exact tag and --dry-run anywhere', () => {
    expect(parseArgs(['ki'])).toEqual({ tool: 'ki', dryRun: false })
    expect(parseArgs(['--dry-run', 'git-almanac', 'v1.2.3'])).toEqual({
      tool: 'git-almanac',
      tag: 'v1.2.3',
      dryRun: true
    })
  })

  test('refuses a missing tool, extra arguments, unknown options and inexact tags', () => {
    expect(() => parseArgs([])).toThrow('usage:')
    expect(() => parseArgs(['ki', 'v1.0.0', 'more'])).toThrow('usage:')
    expect(() => parseArgs(['ki', '--force'])).toThrow('unknown option --force')
    expect(() => parseArgs(['Ki'])).toThrow('invalid tool name')
    expect(() => parseArgs(['ki', '1.0.0'])).toThrow('exact vX.Y.Z')
  })

  test('compares versions numerically', () => {
    expect(compareVersions('v0.9.0', 'v0.10.0')).toBeLessThan(0)
    expect(compareVersions('v1.0.0', 'v1.0.0')).toBe(0)
    expect(compareVersions('v2.0.0', 'v1.99.99')).toBeGreaterThan(0)
    expect(() => compareVersions('1.0.0', 'v1.0.0')).toThrow('not an exact')
  })
})

describe('pin bump', () => {
  test('moves older pins on clean checkouts, skips dirty and diverged ones, and is a no-op the second time', () => {
    const root = tempDir('ki-post-release-pins-')
    const pin = (version: string) => ({ '.github/ki-version': `${version}\n`, 'README.md': 'x\n' })
    const current = makeRepo(root, 'current', pin('v0.27.4'))
    const old = makeRepo(root, 'old', pin('v0.27.2'))
    const behind = makeRepo(root, 'behind', pin('v0.27.2'))
    advanceRemote(root, behind, 'README.md', 'remote\n')
    const dirty = makeRepo(root, 'dirty', pin('v0.27.2'))
    writeFileSync(join(dirty.work, 'README.md'), 'local edit\n')
    const ahead = makeRepo(root, 'ahead', pin('v0.27.2'))
    writeFileSync(join(ahead.work, 'README.md'), 'unpushed\n')
    git(ahead.work, 'commit', '--quiet', '-am', 'unpushed')
    const newer = makeRepo(root, 'newer', pin('v0.28.0'))
    const none = makeRepo(root, 'none', { 'README.md': 'x\n' })
    const registry = [
      ...Object.entries({ current, old, behind, dirty, ahead, newer, none }).map(([key, repo]) => ({
        key,
        identity: `knowledgeislands/${key}`,
        state: 'available',
        path: repo.work
      })),
      { key: 'elsewhere', identity: 'knowledgeislands/elsewhere', state: 'unavailable' }
    ]
    const calls: string[][] = []
    const lines: string[] = []
    const run = fakeRun({ registry }, calls)

    expect(bumpPins(context(run, lines), 'v0.27.4', true, registry)).toBe(2)
    expect(git(old.bare, 'show', 'main:.github/ki-version')).toBe('v0.27.2')
    expect(lines).toContain('pin old: would move v0.27.2 -> v0.27.4, commit and push')
    expect(lines).toContain('pin behind: would move v0.27.2 -> v0.27.4, commit and push')

    lines.length = 0
    expect(bumpPins(context(run, lines), 'v0.27.4', false, registry)).toBe(2)
    expect(lines).toEqual([
      'pin current: already at v0.27.4',
      'pin old: moved v0.27.2 -> v0.27.4, pushed',
      'pin behind: moved v0.27.2 -> v0.27.4, pushed',
      'pin dirty: skipped, dirty checkout (1 changed tracked file(s))',
      'pin ahead: skipped, 1 unpushed commit(s) on main',
      'pin newer: at v0.28.0, newer than v0.27.4; left as it is',
      'pin elsewhere: not checked out on this machine; not checked'
    ])
    expect(git(old.bare, 'show', 'main:.github/ki-version')).toBe('v0.27.4')
    expect(git(old.bare, 'log', '-1', '--format=%s', 'main')).toBe('chore(ci): install ki v0.27.4')
    expect(git(old.bare, 'show', '--name-only', '--format=', 'main')).toBe('.github/ki-version')
    expect(git(behind.bare, 'show', 'main:README.md')).toBe('remote')
    expect(git(dirty.bare, 'show', 'main:.github/ki-version')).toBe('v0.27.2')
    expect(readFileSync(join(dirty.work, 'README.md'), 'utf8')).toBe('local edit\n')

    lines.length = 0
    expect(bumpPins(context(run, lines), 'v0.27.4', false, registry)).toBe(2)
    expect(lines.filter((line) => line.includes('moved'))).toEqual([])
    expect(lines).toContain('pin old: already at v0.27.4')
    expect(lines).toContain('pin behind: already at v0.27.4')
  })

  test('restores the pin when the commit is refused and reports a failed push', () => {
    const root = tempDir('ki-post-release-refused-')
    const refused = makeRepo(root, 'refused', { '.github/ki-version': 'v0.1.0\n' })
    const unpushable = makeRepo(root, 'unpushable', { '.github/ki-version': 'v0.1.0\n' })
    const registry = [
      { key: 'refused', identity: 'o/refused', state: 'available', path: refused.work },
      { key: 'unpushable', identity: 'o/unpushable', state: 'available', path: unpushable.work }
    ]
    const real = fakeRun({ registry }, [])
    const run: Run = (command, options) => {
      if (command[1] === 'commit' && options?.cwd === refused.work) return fail('hook said no')
      if (command[1] === 'push' && options?.cwd === unpushable.work) return fail('rejected')
      return real(command, options)
    }
    const lines: string[] = []
    expect(bumpPins(context(run, lines), 'v0.2.0', false, registry)).toBe(2)
    expect(lines).toEqual([
      'pin refused: skipped, commit refused: hook said no',
      'pin unpushable: skipped, committed v0.1.0 -> v0.2.0 but the push failed; push it by hand'
    ])
    expect(readFileSync(join(refused.work, '.github/ki-version'), 'utf8')).toBe('v0.1.0\n')
  })
})

describe('tap', () => {
  /** A tap at the given version, its installed Homebrew checkout and a Cellar holding `ki` at `installed`, linked. */
  function tapFixture(version: string, files: Record<string, string> = {}, installed: string | null = version) {
    const root = tempDir('ki-post-release-tap-')
    const tap = makeRepo(root, 'homebrew-tap', { 'Formula/ki.rb': formula(version), ...files })
    const registry = [
      { key: 'homebrew-tap', identity: 'knowledgeislands/homebrew-tap', state: 'available', path: tap.work }
    ]
    git(root, 'clone', '--quiet', tap.bare, join(root, 'Taps', 'homebrew-tap'))
    const brew: FakeBrew = {
      tapDir: join(root, 'Taps', 'homebrew-tap'),
      cellar: join(root, 'prefix', 'Cellar'),
      prefix: join(root, 'prefix'),
      seen: []
    }
    if (installed) {
      mkdirSync(join(brew.cellar, 'ki', keg(installed), 'bin'), { recursive: true })
      linkKeg(brew, 'ki', keg(installed))
    }
    const head = () => git(tap.bare, 'rev-parse', 'main')
    const state = (): HomebrewState => homebrewState(brew.cellar, brew.prefix, 'ki')
    const record = () => join(process.env['KI_STATE_HOME'] ?? '', 'post-release', 'homebrew.json')
    return { root, tap, registry, brew, head, state, record }
  }

  const gh = (latest: CommandResult) => (args: readonly string[]) =>
    args.join(' ').startsWith('api repos/knowledgeislands/tools-ki/releases/')
      ? latest
      : fail(`unexpected gh ${args.join(' ')}`)

  /** The installed tap is back on main at its own head, with no local changes. */
  function tapRestored(brew: FakeBrew, head: string) {
    expect(git(brew.tapDir, 'symbolic-ref', '--short', 'HEAD')).toBe('main')
    expect(git(brew.tapDir, 'rev-parse', 'HEAD')).toBe(head)
    expect(git(brew.tapDir, 'status', '--porcelain')).toBe('')
  }

  test('names the Homebrew tap of a tap repository', () => {
    expect(tapName('knowledgeislands/homebrew-tap')).toBe('knowledgeislands/tap')
    expect(tapName('owner/homebrew-tools')).toBe('owner/tools')
  })

  test('checks the new formula on this Mac, pushes straight to main, restores Homebrew, then is a no-op', async () => {
    const { tap, registry, brew, head, state, record } = tapFixture('v0.27.2')
    const seed = head()
    const installedTapHead = git(brew.tapDir, 'rev-parse', 'HEAD')
    const before = state()
    const calls: string[][] = []
    const envs: (Record<string, string> | undefined)[] = []
    const lines: string[] = []
    const run = fakeRun({ registry, gh: gh(release('v0.27.4')), brew }, calls, envs)

    expect((await advanceTap(context(run, lines), { tool: 'ki', dryRun: true }, registry))?.tag_name).toBe('v0.27.4')
    expect(lines).toEqual([
      'tap: would advance Formula/ki.rb v0.27.2 -> v0.27.4',
      "tap: would run the tap's checks on this Mac and, only if all pass, push to main"
    ])
    expect(head()).toBe(seed)
    expect(calls.filter(([program]) => program === 'brew')).toEqual([])

    lines.length = 0
    await advanceTap(context(run, lines), { tool: 'ki', dryRun: false }, registry)
    expect(lines).toEqual([
      expect.stringMatching(
        /^tap: checks passed \(ki repo audit --repo .*; ruby test\/tool-release-events-test\.rb; ruby test\/propose-tool-release-test\.rb; brew style .*Formula\/ki\.rb\)$/
      ),
      'tap: Homebrew checks passed (brew audit --strict --online knowledgeislands/tap/ki; brew install --build-from-source knowledgeislands/tap/ki; brew test knowledgeislands/tap/ki)',
      'tap: pushed main advancing Formula/ki.rb v0.27.2 -> v0.27.4',
      'tap: local checkout level with origin/main'
    ])
    // The Homebrew checks read the new formula through the installed tap, not the copy it held.
    expect(brew.seen).toEqual(['style v0.27.4', 'audit v0.27.4', 'install v0.27.4', 'test v0.27.4'])
    for (const [index, call] of calls.entries())
      if (call[0] === 'brew')
        expect(envs[index]).toMatchObject({ HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_INSTALL_CLEANUP: '1' })
    expect(git(tap.bare, 'log', '-1', '--format=%s', 'main')).toBe('chore(formula): advance ki to v0.27.4')
    expect(git(tap.bare, 'rev-list', '--count', `${seed}..main`)).toBe('1')
    expect(git(tap.bare, 'branch', '--list')).toBe('* main')
    expect(readFileSync(join(tap.work, 'Formula/ki.rb'), 'utf8')).toContain('/v0.27.4/ki-v0.27.4-')
    expect(git(tap.work, 'worktree', 'list').split('\n')).toHaveLength(1)
    // The scratch worktree sat under ki's state folder, outside the checkout and its Git directory.
    const added = calls.find(([program, verb, sub]) => program === 'git' && verb === 'worktree' && sub === 'add')
    expect(added?.[5]).toBe(join(process.env['KI_STATE_HOME'] ?? '', 'post-release', 'homebrew-tap-ki'))
    tapRestored(brew, installedTapHead)
    expect(state()).toEqual(before)
    expect(existsSync(record())).toBe(false)
    expect(calls.some(([program, verb]) => program === 'gh' && verb !== 'api')).toBe(false)

    lines.length = 0
    calls.length = 0
    await advanceTap(context(run, lines), { tool: 'ki', dryRun: false }, registry)
    expect(lines).toEqual(['tap: Formula/ki.rb already at v0.27.4'])
    expect(calls.filter(([program, verb]) => (program === 'gh' && verb !== 'api') || program === 'brew')).toEqual([])
  })

  test('runs the audit, Ruby tests and style side by side, and the Homebrew-state checks one at a time after', async () => {
    const { registry, brew } = tapFixture('v0.27.2')
    const run = fakeRun({ registry, gh: gh(release('v0.27.4')), brew }, [])
    const events: string[] = []
    let running = 0
    let most = 0
    const ctx: Context = {
      run: (command, options) => {
        if (command[0] === 'brew' && ['audit', 'install', 'test'].includes(command[1] ?? '')) {
          expect(running).toBe(0)
          events.push(`run ${command[1]}`)
        }
        return run(command, options)
      },
      start: async (command, options) => {
        running++
        most = Math.max(most, running)
        events.push(`start ${command[1]}`)
        await new Promise((resolve) => setTimeout(resolve, 5))
        running--
        return run(command, options)
      },
      log: () => undefined
    }
    await advanceTap(ctx, { tool: 'ki', dryRun: false }, registry)
    expect(most).toBe(4)
    expect(events).toEqual([
      'start repo',
      'start test/tool-release-events-test.rb',
      'start test/propose-tool-release-test.rb',
      'start style',
      'run audit',
      'run install',
      'run test'
    ])
  })

  test("moves the tap's own ki pin in its own commit before the formula's", async () => {
    const { tap, registry, brew, head } = tapFixture('v0.27.2', { '.github/ki-version': 'v0.27.2\n' })
    const seed = head()
    const lines: string[] = []
    const run = fakeRun({ registry, gh: gh(release('v0.27.4')), brew }, [])

    await advanceTap(context(run, lines), { tool: 'ki', dryRun: true }, registry)
    expect(lines).toEqual([
      "tap: would move the tap's .github/ki-version v0.27.2 -> v0.27.4, before the formula",
      'tap: would advance Formula/ki.rb v0.27.2 -> v0.27.4',
      "tap: would run the tap's checks on this Mac and, only if all pass, push to main"
    ])

    lines.length = 0
    await advanceTap(context(run, lines), { tool: 'ki', dryRun: false }, registry)
    expect(lines.slice(2, 4)).toEqual([
      "tap: pushed main moving the tap's .github/ki-version v0.27.2 -> v0.27.4",
      'tap: pushed main advancing Formula/ki.rb v0.27.2 -> v0.27.4'
    ])
    const commits = git(tap.bare, 'log', '--reverse', '--format=%H %s', `${seed}..main`).split('\n')
    expect(commits.map((line) => line.slice(41))).toEqual([
      'chore(ci): install ki v0.27.4',
      'chore(formula): advance ki to v0.27.4'
    ])
    const [pinCommit, formulaCommit] = commits.map((line) => line.slice(0, 40))
    expect(git(tap.bare, 'show', '--name-only', '--format=', pinCommit ?? '')).toBe('.github/ki-version')
    expect(git(tap.bare, 'show', '--name-only', '--format=', formulaCommit ?? '')).toBe('Formula/ki.rb')

    // The pin step then finds the tap's pin already moved.
    lines.length = 0
    expect(bumpPins(context(run, lines), 'v0.27.4', false, registry)).toBe(0)
    expect(lines).toEqual(['pin homebrew-tap: already at v0.27.4'])
  })

  test('a failed side check stops before Homebrew, leaves main untouched and names the check', async () => {
    const { tap, registry, brew, head, state } = tapFixture('v0.27.2')
    const seed = head()
    const installedTapHead = git(brew.tapDir, 'rev-parse', 'HEAD')
    const lines: string[] = []
    const failing = ['ruby test/propose-tool-release-test.rb']
    const calls: string[][] = []
    expect(
      await postRelease(context(fakeRun({ registry, gh: gh(release('v0.27.4')), brew, failing }, calls), lines), {
        tool: 'ki',
        dryRun: false
      })
    ).toBe(1)
    expect(lines).toEqual([
      'tap: failed, check failed: ruby test/propose-tool-release-test.rb (exit 1)\nruby test/propose-tool-release-test.rb: first line\nruby test/propose-tool-release-test.rb: the reason',
      'website: not attempted, since the tap step did not finish',
      'pin: not attempted, since the tap step did not finish'
    ])
    expect(calls.some(([program, verb]) => program === 'brew' && verb === 'audit')).toBe(false)
    tapRestored(brew, installedTapHead)
    expect(head()).toBe(seed)
    expect(git(tap.work, 'rev-parse', 'main')).toBe(seed)
    expect(state().linked).toBe('0.27.2')
  })

  test('a broken install leaves main untouched, puts Homebrew back, and the next run picks up cleanly', async () => {
    const { tap, registry, brew, head, state, record } = tapFixture('v0.27.2')
    const seed = head()
    const installedTapHead = git(brew.tapDir, 'rev-parse', 'HEAD')
    const before = state()
    brew.installBreaks = true
    const run = fakeRun({ registry, gh: gh(release('v0.27.4')), brew }, [])
    const lines: string[] = []
    expect(await postRelease(context(run, lines), { tool: 'ki', dryRun: false })).toBe(1)
    expect(lines[1]).toBe(
      'tap: failed, check failed: brew install --build-from-source knowledgeislands/tap/ki (exit 1)\nError: An exception occurred within a child process'
    )
    expect(head()).toBe(seed)
    expect(git(tap.work, 'rev-parse', 'main')).toBe(seed)
    expect(git(tap.work, 'worktree', 'list').split('\n')).toHaveLength(1)
    tapRestored(brew, installedTapHead)
    expect(state()).toEqual(before)
    expect(existsSync(record())).toBe(false)

    brew.installBreaks = false
    lines.length = 0
    expect(await postRelease(context(run, lines), { tool: 'ki', dryRun: false })).toBe(1)
    // The tap step lands; the website step fails only because this fixture has no website checkout.
    expect(lines).toContain('tap: pushed main advancing Formula/ki.rb v0.27.2 -> v0.27.4')
    expect(lines).toContain('website: failed, apps-knowledgeislands.info is not checked out on this machine')
    expect(git(tap.bare, 'log', '-1', '--format=%s', 'main')).toBe('chore(formula): advance ki to v0.27.4')
    expect(state()).toEqual(before)
  })

  test('a failed Homebrew audit or a refused push leaves main untouched', async () => {
    const audit = tapFixture('v0.27.2')
    const lines: string[] = []
    const failing = ['brew audit']
    const run = fakeRun({ registry: audit.registry, gh: gh(release('v0.27.4')), brew: audit.brew, failing }, [])
    expect(await postRelease(context(run, lines), { tool: 'ki', dryRun: false })).toBe(1)
    expect(lines[1]).toMatch(
      /^tap: failed, check failed: brew audit --strict --online knowledgeislands\/tap\/ki \(exit 1\)\n/
    )
    expect(audit.brew.seen).toEqual(['style v0.27.4'])
    expect(git(audit.tap.bare, 'log', '-1', '--format=%s', 'main')).toBe('seed')

    const refused = tapFixture('v0.27.2')
    const real = fakeRun({ registry: refused.registry, gh: gh(release('v0.27.4')), brew: refused.brew }, [])
    const pushRefused: Run = (command, options) =>
      command[1] === 'push' ? fail('remote: error: GH013: Repository rule violations found') : real(command, options)
    lines.length = 0
    expect(await postRelease(context(pushRefused, lines), { tool: 'ki', dryRun: false })).toBe(1)
    expect(lines.at(-3)).toBe(
      'tap: failed, the checks passed but the push to main was refused, so main is as it was: remote: error: GH013: Repository rule violations found'
    )
    expect(git(refused.tap.bare, 'log', '-1', '--format=%s', 'main')).toBe('seed')
    expect(refused.state().linked).toBe('0.27.2')
  })

  test('reinstalls when the release is already in the Cellar, and uninstalls when nothing was installed', async () => {
    const same = tapFixture('v0.27.2', {}, 'v0.27.4')
    const before = same.state()
    await advanceTap(
      context(fakeRun({ registry: same.registry, gh: gh(release('v0.27.4')), brew: same.brew }, []), []),
      { tool: 'ki', dryRun: false },
      same.registry
    )
    expect(same.brew.seen).toContain('reinstall v0.27.4')
    expect(same.state()).toEqual(before)

    const none = tapFixture('v0.27.2', {}, null)
    await advanceTap(
      context(fakeRun({ registry: none.registry, gh: gh(release('v0.27.4')), brew: none.brew }, []), []),
      { tool: 'ki', dryRun: false },
      none.registry
    )
    expect(none.brew.seen).toContain('install v0.27.4')
    expect(none.state()).toEqual({ kegs: [] })
  })

  test('first restores what a stopped run left in Homebrew', async () => {
    const { registry, brew, state, record } = tapFixture('v0.27.2')
    const installedTapHead = git(brew.tapDir, 'rev-parse', 'HEAD')
    const before = state()
    writeFileSync(
      record(),
      JSON.stringify({
        tapDir: brew.tapDir,
        branch: 'main',
        head: installedTapHead,
        cellar: brew.cellar,
        prefix: brew.prefix,
        tool: 'ki',
        before
      })
    )
    // A stopped run left the installed tap detached and a new keg linked.
    git(brew.tapDir, 'checkout', '--quiet', '--detach', 'HEAD')
    mkdirSync(join(brew.cellar, 'ki', '0.27.4'), { recursive: true })
    linkKeg(brew, 'ki', '0.27.4')
    const run = fakeRun({ registry, gh: gh(release('v0.27.4')), brew }, [])

    const lines: string[] = []
    await advanceTap(context(run, lines), { tool: 'ki', dryRun: true }, registry)
    expect(lines[0]).toBe('tap: would first restore the Homebrew state a stopped run left')
    expect(state().linked).toBe('0.27.4')

    lines.length = 0
    await advanceTap(context(run, lines), { tool: 'ki', dryRun: false }, registry)
    expect(lines[0]).toBe('tap: restored the Homebrew state a stopped run left')
    expect(lines).toContain('tap: pushed main advancing Formula/ki.rb v0.27.2 -> v0.27.4')
    expect(brew.seen).toContain('install v0.27.4')
    tapRestored(brew, installedTapHead)
    expect(state()).toEqual(before)
    expect(existsSync(record())).toBe(false)
  })

  test('refuses an installed tap off its branch or with local changes, before touching Homebrew', async () => {
    const { registry, brew, state } = tapFixture('v0.27.2')
    writeFileSync(join(brew.tapDir, 'Formula/ki.rb'), 'local edit\n')
    const lines: string[] = []
    expect(
      await postRelease(context(fakeRun({ registry, gh: gh(release('v0.27.4')), brew }, []), lines), {
        tool: 'ki',
        dryRun: false
      })
    ).toBe(1)
    expect(lines[0]).toBe(`tap: failed, the installed tap at ${brew.tapDir} has local changes; tidy it first`)
    expect(brew.seen).toEqual([])
    expect(state().linked).toBe('0.27.2')
  })

  test('refuses a mutable release', async () => {
    const { registry, brew } = tapFixture('v0.27.2')
    const lines: string[] = []
    expect(
      await postRelease(context(fakeRun({ registry, gh: gh(release('v0.27.4', false)), brew }, []), lines), {
        tool: 'rig',
        dryRun: true
      })
    ).toBe(1)
    expect(lines[0]).toContain('tap: failed')
  })

  test('runs the website and pin steps after a current tap and leaves a newer formula alone', async () => {
    const fixture = siteFixture('v0.27.4', 'v0.27.4')
    const registry = [...fixture.registry, { key: 'away', identity: 'knowledgeislands/away', state: 'unavailable' }]
    const lines: string[] = []
    expect(
      await postRelease(context(fakeRun({ registry, gh: gh(release('v0.27.4')) }, []), lines), {
        tool: 'ki',
        dryRun: false
      })
    ).toBe(0)
    expect(lines).toEqual([
      'tap: Formula/ki.rb already at v0.27.4',
      'website: ki already at v0.27.4',
      'pin away: not checked out on this machine; not checked'
    ])

    lines.length = 0
    expect(
      await postRelease(context(fakeRun({ registry, gh: gh(release('v0.27.1')) }, []), lines), {
        tool: 'ki',
        tag: 'v0.27.1',
        dryRun: false
      })
    ).toBe(0)
    expect(lines).toEqual([
      'tap: Formula/ki.rb at v0.27.4 is newer than v0.27.1; left as it is',
      'website: ki at v0.27.4 is newer than v0.27.1; left as it is',
      'pin away: not checked out on this machine; not checked'
    ])
  })

  test('stops when the registry gives no document', async () => {
    const lines: string[] = []
    const run: Run = (command) => (command[0] === 'ki' ? fail('no registry') : fail('not expected'))
    expect(await postRelease(context(run, lines), { tool: 'ki', dryRun: true })).toBe(1)
    expect(lines).toEqual([
      'tap: failed, ki registry list gave no registry document: no registry',
      'website: not attempted, since the tap step did not finish',
      'pin: not attempted, since the tap step did not finish'
    ])
  })
})

describe('website', () => {
  const versionAt = (repo: Repo) => websiteEntry(git(repo.bare, 'show', `main:${REGISTRY}`), 'ki')?.version

  test('reads the top-level fields of a tool entry and nothing for an unregistered slug', () => {
    expect(websiteEntry(projects('v0.27.2'), 'ki')).toEqual({
      kind: 'tool',
      repository: 'https://github.com/knowledgeislands/tools-ki',
      version: 'v0.27.2'
    })
    expect(websiteEntry(projects('v0.27.2'), 'mcp-x')?.kind).toBe('mcp')
    expect(websiteEntry(projects('v0.27.2'), 'rig')).toBeUndefined()
  })

  test('advances a behind entry with the tap commit, commits that file alone, then is a no-op', () => {
    const { tap, site, registry } = siteFixture('v0.27.4', 'v0.27.2')
    const tapCommit = git(tap.bare, 'rev-parse', 'main')
    const calls: string[][] = []
    const envs: (Record<string, string> | undefined)[] = []
    const lines: string[] = []
    const run = fakeRun({ registry }, calls, envs)

    advanceWebsite(context(run, lines), 'ki', 'v0.27.4', true, registry)
    expect(lines).toEqual([
      `website: would advance ki v0.27.2 -> v0.27.4 with tap commit ${tapCommit}, commit and push`
    ])
    expect(calls.filter(([program]) => program === 'bun')).toEqual([])
    expect(versionAt(site)).toBe('v0.27.2')

    lines.length = 0
    advanceWebsite(context(run, lines), 'ki', 'v0.27.4', false, registry)
    expect(lines).toEqual(['website: advanced ki v0.27.2 -> v0.27.4, pushed'])
    const sync = [
      'bun',
      'apps/site/scripts/sync-tool-release.ts',
      '--tool',
      'ki',
      '--version',
      'v0.27.4',
      '--source-repository',
      'knowledgeislands/tools-ki',
      '--tap-commit',
      tapCommit,
      '--formula-path',
      'Formula/ki.rb'
    ]
    expect(calls).toContainEqual(['bun', 'test', 'apps/site/scripts/sync-tool-release.test.ts'])
    expect(envs[calls.findIndex((call) => call.join(' ') === sync.join(' '))]).toEqual({
      GITHUB_TOKEN: 'gho_token',
      GH_TOKEN: 'gho_token'
    })
    expect(versionAt(site)).toBe('v0.27.4')
    expect(git(site.bare, 'log', '-1', '--format=%s', 'main')).toBe('chore(tooling): advertise ki v0.27.4')
    expect(git(site.bare, 'show', '--name-only', '--format=', 'main')).toBe(REGISTRY)
    expect(git(site.work, 'status', '--porcelain')).toBe('')

    lines.length = 0
    calls.length = 0
    advanceWebsite(context(run, lines), 'ki', 'v0.27.4', false, registry)
    expect(lines).toEqual(['website: ki already at v0.27.4'])
    expect(calls.filter(([program]) => program === 'bun')).toEqual([])
  })

  test('skips a tool without a released-tool entry', () => {
    const { registry } = siteFixture('v0.27.4', 'v0.27.2')
    const lines: string[] = []
    const run = fakeRun({ registry }, [])
    advanceWebsite(context(run, lines), 'rig', 'v0.9.1', false, registry)
    advanceWebsite(context(run, lines), 'mcp-x', 'v1.1.0', false, registry)
    expect(lines).toEqual([
      'website: rig has no entry in apps/site/src/_data/projects.json5; nothing to advance',
      'website: mcp-x is a mcp entry, not a released tool; nothing to advance'
    ])
  })

  test('puts the checkout back when the synchronizer fails, strays or the commit is refused', () => {
    const { site, registry } = siteFixture('v0.27.4', 'v0.27.2')
    const before = readFileSync(join(site.work, REGISTRY), 'utf8')
    const attempt = (fakes: Partial<Fakes>, refuseCommit = false) => {
      const real = fakeRun({ registry, ...fakes }, [])
      const run: Run = (command, options) =>
        refuseCommit && command[1] === 'commit' ? fail('hook said no') : real(command, options)
      return () => advanceWebsite(context(run, []), 'ki', 'v0.27.4', false, registry)
    }
    const clean = () => {
      expect(git(site.work, 'status', '--porcelain')).toBe('')
      expect(readFileSync(join(site.work, REGISTRY), 'utf8')).toBe(before)
    }

    const failing = (args: readonly string[], cwd: string) => {
      syncRegistry(args, cwd)
      return fail('knowledgeislands/tools-ki@v0.27.4: release is not published and immutable')
    }
    expect(attempt({ sync: failing })).toThrow('release is not published and immutable')
    clean()

    const straying = (args: readonly string[], cwd: string) => {
      writeFileSync(join(cwd, 'README.md'), 'stray\n')
      return syncRegistry(args, cwd)
    }
    expect(attempt({ sync: straying })).toThrow(`the synchronizer changed an unexpected path: README.md, ${REGISTRY}`)
    clean()

    expect(attempt({}, true)).toThrow('hook said no')
    clean()
    expect(versionAt(site)).toBe('v0.27.2')
  })

  test('refuses a dirty checkout or a missing website, and waits for the tap merge', () => {
    const behind = siteFixture('v0.27.2', 'v0.27.2')
    const lines: string[] = []
    advanceWebsite(context(fakeRun({ registry: behind.registry }, []), lines), 'ki', 'v0.27.4', true, behind.registry)
    expect(lines).toEqual(['website: would advance ki v0.27.2 -> v0.27.4 once the tap merge lands, commit and push'])
    expect(() =>
      advanceWebsite(context(fakeRun({ registry: behind.registry }, []), []), 'ki', 'v0.27.4', false, behind.registry)
    ).toThrow("Formula/ki.rb on the tap's main is at v0.27.2, not v0.27.4")

    const { site, registry } = siteFixture('v0.27.4', 'v0.27.2')
    writeFileSync(join(site.work, 'README.md'), 'local edit\n')
    expect(() => advanceWebsite(context(fakeRun({ registry }, []), []), 'ki', 'v0.27.4', false, registry)).toThrow(
      'dirty checkout (1 changed tracked file(s))'
    )
    expect(readFileSync(join(site.work, 'README.md'), 'utf8')).toBe('local edit\n')

    const away = registry.filter((entry) => entry.key === 'homebrew-tap')
    expect(() => advanceWebsite(context(fakeRun({ registry: away }, []), []), 'ki', 'v0.27.4', true, away)).toThrow(
      'apps-knowledgeislands.info is not checked out on this machine'
    )
  })

  test('reports a failed push and keeps the commit', () => {
    const { site, registry } = siteFixture('v0.27.4', 'v0.27.2')
    const real = fakeRun({ registry }, [])
    const run: Run = (command, options) =>
      command[1] === 'push' && options?.cwd === site.work ? fail('rejected') : real(command, options)
    expect(() => advanceWebsite(context(run, []), 'ki', 'v0.27.4', false, registry)).toThrow(
      'committed ki v0.27.2 -> v0.27.4 but the push failed; push it by hand'
    )
    expect(git(site.work, 'log', '-1', '--format=%s')).toBe('chore(tooling): advertise ki v0.27.4')
    expect(versionAt(site)).toBe('v0.27.2')
  })

  test('counts a failed website step and still runs the pins', async () => {
    const fixture = siteFixture('v0.27.4', 'v0.27.2')
    const pinned = makeRepo(fixture.root, 'pinned', { '.github/ki-version': 'v0.27.2\n' })
    const registry = [
      ...fixture.registry,
      { key: 'pinned', identity: 'knowledgeislands/pinned', state: 'available', path: pinned.work }
    ]
    writeFileSync(join(fixture.site.work, 'README.md'), 'local edit\n')
    const gh = (args: readonly string[]) =>
      args.join(' ').startsWith('api repos/knowledgeislands/tools-ki/releases/') ? release('v0.27.4') : fail()
    const lines: string[] = []
    expect(await postRelease(context(fakeRun({ registry, gh }, []), lines), { tool: 'ki', dryRun: false })).toBe(1)
    expect(lines).toEqual([
      'tap: Formula/ki.rb already at v0.27.4',
      'website: failed, dirty checkout (1 changed tracked file(s))',
      'pin pinned: moved v0.27.2 -> v0.27.4, pushed',
      'post-release: 1 repository(ies) need attention'
    ])
  })
})
