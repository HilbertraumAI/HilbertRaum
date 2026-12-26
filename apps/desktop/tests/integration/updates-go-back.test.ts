import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { dirname, join, sep } from 'node:path'
import { readUpdatePolicy, type UpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps, type DriveReleaseRead } from '../../src/main/services/updates/drive-release'
import { createStep1, handoffRequestOf, isDriveApp, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO } from '../../src/main/services/updates/handoff'
import type { AfterLockParts, HandoffControl, SpawnedChild } from '../../src/main/services/updates/handoff-spawn'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { olderThanDrive } from '../../src/main/services/updates/older-than-drive'
import { noticeRequestOf, UPDATE_NOTICE_CODES } from '../../src/main/services/updates/outcome'
import { createPostUpdateHook, type PostUpdateHook, type PostUpdateState, type PostUpdateSteps } from '../../src/main/services/updates/post-update'
import { NODE_RECONCILE_FS, type ReconcileFileSystem } from '../../src/main/services/updates/reconcile'
import { createUpdateService, NODE_BUNDLE_FS, NODE_START_FS, type ArmedHandoff, type UpdateService } from '../../src/main/services/updates/service'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import { IPC } from '../../src/shared/ipc'
import type { HandoffAnswer, UpdatesStatus } from '../../src/shared/updates/import-types'
import { tempRoot } from '../helpers/db-fixtures'
import { until, within } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners } from '../helpers/update-bundles'
import { keySet, semver } from '../helpers/update-inputs'

// App-update T7.5b part A ("Go back to version {n}": F-6, F-13, F-14, F-19, F-20 "P8 adds"; docs/app-updates.md §6.10
// "P8's \"Go back\" values", §8.5 "When \"Go back\" writes, and what", §5.4 "After a failed spawn" (P8 adds), §5.7
// `drive.goBack`, `offer` and `lastAttempt` (P8 adds), §5.8 "F-20 (P8 adds)"): main's side of "Go back", run by the update
// service of this process over a scratch drive and node:fs, against T8.0g's goldens tests/fixtures/updates/go-back/
// (bases, offered, answers, handoff-file, restore, after-lock), ../notices/outcome-p8.json, ../hook/order.json's or09 and
// ../import/f14-locked-channels.json's `pr8a` (and, T7.5b part B, ../offers/offers-p8.json's `matrix` on go-back's bases).
// Every expected value is read from a golden. The window's half of each case
// (its `window` keys: the press texts, the refusal lead line, the dialog and the box's keys) is part B's (the screens):
// tests/renderer/UpdatesGoBack.test.tsx, the box's keys tests/unit/update-service-deps.test.ts, named so by the census
// row at the end.
//
// The drive builder is this file's own (no shared helper: T7.1 rulings Q15, as updates-post-update.test.ts and
// updates-handoff.test.ts each keep theirs), over the go-back bases and the chain they extend (../hook/bases.json,
// ../confirm/cases.json). What a case says in words (the hook's state, a synced folder, a script that never starts) is
// the deps handed to the service (the hook's `state()`, the synced-folder check, the spawn), by the case's words; the
// post-update hook itself is real in gb04 and or09. On this host's system only: a case of another system is skipped.

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
type Entry = Json
type Entries = Map<string, Entry>

interface Fault {
  readonly op: string
  readonly path: string
  readonly code: string
  readonly syscall: string
}
interface Host {
  os?: Os | Os[]
  running?: string
  packaged?: boolean
  driveApp?: boolean
  keys?: string
  policy?: { install: string }
  workspace?: string
}
interface DriveSpec {
  base: string
  set?: Record<string, Entry | null>
}
interface CaseExpect {
  answer?: string
  answers?: string[]
  code?: string
  token?: string
  version?: string
  mac?: boolean
  log?: Array<string | { line: string; then: string[] }>
  logHead?: string[]
  noLinesOf?: string[]
  lastResult?: string[]
  contentRestored?: Record<string, number>
  contentRestoredLine?: string
  justBeforeTheSpawn?: Record<string, Json | string>
  lockBefore?: string[]
  after?: { paths?: Record<string, Json | string>; rest?: string }
  window?: unknown
  offered?: boolean
  hookLogIncludes?: string[]
  status?: { outcome: Json }
  then?: string
}
interface Case {
  id: string
  why?: string
  host?: Host
  drive?: DriveSpec
  bundle?: Record<string, string | null>
  atStart?: AtStart
  given?: string
  event?: { calls?: Array<{ action: string; token?: string }>; call?: { action: string }; faults?: Fault[]; given?: string; start?: boolean }
  expect: CaseExpect
  cases?: Array<{ host?: Host; set?: Record<string, Entry | null>; faults?: Fault[]; code?: string; answer?: string }>
}

const OS = process.platform as Os
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const golden = <T>(rel: string): T => JSON.parse(readFileSync(join(FIXTURES, ...rel.split('/')), 'utf8')) as T
const WORLD = golden<{ texts: Record<string, { text: string }>; tables: Record<string, { text: string }>; bundle: { entries: Record<string, string> } }>('owned-hashes/world.json')
const CONFIRM = golden<{ bases: Record<string, { entries: Record<string, Entry> }> }>('confirm/cases.json')
const HOOK_BASES = golden<{ bases: Record<string, { extends: string; entries: Record<string, Entry | null> }> }>('hook/bases.json')
const GO_BASES = golden<{ bases: Record<string, { extends: string; entries: Record<string, Entry | null> }>; record: { text: string }; recordAfterGoBack: { text: string } }>('go-back/bases.json')
const OFFERED = golden<{ cases: Case[] }>('go-back/offered.json')
const ANSWERS = golden<{ cases: Case[] }>('go-back/answers.json')
const HANDOFF_FILE = golden<{ cases: Case[] }>('go-back/handoff-file.json')
const RESTORE = golden<{ cases: Case[] }>('go-back/restore.json')
const AFTER_LOCK = golden<{ cases: Case[] }>('go-back/after-lock.json')
const OUTCOME_P8 = golden<{
  cases: Array<{ id: string; lines: string[]; drive: string | DriveSpec; faults?: Fault[]; given?: string; outcome: Json; lastAttempt?: Json; offer?: Json; window?: unknown }>
}>('notices/outcome-p8.json')
const ORDER = golden<{ cases: Case[] }>('hook/order.json')
const F14 = golden<{
  pr6a: string[]
  pr6b: string[]
  pr7b: Array<{ channel: string }>
  pr8a: Array<{ channel: string; actions?: string[]; finishedBy?: string[]; addsFields?: string[]; addsCodes?: string[]; codesCount?: number }>
}>('import/f14-locked-channels.json')

const SIGNERS = makeBundleSigners()
const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
const PIDS = { own: 41_001, parent: 41_000, dead: 41_999 }
const BOOT = 1_764_000_000
const COMPUTER = { os: OS, boot: BOOT }
const TOKEN16 = '0123456789abcdef'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const SCRIPT_OF: Record<Os, string> = { win32: 'apply.cmd', darwin: 'apply.sh', linux: 'apply.sh' }
/** The P8 lines of a "Go back" (record 6.10 "What it logs"); the hand-off's own lines are ../handoff/'s. */
const P8_EVENTS = ['go-back', 'release-written', 'content-restored']
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** The placeholders of the shared schema (../handoff/schema.md). */
const fill = (text: string): string =>
  text
    .replaceAll('{os}', OS)
    .replaceAll('{pid.dead}', String(PIDS.dead))
    .replaceAll('{pid}', String(PIDS.own))
    .replaceAll('{boot}', String(BOOT))
    .replaceAll('{script}', `updates/applying/${SCRIPT_OF[OS]}`)
    .replaceAll('<token16>', TOKEN16)

// ---- what a case says in words (the hook's state, by its words; the default: this process's hook passed (2b) and ended)

const PASSED: PostUpdateState = { hook: true, perDrive: 'ended', saveEnded: true, appDamaged: null }
const PART_RUNS_AFTER_2B: PostUpdateState = { hook: true, perDrive: 'running', saveEnded: true, appDamaged: null }
const BEFORE_2B: PostUpdateState = { hook: true, perDrive: 'running', saveEnded: false, appDamaged: null }
const NOT_RUN: PostUpdateState = { hook: false, perDrive: 'not-run', saveEnded: false, appDamaged: null }
/** go17, go18 (C22; T8.8a fix round 1, K10): the start failed, so no hook runs in this process, and main told the service
 *  (`startFailed`, as index.ts does right after the runner's answer: backend-start-wiring.test.ts pins that call). */
const FAILED_START_GIVEN = "this process's start failed (the start-failure card): no hook runs in this process"
const HOOK_GIVEN: Record<string, PostUpdateState> = {
  [FAILED_START_GIVEN]: NOT_RUN,
  "this process's hook has passed (2b) and its per-drive part still runs": PART_RUNS_AFTER_2B,
  "this process's hook runs and has not yet ended (2b)": BEFORE_2B,
  "this process's hook ended (2b) with a failed save (content-saved result=failed)": PASSED,
  "this process's hook has not ended (2b)": BEFORE_2B
}
/** go02: this system has not confirmed and does not confirm at this start, so its hook's trigger never held. */
const HOOK_BY_ID: Record<string, PostUpdateState> = { 'go02-another-systems-confirmation': NOT_RUN }
const SYNCED_GIVEN = "the app's synced-folder check answers that the root is synced (../handoff/synced-folder.json)"
const NO_ACK_GIVEN = 'the script is spawned and never writes updates/applying/started'
/** gb03: the words of its `atStart` (cap.json's `cap-b-*` rows), which the harness builds (makeWorld). */
const AT_START_GIVEN = 'finish-3 came after the start step; before it one try was left, so step (1) left the folder'

// ---- the world: the bundle under <resources>, the drive

const at = (root: string, rel: string): string => join(root, ...rel.split('/'))
const scriptBytes = (name: string): Buffer => Buffer.from(`# ${name} of the running version (T7.5b)\n`, 'utf8')
function textBytes(name: string): Buffer {
  const text = WORLD.texts[name]
  if (text === undefined) throw new Error(`no world text ${name}`)
  return Buffer.from(text.text, 'utf8')
}
function bundleBytes(value: string): Buffer {
  const table = /^\{table:(.+)\}$/.exec(value)
  if (table) return Buffer.from(WORLD.tables[table[1]!]!.text, 'utf8')
  const script = /^\{script:(.+)\}$/.exec(value)
  if (script) return scriptBytes(script[1]!)
  return textBytes(value)
}

function setEntry(entries: Entries, rawPath: string, entry: Entry | null): void {
  const path = fill(rawPath)
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (entry !== null) entries.set(path, entry)
}
/** A base by its reference: `ready`/`back-folder` (this folder's), `../hook/bases.json#<name>`, `../go-back/bases.json#<name>`
 *  or `../confirm/cases.json#bases.<name>`, with every base it extends. */
function chainOf(ref: string): Entries {
  const confirmed = /^\.\.\/confirm\/cases\.json#bases\.(.+)$/.exec(ref)
  if (confirmed) {
    const out: Entries = new Map()
    for (const [path, entry] of Object.entries(CONFIRM.bases[confirmed[1]!]!.entries)) setEntry(out, path, entry)
    return out
  }
  const hook = /^\.\.\/hook\/bases\.json#(.+)$/.exec(ref)
  const goBack = /^\.\.\/go-back\/bases\.json#(.+)$/.exec(ref)
  const name = hook?.[1] ?? goBack?.[1] ?? ref
  const b = hook ? HOOK_BASES.bases[name] : (GO_BASES.bases[name] ?? (goBack === null ? HOOK_BASES.bases[name] : undefined))
  if (b === undefined) throw new Error(`no base ${ref}`)
  const parent = hook && !b.extends.startsWith('..') ? `../hook/bases.json#${b.extends}` : b.extends
  const out = chainOf(parent)
  for (const [path, entry] of Object.entries(b.entries)) setEntry(out, path, entry)
  return out
}

function entryBytes(entry: Entry, base: Entries): Buffer {
  if (typeof entry.t === 'string') return textBytes(entry.t)
  if (typeof entry.script === 'string') return scriptBytes(entry.script)
  if (typeof entry.file === 'string') return Buffer.from(`file ${entry.file}\n`, 'latin1')
  if (typeof entry.text === 'string') return Buffer.from(fill(entry.text), 'utf8')
  if (Array.isArray(entry.lines)) return Buffer.from((entry.lines as string[]).map((line) => `${fill(line)}\n`).join(''), 'utf8')
  if (entry.empty === true) return Buffer.alloc(0)
  if (typeof entry.bundle === 'string') return bundleBytes(WORLD.bundle.entries[entry.bundle]!)
  if (typeof entry.envelope === 'object' && entry.envelope !== null) {
    const spec = entry.envelope as { version: string; signer: 'embedded' | 'unknown'; lists: string[] }
    const files = spec.lists.map((name) => {
      const bytes = entryBytes(base.get(name)!, base)
      return { name, size: bytes.length, sha256: sha256(bytes) }
    })
    const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version: spec.version, issued: '2026-11-20T08:00:00Z', files }
    return envelopeBytes(Buffer.from(JSON.stringify(payload)), { sign: spec.signer === 'embedded' ? 'test' : 'other' }, SIGNERS)
  }
  if (typeof entry.record === 'object' && entry.record !== null) {
    const record = { ...(entry.record as Json) }
    if (typeof record.files === 'string') record.files = []
    return Buffer.from(`${JSON.stringify(record, null, 2)}\n`, 'utf8')
  }
  throw new Error(`an entry this harness does not build: ${JSON.stringify(entry)}`)
}

interface World {
  readonly dir: string
  readonly root: string
  readonly resources: string
  /** Puts the case's drive in place once the start step has ended (the shared schema's `atStart`); nothing without it. */
  readonly afterStart: () => void
}

/** The shared schema's `atStart` (../handoff/schema.md): how the start step of the case's process met the drive. */
interface AtStart {
  folder: 'absent' | 'left'
  reason?: string
  set?: Record<string, Entry | null>
}

const byPath = ([a]: [string, Entry], [b]: [string, Entry]): number => (a < b ? -1 : a > b ? 1 : 0)

/** `entries` on `root`, in path order: a junction, a second name of a file (after every file), or a file. */
function writeEntries(root: string, entries: Array<[string, Entry]>, base: Entries): void {
  const later: Array<[string, Entry]> = []
  for (const [path, entry] of [...entries].sort(byPath)) {
    const target = at(root, path)
    if (typeof entry.junction === 'string') {
      mkdirSync(dirname(target), { recursive: true })
      mkdirSync(at(root, entry.junction), { recursive: true })
      symlinkSync(at(root, entry.junction), target, 'junction')
    } else if (typeof entry.hardLinkOf === 'string') later.push([path, entry])
    else {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, entryBytes(entry, base))
    }
  }
  for (const [path, entry] of later) {
    mkdirSync(dirname(at(root, path)), { recursive: true })
    linkSync(at(root, entry.hardLinkOf as string), at(root, path))
  }
}

function makeWorld(drive: DriveSpec | string, set: Record<string, Entry | null> = {}, bundle: Record<string, string | null> = {}, atStart?: AtStart): World {
  const dir = tempRoot('go-back')
  const root = join(dir, 'drive')
  const resources = join(dir, 'resources')
  mkdirSync(root)
  const bundled = new Map<string, string | null>(Object.entries(WORLD.bundle.entries))
  for (const [path, change] of Object.entries(bundle)) bundled.set(path, change)
  for (const [path, value] of bundled) {
    if (value === null) continue
    mkdirSync(dirname(at(resources, path)), { recursive: true })
    writeFileSync(at(resources, path), bundleBytes(value))
  }
  const spec = typeof drive === 'string' ? { base: drive } : drive
  const base = chainOf(spec.base)
  const entries = new Map(base)
  for (const [path, entry] of Object.entries({ ...(spec.set ?? {}), ...set })) setEntry(entries, path, entry)
  // As updates-handoff.test.ts's setUp: the start step meets the drive as `atStart` says, and the paths that differ are
  // put as the case has them when it has ended.
  const atStartEntries = new Map(entries)
  if (atStart?.folder === 'absent') setEntry(atStartEntries, 'updates/applying', null)
  for (const [path, entry] of Object.entries(atStart?.set ?? {})) setEntry(atStartEntries, path, entry)
  writeEntries(root, [...atStartEntries], base)
  const afterStart = (): void => {
    if (atStart === undefined) return
    const changed = [...new Set([...atStartEntries.keys(), ...entries.keys()])].filter((k) => JSON.stringify(atStartEntries.get(k)) !== JSON.stringify(entries.get(k))).sort()
    for (const path of [...changed].reverse()) rmSync(at(root, path), { recursive: true, force: true })
    writeEntries(root, changed.flatMap((path): Array<[string, Entry]> => (entries.has(path) ? [[path, entries.get(path)!]] : [])), base)
  }
  return { dir, root, resources, afterStart }
}

/** Every entry under `root`: a folder, a link with its target, or a file with its number of names and its SHA-256. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string, rel: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      const key = rel === '' ? name : `${rel}/${name}`
      const stats = lstatSync(path)
      if (stats.isSymbolicLink()) out.set(key, `link ${readlinkSync(path)}`)
      else if (stats.isDirectory()) {
        out.set(key, 'dir')
        walk(path, key)
      } else out.set(key, `file ${stats.nlink} ${sha256(readFileSync(path))}`)
    }
  }
  walk(root, '')
  return out
}
const under = (key: string, path: string): boolean => key === path || key.startsWith(`${path}/`)
const subtree = (snap: Map<string, string>, path: string): string[] => [...snap].filter(([key]) => under(key, path)).map(([key, value]) => `${key} ${value}`).sort()

// ---- the service on the world

/** The case's faults on the drive's and the bundle's node:fs calls (`<resources>/…` names a bundle path), and the row's
 *  holds (the real hook's rows: or09). */
function faultyFs(w: World, faults: readonly Fault[], holds: Array<{ op: string; path: string; arrive: () => void; held: Promise<void> }> = []): ReconcileFileSystem {
  const relOf = (path: string): string | null => {
    if (path.startsWith(w.root + sep)) return path.slice(w.root.length + 1).split(sep).join('/')
    if (path.startsWith(w.resources + sep)) return `<resources>/${path.slice(w.resources.length + 1).split(sep).join('/')}`
    return null
  }
  const fault = (op: string, path: string): Error | null => {
    const rel = relOf(path)
    const f = faults.find((x) => x.op === op && rel !== null && fill(x.path) === rel)
    return f === undefined ? null : Object.assign(new Error(`injected ${f.code}`), { code: f.code, syscall: f.syscall })
  }
  const hold = async (op: string, path: string): Promise<void> => {
    const h = holds.find((x) => x.op === op && relOf(path) === x.path)
    if (h === undefined) return
    h.arrive()
    await h.held
  }
  const real = NODE_RECONCILE_FS
  return {
    ...real,
    lstat: async (path) => {
      const e = fault('lstat', path)
      if (e) throw e
      return real.lstat(path)
    },
    readdir: async (path) => {
      const e = fault('readdir', path)
      if (e) throw e
      return real.readdir(path)
    },
    open: async (path, flags) => {
      await hold('open', path)
      const e = fault('open', path)
      if (e) throw e
      const handle = await real.open(path, flags)
      const readFault = fault('read', path)
      if (readFault === null) return handle
      return {
        ...handle,
        read: async () => {
          throw readFault
        },
        stat: () => handle.stat(),
        close: () => handle.close()
      } as typeof handle
    },
    rename: async (from, to) => {
      await hold('rename', to)
      const e = fault('rename', from)
      if (e) throw e
      return real.rename(from, to)
    }
  }
}

function policyOf(base: UpdatePolicy, p: Host['policy']): UpdatePolicy {
  return p === undefined ? base : { ...base, install: p.install as UpdatePolicy['install'] }
}

/** The record's reader, as the service is handed it, with the case's `read` fault on the record (no syscall: the reader
 *  keeps the errno token only, record 6.10 "What it logs"). */
function recordReader(faults: readonly Fault[]): (root: string) => DriveReleaseRead {
  const f = faults.find((x) => x.op === 'read' && x.path === 'config/drive-release.json')
  return (root) => (f === undefined ? readDriveRelease(root) : { kind: 'unreadable', code: f.code })
}

interface Harness {
  readonly w: World
  readonly service: UpdateService
  readonly quits: ArmedHandoff[]
  /** The drive at each spawn, before the "script" ran. */
  readonly spawned: Array<Map<string, string>>
  /** The direction each helper-blocked box was told. */
  readonly boxes: Array<string | undefined>
  readonly mono: { value: number }
  hookState: PostUpdateState
  readonly hookRuns: Array<Promise<void>>
}

interface StartOptions {
  host?: Host
  faults?: Fault[]
  given?: string
  hookState?: PostUpdateState
  /** The real post-update hook (gb04, or09), with these holds on its node:fs calls. T8.5a (a recorded setup change):
   *  and these steps (3), (5a), (5b) (brief-notes r3 N5's row). _Was:_ the holds alone, no steps. */
  realHook?: { holds?: Array<{ op: string; path: string; arrive: () => void; held: Promise<void> }>; steps?: PostUpdateSteps }
}

function startService(w: World, o: StartOptions = {}): Harness {
  const host = o.host ?? {}
  const running = host.running ?? '1.1.0'
  const faults = o.faults ?? []
  const appAt = host.driveApp === false ? join(w.dir, 'elsewhere') : w.root
  const env: NodeJS.ProcessEnv =
    host.packaged === false
      ? {}
      : OS === 'win32'
        ? { PORTABLE_EXECUTABLE_FILE: join(appAt, `HilbertRaum-${running}-portable.exe`) }
        : OS === 'linux'
          ? { APPIMAGE: join(appAt, `HilbertRaum-${running}.AppImage`) }
          : {}
  const bundle = OS === 'darwin' && host.packaged !== false ? join(appAt, 'HilbertRaum.app') : null
  const driveApp = (): boolean => isDriveApp({ platform: OS, root: w.root, env, bundle })
  const step1 = createStep1({
    platform: OS,
    computer: () => COMPUTER,
    pids: { own: PIDS.own, parent: PIDS.parent },
    driveApp,
    signal: () => 'dead',
    delay: async () => undefined,
    sync: NODE_APPLYING_SYNC_IO,
    io: NODE_APPLYING_IO
  })
  const fs = faultyFs(w, faults)
  const mono = { value: 1_000 }
  const quits: ArmedHandoff[] = []
  const spawned: Array<Map<string, string>> = []
  const boxes: Array<string | undefined> = []
  const hookRuns: Array<Promise<void>> = []
  // Set at the end, before any call can read it: the stand-in hook's `state` reads the harness's `hookState`, which a
  // row may change after the start.
  let h: Harness
  let postUpdate: PostUpdateHook
  if (o.realHook !== undefined) {
    // T8.8a fix round 1, K3 (a recorded setup change): `app.isPackaged` as the case's host has it, as "Go back"'s deps
    // below take it. _Was:_ no `packaged`.
    const made = createPostUpdateHook({
      packaged: host.packaged !== false,
      resourcesPath: w.resources,
      bundledManifestsDir: join(w.resources, 'model-manifests'),
      fs: faultyFs(w, [], o.realHook.holds ?? []),
      steps: o.realHook.steps
    })
    postUpdate = {
      run: (input) => {
        const run = made.run(input)
        hookRuns.push(run)
        return run
      },
      state: () => made.state()
    }
  } else postUpdate = { run: async () => undefined, state: () => h.hookState }
  const spawnFault = faults.find((f) => f.op === 'spawn')
  const parts: AfterLockParts = {
    pid: PIDS.own,
    env: () => ({ SystemRoot: 'C:\\Windows', PATH: '/usr/bin:/bin' }),
    stat: async () => ({ isFile: () => true, mode: 0o100755 }),
    delay: async (ms) => {
      mono.value += ms
    },
    box: async (_signal, direction) => {
      boxes.push(direction)
    },
    spawn: (_file, _args, options) => {
      spawned.push(snapshot(w.root))
      const child = new EventEmitter() as EventEmitter & { pid?: number }
      if (spawnFault !== undefined) {
        process.nextTick(() => child.emit('error', Object.assign(new Error('injected'), { code: spawnFault.code, syscall: spawnFault.syscall })))
        return child as unknown as SpawnedChild
      }
      if (o.given !== NO_ACK_GIVEN) writeFileSync(join(options.cwd, 'started'), '')
      child.pid = 7_003
      process.nextTick(() => child.emit('spawn'))
      return child as unknown as SpawnedChild
    }
  }
  const older = olderThanDrive({ platform: OS, runningVersion: semver(running), rootApps: rootApps(w.root) })
  const service = createUpdateService({
    paths: { rootPath: w.root, configPath: join(w.root, 'config'), isPreparedDrive: existsSync(join(w.root, 'config', 'drive.json')) },
    keys: host.keys === 'empty' ? [] : KEYS,
    runningVersion: semver(running),
    host: { platform: OS, osVersion: () => (OS === 'linux' ? null : '10.0.26300'), glibc: () => (OS === 'linux' ? '2.39' : null), uiLanguage: () => 'en' },
    clock: { now: () => Date.parse('2026-12-19T10:00:00Z'), monotonic: () => mono.value },
    reads: { policy: (dir) => policyOf(readUpdatePolicy(dir), host.policy), driveRelease: recordReader(faults), rootApps, kitSupport: readKitSupport, buildDate: () => null },
    chooseFile: async () => null,
    appendLog: appendUpdateLogLine,
    fs: { bundle: NODE_BUNDLE_FS, staging: fs, start: NODE_START_FS },
    startHook: step1,
    handoff: {
      step1,
      olderThanDrive: () => older,
      driveApp,
      syncedFolder: async () => o.given === SYNCED_GIVEN,
      computer: () => COMPUTER,
      afterLock: parts,
      goBack: { packaged: host.packaged !== false, resourcesPath: w.resources, bundledManifestsDir: join(w.resources, 'model-manifests'), fs }
    },
    postUpdate
  })
  if (o.given === FAILED_START_GIVEN) service.startFailed()
  service.setHandoffQuit((armed) => void quits.push(armed))
  service.setHandoffQuestions({ askTasks: async () => ({ kind: 'go-on', agreed: [] }), saveChanges: async () => 'go-on', tasksRunning: () => false })
  h = { w, service, quits, spawned, boxes, mono, hookState: o.hookState ?? PASSED, hookRuns }
  return h
}

const RUNNING: HandoffControl = { endAsked: () => false, spawned: () => undefined, exited: () => false }

const hostsOf = (host: Host | undefined): Os[] => (host?.os === undefined ? ['win32', 'darwin', 'linux'] : Array.isArray(host.os) ? host.os : [host.os])

function logLines(w: World): string[] {
  let bytes: Buffer
  try {
    bytes = readFileSync(at(w.root, 'updates/update.log'))
  } catch {
    return []
  }
  return bytes
    .toString('latin1')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.replace(/ t=\S+$/, ''))
}
function resultLines(w: World): string[] {
  try {
    return readFileSync(at(w.root, 'updates/last-result.txt'), 'latin1').split('\n').filter((line) => line !== '')
  } catch {
    return []
  }
}
const tokenShape = (line: string): string => line.replace(/^(helper-blocked \S+ )[0-9a-f]{16}( )/, `$1${TOKEN16}$2`)

/** `log` entries: a line, or a line that goes on with the named fields (`key=value`: that value). */
function expectLog(actual: string[], want: CaseExpect['log'], label: string): void {
  expect(actual.length, `${label}: the lines ${JSON.stringify(actual)}`).toBe(want!.length)
  want!.forEach((entry, i) => {
    if (typeof entry === 'string') expect(actual[i], label).toBe(fill(entry))
    else {
      const head = fill(entry.line)
      expect(actual[i]!.startsWith(head), `${label}: ${actual[i]} starts ${head}`).toBe(true)
      const rest = actual[i]!.slice(head.length).trim().split(' ').filter((f) => f !== '')
      expect(rest.map((f) => (entry.then.some((t) => t.includes('=')) ? f : f.split('=')[0])), label).toEqual(entry.then)
    }
  })
}

function checkPath(label: string, root: string, snap: Map<string, string>, before: Map<string, string>, path: string, want: Json | string, w: World): void {
  const atPath = `${label}: ${path}`
  if (want === 'absent') expect(subtree(snap, path), `${atPath} absent`).toEqual([])
  else if (want === 'unchanged') expect(subtree(snap, path), `${atPath} unchanged`).toEqual(subtree(before, path))
  else if (typeof want === 'string') throw new Error(`${atPath}: a word this harness does not check: ${want}`)
  else if (typeof want.t === 'string') expect(snap.get(path), `${atPath} the text ${want.t}`).toBe(`file 1 ${sha256(textBytes(want.t))}`)
  else if (typeof want.text === 'string') expect(snap.get(path), `${atPath} its bytes`).toBe(`file 1 ${sha256(Buffer.from(fill(want.text), 'utf8'))}`)
  else if (Array.isArray(want.lines)) {
    expect(want.eol, atPath).toBe('lf')
    expect(snap.get(path), `${atPath} its lines`).toBe(`file 1 ${sha256(Buffer.from((want.lines as string[]).map((l) => `${fill(l)}\n`).join(''), 'utf8'))}`)
  } else if (want.empty === true) expect(snap.get(path), `${atPath} empty`).toBe(`file 1 ${sha256(Buffer.alloc(0))}`)
  else if (typeof want.sameBytesAs === 'string') {
    const from = (want.sameBytesAs as string).replace('<resources>/', '')
    expect(snap.get(path), `${atPath} the bytes of ${want.sameBytesAs}`).toBe(`file 1 ${sha256(readFileSync(at(w.resources, from)))}`)
  } else throw new Error(`${atPath}: a value this harness does not check: ${JSON.stringify(want)}`)
  void root
}

async function call(h: Harness, argument: Json): Promise<HandoffAnswer> {
  return h.service.handoff(argument)
}

/** One case: the start, its calls in order (a redeemed `confirm` then hands off after a `clean` lock), its end. */
async function runCase(c: Case, extra: { set?: Record<string, Entry | null>; host?: Host; faults?: Fault[] } = {}): Promise<{ h: Harness; answers: HandoffAnswer[]; before: Map<string, string>; atQuit: Map<string, string> | null; logBefore: number; resultBefore: number }> {
  const host = { ...c.host, ...extra.host }
  const faults = [...(c.event?.faults ?? []), ...(extra.faults ?? [])]
  const w = makeWorld(c.drive ?? { base: 'ready' }, extra.set ?? {}, c.bundle ?? {}, c.atStart)
  const given = c.given ?? c.event?.given
  const hookState = HOOK_BY_ID[c.id] ?? (given !== undefined ? HOOK_GIVEN[given] : undefined)
  const h = startService(w, { host, faults, given, hookState })
  await h.service.status()
  w.afterStart()
  h.mono.value += 1_000
  const before = snapshot(w.root)
  const logBefore = logLines(w).length
  const resultBefore = resultLines(w).length
  const calls = c.event?.calls ?? [c.event?.call ?? { action: 'back' }]
  const answers: HandoffAnswer[] = []
  let token = ''
  let atQuit: Map<string, string> | null = null
  for (const step of calls) {
    const answer = step.action === 'confirm' || step.action === 'abort' ? await call(h, { action: step.action, confirmToken: token }) : await call(h, { action: step.action })
    answers.push(answer)
    if (answer.kind === 'confirm') token = answer.token
    if (answer.kind === 'quitting') {
      atQuit = snapshot(w.root)
      await within(h.quits.at(-1)!.afterLock('clean', RUNNING), `${c.id}: the hand-off after the lock`)
    }
  }
  return { h, answers, before, atQuit, logBefore, resultBefore }
}

async function expectEnd(c: Case, r: Awaited<ReturnType<typeof runCase>>): Promise<void> {
  const e = c.expect
  const { h, answers, before } = r
  const label = c.id
  const last = answers.at(-1)!
  if (e.answers !== undefined) expect(answers.map((a) => a.kind), label).toEqual(e.answers)
  if (e.answer !== undefined) expect(last.kind, `${label}: ${JSON.stringify(last)}`).toBe(e.answer)
  if (e.code !== undefined) expect(last.kind === 'refused' ? last.refusal.code : null, label).toBe(e.code)
  if (e.token === '<uuid>') expect(last.kind === 'confirm' ? last.token : '', label).toMatch(UUID)
  if (e.version !== undefined) expect(last.kind === 'confirm' ? last.version : null, label).toBe(e.version)
  if (e.mac !== undefined) expect(last.kind === 'confirm' ? last.mac : null, label).toBe(e.mac)
  const appended = logLines(h.w).slice(r.logBefore)
  if (e.log !== undefined) {
    const p8 = c.expect.justBeforeTheSpawn !== undefined || RESTORE.cases.includes(c) ? appended.filter((l) => P8_EVENTS.includes(l.split(' ')[2]!)) : appended
    expectLog(p8, e.log, `${label}: update.log`)
  }
  const p8Lines = appended.filter((l) => P8_EVENTS.includes(l.split(' ')[2]!))
  if (e.logHead !== undefined) expect(p8Lines.slice(0, e.logHead.length), label).toEqual(e.logHead.map(fill))
  if (e.noLinesOf !== undefined) for (const event of e.noLinesOf) expect(appended.filter((l) => l.split(' ')[2] === event), `${label}: no ${event}`).toEqual([])
  if (e.contentRestored !== undefined) {
    const line = p8Lines.find((l) => l.split(' ')[2] === 'content-restored')
    const counts = Object.fromEntries((line ?? '').split(' ').slice(4).map((f) => f.split('=') as [string, string]))
    expect(Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number(v)])), `${label}: ${line}`).toEqual(e.contentRestored)
  }
  if (e.lastResult !== undefined) expect(resultLines(h.w).slice(r.resultBefore).map(tokenShape), `${label}: last-result.txt`).toEqual(e.lastResult.map(fill))
  if (e.justBeforeTheSpawn !== undefined) {
    expect(h.spawned.length, `${label}: one spawn`).toBe(1)
    for (const [path, want] of Object.entries(e.justBeforeTheSpawn)) checkPath(`${label} just before the spawn`, h.w.root, h.spawned[0]!, before, fill(path), want, h.w)
  }
  if (e.lockBefore !== undefined) {
    // Written after the teardown and the lock: unchanged when the quit was armed, changed just before the spawn.
    for (const path of e.lockBefore) {
      expect(subtree(r.atQuit!, path), `${label}: ${path} before the lock`).toEqual(subtree(before, path))
      expect(subtree(h.spawned[0]!, path), `${label}: ${path} after the lock`).not.toEqual(subtree(before, path))
    }
  }
  const now = snapshot(h.w.root)
  for (const [path, want] of Object.entries(e.after?.paths ?? {})) checkPath(`${label} after`, h.w.root, now, before, fill(path), want, h.w)
  if (e.after?.rest === 'unchanged') {
    const named = Object.keys(e.after.paths ?? {}).map(fill)
    const keep = (snap: Map<string, string>): string[] =>
      [...snap].filter(([key]) => key !== 'updates/update.log' && !named.some((p) => under(key, p))).map(([key, value]) => `${key} ${value}`).sort()
    expect(keep(now), `${label}: the rest of the drive`).toEqual(keep(before))
  }
}

const runnable = (host: Host | undefined): boolean => hostsOf(host).includes(OS)

// ---- the rows

describe('F-14 (P8 adds) and 5.7: drive.goBack, when "Go back" is offered (go-back/offered.json; record 6.10 "When it is offered")', () => {
  it.for(OFFERED.cases.map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    if (!runnable(c.host)) ctx.skip()
    const w = makeWorld(c.drive!, {}, c.bundle ?? {})
    const h = startService(w, { host: c.host, given: c.given, hookState: HOOK_BY_ID[c.id] ?? (c.given !== undefined ? HOOK_GIVEN[c.given] : undefined) })
    const status = await h.service.status()
    const drive = status.drive as Extract<UpdatesStatus['drive'], { kind: 'prepared' }>
    if (status.drive.kind !== 'prepared') {
      expect(c.expect.offered, `${c.id}: no prepared drive, nothing offered`).toBe(false)
      return
    }
    expect(drive.goBack, c.id).toEqual(c.expect.offered === true ? { version: c.expect.version } : null)
  })
})

describe('"Go back"\u{2019}s answers before the lock (go-back/answers.json; record 6.10 "Its answers before the lock", 8.5 "When \\"Go back\\" writes")', () => {
  it.for(ANSWERS.cases.filter((c) => c.cases === undefined).map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    if (!runnable(c.host)) ctx.skip()
    await expectEnd(c, await runCase(c))
  })

  const ga19 = ANSWERS.cases.find((c) => c.id === 'ga19-first-applies-decides')!
  it.for(ga19.cases!.map((v, i) => [`ga19 variant ${i + 1}`, v] as const))('%s: the first that applies decides', async ([label, v], ctx) => {
    if (!runnable(v.host)) ctx.skip()
    const r = await runCase({ ...ga19, id: label, cases: undefined, expect: {} }, { host: v.host, set: v.set, faults: v.faults })
    const answer = r.answers.at(-1)!
    if (v.code !== undefined) expect(answer.kind === 'refused' ? answer.refusal.code : answer.kind, label).toBe(v.code)
    else expect(answer.kind, label).toBe(v.answer)
  })

  // The record's order between the steps ga19 holds no pair of (its three pairs: the offer before not-drive-app,
  // not-drive-app and the pre-check before the policy): each step against the next, both applying, built from the
  // goldens' own cases (ga06, ga07, ga08, ga09, ga10, ga14, ga16).
  const answersCase = (id: string): Case => ANSWERS.cases.find((c) => c.id === id)!
  const CAP_LINES = answersCase('ga08-failed-hand-off-count').drive!.set!
  const READ_ONLY = answersCase('ga09-read-only').event!.faults!
  const RECORD_UNREADABLE = answersCase('ga10-record-unreadable').event!.faults!
  const SCRIPT_UNREADABLE = answersCase('ga16-script-read-fails').event!.faults!
  const MANAGED: Host = { policy: { install: 'managed' } }
  it.each<[string, Pick<Case, 'host' | 'drive' | 'given'> & { faults?: Fault[] }, string]>([
    ['not-drive-app before in-progress', { host: { driveApp: false }, drive: { base: 'back-folder' } }, 'UPD-NOT-DRIVE-APP'],
    ['in-progress before synced-folder', { drive: { base: 'back-folder' }, given: SYNCED_GIVEN }, 'UPD-IN-PROGRESS'],
    ['synced-folder before the failed-hand-off count', { drive: { base: 'ready', set: CAP_LINES }, given: SYNCED_GIVEN }, 'UPD-SYNCED-FOLDER'],
    ['the failed-hand-off count before the pre-check', { drive: { base: 'ready', set: CAP_LINES }, faults: READ_ONLY }, 'UPD-HELPER-BLOCKED'],
    ['the pre-check before the record check', { drive: { base: 'ready' }, faults: [...READ_ONLY, ...RECORD_UNREADABLE] }, 'UPD-DRIVE-READ-ONLY'],
    ['the record check before the policy', { host: MANAGED, drive: { base: 'ready' }, faults: RECORD_UNREADABLE }, 'UPD-CANT-WRITE-DRIVE'],
    ['the policy before the scripts\u{2019} read', { host: MANAGED, drive: { base: 'ready' }, faults: SCRIPT_UNREADABLE }, 'UPD-POLICY-MANAGED']
  ])('record 6.10 "in this order": %s', async (label, setup, code) => {
    const r = await runCase({ id: label, host: setup.host, drive: setup.drive, given: setup.given, event: { faults: setup.faults }, expect: {} })
    const answer = r.answers.at(-1)!
    expect(answer.kind === 'refused' ? answer.refusal.code : answer.kind, label).toBe(code)
  })
})

describe('F-6 (P8 adds): handoff.txt of "Go back" and of "Continue going back" (go-back/handoff-file.json)', () => {
  it.for(HANDOFF_FILE.cases.map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    if (!runnable(c.host)) ctx.skip()
    await expectEnd(c, await runCase(c))
  })
})

describe('6.10 "Who puts it back", 8.5 "When \\"Go back\\" writes": the record and the content set after the lock (go-back/restore.json)', () => {
  it.for(RESTORE.cases.map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    if (!runnable(c.host)) ctx.skip()
    const r = await runCase(c)
    await expectEnd(c, r)
    if (c.id === 'gr07-saved-txt-of-another-version') {
      // The ruling's default (T8.0g stop-rulings "Other open marks"; 8.5 "logs a line only when it writes or fails"): a
      // restore that reads nothing logs no line.
      expect(logLines(r.h.w).filter((l) => l.split(' ')[2] === 'content-restored'), c.id).toEqual([])
    }
  })
})

describe('F-20 (P8 adds): a reverse apply\u{2019}s helper-blocked line and what a "Go back" that did not move the apps leaves (go-back/after-lock.json)', () => {
  it.for(AFTER_LOCK.cases.filter((c) => c.event?.start !== true).map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    if (!runnable(c.host)) ctx.skip()
    const r = await runCase(c)
    await expectEnd(c, r)
    // The box of the same run is told the action (record 5.4 "After a failed spawn" (P8 adds): "main knows the action");
    // its keys (`main.dialog.goBackBlocked.*`) are read by update-service-deps.test.ts.
    if ((c.expect.window as { box?: unknown } | undefined)?.box !== undefined) expect(r.h.boxes, c.id).toEqual(['back'])
  })

  it('gb04-next-start: the next start\u{2019}s hook runs again and the notice is UPD-GO-BACK-BLOCKED with { to, retry }', async () => {
    const c = AFTER_LOCK.cases.find((x) => x.id === 'gb04-next-start')!
    const w = makeWorld(c.drive!)
    const h = startService(w, { realHook: {} })
    await within(h.service.confirmAtWindowUp(), 'gb04: the confirmation')
    await within(Promise.all(h.hookRuns), 'gb04: the hook', 20_000)
    const lines = logLines(w)
    for (const line of c.expect.hookLogIncludes!) expect(lines, 'gb04: the hook\u{2019}s lines').toContain(fill(line))
    const status = await h.service.status()
    expect(status.drive.kind === 'prepared' ? status.drive.outcome : null, 'gb04').toEqual(c.expect.status!.outcome)
  })
})

describe('F-20 (P8 adds): status.drive.outcome, lastAttempt and offer of a reverse apply\u{2019}s line (notices/outcome-p8.json)', () => {
  it.for(OUTCOME_P8.cases.map((c) => [c.id, c] as const))('%s', async ([, c]) => {
    const spec = typeof c.drive === 'string' ? { base: c.drive } : c.drive
    const w = makeWorld(spec, { 'updates/last-result.txt': { text: c.lines.map((line) => `\n${line}\n`).join('') } })
    const h = startService(w, { faults: c.faults, hookState: c.given !== undefined ? HOOK_GIVEN[c.given] : undefined })
    const status = await h.service.status()
    if (status.drive.kind !== 'prepared') throw new Error(`${c.id}: no prepared drive`)
    const outcome = status.drive.outcome
    if ('params' in c.outcome) expect(outcome, c.id).toEqual(c.outcome)
    else expect(outcome, c.id).toMatchObject(c.outcome)
    if (c.lastAttempt !== undefined) expect(status.drive.lastAttempt, c.id).toEqual(c.lastAttempt)
    if (c.offer !== undefined) expect(status.drive.offer, c.id).toEqual(c.offer)
  })
})

// offers/offers-p8.json `matrix` (F-19 (P8 adds)): the `continue` offer of a "Go back" left unfinished carries `mode`
// `back` and its `to`; the cases on "Go back"'s own bases run here (p8of03 and p8of04, on ../handoff/'s, run in
// updates-handoff.test.ts), their `window`s in UpdatesGoBack.test.tsx.
const OFFERS_P8 = golden<{ matrix: Array<{ id: string; host?: Host; drive: DriveSpec; offer: Json; inProgress?: boolean }> }>('offers/offers-p8.json')
describe('status.drive.offer of a "Go back" left unfinished (offers/offers-p8.json `matrix`, on go-back/bases.json)', () => {
  const OURS = OFFERS_P8.matrix.filter((c) => c.drive.base.startsWith('../go-back/'))
  it('the census: the cases on "Go back"\u{2019}s bases are these', () => {
    expect(OURS.map((c) => c.id)).toEqual(['p8of01-back-folder', 'p8of02-back-folder-to-unusable'])
  })
  it.for(OURS.map((c) => [c.id, c] as const))('%s', async ([, c]) => {
    const h = startService(makeWorld(c.drive), { host: c.host })
    const status = await h.service.status()
    if (status.drive.kind !== 'prepared') throw new Error(`${c.id}: no prepared drive`)
    expect(status.drive.offer, c.id).toEqual(c.offer)
    if (c.inProgress !== undefined) expect(status.drive.inProgress, c.id).toBe(c.inProgress)
  })
})

// T7.5b part B (record 6.10 "The order": #935's question and #888's save before the "Go back" dialog; T8.C's deck 3.2
// "The two questions before HilbertRaum closes"): main tells each question that it is "Go back"'s, with the version to go
// back to, so its texts name it; "Continue going back" and the forward calls tell them nothing (their P7 words).
describe('the questions before the "Go back" dialog are told what they are about (T7.5b part B)', () => {
  function asked(h: Harness): { tasks: unknown[][]; save: unknown[][] } {
    const told = { tasks: [] as unknown[][], save: [] as unknown[][] }
    h.service.setHandoffQuestions({
      askTasks: async (...args: unknown[]) => (told.tasks.push(args), { kind: 'go-on', agreed: [] }),
      saveChanges: async (...args: unknown[]) => (told.save.push(args), 'go-on'),
      tasksRunning: () => false
    })
    return told
  }

  it('`back`: both questions about "Go back" to <t>', async () => {
    const h = startService(makeWorld({ base: 'ready' }))
    await h.service.status()
    const told = asked(h)
    expect((await call(h, { action: 'back' })).kind).toBe('confirm')
    expect(told).toEqual({ tasks: [[{ goBackTo: '1.0.0' }]], save: [[{ goBackTo: '1.0.0' }]] })
  })

  it('`continue` of a "Go back" left unfinished: both questions told nothing', async () => {
    const h = startService(makeWorld({ base: 'back-folder' }))
    await h.service.status()
    const told = asked(h)
    expect((await call(h, { action: 'continue' })).kind).toBe('confirm')
    expect(told).toEqual({ tasks: [[]], save: [[]] })
  })
})

describe('hook/order.json or09: "Go back" hidden until (2b) ended, then `busy` while the per-drive part runs (record 6.9 "How long it may take")', () => {
  it('or09-go-back-while-the-part-runs', async (ctx) => {
    const c = ORDER.cases.find((x) => x.id === 'or09-go-back-while-the-part-runs')!
    if (!runnable(c.host)) ctx.skip()
    const holdAt = (op: string, path: string): { op: string; path: string; arrive: () => void; held: Promise<void>; reached: Promise<void>; release: () => void } => {
      let arrive = (): void => undefined
      let release = (): void => undefined
      const reached = new Promise<void>((resolve) => (arrive = resolve))
      const held = new Promise<void>((resolve) => (release = resolve))
      return { op, path, arrive, held, reached, release }
    }
    const inSave = holdAt('open', 'updates/after-update.txt.tmp')
    const inRecord = holdAt('open', 'config/drive-release.json.tmp')
    const w = makeWorld(c.drive!)
    const h = startService(w, { host: c.host, realHook: { holds: [inSave, inRecord] } })
    const confirmation = h.service.confirmAtWindowUp()
    const goBackOf = async (): Promise<unknown> => {
      h.mono.value += 1_000
      const status = await h.service.status()
      return status.drive.kind === 'prepared' ? status.drive.goBack : undefined
    }
    const [early, late] = (c.expect as unknown as { while: Array<{ goBackOffered: boolean; backAnswer?: string; log?: string[] }> }).while
    await within(inSave.reached, 'or09: (2b) reached')
    expect((await goBackOf()) !== null, 'or09: before (2b) ended').toBe(early!.goBackOffered)
    inSave.release()
    await within(inRecord.reached, 'or09: (6) reached')
    expect((await goBackOf()) !== null, 'or09: after (2b) ended').toBe(late!.goBackOffered)
    const logged = logLines(w).length
    expect((await call(h, { action: 'back' })).kind, 'or09: the press').toBe(late!.backAnswer)
    expect(logLines(w).slice(logged), 'or09: no line').toEqual(late!.log)
    inRecord.release()
    await within(confirmation, 'or09: the confirmation')
    await within(Promise.all(h.hookRuns), 'or09: the hook', 20_000)
  })
})

// App-update T8.5a (brief-notes r3 N5: "`hookPartRuns()` is false when the per-drive part was already done, while (3),
// (5a) and (5b) still run ... Make a `back` answer `busy` while those steps run, through the hook's state and the
// existing `busy` answer (§6.10)"). The real hook on a drive whose per-drive part is done (`ready`), its step (5a) held:
// `back` is `busy` while it runs, with no line, and asks again once the steps ended.
describe('r3 N5: `back` answers `busy` while the hook\u{2019}s steps (3), (5a), (5b) run after a per-drive part already done (T8.5a)', () => {
  it('step (5a) held: `busy`, no line; the steps ended: the dialog', async () => {
    let arrive = (): void => undefined
    let release = (): void => undefined
    const reached = new Promise<void>((resolve) => (arrive = resolve))
    const held = new Promise<void>((resolve) => (release = resolve))
    const w = makeWorld({ base: 'ready' })
    const h = startService(w, {
      realHook: {
        steps: {
          prune: async () => {
            arrive()
            await held
          }
        }
      }
    })
    const confirmation = h.service.confirmAtWindowUp()
    await within(reached, 'r3 N5: step (5a) reached')
    const logged = logLines(w).length
    expect((await call(h, { action: 'back' })).kind, 'while (5a) runs').toBe('busy')
    expect(logLines(w).slice(logged), 'no line').toEqual([])
    release()
    await within(confirmation, 'r3 N5: the confirmation')
    await within(Promise.all(h.hookRuns), 'r3 N5: the hook', 20_000)
    h.mono.value += 1_000
    await h.service.status()
    expect((await call(h, { action: 'back' })).kind, 'the steps ended').toBe('confirm')
  })
})

// ---- the rows the goldens do not reach (record 6.10 "After a \"Go back\" that did not move the apps": T7.5b question 3)

describe('`confirm` tests the offer\u{2019}s conditions again before its first write (record 6.10, T7.5b question 3)', () => {
  const ready: Case = { id: 'q3', drive: { base: 'ready' }, expect: {} }

  it('an offer gone while the dialog stood: `none`, the token spent, nothing written, no go-back line', async () => {
    const w = makeWorld(ready.drive!)
    const h = startService(w)
    await h.service.status()
    const asked = await call(h, { action: 'back' })
    if (asked.kind !== 'confirm') throw new Error(`the dialog: ${JSON.stringify(asked)}`)
    rmSync(at(w.root, `updates/previous/${rootApps(w.root).find((a) => a.system === OS)!.name.replace('1.1.0', '1.0.0')}`))
    const before = snapshot(w.root)
    const logged = logLines(w).length
    expect(await call(h, { action: 'confirm', confirmToken: asked.token }), 'the confirm').toEqual({ kind: 'none' })
    expect(h.quits, 'no quit').toEqual([])
    expect(snapshot(w.root), 'nothing written').toEqual(before)
    expect(logLines(w).slice(logged), 'no line').toEqual([])
    expect(await call(h, { action: 'confirm', confirmToken: asked.token }), 'the token was spent').toEqual({ kind: 'expired' })
  })

  it.each([
    ['the hook\u{2019}s (2b) not ended now', (h: Harness): void => void (h.hookState = BEFORE_2B), { base: 'ready', set: { 'config/drive-release.json': null } }],
    ['updates/applying/ made meanwhile', (h: Harness): void => void mkdirSync(at(h.w.root, 'updates/applying')), { base: 'ready' }],
    ['a bundled script gone', (h: Harness): void => void rmSync(at(h.w.resources, 'apply/apply.sh')), { base: 'ready' }],
    // T8.8a fix round 1, K7 (review r3 N1): the hook's per-drive part started since the dialog (a confirmation that
    // stalled): `back` answers `busy` while it runs, and its `confirm` fails the re-test as the others do.
    ['the hook\u{2019}s per-drive part running now (K7)', (h: Harness): void => void (h.hookState = PART_RUNS_AFTER_2B), { base: 'ready' }]
  ] as const)('%s: `none`', async (_label, change, drive) => {
    const w = makeWorld(drive as DriveSpec)
    const h = startService(w)
    await h.service.status()
    const asked = await call(h, { action: 'back' })
    if (asked.kind !== 'confirm') throw new Error(`the dialog: ${JSON.stringify(asked)}`)
    change(h)
    const logged = logLines(w).length
    expect(await call(h, { action: 'confirm', confirmToken: asked.token })).toEqual({ kind: 'none' })
    expect(h.quits).toEqual([])
    expect(logLines(w).slice(logged)).toEqual([])
  })

  it('the control: the offer still stands, so `confirm` quits and the go-back line is the first it writes', async () => {
    const w = makeWorld(ready.drive!)
    const h = startService(w)
    await h.service.status()
    const asked = await call(h, { action: 'back' })
    if (asked.kind !== 'confirm') throw new Error(`the dialog: ${JSON.stringify(asked)}`)
    const logged = logLines(w).length
    expect(await call(h, { action: 'confirm', confirmToken: asked.token })).toEqual({ kind: 'quitting' })
    expect(h.quits.map((q) => q.action)).toEqual(['back'])
    expect(logLines(w).slice(logged)).toEqual([`r1-app ${OS} go-back version=1.1.0 to=1.0.0`])
  })
})

// T7.5b rulings-a2 reading 1: the after-lock record write finds no confirmation of the running version (`not-confirmed`,
// which logs nothing: CF-32) and ends the hand-off as gr13's failed write does (8.5 "A write that fails ends the hand-off
// as 5.4's failures after the lock do"): no restore, no applying/, no spawn.
describe('"Go back"\u{2019}s record write after the lock with no confirmation standing (T7.5b rulings-a2, reading 1)', () => {
  it('`not-confirmed` ends the hand-off as a failed write: class write-failed, no record write, no restore, no applying/', async () => {
    const w = makeWorld({ base: 'ready' })
    const h = startService(w)
    await h.service.status()
    const asked = await call(h, { action: 'back' })
    if (asked.kind !== 'confirm') throw new Error(`the dialog: ${JSON.stringify(asked)}`)
    expect(await call(h, { action: 'confirm', confirmToken: asked.token })).toEqual({ kind: 'quitting' })
    rmSync(at(w.root, 'updates/confirmed'), { recursive: true, force: true })
    const before = snapshot(w.root)
    const logged = logLines(w).length
    const resulted = resultLines(w).length
    await within(h.quits.at(-1)!.afterLock('clean', RUNNING), 'the hand-off after the lock')
    const appended = logLines(w).slice(logged)
    expect(appended.filter((l) => ['release-written', 'content-restored'].includes(l.split(' ')[2]!)), 'no record write, no restore').toEqual([])
    expect(appended.filter((l) => l.split(' ')[2] === 'handoff-failed')).toEqual([fill('r1-app {os} handoff-failed version=1.1.0 class=write-failed code=UPD-HELPER-BLOCKED')])
    expect(resultLines(w).slice(resulted).map(tokenShape)).toEqual([fill('helper-blocked 1.1.0 <token16> os={os} boot={boot} mode=back')])
    expect(h.spawned, 'no spawn').toEqual([])
    const now = snapshot(w.root)
    expect(subtree(now, 'updates/applying'), 'no applying/').toEqual([])
    for (const path of ['config/drive-release.json', 'LICENSE', 'updates/previous']) expect(subtree(now, path), path).toEqual(subtree(before, path))
  })
})

// T8.8a fix round 1, K5 (review r3 F2, its run 1; record 6.10 "Who puts it back, and how", as 6.3 "How it writes" tests a
// parent): a path of added.txt whose parent folder is no real folder (here `docs`, a junction on Windows and a folder link
// elsewhere, to a folder holding a byte-equal docs/troubleshooting.md) is kept and counts in kept=, as the saved files put
// back under that parent are; nothing is removed through the link. On `ready`, gr01's line is restored=5 removed=3 kept=0.
describe('"Go back"\u{2019}s removal of added paths never goes through a parent that is no real folder (K5)', () => {
  it('docs a link to a folder with a byte-equal docs/troubleshooting.md: the file stays, kept=3 (two put-backs and the added path)', async () => {
    const w = makeWorld({ base: 'ready' })
    renameSync(at(w.root, 'docs'), at(w.root, 'docs-elsewhere'))
    symlinkSync(at(w.root, 'docs-elsewhere'), at(w.root, 'docs'), 'junction')
    const added = readFileSync(at(w.root, 'docs-elsewhere/troubleshooting.md'))
    const h = startService(w)
    await h.service.status()
    const asked = await call(h, { action: 'back' })
    if (asked.kind !== 'confirm') throw new Error(`the dialog: ${JSON.stringify(asked)}`)
    expect(await call(h, { action: 'confirm', confirmToken: asked.token })).toEqual({ kind: 'quitting' })
    const logged = logLines(w).length
    await within(h.quits.at(-1)!.afterLock('clean', RUNNING), 'the hand-off after the lock')
    expect(logLines(w).slice(logged).filter((l) => l.split(' ')[2] === 'content-restored')).toEqual([
      fill('r1-app {os} content-restored version=1.0.0 restored=3 removed=2 kept=3 failed=0')
    ])
    expect(readFileSync(at(w.root, 'docs-elsewhere/troubleshooting.md')), 'the linked file stays').toEqual(added)
  })
})

describe('`drive.goBack` rides `status`\u{2019}s 250 ms rule (record 5.7 "`updates:status`\u{2019}s PR-7b fields": "computed when asked, from reads under 3.5\u{2019}s 250 ms rule")', () => {
  it('a target gone within 250 ms of the last read still answers the read kept; at 250 ms the read is new', async () => {
    const w = makeWorld({ base: 'ready' })
    const h = startService(w)
    const goBackNow = async (): Promise<unknown> => {
      const status = await h.service.status()
      return status.drive.kind === 'prepared' ? status.drive.goBack : 'no prepared drive'
    }
    expect(await goBackNow(), 'offered').toEqual({ version: '1.0.0' })
    rmSync(at(w.root, `updates/previous/${rootApps(w.root).find((a) => a.system === OS)!.name.replace('1.1.0', '1.0.0')}`))
    h.mono.value += 249
    expect(await goBackNow(), '249 ms later: the read kept').toEqual({ version: '1.0.0' })
    h.mono.value += 1
    expect(await goBackNow(), '250 ms later: read again, no target').toBeNull()
  })

  // T8.8a fix round 1, K1 (reviews r3 F1/F3, r4 m4): the window reads again at main's `models:afterUpdateChanged`, sent
  // once (2c) has ended, which is often within 250 ms of its last read. The hook's state is part of the state the offer
  // was read in, so the read after (2b) ended is a new one and answers the offer.
  it('the hook\u{2019}s (2b) ending within 250 ms of the last read: the next read answers the offer (K1)', async () => {
    const w = makeWorld({ base: 'ready', set: { 'config/drive-release.json': null } })
    const h = startService(w, { hookState: BEFORE_2B })
    const goBackNow = async (): Promise<unknown> => {
      const status = await h.service.status()
      return status.drive.kind === 'prepared' ? status.drive.goBack : 'no prepared drive'
    }
    expect(await goBackNow(), 'before (2b) ended: hidden').toBeNull()
    h.hookState = PART_RUNS_AFTER_2B
    h.mono.value += 1
    expect(await goBackNow(), '1 ms later, (2b) ended: offered').toEqual({ version: '1.0.0' })
  })

  it('held while a redeemed `confirm` goes (T7.5b rulings-a2, reading 7): a target gone after `quitting` still answers the read kept', async () => {
    const w = makeWorld({ base: 'ready' })
    const h = startService(w)
    const goBackNow = async (): Promise<unknown> => {
      const status = await h.service.status()
      return status.drive.kind === 'prepared' ? status.drive.goBack : 'no prepared drive'
    }
    expect(await goBackNow(), 'offered').toEqual({ version: '1.0.0' })
    const asked = await call(h, { action: 'back' })
    if (asked.kind !== 'confirm') throw new Error(`the dialog: ${JSON.stringify(asked)}`)
    expect(await call(h, { action: 'confirm', confirmToken: asked.token })).toEqual({ kind: 'quitting' })
    // The redeemed `confirm` takes its notice reads at its start, not awaited; a status call meanwhile waits for them.
    expect(await goBackNow(), 'the reads the quit holds').toEqual({ version: '1.0.0' })
    rmSync(at(w.root, `updates/previous/${rootApps(w.root).find((a) => a.system === OS)!.name.replace('1.1.0', '1.0.0')}`))
    h.mono.value += 1_000
    expect(await goBackNow(), 'a second later, the quit armed: the read kept').toEqual({ version: '1.0.0' })
  })
})

describe('F-14 (P8 adds): the golden key `pr8a` (import/f14-locked-channels.json)', () => {
  const seven = [...F14.pr6a, ...F14.pr6b, ...F14.pr7b.map((e) => e.channel)]

  it('every pr8a entry names one of the seven channels; the list stays seven', () => {
    expect(seven.length).toBe(7)
    for (const entry of F14.pr8a) expect(seven, entry.channel).toContain(entry.channel)
    expect(Object.values(IPC).filter((name) => typeof name === 'string' && name.startsWith('updates:')).sort()).toEqual([...seven].sort())
  })

  it('updates:handoff: the action `back` with no argument, answered and finished as the golden says', () => {
    const entry = F14.pr8a.find((e) => e.channel === 'updates:handoff')!
    for (const action of entry.actions!) expect(handoffRequestOf({ action }), action).toEqual({ action })
    expect(handoffRequestOf({ action: 'back', version: '1.0.0' }), 'any other key is not read').toEqual({ action: 'back' })
    for (const action of entry.finishedBy!) expect(handoffRequestOf({ action, confirmToken: 't' }), action).toEqual({ action, token: 't' })
  })

  it('updates:handoff: a whole "Go back" (gr01) writes only what pr8a names, beside what pr7b names for restart', async () => {
    const r = await runCase(RESTORE.cases.find((c) => c.id === 'gr01-whole')!)
    const allowed = (key: string): boolean =>
      ['updates/update.log', 'updates/last-result.txt', 'updates/applying', 'config/drive-release.json', 'updates/previous/content/saved.txt'].some((p) => under(key, p)) ||
      /^(LICENSE|THIRD-PARTY-NOTICES\.md|docs\/[^/]+\.md|model-manifests\/.+\.(ya?ml|md))$/.test(key)
    const changed = (a: Map<string, string>, b: Map<string, string>): string[] => [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k))
    expect(changed(r.before, r.h.spawned[0]!).filter((k) => !allowed(k)), 'writes outside pr8a\u{2019}s list').toEqual([])
    expect(snapshot(r.h.w.root).has('config/drive-release.json.tmp'), 'the record\u{2019}s work name is gone').toBe(false)
  })

  it('updates:status: every field pr8a adds is in the answer; updates:notice: the five codes join, 26', async () => {
    const entry = F14.pr8a.find((e) => e.channel === 'updates:status')!
    const w = makeWorld({ base: 'back-folder' }, { 'updates/last-result.txt': { text: '\napplied 1.1.0 314159265358\n\ntimeout 1.1.0 271828182845\n' } })
    const status = await startService(w).service.status()
    const fields = entry.addsFields!.map((path) => path.split('.'))
    for (const [part, key] of fields) {
      const holder = part === 'drive' ? status.drive : status.drive.kind === 'prepared' ? (status.drive as Record<string, unknown>)[part!] : null
      expect(holder !== null && typeof holder === 'object' && Object.hasOwn(holder, key!), `${part}.${key}`).toBe(true)
    }
    const notice = F14.pr8a.find((e) => e.channel === 'updates:notice')!
    expect(UPDATE_NOTICE_CODES.length).toBe(notice.codesCount)
    for (const code of notice.addsCodes!) expect(noticeRequestOf({ event: 'shown', code }), code).toEqual({ event: 'shown', code })
  })
})

// ---- the census: every case is run here, and every key a case holds is read here or named with its owner

describe('the go-back goldens: every case run here, every key read here or named with its owner', () => {
  const PART_B = 'tests/renderer/UpdatesGoBack.test.tsx (T7.5b part B: the screens); the box\u{2019}s keys tests/unit/update-service-deps.test.ts'
  const LEFT: Record<string, string> = { window: PART_B, then: 'words (the next event, run by its own case)', why: 'words', given: 'words (HOOK_GIVEN, SYNCED_GIVEN, NO_ACK_GIVEN, AT_START_GIVEN)' }
  const READ = new Set(['id', 'host', 'drive', 'bundle', 'atStart', 'event', 'expect', 'cases', 'lines', 'faults', 'outcome', 'lastAttempt', 'offer'])
  const READ_EXPECT = new Set(['answer', 'answers', 'code', 'token', 'version', 'mac', 'log', 'logHead', 'noLinesOf', 'lastResult', 'contentRestored', 'contentRestoredLine', 'justBeforeTheSpawn', 'lockBefore', 'after', 'offered', 'hookLogIncludes', 'status'])

  /** Each file's own keys beside `cases`: read here, words, or the window's (part B). */
  const TOP: Record<string, string[]> = {
    'offered.json': ['contract', 'schema', 'places', 'keys', 'cases'],
    'answers.json': ['contract', 'schema', 'pressTexts', 'cases'],
    'handoff-file.json': ['contract', 'schema', 'cases'],
    'restore.json': ['contract', 'schema', 'cases'],
    'after-lock.json': ['contract', 'schema', 'cases'],
    '../notices/outcome-p8.json': ['contract', 'schema', 'cases']
  }
  const RAW: Record<string, unknown> = { 'offered.json': OFFERED, 'answers.json': ANSWERS, 'handoff-file.json': HANDOFF_FILE, 'restore.json': RESTORE, 'after-lock.json': AFTER_LOCK, '../notices/outcome-p8.json': OUTCOME_P8 }

  /** The keys the census reads of a case, whichever file holds it. */
  type Censused = ReadonlyArray<{ id: string; given?: string; event?: { given?: string; start?: boolean }; expect?: object; atStart?: AtStart }>
  /** The files whose cases runCase runs (the start step meets their drive as `atStart` says there only). */
  const RUN_CASE_FILES = new Set(['answers.json', 'handoff-file.json', 'restore.json', 'after-lock.json'])

  it.each<readonly [string, Censused]>([
    ['offered.json', OFFERED.cases],
    ['answers.json', ANSWERS.cases],
    ['handoff-file.json', HANDOFF_FILE.cases],
    ['restore.json', RESTORE.cases],
    ['after-lock.json', AFTER_LOCK.cases],
    ['../notices/outcome-p8.json', OUTCOME_P8.cases]
  ])('%s', (file, cases) => {
    // `places`, `keys` (offered.json) and `pressTexts` (answers.json) are the window's: read by UpdatesGoBack.test.tsx.
    expect(Object.keys(RAW[file] as object).sort(), file).toEqual([...TOP[file]!].sort())
    for (const c of cases) {
      for (const key of Object.keys(c)) expect(READ.has(key) || Object.hasOwn(LEFT, key), `${c.id}.${key}`).toBe(true)
      for (const key of Object.keys(c.expect ?? {})) expect(READ_EXPECT.has(key) || Object.hasOwn(LEFT, key), `${c.id}.expect.${key}`).toBe(true)
      const given = c.given ?? c.event?.given
      if (given !== undefined) expect(Object.hasOwn(HOOK_GIVEN, given) || [SYNCED_GIVEN, NO_ACK_GIVEN, AT_START_GIVEN].includes(given), `${c.id}: its words`).toBe(true)
      if (c.atStart !== undefined) expect(RUN_CASE_FILES.has(file) && c.event?.start !== true, `${c.id}: atStart in a case runCase runs`).toBe(true)
    }
  })
})
