import type { BackpackCapability, InstalledBackpack } from '../backpack/inspection.ts'
import { KiError } from '../errors.ts'
import type { RetiredSkill, RetiredSkillTable } from '../rubric/index.ts'
import { type DeclaredSkill, RETIRED_SKILLS, type RepositoryDeclaration } from './declaration.ts'
import { matchesSkillReference, parseSkillReference } from './skill-reference.ts'

export interface InstalledBackpackSkillProvider {
  readonly kind: 'installed-backpack'
  readonly root: string
  readonly backpack: InstalledBackpack
}

export interface RepositoryLocalSkillProvider {
  readonly kind: 'repository-local'
  readonly root: string
}

export type ResolvedSkillProvider = InstalledBackpackSkillProvider | RepositoryLocalSkillProvider

export interface RepositoryLocalSkillCandidate {
  readonly provider: RepositoryLocalSkillProvider
  readonly capability: BackpackCapability
}

export interface ResolvedSkill {
  readonly identity: string
  readonly declaration: DeclaredSkill
  readonly provider: ResolvedSkillProvider
  readonly capability: BackpackCapability
}

/** Where installed backpacks were sought, so a missing provider names the environment it searched. */
export interface DataRootEvidence {
  readonly path: string
  readonly exists: boolean
}

const dataRootHint = (dataRoot: DataRootEvidence): string =>
  dataRoot.exists
    ? ` in data root ${dataRoot.path}`
    : `: data root ${dataRoot.path} does not exist; check KI_DATA_HOME, XDG_DATA_HOME and HOME`

const installedProvider = (backpack: InstalledBackpack): InstalledBackpackSkillProvider => ({
  kind: 'installed-backpack',
  root: backpack.root,
  backpack
})

const skillCandidates = (backpacks: readonly InstalledBackpack[], given: string): readonly ResolvedSkill[] => {
  const reference = parseSkillReference(given)
  return backpacks.flatMap((backpack) =>
    backpack.capabilities
      .filter(
        (capability) =>
          capability.kind === 'skill' &&
          matchesSkillReference(reference, { name: capability.name, backpack: backpack.id })
      )
      .map((capability) => ({
        identity: `${backpack.id}:${capability.name}`,
        declaration: { key: reference.name, name: reference.name, configuration: {}, mode: 'current' },
        provider: installedProvider(backpack),
        capability
      }))
  )
}

/**
 * Orders resolved skills after their dependencies. A vendored skill satisfies a dependency on
 * its name, but takes no place in the order, since ki runs nothing from its committed copy.
 */
const orderedSkills = (
  skills: readonly ResolvedSkill[],
  vendored: ReadonlySet<string> = new Set()
): readonly ResolvedSkill[] => {
  const byName = new Map(skills.map((skill) => [skill.declaration.name, skill]))
  const sorted = [...skills].sort((left, right) => left.declaration.name.localeCompare(right.declaration.name))
  for (const skill of sorted) {
    for (const dependencyName of skill.capability.dependsOn) {
      if (!byName.has(dependencyName) && !vendored.has(dependencyName)) {
        throw new KiError(`declared skill ${skill.declaration.name} requires declared dependency ${dependencyName}`, 1)
      }
    }
  }
  const remaining = new Map(
    sorted.map((skill) => [
      skill.declaration.name,
      {
        skill,
        dependencies: new Set(
          [...skill.capability.dependsOn, ...skill.capability.optionalDependsOn].filter((name) => byName.has(name))
        )
      }
    ])
  )
  const ordered: ResolvedSkill[] = []

  while (remaining.size) {
    const next = [...remaining.values()]
      .filter(({ dependencies }) => dependencies.size === 0)
      .sort((left, right) => left.skill.declaration.name.localeCompare(right.skill.declaration.name))[0]

    if (!next) {
      const [name] = [...remaining.keys()].sort()
      /* v8 ignore next -- remaining is non-empty and its sorted key set therefore has a first member. */
      if (!name) throw new KiError('declared skills have a dependency cycle', 1)
      throw new KiError(`declared skill ${name} has a dependency cycle`, 1)
    }

    const name = next.skill.declaration.name
    remaining.delete(name)
    ordered.push(next.skill)
    for (const candidate of remaining.values()) candidate.dependencies.delete(name)
  }

  return ordered
}

/** ki's whole retired-skill list, in its declared order, as every rubric receives it. */
export const RETIRED_SKILL_NAMES: readonly RetiredSkill[] = Object.freeze(
  Object.entries(RETIRED_SKILLS).map(([skill, successor]) => Object.freeze({ skill, successor }))
)

/**
 * The declared tables resolution skipped as retired skills no declared backpack provides, given every skill it
 * resolved from the same declaration. Any other unresolved table has already stopped resolution.
 */
export const skippedRetiredSkills = (
  declaration: RepositoryDeclaration,
  resolved: readonly ResolvedSkill[]
): readonly RetiredSkillTable[] => {
  const names = new Set(resolved.map((skill) => skill.declaration.name))
  return declaration.skills
    .filter((skill) => skill.mode !== 'vendored' && !names.has(skill.name))
    .map((skill) => ({ skill: skill.name, successor: RETIRED_SKILLS[skill.name] as string | null }))
}

/** Resolves one installed skill by capability name, independent of any repository declaration. */
export const resolveInstalledSkill = (backpacks: readonly InstalledBackpack[], name: string): ResolvedSkill => {
  const [candidate] = skillCandidates(backpacks, name)
  if (!candidate) throw new KiError(`no installed backpack provides skill ${name}`, 1)
  return candidate
}

const providedSkill = (backpack: InstalledBackpack, name: string): BackpackCapability | undefined =>
  backpack.capabilities.find((candidate) => candidate.kind === 'skill' && candidate.name === name)

/**
 * Binds each declaration to its explicit provider. Portable names resolve only
 * against declared installed backpacks; the caller may additionally supply the
 * one physically inspected repository-local provider.
 */
export const resolveDeclaredSkills = (
  declaration: RepositoryDeclaration,
  backpacks: readonly InstalledBackpack[],
  dataRoot: DataRootEvidence,
  selected?: string,
  localCandidates: readonly RepositoryLocalSkillCandidate[] = []
): readonly ResolvedSkill[] => {
  const declared = declaration.backpacks.flatMap((id) => backpacks.filter((candidate) => candidate.id === id))
  const absent = declaration.backpacks.filter((id) => !backpacks.some((candidate) => candidate.id === id))
  // A vendored skill is the repository's committed copy, not a backpack skill: it resolves to no
  // provider, so ki neither runs its operations nor activates or links it.
  const vendored = new Set(declaration.skills.filter((skill) => skill.mode === 'vendored').map((skill) => skill.name))
  const reference = selected === undefined ? undefined : parseSkillReference(selected)
  if (selected && reference && vendored.has(reference.name))
    throw new KiError(`--skill ${selected} names a vendored skill, which ki does not run`, 2)
  const resolved = declaration.skills
    .filter((skill) => skill.mode !== 'vendored')
    .flatMap((skill): readonly ResolvedSkill[] => {
      const local = localCandidates.find((candidate) => candidate.capability.name === skill.name)
      if (local) {
        return [
          {
            identity: `repository-local:${local.capability.name}`,
            declaration: skill,
            provider: local.provider,
            capability: local.capability
          }
        ]
      }

      const providers = declared.flatMap((backpack) => {
        const capability = providedSkill(backpack, skill.name)
        return capability ? [{ backpack, capability }] : []
      })
      const [provider] = providers
      // A retired skill's leftover table is skipped only where no declared backpack provides the name; while one
      // does, it resolves with its settings like any other skill.
      if (!provider && Object.hasOwn(RETIRED_SKILLS, skill.name)) return []
      if (!provider) {
        throw new KiError(
          `declared skill ${skill.name} is provided by no declared backpack (${declaration.backpacks.join(', ')})${
            absent.length ? `; ${absent.join(', ')} is not installed${dataRootHint(dataRoot)}` : ''
          }`,
          1
        )
      }
      return [
        {
          identity: `${provider.backpack.id}:${skill.name}`,
          declaration: skill,
          provider: installedProvider(provider.backpack),
          capability: provider.capability
        }
      ]
    })
  const ordered = orderedSkills(resolved, vendored)
  if (!selected) return ordered

  const selectedSkill = resolved.find(
    (skill) =>
      reference &&
      matchesSkillReference(reference, {
        name: skill.declaration.name,
        backpack: skill.identity.slice(0, -skill.declaration.name.length - 1)
      })
  )
  if (!selectedSkill) throw new KiError(`--skill must name one declared resolved skill (given: ${selected})`, 2)
  const selectedNames = new Set<string>()
  const includeDependencies = (skill: ResolvedSkill): void => {
    if (selectedNames.has(skill.declaration.name)) return
    selectedNames.add(skill.declaration.name)
    for (const dependencyName of skill.capability.dependsOn) {
      const dependency = resolved.find((candidate) => candidate.declaration.name === dependencyName)
      // orderedSkills() has validated every dependency; one not found here is vendored, which ki does not run.
      if (dependency) includeDependencies(dependency)
    }
    for (const dependencyName of skill.capability.optionalDependsOn) {
      const dependency = resolved.find((candidate) => candidate.declaration.name === dependencyName)
      if (dependency) includeDependencies(dependency)
    }
  }
  includeDependencies(selectedSkill)
  return ordered.filter((skill) => selectedNames.has(skill.declaration.name))
}
