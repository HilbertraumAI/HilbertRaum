import { describe, expect, it } from 'vitest'
import * as ts from 'typescript'
import { constants, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { readUnconfirmed, type UnconfirmedRead } from '../../src/main/services/updates/confirm'
import { NODE_STAGING_FS, type StagingContext, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// App-update T7.5a part A1 (F-22; docs/app-updates.md §5.7 "The confirmation module", §5.3 "`unconfirmed.txt`", §5.9
// `Unconfirmed`): the one reader of `updates/unconfirmed.txt`, main/services/updates/confirm.ts, which the support copy's
// `Unconfirmed` field calls now and the start confirmation (part A2) will call. Its typed answer tells apart what the
// support field folds together: a read that failed from no file (a failed read deletes nothing, §5.3), and anything that
// is no regular file from a damaged file (never read or deleted, §5.7 "`unconfirmed.txt` is stale"). The byte rules the
// field prints stay tests/unit/updates-support-details.test.ts's `Unconfirmed` rows, unchanged. Here: each of the five
// answers on a scratch drive, then every case of the golden tests/fixtures/updates/confirm/cases.json that writes the
// file, read from the golden's bytes. The block only reads: no row writes `confirmed/`, a count file or a log line.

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

/** node:fs's calls with one call on `unconfirmed.txt` failing: its `lstat`, its `open`, or a `read` of the open file. */
function failingOn(op: string, code: string, syscall: string): Partial<StagingFileSystem> {
  const mine = (path: string): boolean => basename(path) === UNCONFIRMED
  switch (op) {
    case 'lstat':
      return { lstat: (path) => (mine(path) ? Promise.reject(failure(code, syscall)) : NODE_STAGING_FS.lstat(path)) }
    case 'open':
      return { open: (path, flags) => (mine(path) ? Promise.reject(failure(code, syscall)) : NODE_STAGING_FS.open(path, flags)) }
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

  it('damaged: no line is left once G0 has skipped the empty lines, a line of blanks and a line with a NUL byte', async () => {
    const { root, updates } = scratchDrive()
    writeFileSync(join(updates, UNCONFIRMED), latin1('\n \t \r\n\u{0000}1.2.0 abc123\n\n'))
    expect(await readAt(root)).toEqual({ kind: 'damaged' })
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

// ---- the golden (T7.0g, written from the record alone): every case of confirm/cases.json that writes the file

/** One drive entry by ../handoff/schema.md's forms (only those that hold bytes are read here). */
type Entry = { text?: string; hex?: string; empty?: boolean; lines?: string[]; eol?: 'lf' | 'crlf' } & Record<string, unknown>
interface ConfirmCase {
  id: string
  host?: { running?: string }
  drive: { base: string; from?: string; set?: Record<string, Entry | null> }
  faults?: Array<{ op: string; path: string; code: string; syscall: string }>
  expect: { confirms: boolean; log: string[] }
}
const GOLDEN = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'confirm', 'cases.json'), 'utf8')) as {
  bases: Record<string, { entries: Record<string, Entry> }>
  cases: ConfirmCase[]
}
const FILE = 'updates/unconfirmed.txt'
/** confirm/schema.md: "the app that starts is version `1.1.0` unless `host.running` says otherwise". */
const runningOf = (c: ConfirmCase): string => c.host?.running ?? '1.1.0'
const faultsOn = (c: ConfirmCase): NonNullable<ConfirmCase['faults']> => (c.faults ?? []).filter((f) => f.path === FILE)

/** An entry's exact bytes (text: ASCII with LF; hex; an empty file; lines with their line end), or null. */
function bytesOf(entry: Entry): Buffer | null {
  if (typeof entry.text === 'string') return latin1(entry.text)
  if (typeof entry.hex === 'string') return Buffer.from(entry.hex, 'hex')
  if (entry.empty === true) return Buffer.alloc(0)
  if (Array.isArray(entry.lines)) return latin1(entry.lines.map((line) => line + (entry.eol === 'crlf' ? '\r\n' : '\n')).join(''))
  return null
}

/** The file's bytes in a case: its own `set`, else its base's (this file's bases only). */
function fileOf(c: ConfirmCase): Buffer {
  const own = c.drive.set?.[FILE]
  const entry = own !== undefined ? own : c.drive.from === undefined ? GOLDEN.bases[c.drive.base]?.entries[FILE] : undefined
  const bytes = entry === undefined || entry === null ? null : bytesOf(entry)
  if (bytes === null) throw new Error(`${c.id}: no bytes at ${FILE}`)
  return bytes
}

type Implied = { readonly kind: 'version'; readonly version: string } | { readonly kind: 'damaged' } | { readonly kind: 'read-failed' }
const version = (v: string): Implied => ({ kind: 'version', version: v })
const DAMAGED: Implied = { kind: 'damaged' }

/** The cases whose drive writes the file (its `set`, in any form that holds bytes) or whose faults name it. */
const WRITERS = GOLDEN.cases.filter((c) => (c.drive.set?.[FILE] ?? null) !== null || faultsOn(c).length > 0)

/** The answer each case implies for the reader, by its expected end or, where that does not decide, by its `why`. */
const IMPLIED: Record<string, Implied> = {
  // it confirms: the reader gave this app's version
  'cf-unconfirmed-with-more-fields': version('1.1.0'),
  'cf-unconfirmed-written-by-cmd': version('1.1.0'),
  'cf-damaged-first-line-then-a-valid-one': version('1.1.0'),
  // it logs `unconfirmed-stale ... reason=stale`: the reader gave the version that line names
  'cf-stale': version('0.9.0'),
  'cf-stale-names-a-prerelease-of-this-version': version('1.1.0-rc.1'),
  'cf-stale-previous-linux-name-in-another-case': version('1.2.0'),
  // it logs `unconfirmed-stale version=unknown reason=damaged`
  'cf-damaged-empty-file': DAMAGED,
  'cf-damaged-version-alone': DAMAGED,
  'cf-damaged-first-field-no-version': DAMAGED,
  'cf-damaged-first-line-later-line-valid': DAMAGED,
  // its fault fails the read of the file: nothing is deleted (§5.3)
  'cf-read-fails-nothing-deleted': { kind: 'read-failed' },
  // its `why`: not stale, since a root artifact, a root *.app or previous/ carries "its version", the file's 1.2.0
  'cf-not-stale-a-root-artifact-carries-it': version('1.2.0'),
  'cf-not-stale-a-root-app-folder-exists': version('1.2.0'),
  'cf-not-stale-previous-holds-it': version('1.2.0'),
  'cf-not-stale-previous-holds-it-win32-other-case': version('1.2.0'),
  // its `why`: `applying/` stands, so nothing is recorded or removed, "stale or not": the apply's own file (1.1.0, the
  // journal's version), a stale one (0.9.0), and "a damaged file" (an empty one)
  'cf-applying-exists': version('1.1.0'),
  'cf-applying-exists-stale-file-stays': version('0.9.0'),
  'cf-applying-exists-damaged-file-stays': DAMAGED
}

/** The answer a case's expected end decides, or null where only its `why` does: a start that confirms read this app's
 *  version; a `reason=stale` line names the version read; a `reason=damaged` line, a damaged file; a fault on the file, a
 *  read that failed. */
function decidedBy(c: ConfirmCase): Implied | null {
  if (faultsOn(c).length > 0) return { kind: 'read-failed' }
  if (c.expect.confirms) return version(runningOf(c))
  for (const line of c.expect.log) {
    const stale = / unconfirmed-stale version=(\S+) reason=stale$/.exec(line)
    if (stale !== null) return version(stale[1]!)
    if (/ unconfirmed-stale version=\S+ reason=damaged$/.test(line)) return DAMAGED
  }
  return null
}

/** The reader's answer on a scratch drive holding `bytes` at the name, with the case's faults on the file. */
async function answerOn(bytes: Buffer, faults: NonNullable<ConfirmCase['faults']> = []): Promise<UnconfirmedRead> {
  const { root, updates } = scratchDrive()
  writeFileSync(join(updates, UNCONFIRMED), bytes)
  const over = faults.reduce<Partial<StagingFileSystem>>((calls, f) => ({ ...calls, ...failingOn(f.op, f.code, f.syscall) }), {})
  const answer = await readAt(root, over)
  expect(readdirSync(updates), 'nothing made beside the file').toEqual([UNCONFIRMED])
  expect(readFileSync(join(updates, UNCONFIRMED)).equals(bytes), 'the file unchanged').toBe(true)
  return answer
}

const asImplied = (answer: UnconfirmedRead): Implied => (answer.kind === 'version' ? version(answer.version) : (answer as Implied))

describe('readUnconfirmed: the golden cases that write updates/unconfirmed.txt (tests/fixtures/updates/confirm/cases.json)', () => {
  it('every such case has its answer named here, and only those', () => {
    expect(Object.keys(IMPLIED).sort()).toEqual(WRITERS.map((c) => c.id).sort())
  })

  it('each answer named here is the one the case\u{2019}s expected end decides, wherever it decides one', () => {
    for (const c of WRITERS) {
      const decided = decidedBy(c)
      if (decided !== null) expect(IMPLIED[c.id], c.id).toEqual(decided)
    }
  })

  it.each(WRITERS.map((c) => [c.id, c] as const))('%s', async (id, c) => {
    expect(asImplied(await answerOn(fileOf(c), faultsOn(c)))).toEqual(IMPLIED[id])
  })

  // The two bases of this file hold the file too; each reads as the version its cases that confirm imply.
  it.each(Object.keys(GOLDEN.bases).filter((base) => GOLDEN.bases[base]!.entries[FILE] !== undefined))('the base %s', async (base) => {
    const confirming = GOLDEN.cases.filter((c) => c.drive.from === undefined && c.drive.base === base && c.drive.set?.[FILE] === undefined && faultsOn(c).length === 0 && c.expect.confirms)
    expect(confirming.length, base).toBeGreaterThan(0)
    const running = [...new Set(confirming.map(runningOf))]
    expect(running, base).toHaveLength(1)
    expect(asImplied(await answerOn(bytesOf(GOLDEN.bases[base]!.entries[FILE]!)!))).toEqual(version(running[0]!))
  })
})

// ---- the module's own imports (record §5.9 V7 for every reader of `updates/`: no Electron; every file read through the
// calls it is handed); and no import cycle with the support builder that calls it

describe('the confirmation module', () => {
  it('imports no electron, takes no value from node:fs, and never imports support-details.ts', () => {
    const file = join(DESKTOP_ROOT, 'src', 'main', 'services', 'updates', 'confirm.ts')
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    const values: string[] = []
    const every: string[] = []
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue
      const specifier = statement.moduleSpecifier
      if (specifier === undefined || !ts.isStringLiteral(specifier)) continue
      every.push(specifier.text)
      const typeOnly = ts.isImportDeclaration(statement) ? statement.importClause?.isTypeOnly === true : statement.isTypeOnly
      if (!typeOnly) values.push(specifier.text)
    }
    expect(values.length).toBeGreaterThan(0)
    expect(values.filter((name) => /^(node:)?fs(\/|$)|^electron$/.test(name))).toEqual([])
    expect(every.filter((name) => /(^|\/)support-details$/.test(name))).toEqual([])
  })
})
