import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { REPO_ROOT, repoText } from '../helpers/repo-files'

// App-update P11a T11.1 (plan W-35 and §5 P11a; P11a entry decisions A1 and rows 3, 4, 5; CF-49, CF-92; G-4 (d);
// docs/app-updates.md §10.4): the workflow that runs the packaged update walk (tests/manual/update-walk.test.ts, as built)
// on GitHub's hosted Windows runners. It has no PR run (a push to `walk/**` or a dispatch starts it, the orchestrator's),
// so its wiring is read here as text on every PR: when it runs, and the name and the events check-draft counts (one
// source: check-draft.mjs's exports, so the gate and the file cannot drift apart); what it may touch; the pinned labels,
// actions and Node; the cache build before the offline walk; which parts and rows each job walks (each `-t` pattern is
// applied here to update-walk.test.ts's own titles, so a renamed row fails here instead of being skipped there); the row
// check after the walk; the stand-in stick; what it prints on a failure; its time bounds; the runner facts. The fixed
// values (the labels, the action refs, the Node version, the filters, the stick, the time factors) are T11.1's, stated
// here, never read from the workflow. Nothing runs and nothing reaches the network.

const WORKFLOW = '.github/workflows/update-walk.yml'
const WALK_TEST = 'apps/desktop/tests/manual/update-walk.test.ts'

/** release.yml's pins (#1065, #1082: they move together, in every workflow at once). */
const ACTIONS = ['actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5', 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020']
/** The windows-2025 image's Node on 2026-12-14 (ci.yml's run of 9ae23b4d): exact (#1077), type stripping (#1063). */
const NODE = '24.23.0'
const JOBS = { 'windows-2025': 'windows-2025', 'windows-11-arm': 'windows-11-arm' } as const
type JobId = keyof typeof JOBS
/** The walk as the record runs it: from apps/desktop, one file, one worker; no npx (#1067, #1068). */
const VITEST = 'node ../../node_modules/vitest/vitest.mjs run tests/manual/update-walk.test.ts --maxWorkers=1 --no-file-parallelism'
/** A1 on windows-11-arm: the build (part 0), the import and the apply's good path (W1), one kill point (K1), the fallback (F-E). */
const ARM_FILTERS = { '1': '(G0|W1|K1):', '3': '(G0|F-E):' } as const
/** The stand-in stick (D-10: no stick on CI): a fixed `subst W:` over a folder of the runner's temp folder. */
const STICK = 'W:\\HR-P7\\T7.7b'
/** The runner's unknowns of entry decision row 3, and the facts around them, each one line of the facts step. */
const FACTS = ['image', 'node', 'session', 'temp', 'focus', 'UI Automation', 'native file window', 'clipboard', 'subst', 'icacls', 'security program', 'cmd delay']
/** The record's part times on the box (§10.4; the walk's last run, 2026-12-14), and the rows A1 filters, in minutes. */
const BOX_PART_MIN: Record<string, number> = { '0': 8, '1': 16, '2': 14, '3': 6 }
const BOX_ROW_MIN: Record<string, number> = { G0: 0.1, W1: 2.1, K1: 1.4, 'F-E': 1.7 }
/** Room for a slower runner: three times the box on windows-2025, five on windows-11-arm (the x64 app emulated). */
const SLOWER: Record<JobId, number> = { 'windows-2025': 3, 'windows-11-arm': 5 }
/** The setup before and around the walk (checkout, Node, npm ci, the cache build, the facts), at least. */
const SETUP_MIN = 30

interface Step {
  name?: string
  run?: string
  uses?: string
  if?: string
  with?: Record<string, unknown>
  env?: Record<string, unknown>
  'timeout-minutes'?: unknown
  'working-directory'?: unknown
  'continue-on-error'?: unknown
}
interface Job {
  'runs-on'?: unknown
  'timeout-minutes'?: unknown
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
const stepsOf = (job: JobId): Step[] => workflow().jobs[job]?.steps ?? []
/** A run step's lines, trimmed, without blank lines and comments. */
const runLines = (step: Step | undefined): string[] =>
  (step?.run ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
const isWalk = (s: Step): boolean => runLines(s)[0]?.startsWith(VITEST) === true
const firstWalk = (steps: Step[]): number => steps.findIndex(isWalk)
const lastWalk = (steps: Step[]): number => steps.map(isWalk).lastIndexOf(true)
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

  // C15: the owner publishes. A run an agent's push starts reads the repository and writes nothing anywhere.
  it('reads the repository and writes nothing: contents read at the top, no job permission, no token, secret, gh or push; each checkout drops its token; one run per ref', () => {
    const w = workflow()
    expect(w.permissions).toEqual({ contents: 'read' })
    expect(w.concurrency).toEqual({ group: 'update-walk-${{ github.ref }}', 'cancel-in-progress': true })
    for (const [name, job] of Object.entries(w.jobs)) expect(job.permissions, `${name} asks for no permission of its own`).toBeUndefined()
    const text = workflowText()
    expect(text).not.toMatch(/secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN/)
    const runs = Object.values(w.jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => runLines(s)))
    expect(runs.length).toBeGreaterThan(40)
    expect(runs.filter((l) => /(^|[\s;&|(])gh(\.exe)?\s|git\s+(push|tag)\b|\/releases\b|api\.github\.com/.test(l))).toEqual([])
    const checkouts = Object.values(w.jobs).flatMap((j) => (j.steps ?? []).filter((s) => (s.uses ?? '').startsWith('actions/checkout@')))
    expect(checkouts.length).toBe(Object.keys(JOBS).length)
    for (const c of checkouts) expect(c.with?.['persist-credentials'], JSON.stringify(c.with)).toBe(false)
  })

  it('runs each Windows job on its pinned label, never a -latest one, in Windows PowerShell', () => {
    const w = workflow()
    const windows = Object.entries(w.jobs).filter(([name]) => name.startsWith('windows'))
    expect(Object.fromEntries(windows.map(([name, job]) => [name, job['runs-on']]))).toEqual(JOBS)
    for (const [name, job] of windows) expect(job.defaults, name).toEqual({ run: { shell: 'powershell' } })
    expect(workflowText()).not.toMatch(/-latest\b/)
  })

  it('uses only actions release.yml pins, at the same commits, each with its version comment', () => {
    const w = workflow()
    const uses = Object.values(w.jobs).flatMap((j) => (j.steps ?? []).flatMap((s) => (s.uses === undefined ? [] : [s.uses])))
    expect([...new Set(uses)].sort()).toEqual(ACTIONS)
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
  // IS_WALK_HOST wants process.arch x64, so the ARM job runs an x64 Node (emulated), checked before anything else runs.
  it('sets up the same exact x64 Node on both jobs, at or above the type-stripping floor, with no npm cache, and stops unless it is x64', () => {
    expect(atLeast(NODE, trustCore.NODE_FLOOR), `${NODE} >= ${trustCore.NODE_FLOOR}`).toBe(true)
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      const setup = steps.findIndex((s) => (s.uses ?? '').startsWith('actions/setup-node@'))
      expect(steps[setup]?.with, job).toEqual({ 'node-version': NODE, architecture: 'x64' })
      const arch = steps.findIndex((s) => runLines(s).includes('$arch = node -p process.arch'))
      expect(arch, `${job}: the x64 check`).toBe(setup + 1)
      expect(runLines(steps[arch])).toContain("if ($arch -ne 'x64') { throw \"the walk needs an x64 Node (IS_WALK_HOST); this one is $arch\" }")
    }
  })
})

describe('update-walk.yml: the cache, the build and the walk (A1; CF-49; G-4 (d))', () => {
  // CF-49: @electron/get fetches SHASUMS256.txt unless the build config holds the zip's checksum; walk-build.mjs puts the
  // lockfile's there and builds behind its dead proxy, so the zip and electron-builder's tools must be cached before.
  it('fills the caches by the release config’s portable build with the network on, checks the cached Electron zip against the lockfile, then walks with nothing more installed or fetched', () => {
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      const at = (line: string): number => steps.findIndex((s) => runLines(s).includes(line))
      const ci = at('npm ci')
      const build = at('npm run package:win')
      const zip = steps.findIndex((s) => runLines(s).some((l) => l.includes('node_modules/electron/checksums.json')))
      expect([ci, build, zip].every((i) => i > 0), `${job}: ${ci}, ${build}, ${zip}`).toBe(true)
      expect(ci < build && build < zip && zip < firstWalk(steps), job).toBe(true)
      expect(runLines(steps[ci])).toEqual(['npm ci'])
      expect(runLines(steps[build])).toEqual(['npm run package:win'])
      expect(steps[build]?.env, `${job}: the cache build runs with the runner's own environment`).toBeUndefined()
      const check = runLines(steps[zip]).join('\n')
      for (const part of ['electronVersion', 'win32-x64.zip', "Join-Path $env:LOCALAPPDATA 'electron\\Cache'", 'Get-FileHash -Algorithm SHA256', 'if ($got -ne $want) { throw']) {
        expect(check, `${job}: the zip check holds ${part}`).toContain(part)
      }
      const after = steps.slice(build + 1).flatMap((s) => runLines(s))
      expect(after.filter((l) => /(^|[\s;&|(])(npm|npx|yarn|pnpm)(\.cmd)?(\s|$)|Invoke-WebRequest|Invoke-RestMethod|curl|wget|BitsTransfer/i.test(l)), job).toEqual([])
    }
    // The walk's build finds the caches where the cache build left them, and its own dead proxy is the only proxy.
    expect(workflowText()).not.toMatch(/ELECTRON_BUILDER_CACHE|electron_config_cache|ELECTRON_MIRROR|ELECTRON_CACHE|_PROXY|electronDownload/i)
  })

  it('walks parts 0, 1 and 2 whole on windows-2025, and A1’s five rows on windows-11-arm: part 0, then G0, W1 and K1, then G0 and F-E on the stand-in stick', () => {
    expect(stepsOf('windows-2025').filter(isWalk).map(walkOf)).toEqual([
      { part: '0', filter: null, stick: null },
      { part: '1', filter: null, stick: null },
      { part: '2', filter: null, stick: null }
    ])
    expect(stepsOf('windows-11-arm').filter(isWalk).map(walkOf)).toEqual([
      { part: '0', filter: null, stick: null },
      { part: '1', filter: ARM_FILTERS['1'], stick: null },
      { part: '3', filter: ARM_FILTERS['3'], stick: STICK }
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
      expect(suites.get(part)?.tests.map((t) => t.split(':')[0]), `part ${part}'s titles are its PART_ROWS`).toEqual(partRows.get(part))
      expect(new RegExp(ARM_FILTERS[part as '1' | '3']).test(WALK_TEST), 'the file name alone matches no pattern').toBe(false)
    }
    expect(selected('1', ARM_FILTERS['1'])).toEqual(['G0', 'W1', 'K1'])
    expect(selected('3', ARM_FILTERS['3'])).toEqual(['G0', 'F-E'])
  })

  it('checks after the walk that every row the job ran passed, read from the run marker, so a row that never ran fails the job', () => {
    const { partRows } = walkRows()
    const expected: Record<JobId, string> = {
      'windows-2025': ['1', '2'].flatMap((p) => (partRows.get(p) ?? []).map((r) => `${p}:${r}`)).join(' '),
      'windows-11-arm': [...selected('1', ARM_FILTERS['1']).map((r) => `1:${r}`), ...selected('3', ARM_FILTERS['3']).map((r) => `3:${r}`)].join(' ')
    }
    expect(expected['windows-11-arm']).toBe('1:G0 1:W1 1:K1 3:G0 3:F-E')
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      const check = steps.findIndex((s) => s.env?.WALK_ROWS !== undefined)
      expect(check, `${job}: the row check follows the last walk part`).toBe(lastWalk(steps) + 1)
      expect(steps[check]?.env?.WALK_ROWS, job).toBe(expected[job])
      expect(steps[check]?.if, `${job}: it runs only after a green walk`).toBeUndefined()
      const lines = runLines(steps[check]).join('\n')
      for (const part of ["'^hr-walk-[0-9a-f]{12}$'", "'hr-walk-run.json'", "if ($result -ne 'passed')", 'throw "rows not passed: ']) expect(lines, `${job}: ${part}`).toContain(part)
    }
  })

  it('makes the stand-in stick for F-E on windows-11-arm only, before part 3, and removes it whatever happened (D-10)', () => {
    const steps = stepsOf('windows-11-arm')
    const make = steps.findIndex((s) => runLines(s).includes('subst.exe W: $dir'))
    const part3 = steps.findIndex((s) => isWalk(s) && s.env?.HILBERTRAUM_UPDATE_WALK_PART === '3')
    expect(make > 0 && make < part3, `${make} < ${part3}`).toBe(true)
    expect(runLines(steps[make])).toEqual(
      expect.arrayContaining([
        "if (Test-Path -LiteralPath 'W:\\') { throw 'W: is taken on this runner; the stand-in stick needs it' }",
        "$dir = Join-Path $env:RUNNER_TEMP 'walk-stick'",
        "New-Item -ItemType Directory -Force -Path 'W:\\HR-P7\\T7.7b' | Out-Null"
      ])
    )
    const remove = steps.findIndex((s) => runLines(s).some((l) => l.includes('subst.exe W: /d')))
    expect(remove > part3, 'the removal comes after part 3').toBe(true)
    expect(steps[remove]?.if).toBe('always()')
    expect(stepsOf('windows-2025').some((s) => runLines(s).some((l) => l.includes('subst.exe W:')))).toBe(false)
  })

  it('uploads nothing from the Windows jobs (G-4 (d)) and prints the walk log, the timing and the build logs when a step failed', () => {
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      expect(steps.filter((s) => s.uses !== undefined && !ACTIONS.some((a) => s.uses === a)), job).toEqual([])
      const print = steps.findIndex((s) => s.if === 'failure()')
      expect(print, `${job}: the print step comes after the walk`).toBeGreaterThan(lastWalk(steps))
      const lines = runLines(steps[print]).join('\n')
      for (const part of ["-Filter 'hr-walk-*-logs'", "'walk-log.txt', 'timing.tsv'", "'hr-walk-*\\copy\\.walk-build\\*.txt'"]) expect(lines, `${job}: ${part}`).toContain(part)
    }
  })

  it('bounds every run step, each walk part at its box time times the runner’s factor, and each job above its walk parts plus the setup', () => {
    const w = workflow()
    for (const job of Object.keys(JOBS) as JobId[]) {
      const steps = stepsOf(job)
      for (const s of steps.filter((x) => x.run !== undefined)) expect(typeof s['timeout-minutes'], `${job}: ${s.name ?? runLines(s)[0]}`).toBe('number')
      let walkMin = 0
      for (const s of steps.filter(isWalk)) {
        const { part, filter } = walkOf(s)
        const box = filter === null ? BOX_PART_MIN[String(part)]! : selected(String(part), filter).reduce((sum, r) => sum + BOX_ROW_MIN[r]!, 0)
        const bound = s['timeout-minutes'] as number
        expect(bound, `${job} part ${String(part)}: ${SLOWER[job]} x ${box} min`).toBeGreaterThanOrEqual(SLOWER[job] * box)
        walkMin += bound
      }
      const total = w.jobs[job]?.['timeout-minutes'] as number
      expect(total, `${job}: ${walkMin} + ${SETUP_MIN} min`).toBeGreaterThanOrEqual(walkMin + SETUP_MIN)
      expect(total, `${job}: a hosted job's limit`).toBeLessThanOrEqual(360)
    }
  })

  // Entry decision row 3: focus, UI Automation, the native file window, subst, icacls, the security program and the cmd
  // delay are measured on the first push, the same way on both jobs, before the walk; a fact never fails the job.
  it('measures the runner’s unknowns before the walk, by the same step on both jobs, one line a fact, never failing the job', () => {
    const facts = (Object.keys(JOBS) as JobId[]).map((job) => {
      const steps = stepsOf(job)
      const at = steps.findIndex((s) => runLines(s).some((l) => l.startsWith('function Fact(')))
      expect(at > 0 && at < firstWalk(steps), `${job}: the facts come before part 0`).toBe(true)
      expect(steps[at]?.['continue-on-error'], job).toBe(true)
      return steps[at]!
    })
    expect(facts[1]).toEqual(facts[0])
    const lines = runLines(facts[0]).join('\n')
    expect(lines).toContain('Write-Output "runner fact: ${label}: $value"')
    for (const fact of FACTS) expect(lines, fact).toContain(`Fact '${fact}' {`)
  })
})
