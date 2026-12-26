import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { host } from '../helpers/apply-harness'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT, repoText } from '../helpers/repo-files'
import { VA, VAP, VB } from '../helpers/update-walk'
import { BASH_ONLY_ROWS } from '../helpers/update-walk-bash'

// App-update P11a T11.1 (plan W-35 and §5 P11a; P11a entry decisions A1 and rows 3, 4, 5; CF-49, CF-92; G-4 (d);
// docs/app-updates.md §10.4): the workflow that runs the packaged update walk (tests/manual/update-walk.test.ts, as built)
// on GitHub's hosted Windows runners. It has no PR run (a push to `walk/**` or a dispatch starts it, the orchestrator's),
// so its wiring is read here as text on every PR: when it runs, and the name and the events check-draft counts (one
// source: check-draft.mjs's exports, so the gate and the file cannot drift apart); that nothing can turn a failed or
// skipped walk green (check-draft counts a green run as a walk); what it may touch; the pinned labels, actions and Node;
// the cache build before the offline walk; which parts and rows each job walks (each `-t` pattern is applied here to
// update-walk.test.ts's own titles, so a renamed row fails here instead of being skipped there); the row check after the
// walk (scripts/release/walk-row-check.mjs, whose behaviour walk-row-check.test.ts tests); the stand-in stick; what it
// prints on a failure; its time bounds; the runner facts. The fixed values (the labels, the action names, the Node
// version, the filters, the stick, the steps that may continue or carry a condition) are T11.1's, stated here, never
// read from the workflow. Nothing runs and nothing reaches the network.
// Fix round 1 (review S2-1, S3-4 to S3-8): the row over every job's conditions; the actions held to release.yml's by name;
// the cache build says `--publish never`; the row check is one script; each job's limit holds its steps' limits.
// T11.1b (A1 on macOS and Linux, A3): the macos-15 and ubuntu-24.04 jobs, in bash, walk A1's rows through
// update-walk.test.ts's bash branches (W1, K1, F-E; G0 is Windows-only) and are the only jobs that upload: one run artifact
// each (scripts/release/walk-artifact.mjs packs and checks it; walk-artifact.test.ts tests both), kept one day.
// T11.1b fix round 1 (review 1; run 4): the artifact names from update-walk.ts's VA and VB (S3-1) with the run's attempt
// (S3-11 (c)); the Linux display-tools step, whose own script one row runs under the host's bash with stub `sudo` and
// `apt-get` on a PATH of nothing else (nothing is installed, nothing reaches the network): a source that fails
// `apt-get update` (run 4: the image's packages.microsoft.com, 403) no longer fails the job, the install still does.
// T11.1b fix round 2 (run 5: the Linux open dialog stayed, and nothing recorded what it showed): the display step also
// installs ImageMagick when its `import` is missing (the walk's pictures of the display), and a failed install of it
// fails nothing; on a failure only, each bash job checks its walk logs folders as the run artifact is checked and
// uploads them for one day (`walk-diag-<macos|linux>-run-<id>-<attempt>`), the upload only after a passed check.
// App-update T8.3 step 2: part 1 gains H1 to H4 (windows-2025 walks them whole), and the bash jobs H1 (both) and H4-mac
// (macOS only, a row outside PART_ROWS: update-walk-bash.ts's BASH_ONLY_ROWS), so their part 1 filters differ by job.
// App-update T7.5b step 2: part 1 gains GB1 ("Go back to version {n}"), walked whole on windows-2025 and by both bash
// jobs' part 1 filters.
// App-update P11b T11.6 round 4 (design §2 and §6; rulings F-1, C39/C41, MS-C, RN-APFS): every checkout fetches the whole
// history (`fetch-depth: 0`: part 0 builds vAp from VAP_YAML_REV's runtime-sources.yaml, and GB2 reads an earlier
// release's bytes); part 1 gains GB2 (windows-2025 walks it whole); part 8, the engines after an update, runs on all four
// jobs, each by its own filter (windows-2025 G0, EF, ED, EI and EG; windows-11-arm G0, EF and ED; macOS and Linux RN, a
// bash-only row before EF and ED, whose roots copy its install); its pinned llama.cpp archives are the walk's own
// downloads (C39/C41), never a step's; each bash job uploads part 0's vB and vAp for the box's U-F right after part 0
// (walk-artifact.mjs `builds`, checked first), a second unconditional upload beside the run artifact.
// P11b T11.6 round 4b-3 (cut B; rulings 3 K-O1): each bash job's last walk step walks part 8's image rows XF-PIN, XF-R5 and
// XF-RM (bash-only, update-walk-bash.ts's IMAGE_ROWS) on exFAT images the walk makes under RUNNER_TEMP, and its row check
// wants them; the Linux job installs exfatprogs (mkfs.exfat) before npm ci when the image lacks it, a failed install
// failing nothing (its own script runs here with stub apt-get and sudo, as the display step's does).

const WORKFLOW = '.github/workflows/update-walk.yml'
const WALK_TEST = 'apps/desktop/tests/manual/update-walk.test.ts'

/** The actions it may use, by name; their commits are release.yml's (#1065, #1082: every workflow's pins move at once). */
const ACTION_NAMES = ['actions/checkout', 'actions/setup-node']
/** The windows-2025 image's Node on 2026-12-14 (ci.yml's run of 9ae23b4d): exact (#1077), type stripping (#1063). */
const NODE = '24.23.0'
const JOBS = { 'windows-2025': 'windows-2025', 'windows-11-arm': 'windows-11-arm' } as const
type JobId = keyof typeof JOBS
/** The walk as the record runs it: from apps/desktop, one file, one worker; no npx (#1067, #1068). */
const VITEST = 'node ../../node_modules/vitest/vitest.mjs run tests/manual/update-walk.test.ts --maxWorkers=1 --no-file-parallelism'
/** The cache build (CF-49): the release config's portable build, through the root and the app's npm scripts (two `--`),
 *  with electron-builder told never to publish (review S3-4). */
const CACHE_BUILD = 'npm run package:win -- -- --publish never'
/** The row check after a job's last walk part (review S3-6): one script for every job, the rows from the step's env. */
const ROW_CHECK = 'node scripts/release/walk-row-check.mjs $env:WALK_ROWS'
/** A1 on windows-11-arm: the build (part 0), the import and the apply's good path (W1), one kill point (K1), the fallback (F-E). */
const ARM_FILTERS = { '1': '(G0|W1|K1):', '3': '(G0|F-E):' } as const
/** P11b T11.6 round 4: part 8 on each Windows job (C41), and the rows each filter selects, in the test file's order.
 *  windows-2025: the file way, the download way, the interrupted install and Go back; windows-11-arm (the x64 app
 *  emulated, the x64 archives): the two ways. EP, MS and MS-K need the box's USB 3 stick and WSL. */
const PART8_FILTERS: Record<JobId, string> = { 'windows-2025': '(G0|EF|ED|EI|EG):', 'windows-11-arm': '(G0|EF|ED):' }
const PART8_ROWS: Record<JobId, string[]> = { 'windows-2025': ['G0', 'EF', 'ED', 'EI', 'EG'], 'windows-11-arm': ['G0', 'EF', 'ED'] }
/** The stand-in stick (D-10: no stick on CI): a fixed `subst W:` over a folder of the runner's temp folder. */
const STICK = 'W:\\HR-P7\\T7.7b'
/** The only steps that may continue on an error or carry a condition (review S2-1): the runner facts (a fact never fails
 *  the job), the print on a failure, and on windows-11-arm the stand-in stick's removal. */
const FACTS_STEP = 'Runner facts (entry decision row 3)'
const PRINT_STEP = 'On a failure, the walk log, the timing and the build logs'
const STICK_REMOVAL = 'Remove the stand-in stick'

/** T11.1b: the macOS and Linux jobs by job id (a job id holds no `.`) and their pinned labels. */
const POSIX_JOBS = { 'macos-15': 'macos-15', 'ubuntu-24-04': 'ubuntu-24.04' } as const
type PosixJobId = keyof typeof POSIX_JOBS
const POSIX_JOB_IDS = Object.keys(POSIX_JOBS) as PosixJobId[]
/** The Node each one sets up: the runner's own architecture (IS_BASH_WALK_HOST: macOS arm64, Linux x64). */
const POSIX_ARCH: Record<PosixJobId, string> = { 'macos-15': 'arm64', 'ubuntu-24-04': 'x64' }
/** The system and architecture in an artifact's name, and the Electron zip walk-build.mjs's target takes (CF-49). */
const POSIX_SYSTEM: Record<PosixJobId, string> = { 'macos-15': 'macos-arm64', 'ubuntu-24-04': 'linux-x64' }
const POSIX_ZIP: Record<PosixJobId, string> = { 'macos-15': 'darwin-arm64', 'ubuntu-24-04': 'linux-x64' }
/** The cache build: the release config's own build for the runner's system (release.yml's build-mac form), never
 *  publishing; on macOS with release.yml's switch that skips the signing identity lookup. */
const POSIX_CACHE_BUILD = 'npm run package -- -- --publish never'
const POSIX_CACHE_ENV: Record<PosixJobId, Record<string, string> | undefined> = { 'macos-15': { CSC_IDENTITY_AUTO_DISCOVERY: 'false' }, 'ubuntu-24-04': undefined }
/** A1 on macOS and Linux: the build (part 0), W1 and K1 (part 1), F-E (part 3); G0 (subst, decoys) is Windows-only.
 *  T8.3: H1 (the post-update hook) in part 1 on both, H4-mac (the app skills) on macOS only. T7.5b: GB1 ("Go back") in
 *  part 1 on both. P11b T11.6 round 4: part 8's RN (vAp's own engine install on the runner's disk), then EF and ED. */
const POSIX_FILTERS: Record<PosixJobId, { '1': string; '3': string; '8': string }> = {
  'macos-15': { '1': '(W1|H1|GB1|K1|H4-mac):', '3': '(F-E):', '8': '(RN|ED|EF):' },
  'ubuntu-24-04': { '1': '(W1|H1|GB1|K1):', '3': '(F-E):', '8': '(RN|ED|EF):' }
}
/** The rows each filter selects, in the test file's order. */
const POSIX_ROWS: Record<PosixJobId, { '1': string[]; '3': string[]; '8': string[] }> = {
  'macos-15': { '1': ['W1', 'H1', 'GB1', 'K1', 'H4-mac'], '3': ['F-E'], '8': ['RN', 'EF', 'ED'] },
  'ubuntu-24-04': { '1': ['W1', 'H1', 'GB1', 'K1'], '3': ['F-E'], '8': ['RN', 'EF', 'ED'] }
}
/** P11b T11.6 round 4b-3 (cut B; rulings 3 K-O1): each bash job's last walk step, part 8's rows on exFAT images, and the
 *  rows it selects (bash-only rows, update-walk-bash.ts's IMAGE_ROWS). */
const POSIX_IMAGE_FILTER = '(XF-PIN|XF-R5|XF-RM):'
const POSIX_IMAGE_ROWS = ['XF-PIN', 'XF-R5', 'XF-RM']
/** Round 4b-3: the Linux job's step that installs exfatprogs (mkfs.exfat) for the image rows when the image lacks it. */
const EXFAT_STEP = "The exFAT tools for part 8's image rows, with the network on"
const POSIX_ROW_CHECK = 'node scripts/release/walk-row-check.mjs "$WALK_ROWS"'
/** A3: the walk's two versions in each artifact's name, then the run id and its attempt. Review S3-1: the versions are
 *  update-walk.ts's own, so a bump there that the workflow's literal names miss fails here, on the pull request. */
const WALK_VERSIONS = `vA-${VA}-vB-${VB}`
const ARTIFACT_SCRIPT = 'node scripts/release/walk-artifact.mjs'
const UPLOAD_ACTION = 'actions/upload-artifact'
/** The Linux job's step that installs Xvfb and xdotool for the walk's display and picker, and ImageMagick for its
 *  pictures of the display (T11.1b fix round 2). */
const DISPLAY_STEP = "The walk's display tools, Xvfb, xdotool and ImageMagick, with the network on"
/** T11.1b fix round 2: a bash job's two steps after the print on a failure, the check of its walk logs folders (by its
 *  id) and their upload; the system in the upload's name. */
const DIAG_CHECK_STEP = "On a failure, the walk's logs and pictures checked for key material"
const DIAG_UPLOAD_STEP = "On a failure, upload the walk's logs and pictures, kept one day"
const DIAG_ID = 'walk-diag'
const DIAG_SYSTEM: Record<PosixJobId, string> = { 'macos-15': 'macos', 'ubuntu-24-04': 'linux' }
const DIAG_CHECK = `${ARTIFACT_SCRIPT} check "$RUNNER_TEMP/walk-diag"`
/** P11b T11.6 round 4 (MS-C, rulings 3 T6-O4): part 0's vB and vAp for the box's U-F, named for the system, both versions,
 *  the run and its attempt. */
const BUILDS_VERSIONS = `vB-${VB}-vAp-${VAP}`

interface Step {
  id?: string
  name?: string
  run?: string
  uses?: string
  if?: string
  shell?: unknown
  with?: Record<string, unknown>
  env?: Record<string, unknown>
  'timeout-minutes'?: unknown
  'working-directory'?: unknown
  'continue-on-error'?: unknown
}
interface Job {
  'runs-on'?: unknown
  'timeout-minutes'?: unknown
  if?: unknown
  'continue-on-error'?: unknown
  strategy?: unknown
  permissions?: unknown
  defaults?: unknown
  env?: Record<string, unknown>
  steps?: Step[]
}
interface Workflow {
  name?: unknown
  on?: unknown
  permissions?: unknown
  concurrency?: unknown
  env?: unknown
  jobs: Record<string, Job>
}
interface CheckDraftModule {
  UPDATE_WALK_WORKFLOW: string
  UPDATE_WALK_NAME: string
  UPDATE_WALK_EVENTS: readonly string[]
}

const checkDraft = (await import(pathToFileURL(join(REPO_ROOT, 'scripts', 'release', 'check-draft.mjs')).href)) as CheckDraftModule
const trustCore = (await import(pathToFileURL(join(REPO_ROOT, 'scripts', 'release', 'trust-core.mjs')).href)) as { NODE_FLOOR: string }

const workflowText = (): string => repoText(...WORKFLOW.split('/'))
const workflow = (): Workflow => parseYaml(workflowText()) as Workflow
const stepsOf = (job: JobId | PosixJobId): Step[] => workflow().jobs[job]?.steps ?? []
/** A run step's lines, trimmed, without blank lines and comments. */
const runLines = (step: Step | undefined): string[] =>
  (step?.run ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
const isWalk = (s: Step): boolean => runLines(s)[0]?.startsWith(VITEST) === true
const firstWalk = (steps: Step[]): number => steps.findIndex(isWalk)
const lastWalk = (steps: Step[]): number => steps.map(isWalk).lastIndexOf(true)
/** An action's name, without its ref. */
const actionName = (uses: string): string => uses.split('@')[0]!
/** A walk step as what it runs: the part, the `-t` pattern (or none), the stick (or none). */
function walkOf(s: Step): { part: unknown; filter: string | null; stick: unknown } {
  const line = runLines(s)
  expect(line, 'one command').toHaveLength(1)
  const m = /^ -t '([^']+)'$/.exec(line[0]!.slice(VITEST.length))
  expect(line[0] === VITEST || m !== null, line[0]).toBe(true)
  return { part: s.env?.HILBERTRAUM_UPDATE_WALK_PART, filter: m?.[1] ?? null, stick: s.env?.HILBERTRAUM_UPDATE_WALK_STICK ?? null }
}
const versionParts = (v: string): number[] => v.split('.').map(Number)
const atLeast = (v: string, floor: string): boolean => {
  const a = versionParts(v)
  const b = versionParts(floor)
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  return true
}

/** update-walk.test.ts as vitest names its rows: each part's describe title, its `it` titles in file order (string
 *  literals; a template title is kept as written), and its PART_ROWS list. */
function walkRows(): { suites: Map<string, { suite: string; tests: string[] }>; partRows: Map<string, string[]> } {
  const text = repoText(...WALK_TEST.split('/'))
  const literal = (s: string): string => s.replace(/\\u\{([0-9a-fA-F]+)\}/g, (_m, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, '$1')
  const suites = new Map<string, { suite: string; tests: string[] }>()
  for (const block of text.split(/^describe\.runIf\(part\('/m).slice(1)) {
    const head = /^(\d)'\)\)\('((?:[^'\\]|\\.)*)'/.exec(block)
    if (head === null) throw new Error('a describe.runIf(part(...)) block without a title')
    const tests = [...block.matchAll(/\bit\(\s*(?:'((?:[^'\\]|\\.)*)'|`([^`]*)`)/g)].map((m) => (m[1] !== undefined ? literal(m[1]) : m[2]!))
    suites.set(head[1]!, { suite: literal(head[2]!), tests })
  }
  const table = /const PART_ROWS[^=]*= \{([^}]*)\}/.exec(text)
  if (table === null) throw new Error('PART_ROWS not found')
  const partRows = new Map([...table[1]!.matchAll(/'(\d)': \[([^\]]*)\]/g)].map((m) => [m[1]!, [...m[2]!.matchAll(/'([^']+)'/g)].map((r) => r[1]!)] as [string, string[]]))
  return { suites, partRows }
}
/** The rows a `-t` pattern selects in a part, as vitest matches it: the suite's and the test's names, space-joined. */
function selected(part: string, pattern: string): string[] {
  const { suites } = walkRows()
  const s = suites.get(part)
  if (s === undefined) throw new Error(`no part ${part}`)
  const re = new RegExp(pattern)
  return s.tests.filter((t) => re.test(`${s.suite} ${t}`)).map((t) => t.split(':')[0]!)
}

describe('update-walk.yml: when it runs, what it may touch, what it uses (P11a T11.1; CF-92)', () => {
  // CF-92: check-draft counts a green run of this file on the tag's commit only under this name and these events; a
  // pull request's run carries the workflow text of another commit than the one it names, so it never counts.
  it('runs on a push to walk/** and on a dispatch, never on a pull request, a schedule or a tag, under the name and events check-draft counts', () => {
    const w = workflow()
    expect(w.on).toEqual({ push: { branches: ['walk/**'] }, workflow_dispatch: {} })
    expect(checkDraft.UPDATE_WALK_WORKFLOW).toBe('update-walk.yml')
    expect(WORKFLOW).toBe(`.github/workflows/${checkDraft.UPDATE_WALK_WORKFLOW}`)
    expect(w.name).toBe('update-walk')
    expect(checkDraft.UPDATE_WALK_NAME).toBe(w.name)
    expect([...checkDraft.UPDATE_WALK_EVENTS].sort()).toEqual(Object.keys(w.on as object).sort())
  })

  // Review S2-1 (CF-92's other half): check-draft counts any green push or dispatch run of this file on the tag's commit,
  // and that run executes the commit's own text, so only the text makes "green" mean "walked". A job with an `if` that
  // skips it, a `continue-on-error` that swallows its failure or a `strategy` that lets a leg fail, and a step that
  // continues on an error or runs only on a condition, could each pass a walk that failed or never ran. Every job of the
  // file falls under this row, T11.1b's too. T11.1b fix round 2: the bash jobs' logs check and upload run on a failure
  // only (a step that runs after a failure cannot make the job green).
  it('lets nothing turn a failed or skipped walk green: no job has an if, continue-on-error or strategy, only the facts step continues on an error, only the print step (on a failure), the stick removal (always) and on macOS and Linux the logs’ check and upload (on a failure) carry a condition, no step picks its own shell (S2-1)', () => {
    const w = workflow()
    expect(Object.keys(w.jobs).length).toBeGreaterThanOrEqual(Object.keys(JOBS).length)
    for (const [name, job] of Object.entries(w.jobs)) {
      expect(Object.keys(job).filter((key) => ['if', 'continue-on-error', 'strategy'].includes(key)), `${name}: job keys`).toEqual([])
      const steps = job.steps ?? []
      expect(steps.filter((s) => s['continue-on-error'] !== undefined).map((s) => [s.name, s['continue-on-error']]), `${name}: continue-on-error`).toEqual([[FACTS_STEP, true]])
      const diag = (POSIX_JOB_IDS as string[]).includes(name)
        ? [
            [DIAG_CHECK_STEP, 'failure()'],
            [DIAG_UPLOAD_STEP, `failure() && steps.${DIAG_ID}.outcome == 'success'`]
          ]
        : []
      expect(steps.filter((s) => s.if !== undefined).map((s) => [s.name, s.if]), `${name}: if`).toEqual([[PRINT_STEP, 'failure()'], ...(name === 'windows-11-arm' ? [[STICK_REMOVAL, 'always()']] : []), ...diag])
      expect(steps.filter((s) => s.shell !== undefined).map((s) => s.name), `${name}: a step's own shell`).toEqual([])
    }
  })

  // C15: the owner publishes. A run an agent's push starts reads the repository and writes nothing anywhere.
  // P11b T11.6 ruling F-1: each job runs part 0, which builds vAp from VAP_YAML_REV's runtime-sources.yaml (git show of a
  // commit a shallow checkout lacks), so each checkout fetches the whole history.
  it('reads the repository and writes nothing: contents read at the top, no job permission, no token, secret, gh or push; each checkout drops its token and fetches the whole history (F-1)', () => {
    const w = workflow()
    expect(w.permissions).toEqual({ contents: 'read' })
    for (const [name, job] of Object.entries(w.jobs)) expect(job.permissions, `${name} asks for no permission of its own`).toBeUndefined()
    const text = workflowText()
    // electron-builder publishes with any of these tokens in its environment (review S3-4); the cache build says --publish never.
    // T11.R L6: a failed bash job's logs artifact (public for its day) publishes the runner's process list with arguments (update-walk-bash.ts `ps -A -ww`), so no step may carry a secret on a command line.
    expect(text).not.toMatch(/secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN|GITLAB_TOKEN|KEYGEN_TOKEN|BITBUCKET_TOKEN/)
    const runs = Object.values(w.jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => runLines(s)))
    expect(runs.length).toBeGreaterThan(40)
    expect(runs.filter((l) => /(^|[\s;&|(])gh(\.exe)?\s|git\s+(push|tag)\b|\/releases\b|api\.github\.com/.test(l))).toEqual([])
    const checkouts = Object.values(w.jobs).flatMap((j) => (j.steps ?? []).filter((s) => (s.uses ?? '').startsWith('actions/checkout@')))
    expect(checkouts.length).toBe(Object.keys(JOBS).length + POSIX_JOB_IDS.length)
    for (const c of checkouts) expect(c.with, JSON.stringify(c.with)).toEqual({ 'persist-credentials': false, 'fetch-depth': 0 })
  })

  it('runs each Windows job on its pinned label, never a -latest one, in Windows PowerShell', () => {
    const w = workflow()
    const windows = Object.entries(w.jobs).filter(([name]) => name.startsWith('windows'))
    expect(Object.fromEntries(windows.map(([name, job]) => [name, job['runs-on']]))).toEqual(JOBS)
    for (const [name, job] of windows) expect(job.defaults, name).toEqual({ run: { shell: 'powershell' } })
    expect(workflowText()).not.toMatch(/-latest\b/)
  })

  it('uses only checkout and setup-node (and upload-artifact on macOS and Linux, A3), each at a commit release.yml pins, with its version comment', () => {
    const w = workflow()
    const uses = Object.values(w.jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => (s.uses === undefined ? [] : [s.uses])))
    expect([...new Set(uses.map(actionName))].sort()).toEqual([...ACTION_NAMES, UPLOAD_ACTION].sort())
    const release = parseYaml(repoText('.github', 'workflows', 'release.yml')) as Workflow
    const releaseUses = new Set(Object.values(release.jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => (s.uses === undefined ? [] : [s.uses]))))
    for (const u of new Set(uses)) expect(releaseUses.has(u), `${u} is one release.yml uses`).toBe(true)
    const lines = workflowText()
      .split('\n')
      .filter((l) => /^\s*(?:- )?uses:/.test(l))
    expect(lines).toHaveLength(uses.length)
    for (const line of lines) expect(line.trim()).toMatch(/^(?:- )?uses: [a-z-]+\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/)
  })

  // #1063: the release tools need type stripping (trust-core's NODE_FLOOR); #1077: `node-version: 24` resolves per job.
  // IS_WALK_HOST wants process.arch x64, so the ARM job runs an x64 Node (emulated); the step after the setup prints its
  // architecture and stops on another (the walk refuses a non-x64 host itself, update-walk.ts's Walk.open).
  it('sets up the same exact x64 Node on both jobs, at or above the type-stripping floor, with no npm cache, its architecture read next', () => {
    expect(atLeast(NODE, trustCore.NODE_FLOOR), `${NODE} >= ${trustCore.NODE_FLOOR}`).toBe(true)
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      const setup = steps.findIndex((s) => (s.uses ?? '').startsWith('actions/setup-node@'))
      expect(steps[setup]?.with, job).toEqual({ 'node-version': NODE, architecture: 'x64', 'package-manager-cache': false })
      const arch = steps.findIndex((s) => runLines(s).includes('$arch = node -p process.arch'))
      expect(arch, `${job}: the x64 check`).toBe(setup + 1)
    }
  })
})

describe('update-walk.yml: the cache, the build and the walk (A1; CF-49; G-4 (d))', () => {
  // CF-49: @electron/get fetches SHASUMS256.txt unless the build config holds the zip's checksum; walk-build.mjs puts the
  // lockfile's there and builds behind its dead proxy, so the zip and electron-builder's tools must be cached before.
  // P11b T11.6 (C39/C41): part 8's pinned llama.cpp archives are the walk's own downloads, made and logged by the app and
  // the harness in a walk step, never by a step of the workflow.
  it('fills the caches by the release config’s portable build with the network on, never publishing, checks the cached Electron zip against the lockfile, then walks with nothing more installed or fetched by a step (part 8’s engine archives are the walk’s own, C39/C41)', () => {
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      const at = (line: string): number => steps.findIndex((s) => runLines(s).includes(line))
      const ci = at('npm ci')
      const build = at(CACHE_BUILD)
      const zip = steps.findIndex((s) => runLines(s).some((l) => l.includes('node_modules/electron/checksums.json')))
      expect([ci, build, zip].every((i) => i > 0), `${job}: ${ci}, ${build}, ${zip}`).toBe(true)
      expect(ci < build && build < zip && zip < firstWalk(steps), job).toBe(true)
      expect(runLines(steps[ci])).toEqual(['npm ci'])
      expect(runLines(steps[build])).toEqual([CACHE_BUILD])
      expect(steps[build]?.env, `${job}: the cache build runs with the runner's own environment`).toBeUndefined()
      const after = steps.slice(build + 1).flatMap((s) => runLines(s))
      expect(after.filter((l) => /(^|[\s;&|(])(npm|npx|yarn|pnpm)(\.cmd)?(\s|$)|Invoke-WebRequest|Invoke-RestMethod|curl|wget|BitsTransfer/i.test(l)), job).toEqual([])
    }
    // The walk's build finds the caches where the cache build left them, and its own dead proxy is the only proxy.
    expect(workflowText()).not.toMatch(/ELECTRON_BUILDER_CACHE|electron_config_cache|ELECTRON_MIRROR|ELECTRON_CACHE|_PROXY|electronDownload/i)
  })

  it('walks parts 0, 1 and 2 whole on windows-2025, and A1’s five rows on windows-11-arm: part 0, then G0, W1 and K1, then G0 and F-E on the stand-in stick; then part 8 by each job’s filter (P11b T11.6, C41)', () => {
    expect(stepsOf('windows-2025').filter(isWalk).map(walkOf)).toEqual([
      { part: '0', filter: null, stick: null },
      { part: '1', filter: null, stick: null },
      { part: '2', filter: null, stick: null },
      { part: '8', filter: PART8_FILTERS['windows-2025'], stick: null }
    ])
    expect(stepsOf('windows-11-arm').filter(isWalk).map(walkOf)).toEqual([
      { part: '0', filter: null, stick: null },
      { part: '1', filter: ARM_FILTERS['1'], stick: null },
      { part: '3', filter: ARM_FILTERS['3'], stick: STICK },
      { part: '8', filter: PART8_FILTERS['windows-11-arm'], stick: null }
    ])
    for (const job of Object.keys(JOBS) as JobId[]) {
      for (const s of stepsOf(job).filter(isWalk)) {
        expect(s['working-directory'], job).toBe('apps/desktop')
        expect(Object.keys(s.env ?? {}).sort(), `${job}: no RUN, no UNTIL`).toEqual(
          ['HILBERTRAUM_UPDATE_WALK', 'HILBERTRAUM_UPDATE_WALK_PART', ...(s.env?.HILBERTRAUM_UPDATE_WALK_STICK === undefined ? [] : ['HILBERTRAUM_UPDATE_WALK_STICK'])].sort()
        )
        expect(s.env?.HILBERTRAUM_UPDATE_WALK, job).toBe('1')
      }
    }
  })

  // A filter that matches a renamed title selects nothing, and vitest then passes a part that walked no row.
  it('selects with each -t pattern exactly the rows it names, read from update-walk.test.ts’s titles (A1: W1 imports and applies, K1 parks and recovers, F-E falls back)', () => {
    const { suites, partRows } = walkRows()
    for (const part of ['1', '3']) {
      // T8.3: then the part's bash-only rows (H4-mac, last in part 1), which PART_ROWS leaves out.
      expect(suites.get(part)?.tests.map((t) => t.split(':')[0]), `part ${part}'s titles are its PART_ROWS, then its bash-only rows`).toEqual([...(partRows.get(part) ?? []), ...(BASH_ONLY_ROWS[part] ?? [])])
    }
    expect(selected('1', ARM_FILTERS['1'])).toEqual(['G0', 'W1', 'K1'])
    expect(selected('3', ARM_FILTERS['3'])).toEqual(['G0', 'F-E'])
    // P11b T11.6 round 4: part 8's titles are its PART_ROWS with its bash-only row (RN) among them, before EF and ED: the
    // bash jobs' EF and ED roots copy RN's install, and vitest runs a file's rows in order.
    const eight = suites.get('8')?.tests.map((t) => t.split(':')[0]!) ?? []
    const bashOnly = BASH_ONLY_ROWS['8'] ?? []
    expect(bashOnly, 'part 8\u{2019}s bash-only rows').toEqual(['RN', ...POSIX_IMAGE_ROWS])
    // Round 4b-3: the image rows (XF-PIN, XF-R5, XF-RM) are bash-only too, walked by the bash jobs' own last step.
    expect(eight.filter((t) => !bashOnly.includes(t)), 'part 8\u{2019}s titles but its bash-only rows are its PART_ROWS').toEqual(partRows.get('8'))
    expect(eight.indexOf('RN') >= 0 && eight.indexOf('RN') < Math.min(eight.indexOf('EF'), eight.indexOf('ED')), `RN before EF and ED: ${eight.join(', ')}`).toBe(true)
    for (const job of Object.keys(JOBS) as JobId[]) expect(selected('8', PART8_FILTERS[job]), job).toEqual(PART8_ROWS[job])
  })

  // T11.R L1 (blast-radius Q5's first half): parts 4 to 7 run on the owner's box only, so no job's row check reads them;
  // their rows' names live twice in update-walk.test.ts, as PART_ROWS (which `row` refuses a name outside of and the final
  // teardown reads) and as the `it` titles. A title renamed without its entry, or an entry with no title, drifts unseen.
  // P11b T11.6: part 8 too, whose EP, MS and MS-K run on the box only (its bash-only RN is outside PART_ROWS).
  it('names every row of parts 4 to 8 by exactly one title, and every title of those parts by one PART_ROWS entry (T11.R L1)', () => {
    const { suites, partRows } = walkRows()
    for (const part of ['4', '5', '6', '7', '8']) {
      const titles = (suites.get(part)?.tests.map((t) => t.split(':')[0]!) ?? []).filter((t) => !(BASH_ONLY_ROWS[part] ?? []).includes(t))
      const entries = partRows.get(part) ?? []
      expect(titles.length, `part ${part} has rows`).toBeGreaterThan(0)
      expect(titles.filter((t, i) => titles.indexOf(t) !== i), `part ${part}: a title named twice`).toEqual([])
      expect(entries.filter((e, i) => entries.indexOf(e) !== i), `part ${part}: a PART_ROWS entry named twice`).toEqual([])
      expect([...titles].sort(), `part ${part}: the titles are its PART_ROWS`).toEqual([...entries].sort())
    }
  })

  // The check itself (a row that never ran, a failed or stopped row, two run folders) is walk-row-check.test.ts's.
  it('checks after the walk, by walk-row-check.mjs, that every row the job ran passed: the rows from PART_ROWS and the filters', () => {
    const { partRows } = walkRows()
    const part8 = (job: JobId): string[] => selected('8', PART8_FILTERS[job]).map((r) => `8:${r}`)
    const expected: Record<JobId, string> = {
      'windows-2025': [...['1', '2'].flatMap((p) => (partRows.get(p) ?? []).map((r) => `${p}:${r}`)), ...part8('windows-2025')].join(' '),
      'windows-11-arm': [...selected('1', ARM_FILTERS['1']).map((r) => `1:${r}`), ...selected('3', ARM_FILTERS['3']).map((r) => `3:${r}`), ...part8('windows-11-arm')].join(' ')
    }
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      const check = steps.findIndex((s) => s.env?.WALK_ROWS !== undefined)
      expect(check, `${job}: the row check follows the last walk part`).toBe(lastWalk(steps) + 1)
      expect(steps[check]?.env?.WALK_ROWS, job).toBe(expected[job])
      expect(runLines(steps[check]), job).toEqual([ROW_CHECK])
    }
  })

  it('makes the stand-in stick for F-E on windows-11-arm only, before part 3, and removes it after (D-10)', () => {
    const steps = stepsOf('windows-11-arm')
    const make = steps.findIndex((s) => runLines(s).includes('subst.exe W: $dir'))
    const part3 = steps.findIndex((s) => isWalk(s) && s.env?.HILBERTRAUM_UPDATE_WALK_PART === '3')
    expect(make > 0 && make < part3, `${make} < ${part3}`).toBe(true)
    const remove = steps.findIndex((s) => runLines(s).some((l) => l.includes('subst.exe W: /d')))
    expect(remove > part3, 'the removal comes after part 3').toBe(true)
    expect(stepsOf('windows-2025').some((s) => runLines(s).some((l) => l.includes('subst.exe W:')))).toBe(false)
  })

  it('uploads nothing from the Windows jobs (G-4 (d)): no action but checkout and setup-node; prints the logs after the walk when a step failed', () => {
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      expect(steps.filter((s) => s.uses !== undefined && !ACTION_NAMES.includes(actionName(s.uses))), job).toEqual([])
      const print = steps.findIndex((s) => s.name === PRINT_STEP)
      expect(print, `${job}: the print step comes after the walk`).toBeGreaterThan(lastWalk(steps))
    }
  })

  // Review S3-8: a job its own limit cuts is cancelled, not failed, so its print step (`if: failure()`) never runs and the
  // log of a hung walk is lost. Every job of the file falls under this row, T11.1b's too.
  it('bounds every run step, and each job at least at the sum of its steps’ limits, within a hosted job’s 360 min', () => {
    const w = workflow()
    for (const [name, job] of Object.entries(w.jobs)) {
      const steps = job.steps ?? []
      for (const s of steps.filter((x) => x.run !== undefined)) expect(typeof s['timeout-minutes'], `${name}: ${s.name ?? runLines(s)[0]}`).toBe('number')
      const sum = steps.reduce((total, s) => total + (typeof s['timeout-minutes'] === 'number' ? s['timeout-minutes'] : 0), 0)
      const limit = job['timeout-minutes']
      expect(typeof limit, `${name}: the job's limit`).toBe('number')
      expect(limit as number, `${name}: the sum of its steps' limits is ${sum} min`).toBeGreaterThanOrEqual(sum)
      expect(limit as number, `${name}: a hosted job's limit`).toBeLessThanOrEqual(360)
    }
  })

  // Entry decision row 3: focus, UI Automation, the native file window, subst, icacls, the security program and the cmd
  // delay are measured on every push, the same way on both jobs, before the walk (that a fact never fails the job is the
  // S2-1 row's).
  it('measures the runner’s unknowns before the walk, by the same step on both jobs, one line a fact', () => {
    const facts = (Object.keys(JOBS) as JobId[]).map((job) => {
      const steps = stepsOf(job)
      const at = steps.findIndex((s) => s.name === FACTS_STEP)
      expect(at > 0 && at < firstWalk(steps), `${job}: the facts come before part 0`).toBe(true)
      return steps[at]!
    })
    expect(facts[1]).toEqual(facts[0])
    expect(runLines(facts[0]).join('\n')).toContain('Write-Output "runner fact: ${label}: $value"')
  })
})

describe('update-walk.yml: the macOS and Linux jobs (P11a T11.1b; A1, A3)', () => {
  it('runs a job on macos-15 and one on ubuntu-24.04 beside the two Windows jobs and no other, each on its pinned label, in bash', () => {
    const w = workflow()
    expect(Object.keys(w.jobs).sort()).toEqual([...Object.keys(JOBS), ...POSIX_JOB_IDS].sort())
    for (const job of POSIX_JOB_IDS) {
      expect(w.jobs[job]?.['runs-on'], job).toBe(POSIX_JOBS[job])
      expect(w.jobs[job]?.defaults, job).toEqual({ run: { shell: 'bash' } })
      expect(w.jobs[job]?.env, job).toEqual({ npm_config_update_notifier: 'false' })
    }
  })

  // IS_BASH_WALK_HOST is macOS on arm64 or Linux on x64: each job sets up the runner's own architecture and stops on another.
  it('sets up the same exact Node as the Windows jobs, for the runner’s own architecture (macOS arm64, Linux x64), its architecture read next', () => {
    for (const job of POSIX_JOB_IDS) {
      const steps = stepsOf(job)
      const setup = steps.findIndex((s) => (s.uses ?? '').startsWith('actions/setup-node@'))
      expect(steps[setup]?.with, job).toEqual({ 'node-version': NODE, architecture: POSIX_ARCH[job], 'package-manager-cache': false })
      const arch = steps.findIndex((s) => runLines(s).includes('arch=$(node -p process.arch)'))
      expect(arch, `${job}: the architecture check`).toBe(setup + 1)
      expect(runLines(steps[arch]).some((l) => l.startsWith(`[ "$arch" = ${POSIX_ARCH[job]} ] || {`)), job).toBe(true)
    }
  })

  // CF-49 as on Windows: the cache build with the network on, the zip of this system checked, then walk-build.mjs's own
  // dead-proxy build in part 0 with nothing installed or fetched after the cache build (Linux's display tools before it).
  // P11b T11.6 (C39/C41): part 8's pinned llama.cpp archives (b9849 for RN, b12110 for ED and EF) are the walk's own.
  it('fills the caches by the release config’s own build with the network on, never publishing, checks this system’s cached Electron zip against the lockfile, then walks with nothing more installed or fetched by a step (part 8’s engine archives are the walk’s own, C39/C41)', () => {
    for (const job of POSIX_JOB_IDS) {
      const steps = stepsOf(job)
      const at = (line: string): number => steps.findIndex((s) => runLines(s).includes(line))
      const ci = at('npm ci')
      const build = at(POSIX_CACHE_BUILD)
      const zip = steps.findIndex((s) => runLines(s).some((l) => l.includes('node_modules/electron/checksums.json')))
      expect([ci, build, zip].every((i) => i > 0), `${job}: ${ci}, ${build}, ${zip}`).toBe(true)
      expect(ci < build && build < zip && zip < firstWalk(steps), job).toBe(true)
      expect(runLines(steps[ci])).toEqual(['npm ci'])
      expect(runLines(steps[build])).toEqual([POSIX_CACHE_BUILD])
      expect(steps[build]?.env, `${job}: the cache build's environment`).toEqual(POSIX_CACHE_ENV[job])
      expect(runLines(steps[zip]).some((l) => l.includes(`-${POSIX_ZIP[job]}.zip`)), `${job}: the ${POSIX_ZIP[job]} zip`).toBe(true)
      const after = steps.slice(build + 1).flatMap((s) => runLines(s))
      expect(after.filter((l) => /(^|[\s;&|(])(npm|npx|yarn|pnpm|apt|apt-get|brew|pip3?|sudo)(\s|$)|curl|wget/i.test(l)), job).toEqual([])
      // Linux's display tools: with the network on, before npm ci (run 4's fix keeps both); macOS has none.
      const display = steps.findIndex((s) => s.name === DISPLAY_STEP)
      if (job === 'ubuntu-24-04') expect(display > 0 && display < ci, `${job}: the display tools ${display} before npm ci ${ci}`).toBe(true)
      else expect(display, job).toBe(-1)
      // Round 4b-3: Linux's exFAT tools for the image rows, the same way, before npm ci; macOS has none (hdiutil is the image's).
      const exfat = steps.findIndex((s) => s.name === EXFAT_STEP)
      if (job === 'ubuntu-24-04') expect(exfat > 0 && exfat < ci, `${job}: the exFAT tools ${exfat} before npm ci ${ci}`).toBe(true)
      else expect(exfat, job).toBe(-1)
    }
    // The harness alone sets extract-and-run, and only when its FUSE check fails (S-P7-1: FUSE is the mode users run).
    expect(workflowText()).not.toMatch(/APPIMAGE_EXTRACT_AND_RUN/)
  })

  it('walks A1’s rows, T8.3’s and T7.5b’s: part 0, then W1, H1, GB1 and K1 (and H4-mac on macOS), then F-E, then part 8’s RN, EF and ED (P11b T11.6), then part 8’s XF-PIN, XF-R5 and XF-RM on exFAT images (round 4b-3), each filter selecting exactly those rows, and checks after the last part that each passed', () => {
    expect(selected('8', POSIX_IMAGE_FILTER), 'the image step').toEqual(POSIX_IMAGE_ROWS)
    for (const job of POSIX_JOB_IDS) {
      for (const part of ['1', '3', '8'] as const) expect(selected(part, POSIX_FILTERS[job][part]), `${job}: part ${part}`).toEqual(POSIX_ROWS[job][part])
      const rows = [...(['1', '3', '8'] as const).flatMap((part) => selected(part, POSIX_FILTERS[job][part]).map((r) => `${part}:${r}`)), ...POSIX_IMAGE_ROWS.map((r) => `8:${r}`)].join(' ')
      const steps = stepsOf(job)
      expect(steps.filter(isWalk).map(walkOf), job).toEqual([
        { part: '0', filter: null, stick: null },
        { part: '1', filter: POSIX_FILTERS[job]['1'], stick: null },
        { part: '3', filter: POSIX_FILTERS[job]['3'], stick: null },
        { part: '8', filter: POSIX_FILTERS[job]['8'], stick: null },
        { part: '8', filter: POSIX_IMAGE_FILTER, stick: null }
      ])
      for (const s of steps.filter(isWalk)) {
        expect(s['working-directory'], job).toBe('apps/desktop')
        expect(s.env, `${job}: no RUN, no UNTIL, no stick`).toEqual({ HILBERTRAUM_UPDATE_WALK: '1', HILBERTRAUM_UPDATE_WALK_PART: s.env?.HILBERTRAUM_UPDATE_WALK_PART })
      }
      const check = steps.findIndex((s) => s.env?.WALK_ROWS !== undefined)
      expect(check, `${job}: the row check follows the last walk part`).toBe(lastWalk(steps) + 1)
      // T11.Rb L4: a NOT WALKED image row passes the check only for what Linux's exFAT step found missing; macOS, whose
      // image needs no such tool, has no such way out.
      const exfat = steps.find((s) => s.name === EXFAT_STEP)
      expect(steps[check]?.env, job).toEqual({ WALK_ROWS: rows, ...(job === 'ubuntu-24-04' ? { WALK_EXFAT_MISSING: `\${{ steps.${exfat?.id}.outputs.missing }}` } : {}) })
      expect(runLines(steps[check]), job).toEqual([POSIX_ROW_CHECK])
    }
  })

  // A3: what the owner downloads for the walk on real hardware. walk-artifact.mjs packs the Kit-shaped vA drive and the
  // vB file (a tar.gz and SHA256SUMS.txt) and checks the folder for key material; the test key's private half never
  // leaves the part 0 process that made it. One artifact a job, after the row check, kept one day; none on Windows.
  // P11b T11.6 round 4 (MS-C; rulings 3 T6-O4): a second unconditional upload, right after part 0, so the box's part 0
  // (which waits for it, bounded) can sign U-F while the job walks on: part 0's vB and vAp and their builds.json
  // (walk-artifact.mjs `builds`, checked by the same gate), kept one day.
  it('packs, checks for key material, then uploads one artifact a macOS or Linux job after its row check, and part 0’s vB and vAp right after part 0 (MS-C), each kept one day, named for the system, the versions, the run and its attempt; the Windows jobs upload nothing', () => {
    for (const job of POSIX_JOB_IDS) {
      const steps = stepsOf(job)
      const name = `walk-${POSIX_SYSTEM[job]}-${WALK_VERSIONS}-run-`
      const buildsName = `walk-builds-${POSIX_SYSTEM[job]}-${BUILDS_VERSIONS}-run-`
      const runIs = (line: string): number => steps.findIndex((s) => runLines(s)[0] === line)
      const pack = runIs(`${ARTIFACT_SCRIPT} pack --out "$RUNNER_TEMP/walk-artifact" --name "${name}$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"`)
      const check = runIs(`${ARTIFACT_SCRIPT} check "$RUNNER_TEMP/walk-artifact"`)
      const builds = runIs(`${ARTIFACT_SCRIPT} builds --out "$RUNNER_TEMP/walk-builds" --name "${buildsName}$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"`)
      const buildsCheck = runIs(`${ARTIFACT_SCRIPT} check "$RUNNER_TEMP/walk-builds"`)
      for (const i of [pack, check, builds, buildsCheck]) expect(runLines(steps[i]), `${job}: one command a step`).toHaveLength(1)
      // The two uploads with no condition (the logs' upload on a failure is the next row's).
      const uploads = steps.flatMap((s, i) => (actionName(s.uses ?? '') === UPLOAD_ACTION && s.if === undefined ? [i] : []))
      expect(uploads, `${job}: two uploads`).toHaveLength(2)
      const [buildsUpload, upload] = uploads as [number, number]
      const walks = steps.flatMap((s, i) => (isWalk(s) ? [i] : []))
      // Review S3-11 (c): the attempt in every name, so a re-run of the job never meets the first attempt's artifact.
      expect(walks[0]! < builds && builds < buildsCheck && buildsCheck < buildsUpload && buildsUpload < walks[1]!, `${job}: part 0 ${walks[0]} < builds ${builds} < check ${buildsCheck} < upload ${buildsUpload} < part 1 ${walks[1]}`).toBe(true)
      expect(steps[buildsUpload]?.with, job).toEqual({ name: `${buildsName}\${{ github.run_id }}-\${{ github.run_attempt }}`, path: '${{ runner.temp }}/walk-builds', 'if-no-files-found': 'error', 'retention-days': 1, 'compression-level': 0 })
      const rowCheck = steps.findIndex((s) => s.env?.WALK_ROWS !== undefined)
      expect(rowCheck < pack && pack < check && check < upload, `${job}: row check ${rowCheck} < pack ${pack} < check ${check} < upload ${upload}`).toBe(true)
      expect(steps[upload]?.with, job).toEqual({ name: `${name}\${{ github.run_id }}-\${{ github.run_attempt }}`, path: '${{ runner.temp }}/walk-artifact', 'if-no-files-found': 'error', 'retention-days': 1, 'compression-level': 0 })
    }
    for (const job of Object.keys(JOBS) as JobId[]) expect(stepsOf(job).filter((s) => actionName(s.uses ?? '') === UPLOAD_ACTION), job).toEqual([])
  })

  // T11.1b fix round 2 (run 5: W1's Linux open dialog stayed 120 s, and nothing recorded what it showed): what the walk
  // leaves in its logs folders (`hr-walk-<run>-logs` beside the run folder: the walk log, the timing, each start's
  // output and, on Linux, a picture of the display at each stage of a native open dialog) leaves the runner on a
  // failure only. The folders are copied out of the temp folder (never the run folder), checked by walk-artifact.mjs as
  // the run artifact is (walk-artifact.test.ts tests the check), and uploaded only when that check passed: an upload on
  // `failure()` alone would follow a failed check too. Kept one day, named for the system, the run and its attempt; an
  // empty folder uploads nothing. The Windows jobs upload nothing (G-4 (d)).
  it('on a failure only, checks the walk’s logs folders for key material, then uploads them for one day as walk-diag-<system>-run-<id>-<attempt> only when the check passed; nothing on success, nothing from Windows', () => {
    for (const job of POSIX_JOB_IDS) {
      const steps = stepsOf(job)
      const print = steps.findIndex((s) => s.name === PRINT_STEP)
      const check = steps.findIndex((s) => s.name === DIAG_CHECK_STEP)
      const upload = steps.findIndex((s) => s.name === DIAG_UPLOAD_STEP)
      expect([print, check, upload], `${job}: the print, the check and the upload end the job`).toEqual([steps.length - 3, steps.length - 2, steps.length - 1])
      expect([steps[check]?.id, steps[check]?.if], `${job}: the check's id and condition`).toEqual([DIAG_ID, 'failure()'])
      const lines = runLines(steps[check])
      // Only the logs folders of the real temp folder, copied whole into one new folder, and that folder checked last
      // (the step's exit is the check's).
      expect(lines.filter((l) => /hr-walk-|\bcp\b|walk-diag/.test(l)), job).toEqual(['out="$RUNNER_TEMP/walk-diag"', 'for dir in "$temp"/hr-walk-*-logs; do', 'cp -R "$dir" "$out/"', DIAG_CHECK])
      expect(lines[0], job).toBe(`temp=$(node -p "require('fs').realpathSync.native(require('os').tmpdir())")`)
      expect(lines.at(-1), job).toBe(DIAG_CHECK)
      const runArtifact = steps.find((s) => actionName(s.uses ?? '') === UPLOAD_ACTION && s.if === undefined)
      expect(steps[upload]?.uses, `${job}: the run artifact's pinned upload`).toBe(runArtifact?.uses)
      expect(steps[upload]?.if, job).toBe(`failure() && steps.${DIAG_ID}.outcome == 'success'`)
      expect(steps[upload]?.with, job).toEqual({
        name: `walk-diag-${DIAG_SYSTEM[job]}-run-\${{ github.run_id }}-\${{ github.run_attempt }}`,
        path: '${{ runner.temp }}/walk-diag',
        'if-no-files-found': 'ignore',
        'retention-days': 1
      })
    }
    for (const job of Object.keys(JOBS) as JobId[]) expect(stepsOf(job).filter((s) => s.id !== undefined || [DIAG_CHECK_STEP, DIAG_UPLOAD_STEP].includes(s.name ?? '')), job).toEqual([])
  })

  // Entry decision row 3 for the bash side, and MAC-10 (the T11.0 review's disposition): the record's two full-drive
  // states (docs/app-updates.md, "Not measured: Bash 3.2's printf ...") run under /bin/bash 3.2 against the real
  // `Start HilbertRaum.command` on a small HFS+ image made full, without admin rights; recorded, never asserted.
  it('measures the runners’ unknowns before the install, by the same step on both jobs, one line a fact, with MAC-10’s full-image states on macOS', () => {
    const facts = POSIX_JOB_IDS.map((job) => {
      const steps = stepsOf(job)
      const at = steps.findIndex((s) => s.name === FACTS_STEP)
      const ci = steps.findIndex((s) => runLines(s).includes('npm ci'))
      expect(at > 0 && at < ci, `${job}: the facts come before npm ci`).toBe(true)
      return steps[at]!
    })
    expect(facts[1]).toEqual(facts[0])
    const text = runLines(facts[0]).join('\n')
    expect(text).toContain(`fact() { printf 'runner fact: %s: %s\\n' "$1" "$2"; }`)
    expect(text).toMatch(/hdiutil create -size 2m -fs HFS\+ .*hdiutil attach -nobrowse /)
    expect(text).toContain(`HOME="$mac10/home" perl -e 'alarm 120; exec @ARGV' /bin/bash -x "$root/Start HilbertRaum.command"`)
    expect(text).toContain('cp "launchers/Start HilbertRaum.command" "$root/"')
  })
})

// Run 4 (T11.1/run-4-facts.md): `sudo apt-get update` ended 100 because the ubuntu-24.04 image's own packages.microsoft.com
// source answered 403, and the job failed before the walk; Xvfb was on the image, xdotool was not. The step's own script
// runs here as GitHub runs a `shell: bash` step (`bash --noprofile --norc -eo pipefail`), with a PATH of nothing but
// stubs: `sudo` runs its arguments, `apt-get` logs its call, ends `update` and `install` as the case says and, after an
// install that ends 0, adds a stub of each tool it was asked for (unless the case says it adds nothing). Nothing is
// installed and nothing reaches the network. Git Bash on Windows (never WSL's launcher), as update-walk-park-stub.test.ts.
// T11.1b fix round 2: ImageMagick's `import` is a third tool the stub `apt-get` adds (package `imagemagick`), its install
// ending as the case's `pictures` says (0 when the case names none).
const bash = host().bash
interface DisplayCase {
  have: string[]
  update: number
  install: number
  adds: boolean
  pictures?: number
  /** Round 4b-3: the exit of an install of exfatprogs (0 when the case names none); after one that ends 0 the stub adds
   *  `mkfs.exfat`, as it adds the display tools. */
  exfat?: number
}
const displayStep = (c: DisplayCase): ReturnType<typeof aptStep> => aptStep(DISPLAY_STEP, c)
/** The Linux job's step named `name`, its own script run as the comment above says; `outputs` is what it wrote to
 *  GITHUB_OUTPUT (a file of its own here, never the one of the CI job this suite runs in). */
function aptStep(name: string, c: DisplayCase): { code: number | null; out: string; err: string; apt: string[]; outputs: string } {
  const step = stepsOf('ubuntu-24-04').find((s) => s.name === name)
  expect(step?.run, name).toBeTypeOf('string')
  const dir = tempRoot('walk-display-step').split('\\').join('/')
  const bin = `${dir}/bin`
  mkdirSync(bin)
  const xdotool = '#!/bin/bash\necho "xdotool version 3.20160805.1"\n'
  const stub = (name: string, text: string): void => writeFileSync(`${bin}/${name}`, text, { mode: 0o755 })
  stub('sudo', '#!/bin/bash\nexec "$@"\n')
  stub(
    'apt-get',
    [
      '#!/bin/bash',
      'printf \'%s\\n\' "$*" >> "$STUB_LOG"',
      'case "$1" in',
      '  update) exit "$APT_UPDATE" ;;',
      '  install)',
      '    case " $* " in',
      '      *" imagemagick "*) [ "$APT_PICTURES" = 0 ] || exit "$APT_PICTURES" ;;',
      '      *" exfatprogs "*) [ "$APT_EXFAT" = 0 ] || exit "$APT_EXFAT" ;;',
      '      *) [ "$APT_INSTALL" = 0 ] || exit "$APT_INSTALL" ;;',
      '    esac',
      '    [ "$APT_ADDS" = 1 ] || exit 0',
      '    for p in "$@"; do',
      '      case "$p" in',
      '        xvfb) printf \'#!/bin/bash\\n\' > "$STUB_DIR/Xvfb"; /bin/chmod 755 "$STUB_DIR/Xvfb" ;;',
      `        xdotool) printf '%s' '${xdotool}' > "$STUB_DIR/xdotool"; /bin/chmod 755 "$STUB_DIR/xdotool" ;;`,
      '        imagemagick) printf \'#!/bin/bash\\n\' > "$STUB_DIR/import"; /bin/chmod 755 "$STUB_DIR/import" ;;',
      '        exfatprogs) printf \'#!/bin/bash\\n\' > "$STUB_DIR/mkfs.exfat"; /bin/chmod 755 "$STUB_DIR/mkfs.exfat" ;;',
      '      esac',
      '    done',
      '    exit 0 ;;',
      'esac',
      'exit 2',
      ''
    ].join('\n')
  )
  if (c.have.includes('Xvfb')) stub('Xvfb', '#!/bin/bash\n')
  if (c.have.includes('xdotool')) stub('xdotool', xdotool)
  if (c.have.includes('import')) stub('import', '#!/bin/bash\n')
  if (c.have.includes('mkfs.exfat')) stub('mkfs.exfat', '#!/bin/bash\n')
  if (c.have.includes('modinfo')) stub('modinfo', '#!/bin/bash\necho /lib/modules/exfat.ko.zst\n')
  writeFileSync(`${dir}/step.sh`, step!.run!)
  writeFileSync(`${dir}/outputs.txt`, '')
  const env: Record<string, string | undefined> = { ...process.env }
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k]
  const res = spawnSync(bash!, ['--noprofile', '--norc', '-eo', 'pipefail', `${dir}/step.sh`], {
    encoding: 'utf8',
    timeout: hangBudgetMs(30_000),
    windowsHide: true,
    env: { ...env, PATH: bin, GITHUB_OUTPUT: `${dir}/outputs.txt`, STUB_LOG: `${dir}/apt.txt`, STUB_DIR: bin, APT_UPDATE: String(c.update), APT_INSTALL: String(c.install), APT_ADDS: c.adds ? '1' : '0', APT_PICTURES: String(c.pictures ?? 0), APT_EXFAT: String(c.exfat ?? 0) }
  })
  const apt = existsSync(`${dir}/apt.txt`) ? readFileSync(`${dir}/apt.txt`, 'utf8').trim().split('\n') : []
  return { code: res.status, out: String(res.stdout ?? ''), err: String(res.stderr ?? ''), apt, outputs: readFileSync(`${dir}/outputs.txt`, 'utf8') }
}

describe.skipIf(bash === null)('update-walk.yml: the Linux display-tools step, run by bash with stub apt-get and sudo (run 4)', () => {
  // The import line: the path of ImageMagick's import, or none (then the walk logs its windows but takes no pictures).
  const IMPORT_FOUND = /^ImageMagick's import: \S*\/bin\/import$/m
  const IMPORT_NONE = /^ImageMagick's import: none, so no pictures$/m
  it.each([
    {
      label: 'run 4: Xvfb on the image, a source that fails apt-get update (exit 100), xdotool and ImageMagick installed',
      c: { have: ['Xvfb'], update: 100, install: 0, adds: true },
      code: 0,
      apt: ['update', 'install -y --no-install-recommends xdotool', 'install -y --no-install-recommends imagemagick'],
      says: ['apt-get update failed (exit 100)'],
      picture: IMPORT_FOUND
    },
    {
      label: 'all three tools on the image: nothing installed, apt-get not called',
      c: { have: ['Xvfb', 'xdotool', 'import'], update: 0, install: 0, adds: true },
      code: 0,
      apt: [],
      says: ['Xvfb and xdotool are on the image; nothing installed'],
      picture: IMPORT_FOUND
    },
    {
      label: 'Xvfb and xdotool on the image, import not: ImageMagick alone installed, after apt-get update',
      c: { have: ['Xvfb', 'xdotool'], update: 0, install: 0, adds: true },
      code: 0,
      apt: ['update', 'install -y --no-install-recommends imagemagick'],
      says: ['Xvfb and xdotool are on the image'],
      picture: IMPORT_FOUND
    },
    {
      label: 'an ImageMagick install that fails (exit 100): the walk takes no pictures, the step still passes',
      c: { have: ['Xvfb', 'xdotool'], update: 0, install: 0, adds: true, pictures: 100 },
      code: 0,
      apt: ['update', 'install -y --no-install-recommends imagemagick'],
      says: ['imagemagick was not installed (exit 100): the walk takes no pictures of the display'],
      picture: IMPORT_NONE
    }
  ])('passes on $label, naming import’s path (or none) and both tools’ paths after', ({ c, code, apt, says, picture }) => {
    const res = displayStep(c)
    expect(res.code, `${res.out}${res.err}`).toBe(code)
    expect(res.apt).toEqual(apt)
    for (const said of says) expect(res.out).toContain(said)
    expect(res.out).toMatch(picture)
    expect(res.out.trim().split('\n').pop()).toMatch(/^Xvfb .*\/bin\/Xvfb, xdotool .*\/bin\/xdotool, xdotool version 3\.20160805\.1$/)
  })

  it.each([
    {
      label: 'an install that fails (its exit, 100) after an update that failed',
      c: { have: [], update: 100, install: 100, adds: true },
      code: 100,
      apt: ['update', 'install -y --no-install-recommends xvfb xdotool'],
      said: 'apt-get update failed (exit 100)'
    },
    {
      label: 'an install that ends 0 without the tool',
      c: { have: ['Xvfb'], update: 0, install: 0, adds: false },
      code: 1,
      apt: ['update', 'install -y --no-install-recommends xdotool'],
      said: 'no xdotool after the install'
    }
  ])('fails on $label', ({ c, code, apt, said }) => {
    const res = displayStep(c)
    expect(res.code, `${res.out}${res.err}`).toBe(code)
    expect(res.apt).toEqual(apt)
    expect(`${res.out}${res.err}`).toContain(said)
  })
})

// P11b T11.6 round 4b-3 (cut B; rulings 3 K-O1): part 8's image rows make their exFAT file system with mkfs.exfat. The
// Linux job installs exfatprogs from Ubuntu's own sources only when the image lacks it, the display step's way (a source
// that fails apt-get update does not stop it), and a failed install fails nothing: the walk then writes each image row NOT
// WALKED with its reason, and the job's other rows still decide. Its last line names mkfs.exfat's path, or says so.
// T11.Rb L4 (a ruling): its output `missing` is all that lets the row check pass a NOT WALKED image row, so it is empty
// when nothing is missing. The stub `modinfo` knows the exfat module; without the stub the kernel has none.
describe.skipIf(bash === null)('update-walk.yml: the Linux exFAT-tools step, run by bash with stub apt-get and sudo (round 4b-3)', () => {
  const FOUND = /^mkfs\.exfat: \S*\/bin\/mkfs\.exfat$/
  const NONE = "mkfs.exfat: none, so part 8's image rows are NOT WALKED"
  it.each([
    { label: 'mkfs.exfat on the image: nothing installed, apt-get not called', c: { have: ['mkfs.exfat', 'modinfo'], update: 0, install: 0, adds: true }, apt: [], says: 'mkfs.exfat is on the image; nothing installed', last: FOUND, missing: '' },
    {
      label: 'a source that fails apt-get update (exit 100), exfatprogs installed',
      c: { have: ['modinfo'], update: 100, install: 0, adds: true },
      apt: ['update', 'install -y --no-install-recommends exfatprogs'],
      says: 'apt-get update failed (exit 100)',
      last: FOUND,
      missing: ''
    },
    {
      label: 'an exfatprogs install that fails (exit 100)',
      c: { have: ['modinfo'], update: 0, install: 0, adds: true, exfat: 100 },
      apt: ['update', 'install -y --no-install-recommends exfatprogs'],
      says: "exfatprogs was not installed (exit 100): part 8's image rows are NOT WALKED",
      last: NONE,
      missing: 'mkfs.exfat'
    },
    { label: 'a kernel without the exfat module', c: { have: ['mkfs.exfat'], update: 0, install: 0, adds: true }, apt: [], says: 'its exfat module: none found by modinfo', last: FOUND, missing: "the kernel's exfat module" },
    {
      label: 'an install that ends 0 without mkfs.exfat, on a kernel without the module',
      c: { have: [], update: 0, install: 0, adds: false },
      apt: ['update', 'install -y --no-install-recommends exfatprogs'],
      says: 'kernel ',
      last: NONE,
      missing: "mkfs.exfat and the kernel's exfat module"
    }
  ])('passes on $label, naming mkfs.exfat’s path or that the image rows are NOT WALKED, and hands the row check exactly what is missing', ({ c, apt, says, last, missing }) => {
    const res = aptStep(EXFAT_STEP, c)
    expect(res.code, `${res.out}${res.err}`).toBe(0)
    expect(res.apt).toEqual(apt)
    expect(res.out).toContain(says)
    const end = res.out.trim().split('\n').pop()
    if (typeof last === 'string') expect(end).toBe(last)
    else expect(end).toMatch(last)
    expect(res.outputs).toBe(`missing=${missing}\n`)
  })
})
