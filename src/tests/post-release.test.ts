import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
  advanceTap,
  bumpPins,
  type CommandResult,
  type Context,
  compareVersions,
  parseArgs,
  postRelease,
  type Run,
  runProcess
} from '../../scripts/post-release.ts'
import { tempDir } from './temp-dir.ts'

// The post-release script drives real git against throwaway bare remotes here; `ki`, `gh` and the tap's Ruby scripts are
// faked, since they reach the local registry, GitHub and release downloads.

const ENV_KEYS = [
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_NOSYSTEM'
] as const
const saved = new Map<string, string | undefined>()

beforeAll(() => {
  const values: Record<(typeof ENV_KEYS)[number], string> = {
    GIT_AUTHOR_NAME: 'post-release test',
    GIT_AUTHOR_EMAIL: 'post-release@ki.invalid',
    GIT_COMMITTER_NAME: 'post-release test',
    GIT_COMMITTER_EMAIL: 'post-release@ki.invalid',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1'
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
}

/** Real git; `ki`, `gh` and `ruby` faked. Records every command. */
function fakeRun(fakes: Fakes, calls: string[][]): Run {
  return (command, options) => {
    calls.push([...command])
    const [program, ...args] = command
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
  return { run, log: (line) => lines.push(line), pollMs: 0 }
}

const release = (tag: string, immutable = true) =>
  ok(JSON.stringify({ tag_name: tag, draft: false, prerelease: false, immutable }))

const formula = (version: string) =>
  `class Ki < Formula\n  url "https://github.com/knowledgeislands/tools-ki/releases/download/${version}/ki-${version}-darwin-arm64.tar.gz"\n  sha256 "${'0'.repeat(64)}"\nend\n`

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
  function tapFixture(version: string) {
    const root = tempDir('ki-post-release-tap-')
    const tap = makeRepo(root, 'homebrew-tap', { 'Formula/ki.rb': formula(version) })
    const registry = [
      { key: 'homebrew-tap', identity: 'knowledgeislands/homebrew-tap', state: 'available', path: tap.work }
    ]
    return { root, tap, registry }
  }

  /** A GitHub fake whose merge fast-forwards the bare remote's main to the proposal branch. */
  function github(tap: Repo, latest: CommandResult, ci: 'success' | 'failure' = 'success') {
    const state = { pulls: [] as { number: number; state: string }[], dispatched: false, merged: false }
    const branchHead = (branch: string) => git(tap.bare, 'rev-parse', `refs/heads/${branch}`)
    const gh = (args: readonly string[]): CommandResult => {
      const joined = args.join(' ')
      if (joined.startsWith('api repos/knowledgeislands/tools-ki/releases/')) return latest
      if (joined.startsWith('pr list')) return ok(JSON.stringify(state.pulls))
      if (joined.startsWith('pr create')) {
        state.pulls.push({ number: 7, state: 'OPEN' })
        return ok('https://github.com/knowledgeislands/homebrew-tap/pull/7\n')
      }
      if (joined.startsWith('pr view')) return ok(`${branchHead('automation/formula-ki-v0.27.4')}\n`)
      if (joined.startsWith('workflow run')) {
        state.dispatched = true
        return ok()
      }
      if (joined.startsWith('run list'))
        return ok(
          JSON.stringify(
            state.dispatched
              ? [
                  {
                    databaseId: 99,
                    headSha: branchHead('automation/formula-ki-v0.27.4'),
                    status: 'in_progress',
                    conclusion: ''
                  }
                ]
              : []
          )
        )
      if (joined.startsWith('run watch')) return ci === 'success' ? ok() : fail('run failed')
      if (joined.startsWith('pr merge')) {
        git(tap.bare, 'update-ref', 'refs/heads/main', 'refs/heads/automation/formula-ki-v0.27.4')
        state.merged = true
        const pull = state.pulls[0]
        if (pull) state.pulls[0] = { ...pull, state: 'MERGED' }
        return ok()
      }
      return fail(`unexpected gh ${joined}`)
    }
    return { gh, state }
  }

  test('opens, checks and merges the formula pull request, then is a no-op', () => {
    const { tap, registry } = tapFixture('v0.27.2')
    const { gh, state } = github(tap, release('v0.27.4'))
    const calls: string[][] = []
    const lines: string[] = []
    const run = fakeRun({ registry, gh }, calls)

    expect(advanceTap(context(run, lines), { tool: 'ki', dryRun: true }, registry)?.tag_name).toBe('v0.27.4')
    expect(lines).toEqual([
      'tap: would advance Formula/ki.rb v0.27.2 -> v0.27.4 on automation/formula-ki-v0.27.4',
      'tap: would open the pull request, run CI on automation/formula-ki-v0.27.4 and merge it'
    ])
    expect(runProcess(['git', 'ls-remote', '--heads', tap.bare]).stdout).not.toContain('automation/')

    lines.length = 0
    advanceTap(context(run, lines), { tool: 'ki', dryRun: false }, registry)
    expect(lines).toEqual([
      'tap: pushed automation/formula-ki-v0.27.4 advancing Formula/ki.rb v0.27.2 -> v0.27.4',
      'tap: opened pull request #7',
      'tap: dispatched CI on automation/formula-ki-v0.27.4 (run 99)',
      'tap: CI passed on automation/formula-ki-v0.27.4 (run 99)',
      'tap: merged pull request #7',
      'tap: local checkout level with origin/main'
    ])
    expect(state.merged).toBe(true)
    expect(calls).toContainEqual([
      'gh',
      'workflow',
      'run',
      'ci.yml',
      '-R',
      'knowledgeislands/homebrew-tap',
      '--ref',
      'automation/formula-ki-v0.27.4',
      '-f',
      'formula=ki'
    ])
    expect(calls).toContainEqual([
      'gh',
      'pr',
      'merge',
      '7',
      '-R',
      'knowledgeislands/homebrew-tap',
      '--squash',
      '--admin'
    ])
    expect(git(tap.bare, 'log', '-1', '--format=%s', 'main')).toBe('chore(formula): advance ki to v0.27.4')
    expect(readFileSync(join(tap.work, 'Formula/ki.rb'), 'utf8')).toContain('/v0.27.4/ki-v0.27.4-')
    expect(git(tap.work, 'worktree', 'list').split('\n')).toHaveLength(1)

    lines.length = 0
    calls.length = 0
    advanceTap(context(run, lines), { tool: 'ki', dryRun: false }, registry)
    expect(lines).toEqual(['tap: Formula/ki.rb already at v0.27.4'])
    expect(calls.filter(([program, verb]) => program === 'gh' && verb !== 'api')).toEqual([])
  })

  test('leaves the pull request open when CI fails, and stops the sweep before the pins', () => {
    const { tap, registry } = tapFixture('v0.27.2')
    const { gh, state } = github(tap, release('v0.27.4'), 'failure')
    const lines: string[] = []
    expect(postRelease(context(fakeRun({ registry, gh }, []), lines), { tool: 'ki', dryRun: false })).toBe(1)
    expect(lines.slice(-2)).toEqual([
      'tap: failed, CI run 99 on automation/formula-ki-v0.27.4 failed; the pull request is left open',
      'pin: not attempted, since the tap step did not finish'
    ])
    expect(state.merged).toBe(false)
  })

  test('refuses a mutable release and a pull request closed without merging', () => {
    const { tap, registry } = tapFixture('v0.27.2')
    const mutable = github(tap, release('v0.27.4', false))
    const lines: string[] = []
    expect(postRelease(context(fakeRun({ registry, gh: mutable.gh }, []), lines), { tool: 'rig', dryRun: true })).toBe(
      1
    )
    expect(lines[0]).toContain('tap: failed')

    const closed = github(tap, release('v0.27.4'))
    closed.state.pulls.push({ number: 5, state: 'CLOSED' })
    lines.length = 0
    expect(postRelease(context(fakeRun({ registry, gh: closed.gh }, []), lines), { tool: 'ki', dryRun: false })).toBe(1)
    expect(lines[0]).toBe(
      'tap: failed, pull request #5 for automation/formula-ki-v0.27.4 is closed; resolve it by hand'
    )
  })

  test('runs the pin sweep after a current tap and leaves a newer formula alone', () => {
    const fixture = tapFixture('v0.27.4')
    const { tap } = fixture
    const registry = [...fixture.registry, { key: 'away', identity: 'knowledgeislands/away', state: 'unavailable' }]
    const { gh } = github(tap, release('v0.27.4'))
    const lines: string[] = []
    expect(postRelease(context(fakeRun({ registry, gh }, []), lines), { tool: 'ki', dryRun: false })).toBe(0)
    expect(lines).toEqual([
      'tap: Formula/ki.rb already at v0.27.4',
      'pin away: not checked out on this machine; not checked'
    ])

    const older = github(tap, release('v0.27.1'))
    lines.length = 0
    expect(
      postRelease(context(fakeRun({ registry, gh: older.gh }, []), lines), {
        tool: 'ki',
        tag: 'v0.27.1',
        dryRun: false
      })
    ).toBe(0)
    expect(lines).toEqual([
      'tap: Formula/ki.rb at v0.27.4 is newer than v0.27.1; left as it is',
      'pin away: not checked out on this machine; not checked'
    ])
  })

  test('stops when the registry gives no document', () => {
    const lines: string[] = []
    const run: Run = (command) => (command[0] === 'ki' ? fail('no registry') : fail('not expected'))
    expect(postRelease(context(run, lines), { tool: 'ki', dryRun: true })).toBe(1)
    expect(lines).toEqual([
      'tap: failed, ki registry list gave no registry document: no registry',
      'pin: not attempted, since the tap step did not finish'
    ])
  })
})
