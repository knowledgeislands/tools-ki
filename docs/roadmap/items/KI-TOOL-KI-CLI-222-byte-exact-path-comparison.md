---
ki-id: KI-TOOL-KI-CLI-222
ki-area: CLI
title: Byte-exact path comparison
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-horizon: now
ki-size: s
ki-assignee: work/ki.tools
ki-status: in-progress
ki-blocks: [KI-TOOL-KI-CLI-225]
ki-blocked-by: []
ki-baseline-ref: 82d72d23b26fd8a518e103e3e11b11a2b0607830
ki-created-at: 2026-12-07T15:10:00Z
ki-updated-at: 2026-12-08T02:59:00Z
---

# KI-TOOL-KI-CLI-222: Byte-exact path comparison

## Goal

Any check that matches a path compares it byte for byte, so a result on macOS and on Linux CI agree.

## Context

Kris, 7 December 2026: file names should move gradually to lowercase kebab-case, not all at once. The rule is [repository standard 4.1.4, File names](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names); the plan is ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3. Phase 2 of that plan is the tooling that reads both forms while names move, which is this record's part of it. macOS's file system is case-insensitive, so a link to `Working-Note.md` resolves there to `working-note.md` and passes, then breaks on Linux CI. The checks that match a path are link targets, `ki-outputs` entries and `git ls-files` output; each compares case exactly, as Git does, and never through the file system's own matching. [KI-TOOL-KI-CLI-215](KI-TOOL-KI-CLI-215-kb-lowercase-zone-keys.md) already reads its folder names from the directory listing so that the two file systems agree with Git; this record applies that rule to every path comparison.

## Boundary

- **In:** every path comparison in the link check, `ki-inputs` and `ki-outputs` checks and Git file-list matching; a test that fails on a case-only mismatch whatever the host's file system; the check runs the same on both hosts in CI.
- **Out:** changing how Git or the host file system stores names.

## Pull

### Approach

Path matches compare case exactly. `git ls-files --error-unmatch` matches a pathspec case-insensitively where Git's `core.ignorecase` is set, as on macOS, so the tracked-file checks in `src/core/estate/host.ts` (a symlink's tracked state) and `src/core/estate/hooks.ts` (the pre-commit hook and the `.husky` folder) now list with `ls-files -z` and compare the listing byte for byte through `listsPath` in `src/core/filesystem/names.ts`. Store inputs are found through `resolveRelative`, which lists each folder rather than asking the file system (KI-TOOL-KI-CLI-220). Left as they stand: `src/core/work/prune-commit.ts`, which already compares a `git ls-files -z` listing exactly in a `Set`, and the wikilink resolver in `src/core/markdown/vault.ts`, which is case-insensitive on purpose as Obsidian is, reports the on-disk spelling, and is KI-TOOL-KI-CLI-221's.

### Acceptance

- A path differing from a tracked or stored one only in case is not matched, on macOS and on Linux alike.
- Tests use names that differ only in case and pass on either file system.
- Coverage stays at 100% and full gate clean.

### Dependencies

None; adopted from triage under ki.apex change 70 (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3, which Loreward unblocked under FREE-REIN a on 8 December 2026.

### Open questions

None; RECORD-IDS a (record identifiers keep their capitals and stay exempt) is decided in change 70, 7.1.

### Repositories

tools-ki only.

### Package

ki.tools.

## Discussion

None.
