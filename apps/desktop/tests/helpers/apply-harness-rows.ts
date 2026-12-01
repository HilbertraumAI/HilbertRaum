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
import { BOX_VARIABLE, endProcessWatch, Harness, rootRowsFor, rowsFor, type Row, type ScriptTwin, type SuiteName } from './apply-harness'

export interface RowFileSpec {
  suite: SuiteName
  script: ScriptTwin
  /** The case files of the suite this row file holds, or `roots` for the hostile-root product. */
  files: readonly string[] | 'roots'
  /** Part i of n: the cases whose place in the files' case order is i - 1 modulo n (round robin spreads the slow ones). */
  part?: readonly [number, number]
}

/**
 * Every row file, by concern, so a file stays inside plan P7's CI budget of about 60 s on the windows leg once its rows
 * run (apply-script.test.ts's header gives the estimate). A cmd concern whose rows would take longer is split into round-
 * robin parts: a `handoff.txt` or `journal.txt` that exists and holds no usable value is read three times over at least
 * 2 s (record 5.3 "An open journal": 500 attempts of T7.2's loop, about 6 s on the box), and handoff.json and
 * journal-file.json hold 17 and 16 such cases. The sh files are whole concerns: ubuntu and macOS run a bash row in well
 * under a second, and the bash reads' 2 s fall on one twin per leg. Twins of one script share a file; the two scripts
 * never do.
 */
export const ROW_FILES = {
  'apply-script.cmd.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [1, 2] },
  'apply-script.cmd.states-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['states.json'], part: [2, 2] },
  'apply-script.cmd.cross-os.test.ts': { suite: 'journal-states', script: 'cmd', files: ['cross-os.json'] },
  'apply-script.cmd.ends.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [1, 2] },
  'apply-script.cmd.ends-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['ends.json'], part: [2, 2] },
  'apply-script.cmd.handoff.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [1, 4] },
  'apply-script.cmd.handoff-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [2, 4] },
  'apply-script.cmd.handoff-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [3, 4] },
  'apply-script.cmd.handoff-4.test.ts': { suite: 'journal-states', script: 'cmd', files: ['handoff.json'], part: [4, 4] },
  'apply-script.cmd.journal-file.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [1, 4] },
  'apply-script.cmd.journal-file-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [2, 4] },
  'apply-script.cmd.journal-file-3.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [3, 4] },
  'apply-script.cmd.journal-file-4.test.ts': { suite: 'journal-states', script: 'cmd', files: ['journal-file.json'], part: [4, 4] },
  'apply-script.cmd.apply.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [1, 2] },
  'apply-script.cmd.apply-2.test.ts': { suite: 'journal-states', script: 'cmd', files: ['apply.json'], part: [2, 2] },
  'apply-script.cmd.lock-args.test.ts': { suite: 'journal-states', script: 'cmd', files: ['lock-args.json'] },
  'apply-script.cmd.roots.test.ts': { suite: 'journal-states', script: 'cmd', files: 'roots' },
  'apply-script.sh.test.ts': { suite: 'journal-states', script: 'sh', files: ['states.json', 'cross-os.json'] },
  'apply-script.sh.ends.test.ts': { suite: 'journal-states', script: 'sh', files: ['ends.json'] },
  'apply-script.sh.handoff.test.ts': { suite: 'journal-states', script: 'sh', files: ['handoff.json'] },
  'apply-script.sh.journal-file.test.ts': { suite: 'journal-states', script: 'sh', files: ['journal-file.json'] },
  'apply-script.sh.apply.test.ts': { suite: 'journal-states', script: 'sh', files: ['apply.json'] },
  'apply-script.sh.lock-args.test.ts': { suite: 'journal-states', script: 'sh', files: ['lock-args.json'] },
  'apply-script.sh.roots.test.ts': { suite: 'journal-states', script: 'sh', files: 'roots' },
  'launcher-recovery.cmd.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['rule1.json', 'rule2.json', 'rule3-check.json'], part: [1, 2] },
  'launcher-recovery.cmd.rules-2.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['rule1.json', 'rule2.json', 'rule3-check.json'], part: [2, 2] },
  'launcher-recovery.cmd.counter.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [1, 3] },
  'launcher-recovery.cmd.counter-2.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [2, 3] },
  'launcher-recovery.cmd.counter-3.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['counter.json'], part: [3, 3] },
  'launcher-recovery.cmd.env.test.ts': { suite: 'start-file-cases', script: 'cmd', files: ['roots-env.json'] },
  'launcher-recovery.cmd.roots.test.ts': { suite: 'start-file-cases', script: 'cmd', files: 'roots' },
  'launcher-recovery.sh.test.ts': { suite: 'start-file-cases', script: 'sh', files: ['rule1.json', 'rule2.json', 'rule3-check.json'] },
  'launcher-recovery.sh.counter.test.ts': { suite: 'start-file-cases', script: 'sh', files: ['counter.json'] },
  'launcher-recovery.sh.env.test.ts': { suite: 'start-file-cases', script: 'sh', files: ['roots-env.json'] },
  'launcher-recovery.sh.roots.test.ts': { suite: 'start-file-cases', script: 'sh', files: 'roots' }
} as const satisfies Record<string, RowFileSpec>

export type RowFileName = keyof typeof ROW_FILES

/** The rows of a row file (no vitest: the shared files count them). */
export function rowsOf(spec: RowFileSpec): Row[] {
  if (spec.files === 'roots') return rootRowsFor(spec.suite, spec.script)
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
export function nodeGate(spec: RowFileSpec, version: string = process.version, platform: NodeJS.Platform = process.platform): string | null {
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
        async () => {
          const r = await harnessFor(row).run(row)
          expect(r.problems, `${row.title}\n${r.log.join('\n')}\nscratch: ${r.dir}`).toEqual([])
        },
        testBudgetMs(row.box ? BOX_ROW_MS : ROW_MS)
      )
    }
  })
}
