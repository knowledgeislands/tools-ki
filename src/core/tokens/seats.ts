import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type AccountTotals, block, emptyCount, isRecord, type TokenCount, weighted } from './model.ts'

/**
 * Seat attribution under the snapshot standard's Seats rule (§4.7): each Claude Code session counts whole under the seat
 * it was launched on, the seat in force at its first call, by account alias. The sources, in order: this rig's seat
 * rounds in the Cairn store, Cairn's seat-launch records on this machine, the rig's account-switching record, and the
 * live login. Only aliases, times and session identifiers are read from them; nothing else, never an email address or
 * a path, is kept.
 */

/** The store's account-switching records, `<rig>.jsonl`, holding the Beacon's seat rounds and the rig's switches. */
export const ACCOUNT_SWITCHING = join('data', 'account-switching')

/** Cairn's seat-launch records, `<slug>.json`, under the user's XDG state home. */
export const SEAT_LAUNCH = join('ki', 'cairn', 'seat-launch')

const LAUNCH_SCHEMA = 'cairn/seat-launch/v1'

/** The account of a session no source places. */
export const UNKNOWN_ACCOUNT = 'unknown'

/** An account alias: one word with no `@`, so an email address is never taken for one. */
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
  /** The seat each recorded launch took, by the session it launched. */
  readonly launches: ReadonlyMap<string, Launch>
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

/** The seat-launch records on this machine, by session; a record not in `cairn/seat-launch/v1` is passed over. */
const readLaunches = async (stateHome: string): Promise<Map<string, Launch>> => {
  const folder = join(stateHome, SEAT_LAUNCH)
  const launches = new Map<string, Launch>()
  for (const name of await readdir(folder).catch(() => [])) {
    if (!name.endsWith('.json')) continue
    const record = parsed(await readFile(join(folder, name), 'utf8').catch(() => ''))
    if (!isRecord(record) || record['schema'] !== LAUNCH_SCHEMA || typeof record['session'] !== 'string') continue
    const seat = alias(record['seat'])
    const at = time(record['at'])
    if (seat !== undefined && at !== undefined) launches.set(record['session'], { at, seat })
  }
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

/** One session's tokens in the window and its first call, whenever that fell. */
export interface SeatSession {
  readonly session: string
  readonly bot: string
  readonly t: TokenCount
  readonly first: number
}

/** Each session's seat, the seats' totals and each agent's main seat, with what the sources left uncertain. */
export interface SeatAttribution {
  readonly accounts: Record<string, AccountTotals>
  /** The seat holding most of each agent's weighted tokens. */
  readonly bots: ReadonlyMap<string, string>
  /** Sessions whose launch record names another seat than the seat round in force at their first call. */
  readonly disagreements: number
  /** Sessions no source places. */
  readonly unknown: number
}

const latestAtOrBefore = <Item extends { readonly at: number }>(items: readonly Item[], at: number) =>
  items.findLast((item) => item.at <= at)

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
  // Called only where the rig records a switch, so where none came at or before the time, one came after it.
  latestAtOrBefore(sources.switches, at)?.to ?? (sources.switches.find((entry) => entry.at > at) as Switch).from

/**
 * Attributes each session whole to the seat it was launched on, in the standard's order: the seat round in force at
 * its first call; a launch record for the session, whose launch came at or before that first call, wins over the round
 * and a disagreement is counted; then the rig's account at the time from its switches; and only where the rig records
 * no switch at all, the live login. A session none of these places counts under `unknown`.
 */
export const attributeSeats = async (
  sessions: readonly SeatSession[],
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
  const weights = new Map<string, Map<string, number>>()
  let disagreements = 0
  let unknown = 0
  for (const session of sessions) {
    const round = roundSeat(sources, session.bot, session.first)
    const launch = sources.launches.get(session.session)
    const launched = launch !== undefined && launch.at <= session.first ? launch.seat : undefined
    if (launched !== undefined && round !== undefined && launched !== round) disagreements += 1
    const seat =
      launched ??
      round ??
      (sources.switches.length ? switchedAccount(sources, session.first) : await liveSeat()) ??
      UNKNOWN_ACCOUNT
    if (seat === UNKNOWN_ACCOUNT) unknown += 1
    const total = totals.get(seat) ?? { t: emptyCount(), bots: new Set<string>() }
    totals.set(seat, total)
    for (const key of ['i', 'cc', 'cr', 'o', 'calls'] as const) total.t[key] += session.t[key]
    total.bots.add(session.bot)
    const bySeat = weights.get(session.bot) ?? new Map<string, number>()
    weights.set(session.bot, bySeat)
    bySeat.set(seat, (bySeat.get(seat) ?? 0) + weighted(session.t))
  }
  const accounts = Object.fromEntries(
    [...totals]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([seat, { t, bots }]) => [seat, { total: block(t), bots: [...bots].sort() }])
  )
  const bots = new Map(
    [...weights].map(([bot, bySeat]) => {
      // The heaviest seat; among equals, the first by alias, so the choice does not depend on reading order.
      const [[seat]] = [...bySeat].sort(([left, one], [right, other]) => other - one || left.localeCompare(right)) as [
        [string, number]
      ]
      return [bot, seat]
    })
  )
  return { accounts, bots, disagreements, unknown }
}
