// The start confirmation's module (app-update F-22; docs/app-updates.md §5.7 "The confirmation module", table B.8; T7.5a,
// with T7.11's "no confirmation while `applying/` exists"). Part A1 holds its one reader of `updates/unconfirmed.txt`,
// which the support copy's `Unconfirmed` field calls (support-details.ts, §5.9) and the confirmation at window up will
// call (part A2), so the two never read the file differently (R-8 (g)).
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
// junction to its folder, and the descriptor is not the file the `lstat` saw, so `not-a-file`.
//
// It imports no Electron and takes nothing from node:fs: every call is the `StagingContext`'s it is handed. It writes
// nothing, holds no path in its answer, logs nothing and never throws.

import { join } from 'node:path'
import { readCheckedFile, readWindow } from './last-result'
import type { StagingContext } from './staging'
import { parseSemver } from './version'

/** The file's name in `updates/` (§5.2). */
const UNCONFIRMED_FILE = 'unconfirmed.txt'
/** G0: a reader ignores a line over 1,024 bytes, counted after its trimming. */
const LINE_MAX_BYTES = 1_024
/** §5.1: a version is at most 64 bytes, and a reader accepts a token of at most 64. */
const FIELD_MAX_BYTES = 64

/** `updates/unconfirmed.txt` as its one reader found it (record §5.7 "The confirmation module"). */
export type UnconfirmedRead =
  | { readonly kind: 'absent' }
  | { readonly kind: 'read-failed' }
  | { readonly kind: 'not-a-file' }
  | { readonly kind: 'damaged' }
  | { readonly kind: 'version'; readonly version: string; readonly token: string }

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
 * §5.3's rule after G0 through the context's calls. Never throws.
 */
export async function readUnconfirmed(ctx: StagingContext, updatesDir: string): Promise<UnconfirmedRead> {
  const read = await readCheckedFile(join(updatesDir, UNCONFIRMED_FILE), ctx.fs, ctx.platform, (handle, size) => readWindow(handle, size, 'start'))
  if (read.kind === 'absent') return { kind: 'absent' }
  if (read.kind === 'failed') return { kind: 'read-failed' }
  if (read.kind === 'not-a-file') return { kind: 'not-a-file' }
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
