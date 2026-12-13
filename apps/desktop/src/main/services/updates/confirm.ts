// The start confirmation's module (app-update F-22; docs/app-updates.md §5.7 "The confirmation module", table B.8; T7.5a,
// with T7.11's "no confirmation while `applying/` exists"). It holds the one reader of `updates/unconfirmed.txt` (part
// A1), which the support copy's `Unconfirmed` field calls (support-details.ts, §5.9) and the confirmation calls, so the
// two never read the file differently (R-8 (g)); and the confirmation at window up with the stale and damaged rule (part
// A2), which the update service runs once per process (its latch, its wait for step (1)'s removal, and who runs it are
// the service's: §5.7 "When an app confirms").
//
// The read (§5.3 "`unconfirmed.txt`" and the rule for `unconfirmed.txt` and `launch-count.txt`; §5.1 G0; §5.9
// `Unconfirmed`): through last-result.ts's one checked open (`readCheckedFile`): `lstat`, never through a link, a regular
// file with one name, opened read-only with O_NOFOLLOW and O_NONBLOCK on macOS and Linux, the same file on its
// descriptor; its first 65,536 bytes. A line is the bytes between two LFs (the last may end without one); one CR at its
// end is removed; G0's two rules then skip a line before "the first non-empty line" is taken: a line holding a byte
// outside 0x20-0x7E and TAB, and a line over 1,024 bytes after the trimming (spaces and TABs at both ends); empty lines
// are skipped. The first line left decides, and later lines are never read: valid when it has two or more fields (split
// at runs of spaces and TABs), the first a SemVer 2.0.0 version of at most 64 bytes, the second a token of at most 64
// bytes; the rest of the line is ignored.
//
// The answer has five kinds, so a caller can tell apart what the support field prints alike: `absent` (only when the
// `lstat` answers ENOENT: no entry at the name); `read-failed` (any other call that failed: an `lstat` that failed
// otherwise, the open, the descriptor's `stat` or a read, an open that finds the file gone included; G0 counts it absent
// for that read, and nothing may be deleted because of it, §5.3); `not-a-file` (anything `readCheckedFile` refuses as no
// regular file: a folder or a link by the `lstat`, a regular file with a second name, and a file that is not the one the
// `lstat` saw, as when it was replaced between the `lstat` and the open: never read, never deleted, confirms nothing,
// §5.7 "`unconfirmed.txt` is stale" and §5.9 V7); `damaged` (the first line left is not valid, or no line is left, an
// empty file included); `version` (the first two fields). A link swapped in between the `lstat` and the open answers by
// system: on macOS and Linux O_NOFOLLOW fails the open with ELOOP, so `read-failed`; on Windows the open follows a
// junction to its folder, and the descriptor is not the file the `lstat` saw, so `not-a-file`. Only the confirmation
// passes `shortReadFails` (§5.7 "`unconfirmed.txt` is stale", S2): a read that returns fewer bytes than the file's size,
// up to the 65,536 read, is then `read-failed`; the support field reads the bytes it got, as before.
//
// The confirmation (§5.7, the rows from "`applying/` exists" to "A write that fails"): `applying/` present by an
// `lstat` that does not answer ENOENT means nothing (T7.11); else the one read decides both rows. `version` equal to
// the running version byte for byte: the marker
// `updates/confirmed/<V>_<os>`, then (only when newly made) the `confirmed` line and the caller's `UPD-UPDATED` and
// `update_applied`, then the count files, then `unconfirmed.txt` once every system with a root artifact has its marker.
// Another version, or `damaged`: the stale rule (no root artifact of any system carries the version, no root `*.app`, no
// artifact in `updates/previous/` carries it), then the count files, `unconfirmed.txt`, and the `unconfirmed-stale`
// line. A write that fails ends the run (what was done stands); an append that fails loses only its line. Both lines
// take their version through `handoffLogVersion`.
//
// It imports no Electron and takes nothing from node:fs: every call is the `StagingContext`'s it is handed, and the
// root's apps and the appender are the caller's. The reader writes nothing, holds no path in its answer, logs nothing
// and never throws; the confirmation never throws either.

import { join } from 'node:path'
import { rootArtifactOf, type DriveSystem, type RootApp } from './drive-release'
import { LAST_RESULT_WINDOW_BYTES, readCheckedFile, readWindow } from './last-result'
import { foldMemberName } from './member-name'
import type { StagingContext, StagingFileHandle, StagingStats } from './staging'
import { handoffLogVersion, type UpdateLogField } from './update-log'
import { parseSemver } from './version'

/** The file's name in `updates/` (§5.2). */
const UNCONFIRMED_FILE = 'unconfirmed.txt'
/** G0: a reader ignores a line over 1,024 bytes, counted after its trimming. */
const LINE_MAX_BYTES = 1_024
/** §5.1: a version is at most 64 bytes, and a reader accepts a token of at most 64. */
const FIELD_MAX_BYTES = 64
/** §5.2's folders the confirmation reads or writes in `updates/`. */
const APPLYING_FOLDER = 'applying'
const CONFIRMED_FOLDER = 'confirmed'
const PREVIOUS_FOLDER = 'previous'
/** `launch-count.txt` and every `launch-count-*.txt` (the star matches any characters, line ends included), matched
 *  after the ASCII case fold (§5.7 "`unconfirmed.txt` is stale"; the confirm golden's addendum, review m-2). */
const COUNT_FILE = /^launch-count(?:-.*)?\.txt$/s

/** `updates/unconfirmed.txt` as its one reader found it (record §5.7 "The confirmation module"). */
export type UnconfirmedRead =
  | { readonly kind: 'absent' }
  | { readonly kind: 'read-failed' }
  | { readonly kind: 'not-a-file' }
  | { readonly kind: 'damaged' }
  | { readonly kind: 'version'; readonly version: string; readonly token: string }

/** The reader's one option: `shortReadFails`, passed by the confirmation only (S2). */
export interface UnconfirmedReadOptions {
  readonly shortReadFails?: boolean
}

// Private copies (T7.5a A1: no helper is exported from support-details.ts): `isPrintable`, the part of `trimmed` this
// reader needs (the blanks; its LF and CR steps never apply here: no line holds an LF, and a line that still holds a CR
// fails the byte rule first), and `linesOf` without its cut (the window is the file's start).

const isPrintable = (byte: number): boolean => byte >= 0x20 && byte <= 0x7e

/** G0's trimming of spaces and TABs at both ends. */
function trimBlanks(b: Buffer): Buffer {
  let start = 0
  let end = b.length
  while (start < end && (b[start] === 0x20 || b[start] === 0x09)) start++
  while (end > start && (b[end - 1] === 0x20 || b[end - 1] === 0x09)) end--
  return b.subarray(start, end)
}

/** The lines of the bytes read from the file's start, split at LF. */
function linesOf(b: Buffer): Buffer[] {
  const lines: Buffer[] = []
  for (let start = 0; start <= b.length; ) {
    const lf = b.indexOf(0x0a, start)
    lines.push(b.subarray(start, lf < 0 ? b.length : lf))
    if (lf < 0) break
    start = lf + 1
  }
  return lines
}

/**
 * `updates/unconfirmed.txt` under `updatesDir` (the drive's `updates/`, found a real folder by the caller), read by
 * §5.3's rule after G0 through the context's calls. With `shortReadFails`, a read short of the file's size (up to the
 * 65,536 bytes read) is `read-failed`. Never throws.
 */
export async function readUnconfirmed(ctx: StagingContext, updatesDir: string, options: UnconfirmedReadOptions = {}): Promise<UnconfirmedRead> {
  const read = await readCheckedFile(join(updatesDir, UNCONFIRMED_FILE), ctx.fs, ctx.platform, async (handle, size) => {
    const window = await readWindow(handle, size, 'start')
    return { bytes: window.bytes, short: window.bytes.length < Math.min(size, LAST_RESULT_WINDOW_BYTES) }
  })
  if (read.kind === 'absent') return { kind: 'absent' }
  if (read.kind === 'failed') return { kind: 'read-failed' }
  if (read.kind === 'not-a-file') return { kind: 'not-a-file' }
  if (read.value.short && options.shortReadFails === true) return { kind: 'read-failed' }
  for (const raw of linesOf(read.value.bytes)) {
    const line = raw.length > 0 && raw[raw.length - 1] === 0x0d ? raw.subarray(0, -1) : raw
    if (!line.every((byte) => byte === 0x09 || isPrintable(byte))) continue
    const b = trimBlanks(line)
    if (b.length > LINE_MAX_BYTES || b.length === 0) continue
    const fields = b.toString('latin1').split(/[ \t]+/)
    const [version, token] = fields
    if (fields.length >= 2 && version!.length <= FIELD_MAX_BYTES && parseSemver(version) !== null && token!.length <= FIELD_MAX_BYTES) {
      return { kind: 'version', version: version!, token: token! }
    }
    return { kind: 'damaged' }
  }
  return { kind: 'damaged' }
}

// ---- the confirmation at window up (part A2)

/** What the service hands the confirmation: the drive's `updates/` (found a real folder by `findUpdates` right before),
 *  the running app's version and system, and the calls it may make beyond the context's. */
export interface StartConfirmation {
  readonly ctx: StagingContext
  readonly updatesDir: string
  /** The running app's version (V): the marker's name and the `confirmed` line's, never the file's. */
  readonly running: string
  /** The running app's system, as the marker's name spells it (§5.1). */
  readonly system: DriveSystem
  /** `rootApps(root)`: throws when the root cannot be listed (which decides nothing about root artifacts). */
  readonly apps: () => readonly RootApp[]
  /** The registered appender: true when the line was written; never throws. */
  readonly append: (event: 'confirmed' | 'unconfirmed-stale', fields: readonly UpdateLogField[]) => boolean
  /** `UPD-UPDATED` and `update_applied`, right after the `confirmed` line of a newly made marker; never rejects. */
  readonly newlyConfirmed: () => Promise<void>
}

/** A call's own `code`, when it threw one. */
const codeOf = (error: unknown): unknown => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined)

/** The `lstat` at `path`: its stats, `absent` (ENOENT) or `failed` (any other failure). */
async function lstatAt(ctx: StagingContext, path: string): Promise<StagingStats | 'absent' | 'failed'> {
  try {
    return await ctx.fs.lstat(path)
  } catch (error) {
    return codeOf(error) === 'ENOENT' ? 'absent' : 'failed'
  }
}

/** The root's apps, or null when the root cannot be listed. */
function appsOf(input: StartConfirmation): readonly RootApp[] | null {
  try {
    return input.apps()
  } catch {
    return null
  }
}

/** The count files (`launch-count.txt`, `launch-count-*.txt`, by the fold), each removed in no fixed order: false when
 *  `updates/` cannot be listed or a removal fails (a name already gone counts as removed). */
async function removeCountFiles(ctx: StagingContext, updatesDir: string): Promise<boolean> {
  let names: string[]
  try {
    names = await ctx.fs.readdir(updatesDir)
  } catch {
    return false
  }
  for (const name of names) {
    if (!COUNT_FILE.test(foldMemberName(name))) continue
    try {
      await ctx.fs.unlink(join(updatesDir, name))
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') return false
    }
  }
  return true
}

/** The marker `confirmed/<V>_<os>`, made when no entry of any kind stands at its name: `made`, `there`, or `failed` (a
 *  write that failed, or anything but a folder at `updates/confirmed`, which is never written through). */
async function makeMarker(input: StartConfirmation): Promise<'made' | 'there' | 'failed'> {
  const { ctx } = input
  const folder = join(input.updatesDir, CONFIRMED_FOLDER)
  const at = await lstatAt(ctx, folder)
  if (at === 'failed') return 'failed'
  if (at === 'absent') {
    try {
      await ctx.fs.mkdir(folder)
    } catch {
      return 'failed'
    }
  } else if (at.isSymbolicLink() || !at.isDirectory()) return 'failed'
  const marker = join(folder, `${input.running}_${input.system}`)
  const there = await lstatAt(ctx, marker)
  if (there === 'failed') return 'failed'
  if (there !== 'absent') return 'there'
  let handle: StagingFileHandle
  try {
    // O_CREAT | O_EXCL: an entry that stands at the name by now, a dangling link included, is never opened.
    handle = await ctx.fs.open(marker, 'wx')
  } catch (error) {
    return codeOf(error) === 'EEXIST' ? 'there' : 'failed'
  }
  try {
    await handle.close()
  } catch {
    /* the empty file stands: it was made */
  }
  return 'made'
}

/** Every system with a root artifact has its `confirmed/<V>_<that os>` (an entry of any kind): false when one lacks it,
 *  the root cannot be listed, or an `lstat` fails other than with ENOENT. */
async function everySystemConfirmed(input: StartConfirmation): Promise<boolean> {
  const apps = appsOf(input)
  if (apps === null) return false
  for (const system of new Set(apps.map((app) => app.system))) {
    const at = await lstatAt(input.ctx, join(input.updatesDir, CONFIRMED_FOLDER, `${input.running}_${system}`))
    if (at === 'absent' || at === 'failed') return false
  }
  return true
}

/** §5.7 "`unconfirmed.txt` names this app's version `V`", in the row's order. */
async function confirmRow(input: StartConfirmation): Promise<void> {
  const marker = await makeMarker(input)
  if (marker === 'failed') return
  if (marker === 'made') {
    input.append('confirmed', [['version', handoffLogVersion(input.running)]])
    await input.newlyConfirmed()
  }
  if (!(await removeCountFiles(input.ctx, input.updatesDir))) return
  if (!(await everySystemConfirmed(input))) return
  try {
    await input.ctx.fs.unlink(join(input.updatesDir, UNCONFIRMED_FILE))
  } catch {
    /* a write that failed ends the run; the next start decides */
  }
}

/** `updates/previous/` holds an artifact that carries `version` by the root globs and case rule, or cannot be listed
 *  (which decides nothing, so the file is kept). A file's version is null when damaged: a listing then finds none. */
async function previousKeeps(input: StartConfirmation, version: string | null): Promise<boolean> {
  const { ctx } = input
  const previous = join(input.updatesDir, PREVIOUS_FOLDER)
  const at = await lstatAt(ctx, previous)
  if (at === 'absent') return false
  if (at === 'failed' || at.isSymbolicLink() || !at.isDirectory()) return true
  let names: string[]
  try {
    names = await ctx.fs.readdir(previous)
  } catch {
    return true
  }
  if (version === null) return false
  for (const name of names) {
    if (rootArtifactOf(name, 'file')?.version !== version) continue
    const entry = await lstatAt(ctx, join(previous, name))
    if (entry === 'absent') continue
    if (entry === 'failed') return true
    if (entry.isFile() && !entry.isSymbolicLink()) return true
  }
  return false
}

/** §5.7 "`unconfirmed.txt` is stale" for a valid file of another version (`version`) or a damaged one (null). */
async function staleRow(input: StartConfirmation, version: string | null): Promise<void> {
  const apps = appsOf(input)
  if (apps === null) return
  if (apps.some((app) => app.kind === 'folder')) return
  if (version !== null && apps.some((app) => app.version === version)) return
  if (await previousKeeps(input, version)) return
  if (!(await removeCountFiles(input.ctx, input.updatesDir))) return
  try {
    await input.ctx.fs.unlink(join(input.updatesDir, UNCONFIRMED_FILE))
  } catch {
    return
  }
  input.append('unconfirmed-stale', [
    ['version', handoffLogVersion(version)],
    ['reason', version === null ? 'damaged' : 'stale']
  ])
}

/**
 * The confirmation at window up (§5.7, the rows from "`applying/` exists" to "A write that fails"), for a start the
 * caller found to be the drive's own app, not older than the drive, with a prepared drive whose `updates/` is a real
 * folder, after step (1)'s removal. Never throws.
 */
export async function confirmStart(input: StartConfirmation): Promise<void> {
  try {
    if ((await lstatAt(input.ctx, join(input.updatesDir, APPLYING_FOLDER))) !== 'absent') return
    const read = await readUnconfirmed(input.ctx, input.updatesDir, { shortReadFails: true })
    if (read.kind === 'version' && read.version === input.running) await confirmRow(input)
    else if (read.kind === 'version') await staleRow(input, read.version)
    else if (read.kind === 'damaged') await staleRow(input, null)
  } catch {
    /* a call that threw ends the run: what was done stands, and the next start decides */
  }
}
