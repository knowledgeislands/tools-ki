---
ki-id: KI-TOOL-KI-CLI-206
ki-area: CLI
title: Tokens command group
ki-kind: deliver
ki-purpose: capability
ki-project: tools-burndown
ki-priority: medium
ki-size: l
ki-assignee: work/ki.tools
ki-horizon: now
ki-status: awaiting-review
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: f118b96fb75409832e75228d3a7485552049992a
ki-created-at: 2026-12-04T08:10:56Z
ki-updated-at: 2026-12-04T19:45:00Z
---

# KI-TOOL-KI-CLI-206: Tokens command group

## Goal

`ki tokens` takes the estate's weekly token snapshot under `ki-env-tokenomics`' method, in place of the Python scripts in the Cairn store: each machine collects its own totals, the totals are merged and reported, and a dated snapshot is previewed or written into the store's working tree for its keeper to commit.

## Context

Kris set step 10 of cairn.summit's Token economics on 3 December 2026: make the snapshot portable, its method into a skill and its scripts into a `ki` command. Gilder landed the skill side as `ki-env-tokenomics`' SNAPSHOT mode, its method in the [snapshot standard](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/environment/ki-env-tokenomics/references/standard-snapshot.md) (ki-agent-backpack `8be7591ac` and `a409e73b0`, fixed at `091a066c5`), with the data format `token-economics/1` marked proposed until Kris reviews it. Ferris took the command side for ki.tools, agreed with Gilder: the standard owns the window, breakdowns, cost weights, the definitions of fixed reload, cold wake and NO_REPLY wake, the privacy rule, the folder layout and the data format; the command applies that method exactly, records the weights and the format version in every data file, and writes no findings, which stay with the SNAPSHOT mode. cairn.summit's change document plans this record and its spec by 6 December 2026, shipping in tools-ki 0.19.0 in the week of 7 December. Step 10 is done once the command ships and Gilder has switched the mode to it; until then the mode runs the baseline's scripts.

The reference to port is the Cairn store's `analysis/token-economics/20261202-baseline/` (now `data/token-economics/`):

- `collect.py` runs on one machine, reads `~/.claude/projects/` main chats and `subagents/` files and `~/.codex/sessions/`, and prints one JSON object of totals: `machine`, `window`, `weights`, `files_scanned`, `unique_api_calls`, `bots` (token blocks by model and by main or subagent kind, wakes by kind with NO_REPLY counts, first-call and context medians, `ctx_p90`, `daily`), the sixty heaviest `sessions`, `today_mail` and `codex`. It deduplicates streamed entries by message identifier, names an agent from an Orca bot's home folder, and classifies a wake by Orca's markers.
- `render.py` merges per-machine files into `data.json` (`window`, `weights`, `machines`, `bots`, the fifty heaviest `sessions`, `today_mail`, `codex` by machine) and, with `--tables`, prints the report's Markdown tables.
- `data.json` and `report.md` are the first snapshot, which the Wayfinder's Token economics tab already reads.

The port follows the standard where the scripts differ from it: it adds `schema`, `kind`, `taken`, `method`, `previous` and `changes`, keeps the ten heaviest sessions as `top_sessions`, and drops the one-off `today_mail` cut and its Kitteth tables. Where the standard is silent the port matches the scripts, such as how medians and `ctx_p90` are taken.

## Boundary

- **In:**
  - the `ki tokens` command group in `src/commands/tokens/` and its core in `src/core/tokens/`: `collect`, one machine's read-only totals from Claude Code and Codex session logs, with no message text; `merge`, combining per-machine files, another Mac's (terra's) coming in as a file; `report`, drawing the standard's tables and the change since the last snapshot; and `snapshot`, which previews by default and with `--write` writes the dated entry into the Cairn store's working tree without committing;
  - one reader each for Claude Code and Codex logs, and Orca's wake markers and bot-folder naming as a separate adapter;
  - `method` recorded as `"ki tokens <version>"`, with `schema` and `weights`, in every data file;
  - tests at the repository's coverage thresholds, including a parity test against the baseline scripts; help, the manual, the README, the changelog and the [TOKENS specification area](../../specs/tokens.md), whose requirements move from `pending` to `conforming` as they are built.
- **Out:**
  - the method itself, its definitions and the data format, which `ki-env-tokenomics` owns; a change there is Gilder's, and the command follows it;
  - findings, recommendations and routing them to owners, which stay with the SNAPSHOT mode;
  - reaching another machine, by SSH or otherwise; committing or pushing the store;
  - the Wayfinder's Token economics tab, which is apps-cairn.local's;
  - switching the SNAPSHOT mode to the command, which is Gilder's once it ships;
  - the 0.19.0 release itself, cut under tools-ki's release process.

## Pull

### Approach

Port `collect.py` and `render.py` to TypeScript on Bun behind the command/core split: the two log readers and the Orca adapter feed one aggregator that produces a per-machine file already in `token-economics/1`'s shape, so `merge` is a union with checks and `report` reads only a data file. Build test-first against fixture logs, then run the parity test against the baseline scripts on the same fixtures, then wire `snapshot` to the store through the existing Cairn store lookup (`--store`, `MCP_CAIRN_STORE`, the rig's Cairn configuration). Add `tokens` to `.ki.toml`'s components with the first commit.

### Acceptance

- `ki tokens collect` on sol and on terra each write one machine's totals file holding only counts, totals, medians and call times: a fixture with planted message text, tool output and paths shows none of them in any output, and the log tree is unchanged after a run.
- `ki tokens merge` on sol's file and terra's file gives one data file with `schema: "token-economics/1"`, `method: "ki tokens <version>"` and §4.3's `weights`, and refuses duplicate machines, mismatched windows or weights, and an unknown `schema`.
- On the same fixture logs, every figure the command and the baseline scripts both produce is equal.
- `ki tokens report` draws the standard's seven tables and the change since the previous snapshot from the data file alone, and writes no findings or recommendations.
- `ki tokens snapshot` prints the stem, the destination paths and the report and writes nothing; with `--write` it leaves `<stem>.json` and `<stem>.md` untracked in the store's token-economics folder, with the index and `HEAD` unchanged, and refuses an existing stem.
- Every TOKENS requirement is `conforming` with its evidence; `bun run test:coverage` passes at 100% and the repository's full checks are clean.

### Dependencies

- `ki-env-tokenomics`' snapshot standard and format `token-economics/1`: landed, proposed. A change to the format before the build lands is followed; one after it is a follow-up record.
- None in this repository.

### Open questions

- **Seats:** where the estate's seat-launch records and seat history are read from, to fill `account` and `accounts`; options: a) omit both for 0.19.0, as §4.7 allows, and add them in a follow-up; b) read them now from a path Gilder names. Leaning a.
- **Changes:** how `changes` is supplied; options: a) left empty for the SNAPSHOT mode to fill; b) a `--changes <file>` option. Leaning a.
- **Shared agent classes:** the merge rule for an unassigned-chats class seen on two machines; options: a) keep them apart by qualifying the slug with the machine; b) sum the token blocks and drop the medians. Leaning a.
- **Report sections:** whether `report` emits the Headline findings and Recommendations headings empty in the standard's order, or leaves them out for the mode to add.

None blocks the first step.

### Repositories

tools-ki only.

### Package

ki.tools, keeper Ferris, as a new change document there.

## Review

### Delivered

`ki tokens collect`, `merge`, `report` and `snapshot`, under `ki-env-tokenomics`' snapshot standard and `token-economics/1`. Baseline `f118b96fb75409832e75228d3a7485552049992a`; delivered at `49415a9d`, rebased onto `e54db26b`, with `@types/bun` 1.4.5 adopted alone at `e85f66fb`. Ferris settled the four open questions on 4 December 2026: seats a), `account` and `accounts` omitted for a follow-up; changes a), `changes` written empty for the SNAPSHOT mode to fill; shared agent classes a), a catch-all class qualified with its machine on merge, as `other:misc@sol`; report sections, the findings and recommendations headings left out entirely. Excluded, as the boundary sets: the method and format, findings, other machines' logs, the store commit, the Wayfinder tab, switching the mode, and the release.

### Change Summary

- `src/core/tokens/model.ts`: the format's constants and types, the window, weighting, medians, `ctx_p90` and round-half-even as the baseline takes them.
- `src/core/tokens/claude.ts` and `src/core/tokens/codex.ts`: the two readers, totals only. Claude Code calls are deduplicated by message id across files in modification order, each component the largest recorded; wakes are tracked as `collect.py` tracks them, with the compaction artefact starting none. Codex counts each `last_token_usage`, skipping a repeated total.
- `src/core/tokens/orca.ts`: the Orca adapter, naming an agent from its bot home and classifying a wake's opening by Orca's markers; with no Orca folders, no wakes are recorded and every chat falls under `other:misc`.
- `src/core/tokens/logs.ts`, `collect.ts`, `data.ts`, `merge.ts` and `snapshot.ts`: listing and reading logs read-only, one machine's data file, reading a data file with its schema checked, merging with its refusals, and the stem, the previous snapshot and the write that refuses an existing stem.
- `src/commands/tokens/`: the four subcommands and the report, with `tokens` in the root catalogue.
- `src/tests/cli/tokens/`: CLI tests over synthetic logs with hand-computed figures, planted privacy markers, a read-only tree, window edges, merge refusals, an inline snapshot of a whole report, and a fixture Git store; `parity.test.ts` runs the baseline `collect.py`, vendored byte for byte from store commit `0129824ca` with its digest checked, under `python3 -I` with a sandboxed home. `src/core/tokens/orca.test.ts` covers each marker.
- `man/ki.1`, `man/ki.commands.json`, `README.md`, `CHANGELOG.md`, `.ki.toml` components, the inventory test, and the [TOKENS area](../../specs/tokens.md), every requirement now `conforming` with its evidence from synthetic fixture logs; the real-machine run is pending, as Verification says.

### Verification

- `vitest run --coverage`: 90 files, 1,425 tests passed; 100% statements, branches, functions and lines.
- `tsc --noEmit`, `biome check` on the changed sources, `knip`, `rumdl check` on the changed Markdown, `syncpack format --check`, `mandoc -T lint man/ki.1`, the command-inventory check and the dependency-boundaries test: clean. `ki repo audit --repo .`: FAIL=0, its warnings all standing ones outside this change.
- The pre-commit and commit-msg hooks ran on every commit.
- Real-machine run on sol, authorised by Kris on 4 December 2026 and run at `877702ca` with output kept outside the Cairn store: `collect` read 2,867 Claude Code log files, 107,200 model calls and 2,866 sessions across 22 agents, with no warnings; `merge` over that one file and `report` drew all seven tables and no findings; a `snapshot` preview wrote nothing, the store's `HEAD` and working tree unchanged, warning only of the pre-format baseline. Privacy held: the data file's strings were only the schema, method, window and call times, model names, agent slugs and eight-character session prefixes, and neither file held a path, message text or secret. On a fixed window ending `2026-12-04T19:00:00Z`, `collect` and the baseline `collect.py` agreed on every shared figure, files and calls included, with Codex sessions differing only in order.
- Run on terra on 4 December with 0.19.0: `collect` finished cleanly over 50 sessions and 1,045 calls, and its file holds only totals, model, bot and machine names, timestamps and short session prefixes, with no prompts, paths or content. Two-machine run on 6 December 2026 (window ending `2026-12-06T03:00:00Z`, tools-ki `fba203d6` level on both machines, output kept outside the Cairn store): `collect` on sol read 3,310 files, 129,090 calls and 3,292 sessions, and on terra 52 files, 1,149 calls and 52 sessions, both with no warnings; `merge` over the two files gave one `token-economics/1` file with method `ki tokens 0.19.0` and both machines, and `report` drew all seven tables and no findings. Privacy held: no path or secret pattern in any of the three files. The second acceptance item is now met on real files.

### Outstanding concerns

- The pre-format baseline, `20261202-baseline`, is passed over as a previous snapshot with a warning, so the first weekly snapshot will report no earlier snapshot until the baseline's data file is converted to `token-economics/1`; that conversion is Gilder's to decide.
- Deviations from `collect.py`, each following the standard or this record: a subagent file nested deeper than `subagents/` takes its session folder as its id, where the script took a path segment; `top_sessions` keeps ten, not sixty; `today_mail` is dropped; window and call times are written in the `Z` form.
- Seats and `memory_lines` stay gaps in the TOKENS area.
- The record went from draft to delivery without being pulled into a ki.tools change document; it was pulled in afterwards, as the Cairn store's `work/ki/ki.tools/15-ki-tokens.change.md`, which carries the real-machine run, sign-off and release.

### Post-change review

The goal holds against the standard, and the acceptance list is met, the two-machine `merge` on real files included (6 December 2026); the runs on sol and terra are clean, and the command ships in tools-ki 0.19.0: parity matches the baseline on every shared figure, floats included, and the scope held, with nothing outside tools-ki touched and no store written. Regression risk is low: a new command group, with the root catalogue, inventory and manual the only shared surfaces changed.

#### Independent review

An independent review on 4 December 2026 came back accept with fixes; each finding was fixed test-first, and the record stays awaiting review with the real-machine run still pending.

- Blocking, fixed: the two-machine snapshot the README showed failed, since each machine's window ended when it ran. Without `--end`, `snapshot` now ends this machine's window where the other machines' files end; a file that ends elsewhere is refused, naming the `--end` to collect it again with; the README shows the flow from terra to sol.
- Should-fix, fixed: a wake kind the report does not know counts under Other, as §4.7 sets, so the wake tables agree; `--write` refuses a store that is not a Git working tree of its own, with a `next:` step; a log file that cannot be read, or that vanishes between listing and dating, is warned of on stderr with a count, and `snapshot` states it as a gap in the report's Method.
- Nits, fixed: an incomplete data file stops with an error naming its first bad field; windows and weights compare by value; a change that rounds to zero shows no sign; previous snapshots order by parsed time, and one whose times do not parse is passed over with a warning; a write that fails half-way leaves neither file; a merged catch-all session's `project_class` takes its machine; the host name comes through `KiContext`; the Orca adapter's unit test is now a CLI test through `collect`; the window-mismatch and cannot-read errors carry a `next:` step.
- Known differences that stay, for parity with the baseline: the greedy slug for a folder nested under a bot's home, `orca.ts`'s bot pattern taking all of the rest of the folder name; and assistant entries with neither `message.id` nor `uuid` collapsing into one call.
- Parity: unchanged; no fix moves a figure `collect.py` produces. Unreadable files still count in `files` as the script counts them, and a vanished file, which stops the script, is skipped.
- Gate after the fixes: `vitest run --coverage`, 90 files and 1,414 tests, 100% statements, branches, functions and lines, the Orca adapter's 23 unit cases now four CLI tests; `tsc --noEmit`, `biome check`, `knip`, `rumdl check`, `syncpack format --check`, `mandoc -T lint man/ki.1`, the command-inventory check and `ki repo audit --repo .` (FAIL=0): clean.
- Gap left: another machine's unreadable logs cannot be carried in `token-economics/1`, which has no field for them, so only the snapshotting machine's are stated; the TOKENS area records it.

### Mini recap

Delivered the tokens command group with a parity test against the baseline; all gates pass. Proposed learning: vendoring the reference script byte for byte with a digest check made parity a standing test rather than a one-off comparison.

## Discussion

### One record

The four subcommands share one aggregator and one data format, and `snapshot` is `collect`, `merge` and `report` composed, so the work is one deliverable sized `l`: several chained runs in one repository. Splitting by subcommand would leave records that cannot be accepted alone.

### Specification

The [TOKENS area](../../specs/tokens.md) is drafted with this record, status proposed, every requirement `pending`. It cites the snapshot standard rather than restating it, and records the reader and adapter contracts and the baseline-parity rules this repository owns.

### Follow-on at acceptance

On Kris's acceptance of this record, Ferris tells Gilder, who keeps `ki-env-tokenomics`. The SNAPSHOT mode that Boundary says Gilder switches to the command lives in the Cairn store no longer: cairn.apex's Token economics change (00) was removed at the 5 December 2026 tidy ([last version at `2e99e20e1^`](https://github.com/krisb/ki-cairn-store/blob/2e99e20e1fa7bc91e4f227391d70ac1bebb6a11e/work/cairn/cairn.apex/00-token-economics.change.md)). The mode now lives in the ki-agent-backpack skill `ki-env-tokenomics` (its `SKILL.md` Mode SNAPSHOT and `references/mode-snapshot.md`), and already runs through `ki tokens`, as the change's step 10 recorded (backpack `5c145f3e1`, fix `0d68d04c0`), so Gilder has only to confirm that the switch is complete and that the format `token-economics/1`, marked proposed until Kris reviews it, is settled. Acceptance is Kris's; this note changes no status.
