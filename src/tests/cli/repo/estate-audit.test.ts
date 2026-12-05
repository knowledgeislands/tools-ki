import { readdir, readFile } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { sandbox } from '../_cli_helper.ts'
import { capitalConfiguration, home, memberConfiguration } from '../_territory_helper.ts'

const CAPITAL = home('example/capital')

/** A registered estate: two sound repositories and three that cannot be audited, one for each way. */
const estate = async (options: { readonly sound?: boolean } = {}) => {
  const box = await sandbox()
  await box.setupExampleBackpack({
    name: 'ki-repo',
    rubric: `export default { contract: 1, name: 'ki-repo', concern: 'Estate fixture', families: [], createSession: async () => ({ subjects: [], proposal: () => ({ writes: [] }) }) }`
  })
  await box.home.mkdir('.agents')
  await box.config.write(
    'ki/config.toml',
    'schema = 1\n[agents]\nids = ["chatgpt-codex"]\n[backpacks]\nids = ["example/backpack"]\n[skills]\n'
  )
  const paths = {
    capital: await box.project.mkdir('capital'),
    member: await box.project.mkdir('member'),
    bare: await box.project.mkdir('bare'),
    stale: await box.project.mkdir('stale'),
    gone: `${box.project.path}/gone`
  }
  await box.project.write('capital/.ki.toml', capitalConfiguration({ members: [CAPITAL, home('example/member')] }))
  await box.project.write('member/.ki.toml', memberConfiguration('example/member'))
  await box.project.write('stale/.ki.toml', memberConfiguration('example/renamed'))
  const entries = [
    ['capital', 'example/capital', paths.capital],
    ['member', 'example/member', paths.member],
    ['bare', 'example/bare', paths.bare],
    ['stale', 'example/stale', paths.stale],
    ['gone', 'example/gone', paths.gone]
  ].filter(([key]) => options.sound !== false || key === 'bare' || key === 'stale' || key === 'gone')
  const registry = `schema = 1\n${entries
    .map(
      ([key, identity, path]) => `[repositories.${key}]\nrepository = "${home(identity as string)}"\npath = "${path}"\n`
    )
    .join('')}`
  await box.state.write('ki/registry.toml', registry)
  return { box, paths, registry }
}
const tree = async (directory: string): Promise<readonly string[]> => (await readdir(directory)).sort()

describe('ki repo audit --estate with repositories that cannot be audited', () => {
  test('records each as a FAIL finding, audits the rest and exits non-zero', async () => {
    const { box, paths, registry } = await estate()
    const result = await box.run(['ki', 'repo', 'audit', '--estate'])
    expect(result.exitCode, result.output).toBe(1)
    const out = result.stdout
    expect(out.match(/\(REPO-SEL-1\)/g)).toHaveLength(3)
    expect(out).toContain(`${paths.bare}/.ki.toml is absent; run ki repo init there, or ki registry remove bare`)
    expect(out).toContain(
      `member ${home('example/stale')} was renamed: stale at ${paths.stale} goes by ${home('example/renamed')}`
    )
    expect(out).toContain(`member ${home('example/gone')} has no checkout at ${paths.gone}`)
    expect(out).toContain('not audited:')
    // The sound repositories were audited, and the run completed over all five.
    expect(out).toContain('summary: KI REPO AUDIT on capital PASS')
    expect(out).toContain('summary: KI REPO AUDIT on member PASS')
    expect(out).toContain('KI REPO AUDIT · MULTI-REPOSITORY SUMMARY')
    expect(out).toContain('totals: PASS=2 WARN=0 FAIL=3')
    // Reporting wrote nothing: not the registry, nor a declaration in the bare or the stale checkout.
    expect(await readFile(`${box.state.path}/ki/registry.toml`, 'utf8')).toBe(registry)
    expect(await tree(paths.bare)).toEqual([])
    expect(await readFile(`${paths.stale}/.ki.toml`, 'utf8')).toBe(memberConfiguration('example/renamed'))
  })

  test('renders concisely, and keeps the failing frame under KI_QUIET', async () => {
    const { box, paths } = await estate()
    const concise = await box.run(['ki', 'repo', 'audit', '--estate', '--concise'])
    expect(concise.exitCode).toBe(1)
    expect(concise.stdout).toContain('summary: KI REPO AUDIT on bare PASS=0 WARN=0 FAIL=1')
    expect(concise.stdout).not.toContain('REPO-SEL-1')
    box.setEnv({ KI_QUIET: '1' })
    const quiet = await box.run(['ki', 'repo', 'audit', '--estate'])
    expect(quiet.exitCode).toBe(1)
    expect(quiet.stdout).toContain(`${paths.bare}/.ki.toml is absent`)
    expect(quiet.stdout).toContain('(REPO-SEL-1)')
  })

  test('still completes when no registered repository can be audited', async () => {
    const { box } = await estate({ sound: false })
    const result = await box.run(['ki', 'repo', 'audit', '--estate'])
    expect(result.exitCode, result.output).toBe(1)
    expect(result.stdout.match(/\(REPO-SEL-1\)/g)).toHaveLength(3)
  })

  test('keeps the abort for a single repository and for every operation that acts', async () => {
    const { box, paths, registry } = await estate()
    const single = await box.run(['ki', 'repo', 'audit', '--repo', paths.bare])
    expect(single.exitCode).toBe(2)
    expect(single.output).not.toContain('REPO-SEL-1')
    for (const operation of ['conform', 'educate']) {
      const refused = await box.run(['ki', 'repo', operation, '--estate'])
      expect(refused.exitCode, refused.output).toBe(2)
      expect(refused.output).toContain(`${paths.bare}/.ki.toml is absent`)
      expect(refused.stdout).not.toMatch(/write|activate|run /)
    }
    expect(await readFile(`${box.state.path}/ki/registry.toml`, 'utf8')).toBe(registry)
    expect(await tree(paths.bare)).toEqual([])
  })
})
