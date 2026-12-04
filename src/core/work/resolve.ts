import { resolve } from 'node:path'
import { apexForm, existingAlias } from './aliases.ts'
import { locateMeeting, locateWorkPackage } from './package.ts'

/**
 * `ki work resolve` reads a name as Summit to Apex (20) sets: its new form, every old top id read as its new one, and
 * what it names in the Cairn store, found under the name as given or any alias form, so a store not yet moved and a
 * moved one both answer. It writes nothing.
 */
export const WORK_RESOLVE_SCHEMA = 'ki/work-resolve/v1' as const

export type ResolvedKind = 'package' | 'meeting' | 'path'

export interface ResolvedWorkName {
  /** The name as given. */
  readonly given: string
  /** Its new form: `ki.summit` as `ki.apex`, `fam.summit` as `tn.apex`, and every form built on them. */
  readonly id: string
  /** What the name was found as in the store, or null where it names nothing there, as a design id. */
  readonly kind: ResolvedKind | null
  /** The folder or file it names, absolute, or null where it names nothing in the store. */
  readonly found: string | null
}

export interface WorkResolveReport {
  readonly schema: typeof WORK_RESOLVE_SCHEMA
  readonly store: string
  readonly names: readonly ResolvedWorkName[]
}

/**
 * One name resolved: a path, holding `/`, from the working directory, then from the store; a `meeting:` id among the
 * meetings; any other name as a package, its sub-package and seat forms included, then as a meeting.
 */
export const resolveWorkName = async (
  store: string,
  workingDirectory: string,
  given: string
): Promise<ResolvedWorkName> => {
  const named = (kind: ResolvedKind | null, found: string | undefined): ResolvedWorkName => ({
    given,
    id: apexForm(given),
    kind: found === undefined ? null : kind,
    found: found ?? null
  })
  if (given.includes('/'))
    return named(
      'path',
      (await existingAlias(resolve(workingDirectory, given))) ?? (await existingAlias(resolve(store, given)))
    )
  if (!given.startsWith('meeting:')) {
    const located = await locateWorkPackage(store, given).catch(() => undefined)
    if (located !== undefined) return named('package', located.folder)
  }
  return named('meeting', await locateMeeting(store, given))
}

/** Every name resolved against the store, in the order given. */
export const resolveWorkNames = async (
  store: string,
  workingDirectory: string,
  names: readonly string[]
): Promise<WorkResolveReport> => ({
  schema: WORK_RESOLVE_SCHEMA,
  store,
  names: await Promise.all(names.map((name) => resolveWorkName(store, workingDirectory, name)))
})
