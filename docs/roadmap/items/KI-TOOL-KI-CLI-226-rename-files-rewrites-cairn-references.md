---
ki-id: KI-TOOL-KI-CLI-226
ki-area: CLI
title: Rename-files rewrites Cairn references
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-horizon: now
ki-size: m
ki-assignee: work/ki.tools
ki-status: in-progress
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 00d8c27c6cbcceb2ef72f3f79fc7c318695322f4
ki-created-at: 2026-12-08T04:08:00Z
ki-updated-at: 2026-12-08T04:16:00Z
---

# KI-TOOL-KI-CLI-226: Rename-files rewrites Cairn references

## Goal

`ki repo rename-files` rewrites, in the same run, the Cairn store's references to each renamed file and the `STORE.md` and roster paths that name it, and lists every reference to a renamed file it finds in a file other than Markdown.

## Context

ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3a. Step 3 was delivered in tools-ki 0.21.0 ([KI-TOOL-KI-CLI-220](KI-TOOL-KI-CLI-220-resolve-files-by-both-names.md) to [KI-TOOL-KI-CLI-225 (pruned)](https://github.com/knowledgeislands/tools-ki/blob/8e21fd8a7f018dd70cf691049f29d561f6cc6cdf/docs/roadmap/items/KI-TOOL-KI-CLI-225-release-carrying-folder-2.md)), with its gaps recorded as known limits: the migration command lists Cairn-store references outside the repository but does not rewrite them, does not handle `STORE.md` or roster paths, and searches only `.md` files for links. Loreward, 8 December 2026: step 5, each territory's migration, waits on this record's release as well as on the territory order, so no territory migrates until it is out. Folders stay out of scope, because standard 4.1.4 covers file names only, and a wiki-link rewrite keeps its display text.

## Boundary

- **In:** the Cairn-store references (relative links, `ki-inputs` and `ki-outputs` paths, `main` blob links and package files naming the repository's files) rewritten with the rename; `STORE.md` and roster paths; a listing of references found in non-Markdown tracked files; the dry run showing all of it; the store's changes committed in the store by literal paths, as its own commit beside the repository's; tests; a release.
- **Out:** renaming folders; rewriting non-Markdown files; running it on any repository, which each territory lead does.

## Discussion

None.
