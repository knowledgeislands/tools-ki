import { discoverInstalledBackpacks } from '../../backpack/inspection.ts'
import { skippedRetiredSkills } from '../../configuration/index.ts'
import { gatherSkillAuditEvidence, runGatheredSkillAudit } from '../../runtime/audit.ts'
import type { AuditCriteria, Finding, PreparedSkill } from '../../runtime/types.ts'
import { absenceText } from '../../territory/absence.ts'
import type { TerritoryAbsence } from '../../territory/types.ts'
import { completedAudit, incompleteAudit, recordAuditHealth } from '../audit-health.ts'
import { gatherGitOverview, withGitOverviewFindings } from '../git-overview.ts'
import { runWithEvidenceProgress } from '../progress/run.ts'
import { gatherVendoredSkillFindings, withVendoredSkillFindings } from '../vendored-skills.ts'
import { localRepositoryRegistration, repositorySkillActivation } from './local-state.ts'
import { selectRepositorySkillsReporting } from './selection.ts'
import type { RepositoryOperationContext, RepositorySelection } from './types.ts'
import {
  type AuditVerdictScope,
  findingInScope,
  resolveVerdictScope,
  type VerdictScopeRequest
} from './verdict-scope.ts'

export interface RepositoryAuditReport {
  readonly skill: PreparedSkill
  readonly findings: readonly Finding[]
  readonly criteria: AuditCriteria
}

export interface RepositoryAuditResult {
  readonly repository: string
  readonly skills: readonly { readonly identity: string }[]
  readonly reports: readonly RepositoryAuditReport[]
  readonly registration?: string
  /** Present when the verdict was scoped; evaluation and rendering stay whole-tree. */
  readonly scope?: AuditVerdictScope
}

/** The check every unauditable estate repository fails, whatever stopped it being selected. */
export const UNAUDITABLE_CHECK = {
  code: 'REPO-SEL-1',
  title: 'Repository auditable'
} as const

/** A registered repository the estate could not select, recorded as one FAIL finding and never audited. */
export interface UnauditableRepository {
  readonly repository: string
  readonly finding: Finding
}

export interface RepositoryAuditOptions extends RepositorySelection {
  readonly verdict?: VerdictScopeRequest
}

export interface RepositoryAuditObserver {
  readonly repositoryStarted: (
    repository: string,
    skills: readonly { readonly identity: string }[],
    index: number,
    scope?: AuditVerdictScope
  ) => void
  readonly repositoryCompleted: (result: RepositoryAuditResult) => void
  readonly repositoryFailed: (repository: string) => void
  /** An estate repository that could not be selected; it is reported as a failure and the run goes on. */
  readonly repositoryUnauditable: (unauditable: UnauditableRepository) => void
}

export interface RepositoryAuditOperationResult {
  readonly repositories: readonly RepositoryAuditResult[]
  readonly unauditable: readonly UnauditableRepository[]
  readonly failed: boolean
}

const unauditableRepository = (absence: TerritoryAbsence): UnauditableRepository => {
  // An estate absence is always a registry entry, which holds its checkout path.
  const repository = absence.path as string
  return {
    repository,
    finding: {
      level: 'fail',
      code: UNAUDITABLE_CHECK.code,
      title: UNAUDITABLE_CHECK.title,
      message: `not audited: ${absenceText(absence)}`,
      subject: repository
    }
  }
}

export const auditRepositories = async (
  context: RepositoryOperationContext,
  selection: RepositoryAuditOptions,
  observer: RepositoryAuditObserver
): Promise<RepositoryAuditOperationResult> => {
  // Only an estate run tolerates a repository it cannot select: it reports it and audits the rest.
  const { selected, absent } = await selectRepositorySkillsReporting(context, {
    ...selection,
    reportAbsent: Boolean(selection.estate)
  })
  // Only an audit of every declared skill with an unscoped verdict is an island's audit health.
  const recorded = !selection.skill && !selection.verdict
  const completed: RepositoryAuditResult[] = []
  let failed = false
  for (const [index, { repository, declaration, skills, resolvedSkills }] of selected.entries()) {
    // Resolved before the frame opens, so an unreadable index fails the command, not the audit.
    const scope = selection.verdict
      ? await resolveVerdictScope(selection.verdict, repository.root, context.runner, context.environment)
      : undefined
    observer.repositoryStarted(repository.root, skills, index, scope)
    try {
      const gitEvidence = await gatherGitOverview(context, repository.root, skills)
      const vendoredFindings =
        skills.some((skill) => skill.declaration.name === 'ki-repo') &&
        declaration.skills.some((skill) => skill.mode === 'vendored' && skill.commit !== undefined)
          ? await gatherVendoredSkillFindings(
              context,
              repository.root,
              declaration,
              await discoverInstalledBackpacks(context.dataDirectory)
            )
          : []
      const repositorySkills = await repositorySkillActivation(context, repository, skills)
      const retiredSkills = skippedRetiredSkills(declaration, resolvedSkills)
      const results = await runWithEvidenceProgress(
        skills,
        async (skill, evidenceProgress, packageScriptClaims) =>
          gatherSkillAuditEvidence(
            {
              kind: 'repository',
              repository: repository.root,
              userHome: context.homeDirectory,
              lstat: context.lstat,
              packageScriptClaims,
              retiredSkills,
              gitOverview: gitEvidence.gitOverview,
              ...(repositorySkills ? { repositorySkills: repositorySkills.rubric } : {})
            },
            skill,
            evidenceProgress
          ),
        async (skill, evidence, itemProgress) => ({
          skill,
          audit: withVendoredSkillFindings(
            skill.skill.declaration.name,
            withGitOverviewFindings(
              skill.skill.declaration.name,
              await runGatheredSkillAudit(skill, evidence, {
                onItemStart: (item) => itemProgress.onItemStart(item.code),
                onItemComplete: (item) => itemProgress.onItemComplete(item.code),
                onProgressEvent: itemProgress.onProgressEvent
              }),
              gitEvidence
            ),
            vendoredFindings
          )
        }),
        context.progress.resolved(skills, 'audit', 'root'),
        resolvedSkills
      )
      const findings = results.flatMap(({ audit }) => audit.findings)
      const registration = await localRepositoryRegistration(context, repository.root, skills)
      if (recorded)
        await recordAuditHealth(
          context.stateDirectory,
          repository.root,
          context.now(),
          completedAudit(findings, registration)
        )
      const result: RepositoryAuditResult = {
        repository: repository.root,
        skills,
        reports: results.map(({ skill, audit }) => ({ skill, findings: audit.findings, criteria: audit.criteria })),
        ...(registration ? { registration } : {}),
        ...(scope ? { scope } : {})
      }
      completed.push(result)
      observer.repositoryCompleted(result)
      const blocking = scope ? findings.filter((finding) => findingInScope(scope, repository.root, finding)) : findings
      failed ||= Boolean(registration) || blocking.some((finding) => finding.level === 'fail')
    } catch (error) {
      observer.repositoryFailed(repository.root)
      if (recorded) await recordAuditHealth(context.stateDirectory, repository.root, context.now(), incompleteAudit)
      throw error
    }
  }
  const unauditable = absent.map(unauditableRepository)
  for (const entry of unauditable) observer.repositoryUnauditable(entry)
  return { repositories: completed, unauditable, failed: failed || unauditable.length > 0 }
}
