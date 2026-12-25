import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ResolvedSkill } from '../configuration/index.ts'
import { KiError } from '../errors.ts'

// `pre-push`, the placement gate, is optional so a backpack that predates it still conforms.
export type CanonicalHooks = Readonly<Record<'pre-commit' | 'commit-msg', string>> & { readonly 'pre-push'?: string }

/** The resolved ki-repo owns the shape policy and bytes; the host only publishes them. */
export const repositoryCanonicalHooks = async (root: string, skill: ResolvedSkill): Promise<CanonicalHooks | null> => {
  // Repository declaration validation has already established a declared primary shape.
  const shape = skill.declaration.configuration['primary_shape'] as string
  const modulePath = join(skill.provider.root, skill.capability.source, 'scripts/rubric/contexts/canonical-hooks.ts')
  let module: Record<string, unknown>
  try {
    module = await import(pathToFileURL(modulePath).href)
  } catch {
    throw new KiError(`${skill.identity} canonical hook data could not be loaded`, 1, `repair ${modulePath}`)
  }
  if (typeof module['canonicalHooks'] !== 'function')
    throw new KiError(`${skill.identity} canonical hook data must export canonicalHooks`, 1)
  // Only a regular package.json selects the package variant, as ki-repo's own audit reads it; a symlink does not.
  const packaged = Boolean((await lstat(join(root, 'package.json')).catch(() => undefined))?.isFile())
  const hooks: unknown = module['canonicalHooks'](shape, packaged ? 'package' : 'no-package')
  if (hooks === null) return null
  if (
    typeof hooks !== 'object' ||
    !('pre-commit' in hooks) ||
    typeof hooks['pre-commit'] !== 'string' ||
    !('commit-msg' in hooks) ||
    typeof hooks['commit-msg'] !== 'string'
  )
    throw new KiError(`${skill.identity} canonicalHooks must return a hook pair or null`, 1)
  const push = 'pre-push' in hooks ? hooks['pre-push'] : undefined
  if (push !== undefined && typeof push !== 'string')
    throw new KiError(`${skill.identity} canonicalHooks must return pre-push as a string`, 1)
  return {
    'pre-commit': hooks['pre-commit'],
    'commit-msg': hooks['commit-msg'],
    ...(push === undefined ? {} : { 'pre-push': push })
  }
}
