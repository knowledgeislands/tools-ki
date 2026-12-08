import { resolve } from 'node:path'
import { Command, Option } from 'commander'
import type { KiContext } from '../../context.ts'
import { declaredRepositoryIdentity, readRepositoryDeclaration } from '../../core/configuration/index.ts'
import { grammarError, KiExit } from '../../core/errors.ts'
import { xdgConfigHome } from '../../core/paths.ts'
import { resolveRepository } from '../../core/repository/index.ts'
import { requiredLocalRegistry } from '../../core/storage/index.ts'
import {
  type BaseCheckDocument,
  type BaseCheckReport,
  type BaseInput,
  type BaseMovedFile,
  checkChangeDocumentInputs
} from '../../core/work/base.ts'
import {
  enclosingWorkPackage,
  locatePackagePath,
  locateWorkPackage,
  readSessionMeetings,
  readWorkPackageBanner
} from '../../core/work/package.ts'
import { type ResolvedWorkName, resolveWorkNames, type WorkResolveReport } from '../../core/work/resolve.ts'
import {
  deriveWorkViews,
  readWorkStatus,
  type WorkStatus,
  type WorkStatusEntry,
  type WorkView,
  type WorkViewLine,
  workViews
} from '../../core/work/status.ts'
import { configuredCairnStore, readCairnConfiguration, resolveCairnStore } from '../../core/work/store.ts'
import { presentation, renderTree, type TreeEntry } from '../presentation/index.ts'
import { renderBanner, staleAsks } from './banner.ts'

const viewLabels: Readonly<Record<WorkView, { readonly glyph: string; readonly label: string; readonly key: string }>> =
  {
    'with-you': { glyph: '👤', label: 'with you', key: 'WITH_YOU' },
    stuck: { glyph: '⏳', label: 'stuck', key: 'STUCK' },
    blocked: { glyph: '⛔', label: 'blocked', key: 'BLOCKED' },
    moving: { glyph: '🤖', label: 'moving', key: 'MOVING' }
  }

const viewLine = (view: WorkView, line: WorkViewLine): TreeEntry => ({
  label: `${viewLabels[view].glyph} ${line.id} · ${line.holder} · since ${line.since}`
})

/** The text forms: the four views, the routing listing State of play reads, or the packages in their work tree. */
const textViews = ['views', 'routing', 'tree'] as const
type TextView = (typeof textViews)[number]

/** A routing description is cut to one line of this many characters, so each work stays on one row. */
const ROUTING_DESCRIPTION_WIDTH = 96

/** One routing row: the work's id, state and its description on one line, or `no description`. */
const routingLine = (entry: WorkStatusEntry): TreeEntry => {
  const description = entry.description?.replace(/\s+/g, ' ').trim() || 'no description'
  const cut =
    description.length > ROUTING_DESCRIPTION_WIDTH
      ? `${description.slice(0, ROUTING_DESCRIPTION_WIDTH - 3).trimEnd()}...`
      : description
  return { label: `${entry.id} · ${entry.state} · ${cut}` }
}

type TextForm = { readonly entries: TreeEntry[]; readonly counts: string }

/** The four views, one line per work, with their counts for the summary line. */
const viewEntries = (status: WorkStatus, now: Date): TextForm => {
  const views = deriveWorkViews(status.report.work, now)
  return {
    entries: workViews.map((view) => ({
      label: `${viewLabels[view].label} (${views[view].length})`,
      children: views[view].map((line) => viewLine(view, line))
    })),
    counts: workViews.map((view) => `${viewLabels[view].key}=${views[view].length}`).join(' ')
  }
}

/** The routing listing, one line per unfinished work in folder order, with the live total for the summary line. */
const routingEntries = (status: WorkStatus): TextForm => {
  const live = status.report.work.filter((entry) => entry.state !== 'finished')
  return { entries: live.map(routingLine), counts: `LIVE=${live.length}` }
}

/**
 * The listed packages in their work tree by `ki-parent`, each with its state, holder and since, beneath the packages
 * above it, which are named only, for context; a package whose parent is not shown is a root.
 */
const treeEntries = (status: WorkStatus): TextForm => {
  const byId = new Map(status.packages.map((entry) => [entry.id, entry]))
  const listed = new Set(status.report.work.map((entry) => entry.id))
  const shown = new Set<string>()
  for (const entry of status.report.work)
    for (let next: WorkStatusEntry | undefined = entry; next && !shown.has(next.id); ) {
      shown.add(next.id)
      next = next.parent === null ? undefined : byId.get(next.parent)
    }
  const label = (entry: WorkStatusEntry): string =>
    listed.has(entry.id)
      ? `${entry.id} · ${entry.state} · ${entry.holder ?? 'nobody'} · since ${entry.since}`
      : entry.id
  const branch = (entry: WorkStatusEntry): TreeEntry => ({
    label: label(entry),
    children: status.packages.filter((child) => child.parent === entry.id && shown.has(child.id)).map(branch)
  })
  const roots = status.packages.filter(
    (entry) => shown.has(entry.id) && (entry.parent === null || !shown.has(entry.parent))
  )
  return { entries: roots.map(branch), counts: `SHOWN=${shown.size}` }
}

/** The chosen text form, then any warnings and a summary line. */
const renderWorkStatus = (status: WorkStatus, now: Date, view: TextView): string => {
  const { entries, counts } =
    view === 'routing' ? routingEntries(status) : view === 'tree' ? treeEntries(status) : viewEntries(status, now)
  if (status.warnings.length)
    entries.push({
      label: `warnings (${status.warnings.length})`,
      children: status.warnings.map((warning) => ({ label: `${presentation('status.warn').terminal} ${warning}` }))
    })
  entries.push({ label: `summary: WORK=${status.report.work.length} ${counts}` })
  const title = { views: 'KI WORK STATUS', routing: 'KI WORK ROUTING', tree: 'KI WORK TREE' }[view]
  return renderTree({ title: `${title} ${status.report.repository ?? 'all packages'}`, entries }).join('\n')
}

const baseVerdicts: readonly BaseCheckDocument['verdict'][] = ['moved', 'unknown', 'current']

const movedFile = (file: BaseMovedFile): TreeEntry => ({
  label: `${file.path} ${file.change}${file.to === undefined ? '' : ` to ${file.to}`}`
})

/** An input that is not current: moved with its files counted, or unknown or unchecked with the reason. */
const baseInput = (input: BaseInput): TreeEntry => ({
  label: `${input.input} · ${input.verdict}${input.verdict === 'moved' && input.files.length ? ` · ${input.files.length} file${input.files.length === 1 ? '' : 's'}` : ''}`,
  ...(input.reason === null ? {} : { continuation: [input.reason] }),
  children: input.files.map(movedFile)
})

const baseDocument = (document: BaseCheckDocument): TreeEntry => ({
  label: `${document.package} · ${document.path}${document.status === null ? '' : ` · ${document.status}`}`,
  ...(document.reason === null ? {} : { continuation: [document.reason] }),
  children: document.inputs.filter((input) => input.verdict !== 'current').map(baseInput)
})

/** Moved, unknown and current documents, the closed count and a summary line. */
const renderBaseCheck = (report: BaseCheckReport): string => {
  const counts = baseVerdicts.map(
    (verdict) => [verdict, report.documents.filter((document) => document.verdict === verdict)] as const
  )
  const entries: TreeEntry[] = counts.map(([verdict, documents]) => ({
    label: `${verdict} (${documents.length})`,
    children:
      verdict === 'current'
        ? documents.map((document) => ({ label: `${document.package} · ${document.path}` }))
        : documents.map(baseDocument)
  }))
  entries.push({ label: `closed, not checked (${report.closed.length})` })
  entries.push({
    label: `summary: DOCUMENTS=${report.documents.length} ${counts.map(([verdict, documents]) => `${verdict.toUpperCase()}=${documents.length}`).join(' ')} CLOSED=${report.closed.length}`
  })
  return renderTree({ title: 'KI WORK BASE', entries }).join('\n')
}

/** The Cairn store: `--store`, then `MCP_CAIRN_STORE`, then `[store] path` in the rig's Cairn configuration. */
const cairnStore = async (context: KiContext, given: string | undefined): Promise<string> =>
  resolveCairnStore(
    given,
    context.environment,
    await readCairnConfiguration(xdgConfigHome(context.environment), context.homeDirectory),
    context.workingDirectory
  )

/** The `<owner>/<name>` identity of the repository `--repo` names, or else the working directory's. */
const repositoryIdentity = async (context: KiContext, repo: string | undefined): Promise<string> => {
  const location = await resolveRepository({
    ...(repo === undefined ? {} : { repository: resolve(context.workingDirectory, repo) }),
    workingDirectory: context.workingDirectory,
    homeDirectory: context.homeDirectory
  })
  return declaredRepositoryIdentity(await readRepositoryDeclaration(location.declaration)).slice(
    'https://github.com/'.length
  )
}

/** One name: its new form, then what it names in the store, or that it names nothing there. */
const resolvedLine = (name: ResolvedWorkName): TreeEntry => ({
  label: `${name.given} → ${name.id} · ${name.kind === null ? 'not in the store' : `${name.kind} · ${name.found}`}`
})

/** Each name on its line, then a summary line counting those found in the store. */
const renderResolve = (report: WorkResolveReport): string => {
  const found = report.names.filter((name) => name.kind !== null).length
  return renderTree({
    title: 'KI WORK RESOLVE',
    entries: [...report.names.map(resolvedLine), { label: `summary: NAMES=${report.names.length} FOUND=${found}` }]
  }).join('\n')
}

const STORE_OPTION_HELP =
  "the Cairn store clone; default, MCP_CAIRN_STORE, then [store] path in the rig's cairn/config.toml"

/** A live count from the session: a whole number, zero or more. */
const liveCount = (value: string): number => {
  if (!/^\d+$/.test(value)) throw grammarError(`a live count must be a whole number, zero or more, not ${value}`)
  return Number(value)
}

const collect = (value: string, previous: readonly string[] = []): readonly string[] => [...previous, value]

/** A run the session has running, `<what> · run/<name> · at <time>`, as its `🤖 do` item reads after the lead. */
const RUN_ITEM = /^\S.*? · run\/[a-z0-9-]+ · at \S.*$/

/** Work the session has deferred, `<what> · <holder> · <release>`, as its `<glyph> defer` item reads after the lead. */
const DEFERRED_ITEM = /^\S.*? · (?:owner|run\/[a-z0-9-]+|[A-Z][A-Za-z-]*) · (?:until|after) \S.*$/

const collectDeferred = (value: string, previous: readonly string[] = []): readonly string[] => {
  if (!DEFERRED_ITEM.test(value))
    throw grammarError(
      `--defer takes <what> · <holder> · <release>, as "review · Ferris · until 4 December", "LATER · owner · after Beta (20)" or "merge · Moss · after the HnR team merges the release pull request", not ${value}`
    )
  return [...previous, value]
}

/** Stuck work the session sees, `<what> stuck · <holder> · at <time>`, as its `⛔` item reads after the glyph. */
const STUCK_ITEM = /^\S.*?\bstuck · (?:owner|run\/[a-z0-9-]+|[A-Z][A-Za-z-]*) · at \S.*$/

const collectStuck = (value: string, previous: readonly string[] = []): readonly string[] => {
  if (!STUCK_ITEM.test(value))
    throw grammarError(
      `--stuck takes <what> stuck · <holder> · at <time>, as "work-model stuck · run/work-model · at 23:20", not ${value}`
    )
  return [...previous, value]
}

const collectRun = (value: string, previous: readonly string[] = []): readonly string[] => {
  if (!RUN_ITEM.test(value))
    throw grammarError(
      `a run must read <what> · run/<name> · at <time>, as "review · run/review · at 14:05", not ${value}`
    )
  return [...previous, value]
}

interface BannerCommandOptions {
  readonly store?: string
  readonly full?: boolean
  readonly short?: boolean
  readonly art: boolean
  readonly do: readonly string[]
  readonly defer: readonly string[]
  /** The retired running count, accepted and ignored until the output style no longer passes it. */
  readonly running?: number
  /** The retired queued count, accepted and ignored until the output style no longer passes it. */
  readonly queued?: number
  /** The retired blocked count, accepted and ignored now that `⛔` is counted from the files' Blocked clauses. */
  readonly blocked?: number
  readonly stuck: readonly string[]
  readonly ask: readonly string[]
  readonly item: readonly string[]
  readonly headingFor?: string
  readonly meeting: readonly string[]
  readonly host?: string
}

export const createWorkCommand = (context: KiContext): Command => {
  const command = new Command('work').description(
    'read the work model: work packages, their state and views, and change-document bases'
  )
  command.addCommand(
    new Command('status')
      .description(
        'show the work packages in the Cairn store that name a repository, by view, read-only, from each _index.md'
      )
      .option(
        '--repo <dir>',
        "list the packages naming this repository; default, the working directory's KI repository"
      )
      .addOption(new Option('--all', 'list every package in the store').conflicts('repo'))
      .option('--store <dir>', STORE_OPTION_HELP)
      .addOption(
        new Option('--format <format>', 'text views or the versioned ki/work-status/v2 JSON')
          .choices(['text', 'json'])
          .default('text')
      )
      .addOption(
        new Option(
          '--view <view>',
          'the text form: the four views; routing, one line per unfinished work with its id, state and description; or tree, the packages beneath their parents'
        )
          .choices(textViews)
          .default('views')
      )
      .action(
        async (options: {
          readonly repo?: string
          readonly all?: boolean
          readonly store?: string
          readonly format: 'text' | 'json'
          readonly view: TextView
        }) => {
          const repository = options.all ? undefined : await repositoryIdentity(context, options.repo)
          const store = await cairnStore(context, options.store)
          const now = new Date(context.now())
          const status = await readWorkStatus({ store, ...(repository === undefined ? {} : { repository }), now })
          if (options.format === 'json') {
            context.stdout.write(`${JSON.stringify(status.report, null, 2)}\n`)
            for (const warning of status.warnings) context.stderr.write(`ki: warning: ${warning}\n`)
          } else context.stdout.write(`${renderWorkStatus(status, now, options.view)}\n`)
        }
      )
  )
  command.addCommand(
    new Command('base')
      .description(
        'flag change documents in the Cairn store whose ki-inputs have moved on past their version refs, read-only'
      )
      .option(
        '--repo <dir>',
        'read only the change documents of the packages naming this repository; default, every one'
      )
      .option('--store <dir>', STORE_OPTION_HELP)
      .addOption(
        new Option('--format <format>', 'text report or the versioned ki/work-base/v2 JSON')
          .choices(['text', 'json'])
          .default('text')
      )
      .action(
        async (options: { readonly repo?: string; readonly store?: string; readonly format: 'text' | 'json' }) => {
          const repository = options.repo === undefined ? undefined : await repositoryIdentity(context, options.repo)
          const store = await cairnStore(context, options.store)
          const registry = await requiredLocalRegistry(context.paths.state)
          const status = await readWorkStatus({
            store,
            ...(repository === undefined ? {} : { repository }),
            now: new Date(context.now())
          })
          const report = await checkChangeDocumentInputs({
            store,
            // An unreadable package's change documents are still checked: its warning is not theirs.
            documents: [...status.report.work, ...status.unreadable]
              .flatMap((entry) => entry.changes.map((path) => ({ package: entry.id, path })))
              .sort((left, right) => (left.path < right.path ? -1 : 1)),
            checkouts: registry,
            runner: context.runner,
            environment: context.environment,
            warn: (message) => context.stderr.write(`ki: warning: ${message}\n`)
          })
          if (options.format === 'json') context.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
          else context.stdout.write(`${renderBaseCheck(report)}\n`)
          for (const warning of status.warnings) context.stderr.write(`ki: warning: ${warning}\n`)
          if (report.documents.some((document) => document.verdict !== 'current')) throw new KiExit(1)
        }
      )
  )
  command.addCommand(
    new Command('banner')
      .description(
        "print a work package's closing banner from the Cairn store, art included, exactly as ki-coordination lays it out"
      )
      .argument(
        '[package]',
        "the package's work id, as ki.apex, a seat's <id>@<role>, or a path to its folder, an old id read as its new one; default, the package whose folder holds the working directory"
      )
      .option('--store <dir>', STORE_OPTION_HELP)
      .addOption(
        new Option('--full', 'the Full banner: the art, roadmap and package lines (default)').conflicts('short')
      )
      .addOption(
        new Option('--short', 'the Medium and Short banner: no art, roadmap or package lines').conflicts('full')
      )
      .option('--no-art', 'leave the art out of a Full banner')
      .option(
        '--do <run>',
        'a run the session has running, <what> · run/<name> · at <time>, listed and counted as a 🤖 do item before the steps (repeatable)',
        collectRun,
        []
      )
      .option(
        '--defer <item>',
        "work the session has deferred, <what> · <holder> · <release>, listed and counted as a defer item before the files' (repeatable)",
        collectDeferred,
        []
      )
      .addOption(new Option('--running <n>').argParser(liveCount).hideHelp())
      .addOption(new Option('--queued <n>').argParser(liveCount).hideHelp())
      .addOption(new Option('--blocked <n>').argParser(liveCount).hideHelp())
      .option(
        '--stuck <item>',
        "stuck work the session sees, <what> stuck · <holder> · at <time>, listed and counted as a ⛔ item after the files' blocked items, never under do (repeatable)",
        collectStuck,
        []
      )
      .option(
        '--ask <tag>',
        "a query tag the session's reply shows, listed first among the owner's do items, in the order given; a stale tag is skipped with a warning (repeatable)",
        collect,
        []
      )
      .option(
        '--item <line>',
        "a live item from the session, as <glyph> do · <what> · <holder> · at <time>, counted under its glyph's pile (repeatable)",
        collect,
        []
      )
      .option(
        '--heading-for <line>',
        'the line after ↪️ while the work heads for a handoff, as "draining → 👤 Handoff to supervisor"'
      )
      .option(
        '--meeting <id>',
        'a meeting the session sits in, by its id, for the meeting line with the others there (repeatable)',
        collect,
        []
      )
      .option('--host <name>', "the art scroll's host; default, [rig] name in the rig's cairn/config.toml")
      .action(async (id: string | undefined, options: BannerCommandOptions) => {
        if (options.running !== undefined)
          context.stderr.write(
            'ki: warning: --running is retired and ignored; pass each run as --do "<what> · run/<name> · at <time>"\n'
          )
        if (options.queued !== undefined)
          context.stderr.write(
            'ki: warning: --queued is retired and ignored, as queued is no longer a view; leave it out\n'
          )
        if (options.blocked !== undefined)
          context.stderr.write(
            'ki: warning: --blocked is retired and ignored, as ⛔ is counted from the Blocked clauses in the change documents; pass stuck work as --stuck "<what> stuck · <holder> · at <time>"\n'
          )
        const configuration = await readCairnConfiguration(xdgConfigHome(context.environment), context.homeDirectory)
        const note = (text: string): void => {
          context.stderr.write(`ki: note: ${text}\n`)
        }
        const { store, folder } =
          id === undefined
            ? await enclosingWorkPackage(context.workingDirectory)
            : id.includes('/')
              ? await (async () => {
                  const root =
                    options.store === undefined
                      ? configuredCairnStore(context.environment, configuration, context.workingDirectory)
                      : resolve(context.workingDirectory, options.store)
                  const roots = [context.workingDirectory, ...(root === undefined ? [] : [root])]
                  const found = await locatePackagePath(roots, id)
                  if (found.alias) note(`${id} is read as ${found.path}`)
                  return found
                })()
              : await (async () => {
                  const root = resolveCairnStore(
                    options.store,
                    context.environment,
                    configuration,
                    context.workingDirectory
                  )
                  const located = await locateWorkPackage(root, id)
                  if (located.id !== id) note(`${id} is read as ${located.id}`)
                  return { store: root, folder: located.folder }
                })()
        const banner = await readWorkPackageBanner(
          store,
          folder,
          await requiredLocalRegistry(context.paths.state),
          context.paths.state
        )
        const meetingNotes: string[] = []
        const meetings = await readSessionMeetings(store, options.meeting, banner.actor, meetingNotes)
        for (const text of meetingNotes) note(text)
        const host = options.host ?? configuration.rig
        const timeZone = context.environment['TZ'] || undefined
        for (const warning of [...banner.warnings, ...staleAsks(banner, options.ask)])
          context.stderr.write(`ki: warning: ${warning}\n`)
        context.stdout.write(
          `${renderBanner(banner, {
            layout: options.short ? 'short' : 'full',
            art: options.art,
            runs: options.do,
            deferred: options.defer,
            stuck: options.stuck,
            asks: options.ask,
            items: options.item,
            meetings,
            now: new Date(context.now()),
            ...(options.headingFor === undefined ? {} : { headingFor: options.headingFor }),
            ...(host === undefined ? {} : { host }),
            ...(timeZone === undefined ? {} : { timeZone })
          })}\n`
        )
      })
  )
  command.addCommand(
    new Command('resolve')
      .description(
        "read work ids and paths as Summit to Apex sets: each one's new form, an old top id read as its new one, and the package, meeting or path it names in the Cairn store, read-only"
      )
      .argument('<name...>', 'a work id, sub-package, seat, meeting, design id or path, old or new')
      .option('--store <dir>', STORE_OPTION_HELP)
      .addOption(
        new Option('--format <format>', 'text lines or the versioned ki/work-resolve/v1 JSON')
          .choices(['text', 'json'])
          .default('text')
      )
      .action(
        async (names: readonly string[], options: { readonly store?: string; readonly format: 'text' | 'json' }) => {
          const report = await resolveWorkNames(
            await cairnStore(context, options.store),
            context.workingDirectory,
            names
          )
          context.stdout.write(
            `${options.format === 'json' ? JSON.stringify(report, null, 2) : renderResolve(report)}\n`
          )
        }
      )
  )
  return command
}
