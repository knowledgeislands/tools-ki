import { describe, expect, test } from 'vitest'
import { type Sandbox, sandbox } from '../_cli_helper.ts'

const NOW = Date.parse('2026-11-19T03:40:00Z')
const now = () => NOW
const LONDON = { TZ: 'Europe/London' }

/** Kris's drawing, verbatim from the summary-model design note, the scroll as he drew it. */
const KRIS_DRAWING = [
  '  /==================================================================================\\',
  ' /                                 KNOWLEDGE  ISLANDS                                 \\',
  '|======================================================================================|',
  '  _[===]_       ________________________________________________________       _[===]_',
  '   |:|:|       (_)----------------------------------------------------(_)       |:|:|',
  '   |:|:|        |                 TERRA  ·  ALL CLEAR                  |        |:|:|',
  '   |:|:|        |                                                      |        |:|:|',
  '   |:|:|        |      nothing waiting on you  ·  nothing running      |        |:|:|',
  '   |:|:|        |       Wednesday 4 November 2026  ·  01:00 GMT        |        |:|:|',
  '   |:|:|       (_)----------------------------------------------------(_)       |:|:|',
  '  _|___|________________________________________________________________________|___|_'
]

/** A scroll line as the art draws it, between its two `|` marks. */
const scrollLine = (inner: string): string => `   |:|:|        |${inner}|        |:|:|`

type Fields = Readonly<Record<string, string | undefined>>

const markdown = (fields: Fields, body: string): string =>
  `---\n${Object.entries(fields)
    .flatMap(([key, value]) => (value === undefined ? [] : [`${key}: ${value}`]))
    .join('\n')}\n---\n\n${body}`

const entry = (fields: Fields = {}, held: readonly string[] = []): string =>
  markdown(
    {
      'ki-id': 'ex.summit',
      'ki-level': 'territory',
      'ki-role': 'governor',
      'ki-repositories': '\n  - ex/principal',
      'ki-state': 'with-worker',
      'ki-since': '2026-11-19T01:00:00Z',
      'ki-workers': '\n  - id: actor:ward\n    role: governor\n    status: active',
      ...fields
    },
    `# ex.summit\n\n## Now\n\n- Nothing.\n\n## Held\n\n${held.map((line) => `- ${line}\n  continued`).join('\n')}\n\n## Changes\n\n- The changes.\n`
  )

const change = (revised: string | undefined, questions: readonly string[], gaps = true): string =>
  markdown(
    { 'ki-document-type': 'change@e11cee07f', 'ki-revised': revised },
    [
      '# A change',
      '',
      '## 6. Changes',
      '',
      '1. Not a question.',
      '',
      '## 7. Open',
      '',
      '### 7.1 Questions',
      '',
      ...questions.flatMap((question, index) => [`${index + 1}. ${question}`, '   More context.']),
      '',
      ...(gaps ? ['### 7.2 Gaps', '', '1. A gap, never a query.', ''] : [])
    ].join('\n')
  )

const declaration = (work: boolean, name = 'principal', capital?: string): string =>
  [
    '[repo]',
    'backpacks = ["knowledgeislands/ki-agent-backpack"]',
    '',
    '[skills.ki-repo-project]',
    '',
    '[skills.ki-repo]',
    'repo_type = "project"',
    'primary_shape = "ki-repo-project"',
    `repository = "https://github.com/example/${name}"`,
    ...(capital === undefined ? [] : [`capital = "https://github.com/example/${capital}"`]),
    'repo_code = "EX"',
    '',
    ...(work ? ['[skills.ki-work]', 'adapter = "roadmap"', '', '[skills.ki-work-roadmap]', ''] : [])
  ].join('\n')

const record = (number: number, fields: readonly string[]): string =>
  [
    '---',
    `ki-id: EX-00${number}`,
    `title: Record ${number}`,
    ...fields,
    'ki-blocks: []',
    'ki-blocked-by: []',
    'ki-baseline-ref: null',
    'ki-created-at: 2026-11-01T00:00:00Z',
    'ki-updated-at: 2026-11-01T00:00:00Z',
    '---',
    '',
    `# EX-00${number}: Record ${number}`,
    '',
    '## Goal',
    '',
    'A goal.',
    '',
    '## Context',
    '',
    'Context.',
    '',
    '## Boundary',
    '',
    'A boundary.',
    '',
    '## Discussion',
    '',
    'None.',
    ''
  ].join('\n')

const registry = (box: Sandbox, names: readonly string[]): Promise<void> =>
  box.state.write(
    'ki/registry.toml',
    [
      'schema = 1',
      ...names.flatMap((name) => [
        '',
        `[repositories."${name}"]`,
        `repository = "https://github.com/example/${name}"`,
        `path = ${JSON.stringify(`${box.project.path}/${name}`)}`
      ]),
      ''
    ].join('\n')
  )

/**
 * A Capital's Harbour area holding one note per idea named, beside what is not an idea: its README, its own page, a
 * hidden draft, a file that is not Markdown and a folder, whose notes are not read.
 */
const harbour = async (box: Sandbox, capital: string, ideas: readonly string[]): Promise<void> => {
  for (const idea of ideas)
    await box.project.write(`${capital}/+/_HARBOUR/${idea}.md`, markdown({ 'ki-project': 'null' }, `# ${idea}\n`))
  await box.project.write(`${capital}/+/_HARBOUR/README.md`, '# Harbour area\n')
  await box.project.write(`${capital}/+/_HARBOUR/_index.md`, '# Harbour\n')
  await box.project.write(`${capital}/+/_HARBOUR/.draft.md`, '# Draft\n')
  await box.project.write(`${capital}/+/_HARBOUR/notes.txt`, 'Not an idea.\n')
  await box.project.write(`${capital}/+/_HARBOUR/older/three.md`, '# Three\n')
}

/**
 * A store with one package, `ex.summit`, its roster, a sub-package, meetings and a registered repository whose roadmap
 * holds one open record, one idea and one done record.
 */
const setup = async (fields: Fields = {}): Promise<Sandbox> => {
  const box = await sandbox()
  box.setEnv({ ...LONDON, MCP_CAIRN_STORE: `${box.project.path}/store` })
  await box.project.write('store/work/ex/ex.summit/_index.md', entry(fields, ['One held.', 'Two held.']))
  await box.project.write(
    'store/work/ex/ex.summit/10-alpha.change.md',
    change('2026-11-18T22:00:00Z', [
      '**ALPHA-ONE:** a tagged lead.',
      '**Done, 18 November:** answered.',
      '**SOMETHING (parked):** parked where it stands.',
      '**How it goes** (MENTION-TAG), a tag in brackets.',
      'A question with no tag at all.'
    ])
  )
  await box.project.write('store/work/ex/ex.summit/20-beta.change.md', change(undefined, [], false))
  await box.project.write(
    'store/work/ex/ex.summit/sub/_index.md',
    entry({ 'ki-id': 'ex.summit+sub', 'ki-parent': 'ex.summit', 'ki-repositories': '[]' })
  )
  await box.project.write(
    'store/work/ex/ex.summit/sub/10-sub.change.md',
    change('2026-11-17T10:00:00Z', ['**SUB-Q:** the oldest.'], false)
  )
  await box.project.write('store/work/ex/ex.summit/notes/plain.md', '# Notes\n')
  await box.project.write('store/roster/roles/governor/_index.md', markdown({ 'ki-glyph': '🏛️' }, '# Governor\n'))
  await box.project.write('store/roster/actors/ward/_index.md', markdown({ 'ki-name': 'Ward' }, '# Ward\n'))
  const meeting = (id: string, status: string, participants = ''): string =>
    markdown(
      {
        'ki-id': `meeting:${id}`,
        'ki-document-type': 'meeting',
        'ki-status': status,
        'ki-participants': participants || undefined
      },
      '# Meeting\n'
    )
  await box.project.write('store/meetings/ex.summit/20261118-call/_index.md', meeting('ex.summit.call', 'open'))
  await box.project.write(
    'store/meetings/other.room/_index.md',
    meeting(
      'other.room',
      'open',
      '\n  - id: actor:ward\n  - id: actor:quire\n  - actor:loose\n  - ~\n  - id: actor:ex.tools@reviewer'
    )
  )
  await box.project.write('store/roster/actors/quire/_index.md', markdown({ 'ki-name': 'Quire' }, '# Quire\n'))
  await box.project.write('store/meetings/other.room/old/_index.md', meeting('other.room.old', 'adjourned'))
  await box.project.write('store/meetings/elsewhere/_index.md', meeting('elsewhere', 'open', '\n  - id: actor:other'))
  await box.project.write('store/meetings/elsewhere/note/_index.md', markdown({ title: 'A note' }, '# Note\n'))
  await box.project.write('store/meetings/elsewhere/broken/_index.md', '---\nkey: [unclosed\n---\n')
  await box.project.write('store/meetings/elsewhere/listed/_index.md', '---\n- a list\n---\n')
  await box.project.write('principal/.ki.toml', declaration(true, 'principal', 'principal'))
  await harbour(box, 'principal', ['one-idea', 'two-idea'])
  await box.project.write(
    'principal/docs/roadmap/items/EX-001-open.md',
    record(1, ['ki-horizon: next', 'ki-status: draft'])
  )
  await box.project.write('principal/docs/roadmap/items/EX-002-idea.md', record(2, ['ki-status: triage']))
  await box.project.write('principal/docs/roadmap/items/EX-003-done.md', record(3, ['ki-status: done']))
  await registry(box, ['principal'])
  return box
}

/** Exactly one warning, naming the change document by its path in the store's package, the item and why. */
const expectOneClauseWarning = (stderr: string, fileAndItem: string, reason: string): void => {
  expect(stderr.split('\n')).toHaveLength(2)
  expect(stderr).toMatch(/^ki: warning: \/\S*\/store\/work\/ex\/ex\.summit\//)
  expect(stderr).toContain(`/store/work/ex/ex.summit/${fileAndItem}: ${reason}, so it is read as do\n`)
}

/**
 * The counts line that the listed items add up to: each item under its pile, a rest line's number standing for the
 * items it hides.
 */
const tally = (stdout: string): string => {
  const counts = new Map<string, number>()
  const add = (pile: string, value: number): void => {
    counts.set(pile, (counts.get(pile) ?? 0) + value)
  }
  let pile = '🤖 do'
  for (const item of stdout.split('\n').flatMap((line) => (line.startsWith('- ') ? [line.slice(2)] : []))) {
    const hidden = /^(?:🤖|👤) (\d+) more in the change documents/u.exec(item)
    if (hidden) add(pile, Number(hidden[1]))
    else if (item.startsWith('⛔')) add('⛔', 1)
    else if (/^(?:🤖|👤)/u.test(item)) {
      const glyph = item.startsWith('🤖') ? '🤖' : '👤'
      pile = `${glyph} ${item.startsWith(`${glyph} defer `) ? 'defer' : 'do'}`
      add(pile, 1)
    }
  }
  const count = (key: string): number => counts.get(key) ?? 0
  return `🤖 ${count('🤖 do')} do · ${count('🤖 defer')} defer · 👤 ${count('👤 do')} do · ${count('👤 defer')} defer · ⛔ ${count('⛔')} blocked`
}

const banner = (box: Sandbox, arguments_: string) => box.run(`ki work banner ${arguments_}`.trim(), { now })

describe('ki work banner', () => {
  test('prints the Full banner: art, heading, counts with zeros written, roadmap and package lines, items and named thread', async () => {
    const box = await setup()
    const result = await banner(box, 'ex.summit --host sol')
    expect(result.stderr).toBe('')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toBe(
      [
        '```text',
        ...KRIS_DRAWING.slice(0, 5),
        scrollLine(`${' '.repeat(19)}SOL  ·  WITH YOU${' '.repeat(19)}`),
        scrollLine(' '.repeat(54)),
        scrollLine(`${' '.repeat(9)}4 waiting on you  ·  nothing running${' '.repeat(9)}`),
        scrollLine(`${' '.repeat(7)}Thursday 19 November 2026  ·  03:40 GMT${' '.repeat(8)}`),
        ...KRIS_DRAWING.slice(9),
        '```',
        '',
        '### 🤖 With worker · at 01:00 GMT',
        '',
        '🤖 0 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked',
        '',
        '🗺️ roadmap (principal) · 3 records · 2 open · 1 done awaiting prune · 2 ideas',
        '',
        '📦 package · changes 3 · open 4 · held 2 items · meetings 2',
        '',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 do · MENTION-TAG · owner · at yesterday 22:00',
        '- 👤 1 more in the change documents · owner',
        '',
        'Ward (🏛️ 🔑 ex.summit)',
        ''
      ].join('\n')
    )
  })

  test('draws Kris’s scroll exactly, an odd split putting the extra space on the right', async () => {
    const box = await setup({ 'ki-since': '2026-11-04T00:10:00Z' })
    await box.project.write('store/work/ex/ex.summit/sub/10-sub.change.md', change('2026-11-03T10:00:00Z', [], false))
    await box.project.write(
      'store/work/ex/ex.summit/10-alpha.change.md',
      change('2026-11-03T22:00:00Z', ['**ONE (parked):** first.', '**TWO (parked):** second.'])
    )
    const result = await box.run('ki work banner ex.summit --host terra', {
      now: () => Date.parse('2026-11-04T01:00:00Z')
    })
    expect(result.exitCode).toBe(0)
    expect(result.stdout.split('\n').slice(1, 12)).toEqual(KRIS_DRAWING)
    expect(result.stdout.split('\n').slice(13).join('\n')).toBe(
      [
        '',
        '### 🤖 With worker · at 00:10 GMT',
        '',
        '🤖 0 do · 0 defer · 👤 0 do · 0 defer · ⛔ 0 blocked',
        '',
        '🗺️ roadmap (principal) · 3 records · 2 open · 1 done awaiting prune · 2 ideas',
        '',
        '📦 package · changes 3 · open 0 · held 2 items · meetings 2',
        '',
        'Ward (🏛️ 🔑 ex.summit)',
        ''
      ].join('\n')
    )
  })

  test('leaves out only the art with --no-art, and the art, roadmap and package lines with --short', async () => {
    const box = await setup()
    const full = await banner(box, 'ex.summit --host sol')
    const noArt = await banner(box, 'ex.summit --no-art')
    const short = await banner(box, 'ex.summit --short')
    expect(noArt.exitCode).toBe(0)
    expect(noArt.stdout).toBe(full.stdout.split('\n').slice(14).join('\n'))
    expect(short.stdout).toBe(
      [
        '### 🤖 With worker · at 01:00 GMT',
        '',
        '🤖 0 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked',
        '',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 do · MENTION-TAG · owner · at yesterday 22:00',
        '- 👤 1 more in the change documents · owner',
        '',
        'Ward (🏛️ 🔑 ex.summit)',
        ''
      ].join('\n')
    )
  })

  test('reads questions asked as tagged headings, the one form, beside the older numbered ones', async () => {
    const box = await setup()
    await box.project.write(
      'store/work/ex/ex.summit/20-beta.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T00:30:00Z' },
        [
          '# B change',
          '',
          '## 7. Open',
          '',
          '### 7.1 Questions',
          '',
          'Questions for Kris, in the one form.',
          '',
          '#### ACCEPT-BANNER: accept the banner command',
          '',
          '- **Context.** Built, and not (parked) for all its context mentions (OTHER-TAG).',
          '- **Query.** Does Kris accept it?',
          '- **Options.**',
          '  - a) (recommended, confidence high) Accept it.',
          '  - b) Return it.',
          '',
          'Benefit: medium · Cascade: contained · Confidence: high · Waits on: none.',
          '',
          '#### STORE-SETTING: how ki finds the store (parked)',
          '',
          '- **Query.** Where?',
          '',
          '#### 3. OLD-DASH - an older dashed heading',
          '',
          '#### RUMI-NOTES: settled already',
          '',
          '- **Taken, 18 November:** a.',
          '',
          '#### a question with no tag',
          '',
          '### 7.2 Gaps',
          '',
          '#### NOT-ASKED: a heading under Gaps',
          ''
        ].join('\n')
      )
    )
    const result = await banner(box, 'ex.summit --short')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(
      [
        '🤖 0 do · 0 defer · 👤 7 do · 0 defer · ⛔ 0 blocked',
        '',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 do · MENTION-TAG · owner · at yesterday 22:00',
        '- 👤 4 more in the change documents · owner'
      ].join('\n')
    )
  })

  test('counts struck or settled numbered questions as answered, and reads a tag led `**TAG.**` (STRUCK-NUMBERED)', async () => {
    const box = await setup()
    await box.project.write(
      'store/work/ex/ex.summit/20-beta.change.md',
      change('2026-11-19T00:30:00Z', [
        '~~**DEPS-ADOPT**~~ settled 22 November 2026 as a, the warden’s call under HIGH-CONF-GO.',
        '~~**BOUNDARY-SNAPSHOT.**~~ settled 22 November 2026: Loreward fixed the check in the backpack.',
        '~~**TURBO-TRANSIT.**~~ settled 22 November 2026: giving it a script would break the script naming law (SCR-1).',
        '**REFS-PUSH** cleared as overtaken (22 November).',
        '**MATURITY-DECLARE.** Context: MATURITY-1 warns that neither `.ki.toml` declares a maturity.'
      ])
    )
    const result = await banner(box, 'ex.summit --short')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(
      [
        '🤖 0 do · 0 defer · 👤 5 do · 0 defer · ⛔ 0 blocked',
        '',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 do · MENTION-TAG · owner · at yesterday 22:00',
        '- 👤 2 more in the change documents · owner'
      ].join('\n')
    )
  })

  test('counts and lists each holder’s do and defer from the questions and steps, with each deferred item’s release', async () => {
    const box = await setup()
    await box.project.write('store/work/cairn/cairn.summit/_index.md', markdown({ 'ki-id': 'cairn.summit' }, '#\n'))
    await box.project.write(
      'store/work/ex/ex.summit/30-gamma.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T02:00:00Z' },
        [
          '# Gamma',
          '',
          '## 5. Steps',
          '',
          '1. [x] **Done already.**',
          '2. [ ] **Land the reader:** fast-forward main.',
          '3. [ ] Tidy, with no lead.',
          '4. [ ] **Bump rumdl to 0.3.5** with its MD076 reformat. **Defer:** Gilder · until 2026-12-02 16:30 UTC',
          '5. [ ] **Ask Kris** to sign. **Defer:** owner · after [Repository shapes (11)](../../cairn/cairn.summit/11-repository-shapes.change.md) step 4',
          '6. [ ] **Review run**',
          '   on a second line. **Defer:** run/review · after [Alpha (10)](10-alpha.change.md)',
          '7. [ ] **Not quite** deferred. **Defer:** owner · until 2026-12-04.',
          '8. [ ] **Later A** **Defer:** Gilder · until 2026-12-05',
          '9. [ ] **Later B** **Defer:** Ferris · until 2026-12-05',
          '10. [ ] **Later C** **Defer:** Gilder · until 2026-12-06',
          '',
          '## 7. Open',
          '',
          '### 7.1 Questions',
          '',
          '#### LATER-HEAD: a heading question deferred',
          '',
          '- **Query.** Later?',
          '',
          'Benefit: low · Waits on: none. **Defer:** owner · after [Sub (10)](sub/10-sub.change.md)',
          '',
          '#### NOW-HEAD: a heading question to do',
          '',
          '- **Query.** Now?',
          '',
          '[Back to contents](#contents)',
          ''
        ].join('\n')
      )
    )
    await box.project.write(
      'store/work/ex/ex.summit/40-delta.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T01:00:00Z' },
        [
          '# Delta',
          '',
          '## 7. Open',
          '',
          '### 7.1 Questions',
          '',
          '1. **CAPITAL-INOUT: the managed set.**',
          '   - **Query:** which folders?',
          '',
          '   - Benefit: medium · Waits on: none. **Defer:** owner · until 2026-12-04',
          '',
          '2. **OPEN-NUM:** to do now. **Defer:** owner · until 2026-12-04',
          '   More context, so the clause is not at the end.',
          'A line not indented closes the item.',
          '   **Defer:** owner · until 2026-12-05',
          ''
        ].join('\n')
      )
    )
    const result = await banner(box, 'ex.summit --no-art')
    expect(result.stderr).toBe('')
    expect(result.stdout).toBe(
      [
        '### 🤖 With worker · at 01:00 GMT',
        '',
        '🤖 3 do · 5 defer · 👤 6 do · 3 defer · ⛔ 0 blocked',
        '',
        '🗺️ roadmap (principal) · 3 records · 2 open · 1 done awaiting prune · 2 ideas',
        '',
        '📦 package · changes 5 · open 8 · held 2 items · meetings 2',
        '',
        '- 🤖 do · Land the reader · Ward · at 02:00',
        '- 🤖 do · 30-gamma step 3 · Ward · at 02:00',
        '- 🤖 do · Not quite · Ward · at 02:00',
        '- 🤖 defer · Bump rumdl to 0.3.5 · Gilder · until 2 December 16:30',
        '- 🤖 defer · Review run · run/review · after Alpha (10)',
        '- 🤖 defer · Later A · Gilder · until 5 December',
        '- 🤖 2 more in the change documents · Ferris, Gilder',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 do · MENTION-TAG · owner · at yesterday 22:00',
        '- 👤 3 more in the change documents · owner',
        '- 👤 defer · CAPITAL-INOUT · owner · until 4 December',
        '- 👤 defer · LATER-HEAD · owner · after ex.summit+sub Sub (10)',
        '- 👤 defer · Ask Kris · owner · after cairn.summit Repository shapes (11) step 4',
        '',
        'Ward (🏛️ 🔑 ex.summit)',
        ''
      ].join('\n')
    )
    expect((await banner(box, 'ex.summit --host sol')).stdout).toContain(
      scrollLine(`${' '.repeat(9)}6 waiting on you  ·  nothing running${' '.repeat(9)}`)
    )
    const deferred = await banner(box, 'ex.summit --short --ask LATER-HEAD --ask MENTION-TAG')
    expect(deferred.stderr).toBe('ki: warning: --ask LATER-HEAD is skipped, as its question in ex.summit is deferred\n')
    expect(deferred.stdout).toContain('- 👤 do · MENTION-TAG · owner · at yesterday 22:00\n- 👤 do · SUB-Q · ')
    box.setEnv({ TZ: 'America/New_York' })
    expect((await banner(box, 'ex.summit --short')).stdout).toContain(
      '- 🤖 defer · Bump rumdl to 0.3.5 · Gilder · until 2 December 11:30\n'
    )
  })

  test('counts and lists the items carrying a Blocked clause under ⛔, never do or defer, each at its since', async () => {
    const box = await setup()
    await box.project.write(
      'store/work/ex/ex.summit/30-gamma.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T02:00:00Z' },
        [
          '# Gamma',
          '',
          '## 5. Steps',
          '',
          "1. [ ] **Wait for rumdl** with its fix. **Blocked:** Gilder · since 2026-11-18 16:30 UTC · on rumdl's 0.3.5 release",
          '2. [ ] **Ship it** **Blocked:** run/review · since 2026-11-19 02:15 UTC · on [Alpha (10)](10-alpha.change.md) step 2',
          '3. [ ] **Long wait**',
          '   **Blocked:** Ward · since 2026-11-10 · on `[not](a-link)` and <https://example.com>,',
          '   still waiting.',
          '4. [ ] **Not blocked** yet. **Blocked:** Ward · since 2026-11-18.',
          '',
          '## 7. Open',
          '',
          '### 7.1 Questions',
          '',
          '#### HELD-HEAD: a heading question blocked',
          '',
          '- **Query.** Which?',
          '',
          'Benefit: low. **Blocked:** owner · since 2026-11-17 · on [Sub (10)](sub/10-sub.change.md)',
          ''
        ].join('\n')
      )
    )
    const result = await box.run(
      ['ki', 'work', 'banner', 'ex.summit', '--no-art', '--stuck', 'work-model stuck · run/work-model · at 03:20'],
      { now }
    )
    expect(result.stderr).toBe('')
    expect(result.stdout).toBe(
      [
        '### 🤖 With worker · at 01:00 GMT',
        '',
        '🤖 1 do · 0 defer · 👤 4 do · 0 defer · ⛔ 5 blocked',
        '',
        '🗺️ roadmap (principal) · 3 records · 2 open · 1 done awaiting prune · 2 ideas',
        '',
        '📦 package · changes 4 · open 5 · held 2 items · meetings 2',
        '',
        '- 🤖 do · Not blocked · Ward · at 02:00',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 do · MENTION-TAG · owner · at yesterday 22:00',
        '- 👤 1 more in the change documents · owner',
        '- ⛔ Long wait · Ward · at 10 November',
        '- ⛔ HELD-HEAD · owner · at 17 November',
        '- ⛔ Wait for rumdl · Gilder · at 18 November 16:30',
        '- ⛔ Ship it · run/review · at 02:15',
        '- ⛔ work-model stuck · run/work-model · at 03:20',
        '',
        'Ward (🏛️ 🔑 ex.summit)',
        ''
      ].join('\n')
    )
    const unsaid = await box.run(['ki', 'work', 'banner', 'ex.summit', '--short', '--stuck', 'x · run/x · at 03:00'], {
      now
    })
    expect(unsaid.exitCode).toBe(2)
    expect(unsaid.stderr).toContain('--stuck takes <what> stuck · <holder> · at <time>')
    const asked = await banner(box, 'ex.summit --short --ask HELD-HEAD')
    expect(asked.stderr).toBe('ki: warning: --ask HELD-HEAD is skipped, as its question in ex.summit is blocked\n')
    box.setEnv({ TZ: 'America/New_York' })
    expect((await banner(box, 'ex.summit --short')).stdout).toContain(
      '- ⛔ Long wait · Ward · at 10 November\n- ⛔ HELD-HEAD · owner · at 17 November\n- ⛔ Wait for rumdl · Gilder · at 11:30\n- ⛔ Ship it · run/review · at 21:15\n'
    )
  })

  test.each([
    ['a day the month lacks', 'since 2026-02-30 · on a release', 'Blocked is not a date: 2026-02-30'],
    [
      'an hour the day lacks',
      'since 2026-12-02 24:00 UTC · on a release',
      'Blocked is not a date: 2026-12-02 24:00 UTC'
    ],
    [
      'a link in no package',
      'since 2026-11-18 · on [Away (1)](../other/1-away.change.md)',
      'Blocked links to ../other/1-away.change.md, which is in no work package'
    ],
    [
      'a link only part of its on',
      'since 2026-11-18 · on waiting for [Alpha (10)](10-alpha.change.md)',
      'Blocked holds a link that is not the whole of its on, or not to a change document: waiting for [Alpha (10)](10-alpha.change.md)'
    ],
    [
      'a link to no change document',
      'since 2026-11-18 · on [Notes](notes/plain.md)',
      'Blocked holds a link that is not the whole of its on, or not to a change document: [Notes](notes/plain.md)'
    ],
    [
      'a second Blocked clause',
      'since 2026-11-18 · on one **Blocked:** Ferris · since 2026-11-19 · on two',
      'Blocked is given twice on one item: one **Blocked:** Ferris · since 2026-11-19 · on two'
    ],
    [
      'a Defer clause after it',
      'since 2026-11-18 · on a release **Defer:** Ferris · until 2026-12-04',
      'Blocked stands beside a Defer clause; an item carries one or the other, never both'
    ]
  ])(
    'warns of a Blocked clause with %s, naming the file and item, and reads the item as do',
    async (_case, clause, message) => {
      const box = await setup()
      await box.project.write(
        'store/work/ex/ex.summit/20-beta.change.md',
        markdown(
          { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T00:30:00Z' },
          `# Beta\n\n## 4. Steps\n\n1. [ ] **Build it.** **Blocked:** Ferris · ${clause}\n`
        )
      )
      const result = await banner(box, 'ex.summit --short')
      expect(result.exitCode).toBe(0)
      expectOneClauseWarning(result.stderr, '20-beta.change.md: Build it', message)
      expect(result.stdout).toContain('\n🤖 1 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked\n')
      expect(result.stdout).toContain('\n- 🤖 do · Build it · Ward · at 00:30\n')
    }
  )

  test('warns of a Defer clause standing before a Blocked clause on one question, and reads it as the owner’s do', async () => {
    const box = await setup()
    await box.project.write(
      'store/work/ex/ex.summit/10-alpha.change.md',
      change('2026-11-18T22:00:00Z', [
        '**BOTH:** which? **Defer:** owner · until 2026-12-04 **Blocked:** owner · since 2026-11-18 · on a release'
      ])
    )
    const result = await banner(box, 'ex.summit --short --ask BOTH')
    expect(result.exitCode).toBe(0)
    expectOneClauseWarning(
      result.stderr,
      '10-alpha.change.md: BOTH',
      'Blocked stands beside a Defer clause; an item carries one or the other, never both'
    )
    expect(result.stdout).toContain('\n🤖 0 do · 0 defer · 👤 2 do · 0 defer · ⛔ 0 blocked\n')
    expect(result.stdout).toContain('\n- 👤 do · BOTH · owner · at yesterday 22:00\n')
  })

  test('names a step’s worker by its actor id or as worker where the roster names none', async () => {
    const box = await setup({ 'ki-workers': '\n  - id: actor:nobody\n    role: governor' })
    await box.project.write(
      'store/work/ex/ex.summit/20-beta.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T00:30:00Z' },
        '# Beta\n\n## 4. Steps\n\n1. [ ] **Build it.**\n'
      )
    )
    expect((await banner(box, 'ex.summit --short')).stdout).toContain('\n- 🤖 do · Build it · nobody · at 00:30\n')
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-workers': undefined }))
    expect((await banner(box, 'ex.summit --short')).stdout).toContain('\n- 🤖 do · Build it · worker · at 00:30\n')
  })

  test('counts a plain after release as defer, never blocked, with the holder’s glyph and the wait as written', async () => {
    const box = await setup()
    await box.project.write(
      'store/work/ex/ex.summit/20-beta.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T00:30:00Z' },
        [
          '# Beta',
          '',
          '## 4. Steps',
          '',
          '1. [ ] **Ship it.** **Defer:** Moss · after the HnR team merges the release pull request',
          '2. [ ] **Send the file.** **Defer:** owner · after a person   sends it',
          ''
        ].join('\n')
      )
    )
    const result = await banner(box, 'ex.summit --short')
    expect(result.stderr).toBe('')
    expect(result.stdout).toContain('\n🤖 0 do · 1 defer · 👤 4 do · 1 defer · ⛔ 0 blocked\n')
    expect(result.stdout).toContain(
      '\n- 🤖 defer · Ship it · Moss · after the HnR team merges the release pull request\n'
    )
    expect(result.stdout).toContain('\n- 👤 defer · Send the file · owner · after a person sends it\n')
  })

  test('counts an unticked step ending in a Do owner clause as the owner’s do, and one with no clause as the worker’s', async () => {
    const box = await setup()
    // The fixture's other owner questions would fill the owner's pile, capped at three, ahead of a step.
    await box.project.write('store/work/ex/ex.summit/10-alpha.change.md', change(undefined, [], false))
    await box.project.write('store/work/ex/ex.summit/sub/10-sub.change.md', change(undefined, [], false))
    await box.project.write(
      'store/work/ex/ex.summit/20-beta.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-01T00:30:00Z' },
        [
          '# Beta',
          '',
          '## 4. Steps',
          '',
          '1. [ ] **Upload the banner image.** **Do:** owner',
          '2. [ ] **Write the copy.**',
          ''
        ].join('\n')
      )
    )
    const result = await banner(box, 'ex.summit --short')
    expect(result.stderr).toBe('')
    expect(result.stdout).toContain('\n🤖 1 do · 0 defer · 👤 1 do · 0 defer · ⛔ 0 blocked\n')
    expect(result.stdout).toContain('\n- 👤 do · Upload the banner image · owner · at ')
    expect(result.stdout).toContain('\n- 🤖 do · Write the copy · Ward · at ')
    expect(result.stdout).not.toContain('🤖 do · Upload the banner image')
  })

  test('reads a Do owner clause at the end of an item whole, over its continuation lines', async () => {
    const box = await setup()
    // The fixture's other owner questions would fill the owner's pile, capped at three, ahead of a step.
    await box.project.write('store/work/ex/ex.summit/10-alpha.change.md', change(undefined, [], false))
    await box.project.write('store/work/ex/ex.summit/sub/10-sub.change.md', change(undefined, [], false))
    await box.project.write(
      'store/work/ex/ex.summit/20-beta.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-01T00:30:00Z' },
        [
          '# Beta',
          '',
          '## 4. Steps',
          '',
          '1. [ ] **Upload the banner image.** It is the owner’s account,',
          '   so only the owner can sign in. **Do:** owner',
          ''
        ].join('\n')
      )
    )
    const result = await banner(box, 'ex.summit --short')
    expect(result.stderr).toBe('')
    expect(result.stdout).toContain('\n🤖 0 do · 0 defer · 👤 1 do · 0 defer · ⛔ 0 blocked\n')
    expect(result.stdout).toContain('\n- 👤 do · Upload the banner image · owner · at ')
  })

  test.each([
    [
      'a Defer clause beside it',
      '**Do:** owner **Defer:** owner · until 2026-12-04',
      'Do stands beside a Defer or a Blocked clause; an item carries one of the three, never two'
    ],
    ['a second Do clause', '**Do:** owner **Do:** owner', 'Do is given twice on one item: **Do:** owner **Do:** owner'],
    [
      'text after it',
      '**Do:** owner then wait',
      'Do is not in its machine form, `**Do:** owner`, ending its item: **Do:** owner then wait'
    ]
  ])('warns of a Do clause with %s, and reads the item as the worker’s do', async (_case, clause, message) => {
    const box = await setup()
    await box.project.write(
      'store/work/ex/ex.summit/20-beta.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T00:30:00Z' },
        `# Beta\n\n## 4. Steps\n\n1. [ ] **Build it.** ${clause}\n`
      )
    )
    const result = await banner(box, 'ex.summit --short')
    expect(result.exitCode).toBe(0)
    expectOneClauseWarning(result.stderr, '20-beta.change.md: Build it', message)
    expect(result.stdout).toContain('\n🤖 1 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked\n')
    expect(result.stdout).toContain('\n- 🤖 do · Build it · Ward · at 00:30\n')
  })

  test.each([
    [
      'a link in no package',
      'after [Away (1)](../other/1-away.change.md)',
      'Defer links to ../other/1-away.change.md, which is in no work package'
    ],
    [
      'a link out of the store',
      'after [Away (1)](/nowhere/1-away.change.md)',
      'Defer links to /nowhere/1-away.change.md, which is in no work package'
    ],
    [
      'a plain after that ends in a change number',
      'after Beta (20)',
      'Defer after ends in a number, which reads as a change: link its change document, or drop the number from the wait: Beta (20)'
    ],
    [
      'a plain after holding a link',
      'after the work in [Alpha (10)](10-alpha.change.md)',
      'Defer holds a link that is not the whole of its after, or not to a change document: the work in [Alpha (10)](10-alpha.change.md)'
    ],
    ['a day the month lacks', 'until 2026-02-30', 'Defer is not a date: 2026-02-30'],
    ['an hour the day lacks', 'until 2026-12-02 25:00 UTC', 'Defer is not a date: 2026-12-02 25:00 UTC']
  ])(
    'warns of a Defer clause with %s, naming the file and item, and reads the item as do',
    async (_case, release, message) => {
      const box = await setup()
      await box.project.write(
        'store/work/ex/ex.summit/20-beta.change.md',
        markdown(
          { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T00:30:00Z' },
          `# Beta\n\n## 4. Steps\n\n1. [ ] **Build it.** **Defer:** Ferris · ${release}\n`
        )
      )
      const result = await banner(box, 'ex.summit --short')
      expect(result.exitCode).toBe(0)
      expectOneClauseWarning(result.stderr, '20-beta.change.md: Build it', message)
      expect(result.stdout).toContain('\n🤖 1 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked\n')
      expect(result.stdout).toContain('\n- 🤖 do · Build it · Ward · at 00:30\n')
    }
  )

  test('counts records to accept last in Project work, only where one or more await the owner', async () => {
    const box = await setup({ 'ki-level': 'project', 'ki-records': '\n  - EX-001\n  - EX-004\n  - EX-009' })
    await box.project.write(
      'principal/docs/roadmap/items/EX-004-review.md',
      record(4, ['ki-horizon: now', 'ki-status: awaiting-review'])
    )
    await box.project.write(
      'principal/docs/roadmap/items/EX-005-other.md',
      record(5, ['ki-horizon: now', 'ki-status: awaiting-review'])
    )
    const counts = '🤖 0 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked'
    expect((await banner(box, 'ex.summit --short')).stdout).toContain(`\n${counts} · 📥 1 to accept\n`)
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-records': '\n  - EX-004' }))
    expect((await banner(box, 'ex.summit --short')).stdout).toContain(`\n${counts}\n`)
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-level': 'project' }))
    expect((await banner(box, 'ex.summit --short')).stdout).toContain(`\n${counts}\n`)
    await box.project.write(
      'store/work/ex/ex.summit/_index.md',
      entry({ 'ki-level': 'project', 'ki-repositories': '[]', 'ki-records': '\n  - EX-004' })
    )
    expect((await banner(box, 'ex.summit --short')).stdout).toContain(`\n${counts}\n`)
    await box.project.write(
      'store/work/ex/ex.summit/_index.md',
      entry({ 'ki-level': 'project', 'ki-records': 'EX-004' })
    )
    const refused = await banner(box, 'ex.summit --short')
    expect(refused.exitCode).toBe(1)
    expect(refused.stderr).toContain('_index.md: ki-records must be a list of record ids')
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-level': 'project', 'ki-records': '[4]' }))
    expect((await banner(box, 'ex.summit --short')).stderr).toContain('ki-records must be a list of record ids')
  })

  test('takes the live counts, items, heading-for line and meetings from the session, in the standard’s order', async () => {
    const box = await setup()
    const result = await box.run(
      [
        'ki',
        'work',
        'banner',
        'ex.summit',
        '--short',
        '--do',
        'work-model · run/work-model · at 03:20',
        '--do',
        'review · run/review · at 03:30',
        '--defer',
        'review · Ferris · until 4 December',
        '--defer',
        'LATER · owner · after Beta (20)',
        '--stuck',
        'work-model stuck · run/work-model · at 03:25',
        '--item',
        '🪟 until 08:00 · stop wake',
        '--item',
        '⛔ package commit · repo/ki-cairn-store · at 02:40',
        '--item',
        '👤 do · WORK-HOME · owner · at 02:58',
        '--item',
        '🅿️ a tangent · owner · at 01:10',
        '--item',
        '👤 defer · SOONER · owner · until 3 December',
        '--item',
        '⏳ an old queued run · run/old · at 03:00',
        '--item',
        '🤖 tools fix · work/ex.tools · at 03:05',
        '--heading-for',
        'draining → 👤 Handoff to supervisor',
        '--meeting',
        'ex.summit.call',
        '--meeting',
        'other.room'
      ],
      { now }
    )
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toBe(
      [
        '### 🤖 With worker · at 01:00 GMT',
        '',
        '🤖 2 do · 1 defer · 👤 5 do · 2 defer · ⛔ 2 blocked',
        '',
        '- 🤖 do · review · run/review · at 03:30',
        '- 🤖 tools fix · work/ex.tools · at 03:05',
        '- 🤖 defer · review · Ferris · until 4 December',
        '- 👤 do · WORK-HOME · owner · at 02:58',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 2 more in the change documents · owner',
        '- 👤 defer · LATER · owner · after Beta (20)',
        '- 👤 defer · SOONER · owner · until 3 December',
        '- ⛔ work-model stuck · run/work-model · at 03:25',
        '- ⛔ package commit · repo/ki-cairn-store · at 02:40',
        '- 🪟 until 08:00 · stop wake',
        '- ⏳ an old queued run · run/old · at 03:00',
        '',
        '↪️ draining → 👤 Handoff to supervisor',
        '',
        '🤝 in ex.summit.call, other.room · with Quire, ex.tools@reviewer',
        '',
        'Ward (🏛️ 🔑 ex.summit)',
        ''
      ].join('\n')
    )
  })

  test.each([
    [{ 'ki-state': 'with-supervisor' }, '### 👤 With supervisor · at 01:00 GMT', 'WITH YOU'],
    [{ 'ki-state': 'handoff-to-worker' }, '### 👤 → 🤖 Handoff to worker · at 01:00 GMT', 'ALL CLEAR'],
    [{ 'ki-state': 'handoff-to-supervisor' }, '### 🤖 → 👤 Handoff to supervisor · at 01:00 GMT', 'WITH YOU'],
    [
      { 'ki-state': 'handoff-to-supervisor', 'ki-blocking': 'true' },
      '### 🤖 → 👤 Handoff to supervisor · blocked · at 01:00 GMT',
      'WITH YOU'
    ],
    [
      { 'ki-state': 'handoff', 'ki-target': 'run/review' },
      '### → 🎯 Handoff to run/review · at 01:00 GMT',
      'ALL CLEAR'
    ],
    [{}, '### 🤖 With worker · at 01:00 GMT', 'ALL CLEAR']
  ])('heads %o with the state’s own heading and the do and defer counts', async (fields, heading, scroll) => {
    const box = await setup(fields)
    await box.project.write('store/work/ex/ex.summit/10-alpha.change.md', change('2026-11-18T22:00:00Z', []))
    await box.project.write('store/work/ex/ex.summit/sub/10-sub.change.md', change('2026-11-17T10:00:00Z', []))
    const result = await box.run(
      ['ki', 'work', 'banner', 'ex.summit', '--host', 'sol', '--do', 'x · run/x · at 01:00'],
      {
        now
      }
    )
    expect(result.exitCode).toBe(0)
    const lines = result.stdout.split('\n')
    const host = `SOL  ·  ${scroll}`
    const left = Math.floor((54 - host.length) / 2)
    expect(lines[6]).toBe(scrollLine(`${' '.repeat(left)}${host}${' '.repeat(54 - host.length - left)}`))
    expect(lines[8]).toContain('nothing waiting on you  ·  1 running')
    expect(lines[14]).toBe(heading)
    expect(lines[16]).toBe('🤖 1 do · 0 defer · 👤 0 do · 0 defer · ⛔ 0 blocked')
    expect(result.stdout).toContain('\n\n- 🤖 do · x · run/x · at 01:00\n')
  })

  test('reads a retired on-hold package as With worker, warning of its state and its ki-hold, never refusing it', async () => {
    const box = await setup({
      'ki-state': 'on-hold',
      'ki-hold': '\n  reason: more-expected\n  set_by: worker',
      'ki-since': '2026-11-18T23:58:00Z'
    })
    const retired = await banner(box, 'ex.summit --host sol')
    expect(retired.exitCode).toBe(0)
    expect(retired.stdout).toContain(scrollLine(`${' '.repeat(19)}SOL  ·  WITH YOU${' '.repeat(19)}`))
    expect(retired.stdout).toContain('### 🤖 With worker · at yesterday 23:58 GMT\n\n🤖 0 do · 0 defer · 👤 4 do')
    expect(retired.stdout).not.toMatch(/On hold|Snoozing|⏸️|💤/)
    expect(retired.stderr).toContain(
      'ex.summit/_index.md: ki-state on-hold is retired, as nothing is set aside: read as with-worker'
    )
    expect(retired.stderr).toContain('ex.summit/_index.md: ki-hold is retired along with the on-hold state')
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-state': 'on-hold' }))
    const bare = await banner(box, 'ex.summit --short')
    expect(bare.exitCode).toBe(0)
    expect(bare.stdout).toMatch(/^### 🤖 With worker · at 01:00 GMT\n/)
    expect(bare.stderr).not.toContain('ki-hold is retired')
  })

  test('closes a Finished package with its label and no counts line', async () => {
    const box = await setup({ 'ki-state': 'finished', 'ki-label': 'Example summit' })
    const result = await banner(box, 'ex.summit --host sol')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(scrollLine(`${' '.repeat(19)}SOL  ·  FINISHED${' '.repeat(19)}`))
    expect(result.stdout).toContain(scrollLine(`${' '.repeat(9)}4 waiting on you  ·  nothing running${' '.repeat(9)}`))
    expect(result.stdout.split('\n').slice(13, 18)).toEqual([
      '',
      '### 🏁 Finished · Example summit closed at 01:00 GMT',
      '',
      '🗺️ roadmap (principal) · 3 records · 2 open · 1 done awaiting prune · 2 ideas',
      ''
    ])
    const unlabelled = await setup({ 'ki-state': 'finished', 'ki-label': "''" })
    expect((await banner(unlabelled, 'ex.summit --short')).stdout).toMatch(/^### 🏁 Finished · ex.summit closed at/)
  })

  test('writes the thread line bare for an unnamed seat and as 🧵 for a seat with no role', async () => {
    const box = await setup({ 'ki-workers': '\n  - ~\n  - id: actor:ward\n    role: governor\n    status: retired' })
    expect((await banner(box, 'ex.summit --short')).stdout).toMatch(/\n\n🏛️ 🔑 ex\.summit\n$/)
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-workers': '\n  - role: governor' }))
    expect((await banner(box, 'ex.summit --short')).stdout).toMatch(/\n\n🏛️ 🔑 ex\.summit\n$/)
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-workers': undefined }))
    expect((await banner(box, 'ex.summit --short')).stdout).toMatch(/\n\n🏛️ 🔑 ex\.summit\n$/)
    await box.project.write(
      'store/work/ex/ex.summit/_index.md',
      entry({ 'ki-workers': '\n  - id: actor:nobody\n    role: governor' })
    )
    expect((await banner(box, 'ex.summit --short')).stdout).toMatch(/\n\n🏛️ 🔑 ex\.summit\n$/)
    await box.project.write('store/roster/actors/ward/_index.md', markdown({ 'ki-name': "' '" }, '# Ward\n'))
    await box.project.write('store/work/ex/ex.summit/_index.md', entry())
    expect((await banner(box, 'ex.summit --short')).stdout).toMatch(/\n\n🏛️ 🔑 ex\.summit\n$/)
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-role': undefined }))
    expect((await banner(box, 'ex.summit --short')).stdout).toMatch(/\n\n🧵 ex\.summit\n$/)
  })

  test('homes a package folder in the registered repository with the longest matching path', async () => {
    const box = await setup({ 'ki-repositories': undefined, 'ki-workers': undefined })
    await box.project.write('store/.ki.toml', declaration(false))
    await box.project.write('store/work/.ki.toml', declaration(false))
    await box.state.write(
      'ki/registry.toml',
      [
        'schema = 1',
        '',
        '[repositories."outer"]',
        'repository = "https://github.com/example/outer"',
        `path = ${JSON.stringify(`${box.project.path}/store`)}`,
        '',
        '[repositories."inner"]',
        'repository = "https://github.com/example/inner"',
        `path = ${JSON.stringify(`${box.project.path}/store/work`)}`,
        ''
      ].join('\n')
    )
    const result = await banner(box, 'ex.summit --no-art')
    expect(result.stderr).toBe('')
    expect(result.stdout).toContain('🗺️ roadmap')
  })

  test('writes 🗺️ roadmap · none where no package repository has a roadmap', async () => {
    const box = await setup({ 'ki-repositories': '[]', 'ki-workers': undefined })
    expect((await banner(box, 'ex.summit --no-art')).stdout).toContain(
      '🗺️ roadmap · none\n\n📦 package · changes 3 · open 4 · held 2 items · meetings 1'
    )
    await box.project.write('plain/.ki.toml', declaration(false))
    await box.project.write('bare/.ki.toml', declaration(true))
    await registry(box, ['principal', 'plain', 'bare'])
    await box.project.write(
      'store/work/ex/ex.summit/_index.md',
      entry({ 'ki-repositories': '\n  - ex/plain\n  - ex/bare' })
    )
    expect((await banner(box, 'ex.summit --no-art')).stdout).toContain('🗺️ roadmap · none\n')
    await box.project.write(
      'store/work/ex/ex.summit/_index.md',
      entry({ 'ki-repositories': '\n  - ex/plain\n  - ex/principal', 'ki-label': 'Example' })
    )
    await box.project.write(
      'principal/docs/roadmap/items/EX-002-idea.md',
      record(2, ['ki-horizon: next', 'ki-status: ready'])
    )
    await box.project.write(
      'principal/docs/roadmap/items/EX-003-done.md',
      record(3, ['ki-horizon: next', 'ki-status: ready'])
    )
    expect((await banner(box, 'ex.summit --no-art')).stdout).toContain(
      '🗺️ roadmap (ex) · 3 records · 3 open · 0 done awaiting prune · 2 ideas\n'
    )
    await box.project.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-repositories': undefined }))
    expect((await banner(box, 'ex.summit --no-art')).stdout).toContain('🗺️ roadmap · none\n')
  })

  test('counts the ideas in the territory Capital’s Harbour area, never records, and triage records as open', async () => {
    const box = await setup({ 'ki-repositories': '\n  - tmx/tmx-principal\n  - tmx/tmx-agent-backpack' })
    await box.project.write('tmx-principal/.ki.toml', declaration(true, 'tmx-principal', 'tmx-principal'))
    await box.project.write('tmx-principal/docs/roadmap/items/_index.md', '# Items\n')
    await harbour(box, 'tmx-principal', ['a', 'b', 'c', 'd', 'e', 'f'])
    await box.project.write('tmx-agent-backpack/.ki.toml', declaration(true, 'tmx-agent-backpack', 'tmx-principal'))
    await registry(box, ['principal', 'tmx-principal', 'tmx-agent-backpack'])
    const line = async () =>
      (await banner(box, 'ex.summit --no-art')).stdout.split('\n').find((text) => text.startsWith('🗺️'))
    expect(await line()).toBe('🗺️ roadmap (ex) · 0 records · 0 open · 0 done awaiting prune · 6 ideas')
    await box.project.write('tmx-agent-backpack/docs/roadmap/items/EX-001-triage.md', record(1, ['ki-status: triage']))
    await box.project.write(
      'store/work/ex/ex.summit/_index.md',
      entry({ 'ki-repositories': '\n  - tmx/tmx-agent-backpack' })
    )
    expect(await line()).toBe('🗺️ roadmap (tmx-agent-backpack) · 1 record · 1 open · 0 done awaiting prune · 6 ideas')
    await registry(box, ['principal', 'tmx-agent-backpack'])
    expect(await line()).toBe('🗺️ roadmap (tmx-agent-backpack) · 1 record · 1 open · 0 done awaiting prune · 0 ideas')
    await harbour(box, 'tmx-principal', [])
    await box.project.write('tmx-principal/+/_HARBOUR/only.md', '# Only\n')
    await registry(box, ['principal', 'tmx-principal', 'tmx-agent-backpack'])
    expect(await line()).toBe('🗺️ roadmap (tmx-agent-backpack) · 1 record · 1 open · 0 done awaiting prune · 7 ideas')
    await box.project.write('tmx-agent-backpack/.ki.toml', declaration(true, 'tmx-agent-backpack', 'other-capital'))
    expect(await line()).toBe('🗺️ roadmap (tmx-agent-backpack) · 1 record · 1 open · 0 done awaiting prune · 0 ideas')
    await box.project.write(
      'tmx-agent-backpack/.ki.toml',
      declaration(true, 'tmx-agent-backpack', 'tmx-agent-backpack')
    )
    expect(await line()).toBe('🗺️ roadmap (tmx-agent-backpack) · 1 record · 1 open · 0 done awaiting prune · 0 ideas')
  })

  test('labels the roadmap line by the one repository counted, or by the territory folder where it sums several', async () => {
    const box = await setup()
    const line = async (prefix: string) =>
      (await banner(box, 'ex.summit --no-art')).stdout.split('\n').find((text) => text.startsWith(prefix))
    expect(await line('🗺️')).toBe('🗺️ roadmap (principal) · 3 records · 2 open · 1 done awaiting prune · 2 ideas')
    await box.project.write('other/.ki.toml', declaration(true, 'other', 'principal'))
    await box.project.write(
      'other/docs/roadmap/items/EX-004-other.md',
      record(4, ['ki-horizon: next', 'ki-status: ready'])
    )
    await registry(box, ['principal', 'other'])
    await box.project.write(
      'store/work/ex/ex.summit/_index.md',
      entry({ 'ki-repositories': '\n  - ex/principal\n  - ex/other' })
    )
    expect(await line('🗺️')).toBe('🗺️ roadmap (ex) · 4 records · 3 open · 1 done awaiting prune · 2 ideas')
  })

  test('counts the repository homing the package, labelled by it, where ki-repositories lists none', async () => {
    const box = await setup({ 'ki-repositories': undefined })
    await box.project.write('store/.ki.toml', declaration(true))
    await box.project.write(
      'store/docs/roadmap/items/EX-001-home.md',
      record(1, ['ki-horizon: next', 'ki-status: ready'])
    )
    await registry(box, ['principal', 'store'])
    expect((await banner(box, 'ex.summit --no-art')).stdout).toContain(
      '🗺️ roadmap (store) · 1 record · 1 open · 0 done awaiting prune · 0 ideas\n'
    )
  })

  test('names what the package holds on the package line: records, steps, changes and other items, or none', async () => {
    const box = await setup()
    const line = async (held: readonly string[]) => {
      await box.project.write('store/work/ex/ex.summit/_index.md', entry({}, held))
      return (await banner(box, 'ex.summit --no-art')).stdout.split('\n').find((text) => text.startsWith('📦'))
    }
    expect(await line([])).toBe('📦 package · changes 3 · open 4 · held none · meetings 2')
    expect(await line(['**SIERRA-ACCESS,** held as EX-PRINCIPAL-GOV-005 on the roadmap.'])).toBe(
      '📦 package · changes 3 · open 4 · held 1 record · meetings 2'
    )
    expect(
      await line([
        '**One:** EX-PRINCIPAL-GOV-005, in principal.',
        '**Two:** EX-PRINCIPAL-GOV-006, in principal.',
        'Step 23 Estate stocktake (24), held until the migration is done.'
      ])
    ).toBe('📦 package · changes 3 · open 4 · held 2 records, 1 step · meetings 2')
    expect(await line(['[Two (10)](10-two.change.md) waits.', '**STANDING-HOLD:** nothing moves.'])).toBe(
      '📦 package · changes 3 · open 4 · held 1 change, 1 item · meetings 2'
    )
  })

  test('finds the package and its store from the working directory when none is named', async () => {
    const box = await setup()
    box.setEnv({ MCP_CAIRN_STORE: undefined })
    await box.project.write('store/work/ex/ex.summit/sub/deep/_index.md', markdown({ title: 'not a package' }, '#\n'))
    await box.project.write(
      'store/work/ex/ex.summit/sub/20-plain.change.md',
      markdown({ 'ki-revised': '2026-11-17T10:00:00Z' }, '# No open section\n')
    )
    box.cd('store/work/ex/ex.summit/sub/deep')
    const sub = await banner(box, '--short')
    expect(sub.stderr).toBe('')
    expect(sub.stdout).toMatch(/^### 🤖 With worker/)
    box.cd('../../notes')
    expect((await banner(box, '--short')).stdout).toMatch(/\n\nWard \(🏛️ 🔑 ex\.summit\)\n$/)
  })

  test('reads a sub-package by its + id, and the store from --store, MCP_CAIRN_STORE or the rig’s Cairn configuration', async () => {
    const box = await setup()
    await box.project.write(
      'store/work/ex/ex.summit/sub/_index.md',
      entry({ 'ki-id': 'ex.summit+sub', 'ki-state': 'with-supervisor', 'ki-role': undefined })
    )
    expect((await banner(box, 'ex.summit+sub --short')).stdout).toMatch(
      /^### 👤 With supervisor[\s\S]*\n🧵 ex\.summit\+sub\n$/
    )
    box.setEnv({ MCP_CAIRN_STORE: '' })
    await box.config.write('cairn/config.toml', '[rig]\nname = "terra"\n\n[store]\npath = "~/store"\n')
    const missingStore = await banner(box, 'ex.summit')
    expect(missingStore.exitCode).toBe(1)
    expect(missingStore.stderr).toMatch(/no work package ex\.summit in \S*\/home\/store\/work\n/)
    await box.home.write('store/work/ex/ex.summit/_index.md', entry({ 'ki-repositories': '[]', 'ki-role': undefined }))
    const configured = await banner(box, 'ex.summit')
    expect(configured.exitCode).toBe(0)
    expect(configured.stdout).toContain(scrollLine(`${' '.repeat(17)}TERRA  ·  ALL CLEAR${' '.repeat(18)}`))
    const given = await banner(box, `ex.summit --store ${box.project.path}/store --host sol`)
    expect(given.stdout).toContain('SOL  ·  WITH YOU')
    await box.config.write('cairn/config.toml', '[rig]\nname = 7\n')
    const none = await banner(box, 'ex.summit')
    expect(none.exitCode).toBe(1)
    expect(none.stderr).toContain('no Cairn store: pass --store <dir>, set MCP_CAIRN_STORE')
    box.setEnv({ XDG_CONFIG_HOME: undefined })
    await box.home.write('.config/cairn/config.toml', '[store]\npath = "~"\n')
    expect((await banner(box, 'ex.summit')).stderr).toMatch(/no work package ex\.summit in \S*\/home\/work\n/)
  })

  test('reads the local time zone from TZ, or the host’s own without it', async () => {
    const box = await setup()
    box.setEnv({ TZ: 'America/New_York' })
    expect((await banner(box, 'ex.summit --short')).stdout).toMatch(/^### 🤖 With worker · at 20:00 GMT-5\n/)
    box.setEnv({ TZ: undefined })
    expect((await banner(box, 'ex.summit --short')).exitCode).toBe(0)
  })

  test.each([
    ['ex.summit --short --blocked two', 'a live count must be a whole number, zero or more, not two', 2],
    ['ex.summit --short --defer 1', '--defer takes <what> · <holder> · <release>, as', 2],
    ['ex.summit --short --stuck 1', '--stuck takes <what> stuck · <holder> · at <time>, as', 2],
    ['ex.summit --short --do two', 'a run must read <what> · run/<name> · at <time>', 2],
    ['ex.summit --short --full', "option '--full' cannot be used with option '--short'", 2],
    ['ex.summit --short --heading-for x', '', 0],
    ['ex.summit --host a-very-long-host-name-for-a-scroll-line-that-cannot-fit', "over the scroll's 54", 1],
    ['ex.missing', 'no work package ex.missing in', 1],
    ['ex.summit+absent', 'no work package ex.summit+absent in', 1]
  ])('refuses %s', async (arguments_, message, code) => {
    const box = await setup()
    const result = await banner(box, arguments_)
    expect(result.exitCode).toBe(code)
    expect(result.stderr).toContain(message)
  })

  test('caps each pile strictly at three, the session’s own first, the rest line counting the session’s too', async () => {
    const box = await setup()
    const runs = ['a', 'b', 'c', 'd'].flatMap((name) => [
      '--do',
      `${name} · run/${name} · at 03:0${name.charCodeAt(0) - 97}`
    ])
    const result = await box.run(
      ['ki', 'work', 'banner', 'ex.summit', '--short', ...runs, '--item', '🤖 tools fix · work/ex.tools · at 03:05'],
      {
        now
      }
    )
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(
      [
        '🤖 5 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked',
        '',
        '- 🤖 do · a · run/a · at 03:00',
        '- 🤖 do · b · run/b · at 03:01',
        '- 🤖 do · c · run/c · at 03:02',
        '- 🤖 2 more in the change documents · run/d, work/ex.tools',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00'
      ].join('\n')
    )
    const bare = await box.run(
      [
        'ki',
        'work',
        'banner',
        'ex.summit',
        '--short',
        ...runs.slice(0, 6),
        '--item',
        '🤖',
        '--item',
        '🤖 x',
        '--item',
        '🤖 do'
      ],
      { now }
    )
    expect(bare.stdout).toContain('\n🤖 6 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked\n')
    expect(bare.stdout).toContain('\n- 🤖 3 more in the change documents\n')
  })

  test('counts the session’s --do, --defer, --stuck and --item lines in the piles that list them, the scroll too', async () => {
    const box = await setup()
    const result = await box.run(
      [
        'ki',
        'work',
        'banner',
        'ex.summit',
        '--host',
        'sol',
        '--do',
        'work-model · run/work-model · at 03:20',
        '--defer',
        'review · Ferris · until 4 December',
        '--defer',
        'LATER · owner · after Beta (20)',
        '--stuck',
        'old-run stuck · run/old-run · at 03:25',
        '--item',
        '👤 do · WORK-HOME · owner · at 02:58',
        '--item',
        '🤖 do · tidy · run/tidy · at 03:10',
        '--item',
        '🅿️ a tangent · owner · at 01:10'
      ],
      { now }
    )
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(scrollLine(`${' '.repeat(12)}5 waiting on you  ·  2 running${' '.repeat(12)}`))
    expect(result.stdout).toContain('\n🤖 2 do · 1 defer · 👤 5 do · 1 defer · ⛔ 1 blocked\n')
    expect(result.stdout).toContain(`\n${tally(result.stdout)}\n`)
    expect(result.stdout).toContain(
      [
        '- 🤖 do · work-model · run/work-model · at 03:20',
        '- 🤖 do · tidy · run/tidy · at 03:10',
        '- 🤖 defer · review · Ferris · until 4 December',
        '- 👤 do · WORK-HOME · owner · at 02:58',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 2 more in the change documents · owner',
        '- 👤 defer · LATER · owner · after Beta (20)',
        '- ⛔ old-run stuck · run/old-run · at 03:25'
      ].join('\n')
    )
  })

  test('counts and lists once a session line repeating a file question or step, but not a near match', async () => {
    const box = await setup()
    await box.project.write(
      'store/work/ex/ex.summit/30-gamma.change.md',
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-11-19T02:00:00Z' },
        [
          '# Gamma',
          '',
          '## 5. Steps',
          '',
          '1. [ ] **Land the reader:** fast-forward main.',
          "2. [ ] **Wait for rumdl** **Blocked:** Gilder · since 2026-11-18 16:30 UTC · on rumdl's release",
          '3. [ ] Tidy, with no lead.',
          ''
        ].join('\n')
      )
    )
    const result = await box.run(
      [
        'ki',
        'work',
        'banner',
        'ex.summit',
        '--host',
        'sol',
        '--do',
        'LAND THE READER · run/land · at 03:00',
        '--do',
        '30-Gamma Step 3   · run/tidy · at 03:01',
        '--do',
        'Land the readers · run/near · at 03:02',
        '--defer',
        'alpha-one · owner · until 4 December',
        '--defer',
        'ALPHA · owner · until 4 December',
        '--stuck',
        'wait for rumdl stuck · Gilder · at 03:10',
        '--stuck',
        'Wait for rumdl 0.3.6 stuck · Gilder · at 03:11',
        '--item',
        '🅿️ something · owner · at 01:10',
        '--item',
        '👤 do · sub-q · owner · at 02:58',
        '--item',
        '👤 do · SUB-Q2 · owner · at 02:59',
        '--item',
        '⛔ Land the reader · Ward · at 03:12'
      ],
      { now }
    )
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(scrollLine(`${' '.repeat(12)}5 waiting on you  ·  1 running${' '.repeat(12)}`))
    expect(result.stdout).toContain(
      [
        '🤖 3 do · 0 defer · 👤 5 do · 1 defer · ⛔ 2 blocked',
        '',
        '🗺️ roadmap (principal) · 3 records · 2 open · 1 done awaiting prune · 2 ideas',
        '',
        '📦 package · changes 4 · open 4 · held 2 items · meetings 2',
        '',
        '- 🤖 do · Land the readers · run/near · at 03:02',
        '- 🤖 do · Land the reader · Ward · at 02:00',
        '- 🤖 do · 30-gamma step 3 · Ward · at 02:00',
        '- 👤 do · SUB-Q2 · owner · at 02:59',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 do · ALPHA-ONE · owner · at yesterday 22:00',
        '- 👤 2 more in the change documents · owner',
        '- 👤 defer · ALPHA · owner · until 4 December',
        '- ⛔ Wait for rumdl · Gilder · at 18 November 16:30',
        '- ⛔ Wait for rumdl 0.3.6 stuck · Gilder · at 03:11',
        ''
      ].join('\n')
    )
    expect(result.stdout).toContain(`\n${tally(result.stdout)}\n`)
  })

  test('reproduces the standard’s worked With worker banner, 7 do, a stuck run then counting under ⛔ alone', async () => {
    const box = await sandbox()
    box.setEnv({ ...LONDON, MCP_CAIRN_STORE: `${box.project.path}/store` })
    const work = 'store/work/ki/ki.ways-of-working'
    await box.project.write(
      `${work}/_index.md`,
      entry({
        'ki-id': 'ki.ways-of-working',
        'ki-role': 'wayfarer',
        'ki-repositories': '\n  - example/ways',
        'ki-since': '2026-06-10T22:41:00Z',
        'ki-workers': '\n  - id: actor:Kitteth\n    role: wayfarer\n    status: active'
      })
    )
    await box.project.write(
      `${work}/10-routes.change.md`,
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-06-10T20:30:00Z' },
        [
          '# Routes',
          '',
          '## 5. Steps',
          '',
          '1. [ ] **Name the work routes**',
          '2. [ ] **Route two**',
          '3. [ ] **Route three**',
          '4. [ ] **Route four**',
          '5. [ ] **Route five**',
          '6. [ ] **Bump rumdl to 0.3.5** **Defer:** Kitteth · until 2026-12-04',
          "7. [ ] **Name the store's owner** **Blocked:** Kitteth · since 2026-06-10 21:40 UTC · on the roster",
          ''
        ].join('\n')
      )
    )
    await box.project.write(
      `${work}/20-work-model.change.md`,
      markdown(
        { 'ki-document-type': 'change@e11cee07f', 'ki-revised': '2026-06-10T21:58:00Z' },
        [
          '# Work model',
          '',
          '## 7. Open',
          '',
          '### 7.1 Questions',
          '',
          '1. **WORK-HOME:** where the work lives.',
          '2. **WORK-ROUTES:** the routes. **Defer:** owner · after [Work model (20)](20-work-model.change.md)',
          ''
        ].join('\n')
      )
    )
    await box.project.write(`${work}/30-later.change.md`, change(undefined, [], false))
    await box.project.write('store/roster/roles/wayfarer/_index.md', markdown({ 'ki-glyph': '⚒️' }, '# Wayfarer\n'))
    await box.project.write('ways/.ki.toml', declaration(true, 'ways', 'ways'))
    await harbour(box, 'ways', ['one-idea'])
    for (const [number, status] of [
      [1, 'draft'],
      [2, 'draft'],
      [3, 'ready'],
      [4, 'triage'],
      [5, 'done']
    ] as const)
      await box.project.write(
        `ways/docs/roadmap/items/EX-00${number}-record.md`,
        record(number, [...(status === 'triage' ? [] : ['ki-horizon: now']), `ki-status: ${status}`])
      )
    await registry(box, ['ways'])
    const worked = (extra: readonly string[]) =>
      box.run(
        [
          'ki',
          'work',
          'banner',
          'ki.ways-of-working',
          '--no-art',
          '--do',
          'work-model · run/work-model · at 23:20',
          '--do',
          'tools-burndown fix · run/tools-burndown · at 23:05',
          ...extra
        ],
        { now: () => Date.parse('2026-06-10T22:41:00Z') }
      )
    const result = await worked([])
    expect(result.stderr).toBe('')
    expect(result.stdout).toBe(
      [
        '### 🤖 With worker · at 23:41 BST',
        '',
        '🤖 7 do · 1 defer · 👤 1 do · 1 defer · ⛔ 1 blocked',
        '',
        '🗺️ roadmap (ways) · 5 records · 4 open · 1 done awaiting prune · 1 idea',
        '',
        '📦 package · changes 3 · open 2 · held none · meetings 0',
        '',
        '- 🤖 do · work-model · run/work-model · at 23:20',
        '- 🤖 do · tools-burndown fix · run/tools-burndown · at 23:05',
        '- 🤖 do · Name the work routes · Kitteth · at 21:30',
        '- 🤖 4 more in the change documents · Kitteth',
        '- 🤖 defer · Bump rumdl to 0.3.5 · Kitteth · until 4 December',
        '- 👤 do · WORK-HOME · owner · at 22:58',
        '- 👤 defer · WORK-ROUTES · owner · after Work model (20)',
        "- ⛔ Name the store's owner · Kitteth · at 22:40",
        '',
        '⚒️ 🔑 ki.ways-of-working',
        ''
      ].join('\n')
    )
    const stuck = await worked(['--stuck', 'Work-Model stuck · run/work-model · at 23:30'])
    expect(stuck.stdout).toContain(
      [
        '🤖 6 do · 1 defer · 👤 1 do · 1 defer · ⛔ 2 blocked',
        '',
        '🗺️ roadmap (ways) · 5 records · 4 open · 1 done awaiting prune · 1 idea',
        '',
        '📦 package · changes 3 · open 2 · held none · meetings 0',
        '',
        '- 🤖 do · tools-burndown fix · run/tools-burndown · at 23:05',
        '- 🤖 do · Name the work routes · Kitteth · at 21:30',
        '- 🤖 do · Route two · Kitteth · at 21:30',
        '- 🤖 3 more in the change documents · Kitteth',
        '- 🤖 defer · Bump rumdl to 0.3.5 · Kitteth · until 4 December',
        '- 👤 do · WORK-HOME · owner · at 22:58',
        '- 👤 defer · WORK-ROUTES · owner · after Work model (20)',
        "- ⛔ Name the store's owner · Kitteth · at 22:40",
        '- ⛔ Work-Model stuck · run/work-model · at 23:30',
        ''
      ].join('\n')
    )
    expect(stuck.stdout).toContain(`\n${tally(stuck.stdout)}\n`)
    const owner = await worked([
      '--item',
      '👤 do · WORK-NOTE · owner · at 23:00',
      '--item',
      '⛔ work-note stuck · owner · at 23:10'
    ])
    expect(owner.stdout).toContain('\n🤖 7 do · 1 defer · 👤 1 do · 1 defer · ⛔ 2 blocked\n')
    expect(owner.stdout).not.toContain('WORK-NOTE')
  })

  test('keeps each count equal to its capped pile’s lines and rest line, the rest line counting every hidden item', async () => {
    const box = await setup()
    const runs = ['a', 'b', 'c', 'd', 'e'].flatMap((name) => ['--do', `${name} · run/${name} · at 03:00`])
    const deferred = ['A', 'B', 'C', 'D'].flatMap((name) => [
      '--defer',
      `${name} · Gilder · until 4 December`,
      '--defer',
      `O-${name} · owner · until 4 December`
    ])
    const result = await box.run(
      [
        'ki',
        'work',
        'banner',
        'ex.summit',
        '--short',
        ...runs,
        ...deferred,
        '--item',
        '👤 do · WORK-HOME · owner · at 02:58',
        '--item',
        '👤 do · ALPHA-ONE · owner · at 02:59'
      ],
      { now }
    )
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('\n🤖 5 do · 4 defer · 👤 5 do · 4 defer · ⛔ 0 blocked\n')
    expect(result.stdout).toContain(`\n${tally(result.stdout)}\n`)
    expect(result.stdout).toContain('\n- 🤖 2 more in the change documents · run/d, run/e\n')
    expect(result.stdout).toContain('\n- 🤖 1 more in the change documents · Gilder\n')
    expect(result.stdout).toContain('\n- 👤 2 more in the change documents · owner\n')
    expect(result.stdout).toContain('\n- 👤 1 more in the change documents · owner\n')
    expect(result.stdout.match(/- 👤 do · ALPHA-ONE /gu)).toHaveLength(1)
  })

  test('leads the owner’s do with the tags the reply shows, in their order and under the cap, skipping a stale tag with a warning', async () => {
    const box = await setup()
    const asked = await box.run(
      [
        'ki',
        'work',
        'banner',
        'ex.summit',
        '--short',
        '--ask',
        '10-alpha question 5',
        '--ask',
        'MENTION-TAG',
        '--ask',
        'MENTION-TAG'
      ],
      { now }
    )
    expect(asked.exitCode).toBe(0)
    expect(asked.stdout).toContain(
      [
        '- 👤 do · 10-alpha question 5 · owner · at yesterday 22:00',
        '- 👤 do · MENTION-TAG · owner · at yesterday 22:00',
        '- 👤 do · SUB-Q · owner · at Tuesday 17 November 10:00',
        '- 👤 1 more in the change documents · owner'
      ].join('\n')
    )
    const stale = await box.run(
      [
        'ki',
        'work',
        'banner',
        'ex.summit',
        '--short',
        '--ask',
        'SOMETHING',
        '--ask',
        'NO-SUCH',
        '--ask',
        'SOMETHING',
        '--ask',
        'MENTION-TAG'
      ],
      { now }
    )
    expect(stale.exitCode).toBe(0)
    expect(stale.stderr).toBe(
      [
        'ki: warning: --ask SOMETHING is skipped, as no open question in ex.summit has that tag',
        'ki: warning: --ask NO-SUCH is skipped, as no open question in ex.summit has that tag',
        ''
      ].join('\n')
    )
    expect(stale.stdout).toMatch(
      /- 👤 do · MENTION-TAG · [^\n]+\n- 👤 do · SUB-Q · [^\n]+\n- 👤 do · ALPHA-ONE · [^\n]+\n- 👤 1 more in the change documents · owner\n/
    )
  })

  test('accepts and ignores the retired --running, --queued and --blocked, each with a warning naming the new form', async () => {
    const box = await setup()
    const result = await banner(box, 'ex.summit --short --running 2 --queued 3 --blocked 4')
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe(
      [
        'ki: warning: --running is retired and ignored; pass each run as --do "<what> · run/<name> · at <time>"',
        'ki: warning: --queued is retired and ignored, as queued is no longer a view; leave it out',
        'ki: warning: --blocked is retired and ignored, as ⛔ is counted from the Blocked clauses in the change documents; pass stuck work as --stuck "<what> stuck · <holder> · at <time>"',
        ''
      ].join('\n')
    )
    expect(result.stdout).toContain('\n🤖 0 do · 0 defer · 👤 4 do · 0 defer · ⛔ 0 blocked\n')
    const help = await banner(box, '--help')
    expect(help.stdout).toContain('--do <run>')
    expect(help.stdout).toContain('--stuck <item>')
    expect(help.stdout).not.toContain('--running')
    expect(help.stdout).not.toContain('--queued')
    expect(help.stdout).not.toContain('--blocked')
  })

  test('refuses --heading-for unless the work is With worker, and the art without a host', async () => {
    const box = await setup({ 'ki-state': 'with-supervisor' })
    const heading = await banner(box, 'ex.summit --short --heading-for x')
    expect(heading.exitCode).toBe(2)
    expect(heading.stderr).toContain('--heading-for applies only while the work is With worker')
    const host = await banner(box, 'ex.summit')
    expect(host.exitCode).toBe(2)
    expect(host.stderr).toContain('no host for the art scroll')
  })

  test('names each meeting with the others there, leaving off the with part where there are none', async () => {
    const box = await setup()
    const result = await banner(box, 'ex.summit --short --meeting other.room --meeting ex.summit.call')
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(
      '\n\n🤝 in other.room · with Quire, ex.tools@reviewer, ex.summit.call\n\nWard (🏛️ 🔑 ex.summit)\n'
    )
  })

  test('refuses a meeting the store does not hold, naming it', async () => {
    const box = await setup()
    const result = await banner(box, 'ex.summit --short --meeting no.such.room')
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('no meeting no.such.room in')
  })

  test('refuses a working directory outside any package', async () => {
    const box = await setup()
    for (const [directory, step] of [
      ['store/work/ex', 'store/work/ex'],
      ['principal', '../../../principal']
    ] as const) {
      await box.project.mkdir(directory)
      box.cd(step)
      const result = await banner(box, '')
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain('is not inside a work package')
    }
  })

  test.each<[string, Fields | string, string]>([
    ['no front matter', '# ex.summit\n', '_index.md has no readable front matter'],
    ['a missing state', { 'ki-state': undefined }, '_index.md: ki-state is missing'],
    ['an unknown state', { 'ki-state': 'resting' }, 'ki-state must be one of with-worker'],
    ['an unreadable since', { 'ki-since': 'soon' }, '_index.md: ki-since is not a time: soon'],
    ['a handoff without a target', { 'ki-state': 'handoff' }, '_index.md: ki-target is missing'],
    ['a role with no role page', { 'ki-role': 'mystery' }, 'roles/mystery/_index.md: ki-glyph is missing'],
    ['repositories that are not a list', { 'ki-repositories': 'ex/principal' }, 'ki-repositories must be a list'],
    ['a repository name that is not text', { 'ki-repositories': '[7]' }, 'ki-repositories must be a list'],
    ['an unregistered repository', { 'ki-repositories': '[ex/unknown]' }, 'names ex/unknown, which is not in the local']
  ])('refuses a package with %s, naming the file and field', async (_case, fields, message) => {
    const box = await setup()
    if (typeof fields === 'string') await box.project.write('store/work/ex/ex.summit/_index.md', fields)
    else await box.project.write('store/work/ex/ex.summit/_index.md', entry({ ...fields, 'ki-id': 'ex.summit' }))
    const result = await banner(box, 'ex.summit --short')
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain(message)
  })

  test('refuses an open query whose change document has no revision, an empty role glyph and an unreadable record', async () => {
    const box = await setup()
    await box.project.write('store/work/ex/ex.summit/20-beta.change.md', change(undefined, ['**OPEN:** waiting.']))
    expect((await banner(box, 'ex.summit --short')).stderr).toContain('20-beta.change.md: ki-revised is missing')
    await box.project.write('store/work/ex/ex.summit/20-beta.change.md', change('never', ['**OPEN:** waiting.']))
    expect((await banner(box, 'ex.summit --short')).stderr).toContain('ki-revised is not a time: never')
    await box.project.write('store/work/ex/ex.summit/20-beta.change.md', change(undefined, []))
    await box.project.write('store/roster/roles/governor/_index.md', markdown({ 'ki-glyph': "''" }, '#\n'))
    expect((await banner(box, 'ex.summit --short')).stderr).toContain('governor/_index.md: ki-glyph is missing')
    await box.project.write('store/roster/roles/governor/_index.md', markdown({ 'ki-glyph': '🏛️' }, '#\n'))
    await box.project.write('principal/docs/roadmap/items/EX-004-broken.md', '---\nki-id: EX-004\n---\n')
    const fault = await banner(box, 'ex.summit --short')
    expect(fault.exitCode).toBe(1)
    expect(fault.stderr).toContain(`${box.project.path}/principal/docs/roadmap/items/EX-004-broken.md: `)
  })

  test('refuses a malformed Cairn configuration, naming it', async () => {
    const box = await setup()
    await box.config.write('cairn/config.toml', '[store\n')
    const result = await banner(box, 'ex.summit --short')
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain(`${box.config.path}/cairn/config.toml is not valid TOML`)
  })
})
