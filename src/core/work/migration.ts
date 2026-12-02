import { advancedTimestamp, renderHold, type WorkItem, type WorkItemHold } from './items.ts'

/** The record's frontmatter lines before and after the mechanical pass, for a reviewed comparison. */
export interface WorkItemMigration {
  readonly id: string
  readonly file: string
  readonly before: readonly string[]
  readonly after: readonly string[]
  readonly notes: readonly string[]
  readonly contents: string
}

/** Stands in for a release condition the record's prose does not state, so review cannot miss it. */
export const HOLD_CONDITION_PLACEHOLDER = 'REVIEW: name the release condition'

const CONDITION_CUE = /\b(?:waiting (?:for|on)|waits? for|until|parked|on hold|blocked (?:by|on)|depends on|once)\b/i
const CONDITION_LIMIT = 200

/** Lifts the first prose sentence that states a waiting or parking condition, skipping headings and code. */
export const liftHoldCondition = (contents: string): string | undefined => {
  const body = contents.replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '')
  let fenced = false
  for (const line of body.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced
    if (fenced || /^\s*(?:#|```|~~~|\||$)/.test(line)) continue
    const prose = line
      .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ x]\]\s+)?/, '')
      .replace(/\s+/g, ' ')
      .trim()
    for (const sentence of prose.split(/(?<=[.!?])\s+/)) {
      if (!CONDITION_CUE.test(sentence)) continue
      if (sentence.length <= CONDITION_LIMIT) return sentence
      const cut = sentence.slice(0, CONDITION_LIMIT - 3)
      return `${cut.slice(0, cut.lastIndexOf(' '))}...`
    }
  }
  return undefined
}

const field = (lines: readonly string[], key: string): string | undefined => {
  const prefix = `${key}: `
  const line = lines.find((candidate) => candidate.startsWith(prefix))
  return line === undefined ? undefined : line.slice(prefix.length).replace(/^(['"])(.*)\1$/, '$2')
}

/**
 * Applies the mechanical pass to one record: Triage horizon to `ki-status: triage`; Waiting for and Parked to Hold with
 * a lifted or placeholder condition, dropping `ki-waiting-on-trades`; a terminal Triage disposition to
 * `ki-status: cancelled` with its `ki-resolution`. It never touches `ki-theme`, `ki-kind`, `ki-project` or `ki-purpose`. Returns
 * undefined when the record needs no mechanical change, which makes the pass idempotent.
 */
export const migrateWorkItem = (
  item: WorkItem,
  file: string,
  contents: string,
  now: number
): WorkItemMigration | undefined => {
  const match = /^---\n([\s\S]*?)\n---/.exec(contents) as RegExpExecArray
  const before = (match[1] as string).split('\n')
  const disposition = field(before, 'ki-intake-disposition')
  const notes: string[] = []
  let status: string | undefined
  let hold: WorkItemHold | undefined
  let resolution: readonly string[] = []
  if (item.horizon === 'triage' && item.status === 'draft') status = 'triage'
  else if (item.horizon === 'triage' && item.status === 'done' && disposition) {
    status = 'cancelled'
    const target = field(before, 'ki-intake-disposition-target')
    resolution = [`ki-resolution: ${disposition}`, ...(target ? [`ki-resolution-target: ${target}`] : [])]
    notes.push('add a ## Cancelled section recording the approved disposition')
  } else if (item.horizon === 'waiting-for' && item.status !== 'done') {
    const lifted = liftHoldCondition(contents)
    hold = { reason: 'waiting-for', condition: lifted ?? HOLD_CONDITION_PLACEHOLDER }
    notes.push(lifted ? 'review the hold condition lifted from the record prose' : 'state the hold release condition')
    // Trades were dropped (TRADES-DROP a): a trade the record waited on now belongs in the hold condition.
    if (field(before, 'ki-waiting-on-trades')) notes.push('name the trade it waited on in the hold condition')
  } else return undefined
  const updatedAt = advancedTimestamp(item.updatedAt, now)
  const after: string[] = []
  for (let index = 0; index < before.length; index++) {
    const line = before[index] as string
    const key = /^([a-z_-]+):/.exec(line)?.[1]
    if (key === 'ki-waiting-on-trades' || key === 'ki-intake-disposition' || key === 'ki-intake-disposition-target')
      continue
    if (key === 'ki-horizon') {
      if (hold) after.push('ki-horizon: hold', ...renderHold(hold))
      continue
    }
    if (key === 'ki-status' && status) {
      after.push(`ki-status: ${status}`, ...resolution)
      continue
    }
    after.push(key === 'ki-updated-at' ? `ki-updated-at: ${updatedAt}` : line)
  }
  return {
    id: item.id,
    file,
    before: before.filter((line) => !after.includes(line)),
    after: after.filter((line) => !before.includes(line)),
    notes,
    contents: contents.replace(/^---\n[\s\S]*?\n---/, () => `---\n${after.join('\n')}\n---`)
  }
}
