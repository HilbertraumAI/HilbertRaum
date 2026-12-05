// What this file holds: T7.0e's three-start rows of the harness itself (T7.10b round 8): one start after the other, each
// app slow to record (S5), and another Kit's app running outside the drive across three starts (S4's proof). The start
// files' second shared test file (app-update wave P7, T7.10b round 9, split from launcher-recovery.test.ts by the
// orchestrator's Q-3 so that each stays under about 60 s on CI: that file was 64 s on the quiet box with these rows).
// The rows were moved here verbatim: no assertion changed, only the file each row lives in. The proof infrastructure (the
// types, the runner, the proofs' loop, CMD_COUNTER) is the same text as launcher-recovery.test.ts's and
// launcher-recovery.rotation.test.ts's; launcher-recovery.test.ts's header holds the CI budget.

import { afterAll, afterEach, describe, expect, it } from 'vitest'
import fs, { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { endProcessWatch, Harness, loadSuite, rowsFor, twinSkip, type CaseTwin, type Row, type RunResult } from '../helpers/apply-harness'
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

const PROOFS: Proof[] = [
  // T7.10b round 8 (T7.0e S4): another Kit's exe in the outside folder, held by its own app for every start: it holds
  // nothing of this drive, so the three starts count and the third falls back; the outside folder stays as planted.
  { twin: 'cmd', caseId: 'ctr-another-kit-running-three-starts', text: CMD_COUNTER, mutations: [] }
]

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

/** The case row's own skip reason on this host, for a proof that asks for it (`hostSkip`), else null. */
const caseSkip = (p: Proof): string | null => {
  if (!p.hostSkip) return null
  return rowsFor(SUITE, p.twin === 'cmd' ? 'cmd' : 'sh', [suite.fileOf.get(p.caseId) ?? '']).find((r) => r.caseId === p.caseId && r.twin === p.twin && r.root === null)?.skip ?? null
}

for (const p of PROOFS) {
  const where = `${p.caseId} [${p.twin}]${p.rootId ? ` root=${p.rootId}` : ''}`
  describe.skipIf(twinSkip(SUITE, p.twin) !== null || caseSkip(p) !== null)(`the harness fails a start file that does not do what ${where} says`, () => {
    it(
      `${where}: a stand-in that does what the case says passes`,
      async () => {
        const r = await runStandIn(p, p.text)
        expect(r.problems, r.log.join('\n')).toEqual([])
      },
      testBudgetMs(45_000)
    )
    if (p.mutations.length > 0) {
      it.each(p.mutations.map((m) => [m.name, m] as const))(
        `${where}: mutated (%s), the stand-in fails`,
        async (_, m) => {
          let text = p.text
          for (const [from, to] of m.edits) text = text.split(from).join(to)
          expect(text, 'the mutation changes the stand-in').not.toBe(p.text)
          const r = await runStandIn(p, text)
          expect(r.problems.some((x) => m.red.test(x)), `expected a problem matching ${m.red}, got:\n${r.problems.join('\n')}`).toBe(true)
        },
        testBudgetMs(45_000)
      )
    }
  })
}

// T7.10b round 8 (T7.0e S5): in `steps`, the next start begins only after the app the previous step started has ended.
// Each step's app here holds its record back 0.8 s (a `--require` that sleeps first), so a step that did not wait for it
// would read no record of it (and would end it unrecorded at its bound). The stand-in has no in-flight probe: on the
// box an antivirus scan of the artifact after an app's exit can still begin after the harness's wait (T7.10b round 8's
// report), and this row is about the wait for the app, not about the probe.
describe.skipIf(process.platform !== 'win32')('one start after the other: the next step waits for the app the step before started (T7.10b round 8, T7.0e S5)', () => {
  it('ctr-three-counted-starts-then-fallback [cmd]: three starts, each app 0.8 s slow to record, count 1, 2 and fall back at 3', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-slowapp-'))
    try {
      const spin = join(dir, 'sleep.cjs')
      writeFileSync(spin, `'use strict'\nAtomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${hangBudgetMs(800)})\n`)
      const text = CMD_COUNTER.replace('2>nul (>>"%APP%" (call )) || set "INFLIGHT=1"', 'rem no in-flight probe in this row').replace('\r\nstart "" "%APP%"\r\n', `\r\nset "NODE_OPTIONS=--require "${spin.split(sep).join('/')}" %NODE_OPTIONS%"\r\nstart "" "%APP%"\r\n`)
      expect(text).not.toContain('(call )')
      expect(text).toContain('--require')
      const r = await runStandIn({ twin: 'cmd', caseId: 'ctr-three-counted-starts-then-fallback', text, mutations: [] }, text)
      expect(r.problems, r.log.join('\n')).toEqual([])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, testBudgetMs(90_000))
})
