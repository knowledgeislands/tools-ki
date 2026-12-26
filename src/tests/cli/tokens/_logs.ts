// Synthetic Claude Code and Codex session logs for the `ki tokens` CLI tests: no entry comes from a real machine.
// Each builder returns one log entry; `writeLog` writes a JSON Lines file into a sandbox home and can date it.

import { utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { runCommand, type Sandbox } from '../_cli_helper.ts'

export type Entry = Record<string, unknown>

/** The window every test uses unless it says otherwise: seven days to this end. */
export const END = '2026-12-04T08:00:00Z'
export const START = '2026-11-27T08:00:00Z'
/** When the run is taken, after the window's end. */
export const TAKEN = Date.parse('2026-12-04T08:05:00Z')

/** The project folder Claude Code gives an Orca bot's home, `~/.orca/bots/<slug>`. */
export const botProject = (slug: string): string => `-Users-someone--orca-bots-${slug}`

export const OPUS = 'claude-opus-5-5'
export const HAIKU = 'claude-haiku-4-5'

/** The four components as Claude Code records them: fresh input, cache write, cache read, output. */
export type Usage = readonly [number, number, number, number]

const usage = ([input, write, read, output]: Usage): Entry => ({
  input_tokens: input,
  cache_creation_input_tokens: write,
  cache_read_input_tokens: read,
  output_tokens: output
})

/** One streamed assistant entry; `text` adds an answer block, `content` replaces the content outright. */
export const answer = (
  id: string,
  at: string,
  tokens: Usage,
  options: { readonly text?: string; readonly model?: string; readonly content?: unknown; readonly extra?: Entry } = {}
): Entry => ({
  type: 'assistant',
  timestamp: at,
  uuid: `entry-${id}-${at}`,
  message: {
    id,
    model: options.model ?? OPUS,
    usage: usage(tokens),
    content:
      options.content ??
      (options.text === undefined
        ? [{ type: 'thinking', thinking: 'thinking' }]
        : [{ type: 'text', text: options.text }])
  },
  ...options.extra
})

/** A prompt: plain text, or content blocks. */
export const prompt = (at: string, content: unknown, extra: Entry = {}): Entry => ({
  type: 'user',
  timestamp: at,
  message: { role: 'user', content },
  ...extra
})

export const toolResult = (at: string, output: string): Entry =>
  prompt(at, [{ type: 'tool_result', tool_use_id: 'tool-1', content: output }])

export const compaction = (at: string): Entry => ({ type: 'system', subtype: 'compact_boundary', timestamp: at })

/** An Orca mail header, as a bot's prompt opens with it. */
export const mail = (sender: string, kind: string, body: string): string =>
  `──── From: ${sender} (${kind}) ────\n${body}`

/** Codex's model for the turns that follow. */
export const turnContext = (model: string): Entry => ({ type: 'turn_context', payload: { model } })

/** A Codex token count: the last call's usage and the session's running total. */
export const tokenCount = (
  at: string,
  last: { readonly input: number; readonly cached: number; readonly output: number },
  total: Entry | null
): Entry => ({
  type: 'event_msg',
  timestamp: at,
  payload: {
    type: 'token_count',
    info: {
      last_token_usage: { input_tokens: last.input, cached_input_tokens: last.cached, output_tokens: last.output },
      total_token_usage: total
    }
  }
})

/** Writes a JSON Lines log under the sandbox home, raw lines kept as given, and optionally sets its modification time. */
export const writeLog = async (
  box: Sandbox,
  relativePath: string,
  entries: readonly (Entry | string)[],
  modified?: string
): Promise<string> => {
  await box.home.write(
    relativePath,
    `${entries.map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry))).join('\n')}\n`
  )
  const path = join(box.home.path, relativePath)
  if (modified !== undefined) await utimes(path, new Date(modified), new Date(modified))
  return path
}

/** What Claude Swap's `cswap list --json` answers in a test; with none, it is not installed. */
export type ClaudeSwap = { readonly output: string; readonly stdout?: string }

/** `cswap list --json` output naming the active account by its alias; no email address, as no fixture holds one. */
export const claudeSwap = (
  accounts: readonly { readonly alias?: unknown; readonly active?: boolean }[]
): ClaudeSwap => {
  const stdout = JSON.stringify({ schemaVersion: 1, accounts })
  return { output: stdout, stdout }
}

/**
 * Runs a `ki tokens` command at the test's fixed time, or another, with Git for the store check and Claude Swap as the
 * test gives it, never the machine's own.
 */
export const tokens = (
  box: Sandbox,
  command: string | readonly string[],
  options: { readonly now?: number; readonly hostName?: string; readonly cswap?: ClaudeSwap } = {}
) => {
  box.setRunner(async (name, args, environment, limits) => {
    if (name !== 'cswap') return runCommand(name, args, environment, limits)
    if (options.cswap === undefined) throw new Error('spawn cswap ENOENT')
    return { exitCode: 0, ...options.cswap }
  })
  return box.run(typeof command === 'string' ? `ki tokens ${command}` : ['ki', 'tokens', ...command], {
    now: () => options.now ?? TAKEN,
    ...(options.hostName === undefined ? {} : { hostName: options.hostName })
  })
}

/** The data file a command printed. */
export const parsed = (output: string): any => JSON.parse(output)
