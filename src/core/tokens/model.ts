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

const JOB_BASES: Readonly<Record<Exclude<RunJob, 'other'>, string>> = {
  review:
    'review verify audit check accept assess inspect lint compare gate test triage proofread readability validate scrutinise critique',
  build:
    'build fix add make write update rebase release apply port wire land draft record tidy move remove refresh close finish revise fold prepare rewrite rename capture consolidate adopt drop deliver align reconcile retire resolve install repoint draw push implement create merge sweep design plan bring rebuild rework migrate cut relaunch publish stage strip split roll refactor extract restore reset fill trim carry regroup visualise visualize render outline revision convert replace extend expand wrap generate produce compose set open take run clear reorder simplify retrofit unify seed rehome fork restructure polish redesign mock prune delete conform settle put sort export show pull rollout swap reshape reflow retheme rebrand relabel reword reformat reorganise reorganize sharpen finalise finalize cleanup clean migrate slice step phase batch wave propose answer switch mockup',
  research:
    'research survey find read scan trace map explore look locate investigate track measure inventory gather compile examine analyse analyze summarise summarize list conduct'
}

/** The forms of a base word a description may use: its plural, past, `-ing` and doubled-letter forms, whether or not each is a word. */
const forms = (base: string): string[] => [
  base,
  `${base}s`,
  `${base}es`,
  `${base}ed`,
  `${base}d`,
  `${base}ing`,
  `${base}er`,
  `${base.replace(/e$/, '')}ing`,
  `${base}${base.slice(-1)}ing`,
  `${base}${base.slice(-1)}ed`,
  `${base.replace(/y$/, 'i')}es`,
  `${base.replace(/y$/, 'i')}ed`,
  `${base.replace(/y$/, 'i')}cation`,
  `${base}ion`,
  `${base}ation`,
  `${base}ment`
]

const JOB_OF_WORD: Map<string, Exclude<RunJob, 'other'>> = new Map(
  (Object.keys(JOB_BASES) as Exclude<RunJob, 'other'>[]).flatMap((job) =>
    JOB_BASES[job].split(' ').flatMap((base) => forms(base).map((word): [string, typeof job] => [word, job]))
  )
)
for (const [word, job] of [
  ['built', 'build'],
  ['found', 'research']
] as const)
  JOB_OF_WORD.set(word, job)

/** Agent types that say what the run is for, whatever its description. */
const JOB_OF_AGENT_TYPE: ReadonlyMap<string, RunJob> = new Map([
  ['Explore', 'research'],
  ['Plan', 'research'],
  ['web-fetch', 'research'],
  ['claude-code-guide', 'research']
])

/**
 * The job of a background run, §4.4, from its recorded agent type and description, and nothing of either is kept. An
 * agent type that names its job, such as `Explore`, decides. Otherwise the words of the agent type and description are
 * matched against the keyword lists, and the first keyword in reading order decides, so "Build review frame" is build;
 * none is `other`.
 */
export const classifyRunJob = (agentType: string | undefined, description: string | undefined): RunJob => {
  const named = JOB_OF_AGENT_TYPE.get(agentType ?? '')
  if (named) return named
  for (const word of `${agentType ?? ''} ${description ?? ''}`.toLowerCase().split(/[^a-z]+/)) {
    const job = JOB_OF_WORD.get(word)
    if (job) return job
  }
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
  /** The seat, by account alias, holding most of the agent's weighted tokens in the window (§4.7's Seats). */
  account?: string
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

/** One account's tokens in the window, by the seat each session ran on, and the agents that drew on it (§5.1). */
export interface AccountTotals {
  total: TokenBlock
  bots: string[]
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
  accounts?: Record<string, AccountTotals>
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
