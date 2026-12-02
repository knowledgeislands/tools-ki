import { expect, test } from 'vitest'
import { parseRepositoryDeclaration } from './declaration.ts'

// A retired skill's leftover table never reaches resolution, where a backpack that no longer ships the skill would
// fail it as unresolvable; ki-repo's audit names the table to remove (STRUCT-2 for ki-trades).
test('a leftover [skills.ki-trades] table is skipped before resolution', () => {
  const declaration = parseRepositoryDeclaration(
    '[repo]\nbackpacks = ["example/backpack"]\n\n[skills.ki-repo]\nrepo_type = "project"\nprimary_shape = "ki-repo-tools"\n\n[skills.ki-repo-tools]\n\n[skills.ki-trades]\npeers = ["ki-principal"]\n',
    '.ki.toml'
  )

  expect(declaration.skills.map((skill) => skill.name)).toEqual(['ki-repo', 'ki-repo-tools'])
})
