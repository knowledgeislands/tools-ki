---
ki-id: KI-TOOL-KI-CLI-190
ki-area: CLI
title: Change document commands
ki-project: tools-burndown
ki-priority: medium
ki-size: l
ki-assignee: work/ki.tools
ki-status: triage
ki-blocks: []
ki-blocked-by: []
ki-baseline-ref: null
ki-created-at: 2026-11-26T02:47:03Z
ki-updated-at: 2026-12-03T07:19:08Z
---

# KI-TOOL-KI-CLI-190: Change document commands

## Goal

`ki work` writes change documents in the change format's shape, adding and ticking steps, raising, answering and clearing questions, and setting a package's Now, so that sessions stop hand-editing them with one-off scripts.

## Context

Kris asked for this on 22 November 2026, about 08:30 GMT (KI-STEPS, relayed by Bastion through Loreward): a `ki work` veneer with commands such as `ki work step add`, `tick`, `answer`, `query raise` and `clear`, and `now set`. "If the KI tool can help with that, that's great ... at the minute it's a massive single set of scripts." His first step for it is to see the command model and sanity-check it before anything is built ([ki.tools at 9cb97bd6](https://github.com/krisb/ki-cairn-store/blob/9cb97bd64b108d11b9fc7e10c009562c57188c02/work/ki/ki.tools/_index.md)). Captured as triage from the ki.tools reset map ([4.4](https://github.com/krisb/ki-cairn-store/blob/d28c5faeca6ddcf069354dea49e8a645a37d7efb/work/ki/ki.tools/13-reset-map.change.md#44-now-and-held), N5).

## Boundary

- **In:** the command model for writing change documents and a package's state, put to Kris first, then the commands he agrees.
- **Out:** the change format and the work-package standard themselves, which the backpack owns; `ki`'s wider command surface and its split into tools, which ki.summit's Tools veneer (12) carries.

## Dependencies / blocks

The command model goes to Kris before any build. Its place in `ki`'s command surface follows ki.summit's Tools veneer (12) once that settles.

## Discussion

### Open questions

- **KI-STEPS: the command model.** Which commands, their names and what each writes, for Kris's sanity check before implementation. Not yet drafted.

Open question moved here from ki.tools' Tool adoptions (14) when ki.tools was regrouped for delivery on 3 December 2026; it waits on this record until the work is picked up, and it is the owner's to answer. It waits on ki.summit's Tools veneer layout (29).

**KI-STEPS: draft the `ki work` command model?**

- **Context.** Kris asked on 22 November for `ki work` commands such as `step add`, `tick`, `answer`, `query raise`, `clear` and `now set`, and to see the command model before anything is built. Not yet drafted; Tools veneer layout (29) gives the work model one home, `ki-work`.
- **Query.** Draft the command model into KI-TOOL-KI-CLI-190 for your sanity check, building nothing?
- **Options.**
  - a) (recommended, confidence medium - drafting writes no code, but the command names may shift while Tools veneer layout (29) is in review) Yes, now.
  - b) After Tools veneer layout (29) is agreed.

Benefit: medium · Cascade: contained · Confidence: medium (Tools veneer layout (29) agreed settles it) · Waits on: none
