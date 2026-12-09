import { describe, expect, test } from 'vitest'
import { sandbox } from '../_cli_helper.ts'
import {
  answer,
  botProject,
  END,
  type Entry,
  HAIKU,
  OPUS,
  parsed,
  prompt,
  tokens,
  type Usage,
  writeLog
} from './_logs.ts'

const FOLDER = 'analysis/token-economics'
const SONNET = 'claude-sonnet-5-5'
const FABLE = 'claude-fable-5-2'
const FERRIS = botProject('ferris')

const CLASSES = [
  ['general-purpose', 'Review the diff for the parser', 'review'],
  ['general-purpose', 'Verify the migration', 'review'],
  ['general-purpose', 'Auditing access rules', 'review'],
  ['general-purpose', 'Check the lockfile', 'review'],
  ['general-purpose', 'Fix the failing test', 'build'],
  ['general-purpose', 'Implement the cache', 'build'],
  ['general-purpose', 'Release the package', 'build'],
  ['general-purpose', 'Add a flag', 'build'],
  ['general-purpose', 'Survey the options', 'research'],
  ['general-purpose', 'Find where it is set', 'research'],
  ['general-purpose', 'Read the standard', 'research'],
  ['Explore', 'Fix everything', 'research'],
  ['code-reviewer', 'Parser', 'review'],
  // The first keyword in reading order decides.
  ['general-purpose', 'Build review frame side placement', 'build'],
  ['general-purpose', 'Review then fix', 'review'],
  // A keyword is a whole word, not part of one.
  ['general-purpose', 'Address the additional readiness', 'other'],
  ['general-purpose', 'Greet the visitor', 'other'],
  ['general-purpose', 'Assess the gate', 'review'],
  ['general-purpose', 'Compare the two notes', 'review'],
  ['general-purpose', 'Compass: tidy the records', 'build'],
  ['general-purpose', 'Wire it up and land it', 'build'],
  ['general-purpose', 'Draft the proposal', 'build'],
  ['general-purpose', 'Trace the call path', 'research'],
  ['general-purpose', 'Mapping the estate', 'research'],
  ['Plan', 'Greet the visitor', 'research'],
  ['web-fetch', 'Greet the visitor', 'research'],
  ['claude-code-guide', 'Greet the visitor', 'research'],
  ['workflow-subagent', 'Greet the visitor', 'other'],
  ['constructor', 'Greet the visitor', 'other']
] as const

describe('the job of a background run', () => {
  test('is set from the agent type and the first keyword of the description, and only the class is kept', async () => {
    const box = await sandbox()
    const folder = `.claude/projects/${FERRIS}/c1000000-week`
    await writeLog(box, `${folder}.jsonl`, [prompt('2026-12-03T06:00:00Z', 'go')])
    for (const [index, [agentType, description]] of CLASSES.entries()) {
      await writeLog(box, `${folder}/subagents/agent-${index}.jsonl`, [
        answer(`c-${index}`, '2026-12-03T06:01:00Z', [1, 0, 0, 1], { model: `model-${index}` })
      ])
      await box.home.write(
        `${folder}/subagents/agent-${index}.meta.json`,
        JSON.stringify({ agentType, description, secret: 'MARKER-META' })
      )
    }
    const out = (await tokens(box, `collect --machine sol --end ${END}`)).stdout
    const { runs } = parsed(out).bots.ferris
    for (const [index, [agentType, description, job]] of CLASSES.entries())
      expect(Object.keys(runs[job]), `${agentType}: ${description}`).toContain(`model-${index}`)
    expect(out).not.toMatch(/MARKER-META|Survey the options|Greet the visitor/)
  })
})

/** An answer whose message names no model. */
const unnamed = (id: string, at: string, tokens: Usage): Entry => {
  const entry = answer(id, at, tokens)
  return { ...entry, message: { ...(entry['message'] as Entry), model: undefined } }
}

const meta = (agentType: string, description: string, model?: string) =>
  JSON.stringify({ agentType, description, requestShape: 'background', ...(model ? { model } : {}) })

/** Fictional background runs: two reviews (one on two models), a build, an unlabelled run and an unreadable meta. */
const runsWeek = async (
  box: Awaited<ReturnType<typeof sandbox>>,
  end: string,
  scale: number,
  research = true
): Promise<void> => {
  const day = end.slice(0, 10)
  const folder = `.claude/projects/${FERRIS}/s${scale}000000-week`
  await writeLog(box, `${folder}.jsonl`, [
    prompt(`${day}T06:00:00Z`, 'owner asks'),
    answer(`s${scale}-0`, `${day}T06:00:01Z`, [1, 0, 0, 1], { text: 'ok' })
  ])
  const sub = async (name: string, entries: Parameters<typeof writeLog>[2], metaText?: string) => {
    await writeLog(box, `${folder}/subagents/${name}.jsonl`, entries)
    if (metaText !== undefined) await box.home.write(`${folder}/subagents/${name}.meta.json`, metaText)
  }
  // The meta names Sonnet, but the run's own messages say Opus: the messages win.
  await sub(
    'agent-a',
    [
      answer(`a${scale}-1`, `${day}T06:01:00Z`, [100_000 * scale, 0, 0, 10_000], { model: OPUS }),
      answer(`a${scale}-2`, `${day}T06:01:30Z`, [50_000, 0, 0, 5_000], { model: OPUS })
    ],
    meta('general-purpose', 'Review the changes', SONNET)
  )
  // Two models in one run: each message counts under its own model; the run counts once under each.
  await sub(
    'agent-b',
    [
      answer(`b${scale}-1`, `${day}T06:02:00Z`, [20_000, 0, 0, 2_000], { model: HAIKU }),
      answer(`b${scale}-2`, `${day}T06:02:30Z`, [30_000, 0, 0, 3_000], { model: SONNET }),
      answer(`b${scale}-3`, `${day}T06:03:00Z`, [10_000, 0, 0, 1_000], { model: SONNET })
    ],
    meta('general-purpose', 'Verify the build output')
  )
  await sub(
    'agent-c',
    [answer(`c${scale}-1`, `${day}T06:04:00Z`, [40_000, 0, 0, 4_000], { model: SONNET })],
    meta('general-purpose', 'Implement the parser', OPUS)
  )
  // No model in the messages: the meta's model is the fallback.
  if (research)
    await sub(
      'agent-d',
      [unnamed(`d${scale}-1`, `${day}T06:05:00Z`, [8_000, 0, 0, 800])],
      meta('Explore', 'Read the standard', HAIKU)
    )
  // The strongest model, on a review.
  await sub(
    'agent-h',
    [answer(`h${scale}-1`, `${day}T06:09:00Z`, [10_000 * scale, 0, 0, 1_000], { model: FABLE })],
    meta('general-purpose', 'Audit the release')
  )
  // No model anywhere: the run's calls are kept under an unnamed model.
  await sub(
    'agent-g',
    [unnamed(`g${scale}-1`, `${day}T06:08:00Z`, [2_000, 0, 0, 200])],
    meta('general-purpose', 'Greet visitors')
  )
  // No meta file at all, then one that is not JSON: both are `other`.
  await sub('agent-e', [answer(`e${scale}-1`, `${day}T06:06:00Z`, [6_000, 0, 0, 600], { model: HAIKU })])
  await sub('agent-f', [answer(`f${scale}-1`, `${day}T06:07:00Z`, [4_000, 0, 0, 400], { model: HAIKU })], '{')
}

describe('ki tokens runs', () => {
  test('attributes each background run to its job and, message by message, to its model', async () => {
    const box = await sandbox()
    await runsWeek(box, END, 1)
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    const { runs } = data.bots.ferris
    expect(Object.keys(runs)).toEqual(['review', 'build', 'research', 'other'])
    expect(Object.keys(runs.review)).toEqual([OPUS, HAIKU, SONNET, FABLE])
    expect(runs.review[OPUS]).toEqual({ i: 150_000, cc: 0, cr: 0, o: 15_000, calls: 2, w: 225_000, n: 1 })
    expect(runs.review[HAIKU]).toEqual({ i: 20_000, cc: 0, cr: 0, o: 2_000, calls: 1, w: 30_000, n: 1 })
    expect(runs.review[FABLE]).toEqual({ i: 10_000, cc: 0, cr: 0, o: 1_000, calls: 1, w: 15_000, n: 1 })
    expect(runs.review[SONNET]).toEqual({ i: 40_000, cc: 0, cr: 0, o: 4_000, calls: 2, w: 60_000, n: 1 })
    // The messages name Sonnet; the meta's Opus is not used.
    expect(runs.build).toEqual({ [SONNET]: { i: 40_000, cc: 0, cr: 0, o: 4_000, calls: 1, w: 60_000, n: 1 } })
    expect(Object.keys(runs.other)).toEqual(['?', HAIKU])
    expect(runs.other['?']).toMatchObject({ calls: 1, n: 1 })
    expect(runs.other[HAIKU]).toMatchObject({ calls: 2, n: 2 })
    // The meta is the model only where the run's messages name none.
    expect(runs.research).toEqual({ [HAIKU]: { i: 8_000, cc: 0, cr: 0, o: 800, calls: 1, w: 12_000, n: 1 } })
    // Only classes and counts are kept, not a description.
    expect(JSON.stringify(data)).not.toMatch(/Review the changes|Implement the parser|Read the standard/)
  })

  test('draws table 8 with each job on the strongest model and the change since the previous snapshot', async () => {
    const box = await sandbox()
    const earlier = '2026-11-27T08:00:00Z'
    await runsWeek(box, earlier, 1, false)
    const before = parsed((await tokens(box, `collect --machine sol --end ${earlier}`)).stdout)
    await box.project.write(
      `${FOLDER}/20261127-weekly.json`,
      JSON.stringify({ kind: 'weekly', previous: null, ...before })
    )
    await runsWeek(box, END, 2)
    const now = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    await box.project.write(
      `${FOLDER}/20261204-weekly.json`,
      JSON.stringify({ kind: 'weekly', previous: '20261127-weekly', ...now })
    )
    const result = await tokens(box, `report ${FOLDER}/20261204-weekly.json`)
    const section = result.stdout.split('### Background runs by model and job')[1]?.split('## Method')[0]
    expect(section).toMatchInlineSnapshot(`
      "

      Claude Code background runs only; Codex runs are not included. The job of a run is a keyword heuristic on its agent type and description, not a recorded fact.

      Runs are background subagent runs; a run that used more than one model counts once under each. The strongest model is claude-fable-5-2; the share column is each job's weighted tokens on it, with its change since the previous snapshot.

      | Job | Model | Runs | Calls | Fresh in | Cache write | Cache read | Output | ~ Weighted | Share on claude-fable-5-2 | ~ Weighted change (M) |
      | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
      | Review | claude-opus-5-5 | 1 | 2 | 0.3 | 0.0 | 0.0 | 0.0 | 0.3 |  | +0.1 |
      | Review | claude-sonnet-5-5 | 1 | 2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.1 |  | 0.0 |
      | Review | claude-haiku-4-5 | 1 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |  | 0.0 |
      | Review | claude-fable-5-2 | 1 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |  | 0.0 |
      | **Review** | all | 4 | 6 | 0.3 | 0.0 | 0.0 | 0.0 | 0.4 | 6% (+1.1 points) | +0.1 |
      | Build | claude-sonnet-5-5 | 1 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.1 |  | 0.0 |
      | **Build** | all | 1 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.1 | 0% (0.0 points) | 0.0 |
      | Research | claude-haiku-4-5 | 1 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |  | 0.0 |
      | **Research** | all | 1 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0% (-) | 0.0 |
      | Other | claude-haiku-4-5 | 2 | 2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |  | 0.0 |
      | Other | ? | 1 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 |  | 0.0 |
      | **Other** | all | 3 | 3 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0% (0.0 points) | 0.0 |

      "
    `)
    const alone = await tokens(box, `report ${FOLDER}/20261127-weekly.json`)
    expect(alone.stdout).toContain('### Background runs by model and job')
  })

  test('shows dashes, not a change from zero, where the previous snapshot has no runs', async () => {
    const box = await sandbox()
    await runsWeek(box, END, 2)
    const now = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    // A fictional snapshot from before the split: its agents carry no `runs`.
    const old = structuredClone(now)
    for (const agent of Object.values<any>(old.bots)) delete agent.runs
    old.window = { start: '2026-11-20T08:00:00Z', end: '2026-11-27T08:00:00Z' }
    await box.project.write(
      `${FOLDER}/20261127-weekly.json`,
      JSON.stringify({ kind: 'weekly', previous: null, ...old })
    )
    await box.project.write(
      `${FOLDER}/20261204-weekly.json`,
      JSON.stringify({ kind: 'weekly', previous: '20261127-weekly', ...now })
    )
    const result = await tokens(box, `report ${FOLDER}/20261204-weekly.json`)
    const section = result.stdout.split('### Background runs by model and job')[1]?.split('## Method')[0] as string
    expect(section).toContain('Claude Code background runs only; Codex runs are not included.')
    expect(section).toContain('keyword heuristic')
    const lines = section.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Job'))
    for (const line of lines.slice(1)) expect(line.endsWith('| - |'), line).toBe(true)
    expect(section).toContain('(-) | -')
    expect(section).not.toMatch(/points|\+\d/)
  })

  test('says so where no background runs fall in the window', async () => {
    const box = await sandbox()
    await writeLog(box, `.claude/projects/${FERRIS}/m1000000-week.jsonl`, [
      prompt('2026-12-03T06:00:00Z', 'owner asks'),
      answer('m-1', '2026-12-03T06:00:05Z', [1, 0, 0, 1], { text: 'ok' })
    ])
    const data = parsed((await tokens(box, `collect --machine sol --end ${END}`)).stdout)
    expect(data.bots.ferris.runs).toEqual({})
    await box.project.write(`${FOLDER}/20261204-weekly.json`, JSON.stringify({ kind: 'weekly', ...data }))
    const result = await tokens(box, `report ${FOLDER}/20261204-weekly.json`)
    expect(result.stdout).toContain('No background runs fall in the window.')
  })
})
