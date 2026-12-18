// Held scope (`ki-repo` standard 4.1.5) is named by a check and never read: its INFO outcome says
// `held, not evaluated`. `ki repo audit` and `ki repo conform` must show it plainly as held, at the
// default reporter levels and in every summary, and never count a wholly held criterion evaluated.

import { realpath } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'

// The fixture skill reads its own `held_paths` as the backpack's skills read `[skills.ki-repo]`:
// GUARDED-1 reports held scope the way the shared held wrapper does, a wholly held repository in
// place of its result and a partly held one beside it; PLAIN-1 reads nothing held and always passes.
const RUBRIC = `
const item = (code, title, run) => ({
  code,
  title,
  description: 'Reports held scope or a pass.',
  sources: ['standard.md'],
  mechanical: {
    level: 'FAIL',
    remediation: { class: 'diagnostic', guidance: 'Diagnose the reported evidence.' },
    audit: { phase: 'PRIMARY', run }
  }
})
export default {
  contract: 1,
  name: 'ki-example',
  concern: 'held scope',
  createSession: async ({ repository, configuration }) => ({
    subjects: [{ families: ['F'], context: () => ({ repository, held: configuration?.held_paths ?? [] }) }],
    proposal: () => ({ writes: [] })
  }),
  families: [{
    code: 'F',
    title: 'Family',
    description: 'Reports held scope.',
    standard: 'standard.md',
    selectContext: (context) => context,
    items: [
      item('GUARDED-1', 'Guarded', ({ held }) =>
        held.includes('.')
          ? [{ status: 'INFO', message: 'held, not evaluated: this repository declares itself held in held_paths' }]
          : [
              ...held.map((path) => ({
                status: 'INFO',
                message: path + ' is held, not evaluated: nothing in it was read, so this result does not cover it',
                subject: path
              })),
              { status: 'PASS', message: 'read what is not held' },
              { status: 'INFO', message: 'context that is not held scope' }
            ]
      ),
      item('PLAIN-1', 'Plain', () => [{ status: 'PASS', message: 'fine' }])
    ]
  }]
}
`

const declaration = (held?: string): string =>
  `[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-example]\n${held === undefined ? '' : `held_paths = ${held}\n`}`

/** A control with nothing held, a partly held repository and a wholly held one. */
const repositories = async (): Promise<{
  readonly box: Sandbox
  readonly control: string
  readonly part: string
  readonly whole: string
}> => {
  const box = await sandbox()
  await box.root.write('control/.ki.toml', declaration())
  await box.root.write('part/.ki.toml', declaration('["docs/private"]'))
  await box.root.write('whole/.ki.toml', declaration('["."]'))
  await box.setupExampleBackpack({ rubric: RUBRIC })
  return {
    box,
    control: await realpath(`${box.root.path}/control`),
    part: await realpath(`${box.root.path}/part`),
    whole: await realpath(`${box.root.path}/whole`)
  }
}

describe('[held scope in repository results]', () => {
  test('shows held scope plainly in audit results and summaries, not counted evaluated', async () => {
    const { box, control, part, whole } = await repositories()

    const result = await box.run(['ki', 'repo', '--repo', control, '--repo', part, '--repo', whole, 'audit'])

    expect(result.exitCode).toBe(0)
    // The unheld control is unchanged: no results tree, a clean pass, every criterion evaluated.
    expect(result.output).toContain(
      '╰─ summary: KI REPO AUDIT on control PASS · 1 skill · CRITERIA: EVALUATED=2/2 JUDGMENT=0\n'
    )
    // A partly held criterion read what is not held, so it counts both evaluated and held.
    expect(result.output).toContain(
      'i example/backpack:ki-example HELD · FAIL=0 WARN=0 HELD=1 · CRITERIA: EVALUATED=2/2 HELD=1 JUDGMENT=0'
    )
    expect(result.output).toContain(
      'i held [Guarded (GUARDED-1)] docs/private — docs/private is held, not evaluated: nothing in it was read'
    )
    expect(result.output).toContain(
      '╰─ summary: KI REPO AUDIT on part PASS · 1 skill · FINDINGS: HELD=1 · CRITERIA: EVALUATED=2/2 HELD=1 JUDGMENT=0\n'
    )
    // A wholly held criterion read nothing, so it is held and not evaluated.
    expect(result.output).toContain(
      'i example/backpack:ki-example HELD · FAIL=0 WARN=0 HELD=1 · CRITERIA: EVALUATED=1/2 HELD=1 JUDGMENT=0'
    )
    expect(result.output).toContain(
      'i held [Guarded (GUARDED-1)] — held, not evaluated: this repository declares itself held in held_paths'
    )
    expect(result.output).toContain(
      '╰─ summary: KI REPO AUDIT on whole PASS · 1 skill · FINDINGS: HELD=1 · CRITERIA: EVALUATED=1/2 HELD=1 JUDGMENT=0\n'
    )
    // Ordinary INFO stays below the default reporter levels; only held scope is lifted into view.
    expect(result.output).not.toContain('context that is not held scope')
    expect(result.output).toContain(
      [
        '│  ├─ ✓ control PASS=1 WARN=0 FAIL=0 · FINDINGS: FAIL=0 WARN=0 · CRITERIA: EVALUATED=2/2 JUDGMENT=0',
        '│  ├─ i part PASS=1 WARN=0 FAIL=0 · FINDINGS: FAIL=0 WARN=0 HELD=1 · CRITERIA: EVALUATED=2/2 HELD=1 JUDGMENT=0',
        '│  ╰─ i whole PASS=1 WARN=0 FAIL=0 · FINDINGS: FAIL=0 WARN=0 HELD=1 · CRITERIA: EVALUATED=1/2 HELD=1 JUDGMENT=0',
        '╰─ totals: PASS=3 WARN=0 FAIL=0 · FINDINGS: FAIL=0 WARN=0 HELD=2 · CRITERIA: EVALUATED=5/6 HELD=2 JUDGMENT=0'
      ].join('\n')
    )
  })

  test('carries the held count into concise audit summaries', async () => {
    const { box, control, whole } = await repositories()

    const result = await box.run(['ki', 'repo', '--repo', control, '--repo', whole, 'audit', '--concise'])

    expect(result).toEqual({
      exitCode: 0,
      output: [
        'summary: KI REPO AUDIT on control PASS · 1 skill · CRITERIA: EVALUATED=2/2 JUDGMENT=0',
        'summary: KI REPO AUDIT on whole PASS · 1 skill · FINDINGS: HELD=1 · CRITERIA: EVALUATED=1/2 HELD=1 JUDGMENT=0',
        'totals: KI REPO AUDIT PASS=2 WARN=0 FAIL=0 · FINDINGS: FAIL=0 WARN=0 HELD=1 · CRITERIA: EVALUATED=3/4 HELD=1 JUDGMENT=0',
        ''
      ].join('\n')
    })
  })

  test('shows held scope in conform results and its summary, leaving the control a clean pass', async () => {
    const { box, control, whole } = await repositories()

    const held = await box.run(['ki', 'repo', '--repo', whole, 'conform', '--progress', 'never'])
    const unheld = await box.run(['ki', 'repo', '--repo', control, 'conform', '--progress', 'never'])

    expect(held.exitCode).toBe(0)
    expect(held.output).toContain('i example/backpack:ki-example HELD · FAIL=0 WARN=0 FIXED=0 HELD=1')
    expect(held.output).toContain(
      'i held [Guarded (GUARDED-1)] — held, not evaluated: this repository declares itself held in held_paths'
    )
    expect(held.output).toContain('╰─ summary: KI REPO CONFORM on whole PASS · 1 skill · FINDINGS: HELD=1\n')
    expect(unheld.exitCode).toBe(0)
    expect(unheld.output).toContain('╰─ summary: KI REPO CONFORM on control PASS · 1 skill\n')
    expect(unheld.output).not.toContain('HELD')
  })
})
