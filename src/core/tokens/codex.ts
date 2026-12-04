import { basename, join } from 'node:path'
import { jsonLinesUnder, modifiedSince, readEntries, type Unreadable } from './logs.ts'
import {
  addCall,
  block,
  type CodexSession,
  type CodexTotals,
  count,
  emptyCount,
  inWindow,
  isRecord,
  record,
  type TokenCount,
  type TokenWindow,
  timestamp,
  weighted
} from './model.ts'

/**
 * The Codex reader: `~/.codex/sessions/**\/*.jsonl`, read for totals only. Each `token_count` event's
 * `last_token_usage` is one call, an event whose `total_token_usage` repeats the one before it is skipped, and the
 * session's model is the last its `turn_context` entries name. Codex records no cache write, so `cc` is 0 and cached
 * input is `cr` (§4.7).
 */

/** A usage total as a comparable key, or null where the event records none. */
const totalKey = (total: unknown): string | null =>
  isRecord(total) && Object.keys(total).length
    ? JSON.stringify(
        Object.keys(total)
          .sort()
          .map((key) => [key, total[key]])
      )
    : null

const readSession = async (
  path: string,
  window: TokenWindow,
  byModel: Map<string, TokenCount>,
  unreadable: Unreadable
) => {
  let model = '?'
  let previous: string | null = null
  const total = emptyCount()
  for (const entry of await readEntries(path, unreadable)) {
    const payload = record(entry['payload'])
    if (entry['type'] === 'turn_context' && payload['model']) model = String(payload['model'])
    if (entry['type'] !== 'event_msg' || payload['type'] !== 'token_count') continue
    const at = timestamp(entry)
    const info = record(payload['info'])
    const last = record(info['last_token_usage'])
    if (!Object.keys(last).length || at === null || !inWindow(window, at)) continue
    const key = totalKey(info['total_token_usage'])
    if (key !== null && key === previous) continue
    previous = key
    const cached = count(last['cached_input_tokens'])
    const usage = {
      i: Math.max(count(last['input_tokens']) - cached, 0),
      cc: 0,
      cr: cached,
      o: count(last['output_tokens'])
    }
    addCall(total, usage)
    const forModel = byModel.get(model) ?? emptyCount()
    byModel.set(model, forModel)
    addCall(forModel, usage)
  }
  return { model, total }
}

/** Reads this machine's Codex logs for the window, read-only, counting those it cannot read. */
export const readCodex = async (home: string, window: TokenWindow, unreadable: Unreadable): Promise<CodexTotals> => {
  const files = await modifiedSince(
    (await jsonLinesUnder(join(home, '.codex', 'sessions'))).map((path) => ({ path })),
    window.start,
    unreadable
  )
  const byModel = new Map<string, TokenCount>()
  const sessions: CodexSession[] = []
  for (const { path } of files) {
    const { model, total } = await readSession(path, window, byModel, unreadable)
    if (total.calls) sessions.push({ session: basename(path).slice(-14, -6), model, t: total, w: weighted(total) })
  }
  return {
    files: sessions.length,
    by_model: Object.fromEntries([...byModel].map(([name, total]) => [name, block(total)])),
    sessions
  }
}
