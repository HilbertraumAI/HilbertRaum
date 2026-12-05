import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { finished } from 'node:stream/promises'

/**
 * The `node_modules` layout that electron-builder 26 writes into `app.asar` (#548).
 *
 * electron-builder does not copy the lockfile layout. Its npm collector reads the production graph
 * from `npm list --omit dev` (one node per `name@version`, edges = `dependencies` +
 * `optionalDependencies`, children in npm's alphabetical order), re-hoists that graph with Yarn's
 * hoister, and copies every package to its hoisted destination. The `files:` negations are matched
 * against that destination, not the source path. So a package nested under a negated parent in the
 * lockfile moves to `node_modules/<name>` when only a dev package held that slot, and ships past the
 * parent's negation: master's `app.asar` carried `@antfu/install-pkg`'s `tinyexec` that way until
 * #536. `packedNodeModules` replays those steps on `package-lock.json` with electron-builder's own
 * hoister, so the gate sees what `npm run package` packs.
 *
 * The child order matters: the hoister breaks ties by it. `marked` was one until streamdown 2.6
 * dropped mermaid (#550): streamdown needed 17.x and mermaid 16.x, one dependent each; in npm's
 * order 17.x took the top slot and mermaid's copy stayed nested under the negated `mermaid/`, in
 * the reverse order 16.x would have shipped.
 *
 * Checked against a real Windows `app.asar` (`70eab0fe`, 2026-11-03): the model names its 224 package
 * directories exactly. Since #769 release.yml's build-win runs that check on every build it packages
 * (`packedArtifact` below); build-mac and build-linux name their `app.asar` only for the release guard's key row
 * (`asarFilesUnder` below), never for this model, which has met no macOS or Linux archive. Platform-specific optional
 * packages are all modelled (only the negated `@napi-rs/canvas-*` variants exist today, so every build host packs the
 * same layout).
 */

/** A `package-lock.json` v3 `packages` entry — the fields the packaging gates read. */
export interface LockPackage {
  name?: string
  version?: string
  license?: string
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
  dev?: boolean
}

export type LockPackages = Record<string, LockPackage>

/** Node's resolution over lockfile paths: the nearest `node_modules/<name>` above `fromPath`. */
function resolveLockPath(packages: LockPackages, fromPath: string, name: string): string | null {
  let p = fromPath
  for (;;) {
    const cand = (p ? p + '/' : '') + 'node_modules/' + name
    if (packages[cand]) return cand
    const i = p.lastIndexOf('/node_modules/')
    if (i === -1) {
      const root = 'node_modules/' + name
      return p !== '' && packages[root] ? root : null
    }
    p = p.slice(0, i)
  }
}

/** `node_modules/a/node_modules/@s/b` → `@s/b@1.2.3`: the identity electron-builder collects by. */
export function lockId(packages: LockPackages, lockPath: string): string {
  return `${lockPath.replace(/^.*node_modules\//, '')}@${packages[lockPath]?.version ?? 'unknown'}`
}

/** One package as electron-builder packs it: its directory inside `app.asar`, and `name@version`. */
export interface PackedPackage {
  dest: string
  id: string
}

// The hoister's input and output, as far as this model uses them
// (`app-builder-lib/out/node-module-collector/hoist.d.ts`).
interface HoisterTree {
  name: string
  identName: string
  reference: string
  dependencies: Set<HoisterTree>
  peerNames: Set<string>
}
interface HoisterResult {
  name: string
  references: Set<string>
  dependencies: Set<HoisterResult>
}

/** Resolve modules the way `npm run package` does: from the electron-builder this app installs. */
export function builderRequire(): NodeJS.Require {
  const appRequire = createRequire(join(__dirname, '..', '..', 'package.json'))
  const builder = createRequire(appRequire.resolve('electron-builder/package.json'))
  return createRequire(builder.resolve('app-builder-lib/package.json'))
}

/** A file of the installed app-builder-lib. Throws when it is gone: a moved file must fail the gate that reads it, not skip it. */
export function builderFile(...rel: string[]): string {
  return readFileSync(join(dirname(builderRequire().resolve('./package.json')), ...rel), 'utf8')
}

/** `@s/b@1.2.3` → name + version, as electron-builder's `parseNameVersion` splits it. */
function splitId(id: string): { name: string; version: string } {
  const at = id.startsWith('@') ? id.indexOf('@', id.indexOf('/') + 1) : id.indexOf('@')
  return at <= 0 ? { name: id, version: 'unknown' } : { name: id.slice(0, at), version: id.slice(at + 1) }
}

/** The packages electron-builder packs for the app at `appPath`, at their `app.asar` destinations. */
export function packedNodeModules(packages: LockPackages, appPath = 'apps/desktop'): PackedPackage[] {
  const { hoist } = builderRequire()('./out/node-module-collector/hoist') as {
    hoist: (tree: HoisterTree) => HoisterResult
  }
  // npm list orders every node's children with this collator (`@isaacs/string-locale-compare`).
  const npmOrder = new Intl.Collator('en').compare
  const byNpmOrder = (a: string, b: string): number => npmOrder(lockId(packages, a), lockId(packages, b))

  // 1. The production graph, keyed `name@version`; the first copy reached defines a node's edges.
  const graph = new Map<string, string[]>()
  const children = (lockPath: string): string[] => {
    const entry = packages[lockPath] ?? {}
    return Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })
      .map((name) => resolveLockPath(packages, lockPath, name))
      .filter((p): p is string => p !== null)
      .sort(byNpmOrder)
  }
  const visit = (lockPath: string): string => {
    const id = lockId(packages, lockPath)
    if (graph.has(id)) return id
    const edges: string[] = []
    graph.set(id, edges)
    for (const child of children(lockPath)) edges.push(visit(child))
    return id
  }
  const rootId = packages[appPath]?.name ?? appPath
  graph.set(rootId, children(appPath).map(visit))

  // 2. The hoister's tree: no self-edges (a package that lists itself), as electron-builder builds it.
  const nodes = new Map<string, HoisterTree>()
  const toTree = (id: string): HoisterTree => {
    const existing = nodes.get(id)
    if (existing) return existing
    const { name, version } = splitId(id)
    const node: HoisterTree = { name, identName: name, reference: version, dependencies: new Set(), peerNames: new Set() }
    nodes.set(id, node)
    for (const dep of graph.get(id) ?? []) {
      const child = toTree(dep)
      if (child !== node) node.dependencies.add(child)
    }
    return node
  }

  // 3. Destinations: a hoisted child of the root is `node_modules/<name>`, a nested one sits under
  //    its parent's destination; a cycle back to an ancestor is skipped, as in electron-builder.
  const packed: PackedPackage[] = []
  const walk = (deps: Set<HoisterResult>, prefix: string, ancestors: Set<HoisterResult>): void => {
    for (const d of deps) {
      if (ancestors.has(d)) continue
      const dest = `${prefix}node_modules/${d.name}`
      packed.push({ dest, id: `${d.name}@${[...d.references][0]}` })
      ancestors.add(d)
      walk(d.dependencies, `${dest}/`, ancestors)
      ancestors.delete(d)
    }
  }
  walk(hoist(toTree(rootId)).dependencies, '', new Set())
  return packed
}

/** An entry of an archive's header (`@electron/asar`'s `getRawHeader`): a folder, a link, or a file (packed or unpacked). */
type AsarHeaderEntry = { files: Record<string, AsarHeaderEntry>; unpacked?: boolean } | { link: string; unpacked?: boolean } | { size: number; unpacked?: boolean }

/** What `createPackageFromStreams` takes for one entry (`@electron/asar`'s `AsarStreamType`, the fields it reads). */
interface AsarStream {
  type: 'file' | 'link'
  path: string
  unpacked: boolean
  symlink?: string
  stat: { mode: number; size: number }
  streamGenerator: () => NodeJS.ReadableStream
}

interface AsarModule {
  listPackage: (archive: string, options: { isPack: boolean }) => string[]
  extractFile: (archive: string, filename: string) => Buffer
  getRawHeader: (archive: string) => { header: AsarHeaderEntry }
  createPackageFromStreams: (dest: string, streams: AsarStream[]) => Promise<NodeJS.WritableStream>
}

/** The package directories in a real `app.asar` (`node_modules/a`, `node_modules/a/node_modules/@s/b`). */
export function asarPackageDirs(asarPath: string): string[] {
  const { listPackage } = builderRequire()('@electron/asar') as AsarModule
  const chain = /^node_modules\/(?:@[^/]+\/)?[^/]+(?:\/node_modules\/(?:@[^/]+\/)?[^/]+)*$/
  return listPackage(asarPath, { isPack: false })
    .map((p) => p.replace(/\\/g, '/').replace(/^\//, ''))
    .filter((p) => p.endsWith('/package.json'))
    .map((p) => p.slice(0, -'/package.json'.length))
    .filter((dir) => chain.test(dir))
    .sort()
}

/** `name@version` of every package a real `app.asar` carries, read from each package's own package.json, sorted. */
export function asarPackageIds(asarPath: string): string[] {
  const { extractFile } = builderRequire()('@electron/asar') as AsarModule
  const ids = asarPackageDirs(asarPath).map((dir) => {
    // extractFile splits the name on the host's separator, so on Windows a `/` path is not found.
    const { name, version } = JSON.parse(extractFile(asarPath, join(...dir.split('/'), 'package.json')).toString('utf8')) as {
      name: string
      version: string
    }
    return `${name}@${version}`
  })
  return [...new Set(ids)].sort()
}

/**
 * The files under `dir` (`out/main`) of a real `app.asar`, read from its header: each with its path below `dir`,
 * `/`-separated, and its bytes, sorted by path (files only, no folders). Throws when `dir` is no folder in the archive,
 * and on a link or an unpacked file below it (an unpacked file lives in `app.asar.unpacked`, outside the archive and its
 * integrity hash), so a build that moved or unpacked its main bundle fails the row that reads it instead of passing on
 * other bytes. The release guard's packed row reads the main bundle through this (app-update W-3,
 * updates-bundle-check.test.ts).
 */
export function asarFilesUnder(asarPath: string, dir: string): Array<{ path: string; bytes: Buffer }> {
  const { getRawHeader, extractFile } = builderRequire()('@electron/asar') as AsarModule
  let node: AsarHeaderEntry | undefined = getRawHeader(asarPath).header
  for (const name of dir.split('/')) node = node !== undefined && 'files' in node && Object.hasOwn(node.files, name) ? node.files[name] : undefined
  if (node === undefined || !('files' in node)) throw new Error(`no folder ${dir} in ${asarPath}`)
  const found: Array<{ path: string; bytes: Buffer }> = []
  const walk = (folder: { files: Record<string, AsarHeaderEntry>; unpacked?: boolean }, prefix: string): void => {
    for (const [name, entry] of Object.entries(folder.files)) {
      const rel = prefix + name
      if ('link' in entry) throw new Error(`${dir}/${rel} is a link in ${asarPath}`)
      if (entry.unpacked === true) throw new Error(`${dir}/${rel} is unpacked (outside ${asarPath})`)
      if ('files' in entry) walk(entry, `${rel}/`)
      // extractFile splits the name on the host's separator, so on Windows a `/` path is not found.
      else found.push({ path: rel, bytes: extractFile(asarPath, join(...dir.split('/'), ...rel.split('/'))) })
    }
  }
  walk(node, '')
  return found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** One entry of a scratch `app.asar` for `writeAsar`: a file with its bytes (packed, or unpacked beside the archive), or a link. */
export type ScratchAsarEntry = { path: string; bytes: Uint8Array; unpacked?: boolean } | { path: string; link: string }

/**
 * Write a scratch `app.asar` at `dest` (a test temp folder) with the `@electron/asar` writer electron-builder packs with
 * (`createPackageFromStreams`, app-builder-lib's `out/asar/asarUtil.js`), entry paths `/`-separated. Resolves once the
 * archive is on disk.
 */
export async function writeAsar(dest: string, entries: readonly ScratchAsarEntry[]): Promise<void> {
  const { createPackageFromStreams } = builderRequire()('@electron/asar') as AsarModule
  const streams = entries.map((e): AsarStream => {
    const path = join(...e.path.split('/'))
    if ('link' in e) return { type: 'link', path, symlink: e.link, unpacked: false, stat: { mode: 0o644, size: 0 }, streamGenerator: () => Readable.from([]) }
    const bytes = Buffer.from(e.bytes)
    return { type: 'file', path, unpacked: e.unpacked ?? false, stat: { mode: 0o644, size: bytes.length }, streamGenerator: () => Readable.from([bytes]) }
  })
  await finished(await createPackageFromStreams(dest, streams))
}

/**
 * The variables that name a packaged build. release.yml's build-win sets all three for the real-archive rows
 * (packaging.test.ts reads its step); each of its three build legs also sets the asar alone for the release guard's packed
 * row (updates-bundle-check.test.ts, app-update W-3).
 */
export const PACKED_ENV = {
  asar: 'HILBERTRAUM_PACKED_ASAR',
  exe: 'HILBERTRAUM_PACKED_EXE',
  required: 'HILBERTRAUM_PACKED_REQUIRED'
} as const

/**
 * The packaged build the real-archive rows read (#548, #769): `HILBERTRAUM_PACKED_ASAR` names its `app.asar` and
 * `HILBERTRAUM_PACKED_EXE` its executable, each relative to apps/desktop. Unset, those rows skip. release.yml's build-win
 * also sets `HILBERTRAUM_PACKED_REQUIRED=1`, under which packaging.test.ts fails unless both name existing files, so a
 * build that moved cannot turn the rows into silent skips. The release guard's packed row needs no such switch: it runs
 * only where the asar is named, on all three build legs, and fails when the named file is missing.
 */
export function packedArtifact(): { asar?: string; exe?: string; required: boolean } {
  const at = (value: string | undefined): string | undefined =>
    value ? resolve(join(__dirname, '..', '..'), value) : undefined
  return {
    asar: at(process.env[PACKED_ENV.asar]),
    exe: at(process.env[PACKED_ENV.exe]),
    required: process.env[PACKED_ENV.required] === '1'
  }
}

/** Whether a packed path is set and exists: what the required guard asks of each. */
export const packedPathExists = (path: string | undefined): boolean => path !== undefined && existsSync(path)

/**
 * The fuse wire of a packaged executable, one `0`/`1` (or `r`, removed) per fuse, read with the `@electron/fuses` that
 * electron-builder flips them with: the format `scripts/verify-mac-build.sh` compares as `EXPECTED_WIRE`.
 */
export async function packedFuseWire(exePath: string): Promise<string> {
  const { getCurrentFuseWire } = builderRequire()('@electron/fuses') as {
    getCurrentFuseWire: (path: string) => Promise<Record<string, unknown>>
  }
  const wire = await getCurrentFuseWire(exePath)
  return Object.keys(wire)
    .filter((key) => /^\d+$/.test(key))
    .sort((a, b) => Number(a) - Number(b))
    .map((key) => String.fromCharCode(Number(wire[key])))
    .join('')
}
