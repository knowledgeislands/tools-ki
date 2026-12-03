---
ki-id: KI-TOOL-KI-CLI-202
ki-area: CLI
title: Banner do and defer
ki-kind: deliver
ki-purpose: capability
ki-project: tools-burndown
ki-priority: high
ki-size: m
ki-assignee: work/ki.tools
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: c8210e248489ccae243ee1e325bff386de4f3c8e
ki-created-at: 2026-12-02T14:02:21Z
ki-updated-at: 2026-12-03T08:06:00Z
---

# KI-TOOL-KI-CLI-202: Banner do and defer

## Goal

`ki work banner` shows each holder's open work as do and defer, to the fixed forms Gilder agreed for the backpack's `ki-coordination` and `ki-work-package`: the counts line `🤖 <n> do · <n> defer · 👤 <n> do · <n> defer · ⛔ <n> blocked · 🅿️ <n> parked`, with `· 📥 <n> to accept` in Project work, and items reading `<glyph> do` or `<glyph> defer`, each deferred item naming its holder and its release.

## Context

Kris decided on 2 December 2026, under ki.summit's Query priority (33) in the Cairn store, to roll do and defer out everywhere now. Loreward relayed the decision, and Gilder fixed the exact text for the backpack, relayed by the quartermaster's coordinator the same day: queued is gone as a view; do replaces running for an agent and "with you" for Kris; blocked and parked keep their meanings; the banner heading and its seven states are unchanged; the hold lines are unchanged and a finished package prints no counts line. In a change document an open item is do unless it ends with a Defer clause, `**Defer:** <holder> · until <YYYY-MM-DD>[ <HH:MM> UTC]` or `**Defer:** <holder> · after [<change title> (<n>)](<path>)[ step <k>]`; an open question without one is the owner's do, and an unticked step without one is the package worker's do. The original banner was KI-TOOL-KI-CLI-182, at `d185bda8` and `62702f3b`, since accepted and pruned.

## Boundary

- **In:** the counts line and items to Gilder's forms, with the answers Gilder gave on 2 December 2026: the counts read from the files alone, runs and deferred work from the session listed but not counted, each pile strictly capped at three items and a rest line, and the reply's query tags leading the owner's do; Defer clauses read on questions, in both the heading and the numbered shape, and on unticked steps; releases rendered in local time, another package's change named by its package id; `📥 <n> to accept` from the package's `ki-records` in Project work; `--do <run>` and `--defer <item>` in place of `--running` and `--queued`, the old two kept as hidden aliases; the manual, README and changelog.
- **Out:** the backpack's standard, output style and Stop hook, which are Gilder's; the coordinator's `defer <thing> until <time or work>` owner word, which writes the clause; bringing any package's change documents into line; the art scroll's words, which are Cairn's.

## Dependencies / blocks

None. Builds on KI-TOOL-KI-CLI-182's renderer.

## Review

### Delivered

The banner shows do and defer to Gilder's fixed forms. Baseline `c8210e248489ccae243ee1e325bff386de4f3c8e`; delivered at `4e97c6df`, `bb3c2442` and `1ce52f40`, with the stale-tag follow-up on `ferris/ask-skip-stale`. Excluded: the backpack's standard, output style and hook, and the owner word that writes a Defer clause.

### Change Summary

- `src/core/work/package.ts`: reads the Defer clause, matched once at the end of an item by Gilder's machine form, on open questions in both shapes, a `####` heading or a numbered item with its indented lines, and on the unticked steps of `## <n>. Steps`; a step is named by its bold lead or `<change> step <n>`, and held by the package worker, by roster name, actor id or `worker`. An `after` link resolves to the package holding the change. Project work counts its `ki-records` at `awaiting-review`. The parked questions' tags are kept, so a skipped `--ask` tag can be called parked.
- `src/commands/work/banner.ts`: the counts line and items in counts-line order, the fixed words kept together in one `WORDS` table. The `🤖 do` count is the unticked steps without a Defer clause alone. Each of the four do and defer piles lists at most three items, the session's own first, then the oldest of the files', then `<glyph> <n> more in the change documents · <holders>`, counting every hidden item, the session's included, and naming their distinct holders joined by `, `, or none where none is known. The scroll's "waiting on you" counts the owner's do, and "running" the runs given.
- `src/commands/work/index.ts`: `--do <run>`, repeatable, names a running run as `<what> · run/<name> · at <time>`, refused in any other form, and lists it as `🤖 do · <what> · run/<name> · at <time>` ahead of the steps, uncounted. `--defer <item>`, repeatable, names deferred work as `<what> · <holder> · <release>`, listed under the holder's glyph and uncounted; a number, or any other form, is refused naming the form. `--ask <tag>`, repeatable, names a query tag the reply shows; the asked questions lead the `👤 do` pile in the order given, under the cap, the oldest filling any place left, and a stale tag, naming no open question or a parked or deferred one, is skipped with one warning on standard error naming the tag and why. `--running` and `--queued` stay hidden at the coordinator's word, each accepted and ignored with a warning on standard error naming the new form; `--running` cannot be read as `--do` now that `--do` names runs rather than counting them.
- `src/tests/cli/work/banner.test.ts`: existing cases on the new forms, and new ones for questions and steps deferred and not, releases in two time zones, another package's change, `📥` in and out of Project work, the worker's holder fallbacks, steps on hold, the refused clauses, the retired aliases' warnings and hidden help, the strict pile cap with a mixed-holder rest line counting the session's items, the run and deferred-work forms, and `--ask` in order and deduplicated, skipping a missing, parked or deferred tag with a warning.
- `man/ki.1`, `man/ki.commands.json`, `README.md`, `CHANGELOG.md`.

### Verification

- `vitest run --coverage`: 84 files, 1,360 tests passed; 100% statements, branches, functions and lines.
- `tsc --noEmit`, `biome check src`, `rumdl check .`, `knip`, `depcruise` over `src`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory check: clean.
- The pre-commit and commit-msg hooks ran on every commit.
- The built `dist/ki` read ki.tools and cairn.summit read-only: `🤖 18 do · 0 defer · 👤 19 do · 0 defer · ⛔ 0 blocked · 🅿️ 4 parked` for ki.tools, three items and a rest line in each do pile, as no change document yet carries a Defer clause.

### Outstanding concerns

- Every unticked step without a Defer clause counts as the worker's do, whatever its Waits on says, as Gilder confirmed; the cap keeps the list short, but the count stays full, 18 in ki.tools.
- The rest line says "in the change documents" even where it counts the session's own items, keeping Gilder's text as the coordinator decided.
- A sub-package's steps are held by the banner package's worker, not the sub-package's own.
- The `--running` and `--queued` aliases are temporary, and both are ignored: both go once the output style no longer passes them, in a follow-up record. The coordinator asked for `--running` to stand for `--do`, but Gilder's answer made `--do` a run's item, not a count, so it cannot.
- A clause with anything after it, even a full stop, is not read and the item stays do, as the machine form says.

### Post-change review

The goal holds against Gilder's forms, and the scope held: no backpack file and no store file was touched. Regression risk is moderate: the counts line and item text change for every banner, which is the intent, and change documents without a `ki-revised` now fail where they hold an unticked step.

### Mini recap

Delivered do and defer in the banner with tests; all gates pass. Proposed learning: Gilder's machine form for the Defer clause made the reader a single regular expression, which is worth repeating for any clause tools must read.

## Done

Accepted 3 December 2026 by Kris (TOOLS-ACCEPT-CLI a, REGROUP-BATCH, through Loreward) on the review packet above.

## Discussion

Built in the `ferris/banner-do-defer` worktree off `origin/main` at the baseline.

### Follow-up: a stale `--ask` tag (2 December 2026)

Gilder asked that `--ask` skip a stale tag with a warning rather than refuse it, since a banner must never fail over one stale tag. A stale tag names no open question, or a parked or deferred one.

Plan, delivered on `ferris/ask-skip-stale`:

- Each stale tag, named once however often it is given, gets one warning on standard error, `ki: warning: --ask <tag> is skipped, as <reason>`, the reason being that no open question in the package has that tag, or that its question there is parked or deferred; the banner prints and exits 0.
- The open tags still lead the owner's do in the order given, and the oldest open questions fill the rest under the cap, as before.
- The package reader keeps the parked questions' tags, and on hold every open question's, so a parked tag is called parked rather than missing.
- The tests, the manual, the help text, the command inventory and the changelog follow; the full gate runs.

### Follow-up: the Blocked clause (3 December 2026)

Gilder added the Blocked clause beside Defer in the backpack's `ki-work-package` and `ki-coordination` (BLOCKED-READ, 2 December 2026), so `⛔` is read from the files alone. Delivered on `ferris/banner-blocked`:

- The package reader takes `**Blocked:** <holder> · since <YYYY-MM-DD>[ <HH:MM> UTC] · on <what blocks it>` at the end of an open question or unticked step, read whole with its continuation lines, `on` plain text or a whole change link with an optional step, resolved to its package as a Defer clause's `after` is.
- A blocked item counts `⛔` whoever holds it, never do or defer, and is listed after the four piles, the longest blocked first and uncapped, as `⛔ <what> · <holder> · at <since>`, the time alone today or `2 December 16:30` otherwise, `2 December` for a date alone; `on` is not shown, as the standard's item form leaves it out.
- A Blocked clause with an impossible date or time, a link in no package, a link that is not the whole of `on` or not to a change document, a second Blocked clause, or a Defer clause beside it is refused, naming the file, as a malformed Defer clause already is. FOLDER-10 warns on the same faults in the backpack's audit.
- `--blocked <n>` is retired, hidden, accepted and ignored with a warning, as `--running` and `--queued` are; `--stuck "<what> stuck · <holder> · at <time>"`, repeatable, lists stuck work the session sees under `⛔`, after the files' blocked items, uncounted. `--ask` skips a blocked question's tag with a warning.
- Gilder then decided that the banner warns and carries on (3 December 2026, on `ferris/clause-warn`): a malformed Defer or Blocked clause, with any of the faults above or a Defer link in no package, gets one warning on standard error naming the file, the item and why, the item is read as do, and the banner prints and exits 0, so a banner never fails over one malformed clause.
- The tests, the manual, the help text, the command inventory, the README and the changelog follow; the full gate runs.

### Follow-up: ideas from the Harbour (3 December 2026)

Kris decided IDEAS-HOME a on 3 December 2026: ideas live only in the territory's ideation, the Capital's `+/_HARBOUR/`, never as records, and Gilder's roadmap line counts them there, `triage` records counting under open. Delivered on `ferris/banner-ideas`:

- The roadmap line's ideas counts the Markdown notes directly in the Harbour area of each distinct Capital the package's repositories declare in `[skills.ki-repo] capital`, found by the existing `capitalRoot` resolver: the repository itself where it is its own Capital, else its registered local checkout. The area's `README.md`, any file leading with `_` or `.`, and anything in a folder inside it are not idea notes. A Capital with no local checkout or no Harbour area adds none, never a failure.
- Open counts every record neither done nor cancelled, `triage` included; done awaiting prune is unchanged.
- A fixture shaped like tmx.summit, tmx-principal with no records and six ideas beside its README, and tmx-agent-backpack naming it as Capital, reads `🗺️ roadmap · 0 records · 0 open · 0 done awaiting prune · 6 ideas`, where the banner showed 0 ideas before.
- The tests, the manual, the README and the changelog follow; the full gate runs.

### Follow-up: counts cover every listed line (3 December 2026)

Kris decided COUNT-MISMATCH a on 3 December 2026, through Gilder, who landed the rule in the backpack's `ki-coordination` at `e24f94e9f`, in `standard-coordination.md` and `standard-report-forms.md`: each count covers every line listed under it, whether read from the package's change documents or passed in with `--do`, `--defer` or the stuck items. A passed line that repeats a file item counts once, a stuck item counts under `⛔` and never under do, and a count and its list never disagree. This replaces the answer of 2 December that the session's lines are listed but not counted. Delivered on `ferris/banner-counts`:

- The banner builds each pile's full list once, the session's lines and the files' together, and both the counts line and the capped items read from it, so each count is its pile's listed lines with the rest line's hidden ones. Runs given with `--do` count under `🤖 do`, work given with `--defer` under its holder's defer, stuck work under `⛔`, and an `--item` under the pile its glyph leads, `🅿️` included, where the parked count adds it to the change documents' parked queries.
- A passed line repeats a file item when its `<what>` equals the name of one of the package's open questions, unticked steps or parked queries, compared exactly after trimming whitespace and ignoring case. A question is named by its tag and a step by its bold lead or `<change> step <n>`; a stuck line's trailing `stuck` is left off first. The repeat is left out wherever the file item stands, and the file item's line is listed and counted once. A near match, such as `Land the readers` beside the step `Land the reader`, stays a line of its own.
- A passed do line, a run or an `--item`, whose `<what>` names a stuck item the session lists, matched the same way, is left out, so a stuck run counts under `⛔` alone and leaves `🤖 do` and "running".
- The scroll's "waiting on you" counts the owner's do lines listed, and on hold the parked count too; "running" counts the run lines listed under `🤖 do`, and is still nothing on hold or once finished. The rest line still counts every hidden item, the session's included.
- The tests cover the passed lines counted in their piles, a passed line repeating a question, step or parked query counted and listed once, near matches kept, a stuck run counted under `⛔` alone, the standard's worked With worker banner reproduced at `🤖 7 do`, and the counts agreeing with the listed lines and rest lines when the piles are capped. The help text, the manual, the command inventory, the README and the changelog no longer say the passed lines go uncounted; the full gate runs.
- Open points: a run repeating a file step is listed as the step, held by the worker, so "running" leaves it out though it runs. A run passed while the package is on hold or finished is listed but the scroll still says nothing running, as before. A stuck line repeating a file do step is left out under the file-item rule, so that step stays do. The standard's worked With worker banner reads `🗺️ roadmap · 6 records · 4 open · 1 done awaiting prune`, which the banner cannot print, since records are always open and done together; the test prints 5 records there, and the example's roadmap line is Gilder's to correct.
