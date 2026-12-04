import { KiError } from '../errors.ts'
import { heaviest } from './collect.ts'
import { type AgentTotals, type SessionTotals, TOKENS_SCHEMA, type TokenData } from './model.ts'
import { isCatchAll } from './orca.ts'

/** One input to a merge: a data file and where it came from, for errors. */
export interface MergeInput {
  readonly path: string
  readonly data: TokenData
}

/**
 * The merge rule for a catch-all class, such as unassigned chats, seen on more than one machine: it is kept apart per
 * machine by labelling it with the machine's name, as `other:misc@terra`. A label already carrying a machine stays.
 */
export const machineLabel = (slug: string, machine: string): string =>
  isCatchAll(slug) && !slug.includes('@') ? `${slug}@${machine}` : slug

const sameJson = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right)

/**
 * Combines per-machine data files into one holding every input machine's entries, with the ten heaviest sessions
 * across them. It stops where two inputs name the same machine, where their windows or weights differ, or where one
 * agent's slug appears on two machines with no merge rule for it.
 */
export const mergeTokens = (inputs: readonly MergeInput[], taken: string, method: string): TokenData => {
  const [first] = inputs as readonly [MergeInput, ...MergeInput[]]
  const merged: TokenData = {
    schema: TOKENS_SCHEMA,
    taken,
    method,
    window: first.data.window,
    weights: first.data.weights,
    machines: {},
    bots: {},
    top_sessions: [],
    codex: {}
  }
  const sessions: SessionTotals[] = []
  const machineOf = new Map<string, string>()
  for (const { path, data } of inputs) {
    if (!sameJson(data.window, first.data.window))
      throw new KiError(`${path} covers another window than ${first.path}; merge files collected for the same --end`)
    if (!sameJson(data.weights, first.data.weights))
      throw new KiError(`${path} records other weights than ${first.path}; merge files collected under one method`)
    for (const [machine, totals] of Object.entries(data.machines)) {
      if (machineOf.has(machine))
        throw new KiError(`${path} and ${machineOf.get(machine)} both hold machine ${machine}; merge each machine once`)
      machineOf.set(machine, path)
      merged.machines[machine] = totals
    }
    for (const [slug, agent] of Object.entries(data.bots) as [string, AgentTotals][]) {
      const label = machineLabel(slug, agent.machine)
      const existing = merged.bots[label]
      if (existing)
        throw new KiError(
          `agent ${label} appears on ${existing.machine} and ${agent.machine}, and no merge rule for it is set`,
          1,
          'give the agent one home machine, or collect one machine without it'
        )
      merged.bots[label] = agent
    }
    for (const session of data.top_sessions)
      sessions.push({ ...session, bot: machineLabel(session.bot, session.machine) })
    Object.assign(merged.codex, data.codex)
  }
  merged.top_sessions = heaviest(sessions)
  return merged
}
