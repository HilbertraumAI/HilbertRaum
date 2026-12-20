import { describe, expect, it, vi } from 'vitest'
import * as ts from 'typescript'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  constants,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { AuditRecorder } from '../../src/main/services/audit'
import { readUpdatePolicy } from '../../src/main/services/policy'
import { updateAuditHook } from '../../src/main/services/updates/audit-hook'
import { readUnconfirmed, type UnconfirmedRead } from '../../src/main/services/updates/confirm'
import { readDriveRelease, rootApps, type RootApp } from '../../src/main/services/updates/drive-release'
import { ENVELOPE_MAX_BYTES } from '../../src/main/services/updates/envelope'
import { createStep1, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO, type ApplyingIo } from '../../src/main/services/updates/handoff'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { olderThanDrive } from '../../src/main/services/updates/older-than-drive'
import {
  createUpdateService,
  NODE_BUNDLE_FS,
  NODE_START_FS,
  START_WAIT_MS,
  type StartFileSystem,
  type UpdateService,
  type UpdateServiceDeps
} from '../../src/main/services/updates/service'
import { NODE_STAGING_FS, type StagingContext, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import type { UpdatesDriveStatus } from '../../src/shared/updates/import-types'
import { tempRoot } from '../helpers/db-fixtures'
import { until, untilValue, within } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners } from '../helpers/update-bundles'
import { keySet, semver } from '../helpers/update-inputs'

// App-update T7.5a part A1 (F-22; docs/app-updates.md §5.7 "The confirmation module", §5.3 "`unconfirmed.txt`", §5.9
// `Unconfirmed`): the one reader of `updates/unconfirmed.txt`, main/services/updates/confirm.ts, which the support copy's
// `Unconfirmed` field and the start confirmation (part A2) call. Its typed answer tells apart what the support field
// folds together: a read that failed from no file (a failed read deletes nothing, §5.3), and anything that is no regular
// file from a damaged file (never read or deleted, §5.7 "`unconfirmed.txt` is stale"). The byte rules the field prints
// stay tests/unit/updates-support-details.test.ts's `Unconfirmed` rows, unchanged. Here: each of the five answers on a
// scratch drive, with G0's and the fields' bounds at their edges (a wrong answer there is a deletion or a missed one),
// then every case of the golden tests/fixtures/updates/confirm/cases.json whose own event touches the file, built in its
// form, with the answer the golden decides (a case this box cannot build is a skipped row that names its condition; the
// two short reads, S2, read as a failed read with the option only the confirmation passes). That block only reads: no
// row writes `confirmed/`, a count file or a log line.
//
// Part A2 (T7.5a part A2, T7.11; record §5.7 "When an app confirms" to "R1 and `drive-release.json`", the rows
// "`UPD-UPDATED`" and "The confirmation module", §8.6 `update_applied`): the start confirmation at window up, through
// the update service of this process on a scratch drive, node:fs, the real appender and step (1): every case of the
// golden in its forms and faults, in each workspace state it holds in, its `then` events after it, the six `summary`
// cases and the eight audit cases; then the rows beside the golden (T7.11's journal, Q4 to Q6, the long versions, a
// file system that throws at window up).

const UNCONFIRMED = 'unconfirmed.txt'

/** A scratch drive under the temp folder (the harness removes it) with a real, empty `updates/`. */
function scratchDrive(): { root: string; updates: string } {
  const root = join(mkdtempSync(join(tmpdir(), 'hr-confirm-')), 'drive')
  const updates = join(root, 'updates')
  mkdirSync(updates, { recursive: true })
  return { root, updates }
}

/** Bytes as written, one byte per character. */
const latin1 = (text: string): Buffer => Buffer.from(text, 'latin1')

/** A failure other than ENOENT, as a file-system call throws it. */
const failure = (code: string, syscall: string): Error => Object.assign(new Error(code), { code, syscall })

/** node:fs's calls with one call on `unconfirmed.txt` failing: its `lstat`, its `open`, the open file's `stat` (`fstat`),
 *  or a `read` of the open file. */
function failingOn(op: string, code: string, syscall: string): Partial<StagingFileSystem> {
  const mine = (path: string): boolean => basename(path) === UNCONFIRMED
  switch (op) {
    case 'lstat':
      return { lstat: (path) => (mine(path) ? Promise.reject(failure(code, syscall)) : NODE_STAGING_FS.lstat(path)) }
    case 'open':
      return { open: (path, flags) => (mine(path) ? Promise.reject(failure(code, syscall)) : NODE_STAGING_FS.open(path, flags)) }
    case 'fstat':
      return {
        open: async (path, flags) => {
          const handle = await NODE_STAGING_FS.open(path, flags)
          return mine(path) ? { ...handle, stat: () => Promise.reject(failure(code, syscall)) } : handle
        }
      }
    case 'read':
      return {
        open: async (path, flags) => {
          const handle = await NODE_STAGING_FS.open(path, flags)
          return mine(path) ? { ...handle, read: () => Promise.reject(failure(code, syscall)) } : handle
        }
      }
    default:
      throw new Error(`no fault for the call ${op}`)
  }
}

const WRITE_FLAGS = constants.O_WRONLY | constants.O_RDWR | constants.O_CREAT | constants.O_TRUNC | constants.O_APPEND

/** node:fs's calls with `over` in front; every call that could change the drive is refused and noted in `changes`, and
 *  so is an open for writing. */
function readOnlyFs(changes: string[], over: Partial<StagingFileSystem>): StagingFileSystem {
  const calls: StagingFileSystem = { ...NODE_STAGING_FS, ...over }
  const refuse = (what: string) => async (): Promise<never> => {
    changes.push(what)
    throw failure('EPERM', what)
  }
  return {
    ...calls,
    mkdir: refuse('mkdir'),
    rmdir: refuse('rmdir'),
    unlink: refuse('unlink'),
    rename: refuse('rename'),
    open: (path, flags) => {
      const writes = typeof flags === 'string' ? /[wa+]/.test(flags) : (flags & WRITE_FLAGS) !== 0
      if (writes) {
        changes.push(`open for writing ${basename(path)}`)
        return Promise.reject(failure('EPERM', 'open'))
      }
      return calls.open(path, flags)
    }
  }
}

/** The reader's answer on the drive at `root`, through node:fs's calls with `over` in front, with the reader's
 *  `options` (part A2: the confirmation's own); it changed nothing. */
async function readAt(root: string, over: Partial<StagingFileSystem> = {}, options?: { readonly shortReadFails?: boolean }): Promise<UnconfirmedRead> {
  const changes: string[] = []
  const ctx: StagingContext = { root, platform: process.platform, fs: readOnlyFs(changes, over) }
  const answer = await readUnconfirmed(ctx, join(root, 'updates'), options)
  expect(changes, 'the reader only reads').toEqual([])
  return answer
}

/** A link at `at` whose target is gone: on Windows a junction (no privilege needed), elsewhere a symbolic link. Followed,
 *  it would read as no file; by its own `lstat` it is a link. */
function danglingLink(at: string): void {
  const target = `${at}.target`
  if (process.platform === 'win32') {
    mkdirSync(target)
    symlinkSync(target, at, 'junction')
    rmdirSync(target)
  } else symlinkSync(target, at, 'file')
}

// ---- the five answers (record §5.7 "The confirmation module": absent, read failed, not a file, damaged, the version)

describe('readUnconfirmed: the five answers', () => {
  it('absent: no entry at the name', async () => {
    const { root } = scratchDrive()
    expect(await readAt(root)).toEqual({ kind: 'absent' })
  })

  // G0 counts a read that fails as absent for that read; the confirmation must not, since it deletes nothing after one
  // (record §5.3 "R1 deletes a damaged file only after a read that succeeded"). The support field prints `none` for both.
  it.each([
    ['its lstat fails (EIO)', 'lstat', 'EIO'],
    ['its open fails (EIO)', 'open', 'EIO'],
    ['a read of the open file fails (EIO)', 'read', 'EIO']
  ])('read failed, never absent: %s', async (_label, op, code) => {
    const { root, updates } = scratchDrive()
    writeFileSync(join(updates, UNCONFIRMED), '1.2.0 abc123\n')
    expect(await readAt(root, failingOn(op, code, op))).toEqual({ kind: 'read-failed' })
  })

  // Record §5.7 "`unconfirmed.txt` is stale": anything at the name that is no regular file by lstat is never read or
  // deleted and confirms nothing. The support field prints `damaged` for it and for a damaged file alike.
  it.each<[string, (updates: string) => void]>([
    ['a folder at the name', (updates) => mkdirSync(join(updates, UNCONFIRMED))],
    ['a link at the name whose target is gone', (updates) => danglingLink(join(updates, UNCONFIRMED))]
  ])('not a file: %s', async (_label, place) => {
    const { root, updates } = scratchDrive()
    place(updates)
    expect(await readAt(root)).toEqual({ kind: 'not-a-file' })
  })

  it('not a file: a file with a second name, never opened', async () => {
    const { root, updates } = scratchDrive()
    writeFileSync(join(updates, UNCONFIRMED), '1.2.0 abc123\n')
    linkSync(join(updates, UNCONFIRMED), join(updates, 'second-name.txt'))
    const opened: string[] = []
    expect(await readAt(root, { open: async (path, flags) => (opened.push(basename(path)), NODE_STAGING_FS.open(path, flags)) })).toEqual({ kind: 'not-a-file' })
    expect(opened).not.toContain(UNCONFIRMED)
  })

  it('not a file: a file replaced between the lstat and the open', async () => {
    const { root, updates } = scratchDrive()
    const file = join(updates, UNCONFIRMED)
    writeFileSync(file, '1.2.0 abc123\n')
    let swapped = false
    const swapping: Partial<StagingFileSystem> = {
      open: async (path, flags) => {
        if (!swapped && path === file) {
          swapped = true
          renameSync(path, join(root, 'old.txt'))
          writeFileSync(path, '1.3.0 def456\n')
        }
        return NODE_STAGING_FS.open(path, flags)
      }
    }
    expect(await readAt(root, swapping)).toEqual({ kind: 'not-a-file' })
    expect(swapped).toBe(true)
  })

  // Empty lines, a line of blanks and a line with a NUL byte: no line is valid, so the reader's last answer decides.
  it('damaged: a file with no valid line', async () => {
    const { root, updates } = scratchDrive()
    writeFileSync(join(updates, UNCONFIRMED), latin1('\n \t \r\n\u{0000}1.2.0 abc123\n\n'))
    expect(await readAt(root)).toEqual({ kind: 'damaged' })
  })

  // G0's two bounds and §5.1's field bounds, each at its edge (record §5.1 G0; §5.9 `Unconfirmed`): a line over 1,024
  // bytes after the trimming is skipped, so a later line decides; a field over 64 bytes leaves the first line not valid;
  // only the file's first 65,536 bytes are read; one CR at a line's end is removed, never two. The 64-byte version and
  // token are the version row below.
  const padded = (bytes: number): string => `1.2.0 abc123 ${'x'.repeat(bytes - 13)}`
  it.each<[string, string, UnconfirmedRead]>([
    ['a line of 1,025 bytes after the trimming is skipped, and the valid line after it decides', `${padded(1_025)}\n1.3.0 def456\n`, { kind: 'version', version: '1.3.0', token: 'def456' }],
    ['a line of 1,029 bytes before the trimming and 1,024 after it decides', ` \t ${padded(1_024)}\t \n1.3.0 def456\n`, { kind: 'version', version: '1.2.0', token: 'abc123' }],
    ['a version of 65 bytes: damaged, the later valid line deciding nothing', `1.2.0-${'a'.repeat(59)} abc123\n1.3.0 def456\n`, { kind: 'damaged' }],
    ['a token of 65 bytes: damaged, the later valid line deciding nothing', `1.2.0 ${'T'.repeat(65)}\n1.3.0 def456\n`, { kind: 'damaged' }],
    ['the only valid line begins after the first 65,536 bytes: damaged', `${'\n'.repeat(65_536)}1.2.0 abc123\n`, { kind: 'damaged' }],
    ['a valid first line followed by 70,000 bytes: its version', `1.2.0 abc123\n${'x'.repeat(70_000)}`, { kind: 'version', version: '1.2.0', token: 'abc123' }],
    ['a line ending in two CRs keeps one after the removal, fails the byte rule and is skipped', '1.3.0 abc123\r\r\n1.2.0 abc123\n', { kind: 'version', version: '1.2.0', token: 'abc123' }]
  ])('at the bounds: %s', async (_label, text, answer) => {
    const { root, updates } = scratchDrive()
    writeFileSync(join(updates, UNCONFIRMED), latin1(text))
    expect(await readAt(root)).toEqual(answer)
  })

  it.each<[string, string, string, string]>([
    ['split at runs of blanks and TABs, after a CR LF blank line, the rest of the line and later lines ignored', '\r\n \t\n1.2.0-rc.1+b.7\t abc123  more fields here\r\n0.9.0 zzz\n', '1.2.0-rc.1+b.7', 'abc123'],
    ['a version of 64 bytes and a token of 64 bytes, its last line without a line end', `1.2.0-${'a'.repeat(58)} ${'T'.repeat(64)}`, `1.2.0-${'a'.repeat(58)}`, 'T'.repeat(64)]
  ])('the version with its token: %s', async (_label, text, version, token) => {
    const { root, updates } = scratchDrive()
    writeFileSync(join(updates, UNCONFIRMED), latin1(text))
    expect(await readAt(root)).toEqual({ kind: 'version', version, token })
  })
})

// ---- the golden (T7.0g, written from the record alone, and its addendum): every case of confirm/cases.json whose own
// event touches the file, built on a scratch drive in the case's form (bytes, a folder, a link, a junction, a second
// name, a replacement after the lstat), with its faults on the file's read calls. A case this box cannot build, and the
// cases part A2 owns, are skipped by a named condition, each listed in the run's output as a skipped row.

/** One drive entry by ../handoff/schema.md's and confirm/schema.md's forms: bytes (text, hex, empty, lines), a folder
 *  (`dir`), a symbolic link (`link`), a junction (`junction`), and bytes with a second name (`secondName`). */
type Entry = {
  text?: string
  hex?: string
  empty?: boolean
  lines?: string[]
  eol?: 'lf' | 'crlf'
  dir?: boolean
  link?: string
  junction?: string
  secondName?: string
} & Record<string, unknown>
/** A fault (confirm/schema.md "faults"): a call that fails with `code`, a read that answers only its first `short`
 *  bytes, or (`write`) every call that would change the entry. */
type Fault = { op: string; path: string; code?: string; syscall?: string; short?: number }
interface ConfirmCase {
  id: string
  host?: { running?: string; os?: string }
  drive: { base: string; from?: string; set?: Record<string, Entry | null> }
  faults?: Fault[]
  during?: Array<{ after: string; set: Record<string, Entry | null> }>
  expect: { confirms: boolean; log: string[] }
}
const GOLDEN = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'confirm', 'cases.json'), 'utf8')) as {
  bases: Record<string, { entries: Record<string, Entry> }>
  cases: ConfirmCase[]
}
const FILE = 'updates/unconfirmed.txt'
/** confirm/schema.md: "the app that starts is version `1.1.0` unless `host.running` says otherwise". */
const runningOf = (c: ConfirmCase): string => c.host?.running ?? '1.1.0'
/** Every fault of a case on the file, of any form. */
const faultsOn = (c: ConfirmCase): Fault[] => (c.faults ?? []).filter((f) => f.path === FILE)

/** The calls of one read of the file (`readCheckedFile`): its `lstat`, its open, the open file's `stat` and a read. A
 *  fault on one of them fails the read. The close is not one: the answer is settled before it, and its failure is
 *  swallowed (last-result.ts `closeQuietly`). */
const READ_OPS = ['lstat', 'open', 'fstat', 'read']

/** A fault's form for the reader: `read` (a read call fails with a code), `short` (a read answers fewer bytes than the
 *  file's size), `write` (the deletion fails: not the reader's, whose read answers), or null (no form this block knows). */
function faultFormOf(f: Fault): 'read' | 'short' | 'write' | null {
  if (f.op === 'write') return 'write'
  if (READ_OPS.includes(f.op) && typeof f.short === 'number') return 'short'
  if (READ_OPS.includes(f.op) && typeof f.code === 'string') return 'read'
  return null
}

/** The faults that fail the reader's read of the file. */
const readFaultsOn = (c: ConfirmCase): Fault[] => faultsOn(c).filter((f) => faultFormOf(f) === 'read')

/** What the reader answers for the forms that are no plain file at the name, stated once: record §5.7 "The confirmation
 *  module" as built (docs/app-updates.md:2724 at 3c24b811) answers `not-a-file` for "a folder, a link, a regular file
 *  with a second name, a file replaced between the `lstat` and the open". Each form of confirm/schema.md, with the words
 *  of that row it stands for. */
const NOT_A_FILE = {
  dir: 'a folder',
  link: 'a link',
  junction: 'a link (a junction, win32)',
  secondName: 'a regular file with a second name',
  during: 'a file replaced between the lstat and the open'
} as const
type Form = keyof typeof NOT_A_FILE

/** The case's form at the name that is no plain file, or null where the name holds bytes alone. */
function formOf(c: ConfirmCase): Form | null {
  if ((c.during ?? []).some((d) => d.after === 'lstat' && d.set[FILE] !== undefined)) return 'during'
  const own = c.drive.set?.[FILE]
  if (own === undefined || own === null) return null
  if (own.dir === true) return 'dir'
  if (typeof own.link === 'string') return 'link'
  if (typeof own.junction === 'string') return 'junction'
  if (typeof own.secondName === 'string') return 'secondName'
  return null
}

/** The short reads (S2, record §5.7 "`unconfirmed.txt` is stale", docs/app-updates.md:2696 at 3c24b811): a read that
 *  answers fewer bytes than the file's size counts as a read that failed for the confirmation, the support field
 *  printing as before. Part A2 built the rule as an option only the confirmation passes (`shortReadFails`); without it
 *  the reader reads the bytes it got, as A1 built it. */
const S2_PART_A2 = ['cf-short-read-looks-damaged', 'cf-short-read-looks-valid']

/** node:fs's calls with every read of `unconfirmed.txt` answering only its first `n` bytes (confirm/schema.md `short`:
 *  a read at offset `n` or later answers 0 bytes, while its `lstat` and `fstat` still give the full size). */
function shortReads(n: number): Partial<StagingFileSystem> {
  return {
    open: async (path, flags) => {
      const handle = await NODE_STAGING_FS.open(path, flags)
      if (basename(path) !== UNCONFIRMED) return handle
      return { ...handle, read: (buffer, offset, length, position) => handle.read(buffer, offset, Math.max(0, Math.min(length, n - position)), position) }
    }
  }
}

/** Whether this account may make a symbolic link: one try in the temp folder (win32 needs the privilege or Developer
 *  Mode for it; macOS and Linux need neither). Only a refusal (EPERM) answers no. */
function canMakeSymlinks(): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'hr-confirm-symlink-probe-'))
  try {
    symlinkSync(join(dir, 'target.txt'), join(dir, 'link.txt'), 'file')
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return false
    throw error
  }
}
const SYMLINKS = canMakeSymlinks()

/** Why a case is not run on this box, or null: a host of another system; a link this account cannot make; a junction
 *  off win32. */
function skipReason(c: ConfirmCase): string | null {
  if (c.host?.os !== undefined && c.host.os !== process.platform) return `the case\u{2019}s host is ${c.host.os}`
  if (formOf(c) === 'junction' && process.platform !== 'win32') return 'a junction is win32\u{2019}s form'
  if (formOf(c) === 'link' && !SYMLINKS) return 'no symbolic link on this account (the probe in the temp folder was refused: win32 needs the privilege or Developer Mode)'
  return null
}

/** An entry's exact bytes (text: ASCII with LF; hex; an empty file; lines with their line end), or null. */
function bytesOf(entry: Entry): Buffer | null {
  if (typeof entry.text === 'string') return latin1(entry.text)
  if (typeof entry.hex === 'string') return Buffer.from(entry.hex, 'hex')
  if (entry.empty === true) return Buffer.alloc(0)
  if (Array.isArray(entry.lines)) return latin1(entry.lines.map((line) => line + (entry.eol === 'crlf' ? '\r\n' : '\n')).join(''))
  return null
}

/** The file's bytes in a case: its own `set`, else its base's (this file's bases only); null where the golden gives none
 *  (a case on ../handoff's bases that does not set the file). */
function fileBytesOf(c: ConfirmCase): Buffer | null {
  const own = c.drive.set?.[FILE]
  const entry = own !== undefined ? own : c.drive.from === undefined ? GOLDEN.bases[c.drive.base]?.entries[FILE] : undefined
  return entry === undefined || entry === null ? null : bytesOf(entry)
}

function fileOf(c: ConfirmCase): Buffer {
  const bytes = fileBytesOf(c)
  if (bytes === null) throw new Error(`${c.id}: no bytes at ${FILE}`)
  return bytes
}

/** The version answer for `v`, its token read from the golden's own bytes, never typed here: the second field of the
 *  one line of `bytes` whose first field is `v` (lines split at LF, a CR at the end removed, blanks trimmed, fields split
 *  at runs of blanks and TABs). */
function versionIn(bytes: Buffer, v: string): UnconfirmedRead {
  const tokens = new Set(
    bytes
      .toString('latin1')
      .split('\n')
      .map((line) => line.replace(/\r$/, '').replace(/^[ \t]+|[ \t]+$/g, '').split(/[ \t]+/))
      .filter((fields) => fields.length >= 2 && fields[0] === v)
      .map((fields) => fields[1]!)
  )
  if (tokens.size !== 1) throw new Error(`${tokens.size} tokens on the lines that begin with ${v}`)
  return { kind: 'version', version: v, token: [...tokens][0]! }
}

/** The cases whose own event touches the file: their drive sets it (in any form), their faults name it, or a `during`
 *  entry replaces it. */
const WRITERS = GOLDEN.cases.filter((c) => (c.drive.set?.[FILE] ?? null) !== null || faultsOn(c).length > 0 || formOf(c) === 'during')

/** The answer a case's expected end decides, or null where it decides none: a fault on a read call of the file, a read
 *  that failed; a start that confirms, this app's version; a `reason=stale` line, the version it names; a
 *  `reason=damaged` line, a damaged file. */
function decidedBy(c: ConfirmCase): UnconfirmedRead | null {
  if (readFaultsOn(c).length > 0) return { kind: 'read-failed' }
  if (c.expect.confirms) return versionIn(fileOf(c), runningOf(c))
  for (const line of c.expect.log) {
    const stale = / unconfirmed-stale version=(\S+) reason=stale$/.exec(line)
    if (stale !== null) return versionIn(fileOf(c), stale[1]!)
    if (/ unconfirmed-stale version=\S+ reason=damaged$/.test(line)) return { kind: 'damaged' }
  }
  return null
}

/** The cases whose answer the bytes at the name decide: bytes alone (no form of `NOT_A_FILE`), no fault on a read call
 *  of the file and no short read (a `write` fault leaves the read as it is). */
const holdsBytes = (c: ConfirmCase): boolean =>
  fileBytesOf(c) !== null && formOf(c) === null && faultsOn(c).every((f) => faultFormOf(f) === 'write')

/** Every case whose answer its bytes decide (its own `set` or its base's). */
const READERS = GOLDEN.cases.filter(holdsBytes)

/** The other cases that hold `c`'s bytes at the name and whose expected end decides an answer, with that answer. */
function twinsOf(c: ConfirmCase): Array<{ id: string; answer: UnconfirmedRead }> {
  const bytes = fileOf(c)
  return READERS.filter((t) => t.id !== c.id && fileOf(t).equals(bytes)).flatMap((t) => {
    const answer = decidedBy(t)
    return answer === null ? [] : [{ id: t.id, answer }]
  })
}

/** The answers of `c`'s twins, each once (as JSON). */
const answersOfTwins = (c: ConfirmCase): string[] => [...new Set(twinsOf(c).map(({ answer }) => JSON.stringify(answer)))]

/** The answer the golden implies for a case: the one its expected end decides, else the one answer of its twins (a case
 *  whose end records and removes nothing for a reason that is not the file's: an artifact that carries its version,
 *  `applying/`, a failed back end, another copy of the app, a listing or a deletion that fails). */
function impliedBy(c: ConfirmCase): UnconfirmedRead {
  const decided = decidedBy(c)
  if (decided !== null) return decided
  const answers = answersOfTwins(c)
  if (answers.length !== 1) throw new Error(`${c.id}: ${answers.length} answers among the cases with its bytes`)
  return JSON.parse(answers[0]!) as UnconfirmedRead
}

/** The reader's answer on a scratch drive holding `bytes` at the name (a base's file). */
async function answerOn(bytes: Buffer): Promise<UnconfirmedRead> {
  const { root, updates } = scratchDrive()
  writeFileSync(join(updates, UNCONFIRMED), bytes)
  const answer = await readAt(root)
  expect(readdirSync(updates), 'nothing made beside the file').toEqual([UNCONFIRMED])
  expect(readFileSync(join(updates, UNCONFIRMED)).equals(bytes), 'the file unchanged').toBe(true)
  return answer
}

/** The entries a case's drive holds (its base's, unless it takes the base from ../handoff, then its own `set`). */
function entriesOf(c: ConfirmCase): Record<string, Entry | null> {
  return { ...(c.drive.from === undefined ? GOLDEN.bases[c.drive.base]?.entries : {}), ...c.drive.set }
}

/** The case built on a scratch drive in its form, the read calls it hands the reader in front of node:fs's (the
 *  `during` swap; the faults on the file's read calls), and a check, after the read, that the entry at the name and the
 *  names in `updates/` are as the case left them. */
function buildCase(c: ConfirmCase): { root: string; over: Partial<StagingFileSystem>; unchanged: () => void } {
  const { root, updates } = scratchDrive()
  const at = join(updates, UNCONFIRMED)
  const entries = entriesOf(c)
  const own = c.drive.set?.[FILE] ?? null
  let over: Partial<StagingFileSystem> = {}
  let left: { bytes: Buffer } | { kind: 'folder' | 'link' }
  switch (formOf(c)) {
    case 'dir':
      mkdirSync(at)
      left = { kind: 'folder' }
      break
    case 'link': {
      // A link to the file the case holds at its target, else a dangling one.
      const target = join(root, own!.link!)
      const held = entries[own!.link!]
      const bytes = held === undefined || held === null ? null : bytesOf(held)
      if (bytes !== null) {
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, bytes)
      }
      symlinkSync(target, at, 'file')
      left = { kind: 'link' }
      break
    }
    case 'junction': {
      // A junction to the folder the case holds (an entry below it), else a dangling one: made to a folder, which then goes.
      const target = join(root, own!.junction!)
      const held = Object.keys(entries).some((name) => name.startsWith(`${own!.junction!}/`) && entries[name] !== null)
      mkdirSync(target, { recursive: true })
      symlinkSync(target, at, 'junction')
      if (!held) rmdirSync(target)
      left = { kind: 'link' }
      break
    }
    case 'secondName':
      writeFileSync(at, fileOf(c))
      mkdirSync(dirname(join(root, own!.secondName!)), { recursive: true })
      linkSync(at, join(root, own!.secondName!))
      left = { bytes: fileOf(c) }
      break
    case 'during': {
      // After the reader's first lstat of the file has answered, before its open: the old file moves by a rename out
      // of the drive root on the same file system, so no file system gives its number to the new one (schema "during").
      writeFileSync(at, fileOf(c))
      const next = bytesOf(c.during!.find((d) => d.after === 'lstat')!.set[FILE]!)!
      let swapped = false
      over = {
        lstat: async (path) => {
          const stats = await NODE_STAGING_FS.lstat(path)
          if (!swapped && path === at) {
            swapped = true
            renameSync(at, join(dirname(root), 'replaced-unconfirmed.txt'))
            writeFileSync(at, next)
          }
          return stats
        }
      }
      left = { bytes: next }
      break
    }
    default:
      writeFileSync(at, fileOf(c))
      left = { bytes: fileOf(c) }
  }
  for (const f of readFaultsOn(c)) over = { ...over, ...failingOn(f.op, f.code!, f.syscall ?? f.op) }
  const names = readdirSync(updates).sort()
  const unchanged = (): void => {
    expect(readdirSync(updates).sort(), 'the names in updates/ as the case left them').toEqual(names)
    const entry = lstatSync(at)
    if ('bytes' in left) {
      expect(entry.isFile() && readFileSync(at).equals(left.bytes), 'the file at the name unchanged').toBe(true)
      if (formOf(c) === 'secondName') expect(entry.nlink, 'its second name still there').toBe(2)
    } else expect(left.kind === 'folder' ? entry.isDirectory() : entry.isSymbolicLink(), `the ${left.kind} at the name unchanged`).toBe(true)
  }
  return { root, over, unchanged }
}

describe('readUnconfirmed: the golden cases that write updates/unconfirmed.txt (tests/fixtures/updates/confirm/cases.json)', () => {
  // No answer is typed here (fix round 1, lens A N-3): a case whose own end decides none holds the bytes of cases whose
  // end does, and takes their one answer.
  it('each case whose expected end decides nothing holds the bytes of a case whose end decides, all with one answer', () => {
    for (const c of WRITERS.filter((w) => holdsBytes(w) && decidedBy(w) === null)) {
      expect(twinsOf(c).length, `${c.id}: a case with its bytes whose end decides`).toBeGreaterThan(0)
      expect(answersOfTwins(c), `${c.id}: one answer among them`).toHaveLength(1)
    }
  })

  // A case of a form this block does not build, or a fault of one, would otherwise be read as plain bytes; and the S2
  // list holds exactly the cases whose read is short.
  it('every such case uses a form this block builds, and the S2 list names exactly the short reads', () => {
    for (const c of WRITERS) {
      for (const f of faultsOn(c)) expect(faultFormOf(f), `${c.id}: the fault ${JSON.stringify(f)}`).not.toBeNull()
      for (const d of c.during ?? []) expect(d.after, `${c.id}: a during step`).toBe('lstat')
      const own = c.drive.set?.[FILE] ?? null
      if (own !== null) expect(formOf(c) !== null || bytesOf(own) !== null, `${c.id}: an entry of a known form`).toBe(true)
    }
    expect(WRITERS.filter((c) => faultsOn(c).some((f) => faultFormOf(f) === 'short')).map((c) => c.id).sort()).toEqual([...S2_PART_A2].sort())
  })

  // The answer in full: a version's token too, read from the golden's bytes; `not-a-file` for every form of
  // `NOT_A_FILE`, whose case must then decide nothing by its end (such an entry is never read or deleted and confirms
  // nothing). A case not run here is a skipped row whose title names its condition. A short read (S2) is a read that
  // failed with the confirmation's option, and without it the answer on the bytes the read gave (the support field's
  // reading, unchanged); its whole start is the part A2 harness's below.
  for (const c of WRITERS) {
    const skip = skipReason(c)
    if (skip !== null) {
      it.skip(`${c.id} (skipped: ${skip})`, () => {})
      continue
    }
    if (S2_PART_A2.includes(c.id)) {
      it(`${c.id}: a short read is a read that failed for the confirmation; without its option the reader reads the bytes it got`, async () => {
        const n = faultsOn(c).find((f) => faultFormOf(f) === 'short')!.short!
        const { root, over, unchanged } = buildCase(c)
        expect(await readAt(root, { ...over, ...shortReads(n) }, { shortReadFails: true })).toEqual({ kind: 'read-failed' })
        expect(await readAt(root, { ...over, ...shortReads(n) })).toEqual(await answerOn(fileOf(c).subarray(0, n)))
        unchanged()
      })
      continue
    }
    it(c.id, async () => {
      const form = formOf(c)
      if (form !== null) expect(decidedBy(c), `${c.id}: its end decides nothing for ${NOT_A_FILE[form]}`).toBeNull()
      const { root, over, unchanged } = buildCase(c)
      expect(await readAt(root, over)).toEqual(form !== null ? { kind: 'not-a-file' } : impliedBy(c))
      unchanged()
    })
  }

  // The two bases of this file hold the file too; each reads as the version its cases that confirm imply.
  it.each(Object.keys(GOLDEN.bases).filter((base) => GOLDEN.bases[base]!.entries[FILE] !== undefined))('the base %s', async (base) => {
    const confirming = GOLDEN.cases.filter((c) => c.drive.from === undefined && c.drive.base === base && c.drive.set?.[FILE] === undefined && faultsOn(c).length === 0 && c.expect.confirms)
    expect(confirming.length, base).toBeGreaterThan(0)
    const running = [...new Set(confirming.map(runningOf))]
    expect(running, base).toHaveLength(1)
    const bytes = bytesOf(GOLDEN.bases[base]!.entries[FILE]!)!
    expect(await answerOn(bytes)).toEqual(versionIn(bytes, running[0]!))
  })
})

// ---- the module's own reach (record §5.9 V7 for every reader of `updates/`: no Electron; every file read through the
// calls it is handed); and no import cycle with the support builder that calls it. The walk covers the whole tree, not
// only the top statements (fix round 1, lens B B-2): a dynamic import or a `require` in a function body counts too.

interface Walked {
  literals: Array<{ text: string; typeOnly: boolean; line: number }>
  identifiers: Array<{ text: string; line: number }>
  importEquals: number[]
}

/** What a walk of confirm.ts's whole tree finds: every string literal (with whether it stands in a type-only import or
 *  export), every identifier, and the line of every `import x = ...` declaration. Comments are no nodes. */
function walkConfirm(): Walked {
  const file = join(DESKTOP_ROOT, 'src', 'main', 'services', 'updates', 'confirm.ts')
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const found: Walked = { literals: [], identifiers: [], importEquals: [] }
  const lineOf = (node: ts.Node): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
  const visit = (node: ts.Node, typeOnly: boolean): void => {
    const inTypeOnly = typeOnly || (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly === true) || (ts.isExportDeclaration(node) && node.isTypeOnly)
    if (ts.isImportEqualsDeclaration(node)) found.importEquals.push(lineOf(node))
    if (ts.isStringLiteralLike(node)) found.literals.push({ text: node.text, typeOnly: inTypeOnly, line: lineOf(node) })
    if (ts.isIdentifier(node)) found.identifiers.push({ text: node.text, line: lineOf(node) })
    ts.forEachChild(node, (child) => visit(child, inTypeOnly))
  }
  visit(source, false)
  return found
}

const where = ({ text, line }: { text: string; line: number }): string => `confirm.ts:${line} ${text}`

describe('the confirmation module', () => {
  it('names node:fs, original-fs or electron nowhere in its tree but in a type-only import or export', () => {
    const { literals } = walkConfirm()
    expect(literals.length).toBeGreaterThan(0)
    expect(literals.filter((l) => !l.typeOnly && /^(node:)?fs(\/|$)|^original-fs$|^electron(\/|$)/.test(l.text)).map(where)).toEqual([])
  })

  it('reaches the file system by no other road: no require, getBuiltinModule or NODE_STAGING_FS, and no import = declaration', () => {
    const { identifiers, importEquals } = walkConfirm()
    expect(identifiers.map(({ text }) => text)).toContain('readUnconfirmed')
    expect(identifiers.filter(({ text }) => ['require', 'getBuiltinModule', 'NODE_STAGING_FS'].includes(text)).map(where)).toEqual([])
    expect(importEquals, 'the lines of an import = declaration').toEqual([])
  })

  it('never names support-details, with or without an extension, so never imports the builder that calls it', () => {
    expect(walkConfirm().literals.filter((l) => /(^|\/)support-details(\.[cm]?[jt]s)?$/.test(l.text)).map(where)).toEqual([])
  })
})

// ---- part A2: the start confirmation through the update service (T7.5a part A2, T7.11). Every case of the golden
// confirm/cases.json runs as confirm/schema.md reads it: the case's drive on a scratch root, one start of the app
// (`host.running`, else 1.1.0) through createUpdateService with step (1), node:fs and the real appender, the first
// window's call (`confirmAtWindowUp`, made right after the start, as early as a window can show), then its `then`
// events in order. A case that names no `workspace` runs in each of `unlocked`, `locked` and `create` (the schema's
// third pass): `unlocked` is a workspace that admits work before window up, so it gets `update_applied` at the
// confirmation (record §8.6); `locked` and `create` get nothing there. `start-failed` is a start whose back end failed:
// main makes no window-up call then (Q4; index.ts's pin in tests/unit/backend-start-wiring.test.ts), so the row proves
// the service does nothing of its own. A case this box cannot run is a skipped row that names its condition.

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
type Variant = 'unlocked' | 'locked' | 'create' | 'start-failed'
interface A2Expect {
  confirms: boolean
  newly?: boolean
  wait?: 'removal' | '10s'
  log: string[]
  lastResult?: string[]
  after?: { paths?: Record<string, Json>; only?: Record<string, string[]>; rest?: string }
  status?: { updated?: Json | null; offer?: Json | null }
  window?: Json | null
  audit?: unknown[]
  then?: Array<{ set?: Record<string, Entry | null>; event: { window?: string; start?: boolean }; expect: A2Expect }>
}
interface A2Case {
  id: string
  host?: { running?: string; os?: string; driveApp?: boolean; workspace?: string; caseSensitive?: boolean }
  drive: { base: string; from?: string; set?: Record<string, Entry | null> }
  given?: string
  faults?: Fault[]
  hangs?: Array<{ op: string; path: string }>
  during?: Array<{ after: string; set: Record<string, Entry | null> }>
  event?: { start?: boolean; sweep?: string }
  expect: A2Expect
}
const A2 = GOLDEN as unknown as {
  bases: Record<string, { entries: Record<string, Entry> }>
  cases: A2Case[]
  updated: { cases: Array<{ id: string; given: string; expect: { updated: Json } }> }
  audit: { type: string; labelKey: string; message: string; cases: Array<{ id: string; given: string; expect: { audit: Json[]; record?: string } }> }
}
const OS = process.platform as Os
/** confirm/schema.md: `{other.os}` and `{third.os}` are the two systems that are not this one. */
const [OTHER_OS, THIRD_OS] = (['win32', 'darwin', 'linux'] as const).filter((os) => os !== OS) as [Os, Os]
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const HANDOFF = JSON.parse(readFileSync(join(FIXTURES, 'handoff', 'bases.json'), 'utf8')) as {
  members: string[]
  artifact: Record<Os, string>
  bases: Record<string, { extends?: string; entries: Record<string, Entry> }>
}
const SIGNERS = makeBundleSigners()
const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
const PIDS = { own: 41_001, parent: 41_000, dead: 41_999, live: 41_555 }
const BOOT = 1_764_000_000
/** T7.9 part B: the start's listing of the root (the deps module's one read) fails for the next `startProcess`: one
 *  row sets it, in a `try` that clears it. */
const START_CHECK = { fails: false }
const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
/** A regular file with one name, by its bytes, as `snapshot` writes it. */
const fileKey = (bytes: Buffer): string => `file 1 ${sha256(bytes)}`
const EMPTY_FILE = fileKey(Buffer.alloc(0))
const artifactOf = (os: Os, v: string): string => HANDOFF.artifact[os].replace('<v>', v)

/** The placeholders of ../handoff/schema.md and confirm/schema.md (and journal-states' `{host.os}`, `{host.boot}`);
 *  `{pid}` is the app's own pid unless the caller names the process the drive's files name. */
function fill(text: string, pid: number = PIDS.own): string {
  return text
    .replace(/\{other\.artifact:([^}]+)\}/g, (_m, v: string) => artifactOf(OTHER_OS, v))
    .replace(/\{artifact:([^}]+)\}/g, (_m, v: string) => artifactOf(OS, v))
    .replaceAll('{other.os}', OTHER_OS)
    .replaceAll('{third.os}', THIRD_OS)
    .replaceAll('{host.os}', OS)
    .replaceAll('{os}', OS)
    .replaceAll('{pid.dead}', String(PIDS.dead))
    .replaceAll('{pid.live}', String(PIDS.live))
    .replaceAll('{pid}', String(pid))
    .replace(/\{(?:host\.)?boot([+-]\d+)?\}/g, (_m, d: string | undefined) => String(BOOT + Number(d ?? 0)))
}
const fillJson = <T>(value: T): T => JSON.parse(JSON.stringify(value), (_k, v: unknown) => (typeof v === 'string' ? fill(v) : v)) as T

type Entries = Map<string, Entry>
/** Sets one entry, its path's placeholders filled; a path set replaces every entry at or below it, and null removes. */
function setEntry(entries: Entries, rawPath: string, entry: Entry | null): void {
  const path = fill(rawPath)
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (entry !== null) entries.set(path, entry)
}
function chainOf(bases: Record<string, { extends?: string; entries: Record<string, Entry> }>, base: string): Entries {
  const b = bases[base]
  if (b === undefined) throw new Error(`no base ${base}`)
  const out = b.extends === undefined ? new Map<string, Entry>() : chainOf(bases, b.extends)
  for (const [path, entry] of Object.entries(b.entries)) setEntry(out, path, entry)
  return out
}
/** A case's drive: its base (this folder's, or ../handoff/bases.json's with `from`), then its own `set`. */
function caseEntries(c: A2Case): Entries {
  if (c.drive.from !== undefined && c.drive.from !== '../handoff/bases.json') throw new Error(`${c.id}: a base from ${c.drive.from}`)
  const out = chainOf(c.drive.from === undefined ? A2.bases : HANDOFF.bases, c.drive.base)
  for (const [path, entry] of Object.entries(c.drive.set ?? {})) setEntry(out, path, entry)
  return out
}

const memberBytes = (name: string): Buffer => latin1(`${name}: a member of the test drive\n`.repeat(3))
/** An entry's bytes by ../handoff/schema.md's forms (`own` line ends: the twin's writer, CR LF for cmd, LF else). */
function entryBytes(entry: Entry, pid: number = PIDS.own): Buffer {
  const eol = entry.eol as string | undefined
  const end = eol === 'crlf' || (eol === 'own' && OS === 'win32') ? '\r\n' : '\n'
  if (typeof entry.text === 'string') return latin1(fill(entry.text, pid))
  if (Array.isArray(entry.lines)) return latin1(entry.lines.map((line) => fill(line, pid) + end).join(''))
  if (entry.empty === true) return Buffer.alloc(0)
  if (typeof entry.hex === 'string') return Buffer.from(entry.hex, 'hex')
  if (typeof entry.file === 'string') return latin1(`file ${entry.file}\n`)
  if (typeof entry.stand === 'string') return latin1(`stand ${entry.stand}\n`)
  if (typeof entry.script === 'string') return memberBytes(entry.script)
  throw new Error(`an entry this harness does not build: ${JSON.stringify(entry)}`)
}
/** Whether the entries hold a folder at `path` (the entry itself, or an entry below it). */
const holdsFolder = (entries: Entries, path: string): boolean => entries.get(path)?.dir === true || [...entries.keys()].some((key) => key.startsWith(`${path}/`))

function writeStagedUpdate(at: string, version: string): void {
  mkdirSync(join(at, 'files'), { recursive: true })
  const files = HANDOFF.members.map((member) => {
    const name = member.replace('1.1.0', version)
    const bytes = memberBytes(name)
    writeFileSync(join(at, 'files', name), bytes)
    return { name, size: bytes.length, sha256: sha256(bytes) }
  })
  const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', files }
  writeFileSync(join(at, 'hilbertraum-release.dsse.json'), envelopeBytes(Buffer.from(JSON.stringify(payload)), { sign: 'test' }, SIGNERS))
  writeFileSync(join(at, 'staged.json'), JSON.stringify({ format: 1, version, files }))
  writeFileSync(join(at, 'staged.txt'), files.map((f) => `${f.size} ${f.name}\n`).join(''))
}

function writeEntry(root: string, path: string, entry: Entry, entries: Entries, pid?: number): void {
  const at = join(root, ...path.split('/'))
  mkdirSync(dirname(at), { recursive: true })
  if (entry.dir === true) mkdirSync(at, { recursive: true })
  else if (typeof entry.link === 'string') symlinkSync(join(root, ...entry.link.split('/')), at, holdsFolder(entries, entry.link) ? 'dir' : 'file')
  else if (typeof entry.junction === 'string') {
    // A junction names a folder: made to the folder the drive holds, else to one made for it, which then goes.
    const target = join(root, ...entry.junction.split('/'))
    const held = holdsFolder(entries, entry.junction)
    mkdirSync(target, { recursive: true })
    symlinkSync(target, at, 'junction')
    if (!held) rmdirSync(target)
  } else if (typeof entry.stagedUpdate === 'object' && entry.stagedUpdate !== null) writeStagedUpdate(at, (entry.stagedUpdate as { version: string }).version)
  else {
    writeFileSync(at, entryBytes(entry, pid))
    if (typeof entry.secondName === 'string') {
      const twin = join(root, ...entry.secondName.split('/'))
      mkdirSync(dirname(twin), { recursive: true })
      linkSync(at, twin)
    }
  }
}
function writeDrive(root: string, entries: Entries, pid?: number): void {
  for (const [path, entry] of [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) writeEntry(root, path, entry, entries, pid)
}
/** What another process changes before a `then` event: the name removed, then the entry put there. */
function replaceEntry(root: string, path: string, entry: Entry | null): void {
  rmSync(join(root, ...path.split('/')), { recursive: true, force: true })
  if (entry !== null) writeEntry(root, path, entry, new Map([[path, entry]]))
}

/** Every entry under `root` by its path: a folder, a link or junction with its target (never followed), or a file with
 *  its number of names and its SHA-256. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string, rel: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      const key = rel === '' ? name : `${rel}/${name}`
      const stats = lstatSync(path)
      if (stats.isSymbolicLink()) out.set(key, `link ${readlinkSync(path)}`)
      else if (stats.isDirectory()) {
        out.set(key, 'dir')
        walk(path, key)
      } else out.set(key, `file ${stats.nlink} ${sha256(readFileSync(path))}`)
    }
  }
  walk(root, '')
  return out
}

/** NTFS's per-folder case sensitivity on `dir` (Windows 10 1803 on): fsutil grants it to the folder's owner without an
 *  elevated prompt (precedent: tests/integration/release-tooling-archive.test.ts). */
const setCaseSensitive = (dir: string): boolean => spawnSync('fsutil.exe', ['file', 'setCaseSensitiveInfo', dir, 'enable'], { windowsHide: true }).status === 0
/** Whether a scratch folder here holds two names that differ only in letter case (on win32, once fsutil set it). */
function canHoldBothCases(): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'hr-confirm-case-probe-'))
  try {
    if (OS === 'win32' && !setCaseSensitive(dir)) return false
    writeFileSync(join(dir, 'probe.txt'), 'a')
    writeFileSync(join(dir, 'PROBE.TXT'), 'b')
    return readdirSync(dir).length === 2
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const CASE_SENSITIVE = A2.cases.some((c) => c.host?.caseSensitive === true) && canHoldBothCases()

interface World {
  readonly dir: string
  readonly root: string
}
function makeWorld(caseSensitive = false): World {
  const dir = tempRoot('updates-confirm')
  const root = join(dir, 'drive')
  mkdirSync(root)
  // Set on the drive's root before any entry is made, so `updates/` and the folders below inherit it (the schema).
  if (caseSensitive && OS === 'win32' && !setCaseSensitive(root)) throw new Error('fsutil refused the flag its probe was granted')
  return { dir, root }
}

interface AuditRow {
  readonly type: string
  readonly message: string
  readonly metadata: Record<string, unknown> | undefined
}
interface Probe {
  /** Every call on the drive the service made while `counting` (`<call> <path from the root>`). */
  readonly calls: string[]
  counting: boolean
  /** Every staging call, root read and log append throws at once (the row "a file system that throws at window up"). */
  throwing: boolean
  /** The root's listing through the start step's calls fails (EIO, scandir): the literal reading of `list .`. */
  rootListFails: boolean
  /** The `lstat` of this one path (from the root) fails (EIO) while every other call answers: a row sets it. */
  lstatFails: string | null
  sweepReached: boolean
  readonly releaseSweep: () => void
  readonly hangReached: Promise<void>
  readonly releaseHang: () => void
}
interface Proc {
  readonly service: UpdateService
  readonly audit: AuditRow[]
  readonly admits: { value: boolean }
  readonly mono: { value: number }
  readonly probe: Probe
  readonly running: string
}

/** One start of the app on the drive (one process): step (1), the service and, unless its back end failed, the audit
 *  sink index.ts sets (updateAuditHook over a recorder; `admits` is workspaceAdmitsWork). `own`: the case's own event,
 *  so its faults, hangs, `during` and held sweep apply (none holds for a `then` entry). */
function startProcess(w: World, c: A2Case, variant: Variant, own: boolean): Proc {
  const root = w.root
  const rel = (path: string): string => {
    const r = relative(root, path).split(sep).join('/')
    return r === '' ? '.' : r
  }
  const faults = own ? (c.faults ?? []) : []
  const hangs = own ? (c.hangs ?? []) : []
  const during = own ? (c.during ?? []).find((d) => d.after === 'lstat') : undefined
  const holdSweep = own && c.event?.sweep === 'never-ends'
  let reached = (): void => undefined
  let releaseHang = (): void => undefined
  let releaseSweep = (): void => undefined
  const hangReached = new Promise<void>((resolve) => (reached = resolve))
  const hangHeld = new Promise<void>((resolve) => (releaseHang = resolve))
  const sweepHeld = new Promise<void>((resolve) => (releaseSweep = resolve))
  const probe: Probe = { calls: [], counting: false, throwing: false, rootListFails: false, lstatFails: null, sweepReached: false, releaseSweep, hangReached, releaseHang }
  const note = (call: string, path: string): void => {
    if (probe.counting) probe.calls.push(`${call} ${rel(path)}`)
  }
  const trip = (call: string): void => {
    if (probe.throwing) throw failure('EIO', call)
  }
  /** A fault with a code on this call at this path (the confirm schema's `op` and `path`). */
  const codeFault = (op: string, path: string): Error | null => {
    const f = faults.find((x) => x.op === op && x.path === rel(path) && typeof x.code === 'string')
    return f === undefined ? null : failure(f.code!, f.syscall ?? op)
  }
  /** `op: "write"`: every call that would change an entry at or below the fault's path fails with its code. */
  const writeFault = (path: string, call: string): Error | null => {
    const r = rel(path)
    const f = faults.find((x) => x.op === 'write' && (x.path === '.' || r === x.path || r.startsWith(`${x.path}/`)))
    return f === undefined ? null : failure(f.code!, call)
  }
  /** `hangs`: the call does not answer until the row releases it (then it fails, leaving the entry). */
  const hang = async (op: string, path: string): Promise<void> => {
    if (!hangs.some((h) => h.op === op && h.path === rel(path))) return
    reached()
    await hangHeld
    throw failure('EBUSY', op)
  }
  const unconfirmed = join(root, 'updates', 'unconfirmed.txt')
  const stagingDir = join(root, 'updates', 'staging')
  const short = faults.find((x) => x.op === 'read' && x.path === FILE && typeof x.short === 'number')?.short
  let swapped = false
  const calls: StagingFileSystem = {
    readdir: async (path) => {
      note('readdir', path)
      const e = codeFault('list', path)
      if (e !== null) throw e
      return NODE_STAGING_FS.readdir(path)
    },
    lstat: async (path) => {
      note('lstat', path)
      if (probe.lstatFails !== null && rel(path) === probe.lstatFails) throw failure('EIO', 'lstat')
      // The sweep's own call (planSweep's lstat of a `staging` its listing did not name): held while the case says so.
      if (holdSweep && path === stagingDir) {
        probe.sweepReached = true
        await sweepHeld
      }
      const e = path === unconfirmed ? codeFault('lstat', path) : null
      if (e !== null) throw e
      const stats = await NODE_STAGING_FS.lstat(path)
      if (during !== undefined && !swapped && path === unconfirmed) {
        // After the first lstat of the file, before its open: the old file moves out of the root by a rename (so no file
        // system gives its number to the new one), and the new one takes the name (confirm/schema.md `during`).
        swapped = true
        renameSync(unconfirmed, join(w.dir, 'replaced-unconfirmed.txt'))
        writeFileSync(unconfirmed, entryBytes(during.set[FILE]!))
      }
      return stats
    },
    realpath: async (path) => {
      note('realpath', path)
      return NODE_STAGING_FS.realpath(path)
    },
    mkdir: async (path) => {
      note('mkdir', path)
      const e = writeFault(path, 'mkdir')
      if (e !== null) throw e
      return NODE_STAGING_FS.mkdir(path)
    },
    rmdir: async (path) => {
      note('rmdir', path)
      const e = codeFault('rmdir', path) ?? writeFault(path, 'rmdir')
      if (e !== null) throw e
      await hang('rmdir', path)
      return NODE_STAGING_FS.rmdir(path)
    },
    unlink: async (path) => {
      note('unlink', path)
      const e = codeFault('unlink', path) ?? writeFault(path, 'unlink')
      if (e !== null) throw e
      return NODE_STAGING_FS.unlink(path)
    },
    rename: async (from, to) => {
      note('rename', from)
      const e = writeFault(from, 'rename') ?? writeFault(to, 'rename')
      if (e !== null) throw e
      return NODE_STAGING_FS.rename(from, to)
    },
    statfs: async (path) => {
      note('statfs', path)
      return NODE_STAGING_FS.statfs(path)
    },
    open: async (path, flags) => {
      note('open', path)
      const writes = typeof flags === 'string' ? /[wa+]/.test(flags) : (flags & WRITE_FLAGS) !== 0
      const e = (writes ? writeFault(path, 'open') : null) ?? (path === unconfirmed ? codeFault('open', path) : null)
      if (e !== null) throw e
      const handle = await NODE_STAGING_FS.open(path, flags)
      if (path !== unconfirmed) return handle
      const fstat = codeFault('fstat', path)
      const read = codeFault('read', path)
      return {
        ...handle,
        stat: fstat === null ? handle.stat : () => Promise.reject(fstat),
        read:
          read !== null
            ? () => Promise.reject(read)
            : short === undefined
              ? handle.read
              : (buffer, offset, length, position) => handle.read(buffer, offset, Math.max(0, Math.min(length, short - position)), position)
      }
    }
  }
  // Each staging call throws at once, before it starts, while `throwing` is set.
  const staging = Object.fromEntries(
    Object.entries(calls).map(([name, call]) => [
      name,
      (...args: unknown[]) => {
        trip(name)
        return (call as (...a: unknown[]) => unknown)(...args)
      }
    ])
  ) as unknown as StagingFileSystem
  const start: StartFileSystem = {
    readdirSync: (path) => {
      note('readdirSync', path)
      if (probe.rootListFails && path === root) throw failure('EIO', 'scandir')
      return NODE_START_FS.readdirSync(path)
    },
    lstatSync: (path) => {
      note('lstatSync', path)
      return NODE_START_FS.lstatSync(path)
    }
  }
  const io: ApplyingIo = {
    ...NODE_APPLYING_IO,
    unlink: async (path) => {
      const e = codeFault('unlink', path) ?? writeFault(path, 'unlink')
      if (e !== null) throw e
      return NODE_APPLYING_IO.unlink(path)
    },
    rmdir: async (path) => {
      const e = codeFault('rmdir', path) ?? writeFault(path, 'rmdir')
      if (e !== null) throw e
      await hang('rmdir', path)
      return NODE_APPLYING_IO.rmdir(path)
    },
    rename: async (from, to) => {
      const e = writeFault(from, 'rename') ?? writeFault(to, 'rename')
      if (e !== null) throw e
      return NODE_APPLYING_IO.rename(from, to)
    }
  }
  const updateLog = join(root, 'updates', 'update.log')
  const appendLog: UpdateServiceDeps['appendLog'] = (paths, event, fields) => {
    trip('append')
    note('append', updateLog)
    if (writeFault(updateLog, 'open') !== null) return false
    return appendUpdateLogLine(paths, event, fields)
  }
  const running = c.host?.running ?? '1.1.0'
  const driveApp = (): boolean => c.host?.driveApp !== false
  // confirm/schema.md: "its `given` says that the service's own check answers that version for this start".
  const older = /older-than-the-drive check answers version (\S+) for/.exec(c.given ?? '')?.[1]
  // T7.9 part B (record row "Older than the drive": "the start's answer and the service's are one read"): the start's
  // answer, from one listing of the root made before the service is built, as the deps module makes it
  // (`update-service-deps.ts`), with the real check; step (0) takes it, and a listing that failed makes step (0) throw
  // (`START_CHECK.fails`, one row's). A `given` that names a version is held against the real check's answer. The
  // case's own faults are the service's calls' (`reads.rootApps` below), never this read. _Was:_ a stub answering the
  // `given`'s version.
  const startCheck = ((): { readonly answer: { version: string } | null } | { readonly failed: Error } => {
    if (START_CHECK.fails) return { failed: failure('EIO', 'scandir') }
    return { answer: olderThanDrive({ platform: OS, runningVersion: semver(running), rootApps: rootApps(root) }) }
  })()
  if (older !== undefined) expect(startCheck, 'the case\u{2019}s given: the check answers its version').toEqual({ answer: { version: older } })
  const step1 = createStep1({
    platform: OS,
    computer: () => ({ os: OS, boot: BOOT }),
    pids: { own: PIDS.own, parent: PIDS.parent },
    driveApp,
    signal: (pid) => (pid === PIDS.live ? 'live' : 'dead'),
    delay: async () => undefined,
    sync: NODE_APPLYING_SYNC_IO,
    io
  })
  const mono = { value: 1_000 }
  const service = createUpdateService({
    paths: { rootPath: root, configPath: join(root, 'config'), isPreparedDrive: true },
    keys: KEYS,
    runningVersion: semver(running),
    host: { platform: OS, osVersion: () => (OS === 'linux' ? null : '10.0.26300'), glibc: () => (OS === 'linux' ? '2.39' : null), uiLanguage: () => 'en' },
    clock: { now: () => Date.parse('2026-12-12T10:00:00Z'), monotonic: () => mono.value },
    reads: {
      policy: readUpdatePolicy,
      driveRelease: readDriveRelease,
      rootApps: (path): readonly RootApp[] => {
        trip('rootApps')
        note('rootApps', path)
        const e = codeFault('list', path)
        if (e !== null) throw e
        return rootApps(path)
      },
      kitSupport: readKitSupport,
      buildDate: () => null
    },
    chooseFile: async () => null,
    appendLog,
    fs: { bundle: NODE_BUNDLE_FS, staging, start },
    startHook: step1,
    handoff: {
      step1,
      olderThanDrive: () => {
        if ('failed' in startCheck) throw startCheck.failed
        return startCheck.answer
      },
      driveApp,
      syncedFolder: async () => false,
      computer: () => ({ os: OS, boot: BOOT })
    }
  })
  const audit: AuditRow[] = []
  const admits = { value: variant === 'unlocked' }
  const record: AuditRecorder = (type, message, metadata) => void audit.push({ type, message, metadata })
  if (variant !== 'start-failed') service.setAuditHook(updateAuditHook(record, () => admits.value))
  return { service, audit, admits, mono, probe, running }
}

interface Mark {
  readonly snap: Map<string, string>
  readonly log: Buffer
  readonly last: Buffer
  readonly audit: number
}
const bytesAt = (w: World, path: string): Buffer => {
  try {
    return readFileSync(join(w.root, ...path.split('/')))
  } catch {
    return Buffer.alloc(0)
  }
}
/** The drive right before an event: its entries, the two append-only files' bytes, the audit rows so far. */
const markOf = (w: World, p: Proc | null): Mark => ({ snap: snapshot(w.root), log: bytesAt(w, 'updates/update.log'), last: bytesAt(w, 'updates/last-result.txt'), audit: p?.audit.length ?? 0 })
/** An append-only file's lines (its `t=` field left out, ../handoff/schema.md). */
const linesOf = (bytes: Buffer): string[] =>
  bytes
    .toString('latin1')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.replace(/ t=\S+$/, ''))
const under = (key: string, path: string): boolean => key === path || key.startsWith(`${path}/`)
const subtree = (snap: Map<string, string>, path: string): string[] => [...snap].filter(([key]) => under(key, path)).map(([key, value]) => `${key} ${value}`).sort()
const childrenOf = (snap: Map<string, string>, folder: string): string[] =>
  [...snap.keys()].filter((key) => key.startsWith(`${folder}/`) && !key.slice(folder.length + 1).includes('/')).map((key) => key.slice(folder.length + 1)).sort()

function checkPath(label: string, path: string, want: Json, before: Map<string, string>, now: Map<string, string>): void {
  const at = `${label}: ${path}`
  if (want.absent === true) expect(subtree(now, path), `${at} absent`).toEqual([])
  else if (want.unchanged === true) expect(subtree(now, path), `${at} unchanged`).toEqual(subtree(before, path))
  else if (want.empty === true) expect(now.get(path), `${at} an empty file with one name`).toBe(EMPTY_FILE)
  else if (want.dir === true) expect(subtree(now, path), `${at} an empty folder`).toEqual([`${path} dir`])
  else if (typeof want.text === 'string') expect(now.get(path), `${at} its bytes`).toBe(fileKey(latin1(fill(want.text))))
  else throw new Error(`${at}: a form this harness does not check: ${JSON.stringify(want)}`)
}

/** An event's end on the drive (confirm/schema.md "The expected end"): the lines appended to update.log and
 *  last-result.txt, `confirms`, `newly`, `after` (its `paths`, `only` and `rest`, every append-only file up to its
 *  appended lines), and the audit rows the event wrote (record §8.6: `update_applied` at the confirmation only when the
 *  workspace admits work, `unlocked`; never otherwise). */
function checkDrive(label: string, e: A2Expect, w: World, mark: Mark, p: Proc, variant: Variant): void {
  const now = snapshot(w.root)
  const log = bytesAt(w, 'updates/update.log')
  expect(log.subarray(0, mark.log.length).equals(mark.log), `${label}: update.log only appended to`).toBe(true)
  expect(linesOf(log.subarray(mark.log.length)), `${label}: update.log`).toEqual(e.log.map((line) => fill(line)))
  const last = bytesAt(w, 'updates/last-result.txt')
  expect(last.subarray(0, mark.last.length).equals(mark.last), `${label}: last-result.txt only appended to`).toBe(true)
  if (e.lastResult !== undefined) expect(linesOf(last.subarray(mark.last.length)), `${label}: last-result.txt`).toEqual(e.lastResult)
  const marker = `updates/confirmed/${p.running}_${OS}`
  if (e.confirms) expect(now.has(marker), `${label}: confirmed/V_<os> stands`).toBe(true)
  else expect(now.get(marker), `${label}: confirmed/V_<os> as it was`).toBe(mark.snap.get(marker))
  if (e.newly === true) {
    expect(mark.snap.has(marker), `${label}: no marker before`).toBe(false)
    expect(now.get(marker), `${label}: the marker newly made, empty`).toBe(EMPTY_FILE)
  }
  if (e.newly === false) expect(mark.snap.has(marker), `${label}: the marker was there`).toBe(true)
  const named = Object.keys(e.after?.paths ?? {}).map((path) => fill(path))
  for (const [path, want] of Object.entries(e.after?.paths ?? {})) checkPath(label, fill(path), want, mark.snap, now)
  for (const [folder, names] of Object.entries(e.after?.only ?? {})) expect(childrenOf(now, fill(folder)), `${label}: only in ${folder}`).toEqual(names.map((n) => fill(n)).sort())
  if (e.after?.rest === 'unchanged') {
    // ../handoff/schema.md: "every path of the drive before that `paths` does not name is as it was": free are the
    // append-only files (checked above) and a named path with what is below it.
    const free = (key: string): boolean => key === 'updates/update.log' || key === 'updates/last-result.txt' || named.some((n) => under(key, n))
    const changed = [...mark.snap.keys()].filter((key) => !free(key) && mark.snap.get(key) !== now.get(key))
    expect(changed, `${label}: the rest of the drive (every path it held before) unchanged`).toEqual([])
    // Beside the golden (the record's row "`unconfirmed.txt` names this app's version `V`": its one create is the
    // marker): a path the event made is a named one, a folder made for one, or, in a start that confirms, the marker
    // and its folder `updates/confirmed`.
    const made = (key: string): boolean =>
      named.some((n) => under(key, n) || n.startsWith(`${key}/`)) || (e.confirms && (key === marker || key === 'updates/confirmed'))
    expect([...now.keys()].filter((key) => !mark.snap.has(key) && !made(key)), `${label}: no other path made`).toEqual([])
  }
  const rows = p.audit.slice(mark.audit)
  if (e.audit !== undefined) expect(rows, `${label}: audit`).toEqual(e.audit)
  const handed = variant === 'unlocked' && e.newly === true ? [{ type: 'update_applied', message: A2.audit.message, metadata: { version: p.running } }] : []
  expect(rows, `${label}: what the audit hook wrote at this event (${variant})`).toEqual(handed)
}

/** The next status answer: `updated` (set in the start that newly made the marker, from that moment on: in the event
 *  that starts a process, null unless it did), `status`'s values, and `window` (`UPD-UPDATED` stands while `updated`
 *  does: the window shows it from there, part B). */
async function checkStatus(label: string, e: A2Expect, p: Proc, first: boolean): Promise<void> {
  p.mono.value += 1_000
  const status = await within(p.service.status(), `${label}: the status answer`)
  const drive = status.drive
  if (drive.kind !== 'prepared') throw new Error(`${label}: the drive status is ${drive.kind}`)
  if (first) expect(drive.updated === null ? null : drive.updated.version, `${label}: updated`).toBe(e.newly === true ? p.running : null)
  if (e.status?.updated === null) expect(drive.updated, `${label}: status.updated`).toBeNull()
  else if (e.status?.updated !== undefined) expect(drive.updated, `${label}: status.updated`).toMatchObject(fillJson(e.status.updated))
  // P8 (T7.5b; record 5.7 `offer` (P8 adds)): `continue` gains `mode` and `to`, `forward` and null where handoff.txt reads
  // no `mode back`, as no case here does (the golden holds P7's shape).
  const offer = (e.status?.offer as { kind?: unknown } | null | undefined)?.kind === 'continue' ? { ...(e.status!.offer as object), mode: 'forward', to: null } : e.status?.offer
  if (e.status?.offer !== undefined) expect(drive.offer, `${label}: status.offer`).toEqual(offer)
  if (e.window !== undefined) expect(drive.updated === null ? null : 'UPD-UPDATED', `${label}: the window's notice`).toBe(e.window === null ? null : (e.window.code as string))
}

/** The turns already queued, run: enough for a promise that waits on a timer alone to show it has not settled. */
const turns = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve))
}

/** The case's own event: the start, then the first window's call, by the case's form. */
async function firstWindow(c: A2Case, variant: Variant, w: World, mark: Mark, p: Proc): Promise<void> {
  const label = `${c.id} (${variant})`
  if (c.event?.start !== true || variant === 'start-failed') {
    // No window-up call: no window has shown yet, or the back end failed (Q4: main calls nothing, index.ts's pin).
    await within(p.service.status(), `${label}: the start step`)
    checkDrive(label, c.expect, w, mark, p, variant)
    return checkStatus(label, c.expect, p, true)
  }
  const confirmation = p.service.confirmAtWindowUp()
  if (c.event.sweep === 'never-ends') {
    // `wait: removal`: the 10 s never pass here (setTimeout is faked and never moved), the sweep never ends, and the
    // confirmation settles all the same; the channels' wait still holds while it does.
    await within(confirmation, `${label}: the confirmation while the sweep never ends`)
    await until(() => p.probe.sweepReached, `${label}: the sweep at its held call`)
    let answered = false
    void p.service.status().then(() => (answered = true))
    await turns()
    expect(answered, `${label}: the sweep still holds the channels`).toBe(false)
    expect(c.expect.wait, `${label}: wait`).toBe('removal')
    checkDrive(label, c.expect, w, mark, p, variant)
    p.probe.releaseSweep()
    return checkStatus(label, c.expect, p, true)
  }
  if ((c.hangs ?? []).length > 0) {
    // `wait: 10s`: the removal does not end; the confirmation goes on when START_WAIT_MS has passed, not a ms before.
    let settled = false
    void confirmation.then(() => (settled = true))
    await within(p.probe.hangReached, `${label}: step (1)\u{2019}s removal at its held call`)
    await turns()
    expect(settled, `${label}: waiting for the removal`).toBe(false)
    vi.advanceTimersByTime(START_WAIT_MS - 1)
    await turns()
    expect(settled, `${label}: still waiting 1 ms before the 10 s`).toBe(false)
    vi.advanceTimersByTime(1)
    await within(confirmation, `${label}: the confirmation once the 10 s passed`)
    expect(c.expect.wait, `${label}: wait`).toBe('10s')
    checkDrive(label, c.expect, w, mark, p, variant)
    p.probe.releaseHang()
    await checkStatus(label, c.expect, p, true)
    // The released call fails and the removal ends with the folder there: the row leaves no work running behind it.
    await untilValue(async () => {
      const status = await p.service.status()
      return status.drive.kind === 'prepared' && !status.drive.sweeping
    }, `${label}: the start step\u{2019}s end once the call answered`)
    return
  }
  await within(confirmation, `${label}: the window-up call`)
  await within(p.service.status(), `${label}: the start step`)
  checkDrive(label, c.expect, w, mark, p, variant)
  return checkStatus(label, c.expect, p, true)
}

async function runCase(c: A2Case, variant: Variant): Promise<void> {
  const w = makeWorld(c.host?.caseSensitive === true)
  writeDrive(w.root, caseEntries(c))
  const timed = c.event?.sweep === 'never-ends' || (c.hangs ?? []).length > 0
  if (timed) vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const p = startProcess(w, c, variant, true)
    await firstWindow(c, variant, w, markOf(w, null), p)
    for (const [i, t] of (c.expect.then ?? []).entries()) {
      const label = `${c.id} (${variant}), then ${i + 1} ${JSON.stringify(t.event)}`
      for (const [path, entry] of Object.entries(t.set ?? {})) replaceEntry(w.root, fill(path), entry)
      const fresh = t.event.start === true
      const mark = markOf(w, fresh ? null : p)
      // `{"start": true}`: a new process meets the drive as it stands; a window event: the same process again.
      const q = fresh ? startProcess(w, c, variant, false) : p
      await within(q.service.confirmAtWindowUp(), `${label}: the window-up call`)
      await within(q.service.status(), `${label}: the start step`)
      checkDrive(label, t.expect, w, mark, q, variant)
      await checkStatus(label, t.expect, q, fresh)
    }
  } finally {
    if (timed) vi.useRealTimers()
  }
}

/** Why a case is not run on this box, or null: a host of another system (each runs on its own leg); a symbolic link
 *  this account may not make; a case-sensitive drive this box cannot make. */
function a2SkipReason(c: A2Case): string | null {
  if (c.host?.os !== undefined && c.host.os !== OS) return `runs on the ${c.host.os} leg`
  const sets = [c.drive.set ?? {}, ...(c.expect.then ?? []).map((t) => t.set ?? {})]
  if (!SYMLINKS && sets.some((set) => Object.values(set).some((entry) => typeof entry?.link === 'string')))
    return 'needs a symbolic link, and this account may make none (the probe in the temp folder was refused: win32 needs the privilege or Developer Mode)'
  if (c.host?.caseSensitive === true && !CASE_SENSITIVE) return OS === 'win32' ? 'needs a case-sensitive folder, and fsutil set none here' : 'needs a case-sensitive file system, and the temp folder is none'
  return null
}
/** Each case runs with the workspace unlocked, locked and at a create. In this block `locked` and `create` run the same
 *  steps on the same drive (only `unlocked` admits work at the confirmation); the create's hand-over is proven in the audit
 *  block. The third variant is kept so a later change that tells them apart is met by every case. */
const variantsOf = (c: A2Case): Variant[] => {
  const workspace = c.host?.workspace
  if (workspace === undefined) return ['unlocked', 'locked', 'create']
  if (workspace !== 'start-failed') throw new Error(`${c.id}: a workspace this harness does not run: ${workspace}`)
  return ['start-failed']
}

describe('the start confirmation: every case of confirm/cases.json through the update service (T7.5a part A2, T7.11)', () => {
  it('the golden holds 88 starts, each in forms this harness builds', () => {
    expect(A2.cases).toHaveLength(88)
    for (const c of A2.cases) {
      for (const f of c.faults ?? []) expect(['list', 'write', 'read', 'rmdir'], `${c.id}: ${JSON.stringify(f)}`).toContain(f.op)
      for (const h of c.hangs ?? []) expect(h.op, `${c.id}: a hang`).toBe('rmdir')
      for (const d of c.during ?? []) expect(d.after, `${c.id}: a during step`).toBe('lstat')
      expect(Object.keys(c.event ?? {}).filter((key) => key !== 'start' && key !== 'sweep'), `${c.id}: its event`).toEqual([])
      for (const t of c.expect.then ?? []) expect(t.event.start === true || t.event.window === 'reopen' || t.event.window === 'second-instance', `${c.id}: a then event`).toBe(true)
    }
  })

  for (const c of A2.cases) {
    const skip = a2SkipReason(c)
    for (const variant of variantsOf(c)) {
      if (skip !== null) it.skip(`${c.id} (${variant}) (skipped: ${skip})`, () => undefined)
      else it(`${c.id} (${variant})`, () => runCase(c, variant))
    }
  }
})

// ---- the six `updated` cases (record §5.7 "`UPD-UPDATED`"): `summary` from the kept envelope
// `updates/applied/<V>.dsse.json`, read and verified as `Start files` reads it, only §2.4's ten language keys with a
// valid value; null when absent, not verified, of another version, without a summary, or over 4 MiB. Each runs
// `cf-first-system-confirms` with the envelope the case's `given` names.

const SUMMARY = { en: 'Fixes the start on drives with long names.', de: 'Behebt den Start auf Laufwerken mit langen Namen.' }
function appliedEnvelope(version: string, withSummary: boolean, sign: 'test' | 'other' = 'test', padTo?: number): Buffer {
  const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', ...(withSummary ? { summary: SUMMARY } : {}), files: [] }
  return envelopeBytes(Buffer.from(JSON.stringify(payload)), padTo === undefined ? { sign } : { sign, padTo }, SIGNERS)
}
const APPLIED_ENVELOPES: Record<string, () => Buffer | null> = {
  'cf-summary-from-the-kept-envelope': () => appliedEnvelope('1.1.0', true),
  'cf-summary-envelope-missing': () => null,
  'cf-summary-envelope-does-not-verify': () => appliedEnvelope('1.1.0', true, 'other'),
  'cf-summary-envelope-of-another-version': () => appliedEnvelope('1.1.1', true),
  'cf-summary-payload-has-none': () => appliedEnvelope('1.1.0', false),
  'cf-summary-envelope-over-4-mib': () => appliedEnvelope('1.1.0', true, 'test', ENVELOPE_MAX_BYTES + 1)
}
/** The golden's `<the payload's xx text>`: the text the harness's payload holds for that key. */
const withSummaryTexts = (value: Json): Json =>
  JSON.parse(JSON.stringify(value), (_k, v: unknown) => {
    const m = typeof v === 'string' ? /^<the payload's (\w+) text>$/.exec(v) : null
    return m === null ? v : SUMMARY[m[1] as keyof typeof SUMMARY]
  }) as Json

describe('UPD-UPDATED\u{2019}s summary: the six cases of confirm/cases.json `updated` (record §5.7 "`UPD-UPDATED`")', () => {
  it('the harness builds an envelope for exactly the golden\u{2019}s cases, the large one of 4,194,305 bytes', () => {
    expect(Object.keys(APPLIED_ENVELOPES).sort()).toEqual(A2.updated.cases.map((u) => u.id).sort())
    expect(APPLIED_ENVELOPES['cf-summary-envelope-over-4-mib']!()!.length).toBe(4_194_305)
  })

  const first = A2.cases.find((c) => c.id === 'cf-first-system-confirms')!
  for (const u of A2.updated.cases) {
    it(u.id, async () => {
      const w = makeWorld()
      const entries = caseEntries(first)
      setEntry(entries, 'updates/applied/1.1.0.dsse.json', null)
      writeDrive(w.root, entries)
      const bytes = APPLIED_ENVELOPES[u.id]!()
      if (bytes !== null) writeFileSync(join(w.root, 'updates', 'applied', '1.1.0.dsse.json'), bytes)
      const p = startProcess(w, first, 'unlocked', true)
      await within(p.service.confirmAtWindowUp(), `${u.id}: the window-up call`)
      p.mono.value += 1_000
      const status = await within(p.service.status(), `${u.id}: the status answer`)
      if (status.drive.kind !== 'prepared') throw new Error(`${u.id}: the drive status is ${status.drive.kind}`)
      expect(status.drive.updated).toEqual(withSummaryTexts(u.expect.updated))
    })
  }
})

// ---- the eight `audit` cases (record §8.6 `update_applied`; the module row: an `update_applied` dropped at the
// confirmation is kept, one, and handed over again once at the process's first `onUnlocked`, an unlock or a create).
// Each runs the start case its `given` names in a workspace that admits no work at window up (`create` when the given
// says so, else `locked`), its later windows in the same process, then the first unlock or create (the service's
// `workspaceUnlocked`, which index.ts calls from its onUnlocked), unless the process ends at the unlock screen.

describe('update_applied for the audit hook: the eight cases of confirm/cases.json `audit` (record §8.6)', () => {
  for (const a of A2.audit.cases) {
    const ref = A2.cases.find((c) => c.id === /^(cf-[a-z0-9-]+)/.exec(a.given)?.[1])
    const skip = ref === undefined ? 'its given names no case of the folder' : a2SkipReason(ref)
    if (skip !== null) {
      it.skip(`${a.id} (skipped: ${skip})`, () => undefined)
      continue
    }
    it(a.id, async () => {
      const c = ref!
      const variant: Variant = /\bthen a create\b/.test(a.given) ? 'create' : 'locked'
      const w = makeWorld(c.host?.caseSensitive === true)
      writeDrive(w.root, caseEntries(c))
      const p = startProcess(w, c, variant, true)
      await within(p.service.confirmAtWindowUp(), `${a.id}: the window-up call`)
      await within(p.service.status(), `${a.id}: the start step`)
      for (const t of c.expect.then ?? []) {
        // A later window of the same process; a later start is another process, not this one's.
        if (t.event.window === undefined) break
        for (const [path, entry] of Object.entries(t.set ?? {})) replaceEntry(w.root, fill(path), entry)
        await within(p.service.confirmAtWindowUp(), `${a.id}: the later window`)
      }
      expect(p.audit, `${a.id}: nothing written while the workspace admits no work`).toEqual([])
      if (!/ends at the unlock screen/.test(a.given)) {
        p.admits.value = true
        p.service.workspaceUnlocked()
      }
      expect(p.audit.map(({ type, metadata }) => ({ type, metadata })), a.id).toEqual(a.expect.audit)
      for (const row of p.audit) expect(row.message, `${a.id}: the message`).toBe(A2.audit.message)
      p.service.workspaceUnlocked()
      expect(p.audit, `${a.id}: handed over once`).toHaveLength(a.expect.audit.length)
      if (a.expect.record !== undefined) expect(linesOf(bytesAt(w, 'updates/update.log')), `${a.id}: the record`).toContain(fill(a.expect.record))
    })
  }
})

// ---- beside the golden (the brief's rows): T7.11 by the apply's own journal; Q5, Q6 and a root its start step finds
// no real `updates/` in, by the calls the window-up call makes; S2 through the service with the support field; the long
// versions on both lines; a file system that throws at window up.

describe('the start confirmation beside the golden', () => {
  it('T7.11: an interrupted back apply, its journal as the apply writes it (journal-states j2-journal-as-written-back), holds the confirmation: nothing recorded, removed or logged', async () => {
    const drive = JSON.parse(readFileSync(join(FIXTURES, 'journal-states', 'drive.json'), 'utf8')) as { bases: Record<string, { extends?: string; entries: Record<string, Entry> }> }
    const states = JSON.parse(readFileSync(join(FIXTURES, 'journal-states', 'states.json'), 'utf8')) as {
      cases: Array<{ id: string; before: { base: string }; expect: { after: { paths: Record<string, Entry> } } }>
    }
    const j2 = states.cases.find((s) => s.id === 'j2-journal-as-written-back')!
    const entries = chainOf(drive.bases, j2.before.base)
    for (const [path, spec] of Object.entries(j2.expect.after.paths)) if (spec.unchanged !== true) setEntry(entries, path, spec.absent === true ? null : spec)
    expect(entries.get('updates/applying/journal.txt')?.lines, 'the journal of a back apply').toContain('mode back')
    const w = makeWorld()
    writeDrive(w.root, entries, PIDS.dead)
    const before = snapshot(w.root)
    const c: A2Case = { id: 't7.11', drive: { base: j2.before.base }, event: { start: true }, expect: { confirms: false, log: [] } }
    const p = startProcess(w, c, 'unlocked', true)
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    await within(p.service.status(), 'the start step')
    expect(snapshot(w.root), 'the drive as it was: no marker, no count file removed, unconfirmed.txt kept, no line').toEqual(before)
    expect(p.audit).toEqual([])
    const status = await p.service.status()
    if (status.drive.kind !== 'prepared') throw new Error('no prepared drive')
    expect(status.drive.updated).toBeNull()
    expect(status.drive.inProgress, 'updates/applying/ still there').toBe(true)
  })

  const OLDER = 'the service\u{2019}s own older-than-the-drive check answers version 1.2.0 for this start'
  it.each([
    ['an app older than the drive (Q5: the service\u{2019}s own check answers 1.2.0, its artifact at the root)', { given: OLDER, set: { '{artifact:1.2.0}': { file: 'app-own-1.2.0' } } }, false, []],
    ['another copy of the app, not the drive\u{2019}s (Q6)', { host: { driveApp: false } }, false, []],
    ['a root whose listing fails at window up (the literal reading of a `list .` fault): its updates/ is no real folder', {}, true, ['readdirSync .']]
  ] as Array<[string, Partial<A2Case> & { set?: Record<string, Entry> }, boolean, string[]]>)('%s: the window-up call reads and writes none of the confirmation\u{2019}s files', async (_title, over, rootListFails, calls) => {
    const c: A2Case = { id: 'beside', host: over.host, given: over.given, drive: { base: 'updated', set: over.set }, event: { start: true }, expect: { confirms: false, log: [] } }
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    const p = startProcess(w, c, 'unlocked', true)
    await within(p.service.status(), 'the start step')
    const before = snapshot(w.root)
    p.probe.rootListFails = rootListFails
    p.probe.counting = true
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    p.probe.counting = false
    expect(p.probe.calls, 'the calls on the drive at window up').toEqual(calls)
    expect(snapshot(w.root), 'the drive as it was').toEqual(before)
    expect(p.audit).toEqual([])
    p.mono.value += 1_000
    const status = await p.service.status()
    if (status.drive.kind !== 'prepared') throw new Error('no prepared drive')
    expect(status.drive.updated).toBeNull()
  })

  // T7.9 part B (the orchestrator's rulings, "Notes for later briefs": the confirmation must never run on a check that
  // fails; record §4.5 "The start step": the step is caught and decides nothing): the start's one listing of the root
  // fails, so step (0) throws and the start step decides nothing; the window-up call then reads and writes none of the
  // confirmation's files (cf-one-system-drive's drive, which an ordinary start confirms), and `updated` stays null.
  it('a start whose older-than-drive check failed: the window-up call reads and writes none of the confirmation\u{2019}s files', async () => {
    const c: A2Case = { id: 'check-failed', drive: { base: 'one-system' }, event: { start: true }, expect: { confirms: false, log: [] } }
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    const before = snapshot(w.root)
    START_CHECK.fails = true
    let p: Proc
    try {
      p = startProcess(w, c, 'unlocked', true)
    } finally {
      START_CHECK.fails = false
    }
    await within(p.service.status(), 'the start step')
    p.probe.counting = true
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    p.probe.counting = false
    expect(p.probe.calls, 'the calls on the drive at window up').toEqual([])
    expect(snapshot(w.root), 'the drive as it was: no marker, no count reset, no line').toEqual(before)
    expect(p.audit).toEqual([])
    p.mono.value += 1_000
    const status = await p.service.status()
    if (status.drive.kind !== 'prepared') throw new Error('no prepared drive')
    expect(status.drive.updated).toBeNull()
  })

  it.each([
    ['cf-short-read-looks-damaged', 'damaged'],
    ['cf-short-read-looks-valid', '1.1.0']
  ])('S2 through the service (%s): nothing recorded or deleted, and the support copy\u{2019}s Unconfirmed prints what the short read gave (%s), as before', async (id, field) => {
    const c = A2.cases.find((x) => x.id === id)!
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    const before = snapshot(w.root)
    const p = startProcess(w, c, 'unlocked', true)
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    await within(p.service.status(), 'the start step')
    expect(snapshot(w.root), 'the drive as it was').toEqual(before)
    const details = await p.service.supportDetails()
    expect(details.text.split('\n').find((line) => line.startsWith('Unconfirmed: '))).toBe(`Unconfirmed: ${field}`)
  })

  it.each([25, 64])('a running version of %i bytes: confirmed/<V>_<os> holds it whole, the confirmed line says unknown (§5.3 V\u{2019}s cap), update_applied carries it whole', async (n) => {
    const version = `1.1.0-${'a'.repeat(n - 6)}`
    expect(Buffer.byteLength(version)).toBe(n)
    await runCase(
      {
        id: `running-${n}-bytes`,
        host: { running: version },
        // T7.9 part B (recorded; _Was:_ the base's root, this system's app at 1.1.0): the real older-than-drive check
        // puts 1.1.0 above the running pre-release (F-4), so that start is older than the drive and confirms nothing;
        // this row's subject is V's cap, so this system's app at the root carries the running version.
        drive: { base: 'updated', set: { [FILE]: { text: `${version} 271828182845\n` }, '{artifact:1.1.0}': null, [`{artifact:${version}}`]: { file: 'app-own-1.2.0' } } },
        event: { start: true },
        expect: {
          confirms: true,
          newly: true,
          log: ['r1-app {os} confirmed version=unknown'],
          after: { paths: { [`updates/confirmed/${version}_{os}`]: { empty: true }, 'updates/launch-count.txt': { absent: true }, [FILE]: { unchanged: true } }, rest: 'unchanged' }
        }
      },
      'unlocked'
    )
  })

  it.each([25, 64])('a stale version of %i bytes: the unconfirmed-stale line says version=unknown reason=stale', async (n) => {
    const version = `1.2.0-${'b'.repeat(n - 6)}`
    expect(Buffer.byteLength(version)).toBe(n)
    await runCase(
      {
        id: `stale-${n}-bytes`,
        drive: { base: 'updated', set: { [FILE]: { text: `${version} 271828182845\n` } } },
        event: { start: true },
        expect: {
          confirms: false,
          log: ['r1-app {os} unconfirmed-stale version=unknown reason=stale'],
          after: { paths: { [FILE]: { absent: true }, 'updates/launch-count.txt': { absent: true }, 'updates/confirmed': { absent: true } }, rest: 'unchanged' }
        }
      },
      'locked'
    )
  })

  it('a file system that throws at window up: the call settles and never throws (W5), and the latch holds: a second call is the same run', async () => {
    const c = A2.cases.find((x) => x.id === 'cf-first-system-confirms')!
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    const p = startProcess(w, c, 'unlocked', true)
    await within(p.service.status(), 'the start step')
    const before = snapshot(w.root)
    p.probe.throwing = true
    const run = p.service.confirmAtWindowUp()
    await expect(within(run, 'the window-up call')).resolves.toBeUndefined()
    p.probe.throwing = false
    p.probe.counting = true
    expect(p.service.confirmAtWindowUp(), 'the same run').toBe(run)
    await turns()
    expect(p.probe.calls, 'nothing read again').toEqual([])
    expect(snapshot(w.root), 'the drive as it was').toEqual(before)
    expect(p.audit).toEqual([])
  })

  // A2 review lens A, A-1 (T7.11): a folder step (1) held for this start counts as there for the whole start, even when
  // it goes from outside before window up (record §5.4 "Step (1)'s place": "counts as present for this start"; the
  // live-lock row: "left to its script for this start").
  it('a removal cut short holds applying/ for this start: the folder then goes from outside before window up, and the start still confirms nothing', async () => {
    const c = A2.cases.find((x) => x.id === 'cf-removal-cut-short-no-confirmation')!
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    const p = startProcess(w, c, 'unlocked', true)
    await within(p.service.status(), 'the start step')
    expect(snapshot(w.root).has('updates/applying'), 'the removal was cut short: the folder stands').toBe(true)
    rmSync(join(w.root, 'updates', 'applying'), { recursive: true, force: true })
    const before = snapshot(w.root)
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    expect(snapshot(w.root), 'the drive as it was: nothing confirmed in this start').toEqual(before)
    expect(p.audit).toEqual([])
  })

  it('a folder of more than 64 entries step (1) leaves for the start: it then goes from outside before window up, and the start confirms nothing', async () => {
    const c: A2Case = { id: 'held-65-entries', drive: { base: 'updated' }, event: { start: true }, expect: { confirms: false, log: [] } }
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    mkdirSync(join(w.root, 'updates', 'applying'))
    for (let i = 0; i < 65; i++) writeFileSync(join(w.root, 'updates', 'applying', `n${i}`), '')
    const p = startProcess(w, c, 'unlocked', true)
    await within(p.service.status(), 'the start step')
    rmSync(join(w.root, 'updates', 'applying'), { recursive: true, force: true })
    const before = snapshot(w.root)
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    expect(snapshot(w.root), 'the drive as it was: nothing confirmed in this start').toEqual(before)
  })

  // A2 review lens A, A-3: the kind tests of the stale rule and of applying/ (record :2696, :2697, :1011, :795).
  it('a link (a junction on win32) at updates/previous keeps a stale file: a previous/ that is no real folder decides nothing', async () => {
    const c: A2Case = {
      id: 'previous-is-a-link',
      drive: { base: 'updated', set: { [FILE]: { text: '0.9.0 271828182845\n' }, 'updates/previous': null } },
      event: { start: true },
      expect: { confirms: false, log: [] }
    }
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    mkdirSync(join(w.dir, 'elsewhere'))
    symlinkSync(join(w.dir, 'elsewhere'), join(w.root, 'updates', 'previous'), 'junction')
    const before = snapshot(w.root)
    const p = startProcess(w, c, 'locked', true)
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    await within(p.service.status(), 'the start step')
    expect(snapshot(w.root), 'the drive as it was').toEqual(before)
  })

  it('a folder at an artifact\u{2019}s name in updates/previous is no artifact: the stale file goes', async () => {
    const c: A2Case = {
      id: 'previous-holds-a-folder-at-the-name',
      drive: { base: 'updated', set: { [FILE]: { text: '1.2.0 271828182845\n' }, 'updates/previous/HilbertRaum-1.2.0.AppImage': { dir: true } } },
      event: { start: true },
      expect: { confirms: false, log: [] }
    }
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    const p = startProcess(w, c, 'locked', true)
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    await within(p.service.status(), 'the start step')
    expect(snapshot(w.root).has(FILE), 'a folder at the name carries no version: the file is stale and goes').toBe(false)
  })

  it('the lstat of updates/applying alone fails at window up: it counts as there (record §4.5), so nothing is confirmed and nothing removed', async () => {
    const c = A2.cases.find((x) => x.id === 'cf-first-system-confirms')!
    const w = makeWorld()
    writeDrive(w.root, caseEntries(c))
    const p = startProcess(w, c, 'unlocked', true)
    await within(p.service.status(), 'the start step')
    const before = snapshot(w.root)
    p.probe.lstatFails = 'updates/applying'
    await within(p.service.confirmAtWindowUp(), 'the window-up call')
    expect(snapshot(w.root), 'the drive as it was').toEqual(before)
    expect(p.audit).toEqual([])
  })
})
