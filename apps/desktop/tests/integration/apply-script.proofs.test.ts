// What this file holds: the C11 proof of j6-done-resume for cmd (a stand-in that passes, ten mutations that fail).
// The update apply scripts' third shared test file (app-update wave P7, T7.10b round 2, split from
// apply-script.test.ts by the orchestrator's item 4 so that each shared file stays at about 30 s on the box). The
// stand-in that does what the case says passes, and each of its ten mutations fails for the reason it names. The rows
// were moved here verbatim: no assertion changed, only the file each row lives in. The rows rounds 3 and 4 added (whose
// an unrecorded start is) moved on to apply-script.recorder.test.ts in round 6 (this file had grown to 34 s on the
// quiet box). The proof infrastructure (the types, the runner, CMD_J6_DONE) is the same text as apply-script.test.ts's;
// that file's header holds the park list and the CI budget.

import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

/** Whether cmd spells a new temp folder by an 8.3 short name of its own (the m-4 mutation needs one that differs). */
function shortNameSkip(): string | null {
  if (process.platform !== 'win32') return 'Windows only'
  const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-shortname-'))
  const r = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/c', 'for %I in ("%HRH_A1%") do @echo %~sI'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HRH_A1: dir } })
  const short = (r.stdout ?? '').trim()
  rmSync(dir, { recursive: true, force: true })
  return short && short.toLowerCase() !== dir.toLowerCase() ? null : "the temp folder's volume makes no 8.3 short names"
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

const CMD_J6_STAGING = 'rmdir /s /q "%R%\\updates\\staging\\1.1.0" 2>nul'

const PROOFS: Proof[] = [
  {
    twin: 'cmd',
    caseId: 'j6-done-resume',
    script: 'apply.cmd',
    text: CMD_J6_DONE,
    mutations: [
      { name: 'a log line without its version field', edits: [[' start os=win32 version=1.1.0 d=', ' start os=win32 d=']], red: /^log line 2: expected "apply-1\.1\.0 \{os\} start os=\{os\} version=1\.1\.0"/ },
      { name: 'the wrong tree: the staged update kept', edits: [['rmdir /s /q "%R%\\updates\\staging\\1.1.0" 2>nul', 'rem the staged update kept']], red: /^after updates\/staging\/1\.1\.0: expected absent/ },
      { name: 'the wrong artifact started', edits: [['start "" "%R%\\HilbertRaum-1.1.0-portable.exe"', 'start "" "%R%\\updates\\previous\\HilbertRaum-1.0.0-portable.exe"']], red: /^started: ".*HilbertRaum-1\.0\.0-portable\.exe", expected <root>\\HilbertRaum-1\.1\.0-portable\.exe/ },
      { name: 'a wrong variable: the root without its trailing backslash', edits: [['set "HILBERTRAUM_DRIVE_ROOT=%R%\\"', 'set "HILBERTRAUM_DRIVE_ROOT=%R%"']], red: /HILBERTRAUM_DRIVE_ROOT ".*" is not the root with one trailing backslash/ },
      { name: 'applying/ left behind', edits: [['rmdir /s /q "%R%\\updates\\applying" & ', '']], red: /^after updates\/applying: expected absent/ },
      // T7.10 review m-2: the lines, the rest and the listings stay judged.
      { name: 'an extra last-result.txt line', edits: [[CMD_J6_STAGING, `${CMD_J6_STAGING}\r\n2>nul (>>"%R%\\updates\\last-result.txt" echo(\r\n)\r\n2>nul (>>"%R%\\updates\\last-result.txt" echo applied 1.1.0 123456)`]], red: /^lastResult: 0 lines expected, 1 appended/ },
      { name: 'a file no key names rewritten', edits: [[CMD_J6_STAGING, `${CMD_J6_STAGING}\r\n>"%R%\\config\\drive.json" echo {"x":1}`]], red: /^rest: config\/drive\.json changed/ },
      { name: 'a stray file left in updates/', edits: [[CMD_J6_STAGING, `${CMD_J6_STAGING}\r\n>"%R%\\updates\\stray.tmp" echo x`]], red: /^after only updates: extra \["stray\.tmp"\]/ },
      // T7.10 review M-1: a second start, made after the first one (judged once every process of the run has ended).
      { name: 'a second app started too', edits: [['start "" "%R%\\HilbertRaum-1.1.0-portable.exe"', 'start "" "%R%\\HilbertRaum-1.1.0-portable.exe" & start "" "%R%\\updates\\previous\\HilbertRaum-1.0.0-portable.exe"']], red: /^started: 2 starts/ },
      // T7.10 review m-4: the root by its 8.3 short name is another spelling, which release 1 (path.resolve) takes for another root.
      {
        name: 'the root by its short name',
        edits: [
          ['(goto) 2>nul & cd /d', 'for %%s in ("%R%") do set "RS=%%~ss"\r\n(goto) 2>nul & cd /d'],
          ['set "HILBERTRAUM_DRIVE_ROOT=%R%\\"', 'set "HILBERTRAUM_DRIVE_ROOT=%RS%\\"']
        ],
        red: /HILBERTRAUM_DRIVE_ROOT ".*" is not the root with one trailing backslash/,
        skip: shortNameSkip()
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
