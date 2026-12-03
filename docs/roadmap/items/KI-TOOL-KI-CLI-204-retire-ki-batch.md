---
ki-id: KI-TOOL-KI-CLI-204
ki-area: CLI
title: Retire ki batch
ki-priority: low
ki-size: s
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-03T03:25:00Z
ki-updated-at: 2026-12-03T03:25:00Z
---

# KI-TOOL-KI-CLI-204: Retire ki batch

## Goal

`ki` no longer carries the retired batch authority records. The `ki repo batch` command and `src/core/batch/` are gone, and the manual, the command inventory and the changelog say so.

## Context

The backpack retired the `ki-batch` skill and its `+/_BATCHES/` records. Batch authority is now the change document's, under `ki-coordination`'s Landing, then review. At tools-ki `a5fc43de`, however, `ki` still serves `ki repo batch`, through `src/commands/batch/index.ts`, `src/commands/repo/index.ts`, and `src/core/batch/` (`codec.ts`, `index.ts` and `operations.ts`, 801 lines).

ki.guilds closed its Skills-refresh proposals (20) on 3 December 2026 and passed this to ki.tools as BATCH-RETIRE, through Loreward. Each territory's summit removes its own leftover `+/_BATCHES/` folders.

## Boundary

- **In:**
  - the command;
  - its core module and tests;
  - the manual, `man/ki.commands.json`, the README and the changelog;
  - a removal noted as breaking.
- **Out:**
  - the territories' `+/_BATCHES/` folders, which their summits remove;
  - a release, which waits on the `ki` tools switch-on and Kris's word.

## Discussion

Captured as triage for Kris to adopt or cancel. It lands under the switch, after stage 2.
