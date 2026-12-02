---
id: KI-TOOL-KI-CLI-199
area: CLI
title: Project sources store role
kind: deliver
purpose: corrective
priority: medium
size: s
assignee: owner
status: triage
horizon: next
blocks: []
blocked_by: []
baseline_ref: null
created_at: 2026-12-02T08:37:00Z
updated_at: 2026-12-02T08:37:00Z
---

# KI-TOOL-KI-CLI-199: Project sources store role

## Goal

tools-ki's configuration check lets a project repository declare `store_roles = ["sources"]`, the `sources` role only, so its source-mirror checks apply wherever `sources` is declared.

## Context

cairn.summit's Repository shapes (11) decided STORE-ROLES a (Kris, 2 December 2026): a project repository may declare the `sources` store role, and `ki-repo-kb`'s source-mirror rules apply wherever it is declared (section 4.8). The build of KI-TOOL-KI-CLI-198 found that tools-ki's configuration check still rejects `store_roles` in a project repository.

## Boundary

- **In:** accepting `store_roles = ["sources"]` in a project repository's `.ki.toml`, refusing any other role there, and running the source-mirror checks where `sources` is declared; tests and the manual.
- **Out:** the skill side, `ki-repo` and `ki-repo-kb`, which is step 8 of Repository shapes (11), Loreward's.

## Dependencies / blocks

None. Related to KI-TOOL-KI-CLI-198.

## Discussion

Found by Ferris's (ki.tools) build of KI-TOOL-KI-CLI-198 on 2 December 2026. Untriaged: adopt it under `ki-work next`.
