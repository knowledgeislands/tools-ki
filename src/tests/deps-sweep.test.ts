import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
  aheadOfWindow,
  type CommandResult,
  type Context,
  checksFor,
  dueRepositories,
  exitCode,
  failedRules,
  hasUpdateScript,
  parseArgs,
  type Run,
  type RunAsync,
  renderTable,
  runProcess,
  sweep
} from '../../scripts/deps-sweep.ts'
import { tempDir } from './temp-dir.ts'

// The sweep drives real git against throwaway bare remotes here; `ki` and `bun` are faked, since they reach the local
// registry, the audit and the package registry.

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
    GIT_AUTHOR_NAME: 'deps-sweep test',
    GIT_AUTHOR_EMAIL: 'deps-sweep@ki.invalid',
    GIT_COMMITTER_NAME: 'deps-sweep test',
    GIT_COMMITTER_EMAIL: 'deps-sweep@ki.invalid',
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

const AUDIT_DEPS1 =
  '× fail [Dependencies are current (DEPS-1)] — beyond the 28-day adoption window: x 1 → 2\n× fail [Other thing (LINT-3)] — nope'
const AUDIT_LEVEL = '╰─ summary: PASS=1 WARN=0 FAIL=0'

function packageJson(scripts: Record<string, string> = {}): string {
  return `${JSON.stringify({ name: 'x', scripts: { 'ki:deps:update': 'bun update', ...scripts } }, null, 2)}\n`
}

interface Repo {
  readonly bare: string
  readonly work: string
}

function makeRepo(root: string, name: string, scripts?: Record<string, string>): Repo {
  const bare = join(root, 'remotes', `${name}.git`)
  const work = join(root, 'checkouts', name)
  runProcess(['mkdir', '-p', bare, join(root, 'checkouts')])
  git(bare, 'init', '--quiet', '--bare', '-b', 'main')
  git(join(root, 'checkouts'), 'clone', '--quiet', bare, name)
  git(work, 'symbolic-ref', 'HEAD', 'refs/heads/main')
  writeFileSync(join(work, 'package.json'), packageJson(scripts))
  writeFileSync(join(work, 'bun.lock'), 'lock 1\n')
  git(work, 'add', '.')
  git(work, 'commit', '--quiet', '-m', 'chore: seed')
  git(work, 'push', '--quiet', '-u', 'origin', 'main')
  return { bare, work }
}

interface Fakes {
  /** Audit output per repository key, before and after. */
  audits: Record<string, string[]>
  /** Commands that fail, matched by their joined text. */
  failing: Set<string>
  /** Commands that fail only while the update is applied (the lockfile is the updated one). */
  failingWithUpdate: Set<string>
  readonly calls: string[]
  /** Writes the lockfile once, the next time a `sleep` runs there: an orphaned child finishing late. */
  lateWrite?: string
  /** Repositories the JSON registry report leaves out, as it does for a checkout with no GitHub identity. */
  localOnly?: string[]
}

function context(_root: string, repos: Record<string, Repo>, fakes: Fakes): Context {
  const byPath = new Map(Object.entries(repos).map(([key, repo]) => [repo.work, key]))
  const run: Run = (command, options) => {
    const text = command.join(' ')
    const key = byPath.get(options?.cwd ?? '')
    if (command[0] === 'ki' && command[1] === 'registry' && !command.includes('--format'))
      return ok(
        `${Object.values(repos)
          .map((repo) => repo.work)
          .join('\n')}\n`
      )
    if (command[0] === 'ki' && command[1] === 'registry')
      return ok(
        JSON.stringify({
          schema: 'ki/registry/v1',
          repositories: Object.keys(repos)
            .filter((name) => !fakes.localOnly?.includes(name))
            .map((name) => ({ key: name, state: 'available' }))
        })
      )
    if (command[0] === 'ki' && command[1] === 'repo' && command[2] === 'path') {
      const repo = repos[command[3] as string]
      return repo ? ok(`${repo.work}\n`) : fail('unknown')
    }
    if (command[0] === 'ki' && command[2] === 'audit') {
      fakes.calls.push(`audit ${key}`)
      const output = fakes.audits[key as string]?.shift() ?? AUDIT_LEVEL
      return { code: /fail \[/.test(output) ? 1 : 0, stdout: output, stderr: '' }
    }
    if (command[0] === 'sleep') {
      if (fakes.lateWrite !== undefined && fakes.lateWrite === key) {
        fakes.lateWrite = undefined
        writeFileSync(join(options?.cwd as string, 'bun.lock'), 'lock late\n')
      }
      return ok()
    }
    if (command[0] === 'bun') {
      fakes.calls.push(`${key} ${text}`)
      if (fakes.failing.has(`${key} ${text}`)) return fail('boom')
      if (
        fakes.failingWithUpdate.has(`${key} ${text}`) &&
        readFileSync(join(options?.cwd as string, 'bun.lock'), 'utf8') === 'lock 2\n'
      )
        return fail('boom')
      if (text === 'bun run ki:deps:update') {
        writeFileSync(join(options?.cwd as string, 'bun.lock'), 'lock 2\n')
        return ok()
      }
      return ok()
    }
    return runProcess(command, options)
  }
  return {
    run,
    log: () => undefined,
    now: () => Date.now(),
    readPackage: (path) =>
      existsSync(join(path, 'package.json')) ? readFileSync(join(path, 'package.json'), 'utf8') : undefined,
    budgetMs: 60_000
  }
}

function fakes(audits: Record<string, string[]> = {}): Fakes {
  return { audits, failing: new Set(), failingWithUpdate: new Set(), calls: [] }
}

const options = { dryRun: false, json: false, only: [], exclude: [], aheadDays: 3, due: false }

describe('parseArgs', () => {
  test('reads flags and repeatable names', () => {
    expect(parseArgs(['--dry-run', '--json', '--only', 'a', '--only', 'b', '--exclude', 'c'])).toEqual({
      dryRun: true,
      json: true,
      only: ['a', 'b'],
      exclude: ['c'],
      aheadDays: 3,
      due: false
    })
    expect(parseArgs(['--due']).due).toBe(true)
  })

  test('rejects unknown flags and a missing value', () => {
    expect(() => parseArgs(['--nope'])).toThrow(/unknown argument/)
    expect(() => parseArgs(['--only'])).toThrow(/needs a repository name/)
    expect(() => parseArgs(['--ahead-days', 'x'])).toThrow(/whole number/)
    expect(parseArgs(['--ahead-days', '5']).aheadDays).toBe(5)
  })
})

describe('audit and package reading', () => {
  test('failedRules lists each failing rule once, ignoring colour codes', () => {
    expect(failedRules(`\u001b[31m${AUDIT_DEPS1}\u001b[0m\n${AUDIT_DEPS1}`)).toEqual(['DEPS-1', 'LINT-3'])
    expect(failedRules(AUDIT_LEVEL)).toEqual([])
  })

  test('aheadOfWindow lists dependencies within the given days of the window', () => {
    const info =
      '│ ├─ i info [Dependencies are current (DEPS-1)] — within the 28-day adoption window: a 1.0.0 → 1.0.1 (available 7 days), @s/b 2.0.0 → 2.1.0 (available 25 days), c 3.0.0 → 3.0.1, next 3.0.2 (available 27 days)'
    expect(aheadOfWindow(info, 3)).toEqual(['@s/b 2.0.0 → 2.1.0', 'c 3.0.0 → 3.0.1, next 3.0.2'])
    expect(aheadOfWindow(info, 0)).toEqual([])
    expect(aheadOfWindow(AUDIT_DEPS1, 3)).toEqual([])
  })

  test('checksFor picks the declared checks in running order', () => {
    expect(
      checksFor(packageJson({ build: 'b', test: 't', 'self:lint': 'l', 'self:typecheck': 'c', dev: 'd' }))
    ).toEqual(['self:typecheck', 'self:lint', 'test', 'build'])
    expect(hasUpdateScript(JSON.stringify({ scripts: {} }))).toBe(false)
  })
})

describe('sweep', () => {
  test('updates, checks, commits by path and pushes a repository whose DEPS-1 fails', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha', { test: 't', build: 'b' }) }
    const f = fakes({ alpha: [AUDIT_DEPS1, AUDIT_LEVEL] })
    const outcomes = sweep(context(root, repos, f), options)
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0]).toMatchObject({ key: 'alpha', status: 'updated', otherFails: [] })
    expect(f.calls.filter((call) => call.startsWith('alpha bun'))).toEqual([
      'alpha bun run ki:deps:update',
      'alpha bun run test',
      'alpha bun run build'
    ])
    expect(git(repos.alpha.work, 'log', '-1', '--format=%s')).toBe('chore(deps): update dependencies')
    expect(git(repos.alpha.bare, 'log', '-1', '--format=%s', 'main')).toBe('chore(deps): update dependencies')
    expect(git(repos.alpha.work, 'show', '--name-only', '--format=', 'HEAD')).toBe('bun.lock')
  })

  test('sweeps a local-only repository the JSON registry report leaves out', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha', { test: 't', build: 'b' }) }
    const f = fakes({ alpha: [AUDIT_DEPS1, AUDIT_LEVEL] })
    f.localOnly = ['alpha']
    const outcomes = sweep(context(root, repos, f), options)
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0]).toMatchObject({ key: 'alpha', status: 'updated' })
  })

  test('reports a level repository without running the update', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const f = fakes({ alpha: [AUDIT_LEVEL] })
    expect(sweep(context(root, repos, f), options)).toMatchObject([{ key: 'alpha', status: 'level' }])
    expect(f.calls.some((call) => call.includes('ki:deps:update'))).toBe(false)
  })

  test('a repository with only dependencies ahead of the window is not level, and reports them when none is installable', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const ahead =
      '× i info [Dependencies are current (DEPS-1)] — within the 28-day adoption window: c 3.0.0 → 3.0.1 (available 26 days)'
    const f = fakes({ alpha: [ahead, ahead] })
    expect(sweep(context(root, repos, f), { ...options, dryRun: true })[0]).toMatchObject({
      status: 'updated',
      reason: 'would update',
      ahead: ['c 3.0.0 → 3.0.1']
    })
    f.audits = { alpha: [ahead] }
    // The fake update rewrites the lockfile, so the update commits; the second audit still lists the dependency.
    f.audits['alpha']?.push(ahead)
    expect(sweep(context(root, repos, f), options)[0]).toMatchObject({ status: 'updated', ahead: ['c 3.0.0 → 3.0.1'] })
    expect(sweep(context(root, repos, fakes({ alpha: [AUDIT_LEVEL] })), { ...options, aheadDays: 0 })[0]?.status).toBe(
      'level'
    )
  })

  test('dry run plans the update and changes nothing', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const f = fakes({ alpha: [AUDIT_DEPS1] })
    const outcomes = sweep(context(root, repos, f), { ...options, dryRun: true })
    expect(outcomes[0]).toMatchObject({ status: 'updated', reason: 'would update', otherFails: ['LINT-3'] })
    expect(f.calls.some((call) => call.startsWith('alpha bun'))).toBe(false)
    expect(git(repos.alpha.work, 'status', '--porcelain')).toBe('')
    expect(renderTable(outcomes, true)).toContain('would update')
  })

  test('puts the files back and names the check when the update breaks one', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha', { 'self:typecheck': 'tsc', test: 't' }) }
    const f = fakes({ alpha: [AUDIT_DEPS1] })
    f.failingWithUpdate.add('alpha bun run self:typecheck')
    const outcomes = sweep(context(root, repos, f), options)
    expect(outcomes[0]).toMatchObject({ status: 'failed', otherFails: ['LINT-3'] })
    expect(outcomes[0]?.reason).toContain('update breaks checks: self:typecheck')
    expect(readFileSync(join(repos.alpha.work, 'bun.lock'), 'utf8')).toBe('lock 1\n')
    expect(git(repos.alpha.work, 'status', '--porcelain')).toBe('')
    expect(exitCode(outcomes)).toBe(1)
  })

  test('leaves no dirty checkout when a failed update is still written to after the revert', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const f = fakes({ alpha: [AUDIT_DEPS1] })
    f.failing.add('alpha bun run ki:deps:update')
    f.lateWrite = 'alpha'
    const outcomes = sweep(context(root, repos, f), options)
    expect(outcomes[0]).toMatchObject({ status: 'failed' })
    expect(readFileSync(join(repos.alpha.work, 'bun.lock'), 'utf8')).toBe('lock 1\n')
    expect(git(repos.alpha.work, 'status', '--porcelain')).toBe('')
  })

  test('commits the update when the failing check is red on the baseline too, and says so', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha', { test: 't' }) }
    const f = fakes({ alpha: [AUDIT_DEPS1, AUDIT_LEVEL] })
    f.failing.add('alpha bun run test')
    const outcomes = sweep(context(root, repos, f), options)
    expect(outcomes[0]).toMatchObject({ status: 'updated', baselineRed: ['test'] })
    expect(outcomes[0]?.onMain).toContain('pushed')
    expect(readFileSync(join(repos.alpha.work, 'bun.lock'), 'utf8')).toBe('lock 2\n')
    expect(git(repos.alpha.work, 'status', '--porcelain')).toBe('')
    expect(git(repos.alpha.work, 'rev-parse', 'HEAD')).toBe(git(repos.alpha.bare, 'rev-parse', 'main'))
  })

  test('skips and names a dirty, off-main, diverged or mid-rebase checkout, untouched', () => {
    const root = tempDir('deps-sweep-')
    const repos = {
      dirty: makeRepo(root, 'dirty'),
      feature: makeRepo(root, 'feature'),
      ahead: makeRepo(root, 'ahead'),
      midrebase: makeRepo(root, 'midrebase')
    }
    writeFileSync(join(repos.dirty.work, 'package.json'), `${packageJson()}\n`)
    git(repos.feature.work, 'checkout', '--quiet', '-b', 'topic')
    writeFileSync(join(repos.ahead.work, 'x.txt'), 'x')
    git(repos.ahead.work, 'add', 'x.txt')
    git(repos.ahead.work, 'commit', '--quiet', '-m', 'chore: local')
    runProcess(['mkdir', '-p', join(repos.midrebase.work, '.git', 'rebase-merge')])
    const f = fakes()
    const outcomes = sweep(context(root, repos, f), options)
    const reasons = Object.fromEntries(outcomes.map((outcome) => [outcome.key, outcome.reason]))
    expect(reasons['dirty']).toMatch(/^dirty/)
    expect(reasons['feature']).toBe('not on main')
    expect(reasons['ahead']).toBe('1 unpushed commit(s)')
    expect(reasons['midrebase']).toMatch(/^mid-work/)
    expect(f.calls).toEqual([])
  })

  test('fast-forwards a checkout that only trails its remote', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const other = join(root, 'other')
    git(root, 'clone', '--quiet', repos.alpha.bare, other)
    writeFileSync(join(other, 'y.txt'), 'y')
    git(other, 'add', 'y.txt')
    git(other, 'commit', '--quiet', '-m', 'chore: remote')
    git(other, 'push', '--quiet', 'origin', 'HEAD:main')
    const outcomes = sweep(context(root, repos, fakes({ alpha: [AUDIT_LEVEL] })), options)
    expect(outcomes[0]?.status).toBe('level')
    expect(existsSync(join(repos.alpha.work, 'y.txt'))).toBe(true)
  })

  test('excludes policy repositories, honours --exclude and --only, and takes tools-ki last', () => {
    const root = tempDir('deps-sweep-')
    const repos = {
      'tools-ki': makeRepo(root, 'tools-ki'),
      'tn-principal': makeRepo(root, 'tn-principal'),
      beta: makeRepo(root, 'beta'),
      alpha: makeRepo(root, 'alpha')
    }
    const all = sweep(context(root, repos, fakes()), { ...options, exclude: ['beta'] })
    expect(all.map((outcome) => `${outcome.key}:${outcome.status}`)).toEqual([
      'tn-principal:skipped',
      'beta:skipped',
      'alpha:level',
      'tools-ki:level'
    ])
    const only = sweep(context(root, repos, fakes()), { ...options, only: ['alpha'] })
    expect(only.map((outcome) => outcome.key)).toEqual(['alpha'])
  })

  test('a second run after an update is a no-op', () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha') }
    const first = fakes({ alpha: [AUDIT_DEPS1, AUDIT_LEVEL] })
    expect(sweep(context(root, repos, first), options)[0]?.status).toBe('updated')
    const second = fakes({ alpha: [AUDIT_LEVEL] })
    expect(sweep(context(root, repos, second), options)[0]?.status).toBe('level')
    expect(second.calls.some((call) => call.includes('ki:deps:update'))).toBe(false)
  })
})

describe('dueRepositories', () => {
  test('lists only the actionable repositories whose DEPS-1 fails, and changes nothing', async () => {
    const root = tempDir('deps-sweep-')
    const repos = { alpha: makeRepo(root, 'alpha'), beta: makeRepo(root, 'beta'), gamma: makeRepo(root, 'gamma') }
    writeFileSync(join(repos.gamma.work, 'dirty.txt'), 'untracked change\n')
    git(repos.gamma.work, 'add', 'dirty.txt')
    const f = fakes()
    const byPath = new Map(Object.entries(repos).map(([key, repo]) => [repo.work, key]))
    const asyncRun: RunAsync = async (_command, runOptions) => {
      const key = byPath.get(runOptions?.cwd ?? '') as string
      f.calls.push(`audit ${key}`)
      return ok(key === 'alpha' || key === 'gamma' ? AUDIT_DEPS1 : AUDIT_LEVEL)
    }
    expect(await dueRepositories(context(root, repos, f), asyncRun, { ...options, due: true }, 2)).toEqual(['alpha'])
    expect(f.calls.sort()).toEqual(['audit alpha', 'audit beta'])
  })
})
