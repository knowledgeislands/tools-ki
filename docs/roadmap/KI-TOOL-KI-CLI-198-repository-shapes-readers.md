---
id: KI-TOOL-KI-CLI-198
area: CLI
title: Repository shapes readers
kind: deliver
purpose: corrective
priority: high
size: l
assignee: work/ki.tools
status: awaiting-review
horizon: now
blocks: []
blocked_by: []
baseline_ref: null
created_at: 2026-12-02T07:52:00Z
updated_at: 2026-12-02T09:20:06Z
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

## Discussion

### Follow-up: a record's title (2 December 2026)

Loreward settled that a roadmap record's title stays `title`: it is an outside field under FM-PREFIX, on `ki-authoring`'s `outside-fields.json` at `bd123a1da`, so it keeps its name everywhere, as the backpack's `ki-work-roadmap` reads it, and there is no `ki-title`. The first delivery read the title from `ki-title`.

Plan, delivered on `ferris/record-title`:

- The roadmap reader requires `title` and reads the title from it, with no warning; `ki-title` is not read, has no fallback and no warning of its own, so a project record carrying it is refused as an unsupported field and a Knowledge Base record carrying it is warned on as any unknown field is.
- The ledger, the roadmap writers and the `ki work` views name no title field, and the views take the title the reader gives; no change.
- The fixtures write `title`; the manual, the README and the changelog say that `title` keeps its name.
- Gate: tests at 100% coverage, type-check, lint, the Markdown, manual page and command-inventory checks.
