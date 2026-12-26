import { readFile as readText } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { jsonLinesUnder, listing, modifiedSince, readEntries, type Unreadable } from './logs.ts'
import {
  type AgentTotals,
  addCall,
  block,
  classifyRunJob,
  context,
  count,
  emptyCount,
  inWindow,
  median,
  percentile90,
  RUN_JOBS,
  type RunJob,
  record,
  roundHalfEven,
  type SessionTotals,
  type TokenCount,
  type TokenWindow,
  timestamp,
  type Usage,
  utc,
  type WakeKind,
  type WakeTotals,
  weighted
} from './model.ts'
import { type HostAdapter, isCatchAll, mergedKind, type Opening, recogniseHost, UNNAMED_AGENT } from './orca.ts'
import type { SeatSession } from './seats.ts'

/**
 * The Claude Code reader: main chats at `~/.claude/projects/<project>/<session>.jsonl` and subagent work under
 * `~/.claude/projects/<project>/<session>/subagents/`, read for totals only. It keeps no message text: a prompt's
 * opening goes to the host adapter to be classified, and an answer is compared with the host's quiet ending, and only
 * the result stays.
 */

type ChatKind = 'main' | 'sub'

interface LogFile {
  readonly path: string
  readonly project: string
  readonly session: string
  readonly kind: ChatKind
}

/** One billed call, by message identifier, with each component the largest its entries record. */
interface Call {
  readonly usage: Usage
  readonly model: string
  readonly at: number | null
  readonly synthetic: boolean
  /** Whether its last answer is exactly the host's quiet ending; the answer itself is not kept. */
  quiet: boolean
}

interface Wake {
  readonly at: number
  readonly openings: Exclude<Opening, 'artefact'>[]
  /** A wake begun by calls before any prompt is `other`, whatever follows. */
  readonly fixed: WakeKind | undefined
  w: number
  readonly tok: TokenCount
  quiet: boolean
  first?: { readonly context: number; readonly cacheWrite: number; readonly weighted: number }
}

interface AgentAccumulator {
  readonly models: Map<string, TokenCount>
  readonly kinds: Map<ChatKind, TokenCount>
  readonly wakes: Map<WakeKind, WakeTotals>
  readonly firstCalls: { n: number; cold: number; cacheWrite: number; contexts: number[]; w: number }
  readonly firstTurn: number[]
  readonly contexts: number[]
  readonly contextsByKind: Record<ChatKind, number[]>
  readonly daily: Map<string, number>
  readonly runs: Map<RunJob, Map<string, { readonly count: TokenCount; n: number }>>
}

export interface ClaudeTotals {
  readonly files: number
  readonly apiCalls: number
  readonly sessions: readonly SessionTotals[]
  readonly agents: Readonly<Record<string, AgentTotals>>
  /** Each session's tokens in the window, its main chat and subagents together, with its first call, for its seat. */
  readonly seatSessions: readonly SeatSession[]
}

const accumulator = (): AgentAccumulator => ({
  models: new Map(),
  kinds: new Map(),
  wakes: new Map(),
  firstCalls: { n: 0, cold: 0, cacheWrite: 0, contexts: [], w: 0 },
  firstTurn: [],
  contexts: [],
  contextsByKind: { main: [], sub: [] },
  daily: new Map(),
  runs: new Map()
})

const countFor = <Key>(map: Map<Key, TokenCount>, key: Key): TokenCount => {
  const found = map.get(key) ?? emptyCount()
  map.set(key, found)
  return found
}

const addCount = (target: TokenCount, source: TokenCount): void => {
  target.i += source.i
  target.cc += source.cc
  target.cr += source.cr
  target.o += source.o
  target.calls += source.calls
}

/**
 * A background run's job and its fallback model from the `agent-<id>.meta.json` beside its log. Only the agent type and
 * the description, to be classed, and the model name are read, and only the class and model stay. A missing or
 * unreadable meta file leaves the job `other` and no fallback model.
 */
const runMeta = async (path: string): Promise<{ readonly job: RunJob; readonly model: string | undefined }> => {
  const meta = record(
    await readText(path.replace(/\.jsonl$/, '.meta.json'), 'utf8').then(
      (text) => {
        try {
          return JSON.parse(text) as unknown
        } catch {
          return undefined
        }
      },
      () => undefined
    )
  )
  const named = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
  const model = named(meta['model'])
  return { job: classifyRunJob(named(meta['agentType']), named(meta['description'])), model: model || undefined }
}

/** The text blocks of an answer, joined and trimmed, or undefined where the entry carries none. */
const answerText = (message: Record<string, unknown>): string | undefined => {
  const content = message['content']
  const texts = (Array.isArray(content) ? content : [])
    .map(record)
    .filter((part) => part['type'] === 'text')
    .map((part) => String(part['text'] ?? ''))
  return texts.length ? texts.join('').trim() : undefined
}

/** A prompt's text blocks in order, a non-text block as `<type>`, or undefined where it holds only tool results. */
const promptTexts = (content: unknown): string[] | undefined => {
  if (typeof content === 'string') return [content]
  const parts = (Array.isArray(content) ? content : []).map(record).filter((part) => part['type'] !== 'tool_result')
  return parts.length
    ? parts.map((part) => (part['type'] === 'text' ? String(part['text'] ?? '') : `<${String(part['type'])}>`))
    : undefined
}

/** The log files under `~/.claude/projects`, with the project and session each belongs to. */
const claudeLogFiles = async (root: string): Promise<LogFile[]> => {
  const files: LogFile[] = []
  for (const project of (await listing(root)).folders) {
    const folder = join(root, project)
    const { folders, files: chats } = await listing(folder)
    for (const name of chats)
      files.push({ path: join(folder, name), project, session: basename(name, '.jsonl'), kind: 'main' })
    for (const session of folders)
      for (const path of await jsonLinesUnder(join(folder, session, 'subagents')))
        files.push({ path, project, session, kind: 'sub' })
  }
  return files
}

/** One file's billed calls by message identifier, in the order each first appears, and the entry it first appears at. */
const billedCalls = (entries: readonly Record<string, unknown>[], quietEnding: string) => {
  const calls = new Map<unknown, Call>()
  const firstAt = new Map<number, unknown>()
  for (const [index, entry] of entries.entries()) {
    if (entry['type'] !== 'assistant') continue
    const message = record(entry['message'])
    const usage = record(message['usage'])
    const id = message['id'] || entry['uuid']
    const current: Usage = {
      i: count(usage['input_tokens']),
      cc: count(usage['cache_creation_input_tokens']),
      cr: count(usage['cache_read_input_tokens']),
      o: count(usage['output_tokens'])
    }
    const text = answerText(message)
    const known = calls.get(id)
    if (known) {
      known.usage.i = Math.max(known.usage.i, current.i)
      known.usage.cc = Math.max(known.usage.cc, current.cc)
      known.usage.cr = Math.max(known.usage.cr, current.cr)
      known.usage.o = Math.max(known.usage.o, current.o)
      if (text !== undefined) known.quiet = text === quietEnding
      continue
    }
    calls.set(id, {
      usage: current,
      model: String(message['model'] || '?'),
      at: timestamp(entry),
      synthetic: message['model'] === '<synthetic>',
      quiet: text === quietEnding
    })
    firstAt.set(index, id)
  }
  return { calls, firstAt }
}

interface ReadState {
  readonly window: TokenWindow
  readonly machine: string
  readonly host: HostAdapter | undefined
  /** Message identifiers already counted, across every file, so a call repeated in two files counts once. */
  readonly seen: Set<unknown>
  readonly agents: Map<string, AgentAccumulator>
  readonly sessions: SessionTotals[]
  readonly seatSessions: Map<string, { readonly bot: string; readonly t: TokenCount; first: number }>
  readonly unreadable: Unreadable
}

const agentFor = (state: ReadState, slug: string): AgentAccumulator => {
  const found = state.agents.get(slug) ?? accumulator()
  state.agents.set(slug, found)
  return found
}

/** Counts a finished wake whose first prompt falls in the window under its kind, with its first call. */
const closeWake = (state: ReadState, agent: AgentAccumulator, wake: Wake | undefined): void => {
  if (!wake || !inWindow(state.window, wake.at)) return
  const kind = wake.fixed ?? mergedKind(wake.openings)
  const totals = agent.wakes.get(kind) ?? { n: 0, w: 0, tok: emptyCount(), noreply: 0, noreply_w: 0 }
  agent.wakes.set(kind, totals)
  totals.n += 1
  totals.w += wake.w
  addCount(totals.tok, wake.tok)
  if (wake.quiet) {
    totals.noreply += 1
    totals.noreply_w += wake.w
  }
  if (!wake.first) return
  const first = agent.firstCalls
  first.n += 1
  first.cacheWrite += wake.first.cacheWrite
  first.contexts.push(wake.first.context)
  first.w += wake.first.weighted
  if (wake.first.context && wake.first.cacheWrite / wake.first.context > 0.5) first.cold += 1
}

const readFile = async (state: ReadState, file: LogFile): Promise<void> => {
  const entries = await readEntries(file.path, state.unreadable)
  const slug = state.host?.agentOf(file.project) ?? UNNAMED_AGENT
  const agent = agentFor(state, slug)
  const { calls, firstAt } = billedCalls(entries, state.host?.quietEnding ?? '')
  const total = emptyCount()
  const models = new Map<string, number>()
  let compactions = 0
  let first: number | undefined
  let last: number | undefined
  let firstTurnTaken = false
  let wake: Wake | undefined
  let answered = false
  const run = file.kind === 'sub' ? await runMeta(file.path) : undefined
  const runModels = new Set<string>()
  for (const [index, entry] of entries.entries()) {
    const at = timestamp(entry)
    if (
      entry['type'] === 'system' &&
      entry['subtype'] === 'compact_boundary' &&
      at !== null &&
      inWindow(state.window, at)
    )
      compactions += 1
    if (entry['type'] === 'user' && !entry['isCompactSummary'] && file.kind === 'main') {
      if (!state.host) continue
      const texts = promptTexts(record(entry['message'])['content'])
      if (!texts) continue
      const opening = state.host.classify({ origin: record(entry['origin']), meta: Boolean(entry['isMeta']), texts })
      if (opening === 'artefact') continue
      if (answered || !wake) {
        closeWake(state, agent, wake)
        wake = {
          at: at ?? state.window.start,
          openings: [opening],
          fixed: undefined,
          w: 0,
          tok: emptyCount(),
          quiet: false
        }
      } else wake.openings.push(opening)
      answered = false
      continue
    }
    // Each billed call is taken once, at the entry where its identifier first appears.
    if (!firstAt.has(index)) continue
    const id = firstAt.get(index)
    const call = calls.get(id) as Call
    if (call.synthetic || call.at === null || !inWindow(state.window, call.at)) {
      answered = true
      continue
    }
    const usage = call.usage
    if (usage.i + usage.cc + usage.cr + usage.o === 0) continue
    answered = true
    if (state.seen.has(id)) continue
    state.seen.add(id)
    const cost = weighted(usage)
    const size = context(usage)
    addCall(total, usage)
    addCall(countFor(agent.models, call.model), usage)
    addCall(countFor(agent.kinds, file.kind), usage)
    models.set(call.model, (models.get(call.model) ?? 0) + 1)
    first ??= call.at
    last = call.at
    agent.contexts.push(size)
    agent.contextsByKind[file.kind].push(size)
    const day = utc(call.at).slice(0, 10)
    agent.daily.set(day, (agent.daily.get(day) ?? 0) + cost)
    if (run) {
      // A call that names no model takes the run's meta model, if it names one; a call that names one keeps it.
      const model = call.model === '?' ? (run.model ?? '?') : call.model
      const byModel = agent.runs.get(run.job) ?? new Map()
      agent.runs.set(run.job, byModel)
      const found = byModel.get(model) ?? { count: emptyCount(), n: 0 }
      byModel.set(model, found)
      addCall(found.count, usage)
      if (!runModels.has(model)) {
        runModels.add(model)
        found.n += 1
      }
      continue
    }
    if (!firstTurnTaken) {
      firstTurnTaken = true
      // A session's first turn counts only when the file's first call falls in the window; a first call with no time
      // reads as 0, before any window, as the baseline's does not count it.
      const opening = [...calls.values()][0] as Call
      if (Number(opening.at) >= state.window.start && !entry['isSidechain']) agent.firstTurn.push(size)
    }
    if (!state.host) continue
    if (wake) {
      wake.w += cost
      wake.first ??= { context: size, cacheWrite: usage.cc, weighted: cost }
      addCall(wake.tok, usage)
      wake.quiet = call.quiet
    } else {
      // Calls before any prompt, as in a resumed session, form one wake of kind `other`.
      const tok = emptyCount()
      addCall(tok, usage)
      wake = { at: call.at, openings: [], fixed: 'other', w: cost, tok, quiet: call.quiet }
    }
  }
  closeWake(state, agent, wake)
  if (!total.calls) return
  // The session's first call, in the window or before it, decides its seat; a file with a call counted has one.
  const opened = [...calls.values()].reduce(
    (earliest, call) => (call.synthetic || call.at === null ? earliest : Math.min(earliest, call.at)),
    Number.POSITIVE_INFINITY
  )
  const seat = state.seatSessions.get(file.session) ?? { bot: slug, t: emptyCount(), first: opened }
  state.seatSessions.set(file.session, seat)
  seat.first = Math.min(seat.first, opened)
  addCount(seat.t, total)
  state.sessions.push({
    session: file.session.slice(0, 8),
    bot: slug,
    machine: state.machine,
    kind: file.kind,
    project_class: isCatchAll(slug) ? slug : 'home',
    t: total,
    w: weighted(total),
    compactions,
    first: utc(first as number),
    last: utc(last as number),
    models: Object.fromEntries(models)
  })
}

const agentTotals = (machine: string, agent: AgentAccumulator): AgentTotals => {
  const total = emptyCount()
  for (const count of agent.models.values()) addCount(total, count)
  return {
    machine,
    total: block(total),
    models: Object.fromEntries([...agent.models].map(([model, count]) => [model, block(count)])),
    kinds: Object.fromEntries([...agent.kinds].map(([kind, count]) => [kind, block(count)])),
    wakes: Object.fromEntries(
      [...agent.wakes].map(([kind, wake]) => [
        kind,
        { ...wake, w: roundHalfEven(wake.w), noreply_w: roundHalfEven(wake.noreply_w) }
      ])
    ),
    first_call: {
      n: agent.firstCalls.n,
      cold: agent.firstCalls.cold,
      cache_write_tokens: agent.firstCalls.cacheWrite,
      ctx_median: median(agent.firstCalls.contexts),
      weighted: roundHalfEven(agent.firstCalls.w)
    },
    ctx_median: median(agent.contexts),
    ctx_median_main: median(agent.contextsByKind.main),
    ctx_median_sub: median(agent.contextsByKind.sub),
    ctx_p90: percentile90(agent.contexts),
    first_turn_ctx_median: median(agent.firstTurn),
    first_turn_ctx_n: agent.firstTurn.length,
    runs: Object.fromEntries(
      RUN_JOBS.flatMap((job) => {
        const byModel = agent.runs.get(job)
        return byModel
          ? [[job, Object.fromEntries([...byModel].map(([model, { count, n }]) => [model, { ...block(count), n }]))]]
          : []
      })
    ),
    daily: Object.fromEntries(
      [...agent.daily].sort(([left], [right]) => left.localeCompare(right)).map(([day, w]) => [day, roundHalfEven(w)])
    )
  }
}

/**
 * Reads this machine's Claude Code logs for the window, read-only, into totals by agent and by session, counting the
 * files it cannot read.
 */
export const readClaudeCode = async (
  home: string,
  window: TokenWindow,
  machine: string,
  unreadable: Unreadable
): Promise<ClaudeTotals> => {
  const root = join(home, '.claude', 'projects')
  const all = await claudeLogFiles(root)
  const host = recogniseHost([...new Set(all.map((file) => file.project))])
  const files = await modifiedSince(all, window.start, unreadable)
  const state: ReadState = {
    window,
    machine,
    host,
    seen: new Set(),
    agents: new Map(),
    sessions: [],
    seatSessions: new Map(),
    unreadable
  }
  for (const file of files) await readFile(state, file)
  return {
    files: files.length,
    apiCalls: state.seen.size,
    sessions: state.sessions,
    seatSessions: [...state.seatSessions].map(([session, { bot, t, first }]) => ({ session, bot, t, first })),
    agents: Object.fromEntries(
      [...state.agents]
        .filter(([, agent]) => agent.models.size || agent.wakes.size)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([slug, agent]) => [slug, agentTotals(machine, agent)])
    )
  }
}
