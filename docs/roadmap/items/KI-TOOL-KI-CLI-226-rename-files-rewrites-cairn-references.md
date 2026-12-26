---
ki-id: KI-TOOL-KI-CLI-226
ki-area: CLI
title: Rename-files rewrites Cairn references
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-size: m
ki-assignee: work/ki.tools
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 00d8c27c6cbcceb2ef72f3f79fc7c318695322f4
ki-created-at: 2026-12-08T04:08:00Z
ki-updated-at: 2026-12-26T20:30:00Z
---

# KI-TOOL-KI-CLI-226: Rename-files rewrites Cairn references

## Goal

`ki repo rename-files` rewrites, in the same run, the Cairn store's references to each renamed file and the `STORE.md` and roster paths that name it, and lists every reference to a renamed file it finds in a file other than Markdown.

## Context

ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3a. Step 3 was delivered in tools-ki 0.21.0 ([KI-TOOL-KI-CLI-220](KI-TOOL-KI-CLI-220-resolve-files-by-both-names.md) to [KI-TOOL-KI-CLI-225 (pruned)](https://github.com/knowledgeislands/tools-ki/blob/8e21fd8a7f018dd70cf691049f29d561f6cc6cdf/docs/roadmap/items/KI-TOOL-KI-CLI-225-release-carrying-folder-2.md)), with its gaps recorded as known limits: the migration command lists Cairn-store references outside the repository but does not rewrite them, does not handle `STORE.md` or roster paths, and searches only `.md` files for links. Loreward, 8 December 2026: step 5, each territory's migration, waits on this record's release as well as on the territory order, so no territory migrates until it is out. Folders stay out of scope, because standard 4.1.4 covers file names only, and a wiki-link rewrite keeps its display text.

## Boundary

- **In:** the Cairn-store references (relative links, `ki-inputs` and `ki-outputs` paths, `main` blob links and package files naming the repository's files) rewritten with the rename; `STORE.md` and roster paths; a listing of references found in non-Markdown tracked files; the dry run showing all of it; the store's changes committed in the store by literal paths, as its own commit beside the repository's; tests; a release.
- **Out:** renaming folders; rewriting non-Markdown files; running it on any repository, which each territory lead does.

## Review

### Delivered

Delivered at `e1bbbf1f` on baseline `00d8c27c`, released in v0.22.0, within the boundary: `ki repo rename-files` reads the Cairn store, its dry run lists the store's references to each renamed file, the `STORE.md` and roster paths, and names found in tracked non-Markdown files, which are never rewritten; with `--apply` it checks the store first, rewrites its references and commits them in the store by literal paths beside the repository commit, pushing neither. Later fixes through `364e9f9a` (16 to 22 December 2026) hardened the same command; folders, at first out of scope, were added by `ac9ca4fa` on a later order.

- `src/core/repository/rename-store.ts`, `src/core/repository/rename-scan.ts`, `src/core/repository/rename-files.ts` and `src/commands/repo/rename-files.ts`.
- `src/tests/cli/repo/rename-files.test.ts`, `CHANGELOG.md` and the manual page.

### Verification

The record was never moved to review; this packet was written at the roadmap tidy of 26 December 2026 from the history on `main` at `2aa6e7ac`: the delivery commit and its tests are on `main`, released from v0.22.0 onwards, and the territories' migrations have run on it since.

### Outstanding concerns

None for this record. Dropping the old-name fallback once every territory has migrated is KI-TOOL-KI-CLI-233.

### Post-change review

Reviewed at the tidy by an agent that did not deliver it: the goal holds in the released command, the boundary was kept bar the later, separately ordered folder renames, and the command has been run across the territories since without a reopened fault. Ready for acceptance.

## Done

Accepted on the review packet above.

## Discussion

None.
