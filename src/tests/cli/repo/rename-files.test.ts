import { chmod, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { type Runner, runCommand, type Sandbox, sandbox } from '../_cli_helper.ts'

const declaration = `[repo]
backpacks = ["knowledgeislands/ki-agent-backpack"]

[skills.ki-repo]
repo_type = "project"
primary_shape = "ki-repo-project"
repository = "https://github.com/example/names"
title = "Names"
description = "Fixture."
repo_code = "NAMES"
visibility = "private"

[skills.ki-repo-project]
`

/** A committed repository holding old-form names, links to them in each form, and exempt names. */
const fixture = async (): Promise<{ box: Sandbox; root: string }> => {
  const box = await sandbox()
  box.setRunner(runCommand)
  const area = box.project
  await area.write('.ki.toml', declaration)
  await area.write('README.md', '# Readme\n')
  await area.write('docs/My Notes.md', '# Notes\n')
  await area.write('docs/Plan.md', '# Plan\n')
  await area.write('docs/KI-TOOL-CLI-101-Keep.md', '# Record\n')
  await area.write('data/Sheet_One.CSV', 'a,b\n')
  await area.write('docs/Gone.md', '# Gone\n')
  await area.write('docs/Empty.md', '---\nki-inputs: []\nki-outputs:\nother:\n  - docs/Plan.md\n---\n')
  await area.write(
    'config/app.toml',
    'plan = "docs/Plan.md"\nurl = "https://example.com/docs/My%20Notes.md"\nkeep = "MyPlan.md Plan.mdx"\n'
  )
  await area.write('.github/workflows/ci.yaml', 'run: cat Plan.md\n')
  await area.write('sources-x/Cfg.toml', 'plan = "Plan.md"\n')
  await area.write('sources-x/Big File.md', 'untouched [x](../docs/My%20Notes.md)\n')
  await area.write(
    'docs/index.md',
    [
      '---',
      'title: Index',
      'ki-inputs: [docs/Plan.md, "docs/My Notes.md"]',
      'ki-outputs:',
      '  - docs/My Notes.md',
      '---',
      '',
      '[notes](My%20Notes.md#top) and [plan](./Plan.md) and [[Plan]] and [[My Notes#Head]] and [[Plan|the plan]].',
      '[blob](https://github.com/example/names/blob/main/docs/My%20Notes.md#x) ',
      '[other](https://github.com/example/other/blob/main/docs/My%20Notes.md)',
      '[record](KI-TOOL-CLI-101-Keep.md) [up](../../outside/Thing.md)',
      '[angle](<My Notes.md>) [anchor](#top) [bad](Bad%ZZ.md) [[#Head]] [[plan]] [[Gone]] [[Plan.md]]',
      '[ref][r]',
      '',
      '[r]: Plan.md',
      '',
      '```',
      '[code](My Notes.md) [[Plan]]',
      '```',
      ''
    ].join('\n')
  )
  await area.git(['init', '-q', '-b', 'main'])
  // The command commits as the repository's own identity, and a clean CI host has none.
  await area.git(['config', 'user.name', 'ki sandbox'])
  await area.git(['config', 'user.email', 'sandbox@ki.invalid'])
  await area.git(['add', '--all'])
  await area.git(['commit', '-q', '-m', 'fixture'])
  return { box, root: await realpath(area.path) }
}

const run = (box: Sandbox, root: string, apply = false) =>
  box.run(`ki repo --repo ${root} rename-files${apply ? ' --apply' : ''}`)

describe('[ki repo rename-files]', () => {
  test('a dry run lists renames and link rewrites and changes nothing', async () => {
    const { box, root } = await fixture()
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('docs/My Notes.md -> docs/my-notes.md')
    expect(result.stdout).toContain('docs/Plan.md -> docs/plan.md (case only, through a temporary name)')
    expect(result.stdout).toContain('data/Sheet_One.CSV -> data/sheet-one.csv')
    expect(result.stdout).not.toContain('README.md ->')
    expect(result.stdout).not.toContain('KI-TOOL-CLI-101-Keep.md ->')
    expect(result.stdout).not.toContain('Big File')
    expect(result.stdout).toContain('[relative] My%20Notes.md -> my-notes.md')
    expect(result.stdout).toContain('[wiki] Plan -> plan|Plan')
    expect(result.stdout).toContain('[wiki] My Notes#Head -> my-notes#Head|My Notes')
    expect(result.stdout).toContain('[input] docs/Plan.md -> docs/plan.md')
    expect(result.stdout).toContain('[output] docs/My Notes.md -> docs/my-notes.md')
    expect(result.stdout).toContain('[blob] https://github.com/example/names/blob/main/docs/My%20Notes.md')
    expect(result.stdout).not.toContain('example/other')
    expect(result.stdout).toContain('out-of-repository references (left alone) (1)')
    expect(result.stdout).toContain('../../outside/Thing.md')
    expect(result.stdout).toContain('2 tracked files under sources-* never touched')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
  })

  test('apply renames with git mv, rewrites links and lands one commit', async () => {
    const { box, root } = await fixture()
    const result = await run(box, root, true)
    expect(result.output).not.toContain('error')
    expect(result.exitCode).toBe(0)
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    const tracked = (await box.project.git(['ls-files'])).split('\n')
    expect(tracked).toEqual(
      expect.arrayContaining([
        'docs/my-notes.md',
        'docs/plan.md',
        'data/sheet-one.csv',
        'README.md',
        'sources-x/Big File.md'
      ])
    )
    expect(tracked).not.toContain('docs/Plan.md')
    expect(tracked).not.toContain('docs/My Notes.md')
    const index = await box.project.read('docs/index.md')
    expect(index).toContain('ki-inputs: [docs/plan.md, "docs/my-notes.md"]')
    expect(index).toContain('  - docs/my-notes.md')
    expect(index).toContain('[notes](my-notes.md#top)')
    expect(index).toContain('[plan](./plan.md)')
    expect(index).toContain('[[plan|Plan]]')
    expect(index).toContain('[[my-notes#Head|My Notes]]')
    expect(index).toContain('[[plan|the plan]]')
    expect(index).toContain('https://github.com/example/names/blob/main/docs/my-notes.md#x')
    expect(index).toContain('https://github.com/example/other/blob/main/docs/My%20Notes.md')
    expect(index).toContain('[code](My Notes.md)')
    expect(await box.project.read('sources-x/Big File.md')).toContain('../docs/My%20Notes.md')
    const message = await box.project.git(['log', '-1', '--format=%s'])
    expect(message).toBe('chore(files): rename 5 files to kebab-case')
    const changed = await box.project.git(['show', '--stat', '--format=', '--name-status', 'HEAD'])
    expect(changed).not.toContain('sources-x')
  })

  test('a case-only rename lands on a case-insensitive file system', async () => {
    const { box, root } = await fixture()
    await run(box, root, true)
    // The name on disk is spelt as renamed, whatever the file system folds.
    const names = await box.project.git(['ls-files', 'docs'])
    expect(names.split('\n')).toContain('docs/plan.md')
    expect((await box.project.git(['ls-tree', '-r', '--name-only', 'HEAD'])).split('\n')).toContain('docs/plan.md')
    expect((await box.project.git(['ls-tree', '-r', '--name-only', 'HEAD'])).split('\n')).not.toContain('docs/Plan.md')
    const listing = (await import('node:fs/promises')).readdir(`${root}/docs`)
    expect(await listing).toContain('plan.md')
    expect(await listing).not.toContain('Plan.md')
  })

  test('refuses on a dirty tree', async () => {
    const { box, root } = await fixture()
    await writeFile(`${root}/docs/Plan.md`, '# Plan changed\n')
    await rm(`${root}/docs/Gone.md`)
    const dry = await run(box, root)
    expect(dry.stdout).toContain('--apply would refuse')
    const result = await run(box, root, true)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('uncommitted changes')
    expect(result.output).not.toContain(', ...')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
  })

  test('names only the first of many uncommitted paths', async () => {
    const { box, root } = await fixture()
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) await writeFile(`${root}/${name}.txt`, name)
    const result = await run(box, root, true)
    expect(result.output).toContain('a.txt, b.txt, c.txt, d.txt, e.txt, ...')
  })

  test('refuses a rename whose target exists and changes nothing', async () => {
    const { box, root } = await fixture()
    await box.project.write('docs/my-notes.md', '# Already\n')
    await box.project.git(['add', 'docs/my-notes.md'])
    await box.project.git(['commit', '-q', '-m', 'target'])
    const dry = await run(box, root)
    expect(dry.stdout).toContain('docs/My Notes.md cannot become docs/my-notes.md: the target exists')
    const result = await run(box, root, true)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('the target exists')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
    expect(await box.project.read('docs/Plan.md')).toBe('# Plan\n')
  })

  test('refuses two files that would take one name', async () => {
    const { box, root } = await fixture()
    await box.project.write('docs/My_Notes.md', '# Clash\n')
    await box.project.git(['add', 'docs/My_Notes.md'])
    await box.project.git(['commit', '-q', '-m', 'clash'])
    const dry = await run(box, root)
    expect(dry.stdout).toContain('would both become docs/my-notes.md')
  })

  test('refuses a repository under a sources-* folder', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.root.write('sources-ki/repo/.ki.toml', declaration)
    await box.root.write('sources-ki/repo/Name Here.md', '# x\n')
    await box.root.git(['init', '-q', '-b', 'main'], 'sources-ki/repo')
    await box.root.git(['add', '--all'], 'sources-ki/repo')
    await box.root.git(['commit', '-q', '-m', 'x'], 'sources-ki/repo')
    const result = await box.run(
      `ki repo --repo ${await realpath(`${box.root.path}/sources-ki/repo`)} rename-files --apply`
    )
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('sources-*')
  })

  test('reports nothing to rename for a conforming repository', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.project.write('.ki.toml', declaration)
    await box.project.write('docs/ok.md', '# ok\n')
    await box.project.git(['init', '-q', '-b', 'main'])
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'x'])
    const result = await run(box, await realpath(box.project.path), true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('nothing to rename')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
  })

  test('names a single file in the commit subject', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.project.write('.ki.toml', '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n')
    await box.project.write('One File.md', '# one\n')
    await box.project.git(['init', '-q', '-b', 'main'])
    await box.project.git(['config', 'user.name', 'ki sandbox'])
    await box.project.git(['config', 'user.email', 'sandbox@ki.invalid'])
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'x'])
    const result = await run(box, await realpath(box.project.path), true)
    expect(result.exitCode).toBe(0)
    expect(await box.project.git(['log', '-1', '--format=%s'])).toBe('chore(files): rename 1 file to kebab-case')
  })

  test('does not read blob links where the repository declares no identity', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.project.write('.ki.toml', '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n')
    await box.project.write('One File.md', '# one\n')
    await box.project.write('index.md', 'https://github.com/example/names/blob/main/One%20File.md\n')
    await box.project.git(['init', '-q', '-b', 'main'])
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'x'])
    const result = await run(box, await realpath(box.project.path))
    expect(result.stdout).toContain('One File.md -> one-file.md')
    expect(result.stdout).toContain('LINKS=0')
  })

  test('refuses a directory that is not the root of a Git working tree', async () => {
    const { box, root } = await fixture()
    await box.project.write('inner/.ki.toml', declaration)
    const result = await run(box, `${root}/inner`)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('not the root of a Git working tree')
  })

  test('reports a git failure outside any repository', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.project.write('.ki.toml', declaration)
    const result = await run(box, await realpath(box.project.path))
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('git rev-parse failed')
  })

  test('runs on exactly one repository', async () => {
    const { box, root } = await fixture()
    await box.project.write('inner/.ki.toml', declaration)
    const result = await box.run(`ki repo --repo ${root} --repo ${root}/inner rename-files`)
    expect(result.output).toContain('exactly one repository')
    expect(result.exitCode).not.toBe(0)
  })
})

/** A committed repository holding the given files, with an identity to commit as. */
const repositoryOf = async (files: Record<string, string>): Promise<{ box: Sandbox; root: string }> => {
  const box = await sandbox()
  box.setRunner(runCommand)
  for (const [path, text] of Object.entries(files)) await box.project.write(path, text)
  await box.project.git(['init', '-q', '-b', 'main'])
  await box.project.git(['config', 'user.name', 'ki sandbox'])
  await box.project.git(['config', 'user.email', 'sandbox@ki.invalid'])
  await box.project.git(['add', '--all'])
  await box.project.git(['commit', '-q', '-m', 'fixture'])
  return { box, root: await realpath(box.project.path) }
}

describe('[ki repo rename-files] skips what FOLDER-2 does not read', () => {
  test('plans no rename in the working areas, graph folders, code trees, tap folders, record folders or fixed names', async () => {
    const skipped = [
      '+/Received File.md',
      '-/Delivered File.md',
      'cards/_graph.md',
      'cards/Some Card.md',
      'cards/Deep/Other Card.md',
      'apps/My App/Main File.ts',
      'packages/Pkg/File Name.ts',
      'src/Some File.ts',
      'tools/Thing/My Module.ts',
      'libs/Shared Code.ts',
      'Formula/Tool.rb',
      'Casks/My App.rb',
      'LICENSE.md',
      'NOTICE',
      'Brewfile',
      'Gemfile',
      'Podfile',
      'Procfile',
      'docs/roadmap/items/Item Note.md',
      'docs/decisions/Some Decision.md',
      'admin/governance/decisions/Decision Two.md',
      'docs/housekeeping/House Note.md',
      'notes/+/Received Note.md',
      'notes/deep/-/Sent Note.md',
      'people/Ann/WhatsApp/_chat.txt',
      'people/Ann/WhatsApp/00000034-PHOTO-2026-02-08-23-45-49.jpg',
      'resources/Attachments/Pasted Image.png',
      'work/Media/Clip One.mp4',
      'work/received/Some File.pdf',
      'work/Inbound/Other File.pdf',
      '5GE-PRINCIPAL-012.md',
      'notes/5GE-PRINCIPAL-0NN.md',
      'notes/KI-TOOL-KI-CLI-215-Some Title.md',
      'config/private_Key File.txt',
      'templates/Template One.md.tmpl',
      'notes/fine.v1.2.md',
      '-/tmx-co-005/Deliverable One.md',
      '+/watch/AbCdEf_123.md',
      'notes/-/Sent_Note.md',
      'BOTS.md',
      'SOUL.md',
      'STORE.md',
      'VOICE.md'
    ]
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'package.json': JSON.stringify({ workspaces: ['./tools/*', 'libs', '*', 7] }),
      'docs/Real One.md': '# Real\n',
      'lib/Formula/Not Tap.rb': '',
      'resources/Family Procedure/fpr-part-16-rules-16.6, 16.29).md': '# x\n',
      '-/_digests/2026-08-19T224536Z FY Workbooks Review Pack.md': '# x\n',
      '-/_digests/Other Digest.md': '# x\n',
      ...Object.fromEntries(skipped.map((path) => [path, '# x\n'])),
      '+/Received File.md': '[real](../docs/Real%20One.md)\n'
    })
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('docs/Real One.md -> docs/real-one.md')
    expect(result.stdout).toContain('lib/Formula/Not Tap.rb -> lib/Formula/not-tap.rb')
    expect(result.stdout).toContain(
      'resources/Family Procedure/fpr-part-16-rules-16.6, 16.29).md -> resources/Family Procedure/fpr-part-16-rules-16-6-16-29.md'
    )
    expect(result.stdout).toContain(
      '-/_digests/2026-08-19T224536Z FY Workbooks Review Pack.md -> -/_digests/20260819T224536Z-fy-workbooks-review-pack.md'
    )
    expect(result.stdout).toContain('-/_digests/Other Digest.md -> -/_digests/other-digest.md')
    expect(result.stdout).toContain('RENAMES=5 ')
    for (const path of skipped) expect(result.stdout).not.toContain(`${path} ->`)
    // Received material keeps its links as it arrived.
    expect(result.stdout).not.toContain('+/Received File.md:')
  })

  test('plans no rename in a tree chezmoi marks as its own, declared or not', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n',
      '.chezmoiignore': 'README.md\n',
      'Top Level.md': '# x\n',
      'dot_config/App Name/Some File.toml': 'x = 1\n'
    })
    expect((await run(box, root)).stdout).toContain('nothing to rename')
    const marked = await repositoryOf({
      '.ki.toml': '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n',
      'private_dot_ssh/Config File': 'x\n',
      'Top Level.md': '# x\n'
    })
    expect((await run(marked.box, marked.root)).stdout).toContain('nothing to rename')
  })

  test('--skip leaves out a named file and every file in a named folder', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'Other_File.md': '# x\n',
      'held/Plan.md': '# x\n',
      'held/deep/Notes_Two.md': '# x\n',
      'docs/Kept_Name.md': '# x\n'
    })
    const result = await box.run(`ki repo --repo ${root} rename-files --apply --skip ./Other_File.md --skip held/`)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('docs/Kept_Name.md -> docs/kept-name.md')
    expect(result.stdout).toContain('left out by --skip (3)')
    expect(result.stdout).toContain('RENAMES=1 ')
    const tracked = (await box.project.git(['ls-files'])).split('\n')
    expect(tracked).toEqual(expect.arrayContaining(['Other_File.md', 'held/Plan.md', 'held/deep/Notes_Two.md']))
  })

  test('rewrites wiki-links in front matter values and keeps the cells of a table row', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'docs/Plan Note.md': '# Plan\n',
      'docs/index.md': [
        '---',
        'related: "[[Plan Note]]"',
        'up: "[[Plan Note|The plan]]"',
        '---',
        '',
        '| Note | Kind |',
        '| --- | --- |',
        '| [[Plan Note]] | plain |',
        '| [[Plan Note\\|Alias]] | aliased |',
        '',
        'After the table [[Plan Note]].',
        ''
      ].join('\n')
    })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    const index = await box.project.read('docs/index.md')
    expect(index).toContain('related: "[[plan-note|Plan Note]]"')
    expect(index).toContain('up: "[[plan-note|The plan]]"')
    expect(index).toContain('| [[plan-note\\|Plan Note]] | plain |')
    expect(index).toContain('| [[plan-note\\|Alias]] | aliased |')
    expect(index).toContain('After the table [[plan-note|Plan Note]].')
  })

  test('plans no rename in a chezmoi source tree', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration
        .replace('primary_shape = "ki-repo-project"', 'primary_shape = "ki-repo-dotfiles-chezmoi"')
        .replace('[skills.ki-repo-project]', '[skills.ki-repo-dotfiles-chezmoi]'),
      'Top Level.md': '# x\n',
      'dot_config/App Name/Some File.toml': 'x = 1\n'
    })
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('nothing to rename')
  })

  test('a root graph keeps every name but those in the working areas and docs/', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      '_graph.md': '---\ntype: graph\n---\n',
      'Top Card.md': '# x\n',
      'Notes/Some Card.md': '# x\n',
      'docs/Plan Note.md': '# x\n'
    })
    const result = await run(box, root)
    expect(result.stdout).toContain('docs/Plan Note.md -> docs/plan-note.md')
    expect(result.stdout).toContain('RENAMES=1 ')
  })
})

const KB_DECLARATION = `${declaration}
[skills.ki-repo-kb]
# The Enactment Process note, under its old name while names migrate.
process_note = "admin/operations/processes/Enactment Process.md"
`

const kbFixture = () =>
  repositoryOf({
    '.ki.toml': KB_DECLARATION,
    'admin/governance/Charter.md': '# Charter\n',
    'admin/governance/Known Lands.md': '# Known Lands\n',
    'admin/operations/processes/Enactment Process.md': '# Enactment Process\n',
    'AGENTS.md': [
      '# Agents',
      '',
      'Read `admin/operations/processes/Enactment Process.md` before a change, and `./admin/governance/Charter.md`.',
      'The `Known Lands.md` note and `x/admin/governance/Charter.md` are named, not pathed.',
      '',
      '```sh',
      'cat "admin/operations/processes/Enactment Process.md"',
      '```',
      ''
    ].join('\n'),
    'admin/governance/index.md': 'See `Charter.md` here and `Known%20Lands.md` there.\n'
  })

describe('[ki repo rename-files] in a knowledge base', () => {
  test('a dry run plans the process_note rewrite and the paths in code, and lists the other mentions', async () => {
    const { box, root } = await kbFixture()
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('admin/governance/Charter.md -> admin/governance/charter.md')
    expect(result.stdout).toContain(
      'admin/operations/processes/Enactment Process.md -> admin/operations/processes/enactment-process.md'
    )
    expect(result.stdout).toContain(
      '.ki.toml:17 [setting] admin/operations/processes/Enactment Process.md -> admin/operations/processes/enactment-process.md'
    )
    expect(result.stdout).not.toContain('.ki.toml:17 Enactment Process.md')
    expect(result.stdout).toContain(
      'AGENTS.md:3 [code] admin/operations/processes/Enactment Process.md -> admin/operations/processes/enactment-process.md'
    )
    expect(result.stdout).toContain('AGENTS.md:3 [code] ./admin/governance/Charter.md -> ./admin/governance/charter.md')
    expect(result.stdout).toContain('admin/governance/index.md:1 [code] Charter.md -> charter.md')
    expect(result.stdout).toContain('mentions in Markdown code (listed, never rewritten) (4)')
    expect(result.stdout).toContain('AGENTS.md:4 Known Lands.md (admin/governance/Known Lands.md)')
    expect(result.stdout).toContain('AGENTS.md:4 Charter.md (admin/governance/Charter.md)')
    expect(result.stdout).toContain(
      'AGENTS.md:7 Enactment Process.md (admin/operations/processes/Enactment Process.md)'
    )
    expect(result.stdout).toContain('admin/governance/index.md:1 Known%20Lands.md')
    expect(result.stdout).toContain('CODE=4 ')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
  })

  test('apply rewrites process_note and the paths in code spans in the rename commit, and reports the rest', async () => {
    const { box, root } = await kbFixture()
    const result = await run(box, root, true)
    expect(result.output).not.toContain('error')
    expect(result.exitCode).toBe(0)
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    const changed = (await box.project.git(['show', '--name-only', '--format=', 'HEAD'])).split('\n')
    expect(changed).toEqual(expect.arrayContaining(['.ki.toml', 'AGENTS.md', 'admin/governance/index.md']))
    expect(await box.project.read('.ki.toml')).toContain(
      '# The Enactment Process note, under its old name while names migrate.\nprocess_note = "admin/operations/processes/enactment-process.md"\n'
    )
    const agents = await box.project.read('AGENTS.md')
    expect(agents).toContain('Read `admin/operations/processes/enactment-process.md` before a change')
    expect(agents).toContain('`./admin/governance/charter.md`')
    expect(agents).toContain('The `Known Lands.md` note and `x/admin/governance/Charter.md` are named')
    expect(agents).toContain('cat "admin/operations/processes/Enactment Process.md"')
    expect(await box.project.read('admin/governance/index.md')).toBe(
      'See `charter.md` here and `Known%20Lands.md` there.\n'
    )
    expect(result.stdout).toContain('mentions in Markdown code (listed, never rewritten) (4)')
  })

  test('leaves a process_note naming a file that is not renamed', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': `${declaration}\n[skills.ki-repo-kb]\nprocess_note = 'admin/operations/processes/process.md'\n`,
      'admin/operations/processes/process.md': '# Process\n',
      'Other Note.md': '# x\n'
    })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(await box.project.read('.ki.toml')).toContain("process_note = 'admin/operations/processes/process.md'")
  })
})

const STORE_FILES = (base: string, repository: string): Record<string, string> => ({
  'README.md': '# Store\n',
  'STORE.md': [
    '# Store',
    '',
    'The plan is `example/names:docs/Plan.md`, and see example/names:docs/Plan.md. Not moved: example/names:README.md@abc1234',
    '[other](https://github.com/example/other/blob/main/docs/Plan.md)',
    ''
  ].join('\n'),
  'roster/actors/ferris/_index.md': '[plan](https://github.com/example/names/blob/main/docs/Plan.md#top)\n',
  'work/ki/t/01-a.change.md': [
    '---',
    'ki-inputs:',
    '  - example/names:docs/Plan.md@abc1234',
    '  - "example/names:docs/My Notes.md@abc1234"',
    '  - example/names@abc1234',
    '  - example/other:docs/Plan.md@abc1234',
    'ki-outputs: [example/names:docs/My Notes.md]',
    '---',
    '',
    `[notes](${relative(`${base}/store/work/ki/t`, `${repository}/docs/My Notes.md`).replaceAll(' ', '%20')})`,
    `[repo](${relative(`${base}/store/work/ki/t`, repository)})`,
    '[away](../../../../elsewhere/Thing.md) [[Plan|the plan]]',
    '[pinned](https://github.com/example/names/blob/0123456789abcdef0123456789abcdef01234567/docs/Plan.md)',
    '[latest](https://github.com/example/names/blob/main/docs/My%20Notes.md#x)',
    ''
  ].join('\n')
})

/** A store clone of its own, committed, with a bare remote it tracks. */
const storeFixture = async (box: Sandbox, repository: string, given?: Record<string, string>) => {
  const store = box.root
  const files = given ?? STORE_FILES(await realpath(store.path), repository)
  for (const [path, text] of Object.entries(files)) await store.write(`store/${path}`, text)
  await store.git(['init', '-q', '-b', 'main'], 'store')
  await store.git(['config', 'user.name', 'ki sandbox'], 'store')
  await store.git(['config', 'user.email', 'sandbox@ki.invalid'], 'store')
  await store.git(['add', '--all'], 'store')
  await store.git(['commit', '-q', '-m', 'store'], 'store')
  await store.git(['init', '-q', '--bare', '-b', 'main', 'remote.git'])
  await store.git(['remote', 'add', 'origin', '../remote.git'], 'store')
  await store.git(['push', '-q', '-u', 'origin', 'main'], 'store')
  box.setEnv({ MCP_CAIRN_STORE: `${store.path}/store` })
  return `${await realpath(store.path)}/store`
}

/** Another clone of the remote that pushes one more commit, so the store is behind. */
const pushAhead = async (box: Sandbox, name: string): Promise<void> => {
  const other = box.root
  await other.git(['clone', '-q', 'remote.git', 'other'])
  await other.git(['config', 'user.name', 'ki sandbox'], 'other')
  await other.git(['config', 'user.email', 'sandbox@ki.invalid'], 'other')
  await other.write(`other/${name}.txt`, name)
  await other.git(['add', '--all'], 'other')
  await other.git(['commit', '-q', '-m', name], 'other')
  await other.git(['push', '-q'], 'other')
}

describe('[ki repo rename-files] with a Cairn store', () => {
  test('a dry run lists the store references, the contract paths and the other files, and changes nothing', async () => {
    const { box, root } = await fixture()
    const store = await storeFixture(box, root)
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(`Cairn store: ${store}`)
    expect(result.stdout).toContain('would rewrite store references (')
    expect(result.stdout).toContain('work/ki/t/01-a.change.md:3 [input] docs/Plan.md -> docs/plan.md')
    expect(result.stdout).toContain('[input] docs/My Notes.md -> docs/my-notes.md')
    expect(result.stdout).toContain('[output] docs/My Notes.md -> docs/my-notes.md')
    expect(result.stdout).toContain('[relative] My%20Notes.md -> my-notes.md')
    expect(result.stdout).toContain('[blob] https://github.com/example/names/blob/main/docs/My%20Notes.md')
    expect(result.stdout).toContain('would rewrite STORE.md and roster paths (')
    expect(result.stdout).toContain('STORE.md:3 [qualified] docs/Plan.md -> docs/plan.md')
    expect(result.stdout).toContain('roster/actors/ferris/_index.md:1 [blob]')
    expect(result.stdout).not.toContain('example/other')
    expect(result.stdout).not.toContain('0123456789abcdef')
    expect(result.stdout).toContain('references in files other than Markdown (listed, never rewritten) (')
    expect(result.stdout).toContain('config/app.toml:1 Plan.md (docs/Plan.md)')
    expect(result.stdout).toContain('config/app.toml:2 My%20Notes.md (docs/My Notes.md)')
    expect(result.stdout).toContain('.github/workflows/ci.yaml:1 Plan.md')
    expect(result.stdout).not.toContain('MyPlan.md')
    expect(result.stdout).not.toContain('sources-x/Cfg.toml')
    expect(result.stdout).toContain('--apply also fetches the store')
    expect(result.stdout).toMatch(/STORE-LINKS=\d+ NON-MARKDOWN=\d+/)
    expect(await box.root.git(['status', '--porcelain'], 'store')).toBe('')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
  })

  test('apply rewrites the store as its own commit beside the repository commit, and pushes neither', async () => {
    const { box, root } = await fixture()
    const store = await storeFixture(box, root)
    // A change in an unrelated store file stays uncommitted and untouched.
    await box.root.write('store/README.md', '# Store, being edited\n')
    const result = await run(box, root, true)
    expect(result.output).not.toContain('error')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('store references rewritten (')
    expect(result.stdout).toContain('STORE.md and roster paths rewritten (')
    expect(result.stdout).toMatch(/repository commit [0-9a-f]+ in /)
    expect(result.stdout).toMatch(/store commit [0-9a-f]+ in /)
    expect(result.stdout).toContain('nothing is pushed: the lead pushes the repository and the store')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
    expect(await box.root.git(['rev-list', '--count', 'HEAD'], 'store')).toBe('2')
    expect(await box.root.git(['rev-list', '--count', '@{upstream}'], 'store')).toBe('1')
    expect(await box.root.git(['status', '--porcelain'], 'store')).toBe('M README.md')
    expect(await box.root.git(['show', '--name-only', '--format=%s', 'HEAD'], 'store')).toBe(
      [
        'docs(files): rewrite references to 5 renamed files in example/names',
        '',
        'STORE.md',
        'roster/actors/ferris/_index.md',
        'work/ki/t/01-a.change.md'
      ].join('\n')
    )
    const change = await box.root.read('store/work/ki/t/01-a.change.md')
    expect(change).toContain('  - example/names:docs/plan.md@abc1234')
    expect(change).toContain('  - "example/names:docs/my-notes.md@abc1234"')
    expect(change).toContain('  - example/names@abc1234')
    expect(change).toContain('  - example/other:docs/Plan.md@abc1234')
    expect(change).toContain('ki-outputs: [example/names:docs/my-notes.md]')
    expect(change).toContain('my-notes.md)')
    expect(change).toContain('[[Plan|the plan]]')
    expect(change).toContain('[away](../../../../elsewhere/Thing.md)')
    expect(change).toContain('0123456789abcdef0123456789abcdef01234567/docs/Plan.md')
    expect(change).toContain('https://github.com/example/names/blob/main/docs/my-notes.md#x')
    const contract = await box.root.read('store/STORE.md')
    expect(contract).toContain(
      '`example/names:docs/plan.md`, and see example/names:docs/plan.md. Not moved: example/names:README.md@abc1234'
    )
    expect(contract).toContain('https://github.com/example/other/blob/main/docs/Plan.md')
    expect(await box.root.read('store/roster/actors/ferris/_index.md')).toContain('blob/main/docs/plan.md#top')
    expect(await box.root.read('store/README.md')).toBe('# Store, being edited\n')
    // The other files only ever listed are as they were.
    expect(await box.project.read('config/app.toml')).toContain('plan = "docs/Plan.md"')
    expect(await box.project.read('.github/workflows/ci.yaml')).toBe('run: cat Plan.md\n')
    expect(store).toContain('/store')
  })

  test('refuses before changing anything where the store is dirty in a file it would rewrite', async () => {
    const { box, root } = await fixture()
    const files: Record<string, string> = { ...STORE_FILES(await realpath(box.root.path), root) }
    for (const name of ['a', 'b', 'c', 'd', 'e']) files[`work/ki/${name}.md`] = 'example/names:docs/Plan.md\n'
    await storeFixture(box, root, files)
    for (const path of Object.keys(files).filter((path) => path.endsWith('.md') && path !== 'README.md'))
      await writeFile(`${box.root.path}/store/${path}`, `${files[path]}\nedited\n`)
    const dry = await run(box, root)
    expect(dry.stdout).toContain('uncommitted changes in 8 files this run would rewrite; --apply would refuse')
    const result = await run(box, root, true)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('the Cairn store has uncommitted changes in files this run would rewrite')
    expect(result.output).toContain(', ...')
    expect(result.output).toContain('nothing was changed')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
    expect(await box.project.read('docs/Plan.md')).toBe('# Plan\n')
    expect(await box.root.git(['rev-list', '--count', 'HEAD'], 'store')).toBe('1')
  })

  test('names a few dirty store files without an ellipsis', async () => {
    const { box, root } = await fixture()
    await storeFixture(box, root)
    await writeFile(`${box.root.path}/store/STORE.md`, 'example/names:docs/Plan.md\nedited\n')
    const result = await run(box, root, true)
    expect(result.output).toContain('(STORE.md)')
    expect(result.output).not.toContain(', ...')
  })

  test('refuses a store behind its remote, after fetching it', async () => {
    const { box, root } = await fixture()
    await storeFixture(box, root)
    await pushAhead(box, 'one')
    const first = await run(box, root, true)
    expect(first.exitCode).not.toBe(0)
    expect(first.output).toContain('the Cairn store is 1 commit behind origin/main')
    await box.root.write('other/two.txt', 'two')
    await box.root.git(['add', '--all'], 'other')
    await box.root.git(['commit', '-q', '-m', 'two'], 'other')
    await box.root.git(['push', '-q'], 'other')
    const second = await run(box, root, true)
    expect(second.output).toContain('the Cairn store is 2 commits behind origin/main')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
    expect(await box.root.git(['rev-list', '--count', 'HEAD'], 'store')).toBe('1')
  })

  test('refuses a store whose remote cannot be fetched', async () => {
    const { box, root } = await fixture()
    await storeFixture(box, root)
    await box.root.git(['remote', 'set-url', 'origin', '../missing.git'], 'store')
    const result = await run(box, root, true)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain("the Cairn store's remote could not be fetched")
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
  })

  test('takes a store with no upstream as level', async () => {
    const { box, root } = await fixture()
    await storeFixture(box, root)
    await box.root.git(['branch', '--unset-upstream'], 'store')
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(await box.root.git(['rev-list', '--count', 'HEAD'], 'store')).toBe('2')
  })

  test('reports exactly what to do when the store commit fails after the repository commit', async () => {
    const { box, root } = await fixture()
    await storeFixture(box, root)
    const hook = `${box.root.path}/store/.git/hooks/pre-commit`
    await writeFile(hook, '#!/bin/sh\necho refused by hook >&2\nexit 1\n')
    await chmod(hook, 0o755)
    const result = await run(box, root, true)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toMatch(/the repository commit [0-9a-f]+ landed in /)
    expect(result.output).toContain("the Cairn store's commit failed")
    expect(result.output).toContain('the store is unchanged; undo the repository commit with git -C')
    expect(result.output).toMatch(/revert --no-edit [0-9a-f]+/)
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
    expect(await box.root.git(['rev-list', '--count', 'HEAD'], 'store')).toBe('1')
    expect(await box.root.git(['status', '--porcelain'], 'store')).toBe('')
    expect(await readFile(`${box.root.path}/store/STORE.md`, 'utf8')).toContain('example/names:docs/Plan.md')
  })

  test('commits nothing in a store that holds no reference', async () => {
    const { box, root } = await fixture()
    await storeFixture(box, root, { 'README.md': '# Store\n', 'gone.md': 'x\n' })
    await rm(`${box.root.path}/store/gone.md`)
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('no store references to rewrite: the store has no commit')
    expect(await box.root.git(['rev-list', '--count', 'HEAD'], 'store')).toBe('1')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
  })

  test('leaves a store alone where nothing is renamed', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.project.write('.ki.toml', declaration)
    await box.project.write('docs/ok.md', '# ok\n')
    await box.project.git(['init', '-q', '-b', 'main'])
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'x'])
    const root = await realpath(box.project.path)
    await storeFixture(box, root, { 'README.md': '# Store\n' })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('nothing to rename')
    expect(result.stdout).not.toContain('repository commit')
  })

  test('reads relative links but no named paths where the repository declares no identity', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.project.write('.ki.toml', '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n')
    await box.project.write('One File.md', '# one\n')
    await box.project.git(['init', '-q', '-b', 'main'])
    await box.project.git(['config', 'user.name', 'ki sandbox'])
    await box.project.git(['config', 'user.email', 'sandbox@ki.invalid'])
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'x'])
    const root = await realpath(box.project.path)
    await storeFixture(box, root, {
      'a.md': `[one](${relative(`${await realpath(box.root.path)}/store`, root)}/One%20File.md)\nexample/names:One File.md\nhttps://github.com/example/names/blob/main/One%20File.md\n`
    })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(await box.root.read('store/a.md')).toContain(
      '/one-file.md)\nexample/names:One File.md\nhttps://github.com/example/names/blob/main/One%20File.md'
    )
    expect(await box.root.git(['log', '-1', '--format=%s'], 'store')).toContain('in ' + root.split('/').pop())
  })

  test('renames the repository alone, and says so, where no store can be found', async () => {
    const { box, root } = await fixture()
    const dry = await run(box, root)
    expect(dry.stdout).toContain('no Cairn store: no Cairn store found')
    expect(dry.stdout).toContain('only the repository is renamed')
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('only the repository is renamed')
    expect(result.stdout).toMatch(/repository commit [0-9a-f]+ in /)
    expect(result.stdout).not.toContain('store commit')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
  })

  test('says why a configured store cannot be used', async () => {
    const { box, root } = await fixture()
    box.setEnv({ MCP_CAIRN_STORE: `${box.root.path}/absent` })
    expect((await run(box, root)).stdout).toContain('absent does not exist')
    await box.root.mkdir('plain')
    box.setEnv({ MCP_CAIRN_STORE: `${box.root.path}/plain` })
    expect((await run(box, root)).stdout).toContain('is not a Git working tree')
    box.setEnv({ MCP_CAIRN_STORE: root })
    expect((await run(box, root)).stdout).toContain('the Cairn store is the repository itself')
    // A folder inside another working tree is not a store root.
    await box.project.mkdir('docs/inner')
    box.setEnv({ MCP_CAIRN_STORE: `${root}/docs/inner` })
    expect((await run(box, root)).stdout).toContain('is not a Git working tree')
  })

  test('lists a name shared by four renamed files with an ellipsis', async () => {
    const { box, root } = await fixture()
    for (const folder of ['a', 'b', 'c']) await box.project.write(`${folder}/Plan.md`, '# Plan\n')
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'more'])
    const result = await run(box, root)
    expect(result.stdout).toContain('config/app.toml:1 Plan.md (a/Plan.md, b/Plan.md, c/Plan.md, ...)')
  })

  test('reports a failed search of the other files', async () => {
    const { box, root } = await fixture()
    const failing: Runner = (command, arguments_, environment, limits) =>
      arguments_.includes('grep')
        ? Promise.resolve({ exitCode: 2, output: 'grep exploded', stdout: '' })
        : runCommand(command, arguments_, environment, limits)
    box.setRunner(failing)
    const result = await run(box, root)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('git grep failed')
  })
})
