// The start files' shared test file (app-update wave P7, T7.10; record docs/app-updates.md 5.6, tables B.6 and B.7; F-7).
// The goldens are T7.0b's `tests/fixtures/updates/start-file-cases/`, written from the record alone, and T7.10's
// `today-lines.json` beside them: templates of the lines today's start files print, from launchers/ at 23d4aad4. The
// harness (`tests/helpers/apply-harness.ts`) builds each case's drive, starts the start file by its full path as a
// double-click does, and holds the end against the case: printed lines, update.log and last-result.txt lines, the drive,
// the exit code, what was started. The rows that run the real start files are the per-twin row files
// (`launcher-recovery.cmd*.test.ts` for T7.4a, `launcher-recovery.sh*.test.ts` for T7.4b), pending until each task turns
// its files on; this file holds the harness's own rows.
//
// How printed output is read (today-lines.json "printing"): cmd runs in a console of its own at the system's OEM code
// page, as a double-click runs it, and its output is captured by a redirection inside its own command line
// (`cmd.exe /d /c ""<start file>" >"<out>" 2>&1"`, never a `call`, CF-17); the bytes are compared as cmd wrote them,
// every expected line being ASCII except a filled-in root, which the harness has cmd itself encode at that code page. So
// every expectation is exact, and only the root's own bytes follow the code page: under a Western OEM code page a
// Cyrillic or CJK root prints as `?` per character, and that is what the cmd rows of `check-*` scenarios under the
// `cyrillic` and `cjk` roots compare. bash's output is compared as its bytes (UTF-8 roots as they are).
//
// The CI budget (plan P7 "Tests"): a start-file row is about one second on the box (a start, the started stand-in's
// record, the wait until every process of the run has ended), a three-start row 5 to 10 s (each later start waits for
// the row's own stand-ins to read free, T7.10b round 9), about twice that on CI's windows runner. Rows that run on CI
// by file, timed alone on the box by T7.10b round 12 (the tree's Start HilbertRaum.cmd bda09781, vitest's own duration;
// CI taken as twice it): the rules 1 to 3 in 2 parts of 26 and 25 rows (28 and 25 s, timed again by T7.10b round 13
// with T7.0e round 3's one cmd row), the counter's cases in 8 parts of
// 10 to 11 (11 to 23 s; the two link cases skip, counted, where file symlinks cannot be made), the environment cases 10
// (12 s, timed again by T7.10b round 15 with T7.0e round 5's one row, 1.1 s), the hostile roots 24 in 2 parts of 12 (14
// and 13 s): 169 cmd rows since T7.0e's round 5 (its one environment row; 168 after its round 4, whose one counter row
// is in part 4; 167 after its round 3, 166 after its round 2, 162 after its batch 2, 144 before), about 228 s on the box (about 7.5 minutes on CI), beside apply-script's (its
// header has the per-shard sum). A `cmd.replaceAtPause` row (T7.0e round 2: the start file replaced while it waits at its
// pause) is about one second too; the start that never waits (`applyLives`, T7.0e round 3) about 3 s, its resume living
// 2 s. The owner's call (Q1, 2026-12-01): the cmd row files run on the Node 24 windows legs only and skip
// under Node 22 with a counted reason (`nodeGate` in apply-harness-rows.ts); the owner then decided (T7.10b's Q1, with
// the measured times) that the Node 24 legs run in 4 windows shards (Δ-96; made in ci.yml and release.yml by T7.13, whose
// joint rows, a start file's rule 1 in front of the real apply, are apply-joint.*.test.ts, beside apply-script's). The
// harness's own start-file rows are three shared files since T7.10b round 9 (Q-3: this file was 64 s on the box with
// all of them): this file (the goldens' coverage, the stand-in proofs, a volume without hard links, the need
// file-symlink; 23 s), launcher-recovery.steps.test.ts (T7.0e's three-start rows: S5's slow app, S4's other Kit; 25 s)
// and launcher-recovery.rotation.test.ts (the masters' rotation and the wait between a row's steps; 17 s). The hostile
// roots (29 names and a `subst` letter root by 12 scenarios) run on CI as a fixed subset in which every root stands
// once and every scenario at least once (24 cmd rows, 29 per bash twin), the full product only under
// HILBERTRAUM_APPLY_BOX=1. The bash files run on ubuntu and macOS (both twins on each; each file timed as registerRows
// runs it with CI's options in WSL by T7.10b round 13: rules 13.5 s, counter 14.4 s, environment 2.2 s, roots 4.4 s, so
// at most about 33 s on CI taken as twice that and about 4 s of file start; T7.0e round 4's WSL sweep, the rows' own
// times summed over both twins: rules 17.8 s, its pty row's resume living 2 s per twin, counter 14.4 s, environment
// 2.6 s, roots 4.5 s, so at most about 40 s on CI, and T7.0e round 5's the same within a few tenths, its one sh row
// 65 ms (rules 17.6 s, counter 14.1 s, environment 2.5 s, roots 4.4 s); a sweep that once took 1.5 s a row ran the
// user's ~/.bashrc in each helper shell, which the harness now starts with stdin ignored, T7.4b review N-7), and on
// Windows under Git Bash with HILBERTRAUM_SCRIPT_SH_LEG=1 (the script-legs.ts
// precedent; the .command's macOS-only part, ditto, is the harness's stub everywhere). That local leg (no CI leg sets
// HILBERTRAUM_SCRIPT_SH_LEG; the bash rows run on CI on ubuntu and macOS) once let `r1-check-starts-no-resume [sh]:
// mutated (the resume started under --check)` come back green (3 in 8 on 2026-12-02; T7.10 re-check 2, T7.10b review
// m-5). Under MSYS the backgrounded resume's parent subshell ends at once, so the run's process tree never shows it, and
// the harness read the records while the resume's was still being written. Since T7.10b round 6 the harness waits for
// every MSYS process that carries the run's HRH_REC, as it does on POSIX (`procmark.sh`): 20 of 20 red on the box.
//
// To run one case alone: `npx vitest run tests/integration/launcher-recovery.cmd.test.ts -t "r1-first-resume"` once the
// file is on, or `node apps/desktop/tests/helpers/apply-harness.ts run start-file-cases r1-first-resume cmd`.

import { afterAll, afterEach, describe, expect, it } from 'vitest'
import fs, { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readLastValidLine } from '../../src/main/services/updates/last-result'
import { NODE_STAGING_FS } from '../../src/main/services/updates/staging'
import { endProcessWatch, fillPath, FIXTURES_DIR, Harness, host, lintCase, loadSuite, loadToday, rowsFor, stepsOf, twinSkip, TWIN_OS, type CaseTwin, type Row, type RunResult } from '../helpers/apply-harness'
import { ROW_FILES, rowsOf } from '../helpers/apply-harness-rows'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'

const SUITE = 'start-file-cases'
const suite = loadSuite(SUITE)
const INTEGRATION = __dirname

describe('the start-file goldens, as the harness reads them', () => {
  it('reads every case for every one of its twins, today-lines.json markers included', () => {
    const problems = [...suite.cases.values()].flatMap((c) => c.twins.flatMap((twin) => lintCase(suite, c, twin)))
    expect(problems).toEqual([])
    // PROVENANCE.md's count, repeated on purpose: it fails a loader that drops a case file (the lint above would pass).
    // 146 cases, T7.0e's 15 (T7.10b round 8), its batch 2's 5 (round 9), its batch 3's 2 (round 10), its round 2's 4
    // (T7.10b round 12: three replaced at a pause, one resume environment) and its round 3's 24 (T7.10b round 13: an
    // output that cannot be written, a start by a relative path, unreadable files, the NUL byte by bash, the start that
    // never waits, a TZ far from UTC) and its round 4's 4 (T7.10b round 14: an inherited keyword at a plain start and a
    // first count, an entry at the root artifact's own name in previous/, rule 1 under a pty session's hang-up) and its
    // round 5's 2 (T7.10b round 15: a cmd with delayed expansion on in a root holding !, the root's app without its
    // execute bit).
    expect(suite.cases.size).toBe(202)
  })

  it('gives every case of every twin exactly one row file, and every row file registers its own rows', () => {
    const files = Object.entries(ROW_FILES).filter(([, spec]) => spec.suite === SUITE)
    for (const [name] of files) expect(readFileSync(join(INTEGRATION, name), 'utf8'), name).toContain(`registerRows('${name}'`)
    // A script's roots rows lie in one roots file or in its parts 1 to n of n (apply-script.test.ts's form, T7.2 review
    // S3; T7.10b round 9 split cmd's in two), each part exactly once.
    for (const script of ['cmd', 'sh'] as const) {
      const parts = files.filter(([, s]) => s.script === script && s.files === 'roots').map(([, s]) => ('part' in s ? s.part : undefined))
      const n = parts[0]?.[1] ?? 1
      expect(parts.map((p) => (p ? `${p[0]}/${p[1]}` : '1/1')).sort(), `${script}: the roots files are parts 1 to n of n`).toEqual(Array.from({ length: n }, (_, i) => `${i + 1}/${n}`).sort())
    }
    const titles = files.filter(([, s]) => s.files !== 'roots').flatMap(([, s]) => rowsOf(s).map((r) => `${r.caseId} [${r.twin}]`))
    expect(new Set(titles).size).toBe(titles.length)
    expect(titles).toHaveLength([...suite.cases.values()].reduce((n, c) => n + c.twins.length, 0))
    // PROVENANCE.md's 485 case-and-twin runs (372, T7.0e's 38, 11 and 3 in its three batches, 4 cmd rows in its round 2,
    // 46 in its round 3: 1 cmd, 21 sh, 24 command, 9 in its round 4: 1 cmd, 4 sh, 4 command, and 2 in its round 5: 1 cmd,
    // 1 sh), repeated on purpose: it fails a loader that drops a case file.
    expect(titles).toHaveLength(485)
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
    }
  })

  // T7.10b round 10 (the orchestrator's sentence after T7.0e's m-6 note): `{other.os}` is the system of `{other.app}`, so
  // CE-F5's drive is the two-system drive it describes (cmd and command: the AppImage, linux; sh: the portable exe, win32).
  it('fills {other.os} with the system of {other.app}, for every twin', () => {
    const twinOfApp = (name: string): 'cmd' | 'sh' | 'command' | undefined => (['cmd', 'sh', 'command'] as const).find((t) => (suite.drive.twins[t].app ?? '').replace('<v>', '1.1.0') === name)
    for (const twin of ['cmd', 'sh', 'command'] as const) {
      const n = { twin, os: TWIN_OS[twin], script: suite.drive.twins[twin].start ?? '' }
      const app = fillPath(SUITE, '{other.app:1.1.0}', n)
      const of = twinOfApp(app)
      expect(of, `${twin}: {other.app:1.1.0} is ${app}, an artifact of another twin`).not.toBeUndefined()
      expect(of, `${twin}: another system's artifact`).not.toBe(twin)
      expect(fillPath(SUITE, '{other.os}', n), `${twin}: {other.os} beside ${app}`).toBe(TWIN_OS[of ?? twin])
    }
  })

  it("expects only last-result.txt lines release 1 reads as valid, and the ones a case says it refuses are refused (last-result.ts)", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-lastresult-'))
    const problems: string[] = []
    let refused = 0
    let n = 0
    for (const c of suite.cases.values()) {
      for (const step of stepsOf(suite, c)) {
        for (const e of step.expect.lastResult ?? []) {
          const line = (typeof e === 'string' ? e : e.line).replace(/<token>/g, c.tokenIs ?? '271828182845')
          const file = join(dir, `l${n++}.txt`)
          writeFileSync(file, `\n${line}\n`)
          const read = await readLastValidLine(file, NODE_STAGING_FS, process.platform)
          const valid = read !== null && `${read.code} ${read.version} ${read.token}` === line.split(/\s+/).slice(0, 3).join(' ')
          const want = typeof e === 'string' || e.readerValid !== false
          if (!want) refused++
          if (valid !== want) problems.push(`${c.id}: ${line} reads as ${valid ? 'valid' : 'not valid'}`)
        }
      }
    }
    expect(problems).toEqual([])
    expect(refused).toBeGreaterThan(0)
  })

  it("today-lines.json: ASCII templates, a source for every marker the cases use, placeholders {root}, {app}, {apps} only", () => {
    const bytes = readFileSync(join(FIXTURES_DIR, SUITE, 'today-lines.json'))
    expect([...bytes].every((b) => b === 0x0a || (b >= 0x20 && b <= 0x7e)), 'ASCII and LF only').toBe(true)
    const today = loadToday()
    const used = new Set<string>()
    for (const c of suite.cases.values()) for (const s of stepsOf(suite, c)) for (const p of s.expect.printed ?? []) if (typeof p === 'object' && 'today' in p) used.add(p.today)
    expect(Object.keys(today.markers).sort()).toEqual([...used].sort())
    const templates = [...Object.values(today.markers).flatMap((m) => Object.values(m).flat()), ...Object.values(today.afterListed).flat()]
    for (const t of templates) {
      expect(t.from, 'each template names its source lines').toMatch(/^:\d+/)
      for (const l of t.lines) expect(l.replace(/\{root\}|\{app\}|\{apps\}/g, ''), l).not.toMatch(/[{}]/)
    }
  })

  // T7.0b re-check N-2, T7.10 review m-5: what the rows need is a code page of one byte per character in both spawn forms
  // (never UTF-8, which a console inherited from the harness's own could give), whichever single-byte page the host has.
  it.skipIf(process.platform !== 'win32')('runs cmd at a single-byte code page in a console of its own and detached alike, never UTF-8 (T7.0b re-check N-2)', async () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const bytes = await hn.calibrationBytes()
      for (const [form, b] of Object.entries(bytes)) {
        expect(b.toString('hex'), `${form}: U+00E4 written as one byte (not c3a4, UTF-8)`).toMatch(/^[0-9a-f]{2}$/)
      }
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  })
})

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
const lf = (lines: string[]): string => lines.map((l) => `${l}\n`).join('')

const CMD_FALLTHROUGH = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'set "HILBERTRAUM_DRIVE_ROOT=%~dp0"',
  'set "HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests"',
  'set "APP="',
  'for %%f in ("%~dp0HilbertRaum-*-portable.exe") do if not defined APP set "APP=%%f"',
  'if exist "%~dp0updates\\applying\\" (',
  '  2>nul (>>"%~dp0updates\\update.log" echo(',
  '  )',
  '  2>nul (>>"%~dp0updates\\update.log" echo r1-launcher win32 launcher-fallthrough reason=no-script code=UPD-LAUNCH-FALLTHROUGH d="%date:"=% %time:"=%")',
  '  echo.',
  '  echo   The update in progress could not continue from here.',
  '  echo   Your workspace is unchanged. See READ ME FIRST.txt on the drive.',
  '  echo.',
  ')',
  '(',
  '  start "" "%APP%"',
  '  exit /b 0',
  ')'
])

const CMD_TWO_APPS = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'set "APP_COUNT=0"',
  'for %%f in ("%~dp0HilbertRaum-*-portable.exe") do set /a APP_COUNT+=1',
  'if %APP_COUNT% GTR 1 (',
  '  echo.',
  '  echo   More than one HilbertRaum app was found on this drive:',
  '  for %%f in ("%~dp0HilbertRaum-*-portable.exe") do echo     %%~nxf',
  '  echo.',
  '  echo   Two versions must never run from one drive. Keep only the newest',
  '  echo   HilbertRaum-...-portable.exe, delete the older one, then start again.',
  '  echo   See docs\\troubleshooting.md, "Two app versions on the drive".',
  '  echo.',
  '  echo   If this appeared after an update, do not delete anything yet.',
  '  echo   See READ ME FIRST.txt on the drive.',
  '  echo.',
  '  2>nul (>>"%~dp0updates\\update.log" echo(',
  '  )',
  '  2>nul (>>"%~dp0updates\\update.log" echo r1-launcher win32 launcher-two-apps count=%APP_COUNT% d="%date:"=% %time:"=%")',
  '  pause',
  '  exit /b 1',
  ')'
])

const CMD_CHECK = crlf([
  '@echo off',
  'setlocal enableextensions',
  'set "HILBERTRAUM_DRIVE_ROOT=%~dp0"',
  'set "HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests"',
  'set "APP="',
  'for %%f in ("%~dp0HilbertRaum-*-portable.exe") do if not defined APP set "APP=%%f"',
  'if not defined APP (',
  '  echo.',
  '  echo   Could not find the HilbertRaum app on this drive.',
  '  echo   Make sure HilbertRaum-...-portable.exe is in this folder.',
  '  echo   See docs\\troubleshooting.md for help.',
  '  echo.',
  '  exit /b 1',
  ')',
  'setlocal enabledelayedexpansion',
  'echo.',
  'echo   HilbertRaum launcher check',
  'echo   Drive root : !HILBERTRAUM_DRIVE_ROOT!',
  'echo   Manifests  : !HILBERTRAUM_MANIFESTS_DIR!',
  'echo   App        : !APP!',
  'if exist "!HILBERTRAUM_DRIVE_ROOT!updates\\update.log" echo   Update log :',
  'if exist "!HILBERTRAUM_DRIVE_ROOT!updates\\update.log" type "!HILBERTRAUM_DRIVE_ROOT!updates\\update.log"',
  'if not exist "!HILBERTRAUM_DRIVE_ROOT!updates\\update.log" echo   Update log : none on this drive',
  'echo   Nothing was started.',
  'echo.',
  'exit /b 0'
])

/** rule 2's pick=first: the first previous/ artifact the for loop lists moves to the root and starts. */
const CMD_PICK_FIRST = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'set "HILBERTRAUM_DRIVE_ROOT=%~dp0"',
  'set "HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests"',
  'set "RP="',
  'for %%f in ("%~dp0updates\\previous\\HilbertRaum-*-portable.exe") do if not defined RP set "RP=%%~nxf"',
  '>nul 2>nul move /y "%~dp0updates\\previous\\%RP%" "%~dp0%RP%"',
  '2>nul (>>"%~dp0updates\\update.log" echo(',
  ')',
  '2>nul (>>"%~dp0updates\\update.log" echo r1-launcher win32 launcher-restore pick=first d="%date:"=% %time:"=%")',
  '(',
  '  start "" "%~dp0%RP%"',
  '  exit /b 0',
  ')'
])

const SH_PICK_FIRST = lf([
  '#!/usr/bin/env bash',
  'set -euo pipefail',
  'DIR="$(cd "$(dirname "$0")" && pwd)"',
  'export HILBERTRAUM_DRIVE_ROOT="$DIR"',
  'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"',
  'RP=""',
  'for f in "$DIR"/updates/previous/HilbertRaum-*.AppImage; do if [ -z "$RP" ]; then RP="$f"; fi; done',
  'mv -f "$RP" "$DIR/"',
  `printf '\\nr1-launcher linux launcher-restore pick=first t=%s\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$DIR/updates/update.log"`,
  'APP="$DIR/${RP##*/}"',
  'chmod +x "$APP"',
  'exec "$APP"'
])

const bashFallthrough = (os: 'linux' | 'darwin'): string[] => [
  'set -euo pipefail',
  'DIR="$(cd "$(dirname "$0")" && pwd)"',
  'export HILBERTRAUM_DRIVE_ROOT="$DIR"',
  'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"',
  'if [ -d "$DIR/updates/applying" ]; then',
  `  printf '\\nr1-launcher ${os} launcher-fallthrough reason=no-script code=UPD-LAUNCH-FALLTHROUGH t=%s\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$DIR/updates/update.log"`,
  '  echo',
  '  echo "  The update in progress could not continue from here."',
  '  echo "  Your workspace is unchanged. See READ ME FIRST.txt on the drive."',
  '  echo',
  'fi'
]

const SH_FALLTHROUGH = lf(['#!/usr/bin/env bash', ...bashFallthrough('linux'), 'APP=""', 'for f in "$DIR"/HilbertRaum-*.AppImage; do if [ -z "$APP" ]; then APP="$f"; fi; done', 'chmod +x "$APP"', 'exec "$APP"'])

const COMMAND_FALLTHROUGH = lf([
  '#!/bin/bash',
  ...bashFallthrough('darwin'),
  'ZIP=""',
  'for f in "$DIR"/HilbertRaum-*-mac-arm64.app.zip; do if [ -z "$ZIP" ]; then ZIP="$f"; fi; done',
  'CACHE="$HOME/Library/Caches/HilbertRaum/$(basename "$ZIP" .zip)"',
  'echo "  First run for this version: unpacking the app (about 400 MB, one time)..."',
  'mkdir -p "$CACHE.partial"',
  'ditto -x -k "$ZIP" "$CACHE.partial"',
  'mv "$CACHE.partial" "$CACHE"',
  'exec "$CACHE/HilbertRaum.app/Contents/MacOS/HilbertRaum"'
])

const SH_CHECK = lf([
  '#!/usr/bin/env bash',
  'set -euo pipefail',
  'DIR="$(cd "$(dirname "$0")" && pwd)"',
  'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"',
  'APP=""',
  'for c in "$DIR"/HilbertRaum-*.AppImage; do if [ -f "$c" ] && [ -z "$APP" ]; then APP="$c"; fi; done',
  'if [ -z "$APP" ]; then',
  '  echo',
  '  echo "  Could not find the HilbertRaum AppImage on this drive."',
  '  echo "  See docs/troubleshooting.md for help."',
  '  echo',
  '  exit 1',
  'fi',
  'echo',
  'echo "  HilbertRaum launcher check"',
  'echo "  Drive root : $DIR"',
  'echo "  Manifests  : $HILBERTRAUM_MANIFESTS_DIR"',
  'echo "  App        : $APP"',
  'if [ -f "$DIR/updates/update.log" ]; then echo "  Update log :"; cat "$DIR/updates/update.log"; else echo "  Update log : none on this drive"; fi',
  'echo "  Nothing was started."',
  'echo',
  'exit 0'
])

/** --check that does not follow a link at updates/update.log (5.6: `cat` of a link to a device would never end). */
const SH_CHECK_NO_LINK = SH_CHECK.replace('if [ -f "$DIR/updates/update.log" ]; then', 'if [ -f "$DIR/updates/update.log" ] && [ ! -L "$DIR/updates/update.log" ]; then')

const COMMAND_NO_APP = lf([
  '#!/bin/bash',
  'echo',
  'echo "  Could not find the HilbertRaum app on this drive."',
  `echo "  Expected 'HilbertRaum.app' or 'HilbertRaum-<version>-mac-arm64.app.zip' in this folder."`,
  'echo "  See docs/troubleshooting.md for help."',
  'echo',
  'exit 1'
])

/** rule 2's pick=only (r2-only): the one previous/ artifact moved to the root and started. */
const CMD_PICK_ONLY = CMD_PICK_FIRST.replace('launcher-restore pick=first', 'launcher-restore pick=only')

/** Today's unpack branch of the .command (23d4aad4 :107, :128-129, :133, :139, :155, :200, :216-236) on `$ZIP`, then its start. */
const commandUnpackAndStart = [
  'CACHE="$HOME/Library/Caches/HilbertRaum/$(basename "$ZIP" .zip)"',
  'if [ ! -d "$CACHE" ]; then',
  '  echo "  First run for this version: unpacking the app (about 400 MB, one time)..."',
  '  PARTIAL="$CACHE.partial.$$"',
  '  mkdir -p "$(dirname "$PARTIAL")"',
  '  mkdir "$PARTIAL"',
  '  ditto -x -k "$ZIP" "$PARTIAL"',
  '  mv "$PARTIAL" "$CACHE"',
  'fi',
  'APP=""',
  'for candidate in "$CACHE"/*.app; do if [ -d "$candidate" ]; then APP="$candidate"; break; fi; done',
  'exec "$APP/Contents/MacOS/$(basename "$APP" .app)"'
]

/** r2-first-no-unconfirmed for the .command: rule 2's pick=first on the zips of previous/, then today's unpack branch. */
const COMMAND_PICK_FIRST = lf([
  '#!/bin/bash',
  'set -euo pipefail',
  'DIR="$(cd "$(dirname "$0")" && pwd)"',
  'export HILBERTRAUM_DRIVE_ROOT="$DIR"',
  'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"',
  'RP=""',
  'for f in "$DIR"/updates/previous/HilbertRaum-*-mac-arm64.app.zip; do if [ -f "$f" ] && [ -z "$RP" ]; then RP="$f"; fi; done',
  'mv -f "$RP" "$DIR/"',
  `printf '\\nr1-launcher darwin launcher-restore pick=first t=%s\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$DIR/updates/update.log"`,
  'ZIP="$DIR/${RP##*/}"',
  ...commandUnpackAndStart
])

/**
 * ctr-ii-move-back-fails, both steps (the one `steps` case): the counter's fallback and rule 2 as record 5.6 gives them for
 * this drive (unconfirmed.txt names 1.1.0, launch-count.txt 2): step 1's move back fails (the case's fault), so it starts in
 * place; step 2, with no fault, restores. For the sh twin, then today's chmod and exec; for the .command, the zips and
 * today's unpack branch (step 2 starts the zip step 1 unpacked: its cache is there, so no unpack line and no ditto).
 */
const ctrIiMoveBackFails = (os: 'linux' | 'darwin'): string[] => {
  const glob = os === 'linux' ? 'HilbertRaum-*.AppImage' : 'HilbertRaum-*-mac-arm64.app.zip'
  const uvName = os === 'linux' ? 'HilbertRaum-$UV.AppImage' : 'HilbertRaum-$UV-mac-arm64.app.zip'
  return [
    'set -euo pipefail',
    'DIR="$(cd "$(dirname "$0")" && pwd)"',
    'export HILBERTRAUM_DRIVE_ROOT="$DIR"',
    'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"',
    `hr_log() { printf '\\nr1-launcher ${os} %s t=%s\\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$DIR/updates/update.log" || true; }`,
    'UV=1.1.0',
    'A=""',
    `for f in "$DIR"/${glob}; do if [ -f "$f" ] && [ -z "$A" ]; then A="$f"; fi; done`,
    `if [ -n "$A" ] && [ "\${A##*/}" = "${uvName}" ]; then`,
    '  printf \'%s %s\\n\' 3 "$UV" > "$DIR/updates/launch-count.txt"',
    '  hr_log "counter n=3 version=$UV"',
    '  PF=""',
    `  for f in "$DIR"/updates/previous/${glob}; do if [ -f "$f" ]; then PF="$f"; fi; done`,
    '  printf \'\\nfallback %s %s\\n\' "$UV" "$RANDOM$RANDOM$RANDOM" >> "$DIR/updates/last-result.txt"',
    '  mv -f "$A" "$DIR/updates/previous/" 2>/dev/null || true',
    '  if [ ! -e "$A" ] && [ -e "$DIR/updates/previous/${A##*/}" ]; then',
    '    mv -f "$PF" "$DIR/" 2>/dev/null || true',
    '    if [ ! -e "$PF" ] && [ -e "$DIR/${PF##*/}" ]; then',
    '      rm -f "$DIR/updates/unconfirmed.txt" "$DIR/updates/launch-count.txt" 2>/dev/null || true',
    '      hr_log "counter-fallback version=$UV"',
    '    else',
    '      hr_log "counter-stop reason=move-failed version=$UV"',
    '    fi',
    '  else',
    '    hr_log "counter-stop reason=move-failed version=$UV"',
    '  fi',
    'fi',
    'A=""',
    `for f in "$DIR"/${glob}; do if [ -f "$f" ] && [ -z "$A" ]; then A="$f"; fi; done`,
    'if [ -z "$A" ]; then',
    '  RP=""',
    `  for f in "$DIR"/updates/previous/${glob}; do`,
    `    if [ -f "$f" ] && [ "\${f##*/}" != "${uvName}" ]; then RP="$f"; fi`,
    '  done',
    '  mv -f "$RP" "$DIR/" 2>/dev/null || true',
    '  if [ ! -e "$RP" ] && [ -e "$DIR/${RP##*/}" ]; then',
    '    hr_log "launcher-restore pick=other"',
    '    A="$DIR/${RP##*/}"',
    '  else',
    '    hr_log "launcher-restore-in-place pick=other"',
    '    A="$RP"',
    '  fi',
    'fi',
    ...(os === 'linux' ? ['chmod +x "$A" 2>/dev/null || true', 'exec "$A"'] : ['ZIP="$A"', ...commandUnpackAndStart])
  ]
}
const SH_CTR_II = lf(['#!/usr/bin/env bash', ...ctrIiMoveBackFails('linux')])
const COMMAND_CTR_II = lf(['#!/bin/bash', ...ctrIiMoveBackFails('darwin')])

/** plain-start-with-updates-folder for sh: today's start of the one AppImage (an empty updates/ folder, no update state). */
const SH_PLAIN = lf([
  '#!/usr/bin/env bash',
  'set -euo pipefail',
  'DIR="$(cd "$(dirname "$0")" && pwd)"',
  'export HILBERTRAUM_DRIVE_ROOT="$DIR"',
  'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"',
  'APP=""',
  'for f in "$DIR"/HilbertRaum-*.AppImage; do if [ -f "$f" ] && [ -z "$APP" ]; then APP="$f"; fi; done',
  'chmod +x "$APP"',
  'exec "$APP"'
])

/**
 * T7.0e S6 (T7.10b round 10): the plain start with record 5.6's guarded chmod (step (5) at 11d7b214: `chmod +x "$APP"
 * 2>/dev/null || true`), for plain-start-app-mode-cannot-change, whose `mode` fault fails that chmod on stderr.
 */
const SH_PLAIN_GUARDED = SH_PLAIN.replace('chmod +x "$APP"\n', 'chmod +x "$APP" 2>/dev/null || true\n')

/**
 * T7.0e S7 and S8 (T7.10b round 10): r1-markers-used for sh, its line written by hr_log as record 5.6 "The bash texts"
 * gives it (0512787c): one date write of the whole frame, and with no date at all (127) printf's line with an empty t=.
 */
const SH_MARKERS_USED_HRLOG = lf([
  '#!/usr/bin/env bash',
  'set -euo pipefail',
  'DIR="$(cd "$(dirname "$0")" && pwd)"',
  'export HILBERTRAUM_DRIVE_ROOT="$DIR"',
  'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"',
  'hr_log() {',
  '  local hr_l="r1-launcher linux $1" hr_rc=0',
  '  date -u "+%n${hr_l//[%]/%%} t=%Y-%m-%dT%H:%M:%SZ" 2>/dev/null >> "$DIR/updates/update.log" || hr_rc=$?',
  `  if [ "$hr_rc" -eq 127 ]; then printf '\\n%s\\n' "$hr_l t=" >> "$DIR/updates/update.log" || true; fi`,
  '}',
  'if [ -d "$DIR/updates/applying" ]; then',
  '  hr_log "launcher-fallthrough reason=markers-used code=UPD-LAUNCH-FALLTHROUGH"',
  '  echo',
  '  echo "  The update in progress could not continue from here."',
  '  echo "  Your workspace is unchanged. See READ ME FIRST.txt on the drive."',
  '  echo',
  'fi',
  'APP=""',
  'for f in "$DIR"/HilbertRaum-*.AppImage; do if [ -z "$APP" ]; then APP="$f"; fi; done',
  'chmod +x "$APP"',
  'exec "$APP"'
])

/** The same for the .command: the one zip, unpacked by today's branch (its cache is missing: the unpack line prints). */
const COMMAND_PLAIN = lf([
  '#!/bin/bash',
  'set -euo pipefail',
  'DIR="$(cd "$(dirname "$0")" && pwd)"',
  'export HILBERTRAUM_DRIVE_ROOT="$DIR"',
  'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"',
  'ZIP=""',
  'for f in "$DIR"/HilbertRaum-*-mac-arm64.app.zip; do if [ -f "$f" ] && [ -z "$ZIP" ]; then ZIP="$f"; fi; done',
  ...commandUnpackAndStart
])

/**
 * T7.10 review m-2 on the bash twins (re-check N-3): the last-result.txt lines, the rest of the drive and a folder's
 * listing stay judged on the sh and command rows too (ubuntu, macOS, the Git Bash leg), each mutation red for its judge.
 */
const PLAIN_AT = 'export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"'
const bashGuards: Mutation[] = [
  { name: 'an extra last-result.txt line', edits: [[PLAIN_AT, `${PLAIN_AT}\nprintf '\\napplied 1.1.0 123456\\n' >> "$DIR/updates/last-result.txt"`]], red: /^lastResult: 0 lines expected, 1 appended/ },
  { name: 'a file no key names rewritten', edits: [[PLAIN_AT, `${PLAIN_AT}\nprintf '{"x":1}\\n' > "$DIR/config/drive.json"`]], red: /^rest: config\/drive\.json changed/ },
  { name: 'a stray file left in updates/', edits: [[PLAIN_AT, `${PLAIN_AT}\n: > "$DIR/updates/stray.tmp"`]], red: /^after only updates: extra \["stray\.tmp"\]/ },
  { name: 'a last-result.txt created empty', edits: [[PLAIN_AT, `${PLAIN_AT}\n: > "$DIR/updates/last-result.txt"`]], red: /^lastResult: updates\/last-result\.txt was created/ }
]

/** Rule 1's resume as a start file starts it (record 5.6), for a stand-in that wrongly starts it under /check. */
const CMD_RESUME = 'start "" /min /d "%~dp0updates\\applying" "%SystemRoot%\\System32\\cmd.exe" /d /c .\\apply.cmd resume'
const SH_RESUME = '(cd "$DIR/updates/applying" && nohup bash ./apply.sh resume </dev/null >/dev/null 2>&1 &)'

const printedRed = /^printed: differs at line/
const unpackLine = 'echo "  First run for this version: unpacking the app (about 400 MB, one time)..."'

const PROOFS: Proof[] = [
  {
    twin: 'cmd',
    caseId: 'r1-no-script',
    text: CMD_FALLTHROUGH,
    mutations: [
      { name: 'a printed line changed by one character', edits: [['could not continue', 'could not contimue']], red: printedRed },
      { name: 'the exit code', edits: [['exit /b 0', 'exit /b 3']], red: /^exit: 3, expected 0$/ },
      { name: 'a log line without its code field', edits: [[' code=UPD-LAUNCH-FALLTHROUGH', '']], red: /^log line 1: expected/ },
      { name: 'a wrong variable', edits: [['MANIFESTS_DIR=%~dp0model-manifests', 'MANIFESTS_DIR=%~dp0manifests']], red: /^started .*: HILBERTRAUM_MANIFESTS_DIR / },
      { name: 'the wrong tree: a marker created', edits: [['if exist "%~dp0updates\\applying\\" (', '>"%~dp0updates\\applying\\launch-1" type nul\r\nif exist "%~dp0updates\\applying\\" (']], red: /^after updates\/applying\/launch-1: expected absent/ },
      { name: 'nothing started', edits: [['  start "" "%APP%"\r\n', '']], red: /^started: 0 starts/ },
      // T7.10 review m-2: a file the case says is not appended to may not be created either.
      { name: 'a last-result.txt created empty', edits: [['  echo.\r\n  echo   The update', '  >"%~dp0updates\\last-result.txt" type nul\r\n  echo.\r\n  echo   The update']], red: /^lastResult: updates\/last-result\.txt was created/ }
    ]
  },
  // T7.10 review M-1: a start made asynchronously (rule 1's resume) is seen once every process of the run has ended.
  {
    twin: 'cmd',
    caseId: 'r1-check-starts-no-resume',
    text: CMD_CHECK,
    mutations: [{ name: 'the resume started under /check', edits: [['echo   Nothing was started.\r\necho.\r\nexit /b 0', `echo   Nothing was started.\r\necho.\r\n${CMD_RESUME}\r\nexit /b 0`]], red: /^started: nothing may start/ }]
  },
  {
    twin: 'cmd',
    caseId: 'r3-two-apps',
    text: CMD_TWO_APPS,
    mutations: [
      { name: 'the apps not listed', edits: [['do echo     %%~nxf', 'do rem']], red: printedRed },
      { name: 'no pause', edits: [['  pause\r\n', '']], red: printedRed }
    ]
  },
  { twin: 'cmd', caseId: 'check-no-app', text: CMD_CHECK, mutations: [{ name: 'the exit code', edits: [['  exit /b 1', '  exit /b 0']], red: /^exit: 0, expected 1$/ }] },
  {
    twin: 'cmd',
    caseId: 'check-with-update-log',
    text: CMD_CHECK,
    mutations: [{ name: 'the drive root without its backslash', edits: [['Drive root : !HILBERTRAUM_DRIVE_ROOT!', 'Drive root : !HILBERTRAUM_DRIVE_ROOT:~0,-1!']], red: printedRed }]
  },
  // A root the code page writes with bytes of its own (cmd: the umlaut root, OEM; the harness has cmd encode it).
  { twin: 'cmd', caseId: 'check-with-update-log', rootId: 'umlaut', text: CMD_CHECK, mutations: [] },
  // T7.10b round 8 (T7.0e S3): a letter root (`kind: subst`): `{root}` is the letter and its colon, so the variables are
  // `<L>:\` and `<L>:\model-manifests`, and /check prints `Drive root : <L>:\`.
  { twin: 'cmd', caseId: 'check-with-update-log', rootId: 'subst-drive-root', text: CMD_CHECK, mutations: [] },
  { twin: 'cmd', caseId: 'r1-no-script', rootId: 'subst-drive-root', text: CMD_FALLTHROUGH, mutations: [] },
  {
    twin: 'cmd',
    caseId: 'r2-first-no-unconfirmed',
    text: CMD_PICK_FIRST,
    mutations: [{ name: 'the last entry picked, not the first the host lists', edits: [['do if not defined RP set "RP=%%~nxf"', 'do set "RP=%%~nxf"']], red: /^pick: .* moved, but this host lists .* first/ }]
  },
  {
    twin: 'sh',
    caseId: 'r1-no-script',
    text: SH_FALLTHROUGH,
    mutations: [
      { name: 'a printed line changed by one character', edits: [['could not continue', 'could not contimue']], red: printedRed },
      { name: 'a log line without its code field', edits: [[' code=UPD-LAUNCH-FALLTHROUGH', '']], red: /^log line 1: expected/ },
      { name: 'a wrong variable', edits: [['MANIFESTS_DIR="$DIR/model-manifests"', 'MANIFESTS_DIR="$DIR/manifests"']], red: /^started .*: HILBERTRAUM_MANIFESTS_DIR / },
      { name: 'the wrong tree: a marker created', edits: [['if [ -d "$DIR/updates/applying" ]; then', ': > "$DIR/updates/applying/launch-1"\nif [ -d "$DIR/updates/applying" ]; then']], red: /^after updates\/applying\/launch-1: expected absent/ }
    ]
  },
  { twin: 'sh', caseId: 'check-no-app', text: SH_CHECK, mutations: [{ name: 'the exit code', edits: [['  exit 1', '  exit 0']], red: /^exit: 0, expected 1$/ }] },
  {
    twin: 'sh',
    caseId: 'r1-check-starts-no-resume',
    text: SH_CHECK,
    mutations: [{ name: 'the resume started under --check', edits: [['echo "  Nothing was started."\necho\nexit 0', `echo "  Nothing was started."\necho\n${SH_RESUME}\nexit 0`]], red: /^started: nothing may start/ }]
  },
  // T7.10 review B-2: step 1's fault (an mv stub) is gone in step 2, which has none.
  { twin: 'sh', caseId: 'ctr-ii-move-back-fails', text: SH_CTR_II, mutations: [] },
  { twin: 'sh', caseId: 'check-with-update-log', text: SH_CHECK, mutations: [{ name: 'the drive root with a trailing slash', edits: [['Drive root : $DIR"', 'Drive root : $DIR/"']], red: printedRed }] },
  { twin: 'sh', caseId: 'check-with-update-log', rootId: 'cjk', text: SH_CHECK, mutations: [] },
  // T7.10b round 7 (T7.4b STOP-2): a link at updates/update.log is not followed, and the harness judges the link itself
  // (unchanged, nothing written through it), never the bytes it reaches.
  {
    twin: 'sh',
    caseId: 'check-update-log-is-a-link',
    text: SH_CHECK_NO_LINK,
    hostSkip: true,
    mutations: [
      {
        name: 'a line written through the link',
        edits: [['echo "  Nothing was started."', `printf '\\nx\\n' >> "$DIR/updates/update.log"\necho "  Nothing was started."`]],
        red: /^log: updates\/update\.log: written through the link: updates\/elsewhere\.txt, the file it names, changed$/
      },
      {
        name: 'the link replaced by a file',
        edits: [['echo "  Nothing was started."', `rm -f "$DIR/updates/update.log"\n: > "$DIR/updates/update.log"\necho "  Nothing was started."`]],
        red: /^log: updates\/update\.log: a link to "elsewhere\.txt" before the run, a file after it$/
      }
    ]
  },
  {
    twin: 'sh',
    caseId: 'r2-first-no-unconfirmed',
    text: SH_PICK_FIRST,
    mutations: [{ name: 'the last entry picked, not the first the host lists', edits: [['if [ -z "$RP" ]; then RP="$f"; fi', 'RP="$f"']], red: /^pick: .* moved, but this host lists .* first/ }]
  },
  {
    twin: 'command',
    caseId: 'r1-no-script',
    text: COMMAND_FALLTHROUGH,
    mutations: [
      { name: 'the unpack line missing', edits: [['echo "  First run for this version: unpacking the app (about 400 MB, one time)..."', ':']], red: printedRed },
      { name: 'a wrong variable', edits: [['MANIFESTS_DIR="$DIR/model-manifests"', 'MANIFESTS_DIR="$DIR/manifests"']], red: /^started .*: HILBERTRAUM_MANIFESTS_DIR / }
    ]
  },
  { twin: 'command', caseId: 'check-no-app', text: COMMAND_NO_APP, mutations: [{ name: 'the exit code', edits: [['exit 1', 'exit 0']], red: /^exit: 0, expected 1$/ }] },
  // T7.10 re-check N-3: m-2's four guards on the bash twins.
  { twin: 'sh', caseId: 'plain-start-with-updates-folder', text: SH_PLAIN, mutations: bashGuards },
  { twin: 'command', caseId: 'plain-start-with-updates-folder', text: COMMAND_PLAIN, mutations: bashGuards },
  // T7.10 review B-3: the unpack line and one ditto call exactly when the start runs a zip whose cache folder is missing
  // before that start: on a zip rule 2 picked, and not on step 2 of the steps case, whose zip step 1 unpacked.
  {
    twin: 'command',
    caseId: 'r2-first-no-unconfirmed',
    text: COMMAND_PICK_FIRST,
    mutations: [{ name: 'the unpack line dropped', edits: [[`  ${unpackLine}`, '  :']], red: printedRed }]
  },
  {
    twin: 'command',
    caseId: 'ctr-ii-move-back-fails',
    text: COMMAND_CTR_II,
    mutations: [{ name: 'the unpack line printed with the cache present', edits: [[`if [ ! -d "$CACHE" ]; then\n  ${unpackLine}\n`, `${unpackLine}\nif [ ! -d "$CACHE" ]; then\n`]], red: printedRed }]
  },
  // T7.10b round 10 (T7.0e S6): the `mode` fault's chmod stub fails the app's mode change on stderr. The guarded line
  // passes; without `2>/dev/null` its line is printed, without `|| true` set -e ends the file before the start.
  {
    twin: 'sh',
    caseId: 'plain-start-app-mode-cannot-change',
    text: SH_PLAIN_GUARDED,
    mutations: [
      { name: 'the chmod line without 2>/dev/null', edits: [['chmod +x "$APP" 2>/dev/null || true', 'chmod +x "$APP" || true']], red: printedRed },
      { name: 'the chmod line without || true', edits: [['chmod +x "$APP" 2>/dev/null || true', 'chmod +x "$APP" 2>/dev/null']], red: /^started: 0 starts/ },
      // T7.10b round 11 (the re-check's R-1): the app named before another operand still fails, its line not hidden.
      { name: 'the app named before another operand, its error not hidden', edits: [['chmod +x "$APP" 2>/dev/null || true', 'chmod +x "$APP" "$DIR" || true']], red: printedRed }
    ]
  },
  // T7.10b round 10 (T7.0e S7, S8): the `no-program` fault's date stub exits 127, so hr_log writes its line once, with an
  // empty `t=`; the line written only by date (none), or the fallback with a time, fails.
  {
    twin: 'sh',
    caseId: 'r1-markers-used-no-date',
    text: SH_MARKERS_USED_HRLOG,
    mutations: [
      { name: 'no line without date (no fallback)', edits: [[`printf '\\n%s\\n' "$hr_l t=" >> "$DIR/updates/update.log" || true`, ':']], red: /^log: 1 lines expected, 0 appended/ },
      { name: 'the fallback line with a time', edits: [['"$hr_l t="', '"$hr_l t=2026-12-04T00:00:00Z"']], red: /^log line 1: expected/ }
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

// T7.10 review M-4: on a volume without hard links (exFAT: the box rows under HILBERTRAUM_APPLY_ROOT_DIR, S-c) each Windows
// stand-in is a copy of its tag's node copy with the tag's own modification time, judged by size and that time. Simulated
// here without a stick: fs.linkSync throws in this process, as it does on such a volume.
describe.skipIf(process.platform !== 'win32')('a volume without hard links: the stand-ins are copies told apart by size and time (T7.10 review M-4)', () => {
  const realLink = fs.linkSync
  const withoutLinks = async (text: string): Promise<RunResult> => {
    fs.linkSync = ((): never => {
      const e = new Error('EPERM: operation not permitted, link (a volume without hard links)') as NodeJS.ErrnoException
      e.code = 'EPERM'
      throw e
    }) as typeof fs.linkSync
    syncBuiltinESMExports()
    try {
      return await runStandIn({ twin: 'cmd', caseId: 'r2-only', text, mutations: [] }, text)
    } finally {
      fs.linkSync = realLink
      syncBuiltinESMExports()
    }
  }

  it('r2-only [cmd]: a stand-in that moves the one previous/ app to the root and starts it passes', async () => {
    const r = await withoutLinks(CMD_PICK_ONLY)
    expect(r.problems, r.log.join('\n')).toEqual([])
    expect(r.log.join('\n')).toMatch(/no hard links on this volume/)
  }, testBudgetMs(45_000))

  it('r2-only [cmd]: mutated (the app copied, not moved), the stand-in fails', async () => {
    const text = CMD_PICK_ONLY.replace('>nul 2>nul move /y "%~dp0updates\\previous\\%RP%"', '>nul 2>nul copy /y "%~dp0updates\\previous\\%RP%"')
    expect(text).not.toBe(CMD_PICK_ONLY)
    const r = await withoutLinks(text)
    expect(r.problems.some((x) => /^after updates\/previous\/HilbertRaum-1\.0\.0-portable\.exe: expected absent/.test(x)), r.problems.join('\n')).toBe(true)
  }, testBudgetMs(45_000))
})

// T7.10b round 8 (T7.0e S1): a `link` entry's cmd row needs a host that can make a symbolic link to a file; where none can
// be made (Windows without the privilege or Developer Mode) the row is a counted skip, never a pass.
describe('the need file-symlink of a link case (T7.10b round 8, T7.0e S1)', () => {
  it("skips, counted, the cmd rows of the two link cases where file symlinks cannot be made, and runs them where they can", () => {
    const at = (symlinks: boolean): Row[] => rowsFor(SUITE, 'cmd', ['counter.json'], { ...host(), os: 'win32', symlinks }).filter((r) => r.caseId.startsWith('ctr-i-confirmed-is-a-'))
    const without = at(false)
    expect(without.map((r) => r.caseId).sort()).toEqual(['ctr-i-confirmed-is-a-dangling-link', 'ctr-i-confirmed-is-a-live-link'])
    for (const r of without) expect(r.skip, r.title).toMatch(/needs file-symlink/)
    for (const r of at(true)) expect(r.skip, r.title).toBeNull()
  })
})
