import { discoverInstalledBackpacks, type InstalledBackpack } from '../../backpack/inspection.ts'
import { readRepositoryDeclaration } from '../../configuration/declaration.ts'
import { resolveRepositoryDeclaredSkills } from '../../configuration/local-provider.ts'
import type { TerritoryAbsence } from '../../territory/types.ts'
import type { RepositoryLocation } from '../location.ts'
import { resolveRepositorySelection } from '../selection.ts'
import type { RepositoryOperationContext, RepositorySelection, SelectedRepositorySkills } from './types.ts'

export const resolveSkillsForRepositories = async (
  repositories: readonly RepositoryLocation[],
  backpacks: readonly InstalledBackpack[],
  dataDirectory: string,
  skill?: string
): Promise<readonly SelectedRepositorySkills[]> =>
  Promise.all(
    repositories.map(async (repository) => {
      const declaration = await readRepositoryDeclaration(repository.declaration)
      const resolvedSkills = await resolveRepositoryDeclaredSkills(
        repository.root,
        declaration,
        backpacks,
        dataDirectory
      )
      return {
        repository,
        declaration,
        resolvedSkills,
        skills: skill
          ? await resolveRepositoryDeclaredSkills(repository.root, declaration, backpacks, dataDirectory, skill)
          : resolvedSkills
      }
    })
  )

export interface RepositorySkillSelection {
  readonly selected: readonly SelectedRepositorySkills[]
  /** Registered repositories an estate selection could not select; empty unless `reportAbsent` asked. */
  readonly absent: readonly TerritoryAbsence[]
}

/** Selects repositories and their skills; with `reportAbsent`, an estate also yields what it could not select. */
export const selectRepositorySkillsReporting = async (
  context: RepositoryOperationContext,
  options: RepositorySelection & { readonly reportAbsent?: boolean }
): Promise<RepositorySkillSelection> => {
  const { targets, absent } = await resolveRepositorySelection({
    repositories: options.repositories,
    territory: options.territory,
    filters: options.filters,
    estate: options.estate,
    principals: options.principals,
    configurationDirectory: context.configurationDirectory,
    stateDirectory: context.stateDirectory,
    workingDirectory: context.workingDirectory,
    homeDirectory: context.homeDirectory,
    store: context.store,
    onSkippedMgitMembers: options.onSkippedMgitMembers,
    ...(options.reportAbsent ? { reportAbsent: true } : {})
  })
  const backpacks = await discoverInstalledBackpacks(context.dataDirectory)
  return {
    selected: await resolveSkillsForRepositories(targets, backpacks, context.dataDirectory, options.skill),
    absent
  }
}

/** Selects repositories and their skills, failing on any repository that cannot be selected. */
export const selectRepositorySkills = async (
  context: RepositoryOperationContext,
  options: RepositorySelection
): Promise<readonly SelectedRepositorySkills[]> => (await selectRepositorySkillsReporting(context, options)).selected
