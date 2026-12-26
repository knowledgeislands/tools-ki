import { KiError } from '../errors.ts'
import { heaviest } from './collect.ts'
import {
  type AccountTotals,
  type AgentTotals,
  block,
  emptyCount,
  type SessionTotals,
  TOKENS_SCHEMA,
  type TokenData
} from './model.ts'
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

/** Whether two flat objects, such as two windows or two sets of weights, hold the same values, whatever their order. */
const sameValues = (left: object, right: object): boolean => {
  const canonical = (value: object): string =>
    JSON.stringify(Object.entries(value).sort(([one], [other]) => one.localeCompare(other)))
  return canonical(left) === canonical(right)
}

/**
 * Each account's tokens summed across the inputs, with the agents that drew on it under their merged labels; none
 * where an input carries no `accounts`, since the sums would then not reach the estate's total.
 */
const mergeAccounts = (
  inputs: readonly MergeInput[],
  labels: readonly ReadonlyMap<string, string>[]
): Record<string, AccountTotals> | undefined => {
  if (inputs.some(({ data }) => data.accounts === undefined)) return undefined
  const sums = new Map<string, { readonly t: ReturnType<typeof emptyCount>; readonly bots: Set<string> }>()
  for (const [index, { data }] of inputs.entries())
    for (const [alias, account] of Object.entries(data.accounts as Record<string, AccountTotals>)) {
      const sum = sums.get(alias) ?? { t: emptyCount(), bots: new Set<string>() }
      sums.set(alias, sum)
      for (const key of ['i', 'cc', 'cr', 'o', 'calls'] as const) sum.t[key] += account.total[key]
      // An agent the input's accounts name but its agents do not keeps its slug.
      for (const slug of account.bots) sum.bots.add((labels[index] as ReadonlyMap<string, string>).get(slug) ?? slug)
    }
  return Object.fromEntries(
    [...sums]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([alias, { t, bots }]) => [alias, { total: block(t), bots: [...bots].sort() }])
  )
}

/**
 * Combines per-machine data files into one holding every input machine's entries, with the ten heaviest sessions
 * across them, and each account's tokens summed across them. It stops where two inputs name the same machine, where their windows or weights differ, or where one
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
  const labels: Map<string, string>[] = []
  for (const { path, data } of inputs) {
    const labelled = new Map<string, string>()
    labels.push(labelled)
    if (!sameValues(data.window, first.data.window))
      throw new KiError(
        `${path} covers another window than ${first.path}: it ends ${data.window.end}, not ${first.data.window.end}`,
        1,
        `collect it again on its machine with --end ${first.data.window.end}`
      )
    if (!sameValues(data.weights, first.data.weights))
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
      labelled.set(slug, label)
    }
    for (const session of data.top_sessions)
      sessions.push({
        ...session,
        bot: machineLabel(session.bot, session.machine),
        project_class: machineLabel(session.project_class, session.machine)
      })
    Object.assign(merged.codex, data.codex)
  }
  merged.top_sessions = heaviest(sessions)
  const accounts = mergeAccounts(inputs, labels)
  return accounts === undefined ? merged : { ...merged, accounts }
}
