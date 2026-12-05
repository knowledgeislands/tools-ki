---
ki-id: KI-TOOL-KI-CLI-211
ki-area: CLI
title: Estate audit reports failures
ki-kind: deliver
ki-purpose: corrective
ki-project: tools-burndown
ki-component: repo
ki-priority: high
ki-size: s
ki-assignee: work/ki.tools
ki-horizon: now
ki-status: awaiting-review
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: c20b5b6e
ki-created-at: 2026-12-05T09:30:00Z
ki-updated-at: 2026-12-05T09:30:00Z
---

# KI-TOOL-KI-CLI-211: Estate audit reports failures

## Goal

`ki repo audit --estate` reports a registered repository it cannot audit as a failing finding and audits the rest, so that one missing `.ki.toml`, stale identity or absent directory no longer hides the estate's real state.

## Context

On sol, `apps-uk.co.techmedix.fhm` and `preview-fhm` have no `.ki.toml`, and `apps-uk.co.techmedix` is registered as `krisb/...` while its checkout declares `techmedix/...`. Each aborted the whole estate audit. Territory selection already reports such members for `ki territory audit`; the repository operations did not use it.

## Boundary

- **In:** `ki repo audit --estate` records each such repository as a `REPO-SEL-1` FAIL finding, never audits it or writes for it, carries on and exits `1`; tests; README and the user guide.
- **Out:** `--repo`, `--territory` and `--principals`, which still stop; `conform` and `educate`, which act and so still stop before any write; fixing the three registry entries.

## Pull

### Approach

`resolveTerritory` already returns the members it cannot resolve when asked to report them. The repository selection passes that through for an estate audit alone, and the audit emits one finding per absence after the repositories it can audit.

### Acceptance

- A mixed estate audits its good repositories and reports each bad one with what is wrong and how to fix it.
- The registry and the bad checkouts are untouched; `conform --estate` and `educate --estate` still refuse.
- `vitest run --coverage` passes at 100% with the repository's checks clean.

### Repositories

tools-ki only.

## Review

### Delivered

Delivered on baseline `c20b5b6e`. Nothing excluded from the boundary.

### Verification

`vitest run --coverage` at 100%; `tsc --noEmit`, `biome check`, `knip`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory test clean.
