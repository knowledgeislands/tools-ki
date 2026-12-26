// Seat attribution in `ki tokens collect` and `merge`, under the snapshot standard's Seats rule (§4.7): every model call
// counts under the seat its bot held when the call was made, so one session may span several seats. Aliases, slugs and
// sessions are synthetic; no fixture holds an email address.

import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'
import { answer, botProject, claudeSwap, END, parsed, tokens, writeLog } from './_logs.ts'

/** The project folder Orca's catch-all class `other:misc` collects. */
const ELSEWHERE = '-Users-someone-elsewhere'

/** One session: a main chat with one call per `[time, output tokens]`, so each call weighs 5 × its output. */
const session = (box: Sandbox, project: string, id: string, calls: readonly (readonly [string, number])[]) =>
  writeLog(
    box,
    `.claude/projects/${project}/${id}.jsonl`,
    calls.map(([at, output], index) => answer(`${id}-${index}`, at, [0, 0, 0, output], { text: 'ok' }))
  )

const line = (entry: Record<string, unknown>): string => JSON.stringify(entry)

/** A seat round, as the Beacon writes it after each round. */
const round = (at: string, rig: string, seats: Record<string, string>): string =>
  line({ at, rig, kind: 'seats', why: 'round', moves: [], seats })

/** An account switch on the rig: a line with no kind. */
const switched = (at: string, rig: string, from: unknown, to: unknown): string =>
  line({ at, rig, from, to, urgency: 'pace', why: 'pace' })

/** This rig's account-switching record in a store under the sandbox root. */
const switching = (box: Sandbox, rig: string, lines: readonly string[]) =>
  box.root.write(`store/data/account-switching/${rig}.jsonl`, `${lines.join('\n')}\n`)

/** A seat-launch record as Cairn's launcher writes it on this machine. */
const launch = (box: Sandbox, name: string, record: Record<string, unknown>) =>
  box.state.write(`ki/cairn/seat-launch/${name}`, JSON.stringify(record))

const launched = (bot: string, seat: string, id: string, at: string): Record<string, unknown> => ({
  schema: 'cairn/seat-launch/v1',
  bot,
  seat,
  assigned: seat,
  source: 'seats.json',
  pid: 4242,
  session: id,
  cwd: `/Users/someone/.orca/bots/${bot}`,
  at
})

const id = (letter: string): string => `${letter.repeat(8)}-0000-4000-8000-000000000000`

/** A token block of calls whose only tokens are output. */
const output = (calls: number, o: number) => ({ i: 0, cc: 0, cr: 0, o, calls, w: 5 * o })

describe('ki tokens collect: seats', () => {
  test('counts each call under the seat its bot held then, from the rounds, then the launch records past the last round', async () => {
    const box = await sandbox()
    await switching(box, 'sol', [
      round('2026-11-28T00:00:00Z', 'sol', { ferris: 'personal', gilder: 'work' }),
      switched('2026-11-29T00:00:00Z', 'sol', 'personal', 'work'),
      round('2026-12-01T12:00:00Z', 'sol', { ferris: 'work', gilder: 'work' }),
      round('2026-12-03T00:00:00Z', 'sol', { ferris: 'work', gilder: 'spare' })
    ])
    // Ferris's latest launch, and an earlier process still running; Gilder's launch, which the rounds disagree with;
    // Lumen's, a bot no round names.
    await launch(box, 'ferris.json', launched('ferris', 'spare', id('c'), '2026-12-03T09:00:00Z'))
    await launch(box, 'pids/ferris.4242.json', launched('ferris', 'personal', id('c'), '2026-12-03T06:00:00Z'))
    await launch(box, 'gilder.json', launched('gilder', 'personal', id('e'), '2026-12-02T09:00:00Z'))
    await launch(box, 'lumen.json', launched('lumen', 'spare', id('l'), '2026-11-28T00:00:00Z'))
    const ferris = botProject('ferris')
    const gilder = botProject('gilder')
    // A: one session across a round: its first call under the first round's seat, its second under the second's; a call
    // before the window counts nowhere.
    await session(box, ferris, id('a'), [
      ['2026-11-26T10:00:00Z', 1000],
      ['2026-11-28T10:00:00Z', 10],
      ['2026-12-02T10:00:00Z', 20]
    ])
    // B: a subagent's call counts under the seat its bot held when it was made, as the main chat's does.
    await session(box, ferris, id('b'), [['2026-12-01T13:00:00Z', 30]])
    await writeLog(box, `.claude/projects/${ferris}/${id('b')}/subagents/agent-1.jsonl`, [
      answer('b-sub', '2026-12-01T13:05:00Z', [0, 0, 0, 5], { text: 'ok' })
    ])
    // C: past the last round: before any launch, the rig's account; then the running process's seat; then the latest
    // launch's.
    await session(box, ferris, id('c'), [
      ['2026-12-03T05:00:00Z', 40],
      ['2026-12-03T07:00:00Z', 50],
      ['2026-12-03T10:00:00Z', 60]
    ])
    // E: the rounds cover its first two calls, one at the last round's time, and win over the launch record in force,
    // counted as a gap; the launch record covers its third.
    await session(box, gilder, id('e'), [
      ['2026-12-02T10:00:00Z', 70],
      ['2026-12-03T00:00:00Z', 90],
      ['2026-12-03T10:00:00Z', 80]
    ])
    // G: before the first round and the first switch: that switch's `from`.
    await session(box, gilder, id('g'), [['2026-11-27T10:00:00Z', 100]])
    // H: a class no round names: the switches either side of the first.
    await session(box, ELSEWHERE, id('h'), [
      ['2026-11-28T10:00:00Z', 110],
      ['2026-12-02T13:00:00Z', 120]
    ])
    // L: inside the rounds, which do not name its bot: its launch record.
    await session(box, botProject('lumen'), id('l'), [['2026-12-02T10:00:00Z', 130]])

    // The rig records a switch, so the live login is never asked.
    const result = await tokens(box, `collect --machine sol --end ${END} --store ../store`, {
      cswap: claudeSwap([{ alias: 'elsewhere', active: true }])
    })
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe(
      "ki: warning: sol: 2 model calls in 1 session where the seat round in force names another seat than the bot's seat-launch record, counted under the round's seat; check the bot's seat-launch record against the store's seat rounds for this rig\n"
    )
    const data = parsed(result.stdout)
    expect(data.accounts).toEqual({
      personal: { total: output(5, 350), bots: ['ferris', 'gilder', 'other:misc'] },
      spare: { total: output(3, 280), bots: ['ferris', 'gilder', 'lumen'] },
      work: { total: output(6, 285), bots: ['ferris', 'gilder', 'other:misc'] }
    })
    // Each agent's seat is the one holding most of its weighted tokens.
    expect(data.bots.ferris.account).toBe('work')
    expect(data.bots.gilder.account).toBe('personal')
    expect(data.bots.lumen.account).toBe('spare')
    expect(data.bots['other:misc'].account).toBe('work')
    // The accounts add up to the estate's total.
    const estate = Object.values(data.bots).reduce((sum: number, agent: any) => sum + agent.total.w, 0)
    expect(Object.values(data.accounts).reduce((sum: number, account: any) => sum + account.total.w, 0)).toBe(estate)
    for (const kept of ['/Users/someone', '4242', id('c')]) expect(result.stdout).not.toContain(kept)
  })

  test('falls back to the switches, then the live login, then unknown, passing over records it cannot read', async () => {
    const box = await sandbox()
    const ferris = botProject('ferris')
    await session(box, ferris, id('a'), [['2026-12-02T10:00:00Z', 10]])
    await session(box, ELSEWHERE, id('b'), [['2026-12-02T11:00:00Z', 10]])
    await launch(box, 'old.json', { ...launched('ferris', 'spare', id('a'), '2026-12-02T09:00:00Z'), schema: 'v0' })
    await launch(box, 'noseat.json', { ...launched('ferris', 'two words', id('a'), '2026-12-02T09:00:00Z') })
    await launch(box, 'notime.json', { ...launched('ferris', 'spare', id('a'), 'soon') })
    await launch(box, 'nobot.json', { ...launched('ferris', 'spare', id('a'), '2026-12-02T09:00:00Z'), bot: 7 })
    await box.state.write('ki/cairn/seat-launch/broken.json', '{')
    await box.state.write('ki/cairn/seat-launch/ferris.ended', 'ended')
    await box.state.write('ki/cairn/seat-launch/folder.json/inside', 'not a record')

    // No store: no rounds and no switch, so the live login places both sessions.
    const live = await tokens(box, `collect --machine sol --end ${END}`, {
      cswap: claudeSwap([{ alias: 'personal' }, { alias: 'work', active: true }])
    })
    expect(live.stderr).toBe('')
    expect(parsed(live.stdout).accounts).toEqual({ work: { total: output(2, 20), bots: ['ferris', 'other:misc'] } })
    // Claude Swap's answer read from all its output where only that is given.
    const { stdout } = claudeSwap([{ alias: 'spare', active: true }])
    expect(
      Object.keys(
        parsed((await tokens(box, `collect --end ${END}`, { cswap: { output: stdout as string } })).stdout).accounts
      )
    ).toEqual(['spare'])

    // A live login that is not installed, not JSON, names no active account, or no alias, is unknown.
    for (const cswap of [
      undefined,
      { output: 'not json', stdout: 'not json' },
      claudeSwap([{ alias: 'work' }]),
      claudeSwap([{ alias: 'two words', active: true }]),
      claudeSwap([{ active: true }])
    ]) {
      const result = await tokens(box, `collect --machine sol --end ${END}`, cswap === undefined ? {} : { cswap })
      expect(result.exitCode).toBe(0)
      expect(result.stderr).toBe(
        "ki: warning: sol: 2 model calls in 2 sessions on no known seat, counted under account unknown; check the store's account-switching record for this rig, or the live login\n"
      )
      expect(parsed(result.stdout).accounts).toEqual({
        unknown: { total: output(2, 20), bots: ['ferris', 'other:misc'] }
      })
    }

    // Rounds only: a call before the first round or after the last is the live login's, one between them its round's.
    // An even split between two seats names the first by alias.
    await switching(box, 'sol', [
      'not json',
      '[]',
      line({ kind: 'seats', seats: { ferris: 'work' } }),
      line({ at: '2026-12-01T00:00:00Z', kind: 'seats' }),
      line({ at: '2026-12-01T00:00:00Z', kind: 'audit', to: 'work' }),
      switched('2026-12-01T00:00:00Z', 'sol', 'work', 'two words'),
      round('2026-12-02T10:30:00Z', 'sol', { ferris: 'work' }),
      round('2026-12-02T10:50:00Z', 'sol', { ferris: 'work' })
    ])
    await session(box, ferris, id('c'), [['2026-12-02T10:45:00Z', 10]])
    box.setEnv({ MCP_CAIRN_STORE: join(box.root.path, 'store') })
    const rounds = parsed(
      (
        await tokens(box, `collect --machine sol --end ${END}`, {
          cswap: claudeSwap([{ alias: 'spare', active: true }])
        })
      ).stdout
    )
    expect(rounds.accounts).toEqual({
      spare: { total: output(2, 20), bots: ['ferris', 'other:misc'] },
      work: { total: output(1, 10), bots: ['ferris'] }
    })
    expect(rounds.bots.ferris.account).toBe('spare')

    // A switch whose `from` is no alias, before which a call came: the rig records switches, so it stays unknown.
    await switching(box, 'sol', [switched('2026-12-02T10:50:00Z', 'sol', 'two words', 'work')])
    const before = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    expect(before.accounts).toEqual({
      unknown: { total: output(2, 20), bots: ['ferris'] },
      work: { total: output(1, 10), bots: ['other:misc'] }
    })
    // A rig with no file in the store: the live login.
    expect(Object.keys(parsed((await tokens(box, `collect --machine mars --end ${END}`)).stdout).accounts)).toEqual([
      'unknown'
    ])
  })

  test("attributes each rig's calls from its own record, and merge sums the accounts", async () => {
    const sol = await sandbox()
    const terra = await sandbox()
    const store = join(sol.root.path, 'store')
    // Each rig's record places the bots on its own seats; the other rig's record is never read for them.
    await switching(sol, 'sol', [
      round('2026-11-20T00:00:00Z', 'sol', { ferris: 'work', gilder: 'work' }),
      switched('2026-11-20T00:00:00Z', 'sol', 'personal', 'work'),
      round('2026-12-04T00:00:00Z', 'sol', { ferris: 'work', gilder: 'work' })
    ])
    await switching(sol, 'terra', [
      round('2026-11-20T00:00:00Z', 'terra', { ferris: 'spare', gilder: 'spare' }),
      switched('2026-11-20T00:00:00Z', 'terra', 'work', 'personal'),
      round('2026-12-04T00:00:00Z', 'terra', { ferris: 'spare', gilder: 'spare' })
    ])
    await session(sol, botProject('ferris'), id('a'), [['2026-12-02T10:00:00Z', 10]])
    await session(sol, ELSEWHERE, id('b'), [['2026-12-02T10:00:00Z', 20]])
    await session(terra, botProject('gilder'), id('c'), [['2026-12-02T10:00:00Z', 30]])
    await session(terra, ELSEWHERE, id('d'), [['2026-12-02T10:00:00Z', 40]])
    const solData = await tokens(sol, `collect --machine sol --end ${END} --store ${store}`)
    const terraData = await tokens(terra, `collect --machine terra --end ${END} --store ${store}`)
    expect(parsed(solData.stdout).accounts).toEqual({
      work: { total: output(2, 30), bots: ['ferris', 'other:misc'] }
    })
    expect(parsed(terraData.stdout).accounts).toEqual({
      personal: { total: output(1, 40), bots: ['other:misc'] },
      spare: { total: output(1, 30), bots: ['gilder'] }
    })
    await terra.project.write('sol.json', solData.stdout)
    await terra.project.write('terra.json', terraData.stdout)

    const merged = parsed((await tokens(terra, 'merge sol.json terra.json')).stdout)
    expect(Object.keys(merged).at(-1)).toBe('accounts')
    expect(merged.accounts).toEqual({
      personal: { total: output(1, 40), bots: ['other:misc@terra'] },
      spare: { total: output(1, 30), bots: ['gilder'] },
      work: { total: output(2, 30), bots: ['ferris', 'other:misc@sol'] }
    })
    expect(merged.bots['other:misc@sol'].account).toBe('work')

    // An agent an input's accounts name but its agents do not keeps its slug; an input without accounts leaves the
    // merge without them, since they would no longer add up.
    const named = parsed(terraData.stdout)
    named.accounts.spare.bots.push('other:gone')
    await terra.project.write('named.json', JSON.stringify(named))
    expect(parsed((await tokens(terra, 'merge sol.json named.json')).stdout).accounts.spare.bots).toEqual([
      'gilder',
      'other:gone'
    ])
    const { accounts: _, ...bare } = parsed(terraData.stdout)
    await terra.project.write('bare.json', JSON.stringify(bare))
    expect(parsed((await tokens(terra, 'merge sol.json bare.json')).stdout).accounts).toBeUndefined()

    // A data file whose seats are not in the format stops the merge, naming the field.
    for (const [field, broken] of [
      ['accounts.spare.total', { ...named, accounts: { spare: { total: 5, bots: [] } } }],
      ['bots.gilder.account', { ...named, bots: { gilder: { ...named.bots.gilder, account: 5 } } }]
    ] as const) {
      await terra.project.write('broken.json', JSON.stringify(broken))
      const result = await tokens(terra, 'merge sol.json broken.json')
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain(`${field} is not`)
    }
  })
})
