---
ki-id: KI-TOOL-KI-CLI-177
ki-area: CLI
title: Packaged subcommands
ki-project: tools-veneer
ki-priority: low
ki-size: l
ki-status: triage
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: [KI-TOOL-KI-CLI-176]
ki-baseline-ref: null
ki-created-at: 2026-11-05T02:20:48Z
ki-updated-at: 2026-12-04T08:50:00Z
---

# Packaged subcommands

## Goal

tools-ki becomes a Bun workspace whose commands ship as separate tools, `ki-backpack`, `ki-repo`, `ki-work`, `ki-estate` and `ki-kb`, each with its own tests, version, release and formula and installable on its own, with `ki` the front door that finds them and `ki-core` the library they share.

## Context

Kris agreed this longer-term shape on 5 November 2026 through personal.reg.assistant-terra (ATER-018, 01:46 GMT) and asked for it on the tools-ki roadmap as forward work (ATER-022, 01:49 GMT). The lines sat in Principal `+/_WORK/ki.sop.main/messages.md`.

It builds on the extension veneer, KI-TOOL-KI-CLI-176: once `ki` can dispatch to a `ki-<name>` executable, its own core can split the same way an outside extension such as `ki-muninn` plugs in. Kris took the whole layout as VENEER-LAYOUT a on 26 November 2026, and the tool-repository standard's exception for a family of tools in one workspace landed on backpack `main` at `668093580` (VENEER-STD a, 2 December 2026).

## Boundary

The workspace, the core library, the front package and the five tools, with their formulas in the shared tap, tags and changelogs, as the layout's [4.2](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#42-the-tools-and-their-homes), [4.3](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#43-the-command-tree-now-and-proposed), [4.6](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#46-the-split-order) and [4.8](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#48-releases-and-the-container) set them. Dispatch, routes and listing are KI-TOOL-KI-CLI-176. Retiring `ki repo batch` is KI-TOOL-KI-CLI-197, at step 11; setting `.ki.toml`'s roadmap components one per package is KI-TOOL-KI-CLI-196, at step 4. Turning any tool on ahead of the rest of the `ki` tools, and every release, is Kris's call.

## Discussion

### Tools veneer layout (29)

This record carries the layout read at store [`b0a5bbcc`](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md), its changes 1, 4 to 11 and 13 in [6](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#6-changes). Handed down to ki.tools under HAND-DOWN a (Regroup for delivery (35), 4.2, 3 December 2026) from ki.summit's [Tools veneer (12) at store `dab783f6`](https://github.com/krisb/ki-cairn-store/blob/dab783f618bb377dcf7e56bf308bdd1219dd46e3/work/ki/ki.summit/12-tools-veneer.change.md#5-steps); the change documents are deleted once this record and KI-TOOL-KI-CLI-176 stand.

It carries Tools veneer's steps 4 and 7 to 11; steps 5 and 6 are KI-TOOL-KI-CLI-176's. Each split goes out with its own formula in the shared tap and its own release cycle.

- **Step 4, workspace, core library and front:** tools-ki becomes a Bun workspace with `packages/ki-core` and `packages/ki`, every command still answered as today, and `.ki.toml`'s roadmap components set one per package (the layout's gap 4, KI-TOOL-KI-CLI-196). Planned to Ready first. It comes before KI-TOOL-KI-CLI-176's step 5, which is built on it.
- **Step 7, split the first tool,** `ki-work`, as SPLIT-FIRST set, with its formula and first release. Turning it on alone, ahead of the rest of the `ki` tools, is Kris's call. Waits on step 5.
- **Step 8, split `ki-backpack`,** with `ki cleanup` folded into `ki repair` and `ki inventory` under `ki backpack`. Waits on step 7.
- **Step 9, split `ki-estate`,** with the shared selectors and `ki territory open` retired. Waits on step 8.
- **Step 10, split `ki-kb`.** Waits on step 9.
- **Step 11, `ki-repo` is what remains,** less `ki repo batch`, retired (KI-TOOL-KI-CLI-197). Waits on step 10.

The `ki-blocked-by` on KI-TOOL-KI-CLI-176 holds for steps 7 to 11; step 4 goes first.

### Splitting

At `size: l` this is a placeholder; planning may split it into one record for step 4 and one per tool. The layout settles the earlier open questions: the front keeps `help`, `--version`, `completion`, `diag`, `doctor`, `docs` and `update`; the tools share one Bun workspace and link `ki-core`, none linking another; `ki` keeps `vX.Y.Z` tags and every other tool tags `<tool>-vX.Y.Z`.
