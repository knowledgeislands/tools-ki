import { Command } from 'commander'
import { addUserSkill, removeUserSkill } from '../../agents/index.ts'
import type { KiContext } from '../../context.ts'
import { RETIRED_SKILL_NAMES } from '../../core/configuration/index.ts'
import { grammarError } from '../../core/errors.ts'

/** Prints ki's own retired-skill list, which reads no repository, configuration, backpack or network. */
const createRetiredCommand = (context: KiContext): Command =>
  new Command('retired')
    .description("list retired skill names and the skill that takes in each one's settings")
    .option('--format <text|json>', 'render the list as text or JSON', 'text')
    .action((options: { readonly format: string }) => {
      if (options.format !== 'text' && options.format !== 'json')
        throw grammarError('skill retired --format must be text or json')
      if (options.format === 'json') {
        context.stdout.write(`${JSON.stringify(RETIRED_SKILL_NAMES, undefined, 2)}\n`)
        return
      }
      const width = Math.max(...RETIRED_SKILL_NAMES.map((entry) => entry.skill.length))
      context.stdout.write(
        RETIRED_SKILL_NAMES.map(
          (entry) => `${entry.skill.padEnd(width)}  ${entry.successor ? `-> ${entry.successor}` : '(no successor)'}\n`
        ).join('')
      )
    })

const createUserCommands = (context: KiContext): readonly Command[] => [
  new Command('add')
    .description('link a backpack skill into the configured user agent skill spaces')
    .argument('<skill>', 'skill capability name to link')
    .option('--replace', 're-point an existing KI-managed link at the resolved backpack source')
    .action(async (skill: string, options: { replace?: boolean }) => {
      const result = await addUserSkill({
        configurationDirectory: context.paths.config,
        dataDirectory: context.paths.data,
        homeDirectory: context.homeDirectory,
        skill,
        replace: options.replace
      })
      context.stdout.write(`ki skill add: linked ${result.skill} for ${result.agents.join(', ')}\n`)
    }),
  new Command('remove')
    .description('unlink a KI-managed skill from the user agent skill spaces')
    .argument('<skill>', 'skill capability name to unlink')
    .action(async (skill: string) => {
      const result = await removeUserSkill({
        configurationDirectory: context.paths.config,
        homeDirectory: context.homeDirectory,
        skill
      })
      const disposition = result.removed ? 'unlinked' : 'no KI-managed link for'
      context.stdout.write(`ki skill remove: ${disposition} ${result.skill} for ${result.agents.join(', ')}\n`)
    })
]

export const createSkillCommand = (context: KiContext): Command => {
  const command = new Command('skill').description('activate or deactivate user skills, or list retired ones')
  for (const userCommand of createUserCommands(context)) command.addCommand(userCommand)
  command.addCommand(createRetiredCommand(context))
  return command
}
