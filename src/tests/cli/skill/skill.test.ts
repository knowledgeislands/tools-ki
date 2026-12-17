import { lstat, mkdir, realpath, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'

describe('[ki skill]', () => {
  const canonicalBackpack = 'knowledgeislands/ki-agent-backpack'
  const setupKiBackpack = async (
    box: Sandbox,
    options: { readonly rubric?: string; readonly name?: string } = {}
  ): Promise<void> => {
    await box.setupCanonicalBackpack()
    await box.setupExampleBackpack({ ...options, identifier: canonicalBackpack })
  }

  const bootstrapClaudeCode = async (box: Sandbox): Promise<void> => {
    await box.setupAgentHome('claude-code')
    await setupKiBackpack(box)
    await box.run('ki bootstrap')
  }

  test('rejects unknown nested syntax before skill help while retaining valid help', async () => {
    const box = await sandbox()
    const subcommand = await box.run('ki skill repo')
    const subcommandWithHelp = await box.run('ki skill repo -h')
    const unknownSubcommand = await box.run('ki skill unknown')
    const option = await box.run('ki skill --repo')
    const shortOptionWithHelp = await box.run('ki skill -x -h')
    const optionWithHelp = await box.run('ki skill add ki-example --repo -h')
    const help = await box.run('ki skill -h')

    for (const result of [subcommand, subcommandWithHelp]) {
      expect(result.exitCode).toBe(2)
      expect(result.output).toContain("ki: error: unknown subcommand 'repo' for 'ki skill'\n")
      expect(result.output).toBe(unknownSubcommand.output.replace("'unknown'", "'repo'"))
      expect(result.output).toContain('Usage: ki skill [options] [command]')
    }
    expect(option.exitCode).toBe(2)
    expect(option.output).toContain("ki: error: unknown option '--repo' for 'ki skill'\n")
    expect(option.output).toContain('Usage: ki skill')
    expect(shortOptionWithHelp.exitCode).toBe(2)
    expect(shortOptionWithHelp.output).toContain("ki: error: unknown option '-x' for 'ki skill'\n")
    expect(shortOptionWithHelp.output).toContain('Usage: ki skill')
    expect(optionWithHelp.exitCode).toBe(2)
    expect(optionWithHelp.output).toContain("ki: error: unknown option '--repo' for 'ki skill add'\n")
    expect(optionWithHelp.output).toContain('Usage: ki skill add [options] <skill>')
    expect(help.exitCode).toBe(0)
    expect(help.output).toContain('Usage: ki skill [options] [command]')
    expect(help.output).toContain('add [options] <skill>')
    expect(help.output).not.toContain('ki: error:')
  })

  describe('qualified skill names', () => {
    test('add and remove accept <owner>/<backpack>:<skill>, and an unknown owner or skill is not found', async () => {
      const box = await sandbox()
      await box.setupAgentHome('claude-code')
      await setupKiBackpack(box)
      await box.run('ki bootstrap')

      const added = await box.run(`ki skill add ${canonicalBackpack}:ki-example`)
      expect(added.output).toBe('ki skill add: linked ki-example for claude-code\n')
      expect(await box.home.isSymlink('.claude/skills/ki-example')).toBe(true)

      const stranger = await box.run('ki skill add someone/else:ki-example')
      expect(stranger.exitCode).toBe(1)
      expect(stranger.output).toContain('no installed backpack provides skill someone/else:ki-example')
      const missing = await box.run(`ki skill add ${canonicalBackpack}:ki-missing`)
      expect(missing.output).toContain(`no installed backpack provides skill ${canonicalBackpack}:ki-missing`)

      const removed = await box.run(`ki skill remove ${canonicalBackpack}:ki-example`)
      expect(removed.exitCode).toBe(0)
      await expect(box.home.isSymlink('.claude/skills/ki-example')).rejects.toThrow()
    })
  })

  describe('user scope', () => {
    test('activates portable and runtime-bound skills only for compatible configured agents', async () => {
      const portable = await sandbox()
      await portable.setupAgentHome('claude-code')
      await portable.setupAgentHome('chatgpt-codex')
      await setupKiBackpack(portable)
      await portable.run('ki bootstrap')

      const portableAdded = await portable.run('ki skill add ki-example')

      expect(portableAdded).toEqual({
        exitCode: 0,
        output: 'ki skill add: linked ki-example for claude-code, chatgpt-codex\n'
      })
      expect(await portable.home.isSymlink('.claude/skills/ki-example')).toBe(true)
      expect(await portable.home.isSymlink('.agents/skills/ki-example')).toBe(true)

      const chatgptCodex = await sandbox()
      await chatgptCodex.setupAgentHome('claude-code')
      await chatgptCodex.setupAgentHome('chatgpt-codex')
      await setupKiBackpack(chatgptCodex)
      await chatgptCodex.data.write(
        `ki/backpacks/${canonicalBackpack}/skills/ki-example/SKILL.md`,
        '---\nname: ki-example\nki-depends-on: []\nki-supported-runtimes: [chatgpt-codex]\n---\n'
      )
      await chatgptCodex.run('ki bootstrap')

      const chatgptCodexAdded = await chatgptCodex.run('ki skill add ki-example')

      expect(chatgptCodexAdded).toEqual({ exitCode: 0, output: 'ki skill add: linked ki-example for chatgpt-codex\n' })
      await expect(lstat(join(chatgptCodex.home.path, '.claude', 'skills', 'ki-example'))).rejects.toThrow()
      expect(await chatgptCodex.home.isSymlink('.agents/skills/ki-example')).toBe(true)
    })

    test('refuses incompatible or invalid runtime metadata before mutating user state', async () => {
      const incompatible = await sandbox()
      await incompatible.setupAgentHome('claude-code')
      await setupKiBackpack(incompatible)
      await incompatible.data.write(
        `ki/backpacks/${canonicalBackpack}/skills/ki-example/SKILL.md`,
        '---\nname: ki-example\nki-depends-on: []\nki-supported-runtimes: [chatgpt-codex]\n---\n'
      )
      await incompatible.run('ki bootstrap')

      const refused = await incompatible.run('ki skill add ki-example')

      expect(refused).toEqual({
        exitCode: 1,
        output: 'ki: error: skill ki-example is incompatible with every configured agent\n'
      })
      await expect(lstat(join(incompatible.home.path, '.claude', 'skills', 'ki-example'))).rejects.toThrow()
      expect(await incompatible.config.read('ki/config.toml')).not.toContain('[skills.ki-example]')

      const invalid = await sandbox()
      await invalid.setupAgentHome('claude-code')
      await setupKiBackpack(invalid)
      await invalid.data.write(
        `ki/backpacks/${canonicalBackpack}/skills/ki-example/SKILL.md`,
        '---\nname: ki-example\nki-depends-on: []\nki-supported-runtimes: []\n---\n'
      )
      await invalid.run('ki bootstrap')

      const invalidResult = await invalid.run('ki skill add ki-example')

      expect(invalidResult.output).toContain('must declare ki-supported-runtimes as a non-empty flow list')
    })

    test('removes stale managed links from every configured agent after compatibility narrows', async () => {
      const box = await sandbox()
      await box.setupAgentHome('claude-code')
      await box.setupAgentHome('chatgpt-codex')
      await setupKiBackpack(box)
      await box.run('ki bootstrap')
      await box.run('ki skill add ki-example')
      await box.data.write(
        `ki/backpacks/${canonicalBackpack}/skills/ki-example/SKILL.md`,
        '---\nname: ki-example\nki-depends-on: []\nki-supported-runtimes: [claude-code]\n---\n'
      )

      const removed = await box.run('ki skill remove ki-example')

      expect(removed).toEqual({
        exitCode: 0,
        output: 'ki skill remove: unlinked ki-example for claude-code, chatgpt-codex\n'
      })
      await expect(lstat(join(box.home.path, '.claude', 'skills', 'ki-example'))).rejects.toThrow()
      await expect(lstat(join(box.home.path, '.agents', 'skills', 'ki-example'))).rejects.toThrow()
    })

    test('links and declares a user skill, then unlinks and undeclares it', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      const link = join(box.home.path, '.claude', 'skills', 'ki-example')
      const source = join(
        box.data.path,
        'ki',
        'backpacks',
        'knowledgeislands',
        'ki-agent-backpack',
        'skills',
        'ki-example'
      )

      const added = await box.run('ki skill add ki-example')
      const linkStat = await lstat(link)
      const linkTarget = await realpath(link)
      const sourceTarget = await realpath(source)
      const configAfterAdd = await box.config.read('ki/config.toml')
      expect(added).toEqual({ exitCode: 0, output: 'ki skill add: linked ki-example for claude-code\n' })
      expect(linkStat.isSymbolicLink()).toBe(true)
      expect(linkTarget).toBe(sourceTarget)
      expect(configAfterAdd).toContain('[skills.ki-example]\nbackpack = "knowledgeislands/ki-agent-backpack"')

      const removed = await box.run('ki skill remove ki-example')
      const configAfterRemove = await box.config.read('ki/config.toml')
      expect(removed).toEqual({ exitCode: 0, output: 'ki skill remove: unlinked ki-example for claude-code\n' })
      await expect(lstat(link)).rejects.toThrow()
      expect(configAfterRemove).not.toContain('ki-example')

      const repeated = await box.run('ki skill remove ki-example')
      expect(repeated).toEqual({
        exitCode: 0,
        output: 'ki skill remove: no KI-managed link for ki-example for claude-code\n'
      })
    })

    test('re-points a divergent KI-managed user link only under --replace', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      const decoy = join(box.root.path, 'decoy')
      await mkdir(decoy, { recursive: true })
      const link = join(box.home.path, '.claude', 'skills', 'ki-example')
      await symlink(decoy, link, 'dir')

      const refused = await box.run('ki skill add ki-example')
      const linkTargetBeforeReplace = await realpath(link)
      const decoyTarget = await realpath(decoy)
      expect(refused.exitCode).toBe(1)
      expect(refused.output).toContain('points elsewhere; pass --replace to re-point')
      expect(linkTargetBeforeReplace).toBe(decoyTarget)

      const replaced = await box.run('ki skill add ki-example --replace')
      const linkTargetAfterReplace = await realpath(link)
      const sourceTarget = await realpath(
        join(box.data.path, 'ki', 'backpacks', 'knowledgeislands', 'ki-agent-backpack', 'skills', 'ki-example')
      )
      expect(replaced).toEqual({ exitCode: 0, output: 'ki skill add: linked ki-example for claude-code\n' })
      expect(linkTargetAfterReplace).toBe(sourceTarget)
    })

    test('refuses to adopt a foreign user skill directory', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      await mkdir(join(box.home.path, '.claude', 'skills', 'ki-example'), { recursive: true })

      const guarded = await box.run('ki skill add ki-example')
      expect(guarded.exitCode).toBe(1)
      expect(guarded.output).toContain('is not KI-managed')
    })

    test('re-points a dangling KI-managed link only under --replace', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      const link = join(box.home.path, '.claude', 'skills', 'ki-example')
      await box.run('ki skill add ki-example')
      await unlink(link)
      await symlink(join(box.root.path, 'missing-skill'), link, 'dir')

      const refused = await box.run('ki skill add ki-example')
      const replaced = await box.run('ki skill add ki-example --replace')

      expect(refused.output).toContain('points elsewhere; pass --replace to re-point')
      expect(replaced).toEqual({ exitCode: 0, output: 'ki skill add: linked ki-example for claude-code\n' })
    })

    test('refuses removal when a configured agent home is missing', async () => {
      const box = await sandbox()
      await box.config.write(
        'ki/config.toml',
        `schema = 1

[agents]
ids = ["claude-code"]

[backpacks]
ids = []

[skills]
`
      )

      const removed = await box.run('ki skill remove ki-example')

      expect(removed).toEqual({ exitCode: 1, output: 'ki: error: claude-code user directory must be a directory\n' })
    })

    test('refuses to remove a foreign user skill directory', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      const link = join(box.home.path, '.claude', 'skills', 'ki-example')
      await box.run('ki skill add ki-example')
      await unlink(link)
      await mkdir(link)

      const removed = await box.run('ki skill remove ki-example')

      expect(removed.output).toContain('claude-code ki-example skill is not KI-managed')
    })

    test('reports an unavailable skill and an installed backpack prefix collision', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)

      const unavailable = await box.run('ki skill add not-installed')
      await box.data.write('ki/backpacks/other/backpack/.ki.toml', '[skills.ki-repo-backpack]\nprefix = "ki"\n')
      await box.data.write(
        'ki/backpacks/other/backpack/skills/ki-example/SKILL.md',
        '---\nname: ki-example\nki-depends-on: []\n---\n'
      )
      const ambiguous = await box.run('ki skill add ki-example')

      expect(unavailable.output).toContain('no installed backpack provides skill not-installed')
      expect(ambiguous.output).toContain('backpack prefix ki is already owned by installed backpack')
    })
  })

  describe('repository scope', () => {
    test('rejects missing, malformed, and unsupported repository runtime declarations before mutation', async () => {
      const run = async (configuration: string): Promise<{ readonly output: string; readonly declared: string }> => {
        const box = await sandbox()
        await box.setupAgentHome('claude-code')
        await box.setupExampleBackpack()
        await box.project.write('.ki.toml', configuration)
        await box.run('ki bootstrap')
        const result = await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)
        return { output: result.output, declared: await box.project.read('.ki.toml') }
      }

      const missing = await run('[repo]\nbackpacks = ["example/backpack"]\n\n[other]\nvalue = true\n')
      const malformed = await run(
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = []\n'
      )
      const unsupported = await run(
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["other"]\n'
      )
      const repeated = await run(
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["chatgpt-codex", "chatgpt-codex"]\n'
      )
      const retired = await run(
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["codex"]\n'
      )
      const invalidToml = await run('[ki-repo\n')

      expect(missing.output).toContain('must declare the repository runtime set')
      expect(malformed.output).toContain('must be a non-empty array')
      expect(unsupported.output).toContain('may contain only claude-code, claude-desktop, or chatgpt-codex')
      expect(repeated.output).toContain('repeats a runtime')
      expect(retired.output).toContain('codex is retired; use chatgpt-codex')
      expect(invalidToml.output).toContain('.ki.toml must be valid TOML')
      expect(
        [missing, malformed, unsupported, repeated, invalidToml].every(
          (result) => !result.declared.includes('[skills.ki-example]')
        )
      ).toBe(true)
    })

    test('intersects repository and skill runtimes before linking or declaring', async () => {
      const box = await sandbox()
      await box.setupAgentHome('claude-code')
      await box.setupAgentHome('chatgpt-codex')
      await setupKiBackpack(box)
      await box.data.write(
        `ki/backpacks/${canonicalBackpack}/skills/ki-example/SKILL.md`,
        '---\nname: ki-example\nki-depends-on: []\nki-supported-runtimes: [chatgpt-codex]\n---\n'
      )
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["chatgpt-codex"]\n'
      )
      await box.run('ki bootstrap')

      const added = await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)

      expect(added.output).toContain('for chatgpt-codex\n')
      expect(await box.project.isSymlink('.agents/skills/ki-example')).toBe(true)
      await expect(lstat(join(box.project.path, '.claude', 'skills', 'ki-example'))).rejects.toThrow()

      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n'
      )
      const refused = await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)

      expect(refused).toEqual({
        exitCode: 1,
        output: "ki: error: skill ki-example is incompatible with this repository's configured agents\n"
      })
      expect(await box.project.isSymlink('.agents/skills/ki-example')).toBe(true)
      expect((await box.project.read('.ki.toml')).includes('[skills.ki-example]')).toBe(false)
    })

    test('rejects non-directory repositories and missing or symbolic repository configuration files', async () => {
      const box = await sandbox()
      await box.root.write('not-a-repository', 'not a directory\n')
      const missing = await box.root.mkdir('missing-configuration')
      const linked = await box.root.mkdir('linked-configuration')
      await box.root.write('repository-configuration.toml', '# external\n')
      await symlink(`${box.root.path}/repository-configuration.toml`, `${linked}/.ki.toml`)

      const file = await box.run(`ki repo --repo ${box.root.path}/not-a-repository skill add ki-example`)
      const nonexistent = await box.run(`ki repo --repo ${box.root.path}/does-not-exist skill add ki-example`)
      const absent = await box.run(`ki repo --repo ${missing} skill add ki-example`)
      const symbolic = await box.run(`ki repo --repo ${linked} skill add ki-example`)

      expect(file).toEqual({ exitCode: 2, output: 'ki: error: --repo must be an existing directory\n' })
      expect(nonexistent).toEqual({ exitCode: 2, output: 'ki: error: --repo must be an existing directory\n' })
      expect(absent).toEqual({
        exitCode: 2,
        output: 'ki: error: --repo must name a repository containing .ki.toml\n'
      })
      expect(symbolic.exitCode).toBe(2)
      expect(symbolic.output).toContain('/.ki.toml must be a regular file')
    })

    test('links and declares a repository skill, then removes and undeclares it', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      await writeFile(
        join(box.project.path, '.ki.toml'),
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n'
      )
      const projectRoot = await realpath(box.project.path)
      const link = join(projectRoot, '.claude', 'skills', 'ki-example')

      const added = await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)
      const linkStat = await lstat(link)
      const configAfterAdd = await box.project.read('.ki.toml')
      expect(added).toEqual({
        exitCode: 0,
        output: `ki repo skill add: linked ki-example into ${projectRoot} for claude-code\n`
      })
      expect(linkStat.isSymbolicLink()).toBe(true)
      expect(configAfterAdd).toContain('[skills.ki-example]')

      const removed = await box.run(`ki repo --repo ${box.project.path} skill remove ki-example`)
      const configAfterRemove = await box.project.read('.ki.toml')
      expect(removed).toEqual({
        exitCode: 0,
        output: `ki repo skill remove: removed ki-example in ${projectRoot} for claude-code\n`
      })
      await expect(lstat(link)).rejects.toThrow()
      expect(configAfterRemove).not.toContain('[skills.ki-example]')

      const repeated = await box.run(`ki repo --repo ${box.project.path} skill remove ki-example`)
      expect(repeated).toEqual({
        exitCode: 0,
        output: `ki repo skill remove: no KI-managed link or declaration for ki-example in ${projectRoot} for claude-code\n`
      })
    })

    test('removes a repository skill declared under any legal spelling of its table header', async () => {
      // The declaration is located by parsing the file and removed by editing its text. TOML spells
      // the same key as a basic string, a literal string, or with whitespace inside the brackets, so
      // a header this tool did not write must still be recognised — otherwise the projections go and
      // the declaration stays, behind a successful exit.
      const spellings = [
        '[skills.ki-example]',
        '[skills."ki-example"]',
        "[skills.'ki-example']",
        '[ skills.ki-example ]'
      ]
      for (const spelling of spellings) {
        const box = await sandbox()
        await bootstrapClaudeCode(box)
        await setupKiBackpack(box)
        await setupKiBackpack(box, { name: 'ki-repo' })
        // The decoy line looks like a table header and is not one, because it sits inside a
        // multi-line string. Read alone it is not valid TOML, so the key reader must decline it
        // rather than fail the removal.
        await writeFile(
          join(box.project.path, '.ki.toml'),
          `[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\nnotes = """\n[not a header]\n"""\n\n${spelling}\n`
        )
        const projectRoot = await realpath(box.project.path)

        const removed = await box.run(`ki repo --repo ${box.project.path} skill remove ki-example`)

        expect(removed).toEqual({
          exitCode: 0,
          output: `ki repo skill remove: removed ki-example in ${projectRoot} for claude-code\n`
        })
        expect(await box.project.read('.ki.toml')).not.toContain('ki-example')
      }
    })

    test('refuses a repository skill removal when the declaration cannot be found in the file text', async () => {
      // The parser and the text editor must agree about the same file. Where they cannot — here a
      // header whose key the grammar rejects outright — the command fails rather than reporting a
      // removal it did not perform.
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      await setupKiBackpack(box)
      await setupKiBackpack(box, { name: 'ki-repo' })
      const configuration = join(box.project.path, '.ki.toml')
      await writeFile(
        configuration,
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n\n[skills.ki-example]\n'
      )
      await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)
      // Replace the header with an inline table under [skills] carrying the same key, which parses
      // to the same declaration but presents no [skills.ki-example] header for the editor to remove.
      await writeFile(
        configuration,
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills]\nki-example = {}\nki-repo-project = {}\nki-repo = { repo_type = "project", primary_shape = "ki-repo-project", supported_runtimes = ["claude-code"] }\n'
      )

      const removed = await box.run(`ki repo --repo ${box.project.path} skill remove ki-example`)

      expect(removed.exitCode).toBe(1)
      expect(removed.output).toContain('could not be removed from')
      expect(await box.project.read('.ki.toml')).toContain('ki-example = {}')
    })

    test('declares a repository skill when its configuration has no final newline', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]'
      )

      const added = await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)

      expect(added.exitCode).toBe(0)
      expect(await box.project.read('.ki.toml')).toBe(
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n\n[skills.ki-example]\n'
      )
    })

    test('refuses to declare a skill from a backpack absent from the repository declaration', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["other/backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n'
      )

      const added = await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)

      expect(added.exitCode).toBe(1)
      expect(added.output).toContain(
        'repository must declare backpack knowledgeislands/ki-agent-backpack before adding skill ki-example'
      )
    })

    test('refuses to remove a foreign repository skill directory', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n'
      )
      const link = join(box.project.path, '.claude', 'skills', 'ki-example')
      await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)
      await unlink(link)
      await mkdir(link)

      const removed = await box.run(`ki repo --repo ${box.project.path} skill remove ki-example`)

      expect(removed.output).toContain('claude-code ki-example skill is not KI-managed')
    })

    test('does not duplicate a declaration and preserves a following table when removing it', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-example]\nsetting = true\n\n[skills.ki-example.nested]\nvalue = 2\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n\n[other]\nvalue = 1'
      )

      const repeated = await box.run(`ki repo --repo ${box.project.path} skill add ki-example`)
      const removed = await box.run(`ki repo --repo ${box.project.path} skill remove ki-example`)
      const configuration = await box.project.read('.ki.toml')

      expect(repeated.exitCode).toBe(0)
      expect(removed.exitCode).toBe(0)
      // Each removed table takes the blank line before it, so the two removals close the gap that
      // separated [repo] from the declaration that followed it.
      expect(configuration).toBe(
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n\n[other]\nvalue = 1'
      )
    })

    test('rejects a non-table declared skill before preparing an educational catalogue', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills]\nki-example = []\n')

      const result = await box.run(`ki repo --repo ${box.project.path} educate`)

      expect(result).toEqual({
        exitCode: 1,
        output: 'ki: error: declared skill ki-example must use a TOML table\n'
      })
    })

    test('rejects an unshaped file and malformed declaration keys', async () => {
      const box = await sandbox()
      const preamble = '[repo]\nbackpacks = ["example/backpack"]\n\n'
      const run = async (configuration: string) => {
        await box.project.write('.ki.toml', configuration)
        return box.run(`ki repo --repo ${box.project.path} educate`)
      }

      // The old fully-qualified top-level shape is not read after the cutover: it fails naming the
      // expected shape rather than parsing to zero declared skills.
      const unmigrated = await run('["example/backpack:ki-example"]\n')
      const missingBackpacks = await run('[repo]\n\n[skills.ki-example]\n')
      const emptyBackpacks = await run('[repo]\nbackpacks = []\n')
      const malformedBackpack = await run('[repo]\nbackpacks = ["Example/Backpack"]\n')
      const repeatedBackpack = await run('[repo]\nbackpacks = ["example/backpack", "example/backpack"]\n')
      // Ahead of every header, so the key belongs to the document rather than to [repo].
      const skillsScalar = await run('skills = 1\n\n[repo]\nbackpacks = ["example/backpack"]\n')
      const notASkill = await run(`${preamble}[skills.invalid]\n`)
      const malformedProvider = await run(`${preamble}[skills."invalid:ki-example"]\n`)
      const repeatedSeparator = await run(`${preamble}[skills."example/backpack:ki-example:again"]\n`)

      expect(unmigrated.output).toContain('.ki.toml must declare [repo] with a backpacks array')
      expect(missingBackpacks.output).toContain('.ki.toml must declare [repo] with a backpacks array')
      for (const result of [emptyBackpacks, malformedBackpack])
        expect(result.output).toContain(
          '[repo] backpacks must be a non-empty array of <owner>/<name> backpack identifiers'
        )
      expect(repeatedBackpack.output).toContain('[repo] backpacks must not repeat a backpack')
      expect(skillsScalar.output).toContain('.ki.toml [skills] must be a table')
      expect(notASkill.output).toContain('declared skill invalid must be [skills.<prefix>-<name>]')
      expect(malformedProvider.output).toContain('declared skill invalid:ki-example must be [skills.<prefix>-<name>]')
      expect(repeatedSeparator.output).toContain(
        'declared skill example/backpack:ki-example:again must be [skills.<prefix>-<name>]'
      )
    })

    test('ignores non-skill tables in a repository catalogue', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[other]\nvalue = 1\n')

      const result = await box.run(`ki repo --repo ${box.project.path} educate`)

      expect(result).toEqual({ exitCode: 0, output: 'ki repo educate: no declared skills\n' })
    })

    test('deduplicates a transitive dependency while selecting a repository skill', async () => {
      const box = await sandbox()
      await box.setupExampleBackpack()
      await box.data.write(
        'ki/backpacks/example/backpack/skills/ki-a/SKILL.md',
        '---\nname: ki-a\nki-depends-on: [ki-b, ki-c]\n---\n'
      )
      await box.data.write(
        'ki/backpacks/example/backpack/skills/ki-b/SKILL.md',
        '---\nname: ki-b\nki-depends-on: [ki-d]\n---\n'
      )
      await box.data.write(
        'ki/backpacks/example/backpack/skills/ki-c/SKILL.md',
        '---\nname: ki-c\nki-depends-on: [ki-d]\n---\n'
      )
      await box.data.write(
        'ki/backpacks/example/backpack/skills/ki-d/SKILL.md',
        '---\nname: ki-d\nki-depends-on: []\n---\n'
      )
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-a]\n[skills.ki-b]\n[skills.ki-c]\n[skills.ki-d]\n'
      )

      const result = await box.run(`ki repo --repo ${box.project.path} audit --skill ki-a`)

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('example/backpack:ki-d does not provide a rubric catalogue')
    })

    test('activates a repository skill in every preflighted target', async () => {
      const box = await sandbox()
      await bootstrapClaudeCode(box)
      const configuration =
        '[repo]\nbackpacks = ["knowledgeislands/ki-agent-backpack"]\n\n[skills.ki-repo-project]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nsupported_runtimes = ["claude-code"]\n'
      await box.root.write('first/.ki.toml', configuration)
      await box.root.write('second/.ki.toml', configuration)
      const first = await realpath(`${box.root.path}/first`)
      const second = await realpath(`${box.root.path}/second`)

      const result = await box.run(['ki', 'repo', '--repo', first, '--repo', second, 'skill', 'add', 'ki-example'])

      expect(result.exitCode).toBe(0)
      expect(result.output).toContain(`linked ki-example into ${first} for claude-code`)
      expect(result.output).toContain(`linked ki-example into ${second} for claude-code`)
      expect(await box.root.isSymlink('first/.claude/skills/ki-example')).toBe(true)
      expect(await box.root.isSymlink('second/.claude/skills/ki-example')).toBe(true)
    })
  })
})
