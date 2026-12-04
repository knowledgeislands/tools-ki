import { writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { basename, dirname, resolve } from 'node:path'
import { Command, Option } from 'commander'
import type { KiContext } from '../../context.ts'
import { grammarError, KiError } from '../../core/errors.ts'
import { xdgConfigHome } from '../../core/paths.ts'
import {
  collectTokens,
  findPreviousSnapshot,
  formatTokenData,
  mergeTokens,
  readTokenData,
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
import { readCairnConfiguration, resolveCairnStore } from '../../core/work/store.ts'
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
}

/** The machine's estate name: `--machine`, then the rig's name in its Cairn configuration, then the host name. */
const machineName = async (context: KiContext, given: string | undefined): Promise<string> =>
  given ??
  (await readCairnConfiguration(xdgConfigHome(context.environment), context.homeDirectory)).rig ??
  (hostname().split('.')[0] as string)

const collectHere = async (context: KiContext, options: CollectCommandOptions): Promise<TokenData> => {
  const taken = context.now()
  return collectTokens({
    home: context.homeDirectory,
    machine: await machineName(context, options.machine),
    end: options.end ?? taken,
    taken,
    method: METHOD
  })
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
const endOption = () =>
  new Option('--end <time>', 'the UTC time the seven-day window ends, as 2026-12-04T08:00:00Z; default, now').argParser(
    parseEnd
  )

interface SnapshotCommandOptions extends CollectCommandOptions {
  readonly kind: SnapshotKind
  readonly store?: string
  readonly write?: boolean
}

const snapshot = async (context: KiContext, files: readonly string[], options: SnapshotCommandOptions) => {
  const store = resolveCairnStore(
    options.store,
    context.environment,
    await readCairnConfiguration(xdgConfigHome(context.environment), context.homeDirectory),
    context.workingDirectory
  )
  const others = await readInputs(context, files)
  const here = await collectHere(context, options)
  const merged = mergeTokens([{ path: 'this machine', data: here }, ...others], here.taken, METHOD)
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
    changes: []
  }
  const report = renderTokenReport(stem, data, previous ? { state: 'found', ...previous } : { state: 'none' })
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
  await writeSnapshot(paths, stem, { data: formatTokenData(data), report })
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
      .addOption(endOption())
      .option('--output <file>', 'write the data file here instead of standard output')
      .action(async (options: CollectCommandOptions & { readonly output?: string }) => {
        await writeOutput(context, options.output, formatTokenData(await collectHere(context, options)))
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
      .addOption(endOption())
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
