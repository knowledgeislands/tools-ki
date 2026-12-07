import { readdir, readFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { REPOSITORY_DECLARATION_FILE } from '../configuration/index.ts'
import { KiError } from '../errors.ts'
import type { LocalRegistryEntry } from '../storage/local-registry.ts'
import { aliasForms, apexForm, existingAlias, sameWork, summitForm } from './aliases.ts'
import { readWorkItemInventoryIfPresent, type WorkItem, workItemLane } from './items.ts'
import { readDeclaredPlanningSource } from './planning.ts'
import { capitalRoot } from './registry.ts'
import { retiredHoldNotes, retiredState, retiredStateReadAs, type WorkState, workStates } from './status.ts'
import { directories, frontMatter, PACKAGE_ENTRY, STORE_WORK } from './store.ts'

interface MarkdownFile {
  readonly path: string
  readonly fields: Record<string, unknown>
  readonly body: string
}

const readMarkdown = async (path: string): Promise<MarkdownFile | undefined> => {
  const text = await readFile(path, 'utf8').catch(() => undefined)
  if (text === undefined) return undefined
  const fields = frontMatter(text)
  if (fields === undefined) throw new KiError(`${path} has no readable front matter`)
  return { path, fields, body: text }
}

const missing = (path: string, field: string, detail = 'is missing'): KiError =>
  new KiError(`${path}: ${field} ${detail}`)

const textField = (file: MarkdownFile, field: string): string => {
  const value = file.fields[field]
  if (typeof value !== 'string' || !value.trim()) throw missing(file.path, field)
  return value
}

const timeField = (file: MarkdownFile, field: string): string => {
  const value = textField(file, field)
  if (Number.isNaN(Date.parse(value))) throw missing(file.path, field, `is not a time: ${value}`)
  return value
}

/** A package found by its id: its folder and that folder's id, the form of the id that found it. */
export interface LocatedWorkPackage {
  readonly folder: string
  readonly id: string
}

/**
 * The folder of a package named by its id: `work/<territory>/<id>/`, a sub-package `<id>+<name>` one folder down,
 * its entry file's `ki-id` confirming it. A seat's `<id>@<role>` names its package. Each alias form of the id is tried
 * after the id as given, so an old id finds its new folder and a new id a store not yet moved (Summit to Apex (20)).
 */
export const locateWorkPackage = async (store: string, given: string): Promise<LocatedWorkPackage> => {
  for (const id of aliasForms(given.split('@')[0] as string)) {
    const [base, ...subs] = id.split('+')
    const territory = (base as string).split('.')[0] as string
    const folder = join(store, STORE_WORK, territory, base as string, ...subs)
    const written = (await readMarkdown(join(folder, PACKAGE_ENTRY)))?.fields['ki-id']
    if (typeof written === 'string' && sameWork(written, id)) return { folder, id }
  }
  throw new KiError(
    `no work package ${given} in ${join(store, STORE_WORK)}`,
    1,
    'name a package by its ki-id, as ki.apex, or pass --store <dir> for another store'
  )
}

/** The package whose folder holds the working directory, and the store above its `work/` folder. */
export const enclosingWorkPackage = async (
  workingDirectory: string
): Promise<{ readonly store: string; readonly folder: string }> => {
  const parts = resolve(workingDirectory).split(sep)
  const index = parts.lastIndexOf(STORE_WORK)
  if (index > 0)
    for (let end = parts.length; end > index + 2; end--) {
      const folder = parts.slice(0, end).join(sep)
      if ((await readMarkdown(join(folder, PACKAGE_ENTRY)))?.fields['ki-id'] !== undefined)
        return { store: parts.slice(0, index).join(sep), folder }
    }
  throw new KiError(
    `${workingDirectory} is not inside a work package`,
    1,
    'name the package, as ki work banner ki.apex, or run from its folder in the Cairn store'
  )
}

/** The package a path names, its folder and the store above its `work/` folder, and the path read. */
export interface PackageAtPath {
  readonly store: string
  readonly folder: string
  /** The path as it was found: the one given, or an alias form of it. */
  readonly path: string
  /** Whether the path was found under an alias form rather than as given. */
  readonly alias: boolean
}

/**
 * The package a path names, its folder or anything inside it under the store's `work/`, from the first root the path
 * exists under, as given first and then under its alias forms (Summit to Apex (20)).
 */
export const locatePackagePath = async (roots: readonly string[], given: string): Promise<PackageAtPath> => {
  for (const root of roots) {
    const path = await existingAlias(resolve(root, given))
    if (path !== undefined) return { ...(await enclosingWorkPackage(path)), path, alias: path !== resolve(root, given) }
  }
  throw new KiError(
    `no path ${given} in ${roots.join(' or ')}`,
    1,
    'name a package by its folder in the Cairn store, or by its ki-id, as ki.apex'
  )
}

/**
 * What a deferred item waits for, from its Defer clause: `until` a date, as the file writes it, an ISO date alone or
 * with a UTC time; or `after` a change, by its link text, the package holding it where that is not the banner's own,
 * and a step of it; or `after` plain text, a wait on something outside the store, as the file writes it.
 */
export type WorkPackageRelease =
  | { readonly until: string; readonly time: boolean }
  | { readonly after: string; readonly package: string | null; readonly step: number | null }
  | { readonly text: string }

/**
 * What holds a blocked item, from its Blocked clause's `on`: plain text, as the file writes it; or a change, by its
 * link text, the package holding it where that is not the banner's own, and a step of it.
 */
export type WorkPackageBlocker =
  | { readonly text: string }
  | { readonly after: string; readonly package: string | null; readonly step: number | null }

/** A blocked item's Blocked clause: since when, as the file writes it, an ISO date alone or with a UTC time, and on what. */
export interface WorkPackageBlock {
  readonly since: string
  readonly time: boolean
  readonly on: WorkPackageBlocker
}

/**
 * An open question or an unticked step: the owner's or a worker's, to do now, deferred until its release, or blocked
 * since its Blocked clause's `since`.
 */
export interface WorkPackageItem {
  /** A question's tag, or `<change> question <n>`; a step's bold lead, or `<change> step <n>`. */
  readonly what: string
  /** When the change document holding it was last revised. */
  readonly revised: string
  /**
   * `owner`, `run/<name>` or an actor's name: a Defer or Blocked clause's, or the owner for a question and the worker
   * for a step.
   */
  readonly holder: string
  /** Null for an item to do now or blocked. */
  readonly release: WorkPackageRelease | null
  /** Null for an item to do now or deferred; an item carries a Defer or a Blocked clause, never both. */
  readonly blocked: WorkPackageBlock | null
}

export interface WorkPackageRoadmap {
  /** The bracket: the one repository counted, or the package's territory folder where several are counted. */
  readonly label: string
  readonly records: number
  /** Every record neither done nor cancelled, `triage` included. */
  readonly open: number
  /** The done and cancelled records, awaiting prune. */
  readonly done: number
  /** The idea notes waiting in the territory's ideation, the Capital's `+/_HARBOUR/`, never records. */
  readonly ideas: number
}

/** One kind of Held item and how many there are: `record`, `step`, `change` or, for anything else, `item`. */
export interface WorkPackageHeldKind {
  readonly kind: 'record' | 'step' | 'change' | 'item'
  readonly count: number
}

export interface WorkPackageBanner {
  readonly id: string
  readonly label: string
  readonly state: WorkState
  readonly since: string
  readonly target: string | null
  readonly blocking: boolean
  /** The seat's role glyph, or null for a seat with no role yet. */
  readonly glyph: string | null
  /** The seat's actor's `ki-name` in the roster, or null for an unnamed seat. */
  readonly name: string | null
  /** The seat's actor id, as `actor:loreward`, or null for a seat with no role or no active actor in it. */
  readonly actor: string | null
  /** Open questions, oldest first, deferred, blocked or neither. */
  readonly queries: readonly WorkPackageItem[]
  /** Unticked steps, oldest first, deferred, blocked or neither. */
  readonly steps: readonly WorkPackageItem[]
  /** In Project work, the package's records awaiting the owner's acceptance; elsewhere 0. */
  readonly toAccept: number
  readonly changes: number
  /** The items under `## Held`, counted by what each is, records first; empty where nothing is held. */
  readonly held: readonly WorkPackageHeldKind[]
  readonly meetings: number
  /** The package repositories' roadmap counts, or null where none of them has a roadmap. */
  readonly roadmap: WorkPackageRoadmap | null
  /** One warning for each item whose Defer or Blocked clause is malformed, read as do, naming its file and why. */
  readonly warnings: readonly string[]
}

/** The lines of one `##` section, or of one `###` subsection inside it, up to the next heading of its level or above. */
const section = (body: string, heading: RegExp, level: number): readonly string[] => {
  const lines = body.split(/\r?\n/)
  const start = lines.findIndex((line) => heading.test(line))
  if (start < 0) return []
  const stop = new RegExp(`^#{1,${level}} `)
  const end = lines.findIndex((line, index) => index > start && stop.test(line))
  return lines.slice(start + 1, end < 0 ? undefined : end)
}

/** A numbered question's tag as its bold lead: `**ALPHA-ONE:**`, `**MATURITY-DECLARE.**` or `**SOMETHING (parked):**`. */
const TAG_LEAD = /^\*\*([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)(?=[ :.(*])/
const TAG_MENTION = /\(([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+|[A-Z][A-Z0-9]+)\)/
/** A question asked as a heading, one level below Questions, as `#### ACCEPT-BANNER: accept the banner command`. */
const QUESTION_HEADING = /^####\s+(.*?)\s*$/
/**
 * A question heading's tag, any section number taken off: the one form, `TAG: title`, or the older `TAG - title`
 * the Wayfinder still reads while packages convert (QUESTIONS-FORM a).
 */
const HEADING_TAG = /^(?:\d+(?:\.\d+)*[a-z]?\.?\s+)?([A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+|[A-Z][A-Z0-9]{2,})(?::|\s+[-–—])\s/
/** A line recording a heading question's answer as its bold lead: `**Done …**`, `**Taken …**`, `**Agreed.**` and the like. */
const ANSWERED = /^(?:[-*]\s+)?\*\*(?:Done|Taken|Answered|Agreed|Settled)\b/
/** The retired `(parked)` marker: such a question is still read, never counted or shown (SETASIDE-NONE a). */
const PARKED = /\(parked\)/i
/** The lead words that say a numbered question is settled, kept only as its record: `**Done, 18 November:**`, `**Closed**`. */
const SETTLED_LEAD =
  /^\*\*\s*(?:done|closed|withdrawn|landed|dropped|overtaken|superseded|retired|cancelled|answered|taken|agreed|settled)\b/i
/** A lead struck through as settled: `~~**BOUNDARY-SNAPSHOT.**~~ settled …` or `**~~ZIP-TRANSPORT~~**`. */
const STRUCK_LEAD = /^(?:~~\s*\*\*|\*\*\s*~~)/
/** An answer recorded in place after the lead, in italics or bold: `… _Answered a (Kris, 22 November)._`. */
const ANSWERED_MARK = /(?:^|[\s(])(?:_|\*{1,2})\s*(?:answered|taken|agreed|settled|withdrawn)\b/i
/** A settled word straight after the bold lead: `**REFS-PUSH** cleared as overtaken (…)`. */
const SETTLED_AFTER = /^\s*[,.:;]?\s*(?:answered|settled|cleared|overtaken|withdrawn|superseded)\b/i

/**
 * Whether a numbered question is settled, as the Wayfinder's questions reader reads it: its lead struck through or
 * saying so, or its answer recorded after its lead (STRUCK-NUMBERED).
 */
const settledItem = (text: string): boolean => {
  if (STRUCK_LEAD.test(text) || SETTLED_LEAD.test(text)) return true
  const rest = text.replace(/^\*\*.+?\*\*/, '')
  return ANSWERED_MARK.test(rest) || (rest !== text && SETTLED_AFTER.test(rest))
}

/**
 * A Defer clause, matched once at the end of an item: its holder, then `until` an ISO date with or without a UTC time,
 * or `after` a linked change document and, optionally, a step of it, or `after` plain text, a wait outside the store
 * that opens with no link.
 */
const DEFER_CLAUSE =
  /\*\*Defer:\*\* (owner|run\/[a-z0-9-]+|[A-Z][A-Za-z-]*) · (?:until (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}) UTC)?|after \[([^\]]+)\]\(([^)]+\.change\.md)\)(?: step (\d+))?|after (?!\[)(\S.*?))\s*$/
/** An owner Do clause, matched once at the end of an item: the holder is fixed as `owner`. */
const DO_CLAUSE = /\*\*Do:\*\* owner\s*$/
/** A Do clause's opening, wherever it stands. */
const DO_OPENING = '**Do:**'
/** The section's closing link, which is not part of the item above it. */
const BACK_TO_CONTENTS = /^\[Back to contents\]/

/**
 * A Blocked clause, matched once at the end of an item: its holder, `since` an ISO date with or without a UTC time,
 * then `on` what blocks it, running to the item's end across its continuation lines.
 */
const BLOCKED_CLAUSE =
  /\*\*Blocked:\*\* (owner|run\/[a-z0-9-]+|[A-Z][A-Za-z-]*) · since (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}) UTC)? · on ([\s\S]+)$/
/** A Defer clause's opening, wherever it stands, to find one beside a Blocked clause. */
const DEFER_OPENING = /\*\*Defer:\*\* (?:owner|run\/[a-z0-9-]+|[A-Z][A-Za-z-]*) · (?:until|after) /
/** A Blocked clause's `on` that is a change link, and optionally a step of it: the link the whole of `on`. */
const BLOCKED_LINK = /^\[([^\]]+)\]\(([^)]+\.change\.md)\)(?: step (\d+))?$/
/** A Markdown link anywhere in a Blocked clause's `on`, inline code taken out first, which counts as plain text. */
const MARKDOWN_LINK = /\[[^\]]*\]\([^)]*\)/
const INLINE_CODE = /`[^`]*`/g

/** A Defer or Blocked clause's link to a change document, not yet resolved to a package. */
interface ClauseLink {
  readonly after: string
  readonly link: string
  readonly step: number | null
}

/** A Defer clause where it stands, its link not yet resolved to a package. */
interface Deferral {
  readonly holder: string
  readonly release: { readonly until: string; readonly time: boolean } | { readonly text: string } | ClauseLink
}

/** A Blocked clause where it stands, its link not yet resolved to a package. */
interface Blocking {
  readonly holder: string
  readonly since: string
  readonly time: boolean
  readonly on: { readonly text: string } | ClauseLink
}

/** A malformed Defer or Blocked clause: the banner warns of it and reads its item as do. */
class ClauseFault extends Error {}

/** A clause's ISO date and optional UTC time as one time, faulting a date or time that is none. */
const clauseTime = (clause: string, date: string, time: string | undefined): string => {
  const moment = time === undefined ? date : `${date}T${time}:00Z`
  if (Number.isNaN(Date.parse(moment)) || new Date(Date.parse(moment)).toISOString().slice(0, 10) !== date)
    throw new ClauseFault(`${clause} is not a date: ${date}${time === undefined ? '' : ` ${time} UTC`}`)
  return moment
}

/** A plain-text release that ends in a change's number, `(<n>)`, which is how a change release reads. */
const TRAILING_NUMBER = /\(\d+\)$/

/**
 * A plain-text `after` release, faulting a link in it, which belongs to a change release as the whole of the clause,
 * and a trailing `(<n>)`, which marks a change and so is no external wait.
 */
const externalWait = (text: string): { readonly text: string } => {
  if (MARKDOWN_LINK.test(text.replace(INLINE_CODE, '')))
    throw new ClauseFault(`Defer holds a link that is not the whole of its after, or not to a change document: ${text}`)
  if (TRAILING_NUMBER.test(text))
    throw new ClauseFault(
      `Defer after ends in a number, which reads as a change: link its change document, or drop the number from the wait: ${text}`
    )
  return { text }
}

/** The Defer clause ending an item's text, if any, faulting a date that is no date. */
const deferral = (text: string): Deferral | undefined => {
  const match = DEFER_CLAUSE.exec(text.trimEnd())
  if (!match) return undefined
  const [, holder, date, time, after, link, step, wait] = match as unknown as readonly (string | undefined)[]
  if (date !== undefined)
    return { holder: holder as string, release: { until: clauseTime('Defer', date, time), time: time !== undefined } }
  if (wait !== undefined) return { holder: holder as string, release: externalWait(wait.replace(/\s+/g, ' ')) }
  return {
    holder: holder as string,
    release: { after: after as string, link: link as string, step: step === undefined ? null : Number(step) }
  }
}

/**
 * What a Blocked clause's `on` names: a change link where it is the whole of `on`, and otherwise plain text, faulting
 * a link that is only part of it or reaches no change document.
 */
const blocker = (on: string): Blocking['on'] => {
  const link = BLOCKED_LINK.exec(on)
  if (link)
    return { after: link[1] as string, link: link[2] as string, step: link[3] === undefined ? null : Number(link[3]) }
  if (MARKDOWN_LINK.test(on.replace(INLINE_CODE, '')))
    throw new ClauseFault(`Blocked holds a link that is not the whole of its on, or not to a change document: ${on}`)
  return { text: on }
}

/**
 * The Blocked clause ending an item's text, if any, faulting a date that is no date, a malformed `on`, a second
 * Blocked clause and a Defer clause beside it, since an item carries one or the other, never both.
 */
const blocking = (text: string): Blocking | undefined => {
  const match = BLOCKED_CLAUSE.exec(text.trimEnd())
  if (!match) return undefined
  const [, holder, date, time, rest] = match as unknown as readonly string[]
  const on = (rest as string).replace(/\s+/g, ' ').trim()
  if (on.includes('**Blocked:**')) throw new ClauseFault(`Blocked is given twice on one item: ${on}`)
  if (DEFER_OPENING.test(text))
    throw new ClauseFault('Blocked stands beside a Defer clause; an item carries one or the other, never both')
  return {
    holder: holder as string,
    since: clauseTime('Blocked', date as string, time),
    time: time !== undefined,
    on: blocker(on)
  }
}

/**
 * Whether an item ends in an owner Do clause, faulting a second Do clause, one not in its machine form at the item's
 * end, and a Do clause beside a Defer or a Blocked clause, since an item carries one of the three, never two.
 */
const ownerDoing = (text: string): boolean => {
  const count = text.split(DO_OPENING).length - 1
  if (count === 0) return false
  const written = text.slice(text.indexOf(DO_OPENING)).trim()
  if (count > 1) throw new ClauseFault(`Do is given twice on one item: ${written}`)
  if (text.includes('**Defer:**') || text.includes('**Blocked:**'))
    throw new ClauseFault('Do stands beside a Defer or a Blocked clause; an item carries one of the three, never two')
  if (!DO_CLAUSE.test(text.trimEnd()))
    throw new ClauseFault(`Do is not in its machine form, \`**Do:** owner\`, ending its item: ${written}`)
  return true
}

/**
 * An item's one clause, an owner Do clause, a Blocked clause or a Defer clause, where it carries one; or, where its
 * clause is malformed, none, and why, so the item reads as do with a warning.
 */
const clauses = (
  text: string
): {
  readonly owner: boolean
  readonly deferral: Deferral | undefined
  readonly blocking: Blocking | undefined
  readonly fault: string | undefined
} => {
  try {
    if (ownerDoing(text)) return { owner: true, blocking: undefined, deferral: undefined, fault: undefined }
    const blocked = blocking(text)
    return { owner: false, blocking: blocked, deferral: blocked ? undefined : deferral(text), fault: undefined }
  } catch (error) {
    // The clause readers above throw only a ClauseFault.
    return { owner: false, blocking: undefined, deferral: undefined, fault: (error as ClauseFault).message }
  }
}

interface ListItem {
  readonly number: number
  /** The item's first line, after its number. */
  readonly first: string
  /** The whole item, its continuation lines included, for a clause at its end. */
  readonly text: string
}

/** A numbered list's items, each running on through its indented lines until a line that is not indented. */
const numberedItems = (lines: readonly string[]): readonly ListItem[] => {
  const items: { number: number; first: string; lines: string[] }[] = []
  let open = false
  for (const line of lines) {
    const match = /^(\d+)\. (.*)$/.exec(line)
    if (match) {
      items.push({ number: Number(match[1]), first: match[2] as string, lines: [match[2] as string] })
      open = true
    } else if (/^\s+\S/.test(line)) {
      if (open) items.at(-1)?.lines.push(line.trim())
    } else if (line.trim()) open = false
  }
  return items.map((item) => ({ number: item.number, first: item.first, text: item.lines.join('\n') }))
}

interface AskedQuestion {
  readonly number: number
  /** The heading of a question asked as one, or the numbered item's text. */
  readonly text: string
  readonly answered: boolean
  readonly parked: boolean
  readonly tag: string | undefined
  /** The whole question, for a Defer or Blocked clause at its end. */
  readonly item: string
}

/** Questions asked as headings, each with the lines under it: answered by a `Done`-style lead, retired as parked in its heading. */
const headedQuestions = (lines: readonly string[]): readonly AskedQuestion[] => {
  const found: { heading: string; lines: string[] }[] = []
  for (const line of lines) {
    const heading = QUESTION_HEADING.exec(line)
    if (heading) found.push({ heading: heading[1] as string, lines: [] })
    else found.at(-1)?.lines.push(line)
  }
  return found.map((question, index) => ({
    number: index + 1,
    text: question.heading,
    answered: question.lines.some((line) => ANSWERED.test(line.trim())),
    parked: PARKED.test(question.heading),
    tag: HEADING_TAG.exec(question.heading)?.[1],
    item: [question.heading, ...question.lines.filter((line) => !BACK_TO_CONTENTS.test(line))].join('\n')
  }))
}

/** The older numbered questions: answered when struck through or settled (`settledItem`), retired as parked when the item says `(parked)`. */
const numberedQuestions = (lines: readonly string[]): readonly AskedQuestion[] =>
  numberedItems(lines).map((item) => ({
    number: item.number,
    text: item.first,
    answered: settledItem(item.first),
    parked: PARKED.test(item.first),
    tag: TAG_LEAD.exec(item.first)?.[1] ?? TAG_MENTION.exec(item.first)?.[1],
    item: item.text
  }))

/** An item before its Defer or Blocked clause's link is resolved to a package. */
interface OpenItem {
  readonly what: string
  readonly revised: string
  readonly holder: string | null
  /** True where the item ends in an owner Do clause. */
  readonly owner: boolean
  readonly deferral: Deferral | undefined
  readonly blocking: Blocking | undefined
  /** Why the item's clause is malformed, where it is, the item read as do. */
  readonly fault: string | undefined
  readonly file: MarkdownFile
}

interface DocumentItems {
  readonly questions: readonly OpenItem[]
  readonly steps: readonly OpenItem[]
}

/** A step's short name: its bold lead, without the punctuation closing it. */
const STEP_LEAD = /^\[ \] \*\*(.+?)[\s:,.;]*\*\*/

/**
 * The open items of a change document: the questions of its `### <n>.1 Questions` under `## <n>. Open`, answered,
 * retired as parked or open, and the unticked steps of its `## <n>. Steps`. Each question is asked in the one form, a
 * `#### TAG: title` heading (QUESTIONS-FORM a), or, until every package converts, as a numbered item. A question is
 * the owner's and a step the worker's, to do now, unless a Defer or a Blocked clause ends it.
 */
const documentItems = (file: MarkdownFile): DocumentItems => {
  const open = section(file.body, /^## \d+\. Open\b/, 2)
  const lines = section(open.join('\n'), /^### \d+\.1 Questions\b/, 3)
  const headed = headedQuestions(lines)
  const live = (headed.length ? headed : numberedQuestions(lines)).filter(
    (question) => !question.answered && !question.parked
  )
  const change = basename(file.path, '.change.md')
  const steps = numberedItems(section(file.body, /^## \d+\. Steps\b/, 2)).filter((item) =>
    item.first.startsWith('[ ] ')
  )
  const what = (question: (typeof live)[number]): string => question.tag ?? `${change} question ${question.number}`
  return {
    questions: live.map((question) => ({
      what: what(question),
      revised: timeField(file, 'ki-revised'),
      holder: 'owner',
      ...clauses(question.item),
      file
    })),
    steps: steps.map((step) => ({
      what: STEP_LEAD.exec(step.first)?.[1] ?? `${change} step ${step.number}`,
      revised: timeField(file, 'ki-revised'),
      holder: null,
      ...clauses(step.text),
      file
    }))
  }
}

/** The `ki-id` of the package whose folder holds a path, the nearest one up within the store's `work/`. */
const packageHolding = async (path: string): Promise<string | undefined> => {
  const parts = resolve(path).split(sep)
  const index = parts.lastIndexOf(STORE_WORK)
  for (let end = parts.length; index > 0 && end > index + 2; end--) {
    const id = (await readMarkdown(join(parts.slice(0, end).join(sep), PACKAGE_ENTRY)))?.fields['ki-id']
    if (typeof id === 'string') return id
  }
  return undefined
}

/**
 * A clause's link resolved to the package holding its change, named only where that is not the banner's own; a fault
 * where it reaches no work package.
 */
const resolveLink = async (
  item: OpenItem,
  clause: string,
  { after, link, step }: ClauseLink,
  own: string
): Promise<{ readonly after: string; readonly package: string | null; readonly step: number | null } | string> => {
  let holding: string | undefined
  for (const form of aliasForms(dirname(resolve(dirname(item.file.path), link)))) holding ??= await packageHolding(form)
  if (holding === undefined) return `${clause} links to ${link}, which is in no work package`
  return { after, package: sameWork(holding, own) ? null : holding, step }
}

/** An open item as the banner shows it, and a warning where its clause was malformed and it is read as do. */
interface ResolvedItem {
  readonly item: WorkPackageItem
  readonly warning: string | undefined
}

/**
 * An open item as the banner shows it: the worker its holder where it names none, and an `after` or `on` link resolved
 * to the package holding the change, named only where that is not the banner's own. An item whose clause is malformed
 * reads as do, as one with no clause does, with a warning naming its file, the item and why.
 */
const resolveItem = async (item: OpenItem, own: string, worker: string): Promise<ResolvedItem> => {
  const base = { what: item.what, revised: item.revised }
  const asDo = (fault: string | undefined): ResolvedItem => ({
    item: { ...base, holder: item.holder ?? worker, release: null, blocked: null },
    warning: fault === undefined ? undefined : `${item.file.path}: ${item.what}: ${fault}, so it is read as do`
  })
  if (item.owner) return { item: { ...base, holder: 'owner', release: null, blocked: null }, warning: undefined }
  const { deferral: deferred, blocking: blocked } = item
  if (blocked !== undefined) {
    const on = 'text' in blocked.on ? blocked.on : await resolveLink(item, 'Blocked', blocked.on, own)
    if (typeof on === 'string') return asDo(on)
    const block = { since: blocked.since, time: blocked.time, on }
    return { item: { ...base, holder: blocked.holder, release: null, blocked: block }, warning: undefined }
  }
  if (deferred === undefined) return asDo(item.fault)
  const release =
    'until' in deferred.release || 'text' in deferred.release
      ? deferred.release
      : await resolveLink(item, 'Defer', deferred.release, own)
  if (typeof release === 'string') return asDo(release)
  return { item: { ...base, holder: deferred.holder, release, blocked: null }, warning: undefined }
}

/** Every change document of a package and its sub-packages, in folder order. */
const changeDocuments = async (folder: string): Promise<readonly MarkdownFile[]> => {
  const files = (await readdir(folder)).filter((name) => /^\d+-.+\.change\.md$/.test(name)).sort()
  const own = await Promise.all(files.map((name) => readMarkdown(join(folder, name)) as Promise<MarkdownFile>))
  const subs = await Promise.all(
    (await directories(folder)).map(async (name) =>
      (await readMarkdown(join(folder, name, PACKAGE_ENTRY))) ? changeDocuments(join(folder, name)) : []
    )
  )
  return [...own, ...subs.flat()]
}

const actorIds = (workers: unknown): readonly string[] =>
  (Array.isArray(workers) ? workers : []).flatMap((worker: unknown) => {
    const id: unknown = Object(worker)['id']
    return typeof id === 'string' ? [id] : []
  })

/** The id a meeting's entry file carries after `meeting:` in its `ki-id`, which is its folder's name. */
const meetingId = (entry: MarkdownFile): string => String(entry.fields['ki-id']).replace(/^meeting:/, '')

/** Every meeting entry file in the store's `meetings/`, at a node or one folder below it. */
const meetingEntries = async (store: string): Promise<readonly MarkdownFile[]> => {
  const root = join(store, 'meetings')
  const folders = (
    await Promise.all(
      (
        await directories(root)
      ).map(async (node) => [
        join(root, node),
        ...(await directories(join(root, node))).map((name) => join(root, node, name))
      ])
    )
  ).flat()
  const entries = await Promise.all(
    folders.map((folder) => readMarkdown(join(folder, PACKAGE_ENTRY)).catch(() => undefined))
  )
  return entries.filter((entry): entry is MarkdownFile => entry?.fields['ki-document-type'] === 'meeting')
}

/** Open meetings in the store's `meetings/` that sit at the package or count one of its actors among their participants. */
const openMeetings = async (store: string, id: string, actors: readonly string[]): Promise<number> =>
  (await meetingEntries(store)).filter(
    (entry) =>
      entry.fields['ki-status'] === 'open' &&
      (apexForm(meetingId(entry)).startsWith(`${apexForm(id)}.`) ||
        actorIds(entry.fields['ki-participants']).some((actor) => actors.includes(actor)))
  ).length

/** An actor's `ki-name` in the store's roster, or undefined where its roster file names none. */
const rosterName = async (store: string, actor: string): Promise<string | undefined> => {
  const name = (await readMarkdown(join(store, 'roster', 'actors', actor.replace(/^actor:/, ''), PACKAGE_ENTRY)))
    ?.fields['ki-name']
  return typeof name === 'string' && name.trim() ? name : undefined
}

export interface WorkPackageMeeting {
  /** The meeting's folder name, the id its entry file's `ki-id` carries after `meeting:`. */
  readonly id: string
  /** The other participants the session works with there, each by its roster name or, with none, its seat's id. */
  readonly with: readonly string[]
}

/**
 * The meeting entry a session names: by the id after `meeting:` in its `ki-id`, with or without that prefix, or by its
 * folder, as `meetings/cairn.apex/20261204-voice`, within the store or absolute. The given form is tried first, then
 * its alias forms, an old id read as its new one or a new id finding a store not yet moved (Summit to Apex (20)).
 */
const namedMeeting = (
  entries: readonly MarkdownFile[],
  store: string,
  given: string
): { readonly entry: MarkdownFile; readonly alias: boolean } | undefined => {
  const path = given.includes('/')
  const key = path ? (entry: MarkdownFile): string => dirname(entry.path) : meetingId
  const named = path ? resolve(store, given.replace(/\/(?:_index\.md)?$/, '')) : given.replace(/^meeting:/, '')
  const exact = entries.find((entry) => key(entry) === named)
  if (exact) return { entry: exact, alias: false }
  const aliased = entries.find((entry) => sameWork(key(entry), named))
  return aliased && { entry: aliased, alias: true }
}

/**
 * The meeting a name gives, by its id or its folder as a session names it: its folder and the id it stands under on
 * disk, `meeting:` prefixed; undefined where none.
 */
export const locateMeetingEntry = async (
  store: string,
  given: string
): Promise<{ readonly folder: string; readonly id: string } | undefined> => {
  const found = namedMeeting(await meetingEntries(store), store, given)
  if (found === undefined) return undefined
  const folder = dirname(found.entry.path)
  // The id is the one the folder stands under: its top folder, `meetings/<top>/`, says apex or summit.
  const id = meetingId(found.entry)
  const top = basename(dirname(folder))
  return { folder, id: `meeting:${top.endsWith('.apex') ? apexForm(id) : summitForm(id)}` }
}

/**
 * The meetings the session sits in, each named by its id and the other participants under its `ki-participants`, the
 * session's own actor left out. The owner is never listed there, so is never named; an unknown meeting is an error. A
 * meeting found by an alias of the name given adds a note.
 */
export const readSessionMeetings = async (
  store: string,
  ids: readonly string[],
  self: string | null,
  notes: string[]
): Promise<readonly WorkPackageMeeting[]> => {
  if (ids.length === 0) return []
  const entries = await meetingEntries(store)
  return Promise.all(
    ids.map(async (given) => {
      const found = namedMeeting(entries, store, given)
      if (!found)
        throw new KiError(
          `no meeting ${given} in ${join(store, 'meetings')}`,
          1,
          'name a meeting by the id after meeting: in its ki-id, as cairn.wayfinder.designs'
        )
      const id = meetingId(found.entry)
      if (found.alias) notes.push(`meeting ${given} is read as ${id}`)
      const others = actorIds(found.entry.fields['ki-participants']).filter((actor) => actor !== self)
      return {
        id,
        with: await Promise.all(
          others.map(async (actor) => (await rosterName(store, actor)) ?? actor.replace(/^actor:/, ''))
        )
      }
    })
  )
}

/** The seat's role glyph from the roster's role page, and its actor's `ki-name` where the roster names one. */
const seat = async (
  store: string,
  entry: MarkdownFile
): Promise<{ readonly glyph: string | null; readonly name: string | null; readonly actor: string | null }> => {
  const role = entry.fields['ki-role']
  if (typeof role !== 'string') return { glyph: null, name: null, actor: null }
  const rolePage = join(store, 'roster', 'roles', role, PACKAGE_ENTRY)
  const page = await readMarkdown(rolePage)
  if (!page) throw missing(rolePage, 'ki-glyph', `is missing: no role page for ki-role ${role} in ${entry.path}`)
  const glyph = textField(page, 'ki-glyph')
  const workers: readonly unknown[] = Array.isArray(entry.fields['ki-workers']) ? entry.fields['ki-workers'] : []
  const worker: Record<string, unknown> = Object(
    workers.find((candidate) => {
      const fields: Record<string, unknown> = Object(candidate)
      return fields['role'] === role && (fields['status'] ?? 'active') === 'active'
    })
  )
  const actor = worker['id']
  if (typeof actor !== 'string') return { glyph, name: null, actor: null }
  return { glyph, name: (await rosterName(store, actor)) ?? null, actor }
}

/** The package's repositories, each found in the local registry by its name, refusing a name the registry lacks. */
const packageRepositories = (
  entry: MarkdownFile,
  registry: readonly LocalRegistryEntry[]
): readonly LocalRegistryEntry[] => {
  const named = entry.fields['ki-repositories'] ?? []
  if (!Array.isArray(named) || named.some((value) => typeof value !== 'string'))
    throw missing(entry.path, 'ki-repositories', 'must be a list of <territory folder>/<repository> names')
  return (named as string[]).map((name) => {
    const key = name.split('/').at(-1) as string
    const repository = registry.find((candidate) => candidate.key === key)
    if (!repository)
      throw new KiError(
        `${entry.path}: ki-repositories names ${name}, which is not in the local registry`,
        1,
        `register its checkout with ki registry add --repo <path>`
      )
    return repository
  })
}

/** The records of the package's repositories, or null where none has a roadmap. */
const roadmapRecords = async (repositories: readonly LocalRegistryEntry[]): Promise<readonly WorkItem[] | null> => {
  const counts = await Promise.all(
    repositories.map(async (repository) => {
      const planning = await readDeclaredPlanningSource(join(repository.path, REPOSITORY_DECLARATION_FILE))
      if (planning === undefined) return undefined
      const inventory = await readWorkItemInventoryIfPresent(repository.path, planning)
      const fault = inventory?.faults[0]
      if (fault) throw new KiError(`${join(repository.path, planning.directory, fault.file)}: ${fault.message}`)
      return inventory?.items
    })
  )
  return counts.every((list) => list === undefined) ? null : counts.flatMap((list) => list ?? [])
}

/** A territory's ideation in its Capital: the Harbour area, one Markdown note per idea (IDEAS-HOME a). */
const HARBOUR = join('+', '_HARBOUR')
/** A Harbour file that is the area's own page, not an idea: its README, or any name leading with `_` or `.`. */
const AREA_PAGE = /^(?:readme\.md$|[_.])/i

/** The idea notes directly in a Capital's Harbour area; a missing area holds none, and a folder inside it is not read. */
const harbourIdeas = async (capital: string): Promise<number> =>
  (await readdir(join(capital, HARBOUR), { withFileTypes: true }).catch(() => [])).filter(
    (file) => file.isFile() && file.name.endsWith('.md') && !AREA_PAGE.test(file.name)
  ).length

/**
 * The ideas waiting in the territory's ideation: the idea notes in the Harbour area of each distinct Capital the
 * package's repositories declare, never records. A repository whose Capital has no local checkout adds none.
 */
const territoryIdeas = async (repositories: readonly LocalRegistryEntry[], stateDirectory: string): Promise<number> => {
  const roots = await Promise.all(repositories.map((repository) => capitalRoot(repository.path, stateDirectory)))
  const capitals = [...new Set(roots.filter((root): root is string => typeof root === 'string'))]
  return (await Promise.all(capitals.map(harbourIdeas))).reduce((total, count) => total + count, 0)
}

/**
 * The roadmap line's counts: every record, the done and cancelled ones awaiting prune, every other record open,
 * `triage` included, and the territory's waiting ideas.
 */
const roadmapCounts = (items: readonly WorkItem[] | null, ideas: number, label: string): WorkPackageRoadmap | null => {
  if (items === null) return null
  const done = items.filter((item) => ['done', 'cancelled'].includes(workItemLane(item))).length
  return { label, records: items.length, open: items.length - done, done, ideas }
}

/**
 * The repositories the roadmap line counts and its bracket. Those the package's `ki-repositories` names, or, where it
 * names none, the registered repository whose checkout holds the package folder. One repository is labelled by its
 * name, the repository part of its `<territory folder>/<repository>` entry; several by the package's territory folder.
 */
const countedRepositories = (
  entry: MarkdownFile,
  folder: string,
  registry: readonly LocalRegistryEntry[]
): { readonly repositories: readonly LocalRegistryEntry[]; readonly label: string } => {
  const named = packageRepositories(entry, registry)
  if (named.length > 1) return { repositories: named, label: basename(dirname(resolve(folder))) }
  if (named.length === 1) return { repositories: named, label: (named[0] as LocalRegistryEntry).key }
  const root = resolve(folder)
  const homing = registry
    .filter((candidate) => root === candidate.path || root.startsWith(`${candidate.path}${sep}`))
    .sort((left, right) => right.path.length - left.path.length)[0]
  return homing ? { repositories: [homing], label: homing.key } : { repositories: [], label: '' }
}

/** Held bullets that name a roadmap record by id, as `FO-PRINCIPAL-GOV-005`: the area code, then its number. */
const RECORD_ID = /\b[A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*-\d{3,}\b/
/** A Held bullet read as a step: it leads with `Step`, or names `step <n>` of a change. */
const STEP_MENTION = /^(?:\*\*)?step\b|\bstep \d/i

/**
 * What one Held item is: a roadmap record where it names a record id, else a step where it leads with `Step` or names
 * `step <n>`, else a change where it links a change document, else an item, a standing instruction or decision.
 */
const heldKind = (item: string): WorkPackageHeldKind['kind'] => {
  if (RECORD_ID.test(item)) return 'record'
  if (STEP_MENTION.test(item)) return 'step'
  if (/\.change\.md\b/.test(item)) return 'change'
  return 'item'
}

/** The Held section's items counted by kind, records first, then steps, changes and items. */
const heldKinds = (body: string): readonly WorkPackageHeldKind[] => {
  const items = section(body, /^## Held\s*$/, 2).filter((line) => line.startsWith('- '))
  const counts = (['record', 'step', 'change', 'item'] as const).map((kind) => ({
    kind,
    count: items.filter((item) => heldKind(item) === kind).length
  }))
  return counts.filter((held) => held.count > 0)
}

/**
 * In Project work, how many of the records the package names in `ki-records` await the owner's acceptance; elsewhere,
 * and for a record no package repository holds, none.
 */
const recordsToAccept = (entry: MarkdownFile, items: readonly WorkItem[] | null): number => {
  if (entry.fields['ki-level'] !== 'project') return 0
  const named = entry.fields['ki-records'] ?? []
  if (!Array.isArray(named) || named.some((value) => typeof value !== 'string'))
    throw missing(entry.path, 'ki-records', 'must be a list of record ids')
  return (items ?? []).filter((item) => named.includes(item.id) && item.status === 'awaiting-review').length
}

/** The holder a step with no Defer or Blocked clause names: the package worker, by its roster name, its actor id, or `worker`. */
const workerHolder = (seated: { readonly name: string | null; readonly actor: string | null }): string =>
  seated.name ?? seated.actor?.replace(/^actor:/, '') ?? 'worker'

const oldestFirst = (left: WorkPackageItem, right: WorkPackageItem): number =>
  Date.parse(left.revised) - Date.parse(right.revised)

/** Reads what a package's banner shows from its folder in the Cairn store, refusing any missing or malformed field. */
export const readWorkPackageBanner = async (
  store: string,
  folder: string,
  registry: readonly LocalRegistryEntry[],
  stateDirectory: string
): Promise<WorkPackageBanner> => {
  const entry = (await readMarkdown(join(folder, PACKAGE_ENTRY))) as MarkdownFile
  const id = textField(entry, 'ki-id')
  const written = textField(entry, 'ki-state')
  const state = (written === retiredState ? retiredStateReadAs : written) as WorkState
  if (!workStates.includes(state))
    throw missing(entry.path, 'ki-state', `must be one of ${workStates.join(', ')}, not ${written}`)
  const since = timeField(entry, 'ki-since')
  const target = state === 'handoff' ? textField(entry, 'ki-target') : null
  const documents = await changeDocuments(folder)
  const items = documents.map(documentItems)
  const seated = await seat(store, entry)
  const resolveAll = (open: readonly OpenItem[]) =>
    Promise.all(open.map((item) => resolveItem(item, id, workerHolder(seated))))
  const resolvedQuestions = await resolveAll(items.flatMap((document) => document.questions))
  const resolvedSteps = await resolveAll(items.flatMap((document) => document.steps))
  const questions = resolvedQuestions.map((resolved) => resolved.item).sort(oldestFirst)
  const steps = resolvedSteps.map((resolved) => resolved.item).sort(oldestFirst)
  const warnings = [
    ...retiredHoldNotes(entry.fields).map((note) => `${entry.path}: ${note}`),
    ...[...resolvedQuestions, ...resolvedSteps].flatMap((resolved) =>
      resolved.warning === undefined ? [] : [resolved.warning]
    )
  ]
  const { repositories, label: roadmapLabel } = countedRepositories(entry, folder, registry)
  const records = await roadmapRecords(repositories)
  const held = heldKinds(entry.body)
  const label = entry.fields['ki-label']
  return {
    id,
    label: typeof label === 'string' && label.trim() ? label : id,
    state,
    since,
    target,
    blocking: state === 'handoff-to-supervisor' && entry.fields['ki-blocking'] === true,
    ...seated,
    queries: questions,
    steps,
    changes: documents.length,
    held,
    meetings: await openMeetings(store, id, actorIds(entry.fields['ki-workers'])),
    roadmap: roadmapCounts(records, await territoryIdeas(repositories, stateDirectory), roadmapLabel),
    toAccept: recordsToAccept(entry, records),
    warnings
  }
}
