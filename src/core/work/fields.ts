import outsideFields from './outside-fields.json' with { type: 'json' }

/**
 * Front-matter fields an outside tool defines keep that tool's name rather than taking the `ki-` prefix
 * (OUTSIDE-FIELDS a): Obsidian's, the Agent Skills fields with `argument-hint`, and the ones a site generator or
 * formatter reads. The one tracked list is `ki-authoring`'s data file `assets/outside-fields.json` in
 * ki-agent-backpack, vendored byte for byte beside this module with a pinned receipt in its test.
 */
export const OBSIDIAN_FIELDS: readonly string[] = outsideFields.obsidian
export const OUTSIDE_FIELDS: ReadonlySet<string> = new Set<string>(Object.values(outsideFields).flat())

/**
 * The ledger's top-level fields under their retired names, with the names read now: the ledger takes the `ki-` prefix
 * like every other note, and the keys nested inside its fields keep their names (FM-PREFIX, NESTED-KEYS a).
 */
export const RETIRED_LEDGER_FIELDS: Readonly<Record<string, string>> = {
  last_id: 'ki-last-id',
  areas: 'ki-areas',
  work: 'ki-work'
}

/** The retired ledger field names a ledger's front matter still carries, in ledger order; none are read. */
export const retiredLedgerFields = (fields: Readonly<Record<string, unknown>> | null | undefined): readonly string[] =>
  Object.keys(fields ?? {}).filter((key) => Object.hasOwn(RETIRED_LEDGER_FIELDS, key))

/** Names the retired ledger fields and their forward names, for a warning or a reason. */
export const describeRetiredLedgerFields = (retired: readonly string[]): string =>
  `names ${retired.join(', ')}, retired field name${retired.length === 1 ? '' : 's'} not read; ledger fields are ki- and kebab case, as ${retired.map((key) => RETIRED_LEDGER_FIELDS[key]).join(', ')}`
