---
ki-id: KI-TOOL-KI-CLI-200
ki-area: CLI
title: Retire Streams search zone
ki-kind: deliver
ki-purpose: corrective
ki-project: tools-burndown
ki-priority: low
ki-size: s
ki-assignee: work/ki.tools
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 6185faa4da77d0a4eefda69068374a7fdf60544f
ki-created-at: 2026-12-02T08:37:00Z
ki-updated-at: 2026-12-03T08:06:00Z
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

## Review

### Delivered

`Streams` left the shared Knowledge Base search contract in tools-ki and mcp-ki-kb-fs together, and both carry the backpack's source-mirror helper from `ki-repo-kb` at `5aad7b65b`, byte for byte. Baseline `6185faa4da77d0a4eefda69068374a7fdf60544f`; delivered at `ace814f6` and `fc724324` here and at `0617211` on mcp-ki-kb-fs's `ferris/shapes-step8-followups`. Excluded: the migration script, step 16.

### Change Summary

- `src/core/kb/contract.ts`: `ZONES` drops `Streams`, so `--zone Streams` and a declared `Streams` zone alias are refused.
- `src/core/kb/source-mirrors.ts`: re-vendored; its receipt in `source-mirrors.test.ts` is now the backpack's digest, the expected old-field messages now name each old form with its `ki-` form, and a test covers reference-style pointer links.
- `src/core/kb/projection.ts`: `ki kb index` drops a `Streams` zone from the previous mapping before checking it, so a mapping written before this change is replaced rather than refused.
- `src/tests/cli/kb/search.test.ts`, `src/core/kb/contract.test.ts`, `docs/specs/kb-search.md`.
- mcp-ki-kb-fs: `src/generated/kb-search/contract.ts` from tools-ki at `ace814f6`, `source-mirrors.ts` from the backpack at `5aad7b65b`, the receipt naming each source; `src/main/search/mapping.ts` compares only the contract's zones; fixtures, the search smoke, the search specification and guide, and its changelog.

### Verification

- `bun run test:coverage`: 84 files, 1,348 tests passed; 100% statements, branches, functions and lines.
- `tsc --noEmit`, `biome check src`, `rumdl check .`, `knip`, `depcruise` over `src`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory check: clean.
- The pre-commit and commit-msg hooks ran on every commit.
- The re-index test failed with the `projection.ts` change taken out.
- mcp-ki-kb-fs: `bun run test:coverage`, 18 files and 356 tests, 100% in every metric; `tsc --noEmit`, `biome check .`, `rumdl check .`, `knip`, `depcruise`, `syncpack format --check` clean; `bun run ki:test:smoke` passed, modern and legacy clients and the synthetic search smoke.

### Outstanding concerns

- mcp-ki-kb-fs's receipt names tools-ki commit `ace814f6`, which holds only if this branch reaches tools-ki main by fast-forward.
- mcp-ki-kb-fs's file tools still treat `Streams` as a zone, so `kb_read` and `kb_list` reach `Streams/` until the migration; only search dropped it. Whether the file tools drop it too is open.
- A declared `Streams` zone alias now fails search indexing, where the backpack's CONFIG-3 only warns; no live Knowledge Base declares one.
- `docs/specs/references/kb-search-synthetic.json` keeps `Streams`, as the recorded evidence of an earlier run.
- Search refuses a mapping written before this change, in `ki kb search` and in mcp-ki-kb-fs's `kb_search`, until `ki kb index` replaces it.

### Post-change review

The goal holds in both repositories, in step, and the helper matches its canonical copy. The scope held. Regression risk is in search alone. The review found that `ki kb index` refused to replace a mapping written before this change, which still lists `Streams`; `fc724324` fixes that, so one re-index clears an old mapping, and until then search refuses it as an invalid zone map.

### Mini recap

Delivered the zone retirement and the helper re-vendoring in both repositories; all gates pass. A note on refreshing search indexes belongs in the release notes when tools-ki and mcp-ki-kb-fs next ship.

## Done

Accepted 3 December 2026 by Kris (TOOLS-ACCEPT-CLI a, REGROUP-BATCH, through Loreward) on the review packet above.

## Discussion

Found by Ferris's (ki.tools) build of KI-TOOL-KI-CLI-198 on 2 December 2026. Adopted and pulled on Loreward's handoff of 2 December 2026, after step 8 landed.

On acceptance, 3 December 2026: the open question whether mcp-ki-kb-fs's file tools also drop `Streams`, and the note to re-index after upgrading, which tools-ki's changelog carries but mcp-ki-kb-fs's does not yet, are captured as a triage record on mcp-ki-kb-fs's own roadmap. tools-ki's `ace814f6`, named in mcp-ki-kb-fs's receipt, is on tools-ki main.
