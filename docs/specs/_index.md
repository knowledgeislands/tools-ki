# Specifications

This corpus records the current observable behaviour of bounded `tools-ki` areas so maintainers can identify the contract and its verification without reconstructing it from source code and tests alone.

## How these specifications fit

Specifications describe what the built CLI does. Decision Records explain why a behaviour was chosen, guides explain how to operate it, and roadmap items record when planned work will happen.

## Reading a requirement

Each numbered requirement states one accepted behaviour using RFC-2119 language, declares its conformance state, and names concrete verification and evidence. The state is `conforming` when the built CLI does what the requirement says, `pending` when the requirement is accepted but not yet built, and `divergent` when the CLI does otherwise; a `pending` requirement normally carries no evidence.

```markdown
### REPO-AUDIT-001 — Example behaviour

The command MUST provide an observable behaviour.

_Conformance:_ conforming

_Verify:_ a named CLI test asserts the behaviour.

_Evidence:_ the named CLI contract test passes.
```

## ID scheme

Each area owns one uppercase prefix. Identifiers use `<PREFIX>-NNN`; serials are zero-padded, sequential and append-only within their area, and never reused. A requirement whose behaviour is removed keeps its ID with its title struck through and a `(deprecated)` note, states what superseded it, and is never renumbered or reused.

## Gaps convention

Candidate behaviour not yet accepted, because it is uncertain or awaits a decision, belongs in an area's unnumbered `## Gaps` section until it is accepted with a concrete verification hook. Accepted but unbuilt behaviour is a `pending` requirement, never a Gap.

## Areas

| File                     | Prefix       | Covers                                                         |
| ------------------------ | ------------ | -------------------------------------------------------------- |
| acquisition.md           | `ACQUIRE`    | Retired acquisition requirements                               |
| agoras.md | `AGORA` | Deprecated Agora selection requirements |
| territories.md | `TERRITORY` | Capital-derived selection and literal filters |
| bootstrap.md             | `BOOT`       | First-time user activation and refresh                         |
| batches.md               | `BATCH`      | Batch execution and immutable completion evidence              |
| cli.md                   | `CLI`        | Root command discovery, version, and failure boundary          |
| development.md           | `DEV`        | Controlled local backpack development                           |
| backpacks.md             | `HARN`       | Verified compatible backpack lifecycle                          |
| kb-search.md             | `KB-SEARCH` | Explicit per-KB derived search, source authentication and bounds |
| management.md            | `MANAGE`     | User inventory, diagnosis, updates, and shell integration      |
| registry.md              | `REGISTRY`   | Explicit repository registration and inventory                 |
| repository-audit.md      | `REPO-AUDIT` | `ki repo audit` selection, results, output, and multi-repo use |
| repository-operations.md | `REPO-OPS`   | Repository targeting, conform, repair, and provider upgrades   |
| skills.md                | `SKILL`      | User and repository skill activation plus rubrics              |
| tokens.md                | `TOKENS`     | Token snapshots: collect, merge, report and snapshot (proposed) |
