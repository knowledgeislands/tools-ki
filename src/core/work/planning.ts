import { dirname } from 'node:path'
import { type DeclaredSkill, declaredRepositoryKind, readRepositoryDeclaration } from '../configuration/index.ts'
import { KiError } from '../errors.ts'

/** The roadmap folder in every repository, holding the ledger, with the records in `items/` (STREAMS-PLACE a). */
export const ROADMAP_DIRECTORY = 'docs/roadmap'
/** Where every repository's records sit, flat, in both shapes; no other folder is read for records. */
export const WORK_ITEM_DIRECTORY = 'docs/roadmap/items'
export type WorkItemDirectory = typeof WORK_ITEM_DIRECTORY
export type RepositoryPlanningAdapter = 'roadmap'

export interface RepositoryPlanningSource {
  readonly adapter: RepositoryPlanningAdapter
  /** The declared `repo_type`: a Knowledge Base's records may carry its note fields, warned on when unknown. */
  readonly kind: 'project' | 'kb'
  readonly directory: WorkItemDirectory
  readonly repositoryCode?: string | undefined
  /** The `[skills.ki-work-roadmap].components` vocabulary; empty when undeclared, so no `component` is valid. */
  readonly components: ReadonlySet<string>
  /** The fixed `[skills.ki-work-roadmap].areas` codes with their titles; a legacy bare list carries no titles. */
  readonly areas: ReadonlyMap<string, string | undefined>
}

// The one local `roadmap` adapter serves both repository shapes (Repository shapes (11), 4.6). Each adapter names the
// declaration it requires: the roadmap adapter its `[skills.ki-work-roadmap]` table, and the remote Linear adapter,
// folded into ki-work by the backpack skill merge (ki.guilds change 40), its `linear_team` key on `[skills.ki-work]`.
const adapterRequirements = {
  roadmap: '[skills.ki-work-roadmap]',
  linear: '[skills.ki-work].linear_team'
} as const

const RETIRED_ADAPTERS: Readonly<Record<string, string>> = {
  // ki-work-github-issues folded into the Linear adapter, the one remote tracker (REMOTE-TRACKERS a), now part of ki-work.
  'github-issues':
    'ki-work-github-issues folded into the Linear adapter; declare "linear" with [skills.ki-work].linear_team, or "roadmap" for a local roadmap',
  // `Streams/` retired and a Knowledge Base's records joined every repository's in docs/roadmap/items/ (STREAMS-PLACE a).
  'kb-streams': `the Knowledge Base adapter gave way to the one roadmap adapter; declare "roadmap", with records in ${WORK_ITEM_DIRECTORY}/`
}

type DeclaredAdapter = keyof typeof adapterRequirements

const COMPONENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Reads the repository-owned component vocabulary the shared record model checks `component` against. */
const declaredComponents = (configuration: Readonly<Record<string, unknown>> | undefined): ReadonlySet<string> => {
  const components = configuration?.['components']
  if (components === undefined) return new Set()
  if (
    !Array.isArray(components) ||
    components.some((component) => typeof component !== 'string' || !COMPONENT.test(component)) ||
    new Set(components).size !== components.length
  )
    throw new KiError('[skills.ki-work-roadmap].components must list unique lowercase kebab-case names', 2)
  return new Set(components as string[])
}

/** An issuing-area code follows the Decision Record scope-segment grammar: it may lead with a digit but contains a letter. */
const AREA = /^[A-Z0-9]*[A-Z][A-Z0-9]*$/

const AREAS_ERROR = '[skills.ki-work-roadmap].areas must map uppercase area codes to titles'

/** Reads the fixed issuing areas in either declared form: the map from code to title, or the legacy bare list. */
const declaredAreas = (
  configuration: Readonly<Record<string, unknown>> | undefined
): ReadonlyMap<string, string | undefined> => {
  const areas = configuration?.['areas']
  if (areas === undefined) return new Map()
  const entries: readonly (readonly [unknown, unknown])[] | undefined = Array.isArray(areas)
    ? areas.map((code) => [code, undefined])
    : typeof areas === 'object' && areas !== null
      ? Object.entries(areas)
      : undefined
  if (
    !entries ||
    entries.some(
      ([code, title]) => typeof code !== 'string' || !AREA.test(code) || !['string', 'undefined'].includes(typeof title)
    ) ||
    new Set(entries.map(([code]) => code)).size !== entries.length
  )
    throw new KiError(AREAS_ERROR, 2)
  return new Map(entries as readonly (readonly [string, string | undefined])[])
}

const isDeclaredAdapter = (value: unknown): value is DeclaredAdapter =>
  typeof value === 'string' && Object.hasOwn(adapterRequirements, value)

/** Whether the declaration carries what the adapter requires: the roadmap table, or a Linear team on ki-work itself. */
const declaresAdapter = (
  adapter: DeclaredAdapter,
  skills: readonly DeclaredSkill[],
  work: Readonly<Record<string, unknown>>
): boolean => {
  if (adapter === 'roadmap') return skills.some(({ name }) => name === 'ki-work-roadmap')
  const team = work['linear_team']
  return typeof team === 'string' && team.length > 0
}

/**
 * Resolves the local roadmap only from the declared `[skills.ki-work]` adapter and what that adapter requires; it never
 * infers one from a directory. Returns undefined when no adapter is declared or the declared adapter keeps work remotely.
 */
export const readDeclaredPlanningSource = async (
  configuration: string
): Promise<RepositoryPlanningSource | undefined> => {
  const declaration = await readRepositoryDeclaration(configuration)
  const work = declaration.skills.find((skill) => skill.name === 'ki-work')
  if (!work) return undefined
  const adapter = work.configuration['adapter']
  if (typeof adapter === 'string' && Object.hasOwn(RETIRED_ADAPTERS, adapter))
    throw new KiError(`[skills.ki-work].adapter = "${adapter}" is no longer supported: ${RETIRED_ADAPTERS[adapter]}`, 2)
  if (!isDeclaredAdapter(adapter))
    throw new KiError(
      `[skills.ki-work].adapter must be one of ${Object.keys(adapterRequirements)
        .map((name) => `"${name}"`)
        .join(', ')}`,
      2
    )
  const kind = declaredRepositoryKind(declaration)
  if (!declaresAdapter(adapter, declaration.skills, work.configuration))
    throw new KiError(`[skills.ki-work].adapter = "${adapter}" requires ${adapterRequirements[adapter]}`, 2)
  if (adapter !== 'roadmap') return undefined
  const roadmap = declaration.skills.find(({ name }) => name === 'ki-work-roadmap')?.configuration
  return {
    adapter,
    kind,
    directory: WORK_ITEM_DIRECTORY,
    repositoryCode: declaration.skills.find(({ name }) => name === 'ki-repo')?.configuration['repo_code'] as
      | string
      | undefined,
    components: declaredComponents(roadmap),
    areas: declaredAreas(roadmap)
  }
}

/** Resolves the declared local roadmap for an operation that cannot proceed without one. */
export const readRepositoryPlanningSource = async (configuration: string): Promise<RepositoryPlanningSource> => {
  const planning = await readDeclaredPlanningSource(configuration)
  if (!planning) throw new KiError(`repository ${dirname(configuration)} declares no local roadmap adapter`, 2)
  return planning
}
