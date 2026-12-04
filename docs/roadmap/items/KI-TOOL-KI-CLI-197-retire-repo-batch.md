---
ki-id: KI-TOOL-KI-CLI-197
ki-area: CLI
title: Retire repo batch
ki-kind: deliver
ki-purpose: upkeep
ki-project: tools-veneer
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-horizon: now
ki-status: awaiting-review
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: aa6ff5a15c3226616c73f70b3bb55ca655b1677d
ki-created-at: 2026-11-29T02:08:00Z
ki-updated-at: 2026-12-04T21:20:00Z
---

# KI-TOOL-KI-CLI-197: Retire repo batch

## Goal

`ki repo batch` and its `+/_BATCHES/` record contract are gone from tools-ki, because bots and work packages replaced batches and a Capital's managed working-area folders are now only `+/_harbour/` and `-/_digests/`.

## Context

Kris decided CAPITAL-INOUT at about 21:00 UTC on 4 December 2026: a Capital's managed working-area folders are only `+/_harbour/` (ideas) and `-/_digests/` (session digests), lowercase, and every other underscore folder is retired, `_batches` among them, with `ki repo batch` retiring under this record. Source: cairn.summit's Capital layout (12), step 15 and step 17, in the Cairn store at `work/cairn/cairn.summit/12-capital-layout.change.md`.

Scree's audit of every working-folder writer, `/Users/krisbrown/.orca/bots/scree/capital-working-folders-audit-2026-12-04.md`, found the command still mounted: `src/core/batch/operations.ts` wrote and validated `+/_BATCHES/` records and `src/commands/repo/index.ts` mounted `createRepoBatchCommand`. The `ki-batch` skill that used the command was retired earlier under BATCH-RETIRE a, and ki.guilds passed BATCH-RETIRE to ki.tools on 3 December 2026 as dropping `src/core/batch/`.

CAPITAL-INOUT supersedes the earlier plan to wait for KI-TOOL-KI-CLI-177's step 11 and a check on terra: the retirement is decided and needs neither.

## Boundary

- **In:** removing `ki repo batch` and its mount, `src/commands/batch/`, `src/core/batch/`, any code only it used, its tests, completion grammar, manual and command inventory, README section and user guide; retiring the BATCH specification requirements; the batch roadmap component; saying in the changelog what replaces it.
- **Out:** `ki-repo-kb`'s batch metadata delegation and the `ki-repo`/`ki-coordination` mentions, which Gilder updates in the backpack (step 16); any `+/_BATCHES/` folder left in a Capital, which the migration script removes (step 21); the retired bootstrap skill list's `ki-batch`, a one-release compatibility name for old backpacks; a release, which is Kris's call.

## Pull

### Approach

Delete the command and its core module, then follow every reference to `batch` and `_BATCHES` and decide each: code and tests only the command used go; the Markdown conversion's own "batch" of files, the progress tracker's batched evidence and the `ki-batch` skill name in bootstrap compatibility and audit fixtures stay, as they are not the command. The BATCH specification area keeps its ids as deprecated requirements, as the corpus convention sets.

### Acceptance

- `ki repo batch` is no longer a command: absent from `ki repo --help`, both completion scripts, the manual and `man/ki.commands.json`.
- No source names `+/_BATCHES`; `src/core/batch/`, `src/commands/batch/` and the batch-only `src/core/work/history.ts` are gone.
- BATCH-001 to BATCH-003 are deprecated, the batch records guide is removed and the changelog names the replacement.
- `bun run test:coverage` passes at 100% and the repository's checks are clean.

### Dependencies

- None.

### Open questions

None.

### Repositories

tools-ki only.

### Package

cairn.summit's Capital layout (12), step 17; keeper Ferris.

## Review

### Delivered

Delivered at `8891ff55` on baseline `aa6ff5a1`, in two commits: `62754478` removes the command, `8891ff55` retires its specification and guide. Nothing excluded from the boundary.

### Change Summary

- Removed `src/commands/batch/index.ts`, `src/core/batch/` (`codec.ts`, `index.ts`, `operations.ts`), `src/core/work/history.ts`, which only batch close read, and `src/tests/cli/batch.test.ts`.
- `src/commands/repo/index.ts`: the `createRepoBatchCommand` mount is gone. `src/commands/manage/completion/grammar.ts`: the repeatable `--item` for `repo batch prepare` is gone.
- Tests: the completion and inventory tests drop the batch paths and assert `'repo batch` appears in neither completion script; the roadmap test that reached the historical reader through batch close is removed.
- `man/ki.1` loses both Batch records sections; `man/ki.commands.json` is regenerated; the README's batch section, the changelog's batch command list and `.ki.toml`'s `batch` component are removed, and a changelog entry names bots and work packages as the replacement.
- `docs/specs/batches.md` keeps BATCH-001 to BATCH-003 as deprecated; `docs/specs/repository-operations.md` REPO-OPS-026 no longer names `ki batch`; `docs/guides/user/batch-records.md` and its index line are removed.

### Verification

- `vitest run --coverage`: 91 files, 1,448 tests passed; 100% statements, branches, functions and lines.
- `tsc --noEmit`, `biome check`, `knip`, `syncpack format --check`, `mandoc -T lint man/ki.1` and `bun scripts/generate-command-inventory.ts`: clean.
- `ki repo audit --repo .` from the change's source: FAIL=0, with warnings standing on `main` before it (DOC-2, HOOK-4, EXEC-6 on other records).
- `git grep _BATCHES` finds only this record and the retired specification's history note.

### Outstanding concerns

- Removing a command is a breaking change, so the next release is 0.20.0 rather than 0.19.1; that release is Kris's call.

### Post-change review

The goal holds against CAPITAL-INOUT: `ki` neither reads nor writes `+/_BATCHES/`, and nothing else in tools-ki served the command. Scope held: no backpack file, Capital or store was touched. Regression risk is low: nothing outside the removed modules imported them, and coverage stayed at 100% with every remaining test passing.

### Mini recap

`ki repo batch` and its `+/_BATCHES/` contract are gone from tools-ki. Proposed learning: a retired skill's command is easiest to retire with the folder decision that ends its contract, not on a later layout step.

## Discussion

ki.summit's Tools veneer layout (29), gap 4, first found the command outliving its skill ([ki.summit's 29 at store b82b54c1](https://github.com/krisb/ki-cairn-store/blob/b82b54c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#72-gaps)). At capture on 29 November 2026, fifteen checkouts on sol held a `+/_BATCHES/` folder, fourteen only a scaffold `README.md` and one a single batch record; by 4 December Scree's audit found none.
