---
ki-id: KI-TOOL-KI-CLI-191
ki-area: CLI
title: Shared store role
ki-kind: deliver
ki-purpose: capability
ki-project: tools-burndown
ki-component: repo
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-horizon: next
ki-status: awaiting-review
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 9164670e13a7f78ec22f67da118d73bbd73184ef
ki-created-at: 2026-11-26T02:47:03Z
ki-updated-at: 2026-12-03T07:40:00Z
---

# KI-TOOL-KI-CLI-191: Shared store role

## Goal

A Knowledge Base principal may declare a `shared` store role in its `.ki.toml`, `store_roles = ["notes", "shared", "sources"]` under `[skills.ki-repo]`, naming a partial knowledge base it hosts.

## Context

Kris decided on 26 November 2026 that hnr-shared is declared only in hnr-principal, as its shared store, with nothing KI in hnr-shared itself (PART-HOME, in ki.guilds' [Partial knowledge base (60)](https://github.com/krisb/ki-cairn-store/blob/4f796b395adf179ecb547738760cacd859de4705/work/ki/ki.guilds/60-partial-knowledge-base.change.md), step 2). That change sets tools-ki's whole part: `declaredKnowledgeBaseStoreRoles` in `src/core/configuration/declaration.ts` accepts `shared`, and nothing else in `ki` changes. At tools-ki a678f82a it accepts only `notes`, `sources` and `legacy`. Loreward relayed the ask on 26 November 2026 (PART-HOME-SHARED, [ki.tools at f776febe](https://github.com/krisb/ki-cairn-store/blob/f776febe4b3dd61ee3730748dc3d9767614e0ab3/work/ki/ki.tools/_index.md)). Captured at `next` from the ki.tools reset map ([4.4](https://github.com/krisb/ki-cairn-store/blob/d28c5faeca6ddcf069354dea49e8a645a37d7efb/work/ki/ki.tools/13-reset-map.change.md#44-now-and-held), N6).

## Boundary

- **In:** `shared` accepted as a store role, its type and its error message, with tests.
- **Out:** following links into the shared store, which the backpack's `ki-repo-kb` walkers do, read only and capped at WARN; the skills' text, which Gilder writes once Kris approves ki.guilds' model.

## Current state

Captured as a draft on 26 November 2026 from the ki.tools reset map; not shaped or planned. At a678f82a `KnowledgeBaseStoreRole` is `'notes' | 'sources' | 'legacy'`, and `declaredKnowledgeBaseStoreRoles` rejects any other role.

## Steps

- [ ] Plan to Ready under `ki-work plan`.

## Files touched

Expected: `src/core/configuration/declaration.ts`, its tests, the changelog and this record.

## Verify

`bun run test:coverage` at the 100% thresholds and the repository's full checks; a Knowledge Base declaration with `store_roles = ["notes", "shared", "sources"]` is accepted, and `shared` on a project repository is still refused.

## Dependencies / blocks

The backpack's `ki-repo` configuration standard defines the `shared` role when ki.guilds' change 60 lands; this record follows the same definition. hnr-principal declares the role only once both have landed.

## Documentation impact

### Decision Records

None; the decision is Kris's PART-HOME, homed in the backpack's `ki-repo` standard when ki.guilds' change 60 lands.

### Specifications

None.

### Guides

None in tools-ki; the configuration standard is the backpack's.

### Roadmap

This record only.

## Review

### Delivered

Done at Gilder's request on 3 December 2026, for ki.guilds change 60 step 3, so that hnr-principal can declare its shared store. A Knowledge Base may now declare `shared` in `[skills.ki-repo] store_roles`, as the backpack's `ki-repo` KIND-1 accepts it at ki-agent-backpack `9da5df542`: a role word, never a path, valid only for a Knowledge Base, and refused elsewhere with a message naming it a Knowledge Base's. Every consumer of the declared roles treats it as reached through the host's own links, so it is never resolved as a path and nothing is created, bound or repaired for it. Excluded, as the Boundary sets: following links into the shared store, and the skills' text. Baseline `9164670e13a7f78ec22f67da118d73bbd73184ef` (`origin/main`); the result is the `feat(repo)` commit that lands this record on `main`.

### Change Summary

- `src/core/configuration/declaration.ts`: `KnowledgeBaseStoreRole` gains `shared`; `declaredStoreRoles` accepts it for a Knowledge Base and still refuses any other value, a path included, with `store_roles may contain only notes, shared, sources, or legacy`; a project repository's refusal now reads `notes, shared and legacy are a Knowledge Base's`.
- `src/core/storage/local-stores.ts` and `repository-stores.ts`: `ExternalStoreRole`, the roles ki binds, excludes `shared`, and `externalStoreRoles` drops it, so `ki repo open`, `ki repo repair` and `ki doctor` neither open, register, warn on nor check it. The store inventory reports it `state: unbound`, `availability: linked`.
- `src/commands/repo/store.ts`: `store list` shows `shared: unbound (linked by the host; ki binds no path)`, with no warning or fix; `store create`, `bind`, `unbind` and `absent` refuse it with exit 2; the role argument help names the roles each accepts.
- Tests in `src/tests/cli/registry/registry.test.ts` (refusal in a project, a path, a repeat, `shared` without `notes`), `repo/store.test.ts`, `repo/open.test.ts`, `repo/repair.test.ts` and `manage/doctor.test.ts`.
- Docs: `man/ki.1` and the regenerated `man/ki.commands.json`, `README.md`, the user guide `docs/guides/user/repository-operations.md`, REPO-OPS-018 and REPO-OPS-019 in `docs/specs/repository-operations.md`, and `CHANGELOG.md`.
- Decisions taken within the brief: `store list` keeps listing every declared role, as REPO-OPS-018 requires, so `shared` appears under a new additive `availability` value, `linked`, in `ki/repository-stores/v1`; its `state` stays `unbound`. The Documentation impact expected no specification change; REPO-OPS-018 and REPO-OPS-019 were amended to stay true.

### Verification

In the worktree at the change: `bunx biome check .` clean, with two informational notices that predate it; `bunx tsc --noEmit` clean; `bunx vitest run --coverage` 84 files and 1379 tests passed at 100% statements, branches, functions and lines; `mandoc -T lint man/ki.1` clean; `bun scripts/generate-command-inventory.ts` reports the inventory current; `bun run build` compiled `dist/ki`. The installed `ki` was not run against any live repository, the `ki` tools being held off.

### Outstanding concerns

- `linked` is a new `availability` value in the versioned `ki/repository-stores/v1` contract. The one known reader, the legacy observatory in apps-cairn.local, reads `role` as text and `state` strictly, and `state` stays `unbound`, so it is unaffected; a stricter reader of `availability` would need it.
- This record still carries the pre-standard sections Current state, Steps, Files touched, Verify, Dependencies / blocks and Documentation impact, which the roadmap checker warns on (EXEC-6); they are left as captured.

### Post-change review

The goal is met: a Knowledge Base declaration with `store_roles = ["notes", "shared", "sources"]` is accepted, and `shared` on a project repository is still refused. The scope stays inside the Boundary, adding only what keeps the role from being treated as a bindable path in the four commands. Regression risk is low: existing roles behave as before, every existing test passes unchanged, and coverage holds at 100%. Ready for acceptance; hnr-principal may declare the role once this release reaches its machines.

### Mini recap

tools-ki accepts the `shared` store role exactly as KIND-1 does and treats it as linked by the host everywhere, with the gate green at full coverage. The one concern is the additive `linked` value in the store-list JSON. Learning to route: none beyond this record.

## Discussion

Open question moved here from ki.tools' Tool adoptions (14) when ki.tools was regrouped for delivery on 3 December 2026; it waits on this record until the work is picked up, and it is the owner's to answer.

**CLI191-LAND: build the `shared` store role?**

- **Context.** PART-HOME (26 November) declares hnr-shared only in hnr-principal, as its shared store; tools-ki's whole part is accepting `shared` in `declaredKnowledgeBaseStoreRoles`.
- **Query.** Adopt KI-TOOL-KI-CLI-191 and build it, landing on your yes with a diff summary?
- **Options.**
  - a) (recommended, confidence high - one accepted value, which Kris's PART-HOME decision needs) Yes, after CLI-186.
  - b) Not yet.

Benefit: medium · Cascade: contained · Confidence: high · Waits on: Kris turning the `ki` tools back on

**Answered 3 December 2026: built.** Gilder's handoff for ki.guilds change 60 step 3 asked for it, and the backpack's `ki-repo` KIND-1, at ki-agent-backpack `9da5df542`, already accepts `shared` for a Knowledge Base, so tools-ki was the one place still refusing it. It was built ahead of KI-TOOL-KI-CLI-186, which touches territory reading, not store roles, and only the repository's own gate ran; the installed `ki` stays held off.
