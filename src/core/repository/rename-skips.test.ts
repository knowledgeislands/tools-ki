import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tempDir } from '../../tests/temp-dir.ts'
import { linksLeftAlone, readDeclaration, skippedDirectory, skipRules } from './rename-skips.ts'

describe('reading the declaration rename-files skips by', () => {
  test('an absent or unreadable .ki.toml declares nothing', async () => {
    const root = tempDir('ki-rename-skips-')
    expect(await readDeclaration(root)).toEqual({})
    await writeFile(join(root, '.ki.toml'), '[skills\n')
    expect(await readDeclaration(root)).toEqual({})
    await writeFile(join(root, '.ki.toml'), '[skills.ki-repo]\nprimary_shape = "ki-repo-kb"\n')
    expect(await readDeclaration(root)).toEqual({ skills: { 'ki-repo': { primary_shape: 'ki-repo-kb' } } })
  })

  test('reads workspaces declared as an object, and none from a manifest of another shape', async () => {
    const root = tempDir('ki-rename-skips-')
    const trees = async (manifest: unknown): Promise<readonly string[]> => {
      await writeFile(join(root, 'package.json'), JSON.stringify(manifest))
      return (await skipRules(root, {}, [])).codeTrees
    }
    expect(await trees({ workspaces: { packages: ['mods/*'] } })).toEqual(['apps', 'packages', 'src', 'mods'])
    expect(await trees({ workspaces: { other: true } })).toEqual(['apps', 'packages', 'src'])
    expect(await trees([])).toEqual(['apps', 'packages', 'src'])
  })
})

describe('the folders rename-files leaves alone', () => {
  const rules = {
    chezmoi: false,
    codeTrees: ['apps', 'packages', 'src', 'tools'],
    graphs: ['', 'cards'],
    chatExports: ['people/Ann/WhatsApp']
  }

  test.each([
    '.Hidden Dir',
    'a/.Hidden Dir/b',
    'node_modules/Some Pkg',
    '+/Intake Dir',
    '-/Out Dir',
    'x/-/Out Dir',
    'work/Received/Sub Dir',
    'a/Attachments',
    'people/Ann/WhatsApp',
    'people/Ann/WhatsApp/Media',
    'work/Received/Media',
    'src/My Code',
    'tools/My Tool',
    'Formula/Sub Dir',
    'Casks',
    'docs/roadmap/items/Sub Dir',
    'config/private_Key Dir',
    'x/dot_config'
  ])('skips %s', (folder) => {
    expect(skippedDirectory(folder, rules)).toBe(true)
  })

  test.each([
    'pillars/Photography',
    'pillars/Engineering Practice',
    'cards/Deep',
    'people/Ann',
    'docs/Guides',
    'App Stuff',
    'work/Media'
  ])('reads %s, a graph folder included', (folder) => {
    expect(skippedDirectory(folder, rules)).toBe(false)
  })

  test('skips every folder of a chezmoi source tree', () => {
    expect(skippedDirectory('pillars/Photography', { ...rules, chezmoi: true })).toBe(true)
  })

  test('reads the links of +/ but not of -/, received folders, chat exports or +/watch/', () => {
    expect(linksLeftAlone('+/Note.md', rules)).toBe(false)
    expect(linksLeftAlone('+/a/+/b/Note.md', rules)).toBe(false)
    expect(linksLeftAlone('x/+/w/-/_digests/Note.md', rules)).toBe(false)
    expect(linksLeftAlone('docs/Note.md', rules)).toBe(false)
    expect(linksLeftAlone('+/watch/Note.md', rules)).toBe(true)
    expect(linksLeftAlone('-/Note.md', rules)).toBe(true)
    expect(linksLeftAlone('x/-/y/Note.md', rules)).toBe(true)
    expect(linksLeftAlone('work/Media/Note.md', rules)).toBe(false)
    expect(linksLeftAlone('work/Attachments/Note.md', rules)).toBe(true)
    expect(linksLeftAlone('people/Ann/WhatsApp/Media/Note.md', rules)).toBe(true)
    expect(linksLeftAlone('+/received/Note.md', rules)).toBe(true)
    expect(linksLeftAlone('people/Ann/WhatsApp/Note.md', rules)).toBe(true)
  })
})
