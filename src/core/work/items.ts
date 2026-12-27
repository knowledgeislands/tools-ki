import { lstat, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { KiError } from '../errors.ts'
import { prepareWrites, publishWrites } from '../filesystem/index.ts'
import {
  describeRetiredLedgerFields,
  OBSIDIAN_FIELDS,
  RECORD_FIELDS,
  RETIRED_RECORD_FIELDS,
  type RecordField,
  type RetiredRecordField,
  retiredLedgerFields
} from './fields.ts'
import { type RepositoryPlanningSource, ROADMAP_DIRECTORY, WORK_ITEM_DIRECTORY } from './planning.ts'

/** Folder pages a roadmap folder opened on before every folder's page became `_index.md` (INDEX-PAGE); warned on. */
const RETIRED_FOLDER_PAGES: ReadonlySet<string> = new Set(['README.md', 'Roadmap.md'])
/** The fields every record carries, among the work-item format's record fields. */
const requiredFields = [
  'ki-id',
  'title',
  'ki-status',
  'ki-blocks',
  'ki-blocked-by',
  'ki-baseline-ref',
  'ki-created-at',
  'ki-updated-at'
] as const satisfies readonly RecordField[]
/** The record fields whose value is a nested mapping rather than a scalar, with the shape each must take. */
const nestedFields = {
  'ki-task-links': 'ki-task-links must be a nested provider map',
  'ki-hold': 'ki-hold must be a mapping with reason and condition',
  'ki-target': 'ki-target must be a mapping of exactly date, kind and what'
} as const satisfies Partial<Record<RecordField, string>>
type NestedField = keyof typeof nestedFields
type WorkItemField = Exclude<RecordField, NestedField> | RetiredRecordField
type WorkItemFields = Partial<Record<WorkItemField, string>> & {
  'ki-task-links'?: TaskLinks
  'ki-hold'?: WorkItemHold
  'ki-target'?: WorkItemTarget
}
const isNestedField = (key: string): key is NestedField => Object.hasOwn(nestedFields, key)

/** The authoring standard's `ki-document-type`, which a record may carry and the roadmap reads past (DOC-TYPE-KEY). */
const documentTypeField = 'ki-document-type'
const allowedFields = new Set<string>([...RECORD_FIELDS, ...RETIRED_RECORD_FIELDS])
/**
 * The `ki-repo-kb` note fields a Knowledge Base's record may also carry, in its own vocabulary (FIELD-VOCAB b), and
 * Obsidian's fields, such as `tags`, which keep the names their tool defines (OUTSIDE-FIELDS a).
 */
const kbNoteFields = [
  'ki-note-type',
  'ki-updated',
  'ki-reviewed',
  'ki-created',
  'ki-author',
  ...OBSIDIAN_FIELDS
] as const
/** Every field a Knowledge Base's record may carry without a warning. */
const kbKnownFields: ReadonlySet<string> = new Set([...allowedFields, ...kbNoteFields])

/**
 * The `ki-` kebab name a field written in a retired form stands for: unprefixed, as `status`, or prefix-then-snake,
 * as `ki-created_at`. Undefined for a current or an unknown name; the reader never reads the old form.
 */
const retiredFieldName = (key: string): string | undefined => {
  const current = `${key.startsWith('ki-') ? '' : 'ki-'}${key.replaceAll('_', '-')}`
  return current !== key && (kbKnownFields.has(current) || current === documentTypeField) ? current : undefined
}
/** Horizons in selection order. */
export const workItemHorizons = ['now', 'next', 'soon', 'future', 'hold'] as const
export type WorkItemHorizon = (typeof workItemHorizons)[number]
/**
 * Former horizons read during the migration tolerance window and reported as legacy. The former `parked` horizon is
 * not among them: a record still carrying it fails until its keeper unparks it.
 */
export const legacyWorkItemHorizons = ['waiting-for', 'triage'] as const
export type LegacyWorkItemHorizon = (typeof legacyWorkItemHorizons)[number]
const horizons = new Set<string>([...workItemHorizons, ...legacyWorkItemHorizons])
export const workItemStatuses = [
  'triage',
  'draft',
  'ready',
  'in-progress',
  'awaiting-review',
  'done',
  'cancelled'
] as const
export type WorkItemStatus = (typeof workItemStatuses)[number]
const statuses = new Set<string>(workItemStatuses)
export const workItemKinds = ['deliver', 'decide', 'investigate', 'audit'] as const
export const workItemPurposes = [
  'capability',
  'corrective',
  'debt',
  'governance',
  'learning',
  'adoption',
  'upkeep'
] as const
/** How important a record is among those at its horizon, most important first; an absent priority reads as medium. */
export const workItemPriorities = ['high', 'medium', 'low'] as const
export type WorkItemPriority = (typeof workItemPriorities)[number]
/** Relative end-to-end effort, smallest first; `xl` is not one record and is split before Ready. */
export const workItemSizes = ['s', 'm', 'l', 'xl'] as const
export type WorkItemSize = (typeof workItemSizes)[number]
/** The work model's holder values a record's `assignee` takes: `owner`, `work/<id>`, `run/<name>`, `person/<handle>` or `repo/<name>`. */
export const WORK_ITEM_ASSIGNEE = /^(?:owner|(?:work|run|person|repo)\/[A-Za-z0-9][A-Za-z0-9._-]*)$/
export const holdReasons = ['waiting-for', 'pre-empted'] as const
/** What a record still carrying the retired `parked` hold reason or horizon is told to do. */
export const UNPARK = 'unpark the record: hold it as waiting-for or pre-empted, or move it to now or next'
export type HoldReason = (typeof holdReasons)[number]
/** Why a cancelled record ended; `returned` work went back to ideas, which is not the same as being declined. */
export const workItemResolutions = ['obsolete', 'rejected', 'duplicate', 'merged', 'superseded', 'returned'] as const
const targetedResolutions = new Set<string>(['duplicate', 'merged', 'superseded'])
/** Where a record sits in reports: an adopted open horizon, unadopted intake, or a terminal ending. */
export const workItemLanes = [...workItemHorizons, 'triage', 'done', 'cancelled'] as const
export type WorkItemLane = (typeof workItemLanes)[number]
/** Status and horizon combinations the model allows; anything else is a tolerated legacy shape. */
const allowedHorizons: Readonly<Record<WorkItemStatus, readonly WorkItemHorizon[]>> = {
  triage: [],
  draft: workItemHorizons,
  ready: ['now', 'next', 'hold'],
  'in-progress': ['now', 'hold'],
  'awaiting-review': ['now', 'hold'],
  done: [],
  cancelled: []
}
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const WORK_ITEM_ID = /^[A-Z0-9][A-Z0-9-]{1,23}-\d{3,}$/
const taskLinkRelations = ['evaluation', 'implementation', 'review', 'integration', 'coordination', 'related'] as const
export type TaskLinkRelation = (typeof taskLinkRelations)[number]
const validTaskLinkRelations = new Set<string>(taskLinkRelations)

/** A roadmap folder's own files, its page `_index.md` and lists such as `_IDEAS.md`, lead with `_` and are never records. */
export const isWorkItemFile = (file: string): boolean =>
  file.endsWith('.md') && !file.startsWith('_') && !RETIRED_FOLDER_PAGES.has(file)

export const isAllowedHorizon = (status: WorkItemStatus, horizon: WorkItemHorizon): boolean =>
  allowedHorizons[status].includes(horizon)

export interface WorkItemHold {
  readonly reason: HoldReason
  readonly condition: string
  readonly review?: string
}

/** A target's kind: a hard `due` date or a `milestone` the work aims at. */
export const workItemTargetKinds = ['due', 'milestone'] as const
export type WorkItemTargetKind = (typeof workItemTargetKinds)[number]

/** When a record's work is aimed at; it grants no authority and never moves the record across horizons. */
export interface WorkItemTarget {
  readonly date: string
  readonly kind: WorkItemTargetKind
  readonly what: string
}

export interface TaskLink {
  readonly authority: string
  readonly scope: string
  readonly id: string
  readonly key: string
  readonly url: string
  readonly relation: TaskLinkRelation
}

export type TaskLinks = Readonly<Record<string, readonly TaskLink[]>>

export interface WorkItem {
  readonly id: string
  readonly area?: string
  readonly title: string
  /** The theme label, a registry reference like `project`. */
  readonly theme?: string
  /** Absent on triage and terminal records; a legacy horizon is reported, never rewritten here. */
  readonly horizon?: WorkItemHorizon | LegacyWorkItemHorizon
  readonly status: WorkItemStatus
  readonly kind?: (typeof workItemKinds)[number]
  readonly purpose?: (typeof workItemPurposes)[number]
  readonly project?: string
  /** The thread-model classification, read as the theme during the work model's tolerance window. */
  readonly initiative?: string
  readonly component?: string
  /** As written; an absent priority reads as `medium`. */
  readonly priority?: WorkItemPriority
  readonly size?: WorkItemSize
  /** Who holds the record, a work-model holder; fixed once the record is in progress. */
  readonly assignee?: string
  readonly hold?: WorkItemHold
  readonly target?: WorkItemTarget
  readonly resolution?: (typeof workItemResolutions)[number]
  readonly resolutionTarget?: string
  readonly blocks: readonly string[]
  readonly blockedBy: readonly string[]
  readonly baselineRef: null | string
  readonly createdAt: string
  readonly updatedAt: string
  readonly transferredFrom?: string
  readonly taskLinks?: TaskLinks
  /** Deprecated shapes this record still carries, in a stable order; absent when it has none. */
  readonly legacy?: readonly string[]
  /** The field migration and assignee windows' gaps, in the backpack roadmap checker's words; absent when it has none. */
  readonly gaps?: readonly string[]
}

export interface WorkItemRecord {
  readonly item: WorkItem
  readonly file: string
  readonly path: string
  readonly contents: string
  /** A Knowledge Base's record fields outside the known set, in record order; a project's records reject them. */
  readonly unknownFields: readonly string[]
}

export interface WorkItemFault {
  readonly file: string
  readonly message: string
}

export interface WorkItemInventory {
  readonly items: readonly WorkItem[]
  readonly faults: readonly WorkItemFault[]
  /** One line per record on old field forms, which is not read, and per unknown field; warnings never fault a record. */
  readonly warnings: readonly string[]
}

const itemError = (file: string, message: string): KiError => new KiError(`work item ${file} ${message}`, 2)

/**
 * A record carrying an old form of a known field, unprefixed or prefix-then-snake: not read, and named in one warning
 * rather than a fault, as the backpack's roadmap checker does (ITEM-2). A reader that needs every record, such as a
 * historical snapshot, still stops on it.
 */
class OldFormRecord extends KiError {
  public readonly warning: string

  public constructor(file: string, retired: readonly (readonly [string, string])[]) {
    const [old, current] = [retired.map(([key]) => key).join(', '), retired.map(([, name]) => name).join(', ')]
    const many = retired.length > 1
    super(
      `work item ${file} uses old field form${many ? 's' : ''} ${old}; fields are ki- and kebab case, as ${current}`,
      2
    )
    this.warning = `${file}: old field form${many ? 's' : ''} ${old} for ${current}; the one-time migration renames ${many ? 'them' : 'it'}, and the record is not read until then`
  }
}

const roadmapDirectoryState = async (directory: string) => {
  try {
    return await lstat(directory)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

const parseList = (value: string, file: string, field: string): readonly string[] => {
  if (!/^\[(?:[A-Z0-9-]+(?:, [A-Z0-9-]+)*)?\]$/.test(value))
    throw itemError(file, `${field} must be an identifier array`)
  return value.slice(1, -1).split(', ').filter(Boolean)
}

const parseScalar = (value: string): string => {
  const quote = value.at(0)
  return (quote === "'" || quote === '"') && value.endsWith(quote) ? value.slice(1, -1) : value
}

const timestamp = (value: string, file: string, field: string): string => {
  const milliseconds = Date.parse(value)
  const canonical = Number.isNaN(milliseconds) ? undefined : new Date(milliseconds).toISOString().replace('.000Z', 'Z')
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) || canonical !== value)
    throw itemError(file, `${field} must be a canonical UTC timestamp`)
  return value
}

const parseTaskLinks = (lines: readonly string[], file: string): TaskLinks => {
  let value: unknown
  try {
    value = parse(`links:\n${lines.join('\n')}`)
  } catch {
    throw itemError(file, 'ki-task-links must be a provider map of task references')
  }
  const links = (value as { links?: unknown } | null)?.links
  if (!links || typeof links !== 'object' || Array.isArray(links) || !Object.keys(links).length)
    throw itemError(file, 'ki-task-links must be a non-empty provider map')

  const fields = ['authority', 'scope', 'id', 'key', 'url', 'relation'] as const
  const result: Record<string, readonly TaskLink[]> = {}
  for (const [provider, references] of Object.entries(links)) {
    if (!/^[a-z][a-z0-9-]*$/.test(provider) || !Array.isArray(references) || !references.length)
      throw itemError(file, 'ki-task-links providers must have lower-case names and non-empty reference arrays')
    const seen = new Set<string>()
    result[provider] = references.map((reference: unknown): TaskLink => {
      if (!reference || typeof reference !== 'object' || Array.isArray(reference))
        throw itemError(file, 'ki-task-links references must be field maps')
      const entries = Object.entries(reference)
      if (entries.length !== fields.length || entries.some(([key]) => !fields.includes(key as (typeof fields)[number])))
        throw itemError(file, 'ki-task-links references must contain only authority, scope, id, key, url and relation')
      const record = reference as Record<(typeof fields)[number], unknown>
      if (fields.some((field) => typeof record[field] !== 'string' || !(record[field] as string).trim()))
        throw itemError(file, 'ki-task-links reference fields must be non-empty strings')
      if (!validTaskLinkRelations.has(record.relation as string))
        throw itemError(file, 'ki-task-links reference has an unsupported relation')
      const identity = JSON.stringify([provider, record.authority, record.scope, record.id, record.relation])
      if (seen.has(identity)) throw itemError(file, 'ki-task-links repeats a qualified task relation')
      seen.add(identity)
      return record as unknown as TaskLink
    })
  }
  return result
}

const parseHold = (lines: readonly string[], file: string): WorkItemHold => {
  let value: unknown
  try {
    value = parse(`hold:\n${lines.join('\n')}`)
  } catch {
    throw itemError(file, 'ki-hold must be a mapping with reason and condition')
  }
  const hold = (value as { hold?: unknown } | null)?.hold
  if (!hold || typeof hold !== 'object' || Array.isArray(hold))
    throw itemError(file, 'ki-hold must be a mapping with reason and condition')
  const record = hold as Record<string, unknown>
  if (Object.keys(record).some((key) => !['reason', 'condition', 'review'].includes(key)))
    throw itemError(file, 'ki-hold may contain only reason, condition and review')
  if (record['reason'] === 'parked') throw itemError(file, `ki-hold.reason parked is retired; ${UNPARK}`)
  if (!holdReasons.includes(record['reason'] as HoldReason))
    throw itemError(file, `ki-hold.reason must be one of ${holdReasons.join(', ')}`)
  if (typeof record['condition'] !== 'string' || !record['condition'].trim())
    throw itemError(file, 'ki-hold.condition must name the release condition')
  if (
    record['review'] !== undefined &&
    (typeof record['review'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record['review']))
  )
    throw itemError(file, 'ki-hold.review must be an ISO date')
  return {
    reason: record['reason'] as HoldReason,
    condition: record['condition'],
    ...(record['review'] === undefined ? {} : { review: record['review'] as string })
  }
}

/** A `ki-target`: the ISO calendar date the work aims towards, whether it is due or a milestone, and the outcome. */
const parseTarget = (lines: readonly string[], file: string): WorkItemTarget => {
  let value: unknown
  try {
    value = parse(`target:\n${lines.join('\n')}`)
  } catch {
    throw itemError(file, nestedFields['ki-target'])
  }
  const target = (value as { target?: unknown } | null)?.target
  if (!target || typeof target !== 'object' || Array.isArray(target)) throw itemError(file, nestedFields['ki-target'])
  const record = target as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 3 || !['date', 'kind', 'what'].every((key) => keys.includes(key)))
    throw itemError(file, nestedFields['ki-target'])
  const date = record['date']
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isCalendarDate(date))
    throw itemError(file, 'ki-target.date must be an ISO calendar date')
  if (!workItemTargetKinds.includes(record['kind'] as WorkItemTargetKind))
    throw itemError(file, `ki-target.kind must be one of ${workItemTargetKinds.join(', ')}`)
  const what = record['what']
  if (typeof what !== 'string' || !what.trim() || what.includes('\n'))
    throw itemError(file, 'ki-target.what must describe the outcome on one line')
  return { date, kind: record['kind'] as WorkItemTargetKind, what }
}

/** Whether a `YYYY-MM-DD` date names a real calendar day. */
const isCalendarDate = (date: string): boolean => String(new Date(`${date}T00:00:00Z`).toJSON()).startsWith(date)

const frontmatter = (
  contents: string,
  file: string,
  kind: RepositoryPlanningSource['kind'],
  unknownFields: string[] = []
): Readonly<WorkItemFields> => {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(contents)
  if (!match?.[1]) throw itemError(file, 'must declare canonical frontmatter')
  const fields: WorkItemFields = {}
  const seen = new Set<string>()
  let noteField: string | undefined
  const lines = match[1].split('\n')
  const retired = lines.flatMap((line) => {
    const key = /^([a-z_-]+):/.exec(line)?.[1]
    const current = key === undefined ? undefined : retiredFieldName(key)
    return current === undefined ? [] : [[key as string, current] as const]
  })
  if (retired.length) throw new OldFormRecord(file, retired)
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] as string
    const entry = /^([a-z_-]+):(?: (.*))?$/.exec(line)
    if (!entry?.[1]) {
      if (kind === 'kb' && noteField && (line === '' || /^\s+/.test(line))) continue
      throw itemError(file, 'frontmatter must contain simple key-value fields')
    }
    const [, key, value] = entry
    const common = allowedFields.has(key)
    const documentType = key === documentTypeField
    if (seen.has(key) || (kind === 'project' && !common && !documentType))
      throw itemError(file, `has unsupported or repeated field ${key}`)
    seen.add(key)
    if (documentType) {
      if (!value?.trim()) throw itemError(file, `${documentTypeField} must name a document type`)
      noteField = undefined
      continue
    }
    noteField = common ? undefined : key
    if (!common) {
      if (!kbKnownFields.has(key)) unknownFields.push(key)
      continue
    }
    if (isNestedField(key)) {
      if (value) throw itemError(file, nestedFields[key])
      const nested: string[] = []
      while (index + 1 < lines.length && (lines[index + 1] === '' || /^\s+/.test(lines[index + 1] as string)))
        nested.push(lines[++index] as string)
      if (key === 'ki-hold') fields['ki-hold'] = parseHold(nested, file)
      else if (key === 'ki-target') fields['ki-target'] = parseTarget(nested, file)
      else fields['ki-task-links'] = parseTaskLinks(nested, file)
      continue
    }
    if (!value) throw itemError(file, 'frontmatter must contain simple key-value fields')
    fields[key as WorkItemField] = parseScalar(value)
  }
  for (const field of requiredFields) if (!fields[field]) throw itemError(file, `must declare ${field}`)
  return fields
}

const enumField = <T extends string>(
  fields: Readonly<WorkItemFields>,
  field: WorkItemField,
  values: readonly T[],
  file: string
): T | undefined => {
  const value = fields[field]
  if (value === undefined) return undefined
  if (!values.includes(value as T)) throw itemError(file, `${field} must be one of ${values.join(', ')}`)
  return value as T
}

const slugField = (fields: Readonly<WorkItemFields>, field: WorkItemField, file: string): string | undefined => {
  const value = fields[field]
  if (value !== undefined && !SLUG.test(value)) throw itemError(file, `${field} must be a lowercase kebab-case slug`)
  return value
}

/** A Project or theme reference: a bare slug in the own territory, or one qualified by a territory's Capital key. */
export interface RegistryReference {
  readonly territory?: string
  readonly slug: string
}

const TERRITORY = /^[a-z0-9][a-z0-9._-]*$/

/** Splits `<territory>/<slug>` or a bare `<slug>`, where the territory is the local registry key of its Capital. */
export const parseRegistryReference = (value: string): RegistryReference | undefined => {
  const parts = value.split('/')
  if (parts.length === 1) return SLUG.test(value) ? { slug: value } : undefined
  const [territory, slug] = parts as [string, string]
  return parts.length === 2 && TERRITORY.test(territory) && SLUG.test(slug) ? { territory, slug } : undefined
}

const referenceField = (fields: Readonly<WorkItemFields>, field: WorkItemField, file: string): string | undefined => {
  const value = fields[field]
  if (value !== undefined && !parseRegistryReference(value))
    throw itemError(file, `${field} must be a lowercase kebab-case slug, optionally qualified as <territory>/<slug>`)
  return value
}

const adoptedOpenStatuses = new Set<WorkItemStatus>(['draft', 'ready', 'in-progress', 'awaiting-review'])

/** Names each deprecated shape a record carries, so readers report rather than reject it. */
const legacyShapes = (fields: Readonly<WorkItemFields>, status: WorkItemStatus): readonly string[] => [
  ...(fields['ki-initiative'] ? ['ki-initiative'] : []),
  ...(legacyWorkItemHorizons.includes(fields['ki-horizon'] as LegacyWorkItemHorizon)
    ? [`horizon ${fields['ki-horizon']}`]
    : []),
  ...(fields['ki-waiting-on-trades'] ? ['ki-waiting-on-trades'] : []),
  ...(fields['ki-intake-disposition'] || fields['ki-intake-disposition-target'] ? ['ki-intake-disposition'] : []),
  ...(status === 'done' && fields['ki-horizon'] && fields['ki-horizon'] !== 'triage' ? ['horizon on done'] : []),
  ...(workItemHorizons.includes(fields['ki-horizon'] as WorkItemHorizon) &&
  !isAllowedHorizon(status, fields['ki-horizon'] as WorkItemHorizon) &&
  // A triage hold is a dated roadmap checkpoint here: parseWorkItem already rejects any other.
  !(status === 'triage' && fields['ki-horizon'] === 'hold') &&
  status !== 'done'
    ? [`${status} at ${fields['ki-horizon']}`]
    : []),
  // The backpack tolerates an adopted record without `kind`; a legacy horizon is reported on its own.
  ...(fields['ki-kind'] === undefined &&
  adoptedOpenStatuses.has(status) &&
  !legacyWorkItemHorizons.includes(fields['ki-horizon'] as LegacyWorkItemHorizon)
    ? ['missing kind']
    : [])
]

const retiredHorizonUse: Readonly<Record<LegacyWorkItemHorizon, string>> = {
  triage: 'use status triage without a horizon',
  'waiting-for': 'use horizon hold with a hold mapping'
}

/**
 * The shapes the field migration window set on 2026-10-19 tolerates, worded as the backpack roadmap checker warns on
 * them: they warn until the window closes and then fail. A closed record needs no retrospective size or kind.
 */
const migrationGaps = (fields: Readonly<WorkItemFields>, status: WorkItemStatus): readonly string[] => {
  const retired = legacyWorkItemHorizons.includes(fields['ki-horizon'] as LegacyWorkItemHorizon)
  const closed = status === 'done' || status === 'cancelled'
  const window = [
    ...(fields['ki-purpose'] === 'adoption' ? ['ki-purpose adoption is retired; use capability or upkeep'] : []),
    ...(fields['ki-size'] === undefined && !closed ? ['a record should declare ki-size: s, m, l or xl'] : []),
    ...(fields['ki-kind'] === undefined && adoptedOpenStatuses.has(status) && !retired
      ? ['an adopted record should declare ki-kind']
      : []),
    ...(fields['ki-initiative'] ? ['ki-initiative is retired; name the theme in ki-theme'] : []),
    ...(fields['ki-project'] && (fields['ki-theme'] || fields['ki-initiative'])
      ? ['the theme comes from the project; do not name it beside the project']
      : [])
  ]
  return [
    // The backpack checker already fails a retired horizon; ki lists it as a gap until the window closes.
    ...(retired
      ? [
          `retired: horizon '${fields['ki-horizon']}'; ${retiredHorizonUse[fields['ki-horizon'] as LegacyWorkItemHorizon]}`
        ]
      : []),
    ...window.map((gap) => `migration window: ${gap}`),
    // The assignee window, opened on 2026-11-05, runs on the same terms as the field migration window.
    ...(fields['ki-assignee'] === undefined && !closed
      ? [
          'assignee window: an open record should declare ki-assignee: owner, work/<id>, run/<name>, person/<handle> or repo/<name>'
        ]
      : [])
  ]
}

export const parseWorkItem = (
  contents: string,
  file: string,
  planning: RepositoryPlanningSource,
  unknownFields: string[] = []
): WorkItem => {
  /* v8 ignore next -- Every live and historical inventory filters entries through isWorkItemFile first. */
  if (!file.endsWith('.md')) throw itemError(file, 'must use the .md extension')
  const fields = frontmatter(contents, file, planning.kind, unknownFields)
  const id = fields['ki-id'] as string
  if (!WORK_ITEM_ID.test(id) || !file.startsWith(`${id}-`))
    throw itemError(file, 'must use a matching work-item identifier')
  if (fields['ki-horizon'] === 'parked') throw itemError(file, `ki-horizon parked is retired; ${UNPARK}`)
  if (!fields['title'] || (fields['ki-horizon'] !== undefined && !horizons.has(fields['ki-horizon'])))
    throw itemError(file, 'has an invalid title or horizon')
  if (!statuses.has(fields['ki-status'] as string)) throw itemError(file, 'has an invalid lifecycle status')
  const status = fields['ki-status'] as WorkItemStatus
  const horizon = fields['ki-horizon'] as WorkItemHorizon | LegacyWorkItemHorizon | undefined
  const hold = fields['ki-hold'] as WorkItemHold | undefined
  // A triage record may hold only as a dated roadmap checkpoint: waiting-for, with a review date.
  const checkpoint = horizon === 'hold' && hold?.reason === 'waiting-for' && hold.review !== undefined
  if (status === 'cancelled' && horizon !== undefined) throw itemError(file, `must omit ki-horizon at status ${status}`)
  if (status === 'triage' && horizon !== undefined && !checkpoint)
    throw itemError(
      file,
      'must omit ki-horizon at status triage, except hold as a dated roadmap checkpoint (ki-hold reason waiting-for with a review date)'
    )
  if (horizon === undefined && status !== 'triage' && status !== 'done' && status !== 'cancelled')
    throw itemError(file, `must declare ki-horizon at status ${status}`)
  if ((horizon === 'hold') !== (fields['ki-hold'] !== undefined))
    throw itemError(file, 'must carry a ki-hold mapping exactly when its ki-horizon is hold')
  const resolution = enumField(fields, 'ki-resolution', workItemResolutions, file)
  if ((status === 'cancelled') !== (resolution !== undefined))
    throw itemError(file, 'must carry ki-resolution exactly when it is cancelled')
  const target = fields['ki-resolution-target']
  if (target !== undefined && !targetedResolutions.has(resolution as string))
    throw itemError(file, `ki-resolution ${resolution} forbids ki-resolution-target`)
  if (target !== undefined && (!WORK_ITEM_ID.test(target) || target === id))
    throw itemError(file, 'ki-resolution-target must be another canonical work-item identifier')
  if (target !== undefined) {
    const recordNamespace = id.slice(0, id.lastIndexOf('-'))
    const repositoryCode =
      planning.repositoryCode ??
      (fields['ki-area'] ? recordNamespace.slice(0, -(fields['ki-area'].length + 1)) : recordNamespace)
    const namespaces = planning.areas.size
      ? [...planning.areas.keys()].map((area) => `${repositoryCode}-${area}`)
      : [repositoryCode]
    if (!namespaces.includes(target.slice(0, target.lastIndexOf('-'))))
      throw itemError(
        file,
        'ki-resolution-target must name a record in the same repository; describe another repository in ## Cancelled without a target'
      )
  }
  const baseline = fields['ki-baseline-ref']
  if (baseline !== 'null' && !/^[a-f0-9]{40}$/.test(baseline as string))
    throw itemError(file, 'ki-baseline-ref must be null or a full commit ID')
  const createdAt = timestamp(fields['ki-created-at'] as string, file, 'ki-created-at')
  const updatedAt = timestamp(fields['ki-updated-at'] as string, file, 'ki-updated-at')
  if (Date.parse(createdAt) > Date.parse(updatedAt))
    throw itemError(file, 'ki-created-at must not be later than ki-updated-at')
  const kind = enumField(fields, 'ki-kind', workItemKinds, file)
  if (fields['ki-priority'] !== undefined && !workItemPriorities.includes(fields['ki-priority'] as WorkItemPriority))
    throw itemError(file, 'ki-priority must be high, medium or low')
  const priority = fields['ki-priority'] as WorkItemPriority | undefined
  if (fields['ki-size'] !== undefined && !workItemSizes.includes(fields['ki-size'] as WorkItemSize))
    throw itemError(file, 'ki-size must be s, m, l or xl')
  const size = fields['ki-size'] as WorkItemSize | undefined
  if (fields['ki-assignee'] !== undefined && !WORK_ITEM_ASSIGNEE.test(fields['ki-assignee']))
    throw itemError(file, 'ki-assignee must be owner, work/<id>, run/<name>, person/<handle> or repo/<name>')
  const assignee = fields['ki-assignee']
  if (size === 'xl' && status === 'ready')
    throw itemError(file, 'a ready record must not be size xl; split it before Ready')
  const purpose = enumField(fields, 'ki-purpose', workItemPurposes, file)
  const project = referenceField(fields, 'ki-project', file)
  const theme = referenceField(fields, 'ki-theme', file)
  const initiative = referenceField(fields, 'ki-initiative', file)
  if (theme && initiative) throw itemError(file, 'must name ki-theme or a legacy ki-initiative, not both')
  const component = slugField(fields, 'ki-component', file)
  if (component !== undefined && !planning.components.has(component))
    throw itemError(file, `ki-component ${component} must be declared in [skills.ki-work-roadmap].components`)
  const legacy = legacyShapes(fields, status)
  const gaps = migrationGaps(fields, status)
  return {
    id,
    ...(fields['ki-area'] ? { area: fields['ki-area'] } : {}),
    title: fields['title'] as string,
    ...(theme ? { theme } : {}),
    ...(horizon ? { horizon } : {}),
    status,
    ...(kind ? { kind } : {}),
    ...(purpose ? { purpose } : {}),
    ...(project ? { project } : {}),
    ...(initiative ? { initiative } : {}),
    ...(component ? { component } : {}),
    ...(priority ? { priority } : {}),
    ...(size ? { size } : {}),
    ...(assignee ? { assignee } : {}),
    ...(fields['ki-hold'] ? { hold: fields['ki-hold'] } : {}),
    ...(fields['ki-target'] ? { target: fields['ki-target'] } : {}),
    ...(resolution ? { resolution } : {}),
    ...(target ? { resolutionTarget: target } : {}),
    blocks: parseList(fields['ki-blocks'] as string, file, 'ki-blocks'),
    blockedBy: parseList(fields['ki-blocked-by'] as string, file, 'ki-blocked-by'),
    baselineRef: baseline === 'null' ? null : (baseline as string),
    createdAt,
    updatedAt,
    ...(fields['ki-transferred-from'] ? { transferredFrom: fields['ki-transferred-from'] } : {}),
    ...(fields['ki-task-links'] ? { taskLinks: fields['ki-task-links'] } : {}),
    ...(legacy.length ? { legacy } : {}),
    ...(gaps.length ? { gaps } : {})
  }
}

/** Reads a record into the model: a legacy Triage horizon is intake, and Waiting for is Hold. */
export const workItemLane = (item: WorkItem): WorkItemLane => {
  if (item.status === 'done' || item.status === 'cancelled') return item.status
  if (item.status === 'triage' || item.horizon === 'triage') return 'triage'
  if (item.horizon === 'waiting-for') return 'hold'
  return item.horizon as WorkItemHorizon
}

/** Open records carry neither terminal status. */
export const isOpenWorkItem = (item: WorkItem): boolean => item.status !== 'done' && item.status !== 'cancelled'

/**
 * Orders records within one lane, once adoption, holds and horizon have placed them: dependency-ready records before
 * those blocked by a record in `open`, then priority, then size smallest first with no size last. Priority never
 * crosses a lane, so callers order by lane first.
 */
export const compareSelection = (open: ReadonlySet<string>): ((left: WorkItem, right: WorkItem) => number) => {
  const blocked = (item: WorkItem): number => Number(item.blockedBy.some((id) => open.has(id)))
  const priority = (item: WorkItem): number => workItemPriorities.indexOf(item.priority ?? 'medium')
  const size = (item: WorkItem): number => (item.size ? workItemSizes.indexOf(item.size) : workItemSizes.length)
  return (left, right) => blocked(left) - blocked(right) || priority(left) - priority(right) || size(left) - size(right)
}

const readItem = async (
  directory: string,
  file: string,
  planning: RepositoryPlanningSource
): Promise<WorkItemRecord> => {
  const path = join(directory, file)
  const state = await lstat(path)
  if (!state.isFile() || state.isSymbolicLink()) throw itemError(file, 'must be a regular file')
  const contents = await readFile(path, 'utf8')
  const unknownFields: string[] = []
  return { item: parseWorkItem(contents, file, planning, unknownFields), file, path, contents, unknownFields }
}

/** The warning line for one unknown field. */
const unknownFieldWarning = (file: string, field: string): string => `${file}: unknown field ${field}`

export interface WorkItemRecordInventory {
  readonly records: readonly WorkItemRecord[]
  readonly faults: readonly WorkItemFault[]
  readonly warnings: readonly string[]
}

export const readWorkItemRecordInventory = async (
  repository: string,
  planning: RepositoryPlanningSource
): Promise<WorkItemRecordInventory> => {
  const roadmapDirectory = planning.directory
  const directory = join(repository, roadmapDirectory)
  const state = await roadmapDirectoryState(directory)
  if (!state?.isDirectory() || state.isSymbolicLink())
    throw new KiError(`repository ${repository} has no physical ${roadmapDirectory} directory`, 2)
  const entries = await readdir(directory)
  const outcomes = await Promise.all(
    entries
      .filter((entry) => isWorkItemFile(entry))
      .sort()
      .map(async (entry): Promise<{ record: WorkItemRecord } | { fault: WorkItemFault } | { warning: string }> => {
        try {
          return { record: await readItem(directory, entry, planning) }
        } catch (error) {
          if (error instanceof OldFormRecord) return { warning: error.warning }
          // readItem normalizes every rejection to a KiError before this boundary.
          /* v8 ignore next */
          return { fault: { file: entry, message: error instanceof Error ? error.message : String(error) } }
        }
      })
  )
  const readable = outcomes.flatMap((outcome) => ('record' in outcome ? [outcome.record] : []))
  const holders = Map.groupBy(readable, (record) => record.item.id)
  const others = (record: WorkItemRecord): readonly string[] =>
    (holders.get(record.item.id) as readonly WorkItemRecord[])
      .filter((holder) => holder.file !== record.file)
      .map((holder) => holder.file)
  const duplicated = (record: WorkItemRecord): boolean => others(record).length > 0
  return {
    records: readable
      .filter((record) => !duplicated(record))
      .sort((left, right) => left.item.id.localeCompare(right.item.id)),
    warnings: outcomes.flatMap((outcome) =>
      'warning' in outcome
        ? [outcome.warning]
        : 'record' in outcome
          ? outcome.record.unknownFields.map((field) => unknownFieldWarning(outcome.record.file, field))
          : []
    ),
    faults: outcomes.flatMap((outcome) => {
      if ('warning' in outcome) return []
      if ('fault' in outcome) return [outcome.fault]
      const { record } = outcome
      return duplicated(record)
        ? [
            {
              file: record.file,
              message: `work item ${record.file} shares identifier ${record.item.id} with ${others(record).join(', ')}`
            }
          ]
        : []
    })
  }
}

const readWorkItemRecords = async (
  repository: string,
  planning: RepositoryPlanningSource
): Promise<readonly WorkItemRecord[]> => {
  const { records, faults } = await readWorkItemRecordInventory(repository, planning)
  const fault = faults[0]
  if (fault) throw new KiError(fault.message, 2)
  return records
}

export const readWorkItems = async (
  repository: string,
  planning: RepositoryPlanningSource
): Promise<readonly WorkItem[]> => (await readWorkItemRecords(repository, planning)).map(({ item }) => item)

/** A record's file name: its identifier, then a slug. */
const RECORD_FILE = /^[A-Z0-9][A-Z0-9-]{1,23}-\d{3,}-.+\.md$/

const entriesOf = async (path: string): Promise<readonly string[]> => readdir(path).catch(() => [])

/** The retired field names in a ledger's front matter; a ledger that cannot be read or parsed names none here. */
const retiredLedgerFieldsIn = async (path: string): Promise<readonly string[]> => {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(await readFile(path, 'utf8').catch(() => ''))?.[1]
  if (front === undefined) return []
  try {
    const fields = parse(front) as unknown
    return typeof fields === 'object' && fields !== null && !Array.isArray(fields)
      ? retiredLedgerFields(fields as Record<string, unknown>)
      : []
  } catch {
    return []
  }
}

/**
 * Warns on the roadmap's retired positions, which nothing reads (Repository shapes (11), 4.4 and 4.6): records
 * directly under `docs/roadmap/`, the ledger under its old name `_ISSUES.md` or with its fields under their old names,
 * a roadmap folder opening on `README.md` or `Roadmap.md`, and `Streams/Roadmap/`.
 */
export const roadmapPositionWarnings = async (repository: string): Promise<readonly string[]> => {
  const top = await entriesOf(join(repository, ROADMAP_DIRECTORY))
  const ledger = top.includes('_index.md')
    ? await retiredLedgerFieldsIn(join(repository, ROADMAP_DIRECTORY, '_index.md'))
    : []
  const items = await entriesOf(join(repository, WORK_ITEM_DIRECTORY))
  const stranded = top.filter((name) => RECORD_FILE.test(name)).length
  const streams = await roadmapDirectoryState(join(repository, 'Streams', 'Roadmap'))
  return [
    ...(stranded
      ? [
          `${ROADMAP_DIRECTORY}/ holds ${stranded} record${stranded === 1 ? '' : 's'} directly, not read; records sit in ${WORK_ITEM_DIRECTORY}/`
        ]
      : []),
    ...(top.includes('_ISSUES.md')
      ? [
          `${ROADMAP_DIRECTORY}/_ISSUES.md is the ledger's retired name, not read; the ledger is ${ROADMAP_DIRECTORY}/_index.md`
        ]
      : []),
    ...(ledger.length ? [`${ROADMAP_DIRECTORY}/_index.md ${describeRetiredLedgerFields(ledger)}`] : []),
    ...[...top.map((name) => [ROADMAP_DIRECTORY, name]), ...items.map((name) => [WORK_ITEM_DIRECTORY, name])]
      .filter(([, name]) => RETIRED_FOLDER_PAGES.has(name as string))
      .map(([directory, name]) => `${directory}/${name} is a retired folder page; a folder opens on _index.md`),
    ...(streams?.isDirectory()
      ? [`Streams/Roadmap/ is retired and not read; records sit in ${WORK_ITEM_DIRECTORY}/`]
      : [])
  ]
}

/** Reports whether the selected adapter root exists; a non-directory root still exists and remains a diagnostic. */
export const hasWorkItemRoot = async (repository: string, planning: RepositoryPlanningSource): Promise<boolean> =>
  (await roadmapDirectoryState(join(repository, planning.directory))) !== undefined

/** Lists no inventory when a repository has not created its selected adapter root yet. One unreadable item becomes a fault; the readable items still list. */
export const readWorkItemInventoryIfPresent = async (
  repository: string,
  planning: RepositoryPlanningSource
): Promise<undefined | WorkItemInventory> => {
  if (!(await hasWorkItemRoot(repository, planning))) return undefined
  const { records, faults, warnings } = await readWorkItemRecordInventory(repository, planning)
  return { items: records.map(({ item }) => item), faults, warnings }
}

const workItemRecord = async (
  repository: string,
  planning: RepositoryPlanningSource,
  id: string
): Promise<WorkItemRecord> => {
  const matches = (await readWorkItemRecords(repository, planning)).filter((record) => record.item.id === id)
  // The CLI resolves this exact cardinality before calling the publisher; retain the core guard for future callers.
  /* v8 ignore next */
  if (matches.length !== 1) throw new KiError(`repository ${repository} must contain exactly one work item ${id}`, 2)
  return matches[0] as WorkItemRecord
}

export const utcSecond = (milliseconds: number): string =>
  new Date(Math.floor(milliseconds / 1000) * 1000).toISOString().replace('.000Z', 'Z')

/** The next `ki-updated-at` for a governed mutation: now, or one second after the previous value. */
export const advancedTimestamp = (previous: string, now: number): string =>
  utcSecond(Math.max(now, Date.parse(previous) + 1000))

/** Renders a hold mapping as indented frontmatter lines. */
export const renderHold = (hold: WorkItemHold): readonly string[] => [
  'ki-hold:',
  `  reason: ${hold.reason}`,
  `  condition: ${JSON.stringify(hold.condition)}`,
  ...(hold.review ? [`  review: ${JSON.stringify(hold.review)}`] : [])
]

const renderHorizon = (
  contents: string,
  horizon: WorkItemHorizon,
  hold: WorkItemHold | undefined,
  updatedAt: string
): string => {
  return contents.replace(/^---\n([\s\S]*?)\n---/, (_frontmatter, fields: string) => {
    const lines: string[] = []
    const source = fields.split('\n')
    for (let index = 0; index < source.length; index++) {
      const line = source[index] as string
      if (line === 'ki-hold:') {
        while (index + 1 < source.length && /^\s+/.test(source[index + 1] as string)) index++
        continue
      }
      if (line.startsWith('ki-horizon: ')) {
        lines.push(`ki-horizon: ${horizon}`, ...(hold ? renderHold(hold) : []))
        continue
      }
      lines.push(line.startsWith('ki-updated-at: ') ? `ki-updated-at: ${updatedAt}` : line)
    }
    return `---\n${lines.join('\n')}\n---`
  })
}

export const updateWorkItemHorizon = async (
  repository: string,
  planning: RepositoryPlanningSource,
  id: string,
  horizon: WorkItemHorizon,
  hold: WorkItemHold | undefined,
  now: number
): Promise<WorkItem> => {
  const record = await workItemRecord(repository, planning, id)
  const updatedAt = advancedTimestamp(record.item.updatedAt, now)
  const content = renderHorizon(record.contents, horizon, hold, updatedAt)
  const writes = await prepareWrites(repository, [{ path: join(planning.directory, record.file), content }])
  await publishWrites(writes, false)
  const { hold: _previous, ...item } = record.item
  return { ...item, horizon, ...(hold ? { hold } : {}), updatedAt }
}

/** A selected terminal (`done` or `cancelled`) record: its item, repository-relative record path and text. */
export interface PrunableWorkItem {
  readonly item: WorkItem
  readonly path: string
  readonly contents: string
}

/** Selects every terminal record, or exactly the named terminal record, without changing the repository. */
const isOpenRecord = ({ item }: { readonly item: WorkItem }): boolean => isOpenWorkItem(item)

export const selectTerminalWorkItems = async (
  repository: string,
  planning: RepositoryPlanningSource,
  id?: string
): Promise<readonly PrunableWorkItem[]> => {
  const records = await readWorkItemRecords(repository, planning)
  const selected =
    id === undefined
      ? records.filter(({ item }) => !isOpenWorkItem(item))
      : records.filter(({ item }) => item.id === id)
  if (id !== undefined && selected.length !== 1)
    throw new KiError(`repository ${repository} must contain exactly one work item ${id}`, 2)
  if (selected.some(isOpenRecord)) throw new KiError(`work item ${id} must be done or cancelled before pruning`, 2)
  return selected.map(({ item, file, contents }) => ({ item, path: join(planning.directory, file), contents }))
}

export const removeWorkItemRecords = async (
  repository: string,
  records: readonly PrunableWorkItem[]
): Promise<void> => {
  await Promise.all(records.map(({ path }) => rm(join(repository, path))))
}
