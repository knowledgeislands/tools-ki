import { describe, expect, test } from 'vitest'
import { scanMarkdown } from '../markdown/scan.ts'
import { codeMentions } from './rename-mentions.ts'

describe('finding renamed names in Markdown code', () => {
  test('finds nothing where nothing is renamed', () => {
    const text = 'See `Plan.md`.\n'
    expect(codeMentions(text, 'index.md', scanMarkdown(text), [])).toEqual({ rewrites: [], listed: [] })
  })

  test('lists a bare name on a last line with no newline after it', () => {
    const text = 'First line.\nThe `Known Lands.md` note'
    const found = codeMentions(text, 'index.md', scanMarkdown(text), [
      { from: 'admin/Known Lands.md', to: 'admin/known-lands.md' }
    ])
    expect(found.rewrites).toEqual([])
    expect(found.listed).toEqual([
      {
        file: 'index.md',
        line: 2,
        name: 'Known Lands.md',
        candidates: ['admin/Known Lands.md'],
        text: 'The `Known Lands.md` note'
      }
    ])
  })
})
