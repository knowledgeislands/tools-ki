---
ki-id: KI-TOOL-KI-CLI-213
ki-area: CLI
title: Stage 2 adoption checkpoint
ki-project: tools-burndown
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: merged
ki-resolution-target: KI-TOOL-KI-CLI-186
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-05T18:00:00Z
ki-updated-at: 2026-12-26T20:30:00Z
---

# KI-TOOL-KI-CLI-213: Stage 2 adoption checkpoint

## Goal

Kris decides whether stage 2 of the switch starts, and the three records it holds are adopted and built one at a time.

## Context

Revisit on the date named here: 7 December 2026, when Kris answers whether to adopt KI-TOOL-KI-CLI-186, -187 and -188 as stage 2 of the switch.

A dated roadmap checkpoint. The `ki` tools are back on in local mode, so stage 2, the held tool updates one repository at a time, waits only on Kris's adoption of [KI-TOOL-KI-CLI-186](KI-TOOL-KI-CLI-186-tolerate-one-bad-member.md), [KI-TOOL-KI-CLI-187](KI-TOOL-KI-CLI-187-audit-lists-judgement-items.md) and [KI-TOOL-KI-CLI-188](KI-TOOL-KI-CLI-188-tolerate-newer-retired-names.md), all drafts. KI-TOOL-KI-CLI-186's planning settles the exit status when some territories fail and others succeed.

Each record lands only on Kris's yes, with a diff summary. The step's pinned text is in [Tool adoptions at store `b5d84ddc31ef3a1a856f2377c556c62ebbba25bc`](https://github.com/krisb/ki-cairn-store/blob/b5d84ddc31ef3a1a856f2377c556c62ebbba25bc/work/ki/ki.tools/14-tool-adoptions.change.md#71-questions).

## Boundary

- **In:** Kris's answer on adopting the three records, and starting with KI-TOOL-KI-CLI-186 when he says yes.
- **Out:** building any of them before the answer.

## Cancelled

Merged into KI-TOOL-KI-CLI-186 at the roadmap tidy of 26 December 2026, on Loreward's grant from Kris: that record already carries the TOOLS-STAGE-2 question, and now carries this checkpoint's current state (the `ki` tools back on in local mode, so stage 2 waits only on adoption) and its pinned source. The 7 December review date has passed; nothing outstanding is left here.

## Discussion

On 7 December 2026 the review brings this back into play: release chooses `now` or `next`, and the question goes to Kris in full.

**TOOLS-STAGE-2: start the switch's stage 2?**

- **Context.** Kris set the order on 24 November 2026; the `ki` tools are back on in local mode, so stage 2 waits only on his adoption. The three records are drafts, and KI-TOOL-KI-CLI-186's planning settles the exit status when some territories fail and others succeed.
- **Query.** Adopt KI-TOOL-KI-CLI-186 to -188 and build them one at a time, each landing on your yes with a diff summary?
- **Options.**
  - a) (recommended, confidence high - Kris's own order, and each still lands only on his yes) Yes, starting with CLI-186.
  - b) Not yet.

Benefit: high (the dependency-age failures clear) · Cascade: wide (every repository `ki` audits) · Confidence: high · Waits on: 7 December 2026
