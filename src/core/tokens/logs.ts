import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isRecord } from './model.ts'

/** A folder's visible sub-folders and JSON Lines files, sorted by name; none where it cannot be read. */
export const listing = async (
  folder: string
): Promise<{ readonly folders: readonly string[]; readonly files: readonly string[] }> => {
  const entries = (await readdir(folder, { withFileTypes: true }).catch(() => []))
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((left, right) => left.name.localeCompare(right.name))
  return {
    folders: entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
    files: entries.filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl')).map((entry) => entry.name)
  }
}

/** Every visible JSON Lines file under a folder, at any depth, in name order. */
export const jsonLinesUnder = async (folder: string): Promise<string[]> => {
  const { folders, files } = await listing(folder)
  const found = files.map((name) => join(folder, name))
  for (const name of folders) found.push(...(await jsonLinesUnder(join(folder, name))))
  return found
}

/** The log files a collection listed but could not read, counted so the run states them as a gap (§4.8). */
export interface Unreadable {
  count: number
}

/**
 * The files last modified at or after the window's start, oldest first: a file last modified before it is skipped
 * (§4.2), and the order is the one in which a call repeated across files is counted where it first appears. A file
 * that cannot be dated, such as one removed since it was listed, is skipped and counted as unreadable.
 */
export const modifiedSince = async <File extends { readonly path: string }>(
  files: readonly File[],
  start: number,
  unreadable: Unreadable
): Promise<File[]> => {
  const dated = await Promise.all(
    files.map(async (file) => ({
      file,
      modified: await stat(file.path).then(
        (stats) => stats.mtimeMs,
        () => {
          unreadable.count += 1
          return Number.NaN
        }
      )
    }))
  )
  return dated
    .filter(({ modified }) => modified >= start)
    .sort((left, right) => left.file.path.localeCompare(right.file.path))
    .sort((left, right) => left.modified - right.modified)
    .map(({ file }) => file)
}

/**
 * A log file's entries, opened for reading only: each line that parses as a JSON object. A line that does not is
 * passed over, and a file that cannot be read has none and is counted as unreadable.
 */
export const readEntries = async (path: string, unreadable: Unreadable): Promise<Record<string, unknown>[]> => {
  const text = await readFile(path, 'utf8').catch(() => {
    unreadable.count += 1
    return ''
  })
  const entries: Record<string, unknown>[] = []
  for (const line of text.split('\n')) {
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      continue
    }
    if (isRecord(value)) entries.push(value)
  }
  return entries
}
