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
 * The work-item format's top-level record fields, `ki-` and kebab case bar `title` (FM-PREFIX, OUTSIDE-FIELDS a): the
 * one list every roadmap command reads a record through, so list, the moves, migration and prune accept exactly the
 * fields the roadmap audit does. It mirrors `RECORD_FIELDS` in ki-agent-backpack's
 * `skills/work/ki-work-roadmap/scripts/rubric/contexts/record-fields.ts`, in that order; its test names the commit.
 */
export const RECORD_FIELDS = [
  'ki-id',
  'ki-area',
  'title',
  'ki-kind',
  'ki-purpose',
  'ki-project',
  'ki-theme',
  'ki-initiative',
  'ki-component',
  'ki-priority',
  'ki-size',
  'ki-assignee',
  'ki-horizon',
  'ki-hold',
  'ki-target',
  'ki-status',
  'ki-resolution',
  'ki-resolution-target',
  'ki-blocks',
  'ki-blocked-by',
  'ki-task-links',
  'ki-baseline-ref',
  'ki-created-at',
  'ki-updated-at',
  'ki-transferred-from',
  'ki-housekeeping-template',
  'ki-scheduled-for'
] as const
export type RecordField = (typeof RECORD_FIELDS)[number]

/**
 * Retired record fields the format says must be absent, which the audit fails: read only so a listing reports them as
 * legacy shapes and the one-time migration carries them to the current fields.
 */
export const RETIRED_RECORD_FIELDS = [
  'ki-waiting-on-trades',
  'ki-intake-disposition',
  'ki-intake-disposition-target'
] as const
export type RetiredRecordField = (typeof RETIRED_RECORD_FIELDS)[number]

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
