import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { expect } from 'vitest'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { validateRuntimeSources } from '../../src/shared/runtime-sources'
import { makeTarGz, makeZip } from './archives'
import { tempRoot } from './db-fixtures'
import { DESKTOP_ROOT, REPO_ROOT } from './repo-files'
import { envelopeBytes, makeBundleSigners } from './update-bundles'
import { keySet } from './update-inputs'

// The engine-pin world of T8.0h's goldens (tests/fixtures/updates/engine-pins/world.json, schema.md "The drive"), as a
// drive on disk: the copies, the archives built from them, each version's yaml filled with its archives' sha256 and
// size, the bundle beside the app's yaml (its notices and owned-hash table, T8.4), the bases a case's drive extends, and
// the snapshot and `after` checks of a case. App-update T8.5b's file-way harness (engine-file-way-golden.test.ts) and
// its window rows read the world through here; T8.5a's harness (engine-pins-golden.test.ts) holds the drive's builders
// inline and takes the bundle's from here.
// Pure: no electron import, no mocks; a key pair made here signs the kept envelopes and is never written.

export type Os = 'win32' | 'darwin' | 'linux'
export type Json = Record<string, unknown>
export type Entry = Json
export type Entries = Map<string, Entry>

export interface Copy {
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
/** A line of a bundle's owned-hash table (world.json `bundle`): the sha256 of `of` (a text name or `yaml:<version>`). */
export interface TableLine {
  path: string
  of: string
  version: string
  shipped?: boolean
}

export const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
export const golden = <T>(rel: string): T => JSON.parse(readFileSync(join(FIXTURES, ...rel.split('/')), 'utf8')) as T
export const WORLD = golden<World>('engine-pins/world.json')

export const OS = process.platform as Os
export const RT = WORLD.osdir.map[OS]
export const EXE = OS === 'win32' ? '.exe' : ''
const OTHER_RT = Object.values(WORLD.osdir.map).find((rt) => rt !== RT)!
/** The world's builds: win and linux x64, mac arm64; another host architecture has no build of the world's yaml. */
export const ARCH_OK = process.arch === (OS === 'darwin' ? 'arm64' : 'x64')

export const SIGNERS = makeBundleSigners()
export const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

export const fill = (text: string): string =>
  text.replaceAll('{other.rt}', OTHER_RT).replaceAll('{rt}', RT).replaceAll('{RT}', RT.toUpperCase()).replaceAll('{exe}', EXE).replaceAll('{os}', OS)
export const at = (root: string, rel: string): string => join(root, ...fill(rel).split('/'))
export const relOf = (root: string, path: string): string => relative(root, path).split(sep).join('/')
export const onHost = (value: unknown): boolean => {
  const only = typeof value === 'object' && value !== null ? (value as { onlyOn?: string[] }).onlyOn : undefined
  return only === undefined || only.includes(OS)
}

// ---- the archives and the yaml (world.json `archives`, `yaml`)

/** Each archive key's bytes, built from its copy. A case may pad one ({@link sameLength}) and restore it after. */
export const ARCHIVES = new Map<string, Buffer>()
for (const [key, archive] of Object.entries(WORLD.archives.entries)) {
  const copy = WORLD.copies.entries[archive.holds]!
  const files = Object.entries(copy.files).map(([name, f]) => ({ name, data: Buffer.from(f.text, 'utf8') }))
  ARCHIVES.set(key, archive.kind === 'zip' ? makeZip(files) : makeTarGz(files.map((f) => ({ ...f, mode: 0o755 }))))
}
/** An archive key's archive name (its url's last segment: `archiveNameFromUrl` of a world url). */
export const archiveName = (key: string): string => WORLD.archives.entries[fill(key)]!.name

/**
 * Pads the shorter of two archives to the other's length with bytes every reader skips: a zip's end-of-directory comment,
 * a gzip header's FCOMMENT field. Returns the restore. (file-way.json fw09's `given`: two archives at one length.)
 */
export function sameLength(keyA: string, keyB: string): () => void {
  const [a, b] = [fill(keyA), fill(keyB)]
  const saved = new Map([[a, ARCHIVES.get(a)!], [b, ARCHIVES.get(b)!]])
  const [short, long] = ARCHIVES.get(a)!.length <= ARCHIVES.get(b)!.length ? [a, b] : [b, a]
  const bytes = ARCHIVES.get(short)!
  const pad = ARCHIVES.get(long)!.length - bytes.length
  if (pad > 0) {
    if (WORLD.archives.entries[short]!.kind === 'zip') {
      const out = Buffer.concat([bytes, Buffer.alloc(pad, 0x20)])
      out.writeUInt16LE(pad, bytes.length - 2) // the end record's comment length (its last field)
      ARCHIVES.set(short, out)
    } else {
      const head = Buffer.from(bytes.subarray(0, 10))
      head[3] = head[3]! | 0x10 // FLG.FCOMMENT: a zero-terminated comment follows the fixed header
      ARCHIVES.set(short, Buffer.concat([head, Buffer.alloc(pad - 1, 0x78), Buffer.alloc(1, 0), bytes.subarray(10)]))
    }
  }
  expect(ARCHIVES.get(a)!.length, 'the two archives at one length').toBe(ARCHIVES.get(b)!.length)
  return () => {
    for (const [key, value] of saved) ARCHIVES.set(key, value)
  }
}

export const REPO_YAML = parseYaml(readFileSync(join(REPO_ROOT, 'model-manifests', 'runtime-sources.yaml'), 'utf8')) as Record<string, Json>

/** A placeholder hash the validator reads as one, as built (`isRealSha256` false). */
const PLACEHOLDER_SHA = 'REPLACE_WITH_REAL_HASH'

/** A version's yaml template, filled with the archives of that version's own pins (schema.md `yaml:<version>`). */
export function yamlOf(version: string, change?: Record<string, Json>): string {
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
      build.sha256 = /placeholder/.test(String(what.sha256 ?? '')) ? PLACEHOLDER_SHA : sha256(Buffer.from('another file\n'))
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
  if (entry.replace !== undefined || entry.add !== undefined || entry.marker === 'folder') {
    throw new Error(`a copy change this harness does not build: ${JSON.stringify(entry)}`)
  }
  mkdirSync(dir, { recursive: true })
  const drop = new Set(((entry.drop as string[] | undefined) ?? []).map(fill))
  for (const [name, f] of Object.entries(copy.files)) {
    if (drop.has(name)) continue
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), f.text)
  }
  const marker = join(dir, '.hilbertraum-runtime.json')
  const m = entry.marker
  if (m === 'absent') return
  if (typeof m === 'object' && m !== null) writeFileSync(marker, (m as { text: string }).text)
  else if (typeof entry.markerSet === 'object' && entry.markerSet !== null) writeFileSync(marker, `${JSON.stringify({ ...copy.marker, ...(entry.markerSet as Json) })}\n`)
  else writeFileSync(marker, copy.markerText)
}

export interface Drive {
  readonly root: string
  /** The app's own model definitions folder (`ctx.bundledManifestsDir`): the running version's yaml. */
  readonly bundle: string
  readonly resources: string
  readonly running: string
}

function writeEntry(d: Drive, path: string, entry: Entry, base: Entries): void {
  const target = at(d.root, path)
  mkdirSync(dirname(target), { recursive: true })
  if (typeof entry.copy === 'string') return writeCopy(target, entry)
  if (entry.dir === true) return void mkdirSync(target, { recursive: true })
  if (typeof entry.link === 'string' || typeof entry.linkTo === 'string' || typeof entry.junction === 'string') {
    throw new Error(`a link entry this harness does not build: ${path}`)
  }
  writeFileSync(target, entryBytes(entry, base))
}

/** The case's drive (its base, then its `set`) and the running version's yaml in the app's own folder. */
export function makeDrive(drive: { base: string; set?: Record<string, Entry | null> }, running: string, yamlChange?: Record<string, Json>): Drive {
  const top = tempRoot('engine-world')
  const d: Drive = { root: join(top, 'drive'), bundle: join(top, 'resources', 'model-manifests'), resources: join(top, 'resources'), running }
  const base = chainOf(drive.base)
  const entries = new Map(base)
  for (const [path, entry] of Object.entries(drive.set ?? {})) setEntry(entries, fill(path), entry)
  mkdirSync(d.root, { recursive: true })
  for (const [path, entry] of [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) writeEntry(d, path, entry, base)
  mkdirSync(d.bundle, { recursive: true })
  writeFileSync(join(d.bundle, 'runtime-sources.yaml'), yamlOf(running, yamlChange))
  layBundle(d.resources, running)
  return d
}

// ---- the bundle beside the app's yaml (world.json `bundle`)

/** A named text's bytes (world.json `texts`). */
export const textBytes = (name: string): Buffer => Buffer.from(WORLD.texts.entries[name]!.text, 'utf8')
/** The sha256 a table line names: a text's, or a filled yaml template's. */
const shaOf = (of: string): string => sha256(of.startsWith('yaml:') ? Buffer.from(yamlOf(of.slice('yaml:'.length)), 'utf8') : textBytes(of))
const bySemver = (a: string, b: string): number => {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}

/** A bundle's owned-hash table in F-29's format (§6.3 "The table's format"): the header, then `path` TAB sha256 TAB
 *  version [TAB `shipped`], each ended by LF, sorted by path in code units, then version, then sha256. */
export function tableText(lines: readonly TableLine[]): string {
  const rows = lines.map((l) => ({ path: l.path, sha: shaOf(l.of), version: l.version, shipped: l.shipped === true }))
  rows.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : bySemver(a.version, b.version) || (a.sha < b.sha ? -1 : a.sha > b.sha ? 1 : 0)))
  return ['hilbertraum-owned-hashes 1', ...rows.map((r) => `${r.path}\t${r.sha}\t${r.version}${r.shipped ? '\tshipped' : ''}`)].join('\n') + '\n'
}

/** The running version's `<process.resourcesPath>` beside its yaml (world.json `bundle.byVersion`; §6.2 "The bundled
 *  files"): `drive-content/DRIVE-NOTICES.md` and `owned-hashes.txt`. */
export function layBundle(resources: string, running: string): void {
  const bundle = WORLD.bundle.byVersion[running]
  if (bundle === undefined) return
  mkdirSync(join(resources, 'drive-content'), { recursive: true })
  writeFileSync(join(resources, 'drive-content', 'DRIVE-NOTICES.md'), textBytes(bundle['drive-content/DRIVE-NOTICES.md'] as string))
  writeFileSync(join(resources, 'owned-hashes.txt'), tableText((bundle['owned-hashes.txt'] as { table: TableLine[] }).table))
}

/** Removes the drive's temp folder (its parent holds the app's resources too). */
export function dropDrive(d: Drive): void {
  rmSync(dirname(d.root), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
}

/** Sets entries on a made drive (`null` removes one; a link is removed as the link, never what it reaches). */
export function applySet(d: Drive, set: Record<string, Entry | null>): void {
  for (const [path, entry] of Object.entries(set)) {
    const p = at(d.root, path)
    try {
      if (isLink(p)) {
        if (OS === 'win32') rmdirSync(p)
        else unlinkSync(p)
      } else rmSync(p, { recursive: true, force: true })
    } catch {
      /* nothing stood there */
    }
    if (entry !== null && onHost(entry)) writeEntry(d, path, entry, new Map())
  }
}
const isLink = (p: string): boolean => {
  try {
    readlinkSync(p)
    return true
  } catch {
    return false
  }
}

/** Every entry under `root`, by its path: a folder, a link (never followed), or a file with its SHA-256. */
export function snapshot(root: string): Map<string, string> {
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

/** A case's `after` (schema.md): each named path `absent`, `present`, `unchanged` or `installed`, and the rest of `runtime/`. */
export function checkAfter(label: string, d: Drive, want: { paths?: Record<string, unknown>; rest?: string }, before: Map<string, string>): void {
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
    else if (typeof value === 'object' && value !== null && 'installed' in value) {
      checkInstalled(label, d, path, WORLD.copies.entries[fill((value as { installed: string }).installed)]!)
    } else throw new Error(`${label}: an after value this harness does not read: ${JSON.stringify(value)}`)
  }
  if (want.rest === 'runtime') {
    const above = (k: string): boolean => named.some((p) => p.startsWith(`${k}/`))
    const rest = (snap: Map<string, string>): string[] =>
      [...snap].filter(([k]) => k.startsWith('runtime/') && !named.some((p) => under(k, p)) && !above(k)).map(([k, v]) => `${k} ${v}`).sort()
    expect(rest(now), `${label}: the rest of runtime/ as it was`).toEqual(rest(before))
  }
}
