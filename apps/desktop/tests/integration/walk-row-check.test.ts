import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'
import { Run, type RowResult } from '../helpers/update-walk'

// App-update P11a T11.1, review S3-6 (docs/app-updates.md §10.4): scripts/release/walk-row-check.mjs, the step after a
// job's last walk part in .github/workflows/update-walk.yml (update-walk-workflow.test.ts holds that wiring). It is what
// makes a part that walked nothing fail: a `-t` filter that matches a renamed row selects nothing, and vitest then passes
// the part. So the job passes only when every row it walked is `passed` in the walk's own record, the run marker
// `hr-walk-run.json` of the one run folder `hr-walk-<12 hex>` in the walk's temp folder (tests/helpers/update-walk.ts:
// newRun, Run.recordRow). Plain Node, so T11.1b's macOS and Linux jobs call it as the Windows jobs do. Each row runs the
// script as the workflow does, as a program, on a scratch temp folder laid out as the walk leaves it.

const SCRIPT = join(REPO_ROOT, 'scripts', 'release', 'walk-row-check.mjs')
/** windows-11-arm's rows (A1): part 1's G0, W1, K1 and part 3's G0, F-E, as the workflow's WALK_ROWS holds them. */
const ROWS = '1:G0 1:W1 1:K1 3:G0 3:F-E'
type Results = Record<string, Record<string, string>>
/** Every row of ROWS passed; a row the job did not walk (K1b) failed, which the check never reads. */
const PASSED: Results = { '1': { G0: 'passed', W1: 'passed', K1: 'passed', K1b: 'failed' }, '3': { G0: 'passed', 'F-E': 'passed' } }
const without = (r: Results, part: string, row: string): Results => ({ ...r, [part]: Object.fromEntries(Object.entries(r[part]!).filter(([name]) => name !== row)) })
const withResult = (r: Results, part: string, row: string, result: string): Results => ({ ...r, [part]: { ...r[part], [row]: result } })

/** A temp folder as the walk leaves it: `runs` run folders with their marker and their logs folder beside, the decoys' folder. */
function walkTemp(results: Results, runs = 1): string {
  const temp = tempRoot('walk-row-check')
  for (let i = 0; i < runs; i++) {
    const id = `0123456789a${i}`
    const dir = join(temp, `hr-walk-${id}`)
    mkdirSync(dir)
    const marker = Object.fromEntries(Object.entries(results).map(([part, rows]) => [part, Object.fromEntries(Object.entries(rows).map(([row, result]) => [row, { result, at: '2026-12-15T01:40:00.000Z' }]))]))
    writeFileSync(join(dir, 'hr-walk-run.json'), `${JSON.stringify({ run: id, created: '2026-12-15T01:15:00.000Z', part: '3', results: marker })}\n`)
    mkdirSync(join(temp, `hr-walk-${id}-logs`))
  }
  mkdirSync(join(temp, 'hr-walk-decoy-0123456789ab'))
  return temp
}

/** The script's own lines on a stream (Node may add warning lines of its own). */
const ownLines = (text: unknown): string[] =>
  String(text ?? '')
    .split(/\r?\n/)
    .filter((l) => l.startsWith('walk-row-check'))
/** The script run as the workflow runs it: plain Node, no shell; bounded, and ended at the bound. */
function check(args: string[], env: NodeJS.ProcessEnv = process.env): { status: number | null; out: string[]; err: string[] } {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env, timeout: hangBudgetMs(10_000), windowsHide: true })
  expect(r.error, 'the script ran and ended').toBeUndefined()
  return { status: r.status, out: ownLines(r.stdout), err: ownLines(r.stderr) }
}

describe('walk-row-check.mjs: a job passes only when every row it walked passed (P11a T11.1, review S3-6)', () => {
  it('exits 0 when every row passed in the one run folder of the walk’s temp folder, the OS temp folder by default, as the workflow calls it', () => {
    const temp = walkTemp(PASSED)
    // The workflow passes its WALK_ROWS as one argument and no folder: the walk's own temp folder is the OS one.
    const r = check([ROWS], { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp })
    expect(r.err).toEqual([])
    expect(r.out.slice(0, 5)).toEqual(ROWS.split(' ').map((row) => `walk-row-check: row ${row}: passed`))
    expect(r.out[5]).toMatch(/^walk-row-check: every row of 5 passed in .+hr-walk-0123456789a0[\\/]hr-walk-run\.json$/)
    expect(r.status).toBe(0)
  })

  it('takes the temp folder with either separator, and the rows one to an argument', () => {
    const temp = walkTemp(PASSED)
    for (const given of [temp, temp.split(sep).join('/')]) expect(check(['--temp', given, ...ROWS.split(' ')]).status, given).toBe(0)
  })

  // T11.R L1 (the exit code review): the walk has parts 0 to 7 (P11a T11.8 added 4 to 7, walked on the owner's box), so a
  // row of a later part reads as a row, not as a usage error. App-update P11b T11.6 adds part 8 (the engines after an
  // update), which the macOS and Linux jobs walk too: its rows must read as rows.
  it('reads the rows of parts 4 to 8 (T11.R L1; P11b T11.6 part 8)', () => {
    const later: Results = { '4': { G0: 'passed', UNC: 'passed' }, '5': { 'TM-E': 'passed' }, '6': { 'D61-16': 'passed' }, '7': { 'R7-W': 'passed' }, '8': { EP: 'passed' } }
    const rows = '4:G0 4:UNC 5:TM-E 6:D61-16 7:R7-W 8:EP'
    const r = check(['--temp', walkTemp(later), rows])
    expect(r.err).toEqual([])
    expect(r.out.slice(0, 6)).toEqual(rows.split(' ').map((row) => `walk-row-check: row ${row}: passed`))
    expect(r.status).toBe(0)
  })

  it.each<[string, Results, number, RegExp]>([
    ['a row the marker lacks (it never ran)', without(PASSED, '1', 'K1'), 1, /^walk-row-check: rows not passed in .+: 1:K1=missing$/],
    ['a failed row', withResult(PASSED, '1', 'W1', 'failed'), 1, /^walk-row-check: rows not passed in .+: 1:W1=failed$/],
    ['a stopped row (cut short by HILBERTRAUM_UPDATE_WALK_UNTIL, never a pass)', withResult(PASSED, '3', 'F-E', 'stopped'), 1, /^walk-row-check: rows not passed in .+: 3:F-E=stopped$/],
    ['a part the marker lacks', without(without(PASSED, '3', 'G0'), '3', 'F-E'), 1, /^walk-row-check: rows not passed in .+: 3:G0=missing, 3:F-E=missing$/],
    ['two run folders', PASSED, 2, /^walk-row-check: one walk run folder expected in .+, 2 found: hr-walk-0123456789a0, hr-walk-0123456789a1$/],
    ['no run folder', PASSED, 0, /^walk-row-check: one walk run folder expected in .+, 0 found$/]
  ])('exits non-zero on %s', (_name, results, runs, refusal) => {
    const r = check(['--temp', walkTemp(results, runs), ROWS])
    expect(r.err).toEqual([expect.stringMatching(refusal)])
    expect(r.status).toBe(1)
  })

  // T11.Rb L4 (a ruling): a green bash job must not hide an exFAT image row that walked nothing. The walk records such a
  // row `passed` with its reason (`Run.recordRow`, which writes the marker here); only what the workflow's own exFAT step
  // found missing (WALK_EXFAT_MISSING) lets it pass the check, and then its line still says NOT WALKED.
  const REASON = 'the kernel did not mount the image as exfat (mount -i -t exfat: unknown\nfilesystem type)'
  const REASON_LINE = 'the kernel did not mount the image as exfat (mount -i -t exfat: unknown filesystem type)'
  const withMissing = (missing: string | undefined): NodeJS.ProcessEnv => ({ ...process.env, WALK_EXFAT_MISSING: missing })
  function imageRowTemp(result: RowResult['result']): string {
    const temp = walkTemp({ '8': { RN: 'passed' } })
    new Run('0123456789a0', join(temp, 'hr-walk-0123456789a0')).recordRow('8', 'XF-PIN', result, REASON)
    return temp
  }

  it.each<[string, string | undefined]>([
    ['unset (macOS)', undefined],
    ['empty (nothing missing on Linux)', '']
  ])('exits non-zero on an image row that was NOT WALKED, WALK_EXFAT_MISSING %s, and names the row and its reason', (_, missing) => {
    const r = check(['--temp', imageRowTemp('passed'), '8:RN 8:XF-PIN'], withMissing(missing))
    expect(r.out).toEqual(['walk-row-check: row 8:RN: passed', `walk-row-check: row 8:XF-PIN: NOT WALKED: ${REASON_LINE}`])
    expect(r.err).toEqual([expect.stringMatching(/^walk-row-check: rows not passed in .+: 8:XF-PIN=NOT WALKED$/)])
    expect(r.status).toBe(1)
  })

  it('exits 0 on it when the workflow’s step found the exFAT module missing, and never says that every row passed', () => {
    const r = check(['--temp', imageRowTemp('passed'), '8:RN 8:XF-PIN'], withMissing("the kernel's exfat module"))
    expect(r.err).toEqual([])
    expect(r.out).toEqual([
      'walk-row-check: row 8:RN: passed',
      `walk-row-check: row 8:XF-PIN: NOT WALKED: ${REASON_LINE}`,
      expect.stringMatching(/^walk-row-check: 1 of 2 rows passed in .+; NOT WALKED, as this runner lacks the kernel's exfat module: 8:XF-PIN$/)
    ])
    expect(r.status).toBe(0)
  })

  it('still exits non-zero on such a row that failed (its clean-up), whatever the step found missing', () => {
    const r = check(['--temp', imageRowTemp('failed'), '8:RN 8:XF-PIN'], withMissing("the kernel's exfat module"))
    expect(r.err).toEqual([expect.stringMatching(/^walk-row-check: rows not passed in .+: 8:XF-PIN=failed$/)])
    expect(r.status).toBe(1)
  })

  // A job whose WALK_ROWS went missing or empty (PowerShell drops an empty argument) must not pass a check of nothing.
  it('refuses to check no row, or a row it cannot read, before it reads any folder', () => {
    const missing = join(tempRoot('walk-row-check'), 'no-such-folder')
    // T11.R L1: 8:G0 (no part 8) was the refusal 4:G0 was while the script read parts 0 to 3 only; since P11b T11.6 (part
    // 8) it is 9:G0 (no part 9).
    for (const args of [[], [''], ['  '], ['1:G0 K1'], ['9:G0'], ['1:G0', '--rows'], ['--temp']]) {
      const r = check(['--temp', missing, ...args])
      expect(r.err[0], JSON.stringify(args)).toMatch(/^walk-row-check: (no row to check|not a row|unknown option|--temp takes)/)
      expect(r.status, JSON.stringify(args)).toBe(2)
    }
  })
})
