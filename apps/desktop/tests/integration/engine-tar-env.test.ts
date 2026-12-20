import { describe, expect, it } from 'vitest'
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { planRuntimeDownload } from '../../src/main/services/assets'
import { makeTarExtractor, resolveTarBinary, stageEngineInstall, tarChildEnv, type ExtractSpawn } from '../../src/main/services/runtime-download'
import { makeTarGz } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { within } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// App-update F-33 (record docs/app-updates.md §6.7 "P8's change to this install: the OS `tar`'s environment"; T8.5a):
// both OS `tar` children, the extract and the link listing, are given `tarChildEnv(process.env, process.platform)` and
// nothing else of the app's environment. Against T8.0h's goldens tests/fixtures/updates/tar-env/ (env.json's vectors and
// libuv rows, children.json's program vectors, deadline and spawn rows); every expected value is read from the golden.
// A spawn row stands the app's `process.env` and `process.platform` in for the spawn only, and reads the object handed
// to the spawn at the two seams (`makeTarExtractor({ spawn })`, `stageEngineInstall`'s `listSpawn`).

type Env = Record<string, string>
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'tar-env')
const golden = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as T

const ENV = golden<{
  vectors: Array<{ name: string; platform: NodeJS.Platform; in: Env; out: Env }>
  libuv: { platform: string; added: string[]; rows: Array<{ name: string; given: Env | string }> }
}>('env.json')
const CHILDREN = golden<{
  program: { vectors: Array<{ name: string; platform: NodeJS.Platform; appEnv: Env; present: string[]; program: string }> }
  deadline: { variable: string; passedToChild: boolean }
  spawnRows: Array<{ name: string; platform: NodeJS.Platform; child: 'extract' | 'listing'; parentEnv: string; env: string }>
}>('children.json')
const vector = (ref: string): { in: Env; out: Env } => {
  const name = /^(t\d+)/.exec(ref)![1]!
  return ENV.vectors.find((v) => v.name.startsWith(name))!
}

describe('F-33 golden: the tar children\u{2019}s environment (tar-env/env.json vectors; record §6.7 "What each child is given")', () => {
  it.each(ENV.vectors.map((v) => [v.name, v] as const))('%s', (_n, v) => {
    const out = tarChildEnv(v.in, v.platform)
    expect(out).toEqual(v.out)
    expect(Object.keys(out).sort()).toEqual(Object.keys(v.out).sort())
    expect(out).not.toBe(v.in)
  })

  it('the deadline variable is read by the app and never passed to a child (children.json `deadline`)', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      const out = tarChildEnv({ PATH: '/bin', [CHILDREN.deadline.variable]: '5' }, platform)
      expect(Object.hasOwn(out, CHILDREN.deadline.variable)).toBe(CHILDREN.deadline.passedToChild)
    }
  })
})

describe('F-33 golden: the program both children run (tar-env/children.json `program`; record §6.7 (d))', () => {
  it.each(CHILDREN.program.vectors.map((v) => [v.name, v] as const))('%s', (_n, v) => {
    expect(resolveTarBinary(v.platform, v.appEnv, (p) => v.present.includes(p))).toBe(v.program)
  })
})

/** A child that records what it was handed and exits with `code` on the next turn (the seams' fake `tar`). */
function recordingSpawn(seen: Array<{ args: string[]; options: SpawnOptions }>, code: number): ExtractSpawn {
  return (_command, args, options) => {
    seen.push({ args, options })
    const child = new EventEmitter() as unknown as ChildProcess & EventEmitter
    const stdin = new PassThrough()
    stdin.resume()
    const stdout = new PassThrough()
    Object.assign(child, { kill: () => true, stdin, stdout, stderr: new PassThrough(), pid: 1 })
    setImmediate(() => {
      stdout.end()
      child.emit('exit', code, null)
      child.emit('close', code, null)
    })
    return child
  }
}

/** Runs `body` with `process.env` and `process.platform` standing for the app's (the spawn row's `parentEnv`). */
async function asApp<T>(env: Env, platform: NodeJS.Platform, body: () => Promise<T>): Promise<T> {
  const savedEnv = process.env
  const savedPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
  process.env = { ...env }
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  try {
    return await body()
  } finally {
    process.env = savedEnv
    Object.defineProperty(process, 'platform', savedPlatform)
  }
}

describe('F-33 golden: one row per spawn and system (tar-env/children.json `spawnRows`; record §6.7 "The two tar children")', () => {
  it.each(CHILDREN.spawnRows.map((r) => [r.name, r] as const))('%s', async (_n, row) => {
    const parent = vector(row.parentEnv).in
    const want = vector(row.env).out
    const root = tempRoot('engine-tar-env')
    try {
      const seen: Array<{ args: string[]; options: SpawnOptions }> = []
      const handed = await asApp(parent, row.platform, async () => {
        if (row.child === 'extract') {
          const archive = join(root, 'a.zip')
          writeFileSync(archive, 'x')
          await within(makeTarExtractor({ spawn: recordingSpawn(seen, 0) })(archive, root), 'the extract settles')
          return process.env
        }
        // The listing runs only after the extract of a `.tar.gz` ran to its end and failed (`mendTarFailure`).
        const os = row.platform === 'win32' ? 'win' : row.platform === 'darwin' ? 'mac' : 'linux'
        const plan = planRuntimeDownload(join(root, 'drive'), { os, arch: 'x64', backend: 'cpu', url: 'https://example.invalid/e.tar.gz', sha256: '0'.repeat(64), extractTo: `runtime/llama.cpp/${os}` }, 'b1')
        mkdirSync(join(root, 'drive', 'runtime', 'llama.cpp', os), { recursive: true })
        writeFileSync(plan.zipDest, makeTarGz([{ name: 'llama-server', data: Buffer.from('x') }]))
        const listed: Array<{ args: string[]; options: SpawnOptions }> = []
        await within(
          stageEngineInstall(plan, join(root, 'stage'), { extract: makeTarExtractor({ spawn: recordingSpawn(seen, 2) }), listSpawn: recordingSpawn(listed, 0) }).catch(() => undefined),
          'the stage settles'
        )
        seen.length = 0
        seen.push(...listed)
        return process.env
      })
      expect(seen.length, `${row.name}: one spawn of the ${row.child} child`).toBe(1)
      const env = seen[0]!.options.env
      expect(env).toEqual(want)
      expect(env).not.toBe(handed)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe.runIf(process.platform === 'win32')('F-33 golden: what a child on Windows sees beyond its object (tar-env/env.json `libuv`; record §6.7 (a))', () => {
  /** The environment names a real child reports, given `env`, upper-cased (names compared without case). */
  async function childSees(env: Env): Promise<Map<string, string>> {
    const child = spawn(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.env))'], { env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    let out = ''
    child.stdout.on('data', (b: Buffer) => (out += b.toString()))
    await within(new Promise<void>((resolve) => child.once('close', () => resolve())), 'the child prints its environment')
    return new Map(Object.entries(JSON.parse(out) as Env).map(([k, v]) => [k.toUpperCase(), v]))
  }
  const parent = new Map(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string').map(([k, v]) => [k.toUpperCase(), v]))

  it.each(ENV.libuv.rows.map((r) => [r.name, r] as const))('%s', async (_n, row) => {
    const given = typeof row.given === 'string' ? vector(row.given).out : row.given
    const sees = await childSees(given)
    const want = new Map<string, string>(Object.entries(given).map(([k, v]) => [k.toUpperCase(), v]))
    for (const name of ENV.libuv.added) if (!want.has(name) && parent.has(name)) want.set(name, parent.get(name)!)
    expect([...sees.keys()].sort()).toEqual([...want.keys()].sort())
    for (const [name, value] of want) expect(sees.get(name), name).toBe(value)
  })
})
