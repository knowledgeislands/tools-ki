import { lstat, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join, posix, relative, sep } from 'node:path'
import { KiError } from '../errors.ts'
import { digestName, exemptName, kebabName } from '../filesystem/names.ts'
import { resolveLink } from '../markdown/links.ts'
import { scanMarkdown } from '../markdown/scan.ts'
import { indexVault } from '../markdown/vault.ts'
import { type CodeMention, codeMentions, processNoteRewrite } from './rename-mentions.ts'
import {
  bodyCandidates,
  decoded,
  escapesRoot,
  frontMatterCandidates,
  git,
  MARKDOWN,
  type OutsideReference,
  outsideReference,
  type PlannedRewrite,
  type RenameFilesContext,
  SOURCES,
  withName
} from './rename-scan.ts'
import {
  inDigests,
  readDeclaration,
  receivedMaterial,
  type SkipRules,
  skippedFolder,
  skipRules
} from './rename-skips.ts'
import {
  listNonMarkdownReferences,
  type NonMarkdownReference,
  planStoreReferences,
  type StoreState
} from './rename-store.ts'
import { type AmbiguousLink, planWiki, vaultAfter } from './rename-wiki.ts'

export type { CodeMention } from './rename-mentions.ts'
export type { OutsideReference } from './rename-scan.ts'
export type { NonMarkdownReference, StoreState } from './rename-store.ts'
export type { AmbiguousLink } from './rename-wiki.ts'

/**
 * File name migration (ki.apex change 70, step 3): one repository's tracked files whose names are not lowercase
 * kebab-case are planned for renaming, with the links to them, and applied in one commit. Folders keep their names,
 * so a rename only ever changes the last segment of a path. The command writes only inside the repository's root: a
 * reference held outside it, in the Cairn store or in a file a tracked symbolic link reaches, is listed, never edited.
 */

export type { PlannedRewrite, RenameFilesContext } from './rename-scan.ts'

export interface PlannedRename {
  readonly from: string
  readonly to: string
  /** The two names differ only in case, so a case-insensitive file system sees one name. */
  readonly caseOnly: boolean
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
  /** Planned renames left out because `--skip` names them or a folder holding them. */
  readonly skipped: readonly string[]
  /** Tracked files under an OneDrive `sources-*` folder, which are never touched. */
  readonly skippedSources: number
  /** Paths git reports as changed or untracked; apply refuses while any stands. */
  readonly dirty: readonly string[]
  /** The Cairn store, or why there is none. */
  readonly store: StoreState
  /** References to the renamed files held outside the repository's root; listed, never edited. */
  readonly outside: readonly OutsideReference[]
  /** Wiki-links naming more than one file once the renames land: written with their folder path, or left. */
  readonly ambiguous: readonly AmbiguousLink[]
  /** Names of renamed files found in tracked files other than Markdown; listed, never rewritten. */
  readonly nonMarkdown: readonly NonMarkdownReference[]
  /** Names of renamed files found in Markdown code that is not an exact path in a one-line span; listed, never rewritten. */
  readonly codeMentions: readonly CodeMention[]
  /** Set by apply: the repository's commit. */
  readonly commit?: string
}

export interface RenameOptions {
  /** Paths, files or folders, whose planned renames are left out. */
  readonly skip: readonly string[]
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

const entriesOf = async (directory: string): Promise<ReadonlySet<string>> => new Set(await readdir(directory))

const planRenames = async (
  root: string,
  tracked: readonly string[],
  rules: SkipRules,
  skip: readonly string[]
): Promise<{ renames: PlannedRename[]; refusals: string[]; skipped: string[] }> => {
  const renames: PlannedRename[] = []
  const refusals: string[] = []
  const skipped: string[] = []
  const left = skip.map((path) => posix.normalize(path).replace(/^\.\/|\/+$/g, ''))
  const trackedSet = new Set(tracked)
  const targets = new Map<string, string>()
  for (const path of [...tracked].sort()) {
    if (inSources(path) || skippedFolder(path, rules)) continue
    const name = posix.basename(path)
    if (exemptName(name)) continue
    // A digest keeps its timestamp's capitals, which a plain lowercase rename would lose (ZONE-9).
    const kebab = (inDigests(path) ? digestName(name) : undefined) ?? kebabName(name)
    if (kebab === name) continue
    if (left.some((given) => path === given || path.startsWith(`${given}/`))) {
      skipped.push(path)
      continue
    }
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
  return { renames, refusals, skipped }
}

/**
 * Where a tracked file's text lives: in the repository as tracked, through a symbolic link to a file the repository
 * reads in its own right (or to none), or outside the repository's root at the path given.
 */
const placeOf = async (root: string, file: string): Promise<'inside' | 'linked' | { readonly outside: string }> => {
  const path = join(root, file)
  // A file missing from the working tree reads as no text, as the caller finds.
  if ((await lstat(path).catch(() => undefined))?.isSymbolicLink() !== true) return 'inside'
  const target = await realpath(path).catch(() => undefined)
  if (target === undefined || !escapesRoot(relative(root, target).split(sep).join('/'))) return 'linked'
  return { outside: target }
}

interface LinkPlan {
  rewrites: PlannedRewrite[]
  outOfRepository: OutOfRepositoryReference[]
  codeMentions: CodeMention[]
  outside: OutsideReference[]
  ambiguous: AmbiguousLink[]
}

const planLinks = async (
  root: string,
  repository: string | undefined,
  tracked: readonly string[],
  renames: readonly PlannedRename[],
  rules: SkipRules
): Promise<LinkPlan> => {
  const byPath = new Map(renames.map((rename) => [rename.from, rename.to]))
  const plan: LinkPlan = { rewrites: [], outOfRepository: [], codeMentions: [], outside: [], ambiguous: [] }
  if (renames.length === 0) return plan
  const vault = await indexVault(root)
  const after = vaultAfter(vault, byPath)
  // Received material keeps its bytes as it arrived, links and all.
  const readable = (path: string): boolean => MARKDOWN.test(path) && !inSources(path) && !receivedMaterial(path, rules)
  for (const file of tracked.filter(readable).sort()) {
    const place = await placeOf(root, file)
    if (place === 'linked') continue
    const text = await readFile(join(root, file), 'utf8').catch(() => undefined)
    if (text === undefined) continue
    const scan = scanMarkdown(text)
    const rewrites: PlannedRewrite[] = []
    const ambiguous: AmbiguousLink[] = []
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
      const line = scan.lineAt(candidate.start)
      const covered = text.slice(candidate.start, candidate.end)
      let replacement: string | undefined
      if (candidate.form === 'wiki') {
        const wiki = planWiki({ candidate, result, file, line, covered, byPath, after })
        if (wiki.ambiguous !== undefined) ambiguous.push(wiki.ambiguous)
        replacement = wiki.replacement
      } else if (result.kind === 'missing' && candidate.form !== 'blob') {
        const beside = posix.normalize(posix.join(posix.dirname(file), decoded(target)))
        if (escapesRoot(beside)) plan.outOfRepository.push({ file, line, target })
      } else if (result.kind === 'resolved') {
        const to = byPath.get(result.path)
        if (to !== undefined) replacement = withName(target, posix.basename(to))
      }
      if (replacement === undefined || replacement === covered) continue
      rewrites.push({
        file,
        line,
        form: candidate.form,
        from: covered,
        to: replacement,
        start: candidate.start,
        end: candidate.end
      })
    }
    const inCode = codeMentions(text, file, scan, renames)
    // The file's rewrites in the order a reader meets them, its links and its code together.
    const ordered = rewrites.concat(inCode.rewrites).sort((left, right) => left.start - right.start)
    plan.codeMentions.push(...inCode.listed)
    if (place === 'inside') {
      plan.rewrites.push(...ordered)
      plan.ambiguous.push(...ambiguous)
    } else plan.outside.push(...ordered.map((rewrite) => outsideReference(rewrite, place.outside)))
  }
  return plan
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
  repository: string | undefined,
  options: RenameOptions
): Promise<FileRenamePlan> => {
  const physical = await realpath(root)
  refuseSourcesRoot(physical)
  const top = (await git(context, physical, ['rev-parse', '--show-toplevel'])).trim()
  if ((await realpath(top)) !== physical) throw new KiError(`${physical} is not the root of a Git working tree`, 1)
  const tracked = await trackedFiles(context, physical)
  const declaration = await readDeclaration(physical)
  const rules = await skipRules(physical, declaration, tracked)
  const { renames, refusals, skipped } = await planRenames(physical, tracked, rules, options.skip)
  const links = await planLinks(physical, repository, tracked, renames, rules)
  // The declaration is a regular file, as resolving the repository requires, so the setting is rewritten in place.
  const setting = await processNoteRewrite(physical, declaration, renames)
  const rewrites = setting === undefined ? links.rewrites : [setting, ...links.rewrites]
  const status = await git(context, physical, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
  const dirty = status
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3))
  const { store, references } = await planStoreReferences(context, physical, repository, renames)
  // A setting rewritten with the rename is no longer only listed.
  // Received material is neither renamed nor rewritten, so a name in it is not listed either.
  const nonMarkdown = (await listNonMarkdownReferences(context, physical, renames)).filter(
    (reference) =>
      !receivedMaterial(reference.file, rules) && !(reference.file === setting?.file && reference.line === setting.line)
  )
  const outside = [...links.outside, ...references]
  return {
    root: physical,
    renames,
    rewrites,
    outOfRepository: links.outOfRepository,
    codeMentions: links.codeMentions,
    ambiguous: links.ambiguous,
    store,
    outside,
    nonMarkdown,
    refusals,
    skipped,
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
 * commit by literal paths, all inside the repository's root. Refuses on a refusal, a dirty tree or an empty plan; the
 * plan is read again first so a stale one never lands. Nothing outside the root is written or committed.
 */
export const applyFileRenames = async (
  context: RenameFilesContext,
  root: string,
  repository: string | undefined,
  options: RenameOptions
): Promise<FileRenamePlan> => {
  const plan = await planFileRenames(context, root, repository, options)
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
  const commit = (await git(context, plan.root, ['rev-parse', '--short', 'HEAD'])).trim()
  return { ...plan, commit }
}
