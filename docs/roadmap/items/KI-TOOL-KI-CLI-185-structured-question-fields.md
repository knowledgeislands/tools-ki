---
ki-id: KI-TOOL-KI-CLI-185
ki-area: CLI
title: Structured question fields
ki-project: tools-veneer
ki-priority: medium
ki-size: l
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: obsolete
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-22T18:39:52Z
ki-updated-at: 2026-12-27T12:45:00Z
---

# KI-TOOL-KI-CLI-185: Structured question fields

## Goal

`ki work banner` reads each open question's raised time and state, open, parked or answered, from explicit fields on the question, instead of inferring them: the time from the change document's `ki-revised` and the state from the wording of its heading and bold leads. It also finds every open question in a change document's Open section, wherever the change format puts it, so its open figure agrees with the Wayfinder's count.

## Context

KI-TOOL-KI-CLI-182, the package banner command, was accepted with the option to accept it "and have ki.summit capture one follow-up record for a raised time and a structured state on each question". This is that record, captured on Loreward's brief while ki.summit holds the `ki` command surface until Ferris, ki.tools' actor, is seated.

KI-TOOL-KI-CLI-182's first outstanding concern sets out what the banner infers today. A question is answered when a line under it leads with `**Done`, `**Taken`, `**Answered`, `**Agreed` or `**Settled`, and parked when its heading says `(parked)`; its time is its change document's `ki-revised`, so every question in a document shares the time of the document's last edit, and an edit to anything in the document makes its questions look newer. The weights line, `Benefit · Cascade · Confidence · Waits on`, carries no raised time or state.

The banner also misses questions. At tools-ki d8ee2f3a, `documentQueries` in `src/core/work/package.ts` takes `## <n>. Open` and then reads questions only under `### <n>.1 Questions`, and its successor `documentItems` still does so at e1105489. A change document whose questions sit directly under its Open section, as `### TAG: title` headings with no Questions subsection, is left out of the banner's open figure, though the Wayfinder counts it. ki.cairn's Overnight UI (52) had that shape until store c7bc2b06, with nine such questions under `## 4. Open` at store 67061dcb. The gap was found in ki.summit's Tools veneer layout (29), gap 1, with `ki-work` named as its home ([ki.summit's 29 at store b82b54c1](https://github.com/krisb/ki-cairn-store/blob/b82b54c1/work/ki/ki.summit/29-tools-veneer-layout.change.md#72-gaps)). Finding the questions and reading their fields are one change to the same question reader, so this record carries both.

## Boundary

In scope: finding a change document's questions under its Open section whether or not it has a `<n>.1 Questions` subsection, in both question forms, headed and numbered; reading an explicit raised time and state for each question in `ki work banner`, ordering the items with Kris by that time, and keeping the current inference as the fallback for questions that lack the fields until every package carries them; the open and parked counts the banner and `ki work status` show; and tests for each document shape. Out of scope: the question form itself, where the fields sit and how they are written, which is the `ki-coordination` standard's in the backpack; the change format, which `ki-authoring` owns; the Wayfinder's own count, which is ki.cairn's; and teaching `ki work status` the Cairn store, which is 11's in ki.summit.

## Cancelled

Cancelled at the roadmap tidy on 27 December 2026, on Kris's instruction through ki.tools: `ki work banner` was retired, with its flags and the package reader behind it, so there is no banner left to read structured question fields. The Wayfinder keeps its own count.

## Discussion

**Related records.** The backpack's `ki-coordination` standard has to set where a question's raised time and state are written before this can be shaped; the banner reads what the standard sets. Finding questions directly under Open does not wait on the standard and can land first.

### Open decisions

Where the fields sit, on the heading, in the weights line or as a line of their own; whether a question's state carries more than open, parked and answered; when the inference fallback can be removed; and whether a heading directly under Open that is not a question, such as a Gaps or Consequences heading without its number, is told apart by its tag form.
