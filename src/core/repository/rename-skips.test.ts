import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tempDir } from '../../tests/temp-dir.ts'
import { readDeclaration, skipRules } from './rename-skips.ts'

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
