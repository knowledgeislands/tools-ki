import { mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tempDir } from '../../temp-dir.ts'
import { runCommand, type Sandbox, sandbox } from '../_cli_helper.ts'

const declaration = `[repo]
backpacks = ["knowledgeislands/ki-agent-backpack"]

[skills.ki-repo]
repo_type = "project"
primary_shape = "ki-repo-project"
repository = "https://github.com/example/links"
title = "Links"
description = "Fixture."
repo_code = "LINKS"
visibility = "private"

[skills.ki-repo-project]
`

const index = [
  '---',
  'title: Index',
  'related: "[[Plan]]"',
  '---',
  '',
  '# Index',
  '',
  '## Goals',
  '',
  'Plain [[Plan]] and alias [[Plan|the plan]] and spaced [[My Notes]] and path [[docs/My Notes]].',
  'Heading [[Plan#Goals]] and second [[Plan#Goals#Goals]] and café [[Plan#Café 🎉 ☕️]] and loose [[Plan#goals]] and gone [[Plan#Nowhere]].',
  'Own heading [[#Goals]] and own note [[index#Goals]] and block [[Plan#^abc]] and [[Plan^abc]] and [[#^abc]].',
  'Odd title [[Odd]] and underscore [[snake_case]] and star [[Star|a *b* <d> \\e_ _f]].',
  'Image ![[pic.png]] and sized ![[pic.png|200]] and alt ![[pic.png|A picture]] and note ![[Plan]] and other ![[data.csv]] and sized note ![[Plan|300]].',
  'Case [[plan]] and ext [[Plan.MD]] and ambiguous [[Dup]] and missing [[Nobody]] and scheme [[Mission: Impossible Notes]].',
  'Placeholder [[{{title}}]] and in code `[[Plan]]` and {{ [[Plan]] }} and <!-- [[Plan]] --> end.',
  '',
  '| Note | Link |',
  '| ---- | ---- |',
  '| one | [[Plan\\|escaped alias]] and [[Plan\\|a/b]] |',
  '',
  '```',
  '[[Plan]]',
  '```',
  ''
].join('\n')

/** A committed repository holding notes and wikilinks to them in each form the converter reads. */
const fixture = async (sources = true): Promise<{ box: Sandbox; root: string }> => {
  const box = await sandbox()
  box.setRunner(runCommand)
  const area = box.project
  await area.write('.ki.toml', declaration)
  await area.write('README.md', '# Readme\n')
  await area.write('docs/Plan.md', '# Plan\n\n## Goals\n\n## Goals\n\n## Café 🎉 ☕️\n')
  await area.write('docs/My Notes.md', '# My Notes\n')
  await area.write('docs/Odd.md', '# Odd [x]\n')
  await area.write('docs/snake_case.md', '# snake_case\n')
  await area.write('docs/Star.md', '# Star\n')
  await area.write('docs/pic.png', 'png')
  await area.write('docs/data.csv', 'a,b\n')
  await area.write('docs/a/Dup.md', '# Dup\n')
  await area.write('docs/b/Dup.md', '# Dup\n')
  await area.write('docs/index.md', index)
  await area.write('journal/day.md', 'See [[Plan]] and [[docs/My Notes#Nothing]] and [[Missing]].\n')
  await area.write('root-note.md', 'Root [[Plan]].\n')
  await area.write('+/intake.md', 'Left [[Plan]].\n')
  await area.write('-/out.md', 'Left [[Plan]].\n')
  if (sources) await area.write('sources-x/Doc.md', 'Left [[Plan]].\n')
  await area.write('sub/.ki.toml', declaration)
  await area.git(['init', '-q', '-b', 'main'])
  await area.git(['config', 'user.name', 'ki sandbox'])
  await area.git(['config', 'user.email', 'sandbox@ki.invalid'])
  await area.git(['add', '--all'])
  await area.git(['commit', '-q', '-m', 'fixture'])
  return { box, root: await realpath(area.path) }
}

const run = (box: Sandbox, root: string, flags = '') => box.run(`ki repo --repo ${root} convert-links ${flags}`)

/** Every `[text](<path>)` or `[text](path)` link in the repository's Markdown, by the file it names from beside its note. */
const brokenLinks = async (root: string): Promise<string[]> => {
  const broken: string[] = []
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const path = folder === '' ? entry.name : `${folder}/${entry.name}`
      if (entry.isDirectory()) await walk(path)
      else if (path.endsWith('.md')) {
        const text = await readFile(join(root, path), 'utf8')
        for (const match of text.matchAll(/\]\((?:<([^>\n]*)>|([^)\s]+))\)/g)) {
          const written = ((match[1] ?? match[2]) as string).split('#')[0] as string
          if (written === '' || /^[a-z]+:/.test(written)) continue
          const target = posix.normalize(
            posix.join(posix.dirname(path), decodeURIComponent(written.replaceAll('%20', ' ')))
          )
          if (
            !(await stat(join(root, target))
              .then(() => true)
              .catch(() => false))
          )
            broken.push(`${path} -> ${written}`)
        }
      }
    }
  }
  await walk('')
  return broken
}

describe('[ki repo convert-links]', () => {
  test('a dry run counts each kind of link and changes nothing', async () => {
    const { box, root } = await fixture()
    const result = await run(box, root, '--sample 4')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('KI REPO CONVERT-LINKS (dry run)')
    expect(result.stdout).toContain('would convert (')
    expect(result.stdout).toContain('docs/index.md:15 [[Dup]]')
    expect(result.stdout).toContain('docs/index.md:15 [[Nobody]]')
    expect(result.stdout).toContain('journal/day.md:1 [[Missing]]')
    expect(result.stdout).toContain('docs/index.md:15 [[plan]]')
    expect(result.stdout).toContain('docs/index.md:15 [[Plan.MD]]')
    expect(result.stdout).toContain('docs/index.md:15 [[Mission: Impossible Notes]]')
    expect(result.stdout).toContain('docs/index.md:12 [[#^abc]]')
    expect(result.stdout).toContain('examples (4)')
    expect(result.stdout).toContain('[[Plan]] -> [Plan](<Plan.md>)')
    expect(result.stdout).toContain('no upstream branch: level not checked')
    expect(result.stdout).toContain('1 tracked files under sources-* never touched')
    expect(result.stdout).toMatch(
      /summary: CONVERTED=\d+ BROKEN=3 WRONG-CASE=2 URL-SCHEME=1 IN-CODE=4 PLACEHOLDER=2 OTHER=1 NOTES=3 ZONES=3 MISMATCHES=0/
    )
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
  })

  test('apply converts every form of link and lands one commit per zone', async () => {
    const { box, root } = await fixture()
    const result = await run(box, root, '--apply')
    expect(result.output).not.toContain('error')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('zone docs: commit ')
    expect(result.stdout).toContain('nothing is pushed')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('4')
    expect(await box.project.git(['status', '--porcelain'])).toBe('')
    const subjects = (await box.project.git(['log', '--format=%s', '-3'])).split('\n').sort()
    expect(subjects).toEqual([
      'chore(links): convert wikilinks to Markdown links in docs',
      'chore(links): convert wikilinks to Markdown links in journal',
      'chore(links): convert wikilinks to Markdown links in the root'
    ])
    const text = await box.project.read('docs/index.md')
    // Plain, alias, a path and a title taken from the target's first heading.
    expect(text).toContain('Plain [Plan](<Plan.md>) and alias [the plan](<Plan.md>)')
    expect(text).toContain('spaced [My Notes](<My Notes.md>) and path [My Notes](<My Notes.md>)')
    // GitHub slugs: duplicates numbered, emoji and variation selectors dropped, a loose match, a missing heading dropped.
    expect(text).toContain('[Plan \\> Goals](<Plan.md#goals>)')
    expect(text).toContain('[Plan \\> Café 🎉 ☕️](<Plan.md#café-->)')
    expect(text).toContain('[Plan \\> goals](<Plan.md#goals>)')
    expect(text).toContain('[Plan \\> Nowhere](<Plan.md>)')
    // A heading in the note itself is a bare anchor; a block reference links the note.
    expect(text).toContain('Own heading [Goals](#goals) and own note [Index \\> Goals](#goals)')
    expect(text).toContain('block [Plan](<Plan.md>) and [Plan](<Plan.md>) and [[#^abc]]')
    // An H1 that would break a link falls back to the text as written; underscores and symbols are escaped.
    expect(text).toContain('Odd title [Odd](<Odd.md>) and underscore [snake_case](<snake_case.md>)')
    expect(text).toContain('[a \\*b\\* \\<d\\> \\\\e\\_ \\_f](<Star.md>)')
    // Image, sized image, alt text, note and other embeds.
    expect(text).toContain('Image ![image](<pic.png>) and sized ![image](<pic.png>) and alt ![A picture](<pic.png>)')
    expect(text).toContain('note [Plan](<Plan.md>) and other [data.csv](<data.csv>) and sized note [Plan](<Plan.md>)')
    // Left as written: wrong case, an extension in another case, ambiguous, missing, a URL scheme, placeholders and code.
    expect(text).toContain(
      'Case [[plan]] and ext [[Plan.MD]] and ambiguous [[Dup]] and missing [[Nobody]] and scheme [[Mission: Impossible Notes]].'
    )
    expect(text).toContain(
      'Placeholder [[{{title}}]] and in code `[[Plan]]` and {{ [[Plan]] }} and <!-- [[Plan]] --> end.'
    )
    expect(text).toContain('related: "[[Plan]]"')
    expect(text).toContain('```\n[[Plan]]\n```')
    // A table alias with an escaped pipe.
    expect(text).toContain('| one | [escaped alias](<Plan.md>) and [a/b](<Plan.md>) |')
    expect(await box.project.read('journal/day.md')).toBe(
      'See [Plan](<../docs/Plan.md>) and [My Notes \\> Nothing](<../docs/My Notes.md>) and [[Missing]].\n'
    )
    expect(await box.project.read('root-note.md')).toBe('Root [Plan](<docs/Plan.md>).\n')
    // The working areas and a sources-* folder keep their bytes.
    for (const path of ['+/intake.md', '-/out.md', 'sources-x/Doc.md'])
      expect(await box.project.read(path)).toBe('Left [[Plan]].\n')
    // A second run finds nothing more to convert and lands no commit.
    const again = await run(box, root, '--apply')
    expect(again.exitCode).toBe(0)
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('4')
    expect(await brokenLinks(root)).toEqual([])
  })

  test('--case-insensitive converts a unique match in another case', async () => {
    const { box, root } = await fixture()
    const dry = await run(box, root, '--case-insensitive')
    expect(dry.stdout).toContain('matched in another case: 2')
    expect(dry.stdout).toContain('WRONG-CASE=0')
    await run(box, root, '--case-insensitive --apply')
    const text = await box.project.read('docs/index.md')
    expect(text).toContain('Case [Plan](<Plan.md>) and ext [Plan](<Plan.md>) and ambiguous [[Dup]]')
  })

  test('--zone converts only the notes under a prefix', async () => {
    const { box, root } = await fixture()
    await run(box, root, '--zone journal --apply')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
    expect(await box.project.read('docs/index.md')).toBe(index)
    expect(await box.project.read('journal/day.md')).toContain('[Plan](<../docs/Plan.md>)')
  })

  test('leaves a tn folder and a repository of the tn territory alone', async () => {
    const { box, root } = await fixture()
    await box.project.write('tn/Parked.md', 'See [[Plan]].\n')
    await box.project.write('a/tn/Parked.md', 'See [[Plan]].\n')
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'park'])
    await run(box, root, '--apply')
    expect(await box.project.read('tn/Parked.md')).toBe('See [[Plan]].\n')
    expect(await box.project.read('a/tn/Parked.md')).toBe('See [[Plan]].\n')
    expect(await box.project.read('docs/index.md')).not.toBe(index)
    await box.project.write(
      '.ki.toml',
      declaration.replace('title = "Links"', 'title = "Links"\nterritory_prefix = "tn"')
    )
    await box.project.write('docs/Later.md', 'See [[Plan]].\n')
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'territory'])
    const dry = await run(box, root)
    expect(dry.stdout).toContain('skipped: tn parking, the repository is in the tn territory; no note is converted')
    expect((await run(box, root, '--apply')).exitCode).toBe(0)
    expect(await box.project.read('docs/Later.md')).toBe('See [[Plan]].\n')
  })

  test('--format json prints the plan', async () => {
    const { box, root } = await fixture()
    const result = await run(box, root, '--format json')
    const plan = JSON.parse(result.stdout)
    expect(plan.schema).toBe('ki/convert-links/v1')
    expect(plan.mode).toBe('dry-run')
    expect(plan.totals.plain).toBeGreaterThan(0)
    expect(plan.zones.map((zone: { zone: string }) => zone.zone)).toEqual(['(root)', 'docs', 'journal'])
    expect(plan.details[0]).toHaveProperty('file')
    const applied = JSON.parse((await run(box, root, '--format json --apply')).stdout)
    expect(applied.mode).toBe('apply')
    expect(applied.commits).toHaveLength(3)
  })

  test('rejects a bad format and a bad sample', async () => {
    const { box, root } = await fixture()
    expect((await run(box, root, '--format xml')).output).toContain('--format must be text or json')
    expect((await run(box, root, '--sample many')).output).toContain('--sample must be a whole number')
  })

  test('needs exactly one repository', async () => {
    const { box, root } = await fixture()
    const result = await box.run(`ki repo --repo ${root} --repo ${root}/sub convert-links`)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('exactly one repository')
  })

  test('refuses on a dirty tree', async () => {
    const { box, root } = await fixture()
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) await writeFile(`${root}/${name}.txt`, name)
    const dry = await run(box, root)
    expect(dry.stdout).toContain('working tree is dirty (6 paths); --apply would refuse')
    const result = await run(box, root, '--apply')
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('a.txt, b.txt, c.txt, d.txt, e.txt, ...')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
  })

  test('names every uncommitted path when there are few', async () => {
    const { box, root } = await fixture(false)
    await writeFile(`${root}/docs/index.md`, 'changed\n')
    const result = await run(box, root, '--apply')
    expect(result.output).toContain('uncommitted changes (docs/index.md)')
    expect(result.output).not.toContain('sources-*')
    expect((await run(box, root)).stdout).not.toContain('never touched')
  })

  test('refuses a tree that is not level with its upstream', async () => {
    const { box, root } = await fixture()
    const remote = tempDir('ki-links-remote')
    await mkdir(remote, { recursive: true })
    await box.project.git(['init', '-q', '--bare', remote])
    await box.project.git(['remote', 'add', 'origin', remote])
    await box.project.write('extra.md', 'extra\n')
    await box.project.git(['add', 'extra.md'])
    await box.project.git(['commit', '-q', '-m', 'extra'])
    await box.project.git(['push', '-q', '-u', 'origin', 'main'])
    const level = await run(box, root)
    expect(level.stdout).toContain('branch level with origin/main (ahead 0, behind 0)')
    await box.project.git(['reset', '-q', '--hard', 'HEAD~1'])
    const behind = await run(box, root)
    expect(behind.stdout).toContain('--apply would refuse: the branch is not level')
    const refused = await run(box, root, '--apply')
    expect(refused.exitCode).not.toBe(0)
    expect(refused.output).toContain('not level with origin/main (ahead 0, behind 1)')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('1')
  })

  test('refuses a conversion whose links would resolve differently and writes nothing', async () => {
    const { box, root } = await fixture()
    // A wikilink as a Markdown link's destination is read as one link before, and as another after.
    await box.project.write('docs/trap.md', 'Trap [a]([[Plan]]).\n')
    await box.project.git(['add', 'docs/trap.md'])
    await box.project.git(['commit', '-q', '-m', 'trap'])
    const dry = await run(box, root)
    expect(dry.stdout).toContain('would resolve differently: apply refuses (1)')
    expect(dry.stdout).toContain('docs/trap.md: 2 links before, 1 after')
    const result = await run(box, root, '--apply')
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('refusing to convert: docs/trap.md: 2 links before, 1 after')
    expect(await box.project.git(['rev-list', '--count', 'HEAD'])).toBe('2')
    expect(await box.project.read('docs/index.md')).toBe(index)
  })

  test('names only the first of many mismatches', async () => {
    const { box, root } = await fixture()
    for (let number = 0; number < 6; number++)
      await box.project.write(`docs/trap-${number}.md`, 'Trap [a]([[Plan]]).\n')
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'traps'])
    const result = await run(box, root, '--apply')
    expect(result.output).toContain('; ...')
  })

  test('leaves a note that is not valid UTF-8 whole and lists it', async () => {
    const { box, root } = await fixture()
    await writeFile(`${root}/docs/latin.md`, Buffer.from([0x5b, 0x5b, 0x50, 0x6c, 0x61, 0x6e, 0x5d, 0x5d, 0xe9, 0x0a]))
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'latin'])
    const result = await run(box, root)
    expect(result.stdout).toContain('left whole: not valid UTF-8 (1)')
    expect(result.stdout).toContain('docs/latin.md')
  })

  test('leaves links in received material as they arrived', async () => {
    const { box, root } = await fixture()
    await box.project.write('docs/received/Letter.md', 'Letter [[Plan]].\n')
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'received'])
    await run(box, root, '--apply')
    expect(await box.project.read('docs/received/Letter.md')).toBe('Letter [[Plan]].\n')
  })

  test('a path a Markdown destination would misread is left and counted', async () => {
    const { box, root } = await fixture()
    await box.project.write('docs/C#/Sharp.md', '# Sharp\n')
    await box.project.write('docs/percent%20name.md', '# Percent\n')
    await box.project.write('docs/sharp-link.md', 'See [[Sharp]] and [[percent%20name]].\n')
    await box.project.git(['add', '--all'])
    await box.project.git(['commit', '-q', '-m', 'sharp'])
    const result = await run(box, root, '--apply')
    expect(result.exitCode).toBe(0)
    expect(await box.project.read('docs/sharp-link.md')).toBe('See [[Sharp]] and [[percent%20name]].\n')
  })

  test('refuses a repository under a sources-* folder', async () => {
    const box = await sandbox()
    box.setRunner(runCommand)
    await box.project.write('sources-x/repo/.ki.toml', declaration)
    await box.project.git(['init', '-q', '-b', 'main'], 'sources-x/repo')
    const result = await box.run(`ki repo --repo ${box.project.path}/sources-x/repo convert-links`)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('sources-*')
  })

  test('refuses a folder that is not the root of a working tree', async () => {
    const { box, root } = await fixture()
    const result = await box.run(`ki repo --repo ${root}/sub convert-links`)
    expect(result.exitCode).not.toBe(0)
    expect(result.output).toContain('is not the root of a Git working tree')
  })

  test('converting then renaming, or renaming then converting, leaves every link resolving', async () => {
    const first = await fixture()
    await run(first.box, first.root, '--apply')
    const renamed = await first.box.run(`ki repo --repo ${first.root} rename-files --apply`)
    expect(renamed.exitCode).toBe(0)
    expect(await first.box.project.git(['status', '--porcelain'])).toBe('')
    expect(await brokenLinks(first.root)).toEqual([])
    expect(await first.box.project.read('docs/index.md')).toContain('[My Notes](<my-notes.md>)')

    const second = await fixture()
    const renamedFirst = await second.box.run(`ki repo --repo ${second.root} rename-files --apply`)
    expect(renamedFirst.exitCode).toBe(0)
    const converted = await run(second.box, second.root, '--apply')
    expect(converted.exitCode).toBe(0)
    expect(await brokenLinks(second.root)).toEqual([])
    expect(await second.box.project.read('docs/index.md')).toContain('[My Notes](<my-notes.md>)')
  })
})
