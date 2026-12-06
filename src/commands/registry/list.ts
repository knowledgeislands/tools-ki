import { Command } from 'commander'
import type { KiContext } from '../../context.ts'
import { grammarError, KiExit } from '../../core/errors.ts'
import { registryReport, requiredLocalRegistry, requiredLocalRegistryWithLocalOnly } from '../../core/storage/index.ts'
import type { RegistrySelection } from './types.ts'

export const createRegistryListCommand = (context: KiContext, selection: () => RegistrySelection): Command =>
  new Command('list')
    .description('list KI repositories registered on this machine')
    .option('--format <text|json>', 'render registry evidence as text or versioned JSON', 'text')
    .action(async (options: { readonly format?: string }) => {
      const selectors = selection()
      if (
        selectors.repositories.length ||
        selectors.territory !== undefined ||
        selectors.estate ||
        selectors.principals ||
        selectors.filters?.length
      )
        throw grammarError('ki registry list does not accept repository selectors')
      if (options.format !== 'text' && options.format !== 'json')
        throw grammarError('registry list --format must be text or json')
      if (options.format === 'text') {
        const repositories = await requiredLocalRegistryWithLocalOnly(context.paths.state)
        if (repositories.length)
          context.stdout.write(`${repositories.map((repository) => repository.path).join('\n')}\n`)
        return
      }
      // The path-free JSON report is a projection of GitHub identities, so local-only repositories are left out.
      const result = await registryReport(await requiredLocalRegistry(context.paths.state))
      context.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`)
      if (result.unavailable) throw new KiExit(1)
    })
