import type { Environment } from '../paths.ts'
import { scrubbedGitEnvironment } from '../runtime/git.ts'
import type { Runner } from '../runtime/runner.ts'

export type StageResult = 'staged' | 'would-stage' | 'ignored' | 'not-staged'

export interface StageEvent {
  readonly kind: 'stage'
  readonly path: string
  readonly result: StageResult
  readonly reason?: string
  /** A committed hook rewritten whole to its canonical text, rather than a new file. */
  readonly rewritten?: true
}

/** The paths a set of writes creates: those published create-only, so none existed before. */
export const createdPaths = (writes: readonly { readonly path: string; readonly create?: boolean }[]): string[] =>
  writes.filter((write) => write.create).map((write) => write.path)

/**
 * Stages exactly the named paths and reports each outcome. Conform stages only the files it created
 * itself and the committed hooks it rewrote whole to their canonical text, never anything else;
 * commits stay with the owner, by explicit path. A path Git ignores, or a directory that is no
 * checkout, is reported so the owner commits it knowingly.
 */
export const stageCreatedPaths = async (
  root: string,
  paths: readonly string[],
  runner: Runner,
  environment: Environment,
  dryRun: boolean,
  observe: (event: StageEvent) => void,
  rewritten: ReadonlySet<string> = new Set()
): Promise<void> => {
  const git = scrubbedGitEnvironment(environment)
  for (const path of paths) {
    const kind = rewritten.has(path) ? ({ rewritten: true } as const) : {}
    if (dryRun) {
      observe({ kind: 'stage', path, result: 'would-stage', ...kind })
      continue
    }
    const ignored = await runner('git', ['-C', root, 'check-ignore', '-q', '--', path], git)
    if (ignored.exitCode === 0) {
      observe({ kind: 'stage', path, result: 'ignored', ...kind })
      continue
    }
    if (ignored.exitCode !== 1) {
      observe({ kind: 'stage', path, result: 'not-staged', reason: 'not a Git checkout', ...kind })
      continue
    }
    const added = await runner('git', ['-C', root, 'add', '--', path], git)
    observe(
      added.exitCode === 0
        ? { kind: 'stage', path, result: 'staged', ...kind }
        : { kind: 'stage', path, result: 'not-staged', reason: added.output.trim() || 'git add failed', ...kind }
    )
  }
}
