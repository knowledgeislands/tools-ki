import { spawnSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const launcher = new URL('../../bin/ki', import.meta.url).pathname
const entry = new URL('../main.ts', import.meta.url).pathname

const fakeBun = async (path: string): Promise<void> => {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, '#!/bin/sh\necho "fake-bun $*"\n')
  await chmod(path, 0o755)
}

const launch = (home: string, environment: Record<string, string> = {}, command = launcher) =>
  spawnSync('/bin/sh', [command, 'a', 'b'], { env: { HOME: home, ...environment }, encoding: 'utf8' })

describe('bin/ki launcher', () => {
  test('finds bun without PATH in each documented location', async () => {
    const home = await mkdtemp(join(tmpdir(), 'ki-launcher-'))
    const install = join(home, 'custom')
    const data = join(home, 'data')
    await fakeBun(join(install, 'bin/bun'))
    expect(launch(home, { BUN_INSTALL: install }).stdout).toBe(`fake-bun ${entry} a b\n`)
    await fakeBun(join(home, '.bun/bin/bun'))
    expect(launch(home).stdout).toBe(`fake-bun ${entry} a b\n`)
    const mise = await mkdtemp(join(tmpdir(), 'ki-launcher-'))
    await fakeBun(join(mise, '.local/share/mise/shims/bun'))
    expect(launch(mise).stdout).toBe(`fake-bun ${entry} a b\n`)
    const shims = await mkdtemp(join(tmpdir(), 'ki-launcher-'))
    await fakeBun(join(data, 'shims/bun'))
    expect(launch(shims, { MISE_DATA_DIR: data }).stdout).toBe(`fake-bun ${entry} a b\n`)
  })

  test('prefers bun on PATH', async () => {
    const home = await mkdtemp(join(tmpdir(), 'ki-launcher-'))
    await fakeBun(join(home, 'path/bun'))
    expect(launch(home, { PATH: `${join(home, 'path')}:/usr/bin:/bin` }).stdout).toBe(`fake-bun ${entry} a b\n`)
  })

  test('resolves its source tree through a symlink', async () => {
    const home = await mkdtemp(join(tmpdir(), 'ki-launcher-'))
    await fakeBun(join(home, '.bun/bin/bun'))
    await mkdir(join(home, 'bin'))
    await symlink(launcher, join(home, 'bin/ki'))
    expect(launch(home, {}, join(home, 'bin/ki')).stdout).toBe(`fake-bun ${entry} a b\n`)
  })

  test('names the searched locations when bun is missing', async () => {
    const home = await mkdtemp(join(tmpdir(), 'ki-launcher-'))
    const result = launch(home)
    if (/\/(opt\/homebrew|usr\/local)\/bin\/bun$/.test(result.stdout)) return
    expect(result.status).toBe(127)
    expect(result.stderr).toContain('cannot find bun')
  })
})
