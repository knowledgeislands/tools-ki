---
ki-id: KI-TOOL-KI-CLI-218
ki-area: CLI
title: Roadmap reader conformance
ki-project: tools-burndown
ki-priority: low
ki-size: m
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: rejected
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-06T05:00:00Z
ki-updated-at: 2026-12-27T20:00:08Z
---

# KI-TOOL-KI-CLI-218: Roadmap reader conformance

## Goal

`ki`'s roadmap reader and prune accept and keep what the roadmap standard accepts: a `ki-resolution-target` naming an area-coded record in the same repository is accepted when the repository declares no areas; a dated roadmap checkpoint's close, a `done` record with `ki-kind: checkpoint`, `ki-resolution: fired` and a `milestone` `ki-target`, parses as the standard sets it; and `ki repo roadmap prune` clears or rewrites every `ki-blocks` field that names a record it prunes, so no record points at a deleted one.

## Context

Hand-in from va-principal, 24 October 2026, triaged here on 6 December 2026. The `ki-resolution-target` check in `parseWorkItem`, `src/core/work/items.ts`, builds its allowed namespaces from the declared areas; with none declared the only namespace is the bare repository code, so a target such as `VA-PRINCIPAL-GOV-012` from the cancelled `VA-PRINCIPAL-GOV-003` is rejected as another repository's. `ki repo roadmap summary` then reported "must name a record in the same repository" and left the record uncounted. Declaring `GOV` and `KNW` in va-principal's `.ki.toml` cleared it there.

Still present at this date: the check keeps `: [repositoryCode]` for the no-areas case. It was introduced by `755bd21b`, which was not a fix for it.

A second gap, found on 27 December 2026 at ki 0.36.1: `workItemKinds` in `src/core/work/items.ts` has no `checkpoint` and `workItemResolutions` no `fired`, so the reader refuses a closed checkpoint that the work-item format's 4.9 and the roadmap standard's dated-checkpoint close accept, and that the backpack's audit accepts. No record in the estate uses them yet.

A third: prune deletes done or cancelled records but leaves other records' `ki-blocks` fields pointing at the pruned id.

## Boundary

- **In:** with no declared areas, accept a `<repository code>-<AREA>` target in the same repository, by deriving the namespace from the record's own `ki-area` or by matching the repository-code prefix; a test; `checkpoint` and `fired` admitted under the standard's conditions, with tests that `fired` still fails without the checkpoint kind and its `milestone` target; prune's reference handling for `ki-blocks`, committed with the deletions, with tests.
- **Out:** accepting a target in another repository, which stays refused; `ki-blocked-by` semantics beyond what the prune fix needs.

## Cancelled

Cancelled on 27 December 2026 with Kris's agreement, in the Knowledge Islands roadmap cut: its edge cases are ones no record in the estate uses. It leaves no outstanding change.

## Discussion

Folded in at the roadmap tidy on 27 December 2026: KI-TOOL-KI-CLI-232 (Prune clears ki-blocks references), captured by Ferris on 24 December 2026, and the checkpoint gap, which had no record. Each is `ki` refusing or leaving what the roadmap standard accepts, so they are one record.
