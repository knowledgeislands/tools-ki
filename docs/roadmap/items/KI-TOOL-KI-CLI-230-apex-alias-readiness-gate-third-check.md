---
ki-id: KI-TOOL-KI-CLI-230
ki-area: CLI
title: Apex gate third check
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

# KI-TOOL-KI-CLI-230: Apex gate third check

## Goal

The readiness gate's third check, that `ki work` resolves each alias form to its new id, passes on sol and terra.

## Context

KI-TOOL-KI-CLI-210 was accepted for its code only. Its gate's third check and the run on terra stay open; the run on terra waits on terra pulling tools-ki, and the check on both Macs is Kitteth's, using Kitteth's move script.

## Boundary

- In: the third check on sol and on terra, and a note of each result.
- Out: the store's move and its alias table, which are Kitteth's; a release.

## Cancelled

Declined: this work is not carried forward.

## Discussion

Carried from KI-TOOL-KI-CLI-210's outstanding concerns. Nothing has started.
