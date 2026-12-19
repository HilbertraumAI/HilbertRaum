// The outcome notices and the notice channel's reads and write (app-update T7.9 part A; F-20, F-14's seventh channel;
// docs/app-updates.md §5.7 "`updates:status`'s PR-7b fields" (`outcome`), "'Last update attempt'", "The outcome notices'
// buttons" (`params.retry`), "The notice channel"; §5.3 `last-result.seen`; §5.8 table B.9; §5.1 G0).
//
// `outcomeOf` and `lastAttemptOf` are pure over the valid lines of the one read of `updates/last-result.txt` that the
// offer makes (last-result.ts's readLastResultForCount: G0's window and line rules, so never a second parser), over
// `last-result.seen`'s line (read by the same rules), and over what `status` already holds: the running version,
// `inProgress`, this computer and boot, and the offer. A `helper-blocked` line names this computer and boot by the
// offer's own test (last-result.ts's namesThisComputer). The service keeps the state: this module keeps none.
//
// `writeSeenLine` is the one write of `updates/last-result.seen` (the record's "The notice channel"): opened as
// update.log is (absent, or a regular file with one name; never through a link; O_NOFOLLOW and O_NONBLOCK on macOS and
// Linux) without truncating, checked on its descriptor, cut to 0 bytes, written in one write, then fsynced, so an open
// never cuts a file it has not checked. Through node:fs, as update-log.ts writes update.log: the staging calls the
// service is handed have no truncate. What is checked before the cut, on every system: an lstat of the name (absent, or
// a regular file with one name), the descriptor's stat (the file that lstat saw, still with one name; or, where the open
// created the file, a regular file with one name), and a second lstat of the name after the open (the same file as the
// descriptor). So the cut needs the name, before and after the open, and the descriptor to agree on one regular file
// with one name. On Windows, which has no O_NOFOLLOW, the open itself can follow a link that appeared at the name after
// the first lstat; the second lstat then finds the link, not the file opened, and the write is refused before any byte
// is cut or written. Not checked: a change of the name after the second lstat (the cut and the write then go to the file
// the descriptor holds, the one the name named at that lstat).
//
// It holds no path in any answer and logs nothing.

import { closeSync, constants, fstatSync, fsyncSync, ftruncateSync, lstatSync, openSync, writeSync, type BigIntStats } from 'node:fs'
import { join } from 'node:path'
import { sameShreddableFile } from '../workspace-vault'
import { LAST_RESULT_SEEN_FILE, namesThisComputer, readLastValidLines, type LastResultFileSystem, type LastResultText, type ThisComputer } from './last-result'
import type {
  GoBackOutcomeCode,
  NoticeArgument,
  UpdateLastAttempt,
  UpdateNoticeCode,
  UpdateOffer,
  UpdateOutcome,
  UpdateOutcomeCode
} from '../../../shared/updates/import-types'

/** The notice channel's codes in the record's order (§5.7 "The notice channel"): a `Record` over the union, so the
 *  compiler demands each code and refuses any other key. */
const NOTICE_CODES: Readonly<Record<UpdateNoticeCode, true>> = {
  'UPD-FILE-DAMAGED-ON-DRIVE': true,
  'UPD-POLICY-UNREADABLE': true,
  'UPD-AGE-REMINDER': true,
  'UPD-SUPPORT-ENDED': true,
  'UPD-SUPPORT-ENDED-LONG-AGO': true,
  'UPD-MAC-CACHE-COPY': true,
  'UPD-READY': true,
  'UPD-CONTINUE': true,
  'UPD-OLDER-THAN-DRIVE': true,
  'UPD-UPDATED': true,
  'UPD-FALLBACK': true,
  'UPD-FALLBACK-AGAIN': true,
  'UPD-WENT-BACK': true,
  'UPD-INCOMPLETE': true,
  'UPD-TIMEOUT': true,
  'UPD-IO-ERROR': true,
  'UPD-HELPER-BLOCKED': true,
  'UPD-BLOCKED': true,
  'UPD-RESTORED': true,
  'UPD-UNKNOWN-RESULT': true,
  'UPD-SYNCED-FOLDER': true,
  // P8 (T8.3; record §6.9 "The re-verification (2a)"): appended, so each code before it keeps its place.
  'UPD-APP-DAMAGED': true,
  // P8 (T7.5b; record §5.8 "F-20 (P8 adds)", §1.6 F-14): a reverse apply's four, appended in table B.9's order.
  'UPD-GO-BACK-BLOCKED': true,
  'UPD-GO-BACK-IO-ERROR': true,
  'UPD-GO-BACK-TIMEOUT': true,
  'UPD-GO-BACK-SYNCED': true
}

/** The 26 codes, frozen: the channel's argument check and the `notice` event's closed list (update-log.ts). */
export const UPDATE_NOTICE_CODES: readonly UpdateNoticeCode[] = Object.freeze(Object.keys(NOTICE_CODES) as UpdateNoticeCode[])

/** Whether `value` is one of the channel's codes, byte for byte (the table's own keys only). */
const isNoticeCode = (value: unknown): value is UpdateNoticeCode => typeof value === 'string' && Object.hasOwn(NOTICE_CODES, value)

/** §5.8 table B.9: each `last-result.txt` code release 1 knows and its notice (`applied` and `cleared` show none). Any
 *  other code gives UPD-UNKNOWN-RESULT. */
const NOTICE_OF_CODE: ReadonlyMap<string, Exclude<UpdateOutcomeCode, 'UPD-FALLBACK-AGAIN' | 'UPD-UNKNOWN-RESULT' | GoBackOutcomeCode> | null> = new Map([
  ['applied', null],
  ['cleared', null],
  ['fallback', 'UPD-FALLBACK'],
  ['went-back', 'UPD-WENT-BACK'],
  ['incomplete', 'UPD-INCOMPLETE'],
  ['timeout', 'UPD-TIMEOUT'],
  ['io-error', 'UPD-IO-ERROR'],
  ['synced-folder', 'UPD-SYNCED-FOLDER'],
  ['helper-blocked', 'UPD-HELPER-BLOCKED'],
  ['blocked', 'UPD-BLOCKED'],
  ['restored', 'UPD-RESTORED']
])

/** The fifteen outcome notices (a `Record` over the union, as above), for the channel's `closed`, which counts for them
 *  only on the line the last `status` answer carried: a go-back code as its forward twin's (P8, T7.5b; record §5.8
 *  "F-20 (P8 adds)": "a `closed` of one of these four writes `last-result.seen` as its forward twin's does"). */
const OUTCOME_CODES: Readonly<Record<UpdateOutcomeCode, true>> = {
  'UPD-FALLBACK': true,
  'UPD-FALLBACK-AGAIN': true,
  'UPD-WENT-BACK': true,
  'UPD-INCOMPLETE': true,
  'UPD-TIMEOUT': true,
  'UPD-IO-ERROR': true,
  'UPD-HELPER-BLOCKED': true,
  'UPD-BLOCKED': true,
  'UPD-RESTORED': true,
  'UPD-UNKNOWN-RESULT': true,
  'UPD-SYNCED-FOLDER': true,
  'UPD-GO-BACK-BLOCKED': true,
  'UPD-GO-BACK-IO-ERROR': true,
  'UPD-GO-BACK-TIMEOUT': true,
  'UPD-GO-BACK-SYNCED': true
}

export const isOutcomeCode = (code: UpdateNoticeCode): code is UpdateOutcomeCode => Object.hasOwn(OUTCOME_CODES, code)

/** The lines that count toward UPD-FALLBACK-AGAIN: a version rolled back by its start files or blocked. */
const ROLLED_BACK_LINES: ReadonlySet<string> = new Set(['fallback', 'blocked'])
const AGAIN_AT = 2

/** What `status` holds when it computes the outcome. */
export interface OutcomeFacts {
  /** The valid lines of the one read of `last-result.txt`, oldest first (none when it was absent or failed). */
  readonly lines: readonly LastResultText[]
  /** `last-result.seen`'s line after G0's trimming, or null. */
  readonly seen: string | null
  /** The running version's text (N-3: a `fallback` line naming it gives no outcome). */
  readonly running: string
  readonly inProgress: boolean
  readonly computer: ThisComputer
  /** The offer this status answer carries (`params.retry` of UPD-HELPER-BLOCKED). */
  readonly offer: UpdateOffer | null
  /** What tells a reverse apply's line from a forward one's (P8, T7.5b; record §5.8 "F-20 (P8 adds)"). */
  readonly reverse: ReverseFacts
}

/** "Go back"'s own test of `updates/previous/` (record §6.10 "When it is offered"): its target `<t>`, none, or a read
 *  that failed (go-back.ts's goBackTargetOf). */
export type GoBackTarget = { readonly kind: 'target'; readonly version: string } | { readonly kind: 'none' } | { readonly kind: 'failed' }

/** The reads §5.8 "F-20 (P8 adds)" tells a reverse apply's line by, beside the line itself. */
export interface ReverseFacts {
  /** `updates/previous/`'s target by "Go back"'s folder test (`io-error`, `synced-folder`; every go-back code's `to`). */
  readonly target: GoBackTarget
  /** Whether "Go back" is offered now (UPD-GO-BACK-BLOCKED's `params.retry`). */
  readonly goBackOffered: boolean
  /** `applying/handoff.txt`'s `mode` and its usable `to`, read while `updates/applying/` exists (`timeout`); null when
   *  none was read. */
  readonly applying: { readonly mode: 'forward' | 'back'; readonly to: string | null } | null
}

/** A `helper-blocked` line of a reverse apply (record §5.8 "F-20 (P8 adds)"): the first field after the line's first
 *  three that starts `mode=` reads `back`, byte for byte; any other value, or no such field, reads as a forward line. */
export function isBackLine(line: LastResultText): boolean {
  return line.text.split(/[ \t]+/).slice(3).find((field) => field.startsWith('mode=')) === 'mode=back'
}

/** How §5.8 "F-20 (P8 adds)" reads the line `last` against the running version: a reverse apply's, with its `to`, or a
 *  forward one's. A `helper-blocked` line by its `mode` field alone (`to`: the folder test's target, or null); `timeout`
 *  by `applying/handoff.txt`'s `mode`; `io-error` and `synced-folder` when they name the running version (byte for byte)
 *  while the folder test finds a target. */
function directionOf(last: LastResultText, running: string, reverse: ReverseFacts): { readonly mode: 'forward' | 'back'; readonly to: string | null } {
  const { code, version } = last.line
  const target = reverse.target.kind === 'target' ? reverse.target.version : null
  if (code === 'helper-blocked' && isBackLine(last)) return { mode: 'back', to: target }
  if (code === 'timeout' && reverse.applying?.mode === 'back') return { mode: 'back', to: reverse.applying.to }
  if ((code === 'io-error' || code === 'synced-folder') && version === running && target !== null) return { mode: 'back', to: target }
  return { mode: 'forward', to: null }
}

/** An outcome and the line it was read from, after G0's trimming (what `last-result.seen` is given when it is closed). */
export interface OutcomeRead {
  readonly outcome: UpdateOutcome
  readonly line: string
}

/**
 * `status.drive.outcome` (record §5.7): the notice of the last valid line while that line is new (its trimmed text
 * differs from `last-result.seen`'s line) and its code shows one by §5.8's table; UPD-FALLBACK-AGAIN in place of
 * UPD-FALLBACK when the `fallback` and `blocked` lines naming that version number two or more among `lines` (a `cleared`
 * line between them resets nothing: T7.9 rulings Q9 (b)); none for a `fallback` line naming the running version (N-3),
 * for a `timeout` line while nothing is in progress, or for a `helper-blocked` line that does not name this computer
 * and boot (one with no `os` or no `boot` names none). Null otherwise. UPD-HELPER-BLOCKED's `retry` is retryOf's.
 * P8 (T7.5b; record §5.8 "F-20 (P8 adds)"): a line directionOf reads as a reverse apply's shows its go-back code with
 * `to`; UPD-GO-BACK-BLOCKED by the same computer-and-boot test, its `retry` true when "Go back" is offered now.
 */
export function outcomeOf(facts: OutcomeFacts): OutcomeRead | null {
  const last = facts.lines.at(-1)
  if (last === undefined || last.text === facts.seen) return null
  const { code, version } = last.line
  const line = last.text
  if (!NOTICE_OF_CODE.has(code)) return { line, outcome: { code: 'UPD-UNKNOWN-RESULT', version, params: { code } } }
  const notice = NOTICE_OF_CODE.get(code) ?? null
  if (notice === null) return null
  if (notice === 'UPD-FALLBACK' && version === facts.running) return null
  if (notice === 'UPD-TIMEOUT' && !facts.inProgress) return null
  const direction = directionOf(last, facts.running, facts.reverse)
  if (notice === 'UPD-HELPER-BLOCKED') {
    if (!namesThisComputer(last, facts.computer)) return null
    if (direction.mode === 'back') return { line, outcome: { code: 'UPD-GO-BACK-BLOCKED', version, params: { to: direction.to, retry: facts.reverse.goBackOffered } } }
    return { line, outcome: { code: notice, version, params: { retry: retryOf(version, facts.offer) } } }
  }
  if (direction.mode === 'back') {
    if (notice === 'UPD-TIMEOUT') return { line, outcome: { code: 'UPD-GO-BACK-TIMEOUT', version, params: { to: direction.to } } }
    // `io-error` and `synced-folder` read as a reverse apply's only while the folder test finds the target (directionOf),
    // so their `to` is never null (T7.5b part B: the type says so).
    if (direction.to !== null) {
      const goBack = notice === 'UPD-IO-ERROR' ? 'UPD-GO-BACK-IO-ERROR' : 'UPD-GO-BACK-SYNCED'
      return { line, outcome: { code: goBack, version, params: { to: direction.to } } }
    }
  }
  if (notice === 'UPD-FALLBACK') {
    const count = facts.lines.filter((l) => ROLLED_BACK_LINES.has(l.line.code) && l.line.version === version).length
    if (count >= AGAIN_AT) return { line, outcome: { code: 'UPD-FALLBACK-AGAIN', version, params: {} } }
  }
  return { line, outcome: { code: notice, version, params: {} } }
}

/** UPD-HELPER-BLOCKED's `params.retry` (record §5.7 "The outcome notices' buttons"; T7.9 part A fix round, R-13): true
 *  only when the offer the same answer carries names the line's version, or is a `continue` that names no version. An
 *  offer of another version shows where offers show, and the notice then has no button. */
function retryOf(version: string, offer: UpdateOffer | null): boolean {
  return offer !== null && (offer.version === version || (offer.kind === 'continue' && offer.version === null))
}

/** `read` with UPD-HELPER-BLOCKED's `retry` taken again for `offer`, the offer of the answer that carries it (a held state
 *  answers another offer than the reads it keeps: T7.9 part A fix round, R-2); any other outcome as it is. */
export function withOffer(read: OutcomeRead | null, offer: UpdateOffer | null): OutcomeRead | null {
  if (read === null || read.outcome.code !== 'UPD-HELPER-BLOCKED') return read
  const retry = retryOf(read.outcome.version, offer)
  return read.outcome.params.retry === retry ? read : { line: read.line, outcome: { ...read.outcome, params: { retry } } }
}

/** `status.drive.lastAttempt` (record §5.7 "'Last update attempt'"): the code and version of the newest valid line that
 *  is not `cleared`, whatever `last-result.seen` holds; null when there is none. P8 (T7.5b): its `mode` and `to` by
 *  §5.8 "F-20 (P8 adds)"'s reading (directionOf), against the running version `running`. */
export function lastAttemptOf(lines: readonly LastResultText[], running: string, reverse: ReverseFacts): UpdateLastAttempt | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const { code, version } = lines[i]!.line
    if (code !== 'cleared') return { code, version, ...directionOf(lines[i]!, running, reverse) }
  }
  return null
}

/** `last-result.seen`'s line in `updatesDir` after G0's trimming (§5.3: read by the same rules as `last-result.txt`), or
 *  null: no file, a link, a second name, no valid line, a read that failed. Never throws. */
export async function readSeenLine(updatesDir: string, fs: LastResultFileSystem, platform: NodeJS.Platform): Promise<string | null> {
  return (await readLastValidLines(join(updatesDir, LAST_RESULT_SEEN_FILE), fs, platform, 1))[0]?.text ?? null
}

/** `updates:notice`'s argument (record §5.7 "The notice channel"): own data properties only (a getter is never called),
 *  `event` `shown` or `closed`, `code` one of the 26; anything else null. Never throws. */
export function noticeRequestOf(argument: unknown): NoticeArgument | null {
  try {
    if (typeof argument !== 'object' || argument === null) return null
    const field = (key: string): unknown => {
      const own = Object.getOwnPropertyDescriptor(argument, key)
      return own !== undefined && 'value' in own ? own.value : undefined
    }
    const event = field('event')
    const code = field('code')
    if ((event !== 'shown' && event !== 'closed') || !isNoticeCode(code)) return null
    return { event, code }
  } catch {
    return null
  }
}

/** The open of `last-result.seen` for its write: write and create, never truncate; on macOS and Linux O_NOFOLLOW (a link
 *  at the name fails the open) and O_NONBLOCK (a pipe planted there cannot hold it), as update.log's open. */
const SEEN_OPEN_FLAGS =
  constants.O_WRONLY | constants.O_CREAT | (process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))

const isNoEntry = (error: unknown): boolean => typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'

/**
 * Writes `line` and LF as the whole of `updates/last-result.seen` in `updatesDir` (record §5.7 "The notice channel",
 * G-13): an lstat (absent, or a regular file with one name; anything else is never opened), the open without truncating,
 * the descriptor's stat (the same file the lstat saw, still with one name; or, for a file the open created, a regular
 * file with one name), a second lstat of the name (the same file as the descriptor; one that fails refuses too), the cut
 * to 0 bytes, one write at position 0 (every byte, or it failed), the fsync, then the close whatever came before. True
 * only when every step passed; a write that fails is ignored by its caller. Never throws.
 */
export function writeSeenLine(updatesDir: string, line: string): boolean {
  const path = join(updatesDir, LAST_RESULT_SEEN_FILE)
  const bytes = Buffer.from(`${line}\n`, 'latin1')
  let named: BigIntStats | null
  try {
    named = lstatSync(path, { bigint: true })
  } catch (error) {
    if (!isNoEntry(error)) return false
    named = null
  }
  if (named !== null && (named.isSymbolicLink() || !named.isFile() || named.nlink > 1n)) return false
  let fd: number
  try {
    fd = openSync(path, SEEN_OPEN_FLAGS)
  } catch {
    return false
  }
  try {
    const opened = fstatSync(fd, { bigint: true })
    if (named !== null ? !sameShreddableFile(named, opened) : !opened.isFile() || opened.nlink > 1n) return false
    // The name again, after the open and before the cut (T7.9 part A fix round, R-9): it still names the descriptor's file.
    if (!sameShreddableFile(lstatSync(path, { bigint: true }), opened)) return false
    ftruncateSync(fd, 0)
    if (writeSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) return false
    fsyncSync(fd)
    return true
  } catch {
    return false
  } finally {
    try {
      closeSync(fd)
    } catch {
      // The answer is already decided.
    }
  }
}
