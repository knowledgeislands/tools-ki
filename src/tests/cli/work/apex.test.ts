import { realpath } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'

// Summit to Apex (20): `ki work` reads every old top id, `<x>.summit` and True North's `fam.summit`, as its new one,
// `<x>.apex` and `tn.apex`, in a store moved to apexes, and a new id in a store not yet moved.

const NOW = Date.parse('2026-12-04T20:00:00Z')
const now = () => NOW

type Fields = Readonly<Record<string, string | undefined>>

const markdown = (fields: Fields, body: string): string =>
  `---\n${Object.entries(fields)
    .flatMap(([key, value]) => (value === undefined ? [] : [`${key}: ${value}`]))
    .join('\n')}\n---\n\n${body}`

/** A package's entry file, with every field status reads, the given ones over them. */
const entry = (id: string, fields: Fields = {}): string =>
  markdown(
    {
      'ki-id': id,
      'ki-level': 'regular',
      'ki-worker': 'agent',
      'ki-supervisor': 'owner',
      'ki-role': 'governor',
      'ki-repositories': '[]',
      'ki-state': 'with-worker',
      'ki-since': '2026-12-04T19:00:00Z',
      'ki-workers': '\n  - id: actor:ward\n    role: governor\n    status: active',
      ...fields
    },
    `# ${id}\n`
  )

const meeting = (id: string, participants?: string): string =>
  markdown(
    {
      'ki-id': `meeting:${id}`,
      'ki-document-type': 'meeting',
      'ki-status': 'open',
      'ki-participants': participants
    },
    '# Meeting\n'
  )

const change = (revised: string, lines: readonly string[], inputs?: string): string =>
  markdown(
    { 'ki-document-type': 'change@e11cee07f', 'ki-revised': revised, 'ki-inputs': inputs },
    ['# A change', '', '## 5. Steps', '', ...lines, ''].join('\n')
  )

/** The roster and an empty registry, which the stores here carry. */
const roster = async (box: Sandbox): Promise<void> => {
  await box.project.write('store/roster/roles/governor/_index.md', markdown({ 'ki-glyph': '🏛️' }, '# Governor\n'))
  await box.project.write('store/roster/actors/ward/_index.md', markdown({ 'ki-name': 'Ward' }, '# Ward\n'))
  await box.project.write('store/roster/actors/kin/_index.md', markdown({ 'ki-name': 'Kin' }, '# Kin\n'))
  await box.state.write('ki/registry.toml', 'schema = 1\n\n[repositories]\n')
}

/**
 * A store after the move: `ex.apex`, a sub-package whose entry file still carries its old id and parent, a package whose
 * `ki-parent` names the old top id, True North at `tn.apex`, and meetings under the apex folders, one still carrying
 * its old id; change documents link and name inputs by the old folders.
 */
const moved = async (): Promise<Sandbox> => {
  const box = await sandbox()
  box.setEnv({ TZ: 'Europe/London', MCP_CAIRN_STORE: `${box.project.path}/store` })
  await roster(box)
  await box.project.write('store/work/ex/ex.apex/_index.md', entry('ex.apex', { 'ki-level': 'territory' }))
  await box.project.write(
    'store/work/ex/ex.apex/10-alpha.change.md',
    change('2026-12-04T19:00:00Z', [
      '1. [ ] **Wait on True North.** **Defer:** owner · after [Renames (88)](../../fam/fam.summit/88-renames.change.md) step 2',
      '2. [ ] **Wait on itself.** **Defer:** owner · after [Alpha (10)](../ex.summit/10-alpha.change.md)'
    ])
  )
  await box.project.write(
    'store/work/ex/ex.apex/20-beta.change.md',
    change('2026-12-04T19:00:00Z', [], '\n  - ../../fam/fam.summit/88-renames.change.md@2026-12-04')
  )
  await box.project.write(
    'store/work/ex/ex.apex/sub/_index.md',
    entry('ex.summit+sub', { 'ki-parent': 'ex.summit', 'ki-role': undefined })
  )
  await box.project.write(
    'store/work/ex/ex.apex/early/_index.md',
    entry('ex.summit.early', { 'ki-parent': 'ex.apex', 'ki-role': undefined })
  )
  await box.project.write('store/work/ex/ex.child/_index.md', entry('ex.child', { 'ki-parent': 'ex.summit' }))
  await box.project.write('store/work/ex/ex.lost/_index.md', entry('ex.lost', { 'ki-parent': 'ex.nowhere' }))
  await box.project.write('store/work/tn/tn.apex/_index.md', entry('tn.apex', { 'ki-level': 'territory' }))
  await box.project.write(
    'store/work/tn/tn.apex/88-renames.change.md',
    change('2026-12-04T09:35:00Z', ['1. [ ] **First.**', '2. [ ] **Second.**'])
  )
  await box.project.write('store/meetings/ex.apex/20261204-call/_index.md', meeting('ex.summit.call'))
  await box.project.write(
    'store/meetings/tn.apex/20261202-legal-agenda/_index.md',
    meeting('tn.apex.legal-agenda', '\n  - id: actor:ward\n  - id: actor:kin')
  )
  return box
}

/** A store not yet moved: `ex.summit` and its meeting, as every store stood before the move. */
const unmoved = async (): Promise<Sandbox> => {
  const box = await sandbox()
  box.setEnv({ TZ: 'Europe/London', MCP_CAIRN_STORE: `${box.project.path}/store` })
  await roster(box)
  await box.project.write('store/work/ex/ex.summit/_index.md', entry('ex.summit', { 'ki-level': 'territory' }))
  await box.project.write('store/work/ex/ex.summit/sub/_index.md', entry('ex.summit+sub'))
  await box.project.write('store/work/fam/fam.summit/_index.md', entry('fam.summit', { 'ki-level': 'territory' }))
  await box.project.write('store/meetings/ex.summit/20261204-call/_index.md', meeting('ex.summit.call'))
  return box
}

const run = (box: Sandbox, command: string) => box.run(command, { now })

describe('ki work reads old top ids as their new ones', () => {
  test('status reads an old ki-id and ki-parent as the folder ids, and places a child of an old top id beneath its apex', async () => {
    const box = await moved()
    const result = await run(box, 'ki work status --all --view tree')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(
      '├─ ex.apex · with-worker · agent · since 2026-12-04T19:00:00Z\n│  ├─ ex.apex+early'
    )
    expect(result.stdout).toContain('│  ├─ ex.apex+sub · with-worker')
    expect(result.stdout).toContain('│  ╰─ ex.child · with-worker')
    const warnings = result.stdout.split('\n').filter((line) => line.includes('⚠') || line.includes('ki-'))
    expect(warnings.join('\n')).toContain(
      'work/ex/ex.apex/sub/_index.md: ki-id ex.summit+sub is read as ex.apex+sub, its folder'
    )
    expect(warnings.join('\n')).toContain(
      "work/ex/ex.apex/sub/_index.md: ki-parent ex.summit is read as ex.apex, its parent folder's id"
    )
    expect(warnings.join('\n')).toContain(
      'work/ex/ex.apex/early/_index.md: ki-id ex.summit.early is the earlier sub-package form, read as ex.apex+early'
    )
    expect(warnings.join('\n')).toContain('work/ex/ex.child/_index.md: ki-parent ex.summit is read as ex.apex')
    expect(warnings.join('\n')).toContain(
      'work/ex/ex.lost/_index.md: ki-parent ex.nowhere names no package in the store'
    )
  })

  test('base finds a store input named by its old folder in the moved one', async () => {
    const box = await moved()
    const result = await run(box, 'ki work base --format json')
    const report = JSON.parse(result.stdout) as {
      documents: { path: string; verdict: string; inputs: { verdict: string }[] }[]
    }
    const beta = report.documents.find((document) => document.path === 'work/ex/ex.apex/20-beta.change.md')
    expect(beta?.verdict).toBe('current')
  })
})

describe('ki work resolve', () => {
  test('reads past a package entry with no usable front matter, a meeting entry with none and a store with no meetings', async () => {
    const box = await sandbox()
    box.setEnv({ MCP_CAIRN_STORE: `${box.project.path}/store` })
    await box.project.write('store/work/ex/ex.bare/_index.md', '# No front matter\n')
    await box.project.write('store/work/ex/ex.broken/_index.md', '---\n: [\n---\n')
    await box.project.write('store/work/ex/ex.list/_index.md', '---\n- a\n---\n')
    await box.project.write('store/meetings/ex.apex/20261204-broken/_index.md', '---\n: [\n---\n')
    const result = await run(box, 'ki work resolve ex.bare ex.broken ex.list --format json')
    expect(result.exitCode).toBe(0)
    expect((JSON.parse(result.stdout) as { names: { kind: string | null }[] }).names.map((name) => name.kind)).toEqual([
      null,
      null,
      null
    ])
    const bare = await sandbox()
    bare.setEnv({ MCP_CAIRN_STORE: `${bare.project.path}/store` })
    await bare.project.write('store/work/ex/ex.apex/_index.md', entry('ex.apex'))
    const none = await run(bare, 'ki work resolve meeting:ex.apex.call --format json')
    expect((JSON.parse(none.stdout) as { names: { kind: string | null }[] }).names[0]?.kind).toBeNull()
  })

  const FORMS =
    'ex.summit ex.summit+sub ex.summit@governor fam.summit meeting:fam.summit.legal-agenda ex.summit.call ex.summit-forge store/work/ex/ex.summit/sub work/fam/fam.summit/88-renames.change.md meetings/ex.summit/nothing'

  test('gives each name its new form and what it names in a moved store', async () => {
    const box = await moved()
    const store = `${box.project.path}/store`
    const here = `${await realpath(box.project.path)}/store`
    const result = await run(box, `ki work resolve ${FORMS}`)
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    expect(result.stdout).toBe(
      [
        '╭─ KI WORK RESOLVE',
        `├─ ex.summit → ex.apex · package · ${store}/work/ex/ex.apex`,
        `├─ ex.summit+sub → ex.apex+sub · package · ${store}/work/ex/ex.apex/sub`,
        `├─ ex.summit@governor → ex.apex@governor · package · ${store}/work/ex/ex.apex`,
        `├─ fam.summit → tn.apex · package · ${store}/work/tn/tn.apex`,
        `├─ meeting:fam.summit.legal-agenda → meeting:tn.apex.legal-agenda · meeting · ${store}/meetings/tn.apex/20261202-legal-agenda`,
        `├─ ex.summit.call → meeting:ex.apex.call · meeting · ${store}/meetings/ex.apex/20261204-call`,
        '├─ ex.summit-forge → ex.apex-forge · not in the store',
        `├─ store/work/ex/ex.summit/sub → store/work/ex/ex.apex/sub · path · ${here}/work/ex/ex.apex/sub`,
        `├─ work/fam/fam.summit/88-renames.change.md → work/tn/tn.apex/88-renames.change.md · path · ${store}/work/tn/tn.apex/88-renames.change.md`,
        '├─ meetings/ex.summit/nothing → meetings/ex.apex/nothing · not in the store',
        '╰─ summary: NAMES=10 FOUND=8',
        ''
      ].join('\n')
    )
  })

  test('writes ki/work-resolve/v1 JSON, and finds a new id under its summit folder in a store not yet moved', async () => {
    const box = await unmoved()
    const store = `${await realpath(box.project.path)}/store`
    const result = await run(box, 'ki work resolve ex.apex tn.apex meeting:ex.apex.call --store store --format json')
    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({
      schema: 'ki/work-resolve/v1',
      store,
      names: [
        { given: 'ex.apex', id: 'ex.summit', kind: 'package', found: `${store}/work/ex/ex.summit` },
        { given: 'tn.apex', id: 'fam.summit', kind: 'package', found: `${store}/work/fam/fam.summit` },
        {
          given: 'meeting:ex.apex.call',
          id: 'meeting:ex.summit.call',
          kind: 'meeting',
          found: `${store}/meetings/ex.summit/20261204-call`
        }
      ]
    })
  })

  test('answers the id on disk in a store not yet moved, whichever form it is given', async () => {
    const box = await unmoved()
    const result = await run(
      box,
      'ki work resolve ex.summit ex.apex+sub ex.apex@governor fam.summit meeting:ex.summit.call ex.apex.call store/work/ex/ex.apex work/fam/fam.summit nothing.apex --store store --format json'
    )
    expect(result.exitCode).toBe(0)
    const ids = (JSON.parse(result.stdout) as { names: { id: string }[] }).names.map((name) => name.id)
    expect(ids).toEqual([
      'ex.summit',
      'ex.summit+sub',
      'ex.summit@governor',
      'fam.summit',
      'meeting:ex.summit.call',
      'meeting:ex.summit.call',
      'store/work/ex/ex.summit',
      'work/fam/fam.summit',
      'nothing.apex'
    ])
  })
})
