import { lstat, mkdir, readlink, realpath, symlink, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { discoverInstalledBackpacks, type SupportedRuntime } from '../core/backpack/index.ts'
import {
  declareRepositorySkill,
  matchesSkillReference,
  parseSkillReference,
  readRepositoryDeclaration,
  undeclareRepositorySkill
} from '../core/configuration/index.ts'
import { KiError } from '../core/errors.ts'
import { resolveRepository } from '../core/repository/index.ts'
import { configuredAgents, inspectUserConfiguration, setConfiguredUserSkills } from './configuration.ts'
import { type InstalledAgent, requiredPhysicalDirectory } from './internal.ts'
import { compatibleWithSkill, repositorySupportedRuntimes, runtimeForAgent } from './runtimes.ts'
import { agentSkillDirectory } from './shared/index.ts'

/**
 * Whether a link's text still passes through the retired harness layout: the `harnesses` data
 * folder or a `*-agentic-harness` slot, which the data migration left linking to their backpack
 * names for one release. Such a link resolves, but repair re-points it before the aliases go.
 */
export const retiredLinkText = (text: string): boolean =>
  text.split('/').some((segment) => segment === 'harnesses' || segment.endsWith('-agentic-harness'))

/** Whether a resolving link to `expected` is current: spelt as `expected`, or through no retired path. */
export const currentLinkText = (text: string, expected: string): boolean => text === expected || !retiredLinkText(text)

// One scope at which a KI-managed skill is linked for an agent: the user's home, or a
// repository root. Carries exactly the data `agentSkillDirectory` needs to resolve the
// target directory, so user and repository linking share one code path.
type SkillScope = { readonly scope: 'user' } | { readonly scope: 'repo'; readonly repository: string }

// Link one KI-managed skill into the agent's skills directory for the given scope,
// returning whether the link changed. Guards a foreign (non-symlink) occupant, and
// re-points an existing KI-managed link only under `replace`.
export const linkManagedSkill = async (
  agent: InstalledAgent,
  scope: SkillScope,
  skill: { readonly name: string; readonly source: string },
  replace = false
): Promise<boolean> => {
  const skillsDirectory = agentSkillDirectory(agent, scope.scope, scope.scope === 'repo' ? scope.repository : undefined)
  const agentId = agent.descriptor.id
  await mkdir(skillsDirectory, { recursive: true })
  await requiredPhysicalDirectory(skillsDirectory, `${agentId} skills directory`)
  const target = join(skillsDirectory, skill.name)
  const targetState = await lstat(target).catch(() => undefined)
  if (!targetState) {
    await symlink(skill.source, target, 'dir')
    return true
  }
  if (!targetState.isSymbolicLink()) throw new KiError(`${agentId} ${skill.name} skill is not KI-managed`, 1)
  const actual = await realpath(target).catch(() => undefined)
  const expected = await realpath(skill.source)
  if (actual === expected) {
    // Development activation deliberately replaces an indirection through the
    // installed payload with a link directly to the local checkout.
    if (
      !replace ||
      (await readlink(target).catch(
        /* v8 ignore next -- After lstat and realpath succeed, only concurrent filesystem replacement can make readlink fail. */
        () => undefined
      )) === skill.source
    )
      return false
  }
  if (!replace) throw new KiError(`${agentId} ${skill.name} skill points elsewhere; pass --replace to re-point`, 1)
  await unlink(target)
  await symlink(skill.source, target, 'dir')
  return true
}

const removeManagedUserSkill = async (agent: InstalledAgent, name: string): Promise<boolean> => {
  const agentHome = await requiredPhysicalDirectory(agent.home, `${agent.descriptor.id} user directory`)
  const target = join(agentHome, 'skills', name)
  const targetState = await lstat(target).catch(() => undefined)
  if (!targetState) return false
  if (!targetState.isSymbolicLink()) throw new KiError(`${agent.descriptor.id} ${name} skill is not KI-managed`, 1)
  await unlink(target)
  return true
}

const removeManagedRepoSkill = async (
  agent: InstalledAgent,
  repositoryRoot: string,
  name: string
): Promise<boolean> => {
  const target = join(agentSkillDirectory(agent, 'repo', repositoryRoot), name)
  const targetState = await lstat(target).catch(() => undefined)
  if (!targetState) return false
  if (!targetState.isSymbolicLink()) throw new KiError(`${agent.descriptor.id} ${name} skill is not KI-managed`, 1)
  await unlink(target)
  return true
}

const installedSkillSource = async (
  dataDirectory: string,
  name: string
): Promise<{
  readonly skill: {
    readonly name: string
    readonly source: string
    readonly supportedRuntimes?: readonly SupportedRuntime[]
  }
  readonly backpack: string
}> => {
  const backpacks = await discoverInstalledBackpacks(dataDirectory)
  const reference = parseSkillReference(name)
  const matches = backpacks.flatMap((backpack) =>
    backpack.capabilities
      .filter(
        (capability) =>
          capability.kind === 'skill' &&
          matchesSkillReference(reference, { name: capability.name, backpack: backpack.id })
      )
      .map((capability) => ({ backpack, capability }))
  )
  const [match] = matches
  if (!match) throw new KiError(`no installed backpack provides skill ${name}`, 1)
  const source = await requiredPhysicalDirectory(
    join(match.backpack.root, match.capability.source),
    `installed backpack ${match.backpack.id} ${name} skill`
  )
  return {
    skill: { name: match.capability.name, source, supportedRuntimes: match.capability.supportedRuntimes },
    backpack: match.backpack.id
  }
}

const skillNameOf = (identity: string): string => identity.slice(identity.lastIndexOf(':') + 1)

export const addUserSkill = async (options: {
  readonly configurationDirectory: string
  readonly dataDirectory: string
  readonly homeDirectory: string
  readonly skill: string
  readonly replace?: boolean
}): Promise<{ readonly skill: string; readonly agents: readonly string[] }> => {
  const agents = await configuredAgents({
    homeDirectory: options.homeDirectory,
    configurationDirectory: options.configurationDirectory
  })
  const resolved = await installedSkillSource(options.dataDirectory, options.skill)
  const compatible = agents.filter((agent) => compatibleWithSkill(agent, resolved.skill.supportedRuntimes))
  if (compatible.length === 0)
    throw new KiError(`skill ${resolved.skill.name} is incompatible with every configured agent`, 1)
  for (const agent of compatible) await linkManagedSkill(agent, { scope: 'user' }, resolved.skill, options.replace)
  const identity = `${resolved.backpack}:${resolved.skill.name}`
  const current = (await inspectUserConfiguration(options.configurationDirectory)).skills
  const next = [...current.filter((entry) => skillNameOf(entry) !== resolved.skill.name), identity].sort(
    (left, right) => left.localeCompare(right)
  )
  await setConfiguredUserSkills(options.configurationDirectory, options.homeDirectory, next)
  return { skill: resolved.skill.name, agents: compatible.map((agent) => agent.descriptor.id) }
}

export const removeUserSkill = async (given: {
  readonly configurationDirectory: string
  readonly homeDirectory: string
  readonly skill: string
}): Promise<{ readonly skill: string; readonly agents: readonly string[]; readonly removed: boolean }> => {
  const options = { ...given, skill: parseSkillReference(given.skill).name }
  const agents = await configuredAgents({
    homeDirectory: options.homeDirectory,
    configurationDirectory: options.configurationDirectory
  })
  let removed = false
  for (const agent of agents) {
    if (await removeManagedUserSkill(agent, options.skill)) removed = true
  }
  const current = (await inspectUserConfiguration(options.configurationDirectory)).skills
  const next = current.filter((entry) => skillNameOf(entry) !== options.skill)
  await setConfiguredUserSkills(options.configurationDirectory, options.homeDirectory, next)
  return { skill: options.skill, agents: agents.map((agent) => agent.descriptor.id), removed }
}

export const addRepoSkill = async (options: {
  readonly configurationDirectory: string
  readonly dataDirectory: string
  readonly homeDirectory: string
  readonly workingDirectory: string
  readonly repository?: string
  readonly skill: string
  readonly replace?: boolean
}): Promise<{ readonly skill: string; readonly repository: string; readonly agents: readonly string[] }> => {
  const location = await resolveRepository({
    repository: options.repository,
    workingDirectory: options.workingDirectory,
    homeDirectory: options.homeDirectory
  })
  const agents = await configuredAgents({
    homeDirectory: options.homeDirectory,
    configurationDirectory: options.configurationDirectory
  })
  // A vendored skill is the repository's committed copy; linking it from a backpack would replace it.
  if (
    (await readRepositoryDeclaration(location.declaration)).skills.some(
      (skill) => skill.name === parseSkillReference(options.skill).name && skill.mode === 'vendored'
    )
  )
    throw new KiError(`skill ${options.skill} is declared vendored; ki leaves its committed copy alone`, 1)
  const resolved = await installedSkillSource(options.dataDirectory, options.skill)
  const runtimes = await repositorySupportedRuntimes(location.declaration)
  const compatible = agents.filter(
    (agent) => runtimes.includes(runtimeForAgent(agent)) && compatibleWithSkill(agent, resolved.skill.supportedRuntimes)
  )
  if (compatible.length === 0)
    throw new KiError(`skill ${resolved.skill.name} is incompatible with this repository's configured agents`, 1)
  for (const agent of compatible)
    await linkManagedSkill(agent, { scope: 'repo', repository: location.root }, resolved.skill, options.replace)
  await declareRepositorySkill(location.declaration, resolved.backpack, resolved.skill.name)
  return {
    skill: resolved.skill.name,
    repository: location.root,
    agents: compatible.map((agent) => agent.descriptor.id)
  }
}

export const removeRepoSkill = async (given: {
  readonly configurationDirectory: string
  readonly homeDirectory: string
  readonly workingDirectory: string
  readonly repository?: string
  readonly skill: string
}): Promise<{
  readonly skill: string
  readonly repository: string
  readonly agents: readonly string[]
  readonly removed: boolean
}> => {
  const options = { ...given, skill: parseSkillReference(given.skill).name }
  const location = await resolveRepository({
    repository: options.repository,
    workingDirectory: options.workingDirectory,
    homeDirectory: options.homeDirectory
  })
  const repositoryDeclaration = await readRepositoryDeclaration(location.declaration)
  const primaryShape = repositoryDeclaration.skills.find((candidate) => candidate.name === 'ki-repo')?.configuration[
    'primary_shape'
  ]
  if (primaryShape === options.skill)
    throw new KiError(
      `cannot remove primary shape ${options.skill}; select another declared compatible primary_shape first`,
      1
    )
  const declaration = repositoryDeclaration.skills.find((candidate) => candidate.name === options.skill)
  if (declaration?.mode === 'vendored')
    throw new KiError(
      `skill ${options.skill} is declared vendored; remove its committed copy and declaration by hand`,
      1
    )
  const agents = await configuredAgents({
    homeDirectory: options.homeDirectory,
    configurationDirectory: options.configurationDirectory
  })
  let removed = false
  for (const agent of agents) {
    if (await removeManagedRepoSkill(agent, location.root, options.skill)) removed = true
  }
  const undeclared = declaration ? await undeclareRepositorySkill(location.declaration, declaration.key) : false
  // A parsed declaration whose table cannot be found in the file's text means the two readings of
  // the same file disagree. Reporting removal here would leave the declaration standing behind a
  // successful exit, with the projections it names already gone.
  if (declaration && !undeclared)
    throw new KiError(`declared skill ${declaration.key} could not be removed from ${location.declaration}`, 1)
  return {
    skill: options.skill,
    repository: location.root,
    agents: agents.map((agent) => agent.descriptor.id),
    removed: removed || undeclared
  }
}
