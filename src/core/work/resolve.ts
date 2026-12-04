import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { aliasForms, apexForm } from './aliases.ts'
import { locateMeetingEntry, locateWorkPackage } from './package.ts'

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
  /** The id as the store holds it, an alias only a way to find it; where it names nothing, the new form. */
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
  const named = (id: string, kind: ResolvedKind, found: string): ResolvedWorkName => ({ given, id, kind, found })
  const nothing: ResolvedWorkName = { given, id: apexForm(given), kind: null, found: null }
  if (given.includes('/')) {
    for (const root of [workingDirectory, store])
      for (const form of aliasForms(given)) {
        const path = resolve(root, form)
        if (await stat(path).catch(() => undefined)) return named(form, 'path', path)
      }
    return nothing
  }
  if (!given.startsWith('meeting:')) {
    const located = await locateWorkPackage(store, given).catch(() => undefined)
    if (located !== undefined) {
      const seat = given.includes('@') ? `@${given.split('@').slice(1).join('@')}` : ''
      return named(`${located.id}${seat}`, 'package', located.folder)
    }
  }
  const meeting = await locateMeetingEntry(store, given)
  return meeting === undefined ? nothing : named(meeting.id, 'meeting', meeting.folder)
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
