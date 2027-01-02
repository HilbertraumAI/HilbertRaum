import { afterEach, describe, expect, it, vi } from 'vitest'

// App-update T7.1 part A2 (docs/app-updates.md §5.4 "Who hands off", "Order", "`applying/` write order", "`finish-<n>`
// cap" (c), "Windows spawn", "`cwd` (both systems)", "Environment", "macOS and Linux spawn", "Failed spawn, classes",
// "After a failed spawn", "Start acknowledgement", "End of the app", "Continue the update"; "PR-7b's hand-off values":
// "The `helper-blocked` notice after the teardown"; §5.3 "`handoff.txt`"): the hand-off from a `clean` lock to the end of
// the app, run through the quit's real lifecycle (shutdown.ts) and the real hand-off (handoff-spawn.ts) on a scratch
// drive. What is replaced: the spawn (a recording child that starts or fails as a case says, and "runs the script" by
// creating `started` when the case says), the shells' stat, the clock (a virtual one the polls advance), the box (a
// recording one that a case closes) and `process.env`; the files are node:fs through a recorder that names every call
// (a folder's fsync is recorded, and on a Windows host answered, since Windows cannot open a folder). The systems are
// played by their rules (`ctx.platform`, the lines' system token, handoff.txt's `os`), each on this host.
// Every expected value is the goldens' (tests/fixtures/updates/handoff/after-lock.json `writeOrder`, `acknowledged`,
// `noAck`, `failedSpawn`, `box`; spawn.json `spawn`, `systemRoot`, `shell`, `cwd`, `env`, `classes`; handoff-file.json
// `written`, `restart`, `continue`), written from the record before this code existed. after-lock.json `lock` (the
// hand-off after each lock result) is updates-handoff.test.ts's, on the service, and the result per workspace
// shutdown.test.ts's; the box's keys and its missing parent update-service-deps.test.ts's (the box's function); the real
// spawn of a test script, the real folder fsyncs of this host and the real removal tests/integration/updates-handoff-writes.test.ts's.
// The token is drawn from crypto.randomBytes(8), which the seam below scripts (a queue, the real function once empty).
const seams = vi.hoisted(() => ({ tokens: [] as Buffer[] }))
vi.mock('node:crypto', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:crypto')>()
  const randomBytes = ((size: number) => seams.tokens.shift() ?? orig.randomBytes(size)) as typeof orig.randomBytes
  const mocked = { ...orig, randomBytes }
  return { ...mocked, default: mocked }
})

import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import type { ImportIoCause } from '../../src/shared/updates/import-types'
import type { VerifiedScript } from '../../src/main/services/updates/handoff'
import {
  handOff,
  handoffCwd,
  type AfterLockParts,
  type HandOffPlan,
  type HandoffSpawnOptions,
  type LockOutcome,
  type SpawnedChild
} from '../../src/main/services/updates/handoff-spawn'
import { NODE_STAGING_FS, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { formatRegisteredLine, type UpdateLogEvent, type UpdateLogField } from '../../src/main/services/updates/update-log'
import { createAppLifecycleHandlers, type AppLifecycleHandlers, type LifecycleHandoff } from '../../src/main/shutdown'
import { bootSeconds } from '../../src/main/update-service-deps'
import { until } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
const OSES: readonly Os[] = ['win32', 'darwin', 'linux']
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'handoff')
const golden = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as T

interface Entry {
  text?: string
  lines?: string[]
  eol?: string
  hex?: string
  empty?: boolean
  file?: string
  script?: string
  dir?: boolean
  stagedUpdate?: { version: string }
}
interface Fault {
  op: string
  path: string
  code: string
  syscall: string
}
interface PathWant {
  absent?: boolean
  unchanged?: boolean
  empty?: boolean
  sameBytesAs?: string
  lines?: string[]
}
interface GoldenExpect {
  log?: string[]
  lastResult?: string[]
  after?: { paths?: Record<string, PathWant>; unstated?: string[]; rest?: string }
  box?: string
  end?: string
  msRange?: [number, number]
  window?: null
  waits?: boolean
  spawns?: boolean
}
interface GoldenCase {
  id: string
  why?: string
  given?: string
  host?: { os?: Os | Os[] }
  drive?: { base: string; set?: Record<string, Entry | null> }
  faults?: Fault[]
  expect?: GoldenExpect
  justBeforeTheSpawn?: { only?: Record<string, string[]>; paths?: Record<string, PathWant>; handoffFile?: string }
}
interface BoxCase {
  id: string
  given: string
  end: string
  closesAfterSeconds?: number
  note?: string
}

const BASES = golden<{ members: string[]; scriptOf: Record<Os, string>; bases: Record<string, { extends?: string; entries: Record<string, Entry> }> }>('bases.json')
const AFTER = golden<{
  writeOrder: { why: string; restart: { steps: string[]; justBeforeTheSpawn: NonNullable<GoldenCase['justBeforeTheSpawn']> }; continue: { why: string; cases: GoldenCase[] } }
  acknowledged: { why: string; cases: GoldenCase[] }
  noAck: { why: string; cases: GoldenCase[] }
  failedSpawn: { why: string; how: string; cases: GoldenCase[] }
  box: { why: string; code: string; keys: Json; buttons: string[]; parentWindow: null; cases: BoxCase[] }
}>('after-lock.json')
interface SpawnRow {
  why: string
  file: string
  args: string[]
  options: Json
  optionsNeverSet?: string[]
  commandLine?: string
  commandLineNote?: string
}
interface SpawnVector {
  id: string
  os?: Os
  why?: string
  note?: string
  given?: string
  SystemRoot?: string | null
  file?: string
  ComSpec?: string
  class?: string
  spawnTried?: boolean
  at?: Record<string, 'x' | 'no-x' | 'dir' | null>
  sh?: string
  root?: string
  cwd?: string
  env?: Record<string, string>
  in?: Record<string, string>
  out?: Record<string, string>
  cwdLength?: number
}
const SPAWN = golden<{
  spawn: Record<Os, SpawnRow>
  systemRoot: { why: string; vectors: SpawnVector[] }
  shell: { why: string; how: string; vectors: SpawnVector[] }
  cwd: { why: string; vectors: SpawnVector[] }
  env: { why: string; dropPrefixes: string[]; dropNames: string[]; win32Sets: Record<string, string>; how: string; vectors: SpawnVector[] }
  classes: { why: string; list: string[]; vectors: SpawnVector[] }
}>('spawn.json')
interface FileVector {
  id: string
  why: string
  os: Os
  pid: number
  version: string
  nowMs: number
  uptimeSeconds: number
  text: string
}
interface ContinueVector {
  id: string
  why: string
  before: { text?: string; hex?: string } | null
  journal?: string
  staged?: string | null
  after: { lines: string[]; eol: string }
  logVersion?: string
  lastResult?: string[]
}
const FILE = golden<{
  written: { why: string; order: string[]; form: string; through: string; neverWritten: string[] }
  restart: FileVector[]
  boot: Json
  continue: { why: string; how: string; cases: ContinueVector[] }
}>('handoff-file.json')

const PID = 4242
/** The pid handoff-file.json's `continue` names for the app that continues. */
const CONTINUE_PID = 9001
const DEAD_PID = 41_999
const BOOT = 1_780_996_400
const OTHER_OS: Record<Os, Os> = { win32: 'linux', darwin: 'win32', linux: 'darwin' }
const HOST_IS_WIN32 = process.platform === 'win32'

const fill = (text: string, os: Os, pid = PID): string =>
  text
    .replaceAll('{script}', BASES.scriptOf[os])
    .replaceAll('{other.os}', OTHER_OS[os])
    .replaceAll('{os}', os)
    .replaceAll('{pid.dead}', String(DEAD_PID))
    .replaceAll('{pid}', String(pid))
    .replace(/\{boot([+-]\d+)?\}/g, (_m, d: string | undefined) => String(BOOT + Number(d ?? 0)))
const shape = (pattern: string): RegExp =>
  new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('<token16>', '[0-9a-f]{16}').replaceAll('<n>', '([0-9]+)')}$`)
const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const hostsOf = (c: { host?: { os?: Os | Os[] } }): readonly Os[] => (c.host?.os === undefined ? OSES : Array.isArray(c.host.os) ? c.host.os : [c.host.os])
const lf = (lines: readonly string[], os: Os, pid = PID): string => lines.map((l) => `${fill(l, os, pid)}\n`).join('')

// ---- the drive (the shared schema's words; the same builder as updates-handoff.test.ts's, no shared helper: Q15)

interface Drive {
  root: string
  at(rel: string): string
  rel(path: string): string
}
const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
  seams.tokens.length = 0
})

/** A scratch drive root; with `length`, a root so long that `<root>/updates/applying` has that many characters. */
function makeDrive(cwdLength?: number): Drive {
  const base = mkdtempSync(join(tmpdir(), 'hilbertraum-after-lock-'))
  made.push(base)
  let root = join(base, 'drive')
  if (cwdLength !== undefined) {
    const want = cwdLength - `${sep}updates${sep}applying`.length
    root = base
    for (let left = want - root.length; left > 0; left = want - root.length) {
      const n = left <= 201 ? left - 1 : left - 201 === 1 ? 199 : 200
      if (n < 1) throw new Error(`a root of ${want} characters cannot be made under ${base}`)
      root = join(root, 'k'.repeat(n))
    }
  }
  mkdirSync(root, { recursive: true })
  return { root, at: (rel) => join(root, ...rel.split('/')), rel: (path) => relative(root, path).split(sep).join('/') }
}

function entriesOf(base: string): Map<string, Entry | null> {
  const b = BASES.bases[base]
  if (b === undefined) throw new Error(`no base ${base}`)
  const out = b.extends ? entriesOf(b.extends) : new Map<string, Entry | null>()
  for (const [path, value] of Object.entries(b.entries)) setPath(out, path, value)
  return out
}
function setPath(entries: Map<string, Entry | null>, path: string, value: Entry | null): void {
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (value !== null) entries.set(path, value)
}
const memberBytes = (name: string): Buffer => Buffer.from(`${name}: a member of the test drive\n`.repeat(3), 'latin1')

/** `updates/staging/<v>/` as an import leaves it, as far as the hand-off reads it: files/ and staged.json. */
function writeStaged(drive: Drive, rel: string, version: string): void {
  const dir = drive.at(rel)
  mkdirSync(join(dir, 'files'), { recursive: true })
  const files = BASES.members.map((member) => {
    const name = member.replace('1.1.0', version)
    const bytes = memberBytes(name)
    writeFileSync(join(dir, 'files', name), bytes)
    return { name, size: bytes.length, sha256: sha(bytes) }
  })
  writeFileSync(join(dir, 'staged.json'), JSON.stringify({ format: 1, version, files }))
}

function writeEntry(drive: Drive, os: Os, rawPath: string, spec: Entry): void {
  const path = drive.at(fill(rawPath, os))
  mkdirSync(dirname(path), { recursive: true })
  if (spec.dir === true) mkdirSync(path, { recursive: true })
  else if (typeof spec.text === 'string') writeFileSync(path, Buffer.from(fill(spec.text, os), 'latin1'))
  else if (Array.isArray(spec.lines)) writeFileSync(path, Buffer.from(spec.lines.map((l) => fill(l, os) + (spec.eol === 'crlf' ? '\r\n' : '\n')).join(''), 'latin1'))
  else if (typeof spec.hex === 'string') writeFileSync(path, Buffer.from(spec.hex, 'hex'))
  else if (spec.empty === true) writeFileSync(path, '')
  else if (typeof spec.file === 'string') writeFileSync(path, Buffer.from(`file ${spec.file}\n`, 'latin1'))
  else if (typeof spec.script === 'string') writeFileSync(path, memberBytes(spec.script))
  else if (spec.stagedUpdate !== undefined) writeStaged(drive, fill(rawPath, os), spec.stagedUpdate.version)
  else throw new Error(`an entry this file does not build: ${JSON.stringify(spec)}`)
}

function buildDrive(drive: Drive, os: Os, base: string, set: Record<string, Entry | null> = {}): void {
  const entries = entriesOf(base)
  for (const [raw, value] of Object.entries(set)) setPath(entries, fill(raw, os), value)
  for (const [path, spec] of [...entries].sort(([a], [b]) => a.localeCompare(b))) if (spec !== null) writeEntry(drive, os, path, spec)
}

/** Every path under the root: a folder, or its file's SHA-256. */
function treeOf(drive: Drive): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name)
      if (lstatSync(path).isDirectory()) {
        out.set(drive.rel(path), 'dir')
        walk(path)
      } else out.set(drive.rel(path), sha(readFileSync(path)))
    }
  }
  walk(drive.root)
  return out
}
const subtree = (tree: Map<string, string>, rel: string): Array<[string, string]> => [...tree].filter(([k]) => k === rel || k.startsWith(`${rel}/`))

/** updates/applying/ as the spawn met it: each name, its bytes (or a folder). */
function folderAt(dir: string): Map<string, Buffer | 'dir'> | null {
  if (!existsSync(dir)) return null
  return new Map(readdirSync(dir).sort().map((name) => [name, lstatSync(join(dir, name)).isDirectory() ? ('dir' as const) : readFileSync(join(dir, name))]))
}

// ---- the files, through a recorder (every call named `<op> <drive-relative path>`)

interface Recorder {
  calls: string[]
  faults: Fault[]
  hooks: Array<(call: string) => void>
}
const failure = (code: string, syscall: string): Error => Object.assign(new Error(`injected ${code}`), { code, syscall })

function recordingFs(drive: Drive, rec: Recorder): StagingFileSystem {
  const real = NODE_STAGING_FS
  const check = (op: string, path: string, suffix = ''): void => {
    const rel = drive.rel(path)
    const call = `${op} ${rel}${suffix}`
    rec.calls.push(call)
    for (const hook of rec.hooks) hook(call)
    const f = rec.faults.find((x) => x.op === op && x.path === rel)
    if (f) throw failure(f.code, f.syscall)
  }
  const isFolder = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory()
    } catch {
      return false
    }
  }
  return {
    ...real,
    lstat: async (p) => (check('lstat', p), real.lstat(p)),
    readdir: async (p) => (check('readdir', p), real.readdir(p)),
    mkdir: async (p) => (check('mkdir', p), real.mkdir(p)),
    rmdir: async (p) => (check('rmdir', p), real.rmdir(p)),
    unlink: async (p) => (check('unlink', p), real.unlink(p)),
    rename: async (a, b) => (check('rename', a), real.rename(a, b)),
    open: async (p, flags) => {
      const folder = isFolder(p)
      check(folder ? 'opendir' : 'open', p, flags === 'wx' ? ' wx' : '')
      // Windows cannot open a folder: there the folder's fsync (macOS and Linux only) is recorded and answered.
      if (folder && HOST_IS_WIN32)
        return {
          stat: () => real.lstat(p),
          read: async () => ({ bytesRead: 0 }),
          write: async () => ({ bytesWritten: 0 }),
          sync: async () => check('sync', p),
          close: async () => check('close', p)
        }
      const h = await real.open(p, flags)
      return {
        stat: () => h.stat(),
        read: async (b, off, len, pos) => (check('read', p), h.read(b, off, len, pos)),
        write: async (b, off, len) => (check('write', p), h.write(b, off, len)),
        sync: async () => (check('sync', p), h.sync()),
        close: async () => (check('close', p), h.close())
      }
    }
  }
}

// ---- the hand-off after a `clean` lock, through the quit's lifecycle

interface Box {
  shown: number
  closed: number | null
  by: 'signal' | 'user' | null
}
interface SpawnCall {
  file: string
  args: string[]
  options: HandoffSpawnOptions
  at: number
}
type SpawnAs = { ok: true } | { error: string; pidUndefined?: boolean } | { throws: string }
type ShellAt = 'x' | 'no-x' | 'dir' | null

interface Knobs {
  os: Os
  plan: HandOffPlan
  pid?: number
  boot?: number
  env?: Readonly<Record<string, string | undefined>>
  shells?: Readonly<Record<string, ShellAt>>
  spawn?: SpawnAs
  /** Milliseconds after the spawn at which the script creates `started`; null: never. Default 250. */
  startedAfter?: number | null
  /** Milliseconds after the box is shown at which `started` appears. */
  startedAfterBox?: number
  /** `started` stands from the spawn on, whatever the spawn does (a start file's resume that began in the new folder once
   *  the scripts were written; T7.8 review 1 F1). */
  startedAtSpawn?: boolean
  /** Milliseconds after the box is shown at which the user presses OK. */
  boxClosedAfter?: number
  faults?: Fault[]
  /** The shell file is gone once the spawn is tried (the ENOENT that is `no-shell`). */
  shellGoneAtSpawn?: boolean
  outcome?: LockOutcome
  /** Called with every call made (the files', `spawn`, `box`), the quit at hand: the legs' signals and second quits. */
  onCall?: (call: string, q: Quit) => void
  /** Runs inside the teardown, before it tells the lock's result. */
  duringTeardown?: (q: Quit) => void
  /** Runs inside `app.exit` (Electron's `quit` that the exit emits on Linux). */
  onExit?: (q: Quit) => void
}

interface Quit {
  lifecycle: AppLifecycleHandlers
  exits: number[]
  exitAt: number[]
  calls: string[]
  spawns: SpawnCall[]
  lines: string[]
  reports: string[]
  /** Each report's cause, in step with `reports` (fix round 1, A-m3: the real cause, never a bare symbol). */
  causes: Array<ImportIoCause | null>
  boxes: Box[]
  atSpawn: Map<string, Buffer | 'dir'> | null
  clock: { now: number }
  outcomes: LockOutcome[]
  prevented: number
}

const DEFAULT_ENV: Record<Os, Record<string, string>> = {
  win32: { SystemRoot: 'C:\\WINDOWS', Path: 'C:\\WINDOWS\\system32;C:\\WINDOWS' },
  darwin: { PATH: '/usr/bin:/bin', HOME: '/Users/user' },
  linux: { PATH: '/usr/bin:/bin', HOME: '/home/user' }
}
const ALL_SHELLS: Record<string, ShellAt> = { '/bin/bash': 'x', '/usr/bin/bash': 'x', '/bin/sh': 'x' }
const quietLog = { error: () => undefined, info: () => undefined }

/** One line as the appender frames it for `os`, its time field left out (the goldens hold none). */
function lineOf(event: UpdateLogEvent, fields: readonly UpdateLogField[], os: Os): string {
  const line = formatRegisteredLine(event, fields, { platform: os, now: new Date(Date.UTC(2026, 11, 1)) })
  return line === null ? `a line the frame refused: ${event}` : line.replace(/ t=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, '')
}

/** The quit with an armed hand-off: `will-quit`, the teardown (its lock answers `outcome`, by default `clean`), the hand-off, the exit. */
async function quitWith(drive: Drive, k: Knobs): Promise<Quit> {
  const clock = { now: 1_000_000 }
  const due: Array<{ at: number; run: () => void }> = []
  const schedule = (at: number, run: () => void): void => void due.push({ at, run })
  const runDue = (): void => {
    for (;;) {
      due.sort((a, b) => a.at - b.at)
      const next = due[0]
      if (next === undefined || next.at > clock.now) return
      due.shift()
      next.run()
    }
  }
  const applying = drive.at('updates/applying')
  const createStarted = (): void => writeFileSync(join(applying, 'started'), '')
  const rec: Recorder = { calls: [], faults: k.faults ?? [], hooks: [] }
  const q = {
    exits: [] as number[],
    exitAt: [] as number[],
    calls: rec.calls,
    spawns: [] as SpawnCall[],
    lines: [] as string[],
    reports: [] as string[],
    causes: [] as Array<ImportIoCause | null>,
    boxes: [] as Box[],
    atSpawn: null as Map<string, Buffer | 'dir'> | null,
    clock,
    outcomes: [] as LockOutcome[],
    prevented: 0
  } as Quit
  const note = (call: string): void => {
    rec.calls.push(call)
    k.onCall?.(call, q)
  }
  rec.hooks.push((call) => k.onCall?.(call, q))
  let shellGone = false
  const parts: AfterLockParts = {
    pid: k.pid ?? PID,
    env: () => k.env ?? DEFAULT_ENV[k.os],
    stat: async (path) => {
      // Told to the case (fix round 1, B-3: an end from the shell's lookup), not added to `calls`.
      k.onCall?.(`stat ${path}`, q)
      const at: ShellAt = shellGone ? null : k.os === 'win32' ? 'x' : ((k.shells ?? ALL_SHELLS)[path] ?? null)
      if (at === null) throw failure('ENOENT', 'stat')
      return { isFile: () => at !== 'dir', mode: at === 'x' ? 0o100755 : at === 'no-x' ? 0o100644 : 0o040755 }
    },
    delay: async (ms) => {
      clock.now += ms
      runDue()
      await new Promise<void>((resolve) => setImmediate(resolve))
    },
    box: (signal) =>
      new Promise<void>((resolve) => {
        const box: Box = { shown: clock.now, closed: null, by: null }
        q.boxes.push(box)
        note('box')
        const close = (by: 'signal' | 'user'): void => {
          if (box.closed === null) {
            box.closed = clock.now
            box.by = by
          }
          resolve()
        }
        signal.addEventListener('abort', () => close('signal'))
        if (k.boxClosedAfter !== undefined) schedule(box.shown + k.boxClosedAfter, () => close('user'))
        if (k.startedAfterBox !== undefined) schedule(box.shown + k.startedAfterBox, createStarted)
      }),
    spawn: (file, args, options) => {
      q.spawns.push({ file, args: [...args], options, at: clock.now })
      q.atSpawn = folderAt(applying)
      note('spawn')
      if (k.startedAtSpawn === true) createStarted()
      if (k.shellGoneAtSpawn) shellGone = true
      const as = k.spawn ?? { ok: true }
      if ('throws' in as) throw Object.assign(new Error(`spawn ${as.throws}`), { code: as.throws, syscall: 'spawn' })
      const child = new EventEmitter() as EventEmitter & { pid?: number }
      if ('error' in as) {
        // Node's own way: `pid` undefined right after spawn(), the `error` event on the next tick.
        process.nextTick(() => child.emit('error', Object.assign(new Error(`spawn ${file} ${as.error}`), { code: as.error, syscall: `spawn ${file}`, path: file })))
      } else {
        child.pid = 7_001
        process.nextTick(() => child.emit('spawn'))
        const after = k.startedAfter === undefined ? 250 : k.startedAfter
        if (after === 0) createStarted()
        else if (after !== null) schedule(clock.now + after, createStarted)
      }
      return child as unknown as SpawnedChild
    }
  }
  let running: Promise<void> | null = null
  const lifecycle = createAppLifecycleHandlers({
    performShutdown: async (tell) => {
      note('teardown')
      k.duringTeardown?.(q)
      tell?.(k.outcome ?? 'clean')
    },
    emergencyLock: () => {
      note('emergency-lock')
      return 'clean'
    },
    exit: (code) => {
      q.exits.push(code)
      q.exitAt.push(clock.now)
      note('exit')
      k.onExit?.(q)
    },
    createWindow: () => note('createWindow'),
    mainWindowCount: () => 0,
    platform: k.os,
    quit: () => note('app.quit'),
    killSidecarChildren: () => note('reap'),
    log: quietLog
  })
  q.lifecycle = lifecycle
  const handoff: LifecycleHandoff = {
    afterLock: (outcome, control) => {
      q.outcomes.push(outcome)
      if (outcome !== 'clean') return Promise.resolve()
      running = handOff({
        ctx: { root: drive.root, platform: k.os, fs: recordingFs(drive, rec) },
        updatesDir: drive.at('updates'),
        plan: k.plan,
        computer: { os: k.os, boot: k.boot ?? BOOT },
        parts,
        monotonic: () => clock.now,
        line: (event, fields) => void q.lines.push(lineOf(event, fields, k.os)),
        report: (reason, cause) => {
          q.reports.push(reason)
          q.causes.push(cause)
        },
        control
      })
      return running
    },
    calledOff: () => note('calledOff')
  }
  lifecycle.armHandoff(handoff)
  willQuit(q)
  await until(() => q.exits.length > 0, 'the app exits')
  // The hand-off after an exit that came first (an end request after the spawn) ends too: nothing outlives the row.
  if (running !== null) await running
  return q
}
const willQuit = (q: Quit): void => q.lifecycle.onWillQuit({ preventDefault: () => void q.prevented++ })

const restartScripts = (): Map<string, VerifiedScript> => new Map(['apply.cmd', 'apply.sh'].map((name) => [name, { kind: 'bytes' as const, bytes: memberBytes(name) }]))
const RESTART = (): HandOffPlan => ({ action: 'restart', version: '1.1.0', logVersion: '1.1.0', scripts: restartScripts() })
const CONTINUE = (version: string | null = '1.1.0'): HandOffPlan => ({ action: 'continue', version, logVersion: version ?? 'unknown', scripts: null })

// ---- holding an end against `expect`

function expectLog(q: Quit, want: readonly string[], os: Os, label: string): void {
  expect(q.lines.length, `${label}: the lines ${JSON.stringify(q.lines)}`).toBe(want.length)
  want.forEach((line, i) => expect(q.lines[i], label).toMatch(shape(fill(line, os))))
}
function appendedLastResult(drive: Drive, before: string): string[] {
  const path = drive.at('updates/last-result.txt')
  const now = existsSync(path) ? readFileSync(path, 'latin1') : ''
  expect(now.startsWith(before), 'last-result.txt is only appended to').toBe(true)
  return now.slice(before.length).split('\n').filter((l) => l !== '')
}
const lastResultText = (drive: Drive): string => (existsSync(drive.at('updates/last-result.txt')) ? readFileSync(drive.at('updates/last-result.txt'), 'latin1') : '')

/** `after.paths`: `unchanged` is the path as before the event, or (a path the hand-off made) as the spawn met it. */
function expectAfter(drive: Drive, before: Map<string, string>, q: Quit, paths: Record<string, PathWant>, os: Os, label: string): void {
  const now = treeOf(drive)
  for (const [raw, want] of Object.entries(paths)) {
    const rel = fill(raw, os)
    if (want.absent === true) expect(existsSync(drive.at(rel)), `${label}: ${rel} absent`).toBe(false)
    else if (want.empty === true) expect(readFileSync(drive.at(rel)).length, `${label}: ${rel} empty`).toBe(0)
    else if (want.unchanged === true) {
      if (before.has(rel)) expect(subtree(now, rel), `${label}: ${rel} unchanged`).toEqual(subtree(before, rel))
      else {
        const name = rel.slice('updates/applying/'.length)
        const met = q.atSpawn?.get(name)
        expect(met, `${label}: ${rel} was there at the spawn`).toBeInstanceOf(Buffer)
        expect(now.get(rel), `${label}: ${rel} as the spawn met it`).toBe(sha(met as Buffer))
      }
    }
  }
}

/** `justBeforeTheSpawn.paths`, read off updates/applying/ as the spawn met it. */
function expectAtSpawn(drive: Drive, before: Map<string, string>, q: Quit, paths: Record<string, PathWant>, os: Os, label: string): void {
  for (const [raw, want] of Object.entries(paths)) {
    const rel = fill(raw, os)
    if (rel === 'updates/staging/1.1.0') {
      expect(subtree(treeOf(drive), rel), `${label}: ${rel}`).toEqual(subtree(before, rel))
      continue
    }
    const met = q.atSpawn?.get(rel.slice('updates/applying/'.length))
    if (want.absent === true) expect(met, `${label}: ${rel}`).toBeUndefined()
    else if (want.empty === true) expect(met, `${label}: ${rel}`).toEqual(Buffer.alloc(0))
    else if (want.unchanged === true) expect(met === undefined || met === 'dir' ? met : sha(met), `${label}: ${rel}`).toBe(before.get(rel))
    else if (want.sameBytesAs !== undefined) expect(met, `${label}: ${rel}`).toEqual(readFileSync(drive.at(fill(want.sameBytesAs, os))))
    else if (want.lines !== undefined) expect((met as Buffer).toString('latin1'), `${label}: ${rel}`).toBe(lf(want.lines, os))
  }
}

/** The write order's steps, as the golden names them, read off the calls in the order they were made. */
function stepsOf(calls: readonly string[]): string[] {
  const out: string[] = []
  let spawned = false
  for (const call of calls) {
    const [op, rel = ''] = call.split(' ')
    let step: string | null = null
    if (op === 'mkdir' && rel === 'updates/applying') step = 'mkdir updates/applying'
    else if (rel.startsWith('updates/applying/') && rel.endsWith('.tmp')) {
      const name = rel.slice('updates/applying/'.length, -'.tmp'.length)
      step = `updates/applying/${name} through ${name}.tmp`
    } else if (/^updates\/applying\/finish-\d$/.test(rel) && !spawned) step = rel
    else if (op === 'opendir' || ((op === 'sync' || op === 'close') && (rel === 'updates/applying' || rel === 'updates'))) step = 'darwin and linux: fsync updates/applying, then updates'
    else if (call === 'spawn') {
      step = 'spawn'
      spawned = true
    } else if (spawned && op === 'lstat' && rel === 'updates/applying/started') step = 'poll updates/applying/started'
    if (step !== null && out.at(-1) !== step) out.push(step)
  }
  return out
}
/** The calls on one `<name>.tmp`, by their op (a run of writes as one). */
const tempWriteOf = (calls: readonly string[], name: string): string[] =>
  calls
    .filter((c) => c.split(' ')[1] === `updates/applying/${name}.tmp`)
    .map((c) => (c.endsWith(' wx') ? 'open wx' : c.split(' ')[0]!))
    .filter((op, i, all) => op !== 'write' || all[i - 1] !== 'write')
const TEMP_WRITE = ['lstat', 'open wx', 'write', 'sync', 'close', 'rename']
const FOLDER_SYNCS = ['opendir updates/applying', 'sync updates/applying', 'close updates/applying', 'opendir updates', 'sync updates', 'close updates']
const folderSyncsOf = (calls: readonly string[]): string[] => calls.filter((c) => /^(opendir|sync|close) updates(\/applying)?$/.test(c))
const msOf = (q: Quit): number => Number(/ ms=(\d+)$/.exec(q.lines.find((l) => l.includes(' handoff-started ')) ?? '')?.[1])

// ---- the write order (after-lock.json `writeOrder`)

describe('the write order of updates/applying/ (after-lock.json `writeOrder`)', () => {
  const { steps, justBeforeTheSpawn } = AFTER.writeOrder.restart

  it.each(OSES)('restart on %s: mkdir, handoff.txt, apply.cmd, apply.sh, finish-1, the folder fsyncs on macOS and Linux only, the spawn, the poll', async (os) => {
    const drive = makeDrive()
    buildDrive(drive, os, 'staged')
    const before = treeOf(drive)
    const q = await quitWith(drive, { os, plan: RESTART() })
    expect(stepsOf(q.calls)).toEqual(os === 'win32' ? steps.filter((s) => !s.startsWith('darwin and linux')) : steps)
    // Each file through its temp: whatever stood at the temp name tested first, `wx`, written, fsynced, closed, renamed.
    for (const name of ['handoff.txt', 'apply.cmd', 'apply.sh']) expect(tempWriteOf(q.calls, name), name).toEqual(TEMP_WRITE)
    // macOS and Linux: updates/applying/ fsynced, then updates/; Windows: neither.
    expect(folderSyncsOf(q.calls)).toEqual(os === 'win32' ? [] : FOLDER_SYNCS)
    expect([...(q.atSpawn?.keys() ?? [])]).toEqual(justBeforeTheSpawn.only?.['updates/applying'])
    expectAtSpawn(drive, before, q, justBeforeTheSpawn.paths ?? {}, os, `restart ${os}`)
    expect(q.exits).toEqual([0])
  })

  // §5.4 "`applying/` write order": at "Restart and update" the scripts are the bytes the re-hash read (the armed plan),
  // never a second read of files/: a files/ copy changed after the re-hash changes nothing that runs.
  it('restart writes the scripts the re-hash verified, not what files/ holds at the write', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'staged')
    writeFileSync(drive.at('updates/staging/1.1.0/files/apply.cmd'), Buffer.from('changed after the re-hash\r\n', 'latin1'))
    const q = await quitWith(drive, { os: 'win32', plan: RESTART() })
    expect(q.atSpawn?.get('apply.cmd')).toEqual(memberBytes('apply.cmd'))
    expect(q.calls.filter((c) => c.includes('updates/staging/'))).toEqual([])
  })

  // A failed "Restart and update" takes off the folder it made, and only that one: an updates/applying/ that came to
  // stand there meanwhile (this drive in another computer, a second app) is another update in progress.
  it.each(OSES)('restart where updates/applying/ stands already (%s): its mkdir answers EEXIST, write-failed, no spawn, the folder as it was', async (os) => {
    const drive = makeDrive()
    buildDrive(drive, os, 'applying')
    const before = filesOf(drive.at('updates/applying'))
    const q = await quitWith(drive, { os, plan: RESTART() })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE(os)])
    expect(q.causes).toEqual([{ code: 'EEXIST', syscall: 'mkdir' }])
    expect(filesOf(drive.at('updates/applying')), 'nothing written into it, nothing removed').toEqual(before)
    expect(q.exits).toEqual([0])
  })

  // §5.4 "`applying/` write order": a script over 1 MiB is read again from files/ and hashed while it is written.
  it.each<[string, boolean]>([
    ['its hash is its verified entry\u{2019}s: written', true],
    ['another hash at the write (cl-big-script-hash-differs): write-failed, no spawn, the folder removed', false]
  ])('an apply.sh over 1 MiB, %s', async (_label, same) => {
    const drive = makeDrive()
    buildDrive(drive, 'linux', 'staged')
    const big = Buffer.alloc(1_048_577, 0x23)
    const path = drive.at('updates/staging/1.1.0/files/apply.sh')
    writeFileSync(path, big)
    const scripts = restartScripts()
    scripts.set('apply.sh', { kind: 'big', size: big.length, sha256: sha(big) })
    if (!same) writeFileSync(path, Buffer.concat([big.subarray(0, -1), Buffer.from([0x24])]))
    const q = await quitWith(drive, { os: 'linux', plan: { ...RESTART(), scripts } })
    if (same) {
      expect(q.atSpawn?.get('apply.sh')).toEqual(big)
      expect(q.calls.filter((c) => c === 'read updates/staging/1.1.0/files/apply.sh').length).toBe(2) // two 1 MiB slices
    } else {
      expect(q.spawns).toEqual([])
      expectLog(q, ['r1-app {os} handoff-failed version=1.1.0 class=write-failed code=UPD-HELPER-BLOCKED'], 'linux', 'big')
      expect(existsSync(drive.at('updates/applying'))).toBe(false)
    }
  })

  for (const c of AFTER.writeOrder.continue.cases)
    for (const os of hostsOf(c))
      it(`${c.id} (${os})`, async () => {
        const drive = makeDrive()
        buildDrive(drive, os, c.drive!.base, c.drive!.set)
        const before = treeOf(drive)
        const pid = c.justBeforeTheSpawn?.handoffFile !== undefined ? CONTINUE_PID : PID
        const q = await quitWith(drive, { os, plan: CONTINUE(), pid })
        if (c.expect?.spawns === true) expect(q.spawns).toHaveLength(1)
        // `only` (T7.8): the folder holds exactly these names at the spawn, no `<name>.tmp` left.
        const only = c.justBeforeTheSpawn?.only?.['updates/applying']
        if (only !== undefined) expect([...(q.atSpawn?.keys() ?? [])], `${c.id}: the names at the spawn`).toEqual(only)
        expectAtSpawn(drive, before, q, c.justBeforeTheSpawn?.paths ?? {}, os, c.id)
        const file = c.justBeforeTheSpawn?.handoffFile
        if (file !== undefined) {
          const ref = FILE.continue.cases.find((v) => `handoff-file.json ${v.id}` === file)
          expect(ref, file).toBeDefined()
          expect((q.atSpawn?.get('handoff.txt') as Buffer).toString('latin1')).toBe(lf(ref!.after.lines, os, CONTINUE_PID))
        }
        expect(q.exits).toEqual([0])
      })

  // §5.4 "Continue the update" (c): the lowest free finish-<n>, after the scripts.
  it.each<[string, string[], string]>([
    ['finish-1 there: finish-2', ['finish-1'], 'finish-2'],
    ['finish-2 there: finish-1 (the gap)', ['finish-2'], 'finish-1'],
    ['finish-1 and finish-2 there: finish-3', ['finish-1', 'finish-2'], 'finish-3']
  ])('continue, %s', async (_label, there, created) => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying', { 'updates/applying/finish-1': null })
    for (const name of there) writeFileSync(drive.at(`updates/applying/${name}`), '')
    const q = await quitWith(drive, { os: 'win32', plan: CONTINUE() })
    expect([...(q.atSpawn?.keys() ?? [])].filter((n) => n.startsWith('finish-')).sort()).toEqual([...there, created].sort())
    const opened = q.calls.filter((c) => /^open updates\/applying\/finish-\d wx$/.test(c))
    expect(opened).toEqual([`open updates/applying/${created} wx`])
    expect(q.calls.indexOf(opened[0]!)).toBeGreaterThan(q.calls.indexOf('rename updates/applying/handoff.txt.tmp'))
  })
})

// ---- the acknowledgement (after-lock.json `acknowledged`, `noAck`)

describe('the start acknowledgement (after-lock.json `acknowledged`)', () => {
  const KNOBS: Record<string, (os: Os) => Partial<Knobs> & { plan: HandOffPlan }> = {
    'ack-restart': () => ({ plan: RESTART() }),
    'ack-continue': () => ({ plan: CONTINUE() }),
    'ack-continue-started-cannot-be-deleted': () => ({ plan: CONTINUE() }),
    'ack-continue-no-usable-version': () => ({ plan: CONTINUE(null) })
  }
  for (const c of AFTER.acknowledged.cases)
    for (const os of hostsOf(c))
      it(`${c.id} (${os})`, async () => {
        const drive = makeDrive()
        buildDrive(drive, os, c.drive?.base ?? 'staged', c.drive?.set)
        const lastBefore = lastResultText(drive)
        const q = await quitWith(drive, { os, ...KNOBS[c.id]!(os), faults: c.faults })
        const e = c.expect!
        expectLog(q, e.log!, os, c.id)
        expect(appendedLastResult(drive, lastBefore)).toEqual(e.lastResult)
        expect(q.exits, 'one app.exit(0)').toEqual([0])
        if (e.window === null) expect(q.boxes).toEqual([])
        if (c.drive?.base === 'applying-started') expect(q.atSpawn?.has('started'), '`started` deleted before the spawn').toBe(c.faults !== undefined)
        if (e.waits === false) {
          // No poll after the spawn, no wait: the exit comes at the spawn's own moment.
          expect(q.calls.slice(q.calls.indexOf('spawn')).filter((call) => call === 'lstat updates/applying/started')).toEqual([])
          expect(q.exitAt[0]).toBe(q.spawns[0]!.at)
        } else {
          // The script made `started` 250 ms after the spawn: the poll at 300 ms (every 100 ms from the spawn) found it.
          expect(msOf(q)).toBe(300)
          if (e.msRange !== undefined) expect(msOf(q)).toBeGreaterThanOrEqual(e.msRange[0])
          expect(q.exitAt[0]! - q.spawns[0]!.at).toBe(300)
        }
      })

  it.each<[string, number, number | null]>([
    ['at the spawn itself: the first poll finds it, ms=0', 0, 0],
    ['at 10 s exactly: the last poll finds it, ms=10000', 10_000, 10_000],
    ['1 ms after 10 s: no poll finds it', 10_001, null]
  ])('`started` %s', async (_label, after, ms) => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'staged')
    const q = await quitWith(drive, { os: 'win32', plan: RESTART(), startedAfter: after })
    if (ms === null) expect(q.lines.at(-1)).toMatch(/ handoff-no-ack /)
    else expect(msOf(q)).toBe(ms)
    // One poll every 100 ms from the spawn, the last at 10 s (the box's own look for `started` comes after).
    const boxAt = q.calls.indexOf('box')
    const polls = q.calls.slice(q.calls.indexOf('spawn'), boxAt === -1 ? undefined : boxAt).filter((c) => c === 'lstat updates/applying/started').length
    expect(polls).toBe(ms === null ? 101 : ms / 100 + 1)
  })
})

describe('no acknowledgement (after-lock.json `noAck`)', () => {
  const KNOBS: Record<string, () => Partial<Knobs> & { plan: HandOffPlan }> = {
    'noack-restart': () => ({ plan: RESTART(), startedAfter: null }),
    'noack-continue': () => ({ plan: CONTINUE(), startedAfter: null }),
    'noack-started-appears-while-the-box-stands': () => ({ plan: RESTART(), startedAfter: null, startedAfterBox: 5_000 }),
    'noack-token-drawn-again': () => {
      seams.tokens.push(Buffer.from('00000000000000aa', 'hex'), Buffer.from('00000000000000bb', 'hex'), Buffer.from('00000000000000cc', 'hex'))
      return { plan: RESTART(), startedAfter: null }
    }
  }
  for (const c of AFTER.noAck.cases)
    for (const os of hostsOf(c))
      it(`${c.id} (${os})`, async () => {
        const drive = makeDrive()
        buildDrive(drive, os, c.drive?.base ?? 'staged', c.drive?.set)
        const before = treeOf(drive)
        const lastBefore = lastResultText(drive)
        const q = await quitWith(drive, { os, ...KNOBS[c.id]!() })
        const e = c.expect!
        if (e.log !== undefined) expectLog(q, e.log, os, c.id)
        const appended = appendedLastResult(drive, lastBefore)
        expect(appended.length, c.id).toBe(e.lastResult!.length)
        e.lastResult!.forEach((want, i) => expect(appended[i], c.id).toMatch(shape(fill(want, os))))
        if (e.after?.paths !== undefined) expectAfter(drive, before, q, e.after.paths, os, c.id)
        expect(q.exits, 'one app.exit(0)').toEqual([0])
        if (e.box !== undefined) {
          expect(q.boxes, 'one box').toHaveLength(1)
          const box = q.boxes[0]!
          // Shown once the last poll (10 s after the spawn) found no `started`, the helper-blocked line and no-ack written.
          expect(box.shown - q.spawns[0]!.at).toBe(10_000)
          if (e.box === 'shown') expect([box.by, box.closed! - box.shown]).toEqual(['signal', 60_000])
          else expect([box.by, box.closed! - box.shown, q.exitAt[0]! - box.shown]).toEqual(['signal', 5_000, 5_000])
        }
      })

  it('the helper-blocked line once, before the no-ack line: one draw past the two kept tokens, and the box after both', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'staged')
    const q = await quitWith(drive, { os: 'win32', plan: RESTART(), startedAfter: null })
    expect(appendedLastResult(drive, '')).toHaveLength(1)
    const boxAt = q.calls.indexOf('box')
    const lastPoll = q.calls.slice(0, boxAt).lastIndexOf('lstat updates/applying/started')
    const helper = q.calls.findIndex((c) => c === 'open updates/last-result.txt')
    expect(helper).toBeGreaterThan(lastPoll)
    expect(boxAt).toBeGreaterThan(helper)
    expect(q.lines.at(-1)).toMatch(/ handoff-no-ack /)
  })
})

// ---- a failed spawn (after-lock.json `failedSpawn`)

describe('a failed spawn (after-lock.json `failedSpawn`)', () => {
  const KNOBS: Record<string, (os: Os) => Partial<Knobs> & { plan: HandOffPlan; cwdLength?: number }> = {
    'fs-restart-blocked': () => ({ plan: RESTART(), spawn: { error: 'EPERM' } }),
    'fs-restart-spawn-failed': () => ({ plan: RESTART(), spawn: { error: 'EMFILE' } }),
    'fs-restart-cwd-missing-or-too-long': () => ({ plan: RESTART(), spawn: { error: 'ENOENT' } }),
    'fs-restart-no-shell-win32': () => ({ plan: RESTART(), env: { Path: 'C:\\WINDOWS\\system32' } }),
    'fs-restart-no-shell-posix': () => ({ plan: RESTART(), shells: { '/bin/bash': null, '/usr/bin/bash': null, '/bin/sh': null } }),
    'fs-restart-cwd-too-long': () => ({ plan: RESTART(), cwdLength: 259 }),
    'fs-restart-write-failed': () => ({ plan: RESTART(), faults: [{ op: 'rename', path: 'updates/applying/apply.cmd.tmp', code: 'EIO', syscall: 'rename' }] }),
    'fs-continue-blocked-folder-stays': () => ({ plan: CONTINUE(), spawn: { error: 'EACCES' } }),
    'fs-restart-started-stands-folder-kept': () => ({ plan: RESTART(), spawn: { error: 'EPERM' }, startedAtSpawn: true })
  }
  const TRIED: Record<string, boolean> = {
    'fs-restart-blocked': true,
    'fs-restart-spawn-failed': true,
    'fs-restart-cwd-missing-or-too-long': true,
    'fs-continue-blocked-folder-stays': true,
    'fs-restart-started-stands-folder-kept': true
  }
  for (const c of AFTER.failedSpawn.cases)
    for (const os of hostsOf(c))
      it(`${c.id} (${os})`, async () => {
        const { cwdLength, ...knobs } = KNOBS[c.id]!(os)
        const drive = makeDrive(cwdLength)
        if (cwdLength !== undefined) expect(handoffCwd(os, drive.root)).toHaveLength(cwdLength)
        buildDrive(drive, os, c.drive?.base ?? 'staged', c.drive?.set)
        const before = treeOf(drive)
        const lastBefore = lastResultText(drive)
        const q = await quitWith(drive, { os, ...knobs })
        const e = c.expect!
        expectLog(q, e.log!, os, c.id)
        const appended = appendedLastResult(drive, lastBefore)
        expect(appended.length, c.id).toBe(e.lastResult!.length)
        e.lastResult!.forEach((want, i) => expect(appended[i], c.id).toMatch(shape(fill(want, os))))
        expectAfter(drive, before, q, e.after!.paths!, os, c.id)
        expect(q.spawns.length, 'a spawn tried').toBe(TRIED[c.id] === true ? 1 : 0)
        // The box until it is dismissed, at most 60 s (nobody closes it here), then the one exit.
        expect(q.boxes.map((b) => [b.by, b.closed! - b.shown])).toEqual([['signal', 60_000]])
        expect(q.exits).toEqual([0])
        expect(q.exitAt[0]).toBe(q.boxes[0]!.closed)
      })
})

// ---- the box (after-lock.json `box`; its keys and its missing parent: update-service-deps.test.ts)

describe('the helper-blocked box (after-lock.json `box`)', () => {
  const KNOBS: Record<string, Partial<Knobs> & { plan: HandOffPlan }> = {
    'box-closed-by-the-user': { plan: RESTART(), spawn: { error: 'EPERM' }, boxClosedAfter: 3_000 },
    'box-60-s': { plan: RESTART(), spawn: { error: 'EPERM' } },
    'box-started-appears': { plan: RESTART(), startedAfter: null, startedAfterBox: 2_550 }
  }
  const CLOSED: Record<string, ['signal' | 'user', number]> = {
    'box-closed-by-the-user': ['user', 3_000],
    'box-60-s': ['signal', 60_000],
    // Main looks every 100 ms: `started` made at 2.55 s is seen at 2.6 s.
    'box-started-appears': ['signal', 2_600]
  }
  it.each(AFTER.box.cases.map((c) => [c.id, c] as const))('%s', async (id, c) => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'staged')
    const q = await quitWith(drive, { os: 'win32', ...KNOBS[id]! })
    expect(q.boxes).toHaveLength(1)
    const box = q.boxes[0]!
    expect([box.by, box.closed! - box.shown]).toEqual(CLOSED[id])
    if (c.closesAfterSeconds !== undefined) expect(box.closed! - box.shown).toBe(c.closesAfterSeconds * 1000)
    // app.exit(0) once, as the box closes (at once, when `started` closed it).
    expect(q.exits).toEqual([0])
    expect(q.exitAt[0]).toBe(box.closed)
  })

  it('after a failed spawn a `started` that appears does not close the box: only after a missing acknowledgement (O-5)', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying')
    const q = await quitWith(drive, { os: 'win32', plan: CONTINUE(), spawn: { error: 'EPERM' }, startedAfterBox: 2_500 })
    expect(q.boxes.map((b) => [b.by, b.closed! - b.shown])).toEqual([['signal', 60_000]])
  })
})

// ---- the spawn (spawn.json)

/** A restart on `os` whose spawn succeeds and is acknowledged, with the knobs given: its one spawn call. */
async function spawnOf(os: Os, knobs: Partial<Knobs> = {}): Promise<{ q: Quit; drive: Drive }> {
  const drive = makeDrive()
  buildDrive(drive, os, 'staged')
  return { q: await quitWith(drive, { os, plan: RESTART(), ...knobs }), drive }
}

describe('the spawn (spawn.json `spawn`)', () => {
  it.each(OSES)('%s: the program, the arguments, the options and nothing else', async (os) => {
    const row = SPAWN.spawn[os]
    const { q, drive } = await spawnOf(os)
    expect(q.spawns).toHaveLength(1)
    const { file, args, options } = q.spawns[0]!
    const sh = '/bin/bash'
    expect(file).toBe(row.file.replace('{SystemRoot}', 'C:\\WINDOWS').replace('{sh}', sh))
    expect(args).toEqual(row.args.map((a) => fill(a, os)))
    // `{cwd}`: path.join(<root>, 'updates', 'applying') by the system's own rules (spawn.json `cwd`), spelled out here.
    const cwd = os === 'win32' ? `${drive.root.replaceAll('/', '\\')}\\updates\\applying` : `${drive.root}/updates/applying`
    const expected = Object.fromEntries(Object.entries(row.options).map(([key, value]) => [key, value === '{cwd}' ? cwd : value === '{env}' ? options.env : value]))
    expect(options).toStrictEqual(expected)
    for (const key of row.optionsNeverSet ?? []) expect(options, key).not.toHaveProperty(key)
    if (row.commandLine !== undefined) expect([file, ...args].join(' ')).toMatch(shape(row.commandLine.replace(/<pid>/, '<n>')))
  })
})

describe('the shell on Windows (spawn.json `systemRoot`)', () => {
  it.each(SPAWN.systemRoot.vectors.map((v) => [v.id, v] as const))('%s', async (_id, v) => {
    const env: Record<string, string> = { Path: 'C:\\WINDOWS\\system32' }
    if (typeof v.SystemRoot === 'string') env.SystemRoot = v.SystemRoot
    const { q } = await spawnOf('win32', { env })
    expect(q.spawns.length).toBe(v.spawnTried === false ? 0 : 1)
    if (v.class !== undefined) expect(q.lines).toEqual([`r1-app win32 handoff-failed version=1.1.0 class=${v.class} code=UPD-HELPER-BLOCKED`])
    else {
      expect(q.spawns[0]!.file).toBe(v.file)
      expect(q.spawns[0]!.options.env.ComSpec).toBe(v.ComSpec)
    }
  })

  // The sheet's unsettled cases (rulings Q12, the builder's reading): a `SystemRoot` with no drive letter is no shell
  // (a rooted path would resolve on the drive the app runs from); a trailing backslash is joined away; the name is read
  // without case, as Windows reads it.
  it.each<[string, Record<string, string>, string | null]>([
    ['a rooted path with no drive letter: no-shell', { SystemRoot: '\\WINDOWS' }, null],
    ['a network path: no-shell', { SystemRoot: '\\\\server\\share\\WINDOWS' }, null],
    ['a trailing backslash: joined away', { SystemRoot: 'C:\\WINDOWS\\' }, 'C:\\WINDOWS\\System32\\cmd.exe'],
    ['stored as SYSTEMROOT: read without case', { SYSTEMROOT: 'D:\\Win11' }, 'D:\\Win11\\System32\\cmd.exe']
  ])('reading: %s', async (_label, env, file) => {
    const { q } = await spawnOf('win32', { env })
    expect(q.spawns.map((s) => s.file)).toEqual(file === null ? [] : [file])
  })
})

describe('the shell on macOS and Linux (spawn.json `shell`)', () => {
  for (const v of SPAWN.shell.vectors)
    it.each<Os>(['darwin', 'linux'])(`${v.id} (%s)`, async (os) => {
      const { q } = await spawnOf(os, { shells: v.at })
      expect(q.spawns.length).toBe(v.spawnTried === false ? 0 : 1)
      if (v.class !== undefined) expect(q.lines).toEqual([`r1-app ${os} handoff-failed version=1.1.0 class=${v.class} code=UPD-HELPER-BLOCKED`])
      else expect(q.spawns[0]!.file).toBe(v.sh)
    })
})

describe('the working folder (spawn.json `cwd`)', () => {
  it.each(SPAWN.cwd.vectors.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    expect(handoffCwd(v.os!, v.root!)).toBe(v.cwd)
  })
})

describe('the environment (spawn.json `env`)', () => {
  it.each(SPAWN.env.vectors.map((v) => [v.id, v] as const))('%s: exactly the names and values kept and set', async (_id, v) => {
    const { q } = await spawnOf(v.os!, { env: v.in })
    expect(q.spawns[0]!.options.env).toStrictEqual(v.out)
  })
})

describe('the failed-spawn classes (spawn.json `classes`)', () => {
  const KNOBS: Record<string, Partial<Knobs> & { cwdLength?: number }> = {
    'cl-cwd-258': { cwdLength: 258 },
    'cl-cwd-259': { cwdLength: 259 },
    'cl-cwd-259-linux': { cwdLength: 259 },
    'cl-cwd-1000-darwin': { cwdLength: 1000 },
    'cl-pid-undefined-enoent-shell-exists': { spawn: { error: 'ENOENT', pidUndefined: true } },
    'cl-error-event-enoent-shell-exists': { spawn: { error: 'ENOENT' } },
    'cl-enoent-shell-missing': { spawn: { error: 'ENOENT' }, shellGoneAtSpawn: true },
    'cl-eperm': { spawn: { error: 'EPERM' } },
    'cl-eacces': { spawn: { error: 'EACCES' } },
    'cl-other-code': { spawn: { error: 'EMFILE' } },
    'cl-unknown-code': { spawn: { error: 'UNKNOWN' } },
    'cl-write-after-teardown': { faults: [{ op: 'rename', path: 'updates/applying/handoff.txt.tmp', code: 'EIO', syscall: 'rename' }] }
  }
  it('the closed list is the events row\u{2019}s', () => {
    expect(SPAWN.classes.list).toEqual(['cwd-too-long', 'cwd-missing-or-too-long', 'blocked', 'no-shell', 'spawn-failed', 'finish-cap', 'write-failed'])
  })
  // A macOS host refuses a path of 1,024 bytes or more, counted after `/var` → `/private/var`: under a working folder of
  // 1,000 characters the drive this row builds (the release file at the root, the staged update) cannot be written
  // there (ENAMETOOLONG; PR-7b's second CI run). The spawn is the same fake on every host, so the row's darwin flavour
  // runs on the Linux and Windows hosts. _Was:_ run on every host.
  const hostCannotBuild = (v: { cwdLength?: number }): boolean => process.platform === 'darwin' && (v.cwdLength ?? 0) >= 1000
  for (const v of SPAWN.classes.vectors) {
    if (v.id === 'cl-big-script-hash-differs') continue // the write order's own row (an apply.sh over 1 MiB)
    for (const os of v.os === undefined ? OSES : [v.os])
      it.skipIf(hostCannotBuild(v))(`${v.id} (${os})`, async () => {
        const drive = makeDrive(KNOBS[v.id]?.cwdLength)
        if (v.cwdLength !== undefined) expect(handoffCwd(os, drive.root)).toHaveLength(v.cwdLength)
        const noFreeMarker = v.id === 'cl-no-free-marker'
        buildDrive(drive, os, noFreeMarker ? 'applying' : 'staged', noFreeMarker ? { 'updates/applying/finish-2': { empty: true }, 'updates/applying/finish-3': { empty: true } } : {})
        const q = await quitWith(drive, { os, plan: noFreeMarker ? CONTINUE() : RESTART(), ...KNOBS[v.id] })
        expect(q.spawns.length, 'a spawn tried').toBe(v.spawnTried ? 1 : 0)
        const failed = q.lines.filter((l) => l.includes(' handoff-failed '))
        expect(failed).toEqual(v.class === undefined ? [] : [`r1-app ${os} handoff-failed version=1.1.0 class=${v.class} code=UPD-HELPER-BLOCKED`])
        // A failed spawn logs no handoff-spawned line (the section's `how`).
        if (v.class !== undefined) expect(q.lines.filter((l) => l.includes(' handoff-spawned '))).toEqual([])
      })
  }
  it('a spawn() that throws at once is a failed spawn by its code too (EACCES: blocked), never a fault of the quit', async () => {
    const { q } = await spawnOf('linux', { spawn: { throws: 'EACCES' } })
    expect(q.lines).toEqual(['r1-app linux handoff-failed version=1.1.0 class=blocked code=UPD-HELPER-BLOCKED'])
    expect(q.reports).toEqual([])
  })
})

// ---- handoff.txt's bytes (handoff-file.json)

describe('handoff.txt at "Restart and update" (handoff-file.json `written`, `restart`)', () => {
  it.each(FILE.restart.map((v) => [v.id, v] as const))('%s: the whole file, its boot by the formula (bootSeconds)', async (_id, v) => {
    const drive = makeDrive()
    buildDrive(drive, v.os, 'staged')
    const plan: HandOffPlan = { action: 'restart', version: v.version, logVersion: v.version, scripts: restartScripts() }
    const q = await quitWith(drive, { os: v.os, plan, pid: v.pid, boot: bootSeconds(v.nowMs, v.uptimeSeconds) })
    const text = (q.atSpawn?.get('handoff.txt') as Buffer).toString('latin1')
    expect(text).toBe(v.text)
    // `written`: the five keys in the table's order, the form, through handoff.txt.tmp; no `mode`, no `to`.
    expect(text).toBe(FILE.written.form.replace('<pid>', String(v.pid)).replace('<version>', v.version).replace('<os>', v.os).replace('<boot>', String(bootSeconds(v.nowMs, v.uptimeSeconds))))
    expect(text.split('\n').filter((l) => l !== '').map((l) => l.split(' ')[0])).toEqual(FILE.written.order)
    expect(q.calls).toContain(`open ${FILE.written.through} wx`)
    expect(FILE.written.neverWritten.slice(0, 2).filter((key) => text.includes(`\n${key} `))).toEqual([])
  })
})

describe('handoff.txt at "Continue the update" (handoff-file.json `continue`)', () => {
  /** The version the service hands a continue (handoff.txt's usable one, else the one staged), as each case states it. */
  const versionOf = (v: ContinueVector): string | null => v.after.lines.find((l) => /^version[ \t]/.test(l))?.split(/[ \t]+/)[1] ?? null
  for (const v of FILE.continue.cases)
    for (const os of OSES)
      it(`${v.id} (${os})`, async () => {
        const drive = makeDrive()
        const set: Record<string, Entry | null> = { 'updates/applying/handoff.txt': v.before === null ? null : v.before }
        if (v.journal !== undefined) set['updates/applying/journal.txt'] = { lines: ['journal 1', `version ${v.journal}`, 'mode forward'], eol: 'lf' }
        if (v.staged === null) set['updates/staging'] = null
        buildDrive(drive, os, 'applying', set)
        const lastBefore = lastResultText(drive)
        const version = versionOf(v)
        const q = await quitWith(drive, { os, plan: CONTINUE(version), pid: CONTINUE_PID, startedAfter: v.lastResult === undefined ? 250 : null })
        expect((q.atSpawn?.get('handoff.txt') as Buffer).toString('latin1'), v.id).toBe(lf(v.after.lines, os, CONTINUE_PID))
        if (v.logVersion !== undefined) {
          // Nothing staged: the lines name version=unknown, and no helper-blocked line (it would name no version).
          expect(q.lines).toEqual([`r1-app ${os} handoff-spawned version=${v.logVersion}`, `r1-app ${os} handoff-no-ack version=${v.logVersion} code=UPD-HELPER-BLOCKED`])
          expect(appendedLastResult(drive, lastBefore)).toEqual(v.lastResult)
        }
      })

  // The sheet's unsettled case (rulings Q12, the builder's reading): what "Continue the update" keeps of an odd file.
  it.each<[string, string, string[]]>([
    ['CRLF line ends: one CR at a line\u{2019}s end removed, the kept lines written with LF', 'pid 111\r\nversion 1.1.0\r\nmode back\r\n', ['pid 9001', 'version 1.1.0', 'budget 30', 'os win32', `boot ${BOOT}`, 'mode back']],
    ['blank and empty lines dropped', 'pid 111\n\n   \nversion 1.1.0\nto 1.0.0\n', ['pid 9001', 'version 1.1.0', 'budget 30', 'os win32', `boot ${BOOT}`, 'to 1.0.0']],
    ['two version lines: the first kept in its place, the second among the other lines', 'version 1.1.0\nversion 1.2.0\n', ['pid 9001', 'version 1.1.0', 'budget 30', 'os win32', `boot ${BOOT}`, 'version 1.2.0']],
    ['an unusable version line: `version <staged>` in its place, the unusable one kept after the five', 'version not-a-version\nmode back\n', ['pid 9001', 'version 1.1.0', 'budget 30', 'os win32', `boot ${BOOT}`, 'version not-a-version', 'mode back']],
    ['no line end after the last line: read as a line', 'pid 111\nversion 1.1.0\nnote last', ['pid 9001', 'version 1.1.0', 'budget 30', 'os win32', `boot ${BOOT}`, 'note last']]
  ])('reading: %s', async (_label, before, after) => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying', { 'updates/applying/handoff.txt': { text: before } })
    const q = await quitWith(drive, { os: 'win32', plan: CONTINUE('1.1.0'), pid: CONTINUE_PID })
    expect((q.atSpawn?.get('handoff.txt') as Buffer).toString('latin1')).toBe(lf(after, 'win32', CONTINUE_PID))
  })

  it('a handoff.txt that cannot be read is a write failure: nothing rewritten, no spawn, the folder kept', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying')
    const before = readFileSync(drive.at('updates/applying/handoff.txt'))
    const q = await quitWith(drive, { os: 'win32', plan: CONTINUE(), faults: [{ op: 'read', path: 'updates/applying/handoff.txt', code: 'EIO', syscall: 'read' }] })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual(['r1-app win32 handoff-failed version=1.1.0 class=write-failed code=UPD-HELPER-BLOCKED'])
    expect(readFileSync(drive.at('updates/applying/handoff.txt'))).toEqual(before)
    expect(q.reports).toEqual(['a write of updates/applying/ after the lock failed'])
  })
})

// ---- the quit legs (the T7.1 sheet's table "The quit legs"; record §5.4 "Who hands off"; rulings Q11)

describe('the quit legs with an armed hand-off', () => {
  const restartOn = (os: Os = 'win32'): { drive: Drive } => {
    const drive = makeDrive()
    buildDrive(drive, os, 'staged')
    return { drive }
  }

  it('leg 1, will-quit: the teardown, the reap, then the hand-off, then one app.exit(0) (never a graceful quit)', async () => {
    const { drive } = restartOn()
    const q = await quitWith(drive, { os: 'win32', plan: RESTART() })
    const at = (call: string): number => q.calls.indexOf(call)
    expect(at('teardown')).toBeLessThan(at('reap'))
    expect(at('reap')).toBeLessThan(at('mkdir updates/applying'))
    expect(at('spawn')).toBeLessThan(at('exit'))
    expect(q.calls.filter((c) => c === 'exit' || c === 'app.quit')).toEqual(['exit'])
    expect(q.outcomes).toEqual(['clean'])
    expect(q.exits).toEqual([0])
  })

  it.each<[string, Partial<Knobs>, LockOutcome]>([
    ['working_copy_lost', { outcome: 'working_copy_lost' }, 'working_copy_lost'],
    ['failed', { outcome: 'failed' }, 'failed']
  ])('leg 1, a lock that answers %s: the hand-off is told so (it hands nothing off: updates-handoff.test.ts), and the app exits once', async (_label, knobs, told) => {
    const { drive } = restartOn()
    const q = await quitWith(drive, { os: 'win32', plan: RESTART(), ...knobs })
    expect(q.outcomes).toEqual([told])
    expect(existsSync(drive.at('updates/applying'))).toBe(false)
    expect(q.exits).toEqual([0])
  })

  it('leg 2: a second will-quit during the wait for `started` and during the box is prevented and ignored: one exit', async () => {
    const { drive } = restartOn()
    let during = 0
    const q = await quitWith(drive, {
      os: 'win32',
      plan: RESTART(),
      startedAfter: null,
      onCall: (call, quit) => {
        if ((call === 'lstat updates/applying/started' && during === 0) || (call === 'box' && during === 1)) {
          during++
          willQuit(quit)
        }
      }
    })
    expect(during).toBe(2)
    expect(q.prevented).toBe(3)
    expect(q.calls.filter((c) => c === 'teardown')).toHaveLength(1)
    expect(q.exits).toEqual([0])
    expect(q.boxes.map((b) => b.by)).toEqual(['signal'])
  })

  it.each<[string, Os]>([
    ['leg 5, Windows session-end', 'win32'],
    ['leg 6, macOS powerMonitor shutdown', 'darwin']
  ])('%s with a hand-off armed and no will-quit: the hand-off called off first (fix round 1, B-1), then the session-end lock, never a hand-off', async (_label, os) => {
    const q = await armedOnly(os, (lifecycle) => lifecycle.onSessionEnd({ reasons: ['shutdown'] }))
    expect(q.calls).toEqual(['calledOff', 'emergency-lock'])
    expect(q.outcomes).toEqual([])
    expect(q.exits).toEqual([])
  })

  it('leg 7, a signal with a hand-off armed and no will-quit: the hand-off called off first (fix round 1, B-1), then the lock and one exit, never a hand-off', async () => {
    const q = await armedOnly('linux', (lifecycle) => lifecycle.onTerminationSignal('SIGTERM'))
    expect(q.calls).toEqual(['calledOff', 'emergency-lock', 'exit'])
    expect(q.outcomes).toEqual([])
    expect(q.exits).toEqual([0])
  })

  it('Electron\u{2019}s quit of a lost session with a hand-off armed and no will-quit: called off first (fix round 1, B-1), then its budgeted lock', async () => {
    const q = await armedOnly('linux', (lifecycle) => lifecycle.onQuitEvent())
    expect(q.calls).toEqual(['calledOff', 'emergency-lock'])
    expect(q.outcomes).toEqual([])
    expect(q.exits).toEqual([])
  })

  const END: Array<[string, (q: Quit) => void]> = [
    ['a session end', (q) => q.lifecycle.onSessionEnd({ reasons: ['shutdown'] })],
    ['a signal', (q) => q.lifecycle.onTerminationSignal('SIGTERM')],
    ['Electron\u{2019}s quit (a lost session)', (q) => q.lifecycle.onQuitEvent()]
  ]

  it.each(END)('Q11: %s during the teardown: nothing written, nothing spawned, no second lock, one exit after the teardown', async (_label, end) => {
    const { drive } = restartOn('linux')
    const q = await quitWith(drive, { os: 'linux', plan: RESTART(), duringTeardown: end })
    expect(existsSync(drive.at('updates/applying'))).toBe(false)
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([])
    expect(q.calls.filter((c) => c === 'emergency-lock')).toEqual(_label.startsWith('Electron') ? ['emergency-lock'] : [])
    // Fix round 1 (B-1): only Electron's quit runs a lock of its own here, and it calls the hand-off off before it;
    // a session end or a signal leaves the lock to the teardown and calls nothing off (the end request does the rest).
    expect(q.calls.filter((c) => c === 'calledOff' || c === 'emergency-lock')).toEqual(_label.startsWith('Electron') ? ['calledOff', 'emergency-lock'] : [])
    expect(q.exits).toEqual([0])
  })

  it.each(END)('Q11: %s during the writes: updates/applying/ complete, nothing spawned, one exit', async (_label, end) => {
    const { drive } = restartOn('linux')
    let sent = false
    const q = await quitWith(drive, {
      os: 'linux',
      plan: RESTART(),
      onCall: (call, quit) => {
        if (!sent && call === 'mkdir updates/applying') {
          sent = true
          end(quit)
        }
      }
    })
    expect(q.spawns).toEqual([])
    expect([...(folderAt(drive.at('updates/applying'))?.keys() ?? [])]).toEqual(['apply.cmd', 'apply.sh', 'finish-1', 'handoff.txt'])
    expect(q.lines).toEqual([])
    expect(q.calls.filter((c) => c === 'emergency-lock')).toEqual([])
    expect(q.exits).toEqual([0])
  })

  it.each(END.slice(0, 2))('Q11 (the owner\u{2019}s "End at once"): %s after the spawn, during the wait: app.exit(0) at once, nothing more written', async (_label, end) => {
    const { drive } = restartOn('linux')
    let polls = 0
    const q = await quitWith(drive, {
      os: 'linux',
      plan: RESTART(),
      startedAfter: null,
      onCall: (call, quit) => {
        if (call === 'lstat updates/applying/started' && ++polls === 3) end(quit)
      }
    })
    expect(q.lines).toEqual(['r1-app linux handoff-spawned version=1.1.0'])
    expect(lastResultText(drive)).toBe('')
    expect(q.boxes).toEqual([])
    expect(q.exits).toEqual([0])
    expect(q.exitAt[0]! - q.spawns[0]!.at).toBe(200)
  })

  it.each(END.slice(0, 2))('Q11: %s while the box stands: app.exit(0) at once, the box closed with it', async (_label, end) => {
    const { drive } = restartOn('linux')
    let sent = false
    const q = await quitWith(drive, {
      os: 'linux',
      plan: RESTART(),
      startedAfter: null,
      onCall: (call, quit) => {
        if (!sent && call === 'box') {
          sent = true
          end(quit)
        }
      }
    })
    expect(q.exits).toEqual([0])
    expect(q.exitAt[0]).toBe(q.boxes[0]!.shown)
    expect(q.boxes[0]!.by).toBe('signal')
  })

  it('leg 8, Linux: the hand-off\u{2019}s app.exit(0) emits `quit`, which locks nothing again', async () => {
    const { drive } = restartOn('linux')
    const q = await quitWith(drive, { os: 'linux', plan: RESTART(), onExit: (quit) => quit.lifecycle.onQuitEvent() })
    expect(q.calls.filter((c) => c === 'emergency-lock')).toEqual([])
    expect(q.exits).toEqual([0])
  })

  it('leg 3 then leg 8: after a session-end lock the app survived, the will-quit hands off from lockAgain\u{2019}s result, and its exit\u{2019}s `quit` locks nothing', async () => {
    const { drive } = restartOn('linux')
    const order = await sessionEndThenQuit(drive)
    expect(order.calls.filter((c) => c === 'teardown')).toEqual([])
    expect(order.calls.filter((c) => c === 'emergency-lock')).toEqual(['emergency-lock', 'emergency-lock'])
    expect(order.outcomes).toEqual(['clean'])
    expect(order.spawns).toHaveLength(1)
    expect(order.exits).toEqual([0])
  })

  it('leg 11: a Dock click or a second launch during the hand-off opens no window', async () => {
    const { drive } = restartOn('darwin')
    let clicked = false
    const q = await quitWith(drive, {
      os: 'darwin',
      plan: RESTART(),
      onCall: (call, quit) => {
        if (!clicked && call === 'spawn') {
          clicked = true
          quit.lifecycle.onActivate()
        }
      }
    })
    expect(clicked).toBe(true)
    expect(q.calls).not.toContain('createWindow')
  })
})

/** A lifecycle with a hand-off armed and no will-quit: `act` is the leg. */
async function armedOnly(os: Os, act: (lifecycle: AppLifecycleHandlers) => void): Promise<Quit> {
  const q = { calls: [] as string[], exits: [] as number[], outcomes: [] as LockOutcome[] } as unknown as Quit
  const lifecycle = createAppLifecycleHandlers({
    performShutdown: async () => void q.calls.push('teardown'),
    emergencyLock: () => {
      q.calls.push('emergency-lock')
      return 'clean'
    },
    exit: (code) => {
      q.calls.push('exit')
      q.exits.push(code)
    },
    createWindow: () => void q.calls.push('createWindow'),
    mainWindowCount: () => 0,
    platform: os,
    quit: () => void q.calls.push('app.quit'),
    killSidecarChildren: () => undefined,
    log: quietLog
  })
  lifecycle.armHandoff({ afterLock: async (outcome) => void q.outcomes.push(outcome), calledOff: () => void q.calls.push('calledOff') })
  act(lifecycle)
  await new Promise<void>((resolve) => setImmediate(resolve))
  return q
}

/** Leg 3 (rulings Q4): a session-end lock the app survived (its unlock screen), then the will-quit with a hand-off armed. */
async function sessionEndThenQuit(drive: Drive): Promise<Quit> {
  const q = { calls: [] as string[], exits: [] as number[], outcomes: [] as LockOutcome[], spawns: [] as SpawnCall[] } as unknown as Quit
  const lifecycle = createAppLifecycleHandlers({
    performShutdown: async () => void q.calls.push('teardown'),
    // The workspace is locked since the session end: no lock again, `clean`.
    emergencyLock: () => {
      q.calls.push('emergency-lock')
      return 'clean'
    },
    exit: (code) => {
      q.calls.push('exit')
      q.exits.push(code)
      lifecycle.onQuitEvent()
    },
    createWindow: () => undefined,
    mainWindowCount: () => 0,
    platform: 'linux',
    quit: () => undefined,
    killSidecarChildren: () => void q.calls.push('reap'),
    log: quietLog
  })
  lifecycle.onSessionEnd({ reasons: ['logoff'] })
  lifecycle.armHandoff({
    afterLock: async (outcome, control) => {
      q.outcomes.push(outcome)
      await handOff({
        ctx: { root: drive.root, platform: 'linux', fs: NODE_STAGING_FS_WITHOUT_FOLDER_SYNC },
        updatesDir: drive.at('updates'),
        plan: RESTART(),
        computer: { os: 'linux', boot: BOOT },
        parts: {
          pid: PID,
          env: () => DEFAULT_ENV.linux,
          stat: async () => ({ isFile: () => true, mode: 0o100755 }),
          delay: async () => undefined,
          box: async () => undefined,
          spawn: (file, args, options) => {
            q.spawns.push({ file, args: [...args], options, at: 0 })
            writeFileSync(drive.at('updates/applying/started'), '')
            const child = new EventEmitter() as EventEmitter & { pid?: number }
            child.pid = 7_002
            process.nextTick(() => child.emit('spawn'))
            return child as unknown as SpawnedChild
          }
        },
        monotonic: () => 0,
        line: () => undefined,
        report: () => undefined,
        control
      })
    },
    calledOff: () => undefined
  })
  lifecycle.onWillQuit({ preventDefault: () => undefined })
  await until(() => q.exits.length > 0, 'the app exits')
  return q
}

/** node:fs as staging has it, with a folder's fsync answered on a Windows host (it cannot open a folder). */
const NODE_STAGING_FS_WITHOUT_FOLDER_SYNC: StagingFileSystem = {
  ...NODE_STAGING_FS,
  open: async (path, flags) => {
    if (HOST_IS_WIN32 && typeof flags === 'number' && existsSync(path) && lstatSync(path).isDirectory())
      return { stat: () => NODE_STAGING_FS.lstat(path), read: async () => ({ bytesRead: 0 }), write: async () => ({ bytesWritten: 0 }), sync: async () => undefined, close: async () => undefined }
    return NODE_STAGING_FS.open(path, flags)
  }
}

// ---- fix round 1 of part A2 (the review's lens A probes 1-3 and minors 1-5, lens B probes 2-3; record "Who hands off"
// :1524, the cap :1529 (d), "Continue the update" :1540, §5.3's rewrite)

/** Every path under the real folder `dir` by lstat: a folder, a link, or its file's SHA-256 (a link is never entered). */
function filesOf(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (at: string, rel: string): void => {
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name)
      const key = rel === '' ? name : `${rel}/${name}`
      const info = lstatSync(path)
      if (info.isSymbolicLink()) out.set(key, 'link')
      else if (info.isDirectory()) {
        out.set(key, 'dir')
        walk(path, key)
      } else out.set(key, sha(readFileSync(path)))
    }
  }
  walk(dir, '')
  return out
}
const OWN_SCRIPT = (os: Os): string => BASES.scriptOf[os]
const OTHER_SCRIPT = (os: Os): string => (BASES.scriptOf[os] === 'apply.cmd' ? 'apply.sh' : 'apply.cmd')
const WRITE_FAILED_LINE = (os: Os): string => `r1-app ${os} handoff-failed version=1.1.0 class=write-failed code=UPD-HELPER-BLOCKED`
const NOT_RE_COPIED = 'an apply script could not be re-copied from updates/staging/'
const OWN_SCRIPT_MISSING = 'the apply script of this system is not a regular file with one name in updates/applying/'

describe('fix round 1: the failed-hand-off line after every failed spawn and missing acknowledgement (lens A major 1; record :1529 (d))', () => {
  // Record :1529 (d): "Every failed spawn and every missing acknowledgement appends one such line, with no 'unless'
  // (that test is (b)'s alone)". After a line of this version, computer and boot one more is appended.
  const LAST = { 'updates/last-result.txt': { lines: ['helper-blocked 1.1.0 aaaaaaaaaaaaaaa1 os={os} boot={boot}'], eol: 'lf' } }
  it.each(OSES)('a failed spawn after a helper-blocked line of this version, computer and boot appends one more (%s)', async (os) => {
    const drive = makeDrive()
    buildDrive(drive, os, 'staged', LAST)
    const before = lastResultText(drive)
    await quitWith(drive, { os, plan: RESTART(), spawn: { error: 'EPERM' } })
    const appended = appendedLastResult(drive, before)
    expect(appended).toHaveLength(1)
    expect(appended[0]).toMatch(shape(fill('helper-blocked 1.1.0 <token16> os={os} boot={boot}', os)))
    expect(appended[0]).not.toContain('aaaaaaaaaaaaaaa1')
  })
  it.each(OSES)('a missing acknowledgement after a helper-blocked line of this version, computer and boot appends one more (%s)', async (os) => {
    const drive = makeDrive()
    buildDrive(drive, os, 'staged', LAST)
    const before = lastResultText(drive)
    await quitWith(drive, { os, plan: RESTART(), startedAfter: null })
    const appended = appendedLastResult(drive, before)
    expect(appended).toHaveLength(1)
    expect(appended[0]).toMatch(shape(fill('helper-blocked 1.1.0 <token16> os={os} boot={boot}', os)))
  })
})

describe('fix round 1: an end request at the box or before the spawn (lens B B-2, B-3; lens A probe 3, minor 2)', () => {
  const END: Array<[string, (q: Quit) => void]> = [
    ['a session end', (q) => q.lifecycle.onSessionEnd({ reasons: ['shutdown'] })],
    ['a signal', (q) => q.lifecycle.onTerminationSignal('SIGTERM')],
    ['Electron\u{2019}s quit (a lost session)', (q) => q.lifecycle.onQuitEvent()]
  ]
  /** `end` sent once, at the first call named `at`. */
  const endAt = (at: string, end: (q: Quit) => void): Knobs['onCall'] => {
    let sent = false
    return (call, quit) => {
      if (!sent && call === at) {
        sent = true
        end(quit)
      }
    }
  }

  // B-2: before the spawn "the process ends" (record :1524); the box of a failed spawn or a failed write stands no longer.
  it.each(END)('B-2: %s while the box of a failed spawn stands: app.exit(0) at once, the box closed with it, no line more', async (_label, end) => {
    const drive = makeDrive()
    buildDrive(drive, 'linux', 'staged')
    const q = await quitWith(drive, { os: 'linux', plan: RESTART(), spawn: { error: 'EPERM' }, onCall: endAt('box', end) })
    expect(q.lines).toEqual(['r1-app linux handoff-failed version=1.1.0 class=blocked code=UPD-HELPER-BLOCKED'])
    expect(q.boxes.map((b) => [b.by, b.closed! - b.shown])).toEqual([['signal', 0]])
    expect(q.exits).toEqual([0])
    expect(q.exitAt[0]).toBe(q.boxes[0]!.shown)
  })
  it('B-2: a signal while the box of a failed write stands: app.exit(0) at once, the box closed with it', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'darwin', 'staged')
    const q = await quitWith(drive, {
      os: 'darwin',
      plan: RESTART(),
      faults: [{ op: 'rename', path: 'updates/applying/apply.cmd.tmp', code: 'EIO', syscall: 'rename' }],
      onCall: endAt('box', (quit) => quit.lifecycle.onTerminationSignal('SIGTERM'))
    })
    expect(q.lines).toEqual([WRITE_FAILED_LINE('darwin')])
    expect(q.boxes.map((b) => [b.by, b.closed! - b.shown])).toEqual([['signal', 0]])
    expect(q.exits).toEqual([0])
    expect(q.exitAt[0]).toBe(q.boxes[0]!.shown)
  })

  // B-3: "after the lock and before the spawn, the process ends with applying/ absent or complete but not spawned".
  it.each(END)('B-3: %s during the shell\u{2019}s lookup (the first stat, Linux): nothing spawned, updates/applying/ complete, one exit', async (_label, end) => {
    const drive = makeDrive()
    buildDrive(drive, 'linux', 'staged')
    const q = await quitWith(drive, { os: 'linux', plan: RESTART(), onCall: endAt('stat /bin/bash', end) })
    expect(q.spawns).toEqual([])
    expect([...(folderAt(drive.at('updates/applying'))?.keys() ?? [])]).toEqual(['apply.cmd', 'apply.sh', 'finish-1', 'handoff.txt'])
    expect(q.lines).toEqual([])
    expect(q.boxes).toEqual([])
    expect(q.exits).toEqual([0])
  })
  // "After the spawn ... it ends at once (app.exit(0)) and writes nothing more": an end asked while the spawn waits for
  // its `spawn` event exits as the event comes, before the handoff-spawned line (the builder's reading: that line is
  // "more" once the exit ran).
  it.each(END)('B-3: %s while the spawn waits for its `spawn` event: app.exit(0) at once after it, nothing more written', async (_label, end) => {
    const drive = makeDrive()
    buildDrive(drive, 'linux', 'staged')
    const q = await quitWith(drive, { os: 'linux', plan: RESTART(), startedAfter: null, onCall: endAt('spawn', end) })
    expect(q.spawns).toHaveLength(1)
    expect(q.lines).toEqual([])
    expect(lastResultText(drive)).toBe('')
    expect(q.boxes).toEqual([])
    expect(q.exits).toEqual([0])
    expect(q.exitAt[0]).toBe(q.spawns[0]!.at)
    // The folder stays for the script, which runs on and waits for this process by its pid.
    expect([...(folderAt(drive.at('updates/applying'))?.keys() ?? [])]).toEqual(['apply.cmd', 'apply.sh', 'finish-1', 'handoff.txt'])
  })
  // Rulings Q11: an end asked during the writes ends the hand-off there, before the shell's lookup, so a lookup that
  // would find no shell writes no failed-hand-off line and no handoff-failed, and removes nothing.
  it.each(END)('Q11: %s during the writes, no shell on this computer (Linux): no line, no last-result line, updates/applying/ complete, no box, one exit', async (_label, end) => {
    const drive = makeDrive()
    buildDrive(drive, 'linux', 'staged')
    const q = await quitWith(drive, { os: 'linux', plan: RESTART(), shells: {}, onCall: endAt('mkdir updates/applying', end) })
    expect(q.spawns).toEqual([])
    expect([...(folderAt(drive.at('updates/applying'))?.keys() ?? [])]).toEqual(['apply.cmd', 'apply.sh', 'finish-1', 'handoff.txt'])
    expect(q.lines).toEqual([])
    expect(lastResultText(drive)).toBe('')
    expect(q.boxes).toEqual([])
    expect(q.exits).toEqual([0])
  })
})

describe('fix round 1: links under updates/ after the lock (lens A minor 1, probe 2 A and B, the test gaps; record :1540, §4.5)', () => {
  /** `rel` moved out of the drive to `<base>/<name>` and a link of `type` left at its name (a junction is a symbolic link
   *  on macOS and Linux). Null when this host may not make it (EPERM: a Windows account without the right). */
  function linkOut(drive: Drive, rel: string, name: string, type: 'junction' | 'dir'): string | null {
    const outside = join(dirname(drive.root), name)
    renameSync(drive.at(rel), outside)
    try {
      symlinkSync(outside, drive.at(rel), type)
    } catch (error) {
      if (HOST_IS_WIN32 && (error as { code?: unknown }).code === 'EPERM') return null
      throw error
    }
    return outside
  }
  /** A continue through a link at updates/applying/: write-failed, nothing written into the folder, nothing removed. */
  async function continueThroughLink(os: Os, outside: string, drive: Drive, before: Map<string, string>): Promise<void> {
    const lastBefore = lastResultText(drive)
    const q = await quitWith(drive, { os, plan: CONTINUE() })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE(os)])
    expect(filesOf(outside), 'nothing written into the folder').toEqual(before)
    expect(lstatSync(drive.at('updates/applying')).isSymbolicLink(), 'nothing removed').toBe(true)
    expect(q.reports).toEqual(['updates/applying/ is not a real folder after the lock'])
    // updates/ itself is real: the failed spawn's helper-blocked line goes to its last-result.txt (record :1529 (d)).
    expect(appendedLastResult(drive, lastBefore)).toHaveLength(1)
    expect(q.boxes).toHaveLength(1)
    expect(q.exits).toEqual([0])
  }

  it('continue, updates/applying/ a junction to a folder outside the drive (Windows; a symbolic link elsewhere): write-failed, nothing written through it, nothing removed', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying')
    const outside = linkOut(drive, 'updates/applying', 'outside', 'junction')!
    await continueThroughLink('win32', outside, drive, filesOf(outside))
  })
  it('continue, updates/applying/ a symbolic link to a folder (macOS, Linux; on Windows where the account may make one): write-failed, nothing written through it, nothing removed', async (ctx) => {
    const drive = makeDrive()
    buildDrive(drive, 'linux', 'applying')
    const outside = linkOut(drive, 'updates/applying', 'outside', 'dir')
    if (outside === null) {
      // The one counted skip of this host: a Windows account without the right to make a symbolic link.
      ctx.skip()
      return
    }
    await continueThroughLink('linux', outside, drive, filesOf(outside))
  })
  it('continue, the real-folder test of updates/applying/ proves nothing (its lstat fails, EIO): write-failed, nothing written into it, nothing removed', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying')
    const before = filesOf(drive.at('updates/applying'))
    const q = await quitWith(drive, { os: 'win32', plan: CONTINUE(), faults: [{ op: 'lstat', path: 'updates/applying', code: 'EIO', syscall: 'lstat' }] })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE('win32')])
    expect(filesOf(drive.at('updates/applying')), 'nothing written into it, nothing removed').toEqual(before)
    expect(q.reports).toEqual(['updates/applying/ could not be tested as a real folder after the lock'])
    expect(q.exits).toEqual([0])
  })

  // The test gap (lens A notes): updates/ not a real folder after the lock (writeApplying's first test), and the
  // helper-blocked line never written through it (the updatesReal test).
  it.each<['restart' | 'continue']>([['restart'], ['continue']])('%s, updates/ a junction after the lock (probe 2 B): write-failed, nothing written through it, no last-result line, no spawn', async (action) => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', action === 'restart' ? 'staged' : 'applying')
    const outside = linkOut(drive, 'updates', 'outside-updates', 'junction')!
    const before = filesOf(outside)
    const q = await quitWith(drive, { os: 'win32', plan: action === 'restart' ? RESTART() : CONTINUE() })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE('win32')])
    expect(filesOf(outside), 'nothing written through the link, last-result.txt included').toEqual(before)
    expect(lstatSync(drive.at('updates')).isSymbolicLink()).toBe(true)
    expect(q.boxes).toHaveLength(1)
    expect(q.exits).toEqual([0])
  })
})

describe('fix round 1: what "Continue the update" re-copies, and this system\u{2019}s script (lens A minors 3 and 4, probe 2 E, F, G; record :1540)', () => {
  // A source that cannot be read or copied counts as one that cannot be re-copied: its .tmp removed, the cause in
  // app.log, the call goes on; this system's script must then stand as a regular file with one name.
  it.each(OSES)('the other system\u{2019}s script missing, its files/ copy with two names (probe 2 E), %s: not re-copied, no .tmp, the call goes on', async (os) => {
    const drive = makeDrive()
    const other = OTHER_SCRIPT(os)
    buildDrive(drive, os, 'applying', { [`updates/applying/${other}`]: null })
    linkSync(drive.at(`updates/staging/1.1.0/files/${other}`), join(dirname(drive.root), 'second-name'))
    const q = await quitWith(drive, { os, plan: CONTINUE() })
    expect(q.spawns).toHaveLength(1)
    expect([...(q.atSpawn?.keys() ?? [])].filter((name) => name.startsWith(other))).toEqual([])
    expect(q.reports).toEqual([])
    expect(q.calls.filter((c) => c.startsWith(`open updates/applying/${other}.tmp`))).toEqual([])
  })
  it.each(OSES)('the other system\u{2019}s script missing, its files/ copy cannot be read (EIO), %s: its .tmp removed, the cause in app.log, the call goes on', async (os) => {
    const drive = makeDrive()
    const other = OTHER_SCRIPT(os)
    buildDrive(drive, os, 'applying', { [`updates/applying/${other}`]: null })
    const q = await quitWith(drive, { os, plan: CONTINUE(), faults: [{ op: 'read', path: `updates/staging/1.1.0/files/${other}`, code: 'EIO', syscall: 'read' }] })
    expect(q.spawns).toHaveLength(1)
    expect([...(q.atSpawn?.keys() ?? [])].filter((name) => name.startsWith(other))).toEqual([])
    expect(q.calls).toContain(`unlink updates/applying/${other}.tmp`)
    expect(q.reports).toEqual([NOT_RE_COPIED])
    expect(q.causes).toEqual([{ code: 'EIO', syscall: 'read' }])
  })
  it.each(OSES)('this system\u{2019}s script missing, its files/ copy cannot be read (EIO), %s: its .tmp removed, the cause in app.log, then write-failed with no spawn, nothing removed', async (os) => {
    const drive = makeDrive()
    const own = OWN_SCRIPT(os)
    buildDrive(drive, os, 'applying', { [`updates/applying/${own}`]: null })
    const q = await quitWith(drive, { os, plan: CONTINUE(), faults: [{ op: 'read', path: `updates/staging/1.1.0/files/${own}`, code: 'EIO', syscall: 'read' }] })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE(os)])
    expect(existsSync(drive.at(`updates/applying/${own}.tmp`))).toBe(false)
    expect(q.reports).toEqual([NOT_RE_COPIED, OWN_SCRIPT_MISSING])
    expect(q.causes).toEqual([{ code: 'EIO', syscall: 'read' }, null])
    // Ended before the finish marker: no try spent, and the folder kept.
    expect([...(folderAt(drive.at('updates/applying'))?.keys() ?? [])].sort()).toEqual([OTHER_SCRIPT(os), 'finish-1', 'handoff.txt'].sort())
  })

  // A target that cannot be written is a write of updates/applying/ that failed (never "cannot be re-copied"), its cause
  // in app.log; a source that cannot be read at restart's big-script write keeps its own cause too.
  it.each(OSES)('the other system\u{2019}s script missing, its .tmp cannot be written (EIO, a target failure), %s: write-failed with that cause, no spawn', async (os) => {
    const drive = makeDrive()
    const other = OTHER_SCRIPT(os)
    buildDrive(drive, os, 'applying', { [`updates/applying/${other}`]: null })
    const q = await quitWith(drive, { os, plan: CONTINUE(), faults: [{ op: 'write', path: `updates/applying/${other}.tmp`, code: 'EIO', syscall: 'write' }] })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE(os)])
    expect(q.reports).toEqual(['a write of updates/applying/ after the lock failed'])
    expect(q.causes).toEqual([{ code: 'EIO', syscall: 'write' }])
  })
  it('restart, an apply.sh over 1 MiB whose files/ copy cannot be read at the write (EIO): write-failed, the read\u{2019}s cause in app.log', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'linux', 'staged')
    const big = Buffer.alloc(1_048_577, 0x23)
    writeFileSync(drive.at('updates/staging/1.1.0/files/apply.sh'), big)
    const scripts = restartScripts()
    scripts.set('apply.sh', { kind: 'big', size: big.length, sha256: sha(big) })
    const q = await quitWith(drive, { os: 'linux', plan: { ...RESTART(), scripts }, faults: [{ op: 'read', path: 'updates/staging/1.1.0/files/apply.sh', code: 'EIO', syscall: 'read' }] })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE('linux')])
    expect(q.reports).toEqual(['a write of updates/applying/ after the lock failed'])
    expect(q.causes).toEqual([{ code: 'EIO', syscall: 'read' }])
  })

  it.each<[string, (drive: Drive) => void]>([
    ['no staged.json (probe 2 F)',(drive) => rmSync(drive.at('updates/staging/1.1.0/staged.json'))],
    ['a staged.json that does not parse', (drive) => writeFileSync(drive.at('updates/staging/1.1.0/staged.json'), '{"format":')]
  ])('this system\u{2019}s script missing, files/ holding it, %s: re-copied, then spawned', async (_label, change) => {
    for (const os of OSES) {
      const drive = makeDrive()
      const own = OWN_SCRIPT(os)
      buildDrive(drive, os, 'applying', { [`updates/applying/${own}`]: null })
      change(drive)
      const q = await quitWith(drive, { os, plan: CONTINUE() })
      expect(q.spawns, os).toHaveLength(1)
      expect(q.atSpawn?.get(own), os).toEqual(readFileSync(drive.at(`updates/staging/1.1.0/files/${own}`)))
    }
  })
  // Probe 2 G: "the copy is not checked against the entry, as no re-hash runs at a continue" (record :1540).
  it('this system\u{2019}s script missing, its files/ copy not the bytes staged.json lists (probe 2 G): copied as it is, then spawned', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying', { 'updates/applying/apply.cmd': null })
    const changed = Buffer.from('changed after the import\r\n', 'latin1')
    writeFileSync(drive.at('updates/staging/1.1.0/files/apply.cmd'), changed)
    const q = await quitWith(drive, { os: 'win32', plan: CONTINUE() })
    expect(q.spawns).toHaveLength(1)
    expect(q.atSpawn?.get('apply.cmd')).toEqual(changed)
  })

  it.each<[string, (path: string) => void]>([
    ['a folder', (path) => {
      rmSync(path)
      mkdirSync(path)
    }],
    ['a file with two names', (path) => linkSync(path, join(dirname(dirname(dirname(dirname(dirname(dirname(path)))))), 'second-name'))]
  ])('this system\u{2019}s script missing and %s at its files/ name: not re-copied, write-failed with no spawn, no .tmp, nothing removed', async (_label, make) => {
    for (const os of OSES) {
      const drive = makeDrive()
      const own = OWN_SCRIPT(os)
      buildDrive(drive, os, 'applying', { [`updates/applying/${own}`]: null })
      make(drive.at(`updates/staging/1.1.0/files/${own}`))
      const q = await quitWith(drive, { os, plan: CONTINUE() })
      expect(q.spawns, os).toEqual([])
      expect(q.lines, os).toEqual([WRITE_FAILED_LINE(os)])
      expect(q.reports, os).toEqual([OWN_SCRIPT_MISSING])
      expect([...(folderAt(drive.at('updates/applying'))?.keys() ?? [])].sort(), os).toEqual([OTHER_SCRIPT(os), 'finish-1', 'handoff.txt'].sort())
    }
  })
  it('this system\u{2019}s script missing and a symbolic link at its files/ name (where the account may make one): not re-copied, write-failed with no spawn', async (ctx) => {
    const drive = makeDrive()
    buildDrive(drive, 'linux', 'applying', { 'updates/applying/apply.sh': null })
    const at = drive.at('updates/staging/1.1.0/files/apply.sh')
    const target = join(dirname(drive.root), 'apply.sh')
    renameSync(at, target)
    try {
      symlinkSync(target, at, 'file')
    } catch (error) {
      if (HOST_IS_WIN32 && (error as { code?: unknown }).code === 'EPERM') {
        // A counted skip of this host: a Windows account without the right to make a symbolic link.
        ctx.skip()
        return
      }
      throw error
    }
    const q = await quitWith(drive, { os: 'linux', plan: CONTINUE() })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE('linux')])
  })
})

describe('fix round 1: a handoff.txt longer than 65,536 bytes is not rewritten (lens A minor 5; record §5.3)', () => {
  /** A handoff.txt of exactly `total` bytes: a version line and one long kept line. */
  const sized = (total: number): Buffer => {
    const head = 'pid 111\nversion 1.1.0\nnote '
    return Buffer.from(`${head}${'x'.repeat(total - head.length - 1)}\n`, 'latin1')
  }
  it('65,537 bytes: write-failed, the file as it was, nothing opened in its place, no spawn, nothing removed', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying')
    const big = sized(65_537)
    expect(big.length).toBe(65_537)
    writeFileSync(drive.at('updates/applying/handoff.txt'), big)
    const q = await quitWith(drive, { os: 'win32', plan: CONTINUE() })
    expect(q.spawns).toEqual([])
    expect(q.lines).toEqual([WRITE_FAILED_LINE('win32')])
    expect(readFileSync(drive.at('updates/applying/handoff.txt')).equals(big)).toBe(true)
    expect(q.calls.filter((c) => c.startsWith('open updates/applying/handoff.txt.tmp'))).toEqual([])
    expect(q.reports).toEqual(['handoff.txt is longer than the 65,536 bytes step (1) reads: not rewritten'])
    expect([...(folderAt(drive.at('updates/applying'))?.keys() ?? [])]).toEqual(['apply.cmd', 'apply.sh', 'finish-1', 'handoff.txt'])
  })
  it('65,536 bytes exactly: rewritten whole (the bound is read)', async () => {
    const drive = makeDrive()
    buildDrive(drive, 'win32', 'applying')
    const at = sized(65_536)
    writeFileSync(drive.at('updates/applying/handoff.txt'), at)
    const q = await quitWith(drive, { os: 'win32', plan: CONTINUE(), pid: CONTINUE_PID })
    expect(q.spawns).toHaveLength(1)
    const note = at.toString('latin1').split('\n')[2]!
    expect((q.atSpawn?.get('handoff.txt') as Buffer).toString('latin1')).toBe(lf(['pid {pid}', 'version 1.1.0', 'budget 30', 'os {os}', 'boot {boot}', note], 'win32', CONTINUE_PID))
  })
})

// ---- the sections this file runs, both ways

describe('the golden sections this file runs, and every key their cases hold', () => {
  it('after-lock.json: writeOrder, acknowledged, noAck, failedSpawn and box\u{2019}s cases (lock: updates-handoff.test.ts; box\u{2019}s keys: update-service-deps.test.ts)', () => {
    expect(Object.keys(AFTER.writeOrder).sort()).toEqual(['continue', 'restart', 'why'])
    expect(Object.keys(AFTER.writeOrder.restart).sort()).toEqual(['justBeforeTheSpawn', 'steps'])
    for (const section of [AFTER.writeOrder.continue, AFTER.acknowledged, AFTER.noAck]) expect(Object.keys(section).sort()).toEqual(['cases', 'why'])
    expect(Object.keys(AFTER.failedSpawn).sort()).toEqual(['cases', 'how', 'why'])
    const keys = new Set<string>()
    const expectKeys = new Set<string>()
    for (const c of [...AFTER.writeOrder.continue.cases, ...AFTER.acknowledged.cases, ...AFTER.noAck.cases, ...AFTER.failedSpawn.cases]) {
      for (const k of Object.keys(c)) keys.add(k)
      for (const k of Object.keys(c.expect ?? {})) expectKeys.add(k)
    }
    // `given` is read by id (each section's KNOBS); `why` is words.
    expect([...keys].sort()).toEqual(['drive', 'expect', 'faults', 'given', 'host', 'id', 'justBeforeTheSpawn', 'why'])
    expect([...expectKeys].sort()).toEqual(['after', 'box', 'end', 'lastResult', 'log', 'msRange', 'spawns', 'waits', 'window'])
    expect(new Set(AFTER.box.cases.flatMap((c) => Object.keys(c)))).toEqual(new Set(['id', 'given', 'end', 'closesAfterSeconds', 'note']))
  })

  it('spawn.json: spawn, systemRoot, shell, cwd, env and classes (driveApp: updates-handoff.test.ts)', () => {
    expect(Object.keys(SPAWN).sort()).toEqual(['classes', 'contract', 'cwd', 'driveApp', 'env', 'schema', 'shell', 'spawn', 'systemRoot'])
    const vectorKeys = new Set([...SPAWN.systemRoot.vectors, ...SPAWN.shell.vectors, ...SPAWN.cwd.vectors, ...SPAWN.env.vectors, ...SPAWN.classes.vectors].flatMap((v) => Object.keys(v)))
    expect([...vectorKeys].sort()).toEqual(['ComSpec', 'SystemRoot', 'at', 'class', 'cwd', 'cwdLength', 'env', 'file', 'given', 'id', 'in', 'note', 'os', 'out', 'root', 'sh', 'spawnTried', 'why'])
  })

  it('handoff-file.json: written, restart and continue (boot: update-service-deps.test.ts, the formula\u{2019}s owner)', () => {
    expect(Object.keys(FILE).sort()).toEqual(['boot', 'continue', 'contract', 'restart', 'schema', 'written'])
    expect(new Set(FILE.continue.cases.flatMap((c) => Object.keys(c)))).toEqual(new Set(['id', 'why', 'before', 'after', 'journal', 'staged', 'logVersion', 'lastResult']))
  })
})
