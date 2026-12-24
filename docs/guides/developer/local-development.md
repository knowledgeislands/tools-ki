# Local development

`tools-ki` supports released Homebrew and signed-release installations, plus an explicit link to the current checkout. The link mode exposes the checkout's unreleased version; released modes run the selected released executable.

In a linked worktree, provide the isolated boundary tool dependencies under `tooling/depcruise/node_modules` as well as the root dependencies before running the full gates. The repository audit requires the boundary dependencies to be physically inside the worktree; copy that verified dependency directory from the primary checkout for offline work.

## Run the checkout directly

Run the checkout without changing any installation:

```sh
./bin/ki --help
./bin/ki doctor
```

This source entry point is a POSIX shell launcher that needs Bun but not a Bun on `PATH`: it takes `bun` from `PATH`, then `$BUN_INSTALL/bin`, `~/.bun/bin`, the mise shims, `/opt/homebrew/bin` and `/usr/local/bin`, so it also runs from a non-login shell such as plain SSH. It runs the typed command modules in `src/` directly.

## Test shell completions

`ki completion` prints a script; it does not install or refresh a shell's persisted completion file. Test the checkout's current Zsh completion in the current terminal with:

```zsh
source <(./bin/ki completion zsh)
```

This replaces the loaded `_ki` function for that shell only. It is the right path when a development checkout changes command grammar or completion rendering.

Zsh startup normally autoloads a static `_ki` file from a directory in `fpath`, such as `~/.zsh/completions/_ki`. Restarting the terminal reloads that static file, not the checkout's freshly generated source. Update that managed file only when deliberately changing the persisted user completion configuration.

Before sourcing either script, parse its generated form:

```sh
./bin/ki completion bash >/tmp/ki.bash && bash -n /tmp/ki.bash
./bin/ki completion zsh >/tmp/ki.zsh && zsh -n /tmp/ki.zsh
```

## Develop a compatible backpack locally

Keep a local backpack source separate from its active projection:

```sh
ki dev local set knowledgeislands/ki-agent-backpack /path/to/ki-agent-backpack
ki dev local set humansnotrobots/hnr-agent-backpack /path/to/hnr-agent-backpack
ki dev local on
# make and test backpack changes
ki dev local off
```

`set` accepts any backpack identity already present in the installed KI estate. It validates and remembers that identity and physical checkout without changing the installed backpack or managed user-skill links. Each installed backpack can have its own remembered source. Remembered checkouts belong to the host: they live in `$XDG_STATE_HOME/ki/locals.toml`, never in the portable `config.toml`, so two machines sharing one configuration can each remember their own checkout. Entries an older `ki` wrote below `[locals]` in `config.toml` are moved to the host-local file once, by the first `ki dev local set` or `ki bootstrap`; `ki` leaves them in `config.toml` and then ignores them with a warning until they are removed from its source. Until the move, `ki diag` and `ki dev local on|off` read them with a warning. An invalid host-local file is refused, never bypassed.

The checkout and installed backpack root both use `.ki.toml` and must retain the same `[skills.ki-repo-backpack].prefix`; local mode is a mutable source for the same provider identity, not a way to change or claim a capability namespace. Release archives also carry `.ki.toml` directly. The one translation is the backpack rename: for one release, a `*-agentic-harness` identifier names the same backpack as its `*-agent-backpack` spelling, and `[skills.ki-repo-harness]` is still read for the prefix.

`on` makes each selected checkout the complete active backpack root and reconciles that backpack's KI-managed user-skill links to their current local sources on every invocation. Metadata and payloads therefore always come from the same checkout; local mode never assembles a hybrid from an installed archive and selected linked directories. `on <backpack-id>` selects one remembered backpack; `on` without an ID selects all of them. A remembered checkout that is missing on this host is refused; remember another with `set`.

`off` restores selected backpacks from their configured verified archives and reprojects their links, while retaining each remembered identity and checkout for the next `on`. `off <backpack-id>` selects one remembered backpack; `off` without an ID selects all of them.

`ki bootstrap` and `ki bootstrap --refresh` keep an active canonical local mode: they project the core user skills from the checkout and never replace it with the archive. When the canonical root link cannot be kept, because its checkout is missing, it targets a different checkout, or no source is remembered, bootstrap prints a `ki: warning:` line with the reason, restores the verified archive and re-points every configured canonical skill to it. Run `ki dev local on` once the checkout is back, or `ki dev local set` first when no source is remembered. A checkout that fails inspection stops bootstrap with an error and leaves local mode in place.

Use `ki diag --full` to see every remembered source and whether its local mode is off or on; use `ki doctor` to identify missing, broken, or wrong-target managed links while mode is on, direct-CWD legacy `.ki-meta/` or `.ki/` directories, and invalid direct-CWD `.ki.toml` declarations.

## Command structure

`src/cli.ts` owns only command assembly, help routing, and exit-code rendering.

`src/context.ts` creates the shared `KiContext` at the host boundary. It resolves physical paths and injects process capabilities such as streams, network access, command execution, filesystem inspection, clocks, timers, and interrupt handling so command tests can replace them without changing domain code.

Each public command or command group lives under `src/commands/`, with leaf modules named after the command surface and nested command groups represented by matching directories. A command owns Commander grammar, argument and option validation, adaptation from `KiContext`, terminal presentation, and exit translation. Shared terminal primitives live under `src/commands/presentation/`; support shared only by repository commands lives under `src/commands/repo/shared/`. Keep terminal wording, trees, tables, icons, progress bars, and elapsed-time rendering on this side of the boundary.

`src/core/` is organised by domain. Focused operation modules own extracted orchestration and mutation while receiving only the capabilities they need; those operation boundaries do not import Commander, `KiContext`, command modules, or terminal presentation. Long-running operations report semantic events through injected observers so commands can stream progress as work happens without making the operation depend on a particular display. Domain entry points are their `index.ts` barrels; cross-domain infrastructure is limited to errors, paths, and the validated atomic-write boundary under `src/core/filesystem/`.

Repository selection, execution, progress events, and subprocess handling are grouped below `src/core/repository/`. Roadmap operations live below `src/core/work/`. Territory resolution and its local-client target adapters live below `src/core/territory/`; each target adapter owns one client's process invocation, while the Territory barrel exposes supported identifiers to every opening command. The observable contracts remain in the repository operations and Territories specifications rather than being duplicated here.

`src/agents/vendors/` contains vendor-specific runtime descriptors and conventions. `src/agents/shared/` contains vendor-neutral descriptor types and detection, while the top-level agent services coordinate configuration, managed skills, capability status, bootstrap, and repository activation through the public `src/agents/index.ts` boundary.

Tests exercise this composition through `run(args, context)` and the `sandbox()` helper in `src/tests/cli/_cli_helper.ts`. Add coverage at that CLI boundary: assert stdout, stderr, exit status, and sandbox filesystem effects rather than coupling tests to internal modules.

Runtime operations keep an explicit public facade under `src/core/runtime/`, with dependency-neutral contracts and focused preparation, audit, education, and conform modules; `publication.ts` and `runner.ts` remain separate runtime services.

## Build a compiled executable

Build and run a standalone executable for the current platform without changing any installation:

```sh
bun run build
./dist/ki doctor
```

The compiled executable contains the Bun runtime and its dependency graph, so it does not need Bun on `PATH`. Public installation is deliberately release-based: `install.sh` verifies a signed archive instead of copying a mutable local build.

## Rebuild the local `ki` from `main`

Releases are held until one is due under the release-on-demand policy named in [Release tools-ki](releasing.md#when-to-release), so the owner uses newly delivered capability by rebuilding the default installation from `main`. Run this one command from a clean primary checkout:

```sh
git switch main && git pull --ff-only && bun install --frozen-lockfile && bun run build && install -m 755 dist/ki "$HOME/.local/bin/ki" && install -m 644 man/ki.1 "$HOME/.local/share/man/man1/ki.1"
```

It replaces the compiled executable and manual at the installer's default destinations with a build of current `main`. The rebuilt executable still reports `Installation  release` and the last released version from `package.json`, because both come from the compiled build rather than a published release; check `git log -1` in the checkout to see which commit is installed. Run `./install.sh` to return to the latest signed release.

## Link a development command

Install a symbolic link to the current checkout into a dedicated development command directory:

```sh
KI_CLI_INSTALL_DIR="$HOME/.local/ki-dev/bin" ./install.sh --link
PATH="$HOME/.local/ki-dev/bin:$PATH" ki doctor
```

`ki diag` reports `Installation  local` when that link is running. The link points at the checkout's `bin/ki`, a POSIX launcher that finds Bun on `PATH`, `$BUN_INSTALL`, `~/.bun/bin`, the mise shims or `/opt/homebrew/bin`, so it runs from a bare `PATH` too. It runs `src/main.ts` through Bun, and the `ki(1)` link follows subsequent manual edits; reinstall only when changing target directories or replacing the link with a release installation.

Set `KI_MAN_INSTALL_DIR` when the manual should be installed outside the default sibling `share/man/man1` directory.

## PATH precedence

The first `ki` directory in `PATH` wins. If Homebrew's `bin` directory comes before the linked development directory, `ki` runs the Homebrew release instead of this checkout.

To make the default linked installation take precedence, place the local bin directory before Homebrew in the shell startup configuration:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

Open a new shell, or run `rehash` in Zsh, after changing `PATH`. Use `command -v ki` or `which -a ki` to inspect the selected executable and all available candidates.

## Compare with Homebrew

To compare the two installations without changing `PATH`, invoke both executables explicitly:

```sh
"$(brew --prefix ki)/bin/ki" --version
./bin/ki --version
```

The first command runs the currently installed Homebrew release. The second runs this checkout.

## Release work

Release signing, protected GitHub environment configuration, and publication are covered by [Release tools-ki](releasing.md).

## Read the manual

The tracked manual is [ki(1)](../../../man/ki.1). Preview it from a checkout with:

```sh
man -l man/ki.1
```

The manual groups the intended V1 commands by purpose. Keep its command inventory, runtime registration, completion inventory, and black-box CLI contracts aligned.
