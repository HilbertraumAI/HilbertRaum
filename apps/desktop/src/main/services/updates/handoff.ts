// The hand-off's main side (app-update F-6; T7.1; docs/app-updates.md §5.4 "PR-7b's hand-off values", §5.7 `offer`):
// the parts of "Restart and update" and "Continue the update" that run in main before the lock, the start step's step (1)
// (the removal of a finished, dead or stuck `updates/applying/`), and the offer's reads. The update service
// (service.ts) runs the channel's order over these; this module holds the reads and the decisions, and writes on the
// drive only where the record lets a check before the lock write: step (1)'s staged removal, the cap's deletion of
// markers and its `helper-blocked` line (last-result.ts), and a damaged staged update's removal (staging.ts).
//
// Part A1 builds everything up to the channel's answer `confirm`. Part A2 adds the lock and what follows it (the typed
// lock result, the writes into `applying/`, the spawn, the acknowledgement, the box, the quit legs) to this module;
// part B builds #935's question and #888's save, which the service is handed; T7.9 builds the older-than-drive check.
// Nothing here spawns a process.
//
// Every value is the record's: the argument rules (§5.4 "The hand-off channel"), the key-file reading (§5.5 "Reading
// `handoff.txt`", the first line of a key deciding), the precondition (§5.4 "Precondition"), the verification and the
// re-hash ("Order", "When it fails", "A read that fails proves nothing"), the cap (§5.4 (a), (b), (d)), step (1) (§5.4
// "A finished or dead `applying/`", "Step (1)'s place in the start step", "A3"). It never throws to its caller; a read
// that fails is an answer, never an exception.

import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, opendirSync, openSync, readdirSync, readSync } from 'node:fs'
import { lstat, open, opendir, readdir, rename, rmdir, unlink } from 'node:fs/promises'
import { join, posix, win32 } from 'node:path'
import { folderContainment } from '../workspace-vault'
import { ENVELOPE_MAX_BYTES, readJsonObject, verifyEnvelope, type UpdateKey } from './envelope'
import {
  failedHandoffCount,
  lastLineHoldsBack,
  readCheckedFile,
  readLastResultForCount,
  readWindow,
  SAME_BOOT_SECONDS,
  type CheckedRead,
  type LastResultCountRead,
  type LastResultFileHandle,
  type ThisComputer
} from './last-result'
import { ENVELOPE_MEMBER_NAME, hasFoldedDuplicate, isMemberName } from './member-name'
import { checkPayload, type PayloadInput, type VerifiedEnvelope } from './payload'
import { MARGIN_BYTES, NODE_STAGING_FS, STAGED_JSON_MAX_BYTES, probeDrive, testRealFolder, type StagingContext } from './staging'
import { parseSemver } from './version'
import type { AcceptedFile } from '../../../shared/updates/types'
import type { ImportIoCause, RecheckRefusal, StagingRefused } from '../../../shared/updates/import-types'

// ---- the names of `updates/applying/` and of a staged update (record §5.2 table B.1, §4.6)

export const APPLYING_FOLDER = 'applying'
export const HANDOFF_FILE = 'handoff.txt'
export const JOURNAL_FILE = 'journal.txt'
const STARTED = 'started'
const DONE = 'done'
const LOCK_FILE = 'apply.lock'
const LOCK_FOLDER = 'apply.lock.d'
const LOCK_FOLDER_PREFIX = 'apply.lock.d.'
const OWNER = 'owner'
const STAGING_FOLDER = 'staging'
const INCOMING_PREFIX = '.incoming-'
const FILES_FOLDER = 'files'
const STAGED_JSON = 'staged.json'
const STAGED_TXT = 'staged.txt'
const MARKER_NAME = /^(finish|launch)-[0-9]+$/

/** The key files (`handoff.txt`, `journal.txt`, `apply.lock.d/owner`) are read to at most this many bytes (§4.5, G0). */
export const KEY_FILE_MAX_BYTES = 65_536
/** Step (1)'s listing (the row "Step (1)'s place in the start step"; A3 (b) (1)): a folder of more entries than this
 *  decides nothing, and the listing stops one name after it. */
export const STEP1_LIST_MAX = 64
/** The second look at a lock folder that cannot be judged at the first comes at least this long after it (A3 (3)). */
export const SECOND_LOOK_MS = 2_000
/** The re-hash reads each staged file in slices of this many bytes, a cancel check after each (§5.4 "Progress and
 *  cancel"). */
export const REHASH_SLICE_BYTES = 1_048_576
/** A `cmd` start may hand the hand-off at most this many tries per computer and boot (§5.4 (b), (d)). */
export const HANDOFF_TRIES = 3
const ZERO_BSIZE_CLUSTER_BYTES = 1_048_576
const PID_MAX = 2_147_483_647
const MEMBER_MAX_SIZE = 8_589_934_591
const VERSION_MAX_BYTES = 64
const SHA256_LOWER_HEX = /^[0-9a-f]{64}$/

/** A3 (b) (1): the names a folder no script has started in since the last hand-off can hold, byte for byte. */
const A3_NAMES: ReadonlySet<string> = new Set([
  'handoff.txt',
  'handoff.txt.tmp',
  'apply.cmd',
  'apply.cmd.tmp',
  'apply.sh',
  'apply.sh.tmp',
  'launch-1',
  'launch-2',
  'launch-3',
  'finish-1',
  'finish-2',
  'finish-3',
  LOCK_FILE,
  LOCK_FOLDER,
  '.DS_Store'
])
const A3_PREFIXES: readonly string[] = [LOCK_FOLDER_PREFIX, '._']
const onA3List = (name: string): boolean => A3_NAMES.has(name) || A3_PREFIXES.some((prefix) => name.startsWith(prefix))
const isLockFolderName = (name: string): boolean => name === LOCK_FOLDER || name.startsWith(LOCK_FOLDER_PREFIX)

/** This system's apply script (record §5.2 `updates/applying/apply.cmd`, `apply.sh`). */
export function scriptOf(platform: NodeJS.Platform): 'apply.cmd' | 'apply.sh' {
  return platform === 'win32' ? 'apply.cmd' : 'apply.sh'
}

// ---- the channel's argument (§5.4 "The hand-off channel")

/** One of the five forms, as main reads it: `token` is the argument's `confirmToken`. */
export type HandoffRequest =
  | { readonly action: 'restart'; readonly version: string }
  | { readonly action: 'continue' }
  | { readonly action: 'back' }
  | { readonly action: 'confirm' | 'abort'; readonly token: string }

/**
 * The argument's form, or null (`none`): an object of which only own data properties are read, never a getter and
 * never an inherited key; `action` one of `restart` (with a string `version`), `continue`, `back` (P8, T7.5b: "Go back",
 * with no argument; record §6.10 "The channel", F-14 (P8 adds)), `confirm` and `abort` (each with a string
 * `confirmToken`). Nothing else of the argument is read. Never throws.
 */
export function handoffRequestOf(argument: unknown): HandoffRequest | null {
  try {
    if (typeof argument !== 'object' || argument === null) return null
    const field = (key: string): unknown => {
      const own = Object.getOwnPropertyDescriptor(argument, key)
      return own !== undefined && 'value' in own ? own.value : undefined
    }
    const action = field('action')
    if (action === 'continue' || action === 'back') return { action }
    if (action === 'restart') {
      const version = field('version')
      return typeof version === 'string' ? { action, version } : null
    }
    if (action === 'confirm' || action === 'abort') {
      const token = field('confirmToken')
      return typeof token === 'string' ? { action, token } : null
    }
    return null
  } catch {
    return null
  }
}

// ---- the key files (§5.5 "Reading `handoff.txt`"; `journal.txt` and `apply.lock.d/owner` by the same rule)

/** §5.3's usable version: 1 to 64 characters of [0-9A-Za-z.+-], a digit first, no `..`, no `.` at the end. */
export function isUsableVersion(value: string): boolean {
  return /^[0-9][0-9A-Za-z.+-]{0,63}$/.test(value) && !value.includes('..') && !value.endsWith('.')
}

const OS_VALUE = /^[a-z0-9]{1,16}$/
const BOOT_VALUE = /^[0-9]{1,12}$/
const PID_VALUE = /^[0-9]{1,10}$/

/**
 * Each key's first line of a key file's bytes, as its fields: lines split at LF, one CR at a line's end removed, the
 * outer blanks (space, TAB) trimmed, the fields split at runs of blanks. G0's damaged-line rule does not apply (§5.5):
 * a line is its first field's line whatever bytes it holds, and a later line of that key is never read.
 */
export function firstKeyLines(bytes: Uint8Array): ReadonlyMap<string, readonly string[]> {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const lines = new Map<string, string[]>()
  for (let start = 0; start <= text.length; ) {
    const lf = text.indexOf(0x0a, start)
    let line = text.subarray(start, lf < 0 ? text.length : lf)
    if (line.length > 0 && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1)
    const trimmed = line.toString('latin1').replace(/^[ \t]+|[ \t]+$/g, '')
    if (trimmed !== '') {
      const fields = trimmed.split(/[ \t]+/)
      if (!lines.has(fields[0]!)) lines.set(fields[0]!, fields)
    }
    if (lf < 0) break
    start = lf + 1
  }
  return lines
}

/** A key's value when its first line holds exactly two fields and the value passes `test`; else null (unusable). */
function keyValue(lines: ReadonlyMap<string, readonly string[]>, key: string, test: (value: string) => boolean): string | null {
  const fields = lines.get(key)
  return fields !== undefined && fields.length === 2 && test(fields[1]!) ? fields[1]! : null
}

/** What `handoff.txt` names, as the apply reads it: each value usable, or null. P8 (T7.5b; F-6 (P8 adds), record §6.10
 *  `handoff.txt`, §5.8 "F-20 (P8 adds)"): `mode` `back` when its `mode` line reads `back` (a "Go back"'s folder), else
 *  `forward`; `to` its usable `to` version for `back`, else null. */
export interface HandoffFacts {
  readonly version: string | null
  readonly os: string | null
  readonly boot: number | null
  readonly mode: 'forward' | 'back'
  readonly to: string | null
}

export function handoffFactsOf(bytes: Uint8Array): HandoffFacts {
  const lines = firstKeyLines(bytes)
  const boot = keyValue(lines, 'boot', (v) => BOOT_VALUE.test(v))
  const mode = keyValue(lines, 'mode', (v) => v === 'back') === null ? 'forward' : 'back'
  return {
    version: keyValue(lines, 'version', isUsableVersion),
    os: keyValue(lines, 'os', (v) => OS_VALUE.test(v)),
    boot: boot === null ? null : Number(boot),
    mode,
    to: mode === 'back' ? keyValue(lines, 'to', isUsableVersion) : null
  }
}

/** `journal.txt`'s version, as the apply reads it, or null. */
export function journalVersionOf(bytes: Uint8Array): string | null {
  return keyValue(firstKeyLines(bytes), 'version', isUsableVersion)
}

/** Whether `handoff.txt`'s facts name this computer and boot (§5.4 (a): this system's `os`, a `boot` within 300 s). */
export function handoffNamesThisComputer(facts: HandoffFacts | null, computer: ThisComputer): boolean {
  return facts !== null && facts.os === computer.os && facts.boot !== null && Math.abs(facts.boot - computer.boot) <= SAME_BOOT_SECONDS
}

// ---- the precondition (§5.4 "Precondition: the running app is the drive's app")

export interface DriveAppInput {
  readonly platform: NodeJS.Platform
  /** The drive root release 1 resolved. */
  readonly root: string
  /** The environment: `PORTABLE_EXECUTABLE_FILE` (Windows), `APPIMAGE` (Linux), `HILBERTRAUM_DRIVE_ROOT` (macOS, Linux). */
  readonly env: Readonly<Record<string, string | undefined>>
  /** The running `.app` bundle's path (macOS), or null. */
  readonly bundle: string | null
}

/** A Windows path as the precondition compares it: path.resolve, then an ASCII fold. */
const windowsKey = (path: string): string => win32.resolve(path).replace(/[A-Z]/g, (c) => c.toLowerCase())

/**
 * Whether the running app is the drive's app: Windows, dirname(PORTABLE_EXECUTABLE_FILE) is the root (no override
 * helps); macOS, HILBERTRAUM_DRIVE_ROOT names the root or the running bundle is a `*.app` at the root; Linux,
 * dirname(APPIMAGE) is the root or HILBERTRAUM_DRIVE_ROOT names it. Two paths are the same after path.resolve (no
 * realpath), without case on Windows and byte for byte elsewhere. Never throws.
 */
export function isDriveApp(input: DriveAppInput): boolean {
  try {
    const value = (key: string): string | null => {
      const v = input.env[key]
      return typeof v === 'string' && v !== '' ? v : null
    }
    if (input.platform === 'win32') {
      const exe = value('PORTABLE_EXECUTABLE_FILE')
      return exe !== null && windowsKey(win32.dirname(win32.resolve(exe))) === windowsKey(input.root)
    }
    const root = posix.resolve(input.root)
    const override = value('HILBERTRAUM_DRIVE_ROOT')
    if (override !== null && posix.resolve(override) === root) return true
    if (input.platform === 'darwin') {
      const bundle = input.bundle
      return bundle !== null && bundle.endsWith('.app') && posix.dirname(posix.resolve(bundle)) === root
    }
    const image = value('APPIMAGE')
    return image !== null && posix.dirname(posix.resolve(image)) === root
  } catch {
    return false
  }
}

// ---- step (1): reads and removals of `updates/applying/` (§5.4 "A finished or dead `applying/`", "A3", "Step (1)'s
// place in the start step")

/** An lstat as step (1) reads it (bigint: `started`'s identity, §5.4 "How `started` is told"). */
export interface Step1Stats {
  isFile(): boolean
  isDirectory(): boolean
  isSymbolicLink(): boolean
  readonly dev: bigint
  readonly ino: bigint
  readonly size: bigint
  readonly mtimeNs: bigint
  readonly ctimeNs: bigint
}

/** A failed call's own `code` and bare `syscall`, each when it is a string. */
export type Step1Failure = ImportIoCause

/** A key file's checked read (opened as `update.log` is, at most 65,536 bytes): its bytes, or why there are none. */
export type KeyFileRead =
  | { readonly kind: 'read'; readonly bytes: Buffer }
  | { readonly kind: 'absent' }
  | { readonly kind: 'not-a-file' }
  | { readonly kind: 'failed'; readonly cause: Step1Failure }

/** The synchronous reads of the start step's decision (node:fs's own in production). Each throws as node:fs throws,
 *  but `realFolder` and `readText`, which answer. */
export interface ApplyingSyncIo {
  lstat(path: string): Step1Stats
  /** A folder's names: at most `max` of them when it is given (the listing stops there), else all. */
  readdir(path: string, max?: number): string[]
  /** §4.5's real-folder test (an lstat, then folderContainment against the root). */
  realFolder(root: string, path: string): 'real' | 'not-real' | 'unknown'
  readText(path: string): KeyFileRead
  /** Windows' lock test: an open for writing (append, no create, no truncate), closed at once. Throws when it fails. */
  openForAppend(path: string): void
}

/** The same reads awaited, and the removals (no retry: a held name is the sign of a live script). */
export interface ApplyingIo {
  lstat(path: string): Promise<Step1Stats>
  readdir(path: string, max?: number): Promise<string[]>
  realFolder(root: string, path: string): Promise<'real' | 'not-real' | 'unknown'>
  readText(path: string): Promise<KeyFileRead>
  openForAppend(path: string): Promise<void>
  unlink(path: string): Promise<void>
  rmdir(path: string): Promise<void>
  rename(from: string, to: string): Promise<void>
}

/** What step (1) is handed besides the reads: the system, this computer, the pids, the precondition, the signal test
 *  (`process.kill(pid, 0)`: `dead` only for ESRCH) and the wait of the second look. */
export interface Step1Env {
  readonly platform: NodeJS.Platform
  computer(): ThisComputer
  readonly pids: { readonly own: number; readonly parent: number }
  driveApp(): boolean
  signal(pid: number): 'dead' | 'live'
  delay(ms: number): Promise<void>
  readonly sync: ApplyingSyncIo
  readonly io: ApplyingIo
}

export type ApplyingRemovedReason = 'done' | 'no-script' | 'no-version' | 'stuck' | 'not-a-folder'
export type Step1Decides = 'not-a-folder' | 'finished' | 'dead' | 'stuck'

/** `started` as the decision saw it (absent, its lstat, or a stat that failed, which counts as present). */
type StartedSeen = { readonly kind: 'absent' } | { readonly kind: 'there'; readonly stats: Step1Stats } | { readonly kind: 'failed' }

/** A removal step (1) decided: what for, the line's reason and version (`handoff.txt`'s usable one), and what the
 *  decision saw that its looks compare. */
export interface Step1Plan {
  readonly decides: Step1Decides
  readonly reason: ApplyingRemovedReason
  readonly version: string | null
  readonly root: string
  readonly updatesDir: string
  readonly applyingDir: string
  readonly started: StartedSeen
}

/**
 * Step (1)'s decision: no `updates/applying` (`absent`); a test that proves nothing (`unknown`: the folder counts as
 * present); an entry that is no real folder at a `continue` (`not-real`: A3 never runs there); a real folder left as an
 * update in progress (`in-progress`); one left for a read that failed, a live lock or more than 64 entries (`held`: its
 * listing stops at 65 names, and more decides nothing, as a failed read does); or a removal (`remove`).
 */
export type Step1Decision =
  | { readonly kind: 'absent' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'not-real' }
  | { readonly kind: 'in-progress' }
  | { readonly kind: 'held'; readonly why: 'read-failed'; readonly cause: Step1Failure }
  | { readonly kind: 'held'; readonly why: 'live-lock' }
  | { readonly kind: 'held'; readonly why: 'too-many' }
  | { readonly kind: 'remove'; readonly plan: Step1Plan }

/** How a staged removal ended: the steps ran to the end; a look or a lock left the folder (nothing logged); or a
 *  removal failed or a lock stopped (v) (`app.log`). The caller's own lstat then decides whether the folder is gone. */
export type Step1End =
  | { readonly kind: 'removed' }
  | { readonly kind: 'stayed' }
  | { readonly kind: 'cut-short'; readonly cause: Step1Failure }
  | { readonly kind: 'cut-short'; readonly cause: 'live-lock' }

/** What the decision is made for: the drive root, `updates/` (a real folder), and who asks (a start, or the
 *  finished-or-dead test of "Continue the update", which never removes a stuck folder or an entry that is no folder). */
export interface Step1Facts {
  readonly root: string
  readonly updatesDir: string
  readonly mode: 'start' | 'continue'
}

export interface Step1 {
  /** The decision in the start step's synchronous part. Never throws. */
  decide(facts: Step1Facts): Step1Decision
  /** The same decision by awaited reads ("Continue the update"). Never throws. */
  decideNow(facts: Step1Facts): Promise<Step1Decision>
  /** The staged removal, (0) to (v). Never throws. */
  remove(plan: Step1Plan): Promise<Step1End>
}

// The decision's reads, written once as a generator of operations and run either synchronously (the start step) or
// awaited ("Continue the update", and the staged removal's own looks).

type Try<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Step1Failure }

type Op =
  | { readonly op: 'lstat'; readonly path: string }
  | { readonly op: 'readdir'; readonly path: string; readonly max?: number }
  | { readonly op: 'realFolder'; readonly root: string; readonly path: string }
  | { readonly op: 'readText'; readonly path: string }
  | { readonly op: 'openForAppend'; readonly path: string }

type Gen<T> = Generator<Op, T, unknown>

function* lstatOf(path: string): Gen<Try<Step1Stats>> {
  return (yield { op: 'lstat', path }) as Try<Step1Stats>
}
function* listingOf(path: string, max?: number): Gen<Try<string[]>> {
  return (yield { op: 'readdir', path, ...(max === undefined ? {} : { max }) }) as Try<string[]>
}
function* realFolderOf(root: string, path: string): Gen<'real' | 'not-real' | 'unknown'> {
  return (yield { op: 'realFolder', root, path }) as 'real' | 'not-real' | 'unknown'
}
function* textOf(path: string): Gen<KeyFileRead> {
  return (yield { op: 'readText', path }) as KeyFileRead
}
function* appendOpens(path: string): Gen<boolean> {
  return ((yield { op: 'openForAppend', path }) as Try<void>).ok
}

/** A thrown value's `code` and `syscall`, each only when it is a string. */
export function failureOf(error: unknown): Step1Failure {
  const field = (key: string): string | null => {
    try {
      const value = typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[key] : undefined
      return typeof value === 'string' ? value : null
    } catch {
      return null
    }
  }
  return { code: field('code'), syscall: field('syscall') }
}

function runSync<T>(gen: Gen<T>, io: ApplyingSyncIo): T {
  let step = gen.next()
  while (!step.done) {
    const op = step.value
    let answer: unknown
    try {
      if (op.op === 'realFolder') answer = io.realFolder(op.root, op.path)
      else if (op.op === 'readText') answer = io.readText(op.path)
      else if (op.op === 'lstat') answer = { ok: true, value: io.lstat(op.path) }
      else if (op.op === 'readdir') answer = { ok: true, value: op.max === undefined ? io.readdir(op.path) : io.readdir(op.path, op.max) }
      else {
        io.openForAppend(op.path)
        answer = { ok: true, value: undefined }
      }
    } catch (error) {
      answer = op.op === 'realFolder' ? 'unknown' : op.op === 'readText' ? { kind: 'failed', cause: failureOf(error) } : { ok: false, error: failureOf(error) }
    }
    step = gen.next(answer)
  }
  return step.value
}

async function runAsync<T>(gen: Gen<T>, io: ApplyingIo): Promise<T> {
  let step = gen.next()
  while (!step.done) {
    const op = step.value
    let answer: unknown
    try {
      if (op.op === 'realFolder') answer = await io.realFolder(op.root, op.path)
      else if (op.op === 'readText') answer = await io.readText(op.path)
      else if (op.op === 'lstat') answer = { ok: true, value: await io.lstat(op.path) }
      else if (op.op === 'readdir') answer = { ok: true, value: op.max === undefined ? await io.readdir(op.path) : await io.readdir(op.path, op.max) }
      else {
        await io.openForAppend(op.path)
        answer = { ok: true, value: undefined }
      }
    } catch (error) {
      answer = op.op === 'realFolder' ? 'unknown' : op.op === 'readText' ? { kind: 'failed', cause: failureOf(error) } : { ok: false, error: failureOf(error) }
    }
    step = gen.next(answer)
  }
  return step.value
}

const isNoEntry = (failure: Step1Failure): boolean => failure.code === 'ENOENT'

/** An entry stands at `path`: an lstat that answers, or one that fails other than with ENOENT (counted as present). */
function* stands(path: string): Gen<boolean> {
  const at = yield* lstatOf(path)
  return at.ok || !isNoEntry(at.error)
}

type LockVerdict = 'dead' | 'live' | 'unjudged'

/**
 * An `owner` file's verdict on macOS and Linux (A3 (3)): `dead` when it names another system, or this one and a `pid`
 * from 1 to 2,147,483,647 that is the app's own, its parent's, or answers ESRCH; `live` for any other `pid` value or
 * outcome; `unjudged` when it cannot be read or names no `os` or no usable `pid`.
 */
function ownerVerdict(read: KeyFileRead, env: Step1Env): LockVerdict {
  if (read.kind !== 'read') return 'unjudged'
  const lines = firstKeyLines(read.bytes)
  const os = keyValue(lines, 'os', (v) => OS_VALUE.test(v))
  if (os === null) return 'unjudged'
  if (os !== env.platform) return 'dead'
  const pidText = keyValue(lines, 'pid', (v) => PID_VALUE.test(v))
  const pid = pidText === null ? 0 : Number(pidText)
  if (pid === 0) return 'unjudged'
  if (pid > PID_MAX) return 'live'
  if (pid === env.pids.own || pid === env.pids.parent) return 'dead'
  return signalled(env, pid)
}

function signalled(env: Step1Env, pid: number): 'dead' | 'live' {
  try {
    return env.signal(pid) === 'dead' ? 'dead' : 'live'
  } catch {
    return 'live'
  }
}

/** An `owner` that is no readable key file (a folder, a link, a pipe, a file with a second name) as its lstat gives it:
 *  its type, identity, size and times (A3 (3): such an `owner` is "the same" when its lstat gives the same). */
interface OwnerStat {
  readonly type: 'file' | 'folder' | 'link' | 'other'
  readonly dev: bigint
  readonly ino: bigint
  readonly size: bigint
  readonly mtimeNs: bigint
  readonly ctimeNs: bigint
}

const ownerStatOf = (at: Step1Stats): OwnerStat => ({
  type: at.isSymbolicLink() ? 'link' : at.isDirectory() ? 'folder' : at.isFile() ? 'file' : 'other',
  dev: at.dev,
  ino: at.ino,
  size: at.size,
  mtimeNs: at.mtimeNs,
  ctimeNs: at.ctimeNs
})

/** The same `owner` after the take's rename: its type, identity, size and modification time (the rename itself
 *  changes its status-change time). */
const sameOwnerStat = (a: OwnerStat, b: OwnerStat): boolean => a.type === b.type && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs

/** A lock folder as A3 (3) sees it now: its verdict; its listing (null: not listed, as in the decision); its `owner`'s
 *  bytes (null: none could be read) or, for an `owner` that is no readable key file, its lstat; and what the second
 *  look compares. */
interface LockLook {
  readonly verdict: LockVerdict
  readonly listing: Try<string[]> | null
  readonly owner: Buffer | null
  readonly ownerStat: OwnerStat | null
  readonly seen: string
}

/** One look at the lock folder `name` in `applyingDir` (a real folder): its verdict, and what the second look and the
 *  take compare. `listed`: its entries are listed too (the staged removal's looks; the decision lists none). On Windows
 *  a lock folder is dead whatever its `owner` says or lacks (RM3), and nothing in it is read but its listing. */
function* lookAtLockFolder(applyingDir: string, name: string, env: Step1Env, listed: boolean): Gen<LockLook> {
  const dir = join(applyingDir, name)
  const listing = listed ? yield* listingOf(dir) : null
  const names = listing === null ? null : listing.ok ? [...listing.value].sort() : 'failed'
  if (env.platform === 'win32') return { verdict: 'dead', listing, owner: null, ownerStat: null, seen: JSON.stringify([names]) }
  const read = yield* textOf(join(dir, OWNER))
  const owner = read.kind === 'read' ? read.bytes : null
  let ownerStat: OwnerStat | null = null
  if (read.kind === 'not-a-file') {
    const at = yield* lstatOf(join(dir, OWNER))
    if (at.ok) ownerStat = ownerStatOf(at.value)
  }
  const stat = ownerStat === null ? null : [ownerStat.type, ...[ownerStat.dev, ownerStat.ino, ownerStat.size, ownerStat.mtimeNs, ownerStat.ctimeNs].map(String)]
  const seen = JSON.stringify([names, read.kind, owner === null ? null : owner.toString('hex'), stat])
  const look = { listing, owner, ownerStat, seen }
  if (name === LOCK_FOLDER) return { verdict: ownerVerdict(read, env), ...look }
  // apply.lock.d.<pid>: dead only when the pid of its name answers ESRCH and its owner, when one can be read, is dead.
  const suffix = name.slice(LOCK_FOLDER_PREFIX.length)
  const pid = /^[1-9][0-9]{0,9}$/.test(suffix) ? Number(suffix) : 0
  if (pid === 0 || pid > PID_MAX || signalled(env, pid) !== 'dead') return { verdict: 'live', ...look }
  return { verdict: owner !== null && ownerVerdict(read, env) !== 'dead' ? 'live' : 'dead', ...look }
}

/** The lock test of A3 (3) over a listing: `live` when one lock stands live, `unjudged` (with the folders) when one
 *  cannot be judged yet, else `none`. `dead` holds the names judged dead by an earlier second look; `listed`, whether
 *  each lock folder's entries are listed (lookAtLockFolder). On Windows no lock folder is looked into (RM3). */
function* lockTest(
  applyingDir: string,
  root: string,
  names: readonly string[],
  env: Step1Env,
  dead: ReadonlyMap<string, string>,
  listed: boolean
): Gen<{ readonly kind: 'live' } | { readonly kind: 'none'; readonly unjudged: readonly string[] }> {
  const unjudged: string[] = []
  for (const name of names) {
    if (!isLockFolderName(name)) continue
    const real = yield* realFolderOf(root, join(applyingDir, name))
    if (real === 'not-real') continue // no lock: removed by its own name at (iii)
    if (real === 'unknown') return { kind: 'live' }
    if (env.platform === 'win32') continue // dead whatever it holds: it goes at (iii)
    const look = yield* lookAtLockFolder(applyingDir, name, env, listed)
    if (look.verdict === 'live') return { kind: 'live' }
    if (look.verdict === 'unjudged' && dead.get(name) !== look.seen) unjudged.push(name)
  }
  if (env.platform === 'win32' && names.includes(LOCK_FILE)) {
    if (yield* windowsLockHeld(join(applyingDir, LOCK_FILE))) return { kind: 'live' }
  }
  return { kind: 'none', unjudged }
}

/** Windows' `apply.lock`: held unless absent, or a regular file an open for writing opens. */
function* windowsLockHeld(path: string): Gen<boolean> {
  const at = yield* lstatOf(path)
  if (!at.ok) return !isNoEntry(at.error)
  if (at.value.isSymbolicLink() || !at.value.isFile()) return true
  return !(yield* appendOpens(path))
}

/** The decision's reads (the row "Step (1)'s place in the start step"), for a start or for "Continue the update".
 *  `lockTestToo`: A3 (3)'s lock test is made (not by (0), which decides the kind again and leaves the locks to the
 *  looks of (ii)). */
function* decision(facts: Step1Facts, env: Step1Env, lockTestToo = true): Gen<Step1Decision> {
  const applyingDir = join(facts.updatesDir, APPLYING_FOLDER)
  const at = yield* lstatOf(applyingDir)
  if (!at.ok) return isNoEntry(at.error) ? { kind: 'absent' } : { kind: 'unknown' }
  const base = { root: facts.root, updatesDir: facts.updatesDir, applyingDir }
  // A3 (a): an entry that is no real folder (a link, a junction, a folder elsewhere, a file) is removed by its name.
  let real: 'real' | 'not-real' | 'unknown' = 'not-real'
  if (at.value.isDirectory() && !at.value.isSymbolicLink()) real = yield* realFolderOf(facts.root, applyingDir)
  if (real === 'unknown') return { kind: 'unknown' }
  if (real === 'not-real') {
    if (facts.mode === 'continue') return { kind: 'not-real' }
    return { kind: 'remove', plan: { ...base, decides: 'not-a-folder', reason: 'not-a-folder', version: null, started: { kind: 'absent' } } }
  }
  // Its listing stops at 65 names: a folder of more than 64 entries decides nothing, as a failed read does.
  const listing = yield* listingOf(applyingDir, STEP1_LIST_MAX + 1)
  if (!listing.ok) return { kind: 'unknown' }
  const names = listing.value
  if (names.length > STEP1_LIST_MAX) return { kind: 'held', why: 'too-many' }
  const handoff = yield* textOf(join(applyingDir, HANDOFF_FILE))
  if (handoff.kind === 'failed') return { kind: 'held', why: 'read-failed', cause: handoff.cause }
  const journal = yield* textOf(join(applyingDir, JOURNAL_FILE))
  if (journal.kind === 'failed') return { kind: 'held', why: 'read-failed', cause: journal.cause }
  const startedAt = yield* lstatOf(join(applyingDir, STARTED))
  const started: StartedSeen = startedAt.ok ? { kind: 'there', stats: startedAt.value } : isNoEntry(startedAt.error) ? { kind: 'absent' } : { kind: 'failed' }
  const handoffFacts = handoff.kind === 'read' ? handoffFactsOf(handoff.bytes) : null
  const handoffVersion = handoffFacts?.version ?? null
  // The finished-or-dead test (§5.4 "A finished or dead `applying/`").
  const doneAt = yield* lstatOf(join(applyingDir, DONE))
  if (!doneAt.ok && !isNoEntry(doneAt.error)) return { kind: 'unknown' }
  const finished = doneAt.ok
  const version = handoffVersion ?? (journal.kind === 'read' ? journalVersionOf(journal.bytes) : null)
  const script = scriptOf(env.platform)
  let noScript = false
  if (!finished) {
    const scriptStands = yield* stands(join(applyingDir, script))
    const recopy = !scriptStands && version !== null && (yield* stands(join(facts.updatesDir, STAGING_FOLDER, version, FILES_FOLDER, script)))
    noScript = !scriptStands && !recopy
  }
  if (finished || noScript || version === null) {
    if (lockTestToo && (yield* lockTest(applyingDir, facts.root, names, env, new Map(), false)).kind === 'live') return { kind: 'held', why: 'live-lock' }
    const reason: ApplyingRemovedReason = finished ? 'done' : noScript ? 'no-script' : 'no-version'
    return { kind: 'remove', plan: { ...base, decides: finished ? 'finished' : 'dead', reason, version: handoffVersion, started } }
  }
  if (facts.mode === 'continue') return { kind: 'in-progress' }
  // A3 (b), only when the running app is the drive's app: (1), (2), (4), (3), the first that fails leaving the folder.
  if (!quietlyTrue(() => env.driveApp())) return { kind: 'in-progress' }
  // (1): at most 64 entries (the listing's own bound above), each a name of the list.
  if (!names.every(onA3List)) return { kind: 'in-progress' }
  if (started.kind !== 'absent') return { kind: 'in-progress' }
  const computer = env.computer()
  const capReached = handoffNamesThisComputer(handoffFacts, computer) && ['finish-1', 'finish-2', 'finish-3'].every((n) => names.includes(n))
  const launchesUsed = ['launch-1', 'launch-2', 'launch-3'].every((n) => names.includes(n))
  if (!capReached && !launchesUsed) return { kind: 'in-progress' }
  if (lockTestToo && (yield* lockTest(applyingDir, facts.root, names, env, new Map(), false)).kind === 'live') return { kind: 'in-progress' }
  return { kind: 'remove', plan: { ...base, decides: 'stuck', reason: 'stuck', version: handoffVersion, started } }
}

function quietlyTrue(read: () => boolean): boolean {
  try {
    return read() === true
  } catch {
    return false
  }
}

const sameStarted = (seen: StartedSeen, now: Try<Step1Stats>): boolean => {
  if (!now.ok) return isNoEntry(now.error) && seen.kind === 'absent'
  if (seen.kind !== 'there') return false
  const a = seen.stats
  const b = now.value
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs
}

/** The looks of (ii) and (iv), and (0)'s: `started` as the decision saw it, no live lock, and for a stuck folder A3's
 *  (1). The lock folders listed in `dead` were judged dead by (0)'s second look. */
function* look(plan: Step1Plan, env: Step1Env, dead: ReadonlyMap<string, string>): Gen<{ readonly holds: boolean; readonly unjudged: readonly string[] }> {
  const listing = yield* listingOf(plan.applyingDir)
  if (!listing.ok) return { holds: false, unjudged: [] }
  if (!sameStarted(plan.started, yield* lstatOf(join(plan.applyingDir, STARTED)))) return { holds: false, unjudged: [] }
  if (plan.decides === 'stuck' && (listing.value.length > STEP1_LIST_MAX || !listing.value.every(onA3List))) return { holds: false, unjudged: [] }
  const locks = yield* lockTest(plan.applyingDir, plan.root, listing.value, env, dead, true)
  return locks.kind === 'live' ? { holds: false, unjudged: [] } : { holds: true, unjudged: locks.unjudged }
}

/** The look of (ii) and of (iv): it holds only with no lock live and none that cannot be judged (only (0) makes a
 *  second look; a lock folder that appeared or changed since is live). */
function* lookAgain(plan: Step1Plan, env: Step1Env, dead: ReadonlyMap<string, string>): Gen<boolean> {
  const now = yield* look(plan, env, dead)
  return now.holds && now.unjudged.length === 0
}

/** The staged removal (the row "Step (1)'s place in the start step": (0) to (v)), by awaited calls with no retry. */
async function stagedRemoval(plan: Step1Plan, env: Step1Env): Promise<Step1End> {
  const io = env.io
  const run = <T>(gen: Gen<T>): Promise<T> => runAsync(gen, io)
  const cut = (error: unknown): Step1End => ({ kind: 'cut-short', cause: failureOf(error) })
  /** A removal by name: already absent counts as removed. */
  const removeName = async (path: string, how: 'unlink' | 'rmdir'): Promise<Step1End | null> => {
    try {
      await (how === 'unlink' ? io.unlink(path) : io.rmdir(path))
      return null
    } catch (error) {
      return failureOf(error).code === 'ENOENT' ? null : cut(error)
    }
  }
  if (plan.decides === 'not-a-folder') return removeEntry(io, plan.applyingDir)
  // (0) the kind's decision again (without the lock test), then the looks of (ii); a lock folder (0) cannot judge gets
  // its second look.
  const again = await run(decision({ root: plan.root, updatesDir: plan.updatesDir, mode: 'start' }, env, false))
  if (again.kind !== 'remove' || again.plan.decides !== plan.decides) return { kind: 'stayed' }
  const first = await run(look(plan, env, new Map()))
  if (!first.holds) return { kind: 'stayed' }
  const dead = new Map<string, string>()
  if (first.unjudged.length > 0) {
    const before = new Map<string, string>()
    for (const name of first.unjudged) before.set(name, (await run(lookAtLockFolder(plan.applyingDir, name, env, true))).seen)
    await env.delay(SECOND_LOOK_MS)
    for (const name of first.unjudged) {
      const second = await run(lookAtLockFolder(plan.applyingDir, name, env, true))
      if (second.verdict !== 'dead' && !(second.verdict === 'unjudged' && second.seen === before.get(name))) return { kind: 'stayed' }
      dead.set(name, second.seen)
    }
  }
  // (i) handoff.txt by its name.
  const i = await removeName(join(plan.applyingDir, HANDOFF_FILE), 'unlink')
  if (i !== null) return i
  // (ii) look again.
  if (!(await run(lookAgain(plan, env, dead)))) return { kind: 'stayed' }
  // (iii) the two scripts by their names, then the lock forms.
  for (const name of ['apply.cmd', 'apply.sh']) {
    const end = await removeName(join(plan.applyingDir, name), 'unlink')
    if (end !== null) return end
  }
  const locks = await removeLockForms(plan, env, dead)
  if (locks !== null) return locks
  // (iv) look a last time.
  if (!(await run(lookAgain(plan, env, dead)))) return { kind: 'stayed' }
  // (v) the rest, by name.
  return plan.decides === 'stuck' ? removeStuckRest(plan, env) : removeFinishedRest(plan, env)
}

/** A3 (a): the entry removed by its own name, never entered: `rmdir` for what lstat reads as a folder (a junction), else
 *  `unlink`. */
async function removeEntry(io: ApplyingIo, path: string): Promise<Step1End> {
  try {
    const at = await io.lstat(path)
    if (at.isDirectory() && !at.isSymbolicLink()) await io.rmdir(path)
    else await io.unlink(path)
    return { kind: 'removed' }
  } catch (error) {
    return failureOf(error).code === 'ENOENT' ? { kind: 'removed' } : { kind: 'cut-short', cause: failureOf(error) }
  }
}

/** (iii)'s lock forms: an entry at a lock name that is no real folder goes by its own name; a dead lock folder is taken
 *  the scripts' exclusive way and goes; one that lives or cannot be judged stays. null: go on. */
async function removeLockForms(plan: Step1Plan, env: Step1Env, dead: ReadonlyMap<string, string>): Promise<Step1End | null> {
  const io = env.io
  let names: string[]
  try {
    names = await io.readdir(plan.applyingDir)
  } catch (error) {
    return { kind: 'cut-short', cause: failureOf(error) }
  }
  for (const name of names) {
    if (!isLockFolderName(name)) continue
    const path = join(plan.applyingDir, name)
    const real = await io.realFolder(plan.root, path).catch(() => 'unknown' as const)
    if (real === 'unknown') continue
    if (real === 'not-real') {
      const end = await removeEntry(io, path)
      if (end.kind !== 'removed') return end
      continue
    }
    const now = await runAsync(lookAtLockFolder(plan.applyingDir, name, env, true), io)
    const bySecondLook = now.verdict === 'unjudged' && dead.get(name) === now.seen
    if (now.verdict !== 'dead' && !bySecondLook) continue
    const end = await takeLockFolder(path, now, env, bySecondLook)
    if (end !== null) return end
  }
  return null
}

/**
 * A dead lock folder taken the exclusive way ("Lock, bash" step (4)) by the look that judged it (`judged`): its
 * `owner` renamed to `owner.<pid>` and, on macOS and Linux, judged dead again there (stillDead); on Windows dead
 * whatever it is (RM3). Then an `owner` that came meanwhile leaves the folder (live); else the names that look listed go
 * by their own names (`owner` as `owner.<pid>`, a folder by one `rmdir`) and the folder by one `rmdir`, which a name
 * that came later refuses. Never unlinks a file named `owner`. null: the folder is gone.
 */
async function takeLockFolder(dir: string, judged: LockLook, env: Step1Env, bySecondLook: boolean): Promise<Step1End | null> {
  const io = env.io
  const mine = `${OWNER}.${env.pids.own}`
  const listing = judged.listing
  if (listing === null) return { kind: 'stayed' } // a look that listed nothing judges no take (never at (iii))
  if (!listing.ok) return { kind: 'cut-short', cause: listing.error }
  const names = listing.value
  if (names.includes(OWNER)) {
    try {
      await io.rename(join(dir, OWNER), join(dir, mine))
    } catch {
      return { kind: 'stayed' } // another instance is taking the lock
    }
    if (env.platform !== 'win32' && !(await stillDead(join(dir, mine), judged, env, bySecondLook))) {
      try {
        await io.rename(join(dir, mine), join(dir, OWNER))
      } catch (error) {
        return { kind: 'cut-short', cause: failureOf(error) }
      }
      return { kind: 'stayed' }
    }
  }
  // Another `owner` came: the folder counts as live, and nothing in it goes.
  try {
    await io.lstat(join(dir, OWNER))
    return { kind: 'stayed' }
  } catch (error) {
    if (failureOf(error).code !== 'ENOENT') return { kind: 'stayed' }
  }
  for (const name of names) {
    const path = join(dir, name === OWNER ? mine : name)
    try {
      const at = await io.lstat(path)
      if (at.isDirectory() && !at.isSymbolicLink()) await io.rmdir(path)
      else await io.unlink(path)
    } catch (error) {
      if (failureOf(error).code !== 'ENOENT') return { kind: 'cut-short', cause: failureOf(error) }
    }
  }
  try {
    await io.rmdir(dir)
  } catch (error) {
    if (failureOf(error).code !== 'ENOENT') return { kind: 'cut-short', cause: failureOf(error) }
  }
  return null
}

/**
 * macOS and Linux: the renamed `owner` (at `path`) judged again. An `owner` the look read is the same while its bytes
 * are, and stays dead (or unjudged, for one (0)'s second look judged dead); an `owner` that is no readable key file is
 * never judged, so it is dead only by (0)'s second look, while its lstat is the same (sameOwnerStat).
 */
async function stillDead(path: string, judged: LockLook, env: Step1Env, bySecondLook: boolean): Promise<boolean> {
  const io = env.io
  if (judged.owner !== null) {
    const taken = await io.readText(path).catch((error: unknown): KeyFileRead => ({ kind: 'failed', cause: failureOf(error) }))
    if (taken.kind !== 'read' || !taken.bytes.equals(judged.owner)) return false
    const verdict = ownerVerdict(taken, env)
    return verdict === 'dead' || (bySecondLook && verdict === 'unjudged')
  }
  if (judged.ownerStat === null || !bySecondLook) return false
  try {
    return sameOwnerStat(judged.ownerStat, ownerStatOf(await io.lstat(path)))
  } catch {
    return false
  }
}

/** Whether a listing at (v) holds a lock: a lock folder name, or on Windows an `apply.lock` the lock test finds held. */
async function lockInListing(plan: Step1Plan, env: Step1Env, names: readonly string[]): Promise<boolean> {
  if (names.some(isLockFolderName)) return true
  return env.platform === 'win32' && names.includes(LOCK_FILE) && (await runAsync(windowsLockHeld(join(plan.applyingDir, LOCK_FILE)), env.io))
}

/** (v) for a stuck folder: listed once; a lock stops it; else each name on A3's list that stands, then one `rmdir`. */
async function removeStuckRest(plan: Step1Plan, env: Step1Env): Promise<Step1End> {
  const io = env.io
  let names: string[]
  try {
    names = await io.readdir(plan.applyingDir)
  } catch (error) {
    return { kind: 'cut-short', cause: failureOf(error) }
  }
  if (await lockInListing(plan, env, names)) return { kind: 'cut-short', cause: 'live-lock' }
  for (const name of names) {
    if (!onA3List(name)) continue
    try {
      await io.unlink(join(plan.applyingDir, name))
    } catch (error) {
      if (failureOf(error).code !== 'ENOENT') return { kind: 'cut-short', cause: failureOf(error) }
    }
  }
  try {
    await io.rmdir(plan.applyingDir)
  } catch (error) {
    return { kind: 'cut-short', cause: failureOf(error) }
  }
  return { kind: 'removed' }
}

/** (v) for a finished or dead folder: `journal.txt` first, a second listing (a lock in it stops the removal), every
 *  other name by its own name (a folder by the removal walk, never through a link), `done` last, then one `rmdir`. */
async function removeFinishedRest(plan: Step1Plan, env: Step1Env): Promise<Step1End> {
  const io = env.io
  try {
    await io.unlink(join(plan.applyingDir, JOURNAL_FILE))
  } catch (error) {
    if (failureOf(error).code !== 'ENOENT') return { kind: 'cut-short', cause: failureOf(error) }
  }
  let names: string[]
  try {
    names = await io.readdir(plan.applyingDir)
  } catch (error) {
    return { kind: 'cut-short', cause: failureOf(error) }
  }
  if (await lockInListing(plan, env, names)) return { kind: 'cut-short', cause: 'live-lock' }
  const ordered = [...names.filter((name) => name !== DONE), ...names.filter((name) => name === DONE)]
  for (const name of ordered) {
    const failed = await removeByName(io, plan.root, join(plan.applyingDir, name))
    if (failed !== null) return { kind: 'cut-short', cause: failed }
  }
  try {
    await io.rmdir(plan.applyingDir)
  } catch (error) {
    return { kind: 'cut-short', cause: failureOf(error) }
  }
  return { kind: 'removed' }
}

/** One name of (v): a link or a file by `unlink`, a real folder by the walk inside it, any other folder (a junction) by
 *  `rmdir`; already absent counts as removed. The failure, or null. */
async function removeByName(io: ApplyingIo, root: string, path: string): Promise<Step1Failure | null> {
  try {
    const at = await io.lstat(path)
    if (at.isSymbolicLink() || !at.isDirectory()) {
      await io.unlink(path)
      return null
    }
    const real = await io.realFolder(root, path)
    if (real === 'unknown') return { code: null, syscall: null }
    if (real === 'real') {
      for (const name of await io.readdir(path)) {
        const failed = await removeByName(io, root, join(path, name))
        if (failed !== null) return failed
      }
    }
    await io.rmdir(path)
    return null
  } catch (error) {
    const failure = failureOf(error)
    return failure.code === 'ENOENT' ? null : failure
  }
}

/** Step (1) over the handed reads and calls (main builds it once, in update-service-deps.ts). */
export function createStep1(env: Step1Env): Step1 {
  return {
    decide: (facts) => {
      try {
        return runSync(decision(facts, env), env.sync)
      } catch {
        return { kind: 'unknown' }
      }
    },
    decideNow: async (facts) => {
      try {
        return await runAsync(decision(facts, env), env.io)
      } catch {
        return { kind: 'unknown' }
      }
    },
    remove: async (plan) => {
      try {
        return await stagedRemoval(plan, env)
      } catch (error) {
        return { kind: 'cut-short', cause: failureOf(error) }
      }
    }
  }
}

// ---- step (1)'s reads and removals over node:fs, as main hands them in (update-service-deps.ts)

/** O_NOFOLLOW (a link at the name fails the open) and O_NONBLOCK (a pipe there cannot hold it) on macOS and Linux. */
const posixFlags = (): number => (process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))

/** A key file opened as `update.log` is (a regular file with one name by lstat, never through a link, checked on its
 *  descriptor) and read to at most 65,536 bytes, synchronously. Never throws. */
function readKeyFileSync(path: string): KeyFileRead {
  let named
  try {
    named = lstatSync(path, { bigint: true })
  } catch (error) {
    const failure = failureOf(error)
    return failure.code === 'ENOENT' ? { kind: 'absent' } : { kind: 'failed', cause: failure }
  }
  if (named.isSymbolicLink() || !named.isFile() || named.nlink > 1n) return { kind: 'not-a-file' }
  let fd: number
  try {
    fd = openSync(path, constants.O_RDONLY | posixFlags())
  } catch (error) {
    return { kind: 'failed', cause: failureOf(error) }
  }
  try {
    const opened = fstatSync(fd, { bigint: true })
    if (!opened.isFile() || opened.nlink > 1n || opened.ino !== named.ino || opened.dev !== named.dev) return { kind: 'not-a-file' }
    const bytes = Buffer.alloc(Math.min(KEY_FILE_MAX_BYTES, Number(opened.size)))
    let got = 0
    while (got < bytes.length) {
      const read = readSync(fd, bytes, got, bytes.length - got, got)
      if (!(read > 0)) break
      got += read
    }
    return { kind: 'read', bytes: bytes.subarray(0, got) }
  } catch (error) {
    return { kind: 'failed', cause: failureOf(error) }
  } finally {
    try {
      closeSync(fd)
    } catch {
      // The answer is already decided.
    }
  }
}

/** The same read, awaited (last-result.ts's checked open). Never throws. */
async function readKeyFile(path: string): Promise<KeyFileRead> {
  const read = await readCheckedFile(path, NODE_STAGING_FS, process.platform, async (handle, size) => (await readWindow(handle, size, 'start', KEY_FILE_MAX_BYTES)).bytes)
  if (read.kind === 'read') return { kind: 'read', bytes: read.value }
  return read.kind === 'failed' ? { kind: 'failed', cause: read.cause } : read
}

/** §4.5's real-folder test, synchronously: no link and a folder by lstat, then folderContainment against the root. */
function realFolderSync(root: string, path: string): 'real' | 'not-real' | 'unknown' {
  try {
    const at = lstatSync(path)
    if (at.isSymbolicLink() || !at.isDirectory()) return 'not-real'
  } catch {
    return 'unknown'
  }
  const containment = folderContainment(root, path)
  return containment === 'inside' ? 'real' : containment === 'outside' ? 'not-real' : 'unknown'
}

/** A folder's names, the listing stopped after `max` of them (no more are read). */
function readdirUpToSync(path: string, max: number): string[] {
  const dir = opendirSync(path)
  try {
    const names: string[] = []
    while (names.length < max) {
      const entry = dir.readSync()
      if (entry === null) break
      names.push(entry.name)
    }
    return names
  } finally {
    try {
      dir.closeSync()
    } catch {
      // The names are already read.
    }
  }
}

/** The same, awaited. */
async function readdirUpTo(path: string, max: number): Promise<string[]> {
  const dir = await opendir(path)
  try {
    const names: string[] = []
    while (names.length < max) {
      const entry = await dir.read()
      if (entry === null) break
      names.push(entry.name)
    }
    return names
  } finally {
    await dir.close().catch(() => undefined)
  }
}

/** Step (1)'s synchronous reads over node:fs (the start step's decision). */
export const NODE_APPLYING_SYNC_IO: ApplyingSyncIo = {
  lstat: (path) => lstatSync(path, { bigint: true }),
  readdir: (path, max) => (max === undefined ? readdirSync(path) : readdirUpToSync(path, max)),
  realFolder: realFolderSync,
  readText: readKeyFileSync,
  openForAppend: (path) => closeSync(openSync(path, constants.O_WRONLY | constants.O_APPEND))
}

/** Step (1)'s awaited reads and its removals over node:fs/promises, with no retry. */
export const NODE_APPLYING_IO: ApplyingIo = {
  lstat: (path) => lstat(path, { bigint: true }),
  readdir: (path, max) => (max === undefined ? readdir(path) : readdirUpTo(path, max)),
  realFolder: (root, path) => testRealFolder({ root, platform: process.platform, fs: NODE_STAGING_FS }, path),
  readText: readKeyFile,
  openForAppend: async (path) => {
    const handle = await open(path, constants.O_WRONLY | constants.O_APPEND)
    await handle.close()
  },
  unlink: (path) => unlink(path),
  rmdir: (path) => rmdir(path),
  rename: (from, to) => rename(from, to)
}

// ---- the staged update (§4.6 "Valid"; §5.4 "The verification")

/** A staged.json entry, valid by §4.6. */
export interface StagedEntry {
  readonly name: string
  readonly size: number
  readonly sha256: string
}

const own = (object: object, key: string): unknown => (Object.hasOwn(object, key) ? (object as Record<string, unknown>)[key] : undefined)

/** §4.6 "Valid": staged.json's entries, or null (the same rule as the sweep's, staging.ts's validMarker, with the
 *  sha256 kept). */
export function validStagedJson(bytes: Uint8Array, folderName: string): readonly StagedEntry[] | null {
  const doc = readJsonObject(bytes)
  if (doc === null || own(doc, 'format') !== 1) return null
  const version = own(doc, 'version')
  if (typeof version !== 'string' || Buffer.byteLength(version, 'utf8') > VERSION_MAX_BYTES || parseSemver(version) === null || version !== folderName) return null
  const files = own(doc, 'files')
  if (!Array.isArray(files) || files.length === 0) return null
  const entries: StagedEntry[] = []
  for (const entry of files as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null
    const name = own(entry, 'name')
    const size = own(entry, 'size')
    const sha256 = own(entry, 'sha256')
    if (!isMemberName(name)) return null
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || size > MEMBER_MAX_SIZE) return null
    if (typeof sha256 !== 'string' || !SHA256_LOWER_HEX.test(sha256)) return null
    if (Object.hasOwn(entry, 'group')) {
      const group = own(entry, 'group')
      if (typeof group !== 'string' || group.length === 0) return null
    }
    entries.push({ name, size, sha256 })
  }
  return hasFoldedDuplicate(entries.map((e) => e.name)) ? null : entries
}

/** The ten verdicts of kind 2 (§5.4 "When it fails"): the folder is kept and the window says them under the lead line. */
const KIND2_CODES: ReadonlySet<string> = new Set([
  'UPD-OS-TOO-OLD',
  'UPD-CANT-CHECK-LINUX-FLOOR',
  'UPD-ABOVE-MAX-VERSION',
  'UPD-SAME-OR-OLDER',
  'UPD-UNKNOWN-SIGNER',
  'UPD-NEEDS-IN-BETWEEN',
  'UPD-TOO-NEW',
  'UPD-FOR-NEWER-HILBERTRAUM',
  'UPD-WRONG-CHANNEL',
  'UPD-NO-HELPER'
])
const isKind2 = (refusal: { readonly code: string }): refusal is RecheckRefusal => KIND2_CODES.has(refusal.code)

/** An apply script the re-hash verified, for the writes after the lock (§5.4 "`applying/` write order"): its bytes as the
 *  re-hash read them, or, over 1 MiB, its verified size and SHA-256 (the write reads it again and hashes it; T7.1 A2). */
export type VerifiedScript = { readonly kind: 'bytes'; readonly bytes: Buffer } | { readonly kind: 'big'; readonly size: number; readonly sha256: string }

/** What the verification and the re-hash found: passed (with the apply scripts as verified, for the writes after the
 *  lock), kind 1 (the folder is damaged: removed), kind 2, a read that failed (proves nothing), or a cancel. */
export type StagedCheck =
  | { readonly kind: 'passed'; readonly scripts: ReadonlyMap<string, VerifiedScript> }
  | { readonly kind: 'damaged' }
  | { readonly kind: 'recheck'; readonly refusal: RecheckRefusal }
  | { readonly kind: 'cant-read'; readonly cause: ImportIoCause | null }
  | { readonly kind: 'cancelled' }

export interface StagedCheckInput {
  readonly ctx: StagingContext
  /** `updates/staging/<v>/`. */
  readonly versionDir: string
  readonly version: string
  readonly keys: readonly UpdateKey[]
  /** The payload check's input, its `maxVersion` from the policy just read again (§8.1). */
  readonly input: PayloadInput
  /** The re-hash's bytes read and to read. */
  progress(done: number, total: number): void
  /** The call's cancel, asked between two checks and after each slice. */
  cancelled(): boolean
}

/** A verification that ended before the re-hash passed. */
type Stop = Exclude<StagedCheck, { kind: 'passed' }>
const DAMAGED: Stop = { kind: 'damaged' }
const ENOENT_LSTAT: ImportIoCause = { code: 'ENOENT', syscall: 'lstat' }

/** A read that answered ENOENT: kind 1 only when the version's folder is confirmed a real folder, else a read that
 *  proves nothing (§5.4 "A read that fails proves nothing"). */
async function missing(input: StagedCheckInput, cause: ImportIoCause | null): Promise<Stop> {
  return (await testRealFolder(input.ctx, input.versionDir)) === 'real' ? DAMAGED : { kind: 'cant-read', cause }
}

/** A read that failed: an ENOENT (at the open too, after the lstat found the file: N4) goes to the confirmation as
 *  {@link missing}; any other failure proves nothing. */
function failedRead(input: StagedCheckInput, cause: ImportIoCause): Promise<Stop> | Stop {
  return cause.code === 'ENOENT' ? missing(input, cause) : { kind: 'cant-read', cause }
}

/** One checked read of a whole file of at most `max` bytes: its bytes, `too-big` (never read), or the read's kind. */
async function readWhole(input: StagedCheckInput, path: string, max: number): Promise<CheckedRead<Buffer | 'too-big'>> {
  return readCheckedFile(path, input.ctx.fs, input.ctx.platform, async (handle, size) => {
    if (size > max) return 'too-big' as const
    const { bytes } = await readWindow(handle, size, 'start', max)
    return bytes
  })
}

/**
 * The verification of the staged update `<v>` (§5.4 "Order", recheck.json's steps), the first failure deciding:
 * staged.txt is a regular file; the kept envelope verifies under the embedded keys; checkPayload accepts its payload
 * with this computer's inputs; the payload's version is `<v>`; every staged.json entry equals the payload's entry of
 * that name; staged.json lists this system's apply script (else UPD-NO-HELPER, kind 2); staged.txt's lines are
 * staged.json's entries; then the re-hash of every listed file from `files/`. A read that fails proves nothing; an
 * ENOENT counts as a missing file only when the version's folder is a real folder by §4.5's test. Never throws.
 */
export async function checkStaged(input: StagedCheckInput): Promise<StagedCheck> {
  try {
    const step = await verifyStaged(input)
    if (step.kind !== 'go') return step
    return await reHash(input, step.entries)
  } catch (error) {
    return { kind: 'cant-read', cause: failureOf(error) }
  }
}

/** §4.5's real-folder test (staging's testRealFolder), with the first failed call's cause for a test that proves
 *  nothing (a missing entry included). Never throws. */
async function realFolderWithCause(ctx: StagingContext, path: string): Promise<{ readonly kind: 'real' | 'not-real' } | { readonly kind: 'unknown'; readonly cause: ImportIoCause | null }> {
  const first: { cause: ImportIoCause | null } = { cause: null }
  const noted = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call()
    } catch (error) {
      first.cause ??= failureOf(error)
      throw error
    }
  }
  const fs: StagingContext['fs'] = { ...ctx.fs, lstat: (p) => noted(() => ctx.fs.lstat(p)), realpath: (p) => noted(() => ctx.fs.realpath(p)) }
  const kind = await testRealFolder({ ...ctx, fs }, path)
  return kind === 'unknown' ? { kind, cause: first.cause } : { kind }
}

async function verifyStaged(input: StagedCheckInput): Promise<Stop | { readonly kind: 'go'; readonly entries: readonly StagedEntry[] }> {
  const dir = input.versionDir
  // The links row ("The verification"): `<v>/` and `<v>/files/` are real folders before the first read. A link at either
  // (release 1 never follows one under updates/, §4.5), or a test that proves nothing, answers cant-read: nothing is
  // read through it and nothing is removed.
  for (const folder of [dir, join(dir, FILES_FOLDER)]) {
    const test = await realFolderWithCause(input.ctx, folder)
    if (test.kind !== 'real') return { kind: 'cant-read', cause: test.kind === 'unknown' ? test.cause : null }
  }
  // (1) staged.txt present, a regular file.
  const stagedTxt = await readWhole(input, join(dir, STAGED_TXT), STAGED_JSON_MAX_BYTES)
  if (stagedTxt.kind === 'absent') return missing(input, ENOENT_LSTAT)
  if (stagedTxt.kind === 'not-a-file') return DAMAGED
  if (stagedTxt.kind === 'failed') return failedRead(input, stagedTxt.cause)
  if (input.cancelled()) return { kind: 'cancelled' }
  // (2) the kept envelope (a file over 4 MiB is never parsed), verified under the embedded keys.
  const envelope = await readWhole(input, join(dir, ENVELOPE_MEMBER_NAME), ENVELOPE_MAX_BYTES)
  if (envelope.kind === 'absent') return missing(input, ENOENT_LSTAT)
  if (envelope.kind === 'not-a-file') return DAMAGED
  if (envelope.kind === 'failed') return failedRead(input, envelope.cause)
  if (envelope.value === 'too-big') return DAMAGED
  const verified = verifyEnvelope(envelope.value, input.keys, input.input.runningVersion.text)
  if (!verified.verified) return isKind2(verified.refusal) ? { kind: 'recheck', refusal: verified.refusal } : DAMAGED
  // (3) the payload, checked as at an import (its flags are not asked: §5.4 "The verification").
  const checked = checkPayload(verified as VerifiedEnvelope, input.input)
  if (!checked.accepted) return isKind2(checked.refusal) ? { kind: 'recheck', refusal: checked.refusal } : DAMAGED
  // (4) its version is the folder's, byte for byte.
  if (checked.payload.version !== input.version) return DAMAGED
  if (input.cancelled()) return { kind: 'cancelled' }
  // (5) staged.json's entries are the payload's (a missing or invalid staged.json is damage too).
  const stagedJson = await readWhole(input, join(dir, STAGED_JSON), STAGED_JSON_MAX_BYTES)
  if (stagedJson.kind === 'absent') return missing(input, ENOENT_LSTAT)
  if (stagedJson.kind === 'not-a-file') return DAMAGED
  if (stagedJson.kind === 'failed') return failedRead(input, stagedJson.cause)
  const entries = stagedJson.value === 'too-big' ? null : validStagedJson(stagedJson.value, input.version)
  if (entries === null) return DAMAGED
  const payloadFiles = new Map<string, AcceptedFile>(checked.payload.files.map((file) => [file.name, file]))
  for (const entry of entries) {
    const file = payloadFiles.get(entry.name)
    if (file === undefined || file.size !== entry.size || file.sha256.toLowerCase() !== entry.sha256) return DAMAGED
  }
  // (6) this system's apply script is listed (kind 2: the update was staged for other systems alone).
  if (!entries.some((entry) => entry.name === scriptOf(input.ctx.platform))) return { kind: 'recheck', refusal: { code: 'UPD-NO-HELPER', params: {} } }
  // (7) staged.txt's lines are exactly staged.json's entries, in order.
  const expected = Buffer.from(entries.map((entry) => `${entry.size} ${entry.name}\n`).join(''), 'latin1')
  if (stagedTxt.value === 'too-big' || !stagedTxt.value.equals(expected)) return DAMAGED
  if (input.cancelled()) return { kind: 'cancelled' }
  return { kind: 'go', entries }
}

/** (8) the re-hash of every listed file against staged.json, in 1 MiB slices, each read whole, the apply scripts'
 *  bytes kept (over 1 MiB, their verified entry: the write reads them again, §5.4 "`applying/` write order"). */
async function reHash(input: StagedCheckInput, entries: readonly StagedEntry[]): Promise<StagedCheck> {
  const total = entries.reduce((sum, entry) => sum + entry.size, 0)
  let done = 0
  input.progress(0, total)
  const scripts = new Map<string, VerifiedScript>()
  for (const entry of entries) {
    const script = entry.name === 'apply.cmd' || entry.name === 'apply.sh'
    if (script && entry.size > REHASH_SLICE_BYTES) scripts.set(entry.name, { kind: 'big', size: entry.size, sha256: entry.sha256 })
    const keep = script && entry.size <= REHASH_SLICE_BYTES
    const read = await readCheckedFile(join(input.versionDir, FILES_FOLDER, entry.name), input.ctx.fs, input.ctx.platform, async (handle: LastResultFileHandle, size: number) => {
      if (size !== entry.size) return 'mismatch' as const
      const hash = createHash('sha256')
      const kept: Buffer[] = []
      const slice = Buffer.allocUnsafe(Math.min(REHASH_SLICE_BYTES, Math.max(size, 1)))
      let got = 0
      while (got < size) {
        const { bytesRead } = await handle.read(slice, 0, Math.min(slice.length, size - got), got)
        if (!(bytesRead > 0)) return 'mismatch' as const
        hash.update(slice.subarray(0, bytesRead))
        if (keep) kept.push(Buffer.from(slice.subarray(0, bytesRead)))
        got += bytesRead
        done += bytesRead
        input.progress(done, total)
        if (input.cancelled()) return 'cancelled' as const
      }
      return { sha256: hash.digest('hex'), bytes: keep ? Buffer.concat(kept) : null }
    })
    if (read.kind === 'absent') return missing(input, ENOENT_LSTAT)
    if (read.kind === 'not-a-file') return { kind: 'damaged' }
    if (read.kind === 'failed') return failedRead(input, read.cause)
    if (read.value === 'cancelled') return { kind: 'cancelled' }
    if (read.value === 'mismatch' || read.value.sha256 !== entry.sha256) return { kind: 'damaged' }
    if (read.value.bytes !== null) scripts.set(entry.name, { kind: 'bytes', bytes: read.value.bytes })
    if (input.cancelled()) return { kind: 'cancelled' }
  }
  return { kind: 'passed', scripts }
}

/**
 * "The one staged version" `continue` names when `handoff.txt` names none (§5.4 "Its answers", G-13): the versions
 * under `updates/staging/` (no `.incoming-` folder) that are real folders with a valid staged.json; exactly one, or
 * null. Never throws.
 */
export async function oneStagedVersion(ctx: StagingContext, updatesDir: string): Promise<string | null> {
  try {
    const stagingDir = join(updatesDir, STAGING_FOLDER)
    if ((await testRealFolder(ctx, stagingDir)) !== 'real') return null
    const found: string[] = []
    for (const name of await ctx.fs.readdir(stagingDir)) {
      if (name.startsWith(INCOMING_PREFIX)) continue
      const dir = join(stagingDir, name)
      if ((await testRealFolder(ctx, dir)) !== 'real') continue
      const read = await readCheckedFile(join(dir, STAGED_JSON), ctx.fs, ctx.platform, async (handle, size) => {
        if (size > STAGED_JSON_MAX_BYTES) return null
        return (await readWindow(handle, size, 'start', STAGED_JSON_MAX_BYTES)).bytes
      })
      if (read.kind === 'read' && read.value !== null && validStagedJson(read.value, name) !== null) found.push(name)
    }
    return found.length === 1 ? found[0]! : null
  } catch {
    return null
  }
}

// ---- the pre-check of "Continue the update" (§5.4 "Pre-check": the import's probe and margin)

/**
 * The pre-check where `updates/applying/` stands (staging's checkDriveBeforeDialog refuses UPD-IN-PROGRESS there):
 * `updates/` a real folder (else UPD-CANT-WRITE-DRIVE, `link=updates`; a test that proves nothing, with its failed
 * call), the import's probe (staging.ts's probeDrive), then free bytes of at least 64 MiB (a bsize of 0 counts as 1 MiB
 * clusters; a statfs that fails passes). null: the drive takes the hand-off. Never throws.
 */
export async function checkDriveForContinue(ctx: StagingContext, updatesDir: string): Promise<StagingRefused | null> {
  try {
    const test = await realFolderWithCause(ctx, updatesDir)
    if (test.kind === 'not-real') return { kind: 'refused', refusal: { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, cause: null, link: 'updates' }
    if (test.kind === 'unknown') return { kind: 'refused', refusal: { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, cause: test.cause, link: null }
    const probe = await probeDrive(ctx, updatesDir)
    if (probe !== null) return probe
    let info: { bsize: number; bavail: number }
    try {
      info = await ctx.fs.statfs(updatesDir)
    } catch {
      return null
    }
    const cluster = info.bsize > 0 ? info.bsize : ZERO_BSIZE_CLUSTER_BYTES
    const free = Math.min(Number(info.bavail) * cluster, Number.MAX_SAFE_INTEGER)
    return free < MARGIN_BYTES ? { kind: 'refused', refusal: { code: 'UPD-DRIVE-FULL', params: { requiredBytes: MARGIN_BYTES, freeBytes: free } }, cause: null, link: null } : null
  } catch (error) {
    return { kind: 'refused', refusal: { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, cause: failureOf(error), link: null }
  }
}

// ---- the `finish-<n>` cap (§5.4 (a), (b)) and what `applying/` holds for it and for the offer

/** `handoff.txt` read for the cap and the offer: its facts, or why there are none (`failed`: the read proves nothing). */
export type HandoffRead = { readonly kind: 'read'; readonly facts: HandoffFacts } | { readonly kind: 'none' } | { readonly kind: 'failed'; readonly cause: ImportIoCause }

/** `updates/applying/handoff.txt`, checked and read to at most 65,536 bytes (as step (1) reads it). Never throws. */
export async function readHandoffFile(ctx: StagingContext, applyingDir: string): Promise<HandoffRead> {
  const read = await readCheckedFile(join(applyingDir, HANDOFF_FILE), ctx.fs, ctx.platform, async (handle, size) => (await readWindow(handle, size, 'start', KEY_FILE_MAX_BYTES)).bytes)
  if (read.kind === 'read') return { kind: 'read', facts: handoffFactsOf(read.value) }
  if (read.kind === 'failed') return { kind: 'failed', cause: read.cause }
  return { kind: 'none' }
}

/** Cap (b)'s markers: `spent` when `finish-1`, `finish-2` and `finish-3` all stand (an lstat that answers), `free` at
 *  the first that answers ENOENT, `failed` at the first lstat that fails otherwise (it proves nothing, so it never
 *  counts as a marker: the owner's answer of 2026-12-11). Never throws. */
export async function finishMarkers(ctx: StagingContext, applyingDir: string): Promise<{ readonly kind: 'spent' | 'free' } | { readonly kind: 'failed'; readonly cause: ImportIoCause }> {
  for (const n of [1, 2, 3]) {
    try {
      await ctx.fs.lstat(join(applyingDir, `finish-${n}`))
    } catch (error) {
      const cause = failureOf(error)
      return cause.code === 'ENOENT' ? { kind: 'free' } : { kind: 'failed', cause }
    }
  }
  return { kind: 'spent' }
}

/**
 * Cap (a): when `handoff.txt` (read here) is missing or damaged, or names another system or a boot more than 300 s from
 * this computer's, every `finish-<n>` and `launch-<n>` goes (a new computer, or a restarted one, gets three new tries);
 * a read that fails keeps them. The failures of the removals, for app.log (the hand-off goes on). Never throws.
 */
export async function resetMarkersOnAnotherComputer(ctx: StagingContext, applyingDir: string, read: HandoffRead, computer: ThisComputer): Promise<ImportIoCause[]> {
  if (read.kind === 'failed') return []
  if (read.kind === 'read' && handoffNamesThisComputer(read.facts, computer)) return []
  const failures: ImportIoCause[] = []
  let names: string[]
  try {
    names = await ctx.fs.readdir(applyingDir)
  } catch (error) {
    return [failureOf(error)]
  }
  for (const name of names) {
    if (!MARKER_NAME.test(name)) continue
    try {
      await ctx.fs.unlink(join(applyingDir, name))
    } catch (error) {
      if (failureOf(error).code !== 'ENOENT') failures.push(failureOf(error))
    }
  }
  return failures
}

// ---- the count's steps, one function per action for the call and for `status`'s offer (§5.4 (b), (d); §5.7 `offer`,
// "'Restart and update' offered"), so the two never disagree

/**
 * "Restart and update" on `last-result.txt`'s read (§5.4 (d); §5.7): `held-back` when its last valid line holds the
 * version back (the call answers `none`, nothing is offered); at the count's step `cant-read` when the read failed
 * (it proves nothing: UPD-CANT-WRITE-DRIVE, `reason=cant-read`; the owner's answer of 2026-12-11) and `cap` at three
 * failed hand-offs of this version on this computer and boot; else `go`.
 */
export type RestartCount = { readonly kind: 'held-back' | 'cap' | 'go' } | { readonly kind: 'cant-read'; readonly cause: ImportIoCause }

export function restartByLastResult(read: LastResultCountRead, version: string, computer: ThisComputer): RestartCount {
  if (read.kind === 'failed') return { kind: 'cant-read', cause: read.cause }
  if (lastLineHoldsBack(read.lines, version)) return { kind: 'held-back' }
  return failedHandoffCount(read.lines, version, computer) >= HANDOFF_TRIES ? { kind: 'cap' } : { kind: 'go' }
}

/**
 * "Continue the update"'s cap after (a) (§5.4 (b), (d)): `markers-spent` when `finish-1` to `finish-3` stand (counted
 * only when `countMarkers`: the call counts them after (a)'s reset, the offer only for a `handoff.txt` of this computer
 * and boot, whose markers (a) keeps); `cap` at three failed hand-offs of `version` on this computer and boot (no
 * version, no count); `cant-read` for a marker's lstat or a read of `last-result.txt` that failed; else `go`.
 */
export type ContinueCap = { readonly kind: 'markers-spent' | 'cap' | 'go' } | { readonly kind: 'cant-read'; readonly cause: ImportIoCause }

export async function continueCap(ctx: StagingContext, updatesDir: string, version: string | null, computer: ThisComputer, countMarkers: boolean): Promise<ContinueCap> {
  if (countMarkers) {
    const markers = await finishMarkers(ctx, join(updatesDir, APPLYING_FOLDER))
    if (markers.kind === 'failed') return { kind: 'cant-read', cause: markers.cause }
    if (markers.kind === 'spent') return { kind: 'markers-spent' }
  }
  if (version === null) return { kind: 'go' }
  return continueByLastResult(await readLastResultForCount(updatesDir, ctx.fs, ctx.platform), version, computer)
}

/** continueByLastResult's answer. */
export type ContinueCount = { readonly kind: 'cap' | 'go' } | { readonly kind: 'cant-read'; readonly cause: ImportIoCause }

/**
 * "Continue the update"'s count on `last-result.txt`'s read (§5.4 (b), (d); §5.7 `offer`), the twin of
 * restartByLastResult: `go` when there is no version to count (continueCap then reads nothing), `cant-read` when the
 * read failed, `cap` at three failed hand-offs of `version` on this computer and boot; else `go`. The call (through
 * continueCap) and `status`'s offer count through it, so the two never disagree.
 */
export function continueByLastResult(read: LastResultCountRead, version: string | null, computer: ThisComputer): ContinueCount {
  if (version === null) return { kind: 'go' }
  if (read.kind === 'failed') return { kind: 'cant-read', cause: read.cause }
  return failedHandoffCount(read.lines, version, computer) >= HANDOFF_TRIES ? { kind: 'cap' } : { kind: 'go' }
}
