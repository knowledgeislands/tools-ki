---
ki-id: KI-TOOL-KI-CLI-207
ki-area: CLI
title: Hooks find store packages
ki-project: tools-burndown
ki-priority: low
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: rejected
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-04T08:45:00Z
ki-updated-at: 2026-12-27T13:03:54Z
---

# KI-TOOL-KI-CLI-207: Hooks find store packages

## Goal

The backpack's hooks find a work package in the Cairn store the same way `ki` does, through one read that `ki` provides, so that `ki-work-package` can say how `ki` and the hooks find packages in the store instead of leaving it not yet set.

## Context

ki.summit's Ki tool (11), gap 1, as written at source:

> **How the hooks find packages in the store,** which waits on the `ki` tool; `ki-work-package` leaves it not yet set. **From:** the summit's [41, 6.6](https://github.com/krisb/ki-cairn-store/blob/f5c7d17/work/cairn/cairn.summit/41-work-package-format-2.change.md#66-work-packages-in-the-agora-store).

Source: [Ki tool (11), 7.2, at store `dab783f6`](https://github.com/krisb/ki-cairn-store/blob/dab783f618bb377dcf7e56bf308bdd1219dd46e3/work/ki/ki.summit/11-ki-tool.change.md#72-gaps). Handed down to ki.tools (Regroup for delivery (35), 4.2); the change document is deleted once this record stands.

Ki tool (11) step 1 made `ki work status` and `ki work base` read the store (tools-ki `1ae5364c`), finding its clone through `MCP_CAIRN_STORE`, then the `[store] path` in the rig's `cairn/config.toml`. The work-package standard still says, at backpack `091a066c5`, that "how `ki` and the hooks find packages in it" is not yet set. The hooks find packages on their own meanwhile: `coordinator-footer.sh` and `coordinator-reminder.sh` read `[store] path` from `cairn/config.toml` with `sed` and glob `work/*/<id>/_index.md`, without honouring `MCP_CAIRN_STORE` first as `ki` does.

## Boundary

- **In:** a read-only `ki` read, or an existing one such as `ki work status --format json` made sufficient, that tells a hook where the store is and which package a checkout or seat belongs to; its help, tests and versioned JSON; the note the work-package standard needs to name it.
- **Out:** editing the hooks and `ki-work-package`, which the backpack owns and changes at its own review once the read exists; `mcp-cairn` reading the same setting, which ki.cairn carries from Ki tool (11) gap 3; any release, which waits on Kris.

## Cancelled

Declined: this work is not carried forward.

## Discussion

Planning settles whether a hook should call `ki` at all, since a hook runs on every prompt and `ki` may be absent or slow, or whether `ki` should instead publish the lookup rule for the hooks to follow in shell. Its place in the command surface follows ki.summit's [Tools veneer layout (29) at store `81a40096c`](https://github.com/krisb/ki-cairn-store/blob/81a40096c20b7c9823206f171ffc73d5395a67c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#42-the-tools-and-their-homes): the work model's reads are `ki-work`'s, which KI-TOOL-KI-CLI-177 splits out at its step 7. Captured as triage for Kris to adopt or cancel.
