import { lstat, mkdir, realpath } from 'node:fs/promises'
import { Command, Option } from 'commander'
import type { KiContext } from '../../context.ts'
import type { KnowledgeBaseStoreRole } from '../../core/configuration/declaration.ts'
import {
  declaredRepositoryIdentity,
  declaredStoreRoles,
  readRepositoryDeclaration
} from '../../core/configuration/index.ts'
import { grammarError, KiError, KiExit } from '../../core/errors.ts'
import { prepareWrites, publishWrites } from '../../core/filesystem/index.ts'
import { resolveRepositoryTargets } from '../../core/repository/index.ts'
import {
  bindRepositoryStore,
  type ExternalStoreRole,
  inspectLocalRegistry,
  inspectUndeclaredSourcesStores,
  invalidRegistryError,
  localRegistryPath,
  localRegistryWrite,
  managedSourcesStore,
  markRepositoryStoreAbsent,
  type RepositoryStoreBinding,
  registryEntryForRepository,
  repositoryStoreInventory,
  storeFix,
  unbindRepositoryStore,
  validateRepositoryStore
} from '../../core/storage/index.ts'
import { repositoryStoreFix, scannedSourcesStoreNames, sourcesStoreNames } from '../../core/territory/index.ts'
import { presentation, renderTree } from '../presentation/index.ts'
import { cairnStoreLocator } from '../shared/cairn-store.ts'
import type { RepositorySelection } from './selection.ts'

type SelectRepositories = () => RepositorySelection

const repositoryTargets = (context: KiContext, selection: SelectRepositories) =>
  resolveRepositoryTargets({
    ...selection(),
    configurationDirectory: context.paths.config,
    stateDirectory: context.paths.state,
    workingDirectory: context.workingDirectory,
    homeDirectory: context.homeDirectory,
    store: cairnStoreLocator(context)
  })

interface SelectedStoreRepository {
  readonly root: string
  readonly identity: string
  readonly roles: readonly KnowledgeBaseStoreRole[]
}

const selected = async (
  context: KiContext,
  selection: SelectRepositories
): Promise<readonly SelectedStoreRepository[]> => {
  const repositories = await repositoryTargets(context, selection)
  return Promise.all(
    repositories.map(async (repository) => {
      const declaration = await readRepositoryDeclaration(repository.declaration)
      const roles = declaredStoreRoles(declaration)
      if (!roles.length)
        throw new KiError(
          `repository does not declare store roles: ${repository.root}`,
          1,
          'select a Knowledge Base, or a project repository declaring store_roles = ["sources"]: ki repo --repo <checkout> store list'
        )
      return {
        root: repository.root,
        identity: declaredRepositoryIdentity(declaration),
        roles
      }
    })
  )
}

const selectedOne = async (
  context: KiContext,
  selection: SelectRepositories,
  verb: string
): Promise<SelectedStoreRepository> => {
  const repositories = await selected(context, selection)
  if (repositories.length !== 1)
    throw new KiError(
      'ki repo store mutation requires exactly one repository',
      2,
      `name it with --repo: ki repo --repo <checkout> store ${verb} ...`
    )
  return repositories[0] as SelectedStoreRepository
}

const requiredExternalRole = (repository: SelectedStoreRepository, role: KnowledgeBaseStoreRole): ExternalStoreRole => {
  if (!repository.roles.includes(role))
    throw new KiError(`repository does not declare ${role} store: ${repository.root}`, 2)
  if (role === 'notes') throw new KiError('notes store is the repository root and cannot be changed', 2)
  if (role === 'shared')
    throw new KiError("shared store is reached through the host's own links; ki binds no path for it", 2)
  return role
}

const registryEntries = async (context: KiContext) => {
  const inspection = await inspectLocalRegistry(context.paths.state)
  if (inspection.state === 'invalid') throw invalidRegistryError(context.paths.state, inspection.errors)
  return inspection.repositories
}

const publishRegistry = async (
  context: KiContext,
  entry: Parameters<typeof localRegistryWrite>[1],
  write: boolean
): Promise<boolean> => {
  const proposal = await localRegistryWrite(context.paths.state, entry)
  if (!proposal) return false
  context.stdout.write(`${write ? 'write' : 'would write'} ${localRegistryPath(context.paths.state)}\n`)
  if (write) {
    await mkdir(context.paths.state, { recursive: true })
    const writes = await prepareWrites(await realpath(context.paths.state), [proposal])
    await publishWrites(writes, false)
  }
  return true
}

const storeLabel = (store: RepositoryStoreBinding): string => {
  const binding = `${store.role}: ${store.state}${store.path ? ` ${store.path}` : ''}`
  if (store.availability === 'unavailable')
    return `${presentation('status.warn').terminal} ${binding} (unavailable: ${store.reason})`
  if (store.availability === 'missing') return `${presentation('status.warn').terminal} ${binding} (missing)`
  if (store.availability === 'linked') return `${binding} (linked by the host; ki binds no path)`
  return `${binding} (${store.availability === 'absent' ? 'absent by choice' : 'available'})`
}

const createStoreListCommand = (context: KiContext, selection: SelectRepositories): Command =>
  new Command('list')
    .description('list declared repository stores and their local bindings')
    .summary('list stores and local bindings')
    .option('--format <text|json>', 'output format', 'text')
    .action(async (options: { format: string }) => {
      if (options.format !== 'text' && options.format !== 'json')
        throw grammarError('repo store list --format must be text or json')
      const [repositories, entries] = await Promise.all([selected(context, selection), registryEntries(context)])
      const inventory = await Promise.all(
        repositories.map((repository) =>
          repositoryStoreInventory(repository.root, repository.identity, repository.roles, entries, context.platform)
        )
      )
      if (options.format === 'json') {
        context.stdout.write(
          `${JSON.stringify({ schema: 'ki/repository-stores/v1', repositories: inventory }, null, 2)}\n`
        )
        return
      }
      const children = await Promise.all(
        inventory.map(async (repository) => ({
          label: repository.repository,
          children: await Promise.all(
            repository.stores.map(async (store) => ({
              label: storeLabel(store),
              ...(store.role !== 'notes' &&
              store.role !== 'shared' &&
              (store.availability === 'unavailable' || store.availability === 'missing')
                ? {
                    children: [
                      {
                        label: `fix: ${await repositoryStoreFix(
                          context.homeDirectory,
                          repository.repository,
                          entries.find((entry) => entry.repository === repository.identity)?.key,
                          store.role,
                          store.state === 'bound'
                        )}`
                      }
                    ]
                  }
                : {})
            }))
          )
        }))
      )
      const count = (test: (store: RepositoryStoreBinding) => boolean) =>
        inventory.reduce((total, repository) => total + repository.stores.filter(test).length, 0)
      context.stdout.write(
        `${renderTree({
          title: 'KI REPO STORE',
          entries: [
            { label: `repositories (${inventory.length})`, children },
            {
              label: `summary: REPOSITORIES=${inventory.length} STORES=${count(() => true)} BOUND=${count((store) => store.state === 'bound')} ABSENT=${count((store) => store.availability === 'absent')} UNAVAILABLE=${count((store) => store.availability === 'unavailable' || store.availability === 'missing')}`
            }
          ]
        }).join('\n')}\n`
      )
    })

const createStoreScanCommand = (context: KiContext, selection: SelectRepositories): Command =>
  new Command('scan')
    .description('find undeclared conventional source stores for selected repositories')
    .summary('find undeclared source stores')
    .action(async () => {
      const [repositories, registry] = await Promise.all([
        repositoryTargets(context, selection),
        inspectLocalRegistry(context.paths.state)
      ])
      const entries = registry.state === 'valid' ? registry.repositories : []
      const report = await inspectUndeclaredSourcesStores(
        repositories.map(({ root }) => {
          const entry = entries.find((candidate) => candidate.path === root)
          return {
            path: root,
            repository: entry?.repository,
            names: async () => scannedSourcesStoreNames(await sourcesStoreNames(root, entry?.key))
          }
        }),
        context.homeDirectory,
        context.platform
      )
      context.stdout.write(
        `${renderTree({
          title: 'KI REPO STORE SCAN',
          entries: [
            {
              label: `undeclared (${report.undeclared.length})`,
              children: report.undeclared.length
                ? report.undeclared.map((store) => ({
                    label: `${presentation('status.warn').terminal} ${store.repository} [${store.kind}]`,
                    children: [
                      { label: store.path },
                      {
                        label: 'decision: declare and bind sources, or retire the directory'
                      }
                    ]
                  }))
                : [{ label: 'none' }]
            },
            ...(report.diagnostics.length
              ? [
                  {
                    label: `diagnostics (${report.diagnostics.length})`,
                    children: report.diagnostics.map((diagnostic) => ({
                      label: `${presentation('status.unavailable').terminal} ${diagnostic.repository}: ${diagnostic.message} (${diagnostic.path})`
                    }))
                  }
                ]
              : []),
            { label: `summary: UNDECLARED=${report.undeclared.length} DIAGNOSTICS=${report.diagnostics.length}` }
          ]
        }).join('\n')}\n`
      )
      if (report.diagnostics.length) throw new KiExit(1)
    })

const createStoreCreateCommand = (context: KiContext, selection: SelectRepositories): Command =>
  new Command('create')
    .description('preview managed store creation and binding; --write applies')
    .summary('create and bind a managed store')
    .argument('<role>', 'declared store role: sources')
    .addOption(new Option('--write', 'create the store and publish its binding'))
    .action(async (rawRole: string, options: { write?: boolean }) => {
      const role = rawRole as KnowledgeBaseStoreRole
      const repository = await selectedOne(context, selection, 'create')
      const externalRole = requiredExternalRole(repository, role)
      if (externalRole !== 'sources')
        throw new KiError('legacy store has no managed creation location; bind an existing directory instead', 2)
      const entries = await registryEntries(context)
      const current = registryEntryForRepository(repository.root, repository.identity, entries).stores?.[externalRole]
      // Every repository, Capital or not, creates its store under its territory code (SOURCES-LAYOUT a).
      const names = await sourcesStoreNames(
        repository.root,
        entries.find((entry) => entry.repository === repository.identity)?.key
      )
      const path = await managedSourcesStore(
        context.homeDirectory,
        names.conventional,
        storeFix(repository.root, externalRole, [], Boolean(current)),
        context.platform
      )
      if (current && current !== path)
        throw new KiError(`sources store is already bound to ${current}; use ki repo store bind to replace it`, 2)
      const exists = Boolean(await lstat(path).catch(() => undefined))
      const entry = bindRepositoryStore(repository.root, repository.identity, externalRole, path, entries)
      const write = Boolean(options.write)
      if (!exists) {
        context.stdout.write(`${write ? 'create' : 'would create'} ${path}\n`)
        if (write) await mkdir(path, { recursive: true })
      }
      const registryChanged = await publishRegistry(context, entry, write)
      context.stdout.write(
        `ki repo store create ${role}: ${exists ? 'store exists' : write ? 'created' : 'previewed'}${registryChanged ? (write ? ' and bound' : ' with binding change') : ' and already bound'} ${path}\n`
      )
    })

const createStoreBindCommand = (context: KiContext, selection: SelectRepositories): Command =>
  new Command('bind')
    .description('preview an external store binding; --write applies')
    .summary('bind an external store')
    .argument('<role>', 'declared external store role: sources or legacy, never notes or shared')
    .argument('<absolute-path>', 'an existing directory, not a symbolic link')
    .option('--write', 'publish the local binding')
    .action(async (rawRole: string, path: string, options: { write?: boolean }) => {
      const role = rawRole as KnowledgeBaseStoreRole
      const repository = await selectedOne(context, selection, 'bind')
      const externalRole = requiredExternalRole(repository, role)
      const validatedPath = await validateRepositoryStore(externalRole, path, context.platform)
      const entries = await registryEntries(context)
      const entry = bindRepositoryStore(repository.root, repository.identity, externalRole, validatedPath, entries)
      const changed = await publishRegistry(context, entry, Boolean(options.write))
      context.stdout.write(
        `ki repo store bind ${role}: ${changed ? (options.write ? 'bound' : 'would bind') : 'already bound'} ${validatedPath}\n${changed && options.write ? `undo: ki repo --repo ${repository.root} store unbind ${role} --write\n` : ''}`
      )
    })

const createStoreUnbindCommand = (context: KiContext, selection: SelectRepositories): Command =>
  new Command('unbind')
    .description('preview binding removal; --write applies without deleting content')
    .summary('remove a binding; keep its store')
    .argument('<role>', 'declared external store role: sources or legacy, never notes or shared')
    .option('--write', 'publish removal of the local binding')
    .action(async (rawRole: string, options: { write?: boolean }) => {
      const role = rawRole as KnowledgeBaseStoreRole
      const repository = await selectedOne(context, selection, 'unbind')
      const externalRole = requiredExternalRole(repository, role)
      const entries = await registryEntries(context)
      const current = registryEntryForRepository(repository.root, repository.identity, entries).stores?.[externalRole]
      if (!current) {
        context.stdout.write(`ki repo store unbind ${role}: already unbound\n`)
        return
      }
      const entry = unbindRepositoryStore(repository.root, repository.identity, externalRole, entries)
      await publishRegistry(context, entry, Boolean(options.write))
      context.stdout.write(
        `ki repo store unbind ${role}: ${options.write ? 'unbound' : 'would unbind'} ${current}; content is unchanged\n`
      )
    })

const createStoreAbsentCommand = (context: KiContext, selection: SelectRepositories): Command =>
  new Command('absent')
    .description('preview recording that this host does without a store; --write applies')
    .summary('mark a store absent on this host')
    .argument('<role>', 'declared external store role: sources or legacy, never notes or shared')
    .option('--clear', 'remove the absence marker')
    .option('--write', 'publish the local marker')
    .action(async (rawRole: string, options: { clear?: boolean; write?: boolean }) => {
      const role = rawRole as KnowledgeBaseStoreRole
      const repository = await selectedOne(context, selection, 'absent')
      const externalRole = requiredExternalRole(repository, role)
      const entries = await registryEntries(context)
      const clear = Boolean(options.clear)
      const bound = registryEntryForRepository(repository.root, repository.identity, entries).stores?.[externalRole]
      if (bound && !clear)
        throw new KiError(
          `${role} store is bound to ${bound}; unbind it first`,
          2,
          `ki repo --repo ${repository.root} store unbind ${role} --write`
        )
      const entry = markRepositoryStoreAbsent(repository.root, repository.identity, externalRole, clear, entries)
      const write = Boolean(options.write)
      const changed = await publishRegistry(context, entry, write)
      const outcome = clear
        ? changed
          ? write
            ? 'cleared'
            : 'would clear'
          : 'not marked absent'
        : changed
          ? write
            ? 'marked absent'
            : 'would mark absent'
          : 'already absent'
      context.stdout.write(`ki repo store absent ${role}: ${outcome} on this host\n`)
    })

/** Selection belongs to `ki repo`, so each store command's help says where it goes. */
const selectionHelp =
  '\nRepository selection (--repo, --territory, --principals) is given to ki repo,\n' +
  'before store, as in: ki repo --repo <checkout> store list\n'

export const createRepoStoreCommand = (context: KiContext, selection: SelectRepositories): Command => {
  const command = new Command('store')
    .description('inspect and manage stores for selected KI repositories')
    .addHelpText('after', selectionHelp)
  for (const create of [
    createStoreListCommand,
    createStoreScanCommand,
    createStoreCreateCommand,
    createStoreBindCommand,
    createStoreUnbindCommand,
    createStoreAbsentCommand
  ])
    command.addCommand(create(context, selection).addHelpText('after', selectionHelp))
  return command
}
