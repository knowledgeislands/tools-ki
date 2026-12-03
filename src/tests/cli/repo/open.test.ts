import { realpath, symlink } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { sandbox } from '../_cli_helper.ts'

const repositoryConfiguration = (identity: string, sources = false, legacy = false): string =>
  `[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-${sources ? 'kb' : 'project'}]\n\n[skills.ki-repo]\nprimary_shape = "ki-repo-${sources ? 'kb' : 'project'}"\nrepository = ${JSON.stringify(identity)}${
    sources
      ? `\nrepo_type = "kb"\nstore_roles = ${JSON.stringify(['notes', 'sources', ...(legacy ? ['legacy'] : [])])}`
      : '\nrepo_type = "project"'
  }\n`

const localRegistry = (
  entries: readonly {
    readonly key: string
    readonly repository: string
    readonly path: string
    readonly sources?: string
    readonly legacy?: string
    readonly absent?: readonly string[]
  }[]
): string =>
  [
    'schema = 1',
    ...(entries.length ? [] : ['repositories = {}']),
    ...entries.flatMap((entry) => [
      '',
      `[repositories.${JSON.stringify(entry.key)}]`,
      `repository = ${JSON.stringify(entry.repository)}`,
      `path = ${JSON.stringify(entry.path)}`,
      ...(entry.absent ? [`absent_stores = ${JSON.stringify(entry.absent)}`] : []),
      ...(entry.sources || entry.legacy
        ? [
            '',
            `[repositories.${JSON.stringify(entry.key)}.stores]`,
            ...(entry.sources ? [`sources = ${JSON.stringify(entry.sources)}`] : []),
            ...(entry.legacy ? [`legacy = ${JSON.stringify(entry.legacy)}`] : [])
          ]
        : [])
    ]),
    ''
  ].join('\n')

describe('[ki repo open]', () => {
  test('opens notes followed by every declared registered external store by default', async () => {
    const box = await sandbox()
    const notes = await realpath(box.project.path)
    const sources = await box.root.mkdir('sources')
    const legacy = await box.root.mkdir('legacy')
    await box.project.write('.ki.toml', repositoryConfiguration('https://github.com/example/knowledge', true, true))
    await box.state.write(
      'ki/registry.toml',
      localRegistry([
        { key: 'knowledge', repository: 'https://github.com/example/knowledge', path: notes, sources, legacy }
      ])
    )
    const calls: string[] = []
    box.setRunner(async (command, arguments_) => {
      calls.push(`${command} ${arguments_.join(' ')}`)
      return { exitCode: 0, output: '' }
    })

    expect(await box.run('ki repo open --target zed')).toEqual({
      exitCode: 0,
      output: 'ki repo open --target zed: opened 1 repositories\n'
    })
    expect(calls).toEqual(['zed -n', `zed -e ${notes}`, `zed -e ${sources}`, `zed -e ${legacy}`])
  })

  test('opens a host with a shared store at its root alone, without a warning or a store lookup', async () => {
    const box = await sandbox()
    const notes = await realpath(box.project.path)
    await box.project.write(
      '.ki.toml',
      repositoryConfiguration('https://github.com/example/knowledge', true).replace(
        '["notes","sources"]',
        '["notes","shared"]'
      )
    )
    const calls: string[] = []
    box.setRunner(async (command, arguments_) => {
      calls.push(`${command} ${arguments_.join(' ')}`)
      return { exitCode: 0, output: '' }
    })

    // The host's own links reach the shared store, so only the host root opens and no registry is read.
    expect(await box.run('ki repo open --target zed')).toEqual({
      exitCode: 0,
      output: 'ki repo open --target zed: opened 1 repositories\n'
    })
    expect(calls).toEqual(['zed -n', `zed -e ${notes}`])
    await expect(box.state.read('ki/registry.toml')).rejects.toThrow()
  })

  test('opens only canonical notes roots with --no-stores and warns about an unbound store otherwise', async () => {
    const box = await sandbox()
    const notes = await realpath(box.project.path)
    await box.project.write('.ki.toml', repositoryConfiguration('https://github.com/example/knowledge', true))
    const calls: string[] = []
    box.setRunner(async (command, arguments_) => {
      calls.push(`${command} ${arguments_.join(' ')}`)
      return { exitCode: 0, output: '' }
    })

    expect(await box.run('ki repo open --target vscode --no-stores')).toEqual({
      exitCode: 0,
      output: 'ki repo open --target vscode: opened 1 repositories\n'
    })
    expect(calls).toEqual([`code --new-window ${notes}`])
    const unbound = await box.run('ki repo open --target vscode')
    expect(unbound.exitCode).toBe(0)
    expect(unbound.stderr).toBe(
      `ki: warning: repository ${notes} opens without its sources store, unavailable on this host (not bound); fix: ki repo --repo ${notes} store bind sources <absolute-path> --write, or ki repo --repo ${notes} store absent sources --write\n`
    )
    expect(calls).toEqual([`code --new-window ${notes}`, `code --new-window ${notes}`])
  })

  test('opens a Knowledge Base with a missing store and one with an absent store, warning only for the missing one', async () => {
    const box = await sandbox()
    const first = await realpath(box.project.path)
    const second = await box.root.mkdir('second')
    const secondSources = await box.home.mkdir('Library/CloudStorage/OneDrive-Personal/sources-second')
    await box.project.write('.ki.toml', repositoryConfiguration('https://github.com/example/first', true))
    await box.root.write('second/.ki.toml', repositoryConfiguration('https://github.com/example/second', true))
    await box.state.write(
      'ki/registry.toml',
      localRegistry([
        { key: 'second', repository: 'https://github.com/example/second', path: second },
        { key: 'project', repository: 'https://github.com/example/first', path: first, absent: ['sources'] }
      ])
    )
    const calls: string[] = []
    box.setRunner(async (command, arguments_) => {
      calls.push(`${command} ${arguments_.join(' ')}`)
      return { exitCode: 0, output: '' }
    })

    const opened = await box.run(['ki', 'repo', '--repo', first, '--repo', second, 'open', '--target', 'vscode'])

    expect(opened.exitCode).toBe(0)
    expect(opened.stdout).toBe('ki repo open --target vscode: opened 2 repositories\n')
    expect(opened.stderr).toBe(
      `ki: warning: repository ${second} opens without its sources store, unavailable on this host (not bound); fix: ki repo --repo ${second} store bind sources ${secondSources} --write, or ki repo --repo ${second} store absent sources --write\n`
    )
    expect(calls).toEqual([`code --new-window ${first} ${second}`])
  })

  test('opens repository roots in Delta without local stores and rejects an explicit store request', async () => {
    const box = await sandbox()
    const notes = await realpath(box.project.path)
    await box.project.write('.ki.toml', repositoryConfiguration('https://github.com/example/knowledge', true))
    const calls: string[] = []
    box.setRunner(async (command, arguments_) => {
      calls.push(`${command} ${arguments_.join(' ')}`)
      return { exitCode: 0, output: '' }
    })

    expect(await box.run('ki repo open --target delta')).toEqual({
      exitCode: 0,
      output: 'ki repo open --target delta: opened 1 repositories\n'
    })
    expect(calls).toEqual([`delta open ${notes}`])
    expect(await box.run('ki repo open --target delta --stores')).toEqual({
      exitCode: 2,
      output: 'ki: error: ki repo open --target delta accepts repository roots only; omit --stores\n'
    })
    expect(calls).toHaveLength(1)
  })

  test('preserves notes-then-sources ordering across selected repositories and skips unsafe source bindings', async () => {
    const box = await sandbox()
    const first = await realpath(box.project.path)
    const second = await box.root.mkdir('second')
    const firstSources = await box.root.mkdir('first-sources')
    const secondSources = await box.root.mkdir('second-sources')
    await box.project.write('.ki.toml', repositoryConfiguration('https://github.com/example/first', true))
    await box.root.write('second/.ki.toml', repositoryConfiguration('https://github.com/example/second', true))
    await box.state.write(
      'ki/registry.toml',
      localRegistry([
        { key: 'second', repository: 'https://github.com/example/second', path: second, sources: secondSources },
        { key: 'project', repository: 'https://github.com/example/first', path: first, sources: firstSources }
      ])
    )
    const calls: string[] = []
    box.setRunner(async (command, arguments_) => {
      calls.push(`${command} ${arguments_.join(' ')}`)
      return { exitCode: 0, output: '' }
    })

    expect(
      await box.run(['ki', 'repo', '--repo', first, '--repo', second, 'open', '--target', 'vscode', '--stores'])
    ).toEqual({ exitCode: 0, output: 'ki repo open --target vscode: opened 2 repositories\n' })
    expect(calls).toEqual([`code --new-window ${first} ${firstSources} ${second} ${secondSources}`])
    await symlink(secondSources, `${box.root.path}/linked-sources`)
    await box.state.write(
      'ki/registry.toml',
      localRegistry([
        {
          key: 'second',
          repository: 'https://github.com/example/second',
          path: second,
          sources: `${box.root.path}/linked-sources`
        },
        { key: 'project', repository: 'https://github.com/example/first', path: first, sources: firstSources }
      ])
    )
    const linked = await box.run(['ki', 'repo', '--repo', second, 'open', '--target', 'vscode'])
    expect(linked.exitCode).toBe(0)
    expect(linked.stderr).toContain(
      `opens without its sources store, unavailable on this host (sources store must be an existing direct directory); fix: ki repo --repo ${second} store bind sources`
    )
    expect(calls.at(-1)).toBe(`code --new-window ${second}`)
  })

  test('rejects conflicting store switches and unsupported targets', async () => {
    const box = await sandbox()
    await box.project.write('.ki.toml', repositoryConfiguration('https://github.com/example/project'))

    const invalidTarget = await box.run('ki repo open --target terminal')
    expect(invalidTarget.exitCode).toBe(2)
    expect(invalidTarget.output).toContain('Allowed choices are zed, vscode, delta.')
    expect(await box.run('ki repo open --target zed --stores --no-stores')).toEqual({
      exitCode: 2,
      output: 'ki: error: ki repo open --stores and --no-stores are mutually exclusive\n'
    })
  })

  test('rejects an invalid local registry before opening a declared sources store', async () => {
    const box = await sandbox()
    await box.project.write('.ki.toml', repositoryConfiguration('https://github.com/example/knowledge', true))
    await box.state.write('ki/registry.toml', 'schema = 1\nrepositories = {}\nextra = true\n')

    expect(await box.run('ki repo open --target vscode')).toEqual({
      exitCode: 1,
      output: `ki: error: local KI repository registry is invalid: unrecognised key extra\nnext: correct ${box.state.path}/ki/registry.toml, then run ki registry list\n`
    })
  })

  test('reports editor launch failures at each supported opening boundary', async () => {
    const cases = [
      { target: 'zed', stage: 'window', output: 'window failed\n', expected: 'window failed' },
      { target: 'zed', stage: 'window', output: '', expected: 'zed failed' },
      { target: 'zed', stage: 'root', output: 'root failed\n', expected: 'root failed' },
      { target: 'zed', stage: 'root', output: '', expected: 'zed failed' },
      { target: 'vscode', stage: 'window', output: 'window failed\n', expected: 'window failed' },
      { target: 'vscode', stage: 'window', output: '', expected: 'code failed' },
      { target: 'delta', stage: 'root', output: 'project failed\n', expected: 'project failed' },
      { target: 'delta', stage: 'root', output: '', expected: 'delta failed' }
    ] as const

    for (const scenario of cases) {
      const box = await sandbox()
      await box.project.write('.ki.toml', repositoryConfiguration('https://github.com/example/project'))
      box.setRunner(async (_command, arguments_) => {
        if (scenario.target === 'zed' && scenario.stage === 'root' && arguments_[0] === '-n')
          return { exitCode: 0, output: '' }
        return { exitCode: 7, output: scenario.output }
      })

      expect(await box.run(`ki repo open --target ${scenario.target}`)).toEqual({
        exitCode: 7,
        output: `ki: error: could not open repositories: ${scenario.expected}\n`
      })
    }
  })
})
