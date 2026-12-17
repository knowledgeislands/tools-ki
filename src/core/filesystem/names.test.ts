import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tempDir } from '../../tests/temp-dir.ts'
import { KiError } from '../errors.ts'
import {
  CAMEL_CASE_BRANDS,
  digestName,
  exemptName,
  fileNameFor,
  kebabFolderName,
  kebabName,
  listsPath,
  resolveByName,
  resolveRelative,
  slugTitle
} from './names.ts'

const folder = async (files: readonly string[]): Promise<string> => {
  const root = tempDir('ki-names-')
  for (const file of files) {
    await mkdir(join(root, file, '..'), { recursive: true })
    await writeFile(join(root, file), 'x\n')
  }
  return root
}

describe('slugging a title', () => {
  test.each([
    ['Working note', 'working-note'],
    ['  Spaces   and__underscores ', 'spaces-and-underscores'],
    ['Capitals AND Punctuation!?', 'capitals-and-punctuation'],
    ['repeated---hyphens', 'repeated-hyphens'],
    ['Café déjà vu', 'cafe-deja-vu'],
    ['v2.0 release', 'v2-0-release'],
    ['!!!', '']
  ])('%s becomes %s', (title, slug) => {
    expect(slugTitle(title)).toBe(slug)
  })

  test('names a file from a title, refusing one with nothing to name it by', () => {
    expect(fileNameFor('Harbour Delivery: Q4')).toBe('harbour-delivery-q4.md')
    expect(fileNameFor('Change title', '.change.md')).toBe('change-title.change.md')
    expect(() => fileNameFor('???')).toThrow(KiError)
  })
})

describe('kebab-case names', () => {
  test.each([
    ['Working Note.md', 'working-note.md'],
    ['working_note.MD', 'working-note.md'],
    ['10-Moved Doc.change.md', '10-moved-doc.change.md'],
    ['already-kebab.md', 'already-kebab.md'],
    ['no extension Name', 'no-extension-name'],
    ['rules-9.7 and 18.8.md', 'rules-9-7-and-18-8.md'],
    ['rules-16.6, 16.29).md', 'rules-16-6-16-29.md'],
    ['Dr. Smith Notes.md', 'dr-smith-notes.md'],
    ['Annex Layout.drawio.PNG', 'annex-layout.drawio.png'],
    ['double--hyphen.md', 'double-hyphen.md'],
    ['fine.v1.2.md', 'fine.v1.2.md'],
    ['2026-04-21-meeting-5g-emerge-wp2.1 fortnightly.md', '2026-04-21-meeting-5g-emerge-wp2-1-fortnightly.md'],
    ['wp2.1 fortnightly.md', 'wp2-1-fortnightly.md'],
    ['Quote Acme.co.uk.md', 'quote-acme-co-uk.md'],
    ['Quote.Final.PDF', 'quote-final.pdf'],
    ['Release v1.1', 'release-v1-1'],
    ['Invoice 275.00.pdf', 'invoice-275-00.pdf'],
    ['Price 275.00.xlsx', 'price-275-00.xlsx'],
    ['Backup.tar.GZ', 'backup.tar.gz'],
    ['Site Plan.drawio.svg', 'site-plan.drawio.svg'],
    ['DsArcadia.dc.html', 'ds-arcadia.dc.html'],
    ['GraphRepresentations.py', 'graph-representations.py'],
    ['HTMLParser.ts', 'html-parser.ts'],
    ['Uni1.C++', 'uni1.c++'],
    ['Beyond 6G.md', 'beyond-6g.md'],
    ['3D Printing.md', '3d-printing.md'],
    ['4K Video.md', '4k-video.md'],
    ['5G Emerge.md', '5g-emerge.md'],
    ['2FA Setup.md', '2fa-setup.md'],
    ['Disk 10GB.md', 'disk-10gb.md'],
    ['Grid 4x4.md', 'grid-4x4.md'],
    ['Run 100m.md', 'run-100m.md'],
    ['1st Draft.md', '1st-draft.md'],
    ['3DPrinting.md', '3d-printing.md'],
    ['Top10Lists.md', 'top10-lists.md'],
    ['GenAI.md', 'gen-ai.md'],
    ['Doc2.md', 'doc2.md'],
    ['beyond-6g.md', 'beyond-6g.md'],
    ['Obs Panel.DC.html', 'obs-panel.dc.html'],
    ['Board.Excalidraw.md', 'board.excalidraw.md'],
    ['Draft One.Change.md', 'draft-one.change.md'],
    ['My.Notes', 'my.notes'],
    // A name FOLDER-2 already accepts keeps its dots.
    ['quote-acme.co.uk.md', 'quote-acme.co.uk.md'],
    ['backup.tar.gz', 'backup.tar.gz'],
    ['uni1.c++', 'uni1.c++'],
    ['v1.1', 'v1.1'],
    ['275.00', '275.00']
  ])('%s becomes %s', (name, kebab) => {
    expect(kebabName(name)).toBe(kebab)
  })

  test.each([
    'README.md',
    'AGENTS.md',
    'Dockerfile',
    '_Index.md',
    '.Hidden',
    'KI-TOOL-KI-CLI-215-kb-lowercase-zone-keys.md',
    'ADR-KI-HARNESS-001-repository-structure.md',
    '5GE-PRINCIPAL-012.md',
    '5GE-PRINCIPAL-0NN.md',
    'LICENSE.md',
    'Brewfile',
    'BOTS.md',
    'SOUL.md',
    'STORE.md',
    'VOICE.md',
    '20261204T101500Z-Note.md'
  ])('leaves the exempt name %s alone', (name) => {
    expect(exemptName(name)).toBe(true)
    expect(kebabName(name)).toBe(name)
  })

  test('names a digest by its basic timestamp and slugged title', () => {
    expect(digestName('2026-08-19T224536Z FY Workbooks Review Pack.md')).toBe(
      '20260819T224536Z-fy-workbooks-review-pack.md'
    )
    expect(digestName('2026-08-19T224536Z !!!.md')).toBe('20260819T224536Z.md')
    expect(digestName('Other Digest.md')).toBeUndefined()
  })

  test('leaves a name with no letter or digit in its stem', () => {
    expect(kebabName('!!!.md')).toBe('!!!.md')
  })
})

describe('resolving a file by both names', () => {
  test('finds the kebab-case name', async () => {
    const root = await folder(['working-note.md'])
    const warnings: string[] = []
    expect(await resolveByName(root, 'working-note.md', (message) => warnings.push(message))).toBe('working-note.md')
    expect(warnings).toEqual([])
    await rm(root, { recursive: true })
  })

  test('finds the old name by its kebab-case name first, warning once', async () => {
    const root = await folder(['Working Note.md'])
    const warnings: string[] = []
    expect(await resolveByName(root, 'Working Note.md', (message) => warnings.push(message))).toBe('Working Note.md')
    expect(warnings).toEqual([
      `${join(root, 'Working Note.md')} is the old form of working-note.md; rename it to lowercase kebab-case`
    ])
    await rm(root, { recursive: true })
  })

  test('prefers the kebab-case name, and fails naming both when both exist', async () => {
    const root = await folder(['Working Note.md', 'working-note.md'])
    await expect(resolveByName(root, 'Working Note.md')).rejects.toThrow(
      `${join(root, 'working-note.md')} and ${join(root, 'Working Note.md')} both exist`
    )
    expect(await resolveByName(root, 'working-note.md')).toBe('working-note.md')
    await rm(root, { recursive: true })
  })

  test('finds nothing, and tolerates a missing folder and a missing warning callback', async () => {
    const root = await folder(['Old Name.md'])
    expect(await resolveByName(root, 'absent.md')).toBeUndefined()
    expect(await resolveByName(join(root, 'nowhere'), 'a.md')).toBeUndefined()
    expect(await resolveByName(root, 'Old Name.md')).toBe('Old Name.md')
    await rm(root, { recursive: true })
  })

  test('compares case exactly, so a name differing only in case is not found on any file system', async () => {
    const root = await folder(['Working-Note.md', 'Docs/Page.md'])
    expect(await resolveByName(root, 'working-note.md')).toBeUndefined()
    expect(await resolveRelative(root, 'docs/Page.md')).toBeUndefined()
    expect(await resolveRelative(root, 'Docs/page.md')).toBeUndefined()
    expect(await resolveRelative(root, 'Docs/Page.md')).toBe('Docs/Page.md')
    await rm(root, { recursive: true })
  })

  test('fails naming both forms when a path holds both', async () => {
    const root = await folder(['d/Both One.md', 'd/both-one.md'])
    await expect(resolveRelative(root, 'd/Both One.md')).rejects.toThrow(
      `${join(root, 'd/both-one.md')} and ${join(root, 'd/Both One.md')} both exist`
    )
    await rm(root, { recursive: true })
  })

  test('resolves a path under its folders, and a bare file name', async () => {
    const root = await folder(['work/ex/Old Doc.md', 'top.md'])
    const warnings: string[] = []
    expect(await resolveRelative(root, 'work/ex/Old Doc.md', (message) => warnings.push(message))).toBe(
      'work/ex/Old Doc.md'
    )
    expect(warnings).toHaveLength(1)
    expect(await resolveRelative(root, 'top.md')).toBe('top.md')
    expect(await resolveRelative(root, 'work/missing/x.md')).toBeUndefined()
    await rm(root, { recursive: true })
  })
})

describe('matching a path in a Git listing', () => {
  const listing = ['.husky/pre-commit', 'Docs/Page.md', 'src/a.ts'].join('\0')

  test('matches the path or anything under it', () => {
    expect(listsPath(listing, 'Docs/Page.md')).toBe(true)
    expect(listsPath(listing, '.husky/')).toBe(true)
    expect(listsPath(listing, 'src')).toBe(true)
  })

  test('compares case exactly', () => {
    expect(listsPath(listing, 'docs/page.md')).toBe(false)
    expect(listsPath(listing, 'Docs/page.md')).toBe(false)
    expect(listsPath(listing, '.HUSKY')).toBe(false)
    expect(listsPath(listing, 'sr')).toBe(false)
  })
})

describe('camel-case brand names', () => {
  test.each([
    ['GitHub Actions.md', 'github-actions.md'],
    ['GitHubActions.md', 'github-actions.md'],
    ['My GitHub Notes.md', 'my-github-notes.md'],
    ['MyGitHub.md', 'my-github.md'],
    ['ChatGPT Prompts.md', 'chatgpt-prompts.md'],
    ['OpenAI and LinkedIn.md', 'openai-and-linkedin.md'],
    ['YouTube-WhatsApp Export.md', 'youtube-whatsapp-export.md'],
    ['iPhone Setup.md', 'iphone-setup.md'],
    ['iPhones.md', 'iphones.md'],
    ['macOS and iOS.md', 'macos-and-ios.md'],
    ['TypeScript JavaScript.md', 'typescript-javascript.md'],
    ['OneDrive PowerPoint.md', 'onedrive-powerpoint.md'],
    ['DeepSeek GitLab.md', 'deepseek-gitlab.md'],
    ['GraphRepresentations.md', 'graph-representations.md'],
    ['HTMLParser.ts', 'html-parser.ts']
  ])('slugs %s as %s', (name, expected) => {
    expect(kebabName(name)).toBe(expected)
  })

  test('every listed brand stays one word, alone or ahead of another word', () => {
    for (const brand of CAMEL_CASE_BRANDS) {
      expect(kebabName(`${brand}.md`)).toBe(`${brand.toLowerCase()}.md`)
      expect(kebabName(`${brand}Notes.md`)).toBe(`${brand.toLowerCase()}-notes.md`)
    }
  })

  test('a word that merely contains a brand is split as any camel case is', () => {
    expect(kebabName('MyGitHubbed.md')).toBe('my-git-hubbed.md')
  })
})

describe('kebab-case folder names', () => {
  test.each([
    ['Engineering Practice', 'engineering-practice'],
    ['Photography', 'photography'],
    ['GraphRepresentations', 'graph-representations'],
    ['Beyond 6G', 'beyond-6g'],
    ['GitHub Notes', 'github-notes'],
    ['v1.2 Archive', 'v1-2-archive'],
    ['already-kebab', 'already-kebab'],
    ['_private Area', '_private Area'],
    ['.Hidden Dir', '.Hidden Dir'],
    ['Formula', 'Formula'],
    ['Thing.xcassets', 'Thing.xcassets'],
    ['KI-TOOL-KI-CLI-215', 'KI-TOOL-KI-CLI-215'],
    ['20261204T101500Z', '20261204T101500Z'],
    ['+', '+'],
    ['---', '---']
  ])('names %s as %s', (name, expected) => {
    expect(kebabFolderName(name)).toBe(expected)
  })
})
