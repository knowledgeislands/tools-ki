import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import {
  declaredRepositoryKind,
  declaredRepositoryMetadata,
  declaredStoreRoles,
  parseRepositoryDeclaration
} from '../configuration/declaration.ts'
import { requiredLocalRegistry } from '../storage/local-registry.ts'
import { fail, OLD_ZONE_NAMES, record, safeId, sha256, ZONES } from './contract.ts'

export const kbAuthority = async (
  state: string,
  id: string | undefined,
  cwd: string,
  warn: (message: string) => void
) => {
  if (id !== undefined && !safeId(id)) return fail('invalid registry ID')
  const entries = await requiredLocalRegistry(state)
  const entry = entries.find((candidate) => (id ? candidate.key === id : candidate.path === cwd))
  if (!entry?.searchBoundary) return fail('explicit registered KB boundary required')
  if ((await realpath(entry.path)) !== entry.path) return fail('registry physical root mismatch')
  const file = join(entry.path, '.ki.toml')
  const stat = await lstat(file)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) return fail('unsafe declaration')
  const bytes = await readFile(file)
  const declaration = parseRepositoryDeclaration(bytes.toString('utf8'), file)
  if (declaredRepositoryKind(declaration) !== 'kb') return fail('registry entry is not a KB')
  const metadata = declaredRepositoryMetadata(declaration)
  if (metadata.repository !== entry.repository) return fail('registry repository identity mismatch')
  const parsed = parse(bytes.toString('utf8'))
  const kb = (declaration.skills.find((skill) => skill.name === 'ki-repo-kb') as (typeof declaration.skills)[number])
    .configuration
  const retired = parsed['knowledgeislands-kb']
  if (record(retired) && retired['zones'] !== undefined)
    return fail('migrate retired zone authority to skills.ki-repo-kb.zones')
  const configured = kb['zones']
  if (configured !== undefined && !record(configured)) return fail('invalid declared zones')
  const canonical = ZONES.map((name) => (name === 'inbound' ? '+' : name === 'outbound' ? '-' : name))
  const known: readonly string[] = [...canonical, ...Object.values(OLD_ZONE_NAMES)]
  if (record(configured) && Object.keys(configured).some((name) => !known.includes(name)))
    return fail('unknown declared zone')
  // Read from the directory so a case-insensitive file system agrees with Git.
  const folders = await readdir(entry.path)
  const zones: Record<string, string> = {}
  for (const [i, name] of ZONES.entries()) {
    const key = canonical[i] as string
    const old = OLD_ZONE_NAMES[name]
    const declaredNew = record(configured) ? configured[key] : undefined
    const declaredOld = record(configured) && old !== undefined ? configured[old] : undefined
    if (declaredNew !== undefined && declaredOld !== undefined)
      return fail(`zone ${name} is declared as both ${old} and ${name}`)
    if (declaredOld !== undefined) warn(`zone key ${old} is the old form of ${name}`)
    const declared = declaredNew ?? declaredOld
    if (declared !== undefined) zones[name] = declared as string
    else if (old !== undefined && !folders.includes(name) && folders.includes(old)) {
      warn(`zone folder ${old}/ is the old form of ${name}/`)
      zones[name] = old
    } else zones[name] = key
  }
  return {
    entry,
    purpose: { title: metadata.title, description: metadata.description },
    zones,
    declaration_sha256: sha256(bytes),
    source_store_declared: declaredStoreRoles(declaration).includes('sources'),
    source_store_binding_declared: Boolean(entry.stores?.sources)
  }
}
