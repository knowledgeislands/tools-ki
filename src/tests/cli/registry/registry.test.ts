import { lstat, realpath, rm, symlink } from 'node:fs/promises'
import { afterEach, expect, test, vi } from 'vitest'
import { sandbox } from '../_cli_helper.ts'

// A real invocation cannot make the already-preflighted local configuration
// replacement fail on demand. This narrow filesystem-boundary fault proves the
// initializer removes its newly created declaration when registration fails.
const registryWriteFailure = vi.hoisted(() => ({ path: undefined as string | undefined }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...original,
    rename: (...arguments_: Parameters<typeof original.rename>) => {
      if (registryWriteFailure.path && String(arguments_[1]) === registryWriteFailure.path)
        return Promise.reject(new Error('registry write failure'))
      return original.rename(...arguments_)
    }
  }
})

afterEach(() => {
  registryWriteFailure.path = undefined
})

const localConfiguration = `schema = 1

[agents]
ids = []

[backpacks]
ids = []

[skills]
`

const localRegistry = (
  entries: readonly { readonly key: string; readonly repository: string; readonly path: string }[]
): string =>
  [
    'schema = 1',
    ...(entries.length ? [] : ['repositories = {}']),
    ...entries.flatMap((entry) => [
      '',
      `[repositories.${JSON.stringify(entry.key)}]`,
      `repository = ${JSON.stringify(entry.repository)}`,
      `path = ${JSON.stringify(entry.path)}`
    ]),
    ''
  ].join('\n')

const rubric = `
export default {
  contract: 1,
  name: 'ki-repo',
  concern: 'repository registration',
  createSession: async () => ({ subjects: [], proposal: () => ({ writes: [] }) }),
  families: []
}
`

const gitRepositoryRunner = (root: string) => async (command: string, arguments_: readonly string[]) =>
  command === 'git' && arguments_.join(' ') === `-C ${root} rev-parse --show-toplevel`
    ? { exitCode: 0, output: `${root}\n` }
    : { exitCode: 1, output: '' }

const memberCapital = 'https://github.com/example/capital'

const initialise = (box: Awaited<ReturnType<typeof sandbox>>, directory?: string, capital = memberCapital) =>
  box.run([
    'ki',
    'repo',
    'init',
    ...(directory ? [directory] : []),
    '--capital',
    capital,
    '--title',
    'Example repository',
    '--description',
    'Repository initialization contract.',
    '--repo-code',
    'EXAMPLE',
    '--repository',
    'https://github.com/example/project',
    '--runtime',
    'claude-code',
    '--runtime',
    'chatgpt-codex',
    '--visibility',
    'private'
  ])

/** The `.ki.toml` that `ki repo init` writes, in the ki-authoring TOML layout. */
const declaredLayout = (capital: string, territory: readonly string[] = []): string =>
  [
    '# Knowledge Islands repository configuration.',
    '# Its presence declares conformance with the Knowledge Islands repository standard.',
    '',
    `# ${'-'.repeat(77)}`,
    '# Foundation',
    `# ${'-'.repeat(77)}`,
    '',
    '[repo]',
    'backpacks = [',
    '  "knowledgeislands/ki-agent-backpack",',
    ']',
    '',
    '[skills.ki-repo]',
    'repo_type = "project"',
    'primary_shape = "ki-repo-project"',
    'repository = "https://github.com/example/project"',
    'title = "Example repository"',
    `capital = "${capital}"`,
    'description = "Repository initialization contract."',
    'repo_code = "EXAMPLE"',
    'supported_runtimes = [',
    '  "claude-code",',
    '  "chatgpt-codex",',
    ']',
    'visibility = "private"',
    ...territory,
    ''
  ].join('\n')

test('initializes one explicit physical Git root and registers its complete KI identity', async () => {
  const box = await sandbox()
  await box.config.write('ki/config.toml', localConfiguration)
  const root = await realpath(box.project.path)
  box.setRunner(gitRepositoryRunner(root))

  const result = await initialise(box)

  expect(result).toEqual({
    exitCode: 0,
    output: `write .ki.toml\nwrite registry.toml\nki repo init: initialized ${root}\n`
  })
  expect(await box.project.read('.ki.toml')).toEqual(declaredLayout(memberCapital))
  expect(await box.state.read('ki/registry.toml')).toContain(`path = ${JSON.stringify(root)}`)

  // A Capital names itself and founds a territory whose only member it is.
  const capitalBox = await sandbox()
  await capitalBox.config.write('ki/config.toml', localConfiguration)
  const capitalRoot = await realpath(capitalBox.project.path)
  capitalBox.setRunner(gitRepositoryRunner(capitalRoot))
  expect((await initialise(capitalBox, undefined, 'https://github.com/example/project')).exitCode).toBe(0)
  expect(await capitalBox.project.read('.ki.toml')).toEqual(
    declaredLayout('https://github.com/example/project', [
      'territory_name = "Example repository"',
      'territory_members = [',
      '  "https://github.com/example/project",',
      ']'
    ])
  )
})

test('initializes an explicit directory but refuses non-root, linked, declared, and unsafe targets', async () => {
  const box = await sandbox()
  await box.config.write('ki/config.toml', localConfiguration)
  const repository = await box.root.mkdir('repository')
  const nested = await box.root.mkdir('repository/nested')
  const linked = `${box.root.path}/linked`
  await symlink(repository, linked)
  box.setRunner(async (command, arguments_) =>
    command === 'git' && arguments_[0] === '-C' && arguments_[2] === 'rev-parse'
      ? { exitCode: 0, output: `${repository}\n` }
      : { exitCode: 1, output: '' }
  )

  const initialized = await initialise(box, repository)
  const nestedTarget = await initialise(box, nested)
  const linkedTarget = await initialise(box, linked)
  const repeated = await initialise(box, repository)
  await rm(`${repository}/.ki.toml`)
  await box.root.mkdir('repository/.ki.toml')
  const unsafe = await initialise(box, repository)

  expect(initialized.exitCode).toBe(0)
  expect(nestedTarget).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init target must be the Git repository root\n'
  })
  expect(linkedTarget).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init target must be an existing physical directory\n'
  })
  expect(repeated).toEqual({ exitCode: 2, output: 'ki: error: ki repo init target already has .ki.toml\n' })
  expect(unsafe.exitCode).toBe(2)
  expect(unsafe.output).toContain('/.ki.toml must be a regular file')
})

test('refuses non-Git targets and invalid or incomplete explicit identity metadata before writing', async () => {
  const box = await sandbox()
  await box.config.write('ki/config.toml', localConfiguration)
  box.setRunner(async () => ({ exitCode: 1, output: 'not a repository' }))

  const nonGit = await initialise(box)
  const missingTitle = await box.run(
    'ki repo init --description description --repo-code EXAMPLE --runtime chatgpt-codex --visibility private'
  )
  const missingDescription = await box.run(
    'ki repo init --title title --repo-code EXAMPLE --runtime chatgpt-codex --visibility private'
  )
  const missingCode = await box.run(
    'ki repo init --title title --description description --runtime chatgpt-codex --visibility private'
  )
  const missingRuntime = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --visibility private'
  )
  const missingVisibility = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --runtime chatgpt-codex'
  )
  const noRuntime = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --repository https://github.com/example/project --visibility private --capital https://github.com/example/capital'
  )
  const invalidCode = await box.run(
    'ki repo init --title title --description description --repo-code example --runtime chatgpt-codex --visibility private --repository https://github.com/example/project --capital https://github.com/example/capital'
  )
  const invalidRuntime = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --runtime node --visibility private --repository https://github.com/example/project --capital https://github.com/example/capital'
  )
  const retiredRuntime = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --runtime codex --visibility private --repository https://github.com/example/project --capital https://github.com/example/capital'
  )
  const repeatedRuntime = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --runtime chatgpt-codex --runtime chatgpt-codex --visibility private --repository https://github.com/example/project --capital https://github.com/example/capital'
  )
  const invalidVisibility = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --runtime chatgpt-codex --visibility internal --repository https://github.com/example/project --capital https://github.com/example/capital'
  )
  const invalidRepository = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --runtime chatgpt-codex --visibility private --repository https://example.test/project --capital https://github.com/example/capital'
  )
  const missingCapital = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --runtime chatgpt-codex --visibility private --repository https://github.com/example/project'
  )
  const invalidCapital = await box.run(
    'ki repo init --title title --description description --repo-code EXAMPLE --runtime chatgpt-codex --visibility private --repository https://github.com/example/project --capital https://github.com/Example/Capital'
  )
  const selectors = await box.run(
    'ki repo --estate init --title title --description description --repo-code EXAMPLE --runtime chatgpt-codex --visibility private'
  )

  expect(nonGit).toEqual({ exitCode: 2, output: 'ki: error: ki repo init target must be an existing Git repository\n' })
  expect(missingTitle).toEqual({ exitCode: 2, output: 'ki: error: ki repo init requires --title\n' })
  expect(missingDescription).toEqual({ exitCode: 2, output: 'ki: error: ki repo init requires --description\n' })
  expect(missingCode).toEqual({ exitCode: 2, output: 'ki: error: ki repo init requires --repo-code\n' })
  expect(missingRuntime).toEqual({ exitCode: 2, output: 'ki: error: ki repo init requires --repository\n' })
  expect(missingVisibility).toEqual({ exitCode: 2, output: 'ki: error: ki repo init requires --visibility\n' })
  expect(noRuntime).toEqual({ exitCode: 2, output: 'ki: error: ki repo init requires at least one --runtime\n' })
  expect(invalidCode).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init --repo-code must be a stable uppercase identifier\n'
  })
  expect(invalidRuntime).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init --runtime may contain only claude-code, claude-desktop, or chatgpt-codex\n'
  })
  expect(retiredRuntime).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init --runtime codex is retired; use chatgpt-codex\n'
  })
  expect(repeatedRuntime).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init --runtime must not repeat a runtime\n'
  })
  expect(invalidVisibility).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init --visibility must be public or private\n'
  })
  expect(invalidRepository).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init --repository must be a canonical HTTPS GitHub repository\n'
  })
  expect(missingCapital).toEqual({ exitCode: 2, output: 'ki: error: ki repo init requires --capital\n' })
  expect(invalidCapital).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init --capital must be a canonical HTTPS GitHub repository\n'
  })
  expect(selectors).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init does not accept --repo, --territory, --estate, or --principals\n'
  })
  await expect(box.project.read('.ki.toml')).rejects.toThrow()
})

test('accepts a repository code beginning with a digit', async () => {
  const box = await sandbox()
  await box.config.write('ki/config.toml', localConfiguration)
  box.setRunner(async () => ({ exitCode: 1, output: 'not a repository' }))

  const numericCode = await box.run(
    'ki repo init --title title --description description --repo-code 5GE-P2 --runtime chatgpt-codex --visibility private --repository https://github.com/example/project --capital https://github.com/example/capital'
  )

  expect(numericCode).toEqual({
    exitCode: 2,
    output: 'ki: error: ki repo init target must be an existing Git repository\n'
  })
})

test('initializes a public repository without rewriting an existing local registry entry', async () => {
  const box = await sandbox()
  const repository = await box.root.mkdir('registered-repository')
  await box.config.write('ki/config.toml', localConfiguration)
  await box.state.write(
    'ki/registry.toml',
    `schema = 1\n\n[repositories."registered-repository"]\nrepository = "https://github.com/example/public"\npath = ${JSON.stringify(repository)}\n`
  )
  box.setRunner(gitRepositoryRunner(repository))

  const result = await box.run([
    'ki',
    'repo',
    'init',
    repository,
    '--title',
    'Public repository',
    '--description',
    'Already registered.',
    '--repo-code',
    'PUBLIC',
    '--repository',
    'https://github.com/example/public',
    '--capital',
    'https://github.com/example/capital',
    '--runtime',
    'chatgpt-codex',
    '--visibility',
    'public'
  ])

  expect(result).toEqual({ exitCode: 0, output: `write .ki.toml\nki repo init: initialized ${repository}\n` })
  expect(await box.root.read('registered-repository/.ki.toml')).toContain('visibility = "public"')
})

test('leaves no declaration when local registration cannot be prepared or published', async () => {
  const box = await sandbox()
  const root = await realpath(box.project.path)
  box.setRunner(gitRepositoryRunner(root))

  const unbootstrapped = await initialise(box)

  expect(unbootstrapped).toEqual({
    exitCode: 1,
    output: 'ki: error: ki environment is not bootstrapped; run `ki bootstrap` first\n'
  })
  await expect(box.project.read('.ki.toml')).rejects.toThrow()

  await box.config.write('ki/config.toml', localConfiguration)
  await box.state.write('ki/registry.toml', 'schema = 1\nrepositories = {}\n')
  registryWriteFailure.path = await realpath(`${box.state.path}/ki/registry.toml`)

  await expect(initialise(box)).rejects.toThrow('registry write failure')
  await expect(box.project.read('.ki.toml')).rejects.toThrow()
  expect(await box.config.read('ki/config.toml')).toEqual(localConfiguration)
})

test('refuses repository initialization when the bootstrapped local configuration is invalid', async () => {
  const box = await sandbox()
  const root = await realpath(box.project.path)
  box.setRunner(gitRepositoryRunner(root))
  await box.config.write('ki/config.toml', 'schema = 1\n[agents\n')

  expect(await initialise(box)).toEqual({
    exitCode: 1,
    output: 'ki: error: ki configuration is invalid: configuration must be valid TOML\n'
  })
  await expect(box.project.read('.ki.toml')).rejects.toThrow()
})

test('audits, conforms, and lists the local ki-repo registry without discovering other paths', async () => {
  const box = await sandbox()
  await box.setupExampleBackpack({ name: 'ki-repo', rubric })
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/project"\n'
  )
  await box.config.write('ki/config.toml', localConfiguration)

  const audit = await box.run('ki repo audit')
  const dryRun = await box.run('ki repo conform --dry-run')
  const conform = await box.run('ki repo conform')
  const repeatedConform = await box.run('ki repo conform')
  const listed = await box.run('ki registry list')
  const repository = await realpath(box.project.path)

  expect(audit.exitCode).toBe(1)
  expect(audit.output).toContain('[Local repository registration (REPO-REG-1)]')
  expect(dryRun.output).toContain('would write registry.toml')
  expect(conform.exitCode).toBe(0)
  expect(conform.output).toContain('write registry.toml')
  expect(repeatedConform.exitCode).toBe(0)
  expect(await box.state.read('ki/registry.toml')).toContain(`path = ${JSON.stringify(repository)}`)
  expect(listed).toEqual({ exitCode: 0, output: `${repository}\n` })
  expect((await box.run('ki repo audit')).output).toContain('╰─ summary: KI REPO AUDIT on project PASS · 1 skill')
})

test('registers a selected KI repository carrying a canonical identity', async () => {
  const box = await sandbox()
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/project"\n'
  )
  await box.config.write('ki/config.toml', localConfiguration)

  const repository = await realpath(box.project.path)
  const dryRun = await box.run(['ki', 'registry', '--repo', repository, 'add', '--dry-run'])
  await expect(lstat(`${box.state.path}/ki`)).rejects.toThrow()
  const result = await box.run(['ki', 'registry', '--repo', repository, 'add'])

  expect(dryRun).toEqual({
    exitCode: 0,
    output: `would write registry.toml\nki registry add: would register ${repository}\n`
  })
  expect(result).toEqual({ exitCode: 0, output: `write registry.toml\nki registry add: registered ${repository}\n` })
  expect(await box.state.read('ki/registry.toml')).toContain(`path = ${JSON.stringify(repository)}`)

  await box.project.write(
    'another/.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/another"\n'
  )
  const previousRegistry = await box.state.read('ki/registry.toml')
  const another = await realpath(`${box.project.path}/another`)
  expect((await box.run(['ki', 'registry', '--repo', another, 'add', '--dry-run'])).exitCode).toBe(0)
  expect(await box.state.read('ki/registry.toml')).toBe(previousRegistry)
})

test('refuses a repository registration without a declared canonical identity', async () => {
  const box = await sandbox()
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
  )

  expect(await box.run('ki registry add')).toEqual({
    exitCode: 1,
    output: 'ki: error: [skills.ki-repo].repository must be a canonical HTTPS GitHub repository\n'
  })
})

test('refuses a repository whose local directory name cannot become a registry key', async () => {
  const box = await sandbox()
  const repository = await box.root.mkdir('UPPER')
  await box.root.write(
    'UPPER/.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/project"\n'
  )

  expect(await box.run(['ki', 'registry', '--repo', repository, 'add'])).toEqual({
    exitCode: 1,
    output: `ki: error: repository root ${repository} has no valid local repository name\n`
  })
})

test('preserves and extends an existing local repository registry in deterministic order', async () => {
  const box = await sandbox()
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/project"\n'
  )
  const later = await box.root.mkdir('z-later')
  const earlier = await box.root.mkdir('a-earlier')
  const repository = await realpath(box.project.path)
  await box.config.write('ki/config.toml', localConfiguration)
  await box.state.write(
    'ki/registry.toml',
    localRegistry([
      { key: 'z-later', repository: 'https://github.com/example/later', path: later },
      { key: 'a-earlier', repository: 'https://github.com/example/earlier', path: earlier }
    ])
  )

  const registered = await box.run('ki registry add')
  const repeated = await box.run('ki registry add')
  const expected = [later, earlier, repository].sort((left, right) => left.localeCompare(right))

  expect(registered).toEqual({
    exitCode: 0,
    output: `write registry.toml\nki registry add: registered ${repository}\n`
  })
  expect(repeated).toEqual({ exitCode: 0, output: `ki registry add: already registered ${repository}\n` })
  const registry = await box.state.read('ki/registry.toml')
  for (const path of expected) expect(registry).toContain(`path = ${JSON.stringify(path)}`)
})

test('removes one complete stale registry entry by key with dry-run and transactional publication', async () => {
  const box = await sandbox()
  const retained = await box.root.mkdir('retained')
  const stale = `${box.root.path}/moved-away`
  const sources = `${box.root.path}/retired-sources`
  const before = `schema = 1

[repositories.retained]
repository = "https://github.com/example/retained"
path = ${JSON.stringify(retained)}

[repositories.retired]
repository = "https://github.com/example/retired"
path = ${JSON.stringify(stale)}

[repositories.retired.stores]
sources = ${JSON.stringify(sources)}
`
  await box.state.write('ki/registry.toml', before)

  registryWriteFailure.path = await realpath(`${box.state.path}/ki/registry.toml`)
  await expect(box.run('ki registry remove retired')).rejects.toThrow('registry write failure')
  expect(await box.state.read('ki/registry.toml')).toEqual(before)
  registryWriteFailure.path = undefined

  const dryRun = await box.run('ki registry remove retired --dry-run')
  expect(dryRun).toEqual({
    exitCode: 0,
    output:
      `would write registry.toml\n` +
      `ki registry remove: would remove retired https://github.com/example/retired at ${stale}\n`
  })
  expect(await box.state.read('ki/registry.toml')).toEqual(before)

  const removed = await box.run('ki registry remove retired')
  expect(removed).toEqual({
    exitCode: 0,
    output: `write registry.toml\nki registry remove: removed retired https://github.com/example/retired at ${stale}\n`
  })
  expect(await box.state.read('ki/registry.toml')).toEqual(
    localRegistry([{ key: 'retained', repository: 'https://github.com/example/retained', path: retained }])
  )
})

test('removes exact live and stale registry paths and retains an empty valid registry', async () => {
  const box = await sandbox()
  const present = await box.root.mkdir('present')
  const stale = `${box.root.path}/no-longer-present`
  await box.state.write(
    'ki/registry.toml',
    localRegistry([
      { key: 'present', repository: 'https://github.com/example/present', path: present },
      { key: 'retired', repository: 'https://github.com/example/retired', path: stale }
    ])
  )

  const removedPresent = await box.run(['ki', 'registry', 'remove', '--repo', present])
  const removed = await box.run(['ki', 'registry', 'remove', '--repo', stale])

  expect(removedPresent).toEqual({
    exitCode: 0,
    output: `write registry.toml\nki registry remove: removed present https://github.com/example/present at ${present}\n`
  })
  expect(removed).toEqual({
    exitCode: 0,
    output: `write registry.toml\nki registry remove: removed retired https://github.com/example/retired at ${stale}\n`
  })
  expect(await box.state.read('ki/registry.toml')).toEqual('schema = 1\nrepositories = {}\n')
  expect(await box.run('ki registry list')).toEqual({ exitCode: 0, output: '' })
})

test('requires exactly one key or path and rejects bulk or unknown registry removal selectors', async () => {
  const box = await sandbox()
  const registered = `${box.root.path}/registered`
  const missing = await box.run('ki registry remove absent')
  await box.state.write(
    'ki/registry.toml',
    localRegistry([{ key: 'registered', repository: 'https://github.com/example/registered', path: registered }])
  )
  const before = await box.state.read('ki/registry.toml')

  const none = await box.run('ki registry remove')
  const both = await box.run(['ki', 'registry', 'remove', 'registered', '--repo', registered])
  const repeated = await box.run(['ki', 'registry', 'remove', '--repo', registered, '--repo', `${box.root.path}/other`])
  const territory = await box.run('ki registry --estate remove registered')
  const estate = await box.run('ki registry --estate remove registered')
  const invalidKey = await box.run(['ki', 'registry', 'remove', 'Bad Key'])
  const unknownKey = await box.run('ki registry remove absent')
  const unknownPath = await box.run(['ki', 'registry', 'remove', '--repo', `${box.root.path}/absent`])

  expect(missing).toEqual({
    exitCode: 2,
    output: 'ki: error: local KI repository registry has no key absent\n'
  })
  expect(none).toEqual({
    exitCode: 2,
    output: 'ki: error: ki registry remove requires exactly one registry key or --repo path\n'
  })
  expect(both).toEqual({
    exitCode: 2,
    output: 'ki: error: ki registry remove requires exactly one registry key or --repo path\n'
  })
  expect(repeated).toEqual({
    exitCode: 2,
    output: 'ki: error: ki registry remove accepts exactly one --repo path\n'
  })
  expect(territory).toEqual({
    exitCode: 2,
    output: 'ki: error: ki registry remove does not accept --territory, --estate, --principals, or --filter\n'
  })
  expect(estate).toEqual({
    exitCode: 2,
    output: 'ki: error: ki registry remove does not accept --territory, --estate, --principals, or --filter\n'
  })
  expect(invalidKey).toEqual({
    exitCode: 2,
    output: 'ki: error: registry key must be a stable local repository name\n'
  })
  expect(unknownKey).toEqual({
    exitCode: 2,
    output: 'ki: error: local KI repository registry has no key absent\n'
  })
  expect(unknownPath).toEqual({
    exitCode: 2,
    output: `ki: error: local KI repository registry has no path ${box.root.path}/absent\n`
  })
  expect(await box.state.read('ki/registry.toml')).toEqual(before)

  await box.state.write('ki/registry.toml', 'schema = 1\nrepositories = {}\nextra = true\n')
  expect(await box.run('ki registry remove registered')).toEqual({
    exitCode: 1,
    output: `ki: error: local KI repository registry is invalid: unrecognised key extra\nnext: correct ${box.state.path}/ki/registry.toml, then run ki registry list\n`
  })
})

test('reports missing, invalid, and unsafe local registry configuration without repairing it', async () => {
  const box = await sandbox()
  await box.setupExampleBackpack({ name: 'ki-repo', rubric })
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/project"\n'
  )

  const missingList = await box.run('ki registry list')
  const missingAudit = await box.run('ki repo audit')
  const missingConform = await box.run('ki repo conform')
  const missingRegister = await box.run('ki registry add')
  await box.config.write('ki/config.toml', localConfiguration)
  await box.state.write(
    'ki/registry.toml',
    'schema = 1\n[repositories."relative"]\nrepository = "https://github.com/example/relative"\npath = "relative-repository"\n'
  )
  const invalidAudit = await box.run('ki repo audit')
  const invalidConform = await box.run('ki repo conform')
  const invalidRegister = await box.run('ki registry add')
  await box.config.write('ki/config.toml', 'schema = 1\n[agents\n')
  const invalidLocalConform = await box.run('ki repo conform')
  const invalidLocalAudit = await box.run('ki repo audit')
  await box.config.write('ki/config.toml', localConfiguration)
  await box.state.write('ki/registry.toml', 'schema = 1\nrepositories = {}\nextra = true\n')
  const warnedRegister = await box.run('ki registry add')

  expect(missingList).toEqual({ exitCode: 0, output: '' })
  expect(missingAudit.output).toContain('local KI configuration is missing; run `ki bootstrap` first')
  expect(missingConform.exitCode).toBe(0)
  expect(missingRegister.exitCode).toBe(0)
  expect(invalidAudit.output).toContain(
    'local KI repository registry is invalid: repositories.relative path must be an absolute path'
  )
  expect(invalidConform).toEqual({
    exitCode: 1,
    output: `ki: error: local KI repository registry is invalid: repositories.relative path must be an absolute path\nnext: correct ${box.state.path}/ki/registry.toml, then run ki registry list\n`
  })
  expect(invalidRegister).toEqual({
    exitCode: 1,
    output: `ki: error: local KI repository registry is invalid: repositories.relative path must be an absolute path\nnext: correct ${box.state.path}/ki/registry.toml, then run ki registry list\n`
  })
  expect(invalidLocalConform).toEqual({
    exitCode: 1,
    output: 'ki: error: ki configuration is invalid: configuration must be valid TOML\n'
  })
  expect(invalidLocalAudit.output).toContain('local KI configuration is invalid: configuration must be valid TOML')
  expect(warnedRegister).toEqual({
    exitCode: 1,
    output: `ki: error: local KI repository registry is invalid: unrecognised key extra\nnext: correct ${box.state.path}/ki/registry.toml, then run ki registry list\n`
  })
})

test('lists an explicitly empty local repository registry', async () => {
  const box = await sandbox()
  await box.config.write('ki/config.toml', localConfiguration)

  expect(await box.run('ki registry list')).toEqual({ exitCode: 0, output: '' })
  expect(await box.run('ki registry list --format json')).toEqual({
    exitCode: 0,
    output: '{\n  "schema": "ki/registry/v1",\n  "repositories": []\n}\n'
  })
})

test('projects registered declaration metadata without exposing local paths', async () => {
  const box = await sandbox()
  const available = await box.root.mkdir('available')
  const knowledgeBase = await box.root.mkdir('knowledge-base')
  const unavailable = `${box.root.path}/missing`
  await box.root.write(
    'available/.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n' +
      'repository = "https://github.com/example/available"\n' +
      'title = "Available repository"\n' +
      'description = "Machine-readable registry evidence."\n' +
      'repo_code = "EXAMPLE"\n' +
      'visibility = "private"\n'
  )
  await box.root.write(
    'knowledge-base/.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-kb]\n\n[skills.ki-repo]\nrepo_type = "kb"\nprimary_shape = "ki-repo-kb"\n' +
      'repository = "https://github.com/example/knowledge-base"\n' +
      'title = "Knowledge Base"\n' +
      'description = "Knowledge Base registry evidence."\n' +
      'repo_code = "EXAMPLE-KB"\n' +
      'visibility = "public"\n'
  )
  await box.state.write(
    'ki/registry.toml',
    localRegistry([
      { key: 'missing', repository: 'https://github.com/example/missing', path: unavailable },
      { key: 'available', repository: 'https://github.com/example/available', path: available },
      { key: 'knowledge-base', repository: 'https://github.com/example/knowledge-base', path: knowledgeBase }
    ])
  )

  const result = await box.run('ki registry list --format json')
  const report = JSON.parse(result.output)

  expect(result.exitCode).toBe(1)
  expect(report).toEqual({
    schema: 'ki/registry/v1',
    repositories: [
      {
        key: 'available',
        identity: 'example/available',
        repository: 'https://github.com/example/available',
        state: 'available',
        title: 'Available repository',
        description: 'Machine-readable registry evidence.',
        repoCode: 'EXAMPLE',
        repoType: 'project',
        visibility: 'private'
      },
      {
        key: 'knowledge-base',
        identity: 'example/knowledge-base',
        repository: 'https://github.com/example/knowledge-base',
        state: 'available',
        title: 'Knowledge Base',
        description: 'Knowledge Base registry evidence.',
        repoCode: 'EXAMPLE-KB',
        repoType: 'kb',
        visibility: 'public'
      },
      {
        key: 'missing',
        identity: 'example/missing',
        repository: 'https://github.com/example/missing',
        state: 'unavailable',
        title: null,
        description: null,
        repoCode: null,
        repoType: null,
        visibility: null
      }
    ]
  })
  expect(result.output).not.toContain(box.root.path)
  expect(await box.run('ki registry list --format yaml')).toEqual({
    exitCode: 2,
    output: 'ki: error: registry list --format must be text or json\n'
  })
})

test('marks mismatched and malformed repository declarations unavailable in JSON inventory', async () => {
  const box = await sandbox()
  const declarations = [
    [
      'mismatch',
      'repository = "https://github.com/example/other"\ntitle = "Title"\ndescription = "Description"\nrepo_code = "EXAMPLE"\nvisibility = "public"'
    ],
    ['missing-skill', ''],
    [
      'empty-title',
      'repository = "https://github.com/example/empty-title"\ntitle = ""\ndescription = "Description"\nrepo_code = "EXAMPLE"\nvisibility = "public"'
    ],
    [
      'bad-code',
      'repository = "https://github.com/example/bad-code"\ntitle = "Title"\ndescription = "Description"\nrepo_code = "bad"\nvisibility = "public"'
    ],
    [
      'bad-visibility',
      'repository = "https://github.com/example/bad-visibility"\ntitle = "Title"\ndescription = "Description"\nrepo_code = "EXAMPLE"\nvisibility = "internal"'
    ],
    [
      'bad-type',
      'repository = "https://github.com/example/bad-type"\ntitle = "Title"\ndescription = "Description"\nrepo_code = "EXAMPLE"\nvisibility = "public"'
    ]
  ] as const
  const entries = []
  for (const [key, declaration] of declarations) {
    const path = await box.root.mkdir(key)
    await box.root.write(
      `${key}/.ki.toml`,
      `[repo]\nbackpacks = ["example/backpack"]\n${declaration ? `\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "${key === 'bad-type' ? 'other' : 'project'}"\nprimary_shape = "ki-repo-project"\n${declaration}\n` : ''}`
    )
    entries.push({ key, repository: `https://github.com/example/${key}`, path })
  }
  await box.state.write('ki/registry.toml', localRegistry(entries))

  const result = await box.run('ki registry list --format json')
  const report = JSON.parse(result.output)

  expect(result.exitCode).toBe(1)
  expect(report.repositories).toHaveLength(declarations.length)
  expect(report.repositories.every((entry: { state: string }) => entry.state === 'unavailable')).toBe(true)
  expect(report.repositories.every((entry: { repoType: string | null }) => entry.repoType === null)).toBe(true)
})

test('retires repository-scoped registry commands without a compatibility path', async () => {
  const box = await sandbox()

  expect((await box.run('ki repo list')).exitCode).toBe(2)
  expect((await box.run('ki repo register')).exitCode).toBe(2)
})

test('lists registered repositories as a newline-delimited absolute-path stream', async () => {
  const box = await sandbox()
  const first = await box.root.mkdir('first')
  const second = await box.root.mkdir('second')
  await box.root.write(
    'first/.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/first"\n'
  )
  await box.root.write(
    'second/.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/second"\n'
  )
  await box.state.write(
    'ki/registry.toml',
    localRegistry([
      { key: 'second', repository: 'https://github.com/example/second', path: second },
      { key: 'first', repository: 'https://github.com/example/first', path: first }
    ])
  )

  const expected = { exitCode: 0, output: `${first}\n${second}\n` }
  expect(await box.run('ki registry list')).toEqual(expected)
  expect((await box.run('ki registry --estate list')).exitCode).toBe(2)
  expect(await box.run('ki registry --estate add --dry-run')).toEqual(
    await box.run('ki registry --estate add --dry-run')
  )
})

test('rejects relative repository registry paths in local state', async () => {
  const box = await sandbox()
  await box.state.write(
    'ki/registry.toml',
    'schema = 1\n[repositories."relative"]\nrepository = "https://github.com/example/relative"\npath = "relative-repository"\n'
  )

  const listed = await box.run('ki registry list')

  expect(listed).toEqual({
    exitCode: 1,
    output: `ki: error: local KI repository registry is invalid: repositories.relative path must be an absolute path\nnext: correct ${box.state.path}/ki/registry.toml, then run ki registry list\n`
  })
})

test('rejects malformed state records and conflicting local bindings', async () => {
  const box = await sandbox()
  const root = await realpath(box.project.path)
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/project"\n'
  )
  const list = (): Promise<{ readonly exitCode: number; readonly output: string }> => box.run('ki registry list')
  const invalid = async (contents: string, expected: string): Promise<void> => {
    await box.state.write('ki/registry.toml', contents)
    expect((await list()).output).toContain(expected)
  }

  await invalid('[broken\n', 'registry must be valid TOML')
  await invalid('schema = 2\nrepositories = {}\n', 'schema must equal 1')
  await invalid(
    'schema = 1\nrepositories = "not-a-table"\n',
    'repositories must be a table of keyed repository records'
  )
  await invalid(
    'schema = 1\nrepositories = ["not-a-table"]\n',
    'repositories must be a table of keyed repository records'
  )
  await invalid('schema = 1\nrepositories = { one = "not-a-table" }\n', 'repositories.one must be a table')
  await invalid(
    `schema = 1\nrepositories = { one = { repository = "https://github.com/example/one", path = ${JSON.stringify(root)}, extra = true } }\n`,
    'repositories.one has unrecognised key extra'
  )
  await invalid(
    `schema = 1\nrepositories = { one = { repository = "https://github.com/example/one", path = ${JSON.stringify(root)}, stores = "invalid" } }\n`,
    'repositories.one.stores must be a table'
  )
  await invalid(
    `schema = 1\n[repositories.one]\nrepository = "https://github.com/example/one"\npath = ${JSON.stringify(root)}\n\n[repositories.one.stores]\nsources = "relative"\nextra = true\n`,
    'repositories.one.stores has unrecognised key extra'
  )
  await invalid(
    `schema = 1\n[repositories.one]\nrepository = "https://github.com/example/one"\npath = ${JSON.stringify(root)}\n\n[repositories.one.stores]\n`,
    'repositories.one.stores must not be empty'
  )
  await invalid(
    `schema = 1\n[repositories.one]\nrepository = "https://github.com/example/one"\npath = ${JSON.stringify(root)}\n\n[repositories.one.stores]\nlegacy = "relative"\n`,
    'repositories.one.stores.legacy must be an absolute path'
  )
  await invalid(
    'schema = 1\n[repositories."Bad Key"]\nrepository = "not-a-url"\npath = "relative"\n',
    'repositories.Bad Key key must be a stable local repository name'
  )
  await invalid(
    `schema = 1\n[repositories."one"]\nrepository = "https://github.com/example/one"\npath = ${JSON.stringify(root)}\n\n[repositories."two"]\nrepository = "https://github.com/example/one"\npath = ${JSON.stringify(`${box.root.path}/two`)}\n`,
    'repositories repeats a repository'
  )

  const add = (): Promise<{ readonly exitCode: number; readonly output: string }> =>
    box.run(['ki', 'registry', '--repo', root, 'add'])
  await box.state.write(
    'ki/registry.toml',
    localRegistry([{ key: 'other', repository: 'https://github.com/example/project', path: `${box.root.path}/other` }])
  )
  expect((await add()).output).toContain('key other already identifies')
  await box.state.write(
    'ki/registry.toml',
    localRegistry([{ key: 'project', repository: 'https://github.com/example/other', path: `${box.root.path}/other` }])
  )
  expect((await add()).output).toContain('key project already identifies')
  await box.state.write(
    'ki/registry.toml',
    localRegistry([{ key: 'other', repository: 'https://github.com/example/other', path: root }])
  )
  expect((await add()).output).toContain(`path ${root} already identifies`)
})

test('rejects a symbolic-link registry file without following it', async () => {
  const box = await sandbox()
  await box.state.write('ki/actual-registry.toml', 'schema = 1\nrepositories = {}\n')
  await symlink(`${box.state.path}/ki/actual-registry.toml`, `${box.state.path}/ki/registry.toml`)

  expect(await box.run('ki registry list')).toEqual({
    exitCode: 1,
    output: `ki: error: local KI repository registry is invalid: registry must be a regular file\nnext: correct ${box.state.path}/ki/registry.toml, then run ki registry list\n`
  })
})

test('registers a Knowledge Base independently and preserves typed bindings', async () => {
  const box = await sandbox()
  const root = await realpath(box.project.path)
  const sources = await box.root.mkdir('sources')
  const legacy = await box.root.mkdir('legacy')
  const identity = 'https://github.com/example/knowledge'
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-kb]\n\n[skills.ki-repo]\nprimary_shape = "ki-repo-kb"\nrepository = "https://github.com/example/knowledge"\nrepo_type = "kb"\nstore_roles = ["notes", "sources"]\n'
  )
  const registered = `schema = 1

[repositories.project]
repository = ${JSON.stringify(identity)}
path = ${JSON.stringify(root)}

[repositories.project.stores]
sources = ${JSON.stringify(sources)}
legacy = ${JSON.stringify(legacy)}
`
  await box.state.write('ki/registry.toml', registered)

  expect((await box.run('ki registry add')).exitCode).toBe(0)
  expect(await box.state.read('ki/registry.toml')).toEqual(registered)
})

test('retires registry-owned source binding options', async () => {
  const box = await sandbox()
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-kb]\n\n[skills.ki-repo]\nprimary_shape = "ki-repo-kb"\nrepository = "https://github.com/example/knowledge"\nrepo_type = "kb"\nstore_roles = ["notes", "sources"]\n'
  )

  expect((await box.run('ki registry add --sources anywhere')).exitCode).toBe(2)
})

test('rejects every malformed store-role declaration through the store boundary', async () => {
  const box = await sandbox()
  const base =
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo-kb]\n\n[skills.ki-repo]\nrepository = "https://github.com/example/knowledge"\n'
  const cases = [
    ['repo_type = "project"\nstore_roles = ["notes"]', 'in a project repository may only be ["sources"]'],
    ['repo_type = "project"\nstore_roles = ["legacy"]', 'in a project repository may only be ["sources"]'],
    ['repo_type = "project"\nstore_roles = ["sources", "legacy"]', 'in a project repository may only be ["sources"]'],
    ['repo_type = "project"\nstore_roles = ["notes", "sources"]', 'in a project repository may only be ["sources"]'],
    // shared is a Knowledge Base's role only (KIND-1).
    [
      'repo_type = "project"\nstore_roles = ["shared"]',
      'may only be ["sources"]; notes, shared and legacy are a Knowledge Base\'s'
    ],
    ['repo_type = "project"\nstore_roles = ["sources", "shared"]', 'in a project repository may only be ["sources"]'],
    ['repo_type = "project"\nstore_roles = ["sources", "sources"]', 'store_roles must not repeat a store role'],
    ['repo_type = "project"\nstore_roles = []', 'store_roles must be a non-empty array of named stores'],
    ['repo_type = "kb"', 'store_roles must be a non-empty array of named stores'],
    [
      'repo_type = "kb"\nstore_roles = ["notes", "other"]',
      'store_roles may contain only notes, shared, sources, or legacy'
    ],
    // A role is a word, never a path, so a path naming the shared store is refused.
    [
      'repo_type = "kb"\nstore_roles = ["notes", "../hnr-shared"]',
      'store_roles may contain only notes, shared, sources, or legacy'
    ],
    ['repo_type = "kb"\nstore_roles = ["notes", "shared", "shared"]', 'store_roles must not repeat a store role'],
    ['repo_type = "kb"\nstore_roles = ["shared"]', 'store_roles must include notes'],
    ['repo_type = "kb"\nstore_roles = ["notes", "notes"]', 'store_roles must not repeat a store role'],
    ['repo_type = "kb"\nstore_roles = ["sources"]', 'store_roles must include notes']
  ] as const

  for (const [declaration, detail] of cases) {
    const shape = declaration.includes('repo_type = "kb"') ? 'ki-repo-kb' : 'ki-repo-project'
    await box.project.write('.ki.toml', `${base}${declaration}\nprimary_shape = "${shape}"\n`)
    const result = await box.run('ki repo store list')
    expect(result.exitCode).toBe(1)
    expect(result.output).toContain(detail)
  }
})

test('conformance registers a Knowledge Base independently and preserves existing store bindings', async () => {
  const box = await sandbox()
  const root = await realpath(box.project.path)
  const other = await box.root.mkdir('other')
  const sources = await box.root.mkdir('sources')
  await box.config.write('ki/config.toml', localConfiguration)
  await box.project.write(
    '.ki.toml',
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-kb]\n\n[skills.ki-repo]\nprimary_shape = "ki-repo-kb"\nrepository = "https://github.com/example/knowledge"\nrepo_type = "kb"\nstore_roles = ["notes", "sources"]\n'
  )
  await box.setupExampleBackpack({ name: 'ki-repo', rubric })

  expect((await box.run('ki repo conform')).exitCode).toBe(0)
  expect(await box.state.read('ki/registry.toml')).toContain(`path = ${JSON.stringify(root)}`)

  await box.state.write('ki/registry.toml', 'schema = 1\nrepositories = {}\nextra = true\n')
  expect(await box.run('ki repo conform')).toEqual({
    exitCode: 1,
    output: `ki: error: local KI repository registry is invalid: unrecognised key extra\nnext: correct ${box.state.path}/ki/registry.toml, then run ki registry list\n`
  })
  const registered = `schema = 1

[repositories.other]
repository = "https://github.com/example/other"
path = ${JSON.stringify(other)}

[repositories.project]
repository = "https://github.com/example/knowledge"
path = ${JSON.stringify(root)}

[repositories.project.stores]
sources = ${JSON.stringify(sources)}
`
  await box.state.write('ki/registry.toml', registered)

  expect((await box.run('ki repo conform')).exitCode).toBe(0)
  expect(await box.state.read('ki/registry.toml')).toEqual(registered)
})
