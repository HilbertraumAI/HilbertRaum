import { describe, expect, it } from 'vitest'
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { checkPayload } from '../../src/main/services/updates/payload'
import { parseKeySet, verifyEnvelope } from '../../src/main/services/updates/envelope'
import { parseSemver } from '../../src/main/services/updates/version'
import { tempRoot } from '../helpers/db-fixtures'
import { until } from '../helpers/hang-budget'
import { DESKTOP_ROOT, filesUnder, REPO_ROOT } from '../helpers/repo-files'
import { makeBundleSigners } from '../helpers/update-bundles'
import {
  AV_EXCEPTION_VARIABLE,
  avException,
  copyForWsl,
  FAT_PROBE_SHA256,
  fatProbe,
  fetchEngineArchives,
  GuardRefusal,
  KIT_VARIABLE,
  kitPlace,
  kitRequested,
  nsFolders,
  nsOf,
  orphanTmps,
  MULTI_KEY_FILE,
  OTHER_APP_NAME,
  P11B_FOLDER,
  parseNortonLog,
  pullParent,
  readMultiKey,
  realTemp,
  scriptChecked,
  securityRead,
  setNetwork,
  STICK_VARIABLE,
  stickParent,
  stillRunning,
  stoppedRows,
  SYSTEM_FLOORS,
  timingParent,
  treeDifferences,
  treeDigest,
  ufMembers,
  UNTIL_VARIABLE,
  updateFileBytes,
  VAP,
  VAP_YAML_SHA256,
  VB,
  writeMultiKey,
  wslKillArgv,
  wslSweepArgv,
  wslSweepCounts,
  wslPath,
  wslStartArgv,
  yamlProblems,
  type PageEval,
  type RowResult,
  type WinProc
} from '../helpers/update-walk'
import { driverRefusal, gtkBookmarksFile, imageArgv, imagePlace, mountTypeAt, type BashOs, type ImagePlace } from '../helpers/update-walk-bash'

// App-update P11a T11.R part 3 (the exit code review and the blast-radius sheet; tests/manual/update-walk.test.ts) and
// T8.3, three guards of the walk that runs only on the owner's box in a heavy slot, so these rows are their only proof in `npm test`.
// - stoppedRows (review M1): a row cut short by a StopAfter is recorded `stopped`, never a pass (F7), and vitest counts it
//   green. Since P11a more than the operator's own cut (HILBERTRAUM_UPDATE_WALK_UNTIL) ends a row so: an owner step not
//   done within its bound, a pull beep missed in every try, a declined admin prompt, a limit. No row check reads parts 4
//   to 7 on CI, so a part's end must fail on a stopped row unless the debugging cut is set.
// - scriptChecked (blast-radius Q7): the walk writes two kinds of script and starts them, the owner's window (with
//   `-ExecutionPolicy Bypass`) and R7-W's DiskPart scripts (elevated). Each is read back right before its start and must
//   be the walk's own text; a changed or missing file is refused and never started.
// - stickParent (app-update T8.3 step 2): part 3's stick folder. Each brief grants the stick one folder (T7.7b's
//   `<letter>:\HR-P7\T7.7b`, T8.3's `<letter>:\HR-P8\T8.3`, T7.5b's `<letter>:\HR-P8\T7.5b`); the walk makes its run
//   folders there and removes them, so anything else, and C:, D: or F:, is refused before a root is made.
// App-update P11b T11.6 (design.md §2 to §3 as ruled; rulings-design-1/-3, T6-O1, T6-O2 = W3, T6-O4 = MS-C; owner C39,
// C41), the walk's new means, which run only on the owner's box, in WSL or on a runner, so these rows are their only proof
// in `npm test`:
// - the walk folder `HR-P11b\T11.6` in the three folder lists (T6-O1), and nowhere the lists refuse;
// - MS-C: only the public half of part 0's throw-away key is written (`multi-key.pub`), the bash part 0 reads only one
//   public key from it (round 4), and the extra-key path (a build copy keyed with more than the release's keys) exists
//   only in walk-build.mjs, which no release build runs;
// - U-F: the other systems' apps in their groups and each system's floor, read by release 1's trust core on each system;
// - the network switch, set and read back; the engine archives fetched only from github.com/ggml-org's release of the
//   pin, each checked against the pinning yaml (C39, C41);
// - W3: a WSL start only of a copy on C:, compared with its root, ended by its own process group;
// - part 0's check that vAp bundles b9849's yaml and every other build the commit's.
// T11.6 round 4b-1 (rulings 3 K-O6): the owner's Norton exception as each PF, TC-E and TB-E row records it, from
// HILBERTRAUM_UPDATE_WALK_AV_EXCEPTION; a value the owner did not mean is refused at G0, never recorded as one.
// T11.6 after round 5 (K-O6): the walk's read of Norton's own detection log (`securityRead`). Norton writes nothing into
// Windows' Application log, so the count of it alone said 0 through five alerts on 2026-12-21. A detection counts as an
// event and a scan does not, and a log that was not read says so, never a bare 0.
// T11.6 round 4b-2 (T11.0b draft §4, part 7's owner rows): FL-U and VF start the kit's fat-lock-probe.cmd only as the
// kit's MANIFEST lists it (`fatProbe`), and a-r1-6's read after a pull lists each `X.tmp` whose `X` is gone (`orphanTmps`).
// T11.6 round 4b-3 (T11.0b draft §4 cut B; rulings 3 K-O1): the exFAT image of the macOS and Linux jobs' image rows
// (update-walk-bash.ts). It is made, mounted and removed only on a GitHub-hosted runner and only in the run's own images
// folder under RUNNER_TEMP, so a person's Mac or Linux computer (the visits) is refused by name (`imagePlace`); its
// commands touch only that place, a Linux mount never through a FUSE helper (`imageArgv`); and the driver read sends
// every image row back to the visit unless the mount is the kernel's own exfat, never FUSE's fuseblk (`driverRefusal`).
// T11.6 walk/p11b-6: the Linux many-file pick reaches its folder by GTK's bookmark 1, which the walk writes into GTK's
// bookmarks file; that file is written only on a GitHub-hosted Linux runner, never on a person's computer
// (`gtkBookmarksFile`).
// T11.6 fix 6: a quit counts a process of the app's tree only under its id and its creation time (`stillRunning`), so
// an id another process took since (round 5's conhost.exe) is never killed, nor refused as the app's.
// P11b T11.0b (the visit kit, A2): HILBERTRAUM_UPDATE_WALK_KIT keeps two roots for the travel stick, on part 8 only and
// only as `1` (`kitRequested`), only in the stick's walk run folder (`kitPlace`: never the run folder on C:, which the
// final teardown removes), each recorded by a tree digest that the kit's travel-stick.ps1 computes the same way
// (`treeDigest`; the script's own check, kit/checks/travel-stick-check.txt, digests this file's tree to the same value).

const rows = (entries: Array<[string, RowResult['result']]>): ReadonlyMap<string, RowResult['result']> => new Map(entries)

describe('stoppedRows: a part ends red on a stopped row unless the debugging cut is set (T11.R M1)', () => {
  it('names every stopped row of the part, in the order they ran, when UNTIL is unset', () => {
    const ran = rows([
      ['G0', 'passed'],
      ['KD', 'stopped'],
      ['KF', 'passed'],
      ['UNC', 'stopped']
    ])
    expect(stoppedRows('4', ran, undefined)).toBe(`part 4: 2 rows ended stopped, which is never a pass, with ${UNTIL_VARIABLE} unset: KD, UNC`)
  })

  it('reads an empty UNTIL as unset (a stop then came from a bound, never from the cut)', () => {
    expect(stoppedRows('7', rows([['Q14', 'stopped']]), '')).toBe(`part 7: 1 row ended stopped, which is never a pass, with ${UNTIL_VARIABLE} unset: Q14`)
  })

  it.each<[string, ReadonlyMap<string, RowResult['result']>, string | undefined]>([
    ['every row passed', rows([['G0', 'passed'], ['RM-1e', 'passed']]), undefined],
    ['a failed row (vitest is red on it already) and no stop', rows([['G0', 'passed'], ['R2', 'failed']]), undefined],
    ['no row ran (a filter that selected none)', rows([]), undefined],
    ['a stopped row with the debugging cut set', rows([['G0', 'passed'], ['KA', 'stopped']]), 'KA:2']
  ])('lets the part end green on %s', (_, ran, until) => {
    expect(stoppedRows('4', ran, until)).toBeNull()
  })
})

describe('scriptChecked: a walk script runs only as the walk wrote it (T11.R blast-radius Q7)', () => {
  const TEXT = 'select vdisk file="C:\\run\\r7w\\r7w.vhdx"\r\ndetach vdisk\r\n'

  function script(text: string | null): string {
    const path = join(tempRoot('walk-guards'), 'diskpart-4.txt')
    if (text !== null) writeFileSync(path, text)
    return path
  }

  it('answers the path of a file that holds the walk\u{2019}s own text', () => {
    const path = script(TEXT)
    expect(scriptChecked(path, TEXT)).toBe(path)
    expect(readFileSync(path, 'utf8'), 'read only').toBe(TEXT)
  })

  it.each<[string, string | null]>([
    ['one character changed', TEXT.replace('detach', 'delete')],
    ['a line added', `${TEXT}clean\r\n`],
    ['the line ends rewritten (CRLF to LF)', TEXT.replace(/\r\n/g, '\n')],
    ['an empty file', ''],
    ['a file that is gone', null]
  ])('refuses %s, so it is never started', (_, text) => {
    const path = script(text)
    expect(() => scriptChecked(path, TEXT)).toThrow(GuardRefusal)
  })
})

describe('avException: the owner\u{2019}s Norton exception as the rows record it (P11b T11.6 round 4b-1, K-O6)', () => {
  const withAv = <T>(value: string | undefined, f: () => T): T => {
    const saved = process.env[AV_EXCEPTION_VARIABLE]
    if (value === undefined) delete process.env[AV_EXCEPTION_VARIABLE]
    else process.env[AV_EXCEPTION_VARIABLE] = value
    try {
      return f()
    } finally {
      if (saved === undefined) delete process.env[AV_EXCEPTION_VARIABLE]
      else process.env[AV_EXCEPTION_VARIABLE] = saved
    }
  }

  it.each<[string | undefined, string]>([
    ['in', 'in'],
    ['out', 'out'],
    [undefined, 'not stated'],
    ['', 'not stated']
  ])('reads %s as %s', (value, read) => {
    expect(withAv(value, avException)).toBe(read)
  })

  it.each(['yes', 'IN', 'in ', 'off'])('refuses %j: no row records a value the owner did not state', (value) => {
    expect(() => withAv(value, avException)).toThrow(GuardRefusal)
  })
})

describe('securityRead: Norton\u{2019}s own detection log beside Windows\u{2019} Application log (P11b T11.6, K-O6)', () => {
  // Lines as Norton 360 writes them (its log of 2026-12), with made-up ids, paths and process numbers.
  const line = (time: string, module: string, said: string): string => `[2026-12-21 ${time}] [info   ] [${module.padEnd(11)}] [12345: 4508] [A1B2C3: 143] ${said}`
  const ALERT = `idpDetection_${'2b'.repeat(32)}`
  const SCAN_WINDOW = '278900000135200'
  // An alert's window often has an earlier detection's id in the real log, so it differs from its request's here.
  const request = (time: string, how = 'show and wait for user choice', type = 'idpMultiDetection'): string =>
    line(time, 'det_logic', `Detection request | ${how} | Id: idpDetection_${'1a'.repeat(32)}, Type: ${type}, wnd: {"type":"multi","window_id":"idp_multi_detection"}`)
  const shown = (time: string, id: string): string => line(time, 'det_window', `dd_window_displayed: ${id}`)
  const closed = (time: string, id: string): string => line(time, 'det_window', `dd_window_closed: ${id} reason: 1`)
  const scan = (time: string, path: string): string => line(time, 'cli_logic', `snx scan started '1234567890', '${path}'`)
  const restart = (time: string): string => line(time, 'manager', "initialize | Initializing detection manager with product id 'av'")
  const log = (...lines: string[]): string => `\u{FEFF}${lines.map((l) => `${l}\r\n`).join('')}`
  const at = (time: string): number => Date.parse(`2026-12-21T${time}Z`)
  const WINDOWS = 'products: Norton 360 0x061000; Norton-family Application-log events since: 0'

  /** `securityRead` over a ProgramData folder of its own with `files` in Norton's log folder (null: a folder of that
   *  name); `windows` is what the PowerShell server answers (an Error: it fails). */
  async function read(files: Record<string, string | null>, since: number, windows: string | Error = WINDOWS): Promise<{ state: string; events: number }> {
    const data = tempRoot('walk-guards')
    const dir = join(data, 'Norton', 'Antivirus', 'log')
    mkdirSync(dir, { recursive: true })
    for (const [name, text] of Object.entries(files)) {
      if (text === null) mkdirSync(join(dir, name))
      else writeFileSync(join(dir, name), text)
    }
    const set = { ProgramData: data, USERPROFILE: 'C:\\Users\\someone' }
    const saved = Object.keys(set).map((name) => [name, process.env[name]] as const)
    Object.assign(process.env, set)
    try {
      return await securityRead({ run: () => (windows instanceof Error ? Promise.reject(windows) : Promise.resolve(windows)) }, since)
    } finally {
      for (const [name, value] of saved) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
    }
  }

  it('reads the detections and scans from the moment on, their times as UTC; a detection already being shown is not counted again', () => {
    const text = log(
      restart('00:15:54.039'),
      request('17:33:28.438'),
      request('17:33:28.439'),
      line('17:33:28.439', 'det_logic', 'Detection request | Same detection is already being shown'),
      line('17:36:20.389', 'det_logic', 'Detection resolved | User choice: allow, additional data: null'),
      scan('17:17:44.625', 'C:\\run\\before\\HilbertRaum.exe'),
      scan('17:37:00.000', 'E:\\HR \u{C4} & (1)\\HilbertRaum.exe'),
      request('17:40:00.000', 'show and continue', 'virusMultiDetection')
    )
    expect(parseNortonLog(text, Date.UTC(2026, 11, 21, 17, 33, 28, 439))).toEqual({
      begins: Date.UTC(2026, 11, 21, 0, 15, 54, 39),
      detections: [
        { at: at('17:33:28.439'), type: 'idpMultiDetection', how: 'show and wait for user choice' },
        { at: at('17:40:00.000'), type: 'virusMultiDetection', how: 'show and continue' }
      ],
      scans: [{ at: at('17:37:00.000'), path: 'E:\\HR \u{C4} & (1)\\HilbertRaum.exe' }],
      openAlerts: []
    })
  })

  it.each<[string, string[], string | null]>([
    ['an alert shown and never closed, though it was shown before the moment', [shown('17:33:29.395', ALERT)], '17:33:29.395'],
    ['an alert shown again after its close', [shown('17:33:29.395', ALERT), closed('17:36:21.409', ALERT), shown('17:43:49.931', ALERT)], '17:43:49.931'],
    ['no alert that was closed', [shown('17:33:29.395', ALERT), closed('17:36:21.409', ALERT)], null],
    ['no scan\u{2019}s own window (its id a plain number)', [shown('17:17:45.647', SCAN_WINDOW)], null],
    ['no alert from before Norton started anew', [shown('17:33:29.395', ALERT), restart('18:00:00.000')], null]
  ])('names as still open %s', (_, lines, since) => {
    expect(parseNortonLog(log(...lines), at('23:00:00.000'))?.openAlerts).toEqual(since === null ? [] : [{ at: at(since), kind: 'idpDetection' }])
  })

  it('counts a detection as an event, beside the Application log\u{2019}s own count, and names its time, its type and the open alert', async () => {
    const files = { 'detections.log': log(restart('00:15:54.039'), request('17:33:28.439'), shown('17:33:29.395', ALERT)) }
    const windows = 'products: Norton 360 0x061000; Norton-family Application-log events since: 2 (Norton 360, 1 x2)'
    const seen = await read(files, at('17:30:00.000'), windows)
    expect(seen.events).toBe(3)
    expect(seen.state).toBe(
      `${windows}; Norton's detections.log since 2026-12-21T17:30:00.000Z: detections 1 (2026-12-21T17:33:28.439Z idpMultiDetection, show and wait for user choice), scans 0, alert windows still open 1 (idpDetection, shown 2026-12-21T17:33:29.395Z)`
    )
  })

  // The notes are published, and the temp folder holds the user's name; Norton's spelling of it is not `redact`'s to know.
  it.each<[string, string]>([
    ['as Windows does', 'C:\\Users\\someone\\hr-walk-0a1b\\t\\HilbertRaum.exe'],
    ['in another letter case', 'c:\\USERS\\Someone\\AppData\\Local\\Temp\\hr-walk-0a1b\\t\\HilbertRaum.exe'],
    ['by its 8.3 short name', 'C:\\Users\\SOMEON~1\\AppData\\Local\\Temp\\hr-walk-0a1b\\t\\HilbertRaum.exe']
  ])('notes a scan of a walk folder from that folder on, the user\u{2019}s folder spelled %s, only counts one elsewhere, and makes neither an event: a file Norton looked at stops no row', async (_, path) => {
    const seen = await read({ 'detections.log': log(restart('00:15:54.039'), scan('17:17:44.625', path), scan('17:18:00.000', 'E:\\HR-P11b\\T11.6\\llama-server.exe'), scan('17:19:00.000', 'C:\\work\\private-project\\tool.exe'), shown('17:17:45.647', SCAN_WINDOW)) }, at('17:00:00.000'))
    expect(seen.events).toBe(0)
    expect(seen.state).toContain("detections 0, scans 2 (2026-12-21T17:17:44.625Z '...\\hr-walk-0a1b\\t\\HilbertRaum.exe'; 2026-12-21T17:18:00.000Z 'E:\\HR-P11b\\T11.6\\llama-server.exe') and 1 outside the walk's folders, alert windows still open 0")
    expect(seen.state).not.toMatch(/someon|private-project/i)
  })

  it('counts a detection and an open alert whose words could hold a path, and prints none of those words', async () => {
    const seen = await read(
      { 'detections.log': log(restart('00:15:54.039'), request('17:33:28.439', 'show C:\\Users\\someone\\a.exe', 'someone@example.org'), shown('17:33:29.395', 'C:\\Users\\someone\\a.exe_1a')) },
      at('17:30:00.000')
    )
    expect(seen.events).toBe(1)
    expect(seen.state).toContain('detections 1 (2026-12-21T17:33:28.439Z type not read, how not read), scans 0, alert windows still open 1 (kind not read, shown 2026-12-21T17:33:29.395Z)')
    expect(seen.state).not.toContain('someone')
  })

  it('still counts Norton\u{2019}s detections when Windows\u{2019} read fails, and says that it failed', async () => {
    const seen = await read({ 'detections.log': log(restart('00:15:54.039'), request('17:33:28.439')) }, at('17:30:00.000'), new Error('the PowerShell server ended'))
    expect(seen.events).toBe(1)
    expect(seen.state).toContain('products and Application log: not read (Error: the PowerShell server ended)')
  })

  it.each<[string, Record<string, string | null>, RegExp]>([
    ['no log', {}, /no Norton log on this PC$/],
    ['a log that cannot be read', { 'detections.log': null }, /not read \(E[A-Z]+\)$/],
    ['a log whose lines have another form, though the older one reads', { 'detections.log': '2026-12-21 17:33:28 alert\r\n', 'detections.log.old': log(restart('00:15:54.039')) }, /not read \(no line of the form the walk knows\)$/],
    ['an empty log with no older one', { 'detections.log': '' }, /not read \(empty; detections\.log\.old is not there\)$/]
  ])('says so on %s, never a count of 0', async (_, files, said) => {
    const seen = await read(files, at('17:30:00.000'))
    expect(seen.state).toMatch(said)
    expect(seen.state).not.toMatch(/detections 0/)
    expect(seen.events).toBe(0)
  })

  it('reads detections.log.old too when the moment is before the log\u{2019}s first line, and says what is missing without it', async () => {
    const now = log(line('17:32:00.000', 'manager', 'get_detection | Detection NOT found - returning nullptr'), request('17:33:28.439'))
    const older = log(restart('00:15:54.039'), request('17:10:00.000'), shown('17:10:01.000', ALERT))
    const both = await read({ 'detections.log': now, 'detections.log.old': older }, at('17:00:00.000'))
    expect(both.events).toBe(2)
    expect(both.state).toContain('alert windows still open 1 (idpDetection, shown 2026-12-21T17:10:01.000Z)')
    expect(both.state).not.toContain('missing')
    const alone = await read({ 'detections.log': now }, at('17:00:00.000'))
    expect(alone.events).toBe(1)
    expect(alone.state).toMatch(/; earlier lines are missing: the log begins 2026-12-21T17:32:00\.000Z, detections\.log\.old is not there$/)
  })
})

describe('fatProbe: FL-U and VF start only the kit\u{2019}s fat-lock-probe.cmd (P11b T11.6 round 4b-2)', () => {
  const BYTES = '@echo off\r\nrem a stand-in for the probe\r\n'
  const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
  function probe(name: string, text: string | null): string {
    const path = join(tempRoot('walk-guards'), name)
    if (text !== null) writeFileSync(path, text)
    return path
  }

  // Windows only: `fatProbe` takes a `<letter>:\` path and nothing else, which no temp folder on macOS or Linux is.
  it.runIf(process.platform === 'win32')('answers the path of a file with the probe\u{2019}s name and the sha256 asked for', () => {
    const path = probe('fat-lock-probe.cmd', BYTES)
    expect(fatProbe(path, sha(BYTES))).toBe(path)
    expect(readFileSync(path, 'utf8'), 'read only').toBe(BYTES)
  })

  it.each<[string, () => string]>([
    ['a relative path', () => 'fat-lock-probe.cmd'],
    ['another name', () => probe('fat-lock-probe-2.cmd', BYTES)],
    ['one character changed', () => probe('fat-lock-probe.cmd', BYTES.replace('stand-in', 'stand-on'))],
    ['the line ends rewritten (CRLF to LF)', () => probe('fat-lock-probe.cmd', BYTES.replace(/\r\n/g, '\n'))],
    ['a file that is gone', () => probe('fat-lock-probe.cmd', null)]
  ])('refuses %s, so it is never started', (_, path) => {
    expect(() => fatProbe(path(), sha(BYTES))).toThrow(GuardRefusal)
  })

  it('asks for the kit MANIFEST\u{2019}s sha256 by default, so a file with other bytes is refused', () => {
    expect(FAT_PROBE_SHA256).toMatch(/^[0-9a-f]{64}$/)
    expect(FAT_PROBE_SHA256).not.toBe(sha(BYTES))
    expect(() => fatProbe(probe('fat-lock-probe.cmd', BYTES))).toThrow(GuardRefusal)
  })
})

describe('orphanTmps: a-r1-6\u{2019}s read of a root after a pull, record only (P11b T11.6 round 4b-2)', () => {
  it('lists each file X.tmp whose X is gone, at any depth, sorted; a pair, a plain file and a folder are not listed', () => {
    const root = tempRoot('walk-guards')
    mkdirSync(join(root, 'updates', 'staging'), { recursive: true })
    mkdirSync(join(root, 'model-manifests'))
    writeFileSync(join(root, 'DRIVE-NOTICES.md.tmp'), 'a')
    writeFileSync(join(root, 'updates', 'last-result.txt'), 'b')
    writeFileSync(join(root, 'updates', 'last-result.txt.tmp'), 'c')
    writeFileSync(join(root, 'updates', 'staging', 'staged.TXT.TMP'), 'd')
    writeFileSync(join(root, 'model-manifests', 'runtime-sources.yaml'), 'e')
    mkdirSync(join(root, 'updates', 'gone-folder.tmp'))
    expect(orphanTmps(root)).toEqual([join('DRIVE-NOTICES.md.tmp'), join('updates', 'staging', 'staged.TXT.TMP')])
  })

  it('answers none for a folder that is not there (a root the pull took)', () => {
    expect(orphanTmps(join(tempRoot('walk-guards'), 'absent'))).toEqual([])
  })
})

describe('stickParent: part 3 writes on a stick only in a folder a brief grants (T7.7b; app-update T8.3, T7.5b)', () => {
  it.each(['E:\\HR-P7\\T7.7b', 'E:\\HR-P8\\T8.3', 'g:\\HR-P8\\T8.3', 'E:\\HR-P8\\T7.5b'])('accepts %s as given', (folder) => {
    expect(stickParent(folder)).toBe(folder)
  })

  it.each<[string, string]>([
    ['C:', 'C:\\HR-P8\\T8.3'],
    ['D: (a real Kit)', 'D:\\HR-P8\\T8.3'],
    ['F:', 'F:\\HR-P7\\T7.7b'],
    ['f: in lower case', 'f:\\HR-P8\\T8.3'],
    ['the stick\u{2019}s root', 'E:\\'],
    ['another task\u{2019}s folder', 'E:\\HR-P8\\T8.1'],
    ['a folder below the granted one', 'E:\\HR-P8\\T8.3\\x'],
    ['a trailing backslash', 'E:\\HR-P8\\T8.3\\'],
    ['forward slashes', 'E:/HR-P8/T8.3'],
    ['the folder in another case', 'E:\\hr-p8\\t8.3'],
    ['a path with no drive', 'HR-P8\\T8.3'],
    ['nothing', '']
  ])('refuses %s', (_, folder) => {
    expect(() => stickParent(folder)).toThrow(GuardRefusal)
  })
})

describe('the P11b walk folder in the three folder lists (app-update P11b T11.6, T6-O1)', () => {
  const STICK = { type: 'Removable', top: ['HR-P11a', 'HR-P11b', 'System Volume Information'], partitions: 1 }

  it(`lets ${P11B_FOLDER} through part 3\u{2019}s stick, leg TE and part 7\u{2019}s pull stick (beside P11a\u{2019}s folder on the same stick)`, () => {
    expect(stickParent(`E:\\${P11B_FOLDER}`)).toBe(`E:\\${P11B_FOLDER}`)
    expect(timingParent(`E:\\${P11B_FOLDER}`, 'TE')).toBe(`E:\\${P11B_FOLDER}`)
    expect(pullParent(`F:\\${P11B_FOLDER}`, STICK)).toBe(`F:\\${P11B_FOLDER}`)
  })

  it.each<[string, () => unknown]>([
    ['leg TF (its folder stays HR-P7\\T11.8)', () => timingParent(`F:\\${P11B_FOLDER}`, 'TF')],
    ['leg TE on D: (a real Kit)', () => timingParent(`D:\\${P11B_FOLDER}`, 'TE')],
    ['the pull stick on E: (never pulled)', () => pullParent(`E:\\${P11B_FOLDER}`)],
    ['a pull stick whose top level holds the owner\u{2019}s folder too', () => pullParent(`F:\\${P11B_FOLDER}`, { ...STICK, top: ['HR-P11b', 'Photos'] })],
    ['part 3\u{2019}s stick on F:', () => stickParent(`F:\\${P11B_FOLDER}`)],
    ['another P11b task\u{2019}s folder', () => stickParent('E:\\HR-P11b\\T11.7')],
    ['the phase folder itself', () => timingParent('E:\\HR-P11b', 'TE')]
  ])('still refuses %s', (_, call) => {
    expect(call).toThrow(GuardRefusal)
  })
})

describe('MS-C: only the public half of part 0\u{2019}s test key leaves its memory (app-update P11b T11.6, T6-O4)', () => {
  it(`writes ${MULTI_KEY_FILE} as the one line of the signer\u{2019}s public key, which reads as that key and as no private key`, () => {
    const { test } = makeBundleSigners()
    const run = tempRoot('walk-multi-key')
    const file = writeMultiKey(run, test.spki.toString('base64'))
    expect(file).toBe(join(run, MULTI_KEY_FILE))
    const text = readFileSync(file, 'utf8')
    expect(text).toBe(`${test.spki.toString('base64')}\n`)
    const der = Buffer.from(text.trim(), 'base64')
    expect(createPublicKey({ key: der, format: 'der', type: 'spki' }).export({ type: 'spki', format: 'der' })).toEqual(test.spki)
    expect(() => createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })).toThrow()
    // A part 0 again in the run folder: the new key's file replaces the old one.
    const next = makeBundleSigners().test.spki.toString('base64')
    writeMultiKey(run, next)
    expect(readFileSync(file, 'utf8')).toBe(`${next}\n`)
  })

  it.each<[string, () => string]>([
    ['the private half (PKCS#8)', () => makeBundleSigners().test.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')],
    ['a public key that is no Ed25519 key', () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64')],
    ['bytes that read as no key', () => randomBytes(44).toString('base64')],
    ['nothing', () => '']
  ])('refuses %s and writes nothing', (_, value) => {
    const run = tempRoot('walk-multi-key')
    expect(() => writeMultiKey(run, value())).toThrow(GuardRefusal)
    expect(existsSync(join(run, MULTI_KEY_FILE))).toBe(false)
  })

  // Round 4 (MS-C, rulings 3): the bash part 0 trusts the box's key from the walk branch's top-level file as a second key;
  // without the file the MS rows are NOT WALKED with that reason; a file that holds anything but one Ed25519 public key
  // (the private half above all) builds nothing.
  it(`reads the box\u{2019}s ${MULTI_KEY_FILE} as the one public key it holds, and its absence as MS NOT WALKED`, () => {
    const key = makeBundleSigners().test.spki.toString('base64')
    const run = tempRoot('walk-multi-key')
    expect(readMultiKey(writeMultiKey(run, key))).toEqual({ key })
    expect(readMultiKey(join(tempRoot('walk-multi-key'), MULTI_KEY_FILE))).toEqual({ absent: `MS NOT WALKED: no ${MULTI_KEY_FILE} in this checkout (the box part 0\u{2019}s public key; MS-C)` })
  })

  it.each<[string, () => string]>([
    ['the private half (PKCS#8)', () => makeBundleSigners().test.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')],
    ['the private half as PEM', () => String(makeBundleSigners().test.privateKey.export({ type: 'pkcs8', format: 'pem' }))],
    ['a public key that is no Ed25519 key', () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64')],
    ['two keys', () => `${makeBundleSigners().test.spki.toString('base64')}\n${makeBundleSigners().test.spki.toString('base64')}`],
    ['an empty file', () => '']
  ])(`refuses a ${MULTI_KEY_FILE} that holds %s`, (_, text) => {
    const file = join(tempRoot('walk-multi-key'), MULTI_KEY_FILE)
    writeFileSync(file, text())
    expect(() => readMultiKey(file)).toThrow(GuardRefusal)
  })

  // Rulings 3 (T6-O4): "the extra-key path exists only in walk-build.mjs and cannot reach a release build". A build copy
  // keyed with more public keys than the release's is made only by walk-build.mjs's copy makers; the release side (every
  // script but walk-build.mjs, every workflow but the walk's, the package scripts, the packaging config, the app's own
  // source) neither calls them, nor names walk-build.mjs in its code but to import GIT_ENV_DROPPED (names of environment
  // variables, which key nothing; so no start of it passes, an argument array's either), nor names the walk's key file.
  // (The other half, a keyed copy reaching a release tool anyway: walk-build-copy.test.ts proves make-payload refuses one,
  // and the box-only walk-build-box.test.ts that the release guard refuses a keyed walk build.)
  const COPY_MAKERS = /\b(makeScratchCopy|makeBuildCopy|buildWalkApps)\b/
  const GIT_ENV_IMPORT = /^import \{ GIT_ENV_DROPPED \} from '\.\/walk-build\.mjs'$/gm
  const stripped = (path: string, text: string): string =>
    /\.(ya?ml|ps1|sh)$/.test(path) ? text.replace(/(^|\s)#.*$/gm, '$1') : text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1')
  /** The release side's names of the extra-key path: `[file, what]` for each. */
  function extraKeyNames(files: ReadonlyArray<readonly [string, string]>): string[] {
    return files.flatMap(([path, text]) => {
      const code = stripped(path, text)
      return [
        ...(COPY_MAKERS.test(code) ? [`${path}: a walk-build copy maker`] : []),
        ...(/walk-build\.mjs/i.test(code.replace(GIT_ENV_IMPORT, '')) ? [`${path}: names walk-build.mjs`] : []),
        ...(code.includes(MULTI_KEY_FILE) ? [`${path}: names ${MULTI_KEY_FILE}`] : [])
      ]
    })
  }
  const releaseSide = (): Array<[string, string]> => {
    const rel = (path: string): string => relative(REPO_ROOT, path).split('\\').join('/')
    const scripts = filesUnder(join(REPO_ROOT, 'scripts'), /\.(mjs|cjs|js|ps1|sh)$/).filter((p) => rel(p) !== 'scripts/release/walk-build.mjs')
    const workflows = filesUnder(join(REPO_ROOT, '.github', 'workflows'), /\.ya?ml$/).filter((p) => rel(p) !== '.github/workflows/update-walk.yml')
    const source = filesUnder(join(DESKTOP_ROOT, 'src'), /\.(ts|tsx|mts|cts|js|mjs|json)$/)
    const config = [join(REPO_ROOT, 'package.json'), join(DESKTOP_ROOT, 'package.json'), join(DESKTOP_ROOT, 'electron-builder.yml')]
    return [...scripts, ...workflows, ...source, ...config].map((p) => [rel(p), readFileSync(p, 'utf8')])
  }

  it('the extra-key path exists only in walk-build.mjs: no release-side file calls its copy makers, names it but to import GIT_ENV_DROPPED, or names the walk\u{2019}s key file', () => {
    const files = releaseSide()
    expect(files.map(([p]) => p), 'the scan reads the release workflow and the payload and signing scripts').toEqual(
      expect.arrayContaining(['.github/workflows/release.yml', 'scripts/release/make-payload.mjs', 'scripts/release/sign-release.mjs', 'package.json', 'apps/desktop/electron-builder.yml'])
    )
    expect(extraKeyNames(files)).toEqual([])
  })

  it.each<[string, string, string]>([
    ['a release workflow step that runs walk-build.mjs', '.github/workflows/release.yml', '      - run: node scripts/release/walk-build.mjs make-build --rev HEAD --root x --key y\n'],
    ['a release script that starts walk-build.mjs by an argument array', 'scripts/release/make-payload.mjs', "import { GIT_ENV_DROPPED } from './walk-build.mjs'\nspawnSync(process.execPath, ['scripts/release/walk-build.mjs', 'make-build', '--key', key])\n"],
    ['a release script that imports a copy maker', 'scripts/release/make-payload.mjs', "import { GIT_ENV_DROPPED, makeBuildCopy } from './walk-build.mjs'\n"],
    ['a package script that reads the walk\u{2019}s key file', 'package.json', `{ "scripts": { "x": "node a.mjs ${MULTI_KEY_FILE}" } }\n`]
  ])('the scan names %s (its negative control)', (_, path, text) => {
    expect(extraKeyNames([[path, text]])).not.toEqual([])
  })

  it('the scan leaves a comment that only names a copy maker, and the release scripts\u{2019} import of GIT_ENV_DROPPED, alone', () => {
    expect(extraKeyNames([['scripts/release/x.mjs', "// walk-build.mjs `makeBuildCopy` keys the copy\nimport { GIT_ENV_DROPPED } from './walk-build.mjs'\n"]])).toEqual([])
  })

  // The box's key file belongs on a pushed walk branch alone, at its top, where the bash part 0 reads it. CI runs this suite
  // on pull requests, master and `ci/**` only, so there no such file passes; a pull request's checkout is on no branch ('').
  it(`git tracks no ${MULTI_KEY_FILE}, but for the one at the top of a walk/ branch`, () => {
    const git = (...args: string[]): string => execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' })
    const branch = git('branch', '--show-current').trim()
    const tracked = git('ls-files', '-z', '--', `*${MULTI_KEY_FILE}`).split('\0').filter((p) => p !== '')
    const mayTrack = branch.startsWith('walk/') ? [MULTI_KEY_FILE] : []
    expect(tracked.filter((p) => !mayTrack.includes(p)), `tracked on ${branch === '' ? 'no branch' : branch}`).toEqual([])
  })
})

describe('U-F: the other systems\u{2019} apps and floors, read by release 1\u{2019}s trust core on each system (MS-C, design §3.2)', () => {
  it('carries each system\u{2019}s app in its group and the release inputs\u{2019} floors, and verifies on Windows, macOS and Linux for vAp and vA', () => {
    const signers = makeBundleSigners()
    const dir = tempRoot('walk-uf')
    const winExe = join(dir, 'win.exe')
    writeFileSync(winExe, 'the win32 app')
    const apply = join(REPO_ROOT, 'launchers', 'apply')
    const others = [
      { system: 'linux', data: Buffer.from('the AppImage') },
      { system: 'darwin', data: Buffer.from('the macOS app zip') }
    ] as const
    const { members, requires, systems } = ufMembers(winExe, VB, readFileSync(join(apply, 'apply.cmd')), join(REPO_ROOT, 'launchers'), apply, others)
    expect(systems).toEqual(['win32', 'darwin', 'linux'])
    const inputs = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'payload-golden', 'inputs.json'), 'utf8')) as { requires: Record<string, string> }
    expect(requires, 'the release update-file builder\u{2019}s floors').toEqual(inputs.requires)
    expect(SYSTEM_FLOORS).toEqual(inputs.requires)
    expect(members.filter((m) => m.role === 'app').map((m) => [m.name, m.group])).toEqual([
      [`HilbertRaum-${VB}-portable.exe`, 'win32'],
      [OTHER_APP_NAME.linux(VB), 'linux'],
      [OTHER_APP_NAME.darwin(VB), 'darwin']
    ])
    const { envelope } = updateFileBytes(signers, VB, '2026-12-21T00:00:00Z', members, requires)
    const keys = parseKeySet(`${(JSON.parse(readFileSync(join(DESKTOP_ROOT, 'src', 'main', 'services', 'updates', 'keys.json'), 'utf8')) as { key_set: string }).key_set.split(':')[0]}:${signers.test.spki.toString('base64')}`)
    if (!keys.valid) throw new Error('the test key set does not read')
    const host = { driveAppVersion: null, rootApps: [], maxVersion: null, now: Date.parse('2026-12-21T01:00:00Z'), uiLanguage: 'en' } as const
    const hosts = [
      { ...host, os: 'win32', osVersion: '10.0.26100', glibc: null },
      { ...host, os: 'darwin', osVersion: '14.0', glibc: null },
      { ...host, os: 'linux', osVersion: null, glibc: '2.39' }
    ] as const
    for (const running of [VAP, '0.1.66-e2e']) {
      const verified = verifyEnvelope(envelope, keys.keys, running)
      if (!verified.verified) throw new Error(`${running}: the envelope does not verify (${verified.refusal.code})`)
      for (const h of hosts) {
        const accepted = checkPayload(verified, { ...h, runningVersion: parseSemver(running)! })
        expect(accepted.accepted ? 'accepted' : JSON.stringify(accepted.refusal), `${h.os}, ${running}`).toBe('accepted')
      }
    }
  })

  it('refuses two apps of one system', () => {
    const dir = tempRoot('walk-uf')
    writeFileSync(join(dir, 'win.exe'), 'x')
    const apply = join(REPO_ROOT, 'launchers', 'apply')
    const twice = [
      { system: 'linux', data: Buffer.from('a') },
      { system: 'linux', data: Buffer.from('b') }
    ] as const
    expect(() => ufMembers(join(dir, 'win.exe'), VB, Buffer.from('x'), join(REPO_ROOT, 'launchers'), apply, twice)).toThrow(/one app per system/)
  })
})

describe('setNetwork: the app\u{2019}s network switch, set and read back (design §2, as P8 step 2 R4)', () => {
  /** A page whose updateSettings answers `said` and whose getSettings reads `back`. */
  const page = (said: unknown, back: unknown): PageEval & { asked: string[] } => {
    const asked: string[] = []
    return {
      asked,
      eval: async <T>(expression: string): Promise<T> => {
        asked.push(expression)
        return (/window\.api\.updateSettings\(\{ allowNetwork: false \}\)/.test(expression) ? said : /window\.api\.getSettings\(\)/.test(expression) ? back : 'not asked') as T
      }
    }
  }

  it('turns it off and reads it off', async () => {
    const p = page({ allowNetwork: false }, { allowNetwork: false })
    await expect(setNetwork(p, false)).resolves.toBeUndefined()
    expect(p.asked).toHaveLength(2)
  })

  it.each<[string, unknown, unknown]>([
    ['a switch that reads on afterwards', { allowNetwork: false }, { allowNetwork: true }],
    ['a write the app refused (it answers on)', { allowNetwork: true }, { allowNetwork: true }],
    ['an answer with no switch', null, { allowNetwork: false }]
  ])('throws on %s, so an offline row never runs online', async (_, said, back) => {
    await expect(setNetwork(page(said, back), false)).rejects.toThrow(/network switch is not off/)
  })
})

describe('fetchEngineArchives: the file way\u{2019}s archives, only from github.com/ggml-org\u{2019}s release of the pin (C39, C41; design §2)', () => {
  const ZIP_A = Buffer.from('the vulkan archive')
  const ZIP_B = Buffer.from('the cpu archive')
  const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
  const URL_A = 'https://github.com/ggml-org/llama.cpp/releases/download/b12110/llama-b12110-bin-win-vulkan-x64.zip'
  const URL_B = 'https://github.com/ggml-org/llama.cpp/releases/download/b12110/llama-b12110-bin-win-cpu-x64.zip'
  const build = (backend: string, url: string, hash: string, size: number | null, to: string): string =>
    `    - os: win\n      arch: x64\n      backend: ${backend}\n      url: ${url}\n      sha256: '${hash}'\n${size === null ? '' : `      size_bytes: ${size}\n`}      extract_to: ${to}\n`
  const yaml = (a = URL_A, hashA = sha(ZIP_A)): string =>
    `llama_cpp:\n  version: b12110\n  builds:\n${build('vulkan', a, hashA, ZIP_A.length, 'runtime/llama.cpp/win')}${build('cpu', URL_B, sha(ZIP_B), null, 'runtime/llama.cpp/win/cpu')}    - os: linux\n      arch: x64\n      backend: cpu\n      url: https://github.com/ggml-org/llama.cpp/releases/download/b12110/l.tar.gz\n      sha256: '${'0'.repeat(64)}'\n      extract_to: runtime/llama.cpp/linux\n`
  /** GitHub as the fetch sees it: the yaml URL redirects to the release-asset host, which answers the bytes. */
  const github = (bytes: Record<string, Buffer>, redirect = 'https://objects.githubusercontent.com/github-production-release-asset/1?sig=x') => {
    const asked: string[] = []
    const get = async (input: string | URL | Request): Promise<Response> => {
      const url = String(input)
      asked.push(url)
      if (url.startsWith('https://github.com/')) return new Response(null, { status: 302, headers: { location: `${redirect}&name=${url.split('/').pop()}` } })
      const name = /[?&]name=([^&]+)/.exec(url)?.[1] ?? ''
      return Object.hasOwn(bytes, name) ? new Response(new Uint8Array(bytes[name]!)) : new Response(null, { status: 404 })
    }
    return { get: get as typeof fetch, asked }
  }
  const NAMES = { 'llama-b12110-bin-win-vulkan-x64.zip': ZIP_A, 'llama-b12110-bin-win-cpu-x64.zip': ZIP_B }

  it('fetches the pin\u{2019}s win archives into <run>\\engine-files\\<pin>\\, logs each, and checks a second call\u{2019}s files without a fetch', async () => {
    const run = tempRoot('walk-fetch')
    const lines: string[] = []
    const gh = github(NAMES)
    const got = await fetchEngineArchives(run, yaml(), 'win', { log: (l) => lines.push(l), get: gh.get })
    expect(got.map((a) => [a.backend, a.bytes, a.sha256, relative(run, a.file).split('\\').join('/'), a.fetched])).toEqual([
      ['vulkan', ZIP_A.length, sha(ZIP_A), 'engine-files/b12110/llama-b12110-bin-win-vulkan-x64.zip', true],
      ['cpu', ZIP_B.length, sha(ZIP_B), 'engine-files/b12110/llama-b12110-bin-win-cpu-x64.zip', true]
    ])
    expect(readFileSync(got[0]!.file)).toEqual(ZIP_A)
    expect(readdirSync(join(run, 'engine-files', 'b12110')).sort()).toEqual(['llama-b12110-bin-win-cpu-x64.zip', 'llama-b12110-bin-win-vulkan-x64.zip'])
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain(URL_A)
    expect(lines[0]).toContain('from github.com > objects.githubusercontent.com')
    expect(lines[0]).toContain(`${ZIP_A.length} bytes, sha256 ${sha(ZIP_A)}`)
    expect(gh.asked.every((u) => !u.includes('/l.tar.gz')), 'the other system\u{2019}s archive is not fetched').toBe(true)
    const again = github(NAMES)
    const kept = await fetchEngineArchives(run, yaml(), 'win', { log: () => undefined, get: again.get })
    expect(kept.map((a) => a.fetched)).toEqual([false, false])
    expect(again.asked).toEqual([])
  })

  it('deletes bytes whose sha256 is not the yaml\u{2019}s and throws, leaving no file and no part', async () => {
    const run = tempRoot('walk-fetch')
    await expect(fetchEngineArchives(run, yaml(URL_A, sha(Buffer.from('other bytes'))), 'win', { log: () => undefined, get: github(NAMES).get })).rejects.toThrow(/not the yaml\u{2019}s/u)
    expect(readdirSync(join(run, 'engine-files', 'b12110'))).toEqual([])
  })

  it.each<[string, string]>([
    ['another host', 'https://example.com/asset'],
    ['plain http', 'http://objects.githubusercontent.com/asset'],
    ['a look-alike host', 'https://objects.githubusercontent.com.example.net/asset']
  ])('refuses a redirect to %s before any bytes are read', async (_, redirect) => {
    const run = tempRoot('walk-fetch')
    const gh = github(NAMES, `${redirect}?x=1`)
    await expect(fetchEngineArchives(run, yaml(), 'win', { log: () => undefined, get: gh.get })).rejects.toThrow(GuardRefusal)
    expect(gh.asked).toHaveLength(1)
    expect(readdirSync(join(run, 'engine-files', 'b12110'))).toEqual([])
  })

  it.each<[string, string]>([
    ['another owner\u{2019}s release', 'https://github.com/someone/llama.cpp/releases/download/b12110/llama-b12110-bin-win-vulkan-x64.zip'],
    ['another pin\u{2019}s release', 'https://github.com/ggml-org/llama.cpp/releases/download/b9849/llama-b9849-bin-win-vulkan-x64.zip'],
    ['another host', 'https://example.com/ggml-org/llama.cpp/releases/download/b12110/llama-b12110-bin-win-vulkan-x64.zip']
  ])('refuses a yaml URL of %s before any fetch', async (_, url) => {
    const run = tempRoot('walk-fetch')
    const gh = github(NAMES)
    await expect(fetchEngineArchives(run, yaml(url), 'win', { log: () => undefined, get: gh.get })).rejects.toThrow(GuardRefusal)
    expect(gh.asked).toEqual([])
  })
})

describe('W3: the WSL start of a multi-system root (app-update P11b T11.6, rulings T6-O2 and 3)', () => {
  it('names a folder on C: as WSL does, and refuses any other drive (E: is never mounted) and a path that leaves it', () => {
    expect(wslPath('C:\\Users\\u\\AppData\\Local\\Temp\\hr-walk-0123456789ab\\MS-l')).toBe('/mnt/c/Users/u/AppData/Local/Temp/hr-walk-0123456789ab/MS-l')
    for (const path of ['E:\\HR-P11b\\T11.6\\ms', 'D:\\x', 'C:\\', 'C:\\a\\..\\b', '\\\\localhost\\C$\\x', 'C:/x']) expect(() => wslPath(path), path).toThrow(GuardRefusal)
  })

  it('starts the copy\u{2019}s start file in a session of its own with a scratch home and no Windows environment, and prints its group first', () => {
    const argv = wslStartArgv('C:\\T\\hr-walk-0123456789ab\\MS-l', '0123456789ab')
    expect(argv.slice(0, 9)).toEqual(['-d', 'Ubuntu-24.04', '--cd', '/mnt/c/T/hr-walk-0123456789ab/MS-l', '--exec', 'setsid', '-w', 'bash', '-c'])
    const script = argv[9]!
    expect(argv).toHaveLength(10)
    expect(script.indexOf('echo pid=$$')).toBeLessThan(script.indexOf('exec env -i '))
    expect(script).toMatch(/exec env -i HOME=\/tmp\/hr-walk-0123456789ab\/home XDG_CONFIG_HOME=\/tmp\/hr-walk-0123456789ab\/config .* \.\/start-hilbertraum\.sh$/)
    expect(() => wslStartArgv('C:\\T\\x', 'not-a-run')).toThrow(GuardRefusal)
  })

  it('ends only the start\u{2019}s own process group, and refuses a pid that names none (0 and -1 would end every process)', () => {
    expect(wslKillArgv(4242)).toEqual(['-d', 'Ubuntu-24.04', '--exec', 'kill', '-TERM', '--', '-4242'])
    for (const pid of [0, 1, -1, -4242, 1.5, Number.NaN, 4_194_305]) expect(() => wslKillArgv(pid), String(pid)).toThrow(GuardRefusal)
  })

  it('sweeps only the run\u{2019}s Linux processes, by their exact scratch HOME, and refuses a run id that names none (T11.6 fix 6b)', () => {
    const argv = wslSweepArgv('0123456789ab')
    expect(argv.slice(0, 5)).toEqual(['-d', 'Ubuntu-24.04', '--exec', 'bash', '-c'])
    expect(argv).toHaveLength(6)
    expect(argv[5]!.split('\n')[0]).toBe("h='HOME=/tmp/hr-walk-0123456789ab/home'")
    for (const run of ['', 'not-a-run', '0123456789a', "0123456789ab' ; kill -9 -1 ; '"]) expect(() => wslSweepArgv(run), run).toThrow(GuardRefusal)
    expect(wslSweepCounts('swept=2 left=0\n')).toEqual({ swept: 2, left: 0 })
    expect(wslSweepCounts('kill: (12) - No such process\nswept=1 left=1')).toEqual({ swept: 1, left: 1 })
    expect(wslSweepCounts('')).toBeNull()
  })

  // Round 5's MS-K: the apply's restart of vB ran in a session of its own and outlived the start's group kill. The sweep
  // must end a process with the run's HOME in any session, and leave one whose HOME only starts the same.
  it.runIf(process.platform === 'linux')('the sweep ends a process of the run in a session of its own and leaves a near-namesake (Linux)', async () => {
    const run = randomBytes(6).toString('hex')
    const home = `/tmp/hr-walk-${run}/home`
    const start = (h: string): ChildProcess => spawn('sleep', ['120'], { env: { HOME: h, PATH: '/usr/bin:/bin' }, detached: true, stdio: 'ignore' })
    const target = start(home)
    const decoy = start(`${home}2`)
    const envOf = (c: ChildProcess): string => {
      try {
        return readFileSync(`/proc/${c.pid}/environ`, 'latin1')
      } catch {
        return ''
      }
    }
    // How a child ended, as Node knows it: nulls until Node has read its exit.
    const ended = (c: ChildProcess): Array<number | string | null> => [c.exitCode, c.signalCode]
    try {
      await until(() => envOf(target).includes(`HOME=${home}\0`) && envOf(decoy).includes(`HOME=${home}2\0`), 'the start of both processes')
      const r = spawnSync('bash', ['-c', wslSweepArgv(run)[5]!], { encoding: 'utf8', timeout: 30_000 })
      expect(wslSweepCounts(r.stdout)).toEqual({ swept: 1, left: 0 })
      // Awaited, never read by a signal 0: `spawnSync` held the event loop, and an ended child stays a zombie that
      // `process.kill(pid, 0)` still finds until Node reads its exit.
      await until(() => ended(target).some((x) => x !== null), 'the end of the run\u{2019}s process')
      expect(ended(target), 'the run\u{2019}s process ended by the sweep\u{2019}s TERM').toEqual([null, 'SIGTERM'])
      expect(ended(decoy), 'the near-namesake left alone').toEqual([null, null])
    } finally {
      for (const c of [target, decoy]) c.kill('SIGKILL')
    }
  })

  /** A root as W3 copies it: a file at the top, one in a folder, an empty folder. */
  function rootTree(dir: string): void {
    mkdirSync(join(dir, 'runtime', 'llama.cpp', 'linux'), { recursive: true })
    mkdirSync(join(dir, 'models'))
    writeFileSync(join(dir, 'HilbertRaum-0.1.67-e2e.AppImage'), 'the AppImage')
    writeFileSync(join(dir, 'runtime', 'llama.cpp', 'linux', 'llama-server'), 'a stand-in')
  }

  it.each<[string, (copy: string) => void, string]>([
    ['a file with other bytes', (c) => writeFileSync(join(c, 'runtime', 'llama.cpp', 'linux', 'llama-server'), 'changed'), 'other bytes in the copy: runtime/llama.cpp/linux/llama-server'],
    ['a file missing', (c) => rmSync(join(c, 'HilbertRaum-0.1.67-e2e.AppImage')), 'missing in the copy: HilbertRaum-0.1.67-e2e.AppImage'],
    ['a folder missing', (c) => rmSync(join(c, 'models'), { recursive: true }), 'missing in the copy: models'],
    ['an extra file', (c) => writeFileSync(join(c, 'models', 'extra.gguf'), 'x'), 'extra in the copy: models/extra.gguf']
  ])('treeDifferences names %s, and nothing in an identical copy', (_, change, said) => {
    const base = tempRoot('walk-wsl')
    const [source, copy] = [join(base, 'e'), join(base, 'c')]
    rootTree(source)
    rootTree(copy)
    expect(treeDifferences(source, copy)).toEqual([])
    change(copy)
    expect(treeDifferences(source, copy)).toEqual([said])
  })

  // Windows only: `copyForWsl`'s place check takes a `<letter>:\` path and nothing else, which no run folder on macOS or Linux is.
  it.runIf(process.platform === 'win32')('copies a root into the run folder on C: and answers what it compared; refuses a copy outside a marked run folder', () => {
    const source = join(tempRoot('walk-wsl'), 'e')
    rootTree(source)
    const run = join(realTemp(), `hr-walk-${randomBytes(6).toString('hex')}`)
    mkdirSync(run)
    try {
      writeFileSync(join(run, 'hr-walk-run.json'), '{}')
      expect(copyForWsl(source, join(run, 'MS-l'))).toBe(6)
      expect(treeDifferences(source, join(run, 'MS-l'))).toEqual([])
      expect(() => copyForWsl(source, join(tempRoot('walk-wsl'), 'MS-l'))).toThrow(GuardRefusal)
    } finally {
      rmSync(run, { recursive: true, force: true })
    }
  })
})

describe('yamlProblems: part 0\u{2019}s check that vAp bundles b9849\u{2019}s engine pins and every other build the commit\u{2019}s (P11b T11.6)', () => {
  const HEAD = 'a'.repeat(64)
  const right = [
    { kind: 'app', version: '0.1.66-e2e', yaml: HEAD },
    { kind: 'app', version: '0.1.67-e2e', yaml: HEAD },
    { kind: 'app', version: VAP, yaml: VAP_YAML_SHA256 },
    { kind: 'stub', version: '0.1.67-e2e', yaml: HEAD }
  ]

  it('finds nothing when each build bundles the yaml asked for', () => {
    expect(yamlProblems(right, HEAD)).toEqual([])
  })

  it.each<[string, number, string | null]>([
    ['vAp with the commit\u{2019}s yaml (no pin change to walk)', 2, HEAD],
    ['vB with b9849\u{2019}s yaml', 1, VAP_YAML_SHA256],
    ['vA with no yaml', 0, null],
    ['the stub with vAp\u{2019}s', 3, VAP_YAML_SHA256]
  ])('names %s', (_, at, yaml) => {
    const built = right.map((b, i) => (i === at ? { ...b, yaml } : b))
    expect(yamlProblems(built, HEAD)).toEqual([`${built[at]!.kind} ${built[at]!.version} bundles the runtime-sources.yaml ${yaml ?? '(none)'}, not ${at === 2 ? VAP_YAML_SHA256 : HEAD}`])
  })
})

describe('the exFAT image rows: made only on a GitHub-hosted runner, only in the run\u{2019}s images folder under RUNNER_TEMP (P11b T11.6 round 4b-3, K-O1)', () => {
  const RUN = '0123456789ab'
  const hosted = (temp: string): NodeJS.ProcessEnv => ({ GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', RUNNER_TEMP: temp })

  it('answers the row\u{2019}s image and mount point in hr-walk-<run>-images under the real RUNNER_TEMP (a sparse image on macOS, a file on Linux) and makes nothing', () => {
    const temp = tempRoot('walk-image')
    const folder = join(realpathSync.native(temp), `hr-walk-${RUN}-images`)
    expect(imagePlace({ os: 'darwin', env: hosted(temp), run: RUN, row: 'XF-PIN' })).toEqual({ folder, file: join(folder, 'XF-PIN.sparseimage'), mount: join(folder, 'XF-PIN-mnt') })
    expect(imagePlace({ os: 'linux', env: hosted(temp), run: RUN, row: 'XF-RM' })).toEqual({ folder, file: join(folder, 'XF-RM.img'), mount: join(folder, 'XF-RM-mnt') })
    expect(readdirSync(temp)).toEqual([])
  })

  it.each<[string, (temp: string) => { os: BashOs | null; env: NodeJS.ProcessEnv; run?: string; row?: string }, RegExp]>([
    ['a person\u{2019}s Mac (no GitHub variable at all)', () => ({ os: 'darwin', env: {} }), /GitHub-hosted runner.*GITHUB_ACTIONS/],
    ['a person\u{2019}s Linux computer with RUNNER_TEMP set by hand', (t) => ({ os: 'linux', env: { RUNNER_TEMP: t, RUNNER_ENVIRONMENT: 'github-hosted' } }), /GITHUB_ACTIONS/],
    ['GITHUB_ACTIONS other than true', (t) => ({ os: 'linux', env: { ...hosted(t), GITHUB_ACTIONS: '1' } }), /GITHUB_ACTIONS/],
    ['a self-hosted runner (a person\u{2019}s computer)', (t) => ({ os: 'darwin', env: { ...hosted(t), RUNNER_ENVIRONMENT: 'self-hosted' } }), /RUNNER_ENVIRONMENT is self-hosted/],
    ['a runner that does not say it is GitHub-hosted', (t) => ({ os: 'linux', env: { GITHUB_ACTIONS: 'true', RUNNER_TEMP: t } }), /RUNNER_ENVIRONMENT/],
    ['no RUNNER_TEMP', (t) => ({ os: 'linux', env: { ...hosted(t), RUNNER_TEMP: undefined } }), /RUNNER_TEMP/],
    ['a relative RUNNER_TEMP', (t) => ({ os: 'linux', env: { ...hosted(t), RUNNER_TEMP: 'work/_temp' } }), /RUNNER_TEMP/],
    ['a RUNNER_TEMP that is no folder', (t) => ({ os: 'darwin', env: hosted(join(t, 'gone')) }), /RUNNER_TEMP/],
    ['a host that is no bash walk host (Windows)', (t) => ({ os: null, env: hosted(t) }), /macOS arm64 or Linux x64/],
    ['a run id that leaves the folder', (t) => ({ os: 'linux', env: hosted(t), run: '../0123456789' }), /run id/],
    ['a row that is no image row', (t) => ({ os: 'darwin', env: hosted(t), row: 'W1' }), /no image row/]
  ])('refuses by name on %s', (_, make, said) => {
    const temp = tempRoot('walk-image')
    const o = make(temp)
    const ask = (): ImagePlace => imagePlace({ os: o.os, env: o.env, run: o.run ?? RUN, row: o.row ?? 'XF-R5' })
    expect(ask).toThrow(GuardRefusal)
    expect(ask).toThrow(said)
    expect(readdirSync(temp)).toEqual([])
  })

  it('runs hdiutil on macOS, and on Linux mkfs.exfat, then losetup and mount through sudo -n with the kernel\u{2019}s exfat only (-i: no mount.exfat helper, so no FUSE), each on the row\u{2019}s own paths', () => {
    const temp = tempRoot('walk-image')
    const mac = imagePlace({ os: 'darwin', env: hosted(temp), run: RUN, row: 'XF-R5' })
    expect(imageArgv('darwin', 'make', mac)).toEqual(['hdiutil', 'create', '-size', '4g', '-fs', 'ExFAT', '-volname', 'HRWALK', '-type', 'SPARSE', mac.file])
    expect(imageArgv('darwin', 'attach', mac)).toEqual(['hdiutil', 'attach', '-noverify', '-noautoopen', '-mountpoint', mac.mount, mac.file])
    expect(imageArgv('darwin', 'detach', mac)).toEqual(['hdiutil', 'detach', mac.mount])
    expect(imageArgv('darwin', 'force', mac)).toEqual(['hdiutil', 'detach', '-force', mac.mount])
    expect(imageArgv('darwin', 'list', mac)).toEqual(['hdiutil', 'info'])
    const lin = imagePlace({ os: 'linux', env: hosted(temp), run: RUN, row: 'XF-R5' })
    expect(imageArgv('linux', 'make', lin)).toEqual(['mkfs.exfat', '-L', 'HRWALK', lin.file])
    expect(imageArgv('linux', 'attach', lin)).toEqual(['sudo', '-n', 'losetup', '--find', '--show', lin.file])
    expect(imageArgv('linux', 'mount', lin, { device: '/dev/loop7', uid: 1001, gid: 118 })).toEqual(['sudo', '-n', 'mount', '-i', '-t', 'exfat', '-o', 'uid=1001,gid=118,fmask=0022,dmask=0022,iocharset=utf8,errors=remount-ro', '/dev/loop7', lin.mount])
    expect(imageArgv('linux', 'detach', lin)).toEqual(['sudo', '-n', 'umount', lin.mount])
    expect(imageArgv('linux', 'force', lin)).toEqual(['sudo', '-n', 'umount', '-l', lin.mount])
    expect(imageArgv('linux', 'loop-off', lin, { device: '/dev/loop7' })).toEqual(['sudo', '-n', 'losetup', '-d', '/dev/loop7'])
    expect(imageArgv('linux', 'list', lin)).toEqual(['sudo', '-n', 'losetup', '-j', lin.file])
  })

  it.each<[string, (mac: ImagePlace, lin: ImagePlace) => () => string[]]>([
    ['an image file outside the images folder', (mac) => () => imageArgv('darwin', 'make', { ...mac, file: '/etc/hosts' })],
    ['the mount point of another row', (mac) => () => imageArgv('darwin', 'attach', { ...mac, mount: join(mac.folder, 'XF-PIN-mnt') })],
    ['a folder not named for a run', (mac) => () => imageArgv('darwin', 'detach', { folder: dirname(mac.folder), file: join(dirname(mac.folder), 'XF-R5.sparseimage'), mount: join(dirname(mac.folder), 'XF-R5-mnt') })],
    ['the other system\u{2019}s image name', (mac) => () => imageArgv('linux', 'make', mac)],
    ['a device that is no loop device', (_, lin) => () => imageArgv('linux', 'mount', lin, { device: '/dev/sda1', uid: 1001, gid: 118 })],
    ['a loop device with more after it', (_, lin) => () => imageArgv('linux', 'loop-off', lin, { device: '/dev/loop7 /dev/sda' })],
    ['a mount with no owner', (_, lin) => () => imageArgv('linux', 'mount', lin, { device: '/dev/loop7', uid: -1, gid: 118 })],
    ['a step of the other system', (mac) => () => imageArgv('darwin', 'loop-off', mac, { device: '/dev/loop7' })]
  ])('refuses %s', (_, make) => {
    const temp = tempRoot('walk-image')
    const mac = imagePlace({ os: 'darwin', env: hosted(temp), run: RUN, row: 'XF-R5' })
    const lin = imagePlace({ os: 'linux', env: hosted(temp), run: RUN, row: 'XF-R5' })
    expect(make(mac, lin)).toThrow(GuardRefusal)
  })

  const POINT = '/home/runner/work/_temp/hr-walk-0123456789ab-images/XF-PIN-mnt'
  const MAC_POINT = '/Users/runner/work/_temp/hr-walk-0123456789ab-images/XF-PIN-mnt'
  const PROC = [
    'sysfs /sys sysfs rw,nosuid,nodev,noexec,relatime 0 0',
    '/dev/root / ext4 rw,relatime,discard,errors=remount-ro 0 0',
    `/dev/loop9 ${POINT}/inner exfat rw,relatime 0 0`,
    'HilbertRaum-0.1.67-e2e.AppImage /tmp/.mount_Hilber\\040x fuse.HilbertRaum-0.1.67-e2e.AppImage ro,nosuid,nodev,relatime 0 0'
  ]
  it.each<[string, BashOs, string[], string, string | null, RegExp | null]>([
    ['the kernel\u{2019}s exfat on Linux', 'linux', [...PROC, `/dev/loop7 ${POINT} exfat rw,relatime,uid=1001,gid=118,fmask=0022,dmask=0022,iocharset=utf8,errors=remount-ro 0 0`], POINT, 'exfat', null],
    ['FUSE\u{2019}s exFAT on Linux (fuseblk)', 'linux', [...PROC, `/dev/loop7 ${POINT} fuseblk rw,nosuid,nodev,relatime,user_id=0,group_id=0,allow_other 0 0`], POINT, 'fuseblk', /fuseblk, not by the kernel\u{2019}s own exfat driver/u],
    ['two mounts on the point on Linux, FUSE\u{2019}s on top', 'linux', [...PROC, `/dev/loop7 ${POINT} exfat rw 0 0`, `/dev/loop7 ${POINT} fuseblk rw 0 0`], POINT, 'fuseblk', /fuseblk/],
    ['no mount on the point on Linux (only one below it)', 'linux', PROC, POINT, null, /not listed/],
    ['mount\u{2019}s line on macOS', 'darwin', ['/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)', `/dev/disk4s1 on ${MAC_POINT} (exfat, local, nodev, nosuid, noowners, mounted by runner)`], MAC_POINT, 'exfat', null],
    ['mount\u{2019}s line on macOS under /System/Volumes/Data', 'darwin', [`/dev/disk4s1 on /System/Volumes/Data${MAC_POINT} (exfat, local, nodev, nosuid, noowners)`], MAC_POINT, 'exfat', null],
    ['another file system on macOS', 'darwin', [`/dev/disk4s1 on ${MAC_POINT} (msdos, local, nodev, nosuid, noowners)`], MAC_POINT, 'msdos', /msdos/]
  ])('reads %s, and refuses every image row unless the type is exfat', (_, os, lines, point, type, refused) => {
    const seen = mountTypeAt(os, `${lines.join('\n')}\n`, point)
    expect(seen).toBe(type)
    const refusal = driverRefusal(os, seen)
    if (refused === null) expect(refusal).toBeNull()
    else expect(refusal).toMatch(refused)
  })
})

describe('GTK\u{2019}s bookmarks for the Linux many-file pick: written only on a GitHub-hosted Linux runner (P11b T11.6, walk/p11b-6)', () => {
  const hosted: NodeJS.ProcessEnv = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }
  const HOME = '/home/runner'

  it('answers gtk-3.0/bookmarks under XDG_CONFIG_HOME when that is absolute, else under <home>/.config', () => {
    expect(gtkBookmarksFile({ os: 'linux', env: hosted, home: HOME })).toBe(join(HOME, '.config', 'gtk-3.0', 'bookmarks'))
    expect(gtkBookmarksFile({ os: 'linux', env: { ...hosted, XDG_CONFIG_HOME: '/srv/cfg' }, home: HOME })).toBe(join('/srv/cfg', 'gtk-3.0', 'bookmarks'))
    expect(gtkBookmarksFile({ os: 'linux', env: { ...hosted, XDG_CONFIG_HOME: 'cfg' }, home: HOME })).toBe(join(HOME, '.config', 'gtk-3.0', 'bookmarks'))
  })

  it.each<[string, { os: BashOs | null; env: NodeJS.ProcessEnv; home?: string }, RegExp]>([
    ['a person\u{2019}s Linux computer (no GitHub variable at all)', { os: 'linux', env: {} }, /GitHub-hosted runner.*GITHUB_ACTIONS is unset/],
    ['GITHUB_ACTIONS other than true', { os: 'linux', env: { ...hosted, GITHUB_ACTIONS: '1' } }, /GITHUB_ACTIONS is "1"/],
    ['a self-hosted runner (a person\u{2019}s computer)', { os: 'linux', env: { ...hosted, RUNNER_ENVIRONMENT: 'self-hosted' } }, /RUNNER_ENVIRONMENT is self-hosted/],
    ['a runner that does not say it is GitHub-hosted', { os: 'linux', env: { GITHUB_ACTIONS: 'true' } }, /RUNNER_ENVIRONMENT is unset/],
    ['macOS', { os: 'darwin', env: hosted }, /only on the Linux walk host/],
    ['a host that is no bash walk host (Windows)', { os: null, env: hosted }, /only on the Linux walk host/],
    ['a relative home folder', { os: 'linux', env: hosted, home: 'runner' }, /home folder is not an absolute path/]
  ])('refuses by name on %s', (_, o, said) => {
    const ask = (): string => gtkBookmarksFile({ os: o.os, env: o.env, home: o.home ?? HOME })
    expect(ask).toThrow(GuardRefusal)
    expect(ask).toThrow(said)
  })
})

describe('stillRunning: Row.quit counts a process of the app only by its id and its creation time (P11b T11.6 fix 6)', () => {
  // Round 5's PF-AV: 60 s after a quit an id of the quit-start tree answered `process.kill(pid, 0)` again, as conhost.exe
  // 24160 (Windows hands an ended process's id to a new process soon), and the forced kill met the kill rules' guard,
  // which stopped part 6. `quit` and its forced kills now read the tree through this match.
  const proc = (pid: number, name: string, created: number): WinProc => ({ pid, parent: 4, name, path: `C:\\x\\${name}`, command: name, created })

  it('keeps a process listed under its id with its creation time, names one listed with another as reused, and leaves out one not listed', () => {
    const tree = [proc(10, 'HilbertRaum.exe', 1_000), proc(11, 'HilbertRaum.exe', 1_100), proc(12, 'llama-server.exe', 1_200)]
    const now = [proc(10, 'HilbertRaum.exe', 1_000), proc(11, 'conhost.exe', 9_000), proc(99, 'other.exe', 50)]
    expect(stillRunning(tree, now)).toEqual({ running: [now[0]], reused: [now[1]] })
  })

  it('without a creation time on either side, matches by the id and the name', () => {
    const tree = [proc(20, 'tar.exe', 0), proc(21, 'cmd.exe', 2_000)]
    const now = [proc(20, 'TAR.EXE', 3_000), proc(21, 'conhost.exe', 0)]
    expect(stillRunning(tree, now)).toEqual({ running: [now[0]], reused: [now[1]] })
  })
})

describe('the folder one start of the portable app unpacks into, known by its name (P11b, the closing run)', () => {
  // The closing run's EG: Windows named the folder `nsnC.tmp`, the pattern asked for three characters after `ns`, and
  // the row went red on a start that had nothing wrong. About one start in 4,000 gets a number of one hex digit.
  const TAKEN = ['nsnC.tmp', 'nsz84.tmp', 'nsa1F3.tmp', 'nskEF57.tmp']
  const LEFT = ['nsn.tmp', 'nsnC', 'absC.tmp', 'nsnC.tmp.bak', 'nskEF57123.tmp']

  it('takes a number of one to four hex digits, and no other name', () => {
    const temp = tempRoot('walk-ns')
    for (const name of [...TAKEN, ...LEFT]) mkdirSync(join(temp, name, 'app'), { recursive: true })
    expect(nsFolders(temp).sort()).toEqual([...TAKEN].sort())
    const of = (name: string): string | null => nsOf(temp, join(temp, name, 'app', 'HilbertRaum.exe'))
    expect(TAKEN.map(of)).toEqual(TAKEN.map((name) => join(temp, name)))
    expect(LEFT.map(of)).toEqual(LEFT.map(() => null))
  })
})

describe('the travel stick\u{2019}s kept roots: part 8 only, in the stick\u{2019}s walk run folder only, digested as travel-stick.ps1 digests them (P11b T11.0b, A2)', () => {
  const withStick = <T>(value: string | undefined, f: () => T): T => {
    const saved = process.env[STICK_VARIABLE]
    if (value === undefined) delete process.env[STICK_VARIABLE]
    else process.env[STICK_VARIABLE] = value
    try {
      return f()
    } finally {
      if (saved === undefined) delete process.env[STICK_VARIABLE]
      else process.env[STICK_VARIABLE] = saved
    }
  }

  it.each<[string | undefined, string, boolean]>([
    [undefined, '8', false],
    ['', '7', false],
    ['1', '8', true]
  ])(`reads ${KIT_VARIABLE}=%j on part %s as %s`, (value, part, keeps) => {
    expect(kitRequested(part, value)).toBe(keeps)
  })

  it.each<[string, string, RegExp]>([
    ['1', '7', /is part 8.s only/],
    ['1', '0', /is part 8.s only/],
    ['yes', '8', /is 1 or unset/],
    ['1 ', '8', /is 1 or unset/],
    ['true', '8', /is 1 or unset/]
  ])(`refuses ${KIT_VARIABLE}=%j on part %s`, (value, part, why) => {
    expect(() => kitRequested(part, value)).toThrow(GuardRefusal)
    expect(() => kitRequested(part, value)).toThrow(why)
  })

  // A run id no stick holds, on a letter no test writes to: every row is refused before anything is read but its marker.
  const RUN = randomBytes(6).toString('hex')
  const STICK = 'Z:\\HR-P11b\\T11.6'
  function refusesKept(stick: string | undefined, dir: string, why: RegExp): void {
    const keep = (): string => withStick(stick, () => kitPlace('after-engine', dir, RUN))
    expect(keep).toThrow(GuardRefusal)
    expect(keep).toThrow(why)
  }
  it.each<[string, string | undefined, string, RegExp]>([
    ['without the stick\u{2019}s walk folder', undefined, `${STICK}\\${RUN}\\MS-kit`, /a kit root needs HILBERTRAUM_UPDATE_WALK_STICK/],
    ['in the run folder on C: (the final teardown removes it)', STICK, join(realTemp(), `hr-walk-${RUN}`, 'MS-kit'), /the kit root after-engine lies at /],
    ['a folder deeper down', STICK, `${STICK}\\${RUN}\\MS-kit\\x`, /the kit root after-engine lies at /],
    ['the other kit root\u{2019}s folder', STICK, `${STICK}\\${RUN}\\MS-K-kit`, /the kit root after-engine lies at /],
    ['another walk folder on the stick', STICK, `Z:\\HR-P11a\\T11.8\\${RUN}\\MS-kit`, /the kit root after-engine lies at /]
  ])('refuses a kept root %s', (_, stick, dir, why) => refusesKept(stick, dir, why))

  // Windows only: macOS and Linux do not read `Z:\...` as an absolute path, so the place is refused before the marker is read.
  it.runIf(process.platform === 'win32')('refuses a kept root in a run folder without this run\u{2019}s marker', () => {
    refusesKept(STICK, `${STICK}\\${RUN}\\MS-kit`, /holds no marker of run /)
  })

  it('digests a tree as its lines "<path> TAB <sha256, or dir>", sorted by code unit, each ended by LF, and refuses a link', () => {
    const dir = join(tempRoot('walk-kit'), 'root')
    const bytes = { 'a.txt': Buffer.from('alpha\n'), 'b.txt': Buffer.from('beta'), '\u{E4}.txt': Buffer.from('umlaut'), 'B/c.bin': Buffer.from([0, 1, 2]) }
    mkdirSync(join(dir, 'B'), { recursive: true })
    for (const [name, data] of Object.entries(bytes)) writeFileSync(join(dir, ...name.split('/')), data)
    const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex')
    // Ordinal order: TAB before '/', capitals before small letters, 'ä' (U+00E4) after 'z'.
    const lines = ['B\tdir', `B/c.bin\t${sha(bytes['B/c.bin'])}`, `a.txt\t${sha(bytes['a.txt'])}`, `b.txt\t${sha(bytes['b.txt'])}`, `\u{E4}.txt\t${sha(bytes['\u{E4}.txt'])}`]
    const want = sha(Buffer.from(lines.map((l) => `${l}\n`).join(''), 'utf8'))
    expect(treeDigest(dir)).toEqual({ digest: want, files: 4, folders: 1, bytes: 6 + 4 + 6 + 3 })
    // travel-stick.ps1's Get-TreeDigest of this same tree (kit/checks/travel-stick-check.txt).
    expect(want).toBe('4628ebcb8ecd35d46de820c4146729a3f5118bcee92a91114be7160109034796')
    symlinkSync(join(dir, 'B'), join(dir, 'link'), 'junction')
    expect(() => treeDigest(dir)).toThrow(GuardRefusal)
  })
})
