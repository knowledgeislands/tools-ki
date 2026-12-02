---
id: KI-TOOL-KI-CLI-200
area: CLI
title: Retire Streams search zone
kind: deliver
purpose: corrective
priority: low
size: s
assignee: work/ki.tools
status: in-progress
horizon: now
blocks: []
blocked_by: []
baseline_ref: 6185faa4da77d0a4eefda69068374a7fdf60544f
created_at: 2026-12-02T08:37:00Z
updated_at: 2026-12-02T08:54:13Z
---

# KI-TOOL-KI-CLI-200: Retire Streams search zone

## Goal

The Knowledge Base search contract no longer lists a `Streams` zone, in tools-ki and mcp-ki-kb-fs together, and both carry a fresh copy of the source-mirror helper from ki-agent-backpack once step 8 of cairn.summit's Repository shapes (11) lands.

## Context

Repository shapes (11) retires `Streams/` (STREAMS-PLACE a, Kris, 2 December 2026). KI-TOOL-KI-CLI-198 moved tools-ki's readers off it, but left `Streams` in the Knowledge Base search contract because mcp-ki-kb-fs shares that contract. The same build updated tools-ki's copy of the source-mirror helper to the `ki-mirrors`, `ki-mirror-type` and `ki-mirror-sha256` fields, ahead of its original in ki-agent-backpack, and mcp-ki-kb-fs keeps its own copy of the helper.

## Boundary

- **In:** removing `Streams` from the shared search contract in tools-ki and mcp-ki-kb-fs in one change; re-copying the source-mirror helper into both from ki-agent-backpack once step 8 lands, with the drift check passing; tests.
- **Out:** the one-time migration script, step 16, which is Kitteth's.

## Dependencies / blocks

Waits on step 8 of Repository shapes (11), the skills, for the helper's canonical copy.

## Discussion

Found by Ferris's (ki.tools) build of KI-TOOL-KI-CLI-198 on 2 December 2026. Adopted and pulled on Loreward's handoff of 2 December 2026, after step 8 landed.
