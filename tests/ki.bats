#!/usr/bin/env bats
# Smoke tests for the shell entry points: bin/ki must find Bun without relying
# on PATH, and install.sh must parse its arguments.

bats_require_minimum_version 1.5.0

setup() {
  ENTRY="$BATS_TEST_DIRNAME/../bin/ki"
  INSTALL="$BATS_TEST_DIRNAME/../install.sh"
}

@test "bin/ki --version runs from a bare PATH" {
  if ! command -v bun >/dev/null 2>&1 &&
    [ ! -x "${HOME:-/nonexistent}/.bun/bin/bun" ] &&
    [ ! -x /opt/homebrew/bin/bun ] && [ ! -x /usr/local/bin/bun ]; then
    skip "bun is not in a location the entry point searches"
  fi
  run env PATH=/usr/bin:/bin "$ENTRY" --version
  [ "$status" -eq 0 ]
  [[ "$output" =~ [0-9]+\.[0-9]+\.[0-9]+ ]] || false
}

@test "install.sh parses as bash" {
  run bash -n "$INSTALL"
  [ "$status" -eq 0 ]
}
