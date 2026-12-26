// App-update T7.1 part A2: the hand-off from the lock on (docs/app-updates.md §5.4 "Who hands off", "`applying/` write
// order", "`finish-<n>` cap" (c), "Windows spawn", "`cwd` (both systems)", "Environment", "macOS and Linux spawn",
// "Failed spawn, classes", "After a failed spawn", "Start acknowledgement", "End of the app", "Continue the update";
// "PR-7b's hand-off values": "The `helper-blocked` notice after the teardown", "The hand-off's `update.log` events";
// §5.3 "`handoff.txt`"). Once the quit's lock answered `clean`, the service hands this module what a redeemed `confirm`
// armed: it writes `updates/applying/`, starts this system's apply script detached, waits for the script's `started`,
// and shows main's helper-blocked box when the script did not start. It never throws and never exits the app: the
// quit's lifecycle (shutdown.ts) exits once it resolves. Kept apart from handoff.ts, which holds the checks before the
// lock (that file would pass about 2,000 lines with this half in it).

import { spawn as nodeSpawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { join, posix, win32 } from 'node:path'
import type { ImportIoCause } from '../../../shared/updates/import-types'
import { APPLYING_FOLDER, HANDOFF_FILE, KEY_FILE_MAX_BYTES, REHASH_SLICE_BYTES, handoffFactsOf, validStagedJson, type StagedEntry, type VerifiedScript } from './handoff'
import { appendFailedHandoffLine, readCheckedFile, readWindow, type LastResultFileHandle, type ThisComputer } from './last-result'
import { STAGED_JSON_MAX_BYTES, UPDATES_FOLDER, testRealFolder, type StagingContext } from './staging'
import type { UpdateLogEvent, UpdateLogField } from './update-log'
import { parseSemver } from './version'

/** The quit's lock as the hand-off reads it (§5.4 "Who hands off"): only `clean` hands off. */
export type LockOutcome = 'clean' | 'working_copy_lost' | 'failed'

/** What the quit's lifecycle tells the hand-off (rulings Q11): an end asked by a signal or a session end, and the exit. */
export interface HandoffControl {
  /** A signal or a session end asked the app to end since the quit began: nothing is spawned from then on. */
  endAsked(): boolean
  /** Called right after a spawn that succeeded: from then on an end request exits the app at once. */
  spawned(): void
  /** The app has exited (an end request after the spawn): nothing more is written. */
  exited(): boolean
}

/** The part of a spawned child the hand-off reads (node:child_process's ChildProcess holds it). */
export interface SpawnedChild {
  readonly pid?: number | undefined
  once(event: 'spawn', listener: () => void): unknown
  once(event: 'error', listener: (error: unknown) => void): unknown
  on(event: 'error', listener: (error: unknown) => void): unknown
}

/** The options of the hand-off's one spawn, as §5.4 names them (no `shell`, no `windowsVerbatimArguments`). */
export interface HandoffSpawnOptions {
  readonly cwd: string
  readonly detached: true
  readonly stdio: 'ignore'
  readonly windowsHide?: true
  readonly env: Readonly<Record<string, string>>
}

export type SpawnCall = (file: string, args: readonly string[], options: HandoffSpawnOptions) => SpawnedChild

/** What main hands the hand-off after the lock (update-service-deps.ts builds it). */
export interface AfterLockParts {
  /** `process.pid`: the app that hands off (the script waits for it to end). */
  readonly pid: number
  /** `process.env` as stored, read at the spawn. */
  readonly env: () => Readonly<Record<string, string | undefined>>
  /** node:fs/promises `stat`: it follows a link, so a link at a shell's path that resolves to a file counts (Q12). */
  readonly stat: (path: string) => Promise<{ isFile(): boolean; readonly mode: number }>
  /** A wait of `ms` milliseconds (the acknowledgement's and the box's 100 ms polls). */
  readonly delay: (ms: number) => Promise<void>
  /** Main's helper-blocked box (no parent window on Windows and Linux; on macOS a small blank window of main's own); the
   *  signal closes it; resolves once it is closed. `direction` `back` for a `back` hand-off or a "Continue going back"
   *  run (P8, T7.5b; record §5.4 "After a failed spawn" (P8 adds): "main knows the action"); the hand-off always tells
   *  it, and a box that reads none shows the forward texts. */
  readonly box: (signal: AbortSignal, direction?: 'forward' | 'back') => Promise<void>
  /** node:child_process's `spawn` unless handed in. */
  readonly spawn?: SpawnCall
}

/** What a redeemed `confirm` armed: the action, the version the lines name, the scripts the re-hash verified. */
export interface HandOffPlan {
  readonly action: 'restart' | 'continue' | 'back'
  /** `restart`: the staged version; `continue`: the version the call named, or null (nothing staged, or two); `back`:
   *  the running version (`handoff.txt`'s `version`, the version whose scripts are copied; record §6.10). */
  readonly version: string | null
  /** The `version` field of the hand-off's lines (`unknown` for none or no V). */
  readonly logVersion: string
  /** `restart`: the apply scripts the re-hash verified, by member name; `back`: the running version's own, read whole
   *  before the dialog; null for `continue`. */
  readonly scripts: ReadonlyMap<string, VerifiedScript> | null
  /** `back` for a `back` hand-off or a "Continue going back" run (its `handoff.txt` reads `mode back`): its
   *  `helper-blocked` lines carry `mode=back` and its box shows the go-back texts (P8, T7.5b). Absent: `forward`. */
  readonly direction?: 'forward' | 'back'
  /** `back`: the target `<t>`, `handoff.txt`'s `to` line. Absent or null otherwise. */
  readonly target?: string | null
  /** `back`: "Go back"'s two writes after the lock and before `applying/` (record §6.10 "The order": the record, then
   *  the content set); false when the hand-off ends there as a write after the lock that failed. Absent or null
   *  otherwise. */
  readonly prepare?: (() => Promise<boolean>) | null
}

export interface HandOffInput {
  /** The drive root release 1 resolved, this system's rules, the staging file calls (renames retried, §4.5). */
  readonly ctx: StagingContext
  /** `updates/` under the name its listing gave. */
  readonly updatesDir: string
  readonly plan: HandOffPlan
  readonly computer: ThisComputer
  readonly parts: AfterLockParts
  /** The monotonic clock (ms). */
  readonly monotonic: () => number
  /** One hand-off line (the service's one rule for hand-off lines). */
  readonly line: (event: UpdateLogEvent, fields: readonly UpdateLogField[]) => void
  /** app.log, by a fixed reason and the failed call's code and system call, never a path. */
  readonly report: (reason: string, cause: ImportIoCause | null) => void
  readonly control: HandoffControl
}

/** `started`, the apply's acknowledgement (§5.4 "Start acknowledgement"). */
const STARTED_FILE = 'started'
/** The apply scripts, in the order they are written. */
const SCRIPTS = ['apply.cmd', 'apply.sh'] as const
/** §5.4 "`budget`": the wait floor release 1 writes. */
const BUDGET_SECONDS = 30
/** §5.4 "Start acknowledgement": the poll and its bound; the box's look for `started` polls as often. */
const POLL_MS = 100
const ACK_WAIT_MS = 10_000
/** The helper-blocked box stands at most this long (§5.4 "After a failed spawn"; §5.12 question 6). */
const BOX_MAX_MS = 60_000
/** §5.4 "Failed spawn, classes": on Windows a working folder longer than this is `cwd-too-long` (cmd.exe's limit). */
const WINDOWS_CWD_MAX = 258
const STAGING_FOLDER = 'staging'
const FILES_FOLDER = 'files'
const STAGED_JSON = 'staged.json'
const UPD_HELPER_BLOCKED = 'UPD-HELPER-BLOCKED'
/** A folder opened for its fsync: read-only, O_DIRECTORY, O_NOFOLLOW and O_NONBLOCK where node:fs has them. */
const FOLDER_SYNC_FLAGS = constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

/** §5.4 "Environment": dropped names, matched without case on Windows and byte for byte elsewhere. */
const DROP_PREFIXES = ['HILBERTRAUM_', 'PORTABLE_EXECUTABLE_', 'ELECTRON_', 'NODE_', 'BASH_FUNC_', 'LD_', 'DYLD_'] as const
const DROP_NAMES = new Set(['BASH_ENV', 'ENV', 'SHELLOPTS', 'BASHOPTS', 'IFS', 'CDPATH', 'GLOBIGNORE', 'TAR_OPTIONS', 'POSIXLY_CORRECT', 'PS4', 'COPYCMD', 'DIRCMD'])
/** On Windows every spelling of these two goes before they are set. */
const WINDOWS_SET = new Set(['NODEFAULTCURRENTDIRECTORYINEXEPATH', 'COMSPEC'])
/** §5.4 "macOS and Linux spawn": the shells, in the order they are looked for. */
const POSIX_SHELLS = ['/bin/bash', '/usr/bin/bash', '/bin/sh'] as const

type FailedClass = 'cwd-too-long' | 'cwd-missing-or-too-long' | 'blocked' | 'no-shell' | 'spawn-failed' | 'finish-cap' | 'write-failed'

/** No free `finish-<n>` after the scripts (cap (c) found none): the class `finish-cap`. */
const FINISH_CAP = Symbol('finish-cap')
/** A script over 1 MiB whose hash at the write is not its verified entry's, or a short write: `write-failed`. */
const WRITE_FAILED = Symbol('write-failed')
/** A key file longer than the 65,536 bytes step (1) reads (§5.3: such a handoff.txt is not rewritten). */
const TOO_LONG = Symbol('too-long')

/** The file a copy reads from could not be read or copied (no regular file with one name at the read, a read that
 *  failed, a file that ended early): the failed call's code and system call, or null when nothing was thrown. A target
 *  that could not be written throws its own error instead. */
class SourceFailure {
  readonly cause: ImportIoCause | null
  constructor(cause: ImportIoCause | null) {
    this.cause = cause
  }
}

const fold = (name: string): string => name.replace(/[a-z]/g, (c) => c.toUpperCase())

function codeOf(error: unknown): string | null {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,39}$/.test(code) ? code : null
}

function causeOf(error: unknown): ImportIoCause | null {
  if (typeof error !== 'object' || error === null) return null
  const field = (key: string): string | null => {
    const value = (error as Record<string, unknown>)[key]
    return typeof value === 'string' ? value : null
  }
  return { code: field('code'), syscall: field('syscall') }
}

/** §5.4 "`cwd` (both systems)": `path.join(<root>, 'updates', 'applying')` by the system's own path rules. */
export function handoffCwd(platform: NodeJS.Platform, root: string): string {
  return (platform === 'win32' ? win32 : posix).join(root, UPDATES_FOLDER, APPLYING_FOLDER)
}

/** §5.4 "Environment": `env` minus the dropped names, then (Windows) the two set; each kept name in its stored spelling. */
function handoffEnv(platform: NodeJS.Platform, env: Readonly<Record<string, string | undefined>>, cmd: string | null): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue
    const key = platform === 'win32' ? fold(name) : name
    if (DROP_PREFIXES.some((prefix) => key.startsWith(prefix)) || DROP_NAMES.has(key)) continue
    if (platform === 'win32' && WINDOWS_SET.has(key)) continue
    out[name] = value
  }
  if (platform === 'win32' && cmd !== null) {
    out.NoDefaultCurrentDirectoryInExePath = '1'
    out.ComSpec = cmd
  }
  return out
}

/** §5.4 "Windows spawn": `<SystemRoot>\System32\cmd.exe`, or null when `SystemRoot` is unset, empty or not an absolute
 *  path. Read as Windows reads a name, without case. The reading for a `SystemRoot` with no drive letter (`\Windows`, a
 *  network path): no shell, since a rooted path would resolve on the drive the app runs from; a trailing backslash is
 *  joined away. */
function windowsShell(env: Readonly<Record<string, string | undefined>>): string | null {
  const root = Object.entries(env).find(([name]) => fold(name) === 'SYSTEMROOT')?.[1]
  if (typeof root !== 'string' || !/^[A-Za-z]:[\\/]/.test(root)) return null
  return win32.join(root, 'System32', 'cmd.exe')
}

async function isFileAt(stat: AfterLockParts['stat'], path: string, executable: boolean): Promise<boolean> {
  try {
    const info = await stat(path)
    return info.isFile() && (!executable || (info.mode & 0o111) !== 0)
  } catch {
    return false
  }
}

/** §5.4 "macOS and Linux spawn": the first of the three shells that is a regular file with an execute bit, or null. */
async function posixShell(stat: AfterLockParts['stat']): Promise<string | null> {
  for (const sh of POSIX_SHELLS) if (await isFileAt(stat, sh, true)) return sh
  return null
}

async function closeQuietly(handle: LastResultFileHandle): Promise<void> {
  try {
    await handle.close()
  } catch {
    /* the bytes were synced before */
  }
}

async function writeAll(handle: LastResultFileHandle, bytes: Buffer): Promise<void> {
  for (let written = 0; written < bytes.length; ) {
    const { bytesWritten } = await handle.write(bytes, written, bytes.length - written)
    if (!(bytesWritten > 0)) throw WRITE_FAILED
    written += bytesWritten
  }
}

/** A file's bytes as the write takes them: whole in memory, or read from `from` (and, with an entry, hashed against it). */
type Source = { readonly bytes: Buffer } | { readonly from: string; readonly entry: { readonly size: number; readonly sha256: string } | null }

/** `from` copied into `out` in 1 MiB slices; with an entry, its size and SHA-256 must be the entry's (else WRITE_FAILED).
 *  A source that cannot be read or copied throws a SourceFailure with its cause (T7.1 A2 review, minor 3); a write to
 *  `out` that fails throws its own error. */
async function copyInto(ctx: StagingContext, out: LastResultFileHandle, from: string, entry: { readonly size: number; readonly sha256: string } | null): Promise<void> {
  const target: { failed: boolean; error: unknown } = { failed: false, error: null }
  const read = await readCheckedFile(from, ctx.fs, ctx.platform, async (handle, size): Promise<'copied' | 'short' | 'other-bytes'> => {
    if (entry !== null && size !== entry.size) return 'other-bytes'
    const hash = createHash('sha256')
    const slice = Buffer.allocUnsafe(Math.min(REHASH_SLICE_BYTES, Math.max(size, 1)))
    for (let got = 0; got < size; ) {
      const { bytesRead } = await handle.read(slice, 0, Math.min(slice.length, size - got), got)
      if (!(bytesRead > 0)) return 'short'
      hash.update(slice.subarray(0, bytesRead))
      try {
        await writeAll(out, slice.subarray(0, bytesRead))
      } catch (error) {
        target.failed = true
        target.error = error
        return 'short'
      }
      got += bytesRead
    }
    return entry === null || hash.digest('hex') === entry.sha256 ? 'copied' : 'other-bytes'
  })
  if (target.failed) throw target.error
  if (read.kind === 'read' && read.value === 'copied') return
  if (read.kind === 'read' && read.value === 'other-bytes') throw WRITE_FAILED
  throw new SourceFailure(read.kind === 'failed' ? read.cause : null)
}

/** One file of `applying/` (§5.4 "`applying/` write order"): to `<name>.tmp` (whatever stands there removed by its name
 *  first, a folder left, then `wx`), written, fsynced, closed, renamed into place with §4.5's retry. Throws on failure. */
async function writeThroughTemp(ctx: StagingContext, dir: string, name: string, source: Source): Promise<void> {
  const tmp = join(dir, `${name}.tmp`)
  try {
    const info = await ctx.fs.lstat(tmp)
    if (info.isSymbolicLink() || !info.isDirectory()) await ctx.fs.unlink(tmp)
  } catch (error) {
    if (codeOf(error) !== 'ENOENT') throw error
  }
  const handle = await ctx.fs.open(tmp, 'wx')
  try {
    if ('bytes' in source) await writeAll(handle, source.bytes)
    else await copyInto(ctx, handle, source.from, source.entry)
    await handle.sync()
  } finally {
    await closeQuietly(handle)
  }
  await ctx.fs.rename(tmp, join(dir, name))
}

/** A key file's bytes (as step (1) reads it), null when it is missing or no regular file, or TOO_LONG when it is longer
 *  than the 65,536 bytes step (1) reads (§5.3: not rewritten; T7.1 A2 review, minor 5); a read that fails throws (it
 *  proves nothing, so nothing is rewritten from it). */
async function readKeyFile(ctx: StagingContext, path: string): Promise<Buffer | null | typeof TOO_LONG> {
  const read = await readCheckedFile(path, ctx.fs, ctx.platform, async (handle, size) =>
    size > KEY_FILE_MAX_BYTES ? TOO_LONG : (await readWindow(handle, size, 'start', KEY_FILE_MAX_BYTES)).bytes
  )
  if (read.kind === 'read') return read.value
  if (read.kind === 'failed') throw Object.assign(new Error('handoff.txt could not be read'), read.cause)
  return null
}

/** §5.3: a line holding a byte outside 0x20-0x7E and TAB is damaged. */
const damaged = (line: Buffer): boolean => line.some((byte) => byte !== 0x09 && (byte < 0x20 || byte > 0x7e))
/** The keys R1 writes anew at "Continue the update" (§5.3). */
const FRESH_KEYS = new Set(['pid', 'budget', 'os', 'boot'])

/**
 * §5.3 "Continue the update": the rewritten `handoff.txt`. R1's four new lines in the table's order with the kept
 * `version` line byte for byte in its place, then every other kept line byte for byte in its order; a damaged line is
 * dropped. With no usable `version` (or no file) the line is `version <staged>`, or left out when nothing (or more than one
 * version) is staged. The readings for an odd file (the record names none): lines split at LF with one CR at a line's end
 * removed (G0), an empty or blank line dropped, every `pid`, `budget`, `os` and `boot` line replaced, the first `version`
 * line kept in place only when it is the usable one (an unusable one stays among the other lines, after the five, where
 * the first `version` line R1 wrote wins).
 */
function rewrittenHandoffFile(before: Buffer | null, pid: number, computer: ThisComputer, staged: string | null): Buffer {
  const usable = before === null ? null : handoffFactsOf(before).version
  let versionLine: Buffer | null = null
  const kept: Buffer[] = []
  for (let start = 0; before !== null && start < before.length; ) {
    const lf = before.indexOf(0x0a, start)
    let line = before.subarray(start, lf < 0 ? before.length : lf)
    start = lf < 0 ? before.length : lf + 1
    if (line.length > 0 && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1)
    const key = line.toString('latin1').replace(/^[ \t]+/, '').split(/[ \t]+/)[0]!
    if (key === '' || damaged(line) || FRESH_KEYS.has(key)) continue
    if (key === 'version' && usable !== null && versionLine === null) versionLine = line
    else kept.push(line)
  }
  const version = versionLine ?? (staged === null ? null : Buffer.from(`version ${staged}`, 'latin1'))
  const head = [`pid ${pid}`, null, `budget ${BUDGET_SECONDS}`, `os ${computer.os}`, `boot ${computer.boot}`]
  const lines = head.flatMap((text) => (text === null ? (version === null ? [] : [version]) : [Buffer.from(text, 'latin1')]))
  return Buffer.concat([...lines, ...kept].flatMap((line) => [line, Buffer.from('\n', 'latin1')]))
}

/** staged.json's entries of `version` in `versionDir` (its folders tested real by the caller), or null when there are
 *  none to use. */
async function stagedEntries(ctx: StagingContext, versionDir: string, version: string): Promise<readonly StagedEntry[] | null> {
  const read = await readCheckedFile(join(versionDir, STAGED_JSON), ctx.fs, ctx.platform, async (handle, size) =>
    size > STAGED_JSON_MAX_BYTES ? null : (await readWindow(handle, size, 'start', STAGED_JSON_MAX_BYTES)).bytes
  )
  return read.kind === 'read' && read.value !== null ? validStagedJson(read.value, version) : null
}

/** Whether the file at `path` is a regular file of the entry's size and SHA-256 (a read that fails: no). */
async function matchesEntry(ctx: StagingContext, path: string, entry: StagedEntry): Promise<boolean> {
  const read = await readCheckedFile(path, ctx.fs, ctx.platform, async (handle, size) => {
    if (size !== entry.size) return false
    const hash = createHash('sha256')
    const slice = Buffer.allocUnsafe(Math.min(REHASH_SLICE_BYTES, Math.max(size, 1)))
    for (let got = 0; got < size; ) {
      const { bytesRead } = await handle.read(slice, 0, Math.min(slice.length, size - got), got)
      if (!(bytesRead > 0)) return false
      hash.update(slice.subarray(0, bytesRead))
      got += bytesRead
    }
    return hash.digest('hex') === entry.sha256
  })
  return read.kind === 'read' && read.value
}

/** A regular file with one name at `path` (lstat; a link, or a file with a second name, is none). */
async function regularFileAt(ctx: StagingContext, path: string): Promise<boolean> {
  try {
    const info = await ctx.fs.lstat(path)
    return info.isFile() && !info.isSymbolicLink() && info.nlink <= 1n
  } catch {
    return false
  }
}

/** Something stands at `path` (an lstat that answers; one that fails counts as nothing there). */
async function standsAt(ctx: StagingContext, path: string): Promise<boolean> {
  try {
    await ctx.fs.lstat(path)
    return true
  } catch {
    return false
  }
}

/** Nothing stands at `path`: its lstat answers ENOENT (one that fails otherwise proves nothing: not missing). */
async function missingAt(ctx: StagingContext, path: string): Promise<boolean> {
  try {
    await ctx.fs.lstat(path)
    return false
  } catch (error) {
    return codeOf(error) === 'ENOENT'
  }
}

/** The apply script of the system the hand-off runs on (§5.4 "Windows spawn", "macOS and Linux spawn"). */
const ownScript = (platform: NodeJS.Platform): (typeof SCRIPTS)[number] => (platform === 'win32' ? 'apply.cmd' : 'apply.sh')

/** This system's apply script is no regular file with one name in `applying/` after the re-copy: `write-failed`. */
const OWN_SCRIPT_MISSING = Symbol('own-script-missing')

/**
 * §5.4 "Continue the update" (T7.1 A2 review, minors 3 and 4, record :1540): an apply script that is missing, or whose
 * size or SHA-256 differs from its staged.json entry, re-copied from `updates/staging/<version>/files/` when that folder
 * holds it. A missing script: a regular file with one name at its name there, `staging/<version>/` and `files/` real
 * folders, with or without a usable staged.json; only the "differs" test needs the entry. The copy takes the staged bytes
 * as they are (no re-hash runs at a continue). A source that cannot be read or copied counts as one that cannot be
 * re-copied: its `.tmp` removed by its name and the cause in app.log, and the call goes on. Then this system's script
 * must stand in `applying/` as a regular file with one name (else OWN_SCRIPT_MISSING); the other system's need not.
 */
async function recopyScripts(input: HandOffInput, applyingDir: string): Promise<void> {
  const { ctx } = input
  const version = input.plan.version
  const versionDir = version === null ? null : join(input.updatesDir, STAGING_FOLDER, version)
  const held = versionDir !== null && (await testRealFolder(ctx, versionDir)) === 'real' && (await testRealFolder(ctx, join(versionDir, FILES_FOLDER))) === 'real'
  if (held && version !== null && versionDir !== null) {
    const entries = await stagedEntries(ctx, versionDir, version)
    for (const name of SCRIPTS) {
      const target = join(applyingDir, name)
      const entry = entries?.find((e) => e.name === name)
      const wanted = (await missingAt(ctx, target)) || (entry !== undefined && !(await matchesEntry(ctx, target, entry)))
      if (!wanted) continue
      const from = join(versionDir, FILES_FOLDER, name)
      if (!(await regularFileAt(ctx, from))) continue
      try {
        await writeThroughTemp(ctx, applyingDir, name, { from, entry: null })
      } catch (error) {
        if (!(error instanceof SourceFailure)) throw error
        input.report('an apply script could not be re-copied from updates/staging/', error.cause)
        try {
          await ctx.fs.unlink(join(applyingDir, `${name}.tmp`))
        } catch (unlinkError) {
          input.report('the temp file of an apply script that could not be re-copied could not be removed', causeOf(unlinkError))
        }
      }
    }
  }
  if (!(await regularFileAt(ctx, join(applyingDir, ownScript(ctx.platform))))) throw OWN_SCRIPT_MISSING
}

/** Cap (c): the lowest free of `finish-1` to `finish-3`, created empty; none free throws FINISH_CAP; an lstat that fails
 *  other than with ENOENT proves nothing and throws (write-failed). */
async function createFinishMarker(ctx: StagingContext, dir: string): Promise<void> {
  for (const n of [1, 2, 3]) {
    const path = join(dir, `finish-${n}`)
    try {
      await ctx.fs.lstat(path)
      continue
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') throw error
    }
    const handle = await ctx.fs.open(path, 'wx')
    await handle.close()
    return
  }
  throw FINISH_CAP
}

async function syncFolder(ctx: StagingContext, dir: string): Promise<void> {
  const folder = await ctx.fs.open(dir, FOLDER_SYNC_FLAGS)
  try {
    await folder.sync()
  } finally {
    await closeQuietly(folder)
  }
}

type Written = { readonly kind: 'written'; readonly stale: boolean } | { readonly kind: 'failed'; readonly cls: FailedClass }

/** Facts of this hand-off its failure handling reads. */
interface HandOffState {
  /** This hand-off made `updates/applying/` (restart's mkdir answered). */
  created: boolean
  /** `updates/` was a real folder after the lock (never a line written through a link). */
  updatesReal: boolean
}

/** §5.4 "`applying/` write order", then (continue) `started` deleted before the spawn (`stale` when it could not be). */
async function writeApplying(input: HandOffInput, applyingDir: string, state: HandOffState): Promise<Written> {
  const { ctx, plan } = input
  try {
    if ((await testRealFolder(ctx, input.updatesDir)) !== 'real') {
      state.updatesReal = false
      return { kind: 'failed', cls: 'write-failed' }
    }
    if (plan.action !== 'continue') {
      await ctx.fs.mkdir(applyingDir)
      state.created = true
      // P8 (T7.5b; F-6 (P8 adds), record §6.10 `handoff.txt`): a `back` hand-off's two lines more, `mode back` and `to <t>`.
      const back = plan.action === 'back' ? `mode back\nto ${plan.target}\n` : ''
      const text = `pid ${input.parts.pid}\nversion ${plan.version}\nbudget ${BUDGET_SECONDS}\nos ${input.computer.os}\nboot ${input.computer.boot}\n${back}`
      await writeThroughTemp(ctx, applyingDir, HANDOFF_FILE, { bytes: Buffer.from(text, 'latin1') })
      for (const name of SCRIPTS) {
        const script = plan.scripts?.get(name)
        if (script === undefined) continue
        const from = join(input.updatesDir, STAGING_FOLDER, plan.version ?? '', FILES_FOLDER, name)
        await writeThroughTemp(ctx, applyingDir, name, script.kind === 'bytes' ? { bytes: script.bytes } : { from, entry: script })
      }
    } else {
      // Record :1540 (T7.1 A2 review, minor 1): after the lock and before its first write a continue tests
      // updates/applying/ again as a real folder; not one, or a test that proves nothing: nothing written, nothing removed.
      const applying = await testRealFolder(ctx, applyingDir)
      if (applying !== 'real') {
        input.report(applying === 'not-real' ? 'updates/applying/ is not a real folder after the lock' : 'updates/applying/ could not be tested as a real folder after the lock', null)
        return { kind: 'failed', cls: 'write-failed' }
      }
      const before = await readKeyFile(ctx, join(applyingDir, HANDOFF_FILE))
      if (before === TOO_LONG) {
        input.report('handoff.txt is longer than the 65,536 bytes step (1) reads: not rewritten', null)
        return { kind: 'failed', cls: 'write-failed' }
      }
      await writeThroughTemp(ctx, applyingDir, HANDOFF_FILE, { bytes: rewrittenHandoffFile(before, input.parts.pid, input.computer, plan.version) })
      await recopyScripts(input, applyingDir)
    }
    await createFinishMarker(ctx, applyingDir)
    if (ctx.platform !== 'win32') {
      await syncFolder(ctx, applyingDir)
      await syncFolder(ctx, input.updatesDir)
    }
    if (plan.action !== 'continue') return { kind: 'written', stale: false }
    try {
      await ctx.fs.unlink(join(applyingDir, STARTED_FILE))
      return { kind: 'written', stale: false }
    } catch (error) {
      return { kind: 'written', stale: codeOf(error) !== 'ENOENT' }
    }
  } catch (error) {
    if (error === FINISH_CAP) return { kind: 'failed', cls: 'finish-cap' }
    if (error === OWN_SCRIPT_MISSING) input.report('the apply script of this system is not a regular file with one name in updates/applying/', null)
    else input.report('a write of updates/applying/ after the lock failed', error instanceof SourceFailure ? error.cause : causeOf(error))
    return { kind: 'failed', cls: 'write-failed' }
  }
}

/** The spawn by this system's row; a class instead when none is tried (no shell, Windows' working-folder limit). */
type Start = { readonly kind: 'start'; readonly shell: string; readonly run: () => SpawnedChild } | { readonly kind: 'failed'; readonly cls: FailedClass }

async function startFor(input: HandOffInput): Promise<Start> {
  const { ctx, parts } = input
  const spawnChild: SpawnCall = parts.spawn ?? ((file, args, options) => nodeSpawn(file, args, options))
  const pid = String(parts.pid)
  const cwd = handoffCwd(ctx.platform, ctx.root)
  const env = parts.env()
  if (ctx.platform === 'win32') {
    const cmd = windowsShell(env)
    if (cmd === null) return { kind: 'failed', cls: 'no-shell' }
    if (cwd.length > WINDOWS_CWD_MAX) return { kind: 'failed', cls: 'cwd-too-long' }
    const childEnv = handoffEnv('win32', env, cmd)
    return { kind: 'start', shell: cmd, run: () => spawnChild(cmd, ['/d', '/c', '.\\apply.cmd', pid], { cwd, detached: true, stdio: 'ignore', windowsHide: true, env: childEnv }) }
  }
  const sh = await posixShell(parts.stat)
  if (sh === null) return { kind: 'failed', cls: 'no-shell' }
  const childEnv = handoffEnv(ctx.platform, env, null)
  return { kind: 'start', shell: sh, run: () => spawnChild(sh, ['./apply.sh', pid], { cwd, detached: true, stdio: 'ignore', env: childEnv }) }
}

/** The spawn: null once it succeeded (`pid` defined and no `error` event), else the failing code. */
async function spawnOnce(start: Extract<Start, { kind: 'start' }>): Promise<string | null> {
  let child: SpawnedChild
  try {
    child = start.run()
  } catch (error) {
    return codeOf(error) ?? 'UNKNOWN'
  }
  return new Promise<string | null>((resolve) => {
    child.once('error', (error) => resolve(codeOf(error) ?? 'UNKNOWN'))
    child.once('spawn', () => resolve(child.pid === undefined ? 'UNKNOWN' : null))
    child.on('error', () => undefined) // a later `error` never reaches the main process as an unhandled one
  })
}

/** §5.4 "Failed spawn, classes", at the spawn. */
async function classOf(input: HandOffInput, code: string, shell: string): Promise<FailedClass> {
  if (code === 'ENOENT') return (await isFileAt(input.parts.stat, shell, false)) ? 'cwd-missing-or-too-long' : 'no-shell'
  if (code === 'EPERM' || code === 'EACCES') return 'blocked'
  return 'spawn-failed'
}

/** `helper-blocked <v> <token> os=<os> boot=<boot>` (§5.3), only for a version (none: no line, §5.3) and on a real
 *  `updates/`, appended every time (§5.4 (d): no "unless", that test is cap (b)'s alone; T7.1 A2 review, major 1); a
 *  failed append goes to app.log. With `mode=back` after `boot=` for a `back` hand-off or a "Continue going back" run
 *  (P8, T7.5b; §5.4 "After a failed spawn" (P8 adds)). */
async function helperBlocked(input: HandOffInput, state: HandOffState): Promise<void> {
  const version = input.plan.version
  if (!state.updatesReal || version === null || parseSemver(version) === null) return
  const end = await appendFailedHandoffLine(input.updatesDir, version, input.computer, input.ctx.fs, input.ctx.platform, input.plan.direction ?? 'forward')
  if (end.kind === 'failed') input.report('the helper-blocked line could not be written', end.cause)
}

/** Restart's (and a `back` hand-off's) removal of the `applying/` it made, when `started` is absent (§5.4 "After a
 *  failed spawn"): its files by their names, then the folder; a failure goes to app.log and leaves the rest (the next
 *  start's step (1) judges it). */
async function removeCreated(input: HandOffInput, dir: string): Promise<void> {
  const { ctx } = input
  try {
    try {
      await ctx.fs.lstat(join(dir, STARTED_FILE))
      return
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') return
    }
    for (const name of await ctx.fs.readdir(dir)) {
      const path = join(dir, name)
      const info = await ctx.fs.lstat(path)
      if (!info.isDirectory() || info.isSymbolicLink()) await ctx.fs.unlink(path)
    }
    await ctx.fs.rmdir(dir)
  } catch (error) {
    input.report('updates/applying/ could not be removed after a failed hand-off', causeOf(error))
  }
}

/** Main's helper-blocked box: until it is closed, at most 60 s; after a missing acknowledgement it closes as soon as
 *  `started` appears (O-5). Ends at once when the app exited, or (a failed spawn's box: no spawn ran) when a signal or a
 *  session end asked the app to end (record :1524, T7.1 A2 review B-2): within one poll. */
async function showBox(input: HandOffInput, dir: string, watchStarted: boolean): Promise<void> {
  const stop = new AbortController()
  let closed = false
  const end = input.monotonic() + BOX_MAX_MS
  void (async () => {
    try {
      await input.parts.box(stop.signal, input.plan.direction ?? 'forward')
    } catch {
      /* a box that could not open counts as closed */
    }
    closed = true
  })()
  const started = join(dir, STARTED_FILE)
  while (!closed && !input.control.exited() && !input.control.endAsked() && input.monotonic() < end) {
    if (watchStarted && (await standsAt(input.ctx, started))) break
    await input.parts.delay(POLL_MS)
  }
  stop.abort()
}

/** §5.4 "After a failed spawn": the `helper-blocked` line, `handoff-failed`, restart's removal, then the box (not after
 *  an end request: the app ends). */
async function afterFailedSpawn(input: HandOffInput, dir: string, cls: FailedClass, state: HandOffState): Promise<void> {
  await helperBlocked(input, state)
  input.line('handoff-failed', [
    ['version', input.plan.logVersion],
    ['class', cls],
    ['code', UPD_HELPER_BLOCKED]
  ])
  if (input.plan.action !== 'continue' && state.created) await removeCreated(input, dir)
  if (input.control.endAsked()) return
  await showBox(input, dir, false)
}

async function handOffOnce(input: HandOffInput): Promise<void> {
  const { plan, control } = input
  if (control.endAsked()) return
  const dir = join(input.updatesDir, APPLYING_FOLDER)
  const state: HandOffState = { created: false, updatesReal: true }
  // P8 (T7.5b; record §6.10 "The order"): a `back` hand-off's record write and content set before `applying/`; a write
  // there that failed ends the hand-off as §5.4's failures after the lock do.
  const prepare = plan.prepare ?? null
  if (prepare !== null && !(await prepare())) return afterFailedSpawn(input, dir, 'write-failed', state)
  const written = await writeApplying(input, dir, state)
  if (written.kind === 'failed') return afterFailedSpawn(input, dir, written.cls, state)
  // An end asked during the writes: `applying/` stands complete, and nothing is spawned (rulings Q11).
  if (control.endAsked()) return
  const start = await startFor(input)
  if (start.kind === 'failed') return afterFailedSpawn(input, dir, start.cls, state)
  // An end asked during the shell's lookup (its stat calls on macOS and Linux): nothing is spawned (T7.1 A2 review B-3).
  // From here to start.run() nothing is awaited; an end asked while the spawn waits for its `spawn` event exits the app
  // as it comes (the lifecycle's control.spawned()), before the handoff-spawned line.
  if (control.endAsked()) return
  const at = input.monotonic()
  const code = await spawnOnce(start)
  if (code !== null) return afterFailedSpawn(input, dir, await classOf(input, code, start.shell), state)
  control.spawned()
  const version: UpdateLogField = ['version', plan.logVersion]
  if (control.exited()) return
  input.line('handoff-spawned', [version])
  if (written.stale) {
    input.line('handoff-started', [version, ['ack', 'stale']])
    return
  }
  // Polls at 0, 100, ... ms after the spawn, the last at 10 s: none later (a poll that would start past the bound is not
  // made, so `ms` stays within 0 to 10,000), and none waited for after it.
  const startedPath = join(dir, STARTED_FILE)
  for (;;) {
    if (control.exited()) return
    const elapsed = input.monotonic() - at
    if (elapsed > ACK_WAIT_MS) break
    if (await standsAt(input.ctx, startedPath)) {
      if (!control.exited()) input.line('handoff-started', [version, ['ms', String(Math.max(0, Math.floor(elapsed)))]])
      return
    }
    if (elapsed >= ACK_WAIT_MS) break
    await input.parts.delay(POLL_MS)
  }
  if (control.exited()) return
  await helperBlocked(input, state)
  if (control.exited()) return
  input.line('handoff-no-ack', [version, ['code', UPD_HELPER_BLOCKED]])
  await showBox(input, dir, true)
}

/** The hand-off after a `clean` lock. Never throws (a fault goes to app.log); resolves when the app may exit. */
export async function handOff(input: HandOffInput): Promise<void> {
  try {
    await handOffOnce(input)
  } catch (error) {
    input.report('the hand-off failed', causeOf(error))
  }
}
