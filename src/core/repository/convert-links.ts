import { readFile, realpath, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { KiError } from '../errors.ts'
import { indexVault } from '../markdown/vault.ts'
import {
  anchorMismatches,
  type ConvertedKind,
  convertNote,
  indexNotes,
  type LinkEvent,
  resolutionMismatches
} from './convert-links-note.ts'
import {
  type ApplyJournal,
  beginJournal,
  git,
  type RenameFilesContext,
  recordCommit,
  rollBack,
  SOURCES,
  touch,
  waitForIndexLock
} from './rename-scan.ts'
import { inTnTerritory, linksLeftAlone, readDeclaration, skipRules } from './rename-skips.ts'

export type { RenameFilesContext } from './rename-scan.ts'

/**
 * Wikilink conversion (`ki repo convert-links`): one repository's notes have their `[[wikilinks]]` written as
 * note-relative Markdown links, `[text](<path.md>)`, one commit per zone (a top-level folder). A repository in the `tn` territory, and the notes in a folder `tn/` or below, are left as they are (tn parking). A port of Lupin's
 * converter, which converted personal-principal's 5,642 links. The command writes only inside the repository's root,
 * never renames a file and pushes nothing; every converted link is checked to resolve to the file it did before, and
 * a conversion that fails the check is never written.
 */

export interface ConvertLinksOptions {
  /** Convert only the notes whose path starts with one of these; none means every note. */
  readonly zones: readonly string[]
  /** Convert a link whose case differs from the one file it matches. */
  readonly caseInsensitive: boolean
  /** How many spread-out conversions the plan shows as before and after. */
  readonly sample: number
}

export interface LinkRecord {
  readonly file: string
  readonly line: number
  readonly kind: string
  readonly raw: string
  readonly after?: string
}

export interface ZoneSummary {
  readonly zone: string
  /** Notes the zone's commit changes. */
  readonly notes: number
  /** Each kind of link met in the zone's notes, counted. */
  readonly counts: Readonly<Record<string, number>>
}

export interface ZoneCommit {
  readonly zone: string
  readonly commit: string
  readonly notes: number
}

export interface ConvertLinksPlan {
  readonly root: string
  readonly zones: readonly ZoneSummary[]
  /** Each kind of link met, counted over the repository. */
  readonly totals: Readonly<Record<string, number>>
  /** Links left as written that a person may want to look at: not in code, not a placeholder. */
  readonly left: readonly LinkRecord[]
  /** Every link met. */
  readonly details: readonly LinkRecord[]
  readonly samples: readonly LinkRecord[]
  /** Notes changed. */
  readonly changed: readonly string[]
  /** Notes left whole because they are not valid UTF-8. */
  readonly unreadable: readonly string[]
  /** Where a converted link would resolve differently from before; apply refuses while any stands. */
  readonly mismatches: readonly string[]
  /** Paths git reports as changed or untracked; apply refuses while any stands. */
  readonly dirty: readonly string[]
  readonly upstream: string | undefined
  readonly ahead: number
  readonly behind: number
  readonly skippedSources: number
  /** The repository is in the `tn` territory (tn parking), so no note is converted. */
  readonly tnTerritory: boolean
  /** Set by apply: each zone's commit. */
  readonly commits: readonly ZoneCommit[]
}

interface NoteEdit {
  readonly path: string
  readonly zone: string
  readonly input: string
  readonly output: string
}

const CONVERTED: readonly ConvertedKind[] = [
  'plain',
  'alias',
  'heading',
  'heading-dropped',
  'block-ref',
  'embed-image',
  'embed-note',
  'embed-other'
]

/** The zone of a note: its top-level folder, or `(root)` for a note at the root. */
export const zoneOf = (path: string): string => (path.includes('/') ? (path.split('/')[0] as string) : '(root)')

/** Notes the conversion reads: Markdown outside hidden folders, `node_modules/`, the working areas and received material. */
const audited = (path: string): boolean => {
  const parts = path.split('/')
  return (
    path.endsWith('.md') &&
    !parts.some((part) => part.startsWith('.') || part === 'node_modules' || SOURCES.test(part)) &&
    !['+', '-'].includes(parts[0] as string)
  )
}

const count = (counts: Record<string, number>, kind: string): void => {
  counts[kind] = (counts[kind] ?? 0) + 1
}

const trackedFiles = async (context: RenameFilesContext, root: string): Promise<string[]> =>
  (await git(context, root, ['ls-files', '-z'])).split('\0').filter(Boolean)

const recordOf = (file: string, event: LinkEvent): LinkRecord => ({
  file,
  line: event.line,
  kind: event.kind,
  raw: event.raw,
  ...(event.after === undefined ? {} : { after: event.after })
})

const compute = async (
  context: RenameFilesContext,
  root: string,
  options: ConvertLinksOptions
): Promise<{ plan: ConvertLinksPlan; edits: NoteEdit[] }> => {
  const physical = await realpath(root)
  if (physical.split(sep).some((part) => SOURCES.test(part)))
    throw new KiError(`${physical} is under an OneDrive sources-* folder; nothing there is converted`, 1)
  const top = (await git(context, physical, ['rev-parse', '--show-toplevel'])).trim()
  if ((await realpath(top)) !== physical) throw new KiError(`${physical} is not the root of a Git working tree`, 1)
  const tracked = await trackedFiles(context, physical)
  const declaration = await readDeclaration(physical)
  const tnTerritory = inTnTerritory(physical, declaration)
  const rules = await skipRules(physical, declaration, tracked)
  const vault = await indexVault(physical)
  const index = indexNotes([...vault.files], (path) => readFile(join(physical, path), 'utf8'))
  const convert = { caseInsensitive: options.caseInsensitive }
  const totals: Record<string, number> = {}
  const perZone = new Map<string, { notes: number; counts: Record<string, number> }>()
  const details: LinkRecord[] = []
  const left: LinkRecord[] = []
  const mismatches: string[] = []
  const unreadable: string[] = []
  const edits: NoteEdit[] = []
  for (const path of tracked.filter((name) => vault.files.has(name) && audited(name)).sort()) {
    if (options.zones.length > 0 && !options.zones.some((zone) => path.startsWith(zone))) continue
    if (tnTerritory || linksLeftAlone(path, rules)) continue
    const bytes = await readFile(join(physical, path))
    const input = bytes.toString('utf8')
    if (!input.includes('[[')) continue
    if (!Buffer.from(input, 'utf8').equals(bytes)) {
      unreadable.push(path)
      continue
    }
    const { output, events } = await convertNote(index, path, input, convert)
    const zone = zoneOf(path)
    const entry = perZone.get(zone) ?? { notes: 0, counts: {} }
    perZone.set(zone, entry)
    for (const event of events) {
      count(totals, event.kind)
      count(entry.counts, event.kind)
      if (event.caseMatched === true) count(totals, 'case-matched')
      const record = recordOf(path, event)
      details.push(record)
      if (!event.converted && event.kind !== 'code' && event.kind !== 'placeholder') left.push(record)
    }
    if (output === input) continue
    entry.notes++
    edits.push({ path, zone, input, output })
    mismatches.push(
      ...resolutionMismatches(index, path, input, output, convert),
      ...(await anchorMismatches(index, path, events))
    )
  }
  const converted = details.filter((record) => (CONVERTED as readonly string[]).includes(record.kind))
  const step = Math.max(1, Math.floor(converted.length / Math.max(options.sample, 1)))
  const status = await git(context, physical, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
  const level = await levelOf(context, physical)
  const plan: ConvertLinksPlan = {
    root: physical,
    zones: [...perZone]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([zone, entry]) => ({ zone, notes: entry.notes, counts: entry.counts })),
    totals,
    left,
    details,
    samples:
      options.sample > 0 ? converted.filter((_, position) => position % step === 0).slice(0, options.sample) : [],
    changed: edits.map((edit) => edit.path),
    unreadable,
    mismatches,
    dirty: status
      .split('\0')
      .filter(Boolean)
      .map((entry) => entry.slice(3)),
    ...level,
    skippedSources: tracked.filter((path) => path.split('/').some((part) => SOURCES.test(part))).length,
    tnTerritory,
    commits: []
  }
  return { plan, edits }
}

/** Where the branch stands against its upstream, from what is already fetched; none is compared where there is no upstream. */
const levelOf = async (
  context: RenameFilesContext,
  root: string
): Promise<{ upstream: string | undefined; ahead: number; behind: number }> => {
  const upstream = await git(context, root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])
    .then((name) => name.trim())
    .catch(() => undefined)
  if (upstream === undefined) return { upstream, ahead: 0, behind: 0 }
  const [ahead, behind] = (await git(context, root, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']))
    .trim()
    .split(/\s+/)
    .map(Number) as [number, number]
  return { upstream, ahead, behind }
}

/** Plans the conversion of one repository without changing anything. */
export const planConvertLinks = async (
  context: RenameFilesContext,
  root: string,
  options: ConvertLinksOptions
): Promise<ConvertLinksPlan> => (await compute(context, root, options)).plan

/** The commit message of one zone: counts only, as the paths are in the commit itself. */
export const convertCommitMessage = (zone: string, summary: ZoneSummary): string => {
  const converted = CONVERTED.reduce((sum, kind) => sum + (summary.counts[kind] ?? 0), 0)
  return `chore(links): convert wikilinks to Markdown links in ${zone === '(root)' ? 'the root' : zone}\n\nLinks converted: ${converted} in ${summary.notes} notes.`
}

/** Paths are added in chunks, so a zone of thousands of notes never overruns the argument limit. */
const CHUNK = 200

/**
 * Applies a plan: each zone's notes are written, read back, staged by literal path and committed on their own, so a
 * zone is one commit to review or revert. Refuses on a dirty tree, a branch ahead of or behind its upstream, and a
 * conversion whose links would resolve differently; the plan is read again first so a stale one never lands. A step that
 * fails undoes only the zones' own commits and notes, and reports instead of undoing where another session's work has
 * landed (`rollBack`).
 */
export const applyConvertLinks = async (
  context: RenameFilesContext,
  root: string,
  options: ConvertLinksOptions
): Promise<ConvertLinksPlan> => {
  const { plan, edits } = await compute(context, root, options)
  if (plan.dirty.length > 0)
    throw new KiError(
      `${plan.root} has uncommitted changes (${plan.dirty.slice(0, 5).join(', ')}${plan.dirty.length > 5 ? ', ...' : ''})`,
      1,
      'commit or discard them, then run again'
    )
  if (plan.ahead > 0 || plan.behind > 0)
    throw new KiError(
      `${plan.root} is not level with ${plan.upstream} (ahead ${plan.ahead}, behind ${plan.behind})`,
      1,
      'push or pull, then run again'
    )
  if (plan.mismatches.length > 0)
    throw new KiError(
      `refusing to convert: ${plan.mismatches.slice(0, 5).join('; ')}${plan.mismatches.length > 5 ? '; ...' : ''}`,
      1,
      'nothing was changed'
    )
  // Nothing changes before the index lock is clear; a failure once changes begin undoes only this apply's own work.
  await waitForIndexLock(context, plan.root)
  const journal = await beginJournal(context, plan.root)
  try {
    return await convertZones(context, plan, edits, journal)
  } catch (error) {
    return await rollBack(context, plan.root, journal, error)
  }
}

const convertZones = async (
  context: RenameFilesContext,
  plan: ConvertLinksPlan,
  edits: Awaited<ReturnType<typeof compute>>['edits'],
  journal: ApplyJournal
): Promise<ConvertLinksPlan> => {
  const commits: ZoneCommit[] = []
  for (const summary of plan.zones.filter((zone) => zone.notes > 0)) {
    const zoneEdits = edits.filter((edit) => edit.zone === summary.zone)
    const paths = zoneEdits.map((edit) => edit.path)
    // Recorded before any is written, so a rollback knows which paths are the apply's own.
    touch(journal, paths)
    for (const edit of zoneEdits) await writeFile(join(plan.root, edit.path), edit.output)
    // Read back before anything is staged: a note that is not what was planned is put back, and nothing lands.
    /* v8 ignore next 4 -- a write that reads back differently is a failing disk, which a fixture cannot make */
    for (const edit of zoneEdits)
      if ((await readFile(join(plan.root, edit.path), 'utf8')) !== edit.output) {
        await git(context, plan.root, ['checkout', '--', ...paths])
        throw new KiError(`${edit.path} did not read back as written; the zone was restored`, 1)
      }
    for (let from = 0; from < paths.length; from += CHUNK)
      await git(context, plan.root, ['add', '--', ...paths.slice(from, from + CHUNK)])
    const staged = (await git(context, plan.root, ['diff', '--cached', '--name-only', '--no-renames', '-z']))
      .split('\0')
      .filter(Boolean)
    const stray = staged.filter((path) => !new Set(paths).has(path))
    /* v8 ignore next 2 -- the tree was verified clean moments before, so only a racing session reaches this */
    if (stray.length > 0)
      throw new KiError(`the index holds paths outside the conversion (${stray.join(', ')}); nothing was committed`, 1)
    await git(context, plan.root, ['commit', '-q', '-m', convertCommitMessage(summary.zone, summary)])
    await recordCommit(context, plan.root, journal)
    commits.push({
      zone: summary.zone,
      commit: (await git(context, plan.root, ['rev-parse', '--short', 'HEAD'])).trim(),
      notes: summary.notes
    })
  }
  return { ...plan, commits }
}
