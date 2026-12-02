---
ki-id: KI-TOOL-KI-CLI-202
ki-area: CLI
title: Banner do and defer
ki-kind: deliver
ki-purpose: capability
ki-priority: high
ki-size: m
ki-assignee: work/ki.tools
ki-status: in-progress
ki-horizon: now
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: c8210e248489ccae243ee1e325bff386de4f3c8e
ki-created-at: 2026-12-02T14:02:21Z
ki-updated-at: 2026-12-02T14:02:21Z
---

# KI-TOOL-KI-CLI-202: Banner do and defer

## Goal

`ki work banner` shows each holder's open work as do and defer, to the fixed forms Gilder agreed for the backpack's `ki-coordination` and `ki-work-package`: the counts line `🤖 <n> do · <n> defer · 👤 <n> do · <n> defer · ⛔ <n> blocked · 🅿️ <n> parked`, with `· 📥 <n> to accept` in Project work, and items reading `<glyph> do` or `<glyph> defer`, each deferred item naming its holder and its release.

## Context

Kris decided on 2 December 2026, under ki.summit's Query priority (33) in the Cairn store, to roll do and defer out everywhere now. Loreward relayed the decision, and Gilder fixed the exact text for the backpack, relayed by the quartermaster's coordinator the same day: queued is gone as a view; do replaces running for an agent and "with you" for Kris; blocked and parked keep their meanings; the banner heading and its seven states are unchanged; the hold lines are unchanged and a finished package prints no counts line. In a change document an open item is do unless it ends with a Defer clause, `**Defer:** <holder> · until <YYYY-MM-DD>[ <HH:MM> UTC]` or `**Defer:** <holder> · after [<change title> (<n>)](<path>)[ step <k>]`; an open question without one is the owner's do, and an unticked step without one is the package worker's do. The original banner was KI-TOOL-KI-CLI-182, at `d185bda8` and `62702f3b`, since accepted and pruned.

## Boundary

- **In:** the counts line and items to Gilder's forms; Defer clauses read on questions, in both the heading and the numbered shape, and on unticked steps; releases rendered in local time, another package's change named by its package id; `📥 <n> to accept` from the package's `ki-records` in Project work; `--do` and `--defer` in place of `--running` and `--queued`; the manual, README and changelog.
- **Out:** the backpack's standard, output style and Stop hook, which are Gilder's; the coordinator's `defer <thing> until <time or work>` owner word, which writes the clause; bringing any package's change documents into line; the art scroll's words, which are Cairn's.

## Dependencies / blocks

None. Builds on KI-TOOL-KI-CLI-182's renderer.

## Discussion

Built in the `ferris/banner-do-defer` worktree off `origin/main` at the baseline.
