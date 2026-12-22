---
ki-id: KI-TOOL-KI-CLI-216
ki-area: CLI
title: Conform blocks per proposal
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
ki-baseline-ref: 7ab43ec8aa96dbd3180f8e5c4db20dd5d8d12e6f
ki-created-at: 2026-12-06T04:50:00Z
ki-updated-at: 2026-12-22T15:30:00Z
---

# KI-TOOL-KI-CLI-216: Conform blocks per proposal

## Goal

`ki repo conform` stops withholding every repair of a skill while any one of that skill's audit items fails. A failure blocks a write only when it belongs to another skill that the write's group joins by a declared dependency or a shared target. A failing item with no conform action is reported as remaining while the other repairs land, and the exit code stays 1 while any failure remains.

## Context

- Case: `knowledgeislands/apps-knowledgeislands.info` at `20f7cf8~1` with `ki-repo-packages` declared. Conform proposed writes to `package.json` and `turbo.json` for CONSUMER-1, 2 and 3, withheld both because CONSUMER-5, which has no conform action, failed, and exited 1 with nothing fixed.
- `groupConformPublication` in `src/core/runtime/publication.ts` marked a group blocked when any entry had a fail finding, and the groups are per skill. 27148ee5 ("Publish independent conform repairs") introduced it with no message body; its aim, from its code comments, was that publishing one side of a dependency or shared target alone would split one transaction or invalidate the other side's audit evidence.
- A conform result's findings exclude every item that was repaired, which is reported as fixable, so a remaining failure of the same skill has no repair of its own to leave failing.
- The rubric has no item-level dependency. The skill-level `dependsOn` and shared write targets already join skills into groups, and keep the hazard.

## Boundary

- **In:** the blocking rule in `publication.ts`, its tests and a CHANGELOG line.
- **Out:** an item-level dependency declaration, which no skill needs yet.

## Pull

### Approach

Count a group's failure as blocking only when it comes from an entry other than one that holds a proposal.

### Acceptance

- A skill with a fixable and an unfixable failing item has the fix applied, the unfixable reported, and exit 1.
- A failure in a dependency or shared-target skill still withholds the group.
- Coverage stays at 100% and the full gate is clean.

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

Delivered at `f807cf5a` on baseline `a93535be`, released in v0.20.0, within the boundary; nothing excluded. The delivery is recorded in `CHANGELOG.md`'s Pre-1.0 baseline (`ki repo conform` withholds a repair only for a failure in another skill that shares its group).

### Change Summary

- `src/core/runtime/publication.ts`: `groupConformPublication` blocks a group only for a failure in another skill joined by a declared dependency or shared write target.
- `src/tests/cli/repo/conform-writes.test.ts` and `CHANGELOG.md`.

### Verification

`bun run test` (Vitest) on `main` at `ad3f97b3`, 22 December 2026: 110 files, 1,871 tests passed; `ki repo audit` passes.

### Outstanding concerns

None.

### Post-change review

The goal holds: a skill's independent repairs land while an unrelated item of the same skill fails, and the exit code stays 1 while any failure remains. Regression risk is low; the dependency and shared-target hazard is still guarded. Ready for acceptance.

### Mini recap

Conform blocks repairs per proposal, released in v0.20.0, with the gate clean. Proposed learning: block on the dependency that makes a hazard, not on the unit that groups it.

## Discussion

Ready for implementation: the rubric has no item-level dependency, so the rule keeps the skill-level group blocking and asks no skill to declare anything new.
