import { describe, expect, test } from 'vitest'
import {
  anchorMismatches,
  convertNote,
  escapeText,
  githubSlug,
  indexNotes,
  type LinkEvent,
  occurrences,
  resolutionMismatches
} from './convert-links-note.ts'

const texts: Record<string, string> = {
  'a/Alpha.md': '# Alpha\n\n## Same\n\n## Same\n\n## Same\n',
  'a/b/Beta.md': '# Beta\n',
  'c/Beta.md': '# Beta too\n',
  'Gamma.md': '# Gamma\n',
  'x.md': '# X\n',
  'Zürich.md': '# Zürich\n',
  'data.csv': 'x',
  'docs/guide/Setup.md': '# Setup\n'
}
const index = indexNotes(Object.keys(texts), async (path) => texts[path] as string)
const options = { caseInsensitive: false }
const exact = false
const loose = true

describe('[convert-links note]', () => {
  test('github slugs keep Unicode, number duplicates and drop emoji', () => {
    expect(githubSlug('Hello, World! `code` **bold** ~~gone~~ [link](x.md) ![img](y.png)')).toBe(
      'hello-world-code-bold-gone-link-img'
    )
    expect(githubSlug('Café ☕️ 日本語 under_score a-b')).toBe('café--日本語-under_score-a-b')
  })

  test('resolves beside the note, from the root, then by a unique trailing path', () => {
    expect(index.resolve('a/Other.md', 'Alpha', exact)).toEqual({ path: 'a/Alpha.md', wrongCase: false })
    expect(index.resolve('c/x.md', 'Gamma', exact)).toEqual({ path: 'Gamma.md', wrongCase: false })
    expect(index.resolve('x.md', 'a/Alpha.md', exact)).toEqual({ path: 'a/Alpha.md', wrongCase: false })
    expect(index.resolve('x.md', 'guide/Setup', exact)).toEqual({ path: 'docs/guide/Setup.md', wrongCase: false })
    expect(index.resolve('x.md', 'Setup', exact)).toEqual({ path: 'docs/guide/Setup.md', wrongCase: false })
    expect(index.resolve('x.md', '/Gamma', exact)).toEqual({ path: 'Gamma.md', wrongCase: false })
    expect(index.resolve('x.md', 'data.csv', exact)).toEqual({ path: 'data.csv', wrongCase: false })
    expect(index.resolve('x.md', `Zu${String.fromCharCode(0x308)}rich`, exact)).toEqual({
      path: 'Zürich.md',
      wrongCase: false
    })
  })

  test('leaves what it cannot resolve in LINK-1 order and case', () => {
    expect(index.resolve('x.md', 'Beta', exact)).toEqual({ left: 'ambiguous' })
    expect(index.resolve('a/b/x.md', 'Beta', exact)).toEqual({ path: 'a/b/Beta.md', wrongCase: false })
    expect(index.resolve('x.md', 'Nobody', exact)).toEqual({ left: 'missing' })
    expect(index.resolve('x.md', '/', exact)).toEqual({ left: 'empty' })
    expect(index.resolve('x.md', 'Mission: Impossible', exact)).toEqual({ left: 'external' })
    expect(index.resolve('x.md', '//host/Gamma', exact)).toEqual({ left: 'external' })
    expect(index.resolve('x.md', 'gamma', exact)).toEqual({ left: 'wrong-case' })
    expect(index.resolve('x.md', 'GUIDE/Setup', exact)).toEqual({ left: 'wrong-case' })
    expect(index.resolve('x.md', 'Gamma.MD', exact)).toEqual({ left: 'wrong-case' })
    expect(index.resolve('x.md', 'gamma', loose)).toEqual({ path: 'Gamma.md', wrongCase: true })
    expect(index.resolve('x.md', 'beta', loose)).toEqual({ left: 'ambiguous' })
  })

  test('escapes the characters a link text could misuse', () => {
    expect(escapeText('a [b] *c* `d` <e> \\f _g h_i_ j_')).toBe(
      'a \\[b\\] \\*c\\* \\`d\\` \\<e\\> \\\\f \\_g h_i\\_ j\\_'
    )
  })

  test('converts the shapes of a wikilink', async () => {
    const text = [
      '[[Alpha#Same#Same]] [[Alpha#]] [[Alpha#x#]] [[data.csv#x]] [[Gamma|]] [[Gamma|7]] ![[Gamma|7]]',
      '[[a/Alpha#^id]] [[Alpha#Same^id]] [[#Nothing]] [[Alpha|a|b]] [[/]]'
    ].join('\n')
    const { output, events } = await convertNote(index, 'x.md', text, options)
    expect(output).toBe(
      [
        '[Alpha \\> Same](<a/Alpha.md#same>) [Alpha](<a/Alpha.md>) [Alpha](<a/Alpha.md>) [data.csv](<data.csv>) [Gamma](<Gamma.md>) [7](<Gamma.md>) [Gamma](<Gamma.md>)',
        '[Alpha](<a/Alpha.md>) [Alpha \\> Same](<a/Alpha.md#same>) [Nothing](<x.md>) [a/b](<a/Alpha.md>) [[/]]'
      ].join('\n')
    )
    expect(events.map((event) => event.kind)).toEqual([
      'heading',
      'plain',
      'plain',
      'heading-dropped',
      'plain',
      'alias',
      'embed-note',
      'block-ref',
      'block-ref',
      'heading-dropped',
      'alias',
      'empty'
    ])
  })

  test('links the same note by a bare anchor', async () => {
    const own = indexNotes(['own.md'], async () => '# Own\n\n## Part\n')
    const { output } = await convertNote(own, 'own.md', '[[#Part]] [[own#Part]]', options)
    expect(output).toBe('[Part](#part) [Own \\> Part](#part)')
  })

  test('reads occurrences, ignoring code and URLs, and finds where resolution changed', async () => {
    const text =
      '`[[Gamma]]` [[Gamma]] [[Missing]] [[#h]] [a](Gamma.md "t") [b](<a/>) [c](https://x.y/z.md) <!-- [d](Gamma.md) --> [e](nothing.md)\n'
    expect(occurrences(index, 'x.md', text, options)).toEqual([
      'file:Gamma.md',
      'unresolved:[[Missing]]',
      'file:x.md',
      'file:Gamma.md',
      'file:a',
      'unresolved:[e](nothing.md)'
    ])
    expect(resolutionMismatches(index, 'x.md', '[[Gamma]]', '[g](<Gamma.md>)', options)).toEqual([])
    expect(resolutionMismatches(index, 'x.md', '[[Gamma]]', '[g](<Alpha.md>)', options)).toEqual([
      'x.md: link 1 was file:Gamma.md, now unresolved:[g](<Alpha.md>)'
    ])
    expect(resolutionMismatches(index, 'x.md', '[[Gamma]]', 'none', options)).toEqual(['x.md: 1 links before, 0 after'])
  })

  test('finds an anchor that names no heading', async () => {
    const event = (anchor: string): LinkEvent => ({
      kind: 'heading',
      converted: true,
      raw: '[[Alpha#x]]',
      line: 1,
      start: 0,
      end: 1,
      after: `[x](<a/Alpha.md#${anchor}>)`,
      target: 'a/Alpha.md',
      anchor
    })
    expect(await anchorMismatches(index, 'x.md', [event('same'), event('same-2')])).toEqual([])
    expect(
      await anchorMismatches(index, 'x.md', [event('nope'), { ...event('same'), anchor: undefined } as LinkEvent])
    ).toEqual(['x.md: [x](<a/Alpha.md#nope>) names no heading'])
  })
})
