---
ki-id: KI-TOOL-KI-CLI-187
ki-area: CLI
title: Audit names its findings
ki-kind: deliver
ki-purpose: capability
ki-project: tools-burndown
ki-component: repo
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: rejected
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-26T02:47:03Z
ki-updated-at: 2026-12-27T20:00:08Z
---

# KI-TOOL-KI-CLI-187: Audit names its findings

## Goal

`ki repo audit` lists the judgement items each skill's rubric leaves for review, by skill and criterion id, instead of only counting them, so a session can work through them without reading every rubric by hand; and `ki repo audit --concise` names each failing check by id, with its repository, in its one summary per repository, so a failure can be found without re-running the audit in full.

## Context

At tools-ki a678f82a the audit's summary line ends `CRITERIA: EVALUATED=<n>/<m> JUDGMENT=<count>` and names none of the items. Eugene found that an agent therefore runs the work of each skill's rubric itself (AUDIT-SUMMARY), and the same ask came again in the estate round as AUDIT-JUDGE-LIST ([ki.tools at 4626cde0](https://github.com/krisb/ki-cairn-store/blob/4626cde01ce333c44e176ac6b4c90dbab77ccdc3/work/ki/ki.tools/_index.md)). Kris put it in stage 2 of the switch with the other tools-ki faults. Captured at `next` from the ki.tools reset map ([4.4](https://github.com/krisb/ki-cairn-store/blob/d28c5faeca6ddcf069354dea49e8a645a37d7efb/work/ki/ki.tools/13-reset-map.change.md#44-now-and-held), N2).

The concise form has the matching gap. Reproduced at tools-ki a185f03e (ki 0.34.0), `ki repo --repo . audit --concise` prints only `summary: KI REPO AUDIT on tools-ki PASS=15 WARN=2 FAIL=1 · FINDINGS: FAIL=1 WARN=47 · CRITERIA: EVALUATED=239/292 JUDGMENT=157` and `ki: error: repository audit found failures`; the failing check is not named, though the flag help reads "render only one final summary per repository". Both are the audit's report rendering naming what it counts, so they are one record.

## Boundary

- **In:** the audit's text and JSON output naming each judgement item, its skill and its criterion id, and a quiet mode that keeps today's one-line summary; the concise summary naming each FAIL check id, with an unscoped default of the failures only; tests for each.
- **Out:** the full-mode findings layout; judging the items, which stays with the session and the rubric's owner; the rubrics' content, which is each skill's.

## Pull

### Approach

Make the audit's text and JSON output name each judgement item with its skill and its criterion id, and add a quiet mode that keeps today's one-line summary (`CRITERIA: EVALUATED=<n>/<m> JUDGMENT=<count>`), and make `--concise` name each failing check id with its repository. Judging stays with the session and the rubric's owner. Expected files: the audit's report rendering under `src/commands/repo/` and `src/core/rubric/`, their tests, and the README and manual where they describe the audit output, with a changelog line.

### Acceptance

`bun run test:coverage` at the 100% thresholds and the repository's full checks pass; `ki repo audit --repo .` on a repository with judgement items names each with its skill and criterion id, in text and JSON, and `ki repo audit --repo . --concise` on a failing repository names each failing check id.

### Dependencies

None. Lands only on Kris's yes, with a diff summary, under the switch.

### Open questions

None blocks the first step.

### Repositories

tools-ki.

### Package

`work/ki.tools`.

## Cancelled

Cancelled on 27 December 2026 with Kris's agreement, in the Knowledge Islands roadmap cut: it is report polish, and the audits work. It leaves no outstanding change.

## Discussion

Folded in at the roadmap tidy on 27 December 2026: KI-TOOL-KI-CLI-236 (Concise audit check ids), captured by Ferris on 27 December 2026 from the daily estate audit's report.

Planning settles whether the list is on by default or behind a flag, given how long it runs on a Knowledge Base.
