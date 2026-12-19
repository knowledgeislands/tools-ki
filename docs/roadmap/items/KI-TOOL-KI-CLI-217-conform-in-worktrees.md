---
ki-id: KI-TOOL-KI-CLI-217
ki-area: CLI
title: Conform in linked worktrees
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: capability
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 3b4c9d64af04f71ecce44d7faee4a48278b55d94
ki-created-at: 2026-12-06T04:00:00Z
ki-updated-at: 2026-12-19T12:00:00Z
---

# KI-TOOL-KI-CLI-217: Conform in linked worktrees

## Goal

`ki repo conform` runs in a linked Git worktree of a registered repository, reading and writing files in the worktree and leaving the registry entry of the primary checkout as it is.

## Context

- Conform proposed a registry entry for the worktree path, and `localRegistryWriteMany` refused it with `local KI repository registry key <key> already identifies <repository>`, because the identity was registered at the primary's path. Fixes had to be made by hand in a worktree of `apps-cairn.local`.
- `ki repo audit` already inherits registration through `registeredCheckout` in `src/core/repository/operations/local-state.ts`.

## Boundary

- **In:** conform's registry write in `localRepositoryRegistryWrites`, recognising a linked worktree by the same Git common-directory check audit uses, with the same declared identity in both checkouts; tests.
- **Out:** the registry's own guard against two repositories claiming one key, path or identity, which stays.

## Pull

### Approach

Reuse `registeredCheckout`: when it resolves the root to a different, registered primary, conform proposes no registry write.

### Acceptance

- Conform, dry-run and real, in a linked worktree of a registered repository does not refuse and leaves the registry unchanged.
- An unrelated clone declaring a registered identity is still refused.

### Dependencies

None.

### Open questions

None.

### Repositories

tools-ki only.

### Package

ki.tools.

## Review

### Delivered

`ki repo conform`, dry-run or real, runs in a linked worktree of a registered repository and leaves the registry unchanged. A worktree is recognised by `registeredCheckout`: the Git common directory resolves to a registered primary checkout whose declared identity equals the worktree's. An unrelated clone declaring a registered identity is still refused.

### Change Summary

- `src/core/repository/operations/local-state.ts`: `localRepositoryRegistryWrites` returns no write for an inherited worktree.
- `src/tests/cli/repo/worktrees.test.ts`: a linked worktree conforms with the registry unchanged; an unrelated clone is still refused.

### Verification

- `vitest run`: 1,461 tests passed when delivered. Re-run at HEAD `282c56f7`: `bunx vitest run src/tests/cli/repo/worktrees.test.ts` 3 files together with the estate and store-scan tests, 30 passed; whole suite with coverage, 110 files, 1,871 tests passed at 100%.
- Reproduced on a detached worktree of `apps-cairn.local` under the scratchpad: no registry refusal, only the repository's own conformance findings; the worktree was then removed.

### Outstanding concerns

None.

### Post-change review

The change reuses the check audit already applies, so conform and audit agree.

### Mini recap

Conform treats a linked worktree as its registered primary.

## Done

Accepted 19 December 2026 by Kris, on a question card through Kitteth, after an independent review by Kitteth's reviewer that passed the record against its code and tests.

## Discussion

None.
