import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { parse } from 'smol-toml'
import { backpackIdentifier } from '../backpack/identity.ts'
import { type SupportedRuntime, supportedRuntimes } from '../backpack/inspection.ts'
import { KiError } from '../errors.ts'
import { notice } from '../notices.ts'
import { canonicalRepositoryIdentity } from '../storage/local-registry.ts'

export const REPOSITORY_DECLARATION_FILE = '.ki.toml'
export const DEFAULT_BACKPACK = 'knowledgeislands/ki-agent-backpack'

/**
 * How a repository holds a declared skill: `current` links it from an installed backpack, and
 * `vendored` keeps a committed copy at `.agents/skills/<name>/` that ki leaves alone.
 */
export type DeclaredSkillMode = 'current' | 'vendored'

export interface DeclaredSkill {
  /** The skill's bare capability name under `[skills]`. */
  readonly key: string
  readonly name: string
  /** The skill's own table, without the host-owned `mode` and, for a vendored skill, `commit` keys. */
  readonly configuration: Readonly<Record<string, unknown>>
  /** Absent `mode` declares `current`. */
  readonly mode: DeclaredSkillMode
  /** The backpack commit a vendored copy was taken from, when the declaration records it. */
  readonly commit?: string
}

export interface RepositoryDeclaration {
  readonly backpacks: readonly string[]
  readonly skills: readonly DeclaredSkill[]
}

export interface DeclaredRepositoryMetadata {
  readonly repository: string
  readonly title: string
  readonly description: string
  readonly repoCode: string
  readonly visibility: 'public' | 'private'
}

/**
 * A Knowledge Base's store roles. `shared` names the partial knowledge base a host links into its zones: a role word,
 * never a path, bound by the host's own links rather than by ki (KIND-1).
 */
export type KnowledgeBaseStoreRole = 'notes' | 'shared' | 'sources' | 'legacy'

const KNOWLEDGE_BASE_STORE_ROLES: readonly KnowledgeBaseStoreRole[] = ['notes', 'shared', 'sources', 'legacy']

export interface RepositoryInitialisation {
  readonly title: string
  readonly description: string
  readonly repoCode: string
  readonly supportedRuntimes: readonly string[]
  readonly visibility: string
  readonly repository: string
  readonly capital: string
}

/** A plain table: a non-null, non-array object, as parsed TOML and JSON documents present one. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const initialisationField = (value: string | undefined, name: string): string => {
  if (!value?.trim()) throw new KiError(`ki repo init requires --${name}`, 2)
  return value
}

const CONFORMANCE_HEADER = [
  '# Knowledge Islands repository configuration.',
  '# Its presence declares conformance with the Knowledge Islands repository standard.'
] as const

const BANNER_RULE = `# ${'-'.repeat(77)}`

const banner = (name: string): readonly string[] => [BANNER_RULE, `# ${name}`, BANNER_RULE]

const multilineArray = (key: string, values: readonly string[]): readonly string[] => [
  `${key} = [`,
  ...values.map((value) => `  ${JSON.stringify(value)},`),
  ']'
]

export const renderRepositoryDeclaration = (initialisation: RepositoryInitialisation): string => {
  const title = initialisationField(initialisation.title, 'title')
  const description = initialisationField(initialisation.description, 'description')
  const repoCode = initialisationField(initialisation.repoCode, 'repo-code')
  const visibility = initialisationField(initialisation.visibility, 'visibility')
  const repository = initialisationField(initialisation.repository, 'repository')
  const capital = initialisationField(initialisation.capital, 'capital')
  if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(repoCode))
    throw new KiError('ki repo init --repo-code must be a stable uppercase identifier', 2)
  if (!initialisation.supportedRuntimes.length) throw new KiError('ki repo init requires at least one --runtime', 2)
  if (initialisation.supportedRuntimes.includes('codex'))
    throw new KiError('ki repo init --runtime codex is retired; use chatgpt-codex', 2)
  if (initialisation.supportedRuntimes.some((runtime) => !supportedRuntimes.includes(runtime as SupportedRuntime)))
    throw new KiError('ki repo init --runtime may contain only claude-code, claude-desktop, or chatgpt-codex', 2)
  if (new Set(initialisation.supportedRuntimes).size !== initialisation.supportedRuntimes.length)
    throw new KiError('ki repo init --runtime must not repeat a runtime', 2)
  if (visibility !== 'public' && visibility !== 'private')
    throw new KiError('ki repo init --visibility must be public or private', 2)
  if (!canonicalRepositoryIdentity(repository))
    throw new KiError('ki repo init --repository must be a canonical HTTPS GitHub repository', 2)
  if (!canonicalRepositoryIdentity(capital))
    throw new KiError('ki repo init --capital must be a canonical HTTPS GitHub repository', 2)
  // A Capital names itself and must list its territory's members, starting with itself.
  const territory =
    capital === repository
      ? [`territory_name = ${JSON.stringify(title)}`, ...multilineArray('territory_members', [repository])]
      : []
  // The ki-authoring TOML layout: the conformance header, neighbourhood banners, one blank line before every
  // table and banner, and every array written one element per line with a trailing comma.
  return [
    ...CONFORMANCE_HEADER,
    '',
    ...banner('Foundation'),
    '',
    '[repo]',
    ...multilineArray('backpacks', [DEFAULT_BACKPACK]),
    '',
    '[skills.ki-repo]',
    'repo_type = "project"',
    'primary_shape = "ki-repo-project"',
    `repository = ${JSON.stringify(repository)}`,
    `title = ${JSON.stringify(title)}`,
    `capital = ${JSON.stringify(capital)}`,
    `description = ${JSON.stringify(description)}`,
    `repo_code = ${JSON.stringify(repoCode)}`,
    ...multilineArray('supported_runtimes', initialisation.supportedRuntimes),
    `visibility = ${JSON.stringify(visibility)}`,
    ...territory,
    ''
  ].join('\n')
}

const backpackIdentifierPattern = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/
const skillName = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?-[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

const shapeError = (path: string, detail: string): KiError => new KiError(`${basename(path)} ${detail}`, 1)

/**
 * Retired skills, each with the skill that takes in its settings, or null where none does. A leftover table for one
 * is skipped only where no declared backpack provides the name (see resolveDeclaredSkills), so a backpack that still
 * ships a retired skill resolves it, settings and all, exactly as before; the host hands each skipped table and its
 * successor to the rubric, where ki-repo's STRUCT-2 names the table to remove.
 *
 * Retired on 22 November 2026: the shape skills went into ki-repo and ki-repo-tools (REPO-CORE a, REPO-OTHERS a);
 * three knowledge-base satellites went into ki-repo-kb, and ki-repo-kb-streams was split between ki-repo-kb,
 * ki-work-roadmap and ki-work (KB-FOLD b), its settings going to ki-repo-kb. ki-trades left with the trades area,
 * which no repository keeps (Repository shapes (11), TRADES-PARK b). The backpack skill merge (ki.guilds change 40)
 * folds the rest into their family leads; ki-repo-website-app, renamed ki-repo-website-interactive (WEBSITE-APP-NAME a),
 * follows that skill into ki-repo-website.
 */
export const RETIRED_SKILLS: Readonly<Record<string, string | null>> = {
  'ki-repo-project': 'ki-repo',
  'ki-repo-homebrew-tap': 'ki-repo-tools',
  'ki-repo-specifications': 'ki-repo',
  'ki-repo-kb-activities': 'ki-repo-kb',
  'ki-repo-kb-live-artifacts': 'ki-repo-kb',
  'ki-repo-kb-principal': 'ki-repo-kb',
  'ki-repo-kb-streams': 'ki-repo-kb',
  'ki-trades': null,
  'ki-env-binding-claude': 'ki-env-binding',
  'ki-env-binding-chatgpt': 'ki-env-binding',
  'ki-env-binding-chezmoi': 'ki-repo-dotfiles-chezmoi',
  'ki-env-housekeeping-claude': 'ki-env-housekeeping',
  'ki-env-housekeeping-chatgpt': 'ki-env-housekeeping',
  'ki-env-tokenomics-claude': 'ki-env-tokenomics',
  'ki-env-tokenomics-chatgpt': 'ki-env-tokenomics',
  'ki-subagents-claude': 'ki-subagents',
  'ki-subagents-chatgpt': 'ki-subagents',
  'ki-acquire-chatgpt': 'ki-acquire',
  'ki-acquire-granola': 'ki-acquire',
  'ki-work-linear': 'ki-work',
  'ki-work-recurring': 'ki-work',
  'ki-repo-website-app': 'ki-repo-website',
  'ki-repo-website-content': 'ki-repo-website',
  'ki-repo-website-interactive': 'ki-repo-website',
  'ki-design-inspiration': 'ki-design'
}

/** The `[repo]` key naming a repository's backpacks; it was `harnesses` until the rename of 14 November 2026. */
const REPOSITORY_BACKPACKS_KEY = 'backpacks'
const RETIRED_REPOSITORY_BACKPACKS_KEY = 'harnesses'

/** The warning for a declaration that still names its backpacks under the retired `[repo] harnesses` key. */
export const retiredRepositoryKeyNotice = (path: string): string =>
  `${path} uses the retired [repo] key harnesses; rename it to backpacks, or run ki repo repair`

const declaredBackpacks = (parsed: Record<string, unknown>, path: string): readonly string[] => {
  const repository = parsed['repo']
  if (!isRecord(repository)) throw shapeError(path, 'must declare [repo] with a backpacks array')
  const current = repository[REPOSITORY_BACKPACKS_KEY]
  const retired = repository[RETIRED_REPOSITORY_BACKPACKS_KEY]
  if (current !== undefined && retired !== undefined)
    throw shapeError(path, '[repo] must declare backpacks only; remove its retired harnesses key')
  // For one release a declaration may still name its backpacks under the retired key.
  if (retired !== undefined) notice(retiredRepositoryKeyNotice(path))
  const backpacks = current ?? retired
  if (!Array.isArray(backpacks)) throw shapeError(path, 'must declare [repo] with a backpacks array')
  if (
    !backpacks.length ||
    backpacks.some((backpack) => typeof backpack !== 'string' || !backpackIdentifierPattern.test(backpack))
  )
    throw shapeError(path, '[repo] backpacks must be a non-empty array of <owner>/<name> backpack identifiers')
  // A backpack declared under its retired `*-agentic-harness` spelling is read as the backpack it now is.
  const identifiers = (backpacks as string[]).map(backpackIdentifier)
  if (new Set(identifiers).size !== identifiers.length)
    throw shapeError(path, '[repo] backpacks must not repeat a backpack')
  return identifiers
}

/** A full SHA-1 or SHA-256 Git object name. */
const commitName = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** The host-owned `mode` and `commit` keys, read by ki and kept from the skill's own configuration. */
const declaredSkill = (key: string, table: Readonly<Record<string, unknown>>): DeclaredSkill => {
  const { mode = 'current', ...rest } = table
  if (mode !== 'current' && mode !== 'vendored')
    throw new KiError(`declared skill ${key} mode must be "current" or "vendored"`, 1)
  if (mode === 'current') return { key, name: key, configuration: rest, mode }
  const { commit, ...configuration } = rest
  if (commit !== undefined && (typeof commit !== 'string' || !commitName.test(commit)))
    throw new KiError(`declared skill ${key} commit must be a full lower-case Git commit hash`, 1)
  if (key === 'ki-self') throw new KiError('declared skill ki-self is repository-local and cannot be vendored', 1)
  // ki-repo checks vendored copies, so a vendored ki-repo would leave none of them checked.
  if (key === 'ki-repo') throw new KiError('declared skill ki-repo audits vendored copies and cannot be vendored', 1)
  return { key, name: key, configuration, mode, ...(commit === undefined ? {} : { commit }) }
}

const declaredSkills = (parsed: Record<string, unknown>, path: string): readonly DeclaredSkill[] => {
  const skills = parsed['skills']
  if (skills === undefined) return []
  if (!isRecord(skills)) throw shapeError(path, '[skills] must be a table')
  // A retired skill's table stays declared here: only resolution can tell whether a declared backpack still provides it.
  return Object.entries(skills).map(([key, configuration]) => {
    if (!isRecord(configuration)) throw new KiError(`declared skill ${key} must use a TOML table`, 1)
    if (!skillName.test(key)) throw new KiError(`declared skill ${key} must be [skills.<prefix>-<name>]`, 1)
    return declaredSkill(key, configuration)
  })
}

export const parseRepositoryDeclaration = (raw: string, configurationPath: string): RepositoryDeclaration => {
  let parsed: unknown
  try {
    parsed = parse(raw)
  } catch {
    throw shapeError(configurationPath, 'must be valid TOML')
  }
  // A successfully parsed TOML document is always a table; this only guards a future parser change.
  /* v8 ignore next */
  if (!isRecord(parsed)) throw shapeError(configurationPath, 'must be a table')
  const declaration = {
    backpacks: declaredBackpacks(parsed, configurationPath),
    skills: declaredSkills(parsed, configurationPath)
  }
  if (declaration.skills.some((skill) => skill.name === 'ki-repo')) declaredRepositoryKind(declaration)
  return declaration
}

export const readRepositoryDeclaration = async (configurationPath: string): Promise<RepositoryDeclaration> => {
  let raw: string
  try {
    raw = await readFile(configurationPath, 'utf8')
  } catch {
    throw shapeError(configurationPath, 'must be valid TOML')
  }
  return parseRepositoryDeclaration(raw, configurationPath)
}

const projectShapes = [
  'ki-repo-project',
  'ki-repo-backpack',
  'ki-repo-dotfiles-chezmoi',
  // The retired name of ki-repo-backpack, still accepted for this one release.
  'ki-repo-harness',
  'ki-repo-homebrew-tap',
  'ki-repo-mcp',
  // Retired with its skill on 22 November 2026, still accepted for this one release.
  'ki-repo-specifications',
  'ki-repo-tools',
  'ki-repo-website'
] as const

/**
 * Shape names whose skill was folded into another on 22 November 2026 (REPO-CORE a, REPO-OTHERS a):
 * each value stays a primary shape, owned by the skill named here, which is the table it requires.
 */
const SHAPE_OWNERS: Readonly<Record<string, string>> = {
  'ki-repo-project': 'ki-repo',
  'ki-repo-homebrew-tap': 'ki-repo-tools',
  'ki-repo-specifications': 'ki-repo'
}

export const declaredRepositoryKind = (declaration: RepositoryDeclaration): 'project' | 'kb' => {
  const configuration = declaration.skills.find((skill) => skill.name === 'ki-repo')?.configuration
  const kind = configuration?.['repo_type']
  if (kind !== 'project' && kind !== 'kb')
    throw new KiError('[skills.ki-repo].repo_type is required and must be "project" or "kb"', 1)
  for (const skill of declaration.skills) {
    if (skill.name !== 'ki-repo' && ('repo_type' in skill.configuration || 'primary_shape' in skill.configuration))
      throw new KiError(`repo_type and primary_shape belong only in [skills.ki-repo], not [skills.${skill.name}]`, 1)
  }
  const shape = configuration?.['primary_shape']
  const allowed: readonly string[] = kind === 'kb' ? ['ki-repo-kb'] : projectShapes
  if (typeof shape !== 'string' || !allowed.includes(shape))
    throw new KiError(`[skills.ki-repo].primary_shape is required and must be ${allowed.join(', ')} for ${kind}`, 1)
  const owner = SHAPE_OWNERS[shape] ?? shape
  if (!declaration.skills.some((skill) => skill.name === owner))
    throw new KiError(`[skills.ki-repo].primary_shape must name a declared skill: add [skills.${owner}]`, 1)
  return kind
}

export const declaredRepositoryIdentity = (declaration: RepositoryDeclaration): string => {
  const identity = declaration.skills.find((skill) => skill.name === 'ki-repo')?.configuration['repository']
  if (!canonicalRepositoryIdentity(identity))
    throw new KiError('[skills.ki-repo].repository must be a canonical HTTPS GitHub repository', 1)
  declaredRepositoryKind(declaration)
  return identity
}

const declaredMetadataField = (configuration: Readonly<Record<string, unknown>>, field: string): string => {
  const value = configuration[field]
  if (typeof value !== 'string' || !value.trim())
    throw new KiError(`[skills.ki-repo].${field} must be a non-empty string`, 1)
  return value
}

export const declaredRepositoryMetadata = (declaration: RepositoryDeclaration): DeclaredRepositoryMetadata => {
  const configuration = declaration.skills.find((skill) => skill.name === 'ki-repo')?.configuration
  if (!configuration) throw new KiError('repository must declare [skills.ki-repo]', 1)
  const repository = declaredRepositoryIdentity(declaration)
  const repoCode = declaredMetadataField(configuration, 'repo_code')
  if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(repoCode))
    throw new KiError('[skills.ki-repo].repo_code must be a stable uppercase identifier', 1)
  const visibility = declaredMetadataField(configuration, 'visibility')
  if (visibility !== 'public' && visibility !== 'private')
    throw new KiError('[skills.ki-repo].visibility must be public or private', 1)
  return {
    repository,
    title: declaredMetadataField(configuration, 'title'),
    description: declaredMetadataField(configuration, 'description'),
    repoCode,
    visibility
  }
}

/**
 * The store roles a repository declares. A Knowledge Base names `notes`, itself, with optional `shared`, `sources` and
 * `legacy`, `shared` being the partial knowledge base it links into its zones (KIND-1); a project repository may declare `store_roles = ["sources"]` and no other role, its own files being its notes, and
 * declares none by leaving the key out (STORE-ROLES a). Roles are identities; bindings stay machine-local.
 */
export const declaredStoreRoles = (declaration: RepositoryDeclaration): readonly KnowledgeBaseStoreRole[] => {
  const configuration = declaration.skills.find((skill) => skill.name === 'ki-repo')?.configuration
  const repositoryType = declaredRepositoryKind(declaration)
  const storeRoles = configuration?.['store_roles']
  if (repositoryType === 'project' && storeRoles === undefined) return []
  if (!Array.isArray(storeRoles) || !storeRoles.length || storeRoles.some((role) => typeof role !== 'string'))
    throw new KiError('[skills.ki-repo].store_roles must be a non-empty array of named stores', 1)
  const roles = storeRoles as string[]
  if (new Set(roles).size !== roles.length)
    throw new KiError('[skills.ki-repo].store_roles must not repeat a store role', 1)
  if (repositoryType === 'project') {
    if (roles.length !== 1 || roles[0] !== 'sources')
      throw new KiError(
        '[skills.ki-repo].store_roles in a project repository may only be ["sources"]; notes, shared and legacy are a Knowledge Base\'s',
        1
      )
    return ['sources']
  }
  // A role is a word, never a path: a path or any other value is refused as an unknown role.
  if (roles.some((role) => !(KNOWLEDGE_BASE_STORE_ROLES as readonly string[]).includes(role)))
    throw new KiError('[skills.ki-repo].store_roles may contain only notes, shared, sources, or legacy', 1)
  if (!roles.includes('notes')) throw new KiError('[skills.ki-repo].store_roles must include notes', 1)
  return roles as KnowledgeBaseStoreRole[]
}

// Declare a skill in a repository's .ki.toml by appending its [skills.<name>] table.
// Text-appended (not re-serialised) to preserve the file's comments and formatting.
export const declareRepositorySkill = async (
  configurationPath: string,
  backpack: string,
  name: string
): Promise<boolean> => {
  const declaration = await readRepositoryDeclaration(configurationPath)
  if (declaration.skills.some((skill) => skill.name === name)) return false
  if (!declaration.backpacks.includes(backpack))
    throw new KiError(`repository must declare backpack ${backpack} before adding skill ${name}`, 1)
  const contents = await readFile(configurationPath, 'utf8')
  const base = contents.endsWith('\n') ? contents : `${contents}\n`
  await writeFile(configurationPath, `${base}\n[skills.${name}]\n`, 'utf8')
  return true
}

/**
 * The dotted key path of a TOML table header, or undefined where the line is not one. The
 * declarations this tool writes are always bare or basic-string keys, but TOML also spells the same
 * key as a literal string and permits whitespace inside the brackets, and a hand-edited file is
 * entitled to either. Matching the rendered line instead of the key made the parser and this editor
 * disagree about the same file.
 */
const headerPath = (line: string): readonly string[] | undefined => {
  const header = line.trim()
  if (!header.startsWith('[') || !header.endsWith(']')) return undefined
  let table: unknown
  try {
    // The grammar's own parser decides what the keys are, so quoting style and escape
    // sequences cannot be read one way here and another way by readRepositoryDeclaration.
    table = parse(header)
  } catch {
    return undefined
  }
  const path: string[] = []
  while (isRecord(table)) {
    const [key] = Object.keys(table)
    if (key === undefined) break
    path.push(key)
    table = table[key]
  }
  return path
}

const isDeclaredHeader = (line: string, key: string): boolean => {
  const path = headerPath(line)
  return path?.[0] === 'skills' && path[1] === key
}

// Remove a skill's [skills.<key>] root and nested tables, preserving unrelated text and tables.
export const undeclareRepositorySkill = async (configurationPath: string, key: string): Promise<boolean> => {
  const lines = (await readFile(configurationPath, 'utf8')).split('\n')
  let removed = false
  for (
    let start = lines.findIndex((line) => isDeclaredHeader(line, key));
    start !== -1;
    start = lines.findIndex((line) => isDeclaredHeader(line, key))
  ) {
    let end = start + 1
    while (end < lines.length && !(lines[end] as string).trimStart().startsWith('[')) end += 1
    const from = start > 0 && lines[start - 1]?.trim() === '' ? start - 1 : start
    lines.splice(from, end - from)
    removed = true
  }
  if (!removed) return false
  await writeFile(configurationPath, lines.join('\n'), 'utf8')
  return true
}
