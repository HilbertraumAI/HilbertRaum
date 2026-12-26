import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import {
  bundleManifestPaths,
  isChatGroupPath,
  NODE_RECONCILE_FS,
  OWNED_HASHES_FILE,
  ownedPaths,
  parseOwnedHashTable,
  readOwnedHashTable,
  RECONCILE_NEVER_WRITES,
  reconcileDrive,
  retiredPaths,
  shippedPaths,
  type ReconcileFileSystem,
  type ReconcileInput
} from '../../src/main/services/updates/reconcile'
import { START_FILE_NAMES } from '../../src/main/services/updates/drive-release'
import { formatRegisteredLine, type UpdateLogField } from '../../src/main/services/updates/update-log'
import { canLink, dirSymlink, type FolderLink } from '../helpers/folder-links'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// F-29 (app-update T8.2; docs/app-updates.md §6.3 "P8's reconcile values", §6.2 "The bundled files" and "The execute
// bit"): the owned-hash table's reader, which drive paths the app owns, and the reconcile per path. The expected values
// are T8.0g's golden (tests/fixtures/updates/owned-hashes/), written from the record before any code existed; every
// row reads the JSON and never copies it. The reconcile runs on a scratch drive and a scratch `<resources>` laid down
// from world.json, through the real file system (node:fs/promises); a fault is one call made to fail by its path.

const DIR = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'owned-hashes')
const read = <T>(name: string): T => JSON.parse(readFileSync(join(DIR, name), 'utf8')) as T

type Os = 'win32' | 'darwin' | 'linux'
type DriveEntry =
  | { t: string; mode?: string }
  | { text: string }
  | { file: string }
  | { link: string }
  | { junction: string }
  | { repeat: string; bytes: number }
type AfterEntry = DriveEntry | 'absent' | 'unchanged'
type BundleChange = string | { text: string } | { tableOf: string; header: string } | null
interface World {
  running: string
  texts: Record<string, { text: string; sha256: string; bytes: number }>
  tables: Record<string, { text: string; sha256: string }>
  bundle: { entries: Record<string, string> }
}
interface Fault {
  op: string
  path: string
  code: string
  syscall: string
}
interface ReconcileCase {
  id: string
  why: string
  host?: { os?: Os | Os[] }
  table?: 'golden' | 'renamed' | 'none' | 'other-header'
  bundle?: Record<string, BundleChange>
  drive: { base?: string; set?: Record<string, DriveEntry | null>; sameAs?: string }
  event?: { faults?: Fault[] }
  expect:
    | { sameAs: string }
    | {
        after: { paths: Record<string, AfterEntry>; rest: 'unchanged'; noTmpLeft?: boolean }
        order?: string[]
        log: string[]
      }
}
interface TableCase {
  id: string
  bytes: { tableOf?: string; text?: string; hexPrefix?: string; thenTableOf?: string; padTo?: number }
  lines?: Array<[string, string, string, boolean]>
  table?: 'none'
}

const WORLD = read<World>('world.json')
const TABLE = read<{ read: TableCase[] }>('table.json')
const OWNED = read<{
  paths: Array<{ path: string; owned: boolean; reconcileWrites?: boolean; startFile?: boolean; chatGroup?: boolean }>
  shipped: { shippedPaths: string[]; retiredPaths: string[] }
  noTable: { ownedOfA: string[] }
}>('owned-paths.json')
const RECONCILE = read<{ bases: Record<string, { entries: Record<string, DriveEntry> }>; cases: ReconcileCase[] }>('reconcile.json')
const HERE = process.platform as Os
const NOW = new Date('2026-12-18T10:00:00.000Z')

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const scratch = (label: string): string => realpathSync.native(mkdtempSync(join(tmpdir(), `hr-reconcile-${label}-`)))
const at = (root: string, rel: string): string => join(root, ...rel.split('/'))

/** The bytes of a world text by its name. */
function textBytes(name: string): Buffer {
  const text = WORLD.texts[name]
  if (text === undefined) throw new Error(`no world text ${name}`)
  return Buffer.from(text.text, 'utf8')
}

/** A table's bytes: a world table, or one with another first line. */
function tableBytes(name: string, header?: string): Buffer {
  const text = WORLD.tables[name]!.text
  return Buffer.from(header === undefined ? text : `${header}\n${text.slice(text.indexOf('\n') + 1)}`, 'utf8')
}

/** One bundle value of world.json as bytes. */
function bundleBytes(value: string): Buffer {
  const table = /^\{table:(.+)\}$/.exec(value)
  if (table) return tableBytes(table[1]!)
  const script = /^\{script:(.+)\}$/.exec(value)
  if (script) return Buffer.from(`# ${script[1]} of the running version\n`, 'utf8')
  return textBytes(value)
}

/** `<resources>` as world.json lays it down, with the case's changes. */
function layBundle(resources: string, changes: Record<string, BundleChange> = {}): void {
  const entries = new Map<string, Buffer | null>(Object.entries(WORLD.bundle.entries).map(([p, v]) => [p, bundleBytes(v)]))
  for (const [p, change] of Object.entries(changes)) {
    if (change === null) entries.set(p, null)
    else if (typeof change === 'string') entries.set(p, bundleBytes(change))
    else if ('text' in change) entries.set(p, Buffer.from(change.text, 'utf8'))
    else entries.set(p, tableBytes(change.tableOf, change.header))
  }
  for (const [p, bytes] of entries) {
    if (bytes === null) continue
    mkdirSync(dirname(at(resources, p)), { recursive: true })
    writeFileSync(at(resources, p), bytes)
  }
}

/** One drive entry: files first (a link's or a junction's target may be one of them), links after. */
function layDrive(root: string, entries: Record<string, DriveEntry>): void {
  const links: Array<[string, DriveEntry]> = []
  for (const [p, entry] of Object.entries(entries)) {
    if ('link' in entry || 'junction' in entry) {
      links.push([p, entry])
      continue
    }
    mkdirSync(dirname(at(root, p)), { recursive: true })
    if ('t' in entry) writeFileSync(at(root, p), textBytes(entry.t))
    else if ('text' in entry) writeFileSync(at(root, p), entry.text)
    else if ('file' in entry) writeFileSync(at(root, p), `${entry.file}\n`)
    else writeFileSync(at(root, p), Buffer.alloc(entry.bytes, entry.repeat))
  }
  for (const [p, entry] of links) {
    mkdirSync(dirname(at(root, p)), { recursive: true })
    if ('link' in entry) symlinkSync(at(root, entry.link), at(root, p), 'file')
    else if ('junction' in entry) {
      mkdirSync(at(root, entry.junction), { recursive: true })
      symlinkSync(at(root, entry.junction), at(root, p), 'junction')
    }
  }
}

/** Every entry under `root` by lstat, never through a link: a file's sha256 and mode, a link's target, a folder. */
type Snapshot = Map<string, string>
function snapshot(root: string): Snapshot {
  const out: Snapshot = new Map()
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      const rel = relative(root, full).split(sep).join('/')
      const info = lstatSync(full)
      if (info.isSymbolicLink()) out.set(rel, `link ${readlinkSync(full)}`)
      else if (info.isDirectory()) {
        out.set(rel, 'dir')
        walk(full)
      } else out.set(rel, `file ${sha256(readFileSync(full))} ${(info.mode & 0o777).toString(8)}`)
    }
  }
  walk(root)
  return out
}

/** The bases with a case's `set` (null: no entry). */
function driveEntries(c: ReconcileCase): Record<string, DriveEntry> {
  const drive = c.drive.sameAs !== undefined ? caseById(c.drive.sameAs).drive : c.drive
  const entries: Record<string, DriveEntry> = { ...RECONCILE.bases[drive.base!]!.entries }
  for (const [p, entry] of Object.entries(drive.set ?? {})) {
    if (entry === null) delete entries[p]
    else entries[p] = entry
  }
  return entries
}

function caseById(id: string): ReconcileCase {
  const found = RECONCILE.cases.find((c) => c.id === id)
  if (found === undefined) throw new Error(`no case ${id}`)
  return found
}

/** A case's expected end, `sameAs` resolved. */
function expectedOf(c: ReconcileCase): Exclude<ReconcileCase['expect'], { sameAs: string }> {
  const e = c.expect
  return 'sameAs' in e ? expectedOf(caseById(e.sameAs)) : e
}

const fileLinks = canLink((target, link) => symlinkSync(target, link, 'file'))
const junctions = HERE === 'win32'
/**
 * The system a case runs as on this host, or null when this host cannot lay its drive down or check its end. A case
 * names its system (`host.os`) when its row depends on one: a junction is Windows' (r04), a mode bit a macOS or Linux
 * file system's (r12). A file link (r03) needs a host that can make one (Windows: the privilege or developer mode).
 * Otherwise the case runs as its first system: the reconcile takes the system it applies as an argument (r13's chmod
 * faults run on every host).
 */
function systemFor(c: ReconcileCase): Os | null {
  const named = c.host?.os === undefined ? [HERE] : ([] as Os[]).concat(c.host.os)
  const entries = Object.values(driveEntries(c))
  if (entries.some((e) => 'junction' in e) && !junctions) return null
  if (entries.some((e) => 'link' in e) && !fileLinks) return null
  const modes = Object.values(expectedOf(c).after.paths).some((p) => typeof p === 'object' && 'mode' in p)
  if (modes) return named.includes(HERE) && HERE !== 'win32' ? HERE : null
  return named.includes(HERE) ? HERE : named[0]!
}

interface Run {
  root: string
  before: Snapshot
  after: Snapshot
  lines: string[]
  order: string[]
  result: Awaited<ReturnType<typeof reconcileDrive>>
}

/** Lays the case down, runs the reconcile once as `os`, and returns the drive before and after with what it logged. */
async function runCase(c: ReconcileCase, os: Os, overrides: Partial<ReconcileInput> = {}): Promise<Run> {
  const top = scratch(c.id.slice(0, 3))
  const root = join(top, 'drive')
  const resources = join(top, 'resources')
  mkdirSync(root)
  mkdirSync(resources)
  layBundle(resources, c.bundle)
  layDrive(root, driveEntries(c))
  const before = snapshot(root)
  const lines: string[] = []
  const order: string[] = []
  const faults = c.event?.faults ?? []
  const driveRel = (p: string): string => relative(root, p).split(sep).join('/')
  const fault = (op: string, p: string): Fault | undefined => faults.find((f) => f.op === op && at(root, f.path) === p)
  const fs: ReconcileFileSystem = {
    ...NODE_RECONCILE_FS,
    rename: async (from, to) => {
      await NODE_RECONCILE_FS.rename(from, to)
      order.push(driveRel(to))
    },
    unlink: async (p) => {
      await NODE_RECONCILE_FS.unlink(p)
      if (!p.endsWith('.tmp')) order.push(driveRel(p))
    },
    // T8.8a fix round 1, K2: the mode is set on the work file `<P>.tmp`, through its own handle, before the rename; a
    // case's `chmod` fault names P and fails the mode change of P's work file (r13).
    open: async (p, flags) => {
      const handle = await NODE_RECONCILE_FS.open(p, flags)
      const f = p.endsWith('.tmp') ? fault('chmod', p.slice(0, -'.tmp'.length)) : undefined
      if (f === undefined) return handle
      return {
        ...handle,
        chmod: async () => {
          throw Object.assign(new Error(`${f.code}: ${f.syscall}`), { code: f.code, syscall: f.syscall })
        }
      }
    }
  }
  const input: ReconcileInput = {
    root,
    platform: os,
    runningVersion: WORLD.running,
    resourcesPath: resources,
    bundledManifestsDir: join(resources, 'model-manifests'),
    ...overrides
  }
  const log = (event: 'reconciled', fields: readonly UpdateLogField[]): void => {
    const line = formatRegisteredLine(event, fields, { platform: os, now: NOW })
    lines.push(line === null ? `<unregistered ${event}>` : line.replace(/ t=\S+$/, ''))
  }
  const result = await reconcileDrive(input, { fs, log })
  return { root, before, after: snapshot(root), lines, order, result }
}

/** What an `after` entry says the snapshot holds at that path. */
function expectEntry(run: Run, p: string, want: AfterEntry): void {
  const got = run.after.get(p)
  if (want === 'absent') return expect(got, p).toBeUndefined()
  if (want === 'unchanged') return expect(got, p).toBe(run.before.get(p))
  if ('t' in want) {
    expect(got?.split(' ').slice(0, 2).join(' '), p).toBe(`file ${sha256(textBytes(want.t))}`)
    if (want.mode !== undefined) expect(got?.split(' ')[2], `${p} mode`).toBe(want.mode.replace(/^0/, ''))
    return
  }
  if ('link' in want) return expect(got, p).toBe(`link ${at(run.root, want.link)}`)
  if ('junction' in want) {
    expect(got?.startsWith('link '), p).toBe(true)
    return expect(realpathSync.native(at(run.root, p))).toBe(realpathSync.native(at(run.root, want.junction)))
  }
  throw new Error(`no check for ${JSON.stringify(want)}`)
}

describe('F-29 golden: the world every P8 folder builds on (world.json)', () => {
  it('each text and each table is the bytes its sha256 and size name', () => {
    for (const [name, text] of Object.entries(WORLD.texts)) {
      expect(sha256(textBytes(name)), name).toBe(text.sha256)
      expect(textBytes(name).length, name).toBe(text.bytes)
    }
    for (const [name, table] of Object.entries(WORLD.tables)) expect(sha256(tableBytes(name)), name).toBe(table.sha256)
  })
})

describe('F-29 golden: the owned-hash table\u{2019}s reader (table.json; record §6.3 "The table\u{2019}s format")', () => {
  it.each(TABLE.read.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    let bytes: Buffer = Buffer.alloc(0)
    if (c.bytes.text !== undefined) bytes = Buffer.from(c.bytes.text, 'utf8')
    if (c.bytes.tableOf !== undefined) bytes = tableBytes(c.bytes.tableOf)
    if (c.bytes.hexPrefix !== undefined) bytes = Buffer.concat([Buffer.from(c.bytes.hexPrefix, 'hex'), tableBytes(c.bytes.thenTableOf!)])
    if (c.bytes.padTo !== undefined) bytes = Buffer.concat([bytes, Buffer.alloc(c.bytes.padTo - bytes.length - 1, 'a'), Buffer.from('\n')])
    if (c.bytes.padTo !== undefined) expect(bytes.length).toBe(c.bytes.padTo)
    const file = join(scratch('table'), OWNED_HASHES_FILE)
    writeFileSync(file, bytes)
    const table = await readOwnedHashTable(NODE_RECONCILE_FS, file, HERE)
    if (c.table === 'none') return expect(table).toBeNull()
    expect(table?.lines.map((l) => [l.path, l.sha256, l.version, l.shipped])).toEqual(c.lines)
  })

  it('no file, or a folder at the name, reads as no table', async () => {
    const dir = scratch('table-kinds')
    expect(await readOwnedHashTable(NODE_RECONCILE_FS, join(dir, OWNED_HASHES_FILE), HERE)).toBeNull()
    mkdirSync(join(dir, OWNED_HASHES_FILE))
    expect(await readOwnedHashTable(NODE_RECONCILE_FS, join(dir, OWNED_HASHES_FILE), HERE)).toBeNull()
  })
})

describe('F-29 golden: which drive paths the app owns (owned-paths.json; record §6.3 "The owned files")', () => {
  const golden = parseOwnedHashTable(tableBytes('golden'))!
  const owned = new Set(ownedPaths(golden, []))

  it.each(OWNED.paths.map((p) => [p.path, p] as const))('%s', (_path, p) => {
    expect(owned.has(p.path), 'owned').toBe(p.owned)
    expect(RECONCILE_NEVER_WRITES.includes(p.path), 'never written').toBe(p.reconcileWrites === false)
    expect(START_FILE_NAMES.includes(p.path), 'a start file').toBe(p.startFile === true)
    if (p.chatGroup !== undefined) expect(isChatGroupPath(p.path), 'the chat group').toBe(p.chatGroup)
  })

  it('shipped and retired come from the table\u{2019}s marks, never from the bundle folder', () => {
    expect(shippedPaths(golden)).toEqual(OWNED.shipped.shippedPaths)
    expect(retiredPaths(golden)).toEqual(OWNED.shipped.retiredPaths)
  })

  it('with no usable table the owned paths of (a) are the bundle folder\u{2019}s .yaml, .yml and README.md files', async () => {
    const resources = scratch('no-table')
    layBundle(resources, { 'model-manifests/notes.txt': { text: 'not a manifest\n' } })
    const ofA = await bundleManifestPaths(NODE_RECONCILE_FS, join(resources, 'model-manifests'))
    expect(ofA).toEqual(OWNED.noTable.ownedOfA)
    const noTable = new Set(ownedPaths(null, ofA))
    for (const p of ofA) expect(noTable.has(p), p).toBe(true)
    expect(noTable.has('model-manifests/chat/g29-old.yaml')).toBe(false) // the golden table's retired path
    expect(noTable.has('LICENSE')).toBe(true)
  })
})

describe('F-29 golden: the reconcile per path (reconcile.json; record §6.3, §6.2 "The execute bit")', () => {
  const runnable = RECONCILE.cases.map((c) => [c.id, c, systemFor(c)] as const)

  // A case this host cannot lay down is skipped, never passed (the next row names which).
  for (const [id, c, os] of runnable) it.skipIf(os === null)(id, async () => {
    const sys = os!
    const run = await runCase(c, sys)
    const want = expectedOf(c)
    expect(run.lines).toEqual(want.log.map((l) => l.replaceAll('{os}', sys)))
    for (const [p, entry] of Object.entries(want.after.paths)) expectEntry(run, p, entry)
    const named = new Set(Object.keys(want.after.paths))
    const restBefore = [...run.before].filter(([p]) => !named.has(p) && ![...named].some((n) => p.startsWith(`${n}/`)))
    for (const [p, entry] of restBefore) expect(run.after.get(p), `rest: ${p}`).toBe(entry)
    const added = [...run.after.keys()].filter((p) => !run.before.has(p) && !named.has(p))
    expect(added.filter((p) => run.after.get(p) !== 'dir'), 'nothing else is made').toEqual([])
    if (want.order !== undefined) expect(run.order).toEqual(want.order)
    if (want.after.noTmpLeft === true) expect([...run.after.keys()].filter((p) => p.endsWith('.tmp'))).toEqual([])
  })

  it('every case runs on some host: the skips are r03 without file links, r04 off Windows, r12 on Windows', () => {
    const skipped = runnable.filter(([, , os]) => os === null).map(([id]) => id)
    const expected = HERE === 'win32' ? [...(fileLinks ? [] : ['r03-not-a-regular-file']), 'r12-execute-bit'] : ['r04-junction']
    expect(skipped).toEqual(expected)
  })
})

// Outcomes the record gives that the golden leaves unasserted (PROVENANCE.md "Not covered": the counts). Each row asserts
// what the record states about the drive, and only the words of the line the record fixes.
describe('the reconcile\u{2019}s outcomes the golden does not cover (record §6.3, §6.2; brief-notes "bundled null")', () => {
  const base = caseById('r15-chat-group-unchanged')
  const LINE = /^r1-app (win32|darwin|linux) reconciled version=1\.1\.0 written=\d+ removed=\d+ kept=\d+ failed=\d+ chat=(refreshed|skipped|unchanged)$/

  it('with `bundled` null no reconcile runs: nothing is written and no line is logged', async () => {
    const run = await runCase(base, HERE, { bundledManifestsDir: null })
    expect(run.result).toBeNull()
    expect(run.lines).toEqual([])
    expect(run.after).toEqual(run.before)
  })

  const folderLink: FolderLink | null = HERE === 'win32' ? (t, l) => symlinkSync(t, l, 'junction') : dirSymlink
  it.runIf(folderLink !== null && canLink(folderLink))('a parent that is not a real folder keeps every path under it (§6.3 "How it writes")', async () => {
    const c: ReconcileCase = { ...base, drive: { base: 'old', set: { 'docs/user-guide.md': null, 'docs/PRIVACY.md': null } } }
    const top = scratch('parent')
    const elsewhere = join(top, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'user-guide.md'), textBytes('guide-1.0.0'))
    const run = await runCaseWith(c, HERE, (root) => folderLink!(elsewhere, join(root, 'docs')))
    expect(readFileSync(join(elsewhere, 'user-guide.md'))).toEqual(textBytes('guide-1.0.0'))
    expect(readdirSync(elsewhere)).toEqual(['user-guide.md'])
    expect(run.after.get('docs')).toBe(run.before.get('docs'))
    expect(run.lines).toHaveLength(1)
    expect(run.lines[0]).toMatch(LINE)
    expect(run.after.get('LICENSE')?.split(' ')[1], 'a path beside the link is still reconciled').toBe(sha256(textBytes('license-1.1.0')))
  })

  it('a folder at <P>.tmp keeps P, and the folder stays (§6.3 "How it writes")', async () => {
    const c: ReconcileCase = { ...base, drive: { base: 'current', set: { LICENSE: { t: 'license-1.0.0' }, 'LICENSE.tmp/x': { text: 'x\n' } } } }
    const run = await runCase(c, HERE)
    expect(run.after.get('LICENSE')).toBe(run.before.get('LICENSE'))
    expect(run.after.get('LICENSE.tmp')).toBe('dir')
    expect(run.after.get('LICENSE.tmp/x')).toBe(run.before.get('LICENSE.tmp/x'))
    expect(run.lines[0]).toMatch(LINE)
    expect(run.lines[0]).toContain(' written=0 ')
  })

  it.runIf(fileLinks)('a source that is a link is no regular file: P is left and counts in failed= (§6.3 "The rule, per path")', async () => {
    const c: ReconcileCase = { ...base, drive: { base: 'current', set: { LICENSE: { t: 'license-1.0.0' } } } }
    const run = await runCaseWith(c, HERE, (_root, resources) => {
      const s = join(resources, 'drive-content', 'LICENSE')
      writeFileSync(join(resources, 'license-real'), textBytes('license-1.1.0'))
      rmSync(s)
      symlinkSync(join(resources, 'license-real'), s, 'file')
    })
    expect(run.after.get('LICENSE')).toBe(run.before.get('LICENSE'))
    expect(run.lines).toEqual([`r1-app ${HERE} reconciled version=1.1.0 written=0 removed=0 kept=0 failed=1 chat=unchanged`])
  })

  it('a start-file name is never a retired path: a table that marks none of its lines shipped removes nothing there', async () => {
    const golden = WORLD.tables.golden!.text
    const unshipped = golden.replace(/^(start-hilbertraum\.sh\t[0-9a-f]{64}\t1\.1\.0)\tshipped$/m, '$1')
    expect(unshipped).not.toBe(golden)
    const c: ReconcileCase = { ...base, bundle: { 'owned-hashes.txt': { text: unshipped } } }
    const run = await runCase(c, HERE)
    expect(run.after.get('start-hilbertraum.sh')).toBe(run.before.get('start-hilbertraum.sh'))
    expect(run.lines[0]).toMatch(LINE)
    expect(run.lines[0]).toContain(' removed=0 ')
  })

  // T8.8a fix round 1, K2 (reviews r1 run 3, r6 F2a; record §6.2 "The execute bit"): a kill right after the rename of
  // start-hilbertraum.sh (every later call fails, as in a process that is gone) must not leave it without its bit, since
  // the next run finds S's bytes there and plans `none`. The bit is set on the work file before the rename, so the file
  // that takes the name already has it. A mode bit is a macOS or Linux file system's: no row on Windows (CI's runs).
  it.runIf(HERE !== 'win32')('a kill right after the rename of start-hilbertraum.sh: the file has mode 0755, and the next run keeps it (§6.2 "The execute bit")', async () => {
    const c = caseById('r12-execute-bit')
    const top = scratch('kill')
    const root = join(top, 'drive')
    const resources = join(top, 'resources')
    mkdirSync(root)
    mkdirSync(resources)
    layBundle(resources, c.bundle)
    layDrive(root, driveEntries(c))
    const sh = at(root, 'start-hilbertraum.sh')
    const gone = { now: false }
    const alive = (): void => {
      if (gone.now) throw Object.assign(new Error('EIO: the process is gone'), { code: 'EIO' })
    }
    const live = <T extends object>(calls: T): T =>
      Object.fromEntries(
        Object.entries(calls).map(([name, call]) => [
          name,
          typeof call === 'function'
            ? async (...args: unknown[]): Promise<unknown> => {
                alive()
                return (call as (...a: unknown[]) => Promise<unknown>)(...args)
              }
            : call
        ])
      ) as T
    const killed: ReconcileFileSystem = {
      ...live(NODE_RECONCILE_FS),
      open: async (p, flags) => {
        alive()
        return live(await NODE_RECONCILE_FS.open(p, flags))
      },
      rename: async (from, to) => {
        alive()
        await NODE_RECONCILE_FS.rename(from, to)
        if (to === sh) gone.now = true
      }
    }
    const input: ReconcileInput = { root, platform: HERE, runningVersion: WORLD.running, resourcesPath: resources, bundledManifestsDir: join(resources, 'model-manifests') }
    await reconcileDrive(input, { fs: killed, log: () => undefined }).catch(() => undefined)
    expect(gone.now, 'the kill came').toBe(true)
    expect(readFileSync(sh), 'the new bytes took the name').toEqual(textBytes('sh-1.1.0'))
    await reconcileDrive(input, { fs: NODE_RECONCILE_FS, log: () => undefined })
    expect(readFileSync(sh), 'the next run leaves the bytes').toEqual(textBytes('sh-1.1.0'))
    expect((lstatSync(sh).mode & 0o777).toString(8), 'start-hilbertraum.sh after the next run').toBe('755')
  })
})

/** runCase with one more step after the drive and the bundle are laid down (a link at a parent, a link at a source). */
async function runCaseWith(c: ReconcileCase, os: Os, more: (root: string, resources: string) => void): Promise<Run> {
  const top = scratch(`${c.id.slice(0, 3)}-more`)
  const root = join(top, 'drive')
  const resources = join(top, 'resources')
  mkdirSync(root)
  mkdirSync(resources)
  layBundle(resources, c.bundle)
  layDrive(root, driveEntries(c))
  more(root, resources)
  const before = snapshot(root)
  const lines: string[] = []
  const result = await reconcileDrive(
    { root, platform: os, runningVersion: WORLD.running, resourcesPath: resources, bundledManifestsDir: join(resources, 'model-manifests') },
    {
      fs: NODE_RECONCILE_FS,
      log: (event, fields) => {
        lines.push((formatRegisteredLine(event, fields, { platform: os, now: NOW }) ?? `<unregistered ${event}>`).replace(/ t=\S+$/, ''))
      }
    }
  )
  return { root, before, after: snapshot(root), lines, order: [], result }
}
