// The app's synced-folder check (app-update T7.1 part A; docs/app-updates.md §5.4 "PR-7b's hand-off values", the row
// "The app's synced-folder check"; Δ-95 A1): whether the drive root R1 resolved lies in a folder that an online storage
// client keeps in sync. One pure function: it starts no program, writes nothing and reads only the two Dropbox
// `info.json` files through the reader it is handed. The import asks it right after the policy and before `updates/` is
// made, and "Restart and update" asks it in its order; "Continue the update" never does (an apply that meets a synced
// folder ends cleanly by the scripts' own test).
//
// What it checks. Windows: the root, after `path.resolve` and as its real path (each with one trailing `\`), at or below
// one of the folders named by the variables `OneDrive`, `OneDriveConsumer` and `OneDriveCommercial` (any letter case of
// the name) and by Dropbox's `personal.path` and `business.path` in `info.json` under `%APPDATA%\Dropbox\` and
// `%LOCALAPPDATA%\Dropbox\`, compared after an ASCII fold of A-Z; a variable counts only when its value is a drive-letter
// path (never a network path), a folder only when it is an absolute path, a file only when the reader hands back at most
// 65,536 bytes of a JSON object. macOS and Linux: the root's real path strictly below `<home>/Library/CloudStorage/` or
// `<home>/Library/Mobile Documents/`, `<home>` each home the caller hands in, as given and as its real path, compared
// after an ASCII fold on macOS and byte for byte on Linux; an empty or relative home tests nothing.
//
// What it misses (record §11.3, accepted): other cloud clients, a second OneDrive business account, synced SharePoint
// libraries, Google Drive's streamed drive, every Linux client, macOS's Desktop & Documents in iCloud, and on the folders'
// side a junction, a `subst` letter or a short (8.3) name: the variables' and `info.json`'s values are compared as
// written, never resolved. A variable or an `info.json` left behind by an unlinked client refuses a folder that is no
// longer synced (a false refusal: the way out is to move the HilbertRaum folder).

import { posix, win32 } from 'node:path'
import { readJsonObject } from './envelope'

/** The largest `info.json` the check reads (record: "a regular file of at most 65,536 bytes"). */
export const SYNC_INFO_MAX_BYTES = 65_536

/** What the check is handed: the system, the root, the environment, the user's homes and the two host calls. */
export interface SyncedFolderInput {
  /** `process.platform`: `win32` takes the Windows rule, every other system the macOS and Linux one. */
  readonly platform: NodeJS.Platform
  /** The drive root R1 resolved (`locateDriveRoot`). */
  readonly root: string
  /** The environment (`process.env`). */
  readonly env: Readonly<Record<string, string | undefined>>
  /** macOS and Linux: `os.homedir()` and `os.userInfo().homedir`, each as the host gave it (one that threw left out). */
  readonly home: readonly string[]
  /** A regular file's bytes, at most one byte past SYNC_INFO_MAX_BYTES, read by awaited calls; null when the name holds
   *  no regular file or a call failed. */
  readonly readFile: (path: string) => Promise<Uint8Array | null>
  /** `fs.realpathSync.native`, or null when it threw. */
  readonly realpath: (path: string) => string | null
}

const ONEDRIVE_VARIABLES = ['onedrive', 'onedriveconsumer', 'onedrivecommercial'] as const
const DROPBOX_VARIABLES = ['appdata', 'localappdata'] as const
const DROPBOX_KEYS = ['personal', 'business'] as const

/** A-Z to a-z, nothing else (the record's ASCII fold). */
const fold = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

/** A drive-letter path (`C:\…`, `C:/…`): never a network path, never a drive-relative one. */
const isDriveLetterPath = (value: string): boolean => /^[A-Za-z]:[\\/]/.test(value)

/** A Windows path after `path.resolve`, with one trailing `\`. */
function withSlash(path: string): string {
  const resolved = win32.resolve(path)
  return resolved.endsWith('\\') ? resolved : `${resolved}\\`
}

/** Every value of `env` whose name, folded, is `name` (Windows names hold any letter case). */
function valuesOf(env: SyncedFolderInput['env'], name: string): string[] {
  const values: string[] = []
  for (const key of Object.keys(env)) {
    if (fold(key) !== name) continue
    const value = env[key]
    if (typeof value === 'string') values.push(value)
  }
  return values
}

/** An own string property of a JSON object, or null. */
function ownString(object: Record<string, unknown>, key: string): string | null {
  const value = Object.hasOwn(object, key) ? object[key] : undefined
  return typeof value === 'string' ? value : null
}

/** Dropbox's two folders from one `info.json`: `personal.path` and `business.path`, each an own string. */
async function dropboxFolders(file: string, readFile: SyncedFolderInput['readFile']): Promise<string[]> {
  let bytes: Uint8Array | null
  try {
    bytes = await readFile(file)
  } catch {
    return []
  }
  if (bytes === null || bytes.length > SYNC_INFO_MAX_BYTES) return []
  const info = readJsonObject(bytes)
  if (info === null) return []
  const folders: string[] = []
  for (const key of DROPBOX_KEYS) {
    const account = Object.hasOwn(info, key) ? info[key] : undefined
    if (typeof account !== 'object' || account === null || Array.isArray(account)) continue
    const path = ownString(account as Record<string, unknown>, 'path')
    if (path !== null) folders.push(path)
  }
  return folders
}

async function windowsSynced(input: SyncedFolderInput): Promise<boolean> {
  const roots = [withSlash(input.root)]
  const real = input.realpath(input.root)
  if (real !== null) roots.push(withSlash(real))
  const folders: string[] = []
  for (const name of ONEDRIVE_VARIABLES) for (const value of valuesOf(input.env, name)) if (isDriveLetterPath(value)) folders.push(value)
  for (const name of DROPBOX_VARIABLES) {
    for (const value of valuesOf(input.env, name)) {
      if (!isDriveLetterPath(value)) continue
      folders.push(...(await dropboxFolders(win32.join(win32.resolve(value), 'Dropbox', 'info.json'), input.readFile)))
    }
  }
  const below = folders.filter((folder) => win32.isAbsolute(folder)).map((folder) => fold(withSlash(folder)))
  return roots.some((root) => below.some((folder) => fold(root).startsWith(folder)))
}

function posixSynced(input: SyncedFolderInput): boolean {
  const real = input.realpath(input.root)
  if (real === null) return false
  const same = input.platform === 'darwin' ? fold : (text: string): string => text
  const bases: string[] = []
  for (const home of input.home) {
    if (home === '' || !posix.isAbsolute(home)) continue
    bases.push(home)
    const homeReal = input.realpath(home)
    if (homeReal !== null) bases.push(homeReal)
  }
  const prefixes = bases.flatMap((base) => [`${posix.join(base, 'Library', 'CloudStorage')}/`, `${posix.join(base, 'Library', 'Mobile Documents')}/`])
  // Strictly below: the prefix ends with `/`, so a real path that starts with it names something inside the folder.
  return prefixes.some((prefix) => same(real).startsWith(same(prefix)))
}

/** Whether the drive root lies in a synced folder by the record's rule (above). Never throws. */
export async function isSyncedFolder(input: SyncedFolderInput): Promise<boolean> {
  try {
    return input.platform === 'win32' ? await windowsSynced(input) : posixSynced(input)
  } catch {
    return false
  }
}
