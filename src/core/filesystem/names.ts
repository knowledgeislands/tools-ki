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
  'BOTS.md',
  'SOUL.md',
  'STORE.md',
  'VOICE.md',
  'LICENSE',
  'LICENSE.md',
  'NOTICE',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'CODEOWNERS',
  'Dockerfile',
  'Makefile',
  'Brewfile',
  'Gemfile',
  'Podfile',
  'Procfile'
])

/**
 * A record identifier leads its file name and keeps its capitals (RECORD-IDS a): `KI-TOOL-KI-CLI-215-title.md`,
 * `5GE-PRINCIPAL-012.md`. Its segments are capitals and digits, the first holding a capital, the last starting with a
 * digit, wherever the file sits.
 */
const RECORD_NAME = /^(?=\d*[A-Z])[A-Z0-9]+(?:-[A-Z0-9]+)*-\d[A-Z0-9]*(?:-|\.|$)/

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

/** An ISO 8601 basic timestamp anywhere in a name, which FOLDER-2 reads as it stands. */
const BASIC_TIMESTAMP = /\d{8}T\d{4,6}Z/g
/** Lowercase kebab-case with any extensions, as FOLDER-2 reads it: `change-format.change.md`. */
const KEBAB_FILE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*\+*)*$/

/**
 * Whether `ki-repo`'s FOLDER-2 reads a file name as lowercase kebab-case, a leading underscore and ISO 8601 basic
 * timestamps aside; a name it does not is one it warns on, unless its path is one the rule does not read.
 */
export const isKebabFileName = (name: string): boolean =>
  KEBAB_FILE_NAME.test(name.replace(/^_/, '').replace(BASIC_TIMESTAMP, 'x'))

/** A digest's name as written before the rule: `2026-08-19T224536Z FY Workbooks Review Pack.md`. */
const DIGEST_NAME = /^(\d{4})-(\d{2})-(\d{2})T(\d{6})Z (.+)\.md$/

/**
 * The name a digest in `-/_digests/` takes: its timestamp in ISO 8601 basic form, `T` and `Z` in capitals, then its
 * title slugged, as `20260819T224536Z-fy-workbooks-review-pack.md`; undefined for a name of another form.
 */
export const digestName = (name: string): string | undefined => {
  const match = DIGEST_NAME.exec(name)
  if (match === null) return undefined
  const [, year, month, day, time, title] = match as unknown as [string, string, string, string, string, string]
  const slug = slugTitle(title)
  return `${year}${month}${day}T${time}Z${slug === '' ? '' : `-${slug}`}.md`
}

/**
 * Camel-case brand names that stay one word when a name is slugged: `GitHub` becomes `github`, not `git-hub`. Matched
 * in exactly this case, as a whole word or its plural, and a name about one, as `GitHubActions`, still splits after it.
 * Add a brand here to teach the rule another.
 */
export const CAMEL_CASE_BRANDS: readonly string[] = [
  'GitHub',
  'GitLab',
  'ChatGPT',
  'OpenAI',
  'DeepSeek',
  'DeepMind',
  'LinkedIn',
  'YouTube',
  'WhatsApp',
  'FaceTime',
  'PayPal',
  'WordPress',
  'OneDrive',
  'PowerPoint',
  'TypeScript',
  'JavaScript',
  'PostgreSQL',
  'MongoDB',
  'DevOps',
  'iPhone',
  'iPad',
  'iPadOS',
  'iOS',
  'macOS',
  'watchOS',
  'tvOS',
  'MacBook',
  'AirPods',
  'AirDrop'
]

const brandAlternatives = (brands: readonly string[]): string =>
  [...brands].sort((left, right) => right.length - left.length).join('|')

/** A brand led by a capital may follow a word, as `MyGitHub`; one led by a lowercase letter, as `iPhone`, stands alone. */
const BRAND_PATTERN = new RegExp(
  `(?:(?<![A-Za-z])(${brandAlternatives(CAMEL_CASE_BRANDS.filter((brand) => /^[a-z]/.test(brand)))})|(${brandAlternatives(CAMEL_CASE_BRANDS.filter((brand) => /^[A-Z]/.test(brand)))}))s?(?![a-z])`,
  'g'
)

/**
 * Puts a space at each camel-case word boundary, so `GraphRepresentations` and `HTMLParser` slug as two words; a brand
 * in {@link CAMEL_CASE_BRANDS} is one word, lowercased and set apart from its neighbours. A number and the capitals
 * straight after it stay one word, as `6G`, `3D`, `4K` and `10GB`; only a capitalised word after digits, as the `Lists`
 * of `Top10Lists`, starts a new one.
 */
const splitWords = (text: string): string =>
  text
    .replace(BRAND_PATTERN, (brand) => ` ${brand.toLowerCase()} `)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/(\d)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')

/** An extension: letters, digits and single hyphens, holding a letter and optionally ending in plus signs, as `md`, `change`, `mp3` or `c++`; `7 and 18` is not. */
const EXTENSION = /^(?=[a-z0-9-]*[a-z])[a-z0-9]+(?:-[a-z0-9]+)*\+*$/i

/** The compound extensions kept whole, as `.change.md` and `.tar.gz`; any other dot before the last is a hyphen. */
const COMPOUND_EXTENSIONS: ReadonlySet<string> = new Set([
  'change.md',
  'excalidraw.md',
  'excalidraw.png',
  'excalidraw.svg',
  'drawio.png',
  'drawio.svg',
  'drawio.pdf',
  'dc.html',
  'tar.gz',
  'tar.bz2',
  'tar.xz',
  'tar.zst'
])

/**
 * A file name in lowercase kebab-case: its stem slugged, its extension lowercased. The extension is the last dot
 * segment where it reads as one, with the segment before it where the two make a known compound such as `.change.md`
 * or `.tar.gz`; every other dot is part of the stem and becomes a hyphen, so `Quote Acme.co.uk.md` becomes
 * `quote-acme-co-uk.md` and `v1.1` becomes `v1-1`. An exempt name, one FOLDER-2 already reads as kebab-case, or one
 * whose stem holds no letter or digit, comes back unchanged.
 */
export const kebabName = (name: string): string => {
  if (exemptName(name) || isKebabFileName(name)) return name
  const segments = name.split('.')
  let first = segments.length
  if (first > 1 && EXTENSION.test(segments[first - 1] as string)) first -= 1
  if (
    first > 1 &&
    first < segments.length &&
    COMPOUND_EXTENSIONS.has(
      segments
        .slice(first - 1)
        .join('.')
        .toLowerCase()
    )
  )
    first -= 1
  const stem = slugTitle(splitWords(segments.slice(0, first).join('.')))
  if (stem === '') return name
  const extensions = segments.slice(first)
  return extensions.length === 0 ? stem : `${stem}.${extensions.join('.').toLowerCase()}`
}

/** A folder name FOLDER-2's rule reads as kebab-case: letters and digits joined by single hyphens, a leading underscore and timestamps aside. */
const KEBAB_FOLDER_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Folder names a tool or a convention fixes, which the rule never touches: a Homebrew tap's and the Apple build tools'. */
const EXEMPT_FOLDER_NAMES: ReadonlySet<string> = new Set(['Formula', 'Casks', 'Pods', 'Carthage', 'DerivedData'])

/** A macOS package or bundle folder, whose name and contents an application reads as they are. */
const BUNDLE_FOLDER =
  /\.(?:xcodeproj|xcworkspace|xcassets|xcdatamodeld|lproj|app|framework|bundle|playground|photoslibrary)$/i

/** Whether the rule leaves a folder name as it stands: a fixed or conventional name, a bundle, or an exempt file name's form. */
export const exemptFolderName = (name: string): boolean =>
  EXEMPT_FOLDER_NAMES.has(name) || BUNDLE_FOLDER.test(name) || exemptName(name)

/**
 * A folder name in lowercase kebab-case: the whole name slugged, so `Engineering Practice` becomes
 * `engineering-practice` and `GraphRepresentations` becomes `graph-representations`; a dot becomes a hyphen, as it does
 * in a file's stem. An exempt name, one already kebab-case, or one holding no letter or digit comes back unchanged.
 */
export const kebabFolderName = (name: string): string => {
  if (exemptFolderName(name) || KEBAB_FOLDER_NAME.test(name.replace(BASIC_TIMESTAMP, 'x'))) return name
  const stem = slugTitle(splitWords(name))
  return stem === '' ? name : stem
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
