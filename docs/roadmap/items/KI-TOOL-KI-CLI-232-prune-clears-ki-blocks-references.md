---
ki-id: KI-TOOL-KI-CLI-232
ki-area: CLI
title: Roadmap prune clears ki-blocks references
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: corrective
ki-priority: low
ki-size: s
ki-status: triage
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-24T08:30:00Z
ki-updated-at: 2026-12-24T08:30:00Z
---

# KI-TOOL-KI-CLI-232: Roadmap prune clears ki-blocks references

## Goal

`ki repo roadmap prune` clears or rewrites every `ki-blocks` field that names a record it prunes, so no record points at a deleted one.

## Context

Prune deletes done or cancelled records but leaves other records' `ki-blocks` fields pointing at the pruned id.

## Boundary

- In: the prune operation's reference handling, with tests, committed with the deletions.
- Out: `ki-blocked-by` semantics beyond what the fix needs.

## Discussion

Captured by Ferris on 2026-12-24; nothing has started.
