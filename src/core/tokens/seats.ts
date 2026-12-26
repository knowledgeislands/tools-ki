import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type AccountTotals,
  addCall,
  block,
  emptyCount,
  isRecord,
  type TokenCount,
  type Usage,
  weighted
} from './model.ts'

/**
 * Seat attribution under the snapshot standard's Seats rule (§4.7): each Claude Code model call counts under the seat
 * its bot held when the call was made, by account alias, so one session may span several seats. The sources, in order:
 * this rig's seat rounds in the Cairn store, Cairn's seat-launch records on this machine, the rig's account-switching
 * record, and the live login. Only aliases, slugs and times are read from them; nothing else, never an email address
 * or a path, is kept.
 */

/** The store's account-switching records, `<rig>.jsonl`, holding the Beacon's seat rounds and the rig's switches. */
export const ACCOUNT_SWITCHING = join('data', 'account-switching')

/**
 * Cairn's seat-launch records under the user's XDG state home: `<slug>.json`, each bot's latest launch, and
 * `pids/<slug>.<pid>.json`, one for each process still running.
 */
export const SEAT_LAUNCH = join('ki', 'cairn', 'seat-launch')

const LAUNCH_SCHEMA = 'cairn/seat-launch/v1'

/** The account of a call no source places. */
export const UNKNOWN_ACCOUNT = 'unknown'

/** An account alias or a bot's slug: one word with no `@`, so an email address is never taken for one. */
const alias = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[^\s@]+$/.test(value) ? value : undefined

const time = (value: unknown): number | undefined => {
  const at = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isNaN(at) ? undefined : at
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

interface SeatRound {
  readonly at: number
  /** Each bot's seat after the round, by its slug. */
  readonly seats: Readonly<Record<string, unknown>>
}

interface Switch {
  readonly at: number
  readonly from: string | undefined
  readonly to: string
}

interface Launch {
  readonly at: number
  readonly seat: string
}

export interface SeatSources {
  /** This rig's seat rounds, oldest first. */
  readonly rounds: readonly SeatRound[]
  /** This rig's account switches, oldest first. */
  readonly switches: readonly Switch[]
  /** Each bot's recorded launches, by its slug, oldest first. */
  readonly launches: ReadonlyMap<string, readonly Launch[]>
}

const byTime = (left: { readonly at: number }, right: { readonly at: number }): number => left.at - right.at

/** This rig's seat rounds and switches from the store's `<rig>.jsonl`; none where there is no store or no file. */
const readSwitching = async (store: string | undefined, rig: string) => {
  const rounds: SeatRound[] = []
  const switches: Switch[] = []
  const text =
    store === undefined ? '' : await readFile(join(store, ACCOUNT_SWITCHING, `${rig}.jsonl`), 'utf8').catch(() => '')
  for (const line of text.split('\n')) {
    const entry = parsed(line)
    if (!isRecord(entry)) continue
    const at = time(entry['at'])
    if (at === undefined) continue
    if (entry['kind'] === 'seats' && isRecord(entry['seats'])) rounds.push({ at, seats: entry['seats'] })
    const to = alias(entry['to'])
    if (entry['kind'] === undefined && to !== undefined) switches.push({ at, from: alias(entry['from']), to })
  }
  return { rounds: rounds.sort(byTime), switches: switches.sort(byTime) }
}

/** Adds the launch records in one folder, by bot; a record not in `cairn/seat-launch/v1` is passed over. */
const readLaunchFolder = async (folder: string, launches: Map<string, Launch[]>): Promise<void> => {
  for (const name of await readdir(folder).catch(() => [])) {
    if (!name.endsWith('.json')) continue
    const record = parsed(await readFile(join(folder, name), 'utf8').catch(() => ''))
    if (!isRecord(record) || record['schema'] !== LAUNCH_SCHEMA) continue
    const bot = alias(record['bot'])
    const seat = alias(record['seat'])
    const at = time(record['at'])
    if (bot === undefined || seat === undefined || at === undefined) continue
    const found = launches.get(bot) ?? []
    launches.set(bot, found)
    found.push({ at, seat })
  }
}

/** The seat-launch records on this machine, each bot's latest and each running process's, by bot, oldest first. */
const readLaunches = async (stateHome: string): Promise<Map<string, Launch[]>> => {
  const folder = join(stateHome, SEAT_LAUNCH)
  const launches = new Map<string, Launch[]>()
  await readLaunchFolder(folder, launches)
  await readLaunchFolder(join(folder, 'pids'), launches)
  for (const found of launches.values()) found.sort(byTime)
  return launches
}

/** The seat sources for this rig: its seat rounds and switches in the store, and this machine's launch records. */
export const readSeatSources = async (
  store: string | undefined,
  rig: string,
  stateHome: string
): Promise<SeatSources> => ({
  ...(await readSwitching(store, rig)),
  launches: await readLaunches(stateHome)
})

/** The active Claude Swap account's alias in `cswap list --json`'s output, as the Beacon reads it, or undefined. */
export const activeAlias = (stdout: string): string | undefined => {
  const listed = parsed(stdout)
  const accounts = isRecord(listed) && Array.isArray(listed['accounts']) ? listed['accounts'] : []
  const active = accounts.find((account) => isRecord(account) && account['active'] === true)
  return alias(isRecord(active) ? active['alias'] : undefined)
}

/** One model call counted in the window: its session, its agent, when it was made and its tokens. */
export interface SeatCall {
  readonly session: string
  readonly bot: string
  readonly at: number
  readonly usage: Usage
}

/** How many model calls a seat gap touches, and in how many sessions. */
export interface SeatGap {
  readonly calls: number
  readonly sessions: number
}

/** The seats' totals and each agent's main seat, with what the sources left uncertain. */
export interface SeatAttribution {
  readonly accounts: Record<string, AccountTotals>
  /** The seat holding most of each agent's weighted tokens. */
  readonly bots: ReadonlyMap<string, string>
  /** Calls whose seat round names another seat than the bot's seat-launch record in force. */
  readonly disagreements: SeatGap
  /** Calls no source places. */
  readonly unknown: SeatGap
}

/** The latest item at or before a time in a list oldest first, found by halving, since a week holds many calls. */
const latestAtOrBefore = <Item extends { readonly at: number }>(
  items: readonly Item[],
  at: number
): Item | undefined => {
  let low = 0
  let high = items.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((items[middle] as Item).at <= at) low = middle + 1
    else high = middle
  }
  return items[low - 1]
}

/**
 * The seat round's seat for a bot at a time: the latest round at or before it, where the rounds reach that far. A time
 * after the last round recorded is not covered, since a later round may not be in the store yet.
 */
const roundSeat = (sources: SeatSources, bot: string, at: number): string | undefined => {
  const last = sources.rounds.at(-1)
  if (last === undefined || at > last.at) return undefined
  return alias(latestAtOrBefore(sources.rounds, at)?.seats[bot])
}

/** The account the rig was on at a time: the latest switch's `to`, or, before the first switch, that switch's `from`. */
const switchedAccount = (sources: SeatSources, at: number): string | undefined =>
  // Called only where the rig records a switch, so where none came at or before the time, the first came after it.
  latestAtOrBefore(sources.switches, at)?.to ?? (sources.switches[0] as Switch).from

/** A gap's calls and the sessions they fall in. */
const tally = () => {
  let calls = 0
  const sessions = new Set<string>()
  return {
    add: (call: SeatCall): void => {
      calls += 1
      sessions.add(call.session)
    },
    gap: (): SeatGap => ({ calls, sessions: sessions.size })
  }
}

/**
 * Attributes each model call to the seat its bot held when the call was made, in the standard's order: the seat round
 * in force at the call; where the rounds do not cover it, the bot's latest seat-launch record at or before the call;
 * then the rig's account at the time from its switches; and only where the rig records no switch at all, the live
 * login. A call none of these places counts under `unknown`. A launch record in force that names another seat than the
 * round does not move the call, which stays with the round, and is counted as a gap.
 */
export const attributeSeats = async (
  calls: readonly SeatCall[],
  sources: SeatSources,
  liveLogin: () => Promise<string | undefined>
): Promise<SeatAttribution> => {
  // The live login is asked once at most, and only where the rig records no switch at all.
  let live: Promise<string | undefined> | undefined
  const liveSeat = (): Promise<string | undefined> => {
    live ??= liveLogin()
    return live
  }
  const totals = new Map<string, { readonly t: TokenCount; readonly bots: Set<string> }>()
  const byBot = new Map<string, Map<string, TokenCount>>()
  const disagreements = tally()
  const unknown = tally()
  for (const call of calls) {
    const round = roundSeat(sources, call.bot, call.at)
    const launched = latestAtOrBefore(sources.launches.get(call.bot) ?? [], call.at)?.seat
    if (round !== undefined && launched !== undefined && round !== launched) disagreements.add(call)
    const seat =
      round ??
      launched ??
      (sources.switches.length ? switchedAccount(sources, call.at) : await liveSeat()) ??
      UNKNOWN_ACCOUNT
    if (seat === UNKNOWN_ACCOUNT) unknown.add(call)
    const total = totals.get(seat) ?? { t: emptyCount(), bots: new Set<string>() }
    totals.set(seat, total)
    addCall(total.t, call.usage)
    total.bots.add(call.bot)
    const bySeat = byBot.get(call.bot) ?? new Map<string, TokenCount>()
    byBot.set(call.bot, bySeat)
    const count = bySeat.get(seat) ?? emptyCount()
    bySeat.set(seat, count)
    addCall(count, call.usage)
  }
  const accounts = Object.fromEntries(
    [...totals]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([seat, { t, bots }]) => [seat, { total: block(t), bots: [...bots].sort() }])
  )
  const bots = new Map(
    [...byBot].map(([bot, bySeat]) => {
      // The heaviest seat by its summed tokens' weight; among equals, the first by alias, so the choice does not
      // depend on reading order.
      const [[seat]] = [...bySeat]
        .map(([seat, count]) => [seat, weighted(count)] as const)
        .sort(([left, one], [right, other]) => other - one || left.localeCompare(right)) as [[string, number]]
      return [bot, seat]
    })
  )
  return { accounts, bots, disagreements: disagreements.gap(), unknown: unknown.gap() }
}
