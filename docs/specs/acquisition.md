# Retired knowledge package acquisition — ACQUIRE

Acquisition has moved to the Inbox's `ki-muninn` (krisb/inbox), which now owns ChatGPT packaging and Granola acquisition. The `ki acquire` command, its adapters and their backpack metadata parsing are removed from `ki`. Running `ki acquire` prints one line naming the new home and exits 1, until the `ki-<name>` extension mechanism lets `ki muninn` run it; `src/tests/cli/root/help.test.ts` — `answers a moved command with one line naming its new home` verifies that pointer. See the [Specifications index](_index.md) for corpus conventions and registered prefixes.

## Reserved

- ACQUIRE-001, ACQUIRE-002, ACQUIRE-003, ACQUIRE-004, ACQUIRE-005, ACQUIRE-006, ACQUIRE-007, ACQUIRE-008, ACQUIRE-009, ACQUIRE-010, ACQUIRE-011, ACQUIRE-012, ACQUIRE-013, ACQUIRE-014, ACQUIRE-015, ACQUIRE-016, ACQUIRE-017, ACQUIRE-018, ACQUIRE-019

## Gaps

No unbuilt candidate behavior is in scope for this area.
