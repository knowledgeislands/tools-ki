---
ki-id: KI-TOOL-KI-CLI-220
ki-area: CLI
title: Resolve both file names
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-horizon: now
ki-size: m
ki-assignee: work/ki.tools
ki-status: awaiting-review
ki-blocks: [KI-TOOL-KI-CLI-225]
ki-blocked-by: []
ki-baseline-ref: 82d72d23b26fd8a518e103e3e11b11a2b0607830
ki-created-at: 2026-12-07T15:10:00Z
ki-updated-at: 2026-12-22T15:30:00Z
---

# KI-TOOL-KI-CLI-220: Resolve both file names

## Goal

Wherever `ki` finds a file by a name it holds, it tries the lowercase kebab-case name first and the old name second, warning once on the old, and fails naming both when both exist.

## Context

Kris, 7 December 2026: file names should move gradually to lowercase kebab-case, not all at once. The rule is [repository standard 4.1.4, File names](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names); the plan is ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3. Phase 2 of that plan is the tooling that reads both forms while names move, which is this record's part of it. A format standard found for a `ki-document-type` word, a note found by its link, a roster or package file: each is found by a name `ki` holds, and each must find the kebab-case file or the old one while names move. [KI-TOOL-KI-CLI-215](KI-TOOL-KI-CLI-215-kb-lowercase-zone-keys.md) does this for the Knowledge Base zone keys and folders: a new key preferred, an old key alone warned on, both forms an error. This record applies the same shape to every file lookup in `ki`.

## Boundary

- **In:** a shared lookup that takes the kebab-case name, then the old name, with one warning naming the file and its replacement; an error naming both paths when both exist; every existing by-name lookup moved onto it; tests, at 100% coverage.
- **Out:** renaming any file; exempt names, which the standard fixes ([4.3](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names)) and which have no second form to try; dropping the old-name fallback, which a later release does once every territory is clean.

## Pull

### Approach

One shared lookup, `resolveByName` and `resolveRelative` in `src/core/filesystem/names.ts`, takes the name held, lists the directory, and tries the lowercase kebab-case form first and the held form second; the old form alone warns once, both forms fail naming both paths, and every folder on the way is compared byte for byte. `ki work base` finds a store input through it, its warning going to standard error as `ki: warning:`, and a both-forms input reads as unknown with the reason rather than stopping the check. Lookups the sweep found that need no second form: roster and role pages (`_index.md` in lowercase folders, exempt), record files (identifiers keep capitals), package and meeting folders (already lowercase), and the wikilink resolver in `src/core/markdown/vault.ts`, which follows Obsidian and is KI-TOOL-KI-CLI-221's.

### Acceptance

- A file held by its old name is found, with one warning naming it and its kebab-case form.
- A file present under both names fails, naming both.
- The kebab-case name wins where only it exists; absent files stay absent.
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

Delivered at `5b31d9a1`, with the reader fix `3c1ac899`, on baseline `82d72d23`, released in v0.21.0, within the boundary; nothing excluded. The delivery is recorded in `CHANGELOG.md`'s Pre-1.0 baseline (File names read in both forms).

### Change Summary

- `src/core/filesystem/names.ts`: the both-names resolver, with one warning for an old name and a failure for both.
- `src/core/work/base.ts` and `src/commands/work/index.ts`: `ki work base` reads the file the resolver found.
- Tests and `CHANGELOG.md`.

### Verification

`bun run test` (Vitest) on `main` at `ad3f97b3`, 22 December 2026: 110 files, 1,871 tests passed; `ki repo audit` passes.

### Outstanding concerns

None for this record; the migration's wider gaps are KI-TOOL-KI-CLI-226's.

### Post-change review

The goal holds: a store file is found by its kebab-case name first and its old name second, and both present fails. Regression risk is low. Ready for acceptance.

### Mini recap

Store files resolve by both names, released in v0.21.0, with the gate clean. Proposed learning: resolve a rename window through one resolver every reader shares.

## Discussion

None.
