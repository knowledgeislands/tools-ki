import { apexForm, sameWork } from './aliases.ts'
import { OUTSIDE_FIELDS } from './fields.ts'
import { readStorePackages, type StorePackage } from './store.ts'

/**
 * `ki work status` reads the work packages in the Cairn store, under the `ki-work-package` standard: each package's
 * `_index.md` front matter is its definition and state, `ki-repositories` maps a repository to the packages working in
 * it, and `ki-parent` places each package in its territory's tree. Nothing else in a package is read.
 */
export const WORK_STATUS_SCHEMA = 'ki/work-status/v2' as const

export const workLevels = ['root', 'territory', 'regular', 'project'] as const
export const workStates = [
  'with-worker',
  'handoff-to-supervisor',
  'with-supervisor',
  'handoff-to-worker',
  'handoff',
  'finished'
] as const
/**
 * The package-hold state the standard retired, as nothing is set aside. A package still carrying it is read in
 * `retiredStateReadAs` with a warning, never refused, so it can move to the state its work lies in.
 */
export const retiredState = 'on-hold'
export const retiredStateReadAs = 'with-worker' as const
export type WorkLevel = (typeof workLevels)[number]
export type WorkState = (typeof workStates)[number]
/** Whether the holder holds the work as its worker or its supervisor. */
export type WorkHolderRole = 'worker' | 'supervisor'

/** One seat under `ki-workers`, each key as written or null. */
export interface WorkSeat {
  readonly role: string | null
  readonly tier: string | null
  readonly id: string | null
  readonly since: string | null
  readonly status: string | null
}

export interface WorkStatusEntry {
  readonly id: string
  readonly level: WorkLevel
  readonly label: string | null
  readonly project: string | null
  /** The node or parent package the package sits beneath; null on the root and a territory's apex. */
  readonly parent: string | null
  /** The package's role, `ki-role`, or null where it declares none. */
  readonly role: string | null
  /** The routing description, or null where it declares none. */
  readonly description: string | null
  readonly worker: string
  readonly supervisor: string
  /** The repositories the package mainly works in, each `<territory folder>/<repository>`. */
  readonly repositories: readonly string[]
  /** The records it works, by full record id. */
  readonly records: readonly string[]
  readonly state: WorkState
  /** The holder the work lies with now, derived from its state and never stored. */
  readonly holder: string | null
  readonly holderRole: WorkHolderRole | null
  readonly target: string | null
  readonly blocking: boolean
  readonly since: string
  readonly received: string | null
  readonly beat: string | null
  readonly mark: string | null
  /** The backpack revision whose guidance the worker last read, or null. */
  readonly method_read: string | null
  readonly workers: readonly WorkSeat[]
  /** The entry file's path within the store. */
  readonly path: string
  /** The package's own change documents, by path within the store. */
  readonly changes: readonly string[]
}

export interface WorkStatusReport {
  readonly schema: typeof WORK_STATUS_SCHEMA
  /** The store read. */
  readonly store: string
  /** The repository whose packages are listed, `<owner>/<name>`, or null when every package is. */
  readonly repository: string | null
  readonly generatedAt: string
  readonly work: readonly WorkStatusEntry[]
}

export interface WorkStatus {
  readonly report: WorkStatusReport
  /** Every readable package in the store, in folder order, so a view can place the listed ones in their tree. */
  readonly packages: readonly WorkStatusEntry[]
  /** Each package whose entry file cannot be read, listed when it names the repository as far as it can be read. */
  readonly unreadable: readonly UnreadablePackage[]
  readonly warnings: readonly string[]
}

/** A package whose entry file fails the standard, still found by its folder, with its change documents. */
export interface UnreadablePackage {
  readonly id: string
  readonly path: string
  readonly changes: readonly string[]
}

export interface WorkStatusRequest {
  readonly store: string
  /** The repository to list the packages of, `<owner>/<name>`; every package when absent. */
  readonly repository?: string
  readonly now: Date
}

const SEGMENT = '[a-z0-9]+(?:-[a-z0-9]+)*'
const WORK_ID = new RegExp(`^${SEGMENT}(?:\\.${SEGMENT})*(?:\\+${SEGMENT})*$`)

/** A UTC RFC 3339 time at second precision, or undefined when the value is not a time. */
const utc = (value: unknown): string | undefined => {
  if (typeof value !== 'string' && !(value instanceof Date)) return undefined
  const time = new Date(value)
  return Number.isNaN(time.getTime()) ? undefined : `${time.toISOString().slice(0, 19)}Z`
}

/** A revision as written, a bare number such as an all-digit short hash read back as its digits. */
const revision = (value: unknown): string | null =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : null

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null)

const names = (value: unknown): readonly string[] | undefined =>
  Array.isArray(value) && value.every((name) => typeof name === 'string') ? value : undefined

/** The territory a package belongs to: its id's first segment. */
const territoryOf = (id: string): string => id.split(/[.+]/)[0] as string

/** The party the work lies with now and that party's role, derived from its state and never stored. */
export const workHolder = (
  state: WorkState,
  worker: string,
  supervisor: string,
  target: string | null
): { readonly holder: string | null; readonly holderRole: WorkHolderRole | null } => {
  if (state === 'with-worker' || state === 'handoff-to-worker') return { holder: worker, holderRole: 'worker' }
  if (state === 'with-supervisor' || state === 'handoff-to-supervisor')
    return { holder: supervisor, holderRole: 'supervisor' }
  if (state === 'handoff') return { holder: target, holderRole: null }
  return { holder: null, holderRole: null }
}

const seats = (value: unknown): readonly WorkSeat[] =>
  (Array.isArray(value) ? value : []).flatMap((seat: unknown) => {
    if (!seat || typeof seat !== 'object') return []
    const fields = seat as Record<string, unknown>
    return [
      {
        role: text(fields['role']),
        tier: text(fields['tier']),
        id: text(fields['id']),
        since: utc(fields['since']) ?? null,
        status: text(fields['status'])
      }
    ]
  })

/** A sub-package's id in the form before SUMMIT-SUB-PACKAGES, `<parent id>.<folder>`, read as `<parent id>+<folder>`. */
const earlierSubPackageId = (found: StorePackage): string | undefined =>
  found.enclosing === null ? undefined : `${found.enclosing}.${found.folderId.slice(found.enclosing.length + 1)}`

/** The definition: identity, level, placement and the holders, or the reason it cannot be read. */
const definition = (found: StorePackage, values: Record<string, unknown>, notes: string[]) => {
  const written = values['ki-id']
  if (typeof written !== 'string' || !WORK_ID.test(written)) return 'ki-id must be a dotted work id'
  const earlier = earlierSubPackageId(found)
  const earlierForm = earlier !== undefined && sameWork(written, earlier)
  if (!earlierForm && !sameWork(written, found.folderId))
    return `ki-id ${written} must agree with its folder, ${found.folderId}`
  const id = found.folderId
  if (earlierForm) notes.push(`ki-id ${written} is the earlier sub-package form, read as ${id}`)
  else if (id !== written) notes.push(`ki-id ${written} is read as ${id}, its folder's id`)
  const territory = found.path.split('/')[1]
  if (territoryOf(id) !== territory) notes.push(`ki-id ${id} stands outside its territory's folder, work/${territory}/`)
  const level = values['ki-level']
  if (!workLevels.includes(level as WorkLevel)) return `ki-level must be one of ${workLevels.join(', ')}`
  const writtenParent = values['ki-parent'] ?? null
  if (found.enclosing !== null && (typeof writtenParent !== 'string' || !sameWork(writtenParent, found.enclosing)))
    return `ki-parent must name the parent package, ${found.enclosing}`
  const parent = found.enclosing ?? writtenParent
  if (parent !== writtenParent) notes.push(`ki-parent ${writtenParent} is read as ${parent}, its parent folder's id`)
  if (parent !== null && (typeof parent !== 'string' || !WORK_ID.test(parent)))
    return 'ki-parent must be a dotted work id'
  const worker = text(values['ki-worker'])
  if (worker === null) return 'ki-worker must name a holder'
  const supervisor = text(values['ki-supervisor'])
  if (supervisor === null) return 'ki-supervisor must name a holder'
  const repositories = names(values['ki-repositories'])
  if (repositories === undefined) return 'ki-repositories must be a list of <territory folder>/<repository> names'
  const records = names(values['ki-records'] ?? [])
  if (records === undefined) return 'ki-records must be a list of record ids'
  return {
    id,
    level: level as WorkLevel,
    label: text(values['ki-label']),
    project: text(values['ki-project']),
    parent: parent as string | null,
    role: text(values['ki-role']),
    description: text(values['ki-description']),
    worker,
    supervisor,
    repositories,
    records
  }
}

/**
 * The warnings on a package still carrying the retired hold: its `on-hold` state, read as `with-worker`, and its
 * `ki-hold`, which is never read. The warnings mirror the work-package checker's.
 */
export const retiredHoldNotes = (values: Record<string, unknown>): readonly string[] => [
  ...(values['ki-state'] === retiredState
    ? [
        `ki-state ${retiredState} is retired, as nothing is set aside: read as ${retiredStateReadAs}; move the package to the state its work lies in, each open change staying open and saying what it waits on`
      ]
    : []),
  ...('ki-hold' in values
    ? [
        'ki-hold is retired along with the on-hold state: remove it, the release condition living in the open change that waits'
      ]
    : [])
]

/** The state fields, or the reason they cannot be read. */
const workState = (values: Record<string, unknown>, worker: string, supervisor: string) => {
  const written = values['ki-state']
  const state = written === retiredState ? retiredStateReadAs : written
  if (!workStates.includes(state as WorkState)) return `ki-state must be one of ${workStates.join(', ')}`
  const since = utc(values['ki-since'])
  if (!since) return 'ki-since must be a UTC time'
  const target = text(values['ki-target'])
  if (state === 'handoff' && target === null) return 'ki-target must name a holder in handoff'
  return {
    state: state as WorkState,
    ...workHolder(state as WorkState, worker, supervisor, target),
    target: state === 'handoff' ? target : null,
    blocking: values['ki-blocking'] === true,
    since,
    received: utc(values['ki-received']) ?? null,
    beat: utc(values['ki-beat']) ?? null,
    mark: utc(values['ki-mark']) ?? null,
    method_read: revision(values['ki-method-read'])
  }
}

/**
 * Warns on top-level fields in a retired form, unprefixed or prefix-then-snake, which are never read: every field is
 * `ki-` and kebab case (FM-PREFIX, FIELD-CASE a) bar an outside tool's, and nested keys keep their names (NESTED-KEYS a).
 */
const retiredFields = (fields: Record<string, unknown>, notes: string[]): void => {
  const retired = Object.keys(fields).filter(
    (key) => !OUTSIDE_FIELDS.has(key) && (!key.startsWith('ki-') || key.includes('_'))
  )
  if (retired.length) notes.push(`does not read ${retired.join(', ')}: fields are ki- and kebab case`)
}

/** One package's entry, or the reason its entry file cannot be read, with any warnings on an entry still read. */
const packageEntry = (found: StorePackage, notes: string[]): WorkStatusEntry | string => {
  if (found.fields === undefined) return 'has no YAML front matter'
  const fields = found.fields
  retiredFields(fields, notes)
  notes.push(...retiredHoldNotes(fields))
  const defined = definition(found, fields, notes)
  if (typeof defined === 'string') return defined
  const state = workState(fields, defined.worker, defined.supervisor)
  if (typeof state === 'string') return state
  return {
    ...defined,
    ...state,
    workers: seats(fields['ki-workers']),
    path: found.path,
    changes: found.changes
  }
}

/** Each `ki-parent` that names no package, or one that cannot be read, crosses into another territory or closes a cycle. */
const treeWarnings = (work: readonly WorkStatusEntry[], unreadable: ReadonlySet<string>): readonly string[] => {
  const byId = new Map(work.map((entry) => [entry.id, entry]))
  const warnings: string[] = []
  for (const entry of work) {
    if (entry.parent === null) continue
    const parent = byId.get(entry.parent)
    if (parent === undefined)
      warnings.push(
        `${entry.path}: ki-parent ${entry.parent} ${unreadable.has(entry.parent) ? 'names a package that cannot be read' : 'names no package in the store'}`
      )
    else if (territoryOf(parent.id) !== territoryOf(entry.id))
      warnings.push(`${entry.path}: ki-parent ${entry.parent} is outside territory ${territoryOf(entry.id)}`)
    const seen = new Set<string>()
    for (let next = parent; next !== undefined && !seen.has(next.id); next = byId.get(next.parent as string)) {
      if (next.id === entry.id) {
        warnings.push(`${entry.path}: ki-parent closes a cycle back to ${entry.id}`)
        break
      }
      seen.add(next.id)
    }
  }
  return warnings
}

/**
 * Each `ki-parent` naming no package as written but one by an alias, an old top id for its new one or a new id in a
 * store not yet moved, read as that package's id with a warning (Summit to Apex (20)).
 */
const aliasParents = (packages: WorkStatusEntry[], warnings: string[]): void => {
  const ids = new Set(packages.map((entry) => entry.id))
  const byApex = new Map(packages.map((entry) => [apexForm(entry.id), entry.id]))
  packages.forEach((entry, index) => {
    const parent = entry.parent === null || ids.has(entry.parent) ? undefined : byApex.get(apexForm(entry.parent))
    if (parent === undefined) return
    warnings.push(`${entry.path}: ki-parent ${entry.parent} is read as ${parent}`)
    packages[index] = { ...entry, parent }
  })
}

/** Whether a package's `ki-repositories` names the repository, `<owner>/<name>`: by the repository's name. */
const listsRepository = (repositories: unknown, repository: string): boolean => {
  const name = repository.split('/').at(-1)
  return (names(repositories) ?? []).some((named) => named.split('/').at(-1) === name)
}

/**
 * Reads every package in the store into the `ki/work-status/v2` report, listing those that name the repository, or
 * every package when none is given. It writes nothing; an unreadable entry file is a warning, never a failure, and a
 * `ki-parent` that does not resolve, leaves its territory or closes a cycle is a warning beside its entry.
 */
export const readWorkStatus = async (request: WorkStatusRequest): Promise<WorkStatus> => {
  const store = await readStorePackages(request.store)
  const warnings = [...store.warnings]
  const packages: WorkStatusEntry[] = []
  const unreadable: UnreadablePackage[] = []
  const { repository } = request
  for (const found of store.packages) {
    const notes: string[] = []
    const entry = packageEntry(found, notes)
    warnings.push(...notes.map((note) => `${found.path}: ${note}`))
    if (typeof entry !== 'string') packages.push(entry)
    else {
      warnings.push(`${found.path}: ${entry}`)
      const fields = found.fields ?? {}
      if (repository === undefined || listsRepository(fields['ki-repositories'], repository))
        unreadable.push({ id: found.folderId, path: found.path, changes: found.changes })
    }
  }
  aliasParents(packages, warnings)
  warnings.push(...treeWarnings(packages, new Set(store.packages.map((found) => found.folderId))))
  return {
    report: {
      schema: WORK_STATUS_SCHEMA,
      store: request.store,
      repository: repository ?? null,
      generatedAt: `${request.now.toISOString().slice(0, 19)}Z`,
      work:
        repository === undefined
          ? packages
          : packages.filter((entry) => listsRepository(entry.repositories, repository))
    },
    packages,
    unreadable,
    warnings
  }
}

export const workViews = ['with-you', 'stuck', 'blocked', 'moving'] as const
export type WorkView = (typeof workViews)[number]

/** One line of a view: the work, its holder and since. */
export interface WorkViewLine {
  readonly id: string
  readonly holder: string
  readonly since: string
}

const STUCK_AFTER = 10 * 60 * 1000

/**
 * Derives the work views from a report: with you holds every work whose holder is `owner`, oldest
 * first; stuck, worker-held work whose later of since and beat is over 10 minutes old; blocked, a blocking send or a
 * handoff to another target; moving, the rest.
 */
export const deriveWorkViews = (
  work: readonly WorkStatusEntry[],
  now: Date
): Readonly<Record<WorkView, readonly WorkViewLine[]>> => {
  const age = (...times: readonly (string | null)[]): number =>
    now.getTime() - Math.max(...times.filter((time): time is string => time !== null).map(Date.parse))
  const views: Record<WorkView, WorkViewLine[]> = { 'with-you': [], stuck: [], blocked: [], moving: [] }
  for (const entry of work) {
    if (entry.state === 'finished') continue
    // Only finished work has no holder, and it is skipped above.
    const line = { id: entry.id, holder: entry.holder as string, since: entry.since }
    const placed: WorkView[] = []
    if (entry.holder === 'owner') placed.push('with-you')
    if (entry.holderRole === 'worker' && entry.state === 'with-worker' && age(entry.since, entry.beat) > STUCK_AFTER)
      placed.push('stuck')
    if (entry.blocking || entry.state === 'handoff') placed.push('blocked')
    if (!placed.length) placed.push('moving')
    for (const view of placed) views[view].push(line)
  }
  views['with-you'].sort((left, right) => Date.parse(left.since) - Date.parse(right.since))
  return views
}
