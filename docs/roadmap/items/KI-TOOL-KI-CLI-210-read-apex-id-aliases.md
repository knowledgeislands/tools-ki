---
ki-id: KI-TOOL-KI-CLI-210
ki-area: CLI
title: Read apex id aliases
ki-kind: deliver
ki-purpose: capability
ki-project: cairn
ki-priority: high
ki-size: m
ki-assignee: work/ki.tools
ki-status: done
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: 877702cafb09689c4f62cca4ab59d7badbca6055
ki-created-at: 2026-12-04T19:00:00Z
ki-updated-at: 2026-12-19T12:00:00Z
---

# KI-TOOL-KI-CLI-210: Read apex id aliases

## Goal

`ki work` resolves every old top id, `<x>.summit` and True North's `fam.summit`, to its new one, `<x>.apex` and `tn.apex`, in every form built on it, for good, so that the readiness gate's third check, "`ki work` resolves each alias form to its new id", passes on sol and terra before the Cairn store moves.

## Context

cairn.summit's Summit to Apex (20), step 4, set for Ferris on 4 December 2026: the top package of a territory and of the work tree is renamed from summit to apex, lower case everywhere. Its 4.3 sets the aliases by rule, not by list: `<x>.summit` becomes `<x>.apex` wherever it stands as an id or path, with `fam.summit` and `tn.summit` becoming `tn.apex`, covering sub-packages (`5ge.summit+hnr-offer`), seats (`cairn.summit@voice`), meetings (`meeting:cairn.summit.voice`), designs (`cairn.summit-forge`) and every path beneath `work/<territory>/<top>/` and `meetings/<top>/`. The read aliases never expire; `ki work` resolves them with a note. Its 4.4 gates every store write on the readers reading both forms, so `ki work` must read the store as it stands now and as it stands after the move.

Source: Summit to Apex (20), sections 4.3, 4.4 and 5, in the Cairn store at `work/cairn/cairn.summit/20-summit-to-apex.change.md`, revised 2026-12-04T18:55:00Z.

## Boundary

- **In:** one alias rule shared by every `ki work` reader; `ki work banner` by package id, sub-package, seat or path, and `--meeting` by id, `meeting:` id or folder; the banner's open-meeting count and Defer and Blocked links; `ki work status`'s `ki-id` and `ki-parent`; `ki work base`'s store inputs; a read-only `ki work resolve` for the gate; tests, help, the manual, the README and the changelog.
- **Out:** the store's move and its alias table, which are Kitteth's; the Wayfinder's aliases; the `ki-work-package` rubric and checker; renaming `summit` in tools-ki's tests and history; a release.

## Pull

### Approach

A pure alias rule in `src/core/work/aliases.ts`: `apexForm` reads an id or path in its new form, and `aliasForms` lists the forms to try, the name as given first, then its apex form, then its summit forms, True North's under `fam` as well as `tn`. Each reader tries the given form first, so a store not yet moved reads exactly as before, and a moved store finds an old id under its apex.

### Acceptance

- Each of the 39 distinct old forms found in the store on 4 December reads as its new form, and the plain word, field names and tags are left alone.
- Against a scratch clone with the move applied, `ki work resolve` gives every alias form its new id and finds each package, meeting and path; `ki work banner` reads an old package, sub-package, seat, path and meeting id with a note.
- Against the store as it stands, `ki work status --all --format json` is identical before and after the change.
- `bun run test:coverage` passes at 100% and the repository's checks are clean.

### Dependencies

- None: the store's move waits on this record, not the other way round.

### Open questions

None.

### Repositories

tools-ki only.

### Package

cairn.summit's Summit to Apex (20), step 4; keeper Ferris.

## Review

### Delivered

Delivered at `4de7f473` on baseline `877702ca`. Nothing excluded from the boundary.

### Change Summary

- `src/core/work/aliases.ts`: `apexForm`, `aliasForms`, `sameWork` and `existingAlias`.
- `src/core/work/package.ts`: `locateWorkPackage` tries each alias form and takes a seat's `@<role>`, returning the folder's id; `locatePackagePath` finds a package by a path from the working directory, then the store; session meetings are found by id, `meeting:` id or folder, an aliased one noted; the open-meeting count and Defer and Blocked links read old ids and folders.
- `src/core/work/status.ts`: an old `ki-id` or `ki-parent` is read as its folder's id with a warning, and a top-level `ki-parent` naming an old top id places the package beneath its apex.
- `src/core/work/base.ts`: a store input is found under its alias forms.
- `src/core/work/resolve.ts` and `src/commands/work/index.ts`: `ki work resolve <name>...`, text or `ki/work-resolve/v1` JSON, and the banner's notes.
- `src/core/work/aliases.test.ts` and `src/tests/cli/work/apex.test.ts`; `man/ki.1`, `man/ki.commands.json`, `README.md`, `CHANGELOG.md` and the inventory test.

### Verification

- `vitest run --coverage`: 92 files, 1,464 tests passed; 100% statements, branches, functions and lines.
- `tsc --noEmit`, `biome check`, `knip`, `syncpack format --check`, `mandoc -T lint man/ki.1` and the command-inventory check: clean. `ki repo audit --repo .`: one FAIL, DEPS-1 on knip 6.47.0, standing on `main` before this change.
- On sol, against a scratch clone of the store at `9b7be4d30`: `ki work status --all --format json` was identical with and without the change. With the move simulated on a second clone, its 15 top folders renamed and the entry files' `ki-id` and `ki-parent` rewritten, body links and `ki-inputs` left as they were, `ki work resolve` gave all 39 forms their new ids, finding 35 in the store; the 4 it did not find are the three design ids and `ki.summit+governor`, which name nothing in `work/` or `meetings/`. `ki work status --view tree` placed all 24 packages with no warning, `ki work banner` read `ki.summit`, `fam.summit`, `cairn.summit@voice`, `5ge.summit+hnr-offer`, a summit path and `meeting:fam.summit.legal-agenda` with notes, and `ki work base` gave the same verdicts on both clones.
- Re-run at HEAD `282c56f7`: whole suite with coverage, 110 files, 1,871 tests passed at 100%.
- Follow-up fix a4888cad: `ki work resolve` now reports the id the store holds, an alias only finding it, so before the move `ki.summit`, `ki.apex` and `tn.apex` answer the summit folders' ids and after it the apex ids. Against the real store, read-only: `ki.summit` gave `ki.summit`; `tn.summit` and `tn.apex` gave `tn.summit`; `ki.apex` gave `ki.summit`; `meeting:fam.summit.legal-agenda` gave itself. Tests cover the unmoved and moved fixtures; `vitest run --coverage` held 100%, with `tsc`, `biome` and `knip` clean.

### Outstanding concerns

- The run on terra waits on terra pulling `tools-ki`; the gate's third check is Kitteth's on both Macs.
- The real move script was not yet in the store, so the move was simulated; the gate's run uses Kitteth's script.
- `ki work banner tn.apex` stops on the store's own state, not the aliases: `tn.apex`'s `ki-repositories` names `fam/family-principal-legacy`, which is not in sol's local registry, as it does today under `tn.summit`.

### Post-change review

The goal holds against Summit to Apex (20), 4.3: every alias form reads as its new id, and the store as it stands reads exactly as before, which the identical status report shows. The scope held: nothing outside tools-ki was touched and no store was written. Regression risk is low: each reader tries the name as given before any alias, so an alias is only ever a fallback, and `ki work resolve` is new.

### Mini recap

`ki work` reads summit and apex ids alike, ready for the readiness gate's third check. Proposed learning: trying the given form first, then its aliases, lets one reader serve a store on both sides of a rename without a switch-over date.

## Done

Accepted 19 December 2026 by Kris, on a question card through Kitteth, after an independent review by Kitteth's reviewer that passed the record against its code and tests. Accepted for its code only: the readiness gate's third check, that `ki work` resolves each alias form to its new id, and the run on terra stay open, and are carried as a new triage record, KI-TOOL-KI-CLI-230.

## Discussion

### Design ids

`ki work` reads no design catalogue, so a design id such as `cairn.summit-forge` gets its new form from `ki work resolve` but is never found in the store; the design index is Limner's to rename at step 9.
