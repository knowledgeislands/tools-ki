import { readFile } from 'node:fs/promises'
import { KiError } from '../errors.ts'
import { isRecord, TOKENS_SCHEMA, type TokenData } from './model.ts'

/** Checks one value of a data file, returning what is wrong with it at its path, or nothing. */
type Check = (value: unknown, at: string) => string | undefined

const field = (at: string, key: string): string => (at ? `${at}.${key}` : key)

const firstProblem = (checks: readonly (() => string | undefined)[]): string | undefined => {
  for (const check of checks) {
    const problem = check()
    if (problem) return problem
  }
  return undefined
}

const is =
  (test: (value: unknown) => boolean, what: string): Check =>
  (value, at) =>
    test(value) ? undefined : `${at} is not ${what}`

const number = is((value) => typeof value === 'number', 'a number')
const text = is((value) => typeof value === 'string', 'a string')
const time = is((value) => typeof value === 'string' && !Number.isNaN(Date.parse(value)), 'a UTC time')
const nullable =
  (check: Check): Check =>
  (value, at) =>
    value === null ? undefined : check(value, at)
const optional =
  (check: Check): Check =>
  (value, at) =>
    value === undefined ? undefined : check(value, at)

/** An object with these fields, each checked; other fields are let be. */
const object =
  (fields: Readonly<Record<string, Check>>): Check =>
  (value, at) =>
    isRecord(value)
      ? firstProblem(
          Object.entries(fields).map(
            ([key, check]) =>
              () =>
                check(value[key], field(at, key))
          )
        )
      : `${at} is not an object`

/** An object whose every value passes the check, keyed by machine, agent, model, kind or day. */
const each =
  (check: Check): Check =>
  (value, at) =>
    isRecord(value)
      ? firstProblem(
          Object.entries(value).map(
            ([key, item]) =>
              () =>
                check(item, field(at, key))
          )
        )
      : `${at} is not an object`

const list =
  (check: Check): Check =>
  (value, at) =>
    Array.isArray(value)
      ? firstProblem(value.map((item, index) => () => check(item, `${at}[${index}]`)))
      : `${at} is not a list`

const count = object({ i: number, cc: number, cr: number, o: number, calls: number })
const block = object({ i: number, cc: number, cr: number, o: number, calls: number, w: number })
const median = nullable(number)

/**
 * The parts of `token-economics/1` (§4.7) that `merge`, `report` and `snapshot` read, with the seats, which a file may
 * leave out (§4.7's Seats). Fields this command does not read are let be, and a wake kind it does not know is read
 * under `other`.
 */
const DATA_FILE = object({
  kind: optional(text),
  taken: time,
  method: text,
  previous: optional(nullable(text)),
  window: object({ start: time, end: time }),
  weights: object({ i: number, cc: number, cr: number, o: number }),
  machines: each(object({ files: number, api_calls: number, sessions: number })),
  bots: each(
    object({
      machine: text,
      account: optional(text),
      total: block,
      models: each(block),
      kinds: each(block),
      wakes: each(object({ n: number, w: number, tok: count, noreply: number, noreply_w: number })),
      first_call: object({ n: number, cold: number, cache_write_tokens: number, ctx_median: median, weighted: number }),
      ctx_median: median,
      ctx_median_main: median,
      ctx_median_sub: median,
      ctx_p90: median,
      first_turn_ctx_median: median,
      first_turn_ctx_n: number,
      daily: each(number),
      runs: optional(
        each(each(object({ i: number, cc: number, cr: number, o: number, calls: number, w: number, n: number })))
      )
    })
  ),
  top_sessions: list(
    object({
      session: text,
      bot: text,
      machine: text,
      kind: text,
      project_class: text,
      t: count,
      w: number,
      compactions: number,
      first: time,
      last: time,
      models: each(number)
    })
  ),
  codex: each(
    object({
      files: number,
      by_model: each(block),
      sessions: list(object({ session: text, model: text, t: count, w: number }))
    })
  ),
  changes: optional(list(object({ at: text, what: text, ref: text }))),
  accounts: optional(each(object({ total: block, bots: list(text) })))
})

const WRITTEN_BY = 'pass a data file written by ki tokens collect, merge or snapshot'

/**
 * Reads a data file, stopping with an error naming it and its `schema` where that is absent or a version this
 * command does not know (§4.7), and naming the first field that is missing or of the wrong type where the file is not
 * a complete data file, rather than guessing.
 */
export const readTokenData = async (path: string): Promise<TokenData> => {
  const text = await readFile(path, 'utf8').catch((error: Error) => {
    throw new KiError(`cannot read ${path}: ${error.message}`, 1, 'check that the file exists and that you may read it')
  })
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new KiError(`${path} is not JSON`, 1, WRITTEN_BY)
  }
  const data = isRecord(value) ? value : {}
  const schema = data['schema']
  if (schema !== TOKENS_SCHEMA)
    throw new KiError(
      `${path} has ${schema === undefined ? 'no schema' : `schema ${JSON.stringify(schema)}`}; this command reads ${TOKENS_SCHEMA} only`,
      1,
      'collect it again with this ki tokens, or use a ki release that reads its format'
    )
  const problem = DATA_FILE(data, '')
  if (problem) throw new KiError(`${path} is not a complete ${TOKENS_SCHEMA} data file: ${problem}`, 1, WRITTEN_BY)
  return data as unknown as TokenData
}

/** A data file as JSON, the standard's field order kept. */
export const formatTokenData = (data: TokenData): string => `${JSON.stringify(data, null, 2)}\n`
