---
ki-id: KI-TOOL-KI-CLI-205
ki-area: CLI
title: Conform in a worktree
ki-project: tools-burndown
ki-priority: medium
ki-size: m
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-03T07:02:00Z
ki-updated-at: 2026-12-03T07:19:08Z
---

# KI-TOOL-KI-CLI-205: Conform in a worktree

## Goal

`ki repo conform`, and the other `ki repo` commands that write, run in a linked Git worktree of a registered repository, acting on that worktree's files, so that work can be rebased and conformed in a worktree and then fast-forwarded onto the primary checkout.

## Context

On 3 December 2026 Wayland found that `ki repo conform` refuses to run in a Git worktree, because the registry ties each repository to its primary checkout. Loreward passed it to ki.tools the same day. The refusal gets in the way of the house rule to rebase in a worktree, never on a primary checkout, and then fast-forward: a branch whose conform step lands the shared scripts or rubrics cannot be prepared there, so the step falls back to the primary checkout.

## Boundary

- **In:**
  - recognising a linked worktree of a registered repository by its common Git directory and identity, rather than by its path;
  - running `ki repo` audit and conform against the worktree's own files;
  - tests, help, the manual and the changelog.
- **Out:**
  - registering worktrees in the registry, which keeps one primary checkout per repository;
  - checkouts that belong to no registered repository;
  - a release, which waits on Kris and the `ki` tools switch-on.

## Discussion

Captured as triage for Kris to adopt or cancel. Sized `m` because the registry's checkout lookup is shared by several `ki repo` commands; planning settles which of them, beyond conform, need the same change.
