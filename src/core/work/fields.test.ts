import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { OBSIDIAN_FIELDS, OUTSIDE_FIELDS } from './fields.ts'

// The receipt freezes the bytes vendored from ki-agent-backpack's ki-authoring data file,
// skills/keystone/ki-authoring/assets/outside-fields.json at bd123a1da, copied byte for byte.
test('byte-vendored outside-field list retains its frozen upstream receipt', async () => {
  const bytes = await readFile(new URL('./outside-fields.json', import.meta.url))
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(
    'fe6d4e52aabedeeda2f0f37ceb719d8a0288acb6bdd9c09c6c8884d7fb355a79'
  )
})

test('the outside fields are every tool group in the tracked list, and Obsidian is its own group', () => {
  expect([...OUTSIDE_FIELDS]).toEqual([
    'tags',
    'aliases',
    'cssclasses',
    'name',
    'description',
    'license',
    'compatibility',
    'metadata',
    'allowed-tools',
    'argument-hint',
    'title',
    'date'
  ])
  expect(OBSIDIAN_FIELDS).toEqual(['tags', 'aliases', 'cssclasses'])
})
