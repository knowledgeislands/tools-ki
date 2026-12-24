import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { KiError } from '../errors.ts'
import { aliasForms, apexForm, sameWork, summitForm } from './aliases.ts'
import { directories, frontMatter, PACKAGE_ENTRY, STORE_WORK } from './store.ts'

interface MarkdownFile {
  readonly path: string
  readonly fields: Record<string, unknown>
  readonly body: string
}

const readMarkdown = async (path: string): Promise<MarkdownFile | undefined> => {
  const text = await readFile(path, 'utf8').catch(() => undefined)
  if (text === undefined) return undefined
  const fields = frontMatter(text)
  if (fields === undefined) throw new KiError(`${path} has no readable front matter`)
  return { path, fields, body: text }
}

/** A package found by its id: its folder and that folder's id, the form of the id that found it. */
export interface LocatedWorkPackage {
  readonly folder: string
  readonly id: string
}

/**
 * The folder of a package named by its id: `work/<territory>/<id>/`, a sub-package `<id>+<name>` one folder down,
 * its entry file's `ki-id` confirming it. A seat's `<id>@<role>` names its package. Each alias form of the id is tried
 * after the id as given, so an old id finds its new folder and a new id a store not yet moved (Summit to Apex (20)).
 */
export const locateWorkPackage = async (store: string, given: string): Promise<LocatedWorkPackage> => {
  for (const id of aliasForms(given.split('@')[0] as string)) {
    const [base, ...subs] = id.split('+')
    const territory = (base as string).split('.')[0] as string
    const folder = join(store, STORE_WORK, territory, base as string, ...subs)
    const written = (await readMarkdown(join(folder, PACKAGE_ENTRY)))?.fields['ki-id']
    if (typeof written === 'string' && sameWork(written, id)) return { folder, id }
  }
  throw new KiError(
    `no work package ${given} in ${join(store, STORE_WORK)}`,
    1,
    'name a package by its ki-id, as ki.apex, or pass --store <dir> for another store'
  )
}

/** The id a meeting's entry file carries after `meeting:` in its `ki-id`, which is its folder's name. */
const meetingId = (entry: MarkdownFile): string => String(entry.fields['ki-id']).replace(/^meeting:/, '')

/** Every meeting entry file in the store's `meetings/`, at a node or one folder below it. */
const meetingEntries = async (store: string): Promise<readonly MarkdownFile[]> => {
  const root = join(store, 'meetings')
  const folders = (
    await Promise.all(
      (
        await directories(root)
      ).map(async (node) => [
        join(root, node),
        ...(await directories(join(root, node))).map((name) => join(root, node, name))
      ])
    )
  ).flat()
  const entries = await Promise.all(
    folders.map((folder) => readMarkdown(join(folder, PACKAGE_ENTRY)).catch(() => undefined))
  )
  return entries.filter((entry): entry is MarkdownFile => entry?.fields['ki-document-type'] === 'meeting')
}

/**
 * The meeting entry a session names by the id after `meeting:` in its `ki-id`, with or without that prefix. The given
 * form is tried first, then its alias forms, an old id read as its new one or a new id finding a store not yet moved
 * (Summit to Apex (20)).
 */
const namedMeeting = (entries: readonly MarkdownFile[], given: string): MarkdownFile | undefined => {
  const named = given.replace(/^meeting:/, '')
  return (
    entries.find((entry) => meetingId(entry) === named) ?? entries.find((entry) => sameWork(meetingId(entry), named))
  )
}

/**
 * The meeting a name gives, by its id or its folder as a session names it: its folder and the id it stands under on
 * disk, `meeting:` prefixed; undefined where none.
 */
export const locateMeetingEntry = async (
  store: string,
  given: string
): Promise<{ readonly folder: string; readonly id: string } | undefined> => {
  const found = namedMeeting(await meetingEntries(store), given)
  if (found === undefined) return undefined
  const folder = dirname(found.path)
  // The id is the one the folder stands under: its top folder, `meetings/<top>/`, says apex or summit.
  const id = meetingId(found)
  const top = basename(dirname(folder))
  return { folder, id: `meeting:${top.endsWith('.apex') ? apexForm(id) : summitForm(id)}` }
}
