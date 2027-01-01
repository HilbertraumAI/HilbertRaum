import { describe, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'

// App-update T8.5a (F-31, record docs/app-updates.md §6.6 "P8's engine-folder values", §6.5 "P8's engine values after an
// update"; F-33's install half): the engine pin folders against T8.0h's goldens tests/fixtures/updates/engine-pins/
// (pin, complete, lookup, mode, removal, cleanup, install, prune, release1) and engine-offer/offer.json's status; with
// T8.4 (§6.5 "The yaml and the notices (T8.4, B3)", §6.3 "The rule, per path" and "How it writes" for one path) the
// drive's yaml and notices after a job, engine-offer/definitions.json and every other golden's `linesOf['drive-definitions']`
// and paths of the two files. Every expected value is read from the golden; the drive, the bundle (the yaml as
// `ctx.bundledManifestsDir`, `drive-content/DRIVE-NOTICES.md` and the owned-hash table, world.json `bundle`), the archives
// and the kept envelopes are made from world.json at test time (the key pair is made here and never written).
//
// The harness's own (engine-pins/schema.md: "How the harness intercepts the requests is its own"): a job serves each
// archive of the bundled yaml from memory (no network); the start runs the start's cleanup beside `recoverEngineSwaps`
// and the real post-update hook with its step (5a) as the composition root hands it in (no bundle for (2b), (2c), (6):
// those are ../hook/'s); the switch's questions (`given`) are answered by the hooks registerEngineIpc hands in, the
// yaml and notices refresh (`driveDefinitionsStep`) among them; a write fault in the stage is the extractor's failure;
// F-31's file-system calls go through `EnginePinFs`, recorded for `acts`, and the refresh's through the reconcile's
// calls, recorded and failing where a case's `faults` say. Values owned by other tasks are left to them: `audit`
// (T8.5b), `window` other than a job's message (part B).

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
type Entry = Json
type Entries = Map<string, Entry>

const spies = vi.hoisted(() => ({
  events: [] as string[],
  free: { value: null as number | null },
  /** T8.8 E15: a read of `updates/previous` that fails (an `lstat` with `code`, or the containment test's `realpath`). */
  previousFault: { value: null as { at: 'lstat' | 'realpath'; code: string } | null }
}))

vi.mock('electron', () => ({
  ipcMain: { handle: () => undefined, removeHandler: () => undefined },
  app: { getVersion: () => '0.0.0-test', isPackaged: false, getPath: () => '' },
  // T8.8 E13: "Check again" (`engine-recheck.ts`), whose import graph reaches the model IPC registrar.
  BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null }
}))
// The flush of every staged file and marker (the install's W-30 row), CF-35's invalidations, and the free space of
// install.json in07 (`host.free`), each observed at its owner.
vi.mock('../../src/main/services/assets', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../src/main/services/assets')>()
  return {
    ...orig,
    flushToDeviceAsync: async (path: string) => {
      spies.events.push(`flush ${path}`)
      await orig.flushToDeviceAsync(path)
    }
  }
})
vi.mock('../../src/main/services/binary-verifier', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../src/main/services/binary-verifier')>()
  return {
    ...orig,
    invalidateBinaryVerification: (path: string) => {
      spies.events.push(`invalidate ${path}`)
      orig.invalidateBinaryVerification(path)
    }
  }
})
// T8.8 E15: a fault at the one name `<root>/updates/previous`, while a row sets it; every other call is node's own.
vi.mock('node:fs', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:fs')>()
  const atPrevious = (path: unknown): boolean => /[\\/]updates[\\/]previous$/.test(String(path))
  const fault = (at: 'lstat' | 'realpath', path: unknown): void => {
    const f = spies.previousFault.value
    if (f !== null && f.at === at && atPrevious(path)) throw Object.assign(new Error(`${f.code}: injected, ${at} '${String(path)}'`), { code: f.code })
  }
  const lstatSync = ((path: string, options?: unknown) => {
    fault('lstat', path)
    return (orig.lstatSync as (p: string, o?: unknown) => unknown)(path, options)
  }) as typeof orig.lstatSync
  const realpathSync = Object.assign((path: string, options?: unknown) => (orig.realpathSync as (p: string, o?: unknown) => unknown)(path, options), {
    native: (path: string, options?: unknown) => {
      fault('realpath', path)
      return (orig.realpathSync.native as (p: string, o?: unknown) => unknown)(path, options)
    }
  }) as typeof orig.realpathSync
  return { ...orig, lstatSync, realpathSync, default: { ...orig, lstatSync, realpathSync } }
})
vi.mock('../../src/main/services/disk-space', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../src/main/services/disk-space')>()
  return { ...orig, freeBytes: async (path: string) => spies.free.value ?? (await orig.freeBytes(path)) }
})

import type { FetchFn } from '../../src/main/services/assets'
import { recheckEngines } from '../../src/main/ipc/engine-recheck'
import { initBinaryVerification } from '../../src/main/services/binary-verifier'
import type { AppContext } from '../../src/main/services/context'
import { readEngineStatus } from '../../src/main/services/engine-offer'
import {
  cleanUpEngineStages,
  clearEngineInstallInterrupted,
  enginePinFolders,
  enginePinMode,
  enginePruneStep,
  hostFamilyPlans,
  NODE_ENGINE_PIN_FS,
  pinFolderComplete,
  pinOf,
  removePinFolderTree,
  setEnginePinBundle,
  startEngineStageCleanup,
  type EnginePinFs
} from '../../src/main/services/engine-pins'
import { removeRetry } from '../../src/main/services/fs-retry'
import { tMain } from '../../src/main/services/i18n'
import { EngineDownloadManager, makeTarExtractor, recoverEngineSwaps, type EngineJobEnd, type PinSwitchHooks } from '../../src/main/services/runtime-download'
import { engineProblemFor, resetEngineProblemsForTest } from '../../src/main/services/runtime/engine-load'
import { llamaServerBinaryName, llamaServerDir, resolveCpuFallbackServerPath, type SpawnFn } from '../../src/main/services/runtime/sidecar'
import { whisperCliBinaryName, whisperCliDir } from '../../src/main/services/transcriber/cli'
import { driveDefinitionsStep } from '../../src/main/services/updates/drive-definitions'
import { readKeptEnvelope } from '../../src/main/services/updates/kept-envelope'
import { createPostUpdateHook } from '../../src/main/services/updates/post-update'
import { NODE_RECONCILE_FS, type ReconcileFileSystem } from '../../src/main/services/updates/reconcile'
import { formatRegisteredLine, type UpdateLogEvent, type UpdateLogField } from '../../src/main/services/updates/update-log'
import { kiwixServeBinaryName, kiwixToolsDir } from '../../src/main/services/zim/tools'
import { validateRuntimeSources, type RuntimeFamily } from '../../src/shared/runtime-sources'
import { offeredEngineFamilies } from '../../src/shared/engine-offer'
import type { EngineStatus } from '../../src/shared/types'
import { makeTarGz, makeZip } from '../helpers/archives'
import { verifierInert } from '../helpers/binary-fixtures'
import { tempRoot } from '../helpers/db-fixtures'
import { layBundle, tableText, textBytes, type TableLine } from '../helpers/engine-world'
import { dirSymlink, UNSEEN_JUNCTIONS } from '../helpers/folder-links'
import { testBudgetMs, until, within } from '../helpers/hang-budget'
import { DESKTOP_ROOT, REPO_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners } from '../helpers/update-bundles'
import { keySet } from '../helpers/update-inputs'
import { workspaceStandIn } from '../helpers/workspace-stand-in'

// ---- the goldens

const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const golden = <T>(rel: string): T => JSON.parse(readFileSync(join(FIXTURES, ...rel.split('/')), 'utf8')) as T

interface Copy {
  family: string
  os: string
  pin: string
  net: boolean
  files: Record<string, { text: string }>
  marker: Json
  markerText: string
}
interface World {
  osdir: { map: Record<Os, string> }
  families: { map: Record<string, { dir: string; optional: boolean; netOn: string[] }> }
  versions: { pins: Record<string, Record<string, string>> }
  copies: { entries: Record<string, Copy> }
  archives: { entries: Record<string, { name: string; holds: string; kind: 'zip' | 'tar.gz'; url: string }> }
  yaml: { templates: Record<string, string> }
  texts: { entries: Record<string, { text: string }> }
  bundle: { byVersion: Record<string, Record<string, string | { table: TableLine[] }>> }
  bases: { entries: Record<string, { extends?: string; entries: Record<string, Entry | null> }> }
}
interface Fault {
  op: string
  path: string
  code: string
  syscall: string
  every?: boolean
}
interface Case {
  id: string
  host?: { os?: string[]; running?: string; packaged?: boolean; workspace?: string; free?: string }
  yamlChange?: Record<string, Json>
  drive?: { base: string; set?: Record<string, Entry | null> }
  outsideHolds?: Record<string, Entry>
  event: {
    start?: boolean
    status?: boolean
    screen?: string
    resolve?: string | string[]
    resolves?: number
    between?: { set: Record<string, Entry | null> }
    job?: { families: string[]; kind: 'install' | 'update' | 'reinstall'; way: string }
    given?: string
    during?: { after: string; set: Record<string, Entry | null> }
    faults?: Fault[]
  }
  expect?: Expect
  expectByOs?: Record<string, Expect>
}
type Expect = Json & {
  complete?: boolean
  runsFrom?: Record<string, string>
  net?: string
  status?: Json
  mode?: string
  after?: { paths?: Record<string, unknown>; rest?: string; unstated?: string[] }
  acts?: Json[]
  order?: string[]
  jobEnd?: Json | string
  paused?: string[]
  resumed?: boolean
  invalidated?: string
  linesOf?: Record<string, string[]>
  /** engine-offer/schema.md: no `<path>.tmp` stands after the job, for each path `after` names. */
  noTmpLeft?: boolean
  /** engine-offer/schema.md: per path, `none` = no write at all (no `<path>.tmp`, no rename). */
  writes?: Record<string, string>
  first?: Expect
  second?: Expect
  before?: Expect
  then?: unknown
  plan?: string[]
  window?: Json
}

const WORLD = golden<World>('engine-pins/world.json')
const casesOf = (rel: string): Case[] => golden<{ cases: Case[] }>(rel).cases
const PIN = golden<{
  shape: { vectors: Array<{ in: string; pin: string | null }> }
  spelling: { rows: Json[]; recordExamples: Json[] }
  extractTo: { rows: Array<{ family: string; os: string; arch: string; backend: string; extractTo: string; main: boolean }> }
  noShape: { cases: Case[] }
}>('engine-pins/pin.json')

// ---- the host

const OS = process.platform as Os
const RT = WORLD.osdir.map[OS]
const EXE = OS === 'win32' ? '.exe' : ''
const OTHER_RT = Object.values(WORLD.osdir.map).find((rt) => rt !== RT)!
/** The world's builds: win and linux x64, mac arm64; another host architecture has no build of the world's yaml. */
const WORLD_ARCH = OS === 'darwin' ? 'arm64' : 'x64'
const ARCH_OK = process.arch === WORLD_ARCH
const NOW = new Date('2026-12-20T10:00:00.000Z')

const SIGNERS = makeBundleSigners()
const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** Whether this account may make a symbolic link (Windows grants it to an elevated process or in developer mode). */
const SYMLINKS = ((): boolean => {
  const dir = tempRoot('engine-pins-link-probe')
  try {
    mkdirSync(join(dir, 'target'))
    symlinkSync(join(dir, 'target'), join(dir, 'link'), 'dir')
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})()
const VOLUME_JUNCTION = UNSEEN_JUNCTIONS[0]

const fill = (text: string): string =>
  text.replaceAll('{other.rt}', OTHER_RT).replaceAll('{rt}', RT).replaceAll('{RT}', RT.toUpperCase()).replaceAll('{exe}', EXE).replaceAll('{os}', OS)
const at = (root: string, rel: string): string => join(root, ...fill(rel).split('/'))
const relOf = (root: string, path: string): string => relative(root, path).split(sep).join('/')
const onHost = (value: unknown): boolean => {
  const only = typeof value === 'object' && value !== null ? (value as { onlyOn?: string[] }).onlyOn : undefined
  return only === undefined || only.includes(OS)
}

// ---- the archives and the yaml (world.json `archives`, `yaml`)

const ARCHIVES = new Map<string, Buffer>()
const ARCHIVE_BY_URL = new Map<string, { key: string; bytes: Buffer }>()
for (const [key, archive] of Object.entries(WORLD.archives.entries)) {
  const copy = WORLD.copies.entries[archive.holds]!
  const files = Object.entries(copy.files).map(([name, f]) => ({ name, data: Buffer.from(f.text, 'utf8') }))
  const bytes = archive.kind === 'zip' ? makeZip(files) : makeTarGz(files.map((f) => ({ ...f, mode: 0o755 })))
  ARCHIVES.set(key, bytes)
  ARCHIVE_BY_URL.set(archive.url, { key, bytes })
}
const REPO_YAML = parseYaml(readFileSync(join(REPO_ROOT, 'model-manifests', 'runtime-sources.yaml'), 'utf8')) as Record<string, Json>

/** A version's yaml template, filled with the archives of that version's own pins (schema.md `yaml:<version>`). */
function yamlOf(version: string, change?: Record<string, Json>): string {
  const pins = WORLD.versions.pins[version]!
  const archiveFor = (name: string): Buffer => {
    const keys = Object.entries(WORLD.archives.entries).filter(([, a]) => a.name === name).map(([k]) => k)
    const own = keys.find((k) => pins[k.split(':')[0]!] === k.split(':')[2]) ?? keys[0]
    if (own === undefined) throw new Error(`no archive ${name}`)
    return ARCHIVES.get(own)!
  }
  const text = WORLD.yaml.templates[version]!
    .replace(/\{sha256:([^}]+)\}/g, (_m, name: string) => sha256(archiveFor(name)))
    .replace(/\{size:([^}]+)\}/g, (_m, name: string) => String(archiveFor(name).length))
  const doc = parseYaml(text) as Record<string, Json>
  // schema.md: a key the validator needs and the template lacks comes from the repo's own yaml.
  for (const [family, block] of Object.entries(doc)) {
    const repo = REPO_YAML[family]
    if (repo && typeof block === 'object' && block !== null) for (const [k, v] of Object.entries(repo)) if (!(k in block) && k !== 'builds' && k !== 'version') block[k] = v
  }
  for (const [family, what] of Object.entries(change ?? {})) {
    const block = doc[family] as Json & { builds: Json[] }
    if (typeof what.version === 'string') block.version = what.version
    if (typeof what.build === 'string') {
      const url = WORLD.archives.entries[fill(what.build)]!.url
      const build = block.builds.find((b) => b.url === url)!
      build.sha256 = sha256(Buffer.from('another file\n'))
    }
  }
  const out = stringifyYaml(doc)
  expect(validateRuntimeSources(parseYaml(out)).ok, `the filled yaml of ${version} validates`).toBe(true)
  return out
}

// ---- the drive (schema.md "The drive")

function chainOf(base: string): Entries {
  const b = WORLD.bases.entries[base]
  if (b === undefined) throw new Error(`no base ${base}`)
  const entries: Entries = b.extends ? chainOf(b.extends) : new Map()
  for (const [path, entry] of Object.entries(b.entries)) setEntry(entries, fill(path), entry)
  return entries
}
function setEntry(entries: Entries, path: string, entry: Entry | null): void {
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (entry !== null && onHost(entry)) entries.set(path, entry)
}
function entryBytes(entry: Entry, base: Entries): Buffer {
  if (typeof entry.t === 'string') return Buffer.from(WORLD.texts.entries[entry.t]!.text, 'utf8')
  if (typeof entry.file === 'string') return Buffer.from(`file ${entry.file}\n`, 'latin1')
  if (typeof entry.text === 'string') return Buffer.from(entry.text, 'utf8')
  if (entry.empty === true) return Buffer.alloc(0)
  if (typeof entry.yaml === 'string') return Buffer.from(yamlOf(entry.yaml), 'utf8')
  if (typeof entry.copyFile === 'string') return Buffer.from(WORLD.copies.entries[fill(entry.copyFile)]!.files[fill(entry.file as string)]!.text, 'utf8')
  if (typeof entry.archivePart === 'string') return ARCHIVES.get(fill(entry.archivePart))!.subarray(0, entry.bytes as number)
  if (typeof entry.envelope === 'object' && entry.envelope !== null) {
    const spec = entry.envelope as { version: string; signer: 'embedded' | 'unknown'; lists: string[]; engines?: Json }
    // Each listed app as the base holds it: at the root, or in updates/previous/ after a "Go back" (went-back-1.0.0).
    const files = spec.lists.map((name) => {
      const bytes = entryBytes((base.get(name) ?? base.get(`updates/previous/${name}`))!, base)
      return { name, size: bytes.length, sha256: sha256(bytes) }
    })
    const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version: spec.version, issued: '2026-11-20T08:00:00Z', files, ...(spec.engines ? { engines: spec.engines } : {}) }
    return envelopeBytes(Buffer.from(JSON.stringify(payload)), { sign: spec.signer === 'embedded' ? 'test' : 'other' }, SIGNERS)
  }
  if (typeof entry.record === 'object' && entry.record !== null) {
    const record = { ...(entry.record as Json) }
    if (typeof record.files === 'string') record.files = []
    return Buffer.from(`${JSON.stringify(record, null, 2)}\n`, 'utf8')
  }
  throw new Error(`an entry this harness does not build: ${JSON.stringify(entry)}`)
}

/** A copy's folder (schema.md `copy`): its files, its marker, and the case's changes to it. */
function writeCopy(dir: string, entry: Entry): void {
  const copy = WORLD.copies.entries[fill(entry.copy as string)]
  if (copy === undefined) throw new Error(`no copy ${String(entry.copy)}`)
  mkdirSync(dir, { recursive: true })
  const drop = new Set(((entry.drop as string[] | undefined) ?? []).map(fill))
  for (const [name, f] of Object.entries(copy.files)) {
    if (drop.has(name)) continue
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), f.text)
  }
  for (const [name, e] of Object.entries((entry.replace as Record<string, Entry> | undefined) ?? {})) {
    const p = join(dir, fill(name))
    rmSync(p, { force: true, recursive: true })
    if (e.dir === true) mkdirSync(p, { recursive: true })
    else writeFileSync(p, entryBytes(e, new Map()))
  }
  for (const [name, e] of Object.entries((entry.add as Record<string, Entry> | undefined) ?? {})) writeFileSync(join(dir, fill(name)), entryBytes(e, new Map()))
  const marker = join(dir, '.hilbertraum-runtime.json')
  const m = entry.marker
  if (m === 'absent') return
  if (m === 'folder') mkdirSync(marker)
  else if (typeof m === 'object' && m !== null) writeFileSync(marker, (m as { text: string }).text)
  else if (typeof entry.markerSet === 'object' && entry.markerSet !== null) writeFileSync(marker, `${JSON.stringify({ ...copy.marker, ...(entry.markerSet as Json) })}\n`)
  else writeFileSync(marker, copy.markerText)
}

interface Drive {
  readonly root: string
  readonly outside: string
  readonly bundle: string
  readonly resources: string
  readonly running: string
  /** Every link the case made, in order: the cleanup removes each by its name first (T8.5a ruling A4: Node 22's
   *  recursive `rmSync` cannot remove a tree that holds a junction to a volume path). */
  readonly links: string[]
}

/** Whether this host can make every entry the case names (a link needs the privilege on Windows). */
function canMake(c: Case): boolean {
  const sets = [c.drive?.set ?? {}, c.event.during?.set ?? {}, c.event.between?.set ?? {}]
  for (const set of sets) {
    for (const raw of Object.values(set)) {
      if (raw === null || !onHost(raw)) continue
      const entry = (typeof raw.perOs === 'object' && raw.perOs !== null ? (raw.perOs as Record<string, Entry>)[OS] : raw) as Entry
      if (typeof entry.link === 'string' && !SYMLINKS) return false
      if (typeof entry.linkTo === 'string' && OS !== 'win32' && !SYMLINKS) return false
      if (entry.byVolume === true && !(VOLUME_JUNCTION?.[2] ?? false)) return false
    }
  }
  return true
}

/** An entry that is a regular file (schema.md: `t`, `text`, `file`, `empty`, `yaml`). */
const isFileEntry = (e: Entry | undefined): boolean =>
  e !== undefined && (typeof e.t === 'string' || typeof e.text === 'string' || typeof e.file === 'string' || e.empty === true || typeof e.yaml === 'string')

/** `all`: the case's drive, so a `link` to one of its files is a link to a file (definitions.json df06), made before the
 *  file it names is written (entries are written in path order). */
function writeEntry(d: Drive, path: string, raw: Entry, base: Entries, all: Entries = new Map()): void {
  const entry = (typeof raw.perOs === 'object' && raw.perOs !== null ? (raw.perOs as Record<string, Entry>)[OS] : raw) as Entry
  const target = at(d.root, path)
  mkdirSync(dirname(target), { recursive: true })
  if (typeof entry.copy === 'string') return writeCopy(target, entry)
  if (entry.dir === true) return void mkdirSync(target, { recursive: true })
  const linkTarget = (to: string, outside: boolean): string => {
    const t = outside ? at(d.outside, to) : at(d.root, to)
    mkdirSync(t, { recursive: true })
    return t
  }
  if (typeof entry.link === 'string' && entry.outside !== true && isFileEntry(all.get(fill(entry.link)))) {
    const t = at(d.root, entry.link)
    mkdirSync(dirname(t), { recursive: true })
    d.links.push(target)
    return symlinkSync(t, target, 'file')
  }
  if (typeof entry.linkTo === 'string') {
    const t = linkTarget(entry.linkTo, entry.outside === true)
    d.links.push(target)
    return symlinkSync(t, target, OS === 'win32' ? 'junction' : 'dir')
  }
  if (typeof entry.junction === 'string') {
    const t = linkTarget(entry.junction, entry.outside === true)
    d.links.push(target)
    if (entry.byVolume === true) return VOLUME_JUNCTION![1](t, target)
    return symlinkSync(t, target, 'junction')
  }
  if (typeof entry.link === 'string') {
    d.links.push(target)
    return symlinkSync(linkTarget(entry.link, entry.outside === true), target, 'dir')
  }
  writeFileSync(target, entryBytes(entry, base))
}

/** The link at `p` alone, never what it reaches; nothing when none stands there. */
function dropLink(p: string): void {
  try {
    if (OS === 'win32') rmdirSync(p)
    else unlinkSync(p)
  } catch {
    /* nothing stood there */
  }
}

function makeDrive(c: Case): Drive {
  const top = tempRoot('engine-pins')
  const d: Drive = { root: join(top, 'drive'), outside: join(top, 'outside'), bundle: join(top, 'resources', 'model-manifests'), resources: join(top, 'resources'), running: '', links: [] }
  const base = chainOf(c.drive!.base)
  const entries = new Map(base)
  for (const [path, entry] of Object.entries(c.drive!.set ?? {})) setEntry(entries, fill(path), entry)
  mkdirSync(d.root, { recursive: true })
  mkdirSync(d.outside, { recursive: true })
  for (const [path, entry] of [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) writeEntry(d, path, entry, base, entries)
  for (const [path, entry] of Object.entries(c.outsideHolds ?? {})) writeCopy(at(d.outside, path), entry)
  const running = c.host?.running ?? /(\d+\.\d+\.\d+)$/.exec(c.drive!.base)![1]!
  mkdirSync(d.bundle, { recursive: true })
  writeFileSync(join(d.bundle, 'runtime-sources.yaml'), yamlOf(running, c.yamlChange))
  layBundle(d.resources, running) // the bundle's notices and owned-hash table (world.json `bundle`)
  return { ...d, running }
}

function applySet(d: Drive, set: Record<string, Entry | null>): void {
  for (const [path, entry] of Object.entries(set)) {
    const p = at(d.root, path)
    try {
      if (isLink(p)) dropLink(p)
      else rmSync(p, { recursive: true, force: true })
    } catch {
      /* nothing stood there */
    }
    if (entry !== null && onHost(entry)) writeEntry(d, path, entry, new Map())
  }
}
/** A link of any kind at `p` (a junction to a volume path reads as a folder to `lstat`; `readlink` still reads it). */
const isLink = (p: string): boolean => {
  try {
    readlinkSync(p)
    return true
  } catch {
    return false
  }
}

/** Every entry under `root`, by its path: a folder, a link (never followed), or a file with its SHA-256. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string): void => {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      const p = join(dir, name)
      const info = lstatSync(p)
      const key = relOf(root, p)
      if (info.isSymbolicLink()) out.set(key, `link ${readlinkSync(p)}`)
      else if (info.isDirectory()) {
        let link: string | null = null
        try {
          link = readlinkSync(p)
        } catch {
          link = null
        }
        if (link !== null) out.set(key, `link ${link}`)
        else {
          out.set(key, 'dir')
          walk(p)
        }
      } else out.set(key, `file ${sha256(readFileSync(p))}`)
    }
  }
  walk(root)
  return out
}
const under = (key: string, path: string): boolean => key === path || key.startsWith(`${path}/`)

// ---- the run of one case

interface Run {
  readonly d: Drive
  readonly acts: Json[]
  readonly lines: string[]
  readonly paused: string[]
  resumed: boolean
  jobEnd: { job: ReturnType<EngineDownloadManager['get']>; end: EngineJobEnd } | null
  fetched: string[]
  jobRuns: boolean
  modeBefore: Record<string, string>
  /** A job refused before it existed: the refusal's words. */
  refused: string | null
  /** The yaml and notices refresh's writes (T8.4), in order: `open <rel> <flags>`, `sync <rel>`, `rename <rel> <rel>`. */
  readonly defActs: string[]
}

const errnoOf = (f: Fault): Error => Object.assign(new Error(`${f.code}: ${f.syscall} (a fault the harness made)`), { code: f.code, syscall: f.syscall })

/** F-31's file-system calls, recorded (`acts`) and failing where the case's `faults` say. `onRm`: at each recursive
 *  removal, before it runs. */
function pinFsFor(r: Run, faults: readonly Fault[], onMkdir?: (path: string) => void, onRm?: (path: string) => void): EnginePinFs {
  const base = NODE_ENGINE_PIN_FS
  const fault = (op: string, path: string): Fault | undefined => faults.find((f) => f.op === op && at(r.d.root, f.path) === path)
  return {
    lstat: (p) => base.lstat(p),
    readdir: (p) => base.readdir(p),
    unlink: async (p) => {
      await base.unlink(p)
      r.acts.push({ unlink: p })
    },
    rmdir: async (p) => {
      const f = fault('rm', p)
      if (f) throw errnoOf(f)
      await base.rmdir(p)
      r.acts.push({ rmdir: p })
    },
    rmRecursive: async (p) => {
      onRm?.(p)
      const f = fault('rm', p)
      if (f) throw errnoOf(f)
      await base.rmRecursive(p)
      r.acts.push({ rmRecursive: p })
      spies.events.push(`rmRecursive ${p}`)
    },
    mkdir: async (p) => {
      await base.mkdir(p)
      r.acts.push({ mkdir: p })
      spies.events.push(`mkdir ${p}`)
      onMkdir?.(p)
    },
    rename: async (a, b) => {
      const f = fault('rename', a)
      if (f) throw errnoOf(f)
      await base.rename(a, b)
      r.acts.push({ rename: [a, b] })
      spies.events.push(`rename ${a} ${b}`)
    }
  }
}

function newRun(d: Drive): Run {
  return { d, acts: [], lines: [], paused: [], resumed: false, jobEnd: null, fetched: [], jobRuns: false, modeBefore: {}, refused: null, defActs: [] }
}

/** The reconcile's file-system calls as the refresh makes them (T8.4): its writes recorded (`defActs`), and a rename
 *  failing where the case's `faults` say (`every`: each call, the retries included, so the node call is never made). */
function reconcileFsFor(r: Run, faults: readonly Fault[]): ReconcileFileSystem {
  const base = NODE_RECONCILE_FS
  const rel = (p: string): string => relOf(r.d.root, p)
  return {
    ...base,
    open: async (path, flags) => {
      const handle = await base.open(path, flags)
      if (typeof flags === 'number') return handle // a read (the reconcile's reader opens by numeric flags)
      r.defActs.push(`open ${rel(path)} ${flags}`)
      return {
        ...handle,
        sync: async () => {
          await handle.sync()
          r.defActs.push(`sync ${rel(path)}`)
        }
      }
    },
    rename: async (from, to) => {
      const f = faults.find((x) => x.op === 'rename' && at(r.d.root, x.path) === from)
      if (f) throw errnoOf(f)
      await base.rename(from, to)
      r.defActs.push(`rename ${rel(from)} ${rel(to)}`)
    }
  }
}

/** The line a step logs, as the hook's lines are kept (without its time field). */
const keepLine = (r: Run) => (event: UpdateLogEvent, fields: readonly UpdateLogField[]): void => {
  const line = formatRegisteredLine(event, fields, { platform: OS, now: NOW })
  if (line !== null) r.lines.push(line.replace(/\s+t=\S+\s*$/, ''))
}

/** One start (schema.md `start`): the start's cleanup beside `recoverEngineSwaps`, then the post-update hook. */
async function start(r: Run, c: Case, faults: readonly Fault[] = []): Promise<void> {
  clearEngineInstallInterrupted() // a new process: nothing is known of a cut-off install yet
  setEnginePinBundle(r.d.bundle)
  recoverEngineSwaps(r.d.root, r.d.bundle, { log: () => undefined, warn: () => undefined })
  const fs = pinFsFor(r, faults)
  await cleanUpEngineStages({ rootPath: r.d.root, bundledDir: r.d.bundle, platform: OS, fs })
  const hook = createPostUpdateHook({
    packaged: c.host?.packaged ?? true,
    resourcesPath: r.d.resources,
    bundledManifestsDir: null,
    fs: NODE_RECONCILE_FS,
    steps: { prune: enginePruneStep({ bundledDir: r.d.bundle, fs, stagingFs: NODE_RECONCILE_FS, readKept: readKeptEnvelope, jobRuns: () => r.jobRuns }) }
  })
  await hook.run({
    root: r.d.root,
    updatesDir: join(r.d.root, 'updates'),
    platform: OS,
    system: OS,
    runningVersion: r.d.running,
    keys: KEYS,
    envelopes: new Map(),
    log: (event, fields) => {
      const line = formatRegisteredLine(event, fields, { platform: OS, now: NOW })
      if (line !== null) r.lines.push(line.replace(/\s+t=\S+\s*$/, ''))
    }
  })
}

/** What the rows the goldens do not reach change about a job (the download way's gates, archive and switch-off). */
interface JobOptions {
  /** The gates the engine IPC hands the start (`gates()`: the policy and the internet switch, off while locked). */
  readonly gates?: { readonly policyAllows: boolean; readonly settingAllows: boolean }
  /** The bytes served for an archive; default the world's. */
  readonly served?: (bytes: Buffer) => Buffer
  /** After each archive was unpacked into `dest`, before the stage checks it (#1017: a scanner that takes a file). */
  readonly afterExtract?: (dest: string) => void
  /** At each archive request, with the manager (#782's switch-off during the download). */
  readonly atFetch?: (mgr: EngineDownloadManager) => void
  /** The switch's answers in place of the case's (T8.8: `busy` per family, `stillRunning`, a `pause` that records). */
  readonly hooks?: Partial<PinSwitchHooks>
  /** The manager before its job starts (T8.8 E3: an `onInstalled` listener). */
  readonly withManager?: (mgr: EngineDownloadManager) => void
  /** At each recursive removal through F-31's calls, before it runs, with the manager (T8.8 E8: a Cancel there). */
  readonly atRemove?: (mgr: EngineDownloadManager, path: string) => void
  /** Whether the root is a prepared drive (`paths.isPreparedDrive` of the yaml and notices refresh; default true). */
  readonly prepared?: boolean
}

/** One engine job from the window (schema.md `job`), with the switch's answers the case's `given` names. */
async function job(r: Run, c: Case, spec: NonNullable<Case['event']['job']>, opts: JobOptions = {}): Promise<void> {
  setEnginePinBundle(r.d.bundle)
  const given = c.event.given ?? ''
  const faults = c.event.faults ?? []
  const during = c.event.during
  const busy = /an answer runs/.test(given)
  const hooks: PinSwitchHooks = {
    busy: () => busy,
    locked: () => c.host?.workspace === 'locked',
    pause: async (families) => {
      r.paused.push(...families)
    },
    // Nothing runs from an entry once its users are paused (the cases' `given` name no user that outlives the pause).
    stillRunning: () => [],
    resume: async () => {
      r.resumed = true
    },
    // §6.5 "The yaml and the notices" (T8.4), as index.ts composes it: this drive, its bundle, the update log.
    driveDefinitions: driveDefinitionsStep({
      packaged: c.host?.packaged ?? true,
      paths: { rootPath: r.d.root, isPreparedDrive: opts.prepared ?? true },
      platform: OS,
      resourcesPath: r.d.resources,
      bundledManifestsDir: r.d.bundle,
      fs: reconcileFsFor(r, faults),
      log: keepLine(r)
    }),
    ...opts.hooks
  }
  const onMkdir = during && /made `.*\.download`/.test(during.after) ? (p: string): void => {
    if (p.endsWith('.download')) applySet(r.d, during.set)
  } : undefined
  const fetchImpl = (async (url: string | URL | Request) => {
    const hit = ARCHIVE_BY_URL.get(String(url))
    r.fetched.push(hit?.key ?? String(url))
    spies.events.push(`fetch ${String(url)}`)
    opts.atFetch?.(mgr)
    if (!hit) return new Response('', { status: 404 })
    const bytes = new Uint8Array(opts.served ? opts.served(hit.bytes) : hit.bytes)
    return new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } })
  }) as unknown as FetchFn
  const real = makeTarExtractor()
  const mgr: EngineDownloadManager = new EngineDownloadManager({
    fetchImpl,
    pinFs: pinFsFor(r, faults, onMkdir, opts.atRemove ? (p) => opts.atRemove!(mgr, p) : undefined),
    extractImpl: async (archive, dest, signal, log) => {
      await real(archive, dest, signal, log)
      for (const f of faults.filter((x) => x.op === 'write')) if (dirname(at(r.d.root, f.path)) === dest) throw errnoOf(f)
      opts.afterExtract?.(dest)
    }
  })
  opts.withManager?.(mgr)
  for (const family of spec.families) r.modeBefore[family] = enginePinMode(r.d.root, r.d.bundle, family as RuntimeFamily, OS).kind
  const settled = new Promise<{ job: ReturnType<EngineDownloadManager['get']>; end: EngineJobEnd }>((resolve) => mgr.onSettled((j, end) => resolve({ job: j, end })))
  if (c.host?.free !== undefined) spies.free.value = 1
  try {
    try {
      await mgr.start({
        rootPath: r.d.root,
        manifestsDir: r.d.bundle,
        gates: opts.gates ?? { policyAllows: true, settingAllows: true },
        families: spec.families as RuntimeFamily[],
        ...(spec.kind === 'update' ? { update: true } : spec.kind === 'reinstall' ? { reinstall: true } : {}),
        pinSwitch: hooks
      })
    } catch (error) {
      // Refused before a job exists (ns02: nothing of the family to install): no job end, the refusal's words kept.
      r.refused = error instanceof Error ? error.message : String(error)
      return
    }
    if (during && /the job started/.test(during.after)) applySet(r.d, during.set)
    r.jobEnd = await within(settled, `${c.id}: the job's end`, 30_000)
    await until(() => mgr.activeJob() === null, `${c.id}: the manager is free`)
  } finally {
    spies.free.value = null
  }
}

/** The path each family's program is resolved to now (the lookup at every resolve). */
function runsFrom(d: Drive, family: string): string {
  if (family === 'llama_cpp') return relOf(d.root, join(llamaServerDir(d.root, OS), llamaServerBinaryName(OS)))
  if (family === 'whisper_cpp') return relOf(d.root, join(whisperCliDir(d.root, OS), whisperCliBinaryName(OS)))
  return relOf(d.root, join(kiwixToolsDir(d.root, OS), kiwixServeBinaryName(OS)))
}
function complete(d: Drive, family: string): boolean {
  const pin = pinOf(WORLD.versions.pins[d.running]![family])!
  const plans = hostFamilyPlans(d.root, d.bundle, family as RuntimeFamily, OS, process.arch)
  return plans !== null && pinFolderComplete(enginePinFolders(d.root, family as RuntimeFamily, pin, OS), plans)
}

// ---- the expected end

const RELATION: Record<string, string> = { same: 'current', older: 'older', newer: 'newer', unknown: 'unknown' }

async function checkStatus(label: string, d: Drive, want: Json): Promise<void> {
  const status = await readEngineStatus({ rootPath: d.root, manifestsDir: d.bundle, runningVersion: d.running, platform: OS, arch: process.arch })
  for (const [key, value] of Object.entries(want)) {
    if (key === 'afterUpdate') expect(status.afterUpdate, `${label}: afterUpdate`).toBe(value)
    else if (key === 'interrupted') expect(status.interrupted, `${label}: interrupted`).toBe(value)
    else if (key === 'offered') {
      const problems = ['llama_cpp', 'whisper_cpp'].filter((f) => engineProblemFor(f as 'llama_cpp') !== null)
      expect(offeredEngineFamilies(status, problems), `${label}: offered`).toEqual(value)
    } else {
      const v = status.engineVersions?.find((e) => e.family === key)
      const w = value as Json
      if ('installed' in w) expect(v?.installed ?? null, `${label}: ${key} installed`).toBe(w.installed)
      if ('relation' in w) expect(v?.relation, `${label}: ${key} relation`).toBe(RELATION[w.relation as string])
      if ('problem' in w) {
        const problem = key === 'kiwix_tools' ? null : engineProblemFor(key as 'llama_cpp')
        if (w.problem === 'none') expect(problem, `${label}: ${key} problem`).toBeNull()
        else expect(problem?.reason, `${label}: ${key} problem`).toBe('files-damaged')
      }
    }
  }
}

function checkInstalled(label: string, d: Drive, path: string, copy: Copy): void {
  const dir = at(d.root, path)
  const files: string[] = []
  const walk = (p: string): void => {
    for (const name of readdirSync(p)) {
      const q = join(p, name)
      if (!copy.net && name === 'cpu' && p === dir && WORLD.families.map[copy.family]!.netOn.includes(RT)) continue
      if (lstatSync(q).isDirectory()) walk(q)
      else files.push(relOf(dir, q))
    }
  }
  walk(dir)
  expect(files.sort(), `${label}: ${path} holds exactly the copy's files and its marker`).toEqual([...Object.keys(copy.files), '.hilbertraum-runtime.json'].sort())
  for (const [name, f] of Object.entries(copy.files)) expect(readFileSync(join(dir, name), 'utf8'), `${label}: ${path}/${name}`).toBe(f.text)
  const marker = JSON.parse(readFileSync(join(dir, '.hilbertraum-runtime.json'), 'utf8')) as Json
  expect(marker.version, `${label}: ${path}'s marker version`).toBe(copy.pin)
  expect(marker.binaries, `${label}: ${path}'s marker binaries`).toEqual((copy.marker as { binaries: unknown }).binaries)
}

function checkAfter(label: string, d: Drive, want: NonNullable<Expect['after']>, before: Map<string, string>): void {
  const now = snapshot(d.root)
  const named: string[] = []
  for (const [raw, value] of Object.entries(want.paths ?? {})) {
    const path = fill(raw)
    named.push(path)
    if (!onHost(value)) continue
    const subtree = (snap: Map<string, string>): string[] => [...snap].filter(([k]) => under(k, path)).map(([k, v]) => `${k} ${v}`).sort()
    if (value === 'absent') expect(now.has(path), `${label}: ${path} absent`).toBe(false)
    else if (value === 'present') expect(now.has(path), `${label}: ${path} present`).toBe(true)
    else if (value === 'unchanged') expect(subtree(now), `${label}: ${path} unchanged`).toEqual(subtree(before))
    else if (typeof value === 'object' && value !== null && ('yaml' in value || 't' in value)) {
      // A regular file holding a version's filled yaml template or a named text (schema.md `{"yaml": ...}`, `{"t": ...}`).
      const v = value as { yaml?: string; t?: string }
      const want = v.yaml !== undefined ? Buffer.from(yamlOf(v.yaml), 'utf8') : textBytes(v.t!)
      expect(now.get(path), `${label}: ${path} is ${JSON.stringify(value)}`).toBe(`file ${sha256(want)}`)
    }
    else if (typeof value === 'object' && value !== null && ('installed' in value || 'installedOf' in value)) {
      let copy: Copy
      if ('installed' in value) copy = WORLD.copies.entries[fill((value as { installed: string }).installed)]!
      else {
        const familyDir = path.split('/')[1]!
        const family = Object.entries(WORLD.families.map).find(([, f]) => f.dir === familyDir)![0]
        const pin = WORLD.versions.pins[d.running]![family]!
        copy = Object.values(WORLD.copies.entries).find((x) => x.family === family && x.os === RT && !x.net && x.pin === pin)!
      }
      checkInstalled(label, d, path, copy)
    } else throw new Error(`${label}: an after value this harness does not read: ${JSON.stringify(value)}`)
  }
  if (want.rest === 'runtime') {
    const skip = [...named, ...(want.unstated ?? []).map(fill)]
    // A named path's own folders above it go with it (in11: `runtime/kiwix-tools/` made for the first pin folder there).
    const above = (k: string): boolean => named.some((p) => p.startsWith(`${k}/`))
    const rest = (snap: Map<string, string>): string[] =>
      [...snap].filter(([k]) => k.startsWith('runtime/') && !skip.some((p) => under(k, p)) && !above(k)).map(([k, v]) => `${k} ${v}`).sort()
    expect(rest(now), `${label}: the rest of runtime/ as it was`).toEqual(rest(before))
  }
}

function checkActs(label: string, c: Case, d: Drive, r: Run, want: Json[]): void {
  const roots = Object.keys(c.drive?.set ?? {}).map(fill).filter((p) => p.startsWith('runtime/'))
  const inside = (p: string): boolean => roots.some((root) => under(relOf(d.root, p), root))
  const got: Json[] = []
  for (const act of r.acts) {
    if (typeof act.unlink === 'string' && inside(act.unlink)) {
      const rel = relOf(d.root, act.unlink)
      got.push(rel.endsWith('/.hilbertraum-runtime.json') ? { unlink: rel } : { removeName: rel })
    } else if (typeof act.rmdir === 'string' && inside(act.rmdir)) got.push({ removeName: relOf(d.root, act.rmdir) })
    else if (typeof act.rmRecursive === 'string' && inside(act.rmRecursive)) got.push({ rmRecursive: relOf(d.root, act.rmRecursive) })
    else if (Array.isArray(act.rename) && ((act.rename as string[]).some(inside))) got.push({ rename: (act.rename as string[]).map((p) => relOf(d.root, p)) })
  }
  const wanted = want.map((a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Array.isArray(v) ? v.map((x: string) => fill(x)) : fill(v as string)])))
  expect(got, `${label}: the acts on the entry, in order`).toEqual(wanted)
}

function checkJobEnd(label: string, r: Run, want: Json | string): void {
  if (typeof want === 'string') return // words: "not asserted"
  expect(r.jobEnd, `${label}: the job ended`).not.toBeNull()
  const { job: j, end } = r.jobEnd!
  expect(j.status, `${label}: the job's result`).toBe(want.result)
  if (typeof want.reason === 'string') expect(end.reason, `${label}: the job's reason`).toBe(want.reason)
  if (want.refusal === 'the busy refusal') expect(j.error, `${label}: the busy refusal`).toBe(tMain('main.engine.updateBusy'))
}

/** install.json in01's `order`, read from the acts, the flushes and the invalidations in the order they ran. */
function checkOrder(label: string, d: Drive): void {
  const live = join(d.root, 'runtime', 'llama.cpp', `${RT}@b13000`)
  const ev = spies.events
  const idx = (pred: (e: string) => boolean): number => ev.findIndex(pred)
  const last = (pred: (e: string) => boolean): number => ev.reduce((n, e, i) => (pred(e) ? i : n), -1)
  const mkdirAt = idx((e) => e === `mkdir ${live}.download`)
  const firstFetch = idx((e) => e.startsWith('fetch '))
  const rename = idx((e) => e === `rename ${live}.new ${live}`)
  const markerFlush = idx((e) => e === `flush ${join(`${live}.new`, '.hilbertraum-runtime.json')}`)
  expect(mkdirAt, `${label}: the download folder is made first`).toBeGreaterThanOrEqual(0)
  expect(mkdirAt, `${label}: made before any archive is written`).toBeLessThan(firstFetch)
  expect(markerFlush, `${label}: the main build's marker flushed`).toBeGreaterThan(last((e) => e.startsWith(`flush ${live}.new${sep}`) && !e.includes(`${sep}cpu${sep}`) && !e.endsWith('.hilbertraum-runtime.json')))
  const stagedFiles = (dir: string): string[] => {
    const out: string[] = []
    const walk = (p: string): void => {
      for (const name of readdirSync(p)) {
        const q = join(p, name)
        if (lstatSync(q).isDirectory()) walk(q)
        else out.push(q)
      }
    }
    walk(dir)
    return out
  }
  // W-30: every file and both markers under `.new` flushed before the one rename (read where the rename put them).
  for (const file of stagedFiles(live)) {
    const staged = `${live}.new${file.slice(live.length)}`
    const flushed = idx((e) => e === `flush ${staged}`)
    expect(flushed, `${label}: ${relOf(d.root, staged)} flushed before the rename`).toBeGreaterThanOrEqual(0)
    expect(flushed, `${label}: ${relOf(d.root, staged)} flushed before the rename`).toBeLessThan(rename)
  }
  if (WORLD.families.map.llama_cpp!.netOn.includes(RT)) {
    const netMarker = idx((e) => e === `flush ${join(`${live}.new`, 'cpu', '.hilbertraum-runtime.json')}`)
    expect(netMarker, `${label}: the net staged after the main build, its marker last in its folder`).toBeGreaterThan(markerFlush)
    expect(netMarker).toBeGreaterThan(last((e) => e.startsWith(`flush ${join(`${live}.new`, 'cpu')}${sep}`) && !e.endsWith('.hilbertraum-runtime.json')))
  }
  const invalidatedPin = idx((e) => e.startsWith(`invalidate ${live}${sep}`))
  const invalidatedR1 = idx((e) => e.startsWith(`invalidate ${join(d.root, 'runtime', 'llama.cpp', RT)}${sep}`))
  expect(invalidatedPin, `${label}: CF-35 under the pin folder after the rename`).toBeGreaterThan(rename)
  expect(invalidatedR1, `${label}: CF-35 under the release 1 folder after the rename`).toBeGreaterThan(rename)
  expect(idx((e) => e === `rmRecursive ${live}.download`), `${label}: the download folder removed last`).toBeGreaterThan(Math.max(invalidatedPin, invalidatedR1))
}

function checkLines(label: string, r: Run, want: Record<string, string[]>): void {
  for (const [event, lines] of Object.entries(want)) {
    const got = r.lines.filter((line) => line.split(' ')[2] === event)
    expect(got, `${label}: the ${event} lines`).toEqual(lines.map(fill))
  }
}

/** engine-offer/schema.md `noTmpLeft`: no `<path>.tmp` beside a path `after` names. */
function checkNoTmp(label: string, d: Drive, want: NonNullable<Expect['after']>): void {
  const now = snapshot(d.root)
  for (const raw of Object.keys(want.paths ?? {})) expect(now.has(`${fill(raw)}.tmp`), `${label}: no ${fill(raw)}.tmp`).toBe(false)
}

/** engine-offer/schema.md `writes`: `none` = the refresh opened no `<path>.tmp` and renamed nothing at that path. */
function checkWrites(label: string, r: Run, want: Record<string, string>): void {
  for (const [raw, how] of Object.entries(want)) {
    const path = fill(raw)
    if (how !== 'none') throw new Error(`${label}: a writes value this harness does not read: ${how}`)
    expect(r.defActs.filter((a) => a.split(' ').includes(path) || a.split(' ').includes(`${path}.tmp`)), `${label}: no write at ${path}`).toEqual([])
  }
}

async function checkThen(label: string, c: Case, r: Run, then: unknown): Promise<void> {
  const items = Array.isArray(then) ? then : [then]
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue // words only
    const t = item as { event: string; after?: Expect['after']; status?: Json }
    const before = snapshot(r.d.root)
    if (/start/.test(t.event)) await start(r, c)
    else if (/an engine job starts/.test(t.event)) await job(r, c, { families: ['llama_cpp'], kind: 'update', way: 'download' })
    else throw new Error(`${label}: a later event this harness does not run: ${t.event}`)
    if (t.after) checkAfter(`${label} then`, r.d, t.after, before)
    if (t.status) await checkStatus(`${label} then`, r.d, t.status)
  }
}

/** A Windows process that holds `path` open with no sharing until released (complete.json cp16's `given`). */
async function holdOpen(path: string): Promise<() => Promise<void>> {
  const script = `$f=[System.IO.File]::Open('${path.replaceAll("'", "''")}','Open','Read','None'); [Console]::Out.WriteLine('held'); [void][Console]::In.ReadLine(); $f.Close()`
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  await within(
    new Promise<void>((resolve, reject) => {
      child.stdout.on('data', (b: Buffer) => (b.toString().includes('held') ? resolve() : undefined))
      child.once('exit', () => reject(new Error('the holder ended before it held the file')))
    }),
    'the marker is held',
    20_000
  )
  return async () => {
    child.stdin.end('\n')
    await within(exited, 'the holder lets the marker go', 20_000).catch(() => child.kill())
  }
}

async function checkExpect(label: string, c: Case, r: Run, e: Expect, before: Map<string, string>): Promise<void> {
  const family = (Array.isArray(c.event.resolve) ? c.event.resolve[0] : c.event.resolve) ?? c.event.job?.families[0] ?? 'llama_cpp'
  if (e.complete !== undefined) expect(complete(r.d, family), `${label}: complete`).toBe(e.complete)
  for (const [f, path] of Object.entries(e.runsFrom ?? {})) expect(runsFrom(r.d, f), `${label}: ${f} runs from`).toBe(fill(path))
  if (e.net !== undefined) {
    const net = resolveCpuFallbackServerPath(r.d.root, OS)
    expect(net === null ? 'none' : relOf(r.d.root, net), `${label}: the net`).toBe(fill(e.net))
  }
  if (e.mode !== undefined) for (const f of c.event.job?.families ?? []) expect(r.modeBefore[f] === 'release1' ? 'release1' : 'pinFolder', `${label}: ${f}'s mode`).toBe(e.mode)
  if (e.jobEnd !== undefined) checkJobEnd(label, r, e.jobEnd)
  if (e.after) checkAfter(label, r.d, e.after, before)
  if (e.noTmpLeft === true) checkNoTmp(label, r.d, e.after ?? {})
  if (e.writes) checkWrites(label, r, e.writes)
  if (e.acts) checkActs(label, c, r.d, r, e.acts)
  if (e.order) checkOrder(label, r.d)
  if (e.paused) expect(r.paused, `${label}: the families paused`).toEqual(e.paused)
  if (e.resumed !== undefined) expect(r.resumed, `${label}: resumed`).toBe(e.resumed)
  if (typeof e.window?.message === 'string') expect(r.jobEnd?.job.error, `${label}: the job's message`).toBe(tMain(e.window.message as 'main.engine.updateBusy'))
  if (e.plan) expect(r.fetched, `${label}: the archives the job fetched`).toEqual(e.plan.map(fill))
  if (e.invalidated) {
    for (const path of Object.entries(e.after?.paths ?? {}).filter(([, v]) => v === 'absent').map(([p]) => fill(p))) {
      if (!/@[^/]+$/.test(path) || /\.(new|download)$/.test(path)) continue
      expect(spies.events.some((ev) => ev.startsWith(`invalidate ${at(r.d.root, path)}${sep}`)), `${label}: CF-35 for ${path}`).toBe(true)
    }
  }
  if (e.linesOf) checkLines(label, r, e.linesOf)
  if (e.status) await checkStatus(label, r.d, e.status)
  if (e.then !== undefined) await checkThen(label, c, r, e.then)
}

async function runCase(c: Case): Promise<void> {
  spies.events.length = 0
  resetEngineProblemsForTest()
  const d = makeDrive(c)
  const r = newRun(d)
  clearEngineInstallInterrupted()
  setEnginePinBundle(d.bundle)
  const e = c.expect ?? c.expectByOs?.[OS] ?? {}
  try {
    if (e.before?.runsFrom) for (const [f, path] of Object.entries(e.before.runsFrom)) expect(runsFrom(d, f), `${c.id}: before`).toBe(fill(path))
    const before = snapshot(d.root)
    if (c.event.start) {
      r.jobRuns = /an engine job runs/.test(c.event.given ?? '')
      await start(r, c, c.event.faults ?? [])
      if (/applying/.test(c.event.given ?? '')) mkdirSync(join(d.root, 'updates', 'applying'), { recursive: true })
    }
    if (c.event.job) await job(r, c, c.event.job)
    if (c.event.resolve !== undefined && (c.event.resolves ?? 1) === 2) {
      const family = Array.isArray(c.event.resolve) ? c.event.resolve[0]! : c.event.resolve
      let release: (() => Promise<void>) | null = null
      if (/holds `\.hilbertraum-runtime\.json`/.test(c.event.given ?? '')) {
        release = await holdOpen(join(at(d.root, `runtime/llama.cpp/{rt}@${WORLD.versions.pins[d.running]!.llama_cpp}`), '.hilbertraum-runtime.json'))
      }
      try {
        await checkExpect(`${c.id} first`, c, r, e.first!, before)
      } finally {
        await release?.()
      }
      if (c.event.between) applySet(d, c.event.between.set)
      await checkExpect(`${c.id} second`, c, r, e.second!, before)
      return
    }
    await checkExpect(c.id, c, r, e, before)
  } finally {
    for (const l of [...d.links].reverse()) dropLink(l)
    rmSync(dirname(d.root), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  }
}

const runsHere = (c: Case): boolean => (c.host?.os ?? ['win32']).includes(OS) || c.expectByOs?.[OS] !== undefined

/** Every case handed to `goldenCases`, for the census below them. */
const GOLDEN_CASES: Case[] = []
function goldenCases(title: string, cases: readonly Case[]): void {
  GOLDEN_CASES.push(...cases)
  describe.skipIf(!ARCH_OK)(title, () => {
    it.for(cases.map((c) => [c.id, c] as const))('%s', { timeout: testBudgetMs(40_000) }, async ([, c], ctx) => {
      if (!runsHere(c) || !canMake(c)) return ctx.skip()
      await runCase(c)
    })
  })
}

// ---- the rows

describe('F-31 golden: the pin and its spelling (engine-pins/pin.json; record §6.6 "The pin", "The pin folder and its two work folders")', () => {
  it.each(PIN.shape.vectors.map((v) => [JSON.stringify(v.in), v] as const))('the pin of %s', (_n, v) => {
    expect(pinOf(v.in)).toBe(v.pin)
  })
  it('each family\u{2019}s folders under runtime/<family dir>/, for every system (spelling, recordExamples)', () => {
    const root = join('R')
    for (const row of [...PIN.spelling.rows, ...PIN.spelling.recordExamples]) {
      const os = Object.entries(WORLD.osdir.map).find(([, rt]) => rt === row.rt)![0] as Os
      const f = enginePinFolders(root, row.family as RuntimeFamily, row.pin as string, os)
      const rel = (p: string): string => `${relOf(root, p)}/`
      expect(rel(f.live)).toBe(row.pinFolder)
      if (typeof row.download === 'string') expect(rel(f.download)).toBe(row.download)
      if (typeof row.stage === 'string') expect(rel(f.staging)).toBe(row.stage)
      if (typeof row.release1 === 'string') expect(rel(f.release1)).toBe(row.release1)
      if (typeof row.marker === 'string') expect(relOf(root, join(f.live, '.hilbertraum-runtime.json'))).toBe(row.marker)
      if (typeof row.net === 'string') expect(rel(join(f.live, 'cpu'))).toBe(row.net)
      if (typeof row.netStage === 'string') expect(rel(join(f.staging, 'cpu'))).toBe(row.netStage)
    }
  })
  it('the repo\u{2019}s own yaml extracts each main build into runtime/<family dir>/<os> and the net into <os>/cpu (extractTo)', () => {
    for (const row of PIN.extractTo.rows) {
      const builds = (REPO_YAML[row.family] as { builds: Json[] }).builds
      const build = builds.find((b) => b.os === row.os && b.arch === row.arch && b.backend === row.backend)
      expect(build?.extract_to, `${row.family} ${row.os} ${row.backend}`).toBe(row.extractTo)
    }
  })
})

goldenCases('F-31 golden: a family with no pin (engine-pins/pin.json noShape; record §6.6 "The pin")', PIN.noShape.cases)
goldenCases('F-31 golden: "complete" (engine-pins/complete.json; record §6.6 "Complete")', casesOf('engine-pins/complete.json'))
goldenCases('F-31 golden: the lookup (engine-pins/lookup.json; record §6.6 "The lookup")', casesOf('engine-pins/lookup.json'))
goldenCases('F-31 golden: pin-folder mode (engine-pins/mode.json; record §6.6 "Pin-folder mode")', casesOf('engine-pins/mode.json'))
goldenCases('F-31 golden: every removal under runtime/<family dir>/ (engine-pins/removal.json; record §6.6 "Every removal")', casesOf('engine-pins/removal.json'))
goldenCases('F-31 golden: the start\u{2019}s cleanup (engine-pins/cleanup.json; record §6.6 "The start\u{2019}s cleanup", §6.5 "A cut-off install")', casesOf('engine-pins/cleanup.json'))
goldenCases('F-31 golden: the install, the switch and cut-off installs (engine-pins/install.json; record §6.6, §6.5)', casesOf('engine-pins/install.json'))
goldenCases('F-31 golden: the prune (engine-pins/prune.json; record §6.6 "The prune", §6.9 step (5a))', casesOf('engine-pins/prune.json'))
goldenCases('F-31 golden: release 1 and later versions with another pin\u{2019}s folders (engine-pins/release1.json; record §6.6, §6.11)', casesOf('engine-pins/release1.json'))
goldenCases('§6.5 golden: the engine offer\u{2019}s status (engine-offer/offer.json; record §6.5 "When the offer stands", "Which families are offered")', casesOf('engine-offer/offer.json'))
goldenCases('§6.5 golden: the drive\u{2019}s yaml and notices after an engine job (engine-offer/definitions.json; record §6.5 "The yaml and the notices", §6.3)', casesOf('engine-offer/definitions.json'))

// The census (the wave review's L-6): a case that another system's folders or links describe is skipped here, and a skip
// is green. So each system names its own: every other case above is one it runs. The row compares the cases' own systems
// with the lists; it does not see a skip for this host's sake (a link it cannot make, `canMake`; another architecture,
// `ARCH_OK`). rv03 and rv05, junctions by volume, are proved on Windows only.
const ANOTHER_SYSTEMS: Record<Os, string[]> = {
  win32: ['lk04-mac-has-no-net', 'rv02-real-folder-no-net', 'rv04-link-at-cpu', 'rv06-link-at-the-entry', 'df02-second-system-finds-equal-bytes', 'df06-a-link-at-the-name-kept'],
  darwin: [
    'cp16-marker-held', 'lk01-pin-folder-and-its-net', 'lk02-pin-folder-net-from-release-1', 'lk03-no-net-anywhere', 'lk06-net-of-a-pin-folder-not-chosen',
    'rv01-real-folder-marker-first', 'rv03-junction-by-volume-at-cpu', 'rv05-junction-by-volume-at-the-entry', 'rv08-switch-removes-a-real-entry',
    'in12-a-rename-still-refused', 'in13-every-build-of-the-family', 'of11-the-net-is-older', 'df02-second-system-finds-equal-bytes'
  ],
  linux: ['cp16-marker-held', 'lk04-mac-has-no-net', 'rv02-real-folder-no-net', 'rv03-junction-by-volume-at-cpu', 'rv05-junction-by-volume-at-the-entry', 'in12-a-rename-still-refused']
}
it('F-31 golden: the cases above that are not for this system are exactly the ones named for it', () => {
  expect(GOLDEN_CASES.filter((c) => !runsHere(c)).map((c) => c.id)).toEqual(ANOTHER_SYSTEMS[OS])
})

// ---- §6.5 "The yaml and the notices (T8.4, B3)": the rows definitions.json does not reach. Each is a df case's job on
// its drive with one change to the drive or the bundle; the expected values are §6.3's rule for one path and its way of
// writing, which the row names, and brief-common's "Drive writes" for a dev build.

describe.skipIf(!ARCH_OK)('§6.5 "The yaml and the notices": §6.3 for one path, the rows definitions.json does not reach', () => {
  const DEFS = casesOf('engine-offer/definitions.json')
  const DF01 = DEFS.find((c) => c.id === 'df01-first-system-writes-both')!
  const DF04 = DEFS.find((c) => c.id === 'df04-absent-written')!
  const NOTICES = 'DRIVE-NOTICES.md'
  const YAML = 'model-manifests/runtime-sources.yaml'
  const line = (written: number, kept: number, failed: number): string => `r1-app ${OS} drive-definitions written=${written} kept=${kept} failed=${failed}`
  const definitionLines = (r: Run): string[] => r.lines.filter((l) => l.split(' ')[2] === 'drive-definitions')

  /** A df case's job, `prepare` run on its made drive and bundle first; the install must end done. */
  const defJob = async (c: Case, prepare: (d: Drive) => void, body: (r: Run, before: Map<string, string>) => void, opts: JobOptions = {}): Promise<void> => {
    spies.events.length = 0
    resetEngineProblemsForTest()
    const d = makeDrive(c)
    clearEngineInstallInterrupted()
    setEnginePinBundle(d.bundle)
    try {
      prepare(d)
      const r = newRun(d)
      const before = snapshot(d.root)
      await job(r, c, c.event.job!, opts)
      expect(r.jobEnd?.job.status, 'the install is done').toBe('done')
      body(r, before)
    } finally {
      for (const l of [...d.links].reverse()) dropLink(l)
      rmSync(dirname(d.root), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
  }

  it('§6.3 "How it writes": each path to `<P>.tmp`, opened only when nothing stands at that name, flushed, then renamed over `P`', async () => {
    await defJob(DF01, () => undefined, (r) => {
      for (const p of [NOTICES, YAML]) {
        const own = r.defActs.filter((a) => a.split(' ').some((w) => w === p || w === `${p}.tmp`))
        expect(own, p).toEqual([`open ${p}.tmp wx`, `sync ${p}.tmp`, `rename ${p}.tmp ${p}`])
      }
    })
  }, testBudgetMs(40_000))

  // §6.3 "The rule, per path" (a): "its source S must then be a regular file whose sha256 is that line's, else P is left
  // as it stands and counts in failed=" (T8.4's record map: §6.5's "each by §6.3's rule for one path" takes it).
  it.each([
    ['holds other bytes than the line the table marks shipped', (d: Drive): void => writeFileSync(join(d.resources, 'drive-content', NOTICES), textBytes('notices-user'))],
    ['is missing', (d: Drive): void => rmSync(join(d.resources, 'drive-content', NOTICES))],
    [
      'has no line marked shipped in the table (T8.4 question Q2: built as the source check failing, never removed)',
      (d: Drive): void => {
        const table = (WORLD.bundle.byVersion['1.1.0']!['owned-hashes.txt'] as { table: TableLine[] }).table
        writeFileSync(join(d.resources, 'owned-hashes.txt'), tableText(table.map((l) => (l.path === NOTICES ? { ...l, shipped: false } : l))))
      }
    ]
  ] as const)('§6.3 (a), the source: the bundle\u{2019}s notices %s: the drive\u{2019}s notices are left and count in failed=', async (_label, prepare) => {
    await defJob(DF01, prepare, (r, before) => {
      checkAfter('the source check', r.d, { paths: { [NOTICES]: 'unchanged', [YAML]: { yaml: '1.1.0' } } }, before)
      expect(definitionLines(r)).toEqual([line(1, 0, 1)])
    })
  }, testBudgetMs(40_000))

  // §6.3 (a): "a regular file whose bytes equal `S` -> nothing" (counted in none, definitions.json `readings`). df02 holds
  // it on Linux only (its first system is Windows); this is df01's job with both files already the bundle's, on each one.
  it('§6.3 (a): both files already hold the bundle\u{2019}s bytes: nothing written, counted in none', async () => {
    const c: Case = { ...DF01, drive: { base: DF01.drive!.base, set: { [NOTICES]: { t: 'notices-1.1.0' }, [YAML]: { yaml: '1.1.0' } } } }
    await defJob(c, () => undefined, (r, before) => {
      checkAfter('equal bytes', r.d, { paths: { [NOTICES]: 'unchanged', [YAML]: 'unchanged' } }, before)
      expect(definitionLines(r)).toEqual([line(0, 0, 0)])
      expect(r.defActs, 'no `.tmp` opened, nothing renamed').toEqual([])
    })
  }, testBudgetMs(40_000))

  // §6.3 "The rule, per path": "with no usable table it only writes a file the bundle folder holds at an owned path where
  // the drive has no entry" (with no table nothing is "ours", so a standing file is kept).
  it.each([
    ['release 1\u{2019}s two files stand: both kept', DF01, { [NOTICES]: 'unchanged', [YAML]: 'unchanged' }, [0, 2, 0]],
    ['neither stands: both written from the bundle folder', DF04, { [NOTICES]: { t: 'notices-1.1.0' }, [YAML]: { yaml: '1.1.0' } }, [2, 0, 0]]
  ] as const)('§6.3 with no usable table (no owned-hashes.txt in the bundle): %s', async (_label, c, paths, [w, k, f]) => {
    await defJob(c, (d) => rmSync(join(d.resources, 'owned-hashes.txt')), (r, before) => {
      checkAfter('no table', r.d, { paths }, before)
      expect(definitionLines(r)).toEqual([line(w, k, f)])
    })
  }, testBudgetMs(40_000))

  // §6.3 "How it writes": "a parent that is not a real folder by §4.5's test keeps every path under it" (and "The rule,
  // per path": the entry looked at with lstat, never through a link). The folder the link reaches holds the bundle's own
  // yaml, so a read through the link would find equal bytes and count it in none.
  it('§6.3: `model-manifests` a link to a folder holding the bundle\u{2019}s yaml: the yaml is kept, never read or written through it', async (ctx) => {
    const c: Case = { ...DF01, drive: { base: DF01.drive!.base, set: { 'model-manifests': { linkTo: 'mirror', outside: true } } } }
    if (!canMake(c)) return ctx.skip() // a junction on Windows; a symbolic link elsewhere, where the account may make one
    await defJob(c, (d) => writeFileSync(join(d.outside, 'mirror', 'runtime-sources.yaml'), yamlOf('1.1.0')), (r, before) => {
      checkAfter('a linked parent', r.d, { paths: { 'model-manifests': 'unchanged', [NOTICES]: { t: 'notices-1.1.0' } } }, before)
      expect(definitionLines(r)).toEqual([line(1, 1, 0)])
      expect(readdirSync(join(r.d.outside, 'mirror')), 'nothing written beside the yaml the link reaches').toEqual(['runtime-sources.yaml'])
      expect(readFileSync(join(r.d.outside, 'mirror', 'runtime-sources.yaml'), 'utf8')).toBe(yamlOf('1.1.0'))
    })
  }, testBudgetMs(40_000))

  // brief-common (P8), "Drive writes": "a dev build never writes the drive's content (packaged builds only, plan P8 blast
  // radius)"; the post-update hook takes `packaged` the same way.
  it('a dev build (`app.isPackaged` false) writes neither file and logs no line', async () => {
    const c: Case = { ...DF01, host: { ...DF01.host, packaged: false } }
    await defJob(c, () => undefined, (r, before) => {
      checkAfter('a dev build', r.d, { paths: { [NOTICES]: 'unchanged', [YAML]: 'unchanged' } }, before)
      expect(definitionLines(r)).toEqual([])
      expect(r.defActs).toEqual([])
    })
  }, testBudgetMs(40_000))

  // T8.8 E10 (r2 n4): the refresh writes the drive's content on a prepared drive only, as update.log takes its line only
  // there (`appendUpdateLogLine`'s `isPreparedDrive`). df01's job, whose refresh writes both files on a prepared drive.
  it('a root that is no prepared drive (`isPreparedDrive` false) writes neither file and logs no line (T8.8 E10)', async () => {
    await defJob(DF01, () => undefined, (r, before) => {
      checkAfter('not a prepared drive', r.d, { paths: { [NOTICES]: 'unchanged', [YAML]: 'unchanged' } }, before)
      expect(definitionLines(r)).toEqual([])
      expect(r.defActs).toEqual([])
    }, { prepared: false })
  }, testBudgetMs(40_000))
})

// ---- the rows the goldens do not reach: the download way in pin-folder mode (T8.5a brief, "The download way" of §6.5:
// "the existing download, consent and audit, NetworkSwitch, #782's stop, in pin-folder mode"). An interrupted download or
// extract is install.json ct01/ct02's. Each row is in01's job (no entry at `{rt}@b13000`) or in08's drive (an entry
// stands there), with one change; the release 1 copy `{rt}/` is never touched and nothing is left at the pin's names.

describe.skipIf(!ARCH_OK)('F-31: the download way in pin-folder mode (record §6.5; the rows the goldens do not reach)', () => {
  const INSTALL = casesOf('engine-pins/install.json')
  const IN01 = INSTALL.find((c) => c.id === 'in01-update-the-chat-engine')!
  const IN08 = INSTALL.find((c) => c.id === 'in08-busy-with-an-entry-at-the-pin')!
  const PIN_PATH = 'runtime/llama.cpp/{rt}@b13000'
  const withRun = async (c: Case, body: (r: Run, before: Map<string, string>) => Promise<void>): Promise<void> => {
    spies.events.length = 0
    resetEngineProblemsForTest()
    const d = makeDrive(c)
    clearEngineInstallInterrupted()
    setEnginePinBundle(d.bundle)
    try {
      await body(newRun(d), snapshot(d.root))
    } finally {
      for (const l of [...d.links].reverse()) dropLink(l)
      rmSync(dirname(d.root), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
  }
  /** Nothing at the pin's three names, and `runtime/` otherwise as it was. */
  const nothingLeft = (label: string, r: Run, before: Map<string, string>): void =>
    checkAfter(label, r.d, { paths: { [PIN_PATH]: 'absent', [`${PIN_PATH}.new`]: 'absent', [`${PIN_PATH}.download`]: 'absent', 'runtime/llama.cpp/{rt}': 'unchanged' }, rest: 'runtime' }, before)

  it.each([
    ['the internet switch off', { policyAllows: true, settingAllows: false }, 'main.download.networkOff'],
    ['the policy\u{2019}s downloads off', { policyAllows: false, settingAllows: true }, 'main.download.policyDisabled']
  ] as const)('%s: refused before the job, nothing fetched, nothing written', async (_label, gates, message) => {
    await withRun(IN01, async (r, before) => {
      await job(r, IN01, IN01.event.job!, { gates })
      expect(r.refused).toBe(tMain(message))
      expect(r.jobEnd, 'no job').toBeNull()
      expect(r.modeBefore.llama_cpp, 'the job would write the pin folder').toBe('pinFolder')
      expect(r.fetched, 'nothing fetched').toEqual([])
      expect(snapshot(r.d.root), 'nothing written').toEqual(before)
    })
  }, testBudgetMs(40_000))

  it('#782: the switch turned off during the download stops the job; its work folders are removed', async () => {
    await withRun(IN01, async (r, before) => {
      await job(r, IN01, IN01.event.job!, { atFetch: (mgr) => mgr.networkSwitched(false) })
      expect(r.jobEnd?.job.status).toBe('cancelled')
      expect(r.jobEnd?.end.reason).toBe('networkOff')
      nothingLeft('#782', r, before)
      expect(runsFrom(r.d, 'llama_cpp')).toBe(fill(`runtime/llama.cpp/{rt}/llama-server{exe}`))
    })
  }, testBudgetMs(40_000))

  it('an archive whose hash differs from the bundled pin: refused, its work folders removed', async () => {
    await withRun(IN01, async (r, before) => {
      await job(r, IN01, IN01.event.job!, { served: (bytes) => Buffer.concat([bytes, Buffer.from('another byte')]) })
      expect(r.jobEnd?.job.status).toBe('failed')
      expect(r.jobEnd?.end.reason).toBe('checksumMismatch')
      expect(r.jobEnd?.job.error).toBe(tMain('main.engine.checksumMismatch'))
      nothingLeft('a tampered archive', r, before)
      expect(runsFrom(r.d, 'llama_cpp')).toBe(fill(`runtime/llama.cpp/{rt}/llama-server{exe}`))
      expect(spies.events.filter((e) => e.startsWith('invalidate ')), 'no copy moved: no verdict dropped').toEqual([])
    })
  }, testBudgetMs(40_000))

  // #1141: a junction to a volume path whose target is gone answers ENOENT to `lstat`, so the removal row calls its name
  // free; the `mkdir` and the switch's rename found it taken, in every install. A standing pin folder that holds one
  // could not be deleted. in01's job, with such a junction at one name.
  const deadLink = (r: Run, link: string): void => {
    const target = join(r.d.outside, 'gone')
    mkdirSync(target)
    mkdirSync(dirname(link), { recursive: true })
    ;(OS === 'win32' ? VOLUME_JUNCTION![1] : dirSymlink)(target, link)
    r.d.links.push(link)
    rmdirSync(target)
    expect(existsSync(link)).toBe(false)
    expect(readdirSync(dirname(link))).toContain(basename(link)) // it leads nowhere, and there it stands
  }
  it.runIf(VOLUME_JUNCTION?.[2]).each([
    ['its archives\u{2019} folder', `${PIN_PATH}.download`],
    ['the pin folder', PIN_PATH],
    ['the net of the pin folder that stands', `${PIN_PATH}/cpu`]
  ] as const)('a dead junction at %s: the engine is installed there all the same (#1141)', async (_label, path) => {
    await withRun(IN01, async (r, before) => {
      deadLink(r, at(r.d.root, path))
      await job(r, IN01, IN01.event.job!)
      expect(r.modeBefore.llama_cpp).toBe('pinFolder')
      expect(r.jobEnd?.job).toMatchObject({ status: 'done', error: null })
      checkAfter(
        path,
        r.d,
        { paths: { [PIN_PATH]: { installed: 'llama-{rt}-b13000' }, [`${PIN_PATH}/cpu`]: { installed: 'llama-{rt}-cpu-b13000', onlyOn: ['win32', 'linux'] }, [`${PIN_PATH}.new`]: 'absent', [`${PIN_PATH}.download`]: 'absent', 'runtime/llama.cpp/{rt}': 'unchanged' }, rest: 'runtime' },
        before
      )
    })
  }, testBudgetMs(40_000))

  // The removal row takes a link at the pin's name by its own name; a dead link in the folder behind it is not the job's
  // (on macOS and Linux two symbolic links).
  it.runIf(OS !== 'win32' || VOLUME_JUNCTION?.[2])('a dead link behind a link at the pin folder\u{2019}s name stays (#1141)', async () => {
    await withRun(IN01, async (r) => {
      const elsewhere = join(r.d.outside, 'elsewhere')
      deadLink(r, join(elsewhere, 'cpu'))
      symlinkSync(elsewhere, at(r.d.root, PIN_PATH), 'junction')
      r.d.links.push(at(r.d.root, PIN_PATH))
      await job(r, IN01, IN01.event.job!)
      expect(r.jobEnd?.job.status).toBe('done')
      expect(readdirSync(elsewhere)).toEqual(['cpu'])
    })
  }, testBudgetMs(40_000))

  // #1017: the main build is staged and marked first, then the net into its `cpu/`. A scanner that takes the program
  // meanwhile fails the job before the switch, and the words never blame the archive's layout. macOS has no net.
  it.skipIf(OS === 'darwin')('a file taken from the staged engine while its net is unpacked: `incomplete`, the work folders removed (#1017)', async () => {
    await withRun(IN01, async (r, before) => {
      const taken: string[] = []
      await job(r, IN01, IN01.event.job!, {
        afterExtract: (dest) => {
          if (basename(dest) !== 'cpu') return
          const program = join(dirname(dest), llamaServerBinaryName(OS))
          rmSync(program)
          taken.push(program)
        }
      })
      expect(taken).toHaveLength(1)
      expect(r.jobEnd?.job.status).toBe('failed')
      expect(r.jobEnd?.end.reason).toBe('incomplete')
      expect(r.jobEnd?.job.error).toBe(tMain('main.engine.extractFailed'))
      nothingLeft('a file taken from the stage', r, before)
      expect(runsFrom(r.d, 'llama_cpp')).toBe(fill(`runtime/llama.cpp/{rt}/llama-server{exe}`))
    })
  }, testBudgetMs(40_000))

  // The lock at the switch (record §6.6 "The switch" (a), the lock as the update's refusals take it; T8.0h S1's reading:
  // the stage removed, the archives kept for the next start's cleanup). A lock at the start is the gates' (above).
  it('the workspace locked at the switch, an entry standing at the pin: refused with the lock\u{2019}s message, the stage removed', async () => {
    const locked: Case = { ...IN08, host: { ...IN08.host, workspace: 'locked' }, event: { ...IN08.event, given: undefined } }
    await withRun(locked, async (r, before) => {
      await job(r, locked, locked.event.job!)
      expect(r.jobEnd?.job.status).toBe('failed')
      expect(r.jobEnd?.end.reason).toBe('notReplaced')
      expect(r.jobEnd?.job.error).toBe(tMain('main.settings.locked'))
      expect(r.paused, 'nothing paused').toEqual([])
      checkAfter('locked', r.d, { paths: { [`${PIN_PATH}.new`]: 'absent', [`${PIN_PATH}.download`]: 'present', [PIN_PATH]: 'unchanged', 'runtime/llama.cpp/{rt}': 'unchanged' }, rest: 'runtime' }, before)
    })
  }, testBudgetMs(40_000))

  // ---- T8.8 fix round 1: the switch's edges (record §6.6 "The switch": "the switch never touches the copy that runs").

  /** The chat engine's pin folder complete (its model loaded from it): an entry (c) removes on a reinstall. */
  const CHAT_COMPLETE = { [PIN_PATH]: { copy: 'llama-{rt}-b13000' }, [`${PIN_PATH}/cpu`]: { copy: 'llama-{rt}-cpu-b13000', onlyOn: ['win32', 'linux'] } }
  const BOTH = (kind: 'update' | 'reinstall'): NonNullable<Case['event']['job']> => ({ families: ['llama_cpp', 'whisper_cpp'], kind, way: 'download' })

  // T8.8 E2 (r1 m2, r5 m4): step (b) decides the pause per family. The family whose standing entry (c) removes has its
  // users paused whatever another family's busy state, before (c); a busy family with no entry is not paused. The voice
  // engine is busy (a dictation runs) and has no entry at its pin. r1 run 1: in08's entry (not complete), an update of
  // both engines; r5 run 3: the chat engine's pin folder complete, a reinstall of both.
  it.each([
    ['in08\u{2019}s entry, not complete; an update of both engines (r1 run 1)', IN08.drive!.set!, 'update'],
    ['the chat engine\u{2019}s pin folder complete; a reinstall of both engines (r5 run 3)', CHAT_COMPLETE, 'reinstall']
  ] as const)('(b) per family: the chat engine paused before its entry is removed while the voice engine is busy: %s (T8.8 E2)', async (_label, set, kind) => {
    const c: Case = { ...IN08, drive: { base: IN08.drive!.base, set }, event: { job: BOTH(kind) } }
    await withRun(c, async (r, before) => {
      await job(r, c, c.event.job!, {
        hooks: {
          busy: (families) => families.includes('whisper_cpp'),
          pause: async (families) => {
            r.paused.push(...families)
            spies.events.push(`pause ${families.join(' ')}`)
          }
        }
      })
      expect(r.jobEnd?.job.status).toBe('done')
      expect(r.paused, 'the chat engine paused; the busy voice engine, which has no entry, not').toEqual(['llama_cpp'])
      const removed = spies.events.indexOf(`rmRecursive ${at(r.d.root, PIN_PATH)}`)
      const paused = spies.events.indexOf('pause llama_cpp')
      expect(removed, '(c) removed the standing entry').toBeGreaterThanOrEqual(0)
      expect(paused, 'the pause').toBeGreaterThanOrEqual(0)
      expect(paused, 'the pause came before (c)').toBeLessThan(removed)
      expect(r.resumed, '(f)').toBe(true)
      checkAfter('per family', r.d, { paths: { [PIN_PATH]: { installed: 'llama-{rt}-b13000' }, 'runtime/whisper.cpp/{rt}@v1.8.7': { installed: 'whisper-{rt}-v1.8.7' } } }, before)
    })
  }, testBudgetMs(40_000))

  // T8.8 E2 (r1 m2, r3 MN-2): after the pause and before (c) the switch asks whether anything still runs from the
  // standing entry, as release 1's update asks after its pause (registerEngineIpc's `beforeReplace`). A user that
  // outlived the pause ends the job as (a)'s busy refusal: `notReplaced` with its words, the stage removed, the archives
  // kept, the entry as it was; (f) resumes what was paused.
  it('a user still running from the standing entry after the pause: refused as (a)\u{2019}s busy refusal, the entry kept (T8.8 E2)', async () => {
    const c: Case = { ...IN08, event: { ...IN08.event, given: undefined } }
    await withRun(c, async (r, before) => {
      await job(r, c, c.event.job!, { hooks: { stillRunning: (families) => families.filter((f) => f === 'llama_cpp') } })
      expect(r.jobEnd?.job.status).toBe('failed')
      expect(r.jobEnd?.end.reason).toBe('notReplaced')
      expect(r.jobEnd?.job.error).toBe(tMain('main.engine.updateBusy'))
      expect(r.paused).toEqual(['llama_cpp'])
      expect(r.resumed, '(f)').toBe(true)
      checkAfter('still running', r.d, { paths: { [`${PIN_PATH}.new`]: 'absent', [`${PIN_PATH}.download`]: 'present', [PIN_PATH]: 'unchanged', 'runtime/llama.cpp/{rt}': 'unchanged' }, rest: 'runtime' }, before)
    })
  }, testBudgetMs(40_000))

  // T8.8 E2's third point (r3 run 3 (b)): the knowledge-pack tools, which no pause stops, are refused as release 1 refuses
  // them (`main.engine.knowledgePackToolsRunning`, start()'s "in use" refusal), at (a), before anything is paused. Their
  // pin folder stands complete; a reinstall would remove it under the running kiwix-serve.
  it('the knowledge-pack tools running from a standing entry: refused at (a) with release 1\u{2019}s words, nothing paused (T8.8 E2)', async () => {
    const KIWIX = 'runtime/kiwix-tools/{rt}@3.8.1'
    const c: Case = { ...IN08, drive: { base: IN08.drive!.base, set: { [KIWIX]: { copy: 'kiwix-{rt}-3.8.1' } } }, event: { job: { families: ['kiwix_tools'], kind: 'reinstall', way: 'download' } } }
    await withRun(c, async (r, before) => {
      await job(r, c, c.event.job!, { hooks: { stillRunning: (families) => families.filter((f) => f === 'kiwix_tools') } })
      expect(r.refused, 'a job started').toBeNull()
      expect(r.jobEnd?.job.status).toBe('failed')
      expect(r.jobEnd?.end.reason).toBe('notReplaced')
      expect(r.jobEnd?.job.error).toBe(tMain('main.engine.knowledgePackToolsRunning'))
      expect(r.paused, 'nothing paused').toEqual([])
      checkAfter('tools running', r.d, { paths: { [`${KIWIX}.new`]: 'absent', [`${KIWIX}.download`]: 'present', [KIWIX]: 'unchanged' }, rest: 'runtime' }, before)
    })
  }, testBudgetMs(40_000))

  // r3 run 3 (a): (c) refused after the markers went (the recursive rm fails on a held file). The end E2 leaves to this
  // case: `install`, both work folders removed, the entry left without its markers, so the lookup falls back to `{rt}/`.
  it('(c) refused after the markers went: `install`, the work folders removed, the entry without its markers, the lookup on `{rt}/` (r3 run 3 (a))', async () => {
    const c: Case = {
      ...IN08,
      drive: { base: IN08.drive!.base, set: CHAT_COMPLETE },
      event: { job: { families: ['llama_cpp'], kind: 'reinstall', way: 'download' }, faults: [{ op: 'rm', path: PIN_PATH, code: 'EBUSY', syscall: 'rm' }] }
    }
    await withRun(c, async (r) => {
      await job(r, c, c.event.job!)
      expect(r.jobEnd?.job.status).toBe('failed')
      expect(r.jobEnd?.end.reason).toBe('install')
      expect(snapshot(r.d.root).has(fill(`${PIN_PATH}/llama-server{exe}`)), 'the entry\u{2019}s program stays').toBe(true)
      for (const marker of [`${PIN_PATH}/.hilbertraum-runtime.json`, `${PIN_PATH}/cpu/.hilbertraum-runtime.json`]) {
        expect(snapshot(r.d.root).has(fill(marker)), `${marker} removed`).toBe(false)
      }
      for (const work of [`${PIN_PATH}.new`, `${PIN_PATH}.download`]) expect(snapshot(r.d.root).has(fill(work)), `${work} removed`).toBe(false)
      expect(runsFrom(r.d, 'llama_cpp')).toBe(fill('runtime/llama.cpp/{rt}/llama-server{exe}'))
    })
  }, testBudgetMs(40_000))

  // T8.8 E3 (r1 m4, r5 m1): a two-family switch whose second family's rename fails tells the family already switched in
  // (`onInstalled`, as release 1's path tells its replaced steps); the job's end reason is the failure's own. in02's job.
  // EIO is refused at once on every system; EPERM every time is a held file on Windows, still refused after the rename's
  // 12 s of retries (`filesInUse`), and the general failure elsewhere (T8.5a A3).
  it.each([
    ['EIO', 'install'],
    ['EPERM', OS === 'win32' ? 'filesInUse' : 'install']
  ] as const)('the voice engine\u{2019}s rename refused (%s, every time): the chat engine, already switched in, is told; the job ends %s (T8.8 E3)', async (code, reason) => {
    const IN02 = INSTALL.find((c) => c.id === 'in02-both-engines-in-one-job')!
    const c: Case = { ...IN02, event: { ...IN02.event, faults: [{ op: 'rename', path: 'runtime/whisper.cpp/{rt}@v1.8.7.new', code, syscall: 'rename', every: true }] } }
    await withRun(c, async (r, before) => {
      const heard: Array<{ families: string[]; programs: Partial<Record<string, string[]>> }> = []
      await job(r, c, c.event.job!, { withManager: (mgr) => mgr.onInstalled((families, programs) => heard.push({ families: [...families], programs })) })
      expect(r.jobEnd?.job.status).toBe('failed')
      expect(r.jobEnd?.end.reason).toBe(reason)
      checkAfter('the chat engine switched in', r.d, { paths: { [PIN_PATH]: { installed: 'llama-{rt}-b13000' }, 'runtime/whisper.cpp/{rt}@v1.8.7': 'absent' } }, before)
      expect(heard.map((h) => h.families), 'told once, of the chat engine only').toEqual([['llama_cpp']])
      expect(heard[0]!.programs.llama_cpp, 'its program in the pin folder').toContain(at(r.d.root, `${PIN_PATH}/llama-server{exe}`))
    })
  }, testBudgetMs(40_000))

  // T8.8 E8 (r5 n4): a Cancel that lands while the busy refusal removes the stage (seconds on a stick) keeps the refusal;
  // the job does not end `cancelled`. in08's busy refusal, the Cancel at the stage's removal.
  it('a Cancel during the busy refusal\u{2019}s removal of the stage keeps `notReplaced` (T8.8 E8)', async () => {
    await withRun(IN08, async (r) => {
      let cancelled = false
      await job(r, IN08, IN08.event.job!, {
        atRemove: (mgr, path) => {
          if (cancelled || path !== at(r.d.root, `${PIN_PATH}.new`)) return
          cancelled = true
          mgr.cancel(mgr.activeJob()!)
        }
      })
      expect(cancelled, 'the Cancel landed during the stage\u{2019}s removal').toBe(true)
      expect(r.jobEnd?.job.status).toBe('failed')
      expect(r.jobEnd?.end.reason).toBe('notReplaced')
      expect(r.jobEnd?.job.error).toBe(tMain('main.engine.updateBusy'))
    })
  }, testBudgetMs(40_000))

  // T8.8 E7 (r5 n2, run 5): the status read takes `interrupted` once the start's cleanup has ended (jobs already wait for
  // it). cu01's drive (a cut stage the cleanup removes); the cleanup's listing waits until the read has begun.
  it('a status read racing the start\u{2019}s cleanup reads `interrupted` once the cleanup ended (T8.8 E7)', async () => {
    const cu01 = casesOf('engine-pins/cleanup.json').find((c) => c.id === 'cu01-a-cut-stage')!
    await withRun(cu01, async (r) => {
      let release!: () => void
      const listed = new Promise<void>((resolve) => (release = resolve))
      const fs: EnginePinFs = {
        ...NODE_ENGINE_PIN_FS,
        readdir: async (p) => {
          await listed
          return NODE_ENGINE_PIN_FS.readdir(p)
        }
      }
      const cleanup = startEngineStageCleanup({ rootPath: r.d.root, bundledDir: r.d.bundle, platform: OS, fs })
      const reading = readEngineStatus({ rootPath: r.d.root, manifestsDir: r.d.bundle, runningVersion: '', platform: OS, arch: process.arch })
      setImmediate(release)
      const status = await within(reading, 'the status read')
      await within(cleanup, 'the start\u{2019}s cleanup')
      expect(snapshot(r.d.root).has(fill('runtime/llama.cpp/{rt}@b13000.new')), 'the cleanup removed the cut stage').toBe(false)
      expect(status.interrupted).toBe(true)
    })
  }, testBudgetMs(40_000))

  // T8.8 E15 (r1 m5, C31): "cannot tell" about `updates/previous/` counts as "holds an app", as Go back's own test and the
  // macOS cache prune read it: an `lstat` error other than ENOENT, or a containment test that proves nothing. At a job's
  // start that is pin-folder mode (in01's update writes the pin folder; release 1's `{rt}/` stays as it was); at the
  // prune it keeps every pin folder (`keepPinFolders`). The offer stands only on an app it read (nothing offered on a
  // guess). The fault is set around the job or the start only; the drive is laid and read before and after it.
  const PREVIOUS_FAULTS = [
    ['an lstat refused (EACCES)', { at: 'lstat', code: 'EACCES' }],
    ['an lstat that cannot read (EIO)', { at: 'lstat', code: 'EIO' }],
    ['a containment test that proves nothing (its realpath fails)', { at: 'realpath', code: 'EIO' }]
  ] as const
  const whilePreviousFails = async (fault: (typeof PREVIOUS_FAULTS)[number][1], body: () => Promise<void>): Promise<void> => {
    spies.previousFault.value = fault
    try {
      await body()
    } finally {
      spies.previousFault.value = null
    }
  }

  it.each(PREVIOUS_FAULTS)('`updates/previous` that cannot be read at a job\u{2019}s start, %s: pin-folder mode; no offer stands (T8.8 E15)', async (_label, fault) => {
    await withRun(IN01, async (r, before) => {
      let afterUpdate: boolean | undefined
      await whilePreviousFails(fault, async () => {
        await job(r, IN01, IN01.event.job!)
        afterUpdate = (await readEngineStatus({ rootPath: r.d.root, manifestsDir: r.d.bundle, runningVersion: r.d.running, platform: OS, arch: process.arch })).afterUpdate
      })
      expect(r.modeBefore.llama_cpp, 'the mode at the job\u{2019}s start').toBe('pinFolder')
      expect(r.jobEnd?.job.status).toBe('done')
      expect(afterUpdate, 'the offer reads no app on a guess').toBe(false)
      checkAfter(
        'previous cannot be read',
        r.d,
        { paths: { [PIN_PATH]: { installed: 'llama-{rt}-b13000' }, [`${PIN_PATH}/cpu`]: { installed: 'llama-{rt}-cpu-b13000', onlyOn: ['win32', 'linux'] }, 'runtime/llama.cpp/{rt}': 'unchanged' }, rest: 'runtime' },
        before
      )
    })
  }, testBudgetMs(40_000))

  it.each(PREVIOUS_FAULTS)('`updates/previous` that cannot be read at the prune, %s: every pin folder stays (T8.8 E15)', async (_label, fault) => {
    // pr01's drive: its older pin folders stay all (W's `{rt}@b13000` and `{rt}@v1.8.7` among them); its two older work
    // folders go whatever W says (T8.0h S3), which shows the prune ran.
    const pr01 = casesOf('engine-pins/prune.json').find((c) => c.id === 'pr01-older-pins-go')!
    await withRun(pr01, async (r, before) => {
      await whilePreviousFails(fault, () => start(r, pr01))
      const pinFolders = ['llama.cpp/{rt}@b11146', 'llama.cpp/{rt}@b12110', 'llama.cpp/{rt}@b13000', 'whisper.cpp/{rt}@v1.8.6', 'whisper.cpp/{rt}@v1.8.7']
      checkAfter(
        'previous cannot be read at the prune',
        r.d,
        {
          paths: {
            ...Object.fromEntries(pinFolders.map((p) => [`runtime/${p}`, 'unchanged'])),
            'runtime/llama.cpp/{rt}@b12110.new': 'absent',
            'runtime/llama.cpp/{rt}@b11146.download': 'absent'
          },
          rest: 'runtime'
        },
        before
      )
      checkLines('previous cannot be read at the prune', r, { 'engines-pruned': ['r1-app {os} engines-pruned removed=2 failed=0'] })
    })
  }, testBudgetMs(40_000))

  // T8.8 E14 (r4 F2, C30: "Don't offer it"): a job in pin-folder mode installs every build at the pin, the main build
  // too, so a family whose chosen main copy is `newer` (or `unknown`) is not offered for its `older` `cpu` net alone, and
  // its update is refused with the words of an update with nothing to do: the offer and the refusal agree (F-24's "never
  // replaced"). Release 1's mode is as built: its update installs the net alone. The main copy b15000, the net b12110,
  // the pin b13000. Only where the chat engine has a net (win, linux).
  const NEWER_MAIN_OLDER_NET: Record<string, Entry | null> = {
    'runtime/llama.cpp/{rt}': { copy: 'llama-{rt}-b15000' },
    'runtime/llama.cpp/{rt}/cpu': { copy: 'llama-{rt}-cpu-b12110' }
  }
  const statusOf = (r: Run): Promise<EngineStatus> =>
    readEngineStatus({ rootPath: r.d.root, manifestsDir: r.d.bundle, runningVersion: r.d.running, platform: OS, arch: process.arch })
  const chatVersions = (status: EngineStatus): [string | undefined, string | undefined] => {
    const v = status.engineVersions?.find((e) => e.family === 'llama_cpp')
    return [v?.relation, v?.cpuNet?.relation]
  }

  it.runIf(WORLD.families.map.llama_cpp!.netOn.includes(RT))('pin-folder mode: a newer main copy with an older net is not offered, and its update is refused (T8.8 E14)', async () => {
    const c: Case = { ...IN01, drive: { base: IN01.drive!.base, set: NEWER_MAIN_OLDER_NET } }
    await withRun(c, async (r, before) => {
      const status = await statusOf(r)
      expect(chatVersions(status), 'the main copy newer, its net older').toEqual(['newer', 'older'])
      expect(offeredEngineFamilies(status), 'the chat engine not offered').toEqual(['whisper_cpp'])
      await job(r, c, IN01.event.job!)
      expect(r.modeBefore.llama_cpp).toBe('pinFolder')
      expect(r.refused, 'the update refused, nothing to update').toBe(tMain('main.engine.nothingToUpdate'))
      checkAfter('a newer main copy', r.d, { rest: 'runtime' }, before)
    })
  }, testBudgetMs(40_000))

  it.runIf(WORLD.families.map.llama_cpp!.netOn.includes(RT))('release 1\u{2019}s mode: a newer main copy with an older net is offered, and its update installs the net alone (T8.8 E14)', async () => {
    // No app in `updates/previous/` and no entry at the pin: release 1's own install, as built.
    const noPrevious = Object.fromEntries(['HilbertRaum-1.0.0-portable.exe', 'HilbertRaum-1.0.0-mac-arm64.app.zip', 'HilbertRaum-1.0.0.AppImage'].map((n) => [`updates/previous/${n}`, null]))
    const c: Case = { ...IN01, drive: { base: IN01.drive!.base, set: { ...NEWER_MAIN_OLDER_NET, ...noPrevious } } }
    await withRun(c, async (r) => {
      const status = await statusOf(r)
      expect(chatVersions(status), 'the main copy newer, its net older').toEqual(['newer', 'older'])
      expect(offeredEngineFamilies(status), 'the chat engine offered for its net').toContain('llama_cpp')
      await job(r, c, IN01.event.job!)
      expect(r.modeBefore.llama_cpp).toBe('release1')
      expect(r.jobEnd?.job.status).toBe('done')
      expect(chatVersions(await statusOf(r)), 'the main copy kept, the net at the pin').toEqual(['newer', 'current'])
      expect(snapshot(r.d.root).has(fill(PIN_PATH)), 'no pin folder').toBe(false)
    })
  }, testBudgetMs(40_000))
})

// ---- T8.8 E5 (r1 m1): the pin folder's recursive delete has one bound for the whole delete, near the 12 s fs-retry.ts
// states for `removeRetry()` ("15 tries of 100 ms add up to 12 s"), whatever the depth of the held file. Node's `rm`
// retries at each folder level, so its own retries multiplied per level (r1's probe: ~204 s at depth 1, ~55 min at depth
// 2, with 15 retries on Windows).

describe('F-31: the recursive delete of a pin folder has one bound (T8.8 E5)', () => {
  const held = (): Error => Object.assign(new Error('EBUSY: a held file (a fault the row made)'), { code: 'EBUSY' })
  /** A delete whose one recursive `rm` fails `failures` times, and the waits between them, recorded. */
  function deleting(failures: number): { tries: string[]; waits: number[]; rmOnce: (path: string) => Promise<void>; wait: (ms: number) => Promise<void> } {
    const tries: string[] = []
    const waits: number[] = []
    return {
      tries,
      waits,
      rmOnce: async (path) => {
        tries.push(path)
        if (tries.length <= failures) throw held()
      },
      wait: async (ms) => {
        waits.push(ms)
      }
    }
  }

  it('refused every time on Windows: one try and removeRetry()\u{2019}s 15 more, 12 s of waits in all, then the refusal', async () => {
    const d = deleting(Number.POSITIVE_INFINITY)
    await expect(removePinFolderTree('X', d.rmOnce, removeRetry('win32'), d.wait)).rejects.toMatchObject({ code: 'EBUSY' })
    expect(d.tries).toEqual(Array(1 + removeRetry('win32').maxRetries).fill('X'))
    expect(d.waits.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(12_000)
  })

  it('a hold that clears: the delete ends at the first try that succeeds', async () => {
    const d = deleting(2)
    await removePinFolderTree('X', d.rmOnce, removeRetry('win32'), d.wait)
    expect(d.tries).toHaveLength(3)
    expect(d.waits).toHaveLength(2)
  })

  it.each([
    ['a failure that is no hold (EIO), on Windows', removeRetry('win32'), Object.assign(new Error('EIO (a fault the row made)'), { code: 'EIO' })],
    ['a hold on macOS and Linux (removeRetry() retries nothing there)', removeRetry('linux'), held()]
  ] as const)('%s: one try', async (_label, retry, error) => {
    const tries: string[] = []
    const rmOnce = async (path: string): Promise<void> => {
      tries.push(path)
      throw error
    }
    await expect(removePinFolderTree('X', rmOnce, retry, async () => undefined)).rejects.toBe(error)
    expect(tries).toEqual(['X'])
  })

  // The node one, through F-31's own calls (`NODE_ENGINE_PIN_FS.rmRecursive`): a file held with no sharing two folders
  // deep (in `cpu/`'s subfolder). Before T8.8 the delete's retries ran at each level (~55 min, r1's figure); now the
  // whole delete ends near removeRetry()'s 12 s. Windows only: elsewhere an open file does not refuse its removal.
  it.runIf(process.platform === 'win32')('Windows, a file held two folders deep: the node delete gives up near 12 s, not per level', async () => {
    const root = tempRoot('engine-pins-held')
    const entry = join(root, 'win@b13000')
    const file = join(entry, 'cpu', 'lib', 'ggml.dll')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, 'held')
    const release = await holdOpen(file)
    try {
      const began = Date.now()
      await expect(within(NODE_ENGINE_PIN_FS.rmRecursive(entry), 'the delete gave up', 30_000)).rejects.toMatchObject({ code: expect.stringMatching(/^(EBUSY|EPERM|ENOTEMPTY)$/) })
      expect(Date.now() - began, 'well under one level\u{2019}s retries times the next').toBeLessThan(25_000)
    } finally {
      await release()
      rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
  }, testBudgetMs(60_000))
})

// ---- two more rows the goldens do not reach, each one of the record's conditions that no golden case tells apart.

describe.skipIf(!ARCH_OK)('F-31 and §6.5: conditions no golden case tells apart (the prune\u{2019}s tag shape; a family holding a problem)', () => {
  // The prune (§6.6 "The prune": "`<x>` has a tag shape of the row 'The pin'"). pr14's names have no tag shape AND are
  // unorderable, so F-24's order alone already keeps them. F-24 orders a build counter or a dotted release of any digit
  // count; the tag shape allows 1-9 digits a part. These names F-24 orders `older` than b14000 / v1.8.8, and none has a
  // tag shape: they stay. The `.download` beside them is the control (the prune ran: removed=1).
  it('the prune leaves an older name F-24 orders but with no tag shape (ten digits)', async () => {
    const pr14 = casesOf('engine-pins/prune.json').find((c) => c.id === 'pr14-no-tag-shape-stays')!
    await runCase({
      ...pr14,
      id: 'pr14-orderable-no-tag-shape',
      drive: {
        base: pr14.drive!.base,
        set: {
          'runtime/llama.cpp/{rt}@b0000000001/x': { t: 'junk' },
          'runtime/llama.cpp/{rt}@b0000011146.new/x': { t: 'junk' },
          'runtime/whisper.cpp/{rt}@v0000000001.8.6/x': { t: 'junk' },
          'runtime/llama.cpp/{rt}@b11146.download/x': { t: 'junk' }
        }
      },
      expect: {
        after: {
          paths: {
            'runtime/llama.cpp/{rt}@b0000000001': 'unchanged',
            'runtime/llama.cpp/{rt}@b0000011146.new': 'unchanged',
            'runtime/whisper.cpp/{rt}@v0000000001.8.6': 'unchanged',
            'runtime/llama.cpp/{rt}@b11146.download': 'absent'
          },
          rest: 'runtime'
        },
        linesOf: { 'engines-pruned': ['r1-app {os} engines-pruned removed=1 failed=0'] }
      }
    })
  }, testBudgetMs(40_000))

  // The offer (§6.6 "The lookup", the damaged pin folder: "the status carries the damaged-files problem as built (#1012,
  // #1028), and the window shows that notice with its reinstall in place of the offer"). No offer.json case holds a
  // problem; lk08 holds one but asserts no `offered`. lk08's drive with of01's start: the chat engine resolves to `{rt}/`
  // (b12110, `older` than b13000), so without the problem it would be offered.
  it('a family holding the damaged-files problem is not offered; the other family still is (lk08\u{2019}s drive)', async () => {
    const lk08 = casesOf('engine-pins/lookup.json').find((c) => c.id === 'lk08-pin-folder-lost-a-file')!
    await runCase({
      ...lk08,
      id: 'lk08-not-offered',
      event: { start: true, status: true },
      expect: {
        runsFrom: { llama_cpp: 'runtime/llama.cpp/{rt}/llama-server{exe}' },
        status: {
          afterUpdate: true,
          llama_cpp: { relation: 'older', problem: 'the damaged-files problem as built (#1012, #1028)' },
          offered: ['whisper_cpp']
        }
      }
    })
  }, testBudgetMs(40_000))

  // T8.8 E13 (r5 M1, its run 1; C29): "Check again" for lk08's verdict checks the pin folder's own program, the one that
  // reported it, never the lookup's `{rt}/`; while that folder is damaged it clears nothing, so it never says the engine
  // runs again only for the next status read to report the damage once more. A packaged build's check refuses the copy
  // before any start (the verifier enforced); a check that starts it (a dev build: nothing verified) clears nothing
  // either, though the start loads. A program that is spawned loads at once.
  it.each<[string, boolean, string[]]>([
    ['a packaged build (the copy refused unstarted)', true, []],
    ['a dev build (nothing verified, the program started)', false, ['runtime/llama.cpp/{rt}@b13000/llama-server{exe}']]
  ])('a damaged pin folder, %s: Check again checks the pin folder\u{2019}s program, the verdict stays, and the next status read agrees (T8.8 E13)', async (_label, packaged, started) => {
    const lk08 = casesOf('engine-pins/lookup.json').find((c) => c.id === 'lk08-pin-folder-lost-a-file')!
    resetEngineProblemsForTest()
    const d = makeDrive(lk08)
    clearEngineInstallInterrupted()
    setEnginePinBundle(d.bundle)
    const read = (): Promise<EngineStatus> =>
      readEngineStatus({ rootPath: d.root, manifestsDir: d.bundle, runningVersion: d.running, platform: OS, arch: process.arch })
    const spawned: string[] = []
    const loads: SpawnFn = (command) => {
      spawned.push(relOf(d.root, command))
      const child = Object.assign(new EventEmitter(), { killed: false, kill: () => true })
      queueMicrotask(() => child.emit('close', 0, null))
      return child
    }
    // "Check again"'s context, as engine-recheck.test.ts gives it: a locked workspace (nothing re-probed or restarted).
    const ctx = {
      paths: { rootPath: d.root },
      isDev: false,
      probeGpu: Object.assign(async () => [], { invalidate: () => undefined }),
      embedder: { resetStartFailure: () => undefined },
      reranker: { resetStartFailure: () => undefined },
      vision: { resetStartFailure: () => undefined },
      refreshTranslatorSlot: () => undefined,
      runtime: { status: () => ({ backend: 'mock', modelId: null, running: false, healthy: false, port: null, message: '' }) },
      workspace: workspaceStandIn({ unlocked: false }),
      db: null
    } as unknown as AppContext
    if (packaged) initBinaryVerification(false)
    try {
      await start(newRun(d), lk08)
      await read()
      expect(engineProblemFor('llama_cpp'), 'the status read reports the damage').toMatchObject({ reason: 'files-damaged' })
      const result = await recheckEngines(ctx, { spawn: loads, timeoutMs: 1000, restartChat: async () => undefined })
      expect(spawned, 'the pin folder\u{2019}s program, never the lookup\u{2019}s `{rt}/`').toEqual(started.map(fill))
      expect(result.problems.map((p) => p.family), 'Check again: it still cannot start').toContain('llama_cpp')
      await read()
      expect(engineProblemFor('llama_cpp'), 'the next status read: the same verdict, about the pin folder').toMatchObject({ reason: 'files-damaged', pinFolder: true })
      expect(runsFrom(d, 'llama_cpp'), 'the engine still runs from `{rt}/`').toBe(fill('runtime/llama.cpp/{rt}/llama-server{exe}'))
    } finally {
      verifierInert()
      for (const l of [...d.links].reverse()) dropLink(l)
      rmSync(dirname(d.root), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    }
  }, testBudgetMs(40_000))
})
