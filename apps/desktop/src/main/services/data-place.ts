import { realpathSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { posix, win32 } from 'node:path'
import type { DataPlaceInfo } from '../../shared/types'
import { resolvePaths, type ResolvedPaths } from './workspace'
import { vaultPathsFrom } from './workspace-vault'

// Where this start's data lies, for the texts that name the place (#1146). `locateDriveRoot` decides the root; this
// module only says what follows from its answer, in four facts the gate and Settings word their sentences by:
//
// - the place itself: `computer` when no drive root was found and the data went to the app-data folder of the user's
//   account, `drive` for every other root. It picks the form of every text that has two (`shared/i18n`, `@computer`);
// - with the data on the computer: the folder the app was started from, and whether that is on another drive;
// - with a prepared drive: whether this computer's own app-data folder holds a workspace too.
//
// Read once per start, before anything is made on the computer. It writes nothing and opens no file. Each fact stands
// alone: one that cannot be read is left out ("not known"), and the sentence that needs it does not show. Nothing here
// throws, so no start fails because of it.
//
// Nothing here may hold the start up either, so it asks the disk about local folders only: the app's own folder and the
// app-data folder. The user's known folders (Documents and the like) are not asked for: a company network can keep them on
// a server that does not answer.

/** The questions this module asks the disk. Every one throws when it gets no answer. */
export interface DataPlaceHost {
  /** The real path: links, junctions and `subst` letters resolved. */
  realpath: (path: string) => string
  /** The device number of the file system `path` lies on (POSIX). */
  device: (path: string) => number
  /** Whether something exists at `path`. */
  exists: (path: string) => boolean
}

const nodeHost: DataPlaceHost = {
  realpath: (path) => realpathSync.native(path),
  device: (path) => statSync(path).dev,
  exists: (path) => {
    try {
      statSync(path)
      return true
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code
      if (code === 'ENOENT' || code === 'ENOTDIR') return false
      throw err
    }
  }
}

/** What the facts are read from. */
export interface DataPlaceInput {
  /** `process.platform`. */
  platform: NodeJS.Platform
  /** `process.env`: where the app file is (`PORTABLE_EXECUTABLE_DIR`; `APPIMAGE` with `APPDIR`), and `SystemRoot`. */
  env: Readonly<Record<string, string | undefined>>
  /** `app.getPath('exe')`. */
  exePath: string
  /** `app.getPath('userData')`: the root without a drive, and on a drive the folder this computer keeps anyway. */
  computerRoot: string
  /** `os.homedir()`. */
  home: string
  /** `os.tmpdir()`. */
  temp: string
  /** `locateDriveRoot`'s root: `undefined` when no drive root was found. */
  driveRoot: string | undefined
  /** The layout `resolvePaths` made of it. */
  paths: Pick<ResolvedPaths, 'rootPath' | 'isPreparedDrive'>
}

/** `read`'s answer, or `undefined` (not known) when it throws or has none. */
function known<T>(read: () => T | undefined): T | undefined {
  try {
    return read()
  } catch {
    return undefined
  }
}

/** The facts of a start. Never throws. */
export function dataPlaceFacts(input: DataPlaceInput, host: DataPlaceHost = nodeHost): DataPlaceInfo {
  if (input.driveRoot !== undefined) {
    const computerHoldsWorkspace = known(() => workspaceOnComputerToo(input, host))
    return { place: 'drive', ...(computerHoldsWorkspace === undefined ? {} : { computerHoldsWorkspace }) }
  }
  const startedFrom = known(() => appFileFolder(input))
  if (startedFrom === undefined) return { place: 'computer' }
  const startedFromOtherDrive = known(() => onAnotherDrive(input, startedFrom, host))
  return { place: 'computer', startedFrom, ...(startedFromOtherDrive === undefined ? {} : { startedFromOtherDrive }) }
}

/** The parts of Electron's `app` and of `process` the start hands over. */
export interface DataPlaceEnv {
  app: { getPath: (name: 'exe' | 'userData') => string }
  process: Pick<NodeJS.Process, 'platform' | 'env'>
}

/** The facts of this start, from `locateDriveRoot`'s root and `resolvePaths`' layout. Never throws. */
export function dataPlaceAtStart(
  { app, process }: DataPlaceEnv,
  driveRoot: string | undefined,
  paths: Pick<ResolvedPaths, 'rootPath' | 'isPreparedDrive'>
): DataPlaceInfo {
  try {
    return dataPlaceFacts({
      platform: process.platform,
      env: process.env,
      exePath: app.getPath('exe'),
      computerRoot: app.getPath('userData'),
      home: homedir(),
      temp: tmpdir(),
      driveRoot,
      paths
    })
  } catch {
    return { place: driveRoot === undefined ? 'computer' : 'drive' }
  }
}

/**
 * The folder that holds the app file, where the system tells it: the portable exe's own folder on Windows, the AppImage's
 * on Linux (`APPIMAGE` counts only while the program runs inside `APPDIR`, as in `locateDriveRoot`). Not known on a Mac,
 * where macOS may run the app from a place of its own, nor for an unpacked build.
 */
function appFileFolder({ platform, env, exePath }: DataPlaceInput): string | undefined {
  if (platform === 'win32') {
    const dir = env.PORTABLE_EXECUTABLE_DIR?.trim() ?? ''
    // The top of a drive named without its backslash (`E:`) would read as "the current folder of E:".
    if (/^[A-Za-z]:$/.test(dir)) return `${dir}\\`
    return win32.isAbsolute(dir) ? dir : undefined
  }
  if (platform !== 'linux') return undefined
  const image = env.APPIMAGE?.trim()
  const mount = env.APPDIR?.trim()
  if (!image || !mount || !posix.isAbsolute(image) || !exePath.startsWith(mount)) return undefined
  return posix.dirname(image)
}

/**
 * The real path of `folder`, or of the deepest folder above it that exists: at the very first start the app-data folder
 * may not be made yet. Throws when nothing above exists.
 */
function realPlace(paths: typeof win32 | typeof posix, folder: string, host: DataPlaceHost): string {
  for (let dir = folder; ; dir = paths.dirname(dir)) {
    try {
      return host.realpath(dir)
    } catch (err) {
      if ((err as NodeJS.ErrnoException | null)?.code !== 'ENOENT' || paths.dirname(dir) === dir) throw err
    }
  }
}

/**
 * Whether the app was started from another drive than the one that holds the data: true, false, or not known. True only
 * without a doubt, because "not on the drive you started HilbertRaum from" stands on it. A folder on the drive of the
 * user's account or of the system, or in the temp folder, is a doubt (someone opened the app inside an archive, or keeps
 * the app-data folder on another disk).
 *
 * Windows: the letters of the real paths are compared; a network share has none and is not known.
 *
 * Linux: another device number is not enough. A btrfs subvolume (`/opt`, `/srv`) and a partition of the same disk have
 * their own, and so has a network mount. So the folder must also lie where the desktops mount a drive that was plugged in:
 * `/media/` or `/run/media/`.
 */
function onAnotherDrive(input: DataPlaceInput, folder: string, host: DataPlaceHost): boolean | undefined {
  const real = host.realpath(folder)
  if (input.platform === 'win32') {
    const from = driveLetter(real)
    const own = driveLetter(realPlace(win32, input.computerRoot, host))
    if (from === undefined || own === undefined) return undefined
    if (from === own) return false
    const doubtful = [driveLetter(input.home), driveLetter(input.env.SystemRoot ?? '')]
    if (doubtful.includes(undefined) || doubtful.includes(from)) return undefined
    return isInTemp(real, input.temp) ? undefined : true
  }
  const from = host.device(real)
  if (from === host.device(realPlace(posix, input.computerRoot, host))) return false
  if (from === host.device(input.home) || from === host.device('/')) return undefined
  return real.startsWith('/media/') || real.startsWith('/run/media/') ? true : undefined
}

/** The letter of a drive-letter path, folded; `undefined` for a network share or anything else. */
function driveLetter(path: string): string | undefined {
  return /^([A-Za-z]):[\\/]/.exec(path)?.[1]?.toLowerCase()
}

/** Whether `path` is the Windows temp folder or lies in it (`win32.relative` compares without case). */
function isInTemp(path: string, temp: string): boolean {
  const relative = win32.relative(temp, path)
  return !relative.startsWith('..') && !win32.isAbsolute(relative)
}

/**
 * Whether this computer's app-data folder holds a workspace of its own beside a prepared drive's: one of the three files
 * a workspace shows itself by (its key file, its database, encrypted or not) exists there. They are looked for, never
 * opened. Not looked for on a Mac, where the way back to that workspace is another one and the gate has no words for it
 * yet, nor on a root that is no prepared drive, nor when the drive's root is that folder.
 */
function workspaceOnComputerToo(input: DataPlaceInput, host: DataPlaceHost): boolean | undefined {
  if (input.platform === 'darwin' || !input.paths.isPreparedDrive) return undefined
  const paths = input.platform === 'win32' ? win32 : posix
  if (host.realpath(input.paths.rootPath) === realPlace(paths, input.computerRoot, host)) return undefined
  const own = resolvePaths({ fallbackRoot: input.computerRoot })
  const { descriptorPath, encPath, dbPath } = vaultPathsFrom(own)
  return [descriptorPath, encPath, dbPath].some((path) => host.exists(path))
}
