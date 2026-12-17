import { readdir } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { exemptFolderName, kebabFolderName } from '../filesystem/names.ts'
import { decoded, withName } from './rename-scan.ts'
import { directoryReason, type SkipRules } from './rename-skips.ts'

/**
 * Folder names (FOLDERS-KEBAB a): a folder holding tracked files whose name is not lowercase kebab-case is planned for
 * renaming like a file, `Engineering Practice/` becoming `engineering-practice/`. The renames are planned level by
 * level from the top, so a nested folder's final path is computed against its already-renamed parents, and applied
 * deepest first, so every `git mv` finds its folder where the plan read it. A folder whose new name is taken, or taken
 * by another folder's new name, is reported as a refusal and never merged.
 */

export interface PlannedFolderRename {
  /** The folder's path before any rename. */
  readonly from: string
  /** The folder's path once every rename lands, its renamed parents included. */
  readonly to: string
  /** The two names differ only in case, so a case-insensitive file system sees one name. */
  readonly caseOnly: boolean
}

const parentOf = (path: string): string => {
  const parent = posix.dirname(path)
  return parent === '.' ? '' : parent
}

/** Every folder holding a tracked file, each with its ancestors, the root excluded. */
export const trackedFolders = (tracked: readonly string[]): string[] => {
  const folders = new Set<string>()
  for (const path of tracked)
    for (let folder = parentOf(path); folder !== ''; folder = parentOf(folder)) {
      if (folders.has(folder)) break
      folders.add(folder)
    }
  return [...folders]
}

const entriesOf = async (directory: string): Promise<ReadonlySet<string>> =>
  new Set(await readdir(directory).catch(() => [] as string[]))

/** A file or folder whose name the rule flags and an exemption leaves as it stands. */
export interface ExemptPath {
  /** The path, a folder's with a trailing `/`. */
  readonly path: string
  /** Why the name is left: `received material`, `chat export`, `working area +/` and the like. */
  readonly reason: string
}

export interface FolderPlan {
  readonly folderRenames: PlannedFolderRename[]
  readonly refusals: string[]
  readonly skipped: string[]
  /** Folders the rule would rename that an exemption leaves, each with its reason. */
  readonly exempt: ExemptPath[]
}

/**
 * Plans the folder renames of a repository's tracked folders. Each level takes the names it keeps first, so a folder
 * that already stands under a name is never displaced by another's new one; a name is then given to the first folder
 * that claims it, in path order, and a later claimant is refused.
 */
export const planFolderRenames = async (
  root: string,
  folders: readonly string[],
  rules: SkipRules,
  skip: readonly string[],
  isExempt: (folder: string) => boolean
): Promise<FolderPlan> => {
  const folderRenames: PlannedFolderRename[] = []
  const refusals: string[] = []
  const skipped: string[] = []
  const exempt: ExemptPath[] = []
  const finals = new Map<string, string>()
  const claims = new Map<string, string>()
  const levels = new Map<number, string[]>()
  for (const folder of [...folders].sort()) {
    const depth = folder.split('/').length
    levels.set(depth, [...(levels.get(depth) ?? []), folder])
  }
  for (const depth of [...levels.keys()].sort((left, right) => left - right)) {
    const level = levels.get(depth) as string[]
    const parentFinal = (folder: string): string => finals.get(parentOf(folder)) ?? parentOf(folder)
    const wanted = new Map<string, string>()
    for (const folder of level) {
      const name = posix.basename(folder)
      const reason = directoryReason(folder, rules)
      let kebab = isExempt(folder) || exemptFolderName(name) ? name : kebabFolderName(name)
      // An exemption that holds back a rename the rule asks for is reported, never silent.
      if (reason !== undefined && kebab !== name) {
        exempt.push({ path: `${folder}/`, reason })
        kebab = name
      }
      wanted.set(folder, kebab)
      if (kebab === name) {
        const kept = posix.join(parentFinal(folder), name)
        finals.set(folder, kept)
        claims.set(kept, folder)
      }
    }
    for (const folder of level) {
      const name = posix.basename(folder)
      const kebab = wanted.get(folder) as string
      if (kebab === name) continue
      const kept = posix.join(parentFinal(folder), name)
      const to = posix.join(parentFinal(folder), kebab)
      const claimed = claims.get(to)
      if (skip.some((given) => folder === given || folder.startsWith(`${given}/`))) {
        skipped.push(`${folder}/`)
      } else if (claimed !== undefined) {
        refusals.push(
          wanted.get(claimed) === posix.basename(claimed)
            ? `${folder}/ cannot become ${to}/: the target exists`
            : `${folder}/ and ${claimed}/ would both become ${to}/`
        )
      } else if ((await entriesOf(join(root, parentOf(folder)))).has(kebab)) {
        // The directory's own listing decides, so a case-insensitive file system never reports a clash with itself.
        refusals.push(`${folder}/ cannot become ${to}/: the target exists`)
      } else {
        claims.set(to, folder)
        finals.set(folder, to)
        folderRenames.push({ from: folder, to, caseOnly: kebab.toLowerCase() === name.toLowerCase() })
        continue
      }
      finals.set(folder, kept)
      claims.set(kept, folder)
    }
  }
  // Deepest first, the order they are applied in; the path order breaks a tie.
  folderRenames.sort(
    (left, right) => right.from.split('/').length - left.from.split('/').length || left.from.localeCompare(right.from)
  )
  return { folderRenames, refusals, skipped, exempt }
}

/** Where a path stands once the file and folder renames land. */
export interface PathMapper {
  readonly finalDirectory: (directory: string) => string
  readonly finalPath: (path: string) => string
}

/** `fileRenames` maps a file's path to the path its name change alone gives it, in its own folder. */
export const pathMapper = (
  folders: readonly PlannedFolderRename[],
  fileRenames: ReadonlyMap<string, string>
): PathMapper => {
  const byFolder = new Map(folders.map((folder) => [folder.from, folder.to]))
  const finalDirectory = (directory: string): string => {
    const tail: string[] = []
    for (let folder = directory; folder !== ''; folder = parentOf(folder)) {
      const hit = byFolder.get(folder)
      if (hit !== undefined) return posix.join(hit, ...tail.reverse())
      tail.push(posix.basename(folder))
    }
    return directory
  }
  const finalPath = (path: string): string => {
    const name = posix.basename(fileRenames.get(path) ?? path)
    return posix.join(finalDirectory(parentOf(path)), name)
  }
  return { finalDirectory, finalPath }
}

const encodeSegments = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

/** Whether two paths name the same thing but for the case, spacing and punctuation kebab-case folds away. */
const sameWords = (left: string, right: string): boolean => {
  const fold = (path: string): string => path.toLowerCase().replace(/[^a-z0-9/]+/g, '')
  return fold(left) === fold(right)
}

/**
 * The path text of a link to `resolved` once it is `to`, read from `source`, which is `sourceAfter` once it moves. A
 * link whose folders and source stay put keeps its folders as written and takes only the new name; any other is written
 * anew from the source's new folder, keeping a leading `./` and its percent-encoding. A link that names the path from
 * the root is written from the root.
 */
export const retargetPath = (link: {
  readonly written: string
  readonly resolved: string
  readonly to: string
  readonly source: string
  readonly sourceAfter: string
  /** The path is read from the repository root, not from beside the source. */
  readonly fromRoot?: boolean
}): string => {
  const { written, resolved, to, source, sourceAfter } = link
  const encode = (path: string): string => (written.includes('%') ? encodeSegments(path) : path)
  if (link.fromRoot === true) return encode(to)
  if (posix.dirname(to) === posix.dirname(resolved) && posix.dirname(sourceAfter) === posix.dirname(source))
    return withName(written, posix.basename(to))
  const relative = posix.relative(posix.dirname(sourceAfter), to)
  const next = written.startsWith('./') && !relative.startsWith('../') ? `./${relative}` : relative
  return posix.normalize(decoded(next)) === posix.normalize(decoded(written)) ? written : encode(next)
}

/** Whether a path link names `resolved` from beside `source`, as opposed to from the root. */
export const besideSource = (written: string, source: string, resolved: string): boolean =>
  sameWords(posix.normalize(posix.join(posix.dirname(source), decoded(written))), resolved)

/** A `main` blob link with its path replaced by `to`, or with only its name replaced where the folders stay. */
export const retargetBlob = (written: string, resolved: string, to: string): string => {
  if (posix.dirname(to) === posix.dirname(resolved)) return withName(written, posix.basename(to))
  const at = (/^(https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[^/]+\/)/.exec(written) as RegExpExecArray)[1]
  return `${at}${written.includes('%') ? encodeSegments(to) : to}`
}
