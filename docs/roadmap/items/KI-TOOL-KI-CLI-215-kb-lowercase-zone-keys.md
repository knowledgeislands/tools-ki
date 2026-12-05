---
ki-id: KI-TOOL-KI-CLI-215
ki-area: CLI
title: KB lowercase zone keys
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-horizon: now
ki-status: awaiting-review
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 05b77ff82eefb271eead9c26823b4a942f7317d1
ki-created-at: 2026-12-05T22:00:00Z
ki-updated-at: 2026-12-05T23:00:00Z
---

# KI-TOOL-KI-CLI-215: KB lowercase zone keys

## Goal

The `ki kb` search contract reads and emits the lowercase zone keys `admin`, `journal`, `pillars` and `resources`, with `inbound` and `outbound` unchanged, and still accepts the old keys `Calendar`, `Pillars`, `Resources` and `Admin` as a fallback until every Capital's declaration is updated. The tool change and the `ki-repo-kb` search standard change land together.

## Context

- The Capital layout migration lowercased every Capital's zone folders: `admin/`, `journal/`, `pillars/` and `resources/`, with Calendar becoming `journal/`. The backpack's rubric already reads the new names.
- The `ki-repo-kb` search standard's Declaration bullet (`skills/repository/ki-repo-kb/references/standard-search.md`) still lists `zones: {Calendar, Pillars, Resources, Admin, inbound, outbound}`.
- Code that reads or emits the keys: `ZONES` in `src/core/kb/contract.ts` (also the mapping validation, the `zone` request check and the zone filter on results), `src/core/kb/authority.ts` (reads `skills.ki-repo-kb.zones` from the declaration and defaults each zone to its own name) and `src/core/kb/projection.ts` (emits the mapping and compares it with the current declaration). Tests: `src/core/kb/contract.test.ts` (the `mapping()` fixture and the invalid-zone cases).
- Of the Capital `.ki.toml` declarations that carry `ki-repo-kb`, none sets `zones` explicitly, so all take the defaults and none uses the old keys. The fallback therefore matters only for a declaration that adds `zones` later, and for the default folder names, which change from `Calendar` and the others to the lowercase set.

## Boundary

- **In:**
  - the key names in `ZONES` and their defaults in `authority.ts`;
  - the fallback reading in `authority.ts`, with a warning;
  - the generation mapping in `projection.ts`, including a rebuild when the mapping changes;
  - the tests;
  - the matching edit to the `ki-repo-kb` search standard, landed in the same change.
- **Out:**
  - editing Capitals' declarations or moving their folders;
  - removing the fallback, which is a later record once every declaration is updated.

## Pull

### Approach

Rename `ZONES` and add the old-name table in `contract.ts`; read old keys and the old Title Case folders in `authority.ts` with a warning passed down to the command's standard error; migrate an old-key mapping in `projection.ts`; update the spec and the test fixtures, and add tests for each rule.

### Acceptance

- New keys are read and the default folders are `admin/`, `journal/`, `pillars/` and `resources/`.
- An old key alone warns and is read as its new key; both forms for one zone fail.
- An absent default folder with its old Title Case folder present is read with a warning; neither present is silent.
- Coverage stays at 100% and the full gate is clean.

### Dependencies

- The `ki-repo-kb` search standard's Declaration bullet changes in the same release window, which is the skill owner's.

### Open questions

None; the key names and the fallback were agreed with the skill's owner.

### Repositories

tools-ki only.

### Package

ki.tools.

## Review

### Delivered

`ki kb` reads and emits the lowercase zone keys `admin`, `journal`, `pillars`, `resources`, `inbound` and `outbound`, with default folders equal to their keys. An old key alone warns and is read as its new key, `Calendar` becoming `journal`; both forms for one zone is an error. Where a zone's default folder is absent but its old Title Case folder exists, the old folder is read with a warning, as the backpack's layout checks do. Excluded, as the boundary sets: editing Capitals' declarations or folders, the standard's own edit, and removing the fallback.

### Change Summary

- `src/core/kb/contract.ts`: `ZONES` renamed and `OLD_ZONE_NAMES` added.
- `src/core/kb/authority.ts`: the key fallback, the both-forms error and the folder fallback, read from the directory so a case-insensitive file system agrees with Git; warnings go to a callback.
- `src/core/kb/projection.ts` and `search.ts`: the callback passed through to standard error as `ki: warning:`; a mapping published under the old keys is replaced by the next index.
- `docs/specs/kb-search.md` and `docs/specs/references/kb-search-synthetic.json`: the new keys and the fallback. `man/ki.1` names no zone keys and is unchanged.
- Tests: the existing KB fixtures use the lowercase folders; new tests cover the default folders, an old key warning, both forms failing, the old-folder fallback with its warning, and an old-key mapping being replaced.

### Verification

- `vitest run --coverage`: 1,459 tests passed at the 100% thresholds; `tsc --noEmit`, `knip` and `syncpack lint` clean; `mandoc -T lint man/ki.1` clean. `biome check` on the changed files is clean; across the repository it reports one existing `useTemplate` finding in `src/tests/cli/skill/generate.test.ts` and a config schema version notice, neither touched here.
- Live check through the projection step on two Capitals, with a temporary registry and state outside the real ones: ki-principal gave 263 documents under `admin`, `journal`, `pillars`, `resources`, `+` and `-` with no warning; tn-principal gave 69 documents under `Admin`, `Calendar`, `Pillars` and `Resources` with four old-folder warnings, so its calendar stays in search. The qmd engine and its models were not run, so no query was answered end to end.

### Outstanding concerns

- The `ki-repo-kb` search standard's Declaration bullet still lists the old keys until the skill's owner lands the matching edit.
- No Capital declares `zones`, so the old-key fallback is exercised by tests only.
- tn-principal still has Title Case folders and will warn until it is migrated.

### Post-change review

The change follows the agreed rules. The fallback is read-only: no declaration or folder is rewritten.

### Mini recap

Lowercase zone keys and folders are read, with warnings for the old keys and folders; both forms of a key fail.

## Discussion

Proposed keys: `admin`, `journal`, `pillars`, `resources`, `inbound`, `outbound`, matching the folders. Only Calendar maps to a different name (`journal`); the rest differ by case only.

Proposed fallback, in `authority.ts` where the declaration is read:

1. The new key is preferred.
2. An old key alone is accepted, mapped to its new key, and reported with a warning naming the declaration and the replacement.
3. Both the old and the new key for one zone present is an error (`conflicting zone keys`), not new-wins, so that a half-migrated declaration is not silently resolved.
4. Any other key stays an error, as now.

The emitted mapping and the search response use the new keys only. A cached generation built with the old keys is rebuilt, as the existing mapping comparison already does.

Open question: the key names are to be agreed with the owner of the `ki-repo-kb` skill before either side lands, in particular `journal` for Calendar and whether the keys stay lowercase on the wire.
