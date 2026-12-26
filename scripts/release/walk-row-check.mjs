// The update walk's row check (app-update P11a T11.1, review S3-6; docs/app-updates.md §10.4): the step after a job's
// last walk part in .github/workflows/update-walk.yml. A `-t` filter that matches a renamed row selects nothing, and
// vitest then passes a part that walked nothing; so the job passes only when every row it walked is `passed` in the
// walk's own record: the run marker `hr-walk-run.json` of the one run folder `hr-walk-<12 hex>` in the walk's temp
// folder (apps/desktop/tests/helpers/update-walk.ts: newRun, Run.recordRow). A row's result there is `passed`, `failed`
// or `stopped` (a row HILBERTRAUM_UPDATE_WALK_UNTIL cut short, never a pass); a row the marker lacks never ran, and fails
// the check too. Plain Node, no shell and no dependency: the Windows jobs and T11.1b's macOS and Linux jobs call it as it
// is. It reads, and writes nothing.
//
// A row on an exFAT image (P11b T11.6 round 4b-3) that could not be walked on the runner is recorded `passed` with its
// reason in `notWalked` (T11.Rb L4). It is printed as NOT WALKED, and it fails the check too, unless WALK_EXFAT_MISSING
// names what the runner lacks: the workflow's Linux exFAT step sets that when it found no mkfs.exfat or no exfat module.
//
//   node scripts/release/walk-row-check.mjs [--temp <folder>] <part>:<row> [<part>:<row> ...]
//
// --temp: the folder that holds the run folder (either separator on Windows); by default the walk's own, the OS temp
// folder as Node reads it. A row argument may hold several rows separated by spaces (a workflow passes its WALK_ROWS
// as one argument). Exit 0: one run folder, and every row passed (or NOT WALKED for what WALK_EXFAT_MISSING names). Exit
// 1: any other answer. Exit 2: a usage error.
// apps/desktop/tests/integration/walk-row-check.test.ts runs it as a program.
import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const TOOL = 'walk-row-check'
const RUN_FOLDER = /^hr-walk-[0-9a-f]{12}$/
const RUN_MARKER = 'hr-walk-run.json'
/** A row as the workflow names it: the walk's part (0 to 8; T11.R L1: P11a T11.8 added parts 4 to 7, walked on the
 *  owner's box; app-update P11b T11.6 added part 8, the engines after an update, which the macOS and Linux jobs walk
 *  too) and the row's name (update-walk.ts's ROW_NAME). */
const ROW = /^([0-8]):([A-Za-z0-9-]{1,16})$/
const USAGE = 'usage: node scripts/release/walk-row-check.mjs [--temp <folder>] <part>:<row> [<part>:<row> ...]'

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const oneLine = (text) => text.replace(/\s+/g, ' ').trim()
const say = (line) => process.stdout.write(`${TOOL}: ${line}\n`)
const refuse = (line, code) => {
  process.stderr.write(`${TOOL}: ${line}\n`)
  return code
}

/** The check; answers the exit code. The process ends by itself (no process.exit), so every line written is flushed. */
function main(args) {
  let temp = null
  const rows = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--temp') {
      if (temp !== null || i + 1 >= args.length || args[i + 1] === '') return refuse(`--temp takes one folder, once\n${USAGE}`, 2)
      temp = args[++i]
      continue
    }
    if (arg.startsWith('-')) return refuse(`unknown option ${arg}\n${USAGE}`, 2)
    for (const row of arg.split(/\s+/).filter((r) => r !== '')) {
      if (!ROW.test(row)) return refuse(`not a row: ${JSON.stringify(row)} (<part>:<row>, part 0 to 8)\n${USAGE}`, 2)
      rows.push(row)
    }
  }
  if (rows.length === 0) return refuse(`no row to check: a check of no row would pass a job that walked nothing\n${USAGE}`, 2)

  const folder = temp === null ? realpathSync.native(tmpdir()) : resolve(temp)
  let runs
  try {
    runs = readdirSync(folder, { withFileTypes: true })
      .filter((e) => e.isDirectory() && RUN_FOLDER.test(e.name))
      .map((e) => e.name)
      .sort()
  } catch (err) {
    return refuse(`the temp folder ${folder} cannot be read: ${err instanceof Error ? err.message : String(err)}`, 1)
  }
  if (runs.length !== 1) return refuse(`one walk run folder expected in ${folder}, ${runs.length} found${runs.length > 0 ? `: ${runs.join(', ')}` : ''}`, 1)
  const markerPath = join(folder, runs[0], RUN_MARKER)
  let marker
  try {
    marker = JSON.parse(readFileSync(markerPath, 'utf8'))
  } catch (err) {
    return refuse(`the run marker ${markerPath} cannot be read: ${err instanceof Error ? err.message : String(err)}`, 1)
  }
  const results = isObject(marker) && isObject(marker.results) ? marker.results : {}
  const lacks = oneLine(process.env.WALK_EXFAT_MISSING ?? '')
  const bad = []
  const notWalked = []
  for (const row of rows) {
    const [, part, name] = ROW.exec(row)
    const ofPart = Object.hasOwn(results, part) && isObject(results[part]) ? results[part] : {}
    const entry = Object.hasOwn(ofPart, name) ? ofPart[name] : undefined
    const result = isObject(entry) && typeof entry.result === 'string' ? entry.result : 'missing'
    if (result === 'passed' && typeof entry.notWalked === 'string') {
      say(`row ${row}: NOT WALKED: ${oneLine(entry.notWalked)}`)
      if (lacks === '') bad.push(`${row}=NOT WALKED`)
      else notWalked.push(row)
      continue
    }
    say(`row ${row}: ${result}`)
    if (result !== 'passed') bad.push(`${row}=${result}`)
  }
  if (bad.length > 0) return refuse(`rows not passed in ${markerPath}: ${bad.join(', ')}`, 1)
  if (notWalked.length > 0) say(`${rows.length - notWalked.length} of ${rows.length} rows passed in ${markerPath}; NOT WALKED, as this runner lacks ${lacks}: ${notWalked.join(', ')}`)
  else say(`every row of ${rows.length} passed in ${markerPath}`)
  return 0
}

process.exitCode = main(process.argv.slice(2))
