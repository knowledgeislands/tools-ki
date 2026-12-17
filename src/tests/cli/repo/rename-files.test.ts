import { execFile } from 'node:child_process'
import { mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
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
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('3')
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
    // One commit per zone, a top-level folder, in path order, each a Conventional Commit naming its zone and no trailer.
    expect(await box.project.git(['log', '-2', '--format=%s'])).toBe(
      'chore(files): rename 4 files in docs\nchore(files): rename 1 file in data'
    )
    const body = await box.project.git(['log', '-1', '--format=%b'])
    expect(body).toBe('Links rewritten: 13.\nStandard: repository 4.1.4, File names.')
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
    expect(await box.project.git(['log', '-1', '--format=%s'])).toBe('chore(files): rename 1 file in the root')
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

describe('[ki repo rename-files] reporting what an exemption holds back', () => {
  const files = {
    '.ki.toml': declaration,
    'docs/Real One.md': '# Real\n',
    'people/Ann/WhatsApp/WhatsApp Chat with Ann.txt': 'x\n',
    'people/Ann/WhatsApp/IMG-20200101-WA0001.jpg': '',
    'people/Ann/WhatsApp/Photos One/Pic Two.jpg': '',
    'people/Bea/WhatsApp/_chat.txt': 'x\n',
    'people/Bea/WhatsApp/Clip One.mp4': '',
    'people/Cy/WhatsApp/IMG-20200101-WA0001.jpg': '',
    'people/Cy/Other/IMG-20200101-WA0002.jpg': '',
    'people/Di/Photos/Plain File.jpg': '',
    '+/Intake File.md': '# i\n',
    'received/Some File.pdf': ''
  }

  test('lists each exempt file and folder with its reason, counts them as SKIPPED and leaves REFUSED alone', async () => {
    const { box, root } = await repositoryOf(files)
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('skipped: exempt from renaming though the rule flags the name (')
    expect(result.stdout).toContain('people/Ann/WhatsApp/WhatsApp Chat with Ann.txt (chat export)')
    expect(result.stdout).toContain('people/Ann/WhatsApp/Photos One/ (chat export)')
    expect(result.stdout).toContain('people/Ann/WhatsApp/Photos One/Pic Two.jpg (chat export)')
    expect(result.stdout).toContain('people/Bea/WhatsApp/Clip One.mp4 (chat export)')
    expect(result.stdout).toContain('people/Cy/WhatsApp/ (chat export)')
    expect(result.stdout).toContain('+/Intake File.md (working area +/)')
    expect(result.stdout).toContain('received/Some File.pdf (received material)')
    // A WhatsApp-style attachment elsewhere does not make its folder a chat export.
    expect(result.stdout).toContain('people/Cy/Other/ -> people/cy/other/')
    expect(result.stdout).toContain('people/Di/Photos/Plain File.jpg -> people/Di/Photos/plain-file.jpg')
    expect(result.stdout).toMatch(/REFUSED=0 SKIPPED=\d+ /)
    expect(result.stdout).not.toContain('SKIPPED=0')
    // The folders named WhatsApp are not renamed, as the rule would have it, and are not silent.
    expect(result.stdout).not.toMatch(/WhatsApp\/ ->/)
  })

  test('--format json carries the exempt entries and the zone commits', async () => {
    const { box, root } = await repositoryOf(files)
    const dry = JSON.parse((await box.run(`ki repo --repo ${root} rename-files --format json`)).stdout)
    expect(dry.schema).toBe('ki/rename-files/v1')
    expect(dry.mode).toBe('dry-run')
    expect(dry.exempt).toEqual(
      expect.arrayContaining([
        { path: 'people/Bea/WhatsApp/Clip One.mp4', reason: 'chat export' },
        { path: '+/Intake File.md', reason: 'working area +/' }
      ])
    )
    expect(dry.refusals).toEqual([])
    const applied = JSON.parse((await box.run(`ki repo --repo ${root} rename-files --format json --apply`)).stdout)
    expect(applied.mode).toBe('apply')
    expect(applied.commits.map((commit: { zone: string }) => commit.zone)).toEqual(['docs', 'people'])
    expect((await box.run(`ki repo --repo ${root} rename-files --format xml`)).output).toContain(
      '--format must be text or json'
    )
    expect(await box.project.git(['ls-files'])).toContain('people/bea/WhatsApp/Clip One.mp4')
    expect(await box.project.git(['ls-files'])).toContain('+/Intake File.md')
  })

  test('says each zone commit in the apply output and commits the links of an unrenamed zone last', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'Top Note.md': '# Top\n',
      'Big Zone/Inner Note.md': '[top](../Top%20Note.md)\n',
      'quiet/Index.md': '[n](../Big%20Zone/Inner%20Note.md) [t](../Top%20Note.md)\n',
      'quiet/other.md': '# other\n',
      'last/Note.md': '[[Top Note]]\n'
    })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toMatch(/zone \(root\): commit [0-9a-f]+ \(1 files, 0 folders, 0 links\)/)
    expect(result.stdout).toMatch(/zone Big Zone: commit [0-9a-f]+ \(1 files, 1 folders, 1 links\)/)
    expect(result.stdout).toMatch(/zone last: commit/)
    expect(await box.project.git(['log', '--format=%s', '-4'])).toBe(
      [
        'chore(files): rename 1 file in quiet',
        'chore(files): rename 1 file in last',
        'chore(files): rename 1 file and 1 folder in Big Zone',
        'chore(files): rename 1 file in the root'
      ].join('\n')
    )
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    expect(await box.project.read('quiet/index.md')).toBe('[n](../big-zone/inner-note.md) [t](../top-note.md)\n')
  })

  test('closes with a fix(links) commit for the links held in a zone nothing was renamed in', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'Big Zone/Inner Note.md': '# inner\n',
      'quiet/index.md': '[n](../Big%20Zone/Inner%20Note.md)\n'
    })
    expect((await run(box, root, true)).exitCode).toBe(0)
    expect(await box.project.git(['log', '--format=%s', '-2'])).toBe(
      'fix(links): rewrite 1 link to renamed files in other zones\nchore(files): rename 1 file and 1 folder in Big Zone'
    )
    expect(await box.project.git(['log', '-1', '--format=%b'])).toBe('Standard: repository 4.1.4, File names.')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
  })

  test('rewrites the quoted paths of docs/diagrams/diagrams.toml with a rename', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'docs/diagrams/diagrams.toml':
        '[[diagram]]\nslug = "flow"\nsource = "docs/diagrams/Flow Chart.drawio"\nimage = \'./docs/Image Dir/flow.png\'\nnote = "Flow Chart"\n# "docs/Image Dir/x.png"\n',
      'docs/diagrams/Flow Chart.drawio': '<x/>',
      'docs/Image Dir/flow.png': ''
    })
    const dry = await run(box, root)
    expect(dry.stdout).toContain(
      'docs/diagrams/diagrams.toml:3 [setting] docs/diagrams/Flow Chart.drawio -> docs/diagrams/flow-chart.drawio'
    )
    // Only the comment is listed, never rewritten, as in .ki.toml.
    expect(dry.stdout).toContain('NON-MARKDOWN=1')
    expect((await run(box, root, true)).exitCode).toBe(0)
    const manifest = await box.project.read('docs/diagrams/diagrams.toml')
    expect(manifest).toContain('source = "docs/diagrams/flow-chart.drawio"')
    expect(manifest).toContain("image = './docs/image-dir/flow.png'")
    expect(manifest).toContain('note = "Flow Chart"')
    expect(manifest).toContain('# "docs/Image Dir/x.png"')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
  })
})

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
      'work/Attachments/Clip One.mp4',
      'work/Media/Chat Export/_chat.txt',
      'work/Media/Chat Export/Clip Two.mp4',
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
    // The intake folder +/ is read for links, though its names never change; +/watch/ keeps them as they arrived.
    expect(result.stdout).toContain('+/Received File.md:1 [relative] ../docs/Real%20One.md -> ../docs/real-one.md')
    expect(result.stdout).not.toContain('+/watch/AbCdEf_123.md:')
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

describe('[ki repo rename-files] with parked tn material', () => {
  const files = {
    '.ki.toml': declaration,
    'knowledge/maturation/curated/tn/tn-principal/Some Name/Inner Note.md':
      '# Inner\n[back](../../../../../../docs/Plan%20Note.md)\n',
    'tnx/Some Name.md': '# x\n',
    'tn/Parked Note.md': '# p\n',
    'tn/Sub Folder/Deep Note.md': '# d\n',
    'docs/Plan Note.md': '# Plan\n',
    'docs/index.md':
      '[in](../knowledge/maturation/curated/tn/tn-principal/Some%20Name/Inner%20Note.md) [root](../tn/Parked%20Note.md) [plan](Plan%20Note.md) [[Plan Note]]\n'
  }

  test('leaves a tn folder and all below it as it stands, and renames tnx and TN', async () => {
    const { box, root } = await repositoryOf(files)
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('tnx/Some Name.md -> tnx/some-name.md')
    expect(result.stdout).toContain('tn/Parked Note.md (tn parking)')
    expect(result.stdout).toContain('tn/Sub Folder/ (tn parking)')
    expect(result.stdout).toContain('knowledge/maturation/curated/tn/tn-principal/Some Name/ (tn parking)')
    expect(result.stdout).toContain('knowledge/maturation/curated/tn/tn-principal/Some Name/Inner Note.md (tn parking)')
    expect(result.stdout).not.toMatch(/-> tn\//)
    expect(result.stdout).not.toMatch(/-> knowledge\//)
  })

  test('still renames a folder and files named TN', async () => {
    const { box, root } = await repositoryOf({ '.ki.toml': declaration, 'TN/Foo.md': '# x\n' })
    const result = await run(box, root)
    expect(result.stdout).toContain('TN/Foo.md -> TN/foo.md')
    expect(result.stdout).not.toContain('tn parking')
  })

  test('applies without touching tn, keeping links into it and inside it as they were', async () => {
    const { box, root } = await repositoryOf(files)
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(await box.project.read('tn/Parked Note.md')).toBe('# p\n')
    expect(await box.project.read('knowledge/maturation/curated/tn/tn-principal/Some Name/Inner Note.md')).toBe(
      files['knowledge/maturation/curated/tn/tn-principal/Some Name/Inner Note.md']
    )
    expect(await box.project.read('tn/Sub Folder/Deep Note.md')).toBe('# d\n')
    const index = await box.project.read('docs/index.md')
    expect(index).toContain('(../knowledge/maturation/curated/tn/tn-principal/Some%20Name/Inner%20Note.md)')
    expect(index).toContain('(../tn/Parked%20Note.md)')
    expect(index).toContain('(plan-note.md)')
    expect(await box.project.read('tnx/some-name.md')).toBe('# x\n')
  })

  test('skips a repository of the tn territory whole, with a message', async () => {
    const { box, root } = await repositoryOf({
      ...files,
      '.ki.toml': declaration.replace('title = "Names"', 'title = "Names"\nterritory_prefix = "tn"')
    })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('nothing to rename')
    expect(result.stdout).toContain('./ (tn parking: the repository is in the tn territory)')
    expect(await box.project.read('docs/Plan Note.md')).toBe('# Plan\n')
  })
})

describe('[ki repo rename-files] in the working areas', () => {
  test('skips +/ and -/ at every depth, their harbours included, and renames only the digests in -/_digests/', async () => {
    const skipped = [
      '+/_harbour/Some Thing/Inbound Note.md',
      '+/_harbour/Deep/Er/Report Final.pdf',
      '+/a/+/b/Nested Note.md',
      '+/_digests/Not A Digest.md',
      '-/_harbour/Out Going.md',
      '-/tmx-co-005/sub/Deliverable Two.md',
      'a/-/b/-/c/Deep Sent.md',
      'x/y/+/z/Far Received.md',
      'x/+/w/-/_digests/Inside Received.md'
    ]
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'docs/Real One.md': '# Real\n',
      ...Object.fromEntries(skipped.map((path) => [path, '[real](../../docs/Real%20One.md)\n'])),
      '-/_digests/Plain Digest.md': '# x\n',
      'notes/-/_digests/2026-01-02T030405Z Nested Digest.md': '# x\n',
      'other/-/_Digests/Upper Case.md': '# x\n'
    })
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    for (const path of skipped) expect(result.stdout).not.toContain(`${path} ->`)
    // Links under +/ are rewritten; those under -/ stay as delivered.
    expect(result.stdout).toContain(
      '+/_digests/Not A Digest.md:1 [relative] ../../docs/Real%20One.md -> ../../docs/real-one.md'
    )
    for (const path of skipped.filter((candidate) => candidate.startsWith('-/') || candidate.includes('/-/b/')))
      expect(result.stdout).not.toContain(`${path}:`)
    expect(result.stdout).toContain('docs/Real One.md -> docs/real-one.md')
    expect(result.stdout).toContain('-/_digests/Plain Digest.md -> -/_digests/plain-digest.md')
    expect(result.stdout).toContain(
      'notes/-/_digests/2026-01-02T030405Z Nested Digest.md -> notes/-/_digests/20260102T030405Z-nested-digest.md'
    )
    expect(result.stdout).toContain('other/-/_Digests/Upper Case.md -> other/-/_Digests/upper-case.md')
    expect(result.stdout).toContain('RENAMES=4 LINKS=1 ')
  })
})

const rumdl = fileURLToPath(new URL('../../../../node_modules/.bin/rumdl', import.meta.url))

/** Each table row's cell count, as MD056 counts it: pipes not escaped, less the outer ones. */
const cellCounts = (text: string): number[] =>
  text
    .split('\n')
    .filter((line) => line.includes('|'))
    .map(
      (line) =>
        line
          .trim()
          .replace(/^\|/, '')
          .replace(/(?<!\\)\|$/, '')
          .split(/(?<!\\)\|/).length
    )

describe('[ki repo rename-files] in a table', () => {
  test('keeps alias pipes escaped so every row keeps its cells, as MD056 reads them', async () => {
    const table = [
      '# Table',
      '',
      '| Note | Kind | More |',
      '| --- | --- | --- |',
      '| [[Plan Note]] | plain | [[Other Note]] |',
      '| [[Plan Note\\|Alias]] | escaped alias | [[Plan Note#Part\\|Part]] |',
      '| [[Plan Note#Part]] and [[Other Note]] | fragment | x |',
      '',
      'Note | Kind',
      '--- | ---',
      '[[Plan Note]] | no outer pipes',
      ''
    ].join('\n')
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'docs/Plan Note.md': '# Plan\n',
      'docs/Other Note.md': '# Other\n',
      'docs/table.md': table
    })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    const rewritten = await box.project.read('docs/table.md')
    expect(rewritten).toContain('| [[plan-note\\|Plan Note]] | plain | [[other-note\\|Other Note]] |')
    expect(rewritten).toContain('| [[plan-note\\|Alias]] | escaped alias | [[plan-note#Part\\|Part]] |')
    expect(rewritten).toContain('| [[plan-note#Part\\|Plan Note]] and [[other-note\\|Other Note]] | fragment | x |')
    expect(rewritten).toContain('[[plan-note\\|Plan Note]] | no outer pipes')
    expect(cellCounts(rewritten)).toEqual(cellCounts(table))
    expect(cellCounts(rewritten)).toEqual([3, 3, 3, 3, 3, 2, 2, 2])
    // The repository's own lint rule reads the rewritten table as the original.
    const lint = await promisify(execFile)(rumdl, [
      'check',
      '--no-config',
      '--enable',
      'MD056',
      `${root}/docs/table.md`
    ])
      .then(() => 'clean')
      .catch((error: { stdout?: string }) => error.stdout ?? 'failed')
    expect(lint).toBe('clean')
  })
})

describe('[ki repo rename-files] with ambiguous wiki-links', () => {
  const files = {
    '.ki.toml': declaration,
    'a/My_Plan.md': '# a\n',
    'b/My Plan.md': '# b\n',
    'c/a/my-plan.md': '# c\n',
    'k/my-guide.md': '# k\n',
    'm/My_Guide.md': '# m\n',
    'x/Notes.md': '# x\n',
    'y/notes.md': '# y\n',
    'p/ref.md': '# p\n',
    'q/ref.md': '# q\n',
    'index.md': [
      '[[My_Plan]] [[My Plan]] [[my-guide]] [[Notes]] [[Notes.md]] [[ref]]',
      '',
      '| A | B |',
      '| --- | --- |',
      '| [[My_Plan]] | t |',
      ''
    ].join('\n'),
    'c/index.md': '[[My_Plan]]\n'
  }

  test('writes a link with its folder path where its name would match more than one file, and lists each', async () => {
    const { box, root } = await repositoryOf(files)
    const dry = await run(box, root)
    expect(dry.exitCode).toBe(0)
    expect(dry.stdout).toContain('ambiguous wiki-links (7)')
    expect(dry.stdout).toContain(
      'index.md:1 [[My_Plan]] -> [[a/my-plan|My_Plan]], written with its folder (a/my-plan.md, b/my-plan.md, c/a/my-plan.md)'
    )
    expect(dry.stdout).toContain('index.md:1 [[My Plan]] -> [[b/my-plan|My Plan]], written with its folder')
    expect(dry.stdout).toContain(
      'index.md:1 [[my-guide]] -> [[k/my-guide|my-guide]], written with its folder (k/my-guide.md, m/my-guide.md)'
    )
    expect(dry.stdout).toContain(
      'index.md:1 [[Notes]] names more than one file (x/notes.md, y/notes.md); left for a person to choose'
    )
    expect(dry.stdout).toContain('index.md:5 [[My_Plan]] -> [[a/my-plan\\|My_Plan]], written with its folder')
    expect(dry.stdout).toContain(
      'c/index.md:1 [[My_Plan]] names more than one file (a/my-plan.md, b/my-plan.md, c/a/my-plan.md); left for a person to choose'
    )
    expect(dry.stdout).not.toContain('[[ref]]')
    expect(dry.stdout).toContain(
      'index.md:1 [[Notes.md]] names more than one file (x/notes.md, y/notes.md); left for a person to choose'
    )
    expect(dry.stdout).toContain('AMBIGUOUS=7 ')
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('ambiguous wiki-links (7)')
    expect(await box.project.read('index.md')).toBe(
      [
        '[[a/my-plan|My_Plan]] [[b/my-plan|My Plan]] [[k/my-guide|my-guide]] [[Notes]] [[Notes.md]] [[ref]]',
        '',
        '| A | B |',
        '| --- | --- |',
        '| [[a/my-plan\\|My_Plan]] | t |',
        ''
      ].join('\n')
    )
    expect(await box.project.read('c/index.md')).toBe('[[my-plan|My_Plan]]\n')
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
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('3')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    const changed = (await box.project.git(['log', '-2', '--name-only', '--format='])).split('\n')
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

  test('rewrites a single-quoted process_note, and leaves one spelt with escapes for the listing', async () => {
    const quoted = await repositoryOf({
      '.ki.toml': `${declaration}\n[skills.ki-repo-kb]\nprocess_note = 'admin/Enactment Process.md'\n`,
      'admin/Enactment Process.md': '# Process\n'
    })
    expect((await run(quoted.box, quoted.root, true)).exitCode).toBe(0)
    expect(await quoted.box.project.read('.ki.toml')).toContain("process_note = 'admin/enactment-process.md'")
    const escaped = `${declaration}\n[skills.ki-repo-kb]\nprocess_note = "admin/Enactment\\u0020Process.md"\n`
    const { box, root } = await repositoryOf({ '.ki.toml': escaped, 'admin/Enactment Process.md': '# Process\n' })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('admin/Enactment Process.md -> admin/enactment-process.md')
    expect(result.stdout).not.toContain('[setting]')
    expect(await box.project.read('.ki.toml')).toBe(escaped)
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

describe('[ki repo rename-files] through symbolic links', () => {
  test('lists what a tracked link reaches outside the root and writes nothing there', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.root.write('shared/outside.md', '[plan](Plan%20Note.md)\n')
    const shared = await realpath(`${box.root.path}/shared`)
    const project = box.project
    await project.write('admin/operations/processes/Enactment Process.md', '# Enactment\n')
    await project.write('docs/Plan Note.md', '# Plan\n')
    await project.write('docs/index.md', '[plan](Plan%20Note.md)\n')
    await mkdir(`${project.path}/docs`, { recursive: true })
    await project.write('.ki.toml', KB_DECLARATION)
    await symlink(`${shared}/outside.md`, `${project.path}/docs/linked-outside.md`)
    await symlink('index.md', `${project.path}/docs/linked-inside.md`)
    await symlink('nowhere.md', `${project.path}/docs/dangling.md`)
    await project.git(['init', '-q', '-b', 'main'])
    await project.git(['config', 'user.name', 'ki sandbox'])
    await project.git(['config', 'user.email', 'sandbox@ki.invalid'])
    await project.git(['add', '--all'])
    await project.git(['commit', '-q', '-m', 'fixture'])
    const root = await realpath(project.path)
    const result = await run(box, root, true)
    expect(result.output).not.toContain('error')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(
      '.ki.toml:17 [setting] admin/operations/processes/Enactment Process.md -> admin/operations/processes/enactment-process.md'
    )
    expect(result.stdout).toContain(`${shared}/outside.md:1 [relative] Plan%20Note.md -> plan-note.md`)
    expect(result.stdout).toContain('docs/index.md:1 [relative] Plan%20Note.md -> plan-note.md')
    expect(result.stdout).toContain('LINKS=2 AMBIGUOUS=0 OUTSIDE=1 ')
    expect(await readFile(`${shared}/outside.md`, 'utf8')).toBe('[plan](Plan%20Note.md)\n')
    expect(await project.read('docs/index.md')).toBe('[plan](plan-note.md)\n')
    expect(await project.git(['status', '--porcelain'])).toBe('')
    const changed = (await project.git(['show', '--name-only', '--format=', 'HEAD'])).split('\n')
    expect(changed).not.toContain('docs/linked-outside.md')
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

/** Every tracked file of the store with its text, to show the run left it byte for byte. */
const storeSnapshot = async (box: Sandbox): Promise<string> => {
  const files = (await box.root.git(['ls-files'], 'store')).split('\n').filter(Boolean)
  const texts = await Promise.all(files.map(async (file) => `${file}\n${await box.root.read(`store/${file}`)}`))
  return texts.join('\n---\n')
}

describe('[ki repo rename-files] with a Cairn store', () => {
  test('a dry run lists the store references as outside references, by file and old path, and changes nothing', async () => {
    const { box, root } = await fixture()
    const store = await storeFixture(box, root)
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(`Cairn store: ${store} (read only: its references are listed, never edited)`)
    expect(result.stdout).toContain('outside references (outside the repository; listed, never edited) (')
    expect(result.stdout).toContain(`${store}/work/ki/t/01-a.change.md:3 [input] docs/Plan.md -> docs/plan.md`)
    expect(result.stdout).toContain(`${store}/work/ki/t/01-a.change.md:4 [input] docs/My Notes.md -> docs/my-notes.md`)
    expect(result.stdout).toContain(`${store}/work/ki/t/01-a.change.md:7 [output] docs/My Notes.md -> docs/my-notes.md`)
    expect(result.stdout).toMatch(
      /01-a\.change\.md:10 \[relative\] \S*\/docs\/My%20Notes\.md -> \S*\/docs\/my-notes\.md/
    )
    expect(result.stdout).toContain(
      `${store}/work/ki/t/01-a.change.md:14 [blob] https://github.com/example/names/blob/main/docs/My%20Notes.md -> https://github.com/example/names/blob/main/docs/my-notes.md`
    )
    expect(result.stdout).toContain(`${store}/STORE.md:3 [qualified] docs/Plan.md -> docs/plan.md`)
    expect(result.stdout).toContain(
      `${store}/roster/actors/ferris/_index.md:1 [blob] https://github.com/example/names/blob/main/docs/Plan.md -> https://github.com/example/names/blob/main/docs/plan.md`
    )
    expect(result.stdout).not.toContain('example/other')
    expect(result.stdout).not.toContain('0123456789abcdef')
    expect(result.stdout).toContain('references in files other than Markdown (listed, never rewritten) (')
    expect(result.stdout).toContain('config/app.toml:1 Plan.md (docs/Plan.md)')
    expect(result.stdout).toContain('config/app.toml:2 My%20Notes.md (docs/My Notes.md)')
    expect(result.stdout).toContain('.github/workflows/ci.yaml:1 Plan.md')
    expect(result.stdout).not.toContain('MyPlan.md')
    expect(result.stdout).not.toContain('sources-x/Cfg.toml')
    expect(result.stdout).toMatch(/OUTSIDE=8 NON-MARKDOWN=\d+/)
    expect(await box.root.git(['status', '--porcelain'], 'store')).toBe('')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
  })

  test('apply commits in the repository alone and leaves the store byte for byte, dirty and behind as it was', async () => {
    const { box, root } = await fixture()
    await storeFixture(box, root)
    // The store is behind its remote and holds uncommitted changes in a file naming a renamed file; neither matters,
    // as nothing there is written.
    await pushAhead(box, 'one')
    await box.root.write('store/STORE.md', 'example/names:docs/Plan.md\nedited\n')
    const before = await storeSnapshot(box)
    const result = await run(box, root, true)
    expect(result.output).not.toContain('error')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('outside references (outside the repository; listed, never edited) (')
    expect(result.stdout).toMatch(/zone \S+: commit [0-9a-f]+ \(/)
    expect(result.stdout).toContain('nothing is pushed')
    expect(result.stdout).not.toContain('store commit')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('3')
    expect(await box.root.git(['rev-list', '--count', 'HEAD'], 'store')).toBe('1')
    expect(await box.root.git(['status', '--porcelain'], 'store')).toBe('M STORE.md')
    expect(await storeSnapshot(box)).toBe(before)
    // The commit holds only paths inside the repository.
    const changed = (await box.project.git(['show', '--name-only', '--format=', 'HEAD'])).split('\n')
    expect(changed.every((path) => !path.startsWith('..') && !path.startsWith('/'))).toBe(true)
    // The other files only ever listed are as they were.
    expect(await box.project.read('config/app.toml')).toContain('plan = "docs/Plan.md"')
    expect(await box.project.read('.github/workflows/ci.yaml')).toBe('run: cat Plan.md\n')
  })

  test('lists nothing from a store that holds no reference, and reads past a file missing from it', async () => {
    const { box, root } = await fixture()
    await storeFixture(box, root, { 'README.md': '# Store\n', 'gone.md': 'x\n' })
    await rm(`${box.root.path}/store/gone.md`)
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('OUTSIDE=0 ')
    expect(await box.root.git(['rev-list', '--count', 'HEAD'], 'store')).toBe('1')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('3')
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

  test('lists relative links but no named paths where the repository declares no identity', async () => {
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
    const text = `[one](${relative(`${await realpath(box.root.path)}/store`, root)}/One%20File.md)\nexample/names:One File.md\nhttps://github.com/example/names/blob/main/One%20File.md\n`
    const store = await storeFixture(box, root, { 'a.md': text })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toMatch(
      new RegExp(`${store}/a\\.md:1 \\[relative\\] \\S+/One%20File\\.md -> \\S+/one-file\\.md`)
    )
    expect(result.stdout).toContain('OUTSIDE=1 ')
    expect(await box.root.read('store/a.md')).toBe(text)
  })

  test('renames the repository alone, and says so, where no store can be found', async () => {
    const { box, root } = await fixture()
    const dry = await run(box, root)
    expect(dry.stdout).toContain('no Cairn store: no Cairn store found')
    expect(dry.stdout).toContain('its references are not listed')
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toMatch(/zone \S+: commit [0-9a-f]+ \(/)
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('3')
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

const foldersFixture = async (): Promise<{ box: Sandbox; root: string }> =>
  repositoryOf({
    '.ki.toml': `${declaration}\n# a "pillars/Photography" comment\n[skills.ki-repo-kb]\nprocess_note = "./pillars/Engineering Practice/Sub Area/Deep Note.md"\n\n[kb]\nroot = "pillars/Engineering Practice"\nphotos = './pillars/Photography/'\nnote = "Engineering Practice"\nexact = "pillars/Photography/Raw/Export Guide.md"\n`,
    'README.md': '# Readme\n',
    'pillars/Photography/Lens Notes.md': '# Lens\n',
    'pillars/Photography/Raw/Export Guide.md': '# Export\n',
    'pillars/Engineering Practice/Code Review.md': [
      '[lens](../Photography/Lens%20Notes.md#top) and [guide](../Photography/Raw/Export%20Guide.md)',
      '[deep](Sub%20Area/Deep%20Note.md) [[Lens Notes]] [[Photography/Lens Notes|the lens]]',
      '[[Photography/Lens Notes#Head]] ![[Photography/Raw/Export Guide]]',
      'See `pillars/Engineering Practice/Sub Area/Deep Note.md` and `../Photography/Lens Notes.md` and `pillars/Photography`.',
      'Also `./Sub Area`, `see Sub Area here`, `x/pillars/Photography` and `./Sub Area/Deep Note.md`.',
      '[[../Photography/Lens Notes]] [[./Sub Area/Deep Note]] [[../../README]] [r](../../README.md) [b](https://github.com/example/names/blob/main/README.md)',
      ''
    ].join('\n'),
    'pillars/Engineering Practice/Sub Area/Deep Note.md':
      '[up](../Code%20Review.md) [out](../../Photography/Lens%20Notes.md)\n',
    'index.md': [
      '[blob](https://github.com/example/names/blob/main/pillars/Photography/Lens%20Notes.md)',
      '[x](pillars/Engineering%20Practice/Code%20Review.md) [d](<pillars/Engineering Practice/Sub Area/Deep Note.md>)',
      '[[Engineering Practice/Code Review]] [[Code Review]] [[Deep Note|deep]] ![[Photography/Lens Notes]]',
      ''
    ].join('\n'),
    '+/inbox/Received.md': '[[Code Review]] [x](../../pillars/Photography/Lens%20Notes.md)\n',
    'config/app.toml': 'path = "pillars/Photography/Lens Notes.md"\n'
  })

describe('[ki repo rename-files] renaming folders', () => {
  test('a dry run lists folders deepest first, nested paths against their renamed parents', async () => {
    const { box, root } = await foldersFixture()
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    const listing = result.stdout.slice(result.stdout.indexOf('would rename folders'))
    const order = [
      'pillars/Engineering Practice/Sub Area/ -> pillars/engineering-practice/sub-area/',
      'pillars/Photography/Raw/ -> pillars/photography/raw/ (case only, through a temporary name)',
      'pillars/Engineering Practice/ -> pillars/engineering-practice/',
      'pillars/Photography/ -> pillars/photography/ (case only, through a temporary name)'
    ].map((line) => listing.indexOf(line))
    expect(order.every((at) => at > -1)).toBe(true)
    expect(order).toEqual([...order].sort((left, right) => left - right))
    expect(result.stdout).toContain('would rename folders (4)')
    expect(result.stdout).toContain('FOLDERS=4')
    expect(result.stdout).toContain(
      'pillars/Engineering Practice/Code Review.md -> pillars/Engineering Practice/code-review.md'
    )
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
  })

  test('apply renames the folders and rewrites every link through them in one commit', async () => {
    const { box, root } = await foldersFixture()
    const result = await run(box, root, true)
    expect(result.output).not.toContain('error')
    expect(result.exitCode).toBe(0)
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('3')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    // Links rewritten in the root, where nothing was renamed, follow in a last commit.
    expect(await box.project.git(['log', '-2', '--format=%s'])).toBe(
      'fix(links): rewrite 13 links to renamed files in other zones\nchore(files): rename 4 files and 4 folders in pillars'
    )
    expect((await box.project.git(['ls-files'])).split('\n')).toEqual(
      expect.arrayContaining([
        'pillars/photography/lens-notes.md',
        'pillars/photography/raw/export-guide.md',
        'pillars/engineering-practice/code-review.md',
        'pillars/engineering-practice/sub-area/deep-note.md'
      ])
    )
    const review = await box.project.read('pillars/engineering-practice/code-review.md')
    expect(review).toContain('[lens](../photography/lens-notes.md#top) and [guide](../photography/raw/export-guide.md)')
    expect(review).toContain(
      '[deep](sub-area/deep-note.md) [[Lens Notes|Lens Notes]]'.replace(
        '[[Lens Notes|Lens Notes]]',
        '[[lens-notes|Lens Notes]]'
      )
    )
    expect(review).toContain('[[photography/lens-notes|the lens]]')
    expect(review).toContain('[[photography/lens-notes#Head|Lens Notes]]')
    expect(review).toContain('![[photography/raw/export-guide|Export Guide]]')
    expect(review).toContain('`pillars/engineering-practice/sub-area/deep-note.md`')
    expect(review).toContain('`../photography/lens-notes.md`')
    expect(review).toContain(
      '`pillars/Photography`'.replace('Photography', 'photography').replace('photography`', 'photography`')
    )
    expect(await box.project.read('pillars/engineering-practice/sub-area/deep-note.md')).toBe(
      '[up](../code-review.md) [out](../../photography/lens-notes.md)\n'
    )
    const index = await box.project.read('index.md')
    expect(index).toContain('[blob](https://github.com/example/names/blob/main/pillars/photography/lens-notes.md)')
    expect(index).toContain('[x](pillars/engineering-practice/code-review.md)')
    expect(index).toContain('[d](<pillars/engineering-practice/sub-area/deep-note.md>)')
    expect(index).toContain('[[engineering-practice/code-review|Code Review]]')
    expect(index).toContain('[[code-review|Code Review]]')
    expect(index).toContain('![[photography/lens-notes|Lens Notes]]')
    // Under +/ the links are rewritten though the note's own name is not.
    expect(await box.project.read('+/inbox/Received.md')).toBe(
      '[[code-review|Code Review]] [x](../../pillars/photography/lens-notes.md)\n'
    )
    const declared = await box.project.read('.ki.toml')
    expect(declared).toContain('root = "pillars/engineering-practice"')
    expect(declared).toContain("photos = './pillars/photography/'")
    expect(declared).toContain('note = "Engineering Practice"')
    expect(declared).toContain('exact = "pillars/photography/raw/export-guide.md"')
    expect(declared).toContain('process_note = "./pillars/engineering-practice/sub-area/deep-note.md"')
    expect(declared).toContain('# a "pillars/Photography" comment')
    expect(result.stdout).toContain('config/app.toml:1')
  })

  test('lists the references of the Cairn store through a renamed folder, never editing them', async () => {
    const { box, root } = await foldersFixture()
    const toRepository = relative(`${await realpath(box.root.path)}/store`, root)
    const store = await storeFixture(box, root, {
      'x.md': [
        `[a](${toRepository}/pillars/Photography/Lens%20Notes.md)`,
        `[c](<${toRepository}/pillars/Photography/Raw/Export Guide.md>)`,
        '[b](https://github.com/example/names/blob/main/pillars/Photography/Lens%20Notes.md)',
        ''
      ].join('\n')
    })
    const result = await run(box, root)
    expect(result.stdout).toContain(
      `${store}/x.md:1 [relative] ${toRepository}/pillars/Photography/Lens%20Notes.md -> ${toRepository}/pillars/photography/lens-notes.md`
    )
    expect(result.stdout).toContain(
      `${store}/x.md:2 [relative] ${toRepository}/pillars/Photography/Raw/Export Guide.md -> ${toRepository}/pillars/photography/raw/export-guide.md`
    )
    expect(result.stdout).toContain(
      `${store}/x.md:3 [blob] https://github.com/example/names/blob/main/pillars/Photography/Lens%20Notes.md -> https://github.com/example/names/blob/main/pillars/photography/lens-notes.md`
    )
    expect(await box.root.git(['status', '--porcelain'], 'store')).toBe('')
  })

  test('a second run changes nothing', async () => {
    const { box, root } = await foldersFixture()
    expect((await run(box, root, true)).exitCode).toBe(0)
    const again = await run(box, root, true)
    expect(again.exitCode).toBe(0)
    expect(again.stdout).toContain('nothing to rename')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('3')
  })

  test('reports a collision and merges nothing, while the rest of the plan stands', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'A B/x.md': '# x\n',
      'A-B/y.md': '# y\n',
      'Fine Dir/z.md': '# z\n',
      'one/Two Words/q.md': '# q\n',
      'one/two-words/r.md': '# r\n'
    })
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('A-B/ and A B/ would both become a-b/')
    expect(result.stdout).toContain('one/Two Words/ cannot become one/two-words/: the target exists')
    expect(result.stdout).toContain('Fine Dir/ -> fine-dir/')
    expect(result.stdout).toContain('REFUSED=2')
    const refused = await run(box, root, true)
    expect(refused.exitCode).not.toBe(0)
    expect(refused.output).toContain('refusing to rename')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
  })

  test('reports two folders that would take one name', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'A B/x.md': '# x\n',
      'A_B/y.md': '# y\n'
    })
    const result = await run(box, root)
    expect(result.stdout).toContain('A B/ -> a-b/')
    expect(result.stdout).toContain('A_B/ and A B/ would both become a-b/')
  })

  test('leaves hidden, vendored, working-area, received, code, tap and bundle folders and --skip folders alone', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'package.json': JSON.stringify({ workspaces: ['tools/*'] }),
      '.Hidden Dir/a.md': '# a\n',
      'node_modules/Some Pkg/a.js': '',
      '+/Intake Dir/a.md': '# a\n',
      '-/Out Dir/a.md': '# a\n',
      'x/-/Out Dir/a.md': '# a\n',
      'work/Received/Sub Dir/a.md': '# a\n',
      'work/Attachments/Clip Dir/a.mp4': '',
      'src/My Code/a.ts': '',
      'tools/My Tool/a.ts': '',
      'Formula/Sub Dir/a.rb': '',
      'docs/roadmap/items/Sub Dir/a.md': '# a\n',
      'App Stuff/Thing.xcassets/Contents.json': '{}',
      '_Underscore Dir/a.md': '# a\n',
      'already-kebab/a.md': '# a\n',
      'KeepMe/a.md': '# a\n',
      'Take Me/a.md': '# a\n'
    })
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    const listing = result.stdout.slice(result.stdout.indexOf('would rename folders'))
    for (const left of [
      '.Hidden Dir',
      'Some Pkg',
      'Intake Dir',
      'Out Dir',
      'Received/',
      'Clip Dir',
      'Sub Dir',
      'My Code',
      'My Tool',
      'Thing.xcassets',
      '_Underscore Dir'
    ])
      expect(listing).not.toContain(`${left}/ ->`)
    expect(result.stdout).toContain('App Stuff/ -> app-stuff/')
    expect(result.stdout).toContain('KeepMe/ -> keep-me/')
    expect(result.stdout).toContain('Take Me/ -> take-me/')
    const skipped = await box.run(`ki repo --repo ${root} rename-files --skip KeepMe`)
    expect(skipped.stdout).not.toContain('KeepMe/ ->')
    expect(skipped.stdout).toContain('left out by --skip')
    expect(skipped.stdout).toContain('KeepMe/')
    expect(skipped.stdout).toContain('Take Me/ -> take-me/')
  })

  test('renames notes under a Media/ category folder, the folder itself and links through it, but not a chat export inside', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      'Media/Some Note.md': '# Note\n',
      'Media/Chat Export/_chat.txt': 'x\n',
      'Media/Chat Export/Clip Two.mp4': '',
      'Media/Attachments/Pic One.png': '',
      'docs/Index.md': '[note](../Media/Some%20Note.md)\n'
    })
    const result = await run(box, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('Media/Some Note.md -> Media/some-note.md')
    expect(result.stdout).toContain('Media/ -> media/')
    expect(result.stdout).not.toContain('Clip Two.mp4 ->')
    expect(result.stdout).not.toContain('Pic One.png ->')
    expect(result.stdout).not.toContain('Chat Export/ ->')
    const applied = await run(box, root, true)
    expect(applied.exitCode).toBe(0)
    expect(await readFile(`${root}/media/some-note.md`, 'utf8')).toBe('# Note\n')
    expect(await readFile(`${root}/docs/index.md`, 'utf8')).toBe('[note](../media/some-note.md)\n')
    expect(await readFile(`${root}/media/Chat Export/Clip Two.mp4`, 'utf8')).toBe('')
    expect(await readFile(`${root}/media/Attachments/Pic One.png`, 'utf8')).toBe('')
  })

  test('a graph folder keeps its file names but its folders are renamed', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      '_graph.md': '# Graph\n',
      'pillars/Photography/Lens Notes.md': '[[Lens Notes]]\n',
      'pillars/Engineering Practice/Note.md': '# n\n'
    })
    const result = await run(box, root, true)
    expect(result.exitCode).toBe(0)
    expect((await box.project.git(['ls-files'])).split('\n')).toEqual(
      expect.arrayContaining(['pillars/photography/Lens Notes.md', 'pillars/engineering-practice/Note.md'])
    )
  })

  test('moves ignored content with its folder, and refuses to apply over untracked files', async () => {
    const { box, root } = await repositoryOf({
      '.ki.toml': declaration,
      '.gitignore': 'cache/\n',
      'Big Folder/a.md': '# a\n'
    })
    await box.project.write('Big Folder/cache/blob.bin', 'x')
    expect((await run(box, root, true)).exitCode).toBe(0)
    expect(await box.project.read('big-folder/cache/blob.bin')).toBe('x')
    expect(await box.project.git(['ls-files'])).toContain('big-folder/a.md')
    const { box: other, root: otherRoot } = await repositoryOf({ '.ki.toml': declaration, 'Big Folder/a.md': '# a\n' })
    await other.project.write('Big Folder/new.md', '# new\n')
    const dry = await run(other, otherRoot)
    expect(dry.stdout).toContain('Big Folder/ -> big-folder/')
    expect(dry.stdout).toContain('working tree is dirty')
    const applied = await run(other, otherRoot, true)
    expect(applied.exitCode).not.toBe(0)
    expect(applied.output).toContain('uncommitted changes')
  })
})

describe('[ki repo rename-files] rewriting wiki-links in every form', () => {
  const files = {
    '.ki.toml': declaration,
    'notes/Note Name.md': '# Note\n',
    'other/Other Note.md': '# Other\n',
    'a/Twin Note.md': '# a\n',
    'b/Twin Note.md': '# b\n',
    'readme-links.md': [
      'path [[notes/Note Name]] name [[Note Name]] alias [[Note Name|Shown]] path-alias [[notes/Note Name|Shown]]',
      'heading [[Note Name#Part]] path-heading [[notes/Note Name#Part]] both [[Note Name#Part|Shown]]',
      'embed ![[Note Name]] path-embed ![[notes/Note Name]] with-extension [[Note Name.md]] [[notes/Note Name.md]]',
      ''
    ].join('\n')
  }
  const expected = [
    'path [[notes/note-name|Note Name]] name [[note-name|Note Name]] alias [[note-name|Shown]] path-alias [[notes/note-name|Shown]]',
    'heading [[note-name#Part|Note Name]] path-heading [[notes/note-name#Part|Note Name]] both [[note-name#Part|Shown]]',
    'embed ![[note-name|Note Name]] path-embed ![[notes/note-name|Note Name]] with-extension [[note-name.md|Note Name.md]] [[notes/note-name.md|Note Name.md]]'
  ]

  test('rewrites path-style, name-only, aliased, fragment, embed and extension forms', async () => {
    const { box, root } = await repositoryOf(files)
    expect((await run(box, root, true)).exitCode).toBe(0)
    const text = (await box.project.read('readme-links.md')).split('\n')
    expect(text.slice(0, 3)).toEqual(expected)
  })

  test('rewrites the same forms inside +/, and leaves +/watch/ and -/ as they arrived', async () => {
    const { box, root } = await repositoryOf({
      ...files,
      '+/Intake.md': files['readme-links.md'],
      '+/deep/Inside.md': '[[notes/Note Name]] [[Note Name#Part]] ![[Note Name]]\n',
      '+/watch/Kept.md': '[[notes/Note Name]] [[Note Name]]\n',
      '-/Out.md': '[[notes/Note Name]] [[Note Name]]\n'
    })
    expect((await run(box, root, true)).exitCode).toBe(0)
    expect(await box.project.read('+/deep/Inside.md')).toBe(
      '[[notes/note-name|Note Name]] [[note-name#Part|Note Name]] ![[note-name|Note Name]]\n'
    )
    expect((await box.project.read('+/Intake.md')).split('\n').slice(0, 3)).toEqual(expected)
    expect(await box.project.read('+/watch/Kept.md')).toBe('[[notes/Note Name]] [[Note Name]]\n')
    expect(await box.project.read('-/Out.md')).toBe('[[notes/Note Name]] [[Note Name]]\n')
  })

  test('lists a bare name that two notes share instead of guessing', async () => {
    const { box, root } = await repositoryOf({ ...files, 'x.md': '[[Twin Note]] [[a/Twin Note]]\n' })
    const result = await run(box, root)
    expect(result.stdout).toContain('names more than one file')
  })
})
