import { Command } from 'commander'
import type { KiContext } from '../../context.ts'
import { declaredRepositoryIdentity, readRepositoryDeclaration } from '../../core/configuration/index.ts'
import { KiError } from '../../core/errors.ts'
import {
  applyFileRenames,
  type FileRenamePlan,
  planFileRenames,
  resolveRepositoryTargets
} from '../../core/repository/index.ts'
import { renderTree, type TreeEntry } from '../presentation/index.ts'
import { cairnStoreLocator } from '../shared/cairn-store.ts'
import type { SelectRepositories } from './selection.ts'

const section = (label: string, labels: readonly string[]): readonly TreeEntry[] =>
  labels.length ? [{ label: `${label} (${labels.length})`, children: labels.map((child) => ({ label: child })) }] : []

const renderPlan = (plan: FileRenamePlan, apply: boolean): string => {
  const entries: TreeEntry[] = [
    ...section(
      apply ? 'renamed' : 'would rename',
      plan.renames.map(
        (rename) => `${rename.from} -> ${rename.to}${rename.caseOnly ? ' (case only, through a temporary name)' : ''}`
      )
    ),
    ...section(
      apply ? 'links rewritten' : 'would rewrite links',
      plan.rewrites.map(
        (rewrite) => `${rewrite.file}:${rewrite.line} [${rewrite.form}] ${rewrite.from} -> ${rewrite.to}`
      )
    ),
    ...section(
      'out-of-repository references (left alone)',
      plan.outOfRepository.map((reference) => `${reference.file}:${reference.line} ${reference.target}`)
    ),
    ...section('refused', plan.refusals)
  ]
  const notes = [
    ...(plan.skippedSources ? [`${plan.skippedSources} tracked files under sources-* never touched`] : []),
    ...(!apply && plan.dirty.length ? [`working tree is dirty (${plan.dirty.length} paths); --apply would refuse`] : [])
  ]
  return `${renderTree({
    title: apply ? 'KI REPO RENAME-FILES' : 'KI REPO RENAME-FILES (dry run)',
    entries: [
      { label: plan.root, children: entries.length ? entries : [{ label: 'nothing to rename' }] },
      ...notes.map((label) => ({ label })),
      {
        label: `summary: RENAMES=${plan.renames.length} LINKS=${plan.rewrites.length} REFUSED=${plan.refusals.length} OUT-OF-REPOSITORY=${plan.outOfRepository.length}`
      }
    ]
  }).join('\n')}\n`
}

export const createRepoRenameFilesCommand = (context: KiContext, selectedRepositories: SelectRepositories): Command =>
  new Command('rename-files')
    .description('plan, or with --apply perform, the rename of non-kebab-case file names in one repository')
    .option('--apply', 'rename with git mv, rewrite links and commit once; the default is a dry run')
    .action(async (options: { apply?: boolean }) => {
      const repositories = await resolveRepositoryTargets({
        ...selectedRepositories(),
        configurationDirectory: context.paths.config,
        stateDirectory: context.paths.state,
        workingDirectory: context.workingDirectory,
        homeDirectory: context.homeDirectory,
        store: cairnStoreLocator(context)
      })
      const [repository, ...others] = repositories
      if (repository === undefined || others.length > 0)
        throw new KiError('rename-files runs on exactly one repository', 2, 'select it with --repo <path>')
      const identity = await readRepositoryDeclaration(repository.declaration)
        .then(declaredRepositoryIdentity)
        .catch(() => undefined)
      const runContext = { runner: context.runner, environment: context.environment }
      const plan = options.apply
        ? await applyFileRenames(runContext, repository.root, identity)
        : await planFileRenames(runContext, repository.root, identity)
      context.stdout.write(renderPlan(plan, Boolean(options.apply)))
    })
