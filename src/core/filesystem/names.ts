import { readdir } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { KiError } from '../errors.ts'

/**
 * File names under ki.apex change 70: a name is lowercase kebab-case, and tooling reads the old name too while names
 * move. Names are compared byte for byte, never as macOS's case-insensitive file system would.
 */

/** Names a tool or standard fixes, which the rule never touches (repository standard 4.1.4). */
const EXEMPT_NAMES: ReadonlySet<string> = new Set([
  'README.md',
  'AGENTS.md',
  'CLAUDE.md',
  'SKILL.md',
  'CHANGELOG.md',
  'ROADMAP.md',
  'MEMORY.md',
  'LICENSE',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'CODEOWNERS',
  'Dockerfile',
  'Makefile'
])

/** A record identifier leads its file name and keeps its capitals (RECORD-IDS a): `KI-TOOL-KI-CLI-215-title.md`. */
const RECORD_NAME = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d{3,}(?:-|\.)/

/** An ISO 8601 basic timestamp keeps its form, as `20261204T101500Z`. */
const TIMESTAMP_NAME = /^\d{8}T\d{6}Z/

/** Lowercase letters and digits joined by single hyphens; empty where the text holds none. */
export const slugTitle = (title: string): string =>
  title
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** Whether the rule leaves a file name as it stands: a fixed name, a dot or underscore lead, a record or a timestamp. */
export const exemptName = (name: string): boolean =>
  EXEMPT_NAMES.has(name) ||
  name.startsWith('.') ||
  name.startsWith('_') ||
  RECORD_NAME.test(name) ||
  TIMESTAMP_NAME.test(name)

/**
 * A file name in lowercase kebab-case: its stem slugged, its extensions, from the first dot, kept as written but
 * lowercased. An exempt name, or one whose stem holds no letter or digit, comes back unchanged.
 */
export const kebabName = (name: string): string => {
  if (exemptName(name)) return name
  const dot = name.indexOf('.')
  const stem = slugTitle(dot < 0 ? name : name.slice(0, dot))
  if (stem === '') return name
  return dot < 0 ? stem : `${stem}${name.slice(dot).toLowerCase()}`
}

/**
 * The file name a new file takes from a title, with its extensions: lowercase kebab-case. A title with no letter or
 * digit is refused, as no name can be made of it.
 */
export const fileNameFor = (title: string, extension = '.md'): string => {
  const stem = slugTitle(title)
  if (stem === '') throw new KiError(`cannot name a file from "${title}": it holds no letter or digit`, 1)
  return `${stem}${extension}`
}

const entriesOf = async (directory: string): Promise<ReadonlySet<string>> =>
  new Set(await readdir(directory).catch(() => [] as string[]))

/** What a directory holds under a name and its lowercase kebab-case form: one, both, or neither. */
export type NameLookup =
  | { readonly kind: 'found'; readonly name: string; readonly kebab: string }
  | { readonly kind: 'ambiguous'; readonly kebab: string; readonly name: string }
  | { readonly kind: 'absent' }

/**
 * Looks a name up in a directory without failing: the lowercase kebab-case form first, the name as held second. The
 * directory's own listing decides, so a case-insensitive file system never matches a name it does not spell.
 */
export const lookupName = async (directory: string, name: string): Promise<NameLookup> => {
  const entries = await entriesOf(directory)
  const kebab = kebabName(name)
  const present = [...new Set([kebab, name])].filter((candidate) => entries.has(candidate))
  if (present.length > 1) return { kind: 'ambiguous', kebab, name }
  const [found] = present
  return found === undefined ? { kind: 'absent' } : { kind: 'found', name: found, kebab }
}

const oldFormWarning = (path: string, kebab: string): string =>
  `${path} is the old form of ${kebab}; rename it to lowercase kebab-case`

/**
 * Finds a file in a directory by a name it holds: the lowercase kebab-case form first, the name as held second. The
 * old form alone is warned on once; both forms present is an error naming both. Returns the name on disk, or
 * undefined.
 */
export const resolveByName = async (
  directory: string,
  name: string,
  warn?: (message: string) => void
): Promise<string | undefined> => {
  const lookup = await lookupName(directory, name)
  if (lookup.kind === 'ambiguous')
    throw new KiError(`${join(directory, lookup.kebab)} and ${join(directory, lookup.name)} both exist`, 1)
  if (lookup.kind === 'absent') return undefined
  if (lookup.name !== lookup.kebab) warn?.(oldFormWarning(join(directory, lookup.name), lookup.kebab))
  return lookup.name
}

/** What a root holds at a relative path, its file named by both forms: the path on disk, or the two that clash. */
export type PathLookup =
  | { readonly kind: 'found'; readonly path: string; readonly kebabPath: string }
  | { readonly kind: 'ambiguous'; readonly candidates: readonly [string, string] }
  | { readonly kind: 'absent' }

/**
 * Looks a relative path up under a root without failing, every folder and the file compared byte for byte, the file
 * by both its names as {@link lookupName} does. `kebabPath` is the found path with its file in kebab-case form.
 */
export const lookupPath = async (root: string, path: string): Promise<PathLookup> => {
  const parts = posix.normalize(path).split('/')
  let folder = ''
  for (const part of parts.slice(0, -1)) {
    if (!(await entriesOf(join(root, folder))).has(part)) return { kind: 'absent' }
    folder = folder ? `${folder}/${part}` : part
  }
  const at = (file: string): string => (folder ? `${folder}/${file}` : file)
  const lookup = await lookupName(join(root, folder), parts.at(-1) as string)
  if (lookup.kind === 'absent') return lookup
  if (lookup.kind === 'ambiguous') return { kind: 'ambiguous', candidates: [at(lookup.kebab), at(lookup.name)] }
  return { kind: 'found', path: at(lookup.name), kebabPath: at(lookup.kebab) }
}

/**
 * Finds a file under a root by its relative path, every folder and the file compared byte for byte, the file by both
 * its names as {@link resolveByName} does. Returns the path as spelled on disk, relative to the root, or undefined.
 */
export const resolveRelative = async (
  root: string,
  path: string,
  warn?: (message: string) => void
): Promise<string | undefined> => {
  const lookup = await lookupPath(root, path)
  if (lookup.kind === 'ambiguous')
    throw new KiError(`${join(root, lookup.candidates[0])} and ${join(root, lookup.candidates[1])} both exist`, 1)
  if (lookup.kind === 'absent') return undefined
  if (lookup.path !== lookup.kebabPath)
    warn?.(oldFormWarning(join(root, lookup.path), posix.basename(lookup.kebabPath)))
  return lookup.path
}

/**
 * Whether a NUL-separated `git ls-files -z` listing holds the path itself or anything under it, compared byte for byte:
 * Git matches a pathspec case-insensitively on a case-insensitive file system, and a listing does not.
 */
export const listsPath = (listing: string, path: string): boolean => {
  const exact = path.replace(/\/+$/, '')
  return listing.split('\0').some((entry) => entry === exact || entry.startsWith(`${exact}/`))
}
