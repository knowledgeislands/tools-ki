export type MirrorContent = 'extract' | 'pointer' | 'unknown' | null

export const MIRROR_TYPES = ['verbatim', 'annotated', 'summarised', 'indexed'] as const
export type MirrorType = (typeof MIRROR_TYPES)[number]

export type SourceMirrorLabel = {
  mirror_content: MirrorContent
  mirrors: string | null
  mirror_type: MirrorType | null
  mirror_sha256: string | null
  word_count: number
  issues: readonly string[]
}

/** A source mirror's fields, `ki-` and kebab case (FM-PREFIX). */
const MIRROR_KEYS = ['ki-mirrors', 'ki-mirror-type', 'ki-mirror-sha256']
/** The mirror fields' old forms, warned on and never read; the one-time migration renames them. */
const OLD_MIRROR_KEYS: Readonly<Record<string, string>> = {
  mirrors: 'ki-mirrors',
  mirror_type: 'ki-mirror-type',
  mirror_sha256: 'ki-mirror-sha256',
  'ki-mirror_type': 'ki-mirror-type',
  'ki-mirror_sha256': 'ki-mirror-sha256'
}

/** Conservative eligibility check, not a YAML parser. Quoted values remain supported. */
export const ambiguousMirrorFrontmatter = (raw: string): boolean => {
  const seen = new Set<string>()
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue
    if (/^[ \t]/.test(line)) {
      if (/^\s*(?:<<|["']?(?:ki-)?mirror(?:s|[_-]type|[_-]sha256)["']?)\s*:/.test(line)) return true
      continue
    }
    const match = /^([a-z][a-z0-9_-]*)\s*:\s*(.*)$/.exec(line)
    if (!match) return true
    const [, key = '', value = ''] = match
    if (seen.has(key)) return true
    seen.add(key)
    if (MIRROR_KEYS.includes(key) && (/^[&*!>|[{]/.test(value) || value.includes('\\'))) return true
  }
  return false
}

/** Checks mirror declarations only; `ki-source-*` provenance is a separate relationship and never makes a mirror. */
export const classifySourceMirror = ({
  fields,
  body,
  malformed = false,
  frontmatter
}: {
  fields: Record<string, unknown> | null
  body: string
  malformed?: boolean
  frontmatter?: string
}): SourceMirrorLabel => {
  const referenceLabels = new Set(
    [...body.matchAll(/^ {0,3}\[([^\]\n]+)\]:/gm)].map((match) =>
      (match[1] ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
    )
  )
  const text = body
    .replace(/^ {0,3}\[[^\]]+\]:.*$/gm, '')
    .replace(/!?\[[^\]\n]*\]\[[^\]\n]*\]/g, '')
    .replace(/!?\[([^\]\n]+)\](?![[(])/g, (link, label: string) =>
      referenceLabels.has(label.trim().replace(/\s+/g, ' ').toLowerCase()) ? '' : link
    )
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s{0,3}#{1,6}\s+.*$/gm, '')
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/!?\[\[[\s\S]*?\]\]/g, '')
    .replace(/^\s*\[[^\]]+\]:.*$/gm, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/`[^`\n]*`/g, '')
    .replace(/^\s*[*_]*[\p{L}\p{N} ]{1,40}:[*_]*\s*$/gmu, '')
  const wordCount = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0
  const empty: SourceMirrorLabel = {
    mirror_content: null,
    mirrors: null,
    mirror_type: null,
    mirror_sha256: null,
    word_count: wordCount,
    issues: []
  }
  if (malformed || (frontmatter !== undefined && ambiguousMirrorFrontmatter(frontmatter)))
    return { ...empty, mirror_content: 'unknown', issues: ['malformed or unsupported frontmatter'] }
  const old = fields ? Object.keys(OLD_MIRROR_KEYS).filter((key) => Object.hasOwn(fields, key)) : []
  if (old.length)
    return {
      ...empty,
      mirror_content: 'unknown',
      issues: old.map(
        (key) => `\`${key}\` is the old form of \`${OLD_MIRROR_KEYS[key]}\`; the one-time migration renames it`
      )
    }
  if (!fields || !MIRROR_KEYS.some((key) => Object.hasOwn(fields, key))) return empty
  const path = typeof fields['ki-mirrors'] === 'string' ? fields['ki-mirrors'] : null
  const type = MIRROR_TYPES.find((value) => value === fields['ki-mirror-type']) ?? null
  const checksum = typeof fields['ki-mirror-sha256'] === 'string' ? fields['ki-mirror-sha256'] : null
  const issues: string[] = []
  const segments = path?.split('/') ?? []
  if (
    !path ||
    path.length > 1024 ||
    /[\\:]/.test(path) ||
    [...path].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) ||
    segments.length < 2 ||
    !segments[0]?.endsWith('-sources') ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  )
    issues.push('ki-mirrors must name one file as <store-alias>-sources/<store-relative path>')
  if (!type) issues.push(`ki-mirror-type must be one of ${MIRROR_TYPES.join(', ')}`)
  if (!checksum || !/^[0-9a-fA-F]{64}$/.test(checksum)) issues.push('missing or invalid ki-mirror-sha256')
  const declarationValid = !issues.length
  if (type !== 'indexed' && !wordCount) issues.push('mirror body has no content')
  return {
    mirror_content: !declarationValid ? 'unknown' : type !== 'indexed' && wordCount ? 'extract' : 'pointer',
    mirrors: path,
    mirror_type: type,
    mirror_sha256: checksum,
    word_count: wordCount,
    issues
  }
}
