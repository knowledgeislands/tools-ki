import { Command, CommanderError } from 'commander'
import { addRootCommands } from './commands/root/index.ts'
import type { KiContext } from './context.ts'
import { KiError, KiExit } from './core/errors.ts'
import { notice, withNotices } from './core/notices.ts'
import { migrateBackpackData } from './core/storage/backpack-migration.ts'
import { adoptMcpInventory } from './core/storage/mcp-inventory.ts'
import { KI_VERSION } from './version.ts'

type ParserCommand = Command & {
  _outputHelpIfRequested: (arguments_: readonly string[]) => void
}

const commandName = (command: Command): string => {
  const names: string[] = []
  let current: Command | null = command
  while (current) {
    names.push(current.name())
    current = current.parent
  }
  return names.reverse().join(' ')
}

/** Whether the command or one of its parents declares the long option. */
const declares = (command: Command, long: string): boolean => {
  for (let current: Command | null = command; current; current = current.parent)
    if (current.options.some((option) => option.long === long)) return true
  return false
}

const parserError = (command: Command, text: string): string => {
  const option = /^error: unknown option '([^']+)'\n$/.exec(text)
  // `--filter` has no short form; `-f` stays free for force or file.
  if (option?.[1]?.startsWith('-f') && declares(command, '--filter'))
    return `ki: error: option '-f' has been removed from '${commandName(command)}'; use --filter <prefix>\n`
  if (option) return `ki: error: unknown option '${option[1]}' for '${commandName(command)}'\n`

  const subcommand = /^error: unknown command '([^']+)'\n$/.exec(text)
  if (!subcommand) return text

  return `ki: error: unknown subcommand '${subcommand[1]}' for '${commandName(command)}'\n`
}

const unknownOption = (command: Command, arguments_: readonly string[]): string | undefined => {
  const options = command.createHelp().visibleOptions(command)
  for (const argument of arguments_) {
    if (argument === '--') return undefined
    // Commander keeps positional operands outside this unknown-option sequence.
    /* v8 ignore next -- The guard protects a future Commander parser change. */
    if (!argument.startsWith('-')) continue
    const flag = argument.startsWith('--') ? argument.split('=', 1)[0] : argument
    if (!options.some((option) => option.short === flag || option.long === flag)) return argument
  }
  return undefined
}

const unknownSubcommand = (command: Command): string | undefined => {
  const [first] = command.args
  return command.commands.length && first && !first.startsWith('-') ? first : undefined
}

export const createProgram = (context: KiContext): Command => {
  const program = new Command()
    .name('ki')
    .description('Knowledge Islands command-line interface.')
    .version(KI_VERSION, '-V, --version', 'print the CLI version')

  program.addHelpText('after', '\nFurther help: ki help <command> · ki docs · man ki')

  addRootCommands(program, context)
  program.addCommand(
    new Command('help')
      .description('show general or command help')
      .argument('[command...]', 'command path')
      .action((path: string[]) => {
        let selected = program
        for (const name of path) {
          const child = selected.commands.find((command) => command.name() === name)
          if (!child) throw new KiError(`unknown help topic: ${path.join(' ')}`, 2)
          selected = child
        }
        selected.outputHelp()
      })
  )
  // Commander does not inherit these settings by subcommands added with addCommand,
  // so apply them to the whole tree — otherwise a subcommand's error, usage, or help
  // output bypasses the context streams and writes straight to the real process.
  const configureCommandTree = (command: Command): void => {
    command.helpCommand(false)
    command.configureHelp({ sortSubcommands: true })
    command.exitOverride()
    command.showHelpAfterError()
    command.showSuggestionAfterError(false)
    command.configureOutput({
      writeOut: (text) => context.stdout.write(text),
      writeErr: (text) => context.stderr.write(text),
      outputError: (text, write) => write(parserError(command, text))
    })
    const parserCommand = command as ParserCommand
    const outputHelpIfRequested = parserCommand._outputHelpIfRequested
    parserCommand._outputHelpIfRequested = (arguments_) => {
      const subcommand = unknownSubcommand(command)
      if (subcommand) command.error(`error: unknown command '${subcommand}'`)
      const option = unknownOption(command, arguments_)
      if (option) command.error(`error: unknown option '${option}'`)
      outputHelpIfRequested.call(command, arguments_)
    }
    for (const child of command.commands) configureCommandTree(child)
  }
  configureCommandTree(program)
  return program
}

const helpOrVersion = (arguments_: readonly string[]): boolean =>
  arguments_.some((argument) => ['--help', '-h', '--version', '-V'].includes(argument))

/** `ki skill retired` prints ki's own retired-skill list, so a script may call it with any configuration or none. */
const selfContained = (arguments_: readonly string[]): boolean =>
  arguments_[0] === 'skill' && arguments_[1] === 'retired'

const needsMcpInventory = (arguments_: readonly string[]): boolean =>
  !helpOrVersion(arguments_) &&
  !selfContained(arguments_) &&
  !['help', 'doctor', 'diag', 'repair', 'git'].includes(arguments_[0] as string)

// Every command that may read installed backpacks first moves the retired harness layout; help,
// version, the commit-msg check and the retired-skill list never read it.
const needsBackpackMigration = (arguments_: readonly string[]): boolean =>
  !helpOrVersion(arguments_) && !selfContained(arguments_) && !['help', 'git'].includes(arguments_[0] as string)

/** Commands that have left `ki`, each answered with one line naming its new home. */
const movedCommands: ReadonlyMap<string, string> = new Map([
  ['acquire', "acquisition has moved to the Inbox's ki-muninn (krisb/inbox); `ki acquire` no longer runs it"]
])

/** Command groups renamed in this release, still answered under the retired name with a deprecation line. */
const renamedCommands: ReadonlyMap<string, string> = new Map([['harness', 'backpack']])

export const run = async (requested: readonly string[], context: KiContext): Promise<number> => {
  const program = createProgram(context)
  const renamed = renamedCommands.get(requested[0] as string)
  if (renamed)
    context.stderr.write(
      `ki: warning: ki ${requested[0]} is deprecated and will be removed in the next release; use ki ${renamed}\n`
    )
  const arguments_ = renamed ? [renamed, ...requested.slice(1)] : requested
  /* v8 ignore next -- V8 reports a non-existent third outcome for this complete boolean condition. */
  if (!arguments_.length) {
    program.outputHelp()
    return 0
  }
  const moved = movedCommands.get(arguments_[0] as string)
  if (moved) {
    context.stderr.write(`ki: ${moved}\n`)
    return 1
  }
  return withNotices(
    async () => {
      try {
        if (needsBackpackMigration(arguments_))
          for (const moved of await migrateBackpackData(context.paths.data)) notice(moved)
        // Help, version, recovery diagnostics, and the commit-msg check must remain reachable with malformed MCP binding
        // configuration. Other commands still adopt before dispatch and share one environment.
        if (needsMcpInventory(arguments_)) await adoptMcpInventory(context.environment, context.paths.config)
        await program.parseAsync([...arguments_], { from: 'user' })
        return 0
      } catch (error) {
        if (error instanceof KiExit) return error.exitCode

        if (error instanceof KiError) {
          context.stderr.write(`ki: error: ${error.message}\n${error.next ? `next: ${error.next}\n` : ''}`)
          return error.exitCode
        }
        if (error instanceof CommanderError) {
          if (error.code === 'commander.helpDisplayed' || error.code === 'commander.version') return 0
          return 2
        }
        throw error
      }
    },
    (message) => context.stderr.write(`ki: warning: ${message}\n`)
  )
}
