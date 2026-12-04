import { readFile } from 'node:fs/promises'
import { KiError } from '../errors.ts'
import { isRecord, TOKENS_SCHEMA, type TokenData } from './model.ts'

/** The fields every data file carries, whichever subcommand wrote it. */
const REQUIRED = ['window', 'weights', 'machines', 'bots', 'top_sessions', 'codex'] as const

/**
 * Reads a data file, stopping with an error naming it and its `schema` where that is absent or a version this
 * command does not know (§4.7), or where it is not a data file at all, rather than guessing.
 */
export const readTokenData = async (path: string): Promise<TokenData> => {
  const text = await readFile(path, 'utf8').catch((error: Error) => {
    throw new KiError(`cannot read ${path}: ${error.message}`)
  })
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new KiError(`${path} is not JSON`, 1, 'pass a data file written by ki tokens collect, merge or snapshot')
  }
  const data = isRecord(value) ? value : {}
  const schema = data['schema']
  if (schema !== TOKENS_SCHEMA)
    throw new KiError(
      `${path} has ${schema === undefined ? 'no schema' : `schema ${JSON.stringify(schema)}`}; this command reads ${TOKENS_SCHEMA} only`,
      1,
      'collect it again with this ki tokens, or use a ki release that reads its format'
    )
  const missing = REQUIRED.filter((field) => typeof data[field] !== 'object' || data[field] === null)
  if (missing.length)
    throw new KiError(`${path} is not a complete ${TOKENS_SCHEMA} data file: no ${missing.join(', ')}`)
  return data as unknown as TokenData
}

/** A data file as JSON, the standard's field order kept. */
export const formatTokenData = (data: TokenData): string => `${JSON.stringify(data, null, 2)}\n`
