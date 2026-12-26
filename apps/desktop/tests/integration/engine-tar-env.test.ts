import { describe, expect, it } from 'vitest'
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { planRuntimeDownload } from '../../src/main/services/assets'
import { makeTarExtractor, resolveTarBinary, stageEngineInstall, tarChildEnv, type ExtractSpawn } from '../../src/main/services/runtime-download'
import { makeTarGz, makeZip } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { within } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// App-update F-33 (record docs/app-updates.md §6.7 "P8's change to this install: the OS `tar`'s environment"; T8.5a):
// both OS `tar` children, the extract and the link listing, are given `tarChildEnv(process.env, process.platform)` and
// nothing else of the app's environment. Against T8.0h's goldens tests/fixtures/updates/tar-env/ (env.json's vectors and
// libuv rows, children.json's program vectors, deadline and spawn rows); every expected value is read from the golden.
// A spawn row stands the app's `process.env` and `process.platform` in for the spawn only, and reads the object handed
// to the spawn at the two seams (`makeTarExtractor({ spawn })`, `stageEngineInstall`'s `listSpawn`).
// T11.F33 (P11b; F-33's second Fable review, T8.8b r8): the spawn rows also hold the program each child runs (m1); the
// program vectors hold the lookup's order (p10 to p12, ruling R-3, m2); and rows hold the listing's `when` (n1), a kept
// variable whose value is empty (n2) and the test process's own environment (n3).

type Env = Record<string, string>
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'tar-env')
const golden = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as T

const ENV = golden<{
  vectors: Array<{ name: string; platform: NodeJS.Platform; in: Env; out: Env }>
  libuv: { platform: string; added: string[]; rows: Array<{ name: string; given: Env | string }> }
}>('env.json')
const CHILDREN = golden<{
  children: Array<{ name: 'extract' | 'listing'; args: string[]; cwd: string; stdio?: string; stdin?: string; when?: string }>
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

  // T11.F33 (r8 n2): record §6.7 "As built in PR-8b": "A kept variable whose value is empty is copied as it is". Each
  // vector again with every value of its `in` empty: the result has exactly `out`'s names, each copied value empty, and
  // `LC_ALL` still `C` off Windows (set, not copied: "What each child is given" (3)).
  it.each(ENV.vectors.map((v) => [v.name, v] as const))('%s, every value empty: a kept variable whose value is empty is copied as it is', (_n, v) => {
    const emptied: Env = Object.fromEntries(Object.keys(v.in).map((name) => [name, '']))
    const set: Env = v.platform === 'win32' ? {} : { LC_ALL: v.out.LC_ALL! }
    const want: Env = { ...Object.fromEntries(Object.keys(v.out).map((name) => [name, ''])), ...set }
    expect(tarChildEnv(emptied, v.platform)).toEqual(want)
  })

  // T11.F33 (r8 n3): a name added to the keep list is in no vector's `in` above, so this row reads the test process's
  // own `process.env`, whatever it holds, by each system's rules: every name of the result is one that system's
  // vectors give in an `out` (compared without case on Windows, as the record compares names there). It catches an
  // added name only where the process running it holds that name.
  it.each([...new Set(ENV.vectors.map((v) => v.platform))])('the test process\u{2019}s own environment, read as on %s: only names of that system\u{2019}s `out`s', (platform) => {
    const fold = (name: string): string => (platform === 'win32' ? name.toUpperCase() : name)
    const closed = new Set(ENV.vectors.filter((v) => v.platform === platform).flatMap((v) => Object.keys(v.out).map(fold)))
    const names = Object.keys(tarChildEnv(process.env, platform))
    expect(names.filter((name) => !closed.has(fold(name)))).toEqual([])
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
  /** The program the child was started as (T11.F33, r8 m1). */
  command: string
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
  return (command, args, options) => {
    const handed: Handed = { command, args, options, stdin: [] }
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
type Install = (typeof INSTALLS)[number]

/** What one stage of an install handed its two children (`stageRun`). */
interface StageRun {
  extracted: Handed[]
  listed: Handed[]
  /** The stage folder, and the archive's name in it and its bytes. */
  stage: string
  archiveName: string
  bytes: Buffer
  /** The object `process.env` was while the stage ran. */
  appEnv: NodeJS.ProcessEnv
  /** `resolveTarBinary()` read under the same stand-in environment and system (T11.F33, r8 m1). */
  program: string
}

/**
 * Stages an engine install of a one-file archive of `kind` in `install`'s stage folder, with `process.env` and
 * `process.platform` standing for the app's (`asApp`), the extract's fake `tar` exiting `extractCode` and the listing's
 * exiting 0, and returns what each child was handed. The stage's own outcome is not read: the fake extract writes
 * nothing.
 */
async function stageRun(platform: NodeJS.Platform, appEnv: Env, install: Install, kind: 'tar.gz' | 'zip', extractCode: number): Promise<StageRun> {
  const root = tempRoot('engine-tar-env')
  try {
    const os = platform === 'win32' ? 'win' : platform === 'darwin' ? 'mac' : 'linux'
    const drive = join(root, 'drive')
    const stage = join(drive, install.stage(os))
    const member = { name: 'llama-server', data: Buffer.from('x') }
    const bytes = kind === 'zip' ? makeZip([member]) : makeTarGz([member])
    const extracted: Handed[] = []
    const listed: Handed[] = []
    return await asApp(appEnv, platform, async () => {
      const program = resolveTarBinary()
      const plan = planRuntimeDownload(drive, { os, arch: 'x64', backend: 'cpu', url: `https://example.invalid/e.${kind}`, sha256: '0'.repeat(64), extractTo: install.archiveIn(os) }, 'b1')
      mkdirSync(join(drive, install.archiveIn(os)), { recursive: true })
      writeFileSync(plan.zipDest, bytes)
      const extract = makeTarExtractor({ spawn: recordingSpawn(extracted, extractCode) })
      await within(stageEngineInstall(plan, stage, { extract, listSpawn: recordingSpawn(listed, 0) }).catch(() => undefined), 'the stage settles')
      return { extracted, listed, stage, archiveName: basename(plan.zipDest), bytes, appEnv: process.env, program }
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

describe('F-33 golden: one row per spawn and system (tar-env/children.json `spawnRows`; record §6.7 "The two tar children")', () => {
  it.each(CHILDREN.spawnRows.flatMap((r) => INSTALLS.map((i) => [`${r.name}, ${i.name}`, r, i] as const)))('%s', async (_n, row, install) => {
    const want = vector(row.env).out
    const shape = CHILDREN.children.find((c) => c.name === row.child)!
    // The listing runs only after the extract of a `.tar.gz` ran to its end and failed (`mendTarFailure`).
    const run = await stageRun(row.platform, vector(row.parentEnv).in, install, 'tar.gz', row.child === 'listing' ? 2 : 0)
    const seen = row.child === 'extract' ? run.extracted : run.listed
    expect(seen.length, `${row.name}: one spawn of the ${row.child} child`).toBe(1)
    const child = seen[0]!
    // T11.F33 (r8 m1): the child runs the program `resolveTarBinary` names (record §6.7 "The two tar children": "Both run
    // the program `resolveTarBinary` names"; children.json `program`), read under the same stand-in environment and
    // system. The file check is the host's own, so the program is a path only where that system's tar is on the host
    // running the row: a Windows run holds the win32 rows, a macOS or Linux run the darwin and linux rows; elsewhere both
    // sides are the bare `tar`.
    expect(child.command, 'the program resolveTarBinary() names').toBe(run.program)
    expect(child.options.env).toEqual(want)
    expect(child.options.env).not.toBe(run.appEnv)
    expect(child.args, 'args').toEqual(shape.args.map((a) => a.replace('<archive>', run.archiveName)))
    expect(shape.cwd).toBe('the stage folder')
    expect(child.options.cwd, 'cwd: the stage folder').toBe(run.stage)
    if (shape.stdio !== undefined) expect(child.options.stdio, 'stdio').toBe(shape.stdio)
    if (shape.stdin !== undefined) {
      expect(shape.stdin).toBe("the archive's bytes")
      expect((child.options.stdio as unknown[])[0], 'its input a pipe').toBe('pipe')
      expect(Buffer.concat(child.stdin).equals(run.bytes), 'the archive\u{2019}s bytes on its input').toBe(true)
    }
  })
})

// T11.F33 (r8 n1): children.json's `when` for the listing. On each system of the listing's spawn rows, with that row's
// app environment, and in both installs: an extract of a `.tar.gz` that succeeded spawns no listing, and neither does a
// failed extract of a `.zip` (the Windows release format) through the stage. The spawn rows above hold the third case,
// a failed `.tar.gz`: one listing.
describe('F-33 golden: when the listing runs (tar-env/children.json `children` `when`; record §6.7 "The two tar children" (b))', () => {
  const listing = CHILDREN.children.find((c) => c.name === 'listing')!
  const CASES = [
    { name: 'a `.tar.gz` whose extract succeeded', kind: 'tar.gz', code: 0 },
    { name: 'a `.zip` whose extract failed', kind: 'zip', code: 2 }
  ] as const
  const rows = CHILDREN.spawnRows
    .filter((r) => r.child === 'listing')
    .flatMap((r) => INSTALLS.flatMap((i) => CASES.map((c) => [`${r.platform}, ${i.name}: ${c.name}`, r, i, c] as const)))
  it.each(rows)('%s spawns no listing', async (_n, row, install, c) => {
    expect(listing.when).toBe("only after the extract of a `.tar.gz` failed, on every system (by the archive's type)")
    const run = await stageRun(row.platform, vector(row.parentEnv).in, install, c.kind, c.code)
    expect(run.extracted.length, 'the extract ran once').toBe(1)
    expect(run.listed.length, 'no listing').toBe(0)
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
