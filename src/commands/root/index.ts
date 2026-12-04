import type { Command } from 'commander'
import type { KiContext } from '../../context.ts'
import { createBackpackCommand } from '../backpack/index.ts'
import { createBootstrapCommand } from '../bootstrap/index.ts'
import { createDevCommand } from '../dev/index.ts'
import { createEstateCommand } from '../estate/index.ts'
import { createGitCommand } from '../git/index.ts'
import { createKbCommand } from '../kb/index.ts'
import { createLinkCommand } from '../link/index.ts'
import { createBackpackStatusCommands, createSupportCommands } from '../manage/index.ts'
import { createMarkdownCommand } from '../markdown/index.ts'
import { createRegistryCommand } from '../registry/index.ts'
import { createRepoCommand } from '../repo/index.ts'
import { createSkillCommand } from '../skill/index.ts'
import { createTerritoryCommand } from '../territory/index.ts'
import { createTokensCommand } from '../tokens/index.ts'
import { createWorkCommand } from '../work/index.ts'
import { type RootCommandName, rootCommandNames } from './catalogue.ts'

type RootCommandFactory = (context: KiContext) => Command

const rootCommandFactories: Record<RootCommandName, RootCommandFactory> = {
  bootstrap: (context) => createBootstrapCommand(context),
  territory: (context) => createTerritoryCommand(context),
  dev: (context) => createDevCommand(context),
  estate: (context) => createEstateCommand(context),
  git: (context) => createGitCommand(context),
  backpack: (context) => createBackpackCommand(context),
  repo: (context) => createRepoCommand(context),
  kb: (context) => createKbCommand(context),
  link: (context) => createLinkCommand(context),
  markdown: (context) => createMarkdownCommand(context),
  registry: (context) => createRegistryCommand(context),
  skill: (context) => createSkillCommand(context),
  tokens: (context) => createTokensCommand(context),
  work: (context) => createWorkCommand(context)
}

export const addRootCommands = (program: Command, context: KiContext): void => {
  for (const name of rootCommandNames) {
    const command = rootCommandFactories[name](context)
    if (name === 'backpack') for (const child of createBackpackStatusCommands(context)) command.addCommand(child)
    program.addCommand(command)
  }
  for (const command of createSupportCommands(context)) program.addCommand(command)
}
