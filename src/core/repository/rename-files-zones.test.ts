import { describe, expect, test } from 'vitest'
import { compareZones } from './rename-files.ts'

describe('compareZones', () => {
  test('puts the root first whichever side it is on, and the rest by name', () => {
    expect(compareZones('(root)', 'docs')).toBe(-1)
    expect(compareZones('docs', '(root)')).toBe(1)
    expect(compareZones('data', 'docs')).toBeLessThan(0)
    expect(['docs', '(root)', 'data'].sort(compareZones)).toEqual(['(root)', 'data', 'docs'])
  })
})
