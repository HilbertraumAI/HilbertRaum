import { mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { DriveStatus } from '../../shared/types'
import { freeBytes } from './disk-space'
import { removeSync } from './fs-remove'
import { driveAppVersion, readDriveRelease } from './updates/drive-release'
import { IMAGES_DIR_NAME } from './workspace-vault'

// Workspace / drive manager (spec §7.2 drive detector + §7.9 workspace manager).
// Resolves where models + the workspace live, supporting three layouts:
//   1. Prepared external drive (a `config/drive.json` marker at the root)
//   2. Explicit override via the HILBERTRAUM_DRIVE_ROOT environment variable
//   3. App-data fallback (normal install / dev)
// Detection order in main (`locateDriveRoot`): HILBERTRAUM_DRIVE_ROOT (the launchers) → walk-up
// from the app's real location (`findPreparedDriveRoot` from the portable exe's folder, the
// AppImage's file or the executable — a buyer who starts the app directly, bypassing the
// launcher, must still land on the DRIVE workspace, not a silent fresh app-data one) →
// app-data fallback.

/** Where the running app really is, for {@link locateDriveRoot}. */
export interface AppLocation {
  /** `HILBERTRAUM_DRIVE_ROOT` (the launchers set it to the drive). */
  envOverride?: string
  /** `PORTABLE_EXECUTABLE_DIR`: the Windows portable exe extracts itself to a temp dir and names its real folder here. */
  portableExeDir?: string
  /** `APPIMAGE`: a Linux AppImage runs from a FUSE mount under /tmp and names the real .AppImage file here. */
  appImagePath?: string
  /** `APPDIR`: that FUSE mount. `APPIMAGE` counts only while the executable sits inside it: every child of
   *  ANY AppImage inherits both, so a value leaked from another app's AppImage must not pick the drive. */
  appImageDir?: string
  /** `app.getPath('exe')`: an unpacked macOS .app or Linux build run in place. */
  exePath: string
}

/**
 * The workspace root to hand `resolvePaths`. The `HILBERTRAUM_DRIVE_ROOT` override wins when it names a
 * path; an EMPTY or blank one counts as unset (#858). `VAR= ./app` from a shell used to keep `''`, which
 * `resolvePaths` trims away, so the app fell back to app-data although it ran from a prepared drive.
 * Without an override, the drive is found by walking up from where the app really is (see
 * {@link AppLocation}; #858: an AppImage's executable sits in its FUSE mount, so only `$APPIMAGE` reaches
 * the drive). Not found → `undefined` (app-data). `fromOverride` says which source won, for the startup log.
 */
export function locateDriveRoot(loc: AppLocation): { root: string | undefined; fromOverride: boolean } {
  const override = loc.envOverride?.trim()
  if (override) return { root: override, fromOverride: true }
  const appImage = loc.appImagePath?.trim()
  const appDir = loc.appImageDir?.trim()
  const ownAppImage = appImage && appDir && loc.exePath.startsWith(appDir) ? appImage : undefined
  const detected =
    findPreparedDriveRoot(loc.portableExeDir) ??
    findPreparedDriveRoot(ownAppImage ? dirname(ownAppImage) : undefined) ??
    findPreparedDriveRoot(dirname(loc.exePath))
  return { root: detected ?? undefined, fromOverride: false }
}

/** The facts {@link isMacCacheCopy} decides on, read once per start in `initBackend`. */
export interface MacCacheCopyFacts {
  /** `process.platform`. */
  platform: NodeJS.Platform
  /** {@link locateDriveRoot}'s `root`: `undefined` when no drive root was found. */
  driveRoot: string | undefined
  /** `app.getPath('exe')`. */
  exePath: string
  /** `os.homedir()`. */
  home: string
}

/**
 * "Started from the macOS cache without a drive root" (docs/app-updates.md §3.6, "The macOS notice's
 * values", the fact; F-21, W-58): a Mac start with no drive root whose executable sits under
 * `<home>/Library/Caches/HilbertRaum/`, the start file's one cache folder (`Start HilbertRaum.command`'s
 * `CACHE="$HOME/Library/Caches/HilbertRaum/..."` line; a test ties the two). One trailing `/` of `home`
 * is dropped; the rest is compared byte for byte: no case fold, no link resolved, plain string joins
 * (never `node:path`, so the answer is the same on every OS). An empty `home`, or one of slashes only,
 * answers false: the prefix would then be the root's own Library folder. False is the safe side: the
 * start goes on as on any root that is no prepared drive.
 */
export function isMacCacheCopy({ platform, driveRoot, exePath, home }: MacCacheCopyFacts): boolean {
  if (platform !== 'darwin' || driveRoot !== undefined) return false
  if (/^\/*$/.test(home)) return false
  const base = home.endsWith('/') ? home.slice(0, -1) : home
  return exePath.startsWith(`${base}/Library/Caches/HilbertRaum/`)
}

/**
 * Walk up from `startDir` looking for the prepared-drive marker (`config/drive.json`).
 * Returns the drive root, or null. Used when the app is launched WITHOUT the launcher:
 * the Windows portable exe exposes its real location via PORTABLE_EXECUTABLE_DIR (the
 * exe itself extracts to a temp dir), a Linux AppImage via APPIMAGE (it runs from a FUSE
 * mount), and an unpacked macOS .app or Linux build is found by walking up from the
 * executable (a .app that Gatekeeper translocates runs from elsewhere and is not found:
 * the drive's launcher covers that). At most `maxLevels` folders up. Only a marker hit counts — an exe sitting in
 * Downloads must NOT turn Downloads into a workspace root.
 */
export function findPreparedDriveRoot(startDir: string | undefined, maxLevels = 6): string | null {
  let dir = startDir?.trim()
  if (!dir) return null
  for (let i = 0; i < maxLevels; i++) {
    if (existsSync(join(dir, 'config', 'drive.json'))) return dir
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

export interface ResolvedPaths {
  rootPath: string
  workspacePath: string
  modelsPath: string
  logsPath: string
  configPath: string
  dbPath: string
  isPreparedDrive: boolean
}

export interface ResolveOptions {
  /** The root `locateDriveRoot` picked: the HILBERTRAUM_DRIVE_ROOT override or the detected drive. */
  envRoot?: string
  /** Fallback root (e.g. Electron app.getPath('userData')). */
  fallbackRoot: string
}

/** Pure path resolution — no side effects, so it is easy to unit-test. */
export function resolvePaths(opts: ResolveOptions): ResolvedPaths {
  const envRoot = opts.envRoot?.trim()
  let rootPath: string
  let isPreparedDrive = false

  if (envRoot) {
    rootPath = envRoot
    isPreparedDrive = existsSync(join(envRoot, 'config', 'drive.json'))
  } else {
    rootPath = opts.fallbackRoot
    isPreparedDrive = false
  }

  return {
    rootPath,
    workspacePath: join(rootPath, 'workspace'),
    modelsPath: join(rootPath, 'models'),
    logsPath: join(rootPath, 'logs'),
    configPath: join(rootPath, 'config'),
    dbPath: join(rootPath, 'workspace', 'hilbertraum.sqlite'),
    isPreparedDrive
  }
}

/** Create the required directory layout. Idempotent. */
export function ensureWorkspaceDirs(paths: ResolvedPaths): void {
  for (const dir of [paths.workspacePath, paths.modelsPath, paths.logsPath, paths.configPath]) {
    createFolder(dir)
  }
}

/**
 * `mkdir -p` that reports the folder's own error (#1024 review M-1). Node's recursive mkdir passes on only EACCES,
 * ENOSPC, ENOTDIR and EPERM as they are; any other refusal of a missing folder (EROFS from a write-protected card or a
 * read-only mount, EIO, EINVAL) it replaces with the ENOENT of the `stat` it makes next. The start-failure card words
 * that as "something else" with "ENOENT", so a lock-switched card did not read as one. So the missing folders are made
 * again one plain mkdir at a time, from the highest one, right under the deepest folder that exists (CR-3: the drive
 * root and its parent may both be missing), down to `dir`: the first that fails reports its own error (final round: a
 * second recursive mkdir from there masked a deeper refusal again). When nothing above exists (a drive that is gone),
 * the ENOENT is the real answer. A folder made meanwhile (a second start) is fine.
 */
function createFolder(dir: string): void {
  try {
    mkdirSync(dir, { recursive: true })
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code !== 'ENOENT') throw err
    const missing = missingFolders(dir)
    if (missing === null) throw err
    for (const folder of missing) {
      try {
        mkdirSync(folder)
      } catch (real) {
        if (!isFolder(folder)) throw real
      }
    }
  }
}

/** The missing folders on `dir`'s path, from the highest one, right under the deepest folder that exists, down to `dir`
 *  itself; null when no folder above `dir` exists. A dangling link counts as missing (`existsSync` follows it). */
function missingFolders(dir: string): string[] | null {
  const missing = [dir]
  let parent = dirname(dir)
  while (parent !== missing[0]) {
    if (existsSync(parent)) return missing
    missing.unshift(parent)
    parent = dirname(parent)
  }
  return null
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function isWritable(dir: string): boolean {
  const probe = join(dir, `.write-test-${process.pid}`)
  try {
    writeFileSync(probe, 'ok')
    removeSync(probe)
    return true
  } catch {
    return false
  }
}

/**
 * On-disk footprint of `workspace/images/` — the saved image-analysis history (#122). The dir
 * is flat (one stored file per session) and its `.enc` sidecars stat fine while locked, so this
 * is a cheap sum of file sizes. `0` when the dir doesn't exist yet; `null` only when unreadable.
 */
async function imagesFootprintBytes(workspacePath: string): Promise<number | null> {
  const dir = join(workspacePath, IMAGES_DIR_NAME)
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    let total = 0
    for (const e of entries) {
      if (!e.isFile()) continue
      total += (await stat(join(dir, e.name))).size
    }
    return total
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === 'ENOENT' ? 0 : null
  }
}

/** Build the DriveStatus shown in the UI (spec §7.2). */
export async function buildDriveStatus(paths: ResolvedPaths): Promise<DriveStatus> {
  return {
    rootPath: paths.rootPath,
    workspacePath: paths.workspacePath,
    modelsPath: paths.modelsPath,
    logsPath: paths.logsPath,
    isPreparedDrive: paths.isPreparedDrive,
    writable: isWritable(paths.workspacePath),
    freeBytes: await freeBytes(paths.rootPath),
    imagesBytes: await imagesFootprintBytes(paths.workspacePath),
    // W-16: the version the drive's builder recorded, read at every call (no cache), so a record a builder rewrote
    // shows at the next look. Only a prepared drive has one: a standalone install's root is the app-data folder.
    driveAppVersion: paths.isPreparedDrive ? driveAppVersion(readDriveRelease(paths.rootPath)) : null,
    platform: process.platform,
    arch: process.arch
  }
}
