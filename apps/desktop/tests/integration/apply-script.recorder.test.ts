// What this file holds: the rows that show the harness telling whose an unrecorded start is (T7.10b rounds 3 and 4).
// The update apply scripts' fifth shared test file (app-update wave P7, T7.10b round 6, split from
// apply-script.proofs.test.ts by the orchestrator's ruling so that each stays under about 60 s on CI; that file was 34 s
// on the quiet box). It holds j6-done-resume for cmd with the stand-in that does what the case says, and three of its
// mutations whose start never records: a start without the harness's recorder, beside a recorded one or alone (N-1),
// and the recorder moved out of NODE_OPTIONS (nit a). It also holds the round-4 rows: an environment the process watch
// cannot read (N-4), and a stand-in that ends by itself before the bound (nit b). The rows were moved here verbatim: no
// assertion changed, only the file each row lives in. The proof infrastructure (the types, the runner, CMD_J6_DONE) is
// the same text as apply-script.proofs.test.ts's; apply-script.test.ts's header holds the park list and the CI budget.

import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { endProcessWatch, Harness, loadSuite, twinSkip, type Case, type CaseTwin, type Row, type RunResult } from '../helpers/apply-harness'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'

const SUITE = 'journal-states'
const suite = loadSuite(SUITE)

// ---------------------------------------------------------------------------------------------------------------------
// The harness can fail (C11): a stand-in script that does what a case says passes; each mutation of it fails, for the
// reason the mutation names. The stand-ins live here, never under launchers/.

interface Mutation {
  name: string
  /** Each replacement must change the stand-in. */
  edits: [string, string][]
  /** A problem the harness must report. */
  red: RegExp
  /** Why this host cannot make the mutation differ (the row is skipped, counted), else null. */
  skip?: string | null
  /** The processes' bound of this run alone (a stand-in that never records is judged at it, not at the file's 15 s). */
  settleMs?: number
}

interface Proof {
  twin: CaseTwin
  caseId: string
  script: 'apply.cmd' | 'apply.sh'
  text: string
  mutations: Mutation[]
  /** A case of the proof's own (a field of the schema read in isolation), held in the loaded suite for the run only. */
  synthetic?: Case
}

const crlf = (lines: string[]): string => lines.map((l) => `${l}\r\n`).join('')

/** j6-done-resume for cmd: the two lines, staging removed, the record's final line (record 5.5 "The new app's start"). */
const CMD_J6_DONE = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'for %%r in ("%~dp0..\\..") do set "R=%%~fr"',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 started by=start-file d="%date:"=% %time:"=%")',
  'rmdir /s /q "%R%\\updates\\staging\\1.1.0" 2>nul',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 start os=win32 version=1.1.0 d="%date:"=% %time:"=%")',
  '(goto) 2>nul & cd /d "%R%" & rmdir /s /q "%R%\\updates\\applying" & set "HILBERTRAUM_DRIVE_ROOT=%R%\\" & set "HILBERTRAUM_MANIFESTS_DIR=%R%\\model-manifests" & start "" "%R%\\HilbertRaum-1.1.0-portable.exe"'
])

const PROOFS: Proof[] = [
  {
    twin: 'cmd',
    caseId: 'j6-done-resume',
    script: 'apply.cmd',
    text: CMD_J6_DONE,
    mutations: [
      // T7.10b round 3 (N-1, the re-check's `extra.cmd` and `noenv.cmd`): a start made without the harness's recorder (the
      // script cleared NODE_OPTIONS, as record 5.4 lets a later apply do) never records; seen running, it fails the run
      // as the script's, beside a recorded start or alone.
      {
        name: 'a second start, made without the recorder',
        edits: [['start "" "%R%\\HilbertRaum-1.1.0-portable.exe"', 'start "" "%R%\\HilbertRaum-1.1.0-portable.exe" & set "NODE_OPTIONS=" & start "" "%R%\\updates\\previous\\HilbertRaum-1.0.0-portable.exe"']],
        red: /^started: updates\\previous\\HilbertRaum-1\.0\.0-portable\.exe \(process \d+\) ended unrecorded: an unrecorded start \(no NODE_OPTIONS record: .*\): the script's$/,
        settleMs: hangBudgetMs(2_000)
      },
      {
        name: 'the only start made without the recorder',
        edits: [['start "" "%R%\\HilbertRaum-1.1.0-portable.exe"', 'set "NODE_OPTIONS=" & start "" "%R%\\HilbertRaum-1.1.0-portable.exe"']],
        red: /^started: HilbertRaum-1\.1\.0-portable\.exe \(process \d+\) ended unrecorded: an unrecorded start \(no NODE_OPTIONS record: .*\): the script's$/,
        settleMs: hangBudgetMs(2_000)
      },
      // T7.10b round 4 (nit a): the recorder's path kept in another variable, NODE_OPTIONS emptied: only NODE_OPTIONS's
      // value tells a stand-in carrying its recorder, so this start ran without it (the script's), never "still starting".
      {
        name: 'the recorder moved out of NODE_OPTIONS',
        edits: [['start "" "%R%\\HilbertRaum-1.1.0-portable.exe"', 'set "HRH_KEPT=%NODE_OPTIONS%" & set "NODE_OPTIONS=" & start "" "%R%\\HilbertRaum-1.1.0-portable.exe"']],
        red: /^started: HilbertRaum-1\.1\.0-portable\.exe \(process \d+\) ended unrecorded: an unrecorded start \(no NODE_OPTIONS record: it ran without the harness's recorder\): the script's$/,
        settleMs: hangBudgetMs(2_000)
      }
    ]
  }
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

async function runStandIn(p: Proof, text: string, settleMs?: number, envFault?: string): Promise<RunResult> {
  const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-proof-'))
  const path = join(dir, p.script)
  writeFileSync(path, text, { mode: 0o755 })
  // One harness for every proof of this file, as a row file has one (T7.10 re-check N-4): its node copies, calibration
  // and process watch are made once; each run names its own script under test.
  // The row files' wait (15 s): under Norton a started stand-in (a node copy) took over 5 s to write its record in 3 of
  // about 60 proof runs (T7.10b), and the proofs then read "0 starts".
  proofHarness ??= new Harness({ childMs: testBudgetMs(45_000) - hangBudgetMs(15_000), waitMs: hangBudgetMs(15_000) })
  // A proof of the harness's own reading of a field may run a case of its own, held in the loaded suite for the run only.
  if (p.synthetic) {
    suite.cases.set(p.synthetic.id, p.synthetic)
    suite.fileOf.set(p.synthetic.id, 'synthetic')
  }
  try {
    const row: Row = { suite: SUITE, caseId: p.caseId, file: suite.fileOf.get(p.caseId) ?? '', twin: p.twin, root: null, title: p.caseId, skip: null, box: null }
    return await proofHarness.run(row, { [p.script]: path }, { ...(settleMs === undefined ? {} : { settleMs }), ...(envFault === undefined ? {} : { envFault }) })
  } finally {
    if (p.synthetic) {
      suite.cases.delete(p.synthetic.id)
      suite.fileOf.delete(p.synthetic.id)
    }
  }
}

for (const p of PROOFS) {
  describe.skipIf(twinSkip(SUITE, p.twin) !== null)(`the harness fails a script that does not do what ${p.caseId} says [${p.twin}]`, () => {
    it(
      `${p.caseId} [${p.twin}]: a stand-in that does what the case says passes`,
      async () => {
        const r = await runStandIn(p, p.text)
        expect(r.problems, r.log.join('\n')).toEqual([])
      },
      testBudgetMs(45_000)
    )
    for (const m of p.mutations) if (m.skip) it.skip(`${p.caseId} [${p.twin}]: mutated (${m.name}), the stand-in fails (skipped: ${m.skip})`, () => undefined)
    it.each(p.mutations.filter((m) => !m.skip).map((m) => [m.name, m] as const))(
      `${p.caseId} [${p.twin}]: mutated (%s), the stand-in fails`,
      async (_, m) => {
        let text = p.text
        for (const [from, to] of m.edits) {
          if (text.includes(from)) text = text.split(from).join(to)
        }
        expect(text, 'the mutation changes the stand-in').not.toBe(p.text)
        const r = await runStandIn(p, text, m.settleMs)
        expect(r.problems.some((x) => m.red.test(x)), `expected a problem matching ${m.red}, got:\n${r.problems.join('\n')}`).toBe(true)
      },
      testBudgetMs(45_000)
    )
  })
}

// T7.10b round 4: how a stand-in that never recorded is told (the re-check's N-4 and nit b). Each stand-in here holds
// its recorder back behind a `--require` of its own that spins first (as the slow-start row of apply-script.test.ts
// does), so the process watch sees it running.
describe.skipIf(process.platform !== 'win32')('the harness tells whose an unrecorded start is from the stand-in itself (T7.10b round 4)', () => {
  const start = 'start "" "%R%\\HilbertRaum-1.1.0-portable.exe"'
  const j6 = (text: string): Proof => ({ twin: 'cmd', caseId: 'j6-done-resume', script: 'apply.cmd', text, mutations: [] })
  /** A module that spins `ms` first, as NODE_OPTIONS names it. */
  const spin = (dir: string, name: string, ms: number): string => {
    const f = join(dir, name)
    writeFileSync(f, `'use strict'\nconst t = Date.now()\nwhile (Date.now() - t < ${ms}) {}\n`)
    return f.split(sep).join('/')
  }

  it(
    "N-4: an environment the watch cannot read is no reason to stop waiting, and its start is named unreadable, neither the script's nor the harness's",
    async () => {
      // The run's processes' bound: 2 s. The right start records 2 s past it (waited for, as a stand-in carrying its
      // recorder is); the second, made without HRH_REC, ends after 2.5 s with no record. Every read fails (the fault).
      const settleMs = hangBudgetMs(2_000)
      const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-envread-'))
      try {
        const slow = spin(dir, 'slow.cjs', settleMs + 2_000)
        const brief = spin(dir, 'brief.cjs', hangBudgetMs(2_500))
        const text = CMD_J6_DONE.replace(start, `set "NODE_OPTIONS=--require "${slow}" %NODE_OPTIONS%" & ${start} & set "HRH_REC=" & set "NODE_OPTIONS=--require "${brief}" %NODE_OPTIONS%" & start "" "%R%\\updates\\previous\\HilbertRaum-1.0.0-portable.exe"`)
        expect(text).not.toBe(CMD_J6_DONE)
        const r = await runStandIn(j6(text), text, settleMs, 'the harness row N-4: this read is made to fail')
        expect(r.problems, r.log.join('\n')).toEqual([
          expect.stringMatching(/^started: updates\\previous\\HilbertRaum-1\.0\.0-portable\.exe \(process \d+\) ended unrecorded: environment unreadable: the harness row N-4: this read is made to fail \(whether it carried its recorder cannot be told\)$/)
        ])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    testBudgetMs(60_000)
  )

  it(
    "nit b: a stand-in seen carrying its recorder that ends by itself before the bound, unrecorded, is the script's, never still starting",
    async () => {
      // HRH_REC dropped: the recorder, run after 2.5 s, writes nothing and exits, long before the file's 15 s bound.
      const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-envread-'))
      try {
        const brief = spin(dir, 'brief.cjs', hangBudgetMs(2_500))
        const text = CMD_J6_DONE.replace(start, `set "HRH_REC=" & set "NODE_OPTIONS=--require "${brief}" %NODE_OPTIONS%" & ${start}`)
        expect(text).not.toBe(CMD_J6_DONE)
        const r = await runStandIn(j6(text), text)
        const red = /^started: HilbertRaum-1\.1\.0-portable\.exe \(process \d+\) ended unrecorded: an unrecorded start \(no NODE_OPTIONS record: it carried its recorder and ended before the bound without a record\): the script's$/
        expect(r.problems.some((x) => red.test(x)), `expected a problem matching ${red}, got:\n${r.problems.join('\n')}`).toBe(true)
        expect(r.problems.filter((x) => x.includes('still starting')), r.problems.join('\n')).toEqual([])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    testBudgetMs(45_000)
  )
})
