import { afterEach, describe, expect, it, vi } from 'vitest'
// `updates:handoff` up to its confirmation, and what it changes of the import, the discard, cancel and status (app-update
// T7.1 part A1; record docs/app-updates.md §5.4 "The channel", "Order before the lock", "The token", the cap rows, "The
// verification"; §5.7 `offer`): the update service of this process over a scratch drive and node:fs, on this host's
// system (the appender writes process.platform; a case of another system is counted and skipped here, and runs on that
// system's leg). The goldens are the oracle: tests/fixtures/updates/handoff/ (order, cap, recheck, token, synced-folder,
// spawn's precondition) and ../offers/offers.json. What a case says in words (an import going, #935's answer, a check
// that answers yes) is the deps handed to the service or a gate in the node:fs calls it is handed; nothing is a seam of
// the service's own. T7.1 part A2: the service's side of the quit's lock (after-lock.json `lock`: a hand-off after
// `clean` only), `afterSpawn` (what the redeemed `confirm` writes and adds once the scripts are written, through a spawn
// handed in that "runs the script" at once), a `confirm` whose quit cannot start (it rejects), the quit called off, and
// status's reads held from a redeemed `confirm`. The rest of after-lock.json, spawn.json and handoff-file.json is
// updates-after-lock.test.ts's (boot: update-service-deps.test.ts's; the lock per workspace: shutdown.test.ts's). T7.1
// part B: #935's question and #888's save the service is handed (setHandoffQuestions; in words by id, or through a real
// close guard over a fake window in the part B rows), the re-test at `confirm` that counts only tasks started since, and
// the quit after `confirm` through the guard and the real lifecycle (busy-quit-cancelled-before-the-lock); the guard's own
// rows are close-guard.test.ts's. T7.1 part C: the answer `confirm`'s `mac` from the call's own listing of the root
// (token.json `dialog.macSentence`). The windows' keys and the dialog (part C: UpdatesTab.test.tsx,
// WorkspaceGate.test.tsx) and the older-than-drive check itself (T7.9) are other owners: the last row names each case it
// leaves, by id.
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { log } from '../../src/main/services/logging'
import { readUpdatePolicy, type UpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps, type RootApp } from '../../src/main/services/updates/drive-release'
import { createStep1, handoffRequestOf, isDriveApp, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO, REHASH_SLICE_BYTES, type ApplyingIo, type ApplyingSyncIo } from '../../src/main/services/updates/handoff'
import type { AfterLockParts, HandoffControl, LockOutcome, SpawnedChild } from '../../src/main/services/updates/handoff-spawn'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { failedHandoffCount, readLastResultForCount } from '../../src/main/services/updates/last-result'
import { olderThanDrive } from '../../src/main/services/updates/older-than-drive'
import { createUpdateService, NODE_BUNDLE_FS, NODE_START_FS, type ArmedHandoff, type HandoffDeps, type HandoffQuestions, type HandoffTasksAnswer, type UpdateService } from '../../src/main/services/updates/service'
import { NODE_STAGING_FS, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import { createAppLifecycleHandlers, handoffQuitFor, type AppLifecycleHandlers } from '../../src/main/shutdown'
import { createMainWindowCloseGuard, guardFirstQuit, handoffQuestionsFor, trackQuitRequests, type CloseGuard } from '../../src/main/close-guard'
import { IPC } from '../../src/shared/ipc'
import type { DocTaskStatus } from '../../src/shared/types'
import type { MessageBoxOptions } from 'electron'
import { tempRoot } from '../helpers/db-fixtures'
import { until } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners, type EnvelopeSpec } from '../helpers/update-bundles'
import { keySet, semver } from '../helpers/update-inputs'

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const read = <T = Json>(path: string): T => JSON.parse(readFileSync(join(FIXTURES, path), 'utf8')) as T
const BASES = read<{ members: string[]; artifact: Record<Os, string>; bases: Record<string, { extends?: string; entries: Json }> }>('handoff/bases.json')
const ORDER = read<{ order: { restart: string[]; continue: string[] }; arguments: { vectors: Array<{ arg?: unknown; argument?: unknown; answer?: string; expect?: Json; id?: string }> }; cases: Case[] }>('handoff/order.json')
const CAP = read<{ markers: { cases: Case[] }; byCount: { cases: Case[] } }>('handoff/cap.json')
const RECHECK = read<Record<string, { cases: Case[]; expect?: Json }>>('handoff/recheck.json')
const TOKEN = read<{ token: { sequences: Case[] }; busy: { cases: Case[] }; progress: { states: Array<{ id: string; handoff: unknown }> }; cancel: { cases: Case[] } }>('handoff/token.json')
const SYNCED = read<{ import: { cases: Case[] } }>('handoff/synced-folder.json')
const SPAWN = read<{ driveApp: { vectors: Array<Json & { id: string; answer?: boolean; expect?: boolean }> } }>('handoff/spawn.json')
const OFFERS = read<{ matrix: Case[]; importWhileInProgress: { cases: Case[] } }>('offers/offers.json')
const OFFERS_P8 = read<{ matrix: Case[] }>('offers/offers-p8.json')
const AFTER_LOCK = read<{ lock: { cases: LockCase[] } }>('handoff/after-lock.json')
const SIGNERS = makeBundleSigners()
const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
const OS = process.platform as Os
const OTHER_OS: Record<Os, Os> = { win32: 'linux', darwin: 'win32', linux: 'darwin' }
const SCRIPT: Record<Os, string> = { win32: 'apply.cmd', darwin: 'apply.sh', linux: 'apply.sh' }
const PIDS = { own: 41_001, parent: 41_000, dead: 41_999, live: 41_555 }
const BOOT = 1_764_000_000
const COMPUTER = { os: OS, boot: BOOT }
const NOW = Date.parse('2026-11-27T10:00:00Z')
const OS_VERSION: Record<Os, string | null> = { win32: '10.0.26300', darwin: '15.1', linux: null }
const FLOOR_ABOVE: Record<Os, string> = { win32: '10.0.99999', darwin: '99.0', linux: '2.40' }

interface Case {
  id: string
  host?: { os?: Os | Os[]; running?: string; keys?: string; prepared?: boolean; driveApp?: boolean; policy?: { install: string; maxVersion: string | null } }
  drive?: { base: string; set?: Json }
  action?: 'restart' | 'continue'
  event?: { call?: { channel: string; arg?: unknown }; action?: string; start?: boolean }
  call?: { channel: string; arg?: unknown }
  calls?: Array<Json & { expect?: Expect }>
  atStart?: { folder: 'absent' | 'left'; set?: Json }
  faults?: Fault[]
  change?: Json
  lines?: string[]
  given?: string
  offer?: unknown
  staged?: unknown
  inProgress?: boolean
  code?: string
  params?: string[]
  expect?: Expect
}
interface Fault {
  op: string
  path: string
  code: string
  syscall: string
}
interface Expect {
  answer?: string
  code?: string
  recheck?: boolean
  params?: Json
  version?: string | null
  token?: string
  log?: Array<string | { line: string; then?: string[] }>
  lastResult?: string[]
  after?: { paths?: Record<string, Json>; rest?: string }
  shutdown?: string
  status?: Json
  then?: Json
  /** cap.json, recheck.json: what the redeemed `confirm` writes (the staged bytes), leaves unwritten, and adds (an empty
   *  marker) once the scripts are written. */
  afterSpawn?: { created?: string; written?: string[]; notWritten?: string[] }
}
/** after-lock.json `lock`: the lock's result and what follows it (the workspace, `lockRuns` and `teardownRuns` are the
 *  lock side, shutdown.test.ts's). */
interface LockCase {
  id: string
  host: { workspace: string }
  given?: string
  lockResult: LockOutcome
  lockRuns?: boolean
  teardownRuns?: boolean
  expect: Expect & { handsOff: boolean }
}

// ---- the drive (the shared schema's words), the same builder as updates-step1.test.ts's (no shared helper: Q15)

const fill = (text: string, os: Os = OS): string =>
  text
    .replace(/\{artifact:([^}]+)\}/g, (_m, v: string) => BASES.artifact[os].replace('<v>', v))
    .replaceAll('{other.script}', SCRIPT[os] === 'apply.cmd' ? 'apply.sh' : 'apply.cmd')
    .replaceAll('{script}', SCRIPT[os])
    .replaceAll('{other.os}', OTHER_OS[os])
    .replaceAll('{os}', os)
    .replaceAll('{pid.dead}', String(PIDS.dead))
    .replaceAll('{pid.live}', String(PIDS.live))
    .replaceAll('{ppid}', String(PIDS.parent))
    .replaceAll('{pid}', String(PIDS.own))
    .replace(/\{boot:(\d+)\}/g, (_m, width: string) => String(BOOT).padStart(Number(width), '0'))
    .replace(/\{boot([+-]\d+)?\}/g, (_m, d: string | undefined) => String(BOOT + Number(d ?? 0)))

function entriesOf(base: string): Map<string, Json | null> {
  const b = BASES.bases[base]
  if (b === undefined) throw new Error(`no base ${base}`)
  const out = b.extends ? entriesOf(b.extends) : new Map<string, Json | null>()
  for (const [path, value] of Object.entries(b.entries)) setPath(out, path, value as Json | null)
  return out
}
function setPath(entries: Map<string, Json | null>, path: string, value: Json | null): void {
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (value !== null) entries.set(path, value)
}
const memberBytes = (name: string): Buffer => Buffer.from(`${name}: a member of the test drive\n`.repeat(3), 'latin1')
const GROUP: Record<string, string> = { 'apply.cmd': 'win32', 'apply.sh': 'posix', 'start-hilbertraum.cmd': 'win32', 'start-hilbertraum.command': 'darwin', 'start-hilbertraum.sh': 'linux' }
const groupOf = (name: string): string | undefined => GROUP[name] ?? (name.endsWith('.exe') ? 'win32' : name.endsWith('.app.zip') ? 'darwin' : name.endsWith('.AppImage') ? 'linux' : undefined)

interface Drive {
  dir: string
  root: string
  outside: string
  at(rel: string): string
  rel(path: string): string
}
function makeDrive(): Drive {
  const dir = tempRoot('updates-handoff')
  const root = join(dir, 'drive')
  const outside = join(dir, 'outside')
  mkdirSync(root)
  mkdirSync(outside)
  return { dir, root, outside, at: (rel) => join(root, ...rel.split('/')), rel: (path) => relative(root, path).split(sep).join('/') }
}

/** What a case changes of the staged update before it is written (its `changeWords`, by id). */
interface Staged {
  version: string
  payload: Json & { files: Array<{ name: string; size: number; sha256: string; group?: string }> }
  members: Map<string, Buffer>
  envelope: EnvelopeSpec
  envelopeBytes?: Buffer
  stagedJson?: Json
  /** null: no staged.txt. */
  stagedTxt?: string[] | null
}
type StagedChange = (s: Staged) => void

function stagedUpdate(drive: Drive, rel: string, version: string, change?: StagedChange): void {
  const dir = drive.at(rel)
  mkdirSync(join(dir, 'files'), { recursive: true })
  const members = new Map(BASES.members.map((name) => [name.replace('1.1.0', version), memberBytes(name.replace('1.1.0', version))]))
  const entry = (name: string, bytes: Buffer): { name: string; size: number; sha256: string; group?: string } => {
    const group = groupOf(name)
    return { name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...(group === undefined ? {} : { group }) }
  }
  const files = [...members].map(([name, bytes]) => entry(name, bytes))
  const s: Staged = { version, payload: { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', files }, members, envelope: { sign: 'test' } }
  change?.(s)
  for (const [name, bytes] of s.members) writeFileSync(join(dir, 'files', name), bytes)
  const envelope = s.envelopeBytes ?? envelopeBytes(Buffer.from(JSON.stringify(s.payload)), s.envelope, SIGNERS)
  writeFileSync(join(dir, 'hilbertraum-release.dsse.json'), envelope)
  const listed = s.stagedJson ?? { format: 1, version, files: s.payload.files }
  writeFileSync(join(dir, 'staged.json'), JSON.stringify(listed))
  const txt = s.stagedTxt === undefined ? (listed.files as Array<{ name: string; size: number }>).map((f) => `${f.size} ${f.name}`) : s.stagedTxt
  if (txt !== null) writeFileSync(join(dir, 'staged.txt'), txt.map((l) => `${l}\n`).join(''))
}

function outsideFolder(drive: Drive, name: string): string {
  const target = join(drive.outside, name)
  mkdirSync(target, { recursive: true })
  return target
}

function writeEntry(drive: Drive, rawPath: string, spec: Json, change?: StagedChange): void {
  const path = drive.at(fill(rawPath))
  mkdirSync(dirname(path), { recursive: true })
  if (spec.dir === true) mkdirSync(path, { recursive: true })
  else if (typeof spec.text === 'string') writeFileSync(path, Buffer.from(fill(spec.text), 'latin1'))
  else if (Array.isArray(spec.lines)) {
    const eol = spec.eol === 'crlf' ? '\r\n' : '\n'
    writeFileSync(path, Buffer.from((spec.lines as string[]).map((l) => fill(l) + eol).join(''), 'latin1'))
  } else if (typeof spec.hex === 'string') writeFileSync(path, Buffer.from(spec.hex, 'hex'))
  else if (spec.empty === true) writeFileSync(path, '')
  else if (typeof spec.file === 'string') writeFileSync(path, Buffer.from(`file ${spec.file}\n`, 'latin1'))
  else if (typeof spec.script === 'string') writeFileSync(path, memberBytes(spec.script))
  else if (typeof spec.link === 'string' || typeof spec.junction === 'string') {
    const name = (spec.link ?? spec.junction) as string
    const target = spec.outside === true ? outsideFolder(drive, name) : drive.at(name)
    mkdirSync(target, { recursive: true })
    symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')
  } else if (typeof spec.stagedUpdate === 'object' && spec.stagedUpdate !== null) stagedUpdate(drive, rawPath, (spec.stagedUpdate as { version: string }).version, change)
  else throw new Error(`an entry this harness does not build: ${JSON.stringify(spec)}`)
}

/** A change of the drive while the app runs (a null value takes the entry off). */
function setRoot(drive: Drive, set: Json): void {
  for (const [raw, value] of Object.entries(set)) {
    rmSync(drive.at(fill(raw)), { recursive: true, force: true })
    if (value !== null) writeEntry(drive, raw, value as Json)
  }
}

function buildDrive(drive: Drive, entries: Map<string, Json | null>, change?: StagedChange): void {
  for (const [path, spec] of [...entries].sort(([a], [b]) => a.localeCompare(b))) if (spec !== null) writeEntry(drive, path, spec, change)
}

function caseEntries(c: Case, base = c.drive?.base ?? 'staged'): Map<string, Json | null> {
  const entries = entriesOf(base)
  for (const [raw, value] of Object.entries({ ...(c.drive?.set ?? {}), ...(c.change ?? {}) })) {
    const path = fill(raw)
    if (!(path.startsWith('updates/staging/') && path.split('/').length >= 4)) setPath(entries, path, value as Json | null)
  }
  const lines = c.lines ?? (c as { lastResult?: string[] | null }).lastResult
  if (Array.isArray(lines)) entries.set('updates/last-result.txt', { text: lines.map((l) => `\n${l}\n`).join('') })
  return entries
}

function snapshot(path: string): unknown {
  let info
  try {
    info = lstatSync(path)
  } catch {
    return 'absent'
  }
  if (info.isSymbolicLink()) return { link: readlinkSync(path) }
  if (info.isDirectory()) return { dir: readdirSync(path).sort().map((name) => [name, snapshot(join(path, name))]) }
  return { file: createHash('sha256').update(readFileSync(path)).digest('hex') }
}
function flat(path: string, prefix: string, out = new Map<string, string>()): Map<string, string> {
  const s = snapshot(path) as { dir?: Array<[string, unknown]> } | string
  if (typeof s === 'object' && s !== null && Array.isArray(s.dir)) {
    out.set(prefix, 'dir')
    for (const [name] of s.dir) flat(join(path, name), prefix === '' ? name : `${prefix}/${name}`, out)
  } else out.set(prefix, JSON.stringify(s))
  return out
}
const textLines = (path: string): string[] => {
  try {
    return readFileSync(path, 'latin1').split('\n').filter((l) => l !== '')
  } catch {
    return []
  }
}

// ---- the service on the drive, with the case's host, faults and deps

const failure = (code: string, syscall: string): Error => Object.assign(new Error(`injected ${code}`), { code, syscall })

interface Gate {
  reached: Promise<void>
  release(): void
  hit(): Promise<void>
}
function gate(): Gate {
  let reach!: () => void
  let open!: () => void
  const reached = new Promise<void>((r) => (reach = r))
  const opened = new Promise<void>((r) => (open = r))
  return { reached, release: () => open(), hit: () => (reach(), opened) }
}

interface Options {
  faults?: Fault[]
  /** A failure a case says in words: (call, drive-relative path) to an error, or null. */
  fail?: (call: string, rel: string) => Error | null
  /** Holds the first matching staging call until released. */
  hold?: { when: (call: string, rel: string) => boolean; gate: Gate }
  deps?: Partial<HandoffDeps>
  /** #935's question, #888's save and the re-test at `confirm` (part B's setHandoffQuestions) over the defaults: nothing
   *  to ask, nothing unsaved, no task running. Null: none set. */
  questions?: Partial<HandoffQuestions> | null
  chooseFile?: () => Promise<string | null>
  policy?: { install: string; maxVersion: string | null }
  host?: Case['host']
  osVersion?: string | null
  glibc?: string | null
  /** The drive's free bytes (`host.free`). */
  free?: number
  /** Every staging call, `<call> <drive-relative path>`, in order (fix round 1's rows). */
  record?: string[]
  /** The policy a row changes between two calls (ord-other-refusal-between-writes-again). */
  policyRef?: { value: Options['policy'] }
  /** How many times the policy was read (status's held reads). */
  count?: { policy: number }
  /** The listing of the drive's root the service is handed (`reads.rootApps`), in place of drive-release.ts's (a root
   *  that cannot be listed: T7.1 part C's `mac`). */
  rootApps?: (rootPath: string) => readonly RootApp[]
}

interface Harness {
  drive: Drive
  service: UpdateService
  quits: ArmedHandoff[]
  mono: { value: number }
  /** The hand-off's spawns after the lock, by the file each started. */
  spawns: string[]
}

function stagingFs(drive: Drive, o: Options): StagingFileSystem {
  const real = NODE_STAGING_FS
  const held = new Set<Gate>()
  const check = async (call: string, path: string): Promise<void> => {
    const rel = drive.rel(path)
    o.record?.push(`${call} ${rel}`)
    const f = (o.faults ?? []).find((x) => x.op === call && (x.path === '' || x.path === rel))
    if (f) throw failure(f.code, f.syscall)
    const e = o.fail?.(call, rel)
    if (e) throw e
    if (o.hold && !held.has(o.hold.gate) && o.hold.when(call, rel)) {
      held.add(o.hold.gate)
      await o.hold.gate.hit()
    }
  }
  return {
    ...real,
    lstat: async (p) => (await check('lstat', p), real.lstat(p)),
    readdir: async (p) => (await check('readdir', p), real.readdir(p)),
    statfs: async (p) => (await check('statfs', p), o.free === undefined ? real.statfs(p) : { bsize: 1, bavail: o.free }),
    unlink: async (p) => (await check('unlink', p), real.unlink(p)),
    rmdir: async (p) => (await check('rmdir', p), real.rmdir(p)),
    rename: async (a, b) => (await check('rename', a), real.rename(a, b)),
    mkdir: async (p) => (await check('mkdir', p), real.mkdir(p)),
    open: async (p, flags) => {
      await check('open', p)
      const h = await real.open(p, flags)
      return {
        ...h,
        read: async (b, off, len, pos) => (await check('read', p), h.read(b, off, len, pos)),
        write: async (b, off, len) => (await check('write', p), h.write(b, off, len)),
        close: async () => (await check('close', p), h.close())
      }
    }
  }
}

function step1Io(drive: Drive, o: Options): { sync: ApplyingSyncIo; io: ApplyingIo } {
  const f = (op: string, path: string): Error | null => {
    const x = (o.faults ?? []).find((y) => y.op === op && y.path === drive.rel(path))
    return x ? failure(x.code, x.syscall) : (o.fail?.(op, drive.rel(path)) ?? null)
  }
  const asRead = (e: Error | null): { kind: 'failed'; cause: { code: string; syscall: string } } | null =>
    e ? { kind: 'failed', cause: { code: (e as Error & { code: string }).code, syscall: (e as Error & { syscall: string }).syscall } } : null
  // `hold` stops the first matching removal step of step (1) as it stops a staging call.
  let held = false
  const holdAt = async (call: string, path: string): Promise<void> => {
    if (o.hold && !held && o.hold.when(call, drive.rel(path))) {
      held = true
      await o.hold.gate.hit()
    }
  }
  return {
    sync: {
      ...NODE_APPLYING_SYNC_IO,
      lstat: (p) => {
        const e = f('lstat', p)
        if (e) throw e
        return NODE_APPLYING_SYNC_IO.lstat(p)
      },
      readText: (p) => asRead(f('read', p)) ?? NODE_APPLYING_SYNC_IO.readText(p)
    },
    io: {
      ...NODE_APPLYING_IO,
      readText: async (p) => {
        await holdAt('step1-read', p)
        return asRead(f('read', p)) ?? NODE_APPLYING_IO.readText(p)
      },
      unlink: async (p) => {
        const e = f('unlink', p)
        if (e) throw e
        await holdAt('step1-unlink', p)
        return NODE_APPLYING_IO.unlink(p)
      }
    }
  }
}

function policyOf(base: UpdatePolicy, p: Options['policy']): UpdatePolicy {
  if (p === undefined) return base
  return { ...base, install: p.install as UpdatePolicy['install'], maxVersion: p.maxVersion == null ? null : semver(p.maxVersion) }
}

/** What the hand-off after the lock is handed here (T7.1 part A2): a spawn that "runs the script" at once (it creates
 *  `started` in its working folder, then the child starts), the shells as regular files with an execute bit, a
 *  `SystemRoot`, no wait, a box that closes at once. The real parts are update-service-deps.test.ts's; the hand-off's
 *  own cases are updates-after-lock.test.ts's. */
function afterLockParts(spawns: string[]): AfterLockParts {
  return {
    pid: PIDS.own,
    env: () => ({ SystemRoot: 'C:\\Windows', PATH: '/usr/bin:/bin' }),
    stat: async () => ({ isFile: () => true, mode: 0o100755 }),
    delay: async () => undefined,
    box: async () => undefined,
    spawn: (file, _args, options) => {
      spawns.push(file)
      writeFileSync(join(options.cwd, 'started'), '')
      const child = new EventEmitter() as EventEmitter & { pid?: number }
      child.pid = 7_003
      process.nextTick(() => child.emit('spawn'))
      return child as unknown as SpawnedChild
    }
  }
}
/** The quit's lifecycle as the hand-off reads it when nothing ends the app meanwhile. */
const RUNNING: HandoffControl = { endAsked: () => false, spawned: () => undefined, exited: () => false }

function startService(drive: Drive, o: Options = {}): Harness {
  const host = o.host ?? {}
  const mono = { value: 1_000 }
  const quits: ArmedHandoff[] = []
  const spawns: string[] = []
  const { sync, io } = step1Io(drive, o)
  const driveApp = host.driveApp !== false
  const step1 = createStep1({ platform: OS, computer: () => COMPUTER, pids: { own: PIDS.own, parent: PIDS.parent }, driveApp: () => driveApp, signal: (pid) => (pid === PIDS.live ? 'live' : 'dead'), delay: async () => undefined, sync, io })
  const policy = o.policy ?? host.policy
  const startAnswer = olderThanDrive({ platform: OS, runningVersion: semver(host.running ?? '1.0.0'), rootApps: rootApps(drive.root) })
  const service = createUpdateService({
    paths: { rootPath: drive.root, configPath: drive.at('config'), isPreparedDrive: host.prepared !== false },
    keys: host.keys === 'empty' ? [] : KEYS,
    runningVersion: semver(host.running ?? '1.0.0'),
    host: { platform: OS, osVersion: () => (o.osVersion === undefined ? OS_VERSION[OS] : o.osVersion), glibc: () => (o.glibc === undefined ? (OS === 'linux' ? '2.39' : null) : o.glibc), uiLanguage: () => 'en' },
    clock: { now: () => NOW, monotonic: () => mono.value },
    reads: {
      policy: (dir) => {
        if (o.count !== undefined) o.count.policy++
        return policyOf(readUpdatePolicy(dir), o.policyRef?.value ?? policy)
      },
      driveRelease: readDriveRelease,
      rootApps: o.rootApps ?? rootApps,
      kitSupport: readKitSupport,
      buildDate: () => null
    },
    chooseFile: o.chooseFile ?? (async () => null),
    appendLog: appendUpdateLogLine,
    fs: { bundle: NODE_BUNDLE_FS, staging: stagingFs(drive, o), start: NODE_START_FS },
    startHook: step1,
    handoff: {
      step1,
      // T7.9 part B: the start's own check (the deps module's one answer for the start and step (0)), from the drive's
      // root as the start finds it; drive-release.ts's listing, never the row's `rootApps` (a later call's listing). One
      // answer for the process, made before the service is built, as the deps module's.
      olderThanDrive: () => startAnswer,
      driveApp: () => driveApp,
      syncedFolder: async () => false,
      computer: () => COMPUTER,
      afterLock: afterLockParts(spawns),
      ...o.deps
    }
  })
  service.setHandoffQuit((armed) => void quits.push(armed))
  if (o.questions !== null) service.setHandoffQuestions({ askTasks: async () => NOTHING_TO_ASK, saveChanges: async () => 'go-on', tasksRunning: () => false, ...o.questions })
  return { drive, service, quits, mono, spawns }
}

/** #935's answers as the service takes them: nothing running to ask about (go on, no task named), and "Let it finish
 *  first". */
const NOTHING_TO_ASK: HandoffTasksAnswer = Object.freeze({ kind: 'go-on', agreed: Object.freeze([]) })
const LET_IT_FINISH: HandoffTasksAnswer = Object.freeze({ kind: 'aborted' })

/** The case's drive in place when the start step has ended (both parts), as `atStart` says. */
async function setUp(c: Case, o: Options = {}, change?: StagedChange): Promise<Harness> {
  const drive = makeDrive()
  const entries = caseEntries(c)
  const atStart = new Map(entries)
  if (c.atStart?.folder === 'absent') setPath(atStart, 'updates/applying', null)
  for (const [path, value] of Object.entries(c.atStart?.set ?? {})) setPath(atStart, fill(path), (value as Json | null)?.asBase === true ? (entriesOf(c.drive!.base).get(fill(path)) ?? null) : (value as Json | null))
  buildDrive(drive, atStart)
  // A path below a staged update: `set`'s before the start, `change`'s (and `changeWords`') after it, when the start's
  // sweep has found the staged update (record §5.4 "The verification": the drive may change while the app runs).
  const below = (set: Json): void => {
    for (const [raw, value] of Object.entries(set)) {
      const path = fill(raw)
      if (!path.startsWith('updates/staging/') || path.split('/').length < 4) continue
      rmSync(drive.at(path), { recursive: true, force: true })
      if (value !== null) writeEntry(drive, path, value as Json)
    }
  }
  below(c.drive?.set ?? {})
  const h = startService(drive, { ...o, host: { ...c.host, ...o.host } })
  await h.service.status()
  h.mono.value += 1_000
  if (change !== undefined || c.change !== undefined) {
    for (const [path, spec] of entries)
      if (spec !== null && typeof spec.stagedUpdate === 'object') {
        rmSync(drive.at(path), { recursive: true, force: true })
        writeEntry(drive, path, spec, change)
      }
    below(c.change ?? {})
  }
  if (c.atStart !== undefined) {
    const changed = new Set([...atStart.keys(), ...entries.keys()].filter((k) => JSON.stringify(atStart.get(k)) !== JSON.stringify(entries.get(k))))
    for (const path of [...changed].sort().reverse()) rmSync(drive.at(path), { recursive: true, force: true })
    for (const path of [...changed].sort()) if (entries.get(path)) writeEntry(drive, path, entries.get(path)!, change)
  }
  return h
}

// ---- holding an end against `expect`

const shape = (pattern: string): RegExp =>
  new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('<token16>', '[0-9a-f]{16}').replaceAll('<uuid>', '[0-9a-f-]{36}').replaceAll('<n>', '[0-9]+')}$`)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

interface Before {
  tree: Map<string, string>
  log: number
  lastResult: number
}
const before = (h: Harness): Before => ({ tree: flat(h.drive.root, ''), log: textLines(h.drive.at('updates/update.log')).length, lastResult: textLines(h.drive.at('updates/last-result.txt')).length })

function expectAnswer(answer: Json, e: Expect, label: string): void {
  if (e.answer === undefined) return
  expect(answer.kind, `${label}: the answer`).toBe(e.answer)
  if (e.answer === 'refused') {
    const refusal = answer.refusal as { code: string; params: Json }
    expect(refusal.code, `${label}: the code`).toBe(e.code)
    if (e.recheck !== undefined) expect(answer.recheck, `${label}: recheck`).toBe(e.recheck)
    if (e.params !== undefined && !Array.isArray(e.params)) expect(refusal.params).toEqual(JSON.parse(fill(JSON.stringify(e.params))))
  }
  if (e.answer === 'confirm') {
    expect(answer.token, `${label}: a uuid token`).toMatch(UUID)
    if (e.token !== undefined) expect(answer.token, `${label}: the token`).toMatch(shape(e.token))
    if (e.version !== undefined) expect(answer.version, `${label}: the version`).toBe(e.version)
  }
}

async function expectEnd(h: Harness, b: Before, wanted: Expect & { afterCall?: Expect['after'] }, label: string): Promise<void> {
  const e: Expect = { ...wanted, after: wanted.after ?? wanted.afterCall }
  if (e.log !== undefined) {
    const lines = textLines(h.drive.at('updates/update.log')).slice(b.log).map((l) => l.replace(/ t=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, ''))
    expect(lines.length, `${label}: the lines ${JSON.stringify(lines)}`).toBe(e.log.length)
    e.log.forEach((want, i) => {
      if (typeof want === 'string') expect(lines[i], label).toBe(fill(want))
      else expect(lines[i], label).toMatch(new RegExp(`^${shape(fill(want.line)).source.slice(1, -1)}( err=[A-Z][A-Z0-9_]*)?( syscall=[a-z0-9_]+)?$`))
    })
  }
  if (e.lastResult !== undefined) {
    const lines = textLines(h.drive.at('updates/last-result.txt')).slice(b.lastResult)
    expect(lines.length, `${label}: last-result lines ${JSON.stringify(lines)}`).toBe(e.lastResult.length)
    e.lastResult.forEach((want, i) => expect(lines[i], label).toMatch(shape(fill(want))))
  }
  if (e.shutdown !== undefined) expect(h.quits.length, `${label}: the quit`).toBe(e.shutdown === 'quit' ? 1 : 0)
  const after = flat(h.drive.root, '')
  const named = [...Object.keys(e.after?.paths ?? {}).map((p) => fill(p)), 'updates/update.log', 'updates/last-result.txt']
  for (const [raw, want] of Object.entries(e.after?.paths ?? {})) {
    const path = fill(raw)
    if (want.absent === true) expect(snapshot(h.drive.at(path)), `${label}: ${path}`).toBe('absent')
    else if (want.unchanged === true) expect(after.get(path), `${label}: ${path}`).toBe(b.tree.get(path))
    else if (want.empty === true) expect(after.get(path), `${label}: ${path}`).toBe(JSON.stringify({ file: createHash('sha256').update('').digest('hex') }))
    else if (want.dir === true) expect(after.get(path), `${label}: ${path}`).toBe('dir')
  }
  if (e.after?.rest === 'unchanged') {
    const inNamed = (p: string): boolean => named.some((n) => p === n || p.startsWith(`${n}/`))
    for (const [path, value] of b.tree) if (!inNamed(path)) expect(after.get(path), `${label}: ${path} stays`).toBe(value)
    for (const path of after.keys()) if (!inNamed(path) && !path.startsWith('updates/.write-probe')) expect(b.tree.has(path), `${label}: ${path} is new`).toBe(true)
  }
  if (e.status !== undefined) await expectStatus(h, e.status, label)
}

async function expectStatus(h: Harness, want: Json, label: string): Promise<void> {
  h.mono.value += 1_000
  const s = await h.service.status()
  const drive = s.drive as Json
  for (const [key, value] of Object.entries(want)) {
    // T7.9 part A (a recorded changed assertion): `outcome` and `lastAttempt` are built now, so a case that names them is
    // held to them; part B (recorded): `olderThanDrive` too. `updated` stays with the confirmation's rows.
    if (key === 'updated') continue
    const got = key === 'handoff' ? s.handoff : drive[key]
    expect(got, `${label}: status ${key}`).toEqual(value)
  }
}

// ---- what a case says in words, by id

const SYNCED_YES = { syncedFolder: async () => true }
const WORDS: Record<string, Options> = {
  'ord-restart-synced-folder': { deps: SYNCED_YES },
  'ord-continue-synced-folder-goes-on': { deps: SYNCED_YES },
  'ord-not-available-comes-before-synced-folder': { deps: SYNCED_YES },
  'ord-synced-folder-comes-before-pre-check': { deps: SYNCED_YES, faults: [{ op: 'open', path: 'updates/.write-probe', code: 'EROFS', syscall: 'open' }] },
  'ord-restart-question-935-let-it-finish': { questions: { askTasks: async () => LET_IT_FINISH } },
  'ord-restart-save-888-cancel-the-update': { questions: { saveChanges: async () => 'aborted' } },
  'ord-restart-question-935-go-on': { questions: { askTasks: async () => ({ kind: 'go-on', agreed: ['translation-queued'] }) } },
  'ord-other-refusal-between-writes-again': { policy: { install: 'managed', maxVersion: null } },
  'ord-abort-twice-one-line': { questions: { askTasks: async () => LET_IT_FINISH } },
  'rc2-cant-check-linux-floor': { glibc: null },
  'rcr-enoent-not-confirmed-drive-gone': {
    fail: (() => {
      let on = false
      return (call: string, rel: string): Error | null => {
        if (rel === 'updates/staging/1.1.0/hilbertraum-release.dsse.json' && call === 'open') on = true
        return on && (rel === 'updates/staging/1.1.0' || rel.startsWith('updates/staging/1.1.0/')) ? failure('ENOENT', call) : null
      }
    })()
  },
  'rcr-member-enoent-not-confirmed': {
    fail: (() => {
      let on = false
      return (call: string, rel: string): Error | null => {
        if (call === 'open' && rel === `updates/staging/1.1.0/files/${BASES.members[2]}` && !on) {
          on = true
          return failure('ENOENT', 'open')
        }
        return on && call === 'lstat' && rel === 'updates/staging/1.1.0' ? failure('EIO', 'lstat') : null
      }
    })()
  }
}

/** A case's `changeWords`, as a change of the staged update. */
const resign = (s: Staged): void => void (s.envelopeBytes = undefined)
const CHANGES: Record<string, StagedChange> = {
  'rc1-envelope-over-4-mib': (s) => void (s.envelope = { sign: 'test', padTo: 4_194_305 }),
  'rc1-envelope-file-damaged': (s) => void (s.envelopeBytes = Buffer.from('{"payloadType":', 'latin1')),
  'rc1-envelope-not-genuine': (s) => void (s.envelope = { sign: 'test', tamperSig: true }),
  'rc1-envelope-not-an-update': (s) => void (s.envelope = { sign: 'test', payloadType: 'application/json' }),
  'rc1-payload-of-another-product': (s) => void (s.payload.product = 'another-product'),
  'rc1-payload-version-not-the-folders': (s) => {
    const listed = { format: 1, version: s.version, files: [...s.payload.files] }
    s.payload.version = '1.1.1'
    s.stagedJson = listed
  },
  'rc1-staged-json-size-differs': (s) => void (s.stagedJson = { format: 1, version: s.version, files: s.payload.files.map((f) => (f.name.endsWith('.AppImage') ? { ...f, size: f.size + 1 } : f)) }),
  'rc1-staged-json-sha256-differs': (s) => void (s.stagedJson = { format: 1, version: s.version, files: s.payload.files.map((f) => (f.name === 'apply.cmd' ? { ...f, sha256: 'a'.repeat(64) } : f)) }),
  'rc1-staged-json-name-not-in-payload': (s) => {
    const extra = memberBytes('extra.txt')
    s.members.set('extra.txt', extra)
    s.stagedJson = { format: 1, version: s.version, files: [...s.payload.files, { name: 'extra.txt', size: extra.length, sha256: createHash('sha256').update(extra).digest('hex') }] }
  },
  'rc1-staged-txt-line-size-differs': (s) => void (s.stagedTxt = s.payload.files.map((f, i) => `${i === 0 ? f.size + 1 : f.size} ${f.name}`)),
  'rc1-staged-txt-other-order': (s) => {
    const lines = s.payload.files.map((f) => `${f.size} ${f.name}`)
    s.stagedTxt = [lines[1]!, lines[0]!, ...lines.slice(2)]
  },
  'rc1-staged-txt-line-missing': (s) => void (s.stagedTxt = s.payload.files.filter((f) => f.name !== 'read-me-first.txt').map((f) => `${f.size} ${f.name}`)),
  'rc1-staged-txt-missing-comes-first': (s) => {
    s.envelope = { sign: 'other' }
    s.stagedTxt = null
  },
  'rc2-os-too-old': (s) => void (s.payload.requires = { [OS === 'darwin' ? 'darwin' : OS]: FLOOR_ABOVE[OS] }),
  'rc2-cant-check-linux-floor': (s) => void (s.payload.requires = { linux: '2.40' }),
  'rc2-unknown-signer': (s) => void (s.envelope = { sign: 'other' }),
  'rc2-needs-in-between': (s) => void (s.payload.min_upgrade_from = '1.0.5'),
  'rc2-too-new': (s) => void (s.envelope = { sign: 'test', junkSignatures: 64 }),
  'rc2-for-newer-hilbertraum': (s) => void (s.payload.kind = 'model-pack'),
  'rc2-wrong-channel': (s) => void (s.payload.channel = 'beta'),
  'rc2-no-helper': (s) => winOnly(s),
  'rc2-no-helper-comes-before-staged-txt': (s) => {
    winOnly(s)
    s.stagedTxt = s.payload.files.slice(1).map((f) => `${f.size} ${f.name}`)
  },
  'rc2-payload-verdict-comes-before-entries': (s) => {
    s.payload.min_upgrade_from = '1.0.5'
    s.stagedJson = { format: 1, version: s.version, files: s.payload.files.map((f) => (f.name === 'apply.cmd' ? { ...f, sha256: 'b'.repeat(64) } : f)) }
  },
  'rc-flag-old-file': (s) => void (s.payload.issued = '2025-11-01T08:00:00Z'),
  'rc-flag-issued-in-future': (s) => void (s.payload.issued = '2026-11-29T08:00:00Z'),
  'rc-flag-other-system-floors': (s) => void (s.payload.requires = { [OTHER_OS[OS]]: FLOOR_ABOVE[OTHER_OS[OS]] }),
  'rc-unlisted-twin-in-files': (s) => {
    winOnly(s)
    s.members.set('apply.sh', memberBytes('apply.sh'))
  },
  'rh-member-one-byte-changed': (s) => flip(s, (n) => n.endsWith('-portable.exe')),
  'rh-other-systems-member-changed': (s) => flip(s, (n) => n.endsWith('.AppImage')),
  'rh-apply-script-changed': (s) => flip(s, (n) => n === SCRIPT[OS]),
  'rh-member-shorter': (s) => void s.members.set('start-hilbertraum.sh', s.members.get('start-hilbertraum.sh')!.subarray(1))
}
function winOnly(s: Staged): void {
  s.members.delete('apply.sh')
  s.payload.files = s.payload.files.filter((f) => f.name !== 'apply.sh')
  resign(s)
}
/** The payload's list made again from the members as they are now (so staged.json and staged.txt too). */
function relist(s: Staged): void {
  s.payload.files = [...s.members].map(([name, bytes]) => {
    const group = groupOf(name)
    return { name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...(group === undefined ? {} : { group }) }
  })
}
/** One byte of a member changed after the lists were made (its size stays). */
function flip(s: Staged, which: (name: string) => boolean): void {
  for (const [name, bytes] of s.members)
    if (which(name)) {
      const copy = Buffer.from(bytes)
      copy[0] = copy[0]! ^ 1
      s.members.set(name, copy)
    }
}
// rc2-same-or-older: the drive's version (config/drive-release.json) is 1.2.0.
// It counts (record 2.5) where a root app carries it: another system's artifact at 1.2.0 (this system's stay 1.0.0).
const DRIVE_RELEASE_120 = {
  'config/drive-release.json': { text: JSON.stringify({ format: 1, app_version: '1.2.0' }) },
  [BASES.artifact[OTHER_OS[OS]].replace('<v>', '1.2.0')]: { file: 'app-other-1.2.0' }
}

// ---- one case: its call or calls, then its end

const hostsOf = (c: Case): Os[] => (c.host?.os === undefined ? ['win32', 'darwin', 'linux'] : Array.isArray(c.host.os) ? c.host.os : [c.host.os])
const argOf = (c: Case): unknown => {
  const action = c.action ?? c.event?.action
  if (action === 'restart') return { action: 'restart', version: '1.1.0' }
  if (action === 'continue') return { action: 'continue' }
  return (c.event?.call ?? c.call)?.arg
}
const channelOf = (c: Case): string => (c.action ?? c.event?.action ? 'updates:handoff' : ((c.event?.call ?? c.call)?.channel ?? 'updates:handoff'))

async function callChannel(h: Harness, channel: string, arg: unknown): Promise<Json> {
  const s = h.service
  const answer =
    channel === 'updates:handoff' ? await s.handoff(arg)
    : channel === 'updates:importFile' ? await s.importFile(arg)
    : channel === 'updates:discardStaged' ? await s.discardStaged(arg)
    : channel === 'updates:cancel' ? await s.cancel()
    : channel === 'updates:status' ? await s.status()
    : channel === 'updates:supportDetails' ? await s.supportDetails(arg)
    : channel === 'updates:notice' ? await s.notice(arg)
    : null
  if (answer === null) throw new Error(`a channel this file does not call: ${channel}`)
  h.mono.value += 1_000
  return answer as unknown as Json
}

/** A case's calls that each read the policy anew, by id (its `given` words: "the policy reads managed", ...). */
const POLICY_PER_CALL: Record<string, Array<Options['policy']>> = {
  'ord-other-refusal-between-writes-again': [
    { install: 'managed', maxVersion: null },
    { install: 'invalid', maxVersion: null },
    { install: 'managed', maxVersion: null }
  ]
}

async function runCase(c: Case, o: Options = {}, expectAll: Expect = {}): Promise<void> {
  const words = WORDS[c.id] ?? {}
  const free = (c.host as { free?: number } | undefined)?.free
  const perCall = POLICY_PER_CALL[c.id]
  const policyRef = { value: perCall?.[0] }
  // `expect.while`: `status.handoff` while #935's question or #888's save is up, read from inside the question.
  const whileUp = (c.expect as { while?: { status?: { handoff?: unknown } } } | undefined)?.while?.status
  const ref: { h?: Harness } = {}
  const seen: unknown[] = []
  const asking = <T,>(ask: (() => Promise<T>) | undefined, otherwise: T) => async (): Promise<T> => {
    seen.push((await ref.h!.service.status()).handoff)
    return ask === undefined ? otherwise : ask()
  }
  // The row's own deps and questions over the case's words, and the question read from inside whichever is handed.
  const deps: Partial<HandoffDeps> = { ...words.deps, ...o.deps }
  const given: Partial<HandoffQuestions> = { ...words.questions, ...o.questions }
  const questions = whileUp === undefined ? given : { ...given, askTasks: asking(given.askTasks, NOTHING_TO_ASK), saveChanges: asking(given.saveChanges, 'go-on' as const) }
  const h = await setUp(c, { ...words, ...o, deps, questions, free, policyRef, faults: [...(c.faults ?? []), ...(words.faults ?? []), ...(o.faults ?? [])] }, CHANGES[c.id])
  ref.h = h
  // "the same `continue` call a second time in this process": the first time, before the case's call.
  if (c.id === 'cap-b-same-refusal-twice-one-line') await h.service.handoff({ action: 'continue' })
  // A sequence of calls stands in `calls` or in `event.calls` (order.json's three, cap.json's one).
  const steps = c.calls ?? (c.event as { calls?: Case['calls'] } | undefined)?.calls
  const calls = steps ?? [{ expect: { ...expectAll, ...c.expect } }]
  const tokens = new Map<string, string>()
  for (const [i, step] of calls.entries()) {
    // T7.9 part B: a step that changes the drive while the app runs (token.json's three older-than-drive sequences:
    // the newer artifact comes to the root), and calls nothing.
    if (step.set !== undefined) {
      setRoot(h.drive, step.set as Json)
      continue
    }
    const b = before(h)
    let channel = channelOf(c)
    let arg = argOf(c)
    if (perCall !== undefined) policyRef.value = perCall[i]
    if (steps !== undefined) {
      channel = 'updates:handoff'
      if (step.restart === true || step.action === 'restart') arg = { action: 'restart', version: '1.1.0' }
      else if (step.continue === true || step.action === 'continue') arg = { action: 'continue' }
      else if (typeof step.confirm === 'string') arg = { action: 'confirm', confirmToken: tokens.get(step.confirm) ?? step.confirm }
      else if (typeof step.abort === 'string') arg = { action: 'abort', confirmToken: tokens.get(step.abort) ?? step.abort }
      else if (typeof step.channel === 'string') {
        channel = step.channel
        arg = step.arg
      } else if (step.call !== undefined) {
        channel = (step.call as { channel: string }).channel
        arg = (step.call as { arg?: unknown }).arg
      } else arg = argOf(c)
      if (step.restart === undefined && step.continue === undefined && step.action === undefined && step.confirm === undefined && step.abort === undefined && step.channel === undefined && step.call === undefined) channel = channelOf(c)
    }
    const answer = await callChannel(h, channel, arg)
    if (typeof step.as === 'string' && typeof answer.token === 'string') tokens.set(step.as, answer.token)
    const e = { ...expectAll, ...(step.expect ?? {}) } as Expect
    expectAnswer(answer, e, `${c.id} call ${i + 1}`)
    await expectEnd(h, b, e, `${c.id} call ${i + 1}`)
    if (e.afterSpawn !== undefined) await expectAfterSpawn(h, answer, e.afterSpawn, `${c.id} call ${i + 1}`)
  }
  if (whileUp !== undefined) {
    expect(seen.length, `${c.id}: a question was up`).toBeGreaterThan(0)
    for (const s of seen) expect(s, `${c.id}: status.handoff while a question is up`).toEqual(whileUp.handoff)
  }
}

/** `afterSpawn` (cap.json, recheck.json): the `confirm` that redeems the case's token, the quit's lock answering
 *  `clean`, then the hand-off: one spawn, and by then the marker `created` new and empty, each `written` script the
 *  staged update's bytes (updates/staging/1.1.0/files/), each `notWritten` one absent. */
async function expectAfterSpawn(h: Harness, answer: Json, want: NonNullable<Expect['afterSpawn']>, label: string): Promise<void> {
  expect(answer.kind, `${label}: a token to confirm`).toBe('confirm')
  expect((await h.service.handoff({ action: 'confirm', confirmToken: answer.token })).kind, `${label}: confirm`).toBe('quitting')
  expect(h.quits, `${label}: the quit`).toHaveLength(1)
  const path = want.created === undefined ? null : fill(want.created)
  if (path !== null) expect(snapshot(h.drive.at(path)), `${label}: ${path} before the spawn`).toBe('absent')
  await h.quits[0]!.afterLock('clean', RUNNING)
  expect(h.spawns, `${label}: one spawn`).toHaveLength(1)
  if (path !== null) expect(snapshot(h.drive.at(path)), `${label}: ${path}`).toEqual({ file: createHash('sha256').update('').digest('hex') })
  for (const raw of want.written ?? []) {
    const at = fill(raw)
    const staged = `updates/staging/1.1.0/files/${at.split('/').at(-1)!}`
    expect(snapshot(h.drive.at(at)), `${label}: ${at} written`).toEqual(snapshot(h.drive.at(staged)))
  }
  for (const raw of want.notWritten ?? []) expect(snapshot(h.drive.at(fill(raw))), `${label}: ${fill(raw)} not written`).toBe('absent')
}

/** The rows of one golden section: this host's cases run, the others are counted and skipped by one named reason. */
function rowsOf(cases: Case[], run: (c: Case) => Promise<void>, later: Record<string, string> = {}): void {
  for (const c of cases) {
    if (later[c.id] !== undefined) it.skip(`${c.id}: ${later[c.id]}`, () => undefined)
    else if (!hostsOf(c).includes(OS)) it.skip(`${c.id}: runs on the ${hostsOf(c).join(' and ')} legs`, () => undefined)
    else it(c.id, () => run(c))
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the cases this file leaves, each to its owner, by id', () => {
  it('every id named here is a golden case', () => {
    // T7.9 part B (recorded): the four cases T7.9 owned run here now, with the real check; named still, so an id that
    // drifts in the golden is red here and never a row that silently stops running.
    const later: Record<string, string[]> = {
      'here since T7.9 part B': ['tok-older-than-drive-yes-then-confirm', 'tok-older-than-drive-yes-then-abort', 'tok-older-than-drive-continue-token', 'of-null-older-than-drive']
    }
    const ids = new Set([...TOKEN.token.sequences, ...TOKEN.busy.cases, ...OFFERS.matrix].map((c) => c.id))
    for (const [owner, list] of Object.entries(later)) for (const id of list) expect(ids.has(id), `${owner}: ${id}`).toBe(true)
    // after-lock.json's sections are named with their owners below; part C the windows' keys (token.json `dialog`,
    // `window`, `card`).
    expect(read<Json>('handoff/after-lock.json')).toBeTypeOf('object')
  })

  // T7.1 A1 review M4, the other direction: every top-level section of every golden file under handoff/ and offers/,
  // every key inside a section run here, and every key a case of those sections holds, is run here, or is words, or
  // is named with the file or the later owner that runs it. A section or a key added to a golden later turns a row red.
  //
  // Beside it, by name (T7.9 part C fix round 1, lens A F13): confirm/cases.json is no file of these rows; its `window`
  // fields, which the window's rows do not all read, and their owners. `expect.window.code`: Home
  // (HomeUpdateNotice.test.tsx), Settings → Updates (UpdatesTab.test.tsx) and main's confirm rows
  // (updates-confirm.test.ts, `checkStatus`). `expect.window.keys` (cf-first-system-confirms): Home only.
  // `expect.window.places` (the same case): read by no row, words; both places run every case. `expect.window.never`:
  // the unlock card's row (WorkspaceGate.test.tsx). `expect.then[*].expect.window` (null in
  // cf-failed-run-not-tried-again-in-the-process, cf-count-file-not-deleted-run-ends-there,
  // cf-unconfirmed-not-deleted-run-ends-there and cf-log-append-fails-only-the-line-is-lost): main's confirm rows only
  // (`checkStatus` at every `then` step, updates-confirm.test.ts); no window row runs a `then` step.
  const HERE = 'here'
  const AFTER = 'updates-after-lock.test.ts (A2)'
  const C = 'part C (the windows: their keys, buttons, places)'
  const SECTIONS: Record<string, Record<string, string>> = {
    'handoff/after-lock.json': { contract: 'words', schema: 'words', lock: HERE, writeOrder: AFTER, acknowledged: AFTER, noAck: AFTER, failedSpawn: AFTER, box: `${AFTER} (its cases); update-service-deps.test.ts (A2: its keys, buttons, parent window)` },
    'handoff/bases.json': { contract: 'words', schema: 'words', members: HERE, scriptOf: HERE, artifact: HERE, bases: HERE },
    'handoff/cap.json': { contract: 'words', schema: 'words', markers: HERE, count: 'updates-last-result.test.ts (A1)', byCount: HERE },
    'handoff/handoff-file.json': { contract: 'words', schema: 'words', written: AFTER, restart: AFTER, boot: 'update-service-deps.test.ts (A2)', continue: AFTER },
    'handoff/order.json': { contract: 'words', schema: 'words', order: 'words (its places are the ord-*-comes-before-* cases)', arguments: HERE, cases: HERE },
    'handoff/recheck.json': { contract: 'words', schema: 'words', steps: 'words (its places are the *-comes-first and *-comes-before-* cases)', kind1: HERE, kind2: HERE, notAsked: HERE, readFails: HERE, reHash: HERE, passes: HERE },
    'handoff/spawn.json': { contract: 'words', schema: 'words', spawn: AFTER, systemRoot: AFTER, shell: AFTER, cwd: AFTER, driveApp: HERE, env: AFTER, classes: AFTER },
    'handoff/synced-folder.json': { contract: 'words', schema: 'words', how: 'words', win32: 'updates-synced-folder.test.ts (A1)', posix: 'updates-synced-folder.test.ts (A1)', import: HERE },
    'handoff/token.json': { contract: 'words', schema: 'words', how: 'words', token: HERE, busy: HERE, progress: HERE, cancel: HERE, dialog: `${C}; its macSentence here too (confirm\u{2019}s mac, T7.1 part C)` },
    'offers/offers.json': { contract: 'words', schema: 'words', offers: HERE, places: C, matrix: HERE, importWhileInProgress: HERE },
    // P8's addendum (T8.0g): the "Go back" offers and the press on "Continue going back". T7.5b part B (recorded; was
    // 'T7.5b (PR-8a)' for each section): the rows that read them.
    'offers/offers-p8.json': {
      contract: 'words',
      schema: 'words',
      matrix: `${HERE} (p8of03, p8of04: \`offer\`); updates-go-back.test.ts (p8of01, p8of02: \`offer\`, \`inProgress\`); UpdatesGoBack.test.tsx (every case\u{2019}s \`window\`)`,
      press: 'UpdatesGoBack.test.tsx (`texts`, `cap`, `refusalLead`; gb03, which `cases` names, its window there and its main side in updates-go-back.test.ts)'
    },
    // T7.9 part B (recorded; was 'T7.9' for each section).
    'offers/older-than-drive.json': {
      contract: 'words',
      schema: 'words',
      check: 'updates-older-than-drive.test.ts (T7.9 part B)',
      atAStart: 'backend-start-failure.test.ts (T7.9 part B: the start and its channels); here: the start\u{2019}s own check in every harness start',
      laterInARun: `${HERE}: its own describe, which names each case\u{2019}s keys and their owners (T7.9 part B)`,
      notice: 'WorkspaceGate.test.tsx (T7.9 part B: in place of the unlock screen); part C (the slot)'
    }
  }
  const INSIDE: Record<string, Record<string, string>> = {
    'handoff/after-lock.json lock': { why: 'words', cases: HERE },
    'handoff/bases.json scriptOf': { why: 'words', win32: HERE, darwin: HERE, linux: HERE },
    'handoff/bases.json artifact': { why: 'words', win32: HERE, darwin: HERE, linux: HERE },
    'handoff/bases.json bases': { kit: HERE, staged: HERE, applying: HERE, 'applying-started': HERE },
    'handoff/cap.json markers': { why: 'words', how: 'words', cases: HERE },
    'handoff/cap.json byCount': { why: 'words', how: 'words', cases: HERE },
    'handoff/order.json arguments': { why: 'words', how: HERE, vectors: HERE },
    'handoff/recheck.json kind1': { why: 'words', expect: HERE, how: 'words', cases: HERE },
    'handoff/recheck.json kind2': { why: 'words', ten: HERE, expect: HERE, how: 'words', cases: HERE },
    'handoff/recheck.json notAsked': { why: 'words', cases: HERE },
    'handoff/recheck.json readFails': { why: 'words', cases: HERE },
    'handoff/recheck.json reHash': { why: 'words', cases: HERE },
    'handoff/recheck.json passes': { why: 'words', cases: HERE },
    'handoff/spawn.json driveApp': { why: 'words', vectors: HERE },
    'handoff/synced-folder.json import': { why: 'words', how: 'words', cases: HERE },
    'handoff/token.json token': { why: 'words', sequences: HERE, window: C },
    'handoff/token.json busy': { why: 'words', cases: HERE },
    'handoff/token.json progress': { why: 'words', states: HERE, notPinned: C },
    'handoff/token.json cancel': { why: 'words', cases: HERE },
    'offers/offers.json offers': { why: 'words', ready: `${HERE} (its call), ${C}`, continue: `${HERE} (its call), ${C}` },
    'offers/offers.json importWhileInProgress': { why: 'words', cases: HERE }
  }
  it('every top-level section of the files under handoff/ and offers/ is run here, words, or named with its owner', () => {
    for (const folder of ['handoff', 'offers']) {
      const files = readdirSync(join(FIXTURES, folder)).filter((n) => n.endsWith('.json')).map((n) => `${folder}/${n}`)
      expect(files.filter((f) => SECTIONS[f] === undefined), `${folder}: a file no row names`).toEqual([])
    }
    for (const [file, sections] of Object.entries(SECTIONS)) expect(Object.keys(read<Json>(file)).sort(), file).toEqual(Object.keys(sections).sort())
  })
  it('every key inside a section run here is run here, words, or named with its owner', () => {
    for (const [file, sections] of Object.entries(SECTIONS))
      for (const [section, owner] of Object.entries(sections)) {
        const value = read<Json>(file)[section]
        if (owner !== HERE || typeof value !== 'object' || value === null || Array.isArray(value)) continue
        expect(Object.keys(value).sort(), `${file} ${section}`).toEqual(Object.keys(INSIDE[`${file} ${section}`] ?? {}).sort())
      }
  })
  // The keys the runners of this file read, at each level of a case; the rest are words or an owner's.
  const CASE_KEYS: Record<string, Record<string, string>> = {
    case: {
      ...Object.fromEntries(['id', 'host', 'drive', 'action', 'event', 'call', 'calls', 'atStart', 'faults', 'change', 'lines', 'lastResult', 'offer', 'staged', 'inProgress', 'code', 'params', 'expect', 'arg', 'handoff', 'os', 'root', 'PORTABLE_EXECUTABLE_FILE', 'APPIMAGE', 'env', 'bundle', 'driveApp'].map((k) => [k, HERE])),
      argWords: `${HERE}, by id (BUILT)`,
      changeWords: `${HERE}, by id (CHANGES; rc2-same-or-older and rc2-above-max-version by their drive and host)`,
      given: `${HERE}, by id (WORDS, POLICY_PER_CALL, the busy and held rows); else words`,
      lockResult: HERE,
      lockRuns: 'shutdown.test.ts (A2: the lock per workspace)',
      teardownRuns: 'shutdown.test.ts (A2: the lock per workspace)',
      why: 'words',
      note: 'words',
      windowKey: C,
      pct: C,
      card: C
    },
    expect: {
      ...Object.fromEntries(['answer', 'code', 'recheck', 'params', 'version', 'token', 'log', 'lastResult', 'after', 'afterCall', 'shutdown', 'status', 'then', 'blockLine', 'while'].map((k) => [k, HERE])),
      fileDialog: `${HERE} (the import rows\u{2019} file dialog fails the row when it opens)`,
      window: C,
      afterSpawn: HERE,
      handsOff: HERE
    },
    then: { ...Object.fromEntries(['handoffAnswer', 'log', 'lastResult', 'after', 'shutdown', 'status', 'call', 'answer'].map((k) => [k, HERE])), windowKeys: C },
    step: { ...Object.fromEntries(['restart', 'continue', 'action', 'confirm', 'abort', 'channel', 'arg', 'as', 'expect'].map((k) => [k, HERE])), given: 'words', set: `${HERE} (T7.9 part B; was T7.9\u{2019}s: only its three sequences hold it)` },
    stepExpect: Object.fromEntries(['after', 'answer', 'code', 'lastResult', 'log', 'shutdown', 'status', 'version'].map((k) => [k, HERE])),
    host: { ...Object.fromEntries(['os', 'running', 'keys', 'prepared', 'driveApp', 'policy', 'free'].map((k) => [k, HERE])), workspace: 'words (#935\u{2019}s question and #888\u{2019}s save: injected here by id, or asked through a close guard in the part B rows); after-lock.json `lock`: shutdown.test.ts (A2: the lock per workspace)' },
    atStart: { folder: HERE, set: HERE, reason: 'words' },
    event: { call: HERE, calls: HERE },
    afterSpawn: { created: HERE, written: HERE, notWritten: HERE }
  }
  it('every key a case of the sections run here holds is read by this file\u{2019}s runners, words, or named with its owner', () => {
    const lists: Json[][] = [ORDER.cases, ORDER.arguments.vectors, CAP.markers.cases, CAP.byCount.cases, ...['kind1', 'kind2', 'notAsked', 'readFails', 'reHash', 'passes'].map((k) => RECHECK[k]!.cases), TOKEN.token.sequences, TOKEN.busy.cases, TOKEN.cancel.cases, TOKEN.progress.states, SYNCED.import.cases, SPAWN.driveApp.vectors, OFFERS.matrix, OFFERS.importWhileInProgress.cases, AFTER_LOCK.lock.cases] as unknown as Json[][]
    const found: Record<string, Set<string>> = Object.fromEntries(Object.keys(CASE_KEYS).map((k) => [k, new Set<string>()]))
    const add = (level: string, o: unknown): void => {
      if (typeof o === 'object' && o !== null) for (const k of Object.keys(o)) found[level]!.add(k)
    }
    for (const c of lists.flat()) {
      add('case', c)
      add('expect', c.expect)
      add('then', (c.expect as Json | undefined)?.then)
      add('afterSpawn', (c.expect as Json | undefined)?.afterSpawn)
      add('host', c.host)
      add('atStart', c.atStart)
      add('event', c.event)
      for (const s of ((c.calls ?? (c.event as Json | undefined)?.calls ?? []) as Json[])) {
        add('step', s)
        add('stepExpect', s.expect)
      }
    }
    for (const [level, keys] of Object.entries(CASE_KEYS)) expect([...found[level]!].sort(), level).toEqual(Object.keys(keys).sort())
    // changeWords stands for a change this file builds: by id, or by the case's own drive and host.
    const changed = ['kind1', 'kind2', 'notAsked', 'readFails', 'reHash', 'passes'].flatMap((k) => RECHECK[k]!.cases).filter((c) => (c as unknown as Json).changeWords !== undefined && CHANGES[c.id] === undefined && c.change === undefined).map((c) => c.id)
    expect(changed.sort()).toEqual(['rc2-above-max-version', 'rc2-same-or-older'])
  })
  it('bases.json `scriptOf` is this file\u{2019}s script names; kind 2\u{2019}s `ten` are its cases\u{2019} codes; the progress states without `handoff` are the window\u{2019}s', () => {
    expect((BASES as unknown as { scriptOf: Json }).scriptOf).toMatchObject(SCRIPT)
    const k2 = RECHECK.kind2 as unknown as { ten: string[]; cases: Case[] }
    expect(new Set(k2.cases.map((c) => c.code))).toEqual(new Set(k2.ten))
    expect((TOKEN.progress.states as unknown as Json[]).filter((s) => !('handoff' in s)).map((s) => s.id)).toEqual(['prog-restart-re-hash-nothing-read-yet'])
  })
  it('offers.json `offers`: each offer\u{2019}s call is a request the channel takes', () => {
    const offers = (read<Json>('offers/offers.json').offers as Record<string, { call: { channel: string; arg: Json } }>)
    for (const kind of ['ready', 'continue']) {
      const { channel, arg } = offers[kind]!.call
      expect(channel, kind).toBe('updates:handoff')
      const filled = typeof arg.version === 'string' ? { ...arg, version: '1.1.0' } : arg
      expect(handoffRequestOf(filled), kind).toEqual(filled)
    }
  })
})

// ---- the rows

describe('the argument (order.json `arguments`): own data properties only, never a getter', () => {
  const vectors = ORDER.arguments.vectors
  // The section's `how`: "Each answers `none`, writes no line and changes nothing" (T7.1 A1 review M1: the vectors carry
  // no `answer` of their own). The three `argWords` arguments, built: no argument at all, an `action` getter that counts
  // its calls, an inherited `action`.
  const getterCalls = { n: 0 }
  const BUILT: Record<string, () => unknown[]> = {
    'arg-none': () => [],
    'arg-action-is-a-getter': () => [Object.defineProperty({}, 'action', { get: () => (getterCalls.n++, 'continue'), enumerable: true })],
    'arg-action-inherited': () => [Object.create({ action: 'continue' }) as object]
  }
  it('every vector is JSON or one of the three built here', () => {
    expect(vectors.filter((v) => !('arg' in v) && !('argument' in v)).map((v) => v.id)).toEqual(Object.keys(BUILT))
  })
  it.each(vectors.map((v, i) => [v.id ?? `vector ${i + 1}`, v] as const))('%s: none, no line, nothing changed', async (id, v) => {
    const h = await setUp({ id, drive: { base: 'staged' } } as Case)
    const b = before(h)
    getterCalls.n = 0
    const args = 'arg' in v ? [v.arg] : 'argument' in v ? [v.argument] : BUILT[id]!()
    expect(await h.service.handoff(...(args as [unknown?])), id).toEqual({ kind: 'none' })
    // The form itself refuses it. The service answers `none` to a `restart` of a version it has not staged too, so its
    // answer alone does not show that a `version` that is no string was refused for its form.
    expect(handoffRequestOf(args[0]), `${id}: none of the four forms`).toBeNull()
    expect(getterCalls.n, 'the getter is never called').toBe(0)
    await expectEnd(h, b, { log: [], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }, id)
    expect((await h.service.status()).handoff, 'no call goes on').toBeNull()
  })

  it('a getter is never called', () => {
    let called = 0
    const arg = Object.defineProperty({ action: 'restart' }, 'version', { get: () => (called++, '1.1.0'), enumerable: true })
    expect(handoffRequestOf(arg)).toBeNull()
    expect(handoffRequestOf(Object.create({ action: 'continue' }))).toBeNull()
    expect(called).toBe(0)
  })
})

describe('the order before the lock (order.json)', () => {
  rowsOf(ORDER.cases, async (c) => {
    if (c.id === 'ord-restart-busy-import-running') return busyWhile(c, 'import')
    if (c.id === 'ord-continue-busy-copy-probe') return busyWhile(c, 'probe')
    if (c.id === 'ord-restart-busy-start-step-still-going') return busyWhileSweeping(c)
    // T7.9 part B (recorded; was the stub `olderThanDrive: () => ({ version: '1.2.0' })` by id): the real check, with the
    // artifact "put at the root after the start" (the case's `given`), so the call's own check answers it.
    if (c.id.endsWith('-older-than-drive')) return runCase({ ...c, atStart: { folder: 'left', set: { '{artifact:1.2.0}': null } } })
    return runCase(c)
  })

  // No golden case holds both: the record's order puts updates/applying/ before the synced-folder check ("Order before
  // the lock"; ord-not-available-comes-before-synced-folder's why). This file's own row, from the in-progress case.
  it('updates/applying/ comes before the synced-folder check', async () => {
    const c = ORDER.cases.find((x) => x.id === 'ord-restart-in-progress')!
    await runCase(c, { deps: SYNCED_YES })
  })

  // No golden case holds both: `continue`'s finished-or-dead test comes before the drive-app test, so a finished folder
  // is removed (and answers `none`) in an app that is not the drive's. This file's own row, from the finished case.
  it('continue: the finished-or-dead test comes before the drive-app test', async () => {
    const c = ORDER.cases.find((x) => x.id === 'ord-continue-finished-folder-removed')!
    await runCase({ ...c, host: { ...c.host, driveApp: false } })
  })

  // The goldens abort at one of the two each; the order between them shows only in which is asked: #935's question
  // first, so an answer "Let it finish first" never reaches #888's save.
  it('#935\u{2019}s question comes before #888\u{2019}s save, and an abort at the question asks no save', async () => {
    const asked: string[] = []
    const questions = (question: HandoffTasksAnswer): Partial<HandoffQuestions> => ({
      askTasks: async () => (asked.push('question'), question),
      saveChanges: async () => (asked.push('save'), 'go-on' as const)
    })
    await runCase(ORDER.cases.find((x) => x.id === 'ord-restart-all-checks-pass')!, { questions: questions(NOTHING_TO_ASK) })
    expect(asked).toEqual(['question', 'save'])
    asked.length = 0
    await runCase(ORDER.cases.find((x) => x.id === 'ord-restart-question-935-let-it-finish')!, { questions: questions(LET_IT_FINISH) })
    expect(asked).toEqual(['question'])
  })
})

/** A call made while an import run or a support block's probe goes: `busy`, and nothing more. */
async function busyWhile(c: Case, what: 'import' | 'probe' | 'restart' | 'continue'): Promise<void> {
  const g = gate()
  const o: Options =
    what === 'import' ? { chooseFile: () => g.hit().then(() => null) }
    : what === 'probe' ? { hold: { when: (call, rel) => call === 'open' && rel.startsWith('updates/.write-probe'), gate: g } }
    : { hold: { when: (call, rel) => call === 'open' && rel.startsWith('updates/.write-probe'), gate: g } }
  const h = await setUp(c, o)
  const first = what === 'import' ? h.service.importFile() : what === 'probe' ? h.service.supportDetails() : h.service.handoff(what === 'restart' ? { action: 'restart', version: '1.1.0' } : { action: 'continue' })
  await g.reached
  const b = before(h)
  const answer = (await callChannel(h, channelOf(c), argOf(c))) as Json
  expectAnswer(answer, c.expect ?? {}, c.id)
  await expectEnd(h, b, { ...c.expect, status: undefined }, c.id)
  g.release()
  await first
}

async function busyWhileSweeping(c: Case): Promise<void> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const g = gate()
  const drive = makeDrive()
  buildDrive(drive, caseEntries(c))
  const h = startService(drive, { hold: { when: (call) => call === 'readdir', gate: g } })
  await g.reached
  await vi.advanceTimersByTimeAsync(10_000)
  // The golden's whole end (T7.1 A1 review m8): `busy`, no line, nothing appended, no quit, nothing changed.
  const b = before(h)
  const answer = (await h.service.handoff(argOf(c))) as unknown as Json
  expectAnswer(answer, c.expect ?? {}, c.id)
  await expectEnd(h, b, { ...c.expect, after: { rest: 'unchanged' }, status: undefined }, c.id)
  g.release()
  await h.service.status()
}

describe('the cap: the finish-<n> markers and the failed-hand-off count (cap.json)', () => {
  rowsOf(CAP.markers.cases, (c) => runCase({ ...c, action: c.action ?? 'continue', calls: c.calls ?? (c.event as { calls?: Case['calls'] } | undefined)?.calls }))
  rowsOf(CAP.byCount.cases, (c) => runCase({ ...c, action: c.action ?? 'restart', drive: c.drive ?? { base: 'staged' } }))

  // No golden case holds both for `restart` (cap-b-comes-before-pre-check is `continue`'s): the record's order puts the
  // count's cap before the pre-check. This file's own row, from cnt-restart-at-three on a drive that refuses the probe.
  it('restart: the count\u{2019}s cap comes before the pre-check', async () => {
    const c = CAP.byCount.cases.find((x) => x.id === 'cnt-restart-at-three')!
    await runCase({ ...c, action: 'restart', drive: c.drive ?? { base: 'staged' } }, { faults: [{ op: 'open', path: 'updates/.write-probe', code: 'EROFS', syscall: 'open' }] })
  })
})

describe('the staged update verified again (recheck.json)', () => {
  const k1 = RECHECK.kind1!
  rowsOf(k1.cases, (c) => runCase({ ...c, action: 'restart' }, {}, k1.expect as Expect))
  const k2 = RECHECK.kind2!
  rowsOf(k2.cases, async (c) => {
    const e = JSON.parse(JSON.stringify(k2.expect).replaceAll('{code}', c.code!)) as Expect
    const drive = c.id === 'rc2-same-or-older' ? { base: 'staged', set: DRIVE_RELEASE_120 } : c.drive
    await runCase({ ...c, drive, action: 'restart' }, {}, e)
  })
  // Every case's keys (T7.1 A1 review m8: one case of twelve before), on the legs that run it.
  rowsOf(
    k2.cases.map((c) => ({ ...c, id: `${c.id}: its parameter keys` })),
    async (c) => {
      const id = c.id.slice(0, -': its parameter keys'.length)
      const drive = id === 'rc2-same-or-older' ? { base: 'staged', set: DRIVE_RELEASE_120 } : c.drive
      const h = await setUp({ ...c, id, drive, action: 'restart' }, WORDS[id] ?? {}, CHANGES[id])
      const answer = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { kind: string; refusal: { code: string; params: Json } }
      expect(answer.refusal.code).toBe(c.code)
      expect(Object.keys(answer.refusal.params).sort()).toEqual([...(c.params ?? [])].sort())
    }
  )
  // The golden gives these two lines' `err` and `syscall` as fields that may follow (`then`); the fault this file causes
  // (WORDS: the open answers ENOENT) gives both, so here the line is held to them.
  const UNCONFIRMED_ENOENT = ['rcr-enoent-not-confirmed-drive-gone', 'rcr-member-enoent-not-confirmed']
  const withCause = (c: Case): Case => (UNCONFIRMED_ENOENT.includes(c.id) ? { ...c, expect: { ...c.expect, log: [`${CANT_READ} err=ENOENT syscall=open`] } } : c)
  for (const section of ['notAsked', 'readFails', 'reHash', 'passes'])
    rowsOf(RECHECK[section]!.cases, (c) => runCase({ ...withCause(c), action: 'restart' }, {}, (RECHECK[section]!.expect ?? (section === 'reHash' ? k1.expect : {})) as Expect))

  // The two cases above fail at the open. An entry gone before its lstat is the other way to ENOENT, with a confirmation
  // of its own in each step: a drive that drops out there must not cost the staged update.
  it.each([
    ['the kept envelope', 'updates/staging/1.1.0/hilbertraum-release.dsse.json'],
    ['a listed member', `updates/staging/1.1.0/files/${BASES.members[2]}`]
  ])('%s: its lstat answers ENOENT and the real-folder test proves nothing (EIO): refused, cant-read, nothing removed', async (label, path) => {
    const on = armed()
    let gone = false
    const h = await setUp({ id: 'rcr-lstat-enoent-not-confirmed', drive: { base: 'staged' } } as Case, {
      fail: (call, rel) => {
        if (!on.on || call !== 'lstat') return null
        if (rel === path) {
          gone = true
          return failure('ENOENT', 'lstat')
        }
        return gone && rel === 'updates/staging/1.1.0' ? failure('EIO', 'lstat') : null
      }
    })
    on.on = true
    const b = before(h)
    const answer = await callChannel(h, 'updates:handoff', { action: 'restart', version: '1.1.0' })
    expect(gone, `${label}: its lstat was reached`).toBe(true)
    expectAnswer(answer, { answer: 'refused', code: 'UPD-CANT-WRITE-DRIVE', recheck: false }, label)
    await expectEnd(h, b, { log: [`${CANT_READ} err=ENOENT syscall=lstat`], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }, label)
  })

  // staged.json is no signed file: whoever can change a member can change its entry too, and then the re-hash agrees with
  // both. Only the comparison with the signed payload finds it ("every staged.json entry equals the payload's entry of
  // that name"). The golden's own two cases (rc1-staged-json-size-differs, -sha256-differs) change staged.json alone, and
  // the re-hash would refuse those as well.
  it.each([
    ['of the same length', (bytes: Buffer): Buffer => Buffer.from(bytes.map((byte) => byte ^ 1))],
    ['of another length', (bytes: Buffer): Buffer => Buffer.concat([bytes, Buffer.from('echo more\r\n')])]
  ])('this system\u{2019}s apply script replaced by one %s, staged.json and staged.txt following it, the signed envelope not: kind 1', async (label, other) => {
    const swap: StagedChange = (s) => {
      const script = other(s.members.get(SCRIPT[OS])!)
      s.members.set(SCRIPT[OS], script)
      s.stagedJson = {
        format: 1,
        version: s.version,
        files: s.payload.files.map((f) => (f.name === SCRIPT[OS] ? { ...f, size: script.length, sha256: createHash('sha256').update(script).digest('hex') } : f))
      }
    }
    const h = await setUp({ id: 'rc1-script-and-staged-json-swapped', drive: { base: 'staged' } } as Case, {}, swap)
    const b = before(h)
    const answer = await callChannel(h, 'updates:handoff', { action: 'restart', version: '1.1.0' })
    expectAnswer(answer, k1.expect as Expect, label)
    await expectEnd(h, b, k1.expect as Expect, label)
  })

  // Every golden member is far below one slice, and the real app is some hundred slices: the second slice is read from
  // where the first ended, and it is hashed.
  it('a member longer than one slice (1 MiB and 300 bytes): whole, confirm; one byte of its second slice changed, kind 1', async () => {
    const big = BASES.artifact[OS].replace('<v>', '1.1.0')
    const long: StagedChange = (s) => {
      s.members.set(big, Buffer.concat([Buffer.alloc(REHASH_SLICE_BYTES, 0x41), Buffer.alloc(300, 0x42)]))
      relist(s)
    }
    const restart = async (change: StagedChange): Promise<{ h: Harness; b: Before; answer: Json }> => {
      const h = await setUp({ id: 'rh-second-slice', drive: { base: 'staged' } } as Case, {}, change)
      const b = before(h)
      return { h, b, answer: await callChannel(h, 'updates:handoff', { action: 'restart', version: '1.1.0' }) }
    }
    expectAnswer((await restart(long)).answer, { answer: 'confirm', version: '1.1.0' }, 'whole')
    const { h, b, answer } = await restart((s) => {
      long(s)
      const copy = Buffer.from(s.members.get(big)!)
      copy[REHASH_SLICE_BYTES + 299] = 0x43
      s.members.set(big, copy)
    })
    expectAnswer(answer, k1.expect as Expect, 'changed')
    await expectEnd(h, b, k1.expect as Expect, 'changed')
  })

  // N4's other outcome (readFails' why: "an ENOENT that would make kind 1 is first confirmed by one more real-folder
  // test ...; so is a listed member's ENOENT at the re-hash"): the member's open answers ENOENT and the test finds a
  // real folder, so the missing file is confirmed and kind 1 removes the folder. No golden case holds it
  // (rcr-member-enoent-not-confirmed's test proves nothing); this file's own row.
  it('a listed member\u{2019}s ENOENT at its open, confirmed by the real-folder test: kind 1 (N4)', async () => {
    const c = RECHECK.readFails!.cases.find((x) => x.id === 'rcr-member-enoent-not-confirmed')!
    let once = false
    const member = `updates/staging/1.1.0/files/${BASES.members[2]}`
    const fail = (call: string, rel: string): Error | null => (call === 'open' && rel === member && !once ? ((once = true), failure('ENOENT', 'open')) : null)
    await runCase({ ...c, id: 'rcr-member-enoent-confirmed', action: 'restart', expect: undefined }, { fail }, k1.expect as Expect)
    expect(once).toBe(true)
  })
})

describe('the token (token.json `sequences`)', () => {
  rowsOf(TOKEN.token.sequences, async (c) => {
    if (c.id === 'tok-confirm-task-started-meanwhile') {
      // #935's case tested again at `confirm`, through the window's guard (part B): no task at the call, so nothing is
      // asked and nothing named; a text recognition started since counts, and the token is spent.
      const t = await composed()
      const [first, ...confirms] = c.calls!
      const minted = (await t.h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as Json
      expectAnswer(minted, first!.expect!, `${c.id} call 1`)
      expect(t.shown, `${c.id}: nothing asked`).toEqual([])
      t.tasks.push(docTask('ocr'))
      for (const [i, step] of confirms.entries()) {
        const b = before(t.h)
        const answer = (await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })) as unknown as Json
        expectAnswer(answer, step.expect!, `${c.id} call ${i + 2}`)
        await expectEnd(t.h, b, step.expect!, `${c.id} call ${i + 2}`)
      }
      expect(t.calls, `${c.id}: no quit started`).toEqual([])
      return
    }
    if (c.id === 'tok-busy-call-does-not-spend-it') {
      // A call that answers `busy` (the probe of a support block goes) does not spend the live token.
      const g = gate()
      let armed = false
      const h = await setUp(c, { hold: { when: (call, rel) => armed && call === 'open' && rel.startsWith('updates/.write-probe'), gate: g } })
      const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { token: string }
      armed = true
      const probe = h.service.supportDetails()
      await g.reached
      expect((await h.service.handoff({ action: 'restart', version: '1.1.0' })).kind).toBe('busy')
      g.release()
      await probe
      expect((await h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
      return
    }
    return runCase(c)
  })
  // T7.9 part B (recorded): the three ran skipped by one reason (Q9) until part B; they run above now, with the real
  // check and the `set` step. The title was "exactly the three older-than-drive sequences are left, by one reason".
  it('exactly three older-than-drive sequences, each run above with the real check', () => {
    expect(TOKEN.token.sequences.filter((c) => c.id.startsWith('tok-older-than-drive-')).map((c) => c.id)).toEqual(['tok-older-than-drive-yes-then-confirm', 'tok-older-than-drive-yes-then-abort', 'tok-older-than-drive-continue-token'])
  })

  // tok-second-call-mints-a-new-one spends by minting; until T7.9 turns the older-than-drive sequences on, no golden
  // sequence runs a call past `busy` that mints none. This file's own row: a `continue` that answers `none` (no
  // updates/applying/) spends the token a `restart` minted.
  it('a call past busy that mints no token spends the live one too', async () => {
    const h = await setUp({ id: 'own-spend', drive: { base: 'staged' } } as Case)
    const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { kind: string; token: string }
    expect(minted.kind).toBe('confirm')
    expect((await h.service.handoff({ action: 'continue' })).kind).toBe('none')
    expect((await h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('expired')
    expect(h.quits).toEqual([])
  })
})

// ---- T7.9 part B: older than the drive, later in a run (record §5.7 "Older than the drive", "Later in a run"; the
// goldens' offers/older-than-drive.json `laterInARun`). Each case starts from an ordinary start on the base `staged`;
// then this system's artifact with version 1.2.0 comes to the root; `first` is the first thing after it. main's three
// moments (`second-instance`, `activate`, before an unlock attempt) are one service call, `checkOlderThanDrive()`, which
// main makes there (backend-start-wiring.test.ts pins the two events; workspace-ipc.test.ts the unlock handler's call).

interface OtdStep {
  channel: string
  arg?: Json
  expect: Expect & { fileDialog?: boolean }
}
interface OtdCase {
  id: string
  why?: string
  given?: string
  host?: { workspace?: string }
  first: string | { channel: string; arg?: Json }
  expect: Expect & { fileDialog?: boolean; unlockAttemptMade?: boolean; window?: Json; workspaceStays?: string; then?: { calls: OtdStep[] } }
}
const OTD = read<{ laterInARun: { how: string; cases: OtdCase[] } }>('offers/older-than-drive.json')
const NEWER: Json = { '{artifact:1.2.0}': { file: 'app-own-1.2.0' } }
/** The case's `given` that names T1: a `restart` call answered `confirm` before the artifact came. */
const MINTS_T1 = 'a `restart` call answered `confirm` with the token T1'
const MOMENTS: Record<string, string> = {
  'a `second-instance` event': 'second-instance',
  'an `activate` event': 'activate',
  'an unlock attempt': 'before an unlock attempt'
}

describe('older than the drive, later in a run (older-than-drive.json `laterInARun`, T7.9 part B)', () => {
  const withT1 = (arg: Json | undefined, t1: string | null): Json | undefined =>
    arg !== undefined && arg.confirmToken === 'T1' ? { ...arg, confirmToken: t1 ?? 'T1' } : arg

  it('every key a case holds is read here or named with its owner; every `first` is a call or one of main\u{2019}s three moments', () => {
    const keys = (list: Array<object | undefined>): string[] => [...new Set(list.flatMap((o) => (o === undefined ? [] : Object.keys(o))))].sort()
    const cases = OTD.laterInARun.cases
    expect(keys(cases)).toEqual(['expect', 'first', 'given', 'host', 'id', 'why'])
    // Read here: answer, code, log, after, status, then, fileDialog (the file dialog fails the row when it opens), and
    // workspaceStays (T7.9 part C: the service never ends the workspace; its one way would be a quit, and the row below
    // holds that none is armed). The owners of the rest: unlockAttemptMade, workspace-ipc.test.ts (the unlock handler
    // asks first); window, WorkspaceGate.test.tsx's older-than-drive rows (in place of the unlock screen) and, for an
    // unlocked workspace's slot, HomeUpdateNotice.test.tsx and UpdatesTab.test.tsx, which read the case's `window` and
    // `host.workspace` from this golden. T7.9 part C (a recorded changed assertion, the comment and the loop below):
    // _Was:_ "window, WorkspaceGate.test.tsx (in place of the unlock screen) and part C (an unlocked workspace's slot);
    // workspaceStays, part C (the service never locks); `host.workspace` is words for those owners."
    expect(keys(cases.map((c) => c.expect))).toEqual(['after', 'answer', 'code', 'fileDialog', 'log', 'shutdown', 'status', 'then', 'unlockAttemptMade', 'window', 'workspaceStays'])
    for (const c of cases) {
      // A window's place depends on the workspace: each case with a `window` names its host's workspace, and a
      // workspace that stays is the one the host had.
      if (c.expect.window !== undefined) expect(['locked', 'unlocked'], `${c.id}: host.workspace`).toContain(c.host?.workspace)
      if (c.expect.workspaceStays !== undefined) expect(c.expect.workspaceStays, `${c.id}: workspaceStays`).toBe(c.host?.workspace)
    }
    expect(keys(cases.flatMap((c) => c.expect.then?.calls ?? []))).toEqual(['arg', 'channel', 'expect'])
    expect(keys(cases.flatMap((c) => (c.expect.then?.calls ?? []).map((s) => s.expect)))).toEqual(['after', 'answer', 'code', 'log', 'shutdown', 'status'])
    const words = cases.flatMap((c) => (typeof c.first === 'string' ? [c.first] : []))
    expect(words.sort()).toEqual(Object.keys(MOMENTS).sort())
    expect(cases.filter((c) => c.given?.includes('T1')).every((c) => c.given!.includes(MINTS_T1))).toBe(true)
  })

  it.each(OTD.laterInARun.cases.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    const outcome = c.id === 'otd-later-closing-an-outcome-writes-nothing'
    // The file dialog's opens, counted (a throw out of the dialog would be swallowed: the service counts a dialog that
    // cannot open as closed), and none may open in any case (`fileDialog: false`).
    const dialogs: string[] = []
    const h = await setUp(
      { id: c.id, drive: { base: 'staged', set: outcome ? { 'updates/last-result.txt': { text: '\nfallback 1.1.0 314159265358\n' } } : {} } },
      { chooseFile: async () => (dialogs.push(c.id), null) }
    )
    let t1: string | null = null
    if (c.given?.includes(MINTS_T1)) {
      const minted = await callChannel(h, 'updates:handoff', { action: 'restart', version: '1.1.0' })
      expect(minted.kind, `${c.id}: T1`).toBe('confirm')
      t1 = minted.token as string
    }
    if (outcome) {
      // "the window had reported UPD-FALLBACK shown before the newer artifact came": a normal run's answer.
      expect(((await callChannel(h, 'updates:status', undefined)).drive as Json).outcome, `${c.id}: the outcome before`).toMatchObject({ code: 'UPD-FALLBACK' })
      expect(await callChannel(h, 'updates:notice', { event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    }
    setRoot(h.drive, NEWER)
    const b = before(h)
    if (typeof c.first === 'string') {
      // main's moment: the check's answer is kept; the artifact taken off again before `status`, so the status below
      // reads the kept "yes", never a check of its own.
      expect(MOMENTS[c.first], `${c.id}: a moment this file knows`).toBeDefined()
      expect(h.service.checkOlderThanDrive(), `${c.id}: ${MOMENTS[c.first]}`).toEqual({ version: '1.2.0' })
      setRoot(h.drive, { '{artifact:1.2.0}': null })
    } else {
      const answer = await callChannel(h, c.first.channel, withT1(c.first.arg, t1))
      expectAnswer(answer, c.expect, c.id)
    }
    if (c.given?.includes('taken off the root again')) setRoot(h.drive, { '{artifact:1.2.0}': null })
    await expectEnd(h, b, c.expect, c.id)
    for (const [i, step] of (c.expect.then?.calls ?? []).entries()) {
      const label = `${c.id} then ${i + 1}`
      const bb = before(h)
      const answer = await callChannel(h, step.channel, withT1(step.arg, t1))
      expectAnswer(answer, step.expect, label)
      // Q9 (d): the notice channel answers as in a normal run in an older-than-drive run; only its writes are left out.
      if (step.channel === 'updates:notice') expect(answer, label).toEqual({ kind: 'noted' })
      await expectEnd(h, bb, step.expect, label)
    }
    // `workspaceStays` (T7.9 part C): no quit armed, so the service ends no workspace, the answers above included.
    expect(h.quits, c.expect.workspaceStays === undefined ? `${c.id}: no quit` : `${c.id}: the workspace stays ${c.expect.workspaceStays}`).toEqual([])
    expect(dialogs, `${c.id}: the file dialog never opens`).toEqual([])
  })

  // The record's "the first 'yes' ... is kept for the rest of the run" from main's moments, held against a check that
  // fails there: `checkOlderThanDrive()` never throws (main calls it bare at `second-instance` and `activate`).
  it('main\u{2019}s moments: a check whose listing fails answers null, never throws, and keeps nothing', async () => {
    const failing = { on: false }
    const h = await setUp({ id: 'otd-moment-listing-fails', drive: { base: 'staged' } } as Case, {
      rootApps: (root) => {
        if (failing.on) throw failure('EIO', 'scandir')
        return rootApps(root)
      }
    })
    setRoot(h.drive, NEWER)
    failing.on = true
    expect(h.service.checkOlderThanDrive()).toBeNull()
    expect(h.service.keptOlderThanDrive()).toBeNull()
    failing.on = false
    expect(h.service.checkOlderThanDrive()).toEqual({ version: '1.2.0' })
    expect(h.service.keptOlderThanDrive()).toEqual({ version: '1.2.0' })
  })

  // The first "yes" ends the offer's cache (part A's review, lens B section 7: it clears the cached notice reads): a
  // `status` right after it, inside the 250 ms the cache would hold (the monotonic clock does not move here), reads the
  // drive again, so its `outcome` is the drive's line now (`outcome` stays in an older-than-drive run, Q9 (d)). The
  // control: the same `status` before the "yes" answers from the cache.
  it('the first yes ends the offer\u{2019}s cache: a status inside the 250 ms after it reads the drive again', async () => {
    const h = await setUp({ id: 'otd-yes-ends-the-cache', drive: { base: 'staged', set: { 'updates/last-result.txt': { text: '\nfallback 1.1.0 314159265358\n' } } } } as Case)
    const outcome = async (): Promise<unknown> => ((await h.service.status()).drive as unknown as Json).outcome
    expect(await outcome(), 'the reads cached').toMatchObject({ code: 'UPD-FALLBACK' })
    setRoot(h.drive, { 'updates/last-result.txt': null })
    expect(await outcome(), 'the control: the cache answers').toMatchObject({ code: 'UPD-FALLBACK' })
    setRoot(h.drive, NEWER)
    expect(h.service.checkOlderThanDrive()).toEqual({ version: '1.2.0' })
    expect(await outcome(), 'after the yes: read again').toBeNull()
  })
})

// ---- T7.9 part B: one root listing per hand-off call (D20), and a check that fails, per caller (each a question in
// part B's report; the record's own direction where it has one: the start step "never throwing ... built with `staged`
// null and no notice", §4.5; the confirmation "decides nothing" on a root that cannot be listed, §5.7).

describe('older than the drive: one listing per call, and a check that fails (T7.9 part B)', () => {
  const counting = (): { listings: number; fail: boolean; rootApps: (root: string) => readonly RootApp[] } => {
    const c = {
      listings: 0,
      fail: false,
      rootApps: (root: string): readonly RootApp[] => {
        c.listings++
        if (c.fail) throw failure('EIO', 'scandir')
        return rootApps(root)
      }
    }
    return c
  }

  // D20: the call's one listing feeds the check, `mac` and the payload check's input (restart's verification reads it).
  it.each([
    ['restart', 'staged', { action: 'restart', version: '1.1.0' }],
    ['continue', 'applying', { action: 'continue' }]
  ] as const)('%s: one listing of the root in the call, and it answers confirm', async (_action, base, arg) => {
    const count = counting()
    const h = await setUp({ id: 'one-listing', drive: { base } } as Case, { rootApps: count.rootApps })
    count.listings = 0
    const answer = await h.service.handoff(arg)
    expect(answer.kind).toBe('confirm')
    expect(count.listings).toBe(1)
  })

  // The start's check throws (the deps module's listing failed): step (0) is the start step's, which never throws to its
  // caller and is then "built with `staged` null and no notice" (§4.5): nothing more of the start step runs, so a staged
  // update on the drive is not found, and nothing is kept.
  it('the start\u{2019}s check throws: the start step decides nothing (staged null, nothing swept), nothing is kept', async () => {
    const h = await setUp({ id: 'otd-start-check-throws', drive: { base: 'staged', set: { 'updates/staging/.incoming-1.2.0': { dir: true } } } } as Case, {
      deps: {
        olderThanDrive: () => {
          throw failure('EIO', 'scandir')
        }
      }
    })
    const drive = (await callChannel(h, 'updates:status', undefined)).drive as Json
    expect({ staged: drive.staged, offer: drive.offer, olderThanDrive: drive.olderThanDrive }).toEqual({ staged: null, offer: null, olderThanDrive: null })
    expect(snapshot(h.drive.at('updates/staging/.incoming-1.2.0')), 'the sweep did not run').toEqual({ dir: [] })
    expect(h.service.keptOlderThanDrive()).toBeNull()
  })

  // The notice channel makes no check of its own (ruled): it reads the kept "yes" and whether the last check failed.
  // On a failed check it writes nothing (no `notice` line, no last-result.seen), its answers as in a normal run, and a
  // `shown` of UPD-OLDER-THAN-DRIVE answers `ignored` (part A's review, lens B section 7).
  it.each([
    ['the start\u{2019}s check throws', 'start'],
    ['a later status call\u{2019}s listing fails', 'status']
  ] as const)('the notice channel on a failed check (%s): its answers as in a normal run, nothing written', async (_label, where) => {
    const count = counting()
    const h = await setUp(
      { id: 'otd-notice-failed-check', drive: { base: 'staged', set: { 'updates/last-result.txt': { text: '\nfallback 1.1.0 314159265358\n' } } } } as Case,
      {
        rootApps: count.rootApps,
        deps:
          where === 'start'
            ? {
                olderThanDrive: () => {
                  throw failure('EIO', 'scandir')
                }
              }
            : {}
      }
    )
    if (where === 'status') count.fail = true
    expect(((await callChannel(h, 'updates:status', undefined)).drive as Json).outcome).toMatchObject({ code: 'UPD-FALLBACK' })
    const b = before(h)
    expect(await callChannel(h, 'updates:notice', { event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(await callChannel(h, 'updates:notice', { event: 'shown', code: 'UPD-OLDER-THAN-DRIVE' })).toEqual({ kind: 'ignored' })
    expect(await callChannel(h, 'updates:notice', { event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    await expectEnd(h, b, { log: [], after: { paths: { 'updates/last-result.seen': { absent: true } }, rest: 'unchanged' } }, 'nothing written')
  })

  // A call whose own listing fails: the check decides nothing for that call, which goes on as in a run that is not
  // older (the import opens its dialog; restart's `mac` is true then, the T7.1 part C row above), and nothing is kept:
  // the next check that lists the root answers it.
  it('a call whose listing fails: the call goes on, nothing is kept; the next check that lists answers the yes', async () => {
    const count = counting()
    let dialogs = 0
    const h = await setUp({ id: 'otd-call-listing-fails', drive: { base: 'staged' } } as Case, {
      rootApps: count.rootApps,
      chooseFile: async () => (dialogs++, null)
    })
    setRoot(h.drive, NEWER)
    count.fail = true
    expect((await callChannel(h, 'updates:importFile', undefined)).kind).toBe('closed')
    expect(dialogs, 'the file dialog opened').toBe(1)
    expect(((await callChannel(h, 'updates:status', undefined)).drive as Json).olderThanDrive).toBeNull()
    expect(h.service.keptOlderThanDrive()).toBeNull()
    count.fail = false
    expect(((await callChannel(h, 'updates:status', undefined)).drive as Json).olderThanDrive).toEqual({ version: '1.2.0' })
  })

  // Fix round 1 (A-6): a failed listing stops the notice channel's writes only until a later check lists the root. The
  // `shown` while the listing fails writes nothing; once a call's listing answers (no newer artifact on the root), the
  // next `shown` of the same code writes its one line (a line not written is tried again at a later `shown`).
  it('a failed listing, then a call whose listing answers: the next shown writes its line', async () => {
    const count = counting()
    const h = await setUp({ id: 'otd-notice-after-a-failed-check', drive: { base: 'staged', set: { 'updates/last-result.txt': { text: '\nfallback 1.1.0 314159265358\n' } } } } as Case, {
      rootApps: count.rootApps
    })
    count.fail = true
    expect(((await callChannel(h, 'updates:status', undefined)).drive as Json).outcome, 'the status whose listing fails').toMatchObject({ code: 'UPD-FALLBACK' })
    const b = before(h)
    expect(await callChannel(h, 'updates:notice', { event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    await expectEnd(h, b, { log: [], after: { rest: 'unchanged' } }, 'the listing failed: nothing written')
    count.fail = false
    expect(((await callChannel(h, 'updates:status', undefined)).drive as Json).olderThanDrive, 'the status whose listing answers').toBeNull()
    const bb = before(h)
    expect(await callChannel(h, 'updates:notice', { event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    await expectEnd(h, bb, { log: ['r1-app {os} notice code=UPD-FALLBACK'], after: { rest: 'unchanged' } }, 'the listing answers: the line')
  })
})

// ---- T7.9 part B, fix round 1 (A-1; lens A's probe rows r1 and r1c): a hand-off token is never minted or redeemed
// after a "yes". A "yes" one of main's moments keeps while a `restart` or `continue` call waits on #935's question: the
// call answers the refusal when the question returns (no token), and a token that went out anyway is `expired` at
// `confirm`. The control: the "yes" kept before the call, refused at the call's own check.

describe('older than the drive: a yes kept while a hand-off call asks its question (T7.9 part B, fix round 1)', () => {
  const REFUSED = { kind: 'refused', refusal: { code: 'UPD-OLDER-THAN-DRIVE', params: { version: '1.2.0', runningVersion: '1.0.0' } }, recheck: false }
  const CALLS = [
    ['restart', 'staged', { action: 'restart', version: '1.1.0' }],
    ['continue', 'applying', { action: 'continue' }]
  ] as const

  it.each(CALLS)('%s: the yes comes while #935\u{2019}s question is up: refused, no token, no quit, no spawn, nothing written', async (action, base, arg) => {
    let ask!: (a: HandoffTasksAnswer) => void
    const asked = gate()
    const h = await setUp({ id: `otd-yes-while-asking-${action}`, drive: { base } } as Case, {
      questions: { askTasks: () => new Promise<HandoffTasksAnswer>((r) => ((ask = r), void asked.hit())) }
    })
    const call = h.service.handoff(arg)
    await asked.reached
    setRoot(h.drive, NEWER)
    const b = before(h)
    expect(h.service.checkOlderThanDrive(), 'the moment\u{2019}s check').toEqual({ version: '1.2.0' })
    ask(NOTHING_TO_ASK)
    const answer = (await call) as unknown as Json
    // A token that went out is driven to `confirm`, and a quit that started to its lock, so the one comparison below
    // shows each half of the fix: the refusal at the call, and `expired` at `confirm`.
    const confirm = typeof answer.token === 'string' ? ((await h.service.handoff({ action: 'confirm', confirmToken: answer.token })) as unknown as Json) : null
    for (const armed of h.quits) await armed.afterLock('clean', RUNNING)
    expect({ answer, confirm, quits: h.quits.length, spawns: h.spawns }).toEqual({ answer: REFUSED, confirm: null, quits: 0, spawns: [] })
    await expectEnd(h, b, { log: [], after: { rest: 'unchanged' } }, `${action}: nothing written (no handoff.txt, no line)`)
  })

  it.each(CALLS)('%s, the control: the yes kept before the call is refused at the call\u{2019}s own check', async (action, base, arg) => {
    let asks = 0
    const h = await setUp({ id: `otd-yes-before-the-call-${action}`, drive: { base } } as Case, { questions: { askTasks: async () => (asks++, NOTHING_TO_ASK) } })
    setRoot(h.drive, NEWER)
    expect(h.service.checkOlderThanDrive()).toEqual({ version: '1.2.0' })
    const b = before(h)
    expect(await h.service.handoff(arg)).toEqual(REFUSED)
    expect({ asks, quits: h.quits.length }).toEqual({ asks: 0, quits: 0 })
    await expectEnd(h, b, { log: [], after: { rest: 'unchanged' } }, `${action}: nothing written`)
  })
})

// T7.1 part C (record §5.4 "Its answers": `confirm`'s `mac`; "The restart dialog"; the orchestrator's ruling Q3): the
// answer `confirm` says whether the drive carries the Mac app, from the call's own listing of the drive's root: true when
// that listing holds a root artifact of darwin (§5.7 "Which systems 'have a root artifact'": a
// HilbertRaum-*-mac-arm64.app.zip, or a root *.app folder), or when the root cannot be listed. The answer reads no system
// of its own, so every case runs on every leg (the golden's `os` is all three). The window's dialog is
// UpdatesTab.test.tsx's.
describe('confirm\u{2019}s mac, the restart dialog\u{2019}s Mac sentence (token.json `dialog.macSentence`, T7.1 part C)', () => {
  const MAC = read<{ dialog: { macSentence: Array<{ id: string; rootHolds: string; os: Os[]; shown: boolean }> } }>('handoff/token.json').dialog.macSentence
  /** Each case's `rootHolds` in the drive's words, from the kit base (its root holds HilbertRaum-1.0.0-mac-arm64.app.zip
   *  beside the Windows and Linux apps). */
  const ROOT: Record<string, Json> = {
    'dlg-mac-drive-carries-mac-app': {},
    'dlg-mac-drive-carries-a-root-app-folder': { 'HilbertRaum-1.0.0-mac-arm64.app.zip': null, 'HilbertRaum.app': { dir: true } },
    'dlg-mac-no-mac-app': { 'HilbertRaum-1.0.0-mac-arm64.app.zip': null }
  }
  const BASE = { restart: 'staged', continue: 'applying' } as const
  const ARG = { restart: { action: 'restart', version: '1.1.0' }, continue: { action: 'continue' } } as const

  it('every golden case has its root here, and each is for every system', () => {
    expect(Object.keys(ROOT).sort()).toEqual(MAC.map((c) => c.id).sort())
    for (const c of MAC) expect([...c.os].sort(), c.id).toEqual(['darwin', 'linux', 'win32'])
  })

  // T7.9 part B (rulings Q10; recorded, was `c.shown` for both actions): for `continue`, `mac` is true whatever the
  // listing holds (a stop in the middle of the Mac app's swap can leave its artifact out); `restart` keeps the listing's.
  it.each(MAC.flatMap((c) => (['restart', 'continue'] as const).map((action) => [c.id, action, action === 'continue' ? true : c.shown] as const)))(
    '%s, %s: confirm, with mac %s',
    async (id, action, shown) => {
      const h = await setUp({ id, drive: { base: BASE[action], set: ROOT[id] } } as Case)
      const answer = await callChannel(h, 'updates:handoff', ARG[action])
      expect(answer.kind, `${id}: the answer`).toBe('confirm')
      expect(answer.mac, `${id}: mac`).toBe(shown)
    }
  )

  it.each(['restart', 'continue'] as const)('%s on a root that cannot be listed: confirm, with mac true (the sentence is not lost)', async (action) => {
    const listings: string[] = []
    const h = await setUp({ id: 'mac-listing-fails', drive: { base: BASE[action], set: ROOT['dlg-mac-no-mac-app'] } } as Case, {
      rootApps: (root) => {
        listings.push(root)
        throw failure('EIO', 'scandir')
      }
    })
    const answer = await callChannel(h, 'updates:handoff', ARG[action])
    expect(answer.kind).toBe('confirm')
    expect(answer.mac).toBe(true)
    expect(listings.length, 'the call listed the root').toBeGreaterThan(0)
  })
})

describe('busy, the progress field and cancel while a hand-off call checks (token.json)', () => {
  /** A `restart` held at the re-hash's first member read (its checks before have run). */
  async function held(c: Case, action: 'restart' | 'continue' = 'restart', o: Options = {}): Promise<{ h: Harness; g: Gate; call: Promise<Json> }> {
    const g = gate()
    const when = action === 'restart' ? (call: string, rel: string) => call === 'open' && rel.startsWith('updates/staging/1.1.0/files/') : (call: string, rel: string) => call === 'open' && rel.startsWith('updates/.write-probe')
    const h = await setUp({ ...c, drive: c.drive ?? { base: action === 'restart' ? 'staged' : 'applying' } }, { ...o, hold: { when, gate: g } })
    const call = h.service.handoff(action === 'restart' ? { action: 'restart', version: '1.1.0' } : { action: 'continue' }) as unknown as Promise<Json>
    await g.reached
    return { h, g, call }
  }

  for (const c of TOKEN.busy.cases) {
    if (c.id === 'busy-quit-cancelled-before-the-lock') {
      it(`${c.id}: through the window\u{2019}s guard and the lifecycle; a later plain quit hands nothing off`, () => quitCancelledBeforeTheLock(c))
      continue
    }
    it(c.id, async () => {
      if (c.id === 'busy-import-after-redeemed-confirm' || c.id === 'busy-not-between-answer-and-confirm') {
        const h = await setUp({ ...c, drive: { base: 'staged' } })
        const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { token: string }
        if (c.id === 'busy-import-after-redeemed-confirm') expect((await h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
        const answer = (await callChannel(h, channelOf(c), argOf(c))) as Json
        expectAnswer(answer, c.expect ?? {}, c.id)
        return
      }
      const record: string[] = []
      const { h, g, call } = await held(c, c.given?.includes('`continue`') ? 'continue' : 'restart', { record })
      const blockLine = (c.expect as { blockLine?: string } | undefined)?.blockLine
      if (c.id === 'busy-status-import-stays-idle') {
        const s = await h.service.status()
        expect(s.import).toEqual({ state: 'idle' })
        expect(s.handoff).toMatchObject({ state: 'checking' })
      } else if (blockLine !== undefined) {
        // "Copy details for support" while the call checks: the block's line, and no probe meanwhile (T7.1 A1 review M2).
        const from = record.length
        const answer = (await h.service.supportDetails()) as unknown as { kind: string; text: string }
        expect(answer.kind).toBe('details')
        expect(answer.text.split('\n'), c.id).toContain(blockLine)
        expect(record.slice(from).filter((x) => x.includes('.write-probe')), 'no probe while the call checks').toEqual([])
      } else {
        const b = before(h)
        const answer = (await callChannel(h, channelOf(c), argOf(c))) as Json
        expectAnswer(answer, c.expect ?? {}, c.id)
        await expectEnd(h, b, { ...c.expect, status: undefined }, c.id)
      }
      g.release()
      await call
    })
  }

  it('status.handoff: null when idle, checking 0 of 0 before the re-hash and for continue, the bytes of the re-hash, asking, null after the answer and after a redeemed confirm', async () => {
    const want = new Map(TOKEN.progress.states.map((s) => [s.id, s.handoff]))
    const drive = makeDrive()
    buildDrive(drive, entriesOf('staged'))
    let ask!: (a: HandoffTasksAnswer) => void
    const asked = gate()
    const h = startService(drive, { questions: { askTasks: () => new Promise((r) => ((ask = r), void asked.hit())) } })
    expect((await h.service.status()).handoff).toEqual(want.get('prog-idle'))
    const call = h.service.handoff({ action: 'restart', version: '1.1.0' })
    await asked.reached
    expect((await h.service.status()).handoff).toEqual(want.get('prog-asking'))
    ask(NOTHING_TO_ASK)
    const answer = (await call) as unknown as { token: string }
    expect((await h.service.status()).handoff).toEqual(want.get('prog-after-confirm-answer'))
    expect((await h.service.handoff({ action: 'confirm', confirmToken: answer.token })).kind).toBe('quitting')
    expect((await h.service.status()).handoff).toEqual(want.get('prog-after-redeemed-confirm'))
    const before = await held({ id: 'prog', drive: { base: 'staged' } })
    const s = await before.h.service.status()
    expect(s.handoff).toMatchObject({ state: 'checking' })
    before.g.release()
    await before.call
  })

  // T7.1 A1 review M3: the golden's numbers. A staged update of 1,000 bytes to re-hash, its first member (apply.cmd)
  // 500 of them: held at a check before the re-hash, at the second member's open, at the last member's close; and a
  // `continue` held at its probe.
  it('status.handoff\u{2019}s numbers: 0 of 0 before the re-hash, 500 of 1000, 1000 of 1000, and 0 of 0 for continue (M3)', async () => {
    const want = new Map(TOKEN.progress.states.map((s) => [s.id, s.handoff]))
    const sized = (s: Staged): void => {
      ;[...s.members.keys()].forEach((name, i) => s.members.set(name, Buffer.alloc(i === 0 ? 500 : 62 + (i <= 4 ? 1 : 0), 0x41 + i)))
      relist(s)
    }
    const at = async (action: 'restart' | 'continue', when: (call: string, rel: string) => boolean): Promise<unknown> => {
      const g = gate()
      const h = await setUp({ id: `prog-${action}`, drive: { base: action === 'restart' ? 'staged' : 'applying' } } as Case, { hold: { when, gate: g } }, action === 'restart' ? sized : undefined)
      const call = h.service.handoff(action === 'restart' ? { action, version: '1.1.0' } : { action })
      await g.reached
      const handoff = (await h.service.status()).handoff
      g.release()
      expect((await call).kind, `${action} goes on to confirm`).toBe('confirm')
      return handoff
    }
    const members = BASES.members.map((m) => `updates/staging/1.1.0/files/${m}`)
    expect(await at('restart', (call, rel) => call === 'open' && rel.startsWith('updates/.write-probe')), 'before the re-hash').toEqual(want.get('prog-restart-before-re-hash'))
    expect(await at('restart', (call, rel) => call === 'open' && rel === members[1]), 'half').toEqual(want.get('prog-restart-re-hash-half'))
    expect(await at('restart', (call, rel) => call === 'close' && rel === members.at(-1)), 'all').toEqual(want.get('prog-restart-re-hash-all'))
    expect(await at('continue', (call, rel) => call === 'open' && rel.startsWith('updates/.write-probe')), 'continue').toEqual(want.get('prog-continue'))
  })

  // T7.1 A1 review M2, the flag's other window: after a redeemed `confirm` the hand-off counts as going.
  it('busy-support-details after a redeemed confirm: Drive writable: not checked, and no probe (M2)', async () => {
    const record: string[] = []
    const h = await setUp({ id: 'support-after-confirm', drive: { base: 'staged' } } as Case, { record })
    const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { token: string }
    expect((await h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    const from = record.length
    const answer = (await h.service.supportDetails()) as unknown as { text: string }
    expect(answer.text.split('\n')).toContain('Drive writable: not checked')
    expect(record.slice(from).filter((x) => x.includes('.write-probe'))).toEqual([])
  })

  // The record's `offer` row: "the reads are held while a run, a discard or a hand-off goes, as `status`'s other drive
  // reads are" (T7.1 A1 review, lens B): a status asked while a call checks reads nothing of the drive for its reads.
  it('status while a hand-off call checks: the drive reads are held (no policy read, the same folder answers)', async () => {
    const count = { policy: 0 }
    const { h, g, call } = await held({ id: 'held-reads', drive: { base: 'staged' } }, 'restart', { count })
    const first = await h.service.status()
    const reads = count.policy
    h.mono.value += 1_000
    const second = await h.service.status()
    expect(count.policy, 'no policy read for status while the call goes').toBe(reads)
    expect(second.drive).toEqual(first.drive)
    g.release()
    await call
    h.mono.value += 1_000
    await h.service.status()
    expect(count.policy, 'read again once the call has answered').toBe(reads + 1)
  })

  for (const c of TOKEN.cancel.cases)
    it(c.id, async () => {
      if (c.id === 'can-while-asking') {
        const drive = makeDrive()
        buildDrive(drive, caseEntries(c))
        let ask!: (a: HandoffTasksAnswer) => void
        const asked = gate()
        const h = startService(drive, { questions: { askTasks: () => new Promise((r) => ((ask = r), void asked.hit())) } })
        const call = h.service.handoff({ action: 'restart', version: '1.1.0' })
        await asked.reached
        const b = before(h)
        expect((await h.service.cancel()).kind).toBe(c.expect!.answer)
        // The rest of the golden's end and the record's "the question stays" (T7.1 A1 review m8): the call still asks,
        // no line, and an answer to go on after the cancel still reaches `confirm`.
        await expectEnd(h, b, { log: c.expect!.log as Expect['log'], status: c.expect!.status }, c.id)
        ask(NOTHING_TO_ASK)
        expect((await call).kind, 'the question stays: go on still confirms').toBe('confirm')
        return
      }
      const record: string[] = []
      const { h, g, call } = await held(c, c.id === 'can-while-continue-checks' ? 'continue' : 'restart', { record })
      const b = before(h)
      expect((await h.service.cancel()).kind).toBe(c.expect!.answer)
      g.release()
      const then = c.expect!.then as Expect & { handoffAnswer?: string }
      expect((await call).kind).toBe(then.handoffAnswer)
      await expectEnd(h, b, then, c.id)
      // "The call stops at its next check point (... after each 1 MiB slice of the re-hash)": in the re-hash itself, at
      // the member it was reading, not once every member has been read (minutes on a slow stick).
      if (c.id === 'can-while-checking')
        expect(record.filter((x) => x.startsWith('open updates/staging/1.1.0/files/')), 'no further member is opened').toEqual([`open updates/staging/1.1.0/files/${BASES.members[0]}`])
    })
})

// T7.9 part C (a recorded changed assertion, as part B's M11 in its own row): the file dialog's opens are counted, and
// none may open. _Was:_ `chooseFile: async () => (expect.unreachable('the file dialog opens'), null)`, whose throw the
// service swallows (it counts a dialog that cannot open as closed), so a dialog that opened left the row green.
describe('the import refused by the synced-folder check, in its place (synced-folder.json `import`)', () => {
  rowsOf(SYNCED.import.cases, async (c) => {
    const dialogs: string[] = []
    await runCase({ ...c, call: { channel: 'updates:importFile' } }, { deps: SYNCED_YES, chooseFile: async () => (dialogs.push(c.id), null) })
    expect(dialogs, `${c.id}: the file dialog never opens`).toEqual([])
  })
})

describe('status.offer (offers.json `matrix`) and the import while an update is in progress', () => {
  rowsOf(OFFERS.matrix, async (c) => {
    if (c.id === 'of-null-while-sweeping') {
      const g = gate()
      const drive = makeDrive()
      buildDrive(drive, caseEntries(c))
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const h = startService(drive, { hold: { when: (call) => call === 'readdir', gate: g } })
      await g.reached
      await vi.advanceTimersByTimeAsync(10_000)
      expect((await h.service.status()).drive).toMatchObject({ offer: c.offer })
      g.release()
      return
    }
    const h = await setUp(c)
    const s = await h.service.status()
    const drive = s.drive as unknown as Json
    // P8 (T7.5b; record 5.7 `offer` (P8 adds)): `continue` gains `mode` and `to`, `forward` and null where handoff.txt
    // reads no `mode back`, as no folder here does (the golden holds P7's shape).
    const offer = (c.offer as Json | null | undefined)?.kind === 'continue' ? { ...(c.offer as Json), mode: 'forward', to: null } : c.offer
    expect(drive.offer, 'offer').toEqual(offer)
    if (c.staged !== undefined) expect(drive.staged, 'staged').toEqual(c.staged)
    if (c.inProgress !== undefined) expect(drive.inProgress, 'inProgress').toBe(c.inProgress)
    // T7.9 part B (recorded; was skipped, 'T7.9 (the older-than-drive check)'): the run answers older than the drive.
    if (c.id === 'of-null-older-than-drive') expect(drive.olderThanDrive, 'olderThanDrive').toEqual({ version: '1.2.0' })
  })
  rowsOf(OFFERS.importWhileInProgress.cases, (c) => runCase(c))

  // T7.5b part B: offers/offers-p8.json's `matrix` on ../handoff/'s bases (record 5.7 `offer` (P8 adds)): a folder whose
  // handoff.txt reads no `mode back` (none, or `mode fallback`) is offered `continue` with `mode` `forward` and `to` null.
  // The cases on go-back's bases run in updates-go-back.test.ts, every case's `window` in UpdatesGoBack.test.tsx.
  const OURS = OFFERS_P8.matrix.filter((c) => c.drive!.base.startsWith('../handoff/bases.json#'))
  it('offers-p8.json `matrix`: the cases on ../handoff/\u{2019}s bases are these', () => {
    expect(OURS.map((c) => c.id)).toEqual(['p8of03-forward-folder', 'p8of04-fallback-mode'])
  })
  rowsOf(
    OURS.map((c) => ({ ...c, drive: { ...c.drive!, base: c.drive!.base.slice('../handoff/bases.json#'.length) } })),
    async (c) => {
      const h = await setUp(c)
      expect(((await h.service.status()).drive as unknown as Json).offer, 'offer').toEqual(c.offer)
    }
  )

  // of-null-while-sweeping's staged update is not found before the sweep, so its null stands with or without the rule;
  // the rule's other half is its why's "step (1)'s removal included": an updates/applying/ the start removes is offered
  // nothing while the removal goes. This file's own row (a finished folder, its first removal step held).
  it('of-null-while-sweeping, step (1)\u{2019}s removal: nothing is offered while it goes', async () => {
    const g = gate()
    const drive = makeDrive()
    const entries = entriesOf('applying-started')
    setPath(entries, 'updates/applying/done', { empty: true })
    buildDrive(drive, entries)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const h = startService(drive, { hold: { when: (call) => call === 'step1-unlink', gate: g } })
    await g.reached
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await h.service.status()).drive).toMatchObject({ sweeping: true, inProgress: true, offer: null })
    g.release()
  })
})

// ---- fix round 1's own rows (T7.1 A1 reviews: lens A's A-3, A-4, A-5, A-6, A-10; lens B's m1, m2, m5, m6, m7). No
// golden case holds these states; each row is this file's, from the record's sentence it names.

const HANDOFF_NO_VERSION = { lines: ['pid {pid.dead}', 'budget 30', 'os {os}', 'boot {boot}'], eol: 'lf' }
const HANDOFF_VERSION_1_1 = { lines: ['pid {pid.dead}', 'version 1.1', 'budget 30', 'os {os}', 'boot {boot}'], eol: 'lf' }
const JOURNAL_110 = { lines: ['journal 1', 'version 1.1.0', 'mode forward', 'to 1.1.0', 'from-win32 1.0.0', 'from-darwin 1.0.0', 'from-linux 1.0.0'], eol: 'lf' }
const CANT_READ = 'r1-app {os} handoff-refused version=1.1.0 reason=cant-read code=UPD-CANT-WRITE-DRIVE'
const STEP1_TOO_MANY = 'Update service: step (1) found more than 64 entries in updates/applying/'

/** A failure or a hold armed once the start step has ended (the start's own reads are not the row's). */
function armed(): { on: boolean } {
  return { on: false }
}

describe('fix round 1: the verification tests the staged folders first (A-3; record "The verification")', () => {
  // "the links row's real-folder test of `<v>/` and `<v>/files/` before the first read; no real folder, or a test that
  // proves nothing: UPD-CANT-WRITE-DRIVE, `reason=cant-read`, nothing removed".
  it.each([
    ['updates/staging/1.1.0', 'a link at the staged version\u{2019}s folder'],
    ['updates/staging/1.1.0/files', 'a link at its files/']
  ])('%s: %s to a whole copy outside: refused, cant-read, the link and the copy kept', async (rel) => {
    const h = await setUp({ id: 'a3-link', drive: { base: 'staged' } } as Case)
    const at = h.drive.at(rel)
    const copy = join(h.drive.outside, 'copy')
    renameSync(at, copy)
    symlinkSync(copy, at, OS === 'win32' ? 'junction' : 'dir')
    const outside = snapshot(copy)
    const b = before(h)
    const answer = await callChannel(h, 'updates:handoff', { action: 'restart', version: '1.1.0' })
    expectAnswer(answer, { answer: 'refused', code: 'UPD-CANT-WRITE-DRIVE', recheck: false }, rel)
    await expectEnd(h, b, { log: [CANT_READ], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }, rel)
    expect(lstatSync(at).isSymbolicLink(), 'the link stays').toBe(true)
    expect(snapshot(copy), 'the copy outside is unchanged').toEqual(outside)
  })

  it('a test of the staged version\u{2019}s folder that proves nothing (its lstat fails EIO): refused, cant-read, with err and syscall', async () => {
    const on = armed()
    const h = await setUp({ id: 'a3-eio', drive: { base: 'staged' } } as Case, { fail: (call, rel) => (on.on && call === 'lstat' && rel === 'updates/staging/1.1.0' ? failure('EIO', 'lstat') : null) })
    on.on = true
    const b = before(h)
    const answer = await callChannel(h, 'updates:handoff', { action: 'restart', version: '1.1.0' })
    expectAnswer(answer, { answer: 'refused', code: 'UPD-CANT-WRITE-DRIVE', recheck: false }, 'a3-eio')
    await expectEnd(h, b, { log: [`${CANT_READ} err=EIO syscall=lstat`], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }, 'a3-eio')
  })
})

describe('fix round 1: a cancel stops the call before its next write (A-4 = m2; record "Progress and cancel")', () => {
  /** The call held at its first matching staging call (armed after the start), cancelled there, then let go. */
  async function cancelledAt(c: Case, action: 'restart' | 'continue', when: (call: string, rel: string) => boolean, o: Options = {}): Promise<{ h: Harness; b: Before; answer: Json }> {
    const on = armed()
    const g = gate()
    const h = await setUp(c, { ...o, hold: { when: (call, rel) => on.on && when(call, rel), gate: g } }, CHANGES[c.id])
    on.on = true
    const b = before(h)
    const call = h.service.handoff(action === 'restart' ? { action, version: '1.1.0' } : { action })
    await g.reached
    expect((await h.service.cancel()).kind, 'the cancel').toBe('stopping')
    g.release()
    return { h, b, answer: (await call) as unknown as Json }
  }
  const ABORTED_END: Expect = { log: ['r1-app {os} handoff-aborted version=1.1.0'], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }

  // Run E (lens A): cap-a-other-system's drive, the call held at the read of handoff.txt; the markers stay.
  it('continue, cancelled at the read of handoff.txt on cap-a-other-system\u{2019}s drive: aborted, every marker kept (Run E)', async () => {
    const c = CAP.markers.cases.find((x) => x.id === 'cap-a-other-system')!
    const { h, b, answer } = await cancelledAt({ ...c, action: 'continue' }, 'continue', (call, rel) => call === 'lstat' && rel === 'updates/applying/handoff.txt')
    expect(answer.kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'run-e')
  })
  // Step (1)'s awaited decision reads handoff.txt through its own io (the `step1-read` hold): the folder is finished,
  // and the cancel comes before its removal.
  it('continue, cancelled while step (1) reads a finished folder: aborted, the folder stays', async () => {
    const c = { id: 'a4-finished', action: 'continue', atStart: { folder: 'absent' }, drive: { base: 'applying-started', set: { 'updates/applying/done': { empty: true } } } } as Case
    const { h, b, answer } = await cancelledAt(c, 'continue', (call, rel) => call === 'step1-read' && rel === 'updates/applying/handoff.txt')
    expect(answer.kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'a4-finished')
  })
  it('continue, cancelled at the lstat of finish-3 with all three markers there: aborted, no handoff-failed line, no helper-blocked line', async () => {
    const set = { 'updates/applying/finish-2': { empty: true }, 'updates/applying/finish-3': { empty: true } }
    const c = { id: 'a4-markers', action: 'continue', drive: { base: 'applying-started', set } } as Case
    const { h, b, answer } = await cancelledAt(c, 'continue', (call, rel) => call === 'lstat' && rel === 'updates/applying/finish-3')
    expect(answer.kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'a4-markers')
  })
  it('continue on a full drive, cancelled at the pre-check\u{2019}s statfs: aborted, no drive-full line', async () => {
    const { h, b, answer } = await cancelledAt({ id: 'a4-pre-check', action: 'continue', drive: { base: 'applying' } } as Case, 'continue', (call, rel) => call === 'statfs' && rel === 'updates', { free: 0 })
    expect(answer.kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'a4-pre-check')
  })
  it('restart, cancelled at the read of last-result.txt with the count at three: aborted, no handoff-failed line', async () => {
    const lines = [1, 2, 3].map((i) => `helper-blocked 1.1.0 aaaaaaaaaaaaaaa${i} os={os} boot={boot}`)
    const { h, b, answer } = await cancelledAt({ id: 'a4-count', drive: { base: 'staged' }, lines } as Case, 'restart', (call, rel) => call === 'lstat' && rel === 'updates/last-result.txt')
    expect(answer.kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'a4-count')
  })
  it('restart by an app that is not the drive\u{2019}s, cancelled at the read of last-result.txt: aborted, no not-drive-app line', async () => {
    const { h, b, answer } = await cancelledAt({ id: 'a4-not-drive-app', host: { driveApp: false }, drive: { base: 'staged' } } as Case, 'restart', (call, rel) => call === 'lstat' && rel === 'updates/last-result.txt')
    expect(answer.kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'a4-not-drive-app')
  })
  it('restart on a full drive, cancelled at the pre-check\u{2019}s statfs: aborted, no drive-full line', async () => {
    const { h, b, answer } = await cancelledAt({ id: 'a4-restart-pre-check', drive: { base: 'staged' } } as Case, 'restart', (call, rel) => call === 'statfs' && rel === 'updates', { free: 0 })
    expect(answer.kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'a4-restart-pre-check')
  })
  it('restart in a synced folder, cancelled while the synced-folder test goes: aborted, no synced-folder line', async () => {
    const g = gate()
    const h = await setUp({ id: 'a4-synced', drive: { base: 'staged' } } as Case, {
      deps: {
        syncedFolder: async () => {
          await g.hit()
          return true
        }
      }
    })
    const b = before(h)
    const call = h.service.handoff({ action: 'restart', version: '1.1.0' })
    await g.reached
    expect((await h.service.cancel()).kind, 'the cancel').toBe('stopping')
    g.release()
    expect(((await call) as unknown as Json).kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'a4-synced')
  })
  it('restart, cancelled at the open of a kind-1 envelope (rc1-envelope-not-genuine): aborted, the staged folder kept', async () => {
    const c = RECHECK.kind1!.cases.find((x) => x.id === 'rc1-envelope-not-genuine')!
    const { h, b, answer } = await cancelledAt(c, 'restart', (call, rel) => call === 'open' && rel === 'updates/staging/1.1.0/hilbertraum-release.dsse.json')
    expect(answer.kind).toBe('aborted')
    await expectEnd(h, b, ABORTED_END, 'a4-kind1')
  })
})

describe('fix round 1: continue\u{2019}s pre-check keeps the failed call (A-5; record "Pre-check")', () => {
  it('updates/ tested with an lstat that fails EIO: refused UPD-CANT-WRITE-DRIVE, the line with err and syscall', async () => {
    const on = armed()
    const h = await setUp({ id: 'a5', drive: { base: 'applying' } } as Case, { fail: (call, rel) => (on.on && call === 'lstat' && rel === 'updates' ? failure('EIO', 'lstat') : null) })
    on.on = true
    const b = before(h)
    const answer = await callChannel(h, 'updates:handoff', { action: 'continue' })
    expectAnswer(answer, { answer: 'refused', code: 'UPD-CANT-WRITE-DRIVE', recheck: false }, 'a5')
    await expectEnd(h, b, { log: ['r1-app {os} handoff-refused version=1.1.0 reason=cant-write code=UPD-CANT-WRITE-DRIVE err=EIO syscall=lstat'], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }, 'a5')
  })
})

describe('continue\u{2019}s pre-check asks for the import\u{2019}s 64 MiB (record §5.4 "Pre-check")', () => {
  // The golden holds the margin for `restart` alone (ord-restart-full-below-the-margin), which takes another function:
  // staging's check before the dialog refuses where updates/applying/ stands, so `continue` has a pre-check of its own.
  it('one byte below: refused UPD-DRIVE-FULL with both numbers, updates/applying/ kept; exactly 64 MiB: confirm', async () => {
    const c = (free: number): Case => ({ id: 'continue-margin', action: 'continue', drive: { base: 'applying' }, host: { free } }) as Case
    await runCase(c(67_108_863), {}, {
      answer: 'refused',
      code: 'UPD-DRIVE-FULL',
      params: { requiredBytes: 67_108_864, freeBytes: 67_108_863 },
      recheck: false,
      log: ['r1-app {os} handoff-refused version=1.1.0 reason=full code=UPD-DRIVE-FULL'],
      lastResult: [],
      shutdown: 'none',
      after: { rest: 'unchanged' }
    })
    await runCase(c(67_108_864), {}, { answer: 'confirm', version: '1.1.0', log: [], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } })
  })
})

describe('fix round 1: more than 64 entries in updates/applying/ decide nothing for continue (A-6; record "Step (1)\u{2019}s place")', () => {
  it('64 more names after the start: continue answers none, removes and writes nothing, and app.log says why', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    try {
      const h = await setUp({ id: 'a6', drive: { base: 'applying' } } as Case)
      for (let i = 1; i <= 64; i++) writeFileSync(h.drive.at(`updates/applying/x-${String(i).padStart(2, '0')}`), '')
      const b = before(h)
      expect(await h.service.handoff({ action: 'continue' })).toEqual({ kind: 'none' })
      await expectEnd(h, b, { log: [], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' }, status: { offer: null } }, 'a6')
      expect(warn.mock.calls.filter(([text]) => text === STEP1_TOO_MANY)).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })
})

describe('fix round 1: a failed read at the count refuses, cant-read (A-10, the owner\u{2019}s answer of 2026-12-11; record (b), (d))', () => {
  const REFUSED = { answer: 'refused', code: 'UPD-CANT-WRITE-DRIVE', recheck: false }
  it('continue, the lstat of finish-2 fails EIO with all three markers there: cant-read with err and syscall, no last-result line, offer null', async () => {
    const on = armed()
    const h = await setUp({ id: 'a10-marker', drive: { base: 'applying' } } as Case, { fail: (call, rel) => (on.on && call === 'lstat' && rel === 'updates/applying/finish-2' ? failure('EIO', 'lstat') : null) })
    // Written after the start step: with all three there and nothing started, A3 (b) removes the folder at a start.
    for (const n of ['finish-2', 'finish-3']) writeFileSync(h.drive.at(`updates/applying/${n}`), '')
    on.on = true
    const b = before(h)
    expectAnswer(await callChannel(h, 'updates:handoff', { action: 'continue' }), REFUSED, 'a10-marker')
    await expectEnd(h, b, { log: [`${CANT_READ} err=EIO syscall=lstat`], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' }, status: { offer: null } }, 'a10-marker')
  })
  it.each(['continue', 'restart'] as const)('%s, the open of last-result.txt fails EIO: cant-read with err and syscall at the count\u{2019}s step, no line appended, offer null', async (action) => {
    const on = armed()
    const lines = ['cleared 1.0.0 aaaaaaaaaaaaaaa1']
    const h = await setUp({ id: `a10-last-result-${action}`, drive: { base: action === 'restart' ? 'staged' : 'applying' }, lines } as Case, { fail: (call, rel) => (on.on && call === 'open' && rel === 'updates/last-result.txt' ? failure('EIO', 'open') : null) })
    on.on = true
    const b = before(h)
    expectAnswer(await callChannel(h, 'updates:handoff', action === 'restart' ? { action, version: '1.1.0' } : { action }), REFUSED, action)
    await expectEnd(h, b, { log: [`${CANT_READ} err=EIO syscall=open`], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' }, status: { offer: null } }, action)
  })
  it.each(['continue', 'restart'] as const)('%s on a full drive, the open of last-result.txt fails EIO: the count\u{2019}s step comes before the pre-check', async (action) => {
    const on = armed()
    const lines = ['cleared 1.0.0 aaaaaaaaaaaaaaa1']
    const h = await setUp({ id: `a10-before-pre-check-${action}`, drive: { base: action === 'restart' ? 'staged' : 'applying' }, lines } as Case, { free: 0, fail: (call, rel) => (on.on && call === 'open' && rel === 'updates/last-result.txt' ? failure('EIO', 'open') : null) })
    on.on = true
    const b = before(h)
    expectAnswer(await callChannel(h, 'updates:handoff', action === 'restart' ? { action, version: '1.1.0' } : { action }), REFUSED, action)
    await expectEnd(h, b, { log: [`${CANT_READ} err=EIO syscall=open`], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }, action)
  })
})

describe('fix round 1: the call\u{2019}s own failures and versions (m1, m5, m6, m7)', () => {
  it('m1: a handed dependency that throws rejects the call, writes nothing, and leaves the service free', async () => {
    const on = armed()
    const h = await setUp({ id: 'm1', drive: { base: 'staged' } } as Case, {
      deps: {
        computer: () => {
          if (on.on) throw new Error('injected: computer')
          return COMPUTER
        }
      }
    })
    on.on = true
    const b = before(h)
    await expect(h.service.handoff({ action: 'restart', version: '1.1.0' })).rejects.toThrow('injected: computer')
    await expectEnd(h, b, { log: [], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }, 'm1')
    expect((await h.service.status()).handoff, 'no call goes on').toBeNull()
    on.on = false
    expect((await h.service.handoff({ action: 'restart', version: '1.1.0' })).kind, 'the next call is not busy').toBe('confirm')
  })

  // §5.3 (fix round 1's record): with one staged version, each line of a `continue` names it.
  it('m5: continue, no version in handoff.txt, one staged version, the three markers spent: update.log and last-result.txt name 1.1.0', async () => {
    const set = { 'updates/applying/handoff.txt': HANDOFF_NO_VERSION, 'updates/applying/started': { empty: true }, 'updates/applying/journal.txt': JOURNAL_110, 'updates/applying/finish-2': { empty: true }, 'updates/applying/finish-3': { empty: true } }
    const h = await setUp({ id: 'm5', drive: { base: 'applying', set } } as Case)
    const b = before(h)
    expectAnswer(await callChannel(h, 'updates:handoff', { action: 'continue' }), { answer: 'refused', code: 'UPD-HELPER-BLOCKED', recheck: false }, 'm5')
    await expectEnd(h, b, { log: ['r1-app {os} handoff-failed version=1.1.0 class=finish-cap code=UPD-HELPER-BLOCKED'], lastResult: ['helper-blocked 1.1.0 <token16> os={os} boot={boot}'], shutdown: 'none' }, 'm5')
  })

  it('m6: no version in handoff.txt, one staged version, its count at three: status offers nothing, as the call refuses', async () => {
    const set = { 'updates/applying/handoff.txt': HANDOFF_NO_VERSION, 'updates/applying/started': { empty: true }, 'updates/applying/journal.txt': JOURNAL_110 }
    const lines = [1, 2, 3].map((i) => `helper-blocked 1.1.0 aaaaaaaaaaaaaaa${i} os={os} boot={boot}`)
    const h = await setUp({ id: 'm6', drive: { base: 'applying', set }, lines } as Case)
    expect(((await h.service.status()).drive as unknown as Json).offer, 'the offer').toBeNull()
    expectAnswer(await callChannel(h, 'updates:handoff', { action: 'continue' }), { answer: 'refused', code: 'UPD-HELPER-BLOCKED', recheck: false }, 'm6')
  })

  // `:1562` (fix round 1's record): `version` is V or `unknown` (a usable version that is no V included).
  it('m7: a usable version that is no V (handoff.txt `version 1.1`) is logged version=unknown (continue, not the drive\u{2019}s app)', async () => {
    const h = await setUp({ id: 'm7-refused', host: { driveApp: false }, drive: { base: 'applying', set: { 'updates/applying/handoff.txt': HANDOFF_VERSION_1_1 } } } as Case)
    const b = before(h)
    expectAnswer(await callChannel(h, 'updates:handoff', { action: 'continue' }), { answer: 'refused', code: 'UPD-NOT-DRIVE-APP', recheck: false }, 'm7')
    await expectEnd(h, b, { log: ['r1-app {os} handoff-refused version=unknown reason=not-drive-app code=UPD-NOT-DRIVE-APP'], lastResult: [], shutdown: 'none' }, 'm7')
  })
  it('m7: a finished folder whose handoff.txt names `version 1.1` is removed at the start with version=unknown', async () => {
    const drive = makeDrive()
    const entries = entriesOf('applying-started')
    setPath(entries, 'updates/applying/handoff.txt', HANDOFF_VERSION_1_1)
    setPath(entries, 'updates/applying/done', { empty: true })
    buildDrive(drive, entries)
    const h = startService(drive)
    await h.service.status()
    expect(snapshot(drive.at('updates/applying')), 'removed').toBe('absent')
    const removed = textLines(drive.at('updates/update.log')).filter((l) => l.includes(' applying-removed ')).map((l) => l.replace(/ t=\S+$/, ''))
    expect(removed).toEqual([fill('r1-app {os} applying-removed version=unknown reason=done')])
  })
})

describe('the precondition (spawn.json `driveApp`)', () => {
  it.each(SPAWN.driveApp.vectors.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    // A vector names its variables beside its other fields, and the override under `env`: the app has both at once.
    const env = { ...Object.fromEntries(Object.entries(v).filter(([k, x]) => /^[A-Z_]+$/.test(k) && typeof x === 'string')), ...(v.env as Json | undefined) } as Record<string, string>
    const bundle = typeof v.bundle === 'string' ? v.bundle : null
    expect(isDriveApp({ platform: v.os as NodeJS.Platform, root: v.root as string, env, bundle })).toBe(v.driveApp)
  })
})

// T7.1 part A2 (record §5.4 "Who hands off"; after-lock.json `lock`, its service side): the hand-off a redeemed `confirm`
// armed, once the quit's lock answered. After `clean` it hands off (here: the spawn and its acknowledgement; the writes
// before it and every case after it are updates-after-lock.test.ts's); after `working_copy_lost` or `failed` one
// `handoff-refused` line, no `code` (the window is closed), nothing written, the update still staged.
describe('after the quit\u{2019}s lock: the hand-off a redeemed confirm armed (after-lock.json `lock`, T7.1 part A2)', () => {
  /** A `restart` on the staged drive, its token redeemed: the armed hand-off the quit holds. */
  async function confirmed(o: Options = {}): Promise<Harness> {
    const h = await setUp({ id: 'after-lock', drive: { base: 'staged' } } as Case, o)
    const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { kind: string; token: string }
    expect(minted.kind).toBe('confirm')
    expect((await h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    expect(h.quits).toHaveLength(1)
    return h
  }
  const STAGED = 'updates/staging/1.1.0'
  const staged = (h: Harness): string[] => [...flat(h.drive.at(STAGED), '')].map(([k, v]) => `${k} ${v}`)

  for (const c of AFTER_LOCK.lock.cases)
    it(`${c.id}: \`${c.lockResult}\` ${c.expect.handsOff ? 'hands off' : 'hands nothing off'}`, async () => {
      const h = await confirmed()
      const b = before(h)
      const stagedBefore = staged(h)
      await h.quits[0]!.afterLock(c.lockResult, RUNNING)
      expect(h.spawns.length, 'the spawn').toBe(c.expect.handsOff ? 1 : 0)
      if (c.expect.handsOff) {
        await expectEnd(h, b, { log: ['r1-app {os} handoff-spawned version=1.1.0', { line: 'r1-app {os} handoff-started version=1.1.0 ms=<n>' }], lastResult: [] }, c.id)
        return
      }
      await expectEnd(h, b, c.expect, c.id)
      expect(staged(h), `${c.id}: the staged update, file by file`).toEqual(stagedBefore)
    })

  // A1's review R2: a `confirm` whose quit cannot start rejects (the channel's fixed error, `updates.restart.failed`),
  // never `expired`: the token was live, and nothing changed. Nothing stays armed and status's reads are released.
  it.each<[string, Options, (h: Harness) => void]>([
    ['no quit set', {}, (h) => h.service.setHandoffQuit(null)],
    [
      'a quit that throws',
      {},
      (h) =>
        h.service.setHandoffQuit(() => {
          throw new Error('injected: the quit could not start')
        })
    ],
    ['a service built without the after-lock parts', { deps: { afterLock: undefined } }, () => undefined]
  ])('confirm with %s rejects, never `expired`: nothing written, nothing armed, the reads released', async (_what, o, set) => {
    const count = { policy: 0 }
    const h = await setUp({ id: 'no-quit', drive: { base: 'staged' } } as Case, { ...o, count })
    const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { token: string }
    set(h)
    const b = before(h)
    await expect(h.service.handoff({ action: 'confirm', confirmToken: minted.token })).rejects.toThrow()
    await expectEnd(h, b, { log: [], lastResult: [], after: { rest: 'unchanged' } }, 'no quit')
    expect((await h.service.status()).handoff).toBeNull()
    const reads = count.policy
    h.mono.value += 1_000
    await h.service.status()
    expect(count.policy, 'status reads the drive again').toBe(reads + 1)
    h.service.setHandoffQuit((armed) => void h.quits.push(armed))
    expect((await h.service.handoff({ action: 'restart', version: '1.1.0' })).kind, 'the service is free').toBe('confirm')
  })

  // The record gives `confirm` no `busy`: a support copy's probe going does not stop it.
  it('confirm is not gated by occupied(): a support copy\u{2019}s probe going, it still answers quitting', async () => {
    const g = gate()
    let probing = false
    const h = await setUp({ id: 'not-gated', drive: { base: 'staged' } } as Case, { hold: { when: (call, rel) => probing && call === 'open' && rel.startsWith('updates/.write-probe'), gate: g } })
    const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { token: string }
    probing = true
    const probe = h.service.supportDetails()
    await g.reached
    expect((await h.service.handoff({ action: 'continue' })).kind, 'the service is occupied').toBe('busy')
    expect((await h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    expect(h.quits).toHaveLength(1)
    g.release()
    await probe
  })

  // Record :2710 (§5.7 `offer`): the reads are held while a hand-off goes, which a redeemed `confirm` does until the
  // process ends.
  it('status\u{2019}s drive reads are held from the redeemed confirm to the end, through the hand-off after the lock', async () => {
    const count = { policy: 0 }
    const h = await confirmed({ count })
    const reads = count.policy
    const first = await h.service.status()
    h.mono.value += 1_000
    await h.quits[0]!.afterLock('clean', RUNNING)
    h.mono.value += 1_000
    const second = await h.service.status()
    expect(count.policy, 'no policy read for status').toBe(reads)
    expect(second.drive).toEqual(first.drive)
  })

  // T7.9 part A fix round 1 (R-3; record §5.7 `offer`): the restart call that minted the token released its reads at its
  // end, so with no status call between, the redeemed confirm takes the notice reads; a status call after it carries the
  // outcome and the last attempt of the drive's last line (a redeem that took none would answer both null).
  it('the redeemed confirm takes the notice reads: status after it carries the outcome and the last attempt', async () => {
    const h = await setUp({ id: 'after-lock-notices', drive: { base: 'staged', set: { 'updates/last-result.txt': { text: '\nincomplete 1.0.5 161803398874\n' } } } } as Case)
    const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { kind: string; token: string }
    expect(minted.kind).toBe('confirm')
    expect((await h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    expect((await h.service.status()).drive).toMatchObject({
      outcome: { code: 'UPD-INCOMPLETE', version: '1.0.5', params: {} },
      lastAttempt: { code: 'incomplete', version: '1.0.5' }
    })
  })

  // Rulings Q8: Keep open cancelled the quit before the lock; part B's guard calls this (here: called directly).
  it('the quit called off: every armed state dropped, handoff-aborted once, status.handoff null, the reads released, and a later lock hands nothing off', async () => {
    const count = { policy: 0 }
    const h = await confirmed({ count })
    const b = before(h)
    h.quits[0]!.calledOff()
    h.quits[0]!.calledOff()
    await expectEnd(h, b, { log: ['r1-app {os} handoff-aborted version=1.1.0'], lastResult: [], after: { rest: 'unchanged' } }, 'called off')
    const reads = count.policy
    h.mono.value += 1_000
    expect((await h.service.status()).handoff).toBeNull()
    expect(count.policy, 'status reads the drive again').toBe(reads + 1)
    await h.quits[0]!.afterLock('clean', RUNNING)
    expect(h.spawns).toEqual([])
    expect(snapshot(h.drive.at('updates/applying'))).toBe('absent')
    expect((await h.service.handoff({ action: 'restart', version: '1.1.0' })).kind, 'the service is free').toBe('confirm')
  })

  it('a call-off once the hand-off after the lock began changes nothing: no line', async () => {
    const h = await confirmed()
    await h.quits[0]!.afterLock('clean', RUNNING)
    const b = before(h)
    h.quits[0]!.calledOff()
    await h.quits[0]!.afterLock('clean', RUNNING)
    await expectEnd(h, b, { log: [], lastResult: [] }, 'late call-off')
    expect(h.spawns).toHaveLength(1)
  })
})

// Fix round 1 of part A2 (lens A major 1, probe 1; record :1529 (d) "Every failed spawn and every missing acknowledgement
// appends one such line, with no 'unless'"): the failed-hand-off count over several processes on one drive, each try a
// service of its own (a new process, the same computer and boot) whose redeemed `confirm` is handed off after a `clean`
// lock with after-lock parts that fail the spawn or never acknowledge.
describe('fix round 1: the failed-hand-off count passes 1 (lens A major 1, probe 1; cap.json byCount)', () => {
  type Ending = 'fails' | 'no-ack'
  const HELPER = 'helper-blocked 1.1.0 <token16> os={os} boot={boot}'
  /** One process's try: `arg` asked; a `confirm` redeemed and handed off with a spawn that fails (EPERM) or starts and
   *  never acknowledges (the waits move the service's clock); the box closes at once. The call's answer. */
  async function tryOnce(drive: Drive, arg: Json, ending: Ending): Promise<{ h: Harness; answer: Json }> {
    const clock: { mono: { value: number } | null } = { mono: null }
    const spawns: string[] = []
    const parts: AfterLockParts = {
      ...afterLockParts(spawns),
      delay: async (ms) => void (clock.mono!.value += ms),
      spawn: (file) => {
        spawns.push(file)
        const child = new EventEmitter() as EventEmitter & { pid?: number }
        if (ending === 'fails') process.nextTick(() => child.emit('error', Object.assign(new Error('spawn EPERM'), { code: 'EPERM', syscall: 'spawn' })))
        else {
          child.pid = 7_005
          process.nextTick(() => child.emit('spawn'))
        }
        return child as unknown as SpawnedChild
      }
    }
    const h = startService(drive, { deps: { afterLock: parts } })
    clock.mono = h.mono
    await h.service.status()
    h.mono.value += 1_000
    const answer = (await h.service.handoff(arg)) as unknown as Json
    if (answer.kind !== 'confirm') return { h, answer }
    expect((await h.service.handoff({ action: 'confirm', confirmToken: answer.token as string })).kind).toBe('quitting')
    await h.quits[0]!.afterLock('clean', RUNNING)
    expect(spawns, 'one spawn tried').toHaveLength(1)
    return { h, answer }
  }
  const RESTART_ARG = { action: 'restart', version: '1.1.0' }
  const CONTINUE_ARG = { action: 'continue' }
  async function countOn(drive: Drive): Promise<number> {
    const read = await readLastResultForCount(drive.at('updates'), NODE_STAGING_FS, OS)
    return read.kind === 'lines' ? failedHandoffCount(read.lines, '1.1.0', COMPUTER) : -1
  }
  const helperLines = (drive: Drive): string[] => textLines(drive.at('updates/last-result.txt'))

  it('three failed spawns in a row: three lines, counts 1, 2 and 3; the fourth call is refused by (d) with no line', async () => {
    const drive = makeDrive()
    buildDrive(drive, caseEntries({ id: 'probe-1-fails', drive: { base: 'staged' } } as Case))
    const counts: number[] = []
    for (let n = 1; n <= 3; n++) {
      await tryOnce(drive, RESTART_ARG, 'fails')
      expect(snapshot(drive.at('updates/applying')), `try ${n}: restart removed the folder it made`).toBe('absent')
      counts.push(await countOn(drive))
    }
    expect(counts).toEqual([1, 2, 3])
    expect(helperLines(drive)).toHaveLength(3)
    helperLines(drive).forEach((line) => expect(line).toMatch(shape(fill(HELPER))))
    const h = startService(drive)
    await h.service.status()
    h.mono.value += 1_000
    const b = before(h)
    expectAnswer(await callChannel(h, 'updates:handoff', RESTART_ARG), { answer: 'refused', code: 'UPD-HELPER-BLOCKED', recheck: false }, 'the fourth')
    await expectEnd(h, b, { log: ['r1-app {os} handoff-failed version=1.1.0 class=finish-cap code=UPD-HELPER-BLOCKED'], lastResult: [], shutdown: 'none', after: { rest: 'unchanged' } }, 'the fourth')
  })

  it('a restart, then two continues, none acknowledged: three lines (the markers finish-1 to finish-3 beside them)', async () => {
    const drive = makeDrive()
    buildDrive(drive, caseEntries({ id: 'probe-1-no-ack', drive: { base: 'staged' } } as Case))
    const counts: number[] = []
    for (const arg of [RESTART_ARG, CONTINUE_ARG, CONTINUE_ARG]) {
      await tryOnce(drive, arg, 'no-ack')
      counts.push(await countOn(drive))
    }
    expect(counts).toEqual([1, 2, 3])
    expect(helperLines(drive)).toHaveLength(3)
    expect(readdirSync(drive.at('updates/applying')).filter((n) => n.startsWith('finish-')).sort()).toEqual(['finish-1', 'finish-2', 'finish-3'])
  })

  // cap.json byCount `cnt-continue-at-three`, played end to end: "a failed spawn removed the folder (one line), then a
  // hand-off wrote it again and two acknowledgements were missed (two more lines, two markers): the count is 3 while a
  // marker is still free, and the fourth hand-off is refused; no file is created, no line is appended, nothing shuts down".
  it('cnt-continue-at-three played end to end: a failed restart, a restart and a continue unacknowledged, then the fourth (a continue) refused', async () => {
    const golden = CAP.byCount.cases.find((c) => c.id === 'cnt-continue-at-three')!
    const drive = makeDrive()
    buildDrive(drive, caseEntries({ id: 'probe-1-mixed', drive: { base: 'staged' } } as Case))
    await tryOnce(drive, RESTART_ARG, 'fails')
    expect(snapshot(drive.at('updates/applying'))).toBe('absent')
    await tryOnce(drive, RESTART_ARG, 'no-ack')
    await tryOnce(drive, CONTINUE_ARG, 'no-ack')
    expect(await countOn(drive)).toBe(3)
    expect(readdirSync(drive.at('updates/applying')).filter((n) => n.startsWith('finish-')).sort(), 'a marker still free').toEqual(['finish-1', 'finish-2'])
    const h = startService(drive)
    await h.service.status()
    h.mono.value += 1_000
    const b = before(h)
    expectAnswer(await callChannel(h, 'updates:handoff', CONTINUE_ARG), golden.expect!, golden.id)
    await expectEnd(h, b, golden.expect!, golden.id)
  })

  it('from an existing helper-blocked last line of this computer and boot: a failed spawn appends a second line (count 2)', async () => {
    const drive = makeDrive()
    buildDrive(drive, caseEntries({ id: 'probe-1-from-one', drive: { base: 'staged' }, lines: ['helper-blocked 1.1.0 aaaaaaaaaaaaaaa1 os={os} boot={boot}'] } as Case))
    expect(await countOn(drive)).toBe(1)
    await tryOnce(drive, RESTART_ARG, 'fails')
    expect(await countOn(drive)).toBe(2)
    expect(helperLines(drive)).toHaveLength(2)
  })
})

// Fix round 1 of part A2 (lens B B-1, probe 1; record :1524, owner 2026-12-12 "Call it off"): a session-end, signal or
// `quit` lock of the lifecycle's own while a hand-off is armed (after a redeemed confirm, before the quit's own lock) calls
// it off first, through the real lifecycle (shutdown.ts), handoffQuitFor and the real service: one handoff-aborted line
// written before that lock, nothing written under updates/applying/, the update still staged; a later will-quit hands
// nothing off and exits once.
describe('fix round 1: a session-end, signal or quit lock while a hand-off is armed calls it off first (lens B B-1)', () => {
  type After = 'a will-quit follows' | 'it exits' | 'Electron ends the process'
  const LEGS: Array<[string, (l: AppLifecycleHandlers) => void, After]> = [
    ['the session-end handler (Windows session-end, the macOS shutdown event)', (l) => l.onSessionEnd({ reasons: ['shutdown'] }), 'a will-quit follows'],
    ['the signal handler', (l) => l.onTerminationSignal('SIGTERM'), 'it exits'],
    ['Electron\u{2019}s quit of a lost session', (l) => l.onQuitEvent(), 'Electron ends the process']
  ]
  const ABORTED = 'r1-app {os} handoff-aborted version=1.1.0'
  interface Through {
    h: Harness
    lifecycle: AppLifecycleHandlers
    calls: string[]
    exits: number[]
  }
  /** The staged drive's service, its quit made by handoffQuitFor over the real lifecycle (whose start, app.quit() in
   *  index.ts, is recorded); each lock records how many handoff-aborted lines update.log held when it ran. */
  async function throughTheLifecycle(lock: LockOutcome, teardown: Promise<void> = Promise.resolve()): Promise<Through> {
    const h = await setUp({ id: 'b1', drive: { base: 'staged' } } as Case)
    const calls: string[] = []
    const exits: number[] = []
    const aborted = (): number => textLines(h.drive.at('updates/update.log')).filter((l) => l.includes(' handoff-aborted ')).length
    const lifecycle = createAppLifecycleHandlers({
      performShutdown: async (tell) => {
        calls.push('teardown')
        await teardown
        tell?.('clean')
      },
      emergencyLock: () => {
        calls.push(`lock (${aborted()} handoff-aborted before it)`)
        return lock
      },
      exit: (code) => {
        calls.push('exit')
        exits.push(code)
      },
      createWindow: () => undefined,
      mainWindowCount: () => 0,
      platform: OS,
      quit: () => undefined,
      killSidecarChildren: () => undefined,
      log: { error: () => undefined, info: () => undefined }
    })
    h.service.setHandoffQuit(handoffQuitFor(() => lifecycle, () => void calls.push('quit started')))
    return { h, lifecycle, calls, exits }
  }
  /** A restart's token redeemed: the hand-off armed in the service and held by the lifecycle, the quit started. */
  async function confirmIn(t: Through): Promise<void> {
    const minted = (await t.h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { kind: string; token: string }
    expect(minted.kind).toBe('confirm')
    expect((await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    expect(t.calls).toEqual(['quit started'])
  }
  /** What the call-off leaves: one handoff-aborted line, nothing else written, nothing handed off, nothing armed. */
  async function expectCalledOff(t: Through, b: Before, label: string): Promise<void> {
    await expectEnd(t.h, b, { log: [ABORTED], lastResult: [], after: { paths: { 'updates/applying': { absent: true } }, rest: 'unchanged' } }, label)
    expect(t.h.spawns, `${label}: nothing handed off`).toEqual([])
    expect((await t.h.service.status()).handoff, `${label}: nothing armed`).toBeNull()
  }

  for (const [name, act, after] of LEGS)
    for (const lock of ['clean', 'working_copy_lost', 'failed'] as const)
      it(`${name}, its lock answering ${lock}: called off first (one handoff-aborted line before the lock), nothing under updates/applying/, then ${after === 'a will-quit follows' ? 'the will-quit hands nothing off and exits once' : after === 'it exits' ? 'one exit (a will-quit after it adds nothing)' : 'no exit of its own'}`, async () => {
        const t = await throughTheLifecycle(lock)
        await confirmIn(t)
        const b = before(t.h)
        act(t.lifecycle)
        expect(t.calls[1], 'the lock ran after the call-off').toBe('lock (1 handoff-aborted before it)')
        if (after !== 'Electron ends the process') {
          t.lifecycle.onWillQuit({ preventDefault: () => undefined })
          await until(() => t.exits.length > 0, 'the exit')
          await new Promise<void>((resolve) => setImmediate(resolve))
        }
        await expectCalledOff(t, b, `${name} ${lock}`)
        expect(t.calls.filter((c) => c === 'teardown'), 'no teardown: the session-end lock was the lock').toEqual([])
        expect(t.exits).toEqual(after === 'Electron ends the process' ? [] : [0])
      })

  // The lockAgain legs (rulings Q4's order, then an end event before the will-quit): a session end the app survived (its
  // unlock screen), the confirm from there, then a second session end or a signal; and Electron's quit in the middle of
  // the quit's own teardown (its lock is the `quit` leg's, the teardown never reaches its own).
  it.each<[string, (l: AppLifecycleHandlers) => void]>([
    ['a second session end', (l) => l.onSessionEnd({ reasons: ['shutdown'] })],
    ['a signal', (l) => l.onTerminationSignal('SIGTERM')]
  ])('after a session-end lock the app survived and a confirm from its unlock screen, %s locks again: called off first, then one exit and no hand-off', async (_label, act) => {
    const t = await throughTheLifecycle('clean')
    t.lifecycle.onSessionEnd({ reasons: ['logoff'] })
    t.calls.length = 0
    await confirmIn(t)
    const b = before(t.h)
    act(t.lifecycle)
    expect(t.calls[1], 'the lock ran after the call-off').toBe('lock (1 handoff-aborted before it)')
    t.lifecycle.onWillQuit({ preventDefault: () => undefined })
    await until(() => t.exits.length > 0, 'the exit')
    await new Promise<void>((resolve) => setImmediate(resolve))
    await expectCalledOff(t, b, _label)
    expect(t.exits).toEqual([0])
  })

  it('Electron\u{2019}s quit in the middle of the quit\u{2019}s own teardown: called off before its lock, then the teardown\u{2019}s end exits once with no hand-off', async () => {
    let release = (): void => undefined
    const t = await throughTheLifecycle('clean', new Promise<void>((resolve) => (release = resolve)))
    await confirmIn(t)
    const b = before(t.h)
    t.lifecycle.onWillQuit({ preventDefault: () => undefined })
    expect(t.calls).toEqual(['quit started', 'teardown'])
    t.lifecycle.onQuitEvent()
    expect(t.calls[2], 'the lock ran after the call-off').toBe('lock (1 handoff-aborted before it)')
    release()
    await until(() => t.exits.length > 0, 'the exit')
    await new Promise<void>((resolve) => setImmediate(resolve))
    await expectCalledOff(t, b, 'mid-teardown')
    expect(t.exits).toEqual([0])
  })
})

// ---- T7.1 part B: #935's question, #888's save and the quit after `confirm`, through the window's guard (record §5.4
// "`busy` and the token": "Main's questions at `confirm`", the quit after `confirm`; "Order before the lock")

/** A document task as the manager lists it (`listActiveDocTasks()`), its id made of its kind and state. */
function docTask(kind: DocTaskStatus['kind'], state: DocTaskStatus['state'] = 'running'): DocTaskStatus {
  return { jobId: `${kind}-${state}`, kind, documentIds: ['doc'], state, progress: { stepsDone: 0, stepsTotal: 0 } }
}

/** One dialog main showed: its title and buttons, as keys (the guard's `t` is the identity here). */
interface Shown {
  title: string
  buttons: string[]
}
const UPDATE_935: Shown = { title: 'main.dialog.taskRunning.title', buttons: ['updates.restart.taskRunning.wait', 'updates.restart.taskRunning.proceed'] }
const UPDATE_888: Shown = { title: 'main.dialog.unsavedReview.title', buttons: ['main.dialog.unsavedReview.tryAgain', 'updates.restart.unsaved.cancel', 'updates.restart.unsaved.proceed'] }
const CLOSE_888: Shown = { title: 'main.dialog.unsavedReview.title', buttons: ['main.dialog.unsavedReview.tryAgain', 'main.dialog.unsavedReview.keepOpen', 'main.dialog.unsavedReview.closeAnyway'] }
const QUIET = { info: (): void => undefined, warn: (): void => undefined }
const ABORTED_LINE = 'r1-app {os} handoff-aborted version=1.1.0'

interface WindowSideOptions {
  /** The manager's running and waiting document tasks at the start (a row may add more later). */
  tasks?: DocTaskStatus[]
  /** The window's answer to each save request, in order (`unsaved`); saved once they are spent. */
  unsaved?: boolean[]
  /** The dialog's answers, in order; its cancel button once they are spent. */
  responses?: number[]
}
interface WindowSide {
  guard: CloseGuard
  /** What index.ts sets on the service: handoffQuestionsFor over the current window's guard. */
  questions: HandoffQuestions
  /** The guard as index.ts finds it at a call: none once the window is closed. */
  current(): CloseGuard | null
  app: EventEmitter & { quit(): void }
  shown: Shown[]
  /** The document-task queue's hold and release, in order. */
  queue: string[]
  /** The app's quits and the window's closes (and, in `composed`, the lifecycle's teardown and exit), in order. */
  calls: string[]
  tasks: DocTaskStatus[]
  window: { open: boolean }
  /** One `close` event of the window (the X; the red button on macOS): true when the guard let it through. */
  close(): boolean
}

/**
 * The main window's side as index.ts composes it: its close guard (close-guard.ts's createMainWindowCloseGuard over a
 * fake window, ipcMain and dialog; the window answers each save request a turn later), the questions handoffQuestionsFor
 * asks through it, and an app whose quit fires before-quit and closes the window; when no window is open or its close
 * goes through, the lifecycle's will-quit follows, as Electron's quit does.
 */
function windowSide(o: WindowSideOptions = {}, lifecycle: () => AppLifecycleHandlers | null = () => null): WindowSide {
  const shown: Shown[] = []
  const queue: string[] = []
  const calls: string[] = []
  const tasks = [...(o.tasks ?? [])]
  const unsaved = [...(o.unsaved ?? [])]
  const responses = [...(o.responses ?? [])]
  const window = { open: true }
  const ipc = new EventEmitter()
  const webContents = Object.assign(new EventEmitter(), {
    send: (_channel: string, requestId: unknown) => {
      const answer = unsaved.shift() ?? false
      setImmediate(() => ipc.emit(IPC.saveBeforeCloseDone, { sender: webContents }, { requestId, unsaved: answer }))
    },
    isDestroyed: () => false,
    isCrashed: () => false,
    isLoading: () => false
  })
  let guard: CloseGuard | null = null
  const closeWindow = (): boolean => {
    let held = false
    guard!.onClose({ preventDefault: () => (held = true) })
    calls.push(held ? 'close:held' : 'close:through')
    if (!held) window.open = false
    return !held
  }
  const app = Object.assign(new EventEmitter(), {
    quit: (): void => {
      calls.push('app.quit')
      app.emit('before-quit')
      if (!window.open || closeWindow()) lifecycle()?.onWillQuit({ preventDefault: () => undefined })
    }
  })
  const made = createMainWindowCloseGuard({
    window: { webContents, isDestroyed: () => !window.open, isMinimized: () => false, restore: () => undefined, show: () => undefined, focus: () => undefined, close: () => void closeWindow() },
    app,
    ipc,
    dialog: {
      showMessageBox: async (a: unknown, b?: MessageBoxOptions) => {
        const options = (b ?? a) as MessageBoxOptions
        shown.push({ title: String(options.title), buttons: [...(options.buttons ?? [])] })
        return { response: responses.shift() ?? options.cancelId ?? 0, checkboxChecked: false }
      }
    } as unknown as Parameters<typeof createMainWindowCloseGuard>[0]['dialog'],
    t: (key) => key,
    quitRequests: trackQuitRequests(app),
    isShuttingDown: () => lifecycle()?.isShuttingDown() ?? false,
    platform: OS,
    listActiveDocTasks: () => tasks,
    holdWork: () => void queue.push('hold'),
    releaseWork: () => void queue.push('release'),
    log: QUIET
  })
  guard = made
  const current = (): CloseGuard | null => (window.open ? made : null)
  const questions = handoffQuestionsFor({ guard: current, listActiveDocTasks: () => tasks, log: QUIET })
  return { guard: made, questions, current, app, shown, queue, calls, tasks, window, close: closeWindow }
}

interface Composed extends WindowSide {
  h: Harness
  lifecycle: AppLifecycleHandlers
  exits: number[]
}

/** The staged drive's service (or `base`'s: `applying` for a drive that continues) with part B set as index.ts sets it:
 *  the window side's questions, and the quit handoffQuitFor hands the real lifecycle (shutdown.ts), started by
 *  guardFirstQuit; the lifecycle's teardown answers `clean`, and its exit is recorded. */
async function composed(o: WindowSideOptions & { base?: string } = {}): Promise<Composed> {
  const h = await setUp({ id: 'part-b', drive: { base: o.base ?? 'staged' } } as Case)
  const exits: number[] = []
  let lifecycle: AppLifecycleHandlers | null = null
  const side = windowSide(o, () => lifecycle)
  const made = createAppLifecycleHandlers({
    performShutdown: async (tell) => {
      side.calls.push('teardown')
      tell?.('clean')
    },
    emergencyLock: () => {
      side.calls.push('lock')
      return 'clean'
    },
    exit: (code) => {
      side.calls.push('exit')
      exits.push(code)
    },
    createWindow: () => undefined,
    mainWindowCount: () => (side.window.open ? 1 : 0),
    platform: OS,
    quit: () => undefined,
    killSidecarChildren: () => undefined,
    log: { error: () => undefined, info: () => undefined }
  })
  lifecycle = made
  h.service.setHandoffQuestions(side.questions)
  h.service.setHandoffQuit(handoffQuitFor(() => made, guardFirstQuit({ guard: side.current, quit: () => side.app.quit() })))
  return { ...side, h, lifecycle: made, exits }
}

/** token.json busy-quit-cancelled-before-the-lock: a `confirm` redeemed a live token (nothing to ask, the window saved at
 *  the question); the quit's own save fails (the window could not save) and the user keeps the window (the close's Keep
 *  open). The golden's end and its `then` call; then (lens B, brief-notes part B) a later plain quit, the window saved,
 *  hands nothing off and exits once. */
async function quitCancelledBeforeTheLock(c: Case): Promise<void> {
  const t = await composed({ unsaved: [false, true], responses: [1] })
  const minted = (await t.h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as Json
  expect(minted.kind).toBe('confirm')
  const b = before(t.h)
  expect((await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
  await until(() => t.queue.includes('release'), 'the Keep open')
  expect(t.shown, `${c.id}: the quit\u{2019}s save asks with the close\u{2019}s own labels`).toEqual([CLOSE_888])
  expect(t.calls, `${c.id}: the quit held at the window`).toEqual(['app.quit', 'close:held'])
  const e = c.expect!
  await expectEnd(t.h, b, e, c.id)
  const then = e.then as unknown as { call: { channel: string; arg?: unknown }; answer: string }
  expect((await callChannel(t.h, then.call.channel, then.call.arg)).kind, `${c.id}: then`).toBe(then.answer)
  t.app.quit()
  await until(() => t.exits.length > 0, 'the exit')
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(t.calls).toEqual(['app.quit', 'close:held', 'app.quit', 'close:held', 'app.quit', 'close:through', 'teardown', 'exit'])
  expect(t.h.spawns, `${c.id}: nothing handed off`).toEqual([])
  expect(t.exits).toEqual([0])
  expect(textLines(t.h.drive.at('updates/update.log')).filter((l) => l.includes(' handoff-aborted ')), `${c.id}: one call-off line`).toHaveLength(1)
}

describe('part B: #935\u{2019}s question, #888\u{2019}s save and the quit after confirm through the window\u{2019}s guard', () => {
  // The order goldens of the two questions, asked by the real guard over the case's words (order.json `given`): the
  // update's labels, the answers the record names, the queue never held.
  const GIVEN: Record<string, WindowSideOptions & { shown: Shown[] }> = {
    'ord-restart-all-checks-pass': { shown: [] },
    'ord-restart-question-935-let-it-finish': { tasks: [docTask('ocr')], responses: [0], shown: [UPDATE_935] },
    'ord-restart-question-935-go-on': { tasks: [docTask('translation', 'queued')], responses: [1], shown: [UPDATE_935] },
    'ord-restart-save-888-cancel-the-update': { unsaved: [true], responses: [1], shown: [UPDATE_888] }
  }
  for (const [id, given] of Object.entries(GIVEN))
    it(`${id}, asked through the window\u{2019}s guard`, async () => {
      const side = windowSide(given)
      await runCase(ORDER.cases.find((x) => x.id === id)!, { questions: side.questions })
      expect(side.shown).toEqual(given.shown)
      expect(side.queue, 'the queue is not held').toEqual([])
      expect(side.calls, 'no close, no quit').toEqual([])
    })

  it('Update anyway, then confirm: the text recognition the question named runs on, the quit starts; its close asks no question of its own, holds the queue, saves, and the hand-off runs after the lock', async () => {
    const t = await composed({ tasks: [docTask('ocr')], responses: [1] })
    const minted = (await t.h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as Json
    expect(minted.kind).toBe('confirm')
    expect((await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    await until(() => t.exits.length > 0, 'the exit')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(t.shown, 'one question: the call\u{2019}s').toEqual([UPDATE_935])
    expect(t.queue).toEqual(['hold'])
    expect(t.calls).toEqual(['app.quit', 'close:held', 'app.quit', 'close:through', 'teardown', 'exit'])
    expect(t.h.spawns, 'handed off').toHaveLength(1)
    expect(t.exits).toEqual([0])
    expect(textLines(t.h.drive.at('updates/update.log')).filter((l) => l.includes(' handoff-aborted ')), 'no call-off').toEqual([])
  })

  // Lens B minor 1: the tasks agreed to travel with a token a `continue` call minted too.
  it('Continue the update with a text recognition running: Update anyway, then confirm: quitting, and the hand-off runs after the lock', async () => {
    const t = await composed({ base: 'applying', tasks: [docTask('ocr')], responses: [1] })
    const minted = (await t.h.service.handoff({ action: 'continue' })) as unknown as Json
    expect(minted.kind).toBe('confirm')
    expect(t.shown).toEqual([UPDATE_935])
    expect((await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    await until(() => t.exits.length > 0, 'the exit')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(t.calls).toEqual(['app.quit', 'close:held', 'app.quit', 'close:through', 'teardown', 'exit'])
    expect(t.h.spawns, 'handed off').toHaveLength(1)
    expect(t.exits).toEqual([0])
  })

  // Lens B minor 2, through the real lifecycle: a plain close already saving when `confirm` starts the update's quit.
  it('a plain close already saving when confirm starts the quit: that save decides; its Keep open calls the hand-off off, and a later plain quit hands nothing off', async () => {
    const t = await composed({ unsaved: [false, true], responses: [1] })
    const minted = (await t.h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as Json
    expect(minted.kind).toBe('confirm')
    expect(t.close(), 'the X (the red button on macOS): the guard saves').toBe(false)
    expect((await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    await until(() => t.queue.includes('release'), 'the Keep open')
    expect(t.shown, 'the close\u{2019}s own words').toEqual([CLOSE_888])
    expect(t.calls).toEqual(['close:held', 'app.quit', 'close:held'])
    expect(t.queue, 'a close that quits holds the queue; macOS\u{2019}s red button does not').toEqual(OS === 'darwin' ? ['release'] : ['hold', 'release'])
    expect(textLines(t.h.drive.at('updates/update.log')).filter((l) => l.includes(' handoff-aborted ')), 'one call-off line').toHaveLength(1)
    t.app.quit()
    await until(() => t.exits.length > 0, 'the exit')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(t.calls.slice(3)).toEqual(['app.quit', 'close:held', 'app.quit', 'close:through', 'teardown', 'exit'])
    expect(t.h.spawns, 'nothing handed off').toEqual([])
    expect(t.exits).toEqual([0])
  })

  it('Update anyway, then a translation queued before confirm: the token is spent, expired, no line, no quit', async () => {
    const t = await composed({ tasks: [docTask('ocr')], responses: [1] })
    const minted = (await t.h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as Json
    expect(minted.kind).toBe('confirm')
    t.tasks.push(docTask('translation', 'queued'))
    const b = before(t.h)
    expect((await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('expired')
    await expectEnd(t.h, b, { log: [], lastResult: [], after: { rest: 'unchanged' } }, 'queued since')
    expect((await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind, 'spent').toBe('expired')
    expect(t.calls).toEqual([])
  })

  it('no window open at the quit: straight to the app\u{2019}s quit, no save asked, and the hand-off runs after the lock', async () => {
    const t = await composed()
    const minted = (await t.h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as Json
    expect(minted.kind).toBe('confirm')
    t.window.open = false
    expect((await t.h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('quitting')
    await until(() => t.exits.length > 0, 'the exit')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(t.calls).toEqual(['app.quit', 'teardown', 'exit'])
    expect(t.h.spawns).toHaveLength(1)
  })

  it('no window to ask (none open): restart aborts with its one line and changes nothing else', async () => {
    const t = await composed({ tasks: [docTask('ocr')] })
    t.window.open = false
    const b = before(t.h)
    expect((await t.h.service.handoff({ action: 'restart', version: '1.1.0' })).kind).toBe('aborted')
    await expectEnd(t.h, b, { log: [ABORTED_LINE], lastResult: [], after: { rest: 'unchanged' }, status: { handoff: null } }, 'no window')
    expect(t.shown).toEqual([])
  })

  // No stand-in is left: a service handed no questions cannot ask, so no `confirm` is minted (A1's rule: a question that
  // cannot be asked aborts).
  it('a service handed no questions: restart aborts with its one line, no token', async () => {
    const drive = makeDrive()
    buildDrive(drive, entriesOf('staged'))
    const h = startService(drive, { questions: null })
    const b = before(h)
    expect((await h.service.handoff({ action: 'restart', version: '1.1.0' })).kind).toBe('aborted')
    await expectEnd(h, b, { log: [ABORTED_LINE], lastResult: [], after: { rest: 'unchanged' } }, 'no questions')
  })

  // The re-test cannot be made with no questions to make it with: the token is spent and nothing is handed off.
  it('questions taken away after the token: confirm answers expired, no quit, no line', async () => {
    const drive = makeDrive()
    buildDrive(drive, entriesOf('staged'))
    const h = startService(drive)
    const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as Json
    expect(minted.kind).toBe('confirm')
    h.service.setHandoffQuestions(null)
    const b = before(h)
    expect((await h.service.handoff({ action: 'confirm', confirmToken: minted.token })).kind).toBe('expired')
    await expectEnd(h, b, { log: [], lastResult: [], after: { rest: 'unchanged' } }, 'no questions at confirm')
    expect(h.quits).toEqual([])
  })
})
