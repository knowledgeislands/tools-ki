import { basename } from 'node:path'
import type { KiContext } from '../../../../context.ts'
import type { TreeReporter } from '../../../presentation/index.ts'
import type { ReporterLevel } from '../progress/index.ts'
import {
  findingEntry,
  isHeldFinding,
  REPORT_ICON,
  REPORT_LABEL,
  type RenderedFinding,
  renderOperationFrameStart,
  type SkillReport,
  withFixed
} from './shared.ts'

interface ConformSkillSummary {
  readonly level: ReporterLevel
  readonly fails: number
  readonly warnings: number
  readonly fixed: number
  /** INFO findings naming held scope: held, not evaluated, and never part of the verdict. */
  readonly held: number
}

const conformSkillSummary = (findings: readonly RenderedFinding[]): ConformSkillSummary => {
  const count = (level: ReporterLevel): number => findings.filter((finding) => finding.level === level).length
  const fails = count('fail')
  const warnings = count('warn')
  const fixed = count('fixed')
  const held = findings.filter(isHeldFinding).length
  return { level: fails ? 'fail' : warnings ? 'warn' : fixed ? 'fixed' : 'pass', fails, warnings, fixed, held }
}

/** A ` HELD=n` count to follow the other finding counts, present only when something is held. */
const heldCount = (held: number): string => (held ? ` HELD=${held}` : '')

const conformSummaryCounts = (skillSummaries: readonly ConformSkillSummary[]): string => {
  const countSkills = (level: ReporterLevel): number => skillSummaries.filter((item) => item.level === level).length
  const countFindings = (level: ReporterLevel): number =>
    skillSummaries.reduce(
      (total, item) => total + (level === 'fail' ? item.fails : level === 'warn' ? item.warnings : item.fixed),
      0
    )
  const passing = countSkills('pass')
  const warning = countSkills('warn')
  const failing = countSkills('fail')
  const fixed = countSkills('fixed')
  const held = heldCount(skillSummaries.reduce((total, item) => total + item.held, 0))
  if (!warning && !failing && !fixed)
    return `PASS · ${passing} skill${passing === 1 ? '' : 's'}${held ? ` · FINDINGS:${held}` : ''}`
  return `PASS=${passing} WARN=${warning} FAIL=${failing} FIXED=${fixed} · FINDINGS: FAIL=${countFindings('fail')} WARN=${countFindings('warn')} FIXED=${countFindings('fixed')}${held}`
}

/** A skill that passed only around held scope reads HELD, so its row never claims a checked pass. */
const conformSkillLabel = (identity: string, summary: ConformSkillSummary): string => {
  const heldPass = summary.level === 'pass' && summary.held > 0
  const icon = REPORT_ICON[heldPass ? 'info' : summary.level]
  const verdict = heldPass ? 'HELD' : REPORT_LABEL[summary.level].toUpperCase()
  return `${icon} ${identity} ${verdict} · FAIL=${summary.fails} WARN=${summary.warnings} FIXED=${summary.fixed}${heldCount(summary.held)}`
}

/** Whether any skill's conform outcome fails. */
export const conformFails = (reports: readonly SkillReport[]): boolean =>
  reports.some((report) => conformSkillSummary(withFixed(report)).level === 'fail')

/** Begin one framed conform report before its live progress stream starts. */
export const renderConformFrameStart = (
  context: KiContext,
  repository: string,
  skills: readonly { readonly identity: string }[],
  compact = false
): TreeReporter => renderOperationFrameStart(context, 'CONFORM', repository, skills, compact)

/** Render the final conform line without a report frame or per-skill findings. */
export const renderConciseConformSummary = (
  context: KiContext,
  repository: string,
  reports: readonly SkillReport[]
): void => {
  const skillSummaries = reports.map((report) => conformSkillSummary(withFixed(report)))
  context.stdout.write(`summary: KI REPO CONFORM on ${basename(repository)} ${conformSummaryCounts(skillSummaries)}\n`)
}

/** Render structured conform outcomes and close the repository report frame. */
export const renderConformReports = (
  reporter: TreeReporter,
  repository: string,
  reports: readonly SkillReport[],
  reporterLevels: readonly ReporterLevel[]
): void => {
  const reportFindings = reports.map((report) => ({ report, findings: withFixed(report) }))
  const skillSummaries = reportFindings.map(({ findings }) => conformSkillSummary(findings))
  const resultReports = reportFindings
    .map(({ report, findings }) => ({ report, findings, summary: conformSkillSummary(findings) }))
    // Held scope always shows, whatever the reporter levels, so a pass never hides what it did not read.
    .filter(({ summary }) => summary.level !== 'pass' || summary.held > 0)
  if (resultReports.length > 0) {
    const results = reporter.section('results', resultReports.length)
    for (const { report, findings, summary: reportSummary } of resultReports) {
      const visible = findings.filter((finding) => isHeldFinding(finding) || reporterLevels.includes(finding.level))
      results.entry({
        label: conformSkillLabel(report.skill.skill.identity, reportSummary),
        children: visible.map((finding) => findingEntry(finding))
      })
    }
  }
  reporter.finish({
    label: `summary: KI REPO CONFORM on ${basename(repository)} ${conformSummaryCounts(skillSummaries)}`
  })
}
