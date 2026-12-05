---
ki-id: KI-TOOL-KI-CLI-212
ki-area: CLI
title: Cairn retires package holds
ki-kind: deliver
ki-purpose: corrective
ki-project: cairn
ki-priority: high
ki-size: s
ki-assignee: work/ki.tools
ki-horizon: now
ki-status: awaiting-review
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 3a1521e52ef6ca8487c24c79c9606e2597ffab84
ki-created-at: 2026-12-05T13:00:00Z
ki-updated-at: 2026-12-05T13:45:00Z
---

# KI-TOOL-KI-CLI-212: Cairn retires package holds

## Goal

`ki work` knows six package states and no package hold, so that the banner and the status views match the backpack standards after Kris's decision of 5 December 2026 that nothing is set aside.

## Context

SETASIDE-NONE a, decided on 5 December 2026 and recorded in the Cairn store as cairn.apex 66, "No setting aside", and in backpack commits `d06a853cb`, `4cf9a60d1` and `31f02923d`: On hold and Snoozing as package holds are retired, `ki-state: on-hold` and `ki-hold` only warn in the work-package checker, and the hold banner, the hold Stop and `/ki-coordination hold` are gone. A session may still rest, showing `💤 waiting for a message`, which holds no package.

## Boundary

- **In:** the state list, the status entry and views, the banner's headings, counts, release line and scroll, the help text, the README, the manual, the specification and the changelog; reading an old `on-hold` or `ki-hold` with a warning.
- **Out:** the roadmap records' own `ki-hold` mapping, which is a different thing; the Observatory; session rest (💤), which is the session's own state and no package carries it.
- **Follow-up in scope:** the parked count, which the backpack retired from the counts line in `ab4a658d1`: dropped from the banner's counts line and items, the help text, the README, the manual and the command inventory; an old `(parked)` question or `🅿️` item is read, never counted or shown.

## Pull

### Approach

Drop `on-hold` from `workStates` and the hold fields from the status entry and the banner. A retired `ki-state: on-hold` is read as `with-worker`, and a `ki-hold` is never read, each with a warning worded like the checker's.

### Acceptance

- Six states, four views, no hold in `ki/work-status/v2`.
- An old on-hold package is read without failing, with a warning, by `ki work status` and `ki work banner`.
- `bun run test:coverage` passes at 100% and the repository's checks are clean.

### Open questions

None.

### Repositories

tools-ki only.

### Package

ki.tools; cairn.apex 66.

## Review

### Delivered

Delivered at `007487d6` on baseline `3a1521e5`, in three commits: `080ca4db` reserves the id, `0db5dfb1` retires the holds and `007487d6` drops the parked count. Nothing excluded from the boundary.

### Change Summary

- `src/core/work/status.ts`: `on-hold` leaves the states; `retiredHoldNotes` warns; the hold entry field and the on-hold view are gone.
- `src/core/work/package.ts`, `src/commands/work/banner.ts`, `src/commands/work/index.ts`: no hold in the banner; retired state read as With worker.
- Tests, `README.md`, `man/ki.1`, `docs/specs/repository-operations.md` and `CHANGELOG.md`.
- Parked-count follow-up: `src/core/work/package.ts` and `src/commands/work/banner.ts` lose the count, its tags and its line; `README.md`, `man/ki.1`, `man/ki.commands.json`, `CHANGELOG.md` and the banner tests follow. `ki work status` and its v2 JSON never carried it.
- Leftover sweep (cairn.apex 66, 5 December 2026): `src`, `man/ki.1`, `man/ki.commands.json`, `docs/specs`, `docs/guides` and `README.md` searched for On hold, snoozing, parked and set aside. No package On hold wording remained, so no code or manual changed. Kept: the `on-hold` tolerance and its warnings in `src/core/work/status.ts`, the `(parked)` question marker read in `src/core/work/package.ts`, and the roadmap `hold` horizon and `ki-hold`. Other hits, such as hooks set aside by `ki estate converge` and parked backpack payloads, are unrelated.

### Verification

- `vitest run --coverage`: 92 files, 1,453 tests passed, 100% on all four measures. `tsc --noEmit`, `biome check`, `knip`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory check: clean.
- Read-only against the real store: `ki work status --all` and `ki work banner ki.apex --short` read as before, with no hold warning, as no package carries `on-hold` or `ki-hold`.

### Outstanding concerns

- The banner draws no session rest line, so `💤 waiting for a message` has no way in; a flag would be a separate record.
- A retired on-hold package read as With worker shows as stuck after ten minutes, which nudges its move.

### Post-change review

The goal holds: six states, four views, and an old hold read with a warning. Regression risk is low: a store with no hold reads exactly as before.

### Mini recap

`ki work` no longer sets any package aside. Proposed learning: read a retired state as the nearest live one with a warning, so a store can move off it at its own pace.

## Discussion

SETASIDE-NONE a (cairn.apex 66) is the decision this record carries out; the parked-count follow-up was added after the backpack's `ab4a658d1` retired it from the counts line.
