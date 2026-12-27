import { basename } from 'node:path'
import { Command, Option } from 'commander'
import type { KiContext } from '../../context.ts'
import { grammarError, KiExit } from '../../core/errors.ts'
import {
  compareSelection,
  holdReasons,
  type Idea,
  isOpenWorkItem,
  listRoadmapItems,
  migrateRoadmap,
  moveRoadmapItem,
  pruneRoadmap,
  type RoadmapGrouping,
  type RoadmapItemResult,
  type RoadmapOperationContext,
  type RoadmapStatisticsResult,
  roadmapReport,
  roadmapStatisticsForSelection,
  UNASSIGNED_GROUP,
  WORK_ITEM_ASSIGNEE,
  type WorkItem,
  type WorkItemGroup,
  type WorkItemHold,
  workItemHorizons,
  workItemLane,
  workItemLanes,
  workItemStatuses
} from '../../core/work/index.ts'
import { presentation, renderMatrixTable, renderTree, type TreeEntry } from '../presentation/index.ts'
import { cairnStoreLocator } from '../shared/cairn-store.ts'
import { type RoadmapTextOptions, renderRoadmapItem, roadmapLinkLegend } from './roadmap-links.ts'

interface RoadmapOptions {
  readonly by?: string
  readonly horizon?: readonly string[]
  readonly status?: string
  readonly assignee?: string
  readonly aggregate?: boolean
  readonly format?: string
  readonly links: 'compact' | 'all'
}

type RepositorySelection = () => {
  readonly repositories: readonly string[]
  readonly territory?: string
  readonly filters?: readonly string[]
  readonly estate?: boolean
  readonly principals?: boolean
}

/** Within one lane, the furthest-advanced lifecycle first. */
const statusOrder = ['awaiting-review', 'in-progress', 'ready', 'draft', 'triage', 'done', 'cancelled'] as const

const operationContext = (context: KiContext): RoadmapOperationContext => ({
  configurationDirectory: context.paths.config,
  stateDirectory: context.paths.state,
  workingDirectory: context.workingDirectory,
  homeDirectory: context.homeDirectory,
  store: cairnStoreLocator(context),
  now: context.now
})

type ItemOrder = (left: WorkItem, right: WorkItem) => number

/**
 * The selection order within a lane, keeping each repository's records together so that a multi-repository view
 * implies no cross-repository priority order.
 */
const selectionOrder = (results: readonly Pick<RoadmapItemResult, 'items'>[]): ItemOrder => {
  const repository = new Map<WorkItem, number>()
  results.forEach((result, index) => {
    for (const item of result.items ?? []) repository.set(item, index)
  })
  const items = [...repository.keys()]
  const selection = compareSelection(new Set(items.filter(isOpenWorkItem).map((item) => item.id)))
  return (left, right) => (repository.get(left) as number) - (repository.get(right) as number) || selection(left, right)
}

const orderItemsForText = (items: readonly WorkItem[], order: ItemOrder): readonly WorkItem[] =>
  [...items].sort(
    (left, right) =>
      workItemLanes.indexOf(workItemLane(left)) - workItemLanes.indexOf(workItemLane(right)) ||
      order(left, right) ||
      statusOrder.indexOf(left.status) - statusOrder.indexOf(right.status) ||
      left.id.localeCompare(right.id)
  )

/** Lane groups in report order: now, next, soon, future, hold, triage, then done and cancelled. */
const laneEntries = (items: readonly WorkItem[], options: RoadmapTextOptions, order: ItemOrder): readonly TreeEntry[] =>
  workItemLanes.flatMap((lane) => {
    const group = orderItemsForText(
      items.filter((item) => workItemLane(item) === lane),
      order
    )
    return group.length
      ? [{ label: `${lane} (${group.length})`, children: group.map((item) => renderRoadmapItem(item, options)) }]
      : []
  })

type GroupedResult = Pick<RoadmapItemResult, 'grouping' | 'items' | 'warnings'>

interface MergedGroup {
  readonly name: string
  readonly lifecycle?: string
  readonly items: readonly WorkItem[]
  /** The group's waiting ideas, read from the Capital and linked upwards to its Project or theme. */
  readonly ideas: readonly Idea[]
}

/**
 * Merges every repository's groups by registry identity, so `territory/slug` and a local `slug` naming one Project
 * share a group. A slug keeps its territory only when no selected repository belongs to that territory or when the
 * slug names groups in more than one territory. Named groups come first and the explicit unassigned group last.
 */
const mergedGroups = (results: readonly GroupedResult[]): readonly MergedGroup[] => {
  const owned = new Set(results.flatMap((result) => (result.grouping ? [result.grouping.ownTerritory] : [])))
  const groups = new Map<
    string,
    { readonly group: WorkItemGroup; readonly items: WorkItem[]; readonly ideas: Idea[] }
  >()
  const entry = (group: WorkItemGroup) => {
    const key = group.reference ? `${group.reference.territory}\n${group.reference.slug}` : group.group
    const found = groups.get(key) ?? { group, items: [], ideas: [] }
    groups.set(key, found)
    return found
  }
  // Repositories of one territory share its Capital's ideas, so each idea is placed once.
  const placed = new Set<string>()
  for (const { grouping, items } of results) {
    // A repository without a roadmap carries no grouping; a grouping covers every listed item.
    if (!grouping) continue
    for (const item of items as readonly WorkItem[])
      entry(grouping.groups.get(item.id) as WorkItemGroup).items.push(item)
    for (const { capital, idea, group } of grouping.ideas) {
      const key = `${capital}\n${idea.path}`
      if (placed.has(key)) continue
      placed.add(key)
      entry(group).ideas.push(idea)
    }
  }
  const territories = new Map<string, number>()
  for (const { group } of groups.values())
    if (group.reference) territories.set(group.reference.slug, (territories.get(group.reference.slug) ?? 0) + 1)
  const name = ({ group, reference }: WorkItemGroup): string =>
    !reference
      ? group
      : (owned.has(reference.territory) && territories.get(reference.slug) === 1) || !reference.name
        ? reference.slug
        : `${reference.name}/${reference.slug}`
  return [...groups.values()]
    .map(({ group, items, ideas }) => ({
      name: name(group),
      ...(group.lifecycle ? { lifecycle: group.lifecycle } : {}),
      items,
      ideas
    }))
    .sort(
      (left, right) =>
        Number(left.name === UNASSIGNED_GROUP) - Number(right.name === UNASSIGNED_GROUP) ||
        left.name.localeCompare(right.name)
    )
}

/** A group's name with its Project lifecycle from the registry, when it declares one. */
const groupName = (group: MergedGroup): string => (group.lifecycle ? `${group.name} [${group.lifecycle}]` : group.name)

const groupedEntries = (
  results: readonly RoadmapItemResult[],
  by: RoadmapGrouping,
  options: RoadmapTextOptions
): readonly TreeEntry[] => {
  const order = selectionOrder(results)
  return mergedGroups(results).map((group) => ({
    label: `${group.name === UNASSIGNED_GROUP ? group.name : `${by} ${groupName(group)}`} (${group.items.length})`,
    children: [
      ...orderItemsForText(group.items, order).map((item) => renderRoadmapItem(item, { ...options, lane: true })),
      ...(group.ideas.length
        ? [{ label: `ideas (${group.ideas.length})`, children: group.ideas.map((idea) => ({ label: ideaLine(idea) })) }]
        : [])
    ]
  }))
}

/** A waiting idea: its title, the member repository it would land in, and its file in the Capital. */
const ideaLine = (idea: Idea): string =>
  `${idea.title}${idea.repository ? ` for ${idea.repository}` : ''} — ${idea.path}${idea.unmoved ? ' [not yet moved]' : ''}`

/** Registry warnings for grouped output, then unknown record fields; they never change the exit status. */
const groupingWarningLines = (results: readonly GroupedResult[]): readonly string[] => [
  ...new Set(
    results.flatMap((result) => [
      ...(result.grouping?.registryWarnings ?? []),
      ...[...(result.grouping?.groups.entries() ?? [])].flatMap(([id, group]) =>
        group.warning ? [`${id}: ${group.warning}`] : []
      ),
      ...(result.warnings ?? [])
    ])
  )
]

const groupingWarnings = (results: readonly GroupedResult[]): readonly TreeEntry[] => {
  const warnings = groupingWarningLines(results)
  return warnings.length
    ? [
        {
          label: `warnings (${warnings.length})`,
          children: warnings.map((warning) => ({ label: `${presentation('status.warn').terminal} ${warning}` }))
        }
      ]
    : []
}

/** One line per field migration window gap in the listed records, for owners to backfill by judgement. */
const gapEntries = (items: readonly WorkItem[]): readonly TreeEntry[] => {
  const gaps = items.flatMap((item) => (item.gaps ?? []).map((gap) => `${item.id}: ${gap}`))
  return gaps.length
    ? [
        {
          label: `gaps (${gaps.length})`,
          children: gaps.map((gap) => ({ label: `${presentation('status.warn').terminal} ${gap}` }))
        }
      ]
    : []
}

const gapCount = (items: readonly WorkItem[]): number => items.filter((item) => item.gaps).length

/** Counts shared by every list summary; the Now count is a signal, never a cap. */
const itemSummary = (items: readonly WorkItem[]): string => {
  const count = (predicate: (item: WorkItem) => boolean) => items.filter(predicate).length
  const done = count((item) => item.status === 'done')
  const cancelled = count((item) => item.status === 'cancelled')
  const legacy = count((item) => Boolean(item.legacy))
  const gaps = gapCount(items)
  return (
    `ITEMS=${items.length} NOW=${count((item) => workItemLane(item) === 'now')} ` +
    `NOT_DONE=${items.length - done - cancelled} DONE=${done}` +
    (cancelled ? ` CANCELLED=${cancelled}` : '') +
    (legacy ? ` LEGACY=${legacy}` : '') +
    (gaps ? ` GAPS=${gaps}` : '')
  )
}

const renderTextResult = (result: RoadmapItemResult, options: RoadmapTextOptions): string => {
  const context = [
    { label: `${presentation('entity.repository').terminal} ${basename(result.repository)} (${result.repository})` }
  ]
  const items = result.items ?? []
  const faults = result.faults ?? []
  const roadmap = result.diagnostic
    ? [{ label: `${presentation('status.unavailable').terminal} ${result.diagnostic}` }]
    : result.roadmap === 'absent'
      ? [{ label: `${presentation('status.skip').terminal} no roadmap` }]
      : [
          ...laneEntries(items, options, selectionOrder([result])),
          ...faults.map((fault) => ({
            label: `${presentation('status.unavailable').terminal} ${fault.message}`
          }))
        ]
  return renderTree({
    title: 'KI REPO ROADMAP',
    context,
    entries: [
      { label: `roadmap (${items.length})`, children: roadmap },
      ...gapEntries(items),
      ...groupingWarnings([result]),
      ...roadmapLinkLegend(items, options),
      { label: `summary: ${itemSummary(items)}` }
    ]
  }).join('\n')
}

const renderAggregateResult = (results: readonly RoadmapItemResult[], options: RoadmapTextOptions): string => {
  const entries: TreeEntry[] = []
  const items = results.flatMap((result) => result.items ?? [])
  const absent = results.filter((result) => result.roadmap === 'absent')
  const diagnostics = results.filter((result) => result.diagnostic)
  const faultEntries = results.flatMap((result) =>
    (result.faults ?? []).map((fault) => ({
      label: `${presentation('status.unavailable').terminal} ${basename(result.repository)}: ${fault.message}`
    }))
  )
  const by = results.find((result) => result.grouping)?.grouping?.by
  entries.push({
    label: `roadmap (${items.length})`,
    children: by ? groupedEntries(results, by, options) : laneEntries(items, options, selectionOrder(results))
  })
  entries.push(...gapEntries(items))
  entries.push(...groupingWarnings(results))
  entries.push(...roadmapLinkLegend(items, options))
  if (absent.length)
    entries.push({
      label: `no roadmap (${absent.length})`,
      children: absent.map((result) => ({
        label: `${presentation('entity.repository').terminal} ${basename(result.repository)}`
      }))
    })
  if (diagnostics.length || faultEntries.length)
    entries.push({
      label: `diagnostics (${diagnostics.length + faultEntries.length})`,
      children: [
        ...diagnostics.map((result) => ({
          label: `${presentation('status.unavailable').terminal} ${basename(result.repository)}: ${result.diagnostic}`
        })),
        ...faultEntries
      ]
    })
  entries.push({
    label:
      `summary: REPOSITORIES=${results.length} ROADMAPS=${results.length - absent.length} ` +
      `NO_ROADMAP=${absent.length} ${itemSummary(items)}`
  })
  return renderTree({ title: 'KI AGGREGATE ROADMAP', entries }).join('\n')
}

const statusLabels = {
  triage: 't',
  draft: 'd',
  ready: 'r',
  'in-progress': 'ip',
  'awaiting-review': 'ar',
  done: 'x',
  cancelled: 'c'
} as const

/** One summary cell: per-status counts and the total, or a dash for none. */
const summaryCell = (items: readonly WorkItem[]): string => {
  const counts = workItemStatuses.flatMap((status) => {
    const value = items.filter((item) => item.status === status).length
    return value ? [`${statusLabels[status]}=${value}`] : []
  })
  return items.length ? [...counts, `Σ=${items.length}`].join(' ') : '—'
}

const laneCells = (items: readonly WorkItem[]): readonly string[] => [
  ...workItemLanes.map((lane) => summaryCell(items.filter((item) => workItemLane(item) === lane))),
  summaryCell(items)
]

const groupHeadings: Readonly<Record<RoadmapGrouping, string>> = {
  project: 'Project',
  theme: 'Theme',
  area: 'Area'
}

const renderSummaryResult = (results: readonly RoadmapItemResult[], by?: RoadmapGrouping): string => {
  const names = results.map((result) => basename(result.repository))
  const labels = results.map((result, index) =>
    names.indexOf(names[index] as string) === names.lastIndexOf(names[index] as string)
      ? (names[index] as string)
      : result.repository
  )
  // Project and theme rows count each group's waiting ideas beside its records; an area has none.
  const withIdeas = by === 'project' || by === 'theme'
  const ideaCell = (count: number): readonly string[] => (withIdeas ? [count ? String(count) : '—'] : [])
  const groups = by ? mergedGroups(results) : []
  const rows = by
    ? groups.map((group) => [groupName(group), ...laneCells(group.items), ...ideaCell(group.ideas.length)])
    : results.map((result, index) => {
        const unavailable = Boolean(result.diagnostic)
        const absent = result.roadmap === 'absent'
        return [
          labels[index] as string,
          ...(unavailable || absent
            ? Array.from({ length: workItemLanes.length + 1 }, () => (unavailable ? '?' : '—'))
            : laneCells(result.items as readonly WorkItem[]))
        ]
      })
  const items = results.flatMap((result) => result.items ?? [])
  const table = renderMatrixTable(
    'KI REPO ROADMAP SUMMARY',
    [by ? groupHeadings[by] : 'Repository', ...workItemLanes, 'Σ', ...(withIdeas ? ['Ideas'] : [])],
    rows,
    ['Σ', ...laneCells(items), ...ideaCell(groups.reduce((total, group) => total + group.ideas.length, 0))]
  )
  const warnings = groupingWarningLines(results)
  const diagnostics = results.flatMap((result, index) => [
    ...(result.diagnostic ? [`  ${labels[index]}: ${result.diagnostic}`] : []),
    ...(result.faults ?? []).map((fault) => `  ${labels[index]}: ${fault.message}`)
  ])
  const absent = results.flatMap((result, index) => (result.roadmap === 'absent' ? [labels[index]] : []))
  const gaps = gapCount(items)
  return [
    ...table,
    't=triage d=draft r=ready ip=in-progress ar=awaiting-review x=done c=cancelled; Σ=total',
    '— no items; ? unavailable',
    ...(withIdeas
      ? ["Ideas: waiting ideas from the Capital's docs/ideas/, and any not yet moved from +/_harbour/"]
      : []),
    ...(absent.length ? [`No roadmap: ${absent.join(', ')}`] : []),
    ...(gaps ? [`Gaps: ${gaps} record(s) in the field migration window; ki repo roadmap list names each`] : []),
    ...(diagnostics.length ? ['Diagnostics (counts include valid items only)', ...diagnostics] : []),
    ...(warnings.length ? ['Warnings', ...warnings.map((warning) => `  ${warning}`)] : [])
  ].join('\n')
}

const parseDuration = (value: string): number => {
  const match = /^(\d+)([smhd])$/.exec(value)
  if (!match || Number(match[1]) < 1) throw grammarError('stale-after must be a positive duration such as 7d')
  const multipliers: Readonly<Record<string, number>> = { s: 1, m: 60, h: 3600, d: 86400 }
  return Number(match[1]) * (multipliers[match[2] as string] as number)
}

const metric = (value: number | undefined): string => {
  if (value === undefined) return 'n/a'
  const days = Math.floor(value / 86_400)
  const hours = Math.floor((value % 86_400) / 3_600)
  const minutes = Math.floor((value % 3_600) / 60)
  const seconds = value % 60
  return (
    [days ? `${days}d` : '', hours ? `${hours}h` : '', minutes ? `${minutes}m` : '', seconds ? `${seconds}s` : '']
      .filter(Boolean)
      .join(' ') || '0s'
  )
}

const renderStatisticsText = (
  generatedAt: string,
  staleAfterSeconds: number | undefined,
  results: readonly RoadmapStatisticsResult[],
  aggregate: NonNullable<RoadmapStatisticsResult['statistics']>
): string => {
  const renderedResults: readonly RoadmapStatisticsResult[] =
    results.length > 1 ? [...results, { repository: 'aggregate', statistics: aggregate, faults: [] }] : results
  return renderTree({
    title: 'KI REPO ROADMAP STATISTICS',
    context: [
      { label: `generated ${generatedAt}` },
      ...(staleAfterSeconds ? [{ label: `stale after ${metric(staleAfterSeconds)}` }] : [])
    ],
    entries: renderedResults.map((result) => {
      if (result.roadmap) return { label: `${basename(result.repository)}: no roadmap` }
      /* v8 ignore next -- target resolution fails before a statistics report can receive a repository diagnostic. */
      if (result.diagnostic)
        return {
          label: `${presentation('status.unavailable').terminal} ${basename(result.repository)}: ${result.diagnostic}`
        }
      const statistics = result.statistics
      /* v8 ignore next -- roadmapStatisticsForSelection always projects statistics when a result is neither absent nor diagnostic. */
      if (!statistics)
        return { label: `${presentation('status.unavailable').terminal} ${basename(result.repository)}: unavailable` }
      return {
        label: `${basename(result.repository)}: ITEMS=${statistics.items} NOT_DONE=${statistics.active}`,
        children: [
          { label: `age: MEDIAN=${metric(statistics.medianAgeSeconds)} MAX=${metric(statistics.maximumAgeSeconds)}` },
          {
            label: `inactivity: MEDIAN=${metric(statistics.medianInactivitySeconds)} MAX=${metric(statistics.maximumInactivitySeconds)}`
          },
          ...(staleAfterSeconds === undefined
            ? []
            : [{ label: `stale (${statistics.stale.length}): ${statistics.stale.join(', ') || 'none'}` }]),
          ...(statistics.futureTimestamps.length
            ? [
                {
                  label: `${presentation('status.unavailable').terminal} future timestamps: ${statistics.futureTimestamps.join(', ')}`
                }
              ]
            : []),
          ...result.faults.map((fault) => ({
            label: `${presentation('status.unavailable').terminal} ${fault.message}`
          }))
        ]
      }
    })
  }).join('\n')
}

/** Accumulates `--horizon` values, each of which may be a comma-separated list. */
const collectHorizons = (value: string, previous: readonly string[] = []): readonly string[] => [
  ...previous,
  ...value.split(',').map((horizon) => horizon.trim())
]

const selectedHorizons = (horizons: readonly string[] = []): readonly string[] => {
  if (horizons.some((horizon) => !workItemHorizons.includes(horizon as (typeof workItemHorizons)[number])))
    throw grammarError(`roadmap list --horizon must be one of ${workItemHorizons.join(', ')}`)
  return [...new Set(horizons)]
}

const byOption = (description: string): Option =>
  new Option(
    '--by <grouping>',
    `${description}: by Project or by theme from the Project registry, or by fixed area`
  ).choices(['project', 'theme', 'area'])

const listCommand = (context: KiContext, selectedRepositories: RepositorySelection): Command =>
  new Command('list')
    .description('list governed work items')
    .option('--aggregate', 'render one selected-set roadmap inventory')
    .option('--horizon <horizons>', 'only items at these horizons: comma-separated or repeated', collectHorizons)
    .option('--status <status>', 'only items at this status')
    .option('--assignee <holder>', 'only items held by this assignee, or none for unassigned items')
    .addOption(byOption('group text output across the selected set; implies --aggregate'))
    .option('--format <text|json>', 'render roadmap evidence as text or versioned JSON', 'text')
    .addOption(
      new Option('--links <compact|all>', 'show compact task references or nested tasks and URLs in text output')
        .choices(['compact', 'all'])
        .default('compact')
    )
    .action(async (options: RoadmapOptions) => {
      if (options.format !== 'text' && options.format !== 'json')
        throw grammarError('roadmap list --format must be text or json')
      const horizons = selectedHorizons(options.horizon)
      if (options.status && !workItemStatuses.includes(options.status as (typeof workItemStatuses)[number]))
        throw grammarError(`roadmap list --status must be one of ${workItemStatuses.join(', ')}`)
      if (options.assignee && options.assignee !== 'none' && !WORK_ITEM_ASSIGNEE.test(options.assignee))
        throw grammarError(
          'roadmap list --assignee must be owner, work/<id>, run/<name>, person/<handle>, repo/<name> or none'
        )
      if (options.by && options.format === 'json') throw grammarError('roadmap list --by applies only to text output')
      const { results } = await listRoadmapItems(operationContext(context), selectedRepositories(), {
        horizons,
        status: options.status,
        ...(options.assignee ? { assignee: options.assignee } : {}),
        includeProjection: options.format === 'json',
        ...(options.by ? { by: options.by as RoadmapGrouping } : {})
      })
      const textOptions: RoadmapTextOptions = {
        links: options.links,
        dim: Boolean(context.stdout.isTTY && !context.environment['NO_COLOR'] && context.environment['TERM'] !== 'dumb')
      }
      const output =
        options.format === 'json'
          ? JSON.stringify(roadmapReport(results), null, 2)
          : options.aggregate || options.by
            ? renderAggregateResult(results, textOptions)
            : results.map((result) => renderTextResult(result, textOptions)).join('\n\n')
      context.stdout.write(`${output}\n`)
      if (results.some((result) => result.diagnostic || result.faults?.length)) throw new KiExit(1)
    })

const summaryCommand = (context: KiContext, selectedRepositories: RepositorySelection): Command =>
  new Command('summary')
    .description('summarize roadmap item counts')
    .addOption(byOption('count by group across the selected set instead of by repository'))
    .action(async (options: { readonly by?: RoadmapGrouping }) => {
      const { results } = await listRoadmapItems(
        operationContext(context),
        selectedRepositories(),
        options.by ? { by: options.by } : {}
      )
      context.stdout.write(`${renderSummaryResult(results, options.by)}\n`)
      if (results.some((result) => result.diagnostic || result.faults?.length)) throw new KiExit(1)
    })

const statsCommand = (context: KiContext, selectedRepositories: RepositorySelection): Command =>
  new Command('stats')
    .description('report roadmap age and inactivity')
    .option('--stale-after <duration>', 'report not-done records inactive for at least this duration')
    .option('--format <format>', 'output format: text or json', 'text')
    .action(async (options: { readonly staleAfter?: string; readonly format: string }) => {
      if (options.format !== 'text' && options.format !== 'json') throw grammarError('format must be text or json')
      const staleAfterSeconds = options.staleAfter ? parseDuration(options.staleAfter) : undefined
      const report = await roadmapStatisticsForSelection(
        operationContext(context),
        selectedRepositories(),
        staleAfterSeconds
      )
      if (options.format === 'json') context.stdout.write(`${JSON.stringify({ version: 1, ...report })}\n`)
      else
        context.stdout.write(
          `${renderStatisticsText(report.generatedAt, report.staleAfterSeconds, report.results, report.aggregate)}\n`
        )
      if (
        report.results.some(
          (result) => result.diagnostic || result.faults.length || result.statistics?.futureTimestamps.length
        )
      )
        throw new KiExit(1)
    })

const pruneCommand = (context: KiContext, selectedRepositories: RepositorySelection): Command =>
  new Command('prune')
    .description('delete done or cancelled governed work items and commit the deletions')
    .argument('[id]', 'canonical done or cancelled work-item identifier')
    .option('--no-commit', 'delete the records without staging or committing them')
    .option('--dry-run', 'report the records and commits a prune would make without changing anything')
    .option('--standing', 'prune only records terminal for 7 days whose commits have landed upstream')
    .addHelpText(
      'after',
      '\nBy default each repository with records to prune gets one commit containing\n' +
        'exactly their deletions, with the subject\n' +
        '"chore(roadmap): prune <N> done work record(s)" and one "- <ID>" body line per\n' +
        'record. Commit hooks run. Before deleting anything, the command refuses when a\n' +
        'repository is not a Git work tree, has staged changes, or holds a selected\n' +
        'record that is untracked or modified. A failed commit restores the records,\n' +
        'and a commit that a hook widened with other paths is reported as an error.\n' +
        '--no-commit only deletes the records and skips those Git checks. --dry-run\n' +
        'makes the same selection and checks, then reports without deleting or\n' +
        'committing.\n' +
        '\n' +
        '--standing applies the standing prune: it keeps only records\n' +
        'whose done or cancelled state was first committed at least 7 days ago, and\n' +
        'whose terminal commit, with every commit of the repository the record names,\n' +
        'is on the upstream default branch (origin/HEAD, else origin/main or\n' +
        'origin/master, as last fetched). Each other terminal record stays and gets a\n' +
        '"not due" line with its reason. It never closes or cancels a record, and it\n' +
        'cannot be combined with an identifier.'
    )
    .action(
      async (
        id: string | undefined,
        options: { readonly commit: boolean; readonly dryRun?: boolean; readonly standing?: boolean }
      ) => {
        const dryRun = Boolean(options.dryRun)
        const standing = Boolean(options.standing)
        if (standing && id !== undefined)
          throw grammarError('roadmap prune --standing selects records itself; omit the identifier')
        const removed = await pruneRoadmap(
          { ...operationContext(context), runner: context.runner, environment: context.environment },
          selectedRepositories(),
          id,
          { commit: options.commit, dryRun, standing }
        )
        const waiting = removed.flatMap(({ repository, notDue = [] }) =>
          notDue.map(
            ({ item, reason }) => `not due ${repository}: ${item.id} [${item.status}] ${item.title} (${reason})`
          )
        )
        const entries = removed.flatMap(({ repository, items }) =>
          items.map(
            (item) => `${dryRun ? 'would prune' : 'pruned'} ${repository}: ${item.id} [${item.status}] ${item.title}`
          )
        )
        if (!entries.length) {
          context.stdout.write(
            `${waiting.map((line) => `${line}\n`).join('')}ki repo roadmap prune: ${
              standing ? 'no records due under the standing prune' : 'no done or cancelled work items'
            }\n`
          )
          return
        }
        const commits = removed.flatMap(({ repository, commit, plannedCommit }) =>
          commit
            ? [`committed ${repository}: ${commit.id.slice(0, 12)} ${commit.message.subject}`]
            : plannedCommit
              ? [`would commit ${repository}: ${plannedCommit.subject}`]
              : []
        )
        const summary = dryRun
          ? `would remove ${entries.length} terminal work item(s)${options.commit ? '' : ' without committing'}`
          : `removed ${entries.length} terminal work item(s)${options.commit ? '' : ' without committing'}`
        context.stdout.write(`${[...waiting, ...entries, ...commits].join('\n')}\nki repo roadmap prune: ${summary}\n`)
      }
    )

interface MoveOptions {
  readonly reason?: string
  readonly condition?: string
  readonly review?: string
}

/** Builds the Hold mapping a move into Hold records; any option without the others is a grammar error. */
const holdOption = (options: MoveOptions): WorkItemHold | undefined => {
  if (options.reason === undefined && options.condition === undefined && options.review === undefined) return undefined
  if (!holdReasons.includes(options.reason as WorkItemHold['reason']))
    throw grammarError(`roadmap --reason must be one of ${holdReasons.join(', ')}`)
  if (!options.condition?.trim()) throw grammarError('roadmap --condition must name the release condition')
  if (options.review !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(options.review))
    throw grammarError('roadmap --review must be an ISO date (YYYY-MM-DD)')
  return {
    reason: options.reason as WorkItemHold['reason'],
    condition: options.condition.trim(),
    ...(options.review ? { review: options.review } : {})
  }
}

const moveCommand = (
  context: KiContext,
  selectedRepositories: RepositorySelection,
  operation: 'promote' | 'demote'
): Command => {
  const command = new Command(operation)
    .description(operation === 'promote' ? 'move one work item toward now' : 'move one work item toward hold')
    .argument('<id>', 'canonical work-item identifier')
    .argument(
      '[horizon]',
      operation === 'promote' ? 'direct destination horizon toward now' : 'direct destination horizon toward hold'
    )
  if (operation === 'demote')
    command
      .addOption(new Option('--reason <reason>', 'why the item is held').choices([...holdReasons]))
      .option('--condition <text>', 'the release condition that ends the hold')
      .option('--review <date>', 'optional ISO date on which to review the hold')
  return command.action(async (id: string, horizon: string | undefined, options: MoveOptions) => {
    const result = await moveRoadmapItem(
      operationContext(context),
      selectedRepositories(),
      operation,
      id,
      horizon,
      holdOption(options)
    )
    context.stdout.write(`ki repo roadmap ${operation}: ${result.id} ${result.from} -> ${result.to}\n`)
  })
}

const migrateCommand = (context: KiContext, selectedRepositories: RepositorySelection): Command =>
  new Command('migrate')
    .description('preview or apply the mechanical roadmap model migration')
    .option('--apply', 'write the migrated records in exactly one repository without committing')
    .addHelpText(
      'after',
      '\nThe mechanical pass moves the Triage horizon to status triage, Waiting for and\n' +
        'Parked to the Hold horizon with a hold reason and a condition lifted from the\n' +
        'record prose or a REVIEW placeholder, dropping ki-waiting-on-trades, and a\n' +
        'terminal Triage disposition to status cancelled with its resolution. It\n' +
        'advances ki-updated-at, never touches theme, kind, project or purpose, and never\n' +
        'stages or commits. Without --apply it only prints the comparison.'
    )
    .action(async (options: { readonly apply?: boolean }) => {
      const apply = Boolean(options.apply)
      const results = await migrateRoadmap(operationContext(context), selectedRepositories(), { apply })
      const entries: TreeEntry[] = results.map((result) => ({
        label: result.repository,
        children:
          result.roadmap === 'absent'
            ? [{ label: `${presentation('status.skip').terminal} no roadmap` }]
            : [
                ...result.migrations.map((migration) => ({
                  label: `${migration.id} ${migration.file}`,
                  children: [
                    ...migration.before.map((line) => ({ label: `- ${line}` })),
                    ...migration.after.map((line) => ({ label: `+ ${line}` })),
                    ...migration.notes.map((note) => ({ label: `${presentation('status.warn').terminal} ${note}` }))
                  ]
                })),
                ...result.faults.map((fault) => ({
                  label: `${presentation('status.unavailable').terminal} ${fault.message}`
                }))
              ]
      }))
      const count = results.reduce((total, result) => total + result.migrations.length, 0)
      entries.push({
        label: `summary: ${apply ? 'MIGRATED' : 'WOULD_MIGRATE'}=${count} REPOSITORIES=${results.length}`
      })
      context.stdout.write(`${renderTree({ title: 'KI REPO ROADMAP MIGRATE', entries }).join('\n')}\n`)
      if (results.some((result) => result.faults.length)) throw new KiExit(1)
    })

export const createRepoRoadmapCommand = (context: KiContext, selectedRepositories: RepositorySelection): Command =>
  new Command('roadmap')
    .description('inspect and mechanically maintain governed work items')
    .addCommand(listCommand(context, selectedRepositories))
    .addCommand(summaryCommand(context, selectedRepositories))
    .addCommand(statsCommand(context, selectedRepositories))
    .addCommand(pruneCommand(context, selectedRepositories))
    .addCommand(moveCommand(context, selectedRepositories, 'promote'))
    .addCommand(moveCommand(context, selectedRepositories, 'demote'))
    .addCommand(migrateCommand(context, selectedRepositories))
