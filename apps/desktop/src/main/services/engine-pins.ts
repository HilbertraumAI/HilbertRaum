// App-update F-31 (docs/app-updates.md §6.6 "P8's engine-folder values", §6.5 "P8's engine values after an update";
// T8.5a): the engine pin folders a later version installs its engine into, beside release 1's `runtime/<family dir>/<os>/`.
//
// - The pin `<P>`: the family's `version` in the app's bundled `runtime-sources.yaml` (#842), trimmed, in one of F-24's two
//   tag shapes (`b` and 1 to 9 digits, or an optional `v` then dotted parts of 1 to 9 digits), at most 64 bytes.
// - The pin folder `runtime/<family dir>/<os>@<P>/` (its `cpu/` net inside), and its two work folders `<os>@<P>.download/`
//   (the archives) and `<os>@<P>.new/` (the stage). No other name is made under `runtime/<family dir>/`.
// - "Complete", the lookup every program resolver reads, pin-folder mode, the start's cleanup, every removal under
//   `runtime/<family dir>/` and the prune (the hook's step (5a), §6.9).
//
// Release 1's `<os>/` is never written, moved or removed here: only the four F-31 names of the running pin, and, by the
// prune alone, an older pin's folders.

import { existsSync, lstatSync, readFileSync, statSync, type Stats } from 'node:fs'
import { lstat, mkdir, readdir, rename, rm, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { validateRuntimeSources, type RuntimeFamily, type RuntimeOs, type RuntimeSources } from '../../shared/runtime-sources'
import {
  compareRuntimeVersions,
  engineFolderComplete,
  planInFolder,
  planRuntimeDownload,
  readRuntimeMarker,
  readRuntimeMarkerState,
  recordedFilePath,
  requiredInstallFiles,
  selectRuntimeBuild,
  sidecarBinaryName,
  SIDECAR_FAMILY_SPECS,
  RUNTIME_MARKER_FILE,
  type RuntimeDownloadPlan
} from './assets'
import { invalidateBinaryVerification } from './binary-verifier'
import { removeRetry, renameMayClear } from './fs-retry'
import { rootApps } from './updates/drive-release'
import type { KeptEnvelope, readKeptEnvelope } from './updates/kept-envelope'
import type { PostUpdateRun } from './updates/post-update'
import type { StagingContext, StagingFileSystem } from './updates/staging'
import { folderContainment } from './workspace-vault'

// ---- the pin (§6.6 "The pin")

/** F-24's two tag shapes as §2.4's `engines` row bounds them: a build counter, or a dotted release. */
const BUILD_TAG = /^b[0-9]{1,9}$/
const DOTTED_TAG = /^v?[0-9]{1,9}(?:\.[0-9]{1,9})*$/
const PIN_MAX_BYTES = 64

/** Whether `tag` has one of the two tag shapes, as written (never trimmed, never folded: `B12110` is no pin). */
export function hasPinShape(tag: string): boolean {
  return Buffer.byteLength(tag, 'utf8') <= PIN_MAX_BYTES && (BUILD_TAG.test(tag) || DOTTED_TAG.test(tag))
}

/** A yaml `version` (or a payload's `engines` value) as a pin: trimmed, and only in a tag shape; null otherwise. */
export function pinOf(version: unknown): string | null {
  if (typeof version !== 'string') return null
  const trimmed = version.trim()
  return hasPinShape(trimmed) ? trimmed : null
}

/** The family folders under `runtime/` (`drive-layout.md`); every main build's `extract_to` is `runtime/<dir>/<os>`. */
export const ENGINE_FAMILY_DIRS: Readonly<Record<RuntimeFamily, string>> = Object.freeze({
  llama_cpp: 'llama.cpp',
  whisper_cpp: 'whisper.cpp',
  kiwix_tools: 'kiwix-tools'
})

/** The engine's runtime folder name of a system (`win`, `mac`, `linux`): §6.6's `<os>`, not §5's system token. */
export function engineOsDir(platform: NodeJS.Platform = process.platform): RuntimeOs {
  if (platform === 'win32') return 'win'
  if (platform === 'darwin') return 'mac'
  return 'linux'
}

function hostArch(arch: string): string {
  return arch === 'arm64' ? 'arm64' : 'x64'
}

/** The parsed bundled yaml, kept per file only while the file's size and time stay (the app's own copy never changes). */
let yamlCache: { path: string; size: number; mtimeMs: number; families: Partial<Record<RuntimeFamily, RuntimeSources>> } | null = null

/** The families of the bundled yaml (`<bundled>/runtime-sources.yaml`), validated; empty when absent or invalid. */
function bundledFamilies(bundledDir: string): Partial<Record<RuntimeFamily, RuntimeSources>> {
  const path = join(bundledDir, 'runtime-sources.yaml')
  let info: Stats
  try {
    info = statSync(path)
  } catch {
    return {}
  }
  if (yamlCache && yamlCache.path === path && yamlCache.size === info.size && yamlCache.mtimeMs === info.mtimeMs) return yamlCache.families
  let families: Partial<Record<RuntimeFamily, RuntimeSources>> = {}
  try {
    const result = validateRuntimeSources(parseYaml(readFileSync(path, 'utf8')))
    families = result.ok ? (result.families ?? {}) : {}
  } catch {
    families = {}
  }
  yamlCache = { path, size: info.size, mtimeMs: info.mtimeMs, families }
  return families
}

/** The running version's pin of `family` (§6.6 "The pin"), or null (no bundle, no family, no tag shape). */
export function enginePin(bundledDir: string | null, family: RuntimeFamily): string | null {
  if (bundledDir === null) return null
  return pinOf(bundledFamilies(bundledDir)[family]?.version)
}

/** One family's builds for this host from the bundled yaml, planned into release 1's `<os>/` (as `availableEngines`). */
export interface HostFamilyPlans {
  readonly family: RuntimeFamily
  readonly version: string
  readonly main: RuntimeDownloadPlan
  /** The `cpu` net (llama.cpp on win and linux): its own build, landing in `<os>/cpu/`. */
  readonly net: RuntimeDownloadPlan | null
}

/** `family`'s builds for this host from the bundled yaml, or null when it has no build here. Reads no drive file. */
export function hostFamilyPlans(
  rootPath: string,
  bundledDir: string | null,
  family: RuntimeFamily,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): HostFamilyPlans | null {
  if (bundledDir === null) return null
  const sources = bundledFamilies(bundledDir)[family]
  const spec = SIDECAR_FAMILY_SPECS.find((s) => s.family === family)
  if (!sources || !spec) return null
  const sel = { os: engineOsDir(platform), arch: hostArch(arch) }
  const build = selectRuntimeBuild(sources, sel)
  if (!build) return null
  const files = { alsoRequired: spec.alsoRequired, declaredExecutables: sources.executables, neverInstalled: spec.neverInstalled }
  let main: RuntimeDownloadPlan
  try {
    main = planRuntimeDownload(rootPath, build, sources.version, spec.binaryBase, files)
  } catch {
    return null
  }
  const cpuBuild = build.backend === 'cpu' ? null : selectRuntimeBuild(sources, { ...sel, backend: 'cpu' })
  let net: RuntimeDownloadPlan | null = null
  if (cpuBuild && cpuBuild.extractTo !== build.extractTo) {
    try {
      net = planRuntimeDownload(rootPath, cpuBuild, sources.version, spec.binaryBase, files)
    } catch {
      net = null
    }
  }
  return { family, version: sources.version, main, net }
}

// ---- the process's bundle for the lookup (set once at the start, as `setManifestAppVersion`)

let lookupBundle: string | null = null

/**
 * The bundled manifests folder the program resolvers read the pins from (#842), set once by the composition root before
 * anything resolves an engine. Unset (a test, a tool): every resolver reads release 1's `<os>/` as built.
 */
export function setEnginePinBundle(bundledDir: string | null): void {
  lookupBundle = bundledDir
}

export function enginePinBundle(): string | null {
  return lookupBundle
}

// ---- the folders (§6.6 "The pin folder and its two work folders")

export interface EnginePinFolders {
  readonly family: RuntimeFamily
  readonly pin: string
  readonly os: RuntimeOs
  /** `runtime/<family dir>/`: the base of every real-folder test (§6.6 "Every removal"). */
  readonly familyDir: string
  /** Release 1's `runtime/<family dir>/<os>/`, never written here. */
  readonly release1: string
  /** `<os>@<P>/`. */
  readonly live: string
  /** `<os>@<P>.download/`. */
  readonly download: string
  /** `<os>@<P>.new/`. */
  readonly staging: string
}

export function enginePinFolders(rootPath: string, family: RuntimeFamily, pin: string, platform: NodeJS.Platform = process.platform): EnginePinFolders {
  const os = engineOsDir(platform)
  const familyDir = join(rootPath, 'runtime', ENGINE_FAMILY_DIRS[family])
  const live = join(familyDir, `${os}@${pin}`)
  return { family, pin, os, familyDir, release1: join(familyDir, os), live, download: `${live}.download`, staging: `${live}.new` }
}

// ---- the real-folder test (§6.6 "Every removal under `runtime/<family dir>/`")

/**
 * Whether `entry` is a real folder: `lstat` reads a folder and `folderContainment`, with `base` as its base, answers
 * `inside` (the system resolves it to its parent's resolution plus its own name). `unknown` is not real. A Windows
 * junction whose target is named by its volume reads as a folder to `lstat`; only the containment test tells it.
 */
export function realEngineFolder(base: string, entry: string): boolean {
  let info: Stats
  try {
    info = lstatSync(entry)
  } catch {
    return false
  }
  if (!info.isDirectory() || info.isSymbolicLink()) return false
  return folderContainment(base, entry) === 'inside'
}

// ---- "Complete" and the lookup (§6.6 "Complete", "The lookup")

/** The family's main plan moved into its pin folder. */
function planAtPin(plans: HostFamilyPlans, folders: EnginePinFolders): RuntimeDownloadPlan {
  return planInFolder(plans.main, folders.live)
}

/**
 * Whether the pin folder is complete, read now: a real folder; `engineFolderComplete` for the main plan moved into it (the
 * marker parses and every key of its own `binaries` map is a file inside, or with no map the plan's required files); and
 * the marker's `version`, trimmed, equal to `<P>` byte for byte. A marker that cannot be read now is not complete, and
 * nothing is kept.
 */
export function pinFolderComplete(folders: EnginePinFolders, plans: HostFamilyPlans): boolean {
  if (!realEngineFolder(folders.familyDir, folders.live)) return false
  const at = planAtPin(plans, folders)
  if (!engineFolderComplete(at)) return false
  const marker = readRuntimeMarker(folders.live)
  return marker !== null && marker.version.trim() === folders.pin
}

export interface EngineLookupOptions {
  readonly platform?: NodeJS.Platform
  readonly arch?: string
  /** The bundled manifests folder; default: the process's ({@link setEnginePinBundle}). */
  readonly bundledDir?: string | null
}

/** What the lookup chose for a family: the folder, and whether it is the pin folder. */
export interface EngineLookup {
  readonly dir: string
  readonly pinFolder: boolean
}

/**
 * The lookup (§6.6), read anew at every call: `runtime/<family dir>/<os>@<P>/` when it is complete, else release 1's
 * `runtime/<family dir>/<os>/` as built. Never throws.
 */
export function engineLookup(rootPath: string, family: RuntimeFamily, opts: EngineLookupOptions = {}): EngineLookup {
  const platform = opts.platform ?? process.platform
  const release1 = join(rootPath, 'runtime', ENGINE_FAMILY_DIRS[family], engineOsDir(platform))
  try {
    const bundledDir = opts.bundledDir === undefined ? lookupBundle : opts.bundledDir
    const pin = enginePin(bundledDir, family)
    if (pin === null) return { dir: release1, pinFolder: false }
    const folders = enginePinFolders(rootPath, family, pin, platform)
    // The common case first: nothing at the pin's name, so the lookup costs one lstat.
    try {
      lstatSync(folders.live)
    } catch {
      return { dir: release1, pinFolder: false }
    }
    const plans = hostFamilyPlans(rootPath, bundledDir, family, platform, opts.arch ?? process.arch)
    if (plans === null || !pinFolderComplete(folders, plans)) return { dir: release1, pinFolder: false }
    return { dir: folders.live, pinFolder: true }
  } catch {
    return { dir: release1, pinFolder: false }
  }
}

/**
 * The chat engine's processor-only net (§6.6 "The lookup"): `<os>@<P>/cpu/llama-server[.exe]` when the pin folder was
 * chosen and that file exists, else `<os>/cpu/llama-server[.exe]` when it exists, else null.
 */
export function cpuNetProgram(rootPath: string, opts: EngineLookupOptions = {}): string | null {
  const platform = opts.platform ?? process.platform
  const name = sidecarBinaryName('llama-server', engineOsDir(platform))
  const chosen = engineLookup(rootPath, 'llama_cpp', opts)
  if (chosen.pinFolder) {
    const net = join(chosen.dir, 'cpu', name)
    if (existsSync(net)) return net
  }
  const release1 = join(rootPath, 'runtime', ENGINE_FAMILY_DIRS.llama_cpp, engineOsDir(platform), 'cpu', name)
  return existsSync(release1) ? release1 : null
}

/**
 * The status's one addition (§6.6 "The lookup"): the pin folder's primary program when the entry at `<os>@<P>` is a real
 * folder that is not complete and holds a marker that is damaged, or that is at `<P>` with a recorded file gone (a copy
 * that was whole and is not any more). Null otherwise: an entry with no marker is a delete cut short and shows nothing;
 * a marker that cannot be read now shows nothing.
 */
export function damagedPinProgram(rootPath: string, family: RuntimeFamily, opts: EngineLookupOptions = {}): string | null {
  const platform = opts.platform ?? process.platform
  const bundledDir = opts.bundledDir === undefined ? lookupBundle : opts.bundledDir
  const pin = enginePin(bundledDir, family)
  if (pin === null) return null
  const plans = hostFamilyPlans(rootPath, bundledDir, family, platform, opts.arch ?? process.arch)
  if (plans === null) return null
  const folders = enginePinFolders(rootPath, family, pin, platform)
  if (!realEngineFolder(folders.familyDir, folders.live) || pinFolderComplete(folders, plans)) return null
  const at = planAtPin(plans, folders)
  const state = readRuntimeMarkerState(folders.live)
  if (state.kind === 'damaged') return at.binaryPath
  if (state.kind !== 'marker' || state.marker.version.trim() !== pin) return null
  const recorded = state.marker.binaries
  const gone = recorded
    ? Object.keys(recorded).some((key) => {
        const p = recordedFilePath(folders.live, key)
        if (p === null) return true
        try {
          return !statSync(p).isFile()
        } catch {
          return true
        }
      })
    : requiredInstallFiles(at).some((p) => !existsSync(p))
  return gone ? at.binaryPath : null
}

// ---- pin-folder mode (§6.6 "Pin-folder mode")

/**
 * T8.8 E15 (C31): the real-folder test of `updates/previous/` with "cannot be told" kept apart, as "Go back"'s own test
 * (`goBackTargetOf`) and the macOS cache prune read it: no entry (ENOENT, ENOTDIR) or an entry that is not a real folder
 * (a file, a link, a junction) is `none`; any other `lstat` error, or a containment test that proves nothing, is
 * `unknown`.
 */
function previousFolder(rootPath: string, previous: string): 'real' | 'none' | 'unknown' {
  let info: Stats
  try {
    info = lstatSync(previous)
  } catch (error) {
    return isMissing(error) ? 'none' : 'unknown'
  }
  if (!info.isDirectory() || info.isSymbolicLink()) return 'none'
  const containment = folderContainment(rootPath, previous)
  return containment === 'inside' ? 'real' : containment === 'unknown' ? 'unknown' : 'none'
}

/**
 * What `updates/previous/` holds: `app` when it is a real folder holding at least one app by the root globs (a `*.app`
 * folder counts), `none` when it is missing, not a real folder or holds no app, and `unknown` when it cannot be read now
 * (T8.8 E15).
 */
export function previousAppState(rootPath: string): 'app' | 'none' | 'unknown' {
  const previous = join(rootPath, 'updates', 'previous')
  const folder = previousFolder(rootPath, previous)
  if (folder !== 'real') return folder
  try {
    return rootApps(previous).length > 0 ? 'app' : 'none'
  } catch {
    return 'unknown'
  }
}

/** Pin-folder mode's first arm: `updates/previous/` holds an app, or cannot be read now and so counts as holding one
 *  (T8.8 E15, C31: fail closed, a version that may run on `<os>/` is never assumed away). */
export function previousHoldsApp(rootPath: string): boolean {
  return previousAppState(rootPath) !== 'none'
}

/** A job's mode for one family, read once per job: the pin folder's (with its folders), none (pin-folder mode, but the
 *  family has no pin, so no job installs it), or release 1's own install as built. */
export type EnginePinMode =
  | { readonly kind: 'pinFolder'; readonly folders: EnginePinFolders }
  | { readonly kind: 'noPin' }
  | { readonly kind: 'release1' }

/**
 * Pin-folder mode (§6.6): a job writes the pin folder when `updates/previous/` holds an app, or when any entry stands at
 * `runtime/<family dir>/<os>@<P>` (`lstat`, whatever it is); otherwise the job is release 1's own install.
 */
export function enginePinMode(rootPath: string, bundledDir: string | null, family: RuntimeFamily, platform: NodeJS.Platform = process.platform): EnginePinMode {
  const pin = enginePin(bundledDir, family)
  const previous = previousHoldsApp(rootPath)
  if (pin === null) return previous ? { kind: 'noPin' } : { kind: 'release1' }
  const folders = enginePinFolders(rootPath, family, pin, platform)
  if (previous) return { kind: 'pinFolder', folders }
  try {
    lstatSync(folders.live)
    return { kind: 'pinFolder', folders }
  } catch {
    return { kind: 'release1' }
  }
}

// ---- the file-system calls every removal, the cleanup, the install and the prune make (handed in for their rows)

export interface EnginePinFs {
  lstat(path: string): Promise<Stats>
  readdir(path: string): Promise<string[]>
  unlink(path: string): Promise<void>
  rmdir(path: string): Promise<void>
  /** `fs.promises.rm`, recursive: only ever on a real folder (the node one bounded as a whole, {@link removePinFolderTree}). */
  rmRecursive(path: string): Promise<void>
  /** One plain `mkdir`, never recursive. */
  mkdir(path: string): Promise<void>
  rename(from: string, to: string): Promise<void>
}

/** The codes Node's own `rm` tries again (a held file, a scanner's short hold, a folder not yet empty). */
const HELD_CODES: ReadonlySet<unknown> = new Set(['EBUSY', 'EMFILE', 'ENFILE', 'ENOTEMPTY', 'EPERM'])

/**
 * T8.8 E5: the recursive delete of a real folder, its retries bounded for the whole delete. Node's `rm` with
 * `removeRetry()`'s options retries at each folder level, so a file held two levels down waited that budget once per
 * level, multiplied (r1's probe: minutes to an hour on Windows). Here one `rm` without retries is tried again as a
 * whole, with `removeRetry()`'s count and its delay growing by one step a try as Node's own (100, 200, ... ms: 12 s in
 * all on Windows; no retry elsewhere), and only for a code Node itself retries. `rmOnce` and `wait` are the node ones in
 * the app; a row hands in its own to count the tries and the waits.
 */
export async function removePinFolderTree(
  path: string,
  rmOnce: (path: string) => Promise<void> = (p) => rm(p, { recursive: true, force: true }),
  retry: { readonly maxRetries: number; readonly retryDelay: number } = removeRetry(),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
): Promise<void> {
  for (let tried = 1; ; tried++) {
    try {
      await rmOnce(path)
      return
    } catch (error) {
      if (tried > retry.maxRetries || !HELD_CODES.has(codeOf(error))) throw error
      await wait(retry.retryDelay * tried)
    }
  }
}

export const NODE_ENGINE_PIN_FS: EnginePinFs = Object.freeze({
  lstat: (path: string) => lstat(path),
  readdir: (path: string) => readdir(path),
  unlink: (path: string) => unlink(path),
  rmdir: (path: string) => rmdir(path),
  rmRecursive: (path: string) => removePinFolderTree(path),
  mkdir: async (path: string) => {
    await mkdir(path)
  },
  rename: (from: string, to: string) => rename(from, to)
})

const codeOf = (error: unknown): unknown => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined)
const isMissing = (error: unknown): boolean => codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR'

/** `rename(from, to)` through `fs`, tried again while Windows reports a held handle (as `renameWithRetry`). */
export async function renamePinFolder(fs: EnginePinFs, from: string, to: string, platform: NodeJS.Platform = process.platform): Promise<void> {
  let waited = 0
  let wait = 50
  for (;;) {
    try {
      await fs.rename(from, to)
      return
    } catch (err) {
      if (!renameMayClear(err, platform) || waited + wait > 12_000) throw err
      await new Promise((r) => setTimeout(r, wait))
      waited += wait
      wait = Math.min(wait * 2, 1_000)
    }
  }
}

// ---- every removal under `runtime/<family dir>/` (§6.6)

/** How a removal ended: `removed`; `gone` (nothing there); `notReal` (left: the prune's non-folder); `failed`. */
export type PinRemoval = 'removed' | 'gone' | 'notReal' | 'failed'

/** The marker at `dir`'s name unlinked when a file (or link) stands there; a folder there goes with the recursive rm. */
async function unlinkMarker(fs: EnginePinFs, dir: string): Promise<void> {
  const marker = join(dir, RUNTIME_MARKER_FILE)
  let info: Stats
  try {
    info = await fs.lstat(marker)
  } catch (error) {
    if (isMissing(error)) return
    throw error
  }
  if (info.isDirectory() && !info.isSymbolicLink()) return
  await fs.unlink(marker)
}

/**
 * The removal row (§6.6 "Every removal under `runtime/<family dir>/`"), for F-31's folders only. A real folder (the test
 * above, `familyDir` its base) is removed marker first: its `.hilbertraum-runtime.json`, then `cpu/.hilbertraum-runtime.json`
 * only when `cpu` is itself a real folder (base: the entry), then the folder with `fs.promises.rm`, recursive. Anything
 * else (a link, a junction, a file) is removed by its own name alone and nothing through it, or, with `leaveNonFolder`
 * (the prune), left. Never throws.
 */
export async function removePinEntry(
  fs: EnginePinFs,
  familyDir: string,
  entry: string,
  options: { readonly leaveNonFolder?: boolean } = {}
): Promise<PinRemoval> {
  let info: Stats
  try {
    info = await fs.lstat(entry)
  } catch (error) {
    return isMissing(error) ? 'gone' : 'failed'
  }
  const real = info.isDirectory() && !info.isSymbolicLink() && folderContainment(familyDir, entry) === 'inside'
  if (!real) {
    if (options.leaveNonFolder === true) return 'notReal'
    try {
      await fs.unlink(entry)
      return 'removed'
    } catch (error) {
      if (isMissing(error)) return 'gone'
      if (!info.isDirectory() && !info.isSymbolicLink()) return 'failed'
    }
    try {
      await fs.rmdir(entry) // a junction or a folder link: the link itself, never its target
      return 'removed'
    } catch (error) {
      return isMissing(error) ? 'gone' : 'failed'
    }
  }
  try {
    await unlinkMarker(fs, entry)
    const cpu = join(entry, 'cpu')
    if (realEngineFolder(entry, cpu)) await unlinkMarker(fs, cpu)
    await fs.rmRecursive(entry)
    return 'removed'
  } catch {
    return 'failed'
  }
}

/** Every program of `family` in a copy at `dir` (and its `cpu/` net), by the bundled plans; for CF-35's invalidation. */
export function familyProgramsIn(plans: HostFamilyPlans, dir: string): string[] {
  const out = planInFolder(plans.main, dir).binaryPaths.slice()
  if (plans.net) out.push(...planInFolder(plans.net, join(dir, 'cpu')).binaryPaths)
  return out
}

/** CF-35: drop the binary verifier's cached verdicts for every program of the family under `dirs`. */
export function invalidateFamilyPrograms(plans: HostFamilyPlans | null, dirs: readonly string[]): void {
  if (plans === null) return
  for (const dir of dirs) for (const program of familyProgramsIn(plans, dir)) invalidateBinaryVerification(program)
}

// ---- `interrupted` (§6.5 "A cut-off install"): in memory for the process, no file

let interrupted = false

/** Whether the start's cleanup removed a cut-off stage in this process, and no engine job has started since. */
export function engineInstallInterrupted(): boolean {
  return interrupted
}

/** An engine job started: the cut-off install is no longer news. */
export function clearEngineInstallInterrupted(): void {
  interrupted = false
}

// ---- the start's cleanup (§6.6 "The start's cleanup")

/** The names in `familyDir`, or null when it cannot be listed. */
async function namesIn(fs: EnginePinFs, familyDir: string): Promise<string[] | null> {
  try {
    return await fs.readdir(familyDir)
  } catch {
    return null
  }
}

/**
 * The start's cleanup: for this system's `<os>` and each family with a pin, `<os>@<P>.new/` and `<os>@<P>.download/` of
 * the running version's own `<P>` are removed by the removal row, off the main thread. A name is acted on only when the
 * folder's listing holds it exactly (a name that folds equal to it is left, on every file system). `interrupted` is set
 * when it removed a `.new`, or a `.download` while the pin folder is not complete. Nothing else is touched. Never throws.
 */
export async function cleanUpEngineStages(input: {
  readonly rootPath: string
  readonly bundledDir: string | null
  readonly platform?: NodeJS.Platform
  readonly arch?: string
  readonly fs?: EnginePinFs
}): Promise<void> {
  const fs = input.fs ?? NODE_ENGINE_PIN_FS
  const platform = input.platform ?? process.platform
  for (const family of Object.keys(ENGINE_FAMILY_DIRS) as RuntimeFamily[]) {
    const pin = enginePin(input.bundledDir, family)
    if (pin === null) continue
    const folders = enginePinFolders(input.rootPath, family, pin, platform)
    const names = await namesIn(fs, folders.familyDir)
    if (names === null) continue
    const os = folders.os
    if (names.includes(`${os}@${pin}.new`) && (await removePinEntry(fs, folders.familyDir, folders.staging)) === 'removed') {
      interrupted = true
    }
    if (names.includes(`${os}@${pin}.download`) && (await removePinEntry(fs, folders.familyDir, folders.download)) === 'removed') {
      const plans = hostFamilyPlans(input.rootPath, input.bundledDir, family, platform, input.arch ?? process.arch)
      if (plans === null || !pinFolderComplete(folders, plans)) interrupted = true
    }
  }
}

let cleanupSettled: Promise<void> = Promise.resolve()

/** Start the cleanup (the composition root, beside `recoverEngineSwaps`); every engine job awaits it first. */
export function startEngineStageCleanup(input: Parameters<typeof cleanUpEngineStages>[0]): Promise<void> {
  cleanupSettled = cleanUpEngineStages(input).catch(() => undefined)
  return cleanupSettled
}

/** Resolves once the start's cleanup has ended (at once when none runs). */
export function engineStageCleanupSettled(): Promise<void> {
  return cleanupSettled
}

// ---- the prune (§6.6 "The prune"; the hook's step (5a), §6.9)

/** ASCII case folding, A–Z to a–z only (§6.6 "Names"). */
function asciiFold(name: string): string {
  return name.replace(/[A-Z]/g, (c) => c.toLowerCase())
}

/** An entry name the prune may remove: `<os>@<x>`, `<os>@<x>.new` or `<os>@<x>.download`, by an exact `<os>@` prefix. */
function prunableName(name: string, os: RuntimeOs): { readonly x: string; readonly kind: 'pin' | 'new' | 'download' } | null {
  const prefix = `${os}@`
  if (!name.startsWith(prefix)) return null
  const rest = name.slice(prefix.length)
  if (rest.endsWith('.new')) return { x: rest.slice(0, -'.new'.length), kind: 'new' }
  if (rest.endsWith('.download')) return { x: rest.slice(0, -'.download'.length), kind: 'download' }
  return { x: rest, kind: 'pin' }
}

/** What W, the version the apps in `updates/previous/` carry, says about the prune: no limit, its pins, or keep all pins. */
export type PreviousPins =
  | { readonly kind: 'none' }
  | { readonly kind: 'pins'; readonly engines: Readonly<Record<string, unknown>> }
  | { readonly kind: 'keepPinFolders' }

export interface EnginePruneInput {
  readonly rootPath: string
  readonly platform: NodeJS.Platform
  readonly arch?: string
  readonly bundledDir: string | null
  readonly runningVersion: string
  /** Whether an engine job runs now (the prune then does nothing). */
  readonly jobRuns: () => boolean
  /** W's pins: from `updates/applied/<W>.dsse.json`'s payload `engines`, read with `readKeptEnvelope`. */
  readonly previousPins: () => Promise<PreviousPins>
  readonly fs?: EnginePinFs
}

/**
 * The prune (§6.6): for this system's `<os>` only, when every app at the root carries the running version and no engine job
 * runs. It removes `<os>@<x>/`, `<os>@<x>.new/` or `<os>@<x>.download/` only when it is a real folder (else left and
 * counted in `failed`), `<x>` has a tag shape, F-24's relation of `<x>` to `<P>` is `older`, and `<x>` is not equal in
 * F-24's order to W's pin of the family; a pin folder `<os>@<x>/` only while W's pins are known (T8.0h S3: an older pin's
 * work folders go whatever W says). Release 1's `<os>/`, `updates/previous/` and every name that folds equal to a kept one
 * (`<os>`, `<os>@<P>`, `<os>@<W's pin>`) are never removed; only an exact name removes. Each removal drops the cached
 * verdicts of its programs (CF-35). Returns the counts, or null when it did not run. Never throws.
 */
export async function pruneEngineFolders(input: EnginePruneInput): Promise<{ removed: number; failed: number } | null> {
  const fs = input.fs ?? NODE_ENGINE_PIN_FS
  let apps
  try {
    apps = rootApps(input.rootPath)
  } catch {
    return null
  }
  if (!apps.every((app) => app.version === input.runningVersion)) return null
  if (input.jobRuns()) return null
  const previous = await input.previousPins()
  let removed = 0
  let failed = 0
  for (const family of Object.keys(ENGINE_FAMILY_DIRS) as RuntimeFamily[]) {
    const pin = enginePin(input.bundledDir, family)
    if (pin === null) continue
    const folders = enginePinFolders(input.rootPath, family, pin, input.platform)
    const os = folders.os
    const wPin = previous.kind === 'pins' && Object.hasOwn(previous.engines, family) ? pinOf(previous.engines[family]) : null
    const keepPinFolders = previous.kind === 'keepPinFolders' || (previous.kind === 'pins' && wPin === null)
    const kept = new Set([os, `${os}@${pin}`, ...(wPin !== null ? [`${os}@${wPin}`] : [])].map(asciiFold))
    const names = await namesIn(fs, folders.familyDir)
    if (names === null) continue
    const plans = hostFamilyPlans(input.rootPath, input.bundledDir, family, input.platform, input.arch ?? process.arch)
    for (const name of names) {
      if (kept.has(asciiFold(name))) continue
      const parsed = prunableName(name, os)
      if (parsed === null || !hasPinShape(parsed.x)) continue
      if (compareRuntimeVersions(parsed.x, pin) !== -1) continue
      if (wPin !== null && compareRuntimeVersions(parsed.x, wPin) === 0) continue
      if (parsed.kind === 'pin' && keepPinFolders) continue
      const entry = join(folders.familyDir, name)
      const result = await removePinEntry(fs, folders.familyDir, entry, { leaveNonFolder: true })
      if (result === 'removed') {
        removed += 1
        invalidateFamilyPrograms(plans, [entry])
      } else if (result === 'notReal' || result === 'failed') {
        failed += 1
      }
    }
  }
  return { removed, failed }
}

/**
 * W's pins for the prune (§6.6 "The prune"): none when `updates/previous/` holds no app; `keepPinFolders` when it cannot
 * be read now (T8.8 E15), when it holds
 * apps of more than one version (or one whose version is unknown), or W's envelope is missing or does not verify or names
 * another version; else its payload's `engines` (§2.4's reader rules: a value that cannot be read names nothing).
 */
export async function previousEnginePins(
  rootPath: string,
  readKept: (version: string) => Promise<KeptEnvelope>
): Promise<PreviousPins> {
  const previous = join(rootPath, 'updates', 'previous')
  // T8.8 E15 (C31): a folder that cannot be read now keeps every pin folder, as one whose apps cannot be listed does.
  const folder = previousFolder(rootPath, previous)
  if (folder === 'none') return { kind: 'none' }
  if (folder === 'unknown') return { kind: 'keepPinFolders' }
  let apps
  try {
    apps = rootApps(previous)
  } catch {
    return { kind: 'keepPinFolders' }
  }
  if (apps.length === 0) return { kind: 'none' }
  const versions = new Set(apps.map((app) => app.version))
  const [w] = [...versions]
  if (versions.size !== 1 || typeof w !== 'string') return { kind: 'keepPinFolders' }
  let kept: KeptEnvelope
  try {
    kept = await readKept(w)
  } catch {
    return { kind: 'keepPinFolders' }
  }
  if (kept === null || kept.version !== w) return { kind: 'keepPinFolders' }
  const engines = kept.engines
  if (engines === undefined || engines === null) return { kind: 'pins', engines: {} }
  return { kind: 'pins', engines }
}

// ---- whether an engine job runs (the prune's second condition)

let jobProbe: () => boolean = () => false

/** The engine IPC hands in its manager's "a job runs" test (`activeJob() !== null`); unset, no job runs. */
export function setEngineJobProbe(probe: () => boolean): void {
  jobProbe = probe
}

/** Whether an engine job runs in this process now. A probe that throws counts as running (the prune then waits). */
export function engineJobRuns(): boolean {
  try {
    return jobProbe()
  } catch {
    return true
  }
}

/**
 * The hook's step (5a) (§6.9; §6.6 "The prune"), as the composition root hands it in: the prune for the run's drive and
 * system, W's pins read from `updates/applied/<W>.dsse.json` with `readKeptEnvelope` (the service's keys and verdicts),
 * and one `engines-pruned removed=<n> failed=<n>` line only when it removed or left something. Nothing in it waits on the
 * user (brief-notes r2 n10). Never throws.
 */
export function enginePruneStep(input: {
  readonly bundledDir: string | null
  readonly fs?: EnginePinFs
  readonly stagingFs: StagingFileSystem
  /** kept-envelope.ts's `readKeptEnvelope` (handed in, so the program resolvers this module serves never load it). */
  readonly readKept: typeof readKeptEnvelope
  readonly jobRuns?: () => boolean
}): (run: PostUpdateRun) => Promise<void> {
  return async (run) => {
    const ctx: StagingContext = { root: run.root, platform: run.platform, fs: input.stagingFs }
    let counts: { removed: number; failed: number } | null
    try {
      counts = await pruneEngineFolders({
        rootPath: run.root,
        platform: run.platform,
        bundledDir: input.bundledDir,
        runningVersion: run.runningVersion,
        jobRuns: input.jobRuns ?? engineJobRuns,
        previousPins: () => previousEnginePins(run.root, (w) => input.readKept(ctx, run.updatesDir, w, run.keys, run.envelopes)),
        fs: input.fs
      })
    } catch {
      counts = null
    }
    if (counts === null || counts.removed + counts.failed === 0) return
    try {
      run.log('engines-pruned', [
        ['removed', String(counts.removed)],
        ['failed', String(counts.failed)]
      ])
    } catch {
      // the log is best-effort
    }
  }
}
