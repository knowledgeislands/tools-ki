import { Command } from 'commander'
import type { KiContext } from '../../context.ts'
import { grammarError } from '../../core/errors.ts'
import { requiredLocalRegistryWithLocalOnly, resolveRegisteredRepository } from '../../core/storage/index.ts'
import type { RepositorySelection } from './selection.ts'

export const createRepoPathCommand = (context: KiContext, selection: () => RepositorySelection): Command =>
  new Command('path')
    .description('print the registered path of a repository named in the local KI registry')
    .argument('[name]', 'registered repository name, or owner/name or territory/name')
    .option('--list', 'print every registered repository name instead')
    .option('--format <text|json>', 'render the path as text or JSON', 'text')
    .action(async (name: string | undefined, options: { readonly list?: boolean; readonly format?: string }) => {
      const selectors = selection()
      if (
        selectors.repositories.length ||
        selectors.territory !== undefined ||
        selectors.estate ||
        selectors.principals ||
        selectors.filters?.length
      )
        throw grammarError('ki repo path does not accept repository selectors')
      if (options.format !== 'text' && options.format !== 'json')
        throw grammarError('repo path --format must be text or json')
      const entries = await requiredLocalRegistryWithLocalOnly(context.paths.state)
      if (options.list) {
        if (name !== undefined || options.format === 'json')
          throw grammarError('ki repo path --list takes no name and no --format json')
        if (entries.length) context.stdout.write(`${entries.map((entry) => entry.key).join('\n')}\n`)
        return
      }
      if (name === undefined) throw grammarError('ki repo path needs a registered repository name')
      const entry = resolveRegisteredRepository(entries, name, context.paths.state)
      context.stdout.write(
        options.format === 'json' ? `${JSON.stringify({ key: entry.key, path: entry.path })}\n` : `${entry.path}\n`
      )
    })
