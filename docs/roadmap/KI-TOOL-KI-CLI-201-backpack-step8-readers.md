---
id: KI-TOOL-KI-CLI-201
area: CLI
title: Backpack step 8 readers
kind: deliver
purpose: corrective
priority: medium
size: s
assignee: work/ki.tools
status: in-progress
horizon: now
blocks: []
blocked_by: []
baseline_ref: 6185faa4da77d0a4eefda69068374a7fdf60544f
created_at: 2026-12-02T08:54:13Z
updated_at: 2026-12-02T08:54:13Z
---

# KI-TOOL-KI-CLI-201: Backpack step 8 readers

## Goal

`ki` follows two things step 8 of cairn.summit's Repository shapes (11) put in ki-agent-backpack: a leftover `[skills.ki-trades]` table is skipped as a retired skill rather than failing as unresolvable, and the outside-field list comes from the backpack's tracked `skills/keystone/ki-authoring/assets/outside-fields.json` rather than tools-ki's own copy.

## Context

Step 8 landed on ki-agent-backpack main at `95cc51ddf`..`b610331ea` on 2 December 2026. `ki-repo` warns on a leftover `[skills.ki-trades]` table under STRUCT-2, since no repository keeps a trades area (TRADES-PARK b); tools-ki's declaration reader does not know the skill is retired, so it fails to resolve it. OUTSIDE-FIELDS a set one tracked list of the fields an outside tool defines, read by the checks and the migration script alike; `ki-authoring` keeps it as a language-neutral data file at `bd123a1da`, holding Obsidian's fields, the Agent Skills fields with `argument-hint`, and the site generator's `title` and `date`. KI-TOOL-KI-CLI-198 kept a partial copy in `src/core/work/fields.ts`. Loreward's handoff of 2 December 2026 asked for both.

## Boundary

- **In:** `ki-trades` in `RETIRED_SKILLS`, with a test and the manual; the outside-field list taken from the backpack's data file by tools-ki's existing mechanism for backpack-sourced material, with its drift check.
- **Out:** the `ki-repo` STRUCT-2 warning itself, which is the backpack's; a roadmap record's own `title`, which stays the retired form of `ki-title` in the roadmap reader; the migration script, step 16.

## Dependencies / blocks

None. Follows KI-TOOL-KI-CLI-198.

## Discussion

Taken as a new record rather than as follow-ups under KI-TOOL-KI-CLI-198, which is awaiting review.
