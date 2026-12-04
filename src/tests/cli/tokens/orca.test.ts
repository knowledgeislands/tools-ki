import { describe, expect, test } from 'vitest'
import { sandbox } from '../_cli_helper.ts'
import { answer, botProject, END, type Entry, mail, parsed, prompt, tokens, writeLog } from './_logs.ts'

// The Orca adapter (TOKENS-012) through `ki tokens collect`: each marker the baseline scripts recognise opens a wake of
// its kind, Orca's folders name the agent, and a merged wake takes the first kind it holds.

const text = (value: string) => ({ type: 'text', text: value })

/** One wake per agent: its prompts, then one answer, so each agent's wakes show the kind its prompts gave. */
const OPENINGS: readonly (readonly [string, readonly Entry[], string])[] = [
  ['task-tag', [prompt('2026-12-01T10:00:00Z', '<task-notification>run done</task-notification>')], 'notification'],
  [
    'task-origin',
    [prompt('2026-12-01T10:00:00Z', 'anything', { origin: { kind: 'task-notification' } })],
    'notification'
  ],
  ['mail-header', [prompt('2026-12-01T10:00:00Z', mail('gilder', 'status', 'body'))], 'mail'],
  ['items-header', [prompt('2026-12-01T10:00:00Z', mail('ORCA:ITEMS', 'items', 'body'))], 'automation'],
  ['peer', [prompt('2026-12-01T10:00:00Z', 'a message', { origin: { kind: 'peer', from: 'loreward' } })], 'mail'],
  [
    'peer-items',
    [prompt('2026-12-01T10:00:00Z', 'a message', { origin: { kind: 'peer', from: 'ORCA:ITEMS' } })],
    'automation'
  ],
  ['session', [prompt('2026-12-01T10:00:00Z', 'Another Claude session sent you this')], 'mail'],
  ['orca', [prompt('2026-12-01T10:00:00Z', '[Orca] scheduled wake')], 'automation'],
  ['soul', [prompt('2026-12-01T10:00:00Z', '[Your SOUL]')], 'automation'],
  ['memory', [prompt('2026-12-01T10:00:00Z', '[Your MEMORY]')], 'automation'],
  ['reminder', [prompt('2026-12-01T10:00:00Z', '<system-reminder>a reminder')], 'automation'],
  ['image-tag', [prompt('2026-12-01T10:00:00Z', '[Image: screenshot]')], 'automation'],
  ['image', [prompt('2026-12-01T10:00:00Z', [{ type: 'image' }, text('what is this')])], 'automation'],
  ['hook', [prompt('2026-12-01T10:00:00Z', 'Stop hook feedback: fix it')], 'other_hook'],
  ['title', [prompt('2026-12-01T10:00:00Z', 'Name this chat')], 'other_title'],
  ['blank-first', [prompt('2026-12-01T10:00:00Z', [text(''), text('  '), text('Hello')])], 'owner'],
  ['blank', [prompt('2026-12-01T10:00:00Z', [text('  ')])], 'owner'],
  ['meta', [prompt('2026-12-01T10:00:00Z', 'Caveat: local command', { isMeta: true })], 'other'],
  // Prompts with no answer between them make one wake, of the first kind §4.4's order gives, an injection as automation.
  [
    'merged-mail',
    [prompt('2026-12-01T10:00:00Z', '[Orca] wake'), prompt('2026-12-01T10:00:01Z', mail('gilder', 'status', 'b'))],
    'mail'
  ],
  [
    'merged-injection',
    [prompt('2026-12-01T10:00:00Z', 'Stop hook feedback: x'), prompt('2026-12-01T10:00:01Z', '[Orca] wake')],
    'automation'
  ],
  [
    'merged-owner',
    [prompt('2026-12-01T10:00:00Z', 'x', { isMeta: true }), prompt('2026-12-01T10:00:01Z', 'Please look')],
    'owner'
  ],
  [
    'merged-title',
    [prompt('2026-12-01T10:00:00Z', 'Name this chat'), prompt('2026-12-01T10:00:01Z', 'y', { isMeta: true })],
    'other_title'
  ]
]

describe('ki tokens collect with the Orca adapter', () => {
  test('opens a wake of the kind each Orca marker gives, and merges unanswered prompts into one', async () => {
    const box = await sandbox()
    for (const [slug, prompts] of OPENINGS)
      await writeLog(box, `.claude/projects/${botProject(slug)}/${slug}.jsonl`, [
        ...prompts,
        answer(`${slug}-1`, '2026-12-01T10:00:05Z', [1, 0, 0, 0], { text: 'done' })
      ])
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    for (const [slug, , kind] of OPENINGS) expect([slug, Object.keys(data.bots[slug].wakes)]).toEqual([slug, [kind]])
  })

  test("starts no wake at a compaction's injected prompt", async () => {
    const box = await sandbox()
    await writeLog(box, `.claude/projects/${botProject('ferris')}/compacted.jsonl`, [
      prompt('2026-12-01T10:00:00Z', 'Please look'),
      answer('c1', '2026-12-01T10:00:05Z', [1, 0, 0, 0], { text: 'looking' }),
      prompt('2026-12-01T10:30:00Z', [text('<system-reminder>\n<tools-used>after compaction'), text('more')]),
      answer('c2', '2026-12-01T10:30:05Z', [1, 0, 0, 0], { text: 'done' })
    ])
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    expect(data.bots.ferris.wakes).toEqual({
      owner: { n: 1, w: 2, tok: { i: 2, cc: 0, cr: 0, o: 0, calls: 2 }, noreply: 0, noreply_w: 0 }
    })
  })

  test("names an agent from its Orca bot home, and Orca's other folders by their class", async () => {
    const box = await sandbox()
    const projects = [
      botProject('ferris'),
      '-Users-someone--orca-workspaces-tools-ki-wt',
      '-Users-someone-kis-ki-tools-ki',
      '-Users-someone-kis',
      '-Users-someone-elsewhere'
    ]
    for (const [index, project] of projects.entries())
      await writeLog(box, `.claude/projects/${project}/p${index}.jsonl`, [
        prompt('2026-12-01T10:00:00Z', 'go'),
        answer(`p${index}`, '2026-12-01T10:00:05Z', [1, 0, 0, 0], { text: 'NO_REPLY' })
      ])
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    expect(Object.keys(data.bots)).toEqual(['ferris', 'other:kis-project-chats', 'other:misc', 'other:orca-workspaces'])
    expect(data.bots['other:kis-project-chats'].wakes.owner.n).toBe(2)
    expect(data.bots.ferris.wakes.owner).toMatchObject({ n: 1, noreply: 1 })
  })

  test('recognises the host from Orca workspaces alone', async () => {
    const box = await sandbox()
    await writeLog(box, '.claude/projects/-Users-someone--orca-workspaces-x/w.jsonl', [
      prompt('2026-12-01T10:00:00Z', 'go'),
      answer('w1', '2026-12-01T10:00:05Z', [1, 0, 0, 0], { text: 'done' })
    ])
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    expect(data.bots['other:orca-workspaces'].wakes).toMatchObject({ owner: { n: 1 } })
  })
})
