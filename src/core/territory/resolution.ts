import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { backpackSpellings } from '../backpack/index.ts'
import { DEFAULT_BACKPACK, REPOSITORY_DECLARATION_FILE } from '../configuration/index.ts'
import { KiError } from '../errors.ts'
import { targetFromDirectory } from '../repository/location.ts'
import { type LocalRegistryEntry, requiredLocalRegistry } from '../storage/index.ts'
import { claimedRepository, type TerritoryDeclaration, territoryDeclarationFrom } from './declaration.ts'
import { matchesDirectoryName, validateFilters } from './filters.ts'
import { readTerritoryRanking } from './ranking.ts'
import { readRegisterRanking } from './register.ts'
import type { TerritoryAbsence, TerritoryMember, TerritoryProfile } from './types.ts'

export interface TerritorySelection {
  readonly territory?: string
  readonly estate?: boolean
  readonly principals?: boolean
  readonly filters: readonly string[]
  /** Report members that cannot be resolved on the profile instead of failing; for roots, show and audit only. */
  readonly absent?: 'report'
}
/** Where selection reads the local registry and the territory ranking. */
export interface TerritoryDirectories {
  readonly state: string
  readonly configuration: string
  /**
   * Finds the Cairn store clone whose territory register ranks territories, read only when a
   * selection is ranked; without one, or with no register in it, the configuration ranking applies.
   */
  readonly store: () => Promise<string | undefined>
}
/** Receives a diagnostic that does not stop the selection. */
export type TerritoryWarning = (message: string) => void
interface Capital {
  readonly entry: LocalRegistryEntry
  readonly declaration: TerritoryDeclaration & { readonly territory: NonNullable<TerritoryDeclaration['territory']> }
  readonly handle: string
}
const declarationAt = async (entry: LocalRegistryEntry): Promise<TerritoryDeclaration> => {
  const path = join(entry.path, REPOSITORY_DECLARATION_FILE)
  let document: Record<string, unknown>
  try {
    document = parse(await readFile(path, 'utf8'))
  } catch {
    throw new KiError(`${entry.key}: ${path} must be available and valid TOML`, 2)
  }
  const declaration = territoryDeclarationFrom(document, path)
  if (declaration.repository !== entry.repository)
    throw new KiError(
      `${entry.key}: checkout identity ${declaration.repository} differs from registered ${entry.repository}`,
      2
    )
  return declaration
}
/** Discover Capital declarations without requiring unrelated registered checkouts to be available. */
const capitals = async (entries: readonly LocalRegistryEntry[]): Promise<readonly Capital[]> => {
  const found: Capital[] = []
  for (const entry of entries) {
    let document: Record<string, unknown>
    try {
      document = parse(await readFile(join(entry.path, REPOSITORY_DECLARATION_FILE), 'utf8'))
    } catch {
      continue
    }
    const skills = document['skills'] as Record<string, unknown> | undefined
    const repo = skills?.['ki-repo'] as Record<string, unknown> | undefined
    if (!repo || (repo['capital'] !== entry.repository && repo['repository'] !== repo['capital'])) continue
    const declaration = await declarationAt(entry)
    const territory = declaration.territory as NonNullable<TerritoryDeclaration['territory']>
    found.push({ entry, declaration: { ...declaration, territory }, handle: territory.prefix ?? entry.key })
  }
  const handles = new Set<string>()
  for (const capital of found) {
    if (handles.has(capital.handle))
      throw new KiError(`territory handle ${capital.handle} is declared more than once`, 2)
    handles.add(capital.handle)
  }
  // Handles and declared aliases share one selector namespace; any collision fails before selection.
  const selectors = new Map(found.map((capital) => [capital.handle, capital]))
  for (const capital of found)
    for (const alias of capital.declaration.territory.aliases) {
      const owner = selectors.get(alias)
      if (owner)
        throw new KiError(
          `territory alias ${alias} of ${capital.handle} collides with ${owner.handle === alias ? 'the handle' : 'an alias'} of ${owner.handle}`,
          2
        )
      selectors.set(alias, capital)
    }
  return found.sort((left, right) => left.handle.localeCompare(right.handle, 'en'))
}
/** The Capital a handle or declared alias selects. */
const selectedCapital = (found: readonly Capital[], selector: string): Capital => {
  const capital = found.find(
    (candidate) => candidate.handle === selector || candidate.declaration.territory.aliases.includes(selector)
  )
  if (!capital) throw new KiError(`territory ${selector} is not declared by a registered Capital`, 2)
  return capital
}
export const resolveTerritoryCapital = async (stateDirectory: string, handle: string): Promise<LocalRegistryEntry> =>
  selectedCapital(await capitals(await requiredLocalRegistry(stateDirectory)), handle).entry
/**
 * Ranked handles lead in ranking order. The rest follow the derived order: the Capital whose
 * territory holds the canonical KI Backpack, then territory name, then handle.
 */
const SYSTEM_BACKPACK = backpackSpellings(DEFAULT_BACKPACK).map((spelling) => `https://github.com/${spelling}`)
const territoryOrder = (found: readonly Capital[], ranking: readonly string[]): readonly Capital[] => {
  const position = (capital: Capital): number => {
    const index = ranking.indexOf(capital.handle)
    return index < 0 ? ranking.length : index
  }
  return [...found].sort(
    (left, right) =>
      position(left) - position(right) ||
      Number(!left.declaration.territory.members.some((member) => SYSTEM_BACKPACK.includes(member))) -
        Number(!right.declaration.territory.members.some((member) => SYSTEM_BACKPACK.includes(member))) ||
      left.declaration.territory.name.localeCompare(right.declaration.territory.name, 'en') ||
      left.handle.localeCompare(right.handle, 'en')
  )
}
/**
 * Capitals in ranked order. The store's register ranks first (TERRITORY-RANK a); the configuration
 * ranking, still validated, ranks the territories the register does not, after it. A ranked handle
 * no registered Capital declares is a warning, never a failure, for the configuration only: the
 * register lists every territory, including those whose Capital this machine does not hold.
 */
const rankedCapitals = async (
  entries: readonly LocalRegistryEntry[],
  directories: TerritoryDirectories,
  warn?: TerritoryWarning
): Promise<{ readonly ordered: readonly Capital[]; readonly ranking: readonly string[] }> => {
  const configured = await readTerritoryRanking(directories.configuration)
  const found = await capitals(entries)
  for (const handle of configured)
    if (!found.some((capital) => capital.handle === handle))
      warn?.(`territory ranking names ${handle}, which no registered Capital declares`)
  const store = await directories.store()
  const registered = (store === undefined ? undefined : await readRegisterRanking(store, warn)) ?? []
  const ranking = [...registered, ...configured.filter((handle) => !registered.includes(handle))]
  return { ordered: territoryOrder(found, ranking), ranking }
}
/** The identity a checkout's `.ki.toml` claims, or undefined where it has none readable. */
const claimAt = async (path: string): Promise<string | undefined> => {
  try {
    return claimedRepository(parse(await readFile(join(path, REPOSITORY_DECLARATION_FILE), 'utf8')))
  } catch {
    return undefined
  }
}
/** A selected member's checkout, held to its registered identity and, in a territory, to its Capital. */
const memberOf = async (entry: LocalRegistryEntry, capital: Capital | undefined): Promise<TerritoryMember> => {
  const member = await memberAt(entry, entry === capital?.entry ? 'owner' : 'member')
  const declaration = await declarationAt(entry)
  if (capital && declaration.capital !== capital.entry.repository)
    throw new KiError(
      `${entry.key}: declared Capital ${declaration.capital} differs from territory ${capital.handle}`,
      2
    )
  return member
}
/** Why a registered member's checkout cannot be used, read from what failed when it was resolved. */
const absenceOf = async (
  entry: LocalRegistryEntry,
  capital: Capital | undefined,
  error: unknown
): Promise<TerritoryAbsence> => {
  const held = { identity: entry.repository, key: entry.key, path: entry.path }
  if (!(await stat(entry.path).catch(() => undefined))?.isDirectory()) return { ...held, condition: 'missing' }
  const claim = await claimAt(entry.path)
  if (claim && claim !== entry.repository) return { ...held, condition: 'renamed', declared: claim }
  const declared = await declarationAt(entry).then(
    (declaration) => declaration.capital,
    () => undefined
  )
  if (capital && declared && declared !== capital.entry.repository) return { ...held, condition: 'elsewhere', declared }
  return { ...held, condition: 'unreadable', reason: (error as Error).message }
}
/** An unregistered member, or the registered checkout that now declares it under the name the registry still gives. */
const unregisteredAbsence = async (
  identity: string,
  entries: readonly LocalRegistryEntry[]
): Promise<TerritoryAbsence> => {
  for (const entry of entries)
    if ((await claimAt(entry.path)) === identity)
      return { identity, condition: 'renamed', key: entry.key, path: entry.path, declared: entry.repository }
  return { identity, condition: 'unregistered' }
}
const memberAt = async (entry: LocalRegistryEntry, kind: TerritoryMember['kind']): Promise<TerritoryMember> => {
  const target = await targetFromDirectory(
    entry.path,
    `${entry.key}: selected root must be an existing physical directory`,
    `${entry.key}: ${join(entry.path, REPOSITORY_DECLARATION_FILE)} is absent; run ki repo init there, or ki registry remove ${entry.key}`
  )
  return { key: entry.key, repository: entry.repository, root: target.root, kind }
}
/** An empty selection, with where to compare the selectors. */
export const noRepositoriesMatched = (): KiError =>
  new KiError(
    'repository selection matched no repositories',
    2,
    'compare --repo, --territory and --filter with the repositories ki registry list shows'
  )

const resolvePrincipals = async (
  ordered: readonly Capital[],
  filters: readonly string[]
): Promise<TerritoryProfile> => {
  const selected = ordered.filter((capital) => matchesDirectoryName(capital.entry.path, filters))
  if (!selected.length) throw noRepositoriesMatched()
  const members: TerritoryMember[] = []
  for (const capital of selected) members.push(await memberAt(capital.entry, 'owner'))
  return { id: 'principals', title: 'Territory Capitals', members, roots: members, system: true }
}
export const resolveTerritory = async (
  directories: TerritoryDirectories,
  selection: TerritorySelection,
  warn?: TerritoryWarning
): Promise<TerritoryProfile> => {
  if (
    Number(selection.territory !== undefined) +
      Number(Boolean(selection.estate)) +
      Number(Boolean(selection.principals)) !==
    1
  )
    throw new KiError('select exactly one of --territory, --estate, or --principals', 2)
  const { filters } = selection
  validateFilters(filters)
  const entries = await requiredLocalRegistry(directories.state)
  // The ranking orders territories, so a single territory neither reads nor reports it.
  const { ordered, ranking } =
    selection.territory === undefined
      ? await rankedCapitals(entries, directories, warn)
      : { ordered: await capitals(entries), ranking: [] }
  if (selection.principals) return resolvePrincipals(ordered, filters)
  const capital = selection.territory === undefined ? undefined : selectedCapital(ordered, selection.territory)
  const identities = capital?.declaration.territory.members ?? entries.map((entry) => entry.repository)
  // Registration completeness is authoritative before a basename filter can exclude anything,
  // unless the caller reports the members it cannot resolve itself.
  const report = selection.absent === 'report'
  const scoped: LocalRegistryEntry[] = []
  const unregistered: TerritoryAbsence[] = []
  for (const identity of identities) {
    const entry = entries.find((candidate) => candidate.repository === identity)
    if (entry) scoped.push(entry)
    else if (report) unregistered.push(await unregisteredAbsence(identity, entries))
    else throw new KiError(`territory ${capital?.handle} member ${identity} is not registered`, 2)
  }
  const selected = scoped.filter((entry) => matchesDirectoryName(entry.path, filters))
  const absent = unregistered.filter((absence) => matchesDirectoryName(absence.path ?? absence.identity, filters))
  if (!selected.length && !absent.length) throw noRepositoriesMatched()
  const members: TerritoryMember[] = []
  for (const entry of selected)
    try {
      members.push(await memberOf(entry, capital))
    } catch (error) {
      if (!report) throw error
      absent.push(await absenceOf(entry, capital, error))
    }
  absent.sort((left, right) => (left.identity < right.identity ? -1 : 1))
  const missing = absent.filter((absence) => absence.condition === 'unregistered').map((absence) => absence.identity)
  // Estate roots follow the ranked territory declaring them, earliest rank first; unranked roots keep
  // code-point order after them. Each root's checkout identity was verified, so no two roots are equal.
  const rank = new Map<string, number>()
  for (const owner of [...ordered].reverse()) {
    const index = ranking.indexOf(owner.handle)
    if (index >= 0) for (const identity of owner.declaration.territory.members) rank.set(identity, index)
  }
  const position = (member: TerritoryMember): number => rank.get(member.repository) ?? ranking.length
  members.sort((left, right) => position(left) - position(right) || (left.root < right.root ? -1 : 1))
  return {
    id: capital?.handle ?? 'estate',
    title: capital?.declaration.territory.name ?? 'Registered estate',
    ...(capital
      ? {
          home: {
            key: capital.entry.key,
            repository: capital.entry.repository,
            root: capital.entry.path,
            kind: 'owner' as const
          }
        }
      : {}),
    members,
    roots: members,
    system: !capital,
    ...(missing.length ? { unregistered: missing } : {}),
    ...(absent.length ? { absent } : {})
  }
}
export const listTerritories = async (
  directories: TerritoryDirectories,
  warn?: TerritoryWarning
): Promise<
  readonly {
    readonly handle: string
    readonly name: string
    readonly capital: LocalRegistryEntry
    readonly members: number
  }[]
> =>
  (await rankedCapitals(await requiredLocalRegistry(directories.state), directories, warn)).ordered.map((entry) => ({
    handle: entry.handle,
    name: entry.declaration.territory.name,
    capital: entry.entry,
    members: entry.declaration.territory.members.length
  }))
