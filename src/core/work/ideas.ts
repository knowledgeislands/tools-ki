import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { noteFrontmatter } from './registry.ts'

/** A Capital keeps its territory's ideas here, one flat file per idea, listed in the folder's `_index.md`. */
export const IDEAS_DIRECTORY = 'docs/ideas'
/** The Capital's Harbour, which keeps deliveries only; a flat idea still standing here has not yet moved. */
const HARBOUR_DIRECTORY = '+/_harbour'

/** One idea waiting in a territory's ideation, linked upwards to the Project or theme it would serve. */
export interface Idea {
  /** The idea's file, relative to its Capital's root. */
  readonly path: string
  /** Its front-matter `title`, or its file name without `.md` when it carries none. */
  readonly title: string
  /** `ki-project`, as written: a bare slug in the Capital's own territory or `<territory>/<slug>`. */
  readonly project?: string
  /** `ki-theme`, as written, in the same reference forms. */
  readonly theme?: string
  /** `ki-repository`: the member repository the idea would land in. */
  readonly repository?: string
  /** Read from `+/_harbour/`, where it waits until the territory's leader moves it into `docs/ideas/`. */
  readonly unmoved?: true
}

const text = (values: Record<string, unknown> | undefined, field: string): string | undefined => {
  const value = values?.[field]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** The regular Markdown files directly inside one folder, in name order; subfolders are never read. */
const flatNotes = async (directory: string, skipped: (name: string) => boolean): Promise<readonly string[]> =>
  (await readdir(directory, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && !skipped(entry.name))
    .map(({ name }) => name)
    .sort()

const readIdeas = async (root: string, directory: string, names: readonly string[], unmoved: boolean) =>
  Promise.all(
    names.map(async (name): Promise<Idea> => {
      const values = noteFrontmatter(await readFile(join(root, directory, name), 'utf8'))
      const project = text(values, 'ki-project')
      const theme = text(values, 'ki-theme')
      const repository = text(values, 'ki-repository')
      return {
        path: `${directory}/${name}`,
        title: text(values, 'title') ?? name.slice(0, -'.md'.length),
        ...(project ? { project } : {}),
        ...(theme ? { theme } : {}),
        ...(repository ? { repository } : {}),
        ...(unmoved ? { unmoved: true as const } : {})
      }
    })
  )

/**
 * Reads a Capital's ideas: each flat `docs/ideas/*.md` file but its `_index.md` list and any other `_`-led page, then,
 * while ideas are still moving, each flat `+/_harbour/*.md` file but the Harbour's README.md and `_index.md`, marked as
 * not yet moved. Nothing in a subfolder is an idea, so the Harbour's dated delivery folders are never read.
 */
export const loadIdeas = async (root: string): Promise<readonly Idea[]> => [
  ...(await readIdeas(
    root,
    IDEAS_DIRECTORY,
    await flatNotes(join(root, IDEAS_DIRECTORY), (name) => name.startsWith('_')),
    false
  )),
  ...(await readIdeas(
    root,
    HARBOUR_DIRECTORY,
    await flatNotes(join(root, HARBOUR_DIRECTORY), (name) => name === 'README.md' || name.startsWith('_')),
    true
  ))
]
