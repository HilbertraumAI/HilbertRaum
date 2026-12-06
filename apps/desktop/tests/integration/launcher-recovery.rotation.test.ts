// What this file holds: the rows that show the harness's Windows stand-ins after an antivirus scan of the file a run before
// ran (T7.10b rounds 7 and 9, T7.4a STOP-2): the masters' rotation across rows, and the wait between a row's own steps;
// and what a killed run leaves behind (round 11, R-2: the owner records and the sweep, on every system).
// The start files' third shared test file (app-update wave P7, T7.10b round 9, split from launcher-recovery.test.ts by
// the orchestrator's Q-3 so that each stays under about 60 s on CI: that file was 64 s on the quiet box with these rows).
// The rows were moved here verbatim: no assertion changed, only the file each row lives in. The proof infrastructure (the
// types, the runner, CMD_COUNT_ONE, CMD_COUNTER) is the same text as launcher-recovery.test.ts's and
// launcher-recovery.steps.test.ts's; launcher-recovery.test.ts's header holds the CI budget. T7.10b round 11 (the
// re-check's R-2) added the rows on what a killed run leaves behind: the masters' support folder and the case folders.

import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import fs, { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { endProcessWatch, Harness, loadSuite, ownedTempDir, ownerOf, sweepOrphans, type CaseTwin, type Row, type RunResult } from '../helpers/apply-harness'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'

const SUITE = 'start-file-cases'
const suite = loadSuite(SUITE)

// ---------------------------------------------------------------------------------------------------------------------
// The harness can fail (C11): a stand-in start file that does what a case says passes; each mutation of it fails for the
// reason it names. The stand-ins live here, never under launchers/.

interface Mutation {
  name: string
  edits: [string, string][]
  red: RegExp
}
interface Proof {
  twin: CaseTwin
  caseId: string
  /** A hostile root (roots-env.json's id), else the plain root. */
  rootId?: string
  text: string
  mutations: Mutation[]
  /** The proof skips, counted, where the case's own row skips on this host (a link this host cannot make), else runs. */
  hostSkip?: boolean
}

const crlf = (lines: string[]): string => lines.map((l) => `${l}\r\n`).join('')

/**
 * count-1-gives-2 for cmd: the in-flight probe on the root artifact (record 5.6 "In flight, Windows"), then the count
 * (1 gives 2) or, held, counter-skip; the app starts either way (T7.10b round 7's after-exit hold row).
 */
const CMD_COUNT_ONE = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'set "HILBERTRAUM_DRIVE_ROOT=%~dp0"',
  'set "HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests"',
  'set "APP="',
  'for %%f in ("%~dp0HilbertRaum-*-portable.exe") do if not defined APP set "APP=%%f"',
  'set "INFLIGHT="',
  '2>nul (>>"%APP%" (call )) || set "INFLIGHT=1"',
  'if defined INFLIGHT (',
  '  2>nul (>>"%~dp0updates\\update.log" echo(',
  '  )',
  '  2>nul (>>"%~dp0updates\\update.log" echo r1-launcher win32 counter-skip reason=in-flight version=1.1.0 d="%date:"=% %time:"=%")',
  ') else (',
  '  2>nul (>"%~dp0updates\\launch-count.txt" echo 2 1.1.0)',
  '  2>nul (>>"%~dp0updates\\update.log" echo(',
  '  )',
  '  2>nul (>>"%~dp0updates\\update.log" echo r1-launcher win32 counter n=2 version=1.1.0 d="%date:"=% %time:"=%")',
  ')',
  '(',
  '  start "" "%APP%"',
  '  exit /b 0',
  ')'
])

/**
 * The counter for cmd as T7.0e's three-start cases run it (T7.10b round 8): the in-flight probe on the root artifact,
 * the count (none, 1, 2 give 1, 2, 3) and at 3 (ii)'s fallback to the 1.0.0 in previous/; the app starts either way.
 */
const CMD_COUNTER = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'set "HILBERTRAUM_DRIVE_ROOT=%~dp0"',
  'set "HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests"',
  'set "APP="',
  'for %%f in ("%~dp0HilbertRaum-*-portable.exe") do if not defined APP set "APP=%%f"',
  'set "INFLIGHT="',
  '2>nul (>>"%APP%" (call )) || set "INFLIGHT=1"',
  'if defined INFLIGHT goto inflight',
  'set "N=1"',
  'if exist "%~dp0updates\\launch-count.txt" for /f "usebackq tokens=1" %%c in ("%~dp0updates\\launch-count.txt") do (',
  '  if "%%c"=="1" set "N=2"',
  '  if "%%c"=="2" set "N=3"',
  ')',
  '2>nul (>"%~dp0updates\\launch-count.txt" echo %N% 1.1.0)',
  '2>nul (>>"%~dp0updates\\update.log" echo(',
  ')',
  '2>nul (>>"%~dp0updates\\update.log" echo r1-launcher win32 counter n=%N% version=1.1.0 d="%date:"=% %time:"=%")',
  'if not "%N%"=="3" goto start',
  '2>nul (>>"%~dp0updates\\last-result.txt" echo(',
  ')',
  '2>nul (>>"%~dp0updates\\last-result.txt" echo fallback 1.1.0 123456)',
  '>nul 2>nul move /y "%~dp0HilbertRaum-1.1.0-portable.exe" "%~dp0updates\\previous\\HilbertRaum-1.1.0-portable.exe"',
  '>nul 2>nul move /y "%~dp0updates\\previous\\HilbertRaum-1.0.0-portable.exe" "%~dp0HilbertRaum-1.0.0-portable.exe"',
  'del /q "%~dp0updates\\unconfirmed.txt" "%~dp0updates\\launch-count.txt" 2>nul',
  '2>nul (>>"%~dp0updates\\update.log" echo(',
  ')',
  '2>nul (>>"%~dp0updates\\update.log" echo r1-launcher win32 counter-fallback version=1.1.0 d="%date:"=% %time:"=%")',
  'set "APP=%~dp0HilbertRaum-1.0.0-portable.exe"',
  'goto start',
  ':inflight',
  '2>nul (>>"%~dp0updates\\update.log" echo(',
  ')',
  '2>nul (>>"%~dp0updates\\update.log" echo r1-launcher win32 counter-skip reason=in-flight version=1.1.0 d="%date:"=% %time:"=%")',
  ':start',
  'start "" "%APP%"',
  'exit /b 0'
])

let proofHarness: Harness | null = null
afterEach(async () => {
  await proofHarness?.cleanup()
})
afterAll(async () => {
  await proofHarness?.cleanup()
  proofHarness?.dispose()
  // One process watch serves every proof of this file (T7.10 re-check N-4); it ends here.
  await endProcessWatch()
})

async function runStandIn(p: Proof, text: string): Promise<RunResult> {
  const name = suite.drive.twins[p.twin].start ?? ''
  const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-proof-'))
  const path = join(dir, name)
  writeFileSync(path, text, { mode: 0o755 })
  // One harness for every proof of this file, as a row file has one (T7.10 re-check N-4): its node copies, calibration
  // and process watch are made once; each run names its own start file under test. A stand-in's record lands within a
  // second as a rule; the row files' 15 s bounds the wait for every process of a run (T7.10b: under Norton a started
  // stand-in took over 5 s to write its record in 3 of about 60 proof runs on the box, and a proof then read "0 starts").
  proofHarness ??= new Harness({ childMs: testBudgetMs(45_000) - hangBudgetMs(15_000), waitMs: hangBudgetMs(15_000) })
  const root = p.rootId ? suite.roots.names.find((n) => n.id === p.rootId) ?? null : null
  const row: Row = { suite: SUITE, caseId: p.caseId, file: suite.fileOf.get(p.caseId) ?? '', twin: p.twin, root, title: p.caseId, skip: null, box: null }
  return proofHarness.run(row, { [name]: path })
}

// T7.10b round 7 (T7.4a STOP-2), as round 9 ruled it: after a Windows stand-in (a link to its tag's node master) ends,
// an antivirus may scan the file, and every link of that master then reads held to a write-open for up to a second or
// more, so a start's in-flight probe would read "in flight" and skip its count. The rows take each tag's masters in turn
// (MASTERS_PER_TAG), so a row never plants links of the file the row before ran, and only a row's own later starts
// (`steps`) wait until its stand-ins read free. The scan is stood in for by the harness's own `_afterExitHold`: the
// masters a run used held without write sharing for 2 s once its stand-in ended.
describe.skipIf(process.platform !== 'win32')('the stand-ins after an antivirus scan of the file the run before ran (T7.10b rounds 7 and 9, T7.4a STOP-2)', () => {
  it('count-1-gives-2 [cmd] twice: the second row counts at once, its stand-ins links of another master than the first row ran (held 2 s after it ended)', async () => {
    const p: Proof = { twin: 'cmd', caseId: 'count-1-gives-2', text: CMD_COUNT_ONE, mutations: [] }
    proofHarness ??= new Harness({ childMs: testBudgetMs(45_000) - hangBudgetMs(15_000), waitMs: hangBudgetMs(15_000) })
    proofHarness._afterExitHold = { holdMs: 2_000 }
    try {
      const first = await runStandIn(p, p.text)
      expect(first.problems, first.log.join('\n')).toEqual([])
      proofHarness._afterExitHold = null
      const second = await runStandIn(p, p.text)
      expect(second.problems, second.log.join('\n')).toEqual([])
      expect(second.log.some((l) => /waited \d+ ms before the start/.test(l)), second.log.join('\n')).toBe(false)
    } finally {
      proofHarness._afterExitHold = null
    }
  }, testBudgetMs(60_000))

  it('ctr-three-counted-starts-then-fallback [cmd]: each later step waits until the row\'s own stand-ins read free (held 2 s after each step\'s app ended), then counts', async () => {
    const p: Proof = { twin: 'cmd', caseId: 'ctr-three-counted-starts-then-fallback', text: CMD_COUNTER, mutations: [] }
    proofHarness ??= new Harness({ childMs: testBudgetMs(45_000) - hangBudgetMs(15_000), waitMs: hangBudgetMs(15_000) })
    proofHarness._afterExitHold = { holdMs: 2_000 }
    try {
      const r = await runStandIn(p, p.text)
      expect(r.problems, r.log.join('\n')).toEqual([])
      expect(r.log.filter((l) => /waited \d+ ms before the start: .*read held to a write-open/.test(l)), r.log.join('\n')).toHaveLength(2)
    } finally {
      proofHarness._afterExitHold = null
    }
  }, testBudgetMs(90_000))
})

// T7.10b round 11 (the re-check's R-2, the orchestrator's ruling): a row file killed mid-run leaves its support folder
// (the masters: about 87 MB each) and its case folders, and nothing ends them. Each folder the harness makes carries an
// owner record (its process's number and start); the first harness of a process removes the `hilbertraum-apply-*`
// folders whose recorded owner has ended, and never one without a record or with one it cannot read. The sweep rows run
// in scratch parents of their own, never in the temp folder itself.
describe('the folders a killed run leaves behind (T7.10b round 11, R-2)', () => {
  const parents: string[] = []
  afterAll(() => {
    for (const p of parents) fs.rmSync(p, { recursive: true, force: true })
  })
  const scratch = (): string => {
    const p = mkdtempSync(join(tmpdir(), 'hilbertraum-sweeprows-'))
    parents.push(p)
    return p
  }
  /** A folder as a killed run leaves one: a drive with a file in it, and the given owner record (null: none). */
  const left = (parent: string, name: string, record: string | null): string => {
    const d = join(parent, name)
    fs.mkdirSync(join(d, 'drive'), { recursive: true })
    writeFileSync(join(d, 'drive', 'HilbertRaum-1.1.0-portable.exe'), 'stand-in')
    if (record !== null) writeFileSync(join(d, '.hrh-owner'), record)
    return d
  }
  const ownStart = Math.round(Date.now() - process.uptime() * 1000)
  /** A process number that has just ended (a node that ran nothing), with a start a minute ago on record. */
  const endedRecord = (): string => {
    const ended = spawnSync(process.execPath, ['-e', ''], { windowsHide: true })
    return `pid ${ended.pid}\nstart ${Date.now() - 60_000}\n`
  }

  it('writes the owner record into the folders it makes: its support folder, a case folder (this process, its start)', () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const own = ownerOf(hn._supportDir())
      expect(own?.pid).toBe(process.pid)
      expect(Math.abs((own?.start ?? 0) - ownStart)).toBeLessThan(2_000)
      const dir = ownedTempDir(scratch(), 'hilbertraum-apply-case-')
      expect(ownerOf(dir)).toEqual(own)
    } finally {
      hn.dispose()
    }
  })

  it.skipIf(process.platform !== 'win32')('writes the owner record into a case folder as it makes it (count-1-gives-2 [cmd])', async () => {
    const r = await runStandIn({ twin: 'cmd', caseId: 'count-1-gives-2', text: CMD_COUNT_ONE, mutations: [] }, CMD_COUNT_ONE)
    expect(r.problems, r.log.join('\n')).toEqual([])
    expect(ownerOf(r.dir)?.pid).toBe(process.pid)
  }, testBudgetMs(45_000))

  it('removes a folder whose recorded owner has ended, and one whose number names a process started at another time', () => {
    const parent = scratch()
    const ended = left(parent, 'hilbertraum-apply-support-ended', endedRecord())
    const reused = left(parent, 'hilbertraum-apply-ctr-ended-reused', `pid ${process.pid}\nstart ${ownStart - 3_600_000}\n`)
    const r = sweepOrphans([parent])
    expect(r.removed.sort(), JSON.stringify(r)).toEqual([ended, reused].sort())
    expect([existsSync(ended), existsSync(reused)]).toEqual([false, false])
  })

  it('keeps a folder whose recorded owner still runs (this process, and a live child)', async () => {
    const parent = scratch()
    const mine = left(parent, 'hilbertraum-apply-support-mine', `pid ${process.pid}\nstart ${ownStart}\n`)
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true })
    const at = Date.now()
    try {
      await new Promise((res) => setTimeout(res, 300))
      const theirs = left(parent, 'hilbertraum-apply-ctr-live-child', `pid ${child.pid}\nstart ${at}\n`)
      const r = sweepOrphans([parent])
      expect(r.removed, JSON.stringify(r)).toEqual([])
      expect(r.kept.sort()).toEqual([mine, theirs].sort())
      expect([existsSync(mine), existsSync(theirs)]).toEqual([true, true])
    } finally {
      child.kill()
    }
  }, testBudgetMs(30_000))

  it('never touches a folder without a record, or with one it cannot read, or not named as the harness names its own', () => {
    const parent = scratch()
    const none = left(parent, 'hilbertraum-apply-support-none', null)
    const garbled = left(parent, 'hilbertraum-apply-support-garbled', 'pid x\nstart y\n')
    const folderRecord = left(parent, 'hilbertraum-apply-support-folder-record', null)
    fs.mkdirSync(join(folderRecord, '.hrh-owner'))
    const otherName = left(parent, 'someone-else-ended', endedRecord())
    const r = sweepOrphans([parent])
    expect(r.removed, JSON.stringify(r)).toEqual([])
    expect([none, garbled, folderRecord, otherName].map((d) => existsSync(d))).toEqual([true, true, true, true])
  })
})
