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
ki-horizon: next
ki-status: draft
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-04T08:10:56Z
ki-updated-at: 2026-12-04T08:10:56Z
---

# KI-TOOL-KI-CLI-206: Tokens command group

## Goal

`ki tokens` takes the estate's weekly token snapshot under `ki-env-tokenomics`' method, in place of the Python scripts in the Cairn store: each machine collects its own totals, the totals are merged and reported, and a dated snapshot is previewed or written into the store's working tree for its keeper to commit.

## Context

Kris set step 10 of cairn.summit's Token economics on 3 December 2026: make the snapshot portable, its method into a skill and its scripts into a `ki` command. Gilder landed the skill side as `ki-env-tokenomics`' SNAPSHOT mode, its method in the [snapshot standard](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/environment/ki-env-tokenomics/references/standard-snapshot.md) (ki-agent-backpack `8be7591ac` and `a409e73b0`, fixed at `091a066c5`), with the data format `token-economics/1` marked proposed until Kris reviews it. Ferris took the command side for ki.tools, agreed with Gilder: the standard owns the window, breakdowns, cost weights, the definitions of fixed reload, cold wake and NO_REPLY wake, the privacy rule, the folder layout and the data format; the command applies that method exactly, records the weights and the format version in every data file, and writes no findings, which stay with the SNAPSHOT mode. cairn.summit's change document plans this record and its spec by 6 December 2026, shipping in tools-ki 0.19.0 in the week of 7 December. Step 10 is done once the command ships and Gilder has switched the mode to it; until then the mode runs the baseline's scripts.

The reference to port is the Cairn store's `analysis/token-economics/20261202-baseline/`:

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

## Discussion

### One record

The four subcommands share one aggregator and one data format, and `snapshot` is `collect`, `merge` and `report` composed, so the work is one deliverable sized `l`: several chained runs in one repository. Splitting by subcommand would leave records that cannot be accepted alone.

### Specification

The [TOKENS area](../../specs/tokens.md) is drafted with this record, status proposed, every requirement `pending`. It cites the snapshot standard rather than restating it, and records the reader and adapter contracts and the baseline-parity rules this repository owns.
