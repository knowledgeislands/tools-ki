import { lstat, mkdir, readFile, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { parse } from 'smol-toml'
import { KiError } from '../errors.ts'
import { prepareWrites, publishWrites } from '../filesystem/index.ts'

const REGISTRY_FILE = 'registry.toml'
const REPOSITORY = /^https:\/\/github\.com\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/
const KEY = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/

export interface LocalRegistryEntry {
  readonly key: string
  /** The canonical GitHub identity; for a local-only repository the internal placeholder `local-only:<key>`, never written. */
  readonly repository: string
  /** Marks a repository kept on this machine only: no remote is assumed, checked, added or published. */
  readonly localOnly?: true
  readonly path: string
  readonly stores?: LocalRepositoryStores
  /** External store roles this host deliberately does without. */
  readonly absentStores?: readonly ExternalRegistryStoreRole[]
  readonly searchBoundary?: string
}

export type ExternalRegistryStoreRole = keyof LocalRepositoryStores

const EXTERNAL_ROLES: readonly ExternalRegistryStoreRole[] = ['sources', 'legacy']

const absentStoreErrors = (key: string, absent: unknown, stores: unknown): readonly string[] => {
  if (absent === undefined) return []
  if (!Array.isArray(absent) || !absent.length)
    return [`repositories.${key}.absent_stores must be a non-empty array of store roles`]
  const errors: string[] = []
  for (const role of absent)
    if (!(EXTERNAL_ROLES as readonly unknown[]).includes(role))
      errors.push(`repositories.${key}.absent_stores has unknown role ${role}`)
    else if (isRecord(stores) && stores[role] !== undefined)
      errors.push(`repositories.${key} ${role} store cannot be both bound and absent`)
  if (new Set(absent).size !== absent.length) errors.push(`repositories.${key}.absent_stores repeats a role`)
  return errors
}

export interface LocalRepositoryStores {
  readonly sources?: string
  readonly legacy?: string
}

export interface LocalRegistryInspection {
  readonly path: string
  readonly state: 'missing' | 'valid' | 'invalid'
  readonly repositories: readonly LocalRegistryEntry[]
  readonly errors: readonly string[]
}

export type LocalRegistryRemovalSelector =
  | { readonly kind: 'key'; readonly value: string }
  | { readonly kind: 'path'; readonly value: string }

export interface LocalRegistryRemoval {
  readonly removed: LocalRegistryEntry
  readonly write: {
    readonly path: string
    readonly content: string
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const localRegistryPath = (stateDirectory: string): string => join(stateDirectory, REGISTRY_FILE)

/** The registry refusal, naming the file to correct and the command that confirms it reads again. */
export const invalidRegistryError = (stateDirectory: string, errors: readonly string[]): KiError =>
  new KiError(
    `local KI repository registry is invalid: ${errors.join('; ')}`,
    1,
    `correct ${localRegistryPath(stateDirectory)}, then run ki registry list`
  )

const invalid = (path: string, errors: readonly string[]): LocalRegistryInspection => ({
  path,
  state: 'invalid',
  repositories: [],
  errors
})

const validKey = (value: unknown): value is string => typeof value === 'string' && KEY.test(value)

const validBoundary = (value: unknown): value is string => validKey(value) && value.length <= 128

export const canonicalRepositoryIdentity = (value: unknown): value is string =>
  typeof value === 'string' && REPOSITORY.test(value)

export const inspectLocalRegistry = async (stateDirectory: string): Promise<LocalRegistryInspection> => {
  const path = localRegistryPath(stateDirectory)
  const state = await lstat(path).catch(() => undefined)
  if (!state) return { path, state: 'missing', repositories: [], errors: [] }
  if (!state.isFile() || state.isSymbolicLink()) return invalid(path, ['registry must be a regular file'])
  let parsed: unknown
  try {
    parsed = parse(await readFile(path, 'utf8'))
  } catch {
    return invalid(path, ['registry must be valid TOML'])
  }
  // TOML documents parse as tables; this guards a future parser change only.
  /* v8 ignore next */
  if (!isRecord(parsed)) return invalid(path, ['registry must be a TOML table'])
  const errors: string[] = []
  for (const key of Object.keys(parsed))
    if (!['schema', 'repositories'].includes(key)) errors.push(`unrecognised key ${key}`)
  if (parsed['schema'] !== 1) errors.push('schema must equal 1')
  const entries = parsed['repositories']
  if (!isRecord(entries)) errors.push('repositories must be a table of keyed repository records')
  const repositories: LocalRegistryEntry[] = []
  if (isRecord(entries)) {
    for (const [key, entry] of Object.entries(entries)) {
      if (!isRecord(entry)) {
        errors.push(`repositories.${key} must be a table`)
        continue
      }
      for (const field of Object.keys(entry))
        if (!['repository', 'local_only', 'path', 'stores', 'absent_stores', 'search_boundary'].includes(field))
          errors.push(`repositories.${key} has unrecognised key ${field}`)
      if (!validKey(key)) errors.push(`repositories.${key} key must be a stable local repository name`)
      const localOnly = entry['local_only']
      if (localOnly !== undefined && localOnly !== true) errors.push(`repositories.${key}.local_only must be true`)
      if (localOnly === true && entry['repository'] !== undefined)
        errors.push(`repositories.${key} is local_only and must not declare a repository`)
      else if (localOnly !== true && !canonicalRepositoryIdentity(entry['repository']))
        errors.push(`repositories.${key} repository must be a canonical HTTPS GitHub repository`)
      if (typeof entry['path'] !== 'string' || !isAbsolute(entry['path']))
        errors.push(`repositories.${key} path must be an absolute path`)
      const boundary = entry['search_boundary']
      if (boundary !== undefined && !validBoundary(boundary))
        errors.push(`repositories.${key}.search_boundary must be a safe boundary ID`)
      const stores = entry['stores']
      if (stores !== undefined && !isRecord(stores)) errors.push(`repositories.${key}.stores must be a table`)
      if (isRecord(stores)) {
        for (const field of Object.keys(stores))
          if (!['sources', 'legacy'].includes(field))
            errors.push(`repositories.${key}.stores has unrecognised key ${field}`)
        for (const role of ['sources', 'legacy'] as const)
          if (stores[role] !== undefined && (typeof stores[role] !== 'string' || !isAbsolute(stores[role])))
            errors.push(`repositories.${key}.stores.${role} must be an absolute path`)
        if (!Object.keys(stores).length) errors.push(`repositories.${key}.stores must not be empty`)
      }
      const absent = entry['absent_stores']
      const absentErrors = absentStoreErrors(key, absent, stores)
      errors.push(...absentErrors)
      if (
        !absentErrors.length &&
        validKey(key) &&
        (localOnly === true ? entry['repository'] === undefined : canonicalRepositoryIdentity(entry['repository'])) &&
        typeof entry['path'] === 'string' &&
        isAbsolute(entry['path']) &&
        (stores === undefined ||
          (isRecord(stores) &&
            Object.keys(stores).length > 0 &&
            Object.keys(stores).every(
              (role) =>
                (role === 'sources' || role === 'legacy') &&
                typeof stores[role] === 'string' &&
                isAbsolute(stores[role] as string)
            )))
      )
        repositories.push({
          key,
          ...(localOnly === true
            ? { localOnly: true as const, repository: `${LOCAL_ONLY_PREFIX}${key}` }
            : { repository: entry['repository'] as string }),
          path: entry['path'],
          ...(validBoundary(boundary) ? { searchBoundary: boundary } : {}),
          ...(Array.isArray(absent) ? { absentStores: absent as ExternalRegistryStoreRole[] } : {}),
          ...(isRecord(stores)
            ? {
                stores: {
                  ...(typeof stores['sources'] === 'string' ? { sources: stores['sources'] } : {}),
                  ...(typeof stores['legacy'] === 'string' ? { legacy: stores['legacy'] } : {})
                }
              }
            : {})
        })
    }
  }
  const boundaries = repositories.flatMap((entry) => (entry.searchBoundary ? [entry.searchBoundary] : []))
  if (new Set(boundaries).size !== boundaries.length) errors.push('repositories repeats a search_boundary')
  for (const field of ['repository', 'path'] as const) {
    const values = repositories
      .filter((repository) => !repository.localOnly || field === 'path')
      .map((repository) => repository[field])
    if (new Set(values).size !== values.length) errors.push(`repositories repeats a ${field}`)
  }
  return errors.length
    ? invalid(path, errors)
    : {
        path,
        state: 'valid',
        repositories: repositories.sort((left, right) => left.key.localeCompare(right.key, 'en')),
        errors: []
      }
}

/** Every registered repository, local-only ones included: for path inventory only. */
export const requiredLocalRegistryWithLocalOnly = async (
  stateDirectory: string
): Promise<readonly LocalRegistryEntry[]> => {
  const inspection = await inspectLocalRegistry(stateDirectory)
  if (inspection.state === 'invalid') throw invalidRegistryError(stateDirectory, inspection.errors)
  return inspection.repositories
}

/** The registered repositories that have a GitHub remote; local-only ones are skipped by every check that assumes one. */
export const requiredLocalRegistry = async (stateDirectory: string): Promise<readonly LocalRegistryEntry[]> =>
  remoteRegistryEntries(await requiredLocalRegistryWithLocalOnly(stateDirectory))

const LOCAL_ONLY_PREFIX = 'local-only:'

/** Registered repositories that have a GitHub remote; the local-only ones are skipped by every remote-assuming check. */
export const remoteRegistryEntries = (entries: readonly LocalRegistryEntry[]): readonly LocalRegistryEntry[] =>
  entries.filter((entry) => !entry.localOnly)

/** The registered repository an id such as `personal/chezmoi` names; the ids that name none or several fail with their next step. */
export const resolveRegisteredRepository = (
  entries: readonly LocalRegistryEntry[],
  id: string,
  stateDirectory: string
): LocalRegistryEntry => {
  // The last segment names the repository, so an owner or territory qualifier never changes the answer.
  const name = id.split('/').pop() as string
  if (!name) throw new KiError(`repository name ${JSON.stringify(id)} has no final segment`, 2)
  const byKey = entries.find((entry) => entry.key === name)
  if (byKey) return byKey
  // A key can differ from the repository's GitHub name, so that name answers when no key does.
  const byName = entries.filter((entry) => !entry.localOnly && basename(entry.repository) === name)
  if (byName.length === 1) return byName[0] as LocalRegistryEntry
  if (byName.length > 1)
    throw new KiError(
      `repository name ${name} is ambiguous in the local KI repository registry: ${byName.map((entry) => `${entry.key} (${entry.path})`).join(', ')}`,
      1,
      `name the registered key instead, one of ${byName.map((entry) => entry.key).join(', ')}`
    )
  throw new KiError(
    `repository ${name} is not registered in the local KI repository registry`,
    1,
    `register it with ki registry add --repo <path>, or check the name against ${localRegistryPath(stateDirectory)}`
  )
}

export const registryEntry = (repository: string, identity: string | undefined): LocalRegistryEntry => {
  const key = basename(repository)
  if (!KEY.test(key)) throw new KiError(`repository root ${repository} has no valid local repository name`, 1)
  return identity === undefined
    ? { key, localOnly: true, repository: `${LOCAL_ONLY_PREFIX}${key}`, path: repository }
    : { key, repository: identity, path: repository }
}

export const renderLocalRegistry = (repositories: readonly LocalRegistryEntry[]): string =>
  [
    'schema = 1',
    ...(repositories.length ? [] : ['repositories = {}']),
    ...repositories
      .slice()
      .sort((left, right) => left.key.localeCompare(right.key, 'en'))
      .flatMap((repository) => [
        '',
        `[repositories.${JSON.stringify(repository.key)}]`,
        ...(repository.localOnly ? ['local_only = true'] : [`repository = ${JSON.stringify(repository.repository)}`]),
        `path = ${JSON.stringify(repository.path)}`,
        ...(repository.searchBoundary ? [`search_boundary = ${JSON.stringify(repository.searchBoundary)}`] : []),
        ...(repository.absentStores?.length
          ? [`absent_stores = [${repository.absentStores.map((role) => JSON.stringify(role)).join(', ')}]`]
          : []),
        ...(repository.stores
          ? [
              '',
              `[repositories.${JSON.stringify(repository.key)}.stores]`,
              ...(repository.stores.sources ? [`sources = ${JSON.stringify(repository.stores.sources)}`] : []),
              ...(repository.stores.legacy ? [`legacy = ${JSON.stringify(repository.stores.legacy)}`] : [])
            ]
          : [])
      ]),
    ''
  ].join('\n')

export const localRegistryRemoval = async (
  stateDirectory: string,
  selector: LocalRegistryRemovalSelector
): Promise<LocalRegistryRemoval> => {
  const inspection = await inspectLocalRegistry(stateDirectory)
  if (inspection.state === 'invalid') throw invalidRegistryError(stateDirectory, inspection.errors)
  if (selector.kind === 'key' && !validKey(selector.value))
    throw new KiError('registry key must be a stable local repository name', 2)
  const removed = inspection.repositories.find((repository) => repository[selector.kind] === selector.value)
  if (!removed) throw new KiError(`local KI repository registry has no ${selector.kind} ${selector.value}`, 2)
  return {
    removed,
    write: {
      path: REGISTRY_FILE,
      content: renderLocalRegistry(inspection.repositories.filter((repository) => repository !== removed))
    }
  }
}

export const localRegistryWrite = async (
  stateDirectory: string,
  entry: LocalRegistryEntry
): Promise<{ readonly path: string; readonly content: string; readonly create?: boolean } | undefined> =>
  localRegistryWriteMany(stateDirectory, [entry])

/** Validate a registry proposal in preview without materialising a missing XDG state directory. */
export const publishLocalRegistryProposal = async (
  stateDirectory: string,
  proposal: NonNullable<Awaited<ReturnType<typeof localRegistryWrite>>>,
  dryRun: boolean
): Promise<void> => {
  const state = await lstat(stateDirectory).catch(() => undefined)
  if (dryRun && !state) {
    await prepareWrites(stateDirectory, [proposal])
    return
  }
  if (!dryRun) await mkdir(stateDirectory, { recursive: true })
  const writes = await prepareWrites(await realpath(stateDirectory), [proposal])
  await publishWrites(writes, dryRun)
}

export const localRegistryWriteMany = async (
  stateDirectory: string,
  additions: readonly LocalRegistryEntry[]
): Promise<{ readonly path: string; readonly content: string; readonly create?: boolean } | undefined> => {
  const inspection = await inspectLocalRegistry(stateDirectory)
  if (inspection.state === 'invalid') throw invalidRegistryError(stateDirectory, inspection.errors)
  let repositories = inspection.repositories
  for (const entry of additions) {
    const sameIdentity = (candidate: LocalRegistryEntry): boolean =>
      entry.localOnly ? candidate.path === entry.path : candidate.repository === entry.repository
    const byIdentity = repositories.find(sameIdentity)
    if (byIdentity && (byIdentity.key !== entry.key || byIdentity.path !== entry.path))
      throw new KiError(`local KI repository registry key ${byIdentity.key} already identifies ${entry.repository}`, 1)
    const byKey = repositories.find((candidate) => candidate.key === entry.key)
    if (byKey && !sameIdentity(byKey))
      throw new KiError(
        `local KI repository registry key ${entry.key} already identifies ${byKey.localOnly ? 'a local-only repository' : byKey.repository}`,
        1
      )
    const byPath = repositories.find((candidate) => candidate.path === entry.path)
    if (byPath && !sameIdentity(byPath))
      throw new KiError(
        `local KI repository registry path ${entry.path} already identifies ${byPath.localOnly ? 'a local-only repository' : byPath.repository}`,
        1
      )
    repositories = byIdentity
      ? repositories.map((candidate) => (candidate === byIdentity ? entry : candidate))
      : [...repositories, entry]
  }
  const boundaries = repositories.flatMap((entry) => (entry.searchBoundary ? [entry.searchBoundary] : []))
  if (boundaries.some((boundary) => !validBoundary(boundary)) || new Set(boundaries).size !== boundaries.length)
    throw new KiError('search_boundary must be safe and unique per registered KB', 2)
  if (renderLocalRegistry(repositories) === renderLocalRegistry(inspection.repositories)) return undefined
  return { path: REGISTRY_FILE, content: renderLocalRegistry(repositories), create: inspection.state === 'missing' }
}

/**
 * Replace one exact registry entry, renaming its key when the replacement does, so a checkout
 * that moves or changes identity keeps one record.
 */
export const replaceLocalRegistryEntry = (
  repositories: readonly LocalRegistryEntry[],
  before: LocalRegistryEntry,
  after: LocalRegistryEntry
): readonly LocalRegistryEntry[] => {
  const current = repositories.find((entry) => entry.key === before.key)
  if (current?.repository !== before.repository || current.path !== before.path)
    throw new KiError(`local KI repository registry no longer holds ${before.key} at ${before.path}`, 1)
  const remaining = repositories.filter((entry) => entry !== current)
  for (const field of ['key', 'repository', 'path'] as const)
    if (remaining.some((entry) => entry[field] === after[field]))
      throw new KiError(`local KI repository registry already holds ${field} ${after[field]}`, 1)
  return [...remaining, after]
}

/** Publish one registry replacement against the current machine-local registry. */
export const publishLocalRegistryReplacement = async (
  stateDirectory: string,
  before: LocalRegistryEntry,
  after: LocalRegistryEntry
): Promise<void> => {
  const repositories = replaceLocalRegistryEntry(await requiredLocalRegistry(stateDirectory), before, after)
  await publishLocalRegistryProposal(
    stateDirectory,
    { path: REGISTRY_FILE, content: renderLocalRegistry(repositories) },
    false
  )
}
