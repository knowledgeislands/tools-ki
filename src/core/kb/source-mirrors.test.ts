import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { ambiguousMirrorFrontmatter, classifySourceMirror } from './source-mirrors.ts'

const fields = {
  'ki-mirrors': 'kit-example-sources/Records/Example.pdf',
  'ki-mirror-type': 'summarised',
  'ki-mirror-sha256': 'a'.repeat(64)
}
const extract = Array.from({ length: 40 }, (_, index) => `fact${index}`).join(' ')

test('ordinary notes retain no mirror label and malformed provenance stays unknown', () => {
  expect(classifySourceMirror({ fields: { 'ki-note-type': 'resource' }, body: extract }).mirror_content).toBeNull()
  expect(classifySourceMirror({ fields: null, body: extract, malformed: true }).mirror_content).toBe('unknown')
  expect(
    classifySourceMirror({ fields: { 'ki-mirror-sha256': fields['ki-mirror-sha256'] }, body: extract }).mirror_content
  ).toBe('unknown')
})

test('retired mirror field names are named and never read, so a renamed mirror is not taken for no mirror', () => {
  for (const retired of [
    { mirrors: fields['ki-mirrors'], mirror_type: 'summarised', mirror_sha256: fields['ki-mirror-sha256'] },
    { ...fields, 'ki-mirror-type': undefined, 'ki-mirror_type': 'summarised' }
  ])
    expect(classifySourceMirror({ fields: retired, body: extract })).toMatchObject({
      mirror_content: 'unknown',
      mirrors: null,
      issues: [
        expect.stringMatching(/retired field names, not read; use ki-mirrors, ki-mirror-type, ki-mirror-sha256$/)
      ]
    })
  expect(classifySourceMirror({ fields: { mirror_type: 'summarised' }, body: extract }).issues).toEqual([
    'mirror_type: retired field names, not read; use ki-mirrors, ki-mirror-type, ki-mirror-sha256'
  ])
})

test('source provenance is a separate relationship and never makes a mirror', () => {
  const derived = { 'ki-source-path': 'kit-example-sources/Records/Export.txt', 'ki-source-sha256': 'b'.repeat(64) }
  expect(classifySourceMirror({ fields: derived, body: 'One day of a conversation.' })).toMatchObject({
    mirror_content: null,
    issues: []
  })
  expect(ambiguousMirrorFrontmatter('ki-source-path: *alias\nki-source-sha256: &checksum abc')).toBe(false)
})

test('ki-mirror-type decides extract or pointer without attesting fidelity', () => {
  expect(classifySourceMirror({ fields, body: extract })).toMatchObject({
    mirror_content: 'extract',
    mirrors: fields['ki-mirrors'],
    mirror_type: 'summarised',
    mirror_sha256: fields['ki-mirror-sha256'],
    issues: []
  })
  expect(classifySourceMirror({ fields, body: 'MacBook 16-inch, £2,159.10.' })).toMatchObject({
    mirror_content: 'extract',
    issues: []
  })
  expect(
    classifySourceMirror({ fields, body: '# Example.pdf\n\n**Source:** `kit-example-sources/Records/Example.pdf`\n' })
  ).toMatchObject({ mirror_content: 'pointer', word_count: 0, issues: ['mirror body has no content'] })
  const { 'ki-mirror-sha256': _checksum, ...unhashed } = fields
  expect(classifySourceMirror({ fields: unhashed, body: extract }).mirror_content).toBe('unknown')
  expect(
    classifySourceMirror({ fields: { ...fields, 'ki-mirror-sha256': 'forged' }, body: extract }).mirror_content
  ).toBe('unknown')
})

test('ki-mirror-type is required and indexed mirrors may have no body', () => {
  for (const type of [undefined, 'pointer', 'full', 'Summarised'])
    expect(classifySourceMirror({ fields: { ...fields, 'ki-mirror-type': type }, body: extract })).toMatchObject({
      mirror_content: 'unknown',
      issues: [expect.stringContaining('ki-mirror-type')]
    })
  expect(
    classifySourceMirror({ fields: { ...fields, 'ki-mirror-type': 'indexed' }, body: 'Timesheet for April.' })
  ).toMatchObject({ mirror_content: 'pointer', mirror_type: 'indexed', issues: [] })
  expect(classifySourceMirror({ fields: { ...fields, 'ki-mirror-type': 'indexed' }, body: '' }).issues).toEqual([])
})

test('headings, links, code, labels and comments cannot manufacture an extract', () => {
  const body = `# ${extract}\n\n[${extract}](Records/Example.pdf)\n[[Records/Example|${extract}]]\n<!-- ${extract} -->\n\`${extract}\`\nOther source files:`
  expect(classifySourceMirror({ fields, body })).toMatchObject({ mirror_content: 'pointer', word_count: 0 })
})

test('ki-mirrors names one file under a store alias and cannot cross the store boundary', () => {
  for (const mirrors of [
    'Records/Example.pdf',
    'kit-example-sources',
    'kit-example-sources/Records/',
    '/private/a.pdf',
    'kit-example-sources/../a.pdf',
    'kit-example-sources/Records/../a.pdf',
    'C:\\a.pdf',
    'https://host/a.pdf',
    'kit-example-sources/Records//a.pdf',
    'kit-example-sources/Records/./a.pdf',
    'kit-example-sources/Records/a\u0000.pdf',
    ['kit-example-sources/Records/a.pdf', 'kit-example-sources/Records/b.pdf']
  ])
    expect(classifySourceMirror({ fields: { ...fields, 'ki-mirrors': mirrors }, body: extract }).mirror_content).toBe(
      'unknown'
    )
})

test('raw provenance grammar cannot accept last-wins, quoted-key, merge, flow or alias declarations', () => {
  for (const frontmatter of [
    'ki-mirrors: ../Outside.pdf\nki-mirrors: kit-example-sources/Records/Example.pdf',
    '"ki-mirrors": kit-example-sources/Records/Example.pdf',
    '"ki-mirror\\u0073": kit-example-sources/Records/Example.pdf',
    'base: &base\n  ki-mirrors: kit-example-sources/Records/Example.pdf\n<<: *base',
    'base: &base\n  mirrors: kit-example-sources/Records/Example.pdf\n<<: *base',
    '{ki-mirrors: kit-example-sources/Records/Example.pdf, ki-mirror-sha256: abc}',
    'ki-mirrors: *approved',
    'ki-mirror-type: >-\n  summarised',
    'ki-mirror-sha256: &checksum abc'
  ]) {
    expect(ambiguousMirrorFrontmatter(frontmatter)).toBe(true)
    expect(classifySourceMirror({ fields, body: extract, frontmatter }).mirror_content).toBe('unknown')
  }
  expect(
    ambiguousMirrorFrontmatter(
      `ki-note-type: resource\nki-mirrors: "kit-example-sources/Records/Example.pdf"\nki-mirror-type: summarised\nki-mirror-sha256: '${'a'.repeat(64)}'`
    )
  ).toBe(false)
})

// The receipt froze the bytes vendored from ki-agent-backpack's ki-repo-kb helper. Repository shapes (11), step 9,
// moved this copy ahead to the ki- kebab mirror fields before the backpack's helper does in step 8; it is re-vendored
// byte for byte, with a fresh receipt, once that helper lands.
test('byte-vendored canonical mirror helper retains frozen upstream receipt', async () => {
  const bytes = await readFile(new URL('./source-mirrors.ts', import.meta.url))
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(
    '9cce8cd5e0418b448bcaa90e942797bc25b5d86f174cb15269b57b0bacd4097b'
  )
})

test('unrelated nested fields, blank lines and comments never invent mirror authority', () => {
  expect(ambiguousMirrorFrontmatter('\n# comment\nki-note-type: resource\n  nested: ordinary\n')).toBe(false)
  expect(
    ambiguousMirrorFrontmatter('ki-note-type: resource\n  ki-mirrors: kit-example-sources/Records/Source.pdf')
  ).toBe(true)
})
