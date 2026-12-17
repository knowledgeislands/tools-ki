import { posix } from 'node:path'
import { type Region, type Scan, scanMarkdown } from '../markdown/scan.ts'

/**
 * Wikilink to Markdown link conversion for one note (`ki repo convert-links`): a port of Lupin's converter, run on
 * personal-principal, that turns `[[target|alias]]` into a note-relative `[alias](<path.md>)`. A link resolves in
 * LINK-1's order (beside the note, then the path from the root, then a unique trailing path) and, unless the caller
 * allows a unique match in another case, in the case it is written. Everything else is left byte for byte, counted.
 */

/** The ways a link is converted, each counted. */
export type ConvertedKind =
  | 'plain'
  | 'alias'
  | 'heading'
  | 'heading-dropped'
  | 'block-ref'
  | 'embed-image'
  | 'embed-note'
  | 'embed-other'

/** The reasons a link is left as written, each counted. */
export type LeftKind =
  | 'code'
  | 'placeholder'
  | 'same-note-block'
  | 'external'
  | 'empty'
  | 'ambiguous'
  | 'missing'
  | 'wrong-case'
  | 'unsafe-path'

export interface LinkEvent {
  readonly kind: ConvertedKind | LeftKind
  readonly converted: boolean
  /** The link as written. */
  readonly raw: string
  readonly line: number
  readonly start: number
  readonly end: number
  /** The Markdown link written in its place. */
  readonly after?: string
  /** The file the link names, by its path from the root. */
  readonly target?: string
  /** The heading anchor written, where one was. */
  readonly anchor?: string
  /** The link was converted though its case differs from the file's, as `--case-insensitive` allows. */
  readonly caseMatched?: boolean
}

export type Resolved = { readonly path: string; readonly wrongCase: boolean } | { readonly left: LeftKind }

export interface HeadingEntry {
  readonly title: string
  readonly slug: string
}

export interface NoteIndex {
  readonly files: ReadonlySet<string>
  /** Every folder holding a file, and each folder's ancestors, for a Markdown link to a folder. */
  readonly folders: ReadonlySet<string>
  readonly resolve: (note: string, raw: string, caseInsensitive: boolean) => Resolved
  readonly headings: (path: string) => Promise<readonly HeadingEntry[]>
  readonly h1: (path: string) => Promise<string | undefined>
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp', '.avif'])
const WIKI = /(!?)\[\[([^\]\n]+)\]\]/g
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/
/** A path a Markdown destination would misread: angle brackets, a pipe, a line break, a fragment or query start, or a percent escape. */
const UNSAFE_PATH = /[<>|\n#?]|%[0-9a-f]{2}/i
const SCHEME = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i

const key = (text: string): string => text.normalize('NFC').toLowerCase()

/** GitHub's slug of a heading: Unicode letters and digits kept, spaces hyphenated, emoji variation selectors dropped. */
export const githubSlug = (heading: string): string => {
  const text = heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replaceAll('*', '')
    .replaceAll('~~', '')
    .trim()
    .toLowerCase()
  let slug = ''
  for (const character of text) {
    if (character >= '\uFE00' && character <= '\uFE0F') continue
    if (character === ' ' || character === '-') slug += '-'
    else if (character === '_' || /[\p{L}\p{N}\p{Mn}\p{Mc}]/u.test(character)) slug += character
  }
  return slug
}

/** The headings of a note, each with its GitHub slug, duplicates numbered as GitHub numbers them. */
const scanHeadings = (text: string): { headings: HeadingEntry[]; h1: string | undefined } => {
  const scan = scanMarkdown(text)
  const headings: HeadingEntry[] = []
  const seen = new Map<string, number>()
  let h1: string | undefined
  let offset = 0
  for (const line of text.split('\n')) {
    const match = HEADING.exec(line.replace(/\r$/, ''))
    if (match !== null && scan.regionAt(offset) === undefined) {
      const title = match[2] as string
      const slug = githubSlug(title)
      const count = seen.get(slug) ?? 0
      seen.set(slug, count + 1)
      headings.push({ title, slug: count === 0 ? slug : `${slug}-${count}` })
      if (match[1] === '#' && h1 === undefined) h1 = title
    }
    offset += line.length + 1
  }
  return { headings, h1 }
}

interface Entry {
  readonly path: string
  /** The path without a `.md` suffix, as a wikilink names it. */
  readonly name: string
}

/** Builds the index of a vault's files: LINK-1's resolution and each note's headings, read as they are asked for. */
export const indexNotes = (files: readonly string[], read: (path: string) => Promise<string>): NoteIndex => {
  const entries: Entry[] = files.map((path) => ({ path, name: path.replace(/\.md$/i, '').normalize('NFC') }))
  const byName = new Map<string, Entry[]>()
  const byLeaf = new Map<string, Entry[]>()
  for (const entry of entries) {
    const folded = key(entry.name)
    byName.set(folded, [...(byName.get(folded) ?? []), entry])
    const leaf = folded.slice(folded.lastIndexOf('/') + 1)
    byLeaf.set(leaf, [...(byLeaf.get(leaf) ?? []), entry])
  }
  const folders = new Set<string>(['.'])
  for (const path of files)
    for (let folder = posix.dirname(path); folder !== '.' && !folders.has(folder); folder = posix.dirname(folder))
      folders.add(folder)
  const cache = new Map<string, Promise<ReturnType<typeof scanHeadings>>>()
  const scanned = (path: string): Promise<ReturnType<typeof scanHeadings>> => {
    const known = cache.get(path)
    if (known !== undefined) return known
    const fresh = read(path).then(scanHeadings)
    cache.set(path, fresh)
    return fresh
  }
  const resolve = (note: string, raw: string, caseInsensitive: boolean): Resolved => {
    const target = raw.replaceAll('%20', ' ')
    if (SCHEME.test(target)) return { left: 'external' }
    const name = target.replace(/^\/+/, '').replace(/\.md$/i, '').normalize('NFC')
    if (name === '') return { left: 'empty' }
    const folder = posix.dirname(note)
    const beside = folder === '.' ? name : `${folder}/${name}`
    let candidates = byName.get(key(beside)) ?? []
    let expected = beside
    if (candidates.length === 0) {
      candidates = byName.get(key(name)) ?? []
      expected = name
    }
    if (candidates.length === 0) {
      const wanted = key(name)
      candidates = (byLeaf.get(wanted.slice(wanted.lastIndexOf('/') + 1)) ?? []).filter((entry) =>
        key(entry.name).endsWith(`/${wanted}`)
      )
      const first = candidates[0]
      if (first !== undefined) expected = first.name.slice(0, first.name.length - name.length) + name
    }
    if (candidates.length > 1) return { left: 'ambiguous' }
    const [found] = candidates
    if (found === undefined) return { left: 'missing' }
    const extension = /\.md$/i.exec(target)
    const exact = found.name === expected && (extension === null || found.path.endsWith(extension[0]))
    if (exact) return { path: found.path, wrongCase: false }
    return caseInsensitive ? { path: found.path, wrongCase: true } : { left: 'wrong-case' }
  }
  return {
    files: new Set(files),
    folders,
    resolve,
    headings: async (path) => (await scanned(path)).headings,
    h1: async (path) => (await scanned(path)).h1
  }
}

/** A link's text escaped so GitHub shows it as written. */
export const escapeText = (text: string): string =>
  text.replace(/([[\]*`<>\\])/g, '\\$1').replace(/(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g, '\\_')

/** The region a span overlaps, if any: a wikilink that touches code, a comment or front matter is left. */
const touching = (scan: Scan, start: number, end: number): Region | undefined =>
  scan.regions.find((region) => region.start < end && start < region.end)

const loose = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

export interface ConvertOptions {
  /** Convert a link whose case differs from its one matching file's. */
  readonly caseInsensitive: boolean
}

interface Parts {
  readonly target: string
  readonly alias: string
  readonly heading: string | undefined
  readonly block: boolean
}

/** Splits a wikilink's inside into its target, alias, heading and whether it names a block. */
const parts = (inner: string): Parts => {
  const pipe = /\\?\|/.exec(inner)
  const targetPart = pipe === null ? inner : inner.slice(0, pipe.index)
  const alias = pipe === null ? '' : inner.slice(pipe.index + pipe[0].length).trim()
  let target = targetPart
  let fragment: string | undefined
  if (targetPart.includes('#')) {
    target = targetPart.slice(0, targetPart.indexOf('#'))
    fragment = targetPart.slice(targetPart.indexOf('#') + 1)
  } else if (targetPart.includes('^')) {
    target = targetPart.slice(0, targetPart.indexOf('^'))
    fragment = `^${targetPart.slice(targetPart.indexOf('^') + 1)}`
  }
  let block = false
  let heading: string | undefined
  if (fragment !== undefined) {
    if (fragment.includes('^')) {
      block = true
      fragment = (fragment.split('^')[0] as string).replace(/#+$/, '')
    }
    heading = fragment.trim() === '' ? undefined : (fragment.split('#').pop() as string).trim() || undefined
  }
  return { target: target.trim(), alias, heading, block }
}

/** Converts every wikilink of one note that can be, returning the new text and an event for each link met. */
export const convertNote = async (
  index: NoteIndex,
  note: string,
  text: string,
  options: ConvertOptions
): Promise<{ readonly output: string; readonly events: readonly LinkEvent[] }> => {
  const scan = scanMarkdown(text)
  const events: LinkEvent[] = []
  let output = ''
  let last = 0
  for (const match of text.matchAll(WIKI)) {
    const start = match.index
    const end = start + match[0].length
    const raw = match[0]
    const base = { raw, line: scan.lineAt(start), start, end }
    const left = (kind: LeftKind): void => {
      events.push({ ...base, kind, converted: false })
    }
    const region = touching(scan, start, end)
    if (region?.kind === 'template' || raw.includes('{{') || raw.includes('}}')) {
      left('placeholder')
      continue
    }
    if (region !== undefined) {
      left('code')
      continue
    }
    const bang = match[1] === '!'
    const { target, alias, heading, block } = parts(match[2] as string)
    let path = note
    let wrongCase = false
    if (target === '') {
      if (heading === undefined) {
        left('same-note-block')
        continue
      }
    } else {
      const resolved = index.resolve(note, target, options.caseInsensitive)
      if ('left' in resolved) {
        left(resolved.left)
        continue
      }
      path = resolved.path
      wrongCase = resolved.wrongCase
    }
    let anchor: string | undefined
    if (heading !== undefined) {
      const wanted = githubSlug(heading)
      const headings = path.toLowerCase().endsWith('.md') ? await index.headings(path) : []
      anchor = (
        headings.find((entry) => entry.slug === wanted) ??
        headings.find((entry) => loose(entry.title) === loose(heading))
      )?.slug
    }
    const extension = posix.extname(path).toLowerCase()
    const isNote = path.toLowerCase().endsWith('.md')
    const numeric = /^\d+(x\d+)?$/.test(alias)
    const relative = posix.relative(posix.dirname(note), path)
    if (UNSAFE_PATH.test(relative)) {
      left('unsafe-path')
      continue
    }
    let after: string
    let kind: ConvertedKind
    if (bang && IMAGE_EXTENSIONS.has(extension)) {
      after = `![${escapeText(alias !== '' && !numeric ? alias : 'image')}](<${relative}>)`
      kind = 'embed-image'
    } else {
      let label: string
      if (alias !== '' && !(bang && numeric)) label = alias
      else if (isNote) {
        const first = await index.h1(path)
        const title = first !== undefined && !/[[\]`<>|]|\{\{/.test(first) ? first : undefined
        const name = title ?? target
        label = heading === undefined ? name : target === '' ? heading : `${name} > ${heading}`
      } else label = target
      const shown = escapeText(label.replaceAll('|', '/'))
      after =
        path === note && anchor !== undefined
          ? `[${shown}](#${anchor})`
          : `[${shown}](<${relative}${anchor === undefined ? '' : `#${anchor}`}>)`
      if (bang) kind = isNote ? 'embed-note' : 'embed-other'
      else if (block) kind = 'block-ref'
      else if (heading !== undefined && anchor === undefined) kind = 'heading-dropped'
      else if (alias !== '') kind = 'alias'
      else kind = heading === undefined ? 'plain' : 'heading'
    }
    output += text.slice(last, start) + after
    last = end
    events.push({
      ...base,
      kind,
      converted: true,
      after,
      target: path,
      ...(anchor === undefined ? {} : { anchor }),
      ...(wrongCase ? { caseMatched: true } : {})
    })
  }
  return { output: output + text.slice(last), events }
}

const MARKDOWN_LINK =
  /!?\[(?:\\.|[^\]\\\n])*\]\(\s*(?:<([^>\n]*)>|([^\s)]+(?:\([^\s()]*\)[^\s)]*)*))(?:\s+["'][^\n]*?["']\s*)?\)/g

/**
 * What every link in a note resolves to, in the order they stand: a wikilink as the converter reads it, a Markdown link
 * by the file it names from beside the note. An unresolved link is keyed by its own text, so it must survive unchanged.
 */
export const occurrences = (
  index: NoteIndex,
  note: string,
  text: string,
  options: ConvertOptions
): readonly string[] => {
  const scan = scanMarkdown(text)
  const found: { start: number; key: string }[] = []
  for (const match of text.matchAll(WIKI)) {
    const start = match.index
    if (touching(scan, start, start + match[0].length) !== undefined) continue
    const target = (((match[2] as string).split(/\\?\|/)[0] as string).split(/[#^]/)[0] as string).trim()
    const resolved =
      target === '' ? { path: note, wrongCase: false } : index.resolve(note, target, options.caseInsensitive)
    found.push({ start, key: 'path' in resolved ? `file:${resolved.path}` : `unresolved:${match[0]}` })
  }
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    const start = match.index
    if (touching(scan, start, start + match[0].length) !== undefined) continue
    const written = (match[1] ?? match[2]) as string
    if (SCHEME.test(written)) continue
    const path = (written.split(/[?#]/)[0] as string).replaceAll('%20', ' ')
    const joined = path === '' ? note : posix.normalize(posix.join(posix.dirname(note), path)).replace(/\/+$/, '')
    const exists = index.files.has(joined) || index.folders.has(joined)
    found.push({ start, key: exists ? `file:${joined}` : `unresolved:${match[0]}` })
  }
  return found.sort((left, right) => left.start - right.start).map((entry) => entry.key)
}

/** Where a note's links differ before and after conversion: each must resolve to the same file, each unresolved one stay. */
export const resolutionMismatches = (
  index: NoteIndex,
  note: string,
  before: string,
  after: string,
  options: ConvertOptions
): string[] => {
  const was = occurrences(index, note, before, options)
  const now = occurrences(index, note, after, options)
  if (was.length !== now.length) return [`${note}: ${was.length} links before, ${now.length} after`]
  return was.flatMap((link, position) =>
    link === now[position] ? [] : [`${note}: link ${position + 1} was ${link}, now ${now[position]}`]
  )
}

/** Where a converted link's anchor names no heading of the file it points to. */
export const anchorMismatches = async (
  index: NoteIndex,
  note: string,
  events: readonly LinkEvent[]
): Promise<string[]> => {
  const bad: string[] = []
  for (const event of events) {
    if (event.anchor === undefined) continue
    const headings = await index.headings(event.target as string)
    if (!headings.some((heading) => heading.slug === event.anchor)) bad.push(`${note}: ${event.after} names no heading`)
  }
  return bad
}
