import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tempDir } from '../../tests/temp-dir.ts'
import {
  directoryReason,
  inTnParking,
  inTnTerritory,
  linksLeftAlone,
  readDeclaration,
  receivedReason,
  type SkipRules,
  skipReason,
  skipRules
} from './rename-skips.ts'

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

const skippedDirectory = (folder: string, rules: SkipRules): boolean => directoryReason(folder, rules) !== undefined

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

describe('why rename-files leaves a name alone', () => {
  const rules = {
    chezmoi: false,
    codeTrees: ['apps', 'src'],
    graphs: ['', 'cards'],
    chatExports: ['people/Ann/WhatsApp']
  }

  test.each([
    ['+/Intake File.md', 'working area +/'],
    ['x/-/Out File.md', 'working area -/'],
    ['work/Received/A File.md', 'received material'],
    ['people/Ann/WhatsApp/Media/A File.jpg', 'chat export'],
    ['config/private_Key File', 'chezmoi name'],
    ['templates/One.md.tmpl', 'chezmoi name'],
    ['.github/Workflow File.yaml', 'hidden folder or node_modules'],
    ['src/My Code/A File.ts', 'code source tree'],
    ['Formula/A Tool.rb', "Homebrew tap's Formula/ or Casks/"],
    ['docs/decisions/A Record.md', 'record folder'],
    ['cards/Deep/A Card.md', 'graph folder']
  ])('names the reason for %s', (path, reason) => {
    expect(skipReason(path, { ...rules, graphs: ['cards'] })).toBe(reason)
  })

  test('names a root graph folder, a chezmoi tree and the absence of a reason', () => {
    expect(skipReason('Top Note.md', rules)).toBe('graph folder')
    expect(skipReason('Top Note.md', { ...rules, graphs: [] })).toBeUndefined()
    expect(skipReason('docs/Real One.md', { ...rules, graphs: [] })).toBeUndefined()
    expect(skipReason('docs/Real One.md', { ...rules, chezmoi: true })).toBe('chezmoi source tree')
    expect(receivedReason('-/_digests/A Digest.md', rules)).toBeUndefined()
  })

  test.each([
    ['+/Intake Dir', 'working area +/'],
    ['work/Received/Sub', 'received material'],
    ['people/Ann/WhatsApp', 'chat export'],
    ['a/dot_config', 'chezmoi name'],
    ['.Hidden Dir', 'hidden folder or node_modules'],
    ['src/My Code', 'code source tree'],
    ['Casks/Sub Dir', "Homebrew tap's Formula/ or Casks/"],
    ['docs/housekeeping/Sub Dir', 'record folder']
  ])('names the reason for the folder %s', (folder, reason) => {
    expect(directoryReason(folder, rules)).toBe(reason)
  })

  test('names no reason for a folder read, and a chezmoi tree for every folder', () => {
    expect(directoryReason('pillars/Photography', rules)).toBeUndefined()
    expect(directoryReason('pillars/Photography', { ...rules, chezmoi: true })).toBe('chezmoi source tree')
  })
})

describe('the folders holding a chat export', () => {
  test('are those with a _chat.txt, a WhatsApp Chat*.txt, or WhatsApp attachments in a folder named WhatsApp', async () => {
    const root = tempDir('ki-rename-skips-')
    const rules = await skipRules(root, {}, [
      'a/_chat.txt',
      'b/WhatsApp Chat with Bea.txt',
      'c/whatsapp chat - Cy.TXT',
      'd/WhatsApp/IMG-20200101-WA0001.jpg',
      'e/Other/IMG-20200101-WA0001.jpg',
      'f/WhatsApp/Notes.md',
      'g/Other Chat.txt',
      'WhatsApp Chat root.txt'
    ])
    expect(rules.chatExports).toEqual(['a', 'b', 'c', 'd/WhatsApp', ''])
  })
})

describe('tn parking', () => {
  const rules = { chezmoi: true, codeTrees: ['src'], graphs: [''], chatExports: [] }

  test('reads a segment exactly tn, at and below the folder, and no other name', () => {
    expect(inTnParking('tn/Foo.md')).toBe(true)
    expect(inTnParking('knowledge/maturation/curated/tn/tn-principal/Some Name/Note.md')).toBe(true)
    expect(inTnParking('a/tn')).toBe(true)
    for (const path of ['tnx/Some Name.md', 'TN/Foo.md', 'a/tn-principal/Foo.md', 'a/ntn/Foo.md', 'Foo tn.md'])
      expect(inTnParking(path)).toBe(false)
  })

  test('leaves files, folders and their links alone, ahead of any other reason', () => {
    expect(skipReason('tn/Some Name.md', rules)).toBe('tn parking')
    expect(skipReason('a/tn/b/Some Name.md', { ...rules, chezmoi: false })).toBe('tn parking')
    expect(directoryReason('knowledge/tn/tn-principal/Some Name', rules)).toBe('tn parking')
    expect(directoryReason('tn', rules)).toBe('tn parking')
    expect(skipReason('tnx/Some Name.md', { ...rules, chezmoi: false, graphs: [] })).toBeUndefined()
    expect(directoryReason('TN/Some Name', { ...rules, chezmoi: false })).toBeUndefined()
    expect(linksLeftAlone('a/tn/Note.md', { ...rules, chezmoi: false })).toBe(true)
    expect(linksLeftAlone('a/tnx/Note.md', { ...rules, chezmoi: false })).toBe(false)
  })

  test('finds a repository of the tn territory by its checkout folder or its declared prefix', () => {
    expect(inTnTerritory('/Users/a/kis/tn/tn-principal', {})).toBe(true)
    expect(inTnTerritory('/Users/a/kis/tnx/tn-principal', {})).toBe(false)
    expect(inTnTerritory('/Users/a/kis/hnr/x', { skills: { 'ki-repo': { territory_prefix: 'tn' } } })).toBe(true)
    expect(inTnTerritory('/Users/a/kis/hnr/x', { skills: { 'ki-repo': { territory_prefix: 'hnr' } } })).toBe(false)
  })
})
