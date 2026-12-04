import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'
import { answer, botProject, END, parsed, prompt, tokenCount, tokens, writeLog } from './_logs.ts'

/**
 * Collects one machine's logs in a sandbox of its own, as that machine would, and writes its data file into the
 * merging sandbox's project, as the file would arrive from it.
 */
const machineFile = async (
  into: Sandbox,
  machine: string,
  agents: readonly string[],
  options: { readonly end?: string; readonly sessions?: number; readonly weight?: number } = {}
): Promise<string> => {
  const box = await sandbox()
  for (const [index, project] of agents.entries())
    for (let session = 0; session < (options.sessions ?? 1); session++)
      await writeLog(box, `.claude/projects/${project}/${machine}${index}${session}-0000.jsonl`, [
        prompt('2026-12-01T10:00:00Z', 'go'),
        answer(
          `${machine}-${index}-${session}`,
          '2026-12-01T10:00:05Z',
          [(options.weight ?? 1) * (session + 1), 0, 0, 0],
          {
            text: 'done'
          }
        )
      ])
  await writeLog(box, '.codex/sessions/rollout-x-12345678.jsonl', [
    tokenCount('2026-12-01T10:00:00Z', { input: 10, cached: 0, output: 1 }, null)
  ])
  const result = await tokens(box, `collect --machine ${machine} --end ${options.end ?? END}`)
  expect(result.exitCode).toBe(0)
  await into.project.write(`${machine}.json`, result.stdout)
  return `${machine}.json`
}

describe('ki tokens merge', () => {
  test("combines machines' files, keeping catch-all classes apart by machine and the ten heaviest sessions", async () => {
    const box = await sandbox()
    const sol = await machineFile(box, 'sol', [botProject('ferris'), '-Users-someone-elsewhere'], { sessions: 3 })
    const terra = await machineFile(box, 'terra', [botProject('kitteth'), '-Users-someone-elsewhere'], {
      sessions: 3,
      weight: 10
    })
    const result = await tokens(box, `merge ${sol} ${terra}`)
    expect(result.stderr).toBe('')
    const merged = parsed(result.stdout)
    const version = (await box.run('ki --version')).stdout.trim()
    expect(merged).toMatchObject({
      schema: 'token-economics/1',
      taken: '2026-12-04T08:05:00Z',
      method: `ki tokens ${version}`,
      window: { start: '2026-11-27T08:00:00Z', end: END },
      weights: { i: 1, cc: 1.25, cr: 0.1, o: 5 }
    })
    expect(Object.keys(merged.machines)).toEqual(['sol', 'terra'])
    expect(Object.keys(merged.bots).sort()).toEqual(['ferris', 'kitteth', 'other:misc@sol', 'other:misc@terra'])
    expect(merged.bots['other:misc@terra'].machine).toBe('terra')
    expect(Object.keys(merged.codex)).toEqual(['sol', 'terra'])
    expect(merged.top_sessions).toHaveLength(10)
    expect(merged.top_sessions.map((session: { w: number }) => session.w)).toEqual([30, 30, 20, 20, 10, 10, 3, 3, 2, 2])
    expect(merged.top_sessions.map((session: { bot: string }) => session.bot)).toContain('other:misc@sol')

    // A merged file merges again with a further machine, its labels kept.
    await box.project.write('estate.json', result.stdout)
    const venus = await machineFile(box, 'venus', ['-Users-someone-elsewhere'])
    expect((await tokens(box, `merge estate.json ${venus} --output again.json`)).output).toBe('')
    expect(Object.keys(parsed(await box.project.read('again.json')).bots).sort()).toEqual([
      'ferris',
      'kitteth',
      'other:misc@sol',
      'other:misc@terra',
      'other:misc@venus'
    ])
  })

  test('refuses a machine twice, another window, other weights and one agent on two machines', async () => {
    const box = await sandbox()
    const sol = await machineFile(box, 'sol', [botProject('ferris')])
    const earlier = await machineFile(box, 'mars', [], { end: '2026-12-03T08:00:00Z' })
    const terra = await machineFile(box, 'terra', [botProject('ferris')])
    const weights = parsed(await box.project.read('terra.json'))
    await box.project.write('reweighted.json', JSON.stringify({ ...weights, weights: { i: 1, cc: 2, cr: 0.1, o: 5 } }))

    const refusals = [
      [`${sol} ${sol}`, 'both hold machine sol'],
      [`${sol} ${earlier}`, 'covers another window'],
      [`${sol} reweighted.json`, 'records other weights'],
      [`${sol} ${terra}`, 'agent ferris appears on sol and terra, and no merge rule for it is set']
    ] as const
    for (const [files, message] of refusals) {
      const result = await tokens(box, `merge ${files}`)
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain(message)
    }
  })

  test('stops on a data file in an unknown format, or none, naming the file and its schema', async () => {
    const box = await sandbox()
    const sol = await machineFile(box, 'sol', [])
    const data = parsed(await box.project.read(sol))
    await box.project.write('next.json', JSON.stringify({ ...data, schema: 'token-economics/2' }))
    await box.project.write('bare.json', JSON.stringify({ ...data, schema: undefined }))
    await box.project.write('list.json', '[]')
    await box.project.write('broken.json', '{')
    await box.project.write('partial.json', JSON.stringify({ ...data, bots: null, codex: undefined }))
    const cases = [
      ['next.json', 'next.json has schema "token-economics/2"; this command reads token-economics/1 only'],
      ['bare.json', 'bare.json has no schema'],
      ['list.json', 'list.json has no schema'],
      ['broken.json', 'broken.json is not JSON'],
      ['partial.json', 'partial.json is not a complete token-economics/1 data file: no bots, codex'],
      ['absent.json', 'cannot read']
    ] as const
    for (const [file, message] of cases) {
      const result = await tokens(box, `merge ${sol} ${file}`)
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain(message)
    }
  })
})
