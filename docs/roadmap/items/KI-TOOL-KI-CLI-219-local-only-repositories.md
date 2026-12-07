---
ki-id: KI-TOOL-KI-CLI-219
ki-area: CLI
title: Local-only registry repositories
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-horizon: now
ki-status: awaiting-review
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: cdfa0fced3e22b8c2219ec1830f242bb09cac224
ki-created-at: 2026-12-06T19:00:00Z
ki-updated-at: 2026-12-06T19:10:00Z
---

# KI-TOOL-KI-CLI-219: Local-only registry repositories

## Goal

The machine-local registry accepts a repository marked local-only, one with no GitHub remote on purpose, and every check that assumes a remote skips it.

## Context

LOCAL-REPOS a (Kris, 6 December 2026, Cairn store `cairn.apex` 72). The registry is `registry.toml` in the machine-local ki state directory (`~/.local/state/ki`), untracked and outside chezmoi, so a local-only entry is never written to a pushed or shared place.

## Boundary

- **In:** `local_only = true` on a registry entry, in place of `repository`; `ki registry add --local-only` for exactly one repository, refused when it has any Git remote; remote-assuming consumers (territory, estate, work links and capital lookup, Knowledge Base authority, doctor stores, `registry list --format json`) read the registry without local-only entries, and `ki registry list` text still lists the path.
- **Out:** creating, adding or pushing a remote for such a repository, which `ki` never does; automated test changes, held while test-suite runs are stopped.

## Review

### Delivered

Local-only entries in the machine-local registry, delivered on baseline `cdfa0fced3e22b8c2219ec1830f242bb09cac224`. Nothing excluded from the boundary except automated tests.

### Change Summary

- `local_only = true` on a registry entry in place of `repository`, and `ki registry add --local-only`, refused when the repository has a Git remote.
- Remote-assuming consumers read the registry without local-only entries; `ki registry list` text still lists the path.

### Verification

Checked by hand in a scratch state directory: add, list, JSON list, doctor, refusal with a remote, remove. No test suite was run for this record, because runs are stopped.

### Outstanding concerns

Automated tests for the local-only paths are held until test-suite runs resume.

### Post-change review

The goal holds: a local-only repository registers without a remote and is skipped by every remote-assuming check. Scope held.

### Mini recap

Local-only registry entries work and stay machine-local. Proposed learning: none.

## Discussion

Verified by hand in a scratch state directory: add, list, JSON list, doctor, refusal with a remote, remove.
