// The update apply scripts' shared test file (app-update wave P7, T7.10; record docs/app-updates.md 5.5, table B.5; plan
// P7 "Tests"; W-21). The goldens are T7.0b's `tests/fixtures/updates/journal-states/`, written from the record alone; the
// harness (`tests/helpers/apply-harness.ts`) builds each case's drive, starts `apply.cmd` or `apply.sh` as the record
// starts it, and holds the end against the case. The rows that run the real scripts are the per-twin row files
// (`apply-script.cmd*.test.ts` for T7.2, `apply-script.sh*.test.ts` for T7.3), pending until each task turned its files
// on; this file holds the harness's own rows: that it reads every case, that every row file of both folders stays on
// (T7.8a m-1), that its expected last-result.txt lines are ones release 1's reader counts, and that it fails a script
// that does not do what a case says (C11's mutation proof). Its
// second shared file, `apply-script.addendum.test.ts` (split off by T7.10b to keep each under about 60 s on CI), holds
// the golden addendums' fields, the proofs that read one field in isolation, the S-b park's proof, and the rows that
// show the harness's own means at work (the Windows holder, drive removal, the process watch, the bash stubs); its
// third, `apply-script.proofs.test.ts` (T7.10b round 2), the proof of j6-done-resume for cmd and its ten mutations; its
// fourth, `apply-script.recorder.test.ts` (T7.10b round 6, split from the third), the rows that show the harness telling
// whose an unrecorded start is.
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
// - The kill-point matrix's second half (T7.13, the joint rows: apply-harness.ts "The joint rows", apply-joint.*.test.ts):
//   a parked run with a resume golden for the state its park leaves (`j2-journal-as-written-forward`, every twin; the
//   bash after-move park `j0-linux-member-has-its-bit-when-it-arrives`) is killed at the park, its mid-state asserted
//   first, and then the twin's real start file delegates to the real apply, which converges to that golden's end; every
//   other state's second half is its resume golden started through the start file (the joint cross-os and rule1 rows).
//   The back park and the unknown-and-none park leave a J2 that no resume golden starts from: they have no joint row.
//
// THE CI BUDGET (plan P7 "Tests": about 60 s per new script file on the windows leg). Measured by T7.10b with the real
// scripts (the tree's apply.cmd 749bdff9 swept on the box, DESKTOPDIT, Norton on; apply.sh 4f0e3b85 in WSL, the command
// twin with a Mac's uname and sysctl stood in; impl/p7/T7.10b/per-file-times.txt): a cmd row takes 2 to 11 s on the box
// (a `budget 1` timeout, a retry and an unusable handoff.txt or journal.txt's three reads are the long ones), a bash row
// 0.1 to 3 s in WSL. CI is taken as twice the box and twice WSL, with about 4 s of file start. `ROW_FILES`
// (tests/helpers/apply-harness-rows.ts) splits each concern into round-robin parts. T7.10b held every file's CI rows to
// about 58 s on CI; PR-7a's exit fix round (the orchestrator's follow-up, 2026-12-05) to about 25 s a file on the box,
// about 54 s on CI: every row swept again on the box (apply.cmd dcab7838, apply.sh 7c9f2ad6; impl/p7/exit/fix/rebalance),
// parts only added (a concern keeps its count when every part fits), each changed file then timed by vitest alone:
//   apply-script.cmd: states 10 parts, cross-os 1, ends 12, handoff 20, journal-file 12, apply 28, lock-args 3, roots 10
//     (96 files; 89 before T7.15's fix round raised ends from 10, handoff from 19, lock-args from 2 and the roots from 7;
//     the box runs 288 rows, 254 of the case files and 34 of the roots, about 20 minutes swept; a CI leg that can make a
//     file link runs the 7 rows that need one too; the cloud rows, the slow budget rows and the roots' full product are
//     box-only);
//   apply-script.sh: states and cross-os 2, ends 2, handoff 3, journal-file 3, apply 4, lock-args 1, roots 1 (16 files;
//     353 sh rows swept in WSL in 220 s, 350 command rows in 248 s; T7.10b's per-file table counted 339 and 337 sh and
//     command rows, three roots' names being ones Windows, where it was made, cannot hold);
//   launcher-recovery.cmd (that file's header; T7.10b round 12's measure, the rules again in round 13): rules 26 + 25
//     (28 and 25 s), counter in 8 parts of 10 to 11 rows (11 to 23 s each), env 9 (11 s), roots 12 + 12 (14 and 13 s):
//     167 rows since T7.0e's round 3 (166 after its round 2, 162 after its batch 2, 144 before), about 227 s on the box;
//   T7.15's duties addendum (duties.json, record 5.5's duty row, 30 cases since fb021182; each file timed by vitest
//     alone, the box's CPU load noted per file): apply-script.cmd.duties in 6 parts of 4 or 5 rows (13 to 20 s each on
//     the box, about 30 to 45 s on CI), apply-script.sh.duties 1 file of 54 rows, 27 a system (swept in WSL: the sh rows
//     in 9 s, the command rows in 11 s). The re-read after the lock gives a handoff.txt that stands without a usable
//     version the three spread reads again, so each such existing case (about 20 rows of handoff.json and ends.json)
//     takes about 6.5 s more a cmd row on the box and 2 s more a bash row: such a cmd row alone takes 15 to 20 s on the
//     quiet box, and T7.15's fix round split ends, handoff, lock-args and the roots into more parts for it (above; every
//     part of those four 9 to 25 s on the quiet box). cmd's delays count loop turns, so a box busy with other programs
//     stretches them: one such row took up to 29 s alone there.
// The seven shared files themselves run on every windows leg (ungated): one harness and one process watch per file
// (T7.10 re-check N-4). T7.10b split this file four ways by concern (the orchestrator's Q2, round 2's item 4 and round
// 6's ruling): this file (the coverage rows, the args-word proofs, the slow-start row), apply-script.proofs.test.ts (the
// j6-done-resume cmd proof and its ten mutations), apply-script.recorder.test.ts (whose an unrecorded start is) and
// apply-script.addendum.test.ts; and launcher-recovery.test.ts three ways (round 9, Q-3): with
// launcher-recovery.steps.test.ts and launcher-recovery.rotation.test.ts. Measured on the quiet box (T7.10b round 9,
// vitest's own duration, each file alone): this file 11 s, the proofs file 22 s, the recorder file 22 s, the addendum
// file 29 s, launcher-recovery.test.ts 23 s, its steps file 25 s and its rotation file 17 s (with other sessions' sweeps
// beside it the proofs file once took 50 s: one cmd stand-in start held 16 s by the antivirus); about twice that on
// CI's runner. The owner's calls: the cmd row files run on the Node 24 windows legs only and skip under Node 22
// with a counted reason (Q1, 2026-12-01, `nodeGate` in apply-harness-rows.ts: "cmd rows run on the Node 24 windows legs
// only, owner 2026-12-01"); cmd.exe is the same under both Node lines, and the shared files' own rows stay on every leg.
// With the measured times, the Node 24 windows legs run in 4 shards (T7.10b's Q1; the owner's call Δ-96, made in ci.yml and
// release.yml's test-win by T7.13): about 50 minutes of journal cmd row time (and the start files' 5, the joint rows' 2)
// over 4 shards of 2 forks each, about 7 to 8 minutes of wall clock a shard added to its Test step (221 to 239 s before,
// ci.yml, #458). T7.13's joint files (JOINT_FILES): 4 cmd parts of 4 rows, 14 to 18 s each on the box. The sh files skip on the
// windows leg (but args-other-system, Git Bash). The hostile roots run on CI as a fixed subset in which every root stands once and every scenario at least
// once (a root with its own `ci` with each of those; a box root never), the full product only under
// HILBERTRAUM_APPLY_BOX=1 (`apply-script.*.roots*.test.ts`).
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
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { readLastValidLine } from '../../src/main/services/updates/last-result'
import { NODE_STAGING_FS } from '../../src/main/services/updates/staging'
import {
  endProcessWatch,
  Harness,
  host,
  JOINT_CASES,
  jointRowsFor,
  jointUnfit,
  KEYS_BY_PLACE,
  keysOfCase,
  lintCase,
  loadSuite,
  rowsFor,
  startFileOf,
  stepsOf,
  twinSkip,
  verdictOf,
  type Case,
  type CaseTwin,
  type Host,
  type Row,
  type RunResult
} from '../helpers/apply-harness'
import { CMD_NODE_GATE, JOINT_FILES, jointRowsOf, nodeGate, ROW_FILES, rowsOf } from '../helpers/apply-harness-rows'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'

const SUITE = 'journal-states'
const suite = loadSuite(SUITE)
const INTEGRATION = __dirname

describe('the journal goldens, as the harness reads them', () => {
  it('reads every case for every one of its twins: bases, entries, stand-ins, placeholders, byTwin keys', () => {
    const problems = [...suite.cases.values()].flatMap((c) => c.twins.flatMap((twin) => lintCase(suite, c, twin)))
    expect(problems).toEqual([])
    // PROVENANCE.md's 209 cases, T7.0c's addendum of 116 (5c582a14), T7.0d's synced-folder cases, 46 (130bf7a3), the
    // bash lock's six-turn case (4ad4f2d3) and T7.0d addendum 2's four entries (the rule-1 resumes through a link and
    // the other-case HOME pair), T7.0e round 4's one (an inherited keyword handed to a rule-1 resume, T7.10b round 14) and
    // PR-7a's exit fix round's seven (four J2 resumes of a drive with no start file, M-1; three file links, L-1) and
    // T7.0g's duties addendum's 26 (duties.json, d0f1968f) and the four its file took from T7.15's review (fb021182),
    // and #1156's three of the bash lock, repeated on purpose: the count fails a loader that drops a case file, which the
    // lint above would pass.
    expect(suite.cases.size).toBe(417)
  })

  it('gives every case of every twin exactly one row file, and every row file registers its own rows', () => {
    const files = Object.entries(ROW_FILES).filter(([, spec]) => spec.suite === SUITE)
    for (const [name] of files) expect(readFileSync(join(INTEGRATION, name), 'utf8'), name).toContain(`registerRows('${name}'`)
    // A script's roots rows lie in one roots file or in its parts 1 to n of n (T7.2 review S3), each part exactly once.
    for (const script of ['cmd', 'sh'] as const) {
      const parts = files.filter(([, s]) => s.script === script && s.files === 'roots').map(([, s]) => ('part' in s ? s.part : undefined))
      const n = parts[0]?.[1] ?? 1
      expect(parts.map((p) => (p ? `${p[0]}/${p[1]}` : '1/1')).sort(), `${script}: the roots files are parts 1 to n of n`).toEqual(Array.from({ length: n }, (_, i) => `${i + 1}/${n}`).sort())
    }
    // Every case and twin of the folder is a row of exactly one file.
    const titles = files.filter(([, s]) => s.files !== 'roots').flatMap(([, s]) => rowsOf(s).map((r) => `${r.caseId} [${r.twin}]`))
    expect(new Set(titles).size).toBe(titles.length)
    expect(titles).toHaveLength([...suite.cases.values()].reduce((n, c) => n + c.twins.length, 0))
    // PROVENANCE.md's 575 case-and-twin runs, T7.0c's addendum's 272 (5c582a14), T7.0d's 84 (130bf7a3), the six-turn
    // case's 2 (4ad4f2d3), T7.0d addendum 2's 6, T7.0e round 4's 2 (sh, command), the exit fix round's 21 (seven
    // cases, each for cmd, sh and command) and the duties addendum's 80 (26 cmd, 27 sh, 27 command; 68 before its four
    // cases of fb021182) and the 6 of #1156's three cases (sh, command), repeated on purpose: it fails a loader that
    // drops a case file.
    expect(titles).toHaveLength(1048)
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

  // T7.2 review S4: a part file's header says which part it is and how many rows it holds, as ROW_FILES makes them now.
  it("states in every journal row file's header its own part and its current row count (T7.2 review S4)", () => {
    for (const [name, spec] of Object.entries(ROW_FILES).filter(([, s]) => s.suite === SUITE)) {
      const head = readFileSync(join(INTEGRATION, name), 'utf8').split('\n').slice(0, 3).join(' ')
      const part = 'part' in spec ? spec.part : undefined
      // The numbers themselves, never a substring ("part 1 of 2" lies inside "part 1 of 24"; T7.10b review m-6).
      const m = /(?:, part (\d+) of (\d+))?: (\d+) rows /.exec(head)
      expect(m, `${name}: a header "…[, part i of n]: N rows (…"`).not.toBeNull()
      expect(m?.[1] === undefined ? null : [Number(m[1]), Number(m[2])], name).toEqual(part ? [part[0], part[1]] : null)
      expect(Number(m?.[3]), name).toBe(rowsOf(spec).length)
    }
  })

  it('lists in ROW_FILES every row file on disk (a row file outside the table would register nothing it is checked for)', () => {
    // The second to fourth shared files are no row files (T7.10b's splits: the orchestrator's Q2, round 2's item 4 and
    // round 6's ruling), nor are the start files' second and third (T7.10b round 9, Q-3), named exactly: each is on
    // disk, and no other file is left out.
    const shared = ['apply-script.addendum.test.ts', 'apply-script.proofs.test.ts', 'apply-script.recorder.test.ts', 'launcher-recovery.rotation.test.ts', 'launcher-recovery.steps.test.ts']
    expect(shared.filter((f) => !readdirSync(INTEGRATION).includes(f))).toEqual([])
    const onDisk = readdirSync(INTEGRATION).filter((f) => /^(apply-script|launcher-recovery)\..+\.test\.ts$/.test(f) && !shared.includes(f))
    expect(onDisk.filter((f) => !(f in ROW_FILES)).sort()).toEqual([])
    expect(Object.keys(ROW_FILES).filter((f) => !onDisk.includes(f))).toEqual([])
  })

  // T7.8a review m-1 (the orchestrator's ruling of 2026-12-05): every script exists now (T7.2, T7.3, T7.4a, T7.4b), so no
  // row file may turn its rows back into todos. registerRows makes every row of a file whose READY is false an it.todo,
  // which a run counts as pending, never as red; this row is what fails then. Both folders' row files (ROW_FILES).
  it('holds every row file on: its one READY is `const READY = true` and its one registerRows call is given it (T7.8a m-1)', () => {
    const off: string[] = []
    for (const name of Object.keys(ROW_FILES)) {
      const lines = readFileSync(join(INTEGRATION, name), 'utf8').split(/\r?\n/)
      const set = lines.filter((l) => /\bREADY\s*=/.test(l))
      if (set.length !== 1 || set[0] !== 'const READY = true') off.push(`${name}: READY set by ${JSON.stringify(set)}`)
      const calls = lines.filter((l) => l.includes('registerRows('))
      if (calls.length !== 1 || calls[0] !== `registerRows('${name}', READY)`) off.push(`${name}: registerRows called as ${JSON.stringify(calls)}`)
    }
    expect(off).toEqual([])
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

  // T7.0c's roots: a root with its own `scenarios` runs those; one with `ci` stands in CI with each of them; a `box` root
  // never stands in CI. Every other root stands once, and every scenario of the list at least once.
  it('runs the hostile roots on CI as a subset in which every root stands once (or with each of its ci scenarios) and every scenario at least once', () => {
    for (const script of ['cmd', 'sh'] as const) {
      const rows = rowsOf({ suite: SUITE, script, files: 'roots' })
      const ci = rows.filter((r) => r.box === null || !r.box.includes('full product'))
      for (const twin of new Set(rows.map((r) => r.twin))) {
        const mine = ci.filter((r) => r.twin === twin)
        const names = suite.roots.names.filter((n) => n.twins.includes(twin))
        const want = names.flatMap((n) => (n.box ? [] : n.ci ? n.ci.map((s) => `${n.id} ${s}`) : [`${n.id} *`]))
        const got = mine.map((r) => (r.root?.ci ? `${r.root.id} ${r.caseId}` : `${r.root?.id} *`))
        expect(got.sort(), `${twin}: each root once, a root with ci with each of its ci scenarios, a box root never`).toEqual(want.sort())
        const scenarios = suite.roots.scenarios.filter((s) => suite.cases.get(s)?.twins.includes(twin))
        for (const s of scenarios) expect(mine.some((r) => r.caseId === s), `${twin}: scenario ${s} stands`).toBe(true)
      }
      // The full product is every root by every scenario it runs, for each of the root's twins.
      const product = suite.roots.names.reduce((n, root) => n + root.twins.filter((t) => rows.some((r) => r.twin === t)).reduce((m, t) => m + (root.scenarios ?? suite.roots.scenarios).filter((s) => suite.cases.get(s)?.twins.includes(t)).length, 0), 0)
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

// T7.13: the joint rows (apply-harness.ts "The joint rows"; JOINT_FILES in apply-harness-rows.ts). Each joint case must
// fit the composition its expected end rests on for every twin it runs, and every joint row lies in one joint file.
describe('the joint rows (a start file in front of the apply, T7.13), as the harness builds them', () => {
  it('takes for each joint case only a case the composition fits: a pure resume with a terminal end (a kill row: a parked hand-off and such a resume), a stand-in at the twin’s start-file name, and for cross-os a handoff.txt with a pid', () => {
    for (const jc of JOINT_CASES) {
      const c = suite.cases.get(jc.caseId)
      expect(c, jc.caseId).toBeDefined()
      for (const twin of (c?.twins ?? []).filter((t): t is 'cmd' | 'sh' | 'command' => t !== 'sh-on-another-system')) expect(jointUnfit(jc, twin), `${jc.caseId} [${twin}]`).toEqual([])
    }
    // The start files the rows put in front (start-file-cases/drive.json), as release 1's drive holds them.
    expect([startFileOf('cmd'), startFileOf('sh'), startFileOf('command')]).toEqual(['Start HilbertRaum.cmd', 'start-hilbertraum.sh', 'Start HilbertRaum.command'])
  })

  it('names what makes a case unfit: another event, a non-terminal end, no start file to stand in for, no pid to come from elsewhere', () => {
    const unfit = (caseId: string, kind: 'rule1' | 'cross-os', twin: 'cmd' | 'sh' = 'cmd'): string => jointUnfit({ caseId, kind, state: 'probe' }, twin).join('\n')
    expect(unfit('j0-app', 'rule1')).toMatch(/its event is \{"start":"handoff"\}/)
    expect(unfit('j3-resume-wait-runs-out', 'rule1')).toMatch(/its end timeout is not terminal/)
    expect(unfit('j0-no-start-files', 'rule1')).toMatch(/plants no stand-in at Start HilbertRaum\.cmd/)
    expect(unfit('nothing-only-scripts-resume', 'cross-os')).toMatch(/no handoff\.txt with a pid line/)
    expect(jointUnfit({ caseId: 'j2-journal-as-written-forward', kind: 'kill', resume: 'j0-app', state: 'probe' }, 'cmd').join('\n')).toMatch(/the resume case j0-app: its event/)
  })

  it('gives every joint row exactly one joint file, which registers its own rows and states its part and row count, and lists every joint file on disk', () => {
    const files = Object.entries(JOINT_FILES)
    for (const [name, spec] of files) {
      const text = readFileSync(join(INTEGRATION, name), 'utf8')
      expect(text, name).toContain(`registerJointRows('${name}')`)
      const m = /(?:, part (\d+) of (\d+))?: (\d+) rows /.exec(text.split('\n').slice(0, 3).join(' '))
      expect(m, `${name}: a header "…[, part i of n]: N rows (…"`).not.toBeNull()
      expect(m?.[1] === undefined ? null : [Number(m[1]), Number(m[2])], name).toEqual('part' in spec ? [spec.part[0], spec.part[1]] : null)
      expect(Number(m?.[3]), name).toBe(jointRowsOf(spec).length)
    }
    for (const script of ['cmd', 'sh'] as const) {
      const mine = files.filter(([, s]) => s.script === script)
      const n = mine.map(([, s]) => ('part' in s ? s.part[1] : 1))[0] ?? 1
      expect(mine.map(([, s]) => ('part' in s ? `${s.part[0]}/${s.part[1]}` : '1/1')).sort(), `${script}: parts 1 to n of n`).toEqual(Array.from({ length: n }, (_, i) => `${i + 1}/${n}`).sort())
      const titles = mine.flatMap(([, s]) => jointRowsOf(s).map((r) => r.title))
      expect(new Set(titles).size, script).toBe(titles.length)
      expect(titles.sort(), script).toEqual(jointRowsFor(script).map((r) => r.title).sort())
    }
    // 15 cross-os and rule1 cases and one kill case for cmd; both bash twins add the after-move kill. Repeated on purpose: a
    // table that loses a case fails here.
    expect(jointRowsFor('cmd')).toHaveLength(16)
    expect(jointRowsFor('sh')).toHaveLength(34)
    const onDisk = readdirSync(INTEGRATION).filter((f) => /^apply-joint\..+\.test\.ts$/.test(f))
    expect(onDisk.sort()).toEqual(Object.keys(JOINT_FILES).sort())
    // The cmd joint files keep the owner's Node 24 gate (Q1), the bash one none.
    for (const [name, spec] of files) expect(nodeGate(spec, 'v22.12.0', 'win32'), name).toBe(spec.script === 'cmd' ? CMD_NODE_GATE : null)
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
  ),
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

async function runStandIn(p: Proof, text: string, settleMs?: number): Promise<RunResult> {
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
    return await proofHarness.run(row, { [p.script]: path }, settleMs === undefined ? {} : { settleMs })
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
        const r = await runStandIn(p, text)
        expect(r.problems.some((x) => m.red.test(x)), `expected a problem matching ${m.red}, got:\n${r.problems.join('\n')}`).toBe(true)
      },
      testBudgetMs(45_000)
    )
  })
}

// T7.10b review M-3: a started stand-in whose recorder is held back (a `--require` that spins first, as an antivirus that
// holds the image's start does) records after the processes' bound. The harness gives a stand-in image still in use the
// rest of the child budget, counted from the spawn (row files: 45 s on the box, 195 s on CI), so a right script never
// reads "0 starts" for a slow start; one ended unrecorded at that bound is named as the harness's in the problem.
describe.skipIf(process.platform !== 'win32')('a stand-in that starts slowly is waited for, never read as "0 starts" (T7.10b review M-3)', () => {
  it("j6-done-resume [cmd]: the started app records 2 s after the processes' bound, and the row still passes", async () => {
    // The processes' bound of this run alone (the proof harness's own is 15 s), and a start held 2 s past it.
    const settleMs = hangBudgetMs(2_000)
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-slowstart-'))
    const delay = join(dir, 'delay.cjs')
    writeFileSync(delay, `'use strict'\nconst t = Date.now()\nwhile (Date.now() - t < ${settleMs + 2_000}) {}\n`)
    const start = 'start "" "%R%\\HilbertRaum-1.1.0-portable.exe"'
    const p: Proof = { twin: 'cmd', caseId: 'j6-done-resume', script: 'apply.cmd', text: CMD_J6_DONE.replace(start, `set "NODE_OPTIONS=--require "${delay.split(sep).join('/')}" %NODE_OPTIONS%" & ${start}`), mutations: [] }
    expect(p.text).not.toBe(CMD_J6_DONE)
    const r = await runStandIn(p, p.text, settleMs)
    expect(r.problems, r.log.join('\n')).toEqual([])
  }, testBudgetMs(60_000))
})

// PR-7a exit review L-2, the orchestrator's follow-up: a `when: created` hold not taken is judged by the drive the run
// left (schema.md `held[].when: created`): its rename target written by the run is "taken too late" (skipped), neither
// it nor the held name is "never written" (a failure, apply-script.addendum.test.ts). The late branch, forced: a stand-in
// writes the held file under another name, denies reading it to everyone (so the opener sees the name and cannot take
// it), renames it in and then on to its target, and gives reading back. Started as rule 1 starts it, whose console
// (hidden) icacls uses. With one stray update.log line more, the row fails although the hold came too late.
const LATE_HOLD_CASE: Case = {
  id: 'l2-late-hold',
  why: 'PR-7a exit review L-2: a when-created hold the opener could not take, whose file the script wrote and renamed on to its target',
  twins: ['cmd'],
  before: { base: 'j0' },
  event: { start: 'rule1', held: [{ path: 'updates/unconfirmed.tmp', share: 'read+write', until: 'delay', when: 'created' }] },
  expect: { state: 'refused-to-run', log: [], lastResult: [], started: null, after: { paths: { 'updates/unconfirmed.txt': { lines: ['1.1.0 99'], eol: 'crlf' } }, rest: 'unchanged' } }
}
const LATE_HOLD_LINES = [
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'set "U=%~dp0..\\"',
  '>"%U%hr-late.tmp" echo 1.1.0 99',
  'icacls "%U%hr-late.tmp" /deny *S-1-1-0:(RD) >nul 2>nul',
  'move /y "%U%hr-late.tmp" "%U%unconfirmed.tmp" >nul 2>nul',
  'for /l %%i in (1,1,40000) do rem',
  'move /y "%U%unconfirmed.tmp" "%U%unconfirmed.txt" >nul 2>nul',
  'icacls "%U%unconfirmed.txt" /remove:d *S-1-1-0 >nul 2>nul'
]

describe.skipIf(process.platform !== 'win32')('a when-created hold taken too late is skipped by the end it left, and fails on any other fault (PR-7a exit review L-2)', () => {
  it(`${LATE_HOLD_CASE.id} [cmd]: the target written by the run makes the run skipped, with no problem, whatever the opener saw`, async () => {
    const p: Proof = { twin: 'cmd', caseId: LATE_HOLD_CASE.id, script: 'apply.cmd', synthetic: LATE_HOLD_CASE, text: crlf([...LATE_HOLD_LINES, 'exit /b 0']), mutations: [] }
    const r = await runStandIn(p, p.text)
    expect(r.problems, r.log.join('\n')).toEqual([])
    expect(r.skipped, r.log.join('\n')).toMatch(/^the hold on updates\/unconfirmed\.tmp was not taken before the script renamed it \(when: created; updates\/unconfirmed\.txt was written by the run\)/)
    expect(verdictOf(r)).toEqual({ word: 'skipped', code: 3 })
    expect(r.log.some((l) => /the hold on updates\/unconfirmed\.tmp was not taken; after the run the name is gone and updates\/unconfirmed\.txt is made or replaced by the run/.test(l)), r.log.join('\n')).toBe(true)
  }, testBudgetMs(45_000))

  it(`${LATE_HOLD_CASE.id} [cmd]: with a stray update.log line more, the same late hold fails the row with that fault`, async () => {
    const p: Proof = { twin: 'cmd', caseId: LATE_HOLD_CASE.id, script: 'apply.cmd', synthetic: LATE_HOLD_CASE, text: crlf([...LATE_HOLD_LINES, '>>"%U%update.log" echo stray', 'exit /b 0']), mutations: [] }
    const r = await runStandIn(p, p.text)
    expect(r.skipped, r.log.join('\n')).toBeUndefined()
    expect(r.problems.some((x) => x.startsWith('log: updates/update.log')), r.problems.join('\n')).toBe(true)
    // Only the stray line is the row's failure: nothing of the held step (it was excused), and no "never written".
    expect(r.problems.filter((x) => x.includes('unconfirmed') || x.startsWith('held:')), r.problems.join('\n')).toEqual([])
    expect(verdictOf(r)).toEqual({ word: 'fail', code: 1 })
  }, testBudgetMs(45_000))
})
