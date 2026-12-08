import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { resolveLink } from './links.ts'
import { indexVault } from './vault.ts'

const folder = async (files: readonly string[]): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'ki-links-'))
  for (const file of files) {
    await mkdir(join(root, file, '..'), { recursive: true })
    await writeFile(join(root, file), 'x\n')
  }
  return root
}

const REPOSITORY = 'https://github.com/knowledgeislands/example'
const blob = (ref: string, path: string): string => `${REPOSITORY}/blob/${ref}/${path}`

describe('relative links', () => {
  test('follow the old path while it is the only file', async () => {
    const root = await folder(['docs/Working Note.md'])
    const result = await resolveLink(root, { form: 'relative', source: 'docs/a.md', target: 'Working%20Note.md#top' })
    expect(result).toEqual({ kind: 'resolved', path: 'docs/Working Note.md' })
    await rm(root, { recursive: true })
  })

  test('warn with the corrected link when only the kebab-case name exists', async () => {
    const root = await folder(['docs/working-note.md'])
    const result = await resolveLink(root, { form: 'relative', source: 'docs/a.md', target: './Working Note.md' })
    expect(result).toEqual({
      kind: 'resolved',
      path: 'docs/working-note.md',
      warning: {
        message: './Working Note.md names a file now called working-note.md; use ./working-note.md',
        fix: './working-note.md'
      }
    })
    const encoded = await resolveLink(root, { form: 'relative', source: 'docs/a.md', target: 'Working%20Note.md' })
    expect(encoded).toMatchObject({ warning: { fix: 'working-note.md' } })
    await rm(root, { recursive: true })
  })

  test('are ambiguous when both forms exist, and missing when neither does', async () => {
    const root = await folder(['Working Note.md', 'working-note.md'])
    expect(await resolveLink(root, { form: 'relative', source: 'a.md', target: 'Working Note.md' })).toEqual({
      kind: 'ambiguous',
      candidates: ['working-note.md', 'Working Note.md']
    })
    expect(await resolveLink(root, { form: 'relative', source: 'a.md', target: 'absent.md' })).toEqual({
      kind: 'missing'
    })
    await rm(root, { recursive: true })
  })

  test('leave external, absolute, fragment-only and outside links alone', async () => {
    const root = await folder(['a.md'])
    for (const target of ['https://example.com/x.md', '/abs.md', '#heading', 'mailto:a@b.c'])
      expect(await resolveLink(root, { form: 'relative', source: 'a.md', target })).toEqual({ kind: 'foreign' })
    expect(await resolveLink(root, { form: 'relative', source: 'a.md', target: '../a.md' })).toEqual({
      kind: 'missing'
    })
    expect(await resolveLink(root, { form: 'relative', source: 'a.md', target: '%E0%A4%A.md' })).toEqual({
      kind: 'missing'
    })
    await rm(root, { recursive: true })
  })
})

describe('wiki-links', () => {
  test('name the old title, the old path and the kebab-case name as one target', async () => {
    const old = await folder(['notes/Working note.md'])
    for (const target of ['Working note', 'notes/Working note', 'Working note.md'])
      expect(await resolveLink(old, { form: 'wiki', source: 'a.md', target })).toEqual({
        kind: 'resolved',
        path: 'notes/Working note.md'
      })
    await rm(old, { recursive: true })
    const kebab = await folder(['notes/working-note.md'])
    expect(await resolveLink(kebab, { form: 'wiki', source: 'a.md', target: 'Working note' })).toEqual({
      kind: 'resolved',
      path: 'notes/working-note.md',
      warning: {
        message: '[[Working note]] names a note now called working-note.md; use [[working-note]]',
        fix: '[[working-note]]'
      }
    })
    expect(await resolveLink(kebab, { form: 'wiki', source: 'a.md', target: 'notes/Working note.md' })).toMatchObject({
      warning: { fix: '[[notes/working-note.md]]' }
    })
    expect(await resolveLink(kebab, { form: 'wiki', source: 'a.md', target: 'working-note' })).toEqual({
      kind: 'resolved',
      path: 'notes/working-note.md'
    })
    await rm(kebab, { recursive: true })
  })

  test('read a target that is not valid percent-encoding as written', async () => {
    const root = await folder(['100.md'])
    expect(await resolveLink(root, { form: 'wiki', source: 'a.md', target: '100%' })).toMatchObject({
      path: '100.md',
      warning: { fix: '[[100]]' }
    })
    await rm(root, { recursive: true })
  })

  test('are ambiguous with both forms, and missing with neither, using a held index', async () => {
    const root = await folder(['notes/Working note.md', 'notes/working-note.md', 'a/Leaf One.md', 'b/leaf-one.md'])
    const vault = await indexVault(root)
    expect(await resolveLink(root, { form: 'wiki', source: 'a.md', target: 'notes/Working note' }, vault)).toEqual({
      kind: 'ambiguous',
      candidates: ['notes/Working note.md', 'notes/working-note.md']
    })
    expect(await resolveLink(root, { form: 'wiki', source: 'a.md', target: 'Leaf One' }, vault)).toMatchObject({
      kind: 'ambiguous'
    })
    expect(await resolveLink(root, { form: 'wiki', source: 'a.md', target: 'nothing' })).toEqual({ kind: 'missing' })
    await rm(root, { recursive: true })
  })
})

describe('ki-inputs and ki-outputs paths', () => {
  test('follow from beside the document, else from the root, across a rename', async () => {
    const root = await folder(['work/x/old thing.md', 'work/x/y/new-file.md', 'top/Spec Doc.md'])
    for (const form of ['input', 'output'] as const) {
      expect(await resolveLink(root, { form, source: 'work/x/y/doc.md', target: '../old thing.md' })).toEqual({
        kind: 'resolved',
        path: 'work/x/old thing.md'
      })
      expect(await resolveLink(root, { form, source: 'work/x/y/doc.md', target: 'new-file.md' })).toEqual({
        kind: 'resolved',
        path: 'work/x/y/new-file.md'
      })
      expect(await resolveLink(root, { form, source: 'work/x/y/doc.md', target: 'top/Spec Doc.md' })).toEqual({
        kind: 'resolved',
        path: 'top/Spec Doc.md'
      })
      expect(await resolveLink(root, { form, source: 'work/x/y/doc.md', target: 'nowhere.md' })).toEqual({
        kind: 'missing'
      })
    }
    await rm(root, { recursive: true })
  })

  test('warn with the fix for a renamed file, and report both forms as ambiguous', async () => {
    const root = await folder(['work/spec-doc.md', 'work/Both Forms.md', 'work/both-forms.md'])
    expect(await resolveLink(root, { form: 'input', source: 'work/doc.md', target: 'Spec Doc.md' })).toMatchObject({
      path: 'work/spec-doc.md',
      warning: { fix: 'spec-doc.md' }
    })
    expect(await resolveLink(root, { form: 'output', source: 'work/doc.md', target: 'Both Forms.md' })).toEqual({
      kind: 'ambiguous',
      candidates: ['work/both-forms.md', 'work/Both Forms.md']
    })
    await rm(root, { recursive: true })
  })
})

describe('main blob links to the same repository', () => {
  test('follow the old path, and warn with the corrected URL once only the kebab-case name exists', async () => {
    const root = await folder(['docs/Old Name.md', 'docs/new-name.md'])
    expect(
      await resolveLink(root, { form: 'blob', repository: REPOSITORY, target: blob('main', 'docs/Old%20Name.md') })
    ).toEqual({
      kind: 'resolved',
      path: 'docs/Old Name.md'
    })
    const result = await resolveLink(root, {
      form: 'blob',
      repository: REPOSITORY.toUpperCase().replace('HTTPS', 'https').replace('GITHUB.COM', 'github.com'),
      target: blob('HEAD', 'docs/New%20Name.md#top')
    })
    expect(result).toEqual({
      kind: 'resolved',
      path: 'docs/new-name.md',
      warning: {
        message: `${blob('HEAD', 'docs/New%20Name.md#top')} names a file now called new-name.md; use ${blob('HEAD', 'docs/new-name.md#top')}`,
        fix: blob('HEAD', 'docs/new-name.md#top')
      }
    })
    await rm(root, { recursive: true })
  })

  test('are ambiguous with both forms, missing with neither, and leave other links alone', async () => {
    const root = await folder(['Both Forms.md', 'both-forms.md'])
    const link = (target: string, repository = REPOSITORY) => resolveLink(root, { form: 'blob', repository, target })
    expect(await link(blob('main', 'Both%20Forms.md'))).toEqual({
      kind: 'ambiguous',
      candidates: ['both-forms.md', 'Both Forms.md']
    })
    expect(await link(blob('main', 'gone.md'))).toEqual({ kind: 'missing' })
    expect(await link(blob('main', '%E0%A4%A.md'))).toEqual({ kind: 'missing' })
    expect(await link(blob('main', '../x.md'))).toEqual({ kind: 'missing' })
    expect(await link(blob('v1.0', 'x.md'))).toEqual({ kind: 'foreign' })
    expect(await link('https://github.com/other/place/blob/main/x.md')).toEqual({ kind: 'foreign' })
    expect(await link('https://example.com/x.md')).toEqual({ kind: 'foreign' })
    await rm(root, { recursive: true })
  })

  test('stay valid when pinned to a commit, whatever the tree holds now', async () => {
    const root = await folder(['unrelated.md'])
    const target = blob('3c1ac899914aafad58ff86fda982f9bd446d1126', 'docs/Gone.md')
    expect(await resolveLink(root, { form: 'blob', repository: REPOSITORY, target })).toEqual({ kind: 'pinned' })
    expect(await resolveLink(root, { form: 'blob', repository: REPOSITORY, target: blob('3c1ac89', 'x.md') })).toEqual({
      kind: 'pinned'
    })
    await rm(root, { recursive: true })
  })
})
