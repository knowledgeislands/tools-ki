# Audit and conform repositories

Use this guide to run `ki repo` operations over one repository or many: choosing what gets selected, reading an audit result, applying a conform safely, and repairing what has drifted.

Two ideas carry the whole surface. **Selection happens before anything runs**, and a selector that resolves to nothing fails rather than quietly succeeding over an empty set. **Conform publishes nothing until every initial audit has passed**, so a repository with a failing audit gets no partial write.

## Select targets

Use repeated `--repo <path-or-pattern>` for explicit physical roots. Use `-t, --territory <handle>` for a registered Capital's declared members, `--estate` for every registered repository, or `--principals` for the registered territory Capitals alone, system Capital first. These primary scopes are mutually exclusive. The optional Capital-only `territory_prefix` supplies the handle; without it use the Capital's local registry key.

Repeated `--filter <prefix>` arguments narrow directory basenames literally and case-sensitively with OR semantics. Filter alone narrows the native current-repository or direct-CWD mGit workspace default. Filtering happens before nested worktree expansion; empty prefixes and no matches fail.

Territory registration must be complete before filtering. Selected roots must be physical KI checkouts matching their registered identity and declared Capital. A registered unavailable root excluded by a filter does not block the remaining operation.

`ki repo audit --estate` does not stop at a registered repository it cannot audit, whether it has no `.ki.toml`, its checkout names another identity than the registry, or its directory is gone. It reports that repository as a failing `REPO-SEL-1` finding that says what is wrong and how to fix it, audits the rest, and exits non-zero. It never audits such a repository or writes anything for it. `--repo`, and `conform` and `educate` under `--estate`, still stop before they act. See [territory selection](territory-selection.md) for the atomic roots interface and local projection tools.

```sh
ki repo audit --repo .
ki repo -t ki --filter tools- audit --concise
ki repo audit --estate --concise
```

An unmatched pattern, an invalid root, or a duplicate root stops the operation before any target runs, which is what makes a wide selector safe to use: you learn the selection is wrong before anything acts on it.

With no explicit selector, `ki` reads a regular `.mgit.toml` manifest in the current directory. A workspace manifest without a schema selects its direct members and recurses through child workspaces, using member types for standard and nested `main/` checkouts and skipping bare stores. Existing `schema = 1` grouped manifests remain readable with their configured default group. A repository manifest falls through to ordinary single-repository discovery. `ki` never invokes `mgit` to do this.

An mGit member whose checkout exists but has no `.ki.toml` is skipped. `ki repo audit` reports its name, including with `--concise`. Missing or unsafe checkouts, unsafe or invalid KI declarations, and a workspace with no KI repositories still fail.

Operations then run in target order. A read-only operation isolates each target's diagnostic. A mutation retains earlier successful targets when a later one fails, and returns a non-zero overall result — so a multi-repository failure leaves completed work in place and tells you it was not complete.

### The registry

The machine-local registry at `$XDG_STATE_HOME/ki/registry.toml` is what `--territory` and `--estate` resolve against. Each keyed entry holds one canonical HTTPS GitHub identity and its checkout path:

```toml
schema = 1

[repositories."ki-agent-backpack"]
repository = "https://github.com/knowledgeislands/ki-agent-backpack"
path = "/Users/example/workspaces/knowledgeislands/ki-agent-backpack"
```

Record roots without applying any repair using `ki registry add --repo <path-or-pattern>`, and list them with `ki registry list`. Use `ki registry list --format json` for the path-free `ki/registry/v1` projection of canonical identity and declared metadata. Each entry has `repoType`: `project` or `kb` when available, and `null` when unavailable. Remove exactly one entry by key with `ki registry remove <key>`, or by its exact path with `ki registry remove --repo <path>`; add `--dry-run` to preview either removal. Bulk selectors are deliberately unavailable for removal.

`ki repo init`, `ki repo repair`, and `ki repo conform` also record each selected root — conform does so first, even when its later checks fail, so the registry stays an inventory for repair and bulk maintenance rather than a compliance badge.

A linked Git worktree inherits its registered primary checkout's registration only after Git proves their common repository and both declarations match the registered identity. Runtime activation checks retain every declared skill and may read missing links from that verified primary checkout. An unsafe link in the worktree still fails; conformance writes new links only into the selected worktree.

From a linked development backpack worktree, `ki dev skill generate --write` reads the generator and source from that worktree and publishes there. It leaves the primary checkout unchanged and refuses an unrelated repository.

## Migrate work-record targets

From v0.13.0, a supplied `resolution_target` must identify another work record in the same repository, including a different declared area where applicable. It is permitted only with `duplicate`, `merged` or `superseded`. For a cross-repository disposition, describe the receiving repository and record in `## Cancelled` and omit `resolution_target`. A record whose work went back to ideas, such as a Soon or Future record leaving the roadmap, is cancelled with `resolution: returned`, which takes no target: its `## Cancelled` names where the idea now waits. The reader rejects a cross-repository target and never rewrites the record; make any correction through the owning work's approved lifecycle.

## Read Git hygiene evidence

Run `ki repo audit --skill ki-git` to review the Git facts available for one selected checkout, or combine the same skill with `--estate`, `--territory`, `--principals`, repeated `--repo` roots or `--filter`. Have `mgit` available on `PATH`. KI invokes its read-only overview separately for each selected physical root; extra checkouts reported by mgit do not become additional KI audit targets. This command does not fetch remote refs or contact a pull-request provider.

The backpack assesses reported merged and patch-equivalent branches, stale branches including automation branches, the checked-out branch's upstream divergence, stashes, prunable or detached worktrees, and staged or untracked counts. Remote findings retain the last-fetch age, including an unknown age: collecting again does not refresh remote evidence. A non-standard stale threshold leaves the fixed 30-day stale check unassessed. A secondary checkout without repository-wide facts leaves branch retirement, stale branches, stashes and worktree retirement unassessed there.

Read each finding's scope before acting. Open pull requests, unexplained worktree locks, merged branches in other worktrees, divergence of non-checked-out branches and unpublished commits without an upstream remain matters for review. Staged and untracked leftovers are heuristic because Git cannot tell whether a thread is using the tree. Neither mgit's summary clean count nor an audit PASS establishes a clean estate. Use `--reporter-levels all` to include informational context when the results tree is displayed; a result with no warning or failure retains the compact summary.

If acquisition fails, KI names the affected root and warns; the catalogue leaves unsupported evidence unassessed, and other selected roots still run. Ensure mgit is available, resolve the named local error and rerun the audit. `conform`, including `--dry-run`, uses the same evidence and guarded guidance. It does not delete branches or worktrees, drop stashes or close pull requests. If another selected skill writes a repair, the subsequent re-audit gathers new Git evidence rather than reusing the pre-write document.

## Manage declared stores

A Knowledge Base declares stable store roles in `.ki.toml`, and a project repository may declare `store_roles = ["sources"]`, the `sources` role only; your machine binds external roles separately. A Knowledge Base's `shared` role names the partial knowledge base it links into its zones; the host's own links reach it, so `ki` lists it as linked and never binds a path for it. Inspect one repository or a selected set:

```sh
ki repo store list
ki repo --estate store list --format json
```

To find conventional OneDrive `sources-<territory-code>/<repository>` directories, or an older `sources-<name>` one, that have no declared `sources` role, scan the current repository or selected estate:

```sh
ki repo store scan
ki repo --estate store scan
```

The scan includes Projects as well as Knowledge Bases. It warns about undeclared directories and suggests declaring and binding the `sources` role, which either kind may declare, or retiring the directory; it never changes the directory or binding. Unsafe store paths and unreadable declarations return a non-zero diagnostic.

The store commands take repository selection from `ki repo`, so the selector goes before `store`, as in `ki repo --repo <checkout> store list`. `notes` is always the repository root and cannot be rebound. Bind an existing `sources` or `legacy` directory by previewing first, then writing the machine-local registry:

```sh
ki repo store bind sources /absolute/path/to/sources
ki repo store bind sources /absolute/path/to/sources --write
ki repo store unbind sources
ki repo store unbind sources --write
```

The preview names the registry file it would write, and `bind --write` prints the `undo:` command that unbinds it again. Unbinding never deletes store content. For the established opt-in OneDrive source location, `ki repo store create sources` previews `sources-<territory-code>/<repository-basename>` and `--write` creates the territory folder if needed, then the store, and binds it. The territory code is the folder the checkout sits in, by the `~/kis/<territory-code>/<repository>` convention, so `~/kis/hnr/hnr-principal` creates `sources-hnr/hnr-principal`; every repository, Capital or not, is named this way. `create` refuses a `sources-<territory-code>` that is a symbolic link or not a directory. `store scan` and the fix below look for the current name first, then fall back to the names before it: a territory Capital's canonical territory handle, `territory_prefix` or else its registry key, as in `sources-knowledge-islands`, then `sources-<repository-basename>`, which is also how a store for a high-level purpose is found. A fallback name equal to the territory code is the territory folder itself and never a store. `legacy` has no automatic creation policy; bind its existing directory explicitly. Where the OneDrive root is missing, such as on a CI runner or a host without OneDrive, `create` refuses and names both routes. Do not use stores for credentials.

`store list` reports each store's availability on this host. A bound store is `available` or `unavailable`, with the reason; an unbound one is `missing` or, once you have recorded that this host does without it, `absent`. The text form prints the fix command for an unavailable or missing store, filling in the path of the current `sources-<territory-code>/<repository>` folder when it exists, or else of the one older conventional folder when exactly one matches, and the JSON form adds `availability` and `reason` beside the existing `role`, `state` and `path` fields of `ki/repository-stores/v1`.

To record that this host does without a store, preview and then write the marker; `--clear` removes it, and binding the store clears it too:

```sh
ki repo store absent sources
ki repo store absent sources --write
ki repo store absent sources --clear --write
```

A bound store must be unbound before it can be marked absent, so its fix names `store unbind` before `store absent`. An absent store is reported once as information and never warned about. A missing or unavailable store only warns: `ki repo open` opens the repository without it, `ki repo repair` still passes, and `ki doctor` warns once per store without changing its exit status. Each warning names the fix.

A folder the host refuses to read is reported as `access denied`, never as missing or empty. On macOS, privacy protection refuses a OneDrive folder to a process without Full Disk Access, which is common over SSH; the fix is to grant Full Disk Access to the terminal app, or to `sshd-keygen-wrapper` over SSH, in System Settings > Privacy & Security, or to run `ki` at the Mac's screen. Elsewhere the fix is the folder's permissions. A denied bound store is `unavailable` with that reason, `store create` and `store bind` refuse a denied folder, and a denied conventional folder is not offered as a fix. An error with a known remedy prints it on a `next:` line after the error.

## Run an audit

```sh
ki repo audit --repo .
ki repo audit --repo . --skill ki-guides
ki repo audit --estate --concise --progress never
```

Without `--skill`, the audit runs every skill the repository declares under `[skills]` in its `.ki.toml`. With `--skill`, it runs exactly one declared, resolved skill — the fastest loop while you are repairing a single concern. Naming a skill the repository does not declare, or whose provider does not resolve, is an error rather than a silent skip.

An audit exits non-zero when any selected repository reports a failure. On a terminal it renders a compact receipt stream with one moving activity row; that bar means work is happening and deliberately does not estimate completion from item count or declared cost. An all-pass run ends at the summary, and detailed per-skill rows appear only for WARN, FAIL, or FIXED outcomes, or for held scope.

Every summary closes with a criteria disclosure such as `CRITERIA: EVALUATED=5/9 JUDGMENT=3`: five of nine mechanical criteria reported something other than not-applicable, and three judgment criteria are left for a reviewer. A path the repository declares held in `held_paths` under `[skills.ki-repo]` is never read, so a check reports it as `held, not evaluated`. The audit shows each such outcome as `held` in the results tree at any reporter level, labels a skill that passed only around it `HELD`, and adds `HELD=n` to the finding counts and `HELD=k` to the criteria, as in `PASS · 1 skill · FINDINGS: HELD=2 · CRITERIA: EVALUATED=4/9 HELD=5 JUDGMENT=3`. A criterion that reported only held scope is not counted evaluated. Held scope never fails an audit, but a pass beside it covers only what was read.

Three output controls are worth knowing:

- `--concise` renders only one final summary per repository. Use it for scripted or estate-wide runs.
- `--progress never` suppresses the activity stream. Use it whenever output is captured rather than watched.
- `--reporter-levels` selects which findings render; the default is `FAIL,WARN`.

Redirected output with `--progress always` defaults to the single-row form, and `--progress-style single` requests it explicitly. Under the default `--progress auto`, redirected output keeps standard output unchanged, but once a minute standard error names the step still running and how long it has taken, so a long step such as a full coverage run does not look like a hang.

To make quiet output the default without adding flags to every call, as an agent backpack might, set `KI_QUIET`:

```sh
KI_QUIET=1 ki repo audit --estate
```

Any value but an empty one or `0` turns it on. `ki repo audit` and `ki repo conform` then behave as `--concise --progress never`, except that a repository whose verdict fails renders its report frame with its FAIL findings, so a failure still says what failed. The exit status is unchanged. Passing any of `--concise`, `--progress`, `--progress-style` or `--reporter-levels` gives that call its ordinary output instead.

### Scope the verdict, not the evaluation

```sh
ki repo audit --repo . --staged
ki repo audit --repo . --paths docs/roadmap Streams/Projects/example
```

Two options narrow what can fail without narrowing what is checked. Every criterion still runs against the whole repository, because zone layout, unique identities and link resolution cannot be answered from one file, and every finding is still rendered. Only a FAIL finding whose subject is a scoped path, a path under a scoped directory, or a directory containing a scoped path fails the audit; a finding with no subject is outside the scope.

- `--staged` scopes the verdict to the paths staged in the Git index, deletions included. A pre-commit hook uses it so a commit is refused only for a finding it causes, while unrelated findings elsewhere in the tree are reported but do not block.
- `--paths` scopes the verdict to the paths you name, relative to the repository root. The two combine into one scope.

The report frame names the scope, a finding outside it carries `(outside scope)` after its subject, and the summary leads with the scoped verdict and its `SCOPE:` counts before the whole-tree counts. A local registration failure blocks whatever the scope. Keep a whole-tree audit in CI or a scheduled run: the scoped verdict is for the committer, not for the repository.

## Conform, and what it will not do

```sh
ki repo conform --repo . --dry-run
ki repo conform --repo .
```

Conform collects safe write proposals for each selected repository and completes **every** initial audit before publishing any of them. A failing initial audit aborts that repository's publication entirely — no proposed write is applied. Read the verbs in its output, because they are precise:

| Output says | Meaning |
| --- | --- |
| `proposed write` | The write is staged and nothing has been applied |
| `applied write` | The staged set was published |
| `would apply write` | `--dry-run`: the staged set validated, and nothing was mutated |

Conform labels its second rubric pass `re-audit`, because it repeats the audit after staged writes or commands land. When nothing is staged it says so and stops after the initial pass.

With `ki-repo` selected, conform writes both `.githooks/pre-commit` and `.githooks/commit-msg` at mode `0755`, creating missing hooks and replacing drift byte-exact from the resolved backpack's canonical `ki-repo` data for `primary_shape` and whether `package.json` exists. There is no extension point: repository-specific lines are replaced. The dotfiles shape receives no hook changes, and a repository without `.ki.toml` is not a conform target. Wherever hooks are due, conform sets the clone's `core.hooksPath` to the literal relative `.githooks`, including when a foreign or absolute binding was configured. Existing bounded Husky retirement remains: `husky` leaves the manifest and `bun.lock`, `prepare` retains any command after Husky while binding `.githooks`, and `.husky/` is removed. Conform also points Knip's Husky plugin at the canonical hooks and removes redundant tool ignores, preserving unrelated settings. Unsafe files, unsupported lockfiles or unrecognised package/Knip configurations refuse publication. `--dry-run` reports each planned write, removal and binding with `would`, without changing hooks, Git configuration or the registry.

Always run `--dry-run` first on a repository you have not conformed before. The publication boundary protects you from a partial write within one repository; it does not cover the independent registry update, later selected repositories, subprocess conforms, or rollback once publication has begun.

`ki repo educate --repo .` explains the maintenance each declared skill expects, and changes nothing. It is the right command when an audit finding names a standard you have not met before.

## Repair and upgrade

```sh
ki repo repair --repo . --dry-run
ki repo repair --repo .
ki repo upgrade --repo .
```

`repair` records each selected physical root and then reconciles only missing, dangling, or stale KI-managed projections, and removes a dangling `ki-` link that no declared skill accounts for, such as one left by a retired skill. It does not create declarations, change configuration, or touch anything it does not manage; `--dry-run` changes nothing. Use it when `ki repo diag` shows a declared skill whose local projection has gone missing — for instance after a backpack moved.

`upgrade` refreshes the uniquely resolved providers declared by the selected repositories. It changes no skill activation in either scope. When a declared provider does not resolve uniquely, the upgrade reports it rather than choosing.

For the user-scope equivalents — updating the executable itself and repairing user skill links — see [maintain a local installation](local-installation.md).

## Verify

```sh
ki repo audit --repo . --concise
ki repo diag --repo .
```

A clean audit and a `diag` showing every declared skill projected is the end state. Exit status `0` means the selection resolved and every check passed; `1` means a check or operation failed; `2` means the command grammar or a selector was invalid.

## Recovery

- Selection fails naming an unmatched pattern — Likely cause: The pattern matches no physical KI root. Action: Widen or correct the pattern; check `ki registry list`.

- Selection fails naming a duplicate root — Likely cause: Two selectors resolve to the same root. Action: Remove the redundant `--repo`.

- `--territory` fails with a handle declared more than once — Likely cause: Two registered Capitals resolve to the same handle, from a `territory_prefix` or a registry key. Action: Rename the prefix or registry key so each handle is unique.

- Conform reports `proposed write` and stops — Likely cause: The initial audit failed for that repository. Action: Fix the audit findings, then rerun conform.

- Conform says no re-audit was required — Likely cause: Nothing was staged. Action: Expected; the initial pass is the whole result.

- A declared skill has no projection — Likely cause: The link is missing, dangling, or stale. Action: `ki repo repair --dry-run`, review, then rerun.

- A multi-repository mutation exits non-zero — Likely cause: A later target failed after earlier ones succeeded. Action: Read the per-repository result; earlier targets are already applied.

Exact grammar is in `ki repo <command> --help` and the installed `man ki` manual. Selection must resolve at least one physical repository, audit is read-only, and conform publishes only after the selected repository's initial audit passes.
