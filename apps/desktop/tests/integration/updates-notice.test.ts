import { afterEach, describe, expect, it, vi } from 'vitest'

// The notice channel `updates:notice` and `update_rolled_back` (app-update T7.9 part A; F-14's seventh channel, F-20's
// dismissal; record docs/app-updates.md §5.7 "The notice channel", "When a shown notice is logged", "`UPD-UPDATED`",
// "`updates:status`'s PR-7b fields"; §5.3 `last-result.seen`; §5.4 "The hand-off's `update.log` events" (`notice`);
// §8.6 `update_rolled_back`): the update service of this process over a scratch drive and node:fs, driven through its
// `notice` and `status` methods (the registrar's own rows are updates-ipc.test.ts's). The goldens are the oracle:
// tests/fixtures/updates/notices/channel.json (`arguments` 10, `shown` 15, `closed` 13, `audit` 9) and codes.json
// (`channelCodes`, `codes`), written from the record before the channel existed; the rows beside them hold the rulings
// the goldens leave open (T7.9 rulings Q9 (c), (d), (e)) and what the record asks of the write itself.
//
// What a case says in words (a `given`, an earlier start, a fault) is the drive or the deps handed to the service, or the
// one seam below: `node:fs`, mocked as itself, with the calls on a descriptor of `updates/last-result.seen` opened for
// writing recorded, and a row's fault, short write or swap caused there or at an lstat of that name (the writer opens
// that file as update.log is, by node:fs; its reads go through the staging calls the service is handed). Nothing is a
// seam of the service's own. A case whose host
// is another system is counted and skipped here (`SKIPPED_HERE`); `nt-shown-mac-cache-copy` runs on every system, its
// darwin host handed to the service as its platform, since nothing on its path reads the system and nothing is written.
const seenIo = vi.hoisted(() => ({
  /** Each call on a write descriptor of `updates/last-result.seen`, in order: `open`, `ftruncate <len>`, `write`, `fsync`,
   *  `close`. */
  calls: [] as string[],
  /** The flags of each write open of it. */
  flags: [] as number[],
  /** A row's failure for one of those calls, or null. */
  fail: null as ((call: string) => Error | null) | null,
  /** Run right before a write open of it (a name swapped between the writer's lstat and its open). */
  beforeOpen: null as (() => void) | null,
  /** Run right after a write open of it (a name swapped between the open and the writer's second lstat). */
  afterOpen: null as (() => void) | null,
  /** A row's failure for an lstat of it (the writer's, the reads go through the staging calls), or null. */
  lstatFail: null as (() => Error | null) | null,
  /** A row's short write: the number of bytes a write on its descriptor writes, or null for all of them. */
  shortWrite: null as number | null
}))
vi.mock('node:fs', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:fs')>()
  const fds = new Set<number>()
  const isSeen = (path: unknown): boolean => typeof path === 'string' && path.endsWith('last-result.seen')
  const writes = (flags: unknown): boolean => (typeof flags === 'number' ? (flags & 3) !== 0 : typeof flags === 'string' && /[wa+]/.test(flags))
  const check = (call: string): void => {
    const error = seenIo.fail?.(call)
    if (error) throw error
  }
  const openSync = (path: unknown, flags?: unknown, mode?: unknown): number => {
    if (!isSeen(path) || !writes(flags)) return orig.openSync(path as string, flags as number, mode as number)
    seenIo.calls.push('open')
    seenIo.flags.push(flags as number)
    seenIo.beforeOpen?.()
    check('open')
    const fd = orig.openSync(path as string, flags as number, mode as number)
    fds.add(fd)
    seenIo.afterOpen?.()
    return fd
  }
  const lstatSync = (path: unknown, ...rest: unknown[]): unknown => {
    const error = isSeen(path) ? (seenIo.lstatFail?.() ?? null) : null
    if (error) throw error
    return (orig.lstatSync as (...args: unknown[]) => unknown)(path, ...rest)
  }
  const ftruncateSync = (fd: number, len?: number | null): void => {
    if (fds.has(fd)) {
      seenIo.calls.push(`ftruncate ${len ?? 0}`)
      check('ftruncate')
    }
    orig.ftruncateSync(fd, len ?? undefined)
  }
  const writeSync = (fd: number, ...rest: unknown[]): number => {
    if (fds.has(fd)) {
      seenIo.calls.push('write')
      check('write')
      if (seenIo.shortWrite !== null) return (orig.writeSync as (...args: unknown[]) => number)(fd, rest[0], rest[1], seenIo.shortWrite, rest[3])
    }
    return (orig.writeSync as (...args: unknown[]) => number)(fd, ...rest)
  }
  const fsyncSync = (fd: number): void => {
    if (fds.has(fd)) {
      seenIo.calls.push('fsync')
      check('fsync')
    }
    orig.fsyncSync(fd)
  }
  const closeSync = (fd: number): void => {
    if (fds.has(fd)) {
      seenIo.calls.push('close')
      fds.delete(fd)
    }
    orig.closeSync(fd)
  }
  const wrapped = { openSync, lstatSync, ftruncateSync, writeSync, fsyncSync, closeSync }
  return { ...orig, ...wrapped, default: { ...orig, ...wrapped } }
})

import { createHash } from 'node:crypto'
import { appendFileSync, constants, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { readUpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps } from '../../src/main/services/updates/drive-release'
import { createStep1, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO } from '../../src/main/services/updates/handoff'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import {
  createUpdateService,
  NODE_BUNDLE_FS,
  NODE_START_FS,
  type UpdateAuditEvent,
  type UpdateService,
  type UpdateServiceDeps
} from '../../src/main/services/updates/service'
import { NODE_STAGING_FS, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import { tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners } from '../helpers/update-bundles'
import { keySet, semver } from '../helpers/update-inputs'

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const read = <T = Json>(path: string): T => JSON.parse(readFileSync(join(FIXTURES, path), 'utf8')) as T
const BASES = read<{ members: string[]; bases: Record<string, { extends?: string; entries: Json }> }>('handoff/bases.json')

interface Call {
  channel?: string
  arg?: unknown
  given?: string
  answer?: string
  log?: string[]
  seen?: string
  expect?: { status?: Json }
}
interface Fault {
  op: string
  path: string
  code: string
  syscall: string
}
interface Case {
  id: string
  why?: string
  host?: { os?: Os | Os[]; prepared?: boolean; workspace?: string }
  drive?: { base: string; set?: Json }
  given?: string
  faults?: Fault[]
  calls?: Call[]
  after?: { paths?: Record<string, Json>; rest?: string }
  then?: { event: { start: boolean }; status: Json }
  never?: string[]
  arg?: unknown
  argWords?: string
}
interface AuditCase {
  id: string
  host: { workspace: 'unlocked' | 'locked' }
  outcome: string
  line: string
  given?: string
  faults?: Fault[]
  expect: { audit: Array<{ type: string; metadata: Json }>; when?: string }
}
const CHANNEL = read<{
  channel: { ipcKey: string; channel: string; preload: string; method: string; events: string[]; answers: string[] }
  arguments: { vectors: Case[] }
  shown: { sequences: Case[] }
  closed: { sequences: Case[] }
  audit: { type: string; labelKey: string; message: string; cases: AuditCase[] }
}>('notices/channel.json')
const CODES = read<{
  codes: { rows: Array<{ code: string; notice: string | null; again?: string; only?: string; params?: string[] }> }
  channelCodes: { list: string[]; mainCannotCheck: string[] }
}>('notices/codes.json')

const SIGNERS = makeBundleSigners()
const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
const OS = process.platform as Os
const OTHER_OS: Record<Os, Os> = { win32: 'linux', darwin: 'win32', linux: 'darwin' }
const PIDS = { own: 41_001, parent: 41_000, dead: 41_999 }
const BOOT = 1_764_000_000
const COMPUTER = { os: OS, boot: BOOT }
const NOW = Date.parse('2026-12-11T10:00:00Z')
/** The monotonic clock every service here is handed: still unless a row moves it past the 250 ms of status's reads. */
const MONO = { value: 1_000 }

/** Whether this host makes a symbolic link to a file (Windows: only with the right, or in Developer Mode): A1's probe
 *  (updates-step1.test.ts). */
const FILE_LINKS = ((): boolean => {
  if (process.platform !== 'win32') return true
  const dir = tempRoot('updates-notice-link-probe')
  try {
    writeFileSync(join(dir, 'f'), '')
    symlinkSync(join(dir, 'f'), join(dir, 'l'), 'file')
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})()

afterEach(() => {
  seenIo.calls = []
  seenIo.flags = []
  seenIo.fail = null
  seenIo.beforeOpen = null
  seenIo.afterOpen = null
  seenIo.lstatFail = null
  seenIo.shortWrite = null
  MONO.value = 1_000
})

// ---- the drive (the shared schema's words), the builder of updates-handoff.test.ts cut to what these cases use (no
// shared helper: T7.1 rulings Q15)

const fill = (text: string): string =>
  text
    .replaceAll('{other.os}', OTHER_OS[OS])
    .replaceAll('{os}', OS)
    .replaceAll('{pid.dead}', String(PIDS.dead))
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

/** `updates/staging/<version>/` as release 1's import leaves it, its envelope signed by the key the build embeds. */
function stagedUpdate(dir: string, version: string): void {
  mkdirSync(join(dir, 'files'), { recursive: true })
  const files = BASES.members.map((raw) => {
    const name = raw.replace('1.1.0', version)
    const bytes = memberBytes(name)
    writeFileSync(join(dir, 'files', name), bytes)
    const group = groupOf(name)
    return { name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...(group === undefined ? {} : { group }) }
  })
  const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', files }
  writeFileSync(join(dir, 'hilbertraum-release.dsse.json'), envelopeBytes(Buffer.from(JSON.stringify(payload)), { sign: 'test' }, SIGNERS))
  writeFileSync(join(dir, 'staged.json'), JSON.stringify({ format: 1, version, files }))
  writeFileSync(join(dir, 'staged.txt'), files.map((f) => `${f.size} ${f.name}\n`).join(''))
}

interface Drive {
  root: string
  outside: string
  at(rel: string): string
}
function makeDrive(): Drive {
  const dir = tempRoot('updates-notice')
  const root = join(dir, 'drive')
  const outside = join(dir, 'outside')
  mkdirSync(root)
  mkdirSync(outside)
  return { root, outside, at: (rel) => join(root, ...rel.split('/')) }
}

/** The bytes of the file a link planted on the drive points to, outside the drive (schema: `outside: true`). */
const TARGET_BYTES = "the link's target\n"

function writeEntry(drive: Drive, rawPath: string, spec: Json): void {
  const path = drive.at(fill(rawPath))
  mkdirSync(dirname(path), { recursive: true })
  if (typeof spec.text === 'string') writeFileSync(path, Buffer.from(fill(spec.text), 'latin1'))
  else if (Array.isArray(spec.lines)) {
    const eol = spec.eol === 'crlf' ? '\r\n' : '\n'
    writeFileSync(path, Buffer.from((spec.lines as string[]).map((l) => fill(l) + eol).join(''), 'latin1'))
  } else if (spec.empty === true) writeFileSync(path, '')
  else if (typeof spec.file === 'string') writeFileSync(path, Buffer.from(`file ${spec.file}\n`, 'latin1'))
  else if (typeof spec.script === 'string') writeFileSync(path, memberBytes(spec.script))
  else if (typeof spec.link === 'string' && spec.outside === true) {
    // A link to a file outside the drive (here only `updates/last-result.seen`'s).
    const target = join(drive.outside, spec.link)
    writeFileSync(target, TARGET_BYTES)
    symlinkSync(target, path, 'file')
  } else if (typeof spec.stagedUpdate === 'object' && spec.stagedUpdate !== null) stagedUpdate(path, (spec.stagedUpdate as { version: string }).version)
  else throw new Error(`an entry this harness does not build: ${JSON.stringify(spec)}`)
}

function buildDrive(drive: Drive, entries: Map<string, Json | null>): void {
  for (const [path, spec] of [...entries].sort(([a], [b]) => a.localeCompare(b))) if (spec !== null) writeEntry(drive, path, spec)
}

/** A tree as lstat sees it, never through a link, flattened to `path -> kind and hash`. */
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
function flat(path: string, prefix = '', out = new Map<string, string>()): Map<string, string> {
  const s = snapshot(path) as { dir?: Array<[string, unknown]> } | string
  if (typeof s === 'object' && s !== null && Array.isArray(s.dir)) {
    out.set(prefix, 'dir')
    for (const [name] of s.dir) flat(join(path, name), prefix === '' ? name : `${prefix}/${name}`, out)
  } else out.set(prefix, JSON.stringify(s))
  return out
}
const logLines = (drive: Drive): string[] => {
  try {
    return readFileSync(drive.at('updates/update.log'), 'latin1').split('\n').filter((l) => l !== '')
  } catch {
    return []
  }
}
const seenBytes = (drive: Drive): string | null => (existsSync(drive.at('updates/last-result.seen')) ? readFileSync(drive.at('updates/last-result.seen'), 'latin1') : null)

// ---- the service on the drive

const failure = (code: string, syscall: string): Error => Object.assign(new Error(`injected ${code}`), { code, syscall })

interface Options {
  /** The service's system (default this host's) and whether the root is a prepared drive. */
  platform?: Os
  prepared?: boolean
  /** The older-than-drive check's answer (T7.9 part B's seam; rulings Q9 (d)). */
  older?: { version: string } | null
  /** The drive's own app (the start confirmation runs only for it). */
  driveApp?: boolean
  /** A staging call that fails: (call, drive-relative path) to an error, or null. */
  fail?: (call: string, rel: string) => Error | null
  /** The appender, in place of the real one. */
  appendLog?: UpdateServiceDeps['appendLog']
  /** Whether the workspace admits work (the audit hook writes, or drops: audit-hook.ts's answer). */
  admits?: { value: boolean }
  /** Reads in place of the real ones (a handed read that throws). */
  reads?: Partial<UpdateServiceDeps['reads']>
}
interface Harness {
  drive: Drive
  service: UpdateService
  heard: UpdateAuditEvent[]
  admits: { value: boolean }
}

function stagingFs(drive: Drive, o: Options): StagingFileSystem {
  const real = NODE_STAGING_FS
  const check = (call: string, path: string): void => {
    const error = o.fail?.(call, relative(drive.root, path).split(sep).join('/'))
    if (error) throw error
  }
  return {
    ...real,
    lstat: async (p) => (check('lstat', p), real.lstat(p)),
    readdir: async (p) => (check('readdir', p), real.readdir(p)),
    open: async (p, flags) => (check('open', p), real.open(p, flags))
  }
}

function startService(drive: Drive, o: Options = {}): Harness {
  const platform = o.platform ?? OS
  const driveApp = o.driveApp !== false
  const step1 = createStep1({
    platform,
    computer: () => COMPUTER,
    pids: { own: PIDS.own, parent: PIDS.parent },
    driveApp: () => driveApp,
    signal: () => 'dead',
    delay: async () => undefined,
    sync: NODE_APPLYING_SYNC_IO,
    io: NODE_APPLYING_IO
  })
  const heard: UpdateAuditEvent[] = []
  const admits = o.admits ?? { value: true }
  const service = createUpdateService({
    paths: { rootPath: drive.root, configPath: drive.at('config'), isPreparedDrive: o.prepared !== false },
    keys: KEYS,
    runningVersion: semver('1.0.0'),
    host: { platform, osVersion: () => null, glibc: () => (platform === 'linux' ? '2.39' : null), uiLanguage: () => 'en' },
    clock: { now: () => NOW, monotonic: () => MONO.value },
    reads: { policy: readUpdatePolicy, driveRelease: readDriveRelease, rootApps, kitSupport: readKitSupport, buildDate: () => null, ...o.reads },
    chooseFile: async () => null,
    appendLog: o.appendLog ?? appendUpdateLogLine,
    fs: { bundle: NODE_BUNDLE_FS, staging: stagingFs(drive, o), start: NODE_START_FS },
    startHook: step1,
    handoff: { step1, olderThanDrive: () => o.older ?? null, driveApp: () => driveApp, syncedFolder: async () => false, computer: () => COMPUTER }
  })
  service.setAuditHook((event) => (admits.value ? (heard.push(event), 'written') : 'dropped'))
  return { drive, service, heard, admits }
}

/** A path below a staged update (`updates/staging/<v>/...`): the staged update is built whole, so such a `set` entry is
 *  applied after the build, as updates-handoff.test.ts's harness does (removed, then written unless it is null). */
const belowStaged = (path: string): boolean => path.startsWith('updates/staging/') && path.split('/').length >= 4

/** A drive of `base` with `set` and these last-result.txt lines (LF-framed). */
function driveOf(base: string, set: Json = {}, lines: string[] = []): Drive {
  const drive = makeDrive()
  const entries = entriesOf(base)
  const below: Array<[string, Json | null]> = []
  for (const [raw, value] of Object.entries(set)) {
    const path = fill(raw)
    if (belowStaged(path)) below.push([path, value as Json | null])
    else setPath(entries, path, value as Json | null)
  }
  if (lines.length > 0) entries.set('updates/last-result.txt', { text: lines.map((l) => `\n${l}\n`).join('') })
  buildDrive(drive, entries)
  for (const [path, value] of below) {
    rmSync(drive.at(path), { recursive: true, force: true })
    if (value !== null) writeEntry(drive, path, value)
  }
  return drive
}

// ---- the cases' words

/** The cases a `given` or a host shapes before the start, by id. */
const BEFORE_START: Record<string, (drive: Drive) => void> = {
  // "config/policy.json is read (`file: read`)": the base has none, so a prepared drive reads it unreadable (§5.8).
  'nt-shown-policy-unreadable-that-does-not-hold': (drive) => writeFileSync(drive.at('config/policy.json'), '{}'),
  // "config/policy.json is missing": the base has none.
  'nt-shown-policy-unreadable': (drive) => expect(existsSync(drive.at('config/policy.json'))).toBe(false)
}
/** "this process newly made updates/confirmed/1.0.0_{os} at its first window": `unconfirmed.txt` names the running
 *  1.0.0 (the base's root apps are 1.0.0), and the window-up confirmation runs before the calls (../confirm/). */
const CONFIRMED = new Set(['nt-shown-updated', 'nt-closed-updated'])
/** A call's `given`, by case id. */
const AT_CALL: Record<string, (drive: Drive) => void> = {
  // "before this call another writer appended `io-error 1.1.0 314159265358`".
  'nt-closed-line-no-longer-the-last': (drive) => appendFileSync(drive.at('updates/last-result.txt'), '\nio-error 1.1.0 314159265358\n')
}
/** The cases this system does not run, by their host (the record's systems: a link at the name, O_NOFOLLOW). */
const runsHere = (c: Case): boolean => {
  const os = c.host?.os
  if (os === undefined || c.id === 'nt-shown-mac-cache-copy') return true
  return Array.isArray(os) ? os.includes(OS) : os === OS
}

function faultOf(faults: Fault[] | undefined): ((call: string) => Error | null) | null {
  if (faults === undefined) return null
  // Only the open of last-result.seen for its write fails (EROFS is a write's error: a read-only open succeeds).
  for (const f of faults) expect(`${f.op} ${f.path}`).toBe('open updates/last-result.seen')
  const f = faults[0]!
  return (call) => (call === 'open' ? failure(f.code, f.syscall) : null)
}

async function setUp(c: Case): Promise<Harness> {
  const base = c.drive?.base ?? 'staged'
  const set = { ...(c.drive?.set ?? {}) }
  if (c.host?.prepared === false) set['config/drive.json'] = null
  if (CONFIRMED.has(c.id)) set['updates/unconfirmed.txt'] = { text: '1.0.0 271828182845\n' }
  const drive = driveOf(base, set)
  BEFORE_START[c.id]?.(drive)
  const os = c.host?.os
  const h = startService(drive, { platform: typeof os === 'string' ? os : undefined, prepared: c.host?.prepared })
  // The start step's sweep (and its own update.log lines) ends before the case's first call: every method waits for it,
  // and `cancel` changes nothing here (no run, no token).
  expect(await h.service.cancel()).toEqual({ kind: 'idle' })
  if (CONFIRMED.has(c.id)) {
    await h.service.confirmAtWindowUp()
    expect(existsSync(drive.at(`updates/confirmed/1.0.0_${OS}`)), 'the marker this start made').toBe(true)
  }
  seenIo.fail = faultOf(c.faults)
  return h
}

async function expectStatus(h: Harness, want: Json, label: string): Promise<void> {
  const drive = (await h.service.status()).drive as Json
  expect(drive.kind, label).toBe('prepared')
  for (const [key, value] of Object.entries(want)) {
    const golden = JSON.parse(fill(JSON.stringify(value))) as unknown
    // P8 (T7.5b; record 5.7 "Last update attempt" and `offer` (P8 adds)): `lastAttempt` and the `continue` offer gain
    // `mode` and `to`, `forward` and null for what F-20 (P8 adds) does not read as a reverse apply's, as nothing here is
    // (the golden holds P7's shape).
    const p8 = golden !== null && (key === 'lastAttempt' || (key === 'offer' && (golden as Json).kind === 'continue'))
    const wanted = p8 ? { ...(golden as Json), mode: 'forward', to: null } : golden
    if (key === 'updated' && wanted !== null) expect(drive[key], `${label}: status ${key}`).toMatchObject(wanted as Json)
    else expect(drive[key], `${label}: status ${key}`).toEqual(wanted)
  }
}

interface Before {
  tree: Map<string, string>
  outside: Map<string, string>
  log: number
  seen: string | null
}
const before = (h: Harness): Before => ({ tree: flat(h.drive.root), outside: flat(h.drive.outside), log: logLines(h.drive).length, seen: seenBytes(h.drive) })
const withoutTime = (line: string): string => line.replace(/ t=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, '')

function expectCall(h: Harness, b: Before, call: Call, answer: unknown, label: string): void {
  if (call.answer !== undefined) expect(answer, `${label}: the answer`).toEqual({ kind: call.answer })
  if (call.log !== undefined) expect(logLines(h.drive).slice(b.log).map(withoutTime), `${label}: the update.log lines`).toEqual(call.log.map(fill))
  if (call.seen === 'unchanged') expect(seenBytes(h.drive), `${label}: last-result.seen`).toBe(b.seen)
  else if (call.seen !== undefined) expect(seenBytes(h.drive), `${label}: last-result.seen`).toBe(fill(call.seen))
  // A call that writes no line and no last-result.seen writes nothing at all: the drive and the folder outside it.
  if (call.log !== undefined && call.log.length === 0 && (call.seen === undefined || call.seen === 'unchanged')) {
    expect(flat(h.drive.root), `${label}: the drive`).toEqual(b.tree)
    expect(flat(h.drive.outside), `${label}: outside the drive`).toEqual(b.outside)
  }
}

async function runSequence(c: Case): Promise<void> {
  const h = await setUp(c)
  const start = before(h)
  for (const [i, call] of (c.calls ?? []).entries()) {
    const label = `${c.id} call ${i + 1}`
    if (call.channel === 'updates:status') {
      await expectStatus(h, call.expect?.status ?? {}, label)
      continue
    }
    if (call.given !== undefined) {
      const given = AT_CALL[c.id]
      if (given === undefined) throw new Error(`${label}: a given this file does not build`)
      given(h.drive)
    }
    const b = before(h)
    expectCall(h, b, call, await h.service.notice(call.arg), label)
  }
  const after = flat(h.drive.root)
  for (const [path, want] of Object.entries(c.after?.paths ?? {})) if (want.unchanged === true) expect(after.get(path), `${c.id}: ${path}`).toBe(start.tree.get(path))
  if (c.after?.rest === 'unchanged') {
    const named = [...Object.keys(c.after.paths ?? {}), 'updates/update.log', 'updates/last-result.txt']
    const inNamed = (p: string): boolean => named.some((n) => p === n || p.startsWith(`${n}/`))
    for (const [path, value] of start.tree) if (!inNamed(path)) expect(after.get(path), `${c.id}: ${path} stays`).toBe(value)
    for (const path of after.keys()) if (!inNamed(path)) expect(start.tree.has(path), `${c.id}: ${path} is new`).toBe(true)
  }
  if (c.never !== undefined) expect(readFileSync(join(h.drive.outside, 'elsewhere.txt'), 'latin1'), `${c.id}: never ${c.never.join(', ')}`).toBe(TARGET_BYTES)
  if (c.then !== undefined) {
    // The next start on the same drive, nothing failing there.
    seenIo.fail = null
    await expectStatus(startService(h.drive), c.then.status, `${c.id}: the next start`)
  }
}

// ---- the golden

describe('F-14 golden: the notice channel\u{2019}s values (channel.json `channel`, codes.json `channelCodes`)', () => {
  // T7.9 part A fix round (R-20, lens B N-5): the channel's key, name and binding are held by updates-ipc.test.ts and
  // preload-updates.test.ts from F-14's golden; this row holds the two goldens to one another, so they cannot drift.
  it('channel.json\u{2019}s `channel` is F-14\u{2019}s `pr7b` entry of the notice channel, value for value', () => {
    const f14 = read<{ pr7b: Array<Record<string, unknown>> }>('import/f14-locked-channels.json')
    const values = Object.fromEntries(Object.entries(CHANNEL.channel).filter(([key]) => key !== 'why'))
    expect(Object.keys(values).sort()).toEqual(['answers', 'channel', 'events', 'ipcKey', 'method', 'preload'])
    const entries = f14.pr7b.filter((entry) => entry.channel === values.channel)
    expect(entries).toHaveLength(1)
    expect(Object.fromEntries(Object.keys(values).map((key) => [key, entries[0]![key]]))).toEqual(values)
  })

  it('the 21 codes: the four main cannot check are noted wherever they are reported, one line each; the others answer ignored where none holds, nothing written', async () => {
    expect(CODES.channelCodes.list).toHaveLength(21)
    expect(CODES.channelCodes.mainCannotCheck.every((code) => CODES.channelCodes.list.includes(code))).toBe(true)
    // Where none of the codes main can check holds: no last-result.txt, nothing staged or in progress, the policy read,
    // no sweep notice, no update confirmed in this process, a run that is not older than the drive.
    const drive = driveOf('kit')
    writeFileSync(drive.at('config/policy.json'), '{}')
    const h = startService(drive)
    for (const code of CODES.channelCodes.list) {
      const b = before(h)
      const answer = await h.service.notice({ event: 'shown', code })
      const cannotCheck = CODES.channelCodes.mainCannotCheck.includes(code)
      expect(answer, code).toEqual({ kind: cannotCheck ? 'noted' : 'ignored' })
      expect(logLines(drive).slice(b.log).map(withoutTime), code).toEqual(cannotCheck ? [`r1-app ${OS} notice code=${code}`] : [])
      if (!cannotCheck) expect(flat(drive.root), code).toEqual(b.tree)
    }
  })
})

describe('F-20 golden: each last-result.txt code\u{2019}s notice, and the channel takes it (codes.json `codes`)', () => {
  const lineOf = (code: string): string => (code === 'helper-blocked' ? `helper-blocked 1.1.0 aaaaaaaaaaaaaaa1 os=${OS} boot=${BOOT}` : `${code} 1.1.0 271828182845`)
  // Record §8.6 `update_rolled_back`: a counted `closed` of these three outcomes only (channel.json `audit` holds one other
  // outcome, UPD-IO-ERROR; this row closes each of the eleven).
  const ROLLED_BACK = ['UPD-FALLBACK', 'UPD-FALLBACK-AGAIN', 'UPD-BLOCKED']
  it.each(CODES.codes.rows.map((row) => [row.code, row] as const))('%s', async (_code, row) => {
    const code = row.code === '<any other code>' ? 'paused-by-user' : row.code
    // `only` (timeout): while the update is still in progress, so on a drive whose applying/ the start left in place.
    const base = row.only?.includes('inProgress') ? 'applying-started' : 'staged'
    const variants: Array<[string[], string | null]> = [[[lineOf(code)], row.notice]]
    if (row.again !== undefined) variants.push([['fallback 1.1.0 161803398874', lineOf(code)], row.again])
    for (const [lines, notice] of variants) {
      const h = startService(driveOf(base, {}, lines))
      const drive = (await h.service.status()).drive
      const outcome = drive.kind === 'prepared' ? drive.outcome : 'no drive'
      expect(outcome === null ? null : (outcome as { code: string }).code, `${code}: the notice`).toBe(notice)
      if (row.params !== undefined) expect((outcome as { params: unknown }).params).toEqual({ code })
      if (notice === null) continue
      expect(CODES.channelCodes.list).toContain(notice)
      const b = before(h)
      expect(await h.service.notice({ event: 'shown', code: notice }), notice).toEqual({ kind: 'noted' })
      expect(logLines(h.drive).slice(b.log).map(withoutTime)).toEqual([`r1-app ${OS} notice code=${notice}`])
      // Its close counts: last-result.seen holds the line, and only a rolled-back version is told as update_rolled_back.
      expect(await h.service.notice({ event: 'closed', code: notice }), notice).toEqual({ kind: 'noted' })
      expect(seenBytes(h.drive), notice).toBe(`${lines.at(-1)}\n`)
      expect(h.heard, notice).toEqual(ROLLED_BACK.includes(notice) ? [{ event: 'update_rolled_back', version: '1.1.0' }] : [])
    }
  })
})

describe('F-14 golden: an argument outside the channel\u{2019}s forms answers ignored and changes nothing (channel.json `arguments`)', () => {
  // channel.json `arguments.how`: the drive is `staged` with a new `fallback 1.1.0` line, so UPD-FALLBACK holds there;
  // each row ends with the well-formed `shown` of it noted, so the `ignored` before is the argument's, nothing else's.
  it.each(CHANNEL.arguments.vectors.map((v) => [v.id, v] as const))('%s', async (_id, v) => {
    const h = startService(driveOf('staged', {}, ['fallback 1.1.0 271828182845']))
    let getterCalls = 0
    const b = before(h)
    let answer: unknown
    if (v.id === 'nt-arg-none') answer = await h.service.notice()
    else if (v.id === 'nt-arg-event-is-a-getter') {
      const arg = {
        get event(): string {
          getterCalls++
          return 'shown'
        },
        code: 'UPD-FALLBACK'
      }
      answer = await h.service.notice(arg)
    } else if ('arg' in v) answer = await h.service.notice(v.arg)
    else throw new Error(`${v.id}: an argument in words this file does not build`)
    expect(answer).toEqual({ kind: 'ignored' })
    expect(getterCalls, 'a getter is never called').toBe(0)
    expect(logLines(h.drive).length).toBe(b.log)
    expect(flat(h.drive.root)).toEqual(b.tree)
    // The control: the same drive notes the well-formed call.
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
  })
})

describe('F-20 golden: shown (channel.json `shown`)', () => {
  it.each(CHANNEL.shown.sequences.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    await runSequence(c)
  })
})

/** The `closed` cases that name another system than this one (counted, listed in the report; each runs on its own). */
const SKIPPED_HERE = CHANNEL.closed.sequences.filter((c) => !runsHere(c)).map((c) => c.id)

describe('F-20 golden: closed and last-result.seen (channel.json `closed`)', () => {
  it.each(CHANNEL.closed.sequences.filter(runsHere).map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    await runSequence(c)
  })

  it('the cases of another system are named: on this system they are skipped (none on macOS and Linux; one on Windows)', () => {
    expect(SKIPPED_HERE).toEqual(OS === 'win32' ? ['nt-closed-seen-is-a-link'] : [])
  })
})

describe('F-20 golden: update_rolled_back (channel.json `audit`; record §8.6)', () => {
  /** last-result.txt for the case's outcome: its line, after a `fallback` line of the same version for
   *  UPD-FALLBACK-AGAIN (the "two or more" of §5.7 `outcome`). */
  const linesOf = (c: AuditCase): string[] => (c.outcome === 'UPD-FALLBACK-AGAIN' ? ['fallback 1.1.0 271828182845', c.line] : [c.line])
  const asEntries = (heard: UpdateAuditEvent[]): unknown[] => heard.map((e) => ({ type: e.event, metadata: { version: e.version } }))
  const NO_SHOWN = 'the window reports `closed` without a `shown`'

  /** One start's calls: status (the outcome), `shown` unless the case's `given` says none came, `closed`. */
  async function closeIn(h: Harness, c: AuditCase, shown = true): Promise<unknown> {
    const drive = (await h.service.status()).drive
    expect(drive.kind === 'prepared' ? drive.outcome?.code : null, `${c.id}: the outcome`).toBe(c.outcome)
    if (shown) expect(await h.service.notice({ event: 'shown', code: c.outcome })).toEqual({ kind: 'noted' })
    return h.service.notice({ event: 'closed', code: c.outcome })
  }

  it.each(CHANNEL.audit.cases.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    expect([undefined, NO_SHOWN, 'the workspace is unlocked later in the same process'].includes(c.given) || c.id === 'nt-audit-later-close-tries-again', c.id).toBe(true)
    const drive = driveOf('staged', {}, linesOf(c))
    if (c.id === 'nt-audit-later-close-tries-again') {
      // "in an earlier start the window reported the notice `shown` and `closed` while the write of last-result.seen
      // failed, and no event was written".
      seenIo.fail = (call) => (call === 'open' ? failure('EROFS', 'open') : null)
      const earlier = startService(drive)
      expect(await closeIn(earlier, c)).toEqual({ kind: 'noted' })
      expect(earlier.heard).toEqual([])
      seenIo.fail = null
    }
    seenIo.fail = faultOf(c.faults)
    const admits = { value: c.host.workspace === 'unlocked' }
    const h = startService(drive, { admits })
    const answer = await closeIn(h, c, c.given !== NO_SHOWN)
    expect(answer).toEqual({ kind: c.given === NO_SHOWN ? 'ignored' : 'noted' })
    if (c.host.workspace === 'locked') {
      // Nothing at the `closed` on the unlock screen; whatever counts is written at the first unlock of the process.
      expect(h.heard).toEqual([])
      admits.value = true
      h.service.workspaceUnlocked()
    }
    expect(asEntries(h.heard)).toEqual(c.expect.audit)
    expect(c.expect.audit.every((entry) => entry.type === CHANNEL.audit.type)).toBe(true)
    h.service.workspaceUnlocked()
    expect(asEntries(h.heard), 'at most once').toEqual(c.expect.audit)
  })
})

// ---- the rulings the goldens leave open (T7.9 rulings Q9 (c), (d), (e)), and the record's other words

describe('the notice channel beside the golden (T7.9 rulings Q9; record §5.7 "The notice channel")', () => {
  const FALLBACK = ['fallback 1.1.0 271828182845']
  const OUTCOME = { code: 'UPD-FALLBACK', version: '1.1.0', params: {} }
  const outcomeOf = async (h: Harness): Promise<unknown> => {
    const drive = (await h.service.status()).drive
    return drive.kind === 'prepared' ? drive.outcome : 'no drive'
  }

  it('Q9 (c): a second closed of the outcome answers ignored and writes nothing after a write that succeeded', async () => {
    const h = startService(driveOf('staged', {}, FALLBACK))
    expect(await outcomeOf(h)).toEqual(OUTCOME)
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(seenBytes(h.drive)).toBe('fallback 1.1.0 271828182845\n')
    const b = before(h)
    const calls = seenIo.calls.length
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'ignored' })
    expect({ calls: seenIo.calls.length, tree: flat(h.drive.root) }).toEqual({ calls, tree: b.tree })
    expect(h.heard, 'one event').toEqual([{ event: 'update_rolled_back', version: '1.1.0' }])
  })

  it('Q9 (c): after a write that failed, a second closed answers ignored and tries no second write (one try per process)', async () => {
    seenIo.fail = (call) => (call === 'open' ? failure('EIO', 'open') : null)
    const h = startService(driveOf('staged', {}, FALLBACK))
    expect(await outcomeOf(h)).toEqual(OUTCOME)
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(seenIo.calls).toEqual(['open'])
    seenIo.fail = null
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'ignored' })
    expect(seenIo.calls, 'no second try').toEqual(['open'])
    expect(await outcomeOf(h)).toBeNull()
    expect(seenBytes(h.drive)).toBeNull()
    expect(h.heard).toEqual([])
  })

  it('Q9 (d): in a run that answers older than the drive every answer is a normal run\u{2019}s, and nothing is written', async () => {
    const h = startService(driveOf('staged', {}, FALLBACK), { older: { version: '1.2.0' } })
    const b = before(h)
    expect(await outcomeOf(h)).toEqual(OUTCOME)
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(await h.service.notice({ event: 'shown', code: 'UPD-OLDER-THAN-DRIVE' })).toEqual({ kind: 'noted' })
    expect(await h.service.notice({ event: 'shown', code: 'UPD-AGE-REMINDER' })).toEqual({ kind: 'noted' })
    expect(await h.service.notice({ event: 'shown', code: 'UPD-INCOMPLETE' })).toEqual({ kind: 'ignored' })
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(await outcomeOf(h), 'outcome null after the counted closed').toBeNull()
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'ignored' })
    expect(await h.service.notice({ event: 'closed', code: 'UPD-OLDER-THAN-DRIVE' })).toEqual({ kind: 'noted' })
    expect({ tree: flat(h.drive.root), seenOpens: seenIo.calls, heard: h.heard }).toEqual({ tree: b.tree, seenOpens: [], heard: [] })
  })

  it('UPD-OLDER-THAN-DRIVE holds only in a run that answers older than the drive: else ignored, nothing written', async () => {
    const h = startService(driveOf('staged'))
    const b = before(h)
    expect(await h.service.notice({ event: 'shown', code: 'UPD-OLDER-THAN-DRIVE' })).toEqual({ kind: 'ignored' })
    expect(flat(h.drive.root)).toEqual(b.tree)
  })

  it('Q9 (e): a second shown answers as the first would now, noted while the notice holds (no second line), ignored once it does not', async () => {
    const h = startService(driveOf('staged'))
    const b = before(h)
    expect(await h.service.notice({ event: 'shown', code: 'UPD-READY' })).toEqual({ kind: 'noted' })
    expect(await h.service.notice({ event: 'shown', code: 'UPD-READY' })).toEqual({ kind: 'noted' })
    expect(logLines(h.drive).slice(b.log).map(withoutTime)).toEqual([`r1-app ${OS} notice code=UPD-READY`])
    expect(await h.service.discardStaged({ version: '1.1.0' })).toEqual({ kind: 'discarded', version: '1.1.0' })
    const lines = logLines(h.drive).length
    expect(await h.service.notice({ event: 'shown', code: 'UPD-READY' }), 'nothing staged: no offer').toEqual({ kind: 'ignored' })
    expect(logLines(h.drive).length).toBe(lines)
  })

  it('a notice line that could not be written is written at a later shown of the code (only the codes written are kept)', async () => {
    let fails = true
    const appendLog: UpdateServiceDeps['appendLog'] = (paths, event, fields) => {
      if (fails) throw new Error('the appender failed')
      return appendUpdateLogLine(paths, event, fields)
    }
    const h = startService(driveOf('staged'), { appendLog })
    const b = before(h)
    expect(await h.service.notice({ event: 'shown', code: 'UPD-AGE-REMINDER' })).toEqual({ kind: 'noted' })
    expect(logLines(h.drive).length).toBe(b.log)
    fails = false
    expect(await h.service.notice({ event: 'shown', code: 'UPD-AGE-REMINDER' })).toEqual({ kind: 'noted' })
    expect(await h.service.notice({ event: 'shown', code: 'UPD-AGE-REMINDER' })).toEqual({ kind: 'noted' })
    expect(logLines(h.drive).slice(b.log).map(withoutTime)).toEqual([`r1-app ${OS} notice code=UPD-AGE-REMINDER`])
    // A code whose line failed still counts as reported shown: its closed is noted.
    expect(await h.service.notice({ event: 'closed', code: 'UPD-AGE-REMINDER' })).toEqual({ kind: 'noted' })
  })

  it('a throwing file system inside notice: the reads of last-result.txt fail, so the outcome does not hold; every call answers, nothing written', async () => {
    const h = startService(driveOf('staged', {}, FALLBACK), {
      fail: (call, rel) => (call === 'lstat' && rel === 'updates/last-result.txt' ? new TypeError('not an errno') : null)
    })
    const b = before(h)
    expect(await outcomeOf(h)).toBeNull()
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'ignored' })
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'ignored' })
    expect(await h.service.notice({ event: 'shown', code: 'UPD-READY' }), 'nor the offer, which stands on that read').toEqual({ kind: 'ignored' })
    expect(await h.service.notice({ event: 'shown', code: 'UPD-AGE-REMINDER' })).toEqual({ kind: 'noted' })
    expect(logLines(h.drive).slice(b.log).map(withoutTime)).toEqual([`r1-app ${OS} notice code=UPD-AGE-REMINDER`])
  })

  it('a throwing file system inside notice: closed\u{2019}s own read of last-result.txt fails, so it answers ignored and writes nothing', async () => {
    let failing = false
    const h = startService(driveOf('staged', {}, FALLBACK), {
      fail: (call, rel) => (failing && call === 'open' && rel === 'updates/last-result.txt' ? failure('EIO', 'open') : null)
    })
    expect(await outcomeOf(h)).toEqual(OUTCOME)
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    failing = true
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'ignored' })
    expect({ seen: seenBytes(h.drive), calls: seenIo.calls, heard: h.heard }).toEqual({ seen: null, calls: [], heard: [] })
  })

  it('a throwing file system inside notice: each step of the write that throws is ignored; closed answers noted, the outcome ends, no event', async () => {
    for (const step of ['open', 'ftruncate', 'write', 'fsync']) {
      seenIo.calls = []
      seenIo.fail = (call) => (call === step ? new TypeError(`${step} threw`) : null)
      const h = startService(driveOf('staged', {}, FALLBACK))
      expect(await outcomeOf(h), step).toEqual(OUTCOME)
      expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' }), step).toEqual({ kind: 'noted' })
      expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' }), step).toEqual({ kind: 'noted' })
      expect(await outcomeOf(h), step).toBeNull()
      expect(h.heard, step).toEqual([])
      if (step !== 'open') expect(seenIo.calls.at(-1), `${step}: the descriptor closed`).toBe('close')
    }
  })

  it('closed of UPD-UPDATED that was not reported shown answers ignored, and updated stays', async () => {
    const drive = driveOf('staged', { 'updates/unconfirmed.txt': { text: '1.0.0 271828182845\n' } })
    const h = startService(drive)
    await h.service.confirmAtWindowUp()
    const updated = async (): Promise<unknown> => {
      const s = (await h.service.status()).drive
      return s.kind === 'prepared' ? s.updated : 'no drive'
    }
    expect(await updated()).toMatchObject({ version: '1.0.0' })
    expect(await h.service.notice({ event: 'closed', code: 'UPD-UPDATED' })).toEqual({ kind: 'ignored' })
    expect(await updated()).toMatchObject({ version: '1.0.0' })
  })

  // ---- T7.9 part A fix round 1 (impl/p7/T7.9/A/review/disposition.md; lens A's probe rows r1, r5-r7, r11)

  const codeOf = async (h: Harness): Promise<unknown> => ((await outcomeOf(h)) as { code?: string } | null)?.code ?? null
  const notices = async (h: Harness): Promise<Json> => {
    const drive = (await h.service.status()).drive
    return drive.kind === 'prepared' ? { outcome: drive.outcome, lastAttempt: drive.lastAttempt } : { drive: 'none' }
  }
  const shown = (h: Harness, code: string): Promise<unknown> => h.service.notice({ event: 'shown', code })
  const closed = (h: Harness, code: string): Promise<unknown> => h.service.notice({ event: 'closed', code })

  // R-1 (the orchestrator's F-O3): `outcome` is "new" by last-result.seen's line (record §5.7 `outcome`; §5.3), so a
  // notice closed in an earlier start stays closed at the next one.
  it('a start on a drive whose last-result.seen holds the last line answers no outcome and the last attempt; so does the start after a counted closed (R-1)', async () => {
    const seen = driveOf('staged', { 'updates/last-result.seen': { text: `${FALLBACK[0]}\n` } }, FALLBACK)
    expect(await notices(startService(seen))).toEqual({ outcome: null, lastAttempt: { code: 'fallback', version: '1.1.0', mode: 'forward', to: null } })
    const drive = driveOf('staged', {}, FALLBACK)
    const h = startService(drive)
    expect(await codeOf(h)).toBe('UPD-FALLBACK')
    expect(await shown(h, 'UPD-FALLBACK')).toEqual({ kind: 'noted' })
    expect(await closed(h, 'UPD-FALLBACK')).toEqual({ kind: 'noted' })
    expect(await notices(startService(drive)), 'the next start').toEqual({ outcome: null, lastAttempt: { code: 'fallback', version: '1.1.0', mode: 'forward', to: null } })
  })

  it('last-result.seen is read by last-result.txt\u{2019}s rules: a second name or no valid line is nothing shown; CR LF, blanks and an older line before it compare by the last valid line; a read that fails is nothing shown until a read 250 ms later (R-1, r11)', async () => {
    const line = FALLBACK[0]!
    const twin = driveOf('staged', {}, FALLBACK)
    writeFileSync(join(twin.outside, 'seen-twin.txt'), `${line}\n`)
    linkSync(join(twin.outside, 'seen-twin.txt'), twin.at('updates/last-result.seen'))
    expect(await codeOf(startService(twin)), 'a second name').toBe('UPD-FALLBACK')
    const noValidLine = driveOf('staged', { 'updates/last-result.seen': { text: 'fallback 1.1.0\n' } }, FALLBACK)
    expect(await codeOf(startService(noValidLine)), 'no valid line').toBe('UPD-FALLBACK')
    const crlf = driveOf('staged', { 'updates/last-result.seen': { text: `incomplete 1.0.5 161803398874\r\n \t${line} \r\n` } }, FALLBACK)
    expect(await codeOf(startService(crlf)), 'the last valid line, trimmed').toBeNull()
    let failing = true
    const failed = driveOf('staged', { 'updates/last-result.seen': { text: `${line}\n` } }, FALLBACK)
    const h = startService(failed, { fail: (call, rel) => (failing && call === 'open' && rel === 'updates/last-result.seen' ? failure('EIO', 'open') : null) })
    expect(await codeOf(h), 'a read that fails').toBe('UPD-FALLBACK')
    failing = false
    MONO.value += 250
    expect(await codeOf(h), 'read again 250 ms later').toBeNull()
  })

  // R-7 (lens A F5): `closed` names the outcome of the last `status` answer that carried one (record §5.7 "The notice
  // channel"); a code shown earlier whose outcome a newer line replaced is not it.
  it('a closed of an outcome shown earlier, after status carried another outcome, answers ignored and writes nothing; the current outcome stands (R-7, r1)', async () => {
    const h = startService(driveOf('staged', {}, ['incomplete 1.1.0 271828182845']))
    expect(await codeOf(h)).toBe('UPD-INCOMPLETE')
    expect(await shown(h, 'UPD-INCOMPLETE')).toEqual({ kind: 'noted' })
    appendFileSync(h.drive.at('updates/last-result.txt'), '\nio-error 1.1.0 314159265358\n')
    MONO.value += 1_000
    expect(await codeOf(h)).toBe('UPD-IO-ERROR')
    expect(await shown(h, 'UPD-IO-ERROR')).toEqual({ kind: 'noted' })
    const b = before(h)
    expect(await closed(h, 'UPD-INCOMPLETE'), 'the code no status answer carries now').toEqual({ kind: 'ignored' })
    expect({ seen: seenBytes(h.drive), calls: seenIo.calls, tree: flat(h.drive.root), heard: h.heard }).toEqual({ seen: null, calls: [], tree: b.tree, heard: [] })
    expect(await codeOf(h), 'the current outcome stands').toBe('UPD-IO-ERROR')
  })

  // R-10 (lens A F8, lens B B-4; record §5.7 "The notice channel", Q9 (c); readings 4 and 7).
  it('a shown of the outcome after its counted closed answers ignored and writes no line, even one that failed before (R-10, r7)', async () => {
    let fails = true
    const appendLog: UpdateServiceDeps['appendLog'] = (paths, event, fields) => {
      if (fails) throw new Error('the appender failed')
      return appendUpdateLogLine(paths, event, fields)
    }
    const h = startService(driveOf('staged', {}, FALLBACK), { appendLog })
    expect(await codeOf(h)).toBe('UPD-FALLBACK')
    expect(await shown(h, 'UPD-FALLBACK')).toEqual({ kind: 'noted' })
    expect(await closed(h, 'UPD-FALLBACK')).toEqual({ kind: 'noted' })
    fails = false
    const b = before(h)
    expect(await shown(h, 'UPD-FALLBACK'), 'after its counted close the outcome no longer holds').toEqual({ kind: 'ignored' })
    expect(logLines(h.drive).length).toBe(b.log)
  })

  it('calls sent together run one at a time: of two closed one counts (one write, one event), and a call that fails inside breaks nothing (R-10, r5)', async () => {
    const h = startService(driveOf('staged', {}, FALLBACK))
    expect(await codeOf(h)).toBe('UPD-FALLBACK')
    expect(await shown(h, 'UPD-FALLBACK')).toEqual({ kind: 'noted' })
    // An argument whose every read throws: noticeRequestOf answers it ignored, inside the call.
    const throwing = new Proxy(
      {},
      {
        getOwnPropertyDescriptor: () => {
          throw new Error('a trap that throws')
        }
      }
    )
    const answers = await Promise.all([h.service.notice(throwing), closed(h, 'UPD-FALLBACK'), closed(h, 'UPD-FALLBACK')])
    expect(answers).toEqual([{ kind: 'ignored' }, { kind: 'noted' }, { kind: 'ignored' }])
    expect(seenIo.calls).toEqual(['open', 'ftruncate 0', 'write', 'fsync', 'close'])
    expect(h.heard).toEqual([{ event: 'update_rolled_back', version: '1.1.0' }])
    expect(await shown(h, 'UPD-AGE-REMINDER'), 'the next call answers as usual').toEqual({ kind: 'noted' })
  })

  it('a shown answered ignored does not count as shown: UPD-UPDATED before the confirmation, then its closed is ignored and updated stays (R-10, r6)', async () => {
    const h = startService(driveOf('staged', { 'updates/unconfirmed.txt': { text: '1.0.0 271828182845\n' } }))
    expect(await shown(h, 'UPD-UPDATED'), 'before the confirmation it does not hold').toEqual({ kind: 'ignored' })
    await h.service.confirmAtWindowUp()
    const updated = async (): Promise<unknown> => {
      const s = (await h.service.status()).drive
      return s.kind === 'prepared' ? s.updated : 'no drive'
    }
    expect(await updated()).toMatchObject({ version: '1.0.0' })
    expect(await closed(h, 'UPD-UPDATED')).toEqual({ kind: 'ignored' })
    expect(await updated()).toMatchObject({ version: '1.0.0' })
  })

  // R-11 (lens B B-3): "it never refuses" (record §5.7 "The notice channel") rests on the call's own catch for what no
  // lower layer catches: here the policy read, which status's drive part makes and nothing below it wraps.
  it('a handed read that throws where no lower layer catches: shown answers ignored and writes nothing; the next call answers as usual (R-11)', async () => {
    let throwing = true
    const policy: UpdateServiceDeps['reads']['policy'] = (configPath) => {
      if (throwing) throw new Error('a policy read that throws')
      return readUpdatePolicy(configPath)
    }
    const h = startService(driveOf('staged'), { reads: { policy } })
    // The start step's sweep ends first (cancel waits for it and reads no policy).
    expect(await h.service.cancel()).toEqual({ kind: 'idle' })
    await expect(h.service.status(), 'status itself does not catch it').rejects.toThrow('a policy read that throws')
    const b = before(h)
    expect(await shown(h, 'UPD-READY')).toEqual({ kind: 'ignored' })
    expect({ log: logLines(h.drive).length, tree: flat(h.drive.root) }).toEqual({ log: b.log, tree: b.tree })
    throwing = false
    MONO.value += 250
    expect(await shown(h, 'UPD-READY')).toEqual({ kind: 'noted' })
    expect(logLines(h.drive).slice(b.log).map(withoutTime)).toEqual([`r1-app ${OS} notice code=UPD-READY`])
  })
})

// The write of last-result.seen (record §5.7 "The notice channel"): "opened as `update.log` is (absent or a regular file
// with one name, never through a link, O_NOFOLLOW and O_NONBLOCK on macOS and Linux) without truncating, checked on its
// descriptor, cut to 0 bytes, written in one write, then fsynced, so an open never cuts a file it has not checked".
describe('last-result.seen: opened without truncating, checked on its descriptor, cut, one write, fsync (record §5.7, G-13)', () => {
  const FALLBACK = ['fallback 1.1.0 271828182845']

  async function closeFallback(h: Harness): Promise<unknown> {
    await h.service.status()
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    return h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })
  }

  it('the steps in the record\u{2019}s order on one descriptor; the open creates, never truncates, and on macOS and Linux never follows a link or blocks', async () => {
    const h = startService(driveOf('staged', { 'updates/last-result.seen': { text: 'incomplete 1.0.5 161803398874\n' } }, FALLBACK))
    expect(await closeFallback(h)).toEqual({ kind: 'noted' })
    expect(seenIo.calls).toEqual(['open', 'ftruncate 0', 'write', 'fsync', 'close'])
    const [flags] = seenIo.flags as [number]
    expect(flags & constants.O_TRUNC, 'no truncating open').toBe(0)
    expect(flags & constants.O_CREAT, 'created when absent').toBe(constants.O_CREAT)
    if (OS !== 'win32') expect(flags & (constants.O_NOFOLLOW | constants.O_NONBLOCK)).toBe(constants.O_NOFOLLOW | constants.O_NONBLOCK)
    expect(seenBytes(h.drive)).toBe('fallback 1.1.0 271828182845\n')
  })

  it('a hard link at the name (a second name) is never written through: the other name\u{2019}s bytes stay, the outcome ends, no event', async () => {
    const drive = driveOf('staged', {}, FALLBACK)
    const victim = join(drive.outside, 'victim.txt')
    writeFileSync(victim, 'a file of another name\n')
    linkSync(victim, drive.at('updates/last-result.seen'))
    const h = startService(drive)
    expect(await closeFallback(h)).toEqual({ kind: 'noted' })
    expect(readFileSync(victim, 'latin1')).toBe('a file of another name\n')
    expect(seenIo.calls, 'refused by its lstat: never opened').toEqual([])
    expect(h.heard).toEqual([])
  })

  it('a name swapped for a second name of another file between the lstat and the open: that file is never cut or written', async () => {
    const drive = driveOf('staged', {}, FALLBACK)
    const victim = join(drive.outside, 'victim.txt')
    writeFileSync(victim, 'a file of another name\n')
    const name = drive.at('updates/last-result.seen')
    seenIo.beforeOpen = () => {
      if (existsSync(name)) unlinkSync(name)
      linkSync(victim, name)
    }
    const h = startService(drive)
    expect(await closeFallback(h)).toEqual({ kind: 'noted' })
    expect(readFileSync(victim, 'latin1'), 'the descriptor check refused it before any cut').toBe('a file of another name\n')
    expect(seenIo.calls).toEqual(['open', 'close'])
    expect(h.heard).toEqual([])
  })

  // ---- T7.9 part A fix round 1 (impl/p7/T7.9/A/review/disposition.md R-8, R-9, R-12; lens A's probe rows r2, r4)

  it('a name of one file swapped for another file of one name between the lstat and the open: that file is never cut or written (R-8, r4)', async () => {
    const drive = driveOf('staged', { 'updates/last-result.seen': { text: 'incomplete 1.0.5 161803398874\n' } }, FALLBACK)
    const other = join(drive.outside, 'other.txt')
    writeFileSync(other, 'another file, one name\n')
    const name = drive.at('updates/last-result.seen')
    seenIo.beforeOpen = () => {
      unlinkSync(name)
      renameSync(other, name)
    }
    const h = startService(drive)
    expect(await closeFallback(h)).toEqual({ kind: 'noted' })
    expect(readFileSync(name, 'latin1'), 'the file the lstat did not see is never cut').toBe('another file, one name\n')
    expect(seenIo.calls).toEqual(['open', 'close'])
    expect(h.heard).toEqual([])
  })

  it('an lstat of the name that fails other than absent: never opened, the outcome ends, no event (R-8)', async () => {
    const h = startService(driveOf('staged', {}, FALLBACK))
    await h.service.status()
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    seenIo.lstatFail = () => failure('EACCES', 'lstat')
    const answer = await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })
    seenIo.lstatFail = null
    expect(answer).toEqual({ kind: 'noted' })
    expect({ calls: seenIo.calls, seen: seenBytes(h.drive), heard: h.heard }).toEqual({ calls: [], seen: null, heard: [] })
  })

  it('a write that writes fewer bytes than the line: no fsync, no event, and the next start shows the notice again (R-8)', async () => {
    const drive = driveOf('staged', {}, FALLBACK)
    const h = startService(drive)
    seenIo.shortWrite = 4
    expect(await closeFallback(h)).toEqual({ kind: 'noted' })
    seenIo.shortWrite = null
    expect(seenIo.calls).toEqual(['open', 'ftruncate 0', 'write', 'close'])
    expect(h.heard).toEqual([])
    const next = (await startService(drive).service.status()).drive
    expect(next.kind === 'prepared' ? next.outcome?.code : 'no drive', 'the next start').toBe('UPD-FALLBACK')
  })

  it('a name swapped for another file after the open: the second lstat sees another file than the descriptor, refused before the cut (R-9)', async () => {
    const drive = driveOf('staged', { 'updates/last-result.seen': { text: 'incomplete 1.0.5 161803398874\n' } }, FALLBACK)
    const name = drive.at('updates/last-result.seen')
    const moved = join(drive.outside, 'moved.txt')
    seenIo.afterOpen = () => {
      renameSync(name, moved)
      writeFileSync(name, 'another file at the name\n')
    }
    const h = startService(drive)
    expect(await closeFallback(h)).toEqual({ kind: 'noted' })
    expect(seenIo.calls).toEqual(['open', 'close'])
    expect(readFileSync(moved, 'latin1'), 'the file the descriptor holds is never cut').toBe('incomplete 1.0.5 161803398874\n')
    expect(readFileSync(name, 'latin1'), 'nor the file now at the name').toBe('another file at the name\n')
    expect(h.heard).toEqual([])
  })

  it.runIf(OS === 'win32')('on Windows: a junction at the name (no right needed) reads as nothing shown and is never opened for the write (R-12, r2)', async () => {
    const drive = driveOf('staged', {}, FALLBACK)
    const target = join(drive.outside, 'elsewhere-dir')
    mkdirSync(target)
    writeFileSync(join(target, 'keep.txt'), 'kept\n')
    symlinkSync(target, drive.at('updates/last-result.seen'), 'junction')
    const h = startService(drive)
    const status = (await h.service.status()).drive
    expect(status.kind === 'prepared' ? status.outcome?.code : 'no drive', 'the junction reads as nothing shown').toBe('UPD-FALLBACK')
    expect(await h.service.notice({ event: 'shown', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    const b = { tree: flat(h.drive.root), outside: flat(h.drive.outside) }
    expect(await h.service.notice({ event: 'closed', code: 'UPD-FALLBACK' })).toEqual({ kind: 'noted' })
    expect(seenIo.calls, 'never opened').toEqual([])
    expect({ tree: flat(h.drive.root), outside: flat(h.drive.outside), heard: h.heard }).toEqual({ ...b, heard: [] })
    expect(lstatSync(drive.at('updates/last-result.seen')).isSymbolicLink()).toBe(true)
  })

  it.runIf(OS === 'win32' && FILE_LINKS)('on Windows where this host may make a file symbolic link (the right, or Developer Mode; else skipped): a symbolic link at the name is never written through (the twin of nt-closed-seen-is-a-link)', async () => {
    const drive = driveOf('staged', { 'updates/last-result.seen': { link: 'elsewhere.txt', outside: true } }, FALLBACK)
    const h = startService(drive)
    expect(await closeFallback(h)).toEqual({ kind: 'noted' })
    expect(readFileSync(join(drive.outside, 'elsewhere.txt'), 'latin1')).toBe(TARGET_BYTES)
    expect(lstatSync(drive.at('updates/last-result.seen')).isSymbolicLink()).toBe(true)
    expect(h.heard).toEqual([])
  })
})
