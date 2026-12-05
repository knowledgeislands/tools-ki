import { Command } from 'commander'
import type { KiContext } from '../../context.ts'
import { KiError } from '../../core/errors.ts'
import { auditRepositories } from '../../core/repository/index.ts'
import { repositoryOperationContext } from './operation-context.ts'
import type { SelectRepositories } from './selection.ts'
import {
  type AuditRepositorySummary,
  auditRepositoryFails,
  operationOptions,
  renderAuditFrameStart,
  renderAuditResults,
  renderAuditUnauditable,
  renderConciseAuditSummary,
  renderConciseMultiRepositoryAuditSummary,
  renderMultiRepositoryAuditSummary,
  repositoryOperationProgress
} from './shared/index.ts'

interface RepositoryAuditOptions {
  readonly skill?: string
  readonly progress?: string
  readonly progressStyle?: string
  readonly reporterLevels?: string
  readonly concise?: boolean
  readonly staged?: boolean
  readonly paths?: readonly string[]
}

export const createRepoAuditCommand = (context: KiContext, selectedRepositories: SelectRepositories): Command =>
  new Command('audit')
    .description('run registered audit operations for declared skills')
    .option('--skill <capability>', 'one declared resolved skill to audit')
    .option('--progress <mode>', 'progress: auto, always, or never (default: auto)')
    .option('--progress-style <style>', 'progress layout: single or multi (default: multi on a TTY)')
    .option('--reporter-levels <levels>', 'findings to render: levels or all (default: FAIL,WARN)')
    .option('--concise', 'render only one final summary per repository')
    .option('--staged', 'scope the verdict to paths staged in the Git index; evaluation stays whole-tree')
    .option('--paths <path...>', 'scope the verdict to these repository paths; evaluation stays whole-tree')
    .action(async (options: RepositoryAuditOptions) => {
      const output = operationOptions('audit', options, context.environment)
      const verdict =
        options.staged || options.paths ? { staged: Boolean(options.staged), paths: options.paths ?? [] } : undefined
      const summaries: AuditRepositorySummary[] = []
      let reporter: ReturnType<typeof renderAuditFrameStart> | undefined
      let selected: Parameters<typeof renderAuditFrameStart>[2] = []
      const result = await auditRepositories(
        repositoryOperationContext(context, repositoryOperationProgress(context, output)),
        {
          ...options,
          ...selectedRepositories(),
          ...(verdict ? { verdict } : {}),
          onSkippedMgitMembers: (members) =>
            context.stdout.write(`skipped mGit members (no .ki.toml): ${members.join(', ')}\n`)
        },
        {
          repositoryStarted: (repository, skills, index, scope) => {
            if (index && !output.concise) context.stdout.write('\n')
            selected = skills
            reporter = output.concise
              ? undefined
              : renderAuditFrameStart(
                  context,
                  repository,
                  skills,
                  context.stdout.isTTY === true && output.progress !== 'never',
                  scope
                )
          },
          repositoryCompleted: ({ repository, reports, registration, scope }) => {
            // Under KI_QUIET a failing repository keeps its frame, so the failure names its findings.
            const framed =
              !output.concise || (output.quiet && auditRepositoryFails(repository, reports, registration, scope))
            summaries.push(
              framed
                ? renderAuditResults(
                    reporter ?? renderAuditFrameStart(context, repository, selected, false, scope),
                    repository,
                    reports,
                    output.reporterLevels,
                    registration,
                    scope
                  )
                : renderConciseAuditSummary(context, repository, reports, registration, scope)
            )
          },
          repositoryFailed: () => reporter?.finish({ label: 'audit failed' }),
          repositoryUnauditable: ({ repository, finding }) => {
            // Under KI_QUIET a failing repository keeps its frame, so the failure names its finding.
            if (summaries.length && !output.concise) context.stdout.write('\n')
            summaries.push(renderAuditUnauditable(context, repository, finding, output.concise && !output.quiet))
          }
        }
      )
      if (summaries.length > 1) {
        if (output.concise) renderConciseMultiRepositoryAuditSummary(context, summaries)
        else renderMultiRepositoryAuditSummary(context, summaries)
      }
      if (result.failed) throw new KiError('repository audit found failures', 1)
    })
