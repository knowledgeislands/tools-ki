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

/** The renames a found name could be, the first three named. */
const candidateList = (candidates: readonly string[]): string =>
  `${candidates.slice(0, 3).join(', ')}${candidates.length > 3 ? ', ...' : ''}`

const storeNote = (plan: FileRenamePlan): string =>
  plan.store.kind === 'none'
    ? `no Cairn store: ${plan.store.reason}; its references are not listed`
    : `Cairn store: ${plan.store.root} (read only: its references are listed, never edited)`

const ambiguity = (link: FileRenamePlan['ambiguous'][number]): string =>
  link.to === undefined
    ? `${link.file}:${link.line} [[${link.from}]] names more than one file (${candidateList(link.candidates)}); left for a person to choose`
    : `${link.file}:${link.line} [[${link.from}]] -> [[${link.to}]], written with its folder (${candidateList(link.candidates)})`

const renderPlan = (plan: FileRenamePlan, apply: boolean): string => {
  const entries: TreeEntry[] = [
    ...section(
      apply ? 'renamed' : 'would rename',
      plan.renames.map(
        (rename) => `${rename.from} -> ${rename.to}${rename.caseOnly ? ' (case only, through a temporary name)' : ''}`
      )
    ),
    ...section(
      apply ? 'folders renamed' : 'would rename folders',
      plan.folderRenames.map(
        (rename) => `${rename.from}/ -> ${rename.to}/${rename.caseOnly ? ' (case only, through a temporary name)' : ''}`
      )
    ),
    ...section(
      apply ? 'links rewritten' : 'would rewrite links',
      plan.rewrites.map(
        (rewrite) => `${rewrite.file}:${rewrite.line} [${rewrite.form}] ${rewrite.from} -> ${rewrite.to}`
      )
    ),
    ...section('ambiguous wiki-links', plan.ambiguous.map(ambiguity)),
    ...section(
      'outside references (outside the repository; listed, never edited)',
      plan.outside.map(
        (reference) => `${reference.file}:${reference.line} [${reference.form}] ${reference.from} -> ${reference.to}`
      )
    ),
    ...section(
      'references in files other than Markdown (listed, never rewritten)',
      plan.nonMarkdown.map(
        (reference) =>
          `${reference.file}:${reference.line} ${reference.name} (${candidateList(reference.candidates)}): ${reference.text}`
      )
    ),
    ...section(
      'mentions in Markdown code (listed, never rewritten)',
      plan.codeMentions.map(
        (mention) =>
          `${mention.file}:${mention.line} ${mention.name} (${candidateList(mention.candidates)}): ${mention.text}`
      )
    ),
    ...section(
      'out-of-repository references (left alone)',
      plan.outOfRepository.map((reference) => `${reference.file}:${reference.line} ${reference.target}`)
    ),
    ...section('left out by --skip', plan.skipped),
    ...section('refused', plan.refusals)
  ]
  const notes = [
    storeNote(plan),
    ...(plan.commit === undefined ? [] : [`repository commit ${plan.commit} in ${plan.root}`, 'nothing is pushed']),
    ...(plan.skippedSources ? [`${plan.skippedSources} tracked files under sources-* never touched`] : []),
    ...(!apply && plan.dirty.length ? [`working tree is dirty (${plan.dirty.length} paths); --apply would refuse`] : [])
  ]
  return `${renderTree({
    title: apply ? 'KI REPO RENAME-FILES' : 'KI REPO RENAME-FILES (dry run)',
    entries: [
      { label: plan.root, children: entries.length ? entries : [{ label: 'nothing to rename' }] },
      ...notes.map((label) => ({ label })),
      {
        label: `summary: RENAMES=${plan.renames.length} LINKS=${plan.rewrites.length} AMBIGUOUS=${plan.ambiguous.length} OUTSIDE=${plan.outside.length} NON-MARKDOWN=${plan.nonMarkdown.length} CODE=${plan.codeMentions.length} REFUSED=${plan.refusals.length} OUT-OF-REPOSITORY=${plan.outOfRepository.length} FOLDERS=${plan.folderRenames.length}`
      }
    ]
  }).join('\n')}\n`
}

export const createRepoRenameFilesCommand = (context: KiContext, selectedRepositories: SelectRepositories): Command =>
  new Command('rename-files')
    .description('plan, or with --apply perform, the rename of non-kebab-case file and folder names in one repository')
    .option('--apply', 'rename with git mv, rewrite links and commit once; the default is a dry run')
    .option(
      '--skip <path>',
      'leave out the planned renames of a file or folder, and of everything in a folder; repeatable',
      (path: string, paths: string[]) => [...paths, path],
      [] as string[]
    )
    .action(async (options: { apply?: boolean; skip: string[] }) => {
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
      const runContext = {
        runner: context.runner,
        environment: context.environment,
        store: await cairnStoreLocator(context)()
      }
      const plan = options.apply
        ? await applyFileRenames(runContext, repository.root, identity, { skip: options.skip })
        : await planFileRenames(runContext, repository.root, identity, { skip: options.skip })
      context.stdout.write(renderPlan(plan, Boolean(options.apply)))
    })
