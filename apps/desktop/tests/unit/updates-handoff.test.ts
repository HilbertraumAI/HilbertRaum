import { afterEach, describe, expect, it, vi } from 'vitest'
// `updates:handoff` up to its confirmation, and what it changes of the import, the discard, cancel and status (app-update
// T7.1 part A1; record docs/app-updates.md §5.4 "The channel", "Order before the lock", "The token", the cap rows, "The
// verification"; §5.7 `offer`): the update service of this process over a scratch drive and node:fs, on this host's
// system (the appender writes process.platform; a case of another system is counted and skipped here, and runs on that
// system's leg). The goldens are the oracle: tests/fixtures/updates/handoff/ (order, cap, recheck, token, synced-folder,
// spawn's precondition) and ../offers/offers.json. What a case says in words (an import going, #935's answer, a check
// that answers yes) is the deps handed to the service or a gate in the node:fs calls it is handed; nothing is a seam of
// the service's own. The lock and what follows (after-lock.json, `afterSpawn`), the windows' keys and the dialog
// (part C), #935's and #888's own functions (part B) and the older-than-drive check itself (T7.9) are later owners: the
// last row names each case it leaves, by id.
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { readUpdatePolicy, type UpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps } from '../../src/main/services/updates/drive-release'
import { createStep1, handoffRequestOf, isDriveApp, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO, type ApplyingIo, type ApplyingSyncIo } from '../../src/main/services/updates/handoff'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { createUpdateService, NODE_BUNDLE_FS, NODE_START_FS, type ArmedHandoff, type HandoffDeps, type UpdateService } from '../../src/main/services/updates/service'
import { NODE_STAGING_FS, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import { tempRoot } from '../helpers/db-fixtures'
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
  chooseFile?: () => Promise<string | null>
  policy?: { install: string; maxVersion: string | null }
  host?: Case['host']
  osVersion?: string | null
  glibc?: string | null
  /** The drive's free bytes (`host.free`). */
  free?: number
}

interface Harness {
  drive: Drive
  service: UpdateService
  quits: ArmedHandoff[]
  mono: { value: number }
}

function stagingFs(drive: Drive, o: Options): StagingFileSystem {
  const real = NODE_STAGING_FS
  const held = new Set<Gate>()
  const check = async (call: string, path: string): Promise<void> => {
    const rel = drive.rel(path)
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
        write: async (b, off, len) => (await check('write', p), h.write(b, off, len))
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
      readText: async (p) => asRead(f('read', p)) ?? NODE_APPLYING_IO.readText(p),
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

function startService(drive: Drive, o: Options = {}): Harness {
  const host = o.host ?? {}
  const mono = { value: 1_000 }
  const quits: ArmedHandoff[] = []
  const { sync, io } = step1Io(drive, o)
  const driveApp = host.driveApp !== false
  const step1 = createStep1({ platform: OS, computer: () => COMPUTER, pids: { own: PIDS.own, parent: PIDS.parent }, driveApp: () => driveApp, signal: (pid) => (pid === PIDS.live ? 'live' : 'dead'), delay: async () => undefined, sync, io })
  const policy = o.policy ?? host.policy
  const service = createUpdateService({
    paths: { rootPath: drive.root, configPath: drive.at('config'), isPreparedDrive: host.prepared !== false },
    keys: host.keys === 'empty' ? [] : KEYS,
    runningVersion: semver(host.running ?? '1.0.0'),
    host: { platform: OS, osVersion: () => (o.osVersion === undefined ? OS_VERSION[OS] : o.osVersion), glibc: () => (o.glibc === undefined ? (OS === 'linux' ? '2.39' : null) : o.glibc), uiLanguage: () => 'en' },
    clock: { now: () => NOW, monotonic: () => mono.value },
    reads: { policy: (dir) => policyOf(readUpdatePolicy(dir), policy), driveRelease: readDriveRelease, rootApps, kitSupport: readKitSupport, buildDate: () => null },
    chooseFile: o.chooseFile ?? (async () => null),
    appendLog: appendUpdateLogLine,
    fs: { bundle: NODE_BUNDLE_FS, staging: stagingFs(drive, o), start: NODE_START_FS },
    startHook: step1,
    handoff: {
      step1,
      olderThanDrive: () => null,
      driveApp: () => driveApp,
      syncedFolder: async () => false,
      computer: () => COMPUTER,
      askTasks: async () => 'go-on',
      saveChanges: async () => 'go-on',
      tasksRunning: () => false,
      ...o.deps
    }
  })
  service.setHandoffQuit((armed) => void quits.push(armed))
  return { drive, service, quits, mono }
}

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
    if (key === 'olderThanDrive' || key === 'outcome' || key === 'lastAttempt' || key === 'updated') continue // T7.9 / later owners
    const got = key === 'handoff' ? s.handoff : drive[key]
    expect(got, `${label}: status ${key}`).toEqual(value)
  }
}

// ---- what a case says in words, by id

const OLDER = { olderThanDrive: () => ({ version: '1.2.0' }) }
const SYNCED_YES = { syncedFolder: async () => true }
const WORDS: Record<string, Options> = {
  'ord-restart-older-than-drive': { deps: OLDER },
  'ord-continue-older-than-drive': { deps: OLDER },
  'ord-restart-synced-folder': { deps: SYNCED_YES },
  'ord-continue-synced-folder-goes-on': { deps: SYNCED_YES },
  'ord-not-available-comes-before-synced-folder': { deps: SYNCED_YES },
  'ord-synced-folder-comes-before-pre-check': { deps: SYNCED_YES, faults: [{ op: 'open', path: 'updates/.write-probe', code: 'EROFS', syscall: 'open' }] },
  'ord-restart-question-935-let-it-finish': { deps: { askTasks: async () => 'aborted' } },
  'ord-restart-save-888-cancel-the-update': { deps: { saveChanges: async () => 'aborted' } },
  'ord-restart-question-935-go-on': {},
  'ord-other-refusal-between-writes-again': { policy: { install: 'managed', maxVersion: null } },
  'ord-abort-twice-one-line': { deps: { askTasks: async () => 'aborted' } },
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
    : null
  if (answer === null) throw new Error(`a channel this file does not call: ${channel}`)
  h.mono.value += 1_000
  return answer as unknown as Json
}

async function runCase(c: Case, o: Options = {}, expectAll: Expect = {}): Promise<void> {
  const words = WORDS[c.id] ?? {}
  const free = (c.host as { free?: number } | undefined)?.free
  const h = await setUp(c, { ...words, ...o, free, faults: [...(c.faults ?? []), ...(words.faults ?? []), ...(o.faults ?? [])] }, CHANGES[c.id])
  // "the same `continue` call a second time in this process": the first time, before the case's call.
  if (c.id === 'cap-b-same-refusal-twice-one-line') await h.service.handoff({ action: 'continue' })
  const calls = c.calls ?? [{ expect: { ...expectAll, ...c.expect } }]
  const tokens = new Map<string, string>()
  for (const [i, step] of calls.entries()) {
    const b = before(h)
    let channel = channelOf(c)
    let arg = argOf(c)
    if (c.calls !== undefined) {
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
  }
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
    const later: Record<string, string[]> = {
      'T7.9': ['tok-older-than-drive-yes-then-confirm', 'tok-older-than-drive-yes-then-abort', 'tok-older-than-drive-continue-token', 'of-null-older-than-drive'],
      'part B': ['busy-quit-cancelled-before-the-lock']
    }
    const ids = new Set([...TOKEN.token.sequences, ...TOKEN.busy.cases, ...OFFERS.matrix].map((c) => c.id))
    for (const [owner, list] of Object.entries(later)) for (const id of list) expect(ids.has(id), `${owner}: ${id}`).toBe(true)
    // Part A2 owns handoff/after-lock.json whole; part C the windows' keys (token.json `dialog`, `window`, `card`).
    expect(read<Json>('handoff/after-lock.json')).toBeTypeOf('object')
  })
})

// ---- the rows

describe('the argument (order.json `arguments`): own data properties only, never a getter', () => {
  const vectors = ORDER.arguments.vectors
  it.each(vectors.map((v, i) => [v.id ?? `vector ${i + 1}`, v] as const))('%s', async (_id, v) => {
    const drive = makeDrive()
    buildDrive(drive, entriesOf('staged'))
    const h = startService(drive)
    const arg = v.arg ?? v.argument
    const answer = await h.service.handoff(arg)
    const want = v.answer ?? (v.expect?.answer as string | undefined)
    if (want !== undefined) expect(answer.kind).toBe(want)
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
    const deps = (question: 'go-on' | 'aborted') => ({
      askTasks: async () => (asked.push('question'), question),
      saveChanges: async () => (asked.push('save'), 'go-on' as const)
    })
    await runCase(ORDER.cases.find((x) => x.id === 'ord-restart-all-checks-pass')!, { deps: deps('go-on') })
    expect(asked).toEqual(['question', 'save'])
    asked.length = 0
    await runCase(ORDER.cases.find((x) => x.id === 'ord-restart-question-935-let-it-finish')!, { deps: deps('aborted') })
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
  expect((await h.service.handoff(argOf(c))).kind).toBe('busy')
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
  it('kind 2\u{2019}s answers carry the verdict\u{2019}s parameter keys', async () => {
    const c = k2.cases.find((x) => x.id === 'rc2-needs-in-between')!
    const h = await setUp({ ...c, action: 'restart' }, {}, CHANGES[c.id])
    const answer = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { refusal: { params: Json } }
    expect(Object.keys(answer.refusal.params).sort()).toEqual([...c.params!].sort())
  })
  for (const section of ['notAsked', 'readFails', 'reHash', 'passes']) rowsOf(RECHECK[section]!.cases, (c) => runCase({ ...c, action: 'restart' }, {}, (RECHECK[section]!.expect ?? (section === 'reHash' ? k1.expect : {})) as Expect))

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
  const Q9 = 'the older-than-drive yes (T7.9, Q9)'
  rowsOf(TOKEN.token.sequences, async (c) => {
    if (c.id === 'tok-confirm-task-started-meanwhile') {
      // #935's case tested again at `confirm`: a task started after the question was answered.
      let running = false
      const h = await setUp(c, { deps: { tasksRunning: () => running } })
      const minted = (await h.service.handoff({ action: 'restart', version: '1.1.0' })) as unknown as { token: string }
      running = true
      const b = before(h)
      const answer = (await h.service.handoff({ action: 'confirm', confirmToken: minted.token })) as unknown as Json
      const last = c.calls!.at(-1)!.expect as Expect
      expectAnswer(answer, last, c.id)
      return expectEnd(h, b, last, c.id)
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
  }, {
    'tok-older-than-drive-yes-then-confirm': Q9,
    'tok-older-than-drive-yes-then-abort': Q9,
    'tok-older-than-drive-continue-token': Q9
  })
  it('exactly the three older-than-drive sequences are left, by one reason', () => {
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

describe('busy, the progress field and cancel while a hand-off call checks (token.json)', () => {
  /** A `restart` held at the re-hash's first member read (its checks before have run). */
  async function held(c: Case, action: 'restart' | 'continue' = 'restart'): Promise<{ h: Harness; g: Gate; call: Promise<Json> }> {
    const g = gate()
    const when = action === 'restart' ? (call: string, rel: string) => call === 'open' && rel.startsWith('updates/staging/1.1.0/files/') : (call: string, rel: string) => call === 'open' && rel.startsWith('updates/.write-probe')
    const h = await setUp({ ...c, drive: c.drive ?? { base: action === 'restart' ? 'staged' : 'applying' } }, { hold: { when, gate: g } })
    const call = h.service.handoff(action === 'restart' ? { action: 'restart', version: '1.1.0' } : { action: 'continue' }) as unknown as Promise<Json>
    await g.reached
    return { h, g, call }
  }

  for (const c of TOKEN.busy.cases) {
    if (c.id === 'busy-quit-cancelled-before-the-lock') {
      it.skip(`${c.id}: part B (the quit\u{2019}s own save)`, () => undefined)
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
      const { h, g, call } = await held(c, c.given?.includes('`continue`') ? 'continue' : 'restart')
      if (c.id === 'busy-status-import-stays-idle') {
        const s = await h.service.status()
        expect(s.import).toEqual({ state: 'idle' })
        expect(s.handoff).toMatchObject({ state: 'checking' })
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
    let ask!: (a: 'go-on' | 'aborted') => void
    const asked = gate()
    const h = startService(drive, { deps: { askTasks: () => new Promise((r) => ((ask = r), void asked.hit())) } })
    expect((await h.service.status()).handoff).toEqual(want.get('prog-idle'))
    const call = h.service.handoff({ action: 'restart', version: '1.1.0' })
    await asked.reached
    expect((await h.service.status()).handoff).toEqual(want.get('prog-asking'))
    ask('go-on')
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

  for (const c of TOKEN.cancel.cases)
    it(c.id, async () => {
      if (c.id === 'can-while-asking') {
        const drive = makeDrive()
        buildDrive(drive, caseEntries(c))
        let ask!: (a: 'go-on' | 'aborted') => void
        const asked = gate()
        const h = startService(drive, { deps: { askTasks: () => new Promise((r) => ((ask = r), void asked.hit())) } })
        const call = h.service.handoff({ action: 'restart', version: '1.1.0' })
        await asked.reached
        expect((await h.service.cancel()).kind).toBe(c.expect!.answer)
        ask('aborted')
        await call
        return
      }
      const { h, g, call } = await held(c, c.id === 'can-while-continue-checks' ? 'continue' : 'restart')
      const b = before(h)
      expect((await h.service.cancel()).kind).toBe(c.expect!.answer)
      g.release()
      const then = c.expect!.then as Expect & { handoffAnswer?: string }
      expect((await call).kind).toBe(then.handoffAnswer)
      await expectEnd(h, b, then, c.id)
    })
})

describe('the import refused by the synced-folder check, in its place (synced-folder.json `import`)', () => {
  rowsOf(SYNCED.import.cases, (c) => runCase({ ...c, call: { channel: 'updates:importFile' } }, { deps: SYNCED_YES, chooseFile: async () => (expect.unreachable('the file dialog opens'), null) }))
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
    expect(drive.offer, 'offer').toEqual(c.offer)
    if (c.staged !== undefined) expect(drive.staged, 'staged').toEqual(c.staged)
    if (c.inProgress !== undefined) expect(drive.inProgress, 'inProgress').toBe(c.inProgress)
  }, { 'of-null-older-than-drive': 'T7.9 (the older-than-drive check)' })
  rowsOf(OFFERS.importWhileInProgress.cases, (c) => runCase(c))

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

describe('the precondition (spawn.json `driveApp`)', () => {
  it.each(SPAWN.driveApp.vectors.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const env = (v.env ?? Object.fromEntries(Object.entries(v).filter(([k, x]) => /^[A-Z_]+$/.test(k) && typeof x === 'string'))) as Record<string, string>
    const bundle = typeof v.bundle === 'string' ? v.bundle : null
    expect(isDriveApp({ platform: v.os as NodeJS.Platform, root: v.root as string, env, bundle })).toBe(v.driveApp)
  })
})
