import { readFile, realpath, writeFile } from 'node:fs/promises'
import { join, posix, relative, resolve, sep } from 'node:path'
import { KiError } from '../errors.ts'
import { scanMarkdown } from '../markdown/scan.ts'
import { scrubbedGitEnvironment } from '../runtime/git.ts'
import {
  bodyCandidates,
  decoded,
  escapesRoot,
  frontMatterCandidates,
  git,
  MARKDOWN,
  type PlannedRewrite,
  type RenameFilesContext,
  SOURCES,
  withName
} from './rename-scan.ts'

/**
 * The Cairn store's references to the files a rename moves, and a repository's references in files other than
 * Markdown (KI-TOOL-KI-CLI-226, ki.apex change 70, step 3a). The store is a second Git repository: its references are
 * rewritten and committed there by literal paths, as their own commit beside the repository's. A reference in a file
 * other than Markdown is only listed, never rewritten.
 */

export interface PlannedRenameTarget {
  readonly from: string
  readonly to: string
}

/** Where `STORE.md` and the roster name a file, which the store's contract keeps apart from its work and records. */
export const contractPath = (file: string): boolean => file === 'STORE.md' || file.startsWith('roster/')

export type StoreState =
  | { readonly kind: 'none'; readonly reason: string }
  | {
      readonly kind: 'found'
      /** The store's working tree, resolved. */
      readonly root: string
      /** Each reference, by the store file holding it. */
      readonly rewrites: readonly PlannedRewrite[]
      /** Files this run would rewrite that the store holds uncommitted changes in. */
      readonly dirty: readonly string[]
    }

export interface NonMarkdownReference {
  readonly file: string
  readonly line: number
  /** The name found, as spelt in the file. */
  readonly name: string
  /** The planned renames that name could be, by their old paths. */
  readonly candidates: readonly string[]
  readonly text: string
}

const escapePattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const slugOf = (repository: string | undefined): string | undefined =>
  /^https:\/\/github\.com\/([^/]+\/[^/]+?)\/?$/i.exec(repository ?? '')?.[1]

interface StoreCandidate {
  readonly form: PlannedRewrite['form']
  readonly start: number
  readonly end: number
  /** The repository path the reference names, or the written link text before it is resolved. */
  readonly path: string
  /** What replaces the span, given the renamed path. */
  readonly rewrite: (to: string) => string
}

/** A repository path after `<owner>/<name>:`, without the `@<ref>` that may follow it. */
const withoutRef = (rest: string): string => {
  const at = rest.lastIndexOf('@')
  return at > -1 && !rest.slice(at + 1).includes('/') ? rest.slice(0, at) : rest
}

/** Every reference to a path of the repository in one store file's text. */
const referencesIn = (
  text: string,
  file: string,
  context: { readonly storeRoot: string; readonly repositoryRoot: string; readonly slug: string | undefined },
  byPath: ReadonlyMap<string, string>
): PlannedRewrite[] => {
  const scan = scanMarkdown(text)
  const found = new Map<number, StoreCandidate>()
  const keep = (candidate: StoreCandidate): void => {
    if (!found.has(candidate.start)) found.set(candidate.start, candidate)
  }
  const { slug } = context
  if (slug !== undefined) {
    const prefix = `${slug.toLowerCase()}:`
    for (const entry of frontMatterCandidates(text, scan)) {
      if (!entry.text.toLowerCase().startsWith(prefix)) continue
      const path = withoutRef(entry.text.slice(prefix.length))
      keep({
        form: entry.form,
        start: entry.start + prefix.length,
        end: entry.start + prefix.length + path.length,
        path,
        rewrite: (to) => to
      })
    }
    // A path named in running text or a code span, as STORE.md and the roster name one.
    const named = new RegExp(`(?<![A-Za-z0-9._/-])${escapePattern(slug)}:([^\\s)\\]"'\`,;<>@]+)`, 'gi')
    for (const match of text.matchAll(named)) {
      let path = match[1] as string
      while (!byPath.has(path) && /[.:]$/.test(path)) path = path.slice(0, -1)
      const start = (match.index as number) + match[0].length - (match[1] as string).length
      keep({ form: 'qualified', start, end: start + path.length, path, rewrite: (to) => to })
    }
  }
  for (const candidate of bodyCandidates(text, scan)) {
    if (candidate.form === 'relative') {
      const written = decoded(candidate.text)
      const beside = relative(context.repositoryRoot, resolve(context.storeRoot, posix.dirname(file), written))
        .split(sep)
        .join('/')
      if (!escapesRoot(beside) && beside !== '')
        keep({
          form: 'relative',
          start: candidate.start,
          end: candidate.end,
          path: beside,
          rewrite: (to) => withName(candidate.text, posix.basename(to))
        })
    } else if (candidate.form === 'blob' && slug !== undefined) {
      const blob = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/(?:main|HEAD)\/(.+)$/.exec(candidate.text)
      if (blob === null || (blob[1] as string).toLowerCase() !== slug.toLowerCase()) continue
      keep({
        form: 'blob',
        start: candidate.start,
        end: candidate.end,
        path: decoded(blob[2] as string),
        rewrite: (to) => withName(candidate.text, posix.basename(to))
      })
    }
  }
  const rewrites: PlannedRewrite[] = []
  for (const candidate of [...found.values()].sort((left, right) => left.start - right.start)) {
    const to = byPath.get(candidate.path)
    if (to === undefined) continue
    const covered = text.slice(candidate.start, candidate.end)
    rewrites.push({
      file,
      line: scan.lineAt(candidate.start),
      form: candidate.form,
      from: covered,
      to: candidate.rewrite(to),
      start: candidate.start,
      end: candidate.end
    })
  }
  return rewrites
}

const dirtyIn = async (context: RenameFilesContext, root: string): Promise<string[]> =>
  (await git(context, root, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=no']))
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3))

const none = (reason: string): StoreState => ({ kind: 'none', reason })

/**
 * Finds the references to renamed files in the Cairn store's tracked Markdown: `owner/name:path` entries in
 * `ki-inputs` and `ki-outputs`, the same form in running text (`STORE.md`, the roster), `main` blob links to the
 * repository, and relative links that reach its checkout. A link pinned to a commit stays valid and is left alone.
 * Where the store cannot be used, the state says why and the repository is renamed alone.
 */
export const planStoreReferences = async (
  context: RenameFilesContext,
  repositoryRoot: string,
  repository: string | undefined,
  renames: readonly PlannedRenameTarget[]
): Promise<StoreState> => {
  if (context.store === undefined)
    return none('no Cairn store found (MCP_CAIRN_STORE, or [store] path in cairn/config.toml)')
  const root = await realpath(context.store).catch(() => undefined)
  if (root === undefined) return none(`${context.store} does not exist`)
  if (root === repositoryRoot) return none('the Cairn store is the repository itself')
  const top = await git(context, root, ['rev-parse', '--show-toplevel']).catch(() => undefined)
  if (top === undefined || (await realpath(top.trim())) !== root) return none(`${root} is not a Git working tree`)
  const byPath = new Map(renames.map((rename) => [rename.from, rename.to]))
  const rewrites: PlannedRewrite[] = []
  if (renames.length > 0) {
    const tracked = (await git(context, root, ['ls-files', '-z'])).split('\0').filter(Boolean)
    const slug = slugOf(repository)
    for (const file of tracked.filter((path) => MARKDOWN.test(path)).sort()) {
      const text = await readFile(join(root, file), 'utf8').catch(() => undefined)
      if (text === undefined) continue
      rewrites.push(...referencesIn(text, file, { storeRoot: root, repositoryRoot, slug }, byPath))
    }
  }
  const touched = new Set(rewrites.map((rewrite) => rewrite.file))
  const dirty = (await dirtyIn(context, root)).filter((path) => touched.has(path))
  return { kind: 'found', root, rewrites, dirty }
}

/**
 * Refuses, before anything changes, a store this run cannot commit to cleanly: uncommitted changes in a file it would
 * rewrite, or a checkout behind its remote. The remote is fetched first; a store with no upstream cannot be behind.
 */
export const checkStoreReady = async (
  context: RenameFilesContext,
  store: Extract<StoreState, { kind: 'found' }>
): Promise<void> => {
  if (store.dirty.length > 0)
    throw new KiError(
      `the Cairn store has uncommitted changes in files this run would rewrite (${store.dirty.slice(0, 5).join(', ')}${store.dirty.length > 5 ? ', ...' : ''})`,
      1,
      `commit or discard them in ${store.root}, then run again; nothing was changed`
    )
  const upstream = await git(context, store.root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'])
    .then((name) => name.trim())
    .catch(() => undefined)
  if (upstream === undefined) return
  await git(context, store.root, ['fetch', '-q']).catch((error: Error) => {
    throw new KiError(
      `the Cairn store's remote could not be fetched, so it cannot be shown level: ${error.message}`,
      1,
      'nothing was changed'
    )
  })
  const behind = Number((await git(context, store.root, ['rev-list', '--count', `HEAD..${upstream}`])).trim())
  if (behind > 0)
    throw new KiError(
      `the Cairn store is ${behind} commit${behind === 1 ? '' : 's'} behind ${upstream}`,
      1,
      `pull it in ${store.root}, then run again; nothing was changed`
    )
}

/** The text of each store file with its references rewritten, read now and checked against the plan. */
export const storeTexts = async (
  store: Extract<StoreState, { kind: 'found' }>
): Promise<{ original: Map<string, string>; rewritten: Map<string, string> }> => {
  const original = new Map<string, string>()
  const rewritten = new Map<string, string>()
  const edits = new Map<string, PlannedRewrite[]>()
  for (const rewrite of store.rewrites) edits.set(rewrite.file, [...(edits.get(rewrite.file) ?? []), rewrite])
  for (const [file, list] of edits) {
    let text = await readFile(join(store.root, file), 'utf8')
    original.set(file, text)
    for (const edit of [...list].sort((left, right) => right.start - left.start)) {
      /* v8 ignore next 2 -- the plan is read again moments before, so only a racing session reaches this */
      if (text.slice(edit.start, edit.end) !== edit.from)
        throw new KiError(`${file} changed while the run was planned; nothing was changed`, 1)
      text = `${text.slice(0, edit.start)}${edit.to}${text.slice(edit.end)}`
    }
    rewritten.set(file, text)
  }
  return { original, rewritten }
}

/** Writes the rewritten store files and commits them there by literal paths; the originals come back on failure. */
export const commitStore = async (
  context: RenameFilesContext,
  store: Extract<StoreState, { kind: 'found' }>,
  texts: { original: ReadonlyMap<string, string>; rewritten: ReadonlyMap<string, string> },
  message: string
): Promise<string> => {
  try {
    for (const [file, text] of texts.rewritten) await writeFile(join(store.root, file), text)
    await git(context, store.root, ['commit', '-q', '-m', message, '--', ...texts.rewritten.keys()])
  } catch (error) {
    for (const [file, text] of texts.original) await writeFile(join(store.root, file), text)
    throw error
  }
  return (await git(context, store.root, ['rev-parse', '--short', 'HEAD'])).trim()
}

const NEEDLES = 400

/**
 * Names of renamed files found in the repository's tracked files other than Markdown, as a listing only. A name is
 * found by its file name, plain or percent-encoded, not inside a longer name, so a hit may be another file of the same
 * name and each says which renames it could be.
 */
export const listNonMarkdownReferences = async (
  context: RenameFilesContext,
  root: string,
  renames: readonly PlannedRenameTarget[]
): Promise<NonMarkdownReference[]> => {
  const byName = new Map<string, string[]>()
  for (const { from } of renames) {
    const name = posix.basename(from)
    for (const needle of new Set([name, encodeURIComponent(name)]))
      byName.set(needle, [...(byName.get(needle) ?? []), from])
  }
  const needles = [...byName.keys()].sort()
  const found: NonMarkdownReference[] = []
  for (let at = 0; at < needles.length; at += NEEDLES) {
    const chunk = needles.slice(at, at + NEEDLES)
    const result = await context.runner(
      'git',
      [
        '-C',
        root,
        'grep',
        '-I',
        '-n',
        '-F',
        '-z',
        '--no-color',
        ...chunk.flatMap((needle) => ['-e', needle]),
        '--',
        '.',
        ':(exclude,icase)*.md'
      ],
      // A grep with no match exits 1; the environment is the same scrubbed one the other calls use.
      scrubbedGitEnvironment(context.environment),
      { timeoutMs: 120_000, maxBytes: 64 * 1024 * 1024, platform: process.platform }
    )
    if (result.exitCode === 1) continue
    if (result.exitCode !== 0) throw new KiError(`git grep failed in ${root}\n${result.output.trim()}`, 1)
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_-])(?:${[...chunk]
        .sort((left, right) => right.length - left.length)
        .map(escapePattern)
        .join('|')})(?![A-Za-z0-9_-])`,
      'g'
    )
    /* v8 ignore next -- a bounded run always reports standard output */
    for (const record of (result.stdout ?? result.output).split('\n').filter(Boolean)) {
      const [file, line, ...rest] = record.split('\0') as [string, string, ...string[]]
      if (file.split('/').some((part) => SOURCES.test(part))) continue
      const text = rest.join('\0')
      for (const match of text.matchAll(pattern))
        found.push({
          file,
          line: Number(line),
          name: match[0],
          candidates: byName.get(match[0]) as string[],
          text: text.trim().slice(0, 120)
        })
    }
  }
  return found.sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line)
}
