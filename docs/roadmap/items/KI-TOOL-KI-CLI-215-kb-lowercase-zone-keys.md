---
ki-id: KI-TOOL-KI-CLI-215
ki-area: CLI
title: KB lowercase zone keys
ki-project: tools-burndown
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-05T22:00:00Z
ki-updated-at: 2026-12-05T22:00:00Z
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

## Discussion

Proposed keys: `admin`, `journal`, `pillars`, `resources`, `inbound`, `outbound`, matching the folders. Only Calendar maps to a different name (`journal`); the rest differ by case only.

Proposed fallback, in `authority.ts` where the declaration is read:

1. The new key is preferred.
2. An old key alone is accepted, mapped to its new key, and reported with a warning naming the declaration and the replacement.
3. Both the old and the new key for one zone present is an error (`conflicting zone keys`), not new-wins, so that a half-migrated declaration is not silently resolved.
4. Any other key stays an error, as now.

The emitted mapping and the search response use the new keys only. A cached generation built with the old keys is rebuilt, as the existing mapping comparison already does.

Open question: the key names are to be agreed with the owner of the `ki-repo-kb` skill before either side lands, in particular `journal` for Calendar and whether the keys stay lowercase on the wire.
