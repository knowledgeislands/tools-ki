import { access, rm, rmdir } from 'node:fs/promises'
import { join, posix, resolve } from 'node:path'
import { KiError } from '../errors.ts'
import type { Scan } from '../markdown/scan.ts'
import type { Environment } from '../paths.ts'
import { scrubbedGitEnvironment } from '../runtime/git.ts'
import type { Runner } from '../runtime/runner.ts'

/**
 * What the file name migration shares between the repository's own links and the Cairn store's references to its
 * files (KI-TOOL-KI-CLI-226): the context, the git runner, and the readers that find each link form in a Markdown text.
 */
export type LinkForm = 'relative' | 'wiki' | 'input' | 'output' | 'blob' | 'qualified' | 'code' | 'setting'

export interface PlannedRewrite {
  /** The file holding the link, by its path before any rename. */
  readonly file: string
  readonly line: number
  readonly form: LinkForm
  readonly from: string
  readonly to: string
  readonly start: number
  readonly end: number
}

/**
 * A reference to a renamed file held outside the repository's root, in the Cairn store or in a file a tracked
 * symbolic link reaches: listed with the file holding it, by its absolute path, and never edited.
 */
export interface OutsideReference {
  readonly file: string
  readonly line: number
  readonly form: LinkForm
  /** The reference as written, naming the old path. */
  readonly from: string
  /** The reference as it would name the new path. */
  readonly to: string
}

/** A planned rewrite turned into an outside reference held by `file`. */
export const outsideReference = (rewrite: PlannedRewrite, file: string): OutsideReference => ({
  file,
  line: rewrite.line,
  form: rewrite.form,
  from: rewrite.from,
  to: rewrite.to
})

export interface RenameFilesContext {
  readonly runner: Runner
  readonly environment: Environment
  /** The rig's Cairn store, where one is configured; its references to renamed files are listed, never rewritten. */
  readonly store?: string | undefined
  /** Waits between tries at a locked index; a test stands in for the clock. */
  readonly sleep?: ((milliseconds: number) => Promise<void>) | undefined
}

export const SOURCES = /^sources-/
export const MARKDOWN = /\.md$/i

/** Pauses before each new try at a locked index, about five seconds in all. */
const LOCK_BACKOFF_MS: readonly number[] = [50, 100, 200, 400, 800, 1000, 1000, 1000, 1000]

const pause = (context: RenameFilesContext, milliseconds: number): Promise<void> =>
  (context.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms))))(milliseconds)

/** Whether git's failure is a held lock file, as `Unable to create '.git/index.lock': File exists`. */
const lockFailure = (output: string): boolean => /\.lock'?: File exists|another git process/.test(output)

const runGit = (context: RenameFilesContext, root: string, arguments_: readonly string[]) =>
  context.runner(
    'git',
    ['--literal-pathspecs', '-C', root, ...arguments_],
    scrubbedGitEnvironment(context.environment),
    // Bounded, so the runner reports standard output apart from standard error.
    { timeoutMs: 120_000, maxBytes: 64 * 1024 * 1024, platform: process.platform }
  )

/** Runs git, trying again for about five seconds where another process holds a lock file. */
export const git = async (
  context: RenameFilesContext,
  root: string,
  arguments_: readonly string[]
): Promise<string> => {
  let result = await runGit(context, root, arguments_)
  for (const delay of LOCK_BACKOFF_MS) {
    if (result.exitCode === 0 || !lockFailure(result.output)) break
    await pause(context, delay)
    result = await runGit(context, root, arguments_)
  }
  if (result.exitCode !== 0) throw new KiError(`git ${arguments_[0]} failed in ${root}\n${result.output.trim()}`, 1)
  /* v8 ignore next -- a bounded run always reports standard output */
  return result.stdout ?? result.output
}

/**
 * Waits for the repository's index lock, the one for this worktree, to clear, for about five seconds. A lock still
 * held stops the run before anything has changed, so an apply never starts what it cannot finish.
 */
export const waitForIndexLock = async (context: RenameFilesContext, root: string): Promise<void> => {
  const lock = resolve(root, (await git(context, root, ['rev-parse', '--git-path', 'index.lock'])).trim())
  const held = (): Promise<boolean> =>
    access(lock).then(
      () => true,
      () => false
    )
  for (const delay of LOCK_BACKOFF_MS) {
    if (!(await held())) return
    await pause(context, delay)
  }
  if (await held())
    throw new KiError(
      `${lock} is held by another git process`,
      1,
      'nothing was changed; wait for it to finish (or remove it if none is running), then run again'
    )
}

/**
 * What an apply has done to a repository, kept as it goes: the commit it started from and the branch, the commits it
 * made (full SHAs, in order) and the paths it changed. A rollback undoes exactly this and nothing else.
 */
export interface ApplyJournal {
  readonly start: string
  /** The branch checked out when the apply began, `HEAD` where none was. */
  readonly branch: string
  readonly commits: string[]
  /** Paths the apply changed and committed: clean now, so a change to one is another session's. */
  readonly settled: Set<string>
  /** Paths the apply has changed and not yet committed. */
  readonly pending: Set<string>
  /** Temporary folders the apply is moving files through, uncommitted. */
  readonly pendingFolders: Set<string>
}

export const beginJournal = async (context: RenameFilesContext, root: string): Promise<ApplyJournal> => ({
  start: (await git(context, root, ['rev-parse', 'HEAD'])).trim(),
  branch: (await git(context, root, ['rev-parse', '--symbolic-full-name', 'HEAD'])).trim(),
  commits: [],
  settled: new Set(),
  pending: new Set(),
  pendingFolders: new Set()
})

/** Records the paths the apply is about to change, before it changes them. */
export const touch = (journal: ApplyJournal, paths: Iterable<string>): void => {
  for (const path of paths) journal.pending.add(path)
}

/** Records a temporary folder the apply is about to move files through. */
export const touchFolder = (journal: ApplyJournal, path: string): void => {
  journal.pendingFolders.add(path)
}

/** Records the commit the apply has just made; what it changed is committed, so no longer pending. */
export const recordCommit = async (context: RenameFilesContext, root: string, journal: ApplyJournal): Promise<void> => {
  journal.commits.push((await git(context, root, ['rev-parse', 'HEAD'])).trim())
  for (const path of journal.pending) journal.settled.add(path)
  journal.pending.clear()
  journal.pendingFolders.clear()
}

const CHUNK_PATHS = 200

const inChunks = async (paths: readonly string[], each: (chunk: string[]) => Promise<void>): Promise<void> => {
  for (let from = 0; from < paths.length; from += CHUNK_PATHS) await each(paths.slice(from, from + CHUNK_PATHS))
}

const listed = (items: readonly string[]): string =>
  items.length > 20 ? `${items.slice(0, 20).join(', ')}, and ${items.length - 20} more` : items.join(', ')

/** What the apply did, for a report: its start, its commits and its paths. */
const accountOf = (journal: ApplyJournal): string => {
  const paths = [...new Set([...journal.settled, ...journal.pending])].sort()
  return [
    `the apply started at ${journal.start} on ${journal.branch}`,
    `it made ${journal.commits.length} commit${journal.commits.length === 1 ? '' : 's'}${journal.commits.length > 0 ? ` (${journal.commits.join(', ')})` : ''}`,
    `it renamed, rewrote or created ${paths.length === 0 ? 'no paths' : listed(paths)}`
  ].join('; ')
}

/** What has landed in the repository since the apply began that the apply did not do; none where it is all its own. */
const foreignChanges = async (context: RenameFilesContext, root: string, journal: ApplyJournal): Promise<string[]> => {
  const found: string[] = []
  const branch = (await git(context, root, ['rev-parse', '--symbolic-full-name', 'HEAD'])).trim()
  if (branch !== journal.branch) found.push(`the checked-out branch is ${branch}, not ${journal.branch}`)
  const chain = (await git(context, root, ['rev-list', '--reverse', `${journal.start}..HEAD`]))
    .split('\n')
    .filter(Boolean)
  const foreign = chain.filter((commit) => !journal.commits.includes(commit))
  const missing = journal.commits.filter((commit) => !chain.includes(commit))
  if (foreign.length > 0) found.push(`commits that are not the apply's: ${foreign.join(', ')}`)
  if (missing.length > 0) found.push(`the apply's commits are no longer on HEAD: ${missing.join(', ')}`)
  if (foreign.length === 0 && missing.length === 0 && chain.join() !== journal.commits.join())
    found.push("the apply's commits are no longer in the order it made them")
  const entries = (
    await git(context, root, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'])
  )
    .split('\0')
    .filter(Boolean)
  const own = (path: string): boolean =>
    journal.pending.has(path) || [...journal.pendingFolders].some((folder) => path.startsWith(`${folder}/`))
  const stray = entries.filter((entry) => !own(entry.slice(3)))
  if (stray.length > 0)
    found.push(
      `changes the apply did not make: ${listed(stray.map((entry) => `${entry.slice(3)} (${entry.slice(0, 2).trim() === '??' ? 'untracked' : `status ${entry.slice(0, 2)}`})`))}`
    )
  return found
}

/** Undoes the apply's own commits and paths, on a repository checked to hold nothing else. */
const undoOwnWork = async (context: RenameFilesContext, root: string, journal: ApplyJournal): Promise<void> => {
  const entries = (
    await git(context, root, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'])
  )
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3))
  const candidates = [...new Set([...journal.settled, ...journal.pending, ...entries])]
  if (journal.commits.length === 0 && candidates.length === 0) return
  // A mixed reset moves the branch and the index back and leaves the working tree as it is.
  await git(context, root, ['reset', '-q', journal.start])
  const existing = new Set<string>()
  await inChunks(candidates, async (chunk) => {
    const output = await git(context, root, ['ls-tree', '-r', '-z', '--name-only', journal.start, '--', ...chunk])
    for (const path of output.split('\0').filter(Boolean)) existing.add(path)
  })
  // Files the apply created go first, so a case-only rename restores the old spelling afterwards.
  const created = candidates.filter((path) => !existing.has(path))
  for (const path of created) await rm(join(root, path), { force: true })
  await inChunks([...existing], (chunk) =>
    git(context, root, ['restore', `--source=${journal.start}`, '--worktree', '--', ...chunk]).then(() => undefined)
  )
  // Folders the renames created are empty now; each goes, and the empty folders above it, but never one holding files.
  for (const path of created) {
    for (let folder = posix.dirname(path); folder !== '.'; folder = posix.dirname(folder)) {
      if (
        !(await rmdir(join(root, folder)).then(
          () => true,
          () => false
        ))
      )
        break
    }
  }
}

/**
 * Undoes a failed apply, and only the apply: its own commits and its own paths, never another session's work. First it
 * checks that HEAD's commits since the start are exactly the ones the apply made, on the branch it began on, and that
 * the working tree and index hold no change outside the paths the apply is working on. If anything else has landed it
 * stops, changes nothing further and reports what it found, what the apply had done and how to restore by hand. If it
 * is all the apply's own, a mixed reset returns the branch and index to the start, the files the apply created are
 * deleted by their recorded paths and the others are restored from the start commit by path: no hard reset, no clean.
 */
export const rollBack = async (
  context: RenameFilesContext,
  root: string,
  journal: ApplyJournal,
  failure: unknown
): Promise<never> => {
  const reason = failure instanceof Error ? failure.message : String(failure)
  const manual = `to restore by hand: git reset -q ${journal.start} (moves the branch back and keeps the working tree), delete the files the apply created, and git restore --source=${journal.start} --worktree -- <its paths>; do not use reset --hard or clean over a tree that holds other work`
  let found: string[]
  try {
    found = await foreignChanges(context, root, journal)
    if (found.length === 0) await undoOwnWork(context, root, journal)
  } catch (error) {
    throw new KiError(
      `${reason}\nrolling back failed too: ${error instanceof Error ? error.message : String(error)}\n${accountOf(journal)}`,
      1,
      `the repository may hold part of the apply; ${manual}`
    )
  }
  if (found.length > 0)
    throw new KiError(
      `${reason}\nthe apply failed and nothing was rolled back, because the repository holds more than the apply's own work: ${found.join('; ')}\n${accountOf(journal)}`,
      1,
      manual
    )
  throw new KiError(reason, 1, `the apply's own changes were undone; the repository is at ${journal.start}`)
}

/**
 * The forms the repository's own links take; `qualified` belongs to references from outside it, and `code` and
 * `setting` to paths named other than by a link.
 */
export type OwnForm = Exclude<LinkForm, 'qualified' | 'code' | 'setting'>

export interface Candidate {
  readonly form: OwnForm
  /** Offsets of the text a rewrite replaces. */
  readonly start: number
  readonly end: number
  readonly text: string
  /** A wiki-link in a Markdown table row, whose alias pipe is escaped so the row keeps its cells. */
  readonly inTable?: boolean
}

const INLINE = /\]\(\s*(<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))+)/g
const REFERENCE = /^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*(<[^>\n]*>|\S+)/gm
// The alias pipe may be escaped, as `[[Note\|Alias]]` is written in a table row.
const WIKI = /!?\[\[([^\]|#\n]*?)(#[^\]|\n]*?)?(\\?\|[^\]\n]*)?\]\]/g
const TABLE_DELIMITER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*\r?$/

/** The offsets of each Markdown table's rows: its header, its delimiter row and the rows holding a pipe after it. */
const tableRows = (text: string): (readonly [number, number])[] => {
  const rows: (readonly [number, number])[] = []
  const lines: (readonly [number, string])[] = []
  let offset = 0
  for (const line of text.split('\n')) {
    lines.push([offset, line])
    offset += line.length + 1
  }
  for (let index = 1; index < lines.length; index++) {
    if (!TABLE_DELIMITER.test((lines[index] as readonly [number, string])[1])) continue
    let last = index
    while (last + 1 < lines.length && (lines[last + 1] as readonly [number, string])[1].includes('|')) last++
    const [start] = lines[index - 1] as readonly [number, string]
    const [end, tail] = lines[last] as readonly [number, string]
    rows.push([start, end + tail.length])
    index = last
  }
  return rows
}
const BLOB = /https:\/\/github\.com\/[^/\s)>\]"']+\/[^/\s)>\]"']+\/blob\/(?:main|HEAD)\/[^\s)>\]"'#?]+/g

const unwrap = (token: string, offset: number): { text: string; start: number } =>
  token.startsWith('<') ? { text: token.slice(1, -1), start: offset + 1 } : { text: token, start: offset }

/** Link texts outside protected regions, each with the offsets of its path. */
export const bodyCandidates = (text: string, scan: Scan): Candidate[] => {
  const found: Candidate[] = []
  const add = (form: OwnForm, start: number, value: string): void => {
    if (scan.regionAt(start) !== undefined) return
    found.push({ form, start, end: start + value.length, text: value })
  }
  for (const pattern of [INLINE, REFERENCE]) {
    for (const match of text.matchAll(pattern)) {
      const token = match[1] as string
      const offset = (match.index as number) + match[0].length - token.length
      const { text: value, start } = unwrap(token, offset)
      // A link with a scheme is foreign unless it is a blob link, which the blob pattern reads whole.
      if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('#')) continue
      add('relative', start, value.replace(/[#?].*$/, ''))
    }
  }
  const tables = tableRows(text)
  for (const match of text.matchAll(WIKI)) {
    const target = match[1] as string
    if (target === '') continue
    const start = (match.index as number) + match[0].indexOf('[[') + 2
    // A wiki-link in a front matter value is read as one in the body is.
    const region = scan.regionAt(start)
    if (region !== undefined && region !== 'front-matter') continue
    // The span runs over the fragment and alias too, so a rewrite can add an alias after them.
    const span = `${target}${match[2] ?? ''}${match[3] ?? ''}`
    const inTable = tables.some(([from, to]) => from <= start && start < to)
    found.push({ form: 'wiki', start, end: start + span.length, text: target, inTable })
  }
  for (const match of text.matchAll(BLOB)) add('blob', match.index as number, match[0])
  return found
}

/** The paths a front matter `ki-inputs` or `ki-outputs` key lists, inline or as a block. */
export const frontMatterCandidates = (text: string, scan: Scan): Candidate[] => {
  const region = scan.regions.find((candidate) => candidate.kind === 'front-matter')
  if (region === undefined) return []
  const found: Candidate[] = []
  let form: 'input' | 'output' | undefined
  let position = region.start
  for (const line of text.slice(region.start, region.end).split('\n')) {
    const lineStart = position
    position += line.length + 1
    const key = /^(ki-inputs|ki-outputs):[ \t]*(.*?)\r?$/.exec(line)
    const item = /^[ \t]+-[ \t]+(.*?)\r?$/.exec(line)
    let values: string | undefined
    if (key !== null) {
      form = key[1] === 'ki-inputs' ? 'input' : 'output'
      values = key[2]
    } else if (item !== null && form !== undefined) values = item[1]
    else form = undefined
    if (values === undefined || form === undefined) continue
    const inner = values.replace(/^\[|\]$/g, '')
    let cursor = line.indexOf(values) + (values.startsWith('[') ? 1 : 0)
    for (const part of inner.split(',')) {
      const trimmed = part.trim().replace(/^["']|["']$/g, '')
      const at = line.indexOf(trimmed, cursor)
      cursor = part.length + cursor + 1
      if (trimmed === '') continue
      found.push({ form, start: lineStart + at, end: lineStart + at + trimmed.length, text: trimmed })
    }
  }
  return found
}

export const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** The path text with its last segment swapped for a new name, kept percent-encoded where it was. */
export const withName = (written: string, name: string): string => {
  const slash = written.lastIndexOf('/')
  return `${written.slice(0, slash + 1)}${written.includes('%') ? encodeURIComponent(name) : name}`
}

/** How a wiki-link names a file or path: with `.md` only where the link wrote it. */
export const wikiTarget = (candidate: Candidate, path: string): string =>
  /\.md$/i.test(candidate.text) ? path : path.replace(/\.md$/i, '')

/**
 * The text that replaces what a wiki-link spans, its target written anew; `tail` is its fragment and alias as written.
 * A target that changed keeps what the reader saw by an alias of the old name, escaped in a table row.
 */
export const wikiText = (candidate: Candidate, written: string, tail: string): string => {
  // A note already written by its new name needs no alias.
  if (written === candidate.text) return `${written}${tail}`
  // Keep what the reader saw: a note shown by its old name stays shown by it.
  const pipe = candidate.inTable === true ? '\\|' : '|'
  // A note renamed shows its old name; one that only moved folders shows the path it was written by.
  const shown =
    posix.basename(written) === posix.basename(candidate.text) ? candidate.text : posix.basename(candidate.text)
  return tail.includes('|') ? `${written}${tail}` : `${written}${tail}${pipe}${shown}`
}

export const escapesRoot = (path: string): boolean => path === '..' || path.startsWith('../') || posix.isAbsolute(path)
