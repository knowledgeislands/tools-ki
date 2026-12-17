---
ki-id: KI-TOOL-KI-CLI-227
ki-area: CLI
title: Signed tap pull requests
ki-project: tools-burndown
ki-kind: deliver
ki-purpose: corrective
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: obsolete
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-10T01:10:00Z
ki-updated-at: 2026-12-17T09:06:48Z
---

# KI-TOOL-KI-CLI-227: Signed tap pull requests

## Goal

The release bot's formula pull requests to knowledgeislands/homebrew-tap merge on Kris's approval alone, with no admin override.

## Context

The tap's main-branch rule asks for extra approval on changes nobody is attributed for. The ki-tools-release-bot app's commit on [homebrew-tap#60](https://github.com/knowledgeislands/homebrew-tap/pull/60), ki 0.24.0, was unsigned. Kris's approval, given through `gh`, did not clear the rule, so on 10 December 2026 the pull request was merged with the admin override on Kris's word (TAP-ADMIN a, ki.tools change 13).

## Boundary

- **In:**
  - commits that the propose-tool-releases workflow writes through the GitHub API as the app, which GitHub then signs and verifies;
  - or another documented way for an approval to satisfy the rule;
  - and a check on the next tap pull request that it merges without an override.
- **Out:**
  - relaxing the tap's rule without Kris's decision;
  - the release workflow in tools-ki itself.

## Cancelled

Cancelled 17 December 2026 as obsolete, on Kris's decision RELEASE-LOCAL a (cairn.apex change 86), which retires the `ki-tools-release-bot` GitHub App. No App writes tap pull requests any more: tools-ki's `scripts/post-release.ts` opens the formula pull request as Kris, runs the tap's CI on its branch and merges it with Kris's admin bypass once that CI passes, the same override the tap's own guidance already used. The tap's branch rule is unchanged. Nothing is left outstanding here.

## Discussion

Find out first which of these the rule needs: a verified signature or a named approver. Do not change the rule; a change to it is Kris's decision.
