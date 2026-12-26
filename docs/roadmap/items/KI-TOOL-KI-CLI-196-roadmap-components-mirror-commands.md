---
ki-id: KI-TOOL-KI-CLI-196
ki-area: CLI
title: Roadmap components mirror commands
ki-project: tools-veneer
ki-priority: low
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: merged
ki-resolution-target: KI-TOOL-KI-CLI-177
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-29T02:08:00Z
ki-updated-at: 2026-12-26T20:30:00Z
---

# KI-TOOL-KI-CLI-196: Roadmap components mirror commands

## Goal

`.ki.toml`'s `[skills.ki-work-roadmap] components` names exactly the command groups `ki` has, so every record can carry a component.

## Context

At tools-ki d8ee2f3a the list says it mirrors the `src/commands` groups, but it still names `acquire`, `agent` and `trade`, which have no command group, and lacks `estate`, `link`, `presentation`, `root`, `shared` and `work`. A record such as KI-TOOL-KI-CLI-195, the banner's, therefore carries no component.

Found in ki.summit's Tools veneer layout (29), gap 4, which sets the fix at Tools veneer's step 4, now KI-TOOL-KI-CLI-177's, when components are set one per package ([ki.summit's 29 at store b82b54c1](https://github.com/krisb/ki-cairn-store/blob/b82b54c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#72-gaps)). `trade` was found at capture.

## Boundary

- **In:** the components list in `.ki.toml`, and any record's component once the list is right.
- **Out:** the split of `ki` into packages, which KI-TOOL-KI-CLI-177 carries.

## Cancelled

Merged into KI-TOOL-KI-CLI-177 at the roadmap tidy of 26 December 2026, on Loreward's grant from Kris: that record's step 4 sets the components one per package, and it now carries this goal, the drift found and the interim one-line correction as an option. Nothing outstanding is left here.

## Discussion

**Related records.** Lands with KI-TOOL-KI-CLI-177's step 4, which sets components one per package; until then a one-line correction to today's groups is the alternative.

Planning settles whether to correct today's list now or wait for the per-package set. Captured as triage for Kris to adopt or cancel.
