import { describe, expect, it } from 'vitest'
import * as ts from 'typescript'
import { createHash, sign } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { redactLogText, type LogRedactionRoots } from '../../src/main/services/log-redact'
import type { DriveReleaseRead, RootApp } from '../../src/main/services/updates/drive-release'
import { NODE_STAGING_FS, probeDrive, type StagingFileSystem } from '../../src/main/services/updates/staging'
import type { KeptEnvelope } from '../../src/main/services/updates/kept-envelope'
import {
  buildSupportFields,
  supportBlockText,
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

// T6.9b lens 2 m-6: run through the block, one update.log line per vector, read in the block's log field (a blank line,
// `copied` null, leaves the field `none`), so the builder exports no function for this row alone.
describe('G1: every accepted update.log line of the F-11 golden copies as its `copied` text under the three passes, read in the block\u{2019}s log field (readers/f11-update-log/vectors.json)', () => {
  it.each(F11.accept.vectors)('$name', async (v) => {
    const bytes = v.bytes_b64 !== undefined ? Buffer.from(v.bytes_b64, 'base64') : Buffer.from(v.line ?? '', 'utf8')
    const root = scratchRoot()
    write(root, 'updates/update.log', appendedBytes([bytes]))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update log (last 40 lines)': v.copied === null ? 'none' : [v.copied] }))
  })
})

// ---- the reference list (record §5.9 `Reference` V2, §3.7)

describe('SUPPORT_REFERENCE_CODES: the codes a notice with the button passes (record §5.9 `Reference`)', () => {
  it('every ImportRefusalCode, the record\u{2019}s ten others, the nine outcome codes and P8\u{2019}s six (UPD-APP-DAMAGED, then the five go-back codes), those last; never the Mac notice\u{2019}s UPD-MAC-CACHE-COPY', () => {
    const P4 = ['UPD-NOT-AVAILABLE', 'UPD-TOO-NEW', 'UPD-FILE-DAMAGED', 'UPD-NOT-GENUINE', 'UPD-UNKNOWN-SIGNER', 'UPD-FOR-NEWER-HILBERTRAUM', 'UPD-NOT-AN-UPDATE', 'UPD-WRONG-CHANNEL', 'UPD-NEEDS-IN-BETWEEN', 'UPD-SAME-OR-OLDER', 'UPD-ABOVE-MAX-VERSION', 'UPD-CANT-CHECK-LINUX-FLOOR', 'UPD-OS-TOO-OLD']
    const P6 = ['UPD-DOWNLOAD-INCOMPLETE', 'UPD-NO-HELPER', 'UPD-PATH-TOO-LONG', 'UPD-DRIVE-READ-ONLY', 'UPD-FILE-TOO-BIG-FOR-DRIVE', 'UPD-CANT-READ-FILE', 'UPD-CANT-WRITE-DRIVE', 'UPD-IN-PROGRESS', 'UPD-POLICY-MANAGED', 'UPD-POLICY-INVALID', 'UPD-DRIVE-FULL', 'UPD-NOT-A-DRIVE']
    // P7 (T7.1 rulings Q6): the synced-folder check's refusal joins ImportRefusalCode.
    // T7.9 part B (record "The older-than-drive notice", the copy button: yes; rulings Q14): UPD-OLDER-THAN-DRIVE joins
    // ImportRefusalCode (an import's refusal now), appended. _Was:_ `['UPD-SYNCED-FOLDER']` alone.
    const P7 = ['UPD-SYNCED-FOLDER', 'UPD-OLDER-THAN-DRIVE']
    // T7.1 part C (record §3.7 the copy button's codes; rulings Q1/Q17): the hand-off's two refusals with the button,
    // the not-the-drive's-app box and the helper-blocked box.
    const OTHERS = ['UPD-ISSUED-IN-FUTURE', 'UPD-OTHER-SYSTEM-FLOOR', 'UPD-OLD-FILE', 'UPD-FILE-DAMAGED-ON-DRIVE', 'UPD-POLICY-UNREADABLE', 'UPD-AGE-REMINDER', 'UPD-SUPPORT-ENDED', 'UPD-SUPPORT-ENDED-LONG-AGO', 'UPD-NOT-DRIVE-APP', 'UPD-HELPER-BLOCKED']
    // T7.9 part C (record "The notices that carry 'Copy details for support'", CF-67): the outcome notices with the
    // button, appended at the list's end, so every code before them keeps its place. UPD-UPDATED and UPD-CONTINUE have
    // none. _Was:_ the title "every ImportRefusalCode and the record's ten others", and the list without OUTCOMES.
    const OUTCOMES = ['UPD-FALLBACK', 'UPD-FALLBACK-AGAIN', 'UPD-WENT-BACK', 'UPD-INCOMPLETE', 'UPD-TIMEOUT', 'UPD-IO-ERROR', 'UPD-BLOCKED', 'UPD-RESTORED', 'UPD-UNKNOWN-RESULT']
    // T8.3 (a recorded changed assertion; record §5.7 "The notices that carry 'Copy details for support'" (P8 adds),
    // notices/codes-p8.json `supportReferenceCodes`: appended at the list's end in its order, the go-back codes after it
    // T7.5b's): UPD-APP-DAMAGED. _Was:_ the list ended with OUTCOMES, and the title named no P8 code. T7.5b (recorded too;
    // the same golden's `appendInThisOrder`): the five go-back codes after it, in that order. _Was:_ `['UPD-APP-DAMAGED']`
    // and the title "… and P8's UPD-APP-DAMAGED, those last …".
    const P8 = ['UPD-APP-DAMAGED', 'UPD-GO-BACK-NOT-DRIVE-APP', 'UPD-GO-BACK-BLOCKED', 'UPD-GO-BACK-IO-ERROR', 'UPD-GO-BACK-TIMEOUT', 'UPD-GO-BACK-SYNCED']
    expect([...SUPPORT_REFERENCE_CODES].sort()).toEqual([...P4, ...P6, ...P7, ...OTHERS, ...OUTCOMES, ...P8].sort())
    expect(SUPPORT_REFERENCE_CODES.slice(-(OUTCOMES.length + P8.length))).toEqual([...OUTCOMES, ...P8])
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
/** A failure other than ENOENT, as a file-system call throws it. */
const eio = (): Error => Object.assign(new Error('EIO'), { code: 'EIO' })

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

  // T6.9b lens 2 m-5: an empty system version is a part that cannot be read, as an empty platform or architecture is
  // (record §5.9 `App version`, `System`: "one space apart; a part that cannot be read is `unknown`").
  it('an empty system version reads `unknown`, never an empty part between two spaces', async () => {
    expect(await blockOf(driveOf(scratchRoot()), 'none', { system: { platform: 'win32', osVersion: '', arch: 'x64' } })).toBe(expected({ ...BASE, System: 'win32 unknown x64' }))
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

  // T6.10a fix round 1 (review M1 (b); record §5.9's opening, V8's "The cost that stays", §11.3): the forms the redaction
  // leaves, recorded as costs that stay, under the same roots: a server and share after `:` or `>` or with no quote
  // before `//`, in a URL of a scheme other than `file:`, as `server:/export`, in a GVFS path, and a server named alone;
  // the account name inside a longer token; a volume name's words after its first when that first word is this
  // computer's account name (quoted or not: fix round 2, the next row; _Was:_ "the words of an unquoted volume name after
  // its first"). Each line is the review's (review/hostile.rvw.test.ts); its copied text is held byte for byte as measured.
  it('the costs that stay: a server or share in these forms, the account name inside a longer token, a volume name\u{2019}s later words are copied as measured', async () => {
    const root = scratchRoot()
    const planted: Array<[string, string]> = [
      [`r1-app win32 note src:${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note src:${B}${B}fileserver${B}projects${B}kit${B}x.txt`],
      [`r1-app win32 note copy>${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note copy>${B}${B}fileserver${B}projects${B}kit${B}x.txt`],
      ['r1-app win32 note //fileserver/projects/kit/x.txt', 'r1-app win32 note //fileserver/projects/kit/x.txt'],
      ['r1-app linux note smb://fileserver/projects/kit/x.txt', 'r1-app linux note smb://fileserver/projects/kit/x.txt'],
      ['r1-app linux note nfs://fileserver/export/projects/x.txt', 'r1-app linux note nfs://fileserver/export/projects/x.txt'],
      ['r1-app darwin note afp://fileserver/projects/x.txt', 'r1-app darwin note afp://fileserver/projects/x.txt'],
      ['r1-app linux note fileserver:/export/projects on /mnt/projects', 'r1-app linux note fileserver:/export/projects on /mnt/<volume>'],
      ['r1-app linux note /run/user/1000/gvfs/smb-share:server=fileserver,share=projects/x', 'r1-app linux note /run/user/1000/gvfs/smb-share:server=fileserver,share=projects/x'],
      [`r1-app win32 note host ${B}${B}fileserver`, `r1-app win32 note host ${B}${B}fileserver`],
      ['r1-app win32 note host=Zorbaq-PC and DESKTOP-Zorbaq', 'r1-app win32 note host=Zorbaq-PC and DESKTOP-Zorbaq'],
      ['r1-app win32 note Zorbaq.local zorbaq.old first.Zorbaq', 'r1-app win32 note Zorbaq.local zorbaq.old first.Zorbaq'],
      ['r1-app win32 note share Zorbaq_backup and old_Zorbaq', 'r1-app win32 note share Zorbaq_backup and old_Zorbaq'],
      ['r1-app win32 note Zorbaq1 2Zorbaq Zorbaqs', 'r1-app win32 note Zorbaq1 2Zorbaq Zorbaqs'],
      ['r1-app win32 note <Zorbaq> x<Zorbaq y>Zorbaq Zorbaq>', 'r1-app win32 note <Zorbaq> x<Zorbaq y><user> Zorbaq>'],
      ['r1-app darwin note /Volumes/Zorbaq Backup/x', 'r1-app darwin note /Volumes/<user> Backup/x']
    ]
    write(root, 'updates/update.log', appendedBytes(planted.map(([line]) => line)))
    const text = await blockOf(driveOf(root))
    expect(text).toBe(expected({ ...BASE, 'Update log (last 40 lines)': planted.map(([, copied]) => copied) }))
    expect(ascii(text)).toBe(true)
  })

  // T6.10a fix round 2 (the re-check of fix round 1, point 2 and its separate list; record §5.9's opening, V8's "Also
  // stay", §11.3): more forms the redaction leaves, under the same roots, each copied text held byte for byte as the
  // re-check measured it (its probes, on a byte-identical copy of log-redact.ts). (1) A name of several words: a word of
  // it that is this computer's account name reads `<user>` and the words after it stay, quoted or not (the unquoted
  // `/Volumes/<account> Backup/x` is the row above's last line); an unquoted volume name at the line's end, or before a
  // blank and more words, keeps its words after the first, while a separator after it or quotes around it hide it whole;
  // a volume name of more than five words keeps its words after the first (log-redact.ts's MORE_WORDS takes at most four
  // further words). (2) A share's words after its first stay, quoted or not; a `file:` URL's `%20` keeps the share whole.
  // (3) A network path right after a character log-redact.ts's UNC_START does not admit (it admits only the line's start,
  // white space, a quote, a backtick, `(`, `[`, `{`, `=`, `,`, `;`, `|` and a JSON escape) keeps its server and share.
  // (4) The forms the UTF-16 rule does not take (no zero byte stands between two bytes of 0x20-0x7E): a UTF-32 line, a
  // Cyrillic-only UTF-16LE line (its low bytes show), a UTF-16LE name each of whose letters stands beside 0xE9 (its
  // letters show), and a UTF-16LE line of one character as it stands after another such line's end (00, `Z`, 00, CR,
  // 00): each passes the three steps, each zero byte `?`.
  it.each<[string, Array<[string | Buffer, string]>]>([
    [
      '(1) a volume name or a profile\u{2019}s account segment of several words',
      [
        ['r1-app darwin note "/Volumes/Zorbaq Backup/x"', 'r1-app darwin note "/Volumes/<user> Backup/x"'],
        ['r1-app darwin note /Volumes/My Zorbaq Backup/x', 'r1-app darwin note /Volumes/<volume> <user> Backup/x'],
        [`r1-app win32 note C:${B}Users${B}Zorbaq Smith${B}x`, `r1-app win32 note C:${B}Users${B}<user> Smith${B}x`],
        [`r1-app win32 note "C:${B}Users${B}Zorbaq Smith${B}x"`, `r1-app win32 note "C:${B}Users${B}<user> Smith${B}x"`],
        ['r1-app darwin note /Volumes/My Backup', 'r1-app darwin note /Volumes/<volume> Backup'],
        ['r1-app darwin note /Volumes/My Backup is missing', 'r1-app darwin note /Volumes/<volume> Backup is missing'],
        ['r1-app darwin note /Volumes/My Backup/x', 'r1-app darwin note /Volumes/<volume>/x'],
        ['r1-app darwin note "/Volumes/My Backup"', 'r1-app darwin note "/Volumes/<volume>"'],
        ['r1-app darwin note /Volumes/My Backup Two Three Four Five Six/x', 'r1-app darwin note /Volumes/<volume> Backup Two Three Four Five Six/x']
      ]
    ],
    [
      '(2) a share name of several words',
      [
        [`r1-app win32 note src ${B}${B}fileserver${B}Projekte 2026${B}kit${B}x.txt`, `r1-app win32 note src ${B}${B}<server>${B}<share> 2026${B}kit${B}x.txt`],
        [`r1-app win32 note src "${B}${B}fileserver${B}Projekte 2026${B}kit${B}x.txt"`, `r1-app win32 note src "${B}${B}<server>${B}<share> 2026${B}kit${B}x.txt"`],
        ['r1-app win32 note file://fileserver/Projekte%202026/x.txt', 'r1-app win32 note file://<server>/<share>/x.txt']
      ]
    ],
    [
      '(3) a network path right after another character',
      [
        [`r1-app win32 note from:${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note from:${B}${B}fileserver${B}projects${B}kit${B}x.txt`],
        [`r1-app win32 note from>${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note from>${B}${B}fileserver${B}projects${B}kit${B}x.txt`],
        [`r1-app win32 note fromm${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note fromm${B}${B}fileserver${B}projects${B}kit${B}x.txt`],
        [`r1-app win32 note from7${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note from7${B}${B}fileserver${B}projects${B}kit${B}x.txt`],
        [`r1-app win32 note from-${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note from-${B}${B}fileserver${B}projects${B}kit${B}x.txt`],
        [`r1-app win32 note from.${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note from.${B}${B}fileserver${B}projects${B}kit${B}x.txt`],
        [`r1-app win32 note from ${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note from ${B}${B}<server>${B}<share>${B}kit${B}x.txt`],
        [`r1-app win32 note from=${B}${B}fileserver${B}projects${B}kit${B}x.txt`, `r1-app win32 note from=${B}${B}<server>${B}<share>${B}kit${B}x.txt`]
      ]
    ],
    [
      '(4) the forms the UTF-16 rule does not take',
      [
        [latin1([0x61, 0x00, 0x00, 0x00, 0x62, 0x00, 0x00, 0x00, 0x63, 0x00, 0x00, 0x00]), 'a???b???c???'],
        [Buffer.from('\u{0418}\u{0432}\u{0430}\u{043D}', 'utf16le'), '??2?0?=?'],
        [Buffer.from('\u{00E9}Z\u{00E9}o\u{00E9}r\u{00E9}b\u{00E9}a\u{00E9}q', 'utf16le'), '??Z???o???r???b???a???q?'],
        [latin1([0x00], 'Z', [0x00, 0x0d, 0x00]), '?Z???']
      ]
    ],
    // T6.9b lens 2 m-5 (record §5.9's opening and V8: "a volume name of more than five words keeps its words after the
    // first", `log-redact.ts`'s MORE_WORDS takes at most four further words): the two edges of that bound.
    [
      '(5) a volume name of exactly five words (hidden whole) and of exactly six (its words after the first stay)',
      [
        ['r1-app darwin note /Volumes/My Backup Two Three Four/x', 'r1-app darwin note /Volumes/<volume>/x'],
        ['r1-app darwin note /Volumes/My Backup Two Three Four Five/x', 'r1-app darwin note /Volumes/<volume> Backup Two Three Four Five/x']
      ]
    ]
  ])('the costs that stay: %s, copied as measured', async (_label, planted) => {
    const root = scratchRoot()
    write(root, 'updates/update.log', appendedBytes(planted.map(([line]) => line)))
    const text = await blockOf(driveOf(root))
    expect(text).toBe(expected({ ...BASE, 'Update log (last 40 lines)': planted.map(([, copied]) => copied) }))
    expect(ascii(text)).toBe(true)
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

  // T6.9b lens 2 m-5 (record §5.9 `Apps on the drive`: "at most the first 16 entries …, then `, +<n> more` (`<n>` the
  // entries left)"): exactly 16 leave none, so nothing follows them.
  it('`Apps on the drive`: exactly 16 entries are all shown, with no `, +0 more`', async () => {
    const sixteen = Array.from({ length: 16 }, (_, i) => app(`HilbertRaum-1.0.${i + 10}-portable.exe`, 'win32', `1.0.${i + 10}`))
    const listed = Array.from({ length: 16 }, (_, i) => `win32=1.0.${i + 10}`).join(', ')
    expect(await blockOf(driveOf(scratchRoot(), { apps: () => sixteen }))).toBe(expected({ ...BASE, 'Apps on the drive': listed }))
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

  // T6.9b lens 2 m-5 (record §5.9 `Update in progress`: "`launches` and `hand-offs` count `launch-1` to `launch-3` and
  // `finish-1` to `finish-3`"): the third of each counts, a fourth never does.
  it('`Update in progress`: launch-3 and finish-3 count, launch-4 does not', async () => {
    const root = scratchRoot()
    for (const name of ['launch-1', 'launch-2', 'launch-3', 'launch-4', 'finish-3']) write(root, `updates/applying/${name}`, '')
    write(root, 'updates/applying/handoff.txt', 'version 1.1.0\n')
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update in progress': 'yes version=1.1.0 launches=3 hand-offs=1 started=no' }))
  })

  // Review m1 (RB12, RB22; record §5.9 `Update in progress` V6): an lstat that fails other than with ENOENT. For
  // `applying/` itself the fail-safe `yes` stays (as `status`'s `inProgress`), with nothing under it read; for `started`
  // that part is `unknown`.
  it.each<[string, string, string]>([
    ['`applying/` itself', 'applying', 'yes version=unknown launches=unknown hand-offs=unknown started=unknown'],
    ['`started`', 'applying/started', 'yes version=1.1.0 launches=0 hand-offs=0 started=unknown']
  ])('`Update in progress`: an lstat of %s that fails EIO', async (_label, rel, value) => {
    const root = scratchRoot()
    write(root, 'updates/applying/handoff.txt', 'version 1.1.0\n')
    write(root, 'updates/applying/started', '')
    const at = join(root, 'updates', ...rel.split('/'))
    const failing = fsWith({ lstat: (path) => (path === at ? Promise.reject(eio()) : NODE_STAGING_FS.lstat(path)) })
    expect(await blockOf(driveOf(root, {}, failing))).toBe(expected({ ...BASE, 'Update in progress': value }))
  })

  // Review m1 (RB13, RB21; record §5.3's usable version, §5.9 V6): 1 to 64 characters, no `..`, no `.` at the end.
  it.each<[string, string, string]>([
    ['`..` inside', '1..2', 'unknown'],
    ['a `.` at its end', '1.2.', 'unknown'],
    ['64 characters', `1.${'a'.repeat(62)}`, `1.${'a'.repeat(62)}`],
    ['65 characters', `1.${'a'.repeat(63)}`, 'unknown']
  ])('`Update in progress`: a handoff.txt version with %s', async (_label, version, shown) => {
    const root = scratchRoot()
    write(root, 'updates/applying/handoff.txt', `version ${version}\n`)
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update in progress': `yes version=${shown} launches=0 hand-offs=0 started=no` }))
  })

  it.each<[string, Buffer | null, string]>([
    ['a valid first line', latin1('1.2.0 abc123\n'), '1.2.0'],
    ['a line G0 skips (a byte outside 0x20-0x7E), then a valid one', latin1([0xff], '\n1.2.0 abc123\n'), '1.2.0'],
    ['a first line with one field', latin1('1.2.0\n1.3.0 abc\n'), 'damaged'],
    ['a first line that is no version', latin1('junk here\n'), 'damaged'],
    ['an empty file', latin1(''), 'damaged'],
    ['a file over 65,536 bytes: its first bytes are read', latin1(`1.2.0 abc123\n${'x'.repeat(70_000)}\n`), '1.2.0'],
    ['no file', null, 'none'],
    // Review m1 (RB9, RB10, RB20; record §5.9 `Unconfirmed`, §5.1): G0's length rule, and the version and token bounds.
    ['a line of 1,025 bytes after the trimming (G0 skips it), then a valid one', latin1(`  1.3.0 abc123 ${'x'.repeat(1012)}  \n1.2.0 abc123\n`), '1.2.0'],
    ['a line of exactly 1,024 bytes decides', latin1(`1.3.0 abc123 ${'x'.repeat(1011)}\n1.2.0 abc123\n`), '1.3.0'],
    // T6.10a fix round 2 (the re-check's separate list): the length is taken after G0's trimming, not before it.
    ['a line of 1,029 bytes before G0\u{2019}s trimming (its LF apart) and 1,024 after it (outer blanks and TABs, a CR) decides', latin1(` \t1.3.0 abc123 ${'x'.repeat(1011)}\t \r\n1.2.0 abc123\n`), '1.3.0'],
    ['a version of 64 bytes', latin1(`1.2.0-${'a'.repeat(58)} abc123\n`), `1.2.0-${'a'.repeat(58)}`],
    ['a version of 65 bytes', latin1(`1.2.0-${'a'.repeat(59)} abc123\n`), 'damaged'],
    ['a token of 64 bytes', latin1(`1.2.0 ${'t'.repeat(64)}\n`), '1.2.0'],
    ['a token of 65 bytes', latin1(`1.2.0 ${'t'.repeat(65)}\n`), 'damaged']
  ])('`Unconfirmed`: %s', async (_label, bytes, value) => {
    const root = scratchRoot()
    if (bytes !== null) write(root, 'updates/unconfirmed.txt', bytes)
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, Unconfirmed: value }))
  })

  // Review m1 (RC2): "no file, or a read that fails (G0: absent for that read) → `none`".
  it('`Unconfirmed`: a file whose open fails (EIO) is `none`, as G0 counts a read that fails', async () => {
    const root = scratchRoot()
    write(root, 'updates/unconfirmed.txt', '1.2.0 abc123\n')
    const failing = fsWith({ open: (path, flags) => (basename(path) === 'unconfirmed.txt' ? Promise.reject(eio()) : NODE_STAGING_FS.open(path, flags)) })
    expect(await blockOf(driveOf(root, {}, failing))).toBe(expected({ ...BASE, Unconfirmed: 'none' }))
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
    ],
    // T6.9b lens 2 m-5 (record §5.9 CF-40: "the newest line whose first field is `r1-app` and whose third is `startup`";
    // a `long` line, over 1,024 bytes, "is never that line").
    ['two whole startup lines both pushed out by 40 lines: the newest is taken', [startup('0.1.65'), startup('0.1.66'), ...unlocks(40)], [startup('0.1.66'), ...unlocks(40)]],
    [
      '`startup` in a field other than the third, after a whole startup line: the whole one is taken',
      [startup('0.1.65'), `r1-app win32 noted startup version=0.1.66${T}`, `r1-app startup win32 version=0.1.66${T}`, ...unlocks(40)],
      [startup('0.1.65'), ...unlocks(40)]
    ],
    [
      'a line over 1,024 bytes that begins `r1-app win32 startup`, after a whole one: the whole one is taken',
      [startup('0.1.65'), `r1-app win32 startup version=0.1.66 pad=${'x'.repeat(1_000)}${T}`, ...unlocks(40)],
      [startup('0.1.65'), ...unlocks(40)]
    ]
  ])('`Update log`: %s', async (_label, written, shown) => {
    const root = scratchRoot()
    write(root, 'updates/update.log', appendedBytes(written))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update log (last 40 lines)': shown }))
  })

  // T6.9b lens 2 m-1 (record §5.9 V7): the copied text is made for the lines the field shows only (the last 40 and
  // CF-40's line); the window's other lines decide which lines those are and nothing else. A window (about 43,000 bytes,
  // so no line of it is cut away) of 602 lines more than the 41 shown, among them lines the redaction changes and one
  // longer than 1,024 bytes, gives the block of a log that holds the shown lines alone, and each shown line as the
  // record's rules copy it.
  it('`Update log`: a window of many more lines than shown gives the block of a log of the shown lines alone', async () => {
    const hidden = Array.from({ length: 600 }, (_, i) =>
      i % 2 === 0 ? `r1-app win32 noted p=C:${B}Users${B}Zorbaq${B}Documents${B}a${i}.txt${T}` : `r1-app win32 unlock n=${i}${T}`
    )
    const tail = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? `r1-app win32 noted by Zorbaq n=${i}${T}` : `r1-app win32 unlock n=${i}${T}`))
    const copiedTail = tail.map((line) => line.replace('by Zorbaq', 'by <user>'))
    const many = scratchRoot()
    write(many, 'updates/update.log', appendedBytes([startup('0.1.65'), startup('0.1.66'), `r1-app win32 noted pad=${'x'.repeat(1_100)}${T}`, ...hidden, ...tail]))
    const alone = scratchRoot()
    write(alone, 'updates/update.log', appendedBytes([startup('0.1.66'), ...tail]))
    const block = await blockOf(driveOf(many))
    expect(block).toBe(expected({ ...BASE, 'Update log (last 40 lines)': [startup('0.1.66'), ...copiedTail] }))
    expect(block).toBe(await blockOf(driveOf(alone)))
  })

  // T6.10a fix round 1 (review M1 (a); record §5.9 `Update log (last 40 lines)`, V8): a line in which a zero byte stands
  // directly between two bytes of 0x20-0x7E (UTF-16, as Windows PowerShell 5.1's `>>` appends a line) is shown as a line
  // over 1,024 bytes is: its placeholder with its length after G0's trimming, none of its bytes, never passed through the
  // redaction (under the account name `bytes`, a word of the placeholder, it stays as it is), one of the 40, and never
  // CF-40's `startup` line (the newest whole one is pulled up instead).
  it('`Update log`: a UTF-16 line (a zero byte directly between two printable bytes) is its placeholder only: none of its bytes, no redaction, one of the 40, never CF-40\u{2019}s line', async () => {
    const root = scratchRoot()
    const utf16 = (line: string): Buffer => Buffer.from(line, 'utf16le')
    // 73 characters (146 bytes) and the review's line, 35 characters (70 bytes).
    const newer = utf16(startup('0.1.66'))
    const note = utf16(`r1-app win32 note C:${B}Users${B}Zorbaq${B}x`)
    write(root, 'updates/update.log', appendedBytes([startup('0.1.65'), ...unlocks(38), newer, note]))
    const text = await blockOf(driveOf(root), 'none', { roots: { ...ROOTS, account: ['Zorbaq', 'bytes'] } })
    expect(text).toBe(
      expected({
        ...BASE,
        'Update log (last 40 lines)': [startup('0.1.65'), ...unlocks(38), '[line of 146 bytes not shown]', '[line of 70 bytes not shown]']
      })
    )
  })

  // The rule's edges (same record rows): a zero byte with no printable byte on one side leaves the line to the three
  // passes, each zero byte one `?`.
  it.each<[string, Buffer, string]>([
    ['zero bytes only at its end (golden a9\u{2019}s form)', latin1('r1-app win32 startup version=0.1.6', [0x00, 0x00, 0x00]), 'r1-app win32 startup version=0.1.6???'],
    ['a zero byte between a byte outside ASCII and a printable one', latin1('r1-app win32 note J', [0xf6, 0x00], 'rg Zorbaq'), 'r1-app win32 note J??rg <user>'],
    ['a zero byte between a printable one and a byte outside ASCII', latin1('r1-app win32 note Zorbaq x', [0x00, 0xe9]), 'r1-app win32 note <user> x??']
  ])('`Update log`: a line with %s is no UTF-16 line: it passes the three steps', async (_label, bytes, copied) => {
    const root = scratchRoot()
    write(root, 'updates/update.log', appendedBytes([bytes]))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update log (last 40 lines)': [copied] }))
  })

  // T6.10a fix round 2 (the re-check's separate list; same record rows): the bytes Windows PowerShell 5.1's `>>` writes:
  // UTF-16LE text, each line ending 0D 00 0A 00, so every line after the first starts with a zero byte; a file `>>` makes
  // begins with FF FE, a file it appends to (the app's) gets none. And a UTF-16BE text. Each text line is its placeholder
  // with its length after G0's trimming (it ends in 00, so no CR is trimmed); the one byte 00 a UTF-16LE append leaves
  // after its last LF is a line of its own, `?`, one of the 40 (below, the oldest unlock line drops out for it); a
  // UTF-16BE text ends with its LF and leaves none. The text lines are the re-check's (its UTF-16 probe), without its
  // one-character line (the costs row's (4)).
  const appendedText = [`r1-app win32 note C:${B}Users${B}Zorbaq${B}x`, 'Zorbaq', 'ab'].map((line) => `${line}\r\n`).join('')
  const utf16le = Buffer.from(appendedText, 'utf16le')
  const utf16be = Buffer.from(appendedText, 'utf16le').swap16()
  it.each<[string, Buffer, string[]]>([
    [
      'UTF-16LE appended to the app\u{2019}s lines, no byte-order mark',
      Buffer.concat([appendedBytes(unlocks(37)), utf16le]),
      [...unlocks(37).slice(1), '[line of 72 bytes not shown]', '[line of 15 bytes not shown]', '[line of 7 bytes not shown]', '?']
    ],
    [
      'a file `>>` made (FF FE first), then the app\u{2019}s lines',
      Buffer.concat([latin1([0xff, 0xfe]), utf16le, appendedBytes(unlocks(36))]),
      ['[line of 74 bytes not shown]', '[line of 15 bytes not shown]', '[line of 7 bytes not shown]', '?', ...unlocks(36)]
    ],
    [
      'UTF-16BE appended to the app\u{2019}s lines',
      Buffer.concat([appendedBytes(unlocks(37)), utf16be]),
      [...unlocks(37), '[line of 73 bytes not shown]', '[line of 15 bytes not shown]', '[line of 7 bytes not shown]']
    ]
  ])('`Update log`: a `>>` append\u{2019}s bytes, %s: each text line is its placeholder with its length; a stray byte 00 after the last LF is one line `?`', async (_label, bytes, shown) => {
    const root = scratchRoot()
    write(root, 'updates/update.log', bytes)
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update log (last 40 lines)': shown }))
  })

  // Review m1 (RB4, RB5; record §5.9 `Update log`, G0): the window is the file's last 65,536 bytes, and its first line,
  // partial in a longer file, is dropped (with 39 lines after it, a kept partial line would be one of the 40).
  it('`Update log`: a file longer than 65,536 bytes: its last 65,536 are read and the first, partial line in them dropped', async () => {
    const root = scratchRoot()
    write(root, 'updates/update.log', appendedBytes([`r1-app win32 noted pad=${'x'.repeat(70_000)}`, ...unlocks(39)]))
    expect(await blockOf(driveOf(root))).toBe(expected({ ...BASE, 'Update log (last 40 lines)': unlocks(39) }))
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

  // Review m1 (RB24; record §5.9 `Free space`: "as a decimal integer", else `unknown`): a product that is no whole number
  // of 0 or more is no free space that was read.
  it.each<[number, string]>([
    [-1, 'unknown'],
    [0.1, 'unknown'],
    [Number.NaN, 'unknown'],
    [0, '0 bytes']
  ])('`Free space`: bavail %s (bsize 4,096) reads %s', async (bavail, value) => {
    expect(await blockOf(driveOf(scratchRoot(), {}, fsWith({ statfs: async () => ({ bsize: 4096, bavail }) })))).toBe(expected({ ...BASE, 'Free space': value }))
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
  /** An envelope signed by the test key over a release payload of `version` whose `files` are as given. */
  function signedEnvelope(version: string, files: unknown[]): Buffer {
    const payload = Buffer.from(JSON.stringify({ format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', files }), 'utf8')
    const sig = sign(null, dssePae(RELEASE_PAYLOAD_TYPE, payload), signer.privateKey).toString('base64')
    return Buffer.from(JSON.stringify({ payloadType: RELEASE_PAYLOAD_TYPE, payload: payload.toString('base64'), signatures: [{ keyid: signer.id, sig }] }), 'utf8')
  }
  function envelope(version: string, listed: Array<[string, Buffer]>): Buffer {
    return signedEnvelope(version, listed.map(([installAs, bytes], i) => ({ name: `member-${i}.txt`, size: bytes.length, sha256: sha(bytes), install_as: installAs })))
  }
  const content = (name: string): Buffer => Buffer.from(`the start file ${name}\n`, 'latin1')
  /** The line when only the first start file is listed, with its state. */
  const firstOnly = (state: string): string => `${START[0]}=${state}, ${START[1]}=not listed, ${START[2]}=not listed, ${START[3]}=not listed`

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

  // T6.10a fix round 1 (review M2; record §5.9 `Start files`): "a regular file's size is compared first, and it is hashed
  // only when its size equals the entry's: `same` when its SHA-256 matches too".
  it('a start file of its entry\u{2019}s exact size with one byte changed is `different`', async () => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', envelope('1.1.0', [[START[0]!, content('a')]]))
    write(root, START[0]!, content('b'))
    expect(content('b').length).toBe(content('a').length)
    expect(await blockOf(driveOf(root, { keys: KEYS }))).toBe(expected({ ...BASE, 'Start files': firstOnly('different') }))
  })

  it('a start file of another size is opened and never read: `different` with no read call on its handle', async () => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', envelope('1.1.0', [[START[0]!, content('a')]]))
    write(root, START[0]!, Buffer.from('the start file a, one line longer\n', 'latin1'))
    const handles = { opened: 0, reads: 0 }
    const counting = fsWith({
      open: async (path, flags) => {
        const handle = await NODE_STAGING_FS.open(path, flags)
        if (basename(path) !== START[0]) return handle
        handles.opened++
        return { ...handle, read: (...read: Parameters<typeof handle.read>) => (handles.reads++, handle.read(...read)) }
      }
    })
    expect(await blockOf(driveOf(root, { keys: KEYS }, counting))).toBe(expected({ ...BASE, 'Start files': firstOnly('different') }))
    expect(handles).toEqual({ opened: 1, reads: 0 })
  })

  // Review m1 (RB3, RB7, RB16, RB17): the record values of `Start files` no row held.
  it('a start file whose open fails (EIO) makes the whole line `not checked` (as built, T6.10a)', async () => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', envelope('1.1.0', [[START[0]!, content('a')], [START[1]!, content('b')]]))
    write(root, START[0]!, content('a'))
    write(root, START[1]!, content('b'))
    const failing = fsWith({ open: (path, flags) => (basename(path) === START[1] ? Promise.reject(eio()) : NODE_STAGING_FS.open(path, flags)) })
    expect(await blockOf(driveOf(root, { keys: KEYS }, failing))).toBe(expected(BASE))
  })

  it('of two entries with one install_as, the first in files[]\u{2019}s order decides', async () => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', envelope('1.1.0', [[START[0]!, content('a')], [START[0]!, content('z')]]))
    write(root, START[0]!, content('a'))
    expect(await blockOf(driveOf(root, { keys: KEYS }))).toBe(expected({ ...BASE, 'Start files': firstOnly('same') }))
  })

  // CF-90 (Δ-123; the update walk's S-4, owner 2026-12-13; record §5.9 `Start files`, §2.4 `install_as`): a start file is
  // found by its entry's root name, its `install_as` when that is a string, else its `name`. make-payload gives
  // `start-hilbertraum.sh`, whose root name is itself a member name, no `install_as`; `envelope()` above gives every
  // start file one, so no row above saw that shape.
  it('an entry with no install_as whose name is the root name (start-hilbertraum.sh, as make-payload writes it) is that file\u{2019}s entry: same, then different, then missing (CF-90)', async () => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', signedEnvelope('1.1.0', [{ name: START[2], size: content('c').length, sha256: sha(content('c')) }]))
    const shOnly = (state: string): string => `${START[0]}=not listed, ${START[1]}=not listed, ${START[2]}=${state}, ${START[3]}=not listed`
    const drive = driveOf(root, { keys: KEYS })
    write(root, START[2]!, content('c'))
    expect(await blockOf(drive)).toBe(expected({ ...BASE, 'Start files': shOnly('same') }))
    write(root, START[2]!, content('d'))
    expect(await blockOf(drive)).toBe(expected({ ...BASE, 'Start files': shOnly('different') }))
    rmSync(join(root, START[2]!))
    expect(await blockOf(drive)).toBe(expected({ ...BASE, 'Start files': shOnly('missing') }))
  })

  it.each<[string, unknown[], string]>([
    [
      'an entry named start-hilbertraum.sh whose install_as is another root name is that name\u{2019}s entry, never the .sh\u{2019}s: the .sh stays `not listed`',
      [{ name: 'start-hilbertraum.sh', size: 1, sha256: '0'.repeat(64), install_as: 'Start HilbertRaum.command' }],
      'Start HilbertRaum.cmd=not listed, Start HilbertRaum.command=different, start-hilbertraum.sh=not listed, READ ME FIRST.txt=not listed'
    ],
    [
      'of an install_as entry and a name entry with one root name, the first in files[]\u{2019}s order decides (the install_as one first)',
      [
        { name: 'member-0.txt', size: content('c').length, sha256: sha(content('c')), install_as: 'start-hilbertraum.sh' },
        { name: 'start-hilbertraum.sh', size: content('z').length, sha256: sha(content('z')) }
      ],
      'Start HilbertRaum.cmd=not listed, Start HilbertRaum.command=not listed, start-hilbertraum.sh=same, READ ME FIRST.txt=not listed'
    ],
    [
      'of an install_as entry and a name entry with one root name, the first in files[]\u{2019}s order decides (the name one first)',
      [
        { name: 'start-hilbertraum.sh', size: content('c').length, sha256: sha(content('c')) },
        { name: 'member-1.txt', size: content('z').length, sha256: sha(content('z')), install_as: 'start-hilbertraum.sh' }
      ],
      'Start HilbertRaum.cmd=not listed, Start HilbertRaum.command=not listed, start-hilbertraum.sh=same, READ ME FIRST.txt=not listed'
    ]
  ])('%s (CF-90)', async (_label, files, line) => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', signedEnvelope('1.1.0', files))
    // Every start file stands at the root, so a wrong match gives `same` or `different`, never `not listed`.
    for (const name of START) write(root, name, content('c'))
    expect(await blockOf(driveOf(root, { keys: KEYS }))).toBe(expected({ ...BASE, 'Start files': line }))
  })

  it('a verified envelope whose files[] do not read (an entry\u{2019}s size below 0): the whole line `not checked`', async () => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', signedEnvelope('1.1.0', [{ name: 'member-0.txt', size: -1, sha256: sha(content('a')), install_as: START[0] }]))
    write(root, START[0]!, content('a'))
    const drive = driveOf(root, { keys: KEYS })
    expect(await blockOf(drive)).toBe(expected(BASE))
    expect([...drive.envelopes.values()], 'it verified: its version is kept, its files are not').toEqual([{ version: '1.1.0', files: null }])
  })

  it('an applied/ whose real-folder test proves nothing (its lstat fails EIO): the whole line `not checked`, the envelope never opened', async () => {
    const root = scratchRoot()
    write(root, 'updates/applied/1.1.0.dsse.json', envelope('1.1.0', [[START[0]!, content('a')]]))
    write(root, START[0]!, content('a'))
    expect(await blockOf(driveOf(root, { keys: KEYS }))).toBe(expected({ ...BASE, 'Start files': firstOnly('same') }))
    const applied = join(root, 'updates', 'applied')
    const opened: string[] = []
    const failing = fsWith({
      lstat: (path) => (path === applied ? Promise.reject(eio()) : NODE_STAGING_FS.lstat(path)),
      open: async (path, flags) => (opened.push(basename(path)), NODE_STAGING_FS.open(path, flags))
    })
    expect(await blockOf(driveOf(root, { keys: KEYS }, failing))).toBe(expected(BASE))
    expect(opened).not.toContain('1.1.0.dsse.json')
  })
})
