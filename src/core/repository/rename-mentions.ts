import { readFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import type { Scan } from '../markdown/scan.ts'
import type { PlannedRewrite } from './rename-scan.ts'
import { skillTable } from './rename-skips.ts'

/**
 * The places a renamed file is named other than by a link: the Enactment Process note a knowledge base declares as
 * `process_note` in `.ki.toml`, rewritten with the rename so `ki-repo-kb`'s CONFIG-6 still finds it, and the paths
 * Markdown names in code. A code span on one line naming the renamed path exactly, from the repository root or from
 * the file, is rewritten; any other mention in code, a bare name or one in a fenced block, is listed and never
 * rewritten, since a block is often an example or a record of output.
 */

export interface RenamedPath {
  readonly from: string
  readonly to: string
}

export interface CodeMention {
  readonly file: string
  readonly line: number
  /** The name found, as spelt in the file. */
  readonly name: string
  /** The planned renames that name could be, by their old paths. */
  readonly candidates: readonly string[]
  readonly text: string
}

const DECLARATION = '.ki.toml'
/**
 * The repository's own configuration files whose quoted paths are references, rewritten with a rename: the declaration,
 * and the diagram manifest (`docs/diagrams/diagrams.toml`), which names each diagram's source and committed forms.
 */
export const PATH_CONFIGURATIONS: readonly string[] = [DECLARATION, 'docs/diagrams/diagrams.toml']
const PROCESS_NOTE = /^([ \t]*process_note[ \t]*=[ \t]*)(?:"([^"\\\n]*)"|'([^'\n]*)')/
const HEADER = /^[ \t]*\[([^[\]]+)\][ \t]*(?:#.*)?$/

/**
 * The rewrite of `[skills.ki-repo-kb].process_note` where it names a renamed file, kept relative as written. A value
 * spelt with escapes, which the text cannot be matched against, is left to the listing of other files.
 */
export const processNoteRewrite = async (
  root: string,
  declaration: Record<string, unknown>,
  renames: readonly RenamedPath[]
): Promise<PlannedRewrite | undefined> => {
  const value = skillTable(declaration, 'ki-repo-kb')['process_note']
  if (typeof value !== 'string') return undefined
  const to = renames.find((rename) => rename.from === posix.normalize(value))?.to
  if (to === undefined) return undefined
  const text = await readFile(join(root, DECLARATION), 'utf8')
  let table = ''
  let offset = 0
  for (const [index, line] of text.split('\n').entries()) {
    const start = offset
    offset += line.length + 1
    const header = HEADER.exec(line)
    if (header !== null) {
      table = (header[1] as string).replace(/["'\s]/g, '')
      continue
    }
    const match = table === 'skills.ki-repo-kb' ? PROCESS_NOTE.exec(line) : null
    if (match === null || (match[2] ?? match[3]) !== value) continue
    const at = start + (match[1] as string).length + 1
    return {
      file: DECLARATION,
      line: index + 1,
      form: 'setting',
      from: value,
      to: value.startsWith('./') && !to.startsWith('../') ? `./${to}` : to,
      start: at,
      end: at + value.length
    }
  }
  return undefined
}

const escapePattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A character that may continue a path, so a match next to one is part of a longer path. */
const PATH_CHARACTER = /[A-Za-z0-9._/-]/

/**
 * The renamed path a mention names exactly, ending where the name ends: the repository path, or the path from the
 * file's folder, either optionally led by `./`, and not inside a longer path.
 */
const namedPath = (
  text: string,
  end: number,
  file: string,
  candidates: readonly RenamedPath[]
): { readonly rename: RenamedPath; readonly start: number } | undefined => {
  for (const rename of candidates) {
    for (const written of new Set([rename.from, posix.relative(posix.dirname(file), rename.from)])) {
      let start = end - written.length
      if (start < 0 || text.slice(start, end) !== written) continue
      if (text.startsWith('./', start - 2)) start -= 2
      if (start > 0 && PATH_CHARACTER.test(text[start - 1] as string)) continue
      return { rename, start }
    }
  }
  return undefined
}

/** A path in code written anew for the renamed file it names, from the root or from beside the file as it was written. */
const written = (from: string, rename: RenamedPath, fileAfter: string): string => {
  const dotted = from.startsWith('./')
  const path = dotted ? from.slice(2) : from
  const next = path === rename.from ? rename.to : posix.relative(posix.dirname(fileAfter), rename.to)
  return dotted && !next.startsWith('../') ? `./${next}` : next
}

/**
 * Every mention of a renamed file's name in the code of one Markdown text: rewrites for an exact path in a one-line
 * code span, and a listing of the rest.
 */
export const codeMentions = (
  text: string,
  file: string,
  scan: Scan,
  renames: readonly RenamedPath[],
  /** The file's own path once the renames land, which the paths written from beside it are read from. */
  fileAfter: string = file
): { rewrites: PlannedRewrite[]; listed: CodeMention[] } => {
  const rewrites: PlannedRewrite[] = []
  const listed: CodeMention[] = []
  const byName = new Map<string, RenamedPath[]>()
  for (const rename of renames) {
    const name = posix.basename(rename.from)
    for (const needle of new Set([name, encodeURIComponent(name)]))
      byName.set(needle, [...(byName.get(needle) ?? []), rename])
  }
  if (byName.size === 0) return { rewrites, listed }
  // The longest name first, so a name ending another, as `Process.md` ends `Enactment Process.md`, never splits it.
  const pattern = new RegExp(
    `(?<![A-Za-z0-9_-])(?:${[...byName.keys()]
      .sort((left, right) => right.length - left.length)
      .map(escapePattern)
      .join('|')})(?![A-Za-z0-9_-])`,
    'g'
  )
  for (const region of scan.regions.filter((candidate) => candidate.kind === 'code')) {
    const code = text.slice(region.start, region.end)
    const span = !code.includes('\n')
    for (const match of code.matchAll(pattern)) {
      const name = match[0]
      const candidates = byName.get(name) as RenamedPath[]
      const end = region.start + (match.index as number) + name.length
      const named = span ? namedPath(text, end, file, candidates) : undefined
      const line = scan.lineAt(end)
      if (named === undefined) {
        const lineStart = text.lastIndexOf('\n', end - 1) + 1
        const lineEnd = text.indexOf('\n', end)
        listed.push({
          file,
          line,
          name,
          candidates: candidates.map((rename) => rename.from),
          text: text
            .slice(lineStart, lineEnd < 0 ? text.length : lineEnd)
            .trim()
            .slice(0, 120)
        })
        continue
      }
      const from = text.slice(named.start, end)
      rewrites.push({
        file,
        line,
        form: 'code',
        from,
        to: written(from, named.rename, fileAfter),
        start: named.start,
        end
      })
    }
  }
  return { rewrites, listed }
}

/**
 * The paths a renamed folder is named by in one-line code spans, as `pillars/Engineering Practice/` or a file inside
 * it: the folder's part is rewritten, from the root or from beside the file as it was written, and the rest of the
 * path stays. A single-word folder is taken only as the head of a longer path or as the whole span, so a word that
 * happens to be a folder's name is not. A start `taken` already holds a rewrite of the whole file path.
 */
export const folderMentions = (
  text: string,
  file: string,
  scan: Scan,
  folders: readonly RenamedPath[],
  fileAfter: string,
  taken: ReadonlySet<number>
): PlannedRewrite[] => {
  const rewrites: PlannedRewrite[] = []
  const done = new Set<number>(taken)
  const longest = [...folders].sort((left, right) => right.from.length - left.from.length)
  for (const region of scan.regions.filter((candidate) => candidate.kind === 'code')) {
    const code = text.slice(region.start, region.end)
    if (code.includes('\n')) continue
    for (const folder of longest) {
      // A folder holding the file is `''` from beside it, which names nothing in code.
      for (const form of new Set([folder.from, posix.relative(posix.dirname(file), folder.from)])) {
        if (form === '') continue
        for (let at = code.indexOf(form); at !== -1; at = code.indexOf(form, at + 1)) {
          const start = region.start + at
          const end = start + form.length
          const lead = text.startsWith('./', start - 2) ? start - 2 : start
          if (done.has(lead) || (lead > 0 && PATH_CHARACTER.test(text[lead - 1] as string))) continue
          const next = text[end]
          const whole = text[lead - 1] === '`' && next === '`'
          const ends = next === undefined || next === '/' || !PATH_CHARACTER.test(next)
          if (!ends || (!form.includes('/') && next !== '/' && !whole)) continue
          const to = form === folder.from ? folder.to : posix.relative(posix.dirname(fileAfter), folder.to)
          const dotted = lead !== start
          done.add(lead)
          rewrites.push({
            file,
            line: scan.lineAt(start),
            form: 'code',
            from: text.slice(lead, end),
            to: dotted && !to.startsWith('../') ? `./${to}` : to,
            start: lead,
            end
          })
        }
      }
    }
  }
  return rewrites
}

const QUOTED = /"([^"\\\n]*)"|'([^'\n]*)'/g

/**
 * The paths a configuration file (the declaration by default) names in a quoted string, as
 * `kb_root = "pillars/Photography"`: a string with a folder separator that names a moved file, a renamed folder or a path inside one is rewritten, a leading `./` and a trailing
 * `/` kept. A string spelt with escapes cannot be matched against the text and is left to the listing of other files.
 * A start `taken` already holds a rewrite.
 */
export const declarationRewrites = async (
  root: string,
  files: readonly RenamedPath[],
  folders: readonly RenamedPath[],
  taken: ReadonlySet<number>,
  configuration: string = DECLARATION
): Promise<PlannedRewrite[]> => {
  const text = await readFile(join(root, configuration), 'utf8').catch(() => undefined)
  if (text === undefined) return []
  const byFile = new Map(files.map((rename) => [rename.from, rename.to]))
  const longest = [...folders].sort((left, right) => right.from.length - left.from.length)
  const rewrites: PlannedRewrite[] = []
  let offset = 0
  for (const [index, line] of text.split('\n').entries()) {
    const start = offset
    offset += line.length + 1
    if (line.trimStart().startsWith('#')) continue
    for (const match of line.matchAll(QUOTED)) {
      const value = (match[1] ?? match[2]) as string
      if (!value.includes('/')) continue
      const at = start + (match.index as number) + 1
      if (taken.has(at)) continue
      const dotted = value.startsWith('./')
      const trailing = value.endsWith('/') ? '/' : ''
      const path = posix.normalize(dotted ? value.slice(2) : value).replace(/\/+$/, '')
      const folder = longest.find((candidate) => path === candidate.from || path.startsWith(`${candidate.from}/`))
      const to =
        byFile.get(path) ?? (folder === undefined ? undefined : `${folder.to}${path.slice(folder.from.length)}`)
      if (to === undefined) continue
      rewrites.push({
        file: configuration,
        line: index + 1,
        form: 'setting',
        from: value,
        to: `${dotted ? './' : ''}${to}${trailing}`,
        start: at,
        end: at + value.length
      })
    }
  }
  return rewrites
}
