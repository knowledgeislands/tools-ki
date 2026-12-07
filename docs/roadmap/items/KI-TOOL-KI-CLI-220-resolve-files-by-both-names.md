---
ki-id: KI-TOOL-KI-CLI-220
ki-area: CLI
title: Resolve files by both names
ki-project: tools-burndown
ki-priority: medium
ki-size: m
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: [KI-TOOL-KI-CLI-225]
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-07T15:10:00Z
ki-updated-at: 2026-12-07T15:10:00Z
---

# KI-TOOL-KI-CLI-220: Resolve files by both names

## Goal

Wherever `ki` finds a file by a name it holds, it tries the lowercase kebab-case name first and the old name second, warning once on the old, and fails naming both when both exist.

## Context

Kris, 7 December 2026: file names should move gradually to lowercase kebab-case, not all at once. The rule is [repository standard 4.1.4, File names](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names); the plan is ki.apex change 70, Lowercase file names (`work/ki/ki.apex/70-lowercase-file-names.change.md`), step 3. Phase 2 of that plan is the tooling that reads both forms while names move, which is this record's part of it. A format standard found for a `ki-document-type` word, a note found by its link, a roster or package file: each is found by a name `ki` holds, and each must find the kebab-case file or the old one while names move. [KI-TOOL-KI-CLI-215](KI-TOOL-KI-CLI-215-kb-lowercase-zone-keys.md) does this for the Knowledge Base zone keys and folders: a new key preferred, an old key alone warned on, both forms an error. This record applies the same shape to every file lookup in `ki`.

## Boundary

- **In:** a shared lookup that takes the kebab-case name, then the old name, with one warning naming the file and its replacement; an error naming both paths when both exist; every existing by-name lookup moved onto it; tests, at 100% coverage.
- **Out:** renaming any file; exempt names, which the standard fixes ([4.3](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/keystone/ki-repo/references/standard-repository.md#414-file-names)) and which have no second form to try; dropping the old-name fallback, which a later release does once every territory is clean.

## Discussion

None.
