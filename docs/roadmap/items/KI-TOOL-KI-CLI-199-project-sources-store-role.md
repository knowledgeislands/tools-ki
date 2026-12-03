---
ki-id: KI-TOOL-KI-CLI-199
ki-area: CLI
title: Project sources store role
ki-kind: deliver
ki-purpose: corrective
ki-project: tools-burndown
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 6185faa4da77d0a4eefda69068374a7fdf60544f
ki-created-at: 2026-12-02T08:37:00Z
ki-updated-at: 2026-12-03T08:06:00Z
---

# KI-TOOL-KI-CLI-199: Project sources store role

## Goal

tools-ki's configuration check lets a project repository declare `store_roles = ["sources"]`, the `sources` role only, so its source-mirror checks apply wherever `sources` is declared.

## Context

cairn.summit's Repository shapes (11) decided STORE-ROLES a (Kris, 2 December 2026): a project repository may declare the `sources` store role, and `ki-repo-kb`'s source-mirror rules apply wherever it is declared (section 4.8). The build of KI-TOOL-KI-CLI-198 found that tools-ki's configuration check still rejects `store_roles` in a project repository.

## Boundary

- **In:** accepting `store_roles = ["sources"]` in a project repository's `.ki.toml`, refusing any other role there, and running the source-mirror checks where `sources` is declared; tests and the manual.
- **Out:** the skill side, `ki-repo` and `ki-repo-kb`, which is step 8 of Repository shapes (11), Loreward's.

## Dependencies / blocks

None. Related to KI-TOOL-KI-CLI-198.

## Review

### Delivered

A project repository may declare `store_roles = ["sources"]` and no other role, as STORE-ROLES a and the backpack's `ki-repo` at `9f9c3a131` set. Baseline `6185faa4da77d0a4eefda69068374a7fdf60544f`; delivered at `19a293e0` on `ferris/shapes-step8-followups`. Excluded: the skill side, and any source-mirror labelling outside Knowledge Base search.

### Change Summary

- `src/core/configuration/declaration.ts`: `declaredKnowledgeBaseStoreRoles` becomes `declaredStoreRoles`; a project with no `store_roles` declares none, `["sources"]` is accepted, and any other project roles, an empty list or a repeat are refused.
- `src/commands/repo/store.ts`, `open.ts`, `repair.ts`, `src/commands/manage/doctor.ts`, `src/core/storage/repository-stores.ts`, `src/core/kb/authority.ts`: follow the rename; a project's sources store is listed, bound, opened, repaired and checked like a Knowledge Base's; `store scan` offers both kinds the declare-or-retire decision, and the unavailable-store warning on open says "repository".
- Tests: `registry.test.ts` (refused project roles), `store.test.ts` (a project lists and binds its sources store and has no notes store), `store-scan.test.ts` (a declared project store is not undeclared), `open.test.ts` (wording).
- `man/ki.1`, `man/ki.commands.json`, `README.md`, `docs/specs/repository-operations.md`, `docs/guides/user/repository-operations.md`, `CHANGELOG.md`.

### Verification

- `bun run test:coverage`: 84 files, 1,348 tests passed; 100% statements, branches, functions and lines.
- `tsc --noEmit`, `biome check src`, `rumdl check .`, `knip`, `depcruise` over `src`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory check: clean.
- The pre-commit and commit-msg hooks ran on every commit.

### Outstanding concerns

- tools-ki's only source-mirror code is the Knowledge Base search labeller, so "running the source-mirror checks where `sources` is declared" means the store checks here; the mirror checks proper are `ki-repo-kb`'s `NOTE-4`, which runs only where that skill is declared.

### Post-change review

The goal holds: the declaration is accepted exactly as the backpack accepts it, and every store command treats a project's sources store as a Knowledge Base's. The scope stayed within the record. Regression risk is low: Knowledge Base roles validate as before, and only the refusal wording for a project changed.

### Mini recap

Delivered the project sources role with tests and documentation; all gates pass. No learning to promote.

## Done

Accepted 3 December 2026 by Kris (TOOLS-ACCEPT-CLI a, REGROUP-BATCH, through Loreward) on the review packet above.

## Discussion

Found by Ferris's (ki.tools) build of KI-TOOL-KI-CLI-198 on 2 December 2026. Adopted and pulled on Loreward's handoff of 2 December 2026, after step 8 landed.
