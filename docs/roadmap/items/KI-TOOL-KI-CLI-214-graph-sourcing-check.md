---
ki-id: KI-TOOL-KI-CLI-214
ki-area: CLI
title: Graph sourcing check
ki-project: tools-burndown
ki-priority: low
ki-size: m
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: returned
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-05T21:30:00Z
ki-updated-at: 2026-12-27T13:03:54Z
---

# KI-TOOL-KI-CLI-214: Graph sourcing check

## Goal

A read-only check that any territory can run nightly over its knowledge graphs, generalising the 5G-EMERGE Phase 3 site's `self:sources:coverage`.

- **Inputs:** one or more repository paths. It finds every graph by a folder holding `_graph.md`, the repository root included. From that `_graph.md` it reads which card property holds the citation, and which mark flags a citation to an owner's direction.
- **Output:** per graph, the cards with no citation and the owner-direction citations, each with its card id, file and citation, plus counts. It writes JSON and plain text, and can compare with the previous report so that changes show. It writes no cards.
- **Exit:** non-zero when a graph cannot be read, its `_graph.md` is malformed or declares no citation property, or a card has no citation. Owner-direction citations are reported, not failed.
- **Schedule:** nightly, through the Rig's housekeeping or CI, with the report left where the territory's governor reads it.

## Context

- The knowledge-graph method is approved. The `ki-knowledge-graph` skill's standard describes this check in [4.8.4, The nightly sourcing check](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-knowledge-graph/references/standard-knowledge-graph.md#484-the-nightly-sourcing-check) (ki-agent-backpack, `skills/keystone/ki-knowledge-graph/references/standard-knowledge-graph.md`).
- Prior art: apps-io.5g-emerge.phase3 `scripts/sources-coverage.ts` and `lib/sourcing-coverage.ts`, which hold a baseline-and-exemption ratchet specific to that site.
- No build is asked for now. Adoption is Kris's call.

## Boundary

- **In:**
  - a general, read-only sourcing check over the graphs found in the given repositories;
  - JSON and plain-text reports, with an optional comparison against the previous report;
  - the exit rule in the Goal.
- **Out:**
  - any card write;
  - the site-specific baseline-and-exemption ratchet of the Phase 3 site;
  - the nightly scheduling itself, which is the territory's to arrange once the command exists.

## Cancelled

Returned to ideas: the idea now waits in Knowledge Islands' Harbour area, in the note Graph Sourcing Check.

## Discussion

Captured as triage for Kris to adopt or cancel. Open questions:

1. **Command name and place.** For example `ki repo graph check`, beside the other `ki repo` checks, or under a `ki graph` group of its own.
2. **Baseline ratchet.** Whether a baseline ratchet belongs in the general check, or stays with the sites that need one, the general check only reporting the change since the previous report.
3. **Report landing.** Where the nightly report lands so that the territory's governor reads it: the repository, the Cairn store, or the Rig's housekeeping output.
