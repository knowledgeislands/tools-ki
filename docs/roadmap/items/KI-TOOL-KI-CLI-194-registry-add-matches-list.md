---
ki-id: KI-TOOL-KI-CLI-194
ki-area: CLI
title: Unavailable entries explained
ki-project: tools-burndown
ki-priority: medium
ki-size: m
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: merged
ki-resolution-target: KI-TOOL-KI-CLI-186
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-26T03:10:02Z
ki-updated-at: 2026-12-27T13:26:46Z
---

# KI-TOOL-KI-CLI-194: Unavailable entries explained

## Goal

`ki registry add` refuses a declaration that `ki registry list` cannot read, naming what is missing, and `ki registry list` says why any entry it reports as unavailable is unavailable. The audit agrees with it: an unavailable entry is reported as not audited, with that reason, rather than counted as a failed repository with `EVALUATED=0/0`, and `ki repo --estate audit` audits the same set of repositories the estate selects elsewhere, leaving a repository out only by a stated rule.

## Context

Two registry faults, both seen failing at tools-ki d1dfcc4c on 26 November 2026, run from source against a scratch state home:

- **Add accepts what list cannot read.** `ki registry add` checks only `[skills.ki-repo]`'s `repository` and kind (`declaredRepositoryIdentity` in `src/core/configuration/declaration.ts`). `ki registry list --format json` reads the fuller metadata (`declaredRepositoryMetadata`: `title`, `description`, `repo_code`, `visibility`). A `.ki.toml` with `[repo] backpacks`, `repository`, `repo_type` and `primary_shape` but none of those four was registered with exit 0, and list then reported it `"state": "unavailable"` with exit 1. Text `ki registry list` printed its path with exit 0, so the two formats disagree.
- **Unavailable without a reason.** `registryReport` in `src/core/storage/registry-report.ts` catches every error, including an identity mismatch, and returns `state: 'unavailable'` with every field null and no reason, so the error that names the missing field is lost.

Both were met on 14 November 2026, when family-principal's first declaration lacked `repo_code` and ki's registry read it as unavailable without saying why ([the walk-through's record](https://github.com/krisb/ki-cairn-store/blob/0fcaeeb81c3508f066768f018ae4948855c78f70/record/20261114T1635Z-the-walk-through-and-the-renames.md), "Left, for the tooling check"). They were then held on ki.summit as "Tool gaps on no roadmap" (RECORD-OPEN-POINTS, points 6 and 14; [ki.summit at 1eb84ae5](https://github.com/krisb/ki-cairn-store/blob/1eb84ae526e0f31e594ab6fb1bc876cd5997342c/work/ki/ki.summit/_index.md)), to be released when captured with ki.tools. They share one code path, so they are one record.

The estate audit meets the same entries. Reproduced at tools-ki a185f03e (ki 0.34.0), from ki's own output only: `ki registry list --format json` shows `tn-principal-legacy` with `"state": "unavailable"` and null title, repo code and type, and `ki repo --estate audit --concise` then prints `summary: KI REPO AUDIT on tn-principal-legacy PASS=0 WARN=0 FAIL=1 · FINDINGS: FAIL=1 · CRITERIA: EVALUATED=0/0 JUDGMENT=0`, the REPO-SEL-1 "Repository auditable" finding of `unauditableRepository` in `src/core/repository/operations/audit.ts`, with no reason. The same run audited 89 repositories where `ki territory roots --estate` lists 88, the extra one being that unavailable entry (`selectRepositorySkillsReporting` with `reportAbsent`); nothing in `src/` or the README gives the estate audit an exclusion rule, so a daily audit that means to skip some repositories cannot say so. Which repositories the daily audit means to exclude needs confirming with its owner. All three read the registry's unavailable state, so they are one deliverable.

## Boundary

- **In:** `ki registry add` validating a declaration with the same reader `ki registry list` uses, and failing with that reader's message; an unavailable entry in `ki registry list --format json` carrying its reason, under the `ki/registry/v1` schema or a successor; text and JSON list agreeing on which entries are unavailable; the audit reporting an unavailable entry as not audited with its reason; deciding and documenting whether the estate audit has an exclusion rule (a registry flag or a selector) and making `--estate audit` honour it; tests for each.
- **Out:** what `[skills.ki-repo]` requires, which `ki-repo` owns; repairing or removing existing registrations, which `ki repo conform` and the owner do; the contents of the repository an entry names; the concise audit naming check ids, which KI-TOOL-KI-CLI-187 carries.

## Cancelled

Merged into KI-TOOL-KI-CLI-186, Bad entries named, the rest answered,: Both make one unreadable entry, a territory, member or registration, fail alone and say why, while every other entry still answers. Its goal, context and boundary are folded there.

## Discussion

Folded in at the roadmap tidy on 27 December 2026: KI-TOOL-KI-CLI-235 (Unavailable entry audit failure) and KI-TOOL-KI-CLI-234 (Estate audit scope), both captured by Ferris on 27 December 2026 from the daily estate audit's report.

Planning settles whether the reason is a new field in `ki/registry/v1` or a schema bump, how text list shows an unavailable entry, and whether `ki repo conform`, which also records a root, gets the same check. Captured as triage for Kris to adopt or cancel.
