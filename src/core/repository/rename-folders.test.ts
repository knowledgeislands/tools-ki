import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tempDir } from '../../tests/temp-dir.ts'
import {
  besideSource,
  pathMapper,
  planFolderRenames,
  retargetBlob,
  retargetPath,
  trackedFolders
} from './rename-folders.ts'
import type { SkipRules } from './rename-skips.ts'

const rules: SkipRules = { chezmoi: false, codeTrees: ['src'], graphs: [], chatExports: [] }

const treeOf = async (paths: readonly string[]): Promise<string> => {
  const root = tempDir('ki-rename-folders-')
  for (const path of paths) {
    await mkdir(join(root, dirname(path)), { recursive: true })
    await writeFile(join(root, path), '')
  }
  return root
}

const plan = async (paths: readonly string[], skip: readonly string[] = []) => {
  const root = await treeOf(paths)
  return planFolderRenames(root, trackedFolders(paths), rules, skip, () => false)
}

describe('planning folder renames', () => {
  test('lists each folder with its ancestors and never the root', () => {
    expect(trackedFolders(['a.md', 'b/c.md', 'b/d/e.md'])).toEqual(['b', 'b/d'])
  })

  test('plans nested folders deepest first, each path against its renamed parents', async () => {
    const { folderRenames, refusals } = await plan(['Top Dir/Mid Dir/Leaf Dir/n.md', 'Top Dir/Other.md', 'fine/n.md'])
    expect(refusals).toEqual([])
    expect(folderRenames).toEqual([
      { from: 'Top Dir/Mid Dir/Leaf Dir', to: 'top-dir/mid-dir/leaf-dir', caseOnly: false },
      { from: 'Top Dir/Mid Dir', to: 'top-dir/mid-dir', caseOnly: false },
      { from: 'Top Dir', to: 'top-dir', caseOnly: false }
    ])
  })

  test('marks a rename that changes only case', async () => {
    const { folderRenames } = await plan(['Photography/a.md'])
    expect(folderRenames).toEqual([{ from: 'Photography', to: 'photography', caseOnly: true }])
  })

  test('refuses a name another folder already holds or another new name takes, merging nothing', async () => {
    const { folderRenames, refusals } = await plan([
      'A B/x.md',
      'A-B/y.md',
      'one/Two Words/q.md',
      'one/two-words/r.md',
      'Clear Name/z.md'
    ])
    expect(folderRenames.map((folder) => folder.from)).toEqual(['A B', 'Clear Name'])
    expect(refusals).toEqual([
      'A-B/ and A B/ would both become a-b/',
      'one/Two Words/ cannot become one/two-words/: the target exists'
    ])
  })

  test('refuses a name an untracked entry holds on disk', async () => {
    const paths = ['Some Dir/x.md']
    const root = await treeOf([...paths, 'some-dir/untracked.md'])
    const { folderRenames, refusals } = await planFolderRenames(root, trackedFolders(paths), rules, [], () => false)
    expect(folderRenames).toEqual([])
    expect(refusals).toEqual(['Some Dir/ cannot become some-dir/: the target exists'])
  })

  test('plans a child by the parent that stays where its own rename was refused', async () => {
    const { folderRenames } = await plan(['A-B/Sub Dir/x.md', 'A B/y.md'])
    expect(folderRenames.find((folder) => folder.from === 'A-B/Sub Dir')?.to).toBe('A-B/sub-dir')
  })

  test('leaves out what --skip names, a folder holding it and the exempt', async () => {
    const root = await treeOf(['Skip Me/Inner Dir/x.md', 'Keep Going/y.md', 'src/Code Dir/z.ts', 'Sub/in sources/w.md'])
    const { folderRenames, skipped, exempt } = await planFolderRenames(
      root,
      trackedFolders(['Skip Me/Inner Dir/x.md', 'Keep Going/y.md', 'src/Code Dir/z.ts', 'Sub/in sources/w.md']),
      rules,
      ['Skip Me'],
      (folder) => folder.endsWith('in sources')
    )
    expect(skipped).toEqual(['Skip Me/', 'Skip Me/Inner Dir/'])
    // An exemption that holds back a rename the rule asks for is reported with its reason; a kebab name never is.
    expect(exempt).toEqual([{ path: 'src/Code Dir/', reason: 'code source tree' }])
    expect(folderRenames.map((folder) => folder.from)).toEqual(['Keep Going', 'Sub'])
  })
})

describe('mapping paths through folder renames', () => {
  const folders = [
    { from: 'A B/C D', to: 'a-b/c-d', caseOnly: false },
    { from: 'A B', to: 'a-b', caseOnly: false }
  ]
  const mapper = pathMapper(folders, new Map([['A B/C D/Note One.md', 'A B/C D/note-one.md']]))

  test('maps a file by its folders and its own rename', () => {
    expect(mapper.finalPath('A B/C D/Note One.md')).toBe('a-b/c-d/note-one.md')
    expect(mapper.finalPath('A B/C D/plain.md')).toBe('a-b/c-d/plain.md')
    expect(mapper.finalPath('A B/Other/plain.md')).toBe('a-b/Other/plain.md')
    expect(mapper.finalPath('A B/top.md')).toBe('a-b/top.md')
    expect(mapper.finalPath('elsewhere/top.md')).toBe('elsewhere/top.md')
    expect(mapper.finalPath('root.md')).toBe('root.md')
  })
})

describe('writing a link to a moved file', () => {
  test('keeps the folders as written where only the name changes', () => {
    expect(
      retargetPath({
        written: './My%20Notes.md',
        resolved: 'd/My Notes.md',
        to: 'd/my-notes.md',
        source: 'd/i.md',
        sourceAfter: 'd/i.md'
      })
    ).toBe('./my-notes.md')
  })

  test('writes a link anew when its target, its source or both move', () => {
    const base = {
      written: '../Photography/Lens%20Notes.md',
      resolved: 'p/Photography/Lens Notes.md',
      to: 'p/photography/lens-notes.md'
    }
    expect(retargetPath({ ...base, source: 'p/Eng Practice/n.md', sourceAfter: 'p/eng-practice/n.md' })).toBe(
      '../photography/lens-notes.md'
    )
    expect(
      retargetPath({ written: '../x.md', resolved: 'x.md', to: 'x.md', source: 'A B/n.md', sourceAfter: 'a-b/n.md' })
    ).toBe('../x.md')
    expect(
      retargetPath({
        written: '../../x.md',
        resolved: 'x.md',
        to: 'x.md',
        source: 'A/B C/n.md',
        sourceAfter: 'a/b-c/n.md'
      })
    ).toBe('../../x.md')
    expect(
      retargetPath({
        written: '../x.md',
        resolved: 'T/x.md',
        to: 't/x.md',
        source: 'A B/n.md',
        sourceAfter: 'a-b/n.md'
      })
    ).toBe('../t/x.md')
  })

  test('writes a root path from the root, and a leading ./ and percent-encoding as they were', () => {
    expect(
      retargetPath({
        written: 'pillars/My%20Dir/a.md',
        resolved: 'pillars/My Dir/a.md',
        to: 'pillars/my-dir/a.md',
        source: 'i.md',
        sourceAfter: 'i.md',
        fromRoot: true
      })
    ).toBe('pillars/my-dir/a.md')
    expect(
      retargetPath({
        written: './Sub%20Dir/a.md',
        resolved: 'p/Sub Dir/a.md',
        to: 'p/sub-dir/a.md',
        source: 'p/i.md',
        sourceAfter: 'p/i.md'
      })
    ).toBe('./sub-dir/a.md')
  })

  test('tells a path read from beside its source from one read from the root', () => {
    expect(besideSource('Plan.md', 'docs/i.md', 'docs/plan.md')).toBe(true)
    expect(besideSource('docs/Plan.md', 'docs/i.md', 'docs/plan.md')).toBe(false)
  })

  test('rewrites the path of a blob link, plain where it was plain', () => {
    expect(retargetBlob('https://github.com/o/r/blob/main/Dir/Note.md', 'Dir/Note.md', 'dir/Note.md')).toBe(
      'https://github.com/o/r/blob/main/dir/Note.md'
    )
  })

  test('rewrites the path of a blob link, encoded as it was', () => {
    const blob = 'https://github.com/o/r/blob/main/Dir%20One/Note.md'
    expect(retargetBlob(blob, 'Dir One/Note.md', 'dir-one/Note.md')).toBe(
      'https://github.com/o/r/blob/main/dir-one/Note.md'
    )
    expect(retargetBlob(blob, 'Dir One/Note.md', 'Dir One/note.md')).toBe(
      'https://github.com/o/r/blob/main/Dir%20One/note.md'
    )
  })

  test('plans a tracked folder missing from the working tree, whose listing reads as empty', async () => {
    const root = tempDir('ki-rename-folders-')
    const { folderRenames, refusals } = await planFolderRenames(
      root,
      ['Gone Dir', 'Gone Dir/Sub Dir'],
      rules,
      [],
      () => false
    )
    expect(refusals).toEqual([])
    expect(folderRenames.map((folder) => folder.to)).toEqual(['gone-dir/sub-dir', 'gone-dir'])
  })
})
