import { resolve } from 'node:path'

export type KiInstallationMode = 'regular' | 'local'

export interface KiPaths {
  readonly data: string
  readonly config: string
  readonly cache: string
  readonly state: string
}

export type Environment = NodeJS.ProcessEnv & { HOME?: string; USERPROFILE?: string }

export const userHome = (environment: Environment): string => environment.HOME ?? environment.USERPROFILE ?? ''

const xdg = (environment: Environment, name: string, fallback: string): string =>
  environment[name] || resolve(userHome(environment), fallback)

/** The user's XDG configuration home, where other tools' configuration, such as the rig's Cairn configuration, lives. */
export const xdgConfigHome = (environment: Environment): string => xdg(environment, 'XDG_CONFIG_HOME', '.config')

/** The user's XDG state home, where other tools' state, such as Cairn's seat-launch records, lives. */
export const xdgStateHome = (environment: Environment): string => xdg(environment, 'XDG_STATE_HOME', '.local/state')

const kiPath = (environment: Environment, kiName: string, xdgName: string, fallback: string): string =>
  environment[kiName] || resolve(xdg(environment, xdgName, fallback), 'ki')

export const resolveKiPaths = (environment: Environment): KiPaths => ({
  data: kiPath(environment, 'KI_DATA_HOME', 'XDG_DATA_HOME', '.local/share'),
  config: kiPath(environment, 'KI_CONFIG_HOME', 'XDG_CONFIG_HOME', '.config'),
  cache: kiPath(environment, 'KI_CACHE_HOME', 'XDG_CACHE_HOME', '.cache'),
  state: kiPath(environment, 'KI_STATE_HOME', 'XDG_STATE_HOME', '.local/state')
})
