import { rm, symlink } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { type SandboxArea, sandbox } from '../_cli_helper.ts'

// Builds a full direct `scripts/rubric/items/index.ts` catalogue. Most tests use a
// compact literal which this fixture expands into the real family/item contract;
// dedicated catalogue tests below exercise the unabridged shape.
const rubric = (families: string, skill = 'ki-example', catalogueMetadata = ''): string => `
const item = (value) => {
  if (!value || typeof value !== 'object') return value
  if (value.kind === 'mechanical') return {
    code: value.code,
    title: value.title,
    description: value.description ?? 'Mechanical test criterion.',
    sources: value.sources ?? ['standard.md'],
    mechanical: {
      level: value.level,
      ...(value.cost === undefined ? {} : { cost: value.cost }),
      remediation: value.remediation ?? (value.conform === undefined ? { class: 'diagnostic', guidance: 'Diagnose the reported evidence.' } : { class: 'automatic' }),
      audit: { phase: value.phase, run: value.audit },
      ...(value.conform === undefined ? {} : {
        conform: {
          phase: 'PRIMARY',
          run: async (context) => { context.propose(await value.conform(context)) }
        }
      })
    }
  }
  if (value.kind === 'judgment') return {
    code: value.code,
    title: value.title,
    description: value.description ?? 'Judgment test criterion.',
    sources: value.sources ?? ['standard.md'],
    judgment: { scope: value.scope ?? 'Review the supplied evidence.', prompt: value.prompt, outcomes: value.outcomes ?? ['accepted'], guidance: value.guidance ?? 'Record the selected outcome.' }
  }
  return {
    ...value,
    description: value.description ?? 'Invalid test criterion.',
    sources: value.sources ?? ['standard.md']
  }
}
const family = (value) => !value || typeof value !== 'object' ? value : ({
  ...value,
  description: value.description ?? 'Test family.',
  standard: value.standard ?? 'standard.md',
  selectContext: value.selectContext ?? ((context) => context),
  items: Array.isArray(value.items) ? value.items.map(item) : value.items
})
const families = Array.isArray(${families}) ? (${families}).map(family) : ${families}
export default {
  contract: 1,
  name: '${skill}',
  concern: 'test governance',
  ${catalogueMetadata}
  createSession: async ({ repository, configuration, packageScriptClaims, retiredSkills, retiredSkillNames }) => {
    const proposals = []
    const context = { repository, configuration, packageScriptClaims, retiredSkills, retiredSkillNames, propose: (proposal) => proposals.push(proposal) }
    return {
      subjects: [{ families: Array.isArray(families) ? families.map(({ code }) => code) : [], context: () => context }],
      proposal: () => proposals.length === 1 ? proposals[0] : ({
        writes: proposals.flatMap(({ writes = [] }) => writes),
        commands: proposals.flatMap(({ commands = [] }) => commands)
      })
    }
  },
  families
}
`

const rubricWithSession = (session: string): string =>
  `
export default {
  contract: 1,
  name: 'ki-example',
  concern: 'session validation',
  createSession: () => (${session}),
  families: [{
    code: 'F',
    title: 'Family',
    description: 'Test family.',
    standard: 'standard.md',
    selectContext: (context) => context,
    items: []
  }]
}
`
describe('[ki repo validation]', () => {
  describe('altered installed providers', () => {
    test('refuses a rubric module replaced by a symlink after install', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric('[]') })
      const base = 'ki/backpacks/example/backpack/skills/ki-example'
      await box.data.write(`${base}/scripts/rubric/notes.ts`, '// alternate target\n')
      const rubricModulePath = `${box.data.path}/${base}/scripts/rubric/items/index.ts`
      await rm(rubricModulePath)
      await symlink(`${box.data.path}/${base}/scripts/rubric/notes.ts`, rubricModulePath)

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('must not be a symlink')
    })

    test('refuses a skill whose SKILL.md frontmatter was broken after install', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric('[]') })
      await box.data.write('ki/backpacks/example/backpack/skills/ki-example/SKILL.md', 'no frontmatter here\n')

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('must declare frontmatter')
    })
  })

  describe('malformed rubric definitions', () => {
    test.each([
      [
        'invalid override levels',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', mechanical: { level: 'FAIL', remediation: { class: 'diagnostic', guidance: 'Diagnose.' }, overrideLevels: ['CRITICAL'], audit: { phase: 'PRIMARY', run: async () => [] } } }] }]`,
        'overrideLevels must contain only FAIL or WARN'
      ],
      [
        'repeated override levels',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', mechanical: { level: 'FAIL', remediation: { class: 'diagnostic', guidance: 'Diagnose.' }, overrideLevels: ['WARN', 'WARN'], audit: { phase: 'PRIMARY', run: async () => [] } } }] }]`,
        'repeats an override level'
      ],
      [
        'a non-boolean heuristic',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', mechanical: { level: 'FAIL', heuristic: 'yes', audit: { phase: 'PRIMARY', run: async () => [] } } }] }]`,
        'heuristic must be boolean'
      ],
      [
        'a zero cost',
        `[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', cost: 0, phase: 'PRIMARY', audit: async () => [] }] }]`,
        'cost must be a positive finite number'
      ],
      [
        'a non-number cost',
        `[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', cost: 'heavy', phase: 'PRIMARY', audit: async () => [] }] }]`,
        'cost must be a positive finite number'
      ],
      [
        'an infinite cost',
        `[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', cost: Number.POSITIVE_INFINITY, phase: 'PRIMARY', audit: async () => [] }] }]`,
        'cost must be a positive finite number'
      ],
      [
        'an invalid conform-on status',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', mechanical: { level: 'FAIL', conformOn: ['VIOLATION'], audit: { phase: 'PRIMARY', run: async () => [] } } }] }]`,
        'conformOn must contain unique INFO statuses'
      ],
      [
        'repeated conform-on statuses',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', mechanical: { level: 'FAIL', conformOn: ['INFO', 'INFO'], audit: { phase: 'PRIMARY', run: async () => [] } } }] }]`,
        'conformOn must contain unique INFO statuses'
      ],
      [
        'a mechanical aspect that is not a table',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', mechanical: null }] }]`,
        'mechanical aspect must be a table'
      ],
      [
        'a conform aspect that is not a table',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', mechanical: { level: 'FAIL', remediation: { class: 'automatic' }, audit: { phase: 'PRIMARY', run: async () => [] }, conform: null } }] }]`,
        'conform must be a table'
      ],
      [
        'a judgment aspect that is not a table',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', judgment: null }] }]`,
        'judgment must be a table'
      ],
      [
        'an empty sources list',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', sources: [], mechanical: { level: 'FAIL', audit: { phase: 'PRIMARY', run: async () => [] } } }] }]`,
        'must have a non-empty sources array'
      ],
      [
        'an empty source entry',
        `[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', sources: [''], mechanical: { level: 'FAIL', audit: { phase: 'PRIMARY', run: async () => [] } } }] }]`,
        'must have a non-empty sources array'
      ]
    ])('rejects %s', async (_case, families, expected) => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric(families) })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(expected)
    })

    test.each([
      [
        'missing remediation',
        "mechanical: { level: 'FAIL', audit: { phase: 'PRIMARY', run: async () => [] } }",
        'must declare automatic, diagnostic, or guarded remediation'
      ],
      [
        'automatic without conform',
        "mechanical: { level: 'FAIL', remediation: { class: 'automatic' }, audit: { phase: 'PRIMARY', run: async () => [] } }",
        'automatic remediation must have a conform action'
      ],
      [
        'diagnostic with conform',
        "mechanical: { level: 'FAIL', remediation: { class: 'diagnostic', guidance: 'Diagnose.' }, audit: { phase: 'PRIMARY', run: async () => [] }, conform: { phase: 'PRIMARY', run: async () => {} } }",
        'diagnostic remediation must not have a conform action'
      ],
      [
        'guarded without judgment',
        "mechanical: { level: 'FAIL', remediation: { class: 'guarded', guidance: 'Choose.' }, audit: { phase: 'PRIMARY', run: async () => [] } }",
        'guarded remediation must have a judgment aspect'
      ],
      [
        'diagnostic without guidance',
        "mechanical: { level: 'FAIL', remediation: { class: 'diagnostic' }, audit: { phase: 'PRIMARY', run: async () => [] } }",
        'diagnostic remediation must have guidance'
      ],
      ['incomplete judgment', "judgment: { prompt: 'Review it.' }", 'judgment must have an evidence scope'],
      [
        'judgment repeating an outcome',
        "judgment: { scope: 'the skill body', prompt: 'Review it.', outcomes: ['PASS', 'PASS'], guidance: 'Fix it.' }",
        'judgment must have unique non-empty outcomes'
      ],
      [
        'judgment without conforming guidance',
        "judgment: { scope: 'the skill body', prompt: 'Review it.', outcomes: ['PASS'] }",
        'judgment must have conforming guidance'
      ]
    ])('rejects v1 rubric metadata with %s', async (_case, aspect, expected) => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{ code: 'F', title: 'Family', items: [{ code: 'EXAMPLE-1', title: 'Example', ${aspect} }] }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(expected)
    })

    test.each([
      [
        'a malformed scope',
        `export default { contract: 1, name: 'ki-example', concern: 'test', scope: null, createSession: async () => ({}), families: [] }`,
        'rubric definition scope must be a table'
      ],
      [
        'a user-home scope without paths',
        `export default { contract: 1, name: 'ki-example', concern: 'test', scope: { kind: 'user-home' }, createSession: async () => ({}), families: [] }`,
        'user-home scope must declare paths'
      ],
      [
        'a user-home scope with repeated paths',
        `export default { contract: 1, name: 'ki-example', concern: 'test', scope: { kind: 'user-home', paths: ['.managed', '.managed'] }, createSession: async () => ({}), families: [] }`,
        'user-home scope repeats a path'
      ],
      [
        'a user-home scope with an unsafe path',
        `export default { contract: 1, name: 'ki-example', concern: 'test', scope: { kind: 'user-home', paths: ['../managed'] }, createSession: async () => ({}), families: [] }`,
        'user-home scope paths must be safe relative paths'
      ],
      [
        'an unrecognised scope kind',
        `export default { contract: 1, name: 'ki-example', concern: 'test', scope: { kind: 'workspace', paths: ['managed'] }, createSession: async () => ({}), families: [] }`,
        'user-home scope must declare paths'
      ],
      [
        'a family with no description',
        `export default { contract: 1, name: 'ki-example', concern: 'test', createSession: async () => ({}), families: [{ code: 'F', title: 'Family', standard: 'standard.md', selectContext: () => ({}), items: [] }] }`,
        'rubric family F must have a description'
      ],
      [
        'a family with no standard',
        `export default { contract: 1, name: 'ki-example', concern: 'test', createSession: async () => ({}), families: [{ code: 'F', title: 'Family', description: 'Family.', selectContext: () => ({}), items: [] }] }`,
        'rubric family F must name its standard'
      ],
      [
        'a family with no context selector',
        `export default { contract: 1, name: 'ki-example', concern: 'test', createSession: async () => ({}), families: [{ code: 'F', title: 'Family', description: 'Family.', standard: 'standard.md', items: [] }] }`,
        'rubric family F must have a selectContext function'
      ],
      [
        'a repeated family code',
        `export default { contract: 1, name: 'ki-example', concern: 'test', createSession: async () => ({}), families: [{ code: 'F', title: 'Family', description: 'Family.', standard: 'standard.md', selectContext: () => ({}), items: [] }, { code: 'F', title: 'Other', description: 'Other.', standard: 'standard.md', selectContext: () => ({}), items: [] }] }`,
        'rubric repeats family F'
      ],
      [
        'a definition with no concern',
        `export default { contract: 1, name: 'ki-example', createSession: async () => ({}), families: [] }`,
        'rubric catalogue must name its concern'
      ],
      [
        'an item with no description',
        `export default { contract: 1, name: 'ki-example', concern: 'test', createSession: async () => ({}), families: [{ code: 'F', title: 'Family', description: 'Family.', standard: 'standard.md', selectContext: () => ({}), items: [{ code: 'EXAMPLE-1', title: 'Example', sources: ['standard.md'], mechanical: { level: 'FAIL', audit: { phase: 'PRIMARY', run: async () => [] } } }] }] }`,
        'rubric item EXAMPLE-1 must have a description'
      ]
    ])('rejects %s', async (_case, source, expected) => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: source })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(expected)
    })

    test.each([
      ['a non-table session', 'null', 'rubric context must return a session table'],
      [
        'no subjects array',
        `{ subjects: null, proposal: () => ({ writes: [] }) }`,
        'rubric session must contain a subjects array'
      ],
      ['no proposal function', `{ subjects: [], proposal: null }`, 'rubric session must provide a proposal function'],
      [
        'a non-table subject',
        `{ subjects: [null], proposal: () => ({ writes: [] }) }`,
        'rubric subject 0 must be a table'
      ],
      [
        'a subject with no context function',
        `{ subjects: [{ families: ['F'] }], proposal: () => ({ writes: [] }) }`,
        'rubric subject 0 must provide a context function'
      ],
      [
        'a subject naming an undeclared family',
        `{ subjects: [{ families: ['UNKNOWN'], context: () => ({}) }], proposal: () => ({ writes: [] }) }`,
        'rubric subject 0 families must name only declared rubric families'
      ],
      [
        'a subject repeating a family',
        `{ subjects: [{ families: ['F', 'F'], context: () => ({}) }], proposal: () => ({ writes: [] }) }`,
        'rubric subject 0 repeats a family'
      ],
      [
        'a subject with a non-string label',
        `{ subjects: [{ families: ['F'], context: () => ({}), subject: 42 }], proposal: () => ({ writes: [] }) }`,
        'rubric subject 0 has an invalid subject label'
      ]
    ])('rejects a rubric context with %s', async (_case, session, expected) => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubricWithSession(session) })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(expected)
    })

    test('rejects a rubric module with no default export', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: '// missing default export\n' })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric catalogue default export is not a table')
    })

    test('rejects an audit function returning non-array outcomes', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => ({ status: 'INFO' }) }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('must return an outcomes array')
    })

    test('rejects a conform returning a non-array writes field', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => [{ status: 'VIOLATION', message: 'x' }],
            conform: async () => ({ writes: 'not an array' }) }]
        }]`)
      })

      const result = await box.run('ki repo conform')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric session proposal must return a writes array')
    })

    test('rejects an audit outcome that is not a table', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => [null] }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('audit outcome 0 must be a table')
    })

    test('rejects a conform write that is not a table', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => [{ status: 'VIOLATION', message: 'x' }],
            conform: async () => ({ writes: [null] }) }]
        }]`)
      })

      const result = await box.run('ki repo conform')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric session proposal write 0 must have string path and content')
    })

    test('rejects an audit outcome missing a status', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => [{ status: 'invalid', message: 'x' }] }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('has an invalid status')
    })

    test('rejects an audit outcome missing a message', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => [{ status: 'INFO' }] }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('must have a message')
    })

    test('rejects an audit outcome with an undeclared level', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric:
          rubric(`[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
          audit: async () => [{ status: 'VIOLATION', level: 'WARN', message: 'x' }] }] }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('uses an undeclared level')
    })

    test('rejects an audit outcome that sets a level outside a violation', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric:
          rubric(`[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
          audit: async () => [{ status: 'INFO', level: 'WARN', message: 'x' }] }] }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('sets a level outside VIOLATION')
    })

    test('rejects a rubric module whose native module fails to import', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: 'this is not valid javascript syntax {{{\n' })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric catalogue could not be imported')
    })

    test('rejects a conform that does not return a writes table', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => [{ status: 'VIOLATION', message: 'x' }],
            conform: async () => null }]
        }]`)
      })

      const result = await box.run('ki repo conform')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric session proposal must return a table')
    })

    test('rejects a conform write entry with a non-string path or content', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => [{ status: 'VIOLATION', message: 'x' }],
            conform: async () => ({ writes: [{ path: 1, content: 'x' }] }) }]
        }]`)
      })

      const result = await box.run('ki repo conform')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('must have string path and content')
    })

    test.each([
      [
        'a non-boolean create flag',
        `{ writes: [{ path: 'governed.txt', content: 'x', create: 'yes' }] }`,
        'create must be boolean'
      ],
      ['a non-array commands field', `{ writes: [], commands: 'not an array' }`, 'proposal commands must be an array'],
      ['a non-table command', `{ writes: [], commands: [null] }`, 'command 0 must have a program and arguments'],
      [
        'an invalid command program',
        `{ writes: [], commands: [{ program: '../false', arguments: [] }] }`,
        'command 0 must have a program and arguments'
      ],
      [
        'a command argument with a NUL byte',
        `{ writes: [], commands: [{ program: 'false', arguments: ['a\\0b'] }] }`,
        'arguments must be strings without NUL bytes'
      ],
      [
        'a non-string command argument',
        `{ writes: [], commands: [{ program: 'false', arguments: [1] }] }`,
        'arguments must be strings without NUL bytes'
      ]
    ])('rejects %s in a conform proposal', async (_case, proposal, expected) => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric:
          rubric(`[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
          audit: async () => [{ status: 'VIOLATION', message: 'x' }], conform: async () => (${proposal}) }] }]`)
      })

      const result = await box.run('ki repo conform')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(expected)
    })

    test('rejects a rubric item with an invalid level', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'CRITICAL', phase: 'PRIMARY',
            audit: async () => [] }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('has an invalid level')
    })

    test('rejects a rubric item with an invalid phase', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'NEVER',
            audit: async () => [] }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('has an invalid phase')
    })

    test('rejects a rubric item whose conform is not a function', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{
            code: 'EXAMPLE-1', title: 'Example',
            mechanical: {
              level: 'FAIL',
              remediation: { class: 'automatic' },
              audit: { phase: 'PRIMARY', run: async () => [] },
              conform: { phase: 'PRIMARY', run: 'not a function' }
            }
          }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('conform must have a run function')
    })

    test('rejects a rubric definition whose declared skill does not match the installed capability', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric('[]', 'ki-other') })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric catalogue name does not match the installed capability')
    })

    test('rejects an audit outcome with a non-string subject', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY',
            audit: async () => [{ status: 'INFO', message: 'x', subject: 7 }] }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('has an invalid subject')
    })

    test('orders mechanical items across families by phase, then family, then item position', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      const item = (
        code: string,
        phase: string,
        level: 'FAIL' | 'WARN' = 'FAIL',
        status: 'INFO' | 'VIOLATION' = 'INFO'
      ) => `{ kind: 'mechanical', code: '${code}', title: '${code}', level: '${level}', phase: '${phase}',
        audit: async () => [{ status: '${status}', message: '${code}' }] }`
      await box.setupExampleBackpack({
        rubric: rubric(`[
          { code: 'FC', title: 'C', items: [${item('C1', 'INSPECT', 'WARN', 'VIOLATION')}] },
          { code: 'FB', title: 'B', items: [${item('B1', 'PREPARE')}] },
          { code: 'FA', title: 'A', items: [${item('A1', 'PREPARE')}, ${item('A2', 'PREPARE')}] }
        ]`)
      })

      const result = await box.run('ki repo audit --reporter-levels info,warn')

      const first = result.output.indexOf('[B1 (B1)] — B1')
      const second = result.output.indexOf('[A1 (A1)] — A1')
      const third = result.output.indexOf('[A2 (A2)] — A2')
      const fourth = result.output.indexOf('[C1 (C1)] — C1')
      expect([first, second, third, fourth].every((index) => index >= 0)).toBe(true)
      expect(first).toBeLessThan(second)
      expect(second).toBeLessThan(third)
      expect(third).toBeLessThan(fourth)
    })

    test('rejects a rubric item whose audit is not a function', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [{ kind: 'mechanical', code: 'EXAMPLE-1', title: 'Example', level: 'FAIL', phase: 'PRIMARY', audit: 'not a function' }]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('audit must have a run function')
    })

    test('rejects a rubric item that is not a table', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric(`[{ code: 'F', title: 'Family', items: [null] }]`) })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric item must be a table')
    })

    test('rejects a rubric item with no code', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', title: 'Example' }] }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric item must have a code')
    })

    test('rejects a rubric item with no title', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'EXAMPLE-1' }] }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric item EXAMPLE-1 must have a title')
    })

    test('rejects a rubric definition that repeats an item code', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{
          code: 'F', title: 'Family',
          items: [
            { kind: 'judgment', code: 'EXAMPLE-1', title: 'One', prompt: 'a' },
            { kind: 'judgment', code: 'EXAMPLE-1', title: 'Two', prompt: 'b' }
          ]
        }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric repeats code EXAMPLE-1')
    })

    test('rejects a judgment item with no prompt', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(
          `[{ code: 'F', title: 'Family', items: [{ kind: 'judgment', code: 'J-1', title: 'Judgment' }] }]`
        )
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric item J-1 judgment must have a prompt')
    })

    test('rejects a rubric item with neither aspect', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: rubric(`[{ code: 'F', title: 'Family', items: [{ kind: 'unknown', code: 'X-1', title: 'X' }] }]`)
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric item X-1 must be mechanical, judgment, or both')
    })

    test('rejects a rubric family that is not a table', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric('[null]') })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric family must be a table')
    })

    test('rejects a rubric family with no code', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric(`[{ title: 'Family', items: [] }]`) })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric family must have a code')
    })

    test('rejects a rubric family with no title', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric(`[{ code: 'F', items: [] }]`) })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric family F must have a title')
    })

    test('rejects a rubric family whose items is not an array', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric(`[{ code: 'F', title: 'Family', items: 'not an array' }]`) })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric family F must have an items array')
    })

    test.each([
      ["packageScripts: 'ki:one',", 'packageScripts must contain exact non-empty script names'],
      ['packageScripts: [42],', 'packageScripts must contain exact non-empty script names'],
      ["packageScripts: ['site:build'],", 'packageScripts must contain exact ki: script names'],
      ["packageScripts: ['ki:*'],", 'packageScripts must contain exact ki: script names'],
      ["packageScripts: ['ki:one', 'ki:one'],", 'rubric catalogue repeats packageScripts claim']
    ])('rejects invalid package-script metadata %#', async (catalogueMetadata, expected) => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({ rubric: rubric('[]', 'ki-example', catalogueMetadata) })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(expected)
    })

    test('rejects a rubric definition with an unsupported contract version', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: `export default { contract: 2, name: 'ki-example', concern: 'test', createSession: async () => ({}), families: [] }`
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric catalogue has an unsupported contract version')
    })

    test('rejects a rubric definition whose createSession is not a function', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: `export default { contract: 1, name: 'ki-example', concern: 'test', createSession: 'not a function', families: [] }`
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric catalogue must have a createSession function')
    })

    test('rejects a rubric definition whose families is not an array', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n')
      await box.setupExampleBackpack({
        rubric: `export default { contract: 1, name: 'ki-example', concern: 'test', createSession: async () => ({}), families: 'not an array' }`
      })

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('rubric catalogue must have a families array')
    })
  })

  describe('skill resolution', () => {
    const installSkillsBackpack = async (
      data: SandboxArea,
      specs: readonly {
        readonly name: string
        readonly deps: readonly string[]
        readonly optionalDeps?: readonly string[]
        readonly packageScripts?: readonly string[]
      }[]
    ): Promise<void> => {
      await data.write('ki/backpacks/example/backpack/.ki.toml', '[skills.ki-repo-backpack]\nprefix = "ki"\n')
      for (const { name, deps, optionalDeps = [], packageScripts = [] } of specs) {
        const base = `ki/backpacks/example/backpack/skills/${name}`
        const list = `[${deps.join(', ')}]`
        const skillMarkdown = `---
name: ${name}
ki-depends-on: ${list}
${optionalDeps.length ? `ki-optional-depends-on: [${optionalDeps.join(', ')}]\n` : ''}---
`
        await data.write(`${base}/SKILL.md`, skillMarkdown)
        await data.write(
          `${base}/scripts/rubric/items/index.ts`,
          rubric(
            `[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'R-1', title: 'Order', level: 'FAIL', phase: 'PRIMARY', audit: async (context) => context.packageScriptClaims.length ? context.packageScriptClaims.flatMap((claim) => [{ status: 'INFO', message: claim.script }, { status: 'INFO', message: claim.skill }]) : [{ status: 'INFO', message: '${name}' }] }] }]`,
            name,
            packageScripts.length ? `packageScripts: ${JSON.stringify(packageScripts)},` : ''
          )
        )
      }
    }

    test('supplies deterministic package-script claims from resolved skills only', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [
        { name: 'ki-feature', deps: [], packageScripts: ['ki:z', 'ki:a'] },
        { name: 'ki-engineering', deps: [], packageScripts: ['ki:deps:update'] },
        { name: 'ki-empty', deps: [] },
        { name: 'ki-unresolved', deps: [], packageScripts: ['ki:hidden'] }
      ])
      const expectedClaims = JSON.stringify([
        { script: 'ki:a', skill: 'example/backpack:ki-feature' },
        { script: 'ki:deps:update', skill: 'example/backpack:ki-engineering' },
        { script: 'ki:z', skill: 'example/backpack:ki-feature' }
      ])
      await box.data.write(
        'ki/backpacks/example/backpack/skills/ki-feature/scripts/rubric/items/index.ts',
        rubric(
          `[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'R-1', title: 'Claims', level: 'FAIL', phase: 'PRIMARY', audit: async (context) => [{ status: JSON.stringify(context.packageScriptClaims) === ${JSON.stringify(expectedClaims)} ? 'PASS' : 'VIOLATION', message: 'resolved package-script inventory' }] }] }]`,
          'ki-feature',
          `packageScripts: ${JSON.stringify(['ki:z', 'ki:a'])},`
        )
      )
      await box.project.write(
        '.ki.toml',
        `[repo]
backpacks = ["example/backpack"]

[skills.ki-feature]

[skills.ki-engineering]
script_exclusions = ["vendor:generate"]

[skills.ki-empty]
`
      )

      const result = await box.run('ki repo audit --skill ki-feature --reporter-levels info')

      expect(result.exitCode).toBe(0)
      expect(result.output).toContain('example/backpack:ki-feature')
      expect(result.output).not.toContain('ki:hidden')
      expect(result.output).not.toContain('vendor:generate')
    })

    test('rejects duplicate package-script claims before an audit runs', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [
        { name: 'ki-first', deps: [], packageScripts: ['ki:shared'] },
        { name: 'ki-second', deps: [], packageScripts: ['ki:shared'] }
      ])
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-first]\n\n[skills.ki-second]\n'
      )

      const result = await box.run('ki repo audit --reporter-levels info')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(
        'package script ki:shared is claimed by both example/backpack:ki-first and example/backpack:ki-second'
      )
      expect(result.output).not.toContain('R-1')
    })

    test('audits declared skills in dependency order', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [
        { name: 'ki-foundation', deps: [] },
        { name: 'ki-feature', deps: ['ki-foundation'] }
      ])
      const declarations = `[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-feature]

[skills.ki-foundation]
`
      await box.project.write('.ki.toml', declarations)

      const result = await box.run('ki repo audit --reporter-levels info')

      expect(result.exitCode).toBe(0)
      expect(result.output.indexOf('example/backpack:ki-foundation')).toBeLessThan(
        result.output.indexOf('example/backpack:ki-feature')
      )
    })

    test('uses a stable topological order independent of declaration and dependency-list order', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [
        { name: 'ki-a-feature', deps: ['ki-z-foundation', 'ki-y-foundation'] },
        { name: 'ki-b-independent', deps: [] },
        { name: 'ki-y-foundation', deps: [] },
        { name: 'ki-z-foundation', deps: [] }
      ])
      const declarations = `[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-z-foundation]

[skills.ki-a-feature]

[skills.ki-y-foundation]

[skills.ki-b-independent]
`
      await box.project.write('.ki.toml', declarations)

      const result = await box.run('ki repo audit --reporter-levels info')
      const positions = ['ki-b-independent', 'ki-y-foundation', 'ki-z-foundation', 'ki-a-feature'].map((name) =>
        result.output.indexOf(`example/backpack:${name}`)
      )

      expect(result.exitCode).toBe(0)
      expect(positions.every((position) => position >= 0)).toBe(true)
      expect(positions).toEqual([...positions].sort((left, right) => left - right))
    })

    test('refuses a declared skill whose dependency is undeclared', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [
        { name: 'ki-foundation', deps: [] },
        { name: 'ki-feature', deps: ['ki-foundation'] }
      ])
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-feature]\n')

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('requires declared dependency ki-foundation')
    })

    test('loads an optional dependency only when it is declared', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [
        { name: 'ki-delegation', deps: [] },
        { name: 'ki-batch', deps: [], optionalDeps: ['ki-delegation'] }
      ])
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-batch]\n')

      const absent = await box.run('ki repo audit --skill ki-batch --reporter-levels info')
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-batch]\n[skills.ki-delegation]\n'
      )
      const active = await box.run('ki repo audit --skill ki-batch --reporter-levels info')

      expect(absent.exitCode).toBe(0)
      expect(active.exitCode).toBe(0)
      expect(active.output.indexOf('example/backpack:ki-delegation')).toBeLessThan(
        active.output.indexOf('example/backpack:ki-batch')
      )
    })

    test('refuses a dependency cycle between declared skills', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [
        { name: 'ki-first', deps: ['ki-second'] },
        { name: 'ki-second', deps: ['ki-first'] }
      ])
      const declarations = `[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-first]

[skills.ki-second]
`
      await box.project.write('.ki.toml', declarations)

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('has a dependency cycle')
    })

    // A retired skill's leftover table is skipped only where no declared backpack provides the name, so one
    // release can ship before the backpack drops the skill without losing a live skill's settings.
    describe('retired skills', () => {
      // The rubric passes only when the host hands it exactly the expected evidence, and otherwise names what it got.
      const expecting = (name: string, evidence: string, expected: unknown): string =>
        rubric(
          `[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'R-1', title: 'Evidence', level: 'FAIL', phase: 'PRIMARY', audit: async (context) => [{ status: JSON.stringify(${evidence}) === ${JSON.stringify(JSON.stringify(expected))} ? 'PASS' : 'VIOLATION', message: '${name} ' + JSON.stringify(${evidence}) }] }] }]`,
          name
        )

      test('resolves a retired name its declared backpack still provides, keeping its settings', async () => {
        const box = await sandbox()
        await installSkillsBackpack(box.data, [
          { name: 'ki-auditor', deps: [] },
          { name: 'ki-env-binding-claude', deps: [] }
        ])
        await box.data.write(
          'ki/backpacks/example/backpack/skills/ki-auditor/scripts/rubric/items/index.ts',
          expecting('ki-auditor', 'context.retiredSkills', [])
        )
        await box.data.write(
          'ki/backpacks/example/backpack/skills/ki-env-binding-claude/scripts/rubric/items/index.ts',
          expecting('ki-env-binding-claude', 'context.configuration', { surface: 'desktop' })
        )
        await box.project.write(
          '.ki.toml',
          '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-auditor]\n\n[skills.ki-env-binding-claude]\nsurface = "desktop"\n'
        )

        const result = await box.run('ki repo audit --reporter-levels info')

        expect(result.exitCode).toBe(0)
        expect(result.output).toContain('example/backpack:ki-env-binding-claude')
      })

      test('skips a retired name no declared backpack provides and hands it to the rubric with its successor', async () => {
        const box = await sandbox()
        await installSkillsBackpack(box.data, [{ name: 'ki-auditor', deps: [] }])
        await box.data.write(
          'ki/backpacks/example/backpack/skills/ki-auditor/scripts/rubric/items/index.ts',
          expecting('ki-auditor', 'context.retiredSkills', [
            { skill: 'ki-env-binding-claude', successor: 'ki-env-binding' },
            { skill: 'ki-design-inspiration', successor: 'ki-design' },
            { skill: 'ki-trades', successor: null }
          ])
        )
        await box.project.write(
          '.ki.toml',
          '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-auditor]\n\n[skills.ki-env-binding-claude]\nsurface = "desktop"\n\n[skills.ki-design-inspiration]\n\n[skills.ki-trades]\n'
        )

        const audit = await box.run('ki repo audit --reporter-levels info')
        const conform = await box.run('ki repo conform --dry-run --reporter-levels info')

        for (const result of [audit, conform]) {
          expect(result.exitCode).toBe(0)
          expect(result.output).not.toContain('provided by no declared backpack')
          expect(result.output).not.toContain('example/backpack:ki-env-binding-claude')
          expect(result.output).toContain('example/backpack:ki-auditor')
        }
      })

      // A rubric that reads other repositories' declarations, such as ki-repo-backpack's bot skill reach, needs the
      // whole list to tell a retired name from a missing one, whatever the audited repository declares.
      test('hands every rubric the whole retired-skill list with successors, whatever the repository declares', async () => {
        const box = await sandbox()
        await installSkillsBackpack(box.data, [{ name: 'ki-auditor', deps: [] }])
        await box.data.write(
          'ki/backpacks/example/backpack/skills/ki-auditor/scripts/rubric/items/index.ts',
          expecting('ki-auditor', 'context.retiredSkillNames', [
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
          ])
        )
        await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-auditor]\n')

        const audit = await box.run('ki repo audit --reporter-levels info')
        const conform = await box.run('ki repo conform --dry-run --reporter-levels info')

        for (const result of [audit, conform]) {
          expect(result.output).not.toContain('VIOLATION')
          expect(result.exitCode).toBe(0)
          expect(result.output).toContain('example/backpack:ki-auditor')
        }
      })

      test('still refuses an unknown name that is not retired', async () => {
        const box = await sandbox()
        await installSkillsBackpack(box.data, [{ name: 'ki-auditor', deps: [] }])
        await box.project.write(
          '.ki.toml',
          '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-auditor]\n\n[skills.ki-env-binding-claude]\n\n[skills.ki-env-binding-codex]\n'
        )

        const result = await box.run('ki repo audit')

        expect(result.exitCode).toBe(1)
        expect(result.output).toContain(
          'declared skill ki-env-binding-codex is provided by no declared backpack (example/backpack)'
        )
      })
    })

    test('refuses --skill naming a skill not among the declared skills', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [{ name: 'ki-foundation', deps: [] }])
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-foundation]\n')

      const result = await box.run('ki repo audit --skill ki-nonexistent')

      expect(result.exitCode).toBe(2)
      expect(result.output).toContain('--skill must name one declared resolved skill')
    })

    test('refuses a declared skill not available from any installed backpack', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-missing]\n')

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(
        'provided by no declared backpack (example/backpack); example/backpack is not installed'
      )
    })

    test('names the data root searched for a declared backpack that is not installed', async () => {
      const box = await sandbox()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-missing]\n')
      await box.data.write('ki/.keep', '')
      const present = await box.run('ki repo audit')
      expect(present.output).toContain(`example/backpack is not installed in data root ${box.data.path}/ki`)

      const absent = `${box.root.path}/run-home/.local/share/ki`
      box.setEnv({ KI_DATA_HOME: absent })
      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(
        `example/backpack is not installed: data root ${absent} does not exist; check KI_DATA_HOME, XDG_DATA_HOME and HOME`
      )
    })

    test('refuses a declared skill missing from its installed provider', async () => {
      const box = await sandbox()
      await box.setupExampleBackpack()
      await box.project.write('.ki.toml', '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-missing]\n')

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(
        'declared skill ki-missing is provided by no declared backpack (example/backpack)'
      )
    })

    test('resolves bare skill names across distinct backpack prefixes', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [{ name: 'ki-shared', deps: [] }])
      const root = 'ki/backpacks/other/backpack'
      await box.data.write(`${root}/.ki.toml`, '[skills.ki-repo-backpack]\nprefix = "hnr"\n')
      await box.data.write(`${root}/skills/hnr-shared/SKILL.md`, '---\nname: hnr-shared\nki-depends-on: []\n---\n')
      await box.data.write(
        `${root}/skills/hnr-shared/scripts/rubric/items/index.ts`,
        rubric(
          "[{ code: 'F', title: 'Family', items: [{ kind: 'mechanical', code: 'R-1', title: 'Order', level: 'FAIL', phase: 'PRIMARY', audit: async () => [{ status: 'INFO', message: 'hnr-shared' }] }] }]",
          'hnr-shared'
        )
      )
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["example/backpack", "other/backpack"]\n\n[skills.ki-shared]\n\n[skills.hnr-shared]\n'
      )

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(0)
      expect(result.output).toContain('example/backpack:ki-shared')
      expect(result.output).toContain('other/backpack:hnr-shared')
    })

    test('rejects a backpack-qualified repository skill declaration', async () => {
      const box = await sandbox()
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["other/backpack"]\n\n[skills."other/backpack:hnr-shared"]\n'
      )

      const result = await box.run('ki repo audit')

      expect(result.exitCode).toBe(1)
      expect(result.output).toContain('must be [skills.<prefix>-<name>]')
    })

    test('selecting one skill by --skill pulls in its declared dependency', async () => {
      const box = await sandbox()
      await installSkillsBackpack(box.data, [
        { name: 'ki-foundation', deps: [] },
        { name: 'ki-feature', deps: ['ki-foundation'] }
      ])
      await box.project.write(
        '.ki.toml',
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-feature]\n\n[skills.ki-foundation]\n'
      )

      const result = await box.run('ki repo audit --skill ki-feature --reporter-levels info')

      expect(result.exitCode).toBe(0)
      expect(result.output.indexOf('example/backpack:ki-foundation')).toBeLessThan(
        result.output.indexOf('example/backpack:ki-feature')
      )
    })
  })
})
