---
ki-id: KI-TOOL-KI-CLI-190
ki-area: CLI
title: Change document commands
ki-project: tools-burndown
ki-priority: medium
ki-size: l
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-26T02:47:03Z
ki-updated-at: 2026-12-05T20:24:16Z
---

# KI-TOOL-KI-CLI-190: Change document commands

## Goal

`ki work` writes change documents in the change format's shape, adding and ticking steps, raising, answering and clearing questions, and setting a package's Now, so that sessions stop hand-editing them with one-off scripts.

## Context

Kris asked for this on 22 November 2026, about 08:30 GMT (KI-STEPS, relayed by Bastion through Loreward): a `ki work` veneer with commands such as `ki work step add`, `tick`, `answer`, `query raise` and `clear`, and `now set`. "If the KI tool can help with that, that's great ... at the minute it's a massive single set of scripts." His first step for it is to see the command model and sanity-check it before anything is built ([ki.tools at 9cb97bd6](https://github.com/krisb/ki-cairn-store/blob/9cb97bd64b108d11b9fc7e10c009562c57188c02/work/ki/ki.tools/_index.md)). Captured as triage from the ki.tools reset map ([4.4](https://github.com/krisb/ki-cairn-store/blob/d28c5faeca6ddcf069354dea49e8a645a37d7efb/work/ki/ki.tools/13-reset-map.change.md#44-now-and-held), N5).

## Boundary

- **In:** the command model for writing change documents and a package's state, put to Kris first, then the commands he agrees.
- **Out:** the change format and the work-package standard themselves, which the backpack owns; `ki`'s wider command surface and its split into tools, which KI-TOOL-KI-CLI-176 and KI-TOOL-KI-CLI-177 carry.

## Dependencies / blocks

The command model goes to Kris before any build. Its place in `ki`'s command surface is `ki-work`, the work model's home under the layout Kris took as VENEER-LAYOUT a on 26 November 2026, and KI-TOOL-KI-CLI-177 splits `ki-work` out at its step 7. Building the commands after that split is a sequencing preference, not build order, since they can be written under today's `ki work` and move with it, so `ki-blocked-by` stays empty.

## Discussion

### Command model (draft for Kris's sanity check)

Nothing is built. The model names five units, each with one job, so that the writing commands stay small and the reading ones stay as they are.

#### Reading commands, which exist today

All four are read-only over the Cairn store, in `src/commands/work/`.

| Command | Purpose |
| --- | --- |
| `ki work status` | The store's work packages naming a repository, as views, routing listing or tree. |
| `ki work base` | Whether each change document's inputs have moved since it was written. |
| `ki work banner` | A package's closing banner, from its open points and `Now`. |
| `ki work resolve` | Work ids and paths, with each old top id as its new one. |

None is renamed or retired. The new commands add to this set, and `status` and `banner` show their effects without change.

#### Writing commands, which KI-STEPS asks for

Every writing command takes `<package>` and `<change>` (the document's number), edits that one file in place, bumps its `ki-revised`, checks the result against the same parser the reading commands use, and prints the diff, or only the diff under `--dry-run`. None commits or pushes.

| Unit | Commands | What each writes |
| --- | --- | --- |
| **Steps** | `step add`, `step tick`, `step untick` | Adds a numbered step, optionally with a Defer or Blocked clause in its exact shape. Ticks or unticks step _k_, never renumbering. |
| **Open points** | `query raise`, `query answer`, `query clear` | `raise` writes a question with its tag, Context, Query, Options and the recommended option first with its confidence. `answer` marks one question `_Answered <letter>_`. `clear` removes an answered question, or strikes through a withdrawn one with `--withdrawn`. |
| **Now** | `now set`, `now clear` | Rewrites the package's `## Now` in `_index.md`, at most five lines, in place. |
| **Held** | `held set`, `held clear` | Rewrites `## Held` the same way, one line per waiting change and its release condition. |

What this adds: the whole writing set above. What it renames or retires: nothing today. `held` goes beyond the commands Kris named, because the `_index.md` state is `Now` and `Held` together.

Not in the set, on purpose: moving a package's `ki-state`, holder or `ki-since`, which stays a coordinator's move under `ki-coordination`; creating, tidying or removing a package; and the Gaps and Consequences sections, which carry prose.

#### Boundaries and hand-offs

| Unit | Reads | Writes | Whose |
| --- | --- | --- | --- |
| **The format** | Nothing. | Nothing. | The backpack: the change format in `ki-authoring` and the package standard in `ki-work-package`. They say what is valid. |
| **The method** | The standards. | Nothing. | The backpack: `ki-work`, `ki-work-package` and `ki-coordination` say when a session calls a command and who may move a package. |
| **The reader** | Packages, through `src/core/work/package.ts` and `status.ts`. | Nothing. | tools-ki: `status`, `base`, `banner`, `resolve`. |
| **The writer** | The one file to edit, through the same parser. | That file, inside the package's own folder in the store. | tools-ki: a new module under `src/core/work/`, called only by the writing commands. |
| **The session** | The command's diff. | The commit, `git commit -- <path>`, and the push, under `ki-git`. | The calling session, never the tool. |

The hand-off runs one way: the backpack defines the shape, the writer produces it, the reader and `ki repo audit --skill ki-work-package` check it, and the session commits it. If the format changes, the writer and the reader change together in one record, and the backpack's skill does not move.

#### For Kris's sanity check

1. **The tool writes text and nothing else.** It never commits, never moves a package between states and never picks a holder, so a command cannot change who has the work. Say if `now set` should also bump `ki-since`.
2. **`query answer` records the letter but does not apply the outcome.** Applying it to the outline or Steps is a judgement, so the session does that and then calls `query clear`. Say if you would rather `answer` also ticks or edits a named step.
3. **The names are noun then verb**, as in `step add` and `query raise`, matching your list, with `held` added beside `now`. Say if you want a different set or order before anything is built.

Building waits on your yes to this model and on KI-TOOL-KI-CLI-177's step 7, which splits out `ki-work`.
