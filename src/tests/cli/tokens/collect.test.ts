import { chmod, readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'
import {
  answer,
  botProject,
  claudeSwap,
  compaction,
  END,
  HAIKU,
  mail,
  OPUS,
  parsed,
  prompt,
  START,
  tokenCount,
  tokens,
  toolResult,
  turnContext,
  writeLog
} from './_logs.ts'

const FERRIS = botProject('ferris')
/** Claude Swap with the `work` account logged in. */
const LOGGED_IN = claudeSwap([{ alias: 'personal' }, { alias: 'work', active: true }])
const SESSION = 'aaaaaaaa-1111-4111-8111-111111111111'

/** Strings planted in message text, tool input and tool output, which no output may carry. */
const MARKERS = [
  'MARKER-PROMPT',
  'MARKER-TOOL-INPUT',
  'MARKER-TOOL-OUTPUT',
  'MARKER-ANSWER',
  'MARKER-CODEX',
  'MARKER-SUB'
]

/** One Orca bot's week: an owner wake, a quiet mail wake, a compaction and a subagent, with hand-computed figures. */
const ferrisWeek = async (box: Sandbox): Promise<void> => {
  await writeLog(box, `.claude/projects/${FERRIS}/${SESSION}.jsonl`, [
    prompt('2026-12-01T10:00:00Z', 'Hello MARKER-PROMPT'),
    // Streamed twice: the first entry thinks, the second carries the tool call; each component is the larger.
    answer('m1', '2026-12-01T10:00:05Z', [10, 1000, 0, 5]),
    answer('m1', '2026-12-01T10:00:06Z', [10, 1000, 0, 50], {
      content: [{ type: 'tool_use', name: 'Bash', input: { command: 'echo MARKER-TOOL-INPUT' } }]
    }),
    toolResult('2026-12-01T10:00:07Z', 'MARKER-TOOL-OUTPUT'),
    answer('m2', '2026-12-01T10:00:10Z', [2, 100, 1010, 20], { text: 'Done MARKER-ANSWER' }),
    prompt('2026-12-01T11:00:00Z', mail('gilder', 'status', 'MARKER-PROMPT status')),
    answer('m3', '2026-12-01T11:00:05Z', [1, 0, 2000, 3], { text: 'NO_REPLY' }),
    compaction('2026-12-01T11:30:00Z'),
    answer('syn', '2026-12-01T11:31:00Z', [0, 0, 0, 0], { model: '<synthetic>', text: 'MARKER-ANSWER' })
  ])
  await writeLog(box, `.claude/projects/${FERRIS}/${SESSION}/subagents/agent-1.jsonl`, [
    prompt('2026-12-01T10:00:07Z', 'MARKER-SUB brief'),
    answer('m4', '2026-12-01T10:00:08Z', [100, 0, 0, 10], { model: HAIKU, text: 'MARKER-SUB result' })
  ])
}

const codexWeek = async (box: Sandbox): Promise<void> => {
  await writeLog(box, '.codex/sessions/2026/12/01/rollout-2026-12-01T10-00-00-0123456789abcdef.jsonl', [
    { type: 'session_meta', payload: { cwd: '/Users/someone/private', instructions: 'MARKER-CODEX' } },
    turnContext('gpt-5.5-codex'),
    { type: 'response_item', payload: { type: 'message', content: [{ type: 'input_text', text: 'MARKER-CODEX' }] } },
    tokenCount('2026-12-01T10:00:00Z', { input: 1000, cached: 800, output: 50 }, { input_tokens: 1000 }),
    // The same running total again is the same call reported twice.
    tokenCount('2026-12-01T10:00:01Z', { input: 1000, cached: 800, output: 50 }, { input_tokens: 1000 }),
    tokenCount('2026-12-01T10:01:00Z', { input: 500, cached: 0, output: 10 }, { input_tokens: 1500 }),
    turnContext('gpt-5.6'),
    tokenCount('2026-12-01T10:02:00Z', { input: 100, cached: 50, output: 5 }, { input_tokens: 1600 })
  ])
}

const weighted = (i: number, cc: number, cr: number, o: number): number => i + 1.25 * cc + 0.1 * cr + 5 * o

/** Every file under a folder with its content and modification time. */
const tree = async (folder: string): Promise<Record<string, string>> => {
  const found: Record<string, string> = {}
  for (const name of await readdir(folder, { recursive: true })) {
    const path = join(folder, name)
    const stats = await stat(path)
    found[name] = stats.isFile() ? `${stats.mtimeMs} ${await readFile(path, 'utf8')}` : 'folder'
  }
  return found
}

describe('ki tokens collect', () => {
  test("writes one machine's totals with the standard's fields and hand-computed figures", async () => {
    const box = await sandbox()
    await ferrisWeek(box)
    await codexWeek(box)
    const result = await tokens(box, `collect --machine terra --end ${END}`, { cswap: LOGGED_IN })
    expect(result.stderr).toBe('')
    expect(result.exitCode).toBe(0)
    const data = parsed(result.stdout)
    const version = (await box.run('ki --version')).stdout.trim()

    expect(Object.keys(data)).toEqual([
      'schema',
      'taken',
      'method',
      'window',
      'weights',
      'machines',
      'bots',
      'top_sessions',
      'codex',
      'accounts'
    ])
    expect(data.schema).toBe('token-economics/1')
    expect(data.method).toBe(`ki tokens ${version}`)
    expect(data.taken).toBe('2026-12-04T08:05:00Z')
    expect(data.window).toEqual({ start: START, end: END })
    expect(data.weights).toEqual({ i: 1, cc: 1.25, cr: 0.1, o: 5 })
    expect(data.machines).toEqual({ terra: { files: 2, api_calls: 4, sessions: 2 } })

    const ferris = data.bots.ferris
    expect(Object.keys(data.bots)).toEqual(['ferris'])
    expect(ferris.machine).toBe('terra')
    expect(ferris.total).toMatchObject({ i: 113, cc: 1100, cr: 3010, o: 83, calls: 4 })
    expect(ferris.total.w).toBeCloseTo(weighted(113, 1100, 3010, 83))
    expect(ferris.models[OPUS]).toMatchObject({ i: 13, cc: 1100, cr: 3010, o: 73, calls: 3 })
    expect(ferris.models[HAIKU]).toMatchObject({ i: 100, cc: 0, cr: 0, o: 10, calls: 1, w: 150 })
    expect(ferris.kinds.main.calls).toBe(3)
    expect(ferris.kinds.sub).toEqual({ i: 100, cc: 0, cr: 0, o: 10, calls: 1, w: 150 })
    expect(ferris.wakes).toEqual({
      owner: { n: 1, w: 1838, tok: { i: 12, cc: 1100, cr: 1010, o: 70, calls: 2 }, noreply: 0, noreply_w: 0 },
      mail: { n: 1, w: 216, tok: { i: 1, cc: 0, cr: 2000, o: 3, calls: 1 }, noreply: 1, noreply_w: 216 }
    })
    expect(ferris.first_call).toEqual({ n: 2, cold: 1, cache_write_tokens: 1000, ctx_median: 1505.5, weighted: 1726 })
    expect(ferris.ctx_median).toBe(1061)
    expect(ferris.ctx_median_main).toBe(1112)
    expect(ferris.ctx_median_sub).toBe(100)
    expect(ferris.ctx_p90).toBe(2001)
    expect(ferris.first_turn_ctx_median).toBe(1010)
    expect(ferris.first_turn_ctx_n).toBe(1)
    expect(ferris.daily).toEqual({ '2026-12-01': 2204 })
    // No store and no launch record: the live login places the whole week.
    expect(Object.keys(ferris).slice(0, 2)).toEqual(['machine', 'account'])
    expect(ferris.account).toBe('work')
    expect(data.accounts).toEqual({ work: { total: ferris.total, bots: ['ferris'] } })

    expect(data.top_sessions).toHaveLength(2)
    expect(data.top_sessions[0]).toEqual({
      session: 'aaaaaaaa',
      bot: 'ferris',
      machine: 'terra',
      kind: 'main',
      project_class: 'home',
      t: { i: 13, cc: 1100, cr: 3010, o: 73, calls: 3 },
      w: expect.closeTo(weighted(13, 1100, 3010, 73)),
      compactions: 1,
      first: '2026-12-01T10:00:05Z',
      last: '2026-12-01T11:00:05Z',
      models: { [OPUS]: 3 }
    })
    expect(data.top_sessions[1]).toMatchObject({ session: 'aaaaaaaa', kind: 'sub', compactions: 0, w: 150 })

    expect(data.codex).toEqual({
      terra: {
        files: 1,
        by_model: {
          'gpt-5.5-codex': { i: 700, cc: 0, cr: 800, o: 60, calls: 2, w: expect.closeTo(1080) },
          'gpt-5.6': { i: 50, cc: 0, cr: 50, o: 5, calls: 1, w: expect.closeTo(80) }
        },
        sessions: [
          {
            session: '89abcdef',
            model: 'gpt-5.6',
            t: { i: 750, cc: 0, cr: 850, o: 65, calls: 3 },
            w: expect.closeTo(1160)
          }
        ]
      }
    })
  })

  test('keeps no message text, tool input or output, or path from the machine', async () => {
    const box = await sandbox()
    await ferrisWeek(box)
    await codexWeek(box)
    const output = join(box.project.path, 'terra.json')
    const printed = await tokens(box, `collect --machine terra --end ${END}`, { cswap: LOGGED_IN })
    const written = await tokens(box, `collect --machine terra --end ${END} --output terra.json`, { cswap: LOGGED_IN })
    expect(written).toMatchObject({ exitCode: 0, output: '' })
    for (const text of [printed.output, await readFile(output, 'utf8')]) {
      for (const marker of MARKERS) expect(text).not.toContain(marker)
      expect(text).not.toContain(box.home.path)
      expect(text).not.toContain('/Users/someone')
      expect(text).not.toContain(FERRIS)
      expect(text).not.toContain(SESSION)
    }
  })

  test('changes nothing in the logs it reads', async () => {
    const box = await sandbox()
    await ferrisWeek(box)
    await codexWeek(box)
    const before = await tree(box.home.path)
    expect((await tokens(box, `collect --machine terra --end ${END}`)).exitCode).toBe(0)
    expect(await tree(box.home.path)).toEqual(before)
  })

  test('counts calls and wakes inside the window only, and skips files last modified before it', async () => {
    const box = await sandbox()
    await writeLog(box, `.claude/projects/${FERRIS}/bbbbbbbb-edge.jsonl`, [
      // A wake whose prompt falls before the window is not counted, though its call inside the window is.
      prompt('2026-11-27T07:59:59Z', 'early'),
      answer('before', '2026-11-27T07:59:59.999Z', [1, 0, 0, 0], { text: 'x' }),
      answer('start', START, [2, 0, 0, 0], { text: 'x' }),
      prompt('2026-12-04T08:00:00Z', 'at the end'),
      answer('end', END, [4, 0, 0, 0], { text: 'x' }),
      prompt('2026-12-04T08:00:01Z', 'late'),
      answer('after', '2026-12-04T08:00:00.001Z', [8, 0, 0, 0], { text: 'x' }),
      compaction('2026-11-27T07:00:00Z'),
      compaction('2026-12-04T09:00:00Z')
    ])
    await writeLog(
      box,
      `.claude/projects/${FERRIS}/cccccccc-stale.jsonl`,
      [prompt('2026-12-01T10:00:00Z', 'x'), answer('stale', '2026-12-01T10:00:01Z', [16, 0, 0, 0])],
      '2026-11-27T07:59:00Z'
    )
    await writeLog(
      box,
      '.codex/sessions/old.jsonl',
      [tokenCount('2026-12-01T10:00:00Z', { input: 1, cached: 0, output: 0 }, null)],
      '2026-11-01T00:00:00Z'
    )
    await writeLog(box, '.codex/sessions/edge.jsonl', [
      tokenCount('2026-11-27T07:59:59Z', { input: 1, cached: 0, output: 0 }, null),
      tokenCount(START, { input: 2, cached: 0, output: 0 }, null),
      tokenCount('2026-12-04T08:00:01Z', { input: 4, cached: 0, output: 0 }, null)
    ])
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    expect(data.machines.sol).toEqual({ files: 1, api_calls: 2, sessions: 1 })
    expect(data.bots.ferris.total).toMatchObject({ i: 6, calls: 2 })
    expect(data.bots.ferris.wakes).toEqual({
      owner: { n: 1, w: 4, tok: { i: 4, cc: 0, cr: 0, o: 0, calls: 1 }, noreply: 0, noreply_w: 0 }
    })
    expect(data.bots.ferris.first_turn_ctx_n).toBe(0)
    expect(data.top_sessions[0].compactions).toBe(0)
    expect(data.codex.sol).toMatchObject({ files: 1, by_model: { '?': { i: 2, calls: 1 } } })
  })

  test('defaults the window to end now, and the machine to the rig, then the host name', async () => {
    const box = await sandbox()
    const unnamed = parsed((await tokens(box, 'collect', { hostName: 'studio.example.net' })).stdout)
    expect(unnamed.window).toEqual({ start: '2026-11-27T08:05:00Z', end: '2026-12-04T08:05:00Z' })
    expect(Object.keys(unnamed.machines)).toEqual(['studio'])
    expect(unnamed).toMatchObject({ bots: {}, top_sessions: [] })
    await box.config.write('cairn/config.toml', '[rig]\nname = "sol"\n')
    expect(Object.keys(parsed((await tokens(box, 'collect')).stdout).machines)).toEqual(['sol'])
  })

  test('refuses an end without its zone, an impossible end and an empty machine name', async () => {
    const box = await sandbox()
    for (const end of ['2026-12-04T08:00:00', '2026-13-45T08:00:00Z'])
      expect(await tokens(box, `collect --end ${end}`)).toMatchObject({
        exitCode: 2,
        output: expect.stringContaining('--end takes a UTC time with its zone')
      })
    expect(await tokens(box, ['collect', '--machine', ' '])).toMatchObject({ exitCode: 2 })
  })

  test('reads prompts with no message or time, late answers, and agents with wakes but no calls', async () => {
    const box = await sandbox()
    await writeLog(box, `.claude/projects/${FERRIS}/ffffffff-odd.jsonl`, [
      { type: 'user', timestamp: '2026-12-01T09:59:00Z' },
      { type: 'user', message: { content: 'no time' } },
      answer('q', '2026-12-01T10:00:05Z', [1, 0, 0, 0]),
      answer('q', '2026-12-01T10:00:06Z', [1, 0, 0, 0], { text: 'NO_REPLY' })
    ])
    await writeLog(box, `.claude/projects/${botProject('kitteth')}/k0000000-quiet.jsonl`, [
      prompt('2026-12-01T11:00:00Z', 'anyone?')
    ])
    await writeLog(box, `.claude/projects/${botProject('idle')}/i0000000-old.jsonl`, [
      answer('old', '2026-11-01T00:00:00Z', [1, 0, 0, 0])
    ])
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    expect(Object.keys(data.bots)).toEqual(['ferris', 'kitteth'])
    expect(data.bots.ferris.wakes).toEqual({
      owner: { n: 1, w: 1, tok: { i: 1, cc: 0, cr: 0, o: 0, calls: 1 }, noreply: 1, noreply_w: 1 }
    })
    expect(data.bots.kitteth).toEqual({
      machine: 'sol',
      total: { i: 0, cc: 0, cr: 0, o: 0, calls: 0, w: 0 },
      models: {},
      kinds: {},
      runs: {},
      wakes: { owner: { n: 1, w: 0, tok: { i: 0, cc: 0, cr: 0, o: 0, calls: 0 }, noreply: 0, noreply_w: 0 } },
      first_call: { n: 0, cold: 0, cache_write_tokens: 0, ctx_median: null, weighted: 0 },
      ctx_median: null,
      ctx_median_main: null,
      ctx_median_sub: null,
      ctx_p90: null,
      first_turn_ctx_median: null,
      first_turn_ctx_n: 0,
      daily: {}
    })
  })

  test('reports an output file it cannot write', async () => {
    const box = await sandbox()
    const result = await tokens(box, 'collect --machine sol --output missing/terra.json')
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('ki: error: cannot write')
  })

  test('passes over lines that are not JSON objects, and warns of log files it cannot read or find', async () => {
    const box = await sandbox()
    await writeLog(box, `.claude/projects/${FERRIS}/dddddddd-junk.jsonl`, [
      'not json',
      'null',
      '5',
      '[]',
      prompt('2026-12-01T10:00:00Z', 'x'),
      answer('ok', '2026-12-01T10:00:01Z', [1, 0, 0, 0], { text: 'x' })
    ])
    const locked = await writeLog(box, `.claude/projects/${FERRIS}/eeeeeeee-locked.jsonl`, [
      answer('locked', '2026-12-01T10:00:01Z', [1, 0, 0, 0])
    ])
    // A folder that can be listed but not searched: its log is listed, then cannot be found to date, as a log
    // removed between the listing and its date would be.
    await writeLog(box, `.claude/projects/${botProject('gone')}/gggggggg-gone.jsonl`, [
      answer('gone', '2026-12-01T10:00:01Z', [1, 0, 0, 0])
    ])
    await writeLog(box, '.codex/sessions/hidden/rollout-hidden-12345678.jsonl', [
      tokenCount('2026-12-01T10:00:00Z', { input: 1, cached: 0, output: 0 }, null)
    ])
    const unsearchable = [
      join(box.home.path, '.claude/projects', botProject('gone')),
      join(box.home.path, '.codex/sessions/hidden')
    ]
    await chmod(locked, 0o000)
    for (const folder of unsearchable) await chmod(folder, 0o444)
    try {
      const result = await tokens(box, `collect --machine sol --end ${END}`, { cswap: LOGGED_IN })
      expect(result.exitCode).toBe(0)
      expect(result.stderr).toBe(
        'ki: warning: sol: could not read 3 log files, counted as empty; check their permissions, then collect again\n'
      )
      const data = parsed(result.stdout)
      expect(data.machines.sol).toEqual({ files: 2, api_calls: 1, sessions: 1 })
      expect(data.codex.sol.files).toBe(0)
    } finally {
      await chmod(locked, 0o644)
      for (const folder of unsearchable) await chmod(folder, 0o755)
    }
  })
})
