---
ki-id: KI-TOOL-KI-CLI-209
ki-area: CLI
title: Work pending command
ki-project: tools-burndown
ki-priority: low
ki-size: m
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: rejected
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-04T08:45:00Z
ki-updated-at: 2026-12-27T13:03:54Z
---

# KI-TOOL-KI-CLI-209: Work pending command

## Goal

`ki work pending <target>` lists a standard's pending changes, the change documents in the Cairn store whose `ki-outputs` name it, read-only, so that what is still to come for a standard is read from the changes that name it and never written into the standard.

## Context

ki.summit's Pending changes and e2e (13), step 1, as written at source:

> **The pending-changes check,** in a `tools-ki` worktree with Ferris, reviewed before release. Waits on: [gap 1](https://github.com/krisb/ki-cairn-store/blob/dab783f618bb377dcf7e56bf308bdd1219dd46e3/work/ki/ki.summit/13-pending-changes-and-e2e.change.md#72-gaps), command or check, which Ferris and Loreward settle in the worktree.

Its gap 1, as written at source:

> **Command or check:** 02-PENDING a says "a command or check"; which, and its name, are not set at source. **From:** [4.1](https://github.com/krisb/ki-cairn-store/blob/dab783f618bb377dcf7e56bf308bdd1219dd46e3/work/ki/ki.summit/13-pending-changes-and-e2e.change.md#41-a-standards-pending-changes).

Source: [Pending changes and e2e (13) at store `dab783f6`](https://github.com/krisb/ki-cairn-store/blob/dab783f618bb377dcf7e56bf308bdd1219dd46e3/work/ki/ki.summit/13-pending-changes-and-e2e.change.md#5-steps). 02-PENDING: "a standard's pending changes are worked out from the change documents' `Touches:` lines by a tools-ki command or check, and never written into the standard", the `Touches:` lines since become `ki-outputs`. Handed down to ki.tools (Regroup for delivery (35), 4.2); the change document is deleted once this record stands.

## Boundary

- **In:**
  - `ki work pending <target>`, where the target is a standard as a `ki-outputs` entry names it, `owner/repository:path`, or a path in the current repository; it lists each change document whose `ki-outputs` match it, globs included, with its package, title, `ki-status` and store path;
  - `--format json` as a versioned `ki/work-pending/v1`, `--store` taking the same lookup as `ki work base`;
  - help, the manual, tests and the changelog.
- **Out:**
  - the moved-since-base check, which `ki work base` already makes from `ki-inputs` (tools-ki `1ae5364c`);
  - any audit rubric item, and any edit to a standard;
  - a release, which waits on Kris.

## Cancelled

Declined: this work is not carried forward.

## Discussion

### Command, not check

Settled at capture, for review at triage: a command. The pending changes are read from the Cairn store, which is private and present only on the rigs, while `ki repo audit` runs in each repository's CI, where the store is absent, so a check would either fail there or pass without looking. A pending change is also not a fault in the standard, so it has no verdict to give. As a `ki work` read it sits beside `ki work base`, the moved-since-base check 02-PENDING a pairs it with, in the work model's home, `ki-work`, under ki.summit's [Tools veneer layout (29) at store `81a40096c`](https://github.com/krisb/ki-cairn-store/blob/81a40096c20b7c9823206f171ffc73d5395a67c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#42-the-tools-and-their-homes), which KI-TOOL-KI-CLI-177 splits out at its step 7.

Since a change document is deleted once it has landed and its records stand, every change document still in the store that names a standard counts as pending; planning settles whether a document marked handed down, or at `ki-status: finished`, should be shown apart. Captured as triage for Kris to adopt or cancel.
