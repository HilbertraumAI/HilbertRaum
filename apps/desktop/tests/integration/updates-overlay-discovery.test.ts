import { describe, expect, it, vi } from 'vitest'
// App-update F-28 (record docs/app-updates.md §6.2 "P8's G-3 values", T8.1): the app lists the model manifests of its own
// bundle first and reads the drive's `model-manifests/` as an overlay for the ids the bundle does not hold. The goldens are
// the oracle: tests/fixtures/updates/overlay/discovery.json, written from the record before this code (PROVENANCE.md).
// Each case's folders are made on a real scratch folder (a link at the overlay's own path: a junction on win32, a symbolic
// link elsewhere, so every row runs on every system) and read by the real `discoverModelManifests`. A listing that fails
// (`faults`) is placed by a passthrough wrapper around node:fs's readdirSync; the module reads no test-only seam.
// Beside the goldens: F-23's own goldens (tests/fixtures/readers/f23-manifests/) read through the new reader in either
// folder give F-23's verdicts (CF-26: "inside each folder F-23 holds as built"), and an overlay that cannot be used logs
// one content-free line (the record's words; the goldens do not assert the line, PROVENANCE.md "Not asserted").
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { discoverModelManifests, setManifestAppVersion } from '../../src/main/services/models'
import { log } from '../../src/main/services/logging'
import { tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'

/** The listings a case says fail: folder path → the error's code and syscall. Cleared after each discovery. */
const fsFault = vi.hoisted(() => ({ readdir: new Map<string, { code: string; syscall: string }>() }))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const readdirSync = ((...args: Parameters<typeof actual.readdirSync>) => {
    const path = String(args[0])
    const fault = fsFault.readdir.get(path)
    // Shaped as node's own error, the path in its message as node puts it there.
    if (fault) throw Object.assign(new Error(`${fault.code}: golden fault, ${fault.syscall} '${path}'`), { ...fault, path })
    return actual.readdirSync(...args)
  }) as typeof actual.readdirSync
  const mocked = { ...actual, readdirSync }
  return { ...mocked, default: mocked }
})

type From = 'bundled' | 'overlay'
type Files = Record<string, { text: string }>
type Overlay = Files | null | { missing: true } | { isFile: string } | { linkTo: Files }
interface Entry {
  id: string
  from: From
  file: string
}
interface Case {
  id: string
  why: string
  running?: string
  bundled: Files | null
  overlay: Overlay
  faults?: Array<{ op: string; path: string; code: string; syscall: string }>
  expect: { manifests: Entry[]; unsupported: Entry[]; errors: Array<{ from: From; file: string }>; shadowed: Array<{ id: string; file: string }> }
}

const OVERLAY_DIR = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'overlay')
const DATA = JSON.parse(readFileSync(join(OVERLAY_DIR, 'discovery.json'), 'utf8')) as { running: string; cases: Case[] }

/** What stands at the overlay's path: the schema's three special shapes, else a folder of files. */
function overlayKind(o: Exclude<Overlay, null>): { kind: 'missing' } | { kind: 'file'; bytes: string } | { kind: 'link'; files: Files } | { kind: 'folder'; files: Files } {
  const v = o as Record<string, unknown>
  if (v.missing === true) return { kind: 'missing' }
  if (typeof v.isFile === 'string') return { kind: 'file', bytes: v.isFile }
  if (v.linkTo !== undefined) return { kind: 'link', files: v.linkTo as Files }
  return { kind: 'folder', files: o as Files }
}

function writeFiles(dir: string, files: Files): void {
  mkdirSync(dir, { recursive: true })
  for (const [rel, { text }] of Object.entries(files)) {
    const path = join(dir, ...rel.split('/'))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
}

interface World {
  root: string
  dirs: Record<From, string | null>
  /** The files each folder holds as the case gives them (a link's target's for a link). */
  files: Record<From, Files>
  /** An overlay the record says cannot be used: missing, not a folder, or not listable. */
  unusable: boolean
}

function makeWorld(c: Case): World {
  const root = tempRoot('overlay-discovery')
  const bundled = c.bundled === null ? null : join(root, 'bundled')
  if (bundled !== null) writeFiles(bundled, c.bundled as Files)
  let overlay: string | null = null
  let overlayFiles: Files = {}
  let unusable = false
  if (c.overlay !== null) {
    overlay = join(root, 'overlay')
    const o = overlayKind(c.overlay)
    if (o.kind === 'missing') unusable = true
    else if (o.kind === 'file') {
      writeFileSync(overlay, o.bytes)
      unusable = true
    } else if (o.kind === 'link') {
      const target = join(root, 'link-target')
      writeFiles(target, o.files)
      symlinkSync(target, overlay, process.platform === 'win32' ? 'junction' : 'dir')
      overlayFiles = o.files
    } else {
      writeFiles(overlay, o.files)
      overlayFiles = o.files
    }
  }
  const dirs: Record<From, string | null> = { bundled, overlay }
  for (const f of c.faults ?? []) {
    if (f.op !== 'readdir') throw new Error(`${c.id}: this harness does not place a fault of op "${f.op}"`)
    const m = /^<(bundled|overlay)>(\/.*)?$/.exec(f.path)
    const base = m ? dirs[m[1] as From] : null
    if (!m || base === null) throw new Error(`${c.id}: a fault path the harness cannot place: ${f.path}`)
    if (m[1] === 'overlay' && m[2] === undefined) unusable = true
  }
  return { root, dirs, files: { bundled: (c.bundled ?? {}) as Files, overlay: overlayFiles }, unusable }
}

/** The case's discovery, at its app version, with its faults armed for this call only. */
function discover(c: Case, w: World): ReturnType<typeof discoverModelManifests> {
  for (const f of c.faults ?? []) {
    const m = /^<(bundled|overlay)>(\/.*)?$/.exec(f.path) as RegExpExecArray
    const base = w.dirs[m[1] as From] as string
    fsFault.readdir.set(m[2] ? join(base, ...m[2].slice(1).split('/')) : base, { code: f.code, syscall: f.syscall })
  }
  setManifestAppVersion(c.running ?? DATA.running)
  try {
    return discoverModelManifests({ bundled: w.dirs.bundled, overlay: w.dirs.overlay })
  } finally {
    setManifestAppVersion('')
    fsFault.readdir.clear()
  }
}

/** Which folder an absolute source path lies in, and its `/`-separated path inside it. */
function placeOf(w: World, path: string): { from: From; file: string } {
  for (const from of ['bundled', 'overlay'] as const) {
    const dir = w.dirs[from]
    if (dir !== null && path.startsWith(dir + sep)) return { from, file: relative(dir, path).split(sep).join('/') }
  }
  return { from: 'outside' as From, file: path }
}

/** The folder and file an `errors` line names: the line starts with the file's absolute path and ': '. */
function errorPlace(w: World, line: string): { from: From; file: string } {
  for (const from of ['bundled', 'overlay'] as const) {
    const dir = w.dirs[from]
    if (dir === null) continue
    for (const file of Object.keys(w.files[from])) if (line.startsWith(`${join(dir, ...file.split('/'))}: `)) return { from, file }
  }
  return { from: 'outside' as From, file: line }
}

const byPlace = (a: { from?: string; file: string }, b: { from?: string; file: string }): number =>
  `${a.from ?? ''}/${a.file}` < `${b.from ?? ''}/${b.file}` ? -1 : `${a.from ?? ''}/${a.file}` > `${b.from ?? ''}/${b.file}` ? 1 : 0

describe('F-28 golden overlay discovery: the bundle first, the drive as an overlay (T8.1; fixtures/updates/overlay/discovery.json)', () => {
  it.each(DATA.cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const w = makeWorld(c)
    const res = discover(c, w)
    // `manifests` in the record's order: the bundle's, then the overlay's, each in walk order.
    expect(res.manifests.map((m) => ({ id: m.manifest.id, ...placeOf(w, m.sourceFile) }))).toEqual(c.expect.manifests)
    // `unsupported` and `errors` hold both folders' (no order stated: compared as sets).
    expect(res.unsupported.map((u) => ({ id: u.manifest.id, ...placeOf(w, u.sourceFile) })).sort(byPlace)).toEqual([...c.expect.unsupported].sort(byPlace))
    expect(res.errors.map((line) => errorPlace(w, line)).sort(byPlace)).toEqual([...c.expect.errors].sort(byPlace))
    // `shadowed`: overlay files, by id and file (their order is not stated: PROVENANCE.md, d15).
    expect(res.shadowed.map((s) => ({ id: s.id, file: placeOf(w, s.file).file })).sort(byPlace)).toEqual([...c.expect.shadowed].sort(byPlace))
    for (const s of res.shadowed) expect(placeOf(w, s.file).from, s.file).toBe('overlay')
    // Each listed entry is its own file's (d04's `then`: a shadowed user edit never lends the bundle's entry its name).
    for (const e of [...res.manifests, ...res.unsupported]) {
      const { from, file } = placeOf(w, e.sourceFile)
      const doc = parseYaml(w.files[from][file].text) as { display_name: string }
      expect(e.manifest.displayName, `${from}/${file}`).toBe(doc.display_name.trim())
    }
  })

  // The record (§6.2 "The overlay"): an overlay that cannot be used counts as none, "and one content-free line is
  // logged". Content-free (F-11's rule for app.log lines about the drive): no path, no folder or file name.
  // With `bundled` null the overlay is read alone, "as today" (the row "An id in both ..."): no such line, not asserted here.
  it.each(DATA.cases.filter((c) => c.bundled !== null).map((c) => [c.id, c] as const))(
    '%s: one content-free log line when the overlay cannot be used, none otherwise',
    (_id, c) => {
      const w = makeWorld(c)
      const calls: unknown[][] = []
      const spies = (['info', 'warn', 'error'] as const).map((level) =>
        vi.spyOn(log, level).mockImplementation((...args: unknown[]) => {
          calls.push([level, ...args])
        })
      )
      try {
        discover(c, w)
      } finally {
        for (const s of spies) s.mockRestore()
      }
      expect(calls.length, JSON.stringify(calls)).toBe(w.unusable ? 1 : 0)
      // No path: the scratch root's own name is in every path of the case; no file name of either folder.
      const said = JSON.stringify(calls)
      expect(said).not.toContain(basename(w.root))
      for (const file of [...Object.keys(w.files.overlay), ...Object.keys(w.files.bundled)]) expect(said).not.toContain(file.split('/').pop())
    }
  )
})

// CF-26 (record §6.2 "An id in both the bundle and the drive": "Inside each folder F-23 holds as built"; "one walk per
// folder keeps F-23's one-folder goldens true"). F-23's golden folders, read by the new reader as the bundle (no overlay)
// and as the overlay beside an empty bundle, give exactly the verdicts tests/fixtures/readers/f23-manifests/verdicts.json
// states; nothing is shadowed, since the other folder holds no id.
type F23Verdict = 'accepts' | 'lists' | 'drops' | 'ignores'
interface F23Data {
  appVersion: string
  appVersions: string[]
  single: { dir: string; files: Array<{ file: string; verdict: F23Verdict; at?: Record<string, F23Verdict> }> }
  scenarios: Array<{ dir: string; usable: Array<{ id: string; file: string }>; newer: Array<{ id: string; file: string }>; dropped: string[] }>
}

describe('F-23 golden manifests read through the F-28 reader, in either folder (CF-26, T8.1)', () => {
  const SET = join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'f23-manifests')
  const F23 = JSON.parse(readFileSync(join(SET, 'verdicts.json'), 'utf8')) as F23Data
  const filesOf = (dir: string, prefix = ''): string[] =>
    readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesOf(dir, `${prefix}${e.name}/`) : [`${prefix}${e.name}`]))
  const emptyFolder = (): string => tempRoot('overlay-f23-empty')
  /** The reader with `dir` in the named position and the other folder empty (bundle) or absent (overlay). */
  function readIn(position: From, dir: string, appVersion: string): ReturnType<typeof discoverModelManifests> {
    setManifestAppVersion(appVersion)
    try {
      return discoverModelManifests(position === 'bundled' ? { bundled: dir, overlay: null } : { bundled: emptyFolder(), overlay: dir })
    } finally {
      setManifestAppVersion('')
    }
  }
  function verdictsOf(dir: string, res: ReturnType<typeof discoverModelManifests>): Record<string, F23Verdict> {
    const full = (file: string): string => join(dir, ...file.split('/'))
    return Object.fromEntries(
      filesOf(dir).map((file): [string, F23Verdict] => {
        if (res.manifests.some((m) => m.sourceFile === full(file))) return [file, 'accepts']
        if (res.unsupported.some((u) => u.sourceFile === full(file))) return [file, 'lists']
        if (res.errors.some((e) => e.startsWith(`${full(file)}: `))) return [file, 'drops']
        return [file, 'ignores']
      })
    )
  }
  const positions: From[] = ['bundled', 'overlay']

  it.each(positions.flatMap((p) => F23.appVersions.map((v) => [p, JSON.stringify(v), v] as const)))('the single set as the %s folder, at app version %s', (position, _label, appVersion) => {
    const dir = join(SET, F23.single.dir)
    const res = readIn(position, dir, appVersion)
    expect(verdictsOf(dir, res)).toEqual(Object.fromEntries(F23.single.files.map((f) => [f.file, f.at?.[appVersion] ?? f.verdict])))
    expect(res.shadowed).toEqual([])
  })

  it.each(positions.flatMap((p) => F23.scenarios.map((s) => [s.dir, p, s] as const)))('scenario %s as the %s folder', (_dir, position, s) => {
    const dir = join(SET, 'scenarios', s.dir)
    const res = readIn(position, dir, F23.appVersion)
    const rel = (file: string): string => relative(dir, file).split(sep).join('/')
    expect(res.manifests.map((m) => ({ id: m.manifest.id, file: rel(m.sourceFile) }))).toEqual(s.usable)
    expect(res.unsupported.map((u) => ({ id: u.manifest.id, file: rel(u.sourceFile) }))).toEqual(s.newer)
    const verdicts = verdictsOf(dir, res)
    expect(Object.keys(verdicts).filter((file) => verdicts[file] === 'drops').sort()).toEqual([...s.dropped].sort())
    expect(res.shadowed).toEqual([])
  })
})
