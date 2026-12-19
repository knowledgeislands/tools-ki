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
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 335cf2027881a0bb104ea5ec9588e3334396c419
ki-created-at: 2026-12-05T09:30:00Z
ki-updated-at: 2026-12-19T12:00:00Z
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

Delivered at `3a1521e5` on baseline `335cf2027881a0bb104ea5ec9588e3334396c419`, in three commits: `c20b5b6e` names the absent `.ki.toml` when a registered root has none, `a871587b` reserves the id and `3a1521e5` reports an unauditable estate repository and carries on. Nothing excluded from the boundary.

### Change Summary

- `src/core/territory/resolution.ts`: a registered root with no `.ki.toml` is reported as the absent declaration rather than a missing directory; `src/core/territory/absence.ts` is new.
- `src/core/repository/selection.ts`, `src/core/repository/operations/selection.ts` and `src/core/repository/operations/audit.ts`: an estate audit keeps the members it cannot resolve and emits one `REPO-SEL-1` FAIL finding for each, after the repositories it can audit.
- `src/commands/repo/audit.ts`, `src/commands/repo/shared/reporting/audit.ts`, `src/commands/repo/shared/reporting/index.ts` and `src/commands/territory/index.ts`: the report and the shared absence wording.
- Tests: `src/tests/cli/repo/estate-audit.test.ts` and `src/tests/cli/repo/store-scan.test.ts`.
- `README.md` and `docs/guides/user/repository-operations.md`.

### Verification

- Recorded when the work was delivered: `vitest run --coverage` at 100%; `tsc --noEmit`, `biome check`, `knip`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory test clean.
- Re-run at HEAD `282c56f7`: `bunx vitest run src/tests/cli/repo/estate-audit.test.ts src/tests/cli/repo/store-scan.test.ts src/tests/cli/repo/worktrees.test.ts`: 3 files, 30 tests passed.
- `bunx vitest run --coverage` (whole suite) at HEAD: 110 files, 1,871 tests passed; 100% statements, branches, functions and lines.

### Outstanding concerns

- None known. The three registry entries on sol (`apps-uk.co.techmedix.fhm`, `preview-fhm`, `apps-uk.co.techmedix`) are outside the boundary and still need fixing.

### Post-change review

The goal as stated, an estate audit that reports each unauditable repository and audits the rest, is what the commits implement, and the suite above passes at HEAD with full coverage. Regression risk is low.

### Mini recap

`ki repo audit --estate` now reports a repository it cannot audit as a `REPO-SEL-1` FAIL and audits the rest. No learning proposed.

## Done

Accepted 19 December 2026 by Kris, on a question card through Kitteth, after an independent review by Kitteth's reviewer that passed the record against its code and tests.

## Discussion

`--repo`, `--territory` and `--principals`, `conform` and `educate` still stop on such a repository, by design.
