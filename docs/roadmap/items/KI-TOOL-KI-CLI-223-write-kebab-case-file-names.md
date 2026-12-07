---
ki-id: KI-TOOL-KI-CLI-223
ki-area: CLI
title: Write kebab-case file names
ki-project: tools-burndown
ki-priority: medium
ki-size: s
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: [KI-TOOL-KI-CLI-225]
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-07T15:10:00Z
ki-updated-at: 2026-12-07T15:10:00Z
---

# KI-TOOL-KI-CLI-223: Write kebab-case file names

## Goal

Every `ki` command that creates a file from a title writes a lowercase kebab-case name.

## Context

Kris, 7 December 2026: file names should move gradually to lowercase kebab-case, not all at once. The rule is [repository standard 4.1.4, File names](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names); the plan is ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3. Phase 2 of that plan is the tooling that reads both forms while names move, which is this record's part of it. A note, a Harbour delivery and a change document are named from a title, and new files follow the rule from now on. The rule is lowercase letters and digits joined by single hyphens, then any extensions; a leading underscore and an ISO 8601 basic timestamp keep their form, and each type of document keeps the pattern its format sets, as `[<name>.]<type>.md` or `<type>[-<name>].md`.

## Boundary

- **In:** the slug used by each command that makes a file from a title, one shared function; tests for spaces, capitals, underscores, punctuation and repeated hyphens; the manual and README where they show a created name.
- **Out:** renaming existing files; record names, which the standard leaves to question 1 of the change (record identifiers keep their capitals pending Kris's answer).

## Discussion

None.
