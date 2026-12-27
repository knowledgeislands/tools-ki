---
ki-id: KI-TOOL-KI-CLI-203
ki-area: CLI
title: Clear old run state
ki-project: tools-burndown
ki-priority: low
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: obsolete
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-03T03:08:00Z
ki-updated-at: 2026-12-27T20:00:08Z
---

# KI-TOOL-KI-CLI-203: Clear old run state

## Goal

`~/.local/state/ki/agents/` is gone from sol and terra. Before that happens, every entry on the inventory's Keep list is with its owner.

## Context

Revisit on the date named here: 10 December 2026, when Kris answers whether the Keep list, its moves and the delete are approved.

`ki agent` was retired in `ki` 0.15.0, but the run state it wrote is still on both Macs:

| Mac | What is left | Size |
| --- | --- | --- |
| sol | 56 run groups | 2.05 GiB |
| terra | 55 run groups and one loose file | 3.24 GiB |

Nothing has been written there since 8 November 2026.

A read-only [inventory](https://github.com/krisb/ki-cairn-store/blob/248c66b3fe31ac20b81848e2a05b779c0c8ca199/work/ki/ki.tools/12-run-groups-inventory.md) checked every text file against the local repositories and the Cairn store. Its [Keep list](https://github.com/krisb/ki-cairn-store/blob/248c66b3fe31ac20b81848e2a05b779c0c8ca199/work/ki/ki.tools/12-run-groups-inventory.md#keep) names the ten entries found nowhere else, six on sol and four on terra, each with a suggested owner:

- er.summit: legal material, on both Macs;
- ki.summit: two private items;
- ki.cairn: the Agora package plan;
- va.summit: two sets of audit findings;
- personal.summit: three Tower deliverables;
- ki.tools: sol's five NordVPN and firewall reports, which fold into KI-TOOL-RIG-CORE-068's Context.

## Boundary

- **In:** moving each Keep entry to its owner, then deleting the folder on each Mac.
- **Out:**
  - run packets under `ki-delegation`, which live elsewhere;
  - what each owner does with what it receives.

## Cancelled

Cancelled on 27 December 2026 with Kris's agreement, in the Knowledge Islands roadmap cut: its dated checkpoint lapsed. The run state is kept, not deleted: `~/.local/state/ki/agents/` on terra holds material on the Keep list, legal items among it, that exists nowhere else, so it stays until Kris answers RUN-GROUPS on what may go. A one-line `KEEP.md` was written into that folder on terra on 27 December 2026, saying what it is kept for, that Kris owns it, and pointing here. On sol the folder was not found on 27 December 2026, so no marker could be written there. Nothing else is outstanding.

## Discussion

A dated roadmap checkpoint: all remaining work waits on Kris's answer on 10 December 2026. On that date the review brings this back into play, and release chooses `now` or `next`. The question's pinned text is in [Retired `ki agent` run state at store `b5d84ddc31ef3a1a856f2377c556c62ebbba25bc`](https://github.com/krisb/ki-cairn-store/blob/b5d84ddc31ef3a1a856f2377c556c62ebbba25bc/work/ki/ki.tools/16-ki-agent-run-state.change.md#71-questions).

**RUN-GROUPS: may the old `ki agent` run state be cleared?**

- **Context.** The inventory is exhaustive and read-only. Several Keep entries are sensitive legal material.
- **Query.** Do you approve the Keep list, its moves, and then the delete?
- **Options.**
  - a) (recommended, confidence high: the inventory is exhaustive, and nothing kept is lost) Yes. Each Keep entry goes to its suggested owner, and once all have moved, the folder is deleted on both Macs.
  - b) Yes, but keep the folder on one Mac until each owner confirms receipt.
  - c) Not yet.

Benefit: medium · Cascade: contained · Confidence: high · Waits on: 10 December 2026
