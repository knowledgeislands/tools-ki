---
ki-id: KI-TOOL-KI-CLI-236
ki-area: CLI
title: Concise audit check ids
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-size: s
ki-status: cancelled
ki-resolution: merged
ki-resolution-target: KI-TOOL-KI-CLI-187
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-27T08:50:00Z
ki-updated-at: 2026-12-27T12:45:00Z
---

# KI-TOOL-KI-CLI-236: Concise audit check ids

## Goal

`ki repo audit --concise` names each failing check by id (and the repository) in its one-summary-per-repository output, so a failure can be found without re-running the audit in full.

## Context

Reproduced at tools-ki a185f03e (ki 0.34.0). `ki repo --repo . audit --concise` prints only `summary: KI REPO AUDIT on tools-ki PASS=15 WARN=2 FAIL=1 · FINDINGS: FAIL=1 WARN=47 · CRITERIA: EVALUATED=239/292 JUDGMENT=157` and `ki: error: repository audit found failures`; the failing check is not named. The flag help reads "render only one final summary per repository". It is the same gap as the quiet mode in KI-TOOL-KI-CLI-187, which keeps the one-line summary but is about judgement items; this asks for failing ids and may share its implementation.

## Boundary

- **In:** the concise summary naming each FAIL check id, with an unscoped default of the failures only, and tests.
- **Out:** judgement-item listing (KI-TOOL-KI-CLI-187); the full-mode findings layout.

## Cancelled

Folded at the roadmap tidy on 27 December 2026 into KI-TOOL-KI-CLI-187 (Audit names its findings), which now carries the concise summary naming each failing check id: both are the audit's report rendering naming what it counts.

## Discussion

Captured by Ferris on 2026-12-27 from the daily estate audit's report against ki 0.34.0; nothing has started.
