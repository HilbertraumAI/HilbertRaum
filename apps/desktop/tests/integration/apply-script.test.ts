// The update apply scripts' shared test file (app-update wave P7, T7.10; record docs/app-updates.md 5.5, table B.5; plan
// P7 "Tests"; W-21). The goldens are T7.0b's `tests/fixtures/updates/journal-states/`, written from the record alone; the
// harness (`tests/helpers/apply-harness.ts`) builds each case's drive, starts `apply.cmd` or `apply.sh` as the record
// starts it, and holds the end against the case. The rows that run the real scripts are the per-twin row files
// (`apply-script.cmd*.test.ts` for T7.2, `apply-script.sh*.test.ts` for T7.3), pending until each task turns its files
// on; this file holds the harness's own rows: that it reads every case, that its expected last-result.txt lines are ones
// release 1's reader counts, and that it fails a script that does not do what a case says (C11's mutation proof).
//
// THE PARK LIST (CF-20; Δ-93 row 12). Where a running apply can be held, by the harness's own means, so a row can look
// at the drive mid-run (the `park` event, schema.md) and the kill-point matrix can kill it there:
// - apply.cmd (Windows), only at the three steps that have a retry of their own, each parked by a file the harness holds
//   (`Harness.hold`, a PowerShell holder that prints its ready line before the script starts; never a sleep):
//   (1) the J1 probe wait: a root artifact of win32 held with read sharing (the app's own hold): the write-open probe
//       reads "held" and the script loops its `budget x 250` attempts (`held: share read`);
//   (2) the first out-move: that artifact held with read and write sharing and no delete sharing: the probe reads
//       "free" and the move's bounded retry loops (`park: first-out-move`, the S-b cases `j2-journal-as-written-*`);
//   (3) the start-file replacement: `Start HilbertRaum.cmd` held without delete sharing: its rename retries 500 attempts
//       (`fwd-start-file-rename-bound-runs-out`).
//   cmd's `move` and `ren` are built-ins that no PATH stub reaches, and nothing may query the Restart Manager about a
//   running script (record 5.5 cmd rule (g)), so no other step of apply.cmd parks.
// - apply.sh (macOS, Linux), at any move: apply.sh finds `mv` through PATH and runs it as `command mv` (record 5.5
//   "apply.sh: preamble, options, signals, PATH"), so a stub of `mv` first on PATH (`writeBashStub(…, { park: true })`)
//   holds the first move of a root artifact into updates/previous at a gate file until the row ends it; the same gate
//   in a stub can hold any other named move. And at any command: a harness-side `BASH_ENV` file that sets
//   `set -o functrace` and a `DEBUG` trap waiting at a named command (apply.sh's body is one function, which a DEBUG
//   trap reaches only with functrace). The hand-off's deny list drops BASH_ENV, so that trap parks only an apply a start
//   file's rule 1 resumes (which inherits the environment unfiltered): the harness's `rule1` spawn.
// - Every other state is reached by a resume from its fixture, never by a park: J0 and J1 (`j0-*`, `j1-*`), J2
//   (`j2-resume`), J3 (`j3-*` and the cross-os fixtures), J4, J4 saved, J5, J6 (`j4-*`, `j5-*`, `j6-*`), `done`
//   (`j6-done-*`, `done-after-*`), `timeout` (`timeout-state-*`), and `applying/` holding only the scripts
//   (`nothing-only-scripts-*`). On Windows a kill "after moving in" cannot be parked at all (CF-20): the state that kill
//   leaves is a fixture, and the row resumes it.
//
// THE CI BUDGET (plan P7 "Tests": about 60 s per new script file on the windows leg). Measured on the box (DESKTOPDIT,
// Norton on) with this file's stand-ins: a cmd row with a start about 1 s (j6-done-resume: build 30 ms, run 350 ms, the
// started stand-in's record and the wait for every process of the run about 600 ms), one without about 0.4 s; the sh
// twin under WSL about 0.1 s. Estimated for the real script (CI's windows runner taken as twice as slow): a `budget 1`
// timeout row adds 250 attempts of T7.2's loop (3 s at 12 ms an attempt), and a row whose handoff.txt or journal.txt
// exists without a usable value adds the record's three reads over 500 attempts (6 s; record 5.3 "An open journal"):
// handoff.json holds 17 such cases, journal-file.json 16. So the cmd rows are split into round-robin parts (`ROW_FILES`
// in tests/helpers/apply-harness-rows.ts). Rows that run on CI, and the estimate per file on CI (T7.10 review m-8):
//   apply-script.cmd: states 17 + 17 rows (about 40 s each), cross-os 4 (10 s), ends 17 + 16 (40 s each), handoff
//     8 + 7 + 7 + 6 (about 60 s each; 9 `needs: slow` budget rows box-only), journal-file 6 + 5 + 5 + 5 (60 s each),
//     apply 17 + 17 (45 s each), lock-args 17 (15 s), roots 23 (50 s): 194 rows, about 13.5 minutes;
//   launcher-recovery.cmd (that file's header): rules 20 + 20 (40 s each), counter 25 + 25 + 24 (50 s each), env 7
//     (15 s), roots 23 (50 s): 144 rows, about 5 minutes.
// The two shared files themselves run on every windows leg (ungated): one harness and one process watch per file
// (T7.10 re-check N-4), measured on the box at 25 to 27 s (this file) and 19 to 21 s (launcher-recovery.test.ts), so
// about 50 to 55 s and 40 s on CI's runner. About 18.5 minutes of cmd rows in all, which vitest's shards split by file: about 9 minutes a windows shard, over its
// two forks about 4.5 to 5 minutes of wall clock added to a Test step of 221 to 239 s (ci.yml, #458). The owner's call
// (Q1, 2026-12-01, "Node 24 only, 3rd shard later"): the cmd row files run on the Node 24 windows legs only and skip
// under Node 22 with a counted reason (`nodeGate` in apply-harness-rows.ts: "cmd rows run on the Node 24 windows legs
// only, owner 2026-12-01"); cmd.exe is the same under both Node lines, and this file's own rows stay on every leg.
// ci.yml is unchanged. Open: whether a third windows shard is added is decided once T7.2's files have a measured CI run
// (the ledger's open item); T7.2 measures its files and raises a part count in ROW_FILES where one runs over. The sh
// files skip on the windows leg (but args-other-system, Git Bash); on ubuntu and macOS a bash row is well under a
// second, an unusable-file row 2 s. The hostile roots (29 names by 6 scenarios) run on CI as a fixed subset in which
// every root stands once and every scenario at least once (root i with scenario i mod 6, per twin: 23 cmd rows, 29 sh
// rows); the full product runs only under HILBERTRAUM_APPLY_BOX=1 (`apply-script.*.roots.test.ts`).
//
// WHAT THE CMD STAND-IN DOES NOT JUDGE (T7.10 review m-3): the CE-1 order of the final line (applying/ removed before the
// new app starts). The Windows stand-in's recorder looks for updates/applying when its JavaScript starts, tens of
// milliseconds after `start` made the process, so a final line that starts the app first and removes the folder after
// passes here. T7.2's box row under LockBatchFilesWhenInUse = 1 is its check (spike 10b: apply.cmd stays behind then).
//
// To run one case alone: `npx vitest run tests/integration/apply-script.cmd.test.ts -t "j0-app"` once the file is on;
// outside vitest (and for the sh twin, which needs Linux: WSL on the box), the harness's command line:
// `node apps/desktop/tests/helpers/apply-harness.ts run journal-states j0-app sh --script apply.sh=<path>`.

import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readLastValidLine } from '../../src/main/services/updates/last-result'
import { NODE_STAGING_FS } from '../../src/main/services/updates/staging'
import {
  endProcessWatch,
  Harness,
  host,
  KEYS_BY_PLACE,
  keysOfCase,
  lintCase,
  loadSuite,
  removeDrive,
  rowsFor,
  SHARE_OF_FAULT,
  SHARE_OF_HELD,
  stepsOf,
  treeKill,
  twinSkip,
  writeBashStub,
  type Case,
  type CaseTwin,
  type Host,
  type Row,
  type RunResult
} from '../helpers/apply-harness'
import { CMD_NODE_GATE, nodeGate, ROW_FILES, rowsOf } from '../helpers/apply-harness-rows'
import { hangBudgetMs, testBudgetMs, until, within } from '../helpers/hang-budget'

const SUITE = 'journal-states'
const suite = loadSuite(SUITE)
const INTEGRATION = __dirname

describe('the journal goldens, as the harness reads them', () => {
  it('reads every case for every one of its twins: bases, entries, stand-ins, placeholders, byTwin keys', () => {
    const problems = [...suite.cases.values()].flatMap((c) => c.twins.flatMap((twin) => lintCase(suite, c, twin)))
    expect(problems).toEqual([])
    // PROVENANCE.md's count, repeated on purpose: it fails a loader that drops a case file (the lint above would pass).
    expect(suite.cases.size).toBe(209)
  })

  it('gives every case of every twin exactly one row file, and every row file registers its own rows', () => {
    const files = Object.entries(ROW_FILES).filter(([, spec]) => spec.suite === SUITE)
    for (const [name] of files) expect(readFileSync(join(INTEGRATION, name), 'utf8'), name).toContain(`registerRows('${name}'`)
    for (const script of ['cmd', 'sh'] as const) expect(files.filter(([, s]) => s.script === script && s.files === 'roots'), `${script}: one roots file`).toHaveLength(1)
    // Every case and twin of the folder is a row of exactly one file.
    const titles = files.filter(([, s]) => s.files !== 'roots').flatMap(([, s]) => rowsOf(s).map((r) => `${r.caseId} [${r.twin}]`))
    expect(new Set(titles).size).toBe(titles.length)
    expect(titles).toHaveLength([...suite.cases.values()].reduce((n, c) => n + c.twins.length, 0))
    // PROVENANCE.md's 575 case-and-twin runs, repeated on purpose: it fails a loader that drops a case file.
    expect(titles).toHaveLength(575)
  })

  it("skips every cmd row file on Windows under a Node older than 24, with the owner's reason, and nothing else (Q1)", () => {
    for (const [name, spec] of Object.entries(ROW_FILES)) {
      const cmd = spec.script === 'cmd'
      expect(nodeGate(spec, 'v22.12.0', 'win32'), name).toBe(cmd ? CMD_NODE_GATE : null)
      expect(nodeGate(spec, 'v24.0.0', 'win32'), name).toBeNull()
      expect(nodeGate(spec, 'v22.12.0', 'linux'), name).toBeNull()
    }
    expect(CMD_NODE_GATE).toBe('cmd rows run on the Node 24 windows legs only, owner 2026-12-01')
  })

  it('lists in ROW_FILES every row file on disk (a row file outside the table would register nothing it is checked for)', () => {
    const onDisk = readdirSync(INTEGRATION).filter((f) => /^(apply-script|launcher-recovery)\..+\.test\.ts$/.test(f))
    expect(onDisk.filter((f) => !(f in ROW_FILES)).sort()).toEqual([])
    expect(Object.keys(ROW_FILES).filter((f) => !onDisk.includes(f))).toEqual([])
  })

  // T7.10 review m-1: a golden key the harness does not read would change nothing in silence; the lint names it, and the
  // harness's list of keys by place is exactly the keys both folders' goldens use (no key it reads goes unused, none missed).
  it("holds the harness's key lists by place (KEYS_BY_PLACE) equal to the keys the goldens of both folders use", () => {
    const used: Record<string, Set<string>> = {}
    for (const s of [suite, loadSuite('start-file-cases')]) {
      for (const c of s.cases.values()) keysOfCase(s, c, (place, key) => void (used[place] ??= new Set()).add(key))
    }
    const sorted = (m: Record<string, Iterable<string>>): Record<string, string[]> => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v].sort()]).sort(([a], [b]) => (a < b ? -1 : 1)))
    expect(sorted(used)).toEqual(sorted(KEYS_BY_PLACE))
  })

  it.each([
    ['the case', (c: Case): void => void Object.assign(c, { retries: 2 }), /unknown key retries in case$/],
    ['its event', (c: Case): void => void Object.assign(c.event ?? {}, { delay: '1s' }), /unknown key delay in event$/],
    ['its after', (c: Case): void => void Object.assign(c.expect?.after ?? {}, { newRule: true }), /unknown key newRule in after$/],
    ['a path of its after', (c: Case): void => void Object.assign(Object.values(c.expect?.after?.paths ?? {})[0] ?? {}, { mode: '0644' }), /unknown key mode in pathExpect$/]
  ] as const)('reports a key the harness does not read in %s (T7.10 review m-1)', (_, add, red) => {
    const own = [...suite.cases.values()].find((c) => c.event && c.expect?.after && Object.keys(c.expect.after.paths ?? {}).length > 0)
    if (!own) throw new Error('no case with its own event and after paths')
    const copy = structuredClone(own)
    expect(lintCase(suite, copy, copy.twins[0])).toEqual([])
    add(copy)
    expect(lintCase(suite, copy, copy.twins[0]).some((p) => red.test(p)), lintCase(suite, copy, copy.twins[0]).join('\n')).toBe(true)
  })

  // T7.10 review M-2: the no-bash case's own host is one with /bin/sh and no bash (S-c's box row); a modelled Linux host.
  it('lets the no-bash row run, box-only, on a host with /bin/sh and no bash, and skips it where bash is or no /bin/sh (M-2)', () => {
    const linux: Host = { ...host(), os: 'linux', uname: 'Linux', isRoot: false, symlinks: true, foldsCase: false }
    const noBashRow = (h: Host): Row | undefined => rowsFor(SUITE, 'sh', ['lock-args.json'], h).find((r) => r.caseId === 'no-bash' && r.twin === 'sh')
    const without = noBashRow({ ...linux, bash: null, binBash: false, usrBinBash: false, sh: true, shIsNotBash: true })
    expect(without?.skip ?? null).toBeNull()
    expect(without?.box).toMatch(/needs a host with no bash/)
    expect(noBashRow({ ...linux, bash: '/bin/bash', binBash: true, usrBinBash: false, sh: true })?.skip).toMatch(/this host has bash/)
    expect(noBashRow({ ...linux, bash: null, binBash: false, usrBinBash: false, sh: false })?.skip).toMatch(/no \/bin\/sh/)
  })

  it('runs the hostile roots on CI as a subset in which every root stands once and every scenario at least once', () => {
    for (const script of ['cmd', 'sh'] as const) {
      const rows = rowsOf({ suite: SUITE, script, files: 'roots' })
      const ci = rows.filter((r) => r.box === null || !r.box.includes('full product'))
      for (const twin of new Set(rows.map((r) => r.twin))) {
        const mine = ci.filter((r) => r.twin === twin)
        const names = suite.roots.names.filter((n) => n.twins.includes(twin))
        expect(mine.map((r) => r.root?.id).sort(), `${twin}: each root once`).toEqual(names.map((n) => n.id).sort())
        const scenarios = suite.roots.scenarios.filter((s) => suite.cases.get(s)?.twins.includes(twin))
        expect(new Set(mine.map((r) => r.caseId)), `${twin}: every scenario`).toEqual(new Set(scenarios))
      }
      // The full product is every root by every scenario of the root's twins.
      const product = suite.roots.names.reduce((n, root) => n + root.twins.filter((t) => rows.some((r) => r.twin === t)).length * suite.roots.scenarios.length, 0)
      expect(rows.length, `${script}: the full product`).toBe(product)
    }
  })

  it('expects only last-result.txt lines that release 1 reads as valid (last-result.ts)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-lastresult-'))
    const problems: string[] = []
    let n = 0
    for (const c of suite.cases.values()) {
      for (const step of stepsOf(suite, c)) {
        for (const e of step.expect.lastResult ?? []) {
          const line = (typeof e === 'string' ? e : e.line).replace(/<token>/g, '314159265358')
          const file = join(dir, `l${n++}.txt`)
          writeFileSync(file, `\n${line}\n`)
          const read = await readLastValidLine(file, NODE_STAGING_FS, process.platform)
          const valid = read !== null && `${read.code} ${read.version} ${read.token}` === line.split(/\s+/).slice(0, 3).join(' ')
          if (valid !== (typeof e === 'string' || e.readerValid !== false)) problems.push(`${c.id}: ${line} reads as ${valid ? 'valid' : 'not valid'}`)
        }
      }
    }
    expect(problems).toEqual([])
    expect(n).toBeGreaterThan(50)
  })
})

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
}

const crlf = (lines: string[]): string => lines.map((l) => `${l}\r\n`).join('')
const lf = (lines: string[]): string => lines.map((l) => `${l}\n`).join('')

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

/**
 * j2-journal-as-written-forward for cmd: what record 5.5 has apply.cmd do up to its first out-move (the probe free, the
 * journal, unconfirmed.txt), then that move retried by existence with a `for /l` delay, as the parked case needs.
 */
const CMD_PARK_FORWARD = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'for %%r in ("%~dp0..\\..") do set "R=%%~fr"',
  '>"%~dp0started" type nul',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 started by=app d="%date:"=% %time:"=%")',
  '2>nul del /q "%~dp0launch-1"',
  '2>nul del /q "%~dp0finish-1"',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 waited attempts=0 d="%date:"=% %time:"=%")',
  '>"%~dp0journal.tmp" (',
  '  echo journal 1',
  '  echo version 1.1.0',
  '  echo mode forward',
  '  echo to 1.1.0',
  '  echo from-win32 1.0.0',
  '  echo from-darwin 1.0.0',
  '  echo from-linux 1.0.0',
  ')',
  '>nul move /y "%~dp0journal.tmp" "%~dp0journal.txt"',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 journal mode=forward to=1.1.0 d="%date:"=% %time:"=%")',
  '>"%R%\\updates\\unconfirmed.tmp" echo 1.1.0 %RANDOM%%RANDOM%%RANDOM%',
  '>nul move /y "%R%\\updates\\unconfirmed.tmp" "%R%\\updates\\unconfirmed.txt"',
  'if not exist "%R%\\updates\\previous\\" mkdir "%R%\\updates\\previous"',
  'for /l %%n in (1,1,3000) do if exist "%R%\\HilbertRaum-1.0.0-portable.exe" (',
  '  >nul 2>nul move /y "%R%\\HilbertRaum-1.0.0-portable.exe" "%R%\\updates\\previous\\HilbertRaum-1.0.0-portable.exe"',
  '  for /l %%i in (1,1,20000) do rem',
  ')',
  'exit /b 0'
])

const SH_J6_STAGING = 'rm -rf "$R/updates/staging/1.1.0"'

/** j6-done-resume for sh and command: the same, with the record's bash final step (exec on Linux, open on macOS). */
const SH_J6_DONE = lf([
  '#!/bin/sh',
  'R=$(cd "$(dirname "$0")/../.." && pwd)',
  'case "$(uname -s)" in Darwin) OS=darwin ;; *) OS=linux ;; esac',
  'log() { printf \'\\n%s t=%s\\n\' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$R/updates/update.log"; }',
  'log "apply-1.1.0 $OS started by=start-file"',
  'rm -rf "$R/updates/staging/1.1.0"',
  'log "apply-1.1.0 $OS start os=$OS version=1.1.0"',
  'cd "$R" || exit 1',
  'export HILBERTRAUM_DRIVE_ROOT="$R"',
  'export HILBERTRAUM_MANIFESTS_DIR="$R/model-manifests"',
  'if [ "$OS" = darwin ]; then exec /bin/bash -c \'rm -rf "$1"; open "$2"\' apply-final "$R/updates/applying" "$R/Start HilbertRaum.command"; fi',
  'exec /bin/bash -c \'rm -rf "$1"; exec "$2"\' apply-final "$R/updates/applying" "$R/HilbertRaum-1.1.0.AppImage"'
])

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
  },
  {
    // The S-b park (record 5.5 "Wait, Windows": the first out-move's bounded retry), up to the first out-move as record 5.5
    // has apply.cmd do it (T7.10 review M-3; the reviewer's park-forward.cmd).
    twin: 'cmd',
    caseId: 'j2-journal-as-written-forward',
    script: 'apply.cmd',
    text: CMD_PARK_FORWARD,
    // The review's park-forward-no-retry.cmd, kept running a while after it gave the move up, so the drive matches the
    // case while it still runs (the review's passing order; one that ends first fails as "the parked script ended").
    mutations: [
      {
        name: 'the first out-move tried once, no retry, then idle until it ends',
        edits: [
          ['for /l %%n in (1,1,3000) do', 'for /l %%n in (1,1,1) do'],
          ['exit /b 0', 'for /l %%i in (1,1,1000000) do rem\r\nexit /b 0']
        ],
        red: /^park: the hold was released, and HilbertRaum-1\.0\.0-portable\.exe never reached updates\/previous\//
      }
    ]
  },
  {
    twin: 'cmd',
    caseId: 'args-word',
    script: 'apply.cmd',
    text: crlf(['@echo off', 'exit /b 0']),
    mutations: [{ name: 'the exit code', edits: [['exit /b 0', 'exit /b 1']], red: /^exit: 1, expected 0$/ }]
  },
  ...(['sh', 'command'] as const).map(
    (twin): Proof => ({
      twin,
      caseId: 'j6-done-resume',
      script: 'apply.sh',
      text: SH_J6_DONE,
      mutations: [
        { name: 'a log line without its version field', edits: [['start os=$OS version=1.1.0"', 'start os=$OS"']], red: /^log line 2: expected/ },
        { name: 'the wrong tree: the staged update kept', edits: [['rm -rf "$R/updates/staging/1.1.0"', ': the staged update kept']], red: /^after updates\/staging\/1\.1\.0: expected absent/ },
        {
          name: 'the wrong artifact started',
          edits: [
            ['"$R/Start HilbertRaum.command"; fi', '"$R/HilbertRaum-1.1.0-mac-arm64.app.zip"; fi'],
            ['"$R/HilbertRaum-1.1.0.AppImage"', '"$R/updates/previous/HilbertRaum-1.0.0.AppImage"']
          ],
          red: /^started: /
        },
        { name: 'a wrong variable', edits: [['HILBERTRAUM_MANIFESTS_DIR="$R/model-manifests"', 'HILBERTRAUM_MANIFESTS_DIR="$R/manifests"']], red: /HILBERTRAUM_MANIFESTS_DIR "/ },
        // T7.10 review m-2 on the bash twins (re-check N-3): the lines, the rest and the listings stay judged here too.
        { name: 'an extra last-result.txt line', edits: [[SH_J6_STAGING, `${SH_J6_STAGING}\nprintf '\\napplied 1.1.0 123456\\n' >> "$R/updates/last-result.txt"`]], red: /^lastResult: 0 lines expected, 1 appended/ },
        { name: 'a file no key names rewritten', edits: [[SH_J6_STAGING, `${SH_J6_STAGING}\nprintf '{"x":1}\\n' > "$R/config/drive.json"`]], red: /^rest: config\/drive\.json changed/ },
        { name: 'a stray file left in updates/', edits: [[SH_J6_STAGING, `${SH_J6_STAGING}\n: > "$R/updates/stray.tmp"`]], red: /^after only updates: extra \["stray\.tmp"\]/ },
        // T7.10 review M-1 (Linux's final step only): a second AppImage started in the background, after the script has gone.
        ...(twin === 'sh'
          ? [
              {
                name: 'a second app started in the background too',
                edits: [['exec /bin/bash -c \'rm -rf "$1"; exec "$2"\' apply-final "$R/updates/applying" "$R/HilbertRaum-1.1.0.AppImage"', 'rm -rf "$R/updates/applying"; ( sleep 1; "$R/updates/previous/HilbertRaum-1.0.0.AppImage" ) >/dev/null 2>&1 &\nexec "$R/HilbertRaum-1.1.0.AppImage"']] as [string, string][],
                red: /^started: 2 starts/
              }
            ]
          : [])
      ]
    })
  ),
  ...(['sh', 'command'] as const).map(
    (twin): Proof => ({
      twin,
      caseId: 'args-word',
      script: 'apply.sh',
      text: lf(['#!/bin/sh', 'exit 0']),
      mutations: [{ name: 'the exit code', edits: [['exit 0', 'exit 1']], red: /^exit: 1, expected 0$/ }]
    })
  )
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
  const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-proof-'))
  const path = join(dir, p.script)
  writeFileSync(path, text, { mode: 0o755 })
  // One harness for every proof of this file, as a row file has one (T7.10 re-check N-4): its node copies, calibration
  // and process watch are made once; each run names its own script under test.
  proofHarness ??= new Harness({ childMs: testBudgetMs(45_000) - hangBudgetMs(10_000), waitMs: hangBudgetMs(5_000) })
  const row: Row = { suite: SUITE, caseId: p.caseId, file: suite.fileOf.get(p.caseId) ?? '', twin: p.twin, root: null, title: p.caseId, skip: null, box: null }
  return proofHarness.run(row, { [p.script]: path })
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
        const r = await runStandIn(p, text)
        expect(r.problems.some((x) => m.red.test(x)), `expected a problem matching ${m.red}, got:\n${r.problems.join('\n')}`).toBe(true)
      },
      testBudgetMs(45_000)
    )
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// The events really happen: a held file is held, a stub really fails its named move and only that one.

describe.skipIf(process.platform !== 'win32')('the Windows holder holds a file as the events say (Harness.hold)', () => {
  let hn: Harness | null = null
  afterEach(async () => {
    await hn?.cleanup()
  })

  it("read+write sharing lets the write-open probe through and fails a move; read sharing fails the probe; released, the move succeeds", async () => {
    hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-hold-'))
    const exe = join(dir, 'HilbertRaum-1.0.0-portable.exe')
    mkdirSync(join(dir, 'previous'))
    // record 5.5 "Wait, Windows": the write-open probe; then a move judged by existence, as the scripts judge one.
    writeFileSync(
      join(dir, 'try.cmd'),
      crlf([
        '@echo off',
        'set "HELD=free"',
        '2>nul (>>"%~dp0HilbertRaum-1.0.0-portable.exe" (call )) || set "HELD=held"',
        '>nul 2>nul move /y "%~dp0HilbertRaum-1.0.0-portable.exe" "%~dp0previous\\HilbertRaum-1.0.0-portable.exe"',
        'set "MOVED=not-moved"',
        'if exist "%~dp0previous\\HilbertRaum-1.0.0-portable.exe" set "MOVED=moved"',
        '>"%~dp0out.txt" echo %HELD% %MOVED%'
      ])
    )
    const run = (): string => {
      const r = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/c', '.\\try.cmd'], { cwd: dir, stdio: 'ignore', windowsHide: true, timeout: testBudgetMs(30_000) })
      expect(r.status).toBe(0)
      return readFileSync(join(dir, 'out.txt'), 'latin1').trim()
    }
    writeFileSync(exe, 'a stand-in')
    const moveHold = await hn.hold([{ path: exe, mode: 'Open', access: 'Read', share: SHARE_OF_FAULT.move }])
    expect(run(), 'a move fault and the first out-move park (read and write shared, delete not)').toBe('free not-moved')
    await moveHold.release()
    const appHold = await hn.hold([{ path: exe, mode: 'Open', access: 'Read', share: SHARE_OF_HELD.read }])
    expect(run(), 'held: share read (the running app)').toBe('held not-moved')
    await appHold.release()
    expect(run(), 'released').toBe('free moved')
  }, testBudgetMs(60_000))
})

// T7.10 re-check N-2: a passing row's drive outside the temp folder (the box's stick) is removed best effort: a file still
// held there is retried within the bound, and a drive that stays is named, never a failed row. A held file: Windows a
// hold that shares nothing, POSIX a folder without write permission (root ignores modes).
describe.skipIf(host().isRoot)('removing a passing row\'s drive retries a held file and never throws (T7.10 re-check N-2)', () => {
  let hn: Harness | null = null
  afterEach(async () => {
    await hn?.cleanup()
    hn?.dispose()
    hn = null
  })
  /** A drive with one file the harness holds against deletion; answers how to let go. */
  const heldDrive = async (): Promise<{ dir: string; letGo: () => Promise<void> }> => {
    hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-drive-'))
    const sub = join(dir, 'updates')
    mkdirSync(sub)
    writeFileSync(join(sub, 'HilbertRaum-1.1.0-portable.exe'), 'a stand-in')
    if (process.platform === 'win32') {
      const h = await hn.hold([{ path: join(sub, 'HilbertRaum-1.1.0-portable.exe'), mode: 'Open', access: 'Read', share: 'None' }])
      return { dir, letGo: () => h.release() }
    }
    chmodSync(sub, 0o555)
    return { dir, letGo: async () => chmodSync(sub, 0o755) }
  }

  it('removes the drive once the file is let go within the bound', async () => {
    const { dir, letGo } = await heldDrive()
    const released = new Promise<void>((res) => setTimeout(() => void letGo().then(res), 400))
    expect(await removeDrive(dir, hangBudgetMs(5_000))).toBeNull()
    await released
    expect(existsSync(dir)).toBe(false)
  }, testBudgetMs(30_000))

  it('answers why and leaves the drive when the file stays held past the bound, without throwing', async () => {
    const { dir, letGo } = await heldDrive()
    try {
      const why = await removeDrive(dir, 300)
      expect(why).toMatch(/EPERM|EBUSY|EACCES|ENOTEMPTY/)
      expect(existsSync(dir)).toBe(true)
    } finally {
      await letGo()
      rmSync(dir, { recursive: true, force: true })
    }
  }, testBudgetMs(30_000))
})

// T7.10 re-check N-1: Windows gives an ended process's number to new processes (116 of 600 numbers again on the box, 94
// within 15 s), so the watch knows the run by its processes: a child of the script made before the script ended (and,
// below it, a child made after its live parent), never a process that merely has the script's number now. A real reuse
// cannot be forced: it is modelled by asking the watch about an unrelated live process as if it had the ended script's
// number, with the script's times.
describe.skipIf(process.platform !== 'win32')('the Windows process watch knows a run by its processes, never by a number alone (T7.10 re-check N-1)', () => {
  const mine: ChildProcess[] = []
  // The row's own children, ended only while Node still holds them as running (their numbers are theirs then).
  afterAll(() => {
    for (const c of mine.splice(0)) if (c.exitCode === null && c.signalCode === null && c.pid) treeKill(c.pid)
  })
  const running = (pid: number | undefined): boolean => {
    try {
      return pid !== undefined && process.kill(pid, 0)
    } catch {
      return false
    }
  }
  const pids = (xs: readonly (number | { pid: number })[]): number[] => xs.map((x) => (typeof x === 'number' ? x : x.pid))

  it('waits for a real leftover of the script, and neither counts nor kills a later process that has its number', async () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const startMs = Date.now()
      // The script: starts a leftover that lives 2 s, prints its number, and ends.
      const script = spawn(process.execPath, ['-e', "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 2000)'], { detached: true, stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); c.unref()"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      mine.push(script)
      let out = ''
      script.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
      await within(new Promise((res) => script.on('exit', res)), 'the script ended', 10_000)
      const endMs = Date.now()
      const leftover = Number(out)
      // An unrelated process made after the script's end, with a child of its own: what the script's number may belong to now.
      const other = spawn(process.execPath, ['-e', "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); setTimeout(() => {}, 60000)"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      mine.push(other)
      let otherOut = ''
      other.stdout?.setEncoding('utf8').on('data', (d: string) => (otherOut += d))
      await until(() => otherOut.length > 0, 'the unrelated process started its child', 10_000)
      const otherChild = Number(otherOut)
      // Asked as the run whose script had the unrelated process's number: none of its processes is the run's.
      expect(pids(await hn._descendants(other.pid ?? -1, startMs, endMs)), 'a later process under the number').toEqual([])
      // Asked by the script's own number: its leftover is.
      expect(pids(await hn._descendants(script.pid ?? -1, startMs, endMs)), "the script's leftover").toContain(leftover)
      // Settling the modelled run returns at once and kills nothing; the real one waits until its leftover has ended.
      const modelled = await hn._settleRun({ pid: other.pid ?? -1, startMs, endMs: () => endMs }, hangBudgetMs(5_000))
      expect(modelled.killed).toEqual([])
      expect(running(other.pid) && running(otherChild), 'the unrelated process and its child live').toBe(true)
      expect(running(leftover), 'the leftover still runs when the real run is settled').toBe(true)
      const real = await hn._settleRun({ pid: script.pid ?? -1, startMs, endMs: () => endMs }, hangBudgetMs(10_000))
      expect(real.left).toEqual([])
      expect(real.killed).toEqual([])
      expect(running(leftover), 'the leftover ended on its own').toBe(false)
      // A kill happens only on a match of number and creation time: the unrelated process under another time stays.
      expect(await hn._killVerified([{ pid: other.pid ?? -1, created: 1n }])).toEqual([])
      expect(running(other.pid)).toBe(true)
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  }, testBudgetMs(60_000))

  it('ends a leftover of the script that outlives the bound, and names it', async () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const startMs = Date.now()
      const script = spawn(process.execPath, ['-e', "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); c.unref()"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      mine.push(script)
      let out = ''
      script.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
      await within(new Promise((res) => script.on('exit', res)), 'the script ended', 10_000)
      const endMs = Date.now()
      const leftover = Number(out)
      const r = await hn._settleRun({ pid: script.pid ?? -1, startMs, endMs: () => endMs }, 1_000)
      expect(r.killed).toEqual([leftover])
      expect(r.left).toEqual([])
      expect(r.notes.join('\n')).toMatch(new RegExp(`ended \\(number and creation time checked\\): ${leftover}`))
      await until(() => !running(leftover), 'the leftover ended', 10_000)
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  }, testBudgetMs(60_000))
})

describe.skipIf(!host().bash || (process.platform === 'win32' && !process.env.HILBERTRAUM_SCRIPT_SH_LEG))('the bash stubs fail the named operation only (writeBashStub)', () => {
  const bash = (): string => host().bash as string
  interface StubDrive {
    dir: string
    stubs: string
    root: string
  }
  const drive = (): StubDrive => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-stub-'))
    const stubs = join(dir, 'stubs')
    const root = join(dir, 'drive')
    for (const d of [stubs, join(root, 'updates', 'previous'), join(root, 'updates', 'applying'), join(root, 'updates', 'staging', '1.1.0', 'files')]) mkdirSync(d, { recursive: true })
    return { dir, stubs, root }
  }
  /** Runs `cmd` in a folder of the drive with the stubs first on PATH (paths through the environment, as the harness does). */
  const run = (d: StubDrive, cwd: string, cmd: string, withStub = true): number | null =>
    spawnSync(bash(), ['-c', `${withStub ? 'PATH="$(cd "$HRH_STUBS" && pwd):$PATH"; ' : ''}cd "$HRH_CWD" && ${cmd}`], {
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, HRH_STUBS: d.stubs, HRH_CWD: join(d.root, ...cwd.split('/').filter(Boolean)), HRH_ROOT: d.root }
    }).status

  it('a copy fault fails the named file to the named place only: a same-named file elsewhere copies (T7.10 review B-1)', () => {
    const d = drive()
    writeBashStub(bash(), d.stubs, 'cp', { fail: [{ from: 'start-hilbertraum.sh', to: 'updates/previous/start-hilbertraum.sh' }] })
    writeFileSync(join(d.root, 'start-hilbertraum.sh'), 'old')
    writeFileSync(join(d.root, 'updates', 'staging', '1.1.0', 'files', 'start-hilbertraum.sh'), 'new')
    expect(run(d, '', 'command cp -f start-hilbertraum.sh updates/previous/start-hilbertraum.sh')).not.toBe(0)
    expect(existsSync(join(d.root, 'updates', 'previous', 'start-hilbertraum.sh'))).toBe(false)
    // record 5.5 "Start files" (3): the staged member of the same name, copied to <root>/<name>.new
    expect(run(d, '', 'command cp -f updates/staging/1.1.0/files/start-hilbertraum.sh start-hilbertraum.sh.new')).toBe(0)
    expect(readFileSync(join(d.root, 'start-hilbertraum.sh.new'), 'utf8')).toBe('new')
    // the named file to another place is another operation
    expect(run(d, '', 'command cp -f start-hilbertraum.sh updates/applying/elsewhere')).toBe(0)
  })

  it('a move fault fails the named file by its place, as a relative operand too; a same-named file elsewhere moves (B-1)', () => {
    const d = drive()
    writeBashStub(bash(), d.stubs, 'mv', { fail: [{ from: 'updates/previous/HilbertRaum-1.0.0.AppImage', to: '' }, { from: 'HilbertRaum-1.0.0-portable.exe', to: 'updates/previous/' }] })
    writeFileSync(join(d.root, 'updates', 'previous', 'HilbertRaum-1.0.0.AppImage'), 'previous')
    writeFileSync(join(d.root, 'HilbertRaum-1.0.0-portable.exe'), 'root')
    writeFileSync(join(d.root, 'updates', 'staging', '1.1.0', 'files', 'HilbertRaum-1.0.0-portable.exe'), 'staged')
    // from updates/applying (the apply's working folder), the faulted file named relatively
    expect(run(d, 'updates/applying', 'command mv -f ../previous/HilbertRaum-1.0.0.AppImage ../..')).not.toBe(0)
    expect(existsSync(join(d.root, 'HilbertRaum-1.0.0.AppImage'))).toBe(false)
    // a file of the faulted name in another folder moves
    expect(run(d, '', 'command mv -f updates/staging/1.1.0/files/HilbertRaum-1.0.0-portable.exe updates/previous/')).toBe(0)
    expect(readFileSync(join(d.root, 'updates', 'previous', 'HilbertRaum-1.0.0-portable.exe'), 'utf8')).toBe('staged')
    // the faulted root file fails, into the folder or by its full target name
    expect(run(d, '', 'command mv -f "$PWD/HilbertRaum-1.0.0-portable.exe" "$PWD/updates/previous/"')).not.toBe(0)
    expect(run(d, '', 'command mv -f HilbertRaum-1.0.0-portable.exe updates/previous/HilbertRaum-1.0.0-portable.exe')).not.toBe(0)
    expect(readFileSync(join(d.root, 'HilbertRaum-1.0.0-portable.exe'), 'utf8')).toBe('root')
    // the faulted file to another place moves; without the stub the named move succeeds
    expect(run(d, '', 'command mv -f updates/previous/HilbertRaum-1.0.0.AppImage updates/applying/')).toBe(0)
    expect(run(d, '', 'command mv -f HilbertRaum-1.0.0-portable.exe updates/previous/', false)).toBe(0)
  })

  it('a park holds the first move of a root artifact into updates/previous at its gate until the gate opens (CF-20)', async () => {
    const d = drive()
    writeBashStub(bash(), d.stubs, 'mv', { fail: [], park: true })
    writeFileSync(join(d.root, 'HilbertRaum-1.1.0.AppImage'), 'x')
    const gate = join(d.dir, 'gate')
    const child = spawn(bash(), ['-c', 'PATH="$(cd "$HRH_STUBS" && pwd):$PATH"; cd "$HRH_CWD" && command mv -f "$PWD/HilbertRaum-1.1.0.AppImage" "$PWD/updates/previous/"'], {
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, HRH_STUBS: d.stubs, HRH_CWD: d.root, HRH_ROOT: d.root, HRH_GATE: gate }
    })
    const exited = new Promise<number | null>((res) => child.on('exit', (c) => res(c)))
    try {
      await until(() => existsSync(`${gate}.started`), 'the move reached the gate', 10_000)
      // Held there: nothing has moved and the mv still runs, until the gate opens.
      expect(existsSync(join(d.root, 'HilbertRaum-1.1.0.AppImage'))).toBe(true)
      expect(child.exitCode).toBeNull()
      writeFileSync(`${gate}.go`, '')
      expect(await within(exited, 'the parked move ended', 10_000)).toBe(0)
      expect(existsSync(join(d.root, 'updates', 'previous', 'HilbertRaum-1.1.0.AppImage'))).toBe(true)
    } finally {
      child.kill()
    }
  })
})
