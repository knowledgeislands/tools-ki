---
ki-id: KI-TOOL-KI-CLI-177
ki-area: CLI
title: Tools veneer
ki-project: tools-veneer
ki-priority: medium
ki-size: l
ki-status: cancelled
ki-resolution: returned
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-05T02:20:48Z
ki-updated-at: 2026-12-27T13:03:54Z
---

# Tools veneer

## Goal

`ki` becomes a front door that other tools can extend without changing tools-ki, as Git does: a command it does not know, such as `ki muninn granola import`, runs the `ki-muninn` executable found on `PATH` with the remaining arguments, and `ki -h` lists the extensions it finds. tools-ki then becomes a Bun workspace whose own commands ship the same way as separate tools, `ki-backpack`, `ki-repo`, `ki-work`, `ki-estate` and `ki-kb`, each with its own tests, version, release and formula and installable on its own, with `ki` the front door that finds them and `ki-core` the library they share. `.ki.toml`'s `[skills.ki-work-roadmap] components` names exactly the command groups `ki` has, one per package once the split lands, so every record can carry a component.

## Context

Kris proposed the front door (ATER-017), agreed the longer-term shape (ATER-018), corrected the naming (ATER-021) and asked for it on the tools-ki roadmap as forward work (ATER-022): "add this to the right roadmap, tools-ki's, as forward work". The lines sat in Principal `+/_WORK/ki.sop.main/messages.md`. The whole layout is adopted (VENEER-LAYOUT), and the tool-repository standard's exception for a family of tools in one workspace landed on backpack `main` at `668093580`.

Each extension lives and is versioned with its owner, and `ki` keeps only the shared core. Today `src/cli.ts` turns an unknown subcommand into `error: unknown command '<name>'`; that is the point where dispatch would look for `ki-<name>`. Once `ki` can dispatch to a `ki-<name>` executable, its own core can split the same way an outside extension plugs in.

The first outside extension is `ki-muninn` (Muninn, Odin's raven of memory), the Inbox's capture tool, now in krisb/ki-cairn-harbour's `packages/`, holding the Granola and ChatGPT capture that `ki acquire` held until it left tools-ki in `4faf9724`. `ki-huginn` (Huginn, thought) is reserved for curation.

The components list says it mirrors the `src/commands` groups, but at tools-ki d8ee2f3a it still named `acquire`, `agent` and `trade`, which have no command group, and lacked `estate`, `link`, `presentation`, `root`, `shared` and `work`, so some records carry no component. ki.summit's Tools veneer layout (29) found this as its gap 4 and set the fix at step 4, when components are set one per package ([ki.summit's 29 at store b82b54c1](https://github.com/krisb/ki-cairn-store/blob/b82b54c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#72-gaps)).

## Boundary

- **In:** dispatch, routes and listing, with completion and diagnostics covering the tools found; the workspace, the core library, the front package and the five tools, with their formulas in the shared tap, tags and changelogs, as the layout's [4.2](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#42-the-tools-and-their-homes), [4.3](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#43-the-command-tree-now-and-proposed), [4.6](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#46-the-split-order) and [4.8](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#48-releases-and-the-container) set them; the components list in `.ki.toml`, and any record's component once the list is right.
- **Out:** an extension registry, installer, version negotiation or shared library for outside extensions, and any change to built-in commands' behaviour; installing `ki-muninn` on `PATH`, which belongs to krisb/ki-cairn-harbour. Turning any tool on ahead of the rest of the `ki` tools, and every release, is Kris's call.

## Cancelled

Returned to ideas: the idea now waits in Knowledge Islands' Harbour area, in the note Tools Veneer.

## Discussion

### Tools veneer layout (29)

This record carries the layout read at store [`b0a5bbcc`](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md): its front command, [4.1](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#41-the-front-command), and outside tools, [4.7](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#47-outside-tools), with its changes 1 to 13 in [6](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#6-changes). Handed down to ki.tools (Regroup for delivery (35), 4.2) from ki.summit's [Tools veneer (12) at store `dab783f6`](https://github.com/krisb/ki-cairn-store/blob/dab783f618bb377dcf7e56bf308bdd1219dd46e3/work/ki/ki.summit/12-tools-veneer.change.md#5-steps). The roadmap tidy of 26 December 2026 merged the front door's record, KI-TOOL-KI-CLI-176, and the components record, KI-TOOL-KI-CLI-196, into this one, since the steps interleave; change 18, retiring `ki repo batch`, was delivered under KI-TOOL-KI-CLI-197.

It carries Tools veneer's steps 4 to 11. Each split goes out with its own formula in the shared tap and its own release cycle.

- **Step 4, workspace, core library and front:** tools-ki becomes a Bun workspace with `packages/ki-core` and `packages/ki`, every command still answered as today, and `.ki.toml`'s roadmap components set one per package (the layout's gap 4). Planned to Ready first.
- **Step 5, dispatch, routes and listing,** built on step 4's workspace and front package, and tested with an injected `PATH` so no real tool runs in tests. Waits on step 4.
- **Step 6, `ki-muninn` on `PATH`,** as the first outside tool. Waits on nothing; reached through `ki` once step 5 lands.
- **Step 7, split the first tool,** `ki-work`, as SPLIT-FIRST set, with its formula and first release. Turning it on alone, ahead of the rest of the `ki` tools, is Kris's call. Waits on step 5.
- **Step 8, split `ki-backpack`,** with `ki cleanup` folded into `ki repair` and `ki inventory` under `ki backpack`. Waits on step 7.
- **Step 9, split `ki-estate`,** with the shared selectors and `ki territory open` retired. Waits on step 8.
- **Step 10, split `ki-kb`.** Waits on step 9.
- **Step 11, `ki-repo` is what remains,** less `ki repo batch`, already retired. Waits on step 10.

The layout settles the front door's open questions: a built-in wins over a route, and a route over a same-named `ki-<name>` on `PATH`; with neither, `ki` reports `ki: error: unknown command '<name>' (no ki-<name> on PATH; run ki -h)` and exits 2; `ki -h` lists the built-ins, then the routed and found tools marked apart, each with the version it reports; `ki completion`, `ki diag` and `ki doctor` cover every tool found.

### Components

Until step 4 sets components one per package, a one-line correction of today's list to today's command groups is the alternative; planning settles whether to correct it now or wait for the per-package set.

### chezmoi's Zsh completion

The layout's consequence 2, as written at source: "**chezmoi's Zsh completion,** generated from `ki completion zsh`, must be regenerated when a tool is installed or removed, so its run script follows the installed tools. Home: chezmoi, at Tools veneer's step 5. **From:** [4.1](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#41-the-front-command)." Step 5 is not done until chezmoi's run script regenerates the completion when a tool is installed or removed; the edit is chezmoi's, made with step 5.

### Testing

Exercise dispatch through `run(args, context)` with an injected `PATH` and process port, so no real extension runs in tests.

### Splitting

At `size: l` this is a placeholder; planning may split it into one record for steps 4 to 6 and one per tool. The layout settles the earlier open questions: the front keeps `help`, `--version`, `completion`, `diag`, `doctor`, `docs` and `update`; the tools share one Bun workspace and link `ki-core`, none linking another; `ki` keeps `vX.Y.Z` tags and every other tool tags `<tool>-vX.Y.Z`.
