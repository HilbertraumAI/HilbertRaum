// App-update T8.6 (W-31, #849, #887; docs/app-updates.md §6.9 "The macOS cache prune: where and when", "The macOS cache
// prune: which entries", "What it logs"; owner 2026-12-17, B1): step (5b) of the post-update hook. The hook calls it on
// macOS only (its run's system `darwin`, post-update.ts), at every start that meets the hook's trigger, after (5a) and
// before (6). The drive's `Start HilbertRaum.command` unpacks the app's zip into
// `<HOME>/Library/Caches/HilbertRaum/<zip name without .zip>/` on this Mac and starts it from there, one folder per
// version, so the folders of older versions (about 400 MB each) stay behind after an update. This step removes them in
// the app, after a confirmed start, and keeps the cache's contract (docs/drive-layout.md, #887): the cache is shared by
// every start and every version, and a `*.partial.<pid>` folder is never touched while its process runs. The start file
// itself is not edited (F-7 unchanged).
//
// Which entries of the cache folder it removes, each judged by `lstat` and never followed:
// (a) a real folder `HilbertRaum-<w>-mac-arm64.app` whose `<w>` is a valid version (parseSemver) below the running
//     version (F-4's order) and other than every version an app in `updates/previous/` carries by the root globs (the
//     "Go back" target keeps its cache), when no partial of its own name nested in it
//     (`<folder>/<folder name>.partial.<pid>`, the copy a start leaves when it loses the publish race) answers other than
//     ESRCH, and the real path of the running executable does not lie inside it. It is first renamed to
//     `<name>.partial.<this pid>` (one rename, never over an entry at that name), then removed under that name, so a
//     removal cut short leaves a dead partial, which rule (b) sweeps at a later start and that version's own start file
//     sweeps before it unpacks afresh;
// (b) a real folder `HilbertRaum-<w>-mac-arm64.app.partial.<pid>`, `<w>` as in (a), `<pid>` 1 to 10 digits not starting
//     with 0, when `process.kill(<pid>, 0)` throws ESRCH. Any other answer (EPERM, another user's process, included)
//     is a live process, whose partial is never touched, at the top or nested.
// Everything else stays: the running version's folder and partials (its own start file sweeps them), a newer
// version's, any other name (a name in other letter case included), a file, a link. A removal walks by `lstat`: a link
// inside a removed folder is unlinked by its name and what it names stays.
//
// No prune when HOME is unset, empty or relative, or the cache folder is not a real folder by `lstat`; nothing removed
// and no line in a start where `updates/previous/` stands but is not a real folder by `lstat` or cannot be listed (a
// missing one keeps no version). When the real path of the running executable or of the cache folder cannot be read,
// no (a) folder is removed in that start; (b) still runs. The paths are compared after an ASCII-insensitive fold, which
// can only keep more (macOS volumes are case-insensitive by default).
//
// One `cache-pruned caches=<n> partials=<n> kept=<n>` line, only when an entry was removed or kept: `caches` the (a)
// folders removed, `partials` the (b) partials removed, `kept` the (a) or (b) entries whose listing, rename or removal
// failed, each tried again at the next start. A partial the rules leave alone counts nowhere. What it checks and what it
// does not: names, kinds by `lstat`, the liveness of a pid and the executable's real path, as the record states; it is
// no defence against another program of this user that writes the cache folder while the step runs.

import { isAbsolute, join, sep } from 'node:path'
import { rootArtifactOf } from './drive-release'
import type { PostUpdateRun } from './post-update'
import type { StagingFileSystem, StagingStats } from './staging'
import { compareSemver, parseSemver, type Semver } from './version'

/** The cache folder under HOME, the parent of the start file's `CACHE` (`Start HilbertRaum.command:334`). */
const CACHE_FOLDER = ['Library', 'Caches', 'HilbertRaum'] as const
/** The drive's folder that holds the apps "Go back" returns to (record §6.10). */
const PREVIOUS_FOLDER = 'previous'
/** A version's cache folder: the zip's name without `.zip`. Byte for byte, as the start file's bash names it. */
const CACHE_NAME = /^HilbertRaum-(.*)-mac-arm64\.app$/s
/** An unpack in progress or left behind: the cache folder's name, `.partial.`, a pid of 1 to 10 digits not starting
 *  with 0. The greedy `<w>` takes the name up to the last `.partial.`, as the start file's `${p##*.partial.}` does. */
const PARTIAL_NAME = /^HilbertRaum-(.*)-mac-arm64\.app\.partial\.([1-9][0-9]{0,9})$/s
/** A partial's pid, as PARTIAL_NAME reads it. */
const PID = /^[1-9][0-9]{0,9}$/

/** What the composition root hands the step (update-service-deps.ts): this process's own parts, and node:fs. */
export interface MacCachePruneEnv {
  /** `process.env.HOME`, read at the step's run. */
  readonly home: () => string | undefined
  /** `process.execPath`: the running executable, whose real path no removed folder may hold. */
  readonly execPath: string
  /** `process.pid`: the name an (a) folder is renamed to carries it. */
  readonly pid: number
  /** `process.kill`, only ever with signal 0: a pid is gone only when it throws ESRCH. */
  readonly kill: (pid: number, signal: 0) => unknown
  readonly fs: Pick<StagingFileSystem, 'lstat' | 'readdir' | 'realpath' | 'rename' | 'rmdir' | 'unlink'>
}

/** What the step reads of the hook's run. */
export type MacCachePruneRun = Pick<PostUpdateRun, 'updatesDir' | 'runningVersion' | 'log'>

const codeOf = (error: unknown): unknown => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined)

/** A real folder by `lstat`: a folder, never a link. False for anything else and for a call that failed. */
async function realFolderAt(fs: MacCachePruneEnv['fs'], path: string): Promise<boolean> {
  let info: StagingStats
  try {
    info = await fs.lstat(path)
  } catch {
    return false
  }
  return info.isDirectory() && !info.isSymbolicLink()
}

/** The native real path, or null when it cannot be read. */
async function realPathOf(fs: MacCachePruneEnv['fs'], path: string): Promise<string | null> {
  try {
    return await fs.realpath(path)
  } catch {
    return null
  }
}

/**
 * The versions the apps in `updates/previous/` carry by the root globs (`rootArtifactOf`), whatever kind each entry is
 * (keeping more is safe): none when the folder is missing; null (no removal in this start) when it stands but is not
 * a real folder by `lstat`, or cannot be looked at or listed.
 */
async function previousVersions(fs: MacCachePruneEnv['fs'], updatesDir: string): Promise<Semver[] | null> {
  const dir = join(updatesDir, PREVIOUS_FOLDER)
  let info: StagingStats
  try {
    info = await fs.lstat(dir)
  } catch (error) {
    return codeOf(error) === 'ENOENT' ? [] : null
  }
  if (!info.isDirectory() || info.isSymbolicLink()) return null
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch {
    return null
  }
  const versions: Semver[] = []
  for (const name of names) {
    const parsed = parseSemver(rootArtifactOf(name, 'file')?.version)
    if (parsed !== null) versions.push(parsed)
  }
  return versions
}

/** Removes what stands at `path`, never through a link: a real folder by `lstat` emptied and removed, anything else
 *  (a link included) unlinked by its name. Throws on the first call that fails. */
async function removeTree(fs: MacCachePruneEnv['fs'], path: string): Promise<void> {
  const info = await fs.lstat(path)
  if (info.isDirectory() && !info.isSymbolicLink()) {
    for (const name of await fs.readdir(path)) await removeTree(fs, join(path, name))
    await fs.rmdir(path)
    return
  }
  await fs.unlink(path)
}

/** The step (5b) the composition root hands the post-update hook. Never throws: a call that fails counts as kept, or
 *  ends the step with nothing removed where the record says so. */
export function createMacCachePrune(env: MacCachePruneEnv): (run: MacCachePruneRun) => Promise<void> {
  /** `process.kill(pid, 0)`: gone only when it throws ESRCH. */
  const gone = (pid: number): boolean => {
    try {
      env.kill(pid, 0)
      return false
    } catch (error) {
      return codeOf(error) === 'ESRCH'
    }
  }

  return async (run) => {
    const home = env.home()
    if (typeof home !== 'string' || !isAbsolute(home)) return // unset, empty (no absolute path) or relative
    const cacheDir = join(home, ...CACHE_FOLDER)
    if (!(await realFolderAt(env.fs, cacheDir))) return
    const running = parseSemver(run.runningVersion)
    if (running === null) return
    const previous = await previousVersions(env.fs, run.updatesDir)
    if (previous === null) return
    let names: string[]
    try {
      names = await env.fs.readdir(cacheDir)
    } catch {
      return
    }

    /** `<w>` of (a) and (b): a valid version below the running one, and no version an app in `previous/` carries. */
    const older = (w: string): boolean => {
      const version = parseSemver(w)
      return version !== null && compareSemver(version, running) < 0 && !previous.some((p) => compareSemver(version, p) === 0)
    }

    // The real paths (a) needs, read once: with either unread no (a) folder is removed in this start.
    const fold = (path: string): string => path.replace(/[A-Z]/g, (c) => c.toLowerCase())
    const realExec = await realPathOf(env.fs, env.execPath)
    const realCache = await realPathOf(env.fs, cacheDir)
    const holdsExec = (name: string): boolean => {
      if (realExec === null || realCache === null) return true
      const folder = fold(join(realCache, name))
      const exec = fold(realExec)
      return exec === folder || exec.startsWith(folder.endsWith(sep) ? folder : `${folder}${sep}`)
    }

    /** Whether an entry of any kind named `<name>.partial.<pid>` in the (a) folder at `path` has a pid that is not gone.
     *  A listing that fails throws (the folder counts as kept). */
    const liveNested = async (path: string, name: string): Promise<boolean> => {
      const prefix = `${name}.partial.`
      for (const inner of await env.fs.readdir(path)) {
        const pid = inner.startsWith(prefix) ? inner.slice(prefix.length) : ''
        if (PID.test(pid) && !gone(Number(pid))) return true
      }
      return false
    }

    let caches = 0
    let partials = 0
    let kept = 0
    for (const name of names) {
      const path = join(cacheDir, name)
      const partial = PARTIAL_NAME.exec(name)
      if (partial !== null) {
        // (b)
        if (!older(partial[1]!) || !(await realFolderAt(env.fs, path)) || !gone(Number(partial[2]))) continue
        try {
          await removeTree(env.fs, path)
          partials += 1
        } catch {
          kept += 1
        }
        continue
      }
      const cache = CACHE_NAME.exec(name)
      if (cache === null || !older(cache[1]!) || !(await realFolderAt(env.fs, path)) || holdsExec(name)) continue
      // (a)
      const renamed = `${path}.partial.${env.pid}`
      try {
        if (await liveNested(path, name)) continue
        try {
          await env.fs.lstat(renamed)
          kept += 1 // an entry stands at that name: never renamed over
          continue
        } catch (error) {
          if (codeOf(error) !== 'ENOENT') throw error
        }
        await env.fs.rename(path, renamed)
        await removeTree(env.fs, renamed)
        caches += 1
      } catch {
        kept += 1
      }
    }
    if (caches + partials + kept === 0) return
    run.log('cache-pruned', [
      ['caches', String(caches)],
      ['partials', String(partials)],
      ['kept', String(kept)]
    ])
  }
}
