// The vitest side of the update scripts' harness (app-update wave P7, T7.10): registers one row per case and twin of a
// row file, pending until its script task turns the file on. The harness itself (`apply-harness.ts`) imports nothing from
// vitest, so it also runs as a plain Node module (the WSL runner of the `sh` twin).
//
// A row file is two lines (`apply-script.cmd.test.ts`):
//
//   const READY = false // T7.2 sets this in the commit that adds launchers/apply/apply.cmd
//   registerRows('apply-script.cmd.test.ts', READY)
//
// While READY is false every row is `it.todo(<title>)`; once true, the same rows build, run and judge through the
// harness. ROW_FILES below says which case files each row file holds; the shared files (apply-script.test.ts,
// launcher-recovery.test.ts) check that every case of every twin has exactly one row file. A row this host cannot run is
// skipped (`it.skipIf`); a box-only row (its title says why) runs only under HILBERTRAUM_APPLY_BOX=1. The cmd row files
// run on Windows only under Node 24 or later, and skip under an older Node with the reason in their describe title
// (`nodeGate`, the owner's call of 2026-12-01; apply-script.test.ts's header gives the costs).

import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { hangBudgetMs, testBudgetMs } from './hang-budget'
import { BOX_VARIABLE, endProcessWatch, Harness, jointRowsFor, rootRowsFor, rowsFor, type Row, type ScriptTwin, type SuiteName } from './apply-harness'

export interface RowFileSpec {
  suite: SuiteName
  script: ScriptTwin
  /** The case files of the suite this row file holds, or `roots` for the hostile-root product. */
  files: readonly string[] | 'roots'
  /** Part i of n: the cases whose place in the files' case order is i - 1 modulo n (round robin spreads the slow ones). */
  part?: readonly [number, number]
}

/**
 * Every row file, by concern, so a file stays inside plan P7's CI budget of about 60 s on the windows leg and on macOS
 * once its rows run (apply-script.test.ts's header gives the measure). A concern whose rows would take longer is split
 * into round-robin parts (the roots by their CI rows, T7.2 review S3). T7.10b set the part counts from measured row
 * times (the tree's apply.cmd swept on the box, apply.sh in WSL; CI taken as twice either, about 4 s of file start
 * added): every file's CI rows come to at most about 58 s on CI; PR-7a's exit fix round added parts so that no journal
 * row file passes about 25 s on the box, about 54 s on CI (the rows swept again; the counts in apply-script.test.ts's
 * header); T7.15's fix round raised ends to 12 parts, handoff to 20, lock-args to 3 and the roots to 10, since the
 * re-read after the lock gives a handoff.txt with no usable version its three spread reads again (about 6.6 s more a cmd
 * row; such a row alone takes 15 to 20 s on the box, so a handoff part holds at most one). A cmd row of the real script
 * takes 2 to 11 s on the box (a retry or an unusable file's three reads are the long ones), so the cmd concerns have
 * many small parts. Twins of
 * one script share a file; the two scripts never do. A part's header states its part and row count (S4), and a shared
 * row holds that. The start files' cmd concerns (T7.10b round 9, the tree's Start HilbertRaum.cmd timed on the quiet box,
 * each row's own time, about 1.5 s of file start): rules 2 parts, the counter 8 (its three-start cases wait between
 * their starts), the environment 1, the roots 2; the bash ones 1 each (both twins' CI rows: T7.10b round 13 ran each
 * file as registerRows runs it, CI's options, in WSL: 13.5, 14.4, 2.2 and 4.4 s, so at most about 33 s on CI). Their
 * headers state their part. T7.15's duties (duties.json, 30 cases): the cmd concern 6 parts of 4 or 5 rows (13 to 20 s
 * on the box), the bash one 1 file (27 rows a system, 9 to 11 s swept in WSL).
 */
export const ROW_FILES = {
  'apply-script.cmd.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [1, 10] },
  'apply-script.cmd.states-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [2, 10] },
  'apply-script.cmd.states-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [3, 10] },
  'apply-script.cmd.states-4.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [4, 10] },
  'apply-script.cmd.states-5.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [5, 10] },
  'apply-script.cmd.states-6.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [6, 10] },
  'apply-script.cmd.states-7.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [7, 10] },
  'apply-script.cmd.states-8.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [8, 10] },
  'apply-script.cmd.states-9.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [9, 10] },
  'apply-script.cmd.states-10.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [10, 10] },
  'apply-script.cmd.cross-os.test.ts': { suite: 'journal-states', script: 'cmd', files: ['cross-os.json'] },
  'apply-script.cmd.ends.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [1, 12] },
  'apply-script.cmd.ends-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [2, 12] },
  'apply-script.cmd.ends-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [3, 12] },
  'apply-script.cmd.ends-4.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [4, 12] },
  'apply-script.cmd.ends-5.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [5, 12] },
  'apply-script.cmd.ends-6.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [6, 12] },
  'apply-script.cmd.ends-7.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [7, 12] },
  'apply-script.cmd.ends-8.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [8, 12] },
  'apply-script.cmd.ends-9.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [9, 12] },
  'apply-script.cmd.ends-10.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [10, 12] },
  'apply-script.cmd.ends-11.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [11, 12] },
  'apply-script.cmd.ends-12.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [12, 12] },
  'apply-script.cmd.handoff.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [1, 20] },
  'apply-script.cmd.handoff-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [2, 20] },
  'apply-script.cmd.handoff-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [3, 20] },
  'apply-script.cmd.handoff-4.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [4, 20] },
  'apply-script.cmd.handoff-5.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [5, 20] },
  'apply-script.cmd.handoff-6.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [6, 20] },
  'apply-script.cmd.handoff-7.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [7, 20] },
  'apply-script.cmd.handoff-8.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [8, 20] },
  'apply-script.cmd.handoff-9.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [9, 20] },
  'apply-script.cmd.handoff-10.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [10, 20] },
  'apply-script.cmd.handoff-11.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [11, 20] },
  'apply-script.cmd.handoff-12.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [12, 20] },
  'apply-script.cmd.handoff-13.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [13, 20] },
  'apply-script.cmd.handoff-14.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [14, 20] },
  'apply-script.cmd.handoff-15.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [15, 20] },
  'apply-script.cmd.handoff-16.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [16, 20] },
  'apply-script.cmd.handoff-17.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [17, 20] },
  'apply-script.cmd.handoff-18.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [18, 20] },
  'apply-script.cmd.handoff-19.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [19, 20] },
  'apply-script.cmd.handoff-20.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [20, 20] },
  'apply-script.cmd.journal-file.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [1, 12] },
  'apply-script.cmd.journal-file-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [2, 12] },
  'apply-script.cmd.journal-file-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [3, 12] },
  'apply-script.cmd.journal-file-4.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [4, 12] },
  'apply-script.cmd.journal-file-5.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [5, 12] },
  'apply-script.cmd.journal-file-6.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [6, 12] },
  'apply-script.cmd.journal-file-7.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [7, 12] },
  'apply-script.cmd.journal-file-8.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [8, 12] },
  'apply-script.cmd.journal-file-9.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [9, 12] },
  'apply-script.cmd.journal-file-10.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [10, 12] },
  'apply-script.cmd.journal-file-11.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [11, 12] },
  'apply-script.cmd.journal-file-12.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [12, 12] },
  'apply-script.cmd.apply.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [1, 28] },
  'apply-script.cmd.apply-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [2, 28] },
  'apply-script.cmd.apply-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [3, 28] },
  'apply-script.cmd.apply-4.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [4, 28] },
  'apply-script.cmd.apply-5.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [5, 28] },
  'apply-script.cmd.apply-6.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [6, 28] },
  'apply-script.cmd.apply-7.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [7, 28] },
  'apply-script.cmd.apply-8.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [8, 28] },
  'apply-script.cmd.apply-9.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [9, 28] },
  'apply-script.cmd.apply-10.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [10, 28] },
  'apply-script.cmd.apply-11.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [11, 28] },
  'apply-script.cmd.apply-12.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [12, 28] },
  'apply-script.cmd.apply-13.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [13, 28] },
  'apply-script.cmd.apply-14.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [14, 28] },
  'apply-script.cmd.apply-15.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [15, 28] },
  'apply-script.cmd.apply-16.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [16, 28] },
  'apply-script.cmd.apply-17.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [17, 28] },
  'apply-script.cmd.apply-18.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [18, 28] },
  'apply-script.cmd.apply-19.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [19, 28] },
  'apply-script.cmd.apply-20.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [20, 28] },
  'apply-script.cmd.apply-21.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [21, 28] },
  'apply-script.cmd.apply-22.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [22, 28] },
  'apply-script.cmd.apply-23.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [23, 28] },
  'apply-script.cmd.apply-24.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [24, 28] },
  'apply-script.cmd.apply-25.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [25, 28] },
  'apply-script.cmd.apply-26.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [26, 28] },
  'apply-script.cmd.apply-27.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [27, 28] },
  'apply-script.cmd.apply-28.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [28, 28] },
  'apply-script.cmd.lock-args.test.ts': { suite: 'journal-states', script: 'cmd', files: ['lock-args.json'], part: [1, 3] },
  'apply-script.cmd.lock-args-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['lock-args.json'], part: [2, 3] },
  'apply-script.cmd.lock-args-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['lock-args.json'], part: [3, 3] },
  'apply-script.cmd.roots.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [1, 10] },
  'apply-script.cmd.roots-2.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [2, 10] },
  'apply-script.cmd.roots-3.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [3, 10] },
  'apply-script.cmd.roots-4.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [4, 10] },
  'apply-script.cmd.roots-5.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [5, 10] },
  'apply-script.cmd.roots-6.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [6, 10] },
  'apply-script.cmd.roots-7.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [7, 10] },
  'apply-script.cmd.roots-8.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [8, 10] },
  'apply-script.cmd.roots-9.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [9, 10] },
  'apply-script.cmd.roots-10.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots', part: [10, 10] },
  'apply-script.cmd.duties.test.ts': { suite: 'journal-states', script: 'cmd', files: ['duties.json'], part: [1, 6] },
  'apply-script.cmd.duties-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['duties.json'], part: [2, 6] },
  'apply-script.cmd.duties-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['duties.json'], part: [3, 6] },
  'apply-script.cmd.duties-4.test.ts': { suite: 'journal-states', script: 'cmd', files: ['duties.json'], part: [4, 6] },
  'apply-script.cmd.duties-5.test.ts': { suite: 'journal-states', script: 'cmd', files: ['duties.json'], part: [5, 6] },
  'apply-script.cmd.duties-6.test.ts': { suite: 'journal-states', script: 'cmd', files: ['duties.json'], part: [6, 6] },
  'apply-script.sh.test.ts': { suite: 'journal-states', script: 'sh', files: ['states.json', 'cross-os.json'], part: [1, 2] },
  'apply-script.sh.states-2.test.ts': { suite: 'journal-states', script: 'sh', files: ['states.json', 'cross-os.json'], part: [2, 2] },
  'apply-script.sh.ends.test.ts': { suite: 'journal-states', script: 'sh', files: ['ends.json'], part: [1, 2] },
  'apply-script.sh.ends-2.test.ts': { suite: 'journal-states', script: 'sh', files: ['ends.json'], part: [2, 2] },
  'apply-script.sh.handoff.test.ts': { suite: 'journal-states', script: 'sh', files: ['handoff.json'], part: [1, 3] },
  'apply-script.sh.handoff-2.test.ts': { suite: 'journal-states', script: 'sh', files: ['handoff.json'], part: [2, 3] },
  'apply-script.sh.handoff-3.test.ts': { suite: 'journal-states', script: 'sh', files: ['handoff.json'], part: [3, 3] },
  'apply-script.sh.journal-file.test.ts': { suite: 'journal-states', script: 'sh', files: ['journal-file.json'], part: [1, 3] },
  'apply-script.sh.journal-file-2.test.ts': { suite: 'journal-states', script: 'sh', files: ['journal-file.json'], part: [2, 3] },
  'apply-script.sh.journal-file-3.test.ts': { suite: 'journal-states', script: 'sh', files: ['journal-file.json'], part: [3, 3] },
  'apply-script.sh.apply.test.ts': { suite: 'journal-states', script: 'sh', files: ['apply.json'], part: [1, 4] },
  'apply-script.sh.apply-2.test.ts': { suite: 'journal-states', script: 'sh', files: ['apply.json'], part: [2, 4] },
  'apply-script.sh.apply-3.test.ts': { suite: 'journal-states', script: 'sh', files: ['apply.json'], part: [3, 4] },
  'apply-script.sh.apply-4.test.ts': { suite: 'journal-states', script: 'sh', files: ['apply.json'], part: [4, 4] },
  'apply-script.sh.lock-args.test.ts': { suite: 'journal-states', script: 'sh', files: ['lock-args.json'] },
  'apply-script.sh.roots.test.ts': { suite: 'journal-states', script: 'sh', files: 'roots' },
  'apply-script.sh.duties.test.ts': { suite: 'journal-states', script: 'sh', files: ['duties.json'] },
  'launcher-recovery.cmd.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['rule1.json', 'rule2.json', 'rule3-check.json'], part: [1, 2] },
  'launcher-recovery.cmd.rules-2.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['rule1.json', 'rule2.json', 'rule3-check.json'], part: [2, 2] },
  'launcher-recovery.cmd.counter.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [1, 8] },
  'launcher-recovery.cmd.counter-2.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [2, 8] },
  'launcher-recovery.cmd.counter-3.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [3, 8] },
  'launcher-recovery.cmd.counter-4.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [4, 8] },
  'launcher-recovery.cmd.counter-5.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [5, 8] },
  'launcher-recovery.cmd.counter-6.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [6, 8] },
  'launcher-recovery.cmd.counter-7.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [7, 8] },
  'launcher-recovery.cmd.counter-8.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [8, 8] },
  'launcher-recovery.cmd.env.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['roots-env.json'] },
  'launcher-recovery.cmd.roots.test.ts': { suite: 'start-file-cases', script: 'cmd', files: 'roots', part: [1, 2] },
  'launcher-recovery.cmd.roots-2.test.ts': { suite: 'start-file-cases', script: 'cmd', files: 'roots', part: [2, 2] },
  'launcher-recovery.sh.test.ts': { suite: 'start-file-cases', script: 'sh', files: ['rule1.json', 'rule2.json', 'rule3-check.json'] },
  'launcher-recovery.sh.counter.test.ts': { suite: 'start-file-cases', script: 'sh', files: ['counter.json'] },
  'launcher-recovery.sh.env.test.ts': { suite: 'start-file-cases', script: 'sh', files: ['roots-env.json'] },
  'launcher-recovery.sh.roots.test.ts': { suite: 'start-file-cases', script: 'sh', files: 'roots' }
} as const satisfies Record<string, RowFileSpec>

export type RowFileName = keyof typeof ROW_FILES

/**
 * The rows of a row file (no vitest: the shared files count them). A part of a roots file (T7.2 review S3) takes every
 * n-th row of the CI subset and every n-th of the box-only rest, each counted on its own, so each part runs its share
 * of CI rows.
 */
export function rowsOf(spec: RowFileSpec): Row[] {
  if (spec.files === 'roots') {
    const rows = rootRowsFor(spec.suite, spec.script)
    if (!spec.part) return rows
    const [i, n] = spec.part
    const inCi = (r: Row): boolean => r.box === null || !r.box.includes('full product')
    const ci = rows.filter(inCi)
    const box = rows.filter((r) => !inCi(r))
    return [...ci.filter((_, k) => k % n === i - 1), ...box.filter((_, k) => k % n === i - 1)]
  }
  const rows = rowsFor(spec.suite, spec.script, [...spec.files])
  if (!spec.part) return rows
  const [i, n] = spec.part
  const ids = [...new Set(rows.map((r) => r.caseId))]
  const mine = new Set(ids.filter((_, k) => k % n === i - 1))
  return rows.filter((r) => mine.has(r.caseId))
}

/** The owner's call on the cmd row files' CI cost (T7.10 review Q1, 2026-12-01). */
export const CMD_NODE_GATE = 'cmd rows run on the Node 24 windows legs only, owner 2026-12-01'

/**
 * Why a row file's rows skip on this Node, else null: the cmd row files run on Windows only under Node 24 or later
 * (CMD_NODE_GATE). cmd.exe is the same under both Node lines, so no script behaviour goes untested; the shared files'
 * own rows stay on every leg.
 */
export function nodeGate(spec: Pick<RowFileSpec, 'script'>, version: string = process.version, platform: NodeJS.Platform = process.platform): string | null {
  const major = Number(/^v?(\d+)\./.exec(version)?.[1] ?? 'NaN')
  return spec.script === 'cmd' && platform === 'win32' && !(major >= 24) ? CMD_NODE_GATE : null
}

/** A row's own budget: a child script gets most of it, so the harness names a hang before vitest's timeout does. */
const ROW_MS = 60_000
const BOX_ROW_MS = 600_000

export function registerRows(file: RowFileName, ready: boolean): void {
  const spec: RowFileSpec = ROW_FILES[file]
  const rows = rowsOf(spec)
  const gate = nodeGate(spec)
  const box = process.env[BOX_VARIABLE] === '1'
  const harnesses = new Map<boolean, Harness>()
  const harnessFor = (row: Row): Harness => {
    const isBox = row.box !== null
    let hn = harnesses.get(isBox)
    if (!hn) {
      const rowMs = testBudgetMs(isBox ? BOX_ROW_MS : ROW_MS)
      hn = new Harness({ childMs: rowMs - hangBudgetMs(15_000), waitMs: hangBudgetMs(15_000) })
      harnesses.set(isBox, hn)
    }
    return hn
  }
  const cleanup = async (): Promise<void> => {
    for (const hn of harnesses.values()) await hn.cleanup()
  }
  afterEach(cleanup)
  afterAll(async () => {
    await cleanup()
    // Removes each harness's support folder, then ends this file's process watch (Windows).
    for (const hn of harnesses.values()) hn.dispose()
    await endProcessWatch()
  })
  const title = `${file}: ${spec.suite}, the ${spec.script} twin${spec.files === 'roots' ? ', hostile roots' : `, ${spec.files.join(' and ')}`}`
  describe(`${title}${ready && gate ? ` (skipped: ${gate})` : ''}`, () => {
    for (const row of rows) {
      if (!ready) {
        it.todo(row.title)
        continue
      }
      it.skipIf(gate !== null || row.skip !== null || (row.box !== null && !box))(
        row.title,
        async (ctx) => {
          const r = await harnessFor(row).run(row)
          // A run that proves nothing (a hold taken too late, two instances that never met) is skipped and counted (T7.0c).
          if (r.skipped) ctx.skip(r.skipped)
          expect(r.problems, `${row.title}\n${r.log.join('\n')}\nscratch: ${r.dir}`).toEqual([])
        },
        testBudgetMs(row.box ? BOX_ROW_MS : ROW_MS)
      )
    }
  })
}

// ---- The joint rows (T7.13; apply-harness.ts "The joint rows") ---------------------------------------------------------

export interface JointFileSpec {
  script: ScriptTwin
  /** Part i of n: the script's joint rows whose place in jointRowsFor's order is i - 1 modulo n. */
  part?: readonly [number, number]
}

/**
 * Every joint row file, kept, as ROW_FILES's are, inside plan P7's CI budget of about 60 s a file on the windows leg and
 * on macOS. Measured on the box (T7.13, DESKTOPDIT, Norton on): the 16 cmd joint rows took 1.6 to 5.5 s each through
 * the harness's command line, 61 s in all; as three vitest parts the first took 28 s (vitest's duration, each file alone:
 * its masters are made at its first row), about 60 s on CI as twice that and about 4 s of file start, so four parts of 4
 * rows: 16.9, 17.6, 13.8 and 17.2 s on the box, at most about 40 s on CI. The bash twins' 17 rows each are one file
 * (their times: the file's header).
 */
export const JOINT_FILES = {
  'apply-joint.cmd.test.ts': { script: 'cmd', part: [1, 4] },
  'apply-joint.cmd-2.test.ts': { script: 'cmd', part: [2, 4] },
  'apply-joint.cmd-3.test.ts': { script: 'cmd', part: [3, 4] },
  'apply-joint.cmd-4.test.ts': { script: 'cmd', part: [4, 4] },
  'apply-joint.sh.test.ts': { script: 'sh' }
} as const satisfies Record<string, JointFileSpec>

export type JointFileName = keyof typeof JOINT_FILES

/** The joint rows of a joint row file (no vitest: the shared file counts them). */
export function jointRowsOf(spec: JointFileSpec): Row[] {
  const rows = jointRowsFor(spec.script)
  if (!spec.part) return rows
  const [i, n] = spec.part
  return rows.filter((_, k) => k % n === i - 1)
}

/**
 * A joint row file's rows: each runs through the harness as a case's row does, with one difference: the apply runs on
 * after the start file has ended, so the run's processes are waited for up to the row's whole child budget, not the
 * harness's short wait (`settleMs`). The cmd files keep the owner's Node 24 gate (CMD_NODE_GATE).
 */
export function registerJointRows(file: JointFileName): void {
  const spec: JointFileSpec = JOINT_FILES[file]
  const rows = jointRowsOf(spec)
  const gate = nodeGate(spec)
  const box = process.env[BOX_VARIABLE] === '1'
  const childMs = testBudgetMs(ROW_MS) - hangBudgetMs(15_000)
  let hn: Harness | null = null
  const cleanup = async (): Promise<void> => {
    if (hn) await hn.cleanup()
  }
  afterEach(cleanup)
  afterAll(async () => {
    await cleanup()
    hn?.dispose()
    await endProcessWatch()
  })
  const title = `${file}: the joint rows of the ${spec.script} twin${spec.script === 'sh' ? 's' : ''} (a start file's rule 1, then the real apply)`
  describe(`${title}${gate ? ` (skipped: ${gate})` : ''}`, () => {
    for (const row of rows) {
      it.skipIf(gate !== null || row.skip !== null || (row.box !== null && !box))(
        row.title,
        async (ctx) => {
          hn ??= new Harness({ childMs, waitMs: hangBudgetMs(15_000) })
          const r = await hn.run(row, undefined, { settleMs: childMs })
          if (r.skipped) ctx.skip(r.skipped)
          expect(r.problems, `${row.title}\n${r.log.join('\n')}\nscratch: ${r.dir}`).toEqual([])
        },
        testBudgetMs(ROW_MS)
      )
    }
  })
}
