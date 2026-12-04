import { stat } from 'node:fs/promises'

/**
 * Summit to Apex (20): the top package of a territory, and of the work tree, was `<code>.summit` and is
 * `<code>.apex`; True North's, `fam.summit`, is `tn.apex`. An old id is read as its new one for good, by rule and not by
 * list, wherever it stands as an id or a path: a sub-package (`5ge.summit+hnr-offer`), a seat (`cairn.summit@voice`),
 * a meeting (`meeting:cairn.summit.voice`), a design (`cairn.summit-forge`) and every path beneath
 * `work/<territory>/<top>/` and `meetings/<top>/`. Only the id or path segment is read anew, never the plain word.
 */

/** `.summit` closing a segment of an id: after a letter or digit, and before anything that cannot continue it. */
const SUMMIT = /(?<=[a-z0-9])\.summit(?![a-z0-9])/g
/** `.apex` closing a segment of an id, read back as `.summit`. */
const APEX = /(?<=[a-z0-9])\.apex(?![a-z0-9])/g
/** True North's old top folder under its old territory folder, as `work/fam/fam.summit` or `../../fam/fam.summit`. */
const FAM_FOLDER = /(^|\/)fam\/fam\.summit(?![a-z0-9])/g
/** True North's old top id where it stands whole, as `fam.summit`, `meeting:fam.summit.x` or `meetings/fam.summit/`. */
const FAM_ID = /(?<![a-z0-9.-])fam\.summit(?![a-z0-9])/g
const TN_FOLDER = /(^|\/)tn\/tn\.summit(?![a-z0-9])/g
const TN_ID = /(?<![a-z0-9.-])tn\.summit(?![a-z0-9])/g

/** An id or path with every old top id read as its new one: `ki.summit` as `ki.apex`, `fam.summit` as `tn.apex`. */
export const apexForm = (name: string): string =>
  name.replace(FAM_FOLDER, '$1tn/tn.apex').replace(FAM_ID, 'tn.apex').replace(SUMMIT, '.apex')

/** An id with every new top id read as its old one, `ki.apex` as `ki.summit`: the form a not yet moved folder carries. */
export const summitForm = (name: string): string => name.replace(APEX, '.summit')

/**
 * Every form an id or path may stand under in a store on either side of the move, the given one first: as given, its
 * apex form, then its summit forms, True North's under `fam` as well as `tn`. A reader tries each in turn, so a store
 * not yet moved still finds an apex id under its summit folder, and a moved store finds a summit id under its apex.
 */
export const aliasForms = (name: string): readonly string[] => {
  const apex = apexForm(name)
  const summit = apex.replace(APEX, '.summit')
  const fam = summit.replace(TN_FOLDER, '$1fam/fam.summit').replace(TN_ID, 'fam.summit')
  return [...new Set([name, apex, summit, fam])]
}

/** Whether two ids or paths name the same thing, an old top id standing for its new one. */
export const sameWork = (left: string, right: string): boolean => apexForm(left) === apexForm(right)

/** The first of a path's alias forms that exists, the path itself first; undefined when none does. */
export const existingAlias = async (path: string): Promise<string | undefined> => {
  for (const form of aliasForms(path)) if (await stat(form).catch(() => undefined)) return form
  return undefined
}
