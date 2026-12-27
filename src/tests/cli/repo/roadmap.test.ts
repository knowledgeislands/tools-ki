import { execFileSync } from 'node:child_process'
import { chmod, realpath, rm, symlink } from 'node:fs/promises'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { runCommand, sandbox } from '../_cli_helper.ts'

// A normal CLI invocation cannot force a filesystem stat failure other than a
// missing path. This narrow boundary injection verifies that such a failure
// remains a diagnostic rather than being mistaken for an absent roadmap.
const roadmapStatFailure = vi.hoisted(() => ({ path: undefined as string | undefined }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...original,
    lstat: (...arguments_: Parameters<typeof original.lstat>) => {
      if (roadmapStatFailure.path === String(arguments_[0])) {
        const error = Object.assign(new Error('roadmap stat failure'), { code: 'EACCES' })
        return Promise.reject(error)
      }
      return original.lstat(...arguments_)
    }
  }
})

afterEach(() => {
  roadmapStatFailure.path = undefined
})

/** A field's written name: the `ki-` kebab form, bar a name already prefixed and an outside tool's (OUTSIDE-FIELDS a). */
const written = (key: string): string =>
  key.startsWith('ki-') || ['title', 'tags', 'aliases', 'cssclasses'].includes(key)
    ? key
    : `ki-${key.replaceAll('_', '-')}`

/** A record whose fields are named in the short form here and written in their `ki-` kebab form. */
const item = (overrides: Record<string, string | undefined> = {}): string => {
  const fields = Object.fromEntries(
    Object.entries({
      id: 'KI-TOOL-KI-CLI-003',
      title: 'Inspect governed work',
      kind: 'deliver',
      horizon: 'next',
      status: 'draft',
      blocks: '[]',
      blocked_by: '[]',
      baseline_ref: 'null',
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
      ...overrides
    }).map(([key, value]) => [written(key), value])
  )
  return `---\n${Object.entries(fields)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `${key}:${value.startsWith('\n') ? value : ` ${value}`}`)
    .join('\n')}\n---\n\n## Context\n\nTest item.\n\n## Boundary\n\nNone.\n\n## Discussion\n\n### Test\n\nTest.\n`
}

const taskLinks = [
  '',
  '  paperclip:',
  '    - authority: http://127.0.0.1:3100',
  '      scope: 558dd49e-7615-409f-b7b2-7f19e22171d9',
  '      id: b76a4ec9-be48-4a3c-8568-7885b5e6789b',
  '      key: KIS-5',
  '      url: http://127.0.0.1:3100/KIS/issues/KIS-5',
  '      relation: implementation',
  '    - authority: http://127.0.0.1:3100',
  '      scope: 558dd49e-7615-409f-b7b2-7f19e22171d9',
  '      id: 7afd7214-386e-455f-83bd-6ac4c9f1bf7f',
  '      key: KIS-5',
  '      url: http://127.0.0.1:3100/KIS/issues/KIS-6',
  '      relation: evaluation',
  '  linear:',
  '    - authority: https://linear.app',
  '      scope: example',
  '      id: 12345678-1234-1234-1234-123456789abc',
  '      key: KIS-5',
  '      url: https://linear.app/example/issue/KIS-5',
  '      relation: related'
].join('\n')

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

const knowledgeBaseConfiguration = (extra = ''): string =>
  `[repo]
backpacks = ["example/backpack"]

[skills.ki-repo-kb]

[skills.ki-repo]
primary_shape = "ki-repo-kb"
repository = "https://github.com/example/knowledge"
capital = "https://github.com/example/capital"
repo_type = "kb"
store_roles = ["notes"]

[skills.ki-work]
adapter = "roadmap"

[skills.ki-work-roadmap]

[skills.ki-decision-records]
${extra}`

const knowledgeBaseMetadata = {
  note_type: 'roadmap',
  priority: 'low',
  tags: '\n  - roadmap\n  - delivery',
  aliases: '\n  - Native proposal',
  author: 'Knowledge Islands',
  audience: 'Track shared delivery',
  dependencies: '[KBS-099]'
}

describe('[ki repo roadmap]', () => {
  test('rejects unknown list filters before reading repository inventory', async () => {
    const box = await sandbox()
    expect(await box.run('ki repo roadmap list --horizon bogus')).toEqual({
      exitCode: 2,
      output: 'ki: error: roadmap list --horizon must be one of now, next, soon, future, hold\n'
    })
    expect(await box.run('ki repo roadmap list --status bogus')).toEqual({
      exitCode: 2,
      output:
        'ki: error: roadmap list --status must be one of triage, draft, ready, in-progress, awaiting-review, done, cancelled\n'
    })
  })
  test('summarizes selected roadmaps without listing records', async () => {
    const box = await sandbox()
    const configuration = knowledgeBaseConfiguration()
    for (const repository of ['knowledge', 'delivery', 'empty', 'absent'])
      await box.project.write(`${repository}/.ki.toml`, configuration)
    await box.project.mkdir('empty/docs/roadmap/items')
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-001-now.md',
      item({ id: 'KBS-001', title: 'First item', horizon: 'now', status: 'ready' })
    )
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-002-next.md',
      item({ id: 'KBS-002', title: 'Second item', horizon: 'next', status: 'draft' })
    )
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-003-triage.md',
      item({ id: 'KBS-003', title: 'Third item', horizon: 'triage', status: 'draft' })
    )
    for (const [index, status] of ['in-progress', 'awaiting-review', 'done'].entries())
      await box.project.write(
        `delivery/docs/roadmap/items/KBS-00${index + 4}-item.md`,
        item({ id: `KBS-00${index + 4}`, horizon: 'next', status })
      )

    const result = await box.run('ki repo --repo knowledge --repo delivery --repo empty --repo absent roadmap summary')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('KI REPO ROADMAP SUMMARY')
    const lines = result.output.split('\n')
    expect(lines[0]).toMatch(/^╭─ KI REPO ROADMAP SUMMARY ─+╮$/)
    expect(lines[0]?.length).toBe(lines.find((line) => line.startsWith('╰'))?.length)
    expect(lines[1]?.startsWith('│ Repository ')).toBe(true)
    const rows = result.output
      .split('\n')
      .filter((line) => line.startsWith('│ '))
      .map((line) =>
        line
          .split('│')
          .slice(1, -1)
          .map((cell) => cell.trim())
      )
    expect(rows).toEqual([
      ['Repository', 'now', 'next', 'soon', 'future', 'hold', 'triage', 'done', 'cancelled', 'Σ'],
      ['knowledge', 'r=1 Σ=1', 'd=1 Σ=1', '—', '—', '—', 'd=1 Σ=1', '—', '—', 'd=2 r=1 Σ=3'],
      ['delivery', '—', 'ip=1 ar=1 Σ=2', '—', '—', '—', '—', 'x=1 Σ=1', '—', 'ip=1 ar=1 x=1 Σ=3'],
      ['empty', '—', '—', '—', '—', '—', '—', '—', '—', '—'],
      ['absent', '—', '—', '—', '—', '—', '—', '—', '—', '—'],
      ['Σ', 'r=1 Σ=1', 'd=1 ip=1 ar=1 Σ=3', '—', '—', '—', 'd=1 Σ=1', 'x=1 Σ=1', '—', 'd=2 r=1 ip=1 ar=1 x=1 Σ=6']
    ])
    expect(result.output).not.toContain('\nStatuses\n')
    expect(result.output).toContain(
      't=triage d=draft r=ready ip=in-progress ar=awaiting-review x=done c=cancelled; Σ=total'
    )
    expect(result.output).toContain('— no items; ? unavailable')
    expect(result.output).toContain('No roadmap: absent')
    expect(result.output).not.toContain('KBS-001')
    expect(result.output).not.toContain('First item')
    expect(result.output).not.toContain('TRD-00000001')
  })

  test('summarizes valid items but diagnoses malformed roadmap records', async () => {
    const box = await sandbox()
    await box.project.write('repo/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write('repo/docs/roadmap/items/KBS-001-valid.md', item({ id: 'KBS-001' }))
    await box.project.write('repo/docs/roadmap/items/KBS-002-invalid.md', item({ id: 'KBS-002', status: 'closed' }))

    const result = await box.run('ki repo --repo repo roadmap summary')

    expect(result.exitCode).toBe(1)
    expect(result.output).toMatch(/│ repo\s+│\s+— │\s+d=1 Σ=1 │/)
    expect(result.output).toMatch(/│\s+d=1 Σ=1 │\n/)
    expect(result.output).toContain('has an invalid lifecycle status')
    expect(result.output).toContain('counts include valid items only')
    expect(result.output).not.toContain('Inspect governed work')

    await box.project.write(
      'misconfigured/.ki.toml',
      knowledgeBaseConfiguration().replace('adapter = "roadmap"', 'adapter = "kb-streams"')
    )
    const unavailable = await box.run('ki repo --repo misconfigured roadmap summary')
    expect(unavailable.exitCode).toBe(1)
    expect(unavailable.output).toContain(
      '[skills.ki-work].adapter = "kb-streams" is no longer supported: the Knowledge Base adapter gave way to the one roadmap adapter; declare "roadmap", with records in docs/roadmap/items/'
    )
    expect(unavailable.output).toMatch(/│ misconfigured\s+│\s+\? │/)
    expect(unavailable.output).not.toContain('No roadmap:')
  })

  test('distinguishes repositories with the same basename in the summary', async () => {
    const box = await sandbox()
    for (const repository of ['first/repo', 'second/repo'])
      await box.project.write(`${repository}/.ki.toml`, knowledgeBaseConfiguration())

    const result = await box.run('ki repo --repo first/repo --repo second/repo roadmap summary')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain(await realpath(`${box.project.path}/first/repo`))
    expect(result.output).toContain(await realpath(`${box.project.path}/second/repo`))
  })

  test('lists flat Knowledge Base work items from docs/roadmap/items/ and reads past its folder pages', async () => {
    const box = await sandbox()
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write('knowledge/docs/roadmap/_index.md', '---\nki-areas: { KBS: 2 }\n---\n\n# Roadmap\n')
    await box.project.write('knowledge/docs/roadmap/_IDEAS.md', '# Ideas\n\n- Not a record.\n')
    await box.project.write('knowledge/docs/roadmap/items/_index.md', '---\nki-note-type: index\n---\n\n# Items\n')
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-001-native-proposal.md',
      item({
        id: 'KBS-001',
        title: 'Native proposal',
        horizon: 'now',
        status: 'awaiting-review',
        ...knowledgeBaseMetadata
      })
    )
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-002-later-proposal.md',
      item({ id: 'KBS-002', title: 'Later proposal', horizon: 'future' })
    )
    const before = await box.project.read('knowledge/docs/roadmap/items/KBS-001-native-proposal.md')
    const ledger = await box.project.read('knowledge/docs/roadmap/_index.md')

    const result = await box.run('ki repo --repo knowledge roadmap list')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('├─ roadmap (2)')
    expect(result.output).toContain('KBS-001 [awaiting-review] Native proposal')
    expect(result.output).toContain('KBS-002 [draft] Later proposal')
    expect(result.output).toContain('╰─ summary: ITEMS=2 NOW=1 NOT_DONE=2 DONE=0 GAPS=2')
    expect(result.output).not.toContain('_index')
    expect(result.output).not.toContain('_IDEAS')
    expect(result.output).not.toContain('retired')
    expect(await box.project.read('knowledge/docs/roadmap/items/KBS-001-native-proposal.md')).toBe(before)
    expect(await box.project.read('knowledge/docs/roadmap/_index.md')).toBe(ledger)
  })

  test('warns on retired roadmap positions without reading them or changing the exit status', async () => {
    const box = await sandbox()
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write('knowledge/Streams/Roadmap/KBS-001-stranded.md', item({ id: 'KBS-001' }))
    await box.project.write('knowledge/docs/roadmap/_ISSUES.md', '---\nareas: { KBS: 3 }\n---\n')
    await box.project.write(
      'knowledge/docs/roadmap/_index.md',
      '---\nlast_id: 3\nareas: { KBS: 3 }\nki-work: ki.sop.tools\nwork: ki.sop.tools\n---\n'
    )
    await box.project.write('knowledge/docs/roadmap/README.md', '# Roadmap\n')
    await box.project.write('knowledge/docs/roadmap/KBS-002-stranded.md', item({ id: 'KBS-002' }))
    await box.project.write('knowledge/docs/roadmap/KBS-003-stranded.md', item({ id: 'KBS-003' }))
    await box.project.write('knowledge/docs/roadmap/items/Roadmap.md', '# Roadmap\n')
    await box.project.write('knowledge/graph/KBS-004-graph-node.md', item({ id: 'KBS-004' }))
    await box.project.write('knowledge/knowledge/KBS-005-graph-node.md', item({ id: 'KBS-005' }))
    await box.project.write(
      'absent/.ki.toml',
      knowledgeBaseConfiguration().replace('example/knowledge', 'example/absent')
    )
    await box.project.write('absent/docs/roadmap/KBS-001-stranded.md', item({ id: 'KBS-001' }))

    const result = await box.run('ki repo --repo knowledge roadmap list')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('├─ roadmap (0)')
    expect(result.output).toContain(
      'docs/roadmap/ holds 2 records directly, not read; records sit in docs/roadmap/items/'
    )
    expect(result.output).toContain(
      "docs/roadmap/_ISSUES.md is the ledger's retired name, not read; the ledger is docs/roadmap/_index.md"
    )
    expect(result.output).toContain(
      'docs/roadmap/_index.md names last_id, areas, work, retired field names not read; ledger fields are ki- and kebab case, as ki-last-id, ki-areas, ki-work'
    )
    expect(result.output).toContain('docs/roadmap/README.md is a retired folder page; a folder opens on _index.md')
    expect(result.output).toContain(
      'docs/roadmap/items/Roadmap.md is a retired folder page; a folder opens on _index.md'
    )
    expect(result.output).toContain('Streams/Roadmap/ is retired and not read; records sit in docs/roadmap/items/')
    expect(result.output).not.toContain('graph')
    expect(result.output).not.toContain('KBS-00')

    const absent = await box.run('ki repo --repo absent roadmap list --format json')
    expect(absent.exitCode).toBe(0)
    expect(JSON.parse(absent.output).repositories).toEqual([
      expect.objectContaining({
        roadmap: 'absent',
        warnings: ['docs/roadmap/ holds 1 record directly, not read; records sit in docs/roadmap/items/']
      })
    ])
  })

  test('names a single retired ledger field and passes over a ledger it cannot read or parse', async () => {
    const box = await sandbox()
    const ledgers = {
      single: '---\nwork: ex.tools\n---\n',
      broken: '---\nki-areas: [unclosed\n---\n',
      listed: '---\n- one\n---\n',
      bare: '# Ledger\n'
    }
    for (const [name, ledger] of Object.entries(ledgers)) {
      await box.project.write(
        `${name}/.ki.toml`,
        knowledgeBaseConfiguration().replace('example/knowledge', `example/${name}`)
      )
      await box.project.write(`${name}/docs/roadmap/_index.md`, ledger)
    }
    await box.project.write(
      'folder/.ki.toml',
      knowledgeBaseConfiguration().replace('example/knowledge', 'example/folder')
    )
    await box.project.mkdir('folder/docs/roadmap/_index.md')

    const result = await box.run(
      'ki repo --repo single --repo broken --repo listed --repo bare --repo folder roadmap list --format json'
    )

    expect(result.exitCode).toBe(0)
    expect(
      Object.fromEntries(
        JSON.parse(result.output).repositories.map((entry: { identity: string; warnings?: string[] }) => [
          entry.identity,
          entry.warnings ?? []
        ])
      )
    ).toEqual({
      'example/single': [
        'docs/roadmap/_index.md names work, retired field name not read; ledger fields are ki- and kebab case, as ki-work'
      ],
      'example/broken': [],
      'example/listed': [],
      'example/bare': [],
      'example/folder': []
    })
  })

  test('projects adapter-owned KB metadata alongside a strict project roadmap in one selection', async () => {
    const box = await sandbox()
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-001-native-proposal.md',
      item({ id: 'KBS-001', title: 'Native proposal', ...knowledgeBaseMetadata })
    )
    await box.project.write(
      'project/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('project/docs/roadmap/items/KI-TOOL-KI-CLI-003-project-item.md', item())

    const result = await box.run('ki repo --repo project --repo knowledge roadmap list --horizon next --status draft')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work')
    expect(result.output).toContain('KBS-001 [draft] Native proposal')
    expect(result.output).not.toContain('unsupported or repeated field ki-note-type')
  })

  test('warns on each unknown Knowledge Base record field without changing the exit status', async () => {
    const box = await sandbox()
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-001-prioritised.md',
      item({ id: 'KBS-001', priority: 'high', size: 's', note_type: 'roadmap', tags: '\n  - roadmap\n  - delivery' })
    )
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-002-owned.md',
      item({ id: 'KBS-002', owner: 'x', aliases: '\n  - Owned\n  - Claimed', audience: 'Delivery' })
    )
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-003-known.md',
      item({
        id: 'KBS-003',
        note_type: 'roadmap',
        tags: '[roadmap]',
        author: 'Knowledge Islands',
        created: '2026-09-01',
        'ki-document-type': 'roadmap-record@2026-11-01'
      })
    )

    const result = await box.run('ki repo --repo knowledge roadmap list')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('├─ roadmap (3)')
    expect(result.output).toContain('├─ warnings (2)')
    expect(result.output).not.toContain('KBS-001-prioritised.md')
    expect(result.output).toContain('KBS-002-owned.md: unknown field ki-owner\n')
    expect(result.output).toContain('KBS-002-owned.md: unknown field ki-audience\n')
    expect(result.output).not.toContain('KBS-003-known.md')
    expect(result.output).not.toMatch(/unknown field (tags|aliases|ki-note-type|ki-author|ki-created|ki-document-type)/)

    const summary = await box.run('ki repo --repo knowledge roadmap summary')
    expect(summary.exitCode).toBe(0)
    expect(summary.output).toContain('Warnings\n  KBS-002-owned.md: unknown field ki-owner')

    const json = await box.run('ki repo --repo knowledge roadmap list --format json')
    expect(json.exitCode).toBe(0)
    expect(JSON.parse(json.output).repositories[0].warnings).toEqual([
      'KBS-002-owned.md: unknown field ki-owner',
      'KBS-002-owned.md: unknown field ki-audience'
    ])

    await box.project.write(
      'project/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('project/docs/roadmap/items/KI-TOOL-KI-CLI-003-owned.md', item({ owner: 'x' }))
    const strict = await box.run('ki repo --repo project roadmap list')
    expect(strict.exitCode).toBe(1)
    expect(strict.output).toContain('has unsupported or repeated field ki-owner')
    expect(strict.output).not.toContain('unknown field ki-owner')
  })

  test('warns on a record on old field forms and does not read it, without a fault', async () => {
    // As the backpack's roadmap checker does (ITEM-2): one warning per record, naming each old form and its new name.
    const box = await sandbox()
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-001-unprefixed.md',
      '---\nid: KBS-001\ntitle: Unprefixed\nstatus: triage\nblocks: []\nblocked_by: []\nbaseline_ref: null\ncreated_at: 2026-09-01T00:00:00Z\nupdated_at: 2026-09-01T00:00:00Z\nnote_type: roadmap\ntags: [roadmap]\n---\n'
    )
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-002-snake.md',
      item({ id: 'KBS-002', created_at: undefined, 'ki-created_at': '2026-09-01T00:00:00Z' })
    )
    await box.project.write('knowledge/docs/roadmap/items/KBS-003-current.md', item({ id: 'KBS-003' }))
    await box.project.write(
      'project/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    for (const [slug, field] of [
      ['housekeeping', 'ki-housekeeping_template'],
      ['scheduled', 'ki-scheduled_for']
    ] as const)
      await box.project.write(
        `project/docs/roadmap/items/KI-TOOL-KI-CLI-00${slug === 'housekeeping' ? 3 : 4}-${slug}.md`,
        item({ id: `KI-TOOL-KI-CLI-00${slug === 'housekeeping' ? 3 : 4}`, [field]: 'HK-001' })
      )

    const result = await box.run('ki repo --repo knowledge roadmap list --format json')
    const project = await box.run('ki repo --repo project roadmap list')

    expect(result.exitCode, result.output).toBe(0)
    const [knowledge] = JSON.parse(result.output).repositories
    expect(knowledge.faults).toBeUndefined()
    expect(knowledge.warnings).toEqual([
      'KBS-001-unprefixed.md: old field forms id, status, blocks, blocked_by, baseline_ref, created_at, updated_at, note_type for ki-id, ki-status, ki-blocks, ki-blocked-by, ki-baseline-ref, ki-created-at, ki-updated-at, ki-note-type; the one-time migration renames them, and the record is not read until then',
      'KBS-002-snake.md: old field form ki-created_at for ki-created-at; the one-time migration renames it, and the record is not read until then'
    ])
    // Only the current record is read; the two on old forms are neither listed nor faulted.
    expect(knowledge.items).toBe(1)
    expect(project.exitCode, project.output).toBe(0)
    expect(project.output).toContain(
      'KI-TOOL-KI-CLI-003-housekeeping.md: old field form ki-housekeeping_template for ki-housekeeping-template; the one-time migration renames it, and the record is not read until then'
    )
    expect(project.output).toContain(
      'KI-TOOL-KI-CLI-004-scheduled.md: old field form ki-scheduled_for for ki-scheduled-for'
    )
  })

  test('pins the Knowledge Base record known fields to the backpack roadmap checker', async () => {
    // Mirrors RECORD_FIELDS plus KB_NOTE_FIELDS in ki-agent-backpack
    // skills/work/ki-work-roadmap/scripts/rubric/contexts/kb-roadmap.ts, where ki-repo-kb-streams' record checks
    // went under KB-FOLD b, each written in its ki- kebab form under Repository shapes (11) (FM-PREFIX,
    // FIELD-CASE a, FIELD-VOCAB b), and Obsidian's fields, which keep their names (OUTSIDE-FIELDS a).
    // A change to either list needs the matching change on the other side.
    const known = [
      'id',
      'title',
      'status',
      'blocks',
      'blocked_by',
      'baseline_ref',
      'created_at',
      'updated_at',
      'area',
      'theme',
      'horizon',
      'kind',
      'purpose',
      'project',
      'initiative',
      'component',
      'resolution',
      'resolution_target',
      'waiting_on_trades',
      'intake_disposition',
      'intake_disposition_target',
      'transferred_from',
      'housekeeping_template',
      'scheduled_for',
      'task_links',
      'hold',
      'note_type',
      'updated',
      'reviewed',
      'created',
      'author',
      'tags',
      'aliases',
      'cssclasses'
    ]
    const box = await sandbox()
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    for (const [index, field] of [...known, 'owner', 'ki-title'].entries()) {
      const id = `KBS-${String(index + 1).padStart(3, '0')}`
      await box.project.write(`knowledge/docs/roadmap/items/${id}-probe.md`, item({ id, [field]: 'probe' }))
    }

    const result = await box.run('ki repo --repo knowledge roadmap list --format json')

    // A known field may fail its own validation, but only the field outside the set is unknown.
    expect(JSON.parse(result.output).repositories[0].warnings).toEqual([
      `KBS-${String(known.length + 1).padStart(3, '0')}-probe.md: unknown field ki-owner`,
      `KBS-${String(known.length + 2).padStart(3, '0')}-probe.md: unknown field ki-title`
    ])
  })

  test('resolves roadmaps only from the declared work adapter and what it requires', async () => {
    const box = await sandbox()
    const project =
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    await box.project.write('undeclared/.ki.toml', project)
    await box.project.write('undeclared/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md', item({ status: 'done' }))
    await box.project.write(
      'remote/.ki.toml',
      `${project}\n[skills.ki-work]\nadapter = "linear"\nlinear_team = "ENG"\n`
    )
    // The Linear adapter's settings are keys on ki-work; the retired [skills.ki-work-linear] table no longer serves.
    await box.project.write(
      'teamless/.ki.toml',
      `${project}\n[skills.ki-work]\nadapter = "linear"\n\n[skills.ki-work-linear]\nteam = "ENG"\n`
    )
    await box.project.write('remote/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md', item({ status: 'done' }))
    await box.project.write('untabled/.ki.toml', `${project}\n[skills.ki-work]\nadapter = "roadmap"\n`)
    await box.project.write('unknown/.ki.toml', `${project}\n[skills.ki-work]\nadapter = "jira"\n`)
    await box.project.write('retired/.ki.toml', `${project}\n[skills.ki-work]\nadapter = "github-issues"\n`)
    await box.project.write(
      'inapplicable/.ki.toml',
      `${project}\n[skills.ki-work]\nadapter = "kb-streams"\n\n[skills.ki-work-kb-streams]\n`
    )
    const undeclared = await realpath(`${box.project.path}/undeclared`)

    const listed = await box.run('ki repo --repo undeclared --repo remote roadmap list')
    const pruned = await box.run('ki repo --repo undeclared --repo remote roadmap prune')
    const exact = await box.run('ki repo --repo undeclared roadmap prune KI-TOOL-KI-CLI-003')
    const moved = await box.run('ki repo --repo remote roadmap promote KI-TOOL-KI-CLI-003')
    const untabled = await box.run('ki repo --repo untabled roadmap list')
    const teamless = await box.run('ki repo --repo teamless roadmap list')
    const unknown = await box.run('ki repo --repo unknown roadmap prune')
    const retired = await box.run('ki repo --repo retired roadmap prune')
    const inapplicable = await box.run('ki repo --repo inapplicable roadmap list')

    expect(listed.exitCode).toBe(0)
    expect(listed.output).toContain('no roadmap')
    expect(listed.output).not.toContain('KI-TOOL-KI-CLI-003')
    expect(pruned).toEqual({ exitCode: 0, output: 'ki repo roadmap prune: no done or cancelled work items\n' })
    expect(exact).toEqual({
      exitCode: 2,
      output: `ki: error: repository ${undeclared} declares no local roadmap adapter\n`
    })
    expect(moved.exitCode).toBe(2)
    expect(moved.output).toContain('declares no local roadmap adapter')
    expect(untabled.exitCode).toBe(1)
    expect(untabled.output).toContain('[skills.ki-work].adapter = "roadmap" requires [skills.ki-work-roadmap]')
    expect(teamless.exitCode).toBe(1)
    expect(teamless.output).toContain('[skills.ki-work].adapter = "linear" requires [skills.ki-work].linear_team')
    expect(unknown.exitCode).toBe(2)
    expect(unknown.output).toContain('[skills.ki-work].adapter must be one of "roadmap", "linear"\n')
    expect(retired.exitCode).toBe(2)
    expect(retired.output).toContain(
      '[skills.ki-work].adapter = "github-issues" is no longer supported: ki-work-github-issues folded into the Linear adapter; declare "linear" with [skills.ki-work].linear_team'
    )
    expect(inapplicable.exitCode).toBe(1)
    expect(inapplicable.output).toContain(
      '[skills.ki-work].adapter = "kb-streams" is no longer supported: the Knowledge Base adapter gave way to the one roadmap adapter'
    )
    await expect(box.project.read('undeclared/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md')).resolves.toContain(
      'status: done'
    )
    await expect(box.project.read('remote/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md')).resolves.toContain(
      'status: done'
    )
  })

  test('treats absent Knowledge Base roadmaps as empty but diagnoses malformed ones', async () => {
    const box = await sandbox()
    const configuration = knowledgeBaseConfiguration()
    await box.project.write('missing/.ki.toml', configuration)
    await box.project.write('missing/Streams/Roadmap/KI-TOOL-KI-CLI-003-project-item.md', item())
    await box.project.write('malformed/.ki.toml', configuration)
    await box.project.write('malformed/docs/roadmap/items/KBS-001-valid.md', item({ id: 'KBS-001', title: 'Valid' }))
    await box.project.write(
      'malformed/docs/roadmap/items/KBS-002-invalid.md',
      item({ id: 'KBS-002', status: 'closed' })
    )
    await box.project.write('repeated/.ki.toml', configuration)
    await box.project.write(
      'repeated/docs/roadmap/items/KBS-001-repeated.md',
      item({ id: 'KBS-001', ...knowledgeBaseMetadata }).replace(
        'title: Inspect governed work',
        'title: Inspect governed work\ntitle: Repeated title'
      )
    )
    await box.project.write('structured-common/.ki.toml', configuration)
    await box.project.write(
      'structured-common/docs/roadmap/items/KBS-001-structured-common.md',
      item({ id: 'KBS-001', ...knowledgeBaseMetadata }).replace(
        'title: Inspect governed work',
        'title:\n  - Invalid common structure'
      )
    )

    const missing = await box.run('ki repo --repo missing roadmap list')
    const malformed = await box.run('ki repo --repo malformed roadmap list')
    const repeated = await box.run('ki repo --repo repeated roadmap list')
    const structuredCommon = await box.run('ki repo --repo structured-common roadmap list')

    expect(missing.exitCode).toBe(0)
    expect(missing.output).toContain('○ no roadmap')
    expect(missing.output).not.toContain('KI-TOOL-KI-CLI-003')
    expect(malformed.exitCode).toBe(1)
    expect(malformed.output).toContain('has an invalid lifecycle status')
    expect(repeated.exitCode).toBe(1)
    expect(repeated.output).toContain('has unsupported or repeated field title')
    expect(structuredCommon.exitCode).toBe(1)
    expect(structuredCommon.output).toContain('frontmatter must contain simple key-value fields')
    await expect(box.project.read('malformed/docs/roadmap')).rejects.toThrow()
  })

  test('promotes and prunes flat Knowledge Base work items without changing the ledger', async () => {
    const box = await sandbox()
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write('knowledge/docs/roadmap/items/_index.md', 'last_id: 2\n')
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-001-next.md',
      item({ id: 'KBS-001', ...knowledgeBaseMetadata })
    )
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-002-done.md',
      item({ id: 'KBS-002', title: 'Done item', status: 'done' })
    )

    const before = await box.project.read('knowledge/docs/roadmap/items/KBS-001-next.md')
    expect(
      (
        await box.run('ki repo --repo knowledge roadmap promote KBS-001', {
          now: () => Date.parse('2026-09-02T00:00:00Z')
        })
      ).exitCode
    ).toBe(0)
    expect((await box.run('ki repo --repo knowledge roadmap prune --no-commit KBS-002')).exitCode).toBe(0)
    await expect(box.project.read('knowledge/docs/roadmap/items/KBS-001-next.md')).resolves.toBe(
      before
        .replace('horizon: next', 'horizon: now')
        .replace('ki-updated-at: 2026-09-01T00:00:00Z', 'ki-updated-at: 2026-09-02T00:00:00Z')
    )
    await expect(box.project.read('knowledge/docs/roadmap/items/KBS-002-done.md')).rejects.toThrow()
    await expect(box.project.read('knowledge/docs/roadmap/items/_index.md')).resolves.toBe('last_id: 2\n')
    await expect(box.project.read('knowledge/docs/roadmap')).rejects.toThrow()
  })

  test('lists and filters grouped governed work items without JSON output', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/repo"\ncapital = "https://github.com/example/capital"\n'
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md',
      item({ blocked_by: '[KI-OTHER-999]' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-010-cleanup.md',
      item({
        id: 'KI-TOOL-KI-CLI-010',
        title: 'Cleanup',
        horizon: 'future',
        status: 'awaiting-review',
        baseline_ref: 'a'.repeat(40)
      })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-011-done.md',
      item({ id: 'KI-TOOL-KI-CLI-011', title: 'Done', status: 'done' })
    )
    const root = await realpath(`${box.project.path}/repo`)
    await box.state.write(
      'ki/registry.toml',
      localRegistry([{ key: 'repo', repository: 'https://github.com/example/repo', path: root }])
    )

    const text = await box.run('ki repo --repo repo roadmap list --horizon next --status draft')
    const accepted = await box.run('ki repo --repo repo roadmap list --status awaiting-review')
    const done = await box.run('ki repo --repo repo roadmap list --status done')
    const empty = await box.run('ki repo --repo repo roadmap list --horizon now')
    const territory = await box.run('ki repo --estate roadmap list --status awaiting-review')
    const format = await box.run('ki repo --repo repo roadmap list --format json')
    const invalidFormat = await box.run('ki repo --repo repo roadmap list --format yaml')

    expect(text).toEqual({
      exitCode: 0,
      output: `╭─ KI REPO ROADMAP\n│  ╰─ 📁 repo (${root})\n├─ roadmap (1)\n│  ╰─ next (1)\n│     ╰─ KI-TOOL-KI-CLI-003 [draft] Inspect governed work\n├─ gaps (2)\n│  ├─ ! KI-TOOL-KI-CLI-003: migration window: a record should declare ki-size: s, m, l or xl\n│  ╰─ ! KI-TOOL-KI-CLI-003: assignee window: an open record should declare ki-assignee: owner, work/<id>, run/<name>, person/<handle> or repo/<name>\n╰─ summary: ITEMS=1 NOW=0 NOT_DONE=1 DONE=0 GAPS=1\n`
    })
    expect(accepted.output).toContain('KI-TOOL-KI-CLI-010 [awaiting-review] Cleanup')
    expect(accepted.output).toContain('summary: ITEMS=1 NOW=0 NOT_DONE=1 DONE=0')
    expect(done.output).toContain('summary: ITEMS=1 NOW=0 NOT_DONE=0 DONE=1')
    expect(accepted.output).not.toContain('KI-TOOL-KI-CLI-003')
    expect(territory.output).toContain('KI-TOOL-KI-CLI-010 [awaiting-review] Cleanup')
    expect(empty.output).toContain('├─ roadmap (0)\n╰─ summary')
    expect(empty.output).toContain('summary: ITEMS=0 NOW=0 NOT_DONE=0 DONE=0')
    expect(empty.output).not.toContain('items: none')
    expect(format.exitCode).toBe(0)
    expect(JSON.parse(format.output)).toEqual({
      schema: 'ki/roadmap/v1',
      repositories: [
        {
          identity: 'example/repo',
          repository: 'https://github.com/example/repo',
          roadmap: 'present',
          items: 3
        }
      ],
      items: expect.arrayContaining([
        {
          identity: 'example/repo',
          repository: 'https://github.com/example/repo',
          id: 'KI-TOOL-KI-CLI-003',
          area: null,
          areaTitle: null,
          theme: null,
          title: 'Inspect governed work',
          horizon: 'next',
          lane: 'next',
          status: 'draft',
          kind: 'deliver',
          purpose: null,
          project: null,
          initiative: null,
          component: null,
          priority: 'medium',
          size: null,
          assignee: null,
          legacy: [],
          gaps: [
            'migration window: a record should declare ki-size: s, m, l or xl',
            'assignee window: an open record should declare ki-assignee: owner, work/<id>, run/<name>, person/<handle> or repo/<name>'
          ],
          blocks: [],
          blockedBy: ['KI-OTHER-999'],
          createdAt: '2026-09-01T00:00:00Z',
          updatedAt: '2026-09-01T00:00:00Z',
          record: 'https://github.com/example/repo/blob/HEAD/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md'
        }
      ])
    })
    expect(format.output).not.toContain(root)
    expect(invalidFormat).toEqual({
      exitCode: 2,
      output: 'ki: error: roadmap list --format must be text or json\n'
    })
  })

  test('ignores the canonical issue-allocation ledger when reading work items', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('repo/docs/roadmap/_index.md', '---\nki-areas: { CLI: 3 }\n---\n')
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md', item())

    const result = await box.run('ki repo --repo repo roadmap list')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('roadmap (1)')
    expect(result.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work')
  })

  test('reads past the renamed _index.md ledger and a record’s ki-document-type', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('repo/docs/roadmap/_index.md', '---\nki-areas: { CLI: 3 }\n---\n')
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md',
      item({ 'ki-document-type': 'roadmap-record@2026-11-01' })
    )

    const result = await box.run('ki repo --repo repo roadmap list')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('roadmap (1)')
    expect(result.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work')

    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md', item({ 'ki-document-type': '' }))
    const empty = await box.run('ki repo --repo repo roadmap list')
    expect(empty.exitCode).not.toBe(0)
    expect(empty.output).toContain('ki-document-type must name a document type')
  })

  test('aggregates selected roadmaps while treating absent roots as empty', async () => {
    const box = await sandbox()
    await box.project.write(
      'first/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/first"\n'
    )
    await box.project.write('first/docs/roadmap/items/KI-TOOL-KI-CLI-003-now.md', item({ horizon: 'now' }))
    await box.project.write(
      'second/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/second"\n'
    )
    await box.project.write(
      'second/docs/roadmap/items/KI-TOOL-KI-CLI-004-next.md',
      item({ id: 'KI-TOOL-KI-CLI-004', title: 'Next work' })
    )
    await box.project.write(
      'absent/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/absent"\n'
    )

    const result = await box.run('ki repo --repo first --repo second --repo absent roadmap list --aggregate')
    const json = await box.run(
      'ki repo --repo first --repo second --repo absent roadmap list --aggregate --format json --horizon next'
    )

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('╭─ KI AGGREGATE ROADMAP')
    expect(result.output).toContain('now (1)')
    expect(result.output).toContain('next (1)')
    expect(result.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work')
    expect(result.output).toContain('KI-TOOL-KI-CLI-004 [draft] Next work')
    expect(result.output).not.toContain('📁 first (1)')
    expect(result.output).not.toContain('📁 second (1)')
    expect(result.output).toContain('no roadmap (1)')
    expect(result.output).toContain('📁 absent')
    expect(result.output).toContain(
      'summary: REPOSITORIES=3 ROADMAPS=2 NO_ROADMAP=1 ITEMS=2 NOW=1 NOT_DONE=2 DONE=0 GAPS=2'
    )
    expect(json.exitCode).toBe(0)
    expect(JSON.parse(json.output)).toEqual({
      schema: 'ki/roadmap/v1',
      repositories: [
        {
          identity: 'example/first',
          repository: 'https://github.com/example/first',
          roadmap: 'present',
          items: 0
        },
        {
          identity: 'example/second',
          repository: 'https://github.com/example/second',
          roadmap: 'present',
          items: 1
        },
        {
          identity: 'example/absent',
          repository: 'https://github.com/example/absent',
          roadmap: 'absent',
          items: 0
        }
      ],
      items: [
        expect.objectContaining({
          identity: 'example/second',
          id: 'KI-TOOL-KI-CLI-004',
          record: 'https://github.com/example/second/blob/HEAD/docs/roadmap/items/KI-TOOL-KI-CLI-004-next.md'
        })
      ]
    })
    expect(json.output).not.toContain(box.project.path)
  })

  test('keeps malformed and unreadable roadmap roots as aggregate diagnostics', async () => {
    const box = await sandbox()
    await box.project.write(
      'file/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/file"\n'
    )
    await box.project.write('file/docs/roadmap/items', 'not a directory\n')
    await box.project.write('unreadable/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write('unidentified/.ki.toml', 'not = [valid toml\n')
    const unreadable = await box.project.mkdir('unreadable')
    roadmapStatFailure.path = `${unreadable}/docs/roadmap/items`

    const result = await box.run('ki repo --repo file --repo unreadable roadmap list --aggregate')
    const json = await box.run(
      'ki repo --repo file --repo unreadable --repo unidentified roadmap list --aggregate --format json'
    )

    expect(result.exitCode).toBe(1)
    expect(result.output).toContain('diagnostics (2)')
    expect(result.output).toContain('has no physical')
    expect(result.output).toContain('roadmap stat failure')
    expect(result.output).toContain('NO_ROADMAP=0')
    expect(json.exitCode).toBe(1)
    expect(JSON.parse(json.output)).toEqual({
      schema: 'ki/roadmap/v1',
      repositories: [
        {
          identity: 'example/file',
          repository: 'https://github.com/example/file',
          roadmap: 'unavailable',
          items: 0
        },
        {
          identity: 'example/knowledge',
          repository: 'https://github.com/example/knowledge',
          roadmap: 'unavailable',
          items: 0
        },
        {
          identity: null,
          repository: null,
          roadmap: 'unavailable',
          items: 0
        }
      ],
      items: []
    })
    expect(json.output).not.toContain(box.project.path)
    expect(json.output).not.toContain('roadmap stat failure')
  })

  test('isolates missing, malformed, invalid-status, and unsafe roadmap entries', async () => {
    const box = await sandbox()
    await box.project.write(
      'valid/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'valid/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md',
      item({ blocks: '[KI-TOOL-KI-CLI-010]', transferred_from: 'example/source' })
    )
    await box.project.write(
      'missing/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'invalid-status/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'invalid-status/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md',
      item({ status: 'closed' })
    )
    await box.project.write(
      'unsafe/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/unsafe"\n'
    )
    await box.project.write('unsafe/docs/roadmap/items/target.md', item())
    await symlink(
      `${box.project.path}/unsafe/docs/roadmap/items/target.md`,
      `${box.project.path}/unsafe/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md`
    )
    const valid = await realpath(`${box.project.path}/valid`)
    const missing = await realpath(`${box.project.path}/missing`)
    const invalidStatus = await realpath(`${box.project.path}/invalid-status`)
    const unsafe = await realpath(`${box.project.path}/unsafe`)

    const result = await box.run([
      'ki',
      'repo',
      '--repo',
      valid,
      '--repo',
      missing,
      '--repo',
      invalidStatus,
      '--repo',
      unsafe,
      'roadmap',
      'list'
    ])
    const json = await box.run(['ki', 'repo', '--repo', valid, '--repo', unsafe, 'roadmap', 'list', '--format', 'json'])
    const retiredFormat = await box.run('ki repo --repo valid roadmap list --format yaml')

    expect(result.output).toContain(
      `│  ╰─ 📁 valid (${valid})\n├─ roadmap (1)\n│  ╰─ next (1)\n│     ╰─ KI-TOOL-KI-CLI-003 [draft] Inspect governed work`
    )
    expect(result.output).toContain(`│  ╰─ ○ no roadmap`)
    expect(result.output).not.toContain(`repository ${missing} has no physical docs/roadmap/items directory`)
    expect(result.output).toContain(`│  ╰─ ❌ work item KI-TOOL-KI-CLI-003-inspect.md has an invalid lifecycle status`)
    expect(result.output).toContain(
      `├─ roadmap (0)\n│  ├─ ❌ work item KI-TOOL-KI-CLI-003-inspect.md must be a regular file\n│  ╰─ ❌ work item target.md must use a matching work-item identifier`
    )
    expect(result.exitCode).toBe(1)
    expect(json.exitCode).toBe(1)
    expect(JSON.parse(json.output).repositories).toHaveLength(2)
    expect(retiredFormat.exitCode).toBe(2)
    expect(retiredFormat.output).toContain('roadmap list --format must be text or json')
  })

  test('diagnoses records without frontmatter and shared identifiers in both local adapters', async () => {
    const box = await sandbox()
    const project =
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    await box.project.write('project/.ki.toml', project)
    await box.project.write('project/docs/roadmap/_index.md', '---\nki-areas: { CLI: 4 }\n---\n')
    await box.project.write('project/docs/roadmap/items/KI-TOOL-KI-CLI-003-first.md', item())
    await box.project.write(
      'project/docs/roadmap/items/KI-TOOL-KI-CLI-003-second.md',
      item({ title: 'Duplicate item' })
    )
    await box.project.write('project/docs/roadmap/items/KI-TOOL-KI-CLI-003-third.md', item({ title: 'Third holder' }))
    await box.project.write('project/docs/roadmap/items/KI-TOOL-KI-CLI-004-bare.md', '# No frontmatter\n')
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write('knowledge/docs/roadmap/items/_index.md', 'last_id: 3\n')
    await box.project.write('knowledge/docs/roadmap/items/Roadmap.md', '---\nnote_type: index\n---\n\n# Roadmap\n')
    await box.project.write('knowledge/docs/roadmap/items/KBS-001-valid.md', item({ id: 'KBS-001' }))
    await box.project.write('knowledge/docs/roadmap/items/KBS-002-first.md', item({ id: 'KBS-002' }))
    await box.project.write('knowledge/docs/roadmap/items/KBS-002-second.md', item({ id: 'KBS-002' }))
    await box.project.write('knowledge/docs/roadmap/items/KBS-003-bare.md', '# No frontmatter\n')

    const list = await box.run('ki repo --repo project --repo knowledge roadmap list')
    const summary = await box.run('ki repo --repo project --repo knowledge roadmap summary')

    for (const result of [list, summary]) {
      expect(result.exitCode).toBe(1)
      expect(result.output).toContain(
        'work item KI-TOOL-KI-CLI-003-first.md shares identifier KI-TOOL-KI-CLI-003 with KI-TOOL-KI-CLI-003-second.md, KI-TOOL-KI-CLI-003-third.md'
      )
      expect(result.output).toContain(
        'work item KI-TOOL-KI-CLI-003-third.md shares identifier KI-TOOL-KI-CLI-003 with KI-TOOL-KI-CLI-003-first.md, KI-TOOL-KI-CLI-003-second.md'
      )
      expect(result.output).toContain('work item KBS-002-second.md shares identifier KBS-002 with KBS-002-first.md')
      expect(result.output).toContain('work item KI-TOOL-KI-CLI-004-bare.md must declare canonical frontmatter')
      expect(result.output).toContain('work item KBS-003-bare.md must declare canonical frontmatter')
      expect(result.output).not.toContain('work item _index.md')
      expect(result.output).not.toContain('work item Roadmap.md')
    }
    expect(list.output).toContain('├─ roadmap (0)')
    expect(list.output).toContain('├─ roadmap (1)')
    expect(list.output).not.toContain('Duplicate item')

    await box.project.write('project/docs/roadmap/items/KI-TOOL-KI-CLI-004-bare.md', item({ id: 'KI-TOOL-KI-CLI-004' }))
    await rm(`${box.project.path}/project/docs/roadmap/items/KI-TOOL-KI-CLI-003-second.md`)
    await rm(`${box.project.path}/project/docs/roadmap/items/KI-TOOL-KI-CLI-003-third.md`)
    await box.project.write('knowledge/docs/roadmap/items/KBS-003-bare.md', item({ id: 'KBS-003' }))
    await rm(`${box.project.path}/knowledge/docs/roadmap/items/KBS-002-second.md`)

    for (const command of ['list', 'summary']) {
      const repaired = await box.run(`ki repo --repo project --repo knowledge roadmap ${command}`)
      expect(repaired.exitCode).toBe(0)
      expect(repaired.output).not.toContain('shares identifier')
    }
  })

  test('accepts future work items without the retired candidate field', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md', item())
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-future.md',
      item({ id: 'KI-TOOL-KI-CLI-004', horizon: 'future' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-005-candidate.md',
      item({ id: 'KI-TOOL-KI-CLI-005', candidate: 'true' })
    )

    const result = await box.run('ki repo --repo repo roadmap list')
    const aggregate = await box.run('ki repo --repo repo roadmap list --aggregate')

    expect(result.exitCode).toBe(1)
    expect(result.output).toContain('roadmap (2)')
    expect(result.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work')
    expect(result.output).toContain('KI-TOOL-KI-CLI-004 [draft] Inspect governed work')
    expect(result.output).toContain('KI-TOOL-KI-CLI-005-candidate.md has unsupported or repeated field ki-candidate')
    expect(result.output).toContain('summary: ITEMS=2 NOW=0 NOT_DONE=2 DONE=0')
    expect(aggregate.exitCode).toBe(1)
    expect(aggregate.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work')
    expect(aggregate.output).toContain('KI-TOOL-KI-CLI-004 [draft] Inspect governed work')
    expect(aggregate.output).toContain(
      'repo: work item KI-TOOL-KI-CLI-005-candidate.md has unsupported or repeated field ki-candidate'
    )
  })

  test('orders non-empty text output by lane, lifecycle, then identifier', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    const hold = '\n  reason: pre-empted\n  condition: "After the release"'
    const items: readonly Record<string, string | undefined>[] = [
      { id: 'KI-TOOL-KI-CLI-006', title: 'Now draft', horizon: 'now', status: 'draft' },
      { id: 'KI-TOOL-KI-CLI-005', title: 'Now in progress', horizon: 'now', status: 'in-progress' },
      { id: 'KI-TOOL-KI-CLI-014', title: 'Next draft', horizon: 'next', status: 'draft' },
      { id: 'KI-TOOL-KI-CLI-013', title: 'Next ready', horizon: 'next', status: 'ready' },
      { id: 'KI-TOOL-KI-CLI-012', title: 'Next draft first', horizon: 'next', status: 'draft' },
      { id: 'KI-TOOL-KI-CLI-015', title: 'Soon', horizon: 'soon', status: 'draft' },
      { id: 'KI-TOOL-KI-CLI-018', title: 'Future', horizon: 'future', status: 'draft' },
      { id: 'KI-TOOL-KI-CLI-016', title: 'Waiting', horizon: 'waiting-for', status: 'draft' },
      { id: 'KI-TOOL-KI-CLI-017', title: 'Held', horizon: 'hold', status: 'ready', hold },
      { id: 'KI-TOOL-KI-CLI-020', title: 'Old intake', horizon: 'triage', status: 'draft' },
      { id: 'KI-TOOL-KI-CLI-019', title: 'Intake', horizon: undefined, status: 'triage' },
      { id: 'KI-TOOL-KI-CLI-009', title: 'Done', horizon: undefined, status: 'done' },
      { id: 'KI-TOOL-KI-CLI-010', title: 'Cancelled', horizon: undefined, status: 'cancelled', resolution: 'obsolete' }
    ]
    for (const fields of items) await box.project.write(`repo/docs/roadmap/items/${fields['id']}-item.md`, item(fields))

    const result = await box.run('ki repo --repo repo roadmap list')

    expect(result.exitCode).toBe(0)
    const expectedOrder = [
      'now (2)',
      'KI-TOOL-KI-CLI-005 [in-progress] Now in progress',
      'KI-TOOL-KI-CLI-006 [draft] Now draft',
      'next (3)',
      'KI-TOOL-KI-CLI-013 [ready] Next ready',
      'KI-TOOL-KI-CLI-012 [draft] Next draft first',
      'KI-TOOL-KI-CLI-014 [draft] Next draft',
      'soon (1)',
      'future (1)',
      'hold (2)',
      'KI-TOOL-KI-CLI-017 [ready] Held',
      'KI-TOOL-KI-CLI-016 [draft] Waiting · legacy',
      'triage (2)',
      'KI-TOOL-KI-CLI-020 [draft] Old intake · legacy',
      'KI-TOOL-KI-CLI-019 [triage] Intake',
      'done (1)',
      'KI-TOOL-KI-CLI-009 [done] Done',
      'cancelled (1)',
      'KI-TOOL-KI-CLI-010 [cancelled] Cancelled'
    ]
    let previous = -1
    for (const line of expectedOrder) {
      const index = result.output.indexOf(line)
      expect(index, line).toBeGreaterThan(previous)
      previous = index
    }
    expect(result.output).toContain('summary: ITEMS=13 NOW=2 NOT_DONE=11 DONE=1 CANCELLED=1 LEGACY=2 ')
  })

  test('accepts priority and size and orders each lane by holds, priority, then size', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/repo"\n'
    )
    const items: readonly Record<string, string | undefined>[] = [
      { id: 'KI-TOOL-KI-CLI-003', title: 'Now low', horizon: 'now', priority: 'low', size: 's', assignee: 'owner' },
      {
        id: 'KI-TOOL-KI-CLI-004',
        title: 'Next blocked high',
        priority: 'high',
        size: 's',
        assignee: 'work/ki.sop.main',
        blocked_by: '[KI-TOOL-KI-CLI-007]'
      },
      { id: 'KI-TOOL-KI-CLI-005', title: 'Next medium large', size: 'l', assignee: 'owner' },
      { id: 'KI-TOOL-KI-CLI-006', title: 'Next medium small', priority: 'medium', size: 's', assignee: 'owner' },
      { id: 'KI-TOOL-KI-CLI-007', title: 'Next high', priority: 'high', size: 'xl', assignee: 'run/roadmap-assignee' },
      { id: 'KI-TOOL-KI-CLI-008', title: 'Next unsized', priority: 'high', assignee: 'person/krisb' }
    ]
    for (const fields of items) await box.project.write(`repo/docs/roadmap/items/${fields['id']}-item.md`, item(fields))

    const result = await box.run('ki repo --repo repo roadmap list')
    const json = await box.run('ki repo --repo repo roadmap list --format json')

    expect(result.exitCode).toBe(0)
    const expectedOrder = [
      'now (1)',
      'KI-TOOL-KI-CLI-003 [draft] Now low · low · size s · owner',
      'next (5)',
      'KI-TOOL-KI-CLI-007 [draft] Next high · high · size xl · run/roadmap-assignee',
      'KI-TOOL-KI-CLI-008 [draft] Next unsized · high · person/krisb',
      'KI-TOOL-KI-CLI-006 [draft] Next medium small · size s · owner',
      'KI-TOOL-KI-CLI-005 [draft] Next medium large · size l · owner',
      'KI-TOOL-KI-CLI-004 [draft] Next blocked high · high · size s · work/ki.sop.main',
      'gaps (1)',
      '! KI-TOOL-KI-CLI-008: migration window: a record should declare ki-size: s, m, l or xl'
    ]
    let previous = -1
    for (const line of expectedOrder) {
      const index = result.output.indexOf(line)
      expect(index, line).toBeGreaterThan(previous)
      previous = index
    }
    expect(result.output).not.toContain('unknown field')
    expect(result.output).toContain('summary: ITEMS=6 NOW=1 NOT_DONE=6 DONE=0 GAPS=1\n')
    const parsed = JSON.parse(json.output)
    expect(parsed.items.map((entry: { id: string }) => entry.id)).toEqual(items.map((fields) => fields['id']))
    expect(parsed.items[0]).toMatchObject({ priority: 'low', size: 's', assignee: 'owner', gaps: [] })
    expect(parsed.items[2]).toMatchObject({ priority: 'medium', size: 'l' })
    expect(parsed.items[5]).toMatchObject({
      priority: 'high',
      size: null,
      gaps: ['migration window: a record should declare ki-size: s, m, l or xl']
    })
  })

  test('rejects invalid priority and size values and an extra-large ready record', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-item.md', item({ priority: '1', size: 's' }))
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-item.md',
      item({ id: 'KI-TOOL-KI-CLI-004', size: 'huge' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-005-item.md',
      item({ id: 'KI-TOOL-KI-CLI-005', status: 'ready', size: 'xl' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-006-item.md',
      item({ id: 'KI-TOOL-KI-CLI-006', status: 'in-progress', size: 'xl' })
    )

    const result = await box.run('ki repo --repo repo roadmap list')

    expect(result.exitCode).toBe(1)
    expect(result.output).toContain('roadmap (1)')
    expect(result.output).toContain('KI-TOOL-KI-CLI-006 [in-progress] Inspect governed work · size xl · legacy')
    expect(result.output).toContain('work item KI-TOOL-KI-CLI-003-item.md ki-priority must be high, medium or low')
    expect(result.output).toContain('work item KI-TOOL-KI-CLI-004-item.md ki-size must be s, m, l or xl')
    expect(result.output).toContain(
      'work item KI-TOOL-KI-CLI-005-item.md a ready record must not be size xl; split it before Ready'
    )
  })

  test('lists each migration-window gap and exempts closed records', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/repo"\n'
    )
    const items: readonly Record<string, string | undefined>[] = [
      { id: 'KI-TOOL-KI-CLI-003', kind: undefined, size: 's', assignee: 'owner' },
      { id: 'KI-TOOL-KI-CLI-004', size: 's', assignee: 'owner', initiative: 'foundations' },
      { id: 'KI-TOOL-KI-CLI-005', size: 's', assignee: 'owner', project: 'ways-of-working', theme: 'foundations' },
      { id: 'KI-TOOL-KI-CLI-006', size: 's', assignee: 'owner', purpose: 'adoption' },
      { id: 'KI-TOOL-KI-CLI-007', size: 's', assignee: 'owner', horizon: 'waiting-for' },
      { id: 'KI-TOOL-KI-CLI-008', horizon: undefined, status: 'triage', kind: undefined, assignee: 'owner' },
      { id: 'KI-TOOL-KI-CLI-009', horizon: undefined, status: 'done', kind: undefined },
      { id: 'KI-TOOL-KI-CLI-010', horizon: undefined, status: 'cancelled', resolution: 'obsolete' }
    ]
    for (const fields of items) await box.project.write(`repo/docs/roadmap/items/${fields['id']}-item.md`, item(fields))

    const result = await box.run('ki repo --repo repo roadmap list')
    const summary = await box.run('ki repo --repo repo roadmap summary')
    const json = await box.run('ki repo --repo repo roadmap list --format json')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('gaps (6)')
    expect(result.output).toContain('! KI-TOOL-KI-CLI-003: migration window: an adopted record should declare ki-kind')
    expect(result.output).toContain(
      '! KI-TOOL-KI-CLI-004: migration window: ki-initiative is retired; name the theme in ki-theme'
    )
    expect(result.output).toContain(
      '! KI-TOOL-KI-CLI-005: migration window: the theme comes from the project; do not name it beside the project'
    )
    expect(result.output).toContain(
      '! KI-TOOL-KI-CLI-006: migration window: ki-purpose adoption is retired; use capability or upkeep'
    )
    expect(result.output).toContain(
      "! KI-TOOL-KI-CLI-007: retired: horizon 'waiting-for'; use horizon hold with a hold mapping"
    )
    expect(result.output).toContain(
      '! KI-TOOL-KI-CLI-008: migration window: a record should declare ki-size: s, m, l or xl'
    )
    expect(result.output).not.toMatch(/! KI-TOOL-KI-CLI-00(8: .*kind|9)|! KI-TOOL-KI-CLI-010/)
    expect(result.output).toContain(' GAPS=6\n')
    expect(summary.output).toContain('Gaps: 6 record(s) in the field migration window; ki repo roadmap list names each')
    expect(JSON.parse(json.output).items.at(-1).gaps).toEqual([])
  })

  test('shows each assignee, filters by it, and rejects a value outside the holder vocabulary', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/repo"\n'
    )
    const items: readonly Record<string, string | undefined>[] = [
      { id: 'KI-TOOL-KI-CLI-003', title: 'Owner work', size: 's', assignee: 'owner' },
      { id: 'KI-TOOL-KI-CLI-004', title: 'Package work', size: 's', assignee: 'work/personal.reg.household-terra' },
      { id: 'KI-TOOL-KI-CLI-005', title: 'Unassigned work', size: 's' },
      { id: 'KI-TOOL-KI-CLI-006', title: 'Closed work', horizon: undefined, status: 'done' }
    ]
    for (const fields of items) await box.project.write(`repo/docs/roadmap/items/${fields['id']}-item.md`, item(fields))

    const all = await box.run('ki repo --repo repo roadmap list')
    const held = await box.run('ki repo --repo repo roadmap list --assignee work/personal.reg.household-terra')
    const none = await box.run('ki repo --repo repo roadmap list --assignee none')
    const invalid = await box.run('ki repo --repo repo roadmap list --assignee Kris')
    const json = await box.run('ki repo --repo repo roadmap list --format json --assignee owner')

    expect(all.exitCode).toBe(0)
    expect(all.output).toContain('KI-TOOL-KI-CLI-003 [draft] Owner work · size s · owner')
    expect(all.output).toContain('KI-TOOL-KI-CLI-004 [draft] Package work · size s · work/personal.reg.household-terra')
    expect(all.output).toContain('gaps (1)')
    expect(all.output).toContain(
      '! KI-TOOL-KI-CLI-005: assignee window: an open record should declare ki-assignee: owner, work/<id>, run/<name>, person/<handle> or repo/<name>'
    )
    expect(all.output).not.toMatch(/! KI-TOOL-KI-CLI-006/)
    expect(held.output).toContain('KI-TOOL-KI-CLI-004')
    expect(held.output).not.toMatch(/KI-TOOL-KI-CLI-00[356]/)
    expect(none.output).toMatch(/KI-TOOL-KI-CLI-005 .*\n[\s\S]*KI-TOOL-KI-CLI-006/)
    expect(none.output).not.toMatch(/KI-TOOL-KI-CLI-00[34] /)
    expect(invalid).toEqual({
      exitCode: 2,
      output:
        'ki: error: roadmap list --assignee must be owner, work/<id>, run/<name>, person/<handle>, repo/<name> or none\n'
    })
    expect(JSON.parse(json.output).items).toEqual([
      expect.objectContaining({ id: 'KI-TOOL-KI-CLI-003', assignee: 'owner' })
    ])
  })

  test('rejects an assignee outside the holder vocabulary in a record', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-item.md', item({ size: 's', assignee: 'Kris' }))

    const result = await box.run('ki repo --repo repo roadmap list')

    expect(result.exitCode).toBe(1)
    expect(result.output).toContain(
      'work item KI-TOOL-KI-CLI-003-item.md ki-assignee must be owner, work/<id>, run/<name>, person/<handle> or repo/<name>'
    )
  })

  test('rejects every malformed canonical frontmatter shape', async () => {
    const box = await sandbox()
    const cases = [
      ['absent.md', 'no frontmatter\n', 'must declare canonical frontmatter'],
      ['invalid.md', '---\nwrong\n---\n', 'frontmatter must contain simple key-value fields'],
      ['missing.md', '---\nki-id: KI-TOOL-KI-CLI-003\n---\n', 'must declare title'],
      ['extra.md', item({ extra: 'field' }), 'has unsupported or repeated field ki-extra'],
      [
        'repeated.md',
        item().replace('title: Inspect governed work', 'title: Inspect governed work\ntitle: Repeated title'),
        'has unsupported or repeated field title'
      ],
      // `title` is an outside field that keeps its name (OUTSIDE-FIELDS a); there is no `ki-title` to read.
      ['ki-title.md', item({ 'ki-title': 'Prefixed title' }), 'has unsupported or repeated field ki-title'],
      ['id.md', item({ id: 'wrong' }), 'must use a matching work-item identifier'],
      ['KI-TOOL-KI-CLI-003-invalid.md', item({ theme: 'Wrong' }), 'ki-theme must be a lowercase kebab-case slug'],
      [
        'KI-TOOL-KI-CLI-003-baseline.md',
        item({ baseline_ref: 'wrong' }),
        'ki-baseline-ref must be null or a full commit ID'
      ],
      [
        'KI-TOOL-KI-CLI-003-candidate.md',
        item({ candidate: 'true' }),
        'has unsupported or repeated field ki-candidate'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-inline.md',
        item({ target: '2026-12-28' }),
        'ki-target must be a mapping of exactly date, kind and what'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-unparsable.md',
        item({ target: '\n  date: [unclosed' }),
        'ki-target must be a mapping of exactly date, kind and what'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-empty.md',
        item({ target: '\n  # no target' }),
        'ki-target must be a mapping of exactly date, kind and what'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-scalar.md',
        item({ target: '\n  due' }),
        'ki-target must be a mapping of exactly date, kind and what'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-list.md',
        item({ target: '\n  - due' }),
        'ki-target must be a mapping of exactly date, kind and what'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-extra.md',
        item({ target: '\n  date: 2026-12-28\n  kind: due\n  what: Outcome\n  owner: me' }),
        'ki-target must be a mapping of exactly date, kind and what'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-renamed.md',
        item({ target: '\n  date: 2026-12-28\n  kind: due\n  when: Outcome' }),
        'ki-target must be a mapping of exactly date, kind and what'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-numeric-date.md',
        item({ target: '\n  date: 20261228\n  kind: due\n  what: Outcome' }),
        'ki-target.date must be an ISO calendar date'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-short-date.md',
        item({ target: '\n  date: 2026-1-28\n  kind: due\n  what: Outcome' }),
        'ki-target.date must be an ISO calendar date'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-no-day.md',
        item({ target: '\n  date: 2026-02-30\n  kind: due\n  what: Outcome' }),
        'ki-target.date must be an ISO calendar date'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-no-month.md',
        item({ target: '\n  date: 2026-13-01\n  kind: due\n  what: Outcome' }),
        'ki-target.date must be an ISO calendar date'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-kind.md',
        item({ target: '\n  date: 2026-12-28\n  kind: soon\n  what: Outcome' }),
        'ki-target.kind must be one of due, milestone'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-numeric-what.md',
        item({ target: '\n  date: 2026-12-28\n  kind: milestone\n  what: 5' }),
        'ki-target.what must describe the outcome on one line'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-blank-what.md',
        item({ target: '\n  date: 2026-12-28\n  kind: milestone\n  what: " "' }),
        'ki-target.what must describe the outcome on one line'
      ],
      [
        'KI-TOOL-KI-CLI-003-target-multiline-what.md',
        item({ target: '\n  date: 2026-12-28\n  kind: milestone\n  what: "one\\ntwo"' }),
        'ki-target.what must describe the outcome on one line'
      ],
      ['KI-TOOL-KI-CLI-003-list.md', item({ blocks: '[wrong]' }), 'ki-blocks must be an identifier array']
    ] as const
    for (const [index, [name, contents, message]] of cases.entries()) {
      const repository = `repo-${index}`
      await box.project.write(
        `${repository}/.ki.toml`,
        '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
      )
      await box.project.write(`${repository}/docs/roadmap/items/${name}`, contents)
      const result = await box.run(`ki repo --repo ${repository} roadmap list`)
      expect(result.exitCode, name).toBe(1)
      expect(result.output).toContain(message)
    }
  })

  test('accepts quoted scalar frontmatter values', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md',
      item({ id: "'KI-TOOL-KI-CLI-003'", title: '"Inspect governed work"', theme: "'cli'" })
    )

    const result = await box.run('ki repo --repo repo roadmap list')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work')
  })

  test('accepts a repository code beginning with a digit and a serial beyond three places', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'repo/docs/roadmap/items/5GE-P2-HK-0017-inspect.md',
      item({ id: '5GE-P2-HK-0017', theme: 'housekeeping' })
    )

    const result = await box.run('ki repo --repo repo roadmap list')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('5GE-P2-HK-0017 [draft] Inspect governed work')
  })

  test('accepts contract-owned optional frontmatter fields', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-inspect.md',
      item({
        area: 'CLI',
        waiting_on_trades: '[TRD-12345678]',
        intake_disposition: 'merged',
        intake_disposition_target: 'KI-TOOL-KI-CLI-002',
        transferred_from: 'example/source',
        housekeeping_template: 'HK-001',
        scheduled_for: '2026-08-09'
      })
    )

    const result = await box.run('ki repo --repo repo roadmap list')

    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work')
    expect(result.output).not.toContain('has unsupported or repeated field area')
    expect(result.output).not.toContain('has unsupported or repeated field transferred_from')
    expect(result.output).not.toContain('has unsupported or repeated field housekeeping_template')
    expect(result.output).not.toContain('has unsupported or repeated field scheduled_for')
  })

  test('projects qualified task links across local adapters and preserves their bytes on horizon moves', async () => {
    const box = await sandbox()
    await box.project.write(
      'project/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\nrepository = "https://github.com/example/project"\n'
    )
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    const linked = item({ task_links: taskLinks })
    const kbLinked = item({ id: 'KBS-001', task_links: taskLinks, ...knowledgeBaseMetadata })
    await box.project.write('project/docs/roadmap/items/KI-TOOL-KI-CLI-003-linked.md', linked)
    await box.project.write(
      'project/docs/roadmap/items/KI-TOOL-KI-CLI-004-unlinked.md',
      item({ id: 'KI-TOOL-KI-CLI-004' })
    )
    await box.project.write('knowledge/docs/roadmap/items/KBS-001-linked.md', kbLinked)

    const listed = await box.run('ki repo --repo project --repo knowledge roadmap list --format json')
    expect(listed.exitCode, listed.output).toBe(0)
    const report = JSON.parse(listed.output)
    expect(report.schema).toBe('ki/roadmap/v1')
    const linkedItems = report.items.filter((entry: { id: string }) => entry.id !== 'KI-TOOL-KI-CLI-004')
    expect(linkedItems).toHaveLength(2)
    for (const entry of linkedItems) {
      expect(entry.taskLinks).toEqual({
        paperclip: [
          {
            authority: 'http://127.0.0.1:3100',
            scope: '558dd49e-7615-409f-b7b2-7f19e22171d9',
            id: 'b76a4ec9-be48-4a3c-8568-7885b5e6789b',
            key: 'KIS-5',
            url: 'http://127.0.0.1:3100/KIS/issues/KIS-5',
            relation: 'implementation'
          },
          expect.objectContaining({
            id: '7afd7214-386e-455f-83bd-6ac4c9f1bf7f',
            key: 'KIS-5',
            relation: 'evaluation'
          })
        ],
        linear: [expect.objectContaining({ key: 'KIS-5', relation: 'related' })]
      })
    }
    expect(report.items.find((entry: { id: string }) => entry.id === 'KI-TOOL-KI-CLI-004')).not.toHaveProperty(
      'taskLinks'
    )
    expect(listed.output).not.toContain(box.project.path)

    const now = () => Date.parse('2026-09-02T00:00:00Z')
    expect((await box.run('ki repo --repo project roadmap promote KI-TOOL-KI-CLI-003', { now })).exitCode).toBe(0)
    expect((await box.run('ki repo --repo knowledge roadmap promote KBS-001', { now })).exitCode).toBe(0)
    expect(await box.project.read('project/docs/roadmap/items/KI-TOOL-KI-CLI-003-linked.md')).toBe(
      linked
        .replace('horizon: next', 'horizon: now')
        .replace('ki-updated-at: 2026-09-01T00:00:00Z', 'ki-updated-at: 2026-09-02T00:00:00Z')
    )
    expect(await box.project.read('knowledge/docs/roadmap/items/KBS-001-linked.md')).toBe(
      kbLinked
        .replace('horizon: next', 'horizon: now')
        .replace('ki-updated-at: 2026-09-01T00:00:00Z', 'ki-updated-at: 2026-09-02T00:00:00Z')
    )
  })

  test('lists compact task keys and expands nested task URLs in both roadmap views', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-linked.md', item({ task_links: taskLinks }))
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-unlinked.md',
      item({ id: 'KI-TOOL-KI-CLI-004' })
    )

    for (const view of ['', '--aggregate']) {
      const compact = await box.run(`ki repo --repo repo roadmap list ${view}`)
      expect(compact.exitCode).toBe(0)
      expect(compact.output).toContain('KI-TOOL-KI-CLI-003 [draft] Inspect governed work · PC:KIS-5 +2\n')
      expect(compact.output).toContain('KI-TOOL-KI-CLI-004 [draft] Inspect governed work\n')
      expect(compact.output.match(/Links: PC = Paperclip/g)).toHaveLength(1)
      expect(compact.output).not.toContain('http')
      expect(compact.output).not.toContain('\u001b')

      const expanded = await box.run(`ki repo --repo repo roadmap list ${view} --links all`)
      expect(expanded.exitCode).toBe(0)
      expect(expanded.output).toContain(
        '│     ├─ KI-TOOL-KI-CLI-003 [draft] Inspect governed work\n' +
          '│     │  ├─ Paperclip KIS-5 · implementation\n' +
          '│     │  │  ├─ http://127.0.0.1:3100/KIS/issues/KIS-5\n'
      )
      expect(expanded.output).toContain('authority: http://127.0.0.1:3100')
      expect(expanded.output).toContain('scope: 558dd49e-7615-409f-b7b2-7f19e22171d9')
      expect(expanded.output).toContain('id: b76a4ec9-be48-4a3c-8568-7885b5e6789b')
      expect(expanded.output).toContain('id: 7afd7214-386e-455f-83bd-6ac4c9f1bf7f')
      expect(expanded.output).toContain('Paperclip KIS-5 · evaluation\n')
      expect(expanded.output).toContain('http://127.0.0.1:3100/KIS/issues/KIS-6\n')
      expect(expanded.output).toContain(
        '│     │  ├─ Linear KIS-5 · related\n' + '│     │  │  ╰─ https://linear.app/example/issue/KIS-5\n'
      )
      expect(expanded.output).not.toContain(' · PC:')
      expect(expanded.output).not.toContain('Links:')
    }

    const ordinary = await box.run('ki repo --repo repo roadmap list --format json')
    const expanded = await box.run('ki repo --repo repo roadmap list --links all --format json')
    expect(expanded).toEqual(ordinary)
    const filtered = await box.run('ki repo --repo repo roadmap list --status ready')
    expect(filtered.output).not.toContain('Links:')
    const invalid = await box.run('ki repo --repo repo roadmap list --links unknown')
    expect(invalid.exitCode).toBe(2)
    expect(invalid.output).toContain('--links')
    const help = await box.run('ki repo roadmap list --help')
    expect(help.output).toContain('--links <compact|all>')
  })

  test('counts distinct qualified tickets while retaining every relation and provider in expanded links', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    const record = 'repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-linked.md'
    const repeated = taskLinks.replace('7afd7214-386e-455f-83bd-6ac4c9f1bf7f', 'b76a4ec9-be48-4a3c-8568-7885b5e6789b')
    await box.project.write(record, item({ task_links: repeated }))
    expect((await box.run('ki repo --repo repo roadmap list')).output).toContain(' · PC:KIS-5 +1\n')
    const expanded = await box.run('ki repo --repo repo roadmap list --links all')
    expect(expanded.output).toContain('Paperclip KIS-5 · implementation')
    expect(expanded.output).toContain('Paperclip KIS-5 · evaluation')
    expect(expanded.output).not.toContain('authority:')

    // Without an implementation relation the same stable ordering applies regardless of source order.
    const noImplementation = repeated.replace('relation: implementation', 'relation: review')
    await box.project.write(record, item({ task_links: noImplementation }))
    const fallback = await box.run('ki repo --repo repo roadmap list')
    expect(fallback.output).toContain(' · LN:KIS-5 +1\n')
    expect(fallback.output).toContain('Links: LN = Linear')
    const reordered = noImplementation
      .replace('relation: review', 'relation: evaluation')
      .replace(/relation: evaluation(?=\n {2}linear:)/, 'relation: review')
    await box.project.write(record, item({ task_links: reordered }))
    expect(await box.run('ki repo --repo repo roadmap list')).toEqual(fallback)

    const single = taskLinks.slice(0, taskLinks.indexOf('    - authority:', taskLinks.indexOf('    - authority:') + 1))
    await box.project.write(record, item({ task_links: single.replace('paperclip:', 'constructor:') }))
    const custom = await box.run('ki repo --repo repo roadmap list')
    expect(custom.output).toContain(' · constructor:KIS-5\n')
    expect(custom.output).not.toContain('Links:')
    expect(custom.output).not.toContain('+1')
    expect((await box.run('ki repo --repo repo roadmap list --links all')).output).toContain(
      'constructor KIS-5 · implementation\n│           ╰─ http://127.0.0.1:3100/KIS/issues/KIS-5\n'
    )
  })

  test('qualifies task keys from different instances or scopes only in expanded output', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    const first = taskLinks.slice(0, taskLinks.indexOf('    - authority:', taskLinks.indexOf('    - authority:') + 1))
    const reference = first.slice(first.indexOf('    - authority:'))
    const links =
      first +
      reference.replaceAll('3100', '3200') +
      reference.replace('558dd49e-7615-409f-b7b2-7f19e22171d9', 'another-company')
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-linked.md', item({ task_links: links }))
    expect((await box.run('ki repo --repo repo roadmap list')).output).toContain(' · PC:KIS-5 +2\n')
    const expanded = await box.run('ki repo --repo repo roadmap list --links all')
    expect(expanded.output).toContain('authority: http://127.0.0.1:3200')
    expect(expanded.output).toContain('scope: another-company')
    expect(expanded.output).toContain('http://127.0.0.1:3200/KIS/issues/KIS-5')
  })

  test('mutes compact task suffixes only on colour-capable terminals', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-linked.md', item({ task_links: taskLinks }))
    box.setEnv({ TERM: 'xterm', NO_COLOR: undefined })
    const terminal = await box.run('ki repo --repo repo roadmap list', { interactive: true })
    expect(terminal.output).toContain('Inspect governed work\u001b[2m · PC:KIS-5 +2\u001b[22m\n')
    box.setEnv({ NO_COLOR: '1' })
    expect((await box.run('ki repo --repo repo roadmap list', { interactive: true })).output).not.toContain('\u001b')
    box.setEnv({ NO_COLOR: '', TERM: 'dumb' })
    expect((await box.run('ki repo --repo repo roadmap list', { interactive: true })).output).not.toContain('\u001b')
  })

  test('accepts each task-link relation but rejects malformed or duplicated qualified references', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    const record = 'repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-linked.md'
    for (const relation of ['evaluation', 'implementation', 'review', 'integration', 'coordination', 'related']) {
      await box.project.write(
        record,
        item({ task_links: taskLinks.replace('relation: implementation', `relation: ${relation}`) })
      )
      const result = await box.run('ki repo --repo repo roadmap list')
      expect(result.exitCode, `${relation}: ${result.output}`).toBe(0)
    }

    const duplicate = taskLinks.replace(
      '  linear:',
      [
        '    - authority: http://127.0.0.1:3100',
        '      scope: 558dd49e-7615-409f-b7b2-7f19e22171d9',
        '      id: b76a4ec9-be48-4a3c-8568-7885b5e6789b',
        '      key: KIS-6',
        '      url: http://127.0.0.1:3100/KIS/issues/KIS-6',
        '      relation: implementation',
        '  linear:'
      ].join('\n')
    )
    await box.project.write(
      record,
      item({
        task_links: taskLinks.replace(
          'id: 7afd7214-386e-455f-83bd-6ac4c9f1bf7f',
          'id: b76a4ec9-be48-4a3c-8568-7885b5e6789b'
        )
      })
    )
    expect((await box.run('ki repo --repo repo roadmap list')).exitCode).toBe(0)
    await box.project.write(
      record,
      item({
        task_links: duplicate
          .replace('key: KIS-6', 'key: KIS-5')
          .replace(
            '  paperclip:\n    - authority: http://127.0.0.1:3100',
            '  paperclip:\n    - authority: http://127.0.0.1:3200'
          )
      })
    )
    expect((await box.run('ki repo --repo repo roadmap list')).exitCode).toBe(0)
    const cases: readonly [string, string, string][] = [
      ['scalar field', '[]', 'must be a nested provider map'],
      ['empty map', '\n  {}', 'non-empty provider map'],
      ['empty references', '\n  paperclip: []', 'non-empty reference arrays'],
      ['null reference', '\n  paperclip:\n    - null', 'references must be field maps'],
      ['scalar reference', '\n  paperclip:\n    - text', 'references must be field maps'],
      ['array reference', '\n  paperclip:\n    - []', 'references must be field maps'],
      ['uppercase provider', taskLinks.replace('  paperclip:', '  Paperclip:'), 'lower-case names'],
      ['missing field', taskLinks.replace('      scope: 558dd49e-7615-409f-b7b2-7f19e22171d9\n', ''), 'contain only'],
      [
        'empty field',
        taskLinks.replace('      id: b76a4ec9-be48-4a3c-8568-7885b5e6789b', "      id: ''"),
        'non-empty strings'
      ],
      [
        'unknown field',
        taskLinks.replace('      relation: implementation', '      relation: implementation\n      status: done'),
        'contain only'
      ],
      ['unknown relation', taskLinks.replace('relation: implementation', 'relation: active'), 'unsupported relation'],
      ['duplicate identity', duplicate, 'repeats a qualified task relation'],
      ['duplicate provider', `${taskLinks}\n  paperclip: []`, 'provider map of task references'],
      ['malformed YAML', '\n  paperclip: [', 'provider map of task references']
    ]
    for (const [name, value, message] of cases) {
      await box.project.write(record, item({ task_links: value }))
      const result = await box.run('ki repo --repo repo roadmap list')
      expect(result.exitCode, name).toBe(1)
      expect(result.output, name).toContain(message)
    }
  })

  test('prunes only completed items across selected repositories after every target is valid', async () => {
    const box = await sandbox()
    await box.project.write(
      'first/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('first/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md', item({ status: 'done' }))
    await box.project.write('first/docs/roadmap/items/KI-TOOL-KI-CLI-004-draft.md', item({ id: 'KI-TOOL-KI-CLI-004' }))
    await box.project.write(
      'second/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'second/docs/roadmap/items/KI-TOOL-KI-CLI-005-done.md',
      item({ id: 'KI-TOOL-KI-CLI-005', horizon: undefined, status: 'cancelled', resolution: 'obsolete' })
    )
    await box.project.write(
      'absent/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    const first = await realpath(`${box.project.path}/first`)
    const second = await realpath(`${box.project.path}/second`)
    const absent = await realpath(`${box.project.path}/absent`)

    const exact = await box.run('ki repo --repo first roadmap prune KI-TOOL-KI-CLI-003 --no-commit')
    const notDone = await box.run('ki repo --repo first roadmap prune KI-TOOL-KI-CLI-004')
    const missing = await box.run('ki repo --repo first roadmap prune KI-TOOL-KI-CLI-999')
    const multiple = await box.run([
      'ki',
      'repo',
      '--repo',
      first,
      '--repo',
      second,
      'roadmap',
      'prune',
      'KI-TOOL-KI-CLI-005'
    ])
    const pruned = await box.run([
      'ki',
      'repo',
      '--repo',
      first,
      '--repo',
      second,
      '--repo',
      absent,
      'roadmap',
      'prune',
      '--no-commit'
    ])
    const empty = await box.run('ki repo --repo first roadmap prune')
    const absentEmpty = await box.run(['ki', 'repo', '--repo', absent, 'roadmap', 'prune'])
    const absentExact = await box.run(['ki', 'repo', '--repo', absent, 'roadmap', 'prune', 'KI-TOOL-KI-CLI-003'])

    expect(exact).toEqual({
      exitCode: 0,
      output: `pruned ${first}: KI-TOOL-KI-CLI-003 [done] Inspect governed work\nki repo roadmap prune: removed 1 terminal work item(s) without committing\n`
    })
    expect(notDone).toEqual({
      exitCode: 2,
      output: 'ki: error: work item KI-TOOL-KI-CLI-004 must be done or cancelled before pruning\n'
    })
    expect(missing).toEqual({
      exitCode: 2,
      output: `ki: error: repository ${first} must contain exactly one work item KI-TOOL-KI-CLI-999\n`
    })
    expect(multiple).toEqual({
      exitCode: 2,
      output: 'ki: error: ki repo roadmap prune requires exactly one repository target\n'
    })
    expect(pruned).toEqual({
      exitCode: 0,
      output: `pruned ${second}: KI-TOOL-KI-CLI-005 [cancelled] Inspect governed work\nki repo roadmap prune: removed 1 terminal work item(s) without committing\n`
    })
    await expect(box.project.read('first/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md')).rejects.toThrow()
    await expect(box.project.read('second/docs/roadmap/items/KI-TOOL-KI-CLI-005-done.md')).rejects.toThrow()
    await expect(box.project.read('first/docs/roadmap/items/KI-TOOL-KI-CLI-004-draft.md')).resolves.toContain(
      'status: draft'
    )
    expect(empty).toEqual({ exitCode: 0, output: 'ki repo roadmap prune: no done or cancelled work items\n' })
    expect(absentEmpty).toEqual({ exitCode: 0, output: 'ki repo roadmap prune: no done or cancelled work items\n' })
    expect(absentExact).toEqual({
      exitCode: 2,
      output: `ki: error: repository ${absent} has no physical docs/roadmap/items directory\n`
    })

    await box.project.write(
      'invalid/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'invalid/docs/roadmap/items/KI-TOOL-KI-CLI-006-invalid.md',
      item({ id: 'KI-TOOL-KI-CLI-006', status: 'closed' })
    )
    await box.project.write(
      'first/docs/roadmap/items/KI-TOOL-KI-CLI-007-done.md',
      item({ id: 'KI-TOOL-KI-CLI-007', status: 'done' })
    )
    const invalid = await realpath(`${box.project.path}/invalid`)

    const rejected = await box.run(['ki', 'repo', '--repo', first, '--repo', invalid, 'roadmap', 'prune'])

    expect(rejected.exitCode).toBe(2)
    expect(rejected.output).toContain('has an invalid lifecycle status')
    await expect(box.project.read('first/docs/roadmap/items/KI-TOOL-KI-CLI-007-done.md')).resolves.toContain(
      'status: done'
    )
  })

  test('promotes and demotes one explicit item with directional horizon validation', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-next.md',
      `${item({ title: 'Priority item' })}\ncandidate: body content remains.\n`
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-future.md',
      item({ id: 'KI-TOOL-KI-CLI-004', title: 'Future item', horizon: 'future' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-005-now.md',
      item({ id: 'KI-TOOL-KI-CLI-005', horizon: 'now' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-006-triage.md',
      item({ id: 'KI-TOOL-KI-CLI-006', horizon: 'triage' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-007-ready.md',
      item({ id: 'KI-TOOL-KI-CLI-007', status: 'ready' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-008-done.md',
      item({ id: 'KI-TOOL-KI-CLI-008', horizon: undefined, status: 'done' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-009-waiting.md',
      item({ id: 'KI-TOOL-KI-CLI-009', horizon: 'waiting-for' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-010-intake.md',
      item({ id: 'KI-TOOL-KI-CLI-010', horizon: undefined, status: 'triage' })
    )
    await box.project.write(
      'other/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('other/docs/roadmap/items/KI-TOOL-KI-CLI-003-item.md', item())
    const root = await realpath(`${box.project.path}/repo`)
    const other = await realpath(`${box.project.path}/other`)

    const promote = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-003')
    const demoteDirect = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003 future')
    const promoteDirect = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-004 next')
    const promoted = await box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-future.md')
    const demoted = await box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-next.md')
    const unknown = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-003 unknown')
    const backwards = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-003 future')
    const same = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-004 next')
    const promoteLimit = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-005')
    const unheld = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003')
    const hold = await box.run([
      'ki',
      'repo',
      '--repo',
      'repo',
      'roadmap',
      'demote',
      'KI-TOOL-KI-CLI-003',
      '--reason',
      'pre-empted',
      '--condition',
      '  After the release  ',
      '--review',
      '2026-12-01'
    ])
    const held = await box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-next.md')
    const demoteLimit = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003')
    const leaveHold = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-003')
    const released = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-003 next')
    const releasedRecord = await box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-next.md')
    const holdOptionsElsewhere = await box.run(
      'ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003 soon --reason pre-empted --condition Later'
    )
    const reviewOnly = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003 hold --review 2026-12-01')
    const badReason = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003 hold --reason bogus')
    const noCondition = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003 hold --reason pre-empted')
    const badReview = await box.run(
      'ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003 hold --reason pre-empted --condition Later --review soon'
    )
    const readyToSoon = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-007')
    const done = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-008')
    const legacy = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-009')
    const intake = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-010')
    const triage = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-006')
    const missing = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-999')
    const multiple = await box.run([
      'ki',
      'repo',
      '--repo',
      root,
      '--repo',
      other,
      'roadmap',
      'promote',
      'KI-TOOL-KI-CLI-003'
    ])

    expect(promote).toEqual({ exitCode: 0, output: 'ki repo roadmap promote: KI-TOOL-KI-CLI-003 next -> now\n' })
    expect(demoteDirect).toEqual({ exitCode: 0, output: 'ki repo roadmap demote: KI-TOOL-KI-CLI-003 now -> future\n' })
    expect(promoteDirect).toEqual({
      exitCode: 0,
      output: 'ki repo roadmap promote: KI-TOOL-KI-CLI-004 future -> next\n'
    })
    expect(promoted).toContain('horizon: next')
    expect(promoted).not.toContain('candidate: true')
    expect(demoted).toContain('horizon: future')
    expect(demoted).not.toContain('candidate: true')
    expect(demoted).toContain('## Discussion\n\n### Test\n\nTest.\n')
    expect(demoted).toContain('candidate: body content remains.')
    expect(unknown.output).toContain('roadmap promote horizon must be one of')
    expect(backwards.output).toContain('roadmap promote must move KI-TOOL-KI-CLI-003 toward now')
    expect(same.output).toContain('roadmap demote must move KI-TOOL-KI-CLI-004 toward hold')
    expect(promoteLimit.output).toContain('work item KI-TOOL-KI-CLI-005 is already at the promote limit')
    expect(unheld.output).toContain('moving KI-TOOL-KI-CLI-003 to hold requires --reason and --condition')
    expect(hold).toEqual({ exitCode: 0, output: 'ki repo roadmap demote: KI-TOOL-KI-CLI-003 future -> hold\n' })
    expect(held).toContain(
      'ki-horizon: hold\nki-hold:\n  reason: pre-empted\n  condition: "After the release"\n  review: "2026-12-01"\n'
    )
    expect(demoteLimit.output).toContain('work item KI-TOOL-KI-CLI-003 is already at the demote limit')
    expect(leaveHold.output).toContain(
      'leaving hold re-decides the horizon: name the destination for KI-TOOL-KI-CLI-003'
    )
    expect(released).toEqual({ exitCode: 0, output: 'ki repo roadmap promote: KI-TOOL-KI-CLI-003 hold -> next\n' })
    expect(releasedRecord).toContain('horizon: next\n')
    expect(releasedRecord).not.toContain('hold:')
    expect(releasedRecord).not.toContain('After the release')
    expect(holdOptionsElsewhere.output).toContain('--reason, --condition and --review apply only to a move to hold')
    expect(reviewOnly.output).toContain('roadmap --reason must be one of waiting-for, pre-empted')
    expect(badReason.output).toContain("argument 'bogus' is invalid")
    expect(noCondition.output).toContain('roadmap --condition must name the release condition')
    expect(badReview.output).toContain('roadmap --review must be an ISO date (YYYY-MM-DD)')
    expect(readyToSoon.output).toContain('work item KI-TOOL-KI-CLI-007 at status ready cannot move to soon')
    expect(done.output).toContain('work item KI-TOOL-KI-CLI-008 is done and has no horizon')
    expect(legacy.output).toContain(
      'work item KI-TOOL-KI-CLI-009 is at the legacy waiting-for horizon; run ki repo roadmap migrate first'
    )
    expect(intake.output).toContain(
      'work item KI-TOOL-KI-CLI-010 at triage must be adopted through the planning workflow'
    )
    expect(triage.output).toContain(
      'work item KI-TOOL-KI-CLI-006 at triage must be adopted through the planning workflow'
    )
    expect(missing.output).toContain(`repository ${root} must contain exactly one work item KI-TOOL-KI-CLI-999`)
    expect(multiple.output).toContain('ki repo roadmap promote requires exactly one repository target')
  })

  test('requires timestamp pairs, advances horizon-move timestamps, and reports statistics', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-timestamped.md',
      item({ created_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-02T00:00:00Z' })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-missing.md',
      item({ id: 'KI-TOOL-KI-CLI-004', created_at: undefined, updated_at: undefined })
    )
    await box.project.write(
      'repo/docs/roadmap/items/KI-TOOL-KI-CLI-005-invalid.md',
      item({ id: 'KI-TOOL-KI-CLI-005', created_at: '2026-09-02T00:00:00Z', updated_at: undefined })
    )

    const list = await box.run('ki repo --repo repo roadmap list')
    await Promise.all([
      rm(`${box.project.path}/repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-missing.md`),
      rm(`${box.project.path}/repo/docs/roadmap/items/KI-TOOL-KI-CLI-005-invalid.md`)
    ])
    const promoted = await box.run('ki repo --repo repo roadmap promote KI-TOOL-KI-CLI-003', {
      now: () => Date.parse('2026-09-02T00:00:00Z')
    })
    const changed = await box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-timestamped.md')
    const stats = await box.run('ki repo --repo repo roadmap stats --stale-after 1s --format json', {
      now: () => Date.parse('2026-09-03T00:00:00Z')
    })
    const invalidDuration = await box.run('ki repo --repo repo roadmap stats --stale-after never')

    expect(list.exitCode).toBe(1)
    expect(list.output).toContain('must declare ki-created-at')
    expect(list.output).toContain('must declare ki-updated-at')
    expect(promoted).toEqual({ exitCode: 0, output: 'ki repo roadmap promote: KI-TOOL-KI-CLI-003 next -> now\n' })
    expect(changed).toContain('ki-updated-at: 2026-09-02T00:00:01Z')
    expect(stats.exitCode).toBe(0)
    expect(JSON.parse(stats.output)).toMatchObject({
      version: 1,
      generatedAt: '2026-09-03T00:00:00Z',
      staleAfterSeconds: 1,
      aggregate: {
        items: 1,
        stale: ['KI-TOOL-KI-CLI-003']
      },
      results: [
        {
          statistics: {
            items: 1,
            stale: ['KI-TOOL-KI-CLI-003']
          }
        }
      ]
    })
    expect(invalidDuration).toEqual({
      exitCode: 2,
      output: 'ki: error: stale-after must be a positive duration such as 7d\n'
    })
  })

  test('reports timestamp diagnostics and empty statistics without hiding selected repositories', async () => {
    const box = await sandbox()
    await box.project.write(
      'legacy/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'legacy/docs/roadmap/items/KI-TOOL-KI-CLI-003-item.md',
      item({ created_at: undefined, updated_at: undefined })
    )
    await box.project.write(
      'future/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'future/docs/roadmap/items/KI-TOOL-KI-CLI-004-item.md',
      item({
        id: 'KI-TOOL-KI-CLI-004',
        created_at: '2026-09-04T00:00:00Z',
        updated_at: '2026-09-04T00:00:00Z'
      })
    )
    await box.project.write(
      'invalid/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'invalid/docs/roadmap/items/KI-TOOL-KI-CLI-005-invalid.md',
      item({ id: 'KI-TOOL-KI-CLI-005', created_at: 'not-a-timestamp', updated_at: '2026-09-01T00:00:00Z' })
    )
    await box.project.write(
      'invalid/docs/roadmap/items/KI-TOOL-KI-CLI-006-reversed.md',
      item({ id: 'KI-TOOL-KI-CLI-006', created_at: '2026-09-02T00:00:00Z', updated_at: '2026-09-01T00:00:00Z' })
    )
    await box.project.write(
      'invalid/docs/roadmap/items/KI-TOOL-KI-CLI-009-calendar.md',
      item({ id: 'KI-TOOL-KI-CLI-009', created_at: '2026-02-31T00:00:00Z', updated_at: '2026-03-01T00:00:00Z' })
    )
    await box.project.write(
      'missing/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'paired/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'paired/docs/roadmap/items/KI-TOOL-KI-CLI-007-item.md',
      item({ id: 'KI-TOOL-KI-CLI-007', created_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z' })
    )
    await box.project.write(
      'paired/docs/roadmap/items/KI-TOOL-KI-CLI-008-item.md',
      item({ id: 'KI-TOOL-KI-CLI-008', created_at: '2026-09-01T00:57:58Z', updated_at: '2026-09-01T00:57:58Z' })
    )
    await box.project.write(
      'current/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write(
      'current/docs/roadmap/items/KI-TOOL-KI-CLI-010-item.md',
      item({ id: 'KI-TOOL-KI-CLI-010', created_at: '2026-09-03T00:00:00Z', updated_at: '2026-09-03T00:00:00Z' })
    )

    const listed = await box.run('ki repo --repo invalid roadmap list')
    const statistics = await box.run(
      'ki repo --repo legacy --repo future --repo invalid --repo missing roadmap stats',
      { now: () => Date.parse('2026-09-03T00:00:00Z') }
    )
    const paired = await box.run('ki repo --repo paired roadmap stats', {
      now: () => Date.parse('2026-09-03T00:00:00Z')
    })
    const stale = await box.run('ki repo --repo paired roadmap stats --stale-after 1d', {
      now: () => Date.parse('2026-09-03T00:00:00Z')
    })
    const fresh = await box.run('ki repo --repo paired roadmap stats --stale-after 7d', {
      now: () => Date.parse('2026-09-03T00:00:00Z')
    })
    const current = await box.run('ki repo --repo current roadmap stats', {
      now: () => Date.parse('2026-09-03T00:00:00Z')
    })
    const invalidFormat = await box.run('ki repo --repo legacy roadmap stats --format csv')

    expect(listed.exitCode).toBe(1)
    expect(listed.output).toContain('ki-created-at must be a canonical UTC timestamp')
    expect(listed.output).toContain('ki-created-at must not be later than ki-updated-at')
    expect(statistics.exitCode).toBe(1)
    expect(statistics.output).toContain('legacy: ITEMS=0 NOT_DONE=0')
    expect(statistics.output).toContain('age: MEDIAN=n/a MAX=n/a')
    expect(statistics.output).toContain('future timestamps: KI-TOOL-KI-CLI-004')
    expect(statistics.output).toContain('invalid: ITEMS=0 NOT_DONE=0')
    expect(statistics.output).toContain('missing: no roadmap')
    expect(statistics.output).toContain('aggregate: ITEMS=1 NOT_DONE=1')
    expect(paired.exitCode).toBe(0)
    expect(paired.output).toContain('age: MEDIAN=1d 23h 31m 1s MAX=2d')
    expect(paired.output).toContain('inactivity: MEDIAN=1d 23h 31m 1s MAX=2d')
    expect(stale.output).toContain('stale after 1d')
    expect(stale.output).toContain('stale (2): KI-TOOL-KI-CLI-007, KI-TOOL-KI-CLI-008')
    expect(fresh.output).toContain('stale after 7d')
    expect(fresh.output).toContain('stale (0): none')
    expect(current.output).toContain('age: MEDIAN=0s MAX=0s')
    expect(current.output).toContain('inactivity: MEDIAN=0s MAX=0s')
    expect(invalidFormat).toEqual({ exitCode: 2, output: 'ki: error: format must be text or json\n' })
  })

  test('rejects ambiguous roadmap identifiers before changing or pruning a work item', async () => {
    const box = await sandbox()
    await box.project.write(
      'repo/.ki.toml',
      '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'
    )
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-first.md', item())
    await box.project.write('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-second.md', item({ title: 'Duplicate item' }))

    const result = await box.run('ki repo --repo repo roadmap demote KI-TOOL-KI-CLI-003')
    const prune = await box.run('ki repo --repo repo roadmap prune KI-TOOL-KI-CLI-003')

    expect(result.exitCode).toBe(2)
    expect(result.output).toContain(
      'work item KI-TOOL-KI-CLI-003-first.md shares identifier KI-TOOL-KI-CLI-003 with KI-TOOL-KI-CLI-003-second.md'
    )
    expect(prune.output).toContain(
      'work item KI-TOOL-KI-CLI-003-first.md shares identifier KI-TOOL-KI-CLI-003 with KI-TOOL-KI-CLI-003-second.md'
    )
    await expect(box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-first.md')).resolves.toContain(
      'horizon: next'
    )
    await expect(box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-003-second.md')).resolves.toContain(
      'horizon: next'
    )
  })

  test('rejects the retired plan namespace', async () => {
    const box = await sandbox()

    expect((await box.run('ki repo plan list')).exitCode).toBe(2)
  })
})

describe('[ki repo roadmap prune] commits', () => {
  type Box = Awaited<ReturnType<typeof sandbox>>

  const declaration =
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-work]\nadapter = "roadmap"\n\n[skills.ki-work-roadmap]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-project"\n'

  // The sandbox HOME hides the developer's global Git configuration; identity and PATH come from here only.
  const gitEnvironment = (box: Box): NodeJS.ProcessEnv => ({
    ...box.env,
    PATH: process.env['PATH'],
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com'
  })

  const git = (box: Box, repository: string, ...arguments_: string[]): string =>
    execFileSync('git', ['-C', `${box.project.path}/${repository}`, ...arguments_], {
      env: gitEnvironment(box),
      encoding: 'utf8'
    })

  const committedRepository = async (
    box: Box,
    repository: string,
    records: Readonly<Record<string, string>>
  ): Promise<string> => {
    await box.project.write(`${repository}/.ki.toml`, declaration)
    await box.project.write(`${repository}/README.md`, 'Readme.\n')
    for (const [file, contents] of Object.entries(records))
      await box.project.write(`${repository}/docs/roadmap/items/${file}`, contents)
    git(box, repository, 'init', '--quiet', '--initial-branch=main')
    git(box, repository, 'add', '--all')
    git(box, repository, 'commit', '--quiet', '-m', 'chore: seed roadmap')
    return realpath(`${box.project.path}/${repository}`)
  }

  const hook = async (box: Box, repository: string, name: string, script: string): Promise<void> => {
    await box.project.write(`${repository}/.git/hooks/${name}`, `#!/bin/sh\n${script}\n`)
    await chmod(`${box.project.path}/${repository}/.git/hooks/${name}`, 0o755)
  }

  const run = (box: Box, command: string) => {
    box.setEnv(gitEnvironment(box))
    return box.run(command, { runner: 'default' })
  }

  test('commits exactly the pruned records with the standardised message and runs commit hooks', async () => {
    const box = await sandbox()
    const root = await committedRepository(box, 'repo', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' }),
      'KI-TOOL-KI-CLI-004-draft.md': item({ id: 'KI-TOOL-KI-CLI-004' }),
      'KI-TOOL-KI-CLI-005-done.md': item({ id: 'KI-TOOL-KI-CLI-005', status: 'done' })
    })
    await hook(box, 'repo', 'pre-commit', 'touch .git/pre-commit-ran')
    await hook(box, 'repo', 'commit-msg', 'cp "$1" .git/commit-msg-seen')
    await box.project.write('repo/README.md', 'Unrelated unstaged change.\n')
    await box.project.write('repo/notes.txt', 'Unrelated untracked file.\n')

    const result = await run(box, 'ki repo --repo repo roadmap prune')
    const head = git(box, 'repo', 'rev-parse', 'HEAD').trim()

    expect(result).toEqual({
      exitCode: 0,
      output: [
        `pruned ${root}: KI-TOOL-KI-CLI-003 [done] Inspect governed work`,
        `pruned ${root}: KI-TOOL-KI-CLI-005 [done] Inspect governed work`,
        `committed ${root}: ${head.slice(0, 12)} chore(roadmap): prune 2 done work records`,
        'ki repo roadmap prune: removed 2 terminal work item(s)',
        ''
      ].join('\n')
    })
    expect(git(box, 'repo', 'log', '-1', '--format=%B')).toBe(
      'chore(roadmap): prune 2 done work records\n\n- KI-TOOL-KI-CLI-003\n- KI-TOOL-KI-CLI-005\n\n'
    )
    expect(git(box, 'repo', 'show', '--name-status', '--format=', 'HEAD')).toBe(
      'D\tdocs/roadmap/items/KI-TOOL-KI-CLI-003-done.md\nD\tdocs/roadmap/items/KI-TOOL-KI-CLI-005-done.md\n'
    )
    expect(git(box, 'repo', 'status', '--porcelain')).toBe(' M README.md\n?? notes.txt\n')
    await expect(box.project.read('repo/.git/pre-commit-ran')).resolves.toBe('')
    await expect(box.project.read('repo/.git/commit-msg-seen')).resolves.toContain('prune 2 done work records')
    await expect(box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-draft.md')).resolves.toContain(
      'status: draft'
    )
  })

  test('prunes another record while a record carries a ki-target mapping, as the roadmap audit accepts', async () => {
    const box = await sandbox()
    const targeted = item({
      id: 'KI-TOOL-KI-CLI-004',
      target: '\n  date: 2026-12-28\n  kind: due\n  what: Guard check put to the owner'
    })
    const root = await committedRepository(box, 'repo', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' }),
      'KI-TOOL-KI-CLI-004-targeted.md': targeted
    })

    const result = await run(box, 'ki repo --repo repo roadmap prune KI-TOOL-KI-CLI-003')
    const head = git(box, 'repo', 'rev-parse', 'HEAD').trim()

    expect(result).toEqual({
      exitCode: 0,
      output: [
        `pruned ${root}: KI-TOOL-KI-CLI-003 [done] Inspect governed work`,
        `committed ${root}: ${head.slice(0, 12)} chore(roadmap): prune 1 done work record`,
        'ki repo roadmap prune: removed 1 terminal work item(s)',
        ''
      ].join('\n')
    })
    await expect(box.project.read('repo/docs/roadmap/items/KI-TOOL-KI-CLI-004-targeted.md')).resolves.toBe(targeted)
  })

  test('commits each selected repository separately and names one record in the singular', async () => {
    const box = await sandbox()
    const first = await committedRepository(box, 'first', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' })
    })
    const second = await committedRepository(box, 'second', {
      'KI-TOOL-KI-CLI-005-done.md': item({ id: 'KI-TOOL-KI-CLI-005', status: 'done' }),
      'KI-TOOL-KI-CLI-006-done.md': item({ id: 'KI-TOOL-KI-CLI-006', status: 'done' })
    })

    const result = await run(box, 'ki repo --repo first --repo second roadmap prune')

    expect(result.exitCode, result.output).toBe(0)
    expect(result.output).toContain(`committed ${first}: `)
    expect(result.output).toContain(`committed ${second}: `)
    expect(git(box, 'first', 'log', '-1', '--format=%B')).toBe(
      'chore(roadmap): prune 1 done work record\n\n- KI-TOOL-KI-CLI-003\n\n'
    )
    expect(git(box, 'second', 'log', '-1', '--format=%s')).toBe('chore(roadmap): prune 2 done work records\n')
    expect(git(box, 'first', 'status', '--porcelain')).toBe('')
    expect(git(box, 'second', 'status', '--porcelain')).toBe('')
  })

  test('refuses before deleting anything when a repository cannot take a clean prune commit', async () => {
    const box = await sandbox()
    await box.project.write('plain/.ki.toml', declaration)
    await box.project.write('plain/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md', item({ status: 'done' }))
    const plain = await realpath(`${box.project.path}/plain`)
    const clean = await committedRepository(box, 'clean', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' })
    })
    const staged = await committedRepository(box, 'staged', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' })
    })
    await box.project.write('staged/README.md', 'Unrelated staged change.\n')
    git(box, 'staged', 'add', 'README.md')
    const untracked = await committedRepository(box, 'untracked', {})
    await box.project.write('untracked/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md', item({ status: 'done' }))
    const modified = await committedRepository(box, 'modified', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'awaiting-review' })
    })
    await box.project.write('modified/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md', item({ status: 'done' }))

    const outside = await run(box, 'ki repo --repo plain roadmap prune')
    const withStaged = await run(box, 'ki repo --repo clean --repo staged roadmap prune')
    const withUntracked = await run(box, 'ki repo --repo untracked roadmap prune')
    const withModified = await run(box, 'ki repo --repo modified roadmap prune KI-TOOL-KI-CLI-003')

    expect(outside).toEqual({
      exitCode: 2,
      output: `ki: error: repository ${plain} is not a Git work tree; rerun with --no-commit to delete without committing\n`
    })
    expect(withStaged).toEqual({
      exitCode: 2,
      output: `ki: error: repository ${staged} has staged changes (README.md); commit or unstage them before pruning, or rerun with --no-commit to delete without committing\n`
    })
    expect(withUntracked).toEqual({
      exitCode: 2,
      output: `ki: error: work item KI-TOOL-KI-CLI-003 in ${untracked} is not committed; commit its terminal state before pruning, or rerun with --no-commit to delete without committing\n`
    })
    expect(withModified).toEqual({
      exitCode: 2,
      output: `ki: error: work item KI-TOOL-KI-CLI-003 in ${modified} has uncommitted changes; commit its terminal state before pruning, or rerun with --no-commit to delete without committing\n`
    })
    for (const repository of ['plain', 'clean', 'staged', 'untracked', 'modified'])
      await expect(box.project.read(`${repository}/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md`)).resolves.toContain(
        'status: done'
      )
    expect(git(box, 'clean', 'log', '--format=%s')).toBe('chore: seed roadmap\n')
    expect(git(box, 'staged', 'diff', '--cached', '--name-only')).toBe('README.md\n')
    expect(clean).toBeTruthy()

    const deleted = await run(box, 'ki repo --repo plain roadmap prune --no-commit')
    expect(deleted).toEqual({
      exitCode: 0,
      output: `pruned ${plain}: KI-TOOL-KI-CLI-003 [done] Inspect governed work\nki repo roadmap prune: removed 1 terminal work item(s) without committing\n`
    })
    const unstaged = await run(box, 'ki repo --repo clean roadmap prune --no-commit')
    expect(unstaged.exitCode, unstaged.output).toBe(0)
    expect(git(box, 'clean', 'status', '--porcelain')).toBe(' D docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md\n')
    expect(git(box, 'clean', 'log', '--format=%s')).toBe('chore: seed roadmap\n')
  })

  test.each([
    {
      failing: 'diff --cached',
      matches: (arguments_: readonly string[]) => arguments_[2] === 'diff' && arguments_[3] === '--cached',
      result: { exitCode: 128, output: 'fatal: bad index\n' },
      message: (root: string) => `git diff --cached failed in ${root}\nfatal: bad index`
    },
    {
      failing: 'ls-files',
      matches: (arguments_: readonly string[]) => arguments_[2] === 'ls-files',
      result: { exitCode: 128, output: '' },
      message: (root: string) => `git ls-files failed in ${root}`
    },
    {
      failing: 'diff --name-only',
      matches: (arguments_: readonly string[]) => arguments_[2] === 'diff' && arguments_[3] === '--name-only',
      result: { exitCode: 128, output: 'fatal: diff\n' },
      message: (root: string) => `git diff failed in ${root}\nfatal: diff`
    },
    {
      failing: 'rm',
      matches: (arguments_: readonly string[]) => arguments_[2] === 'rm',
      result: { exitCode: 128, output: 'fatal: rm\n' },
      message: (root: string) => `git rm failed in ${root}\nfatal: rm`
    },
    {
      failing: 'commit and its restore',
      matches: (arguments_: readonly string[]) => arguments_[2] === 'commit' || arguments_[2] === 'checkout',
      result: { exitCode: 1, output: '' },
      message: (root: string) =>
        `git commit failed in ${root}; the record deletions remain staged; restore them with git checkout HEAD -- 'docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md'`
    },
    {
      failing: 'rev-parse HEAD',
      matches: (arguments_: readonly string[]) => arguments_[2] === 'rev-parse' && arguments_[3] === 'HEAD',
      result: { exitCode: 128, output: 'fatal: head\n' },
      message: (root: string) => `git rev-parse HEAD failed in ${root}\nfatal: head`
    }
  ])('reports a failing git $failing without claiming success', async ({ matches, result, message }) => {
    const box = await sandbox()
    const root = await committedRepository(box, 'repo', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' })
    })
    box.setEnv(gitEnvironment(box))
    box.setRunner(async (command, arguments_, environment, limits) =>
      matches(arguments_) ? result : runCommand(command, arguments_, environment, limits)
    )

    await expect(box.run('ki repo --repo repo roadmap prune')).resolves.toEqual({
      exitCode: 1,
      output: `ki: error: ${message(root)}\n`
    })
  })

  test('restores the records and names earlier commits when the runner throws during a commit', async () => {
    const box = await sandbox()
    const first = await committedRepository(box, 'first', { 'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' }) })
    const second = await committedRepository(box, 'second', {
      'KI-TOOL-KI-CLI-005-done.md': item({ id: 'KI-TOOL-KI-CLI-005', status: 'done' })
    })
    box.setEnv(gitEnvironment(box))
    box.setRunner(async (command, arguments_, environment, limits) => {
      if (arguments_[1] === second && arguments_[2] === 'commit') throw new Error('spawn failed')
      return runCommand(command, arguments_, environment, limits)
    })

    const result = await box.run('ki repo --repo first --repo second roadmap prune')
    const firstHead = git(box, 'first', 'rev-parse', 'HEAD').trim()

    expect(result).toEqual({
      exitCode: 1,
      output: `ki: error: spawn failed\nalready committed: ${first} at ${firstHead}\n`
    })
    expect(git(box, 'first', 'log', '-1', '--format=%s')).toBe('chore(roadmap): prune 1 done work record\n')
    expect(git(box, 'second', 'status', '--porcelain')).toBe('')
    box.setRunner(async (command, arguments_, environment, limits) => {
      if (arguments_[2] === 'commit') throw new Error('spawn failed')
      return runCommand(command, arguments_, environment, limits)
    })
    await expect(box.run('ki repo --repo second roadmap prune')).rejects.toThrow('spawn failed')
    expect(git(box, 'second', 'status', '--porcelain')).toBe('')
  })

  test('refuses a change staged by an earlier repository hook and reports a commit a hook widened', async () => {
    const box = await sandbox()
    const first = await committedRepository(box, 'first', { 'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' }) })
    const second = await committedRepository(box, 'second', {
      'KI-TOOL-KI-CLI-005-done.md': item({ id: 'KI-TOOL-KI-CLI-005', status: 'done' })
    })
    await hook(
      box,
      'first',
      'pre-commit',
      `echo late > ${box.project.path}/second/README.md\ngit -C ${box.project.path}/second add README.md`
    )

    const late = await run(box, 'ki repo --repo first --repo second roadmap prune')
    const firstHead = git(box, 'first', 'rev-parse', 'HEAD').trim()

    expect(late).toEqual({
      exitCode: 2,
      output: `ki: error: repository ${second} has staged changes (README.md); commit or unstage them before pruning, or rerun with --no-commit to delete without committing\nalready committed: ${first} at ${firstHead}\n`
    })
    await expect(box.project.read('second/docs/roadmap/items/KI-TOOL-KI-CLI-005-done.md')).resolves.toContain(
      'status: done'
    )

    git(box, 'second', 'reset', '--quiet', '--hard')
    await hook(box, 'second', 'pre-commit', 'echo widened > sibling.txt\ngit add sibling.txt')
    const widened = await run(box, 'ki repo --repo second roadmap prune')
    const secondHead = git(box, 'second', 'rev-parse', 'HEAD').trim()

    expect(widened).toEqual({
      exitCode: 1,
      output: `ki: error: prune commit ${secondHead} in ${second} also contains sibling.txt, which a commit hook staged; inspect it with git show ${secondHead.slice(0, 12)} and amend or revert it\n`
    })
    expect(git(box, 'second', 'show', '--name-status', '--format=', 'HEAD')).toBe(
      'D\tdocs/roadmap/items/KI-TOOL-KI-CLI-005-done.md\nA\tsibling.txt\n'
    )
  })

  test('commits Knowledge Base records with spaced names and a repository nested in a larger work tree', async () => {
    const box = await sandbox()
    await box.project.write('knowledge/.ki.toml', knowledgeBaseConfiguration())
    await box.project.write(
      'knowledge/docs/roadmap/items/KBS-002-done record.md',
      item({ id: 'KBS-002', title: 'Done item', status: 'done' })
    )
    git(box, 'knowledge', 'init', '--quiet', '--initial-branch=main')
    git(box, 'knowledge', 'add', '--all')
    git(box, 'knowledge', 'commit', '--quiet', '-m', 'chore: seed roadmap')
    await box.project.write('mono/README.md', 'Monorepo.\n')
    await box.project.write('mono/tools/inner/.ki.toml', declaration)
    await box.project.write('mono/tools/inner/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md', item({ status: 'done' }))
    git(box, 'mono', 'init', '--quiet', '--initial-branch=main')
    git(box, 'mono', 'add', '--all')
    git(box, 'mono', 'commit', '--quiet', '-m', 'chore: seed roadmap')

    const kb = await run(box, 'ki repo --repo knowledge roadmap prune')
    const nested = await run(box, 'ki repo --repo mono/tools/inner roadmap prune')

    expect(kb.exitCode, kb.output).toBe(0)
    expect(nested.exitCode, nested.output).toBe(0)
    expect(git(box, 'knowledge', 'show', '--name-status', '--format=%B', 'HEAD')).toBe(
      'chore(roadmap): prune 1 done work record\n\n- KBS-002\n\n\nD\tdocs/roadmap/items/KBS-002-done record.md\n'
    )
    expect(git(box, 'mono', 'show', '--name-status', '--format=', 'HEAD')).toBe(
      'D\ttools/inner/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md\n'
    )
    expect(git(box, 'mono', 'status', '--porcelain')).toBe('')
  })

  test('previews a prune and its commit with --dry-run without changing either repository', async () => {
    const box = await sandbox()
    const root = await committedRepository(box, 'repo', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' }),
      'KI-TOOL-KI-CLI-005-done.md': item({ id: 'KI-TOOL-KI-CLI-005', status: 'done' })
    })
    await box.project.write('plain/.ki.toml', declaration)
    await box.project.write('plain/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md', item({ status: 'done' }))
    const plain = await realpath(`${box.project.path}/plain`)

    const preview = await run(box, 'ki repo --repo repo roadmap prune --dry-run')
    const outside = await run(box, 'ki repo --repo plain roadmap prune --dry-run')
    const uncommitted = await run(box, 'ki repo --repo plain roadmap prune --dry-run --no-commit')

    expect(preview).toEqual({
      exitCode: 0,
      output: [
        `would prune ${root}: KI-TOOL-KI-CLI-003 [done] Inspect governed work`,
        `would prune ${root}: KI-TOOL-KI-CLI-005 [done] Inspect governed work`,
        `would commit ${root}: chore(roadmap): prune 2 done work records`,
        'ki repo roadmap prune: would remove 2 terminal work item(s)',
        ''
      ].join('\n')
    })
    expect(outside).toEqual({
      exitCode: 2,
      output: `ki: error: repository ${plain} is not a Git work tree; rerun with --no-commit to delete without committing\n`
    })
    expect(uncommitted).toEqual({
      exitCode: 0,
      output: `would prune ${plain}: KI-TOOL-KI-CLI-003 [done] Inspect governed work\nki repo roadmap prune: would remove 1 terminal work item(s) without committing\n`
    })
    expect(git(box, 'repo', 'log', '--format=%s')).toBe('chore: seed roadmap\n')
    expect(git(box, 'repo', 'status', '--porcelain')).toBe('')
    await expect(box.project.read('plain/docs/roadmap/items/KI-TOOL-KI-CLI-003-done.md')).resolves.toContain(
      'status: done'
    )
  })

  test('prunes under --standing only records terminal for 7 days whose commits have landed upstream', async () => {
    const box = await sandbox()
    const day = 86_400_000
    const id = (number: string) => `KI-TOOL-KI-CLI-${number}`
    const record = (number: string, status: string, title = 'Inspect governed work') =>
      item({
        id: id(number),
        status,
        title,
        ...(status === 'cancelled' ? { horizon: undefined, resolution: 'obsolete' } : {})
      })
    const write = async (repository: string, records: Readonly<Record<string, string>>) => {
      for (const [number, contents] of Object.entries(records))
        await box.project.write(`${repository}/docs/roadmap/items/${id(number)}-record.md`, contents)
    }
    const commitAt = (repository: string, days: number, message: string): string => {
      const date = `@${Math.floor((Date.now() - days * day) / 1000)} +0000`
      git(box, repository, 'add', '--all')
      execFileSync('git', ['-C', `${box.project.path}/${repository}`, 'commit', '--quiet', '-m', message], {
        env: { ...gitEnvironment(box), GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
        encoding: 'utf8'
      })
      return git(box, repository, 'rev-parse', 'HEAD').trim()
    }
    const seeded = async (repository: string, records: Readonly<Record<string, string>>): Promise<string> => {
      await box.project.write(`${repository}/.ki.toml`, declaration)
      await write(repository, records)
      git(box, repository, 'init', '--quiet', '--initial-branch=main')
      commitAt(repository, 10, 'chore: seed roadmap')
      return realpath(`${box.project.path}/${repository}`)
    }

    // repo tracks origin/HEAD; each record shows one reason the standing prune may or may not apply.
    const root = await seeded('repo', {
      '010': record('010', 'done'),
      '011': record('011', 'done'),
      '012': record('012', 'draft'),
      '013': record('013', 'draft'),
      '014': record('014', 'done'),
      '015': record('015', 'draft'),
      '016': record('016', 'draft')
    })
    await write('repo', { '011': record('011', 'done', 'Renamed after closing'), '012': record('012', 'done') })
    commitAt('repo', 3, 'chore: close 012')
    git(box, 'repo', 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    git(box, 'repo', 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
    await write('repo', { '013': record('013', 'done') })
    const unlanded = commitAt('repo', 1, 'chore: close 013')
    await write('repo', {
      '014': `${record('014', 'done')}\nDelivered in ${unlanded}; deadbeef00 is not a commit here.\n`,
      '015': record('015', 'done')
    })
    // master-repo knows only origin/master, loose has no upstream, and quiet has no terminal record.
    const master = await seeded('master-repo', { '020': record('020', 'cancelled') })
    git(box, 'master-repo', 'update-ref', 'refs/remotes/origin/master', 'HEAD')
    const loose = await seeded('loose', { '030': record('030', 'done') })
    await seeded('quiet', { '040': record('040', 'draft') })
    const selection = 'ki repo --repo repo --repo master-repo --repo loose --repo quiet roadmap prune --standing'

    const notDue = [
      `not due ${root}: ${id('012')} [done] Inspect governed work (terminal for 3 of 7 days)`,
      `not due ${root}: ${id('013')} [done] Inspect governed work (not landed on origin/main: ${unlanded.slice(0, 12)})`,
      `not due ${root}: ${id('014')} [done] Inspect governed work (not landed on origin/main: ${unlanded.slice(0, 12)})`,
      `not due ${root}: ${id('015')} [done] Inspect governed work (its terminal state is not committed)`,
      `not due ${loose}: ${id('030')} [done] Inspect governed work (no upstream default branch is known)`
    ]
    const preview = await run(box, `${selection} --dry-run`)
    expect(preview).toEqual({
      exitCode: 0,
      output: [
        ...notDue,
        `would prune ${root}: ${id('010')} [done] Inspect governed work`,
        `would prune ${root}: ${id('011')} [done] Renamed after closing`,
        `would prune ${master}: ${id('020')} [cancelled] Inspect governed work`,
        `would commit ${root}: chore(roadmap): prune 2 done work records`,
        `would commit ${master}: chore(roadmap): prune 1 done work record`,
        'ki repo roadmap prune: would remove 3 terminal work item(s)',
        ''
      ].join('\n')
    })

    const pruned = await run(box, selection)
    expect(pruned.exitCode, pruned.output).toBe(0)
    expect(pruned.output).toContain(notDue.join('\n'))
    expect(git(box, 'repo', 'show', '--name-status', '--format=', 'HEAD')).toBe(
      `D\tdocs/roadmap/items/${id('010')}-record.md\nD\tdocs/roadmap/items/${id('011')}-record.md\n`
    )
    expect(git(box, 'master-repo', 'log', '-1', '--format=%s')).toBe('chore(roadmap): prune 1 done work record\n')
    expect(git(box, 'repo', 'status', '--porcelain')).toBe(
      ` M docs/roadmap/items/${id('014')}-record.md\n M docs/roadmap/items/${id('015')}-record.md\n`
    )

    expect(await run(box, 'ki repo --repo loose roadmap prune --standing')).toEqual({
      exitCode: 0,
      output: `${notDue[4]}\nki repo roadmap prune: no records due under the standing prune\n`
    })
    const refused = await run(box, `ki repo --repo repo roadmap prune --standing ${id('012')}`)
    expect(refused.exitCode).toBe(2)
    expect(refused.output).toContain('roadmap prune --standing selects records itself; omit the identifier')
  })

  test('names no earlier commit when only a repository without done records preceded the rejected prune', async () => {
    const box = await sandbox()
    await committedRepository(box, 'open', { 'KI-TOOL-KI-CLI-004-draft.md': item({ id: 'KI-TOOL-KI-CLI-004' }) })
    const rejecting = await committedRepository(box, 'rejecting', {
      'KI-TOOL-KI-CLI-005-done.md': item({ id: 'KI-TOOL-KI-CLI-005', status: 'done' })
    })
    await hook(box, 'rejecting', 'pre-commit', 'exit 1')

    await expect(run(box, 'ki repo --repo open --repo rejecting roadmap prune')).resolves.toEqual({
      exitCode: 1,
      output: `ki: error: git commit failed in ${rejecting}; restored 1 work item record(s); nothing was pruned\n`
    })
    expect(git(box, 'open', 'log', '--format=%s')).toBe('chore: seed roadmap\n')
  })

  test('restores the records when a commit hook rejects the prune', async () => {
    const box = await sandbox()
    const first = await committedRepository(box, 'first', {
      'KI-TOOL-KI-CLI-003-done.md': item({ status: 'done' })
    })
    const second = await committedRepository(box, 'second', {
      'KI-TOOL-KI-CLI-005-done.md': item({ id: 'KI-TOOL-KI-CLI-005', status: 'done' })
    })
    await hook(box, 'second', 'pre-commit', 'echo "hook refused" >&2\nexit 1')

    const result = await run(box, 'ki repo --repo first --repo second roadmap prune')
    const firstHead = git(box, 'first', 'rev-parse', 'HEAD').trim()

    expect(result).toEqual({
      exitCode: 1,
      output: `ki: error: git commit failed in ${second}; restored 1 work item record(s); nothing was pruned\nhook refused\nalready committed: ${first} at ${firstHead}\n`
    })
    expect(git(box, 'first', 'log', '-1', '--format=%s')).toBe('chore(roadmap): prune 1 done work record\n')
    expect(git(box, 'second', 'log', '--format=%s')).toBe('chore: seed roadmap\n')
    expect(git(box, 'second', 'status', '--porcelain')).toBe('')
    await expect(box.project.read('second/docs/roadmap/items/KI-TOOL-KI-CLI-005-done.md')).resolves.toContain(
      'status: done'
    )
  })
})
