# Repository registry — REGISTRY

This area specifies explicit repository registration and inventory; see the [Specifications index](_index.md) for the corpus conventions and registered prefixes.

## Explicit repository selection

### REGISTRY-001 — Physical KI-root registration

`ki repo init` MUST initialise one explicit physical Git root and register its complete KI identity, including the required `--capital` territory Capital. When the Capital is the repository itself, it MUST also declare `territory_name` and `territory_members` under `[skills.ki-repo]`, with the title as the name and the repository as the only member.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/registry/registry.test.ts` — `initializes one explicit physical Git root and registers its complete KI identity`.

_Evidence:_ The named CLI contract test is part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### REGISTRY-002 — Validated registration boundary

`ki repo init` MUST reject non-Git targets and invalid or incomplete explicit identity metadata, including a missing or non-canonical `--capital`, before writing registry state.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/registry/registry.test.ts` — `refuses non-Git targets and invalid or incomplete explicit identity metadata before writing`.

_Evidence:_ The named CLI contract test is part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### REGISTRY-003 — Deterministic local inventory

`ki registry list` MUST present registered repositories as a newline-delimited absolute-path stream.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/registry/registry.test.ts` — `lists registered repositories as a newline-delimited absolute-path stream`.

_Evidence:_ The named CLI contract test is part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### REGISTRY-004 — Registered-estate selector

`ki registry --estate add` MUST resolve the registered estate; `--territory <handle>` MUST resolve the Capital's membership, accepting a declared [territory alias](territories.md#territory-007--territory-aliases) as its handle; `--principals` MUST resolve the registered territory Capitals. Repeated literal `--filter <prefix>` values MUST narrow the selected basenames before root validation. `list` and `remove` MUST reject selectors they cannot apply, and removal MUST retain its exactly-one key or path contract.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/registry/registry.test.ts` — `lists registered repositories as a newline-delimited absolute-path stream`; `src/tests/cli/territory/principals.test.ts` — principals registry selection and rejection.

_Evidence:_ The named CLI contract test is part of the passing `bun run test:coverage` gate, which enforces 100% coverage across statements, branches, functions, and lines.

### REGISTRY-005 — Path-free machine inventory

`ki registry list --format json` MUST emit schema `ki/registry/v1` with canonical repository identity and declared metadata, including `repoType` as `project` or `kb` for an available repository and `null` for an unavailable one. It MUST NOT expose local paths and MUST return non-zero when any registered repository is unavailable. The `repoType` field is an additive part of the prerelease `ki/registry/v1` contract, following the `ki/roadmap/v1` projection precedent in `REPO-OPS-017`.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/registry/registry.test.ts` — `projects registered declaration metadata without exposing local paths`.

_Evidence:_ The named registry contract test is part of the passing `bun run test:coverage` gate.

### REGISTRY-006 — Exact transactional removal

`ki registry remove` MUST remove exactly one entry selected by registry key or one `--repo` path, MUST reject bulk selectors, and MUST preserve registry state when validation or publication fails.

_Conformance:_ conforming

_Verify:_ `src/tests/cli/registry/registry.test.ts` — `removes one complete stale registry entry by key dry-run transactional publication`, `removes exact live stale registry paths retains empty valid registry`, and `requires exactly one key path rejects bulk or unknown registry removal selectors`.

_Evidence:_ The named registry contract tests are part of the passing `bun run test:coverage` gate.

### REGISTRY-007 — Local-only repositories

`ki registry add --local-only` MUST register exactly one repository that has no Git remote, recording `local_only = true` with no GitHub identity in the machine-local registry only, and MUST refuse a repository that has a remote. Checks that assume a remote MUST skip a local-only entry, and `ki` MUST NOT add a remote to it or publish it.

_Conformance:_ pending

_Verify:_ manual check in a scratch state directory; no automated test while test-suite runs are stopped (KI-TOOL-KI-CLI-219).

## Gaps

No unbuilt candidate behaviour is in scope for this area.
