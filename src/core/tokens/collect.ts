import { readClaudeCode } from './claude.ts'
import { readCodex } from './codex.ts'
import { TOKEN_WEIGHTS, TOKENS_SCHEMA, TOP_SESSIONS, type TokenData, tokenWindow, utc } from './model.ts'
import { attributeSeats, readSeatSources, type SeatGap } from './seats.ts'

export interface CollectOptions {
  /** The home folder whose `.claude` and `.codex` logs are read: this machine's own. */
  readonly home: string
  /** The machine's estate name. */
  readonly machine: string
  /** The window's end, in milliseconds. */
  readonly end: number
  /** When collection started, in milliseconds. */
  readonly taken: number
  /** The collector and its version, `ki tokens <version>`. */
  readonly method: string
  /** The Cairn store clone whose `data/account-switching/<machine>.jsonl` holds this rig's seat rounds, if one is found. */
  readonly store: string | undefined
  /** The user's XDG state home, under which Cairn keeps this machine's seat-launch records. */
  readonly stateHome: string
  /** The live login's account alias, asked only where the rig records no switch at all. */
  readonly liveLogin: () => Promise<string | undefined>
}

/** The heaviest sessions first, the earlier-read first among equals. */
export const heaviest = <Session extends { readonly w: number }>(sessions: readonly Session[]): Session[] =>
  [...sessions].sort((left, right) => right.w - left.w).slice(0, TOP_SESSIONS)

/**
 * One machine's data file; how many of its log files could not be read and so count as empty; and the model calls
 * whose seat-launch record disagreed with the seat round, and those no seat source placed.
 */
export interface CollectedTokens {
  readonly data: TokenData
  readonly unreadable: number
  readonly seats: { readonly disagreements: SeatGap; readonly unknown: SeatGap }
}

/**
 * One machine's totals for the window, read-only from its own logs, as a data file holding that machine's entries
 * under `machines`, `bots`, `top_sessions` and `codex`, with the count of log files it could not read.
 */
export const collectTokens = async (options: CollectOptions): Promise<CollectedTokens> => {
  const window = tokenWindow(options.end)
  const unreadable = { count: 0 }
  const claude = await readClaudeCode(options.home, window, options.machine, unreadable)
  const codex = await readCodex(options.home, window, unreadable)
  const seats = await attributeSeats(
    claude.seatCalls,
    await readSeatSources(options.store, options.machine, options.stateHome),
    options.liveLogin
  )
  const data: TokenData = {
    schema: TOKENS_SCHEMA,
    taken: utc(options.taken),
    method: options.method,
    window: { start: utc(window.start), end: utc(window.end) },
    weights: { ...TOKEN_WEIGHTS },
    machines: {
      [options.machine]: { files: claude.files, api_calls: claude.apiCalls, sessions: claude.sessions.length }
    },
    bots: Object.fromEntries(
      Object.entries(claude.agents).map(([slug, agent]) => {
        const account = seats.bots.get(slug)
        const { machine, ...rest } = agent
        // An agent with wakes but no call in the window has no seat to name.
        return [slug, account === undefined ? agent : { machine, account, ...rest }]
      })
    ),
    top_sessions: heaviest(claude.sessions),
    codex: { [options.machine]: codex },
    accounts: seats.accounts
  }
  return {
    data,
    unreadable: unreadable.count,
    seats: { disagreements: seats.disagreements, unknown: seats.unknown }
  }
}
