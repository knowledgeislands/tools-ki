---
ki-id: KI-TOOL-KI-CLI-235
ki-area: CLI
title: Unavailable entry audit failure
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: corrective
ki-priority: medium
ki-size: s
ki-status: cancelled
ki-resolution: merged
ki-resolution-target: KI-TOOL-KI-CLI-194
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-27T08:50:00Z
ki-updated-at: 2026-12-27T12:45:00Z
---

# KI-TOOL-KI-CLI-235: Unavailable entry audit failure

## Goal

A registry entry whose state is `unavailable` is either audited normally or reported as not audited with its reason, not counted as a failed repository with `EVALUATED=0/0`, so the estate totals do not carry an unexplained failure.

## Context

Reproduced at tools-ki a185f03e (ki 0.34.0), from ki's own output only. `ki registry list --format json` shows `tn-principal-legacy` with `"state": "unavailable"` and null title, repo code and type. `ki repo --estate audit --concise` then prints `summary: KI REPO AUDIT on tn-principal-legacy PASS=0 WARN=0 FAIL=1 · FINDINGS: FAIL=1 · CRITERIA: EVALUATED=0/0 JUDGMENT=0`, the REPO-SEL-1 "Repository auditable" finding of `unauditableRepository` in `src/core/repository/operations/audit.ts`, and the concise line gives neither that check id nor the reason (KI-TOOL-KI-CLI-236). The registry may be right to hold the entry; what needs deciding is whether the audit should fail the run for it, and how the entry's state is explained. Nothing inside the repository itself was opened.

## Boundary

- **In:** the audit and `ki registry list` agreeing on what an unavailable entry is, the audit stating its reason, and tests.
- **Out:** the contents of the repository the entry names, and removing the entry, which is the owner's call.

## Cancelled

Folded at the roadmap tidy on 27 December 2026 into KI-TOOL-KI-CLI-194 (Unavailable entries explained), which now carries the registry's unavailable entries through `ki registry add`, `ki registry list` and the estate audit as one deliverable.

## Discussion

Captured by Ferris on 2026-12-27 from the daily estate audit's report against ki 0.34.0; nothing has started.
