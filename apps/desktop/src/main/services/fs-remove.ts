import { chmodSync, lstatSync, readdirSync, rmdirSync, statSync, unlinkSync, type Stats } from 'node:fs'
import { sep } from 'node:path'

// #1112: the `fs.rmSync` the app runs is not the one the tests run. Since Node 23 it is C++ on top of
// `std::filesystem` (Node's src/node_file.cc), so the C++ standard library decides how Windows deletes a file.
// Node's own Windows build uses Microsoft's, whose `remove` asks for POSIX semantics: the name goes at once,
// even while another program (an antivirus or indexer scan) still holds the file. Electron builds Node with
// Chromium's libc++, whose `remove` uses the older call: the name stays "delete pending" until the last
// handle closes. Measured on Windows 11, Electron 43.8.10 and 43.10.1 against Node 24.23.0:
//   - a file held open: after `rmSync` its name is still listed, and a new file at that name, or a rename
//     onto it, fails with EPERM (the password change's shred-then-rename, #1027);
//   - a folder with a held file inside: `rmSync(…, { recursive: true })` fails (ENOTEMPTY; EPERM with
//     retries) and the folder stays;
//   - a read-only file: `rmSync` fails with EPERM.
// `unlinkSync` and `rmdirSync` go through libuv, which asks for POSIX semantics on both runtimes, and so does
// the async `rm` (Node's JavaScript rimraf); all three measured the same on both. So code that ships removes
// synchronously through `removeSync`, never `rmSync`: `tests/unit/fs-remove.test.ts` scans `src/` for it,
// and its real-Electron rows run this module under the local Electron binary (CI installs none). Record:
// docs/architecture.md "File removal under Electron's Node — design record (#1112)".

/** What `removeSync` accepts: `rmSync`'s two flags. No retries: no synchronous caller waits (the ones that do
 *  retry are async and use `rm` from `node:fs/promises`, with `removeRetry`). */
export interface RemoveOptions {
  /** An absent path is not an error (as `rm -f`). */
  force?: boolean
  /** A folder goes with everything in it. A link inside it (a Windows junction included) is removed as a link, never
   *  followed: when the system refuses to remove it, it stays, and so does all it leads to (#1141). Without it a folder
   *  at the path throws `ERR_FS_EISDIR` and stays. */
  recursive?: boolean
}

const isWindows = process.platform === 'win32'
/**
 * The codes after which a folder is listed and emptied: `rmdir` refused it for its contents. The same two sets as in
 * Node 24's rimraf.js. On Windows EPERM is not one of them (#1141): a folder with content answers ENOTEMPTY there, in
 * Node and in Electron, and EPERM is a refusal, such as an access rule's. What was refused may be a junction that
 * `lstat` reads as a plain folder (its target is named by its volume or its device), and to list it would be to empty
 * the folder behind it.
 */
const NOT_EMPTY_CODES: ReadonlySet<string> = new Set(isWindows ? ['ENOTEMPTY', 'EEXIST'] : ['ENOTEMPTY', 'EEXIST', 'EPERM'])
const SEPARATOR = Buffer.from(sep)

type FsPath = string | Buffer

const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code

/** `rmSync`'s refusal of a folder without `recursive`: the same code and message, so callers and the log see no change. */
function isDirectoryError(path: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`Path is a directory: rm returned EISDIR (is a directory) ${path}`), {
    code: 'ERR_FS_EISDIR',
    syscall: 'rm',
    path
  })
}

/**
 * `fs.rmSync(path, options)` with the semantics of Node's own build on every runtime (#1112): a file is removed with
 * `unlink` and a folder with `rmdir`, so the name is free at once even while another program holds the file. The
 * algorithm is Node 22's JavaScript `rmSync` (lib/internal/fs/rimraf.js, `rimrafSync`) without its retries: an absent
 * path throws ENOENT unless `force`, a folder throws `ERR_FS_EISDIR` unless `recursive`, a read-only file on Windows is
 * made writable and removed, and a link is removed as a link or, when that is refused, stays (#1141).
 */
export function removeSync(path: string, options: RemoveOptions = {}): void {
  let stats: Stats
  try {
    stats = lstatSync(path)
  } catch (err) {
    if (codeOf(err) === 'ENOENT' && options.force) return
    throw err
  }
  if (stats.isDirectory() && !options.recursive) throw isDirectoryError(path)
  removeEntry(path, stats)
}

function removeEntry(path: FsPath, known?: Stats): void {
  let stats = known
  if (stats === undefined) {
    try {
      stats = lstatSync(path)
    } catch (err) {
      if (codeOf(err) === 'ENOENT') {
        if (isWindows) removeUnseenLink(path)
        return
      }
      // Windows can answer EPERM on a stat; Node's rimraf makes the entry writable and goes on.
      if (isWindows && codeOf(err) === 'EPERM') return fixWindowsEperm(path, err)
      throw err
    }
  }
  try {
    if (stats.isDirectory()) removeFolder(path, null)
    else unlinkSync(path) // a file, or a link (lstat reports a junction as one), never what it points to
  } catch (err) {
    const code = codeOf(err)
    if (code === 'ENOENT') return
    // #1141: a link that was refused ends here, on every system. The steps below are for files and folders: `stat`
    // follows a link, and listing one lists the folder behind it.
    if (stats.isSymbolicLink()) throw err
    if (code === 'EPERM') {
      if (isWindows) return fixWindowsEperm(path, err)
      return removeFolder(path, err)
    }
    if (code !== 'EISDIR') throw err
    removeFolder(path, err)
  }
}

/**
 * A child its folder's listing has just named and `lstat` calls absent. Mostly another program removed it meanwhile. It
 * can also be a junction whose target is named by its volume or its device and is gone: `lstat` answers ENOENT for that
 * one, and the folder that holds it could never be removed (#1141). One plain `rmdir` takes such a junction, never
 * anything with content. Its refusal is not reported here: the `rmdir` of the folder above then answers, as before.
 */
function removeUnseenLink(path: FsPath): void {
  try {
    rmdirSync(path)
  } catch {
    /* gone, or it stays and the folder above says so */
  }
}

function removeFolder(path: FsPath, originalErr: unknown): void {
  try {
    rmdirSync(path)
    return
  } catch (err) {
    const code = codeOf(err)
    if (code === 'ENOENT') return
    if (code === 'ENOTDIR') throw originalErr ?? err
    if (code === undefined || !NOT_EMPTY_CODES.has(code)) throw originalErr ?? err
  }
  const folder = Buffer.isBuffer(path) ? path : Buffer.from(path)
  for (const child of readdirSync(folder, { encoding: 'buffer' })) {
    removeEntry(Buffer.concat([folder, SEPARATOR, child]))
  }
  try {
    rmdirSync(path)
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return
    throw err
  }
}

/** Windows' EPERM on a read-only entry: make it writable, then remove it (Node's rimraf `fixWinEPERMSync`). */
function fixWindowsEperm(path: FsPath, originalErr: unknown): void {
  try {
    chmodSync(path, 0o666)
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return
    throw originalErr
  }
  let stats: Stats | undefined
  try {
    stats = statSync(path, { throwIfNoEntry: false })
  } catch {
    throw originalErr
  }
  if (stats === undefined) return
  if (stats.isDirectory()) {
    removeFolder(path, originalErr)
    return
  }
  try {
    unlinkSync(path)
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return
    throw err
  }
}
