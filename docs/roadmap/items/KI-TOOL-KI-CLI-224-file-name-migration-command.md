---
ki-id: KI-TOOL-KI-CLI-224
ki-area: CLI
title: File name migration command
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-horizon: now
ki-size: l
ki-assignee: work/ki.tools
ki-status: awaiting-review
ki-blocks: [KI-TOOL-KI-CLI-225]
ki-blocked-by: []
ki-baseline-ref: 57dac76f15b77a3a25789a7fd1c1da93cd9363ce
ki-created-at: 2026-12-07T15:10:00Z
ki-updated-at: 2026-12-22T15:30:00Z
---

# KI-TOOL-KI-CLI-224: File name migration command

## Goal

An explicit `ki` command, run by a lead on one repository, plans each rename of a non-exempt file name with a dry run first, rewrites the links in the same commit, and renames a case-only change through a temporary name.

## Context

Kris, 7 December 2026: file names should move gradually to lowercase kebab-case, not all at once. The rule is [repository standard 4.1.4, File names](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names); the plan is ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3. Phase 2 of that plan is the tooling that reads both forms while names move, which is this record's part of it. Migration is by territory over time, never automatic and never all at once; each lead migrates its own repositories after Kris sets the order (question 2 of the change). The command plans each rename of a name that is not lowercase kebab-case and not exempt, rewrites the links to it in the repository and in its Cairn references (relative links, `[[wiki-links]]`, `ki-inputs` and `ki-outputs` paths, `STORE.md` and roster paths and `main` blob links), and lands the rename with its link rewrite in one commit. On macOS a case-only rename is a no-op, so it goes through a temporary name with `git mv`, and Linux CI checks the case. Nothing under an OneDrive `sources-*` folder is renamed.

## Boundary

- **In:** a dry run that is the default and lists every rename and every link it will rewrite; the single commit by literal paths; case-only renames through a temporary name; exemptions read from the standard; refusal where the target name exists; tests, including a case-only rename on a case-insensitive file system.
- **Out:** running it on any repository, which each territory lead does; conform and audit, which stay read-only (`FOLDER-2` has no conform); the territory order; closing the tolerance window.

## Review

### Delivered

Delivered at `832aa19f` on baseline `57dac76f`, released in v0.21.0, within the boundary; nothing excluded. The delivery is recorded in `CHANGELOG.md`'s Pre-1.0 baseline (File name migration).

### Change Summary

- `src/commands/repo/rename-files.ts`, `src/core/repository/rename-files.ts` and `src/core/repository/index.ts`: `ki repo rename-files [--apply]` plans and applies one repository's renames with its link rewrites.
- `man/ki.1`, `man/ki.commands.json`, tests and `CHANGELOG.md`.

### Verification

`bun run test` (Vitest) on `main` at `ad3f97b3`, 22 December 2026: 110 files, 1,871 tests passed; `ki repo audit` passes.

### Outstanding concerns

The Cairn-store references, `STORE.md` and roster paths, and non-Markdown references are KI-TOOL-KI-CLI-226's.

### Post-change review

The goal holds: a repository's tracked files are renamed to kebab-case with their links in one run. Regression risk is low; the command changes nothing without `--apply`. Ready for acceptance.

### Mini recap

The file name migration command, released in v0.21.0, with the gate clean. Proposed learning: ship the dry run as the default and the write behind a flag.

## Discussion

None.
