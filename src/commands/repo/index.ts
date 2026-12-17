import { Command } from 'commander'
import type { KiContext } from '../../context.ts'
import { createRepoAuditCommand } from './audit.ts'
import { createRepoConformCommand } from './conform.ts'
import { createRepoConvertLinksCommand } from './convert-links.ts'
import { createRepoDiagCommand } from './diag.ts'
import { createRepoEducateCommand } from './educate.ts'
import { createRepoInitCommand } from './init.ts'
import { createRepoOpenCommand } from './open.ts'
import { createRepoPathCommand } from './path.ts'
import { createRepoRenameFilesCommand } from './rename-files.ts'
import { createRepairCommand } from './repair.ts'
import { createRepoRoadmapCommand } from './roadmap.ts'
import type { RepositorySelection } from './selection.ts'
import { createRepoSkillCommand } from './skill.ts'
import { createRepoStoreCommand } from './store.ts'
import { createUpgradeCommand } from './upgrade.ts'

export const createRepoCommand = (context: KiContext): Command => {
  const command = new Command('repo')
    .description('run operations for one or more KI repositories')
    .option(
      '--repo <path-or-pattern>',
      'repository root or pattern',
      (value: string, previous: readonly string[] = []) => [...previous, value],
      []
    )
    .option('-t, --territory <handle>', 'select a registered territory')
    .option(
      '--filter <prefix>',
      'literal directory-name prefix (repeatable alternatives)',
      (value: string, previous: readonly string[] = []) => [...previous, value],
      []
    )
    .option('--estate', 'select every repository in the registered estate')
    .option('--principals', 'select every registered territory Capital')
  const selectedRepositories = (): RepositorySelection => {
    const options = command.opts<{
      repo: readonly string[]
      territory?: string
      filter?: readonly string[]
      estate?: boolean
      principals?: boolean
    }>()
    return {
      repositories: options.repo,
      territory: options.territory,
      filters: options.filter,
      estate: options.estate,
      principals: options.principals
    }
  }

  command
    .addCommand(createRepoOpenCommand(context, selectedRepositories))
    .addCommand(createRepoRoadmapCommand(context, selectedRepositories))
    .addCommand(createRepoStoreCommand(context, selectedRepositories))
    .addCommand(createRepoDiagCommand(context, selectedRepositories))
    .addCommand(createRepairCommand(context, selectedRepositories))
    .addCommand(createRepoSkillCommand(context, selectedRepositories))
    .addCommand(createUpgradeCommand(context, selectedRepositories))
    .addCommand(createRepoInitCommand(context, selectedRepositories))
    .addCommand(createRepoEducateCommand(context, selectedRepositories))
    .addCommand(createRepoAuditCommand(context, selectedRepositories))
    .addCommand(createRepoConformCommand(context, selectedRepositories))
    .addCommand(createRepoRenameFilesCommand(context, selectedRepositories))
    .addCommand(createRepoConvertLinksCommand(context, selectedRepositories))
    .addCommand(createRepoPathCommand(context, selectedRepositories))

  return command
}
