import { describe, expect, it } from 'vitest'
import * as ts from 'typescript'
import { createHash, sign } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { redactLogText, type LogRedactionRoots } from '../../src/main/services/log-redact'
import type { DriveReleaseRead, RootApp } from '../../src/main/services/updates/drive-release'
import { NODE_STAGING_FS, probeDrive, type StagingFileSystem } from '../../src/main/services/updates/staging'
import {
  buildSupportFields,
  driveLineText,
  supportBlockText,
  type KeptEnvelope,
  type SupportDriveInput,
  type SupportFieldsInput
} from '../../src/main/services/updates/support-details'
import { SUPPORT_REFERENCE_CODES } from '../../src/shared/updates/support-reference'
import type { UpdatePolicyStatus } from '../../src/shared/updates/import-types'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { appendedBytes, handoffBytes, scriptLastResultLines, scriptLogLines } from '../helpers/support-details'
import { dssePae, makeBundleSigner, RELEASE_PAYLOAD_TYPE } from '../helpers/update-bundles'
import { keySet } from '../helpers/update-inputs'

// App-update T6.10a (W-16; F-14's block, F-11's reader side; docs/app-updates.md §5.9 "Copy details for support", table
// B.10 and "The channel's values"): the support block's builder, main/services/updates/support-details.ts. The block's
// form is read from the golden tests/fixtures/updates/import/support-block-form.json (written from the record), and each
// expected block here is that golden plus literal values from the record. The service's rate rule, its reference filter
// and its staged field are updates-service.test.ts's; the channel is updates-ipc.test.ts's.

const UPDATES_FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const FORM = JSON.parse(readFileSync(join(UPDATES_FIXTURES, 'import', 'support-block-form.json'), 'utf8')) as {
  firstLine: string
  labels: string[]
  lineFields: string[]
  lineIndent: string
  notAPreparedDrive: string
}
const F11 = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'f11-update-log', 'vectors.json'), 'utf8')) as {
  accept: { vectors: Array<{ name: string; line?: string; bytes_b64?: string; parse: string; copied: string | null }> }
}

const B = '\\'
/** This computer, as the redaction knows it: an account name that is no word of the block, and five registered roots. */
const ROOTS: LogRedactionRoots = {
  driveRoot: `E:${B}Kit Root`,
  appData: `C:${B}Users${B}Zorbaq${B}AppData${B}Roaming${B}HilbertRaum`,
  home: `C:${B}Users${B}Zorbaq`,
  temp: `C:${B}Users${B}Zorbaq${B}AppData${B}Local${B}Temp`,
  app: `C:${B}Program Files${B}HilbertRaum`,
  account: ['Zorbaq']
}
const T = ' t=2026-12-08T10:00:00Z'

// ---- G1, first (record §5.9 V8: "T6.10a measures the golden `copied` texts under the three passes, test-first")

describe('G1: every accepted update.log line of the F-11 golden copies as its `copied` text under the three passes (readers/f11-update-log/vectors.json)', () => {
  it.each(F11.accept.vectors)('$name', (v) => {
    const bytes = v.bytes_b64 !== undefined ? Buffer.from(v.bytes_b64, 'base64') : Buffer.from(v.line ?? '', 'utf8')
    expect(driveLineText(bytes, ROOTS)).toBe(v.copied)
  })
})

// ---- the reference list (record §5.9 `Reference` V2, §3.7)

describe('SUPPORT_REFERENCE_CODES: the codes a notice with the button passes (record §5.9 `Reference`)', () => {
  it('every ImportRefusalCode and the record\u{2019}s eight others; never the Mac notice\u{2019}s UPD-MAC-CACHE-COPY', () => {
    const P4 = ['UPD-NOT-AVAILABLE', 'UPD-TOO-NEW', 'UPD-FILE-DAMAGED', 'UPD-NOT-GENUINE', 'UPD-UNKNOWN-SIGNER', 'UPD-FOR-NEWER-HILBERTRAUM', 'UPD-NOT-AN-UPDATE', 'UPD-WRONG-CHANNEL', 'UPD-NEEDS-IN-BETWEEN', 'UPD-SAME-OR-OLDER', 'UPD-ABOVE-MAX-VERSION', 'UPD-CANT-CHECK-LINUX-FLOOR', 'UPD-OS-TOO-OLD']
    const P6 = ['UPD-DOWNLOAD-INCOMPLETE', 'UPD-NO-HELPER', 'UPD-PATH-TOO-LONG', 'UPD-DRIVE-READ-ONLY', 'UPD-FILE-TOO-BIG-FOR-DRIVE', 'UPD-CANT-READ-FILE', 'UPD-CANT-WRITE-DRIVE', 'UPD-IN-PROGRESS', 'UPD-POLICY-MANAGED', 'UPD-POLICY-INVALID', 'UPD-DRIVE-FULL', 'UPD-NOT-A-DRIVE']
    const OTHERS = ['UPD-ISSUED-IN-FUTURE', 'UPD-OTHER-SYSTEM-FLOOR', 'UPD-OLD-FILE', 'UPD-FILE-DAMAGED-ON-DRIVE', 'UPD-POLICY-UNREADABLE', 'UPD-AGE-REMINDER', 'UPD-SUPPORT-ENDED', 'UPD-SUPPORT-ENDED-LONG-AGO']
    expect([...SUPPORT_REFERENCE_CODES].sort()).toEqual([...P4, ...P6, ...OTHERS].sort())
    expect(SUPPORT_REFERENCE_CODES).not.toContain('UPD-MAC-CACHE-COPY')
    expect(Object.isFrozen(SUPPORT_REFERENCE_CODES)).toBe(true)
  })
})

// ---- the builder's own imports (record §5.9 V7: no Electron; every file read through the fs calls it is handed)

describe('the builder module', () => {
  it('imports no electron and takes no value from node:fs (it reads only through the calls it is handed)', () => {
    const file = join(DESKTOP_ROOT, 'src', 'main', 'services', 'updates', 'support-details.ts')
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    const values: string[] = []
    for (const statement of source.statements) {
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && !statement.importClause?.isTypeOnly) values.push(statement.moduleSpecifier.text)
    }
    expect(values.length).toBeGreaterThan(0)
    expect(values.filter((name) => /^(node:)?fs(\/|$)|^electron$/.test(name))).toEqual([])
  })
})

// ---- the drive and the inputs

const ALLOWED: UpdatePolicyStatus = { install: 'allowed', maxVersion: null, file: 'none' }

function scratchRoot(): string {
  const root = join(mkdtempSync(join(tmpdir(), 'hr-support-details-')), 'drive')
  mkdirSync(join(root, 'updates'), { recursive: true })
  return root
}

/** node:fs's calls, with a fixed `statfs` (4,096 bytes a block, 1,000 free) unless a row hands its own. */
const fsWith = (over: Partial<StagingFileSystem> = {}): StagingFileSystem => ({ ...NODE_STAGING_FS, statfs: async () => ({ bsize: 4096, bavail: 1000 }), ...over })

function driveOf(root: string, over: Partial<SupportDriveInput> = {}, fs: StagingFileSystem = fsWith()): SupportDriveInput {
  const ctx = { root, platform: process.platform, fs }
  return {
    ctx,
    updates: { kind: 'real', dir: join(root, 'updates') },
    policy: ALLOWED,
    supportEnd: { state: 'absent' },
    staged: null,
    stagedProven: true,
    busy: false,
    apps: () => [],
    driveRelease: () => ({ kind: 'absent' }),
    probe: (dir) => probeDrive(ctx, dir),
    keys: [],
    envelopes: new Map(),
    ...over
  }
}

const inputOf = (drive: SupportDriveInput | null, over: Partial<SupportFieldsInput> = {}): SupportFieldsInput => ({
  appVersion: '1.1.0',
  system: { platform: 'win32', osVersion: '10.0.26100', arch: 'x64' },
  roots: ROOTS,
  drive,
  ...over
})

const blockOf = async (drive: SupportDriveInput | null, reference = 'none', over: Partial<SupportFieldsInput> = {}): Promise<string> =>
  supportBlockText(reference, await buildSupportFields(inputOf(drive, over)))

type Values = Record<string, string | readonly string[]>

/** The block the golden's form and these values make: a field of lines as its label alone, then each line indented. */
function expected(values: Values): string {
  const lines = [FORM.firstLine]
  for (const label of FORM.labels) {
    const value = values[label]
    if (value === undefined) throw new Error(`no value for ${label}`)
    if (typeof value === 'string') lines.push(`${label}: ${value}`)
    else lines.push(`${label}:`, ...value.map((line) => `${FORM.lineIndent}${line}`))
  }
  return `${lines.join('\n')}\n`
}

/** An empty prepared drive: `updates/` a real, empty folder; nothing else on it. */
const BASE: Values = {
  Reference: 'none',
  'App version': '1.1.0',
  System: 'win32 10.0.26100 x64',
  'Apps on the drive': 'none',
  'Start files': 'not checked',
  'Drive release record': 'absent',
  'Support end': 'absent',
  'Update policy': 'allowed',
  'Staged update': 'none',
  'Update in progress': 'no',
  Unconfirmed: 'none',
  'Last update results': 'none',
  'Update log (last 40 lines)': 'none',
  'Free space': '4096000 bytes',
  'Drive writable': 'yes'
}

const write = (root: string, rel: string, bytes: Buffer | string): void => {
  mkdirSync(join(root, ...rel.split('/').slice(0, -1)), { recursive: true })
  writeFileSync(join(root, ...rel.split('/')), bytes)
}
const ascii = (text: string): boolean => [...Buffer.from(text, 'latin1')].every((b) => b === 0x0a || (b >= 0x20 && b <= 0x7e))

// ---- the form (record §5.9 "The block's form")

describe('the block\u{2019}s form (support-block-form.json; record §5.9, table B.10)', () => {
  it('a root that is no prepared drive (V5): the reference, the app version and the system; the twelve others `not a prepared drive`', async () => {
    const text = await blockOf(null, 'UPD-NOT-A-DRIVE')
    expect(text).toBe(expected({ ...Object.fromEntries(FORM.labels.slice(3).map((l) => [l, FORM.notAPreparedDrive])), Reference: 'UPD-NOT-A-DRIVE', 'App version': '1.1.0', System: 'win32 10.0.26100 x64' }))
  })

  it('an empty prepared drive: the first line, the fifteen labels in B.10\u{2019}s order, LF only, every byte 0x20-0x7E, the last byte LF', async () => {
    const text = await blockOf(driveOf(scratchRoot()))
    expect(text).toBe(expected(BASE))
    expect(text.split('\n').slice(1, -1).filter((l) => !l.startsWith(FORM.lineIndent)).map((l) => l.slice(0, l.indexOf(':')))).toEqual(FORM.labels)
    expect(ascii(text)).toBe(true)
    expect(text.endsWith('\n')).toBe(true)
    expect(text).not.toContain('\r')
  })

  it('the byte rule holds for every value, whatever it came from: a TAB and each UTF-8 byte of the system version become `?`', async () => {
    const text = await blockOf(driveOf(scratchRoot()), 'none', { system: { platform: 'win32', osVersion: '10.0\t\u{00C4}', arch: 'x64' } })
    expect(text).toBe(expected({ ...BASE, System: 'win32 10.0??? x64' }))
  })

  it('a part of the system that cannot be read is `unknown`', async () => {
    expect(await blockOf(driveOf(scratchRoot()), 'none', { system: { platform: 'linux', osVersion: null, arch: 'arm64' } })).toBe(expected({ ...BASE, System: 'linux unknown arm64' }))
  })
})

// ---- the privacy proof (record §5.9 V8; the sheet's (c))

const latin1 = (...parts: Array<string | number[]>): Buffer => Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))))

describe('the drive\u{2019}s lines pass the three steps, and nothing else does (record §5.9 V8, W-16)', () => {
  // (b) hostile inputs under an account name that is no word of the block's first line, labels or closed values. The
  // expected text names what stays (each planted path's tail), byte for byte.
  it('hostile update.log and last-result.txt lines: no account name, no registered root, no profile segment, share or volume name; the tails stay', async () => {
    const root = scratchRoot()
    const long = `r1-app win32 noted pad=${'x'.repeat(1000)} C:${B}Users${B}Zorbaq${B}long${T}`
    write(root, 'updates/update.log', appendedBytes([
      latin1(`r1-app win32 notice code=UPD-X path=C:${B}Users${B}Zorbaq${B}Documents${B}a.txt${T}`),
      latin1(`apply-1.1.0 darwin moved os=darwin dir=/Users/Zorbaq/Desktop/x${T}`),
      latin1(`apply-1.1.0 linux moved os=linux dir=/home/Zorbaq/x${T}`),
      latin1(`r1-launcher win32 noted share=${B}${B}server1${B}share2${B}dir${B}f.txt d="x"`),
      latin1(`r1-app win32 noted file=E:${B}Kit Root${B}logs${B}x.txt${T}`),
      latin1(`r1-app win32 noted by Zorbaq${T}`),
      latin1(`r1-app win32 noted p=C:${B}Users${B}J`, [0xf6], `rg${B}x${T}`),
      latin1('r1-app win32 note Zorbaq', [0xe2, 0x80, 0x99], `s kit${T}`),
      latin1('r1-launcher win32 launcher-fallthrough reason=no-script code=UPD-LAUNCH-FALLTHROUGH d="', Array.from({ length: 128 }, (_, i) => 0x80 + i), '"'),
      latin1(`r1-app win32 noted v=/Volumes/MyStick/x${T}`),
      latin1(long)
    ]))
    write(root, 'updates/last-result.txt', appendedBytes([`applied 1.1.0 4711 C:${B}Users${B}Zorbaq${B}x`, 'fallback 1.1.0 4712 /home/Zorbaq/y', 'timeout 1.1.0 4713 by Zorbaq']))
    const text = await blockOf(driveOf(root))
    expect(text).toBe(
      expected({
        ...BASE,
        'Last update results': [`applied 1.1.0 4711 <home>${B}x`, 'fallback 1.1.0 4712 /home/<user>/y', 'timeout 1.1.0 4713 by <user>'],
        'Update log (last 40 lines)': [
          `r1-app win32 notice code=UPD-X path=<home>${B}Documents${B}a.txt${T}`,
          `apply-1.1.0 darwin moved os=darwin dir=/Users/<user>/Desktop/x${T}`,
          `apply-1.1.0 linux moved os=linux dir=/home/<user>/x${T}`,
          `r1-launcher win32 noted share=${B}${B}<server>${B}<share>${B}dir${B}f.txt d="x"`,
          `r1-app win32 noted file=<drive>${B}logs${B}x.txt${T}`,
          `r1-app win32 noted by <user>${T}`,
          `r1-app win32 noted p=C:${B}Users${B}<user>${B}x${T}`,
          `r1-app win32 note <user>???s kit${T}`,
          `r1-launcher win32 launcher-fallthrough reason=no-script code=UPD-LAUNCH-FALLTHROUGH d="${'?'.repeat(128)}"`,
          `r1-app win32 noted v=/Volumes/<volume>/x${T}`,
          `[line of ${long.length} bytes not shown]`
        ]
      })
    )
    expect(ascii(text)).toBe(true)
    for (const name of ['Zorbaq', 'server1', 'share2', 'MyStick', 'Kit Root']) expect(text).not.toContain(name)
  })

  // (a): the first line, the labels and the closed values pass no redaction, so an account name equal to one of their
  // words changes none of them.
  it.each(['max', 'support', 'update', 'darwin', 'free', 'none', 'yes'])('under the account name %s: the first line, the labels and the closed values unchanged', async (account) => {
    const root = scratchRoot()
    const drive = driveOf(root, { policy: { install: 'allowed', maxVersion: '1.2.0', file: 'read' } })
    const text = await blockOf(drive, 'none', { roots: { ...ROOTS, account: [account] }, system: { platform: 'darwin', osVersion: '14.0', arch: 'arm64' } })
    expect(text).toBe(expected({ ...BASE, System: 'darwin 14.0 arm64', 'Update policy': 'max 1.2.0' }))
  })

  // W-16 (a net): the whole finished block, with lines of every writer from the drive, comes back unchanged.
  it('W-16: the log redaction gives the whole block back unchanged (PR-7a\u{2019}s script lines, the golden\u{2019}s lines, last-result.json\u{2019}s)', async () => {
    const root = scratchRoot()
    const golden = F11.accept.vectors.filter((v) => v.line !== undefined && v.parse !== 'long').map((v) => v.line!)
    write(root, 'updates/update.log', appendedBytes([...scriptLogLines(), ...golden]))
    write(root, 'updates/last-result.txt', appendedBytes(scriptLastResultLines().map((l) => l.line)))
    write(root, 'updates/applying/handoff.txt', handoffBytes('handoff-tabs-and-outer-blanks'))
    const text = await blockOf(driveOf(root))
    const logField = text.slice(text.indexOf('Update log (last 40 lines):\n'), text.indexOf('Free space:'))
    expect(logField.split('\n').filter((l) => l.startsWith(FORM.lineIndent)).length).toBe(40)
    expect(text).toContain('Update in progress: yes version=1.1.0 launches=0 hand-offs=0 started=no\n')
    expect(redactLogText(text, ROOTS)).toBe(text)
    expect(ascii(text)).toBe(true)
  })

  it('a line over 1,024 bytes after the trimming is its placeholder only, never one of its bytes, and counts as one of the 40', async () => {
    const root = scratchRoot()
    const long = `r1-app win32 noted x=${'a'.repeat(1003)} C:${B}Users${B}Zorbaq${B}secret`
    write(root, 'updates/update.log', appendedBytes([...Array.from({ length: 39 }, (_, i) => `r1-app win32 unlock n=${i}${T}`), `  ${long}  `]))
    const text = await blockOf(driveOf(root))
    const lines = text.split('\n').filter((l) => l.startsWith(FORM.lineIndent))
    expect(lines.length).toBe(40)
    expect(lines.at(-1)).toBe(`${FORM.lineIndent}[line of ${long.length} bytes not shown]`)
    expect(text).not.toContain('secret')
  })
})

// ---- each field (record §5.9 table B.10, "The channel's values")

const app = (name: string, system: RootApp['system'], version: string | null): RootApp => ({ name, system, version, kind: 'file' })

describe('each field\u{2019}s values (record §5.9)', () => {
  it('`Apps on the drive`: sorted by their text, at most 16 then `, +<n> more`; `.app` and an unusable version `unknown`; a root that cannot be listed `not read`', async () => {
    const apps = [app('HilbertRaum.app', 'darwin', null), app('HilbertRaum-1.0.0.AppImage', 'linux', '1.0.0'), ...Array.from({ length: 16 }, (_, i) => app(`HilbertRaum-1.0.${i + 10}-portable.exe`, 'win32', `1.0.${i + 10}`))]
    const listed = ['darwin=unknown', 'linux=1.0.0', ...Array.from({ length: 14 }, (_, i) => `win32=1.0.${i + 10}`)].join(', ')
    // Handed in the reverse of their text order: the field sorts them.
    expect(await blockOf(driveOf(scratchRoot(), { apps: () => [...apps].reverse() }))).toBe(expected({ ...BASE, 'Apps on the drive': `${listed}, +2 more` }))
    expect(await blockOf(driveOf(scratchRoot(), { apps: () => [app('x', 'win32', null)] }))).toBe(expected({ ...BASE, 'Apps on the drive': 'win32=unknown' }))
    const unlisted = (): never => {
      throw Object.assign(new Error('EIO'), { code: 'EIO' })
    }
    expect(await blockOf(driveOf(scratchRoot(), { apps: unlisted }))).toBe(expected({ ...BASE, 'Apps on the drive': 'not read' }))
  })

  it.each<[string, DriveReleaseRead, string]>([
    ['a record with a valid app_version', { kind: 'record', appVersion: { state: 'valid', value: '1.0.4' }, format: { state: 'valid', value: 1 }, highestVersionSeen: { state: 'absent' } }, '1.0.4'],
    ['a record without one', { kind: 'record', appVersion: { state: 'invalid' }, format: { state: 'valid', value: 1 }, highestVersionSeen: { state: 'absent' } }, 'absent'],
    ['no file', { kind: 'absent' }, 'absent'],
    ['a read that failed', { kind: 'unreadable', code: 'EIO' }, 'unreadable'],
    ['a damaged file', { kind: 'damaged', fault: 'not-json' }, 'unreadable']
  ])('`Drive release record`: %s', async (_label, read, value) => {
    expect(await blockOf(driveOf(scratchRoot(), { driveRelease: () => read }))).toBe(expected({ ...BASE, 'Drive release record': value }))
  })

  it('while a run, a discard or the sweep goes (`busy`): no root listing, no release read, no probe; the three read `not checked`', async () => {
    const calls: string[] = []
    const drive = driveOf(scratchRoot(), {
      busy: true,
      apps: () => (calls.push('apps'), []),
      driveRelease: () => (calls.push('release'), { kind: 'absent' }),
      probe: async () => (calls.push('probe'), null)
    })
    expect(await blockOf(drive)).toBe(expected({ ...BASE, 'Apps on the drive': 'not checked', 'Drive release record': 'not checked', 'Drive writable': 'not checked' }))
    expect(calls).toEqual([])
  })

  it.each<[string, UpdatePolicyStatus, string]>([
    ['managed', { install: 'managed', maxVersion: '1.2.0', file: 'read' }, 'managed'],
    ['invalid', { install: 'invalid', maxVersion: null, file: 'read' }, 'invalid value'],
    ['a file that cannot be read', { install: 'allowed', maxVersion: null, file: 'unreadable' }, 'unreadable'],
    ['a cap', { install: 'allowed', maxVersion: '1.2.0', file: 'read' }, 'max 1.2.0'],
    ['no file', { install: 'allowed', maxVersion: null, file: 'none' }, 'allowed']
  ])('`Update policy`: %s', async (_label, policy, value) => {
    expect(await blockOf(driveOf(scratchRoot(), { policy }))).toBe(expected({ ...BASE, 'Update policy': value }))
  })

  it('`Support end`: the month, `absent`, `unreadable`', async () => {
    expect(await blockOf(driveOf(scratchRoot(), { supportEnd: { state: 'month', month: '2027-03' } }))).toBe(expected({ ...BASE, 'Support end': '2027-03' }))
    expect(await blockOf(driveOf(scratchRoot(), { supportEnd: { state: 'unreadable' } }))).toBe(expected({ ...BASE, 'Support end': 'unreadable' }))
  })

  it('`Staged update`: the staged version; `none` only when the sweep proved it; else `not checked`', async () => {
    expect(await blockOf(driveOf(scratchRoot(), { staged: { version: '1.2.0' }, stagedProven: false }))).toBe(expected({ ...BASE, 'Staged update': '1.2.0' }))
    expect(await blockOf(driveOf(scratchRoot(), { stagedProven: false }))).toBe(expected({ ...BASE, 'Staged update': 'not checked' }))
  })

  it('the folder row decides first: `updates/` missing, and no real folder (nothing under it read, no probe)', async () => {
    const calls: string[] = []
    const probe = async (): Promise<null> => (calls.push('probe'), null)
    const missing = await blockOf(driveOf(scratchRoot(), { updates: { kind: 'absent' }, probe, staged: { version: '1.2.0' } }))
    expect(missing).toBe(expected({ ...BASE, 'Staged update': 'none', 'Update in progress': 'no', 'Start files': 'not checked', 'Drive writable': 'not checked (no updates folder)' }))
    const notReal = await blockOf(driveOf(scratchRoot(), { updates: { kind: 'not-real' }, probe }))
    const NOT_READ = 'not read'
    expect(notReal).toBe(expected({ ...BASE, 'Start files': NOT_READ, 'Staged update': NOT_READ, 'Update in progress': NOT_READ, Unconfirmed: NOT_READ, 'Last update results': NOT_READ, 'Update log (last 40 lines)': NOT_READ, 'Drive writable': NOT_READ }))
    expect(calls).toEqual([])
  })

  // V6, from PR-7a's golden journal-states/handoff.json.
  it.each([
    ['handoff-first-version-line-empty', 'unknown'],
    ['handoff-first-version-line-not-usable', 'unknown'],
    ['handoff-first-version-line-third-field', 'unknown'],
    ['handoff-first-version-line-damaged', 'unknown'],
    ['handoff-version-third-field', 'unknown'],
    ['handoff-first-version-line-wins', '1.1.0'],
    ['handoff-tabs-and-outer-blanks', '1.1.0']
  ])('`Update in progress` with handoff.json\u{2019}s %s: version=%s', async (id, version) => {
    const root = scratchRoot()
    write(root, 'updates/applying/handoff.txt', handoffBytes(id))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update in progress': `yes version=${version} launches=0 hand-offs=0 started=no` }))
  })

  it('`Update in progress`: the counts by lstat, `started`, a handoff.txt that names a path, a stat that fails, an applying/ that is no real folder', async () => {
    const root = scratchRoot()
    for (const name of ['launch-1', 'launch-2', 'finish-1', 'started']) write(root, `updates/applying/${name}`, '')
    write(root, 'updates/applying/handoff.txt', `pid 1\nversion C:${B}Users${B}Zorbaq${B}x\n`)
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update in progress': 'yes version=unknown launches=2 hand-offs=1 started=yes' }))
    const failing = fsWith({
      lstat: (path) => (path.endsWith('launch-2') ? Promise.reject(Object.assign(new Error('EIO'), { code: 'EIO' })) : NODE_STAGING_FS.lstat(path))
    })
    expect(await blockOf(driveOf(root, {}, failing))).toBe(expected({ ...BASE, 'Update in progress': 'yes version=unknown launches=unknown hand-offs=1 started=yes' }))
    const other = scratchRoot()
    write(other, 'updates/applying', 'a file')
    expect(await blockOf(driveOf(other))).toBe(expected({ ...BASE, 'Update in progress': 'yes version=unknown launches=unknown hand-offs=unknown started=unknown' }))
  })

  it.each<[string, Buffer | null, string]>([
    ['a valid first line', latin1('1.2.0 abc123\n'), '1.2.0'],
    ['a line G0 skips (a byte outside 0x20-0x7E), then a valid one', latin1([0xff], '\n1.2.0 abc123\n'), '1.2.0'],
    ['a first line with one field', latin1('1.2.0\n1.3.0 abc\n'), 'damaged'],
    ['a first line that is no version', latin1('junk here\n'), 'damaged'],
    ['an empty file', latin1(''), 'damaged'],
    ['a file over 65,536 bytes: its first bytes are read', latin1(`1.2.0 abc123\n${'x'.repeat(70_000)}\n`), '1.2.0'],
    ['no file', null, 'none']
  ])('`Unconfirmed`: %s', async (_label, bytes, value) => {
    const root = scratchRoot()
    if (bytes !== null) write(root, 'updates/unconfirmed.txt', bytes)
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, Unconfirmed: value }))
  })

  it('`Unconfirmed`: a folder at the name is `damaged`', async () => {
    const root = scratchRoot()
    mkdirSync(join(root, 'updates', 'unconfirmed.txt'))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, Unconfirmed: 'damaged' }))
  })

  // Q3: the builder opens its files through last-result.ts's one checked open.
  it('`Unconfirmed`: a file with a second name is `damaged` and never opened; one replaced between the lstat and the open is `damaged`', async () => {
    const root = scratchRoot()
    const file = join(root, 'updates', 'unconfirmed.txt')
    writeFileSync(file, '1.2.0 abc123\n')
    linkSync(file, join(root, 'updates', 'second-name.txt'))
    const opened: string[] = []
    const recorded = fsWith({ open: async (path, flags) => (opened.push(basename(path)), NODE_STAGING_FS.open(path, flags)) })
    expect(await blockOf(driveOf(root, {}, recorded))).toBe(expected({ ...BASE, Unconfirmed: 'damaged' }))
    expect(opened).not.toContain('unconfirmed.txt')
    const other = scratchRoot()
    const swappedFile = join(other, 'updates', 'unconfirmed.txt')
    writeFileSync(swappedFile, '1.2.0 abc123\n')
    let swapped = false
    const swapping = fsWith({
      open: async (path, flags) => {
        if (!swapped && path === swappedFile) {
          swapped = true
          renameSync(path, join(other, 'old.txt'))
          writeFileSync(path, '1.3.0 def456\n')
        }
        return NODE_STAGING_FS.open(path, flags)
      }
    })
    expect(await blockOf(driveOf(other, {}, swapping))).toBe(expected({ ...BASE, Unconfirmed: 'damaged' }))
    expect(swapped).toBe(true)
  })

  it('`Last update results`: the last three valid lines, oldest first', async () => {
    const root = scratchRoot()
    write(root, 'updates/last-result.txt', appendedBytes(['applied 1.0.1 1', 'not valid', 'fallback 1.0.2 2', 'went-back 1.0.3 3', 'applied 1.0.4 4']))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Last update results': ['fallback 1.0.2 2', 'went-back 1.0.3 3', 'applied 1.0.4 4'] }))
  })

  // CF-40 (record §5.9 `Update log (last 40 lines)`).
  const startup = (version: string): string => `r1-app win32 startup version=${version} release=${version}${T}`
  const unlocks = (n: number): string[] => Array.from({ length: n }, (_, i) => `r1-app win32 unlock n=${i}${T}`)
  it.each<[string, string[], string[]]>([
    ['release 1\u{2019}s startup line then 40 unlock lines: 41 lines, the startup line first', [startup('0.1.66'), ...unlocks(40)], [startup('0.1.66'), ...unlocks(40)]],
    [
      'a later app\u{2019}s startup line on either side of release 1\u{2019}s, all pushed out by 40 lines: release 1\u{2019}s',
      [`app-2.3.0 win32 startup version=2.3.0${T}`, startup('0.1.66'), `app-2.4.0 win32 startup version=2.4.0${T}`, ...unlocks(40)],
      [startup('0.1.66'), ...unlocks(40)]
    ],
    ['no r1-app startup line in the window: the 40 alone', [`app-2.3.0 win32 startup version=2.3.0${T}`, ...unlocks(41)], unlocks(41).slice(1)],
    ['the startup line among the 40: the 40 alone', [...unlocks(10), startup('0.1.66'), ...unlocks(39)], [startup('0.1.66'), ...unlocks(39)]],
    [
      'a torn startup line (golden a9) after a whole one: the whole one is taken',
      [startup('0.1.65'), 'r1-app win32 startup version=0.1.6\u{0000}\u{0000}\u{0000}', ...unlocks(40)],
      [startup('0.1.65'), ...unlocks(40)]
    ]
  ])('`Update log`: %s', async (_label, written, shown) => {
    const root = scratchRoot()
    write(root, 'updates/update.log', appendedBytes(written))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update log (last 40 lines)': shown }))
  })

  it('`Update log`: one line of every writer, a cmd line with code-page bytes in d="…" and a bash line with an empty t=', async () => {
    const root = scratchRoot()
    const lines = [startup('0.1.66'), `r1-launcher linux launcher-fallthrough reason=no-script code=UPD-LAUNCH-FALLTHROUGH${T}`, `apply-1.1.0 linux started by=app${T}`, 'apply linux journal mode=forward to=1.1.0 t=', `app-2.3.0 win32 startup version=2.3.0${T}`]
    write(root, 'updates/update.log', appendedBytes([...lines.map((l) => latin1(l)), latin1('apply-1.1.0 win32 waited attempts=3 d="25.11.2026 ', [0xb7, 0xe9], ' 9:05"')], '\r\n'))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update log (last 40 lines)': [...lines, 'apply-1.1.0 win32 waited attempts=3 d="25.11.2026 ?? 9:05"'] }))
  })

  it('`Free space`: bavail times bsize (a bsize of 0 counts as 1 MiB), at most 2^53 - 1; `unknown` when statfs fails', async () => {
    const free = async (statfs: StagingFileSystem['statfs']) => blockOf(driveOf(scratchRoot(), {}, fsWith({ statfs })))
    expect(await free(async () => ({ bsize: 0, bavail: 3 }))).toBe(expected({ ...BASE, 'Free space': '3145728 bytes' }))
    expect(await free(async () => ({ bsize: 4096, bavail: 2 ** 52 }))).toBe(expected({ ...BASE, 'Free space': `${Number.MAX_SAFE_INTEGER} bytes` }))
    expect(await free(() => Promise.reject(Object.assign(new Error('EIO'), { code: 'EIO' })))).toBe(expected({ ...BASE, 'Free space': 'unknown' }))
  })

  it('`Drive writable`: `yes` and the probe file gone; a refusal `no code=<its code>`; a probe the service refused `not checked`', async () => {
    const root = scratchRoot()
    expect(await blockOf(driveOf(root))).toBe(expected(BASE))
    expect(() => readFileSync(join(root, 'updates', '.write-probe'))).toThrow()
    const refusing = driveOf(scratchRoot(), { probe: async () => ({ kind: 'refused', refusal: { code: 'UPD-DRIVE-READ-ONLY', params: {} }, cause: null, link: null }) })
    expect(await blockOf(refusing)).toBe(expected({ ...BASE, 'Drive writable': 'no code=UPD-DRIVE-READ-ONLY' }))
    expect(await blockOf(driveOf(scratchRoot(), { probe: async () => 'busy' }))).toBe(expected({ ...BASE, 'Drive writable': 'not checked' }))
  })
})

// ---- `Start files` (record §5.9 `Start files`)

describe('`Start files`: against the applied envelope, verified once per SHA-256', () => {
  const signer = makeBundleSigner()
  const KEYS = keySet([signer.spki.toString('base64')])
  const START = ['Start HilbertRaum.cmd', 'Start HilbertRaum.command', 'start-hilbertraum.sh', 'READ ME FIRST.txt']
  const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
  function envelope(version: string, listed: Array<[string, Buffer]>): Buffer {
    const files = listed.map(([installAs, bytes], i) => ({ name: `member-${i}.txt`, size: bytes.length, sha256: sha(bytes), install_as: installAs }))
    const payload = Buffer.from(JSON.stringify({ format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', files }), 'utf8')
    const sig = sign(null, dssePae(RELEASE_PAYLOAD_TYPE, payload), signer.privateKey).toString('base64')
    return Buffer.from(JSON.stringify({ payloadType: RELEASE_PAYLOAD_TYPE, payload: payload.toString('base64'), signatures: [{ keyid: signer.id, sig }] }), 'utf8')
  }
  const content = (name: string): Buffer => Buffer.from(`the start file ${name}\n`, 'latin1')

  it('same, different, missing, not listed; a link or a folder at the name is `different`', async () => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', envelope('1.1.0', [[START[0]!, content('a')], [START[1]!, content('b')], [START[2]!, content('c')]]))
    write(root, START[0]!, content('a'))
    write(root, START[1]!, Buffer.from('another start file', 'latin1'))
    const drive = driveOf(root, { keys: KEYS })
    expect(await blockOf(drive)).toBe(expected({ ...BASE, 'Start files': `${START[0]}=same, ${START[1]}=different, ${START[2]}=missing, ${START[3]}=not listed` }))
    mkdirSync(join(root, START[2]!))
    expect(await blockOf(drive)).toBe(expected({ ...BASE, 'Start files': `${START[0]}=same, ${START[1]}=different, ${START[2]}=different, ${START[3]}=not listed` }))
    expect(drive.envelopes.size).toBe(1)
  })

  it('the kept verdict is used for the same bytes: the envelope is verified once per SHA-256', async () => {
    const root = scratchRoot()
    const bytes = envelope('1.1.0', [[START[0]!, content('a')]])
    write(root, 'updates/applied/1.1.0.dsse.json', bytes)
    const kept = new Map<string, KeptEnvelope>([[sha(bytes), { version: '1.1.0', files: [] }]])
    expect(await blockOf(driveOf(root, { keys: KEYS, envelopes: kept }))).toBe(expected({ ...BASE, 'Start files': START.map((n) => `${n}=not listed`).join(', ') }))
  })

  it.each<[string, (root: string) => void, boolean]>([
    ['no updates/applied/', () => undefined, true],
    ['a build that embeds no key', (root) => write(root, 'updates/applied/1.1.0.dsse.json', envelope('1.1.0', [])), false],
    ['an envelope that does not verify', (root) => write(root, 'updates/applied/1.1.0.dsse.json', Buffer.from('{}')), true],
    ['a payload of another version', (root) => write(root, 'updates/applied/1.1.0.dsse.json', envelope('1.1.1', [])), true],
    ['an applied/ that is a file', (root) => write(root, 'updates/applied', 'x'), true]
  ])('%s: the whole line `not checked`', async (_label, arrange, withKeys) => {
    const root = scratchRoot()
    arrange(root)
    const touched: string[] = []
    const fs = fsWith({
      lstat: async (path) => (touched.push(path), NODE_STAGING_FS.lstat(path)),
      open: async (path, flags) => (touched.push(path), NODE_STAGING_FS.open(path, flags))
    })
    expect(await blockOf(driveOf(root, { keys: withKeys ? KEYS : [] }, fs))).toBe(expected(BASE))
    if (!withKeys) expect(touched.filter((path) => path.includes('applied')), 'no key: nothing under applied/ is read').toEqual([])
  })
})
