---
ki-id: KI-TOOL-KI-CLI-234
ki-area: CLI
title: Estate audit scope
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

# KI-TOOL-KI-CLI-234: Estate audit scope

## Goal

`ki repo --estate audit` audits the same set of repositories the estate selects elsewhere, and the audit can leave a repository out by a stated rule, so a caller who excludes a repository from the estate audit is not shown it.

## Context

Reproduced at tools-ki a185f03e (ki 0.34.0). `ki repo --estate audit --concise` audited 89 repositories, while `ki territory roots --estate` lists 88: the extra one is a registered repository whose registry state is `unavailable`, which the audit reports as a REPO-SEL-1 failure (see `selectRepositorySkillsReporting` with `reportAbsent` in `src/core/repository/operations/audit.ts`). Nothing in `src/` or the README gives the estate audit an exclusion rule, so a daily audit that means to skip some repositories cannot say so to ki and sees them anyway. Which repositories the daily audit means to exclude is not stated in the report and needs confirming with its owner.

## Boundary

- **In:** deciding and documenting whether the estate audit has an exclusion rule (a registry flag or a selector), and making `--estate audit` honour it, with tests.
- **Out:** the REPO-SEL-1 reporting of unavailable entries (KI-TOOL-KI-CLI-235); changing which repositories the registry holds.

## Cancelled

Folded at the roadmap tidy on 27 December 2026 into KI-TOOL-KI-CLI-194 (Unavailable entries explained), which now carries the registry's unavailable entries through `ki registry add`, `ki registry list` and the estate audit as one deliverable.

## Discussion

Captured by Ferris on 2026-12-27 from the daily estate audit's report against ki 0.34.0; nothing has started.
