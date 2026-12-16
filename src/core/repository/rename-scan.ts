import { posix } from 'node:path'
import { KiError } from '../errors.ts'
import type { Scan } from '../markdown/scan.ts'
import type { Environment } from '../paths.ts'
import { scrubbedGitEnvironment } from '../runtime/git.ts'
import type { Runner } from '../runtime/runner.ts'

/**
 * What the file name migration shares between the repository's own links and the Cairn store's references to its
 * files (KI-TOOL-KI-CLI-226): the context, the git runner, and the readers that find each link form in a Markdown text.
 */
export type LinkForm = 'relative' | 'wiki' | 'input' | 'output' | 'blob' | 'qualified' | 'code' | 'setting'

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

export interface RenameFilesContext {
  readonly runner: Runner
  readonly environment: Environment
  /** The rig's Cairn store, where one is configured; its references to renamed files are rewritten too. */
  readonly store?: string | undefined
}

export const SOURCES = /^sources-/
export const MARKDOWN = /\.md$/i

export const git = async (
  context: RenameFilesContext,
  root: string,
  arguments_: readonly string[]
): Promise<string> => {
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

/**
 * The forms the repository's own links take; `qualified` belongs to references from outside it, and `code` and
 * `setting` to paths named other than by a link.
 */
export type OwnForm = Exclude<LinkForm, 'qualified' | 'code' | 'setting'>

export interface Candidate {
  readonly form: OwnForm
  /** Offsets of the text a rewrite replaces. */
  readonly start: number
  readonly end: number
  readonly text: string
  /** A wiki-link in a Markdown table row, whose alias pipe is escaped so the row keeps its cells. */
  readonly inTable?: boolean
}

const INLINE = /\]\(\s*(<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))+)/g
const REFERENCE = /^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*(<[^>\n]*>|\S+)/gm
// The alias pipe may be escaped, as `[[Note\|Alias]]` is written in a table row.
const WIKI = /!?\[\[([^\]|#\n]*?)(#[^\]|\n]*?)?(\\?\|[^\]\n]*)?\]\]/g
const TABLE_DELIMITER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*\r?$/

/** The offsets of each Markdown table's rows: its header, its delimiter row and the rows holding a pipe after it. */
const tableRows = (text: string): (readonly [number, number])[] => {
  const rows: (readonly [number, number])[] = []
  const lines: (readonly [number, string])[] = []
  let offset = 0
  for (const line of text.split('\n')) {
    lines.push([offset, line])
    offset += line.length + 1
  }
  for (let index = 1; index < lines.length; index++) {
    if (!TABLE_DELIMITER.test((lines[index] as readonly [number, string])[1])) continue
    let last = index
    while (last + 1 < lines.length && (lines[last + 1] as readonly [number, string])[1].includes('|')) last++
    const [start] = lines[index - 1] as readonly [number, string]
    const [end, tail] = lines[last] as readonly [number, string]
    rows.push([start, end + tail.length])
    index = last
  }
  return rows
}
const BLOB = /https:\/\/github\.com\/[^/\s)>\]"']+\/[^/\s)>\]"']+\/blob\/(?:main|HEAD)\/[^\s)>\]"'#?]+/g

const unwrap = (token: string, offset: number): { text: string; start: number } =>
  token.startsWith('<') ? { text: token.slice(1, -1), start: offset + 1 } : { text: token, start: offset }

/** Link texts outside protected regions, each with the offsets of its path. */
export const bodyCandidates = (text: string, scan: Scan): Candidate[] => {
  const found: Candidate[] = []
  const add = (form: OwnForm, start: number, value: string): void => {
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
  const tables = tableRows(text)
  for (const match of text.matchAll(WIKI)) {
    const target = match[1] as string
    if (target === '') continue
    const start = (match.index as number) + match[0].indexOf('[[') + 2
    // A wiki-link in a front matter value is read as one in the body is.
    const region = scan.regionAt(start)
    if (region !== undefined && region !== 'front-matter') continue
    // The span runs over the fragment and alias too, so a rewrite can add an alias after them.
    const span = `${target}${match[2] ?? ''}${match[3] ?? ''}`
    const inTable = tables.some(([from, to]) => from <= start && start < to)
    found.push({ form: 'wiki', start, end: start + span.length, text: target, inTable })
  }
  for (const match of text.matchAll(BLOB)) add('blob', match.index as number, match[0])
  return found
}

/** The paths a front matter `ki-inputs` or `ki-outputs` key lists, inline or as a block. */
export const frontMatterCandidates = (text: string, scan: Scan): Candidate[] => {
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

export const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** The path text with its last segment swapped for a new name, kept percent-encoded where it was. */
export const withName = (written: string, name: string): string => {
  const slash = written.lastIndexOf('/')
  return `${written.slice(0, slash + 1)}${written.includes('%') ? encodeURIComponent(name) : name}`
}

/** The text that replaces what a candidate spans; `tail` is a wiki-link's fragment and alias as written. */
export const rewriteFor = (candidate: Candidate, newName: string, tail: string): string => {
  if (candidate.form !== 'wiki') return withName(candidate.text, newName)
  const name = /\.md$/i.test(candidate.text) ? newName : newName.replace(/\.md$/i, '')
  const written = withName(candidate.text, name)
  // A note already written by its new name needs no alias.
  if (written === candidate.text) return `${written}${tail}`
  // Keep what the reader saw: a note shown by its old name stays shown by it.
  const pipe = candidate.inTable === true ? '\\|' : '|'
  return tail.includes('|') ? `${written}${tail}` : `${written}${tail}${pipe}${posix.basename(candidate.text)}`
}

export const escapesRoot = (path: string): boolean => path === '..' || path.startsWith('../') || posix.isAbsolute(path)
