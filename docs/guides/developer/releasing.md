# Release tools-ki

The `ki-repo-tools` release-readiness checklist owns common release checks; this guide provides KI's signed-archive procedure and exact handoffs.

## When to release

Release timing follows the `ki-repo-tools` [release-on-demand policy](https://github.com/knowledgeislands/ki-agent-backpack/blob/main/skills/repository/ki-repo-tools/references/standards-release-readiness.md#release-on-demand): hold releases by default and do not release after each change, and close delivered work without waiting for a release. The steps below apply only once a release is due under that policy. To use unreleased capability on your own machine, [rebuild the local `ki` from `main`](local-development.md#rebuild-the-local-ki-from-main) instead. For the whole cascade across the Knowledge Islands tooling projects - release, the tap formula and the website, each repository's `ki` pin, and the owner's machines - see Arcadia's [Release Cascade](https://github.com/knowledgeislands/ki-principal/blob/main/Admin/Operations/Processes/Release%20Cascade.md) overview.

Each `ki` release carries one exact backpack commit, pinned with its archive digest in `src/core/storage/registry.ts`, and `ki bootstrap` installs that commit. A Backpack change, such as a new skill or a stricter rubric criterion, therefore reaches a repository's CI only after this pin moves, a release ships it, and that repository's `ki` pin moves to the release. Before releasing, bump the backpack pin in its own `fix(bootstrap)` commit if the backpack has moved since the last release.

`tools-ki` releases compiled archives for `darwin-arm64`, `darwin-x64`, and glibc `linux-x64`.

Each release contains three `ki-vX.Y.Z-<target>.tar.gz` archives, each holding only `ki` and `man/ki.1`, plus the Ed25519-signed `ki-checksums.txt` manifest and `ki-checksums.txt.sig` signature.

The public installer embeds the stable release public key, verifies the manifest signature before it downloads an archive, verifies the archive checksum and layout, then stages and installs the executable and manual. It therefore needs no checkout or separately downloaded key.

The installer requires an OpenSSL implementation with Ed25519 `pkeyutl -rawin` support. On macOS it automatically uses Homebrew's `openssl@3` when the system OpenSSL is too old; otherwise install it with `brew install openssl@3`, or point `KI_OPENSSL` at an appropriate OpenSSL executable.

## Create the signing key

Create the key pair once on a trusted development machine.

```sh
key_dir="$HOME/Documents/ki-release-key"
umask 077
mkdir -p "$key_dir"
test ! -e "$key_dir/ki-release-signing-key.pem" || {
  echo "A signing key already exists at $key_dir; stopping without overwriting it."
  exit 1
}
openssl genpkey -algorithm ED25519 -out "$key_dir/ki-release-signing-key.pem"
openssl pkey -in "$key_dir/ki-release-signing-key.pem" -pubout -out "$key_dir/ki-release-signing-public.pem"
chmod 600 "$key_dir/ki-release-signing-key.pem"
chmod 644 "$key_dir/ki-release-signing-public.pem"
```

Keep `ki-release-signing-key.pem` private: do not commit it, paste it into chat, or send it by email.

The public-key file is safe to commit and distribute. Copy it into the tracked trust-anchor file and commit it with release-maintenance work:

```sh
cp "$key_dir/ki-release-signing-public.pem" release/ki-release-signing-public.pem
```

The tracked [public key](../../../release/ki-release-signing-public.pem) must match the private key stored in GitHub; the workflow compares them before it signs a release.

## Configure the solo-maintainer release environment

The release workflow reads `KI_RELEASE_SIGNING_KEY` only from a GitHub Actions **environment secret**. Do not create it as a general repository secret: a release tag could otherwise select workflow code that reads it.

This is the active configuration for a sole maintainer; it does not need a second GitHub account:

1. Open **Settings** → **Environments** → **New environment** and name it `release`.
2. Under deployment branches and tags, select **Selected branches and tags**, add a **Branch** rule, and enter `main`. Do not allow tags or other branches to deploy.
3. Do not configure **Required reviewers** while this is a solo-maintainer repository: a required review would prevent you from completing a release.
4. Under **Environment secrets**, add `KI_RELEASE_SIGNING_KEY` and paste the private PEM file contents. Never paste that file into chat, an issue, or a repository file.

The workflow is manually dispatched from `main` and the secret is scoped to its `release` publishing job rather than to the repository's other workflows. See [GitHub's guide to environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) and [managing environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).

## Future: team release protection

When a second trusted maintainer joins, strengthen the above configuration with a genuine two-person approval gate:

1. Give the independent reviewer at least **Read** access to `knowledgeislands/tools-ki`.
2. Protect `main` with a ruleset that requires pull requests and one approving review from that person, without a release-publisher bypass.
3. In the `release` environment, enable **Required reviewers**, select that person, enable **Prevent self-review**, and disable administrator bypass.

A separate GitHub account controlled by the same person can add a small operational barrier, but it is not an independent review. This is future hardening guidance, not a roadmap item.

## Publish a release

Complete the `ki-repo-tools` release-readiness checklist and the [local definition of done](definition-of-done.md). KI's candidate version comes from `package.json`; check both the source launcher and compiled archive against it. The release workflow verifies GitHub immutability after publication.

Before `1.0.0`, a release commit changes only the version in `package.json` and the Pre-1.0 baseline text in `CHANGELOG.md`, which is updated to describe the current command surface and behaviour. Do not add a per-release 0.x heading, a date or an `Unreleased` section; the tag, the GitHub release and the commit history hold each 0.x snapshot, and the release workflow checks only that the tag matches `package.json`. From `1.0.0`, the release commit adds a dated Keep a Changelog entry for the version.

The release workflow is manually dispatched from protected `main`, then checks out the exact requested release tag. Create and push an exact semantic version tag only after the intended release commit is on `main`:

```sh
git tag vX.Y.Z
git push origin vX.Y.Z
```

Run `scripts/release-preflight.sh vX.Y.Z` first: it repeats the workflow's validation (tag pushed, tag matches the package version and is on `origin/main`, no release for it yet), so a bad dispatch fails at the desk instead of in Actions, where each failed run emails the owner.

Open **Actions** → **Release** → **Run workflow**, choose `main`, and enter the same `vX.Y.Z` version. The workflow builds the three archives, signs the manifest, creates a draft release, re-downloads and verifies its published assets, then publishes it. If future team protection is enabled, the independent reviewer approves the pending `release` deployment first.

The packaging jobs run the functional suite on each runner: one Linux job builds `linux-x64`, and one macOS arm64 job builds both `darwin-arm64` and the cross-compiled `darwin-x64`. GitHub's hosted macOS runners are the scarce pool, and a job that is never acquired ("the job was not acquired by Runner of type hosted") was most of the week's failed runs, so macOS is asked for once, not twice. If one still goes unacquired, `gh run rerun <id> --failed` retries only that job.

Coverage is a CI engineering gate rather than a release-publishing gate; the release proof is immutable publication followed by the clean Linux installation verification.

After the release workflow has completed its clean Linux installation proof, public users install that exact release from an empty directory:

```sh
curl --fail --location --proto '=https' --proto-redir '=https' --output install.sh \
  https://raw.githubusercontent.com/knowledgeislands/tools-ki/vX.Y.Z/install.sh
bash ./install.sh vX.Y.Z
```

The canonical cross-tool pinning form is an exact positional `vX.Y.Z`, as recorded in `PDR-KI-TOOL-KI-001`. For a pipe installation, pass the tag after the shell's option terminator:

```sh
curl -fsSL https://knowledgeislands.info/install/ki | sh -s -- vX.Y.Z
```

Omitting the positional tag deliberately retains latest-release discovery.

### Hand off the verified release

Follow the shared release-readiness checklist's tap and website handoff procedure. For KI's enrolled path or an explicit first-entry handoff, supply:

- the released `vX.Y.Z` tag;
- the immutable installer source `https://raw.githubusercontent.com/knowledgeislands/tools-ki/vX.Y.Z/install.sh`;
- the pinned invocation `curl -fsSL https://knowledgeislands.info/install/ki | sh -s -- vX.Y.Z`; and
- confirmation that `https://knowledgeislands.info/projects/ki/` is the human-facing overview route.

### Run the post-release sweep

The release workflow runs on the built-in `GITHUB_TOKEN` alone and notifies no other repository. Once it has finished, the owner runs the local post-release script from this checkout, with `gh` signed in as themselves, first as a dry run:

```sh
scripts/post-release.ts --dry-run ki
scripts/post-release.ts ki
```

The script takes the latest release of the tool's source repository, which must be immutable, or the exact tag given after the tool name, and does three steps in one sweep:

1. **Tap formula.** The whole step runs on this Mac. In a scratch worktree of the tap's `main`, in a folder of its own under the temporary folder that is removed at the end, it writes the exact formula update with the tap's own `scripts/propose-tool-release.rb`, which downloads each new release URL and records its checksum. For `ki`, where the tap's own `.github/ki-version` is older than the release, the pin moves first in a commit of its own, `chore(ci): install ki vX.Y.Z`, before the formula's. It then runs the quick checks, which touch nothing installed: `ki repo audit`, the tap's two Ruby tests and `brew style` on the formula file. Only if they pass does it push the exact commit it checked straight to the tap's `main` as an ordinary fast-forward, `git push origin <sha>:refs/heads/main`, with the owner's admin bypass of the tap's ruleset; there is no pull request and no GitHub run. If `main` moved since the run began, the push is refused and nothing changes; run the script again. A failed check stops the sweep with the check's name and the tail of its output, and leaves the tap's `main` as it was. After the push, and also when the formula was already at the release, it runs a normal `brew update`, `brew upgrade` (or `brew install` when the tool is not installed) and `brew test` of the formula, and checks that the version Homebrew installed is the release's. If any of them fails it names the failed command and the formula commit on `main`, and points to the tap's [formula releases guide](https://github.com/knowledgeislands/homebrew-tap/blob/main/docs/guides/maintainer/formula-releases.md#a-bad-formula-on-main), whose recipe reverts that commit with one more push. A release's assets cannot be changed, so the other mend is a new release. The formula, the tap's pin and the scratch worktree all come from the one `main` commit fetched at the start, so a run never acts on a newer `main` than the one it read.
2. **Website registry.** In the local `apps-knowledgeislands.info` checkout, when the tool's released-tool entry in `apps/site/src/_data/projects.json5` on `main` is older than the release, it requires a clean `main` that does not lead its remote, fast-forwarding one that only trails it, and runs the website's tests for its synchronizer and then the synchronizer itself, `apps/site/scripts/sync-tool-release.ts`, with the tool slug, exact tag, source repository, formula path and the full tap commit on `main` that carries the formula for that tag, using the owner's `gh` token. The synchronizer verifies the release, the formula and the installer before it changes the entry's four version pins. The script commits that file alone as `chore(tooling): advertise <tool> vX.Y.Z` and pushes it to `main` with the owner's bypass. If the synchronizer fails, touches any other file or the commit is refused, the checkout is put back as it was. An entry already at the release is reported as current, and a tool with no released-tool entry is skipped with a line saying so, since first-time entries and maturity changes are human-authored, as the website's [tool routes guide](https://github.com/knowledgeislands/apps-knowledgeislands.info/blob/main/docs/guides/developer/tool-routes.md#release-advances) describes.
3. **`ki` pins, for `ki` only.** For every checkout in the local KI registry that carries `.github/ki-version`, the tap's own having moved with its formula, it moves the pin to the release where the remote default branch holds an older one, commits that file alone as `chore(ci): install ki vX.Y.Z`, and pushes it. A checkout that is dirty, off its default branch, or ahead of or diverged from its remote is skipped and reported; one that only trails its remote is fast-forwarded first. A registered repository that is not checked out on this machine is listed as not checked, so run the script again on a machine that has it.

The script prints one line per action and finds each repository's path through `ki`, so it holds no paths of its own. What is already current is reported as such, so a second run after success changes nothing but runs Homebrew's update, upgrade and test again, and one after a failed check starts the tap step afresh from `main`; exit status 1 means a line needs attention. The same command, `scripts/post-release.ts <tool> [vX.Y.Z]`, advances the tap and the website after a `rig`, `mgit` or `git-almanac` release; for those tools it moves no pins. A failed tap step, Homebrew's upgrade or test included, stops the sweep, and so does a tag older than the tap's formula, so a retry of an older release never moves the website or any pin to it; a failed website step is reported and the pins still move.

### Sweep dependencies across the estate

When `ki repo audit` fails DEPS-1 in several repositories at once, for instance after a Biome release passes the 42-day adoption window, run the dependency sweep from this checkout instead of updating each repository by hand. Read the plan first:

```sh
scripts/deps-sweep.ts --dry-run
scripts/deps-sweep.ts [--ahead-days <n>] [--only <name>]... [--exclude <name>]... [--json]
```

For each registered checkout with a `package.json`, one at a time, it skips and names any that is dirty, off `main`, ahead of or diverged from its remote, or mid-rebase or merge; fast-forwards one that only trails; and leaves one as level when DEPS-1 passes and no dependency is within `--ahead-days` (default 3) of the 42-day window, so the estate does not turn red on a date. For the rest it runs `bun run ki:deps:update`, which keeps the holds in `.ki.toml`, then the repository's own `self:typecheck`, `self:lint`, `self:check`, `typecheck`, `lint`, `check`, `test` and `build` scripts. Green checks are committed by explicit path as `chore(deps): update dependencies` and pushed to `main`; a failing check puts the files back and reports the check's name. It ends with a table of updated, level, skipped and failed repositories and the FAILs other than DEPS-1 that remain. The `tn` territory, the FHM sites, Techmedix, the data room and mystory are excluded, `tools-ki` itself goes last (pass `--exclude tools-ki` while its checkout is under edit), and each repository has ten minutes. A second run is a no-op.

A release is installable at 7 days and late after 42, and the sweep may take updates as soon as they are 7 days old: `ki:deps:update` runs under each repository's `bunfig.toml` release age. A dependency the audit still lists within `--ahead-days` of the window shows as `ahead` in the table; the sweep never overrides the release age or runs `bun update` itself. Hob Sol runs the sweep unattended, and it exits 0 unless a repository failed:

```sh
cd ~/kis/ki/tools-ki && bun scripts/deps-sweep.ts --json
```

A dirty or mid-work checkout, `tools-ki` included, is skipped by name rather than touched.

### Conform sweep

When a skill changes a canonical file (for instance the pre-push hook) and `ki repo audit` warns in many repositories until `ki repo conform` runs, sweep the conform the same way. The hook is owned by `ki-repo`, so name that skill:

```sh
scripts/conform-sweep.ts --skill ki-repo --path .githooks/pre-push --dry-run
scripts/conform-sweep.ts --skill ki-repo --path .githooks/pre-push [--message <subject>] [--only <name>]... [--exclude <name>]... [--json]
```

For each registered checkout, one at a time, it leaves the same excluded repositories alone and reports `absent` where a named path is not committed. It skips and names a checkout that is dirty, off `main`, ahead, diverged or mid-work, and fast-forwards one that only trails. `ki repo conform --dry-run --skill <skill>` is read first: no writes means `level`, and any write beyond the named paths (or a bind or command) is listed as `other-writes` and left untouched. Otherwise conform runs, any other path it changed is put back (never a file that was already untracked) and the repository is skipped, and the named paths are committed by explicit path with `--message` (default `chore(hooks): update pre-push for git lfs`), fast-forwarded and pushed to `main`. A second run is a no-op.

## Release-please assessment

Do not introduce release-please before the V1 baseline has been released.

A no-write `release-please@16.18.0 release-pr --dry-run` against the `v0.2.11` release proposed `v0.3.0` and generated notes from the accumulated 0.x commit history.

That conflicts with this repository's deliberate V1-only changelog baseline.

Its PR-only mode also creates neither a GitHub Release nor a tag, so it cannot replace the manually tagged, signed, immutable release path.

Re-evaluate after the verified `v1.0.0` release if a manually dispatched, PR-only changelog and version-bump workflow would still be useful.

Any future trial must retain the existing signing, immutability, clean-install verification, and downstream Homebrew handoff.
