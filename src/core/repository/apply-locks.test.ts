import { mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tempDir } from '../../tests/temp-dir.ts'
import { type Runner, runCommand } from '../runtime/runner.ts'
import { applyConvertLinks } from './convert-links.ts'
import { applyFileRenames } from './rename-files.ts'
import { git, type RenameFilesContext, rollBack, waitForIndexLock } from './rename-scan.ts'

const identity = {
  GIT_AUTHOR_NAME: 'ki',
  GIT_AUTHOR_EMAIL: 'ki@ki.invalid',
  GIT_COMMITTER_NAME: 'ki',
  GIT_COMMITTER_EMAIL: 'ki@ki.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  PATH: process.env['PATH'] ?? ''
}

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false
  )

/** A committed repository holding one old-form name, a link to it and a wiki-link to convert. */
const fixture = async (): Promise<{ root: string; lock: string }> => {
  const root = await realpath(tempDir('ki-locks-'))
  const run = (...arguments_: string[]) => runCommand('git', ['-C', root, ...arguments_], identity)
  await run('init', '-q', '-b', 'main')
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'docs/My Notes.md'), '# Notes\n')
  await writeFile(join(root, 'docs/index.md'), '[notes](My%20Notes.md) and [[Plan]]\n')
  await writeFile(join(root, 'docs/Plan.md'), '# Plan\n')
  await run('add', '--all')
  await run('commit', '-q', '-m', 'fixture')
  return { root, lock: join(root, '.git/index.lock') }
}

/** A context whose clock is a counter, releasing the lock after `releaseAfter` waits (never when undefined). */
const context = (
  lock: string,
  releaseAfter: number | undefined,
  runner: Runner = runCommand
): { context: RenameFilesContext; sleeps: number[] } => {
  const sleeps: number[] = []
  return {
    sleeps,
    context: {
      runner,
      environment: identity,
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds)
        if (sleeps.length === releaseAfter) await rm(lock)
      }
    }
  }
}

const head = async (root: string): Promise<string> =>
  (await runCommand('git', ['-C', root, 'rev-parse', 'HEAD'], identity)).output.trim()

describe('a held index lock', () => {
  test('a lock released after a moment lets the rename apply', async () => {
    const { root, lock } = await fixture()
    await writeFile(lock, '')
    const { context: held, sleeps } = context(lock, 2)
    const plan = await applyFileRenames(held, root, undefined, { skip: [] })
    expect(sleeps).toEqual([50, 100])
    expect(plan.commits?.length).toBeGreaterThan(0)
    expect(await exists(join(root, 'docs/my-notes.md'))).toBe(true)
    expect(await readFile(join(root, 'docs/index.md'), 'utf8')).toContain('(my-notes.md)')
  })

  test('a lock released during the last wait still lets the run on', async () => {
    const { root, lock } = await fixture()
    await writeFile(lock, '')
    const { context: late, sleeps } = context(lock, 9)
    await waitForIndexLock(late, root)
    expect(sleeps.length).toBe(9)
  })

  test('a lock held throughout stops the rename with nothing changed', async () => {
    const { root, lock } = await fixture()
    const before = await head(root)
    await writeFile(lock, '')
    const { context: held, sleeps } = context(lock, undefined)
    await expect(applyFileRenames(held, root, undefined, { skip: [] })).rejects.toThrow('held by another git process')
    expect(sleeps.length).toBe(9)
    expect(await exists(join(root, 'docs/My Notes.md'))).toBe(true)
    expect(await exists(join(root, 'docs/my-notes.md'))).toBe(false)
    expect(await head(root)).toBe(before)
  })

  test('a lock released after a moment lets the link conversion apply, and held throughout stops it', async () => {
    const { root, lock } = await fixture()
    await writeFile(lock, '')
    const stopped = context(lock, undefined).context
    const options = { zones: [], caseInsensitive: false, sample: 0 }
    const before = await head(root)
    await expect(applyConvertLinks(stopped, root, options)).rejects.toThrow('held by another git process')
    expect(await readFile(join(root, 'docs/index.md'), 'utf8')).toContain('[[Plan]]')
    expect(await head(root)).toBe(before)
    const released = context(lock, 1).context
    const plan = await applyConvertLinks(released, root, options)
    expect(plan.commits?.length).toBeGreaterThan(0)
    expect(await readFile(join(root, 'docs/index.md'), 'utf8')).not.toContain('[[Plan]]')
  })

  test('a lock taken mid-run is waited out by the git call itself', async () => {
    const { root, lock } = await fixture()
    let failures = 1
    const flaky: Runner = (command, arguments_, environment, limits) => {
      if (arguments_.includes('mv') && failures-- > 0)
        return Promise.resolve({ exitCode: 128, output: `fatal: Unable to create '${lock}': File exists.` })
      return runCommand(command, arguments_, environment, limits)
    }
    const { context: run, sleeps } = context(lock, undefined, flaky)
    await applyFileRenames(run, root, undefined, { skip: [] })
    expect(sleeps).toEqual([50])
    expect(await exists(join(root, 'docs/my-notes.md'))).toBe(true)
  })

  test('without a stand-in clock the wait is a real pause', async () => {
    const { root, lock } = await fixture()
    let failures = 1
    const flaky: Runner = (command, arguments_, environment, limits) =>
      failures-- > 0
        ? Promise.resolve({ exitCode: 128, output: `fatal: Unable to create '${lock}': File exists.` })
        : runCommand(command, arguments_, environment, limits)
    expect(await git({ runner: flaky, environment: identity }, root, ['rev-parse', 'HEAD'])).toMatch(/^[0-9a-f]{40}/)
  })

  test('git gives up on a lock that stays, naming the failure', async () => {
    const { root, lock } = await fixture()
    const stuck: Runner = () =>
      Promise.resolve({ exitCode: 128, output: `fatal: Unable to create '${lock}': File exists.` })
    const { context: run, sleeps } = context(lock, undefined, stuck)
    await expect(git(run, root, ['status'])).rejects.toThrow('git status failed')
    expect(sleeps.length).toBe(9)
  })

  test('another git failure is not retried', async () => {
    const { root, lock } = await fixture()
    const broken: Runner = () => Promise.resolve({ exitCode: 1, output: 'fatal: bad' })
    const { context: run, sleeps } = context(lock, undefined, broken)
    await expect(git(run, root, ['status'])).rejects.toThrow('git status failed')
    expect(sleeps).toEqual([])
  })

  test('the lock of a linked worktree is its own', async () => {
    const { root } = await fixture()
    const linked = join(await realpath(tempDir('ki-locks-linked-')), 'side')
    await runCommand('git', ['-C', root, 'worktree', 'add', '-q', '-b', 'side', linked], identity)
    const named = (
      await runCommand('git', ['-C', linked, 'rev-parse', '--git-path', 'index.lock'], identity)
    ).output.trim()
    const lock = resolve(linked, named)
    expect(lock).not.toBe(join(root, '.git/index.lock'))
    await writeFile(lock, '')
    const { context: run } = context(lock, undefined)
    await expect(waitForIndexLock(run, await realpath(linked))).rejects.toThrow(lock)
  })
})

describe('a failure part way', () => {
  const commitFails =
    (root: string): Runner =>
    (command, arguments_, environment, limits) =>
      arguments_.includes('commit')
        ? Promise.resolve({ exitCode: 1, output: `fatal: commit refused in ${root}` })
        : runCommand(command, arguments_, environment, limits)

  test('a rename that cannot commit is rolled back, renames and rewrites both', async () => {
    const { root, lock } = await fixture()
    const before = await head(root)
    const { context: run } = context(lock, undefined, commitFails(root))
    await expect(applyFileRenames(run, root, undefined, { skip: [] })).rejects.toThrow('commit refused')
    expect(await exists(join(root, 'docs/My Notes.md'))).toBe(true)
    expect(await exists(join(root, 'docs/my-notes.md'))).toBe(false)
    expect(await readFile(join(root, 'docs/index.md'), 'utf8')).toContain('(My%20Notes.md)')
    expect(await head(root)).toBe(before)
    expect((await runCommand('git', ['-C', root, 'status', '--porcelain'], identity)).output).toBe('')
  })

  test('a conversion that cannot commit is rolled back', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(lock, undefined, commitFails(root))
    await expect(applyConvertLinks(run, root, { zones: [], caseInsensitive: false, sample: 0 })).rejects.toThrow(
      'commit refused'
    )
    expect(await readFile(join(root, 'docs/index.md'), 'utf8')).toContain('[[Plan]]')
    expect((await runCommand('git', ['-C', root, 'status', '--porcelain'], identity)).output).toBe('')
  })

  test('a rollback that fails too says how to restore by hand', async () => {
    const { root, lock } = await fixture()
    const start = await head(root)
    const refusing: Runner = (command, arguments_, environment, limits) =>
      arguments_.includes('reset') ? Promise.reject('no reset') : runCommand(command, arguments_, environment, limits)
    const { context: run } = context(lock, undefined, refusing)
    const error = await rollBack(run, root, start, 'boom').catch((caught: unknown) => caught as Error)
    expect(error.message).toContain('boom')
    expect(error.message).toContain('rolling back failed too: no reset')
    expect(String((error as { next?: string }).next)).toContain(`git reset --hard ${start}`)
  })

  test('a rollback whose git call fails names that failure', async () => {
    const { root, lock } = await fixture()
    const start = await head(root)
    const refusing: Runner = (command, arguments_, environment, limits) =>
      arguments_.includes('reset')
        ? Promise.resolve({ exitCode: 1, output: 'fatal: reset refused' })
        : runCommand(command, arguments_, environment, limits)
    const { context: run } = context(lock, undefined, refusing)
    await expect(rollBack(run, root, start, new Error('first'))).rejects.toThrow('reset refused')
  })

  test('a rollback reports a failure that is not an Error as text', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(lock, undefined)
    const error = await rollBack(run, root, await head(root), 42).catch((caught: unknown) => caught as Error)
    expect(error.message).toBe('42')
  })
})
