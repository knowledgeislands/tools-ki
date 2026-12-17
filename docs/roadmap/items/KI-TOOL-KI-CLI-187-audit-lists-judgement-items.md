---
ki-id: KI-TOOL-KI-CLI-187
ki-area: CLI
title: Audit lists judgement items
ki-kind: deliver
ki-purpose: capability
ki-project: tools-burndown
ki-component: repo
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-horizon: next
ki-status: draft
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-26T02:47:03Z
ki-updated-at: 2026-12-03T07:19:08Z
---

# KI-TOOL-KI-CLI-187: Audit lists judgement items

## Goal

`ki repo audit` lists the judgement items each skill's rubric leaves for review, by skill and criterion id, instead of only counting them, so a session can work through them without reading every rubric by hand.

## Context

At tools-ki a678f82a the audit's summary line ends `CRITERIA: EVALUATED=<n>/<m> JUDGMENT=<count>` and names none of the items. Eugene found on 23 November 2026 that an agent therefore runs the work of each skill's rubric itself (AUDIT-SUMMARY, relayed by Kitteth about 01:20 GMT), and the same ask came again in the estate round as AUDIT-JUDGE-LIST ([ki.tools at 4626cde0](https://github.com/krisb/ki-cairn-store/blob/4626cde01ce333c44e176ac6b4c90dbab77ccdc3/work/ki/ki.tools/_index.md)). Kris put it in stage 2 of the switch with the other tools-ki faults (24 November 2026, via Kitteth). Captured at `next` from the ki.tools reset map ([4.4](https://github.com/krisb/ki-cairn-store/blob/d28c5faeca6ddcf069354dea49e8a645a37d7efb/work/ki/ki.tools/13-reset-map.change.md#44-now-and-held), N2).

## Boundary

- **In:** the audit's text and JSON output naming each judgement item, its skill and its criterion id, and a quiet mode that keeps today's one-line summary.
- **Out:** judging the items, which stays with the session and the rubric's owner; the rubrics' content, which is each skill's.

## Pull

### Approach

Make the audit's text and JSON output name each judgement item with its skill and its criterion id, and add a quiet mode that keeps today's one-line summary (`CRITERIA: EVALUATED=<n>/<m> JUDGMENT=<count>`). Judging stays with the session and the rubric's owner. Expected files: the audit's report rendering under `src/commands/repo/` and `src/core/rubric/`, their tests, and the README and manual where they describe the audit output, with a changelog line.

### Acceptance

`bun run test:coverage` at the 100% thresholds and the repository's full checks pass; `ki repo audit --repo .` on a repository with judgement items names each with its skill and criterion id, in text and JSON.

### Dependencies

None. Lands only on Kris's yes, with a diff summary, under the switch.

### Open questions

None blocks the first step.

### Repositories

tools-ki.

### Package

`work/ki.tools`.

## Discussion

Planning settles whether the list is on by default or behind a flag, given how long it runs on a Knowledge Base.
