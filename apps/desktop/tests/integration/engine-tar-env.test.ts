import { describe, expect, it } from 'vitest'
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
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
  children: Array<{ name: 'extract' | 'listing'; args: string[]; cwd: string; stdio?: string; stdin?: string }>
  installs: { both: string[] }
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

interface Handed {
  args: string[]
  options: SpawnOptions
  /** The bytes the child was given on its input, once it has ended. */
  stdin: Buffer[]
}

/**
 * A child that records what it was handed and exits with `code` (the seams' fake `tar`): on the next turn, or, when its
 * input is a pipe, once that input has ended (T8.8 E12: the listing's input is read whole).
 */
function recordingSpawn(seen: Handed[], code: number): ExtractSpawn {
  return (_command, args, options) => {
    const handed: Handed = { args, options, stdin: [] }
    seen.push(handed)
    const child = new EventEmitter() as unknown as ChildProcess & EventEmitter
    const stdin = new PassThrough()
    stdin.on('data', (chunk: Buffer) => handed.stdin.push(chunk))
    const stdout = new PassThrough()
    Object.assign(child, { kill: () => true, stdin, stdout, stderr: new PassThrough(), pid: 1 })
    const exit = (): void => {
      stdout.end()
      child.emit('exit', code, null)
      child.emit('close', code, null)
    }
    if (Array.isArray(options.stdio) && options.stdio[0] === 'pipe') stdin.once('end', () => setImmediate(exit))
    else setImmediate(exit)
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

// T8.8 E12 (r5): every value of children.json is read: each spawn row runs for each install `installs.both` names, and
// each child's `args`, `cwd`, `stdio` and `stdin` (`children`) are asserted beside its environment. Both installs reach
// the children through `stageEngineInstall` in their stage folder: release 1's own beside `<os>/` (`<os>.new`, its
// archive downloaded into `<os>/`), the pin folder's beside `<os>@<P>` (`<os>@<P>.new`, its archive in `<os>@<P>.download`).
const INSTALLS: ReadonlyArray<{ name: string; archiveIn: (os: string) => string; stage: (os: string) => string }> = [
  { name: CHILDREN.installs.both[0]!, archiveIn: (os) => `runtime/llama.cpp/${os}`, stage: (os) => `runtime/llama.cpp/${os}.new` },
  { name: CHILDREN.installs.both[1]!, archiveIn: (os) => `runtime/llama.cpp/${os}@b1.download`, stage: (os) => `runtime/llama.cpp/${os}@b1.new` }
]
if (CHILDREN.installs.both.length !== INSTALLS.length) throw new Error('children.json names an install this file does not run')

describe('F-33 golden: one row per spawn and system (tar-env/children.json `spawnRows`; record §6.7 "The two tar children")', () => {
  it.each(CHILDREN.spawnRows.flatMap((r) => INSTALLS.map((i) => [`${r.name}, ${i.name}`, r, i] as const)))('%s', async (_n, row, install) => {
    const parent = vector(row.parentEnv).in
    const want = vector(row.env).out
    const shape = CHILDREN.children.find((c) => c.name === row.child)!
    const root = tempRoot('engine-tar-env')
    try {
      const os = row.platform === 'win32' ? 'win' : row.platform === 'darwin' ? 'mac' : 'linux'
      const drive = join(root, 'drive')
      const stage = join(drive, install.stage(os))
      const bytes = makeTarGz([{ name: 'llama-server', data: Buffer.from('x') }])
      let archiveName = ''
      const seen: Handed[] = []
      const handed = await asApp(parent, row.platform, async () => {
        const plan = planRuntimeDownload(drive, { os, arch: 'x64', backend: 'cpu', url: 'https://example.invalid/e.tar.gz', sha256: '0'.repeat(64), extractTo: install.archiveIn(os) }, 'b1')
        archiveName = basename(plan.zipDest)
        mkdirSync(join(drive, install.archiveIn(os)), { recursive: true })
        writeFileSync(plan.zipDest, bytes)
        // The listing runs only after the extract of a `.tar.gz` ran to its end and failed (`mendTarFailure`).
        const extracted: Handed[] = []
        const listed: Handed[] = []
        const extract = makeTarExtractor({ spawn: recordingSpawn(extracted, row.child === 'listing' ? 2 : 0) })
        await within(stageEngineInstall(plan, stage, { extract, listSpawn: recordingSpawn(listed, 0) }).catch(() => undefined), 'the stage settles')
        seen.push(...(row.child === 'extract' ? extracted : listed))
        return process.env
      })
      expect(seen.length, `${row.name}: one spawn of the ${row.child} child`).toBe(1)
      const child = seen[0]!
      expect(child.options.env).toEqual(want)
      expect(child.options.env).not.toBe(handed)
      expect(child.args, 'args').toEqual(shape.args.map((a) => a.replace('<archive>', archiveName)))
      expect(shape.cwd).toBe('the stage folder')
      expect(child.options.cwd, 'cwd: the stage folder').toBe(stage)
      if (shape.stdio !== undefined) expect(child.options.stdio, 'stdio').toBe(shape.stdio)
      if (shape.stdin !== undefined) {
        expect(shape.stdin).toBe("the archive's bytes")
        expect((child.options.stdio as unknown[])[0], 'its input a pipe').toBe('pipe')
        expect(Buffer.concat(child.stdin).equals(bytes), 'the archive\u{2019}s bytes on its input').toBe(true)
      }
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
