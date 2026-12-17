/**
 * A skill named on the command line: the short `<skill>`, or `<owner>/<backpack>:<skill>`, the form
 * a resolved skill's identity takes. The backpack part is absent for the short form.
 */
export interface SkillReference {
  readonly backpack?: string
  readonly name: string
}

export const parseSkillReference = (value: string): SkillReference => {
  const separator = value.lastIndexOf(':')
  return separator < 0 ? { name: value } : { backpack: value.slice(0, separator), name: value.slice(separator + 1) }
}

/** True when the reference names this skill, whichever provider's identity it carries. */
export const matchesSkillReference = (
  reference: SkillReference,
  skill: { readonly name: string; readonly backpack?: string }
): boolean =>
  reference.name === skill.name && (reference.backpack === undefined || reference.backpack === skill.backpack)
