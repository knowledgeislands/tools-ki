---
ki-id: KI-TOOL-KI-CLI-225
ki-area: CLI
title: Release carrying FOLDER-2
ki-project: tools-burndown
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: obsolete
ki-blocks: []
ki-blocked-by: [KI-TOOL-KI-CLI-220, KI-TOOL-KI-CLI-221, KI-TOOL-KI-CLI-222, KI-TOOL-KI-CLI-223, KI-TOOL-KI-CLI-224]
ki-baseline-ref: null
ki-created-at: 2026-12-07T15:10:00Z
ki-updated-at: 2026-12-19T12:00:00Z
---

# KI-TOOL-KI-CLI-225: Release carrying FOLDER-2

## Goal

A released `ki` carries ki-repo's `FOLDER-2` warning, so the warning reaches every repository's audit.

## Context

Kris, 7 December 2026: file names should move gradually to lowercase kebab-case, not all at once. The rule is [repository standard 4.1.4, File names](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names); the plan is ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3. Phase 2 of that plan is the tooling that reads both forms while names move, which is this record's part of it. `FOLDER-2` warns on a tracked file whose name is not lowercase kebab-case, never fails, and has no conform (backpack `6c06af760`). The change expects about 15,153 warnings across 22 repositories once a `ki` carrying it is released, and wants the tooling of [KI-TOOL-KI-CLI-220](KI-TOOL-KI-CLI-220-resolve-files-by-both-names.md) to [KI-TOOL-KI-CLI-224](KI-TOOL-KI-CLI-224-file-name-migration-command.md) released before any territory starts migrating.

## Boundary

- **In:** a `ki` release, by the repository's release procedure, that reads the backpack revision carrying `FOLDER-2` and the reader changes above; the changelog entry.
- **Out:** promoting `FOLDER-2` to a failure and dropping the old-name fallback, which a later change and release do once every territory is clean.

## Cancelled

Closed on 19 December 2026 by Ferris as already delivered: ki 0.29.14 (released 19 December 2026) pins the backpack at d440a418a, which contains the commit that added FOLDER-2 (6c06af760), and the reader changes the record names landed in KI-TOOL-KI-CLI-220, 221, 223 and 224 (CHANGELOG, Repository file names and links). It was never worked through a pulled record or a review packet, so nothing here is an acceptance by Kris; he can reopen it. Outstanding: none; promoting FOLDER-2 to a failure stays out of scope as the record said.

## Discussion

None.
