---
ki-id: KI-TOOL-KI-CLI-231
ki-area: CLI
title: Banner counts decisions and to-dos apart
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

# KI-TOOL-KI-CLI-231: Banner counts decisions and to-dos apart

## Goal

`ki work banner` counts Kris's decisions (open questions) and to-dos (`Do: owner` steps and "Action for Kris, not a question" actions) apart, as separate counts.

## Context

The banner counts a `Do: owner` step together with Kris's questions. The Wayfinder's Escalations view already splits them (ki.cairn change 37, ESC-NAME a and TODO-TELL a, consequence 2, in `work/ki/ki.cairn/37-escalations-decisions-and-to-dos.change.md` in the Cairn store); the banner should match it.

## Boundary

- In: the banner's counts and its output, with tests.
- Out: the Wayfinder's own view and the Cairn store.

## Discussion

Captured by Ferris on 2026-12-24; nothing has started.
