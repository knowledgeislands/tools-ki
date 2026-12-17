import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
  type CommandResult,
  type Context,
  DEFAULT_MESSAGE,
  exitCode,
  type Options,
  parseArgs,
  plannedWrites,
  type Run,
  renderTable,
  runProcess,
  sweep
} from '../../scripts/conform-sweep.ts'
import { tempDir } from './temp-dir.ts'

// The sweep drives real git against throwaway bare remotes here; `ki` is faked, since it reaches the local registry and
// the conform engine.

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
    GIT_AUTHOR_NAME: 'conform-sweep test',
    GIT_AUTHOR_EMAIL: 'conform-sweep@ki.invalid',
    GIT_COMMITTER_NAME: 'conform-sweep test',
    GIT_COMMITTER_EMAIL: 'conform-sweep@ki.invalid',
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
const HOOK = '.githooks/pre-push'

function git(cwd: string, ...args: string[]): string {
  const result = runProcess(['git', ...args], { cwd })
  if (result.code !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  return result.stdout.trim()
}

interface Repo {
  readonly bare: string
  readonly work: string
}

function makeRepo(root: string, name: string, withHook = true): Repo {
  const bare = join(root, 'remotes', `${name}.git`)
  const work = join(root, 'checkouts', name)
  runProcess(['mkdir', '-p', bare, join(root, 'checkouts')])
  git(bare, 'init', '--quiet', '--bare', '-b', 'main')
  git(join(root, 'checkouts'), 'clone', '--quiet', bare, name)
  git(work, 'symbolic-ref', 'HEAD', 'refs/heads/main')
  writeFileSync(join(work, 'README.md'), 'readme\n')
  if (withHook) {
    runProcess(['mkdir', '-p', join(work, '.githooks')])
    writeFileSync(join(work, HOOK), 'old hook\n')
  }
  git(work, 'add', '.')
  git(work, 'commit', '--quiet', '-m', 'chore: seed')
  git(work, 'push', '--quiet', '-u', 'origin', 'main')
  return { bare, work }
}

interface Fakes {
  /** What a dry run prints per repository key; absent means "level". */
  plans: Record<string, string>
  /** What a real conform writes per repository key, as file to content. */
  writes: Record<string, Record<string, string>>
  readonly calls: string[]
}

function context(repos: Record<string, Repo>, fakes: Fakes): Context {
  const byPath = new Map(Object.entries(repos).map(([key, repo]) => [repo.work, key]))
  const run: Run = (command, runOptions) => {
    const key = byPath.get(runOptions?.cwd ?? '') as string
    if (command[0] === 'ki' && command[1] === 'registry')
      return ok(
        JSON.stringify({
          schema: 'ki/registry/v1',
          repositories: Object.keys(repos).map((name) => ({ key: name, state: 'available' }))
        })
      )
    if (command[0] === 'ki' && command[1] === 'repo' && command[2] === 'path') {
      const repo = repos[command[3] as string]
      return repo ? ok(`${repo.work}\n`) : fail('unknown')
    }
    if (command[0] === 'ki' && command[2] === 'conform') {
      const dry = command.includes('--dry-run')
      fakes.calls.push(`${key} conform${dry ? ' --dry-run' : ''} ${command[command.indexOf('--skill') + 1]}`)
      if (dry) return ok(fakes.plans[key] ?? '╰─ summary: KI REPO CONFORM PASS')
      for (const [file, text] of Object.entries(fakes.writes[key] ?? {})) {
        runProcess(['mkdir', '-p', join(runOptions?.cwd as string, file, '..')])
        writeFileSync(join(runOptions?.cwd as string, file), text)
      }
      return ok()
    }
    return runProcess(command, runOptions)
  }
  return { run, log: () => undefined, now: () => Date.now(), budgetMs: 60_000 }
}

const options: Options = {
  skill: 'ki-repo',
  paths: [HOOK],
  message: DEFAULT_MESSAGE,
  dryRun: false,
  json: false,
  only: [],
  exclude: []
}
const WOULD = `│  ╰─ ✦ 1 skill selected\nwould write ${HOOK}\n├─ results\n`

describe('parseArgs', () => {
  test('reads the skill, repeatable paths, message and flags', () => {
    expect(
      parseArgs([
        '--skill',
        'ki-repo',
        '--path',
        HOOK,
        '--path',
        'a/b',
        '--message',
        'chore: x',
        '--dry-run',
        '--json',
        '--only',
        'a',
        '--exclude',
        'b'
      ])
    ).toEqual({
      skill: 'ki-repo',
      paths: [HOOK, 'a/b'],
      message: 'chore: x',
      dryRun: true,
      json: true,
      only: ['a'],
      exclude: ['b']
    })
    expect(parseArgs(['--skill', 's', '--path', 'p']).message).toBe(DEFAULT_MESSAGE)
  })

  test('requires a skill and a path, and rejects unknown flags and unsafe paths', () => {
    expect(() => parseArgs(['--path', 'p'])).toThrow(/--skill is required/)
    expect(() => parseArgs(['--skill', 's'])).toThrow(/--path is required/)
    expect(() => parseArgs(['--skill', 's', '--path', '/abs'])).toThrow(/repository-relative/)
    expect(() => parseArgs(['--skill', 's', '--path', '../x'])).toThrow(/repository-relative/)
    expect(() => parseArgs(['--nope'])).toThrow(/unknown argument/)
    expect(() => parseArgs(['--skill'])).toThrow(/needs a value/)
  })
})

describe('plannedWrites', () => {
  test('lists written paths once and other actions, ignoring colour codes and the tree', () => {
    const output = `\u001b[2m│ ╰─\u001b[0m x\nwould write ${HOOK}\nwould apply write ${HOOK}\nwould stage a.txt (new file)\nwould bind core.hooksPath .githooks\nwould remove old/\n`
    expect(plannedWrites(output)).toEqual({
      paths: [HOOK, 'a.txt'],
      other: ['would bind core.hooksPath .githooks', 'would remove old/']
    })
    expect(plannedWrites('summary: PASS')).toEqual({ paths: [], other: [] })
  })
})

describe('sweep', () => {
  test('commits only the hook by path and pushes it', () => {
    const root = tempDir('conform-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const f: Fakes = { plans: { alpha: WOULD }, writes: { alpha: { [HOOK]: 'new hook\n' } }, calls: [] }
    const outcomes = sweep(context(repos, f), options)
    expect(outcomes[0]).toMatchObject({ key: 'alpha', status: 'updated' })
    expect(f.calls).toEqual(['alpha conform --dry-run ki-repo', 'alpha conform ki-repo'])
    expect(git(repos.alpha.work, 'log', '-1', '--format=%s')).toBe(DEFAULT_MESSAGE)
    expect(git(repos.alpha.work, 'show', '--name-only', '--format=', 'HEAD')).toBe(HOOK)
    expect(git(repos.alpha.bare, 'log', '-1', '--format=%s', 'main')).toBe(DEFAULT_MESSAGE)
    expect(git(repos.alpha.work, 'status', '--porcelain')).toBe('')
  })

  test('a dry run reads and plans but changes nothing', () => {
    const root = tempDir('conform-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const f: Fakes = { plans: { alpha: WOULD }, writes: { alpha: { [HOOK]: 'new hook\n' } }, calls: [] }
    const outcomes = sweep(context(repos, f), { ...options, dryRun: true })
    expect(outcomes[0]).toMatchObject({ status: 'updated', reason: 'would update' })
    expect(f.calls).toEqual(['alpha conform --dry-run ki-repo'])
    expect(readFileSync(join(repos.alpha.work, HOOK), 'utf8')).toBe('old hook\n')
    expect(renderTable(outcomes, true)).toContain('would update=1')
  })

  test('a level repository, one with no hook and an excluded one are not touched', () => {
    const root = tempDir('conform-sweep-')
    const repos = {
      level: makeRepo(root, 'level'),
      bare: makeRepo(root, 'bare', false),
      'packages-dataroom': makeRepo(root, 'packages-dataroom')
    }
    const f: Fakes = { plans: {}, writes: {}, calls: [] }
    const outcomes = sweep(context(repos, f), options)
    expect(outcomes.map((outcome) => [outcome.key, outcome.status])).toEqual([
      ['level', 'level'],
      ['bare', 'absent'],
      ['packages-dataroom', 'skipped']
    ])
    expect(outcomes[1]?.reason).toContain(HOOK)
    expect(f.calls).toEqual(['level conform --dry-run ki-repo'])
  })

  test('skips and names a dirty, off-main, ahead and diverged checkout, and fast-forwards one that only trails', () => {
    const root = tempDir('conform-sweep-')
    const repos = {
      dirty: makeRepo(root, 'dirty'),
      off: makeRepo(root, 'off'),
      ahead: makeRepo(root, 'ahead'),
      behind: makeRepo(root, 'behind'),
      forked: makeRepo(root, 'forked')
    }
    writeFileSync(join(repos.dirty.work, 'README.md'), 'edited\n')
    git(repos.off.work, 'checkout', '--quiet', '-b', 'topic')
    writeFileSync(join(repos.ahead.work, 'a.txt'), 'a\n')
    git(repos.ahead.work, 'add', 'a.txt')
    git(repos.ahead.work, 'commit', '--quiet', '-m', 'chore: local')
    // Advance the remote of `behind` and `forked` from a second clone.
    for (const name of ['behind', 'forked'] as const) {
      const other = join(root, 'other', name)
      git(root, 'clone', '--quiet', repos[name].bare, other)
      writeFileSync(join(other, 'remote.txt'), 'r\n')
      git(other, 'add', 'remote.txt')
      git(other, 'commit', '--quiet', '-m', 'chore: remote')
      git(other, 'push', '--quiet', 'origin', 'HEAD:main')
    }
    writeFileSync(join(repos.forked.work, 'f.txt'), 'f\n')
    git(repos.forked.work, 'add', 'f.txt')
    git(repos.forked.work, 'commit', '--quiet', '-m', 'chore: fork')
    const f: Fakes = {
      plans: { behind: WOULD },
      writes: { behind: { [HOOK]: 'new hook\n' } },
      calls: []
    }
    const outcomes = sweep(context(repos, f), options)
    const byKey = Object.fromEntries(outcomes.map((outcome) => [outcome.key, outcome]))
    expect(byKey['dirty']).toMatchObject({ status: 'skipped', reason: expect.stringContaining('dirty') })
    expect(byKey['off']).toMatchObject({ status: 'skipped', reason: 'not on main' })
    expect(byKey['ahead']).toMatchObject({ status: 'skipped', reason: expect.stringContaining('unpushed') })
    expect(byKey['forked']).toMatchObject({ status: 'skipped', reason: expect.stringContaining('diverged') })
    expect(byKey['behind']).toMatchObject({ status: 'updated' })
    expect(existsSync(join(repos.behind.work, 'remote.txt'))).toBe(true)
    expect(f.calls).toEqual(['behind conform --dry-run ki-repo', 'behind conform ki-repo'])
  })

  test('lists other writes from the dry run and does not apply them', () => {
    const root = tempDir('conform-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const f: Fakes = {
      plans: { alpha: `would write ${HOOK}\nwould write .gitignore\nwould bind core.hooksPath .githooks\n` },
      writes: {},
      calls: []
    }
    const outcomes = sweep(context(repos, f), options)
    expect(outcomes[0]).toMatchObject({
      status: 'other-writes',
      writes: ['.gitignore', 'would bind core.hooksPath .githooks']
    })
    expect(f.calls).toEqual(['alpha conform --dry-run ki-repo'])
    expect(renderTable(outcomes, false)).toContain('writes: .gitignore')
    expect(exitCode(outcomes)).toBe(0)
  })

  test('puts back only what conform wrote when it touches more than the named paths', () => {
    const root = tempDir('conform-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    writeFileSync(join(repos.alpha.work, 'scratch.txt'), 'mine\n') // untracked, not conform's
    const f: Fakes = {
      plans: { alpha: WOULD },
      writes: { alpha: { [HOOK]: 'new hook\n', 'README.md': 'changed\n', 'extra.txt': 'x\n' } },
      calls: []
    }
    const before = git(repos.alpha.work, 'rev-parse', 'HEAD')
    const outcomes = sweep(context(repos, f), options)
    expect(outcomes[0]).toMatchObject({ status: 'skipped' })
    expect(outcomes[0]?.reason).toMatch(/README\.md.*extra\.txt|extra\.txt.*README\.md/)
    expect(git(repos.alpha.work, 'rev-parse', 'HEAD')).toBe(before)
    expect(readFileSync(join(repos.alpha.work, 'README.md'), 'utf8')).toBe('readme\n')
    expect(readFileSync(join(repos.alpha.work, HOOK), 'utf8')).toBe('old hook\n')
    expect(existsSync(join(repos.alpha.work, 'extra.txt'))).toBe(false)
    expect(existsSync(join(repos.alpha.work, 'scratch.txt'))).toBe(true) // the owner's untracked file is left alone
  })
})
