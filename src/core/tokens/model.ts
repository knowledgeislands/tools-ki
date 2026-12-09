/**
 * The token snapshot's data format, `token-economics/1`, and the arithmetic every part of `ki tokens` shares, under
 * `ki-env-tokenomics`' snapshot standard: its §4.3 components and weights, its §4.4 measures and its §4.7 fields.
 * The standard owns them; this module states them once so the readers, `merge` and `report` cannot disagree.
 */

/** The format and its version, §4.7. A reader meeting any other stops rather than guessing. */
export const TOKENS_SCHEMA = 'token-economics/1'

/** The weights of §4.3, fixed so snapshots stay comparable. */
export const TOKEN_WEIGHTS = { i: 1, cc: 1.25, cr: 0.1, o: 5 } as const
export type TokenWeights = { readonly i: number; readonly cc: number; readonly cr: number; readonly o: number }

/** The window of §4.2: seven days of 24 hours. */
export const WINDOW_MILLISECONDS = 7 * 24 * 60 * 60 * 1000

/** The heaviest sessions a data file keeps, §4.7. */
export const TOP_SESSIONS = 10

/** The kinds of wake §4.7 names, in the order a merged wake takes the first it holds (§4.4). */
export const WAKE_KINDS = ['owner', 'mail', 'notification', 'automation', 'other_hook', 'other_title', 'other'] as const
export type WakeKind = (typeof WAKE_KINDS)[number]

/** The jobs a background run is classed under, §4.4. */
export const RUN_JOBS = ['review', 'build', 'research', 'other'] as const
export type RunJob = (typeof RUN_JOBS)[number]

const JOB_KEYWORDS: Readonly<Record<Exclude<RunJob, 'other'>, readonly string[]>> = {
  review: [
    ...['review', 'reviews', 'reviewed', 'reviewing', 'reviewer'],
    ...['verify', 'verifies', 'verified', 'verifying', 'verification'],
    ...['audit', 'audits', 'audited', 'auditing', 'check', 'checks', 'checked', 'checking']
  ],
  build: [
    ...['build', 'builds', 'built', 'building', 'fix', 'fixes', 'fixed', 'fixing'],
    ...['implement', 'implements', 'implemented', 'implementing', 'implementation'],
    ...['release', 'releases', 'released', 'releasing', 'add', 'adds', 'added', 'adding']
  ],
  research: [
    ...['research', 'researching', 'find', 'finds', 'found', 'finding', 'survey', 'surveys', 'surveying'],
    ...['read', 'reads', 'reading', 'explore', 'explores', 'exploring', 'exploration']
  ]
}

/**
 * The job of a background run, §4.4, from its recorded agent type and description, and nothing of either is kept. The
 * agent type `Explore` is research. Otherwise the words of the agent type and description are matched against the
 * keyword lists, and the first keyword in reading order decides, so "Build review frame" is build; none is `other`.
 */
export const classifyRunJob = (agentType: string | undefined, description: string | undefined): RunJob => {
  if (agentType === 'Explore') return 'research'
  const words = `${agentType ?? ''} ${description ?? ''}`.toLowerCase().split(/[^a-z]+/)
  for (const word of words)
    for (const job of Object.keys(JOB_KEYWORDS) as Exclude<RunJob, 'other'>[])
      if (JOB_KEYWORDS[job].includes(word)) return job
  return 'other'
}

/** A token block with the background runs it counts, §4.7's `runs.<job>.<model>`. */
export interface RunBlock extends TokenBlock {
  n: number
}

/** One call's four components: fresh input, cache write, cache read and output. */
export interface Usage {
  i: number
  cc: number
  cr: number
  o: number
}

/** A token block without its weighted figure: a wake's `tok` and a session's `t`. */
export interface TokenCount extends Usage {
  calls: number
}

/** A token block, §4.7: the four components, the calls and the weighted tokens. */
export interface TokenBlock extends TokenCount {
  w: number
}

export interface WakeTotals {
  n: number
  w: number
  tok: TokenCount
  noreply: number
  noreply_w: number
}

export interface FirstCall {
  n: number
  cold: number
  cache_write_tokens: number
  ctx_median: number | null
  weighted: number
}

export interface AgentTotals {
  machine: string
  total: TokenBlock
  models: Record<string, TokenBlock>
  kinds: Partial<Record<'main' | 'sub', TokenBlock>>
  wakes: Partial<Record<WakeKind, WakeTotals>>
  first_call: FirstCall
  ctx_median: number | null
  ctx_median_main: number | null
  ctx_median_sub: number | null
  ctx_p90: number | null
  first_turn_ctx_median: number | null
  first_turn_ctx_n: number
  daily: Record<string, number>
  /** Background runs by job, then model; absent from a data file collected before the split. */
  runs?: Partial<Record<RunJob, Record<string, RunBlock>>>
}

export interface SessionTotals {
  session: string
  bot: string
  machine: string
  kind: 'main' | 'sub'
  project_class: string
  t: TokenCount
  w: number
  compactions: number
  first: string
  last: string
  models: Record<string, number>
}

export interface CodexSession {
  session: string
  model: string
  t: TokenCount
  w: number
}

export interface CodexTotals {
  files: number
  by_model: Record<string, TokenBlock>
  sessions: CodexSession[]
}

export interface MachineTotals {
  files: number
  api_calls: number
  sessions: number
}

export interface Change {
  at: string
  what: string
  ref: string
}

export const SNAPSHOT_KINDS = ['weekly', 'asked', 'baseline'] as const
export type SnapshotKind = (typeof SNAPSHOT_KINDS)[number]

/** A data file, §4.7: one machine's from `collect`, the estate's from `merge`, or a snapshot's. */
export interface TokenData {
  schema: typeof TOKENS_SCHEMA
  kind?: SnapshotKind
  taken: string
  method: string
  previous?: string | null
  window: { start: string; end: string }
  weights: TokenWeights
  machines: Record<string, MachineTotals>
  bots: Record<string, AgentTotals>
  top_sessions: SessionTotals[]
  codex: Record<string, CodexTotals>
  changes?: Change[]
}

/** The window of §4.2 ending at `end`, in milliseconds. */
export interface TokenWindow {
  readonly start: number
  readonly end: number
}

export const tokenWindow = (end: number): TokenWindow => ({ start: end - WINDOW_MILLISECONDS, end })

export const inWindow = (window: TokenWindow, at: number): boolean => window.start <= at && at <= window.end

/** A UTC time as the data file writes it: ISO 8601, with milliseconds only where they are not zero. */
export const utc = (at: number): string => new Date(at).toISOString().replace('.000Z', 'Z')

/** Weighted tokens, §4.3, summed in the order the baseline scripts sum them so figures agree to the last digit. */
export const weighted = (usage: Usage): number =>
  usage.i * TOKEN_WEIGHTS.i + usage.cc * TOKEN_WEIGHTS.cc + usage.cr * TOKEN_WEIGHTS.cr + usage.o * TOKEN_WEIGHTS.o

export const emptyCount = (): TokenCount => ({ i: 0, cc: 0, cr: 0, o: 0, calls: 0 })

/** Adds one call to a count. */
export const addCall = (count: TokenCount, usage: Usage): void => {
  count.i += usage.i
  count.cc += usage.cc
  count.cr += usage.cr
  count.o += usage.o
  count.calls += 1
}

export const block = (count: TokenCount): TokenBlock => ({ ...count, w: weighted(count) })

/** The context of a call, §4.4: fresh input, cache write and cache read. */
export const context = (usage: Usage): number => usage.i + usage.cc + usage.cr

/** The middle value, or the mean of the two middle values; null for none. */
export const median = (values: readonly number[]): number | null => {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
}

/** The value at index ⌊0.9 n⌋ of the sorted values, as the baseline takes `ctx_p90`; null for none. */
export const percentile90 = (values: readonly number[]): number | null =>
  values.length ? ([...values].sort((left, right) => left - right)[Math.floor(values.length * 0.9)] as number) : null

/** Rounds half to even, as the baseline's figures are rounded. */
export const roundHalfEven = (value: number): number => {
  const rounded = Math.round(value)
  return Math.abs(value % 1) === 0.5 && rounded % 2 ? rounded - 1 : rounded
}

/** A JSON value that is an object, not an array or null. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The object a value holds, or an empty one. */
export const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})

/** A count a log records, or 0 where it records none. */
export const count = (value: unknown): number => (typeof value === 'number' ? value : 0)

/** A log entry's timestamp in milliseconds, or null where it has none that parses. */
export const timestamp = (entry: Record<string, unknown>): number | null => {
  const value = entry['timestamp']
  const at = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isNaN(at) ? null : at
}
