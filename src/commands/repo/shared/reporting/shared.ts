import { basename } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { KiContext } from '../../../../context.ts'
import type { Finding, FixedItem, PreparedSkill } from '../../../../core/runtime/index.ts'
import { createTreeReporter, presentation, type TreeEntry, type TreeReporter } from '../../../presentation/index.ts'
import type { ReporterLevel } from '../progress/index.ts'

export type RenderedFinding = (Finding | FixedItem) & { readonly level: ReporterLevel }

export interface SkillReport {
  readonly skill: PreparedSkill
  readonly findings: readonly Finding[]
  readonly fixed?: readonly FixedItem[]
}

export const REPORT_ICON: Record<RenderedFinding['level'], string> = {
  fail: presentation('status.audit-fail').terminal,
  warn: presentation('status.warn').terminal,
  fixed: presentation('status.fixed').terminal,
  info: presentation('status.info').terminal,
  'not-applicable': presentation('status.not-applicable').terminal,
  pass: presentation('status.pass').terminal
}

export const REPORT_LABEL: Record<RenderedFinding['level'], string> = {
  fail: 'fail',
  warn: 'warn',
  fixed: 'fixed',
  info: 'info',
  'not-applicable': 'na',
  pass: 'pass'
}

export const renderOperationFrameStart = (
  context: KiContext,
  operation: 'AUDIT' | 'CONFORM',
  repository: string,
  skills: readonly { readonly identity: string }[],
  compact = false,
  trailing: readonly TreeEntry[] = []
): TreeReporter => {
  const count = skills.length
  return createTreeReporter((output) => context.stdout.write(output), {
    title: `KI REPO ${operation}`,
    context: [
      ...(compact
        ? [{ label: `📁 ${basename(repository)} · ${count} skill${count === 1 ? '' : 's'}` }]
        : [
            { label: `📁 ${basename(repository)} (${repository})` },
            {
              label: `✦ ${count} skill${count === 1 ? '' : 's'} selected`,
              children: skills.map((skill) => ({ label: skill.identity }))
            }
          ]),
      ...trailing
    ]
  })
}

export const withFixed = (report: SkillReport): readonly RenderedFinding[] => [
  ...report.findings,
  ...(report.fixed ?? []).map((finding) => ({ ...finding, level: 'fixed' as const }))
]

/** Whether a rendered finding names held scope: held, not evaluated. */
export const isHeldFinding = (finding: RenderedFinding): boolean => 'held' in finding && finding.held === true

const formatFinding = (finding: RenderedFinding, mark: string): string => {
  const safeMessage = stripVTControlCharacters(finding.message)
  const subject = finding.subject ? ` ${finding.subject}` : ''
  // A held INFO reads `held`, so scope that was never opened is never mistaken for general information.
  const prefix = `${REPORT_ICON[finding.level]} ${isHeldFinding(finding) ? 'held' : REPORT_LABEL[finding.level]}`
  return `${prefix} [${finding.title} (${finding.code})]${subject}${mark} — ${safeMessage.replace(/\r?\n/g, '\n    ')}`
}

/** One finding as a tree entry; `mark` follows the subject, as `(outside scope)` does. */
export const findingEntry = (finding: RenderedFinding, mark = ''): TreeEntry => {
  const [label = '', ...continuation] = formatFinding(finding, mark).split('\n')
  return { label, ...(continuation.length ? { continuation } : {}) }
}
