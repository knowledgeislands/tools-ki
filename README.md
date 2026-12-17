# ki

The home of `ki`, the Knowledge Islands command-line interface (CLI).

Optional `ki kb index`, `ki kb search` and `ki kb status` operate one explicitly assigned registered Knowledge Base through a private derived qmd generation. [Search one Knowledge Base](docs/guides/user/kb-search.md) explains model provisioning, isolated state, operator daemon bindings and source-authenticated citations.

## Place in the Knowledge Islands ecosystem

`tools-ki` is the canonical source of the `ki` executable platform. It installs verified compatible backpacks, resolves repositories, activates skills in explicit user or repository scope, and hosts registered native operations. It consumes reusable agentic capabilities from the [KI Agentic backpack](https://github.com/knowledgeislands/ki-agent-backpack), does not define their standards, and supplies implementation evidence that [KI Specifications](https://github.com/knowledgeislands/ki-specifications) may formalise as portable contracts.

[Arcadia Principal](https://github.com/knowledgeislands/ki-principal) remains the source of Knowledge Islands philosophy and model, and its [Engineering Practice](https://github.com/knowledgeislands/ki-principal/blob/main/Pillars/Engineering%20Practice/Engineering%20Practice.md) translates that philosophy into engineering practice. The [KI Website](https://github.com/knowledgeislands/ki-website) may vendor source-labelled CLI material for public publication, while this repository remains canonical for the executable and its release artifacts. The mirrored [ecosystem decision](https://github.com/knowledgeislands/ki-principal/blob/main/Admin/Governance/Decisions/GDR-KI-PRINCIPAL-006-knowledge-islands-ecosystem-fundamentals.md) defines the six authorities and publication flows.

The active TypeScript command host provides local capability, repository, and Territory operations. Source acquisition has moved to the Inbox's `ki-muninn` (krisb/inbox); `ki acquire` now only says so and exits non-zero. The sections below describe the current public surface; use `ki --help` or the tracked [ki(1) manual](man/ki.1) for exact grammar.

## Getting started

If `ki` is not yet installed, read [install ki and run it for the first time](docs/guides/user/getting-started.md). It covers installing a signed release, creating the user environment with `ki bootstrap`, registering a repository, and verifying each step. The rest of the [user guides](docs/guides/user/_index.md) carry the procedures for everything described below.

Once installed, run `ki -h` for an alphabetical command list, then `ki <command> -h` for the selected command's options. The manual groups commands by purpose. `ki docs` locates the fuller references.

## Manage installed capabilities

A territory's bundle of skills is its backpack, published from an `<owner>/<territory>-agent-backpack` repository such as `knowledgeislands/ki-agent-backpack`. `ki backpack install`, `ki backpack reinstall`, and `ki backpack uninstall` manage verified backpack payloads without activating or deactivating skills. Installed backpacks live in `$XDG_DATA_HOME/ki/backpacks/<owner>/<name>`.

Use a backpack identifier such as `example/backpack`.

A compatible backpack declares its stable capability namespace in its root `.ki.toml`, for example `[skills.ki-repo-backpack]` with `prefix = "ki"`. Every published skill uses that prefix (`ki-*`), and `ki` refuses a second installed backpack claiming it. Distinct prefixes such as `ki` and `hnr` coexist; competing backpacks using the same prefix do not.

Backpack repositories were named `<owner>/<territory>-agentic-harness` until 14 November 2026. For this one release `ki` still reads that spelling wherever an identifier appears — in `config.toml`, a repository's `.ki.toml`, or a command argument — as the same backpack, and reads the retired `[skills.ki-repo-harness]` prefix declaration. In `config.toml`, each user skill names its provider with `backpack = "<owner>/<name>"`; the retired `harness =` key is still read, with a warning, and bootstrap writes it as `backpack =`.

ki itself called backpacks "harnesses" until ki 0.17. For this one release it still answers the retired names, each with a warning on standard error:

- `ki harness` runs `ki backpack`.
- A repository's `[repo] harnesses` key is read when `[repo] backpacks` is absent; `ki repo repair` renames it. A declaration with both is refused.
- The `[harnesses]` table in `config.toml` is read when `[backpacks]` is absent, and is written as `[backpacks]` whenever `ki` next writes the file. A file with both is refused.
- The first command moves `$XDG_DATA_HOME/ki/harnesses/` to `backpacks/` with one rename and leaves `harnesses` as a link to it, and moves a slot still named `*-agentic-harness` to its backpack name the same way, so every existing skill link keeps working. `ki repair --apply` and `ki repo --estate repair` then re-point links that still pass through the old names, before the next release removes them.

An immutable private GitHub backpack archive may opt into the local GitHub CLI credential without placing a token in configuration, by declaring `auth = "github-cli"` alongside its commit-pinned codeload URL and SHA-256.

[Install backpacks and activate their skills](docs/guides/user/capability-lifecycle.md) covers the installation-versus-activation boundary, the user and repository activation scopes, the private-archive declaration in full, and the refusals that protect an active capability from being removed underneath it.

## Update verified installations

`ki update` refreshes installed backpacks with configured immutable releases and updates the executable only when a verified installer receipt proves that it owns the running regular installation.

`ki completion bash` and `ki completion zsh` print corresponding completion source derived from the registered CLI tree, so the completions cover every command path and valid option name without a second list to maintain.

`ki repo upgrade` refreshes the uniquely resolved providers declared by one or more selected KI repositories.

Neither command changes user or repository skill activation. [Maintain a local installation](docs/guides/user/local-installation.md) covers update ownership, shell completion, diagnosis, and repair.

## Territories

A Capital owns its territory through `[skills.ki-repo].territory_name` and `territory_members`. The Capital names itself in `capital` and lists every member, including itself, in sorted canonical HTTPS GitHub identity order. Member repositories declare the same `capital`.

The optional Capital-only `territory_prefix` supplies the territory handle, such as `ki`. Without it, use the Capital's local registry key. An explicit prefix replaces that key as a selector. A Capital may also declare `territory_aliases`, extra selectors that resolve to its canonical handle; they never appear in output or name a sources store. `ki territory list` discovers these handles; `show`, `audit`, `open` and `inspect` accept `-t, --territory <handle>`, `--estate` or `--principals`.

`--principals` selects only the registered territory Capitals. The system Capital — the one whose territory includes the canonical KI backpack, `knowledgeislands/ki-agent-backpack` — comes first, then the others by territory name. `ki territory open --principals --target zed` opens them so Zed's project list follows that order; VS Code and Delta receive the same order.

Your territories' order of priority comes from the Cairn store's territory register: each record, `roster/territories/<code>/_index.md`, carries its territory's `ki-rank`, joined to its Capital by `ki-handle`. `--principals`, `ki territory list` and `--estate` follow it. A personal `[territories] ranking` of handles in `config.toml` is the fallback: it ranks the territories the register does not, after it, and is the whole ranking where the rig names no store. Territories neither ranks keep the order above. See [Select a territory or the estate](docs/guides/user/territory-selection.md#rank-your-territories).

`ki territory roots --null --territory knowledge-islands` returns deterministic absolute primary checkout paths separated by NUL bytes. Repeated `--filter <prefix>` arguments narrow the directory basenames literally and case-sensitively, with OR semantics. Naming metadata must be complete before filtering. A member it cannot resolve, whether unregistered, renamed, with its checkout gone, unreadable or under another Capital, is left out with one warning on stderr naming the cause and the repair, while the rest are listed; `ki territory show` and `audit` report the same members and exit 1.

`ki territory inspect --territory knowledge-islands --target vscode --workspace <absolute-file>` compares a local projection read-only. It reports matched, missing, extra registered, unregistered KI and external roots. An exact projection exits `0`, drift exits `1`, and an invalid selection exits `2`. Opening uses the existing Zed, VS Code and Delta local adapters. Historical local Agora reference state is retained as provenance and has no selection role.

## Select repository targets

Supported `ki repo` operations accept repeated `--repo <path-or-pattern>`, `-t, --territory <handle>`, `--estate`, or `--principals`. These primary scopes are mutually exclusive. Repeated `--filter <prefix>` values narrow any scope, including the native default, using literal case-sensitive directory basenames. Empty prefixes or no matches fail before execution.

Without an explicit scope, KI keeps the current repository or direct-CWD `.mgit.toml` selection. Workspace manifests select their existing members, recurse through child workspaces, skip bare stores and apply filters before nested `main/` checkout expansion. KI never invokes `mgit`. Every selected physical root must be available; registered territory members must match their canonical identity and Capital. Registration completeness is checked before filtering.

Existing physical mGit members without `.ki.toml` are skipped; `ki repo audit` names them in normal and concise output. Missing or unsafe checkouts, unsafe or invalid KI declarations, and a selection with no KI repositories fail.

Set `KI_QUIET` to any value but an empty one or `0` to give `ki repo audit` and `ki repo conform` the output of `--concise --progress never` without passing the flags. A failing repository still renders its FAIL findings, and any explicit output flag gives that call its ordinary output.

After target selection, operations run in target order. `ki repo audit --estate` reports a registered repository it cannot select (no `.ki.toml`, a checkout identity the registry does not name, a missing directory) as a failing `REPO-SEL-1` finding, audits the rest and exits non-zero; `--repo` and the acting operations still stop. Read-only operations isolate a target's diagnostic; mutations retain earlier successful targets if a later target fails and return a non-zero overall result. The machine-local registry is `$XDG_STATE_HOME/ki/registry.toml`; every keyed entry holds a canonical HTTPS GitHub identity and checkout path. Use `ki registry add --repo <path-or-pattern>` to record selected canonical KI roots without applying repairs. `ki repo store scan` reports conventional OneDrive source directories for selected repositories that lack a declared `sources` role; use `ki repo --estate store scan` to check every registered repository. It only warns and leaves every store untouched. `ki bootstrap --refresh` imports the retired configuration path list once and removes it from user configuration. A local `ki repo conform` also records each selected root first, even when its later conformance checks fail, so the registry remains an inventory for repair and bulk maintenance rather than a compliance badge.

```toml
schema = 1

[repositories."ki-agent-backpack"]
repository = "https://github.com/knowledgeislands/ki-agent-backpack"
path = "/Users/example/workspaces/knowledgeislands/ki-agent-backpack"
```

For each selected repository, `ki repo conform` collects safe write proposals and completes every initial audit before publishing any of those proposals. A failing initial audit aborts that repository's conform publication: no proposed conform write is applied. With `ki-repo` selected, conform first moves a Husky commit gate into a committed, bound `.githooks/` and removes Husky. On a terminal, audit and conform use a compact receipt stream with one mutable activity row that signals activity without estimating completion.

[Audit and conform repositories](docs/guides/user/repository-operations.md) covers target selection, reading an audit result, the exact meaning of conform's `proposed write`, `applied write`, and `would apply write` verbs, what the publication boundary does not cover, the output and progress controls, and repair.

To start a KI repository, run `ki repo init` in an existing Git worktree root, or name that root as its one argument. Supply its canonical `--repository https://github.com/<owner>/<name>`, its territory Capital as `--capital https://github.com/<owner>/<name>` (the repository itself when it is a Capital), `--title`, `--description`, `--repo-code`, one or more `--runtime` values (`claude-code` or `chatgpt-codex`), and `--visibility public|private`. Initialization declares a Project with `repo_type = "project"` and `primary_shape = "ki-repo-project"`, the general Project shape `ki-repo` owns, then registers that physical root locally; it never runs `git init`, guesses identity, activates skills, creates a Territory, or overwrites an existing declaration.

Every `[skills.ki-repo]` declaration requires an explicit `repo_type` and `primary_shape`. The shape must name a declared core Project shape, or `ki-repo-kb` when `repo_type = "kb"`. Specialist and refining skills remain composable; their presence does not choose or change the primary shape. The `ki-repo` skill owns the allowed shapes and compatibility rules.

```sh
ki territory list
ki territory audit --estate
ki territory audit --estate
ki territory inspect --estate --target vscode --workspace "$PWD/knowledge-islands.code-workspace"
ki territory show --estate
ki territory roots --estate | xargs -n 1 sh -c 'git -C "$1" status --short' _
ki territory roots --estate --null | xargs -0 -n 1 sh -c 'git -C "$1" status --short' _
ki territory open --estate --target zed
ki territory open --principals --target zed
ki repo init --repository https://github.com/example/example --capital https://github.com/example/example --title 'Example repository' --description 'An explicit KI repository identity.' --repo-code EXAMPLE --runtime claude-code --runtime chatgpt-codex --visibility private
ki diag
ki repo diag
ki repo repair --dry-run
ki repo --estate audit
```

## Delegate and link work

Delegation uses the session backpack's own subagents, under the `ki-delegation` skill; `ki` does not launch agents.

`ki link <identifier...>` prints the Markdown link to each roadmap record an owner report cites: the local file in `docs/roadmap/items/` by absolute path, or for a pruned record its last committed revision on the canonical repository, found anywhere under `docs/roadmap/` so a record pruned before its move to `items/` still links. It checks the issue number against the `ki-areas` field of the ledger, `docs/roadmap/_index.md`; a ledger kept only as the retired `_ISSUES.md`, or one whose fields keep their retired names `last_id`, `areas` or `work`, is not read, and the identifier is refused naming it.

```sh
ki link KI-TOOL-KI-CLI-127 KI-TOOL-KI-CLI-124
```

## Read the work model

`ki work status` reads the work packages of the Cairn store, `work/<territory>/<id>/` and each sub-package inside its parent, and shows those whose `ki-repositories` names the repository in four views: with you, stuck, blocked and moving. It reads only each package's `_index.md` and the names of its `*.change.md` change documents, never `work-legacy/` or a repository's `+/_WORK/`. Whose move it is comes from the package's state. `--all` lists every package, `--view routing` gives the one-line routing listing State of play reads, and `--view tree` places the packages in their work tree by `ki-parent`. `--format json` writes the versioned `ki/work-status/v2` report. The store is `--store`, `MCP_CAIRN_STORE`, or `[store] path` in the rig's `cairn/config.toml`.

```sh
ki work status --repo ~/kis/ki/tools-ki
ki work status --all --view tree
ki work status --format json
```

`ki work base` reads the store's change documents and checks each `ki-inputs` entry against its version ref: a repository or a path in one, `<org>/<repo>[:<path>]@<ref>`, through its registered checkout's `origin/main`, or a store file, `<file>@<ref>`, against its `ki-revised` date or the store's Git history. Each document is moved, with its files, current, or unknown, with the reason, never a pass; documents `done` or `replaced` are not checked. A store file is found by its lowercase kebab-case name first and its old name second, with a warning for the old one; a name held in both forms is unknown, naming both, and names are compared exactly, never as a case-insensitive file system would. It fetches nothing, so fetch first. It exits 1 when any document is moved or unknown; `--format json` writes the versioned `ki/work-base/v2` report and `--repo <dir>` reads only the packages naming that repository.

```sh
ki work base
ki work base --repo ~/kis/ki/tools-ki --format json
```

`ki work banner [<package>]` prints a work package's closing banner from the Cairn store, exactly as the `ki-coordination` standard lays it out: the Knowledge Islands art with its scroll, the state's heading, the counts line, the roadmap and package lines, the items, the meeting line and the seat's thread line. It reads the package's `_index.md`, its change documents' open questions and unticked steps, its open meetings, the seat's role glyph and actor name from the store's roster, and the roadmap records of each repository the package names, through the local registry. The roadmap line, `🗺️ roadmap (<name>) · <n> records · <n> open · <n> done awaiting prune · <n> ideas`, sums the repositories the package's `ki-repositories` names, or, where it names none, the registered repository whose checkout holds the package; the bracket names the one repository counted, as `(ki-agent-backpack)`, or the package's territory folder for several, as `(hnr)`, and the line reads `🗺️ roadmap · none` where none of them has a roadmap. It counts every other record than done and cancelled as open, `triage` included, and ideas as the idea notes waiting in the territory's ideation: the Markdown notes directly in the `+/_HARBOUR/` folder of each Capital the package's repositories declare, its README and any note leading with `_` or `.` left out, never records. A Capital with no local checkout or no Harbour area adds none. The package line, `📦 package · changes <n> · open <n> · held <n> <kind> · meetings <n>`, names what `## Held` lists by what each item is: `held 2 records` where it names a roadmap record id, `held 1 step` where it leads with `Step` or names `step <n>`, `held 1 change` where it links a change document, and `held 1 item` for anything else, kinds joined by a comma with records first, as `held 2 records, 1 step`, and `held none` where nothing is held; a bare number is never written. The counts line, `🤖 <n> do · <n> defer · 👤 <n> do · <n> defer · ⛔ <n> blocked`, splits each holder's open work into do and defer, adding `· 📥 <n> to accept` in Project work with records awaiting acceptance. An open question is the owner's do and an unticked step the worker's, unless a step ends with `**Do:** owner`, which counts and lists it as `- 👤 do · Upload the banner image · owner`, or it ends with a `**Defer:** <holder> · until <date>` or `· after [<change> (<n>)](<path>)` clause, or `· after <plain text>` for a wait on something outside the store, such as a team merging a pull request, a person sending a file or another territory's work, and each deferred item names its holder and release, as `- 👤 defer · CAPITAL-INOUT · owner · after Repository shapes (11)` or `- 🤖 defer · Release · Moss · after the HnR team merges the release pull request`. A plain `after` has no link and no trailing `(<n>)`, which is how it is told from a change release; one that ends in a number or holds a link is read as do with a warning. It counts under defer, never `⛔`, which stays for work that is truly stuck. An item that cannot move ends instead with `**Blocked:** <holder> · since <date>[ <HH:MM> UTC] · on <what blocks it>`, `on` plain text or a whole `[<change> (<n>)](<path>)[ step <k>]` link; it counts under `⛔`, never as do or defer, and is listed at its `since`, as `- ⛔ Bump rumdl to 0.3.5 · Gilder · at 2 December 16:30`. An item carries at most one of Do, Defer and Blocked; one carrying two of them, a second Do clause or text after it, or a clause with an impossible date or a stray link, gets one warning naming the file, the item and why, and is read as do; the banner still prints. Each count covers every line listed under it, whether read from the change documents or passed in by the session, so a count and its list never disagree; each do and defer pile lists at most three items, then `<glyph> <n> more in the change documents · <holders>`, which counts the session's own items too. Each run the session has running comes in as `--do "<what> · run/<name> · at <time>"`, listed ahead of the steps and counted under `🤖 do`, each piece of deferred work as `--defer "<what> · <holder> · <release>"`, listed and counted under its holder, stuck work it sees as `--stuck "<what> stuck · <holder> · at <time>"`, listed and counted under `⛔`, and each query tag the reply shows as `--ask <tag>`, which leads the owner's do items, with `--item`, `--heading-for` and `--meeting` for its live items, counted under the pile their glyph leads, its heading-for line and the meetings it sits in. A passed line whose `<what>` names one of the package's open questions or steps, by its tag, its bold lead or `<change> step <n>`, compared exactly after trimming whitespace and ignoring case, repeats that item, and only the file's line is listed and counted; a near match stays a line of its own. A passed do line naming a stuck item the session lists is left out, as stuck work counts under `⛔` alone and never under do. The retired `--running`, `--queued` and `--blocked` are accepted and ignored with a warning, since every count, `⛔` included, comes from the lines listed, never from a number passed in. Each `--meeting` names a meeting by its id, the folder name its `ki-id` carries after `meeting:`, and the meeting line, `🤝 in <meeting> · with <names>`, names the other participants there by their roster names, or a seat's id where one has none, leaving out the session's own seat. With no package named, it reads the package whose folder holds the working directory. The store is `--store`, `MCP_CAIRN_STORE`, or `[store] path` in the rig's `cairn/config.toml`, and the scroll's host `--host` or that file's `[rig] name`. `--full`, the default, prints the Full banner; `--short` the Medium and Short one, without the art, roadmap or package lines; `--no-art` leaves the art out of a Full banner.

```sh
ki work banner ki.apex --full
ki work banner --short --do "review · run/review · at 14:05" --defer "LATER · owner · after Beta (20)"
```

Every `ki work` command reads an old top id as its new one, for good, under the Cairn store's Summit to Apex change: `<x>.summit` as `<x>.apex` and True North's `fam.summit` as `tn.apex`, with the sub-package, seat, meeting and design ids built on them and every path beneath a top folder. A name is tried as given first, then in its other forms, so the store reads the same before and after its move; the banner notes a package or meeting it found by another form. `ki work resolve <name>...` shows each name's new form and the package, meeting or path it names in the store, as text or `ki/work-resolve/v1` JSON.

```sh
ki work resolve ki.summit cairn.summit@voice meeting:fam.summit.legal-agenda work/5ge/5ge.summit/hnr-offer
```

## Measure token economics

`ki tokens` measures what the estate's agents spend in tokens under the `ki-env-tokenomics` snapshot standard, in its `token-economics/1` format. `ki tokens collect` reads this machine's Claude Code and Codex session logs for the seven days ending at `--end`, totals only and never a message's text, and writes one data file recording its method, `ki tokens <version>`, the weights and the format. Where Orca bot homes are recognised, each agent's wakes are split by kind; otherwise the file reports by session. `ki tokens merge` combines the files other machines collected into one, labelling catch-all agent groups with their machine. `ki tokens report` prints a data file's report. `ki tokens snapshot` collects here, merges the other machines' files, finds the previous snapshot in the Cairn store's `analysis/token-economics/` folder and previews the dated stem and its report; `--write` writes `<stem>.json` and `<stem>.md` into the store's working tree, which must be a Git clone of the store, and never commits. Without `--end`, `snapshot` ends this machine's window where the other machines' files end, so a file collected elsewhere a little earlier merges; a file that ends elsewhere is refused, naming the `--end` to collect it again with.

On terra, then on sol with `terra.json` copied across:

```sh
ki tokens collect --machine terra --output terra.json
ki tokens snapshot terra.json
ki tokens snapshot terra.json --write
```

## Check commit messages

`ki git check-message <file>` checks a commit message against the deterministic `ki-git` rules, so that a repository's committed `.githooks/commit-msg` needs no package. A pass is silent; a failure exits 1 naming the rule and the remedy.

```sh
ki git check-message "$1"
```

## Convert Obsidian links to GitHub Markdown

`ki markdown gfm` converts the wikilinks and unsized image embeds in explicit paths to document-relative GitHub-flavoured Markdown links, in each target's exact on-disk case. Anything that needs judgement is left untouched and listed. A dry run prints each diff and writes the preview the owner reviews; the apply then writes nothing unless the batch still matches that preview and every listed item is decided. It writes a rollback manifest before the first changed file.

```sh
ki markdown gfm --dry-run --preview /tmp/streams.preview.json Streams
ki markdown gfm --decisions streams.toml --dry-run --preview /tmp/streams.preview.json Streams
ki markdown gfm --decisions streams.toml --preview /tmp/streams.preview.json --manifest /tmp/streams.manifest.json Streams
```

See [convert Obsidian links to GitHub Markdown](docs/guides/user/markdown-conversion.md).

`ki repo convert-links` does the same for one whole repository in one pass, as a dry run first: it writes each wikilink as a note-relative `[Title](<path.md>)` link, leaves and counts what it cannot resolve in the case written, checks every converted link still resolves to the same file, and with `--apply` commits once per top-level folder. It can run before or after `ki repo rename-files`.

## Inspect governed work

`ki repo roadmap summary` shows selected repositories as rows against lane columns: the horizons `now`, `next`, `soon`, `future` and `hold`, then `triage`, `done` and `cancelled`. Each cell shows lifecycle-status counts and its sum, such as `d=1 r=2 Σ=3`; the `Σ` column and row aggregate repositories and lanes. The legend expands `t` (triage), `d` (draft), `r` (ready), `ip` (in-progress), `ar` (awaiting-review), `x` (done), and `c` (cancelled). `—` means no items in that cell, and `?` means unavailable. Repositories without a roadmap are named below the table. Malformed records remain diagnostic and return status `1`; counts include valid items only. The summary omits item identifiers and titles. `ki repo roadmap summary --by project`, `--by theme` or `--by area` shows one row per group instead, aggregated across the selected set.

`ki repo roadmap list --format json` emits the versioned, path-free `ki/roadmap/v1` projection with canonical record URLs for integrations. Each item carries its `lane`, the classification fields `kind`, `purpose`, `project`, `theme`, the legacy `initiative`, and `component`, its `priority` (`medium` when unset), `size` and `assignee` (each `null` when unset), a `legacy` list naming any old shapes it still uses, and a `gaps` list naming each field-migration gap.

Linked roadmap items show one compact ticket reference after the title, such as `PC:KIS-42 +2`, with a legend for provider abbreviations. The count covers additional distinct tickets; implementation links take precedence. Use `ki repo roadmap list --links all` to expand every mapping beneath its item, with the provider, ticket key, relation, and full task URL on a further indented line. Matching keys are qualified when needed. Both views use local mappings without contacting ticket systems; links do not imply current task status or ownership.

`ki repo roadmap list` reads the canonical work-item records in selected repositories without changing them. The roadmap location comes only from the declared `[skills.ki-work].adapter` and its adapter table, never from an existing directory. A selected repository that declares no local adapter, or lacks its declared roadmap directory, contributes no roadmap and does not make the list fail; malformed, unsafe, unreadable, or misconfigured roadmap evidence remains a diagnostic and returns status `1`.

Its default deterministic text output uses the same framed grouping style as repository audits: each repository has a header, nested horizon and lifecycle branches, diagnostics, and a compact summary. Use `--aggregate` for one selected-set inventory grouped by lane; item identifiers carry the repository-aligned prefix, while no-roadmap and diagnostic sections name their repositories. It is a scanning view, not a cross-repository priority queue. Lanes run `now`, `next`, `soon`, `future`, `hold`, then `triage`, then `done` and `cancelled` last, and the summary shows the `NOW=` count without a cap. Within each lane, open records run unblocked before blocked, then by `priority` (`high`, `medium`, `low`; unset is `medium`), then by `size` smallest first with unsized last; priority never crosses lanes, and an aggregate view keeps each repository's records together. Labels show a non-medium priority and any size. `priority` must be `high`, `medium` or `low`, `size` must be `s`, `m`, `l` or `xl`, and a `ready` record must not be `xl`; any other value makes the record unreadable. During the field migration window, a `gaps` section names each open record without `size`, an adopted open record without `kind`, a retired `initiative`, a theme named beside its project, `purpose: adoption`, or a retired horizon, in the backpack checker's wording, and the summary counts them in `GAPS=`; done and cancelled records are exempt from the `size` and `kind` gaps, and gaps never change the exit status. Records in old shapes - the `waiting-for`, `parked` or `triage` horizons, `theme`, `waiting-on-trades`, `intake-disposition`, or an adopted open record without `kind` - still list, marked `legacy` and counted in `LEGACY=`. A `component` must be declared in the repository's `[skills.ki-work-roadmap].components` vocabulary; any other value makes the record unreadable. Use `--horizon <value>` or `--status <value>` to filter records before rendering; `--horizon` also takes a comma-separated list or a repeated flag, as in `--horizon now,next`. A folder's `_index.md` page, and any other file whose name leads with `_`, is not read as a work item.

Records are read only from `docs/roadmap/items/`, in a project repository and a Knowledge Base alike, through the one `roadmap` adapter; a declared `kb-streams` adapter is refused. Every record field is `ki-` and kebab case, such as `ki-status` and `ki-blocked-by`, and this guide names each by its short name; an outside tool's fields keep theirs, the record's `title` and Obsidian's `tags`, `aliases` and `cssclasses`, so there is no `ki-title`, and keys nested in a field, such as `ki-hold`'s `reason`, keep their names. A record carrying a known field in an old form, unprefixed or prefix-then-snake, is not read: it gets one warning naming each old form and its new name, and no fault, until the one-time migration renames them. A Knowledge Base record may also carry the `ki-repo-kb` note fields `ki-note-type`, `ki-updated`, `ki-reviewed`, `ki-created` and `ki-author`; any other field there is a warning, while a project repository rejects it. Retired positions are never read, and each is a warning that never changes the exit status: records directly under `docs/roadmap/`, a `Streams/Roadmap/` folder, the ledger under its retired name `_ISSUES.md` or with its fields named `last_id`, `areas` or `work` rather than `ki-last-id`, `ki-areas` and `ki-work`, and a `README.md` or `Roadmap.md` folder page. A Knowledge Base's top-level `knowledge/` or `graph/` folder is not read and raises no warning.

`ki repo roadmap list --by project` or `--by theme` groups text output by the record's project or theme, deriving a project's theme from the Capital's `docs/roadmap/projects/` notes, one flat note per Project naming its `ki-slug`, `ki-theme` and `ki-lifecycle`, and reading themes from `docs/roadmap/themes/`, which it finds through the repository's declared `[skills.ki-repo].capital` and the local ki registry. Records with neither land in an `unassigned` group. An unavailable registry, or a record whose project and theme disagree, is a warning; the list still renders and exits `0`. The registry's retired positions are never read, and each is a warning: `Streams/Projects/` and `Streams/Themes/`, a `Projects.md` or `Themes.md` folder page, a folder inside `docs/roadmap/projects/` or `docs/roadmap/themes/`, and a note naming `slug` without the `ki-` prefix. A record's legacy `ki-initiative` still groups as its theme. `--by area` groups by the record's fixed area, labelled with the title that `[skills.ki-work-roadmap.areas]` maps to its code; a legacy bare areas list still reads, without titles. `--by` implies `--aggregate`: groups span the whole selected set, the same Project from several repositories merges into one group, a Project from another territory is qualified with that territory's name, and each Project group shows its registry `lifecycle`, such as `[active]`. `--by` applies only to text output. For example, `ki repo --territory knowledge-islands roadmap list --by project --horizon now,next` shows the Now and Next work of a whole territory by Project.

`ki repo roadmap stats` reports active count, median and maximum age and inactivity, plus a selected-set aggregate when multiple repositories are selected. Text output renders compact compound durations such as `1d 2h 3m 4s`; `--format json` retains exact numeric seconds in the versioned automation contract. `--stale-after <positive-duration>` accepts seconds, minutes, hours, or days such as `7d`.

Malformed or unsafe work items become a diagnostic for only that selected repository, while other selected repositories still report; any such diagnostic makes the command exit with status `1`.

`ki repo roadmap prune [id]` removes every canonical `done` or `cancelled` record in the selected repository set when no ID is supplied. With an ID, it requires exactly one selected repository and removes only that named terminal record. By default it then commits each repository's deletions as one commit containing only those paths, with the subject `chore(roadmap): prune <N> done work record(s)` and one `- <ID>` body line per record; commit hooks run, a failed commit restores the records, a commit that a hook widened with other paths is reported as an error, and Git history remains the archive. Before deleting anything it refuses a repository that is not a Git work tree, has staged changes, or holds an untracked or modified selected record. `--no-commit` only deletes the records, and `--dry-run` reports the records and planned commits without changing anything. `--standing` applies the standing prune (PRUNE-RECORDS a) in place of an ID: it keeps only records whose `done` or `cancelled` state was first committed at least 7 days ago and whose terminal commit, with every commit of the repository the record names, is on the upstream default branch as last fetched, and prints a `not due` line with its reason for each other terminal record; it never closes or cancels a record. `ki repo roadmap promote <id> [horizon]` and `ki repo roadmap demote <id> [horizon]` move one explicitly named item one horizon toward `now` or `hold`, respectively; an optional destination permits a direct move only in that direction, and the destination must suit the status (`ready` sits at `now`, `next` or `hold`; `in-progress` and `awaiting-review` at `now` or `hold`). Entering `hold` requires `--reason waiting-for|pre-empted` and `--condition <text>`, with an optional `--review <date>`; leaving `hold` requires an explicit destination and removes the hold. Triage, done, cancelled and legacy-shaped records do not move. These operations change only the canonical work-item file and preserve lifecycle status.

`ki repo roadmap migrate` previews the mechanical move of open records to the current model: a `triage` horizon becomes `ki-status: triage`, `waiting-for` becomes `ki-horizon: hold` with a condition lifted from the record or a `REVIEW:` placeholder, and `ki-waiting-on-trades` is dropped, asking for the trade to be named in the hold condition. A record at the retired `parked` horizon, or with `hold.reason: parked`, is not migrated: it fails until its keeper unparks it, holding it as `waiting-for` or `pre-empted` or moving it to `now` or `next`. It prints a before and after comparison per record and leaves `theme`, `kind`, `project` and `purpose` alone. `--apply` writes the changes, advancing `ki-updated-at`, and requires exactly one selected repository; it never commits, and a second run finds nothing to do.

Creation, shaping, readiness, implementation, acceptance, and completion remain backpack-process and human-authority operations. The native commands do not infer those judgments or alter a peer repository.

## Install MCP source releases

Install a governed MCP server source from an exact annotated release, or omit the version to select its latest stable GitHub Release:

```sh
ki mcp install owner/repository 1.2.3
ki mcp install owner/repository
ki mcp list owner/repository
```

Use explicit `--auth github-cli` for private repositories. KI verifies and builds the release into a versioned local installation, records path-free provenance, and atomically activates it. Updates retain complete prior versions for offline rollback; uninstall removes the source installation. Client binding remains a separate operation. See [the local installation guide](docs/guides/user/local-installation.md) for authentication, update, rollback, and recovery details.

## Install

After the first immutable release, download `install.sh` from an exact released tag, inspect it, then run it with that tag:

```sh
curl --fail --location --proto '=https' --proto-redir '=https' --output install.sh \
  https://raw.githubusercontent.com/knowledgeislands/tools-ki/vX.Y.Z/install.sh
bash ./install.sh vX.Y.Z
```

The installer carries the pinned public key and verifies the release's Ed25519-signed checksum manifest before downloading the platform archive. It supports macOS (Apple Silicon and Intel) and x86_64 glibc Linux. Use an explicit version for every public installation. The equivalent pinned pipe form is `curl -fsSL https://knowledgeislands.info/install/ki | sh -s -- vX.Y.Z`; omitting the version deliberately resolves the latest release.

The Homebrew tap will move to these same release artifacts after that first immutable release.

[Install ki and run it for the first time](docs/guides/user/getting-started.md) takes this further: what `ki bootstrap` does, how to register the first repository, and how to verify and recover from each step.

`install.sh --link` is exclusively for development from a local checkout. Read the [local development guide](docs/guides/developer/local-development.md) for that path and the `ki dev local set <backpack-id> <path>` / `on [backpack-id]` / `off [backpack-id]` lifecycle. Each installed backpack can have an independent local source; omitting the ID from `on` or `off` applies the transition to all configured sources.

The tracked [ki(1) manual](man/ki.1) defines the intended V1 command surface.

## Documentation map

- [Decision Records](docs/decisions/_index.md) explain why the platform is shaped as it is.
- [Specifications](docs/specs/_index.md) define the accepted observable behaviour and its verification evidence.
- [Guides](docs/guides/_index.md) explain how to operate, develop, and release `ki`, routed by audience: [user guides](docs/guides/user/_index.md) and [developer guides](docs/guides/developer/_index.md).
- [Roadmap](ROADMAP.md) shows active delivery work and its lifecycle state.
- [Changelog](CHANGELOG.md) consolidates the current pre-1.0 command surface and notable changes; tags and releases retain the exact 0.x snapshots.

## Find local capabilities and documentation

`ki backpack search <query>` searches only verified installed backpack capabilities, without contacting a registry or discovering a repository.

`ki repo store list|create|bind|unbind|absent` manages the store roles declared by a selected repository: a Knowledge Base declares `notes`, the repository root, with optional `shared`, `sources` and `legacy`, and a project repository may declare `store_roles = ["sources"]` and no other role; `sources` and `legacy` use explicit machine-local bindings or a recorded absence on this host. `shared` names the partial knowledge base a host links into its zones, a role and never a path: the host's own links reach it, so `ki` lists it as linked and binds, creates, opens, repairs and checks nothing for it. A missing or unavailable store warns with its fix and never blocks `open`, `repair` or `doctor`; a folder the host refuses, as macOS privacy protection does over SSH, reads as `access denied` with its fix, never as missing. An error with a known remedy prints it on a `next:` line. See the [repository operations](docs/guides/user/repository-operations.md#manage-declared-stores) guide.

`ki diag` reports share-safe tool/version, proven installation mode, executing host platform/architecture, runtime, and configuration state; `--full` includes local paths and identities. `ki doctor` adds its read-only health scope, checks, verdict, and pass/warn/fail/skipped counts, including direct-CWD legacy `.ki-meta/` and `.ki/` findings; it does not check package freshness. `ki repair` previews repairs to missing, dangling, or stale configured user-skill projections and recognised legacy configuration metadata; `ki repair --apply` applies them. `ki repo repair` handles a selected repository's KI-managed projections. `--dry-run` changes nothing in either. `ki docs` prints labelled public CLI, site, manual, and roadmap locations without opening a browser.

[Maintain a local installation](docs/guides/user/local-installation.md) explains the local-only behaviour and safety boundary of each of these, including which of them only ever report. Use `ki --help` or `ki <command> --help` for exact grammar; the tracked manual remains authoritative.
