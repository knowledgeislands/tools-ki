---
ki-id: KI-TOOL-KI-CLI-233
ki-area: CLI
title: Drop old file names
ki-kind: deliver
ki-project: tools-burndown
ki-purpose: capability
ki-priority: low
ki-size: s
ki-assignee: work/ki.tools
ki-status: cancelled
ki-resolution: rejected
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-12-24T16:06:09Z
ki-updated-at: 2026-12-24T16:06:09Z
---

# KI-TOOL-KI-CLI-233: Drop old file names

## Goal

`ki` reads only lowercase kebab-case file names once every territory has migrated, so the rename window is closed and no reader carries the old-name fallback.

## Context

The file-name rule (`ki-repo` standard 4.1.4) fails a note whose name is not kebab-case, and every reader, `ki` included, reads the old form and the new while names migrate. KI-TOOL-KI-CLI-220's shared resolver (`resolveByName` and `resolveRelative` in `src/core/filesystem/names.ts`) holds the fallback, and its Out line leaves dropping it to a later release once every territory is clean. ki.apex's Lowercase file names change closed with this as its last step; every territory but one has migrated.

## Boundary

- Renaming any file in any repository.
- Exempt and record names, which have no second form.

## Pull

### Approach

Remove the old-form branch from the shared resolver, with its warning, and release it in a version whose notes say the old names are no longer read.

### Acceptance

A store or repository file found only by its old name is not found, and `ki`'s release notes say so.

### Dependencies

- Waits for every territory's repositories to pass `FOLDER-2` (the hold).
- `ki-agent-backpack`: the sentence in `ki-repo` standard 4.1.4 that every reader takes both names changes in the same release, through Gilder.

### Open questions

None.

### Repositories

- `tools-ki`

### Package

ki.tools, kept by Ferris.

## Cancelled

Cancelled as agreed: the old file names are not being dropped under this record, and `ki` keeps its fallback.

## Discussion

### Why a hold

The last territory migrates only after an outside event, more than a day away, so the work waits here, not in a package. ki.apex's territory order and window end apply: the window ends when every territory is done, never on a date.
