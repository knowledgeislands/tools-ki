import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { sandbox } from '../_cli_helper.ts'

// ki's whole retired-skill list in its declared order, written out here so the contract is checked
// against the public promise rather than the module that holds it.
const retired = [
  { skill: 'ki-repo-project', successor: 'ki-repo' },
  { skill: 'ki-repo-homebrew-tap', successor: 'ki-repo-tools' },
  { skill: 'ki-repo-specifications', successor: 'ki-repo' },
  { skill: 'ki-repo-kb-activities', successor: 'ki-repo-kb' },
  { skill: 'ki-repo-kb-live-artifacts', successor: 'ki-repo-kb' },
  { skill: 'ki-repo-kb-principal', successor: 'ki-repo-kb' },
  { skill: 'ki-repo-kb-streams', successor: 'ki-repo-kb' },
  { skill: 'ki-trades', successor: null },
  { skill: 'ki-env-binding-claude', successor: 'ki-env-binding' },
  { skill: 'ki-env-binding-chatgpt', successor: 'ki-env-binding' },
  { skill: 'ki-env-binding-chezmoi', successor: 'ki-repo-dotfiles-chezmoi' },
  { skill: 'ki-env-housekeeping-claude', successor: 'ki-env-housekeeping' },
  { skill: 'ki-env-housekeeping-chatgpt', successor: 'ki-env-housekeeping' },
  { skill: 'ki-env-tokenomics-claude', successor: 'ki-env-tokenomics' },
  { skill: 'ki-env-tokenomics-chatgpt', successor: 'ki-env-tokenomics' },
  { skill: 'ki-subagents-claude', successor: 'ki-subagents' },
  { skill: 'ki-subagents-chatgpt', successor: 'ki-subagents' },
  { skill: 'ki-acquire-chatgpt', successor: 'ki-acquire' },
  { skill: 'ki-acquire-granola', successor: 'ki-acquire' },
  { skill: 'ki-work-linear', successor: 'ki-work' },
  { skill: 'ki-work-recurring', successor: 'ki-work' },
  { skill: 'ki-repo-website-app', successor: 'ki-repo-website' },
  { skill: 'ki-repo-website-content', successor: 'ki-repo-website' },
  { skill: 'ki-repo-website-interactive', successor: 'ki-repo-website' },
  { skill: 'ki-design-inspiration', successor: 'ki-design' }
]

describe('[ki skill retired]', () => {
  test('prints the whole retired-skill list as JSON in its declared order', async () => {
    const box = await sandbox()
    const result = await box.run('ki skill retired --format json')
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    expect(JSON.parse(result.stdout)).toEqual(retired)
  })

  test('prints one aligned line per retired skill by default', async () => {
    const box = await sandbox()
    const result = await box.run('ki skill retired')
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    const lines = result.stdout.split('\n')
    expect(lines.pop()).toBe('')
    expect(lines).toHaveLength(retired.length)
    expect(lines[0]).toBe('ki-repo-project              -> ki-repo')
    expect(lines[7]).toBe('ki-trades                    (no successor)')
    expect(lines[24]).toBe('ki-design-inspiration        -> ki-design')
    expect(await box.run('ki skill retired --format text')).toEqual(result)
  })

  test('works outside any repository and without reading configuration or installed backpacks', async () => {
    const box = await sandbox()
    // A malformed MCP binding stops ordinary commands, and an unmigrated harness folder is moved by them.
    await box.config.write('ki/config.toml', 'schema = 1\n\n[mcp]\ninventory = "relative.yaml"\n')
    await box.data.mkdir('ki/harnesses')
    box.cd('..')
    const result = await box.run('ki skill retired --format json')
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    expect(JSON.parse(result.stdout)).toEqual(retired)
    expect((await lstat(join(box.data.path, 'ki/harnesses'))).isDirectory()).toBe(true)
    expect((await box.run('ki skill add ki-example')).output).toContain('mcp inventory must be an absolute path')
  })

  test('refuses an unknown format as a usage error', async () => {
    const box = await sandbox()
    const result = await box.run('ki skill retired --format yaml')
    expect(result.exitCode).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toBe('ki: error: skill retired --format must be text or json\n')
  })
})
