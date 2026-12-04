import { lstat, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { KiError } from '../errors.ts'
import { readTokenData } from './data.ts'
import type { SnapshotKind, TokenData } from './model.ts'

/** The store's folder for token-economics analysis, apart from work records (§4.6). */
export const TOKEN_ECONOMICS = join('analysis', 'token-economics')

/** A baseline kept as a folder holds its data file under this name (§4.6). */
const FOLDER_DATA_FILE = 'data.json'

/** The stem of §4.6: the UTC day the window ends, then the kind. */
export const snapshotStem = (windowEnd: string, kind: SnapshotKind): string =>
  `${windowEnd.slice(0, 10).replaceAll('-', '')}-${kind}`

/** The folder a snapshot's data file sits in: beside it, or above a baseline's `<stem>/data.json`. */
export const snapshotFolder = (dataFile: string): string =>
  basename(dataFile) === FOLDER_DATA_FILE ? dirname(dirname(dataFile)) : dirname(dataFile)

/** The data file of a stem in a folder, as `<stem>.json` or a baseline's `<stem>/data.json`, or undefined. */
export const stemDataFile = async (folder: string, stem: string): Promise<string | undefined> => {
  for (const path of [join(folder, `${stem}.json`), join(folder, stem, FOLDER_DATA_FILE)])
    if (
      await lstat(path).then(
        (stats) => stats.isFile(),
        () => false
      )
    )
      return path
  return undefined
}

export interface PreviousSnapshot {
  readonly stem: string
  readonly data: TokenData
}

/**
 * The snapshot a new one compares with: of the folder's snapshots in this format whose window ends no later than the
 * new one's, the latest by its window's end, then by when it was taken. One in another format, such as a baseline
 * taken before the format, or one whose times do not parse, is passed over with a warning, since its figures cannot
 * be compared or placed.
 */
export const findPreviousSnapshot = async (
  folder: string,
  stem: string,
  windowEnd: string,
  warn: (message: string) => void
): Promise<PreviousSnapshot | undefined> => {
  const names = await readdir(folder).catch(() => [])
  const stems = [...new Set(names.map((name) => name.replace(/\.(json|md)$/, '')))]
    .filter((candidate) => /^\d{8}-/.test(candidate) && candidate !== stem)
    .sort()
  const found: PreviousSnapshot[] = []
  for (const candidate of stems) {
    const path = await stemDataFile(folder, candidate)
    if (path === undefined) continue
    const data = await readTokenData(path).catch((error: Error) => {
      warn(`${error.message}; ${candidate} is not taken as the previous snapshot`)
      return undefined
    })
    if (data && Date.parse(data.window.end) <= Date.parse(windowEnd)) found.push({ stem: candidate, data })
  }
  // readTokenData has checked that both times parse, so they order by time, not by their digits.
  const order = (left: PreviousSnapshot, right: PreviousSnapshot): number =>
    Date.parse(left.data.window.end) - Date.parse(right.data.window.end) ||
    Date.parse(left.data.taken) - Date.parse(right.data.taken)
  return found.sort(order).at(-1)
}

export interface SnapshotFiles {
  readonly data: string
  readonly report: string
}

/** Where a snapshot's two files go in the store's token-economics folder. */
export const snapshotPaths = (store: string, stem: string): SnapshotFiles => {
  const folder = join(store, TOKEN_ECONOMICS)
  return { data: join(folder, `${stem}.json`), report: join(folder, `${stem}.md`) }
}

/**
 * Writes a snapshot's data file and report into the store's working tree, refusing a stem already there in either
 * form, and removing the first file again where the second cannot be written, so no half snapshot is left. It stages,
 * commits and pushes nothing: the store's keeper commits it.
 */
export const writeSnapshot = async (
  files: SnapshotFiles,
  stem: string,
  contents: { readonly data: string; readonly report: string },
  stat: typeof lstat
): Promise<void> => {
  const folder = dirname(files.data)
  const existing = await Promise.all(
    [files.data, files.report, join(folder, stem)].map((path) =>
      stat(path).then(
        () => path,
        () => undefined
      )
    )
  )
  const taken = existing.filter((path) => path !== undefined)
  if (taken.length)
    throw new KiError(
      `snapshot ${stem} already exists: ${taken.join(', ')}`,
      1,
      'keep the snapshot that is there, or take one of another kind with --kind'
    )
  await mkdir(folder, { recursive: true })
  const written: string[] = []
  try {
    for (const [path, text] of [
      [files.data, contents.data],
      [files.report, contents.report]
    ] as const) {
      await writeFile(path, text, { flag: 'wx' })
      written.push(path)
    }
  } catch (error) {
    await Promise.all(written.map((path) => rm(path, { force: true })))
    throw new KiError(
      `cannot write snapshot ${stem}: ${(error as Error).message}; nothing of it is left in the store`,
      1,
      'see what holds the stem in the store, then take the snapshot again'
    )
  }
}
