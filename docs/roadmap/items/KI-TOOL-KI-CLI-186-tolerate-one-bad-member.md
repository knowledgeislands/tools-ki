---
ki-id: KI-TOOL-KI-CLI-186
ki-area: CLI
title: Tolerate one bad member
ki-kind: deliver
ki-purpose: corrective
ki-project: tools-burndown
ki-component: territory
ki-priority: high
ki-size: s
ki-assignee: work/ki.tools
ki-horizon: next
ki-status: draft
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-26T02:47:03Z
ki-updated-at: 2026-12-26T20:30:00Z
---

# KI-TOOL-KI-CLI-186: Tolerate one bad member

## Goal

One bad territory declaration or member configuration fails only the territory or member it belongs to: `ki territory list` and `ki territory roots` still answer for every other territory and member, and name the bad one with its reason.

## Context

Two faults, seen failing, show the same shape:

- **TERRITORY-SORT.** On 23 November 2026 at 00:12 GMT one out-of-order `territory_members` entry in tc-principal's `.ki.toml` made `ki territory list` fail for every territory, which emptied the Cairn Wayfinder's territories and hung its captures. The data was fixed in tc-principal (507a0e7); the code still throws for the whole list. At tools-ki a678f82a, `src/core/territory/declaration.ts` raises `territory_members must be sorted ascending` as an error for the whole read.
- **TERRITORY-ROOTS.** `ki territory roots` fails outright on a member whose `.ki.toml` carries `[skills] ki-repo = 1`, where one bad member should fail alone.

Both reached ki.tools on 23 November 2026, the first from a ki.cairn run and the second in the estate round's fifth item from Loreward ([ki.tools at 4626cde0](https://github.com/krisb/ki-cairn-store/blob/4626cde01ce333c44e176ac6b4c90dbab77ccdc3/work/ki/ki.tools/_index.md)). Kris put them first in stage 2 of the switch, the `ki` tools coming back on in stages (24 November 2026, 11:16 GMT, via Kitteth): the held tool updates start with tools-ki's faults, each landing only on his yes with a diff summary. Captured at `next` from the ki.tools reset map ([4.4](https://github.com/krisb/ki-cairn-store/blob/d28c5faeca6ddcf069354dea49e8a645a37d7efb/work/ki/ki.tools/13-reset-map.change.md#44-now-and-held), N1).

## Boundary

- **In:** reading territory declarations and member configurations one at a time, so that a failure is reported against its own territory or member with a non-zero exit, while every good one is still listed; the same for `ki territory list` and `ki territory roots`; tests for an out-of-order member list and a malformed member table.
- **Out:** relaxing the sorted-members rule itself, which stays a declaration error; the Wayfinder's own handling, which is ki.cairn's.

## Pull

### Approach

Read territory declarations and member configurations one at a time, so a failure is reported against its own territory or member with a non-zero exit while every good one is still listed, in `ki territory list` and `ki territory roots`. Today the declaration reader in `src/core/territory/declaration.ts` throws for the whole read. The sorted-members rule stays a declaration error. Expected files: `src/core/territory/declaration.ts`, `src/commands/territory/`, their tests, and the README and manual where they describe the territory commands, with a changelog line.

### Acceptance

`bun run test:coverage` at the 100% thresholds and the repository's full checks pass; `ki territory list` and `ki territory roots` against a fixture estate with one out-of-order member list and one malformed member table list every other territory and member and name the bad ones.

### Dependencies

None. Lands only on Kris's yes, with a diff summary, under the switch.

### Open questions

The exit status when some territories fail and others succeed, and whether `--json` carries the failures beside the results. Planning settles both.

### Repositories

tools-ki.

### Package

`work/ki.tools`.

## Discussion

Planning settles the exit status when some territories fail and others succeed, and whether `--json` carries the failures beside the results.

Open question moved here from ki.tools' Tool adoptions (14) when ki.tools was regrouped for delivery on 3 December 2026; it waits on this record until the work is picked up, and it is the owner's to answer. Stage 2 is this record, then KI-TOOL-KI-CLI-187 and -188, the held tool updates one repository at a time. The `ki` tools are back on in local mode, so stage 2 waits only on Kris's adoption of the three. The step's pinned text is in [Tool adoptions at store `b5d84ddc31ef3a1a856f2377c556c62ebbba25bc`](https://github.com/krisb/ki-cairn-store/blob/b5d84ddc31ef3a1a856f2377c556c62ebbba25bc/work/ki/ki.tools/14-tool-adoptions.change.md#71-questions). The dated checkpoint that held this question for 7 December 2026, KI-TOOL-KI-CLI-213, was merged into this record at the roadmap tidy of 26 December 2026.

**TOOLS-STAGE-2: start the switch's stage 2?**

- **Context.** Kris set the order on 24 November 2026; the `ki` tools are back on in local mode, so stage 2 waits only on his adoption. KI-TOOL-KI-CLI-186's planning settles the exit status when some territories fail and others succeed.
- **Query.** Adopt KI-TOOL-KI-CLI-186 to -188 and build them one at a time, each landing on your yes with a diff summary?
- **Options.**
  - a) (recommended, confidence high - Kris's own order, and each still lands only on his yes) Yes, starting with CLI-186.
  - b) Not yet.

Benefit: high (the dependency-age failures clear) · Cascade: wide (every repository `ki` audits) · Confidence: high · Waits on: Kris's answer
