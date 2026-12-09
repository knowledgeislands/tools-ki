import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'
import {
  answer,
  botProject,
  END,
  HAIKU,
  mail,
  parsed,
  prompt,
  tokenCount,
  tokens,
  turnContext,
  writeLog
} from './_logs.ts'

const FOLDER = 'analysis/token-economics'

/** Two agents' week on one machine and a Codex session, collected and given a snapshot's fields. */
const week = async (
  box: Sandbox,
  end: string,
  scale: number,
  fields: Record<string, unknown>
): Promise<Record<string, any>> => {
  const day = end.slice(0, 10)
  await writeLog(box, `.claude/projects/${botProject('ferris')}/f${scale}000000-week.jsonl`, [
    prompt(`${day}T06:00:00Z`, 'owner asks'),
    answer(`f${scale}-1`, `${day}T06:00:05Z`, [10 * scale, 400_000 * scale, 100_000, 2_000], { text: 'done' }),
    answer(`f${scale}-2`, `${day}T06:00:09Z`, [5 * scale, 1_000, 500_000 * scale, 1_000], { text: 'more' }),
    prompt(`${day}T07:00:00Z`, mail('gilder', 'status', 'status')),
    answer(`f${scale}-3`, `${day}T07:00:05Z`, [1, 0, 300_000, 3 * scale], { text: 'NO_REPLY' })
  ])
  await writeLog(box, `.claude/projects/${botProject('ferris')}/f${scale}000000-week/subagents/agent-1.jsonl`, [
    answer(`f${scale}-s`, `${day}T06:00:07Z`, [200_000, 0, 0, 20_000], { model: HAIKU, text: 'sub' })
  ])
  await writeLog(box, `.claude/projects/${botProject('kitteth')}/k${scale}000000-week.jsonl`, [
    prompt(`${day}T05:00:00Z`, mail('ferris', 'question', 'a question')),
    answer(`k${scale}-1`, `${day}T05:00:05Z`, [3, 50_000 / scale, 0, 500], { text: 'answered' })
  ])
  await writeLog(box, `.codex/sessions/rollout-${scale}-abcdef12.jsonl`, [
    turnContext('gpt-5.6'),
    tokenCount(`${day}T04:00:00Z`, { input: 120_000, cached: 100_000, output: 4_000 }, null)
  ])
  const data = parsed((await tokens(box, `collect --machine sol --end ${end}`)).stdout)
  return { schema: data.schema, kind: 'weekly', taken: data.taken, method: data.method, ...fields, ...data }
}

describe('ki tokens report', () => {
  test("draws the standard's tables and the change since the previous snapshot, with no findings", async () => {
    const box = await sandbox()
    const before = await week(box, '2026-11-27T08:00:00Z', 1, { previous: null })
    await box.project.write(`${FOLDER}/20261127-weekly.json`, JSON.stringify(before))
    const now = await week(box, END, 2, { previous: '20261127-weekly' })
    now['changes'] = [{ at: '2026-12-02', what: 'Ferris reads less on wake', ref: 'work/ki/ki.tools/_index.md' }]
    await box.project.write(`${FOLDER}/20261204-weekly.json`, JSON.stringify(now))
    const result = await tokens(box, `report ${FOLDER}/20261204-weekly.json`)
    expect(result.stderr).toBe('')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).not.toMatch(/Headline findings|Recommendations/)
    expect(result.stdout.replace(/ki tokens \S+ under/, 'ki tokens <version> under')).toMatchInlineSnapshot(`
      "# Token snapshot 20261204-weekly

      Tokens in millions (M) or thousands (k) unless stated; weighted figures are marked ~.

      ## Since the last snapshot

      Compared with 20261127-weekly, whose window ended 2026-11-27T08:00:00Z.

      - 2026-12-02 · Ferris reads less on wake · work/ki/ki.tools/_index.md

      | Measure | 20261127-weekly | This snapshot | Change |
      | --- | --- | --- | --- |
      | ~ Weighted (M) | 1.0 | 1.5 | +0.5 |
      | Model calls | 5 | 5 | 0 |
      | Wakes | 3 | 3 | 0 |
      | NO_REPLY wakes | 1 | 1 | 0 |
      | ~ First-call weighted (M) | 0.6 | 1.1 | +0.5 |
      | Cold-wake share | 67% | 67% |  |

      | Agent | ~ Weighted (M), 20261127-weekly | ~ Weighted (M), this snapshot | Change |
      | --- | --- | --- | --- |
      | ferris | 0.9 | 1.5 | +0.6 |
      | kitteth | 0.1 | 0.0 | 0.0 |

      ## Tables

      ### By agent

      | Agent | Machine | Fresh in | Cache write | Cache read | Output | ~ Weighted | Share | Subagent share | Calls |
      | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
      | ferris | sol | 0.2 | 0.8 | 1.4 | 0.0 | 1.5 | 97.7% | 21% | 4 |
      | kitteth | sol | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 2.3% | 0% | 1 |
      | **Total** | sol | 0.2 | 0.8 | 1.4 | 0.0 | 1.5 | 100% | 20% | 5 |

      ### By model

      | Model | Fresh in | Cache write | Cache read | Output | ~ Weighted | Calls |
      | --- | --- | --- | --- | --- | --- | --- |
      | claude-opus-5-5 | 0.0 | 0.8 | 1.4 | 0.0 | 1.2 | 4 |
      | claude-haiku-4-5 | 0.2 | 0.0 | 0.0 | 0.0 | 0.3 | 1 |

      ### Wakes by kind

      Main chats only.

      | Kind of wake | Wakes | ~ Weighted (M) | ~ Mean per wake (k) | NO_REPLY wakes | ~ NO_REPLY weighted (M) | NO_REPLY share |
      | --- | --- | --- | --- | --- | --- | --- |
      | Owner | 1 | 1.1 | 1,126 | 0 | 0.0 | 0% |
      | Mail | 2 | 0.1 | 32 | 1 | 0.0 | 50% |
      | Task or run notification | 0 | 0.0 | - | 0 | 0.0 | - |
      | Automation | 0 | 0.0 | - | 0 | 0.0 | - |
      | Other: hook feedback | 0 | 0.0 | - | 0 | 0.0 | - |
      | Other: chat-title request | 0 | 0.0 | - | 0 | 0.0 | - |
      | Other | 0 | 0.0 | - | 0 | 0.0 | - |
      | **Total** | 3 | 1.2 | 397 | 1 | 0.0 | 33% |

      ### Wakes by agent

      | Agent | Owner | Mail | Task or run notification | Automation | Other: hook feedback | Other: chat-title request | Other | Total | NO_REPLY | ~ NO_REPLY weighted (M) |
      | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
      | ferris | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 2 | 1 | 0.0 |
      | kitteth | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0.0 |

      ### Fixed reload

      Context is fresh input, cache write and cache read of one call; a cold wake is one whose first call wrote more than half its context to the cache.

      | Agent | First turns | Median first-turn context | Median context per call, main | Median context per call, subagents | Wakes with a first call | Median context of a wake's first call | Cold wakes | ~ First-call weighted (M) | ~ Reload per wake (k) | First-call share of agent |
      | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
      | ferris | 1 | 900,020 | 900,020 | 200,000 | 2 | 600,011 | 1 (50%) | 1.1 | 525 | 72% |
      | kitteth | 1 | 25,003 | 25,003 | - | 1 | 25,003 | 1 (100%) | 0.0 | 34 | 100% |

      First calls carry 91% of all wake cost, ~1.1M of ~1.2M weighted.

      ### Heaviest sessions

      | # | Agent | Machine | Kind | Session | ~ Weighted (M) | Cache read (M) | Output (M) | Calls | Compactions | First call | Last call |
      | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
      | 1 | ferris | sol | main | f2000000 | 1.2 | 1.4 | 0.0 | 3 | 0 | 2026-12-04T06:00 | 2026-12-04T07:00 |
      | 2 | ferris | sol | sub | f2000000 | 0.3 | 0.0 | 0.0 | 1 | 0 | 2026-12-04T06:00 | 2026-12-04T06:00 |
      | 3 | kitteth | sol | main | k2000000 | 0.0 | 0.0 | 0.0 | 1 | 0 | 2026-12-04T05:00 | 2026-12-04T05:00 |

      ### Other runtimes

      | Runtime | Machine | Model | Session files | Calls | Fresh in (M) | Cached input (M) | Output (M) | ~ Weighted (M) |
      | --- | --- | --- | --- | --- | --- | --- | --- | --- |
      | Codex | sol | gpt-5.6 | 1 | 1 | 0.0 | 0.1 | 0.0 | 0.1 |

      ### Background runs by model and job

      Claude Code background runs only; Codex runs are not included. The job of a run is a keyword heuristic on its agent type and description, not a recorded fact.

      Runs are background subagent runs; a run that used more than one model counts once under each. The strongest model is claude-haiku-4-5; the share column is each job's weighted tokens on it, with its change since the previous snapshot.

      | Job | Model | Runs | Calls | Fresh in | Cache write | Cache read | Output | ~ Weighted | Share on claude-haiku-4-5 | ~ Weighted change (M) |
      | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
      | Other | claude-haiku-4-5 | 1 | 1 | 0.2 | 0.0 | 0.0 | 0.0 | 0.3 |  | 0.0 |
      | **Other** | all | 1 | 1 | 0.2 | 0.0 | 0.0 | 0.0 | 0.3 | 100% (0.0 points) | 0.0 |

      ## Method

      Collected by ki tokens <version> under \`ki-env-tokenomics\`' snapshot standard, format \`token-economics/1\`, taken 2026-12-04T08:05:00Z.
      The window is 2026-11-27T08:00:00Z to 2026-12-04T08:00:00Z.
      Weights: fresh input 1, cache write 1.25, cache read 0.1, output 5; weighted figures, marked ~, are a relative measure, not money.

      - sol: 6 Claude Code log files, 5 model calls, 3 sessions.
      "
    `)
  })

  test('counts a kind of wake it does not know under Other, so the wake tables agree, and shows no -0.0', async () => {
    const box = await sandbox()
    const wake = (n: number, w: number, noreply: number) => ({
      n,
      w,
      tok: { i: w, cc: 0, cr: 0, o: 0, calls: n },
      noreply,
      noreply_w: noreply * 1000
    })
    const snapshot = (weight: number, wakes: Record<string, unknown>) => ({
      schema: 'token-economics/1',
      kind: 'asked',
      taken: END,
      method: 'ki tokens 0.19.0',
      window: { start: '2026-11-27T08:00:00Z', end: END },
      weights: { i: 1, cc: 1.25, cr: 0.1, o: 5 },
      machines: { sol: { files: 1, api_calls: 3, sessions: 1 } },
      bots: {
        ferris: {
          machine: 'sol',
          total: { i: weight, cc: 0, cr: 0, o: 0, calls: 3, w: weight },
          models: {},
          kinds: {},
          wakes,
          first_call: { n: 0, cold: 0, cache_write_tokens: 0, ctx_median: null, weighted: 0 },
          ctx_median: null,
          ctx_median_main: null,
          ctx_median_sub: null,
          ctx_p90: null,
          first_turn_ctx_median: null,
          first_turn_ctx_n: 0,
          daily: {}
        }
      },
      top_sessions: [],
      codex: {}
    })
    await box.project.write('before.json', JSON.stringify(snapshot(1_000_010, {})))
    await box.project.write(
      'now.json',
      JSON.stringify({
        ...snapshot(1_000_000, { owner: wake(1, 1000, 0), other: wake(1, 2000, 0), reminder: wake(2, 3000, 1) }),
        previous: 'before'
      })
    )
    const result = await tokens(box, 'report now.json')
    expect(result.stderr).toBe('')
    expect(result.stdout).toContain('| ~ Weighted (M) | 1.0 | 1.0 | 0.0 |')
    expect(result.stdout).toContain('| Wakes | 0 | 4 | +4 |')
    expect(result.stdout).toContain('| Other | 3 | 0.0 | 2 | 1 | 0.0 | 33% |')
    expect(result.stdout).toContain('| **Total** | 4 | 0.0 | 2 | 1 | 0.0 | 25% |')
    expect(result.stdout).toContain('| ferris | 1 | 0 | 0 | 0 | 0 | 0 | 3 | 4 | 1 | 0.0 |')
  })

  test('stops with an error, not a crash, on a data file whose agents are incomplete', async () => {
    const box = await sandbox()
    const data = await week(box, END, 1, { previous: null })
    delete data['bots'].ferris.first_call
    await box.project.write('partial.json', JSON.stringify(data))
    const result = await tokens(box, 'report partial.json')
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toMatch(
      /^ki: error: \/.+\/partial\.json is not a complete token-economics\/1 data file: bots\.ferris\.first_call is not an object\nnext: pass a data file written by ki tokens collect, merge or snapshot\n$/
    )
    const absent = await tokens(box, 'report absent.json')
    expect(absent.exitCode).toBe(1)
    expect(absent.stderr).toMatch(/^ki: error: cannot read \/.+\/absent\.json: ENOENT/)
    expect(absent.stderr).toContain('\nnext: check that the file exists and that you may read it\n')
  })

  test('says there is no earlier snapshot, or that the one named is not in the folder', async () => {
    const box = await sandbox()
    const first = await week(box, END, 1, { previous: null })
    await box.project.write('first.json', JSON.stringify(first))
    await box.project.write('lost.json', JSON.stringify({ ...first, previous: '20261127-weekly' }))
    await box.project.write('collected.json', JSON.stringify({ ...first, previous: undefined }))
    expect((await tokens(box, 'report first.json')).stdout).toContain(
      '## Since the last snapshot\n\nThere is no earlier snapshot to compare with.\n'
    )
    expect((await tokens(box, 'report collected.json')).stdout).toContain(
      'There is no earlier snapshot to compare with.'
    )
    expect((await tokens(box, 'report lost.json')).stdout).toContain(
      'The previous snapshot, 20261127-weekly, is not in this folder, so the change since it is not shown.'
    )
  })

  test("reads a baseline folder's data.json, and its previous beside the folder", async () => {
    const box = await sandbox()
    const before = await week(box, '2026-11-27T08:00:00Z', 1, { previous: null, kind: 'baseline' })
    await box.project.write(`${FOLDER}/20261127-baseline/data.json`, JSON.stringify(before))
    const now = await week(box, END, 2, { previous: '20261127-baseline', kind: 'baseline' })
    await box.project.write(`${FOLDER}/20261204-baseline/data.json`, JSON.stringify(now))
    const result = await tokens(box, `report ${FOLDER}/20261204-baseline/data.json`)
    expect(result.stdout).toMatch(/^# Token snapshot 20261204-baseline\n/)
    expect(result.stdout).toContain('Compared with 20261127-baseline, whose window ended 2026-11-27T08:00:00Z.')
    expect(result.stdout).toContain('No changes since then are recorded in this data file.')
  })

  test('stops on a data file or its previous snapshot in an unknown format', async () => {
    const box = await sandbox()
    const now = await week(box, END, 1, { previous: '20261202-baseline' })
    await box.project.write(`${FOLDER}/20261202-baseline/data.json`, JSON.stringify({ window: {}, bots: {} }))
    await box.project.write(`${FOLDER}/20261204-weekly.json`, JSON.stringify(now))
    const result = await tokens(box, `report ${FOLDER}/20261204-weekly.json`)
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('data.json has no schema')
    await box.project.write('next.json', JSON.stringify({ ...now, schema: 'token-economics/2' }))
    const next = await tokens(box, 'report next.json')
    expect(next.exitCode).toBe(1)
    expect(next.stderr).toContain('next.json has schema "token-economics/2"; this command reads token-economics/1 only')
  })

  test('reports by session where no wakes are recorded and no other runtime ran', async () => {
    const box = await sandbox()
    await writeLog(box, '.claude/projects/-Users-someone-elsewhere/e1000000-0000.jsonl', [
      prompt('2026-12-01T10:00:00Z', 'go'),
      answer('e1', '2026-12-01T10:00:05Z', [1000, 0, 0, 100], { text: 'NO_REPLY' })
    ])
    const collected = await tokens(box, `collect --machine sol --end ${END} --output sol.json`)
    expect(collected.exitCode).toBe(0)
    const data = parsed(await box.project.read('sol.json'))
    expect(data.bots['other:misc'].wakes).toEqual({})
    expect(data.bots['other:misc'].first_call).toEqual({
      n: 0,
      cold: 0,
      cache_write_tokens: 0,
      ctx_median: null,
      weighted: 0
    })
    expect(data.top_sessions[0].project_class).toBe('other:misc')
    const report = (await tokens(box, 'report sol.json')).stdout
    expect(report).toContain(
      '### Wakes by kind\n\nNo wakes are recorded: no host adapter recognised these agents, so this snapshot reports by session.\n'
    )
    expect(report).toContain("### Other runtimes\n\nNo other runtime's calls fall in the window.\n")
    expect(report).toContain('| other:misc | sol | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 100.0% | 0% | 1 |')

    await box.project.write('empty.json', JSON.stringify({ ...data, bots: {}, top_sessions: [], codex: {} }))
    const empty = (await tokens(box, 'report empty.json')).stdout
    expect(empty).toContain('| **Total** | sol | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 100% | - | 0 |')
    expect(empty).toContain('First calls carry - of all wake cost, ~0.0M of ~0.0M weighted.')
  })

  test('reports a nested subagent folder under its session', async () => {
    const box = await sandbox()
    await writeLog(box, `.claude/projects/${botProject('ferris')}/f9000000-0000.jsonl`, [
      answer('main', '2026-12-01T10:00:00Z', [1, 0, 0, 0])
    ])
    await writeLog(box, `.claude/projects/${botProject('ferris')}/f9000000-0000/subagents/workflow/run-1/agent.jsonl`, [
      answer('deep', '2026-12-01T10:00:01Z', [1, 0, 0, 0])
    ])
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    expect(
      data.top_sessions.map((session: { session: string; kind: string }) => [session.session, session.kind])
    ).toEqual([
      ['f9000000', 'main'],
      ['f9000000', 'sub']
    ])
  })
})
