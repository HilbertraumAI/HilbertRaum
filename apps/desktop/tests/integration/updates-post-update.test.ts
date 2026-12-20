import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { log } from '../../src/main/services/logging'
import { readUpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps } from '../../src/main/services/updates/drive-release'
import { createStep1, isDriveApp, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO } from '../../src/main/services/updates/handoff'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { olderThanDrive } from '../../src/main/services/updates/older-than-drive'
import { afterUpdateFacts, createPostUpdateHook, type PostUpdateHook } from '../../src/main/services/updates/post-update'
import { NODE_RECONCILE_FS, type ReconcileFileSystem } from '../../src/main/services/updates/reconcile'
import { createUpdateService, NODE_BUNDLE_FS, NODE_START_FS, type UpdateService } from '../../src/main/services/updates/service'
import { NODE_STAGING_FS } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import { tempRoot } from '../helpers/db-fixtures'
import { until, within } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners } from '../helpers/update-bundles'
import { keySet, semver } from '../helpers/update-inputs'

// App-update T8.3 (F-22 "P8 adds"; docs/app-updates.md §6.9 "P8's post-update values", §6.10 "Who saves it, and when",
// §6.4 "What counts as a new model", §5.7 `appDamaged`): the post-update hook, run by the update service's confirmation
// on a real scratch drive, against T8.0g's goldens tests/fixtures/updates/hook/ (trigger, order, reverify, rerun,
// content-save, bases), after-update/facts.json, and notices/codes-p8.json's `UPD-APP-DAMAGED` channel rows. Every
// expected value is read from the golden; the drive, the bundle (<process.resourcesPath>) and the kept envelope are made
// from it at test time (the key pair is made here and never written: update-bundles' makeBundleSigners).
//
// The host (hook/schema.md, ../handoff/schema.md "The host"): a hook case runs on the systems its `host.os` names, win32
// when it names none (the hook folder's default); `packaged` and `driveApp` go through the real `isDriveApp` with the
// environment a portable build started from the drive has (or a dev build, or a copy elsewhere). P7's confirm/ cases keep
// running on a service with no hook (updates-confirm.test.ts, T8.0g Q1); `or01` here is Q1's row: `confirm/`'s base
// `updated` (extended by `updated-p8`) with the hook passed.
//
// `after.rest: "unchanged"`: every path the case does not name is as the same start with no hook leaves it (a twin
// world: the confirmation's own writes, the marker and the count's removal, are P7's and asserted by confirm/).

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
type Entry = Json
type Entries = Map<string, Entry>

interface HookHost {
  os?: string | string[]
  running?: string
  packaged?: boolean
  driveApp?: boolean
  workspace?: string
}
interface HookExpect {
  hook?: boolean
  perDrive?: boolean | 'done'
  hookLog?: string[]
  hookLogIncludes?: string[]
  hookLogHead?: string[]
  noLinesOf?: string[]
  contentSaved?: { line: string; then: string[] }
  events?: string[]
  status?: { appDamaged?: Json | null }
  after?: { paths?: Record<string, Json | string>; rest?: string }
  sameAs?: string
}
interface HookCase {
  id: string
  host?: HookHost
  drive?: { base: string; set?: Record<string, Entry | null> }
  bundle?: Record<string, string | null>
  event?: { start?: boolean; faults?: Array<{ op: string; path: string; code: string; syscall: string }> }
  expect: HookExpect
  killedAfter?: string
  sameAs?: string
}
interface WorldText {
  text: string
  sha256: string
}

const OS = process.platform as Os
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const golden = <T>(rel: string): T => JSON.parse(readFileSync(join(FIXTURES, ...rel.split('/')), 'utf8')) as T
const WORLD = golden<{ texts: Record<string, WorldText>; tables: Record<string, { text: string }>; bundle: { entries: Record<string, string> } }>('owned-hashes/world.json')
const CONFIRM = golden<{ bases: Record<string, { entries: Record<string, Entry> }> }>('confirm/cases.json')
const BASES = golden<{ bases: Record<string, { extends: string; entries: Record<string, Entry | null> }> }>('hook/bases.json')
const TRIGGER = golden<{ cases: HookCase[] }>('hook/trigger.json')
const ORDER = golden<{ cases: HookCase[] }>('hook/order.json')
const REVERIFY = golden<{
  notice: { code: string; places: string[]; never: string[] }
  cases: Array<{ id: string; host?: HookHost; drive: { base: string; set?: Record<string, Entry | null> }; expect: { line: string; appDamaged: Json | null } }>
}>('hook/reverify.json')
const RERUN = golden<{ cases: HookCase[] }>('hook/rerun.json')
const SAVE = golden<{ cases: HookCase[] }>('hook/content-save.json')
const FACTS = golden<{ cases: Array<{ id: string; world?: Record<string, Json>; expect: { lines: string[]; eol: string } }> }>('after-update/facts.json')
const FACT_WORLD = golden<{ bundle: Record<string, { text: string }>; mirror: Record<string, { text: string }>; models: Record<string, { repeat: string; bytes: number }>; table: { text: string } }>(
  'after-update/world.json'
)
const CODES_P8 = golden<{ channelCodes: { list: string[] }; supportReferenceCodes: { appendInThisOrder: string[] } }>('notices/codes-p8.json')

const SIGNERS = makeBundleSigners()
const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
const PIDS = { own: 41_001, parent: 41_000, dead: 41_999 }
const BOOT = 1_764_000_000
/** The P8 hook events (hook/schema.md `hookLog`, ../owned-hashes/schema.md). */
const HOOK_EVENTS = ['reverified', 'content-saved', 'reconciled', 'release-written', 'cache-pruned']
/** The step whose line an event comes after (hook/schema.md `during`: the record's numbering). */
const STEP_OF: Record<string, string> = { reverified: '(2a)', 'content-saved': '(2b)', reconciled: '(2c)', 'release-written': '(6)' }
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** Whether this host may make a symbolic link (Windows grants it to an elevated process or in developer mode). */
const SYMLINKS = ((): boolean => {
  const dir = tempRoot('post-update-link-probe')
  try {
    writeFileSync(join(dir, 'target'), 'x')
    symlinkSync(join(dir, 'target'), join(dir, 'link'), 'file')
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})()

/** The placeholders the hook folder's entries and lines use (../handoff/schema.md). */
const fill = (text: string): string => text.replaceAll('{os}', OS).replaceAll('{pid.dead}', String(PIDS.dead)).replaceAll('{boot}', String(BOOT))

// ---- the world: texts, the bundle, the drive

function textBytes(name: string): Buffer {
  const text = WORLD.texts[name]
  if (text === undefined) throw new Error(`no world text ${name}`)
  return Buffer.from(text.text, 'utf8')
}
/** An apply script's bytes (../handoff/schema.md `script`): what matters to step (1) and the hook is that it stands. */
const scriptBytes = (name: string): Buffer => Buffer.from(`# ${name} of the running version\n`, 'utf8')
function bundleBytes(value: string): Buffer {
  const table = /^\{table:(.+)\}$/.exec(value)
  if (table) return Buffer.from(WORLD.tables[table[1]!]!.text, 'utf8')
  const script = /^\{script:(.+)\}$/.exec(value)
  if (script) return scriptBytes(script[1]!)
  return textBytes(value)
}
const at = (root: string, rel: string): string => join(root, ...rel.split('/'))
function writeAt(root: string, rel: string, bytes: Uint8Array): void {
  mkdirSync(dirname(at(root, rel)), { recursive: true })
  writeFileSync(at(root, rel), bytes)
}

/** `<resources>` as owned-hashes/world.json lays it down, with the case's `bundle` changes. */
function layBundle(resources: string, changes: Record<string, string | null> = {}): void {
  const entries = new Map<string, string | null>(Object.entries(WORLD.bundle.entries))
  for (const [path, change] of Object.entries(changes)) entries.set(path, change)
  for (const [path, value] of entries) if (value !== null) writeAt(resources, path, bundleBytes(value))
}

/** A path set replaces every entry at or below it; null removes. */
function setEntry(entries: Entries, rawPath: string, entry: Entry | null): void {
  const path = fill(rawPath)
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (entry !== null) entries.set(path, entry)
}
/** A base of hook/bases.json, or `../confirm/cases.json#bases.<name>`, with every base it extends. */
function chainOf(base: string): Entries {
  const confirmed = /^\.\.\/confirm\/cases\.json#bases\.(.+)$/.exec(base)
  if (confirmed) {
    const out: Entries = new Map()
    for (const [path, entry] of Object.entries(CONFIRM.bases[confirmed[1]!]!.entries)) setEntry(out, path, entry)
    return out
  }
  const b = BASES.bases[base]
  if (b === undefined) throw new Error(`no base ${base}`)
  const out = chainOf(b.extends)
  for (const [path, entry] of Object.entries(b.entries)) setEntry(out, path, entry)
  return out
}

/** The drive's bytes for an entry (`envelope` against the base's bytes before the case's `set`, the schema). */
function entryBytes(entry: Entry, base: Entries): Buffer {
  if (typeof entry.t === 'string') return textBytes(entry.t)
  if (typeof entry.file === 'string') return Buffer.from(`file ${entry.file}\n`, 'latin1')
  if (typeof entry.text === 'string') return Buffer.from(fill(entry.text), 'utf8')
  if (Array.isArray(entry.lines)) return Buffer.from((entry.lines as string[]).map((line) => `${fill(line)}\n`).join(''), 'utf8')
  if (entry.empty === true) return Buffer.alloc(0)
  if (typeof entry.script === 'string') return scriptBytes(entry.script)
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
    // `files` is given in words ("the helper's rule over this root"): no decision of the hook reads it.
    const record = { ...(entry.record as Json) }
    if (typeof record.files === 'string') record.files = []
    return Buffer.from(`${JSON.stringify(record, null, 2)}\n`, 'utf8')
  }
  throw new Error(`an entry this harness does not build: ${JSON.stringify(entry)}`)
}

function caseEntries(drive: { base: string; set?: Record<string, Entry | null> }): { entries: Entries; base: Entries } {
  const base = chainOf(drive.base)
  const entries = new Map(base)
  for (const [path, entry] of Object.entries(drive.set ?? {})) setEntry(entries, path, entry)
  return { entries, base }
}

function writeDrive(root: string, entries: Entries, base: Entries): void {
  for (const [path, entry] of [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const target = at(root, path)
    mkdirSync(join(target, '..'), { recursive: true })
    if (typeof entry.link === 'string') {
      const to = at(root, entry.link)
      const folder = [...entries.keys()].some((key) => key.startsWith(`${entry.link as string}/`))
      if (folder) mkdirSync(to, { recursive: true })
      symlinkSync(to, target, folder ? 'dir' : 'file')
    } else writeFileSync(target, entryBytes(entry, base))
  }
}

/** Every entry under `root` by its path: a folder, a link with its target (never followed), or a file with its number of
 *  names and its SHA-256. */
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
const fileKey = (bytes: Uint8Array): string => `file 1 ${sha256(bytes)}`

// ---- one start of the app on the drive, with the hook passed (or not: the twin)

interface World {
  readonly dir: string
  readonly root: string
  readonly resources: string
}
interface Fault {
  readonly op: string
  readonly path: string
  readonly code: string
  readonly syscall: string
}
/** A call the row holds until it releases it: `reached` resolves when the hook makes it. */
interface Hold {
  readonly op: 'open' | 'rename'
  readonly path: string
  readonly reached: Promise<void>
  readonly release: () => void
}
function holdAt(op: Hold['op'], path: string): Hold & { readonly arrive: () => void; readonly held: Promise<void> } {
  let arrive = (): void => undefined
  let release = (): void => undefined
  const reached = new Promise<void>((resolve) => (arrive = resolve))
  const held = new Promise<void>((resolve) => (release = resolve))
  return { op, path, reached, release, arrive, held }
}

function makeWorld(c: { drive?: { base: string; set?: Record<string, Entry | null> }; bundle?: Record<string, string | null> }): World {
  const dir = tempRoot('post-update')
  const root = join(dir, 'drive')
  const resources = join(dir, 'resources')
  mkdirSync(root)
  layBundle(resources, c.bundle)
  const { entries, base } = caseEntries(c.drive ?? { base: 'updated-p8' })
  writeDrive(root, entries, base)
  return { dir, root, resources }
}

/** The hook's file calls: node:fs, with the case's faults and the row's holds at a path under the root. */
function hookFs(w: World, faults: readonly Fault[], holds: ReadonlyArray<ReturnType<typeof holdAt>>): ReconcileFileSystem {
  const rel = (path: string): string => path.slice(w.root.length + 1).split(/[\\/]/).join('/')
  const fault = (op: string, path: string): Error | null => {
    const f = faults.find((x) => x.op === op && path.startsWith(w.root) && rel(path) === x.path)
    if (f === undefined) return null
    return Object.assign(new Error(`${f.code}: ${f.syscall}`), { code: f.code, syscall: f.syscall })
  }
  const hold = async (op: Hold['op'], path: string): Promise<void> => {
    const h = holds.find((x) => x.op === op && path.startsWith(w.root) && rel(path) === x.path)
    if (h === undefined) return
    h.arrive()
    await h.held
  }
  return {
    ...NODE_RECONCILE_FS,
    open: async (path, flags) => {
      await hold('open', path)
      const e = fault('open', path)
      if (e !== null) throw e
      return NODE_RECONCILE_FS.open(path, flags)
    },
    rename: async (from, to) => {
      await hold('rename', to)
      return NODE_RECONCILE_FS.rename(from, to)
    }
  }
}

interface Started {
  readonly service: UpdateService
  readonly hook: PostUpdateHook
  readonly runs: Array<Promise<void>>
  /** Each `models:afterUpdateChanged`, with the hook line the drive's update.log ended with at that moment. */
  readonly events: string[]
}

/** One start: step (1), the service (index.ts's deps, as the confirm harness makes them) and, unless `noHook`, the hook
 *  as update-service-deps.ts builds it (node:fs with the case's faults; the event recorded). */
function startApp(w: World, c: HookCase, options: { noHook?: boolean; holds?: ReadonlyArray<ReturnType<typeof holdAt>> } = {}): Started {
  const root = w.root
  const host = c.host ?? {}
  const running = host.running ?? '1.1.0'
  // The environment the drive's portable build starts with (a copy elsewhere names another folder): the real `isDriveApp`
  // decides, as update-service-deps.ts's `handoffDepsFor` does. A build that is not packaged (`host.packaged` false) has
  // none of it here, and its hook runs no step whatever its environment: the hook's factory takes `packaged` (T8.8a fix
  // round 1, K3; _Was:_ "a dev build has none of it", which a development run started with HILBERTRAUM_DRIVE_ROOT at the
  // drive does not hold on macOS and Linux).
  const appAt = host.driveApp === false ? join(w.dir, 'elsewhere') : root
  const env: NodeJS.ProcessEnv =
    host.packaged === false
      ? {}
      : OS === 'win32'
        ? { PORTABLE_EXECUTABLE_FILE: join(appAt, `HilbertRaum-${running}-portable.exe`) }
        : OS === 'linux'
          ? { APPIMAGE: join(appAt, `HilbertRaum-${running}.AppImage`) }
          : {}
  const bundle = OS === 'darwin' && host.packaged !== false ? join(appAt, 'HilbertRaum.app') : null
  const driveApp = (): boolean => isDriveApp({ platform: OS, root, env, bundle })
  const step1 = createStep1({
    platform: OS,
    computer: () => ({ os: OS, boot: BOOT }),
    pids: { own: PIDS.own, parent: PIDS.parent },
    driveApp,
    signal: () => 'dead',
    delay: async () => undefined,
    sync: NODE_APPLYING_SYNC_IO,
    io: NODE_APPLYING_IO
  })
  const events: string[] = []
  const runs: Array<Promise<void>> = []
  const made = createPostUpdateHook({
    // T8.8a fix round 1, K3 (a recorded setup change): `app.isPackaged`, as update-service-deps.ts hands it. _Was:_ no
    // `packaged`.
    packaged: host.packaged !== false,
    resourcesPath: w.resources,
    bundledManifestsDir: join(w.resources, 'model-manifests'),
    fs: hookFs(w, c.event?.faults ?? [], options.holds ?? []),
    afterUpdateChanged: () => {
      const last = hookLines(w).at(-1)
      events.push(`models:afterUpdateChanged after ${last === undefined ? 'nothing' : (STEP_OF[eventOf(last)] ?? last)}`)
    }
  })
  // The service's own call, recorded so a row can wait for the run it started (composition, not a production seam).
  const hook: PostUpdateHook = {
    run: (input) => {
      const run = made.run(input)
      runs.push(run)
      return run
    },
    state: () => made.state()
  }
  const older = olderThanDrive({ platform: OS, runningVersion: semver(running), rootApps: rootApps(root) })
  const service = createUpdateService({
    paths: { rootPath: root, configPath: join(root, 'config'), isPreparedDrive: true },
    keys: KEYS,
    runningVersion: semver(running),
    host: { platform: OS, osVersion: () => (OS === 'linux' ? null : '10.0.26300'), glibc: () => (OS === 'linux' ? '2.39' : null), uiLanguage: () => 'en' },
    clock: { now: () => Date.parse('2026-12-12T10:00:00Z'), monotonic: () => performance.now() },
    reads: { policy: readUpdatePolicy, driveRelease: readDriveRelease, rootApps, kitSupport: readKitSupport, buildDate: () => null },
    chooseFile: async () => null,
    appendLog: appendUpdateLogLine,
    fs: { bundle: NODE_BUNDLE_FS, staging: NODE_STAGING_FS, start: NODE_START_FS },
    startHook: step1,
    handoff: { step1, olderThanDrive: () => older, driveApp, syncedFolder: async () => false, computer: () => ({ os: OS, boot: BOOT }) },
    ...(options.noHook === true ? {} : { postUpdate: hook })
  })
  return { service, hook, runs, events }
}

/** The start's confirmation at window up and the hook run it started, both ended. */
async function windowUp(s: Started, label: string): Promise<void> {
  await within(s.service.confirmAtWindowUp(), `${label}: the confirmation`)
  await within(Promise.all(s.runs), `${label}: the hook`, 20_000)
}

const logLines = (w: World): string[] => {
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
const eventOf = (line: string): string => line.split(' ')[2] ?? ''
const hookLines = (w: World, from = 0): string[] => logLines(w).slice(from).filter((line) => HOOK_EVENTS.includes(eventOf(line)))

// ---- the expected end

const under = (key: string, path: string): boolean => key === path || key.startsWith(`${path}/`)
const subtree = (snap: Map<string, string>, path: string): string[] => [...snap].filter(([key]) => under(key, path)).map(([key, value]) => `${key} ${value}`).sort()

function checkPath(label: string, path: string, want: Json | string, before: Map<string, string>, now: Map<string, string>, w: World): void {
  const atPath = `${label}: ${path}`
  if (want === 'absent') expect(subtree(now, path), `${atPath} absent`).toEqual([])
  else if (want === 'unchanged') expect(subtree(now, path), `${atPath} unchanged`).toEqual(subtree(before, path))
  else if (typeof want === 'string') throw new Error(`${atPath}: a word this harness does not check: ${want}`)
  else if (typeof want.t === 'string') expect(now.get(path), `${atPath} the text ${want.t}`).toBe(fileKey(textBytes(want.t)))
  else if (typeof want.text === 'string') expect(now.get(path), `${atPath} its bytes`).toBe(fileKey(Buffer.from(fill(want.text), 'utf8')))
  else if (Array.isArray(want.lines)) {
    expect(want.eol, atPath).toBe('lf')
    expect(readFileSync(at(w.root, path), 'latin1'), `${atPath} its lines, each with its LF`).toBe((want.lines as string[]).map((line) => `${fill(line)}\n`).join(''))
    expect(now.get(path)?.startsWith('file 1 '), `${atPath} a file with one name`).toBe(true)
  } else if (typeof want.record === 'object' && want.record !== null) {
    const record = JSON.parse(readFileSync(at(w.root, path), 'utf8')) as Json
    for (const [key, value] of Object.entries(want.record as Json)) {
      if (key === 'files' && typeof value === 'string') continue
      if (key === 'filesPaths') continue
      expect(record[key], `${atPath} ${key}`).toEqual(value)
    }
    const paths = (want.record as Json).filesPaths
    if (Array.isArray(paths)) expect((record.files as Array<{ path: string }>).map((f) => f.path), `${atPath} files' paths`).toEqual(paths)
    if (Array.isArray(want.keysInOrder)) expect(Object.keys(record), `${atPath} keys in order`).toEqual(want.keysInOrder)
  } else throw new Error(`${atPath}: a form this harness does not check: ${JSON.stringify(want)}`)
}

/** The case's expected end after its start: the hook lines, the event, the status, the paths and (with a twin start on
 *  a world of its own, no hook passed) the rest of the drive. */
async function checkEnd(label: string, c: HookCase, e: HookExpect, w: World, s: Started, before: Map<string, string>, logFrom: number): Promise<void> {
  const lines = hookLines(w, logFrom)
  const filled = (list: string[]): string[] => list.map((line) => fill(line))
  if (e.hook !== undefined) expect(s.hook.state().hook, `${label}: the hook runs`).toBe(e.hook)
  if (e.perDrive === true) expect(s.hook.state().perDrive, `${label}: its per-drive part ran`).toBe('ended')
  if (e.perDrive === 'done') expect(s.hook.state().perDrive, `${label}: its per-drive part is done`).toBe('done')
  if (e.hookLog !== undefined) expect(lines, `${label}: the hook's lines`).toEqual(filled(e.hookLog))
  if (e.hookLogHead !== undefined) expect(lines.slice(0, e.hookLogHead.length), `${label}: the first hook lines`).toEqual(filled(e.hookLogHead))
  if (e.hookLogIncludes !== undefined) {
    const want = filled(e.hookLogIncludes)
    expect(lines.filter((line) => want.includes(line)), `${label}: these lines, in this order`).toEqual(want)
  }
  for (const word of e.noLinesOf ?? []) {
    if (word.includes(':')) continue // a key the golden leaves unasserted, with its reason
    expect(lines.filter((line) => eventOf(line) === word), `${label}: no ${word} line`).toEqual([])
  }
  if (e.contentSaved !== undefined) {
    const pattern = new RegExp(`^${fill(e.contentSaved.line).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('<n>', '\\d+')} ${e.contentSaved.then.join(' ')}$`)
    expect(lines.filter((line) => eventOf(line) === 'content-saved'), `${label}: the content-saved line`).toEqual([expect.stringMatching(pattern)])
  }
  if (e.events !== undefined) expect(s.events, `${label}: the window events`).toEqual(e.events)
  if (e.status?.appDamaged !== undefined) {
    const drive = (await within(s.service.status(), `${label}: status`)).drive
    if (drive.kind !== 'prepared') throw new Error(`${label}: the drive status is ${drive.kind}`)
    expect(drive.appDamaged, `${label}: status.drive.appDamaged`).toEqual(e.status.appDamaged)
  }
  const now = snapshot(w.root)
  const named = Object.keys(e.after?.paths ?? {}).map((path) => fill(path))
  for (const [path, want] of Object.entries(e.after?.paths ?? {})) checkPath(label, fill(path), want, before, now, w)
  const namedOrAbove = (key: string): boolean => named.some((n) => under(n, key))
  expect([...now.keys()].filter((key) => key.endsWith('.tmp') && !namedOrAbove(key)), `${label}: no work name left`).toEqual([])
  if (e.after?.rest === 'unchanged') {
    const twinWorld = makeWorld(c)
    const twin = startApp(twinWorld, c, { noHook: true })
    await windowUp(twin, `${label} (twin)`)
    const alone = snapshot(twinWorld.root)
    const free = (key: string): boolean => key === 'updates/update.log' || named.some((n) => under(key, n) || n.startsWith(`${key}/`))
    const keys = new Set([...alone.keys(), ...now.keys()])
    expect([...keys].filter((key) => !free(key) && alone.get(key) !== now.get(key)).sort(), `${label}: the rest of the drive as the confirmation alone leaves it`).toEqual([])
  }
}

/** A case's own start, from its drive, with its expected end. */
async function runCase(c: HookCase, label = c.id): Promise<{ w: World; s: Started }> {
  const w = makeWorld(c)
  const before = snapshot(w.root)
  const logFrom = logLines(w).length
  const s = startApp(w, c)
  await windowUp(s, label)
  await checkEnd(label, c, c.expect, w, s, before, logFrom)
  return { w, s }
}

/** `host.os` (the hook folder's default: win32): the systems a case runs on. */
const runsHere = (host: HookHost | undefined): boolean => {
  const os = host?.os ?? 'win32'
  return Array.isArray(os) ? os.includes(OS) : os === OS
}
/** A case whose drive holds a link runs where this host can make one. */
const needsLink = (c: { drive?: { set?: Record<string, Entry | null> } }): boolean => Object.values(c.drive?.set ?? {}).some((entry) => entry !== null && typeof entry.link === 'string')
const runnable = (c: HookCase): boolean => runsHere(c.host) && (!needsLink(c) || SYMLINKS)
/** `sameAs`: another case's drive and end (`../hook/order.json#or01-first-start`). */
function resolved(c: HookCase): HookCase {
  const same = c.sameAs ?? c.expect.sameAs
  if (same === undefined) return c
  const id = same.split('#')[1]!
  const other = ORDER.cases.find((x) => x.id === id)!
  return c.sameAs !== undefined ? { ...other, id: c.id } : { ...other, id: c.id, drive: c.drive ?? other.drive, host: c.host ?? other.host }
}

// ---- the goldens

describe('F-22 (P8 adds) golden: when the post-update hook runs (hook/trigger.json; record §6.9 "The trigger", "The per-drive part")', () => {
  it.for(TRIGGER.cases.map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    if (!runnable(c)) ctx.skip()
    await runCase(c)
  })
})

describe('F-22 (P8 adds) golden: the hook\u{2019}s order (hook/order.json; record §6.9 "The order", "What it logs")', () => {
  it.for(ORDER.cases.filter((c) => c.id !== 'or09-go-back-while-the-part-runs').map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    if (!runnable(c)) ctx.skip()
    await runCase(c)
  })

  // or09 is T7.5b's ("Go back" is offered and answers `busy` by the hook's state): the hook's part of it is that state, at
  // the two moments the case names, here read from the hook the service was handed.
  it('or09\u{2019}s seam: before (2b) ended the save has not ended and the part runs; after it, the save has ended while the part still runs', async (ctx) => {
    const c = ORDER.cases.find((x) => x.id === 'or09-go-back-while-the-part-runs')!
    if (!runnable(c)) ctx.skip()
    const w = makeWorld(c)
    const inSave = holdAt('open', 'updates/after-update.txt.tmp')
    const inRecord = holdAt('open', 'config/drive-release.json.tmp')
    const s = startApp(w, c, { holds: [inSave, inRecord] })
    const confirmation = s.service.confirmAtWindowUp()
    await within(inSave.reached, 'or09: (2b) reached')
    expect(s.hook.state()).toMatchObject({ hook: true, perDrive: 'running', saveEnded: false })
    inSave.release()
    await within(inRecord.reached, 'or09: (6) reached')
    expect(s.hook.state()).toMatchObject({ hook: true, perDrive: 'running', saveEnded: true })
    inRecord.release()
    await within(confirmation, 'or09: the confirmation')
    await within(Promise.all(s.runs), 'or09: the hook', 20_000)
    expect(s.hook.state()).toMatchObject({ perDrive: 'ended', saveEnded: true })
  })
})

describe('F-22 (P8 adds) golden: the re-verification (2a) and UPD-APP-DAMAGED\u{2019}s data (hook/reverify.json; record §6.9, §5.7 `appDamaged`)', () => {
  it.for(REVERIFY.cases.map((c) => [c.id, c] as const))('%s', async ([, rv], ctx) => {
    const c: HookCase = { id: rv.id, host: rv.host, drive: rv.drive, expect: { hookLogHead: [rv.expect.line], status: { appDamaged: rv.expect.appDamaged } } }
    if (!runnable(c)) ctx.skip()
    await runCase(c)
  })

  // The orchestrator's rulings-1 Q3 (no golden case): a root app whose read fails is not hashed and not damaged, and
  // `apps=` counts only the apps hashed. On rv02's drive, whose Mac app differs, so a failed read taken for "different"
  // would name it.
  it('a root app whose read fails is not hashed and not damaged: `apps` drops it, the notice does not stand', async (ctx) => {
    const rv02 = REVERIFY.cases.find((x) => x.id === 'rv02-app-differs')!
    const base: HookCase = { id: 'rv02-read-fails', host: rv02.host, drive: rv02.drive, expect: {} }
    if (!runnable(base)) ctx.skip()
    const w = makeWorld(base)
    const mac = rootApps(w.root).find((a) => a.system === 'darwin' && a.version === '1.1.0')!.name
    const c: HookCase = {
      ...base,
      event: { start: true, faults: [{ op: 'open', path: mac, code: 'EIO', syscall: 'open' }] },
      expect: { hookLogHead: ['r1-app {os} reverified version=1.1.0 apps=2 starts=3 damaged=0 envelope=verified'], status: { appDamaged: null } }
    }
    const before = snapshot(w.root)
    const logFrom = logLines(w).length
    const s = startApp(w, c)
    await windowUp(s, c.id)
    await checkEnd(c.id, c, c.expect, w, s, before, logFrom)
  })
})

describe('F-22 (P8 adds) golden: a run after a kill (hook/rerun.json; record §6.9 "A run after a kill")', () => {
  it.for(RERUN.cases.map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    const r = resolved(c)
    if (!runnable(r)) ctx.skip()
    await runCase(r)
  })
})

describe('F-22 (P8 adds) golden: the previous content set\u{2019}s save (hook/content-save.json; record §6.10 "Who saves it, and when")', () => {
  it.for(SAVE.cases.map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    const r = resolved(c)
    if (!runnable(r)) ctx.skip()
    await runCase(r)
  })

  // §6.10 "Who saves it, and when": "a previous/ or content/ that is not a real folder means no save and so no reconcile
  // at this start". or06 holds content/ as a file; here previous/ itself is a link to a folder outside the drive (a
  // junction on Windows, which needs no privilege) that holds the old apps: nothing is saved through it.
  it('a link at updates/previous: no save through it and no reconcile at this start; the link and its target as they were', async (ctx) => {
    const or06 = ORDER.cases.find((x) => x.id === 'or06-previous-not-a-folder')!
    const c: HookCase = {
      ...or06,
      id: 'previous-link',
      drive: { base: 'updated-p8' },
      expect: {
        perDrive: true,
        hookLogHead: ['r1-app {os} reverified version=1.1.0 apps=3 starts=3 damaged=0 envelope=verified'],
        noLinesOf: ['reconciled', 'release-written'],
        after: { paths: { 'updates/previous': 'unchanged', LICENSE: 'unchanged', 'config/drive-release.json': 'absent' } }
      }
    }
    if (!runsHere(c.host)) ctx.skip()
    const w = makeWorld(c)
    const outside = join(w.dir, 'outside')
    renameSync(at(w.root, 'updates/previous'), outside)
    symlinkSync(outside, at(w.root, 'updates/previous'), 'junction')
    const held = snapshot(outside)
    const before = snapshot(w.root)
    const logFrom = logLines(w).length
    const s = startApp(w, c)
    await windowUp(s, c.id)
    await checkEnd(c.id, c, c.expect, w, s, before, logFrom)
    expect(snapshot(outside), 'the link\u{2019}s target as it was').toEqual(held)
  })
})

// The record's sentences the goldens hold no case for (§6.9 "`updates/after-update.txt`": "through
// `after-update.txt.tmp`, a flush and a rename, never through a link (a folder or link at the name: not written, logged
// as `facts=not-written`)"), on hook/order.json's or07 with one change each.
describe('updates/after-update.txt: through its work name, never through a link (record §6.9; or07\u{2019}s form)', () => {
  const or07 = ORDER.cases.find((c) => c.id === 'or07-facts-file-name-is-a-folder')!
  const savedLine = (facts: string): string => `r1-app ${OS} content-saved version=1.1.0 saved=5 added=3 facts=${facts} result=saved`

  it('a file left at the work name by a cut run is replaced: the facts are written, no work name stays', async (ctx) => {
    const c: HookCase = {
      ...or07,
      id: 'facts-tmp-left',
      drive: { base: 'updated-p8', set: { 'updates/after-update.txt.tmp': { text: 'version 1.0.0\nnew cut\n' } } },
      expect: { hookLogIncludes: [savedLine('written')], after: { paths: { 'updates/after-update.txt': { lines: ['version 1.1.0', 'new g29-b'], eol: 'lf' } } } }
    }
    if (!runsHere(c.host)) ctx.skip()
    await runCase(c)
  })

  it('a folder at the work name: not written, logged, and the rest of the hook runs', async (ctx) => {
    const c: HookCase = {
      ...or07,
      id: 'facts-tmp-folder',
      drive: { base: 'updated-p8', set: { 'updates/after-update.txt.tmp/x': { text: 'x\n' } } },
      expect: { hookLog: or07.expect.hookLog, after: { paths: { 'updates/after-update.txt': 'absent', 'updates/after-update.txt.tmp/x': 'unchanged' } } }
    }
    if (!runsHere(c.host)) ctx.skip()
    const { w } = await runCase(c)
    expect(snapshot(w.root).get('updates/after-update.txt.tmp')).toBe('dir')
  })

  it.skipIf(!SYMLINKS)('a link at the name is never written through: not written, the link and its target as they were', async (ctx) => {
    const c: HookCase = {
      ...or07,
      id: 'facts-link',
      drive: { base: 'updated-p8', set: { 'updates/after-update.txt': { link: 'updates/elsewhere.txt' }, 'updates/elsewhere.txt': { text: 'mine\n' } } },
      expect: { hookLog: or07.expect.hookLog, after: { paths: { 'updates/after-update.txt': 'unchanged', 'updates/elsewhere.txt': 'unchanged' } } }
    }
    if (!runsHere(c.host)) ctx.skip()
    await runCase(c)
  })
})

describe('F-32 golden: the facts the hook writes at (2b) (after-update/facts.json; record §6.4 "What counts as a new model", §6.9 "W-32\u{2019}s lines")', () => {
  /** after-update/world.json with a case's `world` changes, laid as a drive and a bundle. */
  function factWorld(changes: Record<string, Json> = {}): World {
    const dir = tempRoot('post-update-facts')
    const root = join(dir, 'drive')
    const resources = join(dir, 'resources')
    mkdirSync(root)
    const part = <T>(name: 'bundle' | 'mirror' | 'models', all: Record<string, T>): Record<string, T> | null => {
      const change = changes[name]
      if (change === undefined) return all
      if (change.folder === 'missing') return null
      if (Array.isArray(change.only)) return Object.fromEntries(Object.entries(all).filter(([path]) => (change.only as string[]).includes(path)))
      return change as Record<string, T>
    }
    for (const [path, value] of Object.entries(part('bundle', FACT_WORLD.bundle) ?? {})) writeAt(resources, `model-manifests/${path}`, Buffer.from(value.text, 'utf8'))
    const mirror = part('mirror', FACT_WORLD.mirror)
    if (mirror !== null) {
      mkdirSync(at(root, 'model-manifests'), { recursive: true })
      for (const [path, value] of Object.entries(mirror)) writeAt(root, `model-manifests/${path}`, Buffer.from(value.text, 'utf8'))
    }
    for (const [path, value] of Object.entries(part('models', FACT_WORLD.models) ?? {})) writeAt(root, path, Buffer.alloc(value.bytes, value.repeat))
    writeAt(resources, 'owned-hashes.txt', Buffer.from(FACT_WORLD.table.text, 'utf8'))
    return { dir, root, resources }
  }

  it.each(FACTS.cases.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    const w = factWorld(c.world)
    const lines = await afterUpdateFacts({
      root: w.root,
      platform: OS,
      runningVersion: '1.1.0',
      resourcesPath: w.resources,
      bundledManifestsDir: join(w.resources, 'model-manifests'),
      fs: NODE_RECONCILE_FS
    })
    expect(c.expect.eol).toBe('lf')
    expect(lines).toEqual(c.expect.lines)
  })
})

describe('UPD-APP-DAMAGED on the notice channel (notices/codes-p8.json; record §5.7 "When a shown notice is logged", "The notice channel")', () => {
  const rv02 = REVERIFY.cases.find((c) => c.id === 'rv02-app-differs')!
  const rv01 = REVERIFY.cases.find((c) => c.id === 'rv01-none')!

  it('the channel takes it (codes-p8.json `channelCodes`, the go-back codes T7.5b\u{2019}s): one notice line, only while status.drive.appDamaged is not null; its ✕ writes nothing', async (ctx) => {
    expect(CODES_P8.channelCodes.list).toContain('UPD-APP-DAMAGED')
    const damaged: HookCase = { id: 'channel-damaged', drive: rv02.drive, expect: {} }
    if (!runsHere(damaged.host)) ctx.skip()
    const w = makeWorld(damaged)
    const s = startApp(w, damaged)
    await windowUp(s, 'channel')
    const from = logLines(w).length
    expect(await s.service.notice({ event: 'shown', code: 'UPD-APP-DAMAGED' })).toEqual({ kind: 'noted' })
    expect(await s.service.notice({ event: 'shown', code: 'UPD-APP-DAMAGED' })).toEqual({ kind: 'noted' })
    expect(logLines(w).slice(from), 'one line per code and process').toEqual([`r1-app ${OS} notice code=UPD-APP-DAMAGED`])
    const tree = snapshot(w.root)
    expect(await s.service.notice({ event: 'closed', code: 'UPD-APP-DAMAGED' })).toEqual({ kind: 'noted' })
    expect(snapshot(w.root), 'its ✕ writes nothing').toEqual(tree)
    expect(logLines(w).slice(from)).toHaveLength(1)
    const drive = (await s.service.status()).drive
    expect(drive.kind === 'prepared' ? drive.appDamaged : 'no drive', 'main keeps the data: the window closes it for the run').toEqual({ systems: ['darwin'] })

    const clean: HookCase = { id: 'channel-clean', drive: rv01.drive, expect: {} }
    const w2 = makeWorld(clean)
    const s2 = startApp(w2, clean)
    await windowUp(s2, 'channel, nothing damaged')
    const from2 = logLines(w2).length
    expect(await s2.service.notice({ event: 'shown', code: 'UPD-APP-DAMAGED' })).toEqual({ kind: 'ignored' })
    expect(logLines(w2).slice(from2)).toEqual([])
  })

  it('a service built with no hook (P7\u{2019}s, T8.0g Q1) answers appDamaged null and ignores the code', async (ctx) => {
    const c: HookCase = { id: 'no-hook', drive: rv02.drive, expect: {} }
    if (!runsHere(c.host)) ctx.skip()
    const w = makeWorld(c)
    const s = startApp(w, c, { noHook: true })
    await windowUp(s, 'no hook')
    const drive = (await s.service.status()).drive
    expect(drive.kind === 'prepared' ? drive.appDamaged : 'no drive').toBeNull()
    expect(await s.service.notice({ event: 'shown', code: 'UPD-APP-DAMAGED' })).toEqual({ kind: 'ignored' })
  })
})

describe('the hook never holds the confirmation or a status answer (record §6.9 "How long it may take, and what the user sees")', () => {
  it('while (2a) is held at the first app\u{2019}s read, the confirmation has ended, `updated` is answered and appDamaged is null', async (ctx) => {
    const or01 = ORDER.cases.find((c) => c.id === 'or01-first-start')!
    if (!runsHere(or01.host)) ctx.skip()
    const w = makeWorld(or01)
    const app = rootApps(w.root).find((a) => a.system === OS)!.name
    const inCheck = holdAt('open', app)
    const s = startApp(w, or01, { holds: [inCheck] })
    await within(s.service.confirmAtWindowUp(), 'the confirmation, with (2a) held')
    await within(inCheck.reached, '(2a) reached the app')
    const drive = (await within(s.service.status(), 'status while (2a) is held')).drive
    if (drive.kind !== 'prepared') throw new Error(`the drive status is ${drive.kind}`)
    expect(drive.updated?.version).toBe('1.1.0')
    expect(drive.appDamaged).toBeNull()
    expect(s.hook.state()).toMatchObject({ perDrive: 'running', saveEnded: false })
    inCheck.release()
    await within(Promise.all(s.runs), 'the hook', 20_000)
    await until(() => hookLines(w).length === 4, 'the hook\u{2019}s four lines')
  })
})

// App-update T8.6 (record §6.9 "The order": "(5a) the prune of §6.6 (T8.0b) and (5b) on macOS the cache prune", "Steps
// (3) to (5) run at every start that meets their own triggers, whether or not the per-drive part ran"; "The macOS cache
// prune: where and when": "on macOS only, at step (5b) of every start that meets the trigger with `<system>` `darwin`"):
// the hook's own handling of the step it is handed, each step a recorder. The hook is run as the service runs it, on a
// scratch drive newly confirmed on the row's system, with an empty bundle (so (2b), (2c) and (6) run) or a record that
// says the part is done. What the step removes is updates-mac-cache-prune.test.ts's; its wiring
// update-service-deps.test.ts's.
describe('step (5b), the macOS cache prune: darwin only, after (3) and (5a) and before (6); one that fails holds nothing (record §6.9 "The order")', () => {
  function runHook(system: Os, options: { done?: boolean; rejects?: Error; partThrows?: Error } = {}) {
    const resources = tempRoot('post-update-steps-resources')
    mkdirSync(join(resources, 'model-manifests'))
    const root = tempRoot('post-update-steps-drive')
    const updatesDir = join(root, 'updates')
    mkdirSync(join(updatesDir, 'confirmed'), { recursive: true })
    writeFileSync(join(updatesDir, 'confirmed', `1.1.0_${system}`), '')
    mkdirSync(join(root, 'config'))
    if (options.done === true) writeFileSync(join(root, 'config', 'drive-release.json'), '{"format":1,"app_version":"1.1.0","highest_version_seen":"1.1.0"}')
    const timeline: string[] = []
    const step = (label: string) => async (run: { platform: NodeJS.Platform }) => {
      timeline.push(`step ${label} ${run.platform}`)
    }
    const rejecting = async (): Promise<void> => {
      timeline.push('step (5b) rejects')
      throw options.rejects
    }
    const hook = createPostUpdateHook({
      // T8.8a fix round 1, K3 (a recorded setup change): the hook runs in a packaged app only. _Was:_ no `packaged`.
      packaged: true,
      resourcesPath: resources,
      bundledManifestsDir: join(resources, 'model-manifests'),
      fs: NODE_RECONCILE_FS,
      ...(options.partThrows === undefined
        ? {}
        : {
            afterUpdateChanged: () => {
              throw options.partThrows
            }
          }),
      steps: { engineOffer: step('(3)'), prune: step('(5a)'), macCachePrune: options.rejects === undefined ? step('(5b)') : rejecting }
    })
    const run = hook.run({ root, updatesDir, platform: system, system, runningVersion: '1.1.0', keys: [], envelopes: new Map(), log: (event) => timeline.push(`log ${event}`) })
    return { root, hook, run, timeline }
  }
  /** The timeline's steps and the two lines around them: (2c)'s last and (6)'s. */
  const around = (timeline: string[]): string[] => timeline.filter((x) => x.startsWith('step ') || x === 'log reconciled' || x === 'log release-written')

  it.each<Os>(['win32', 'linux', 'darwin'])('a start confirmed on %s: (5b) is called on darwin only, once, after (3) and (5a), before (6)', async (system) => {
    const { hook, run, timeline } = runHook(system)
    await within(run, `${system}: the hook`, 20_000)
    expect(around(timeline)).toEqual([
      'log reconciled',
      `step (3) ${system}`,
      `step (5a) ${system}`,
      ...(system === 'darwin' ? ['step (5b) darwin'] : []),
      'log release-written'
    ])
    expect(hook.state()).toMatchObject({ hook: true, perDrive: 'ended' })
  })

  it('the per-drive part already done: (5b) runs all the same, after (3) and (5a)', async () => {
    const { hook, run, timeline } = runHook('darwin', { done: true })
    await within(run, 'the hook')
    expect(timeline).toEqual(['step (3) darwin', 'step (5a) darwin', 'step (5b) darwin'])
    expect(hook.state()).toMatchObject({ hook: true, perDrive: 'done' })
  })

  it('a (5b) that rejects holds nothing: (6) writes the record after it, and the run rejects with that error after (6)', async () => {
    const failure = new Error('the cache prune failed')
    const { root, hook, run, timeline } = runHook('darwin', { rejects: failure })
    await expect(within(run, 'the hook', 20_000)).rejects.toBe(failure)
    expect(around(timeline)).toEqual(['log reconciled', 'step (3) darwin', 'step (5a) darwin', 'step (5b) rejects', 'log release-written'])
    // (6) wrote the record: a root with no app keeps no `app_version` (§8.5), and `highest_version_seen` is the running one.
    const record = readDriveRelease(root)
    expect(record.kind === 'record' ? record.highestVersionSeen : record.kind).toEqual({ state: 'valid', value: '1.1.0' })
    expect(hook.state()).toMatchObject({ hook: true, perDrive: 'ended' })
  })

  // T8.8a fix round 1, K9 (review r4 n4; record §6.9 "The order": "A throw out of the per-drive part that none of its
  // steps catches … ends the part for this start, writes one content-free line to `app.log` … and no `update.log`
  // line"). The throw here is the event's call after (2c), the one call of the part outside every step's catch; its
  // error carries a path and a message, which the line never holds. Steps (3) and (5a) still run, (6) does not.
  it('a throw out of the per-drive part ends it for this start: one content-free app.log line, (3) and (5a) run, (6) does not (K9)', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    try {
      const thrown = Object.assign(new Error("EIO: i/o error, open '/drive/secret path/x'"), { code: 'EIO', syscall: 'open', path: '/drive/secret path/x' })
      const { hook, run, timeline } = runHook('linux', { partThrows: thrown })
      await within(run, 'the hook', 20_000)
      expect(around(timeline)).toEqual(['log reconciled', 'step (3) linux', 'step (5a) linux'])
      expect(timeline.filter((x) => x.startsWith('log ')), 'the part\u{2019}s own lines before the throw; none for it, none of (6)').toEqual([
        'log reverified',
        'log content-saved',
        'log reconciled'
      ])
      expect(warn.mock.calls).toEqual([
        ['Post-update hook: the per-drive part ended on an error no step answers', { cause: 'per-drive-part-threw', code: 'EIO', syscall: 'open' }]
      ])
      expect(JSON.stringify(warn.mock.calls)).not.toContain('secret')
      expect(hook.state()).toMatchObject({ hook: true })
    } finally {
      warn.mockRestore()
    }
  })
})
