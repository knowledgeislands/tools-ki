import { realpath, rm, symlink, unlink } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { sandbox } from '../_cli_helper.ts'

describe('[ki doctor]', () => {
  test('shares diagnostic host context and counts each completed check exactly once', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    const options = {
      installationProvenance: 'local' as const,
      platform: 'linux' as const,
      architecture: 'arm64',
      runtime: 'Bun 1.4.1'
    }
    const diag = await box.run('ki diag', options)
    const doctor = await box.run('ki doctor', options)
    for (const label of [
      'Tool: ki',
      'Installation: local',
      'Platform: linux',
      'Architecture: arm64',
      'Runtime: Bun 1.4.1',
      'Configuration: valid'
    ]) {
      expect(diag.output).toContain(label)
      expect(doctor.output).toContain(label)
    }
    expect(doctor.output).toContain('Verdict: healthy')
    const checks = Number(doctor.output.match(/checks \((\d+)\)/)?.[1])
    const totals = doctor.output.match(/pass=(\d+) warn=(\d+) fail=(\d+) skipped=(\d+)/)
    expect(totals?.slice(1).reduce((sum, value) => sum + Number(value), 0)).toBe(checks)
  })
  test('reports missing configuration in human form', async () => {
    const box = await sandbox()
    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain('╭─ KI DOCTOR')
    expect(doctor.output).toContain('├─ checks (4)\n│  ├─ ✗ Configuration: missing; run ki bootstrap')
    expect(doctor.output).toContain('Configuration: missing')
    expect(doctor.output).toContain('Verdict: unhealthy')
    expect(doctor.output).toContain('Checks: pass=1 warn=0 fail=1 skipped=2')
    expect(doctor.output).toContain('freshness not checked')
    expect(doctor.output).not.toContain('ki: error:')
    expect(doctor.exitCode).toBe(1)
  })

  test('reports direct-CWD legacy .ki-meta and .ki structures without repository discovery', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    await box.project.mkdir('.ki-meta')
    await box.project.mkdir('.ki')

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain(
      '✗ Legacy repository state: .ki-meta/, .ki/ detected; remove after migrating to .ki.toml'
    )
    expect(doctor.exitCode).toBe(1)
  })

  test('validates a direct-CWD repository configuration without resolving skills or repositories', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n')

    const valid = await box.run('ki doctor')
    await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.repository]\n')
    const legacyDeclaration = await box.run('ki doctor')
    await rm(`${box.project.path}/.ki.toml`)
    await box.project.mkdir('.ki.toml')
    const directory = await box.run('ki doctor')
    await rm(`${box.project.path}/.ki.toml`, { recursive: true })
    await box.root.write('linked-config.toml', '# config\n')
    await symlink(`${box.root.path}/linked-config.toml`, `${box.project.path}/.ki.toml`)
    const symbolic = await box.run('ki doctor')

    expect(valid).toEqual({
      exitCode: 0,
      output: expect.stringContaining('✓ Repository declaration: 0 declared skills')
    })
    expect(legacyDeclaration.output).toContain(
      '✗ Repository declaration: declared skill repository must be [skills.<prefix>-<name>]'
    )
    expect(directory.output).toContain('✗ Repository declaration: .ki.toml must be a regular file')
    expect(symbolic.output).toContain('✗ Repository declaration: .ki.toml must be a regular file')
  })

  test('reports broken environment with invalid config and missing backpack', async () => {
    const box = await sandbox()
    const invalidConfig = `schema = 2
[agents]
ids = ["claude-code"]

[backpacks]
ids = ["nonexistent/backpack"]
`
    await box.config.write('ki/config.toml', invalidConfig)

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain('✗ Configuration')
    expect(doctor.output).toContain('✗ Backpack inventory')
    expect(doctor.exitCode).toBe(1)
  })

  test('reports missing user skills when agent home is not a physical directory', async () => {
    const box = await sandbox()
    // Write a valid config but don't create the agent home directory
    await box.config.write(
      'ki/config.toml',
      `schema = 1

[agents]
ids = [
  "claude-code",
]

[backpacks]
ids = [
  "knowledgeislands/ki-agent-backpack",
]

[skills]
`
    )

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain('✓ Configuration')
    // Agent check should fail since home doesn't exist
    expect(doctor.output).toContain('✗ Agent')
    expect(doctor.exitCode).toBe(1)
  })

  test('reports a backpack inventory failure when the installed backpacks directory is malformed', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    // A non-directory entry directly under ki/backpacks is an unsafe owner entry.
    await box.data.write('ki/backpacks/not-a-directory', 'x')

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain(
      '✗ Backpack inventory: installed backpacks directory contains an unsafe owner entry'
    )
    expect(doctor.exitCode).toBe(1)
  })

  test('reports an agents failure when configuration names an unknown agent', async () => {
    const box = await sandbox()
    await box.config.write(
      'ki/config.toml',
      `schema = 1

[agents]
ids = [
  "unknown-agent",
]

[backpacks]
ids = [
  "knowledgeislands/ki-agent-backpack",
]

[skills]
`
    )

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain('✗ Agents: unknown agent unknown-agent; use claude-code or chatgpt-codex')
    expect(doctor.output).toContain('○ User skills: agents are unavailable')
    expect(doctor.exitCode).toBe(1)
  })

  test('reports a configured skill whose active source cannot be resolved', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    const linked = await box.root.mkdir('linked-but-unresolved')
    await box.home.mkdir('.claude/skills')
    await symlink(linked, `${box.home.path}/.claude/skills/ki-example`, 'dir')
    await box.config.write(
      'ki/config.toml',
      `schema = 1

[agents]
ids = ["claude-code"]

[backpacks]
ids = []

[skills.ki-example]
backpack = "example/backpack"
`
    )

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain(
      '✗ User skill ki-example: configured skill cannot be resolved from the active source example/backpack'
    )
    expect(doctor.exitCode).toBe(1)
  })

  test('reports a configured skill whose resolved link is absent', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    await unlink(`${box.home.path}/.claude/skills/ki-recap`)

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain('✗ User skill ki-recap: not linked for every compatible configured agent')
    expect(doctor.exitCode).toBe(1)
  })

  test('accepts a runtime-bound user skill linked only into compatible agents', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.setupAgentHome('chatgpt-codex')
    await box.setupExampleBackpack({ name: 'example-skill', prefix: 'example' })
    await box.data.write(
      'ki/backpacks/example/backpack/skills/example-skill/SKILL.md',
      '---\nname: example-skill\nki-depends-on: []\nki-supported-runtimes: [chatgpt-codex]\n---\n'
    )
    await box.run('ki bootstrap')
    await box.run('ki skill add example-skill')

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain('✓ User skill example-skill: linked')
    expect(doctor.exitCode).toBe(0)
  })

  test('reports a runtime-bound user skill with no compatible configured agent', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.setupExampleBackpack({ name: 'example-skill', prefix: 'example' })
    await box.data.write(
      'ki/backpacks/example/backpack/skills/example-skill/SKILL.md',
      '---\nname: example-skill\nki-depends-on: []\nki-supported-runtimes: [chatgpt-codex]\n---\n'
    )
    await box.config.write(
      'ki/config.toml',
      `schema = 1

[agents]
ids = ["claude-code"]

[backpacks]
ids = ["example/backpack"]

[skills.example-skill]
backpack = "example/backpack"
`
    )

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain('✗ User skill example-skill: no compatible configured agent')
    expect(doctor.exitCode).toBe(1)
  })

  test('reports an empty quoted skill key as an invalid managed user-skill identity', async () => {
    const box = await sandbox()
    await box.config.write(
      'ki/config.toml',
      `schema = 1

[agents]
ids = []

[backpacks]
ids = []

[skills.""]
backpack = "example/backpack"
`
    )

    const doctor = await box.run('ki doctor')

    expect(doctor).toEqual({
      exitCode: 1,
      output: expect.stringContaining('✓ Configuration:')
    })
    expect(doctor.output).toContain('✗ User skill example/backpack:: invalid identity')
  })

  test('exits zero for a complete report with only passing checks', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')

    const doctor = await box.run('ki doctor')

    expect(doctor).toEqual({
      exitCode: 0,
      output: expect.not.stringContaining('✗')
    })
  })

  test('checks no binding for a shared store, which the host links itself', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    const path = await box.root.mkdir('kb/host')
    await box.root.write(
      'kb/host/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-kb]\n\n[skills.ki-repo]\nprimary_shape = "ki-repo-kb"\nrepository = "https://github.com/example/host"\nrepo_type = "kb"\nstore_roles = ["notes", "shared", "sources"]\n'
    )
    await box.state.write(
      'ki/registry.toml',
      `schema = 1\n\n[repositories.host]\nrepository = "https://github.com/example/host"\npath = ${JSON.stringify(path)}\nabsent_stores = ["sources"]\n`
    )

    const doctor = await box.run('ki doctor')

    expect(doctor.exitCode).toBe(0)
    expect(doctor.output).toContain('✓ Stores: 1 declared stores available or absent by choice')
    expect(doctor.output).not.toContain('shared')
    expect(doctor.output).toMatch(/warn=0 fail=0/)
  })

  test('warns once per unavailable declared store without changing the exit code', async () => {
    const box = await sandbox()
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    const names = ['alpha', 'beta', 'gamma', 'delta']
    const entries: [string, string][] = []
    for (const name of names) {
      const path = await box.root.mkdir(`kb/${name}`)
      await box.root.write(
        `kb/${name}/.ki.toml`,
        // gamma claims to be a Capital without territory metadata, so only its suggested path is lost.
        `[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-kb]\n\n[skills.ki-repo]\nprimary_shape = "ki-repo-kb"\nrepository = "https://github.com/example/${name}"\n${name === 'gamma' ? 'capital = "https://github.com/example/gamma"\n' : ''}repo_type = "kb"\nstore_roles = ["notes", "sources", "legacy"]\n`
      )
      entries.push([
        name,
        `[repositories.${name}]\nrepository = "https://github.com/example/${name}"\npath = ${JSON.stringify(path)}\n`
      ])
    }
    const unreadable = await box.root.mkdir('kb/unreadable')
    const registry = (extra = (_name: string) => '') =>
      `schema = 1\n\n${entries.map(([name, entry]) => `${entry}${extra(name)}`).join('\n')}\n[repositories.unreadable]\nrepository = "https://github.com/example/unreadable"\npath = ${JSON.stringify(unreadable)}\n`
    await box.state.write('ki/registry.toml', registry())

    const unbound = await box.run('ki doctor')

    expect(unbound.exitCode).toBe(0)
    expect(unbound.output.match(/! Store /g)).toHaveLength(8)
    const alpha = await realpath(`${box.root.path}/kb/alpha`)
    expect(unbound.output).toContain(
      `! Store sources of ${alpha}: unavailable on this host (not bound); fix: ki repo --repo ${alpha} store bind sources <absolute-path> --write, or ki repo --repo ${alpha} store absent sources --write`
    )
    expect(unbound.output).toMatch(/warn=8 fail=0/)

    await box.state.write(
      'ki/registry.toml',
      registry(() => 'absent_stores = ["legacy", "sources"]\n')
    )
    const absent = await box.run('ki doctor')
    expect(absent.exitCode).toBe(0)
    expect(absent.output).toContain('✓ Stores: 8 declared stores available or absent by choice')
    expect(absent.output).toMatch(/warn=0 fail=0/)

    const sources = await box.root.mkdir('sources')
    await box.state.write(
      'ki/registry.toml',
      registry(
        (name) => `absent_stores = ["legacy"]\n\n[repositories.${name}.stores]\nsources = ${JSON.stringify(sources)}\n`
      )
    )
    expect((await box.run('ki doctor')).output).toContain('✓ Stores: 8 declared stores available or absent by choice')

    await box.state.write('ki/registry.toml', 'schema = 1\nextra = true\n')
    expect((await box.run('ki doctor')).output).toContain('Stores: local KI repository registry is invalid')
  })

  test('reports a wrong managed user-skill target while local development is active', async () => {
    const box = await sandbox()
    const backpackPath = await box.setupLocalCanonicalBackpack('dev/current/knowledgeislands/ki-agent-backpack')
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    await box.run(`ki dev local set knowledgeislands/ki-agent-backpack ${backpackPath}`)
    await box.run('ki dev local on')
    const link = `${box.home.path}/.claude/skills/ki-recap`
    await unlink(link)
    await symlink(`${box.root.path}/missing-ki-recap`, link, 'dir')

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain(`✓ Local development knowledgeislands/ki-agent-backpack: active ${backpackPath}`)
    expect(doctor.output).toContain('✗ User skill ki-recap: link target does not match local development source')
    expect(doctor.exitCode).toBe(1)
  })

  test('reports a canonical backpack root that points away from the configured local source', async () => {
    const box = await sandbox()
    const backpackPath = await box.setupLocalCanonicalBackpack('dev/current/knowledgeislands/ki-agent-backpack')
    const otherBackpackPath = await box.setupLocalCanonicalBackpack('dev/other/knowledgeislands/ki-agent-backpack')
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    await box.run(`ki dev local set knowledgeislands/ki-agent-backpack ${backpackPath}`)
    await box.run('ki dev local on')
    const link = `${box.data.path}/ki/backpacks/knowledgeislands/ki-agent-backpack`
    await unlink(link)
    await symlink(otherBackpackPath, link, 'dir')

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain(
      '✗ Local development knowledgeislands/ki-agent-backpack: active root does not match the configured local source'
    )
    expect(doctor.exitCode).toBe(1)
  })

  test('reports a broken remembered source while local development is active', async () => {
    const box = await sandbox()
    const backpackPath = await box.setupLocalCanonicalBackpack('dev/knowledgeislands/ki-agent-backpack')
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    await box.run(`ki dev local set knowledgeislands/ki-agent-backpack ${backpackPath}`)
    await box.run('ki dev local on')
    await rm(`${backpackPath}/skills/change-management/ki-recap/SKILL.md`)

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain(
      '✗ Local development knowledgeislands/ki-agent-backpack: local backpack knowledgeislands/ki-agent-backpack does not provide ki-keystone'
    )
    expect(doctor.exitCode).toBe(1)
  })

  test('reports unresolved skills when the unified active backpack inventory is unavailable', async () => {
    const box = await sandbox()
    const backpackPath = await box.setupLocalCanonicalBackpack('dev/knowledgeislands/ki-agent-backpack')
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    await box.run(`ki dev local set knowledgeislands/ki-agent-backpack ${backpackPath}`)
    await box.run('ki dev local on')
    await box.data.write('ki/backpacks/not-a-directory', 'x')

    const doctor = await box.run('ki doctor')

    expect(doctor.output).toContain(
      '✗ Backpack inventory: installed backpacks directory contains an unsafe owner entry'
    )
    expect(doctor.output).toContain(
      '✗ User skill ki-recap: configured skill cannot be resolved from the active source knowledgeislands/ki-agent-backpack'
    )
    expect(doctor.exitCode).toBe(1)
  })

  test('checks installed sources when a remembered local source is off', async () => {
    const box = await sandbox()
    const backpackPath = await box.setupLocalCanonicalBackpack('dev/knowledgeislands/ki-agent-backpack')
    await box.setupAgentHome('claude-code')
    await box.run('ki bootstrap')
    await box.run(`ki dev local set knowledgeislands/ki-agent-backpack ${backpackPath}`)
    const link = `${box.home.path}/.claude/skills/ki-recap`
    await unlink(link)
    await symlink(`${backpackPath}/skills/change-management/ki-recap`, link, 'dir')

    const doctor = await box.run('ki doctor')

    expect(doctor.output).not.toContain('Local development')
    expect(doctor.output).toContain('✗ User skill ki-recap: link target does not match installed backpack source')
    expect(doctor.exitCode).toBe(1)
  })
})
