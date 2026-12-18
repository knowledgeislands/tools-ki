import { lstat, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join, posix, relative, sep } from 'node:path'
import { KiError } from '../errors.ts'
import { digestName, exemptName, kebabName } from '../filesystem/names.ts'
import { resolveLink } from '../markdown/links.ts'
import { scanMarkdown } from '../markdown/scan.ts'
import { indexVault } from '../markdown/vault.ts'
import {
  besideSource,
  type ExemptPath,
  type PathMapper,
  type PlannedFolderRename,
  pathMapper,
  planFolderRenames,
  retargetBlob,
  retargetPath,
  trackedFolders
} from './rename-folders.ts'
import {
  type CodeMention,
  codeMentions,
  declarationRewrites,
  folderMentions,
  PATH_CONFIGURATIONS,
  processNoteRewrite,
  type RenamedPath
} from './rename-mentions.ts'
import {
  type ApplyJournal,
  beginJournal,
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
  recordCommit,
  rollBack,
  SOURCES,
  touch,
  touchFolder,
  waitForIndexLock
} from './rename-scan.ts'
import {
  inDigests,
  inTnParking,
  inTnTerritory,
  linksLeftAlone,
  readDeclaration,
  receivedMaterial,
  type SkipRules,
  skipReason,
  skipRules,
  TN_PARKING
} from './rename-skips.ts'
import {
  listNonMarkdownReferences,
  type NonMarkdownReference,
  planStoreReferences,
  type StoreState
} from './rename-store.ts'
import { type AmbiguousLink, planWiki, vaultAfter } from './rename-wiki.ts'

export type { ExemptPath, PlannedFolderRename } from './rename-folders.ts'
export type { CodeMention } from './rename-mentions.ts'
export type { OutsideReference } from './rename-scan.ts'
export type { NonMarkdownReference, StoreState } from './rename-store.ts'
export type { AmbiguousLink } from './rename-wiki.ts'

/**
 * File name migration (ki.apex change 70, step 3): one repository's tracked files whose names are not lowercase
 * kebab-case are planned for renaming, with the links to them, and applied in one commit. So are the folders holding
 * them (FOLDERS-KEBAB a), planned from the top and applied deepest first, with every link through a renamed folder. The
 * command writes only inside the repository's root: a reference held outside it, in the Cairn store or in a file a
 * tracked symbolic link reaches, is listed, never edited.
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
  /** The files whose names change, each by its own folder as it stands before the folders are renamed. */
  readonly renames: readonly PlannedRename[]
  /** The folders renamed, deepest first; each `to` is the path once its renamed parents have landed. */
  readonly folderRenames: readonly PlannedFolderRename[]
  readonly rewrites: readonly PlannedRewrite[]
  readonly outOfRepository: readonly OutOfRepositoryReference[]
  /** Reasons a rename cannot proceed; apply refuses while any stands. */
  readonly refusals: readonly string[]
  /** Planned renames, files and folders (written with a trailing `/`), left out because `--skip` names them or a folder holding them. */
  readonly skipped: readonly string[]
  /**
   * Files and folders the rule flags whose rename an exemption holds back (received material, a chat export, a working
   * area `+/` or `-/`, a code source tree and the like), each with its reason. Never a refusal: apply goes on.
   */
  readonly exempt: readonly ExemptPath[]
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
  /** Set by apply: the repository's commits, one per zone and a last for the links of zones nothing was renamed in. */
  readonly commits?: readonly RenameCommit[]
}

export interface RenameCommit {
  /** The zone, a top-level folder as it was named before the renames, `(root)` for the root, or `(links)`. */
  readonly zone: string
  readonly commit: string
  readonly files: number
  readonly folders: number
  readonly links: number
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

const skippedPaths = (skip: readonly string[]): string[] =>
  skip.map((path) => posix.normalize(path).replace(/^\.\/|\/+$/g, ''))

const planRenames = async (
  root: string,
  tracked: readonly string[],
  rules: SkipRules,
  skip: readonly string[]
): Promise<{ renames: PlannedRename[]; refusals: string[]; skipped: string[]; exempt: ExemptPath[] }> => {
  const renames: PlannedRename[] = []
  const refusals: string[] = []
  const skipped: string[] = []
  const exempt: ExemptPath[] = []
  const left = skippedPaths(skip)
  const trackedSet = new Set(tracked)
  const targets = new Map<string, string>()
  for (const path of [...tracked].sort()) {
    if (inSources(path)) continue
    const name = posix.basename(path)
    if (exemptName(name)) continue
    // A digest keeps its timestamp's capitals, which a plain lowercase rename would lose (ZONE-9).
    const kebab = (inDigests(path) ? digestName(name) : undefined) ?? kebabName(name)
    if (kebab === name) continue
    // A name the rule flags but an exemption keeps is reported, never silent.
    const reason = skipReason(path, rules)
    if (reason !== undefined) {
      exempt.push({ path, reason })
      continue
    }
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
  return { renames, refusals, skipped, exempt }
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
  folders: readonly PlannedFolderRename[],
  mapper: PathMapper,
  rules: SkipRules
): Promise<LinkPlan> => {
  const plan: LinkPlan = { rewrites: [], outOfRepository: [], codeMentions: [], outside: [], ambiguous: [] }
  if (renames.length === 0 && folders.length === 0) return plan
  const vault = await indexVault(root)
  // Every file that moves, by its path before and its path after, whether tracked or only on disk.
  const byPath = new Map<string, string>()
  for (const path of new Set([...vault.files, ...tracked])) {
    const to = mapper.finalPath(path)
    if (to !== path) byPath.set(path, to)
  }
  const after = vaultAfter(vault, byPath)
  const nameMoves: RenamedPath[] = renames.map((rename) => ({ from: rename.from, to: mapper.finalPath(rename.from) }))
  const folderMoves: RenamedPath[] = folders.map((folder) => ({ from: folder.from, to: folder.to }))
  // Material delivered or received keeps its bytes as it arrived, links and all; the intake folder `+/` is read.
  const readable = (path: string): boolean => MARKDOWN.test(path) && !inSources(path) && !linksLeftAlone(path, rules)
  for (const file of tracked.filter(readable).sort()) {
    const fileAfter = mapper.finalPath(file)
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
        const wiki = planWiki({ candidate, result, file, line, covered, byPath, after, fileAfter })
        if (wiki.ambiguous !== undefined) ambiguous.push(wiki.ambiguous)
        replacement = wiki.replacement
      } else if (result.kind === 'missing' && candidate.form !== 'blob') {
        const beside = posix.normalize(posix.join(posix.dirname(file), decoded(target)))
        if (escapesRoot(beside)) plan.outOfRepository.push({ file, line, target })
      } else if (result.kind === 'resolved') {
        const to = byPath.get(result.path)
        const sourceMoved = posix.dirname(fileAfter) !== posix.dirname(file)
        if (candidate.form === 'blob') {
          if (to !== undefined) replacement = retargetBlob(target, result.path, to)
        } else if (to !== undefined || sourceMoved)
          replacement = retargetPath({
            written: target,
            resolved: result.path,
            to: to ?? result.path,
            source: file,
            sourceAfter: fileAfter,
            fromRoot: candidate.form !== 'relative' && !besideSource(target, file, result.path)
          })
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
    const inCode = codeMentions(text, file, scan, nameMoves, fileAfter)
    const inFolders = folderMentions(
      text,
      file,
      scan,
      folderMoves,
      fileAfter,
      new Set(inCode.rewrites.map((rewrite) => rewrite.start))
    )
    // The file's rewrites in the order a reader meets them, its links and its code together.
    const ordered = rewrites.concat(inCode.rewrites, inFolders).sort((left, right) => left.start - right.start)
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

/** The plan of a repository in the `tn` territory: nothing is renamed or rewritten, and the repository is reported as skipped. */
const tnTerritoryPlan = (root: string): FileRenamePlan => ({
  root,
  renames: [],
  folderRenames: [],
  rewrites: [],
  outOfRepository: [],
  refusals: [],
  skipped: [],
  exempt: [{ path: './', reason: `${TN_PARKING}: the repository is in the tn territory` }],
  skippedSources: 0,
  dirty: [],
  store: { kind: 'none', reason: 'the repository is in the tn territory' },
  outside: [],
  ambiguous: [],
  nonMarkdown: [],
  codeMentions: []
})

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
  if (inTnTerritory(physical, declaration)) return tnTerritoryPlan(physical)
  const rules = await skipRules(physical, declaration, tracked)
  const files = await planRenames(physical, tracked, rules, options.skip)
  const folderPlan = await planFolderRenames(
    physical,
    trackedFolders(tracked.filter((path) => !inSources(path))),
    rules,
    skippedPaths(options.skip),
    (folder) => folder.split('/').some((part) => SOURCES.test(part))
  )
  const { renames, folderRenames } = { renames: files.renames, folderRenames: folderPlan.folderRenames }
  const refusals = [...files.refusals, ...folderPlan.refusals]
  const skipped = [...files.skipped, ...folderPlan.skipped]
  const mapper = pathMapper(folderRenames, new Map(renames.map((rename) => [rename.from, rename.to])))
  // Every tracked file that moves, by its path before and after: renamed itself, or carried by a renamed folder.
  const moves: RenamedPath[] = tracked
    .map((path) => ({ from: path, to: mapper.finalPath(path) }))
    .filter((move) => move.from !== move.to)
  const folderMoves: RenamedPath[] = folderRenames.map((folder) => ({ from: folder.from, to: folder.to }))
  const links = await planLinks(physical, repository, tracked, renames, folderRenames, mapper, rules)
  // The declaration is a regular file, as resolving the repository requires, so its paths are rewritten in place.
  const setting = await processNoteRewrite(physical, declaration, moves)
  const declared = [
    ...(setting === undefined ? [] : [setting]),
    ...(await declarationRewrites(physical, moves, folderMoves, new Set(setting === undefined ? [] : [setting.start]))),
    ...(
      await Promise.all(
        PATH_CONFIGURATIONS.slice(1).map((file) =>
          declarationRewrites(physical, moves, folderMoves, new Set<number>(), file)
        )
      )
    ).flat()
  ]
  const rewrites = [...declared, ...links.rewrites]
  const status = await git(context, physical, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
  const dirty = status
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3))
  const { store, references } = await planStoreReferences(context, physical, repository, moves)
  // A setting rewritten with the rename is no longer only listed.
  // Received material is neither renamed nor rewritten, so a name in it is not listed either.
  const nonMarkdown = (await listNonMarkdownReferences(context, physical, renames, folderRenames)).filter(
    (reference) =>
      !receivedMaterial(reference.file, rules) &&
      !inTnParking(reference.file) &&
      !declared.some((rewrite) => reference.file === rewrite.file && reference.line === rewrite.line)
  )
  const outside = [...links.outside, ...references]
  return {
    root: physical,
    renames,
    folderRenames,
    rewrites,
    outOfRepository: links.outOfRepository,
    codeMentions: links.codeMentions,
    ambiguous: links.ambiguous,
    store,
    outside,
    nonMarkdown,
    refusals,
    skipped,
    exempt: [...files.exempt, ...folderPlan.exempt].sort((left, right) => left.path.localeCompare(right.path)),
    skippedSources: tracked.filter(inSources).length,
    dirty
  }
}

const ROOT_ZONE = '(root)'

/** Orders zones with the root first, then by name, whichever side the root is on. */
export const compareZones = (left: string, right: string): number =>
  left === ROOT_ZONE ? -1 : right === ROOT_ZONE ? 1 : left.localeCompare(right)
const LINKS_ZONE = '(links)'

/** The zone of a path as it stands before the renames: its top-level folder, or the root for a file there. */
const zoneOf = (path: string): string => (path.includes('/') ? (path.split('/')[0] as string) : ROOT_ZONE)

/** The zone of a folder: its top-level folder, itself where it is one. */
const folderZone = (path: string): string => path.split('/')[0] as string

const count = (number: number, noun: string): string => `${number} ${noun}${number === 1 ? '' : 's'}`

/**
 * The commit message of one zone, `chore(files): rename 12 files and 3 folders in <zone>`: counts only, as the paths are
 * in the commit itself. `(links)` is the closing commit of the links held in zones nothing was renamed in, a `fix(links)`.
 */
export const renameCommitMessage = (commit: Omit<RenameCommit, 'commit'>): string => {
  const standard = 'Standard: repository 4.1.4, File names.'
  if (commit.zone === LINKS_ZONE)
    return `fix(links): rewrite ${count(commit.links, 'link')} to renamed files in other zones\n\n${standard}`
  const parts = [
    ...(commit.files > 0 || commit.folders === 0 ? [count(commit.files, 'file')] : []),
    ...(commit.folders > 0 ? [count(commit.folders, 'folder')] : [])
  ]
  const where = commit.zone === ROOT_ZONE ? 'the root' : commit.zone
  return `chore(files): rename ${parts.join(' and ')} in ${where}\n\nLinks rewritten: ${commit.links}.\n${standard}`
}

/**
 * Applies a plan: `git mv` for each rename (a case-only one through a temporary name), the link rewrites, and one
 * commit per zone, a zone being a top-level folder (or the root), each by literal paths, all inside the repository's
 * root. A zone's commit holds the renames of the paths that were in it and the links rewritten in its notes, whichever
 * zone the renamed target is in; the links rewritten in zones nothing was renamed in follow in one last `fix(links)`
 * commit, so no rewrite is left uncommitted. Refuses on a refusal, a dirty tree or an empty plan; the plan is read
 * again first so a stale one never lands. Nothing outside the root is written or committed. A step that fails undoes
 * only the apply's own commits and paths, and reports instead of undoing where another session's work has landed
 * (`rollBack`); it never resets or cleans the whole tree.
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
  if (plan.renames.length === 0 && plan.folderRenames.length === 0) return plan
  // Nothing changes before the index lock is clear; a failure once changes begin undoes only this apply's own work.
  await waitForIndexLock(context, plan.root)
  const journal = await beginJournal(context, plan.root)
  try {
    return await executeRenames(context, plan, journal)
  } catch (error) {
    return await rollBack(context, plan.root, journal, error)
  }
}

/** The apply's changes: the renames, the rewrites and the commits of a plan already checked. */
const executeRenames = async (
  context: RenameFilesContext,
  plan: FileRenamePlan,
  journal: ApplyJournal
): Promise<FileRenamePlan> => {
  const renamed = new Map(plan.renames.map((rename) => [rename.from, rename.to]))
  const mapper = pathMapper(plan.folderRenames, renamed)
  const tracked = await trackedFiles(context, plan.root)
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
  const moved = new Map(
    tracked.flatMap((path): [string, string][] =>
      mapper.finalPath(path) === path ? [] : [[path, mapper.finalPath(path)]]
    )
  )
  // Each commit's work: the zones renames fall in, in path order with the root first, then the links left over.
  const zones = [
    ...new Set([
      ...plan.renames.map((rename) => zoneOf(rename.from)),
      ...plan.folderRenames.map((folder) => folderZone(folder.from))
    ])
  ].sort(compareZones)
  const commits: RenameCommit[] = []
  let counter = 0
  const land = async (
    zone: string,
    work: Omit<RenameCommit, 'commit' | 'zone'>,
    expected: Set<string>
  ): Promise<void> => {
    // Each path is staged by its literal name. A case-insensitive index holds one entry for both spellings of a
    // case-only rename, so Git refuses the old spelling as a pathspec there; the commit then takes the index, after
    // proving it holds only these paths.
    await git(context, plan.root, ['add', '--', ...[...expected].filter((path) => !moved.has(path))])
    const staged = (await git(context, plan.root, ['diff', '--cached', '--name-only', '--no-renames', '-z']))
      .split('\0')
      .filter(Boolean)
    const stray = staged.filter((path) => !expected.has(path))
    /* v8 ignore next 2 -- the tree was verified clean moments before, so only a racing session reaches this */
    if (stray.length > 0)
      throw new KiError(`the index holds paths outside the rename (${stray.join(', ')}); nothing was committed`, 1)
    await git(context, plan.root, ['commit', '-q', '-m', renameCommitMessage({ zone, ...work })])
    const commit = (await git(context, plan.root, ['rev-parse', '--short', 'HEAD'])).trim()
    await recordCommit(context, plan.root, journal)
    commits.push({ zone, commit, ...work })
  }
  for (const zone of zones) {
    const files = plan.renames.filter((rename) => zoneOf(rename.from) === zone)
    const folders = plan.folderRenames.filter((folder) => folderZone(folder.from) === zone)
    const inZone = [...rewritten.keys()].filter((file) => zoneOf(file) === zone)
    const expected = new Set<string>([
      ...[...moved].filter(([from]) => zoneOf(from) === zone).flat(),
      ...inZone.map((file) => mapper.finalPath(file))
    ])
    // Recorded before any of it changes, so a rollback knows which paths are the apply's own.
    touch(journal, expected)
    for (const rename of files) {
      if (rename.caseOnly) {
        const temporary = posix.join(posix.dirname(rename.from), `.ki-rename-${counter++}-${posix.basename(rename.to)}`)
        touch(journal, [temporary])
        await git(context, plan.root, ['mv', '--', rename.from, temporary])
        await git(context, plan.root, ['mv', '--', temporary, rename.to])
      } else await git(context, plan.root, ['mv', '--', rename.from, rename.to])
    }
    // Folders last and deepest first, so each is still where the plan read it; a case-only one goes through a temporary name.
    for (const folder of folders) {
      const to = posix.join(posix.dirname(folder.from), posix.basename(folder.to))
      if (folder.caseOnly) {
        const temporary = posix.join(posix.dirname(folder.from), `.ki-rename-${counter++}-${posix.basename(to)}`)
        touchFolder(journal, temporary)
        await git(context, plan.root, ['mv', '--', folder.from, temporary])
        await git(context, plan.root, ['mv', '--', temporary, to])
      } else await git(context, plan.root, ['mv', '--', folder.from, to])
    }
    for (const file of inZone) await writeFile(join(plan.root, mapper.finalPath(file)), rewritten.get(file) as string)
    await land(
      zone,
      {
        files: files.length,
        folders: folders.length,
        links: plan.rewrites.filter((rewrite) => zoneOf(rewrite.file) === zone).length
      },
      expected
    )
  }
  const left = [...rewritten.keys()].filter((file) => !zones.includes(zoneOf(file)))
  if (left.length > 0) {
    touch(journal, left)
    for (const file of left) await writeFile(join(plan.root, file), rewritten.get(file) as string)
    await land(
      LINKS_ZONE,
      { files: 0, folders: 0, links: plan.rewrites.filter((rewrite) => left.includes(rewrite.file)).length },
      new Set(left)
    )
  }
  return { ...plan, commits }
}
