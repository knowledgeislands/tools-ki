---
ki-id: KI-TOOL-KI-CLI-198
ki-area: CLI
title: Repository shapes readers
ki-kind: deliver
ki-purpose: corrective
ki-project: tools-burndown
ki-priority: high
ki-size: l
ki-assignee: work/ki.tools
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 44f9d9b4da19f1feb0ff2189d585841beba6d087
ki-created-at: 2026-12-02T07:52:00Z
ki-updated-at: 2026-12-03T08:06:00Z
---

# KI-TOOL-KI-CLI-198: Repository shapes readers

## Goal

`ki` reads only the forward positions that cairn.summit's Repository shapes (11) sets: roadmap records in `docs/roadmap/items/`, the ledger in `docs/roadmap/`, a Capital's registry in `docs/roadmap/projects/` and `docs/roadmap/themes/`, `_index.md` as every folder's page, and front-matter fields in `ki-` kebab case. Where it helps, it warns on the old position, with no migration, compatibility branch, dual-path read or `Streams/` fallback.

## Context

Repository shapes (11), step 9 and consequence 1, decided by Kris on 2 December 2026 ([11 at the Cairn store](https://github.com/krisb/ki-cairn-store/blob/main/work/cairn/cairn.summit/11-repository-shapes.change.md)). Its 4.6 counts five tools-ki files reading `Streams/Roadmap/`. The decisions carried are FM-PREFIX, FIELD-CASE a, NESTED-KEYS a, OUTSIDE-FIELDS a, FIELD-VOCAB b, INDEX-PAGE, STREAMS-PLACE a, KNOWLEDGE-DIR, GRAPH-DIR a and step 15, no migrations in tools. The one-time migration script, step 16, moves and renames what exists, this repository's own roadmap among it.

## Boundary

- **In:** the planning adapter, the record reader and writers, the record link resolver, the Project registry reader, `ki work status`'s field names, the KB search zones and source-mirror fields, the batch adapter check, their tests, the manual and the README.
- **Out:** the migration script (step 16, Kitteth's); the skills and rubric items (step 8, Loreward's); the Wayfinder (Wayland's); moving this repository's own records, which step 16 does; `ki repo batch`'s own record fields, which KI-TOOL-KI-CLI-197 retires.

## Dependencies / blocks

Lands in step with the migration script, step 16, which waits on it.

## Review

No review packet was written when the first delivery landed: the record went to awaiting review at `6185faa4` with its status alone, and neither the record nor the ki.tools work package carried notes. This section is that packet, added on 2 December 2026 with the two follow-ups.

### Delivered

The readers know only the forward positions and `ki-` kebab fields. Baseline `44f9d9b4da19f1feb0ff2189d585841beba6d087`, the parent of the first delivery commit, set on 3 December 2026 (TOOLS-198-FIX), since none was recorded when the work was pulled; delivered at `b11d429d`, `a46bcee5` and `55dc475e`, with the follow-ups at `46aa661c` (a record's `title`) and `065dafcc` (old field forms warn). Excluded: the migration script, step 16.

### Change Summary

- `src/core/work/`: the record, ledger, link, registry, status and batch readers read only `docs/roadmap/items/`, `docs/roadmap/_index.md`, `docs/roadmap/projects/` and `docs/roadmap/themes/`, and `ki-` kebab fields; retired positions warn. A record's `title` keeps its name, and a record on old field forms is warned on and not read.
- `src/core/kb/source-mirrors.ts`: the `ki-mirrors`, `ki-mirror-type` and `ki-mirror-sha256` fields.
- Tests for each reader; `man/ki.1`, `man/ki.commands.json`, `README.md`, `CHANGELOG.md`.

### Verification

- How it was reviewed: Ferris (ki.tools) built step 8's follow-ups on top of this delivery on 2 December 2026 and compared the record reader with the backpack's `ki-work-roadmap` checker, `scripts/rubric/contexts/record-fields.ts` and `roadmap-evidence.ts` at `53e836849`, and with `ki-authoring`'s `outside-fields.json` at `bd123a1da`. That comparison found two divergences, a record's title read from `ki-title` and old field forms refusing the record; Loreward settled both, and both are fixed.
- Each follow-up ran the full gate: `bun run test:coverage` at 100% in every metric, `tsc --noEmit`, `biome check src`, `rumdl check .`, `knip`, `depcruise` over `src`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory check, with the pre-commit and commit-msg hooks on every commit.
- Not reviewed: the first delivery had no independent read of its own; the comparison above covers the record reader's field handling, not every reader.

### Outstanding concerns

- A historical snapshot, as `ki repo batch` reads, still stops on a record on old field forms, since a batch needs every record; KI-TOOL-KI-CLI-197 retires the batch's own fields.
- `ki repo roadmap migrate` does not see a record on old field forms; the one-time migration, step 16, renames them.

### Post-change review

The goal holds for the record reader, now in step with the backpack's checker on `title` and on old field forms. Regression risk is low: a record on old forms now drops out of a listing with a warning rather than failing it.

### Mini recap

The readers landed without a review packet, and two divergences from the backpack surfaced when the next piece of work built on them. Proposed learning: a reader that mirrors a backpack checker gets a field-handling comparison with that checker before it goes to awaiting review.

## Done

Accepted 3 December 2026 by Kris (TOOLS-ACCEPT-CLI-198 a, REGROUP-BATCH, through Loreward) on the review packet above.

## Discussion

### Follow-up: a record's title (2 December 2026)

Loreward settled that a roadmap record's title stays `title`: it is an outside field under FM-PREFIX, on `ki-authoring`'s `outside-fields.json` at `bd123a1da`, so it keeps its name everywhere, as the backpack's `ki-work-roadmap` reads it, and there is no `ki-title`. The first delivery read the title from `ki-title`.

Plan, delivered on `ferris/record-title`:

- The roadmap reader requires `title` and reads the title from it, with no warning; `ki-title` is not read, has no fallback and no warning of its own, so a project record carrying it is refused as an unsupported field and a Knowledge Base record carrying it is warned on as any unknown field is.
- The ledger, the roadmap writers and the `ki work` views name no title field, and the views take the title the reader gives; no change.
- The fixtures write `title`; the manual, the README and the changelog say that `title` keeps its name.
- Gate: tests at 100% coverage, type-check, lint, the Markdown, manual page and command-inventory checks.

### Follow-up: old field forms (2 December 2026)

Loreward's brief said the readers know only the forward position and warn on the old one, and the backpack's checker warns once on a record on old field forms and does not read it (ITEM-2). The first delivery refused such a record as a fault.

Plan, delivered on `ferris/old-fields-warn`:

- A record carrying an old form of a known field, unprefixed or prefix-then-snake, gets one warning naming each old form and its new name, is not read, and is not a fault; the field is never read as a fallback.
- A genuinely unknown field keeps its handling: refused in a project repository, warned on in a Knowledge Base.
- A historical snapshot still stops on such a record.
- The manual, the README and the changelog follow; the full gate runs.
