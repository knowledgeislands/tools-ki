---
ki-id: KI-TOOL-KI-CLI-201
ki-area: CLI
title: Backpack step 8 readers
ki-kind: deliver
ki-purpose: corrective
ki-project: tools-burndown
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 6185faa4da77d0a4eefda69068374a7fdf60544f
ki-created-at: 2026-12-02T08:54:13Z
ki-updated-at: 2026-12-03T08:06:00Z
---

# KI-TOOL-KI-CLI-201: Backpack step 8 readers

## Goal

`ki` follows two things step 8 of cairn.summit's Repository shapes (11) put in ki-agent-backpack: a leftover `[skills.ki-trades]` table is skipped as a retired skill rather than failing as unresolvable, and the outside-field list comes from the backpack's tracked `skills/keystone/ki-authoring/assets/outside-fields.json` rather than tools-ki's own copy.

## Context

Step 8 landed on ki-agent-backpack main at `95cc51ddf`..`b610331ea` on 2 December 2026. `ki-repo` warns on a leftover `[skills.ki-trades]` table under STRUCT-2, since no repository keeps a trades area (TRADES-PARK b); tools-ki's declaration reader does not know the skill is retired, so it fails to resolve it. OUTSIDE-FIELDS a set one tracked list of the fields an outside tool defines, read by the checks and the migration script alike; `ki-authoring` keeps it as a language-neutral data file at `bd123a1da`, holding Obsidian's fields, the Agent Skills fields with `argument-hint`, and the site generator's `title` and `date`. KI-TOOL-KI-CLI-198 kept a partial copy in `src/core/work/fields.ts`. Loreward's handoff of 2 December 2026 asked for both.

## Boundary

- **In:** `ki-trades` in `RETIRED_SKILLS`, with a test and the manual; the outside-field list taken from the backpack's data file by tools-ki's existing mechanism for backpack-sourced material, with its drift check.
- **Out:** the `ki-repo` STRUCT-2 warning itself, which is the backpack's; a roadmap record's own `title`, which the roadmap reader reads as is, an outside field, since KI-TOOL-KI-CLI-198's follow-up `46aa661c`; the migration script, step 16.

## Dependencies / blocks

None. Follows KI-TOOL-KI-CLI-198.

## Review

### Delivered

A leftover `[skills.ki-trades]` table is skipped as a retired skill, and the outside-field list comes from `ki-authoring`'s tracked data file. Baseline `6185faa4da77d0a4eefda69068374a7fdf60544f`; delivered at `1750f277` and `5d496c4c`. Excluded: the STRUCT-2 warning, which is the backpack's.

### Change Summary

- `src/core/configuration/declaration.ts`: `ki-trades` joins `RETIRED_SKILLS`; `declaration.test.ts` and `src/tests/cli/repo/kind-shape.test.ts` cover it, and `man/ki.1` names it.
- `src/core/work/outside-fields.json`: `skills/keystone/ki-authoring/assets/outside-fields.json` at `bd123a1da`, copied byte for byte and excluded from Biome; `src/core/work/fields.ts` reads it, and `fields.test.ts` pins its digest. This is the vendored copy with a drift check that tools-ki already uses for the backpack's source-mirror helper. Reading the resolved backpack was not chosen: `ki work status` and the roadmap reader resolve no backpack, and the compiled binary carries the list with it.
- `src/tests/cli/work/status.test.ts`: `title`, `description` and `argument-hint` pass without a warning.
- `man/ki.1`, `man/ki.commands.json`, `CHANGELOG.md`.

### Verification

- `bun run test:coverage`: 84 files, 1,348 tests passed; 100% statements, branches, functions and lines.
- `tsc --noEmit`, `biome check src`, `rumdl check .`, `knip`, `depcruise` over `src`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory check: clean.
- The pre-commit and commit-msg hooks ran on every commit.
- The `ki-trades` test failed with the change taken out.

### Outstanding concerns

- Settled since this packet was written: KI-TOOL-KI-CLI-198's follow-up `46aa661c` made the roadmap reader require a record's `title` and read it without a warning, as an outside field, as the backpack's roadmap checker does; `ki-title` is no longer read. The reader and the checker now agree.
- The pinned digest catches a change to tools-ki's copy, not a later change to the backpack's file; the copy is refreshed by hand.

### Post-change review

Both goals hold, and the scope held. Regression risk is low: `ki work status` now warns on fewer fields, and the roadmap reader is unchanged.

### Mini recap

Delivered both step 8 readers with tests; all gates pass. Proposed learning: one drift-check pattern now covers two vendored backpack files, which `ki-self`'s product-engineering standard could name.

## Done

Accepted 3 December 2026 by Kris (TOOLS-ACCEPT-CLI a, REGROUP-BATCH, through Loreward) on the review packet above.

## Discussion

Taken as a new record rather than as follow-ups under KI-TOOL-KI-CLI-198, which is awaiting review.
