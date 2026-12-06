import { Command } from 'commander'
import type { KiContext } from '../../context.ts'
import {
  declaredRepositoryIdentity,
  declaredRepositoryKind,
  readRepositoryDeclaration
} from '../../core/configuration/declaration.ts'
import { KiError } from '../../core/errors.ts'
import { resolveRepositoryTargets } from '../../core/repository/selection.ts'
import {
  inspectLocalRegistry,
  invalidRegistryError,
  localRegistryWrite,
  publishLocalRegistryProposal
} from '../../core/storage/local-registry.ts'
import { registryEntryForRepository } from '../../core/storage/repository-stores.ts'
import { cairnStoreLocator } from '../shared/cairn-store.ts'
import type { RegistrySelection } from './types.ts'

export const createRegistryAddCommand = (context: KiContext, selectedRepositories: () => RegistrySelection): Command =>
  new Command('add')
    .description('register selected KI roots by default; --dry-run previews without writing')
    .option('--dry-run', 'report registrations without writing')
    .option(
      '--local-only',
      'register one repository that has no GitHub remote on purpose; kept on this machine only, never pushed, given a remote or published'
    )
    .option('--search-boundary <id>', 'explicit unique trust-boundary assignment for exactly one KB')
    .action(async (options: { dryRun?: boolean; searchBoundary?: string; localOnly?: boolean }) => {
      const repositories = await resolveRepositoryTargets({
        ...selectedRepositories(),
        configurationDirectory: context.paths.config,
        stateDirectory: context.paths.state,
        workingDirectory: context.workingDirectory,
        homeDirectory: context.homeDirectory,
        store: cairnStoreLocator(context)
      })
      const declarations = await Promise.all(
        repositories.map(async (repository) => ({
          repository,
          declaration: await readRepositoryDeclaration(repository.declaration)
        }))
      )
      if (
        options.searchBoundary !== undefined &&
        (declarations.length !== 1 ||
          declaredRepositoryKind((declarations[0] as (typeof declarations)[number]).declaration) !== 'kb' ||
          !/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/.test(options.searchBoundary) ||
          options.searchBoundary.length > 128)
      )
        throw new KiError('--search-boundary requires one KB and a safe explicit boundary ID', 2)
      const registry = await inspectLocalRegistry(context.paths.state)
      if (registry.state === 'invalid') throw invalidRegistryError(context.paths.state, registry.errors)
      if (options.localOnly && (declarations.length !== 1 || options.searchBoundary !== undefined))
        throw new KiError('--local-only requires exactly one repository and no --search-boundary', 2)
      for (const { repository, declaration } of declarations) {
        if (options.localOnly) {
          const remotes = await context.runner('git', ['-C', repository.root, 'remote'], context.environment, {
            timeoutMs: 10_000,
            maxBytes: 65_536,
            platform: context.platform
          })
          if (remotes.exitCode !== 0 || (remotes.stdout ?? '').trim())
            throw new KiError(`${repository.root} has a Git remote; a local-only repository must have none`, 1)
        }
        const identity = options.localOnly ? undefined : declaredRepositoryIdentity(declaration)
        const registryWrite = await localRegistryWrite(context.paths.state, {
          ...registryEntryForRepository(repository.root, identity, registry.repositories),
          ...(options.searchBoundary !== undefined ? { searchBoundary: options.searchBoundary } : {})
        })
        if (registryWrite) {
          context.stdout.write(`${options.dryRun ? 'would write' : 'write'} ${registryWrite.path}\n`)
          await publishLocalRegistryProposal(context.paths.state, registryWrite, Boolean(options.dryRun))
        }
        context.stdout.write(
          `ki registry add: ${registryWrite ? (options.dryRun ? 'would register' : 'registered') : 'already registered'} ${repository.root}\n`
        )
      }
    })
