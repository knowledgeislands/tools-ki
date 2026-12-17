import { Command } from 'commander'
import type { KiContext } from '../../context.ts'
import { grammarError, KiError } from '../../core/errors.ts'
import {
  applyConvertLinks,
  type ConvertLinksOptions,
  type ConvertLinksPlan,
  type LinkRecord,
  planConvertLinks,
  resolveRepositoryTargets
} from '../../core/repository/index.ts'
import { renderTree, type TreeEntry } from '../presentation/index.ts'
import { cairnStoreLocator } from '../shared/cairn-store.ts'
import type { SelectRepositories } from './selection.ts'

const CONVERTED = [
  'plain',
  'alias',
  'heading',
  'heading-dropped',
  'block-ref',
  'embed-image',
  'embed-note',
  'embed-other'
]
const BROKEN = ['missing', 'ambiguous', 'empty']

const sum = (plan: ConvertLinksPlan, kinds: readonly string[]): number =>
  kinds.reduce((total, kind) => total + (plan.totals[kind] ?? 0), 0)

const section = (label: string, children: readonly string[]): readonly TreeEntry[] =>
  children.length
    ? [{ label: `${label} (${children.length})`, children: children.map((child) => ({ label: child })) }]
    : []

const where = (record: LinkRecord): string => `${record.file}:${record.line} ${record.raw}`

const renderPlan = (plan: ConvertLinksPlan, apply: boolean): string => {
  const converted = sum(plan, CONVERTED)
  const broken = sum(plan, BROKEN)
  const inCode = sum(plan, ['code'])
  const placeholders = sum(plan, ['placeholder'])
  const other = sum(plan, ['same-note-block', 'unsafe-path'])
  const kinds = (kinds: readonly string[]): readonly string[] =>
    kinds.filter((kind) => plan.totals[kind] !== undefined).map((kind) => `${kind}: ${plan.totals[kind]}`)
  const listed = (kinds_: readonly string[]): readonly string[] =>
    plan.left.filter((record) => kinds_.includes(record.kind)).map(where)
  const entries: TreeEntry[] = [
    {
      label: `${apply ? 'converted' : 'would convert'} (${converted})`,
      children: [
        ...kinds(CONVERTED).map((label) => ({ label })),
        ...(plan.totals['case-matched'] ? [{ label: `matched in another case: ${plan.totals['case-matched']}` }] : [])
      ]
    },
    ...section('already broken: no file, or more than one, left unchanged', listed(BROKEN)),
    ...section('wrong case: left unchanged (--case-insensitive converts a unique match)', listed(['wrong-case'])),
    ...section('read as a URL scheme: left unchanged', listed(['external'])),
    ...section('other links left unchanged', listed(['same-note-block', 'unsafe-path'])),
    {
      label: `in code, comments and front matter: ${inCode} left; {{ }} placeholders: ${placeholders} left`
    },
    ...section(
      'zones (one commit each)',
      plan.zones.map(
        (zone) =>
          `${zone.zone}: ${zone.notes} notes; ${Object.entries(zone.counts)
            .map(([kind, number]) => `${kind}=${number}`)
            .join(', ')}`
      )
    ),
    ...section(
      'examples',
      plan.samples.map((sample) => `${where(sample)} -> ${sample.after}`)
    ),
    ...section('left whole: not valid UTF-8', plan.unreadable),
    ...section('would resolve differently: apply refuses', plan.mismatches)
  ]
  const notes = [
    ...(plan.commits.length
      ? plan.commits.map((commit) => `zone ${commit.zone}: commit ${commit.commit} (${commit.notes} notes)`)
      : []),
    ...(plan.commits.length ? ['nothing is pushed'] : []),
    ...(plan.tnTerritory ? ['skipped: tn parking, the repository is in the tn territory; no note is converted'] : []),
    ...(plan.skippedSources ? [`${plan.skippedSources} tracked files under sources-* never touched`] : []),
    plan.upstream === undefined
      ? 'no upstream branch: level not checked'
      : `branch ${plan.ahead === 0 && plan.behind === 0 ? 'level with' : 'not level with'} ${plan.upstream} (ahead ${plan.ahead}, behind ${plan.behind})`,
    ...(!apply && plan.dirty.length
      ? [`working tree is dirty (${plan.dirty.length} paths); --apply would refuse`]
      : []),
    ...(!apply && (plan.ahead > 0 || plan.behind > 0) ? ['--apply would refuse: the branch is not level'] : [])
  ]
  return `${renderTree({
    title: apply ? 'KI REPO CONVERT-LINKS' : 'KI REPO CONVERT-LINKS (dry run)',
    entries: [
      { label: plan.root, children: entries },
      ...notes.map((label) => ({ label })),
      {
        label: `summary: CONVERTED=${converted} BROKEN=${broken} WRONG-CASE=${sum(plan, ['wrong-case'])} URL-SCHEME=${sum(plan, ['external'])} IN-CODE=${inCode} PLACEHOLDER=${placeholders} OTHER=${other} NOTES=${plan.changed.length} ZONES=${plan.zones.filter((zone) => zone.notes > 0).length} MISMATCHES=${plan.mismatches.length}`
      }
    ]
  }).join('\n')}\n`
}

export const createRepoConvertLinksCommand = (context: KiContext, selectedRepositories: SelectRepositories): Command =>
  new Command('convert-links')
    .description('plan, or with --apply perform, the conversion of wikilinks to Markdown links in one repository')
    .option('--apply', 'convert and commit once per zone; the default is a dry run')
    .option(
      '--zone <prefix>',
      'convert only the notes whose path starts with the prefix; repeatable',
      (prefix: string, prefixes: string[]) => [...prefixes, prefix],
      [] as string[]
    )
    .option('--case-insensitive', 'also convert a link whose case differs from the one file it matches')
    .option('--sample <count>', 'show this many spread-out conversions as before and after', '0')
    .option('--format <text|json>', 'render the plan as text or JSON', 'text')
    .action(
      async (options: {
        apply?: boolean
        zone: string[]
        caseInsensitive?: boolean
        sample: string
        format: string
      }) => {
        if (options.format !== 'text' && options.format !== 'json')
          throw grammarError('repo convert-links --format must be text or json')
        if (!/^\d+$/.test(options.sample)) throw grammarError('repo convert-links --sample must be a whole number')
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
          throw new KiError('convert-links runs on exactly one repository', 2, 'select it with --repo <path>')
        const runContext = { runner: context.runner, environment: context.environment }
        const converting: ConvertLinksOptions = {
          zones: options.zone,
          caseInsensitive: Boolean(options.caseInsensitive),
          sample: Number(options.sample)
        }
        const plan = options.apply
          ? await applyConvertLinks(runContext, repository.root, converting)
          : await planConvertLinks(runContext, repository.root, converting)
        context.stdout.write(
          options.format === 'json'
            ? `${JSON.stringify({ schema: 'ki/convert-links/v1', mode: options.apply ? 'apply' : 'dry-run', ...plan })}\n`
            : renderPlan(plan, Boolean(options.apply))
        )
      }
    )
