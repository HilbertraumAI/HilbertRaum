// `<drive>/updates/last-result.txt` (app-update F-20's grammar, table B.2; docs/app-updates.md §4.5 "The cleared line",
// §5.3, §5.8; CF-53): the small reader and appender the commit uses for its `cleared` line, in the module P7 extends and
// never copies. The file is append-only for ever: release 1's app, its start files, every apply script and every later
// version write to it, nothing deletes or shortens it, and the last valid line decides.
//
// The read: never through a link (`lstat`: absent, or a regular file with one name, else absent for this read; opened
// read-only, with O_NOFOLLOW and O_NONBLOCK on macOS and Linux, and checked on its descriptor: the same file, still with
// one name); its last 65,536 bytes, and when the file is longer everything up to and including the first LF in that
// window dropped; then G0's line rules: a line is the bytes between two LFs (the last may end without one), one CR at its
// end is removed first, a line holding a byte outside 0x20-0x7E and TAB or over 1,024 bytes is ignored, spaces and TABs
// are trimmed, empty lines skipped, fields split at runs of spaces and TABs; a valid line has at least three fields, a
// code `[a-z][a-z0-9-]{0,31}`, a SemVer version of at most 64 bytes and a token of 1 to 64 bytes. A read that fails
// means no mark (G0: absent for that read).
//
// The append (P6 writes `cleared` lines only): when the last valid line names the version byte for byte with a code
// outside `applied` and `cleared`, one write of LF, `cleared <v> <token>`, LF, to the file opened as update.log is (absent
// or a regular file with one name; append and create, O_NOFOLLOW and O_NONBLOCK on macOS and Linux; checked on its
// descriptor), then an fsync. The token is 16 lower-case hex characters from crypto.randomBytes(8), drawn again while it
// equals the last valid line's token or the token of `updates/last-result.seen`'s line (read by the same rules). A
// failed append answers its error, for the commit to refuse.
//
// What it does not do: on Windows, which has no O_NOFOLLOW, a link planted between the lstat and the open is followed;
// the descriptor check then refuses a file that is not the one the lstat saw. It holds no path in any answer and logs
// nothing. It takes the file-system calls from its caller (staging.ts hands its own), so a row can cause a failure.

import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { join } from 'node:path'
import { parseSemver } from './version'
import type { ImportIoCause } from '../../../shared/updates/import-types'

/** The file's name in `updates/` (§5.2). */
export const LAST_RESULT_FILE = 'last-result.txt'
/** The line R1 last showed (§5.3 `last-result.seen`): its token is one the cleared line's token avoids. */
export const LAST_RESULT_SEEN_FILE = 'last-result.seen'
/** The window every reader takes from an append-only file (G0). */
export const LAST_RESULT_WINDOW_BYTES = 65_536

const LINE_MAX_BYTES = 1_024
const CODE = /^[a-z][a-z0-9-]{0,31}$/
const FIELD_MAX_BYTES = 64
/** The success set (§5.8): every other code marks its version "don't offer again". */
const SUCCESS_CODES: ReadonlySet<string> = new Set(['applied', 'cleared'])
const TOKEN_BYTES = 8

/** A valid line's first three fields (§5.3). */
export interface LastResultLine {
  readonly code: string
  readonly version: string
  readonly token: string
}

/** What an lstat or a descriptor's stat tells: the kinds, the size, and the identity (bigint, as Windows needs). */
export interface LastResultStats {
  isFile(): boolean
  isDirectory(): boolean
  isSymbolicLink(): boolean
  readonly size: bigint
  readonly nlink: bigint
  readonly ino: bigint
  readonly dev: bigint
}

/** The calls made on an open file: the part of a node:fs/promises FileHandle used here. */
export interface LastResultFileHandle {
  stat(): Promise<LastResultStats>
  read(buffer: Buffer, offset: number, length: number, position: number): Promise<{ bytesRead: number }>
  write(buffer: Buffer, offset: number, length: number): Promise<{ bytesWritten: number }>
  sync(): Promise<void>
  close(): Promise<void>
}

/** The file-system calls this module makes (staging.ts's StagingFileSystem holds them). */
export interface LastResultFileSystem {
  lstat(path: string): Promise<LastResultStats>
  open(path: string, flags: number | string): Promise<LastResultFileHandle>
}

/** O_NOFOLLOW (a link at the name fails the open) and O_NONBLOCK (a pipe there cannot hold it) on macOS and Linux. */
const posixFlags = (platform: NodeJS.Platform): number => (platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))

/** The thrown value's own `code` and `syscall`, each only when it is a string. */
function causeOf(error: unknown): ImportIoCause {
  const field = (key: string): string | null => {
    const value = typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[key] : undefined
    return typeof value === 'string' ? value : null
  }
  return { code: field('code'), syscall: field('syscall') }
}

/** A valid line as G0's trimming left it (the CR dropped, outer blanks trimmed), beside its three fields (T6.10a). */
export interface LastResultText {
  readonly text: string
  readonly line: LastResultLine
}

/** One line by G0's rules and §5.3's, or null: one CR at its end removed first, then the byte and length rules. */
function parseLine(raw: Buffer): LastResultText | null {
  const line = raw.length > 0 && raw[raw.length - 1] === 0x0d ? raw.subarray(0, raw.length - 1) : raw
  if (line.length > LINE_MAX_BYTES) return null
  for (const byte of line) if (byte !== 0x09 && (byte < 0x20 || byte > 0x7e)) return null
  const text = line.toString('latin1').replace(/^[ \t]+|[ \t]+$/g, '')
  if (text === '') return null
  const fields = text.split(/[ \t]+/)
  if (fields.length < 3) return null
  const [code, version, token] = fields as [string, string, string]
  if (!CODE.test(code) || version.length > FIELD_MAX_BYTES || parseSemver(version) === null || token.length > FIELD_MAX_BYTES) return null
  return { text, line: { code, version, token } }
}

/**
 * The valid lines of the bytes a read took (`window`: the file's last 65,536 bytes; `cut`: the file is longer, so
 * everything up to and including the window's first LF is dropped), in file order.
 */
function validLinesOf(window: Buffer, cut: boolean): LastResultText[] {
  let bytes = window
  if (cut) {
    const lf = bytes.indexOf(0x0a)
    if (lf < 0) return []
    bytes = bytes.subarray(lf + 1)
  }
  const valid: LastResultText[] = []
  for (let start = 0; start <= bytes.length; ) {
    const lf = bytes.indexOf(0x0a, start)
    const end = lf < 0 ? bytes.length : lf
    const parsed = parseLine(bytes.subarray(start, end))
    if (parsed !== null) valid.push(parsed)
    if (lf < 0) break
    start = lf + 1
  }
  return valid
}

/** The same file the lstat saw (device and file id), a regular file, still with one name. */
const sameFile = (named: LastResultStats, opened: LastResultStats): boolean =>
  opened.isFile() && opened.nlink <= 1n && opened.ino === named.ino && opened.dev === named.dev

async function closeQuietly(handle: LastResultFileHandle): Promise<void> {
  try {
    await handle.close()
  } catch {
    // The answer is already decided.
  }
}

/**
 * What a checked read of one file found (T6.10a; record §5.9 V7, "Every file the builder opens"): what `read` made of
 * the open file; `absent` (the `lstat` answered ENOENT); `not-a-file` (a link, anything but a regular file, a file with a
 * second name, or an open file that is not the one the `lstat` saw); `failed` (any other call that failed, `read`'s own
 * throw included).
 */
export type CheckedRead<T> =
  | { readonly kind: 'read'; readonly value: T }
  | { readonly kind: 'absent' }
  | { readonly kind: 'not-a-file' }
  | { readonly kind: 'failed'; readonly cause: ImportIoCause }

/**
 * The one checked open of this module (Q3): `lstat` at `path`, never through a link (a regular file with one name, else
 * `not-a-file`, never opened); the open read-only, with O_NOFOLLOW and O_NONBLOCK on macOS and Linux; the descriptor's
 * `stat`, which must be the same file the `lstat` saw, still with one name; then `read` on the open file and its size;
 * then the close, whatever came before. Never throws.
 */
export async function readCheckedFile<T>(
  path: string,
  fs: LastResultFileSystem,
  platform: NodeJS.Platform,
  read: (handle: LastResultFileHandle, size: number) => Promise<T>
): Promise<CheckedRead<T>> {
  let handle: LastResultFileHandle
  let named: LastResultStats
  try {
    named = await fs.lstat(path)
  } catch (error) {
    const cause = causeOf(error)
    return cause.code === 'ENOENT' ? { kind: 'absent' } : { kind: 'failed', cause }
  }
  if (named.isSymbolicLink() || !named.isFile() || named.nlink > 1n) return { kind: 'not-a-file' }
  try {
    handle = await fs.open(path, constants.O_RDONLY | posixFlags(platform))
  } catch (error) {
    return { kind: 'failed', cause: causeOf(error) }
  }
  try {
    const opened = await handle.stat()
    if (!sameFile(named, opened)) return { kind: 'not-a-file' }
    return { kind: 'read', value: await read(handle, Number(opened.size)) }
  } catch (error) {
    return { kind: 'failed', cause: causeOf(error) }
  } finally {
    await closeQuietly(handle)
  }
}

/** Up to `max` bytes of an open file of `size` bytes: its last ones (`end`, an append-only file, G0) or its first ones
 *  (`start`, any other text file), with whether the file is longer than what was read. */
export async function readWindow(handle: LastResultFileHandle, size: number, from: 'end' | 'start', max: number = LAST_RESULT_WINDOW_BYTES): Promise<{ bytes: Buffer; cut: boolean }> {
  const window = Buffer.alloc(Math.min(max, size))
  const first = from === 'end' ? size - window.length : 0
  let got = 0
  while (got < window.length) {
    const { bytesRead } = await handle.read(window, got, window.length - got, first + got)
    if (!(bytesRead > 0)) break
    got += bytesRead
  }
  return { bytes: window.subarray(0, got), cut: size > max }
}

/** The valid lines of an append-only file's window read (the last 65,536 bytes, the first partial line dropped). */
async function readValidLines(path: string, fs: LastResultFileSystem, platform: NodeJS.Platform): Promise<LastResultText[] | null> {
  const read = await readCheckedFile(path, fs, platform, (handle, size) => readWindow(handle, size, 'end'))
  return read.kind === 'read' ? validLinesOf(read.value.bytes, read.value.cut) : null
}

/**
 * The last valid line of the file at `path` (`last-result.txt`, or `last-result.seen` read by the same rules), or null:
 * no file, a link, a file with a second name or anything but a regular file at the name, no valid line, or a read that
 * failed. Never throws.
 */
export async function readLastValidLine(path: string, fs: LastResultFileSystem, platform: NodeJS.Platform): Promise<LastResultLine | null> {
  return (await readValidLines(path, fs, platform))?.at(-1)?.line ?? null
}

/**
 * The last `count` valid lines of the file at `path`, oldest first, each as G0's trimming left it beside its three
 * fields (record §5.9 `Last update results`; T6.10a): the same line rule, window read and file checks as
 * `readLastValidLine`, so the last of them is the line that reader gives. Empty where it gives null. Never throws.
 */
export async function readLastValidLines(path: string, fs: LastResultFileSystem, platform: NodeJS.Platform, count: number): Promise<LastResultText[]> {
  if (!(count > 0)) return []
  return (await readValidLines(path, fs, platform))?.slice(-count) ?? []
}

/** Whether `line` marks `version` (§4.5 "Marks <v>"): its version equals it byte for byte and its code is no success. */
export function marksVersion(line: LastResultLine | null, version: string): boolean {
  return line !== null && line.version === version && !SUCCESS_CODES.has(line.code)
}

/** The commit's step's answer: nothing marked, the line appended (with its token), or the append that failed. */
export type ClearEnd =
  | { readonly kind: 'not-marked' }
  | { readonly kind: 'cleared'; readonly token: string }
  | { readonly kind: 'failed'; readonly cause: ImportIoCause | null }

/** A failure that threw nothing (a write that moved fewer bytes, a file that is not the one the lstat saw). */
const NOTHING_THROWN = Symbol('nothing thrown')

/** One append of `bytes` to the file at `path`, opened as update.log is, then an fsync. Throws on any failure. */
async function appendOnce(path: string, bytes: Buffer, fs: LastResultFileSystem, platform: NodeJS.Platform): Promise<void> {
  let named: LastResultStats | null
  try {
    named = await fs.lstat(path)
  } catch (error) {
    if (causeOf(error).code !== 'ENOENT') throw error
    named = null
  }
  if (named !== null && (named.isSymbolicLink() || !named.isFile() || named.nlink > 1n)) throw NOTHING_THROWN
  const handle = await fs.open(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | posixFlags(platform))
  try {
    const opened = await handle.stat()
    if (named !== null ? !sameFile(named, opened) : !opened.isFile() || opened.nlink > 1n) throw NOTHING_THROWN
    const { bytesWritten } = await handle.write(bytes, 0, bytes.length)
    if (bytesWritten !== bytes.length) throw NOTHING_THROWN
    await handle.sync()
  } finally {
    await closeQuietly(handle)
  }
}

/**
 * The commit's `cleared` step (§4.5 "The commit", "The cleared line"; §5.7 "A re-import clears the mark"): when
 * `updates/last-result.txt` in `updatesDir` marks `version`, appends `cleared <version> <token>`; else appends nothing.
 * A read that finds no mark (no file, a link, a second name, a read that failed for a moment) appends nothing: the update
 * can then stay marked until a later re-import (a recorded limit). Never throws.
 */
export async function clearMarkOf(updatesDir: string, version: string, fs: LastResultFileSystem, platform: NodeJS.Platform): Promise<ClearEnd> {
  const file = join(updatesDir, LAST_RESULT_FILE)
  const last = await readLastValidLine(file, fs, platform)
  if (!marksVersion(last, version)) return { kind: 'not-marked' }
  const seen = await readLastValidLine(join(updatesDir, LAST_RESULT_SEEN_FILE), fs, platform)
  const avoid = new Set([last!.token, ...(seen === null ? [] : [seen.token])])
  let token = randomBytes(TOKEN_BYTES).toString('hex')
  while (avoid.has(token)) token = randomBytes(TOKEN_BYTES).toString('hex')
  try {
    await appendOnce(file, Buffer.from(`\ncleared ${version} ${token}\n`, 'latin1'), fs, platform)
    return { kind: 'cleared', token }
  } catch (error) {
    return { kind: 'failed', cause: error === NOTHING_THROWN ? null : causeOf(error) }
  }
}

// ---- P7's reads and its one line (app-update T7.1 part A; record §5.4 (b), (d); §5.7 "'Restart and update' offered")
//
// The hand-off (handoff.ts) and `status`'s `offer` read the file through these, one function each, so the channel and
// the offer can never disagree: the failed-hand-off count, the offered test's reading of the last valid line (by the
// record's words, never `marksVersion`, which the import's `cleared` step keeps using), and the helper-blocked line
// (cap (b)'s, and the hand-off's after a failed spawn or a missing acknowledgement: T7.1 part A2).

/** This computer and boot (record §5.3 `os`, `boot`): the system token and the boot time in epoch seconds. */
export interface ThisComputer {
  readonly os: string
  readonly boot: number
}

/** Two boots are the same boot when they lie at most this many seconds apart (§5.4 (a): exactly 300 counts). */
export const SAME_BOOT_SECONDS = 300
const HELPER_BLOCKED = 'helper-blocked'
const BOOT_FIELD = /^[0-9]{1,12}$/

/**
 * Whether a valid line names this computer and boot (O-4's test): its first `os=` field is this system's token and its
 * first `boot=` field (1 to 12 decimal digits) lies within SAME_BOOT_SECONDS of this boot. A line with no `os` or no
 * `boot` field names no computer.
 */
export function namesThisComputer(line: LastResultText, computer: ThisComputer): boolean {
  const fields = line.text.split(/[ \t]+/).slice(3)
  const os = fields.find((field) => field.startsWith('os='))?.slice('os='.length)
  const boot = fields.find((field) => field.startsWith('boot='))?.slice('boot='.length)
  if (os === undefined || boot === undefined || !BOOT_FIELD.test(boot)) return false
  return os === computer.os && Math.abs(Number(boot) - computer.boot) <= SAME_BOOT_SECONDS
}

/** A `helper-blocked` line of `version`, of this computer and boot. */
const blocksHere = (line: LastResultText, version: string, computer: ThisComputer): boolean =>
  line.line.code === HELPER_BLOCKED && line.line.version === version && namesThisComputer(line, computer)

/**
 * Every valid line of `updates/last-result.txt` in `updatesDir`, oldest first, from the window G0 reads (the same read
 * as readLastValidLine); empty when there is no file or the read failed (absent for that read). Never throws.
 */
export async function readLastResultLines(updatesDir: string, fs: LastResultFileSystem, platform: NodeJS.Platform): Promise<LastResultText[]> {
  return (await readValidLines(join(updatesDir, LAST_RESULT_FILE), fs, platform)) ?? []
}

/** The hand-off's read of `last-result.txt` for its count: the valid lines, or the read that failed. */
export type LastResultCountRead = { readonly kind: 'lines'; readonly lines: readonly LastResultText[] } | { readonly kind: 'failed'; readonly cause: ImportIoCause }

/**
 * `updates/last-result.txt` in `updatesDir` as the hand-off's count and the offer read it (§5.4 (d), §5.7 "'Restart and
 * update' offered"): its valid lines by the same read as readLastResultLines; no file, or anything at the name but a
 * regular file with one name, is no line (G0); a read that fails otherwise proves nothing (`failed`: the owner's answer
 * of 2026-12-11, the call refuses UPD-CANT-WRITE-DRIVE at the count's step and nothing is offered). Never throws.
 */
export async function readLastResultForCount(updatesDir: string, fs: LastResultFileSystem, platform: NodeJS.Platform): Promise<LastResultCountRead> {
  const read = await readCheckedFile(join(updatesDir, LAST_RESULT_FILE), fs, platform, (handle, size) => readWindow(handle, size, 'end'))
  if (read.kind === 'read') return { kind: 'lines', lines: validLinesOf(read.value.bytes, read.value.cut) }
  if (read.kind === 'failed' && read.cause.code !== 'ENOENT') return { kind: 'failed', cause: read.cause }
  return { kind: 'lines', lines: [] }
}

/**
 * The failed-hand-off count (§5.4 (d)): going back from the last valid line, the number of consecutive valid lines
 * that are `helper-blocked`, name `version` and this computer and boot; the first valid line that is anything else
 * (another code, version, computer or boot, a `cleared`, a line that names no computer) stops it.
 */
export function failedHandoffCount(lines: readonly LastResultText[], version: string, computer: ThisComputer): number {
  let count = 0
  for (let i = lines.length - 1; i >= 0 && blocksHere(lines[i]!, version, computer); i--) count++
  return count
}

/**
 * "'Restart and update' offered"'s reading of the last valid line (§5.7, by its words): whether that line holds
 * `version` back. It names the version with a code outside `applied` and `cleared`, and is neither a `synced-folder`
 * line nor a `helper-blocked` one: a `helper-blocked` line of another computer or boot, or one that names no computer,
 * does not count as naming it, and one of this computer and boot is the failed-hand-off count's (1 or 2 still offer,
 * 3 offers nothing), never this test's.
 */
export function lastLineHoldsBack(lines: readonly LastResultText[], version: string): boolean {
  const last = lines.at(-1)
  if (last === undefined || last.line.version !== version) return false
  const code = last.line.code
  return !SUCCESS_CODES.has(code) && code !== 'synced-folder' && code !== HELPER_BLOCKED
}

/** A `helper-blocked` line's append: appended, not needed (cap (b)'s only: the last valid line already is it), or the
 *  append failed. */
export type HelperBlockedEnd = { readonly kind: 'appended' | 'not-needed' } | { readonly kind: 'failed'; readonly cause: ImportIoCause | null }

/**
 * Cap (b)'s line (§5.4 (b)): appends `helper-blocked <version> <token> os=<os> boot=<boot>` to `updates/last-result.txt`
 * unless the last valid line already is this version's `helper-blocked` of this computer and boot; a line of this
 * version from another computer or an earlier boot does not stop it. The token as the `cleared` line's is drawn. The
 * file opened as update.log is, one write of LF, the line, LF, then an fsync. Never throws. `mode` `back` (P8, T7.5b:
 * §5.4 "After a failed spawn" (P8 adds), §5.8 "F-20 (P8 adds)") appends the field `mode=back` after `boot=`: a "Continue
 * going back" run's line.
 */
export function appendHelperBlocked(
  updatesDir: string,
  version: string,
  computer: ThisComputer,
  fs: LastResultFileSystem,
  platform: NodeJS.Platform,
  mode: 'forward' | 'back' = 'forward'
): Promise<HelperBlockedEnd> {
  return appendBlockedLine(updatesDir, version, computer, fs, platform, true, mode)
}

/**
 * The hand-off's line after a failed spawn or a missing acknowledgement (§5.4 (d): "every failed spawn and every missing
 * acknowledgement appends one such line, with no 'unless'", that test being (b)'s alone; T7.1 A2 review, major 1): the
 * same line, token and write as appendHelperBlocked's, appended every time, so the failed-hand-off count passes 1.
 * Never throws; never answers `not-needed`. `mode` `back`: a `back` hand-off's or a "Continue going back" run's line, with
 * `mode=back` after `boot=` (P8, T7.5b), as appendHelperBlocked's.
 */
export function appendFailedHandoffLine(
  updatesDir: string,
  version: string,
  computer: ThisComputer,
  fs: LastResultFileSystem,
  platform: NodeJS.Platform,
  mode: 'forward' | 'back' = 'forward'
): Promise<HelperBlockedEnd> {
  return appendBlockedLine(updatesDir, version, computer, fs, platform, false, mode)
}

async function appendBlockedLine(
  updatesDir: string,
  version: string,
  computer: ThisComputer,
  fs: LastResultFileSystem,
  platform: NodeJS.Platform,
  unlessLastIsIt: boolean,
  mode: 'forward' | 'back'
): Promise<HelperBlockedEnd> {
  const file = join(updatesDir, LAST_RESULT_FILE)
  const lines = (await readValidLines(file, fs, platform)) ?? []
  const last = lines.at(-1)
  if (unlessLastIsIt && last !== undefined && blocksHere(last, version, computer)) return { kind: 'not-needed' }
  const seen = await readLastValidLine(join(updatesDir, LAST_RESULT_SEEN_FILE), fs, platform)
  const avoid = new Set([...(last === undefined ? [] : [last.line.token]), ...(seen === null ? [] : [seen.token])])
  let token = randomBytes(TOKEN_BYTES).toString('hex')
  while (avoid.has(token)) token = randomBytes(TOKEN_BYTES).toString('hex')
  try {
    const back = mode === 'back' ? ' mode=back' : ''
    await appendOnce(file, Buffer.from(`\n${HELPER_BLOCKED} ${version} ${token} os=${computer.os} boot=${computer.boot}${back}\n`, 'latin1'), fs, platform)
    return { kind: 'appended' }
  } catch (error) {
    return { kind: 'failed', cause: error === NOTHING_THROWN ? null : causeOf(error) }
  }
}
