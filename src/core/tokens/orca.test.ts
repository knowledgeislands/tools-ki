import { describe, expect, test } from 'vitest'
import { isCatchAll, mergedKind, orcaAdapter, recogniseHost, UNNAMED_AGENT } from './orca.ts'

// The Orca adapter is the published contract between Orca's markers and the snapshot standard's kinds of wake
// (TOKENS-012): each marker the baseline scripts recognise, and the folder names that give an agent.

const opening = (texts: readonly string[], origin: Record<string, unknown> = {}, meta = false) =>
  orcaAdapter.classify({ origin, meta, texts })

describe('Orca adapter', () => {
  test.each([
    [['<task-notification>run done</task-notification>'], {}, 'notification'],
    [['anything'], { kind: 'task-notification' }, 'notification'],
    [['──── From: gilder (status) ────\nbody'], {}, 'mail'],
    [['──── From: ORCA:ITEMS (items) ────\nbody'], {}, 'automation'],
    [['a message'], { kind: 'peer', from: 'loreward' }, 'mail'],
    [['a message'], { kind: 'peer', from: 'ORCA:ITEMS' }, 'automation'],
    [['Another Claude session sent you this'], {}, 'mail'],
    [['[Orca] scheduled wake'], {}, 'injection'],
    [['[Your SOUL]'], {}, 'injection'],
    [['[Your MEMORY]'], {}, 'injection'],
    [['<system-reminder>a reminder'], {}, 'injection'],
    [['<system-reminder>\n<tools-used>after compaction'], {}, 'artefact'],
    [['[Image: screenshot]'], {}, 'injection'],
    [['<image>', 'what is this'], {}, 'injection'],
    [['Stop hook feedback: fix it'], {}, 'other_hook'],
    [['Name this chat'], {}, 'other_title'],
    [['', '  ', 'Hello'], {}, 'owner'],
    [['  '], {}, 'owner']
  ] as const)('classifies %j with origin %j as %s', (texts, origin, kind) => {
    expect(opening(texts, origin)).toBe(kind)
  })

  test('reads a meta prompt as other, and an owner prompt as the owner', () => {
    expect(opening(['Caveat: local command'], {}, true)).toBe('other')
    expect(opening(['Please look'], {}, false)).toBe('owner')
  })

  test('names an agent from its Orca bot home, and catch-all classes otherwise', () => {
    expect(orcaAdapter.agentOf('-Users-someone--orca-bots-ferris')).toBe('ferris')
    expect(orcaAdapter.agentOf('-Users-someone--orca-workspaces-tools-ki-wt')).toBe('other:orca-workspaces')
    expect(orcaAdapter.agentOf('-Users-someone-kis-ki-tools-ki')).toBe('other:kis-project-chats')
    expect(orcaAdapter.agentOf('-Users-someone-kis')).toBe('other:kis-project-chats')
    expect(orcaAdapter.agentOf('-Users-someone-elsewhere')).toBe(UNNAMED_AGENT)
    expect(isCatchAll('other:misc')).toBe(true)
    expect(isCatchAll('ferris')).toBe(false)
    expect(orcaAdapter.quietEnding).toBe('NO_REPLY')
  })

  test('recognises a host with Orca bot homes or workspaces, and no other', () => {
    expect(recogniseHost(['-Users-someone--orca-bots-ferris'])).toBe(orcaAdapter)
    expect(recogniseHost(['-Users-someone--orca-workspaces-x'])).toBe(orcaAdapter)
    expect(recogniseHost(['-Users-someone-elsewhere'])).toBeUndefined()
  })

  test("takes a merged wake's kind as the first it holds, an injection as automation", () => {
    expect(mergedKind(['injection', 'mail'])).toBe('mail')
    expect(mergedKind(['other_hook', 'injection'])).toBe('automation')
    expect(mergedKind(['other', 'owner'])).toBe('owner')
    expect(mergedKind(['other_title', 'other'])).toBe('other_title')
  })
})
