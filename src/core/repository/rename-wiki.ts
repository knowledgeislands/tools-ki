import { posix } from 'node:path'
import type { LinkResult } from '../markdown/links.ts'
import { resolveTarget, type Vault, vaultOf } from '../markdown/vault.ts'
import { type Candidate, wikiTarget, wikiText } from './rename-scan.ts'

const RELATIVE = /^\.{1,2}\//

/**
 * Bare wiki-links a rename leaves naming more than one file (ki.apex change 70, step 3): two files that end with the
 * same kebab-case name, or a bare `[[name]]` that already matched more than one. Each link is checked against the
 * tree as the renames leave it; one that no longer names its file alone is written with its folder path, and where no
 * one file can be told apart it is left for a person to choose. Either way it is listed.
 */

export interface AmbiguousLink {
  readonly file: string
  readonly line: number
  /** The link's target, fragment and alias as written. */
  readonly from: string
  /** The link as rewritten with its folder path; absent where it could not be written so. */
  readonly to?: string
  /** The files of the link's name once the renames land. */
  readonly candidates: readonly string[]
}

/** The vault as it stands once the renames land. */
export const vaultAfter = (vault: Vault, byPath: ReadonlyMap<string, string>): Vault =>
  vaultOf(
    vault.root,
    [...vault.files].map((path) => byPath.get(path) ?? path)
  )

/**
 * Of the files an ambiguous link matches, the one it names as Obsidian reads it, with no kebab-case equivalence: the
 * one file whose path is, or ends with, the target as written, compared without case; none where two are.
 */
const intended = (target: string, candidates: readonly string[]): string | undefined => {
  const names = (/\.md$/i.test(target) ? [target] : [`${target}.md`, target]).map((name) => name.toLowerCase())
  const matches = candidates.filter((candidate) => {
    const folded = candidate.toLowerCase()
    return names.some((name) => folded === name || folded.endsWith(`/${name}`))
  })
  return matches.length === 1 ? matches[0] : undefined
}

/** Whether a wiki-link target, read from `source`, names `path` alone in the vault. */
const names = (vault: Vault, source: string, target: string, path: string): boolean => {
  const resolution = resolveTarget(vault, source, target)
  return resolution.kind === 'resolved' && resolution.path === path
}

/** The files in a vault holding a path's file name, compared without case. */
const sameName = (vault: Vault, path: string): string[] => {
  const name = posix.basename(path).toLowerCase()
  return vault.entries.filter((entry) => posix.basename(entry.folded) === name).map((entry) => entry.path)
}

export interface WikiPlan {
  /** The link's new text, where it changes. */
  readonly replacement?: string
  readonly ambiguous?: AmbiguousLink
}

/**
 * Plans one wiki-link: its rewrite where its file is renamed, written with the file's folder path where the name
 * alone would no longer name it, and the listing of a link that names more than one file.
 */
export const planWiki = (link: {
  readonly candidate: Candidate
  readonly result: LinkResult
  readonly file: string
  readonly line: number
  /** The text the candidate spans: its target, fragment and alias as written. */
  readonly covered: string
  readonly byPath: ReadonlyMap<string, string>
  readonly after: Vault
  /** The note holding the link once the renames land; its own path when it stays. */
  readonly fileAfter: string
}): WikiPlan => {
  const { candidate, result, file, line, covered, byPath, after, fileAfter } = link
  let target: string | undefined
  if (result.kind === 'resolved') target = result.path
  else if (result.kind === 'ambiguous') {
    // An ambiguity no rename touches is the link check's to report, not this command's.
    if (!result.candidates.some((path) => byPath.has(path))) return {}
    target = intended(candidate.text, result.candidates)
    if (target === undefined)
      return {
        ambiguous: { file, line, from: covered, candidates: result.candidates.map((path) => byPath.get(path) ?? path) }
      }
  } else return {}
  const now = byPath.get(target) ?? target
  const tail = covered.slice(candidate.text.length)
  // A file not renamed keeps the link as written, which the caller takes as no rewrite.
  const plain =
    now === target ? written(candidate, fileAfter, file, now) : retargeted(candidate, fileAfter, now, target)
  const replacement = wikiText(candidate, plain, tail)
  if (names(after, fileAfter, plain, now)) return { replacement }
  const candidates = sameName(after, now)
  const qualified = wikiTarget(candidate, now)
  if (names(after, fileAfter, qualified, now)) {
    const text = wikiText(candidate, qualified, tail)
    return { replacement: text, ambiguous: { file, line, from: covered, to: text, candidates } }
  }
  return { replacement, ambiguous: { file, line, from: covered, candidates } }
}

/** A link to a file that stays, written again only where it is read from beside a note that moves. */
const written = (candidate: Candidate, fileAfter: string, file: string, now: string): string =>
  RELATIVE.test(candidate.text) && posix.dirname(fileAfter) !== posix.dirname(file)
    ? retargeted(candidate, fileAfter, now, now)
    : candidate.text

/**
 * A link's target written for the file's new path: a relative one from beside the note's new folder, a path as the same
 * number of trailing segments of the new path as it named, a bare name as the new name.
 */
const retargeted = (candidate: Candidate, fileAfter: string, now: string, old: string): string => {
  const text = candidate.text
  let next: string
  if (RELATIVE.test(text)) {
    const relative = posix.relative(posix.dirname(fileAfter), now)
    next = wikiTarget(candidate, text.startsWith('./') && !relative.startsWith('../') ? `./${relative}` : relative)
  } else if (!text.includes('/')) next = wikiTarget(candidate, posix.basename(now))
  else next = wikiTarget(candidate, now.split('/').slice(-text.split('/').length).join('/'))
  // A note that kept its name keeps a link that differs from the new path only in case.
  return posix.basename(now) === posix.basename(old) && next.toLowerCase() === text.toLowerCase() ? text : next
}
