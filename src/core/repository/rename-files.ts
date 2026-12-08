import { readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { KiError } from '../errors.ts'
import { exemptName, kebabName } from '../filesystem/names.ts'
import { resolveLink } from '../markdown/links.ts'
import { type Scan, scanMarkdown } from '../markdown/scan.ts'
import { indexVault, type Vault } from '../markdown/vault.ts'
import type { Environment } from '../paths.ts'
import { scrubbedGitEnvironment } from '../runtime/git.ts'
import type { Runner } from '../runtime/runner.ts'

/**
 * File name migration (ki.apex change 70, step 3): one repository's tracked files whose names are not lowercase
 * kebab-case are planned for renaming, with the links to them, and applied in one commit. Folders keep their names,
 * so a rename only ever changes the last segment of a path.
 */

export type LinkForm = 'relative' | 'wiki' | 'input' | 'output' | 'blob'

export interface PlannedRename {
  readonly from: string
  readonly to: string
  /** The two names differ only in case, so a case-insensitive file system sees one name. */
  readonly caseOnly: boolean
}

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

export interface OutOfRepositoryReference {
  readonly file: string
  readonly line: number
  readonly target: string
}

export interface FileRenamePlan {
  readonly root: string
  readonly renames: readonly PlannedRename[]
  readonly rewrites: readonly PlannedRewrite[]
  readonly outOfRepository: readonly OutOfRepositoryReference[]
  /** Reasons a rename cannot proceed; apply refuses while any stands. */
  readonly refusals: readonly string[]
  /** Tracked files under an OneDrive `sources-*` folder, which are never touched. */
  readonly skippedSources: number
  /** Paths git reports as changed or untracked; apply refuses while any stands. */
  readonly dirty: readonly string[]
}

export interface RenameFilesContext {
  readonly runner: Runner
  readonly environment: Environment
}

const SOURCES = /^sources-/
const MARKDOWN = /\.md$/i

const git = async (context: RenameFilesContext, root: string, arguments_: readonly string[]): Promise<string> => {
  const result = await context.runner(
    'git',
    ['--literal-pathspecs', '-C', root, ...arguments_],
    scrubbedGitEnvironment(context.environment),
    // Bounded, so the runner reports standard output apart from standard error.
    { timeoutMs: 120_000, maxBytes: 64 * 1024 * 1024, platform: process.platform }
  )
  if (result.exitCode !== 0) throw new KiError(`git ${arguments_[0]} failed in ${root}\n${result.output.trim()}`, 1)
  /* v8 ignore next -- a bounded run always reports standard output */
  return result.stdout ?? result.output
}

const trackedFiles = async (context: RenameFilesContext, root: string): Promise<string[]> => {
  const listing = await git(context, root, ['ls-files', '-z', '--stage'])
  const paths: string[] = []
  for (const entry of listing.split('\0').filter(Boolean)) {
    // A submodule is another repository's tree, never this one's file.
    /* v8 ignore next -- a fixture needs a second repository to hold one */
    if (entry.startsWith('160000 ')) continue
    paths.push(entry.slice(entry.indexOf('\t') + 1))
  }
  return paths
}

const inSources = (path: string): boolean => path.split('/').some((part) => SOURCES.test(part))

/** Folders that hold tool state or vendored trees, whose files this rule does not own. */
const untouchedFolder = (path: string): boolean =>
  path
    .split('/')
    .slice(0, -1)
    .some((part) => part.startsWith('.') || part === 'node_modules')

const entriesOf = async (directory: string): Promise<ReadonlySet<string>> => new Set(await readdir(directory))

const planRenames = async (
  root: string,
  tracked: readonly string[]
): Promise<{ renames: PlannedRename[]; refusals: string[] }> => {
  const renames: PlannedRename[] = []
  const refusals: string[] = []
  const trackedSet = new Set(tracked)
  const targets = new Map<string, string>()
  for (const path of [...tracked].sort()) {
    if (inSources(path) || untouchedFolder(path)) continue
    const name = posix.basename(path)
    if (exemptName(name)) continue
    const kebab = kebabName(name)
    if (kebab === name) continue
    const to = posix.join(posix.dirname(path), kebab)
    const claimed = targets.get(to)
    if (claimed !== undefined) {
      refusals.push(`${path} and ${claimed} would both become ${to}`)
      continue
    }
    targets.set(to, path)
    // The directory's own listing decides, so a case-insensitive file system never reports a clash with itself.
    const present = (await entriesOf(join(root, posix.dirname(path)))).has(kebab)
    if (trackedSet.has(to) || present) {
      refusals.push(`${path} cannot become ${to}: the target exists`)
      continue
    }
    renames.push({ from: path, to, caseOnly: to.toLowerCase() === path.toLowerCase() })
  }
  return { renames, refusals }
}

interface Candidate {
  readonly form: LinkForm
  /** Offsets of the text a rewrite replaces. */
  readonly start: number
  readonly end: number
  readonly text: string
}

const INLINE = /\]\(\s*(<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))+)/g
const REFERENCE = /^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*(<[^>\n]*>|\S+)/gm
const WIKI = /!?\[\[([^\]|#\n]*)(#[^\]|\n]*)?(\|[^\]\n]*)?\]\]/g
const BLOB = /https:\/\/github\.com\/[^/\s)>\]"']+\/[^/\s)>\]"']+\/blob\/(?:main|HEAD)\/[^\s)>\]"'#?]+/g

const unwrap = (token: string, offset: number): { text: string; start: number } =>
  token.startsWith('<') ? { text: token.slice(1, -1), start: offset + 1 } : { text: token, start: offset }

/** Link texts outside protected regions, each with the offsets of its path. */
const bodyCandidates = (text: string, scan: Scan): Candidate[] => {
  const found: Candidate[] = []
  const add = (form: LinkForm, start: number, value: string): void => {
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
  for (const match of text.matchAll(WIKI)) {
    const target = match[1] as string
    if (target === '') continue
    const start = (match.index as number) + match[0].indexOf('[[') + 2
    if (scan.regionAt(start) !== undefined) continue
    // The span runs over the fragment and alias too, so a rewrite can add an alias after them.
    const span = `${target}${match[2] ?? ''}${match[3] ?? ''}`
    found.push({ form: 'wiki', start, end: start + span.length, text: target })
  }
  for (const match of text.matchAll(BLOB)) add('blob', match.index as number, match[0])
  return found
}

/** The paths a front matter `ki-inputs` or `ki-outputs` key lists, inline or as a block. */
const frontMatterCandidates = (text: string, scan: Scan): Candidate[] => {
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

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** The path text with its last segment swapped for a new name, kept percent-encoded where it was. */
const withName = (written: string, name: string): string => {
  const slash = written.lastIndexOf('/')
  return `${written.slice(0, slash + 1)}${written.includes('%') ? encodeURIComponent(name) : name}`
}

/** The text that replaces what a candidate spans; `tail` is a wiki-link's fragment and alias as written. */
const rewriteFor = (candidate: Candidate, newName: string, tail: string): string => {
  if (candidate.form !== 'wiki') return withName(candidate.text, newName)
  const name = /\.md$/i.test(candidate.text) ? newName : newName.replace(/\.md$/i, '')
  const written = withName(candidate.text, name)
  // A note already written by its new name needs no alias.
  if (written === candidate.text) return `${written}${tail}`
  // Keep what the reader saw: a note shown by its old name stays shown by it.
  return tail.includes('|') ? `${written}${tail}` : `${written}${tail}|${posix.basename(candidate.text)}`
}

const escapesRoot = (path: string): boolean => path === '..' || path.startsWith('../') || posix.isAbsolute(path)

const planLinks = async (
  root: string,
  repository: string | undefined,
  tracked: readonly string[],
  renames: readonly PlannedRename[]
): Promise<{ rewrites: PlannedRewrite[]; outOfRepository: OutOfRepositoryReference[] }> => {
  const byPath = new Map(renames.map((rename) => [rename.from, rename.to]))
  const rewrites: PlannedRewrite[] = []
  const outOfRepository: OutOfRepositoryReference[] = []
  if (renames.length === 0) return { rewrites, outOfRepository }
  const vault: Vault = await indexVault(root)
  for (const file of tracked.filter((path) => MARKDOWN.test(path) && !inSources(path)).sort()) {
    const text = await readFile(join(root, file), 'utf8').catch(() => undefined)
    if (text === undefined) continue
    const scan = scanMarkdown(text)
    const candidates = [...frontMatterCandidates(text, scan), ...bodyCandidates(text, scan)].sort(
      (left, right) => left.start - right.start
    )
    for (const candidate of candidates) {
      const target = candidate.text
      const result = await resolveLink(
        root,
        candidate.form === 'blob'
          ? { form: 'blob', repository: repository ?? '', target }
          : { form: candidate.form, source: file, target },
        vault
      )
      const written = decoded(target)
      if (result.kind === 'missing' && candidate.form !== 'wiki' && candidate.form !== 'blob') {
        const beside = posix.normalize(posix.join(posix.dirname(file), written))
        if (escapesRoot(beside))
          outOfRepository.push({ file, line: scan.lineAt(candidate.start), target: candidate.text })
        continue
      }
      if (result.kind !== 'resolved') continue
      const to = byPath.get(result.path)
      if (to === undefined) continue
      const covered = text.slice(candidate.start, candidate.end)
      const replacement = rewriteFor(candidate, posix.basename(to), covered.slice(candidate.text.length))
      if (replacement === covered) continue
      rewrites.push({
        file,
        line: scan.lineAt(candidate.start),
        form: candidate.form,
        from: covered,
        to: replacement,
        start: candidate.start,
        end: candidate.end
      })
    }
  }
  return { rewrites, outOfRepository }
}

/** The repository's root must not sit under an OneDrive `sources-*` folder. */
const refuseSourcesRoot = (root: string): void => {
  if (root.split('/').some((part) => SOURCES.test(part)))
    throw new KiError(`${root} is under an OneDrive sources-* folder; nothing there is renamed`, 1)
}

/** Plans the migration of one repository without changing anything. */
export const planFileRenames = async (
  context: RenameFilesContext,
  root: string,
  repository?: string
): Promise<FileRenamePlan> => {
  const physical = await realpath(root)
  refuseSourcesRoot(physical)
  const top = (await git(context, physical, ['rev-parse', '--show-toplevel'])).trim()
  if ((await realpath(top)) !== physical) throw new KiError(`${physical} is not the root of a Git working tree`, 1)
  const tracked = await trackedFiles(context, physical)
  const { renames, refusals } = await planRenames(physical, tracked)
  const { rewrites, outOfRepository } = await planLinks(physical, repository, tracked, renames)
  const status = await git(context, physical, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
  const dirty = status
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3))
  return {
    root: physical,
    renames,
    rewrites,
    outOfRepository,
    refusals,
    skippedSources: tracked.filter(inSources).length,
    dirty
  }
}

const subjectOf = (plan: FileRenamePlan): string =>
  `chore(files): rename ${plan.renames.length} file${plan.renames.length === 1 ? '' : 's'} to kebab-case`

/** The commit message: counts only, as the paths are in the commit itself. */
export const renameCommitMessage = (plan: FileRenamePlan): string =>
  `${subjectOf(plan)}\n\nLinks rewritten: ${plan.rewrites.length}.\nStandard: repository 4.1.4, File names.`

/**
 * Applies a plan: `git mv` for each rename (a case-only one through a temporary name), the link rewrites, then one
 * commit by literal paths. Refuses on a refusal, a dirty tree or an empty plan; the plan is read again first so a
 * stale one never lands.
 */
export const applyFileRenames = async (
  context: RenameFilesContext,
  root: string,
  repository?: string
): Promise<FileRenamePlan> => {
  const plan = await planFileRenames(context, root, repository)
  if (plan.dirty.length > 0)
    throw new KiError(
      `${plan.root} has uncommitted changes (${plan.dirty.slice(0, 5).join(', ')}${plan.dirty.length > 5 ? ', ...' : ''})`,
      1,
      'commit or discard them, then run again'
    )
  if (plan.refusals.length > 0)
    throw new KiError(`refusing to rename: ${plan.refusals.join('; ')}`, 1, 'nothing was changed')
  if (plan.renames.length === 0) return plan
  const renamed = new Map(plan.renames.map((rename) => [rename.from, rename.to]))
  // Rewrites are computed against the old tree, so read each file's text before anything moves.
  const edits = new Map<string, PlannedRewrite[]>()
  for (const rewrite of plan.rewrites) edits.set(rewrite.file, [...(edits.get(rewrite.file) ?? []), rewrite])
  const rewritten = new Map<string, string>()
  for (const [file, list] of edits) {
    let text = await readFile(join(plan.root, file), 'utf8')
    for (const edit of [...list].sort((left, right) => right.start - left.start))
      text = `${text.slice(0, edit.start)}${edit.to}${text.slice(edit.end)}`
    rewritten.set(file, text)
  }
  let counter = 0
  for (const rename of plan.renames) {
    if (rename.caseOnly) {
      const temporary = posix.join(posix.dirname(rename.from), `.ki-rename-${counter++}-${posix.basename(rename.to)}`)
      await git(context, plan.root, ['mv', '--', rename.from, temporary])
      await git(context, plan.root, ['mv', '--', temporary, rename.to])
    } else await git(context, plan.root, ['mv', '--', rename.from, rename.to])
  }
  for (const [file, text] of rewritten) await writeFile(join(plan.root, renamed.get(file) ?? file), text)
  const expected = new Set([
    ...plan.renames.flatMap((rename) => [rename.from, rename.to]),
    ...[...rewritten.keys()].map((file) => renamed.get(file) ?? file)
  ])
  // Each path is staged by its literal name. A case-insensitive index holds one entry for both spellings of a
  // case-only rename, so Git refuses the old spelling as a pathspec there; the commit then takes the index, after
  // proving it holds only these paths.
  await git(context, plan.root, ['add', '--', ...[...expected].filter((path) => !renamed.has(path))])
  const staged = (await git(context, plan.root, ['diff', '--cached', '--name-only', '--no-renames', '-z']))
    .split('\0')
    .filter(Boolean)
  const stray = staged.filter((path) => !expected.has(path))
  /* v8 ignore next 2 -- the tree was verified clean moments before, so only a racing session reaches this */
  if (stray.length > 0)
    throw new KiError(`the index holds paths outside the rename (${stray.join(', ')}); nothing was committed`, 1)
  await git(context, plan.root, ['commit', '-q', '-m', renameCommitMessage(plan)])
  return plan
}
