import { WAKE_KINDS, type WakeKind } from './model.ts'

/**
 * How a host names its agents and classifies a wake's opening. A host that runs bots supplies one; where none
 * recognises the host, the command reports by session and records no wakes, as the snapshot standard's §4.4 sets.
 * The adapter is given a prompt's opening only to classify it, and returns only the kind.
 */
export interface HostAdapter {
  /** The agent a Claude Code project folder belongs to: an agent's slug, or a catch-all class led by `other:`. */
  readonly agentOf: (project: string) => string
  /** The kind of a prompt's opening, `injection` for the host's own injection, or `artefact` for one that starts no wake. */
  readonly classify: (opening: PromptOpening) => Opening
  /** The host's quiet ending: a wake whose last answer is exactly this is a NO_REPLY wake. */
  readonly quietEnding: string
}

/** What a prompt's opening tells an adapter: the entry's origin and meta flag, and its text blocks in order. */
export interface PromptOpening {
  readonly origin: Record<string, unknown>
  readonly meta: boolean
  readonly texts: readonly string[]
}

export type Opening = WakeKind | 'injection' | 'artefact'

/** The catch-all class of an agent no adapter names. */
export const UNNAMED_AGENT = 'other:misc'

/** Whether an agent slug is a catch-all class rather than one agent. */
export const isCatchAll = (slug: string): boolean => slug.startsWith('other:')

const ORCA_BOT = /-orca-bots-(.+)$/
const ORCA_WORKSPACE = '-orca-workspaces-'

/** A mail header in an Orca prompt: the sender and the mail's kind. */
const MAIL_HEADER = /^──── From: (\S+).*?\((\w[\w-]*)\) ────/

/** The sender Orca's work-item notices come from, which wake as automation rather than mail. */
const ORCA_ITEMS = 'ORCA:ITEMS'

/** The marker a compaction leaves in the prompt it injects, which starts no wake. */
const COMPACTION_ARTEFACT = '<system-reminder>\n<tools-used'

const startsWithAny = (text: string, prefixes: readonly string[]): boolean =>
  prefixes.some((prefix) => text.startsWith(prefix))

const classify = ({ origin, meta, texts }: PromptOpening): Opening => {
  const originKind = origin['kind']
  const opening = texts.find((text) => text.trim()) ?? ''
  if (originKind === 'task-notification' || opening.startsWith('<task-notif')) return 'notification'
  if (opening.startsWith('──── From:') || originKind === 'peer' || opening.startsWith('Another Claude session sent')) {
    const sender = MAIL_HEADER.exec(opening)?.[1] ?? origin['from']
    return sender === ORCA_ITEMS ? 'automation' : 'mail'
  }
  if (startsWithAny(opening, ['[Orca', '[Your SOUL', '[Your MEMORY', '<system-reminder>', '[Image:', '<image>']))
    return (texts[0] as string).startsWith(COMPACTION_ARTEFACT) ? 'artefact' : 'injection'
  if (opening.startsWith('Stop hook feedback')) return 'other_hook'
  if (opening.startsWith('Name this chat')) return 'other_title'
  return meta ? 'other' : 'owner'
}

/**
 * Orca's adapter: an agent is the bot whose home folder holds the project, `~/.orca/bots/<slug>`; Orca workspaces and
 * Knowledge Islands checkouts are catch-all classes; and a wake's opening is classified by Orca's markers, as the
 * baseline scripts classify it.
 */
export const orcaAdapter: HostAdapter = {
  agentOf: (project) => {
    const bot = ORCA_BOT.exec(project)?.[1]
    if (bot !== undefined) return bot
    if (project.includes(ORCA_WORKSPACE)) return 'other:orca-workspaces'
    if (project.includes('-kis-') || project.endsWith('-kis')) return 'other:kis-project-chats'
    return UNNAMED_AGENT
  },
  classify,
  quietEnding: 'NO_REPLY'
}

/** The adapter that recognises the host from its Claude Code project folders, or undefined where none does. */
export const recogniseHost = (projects: readonly string[]): HostAdapter | undefined =>
  projects.some((project) => ORCA_BOT.test(project) || project.includes(ORCA_WORKSPACE)) ? orcaAdapter : undefined

/** The kind a merged wake takes from the openings it holds: the first of §4.4's order, an injection as automation. */
export const mergedKind = (openings: readonly Exclude<Opening, 'artefact'>[]): WakeKind =>
  // Every opening is a wake kind or an injection, so a non-empty list always holds one of them.
  WAKE_KINDS.find(
    (kind) => openings.includes(kind) || (kind === 'automation' && openings.includes('injection'))
  ) as WakeKind
