import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  DRIVE_RELEASE_REL,
  writeDriveReleaseAfterUpdate,
  writeDriveReleaseForGoBack,
  type DriveReleaseWriteDeps
} from '../../src/main/services/updates/drive-release'
import { NODE_STAGING_FS, testRealFolder, type StagingFileSystem } from '../../src/main/services/updates/staging'
import { formatRegisteredLine } from '../../src/main/services/updates/update-log'
import { canLink } from '../helpers/folder-links'
import { within } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// F-13, P8's in-app writes (app-update T8.2; docs/app-updates.md §8.5 "P8's in-app writes"): the app's own writer of
// config/drive-release.json, the hook's write after a confirmed update (§6.9 step (6)) and "Go back"'s after the lock
// (§6.10). The expected bytes and lines are T8.0g's golden (tests/fixtures/readers/f13-drive-release/writes-p8.json),
// written from the record before the writer existed; the drive is vectors.json's golden tree. The writer runs in this
// process on a scratch root through the real file system; a fault is one call made to fail by its path.

const DIR = join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'f13-drive-release')
const TREE = (JSON.parse(readFileSync(join(DIR, 'vectors.json'), 'utf8')) as { tree: { files: Record<string, string> } }).tree.files
interface WriteVector {
  id: string
  why: string
  by: 'hook' | 'go-back'
  to?: string
  existing?: { text: string } | null
  kind?: { folderAt: string; holding: string }
  links?: Array<{ at: string; to: string }>
  add?: Record<string, string>
  remove?: string[]
  faults?: Array<{ op: string; path: string; code: string; syscall: string }>
  record: { object: unknown; text: string; sha256: string } | 'untouched' | 'none'
  untouched?: string[]
  absentAfter?: string[]
  log: Array<string | { line: string; then: string[] }>
}
const GOLDEN = JSON.parse(readFileSync(join(DIR, 'writes-p8.json'), 'utf8')) as { running: string; vectors: WriteVector[] }
const NOW = new Date('2026-12-18T10:00:00.000Z')
const HERE = process.platform
const folderLink = (target: string, link: string): void => symlinkSync(target, link, HERE === 'win32' ? 'junction' : 'dir')
const folderLinks = canLink(folderLink)

const at = (root: string, rel: string): string => join(root, ...rel.split('/'))
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** The golden tree with the vector's changes under a fresh root, and the confirmation's marker of the running version. */
function layRoot(v: Pick<WriteVector, 'add' | 'remove' | 'links' | 'existing' | 'kind'>, marker: string | null = `${GOLDEN.running}_${HERE}`): string {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-release-writer-')))
  const files: Record<string, string> = { ...TREE }
  for (const p of v.remove ?? []) delete files[p]
  Object.assign(files, v.add ?? {})
  const links = v.links ?? []
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(at(root, p)), { recursive: true })
    writeFileSync(at(root, p), text)
  }
  for (const link of links) folderLink(at(root, link.to), at(root, link.at))
  if (v.existing) writeFileSync(at(root, DRIVE_RELEASE_REL), v.existing.text)
  if (v.kind) {
    mkdirSync(at(root, v.kind.folderAt), { recursive: true })
    writeFileSync(at(root, v.kind.holding), 'x')
  }
  if (marker !== null) {
    mkdirSync(at(root, 'updates/confirmed'), { recursive: true })
    writeFileSync(at(root, `updates/confirmed/${marker}`), '')
  }
  return root
}

/** The writer's dependencies on `root`, its lines collected without their time; `faults` make one call fail by path. */
function depsFor(root: string, faults: WriteVector['faults'] = [], fs: StagingFileSystem = NODE_STAGING_FS): DriveReleaseWriteDeps & { lines: string[] } {
  const lines: string[] = []
  const fail = (op: string, p: string): void => {
    const f = faults.find((x) => x.op === op && at(root, x.path) === p)
    if (f !== undefined) throw Object.assign(new Error(`${f.code}: ${f.syscall}`), { code: f.code, syscall: f.syscall })
  }
  const faulted: StagingFileSystem = {
    ...fs,
    rename: async (from, to) => {
      fail('rename', from)
      await fs.rename(from, to)
    }
  }
  return {
    root,
    runningVersion: GOLDEN.running,
    fs: faulted,
    realFolder: (p) => testRealFolder({ root, platform: HERE, fs: NODE_STAGING_FS }, p),
    log: (event, fields) => {
      const line = formatRegisteredLine(event, fields, { platform: HERE, now: NOW })
      lines.push(line === null ? `<unregistered ${event}>` : line.replace(/ t=\S+$/, ''))
    },
    lines
  }
}

/** The record's bytes, null when nothing is there (through a `config/` link, as the reader goes), or what else is there. */
function record(root: string): Buffer | null | string {
  const p = at(root, DRIVE_RELEASE_REL)
  if (!existsSync(p)) return null
  return lstatSync(p).isFile() ? readFileSync(p) : `not a file: ${readdirSync(p).join(',')}`
}

describe('F-13 golden: P8\u{2019}s in-app writes (writes-p8.json; record §8.5 "P8\u{2019}s in-app writes")', () => {
  // A vector with a link is skipped, never passed, on a host that cannot make a folder link (none in CI).
  for (const v of GOLDEN.vectors) it.skipIf(v.links !== undefined && !folderLinks)(v.id, async () => {
    const root = layRoot(v)
    const before = new Map((v.untouched ?? []).map((p) => [p, readFileSync(at(root, p))]))
    const existing = record(root)
    const deps = depsFor(root, v.faults)
    if (v.by === 'hook') await writeDriveReleaseAfterUpdate(deps)
    else await writeDriveReleaseForGoBack(deps, v.to!)
    const lines = v.log.map((l) => (typeof l === 'string' ? l : `${l.line} ${l.then.join(' ')}`).replaceAll('{os}', HERE))
    expect(deps.lines).toEqual(lines)
    const after = record(root)
    if (v.record === 'none') expect(after).toBeNull()
    else if (v.record === 'untouched') expect(after).toEqual(existing)
    else {
      expect(Buffer.isBuffer(after), 'a record file').toBe(true)
      const bytes = after as Buffer
      expect(bytes.toString('utf8')).toBe(v.record.text)
      expect(sha256(bytes)).toBe(v.record.sha256)
      expect(JSON.parse(bytes.toString('utf8'))).toEqual(v.record.object)
    }
    for (const [p, bytes] of before) expect(readFileSync(at(root, p)), p).toEqual(bytes)
    for (const p of v.absentAfter ?? []) expect(existsSync(at(root, p)), p).toBe(false)
    expect(readdirSync(at(root, 'config')).filter((n) => n.endsWith('.tmp')), 'no work file is left').toEqual([])
  })
})

describe('the in-app writer beyond the golden (record §8.5; CF-32)', () => {
  const P01 = GOLDEN.vectors.find((v) => v.id === 'P01')!
  const G01 = GOLDEN.vectors.find((v) => v.id === 'G01')!

  // CF-32 (record §8.5, "How the in-app writer keeps that"): release 1's app never writes the file on a sold Kit, whose
  // drive holds no confirmation of the running version for any system. A marker of another version, or a name of the
  // running version that is no marker of a system, is no confirmation.
  it.each([
    ['no updates/confirmed/ at all', null],
    ['a marker of another version only', `0.1.0_${HERE}`],
    ['a name that is no system\u{2019}s marker', `${GOLDEN.running}_freebsd`]
  ] as const)('CF-32: with %s, neither writer writes anything under config/', async (_name, marker) => {
    for (const write of [(d: DriveReleaseWriteDeps) => writeDriveReleaseAfterUpdate(d), (d: DriveReleaseWriteDeps) => writeDriveReleaseForGoBack(d, '0.1.0')]) {
      const root = layRoot({ existing: G01.existing }, marker)
      const before = readdirSync(at(root, 'config')).map((n) => [n, readFileSync(at(root, `config/${n}`))])
      const deps = depsFor(root)
      await write(deps)
      expect(readdirSync(at(root, 'config')).map((n) => [n, readFileSync(at(root, `config/${n}`))])).toEqual(before)
      expect(deps.lines).toEqual([])
    }
  })

  it('a marker of the running version for another system is a confirmation (any system, §8.5)', async () => {
    const other = HERE === 'linux' ? 'darwin' : 'linux'
    const root = layRoot(P01, `${GOLDEN.running}_${other}`)
    const deps = depsFor(root)
    await writeDriveReleaseAfterUpdate(deps)
    expect(sha256(record(root) as Buffer)).toBe((P01.record as { sha256: string }).sha256)
  })

  it('a record the serializer cannot hold in 1,048,576 bytes is not written: reason=too-large, the record untouched', async () => {
    const big = `{\n  "format": 1,\n  "app_version": "0.1.0",\n  "pad": "${'x'.repeat(1_048_576 - 60)}"\n}\n`
    expect(Buffer.byteLength(big)).toBeLessThanOrEqual(1_048_576)
    const root = layRoot({ existing: { text: big } })
    const deps = depsFor(root)
    await writeDriveReleaseAfterUpdate(deps)
    expect((record(root) as Buffer).toString('utf8')).toBe(big)
    expect(deps.lines).toEqual([`r1-app ${HERE} release-written version=none seen=none by=hook result=not-written reason=too-large`])
  })

  it('a read-back that is not the record written counts as not written: reason=read-back', async () => {
    const root = layRoot(P01)
    const deps = depsFor(root, [], {
      ...NODE_STAGING_FS,
      rename: async (from, to) => {
        await NODE_STAGING_FS.rename(from, to)
        writeFileSync(to, '{"format":1,"app_version":"0.0.1"}\n') // another writer, between the rename and the read-back
      }
    })
    await writeDriveReleaseAfterUpdate(deps)
    expect(deps.lines).toEqual([`r1-app ${HERE} release-written version=none seen=none by=hook result=not-written reason=read-back`])
  })

  // T8.2 rulings round 1, Q7: after the lock the state may have changed since "Go back"'s pre-check; a record the reader
  // cannot read just now is not written, logged, and the call answers not-written, so T7.5b ends the hand-off (:5988).
  it.runIf(HERE !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0)(
    'an existing record the reader cannot read just now is not written: reason=unreadable, by the hook and by "Go back"',
    async () => {
      for (const [by, write] of [
        ['hook', (d: DriveReleaseWriteDeps) => writeDriveReleaseAfterUpdate(d)],
        ['go-back', (d: DriveReleaseWriteDeps) => writeDriveReleaseForGoBack(d, '0.1.0')]
      ] as const) {
        const root = layRoot(G01)
        chmodSync(at(root, DRIVE_RELEASE_REL), 0o000)
        try {
          const deps = depsFor(root)
          expect(await write(deps)).toEqual({ kind: 'not-written', reason: 'unreadable' })
          expect(deps.lines).toEqual([`r1-app ${HERE} release-written version=none seen=none by=${by} result=not-written reason=unreadable`])
        } finally {
          chmodSync(at(root, DRIVE_RELEASE_REL), 0o644)
        }
        expect(readFileSync(at(root, DRIVE_RELEASE_REL), 'utf8')).toBe(G01.existing!.text)
      }
    }
  )

  // Q7, the other half: a config/ that is no real folder (a link put there since the pre-check) is not written to.
  it.runIf(folderLinks)('after the lock, "Go back" writes nothing through a config/ that is no real folder: reason=not-a-folder', async () => {
    const root = layRoot(G01)
    renameSync(at(root, 'config'), at(root, 'config-elsewhere'))
    folderLink(at(root, 'config-elsewhere'), at(root, 'config'))
    const deps = depsFor(root)
    expect(await writeDriveReleaseForGoBack(deps, '0.1.0')).toEqual({ kind: 'not-written', reason: 'not-a-folder' })
    expect(deps.lines).toEqual([`r1-app ${HERE} release-written version=none seen=none by=go-back result=not-written reason=not-a-folder`])
    expect(readFileSync(at(root, `config-elsewhere/drive-release.json`), 'utf8')).toBe(G01.existing!.text)
    expect(readdirSync(at(root, 'config-elsewhere')).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  // T8.2 rulings round 1, Q6: "Go back" keeps systems and files "as the record holds them"; the serializer takes arrays of
  // names and of {path, sha256}, so a value of another shape is written as [] and an entry's other keys are dropped.
  it.each([
    ['systems not an array, files with an entry that has no sha256', '"win32"', '[{ "path": "a" }]', [], []],
    [
      'files whose entry carries a key the record does not own',
      '["win32"]',
      `[{ "path": "HilbertRaum-0.2.0-portable.exe", "sha256": "${'a'.repeat(64)}", "size": 5 }]`,
      ['win32'],
      [{ path: 'HilbertRaum-0.2.0-portable.exe', sha256: 'a'.repeat(64) }]
    ]
  ] as const)('"Go back" over a record whose %s writes the shapes the serializer takes', async (_name, systems, files, wantSystems, wantFiles) => {
    const text = `{"format":1,"app_version":"0.2.0","systems":${systems},"files":${files},"highest_version_seen":"0.2.0","z_future":{"a":1}}\n`
    const root = layRoot({ existing: { text } })
    const deps = depsFor(root)
    expect((await writeDriveReleaseForGoBack(deps, '0.1.0')).kind).toBe('written')
    const written = (record(root) as Buffer).toString('utf8')
    expect(JSON.parse(written)).toEqual({ format: 1, app_version: '0.1.0', systems: wantSystems, files: wantFiles, highest_version_seen: '0.2.0', z_future: { a: 1 } })
    expect(Object.keys(JSON.parse(written) as object)).toEqual(['format', 'app_version', 'systems', 'files', 'highest_version_seen', 'z_future'])
    expect(deps.lines).toEqual([`r1-app ${HERE} release-written version=0.1.0 seen=0.2.0 by=go-back result=written`])
  })

  // T8.8a fix round 1, K4 (review r6 F2c; record §8.5 "What every writer keeps": "the start files that are regular
  // files"): a start file listed as a regular file and swapped for something else before its hash is read is never
  // followed or waited on. The hash's open takes O_NOFOLLOW and O_NONBLOCK where the system has them, and the open
  // file must be a regular file; anything else ends the write with the existing reason `not-a-file`, the record
  // untouched. A FIFO and a file link are macOS's and Linux's cases (Windows has no O_NOFOLLOW, record §8.5); a folder
  // runs everywhere.
  const SWAPS: ReadonlyArray<readonly [string, boolean, (p: string, root: string) => void]> = [
    ['a folder', true, (p) => mkdirSync(p)],
    ['a FIFO', HERE !== 'win32', (p) => execFileSync('mkfifo', [p])],
    ['a link to another regular file', HERE !== 'win32', (p, root) => symlinkSync(at(root, 'LICENSE'), p, 'file')]
  ]
  for (const [what, runs, put] of SWAPS) {
    it.runIf(runs)(`a start file that became ${what} between its listing and its hash: reason=not-a-file, the record untouched (K4)`, async () => {
      const root = layRoot(G01)
      const existing = record(root)
      const swapped = at(root, 'Start HilbertRaum.cmd')
      let swaps = 0
      const deps = depsFor(root, [], {
        ...NODE_STAGING_FS,
        open: async (p, flags) => {
          if (p === swapped && swaps++ === 0) {
            rmSync(p)
            put(p, root)
          }
          return NODE_STAGING_FS.open(p, flags)
        }
      })
      try {
        expect(await within(writeDriveReleaseAfterUpdate(deps), 'the hook\u{2019}s write', 2_000)).toEqual({ kind: 'not-written', reason: 'not-a-file' })
      } finally {
        if (what === 'a FIFO') {
          try {
            closeSync(openSync(swapped, constants.O_WRONLY | constants.O_NONBLOCK)) // frees an open that waits on the FIFO
          } catch {
            // no open waits on it
          }
        }
      }
      expect(swaps, 'the swap came').toBe(1)
      expect(deps.lines).toEqual([`r1-app ${HERE} release-written version=none seen=none by=hook result=not-written reason=not-a-file`])
      expect(record(root)).toEqual(existing)
      expect(readdirSync(at(root, 'config')).filter((n) => n.endsWith('.tmp')), 'no work file is left').toEqual([])
    })
  }
})
