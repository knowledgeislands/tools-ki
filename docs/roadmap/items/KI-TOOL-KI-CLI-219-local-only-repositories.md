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
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: cdfa0fced3e22b8c2219ec1830f242bb09cac224
ki-created-at: 2026-12-06T19:00:00Z
ki-updated-at: 2026-12-19T12:00:00Z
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

Checked by hand in a scratch state directory: add, list, JSON list, doctor, refusal with a remote, remove. Automated tests have since landed (`76ffffa4` to `4097a012`) and were run at HEAD `282c56f7`:

- `bunx vitest run src/tests/cli/registry/local-only.test.ts src/tests/cli/repo/path.test.ts src/tests/cli/repo/repair.test.ts`: 3 files, 37 tests passed.
- `bunx vitest run --coverage` (whole suite): 110 files, 1,871 tests passed; 100% statements, branches, functions and lines.

### Outstanding concerns

None. The automated tests the Boundary held back now exist and pass.

### Post-change review

The goal holds: a local-only repository registers without a remote and is skipped by every remote-assuming check. Scope held.

### Mini recap

Local-only registry entries work and stay machine-local. Proposed learning: none.

## Done

Accepted 19 December 2026 by Kris, on a question card through Kitteth, after an independent review by Kitteth's reviewer that passed the record against its code and tests.

## Discussion

Verified by hand in a scratch state directory: add, list, JSON list, doctor, refusal with a remote, remove.
