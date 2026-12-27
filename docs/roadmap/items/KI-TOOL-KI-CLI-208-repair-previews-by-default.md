---
ki-id: KI-TOOL-KI-CLI-208
ki-area: CLI
title: Repair previews by default
ki-project: tools-burndown
ki-priority: medium
ki-size: m
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: rejected
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-04T08:45:00Z
ki-updated-at: 2026-12-27T13:03:54Z
---

# KI-TOOL-KI-CLI-208: Repair previews by default

## Goal

`ki repo repair` previews by default and writes only on `--apply`, as the tool-repository standard's 4.11 wants of a repair and as `ki repair` already does, together with every skill and caller that runs it, so that no caller writes by accident or stops writing when the default turns.

## Context

ki.summit's [Tools veneer layout (29) at store `81a40096c`](https://github.com/krisb/ki-cairn-store/blob/81a40096c20b7c9823206f171ffc73d5395a67c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#72-gaps), gap 3, as written at source:

> **`ki repo repair` writes by default,** with `--dry-run` to preview, where the tool-repository standard's 4.11 wants a repair to preview by default and write only on `--apply`, as `ki repair` does. Under HEALTH-HOME as taken it stays a known departure, for its own tools-ki record with the skills that call it. Home: `ki-repo`. **From:** [4.5](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#45-the-overlaps).

Source: [Tools veneer layout (29), 7.2, at store `b0a5bbcc`](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#72-gaps), with overlap 3 in its [4.5](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#45-the-overlaps). Handed down to ki.tools (Regroup for delivery (35), 4.2); the change document is deleted once this record stands.

The skills that call it, at ki-agent-backpack `091a066c5`:

- **ki-delegation:** `standard-background-runs.md` runs `ki repo repair --repo .` when preparing a run's worktree, relying on it to write.
- **ki-repo:** `standard-repository.md` keeps `ki repo repair` as CI's setup step; `mode-review.md` checks it completes; the rubric and the `HOOK-1` item bar it from commit hooks.
- **ki-engineering:** `standard-engineering.md` keeps it as setup in the manual gate and CI.
- **ki-repo-backpack**, **ki-repo-kb** and **ki-repo-tools:** their standards and `GATE-1` and `TAP-HOOK` items bar it from commit hooks.

Outside the backpack, tools-rig's CI (`.github/workflows/ci.yml`) runs it, and so does each repository's CI set up from the shared workflow.

## Boundary

- **In:** the default and its `--apply` flag in `ki repo repair`, keeping `--dry-run` as an accepted alias for the preview for a release; help, the manual, tests and the changelog; the list of callers to change, passed to the backpack and the CI workflow's owner with the release that turns the default.
- **Out:** editing the skills and workflows, which change at their own review in the same window; `ki repair`, which already previews; the split of `ki-repo`, KI-TOOL-KI-CLI-177's step 11.

## Cancelled

Declined: this work is not carried forward.

## Discussion

The callers that rely on writing, background-run setup and every CI setup step, must add `--apply` before or with the release that turns the default, or they silently stop repairing. Planning settles that order, and whether `ki repo repair` should first warn when run without either flag. Captured as triage for Kris to adopt or cancel.
