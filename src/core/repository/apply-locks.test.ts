import { mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tempDir } from '../../tests/temp-dir.ts'
import { type Runner, runCommand } from '../runtime/runner.ts'
import { applyConvertLinks } from './convert-links.ts'
import { applyFileRenames } from './rename-files.ts'
import { beginJournal, git, type RenameFilesContext, rollBack, waitForIndexLock } from './rename-scan.ts'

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

/** Two zones and a folder to rename, so an apply makes several commits and moves a folder. */
const wide = async (): Promise<{ root: string; lock: string }> => {
  const { root, lock } = await fixture()
  const run = (...arguments_: string[]) => runCommand('git', ['-C', root, ...arguments_], identity)
  await mkdir(join(root, 'Big Folder'), { recursive: true })
  await writeFile(join(root, 'Big Folder/Inner Note.md'), '# Inner\n')
  await writeFile(join(root, 'Root Note.md'), '[inner](Big%20Folder/Inner%20Note.md)\n')
  await run('add', '--all')
  await run('commit', '-q', '-m', 'wide')
  return { root, lock }
}

const status = async (root: string): Promise<string> =>
  (await runCommand('git', ['-C', root, 'status', '--porcelain'], identity)).output

const gitIn = (root: string, ...arguments_: string[]) => runCommand('git', ['-C', root, ...arguments_], identity)

/** A runner that, on its `nth` commit, does `meanwhile` as another session would and then fails the commit. */
const failingCommit =
  (nth: number, meanwhile: () => Promise<unknown>): Runner =>
  async (command, arguments_, environment, limits) => {
    if (arguments_.includes('commit') && --nth === 0) {
      await meanwhile()
      return { exitCode: 1, output: 'fatal: commit refused' }
    }
    return runCommand(command, arguments_, environment, limits)
  }

const options = { skip: [] }

describe('a failure part way', () => {
  test('a rename that cannot commit is rolled back, renames and rewrites both', async () => {
    const { root, lock } = await fixture()
    const before = await head(root)
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(1, () => Promise.resolve())
    )
    const error = (await applyFileRenames(run, root, undefined, options).catch((caught: unknown) => caught)) as Error
    expect(error.message).toBe('git commit failed in ' + root + '\nfatal: commit refused')
    expect(String((error as { next?: string }).next)).toContain(`repository is at ${before}`)
    expect(await exists(join(root, 'docs/My Notes.md'))).toBe(true)
    expect(await exists(join(root, 'docs/my-notes.md'))).toBe(false)
    expect(await readFile(join(root, 'docs/index.md'), 'utf8')).toContain('(My%20Notes.md)')
    expect(await head(root)).toBe(before)
    expect(await status(root)).toBe('')
  })

  test('commits and a moved folder already made are undone by path, the tree otherwise as it was', async () => {
    const { root, lock } = await wide()
    const before = await head(root)
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(2, () => Promise.resolve())
    )
    await expect(applyFileRenames(run, root, undefined, options)).rejects.toThrow('commit refused')
    expect(await head(root)).toBe(before)
    expect(await status(root)).toBe('')
    expect(await exists(join(root, 'Big Folder/Inner Note.md'))).toBe(true)
    expect(await exists(join(root, 'big-folder'))).toBe(false)
    expect(await exists(join(root, 'root-note.md'))).toBe(false)
    expect(await readFile(join(root, 'Root Note.md'), 'utf8')).toContain('Big%20Folder/Inner%20Note.md')
  })

  test('a folder renamed only in case, caught between its two moves, is put back', async () => {
    const { root, lock } = await fixture()
    await mkdir(join(root, 'Archive'), { recursive: true })
    await writeFile(join(root, 'Archive/note.md'), '# Note\n')
    await gitIn(root, 'add', '--all')
    await gitIn(root, 'commit', '-q', '-m', 'archive')
    const before = await head(root)
    let moves = 0
    const stopping: Runner = (command, arguments_, environment, limits) => {
      if (arguments_.includes('mv') && arguments_.includes('Archive') && ++moves === 1)
        return runCommand(command, arguments_, environment, limits).then(() => ({
          exitCode: 1,
          output: 'fatal: cut off'
        }))
      return runCommand(command, arguments_, environment, limits)
    }
    // The second move is never made: the failure comes straight after the first.
    const { context: run } = context(lock, undefined, stopping)
    await expect(applyFileRenames(run, root, undefined, options)).rejects.toThrow('cut off')
    expect(await head(root)).toBe(before)
    expect(await status(root)).toBe('')
    expect(await exists(join(root, 'Archive/note.md'))).toBe(true)
  })

  test('a conversion that cannot commit is rolled back', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(1, () => Promise.resolve())
    )
    await expect(applyConvertLinks(run, root, { zones: [], caseInsensitive: false, sample: 0 })).rejects.toThrow(
      'commit refused'
    )
    expect(await readFile(join(root, 'docs/index.md'), 'utf8')).toContain('[[Plan]]')
    expect(await status(root)).toBe('')
  })

  test('a file another session creates mid-run stops the rollback, and nothing is reset or cleaned', async () => {
    const { root, lock } = await wide()
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(2, () => writeFile(join(root, 'foreign.txt'), 'theirs\n'))
    )
    const start = await head(root)
    const error = (await applyFileRenames(run, root, undefined, options).catch((caught: unknown) => caught)) as Error
    expect(error.message).toContain('nothing was rolled back')
    expect(error.message).toContain('foreign.txt (untracked)')
    expect(error.message).toContain(`started at ${start}`)
    expect(error.message).toContain('made 1 commit (')
    expect(error.message).toContain('root-note.md')
    expect(String((error as { next?: string }).next)).toContain(`git reset -q ${start}`)
    expect(await readFile(join(root, 'foreign.txt'), 'utf8')).toBe('theirs\n')
    expect(await head(root)).not.toBe(start)
    expect(await exists(join(root, 'root-note.md'))).toBe(true)
  })

  test('a tracked file another session edits mid-run stops the rollback and keeps the edit', async () => {
    const { root, lock } = await fixture()
    await writeFile(join(root, 'keep.txt'), 'mine\n')
    await gitIn(root, 'add', '--all')
    await gitIn(root, 'commit', '-q', '-m', 'keep')
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(1, () => writeFile(join(root, 'keep.txt'), 'edited elsewhere\n'))
    )
    const error = (await applyFileRenames(run, root, undefined, options).catch((caught: unknown) => caught)) as Error
    expect(error.message).toContain('keep.txt (status  M)')
    expect(error.message).toContain('made 0 commits')
    expect(await readFile(join(root, 'keep.txt'), 'utf8')).toBe('edited elsewhere\n')
    expect(await exists(join(root, 'docs/my-notes.md'))).toBe(true)
  })

  test('a file the apply committed that another session edits afterwards is theirs', async () => {
    const { root, lock } = await wide()
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(2, () => writeFile(join(root, 'root-note.md'), 'edited elsewhere\n'))
    )
    const error = (await applyFileRenames(run, root, undefined, options).catch((caught: unknown) => caught)) as Error
    expect(error.message).toContain('root-note.md (status  M)')
    expect(await readFile(join(root, 'root-note.md'), 'utf8')).toBe('edited elsewhere\n')
  })

  test('a commit another session makes mid-run stops the rollback', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(1, () => gitIn(root, 'commit', '-q', '--allow-empty', '-m', 'theirs'))
    )
    const error = (await applyFileRenames(run, root, undefined, options).catch((caught: unknown) => caught)) as Error
    const theirs = await head(root)
    expect(error.message).toContain(`commits that are not the apply's: ${theirs}`)
    expect(await exists(join(root, 'docs/my-notes.md'))).toBe(true)
  })

  test('a branch another session switches to mid-run stops the rollback', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(1, () => gitIn(root, 'checkout', '-q', '-b', 'elsewhere'))
    )
    const error = (await applyFileRenames(run, root, undefined, options).catch((caught: unknown) => caught)) as Error
    expect(error.message).toContain('the checked-out branch is refs/heads/elsewhere, not refs/heads/main')
  })

  test('a conversion meets another session the same way', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(
      lock,
      undefined,
      failingCommit(1, () => writeFile(join(root, 'foreign.txt'), 'theirs\n'))
    )
    const error = (await applyConvertLinks(run, root, { zones: [], caseInsensitive: false, sample: 0 }).catch(
      (caught: unknown) => caught
    )) as Error
    expect(error.message).toContain('foreign.txt (untracked)')
    expect(await readFile(join(root, 'docs/index.md'), 'utf8')).not.toContain('[[Plan]]')
  })

  test('commits lost from or reordered on HEAD are reported', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(lock, undefined)
    const start = await head(root)
    await gitIn(root, 'commit', '-q', '--allow-empty', '-m', 'one')
    const one = await head(root)
    await gitIn(root, 'commit', '-q', '--allow-empty', '-m', 'two')
    const two = await head(root)
    const journal = (commits: string[]) => ({
      start,
      branch: 'refs/heads/main',
      commits,
      settled: new Set<string>(),
      pending: new Set<string>(),
      pendingFolders: new Set<string>()
    })
    const lost = await rollBack(run, root, journal([one, two, 'f'.repeat(40)]), 'boom').catch(
      (c: unknown) => c as Error
    )
    expect(lost.message).toContain(`no longer on HEAD: ${'f'.repeat(40)}`)
    const reordered = await rollBack(run, root, journal([two, one]), 'boom').catch((c: unknown) => c as Error)
    expect(reordered.message).toContain('no longer in the order')
    expect(await head(root)).toBe(two)
  })

  test('a failure before anything changed leaves everything as it was', async () => {
    const { root, lock } = await fixture()
    const before = await head(root)
    const { context: run } = context(lock, undefined)
    const journal = await beginJournal(run, root)
    const error = await rollBack(run, root, journal, new Error('early')).catch((caught: unknown) => caught as Error)
    expect(error.message).toBe('early')
    expect(await head(root)).toBe(before)
    expect(await status(root)).toBe('')
  })

  test('a rollback that fails too says how to restore by hand', async () => {
    const { root, lock } = await fixture()
    const refusing: Runner = (command, arguments_, environment, limits) =>
      arguments_.includes('status') ? Promise.reject('no status') : runCommand(command, arguments_, environment, limits)
    const { context: run } = context(lock, undefined, refusing)
    const journal = await beginJournal(run, root)
    const error = await rollBack(run, root, journal, 'boom').catch((caught: unknown) => caught as Error)
    expect(error.message).toContain('boom')
    expect(error.message).toContain('rolling back failed too: no status')
    expect(String((error as { next?: string }).next)).toContain(`git reset -q ${journal.start}`)
    expect(String((error as { next?: string }).next)).not.toContain('git reset --hard')
  })

  test('a rollback whose git call fails names that failure', async () => {
    const { root, lock } = await wide()
    const refusing: Runner = (command, arguments_, environment, limits) =>
      arguments_.includes('reset')
        ? Promise.resolve({ exitCode: 1, output: 'fatal: reset refused' })
        : runCommand(command, arguments_, environment, limits)
    const { context: run } = context(lock, undefined, refusing)
    await expect(applyFileRenames(run, root, undefined, options)).resolves.toBeDefined()
    const journal = await beginJournal(run, root)
    journal.pending.add('Root Note.md')
    await expect(rollBack(run, root, journal, new Error('first'))).rejects.toThrow('reset refused')
  })

  test('a rollback reports a failure that is not an Error as text', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(lock, undefined)
    const error = await rollBack(run, root, await beginJournal(run, root), 42).catch(
      (caught: unknown) => caught as Error
    )
    expect(error.message).toBe('42')
  })

  test('a long account of the apply is cut short', async () => {
    const { root, lock } = await fixture()
    const { context: run } = context(lock, undefined)
    const journal = await beginJournal(run, root)
    for (let index = 0; index < 25; index++) journal.settled.add(`n${index}.md`)
    await writeFile(join(root, 'foreign.txt'), 'x')
    const error = await rollBack(run, root, journal, 'boom').catch((caught: unknown) => caught as Error)
    expect(error.message).toContain('and 5 more')
  })
})
