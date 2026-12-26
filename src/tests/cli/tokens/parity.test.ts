// Baseline parity (TOKENS-013): `ki tokens collect` and the baseline's `collect.py`, run over the same synthetic logs,
// agree on every figure both produce. `baseline/collect.py` is a byte-exact copy of the Cairn store's
// `analysis/token-economics/20261202-baseline/collect.py` at store commit 0129824ca; the digest below catches an edit.
// Where the command follows the snapshot standard over the script, the comparison maps the script's fields to the
// standard's: `machines`, `top_sessions` and `codex.<machine>`, with the machine on each agent and session.

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'
import {
  answer,
  botProject,
  compaction,
  END,
  type Entry,
  HAIKU,
  mail,
  parsed,
  prompt,
  tokenCount,
  tokens,
  toolResult,
  turnContext,
  writeLog
} from './_logs.ts'

const execute = promisify(execFile)
const BASELINE = new URL('baseline/collect.py', import.meta.url).pathname
const BASELINE_SHA256 = '821dbb8e68c0c33d4e5c20e12c2f0aedd57e43a2fc8094731c857a4f6a226e92'

const at = (day: number, time: string): string => `2026-12-0${day}T${time}Z`

/** Writes the logs in order, each a minute older than the next, so both collectors read them in the same order. */
const writeAll = async (box: Sandbox, logs: readonly (readonly [string, readonly (Entry | string)[]])[]) => {
  for (const [index, [path, entries]] of logs.entries())
    await writeLog(box, path, entries, new Date(Date.parse('2026-12-04T07:00:00Z') + index * 60_000).toISOString())
}

const ferris = botProject('ferris')
const kitteth = botProject('kitteth')

/** A week touching every rule both collectors share: each marker, merged and resumed wakes, duplicates and edges. */
const estate = (box: Sandbox) =>
  writeAll(box, [
    [
      `.claude/projects/${ferris}/f1000000-0000-4000-8000-000000000001.jsonl`,
      [
        // Calls before any prompt, as in a resumed session, form one `other` wake.
        answer('r1', at(1, '09:00:00'), [5, 100, 400, 7], { text: 'resumed' }),
        answer('r2', at(1, '09:00:05'), [3, 50, 600, 9], { text: 'still' }),
        prompt(at(1, '09:10:00'), '<task-notification>done</task-notification>'),
        answer('n1', at(1, '09:10:05'), [4, 0, 900, 11], { text: 'noted' }),
        prompt(at(1, '09:20:00'), 'Another Claude session sent a message', {
          origin: { kind: 'peer', from: 'loreward' }
        }),
        // A second prompt before any answer joins the same wake, which takes mail over the injection.
        prompt(at(1, '09:20:01'), '[Orca] wake'),
        answer('q1', at(1, '09:20:05'), [6, 300, 300, 1], { text: 'NO_REPLY' }),
        answer('q1', at(1, '09:20:06'), [6, 300, 300, 2]),
        prompt(at(1, '09:30:00'), mail('ORCA:ITEMS', 'items', 'new items')),
        answer('zero', at(1, '09:30:02'), [0, 0, 0, 0], { text: 'x' }),
        answer('a1', at(1, '09:30:05'), [0, 0, 0, 13], { text: 'items read' }),
        prompt(at(1, '09:31:00'), '<system-reminder>\n<tools-used>compacted</tools-used>'),
        answer('a2', at(1, '09:31:05'), [2, 10, 1000, 3], { text: 'go on' }),
        prompt(at(1, '09:40:00'), 'Stop hook feedback: run the gate'),
        answer('h1', at(1, '09:40:05'), [1, 20, 1100, 4], { text: 'gated' }),
        prompt(at(1, '09:50:00'), 'Name this chat in five words'),
        answer('t1', at(1, '09:50:05'), [30, 0, 0, 6], { model: HAIKU, text: 'A title' }),
        prompt(at(1, '10:00:00'), 'Caveat: local command', { isMeta: true }),
        answer('m1', at(1, '10:00:05'), [1, 0, 1200, 2], { text: 'ok' }),
        prompt(at(1, '10:10:00'), [
          { type: 'image', source: 'x' },
          { type: 'text', text: 'look' }
        ]),
        answer('i1', at(1, '10:10:05'), [9, 900, 100, 5], { text: 'seen' }),
        prompt(at(1, '10:20:00'), [{ type: 'text' }]),
        {
          type: 'assistant',
          timestamp: at(1, '10:20:05'),
          uuid: 'no-id',
          message: { usage: { input_tokens: 3, output_tokens: 1 }, content: [{ type: 'text' }] }
        },
        prompt(at(2, '08:00:00'), mail('gilder', 'question', 'a question')),
        answer('d2', at(2, '08:00:05'), [2, 2000, 3000, 30], { text: 'answered' }),
        toolResult(at(2, '08:00:06'), 'tool output'),
        answer('dup', at(2, '08:00:07'), [1, 1, 1, 1], { text: 'NO_REPLY' }),
        prompt(at(2, '08:10:00'), '   '),
        compaction(at(1, '10:30:00')),
        compaction(at(2, '08:05:00')),
        'not json'
      ]
    ],
    [
      `.claude/projects/${ferris}/f1000000-0000-4000-8000-000000000001/subagents/agent-a.jsonl`,
      [
        prompt(at(1, '09:10:01'), 'brief'),
        answer('s1', at(1, '09:10:02'), [500, 0, 0, 40], { model: HAIKU, text: 'result' }),
        // Already counted in the main chat, read earlier.
        answer('dup', at(2, '08:00:07'), [1, 1, 1, 1])
      ]
    ],
    [
      `.claude/projects/${ferris}/f2000000-0000-4000-8000-000000000002.jsonl`,
      [
        // The file's first call has no time, so the session's first turn is not counted.
        {
          type: 'assistant',
          uuid: 'u0',
          message: { id: 'untimed', model: 'claude-opus-5-5', usage: { input_tokens: 1 } }
        },
        prompt(at(3, '07:00:00'), 'hello'),
        answer('x1', at(3, '07:00:05'), [7, 7000, 0, 7], { text: 'hi', extra: { isSidechain: true } })
      ]
    ],
    [
      `.claude/projects/${kitteth}/k1000000-0000-4000-8000-000000000001.jsonl`,
      [
        prompt(at(1, '12:00:00'), 'owner asks'),
        answer('k1', at(1, '12:00:05'), [0, 2, 0, 0], { text: 'half' }),
        prompt(at(2, '12:00:00'), mail('ferris', 'status', 'status')),
        answer('k2', at(2, '12:00:05'), [0, 6, 0, 0], { text: 'NO_REPLY' })
      ]
    ],
    [
      '.claude/projects/-Users-someone-kis-ki-tools-ki/c1000000-0000-4000-8000-000000000001.jsonl',
      [
        prompt(at(1, '13:00:00'), 'build it'),
        answer('c1', at(1, '13:00:05'), [50, 5000, 10000, 500], { text: 'built' })
      ]
    ],
    [
      '.claude/projects/-Users-someone--orca-workspaces-wt/w1000000-0000-4000-8000-000000000001.jsonl',
      [prompt(at(1, '14:00:00'), 'review'), answer('w1', at(1, '14:00:05'), [5, 50, 500, 5], { text: 'reviewed' })]
    ],
    [
      '.claude/projects/-Users-someone-elsewhere/e1000000-0000-4000-8000-000000000001.jsonl',
      [prompt(at(1, '15:00:00'), 'misc'), answer('e1', at(1, '15:00:05'), [1, 1, 1, 1], { text: 'misc' })]
    ],
    [
      '.codex/sessions/2026/12/01/rollout-2026-12-01T10-00-00-0123456789abcdef.jsonl',
      [
        turnContext('gpt-5.5-codex'),
        tokenCount(at(1, '10:00:00'), { input: 1000, cached: 800, output: 50 }, { input_tokens: 1000 }),
        tokenCount(at(1, '10:00:01'), { input: 1000, cached: 800, output: 50 }, { input_tokens: 1000 }),
        tokenCount(at(1, '10:01:00'), { input: 500, cached: 0, output: 10 }, { input_tokens: 1500 }),
        turnContext('gpt-5.6'),
        tokenCount(at(1, '10:02:00'), { input: 100, cached: 150, output: 5 }, null)
      ]
    ],
    ['.codex/sessions/2026/12/02/rollout-empty-ffffffff.jsonl', [turnContext('gpt-5.6')]]
  ])

/** The script's session, put in the standard's terms: its machine added and its call times as instants. */
const scriptSession = (session: any) => ({
  ...session,
  machine: 'terra',
  first: Date.parse(session.first),
  last: Date.parse(session.last)
})

const commandSession = (session: any) => ({
  ...session,
  first: Date.parse(session.first),
  last: Date.parse(session.last)
})

describe('ki tokens collect against the baseline collect.py', () => {
  test('the vendored script is the baseline unchanged', async () => {
    expect(
      createHash('sha256')
        .update(await readFile(BASELINE))
        .digest('hex')
    ).toBe(BASELINE_SHA256)
  })

  test('agrees on every figure both produce over the same logs', async () => {
    const box = await sandbox()
    await estate(box)
    const command = parsed((await tokens(box, `collect --machine terra --end ${END}`)).stdout)
    const { stdout } = await execute('python3', ['-I', BASELINE, '--end', END, '--machine', 'terra'], {
      env: { HOME: box.home.path, PATH: process.env['PATH'] }
    })
    const script = JSON.parse(stdout)

    expect(Date.parse(command.window.start)).toBe(Date.parse(script.window.start))
    expect(Date.parse(command.window.end)).toBe(Date.parse(script.window.end))
    expect(command.weights).toEqual(script.weights)
    expect(command.machines).toEqual({
      terra: { files: script.files_scanned, api_calls: script.unique_api_calls, sessions: script.sessions_total }
    })
    expect(Object.keys(command.bots).sort()).toEqual(Object.keys(script.bots).sort())
    // The baseline script has no background-run split, so `runs` is compared apart.
    for (const [slug, agent] of Object.entries(script.bots))
      expect({ ...command.bots[slug], account: undefined, runs: undefined }).toEqual({
        ...(agent as object),
        machine: 'terra',
        runs: undefined
      })
    expect(command.top_sessions.map(commandSession)).toEqual(script.sessions.slice(0, 10).map(scriptSession))
    expect(command.codex).toEqual({ terra: script.codex })

    // The fixture reaches the rules it is meant to: every kind of wake, quiet wakes and both kinds of chat.
    const kinds = new Set(Object.values(command.bots).flatMap((agent: any) => Object.keys(agent.wakes)))
    expect([...kinds].sort()).toEqual([
      'automation',
      'mail',
      'notification',
      'other',
      'other_hook',
      'other_title',
      'owner'
    ])
    expect(command.bots.kitteth.wakes).toMatchObject({ owner: { w: 2 }, mail: { w: 8, noreply_w: 8 } })
    expect(command.bots.kitteth.daily).toEqual({ '2026-12-01': 2, '2026-12-02': 8 })
    expect(Object.keys(command.bots)).toEqual(
      expect.arrayContaining(['other:kis-project-chats', 'other:orca-workspaces', 'other:misc'])
    )
  })
})
