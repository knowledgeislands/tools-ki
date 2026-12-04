import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'
import { answer, botProject, END, parsed, prompt, tokens, writeLog } from './_logs.ts'

const FOLDER = 'analysis/token-economics'

/** A data file in the format, as an earlier snapshot left it. */
const earlier = (end: string, taken: string, machine = 'sol') => ({
  schema: 'token-economics/1',
  kind: 'weekly',
  taken,
  method: 'ki tokens 0.19.0',
  previous: null,
  window: { start: new Date(Date.parse(end) - 7 * 86_400_000).toISOString().replace('.000Z', 'Z'), end },
  weights: { i: 1, cc: 1.25, cr: 0.1, o: 5 },
  machines: { [machine]: { files: 0, api_calls: 0, sessions: 0 } },
  bots: {},
  top_sessions: [],
  codex: {},
  changes: []
})

/** A Cairn store clone with its earlier snapshots committed: the format's, a later one, and the pre-format baseline. */
const store = async (box: Sandbox): Promise<string> => {
  await box.root.write(
    `store/${FOLDER}/20261120-weekly.json`,
    JSON.stringify(earlier('2026-11-20T08:00:00Z', '2026-11-20T08:01:00Z'))
  )
  await box.root.write(`store/${FOLDER}/20261120-weekly.md`, '# Token snapshot 20261120-weekly\n')
  await box.root.write(
    `store/${FOLDER}/20261127-weekly.json`,
    JSON.stringify(earlier('2026-11-27T08:00:00Z', '2026-11-27T08:01:00Z'))
  )
  await box.root.write(
    `store/${FOLDER}/20261127-asked.json`,
    JSON.stringify(earlier('2026-11-27T08:00:00Z', '2026-11-27T07:00:00Z'))
  )
  await box.root.write(
    `store/${FOLDER}/20261128-asked.json`,
    JSON.stringify(earlier('2026-11-26T08:00:00Z', '2026-11-28T09:00:00Z'))
  )
  await box.root.write(
    `store/${FOLDER}/20261211-weekly.json`,
    JSON.stringify(earlier('2026-12-11T08:00:00Z', '2026-12-11T08:01:00Z'))
  )
  await box.root.write(`store/${FOLDER}/20261202-baseline/data.json`, JSON.stringify({ window: {}, bots: {} }))
  await box.root.write(`store/${FOLDER}/20261202-baseline/report.md`, '# Baseline\n')
  await box.root.write(`store/${FOLDER}/20261203-broken.json`, '{')
  await box.root.write(`store/${FOLDER}/20261203-folder/notes.md`, 'no data file\n')
  await box.root.write(`store/${FOLDER}/README.md`, 'Token economics.\n')
  await box.root.git(['init', '--quiet', '--initial-branch=main'], 'store')
  await box.root.git(['add', '.'], 'store')
  await box.root.git(['commit', '--quiet', '-m', 'store'], 'store')
  return join(box.root.path, 'store')
}

const thisWeek = async (box: Sandbox): Promise<void> => {
  await writeLog(box, `.claude/projects/${botProject('ferris')}/f1000000-week.jsonl`, [
    prompt('2026-12-01T10:00:00Z', 'go'),
    answer('f1', '2026-12-01T10:00:05Z', [100, 1000, 10_000, 50], { text: 'done' })
  ])
}

/** Every file under a folder, Git's own included, with its content and modification time. */
const tree = async (folder: string): Promise<Record<string, string>> => {
  const found: Record<string, string> = {}
  for (const name of await readdir(folder, { recursive: true })) {
    const path = join(folder, name)
    const stats = await stat(path)
    if (stats.isFile()) found[name] = `${stats.mtimeMs} ${(await readFile(path)).toString('base64')}`
  }
  return found
}

describe('ki tokens snapshot', () => {
  test('previews the stem, the paths and the report, writing nothing', async () => {
    const box = await sandbox()
    const root = await store(box)
    await thisWeek(box)
    const before = await tree(root)
    const result = await tokens(box, `snapshot --machine sol --end ${END} --store ${root}`)
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toContain(
      '20261203-broken.json is not JSON; 20261203-broken is not taken as the previous snapshot'
    )
    expect(result.stderr).toContain('data.json has no schema')
    expect(result.stdout).toMatch(
      new RegExp(
        `^stem: 20261204-weekly\nprevious: 20261127-weekly\ndata file: ${root}/${FOLDER}/20261204-weekly.json\nreport: ${root}/${FOLDER}/20261204-weekly.md\npreview: nothing written; pass --write to write both into the store's working tree\n\n# Token snapshot 20261204-weekly\n`
      )
    )
    expect(result.stdout).toContain('Compared with 20261127-weekly, whose window ended 2026-11-27T08:00:00Z.')
    expect(result.stdout).toContain('| ferris | sol |')
    expect(await tree(root)).toEqual(before)
  })

  test("writes both files into the store's working tree uncommitted, and refuses an existing stem", async () => {
    const box = await sandbox()
    const root = await store(box)
    await thisWeek(box)
    const head = await box.root.git(['rev-parse', 'HEAD'], 'store')
    await box.project.write('terra.json', JSON.stringify(earlier(END, '2026-12-04T08:04:00Z', 'terra')))
    box.setEnv({ MCP_CAIRN_STORE: root })
    const result = await tokens(box, `snapshot terra.json --machine sol --end ${END} --write`)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('wrote both, uncommitted; the store keeper commits them\n')
    expect(result.stdout).not.toContain('# Token snapshot')
    expect(await box.root.git(['status', '--porcelain', '--untracked-files=all'], 'store')).toBe(
      `?? ${FOLDER}/20261204-weekly.json\n?? ${FOLDER}/20261204-weekly.md`
    )
    expect(await box.root.git(['diff', '--cached', '--name-only'], 'store')).toBe('')
    expect(await box.root.git(['rev-parse', 'HEAD'], 'store')).toBe(head)

    const data = parsed(await readFile(join(root, FOLDER, '20261204-weekly.json'), 'utf8'))
    const version = (await box.run('ki --version')).stdout.trim()
    expect(Object.keys(data)).toEqual([
      'schema',
      'kind',
      'taken',
      'method',
      'previous',
      'window',
      'weights',
      'machines',
      'bots',
      'top_sessions',
      'codex',
      'changes'
    ])
    expect(data).toMatchObject({
      schema: 'token-economics/1',
      kind: 'weekly',
      method: `ki tokens ${version}`,
      previous: '20261127-weekly',
      weights: { i: 1, cc: 1.25, cr: 0.1, o: 5 },
      changes: []
    })
    expect(Object.keys(data.machines)).toEqual(['sol', 'terra'])
    const report = await readFile(join(root, FOLDER, '20261204-weekly.md'), 'utf8')
    expect(report).toMatch(/^# Token snapshot 20261204-weekly\n/)
    expect(report).not.toMatch(/Headline findings|Recommendations/)
    expect(report.indexOf('## Since the last snapshot')).toBeLessThan(report.indexOf('## Tables'))
    expect(report.indexOf('## Tables')).toBeLessThan(report.indexOf('## Method'))

    const again = await tokens(box, `snapshot terra.json --machine sol --end ${END} --write`)
    expect(again.exitCode).toBe(1)
    expect(again.stderr).toContain('ki: error: snapshot 20261204-weekly already exists')
    expect(again.stderr).toContain('next: keep the snapshot that is there, or take one of another kind with --kind')
  })

  test("takes the store from the rig's Cairn configuration, makes its folder, and names the kind in the stem", async () => {
    const box = await sandbox()
    await box.root.mkdir('fresh')
    await box.config.write('cairn/config.toml', `[store]\npath = "${join(box.root.path, 'fresh')}"\n`)
    await thisWeek(box)
    const result = await tokens(box, `snapshot --kind asked --machine sol --end ${END} --write`)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('stem: 20261204-asked\nprevious: none\n')
    const data = parsed(await readFile(join(box.root.path, 'fresh', FOLDER, '20261204-asked.json'), 'utf8'))
    expect(data).toMatchObject({ kind: 'asked', previous: null })
    expect(await readFile(join(box.root.path, 'fresh', FOLDER, '20261204-asked.md'), 'utf8')).toContain(
      'There is no earlier snapshot to compare with.'
    )
  })

  test('refuses a stem kept as a baseline folder, an unknown kind, and no store', async () => {
    const box = await sandbox()
    await box.root.write(`kept/${FOLDER}/20261204-baseline/data.json`, '{}')
    const kept = await tokens(
      box,
      `snapshot --kind baseline --machine sol --end ${END} --store ${join(box.root.path, 'kept')} --write`
    )
    expect(kept.exitCode).toBe(1)
    expect(kept.stderr).toContain(
      `snapshot 20261204-baseline already exists: ${join(box.root.path, 'kept', FOLDER, '20261204-baseline')}`
    )
    expect((await tokens(box, 'snapshot --kind monthly')).exitCode).toBe(2)
    const none = await tokens(box, 'snapshot --machine sol')
    expect(none.exitCode).toBe(1)
    expect(none.stderr).toContain('no Cairn store')
  })
})
