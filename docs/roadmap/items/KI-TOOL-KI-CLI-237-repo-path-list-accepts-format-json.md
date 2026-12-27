---
ki-id: KI-TOOL-KI-CLI-237
ki-area: CLI
title: Path list JSON
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: corrective
ki-priority: low
ki-size: s
ki-status: cancelled
ki-resolution: merged
ki-resolution-target: KI-TOOL-KI-CLI-186
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-27T08:50:00Z
ki-updated-at: 2026-12-27T13:26:46Z
---

# KI-TOOL-KI-CLI-237: Path list JSON

## Goal

`ki repo path --list --format json` prints the registered repository names as JSON, or the help stops offering `--format` for `--list`.

## Context

Reproduced at tools-ki a185f03e (ki 0.34.0). `ki repo path --help` lists `--format <text|json>` with `--list`, yet `ki repo path --list --format json` fails with `ki: error: ki repo path --list takes no name and no --format json`. The JSON form is the natural one for a script that walks the registry.

## Boundary

- **In:** a versioned JSON form of the list, help text and tests that agree.
- **Out:** other `ki repo path` selectors.

## Cancelled

Merged into KI-TOOL-KI-CLI-186, Bad entries named, the rest answered,: Its listing defect is one more registry reader whose text and JSON forms disagree. Its goal, context and boundary are folded there.

## Discussion

Captured by Ferris on 2026-12-27 from the daily estate audit's report against ki 0.34.0; nothing has started.
