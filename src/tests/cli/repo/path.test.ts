import { expect, test } from 'vitest'
import { sandbox } from '../_cli_helper.ts'

const registry = (
  entries: readonly { readonly key: string; readonly repository?: string; readonly path: string }[]
): string =>
  [
    'schema = 1',
    ...(entries.length ? [] : ['repositories = {}']),
    ...entries.flatMap((entry) => [
      '',
      `[repositories.${JSON.stringify(entry.key)}]`,
      ...(entry.repository ? [`repository = ${JSON.stringify(entry.repository)}`] : ['local_only = true']),
      `path = ${JSON.stringify(entry.path)}`
    ]),
    ''
  ].join('\n')

const entries = [
  { key: 'chezmoi', repository: 'https://github.com/krisb/chezmoi', path: '/kis/personal/chezmoi' },
  { key: 'tools-ki', repository: 'https://github.com/knowledgeislands/tools-ki', path: '/kis/ki/tools-ki' },
  { key: 'notes', path: '/kis/personal/notes' }
]

const withRegistry = async (content: string = registry(entries)) => {
  const box = await sandbox()
  await box.state.write('ki/registry.toml', content)
  return box
}

test('prints the registered path alone, newline-terminated', async () => {
  const box = await withRegistry()
  const result = await box.run(['ki', 'repo', 'path', 'tools-ki'])
  expect(result.exitCode).toBe(0)
  expect(result.stdout).toBe('/kis/ki/tools-ki\n')
  expect(result.stderr).toBe('')
  expect((await box.run(['ki', 'repo', 'path', 'notes'])).stdout).toBe('/kis/personal/notes\n')
})

test('resolves an owner or territory qualified name by its last segment', async () => {
  const box = await withRegistry()
  expect((await box.run(['ki', 'repo', 'path', 'personal/chezmoi'])).stdout).toBe('/kis/personal/chezmoi\n')
  expect((await box.run(['ki', 'repo', 'path', 'knowledgeislands/ki/tools-ki'])).stdout).toBe('/kis/ki/tools-ki\n')
})

test('falls back to the GitHub repository name when no key matches', async () => {
  const box = await withRegistry(
    registry([{ key: 'ki-cli', repository: 'https://github.com/knowledgeislands/tools-ki', path: '/kis/ki/tools-ki' }])
  )
  expect((await box.run(['ki', 'repo', 'path', 'ki/tools-ki'])).stdout).toBe('/kis/ki/tools-ki\n')
})

test('exits 1 with a message on stderr for an unregistered name', async () => {
  const box = await withRegistry()
  const result = await box.run(['ki', 'repo', 'path', 'personal/missing'])
  expect(result.exitCode).toBe(1)
  expect(result.stdout).toBe('')
  expect(result.stderr).toContain('repository missing is not registered in the local KI repository registry')
  expect(result.stderr).toContain('next: register it with ki registry add --repo <path>')
})

test('exits 1 listing the candidates of an ambiguous name', async () => {
  const box = await withRegistry(
    registry([
      { key: 'ki-a', repository: 'https://github.com/one/shared', path: '/kis/a/shared' },
      { key: 'ki-b', repository: 'https://github.com/two/shared', path: '/kis/b/shared' }
    ])
  )
  const result = await box.run(['ki', 'repo', 'path', 'shared'])
  expect(result.exitCode).toBe(1)
  expect(result.stdout).toBe('')
  expect(result.stderr).toContain('repository name shared is ambiguous')
  expect(result.stderr).toContain('ki-a (/kis/a/shared), ki-b (/kis/b/shared)')
  expect(result.stderr).toContain('next: name the registered key instead, one of ki-a, ki-b')
})

test('treats an empty or missing registry as holding nothing', async () => {
  const empty = await withRegistry(registry([]))
  expect((await empty.run(['ki', 'repo', 'path', 'chezmoi'])).exitCode).toBe(1)
  expect(await empty.run(['ki', 'repo', 'path', '--list'])).toMatchObject({ exitCode: 0, stdout: '' })
  const missing = await sandbox()
  const result = await missing.run(['ki', 'repo', 'path', 'chezmoi'])
  expect(result.exitCode).toBe(1)
  expect(result.stderr).toContain('is not registered')
})

test('reads the registry from KI_STATE_HOME, else XDG_STATE_HOME', async () => {
  const box = await withRegistry()
  const redirected = await box.root.mkdir('redirected')
  await box.root.write(
    'redirected/registry.toml',
    registry([{ key: 'chezmoi', repository: 'https://github.com/krisb/chezmoi', path: '/elsewhere/chezmoi' }])
  )
  box.setEnv({ KI_STATE_HOME: redirected })
  expect((await box.run(['ki', 'repo', 'path', 'chezmoi'])).stdout).toBe('/elsewhere/chezmoi\n')
  box.setEnv({ KI_STATE_HOME: undefined, XDG_STATE_HOME: box.root.path })
  const xdg = await box.root.mkdir('ki')
  await box.root.write(
    'ki/registry.toml',
    registry([{ key: 'chezmoi', repository: 'https://github.com/krisb/chezmoi', path: '/xdg/chezmoi' }])
  )
  expect(xdg).toBeTruthy()
  expect((await box.run(['ki', 'repo', 'path', 'chezmoi'])).stdout).toBe('/xdg/chezmoi\n')
})

test('refuses an invalid registry and names the file to correct', async () => {
  const box = await withRegistry('schema = 2\n')
  const result = await box.run(['ki', 'repo', 'path', 'chezmoi'])
  expect(result.exitCode).toBe(1)
  expect(result.stderr).toContain('local KI repository registry is invalid')
})

test('prints JSON and lists registered keys', async () => {
  const box = await withRegistry()
  expect((await box.run(['ki', 'repo', 'path', 'chezmoi', '--format', 'json'])).stdout).toBe(
    '{"key":"chezmoi","path":"/kis/personal/chezmoi"}\n'
  )
  expect((await box.run(['ki', 'repo', 'path', '--list'])).stdout).toBe('chezmoi\nnotes\ntools-ki\n')
})

test('rejects grammar that names no repository or mixes modes', async () => {
  const box = await withRegistry()
  for (const [arguments_, message] of [
    [['repo', 'path'], 'needs a registered repository name'],
    [['repo', 'path', 'chezmoi/'], 'has no final segment'],
    [['repo', 'path', 'chezmoi', '--format', 'yaml'], '--format must be text or json'],
    [['repo', 'path', 'chezmoi', '--list'], 'takes no name'],
    [['repo', 'path', '--list', '--format', 'json'], 'takes no name'],
    [['repo', '--estate', 'path', 'chezmoi'], 'does not accept repository selectors']
  ] as const) {
    const result = await box.run(['ki', ...arguments_])
    expect(result.exitCode).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain(message)
  }
})
