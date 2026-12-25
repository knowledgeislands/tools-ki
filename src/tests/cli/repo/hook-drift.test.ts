import { chmod, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'

// HOOK-4 drift: wherever the audit finds a committed hook that is not the canonical text for the primary shape and
// package presence, conform rewrites it from the same canonical data and stages it, and HOOK-4 then passes. The
// fixture HOOK-4 reads the variant as ki-repo's audit does: a package exists where package.json is a regular file, and
// conform refuses a package.json that is not one, so the two cannot pick different variants.

const HOOKS = ['pre-commit', 'commit-msg', 'pre-push'] as const
const SHAPES = [
  'ki-repo-project',
  'ki-repo-mcp',
  'ki-repo-website',
  'ki-repo-kb',
  'ki-repo-backpack',
  'ki-repo-homebrew-tap',
  'ki-repo-tools'
] as const
const VARIANTS = ['package', 'no-package'] as const

const canonical = (shape: string, variant: string, hook: string): string =>
  `#!/bin/sh\n# Canonical ${hook} for a ${shape} repository, ${variant}.\nexit 0\n`

const canonicalModule = `export const canonicalHooks = (shape, variant) => ({
  'pre-commit': '#!/bin/sh\\n# Canonical pre-commit for a ' + shape + ' repository, ' + variant + '.\\nexit 0\\n',
  'commit-msg': '#!/bin/sh\\n# Canonical commit-msg for a ' + shape + ' repository, ' + variant + '.\\nexit 0\\n',
  'pre-push': '#!/bin/sh\\n# Canonical pre-push for a ' + shape + ' repository, ' + variant + '.\\nexit 0\\n'
})
`

const hookRubric = (shape: string): string => `
import { lstatSync, readFileSync } from 'node:fs'
import { canonicalHooks } from '../contexts/canonical-hooks.ts'
const regular = (path) => { try { return lstatSync(path).isFile() } catch { return false } }
const HOOK = {
  code: 'HOOK', title: 'Commit gate', description: 'Fixture HOOK-4.', standard: 'fixture.md', selectContext: (context) => context,
  items: [{ code: 'HOOK-4', title: 'Hook is the canonical text', description: 'Fixture.', sources: ['fixture.md'],
    mechanical: { level: 'WARN', remediation: { class: 'diagnostic', guidance: 'Run ki repo conform.' },
      audit: { phase: 'INSPECT', run: ({ repository }) => {
        const variant = regular(repository + '/package.json') ? 'package' : 'no-package'
        const want = canonicalHooks('${shape}', variant)
        return ${JSON.stringify(HOOKS)}.filter((hook) => regular(repository + '/.githooks/' + hook)).map((hook) =>
          readFileSync(repository + '/.githooks/' + hook, 'utf8') === want[hook]
            ? { status: 'PASS', message: '.githooks/' + hook + ' is the canonical ${shape} ' + variant + ' hook', subject: '.githooks/' + hook }
            : { status: 'VIOLATION', message: '.githooks/' + hook + ' differs from the canonical ${shape} ' + variant + ' hook', subject: '.githooks/' + hook })
      } } } }]
}
export default {
  contract: 1, name: 'ki-repo', concern: 'hooks', families: [HOOK],
  createSession: async (options) => ({ subjects: [{ families: ['HOOK'], context: () => ({ repository: options.repository }) }], proposal: () => ({ writes: [] }) })
}
`

const emptyRubric = (name: string): string => `export default {
  contract: 1, name: '${name}', concern: 'shape', families: [],
  createSession: async () => ({ subjects: [], proposal: () => ({ writes: [] }) })
}`

const MANIFEST = '{"name":"fixture","scripts":{"prepare":"git config core.hooksPath .githooks"}}\n'

/** A committed repository of the shape whose three hooks hold the given text, bound to `.githooks`. */
const setup = async (shape: string, hooks: (hook: string) => string, packaged: boolean): Promise<Sandbox> => {
  // The tap shape's skill was folded into ki-repo-tools, which it declares instead.
  const owner = shape === 'ki-repo-homebrew-tap' ? 'ki-repo-tools' : shape
  const box = await sandbox()
  await box.setupExampleBackpack({ name: 'ki-repo', rubric: hookRubric(shape) })
  await box.data.write(
    'ki/backpacks/example/backpack/skills/ki-repo/scripts/rubric/contexts/canonical-hooks.ts',
    canonicalModule
  )
  await box.data.write(
    `ki/backpacks/example/backpack/skills/${owner}/SKILL.md`,
    `---\nname: ${owner}\nki-depends-on: []\n---\n`
  )
  await box.data.write(
    `ki/backpacks/example/backpack/skills/${owner}/scripts/rubric/items/index.ts`,
    emptyRubric(owner)
  )
  await box.config.write('ki/config.toml', 'schema = 1\n\n[agents]\nids = []\n\n[backpacks]\nids = []\n\n[skills]\n')
  await box.project.write(
    '.ki.toml',
    `[repo]\nbackpacks = ["example/backpack"]\n\n[skills.${owner}]\n\n[skills.ki-repo]\nrepo_type = "${shape === 'ki-repo-kb' ? 'kb' : 'project'}"\nprimary_shape = "${shape}"\nrepository = "https://github.com/example/project"\n`
  )
  if (packaged) await box.project.write('package.json', MANIFEST)
  for (const hook of HOOKS) {
    await box.project.write(`.githooks/${hook}`, hooks(hook))
    await chmod(join(box.project.path, '.githooks', hook), 0o755)
  }
  await box.project.git(['init', '-q'])
  await box.project.git(['add', '-A'])
  await box.project.git(['commit', '-q', '--no-verify', '-m', 'chore: seed'])
  await box.project.git(['config', 'core.hooksPath', '.githooks'])
  return box
}

const run = (box: Sandbox, command: string) => box.run(command, { runner: 'default' })

const drifted = (hook: string): string => `#!/bin/sh\n# An earlier ${hook}, before the no-history check.\nexit 0\n`

test.each(SHAPES.flatMap((shape) => VARIANTS.map((variant) => [shape, variant] as const)))(
  'a drifted %s %s hook set is rewritten and staged, and HOOK-4 then passes',
  async (shape, variant) => {
    const box = await setup(shape, drifted, variant === 'package')
    const before = await run(box, 'ki repo audit')
    expect(before.output).toContain(`.githooks/pre-commit differs from the canonical ${shape} ${variant} hook`)

    const preview = await run(box, 'ki repo conform --dry-run')
    expect(preview.exitCode, preview.output).toBe(0)
    for (const hook of HOOKS)
      expect(preview.output).toContain(`would stage .githooks/${hook} (rewritten to the canonical text)`)
    expect(await box.project.read('.githooks/pre-commit')).toBe(drifted('pre-commit'))

    const result = await run(box, 'ki repo conform')
    expect(result.exitCode, result.output).toBe(0)
    for (const hook of HOOKS) {
      expect(result.output).toContain(`write .githooks/${hook}`)
      expect(result.output).toContain(
        `staged .githooks/${hook} (rewritten to the canonical text; commit it by explicit path)`
      )
      expect(await box.project.read(`.githooks/${hook}`)).toBe(canonical(shape, variant, hook))
    }
    const staged = await box.project.git(['diff', '--cached', '--name-only'])
    expect(staged.split('\n').sort()).toEqual(HOOKS.map((hook) => `.githooks/${hook}`).sort())

    const after = await run(box, 'ki repo audit')
    expect(after.output).not.toContain('differs from the canonical')
    expect(after.output).toContain('KI REPO AUDIT on project PASS')
  }
)

test('an already canonical hook set is left alone: nothing written, staged or rebound', async () => {
  const box = await setup('ki-repo-website', (hook) => canonical('ki-repo-website', 'package', hook), true)
  const stamps = await Promise.all(
    HOOKS.map(async (hook) => (await lstat(join(box.project.path, '.githooks', hook))).mtimeMs)
  )
  const audit = await run(box, 'ki repo audit')
  expect(audit.output).toContain('KI REPO AUDIT on project PASS')
  const result = await run(box, 'ki repo conform')
  expect(result.exitCode, result.output).toBe(0)
  expect(result.output).not.toContain('.githooks/')
  expect(result.output).not.toContain('core.hooksPath')
  expect(await box.project.git(['status', '--porcelain'])).toBe('')
  for (const [index, hook] of HOOKS.entries()) {
    expect(await box.project.read(`.githooks/${hook}`)).toBe(canonical('ki-repo-website', 'package', hook))
    expect((await lstat(join(box.project.path, '.githooks', hook))).mtimeMs).toBe(stamps[index])
  }
})
