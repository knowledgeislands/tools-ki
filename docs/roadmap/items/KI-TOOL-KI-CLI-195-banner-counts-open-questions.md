---
ki-id: KI-TOOL-KI-CLI-195
ki-area: CLI
title: Banner counts open questions
ki-project: tools-burndown
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: merged
ki-resolution-target: KI-TOOL-KI-CLI-185
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-29T02:08:00Z
ki-updated-at: 2026-12-04T09:06:08Z
---

# KI-TOOL-KI-CLI-195: Banner counts open questions

## Goal

`ki work banner`'s open figure counts every open question in a change document's Open section, wherever the change format puts it, so it agrees with the Wayfinder's count.

## Context

At tools-ki d8ee2f3a, `documentQueries` in `src/core/work/package.ts` takes `## <n>. Open` and then reads questions only under `### <n>.1 Questions`. A change document whose questions sit directly under its Open section, as `### TAG: title` headings with no Questions subsection, is left out of the banner's open figure, though the Wayfinder counts it. ki.cairn's Overnight UI (52) had that shape until store c7bc2b06, with nine such questions under `## 4. Open` at store 67061dcb.

Found in ki.summit's Tools veneer layout (29), gap 1, with `ki-work` named as its home; handed to ki.tools to capture ([ki.summit's 29 at store b82b54c1](https://github.com/krisb/ki-cairn-store/blob/b82b54c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#72-gaps)).

## Boundary

- **In:** finding a change document's questions under its Open section whether or not it has a `<n>.1 Questions` subsection, in both question forms, headed and numbered; the open and parked counts the banner and `ki work status` show; tests for each shape.
- **Out:** the change format itself, which `ki-authoring` owns; the Wayfinder's own count, which is ki.cairn's.

## Dependencies / blocks

None. Its home becomes the `ki-work` tool under ki.summit's [Tools veneer (12) at store `81a40096c`](https://github.com/krisb/ki-cairn-store/blob/81a40096c20b7c9823206f171ffc73d5395a67c1/work/ki/ki.summit/12-tools-veneer.change.md) and [Tools veneer layout (29) at store `81a40096c`](https://github.com/krisb/ki-cairn-store/blob/81a40096c20b7c9823206f171ffc73d5395a67c1/work/ki/ki.summit/29-tools-veneer-layout.change.md).

## Cancelled

Cancelled 3 December 2026 as merged. Decided by Kris, 3 December 2026, TOOLS-MERGE-195 a (change 35), under ROADMAP-CANCELS a: finding the banner's questions and reading their structured fields are the same question reader, so the work is one record. Its goal, context, boundary and open decision were folded into tools-ki's KI-TOOL-KI-CLI-185, `docs/roadmap/items/KI-TOOL-KI-CLI-185-structured-question-fields.md`, which now finds every open question under a change document's Open section as well as reading its raised time and state. Nothing is left outstanding here.

## Discussion

Planning settles whether a heading directly under Open that is not a question, such as a Gaps or Consequences heading without its number, is told apart by its tag form. Captured as triage for Kris to adopt or cancel.
