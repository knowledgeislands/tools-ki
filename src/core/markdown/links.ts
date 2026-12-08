import { posix } from 'node:path'
import { lookupPath } from '../filesystem/names.ts'
import { indexVault, resolveTarget, type Vault } from './vault.ts'

/**
 * One target resolution for every link form a rename breaks (ki.apex change 70, step 3): the old title, the old path
 * and the lowercase kebab-case name are one target while exactly one such file exists. The link check and each command
 * that follows a link resolve through here.
 */
export type LinkRequest =
  /** A relative Markdown link, followed from beside its source. */
  | { readonly form: 'relative'; readonly source: string; readonly target: string }
  /** A `[[wiki-link]]` target, in Obsidian's order. */
  | { readonly form: 'wiki'; readonly source: string; readonly target: string }
  /** A `ki-inputs` or `ki-outputs` path, followed from beside its document, else from the root. */
  | { readonly form: 'input' | 'output'; readonly source: string; readonly target: string }
  /** A GitHub blob URL; `repository` is the canonical `https://github.com/owner/name` the root is a checkout of. */
  | { readonly form: 'blob'; readonly repository: string; readonly target: string }

/** A link whose file was renamed to its kebab-case name: the message, and the corrected link target. */
export interface LinkWarning {
  readonly message: string
  readonly fix: string
}

export type LinkResult =
  /** The file, relative to the root; a warning where the link names a form that no longer exists. */
  | { readonly kind: 'resolved'; readonly path: string; readonly warning?: LinkWarning }
  /** Both the old and the kebab-case file exist, so the link names neither alone. */
  | { readonly kind: 'ambiguous'; readonly candidates: readonly string[] }
  /** No file under any form. */
  | { readonly kind: 'missing' }
  /** Pinned to a commit, so valid whatever the tree holds now. */
  | { readonly kind: 'pinned' }
  /** Outside what `ki` can read: another repository, another scheme, another ref, or outside the root. */
  | { readonly kind: 'foreign' }

type PathRequest = Extract<LinkRequest, { form: 'relative' | 'input' | 'output' }>

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const BLOB = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([^/]+)\/([^#?]+)(.*)$/
const COMMIT = /^[0-9a-f]{7,40}$/i

const decode = (text: string): string | undefined => {
  try {
    return decodeURIComponent(text)
  } catch {
    return undefined
  }
}

/** The link text with its file name swapped for the one found, kept percent-encoded where the link was. */
const corrected = (written: string, found: string): string => {
  const slash = written.lastIndexOf('/')
  const name = posix.basename(found)
  return `${written.slice(0, slash + 1)}${written.includes('%') ? encodeURIComponent(name) : name}`
}

/** Whether the file found is a different name from the one written, as the kebab-case form of an old one is. */
const renamed = (written: string, found: string): boolean => {
  const base = decode(posix.basename(written)) ?? posix.basename(written)
  const name = posix.basename(found)
  return name !== base && name !== `${base}.md`
}

const warningFor = (written: string, found: string, fix: string): LinkResult => ({
  kind: 'resolved',
  path: found,
  ...(renamed(written, found)
    ? { warning: { message: `${written} names a file now called ${posix.basename(found)}; use ${fix}`, fix } }
    : {})
})

/** The paths a path link may name, in the order tried. */
const places = (request: PathRequest, path: string): readonly string[] => {
  const beside = posix.normalize(posix.join(posix.dirname(request.source), path))
  return request.form === 'relative' ? [beside] : [...new Set([beside, posix.normalize(path)])]
}

const insideRoot = (path: string): boolean => path !== '..' && !path.startsWith('../') && !posix.isAbsolute(path)

const followPath = async (root: string, request: PathRequest, written: string, path: string): Promise<LinkResult> => {
  for (const place of places(request, path).filter(insideRoot)) {
    const lookup = await lookupPath(root, place)
    if (lookup.kind === 'ambiguous') return { kind: 'ambiguous', candidates: lookup.candidates }
    if (lookup.kind === 'found') return warningFor(written, lookup.path, corrected(written, lookup.path))
  }
  return { kind: 'missing' }
}

const followBlob = async (root: string, request: Extract<LinkRequest, { form: 'blob' }>): Promise<LinkResult> => {
  const match = BLOB.exec(request.target)
  if (match === null || `https://github.com/${match[1]}`.toLowerCase() !== request.repository.toLowerCase())
    return { kind: 'foreign' }
  const [, , ref, written, rest] = match as unknown as [string, string, string, string, string]
  if (COMMIT.test(ref)) return { kind: 'pinned' }
  if (ref !== 'main' && ref !== 'HEAD') return { kind: 'foreign' }
  const path = decode(written)
  if (path === undefined || !insideRoot(posix.normalize(path))) return { kind: 'missing' }
  const lookup = await lookupPath(root, path)
  if (lookup.kind === 'ambiguous') return { kind: 'ambiguous', candidates: lookup.candidates }
  if (lookup.kind === 'absent') return { kind: 'missing' }
  if (!renamed(written, lookup.path)) return { kind: 'resolved', path: lookup.path }
  const fix = `${corrected(request.target.slice(0, request.target.length - rest.length), lookup.path)}${rest}`
  const message = `${request.target} names a file now called ${posix.basename(lookup.path)}; use ${fix}`
  return { kind: 'resolved', path: lookup.path, warning: { message, fix } }
}

const followWiki = (vault: Vault, request: Extract<LinkRequest, { form: 'wiki' }>): LinkResult => {
  const resolution = resolveTarget(vault, request.source, request.target)
  if (resolution.kind === 'unresolved') return { kind: 'missing' }
  if (resolution.kind === 'ambiguous') return { kind: 'ambiguous', candidates: resolution.candidates }
  const written = request.target
  if (!renamed(written, resolution.path)) return { kind: 'resolved', path: resolution.path }
  const name = posix.basename(resolution.path)
  const file = /\.md$/i.test(written) ? name : name.replace(/\.md$/i, '')
  const fix = `[[${written.slice(0, written.lastIndexOf('/') + 1)}${file}]]`
  return {
    kind: 'resolved',
    path: resolution.path,
    warning: { message: `[[${written}]] names a note now called ${name}; use ${fix}`, fix }
  }
}

/**
 * Resolves one link under a root to its file. A wiki-link needs the root's vault index; one is built unless the caller
 * passes the index it holds.
 */
export const resolveLink = async (root: string, request: LinkRequest, vault?: Vault): Promise<LinkResult> => {
  if (request.form === 'blob') return followBlob(root, request)
  if (request.form === 'wiki') return followWiki(vault ?? (await indexVault(root)), request)
  const target = request.target.replace(/[#?].*$/, '')
  if (target === '' || SCHEME.test(target) || target.startsWith('/')) return { kind: 'foreign' }
  const path = decode(target)
  if (path === undefined) return { kind: 'missing' }
  return followPath(root, request, target, path)
}
