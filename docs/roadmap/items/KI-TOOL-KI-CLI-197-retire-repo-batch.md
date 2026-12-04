---
ki-id: KI-TOOL-KI-CLI-197
ki-area: CLI
title: Retire repo batch
ki-project: tools-veneer
ki-priority: low
ki-size: s
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-29T02:08:00Z
ki-updated-at: 2026-12-04T09:06:08Z
---

# KI-TOOL-KI-CLI-197: Retire repo batch

## Goal

`ki repo batch` and its user guide are gone from tools-ki, now that the `ki-batch` skill that used them is retired.

## Context

`ki-batch` was retired under BATCH-RETIRE a, and at ki-agent-backpack's current main no skill names `ki repo batch`. At tools-ki d8ee2f3a the command is `createRepoBatchCommand` in `src/commands/batch/`, mounted under `ki repo`, with `src/core/batch/`, its tests and `docs/guides/user/batch-records.md`.

ki.summit's Tools veneer layout (29), gap 4, found it outlived its skill and set its retirement at Tools veneer's step 11, now KI-TOOL-KI-CLI-177's, after a check on terra ([ki.summit's 29 at store b82b54c1](https://github.com/krisb/ki-cairn-store/blob/b82b54c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#72-gaps)). That gap says no checkout on sol holds a `+/_BATCHES/` folder; at capture on 29 November 2026, fifteen checkouts on sol do. Fourteen hold only a scaffold `README.md`, and one, in another territory, holds a single batch record.

## Boundary

- **In:** removing `ki repo batch`, `src/core/batch/`, their tests, completion grammar and the user guide; saying in the release notes what replaces it, if anything.
- **Out:** `ki-repo-kb`'s batch delegation and the migration file, which the backpack removes; the `+/_BATCHES/` folders and the one batch record, which their repositories' owners decide on.

## Dependencies / blocks

At KI-TOOL-KI-CLI-177's step 11, after the same check on terra and a word with the owner of the one batch record.

## Discussion

Planning settles where the scaffold `+/_BATCHES/README.md` files come from, since nothing in tools-ki's `src/` outside `src/core/batch/` names the folder at d8ee2f3a, and so who removes them. Captured as triage for Kris to adopt or cancel.

ki.guilds closed its Skills-refresh proposals (20) on 3 December 2026 and passed BATCH-RETIRE to ki.tools, through Loreward, as dropping `src/core/batch/`. This record carries it. Each territory's summit removes its own leftover `+/_BATCHES/` folders.
