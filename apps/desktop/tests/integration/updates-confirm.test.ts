import { describe, expect, it } from 'vitest'
import * as ts from 'typescript'
import { constants, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { readUnconfirmed, type UnconfirmedRead } from '../../src/main/services/updates/confirm'
import { NODE_STAGING_FS, type StagingContext, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// App-update T7.5a part A1 (F-22; docs/app-updates.md §5.7 "The confirmation module", §5.3 "`unconfirmed.txt`", §5.9
// `Unconfirmed`): the one reader of `updates/unconfirmed.txt`, main/services/updates/confirm.ts, which the support copy's
// `Unconfirmed` field calls now and the start confirmation (part A2) will call. Its typed answer tells apart what the
// support field folds together: a read that failed from no file (a failed read deletes nothing, §5.3), and anything that
// is no regular file from a damaged file (never read or deleted, §5.7 "`unconfirmed.txt` is stale"). The byte rules the
// field prints stay tests/unit/updates-support-details.test.ts's `Unconfirmed` rows, unchanged. Here: each of the five
// answers on a scratch drive, with G0's and the fields' bounds at their edges (from part A2 on, a wrong answer there is a
// deletion or a missed one), then every case of the golden tests/fixtures/updates/confirm/cases.json whose own event
// touches the file, built in its form, with the answer the golden decides (a case this box cannot build, and part A2's
// short reads, are skipped rows that name their condition). The block only reads: no row writes `confirmed/`, a count
// file or a log line.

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

/** The reader's answer on the drive at `root`, through node:fs's calls with `over` in front; it changed nothing. */
async function readAt(root: string, over: Partial<StagingFileSystem> = {}): Promise<UnconfirmedRead> {
  const changes: string[] = []
  const ctx: StagingContext = { root, platform: process.platform, fs: readOnlyFs(changes, over) }
  const answer = await readUnconfirmed(ctx, join(root, 'updates'))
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

/** The cases part A2 owns, out of this pass (S2, record §5.7 "`unconfirmed.txt` is stale", docs/app-updates.md:2696 at
 *  3c24b811): a read that answers fewer bytes than the file's size counts as a read that failed for the confirmation,
 *  the support field printing as before. A1's reader does not tell a short read apart, and nothing of it is asserted. */
const S2_PART_A2 = ['cf-short-read-looks-damaged', 'cf-short-read-looks-valid']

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

/** Why a case is not run on this box, or null: part A2's (S2); a host of another system; a link this account cannot
 *  make; a junction off win32. */
function skipReason(c: ConfirmCase): string | null {
  if (S2_PART_A2.includes(c.id)) return 'S2, part A2: a short read counts as a read that failed for the confirmation'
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
  // nothing). A case not run here is a skipped row whose title names its condition.
  for (const c of WRITERS) {
    const skip = skipReason(c)
    if (skip !== null) {
      it.skip(`${c.id} (skipped: ${skip})`, () => {})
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
