---
ki-id: KI-TOOL-KI-CLI-228
ki-area: CLI
title: Test local-only skips
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: corrective
ki-priority: low
ki-size: s
ki-status: cancelled
ki-resolution: rejected
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-19T12:00:00Z
ki-updated-at: 2026-12-27T13:03:54Z
---

# KI-TOOL-KI-CLI-228: Test local-only skips

## Goal

Each consumer of the registry that skips local-only entries has its own test showing it skips them.

## Context

Kitteth's reviewer found that KI-TOOL-KI-CLI-219's consumers that skip local-only entries are covered only through the single filter they share, not directly.

## Boundary

- In: a direct test for each consumer that skips a local-only entry.
- Out: any change to the filter or to the registry's shape; a release.

## Cancelled

Declined: this work is not carried forward.

## Discussion

Raised on 19 December 2026 from the review that accepted KI-TOOL-KI-CLI-219. Nothing has started.
