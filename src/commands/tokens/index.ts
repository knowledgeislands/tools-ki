import { realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { Command, Option } from 'commander'
import type { KiContext } from '../../context.ts'
import { grammarError, KiError } from '../../core/errors.ts'
import { xdgConfigHome, xdgStateHome } from '../../core/paths.ts'
import { gitWorkingTreeRoot } from '../../core/runtime/git.ts'
import {
  activeAlias,
  collectTokens,
  findPreviousSnapshot,
  formatTokenData,
  mergeTokens,
  readTokenData,
  type SeatGap,
  SNAPSHOT_KINDS,
  type SnapshotKind,
  snapshotFolder,
  snapshotPaths,
  snapshotStem,
  stemDataFile,
  type TokenData,
  utc,
  writeSnapshot
} from '../../core/tokens/index.ts'
import { configuredCairnStore, readCairnConfiguration, resolveCairnStore } from '../../core/work/store.ts'
import { KI_VERSION } from '../../version.ts'
import { type PreviousState, renderTokenReport } from './report.ts'

/** The collector and its version, recorded in every data file. */
const METHOD = `ki tokens ${KI_VERSION}`

/** A UTC time with its zone stated, as `2026-12-04T08:00:00Z`. */
const ZONED_TIME = /(?:Z|[+-]\d{2}:\d{2})$/

const parseEnd = (value: string): number => {
  const at = Date.parse(value)
  if (!ZONED_TIME.test(value) || Number.isNaN(at))
    throw grammarError(`--end takes a UTC time with its zone, as 2026-12-04T08:00:00Z, not ${value}`)
  return at
}

interface CollectCommandOptions {
  readonly machine?: string
  readonly end?: number
  readonly store?: string
}

/**
 * The live login's account alias, read as the Beacon reads it, from Claude Swap's `cswap list --json`; undefined where
 * Claude Swap is not installed, fails or names no active account with an alias.
 */
const liveLogin = (context: KiContext) => async (): Promise<string | undefined> => {
  const listed = await context
    .runner('cswap', ['list', '--json'], context.environment, {
      timeoutMs: 45_000,
      maxBytes: 2 * 1024 * 1024,
      platform: context.platform
    })
    .catch(() => undefined)
  return listed === undefined ? undefined : activeAlias(listed.stdout ?? listed.output)
}

/** A seat gap's model calls and the sessions they fall in, in words. */
const callsIn = ({ calls, sessions }: SeatGap): string =>
  `${calls} model ${calls === 1 ? 'call' : 'calls'} in ${sessions} ${sessions === 1 ? 'session' : 'sessions'}`

/**
 * This machine's data file, and the gaps to state in its report: the log files it could not read, and the model calls
 * whose seat is uncertain, if any.
 */
interface Collected {
  readonly data: TokenData
  readonly gaps: readonly string[]
}

const collectHere = async (context: KiContext, options: CollectCommandOptions): Promise<Collected> => {
  const taken = context.now()
  // The machine's estate name: `--machine`, then the rig's name in its Cairn configuration, then the host name. The
  // store holding its seat rounds: `--store`, then the rig's store; with none, seats come from the other sources.
  const configuration = await readCairnConfiguration(xdgConfigHome(context.environment), context.homeDirectory)
  const machine = options.machine ?? configuration.rig ?? (context.hostName.split('.')[0] as string)
  const store =
    options.store === undefined
      ? configuredCairnStore(context.environment, configuration, context.workingDirectory)
      : resolve(context.workingDirectory, options.store)
  const { data, unreadable, seats } = await collectTokens({
    home: context.homeDirectory,
    machine,
    end: options.end ?? taken,
    taken,
    method: METHOD,
    store,
    stateHome: xdgStateHome(context.environment),
    liveLogin: liveLogin(context)
  })
  const gaps: string[] = []
  const warn = (gap: string, next: string): void => {
    gaps.push(gap)
    context.stderr.write(`ki: warning: ${gap}; ${next}\n`)
  }
  if (unreadable)
    warn(
      `${machine}: could not read ${unreadable} log ${unreadable === 1 ? 'file' : 'files'}, counted as empty`,
      'check their permissions, then collect again'
    )
  if (seats.disagreements.calls)
    warn(
      `${machine}: ${callsIn(seats.disagreements)} where the seat round in force names another seat than the bot's seat-launch record, counted under the round's seat`,
      "check the bot's seat-launch record against the store's seat rounds for this rig"
    )
  if (seats.unknown.calls)
    warn(
      `${machine}: ${callsIn(seats.unknown)} on no known seat, counted under account unknown`,
      "check the store's account-switching record for this rig, or the live login"
    )
  return { data, gaps }
}

const writeOutput = async (context: KiContext, output: string | undefined, text: string): Promise<void> => {
  if (output === undefined) {
    context.stdout.write(text)
    return
  }
  const path = resolve(context.workingDirectory, output)
  await writeFile(path, text).catch((error: Error) => {
    throw new KiError(`cannot write ${path}: ${error.message}`)
  })
}

const readInputs = (context: KiContext, files: readonly string[]) =>
  Promise.all(
    files.map(async (file) => {
      const path = resolve(context.workingDirectory, file)
      return { path, data: await readTokenData(path) }
    })
  )

/** The snapshot before a data file, as its `previous` names it, from the folder the file sits in. */
const previousOf = async (path: string, data: TokenData): Promise<PreviousState> => {
  if (typeof data.previous !== 'string') return { state: 'none' }
  const found = await stemDataFile(snapshotFolder(path), data.previous)
  return found === undefined
    ? { state: 'missing', stem: data.previous }
    : { state: 'found', stem: data.previous, data: await readTokenData(found) }
}

/** A data file's stem: its name, or a baseline folder's for `<stem>/data.json`. */
const stemOf = (path: string): string =>
  basename(path) === 'data.json' ? basename(dirname(path)) : basename(path, '.json')

/** Rejects an empty machine name, which would key no machine. */
const validMachine = (value: string): string => {
  if (!value.trim()) throw grammarError('--machine takes a non-empty name')
  return value
}

const machineOption = () =>
  new Option(
    '--machine <name>',
    "this machine's estate name; default, [rig] name in the rig's cairn/config.toml, then the host name"
  ).argParser(validMachine)
const endOption = (fallback: string) =>
  new Option(
    '--end <time>',
    `the UTC time the seven-day window ends, as 2026-12-04T08:00:00Z; default, ${fallback}`
  ).argParser(parseEnd)

interface SnapshotCommandOptions extends CollectCommandOptions {
  readonly kind: SnapshotKind
  readonly store?: string
  readonly write?: boolean
}

/** Refuses to write into a store that is not the root of a Git working tree, as a Cairn store clone is. */
const requireStoreClone = async (context: KiContext, store: string): Promise<void> => {
  const root = await gitWorkingTreeRoot(store, context.runner, context.environment)
  if (root === undefined || root !== (await realpath(store)))
    throw new KiError(
      `${store} is not a Git working tree, so it is not a Cairn store clone`,
      1,
      "pass the store's clone with --store, or clone the Cairn store there first"
    )
}

const snapshot = async (context: KiContext, files: readonly string[], options: SnapshotCommandOptions) => {
  const store = resolveCairnStore(
    options.store,
    context.environment,
    await readCairnConfiguration(xdgConfigHome(context.environment), context.homeDirectory),
    context.workingDirectory
  )
  if (options.write) await requireStoreClone(context, store)
  const others = await readInputs(context, files)
  // With no --end, this machine's window ends where the other machines' files end, as each was collected at its own
  // moment; a file that ends elsewhere is then refused by the merge.
  const end = options.end ?? (others[0] && Date.parse(others[0].data.window.end))
  const here = await collectHere(context, { ...options, end, store })
  const merged = mergeTokens([{ path: 'this machine', data: here.data }, ...others], here.data.taken, METHOD)
  const stem = snapshotStem(merged.window.end, options.kind)
  const paths = snapshotPaths(store, stem)
  const previous = await findPreviousSnapshot(dirname(paths.data), stem, merged.window.end, (warning) =>
    context.stderr.write(`ki: warning: ${warning}\n`)
  )
  const data: TokenData = {
    schema: merged.schema,
    kind: options.kind,
    taken: merged.taken,
    method: merged.method,
    previous: previous?.stem ?? null,
    window: merged.window,
    weights: merged.weights,
    machines: merged.machines,
    bots: merged.bots,
    top_sessions: merged.top_sessions,
    codex: merged.codex,
    // What landed since the previous snapshot is the SNAPSHOT mode's to add.
    changes: [],
    ...(merged.accounts === undefined ? {} : { accounts: merged.accounts })
  }
  const report = renderTokenReport(
    stem,
    data,
    previous ? { state: 'found', ...previous } : { state: 'none' },
    here.gaps
  )
  context.stdout.write(
    [
      `stem: ${stem}`,
      `previous: ${previous?.stem ?? 'none'}`,
      `data file: ${paths.data}`,
      `report: ${paths.report}`,
      ''
    ].join('\n')
  )
  if (!options.write) {
    context.stdout.write(
      `preview: nothing written; pass --write to write both into the store's working tree\n\n${report}`
    )
    return
  }
  await writeSnapshot(paths, stem, { data: formatTokenData(data), report }, context.lstat)
  context.stdout.write('wrote both, uncommitted; the store keeper commits them\n')
}

export const createTokensCommand = (context: KiContext): Command => {
  const command = new Command('tokens').description(
    "measure this estate's token use as ki-env-tokenomics' token snapshots: collect, merge, report, snapshot"
  )
  command.addCommand(
    new Command('collect')
      .description("write this machine's token totals for the seven-day window, read-only from its own session logs")
      .addOption(machineOption())
      .addOption(endOption('now'))
      .option(
        '--store <dir>',
        "the Cairn store clone holding this rig's seat rounds; default, MCP_CAIRN_STORE, then [store] path in the rig's cairn/config.toml"
      )
      .option('--output <file>', 'write the data file here instead of standard output')
      .action(async (options: CollectCommandOptions & { readonly output?: string }) => {
        await writeOutput(context, options.output, formatTokenData((await collectHere(context, options)).data))
      })
  )
  command.addCommand(
    new Command('merge')
      .description("combine machines' data files, each collected on its own machine, into one data file")
      .argument('<file...>', 'the data files ki tokens collect wrote, one per machine')
      .option('--output <file>', 'write the merged data file here instead of standard output')
      .action(async (files: readonly string[], options: { readonly output?: string }) => {
        const merged = mergeTokens(await readInputs(context, files), utc(context.now()), METHOD)
        await writeOutput(context, options.output, formatTokenData(merged))
      })
  )
  command.addCommand(
    new Command('report')
      .description("print a data file's report: the change since the previous snapshot, the tables and the method")
      .argument('<file>', 'the data file, as <stem>.json, or a baseline folder’s data.json')
      .action(async (file: string) => {
        const path = resolve(context.workingDirectory, file)
        const data = await readTokenData(path)
        context.stdout.write(renderTokenReport(stemOf(path), data, await previousOf(path, data)))
      })
  )
  command.addCommand(
    new Command('snapshot')
      .description("preview this week's snapshot: collect here, merge other machines' files, report; --write writes it")
      .argument('[file...]', "other machines' data files, each from ki tokens collect on that machine")
      .addOption(
        new Option('--kind <kind>', 'the kind of snapshot, in its stem').choices(SNAPSHOT_KINDS).default('weekly')
      )
      .addOption(machineOption())
      .addOption(endOption("where the other machines' files end, then now"))
      .option(
        '--store <dir>',
        "the Cairn store clone; default, MCP_CAIRN_STORE, then [store] path in the rig's cairn/config.toml"
      )
      .option('--write', "write <stem>.json and <stem>.md into the store's working tree, uncommitted")
      .action(async (files: readonly string[], options: SnapshotCommandOptions) => {
        await snapshot(context, files, options)
      })
  )
  return command
}
