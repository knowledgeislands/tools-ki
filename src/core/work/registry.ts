import { lstat, readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parse } from 'yaml'
import { REPOSITORY_DECLARATION_FILE, readRepositoryDeclaration } from '../configuration/index.ts'
import { inspectLocalRegistry } from '../storage/index.ts'
import { resolveTerritoryCapital } from '../territory/resolution.ts'
import { parseRegistryReference, type RegistryReference } from './items.ts'

/** A territory's Project registry: each Project's theme, and every declared theme. */
export interface ProjectRegistry {
  readonly root: string
  readonly projects: ReadonlyMap<string, string | undefined>
  /** Each registered Project's declared `lifecycle`, such as `active` or `paused`. */
  readonly lifecycles: ReadonlyMap<string, string>
  readonly themes: ReadonlySet<string>
  /** One line per retired registry position or field form, warned on and never read, naming its new home. */
  readonly legacy: readonly string[]
}

export type ProjectRegistryLookup = { readonly registry: ProjectRegistry } | { readonly unavailable: string }

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** A Capital's registry sits in its roadmap folder: one note per Project, one page per theme. */
const PROJECTS_DIRECTORY = 'docs/roadmap/projects'
const THEMES_DIRECTORY = 'docs/roadmap/themes'
/** The registry's retired homes in the retired `Streams/` zone, warned on and never read. */
const RETIRED_DIRECTORIES = [
  ['Streams/Projects', PROJECTS_DIRECTORY],
  ['Streams/Themes', THEMES_DIRECTORY]
] as const
/** The folder pages the registry folders opened on before every folder's page became `_index.md` (INDEX-PAGE). */
const RETIRED_FOLDER_PAGES: ReadonlySet<string> = new Set(['Projects.md', 'Themes.md'])

const declaredIdentity = async (root: string): Promise<{ repository?: unknown; capital?: unknown } | undefined> => {
  try {
    const declaration = await readRepositoryDeclaration(join(root, REPOSITORY_DECLARATION_FILE))
    return declaration.skills.find((skill) => skill.name === 'ki-repo')?.configuration
  } catch {
    return undefined
  }
}

/** A named territory's Capital checkout: the local registry entry under that key, when it declares itself a Capital. */
const territoryRoot = async (territory: string, stateDirectory: string): Promise<string | { unavailable: string }> => {
  try {
    return (await resolveTerritoryCapital(stateDirectory, territory)).path
  } catch (error) {
    return { unavailable: (error as Error).message }
  }
}

/** Finds the Capital checkout: the repository itself when it is the Capital, else its registered local checkout. */
export const capitalRoot = async (
  repository: string,
  stateDirectory: string
): Promise<string | { unavailable: string }> => {
  const own = await declaredIdentity(repository)
  const capital = own?.capital
  if (typeof capital !== 'string') return { unavailable: 'the repository declares no ki-repo capital' }
  if (own?.repository === capital) return repository
  const registry = await inspectLocalRegistry(stateDirectory)
  if (registry.state !== 'valid') return { unavailable: `the local ki registry ${registry.path} is ${registry.state}` }
  for (const entry of registry.repositories)
    if (
      !entry.localOnly &&
      entry.repository === capital &&
      (await declaredIdentity(entry.path))?.repository === capital
    )
      return entry.path
  return { unavailable: `no local checkout of the capital ${capital} is registered` }
}

/** A note's YAML front matter as a mapping, or undefined when it has none or it is not a mapping. */
export const noteFrontmatter = (text: string): Record<string, unknown> | undefined => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
  if (!match) return undefined
  try {
    const value: unknown = parse(match[1] as string)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

const isDirectory = async (path: string): Promise<boolean> =>
  (await lstat(path).catch(() => undefined))?.isDirectory() === true

interface RegistryNote {
  readonly name: string
  readonly values?: Record<string, unknown>
}

/**
 * Regular Markdown notes directly inside one registry folder, in name order, as name and frontmatter, and the
 * folders beside them, which are not read. The folder's own page, `_index.md`, and anything else leading with `_` is
 * not a registry note.
 */
const registryNotes = async (
  directory: string
): Promise<{ readonly notes: readonly RegistryNote[]; readonly folders: readonly string[] }> => {
  if (!(await isDirectory(directory))) return { notes: [], folders: [] }
  const entries = (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
    left.name.localeCompare(right.name)
  )
  const names = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('_'))
    .map(({ name }) => name)
  const notes = await Promise.all(
    names.map(async (name) => {
      const values = noteFrontmatter(await readFile(join(directory, name), 'utf8'))
      return { name, ...(values ? { values } : {}) }
    })
  )
  return { notes, folders: entries.filter((entry) => entry.isDirectory()).map(({ name }) => name) }
}

/**
 * Reads the Capital's `docs/roadmap/projects/` and `docs/roadmap/themes/` registry through runtime registry discovery.
 * Any missing step is returned as an unavailable reason for the caller to report as a warning; it never fails a
 * listing. The registry's retired positions, `Streams/Projects/` and `Streams/Themes/`, a `Projects.md` or `Themes.md`
 * folder page, and a note naming its slug without the `ki-` prefix, are warned on and never read.
 */
export const loadProjectRegistry = async (
  repository: string,
  stateDirectory: string
): Promise<ProjectRegistryLookup> => {
  const root = await capitalRoot(repository, stateDirectory)
  return typeof root === 'string' ? readRegistry(root) : root
}

/** Reads the registry of the territory whose Capital the local ki registry keys as `territory`, for qualified references. */
export const loadTerritoryRegistry = async (
  territory: string,
  stateDirectory: string
): Promise<ProjectRegistryLookup> => {
  const root = await territoryRoot(territory, stateDirectory)
  return typeof root === 'string' ? readRegistry(root) : root
}

/**
 * One registry folder's slugs, with a warning for each retired folder page, for the folders inside it, which once held
 * a Project's folder note, and for notes naming an unprefixed slug.
 */
const readRegistryFolder = async (
  root: string,
  directory: string,
  legacy: string[]
): Promise<readonly { readonly slug: string; readonly values: Record<string, unknown> }[]> => {
  const { notes, folders } = await registryNotes(join(root, directory))
  if (folders.length)
    legacy.push(
      `${directory}/ ${folders.map((name) => `${name}/`).join(', ')} not read; each entry is one note, ${directory}/<slug>.md`
    )
  for (const { name } of notes)
    if (RETIRED_FOLDER_PAGES.has(name))
      legacy.push(`${directory}/${name} is a retired folder page; a folder opens on _index.md`)
  const unprefixed = notes.filter(({ values }) => values?.['ki-slug'] === undefined && values?.['slug'] !== undefined)
  if (unprefixed.length)
    legacy.push(
      `${directory}/ ${unprefixed.map(({ name }) => name).join(', ')} name slug without the ki- prefix, not read; fields are ki- and kebab case`
    )
  return notes.flatMap(({ name, values }) => {
    const slug = RETIRED_FOLDER_PAGES.has(name) ? undefined : values?.['ki-slug']
    return values && typeof slug === 'string' && SLUG.test(slug) ? [{ slug, values }] : []
  })
}

const readRegistry = async (root: string): Promise<ProjectRegistryLookup> => {
  const retired = (
    await Promise.all(
      RETIRED_DIRECTORIES.map(async ([from, to]) =>
        (await isDirectory(join(root, from))) ? [`${from}/ is retired and not read; the registry sits in ${to}/`] : []
      )
    )
  ).flat()
  if (!(await isDirectory(join(root, PROJECTS_DIRECTORY))) && !(await isDirectory(join(root, THEMES_DIRECTORY))))
    return {
      unavailable: `the capital has no ${PROJECTS_DIRECTORY}/ or ${THEMES_DIRECTORY}/ registry${retired.length ? '; its Streams/ registry is retired and not read' : ''}`
    }
  const projects = new Map<string, string | undefined>()
  const lifecycles = new Map<string, string>()
  const themes = new Set<string>()
  const legacy: string[] = [...retired]
  for (const { slug, values } of await readRegistryFolder(root, PROJECTS_DIRECTORY, legacy)) {
    const theme = typeof values['ki-theme'] === 'string' ? values['ki-theme'] : undefined
    projects.set(slug, theme)
    if (typeof values['ki-lifecycle'] === 'string') lifecycles.set(slug, values['ki-lifecycle'])
    if (theme) themes.add(theme)
  }
  for (const { slug } of await readRegistryFolder(root, THEMES_DIRECTORY, legacy)) themes.add(slug)
  return { registry: { root, projects, lifecycles, themes, legacy } }
}

export type RoadmapGrouping = 'project' | 'theme' | 'area'

/** Records with no resolvable Project or theme group here explicitly rather than disappearing. */
export const UNASSIGNED_GROUP = 'unassigned'

/**
 * A grouped slug's registry identity, so that listings across repositories merge one Project or theme however
 * each record spells it: `territory` is the territory's registry root, `?<name>` for a qualifier whose registry is
 * unreadable, or empty when the repository's own registry is unreadable.
 */
export interface GroupReference {
  readonly territory: string
  /** The qualifier that names the territory when a listing must disambiguate the slug. */
  readonly name?: string
  readonly slug: string
}

export interface WorkItemGroup {
  /** The label within the record's own repository: qualified only when the territory is not the repository's own. */
  readonly group: string
  readonly reference?: GroupReference
  /** The grouped Project's registry `lifecycle`, for Project groups. */
  readonly lifecycle?: string
  readonly warning?: string
}

/** The registry for a reference's territory, `undefined` for the own territory; absent when it cannot be read. */
export type TerritoryRegistries = (territory: string | undefined) => ProjectRegistry | undefined

/**
 * Groups one record by Project, or by theme derived from its Project through the registry, with a projectless
 * record under its direct `theme`. A qualified reference resolves in its named territory and keeps its qualifier
 * unless that territory is the repository's own. Unknown slugs and registry contradictions are warnings, never failures.
 */
export const workItemGroup = (
  item: { readonly project?: string; readonly theme?: string },
  by: RoadmapGrouping,
  registries: TerritoryRegistries
): WorkItemGroup => {
  const own = registries(undefined)
  const located = (reference: RegistryReference, registry: ProjectRegistry | undefined): WorkItemGroup => {
    const foreign = reference.territory !== undefined && !(registry && registry.root === own?.root)
    const name = reference.territory ?? (registry ? basename(registry.root) : undefined)
    return {
      group: foreign ? `${reference.territory}/${reference.slug}` : reference.slug,
      reference: {
        territory: registry?.root ?? (reference.territory === undefined ? '' : `?${reference.territory}`),
        ...(name ? { name } : {}),
        slug: reference.slug
      }
    }
  }
  const project = item.project === undefined ? undefined : (parseRegistryReference(item.project) as RegistryReference)
  const theme = item.theme === undefined ? undefined : (parseRegistryReference(item.theme) as RegistryReference)
  const projectRegistry = project && registries(project.territory)
  const themeRegistry = theme && registries(theme.territory)
  const unknownProject =
    project && projectRegistry && !projectRegistry.projects.has(project.slug)
      ? `project ${item.project} is not in the registry`
      : undefined
  if (by === 'project') {
    if (!project) return { group: UNASSIGNED_GROUP }
    const lifecycle = projectRegistry?.lifecycles.get(project.slug)
    return {
      ...located(project, projectRegistry),
      ...(lifecycle ? { lifecycle } : {}),
      ...(unknownProject ? { warning: unknownProject } : {})
    }
  }
  if (project && projectRegistry?.projects.has(project.slug)) {
    const registered = projectRegistry.projects.get(project.slug)
    if (!registered) return { group: UNASSIGNED_GROUP, warning: `project ${item.project} names no theme` }
    const group = located(
      { ...(project.territory ? { territory: project.territory } : {}), slug: registered },
      projectRegistry
    )
    return theme && themeRegistry && (theme.slug !== registered || themeRegistry.root !== projectRegistry.root)
      ? { ...group, warning: `theme ${item.theme} contradicts project ${item.project} in ${group.group}` }
      : group
  }
  const themeGroup = theme ? located(theme, themeRegistry) : { group: UNASSIGNED_GROUP }
  if (unknownProject) return { ...themeGroup, warning: unknownProject }
  if (project && !theme) return { group: UNASSIGNED_GROUP }
  const warning =
    theme && themeRegistry && !themeRegistry.themes.has(theme.slug)
      ? `theme ${item.theme} is not in the registry`
      : undefined
  return { ...themeGroup, ...(warning ? { warning } : {}) }
}
