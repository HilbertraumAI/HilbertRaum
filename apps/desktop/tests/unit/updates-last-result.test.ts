import { afterEach, describe, expect, it, vi } from 'vitest'

// The commit's `cleared` line (app-update T6.2, CF-53; docs/app-updates.md §4.5 "The cleared line", §5.3 table B.2
// `last-result.txt`, §5.8): updates/last-result.ts, the small reader and appender P7 extends. Every expected reading is
// the golden's (tests/fixtures/updates/import/last-result.json, T6.0b, written from the record before the module
// existed); each vector's bytes are written to a scratch drive and read back through the module's own file read, so the
// 65,536-byte window and its first-line rule are read off a real file. The token is drawn from crypto.randomBytes(8),
// which the seam below can script (a queue of answers, the real function once it is empty); nothing else is replaced.
const seams = vi.hoisted(() => ({ tokens: [] as Buffer[], draws: 0 }))
vi.mock('node:crypto', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:crypto')>()
  const randomBytes = ((size: number) => {
    seams.draws++
    return seams.tokens.shift() ?? orig.randomBytes(size)
  }) as typeof orig.randomBytes
  const mocked = { ...orig, randomBytes }
  return { ...mocked, default: mocked }
})

import { constants, linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  LAST_RESULT_FILE,
  LAST_RESULT_SEEN_FILE,
  appendFailedHandoffLine,
  appendHelperBlocked,
  clearMarkOf,
  failedHandoffCount,
  marksVersion,
  readLastResultLines,
  readLastValidLine,
  readLastValidLines,
  type LastResultFileSystem
} from '../../src/main/services/updates/last-result'
import { NODE_STAGING_FS } from '../../src/main/services/updates/staging'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { appendedBytes, scriptLastResultLines } from '../helpers/support-details'
import { bytesOf, IMPORT_FIXTURES, type BytesSpec } from '../helpers/update-bundles'

interface Vector {
  id: string
  why: string
  file: BytesSpec | null
  version: string
  expect: { lastValid: { code: string; version: string; token: string } | null; marks: boolean }
}
const GOLDEN = JSON.parse(readFileSync(join(IMPORT_FIXTURES, 'last-result.json'), 'utf8')) as { append: { pattern: string }; vectors: Vector[] }

afterEach(() => {
  seams.tokens = []
  seams.draws = 0
})

/** A scratch drive's `updates/` folder (the temp-root sweep removes it). */
function updatesFolder(): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'hr-updates-last-result-')), 'updates')
  mkdirSync(dir)
  return dir
}

/** The appended line's form, `^\ncleared <v> [0-9a-f]{16}\n$`, for one version. */
const appendedForm = (version: string): RegExp =>
  new RegExp(GOLDEN.append.pattern.replace('<v>', version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))

interface Faults {
  write?: Error
  /** A write moves at most this many bytes, the call itself real. */
  short?: number
  /** Run right before the n-th lstat of a name (counted per name from 1): the file changes under the call. */
  beforeLstat?: (path: string, n: number) => void
  /** Run right before the n-th open of a name (counted per name from 1). */
  beforeOpen?: (path: string, n: number) => void
}

/** Each call the module makes (each open with its flags), for the rows that need the order of an append's calls, a
 *  failing or short write, or a file that changes between two calls. */
function recording(faults: Faults = {}): { fs: LastResultFileSystem; calls: string[]; opens: Array<{ name: string; flags: number | string }> } {
  const calls: string[] = []
  const opens: Array<{ name: string; flags: number | string }> = []
  const counts = new Map<string, number>()
  const nth = (call: string, path: string): number => {
    const n = (counts.get(`${call} ${path}`) ?? 0) + 1
    counts.set(`${call} ${path}`, n)
    return n
  }
  const fs: LastResultFileSystem = {
    lstat: (path) => {
      faults.beforeLstat?.(path, nth('lstat', path))
      return NODE_STAGING_FS.lstat(path)
    },
    async open(path, flags) {
      faults.beforeOpen?.(path, nth('open', path))
      const handle = await NODE_STAGING_FS.open(path, flags)
      const name = path.slice(path.lastIndexOf(path.includes('\\') ? '\\' : '/') + 1)
      calls.push(`open ${name}`)
      opens.push({ name, flags })
      return {
        stat: () => handle.stat(),
        read: (buffer, offset, length, position) => handle.read(buffer, offset, length, position),
        async write(buffer, offset, length) {
          calls.push(`write ${name}`)
          if (faults.write !== undefined) throw faults.write
          return handle.write(buffer, offset, faults.short === undefined ? length : Math.min(length, faults.short))
        },
        async sync() {
          calls.push(`sync ${name}`)
          await handle.sync()
        },
        async close() {
          calls.push(`close ${name}`)
          await handle.close()
        }
      }
    }
  }
  return { fs, calls, opens }
}

const PLATFORM = process.platform

describe('the last valid line of updates/last-result.txt, and whether it marks the version (last-result.json; record §4.5 "The cleared line", §5.3)', () => {
  it.each(GOLDEN.vectors.map((v) => [v.id, v] as const))('%s', async (_id, v) => {
    const dir = updatesFolder()
    const file = join(dir, LAST_RESULT_FILE)
    const before = v.file === null ? null : bytesOf(v.file)
    if (before !== null) writeFileSync(file, before)
    const line = await readLastValidLine(file, NODE_STAGING_FS, PLATFORM)
    expect(line).toEqual(v.expect.lastValid)
    expect(marksVersion(line, v.version)).toBe(v.expect.marks)

    // The commit's step: a file that marks <v> gets one `cleared <v> <token>` line appended after an empty line; any
    // other file is left byte for byte, and no file is made where there was none.
    const end = await clearMarkOf(dir, v.version, NODE_STAGING_FS, PLATFORM)
    expect(end.kind).toBe(v.expect.marks ? 'cleared' : 'not-marked')
    if (before === null) {
      expect(() => readFileSync(file)).toThrow()
      return
    }
    const after = readFileSync(file)
    expect(after.subarray(0, before.length).equals(before)).toBe(true)
    const appended = after.subarray(before.length).toString('latin1')
    if (end.kind === 'cleared') {
      expect(appended).toMatch(appendedForm(v.version))
      expect(appended).toBe(`\ncleared ${v.version} ${end.token}\n`)
    } else expect(appended).toBe('')
  })
})

// App-update T6.10a (record §5.9 `Last update results`; Q3, Q4): `readLastValidLines` shares `readLastValidLine`'s line
// rule, its window read and its file checks, and answers the last `count` valid lines, oldest first, each as G0's
// trimming left it beside its three fields. The two readers never disagree about "valid".
describe('the last valid lines of updates/last-result.txt, for the support block (record §5.9 `Last update results`; T6.10a)', () => {
  const both = async (bytes: Buffer | null) => {
    const file = join(updatesFolder(), LAST_RESULT_FILE)
    if (bytes !== null) writeFileSync(file, bytes)
    return { many: await readLastValidLines(file, NODE_STAGING_FS, PLATFORM, 3), one: await readLastValidLine(file, NODE_STAGING_FS, PLATFORM) }
  }
  const SCRIPT_LINES = scriptLastResultLines()

  it('reads PR-7a\u{2019}s script lines: the twelve templates, filled as the scripts write them', () => {
    expect(SCRIPT_LINES.length).toBe(12)
    expect(SCRIPT_LINES.filter((l) => !l.valid).map((l) => l.line)).toEqual(['fallback 2026.11 4711'])
  })

  // Record §5.9 "One row holds that the two readers never disagree about 'valid'".
  it.each([
    ...GOLDEN.vectors.map((v) => [`last-result.json ${v.id}`, v.file === null ? null : bytesOf(v.file)] as const),
    ...SCRIPT_LINES.map((l) => [`a script line: ${l.line}`, appendedBytes([l.line])] as const),
    ...SCRIPT_LINES.map((l) => [`a script line after a valid one, CRLF: ${l.line}`, appendedBytes(['applied 1.0.0 99', l.line], '\r\n')] as const),
    ['every script line in turn', appendedBytes(SCRIPT_LINES.map((l) => l.line))] as const
  ])('%s: the last of the three is the line readLastValidLine gives; none exactly when it gives null', async (_label, bytes) => {
    const { many, one } = await both(bytes)
    expect(many.at(-1)?.line ?? null).toEqual(one)
    expect(many.length === 0).toBe(one === null)
    expect(many.length).toBeLessThanOrEqual(3)
  })

  it('a script line alone is valid exactly when its golden says so', async () => {
    for (const { line, valid } of SCRIPT_LINES) expect((await both(appendedBytes([line]))).one !== null, line).toBe(valid)
  })

  it('the last `count` valid lines, oldest first, each as G0\u{2019}s trimming left it (the CR dropped, outer blanks trimmed, inner TABs kept)', async () => {
    const file = join(updatesFolder(), LAST_RESULT_FILE)
    writeFileSync(file, Buffer.from('  applied 1.0.0 111  \r\nnot a line\n\tfallback\t1.1.0 222 extra\t\n\nwent-back 1.2.0 333', 'latin1'))
    const read = (count: number) => readLastValidLines(file, NODE_STAGING_FS, PLATFORM, count)
    expect(await read(2)).toEqual([
      { text: 'fallback\t1.1.0 222 extra', line: { code: 'fallback', version: '1.1.0', token: '222' } },
      { text: 'went-back 1.2.0 333', line: { code: 'went-back', version: '1.2.0', token: '333' } }
    ])
    expect((await read(3)).map((l) => l.text)).toEqual(['applied 1.0.0 111', 'fallback\t1.1.0 222 extra', 'went-back 1.2.0 333'])
    expect(await read(0)).toEqual([])
  })

  it('a file with a second name, or one replaced between the lstat and the open: no line, as readLastValidLine reads it (B01)', async () => {
    const dir = updatesFolder()
    const file = join(dir, LAST_RESULT_FILE)
    writeFileSync(file, appendedBytes(['applied 1.0.0 111']))
    linkSync(file, join(dir, 'second-name.txt'))
    expect(await readLastValidLines(file, NODE_STAGING_FS, PLATFORM, 3)).toEqual([])
    // The lstat's own test refuses the second name: the file is never opened (Q3: the one checked open).
    const named = recording()
    expect(await readLastValidLines(file, named.fs, PLATFORM, 3)).toEqual([])
    expect(named.opens).toEqual([])
    const other = updatesFolder()
    const swapped = join(other, LAST_RESULT_FILE)
    writeFileSync(swapped, appendedBytes(['applied 1.0.0 111']))
    const swap = (path: string): void => {
      renameSync(path, join(other, 'old.txt'))
      writeFileSync(path, appendedBytes(['applied 1.0.0 111']))
    }
    expect(await readLastValidLines(swapped, recording({ beforeOpen: (path, n) => n === 1 && swap(path) }).fs, PLATFORM, 3)).toEqual([])
  })

  it('both readers make the same calls in the same order: lstat, open, the descriptor\u{2019}s stat, the reads, close (Q3)', async () => {
    const file = join(updatesFolder(), LAST_RESULT_FILE)
    writeFileSync(file, appendedBytes(['applied 1.0.0 111']))
    const calls: string[] = []
    const fs: LastResultFileSystem = {
      lstat: (path) => (calls.push('lstat'), NODE_STAGING_FS.lstat(path)),
      async open(path, flags) {
        calls.push(`open ${flags}`)
        const handle = await NODE_STAGING_FS.open(path, flags)
        return {
          stat: () => (calls.push('stat'), handle.stat()),
          read: (buffer, offset, length, position) => (calls.push('read'), handle.read(buffer, offset, length, position)),
          write: (buffer, offset, length) => handle.write(buffer, offset, length),
          sync: () => handle.sync(),
          close: () => (calls.push('close'), handle.close())
        }
      }
    }
    await readLastValidLine(file, fs, PLATFORM)
    const one = calls.splice(0)
    await readLastValidLines(file, fs, PLATFORM, 3)
    expect(calls).toEqual(one)
    expect(one).toEqual(['lstat', `open ${constants.O_RDONLY | (PLATFORM === 'win32' ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK)}`, 'stat', 'read', 'close'])
  })
})

describe('the cleared line: its token, its file and its failure (record §4.5 "The cleared line")', () => {
  const MARKING = '\nfallback 1.1.0 0123456789abcdef\n'

  it('the token is drawn again while it equals the last valid line\u{2019}s token or last-result.seen\u{2019}s third field', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), MARKING)
    writeFileSync(join(dir, LAST_RESULT_SEEN_FILE), 'helper-blocked 1.1.0 fedcba9876543210 os=win32 boot=1\n')
    seams.tokens = [Buffer.from('0123456789abcdef', 'hex'), Buffer.from('fedcba9876543210', 'hex'), Buffer.from('00112233445566ff', 'hex')]
    const end = await clearMarkOf(dir, '1.1.0', NODE_STAGING_FS, PLATFORM)
    expect(end).toEqual({ kind: 'cleared', token: '00112233445566ff' })
    expect(seams.draws).toBe(3)
    expect(readFileSync(join(dir, LAST_RESULT_FILE), 'latin1')).toBe(`${MARKING}\ncleared 1.1.0 00112233445566ff\n`)
  })

  it('an absent or damaged last-result.seen leaves nothing to avoid but the last valid line\u{2019}s token', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), MARKING)
    writeFileSync(join(dir, LAST_RESULT_SEEN_FILE), 'not a line\n')
    seams.tokens = [Buffer.from('fedcba9876543210', 'hex')]
    expect(await clearMarkOf(dir, '1.1.0', NODE_STAGING_FS, PLATFORM)).toEqual({ kind: 'cleared', token: 'fedcba9876543210' })
    expect(seams.draws).toBe(1)
  })

  it('a last-result.txt with a second name (a hard link) is read as absent: no mark, nothing appended to either name', async () => {
    const dir = updatesFolder()
    const file = join(dir, LAST_RESULT_FILE)
    writeFileSync(file, MARKING)
    linkSync(file, join(dir, 'second-name.txt'))
    expect(await readLastValidLine(file, NODE_STAGING_FS, PLATFORM)).toBeNull()
    expect(await clearMarkOf(dir, '1.1.0', NODE_STAGING_FS, PLATFORM)).toEqual({ kind: 'not-marked' })
    expect(readFileSync(file, 'latin1')).toBe(MARKING)
  })

  // A symbolic link to a file needs Windows' symbolic-link privilege (Developer Mode); the row runs where it can be made.
  const canLinkFile = ((): boolean => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-updates-last-result-can-'))
    try {
      writeFileSync(join(dir, 'f'), '')
      symlinkSync(join(dir, 'f'), join(dir, 'l'), 'file')
      return true
    } catch {
      return false
    }
  })()
  it.runIf(canLinkFile)('a symbolic link at the name is never followed: no mark, its target keeps its bytes', async () => {
    const dir = updatesFolder()
    const target = join(dir, '..', 'result.txt')
    writeFileSync(target, MARKING)
    symlinkSync(target, join(dir, LAST_RESULT_FILE), 'file')
    expect(await clearMarkOf(dir, '1.1.0', NODE_STAGING_FS, PLATFORM)).toEqual({ kind: 'not-marked' })
    expect(readFileSync(target, 'latin1')).toBe(MARKING)
  })

  it('the append is one write of LF, the line, LF, then an fsync, then the close', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), MARKING)
    const { fs, calls } = recording()
    expect((await clearMarkOf(dir, '1.1.0', fs, PLATFORM)).kind).toBe('cleared')
    expect(calls.filter((c) => c.endsWith(LAST_RESULT_FILE)).slice(-4)).toEqual([
      `open ${LAST_RESULT_FILE}`,
      `write ${LAST_RESULT_FILE}`,
      `sync ${LAST_RESULT_FILE}`,
      `close ${LAST_RESULT_FILE}`
    ])
  })

  it('a failed append answers its error (the commit refuses UPD-CANT-WRITE-DRIVE), leaves the file as it was and closes it', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), MARKING)
    const { fs, calls } = recording({ write: Object.assign(new Error('injected EIO'), { code: 'EIO', syscall: 'write' }) })
    expect(await clearMarkOf(dir, '1.1.0', fs, PLATFORM)).toEqual({ kind: 'failed', cause: { code: 'EIO', syscall: 'write' } })
    expect(readFileSync(join(dir, LAST_RESULT_FILE), 'latin1')).toBe(MARKING)
    expect(calls.filter((c) => c.startsWith('open')).length).toBe(calls.filter((c) => c.startsWith('close')).length)
  })

  // T6.2 review A M-3 (B01, B02, B03, B06, B07): "never through a link ... checked on its descriptor" for the read and the
  // append, a short append, and the flags on macOS and Linux (record §4.5 "The cleared line").

  /** The file at `path` replaced by a new one with `text` (the old one kept under another name, so the new one cannot
   *  take its file id): what a scanner or another writer may do between two calls. */
  const replaceFile = (path: string, text: string): void => {
    renameSync(path, join(path, '..', '..', `replaced-${Math.random().toString(16).slice(2)}.txt`))
    writeFileSync(path, text)
  }

  it('a last-result.txt replaced between the read\u{2019}s lstat and its open is not the file the lstat saw: no mark, nothing appended (B01)', async () => {
    const dir = updatesFolder()
    const file = join(dir, LAST_RESULT_FILE)
    writeFileSync(file, MARKING)
    const { fs } = recording({ beforeOpen: (path, n) => void (path === file && n === 1 && replaceFile(path, MARKING)) })
    expect(await clearMarkOf(dir, '1.1.0', fs, PLATFORM)).toEqual({ kind: 'not-marked' })
    expect(readFileSync(file, 'latin1')).toBe(MARKING)
  })

  it('a last-result.txt replaced between the append\u{2019}s lstat and its open: the append is refused with no cause, nothing written (B02)', async () => {
    const dir = updatesFolder()
    const file = join(dir, LAST_RESULT_FILE)
    writeFileSync(file, MARKING)
    const { fs } = recording({ beforeOpen: (path, n) => void (path === file && n === 2 && replaceFile(path, MARKING)) })
    expect(await clearMarkOf(dir, '1.1.0', fs, PLATFORM)).toEqual({ kind: 'failed', cause: null })
    expect(readFileSync(file, 'latin1')).toBe(MARKING)
  })

  it('a folder at last-result.txt by the append\u{2019}s lstat (the name changed after the read): never opened for the append, refused with no cause (B03)', async () => {
    const dir = updatesFolder()
    const file = join(dir, LAST_RESULT_FILE)
    writeFileSync(file, MARKING)
    const { fs, opens } = recording({
      beforeLstat: (path, n) => {
        if (path !== file || n !== 2) return
        renameSync(path, join(dir, '..', 'was-last-result.txt'))
        mkdirSync(path)
      }
    })
    expect(await clearMarkOf(dir, '1.1.0', fs, PLATFORM)).toEqual({ kind: 'failed', cause: null })
    expect(opens.filter((o) => o.name === LAST_RESULT_FILE)).toHaveLength(1)
  })

  it('an append that writes fewer bytes than the line is a failed append (no cause): the commit refuses (B06)', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), MARKING)
    const { fs } = recording({ short: 3 })
    expect(await clearMarkOf(dir, '1.1.0', fs, PLATFORM)).toEqual({ kind: 'failed', cause: null })
  })

  // CI's ubuntu and macOS legs: Windows has none of these flags.
  const POSIX_FLAGS = process.platform !== 'win32' && constants.O_NOFOLLOW !== undefined && constants.O_NONBLOCK !== undefined
  it.runIf(POSIX_FLAGS)('on macOS and Linux the read opens read-only with O_NOFOLLOW and O_NONBLOCK, the append with O_APPEND and O_CREAT too (B07)', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), MARKING)
    const { fs, opens } = recording()
    expect((await clearMarkOf(dir, '1.1.0', fs, PLATFORM)).kind).toBe('cleared')
    const posix = constants.O_NOFOLLOW | constants.O_NONBLOCK
    expect(opens.filter((o) => o.name === LAST_RESULT_FILE).map((o) => o.flags)).toEqual([
      constants.O_RDONLY | posix,
      constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | posix
    ])
  })
})

// P7's reads of the file (app-update T7.1 part A; record §5.4 (b), (d), §5.7 "'Restart and update' offered"): the
// failed-hand-off count against T7.0g's golden (tests/fixtures/updates/handoff/cap.json `count.vectors`, written from the
// record before the code), each vector's lines written to a scratch drive and read back through the module's own read;
// and cap (b)'s `helper-blocked` line, appended unless the last valid line already is this version's of this computer
// and boot. `{os}` is this computer's system token, `{boot}` its boot time (`{boot:<n>}`: written with leading zeros to n
// digits, T7.8); both are inputs of the count, never read here.
const CAP = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'handoff', 'cap.json'), 'utf8')) as {
  count: { vectors: Array<{ id: string; lines: string[] | null; count: number }> }
}
const COMPUTER = { os: 'win32', boot: 1_765_400_000 }
/** A golden line with its placeholders filled for COMPUTER, another system standing for `{other.os}`. */
const filled = (line: string): string =>
  line
    .replaceAll('{other.os}', 'darwin')
    .replaceAll('{os}', COMPUTER.os)
    .replace(/\{boot:([0-9]+)\}/g, (_all, width: string) => String(COMPUTER.boot).padStart(Number(width), '0'))
    .replace(/\{boot([+-][0-9]+)?\}/g, (_all, delta: string | undefined) => String(COMPUTER.boot + Number(delta ?? 0)))

describe('the failed-hand-off count (cap.json count.vectors; record §5.4 (d))', () => {
  it.each(CAP.count.vectors.map((v) => [v.id, v] as const))('%s', async (_id, v) => {
    const dir = updatesFolder()
    if (v.lines !== null) writeFileSync(join(dir, LAST_RESULT_FILE), v.lines.map((line) => `\n${filled(line)}\n`).join(''))
    const lines = await readLastResultLines(dir, NODE_STAGING_FS, process.platform)
    expect(failedHandoffCount(lines, '1.1.0', COMPUTER)).toBe(v.count)
  })
})

describe('cap (b)\u{2019}s helper-blocked line (record §5.4 (b): appended unless the last valid line already is it)', () => {
  const FORM = /^\nhelper-blocked 1\.1\.0 [0-9a-f]{16} os=win32 boot=1765400000\n$/

  it('appends LF, `helper-blocked <v> <token16> os=<os> boot=<boot>`, LF to a missing file, and once only', async () => {
    const dir = updatesFolder()
    expect(await appendHelperBlocked(dir, '1.1.0', COMPUTER, NODE_STAGING_FS, process.platform)).toEqual({ kind: 'appended' })
    expect(readFileSync(join(dir, LAST_RESULT_FILE), 'latin1')).toMatch(FORM)
    expect(await appendHelperBlocked(dir, '1.1.0', COMPUTER, NODE_STAGING_FS, process.platform)).toEqual({ kind: 'not-needed' })
    expect(readFileSync(join(dir, LAST_RESULT_FILE), 'latin1')).toMatch(FORM)
  })

  it.each([
    ['another computer\u{2019}s line', 'helper-blocked 1.1.0 aaaaaaaaaaaaaaa1 os={other.os} boot={boot}'],
    ['an earlier boot\u{2019}s line', 'helper-blocked 1.1.0 aaaaaaaaaaaaaaa1 os={os} boot={boot-301}'],
    ['a line with no os and no boot', 'helper-blocked 1.1.0 aaaaaaaaaaaaaaa1'],
    ['another version\u{2019}s line', 'helper-blocked 1.0.5 aaaaaaaaaaaaaaa1 os={os} boot={boot}'],
    ['another code', 'timeout 1.1.0 271828182845']
  ])('after %s a line is appended', async (_what, last) => {
    const dir = updatesFolder()
    const before = `\n${filled(last)}\n`
    writeFileSync(join(dir, LAST_RESULT_FILE), before)
    expect(await appendHelperBlocked(dir, '1.1.0', COMPUTER, NODE_STAGING_FS, process.platform)).toEqual({ kind: 'appended' })
    const after = readFileSync(join(dir, LAST_RESULT_FILE), 'latin1')
    expect(after.slice(0, before.length)).toBe(before)
    expect(after.slice(before.length)).toMatch(FORM)
  })

  it('a line of this computer 300 s away is this boot: nothing is appended', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), `\n${filled('helper-blocked 1.1.0 aaaaaaaaaaaaaaa1 os={os} boot={boot+300}')}\n`)
    expect(await appendHelperBlocked(dir, '1.1.0', COMPUTER, NODE_STAGING_FS, process.platform)).toEqual({ kind: 'not-needed' })
  })

  it('the token is drawn again while it equals the last valid line\u{2019}s token', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), '\ntimeout 1.1.0 0123456789abcdef\n')
    seams.tokens = [Buffer.from('0123456789abcdef', 'hex'), Buffer.from('fedcba9876543210', 'hex')]
    expect(await appendHelperBlocked(dir, '1.1.0', COMPUTER, NODE_STAGING_FS, process.platform)).toEqual({ kind: 'appended' })
    expect(readFileSync(join(dir, LAST_RESULT_FILE), 'latin1')).toMatch(/\nhelper-blocked 1\.1\.0 fedcba9876543210 os=win32 boot=1765400000\n$/)
  })
})

// T7.1 A2 fix round 1 (lens A major 1; record :1529 (d) "Every failed spawn and every missing acknowledgement appends one
// such line, with no 'unless' (that test is (b)'s alone)"): the hand-off's line after the lock, the same line form and
// token rule as cap (b)'s, appended every time.
describe('the failed-hand-off line after the lock (record §5.4 (d): appended every time, no "unless")', () => {
  const FORM = /^\nhelper-blocked 1\.1\.0 [0-9a-f]{16} os=win32 boot=1765400000\n$/

  it('appends LF, `helper-blocked <v> <token16> os=<os> boot=<boot>`, LF each time: after its own line a second, then a third; the count 1, 2, 3', async () => {
    const dir = updatesFolder()
    const counts: number[] = []
    for (let n = 0; n < 3; n++) {
      expect(await appendFailedHandoffLine(dir, '1.1.0', COMPUTER, NODE_STAGING_FS, process.platform)).toEqual({ kind: 'appended' })
      counts.push(failedHandoffCount(await readLastResultLines(dir, NODE_STAGING_FS, process.platform), '1.1.0', COMPUTER))
    }
    expect(counts).toEqual([1, 2, 3])
    const text = readFileSync(join(dir, LAST_RESULT_FILE), 'latin1')
    const lines = text.split('\n').filter((l) => l !== '')
    expect(lines).toHaveLength(3)
    for (const line of lines) expect(`\n${line}\n`).toMatch(FORM)
    expect(new Set(lines.map((l) => l.split(' ')[2])).size, 'each line its own token').toBe(3)
  })

  it('the token is drawn again while it equals the last valid line\u{2019}s or last-result.seen\u{2019}s token', async () => {
    const dir = updatesFolder()
    writeFileSync(join(dir, LAST_RESULT_FILE), `\n${filled('helper-blocked 1.1.0 0123456789abcdef os={os} boot={boot}')}\n`)
    writeFileSync(join(dir, LAST_RESULT_SEEN_FILE), '\nhelper-blocked 1.1.0 fedcba9876543210\n')
    seams.tokens = [Buffer.from('0123456789abcdef', 'hex'), Buffer.from('fedcba9876543210', 'hex'), Buffer.from('00112233445566ff', 'hex')]
    expect(await appendFailedHandoffLine(dir, '1.1.0', COMPUTER, NODE_STAGING_FS, process.platform)).toEqual({ kind: 'appended' })
    expect(seams.draws).toBe(3)
    expect(readFileSync(join(dir, LAST_RESULT_FILE), 'latin1')).toMatch(/\nhelper-blocked 1\.1\.0 00112233445566ff os=win32 boot=1765400000\n$/)
  })

  it('a file that cannot be appended to (a folder at its name): `failed`, nothing written', async () => {
    const dir = updatesFolder()
    mkdirSync(join(dir, LAST_RESULT_FILE))
    expect((await appendFailedHandoffLine(dir, '1.1.0', COMPUTER, NODE_STAGING_FS, process.platform)).kind).toBe('failed')
  })
})
