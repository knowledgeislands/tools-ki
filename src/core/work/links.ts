import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { REPOSITORY_DECLARATION_FILE, readRepositoryDeclaration } from '../configuration/index.ts'
import type { Environment } from '../paths.ts'
import type { Runner } from '../runtime/runner.ts'
import { type LocalRegistryEntry, requiredLocalRegistry } from '../storage/local-registry.ts'
import { describeRetiredLedgerFields, retiredLedgerFields } from './fields.ts'
import { ROADMAP_DIRECTORY, WORK_ITEM_DIRECTORY } from './planning.ts'

export interface RecordLinkContext {
  readonly stateDirectory: string
  readonly environment: Environment
  /** Runs `git` to find a pruned record's last revision. */
  readonly runner: Runner
}

/** The printed Markdown link, or why none can be printed. */
export type RecordLink = { readonly link: string } | { readonly reason: string }

/** `KI-TOOL-KI-CLI-127`: an uppercase repository code, an issuing area and an issue number. */
const recordIdentifier = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+$/
const areaAndNumber = /^([A-Z][A-Z0-9]*)-(\d+)$/
/** The roadmap folder's page, which holds the issue-allocation ledger (INDEX-ENTRY a). */
const LEDGER = `${ROADMAP_DIRECTORY}/_index.md`
/** The ledger's retired name, warned on and never read. */
const RETIRED_LEDGER = `${ROADMAP_DIRECTORY}/_ISSUES.md`

const repositoryCode = async (repository: string): Promise<string | undefined> => {
  try {
    const declaration = await readRepositoryDeclaration(join(repository, REPOSITORY_DECLARATION_FILE))
    const code = declaration.skills.find((skill) => skill.name === 'ki-repo')?.configuration['repo_code']
    return typeof code === 'string' ? code : undefined
  } catch {
    return undefined
  }
}

/** The live record file in `docs/roadmap/items/`, the only place records are read, relative to the repository. */
const liveRecord = async (repository: string, identifier: string): Promise<string | undefined> => {
  const files = await readdir(join(repository, WORK_ITEM_DIRECTORY)).catch(() => [] as string[])
  const file = files.find((name) => name.startsWith(`${identifier}-`) && name.endsWith('.md'))
  return file === undefined ? undefined : `${WORK_ITEM_DIRECTORY}/${file}`
}

/**
 * The issuing area's high-water mark in the ledger's `ki-areas`, or why it cannot be read: a ledger kept only under its
 * retired name, or one whose fields keep their retired names (`last_id`, `areas`, `work`), is named rather than read.
 */
const issued = async (repository: string, area: string): Promise<number | { readonly retired: string } | undefined> => {
  const text = await readFile(join(repository, LEDGER), 'utf8').catch(() => undefined)
  if (text === undefined)
    return (await readFile(join(repository, RETIRED_LEDGER), 'utf8').catch(() => undefined)) === undefined
      ? undefined
      : { retired: `its ledger is ${RETIRED_LEDGER}, a retired name not read; the ledger is ${LEDGER}` }
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]
  const fields = (front === undefined ? undefined : parse(front)) as Record<string, unknown> | null | undefined
  const retired = retiredLedgerFields(fields)
  if (fields?.['ki-areas'] === undefined && retired.length)
    return { retired: `its ledger ${LEDGER} ${describeRetiredLedgerFields(retired)}` }
  const mark = (fields?.['ki-areas'] as Record<string, unknown> | undefined)?.[area]
  return typeof mark === 'number' ? mark : undefined
}

const git = (context: RecordLinkContext, repository: string, arguments_: readonly string[]) =>
  context.runner('git', ['-C', repository, ...arguments_], context.environment)

/**
 * The record's path and the last revision holding it: the first parent of the newest commit that deleted it from the
 * roadmap folder, its history taken as one folder so a record pruned before its move to `items/` still links.
 */
const lastRevision = async (
  context: RecordLinkContext,
  repository: string,
  identifier: string
): Promise<{ readonly path: string; readonly revision: string } | undefined> => {
  const log = await git(context, repository, [
    'log',
    '--diff-filter=D',
    '--format=%H %P',
    '--name-only',
    '--',
    ROADMAP_DIRECTORY
  ])
  if (log.exitCode !== 0) return undefined
  let parent: string | undefined
  for (const line of log.output.split('\n')) {
    const commit = /^[0-9a-f]{40} ([0-9a-f]{40})/.exec(line)
    if (commit) parent = commit[1]
    else if (
      parent &&
      line.startsWith(`${ROADMAP_DIRECTORY}/`) &&
      line.slice(line.lastIndexOf('/') + 1).startsWith(`${identifier}-`) &&
      line.endsWith('.md')
    )
      return { path: line, revision: parent }
  }
  return undefined
}

const linkInScope = async (
  context: RecordLinkContext,
  entry: LocalRegistryEntry,
  identifier: string,
  area: string,
  number: number
): Promise<RecordLink> => {
  const live = await liveRecord(entry.path, identifier)
  if (live) return { link: `[${identifier}](${join(entry.path, live)})` }
  const mark = await issued(entry.path, area)
  if (typeof mark === 'object') return { reason: `${identifier} cannot be checked in ${entry.key}: ${mark.retired}` }
  if (mark === undefined || number > mark) return { reason: `${identifier} has not been issued in ${entry.key}` }
  const pruned = await lastRevision(context, entry.path, identifier)
  if (!pruned) return { reason: `${identifier} has no record in ${entry.key} and no commit there deleted one` }
  return { link: `[${identifier} (pruned)](${entry.repository}/blob/${pruned.revision}/${pruned.path})` }
}

/**
 * Resolves one roadmap record identifier to a Markdown link. The registered repository whose
 * declared `repo_code` scopes the identifier is searched first; with no scope match, every
 * registered repository is walked as the `close` gate does. A record no longer on disk but
 * within its area's issued numbers links to its last committed revision on the canonical remote.
 */
export const recordLink = async (context: RecordLinkContext, identifier: string): Promise<RecordLink> => {
  if (!recordIdentifier.test(identifier)) return { reason: `${identifier} is not a work-record identifier` }
  const registry = await requiredLocalRegistry(context.stateDirectory)
  const scoped: { readonly entry: LocalRegistryEntry; readonly code: string }[] = []
  for (const entry of registry) {
    const code = await repositoryCode(entry.path)
    if (code && identifier.startsWith(`${code}-`) && areaAndNumber.test(identifier.slice(code.length + 1)))
      scoped.push({ entry, code })
  }
  if (!scoped.length) {
    for (const entry of registry) {
      const live = await liveRecord(entry.path, identifier)
      if (live) return { link: `[${identifier}](${join(entry.path, live)})` }
    }
    return { reason: `no registered repository issues ${identifier}` }
  }
  const longest = Math.max(...scoped.map((candidate) => candidate.code.length))
  const { entry, code } = scoped.find((candidate) => candidate.code.length === longest) as (typeof scoped)[number]
  const [, area, number] = areaAndNumber.exec(identifier.slice(code.length + 1)) as RegExpExecArray
  return linkInScope(context, entry, identifier, area as string, Number(number))
}
