---
ki-id: KI-TOOL-KI-CLI-223
ki-area: CLI
title: Write kebab-case file names
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-horizon: now
ki-size: s
ki-assignee: work/ki.tools
ki-status: awaiting-review
ki-blocks: [KI-TOOL-KI-CLI-225]
ki-blocked-by: []
ki-baseline-ref: 82d72d23b26fd8a518e103e3e11b11a2b0607830
ki-created-at: 2026-12-07T15:10:00Z
ki-updated-at: 2026-12-22T15:30:00Z
---

# KI-TOOL-KI-CLI-223: Write kebab-case file names

## Goal

Every `ki` command that creates a file from a title writes a lowercase kebab-case name.

## Context

Kris, 7 December 2026: file names should move gradually to lowercase kebab-case, not all at once. The rule is [repository standard 4.1.4, File names](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names); the plan is ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3. Phase 2 of that plan is the tooling that reads both forms while names move, which is this record's part of it. A note, a Harbour delivery and a change document are named from a title, and new files follow the rule from now on. The rule is lowercase letters and digits joined by single hyphens, then any extensions; a leading underscore and an ISO 8601 basic timestamp keep their form, and each type of document keeps the pattern its format sets, as `[<name>.]<type>.md` or `<type>[-<name>].md`.

## Boundary

- **In:** the slug used by each command that makes a file from a title, one shared function; tests for spaces, capitals, underscores, punctuation and repeated hyphens; the manual and README where they show a created name.
- **Out:** renaming existing files; record names, which the standard leaves to question 1 of the change (record identifiers keep their capitals pending Kris's answer).

## Pull

### Approach

One shared naming function in `src/core/filesystem/names.ts`: `slugTitle` slugs a title to lowercase letters and digits joined by single hyphens, dropping accents, and `fileNameFor(title, extension)` adds the extension and refuses a title with nothing to name it by; `kebabName` gives an existing name's kebab-case form and leaves exempt names (fixed names, dot and underscore leads, ISO 8601 basic timestamps, and record identifiers, RECORD-IDS a) as they are. The sweep of `src/` found no `ki` command that creates a file named from a title today: the writers are configuration, state, projection and batch files with fixed names, so no command needed rewiring and the manual and README show no created name. The function is what a command that does create such a file, a note, a Harbour delivery or a change document, calls.

### Acceptance

- Titles with spaces, capitals, underscores, punctuation, accents and repeated hyphens slug to lowercase kebab-case.
- A record identifier, a fixed name and an underscore or dot lead keep their form.
- A title with no letter or digit is refused.
- Coverage stays at 100% and full gate clean.

### Dependencies

None; adopted from triage under ki.apex change 70 (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3.

### Open questions

None; record identifiers keep their capitals and stay exempt (change 70, 7.1).

### Repositories

tools-ki only.

### Package

ki.tools.

## Review

### Delivered

Delivered at `51e8ef1f` on baseline `ca7c054e`, released in v0.21.0, within the boundary; nothing excluded. The delivery is recorded in `CHANGELOG.md`'s Pre-1.0 baseline (Kebab-case names written).

### Change Summary

- `src/core/filesystem/names.ts`: `fileNameFor` and `slugTitle` name a file from a title in lowercase kebab-case, refuse a title with no letter or digit, and keep record identifiers, fixed names and underscore or dot leads.
- `README.md` and `CHANGELOG.md`.

### Verification

`bun run test` (Vitest) on `main` at `ad3f97b3`, 22 December 2026: 110 files, 1,871 tests passed; `ki repo audit` passes.

### Outstanding concerns

No command names a file from a title yet, so nothing is rewired; a command that does takes `fileNameFor`.

### Post-change review

The goal holds: one function names files in kebab-case under the acceptance's cases. Regression risk is nil while no command calls it. Ready for acceptance.

### Mini recap

Kebab-case file naming, released in v0.21.0, with the gate clean. Proposed learning: land the naming rule before the commands that need it.

## Discussion

None.
