---
ki-id: KI-TOOL-KI-CLI-176
ki-area: CLI
title: Git-style extension veneer
ki-project: tools-veneer
ki-priority: medium
ki-size: m
ki-status: cancelled
ki-resolution: merged
ki-resolution-target: KI-TOOL-KI-CLI-177
ki-assignee: work/ki.tools
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-05T02:20:48Z
ki-updated-at: 2026-12-26T20:30:00Z
---

# Git-style extension veneer

## Goal

`ki` becomes a front door that other tools can extend without changing tools-ki: a command it does not know, such as `ki muninn granola import`, runs the `ki-muninn` executable found on `PATH` with the remaining arguments, and `ki -h` lists the extensions it finds, as Git does.

## Context

Kris proposed it (ATER-017), agreed the longer-term shape (ATER-018), corrected the naming (ATER-021) and asked for it on the tools-ki roadmap as forward work (ATER-022): "add this to the right roadmap, tools-ki's, as forward work". The lines sat in Principal `+/_WORK/ki.sop.main/messages.md`.

Each extension lives and is versioned with its owner, and `ki` keeps only the shared core. Today `src/cli.ts` turns an unknown subcommand into `error: unknown command '<name>'`; that is the point where dispatch would look for `ki-<name>`.

The first outside extension is `ki-muninn` (Muninn, Odin's raven of memory), the Inbox's capture tool, now in krisb/ki-cairn-harbour's `packages/`, holding the Granola and ChatGPT capture that `ki acquire` held until it left tools-ki in `4faf9724`. `ki-huginn` (Huginn, thought) is reserved for curation.

## Boundary

Dispatch, routes and listing, with completion and diagnostics covering the tools found: no extension registry, installer, version negotiation or shared library for extensions, and no change to built-in commands. The workspace, the core library and splitting tools-ki's own commands into tools are KI-TOOL-KI-CLI-177. Installing `ki-muninn` on `PATH` belongs to krisb/ki-cairn-harbour.

## Cancelled

Merged into KI-TOOL-KI-CLI-177 at the roadmap tidy of 26 December 2026, on Loreward's grant from Kris: the front door's steps 5 and 6 interleave with that record's step 4 and splits, so one record now carries Tools veneer's steps 4 to 11, with this record's goal, context, settled questions, completion and testing notes folded in. Nothing outstanding is left here.

## Discussion

### Tools veneer layout (29)

The layout is adopted (VENEER-LAYOUT); this record carries its front command, [4.1](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#41-the-front-command), and outside tools, [4.7](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#47-outside-tools), read at store [`b0a5bbcc`](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md), with its changes 2, 3 and 12 in [6](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#6-changes); change 18 is KI-TOOL-KI-CLI-197's. Handed down to ki.tools (Regroup for delivery (35), 4.2) from ki.summit's [Tools veneer (12) at store `dab783f6`](https://github.com/krisb/ki-cairn-store/blob/dab783f618bb377dcf7e56bf308bdd1219dd46e3/work/ki/ki.summit/12-tools-veneer.change.md#5-steps); the change documents are deleted once this record and KI-TOOL-KI-CLI-177 stand.

It carries Tools veneer's steps 5 and 6; steps 4 and 7 to 11 are KI-TOOL-KI-CLI-177's.

- **Step 5, dispatch, routes and listing,** tested with an injected `PATH` so no real tool runs in tests. Waits on step 4.
- **Step 6, `ki-muninn` on `PATH`,** as the first outside tool. Waits on nothing; reached through `ki` once step 5 lands.

The layout settles the open questions this record first raised: a built-in wins over a route, and a route over a same-named `ki-<name>` on `PATH`; with neither, `ki` reports `ki: error: unknown command '<name>' (no ki-<name> on PATH; run ki -h)` and exits 2; `ki -h` lists the built-ins, then the routed and found tools marked apart, each with the version it reports; `ki completion`, `ki diag` and `ki doctor` cover every tool found.

Step 5 is built on step 4's workspace and front package, which KI-TOOL-KI-CLI-177 carries, so -177's step 4 lands first and this record follows, before -177's splits go on.

### chezmoi's Zsh completion

The layout's consequence 2, as written at source: "**chezmoi's Zsh completion,** generated from `ki completion zsh`, must be regenerated when a tool is installed or removed, so its run script follows the installed tools. Home: chezmoi, at Tools veneer's step 5. **From:** [4.1](https://github.com/krisb/ki-cairn-store/blob/b0a5bbcc35aa7e7a97816d4f9c9999b9edc7ad07/work/ki/ki.summit/29-tools-veneer-layout.change.md#41-the-front-command)." This record is not done until chezmoi's run script regenerates the completion when a tool is installed or removed; the edit is chezmoi's, made with step 5.

### Testing

Exercise dispatch through `run(args, context)` with an injected `PATH` and process port, so no real extension runs in tests.
