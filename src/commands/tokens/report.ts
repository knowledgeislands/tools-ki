import {
  type AgentTotals,
  type PreviousSnapshot,
  RUN_JOBS,
  type RunBlock,
  type RunJob,
  type TokenBlock,
  type TokenData,
  WAKE_KINDS,
  type WakeKind,
  type WakeTotals
} from '../../core/tokens/index.ts'

/**
 * The report for people, §4.6, drawn from a data file alone: the change since the previous snapshot, the seven tables
 * of §4.5 with the figures §4.7 leaves derived worked out here, and the method. It writes no findings or
 * recommendations, which stay with `ki-env-tokenomics`' SNAPSHOT mode.
 */

/** What the report knows of the snapshot before: none named, named but not found, or its data file. */
export type PreviousState =
  | { readonly state: 'none' }
  | { readonly state: 'missing'; readonly stem: string }
  | ({ readonly state: 'found' } & PreviousSnapshot)

const grouped = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
// A change carries its sign, except one that rounds to zero, which shows as 0 or 0.0 rather than -0.0.
const signedGrouped = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0, signDisplay: 'exceptZero' })
const signedOneDecimal = new Intl.NumberFormat('en-GB', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero'
})

const millions = (value: number): string => oneDecimal.format(value / 1e6)
const thousands = (value: number): string => grouped.format(value / 1e3)
const whole = (value: number | null): string => (value === null ? '-' : grouped.format(value))
const share = (part: number, of: number, digits = 0): string => (of ? `${(100 * (part / of)).toFixed(digits)}%` : '-')

/** A measure's figures, and its change with a sign. */
interface Format {
  readonly figure: (value: number) => string
  readonly change: (delta: number) => string
}
const MILLIONS: Format = { figure: millions, change: (delta) => signedOneDecimal.format(delta / 1e6) }
const WHOLE: Format = { figure: whole, change: (delta) => signedGrouped.format(delta) }

const row = (...cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`
const table = (header: readonly string[], rows: readonly string[]): string =>
  [row(...header), row(...header.map(() => '---')), ...rows].join('\n')

const WAKE_LABELS: Readonly<Record<WakeKind, string>> = {
  owner: 'Owner',
  mail: 'Mail',
  notification: 'Task or run notification',
  automation: 'Automation',
  other_hook: 'Other: hook feedback',
  other_title: 'Other: chat-title request',
  other: 'Other'
}

type Agents = readonly (readonly [string, AgentTotals])[]

/** An agent's wakes with any kind this report does not know counted under `other`, as §4.7 sets. */
const knownWakes = (wakes: AgentTotals['wakes']): AgentTotals['wakes'] => {
  const known: AgentTotals['wakes'] = {}
  for (const [kind, wake] of Object.entries(wakes) as [string, WakeTotals][]) {
    const as: WakeKind = (WAKE_KINDS as readonly string[]).includes(kind) ? (kind as WakeKind) : 'other'
    const found = known[as]
    known[as] = found
      ? {
          n: found.n + wake.n,
          w: found.w + wake.w,
          tok: {
            i: found.tok.i + wake.tok.i,
            cc: found.tok.cc + wake.tok.cc,
            cr: found.tok.cr + wake.tok.cr,
            o: found.tok.o + wake.tok.o,
            calls: found.tok.calls + wake.tok.calls
          },
          noreply: found.noreply + wake.noreply,
          noreply_w: found.noreply_w + wake.noreply_w
        }
      : wake
  }
  return known
}

const byWeight = (data: TokenData): Agents =>
  // By name, then by weight: the sort is stable, so agents of equal weight keep their names' order.
  Object.entries(data.bots)
    .map(([slug, agent]): readonly [string, AgentTotals] => [slug, { ...agent, wakes: knownWakes(agent.wakes) }])
    .sort(([left], [right]) => left.localeCompare(right))
    .sort(([, left], [, right]) => right.total.w - left.total.w)

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

/** The estate's figures the change since the previous snapshot compares. */
const estateFigures = (data: TokenData) => {
  const agents = Object.values(data.bots)
  const wakes = agents.flatMap((agent) => Object.values(agent.wakes))
  const firstCalls = agents.map((agent) => agent.first_call)
  return {
    weighted: sum(agents.map((agent) => agent.total.w)),
    calls: sum(agents.map((agent) => agent.total.calls)),
    wakes: sum(wakes.map((wake) => wake.n)),
    noreply: sum(wakes.map((wake) => wake.noreply)),
    firstCallWeighted: sum(firstCalls.map((first) => first.weighted)),
    firstCalls: sum(firstCalls.map((first) => first.n)),
    cold: sum(firstCalls.map((first) => first.cold))
  }
}

const sinceLast = (data: TokenData, previous: PreviousState): string[] => {
  if (previous.state === 'none') return ['There is no earlier snapshot to compare with.']
  if (previous.state === 'missing')
    return [`The previous snapshot, ${previous.stem}, is not in this folder, so the change since it is not shown.`]
  const before = estateFigures(previous.data)
  const now = estateFigures(data)
  const changes = data.changes ?? []
  const measure = (label: string, then: number, current: number, format: Format): string =>
    row(label, format.figure(then), format.figure(current), format.change(current - then))
  const agents = [...new Set([...Object.keys(previous.data.bots), ...Object.keys(data.bots)])].sort()
  const agentWeight = (source: TokenData, slug: string): number => source.bots[slug]?.total.w ?? 0
  return [
    `Compared with ${previous.stem}, whose window ended ${previous.data.window.end}.`,
    '',
    changes.length
      ? changes.map((change) => `- ${change.at} · ${change.what} · ${change.ref}`).join('\n')
      : 'No changes since then are recorded in this data file.',
    '',
    table(
      ['Measure', previous.stem, 'This snapshot', 'Change'],
      [
        measure('~ Weighted (M)', before.weighted, now.weighted, MILLIONS),
        measure('Model calls', before.calls, now.calls, WHOLE),
        measure('Wakes', before.wakes, now.wakes, WHOLE),
        measure('NO_REPLY wakes', before.noreply, now.noreply, WHOLE),
        measure('~ First-call weighted (M)', before.firstCallWeighted, now.firstCallWeighted, MILLIONS),
        row('Cold-wake share', share(before.cold, before.firstCalls), share(now.cold, now.firstCalls), '')
      ]
    ),
    '',
    table(
      ['Agent', `~ Weighted (M), ${previous.stem}`, '~ Weighted (M), this snapshot', 'Change'],
      agents.map((slug) => measure(slug, agentWeight(previous.data, slug), agentWeight(data, slug), MILLIONS))
    )
  ]
}

const components = (tokens: TokenBlock): string[] => [
  millions(tokens.i),
  millions(tokens.cc),
  millions(tokens.cr),
  millions(tokens.o),
  millions(tokens.w)
]

const COMPONENT_HEADER = ['Fresh in', 'Cache write', 'Cache read', 'Output', '~ Weighted']

const byAgent = (data: TokenData, agents: Agents): string => {
  const total = { i: 0, cc: 0, cr: 0, o: 0, calls: 0, w: 0 }
  let sub = 0
  for (const [, agent] of agents) {
    for (const key of ['i', 'cc', 'cr', 'o', 'calls', 'w'] as const) total[key] += agent.total[key]
    sub += agent.kinds.sub?.w ?? 0
  }
  return table(
    ['Agent', 'Machine', ...COMPONENT_HEADER, 'Share', 'Subagent share', 'Calls'],
    [
      ...agents.map(([slug, agent]) =>
        row(
          slug,
          agent.machine,
          ...components(agent.total),
          share(agent.total.w, total.w, 1),
          share(agent.kinds.sub?.w ?? 0, agent.total.w),
          whole(agent.total.calls)
        )
      ),
      row(
        '**Total**',
        Object.keys(data.machines).join(', '),
        ...components(total),
        '100%',
        share(sub, total.w),
        whole(total.calls)
      )
    ]
  )
}

const byModel = (agents: Agents): string => {
  const models = new Map<string, TokenBlock>()
  for (const [, agent] of agents)
    for (const [model, tokens] of Object.entries(agent.models)) {
      const found = models.get(model) ?? { i: 0, cc: 0, cr: 0, o: 0, calls: 0, w: 0 }
      models.set(model, found)
      for (const key of ['i', 'cc', 'cr', 'o', 'calls', 'w'] as const) found[key] += tokens[key]
    }
  return table(
    ['Model', ...COMPONENT_HEADER, 'Calls'],
    [...models]
      .sort(([left], [right]) => left.localeCompare(right))
      .sort(([, left], [, right]) => right.w - left.w)
      .map(([model, tokens]) => row(model, ...components(tokens), whole(tokens.calls)))
  )
}

const wakesByKind = (agents: Agents): string => {
  const kinds = WAKE_KINDS.map((kind) => {
    const wakes = agents.flatMap(([, agent]) => agent.wakes[kind] ?? [])
    return {
      label: WAKE_LABELS[kind],
      n: sum(wakes.map((wake) => wake.n)),
      w: sum(wakes.map((wake) => wake.w)),
      noreply: sum(wakes.map((wake) => wake.noreply)),
      noreplyW: sum(wakes.map((wake) => wake.noreply_w))
    }
  })
  const line = (label: string, n: number, w: number, noreply: number, noreplyW: number): string =>
    row(label, whole(n), millions(w), n ? thousands(w / n) : '-', whole(noreply), millions(noreplyW), share(noreply, n))
  return table(
    [
      'Kind of wake',
      'Wakes',
      '~ Weighted (M)',
      '~ Mean per wake (k)',
      'NO_REPLY wakes',
      '~ NO_REPLY weighted (M)',
      'NO_REPLY share'
    ],
    [
      ...kinds.map((kind) => line(kind.label, kind.n, kind.w, kind.noreply, kind.noreplyW)),
      line(
        '**Total**',
        sum(kinds.map((kind) => kind.n)),
        sum(kinds.map((kind) => kind.w)),
        sum(kinds.map((kind) => kind.noreply)),
        sum(kinds.map((kind) => kind.noreplyW))
      )
    ]
  )
}

const wakesByAgent = (agents: Agents): string => {
  const counted = agents
    .map(([slug, agent]) => ({ slug, wakes: Object.values(agent.wakes), agent }))
    .filter((entry) => entry.wakes.length)
    .sort((left, right) => sum(right.wakes.map((wake) => wake.n)) - sum(left.wakes.map((wake) => wake.n)))
  return table(
    ['Agent', ...WAKE_KINDS.map((kind) => WAKE_LABELS[kind]), 'Total', 'NO_REPLY', '~ NO_REPLY weighted (M)'],
    counted.map(({ slug, wakes, agent }) =>
      row(
        slug,
        ...WAKE_KINDS.map((kind) => whole(agent.wakes[kind]?.n ?? 0)),
        whole(sum(wakes.map((wake) => wake.n))),
        whole(sum(wakes.map((wake) => wake.noreply))),
        millions(sum(wakes.map((wake) => wake.noreply_w)))
      )
    )
  )
}

const fixedReload = (agents: Agents): string[] => {
  const wakeCost = sum(agents.flatMap(([, agent]) => Object.values(agent.wakes).map((wake) => wake.w)))
  const firstCost = sum(agents.map(([, agent]) => agent.first_call.weighted))
  return [
    table(
      [
        'Agent',
        'First turns',
        'Median first-turn context',
        'Median context per call, main',
        'Median context per call, subagents',
        'Wakes with a first call',
        "Median context of a wake's first call",
        'Cold wakes',
        '~ First-call weighted (M)',
        '~ Reload per wake (k)',
        'First-call share of agent'
      ],
      agents.map(([slug, agent]) => {
        const first = agent.first_call
        return row(
          slug,
          whole(agent.first_turn_ctx_n),
          whole(agent.first_turn_ctx_median),
          whole(agent.ctx_median_main),
          whole(agent.ctx_median_sub),
          whole(first.n),
          whole(first.ctx_median),
          `${whole(first.cold)} (${share(first.cold, first.n)})`,
          millions(first.weighted),
          first.n ? thousands(first.weighted / first.n) : '-',
          share(first.weighted, agent.total.w)
        )
      })
    ),
    '',
    `First calls carry ${share(firstCost, wakeCost)} of all wake cost, ~${millions(firstCost)}M of ~${millions(wakeCost)}M weighted.`
  ]
}

const heaviestSessions = (data: TokenData): string =>
  table(
    [
      '#',
      'Agent',
      'Machine',
      'Kind',
      'Session',
      '~ Weighted (M)',
      'Cache read (M)',
      'Output (M)',
      'Calls',
      'Compactions',
      'First call',
      'Last call'
    ],
    data.top_sessions.map((session, index) =>
      row(
        index + 1,
        session.bot,
        session.machine,
        session.kind,
        session.session,
        millions(session.w),
        millions(session.t.cr),
        millions(session.t.o),
        whole(session.t.calls),
        whole(session.compactions),
        session.first.slice(0, 16),
        session.last.slice(0, 16)
      )
    )
  )

const otherRuntimes = (data: TokenData): string => {
  const rows = Object.entries(data.codex).flatMap(([machine, codex]) =>
    Object.entries(codex.by_model).map(([model, tokens]) =>
      row(
        'Codex',
        machine,
        model,
        whole(codex.files),
        whole(tokens.calls),
        millions(tokens.i),
        millions(tokens.cr),
        millions(tokens.o),
        millions(tokens.w)
      )
    )
  )
  return rows.length
    ? table(
        [
          'Runtime',
          'Machine',
          'Model',
          'Session files',
          'Calls',
          'Fresh in (M)',
          'Cached input (M)',
          'Output (M)',
          '~ Weighted (M)'
        ],
        rows
      )
    : "No other runtime's calls fall in the window."
}

const JOB_LABELS: Readonly<Record<RunJob, string>> = {
  review: 'Review',
  build: 'Build',
  research: 'Research',
  other: 'Other'
}

type RunTotals = Record<RunJob, Map<string, RunBlock>>

/** A data file's background runs summed over its agents, by job then model. */
const runTotals = (data: TokenData): RunTotals => {
  const totals = Object.fromEntries(RUN_JOBS.map((job) => [job, new Map<string, RunBlock>()])) as RunTotals
  for (const agent of Object.values(data.bots))
    for (const job of RUN_JOBS)
      for (const [model, tokens] of Object.entries(agent.runs?.[job] ?? {})) {
        const found = totals[job].get(model) ?? { i: 0, cc: 0, cr: 0, o: 0, calls: 0, w: 0, n: 0 }
        totals[job].set(model, found)
        for (const key of ['i', 'cc', 'cr', 'o', 'calls', 'w', 'n'] as const) found[key] += tokens[key]
      }
  return totals
}

/** The families of model, weakest to strongest, which the standard leaves to the reader to rank by. */
const TIERS = ['haiku', 'sonnet', 'opus', 'fable'] as const
const tier = (model: string): number => TIERS.findIndex((family) => model.includes(family))

/**
 * The strongest model among those that ran background work: the highest family, `fable` over `opus` over `sonnet`
 * over `haiku`, then the later version within a family. A model of no known family ranks last, whatever its name.
 */
const strongestModel = (...totals: readonly RunTotals[]): string | undefined =>
  totals
    .flatMap((total) => RUN_JOBS.flatMap((job) => [...total[job].keys()]))
    .sort((left, right) => tier(right) - tier(left) || right.localeCompare(left, 'en', { numeric: true }))[0]

const runsByJob = (data: TokenData, previous: PreviousState): string => {
  const now = runTotals(data)
  // A previous snapshot collected before the split has no `runs` to compare with: its change is unavailable, not zero.
  const before =
    previous.state === 'found' && Object.values(previous.data.bots).some((agent) => agent.runs !== undefined)
      ? runTotals(previous.data)
      : undefined
  const strongest = strongestModel(now, ...(before ? [before] : []))
  if (strongest === undefined) return 'No background runs fall in the window.'
  const onStrongest = (total: RunTotals | undefined, job: RunJob): number | undefined => {
    if (!total) return undefined
    const all = sum([...total[job].values()].map((tokens) => tokens.w))
    return all ? (total[job].get(strongest)?.w ?? 0) / all : undefined
  }
  const shareChange = (job: RunJob): string => {
    const then = onStrongest(before, job)
    const current = onStrongest(now, job)
    return then === undefined || current === undefined
      ? '-'
      : `${signedOneDecimal.format(100 * (current - then))} points`
  }
  const weightChange = (job: RunJob, model: string | undefined): string => {
    if (!before) return '-'
    const pick = (total: RunTotals): number =>
      model === undefined ? sum([...total[job].values()].map((tokens) => tokens.w)) : (total[job].get(model)?.w ?? 0)
    return MILLIONS.change(pick(now) - pick(before))
  }
  const rows = RUN_JOBS.flatMap((job) => {
    const models = [...now[job]].sort(([, left], [, right]) => right.w - left.w)
    if (!models.length) return []
    const all = { i: 0, cc: 0, cr: 0, o: 0, calls: 0, w: 0, n: 0 }
    for (const [, tokens] of models)
      for (const key of ['i', 'cc', 'cr', 'o', 'calls', 'w', 'n'] as const) all[key] += tokens[key]
    const line = (label: string, model: string, tokens: RunBlock, onStrong: string, change: string): string =>
      row(label, model, whole(tokens.n), whole(tokens.calls), ...components(tokens), onStrong, change)
    return [
      ...models.map(([model, tokens]) => line(JOB_LABELS[job], model, tokens, '', weightChange(job, model))),
      line(
        `**${JOB_LABELS[job]}**`,
        'all',
        all,
        `${share(now[job].get(strongest)?.w ?? 0, all.w)} (${shareChange(job)})`,
        weightChange(job, undefined)
      )
    ]
  })
  return [
    'Claude Code background runs only; Codex runs are not included. The job of a run is a keyword heuristic on its agent type and description, not a recorded fact.',
    '',
    `Runs are background subagent runs; a run that used more than one model counts once under each. The strongest model is ${strongest}; the share column is each job's weighted tokens on it, with its change since the previous snapshot.`,
    '',
    table(
      ['Job', 'Model', 'Runs', 'Calls', ...COMPONENT_HEADER, `Share on ${strongest}`, '~ Weighted change (M)'],
      rows
    )
  ].join('\n')
}

const method = (data: TokenData, gaps: readonly string[]): string[] => {
  const weights = data.weights
  return [
    `Collected by ${data.method} under \`ki-env-tokenomics\`' snapshot standard, format \`${data.schema}\`, taken ${data.taken}.`,
    `The window is ${data.window.start} to ${data.window.end}.`,
    `Weights: fresh input ${weights.i}, cache write ${weights.cc}, cache read ${weights.cr}, output ${weights.o}; weighted figures, marked ~, are a relative measure, not money.`,
    '',
    ...Object.entries(data.machines).map(
      ([machine, totals]) =>
        `- ${machine}: ${whole(totals.files)} Claude Code log files, ${whole(totals.api_calls)} model calls, ${whole(totals.sessions)} sessions.`
    ),
    ...(gaps.length ? ['', `Gaps: ${gaps.join('; ')}.`] : [])
  ]
}

/**
 * The report for a data file: its title, the change since the previous snapshot, the tables and the method, with the
 * gaps the run that made it knows of, such as logs it could not read (§4.8).
 */
export const renderTokenReport = (
  title: string,
  data: TokenData,
  previous: PreviousState,
  gaps: readonly string[] = []
): string => {
  const agents = byWeight(data)
  const anyWakes = agents.some(([, agent]) => Object.keys(agent.wakes).length)
  const noWakes = [
    'No wakes are recorded: no host adapter recognised these agents, so this snapshot reports by session.'
  ]
  return [
    `# Token snapshot ${title}`,
    '',
    'Tokens in millions (M) or thousands (k) unless stated; weighted figures are marked ~.',
    '',
    '## Since the last snapshot',
    '',
    ...sinceLast(data, previous),
    '',
    '## Tables',
    '',
    '### By agent',
    '',
    byAgent(data, agents),
    '',
    '### By model',
    '',
    byModel(agents),
    '',
    '### Wakes by kind',
    '',
    ...(anyWakes ? ['Main chats only.', '', wakesByKind(agents)] : noWakes),
    '',
    '### Wakes by agent',
    '',
    ...(anyWakes ? [wakesByAgent(agents)] : noWakes),
    '',
    '### Fixed reload',
    '',
    'Context is fresh input, cache write and cache read of one call; a cold wake is one whose first call wrote more than half its context to the cache.',
    '',
    ...fixedReload(agents),
    '',
    '### Heaviest sessions',
    '',
    heaviestSessions(data),
    '',
    '### Other runtimes',
    '',
    otherRuntimes(data),
    '',
    '### Background runs by model and job',
    '',
    runsByJob(data, previous),
    '',
    '## Method',
    '',
    ...method(data, gaps),
    ''
  ].join('\n')
}
