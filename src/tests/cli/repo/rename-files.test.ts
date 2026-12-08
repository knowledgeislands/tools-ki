import { realpath, rm, writeFile } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { runCommand, type Sandbox, sandbox } from '../_cli_helper.ts'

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
    expect(result.stdout).toContain('1 tracked files under sources-* never touched')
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
