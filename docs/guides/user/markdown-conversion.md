# Convert Obsidian links to GitHub Markdown

`ki markdown gfm` converts the Obsidian links in a batch of Markdown files to GitHub-flavoured Markdown (GFM), so the notes read correctly on GitHub and in any CommonMark renderer. It converts only what is mechanical. Everything that needs an owner's judgement is left exactly as it is and listed, and the batch is applied only once each listed item has been decided. Each batch runs as a cycle: preview it, decide what it lists, and apply it.

## What it converts

| Obsidian                                                 | GFM                                                    |
| -------------------------------------------------------- | ------------------------------------------------------ |
| `[[observatory]]`                                        | `[observatory](Projects/observatory.md)`               |
| `[[Projects/observatory\|Observatory]]` in a table cell  | `[Observatory](Projects/observatory.md)`               |
| `![[Island Map (v2).png]]`                               | `![Island Map (v2).png](<../Diagrams/Island Map (v2).png>)` |
| `[the rig](Enactment%20Process.md#Some%20Heading)`       | `[the rig](<Enactment Process.md#Some%20Heading>)`     |

Destinations are relative to the note that holds the link. A destination holding a space or a parenthesis goes in angle brackets. `%`, `#`, `?` and angle brackets in a file name are percent-encoded, and any other escape in a `%20` link is kept. The link text is escaped so GitHub shows it literally.

Heading links, such as `[[Guide#Set up the Rig]]`, convert only when the batch's decisions file sets `heading_fragments = "github"`. The fragment is then the heading's GitHub slug, matched by its exact text first and then case-insensitively.

## How targets resolve

The candidates are every regular file under the vault root, except dot-entries such as `.git`, `.obsidian` and `.trash`, and `node_modules`. Symbolic links are not followed. The root is the nearest directory above the working directory that holds `.obsidian` or `.git`, unless `--root <dir>` names another.

A target without an extension is tried with `.md` first, then as written. Three steps are tried in order, and the first that finds anything decides:

1. **Beside the note:** a file at that path relative to the note's own folder.
2. **Full path:** a file at that path from the root.
3. **Leaf name:** any file whose path ends with the target.

The first two steps prefer the exact spelling, then accept a unique case-insensitive match. The third is case-insensitive only. When a step finds more than one file, the link is listed as ambiguous with its candidates, and no single one is chosen. A converted link always carries the file's spelling on disk, so `[[streams/themes/themes]]` becomes a link to `Themes/Themes.md`.

## What it lists

Each item is listed as `path:line: kind text`. Its bytes are left as they are.

| Kind                   | Meaning                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `ambiguous`            | More than one candidate at the deciding step                                         |
| `unresolved`           | No candidate, including a `%20` link to a missing file or a malformed escape         |
| `heading-link`         | A heading link, while the batch has not decided heading fragments                    |
| `missing-heading`      | A heading link whose heading the target does not have                                |
| `block-reference`      | A link to a `^block`                                                                 |
| `sized-embed`          | An image embed with a size, such as `![[map.png\|400]]`                              |
| `transclusion`         | An embed of a note, or of an image with a subpath                                    |
| `front-matter-link`    | A link inside front matter                                                           |
| `comment-link`         | A link inside a `%%` or HTML comment, including an unclosed one                      |
| `template-destination` | A link inside a `{{ }}` or `<% %>` template expression, or with one in its target    |
| `callout`              | A callout GitHub does not render: a custom type, or any type with a fold marker      |
| `dataview`             | A Dataview fence or inline query                                                     |
| `protected`            | A whole file under `_Voice Notes`, or under a protected path the decisions file names |
| `generated`            | A whole file that opens with a `<!-- generated` comment                              |
| `encoding`             | A whole file that is not valid UTF-8                                                 |

Links inside fenced or inline code are examples, so they are neither converted nor listed. Neither is an escaped `\[[`.

## Preview, decide and apply

Run a dry run over the batch's explicit paths. A directory contributes the Markdown files under it.

```sh
ki markdown gfm --dry-run --preview /tmp/streams.preview.json Streams
```

The dry run prints a zero-context diff for each changed file, then the item list, then a summary line, and it writes the preview. Review the diff, then decide each listed item in a TOML decisions file:

```toml
heading_fragments = "github"
protected = ["Streams/Archive"]

[[item]]
path = "Streams/Projects/Projects.md"
text = "[[Themes]]"
action = "convert"
target = "Streams/Themes/Themes.md"

[[item]]
path = "Streams/Streams.md"
text = "[[{{project}}]]"
action = "keep"
```

An item is matched by its file and its exact text, as listed:

- `keep` leaves that text as it is.
- `convert` resolves an ambiguous or unresolved link to the named target, which must exist under the root in its exact case. A `convert` decision for any other kind of item is ignored, and the item stays undecided.

The command refuses a key it does not define. Run the dry run again with `--decisions` and review the new preview. When the summary shows no undecided items, apply with the same paths and decisions:

```sh
ki markdown gfm --decisions streams.toml --preview /tmp/streams.preview.json --manifest /tmp/streams.manifest.json Streams
```

The apply plans the batch again and writes nothing at all if the root, the decisions file, the set of files or any file's bytes or conversion differs from the preview, or if any item is still undecided. It then creates the manifest, which must be a new file, and only then rewrites the changed files.

## Roll back

The `ki/markdown-gfm-manifest/v1` manifest records, for each changed file, its root-relative `path`, the SHA-256 digests of its contents `before` and `after`, and its `preimage`. To reverse a batch, check that each file's current digest is still `after`, then write its `preimage` back. Commit a batch by explicit path, so that a rollback is one commit too.

## Guarantees

- Every byte outside a converted link is copied unchanged, and each converted link is parsed back and checked against the file it should point to before the plan is accepted.
- The command never formats or reflows a file. Run any formatter as its own step.
- A converted batch converts to itself: a second dry run reports no changes.
- Only the named paths are read for conversion and only changed files among them are written. The rest of the vault is read only to resolve targets and headings.

## Convert a whole repository

`ki repo convert-links` converts every wikilink in one repository's notes in a single pass, where `ki markdown gfm` converts explicit paths a batch at a time. Use it when an owner wants a repository's links in GitHub form and its folders renamed to kebab case together. It writes links as `[Title](<path/note.md>)`, relative to the note, and it never renames a file. It leaves alone the notes in a folder named exactly `tn` and everything below it (parked True North material), and every note in a repository in the `tn` territory.

1. Run it as a dry run, with `--sample` to see a few conversions as before and after, and read the counts. Converted links are what it will write. Links it leaves are listed with their file and line: ambiguous or missing links, links whose case differs from their file's, links read as a URL scheme such as `[[Mission: Impossible]]`, and links in code, comments, front matter and `{{ }}` placeholders.
2. Decide the wrong-case links. They are left unchanged by default; `--case-insensitive` converts those that match exactly one file. Fix the listed broken links by hand if they matter.
3. Start from a clean tree that is level with its remote, then run it with `--apply`. It checks first that each converted link resolves to the file the wikilink did and that each anchor names a heading, and it writes nothing if any does not. It then commits once per top-level folder, so each zone can be reviewed or reverted alone. `--zone` limits a run to the notes under a path prefix.
4. Run `ki repo rename-files` afterwards to rename the files and folders; it rewrites the converted links as it moves their targets. Renaming first and converting afterwards works too, and either order leaves every link resolving. Anything at or below a folder named exactly `tn` is left as it stands (`tn parking`), its links unread and links into it unchanged, while `tnx`, `tn-*` elsewhere and `TN` are renamed; a repository in the `tn` territory is skipped whole. Read its dry run's `skipped` section too: it lists, with the reason, every file and folder whose name the rule flags but an exemption leaves (received material, a chat export, a working area `+/` or `-/`, a code source tree and the like), counted as `SKIPPED=` in the summary, so nothing the audit will still flag is silent. A folder holding `_chat.txt`, a `WhatsApp Chat*.txt`, or WhatsApp attachments in a folder named `WhatsApp` is a chat export, so it and what is in it keep their names. `--format json` prints the same plan as `ki/rename-files/v1`. With `--apply` it lands one commit per zone, a top-level folder or the root, as `chore(files): rename 12 files and 3 folders in <zone>`, holding the zone's renames and the links rewritten in the zone's own notes; the links rewritten in a zone nothing was renamed in follow in one last `fix(links)` commit. Quoted paths in `.ki.toml` and `docs/diagrams/diagrams.toml` are rewritten with the rename.

### If an apply fails part way

Both `--apply` commands wait up to about five seconds for the worktree's `index.lock` to clear before changing anything, and stop with nothing changed if it stays held. They keep a record of what they do: the starting commit and branch, each commit they make with its SHA, and every path they rename, rewrite or create. If a step fails, they roll back only that record, and never reset or clean the whole tree, because another session may share the checkout.

1. They first check that the commits on `HEAD` since the start are exactly the ones they made, on the branch they began on, and that the working tree and index hold no change outside the paths they were working on. A file they committed that is edited afterwards counts as someone else's.
2. If that holds, a mixed `git reset` returns the branch and index to the starting commit, the files they created are deleted by their recorded paths, and the others are restored from the starting commit by path. The tree is as it was, and a failure before any change leaves nothing changed.
3. If a foreign commit, a moved branch, or a foreign edited or untracked file has appeared, they change nothing further, exit non-zero and list what they found, the starting commit, their own commits and their paths. Restore by hand once the other work is safe: `git reset -q <start>` to move the branch back while keeping the working tree, delete the files they created, and `git restore --source=<start> --worktree -- <paths>`. Do not use `git reset --hard` or `git clean` over a tree that holds other work.

One limit: a change another session makes to a file the command is itself in the middle of changing, before its commit, cannot be told from the command's own.

The command pushes nothing. Push each repository from the machine where you ran it once you have reviewed its zones.
