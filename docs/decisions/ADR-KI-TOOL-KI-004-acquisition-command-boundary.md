---
ki-id: ADR-KI-TOOL-KI-004
title: 'Acquisition command boundary'
date: 2026-09-30
ki-status: current
ki-decision-type: architecture
ki-decision-type-url: https://knowledgeislands.info/specifications/decision-records/adr
ki-decision-depends-on:
  - ADR-KI-TOOL-KI-001
---

# ADR-KI-TOOL-KI-004: Acquisition command boundary

## Context

The `ki` executable hosts acquisition commands and their repository-facing output. Granola processing currently ships with that executable, while acquisition implementations may change more often than core repository operations. An external command convention like Git's executable dispatch could let independently released acquisition tools provide command families, but it would introduce discovery, version compatibility, trust, error-reporting, and installation boundaries that the current CLI does not define.

## Decision

We keep acquisition commands, including Granola, in the main `ki` codebase and release for the present architecture. Command grammar and human-facing reporting remain owned by the CLI host; acquisition processing stays behind typed core boundaries. We do not dispatch unknown commands to executables on `PATH` or treat an executable named like `ki-acquire-granola` as a registered extension.

## Consequences

- Acquisition processing changes currently require a new `ki` release.
- Core acquisition modules should remain separable from command registration and presentation so a later extraction does not require untangling CLI output from processing.
- An external-command model remains a possible architecture change, not an implied compatibility promise. Adopting it would require a separate decision covering explicit registration, executable trust, versioned inputs and outputs, error semantics, and release ownership before any dispatch behaviour changes.

## References

- [ADR-KI-TOOL-KI-001](ADR-KI-TOOL-KI-001-typescript-native-command-host.md) — the native command host.
