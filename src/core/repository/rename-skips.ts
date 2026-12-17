import { readFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { parse } from 'smol-toml'
import { isRecord } from '../configuration/declaration.ts'

/**
 * The paths `ki repo rename-files` never renames: those whose names `ki-repo`'s FOLDER-2 does not read (repository
 * standard 4.1.4), so the command never plans a rename the rule does not ask for, and received material, whose names
 * are the record of what arrived. The file names a tool or a standard fixes are `exemptName`'s; these are the folders.
 */

/** What the repository declares and holds that decides which folders are skipped. */
export interface SkipRules {
  /**
   * The repository is a chezmoi source tree: `[skills.ki-repo].primary_shape` is `ki-repo-dotfiles-chezmoi`, or its
   * root holds a `.chezmoi*` file such as `.chezmoiroot` or `.chezmoiignore`, or a `dot_` entry such as `dot_zshrc`.
   */
  readonly chezmoi: boolean
  /** The roots of the code source trees: `apps/`, `packages/`, `src/` and each workspace the root `package.json` declares. */
  readonly codeTrees: readonly string[]
  /** Every folder holding a tracked `_graph.md`, the repository root as `''`. */
  readonly graphs: readonly string[]
  /** Every folder holding a chat export's `_chat.txt`, whose attachments it names as they arrived. */
  readonly chatExports: readonly string[]
}

/** Code source trees, whose names are a code convention. */
const CODE_TREE_ROOTS = ['apps', 'packages', 'src']
/** Record folders, whose file names are the records' identifiers. */
const RECORD_FOLDERS = ['docs/roadmap/items', 'docs/decisions', 'admin/governance/decisions', 'docs/housekeeping']
/** A Homebrew tap's root folders, whose names Homebrew reads. */
const OUTSIDE_TOOL_FOLDERS = new Set(['Formula', 'Casks'])
/** The folders a root `_graph.md` leaves plain: the working areas and `docs/`. */
const ROOT_GRAPH_PLAIN = new Set(['+', '-', 'docs'])
/** Folders of received material, by name in any case, whose files keep the names they arrived under. */
const RECEIVED_FOLDERS = new Set(['received', 'inbound', 'attachments', 'media'])
/** The source-state attributes chezmoi reads from a name's prefix; a name carrying one is chezmoi's, not ours. */
const CHEZMOI_PREFIX =
  /^(?:dot|private|executable|readonly|empty|encrypted|exact|literal|create|modify|remove|run|symlink|external)_/
/** A root entry chezmoi renders into a dot file, as `dot_zshrc` or `private_dot_ssh`, marks a chezmoi source tree. */
const CHEZMOI_DOT_ENTRY = /^(?:(?:private|readonly|exact|empty|encrypted|executable|external)_)*dot_/

/**
 * The roots of the workspaces a root `package.json` declares, as `tools/*` gives `tools`: a glob segment ends the
 * root, and a manifest that cannot be read declares none.
 */
const workspaceRoots = async (root: string): Promise<readonly string[]> => {
  let manifest: unknown
  try {
    manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  } catch {
    return []
  }
  const declared = isRecord(manifest) ? manifest['workspaces'] : undefined
  const patterns = Array.isArray(declared)
    ? declared
    : isRecord(declared) && Array.isArray(declared['packages'])
      ? declared['packages']
      : []
  return patterns
    .filter((pattern): pattern is string => typeof pattern === 'string')
    .map((pattern) => {
      const segments = pattern.replace(/^\.\//, '').split('/')
      const glob = segments.findIndex((segment) => /[*?[{!]/.test(segment))
      return (glob === -1 ? segments : segments.slice(0, glob)).join('/').replace(/\/+$/, '')
    })
    .filter((root) => root.length > 0 && root !== '.')
}

/** The repository's `.ki.toml`, parsed; an absent or unreadable one declares nothing. */
export const readDeclaration = async (root: string): Promise<Record<string, unknown>> => {
  try {
    return parse(await readFile(join(root, '.ki.toml'), 'utf8'))
  } catch {
    return {}
  }
}

/** The table `[skills.<name>]` of a parsed declaration, or an empty one. */
export const skillTable = (declaration: Record<string, unknown>, name: string): Record<string, unknown> => {
  const skills = declaration['skills']
  const table = isRecord(skills) ? skills[name] : undefined
  return isRecord(table) ? table : {}
}

const foldersHolding = (tracked: readonly string[], name: string): string[] =>
  tracked.filter((path) => posix.basename(path) === name).map((path) => posix.dirname(path).replace(/^\.$/, ''))

/** Whether the repository's root marks it as a chezmoi source tree. */
const chezmoiRoot = (declaration: Record<string, unknown>, tracked: readonly string[]): boolean =>
  skillTable(declaration, 'ki-repo')['primary_shape'] === 'ki-repo-dotfiles-chezmoi' ||
  tracked.some((path) => {
    const top = path.split('/')[0] as string
    return top.startsWith('.chezmoi') || CHEZMOI_DOT_ENTRY.test(top)
  })

/** Reads the skip rules for one repository from its declaration, its manifest and its tracked files. */
export const skipRules = async (
  root: string,
  declaration: Record<string, unknown>,
  tracked: readonly string[]
): Promise<SkipRules> => ({
  chezmoi: chezmoiRoot(declaration, tracked),
  codeTrees: [...CODE_TREE_ROOTS, ...(await workspaceRoots(root))],
  graphs: foldersHolding(tracked, '_graph.md'),
  chatExports: foldersHolding(tracked, '_chat.txt')
})

const insideTree = (path: string, root: string): boolean => root === '' || path === root || path.startsWith(`${root}/`)

const insideGraph = (path: string, root: string): boolean =>
  root === '' ? !ROOT_GRAPH_PLAIN.has(path.split('/')[0] as string) : insideTree(path, root)

/**
 * Whether a tracked file is received material, kept byte for byte under the name it arrived or leaves under: anything
 * in a working area `+/` or `-/` at any depth, bar the digests in `-/_digests/` (in any case), which FOLDER-2 reads, in a folder of received material (`received/`, `inbound/`,
 * `attachments/` or `media/`, in any case), or in a folder holding a chat export's `_chat.txt`.
 */
export const receivedMaterial = (path: string, rules: SkipRules): boolean => {
  const folders = path.split('/').slice(0, -1)
  const working = folders.some(
    (part, index) => part === '+' || (part === '-' && folders[index + 1]?.toLowerCase() !== '_digests')
  )
  if (working || folders.some((part) => RECEIVED_FOLDERS.has(part.toLowerCase()))) return true
  return rules.chatExports.some((root) => insideTree(path, root))
}

/**
 * Whether a tracked file's name is out of the rename: received material; a name chezmoi reads, in a chezmoi source
 * tree or carrying a chezmoi prefix or `.tmpl`; or a file FOLDER-2 does not read for the folder it is in, a hidden
 * folder or `node_modules`, a code source tree, a graph folder, a record folder, or a Homebrew tap's root `Formula/`
 * or `Casks/`.
 */
/** Whether a tracked file is a digest in `-/_digests/`, the folder named in any case. */
export const inDigests = (path: string): boolean => {
  const folders = path.split('/').slice(0, -1)
  return folders.some((part, index) => part === '-' && folders[index + 1]?.toLowerCase() === '_digests')
}

/**
 * Whether a Markdown file's links are left as they arrived: in a delivery folder `-/` (bar its digests), a folder of
 * received material, a chat export's folder or `+/watch/`. The rest of the intake folder `+/` is read, so a link there
 * to a renamed file is rewritten though the file's own name never is.
 */
export const linksLeftAlone = (path: string, rules: SkipRules): boolean => {
  if (!receivedMaterial(path, rules)) return false
  const folders = path.split('/').slice(0, -1)
  return (
    folders.some(
      (part, index) =>
        (part === '-' && folders[index + 1]?.toLowerCase() !== '_digests') ||
        (part === '+' && folders[index + 1] === 'watch') ||
        RECEIVED_FOLDERS.has(part.toLowerCase())
    ) || rules.chatExports.some((root) => insideTree(path, root))
  )
}

export const skippedFolder = (path: string, rules: SkipRules): boolean => {
  if (rules.chezmoi || receivedMaterial(path, rules)) return true
  const segments = path.split('/')
  if (segments.some((part) => CHEZMOI_PREFIX.test(part)) || path.endsWith('.tmpl')) return true
  const folders = segments.slice(0, -1)
  const [top] = folders
  if (top === undefined) return rules.graphs.includes('')
  if (folders.some((part) => part.startsWith('.') || part === 'node_modules')) return true
  if (rules.codeTrees.some((root) => insideTree(path, root))) return true
  if (rules.graphs.some((root) => insideGraph(path, root))) return true
  if (OUTSIDE_TOOL_FOLDERS.has(top)) return true
  return RECORD_FOLDERS.some((root) => insideTree(path, root))
}

/**
 * Whether a folder's name is out of the rename: the exemptions a file under it would have, bar the graph folders. A
 * graph folder's files keep their names, which a node's note carries, but its folders are named by this command like
 * any other (FOLDERS-KEBAB a), so `pillars/Photography/` moves. A hidden folder, `node_modules`, a working area or
 * folder of received material or anything inside one, a chat export's folder (`receivedMaterial` reads it), a chezmoi source tree or a chezmoi-named
 * folder, a code source tree, a Homebrew tap's `Formula/` and `Casks/` and a record folder are left as they stand.
 */
export const skippedDirectory = (directory: string, rules: SkipRules): boolean => {
  if (rules.chezmoi || receivedMaterial(`${directory}/x`, rules)) return true
  const segments = directory.split('/')
  if (segments.some((part) => CHEZMOI_PREFIX.test(part) || part.startsWith('.') || part === 'node_modules')) return true
  if (rules.codeTrees.some((root) => insideTree(directory, root))) return true
  if (OUTSIDE_TOOL_FOLDERS.has(segments[0] as string)) return true
  return RECORD_FOLDERS.some((root) => insideTree(directory, root))
}
