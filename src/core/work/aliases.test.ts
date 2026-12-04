import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { aliasForms, apexForm, existingAlias, sameWork } from './aliases.ts'

/**
 * Every distinct old form the Cairn store held on 4 December 2026 (Summit to Apex (20), 4.3), with its new form: the
 * top ids, True North's, sub-packages, seats, meetings, designs, and paths beneath the top folders.
 */
const STORE_FORMS: readonly (readonly [string, string])[] = [
  ['5ge.summit', '5ge.apex'],
  ['cairn.summit', 'cairn.apex'],
  ['er.summit', 'er.apex'],
  ['fo.summit', 'fo.apex'],
  ['hnr.summit', 'hnr.apex'],
  ['ki.summit', 'ki.apex'],
  ['personal.summit', 'personal.apex'],
  ['personal.rig.summit', 'personal.rig.apex'],
  ['si.summit', 'si.apex'],
  ['tc.summit', 'tc.apex'],
  ['tmx.summit', 'tmx.apex'],
  ['va.summit', 'va.apex'],
  ['fam.summit', 'tn.apex'],
  ['tn.summit', 'tn.apex'],
  ['5ge.summit+hnr-offer', '5ge.apex+hnr-offer'],
  ['ki.summit+governor', 'ki.apex+governor'],
  ['cairn.summit@voice', 'cairn.apex@voice'],
  ['cairn.summit@graphic-designer', 'cairn.apex@graphic-designer'],
  ['cairn.summit@information-architect', 'cairn.apex@information-architect'],
  ['cairn.summit@journeyman', 'cairn.apex@journeyman'],
  ['hnr.summit@information-architect', 'hnr.apex@information-architect'],
  ['si.summit@governor', 'si.apex@governor'],
  ['meeting:cairn.summit.voice', 'meeting:cairn.apex.voice'],
  ['meeting:fam.summit.legal-agenda', 'meeting:tn.apex.legal-agenda'],
  ['cairn.summit.voice', 'cairn.apex.voice'],
  ['cairn.summit-forge', 'cairn.apex-forge'],
  ['cairn.summit-layered-graphs', 'cairn.apex-layered-graphs'],
  ['5ge.summit-railway', '5ge.apex-railway'],
  ['work/cairn/cairn.summit/_index.md', 'work/cairn/cairn.apex/_index.md'],
  ['work/5ge/5ge.summit/hnr-offer/_index.md', 'work/5ge/5ge.apex/hnr-offer/_index.md'],
  ['work/personal/personal.rig.summit/', 'work/personal/personal.rig.apex/'],
  ['work/fam/fam.summit/88-truenorth-renames.change.md', 'work/tn/tn.apex/88-truenorth-renames.change.md'],
  ['../../fam/fam.summit/88-truenorth-renames.change.md', '../../tn/tn.apex/88-truenorth-renames.change.md'],
  [
    '../../ki/ki.summit/13-pending-changes-and-e2e.change.md#5-steps',
    '../../ki/ki.apex/13-pending-changes-and-e2e.change.md#5-steps'
  ],
  ['meetings/cairn.summit/20261204-voice/_index.md', 'meetings/cairn.apex/20261204-voice/_index.md'],
  ['meetings/fam.summit/20261202-legal-agenda', 'meetings/tn.apex/20261202-legal-agenda'],
  ['~/.local/state/limner/cairn.summit-forge/', '~/.local/state/limner/cairn.apex-forge/'],
  ['cairn://work/cairn.summit', 'cairn://work/cairn.apex'],
  ['🪨 🔑 cairn.summit', '🪨 🔑 cairn.apex']
]

describe('apexForm', () => {
  test.each(STORE_FORMS)('reads %s as %s', (old, current) => {
    expect(apexForm(old)).toBe(current)
    expect(apexForm(current)).toBe(current)
    expect(sameWork(old, current)).toBe(true)
  })

  test('leaves the plain word, field names, tags and other segments alone', () => {
    for (const text of [
      'the summit',
      'Summit to Apex',
      'ki-summit',
      'SUMMIT-SUB-PACKAGES',
      'ki.summits',
      '/home/.summit'
    ])
      expect(apexForm(text)).toBe(text)
    expect(apexForm('xfam.summit')).toBe('xfam.apex')
    expect(apexForm('ki.fam.summit')).toBe('ki.fam.apex')
    expect(sameWork('ki.summit', 'ki.tools')).toBe(false)
  })
})

describe('aliasForms', () => {
  test('tries the name as given, then its apex form, then its summit forms', () => {
    expect(aliasForms('ki.summit')).toEqual(['ki.summit', 'ki.apex'])
    expect(aliasForms('ki.apex+governor')).toEqual(['ki.apex+governor', 'ki.summit+governor'])
    expect(aliasForms('ki.tools')).toEqual(['ki.tools'])
    expect(aliasForms('fam.summit')).toEqual(['fam.summit', 'tn.apex', 'tn.summit'])
    expect(aliasForms('tn.apex')).toEqual(['tn.apex', 'tn.summit', 'fam.summit'])
    expect(aliasForms('meeting:tn.apex.legal-agenda')).toEqual([
      'meeting:tn.apex.legal-agenda',
      'meeting:tn.summit.legal-agenda',
      'meeting:fam.summit.legal-agenda'
    ])
    expect(aliasForms('/store/work/tn/tn.apex/88-x.change.md')).toEqual([
      '/store/work/tn/tn.apex/88-x.change.md',
      '/store/work/tn/tn.summit/88-x.change.md',
      '/store/work/fam/fam.summit/88-x.change.md'
    ])
    expect(aliasForms('work/fam/fam.summit')).toEqual(['work/fam/fam.summit', 'work/tn/tn.apex', 'work/tn/tn.summit'])
  })
})

describe('existingAlias', () => {
  test('finds a path as given first, then under an alias form, and nothing where no form exists', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ki-apex-'))
    try {
      await mkdir(join(root, 'work/ki/ki.apex'), { recursive: true })
      await mkdir(join(root, 'work/ki/ki.tools'), { recursive: true })
      expect(await existingAlias(join(root, 'work/ki/ki.summit'))).toBe(join(root, 'work/ki/ki.apex'))
      expect(await existingAlias(join(root, 'work/ki/ki.apex'))).toBe(join(root, 'work/ki/ki.apex'))
      expect(await existingAlias(join(root, 'work/ki/ki.tools'))).toBe(join(root, 'work/ki/ki.tools'))
      expect(await existingAlias(join(root, 'work/er/er.summit'))).toBeUndefined()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
