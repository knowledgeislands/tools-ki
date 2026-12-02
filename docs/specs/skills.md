# Skill activation and rubrics — SKILL

This area specifies user and repository skill activation plus public rubric publication; see the [Specifications index](_index.md) for the corpus conventions and registered prefixes.

## Activation scopes

### SKILL-001 — Compatible user activation

`ki skill add` MUST activate portable and runtime-bound skills only for configured agents compatible with the skill.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/skill/skill.test.ts` — `activates portable and runtime-bound skills only for compatible configured agents`.

_Evidence:_ The named CLI contract test is part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### SKILL-002 — Explicit repository activation

`ki repo skill add` MUST declare and project a repository skill only after it has validated the selected repository and the intersection of repository and skill runtimes.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/skill/skill.test.ts` — `intersects repository and skill runtimes before linking or declaring` and `activates a repository skill in every preflighted target`.

_Evidence:_ The named CLI contract test is part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### SKILL-003 — Protected foreign state

`ki skill remove` and `ki repo skill remove` MUST refuse to remove a foreign managed-skill directory.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/skill/skill.test.ts` — `refuses to remove a foreign user skill directory` and `refuses to remove a foreign repository skill directory`.

_Evidence:_ The named CLI contract test is part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### SKILL-004 — Published rubric fidelity

`ki dev skill rubric` MUST render a skill's mechanical and judgment items in sync with its generated on-disk rubric.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/skill/rubric.test.ts` — `renders mechanical and judgment items and reports in sync once written`.

_Evidence:_ The named CLI contract test is part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### SKILL-005 — Attributable publication tree

`ki dev skill rubric` resolves installed backpacks and not the current directory, so it MUST name the resolved publication root in every result, and `--write` MUST publish only when that root and the current directory belong to the same Git working tree, refusing any other tree with both roots named.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/skill/rubric.test.ts` — `names the resolved publication root even when the caller is nowhere near it`, `permits --write from …`, and `refuses --write from …`, which covers a linked worktree of the same repository, an unrelated repository, no repository, an enclosing repository, and an exported `GIT_WORK_TREE`.

_Evidence:_ The named CLI contract tests are part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### SKILL-006 — Generated skill surfaces

`ki dev skill generate` MUST import a skill's `scripts/generate/index.ts`, render its surfaces against the resolved backpack root and name every missing or stale surface, failing until they are written; `--write` MUST publish only those surfaces, keeping an existing file's permission bits, under the development-link and working-tree guard of SKILL-005.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/skill/generate.test.ts` — `reports each missing and stale surface and fails until they are written`, `writes only the surfaces out of step, keeps an existing mode and then reports in sync`, the two `--write` refusals and the generator contract refusals.

_Evidence:_ The named CLI contract tests are part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

## Gaps

No unbuilt candidate behaviour is in scope for this area.
