#!/usr/bin/env bash
# Local mirror of the Release workflow's "Validate requested release" job, run before dispatching it:
#
#   scripts/release-preflight.sh vX.Y.Z
#
# A bad dispatch (tag missing, tag not on origin/main, version mismatch) then fails here, not in Actions,
# where every failed run emails the owner.
set -euo pipefail

version=${1:?usage: scripts/release-preflight.sh vX.Y.Z}
if [[ ! "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  printf 'release preflight: version must be an exact v-prefixed semantic version\n' >&2
  exit 2
fi

git fetch --quiet --no-tags origin main "refs/tags/$version:refs/tags/$version" 2>/dev/null || {
  printf 'release preflight: tag %s is not on origin; push it before dispatching\n' "$version" >&2
  exit 2
}
tag_commit=$(git rev-parse --verify "$version^{commit}")
package_version=$(git show "$tag_commit:package.json" | bun -e 'console.log(JSON.parse(await Bun.stdin.text()).version)')
if [[ "v$package_version" != "$version" ]]; then
  printf 'release preflight: tag %s does not match package version %s\n' "$version" "$package_version" >&2
  exit 2
fi
if ! git merge-base --is-ancestor "$tag_commit" origin/main; then
  printf 'release preflight: tag %s is not on origin/main\n' "$version" >&2
  exit 2
fi
if gh release view "$version" >/dev/null 2>&1; then
  printf 'release preflight: a release for %s already exists\n' "$version" >&2
  exit 2
fi
printf 'release preflight: %s is ready to dispatch (%s)\n' "$version" "${tag_commit:0:9}"
