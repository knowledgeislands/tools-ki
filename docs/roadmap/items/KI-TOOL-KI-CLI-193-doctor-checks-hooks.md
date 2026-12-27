---
ki-id: KI-TOOL-KI-CLI-193
ki-area: CLI
title: Doctor checks hooks
ki-project: tools-burndown
ki-priority: medium
ki-size: m
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: rejected
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-26T02:47:03Z
ki-updated-at: 2026-12-27T20:00:08Z
---

# KI-TOOL-KI-CLI-193: Doctor checks hooks

## Goal

For each registered harness, `ki doctor` reports a shipped hook that is missing or unregistered in Claude Code or Codex.

## Context

At tools-ki a678f82a `ki doctor` checks user skills but says nothing about hooks. The hook standard has since landed in `ki-repo`'s rubric.

## Boundary

- **In:** hook findings in `ki doctor`, per harness, against the payload table the backpack ships.
- **Out:** `ki repair` registering hooks, Codex trusted-hash checks, and the hooks themselves and the payload contract, which the backpack owns.

## Cancelled

Cancelled on 27 December 2026 with Kris's agreement, in the Knowledge Islands roadmap cut: it is a new feature with nobody waiting on it. It leaves no outstanding change.

## Discussion

Captured as triage for Kris to adopt or cancel.
