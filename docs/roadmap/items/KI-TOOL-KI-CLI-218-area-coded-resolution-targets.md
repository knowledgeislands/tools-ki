---
ki-id: KI-TOOL-KI-CLI-218
ki-area: CLI
title: Area-coded resolution targets
ki-horizon: next
ki-project: tools-burndown
ki-priority: low
ki-size: s
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-06T05:00:00Z
ki-updated-at: 2026-12-06T05:00:00Z
---

# KI-TOOL-KI-CLI-218: Area-coded resolution targets

## Goal

A `ki-resolution-target` naming an area-coded record in the same repository is accepted when the repository declares no areas.

## Context

Hand-in from va-principal, 24 October 2026, triaged here on 6 December 2026. The `ki-resolution-target` check in `parseWorkItem`, `src/core/work/items.ts`, builds its allowed namespaces from the declared areas; with none declared the only namespace is the bare repository code, so a target such as `VA-PRINCIPAL-GOV-012` from the cancelled `VA-PRINCIPAL-GOV-003` is rejected as another repository's. `ki repo roadmap summary` then reported "must name a record in the same repository" and left the record uncounted. Declaring `GOV` and `KNW` in va-principal's `.ki.toml` cleared it there.

Still present at this date: the check keeps `: [repositoryCode]` for the no-areas case. It was introduced by `755bd21b`, which was not a fix for it.

## Boundary

- **In:** with no declared areas, accept a `<repository code>-<AREA>` target in the same repository, by deriving the namespace from the record's own `ki-area` or by matching the repository-code prefix; a test.
- **Out:** accepting a target in another repository, which stays refused.

## Discussion

None.
