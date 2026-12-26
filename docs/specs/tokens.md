# Token snapshots — TOKENS

This area specifies `ki tokens`, the command group that collects, merges and reports one estate's token use as a token snapshot; see the [Specifications index](_index.md) for corpus conventions and registered prefixes.

**Status: built, awaiting review.** Built under KI-TOOL-KI-CLI-206 for cairn.summit's Token economics step 10, with these settled: seats followed as that record's follow-up (TOKENS-019 to TOKENS-021), each model call under the seat its bot held when it was made, `changes` is left for the SNAPSHOT mode to fill, catch-all agent classes are labelled with their machine when merged, and the report leaves out the findings and recommendations headings. Every requirement is `conforming` over synthetic fixture logs. The real-machine run on sol, against its own session logs, is clean, as TOKENS-008 notes; the run on terra, and `merge` over the two machines' files, are still to do. This area is settled when terra's run is reported and the owner accepts the record.

`ki-env-tokenomics`' [snapshot standard](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/environment/ki-env-tokenomics/references/standard-snapshot.md) owns the method: the window, the components and cost weights, the measures and their definitions (fixed reload, cold wake, NO_REPLY wake), the breakdowns, the privacy rule, the folder layout and the data format, `token-economics/1` (proposed, at ki-agent-backpack `0edfd0e2d1aee92069072ff3f0e96c5b126dd7a1`). This area cites that standard and does not restate it; `§` references below are to its sections. Where this area and the standard differ, the standard wins and the command is corrected. The Python scripts in the Cairn store's `data/token-economics/20261202-baseline/`, `collect.py` and `render.py`, are the reference the command ports, for the computations the standard leaves open.

## Method and format

### TOKENS-001 — The standard's method, applied exactly

Every `ki tokens` subcommand MUST apply the snapshot standard's window (§4.2), components and cost weights (§4.3), measures (§4.4), breakdowns (§4.5), folder layout (§4.6) and data format (§4.7) as that standard states them, and MUST NOT add a measure, weight or field of its own to a data file.

_Conformance:_ conforming

_Verify:_ CLI tests in `src/tests/cli/tokens/` run `collect`, `merge` and `report` over fixture Claude Code and Codex logs with hand-computed figures and assert each figure and each field against the standard.

_Evidence:_ `src/tests/cli/tokens/collect.test.ts` — `writes one machine's totals with the standard's fields and hand-computed figures`; `src/tests/cli/tokens/merge.test.ts` and `src/tests/cli/tokens/report.test.ts` — `draws the standard's tables and the change since the previous snapshot, with no findings`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-002 — Format version, weights and method recorded

Every data file the command writes MUST carry `schema` as `"token-economics/1"`, `weights` as §4.3's weights, and `method` as one string naming the command and its version, `"ki tokens <version>"`, where `<version>` is the running `ki` release.

_Conformance:_ conforming

_Verify:_ a CLI test asserts `schema`, `weights` and `method` in `collect`, `merge` and `snapshot --write` output, with `<version>` equal to `ki --version`.

_Evidence:_ `collect.test.ts` — `writes one machine's totals with the standard's fields and hand-computed figures`; `merge.test.ts` — `combines machines' files, keeping catch-all classes apart by machine and the ten heaviest sessions`; `snapshot.test.ts` — `writes both files into the store's working tree uncommitted, and refuses an existing stem`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-003 — Unknown format refused

A subcommand that reads a data file MUST stop with a non-zero exit and an error naming the file and its `schema` when that `schema` is absent or is a version the command does not know, rather than guessing (§4.7).

_Conformance:_ conforming

_Verify:_ CLI tests feed `merge` and `report` a file with `schema: "token-economics/2"` and one with no `schema`.

_Evidence:_ `merge.test.ts` — `stops on a data file in an unknown format, or none, naming the file and its schema`, which also names the first missing or mistyped field of an incomplete file; `report.test.ts` — `stops on a data file or its previous snapshot in an unknown format` and `stops with an error, not a crash, on a data file whose agents are incomplete`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-004 — No findings

The command MUST NOT write headline findings or recommendations, or route anything to an owner; reading the figures into findings stays with `ki-env-tokenomics`' SNAPSHOT mode (§4.9).

_Conformance:_ conforming

_Verify:_ inspect `report` and `snapshot --write` output: the Headline findings and Recommendations sections are absent or empty.

_Evidence:_ `report.test.ts` — `draws the standard's tables and the change since the previous snapshot, with no findings`; `snapshot.test.ts` — `writes both files into the store's working tree uncommitted, and refuses an existing stem`: neither heading is written. They pass in the `bun run test:coverage` gate, at 100% coverage.

## Authority and privacy

### TOKENS-005 — Read-only collection

`collect` MUST open session logs for reading only and MUST change nothing on the machine; its only output is standard output or the one file named by `--output`.

_Conformance:_ conforming

_Verify:_ a CLI test snapshots the fixture log tree's contents and modification times before and after `collect` and asserts them unchanged.

_Evidence:_ `collect.test.ts` — `changes nothing in the logs it reads`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-006 — Totals only

The command's output MUST NOT hold message text, prompts, tool input or output, file paths from the machine, or secrets. A session MUST appear only by a short prefix of its identifier, an agent by its slug, and a machine or account by its estate name (§4.1). A reader MAY read a message's opening to classify its wake, or an answer to compare it with the quiet ending, and MUST keep only the result.

_Conformance:_ conforming

_Verify:_ a CLI test plants marker strings in fixture message text, tool input and output, and asserts that no output contains a marker or a fixture path.

_Evidence:_ `collect.test.ts` — `keeps no message text, tool input or output, or path from the machine`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-007 — Each machine collects its own

A subcommand MUST NOT read another machine's logs or reach across machines. Another machine's totals MUST come in only as a file passed to `merge` or `snapshot`, collected on that machine by its own `ki tokens collect`.

_Conformance:_ conforming

_Verify:_ inspection of `src/core/tokens/`: the readers take only local paths, and no network or remote-shell capability is injected.

_Evidence:_ inspection of `src/core/tokens/`: `readClaudeCode` and `readCodex` take only the local home folder, and nothing there opens a network or remote shell; the seat sources are this rig's own file in the store and this machine's launch records, and the live login is asked of the local Claude Swap through an injected port, as the Beacon asks it, only where the rig records no switch (TOKENS-019); other machines arrive only as files, in `merge.test.ts` and `snapshot.test.ts`, which pass in the `bun run test:coverage` gate.

## Collect

### TOKENS-008 — One machine's totals file

`ki tokens collect` MUST write one machine's totals for the window as a data file in §4.7's format holding `schema`, `taken`, `method`, `window`, `weights` and that machine's entries under `machines`, `bots`, `top_sessions`, `codex` and `accounts`. The machine MUST be named by `--machine`, otherwise by the rig's name in its Cairn configuration, otherwise by the host name.

_Conformance:_ conforming

_Verify:_ a CLI test runs `collect --machine terra` over fixture logs and asserts the file's fields and machine name.

_Evidence:_ `collect.test.ts` — `writes one machine's totals with the standard's fields and hand-computed figures` and `defaults the window to end now, and the machine to the rig, then the host name`. They pass in the `bun run test:coverage` gate, at 100% coverage. On sol, against its own session logs, `collect`, `merge` over its one file, `report` and a `snapshot` preview ran clean: the data file held only counts, totals, medians, call times, model names, agent slugs and eight-character session prefixes, with no message text, path or secret, and every figure it shares with the baseline `collect.py`, run over the same window, was equal. The run on terra, and `merge` over sol's and terra's files, that KI-TOOL-KI-CLI-206's acceptance asks for are still to do.

### TOKENS-009 — The window

The window MUST be §4.2's seven days ending at `--end`, a UTC time; when `--end` is absent, `snapshot` given other machines' files MUST end it where those files end, and otherwise it ends at the time collection starts. No option changes its length. Log files last modified before the window starts MUST be skipped.

_Conformance:_ conforming

_Verify:_ CLI tests place calls and wakes either side of both window edges, and a file last modified before the start, and assert what is counted.

_Evidence:_ `collect.test.ts` — `counts calls and wakes inside the window only, and skips files last modified before it` and `defaults the window to end now, and the machine to the rig, then the host name`; `snapshot.test.ts` — `ends the window where the other machines' files end when no --end is given, as the README runs it`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-010 — Claude Code reader

The Claude Code reader in `src/core/tokens/` MUST read main chats from `~/.claude/projects/<project>/<session>.jsonl` and subagent work from `~/.claude/projects/<project>/<session>/subagents/**/*.jsonl`, and MUST take each billed call once, by message identifier, with each component the largest that identifier's entries record, skipping `<synthetic>` calls and calls with no usage. It MUST take `i`, `cc`, `cr` and `o` from `input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens` and `output_tokens`, and count a compaction for each `compact_boundary` system entry in the window. It MUST also count each subagent run's calls into `runs.<job>.<model>` (§4.4, §4.7), taking each call's model from its own message and from the run's `agent-<id>.meta.json` only where the message names none, setting the job from the meta's agent type and description by one keyword function, and keeping the class only, never the description.

_Conformance:_ conforming

_Verify:_ CLI tests over fixture logs with streamed duplicate entries, a synthetic call, a zero-usage call, nested subagent folders and compaction boundaries.

_Evidence:_ `collect.test.ts` — `writes one machine's totals with the standard's fields and hand-computed figures` and `passes over lines that are not JSON objects, and warns of log files it cannot read or find`; `report.test.ts` — `reports a nested subagent folder under its session`; `parity.test.ts` — `agrees on every figure both produce over the same logs`; `runs.test.ts` — the classifier and the per-model attribution. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-011 — Codex reader

The Codex reader in `src/core/tokens/` MUST read `~/.codex/sessions/**/*.jsonl`, take each session's model from its `turn_context` entries, and count each `token_count` event's `last_token_usage` as one call, skipping an event whose `total_token_usage` repeats the one before it; cached input MUST be `cr`, fresh input `i` MUST be input less cached input, and `cc` MUST be 0 (§4.7).

_Conformance:_ conforming

_Verify:_ CLI tests over fixture Codex logs with a repeated total, cached input and a model change.

_Evidence:_ `collect.test.ts` — `writes one machine's totals with the standard's fields and hand-computed figures`; `parity.test.ts` — `agrees on every figure both produce over the same logs`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-012 — Orca wake markers as a separate adapter

Naming an agent from an Orca bot's home folder and classifying a wake's opening into §4.7's wake kinds by Orca's markers MUST live in one Orca adapter in `src/core/tokens/`, apart from the two log readers. Where no adapter recognises the host, the command MUST report by session and record no wakes, as §4.4 sets.

_Conformance:_ conforming

_Verify:_ CLI tests that run `collect` over each marker the baseline scripts recognise and each of Orca's folder classes, and over logs with no Orca bot folders.

_Evidence:_ `orca.test.ts` — `ki tokens collect with the Orca adapter`; `report.test.ts` — `reports by session where no wakes are recorded and no other runtime ran`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-013 — Baseline parity where the standard is silent

Where the standard leaves a computation open, the command MUST compute it as the baseline scripts do: a median is the middle value or the mean of the two middle values; `ctx_p90` is the value at index ⌊0.9 n⌋ of the sorted contexts; a session's first-turn context counts only when its first call falls in the window; main-chat calls before any prompt form one wake of kind `other`; and a compaction artefact's injected prompt starts no wake.

_Conformance:_ conforming

_Verify:_ a parity test runs `collect` and the baseline's `collect.py` over the same fixture logs and asserts equal figures for every field both carry.

_Evidence:_ `parity.test.ts` — `the vendored script is the baseline unchanged` and `agrees on every figure both produce over the same logs`, running the baseline's `collect.py`, vendored byte for byte, with `python3 -I`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-019 — Each model call under the seat its bot held then

`collect` MUST attribute each Claude Code model call counted in the window, a main chat's or a subagent's, to the seat by account alias its bot held when the call was made, under §4.7's Seats rule, so one session may span several seats. It MUST take the seat from these sources, in order:

1. the latest seat round at or before the call in this rig's own `data/account-switching/<machine>.jsonl` in the Cairn store, a line with `"kind": "seats"` whose `seats` names the agent's slug, where that file records a round at or after the call; a call after the last round recorded is not covered, since a later round may not be in the store yet, which is so of the current day's calls while the store is committed daily;
2. the bot's latest seat-launch record on this machine at or before the call, exact from its launch onward: `$XDG_STATE_HOME/ki/cairn/seat-launch/<slug>.json`, the bot's latest launch, and `pids/<slug>.<pid>.json`, one for each process still running, in `cairn/seat-launch/v1`, naming the bot by its slug;
3. the rig's account at the call from the same file's switch lines, those with no `kind`: the latest switch's `to` at or before it, or, before the first switch, that switch's `from`;
4. only where the file records no switch at all, the live login, read as the Beacon reads it, the active account's alias in Claude Swap's `cswap list --json`;

and otherwise MUST count the call under `unknown`. A launch record in force at a call that a round covers does not move the call; where it names another seat than the round, the call is counted as a disagreement (TOKENS-021). The store MUST be found by `--store`, then `MCP_CAIRN_STORE`, then the rig's Cairn configuration; with none, the sources it holds are absent. Only aliases, slugs and times MUST be read from these sources, and a value holding `@` or a space MUST NOT be taken as an alias or a slug.

_Conformance:_ conforming

_Verify:_ CLI tests over a fixture store, fixture launch records and a stubbed Claude Swap, with calls either side of each round, launch and switch.

_Evidence:_ `seats.test.ts` — `counts each call under the seat its bot held then, from the rounds, then the launch records past the last round`, which covers one session spanning two seats across a round, a call before the window counted nowhere, a subagent's call, calls after the last round placed by the rig's account before any launch, then by a running process's launch record, then by the latest launch, a bot no round names placed by its launch record, a call at the last round's time, a launch record that disagrees with the round, a class no round names, and a switch's `from` before the first switch; and `falls back to the switches, then the live login, then unknown, passing over records it cannot read`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-020 — The seat fields

`collect` MUST write `accounts.<alias>` as §5.1's `{total, bots}`: each seat's token block summed over the calls attributed to it, and the sorted slugs of the agents that drew on it, so the accounts add up to the agents' total; and MUST write `bots.<slug>.account`, after `machine`, as §5.1 sets it: the seat holding most of that agent's weighted tokens in the window, a tie going to the first alias in alphabetical order. An agent with no call in the window has no `account`. A reader MUST treat both as optional, and MUST stop, naming the field, where either is present and not in the format.

_Conformance:_ conforming

_Verify:_ CLI tests assert both fields' values and places, the accounts' sum against the agents' total, the tie-break, and the refusal of a malformed field.

_Evidence:_ `seats.test.ts` — all three tests, the second with an even split between two seats; `collect.test.ts` — `writes one machine's totals with the standard's fields and hand-computed figures`; `snapshot.test.ts` — `writes both files into the store's working tree uncommitted, and refuses an existing stem`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-021 — Seat gaps stated

Where a seat round and the bot's seat-launch record in force at a call name different seats, or a call is counted under `unknown`, `collect` and `snapshot` MUST warn of how many model calls, in how many sessions, and `snapshot` MUST state each as a gap in the report.

_Conformance:_ conforming

_Verify:_ CLI tests assert the warnings for a disagreement and for unknown calls.

_Evidence:_ `seats.test.ts` — `counts each call under the seat its bot held then, from the rounds, then the launch records past the last round` and `falls back to the switches, then the live login, then unknown, passing over records it cannot read`. They pass in the `bun run test:coverage` gate, at 100% coverage.

## Merge

### TOKENS-014 — Merge per-machine files

`ki tokens merge <file>...` MUST combine per-machine totals files into one data file whose `machines`, `bots`, `top_sessions` and `codex` hold every input machine's entries, with `top_sessions` the ten heaviest across all machines, and whose `accounts` sum each seat's tokens across the inputs, naming each agent by its merged label, where every input carries `accounts`; where one does not, the merged file has none, since the sums would not reach the estate's total. It MUST stop with a non-zero exit when two inputs name the same machine, when their windows or weights differ, or when one agent's slug appears on two machines and no merge rule for it is set.

_Conformance:_ conforming

_Verify:_ CLI tests merge two fixture machines' files and assert the union, the ten heaviest sessions, and each refusal.

_Evidence:_ `merge.test.ts` — `combines machines' files, keeping catch-all classes apart by machine and the ten heaviest sessions`, `refuses a machine twice, another window, other weights and one agent on two machines`, whose window refusal names the `--end` to collect again with, and `compares windows and weights by their values, whatever order their keys are written in`; `seats.test.ts` — `attributes each rig's sessions from its own record, and merge sums the accounts`. They pass in the `bun run test:coverage` gate, at 100% coverage.

## Report

### TOKENS-015 — Tables from the data file alone

`ki tokens report <data file>` MUST draw §4.5's eight tables from the data file alone, working out the derived figures §4.7 lists rather than reading them from a file, and labelling weighted figures `~`. Table 8 MUST carry a caption saying it covers Claude Code background runs only, with Codex runs not included, and that a run's job is a keyword heuristic; and where the previous snapshot has no `runs` field, it MUST show a dash, never a zero, for the change and share-change cells.

_Conformance:_ conforming

_Verify:_ a CLI test renders a fixture data file and compares the Markdown tables with expected output.

_Evidence:_ `report.test.ts` — `draws the standard's tables and the change since the previous snapshot, with no findings`, an inline snapshot of the whole report, `runs.test.ts` — table 8 with its change since the previous snapshot, and its dashes where the previous snapshot has no `runs`, and `counts a kind of wake it does not know under Other, so the wake tables agree, and shows no -0.0`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-016 — Change since the last snapshot

When the data file names a `previous` snapshot found in the same folder, `report` MUST open with the change since it, from `changes` and the deltas between the two data files; when `previous` is `null` it MUST say there is no earlier snapshot.

_Conformance:_ conforming

_Verify:_ CLI tests render a fixture pair of snapshots and a first snapshot.

_Evidence:_ `report.test.ts` — `draws the standard's tables and the change since the previous snapshot, with no findings` and `says there is no earlier snapshot, or that the one named is not in the folder`. They pass in the `bun run test:coverage` gate, at 100% coverage.

## Snapshot

### TOKENS-017 — Preview by default

`ki tokens snapshot` MUST collect this machine, merge it with any other machines' files given to it, name the stem under §4.6 from the window's UTC end day and `--kind` (`weekly`, `asked` or `baseline`), find the previous snapshot's stem, and print the destination paths and the report, writing nothing.

_Conformance:_ conforming

_Verify:_ a CLI test runs `snapshot` against a fixture store and asserts its output and that the store is unchanged.

_Evidence:_ `snapshot.test.ts` — `previews the stem, the paths and the report, writing nothing`, which takes the previous snapshot by time and passes over one whose times do not parse, and `states the logs this machine could not read as a gap in the report`. They pass in the `bun run test:coverage` gate, at 100% coverage.

### TOKENS-018 — Write without committing

`ki tokens snapshot --write` MUST write `<stem>.json` and `<stem>.md` into the token-economics folder of the Cairn store's working tree, found by `--store`, then `MCP_CAIRN_STORE`, then the rig's Cairn configuration, and MUST NOT stage, commit or push. It MUST refuse a store that is not a Git working tree, MUST refuse to overwrite an existing stem, and MUST leave neither file behind when one cannot be written.

_Conformance:_ conforming

_Verify:_ a CLI test against a fixture Git store asserts the two new untracked files, an unchanged index and `HEAD`, and the refusal on a second run.

_Evidence:_ `snapshot.test.ts` — `writes both files into the store's working tree uncommitted, and refuses an existing stem`, `takes the store from the rig's Cairn configuration, makes its folder, and names the kind in the stem` and `refuses a stem kept as a baseline folder, an unknown kind, and no store`, `writes only into a store that exists as a Git working tree of its own` and `leaves nothing behind when the second file cannot be written`. They pass in the `bun run test:coverage` gate, at 100% coverage.

## Gaps

- **Seat disagreements:** §4.7 reads the seat rounds before the seat-launch records and says nothing of a launch record in force that names another seat than the round, so the command keeps the round's seat and states such calls as a gap (TOKENS-021).
- **Seat history:** §4.7 names the estate's seat history beside its seat-launch records; this machine keeps only each bot's latest launch and its running processes' launches, so a call after the last round that an earlier, ended launch covered falls to the latest of those at or before it, or to the rig's account.
- **Memory lines:** whether `collect` counts an Orca bot's memory-index lines into the optional `memory_lines`.
- **Unreadable logs on another machine:** `token-economics/1` has no field for log files a machine could not read, so `snapshot` states only its own machine's as a gap in the report; another machine's are warned of when it runs `collect`, and carrying them in the data file waits on the format.
- **Previous snapshot across formats:** the first snapshot, `20261202-baseline`, predates `token-economics/1`, so `snapshot` passes over it with a warning and the first weekly reports no earlier snapshot until the baseline's data file is converted to the format.
