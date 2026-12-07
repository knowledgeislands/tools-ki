import { realpath } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { sandbox } from '../_cli_helper.ts'

const declaration =
  '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'

const knowledgeBase =
  '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-kb]\n\n[skills.ki-repo]\nprimary_shape = "ki-repo-kb"\nrepository = "https://github.com/example/knowledge"\nrepo_type = "kb"\nstore_roles = ["notes", "sources"]\n'

const remotes =
  (stdout: string, exitCode = 0) =>
  async () => ({ exitCode, output: stdout, stdout })

test('registers one local-only repository, lists it and re-registers it unchanged', async () => {
  const box = await sandbox()
  box.setRunner(remotes(''))
  await box.project.write('.ki.toml', declaration)
  const root = await realpath(box.project.path)

  const added = await box.run(['ki', 'registry', '--repo', root, 'add', '--local-only'])
  expect(added.exitCode).toBe(0)
  const written = await box.state.read('ki/registry.toml')
  expect(written).toContain('local_only = true')
  expect(written).not.toContain('repository =')

  expect((await box.run(['ki', 'registry', '--repo', root, 'add', '--local-only'])).exitCode).toBe(0)
  expect(await box.state.read('ki/registry.toml')).toBe(written)
  expect((await box.run('ki registry list')).output).toContain(root)
})

test('refuses a local-only registration for a repository with a remote or an unreadable remote list', async () => {
  const box = await sandbox()
  await box.project.write('.ki.toml', declaration)
  const root = await realpath(box.project.path)

  box.setRunner(remotes('origin\n'))
  const withRemote = await box.run(['ki', 'registry', '--repo', root, 'add', '--local-only'])
  expect(withRemote.exitCode).toBe(1)
  expect(withRemote.output).toContain('a local-only repository must have none')

  box.setRunner(remotes('', 1))
  expect((await box.run(['ki', 'registry', '--repo', root, 'add', '--local-only'])).exitCode).toBe(1)
})

test('refuses a local-only registration that carries a search boundary', async () => {
  const box = await sandbox()
  box.setRunner(remotes(''))
  await box.project.write('.ki.toml', knowledgeBase)
  const root = await realpath(box.project.path)

  const result = await box.run([
    'ki',
    'registry',
    '--repo',
    root,
    'add',
    '--local-only',
    '--search-boundary',
    'safe-id'
  ])
  expect(result).toEqual({
    exitCode: 2,
    output: 'ki: error: --local-only requires exactly one repository and no --search-boundary\n'
  })
})

test('rejects a registration that clashes with a local-only entry by key or path', async () => {
  const box = await sandbox()
  box.setRunner(remotes(''))
  await box.project.write('.ki.toml', declaration)
  const root = await realpath(box.project.path)
  const add = () => box.run(['ki', 'registry', '--repo', root, 'add', '--local-only'])

  await box.state.write(
    'ki/registry.toml',
    `schema = 1\n\n[repositories."project"]\nlocal_only = true\npath = ${JSON.stringify(`${box.root.path}/other`)}\n`
  )
  expect((await add()).output).toContain('key project already identifies')

  await box.state.write(
    'ki/registry.toml',
    `schema = 1\n\n[repositories."other"]\nrepository = "https://github.com/example/other"\npath = ${JSON.stringify(root)}\n`
  )
  expect((await add()).output).toContain('already identifies')

  await box.state.write(
    'ki/registry.toml',
    `schema = 1\n\n[repositories."project"]\nrepository = "https://github.com/example/project"\npath = ${JSON.stringify(`${box.root.path}/other`)}\n`
  )
  expect((await add()).output).toContain('key project already identifies')

  await box.state.write(
    'ki/registry.toml',
    `schema = 1\n\n[repositories."other"]\nlocal_only = true\npath = ${JSON.stringify(root)}\n`
  )
  box.setRunner(remotes(''))
  await box.project.write(
    '.ki.toml',
    declaration.replace(
      'primary_shape = "ki-repo-project"\n',
      'primary_shape = "ki-repo-project"\nrepository = "https://github.com/example/project"\n'
    )
  )
  expect((await box.run(['ki', 'registry', '--repo', root, 'add'])).output).toContain(
    'already identifies a local-only repository'
  )
})

test('rejects malformed local-only registry records and repeated local-only paths', async () => {
  const box = await sandbox()
  const root = await realpath(box.project.path)
  const invalid = async (contents: string, expected: string): Promise<void> => {
    await box.state.write('ki/registry.toml', contents)
    expect((await box.run('ki registry list')).output).toContain(expected)
  }

  await invalid(
    `schema = 1\n[repositories.one]\nlocal_only = false\npath = ${JSON.stringify(root)}\n`,
    'repositories.one.local_only must be true'
  )
  await invalid(
    `schema = 1\n[repositories.one]\nlocal_only = true\nrepository = "https://github.com/example/one"\npath = ${JSON.stringify(root)}\n`,
    'repositories.one is local_only and must not declare a repository'
  )
  await invalid(
    `schema = 1\n[repositories.one]\nlocal_only = true\npath = ${JSON.stringify(root)}\n\n[repositories.two]\nlocal_only = true\npath = ${JSON.stringify(root)}\n`,
    'repositories repeats a path'
  )
})

test('treats a remote listing without standard output as no remote', async () => {
  const box = await sandbox()
  box.setRunner(async () => ({ exitCode: 0, output: '' }))
  await box.project.write('.ki.toml', declaration)
  const root = await realpath(box.project.path)

  expect((await box.run(['ki', 'registry', '--repo', root, 'add', '--local-only'])).exitCode).toBe(0)
})
