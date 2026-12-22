---
ki-id: KI-TOOL-KI-CLI-221
ki-area: CLI
title: Resolve links across renames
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
ki-baseline-ref: 3c1ac899914aafad58ff86fda982f9bd446d1126
ki-created-at: 2026-12-07T15:10:00Z
ki-updated-at: 2026-12-22T15:30:00Z
---

# KI-TOOL-KI-CLI-221: Resolve links across renames

## Goal

The link check and every command that follows a link treat the old title, the old path and the kebab-case name as one target while exactly one such file exists, and an old link whose kebab-case form exists is a warning with its fix, not a break.

## Context

Kris, 7 December 2026: file names should move gradually to lowercase kebab-case, not all at once. The rule is [repository standard 4.1.4, File names](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names); the plan is ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3. Phase 2 of that plan is the tooling that reads both forms while names move, which is this record's part of it. For a note once titled `Working note`, `[[Working note]]`, `working-note.md` and the old path name the same file while exactly one of them exists on disk. A link to a path that no longer exists but whose kebab-case form does is a warning carrying the corrected link, never a broken link. Relative links, `[[wiki-links]]`, `ki-inputs` and `ki-outputs` paths and `main` blob links are the forms a rename breaks; commit-pinned links stay valid.

## Boundary

- **In:** one target resolution shared by the link check and the commands that follow links; the warning with its fix; both-forms-present reported as ambiguous, as in [KI-TOOL-KI-CLI-220](KI-TOOL-KI-CLI-220-resolve-files-by-both-names.md); tests.
- **Out:** rewriting any link, which the migration command does ([KI-TOOL-KI-CLI-224](KI-TOOL-KI-CLI-224-file-name-migration-command.md)); links into another repository that `ki` cannot read.

## Review

### Delivered

Delivered at `33fac321` on baseline `3c1ac899`, released in v0.21.0, within the boundary; nothing excluded. The delivery is recorded in `CHANGELOG.md`'s Pre-1.0 baseline (Links resolved across renames).

### Change Summary

- `src/core/markdown/links.ts`, `src/core/markdown/vault.ts` and `src/core/filesystem/names.ts`: relative links, wiki-links, `ki-inputs` and `ki-outputs` paths and `main` blob links resolve through the one resolver.
- Tests and `CHANGELOG.md`.

### Verification

`bun run test` (Vitest) on `main` at `ad3f97b3`, 22 December 2026: 110 files, 1,871 tests passed; `ki repo audit` passes.

### Outstanding concerns

None for this record; the migration's wider gaps are KI-TOOL-KI-CLI-226's.

### Post-change review

The goal holds: a link to a file under either name resolves during the window. Regression risk is low. Ready for acceptance.

### Mini recap

Links resolve across renames, released in v0.21.0, with the gate clean. Proposed learning: as for KI-TOOL-KI-CLI-220, one resolver for every link reader.

## Discussion

None.
