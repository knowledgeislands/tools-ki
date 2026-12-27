---
ki-id: KI-TOOL-KI-CLI-231
ki-area: CLI
title: Banner splits decisions, to-dos
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: corrective
ki-priority: low
ki-size: s
ki-status: cancelled
ki-resolution: obsolete
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-24T08:30:00Z
ki-updated-at: 2026-12-27T12:45:00Z
---

# KI-TOOL-KI-CLI-231: Banner splits decisions, to-dos

## Goal

`ki work banner` counts Kris's decisions (open questions) and to-dos (`Do: owner` steps and "Action for Kris, not a question" actions) apart, as separate counts.

## Context

The banner counts a `Do: owner` step together with Kris's questions. The Wayfinder's Escalations view already splits them (ki.cairn change 37, consequence 2, in `work/ki/ki.cairn/37-escalations-decisions-and-to-dos.change.md` in the Cairn store); the banner should match it.

## Boundary

- In: the banner's counts and its output, with tests.
- Out: the Wayfinder's own view and the Cairn store.

## Cancelled

Cancelled at the roadmap tidy on 27 December 2026, on Kris's instruction through ki.tools: `ki work banner` was retired, with its flags and the package reader behind it, so there is no banner left to split decisions from to-dos in. The Wayfinder keeps its own count.

## Discussion

Captured by Ferris on 2026-12-24; nothing has started.

Ferris, 2026-12-24: ki.guilds 20 (short reply style) and 30 (three homes for work) leave the banner without a use. The reply footer is one line, `<glyph state> · <thread line>`, and shows no counts, so no count remains to split into decisions and to-dos; no skill, hook or binding in the estate called `ki work banner`, so the command was retired, with its flags, art and the package reader behind it. The split therefore no longer applies to the footer; the Wayfinder's Escalations view keeps it. Left open for Kris to cancel or reshape; nothing here prunes it.
