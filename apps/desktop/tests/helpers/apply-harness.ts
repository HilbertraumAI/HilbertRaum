// The harness that runs the update scripts' goldens (app-update wave P7, T7.10): `tests/fixtures/updates/journal-states/`
// against `apply.cmd` and `apply.sh`, `tests/fixtures/updates/start-file-cases/` against the three start files. The goldens
// are the oracle (C14): this module builds a case's drive, starts the script the way the record says it is started,
// produces the case's event, and holds the end against the case's `expect`, field by field, as the two `schema.md` files
// define them. It never decides an expected value: every expected line, path, artifact and variable comes from the case
// file, `drive.json`, or `today-lines.json`; what it computes itself is only what a schema hands to it (a dead process id,
// this computer's boot time, the drive root as the twin's shell spells it, the order the host lists a folder in).
//
// It imports nothing but Node's own modules, so it also runs as a plain Node module (Node 24 strips the types): the
// `sh` twin of `apply.sh` needs `uname -s` = Linux, which on a Windows box means WSL, where vitest does not run. The
// command line at the end runs one case there (`node apply-harness.ts run …`). The vitest side is
// `apply-harness-rows.ts`; the last-result.txt reader is the shared test files' (never imported here).
//
// How each twin is started (record 5.4, 5.5 "Arguments", 5.6 rule 1), always with production stdio: detached, stdin
// ignored, hidden, the script by `.\apply.cmd` / `./apply.sh` (never a bare name; `NoDefaultCurrentDirectoryInExePath=1`
// on every cmd spawn), the start file by its full path, as a double-click starts it:
// - the hand-off (`start: handoff`, `args`): `cmd.exe /d /c .\apply.cmd <pid>` detached (no console: cmd then reads and
//   writes in the ANSI code page, a single-byte one on a system set so; measured 1252 on the box), or
//   `<first of /bin/bash, /usr/bin/bash, /bin/sh> ./apply.sh <pid>` detached (a session of its own), with the
//   environment the hand-off gives (record 5.4 "Environment": its deny list, then the two Windows names added);
// - rule 1's resume (`start: rule1`): `cmd.exe /d /c .\apply.cmd resume` in a console of its own, hidden (as rule 1's
//   `start /min` gives it one: the OEM code page, measured 850), or `<sh> ./apply.sh resume` detached, with the start
//   file's environment, unfiltered;
// - a start file: cmd `cmd.exe /d /c ""<start file>" [/check] >"<out>" 2>&1"` in a console of its own, hidden (a
//   double-click's console, at the OEM code page; never a `call`, CF-17), its output captured by that redirection; bash
//   the file run by its own first line, `exec "<start file>" [--check] >"<out>" 2>&1` inside a bash that first puts the
//   harness's stub folder at the head of PATH (Git Bash's bash puts its /usr/bin ahead of an inherited PATH).
// Never a pipe from the harness's own console: from a console at code page 65001 a cmd child reads a lone non-ASCII byte
// as U+FFFD (T7.0b re-check N-2). Every run's code page is in its run log (`RunResult.log`).
//
// How printed output is compared (today-lines.json, "printing"): byte for byte. cmd's output is read as the bytes cmd
// wrote at its console's code page; every expected line is ASCII (table B.7 and today's templates), and a filled-in
// `{root}` is the root as cmd writes it at that code page: the harness asks cmd itself, once per root, by echoing the
// root's text from an environment variable in the same spawn form. So a root name the code page cannot hold (Cyrillic or
// CJK under a Western OEM code page) is compared as cmd's `?` for each such character: that is the one place where the
// code page, not the root, decides the expected bytes (the cmd twin's `check-*` scenarios under the `cyrillic` and `cjk`
// roots). bash's output is compared as bytes, the root as UTF-8 in the form the shell prints it.
//
// The stand-ins (drive.json `stands`): an artifact of the twin's system that must start is, on Windows, a hard link to a
// copy of this Node binary made once per tag (never a copied System32 tool: the ASR rule), started with the harness's
// `NODE_OPTIONS=--require <recorder>` (the harness's, never the script's: a real hand-off's deny list drops it), which
// writes the started path, argv, working folder and the two variables to a record file and exits; its identity is the
// copy's file id, which a move keeps and a copy does not, so "a move or a copy can be told afterwards". On a volume
// without hard links (exFAT: the box's stick) a stand-in is a copy of its tag's copy instead, and each tag's copy has a
// modification time of its own, which a move keeps on NTFS and exFAT alike: identity is then size and that time. Its
// limit: a copy keeps the time too, so only the tree checks tell a copy from a move there (a copy leaves its source
// behind, which the case's `absent` or `rest` names; T7.10 review M-4). On bash it is a small bash script with the same
// record and its tag in a comment. Every other stand-in is a few bytes with its tag.
//
// What started is read only once every process of the run has ended (T7.10 review M-1): POSIX, no live process whose
// environment carries the run's HRH_REC (Linux /proc/<pid>/environ, macOS `ps -E`); Windows, the script's tracked child
// process has exited, no live child of the script's number made before the script ended (nor, below one, a child made
// after its live parent) remains, and no stand-in image is in use: a PowerShell process watch, one per test file. A
// process is the run's by that proof, never by its number alone: Windows gives an ended process's number to new ones
// within seconds (T7.10 re-check N-1). Bounded by the row's wait; what still runs then is ended only when provably the
// run's (number and creation time, and for an image its executable, checked again at the kill; POSIX the HRH_REC mark
// read again) and named in the run log (m-7: a script that drops NODE_OPTIONS starts a bare node.exe that records
// nothing; the image check finds and ends it). Every kill of a tracked child goes through endChild: only while Node
// still holds it as running.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { tmpdir, uptime } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// ---------------------------------------------------------------------------------------------------------------------
// The goldens

const HERE = dirname(fileURLToPath(import.meta.url))
/** apps/desktop */
export const DESKTOP_DIR = resolve(HERE, '..', '..')
/** The repository root. */
export const REPO_DIR = resolve(DESKTOP_DIR, '..', '..')
export const FIXTURES_DIR = join(DESKTOP_DIR, 'tests', 'fixtures', 'updates')

export type SuiteName = 'journal-states' | 'start-file-cases'
/** A case's twin (schema.md "A case"). */
export type CaseTwin = 'cmd' | 'sh' | 'command' | 'sh-on-another-system'
/** A row file's script: `cmd` (apply.cmd, Start HilbertRaum.cmd) or `sh` (apply.sh, the two bash start files). */
export type ScriptTwin = 'cmd' | 'sh'
export type Os = 'win32' | 'darwin' | 'linux'

export interface Entry {
  text?: string
  lines?: string[]
  eol?: 'lf' | 'crlf' | 'own' | 'other'
  hex?: string
  empty?: boolean
  dir?: boolean
  script?: string
  cut?: 'first-half' | 'last-line'
  stand?: string
  staged?: string[]
  sizes?: Record<string, string>
  link?: string
}
export interface Before {
  base?: string | null
  set?: Record<string, Entry | null>
  sameAs?: string
}
export interface Hold {
  path: string
  share: 'read' | 'read+write'
  until: 'end' | 'delay'
}
export interface Fault {
  op: 'move' | 'copy' | 'write' | 'append' | 'delete' | 'create'
  from?: string
  to?: string
  path?: string
  in?: string
  note?: string
}
export interface BashPart {
  faults?: Fault[]
  pid?: 'app' | 'dead'
  app?: { comm: string; lives: 'end' | 'delay' | 'zombie' }
  live?: { note?: string }
}
export interface CaseEvent {
  start?: 'handoff' | 'rule1' | 'args'
  run?: 'start' | 'check'
  argv?: string[]
  cwd?: string
  shell?: string
  cmd?: { held?: Hold[] }
  bash?: BashPart
  held?: Hold[]
  attributes?: { path: string; readOnly: boolean }[]
  running?: { path: string; note?: string }[]
  faults?: Fault[]
  lockHolder?: boolean
  env?: Record<string, string>
  unsetEnv?: string[]
  exportedFunctions?: Record<string, string>
  endAfter?: string
  park?: { at: 'first-out-move' }
  unreadable?: { path: string; until: string }[]
  note?: string
}
export type LogEntry = string | { byTwin: Record<string, string>; nAtLeast?: number } | { anyOrder: string[] }
export type LastResultEntry = string | { line: string; readerValid: false; whyNot: string }
export type Printed = string | { today: string } | { pause: 'cmd' } | { verbatim: string }
export interface PathExpect {
  absent?: boolean
  is?: string
  x?: boolean
  lines?: string[]
  eol?: 'lf' | 'crlf' | 'own' | 'other'
  text?: string
  empty?: boolean
  dir?: boolean
  unchanged?: boolean
  bashOwner?: boolean
}
export interface After {
  paths?: Record<string, PathExpect>
  only?: Record<string, string[]>
  rest?: 'unchanged'
  mayExist?: string[]
  unstated?: string[]
}
export interface StartedOne {
  artifact?: string
  open?: string
  app?: string
  inPlace?: boolean
  picked?: boolean
  apply?: string[]
  cwd?: string
  env?: 'root'
}
export type Started = null | StartedOne | { byTwin: Record<string, StartedOne | null> }
export interface Expect {
  state?: string
  log?: LogEntry[]
  lastResult?: LastResultEntry[]
  started?: Started
  startedEnv?: { unset?: string[]; noEntryUnder?: Record<string, string>; kept?: Record<string, string[]> }
  exit?: number | { byTwin: Record<string, number> }
  budgetUsed?: number
  after?: After
  printed?: Printed[]
  pick?: { oneOf: string[]; byNameOrder: string }
}
export interface Case {
  id: string
  why: string
  twins: CaseTwin[]
  needs?: string[]
  before: Before
  event?: CaseEvent
  expect?: Expect
  sameAs?: string
  steps?: { event: CaseEvent; expect: Expect }[]
  tokenIs?: string
}
export interface RootName {
  id: string
  name: string
  twins: CaseTwin[]
  bashOnly?: boolean
}
export interface Suite {
  name: SuiteName
  dir: string
  drive: DriveJson
  cases: Map<string, Case>
  /** The case file each case is in (`states.json`, …). */
  fileOf: Map<string, string>
  roots: { names: RootName[]; scenarios: string[] }
}
interface StandSpec {
  kind: 'app' | 'app-folder' | 'file' | 'program' | 'apply-recorder'
  os?: string
  version?: string | null
}
interface DriveJson {
  twins: Record<string, { os: Os | null; script?: string; start?: string; check?: string; app?: string; apply?: string; eol?: string; time?: string }>
  names?: { artifact: Record<Os, string> }
  lines?: Record<string, string[]>
  startedEnv: Record<string, unknown>
  stands: Record<string, StandSpec>
  bases: Record<string, { extends?: string; entries: Record<string, Entry | null> }>
}

export interface TodayTemplate {
  from: string
  when?: string
  lines: string[]
}
export interface TodayLines {
  markers: Record<string, Partial<Record<'cmd' | 'sh' | 'command', TodayTemplate[]>>>
  afterListed: Partial<Record<'cmd' | 'sh' | 'command', TodayTemplate[]>>
}

const suites = new Map<SuiteName, Suite>()

/** The case files of a folder, read once. */
export function loadSuite(name: SuiteName): Suite {
  const known = suites.get(name)
  if (known) return known
  const dir = join(FIXTURES_DIR, name)
  const read = (file: string): Record<string, unknown> => JSON.parse(fs.readFileSync(join(dir, file), 'utf8')) as Record<string, unknown>
  const drive = read('drive.json') as unknown as DriveJson
  const cases = new Map<string, Case>()
  const fileOf = new Map<string, string>()
  let roots: Suite['roots'] = { names: [], scenarios: [] }
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'drive.json' && f !== 'today-lines.json').sort()) {
    const doc = read(file)
    for (const c of (doc.cases as Case[] | undefined) ?? []) {
      if (cases.has(c.id)) throw new Error(`${name}: case id ${c.id} twice`)
      cases.set(c.id, c)
      fileOf.set(c.id, file)
    }
    if (doc.roots) roots = doc.roots as Suite['roots']
  }
  const suite: Suite = { name, dir, drive, cases, fileOf, roots }
  suites.set(name, suite)
  return suite
}

let todayCache: TodayLines | null = null
/** start-file-cases/today-lines.json (T7.10's templates of today's printed lines, O-10). */
export function loadToday(): TodayLines {
  todayCache ??= JSON.parse(fs.readFileSync(join(FIXTURES_DIR, 'start-file-cases', 'today-lines.json'), 'utf8')) as TodayLines
  return todayCache
}

function caseOf(suite: Suite, id: string): Case {
  const c = suite.cases.get(id)
  if (!c) throw new Error(`${suite.name}: no case ${id}`)
  return c
}

/** The case's expected end: its own `expect`, or the `expect` its `sameAs` chain ends at. */
export function expectOf(suite: Suite, c: Case): Expect {
  const seen = new Set<string>()
  let at: Case = c
  while (!at.expect) {
    if (!at.sameAs || seen.has(at.id)) throw new Error(`${suite.name}: ${c.id} has no expect`)
    seen.add(at.id)
    at = caseOf(suite, at.sameAs)
  }
  return at.expect
}

/** The drive before: the case's own `before`, or the named case's (`before.sameAs`, start-file cases). */
export function beforeOf(suite: Suite, c: Case): Before {
  let b = c.before
  const seen = new Set<string>()
  while (b.sameAs) {
    if (seen.has(b.sameAs)) throw new Error(`${suite.name}: before.sameAs loop at ${c.id}`)
    seen.add(b.sameAs)
    b = caseOf(suite, b.sameAs).before
  }
  return b
}

/** The case's steps: one event and its end, or `steps`. */
export function stepsOf(suite: Suite, c: Case): { event: CaseEvent; expect: Expect }[] {
  if (c.steps) return c.steps
  if (!c.event) throw new Error(`${suite.name}: ${c.id} has no event`)
  return [{ event: c.event, expect: expectOf(suite, c) }]
}

// ---------------------------------------------------------------------------------------------------------------------
// The host

export interface Host {
  os: NodeJS.Platform
  /** A bash the harness can run (Git Bash on Windows, never WSL's launcher), or null. */
  bash: string | null
  /** `uname -s` under that bash. */
  uname: string | null
  binBash: boolean
  usrBinBash: boolean
  /** /bin/sh exists (POSIX): what a host without bash runs apply.sh and the harness's own helpers by (T7.10 review M-2). */
  sh: boolean
  /** /bin/sh is no bash (dash, as on Debian and Ubuntu). */
  shIsNotBash: boolean
  /** The temp folder's file system matches names without regard to case. */
  foldsCase: boolean
  /** A symbolic link can be made here. */
  symlinks: boolean
  /** Runs as root (a mode bit fails nothing then). */
  isRoot: boolean
  /** This computer's boot time in epoch seconds, as the twin's own wait reads it (bash: btime / kern.boottime). */
  boot: number
}

let hostCache: Host | null = null

function findBash(): string | null {
  if (process.platform !== 'win32') {
    for (const p of ['/bin/bash', '/usr/bin/bash']) if (isExec(p)) return p
    const r = spawnSync('sh', ['-c', 'command -v bash'], { encoding: 'utf8' })
    const p = (r.stdout ?? '').trim()
    return p.startsWith('/') ? p : null
  }
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files'
  for (const p of [join(pf, 'Git', 'bin', 'bash.exe'), join(pf, 'Git', 'usr', 'bin', 'bash.exe')]) if (fs.existsSync(p)) return p
  const pathKey = Object.keys(process.env).find((k) => /^path$/i.test(k)) ?? 'PATH'
  for (const d of (process.env[pathKey] ?? '').split(';')) {
    if (!d || /\\(system32|windowsapps)\\?$/i.test(d)) continue // WSL's bash.exe launcher is no Git Bash
    const p = join(d, 'bash.exe')
    if (fs.existsSync(p)) return p
  }
  return null
}

function isExec(p: string): boolean {
  try {
    const s = fs.statSync(p)
    return s.isFile() && (process.platform === 'win32' || (s.mode & 0o111) !== 0)
  } catch {
    return false
  }
}

function bootTime(): number {
  if (process.platform === 'linux') {
    const m = /^btime (\d+)$/m.exec(fs.readFileSync('/proc/stat', 'utf8'))
    if (m) return Number(m[1])
  }
  if (process.platform === 'darwin') {
    const r = spawnSync('sysctl', ['-n', 'kern.boottime'], { encoding: 'utf8' })
    const m = /sec = (\d+)/.exec(r.stdout ?? '')
    if (m) return Number(m[1])
  }
  // Windows (cmd reads no boot), and the fallback: release 1's own formula (record 5.3 `boot`).
  return Math.max(0, Math.round(Date.now() / 1000 - uptime()))
}

export function host(): Host {
  if (hostCache) return hostCache
  const bash = findBash()
  const uname = bash ? (spawnSync(bash, ['-c', 'uname -s'], { encoding: 'utf8', windowsHide: true }).stdout ?? '').trim() || null : null
  const probe = fs.mkdtempSync(join(tmpdir(), 'hilbertraum-apply-host-'))
  let foldsCase = false
  let symlinks = false
  try {
    fs.writeFileSync(join(probe, 'case'), '')
    foldsCase = fs.existsSync(join(probe, 'CASE'))
    try {
      fs.symlinkSync('case', join(probe, 'link'))
      symlinks = true
    } catch {
      symlinks = false
    }
  } finally {
    fs.rmSync(probe, { recursive: true, force: true })
  }
  let shIsNotBash = false
  if (process.platform !== 'win32' && fs.existsSync('/bin/sh')) {
    const r = spawnSync('/bin/sh', ['-c', 'echo "${BASH_VERSION:-}"'], { encoding: 'utf8' })
    shIsNotBash = (r.stdout ?? '').trim() === ''
  }
  hostCache = {
    os: process.platform,
    bash,
    uname,
    binBash: process.platform !== 'win32' && isExec('/bin/bash'),
    usrBinBash: process.platform !== 'win32' && isExec('/usr/bin/bash'),
    sh: process.platform !== 'win32' && isExec('/bin/sh'),
    shIsNotBash,
    foldsCase,
    symlinks,
    isRoot: typeof process.getuid === 'function' && process.getuid() === 0,
    boot: bootTime()
  }
  return hostCache
}

// ---------------------------------------------------------------------------------------------------------------------
// Rows: what a row file lists, and what this host can run

export interface Row {
  suite: SuiteName
  caseId: string
  file: string
  twin: CaseTwin
  root: RootName | null
  /** The row's title: case id, twin, root, and the box-only reason when it has one. */
  title: string
  /** Why this host cannot run the row (null: it can). */
  skip: string | null
  /** Why only the box runs the row (null: CI runs it); such a row runs only under HILBERTRAUM_APPLY_BOX=1. */
  box: string | null
}

/** The box variable: rows that need the box (slow waits, a host without bash, the full product of the roots) run under it. */
export const BOX_VARIABLE = 'HILBERTRAUM_APPLY_BOX'
/** Under the box variable, a folder to make the drive roots in (an exFAT stick's `F:\HR-P7\<task>`); default the temp folder. */
export const ROOT_DIR_VARIABLE = 'HILBERTRAUM_APPLY_ROOT_DIR'

const twinsOf = (suite: SuiteName, script: ScriptTwin): CaseTwin[] =>
  script === 'cmd' ? ['cmd'] : suite === 'journal-states' ? ['sh', 'command', 'sh-on-another-system'] : ['sh', 'command']

export const TWIN_OS: Record<'cmd' | 'sh' | 'command', Os> = { cmd: 'win32', sh: 'linux', command: 'darwin' }

/**
 * Why `host` cannot run `twin` of `suite` (null: it can). The `sh` start-file twins may run under Git Bash (SH_LEG). A
 * case whose need is `no-bash` runs on a host without bash, by /bin/sh (T7.10 review M-2).
 */
export function twinSkip(suite: SuiteName, twin: CaseTwin, h: Host = host(), noBash = false): string | null {
  if (twin === 'cmd') return h.os === 'win32' ? null : 'the cmd twin runs on Windows only'
  if (twin === 'sh-on-another-system') {
    return h.os === 'win32' && h.bash && /^(MINGW|MSYS|CYGWIN)/.test(h.uname ?? '') ? null : 'needs a bash whose uname -s is neither Darwin nor Linux (Git Bash on Windows)'
  }
  if (noBash) {
    if (!h.bash && !h.sh) return 'no /bin/sh on this host (needs no-bash: the script is started by /bin/sh)'
  } else if (!h.bash) return 'no bash on this host'
  if (suite === 'journal-states') {
    // schema.md "Where a twin runs": apply.sh's preamble stops under MINGW…, so the sh twin is Linux's, command macOS's.
    if (twin === 'sh') return h.os === 'linux' ? null : 'the sh twin of apply.sh runs on Linux only (Git Bash prints MINGW…, and the preamble ends the script)'
    return h.os === 'darwin' ? null : 'the command twin of apply.sh runs on macOS only'
  }
  if (h.os === 'win32' && !process.env.HILBERTRAUM_SCRIPT_SH_LEG) return 'the bash start files run on Windows only under Git Bash with HILBERTRAUM_SCRIPT_SH_LEG=1'
  return null
}

function usesLink(before: Before, suite: Suite): boolean {
  const hasLink = (entries: Record<string, Entry | null>): boolean => Object.values(entries).some((e) => e !== null && e.link !== undefined)
  return hasLink(before.set ?? {}) || basesOf(suite, before.base ?? null).some((base) => hasLink(base.entries))
}

function basesOf(suite: Suite, base: string | null): { extends?: string; entries: Record<string, Entry | null> }[] {
  const out: { extends?: string; entries: Record<string, Entry | null> }[] = []
  let at = base
  while (at) {
    const b = suite.drive.bases[at]
    if (!b) throw new Error(`${suite.name}: no base ${at}`)
    out.unshift(b)
    at = b.extends ?? null
  }
  return out
}

/** A bash row whose fault is a file mode (write, append, create, unreadable): root ignores modes, so it cannot run as root. */
const modeFaults = (ev: CaseEvent, twin: CaseTwin): boolean =>
  twin !== 'cmd' && ([...(ev.faults ?? []), ...(ev.bash?.faults ?? [])].some((f) => f.op === 'write' || f.op === 'append' || f.op === 'create') || (ev.unreadable ?? []).length > 0)

/** The host and box conditions of one case and twin. */
function conditions(suite: Suite, c: Case, twin: CaseTwin, h: Host): { skip: string | null; box: string | null } {
  let skip = twinSkip(suite.name, twin, h, (c.needs ?? []).includes('no-bash'))
  const box: string[] = []
  for (const need of c.needs ?? []) {
    if (need === 'slow') box.push('waits longer than a CI row may (needs slow)')
    else if (need === 'no-bash') {
      box.push('needs a host with no bash')
      skip ??= h.binBash || h.usrBinBash || h.bash ? 'this host has bash (needs no-bash)' : null
    } else if (need === 'bash-only-on-path') {
      box.push('needs bash only on PATH')
      skip ??= h.binBash || h.usrBinBash ? 'this host has /bin/bash or /usr/bin/bash (needs bash-only-on-path)' : null
    } else if (need === 'sh-is-not-bash') skip ??= h.shIsNotBash ? null : "this host's /bin/sh is bash (needs sh-is-not-bash)"
    else if (need === 'fs-case-exact') skip ??= h.foldsCase ? 'the temp folder folds case (needs fs-case-exact)' : null
    else if (need === 'fs-folds-case') skip ??= h.foldsCase ? null : 'the temp folder does not fold case (needs fs-folds-case)'
    else throw new Error(`${c.id}: unknown need ${need}`)
  }
  if (usesLink(beforeOf(suite, c), suite) && !h.symlinks) skip ??= 'this host cannot make a symbolic link'
  // A name the host's file system cannot hold (Windows: " * ? < > | : in a name): skipped and counted, as for a root.
  if (h.os === 'win32') {
    const os: Os = twin === 'sh-on-another-system' ? 'linux' : TWIN_OS[twin]
    const names: Names = { twin: twin === 'sh-on-another-system' ? 'sh' : twin, os, script: 'script' }
    const before = beforeOf(suite, c)
    const paths = [...basesOf(suite, before.base ?? null).flatMap((b) => Object.keys(b.entries)), ...Object.keys(before.set ?? {})].map((p) => fillPath(suite.name, p, names))
    const bad = paths.find((p) => p.split('/').some((seg) => /["*?<>|:]/.test(seg)))
    if (bad) skip ??= `the host file system cannot hold the name ${JSON.stringify(bad)}`
  }
  for (const s of stepsOf(suite, c)) if (h.isRoot && modeFaults(s.event, twin)) skip ??= 'root ignores the file modes a fault sets'
  return { skip, box: box.length > 0 ? box.join('; ') : null }
}

/** The rows of one row file: every case of `files` (case files of the suite) for each twin of `script`. */
export function rowsFor(suite: SuiteName, script: ScriptTwin, files: string[], h: Host = host()): Row[] {
  const s = loadSuite(suite)
  const rows: Row[] = []
  for (const twin of twinsOf(suite, script)) {
    for (const [id, c] of s.cases) {
      if (!files.includes(s.fileOf.get(id) ?? '') || !c.twins.includes(twin)) continue
      const { skip, box } = conditions(s, c, twin, h)
      rows.push({ suite, caseId: id, file: s.fileOf.get(id) ?? '', twin, root: null, title: `${id} [${twin}]${box ? ` (box only: ${box})` : ''}`, skip, box })
    }
  }
  return rows
}

/**
 * The hostile-root rows: every root of the suite's `roots` by every scenario, for each twin of `script` the root names.
 * CI takes a fixed subset in which every root stands once and every scenario at least once: root i (in file order, per
 * twin) with scenario i mod (number of scenarios). The rest of the product is box-only.
 */
export function rootRowsFor(suite: SuiteName, script: ScriptTwin, h: Host = host()): Row[] {
  const s = loadSuite(suite)
  const rows: Row[] = []
  for (const twin of twinsOf(suite, script)) {
    const names = s.roots.names.filter((n) => n.twins.includes(twin))
    names.forEach((root, i) => {
      s.roots.scenarios.forEach((scenario, j) => {
        const c = caseOf(s, scenario)
        if (!c.twins.includes(twin)) return
        const cond = conditions(s, c, twin, h)
        const ci = j === i % s.roots.scenarios.length
        const box = [cond.box, ci ? null : 'the full product of roots and scenarios'].filter((b) => b !== null).join('; ') || null
        let skip = cond.skip
        if (!skip && !nameFits(root.name)) skip = 'the host file system cannot hold this name'
        rows.push({ suite, caseId: scenario, file: 'roots', twin, root, title: `${scenario} [${twin}] root=${root.id}${box ? ` (box only: ${box})` : ''}`, skip, box })
      })
    })
  }
  return rows
}

function nameFits(name: string): boolean {
  if (process.platform === 'win32' && /["*?<>|\\/:]/.test(name)) return false
  const dir = fs.mkdtempSync(join(tmpdir(), 'hilbertraum-apply-name-'))
  try {
    fs.mkdirSync(join(dir, name))
    return fs.existsSync(join(dir, name))
  } catch {
    return false
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const KNOWN_WORDS = new Set(['script', 'start', 'apply', 'other.apply', 'os', 'other.os', 'pid', 'pid.dead', 'pid.pad11', 'host.os', 'host.boot', 'host.boot+3600', 'host.boot.pad13', 'live.pid', 'live.lstart', 'host.path', 'appdir', 'wait', 'wait0'])
const KNOWN_FNS = new Set(['artifact', 'app', 'app.lower', 'other.app'])
const ENTRY_KEYS = ['text', 'lines', 'hex', 'empty', 'dir', 'script', 'stand', 'staged', 'link'] as const

/**
 * The keys the harness reads, by where they stand in a case of either folder (T7.10 review m-1): a key outside its
 * place's list would change nothing in silence, so lintCase names it; and the shared test files hold these lists equal
 * to the keys the goldens use, place by place. Maps whose keys are data (env, exportedFunctions, sizes, only, paths,
 * byTwin's twins, noEntryUnder, kept) are not places; their values are, where they are objects.
 */
export const KEYS_BY_PLACE: Record<string, readonly string[]> = {
  case: ['id', 'why', 'twins', 'needs', 'before', 'event', 'expect', 'sameAs', 'steps', 'tokenIs'],
  before: ['base', 'set', 'sameAs'],
  entry: ['text', 'lines', 'eol', 'hex', 'empty', 'dir', 'script', 'cut', 'stand', 'staged', 'sizes', 'link'],
  step: ['event', 'expect'],
  event: ['start', 'run', 'argv', 'cwd', 'shell', 'cmd', 'bash', 'held', 'attributes', 'running', 'faults', 'lockHolder', 'env', 'unsetEnv', 'exportedFunctions', 'endAfter', 'park', 'unreadable', 'note'],
  'event.cmd': ['held'],
  'event.bash': ['faults', 'pid', 'app', 'live'],
  'event.bash.app': ['comm', 'lives'],
  'event.bash.live': ['note'],
  held: ['path', 'share', 'until'],
  fault: ['op', 'from', 'to', 'path', 'in', 'note'],
  attribute: ['path', 'readOnly'],
  running: ['path', 'note'],
  park: ['at'],
  unreadable: ['path', 'until'],
  expect: ['state', 'log', 'lastResult', 'started', 'startedEnv', 'exit', 'budgetUsed', 'after', 'printed', 'pick'],
  'log{}': ['byTwin', 'nAtLeast', 'anyOrder'],
  'lastResult{}': ['line', 'readerValid', 'whyNot'],
  'printed{}': ['today', 'pause', 'verbatim'],
  started: ['byTwin', 'artifact', 'open', 'app', 'inPlace', 'picked', 'apply', 'cwd', 'env'],
  startedEnv: ['unset', 'noEntryUnder', 'kept'],
  'exit{}': ['byTwin'],
  after: ['paths', 'only', 'rest', 'mayExist', 'unstated'],
  pathExpect: ['absent', 'is', 'x', 'lines', 'eol', 'empty', 'dir', 'unchanged', 'bashOwner'],
  pick: ['oneOf', 'byNameOrder']
}

/** Calls `visit` with every key of a case and the place it stands in (KEYS_BY_PLACE's places), bases' entries included. */
export function keysOfCase(suite: Suite, c: Case, visit: (place: string, key: string) => void): void {
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  const at = (place: string, v: unknown): Record<string, unknown> | null => {
    if (!isObj(v)) return null
    for (const k of Object.keys(v)) visit(place, k)
    return v
  }
  const each = (place: string, v: unknown): void => {
    if (Array.isArray(v)) for (const x of v) at(place, x)
  }
  const entries = (m: unknown): void => {
    if (isObj(m)) for (const e of Object.values(m)) at('entry', e)
  }
  const event = (v: unknown): void => {
    const e = at('event', v)
    if (!e) return
    const cmd = at('event.cmd', e.cmd)
    if (cmd) each('held', cmd.held)
    const bash = at('event.bash', e.bash)
    if (bash) {
      each('fault', bash.faults)
      at('event.bash.app', bash.app)
      at('event.bash.live', bash.live)
    }
    each('held', e.held)
    each('attribute', e.attributes)
    each('running', e.running)
    each('fault', e.faults)
    at('park', e.park)
    each('unreadable', e.unreadable)
  }
  const started = (v: unknown): void => {
    const s = at('started', v)
    if (s && isObj(s.byTwin)) for (const one of Object.values(s.byTwin)) at('started', one)
  }
  const expectAt = (v: unknown): void => {
    const x = at('expect', v)
    if (!x) return
    each('log{}', x.log)
    each('lastResult{}', x.lastResult)
    each('printed{}', x.printed)
    started(x.started)
    at('startedEnv', x.startedEnv)
    at('exit{}', x.exit)
    const after = at('after', x.after)
    if (after && isObj(after.paths)) for (const p of Object.values(after.paths)) at('pathExpect', p)
    at('pick', x.pick)
  }
  at('case', c)
  const before = at('before', c.before)
  if (before) entries(before.set)
  if (typeof c.before.base === 'string') for (const b of basesOf(suite, c.before.base)) entries(b.entries)
  event(c.event)
  expectAt(c.expect)
  for (const s of c.steps ?? []) {
    at('step', s)
    event(s.event)
    expectAt(s.expect)
  }
}

/**
 * What the harness could not read in one case for one twin, without running anything: every field the schema defines is
 * one it knows (twins, needs, bases, entry kinds, stand-ins, placeholders, `byTwin` keys, `today` markers). A case the
 * harness cannot read is a problem here, before any script runs against it.
 */
export function lintCase(suite: Suite, c: Case, twin: CaseTwin): string[] {
  const problems: string[] = []
  const say = (m: string): void => {
    problems.push(`${c.id} [${twin}]: ${m}`)
  }
  if (!c.twins.includes(twin)) say('not a twin of the case')
  if (!(twin in suite.drive.twins)) say('a twin drive.json does not name')
  let steps: { event: CaseEvent; expect: Expect }[] = []
  let before: Before = c.before
  try {
    steps = stepsOf(suite, c)
    before = beforeOf(suite, c)
    basesOf(suite, before.base ?? null)
  } catch (e) {
    say((e as Error).message)
    return problems
  }
  const known = { needs: ['slow', 'no-bash', 'sh-is-not-bash', 'bash-only-on-path', 'fs-folds-case', 'fs-case-exact'] }
  for (const n of c.needs ?? []) if (!known.needs.includes(n)) say(`unknown need ${n}`)
  const unknownKeys = new Set<string>()
  keysOfCase(suite, c, (place, key) => {
    if (!(KEYS_BY_PLACE[place] ?? []).includes(key)) unknownKeys.add(`unknown key ${key} in ${place}`)
  })
  for (const u of unknownKeys) say(u)
  const entries = [...basesOf(suite, before.base ?? null).flatMap((b) => Object.values(b.entries)), ...Object.values(before.set ?? {})]
  for (const e of entries) {
    if (e === null) continue
    const kinds = ENTRY_KEYS.filter((k) => e[k] !== undefined && e[k] !== false)
    if (kinds.length !== 1) say(`an entry of ${kinds.length} kinds: ${JSON.stringify(e)}`)
    if (e.stand && !suite.drive.stands[e.stand]) say(`no stand-in ${e.stand}`)
  }
  // Placeholders, outside the prose fields.
  const scanned = JSON.stringify({ before, steps, needs: c.needs }, (k, v: unknown) => (k === 'why' || k === 'note' || k === 'whyNot' ? undefined : v))
  for (const m of scanned.matchAll(/\{([a-z][a-z0-9.+]*)(?::[^}]*)?\}/g)) {
    const word = m[1]
    const isFn = m[0].includes(':')
    if (isFn ? !KNOWN_FNS.has(word) : !KNOWN_WORDS.has(word)) say(`unknown placeholder ${m[0]}`)
  }
  const key = twin === 'sh-on-another-system' ? 'sh' : twin
  const today = suite.name === 'start-file-cases' ? loadToday() : null
  for (const s of steps) {
    const x = s.expect
    for (const p of Object.values(x.after?.paths ?? {})) if (p.is && !suite.drive.stands[p.is]) say(`after names no stand-in ${p.is}`)
    for (const l of x.log ?? []) {
      if (typeof l === 'object' && 'byTwin' in l && l.byTwin[key] === undefined && !(key !== 'cmd' && l.byTwin.bash !== undefined)) say(`a log byTwin without ${key}`)
    }
    if (x.started && typeof x.started === 'object' && 'byTwin' in x.started && !(key in x.started.byTwin)) say(`started byTwin without ${key}`)
    for (const p of x.printed ?? []) {
      if (typeof p === 'object' && 'today' in p && !today?.markers[p.today]?.[key as 'cmd' | 'sh' | 'command']) say(`today-lines.json has no ${p.today} for ${key}`)
    }
  }
  return problems
}

// ---------------------------------------------------------------------------------------------------------------------
// Placeholders

const OTHER_OS: Record<Os, Os> = { win32: 'darwin', darwin: 'win32', linux: 'win32' }

interface Names {
  twin: CaseTwin
  os: Os
  /** The twin's script or start file name. */
  script: string
}

/** A path of a case with its path placeholders filled (schema.md "Placeholders", both folders). */
export function fillPath(suite: SuiteName, p: string, n: Names): string {
  const s = loadSuite(suite)
  return p.replace(/\{(script|start|apply|other\.apply|os|other\.os)\}|\{(artifact|app|app\.lower|other\.app):([^}]*)\}/g, (_m, word: string | undefined, fn: string | undefined, v: string | undefined) => {
    if (word === 'script' || word === 'start') return n.script
    if (word === 'apply') return n.twin === 'cmd' ? 'apply.cmd' : 'apply.sh'
    if (word === 'other.apply') return n.twin === 'cmd' ? 'apply.sh' : 'apply.cmd'
    if (word === 'os') return n.os
    if (word === 'other.os') return OTHER_OS[n.os]
    const version = v ?? ''
    if (fn === 'artifact') return (s.drive.names?.artifact[n.os] ?? '').replace('<v>', version)
    const own = s.drive.twins[n.twin]?.app ?? ''
    if (fn === 'app') return own.replace('<v>', version)
    if (fn === 'app.lower') return own.replace('<v>', version).toLowerCase()
    // other.app: the AppImage name for cmd and command, the portable-exe name for sh.
    const other = n.twin === 'sh' ? s.drive.twins.cmd.app ?? '' : s.drive.twins.sh.app ?? ''
    return other.replace('<v>', version)
  })
}

/** The values a text placeholder takes in one run (schema.md "Placeholders"). */
export interface TextValues {
  pid: string
  deadPid: string
  hostOs: string
  otherOs: string
  boot: number
  livePid?: string
  liveLstart?: string
  hostPath?: string
  appdir?: string
}

export function fillText(t: string, v: TextValues): string {
  return t.replace(/\{(pid|pid\.dead|pid\.pad11|host\.os|other\.os|host\.boot|host\.boot\+3600|host\.boot\.pad13|live\.pid|live\.lstart|host\.path|appdir|os)\}/g, (m, k: string) => {
    switch (k) {
      case 'pid':
        return v.pid
      case 'pid.dead':
        return v.deadPid
      case 'pid.pad11':
        return v.pid.padStart(11, '0')
      case 'host.os':
      case 'os':
        return v.hostOs
      case 'other.os':
        return v.otherOs
      case 'host.boot':
        return String(v.boot)
      case 'host.boot+3600':
        return String(v.boot + 3600)
      case 'host.boot.pad13':
        return String(v.boot).padStart(13, '0')
      case 'live.pid':
        if (v.livePid === undefined) throw new Error('{live.pid} without a live process')
        return v.livePid
      case 'live.lstart':
        if (v.liveLstart === undefined) throw new Error('{live.lstart} without a live process')
        return v.liveLstart
      case 'host.path':
        if (v.hostPath === undefined) throw new Error('{host.path} unset')
        return v.hostPath
      case 'appdir':
        if (v.appdir === undefined) throw new Error('{appdir} unset')
        return v.appdir
      default:
        return m
    }
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Processes: spawn, wait, tree kill, the holder

export interface Spawned {
  child: ChildProcess
  pid: number
  exited: Promise<number | null>
  /** Exit code once exited, else undefined. */
  code: number | null | undefined
  /** Epoch ms of its exit as Node saw it, else undefined. */
  endedAt?: number
  what: string
}

function track(child: ChildProcess, what: string): Spawned {
  const s: Spawned = {
    child,
    pid: child.pid ?? -1,
    what,
    code: undefined,
    exited: new Promise((res) => {
      child.on('error', () => {
        s.endedAt ??= Date.now()
        s.code = null
        res(null)
      })
      child.on('exit', (code) => {
        s.endedAt ??= Date.now()
        s.code = code
        res(code)
      })
    })
  }
  return s
}

/**
 * Kills a tracked child and the processes under it, only while Node still holds it as running: until its exit event
 * Node keeps the process's handle open, so its number cannot belong to another process (T7.10 re-check N-1). An ended
 * child is never killed by its number.
 */
export function endChild(s: Spawned): void {
  if (s.code === undefined) treeKill(s.pid)
}

/** Kills a child and every process under it (Windows `taskkill /T /F`; POSIX the process group, then the process). */
export function treeKill(pid: number): void {
  if (pid <= 0) return
  if (process.platform === 'win32') {
    spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true })
    return
  }
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, 'SIGKILL')
    } catch {
      // gone already
    }
  }
}

const realSetTimeout = globalThis.setTimeout
const realClearTimeout = globalThis.clearTimeout
const nap = (ms: number): Promise<void> => new Promise((r) => realSetTimeout(r, ms))

/** Polls `cond` every few ms until it holds or `ms` has passed (real time); answers whether it held. Never a fixed sleep. */
export async function pollUntil(cond: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  for (;;) {
    if (cond()) return true
    if (Date.now() > end) return false
    await nap(15)
  }
}

/** `pollUntil` for a condition read through an awaited call. */
export async function pollUntilAsync(cond: () => Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  for (;;) {
    if (await cond()) return true
    if (Date.now() > end) return false
    await nap(25)
  }
}

/** The exit code, or 'timeout' after `ms` (the child is then tree-killed). */
async function waitExit(s: Spawned, ms: number): Promise<number | null | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const t = new Promise<'timeout'>((res) => {
    timer = realSetTimeout(() => res('timeout'), ms)
  })
  const r = await Promise.race([s.exited, t])
  if (timer) realClearTimeout(timer)
  if (r === 'timeout') {
    endChild(s)
    let t2: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      s.exited,
      new Promise<void>((res) => {
        t2 = realSetTimeout(res, 5_000)
      })
    ])
    if (t2) realClearTimeout(t2)
  }
  return r
}

const HOLDER_PS1 = [
  '# T7.10 holder: opens the files of a spec with the sharing it names, prints HELD, holds them until stdin ends.',
  'param([string]$SpecFile)',
  "$ErrorActionPreference = 'Stop'",
  '# Windows PowerShell 5.1 hands a JSON array on as one object: assigned whole, foreach then walks its elements.',
  '$specs = Get-Content -LiteralPath $SpecFile -Encoding UTF8 -Raw | ConvertFrom-Json',
  '$held = @()',
  'foreach ($s in $specs) { $held += [System.IO.File]::Open($s.path, $s.mode, $s.access, $s.share) }',
  "[Console]::Out.WriteLine('HELD')",
  '[Console]::Out.Flush()',
  '$null = [Console]::In.ReadLine()',
  'foreach ($h in $held) { $h.Dispose() }',
  ''
].join('\r\n')

const PROCWATCH_PS1 = [
  '# T7.10 process watch, one per test file (apply-harness.ts keeps it at module level): answers each line of stdin with',
  "# one line of stdout tagged with that line's id. A process is named by its number AND its creation time (a FILETIME,",
  '# UTC, to the microsecond WMI gives): a number alone can be another process later (T7.10 re-check N-1). It ends a',
  '# process only on KILL, and only when both still match.',
  '#   <id> TREE <pid> <since> <end>: the run whose script had the number <pid>, started at <since> and ended at <end>',
  '#     (0: it still runs): every live process whose parent is <pid> and that was made at or after <since> and at or',
  '#     before <end>; below each such process, every live process whose parent it is and that was made at or after it',
  "#     (a live process's number is its own). A process whose creation time is unknown is never listed.",
  '#   <id> EXE <base64 of the UTF-8 path>: the live processes running that executable.',
  '#   <id> KILL <base64 path, or -> <pid>@<ct> ...: opens each listed process by its number and holds that handle first',
  '#     (`$proc.Handle`: Windows gives no other process that number while a handle to it is open, so the number cannot',
  '#     change hands meanwhile; a Process object alone holds none, T7.10 re-check 2 N-5), then ends it only if its start',
  '#     time is <ct> and, given a path, it runs that executable.',
  '# Answer: "PIDS <id> <pid>@<ct>,..." (for KILL, the ones it ended); "ERR <id> <message>" when a query fails.',
  "$ErrorActionPreference = 'Stop'",
  'function Get-Ct($d) { if ($null -eq $d) { return $null }; return [long]$d.ToUniversalTime().ToFileTimeUtc() }',
  'while ($true) {',
  '  $line = [Console]::In.ReadLine()',
  '  if ($null -eq $line) { break }',
  "  $parts = $line.Split(' ')",
  '  $id = $parts[0]',
  '  try {',
  '    $found = New-Object System.Collections.ArrayList',
  "    if ($parts[1] -eq 'KILL') {",
  "      $path = if ($parts[2] -eq '-') { $null } else { [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[2])) }",
  '      $wants = if ($parts.Length -gt 3) { $parts[3..($parts.Length - 1)] } else { @() }',
  '      foreach ($want in $wants) {',
  "        $pair = $want.Split('@')",
  '        $procId = [int]$pair[0]',
  '        $ct = [long]$pair[1]',
  '        $proc = $null',
  '        try { $proc = [System.Diagnostics.Process]::GetProcessById($procId) } catch { continue }',
  '        try {',
  '          $null = $proc.Handle',
  '          $start = [long]$proc.StartTime.ToUniversalTime().ToFileTimeUtc()',
  '          $same = [Math]::Abs($start - $ct) -lt 10',
  '          if ($same -and $null -ne $path) { $same = [string]::Equals($proc.MainModule.FileName, $path, [StringComparison]::OrdinalIgnoreCase) }',
  '          if ($same) { $proc.Kill(); [void]$found.Add("$procId@$ct") }',
  '        } catch { } finally { $proc.Dispose() }',
  '      }',
  '    } else {',
  '      $all = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId, ParentProcessId, CreationDate, ExecutablePath)',
  "      if ($parts[1] -eq 'TREE') {",
  '        $root = [int]$parts[2]',
  '        $since = [long]$parts[3]',
  '        $end = [long]$parts[4]',
  '        $byParent = @{}',
  '        foreach ($p in $all) {',
  '          $ct = Get-Ct $p.CreationDate',
  '          if ($null -eq $ct) { continue }',
  '          $key = [int]$p.ParentProcessId',
  '          if (-not $byParent.ContainsKey($key)) { $byParent[$key] = New-Object System.Collections.ArrayList }',
  '          [void]$byParent[$key].Add([pscustomobject]@{ Id = [int]$p.ProcessId; Ct = $ct })',
  '        }',
  '        $seen = @{}',
  '        $queue = New-Object System.Collections.Queue',
  '        if ($byParent.ContainsKey($root)) {',
  '          foreach ($c in $byParent[$root]) {',
  '            if ($c.Id -ne $root -and $c.Ct -ge $since -and ($end -eq 0 -or $c.Ct -le $end)) { $seen[$c.Id] = $true; [void]$found.Add("$($c.Id)@$($c.Ct)"); $queue.Enqueue($c) }',
  '          }',
  '        }',
  '        while ($queue.Count -gt 0) {',
  '          $q = $queue.Dequeue()',
  '          if ($byParent.ContainsKey($q.Id)) {',
  '            foreach ($c in $byParent[$q.Id]) {',
  '              if (-not $seen.ContainsKey($c.Id) -and $c.Ct -ge $q.Ct) { $seen[$c.Id] = $true; [void]$found.Add("$($c.Id)@$($c.Ct)"); $queue.Enqueue($c) }',
  '            }',
  '          }',
  '        }',
  "      } elseif ($parts[1] -eq 'EXE') {",
  '        $path = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[2]))',
  '        foreach ($p in $all) {',
  '          $ct = Get-Ct $p.CreationDate',
  '          if ($null -ne $ct -and $p.ExecutablePath -and [string]::Equals($p.ExecutablePath, $path, [StringComparison]::OrdinalIgnoreCase)) { [void]$found.Add("$([int]$p.ProcessId)@$ct") }',
  '        }',
  "      } else { throw ('unknown query ' + $parts[1]) }",
  '    }',
  "    [Console]::Out.WriteLine('PIDS ' + $id + ' ' + ($found -join ','))",
  '  } catch {',
  "    [Console]::Out.WriteLine('ERR ' + $id + ' ' + ($_.Exception.Message -replace '[\\r\\n]+', ' '))",
  '  }',
  '  [Console]::Out.Flush()',
  '}',
  ''
].join('\r\n')

/** A live process by its identity: its number and its creation time (a FILETIME, UTC; WMI gives it to the microsecond). */
export interface Proc {
  pid: number
  created: bigint
}

/** A FILETIME (UTC, 100 ns since 1601) of a time in epoch milliseconds. */
const fileTime = (ms: number): bigint => (BigInt(Math.floor(ms)) + 11_644_473_600_000n) * 10_000n

interface Watch {
  s: Spawned
  dir: string
  out: string
  waiting: Map<number, (line: string) => void>
  next: number
}

/**
 * The process watch (Windows): one PowerShell process per test file, shared by every Harness in it (T7.10 re-check N-4:
 * a watch per proof doubled the shared files' time), started on first use, started again if it has died, ended by
 * endProcessWatch() (each shared file's and row file's afterAll, the command line's end) or when its stdin closes.
 */
let processWatch: Watch | null = null

function startWatch(): Watch {
  const dir = fs.mkdtempSync(join(tmpdir(), 'hilbertraum-apply-watch-'))
  fs.writeFileSync(join(dir, 'procwatch.ps1'), PROCWATCH_PS1)
  const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const s = track(spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(dir, 'procwatch.ps1')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }), 'process watch')
  const w: Watch = { s, dir, out: '', waiting: new Map(), next: 1 }
  s.child.stdin?.on('error', () => undefined)
  s.child.stdout?.setEncoding('utf8').on('data', (d: string) => {
    w.out += d
    for (let nl = w.out.indexOf('\n'); nl >= 0; nl = w.out.indexOf('\n')) {
      const got = w.out.slice(0, nl).trim()
      w.out = w.out.slice(nl + 1)
      // Each answer goes to the query of its own id; one whose query timed out is dropped, never handed to the next.
      const m = /^(?:PIDS|ERR) (\d+)/.exec(got)
      if (!m) continue
      const done = w.waiting.get(Number(m[1]))
      w.waiting.delete(Number(m[1]))
      done?.(got)
    }
  })
  // Never what keeps a process alive: a watch nobody ended ends with its stdin when its process does.
  s.child.unref()
  for (const st of [s.child.stdin, s.child.stdout]) (st as unknown as { unref?: () => void } | null)?.unref?.()
  return w
}

async function watchQuery(cmd: string, waitMs: number): Promise<Proc[]> {
  if (process.platform !== 'win32') throw new Error('the process watch is Windows only')
  if (!processWatch || processWatch.s.code !== undefined) {
    if (processWatch) fs.rmSync(processWatch.dir, { recursive: true, force: true })
    processWatch = startWatch()
  }
  const w = processWatch
  const id = w.next++
  let timer: ReturnType<typeof setTimeout> | undefined
  const answer = new Promise<string>((res) => w.waiting.set(id, res))
  w.s.child.stdin?.write(`${id} ${cmd}\n`)
  const got = await Promise.race([
    answer,
    new Promise<null>((res) => {
      timer = realSetTimeout(() => res(null), waitMs)
    }),
    w.s.exited.then(() => null)
  ])
  if (timer) realClearTimeout(timer)
  w.waiting.delete(id)
  if (got === null) throw new Error(`the process watch gave no answer to ${cmd.split(' ')[0]} within ${waitMs} ms${w.s.code !== undefined ? ' (it had ended; the next query starts it again)' : ''}`)
  if (got.startsWith('ERR')) throw new Error(`the process watch: ${got}`)
  return (got.split(' ')[2] ?? '')
    .split(',')
    .filter(Boolean)
    .map((x) => {
      const [pid, ct] = x.split('@')
      return { pid: Number(pid), created: BigInt(ct) }
    })
}

/** Ends the process watch of this test file (afterAll), if one runs, and removes its folder. */
export async function endProcessWatch(): Promise<void> {
  const w = processWatch
  processWatch = null
  if (!w) return
  w.s.child.stdin?.end()
  await waitExit(w.s, 5_000)
  try {
    fs.rmSync(w.dir, { recursive: true, force: true })
  } catch {
    // the temp-root sweep reports what stays
  }
}

/** Where a run stands for the process watch (Windows). */
export interface RunRef {
  /** The script's process number: its direct children's parent. */
  pid: number
  /** Epoch ms just before the script was spawned. */
  startMs: number
  /** Epoch ms of the script's end, from its tracked child process's exit, or null while it runs. */
  endMs: () => number | null
  /** Stand-in images (paths in the run's own drive) a live process still holds. */
  images?: () => string[]
}

export interface Settled {
  /** How long the run took to settle (the wait, bounded). */
  waitedMs: number
  /** What still ran after the bound and the kills. */
  left: Proc[]
  /** The process numbers ended, each by number and creation time together. */
  killed: number[]
  notes: string[]
}

/** A tag's copy of this Node binary, the master its Windows stand-ins are hard links to (or, without links, copies of). */
interface Master {
  path: string
  ino: bigint
  size: number
  /** Whole seconds: each tag its own (MASTER_EPOCH_S + 2 n). */
  mtime: number
}
/** 2020-01-01T00:00:00Z. */
const MASTER_EPOCH_S = 1_577_836_800

export interface HoldSpec {
  path: string
  mode: 'Open' | 'OpenOrCreate'
  access: 'Read' | 'ReadWrite'
  share: 'None' | 'Read' | 'ReadWrite'
}

export interface Holder {
  release(): Promise<void>
}

/**
 * The sharing of a `held` file (schema.md "held"): `read` denies writing and deleting (the running app's own hold: the
 * write-open probe reads "held"); `read+write` denies deleting only (the probe reads "free", a move fails).
 */
export const SHARE_OF_HELD: Record<Hold['share'], HoldSpec['share']> = { read: 'Read', 'read+write': 'ReadWrite' }
/** A cmd fault's hold: a move or a delete fails by a hold without delete sharing; a write or an append by one without write sharing. */
export const SHARE_OF_FAULT = { move: 'ReadWrite', write: 'Read' } as const satisfies Record<string, HoldSpec['share']>

/**
 * A fault a bash stub carries (schema.md "faults"): the file it fails, relative to the drive root, and for a move or a
 * copy where to (`to`: a file, a folder ending in `/`, or `''` for the root; absent: anywhere).
 */
export interface StubFault {
  from: string
  to?: string
}

const shq = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`

/**
 * A stub of `name` (mv, rm, cp) in `dir`, put first on PATH by the run: it fails, with nothing done, the operation a
 * fault names, and hands every other call to the real program. It compares places, never text (T7.10 review B-1): each
 * source operand is resolved (its folder as `pwd -P` prints it, its own name kept) and must be the drive root (`$HRH_ROOT`,
 * resolved the same way) plus the fault's `from`; where the fault names `to`, the place the source lands (inside the last
 * operand when that is a folder) must be that place too. So a file of the same name elsewhere passes, and the faulted file
 * fails however it is named (relative to `updates/applying`, say). With `park` (mv), the first move of a root artifact
 * into updates/previous waits at the gate `$HRH_GATE` until the row ends it (CF-20): it creates `$HRH_GATE.started`, then
 * waits for `$HRH_GATE.go`, which no row writes.
 */
export function writeBashStub(bash: string, dir: string, name: 'mv' | 'rm' | 'cp', opts: { fail: StubFault[]; park?: boolean }): void {
  const real = (spawnSync(bash, ['-c', `command -v ${name}`], { encoding: 'utf8', windowsHide: true }).stdout ?? '').trim()
  if (!real) throw new Error(`no ${name} for the stub to hand on to`)
  const allSources = name === 'rm'
  const text = [
    '#!/bin/bash',
    `# T7.10 stub of ${name}: fails the case's named operation, hands every other call on`,
    `hrh_real=${shq(real)}`,
    // The physical place of an operand: its folder resolved, its own name kept (a missing folder: no place).
    'hrh_dir() { (CDPATH= cd -- "$1" 2>/dev/null && pwd -P); }',
    'hrh_place() { local p="${1%/}" d n; case "$p" in */*) d="${p%/*}"; n="${p##*/}"; [ -n "$d" ] || d=/ ;; *) d=.; n="$p" ;; esac; d=$(hrh_dir "$d") || return 1; printf "%s/%s" "${d%/}" "$n"; }',
    'hrh_root=$(hrh_dir "$HRH_ROOT")',
    'hrh_ops=()',
    'for hrh_a in "$@"; do case "$hrh_a" in -*) ;; *) hrh_ops+=("$hrh_a") ;; esac; done',
    'hrh_n=${#hrh_ops[@]}',
    allSources ? 'hrh_nsrc=$hrh_n' : 'hrh_nsrc=0; [ "$hrh_n" -gt 1 ] && hrh_nsrc=$((hrh_n - 1))',
    'hrh_last=""; [ "$hrh_n" -gt 0 ] && hrh_last="${hrh_ops[$((hrh_n - 1))]%/}"',
    // Where source $1 lands: inside the last operand when that is a folder, else at the last operand.
    'hrh_target() { if [ -d "$hrh_last" ]; then printf "%s/%s" "$(hrh_dir "$hrh_last")" "${1##*/}"; else hrh_place "$hrh_last"; fi; }',
    `hrh_from=(${opts.fail.map((f) => shq(f.from)).join(' ')})`,
    `hrh_to=(${opts.fail.map((f) => shq(f.to ?? '')).join(' ')})`,
    `hrh_hasto=(${opts.fail.map((f) => (f.to === undefined || allSources ? '0' : '1')).join(' ')})`,
    'hrh_i=0',
    'while [ "$hrh_i" -lt "$hrh_nsrc" ]; do',
    '  hrh_s="${hrh_ops[$hrh_i]%/}"',
    '  hrh_sp=$(hrh_place "$hrh_s") || hrh_sp=""',
    '  hrh_k=0',
    '  while [ -n "$hrh_sp" ] && [ "$hrh_k" -lt "${#hrh_from[@]}" ]; do',
    '    if [ "$hrh_sp" = "$hrh_root/${hrh_from[$hrh_k]}" ]; then',
    '      hrh_hit=1',
    '      if [ "${hrh_hasto[$hrh_k]}" = 1 ]; then',
    '        hrh_t=$(hrh_target "$hrh_s") || hrh_t=""',
    '        hrh_w="${hrh_to[$hrh_k]}"',
    '        case "$hrh_w" in',
    '          ""|*/) [ "${hrh_t%/*}" = "$hrh_root${hrh_w:+/${hrh_w%/}}" ] || hrh_hit=0 ;;',
    '          *) [ "$hrh_t" = "$hrh_root/$hrh_w" ] || hrh_hit=0 ;;',
    '        esac',
    '      fi',
    '      if [ "$hrh_hit" = 1 ]; then echo "harness fault: $hrh_s" >&2; exit 1; fi',
    '    fi',
    '    hrh_k=$((hrh_k + 1))',
    '  done',
    '  hrh_i=$((hrh_i + 1))',
    'done',
    ...(opts.park
      ? [
          '# the park (CF-20): a root artifact moved into updates/previous waits at the gate until the row ends the run',
          'hrh_i=0',
          'while [ "$hrh_i" -lt "$hrh_nsrc" ]; do',
          '  hrh_s="${hrh_ops[$hrh_i]%/}"',
          '  case "${hrh_s##*/}" in HilbertRaum-*-portable.exe|HilbertRaum-*-mac-arm64.app.zip|HilbertRaum-*.AppImage|*.app) hrh_art=1 ;; *) hrh_art=0 ;; esac',
          '  hrh_sp=$(hrh_place "$hrh_s") || hrh_sp=""',
          '  hrh_t=$(hrh_target "$hrh_s") || hrh_t=""',
          '  if [ "$hrh_art" = 1 ] && [ -n "$hrh_sp" ] && [ "${hrh_sp%/*}" = "$hrh_root" ] && [ "${hrh_t%/*}" = "$hrh_root/updates/previous" ]; then',
          '    : > "$HRH_GATE.started"',
          '    while [ ! -e "$HRH_GATE.go" ]; do sleep 0.05; done',
          '  fi',
          '  hrh_i=$((hrh_i + 1))',
          'done'
        ]
      : []),
    'exec "$hrh_real" "$@"',
    ''
  ]
  fs.writeFileSync(join(dir, name), text.join('\n'), { mode: 0o755 })
}

// ---------------------------------------------------------------------------------------------------------------------
// The harness: one per test file (or per command-line run)

export interface HarnessOptions {
  /** A child script's own budget, ms (testBudgetMs-derived on the vitest side). */
  childMs: number
  /** A wait for a ready line, a record or a gate, ms (hangBudgetMs-derived). */
  waitMs: number
  /** The scripts under test: journal `apply.cmd` / `apply.sh`; start files by root name. Absent: the repo's when it exists. */
  scripts?: Partial<Record<string, string>>
  /** Write each run's log lines here too. */
  log?: (line: string) => void
}

export interface RunResult {
  /** Every mismatch, one line each; empty when the end is the case's. */
  problems: string[]
  /** What happened, for the report: the spawn, the code page, the records. */
  log: string[]
  /** The case's scratch folder (kept until the temp-root sweep). */
  dir: string
  ms: number
  /** A passing row's drive outside the temp folder that could not be removed (named in the log too). */
  left?: string
}

/**
 * Removes a passing row's drive (outside the temp folder: the box's stick), trying again while a file in it is still
 * held (a started stand-in's image can stay open a moment after its process ended), polled within `waitMs`. Answers
 * null once the folder is gone, else what stopped it; never throws (T7.10 re-check N-2).
 */
export async function removeDrive(dir: string, waitMs: number): Promise<string | null> {
  let why = ''
  const gone = await pollUntil(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
      return true
    } catch (e) {
      why = (e as Error).message
      return false
    }
  }, waitMs)
  return gone ? null : why
}

/** The file names under the repo that the goldens' `script` entries name. */
const REPO_SCRIPTS: Record<string, string> = {
  'apply.cmd': join(REPO_DIR, 'launchers', 'apply', 'apply.cmd'),
  'apply.sh': join(REPO_DIR, 'launchers', 'apply', 'apply.sh'),
  'Start HilbertRaum.cmd': join(REPO_DIR, 'launchers', 'Start HilbertRaum.cmd'),
  'start-hilbertraum.sh': join(REPO_DIR, 'launchers', 'start-hilbertraum.sh'),
  'Start HilbertRaum.command': join(REPO_DIR, 'launchers', 'Start HilbertRaum.command')
}

const DENIED_PREFIXES = ['HILBERTRAUM_', 'PORTABLE_EXECUTABLE_', 'ELECTRON_', 'NODE_', 'BASH_FUNC_', 'LD_', 'DYLD_']
const DENIED_NAMES = ['BASH_ENV', 'ENV', 'SHELLOPTS', 'BASHOPTS', 'IFS', 'CDPATH', 'GLOBIGNORE', 'TAR_OPTIONS', 'POSIXLY_CORRECT', 'PS4', 'COPYCMD', 'DIRCMD']
const RECORDER_CJS = [
  "'use strict'",
  '// T7.10 recorder: preloaded into a stand-in artifact (a copy of node) through NODE_OPTIONS; writes what it was started',
  '// with to a record file and exits. A run of the real node (HRH_NODE) is no stand-in: it records nothing.',
  "const fs = require('fs')",
  "const path = require('path')",
  "const same = (a, b) => path.resolve(a || '').toLowerCase() === path.resolve(b || '').toLowerCase()",
  'if (!same(process.execPath, process.env.HRH_NODE)) {',
  '  const dir = process.env.HRH_REC',
  '  if (dir) {',
  "    const root = process.env.HRH_ROOT || ''",
  '    const rec = {',
  "      kind: 'app', exe: process.execPath, argv: process.argv.slice(1), cwd: process.cwd(),",
  '      env: { HILBERTRAUM_DRIVE_ROOT: process.env.HILBERTRAUM_DRIVE_ROOT === undefined ? null : process.env.HILBERTRAUM_DRIVE_ROOT,',
  '        HILBERTRAUM_MANIFESTS_DIR: process.env.HILBERTRAUM_MANIFESTS_DIR === undefined ? null : process.env.HILBERTRAUM_MANIFESTS_DIR },',
  "      applyingExisted: root ? fs.existsSync(path.join(root, 'updates', 'applying')) : null",
  '    }',
  "    const f = path.join(dir, 'start-' + process.pid + '-' + Date.now() + '.json')",
  "    fs.writeFileSync(f + '.tmp', JSON.stringify(rec))",
  "    fs.renameSync(f + '.tmp', f)",
  '  }',
  '  process.exit(0)',
  '}',
  ''
].join('\n')
const APPLY_RECORDER_CJS = [
  "'use strict'",
  '// T7.10 apply recorder: run by the stand-in apply.cmd that rule 1 starts; records its arguments and working folder.',
  "const fs = require('fs')",
  "const path = require('path')",
  "const rec = { kind: 'apply', argv: process.argv.slice(2), cwd: process.cwd() }",
  "const f = path.join(process.env.HRH_REC, 'apply-' + process.pid + '-' + Date.now() + '.json')",
  "fs.writeFileSync(f + '.tmp', JSON.stringify(rec))",
  "fs.renameSync(f + '.tmp', f)",
  ''
].join('\n')
const CALIBRATE_CMD = ['@echo off', 'setlocal enableextensions enabledelayedexpansion', 'if defined HRH_CAL echo(!HRH_CAL!', 'if not defined HRH_CAL pause', 'exit /b 0', ''].join('\r\n')

/** The bash recorder stub: an artifact (kind app), `open` (kind open), or the cache bundle's binary. */
function bashRecorder(tag: string, kind: 'app' | 'open' | 'trap'): string {
  return [
    '#!/bin/bash',
    `# hilbertraum harness stand-in: ${tag}`,
    '[ -n "${HRH_REC:-}" ] || exit 0',
    'hrh_f="$HRH_REC/start-$$-$RANDOM"',
    '{',
    `  printf 'kind=%s\\n' '${kind}'`,
    "  printf 'exe=%s\\n' \"$0\"",
    "  printf 'cwd=%s\\n' \"$PWD\"",
    "  printf 'cwdP=%s\\n' \"$(pwd -P)\"",
    '  for hrh_v in HILBERTRAUM_DRIVE_ROOT HILBERTRAUM_MANIFESTS_DIR APPIMAGE APPDIR OWD ARGV0 PATH XDG_DATA_DIRS GSETTINGS_SCHEMA_DIR; do',
    '    eval "hrh_s=\\${$hrh_v+set}"',
    "    if [ \"$hrh_s\" = set ]; then eval \"printf 'env.%s=%s\\\\n' \\\"\\$hrh_v\\\" \\\"\\${$hrh_v}\\\"\"; else printf 'unset=%s\\n' \"$hrh_v\"; fi",
    '  done',
    "  for hrh_a in \"$@\"; do printf 'arg=%s\\n' \"$hrh_a\"; done",
    "  if [ -n \"${HRH_ROOT:-}\" ] && [ -e \"$HRH_ROOT/updates/applying\" ]; then printf 'applyingExisted=1\\n'; else printf 'applyingExisted=0\\n'; fi",
    '} > "$hrh_f.tmp" 2>/dev/null && /bin/mv -f "$hrh_f.tmp" "$hrh_f.rec"',
    'exit 0',
    ''
  ].join('\n')
}

const BASH_APPLY_RECORDER = (tag: string): string =>
  [
    '#!/bin/sh',
    `# hilbertraum harness stand-in: ${tag} (an apply script that records its arguments and working folder)`,
    'hrh_f="$HRH_REC/apply-$$"',
    "{ printf 'kind=apply\\n'; printf 'cwd=%s\\n' \"$(pwd)\"; printf 'cwdP=%s\\n' \"$(pwd -P)\"; for hrh_a in \"$@\"; do printf 'arg=%s\\n' \"$hrh_a\"; done; } > \"$hrh_f.tmp\" && /bin/mv -f \"$hrh_f.tmp\" \"$hrh_f.rec\"",
    ''
  ].join('\n')

const CMD_APPLY_RECORDER = (tag: string): string =>
  [`@rem hilbertraum harness stand-in: ${tag} (an apply script that records its arguments and working folder)`, '@set "NODE_OPTIONS="', '@"%HRH_NODE%" "%HRH_APPREC%" %*', ''].join('\r\n')

/** A record of something a run started. */
interface StartRecord {
  kind: 'app' | 'open' | 'apply' | 'trap'
  exe?: string
  argv: string[]
  cwd: string
  cwdP?: string
  env: Record<string, string | null>
  applyingExisted?: boolean | null
  file: string
}

interface Snapshot {
  nodes: Map<string, SnapNode>
  bytes: Map<string, Buffer>
}
interface SnapNode {
  kind: 'file' | 'dir' | 'link'
  size: number
  sum: string
  ino: bigint
  mode: number
  /** Whole seconds. */
  mtime: number
}

const SMALL_FILE = 4 * 1024 * 1024

function scan(root: string, linkless = false): Snapshot {
  const nodes = new Map<string, SnapNode>()
  const bytes = new Map<string, Buffer>()
  const walk = (abs: string, rel: string): void => {
    let names: string[]
    try {
      names = fs.readdirSync(abs)
    } catch {
      return
    }
    for (const name of names) {
      const a = join(abs, name)
      const r = rel ? `${rel}/${name}` : name
      let st: fs.BigIntStats
      try {
        st = fs.lstatSync(a, { bigint: true })
      } catch {
        continue
      }
      if (st.isSymbolicLink()) {
        let target = ''
        try {
          target = fs.readlinkSync(a)
        } catch {
          target = '?'
        }
        nodes.set(r, { kind: 'link', size: 0, sum: `link:${target}`, ino: st.ino, mode: Number(st.mode), mtime: 0 })
      } else if (st.isDirectory()) {
        nodes.set(r, { kind: 'dir', size: 0, sum: 'dir', ino: st.ino, mode: Number(st.mode), mtime: 0 })
        walk(a, r)
      } else {
        const size = Number(st.size)
        // A big file (a node copy) by its size and id; on a volume without hard links by its size and its whole-second
        // modification time, which a move keeps and FAT and exFAT change the id of (T7.10 review M-4).
        let sum = linkless ? `big:${size}:${Math.round(Number(st.mtimeMs) / 1000)}` : `big:${size}:${st.ino}`
        if (size <= SMALL_FILE) {
          try {
            const b = fs.readFileSync(a)
            bytes.set(r, b)
            sum = createHash('sha256').update(b).digest('hex')
          } catch {
            sum = 'unreadable'
          }
        }
        nodes.set(r, { kind: 'file', size, sum, ino: st.ino, mode: Number(st.mode), mtime: Math.round(Number(st.mtimeMs) / 1000) })
      }
    }
  }
  walk(root, '')
  return { nodes, bytes }
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const eolOf = (twin: CaseTwin, eol: 'lf' | 'crlf' | 'own' | 'other' | undefined): string => {
  const own = twin === 'cmd' ? '\r\n' : '\n'
  const other = twin === 'cmd' ? '\n' : '\r\n'
  return eol === 'crlf' ? '\r\n' : eol === 'lf' ? '\n' : eol === 'other' ? other : own
}
const show = (b: Buffer | string): string => JSON.stringify(typeof b === 'string' ? b : b.toString('latin1'))
const isAscii = (s: string): boolean => /^[\x20-\x7e]*$/.test(s)

export class Harness {
  readonly opts: HarnessOptions
  readonly h: Host
  private support: string
  private masters = new Map<string, Master>()
  private cleanups: (() => void | Promise<void>)[] = []
  private children: Spawned[] = []
  private calib = new Map<string, Buffer>()

  constructor(opts: HarnessOptions) {
    this.opts = opts
    this.h = host()
    this.support = fs.mkdtempSync(join(tmpdir(), 'hilbertraum-apply-support-'))
    fs.writeFileSync(join(this.support, 'recorder.cjs'), RECORDER_CJS)
    fs.writeFileSync(join(this.support, 'apply-recorder.cjs'), APPLY_RECORDER_CJS)
    if (process.platform === 'win32') {
      fs.writeFileSync(join(this.support, 'holder.ps1'), HOLDER_PS1)
      fs.writeFileSync(join(this.support, 'calibrate.cmd'), CALIBRATE_CMD)
    }
  }

  // --- children -------------------------------------------------------------------------------------------------------

  private spawnTracked(cmd: string, args: string[], options: Parameters<typeof spawn>[2], what: string): Spawned {
    const s = track(spawn(cmd, args, options), what)
    this.children.push(s)
    return s
  }

  /**
   * Removes the harness's support folder (the command line; under vitest the temp-root sweep does it). The process watch
   * is the test file's, not the harness's: endProcessWatch() ends it.
   */
  dispose(): void {
    fs.rmSync(this.support, { recursive: true, force: true })
  }

  /** Kills every child this harness started that still runs, then undoes every hold, access rule, attribute and mode it set. */
  async cleanup(): Promise<void> {
    for (const s of this.children.splice(0)) endChild(s)
    for (const c of this.cleanups.splice(0).reverse()) {
      try {
        await c()
      } catch {
        // best effort: the temp-root sweep reports what stays
      }
    }
  }

  /**
   * Holds files open from a PowerShell process (Windows), each with the sharing its spec names, and waits for its ready
   * line before it answers; release() ends the hold. Never a sleep: the ready line says the handles are open.
   */
  async hold(specs: HoldSpec[]): Promise<Holder> {
    if (process.platform !== 'win32') throw new Error('hold() is the Windows holder')
    const specFile = join(this.support, `hold-${Date.now()}-${Math.random().toString(36).slice(2)}.json`)
    fs.writeFileSync(specFile, JSON.stringify(specs), 'utf8')
    const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const s = this.spawnTracked(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(this.support, 'holder.ps1'), specFile], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }, 'holder')
    let out = ''
    let err = ''
    s.child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
    s.child.stderr?.setEncoding('utf8').on('data', (d: string) => (err += d))
    s.child.stdin?.on('error', () => undefined)
    const ready = await pollUntil(() => out.includes('HELD') || s.code !== undefined, this.opts.waitMs)
    if (!ready || !out.includes('HELD')) {
      endChild(s)
      throw new Error(`the holder did not hold ${specs.map((x) => x.path).join(', ')}: ${err.trim() || out.trim() || 'no ready line'}`)
    }
    let released = false
    const release = async (): Promise<void> => {
      if (released) return
      released = true
      s.child.stdin?.end()
      // waitExit ends it if it outlives the bound (while Node still holds it).
      await waitExit(s, this.opts.waitMs)
    }
    this.cleanups.push(release)
    return { release }
  }

  private icacls(args: string[]): void {
    const r = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), args, { encoding: 'utf8', windowsHide: true })
    if (r.status !== 0) throw new Error(`icacls ${args.join(' ')}: ${r.stdout}${r.stderr}`)
  }

  /** An access rule (Windows) that denies `rights` to Everyone on one entry inside a scratch root; undone at cleanup. */
  private deny(path: string, rights: string): void {
    if (!path.startsWith(tmpdir()) && !(process.env[ROOT_DIR_VARIABLE] && path.startsWith(process.env[ROOT_DIR_VARIABLE] ?? '\0'))) {
      throw new Error(`refusing an access rule outside the scratch roots: ${path}`)
    }
    this.icacls([path, '/deny', `*S-1-1-0:(${rights})`])
    this.cleanups.push(() => this.icacls([path, '/remove:d', '*S-1-1-0']))
  }

  private chmodFor(path: string, mode: number, restore: number): void {
    fs.chmodSync(path, mode)
    this.cleanups.push(() => {
      if (fs.existsSync(path)) fs.chmodSync(path, restore)
    })
  }

  // --- cmd's code page ------------------------------------------------------------------------------------------------

  /** Runs the calibration batch in the spawn form a cmd row uses and answers the bytes it wrote (first line). */
  private async calibrate(form: 'console' | 'detached', value: string | null): Promise<Buffer> {
    const key = `${form}\0${value ?? '\0pause'}`
    const known = this.calib.get(key)
    if (known) return known
    const out = join(this.support, `cal-${this.calib.size}.txt`)
    const bat = join(this.support, 'calibrate.cmd')
    const env: NodeJS.ProcessEnv = { ...process.env }
    if (value === null) delete env.HRH_CAL
    else env.HRH_CAL = value
    const s = this.spawnTracked(
      cmdExe(),
      ['/d', '/c', `""${bat}" >"${out}" 2>&1"`],
      { cwd: this.support, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, detached: form === 'detached', env },
      'calibrate'
    )
    if ((await waitExit(s, this.opts.childMs)) === 'timeout') throw new Error('the calibration batch did not end')
    const b = fs.readFileSync(out)
    const end = b.indexOf('\r\n')
    const line = end < 0 ? b : b.subarray(0, end)
    this.calib.set(key, line)
    return line
  }

  /** The bytes cmd writes for `text` in a start file's console (ASCII as it is; anything else as cmd encodes it). */
  async cmdBytes(text: string): Promise<Buffer> {
    if (isAscii(text)) return Buffer.from(text, 'latin1')
    return this.calibrate('console', text)
  }

  /** The code page a cmd row runs at, by the bytes cmd writes for U+00E4 in each spawn form (for the run log). */
  async codePages(): Promise<string> {
    const name = (b: Buffer): string => (b.equals(Buffer.from([0xe4])) ? 'ANSI 1252 family (a single byte, 0xE4)' : b.equals(Buffer.from([0x84])) ? 'OEM 437/850 family (a single byte, 0x84)' : b.length === 2 && b[0] === 0xc3 ? 'UTF-8 (65001)' : `bytes ${b.toString('hex')}`)
    return `cmd's own console (a start file, rule 1's resume): ${name(await this.calibrate('console', '\u{e4}'))}; detached (the hand-off): ${name(await this.calibrate('detached', '\u{e4}'))}`
  }

  // --- stand-ins ------------------------------------------------------------------------------------------------------

  /** The per-tag copy of this Node binary that a startable Windows stand-in is a hard link to. */
  private master(tag: string): Master {
    const known = this.masters.get(tag)
    if (known) return known
    const path = join(this.support, `master-${tag}.exe`)
    fs.copyFileSync(process.execPath, path)
    // Each tag's copy has its own modification time, in even whole seconds (FAT keeps two), so a copy of it on a volume
    // without hard links is still told apart from another tag's (T7.10 review M-4). The bytes stay node.exe's.
    const mtime = MASTER_EPOCH_S + 2 * this.masters.size
    fs.utimesSync(path, mtime, mtime)
    const st = fs.statSync(path, { bigint: true })
    const m: Master = { path, ino: st.ino, size: Number(st.size), mtime }
    this.masters.set(tag, m)
    return m
  }

  /** The tag of a Windows stand-in by its file: the file id (a hard link), else, on a volume without links, size and time. */
  private masterTagOfFile(node: { ino: bigint; size: number; mtime: number }, linkless: boolean): string | null {
    for (const [tag, m] of this.masters) if (m.ino === node.ino) return tag
    if (linkless) for (const [tag, m] of this.masters) if (m.size === node.size && m.mtime === node.mtime) return tag
    return null
  }

  /** The calibration bytes (U+00E4 as cmd writes it) of both spawn forms: one byte each on a single-byte code page. */
  async calibrationBytes(): Promise<{ console: Buffer; detached: Buffer }> {
    return { console: await this.calibrate('console', '\u{e4}'), detached: await this.calibrate('detached', '\u{e4}') }
  }

  // --- the processes of a run (Windows: the process watch) -----------------------------------------------------------

  /**
   * @internal The run's processes (Windows; PROCWATCH_PS1 `TREE`): each live child of the script's number `pid` made
   * at or after `sinceMs` and at or before `endMs` (null: the script still runs), and below each, every live child made
   * at or after its parent. A later process that has the number, and its children, are none of them (T7.10 re-check N-1).
   */
  _descendants(pid: number, sinceMs: number, endMs: number | null): Promise<Proc[]> {
    return watchQuery(`TREE ${pid} ${fileTime(sinceMs)} ${endMs === null ? 0 : fileTime(endMs)}`, this.opts.waitMs)
  }

  /** @internal The live processes running the executable at `path` (Windows). */
  _runningImage(path: string): Promise<Proc[]> {
    return watchQuery(`EXE ${Buffer.from(path, 'utf8').toString('base64')}`, this.opts.waitMs)
  }

  /**
   * @internal Ends each listed process only if a live process still has both its number and its creation time (and,
   * given `image`, runs that executable); answers the numbers ended (Windows; PROCWATCH_PS1 `KILL`).
   */
  async _killVerified(procs: readonly Proc[], image?: string): Promise<number[]> {
    if (procs.length === 0) return []
    const killed = await watchQuery(`KILL ${image ? Buffer.from(image, 'utf8').toString('base64') : '-'} ${procs.map((p) => `${p.pid}@${p.created}`).join(' ')}`, this.opts.waitMs)
    return killed.map((p) => p.pid)
  }

  /**
   * @internal Waits until no process of the run lives (Windows), polled, bounded by `waitMs`: while the script's
   * tracked child runs, while `_descendants` lists a process, and while a stand-in image is held. At the bound it ends
   * only what is provably the run's (T7.10 re-check N-1): a listed process made before the script ended (its number and
   * creation time checked again at the kill), and a process running a stand-in image of the run's own drive (an
   * executable no other process can be running; number, creation time and executable checked at the kill). A listed
   * process made after the script ended is never killed, only named; nor is the script itself (its tracked child is the
   * caller's).
   */
  async _settleRun(run: RunRef, waitMs: number): Promise<Settled> {
    const t0 = Date.now()
    const look = async (): Promise<{ running: boolean; tree: Proc[]; images: string[] }> => {
      const end = run.endMs()
      return { running: end === null, tree: await this._descendants(run.pid, run.startMs, end), images: run.images?.() ?? [] }
    }
    let now = await look()
    while ((now.running || now.tree.length > 0 || now.images.length > 0) && Date.now() - t0 < waitMs) {
      await nap(25)
      now = await look()
    }
    const waitedMs = Date.now() - t0
    const notes: string[] = []
    const killed: number[] = []
    if (now.tree.length === 0 && now.images.length === 0) return { waitedMs, left: [], killed, notes }
    const end = run.endMs()
    const endFt = end === null ? null : fileTime(end)
    const before = endFt === null ? [] : now.tree.filter((p) => p.created <= endFt)
    killed.push(...(await this._killVerified(before)))
    for (const img of now.images) killed.push(...(await this._killVerified(await this._runningImage(img), img)))
    const after = await look()
    const left = after.tree
    if (killed.length > 0) notes.push(`still running ${waitMs} ms after the script's end, ended (number and creation time checked): ${killed.join(', ')}`)
    if (left.length > 0) notes.push(`left running (made after the script ended, or no longer matching: never killed): ${left.map((p) => p.pid).join(', ')}`)
    if (after.images.length > 0) notes.push(`stand-in images still in use: ${after.images.join(', ')}`)
    return { waitedMs, left, killed, notes }
  }

  // --- one run --------------------------------------------------------------------------------------------------------

  /** The scripts under test of the run in progress (run's own, else the harness's). */
  private runScripts: Partial<Record<string, string>> | undefined

  /**
   * Builds the case's drive, runs every step, judges each end. `scripts` names the scripts under test for this run
   * only (one harness then serves a file's proofs: its node copies, calibration and process watch made once).
   */
  async run(row: Row, scripts?: Partial<Record<string, string>>): Promise<RunResult> {
    const t0 = Date.now()
    const suite = loadSuite(row.suite)
    const c = caseOf(suite, row.caseId)
    this.runScripts = scripts ?? this.opts.scripts
    const run = new CaseRun(this, suite, c, row)
    try {
      if (row.twin === 'cmd') run.log.push(`code pages: ${await this.codePages()}`)
      await run.build()
      for (const [i, step] of stepsOf(suite, c).entries()) {
        await run.step(step.event, step.expect, i)
        if (run.problems.length > 0) break
      }
    } catch (e) {
      run.problems.push(`harness: ${(e as Error).stack ?? String(e)}`)
    } finally {
      await this.cleanup()
    }
    // A drive outside the temp folder (HILBERTRAUM_APPLY_ROOT_DIR, a stick) is no temp root the suite sweeps: a passing
    // row removes its own (each holds node copies of 86 MiB; T7.10 review M-4), retrying while a file is still held and
    // never failing the row for it (re-check N-2). A failing one stays for a look.
    let left: string | undefined
    if (run.problems.length === 0 && !isUnder(run.dir, tmpdir())) {
      const why = await removeDrive(run.dir, this.opts.waitMs)
      if (why !== null) {
        left = run.dir
        run.log.push(`the passing row's drive could not be removed within ${this.opts.waitMs} ms and was left at ${run.dir}: ${why}`)
      }
    }
    for (const line of run.log) this.opts.log?.(line)
    return { problems: run.problems, log: run.log, dir: run.dir, ms: Date.now() - t0, ...(left ? { left } : {}) }
  }

  // Internals CaseRun needs.
  /** @internal */ _scripts(): Partial<Record<string, string>> | undefined {
    return this.runScripts ?? this.opts.scripts
  }
  /** @internal */ _spawn(cmd: string, args: string[], options: Parameters<typeof spawn>[2], what: string): Spawned {
    return this.spawnTracked(cmd, args, options, what)
  }
  /** @internal */ _master(tag: string): Master {
    return this.master(tag)
  }
  /** @internal */ _masterTagOf(node: { ino: bigint; size: number; mtime: number }, linkless: boolean): string | null {
    return this.masterTagOfFile(node, linkless)
  }
  /** @internal */ _deny(path: string, rights: string): void {
    this.deny(path, rights)
  }
  /** @internal */ _chmodFor(path: string, mode: number, restore: number): void {
    this.chmodFor(path, mode, restore)
  }
  /** @internal */ _onCleanup(f: () => void | Promise<void>): void {
    this.cleanups.push(f)
  }
  /** @internal */ _support(): string {
    return this.support
  }
  /** @internal */ _pausePrompt(): Promise<Buffer> {
    return this.calibrate('console', null)
  }
}

const cmdExe = (): string => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')

/** Windows env names are case-insensitive: one key per name, the last write wins. */
function envSet(env: Record<string, string>, key: string, value: string | undefined): void {
  if (process.platform === 'win32') for (const k of Object.keys(env)) if (k.toLowerCase() === key.toLowerCase()) delete env[k]
  if (value !== undefined) env[key] = value
}

class CaseRun {
  readonly hn: Harness
  readonly suite: Suite
  readonly c: Case
  readonly row: Row
  readonly twin: CaseTwin
  /** The system the twin's script runs on (sh-on-another-system: none; it is refused before it reads one). */
  readonly os: Os
  readonly problems: string[] = []
  readonly log: string[] = []
  readonly dir: string
  readonly root: string
  readonly rec: string
  readonly stubs: string
  readonly home: string
  readonly cwdDir: string
  private values!: TextValues
  private stands = new Map<string, { bytes?: Buffer; master?: string; folder?: boolean }>()
  /** The drive's volume gave no hard link: Windows stand-ins are copies, told apart by size and time (M-4). */
  private linkless = false
  private rootForm = ''
  private stubsForm = ''

  constructor(hn: Harness, suite: Suite, c: Case, row: Row) {
    this.hn = hn
    this.suite = suite
    this.c = c
    this.row = row
    this.twin = row.twin
    this.os = row.twin === 'sh-on-another-system' ? 'linux' : TWIN_OS[row.twin]
    const parent = process.env[BOX_VARIABLE] && process.env[ROOT_DIR_VARIABLE] ? process.env[ROOT_DIR_VARIABLE] ?? tmpdir() : tmpdir()
    if (parent !== tmpdir()) fs.mkdirSync(parent, { recursive: true })
    this.dir = fs.mkdtempSync(join(parent, `hilbertraum-apply-${c.id.slice(0, 40)}-`))
    this.root = join(this.dir, row.root ? row.root.name : 'drive')
    this.rec = join(this.dir, 'rec')
    this.stubs = join(this.dir, 'stubs')
    this.home = join(this.dir, 'home')
    this.cwdDir = join(this.dir, 'cwd')
    for (const d of [this.root, this.rec, this.stubs, this.home, this.cwdDir]) fs.mkdirSync(d, { recursive: true })
  }

  private get journal(): boolean {
    return this.suite.name === 'journal-states'
  }
  /** The shell of the harness's own helpers: bash, or on a host without one /bin/sh (the no-bash row: T7.10 review M-2). */
  private get bash(): string {
    const b = this.hn.h.bash ?? (this.hn.h.sh ? '/bin/sh' : null)
    if (!b) throw new Error('no bash and no /bin/sh on this host')
    return b
  }
  private get scriptName(): string {
    const t = this.twin === 'sh-on-another-system' ? 'sh' : this.twin
    return this.journal ? (t === 'cmd' ? 'apply.cmd' : 'apply.sh') : (this.suite.drive.twins[t].start ?? '')
  }
  private names(): Names {
    return { twin: this.twin === 'sh-on-another-system' ? 'sh' : this.twin, os: this.os, script: this.scriptName }
  }
  private p(path: string): string {
    return fillPath(this.suite.name, path, this.names())
  }
  private abs(rel: string): string {
    return rel === '' ? this.root : join(this.root, ...rel.split('/'))
  }
  private note(line: string): void {
    this.log.push(`[${this.c.id} ${this.twin}${this.row.root ? ` root=${this.row.root.id}` : ''}] ${line}`)
  }

  // --- building -------------------------------------------------------------------------------------------------------

  /** The bytes of a script a `script` entry names: the one under test, or the repo's (a placeholder while it is unwritten). */
  private scriptBytes(name: string): Buffer {
    const given = this.hn._scripts()?.[name]
    const path = given ?? REPO_SCRIPTS[name]
    if (path && fs.existsSync(path)) return fs.readFileSync(path)
    if (given) throw new Error(`the script under test ${given} is missing`)
    // The other twin's script before its task writes it: bytes that run nothing and say why.
    return Buffer.from(name.endsWith('.cmd') ? '@rem not yet written (P7): a stand-in for the other twin\r\n' : '# not yet written (P7): a stand-in for the other twin\n')
  }

  private standSpec(tag: string): StandSpec {
    const s = this.suite.drive.stands[tag]
    if (!s) throw new Error(`no stand-in ${tag}`)
    return s
  }

  /** The system a stand-in belongs to (start-file stand-ins are the twin's own). */
  private standOs(spec: StandSpec): string {
    return spec.os === undefined || spec.os === '{os}' ? this.os : spec.os
  }

  /** Whether a stand-in must start and report its start on this twin. */
  private startable(spec: StandSpec): boolean {
    if (spec.kind !== 'app' || this.standOs(spec) !== this.os) return false
    return this.twin === 'cmd' || this.twin === 'sh'
  }

  private plainBytes(tag: string, spec: StandSpec): Buffer {
    return Buffer.from(`hilbertraum harness stand-in: ${tag} (${spec.kind}${spec.os ? ` ${this.standOs(spec)}` : ''}${spec.version ? ` ${spec.version}` : ''})\n`)
  }

  private appFolderBinary(path: string): string {
    return join(path, 'Contents', 'MacOS', basename(path).replace(/\.app$/, ''))
  }

  /** Makes stand-in `tag` at `abs`. */
  private makeStand(tag: string, abs: string): void {
    const spec = this.standSpec(tag)
    if (spec.kind === 'app-folder') {
      const bin = this.appFolderBinary(abs)
      fs.mkdirSync(dirname(bin), { recursive: true })
      fs.writeFileSync(bin, bashRecorder(tag, 'app'), { mode: 0o755 })
      this.stands.set(tag, { bytes: Buffer.from(bashRecorder(tag, 'app')), folder: true })
      return
    }
    if (spec.kind === 'apply-recorder') {
      const b = Buffer.from(this.twin === 'cmd' ? CMD_APPLY_RECORDER(tag) : BASH_APPLY_RECORDER(tag))
      fs.writeFileSync(abs, b)
      this.stands.set(tag, { bytes: b })
      return
    }
    if (spec.kind === 'program') {
      const b = Buffer.from(bashRecorder(tag, 'trap'))
      fs.writeFileSync(abs, b, { mode: 0o755 })
      this.stands.set(tag, { bytes: b })
      return
    }
    if (this.startable(spec)) {
      if (this.twin === 'cmd') {
        const m = this.hn._master(tag)
        try {
          if (this.linkless) throw new Error('no hard links on this volume')
          fs.linkSync(m.path, abs)
        } catch {
          // A volume without hard links (exFAT; T7.10 review M-4): a copy with the tag's own modification time, judged by
          // size and that time. Its limit: a copy of a stand-in keeps the time too, so only the tree's other checks (the
          // source a copy leaves behind) tell a copy from a move there.
          if (!this.linkless) this.note('no hard links on this volume: stand-ins are copies, told apart by size and modification time')
          this.linkless = true
          fs.copyFileSync(m.path, abs)
          fs.utimesSync(abs, m.mtime, m.mtime)
        }
        this.stands.set(tag, { master: m.path })
      } else {
        const b = Buffer.from(bashRecorder(tag, 'app'))
        fs.writeFileSync(abs, b, { mode: this.artifactMode(abs) })
        this.stands.set(tag, { bytes: b })
      }
      return
    }
    const b = this.plainBytes(tag, spec)
    fs.writeFileSync(abs, b, spec.kind === 'app' ? { mode: this.artifactMode(abs) } : undefined)
    this.stands.set(tag, { bytes: b })
  }

  /**
   * Both schema.md files, "The drive before" (T7.10 review Q2, ruled 2026-12-01): on the sh and command twins a staged
   * member is planted without its execute bit (the import writes none: bundle.ts; record 5.5's bash rules, L2-26 (c)), so an
   * apply that installs it must give it one (`x: true`); an artifact at the root or in updates/previous/ with it (it ran
   * from there: record 5.6 "Rule 2"). Windows ignores the mode.
   */
  private artifactMode(abs: string): number {
    return relative(this.root, abs).split(sep).join('/').startsWith('updates/staging/') ? 0o644 : 0o755
  }

  private entrySize(e: Entry): number {
    if (e.stand) {
      const spec = this.standSpec(e.stand)
      if (spec.kind === 'app' && this.startable(spec) && this.twin === 'cmd') return fs.statSync(process.execPath).size
      if (spec.kind === 'app' && this.startable(spec)) return Buffer.byteLength(bashRecorder(e.stand, 'app'))
      if (spec.kind === 'apply-recorder') return Buffer.byteLength(this.twin === 'cmd' ? CMD_APPLY_RECORDER(e.stand) : BASH_APPLY_RECORDER(e.stand))
      if (spec.kind === 'program') return Buffer.byteLength(bashRecorder(e.stand, 'trap'))
      return this.plainBytes(e.stand, spec).length
    }
    return this.entryBytes(e).length
  }

  private entryBytes(e: Entry): Buffer {
    if (e.text !== undefined) return Buffer.from(fillText(e.text, this.values), 'utf8')
    if (e.lines !== undefined) return Buffer.from(e.lines.map((l) => fillText(l, this.values) + eolOf(this.twin, e.eol)).join(''), 'utf8')
    if (e.hex !== undefined) return Buffer.from(e.hex, 'hex')
    if (e.empty) return Buffer.alloc(0)
    if (e.script !== undefined) {
      const name = this.p(e.script)
      let b = this.scriptBytes(name === 'start' ? this.scriptName : name)
      if (e.cut === 'first-half') b = b.subarray(0, Math.floor(b.length / 2))
      if (e.cut === 'last-line') {
        const text = b.toString('latin1')
        const lines = text.split('\n')
        let last = lines.length - 1
        while (last >= 0 && lines[last].replace(/\r$/, '').trim() === '') last--
        b = Buffer.from(lines.slice(0, last).map((l) => `${l}\n`).join(''), 'latin1')
      }
      return b
    }
    throw new Error(`no bytes for entry ${JSON.stringify(e)}`)
  }

  /**
   * The drive before (bases, then `set`), its paths filled; `ever` keeps the last entry any of them planted at a path, so
   * `staged.txt` can list a member a later base or the case removes "with the size its stand-in would have" (schema.md).
   */
  private entries(): { final: Map<string, Entry>; based: Map<string, Entry> } {
    const before = beforeOf(this.suite, this.c)
    const final = new Map<string, Entry>()
    const ever = new Map<string, Entry>()
    const apply = (entries: Record<string, Entry | null>): void => {
      for (const [p, e] of Object.entries(entries)) {
        if (e === null) final.delete(this.p(p))
        else {
          final.set(this.p(p), e)
          ever.set(this.p(p), e)
        }
      }
    }
    for (const b of basesOf(this.suite, before.base ?? null)) apply(b.entries)
    apply(before.set ?? {})
    return { final, based: ever }
  }

  async build(): Promise<void> {
    const h = this.hn.h
    this.values = {
      pid: '',
      deadPid: String(deadPid()),
      hostOs: this.os,
      otherOs: OTHER_OS[this.os],
      boot: h.boot,
      hostPath: undefined,
      appdir: undefined
    }
    this.values.pid = this.values.deadPid
    if (this.twin !== 'cmd') {
      this.stubsForm = this.bashPwd(this.stubs)
      // {host.path}: the PATH the script inherits from the harness, as its shell spells it, the stub folder first.
      const shellPath = (spawnSync(this.bash, ['-c', 'printf "%s" "$PATH"'], { encoding: 'utf8', windowsHide: true }).stdout ?? '').trim()
      this.values.hostPath = `${this.stubsForm}:${shellPath}`
      const appdir = join(this.dir, 'appdir')
      fs.mkdirSync(join(appdir, 'usr', 'bin'), { recursive: true })
      this.values.appdir = appdir
    }
    const steps = stepsOf(this.suite, this.c)
    const ev0 = steps[0].event
    // A live process named by the case (bash): {pid} = an app process, {live.pid} = any process of the harness.
    if (ev0.bash?.pid === 'app' && ev0.bash.app && (this.twin === 'sh' || this.twin === 'command')) this.values.pid = String(await this.liveApp(ev0.bash.app))
    const usesLive = JSON.stringify(this.c.before).includes('{live.') || JSON.stringify(beforeOf(this.suite, this.c)).includes('{live.')
    if (usesLive) {
      const live = await this.sleeper()
      this.values.livePid = String(live)
      this.values.liveLstart = this.lstart(live)
    }
    const { final, based } = this.entries()
    // Folders first, then files in path order, so a file's folder exists.
    for (const p of [...final.keys()].sort()) {
      const e = final.get(p)!
      const abs = this.abs(p)
      if (e.dir) {
        fs.mkdirSync(abs, { recursive: true })
        continue
      }
      fs.mkdirSync(dirname(abs), { recursive: true })
      if (e.link !== undefined) {
        fs.symlinkSync(relative(dirname(abs), this.abs(this.p(e.link))), abs)
      } else if (e.stand !== undefined) {
        this.makeStand(e.stand, abs)
      } else if (e.staged !== undefined) {
        const folder = p.replace(/\/staged\.txt$/, '')
        const lines = e.staged.map((member) => {
          const name = this.p(member)
          const at = `${folder}/files/${name}`
          const entry = final.get(at) ?? based.get(at)
          if (!entry) throw new Error(`staged.txt names ${name}, which no entry plants`)
          const real = this.entrySize(entry)
          const mod = e.sizes?.[name] ?? e.sizes?.[member]
          const size = mod === 'real+1' ? String(real + 1) : mod === 'real-1' ? String(real - 1) : mod === '0real' ? `0${real}` : String(real)
          return `${size} ${name}\n`
        })
        fs.writeFileSync(abs, lines.join(''))
      } else {
        const b = this.entryBytes(e)
        fs.writeFileSync(abs, b)
      }
    }
    // A start file runs by its own first line (bash) or by cmd; it is executable as a Kit's drive gives it.
    if (!this.journal && this.twin !== 'cmd') {
      const sf = join(this.root, this.scriptName)
      if (fs.existsSync(sf)) fs.chmodSync(sf, 0o755)
    }
    this.rootForm = this.twin === 'cmd' ? this.root : this.journal ? this.root : this.bashPwd(this.root)
    this.note(`drive at ${this.root}`)
  }

  /** The folder as bash prints it after `cd` (the start files' and apply.sh's root form; Git Bash's /c/… or /tmp/…). */
  private bashPwd(dir: string, cwd?: string, env?: NodeJS.ProcessEnv): string {
    // A path reaches bash through the environment, never the command line: Git Bash's runtime glob-expands an unquoted
    // argument a Windows process hands it (`{kit}` arrives as `kit`, `[kit]` as whatever it matches).
    const r = spawnSync(this.bash, ['-c', 'cd "$HRH_A1" && pwd'], { encoding: 'utf8', cwd, env: { ...(env ?? process.env), HRH_A1: dir }, windowsHide: true })
    const out = (r.stdout ?? '').replace(/\n$/, '')
    if (r.status !== 0 || !out) throw new Error(`bash could not name ${dir}: ${r.stderr}`)
    return out
  }

  /** A live process of the harness ({live.pid}, a bash lock holder): `sleep 600`, on Windows a waiting node. */
  private async sleeper(): Promise<number> {
    const s =
      process.platform === 'win32'
        ? this.hn._spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true }, 'live process')
        : this.hn._spawn('sleep', ['600'], { stdio: 'ignore', detached: true }, 'live process')
    if (!s.pid || s.pid < 0) throw new Error('no live process')
    await pollUntil(() => isAlive(s.pid), this.hn.opts.waitMs)
    this.startedAt.set(s.pid, new Date())
    return s.pid
  }

  private startedAt = new Map<number, Date>()

  /** `LC_ALL=C TZ=UTC ps -p <pid> -o lstart=`; Windows has no such ps (the cmd twin reads no lstart): the start in that form. */
  private lstart(pid: number): string {
    if (process.platform !== 'win32') return lstartOf(pid)
    const d = this.startedAt.get(pid) ?? new Date()
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]
    const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]
    const two = (n: number): string => String(n).padStart(2, '0')
    return `${day} ${month} ${String(d.getUTCDate()).padStart(2, ' ')} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} ${d.getUTCFullYear()}`
  }

  /** A live process whose `ps -o comm=` ends in `comm` (a copy of sleep under that name), as the case's `app` says. */
  private async liveApp(app: { comm: string; lives: 'end' | 'delay' | 'zombie' }): Promise<number> {
    const sleepPath = (spawnSync('sh', ['-c', 'command -v sleep'], { encoding: 'utf8' }).stdout ?? '').trim()
    let prog = sleepPath
    if (app.comm !== 'sleep') {
      const binDir = join(this.dir, 'bin')
      fs.mkdirSync(binDir, { recursive: true })
      prog = join(binDir, app.comm)
      fs.copyFileSync(sleepPath, prog)
      fs.chmodSync(prog, 0o755)
    }
    if (app.lives === 'zombie') {
      // The child exits; its parent (a sleep that bash became) never reaps it, so ps shows it as Z.
      const s = this.hn._spawn(this.bash, ['-c', '"$HRH_A1" 0.2 & echo $!; exec sleep 600'], { stdio: ['ignore', 'pipe', 'ignore'], detached: true, env: { ...process.env, HRH_A1: prog } }, 'zombie parent')
      let out = ''
      s.child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
      if (!(await pollUntil(() => out.includes('\n'), this.hn.opts.waitMs))) throw new Error('the zombie parent printed no pid')
      const pid = Number(out.trim())
      const z = await pollUntil(() => (spawnSync('ps', ['-p', String(pid), '-o', 'stat='], { encoding: 'utf8' }).stdout ?? '').trim().startsWith('Z'), this.hn.opts.waitMs)
      if (!z) throw new Error(`process ${pid} never became a zombie`)
      return pid
    }
    const s = this.hn._spawn(prog, ['600'], { stdio: 'ignore', detached: true }, `live ${app.comm}`)
    await pollUntil(() => isAlive(s.pid), this.hn.opts.waitMs)
    if (app.lives === 'delay') this.later(DELAY_MS, () => endChild(s))
    return s.pid
  }

  // --- one step ---------------------------------------------------------------------------------------------------------

  /** Timed releases (`until: delay`, `unreadable`, `lives: delay`), started at the spawn by the harness's own clock. */
  private afterSpawn: (() => void)[] = []

  private later(ms: number, f: () => void): void {
    this.afterSpawn.push(() => {
      const t = realSetTimeout(f, ms)
      this.hn._onCleanup(() => realClearTimeout(t))
    })
  }

  async step(ev: CaseEvent, x: Expect, index: number): Promise<void> {
    for (const f of fs.readdirSync(this.rec)) fs.rmSync(join(this.rec, f), { force: true, recursive: true })
    const before = scan(this.root, this.linkless)
    const env = this.envFor(ev)
    this.computeBashRoot(ev, env)
    if (!this.journal) this.listed = this.listedApps(before)
    this.pickOrder = x.pick ? this.listingOrder(x.pick.oneOf.map((p) => this.p(p))) : null
    // The .command's unpack cache as this start finds it (one HOME per case: a later step meets an earlier one's cache).
    const caches = join(this.home, 'Library', 'Caches', 'HilbertRaum')
    this.cachesBefore = new Set(fs.existsSync(caches) ? fs.readdirSync(caches) : [])
    await this.applyEvent(ev, env)
    const t0 = Date.now()
    this.runStart = t0
    const s = this.journal ? this.spawnApply(ev, env) : this.spawnStart(ev, env)
    this.scriptPid = s.pid
    this.script = s
    for (const f of this.afterSpawn.splice(0)) f()
    const state = x.state
    let exit: number | null | 'timeout' | 'running' = 'running'
    let parked: { after: Snapshot; records: StartRecord[] } | null = null
    if (ev.park) {
      parked = await this.waitParked(s, x, before)
    } else if (ev.endAfter) {
      const ms = Number(/^(\d+)s$/.exec(ev.endAfter)?.[1] ?? '0') * 1000
      const ended = await pollUntil(() => s.code !== undefined, ms)
      if (ended) this.problems.push(`state ${state}: the script ended (exit ${s.code}) before ${ev.endAfter}; it must still be waiting`)
      endChild(s)
      await waitExit(s, this.hn.opts.waitMs)
    } else {
      exit = await waitExit(s, this.hn.opts.childMs)
      if (exit === 'timeout') this.problems.push(`the script did not end within ${this.hn.opts.childMs} ms (killed)`)
    }
    const elapsed = Date.now() - t0
    this.note(`step ${index + 1}: ${s.what}, exit ${String(exit)}, ${elapsed} ms`)
    // Everything the event set up ends before the drive is read: holds, access rules, modes, helper processes.
    await this.hn.cleanup()
    const records = await this.collectStarts()
    // A cmd park is judged as it was at the moment it matched, before its hold was released (waitParked).
    const after = parked?.after ?? scan(this.root, this.linkless)
    await this.judge(x, before, after, parked?.records ?? records, exit, elapsed)
  }

  /** When this step's script was started (the Windows process watch counts only processes made since). */
  private runStart = 0

  /** The environment the twin's spawn gives the script (record 5.4 "Environment" for the hand-off; unfiltered otherwise). */
  private envFor(ev: CaseEvent): Record<string, string> {
    const env: Record<string, string> = {}
    const handoff = this.journal && ev.start !== 'rule1'
    for (const [k, v] of Object.entries(process.env)) {
      if (v === undefined) continue
      const up = k.toUpperCase()
      if (up.startsWith('HILBERTRAUM_') || up === 'NODE_OPTIONS' || up.startsWith('VITEST') || up === 'ELECTRON_RUN_AS_NODE') continue
      if (handoff) {
        const name = process.platform === 'win32' ? up : k
        if (DENIED_PREFIXES.some((p) => name.startsWith(p)) || DENIED_NAMES.includes(name)) continue
        if (process.platform === 'win32' && (up === 'NODEFAULTCURRENTDIRECTORYINEXEPATH' || up === 'COMSPEC')) continue
      }
      envSet(env, k, v)
    }
    if (process.platform === 'win32') {
      envSet(env, 'NoDefaultCurrentDirectoryInExePath', '1')
      if (handoff) envSet(env, 'ComSpec', cmdExe())
    }
    // bash: the stub folder first on PATH (on Git Bash the start file's wrapper puts it there, in the shell's own spelling).
    if (this.twin !== 'cmd' && process.platform !== 'win32') envSet(env, 'PATH', `${this.stubs}:${env.PATH ?? ''}`)
    for (const [k, v] of Object.entries(ev.env ?? {})) envSet(env, k, fillText(v, this.values))
    for (const k of ev.unsetEnv ?? []) envSet(env, k, undefined)
    // The harness's own variables (never read by a script): the record folder, the root, the recorders.
    envSet(env, 'HRH_REC', this.rec)
    envSet(env, 'HRH_ROOT', this.root)
    envSet(env, 'HRH_NODE', process.execPath)
    envSet(env, 'HRH_APPREC', join(this.hn._support(), 'apply-recorder.cjs'))
    // NODE_OPTIONS reads a backslash inside double quotes as an escape: the recorder's path goes with forward slashes.
    if (this.twin === 'cmd') envSet(env, 'NODE_OPTIONS', `--require "${join(this.hn._support(), 'recorder.cjs').split(sep).join('/')}"`)
    if (!this.journal && this.twin === 'command') envSet(env, 'HOME', this.home)
    return env
  }

  // --- the event ------------------------------------------------------------------------------------------------------

  private async applyEvent(ev: CaseEvent, env: Record<string, string>): Promise<void> {
    const cmd = this.twin === 'cmd'
    const holds: HoldSpec[] = []
    const held = [...(ev.held ?? []), ...(cmd ? ev.cmd?.held ?? [] : [])]
    const delayed: HoldSpec[] = []
    for (const hd of held) {
      if (!cmd) continue
      const spec: HoldSpec = { path: this.abs(this.p(hd.path)), mode: 'Open', access: 'Read', share: SHARE_OF_HELD[hd.share] }
      ;(hd.until === 'delay' ? delayed : holds).push(spec)
    }
    const bashFaults = cmd ? [] : ev.bash?.faults ?? []
    const faults = [...(ev.faults ?? []), ...bashFaults]
    const mvFail: StubFault[] = []
    const rmFail: StubFault[] = []
    const cpFail: StubFault[] = []
    const placeOf = (f: Fault): StubFault => ({ from: this.p(f.from ?? ''), to: f.to === undefined ? undefined : this.p(f.to) })
    for (const f of faults) {
      const target = (rel: string): string => this.abs(this.p(rel))
      if (cmd) {
        // The faults' notes (schema.md "faults"): a move or delete by a hold that shares read and write and not delete;
        // the move over an existing unconfirmed.txt by a hold on that file without write and delete sharing; a write or
        // append by a hold without write sharing; a copy by a rule that denies read data; a create by one that denies
        // adding a file or folder.
        if (f.op === 'move' && f.from === 'updates/unconfirmed.tmp') holds.push({ path: target(f.to ?? ''), mode: 'Open', access: 'Read', share: SHARE_OF_FAULT.write })
        else if (f.op === 'move' || f.op === 'delete') holds.push({ path: target((f.from ?? f.path) as string), mode: 'Open', access: 'Read', share: SHARE_OF_FAULT.move })
        else if (f.op === 'write' || f.op === 'append') holds.push({ path: target(f.path ?? ''), mode: 'Open', access: 'Read', share: SHARE_OF_FAULT.write })
        else if (f.op === 'copy') this.hn._deny(target(f.from ?? ''), 'RD')
        else if (f.op === 'create') this.hn._deny(target(f.in ?? ''), 'WD,AD')
      } else {
        if (f.op === 'move') mvFail.push(placeOf(f))
        else if (f.op === 'delete') rmFail.push({ from: this.p(f.path ?? '') })
        else if (f.op === 'copy') cpFail.push(placeOf(f))
        else if (f.op === 'write' || f.op === 'append') this.hn._chmodFor(target(f.path ?? ''), 0o444, 0o644)
        else if (f.op === 'create') this.hn._chmodFor(target(f.in ?? ''), 0o555, 0o755)
      }
    }
    if (ev.lockHolder) {
      if (cmd) holds.push({ path: this.abs('updates/applying/apply.lock'), mode: 'OpenOrCreate', access: 'ReadWrite', share: 'None' })
      else {
        const live = await this.sleeper()
        const dir = this.abs('updates/applying/apply.lock.d')
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(join(dir, 'owner'), `pid ${live}\nos ${this.os}\nboot ${this.hn.h.boot}\nlstart ${this.lstart(live)}\n`)
      }
    }
    if (ev.attributes) for (const a of ev.attributes) if (cmd && a.readOnly) this.hn._chmodFor(this.abs(this.p(a.path)), 0o444, 0o666)
    if (ev.running && !cmd) {
      for (const r of ev.running) {
        const s = this.hn._spawn(this.bash, ['-c', 'exec 3<"$HRH_A1"; echo ready; exec sleep 600'], { stdio: ['ignore', 'pipe', 'ignore'], detached: process.platform !== 'win32', windowsHide: true, env: { ...process.env, HRH_A1: this.abs(this.p(r.path)) } }, 'running instance')
        let out = ''
        s.child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
        if (!(await pollUntil(() => out.includes('ready'), this.hn.opts.waitMs))) throw new Error('the running instance printed no ready line')
      }
    }
    // Unreadable for the case's time (`1s`), from the spawn on: cmd a hold that shares nothing, bash mode 000.
    for (const u of ev.unreadable ?? []) {
      const ms = Number(/^(\d+)s$/.exec(u.until)?.[1] ?? 'NaN') * 1000
      if (!(ms > 0)) throw new Error(`unreadable until ${u.until}: not a time in seconds`)
      const abs = this.abs(this.p(u.path))
      if (cmd) {
        const holder = await this.hn.hold([{ path: abs, mode: 'Open', access: 'Read', share: 'None' }])
        this.later(ms, () => void holder.release())
      } else {
        this.hn._chmodFor(abs, 0o000, 0o644)
        this.later(ms, () => {
          if (fs.existsSync(abs)) fs.chmodSync(abs, 0o644)
        })
      }
    }
    this.parkHolder = null
    this.parkNames = []
    if (ev.park && cmd) {
      // The first out-move moves a root artifact of win32 (record 5.5 "Move order": win32 first): each such artifact is
      // held with read and write shared and delete not, so the J1 probe reads "free" and the move's own bounded retry
      // parks the script there (CF-20). A hold of its own: waitParked releases it once the drive matched (M-3).
      this.parkNames = fs.readdirSync(this.root).filter((n) => /^hilbertraum-.*-portable\.exe$/i.test(n))
      if (this.parkNames.length > 0) {
        this.parkHolder = await this.hn.hold(this.parkNames.map((n) => ({ path: join(this.root, n), mode: 'Open', access: 'Read', share: SHARE_OF_FAULT.move })))
        this.note(`park holds: ${this.parkNames.join(', ')} share=${SHARE_OF_FAULT.move}`)
      }
    }
    // The bash stubs: open (macOS's final step), ditto (the .command's unpack), and the fault and park stubs.
    if (!cmd) {
      fs.writeFileSync(join(this.stubs, 'open'), bashRecorder('open', 'open'), { mode: 0o755 })
      if (!this.journal && this.twin === 'command') {
        const app = join(this.dir, 'cache-bundle-binary')
        fs.writeFileSync(app, bashRecorder('cache-bundle', 'app'), { mode: 0o755 })
        fs.writeFileSync(
          join(this.stubs, 'ditto'),
          [
            '#!/bin/bash',
            '# T7.10 stub of ditto: records the zip it unpacks, unpacks a bundle whose binary records its start',
            'printf \'%s\\n\' "$3" >> "$HRH_REC/ditto.log"',
            `command mkdir -p "$4/HilbertRaum.app/Contents/MacOS" && command cp '${app}' "$4/HilbertRaum.app/Contents/MacOS/HilbertRaum" && command chmod 755 "$4/HilbertRaum.app/Contents/MacOS/HilbertRaum"`,
            ''
          ].join('\n'),
          { mode: 0o755 }
        )
      }
      // A step's faults are its own: no stub of an earlier step stays on PATH (T7.10 review B-2).
      for (const n of ['mv', 'rm', 'cp']) fs.rmSync(join(this.stubs, n), { force: true })
      if (mvFail.length > 0 || ev.park) writeBashStub(this.bash, this.stubs, 'mv', { fail: mvFail, park: ev.park !== undefined })
      if (rmFail.length > 0) writeBashStub(this.bash, this.stubs, 'rm', { fail: rmFail })
      if (cpFail.length > 0) writeBashStub(this.bash, this.stubs, 'cp', { fail: cpFail })
      if (ev.park) envSet(env, 'HRH_GATE', join(this.dir, 'gate'))
    }
    if (holds.length > 0) await this.hn.hold(holds)
    if (delayed.length > 0) {
      const holder = await this.hn.hold(delayed)
      this.later(DELAY_MS, () => void holder.release())
    }
    if (holds.length + delayed.length > 0) this.note(`held: ${[...holds, ...delayed].map((x) => `${relative(this.root, x.path)} share=${x.share}`).join(', ')}`)
  }

  // --- spawning -------------------------------------------------------------------------------------------------------

  private spawnApply(ev: CaseEvent, env: Record<string, string>): Spawned {
    const cwd = ev.cwd ? this.abs(this.p(ev.cwd)) : this.abs('updates/applying')
    const argv = ev.start === 'args' ? (ev.argv ?? []).map((a) => fillText(a, this.values)) : ev.start === 'rule1' ? ['resume'] : [this.values.pid]
    if (this.twin === 'cmd') {
      // The hand-off: detached, no console; rule 1's resume: a console of its own (start /min), hidden here.
      const detached = ev.start !== 'rule1'
      this.note(`spawn: cmd.exe /d /c .\\apply.cmd ${argv.join(' ')} (cwd ${relative(this.root, cwd) || '.'}, ${detached ? 'detached: no console' : 'a console of its own, hidden'})`)
      return this.hn._spawn(cmdExe(), ['/d', '/c', '.\\apply.cmd', ...argv], { cwd, detached, stdio: 'ignore', windowsHide: true, env }, 'apply.cmd')
    }
    if (this.twin === 'sh-on-another-system') {
      this.note(`spawn: ${this.bash} ./apply.sh ${argv.join(' ')} (uname ${this.hn.h.uname})`)
      return this.hn._spawn(this.bash, ['./apply.sh', ...argv], { cwd, detached: true, stdio: 'ignore', windowsHide: true, env }, 'apply.sh')
    }
    const shell = ev.shell ?? ['/bin/bash', '/usr/bin/bash', '/bin/sh'].find((p) => isExec(p)) ?? '/bin/sh'
    if (ev.exportedFunctions) {
      // The functions the script inherits, exported by a bash that then becomes the script's shell (exec keeps the pid).
      const defs = Object.entries(ev.exportedFunctions).map(([n, body]) => `${n}() { ${body}; }; export -f ${n};`).join(' ')
      this.note(`spawn: ${shell} ./apply.sh ${argv.join(' ')} with exported functions ${Object.keys(ev.exportedFunctions).join(', ')}`)
      return this.hn._spawn(this.bash, ['-c', `${defs} exec "$@"`, 'hrh', shell, './apply.sh', ...argv], { cwd, detached: true, stdio: 'ignore', env }, 'apply.sh')
    }
    this.note(`spawn: ${shell} ./apply.sh ${argv.join(' ')} (detached)`)
    return this.hn._spawn(shell, ['./apply.sh', ...argv], { cwd, detached: true, stdio: 'ignore', env }, 'apply.sh')
  }

  private outFile(): string {
    return join(this.dir, 'printed.txt')
  }

  private spawnStart(ev: CaseEvent, env: Record<string, string>): Spawned {
    const sf = join(this.root, this.scriptName)
    const out = this.outFile()
    fs.rmSync(out, { force: true })
    if (this.twin === 'cmd') {
      const arg = ev.run === 'check' ? ' /check' : ''
      this.note(`spawn: cmd.exe /d /c ""<root>\\${this.scriptName}"${arg} >"<out>" 2>&1" (a console of its own, hidden)`)
      return this.hn._spawn(cmdExe(), ['/d', '/c', `""${sf}"${arg} >"${out}" 2>&1"`], { cwd: this.cwdDir, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, env }, this.scriptName)
    }
    const args = ev.run === 'check' ? ['--check'] : []
    envSet(env, 'HRH_OUT', out)
    this.note(`spawn: exec "<root>/${this.scriptName}"${args.length ? ' --check' : ''} >out 2>&1, stub folder first on PATH`)
    envSet(env, 'HRH_STUBS', this.stubsForm)
    envSet(env, 'HRH_SF', sf)
    return this.hn._spawn(this.bash, ['-c', 'PATH="$HRH_STUBS:$PATH"; exec "$HRH_SF" "$@" >"$HRH_OUT" 2>&1', 'hrh', ...args], { cwd: this.cwdDir, detached: true, stdio: 'ignore', windowsHide: true, env }, this.scriptName)
  }

  /**
   * A parked run, judged as it stood at the park. bash: the mv stub's gate holds the script at its first out-move, and
   * the drive is read there. cmd: the move's own bounded retry holds it against the park holds, so the drive is polled
   * until it is the case's, and that first match is the snapshot judged; then the park holds are released and the held
   * artifact must reach updates/previous/ before the run is ended, so a script that gave the move up and stopped where
   * the case's drive happens to stand fails (T7.10 review M-3). Answers null when the park was never reached.
   */
  private async waitParked(s: Spawned, x: Expect, before: Snapshot): Promise<{ after: Snapshot; records: StartRecord[] } | null> {
    const got: { snap: { after: Snapshot; records: StartRecord[] } | null } = { snap: null }
    if (this.twin === 'cmd') {
      const probe = async (): Promise<boolean> => {
        const after = scan(this.root, this.linkless)
        const saved = this.problems.length
        await this.judge(x, before, after, [], 'running', 0, true)
        const ok = this.problems.length === saved
        this.problems.length = saved
        if (ok) got.snap = { after, records: this.readRecords() }
        return ok
      }
      const end = Date.now() + this.hn.opts.waitMs
      while (Date.now() < end && s.code === undefined && !(await probe())) await nap(25)
      if (s.code !== undefined) this.problems.push(`the parked script ended (exit ${s.code}) instead of waiting at the first out-move`)
      else if (got.snap) {
        const snap = got.snap
        const fresh = this.parkNames.filter((n) => !snap.after.nodes.has(`updates/previous/${n}`))
        await this.parkHolder?.release()
        this.note(`park: matched; hold released on ${this.parkNames.join(', ') || 'nothing'}`)
        // Polled until it arrives or the script has ended (after which nothing moves it), bounded by waitMs.
        const there = (): boolean => fresh.some((n) => fs.existsSync(this.abs(`updates/previous/${n}`)))
        await pollUntil(() => there() || s.code !== undefined, this.hn.opts.waitMs)
        const arrived = fresh.length > 0 && there()
        if (!arrived) this.problems.push(`park: the hold was released, and ${fresh.join(', ') || 'no held artifact'} never reached updates/previous/ (the script did not keep retrying its first out-move)`)
      }
    } else {
      const gate = join(this.dir, 'gate.started')
      const parked = await pollUntil(() => fs.existsSync(gate) || s.code !== undefined, this.hn.opts.waitMs)
      if (!parked || !fs.existsSync(gate)) this.problems.push('the script never reached the first out-move (the mv stub saw no move of a root artifact into updates/previous)')
      else got.snap = { after: scan(this.root, this.linkless), records: this.readRecords() }
      if (s.code !== undefined) this.problems.push(`the parked script ended (exit ${s.code}) instead of waiting at the first out-move`)
    }
    endChild(s)
    await waitExit(s, this.hn.opts.waitMs)
    return got.snap
  }

  /** The park holds of a cmd park row (released by waitParked once the drive matched) and the artifacts they hold. */
  private parkHolder: Holder | null = null
  private parkNames: string[] = []

  // --- what started ---------------------------------------------------------------------------------------------------

  private readRecords(): StartRecord[] {
    const out: StartRecord[] = []
    for (const f of fs.readdirSync(this.rec).sort()) {
      const file = join(this.rec, f)
      if (f.endsWith('.json')) {
        const r = JSON.parse(fs.readFileSync(file, 'utf8')) as StartRecord
        out.push({ ...r, file: f })
      } else if (f.endsWith('.rec')) {
        const r: StartRecord = { kind: 'app', argv: [], cwd: '', env: {}, file: f }
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
          const eq = line.indexOf('=')
          if (eq < 0) continue
          const k = line.slice(0, eq)
          const v = line.slice(eq + 1)
          if (k === 'kind') r.kind = v as StartRecord['kind']
          else if (k === 'exe') r.exe = v
          else if (k === 'cwd') r.cwd = v
          else if (k === 'cwdP') r.cwdP = v
          else if (k === 'arg') r.argv.push(v)
          else if (k === 'applyingExisted') r.applyingExisted = v === '1'
          else if (k === 'unset') r.env[v] = null
          else if (k.startsWith('env.')) r.env[k.slice(4)] = v
        }
        out.push(r)
      }
    }
    return out
  }

  /** The stand-in images (Windows) a live process holds: a started copy of node keeps its file from being opened to write. */
  private busyImages(): string[] {
    const busy: string[] = []
    const walk = (d: string): void => {
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(d, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of entries) {
        const a = join(d, e.name)
        if (e.isDirectory()) walk(a)
        else if (e.name.toLowerCase().endsWith('.exe')) {
          let st: fs.BigIntStats
          try {
            st = fs.statSync(a, { bigint: true })
          } catch {
            continue
          }
          if (this.hn._masterTagOf({ ino: st.ino, size: Number(st.size), mtime: Math.round(Number(st.mtimeMs) / 1000) }, this.linkless) === null) continue
          try {
            fs.closeSync(fs.openSync(a, 'r+'))
          } catch {
            busy.push(a)
          }
        }
      }
    }
    walk(this.root)
    return busy
  }

  /**
   * The live processes of this step's run on POSIX, the script's own included: every process whose environment carries
   * this run's HRH_REC (each one the script started inherits it, and a recorder needs it to record): Linux by
   * /proc/<pid>/environ, macOS by `ps -E`. A process is the run's by that mark, never by a number alone.
   */
  private posixRunPids(): number[] {
    const mark = `HRH_REC=${this.rec}`
    const pids: number[] = []
    if (process.platform === 'linux') {
      for (const name of fs.readdirSync('/proc')) {
        if (/^\d+$/.test(name) && Number(name) !== process.pid && this.carriesMark(Number(name))) pids.push(Number(name))
      }
    } else {
      // macOS: `ps -E` appends each process's environment to its command (the processes of this user, which the run's are).
      const r = spawnSync('ps', ['-E', '-ww', '-ax', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      for (const line of (r.stdout ?? '').split('\n')) {
        const m = /^\s*(\d+)\s(.*)$/.exec(line)
        if (!m || Number(m[1]) === process.pid) continue
        const at = m[2].indexOf(` ${mark}`)
        if (at >= 0 && /^(\s|$)/.test(m[2].slice(at + 1 + mark.length))) pids.push(Number(m[1]))
      }
    }
    return pids
  }

  /** Whether the live process `pid` carries this run's HRH_REC (POSIX), read again just before it is killed. */
  private carriesMark(pid: number): boolean {
    const mark = `HRH_REC=${this.rec}`
    if (process.platform === 'linux') {
      let env: Buffer
      try {
        env = fs.readFileSync(`/proc/${pid}/environ`)
      } catch {
        return false
      }
      const want = Buffer.from(`${mark}\0`)
      for (let at = env.indexOf(want); at >= 0; at = env.indexOf(want, at + 1)) if (at === 0 || env[at - 1] === 0) return true
      return false
    }
    const r = spawnSync('ps', ['-E', '-ww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8' })
    const line = (r.stdout ?? '').trim()
    const at = line.indexOf(` ${mark}`)
    return at >= 0 && /^(\s|$)/.test(line.slice(at + 1 + mark.length))
  }

  /** When this step's script ended, from its tracked child process (null while Node still holds it as running). */
  private scriptEnd(): number | null {
    const s = this.script
    if (!s) return null
    return s.code === undefined ? null : s.endedAt ?? Date.now()
  }

  /** This step's script, as spawned (its tracked child process). */
  private script: Spawned | null = null

  /**
   * Waits until every process of the run has ended (T7.10 review M-1: "nothing started" and "exactly one start" are
   * judged only then, never after a fixed time), bounded by waitMs; then reads the records of what started. What still
   * runs at the bound is ended only when it is provably the run's (re-check N-1), and named in the log (review m-7).
   * Windows: `Harness._settleRun` (the script's tracked child, its children made before it ended and theirs, stand-in
   * images held). POSIX: the processes that carry this run's HRH_REC, each checked again just before its kill, which ends
   * that process alone.
   */
  private async collectStarts(): Promise<StartRecord[]> {
    if (process.platform === 'win32') {
      const r = await this.hn._settleRun({ pid: this.scriptPid, startMs: this.runStart, endMs: () => this.scriptEnd(), images: () => (this.twin === 'cmd' ? this.busyImages() : []) }, this.hn.opts.waitMs)
      for (const n of r.notes) this.note(n)
    } else {
      let pids = this.posixRunPids()
      const end = Date.now() + this.hn.opts.waitMs
      while (pids.length > 0 && Date.now() < end) {
        await nap(25)
        pids = this.posixRunPids()
      }
      const killed: number[] = []
      for (const p of pids) {
        if (!this.carriesMark(p)) continue
        try {
          process.kill(p, 'SIGKILL')
          killed.push(p)
        } catch {
          // gone already
        }
      }
      if (killed.length > 0) this.note(`still running ${this.hn.opts.waitMs} ms after the script's end, ended (this run's HRH_REC checked): ${killed.join(', ')}`)
    }
    const recs = this.readRecords()
    for (const r of recs) this.note(`started: ${r.kind} ${r.exe ?? ''} argv=${JSON.stringify(r.argv)} cwd=${r.cwd}`)
    return recs
  }

  // --- judging ----------------------------------------------------------------------------------------------------------

  private twinKey(): 'cmd' | 'sh' | 'command' {
    return this.twin === 'sh-on-another-system' ? 'sh' : this.twin
  }

  private eol(): string {
    return this.twin === 'cmd' ? '\r\n' : '\n'
  }

  /** The regex of one expected update.log line (schema.md "The expected end": up to its time field). */
  private logLineRe(text: string, bash: { nAtLeast?: number }): { re: RegExp; nAtLeast?: number } {
    const t = text.replace(/\{os\}/g, this.os).replace(/\{wait0\}/g, this.twin === 'cmd' ? 'attempts=<n>' : 's=0').replace(/\{wait\}/g, this.twin === 'cmd' ? 'attempts=<n>' : 's=<n>')
    const body = escapeRe(t).replace(/<n>/g, '([0-9]+)')
    const time = this.twin === 'cmd' ? ' d="[^"\\r\\n]*"' : ' t=[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z'
    return { re: new RegExp(`^${body}${time}$`), nAtLeast: this.twin === 'cmd' ? undefined : bash.nAtLeast }
  }

  /** The lines appended (each an empty line then the line, the twin's line end), or a problem. */
  private appended(rel: string, before: Snapshot, after: Snapshot): { lines: string[] | null; problem?: string } {
    const b = before.bytes.get(rel) ?? Buffer.alloc(0)
    const a = after.bytes.get(rel) ?? (after.nodes.has(rel) ? null : Buffer.alloc(0))
    if (a === null) return { lines: null, problem: `${rel} could not be read afterwards` }
    if (!a.subarray(0, b.length).equals(b)) return { lines: null, problem: `${rel}: the bytes before the run were changed, not appended to` }
    const tail = a.subarray(b.length).toString('latin1')
    if (tail === '') return { lines: [] }
    const eol = this.eol()
    const frame = new RegExp(`^(?:${escapeRe(eol)}([^\\r\\n]*)${escapeRe(eol)})+$`)
    if (!frame.test(tail)) return { lines: null, problem: `${rel}: the appended bytes are not (line end, line, line end) frames in the twin's line end: ${show(tail)}` }
    const lines: string[] = []
    const each = new RegExp(`${escapeRe(eol)}([^\\r\\n]*)${escapeRe(eol)}`, 'g')
    for (const m of tail.matchAll(each)) lines.push(m[1])
    return { lines }
  }

  private judgeLog(entries: LogEntry[], before: Snapshot, after: Snapshot, rel: string): void {
    const { lines, problem } = this.appended(rel, before, after)
    if (problem) {
      this.problems.push(`log: ${problem}`)
      return
    }
    if (entries.length === 0) {
      if (lines && lines.length > 0) this.problems.push(`log: nothing may be appended, got ${show(lines.join(' | '))}`)
      if (!before.nodes.has(rel) && after.nodes.has(rel)) this.problems.push(`log: ${rel} was created`)
      return
    }
    const got = lines ?? []
    type Want = { re: RegExp; nAtLeast?: number; text: string }
    const groups: Want[][] = entries.map((e) => {
      if (typeof e === 'string') return [{ ...this.logLineRe(e, {}), text: e }]
      if ('anyOrder' in e) return e.anyOrder.map((l) => ({ ...this.logLineRe(l, {}), text: l }))
      const key = this.twinKey()
      const text = e.byTwin[key] ?? (key !== 'cmd' ? e.byTwin.bash : undefined)
      if (text === undefined) throw new Error(`log byTwin has no entry for ${key}`)
      return [{ ...this.logLineRe(text, { nAtLeast: e.nAtLeast }), text }]
    })
    const want = groups.flat()
    const strip = (l: string): string => l.replace(/ (d="[^"]*"|t=\S*)$/, '')
    if (got.length !== want.length) {
      this.problems.push(`log: ${want.length} lines expected, ${got.length} appended:\n      expected: ${want.map((w) => w.text).join('\n                ')}\n      appended: ${got.map(strip).join('\n                ')}`)
      return
    }
    let i = 0
    for (const g of groups) {
      const slice = got.slice(i, i + g.length)
      const used = new Set<number>()
      for (const w of g) {
        const k = slice.findIndex((l, j) => !used.has(j) && w.re.test(l))
        if (k < 0) {
          this.problems.push(`log line ${i + 1}: expected ${show(w.text)} (${w.re.source}), appended ${show(slice.map(strip).join(' | '))}`)
          continue
        }
        used.add(k)
        if (w.nAtLeast !== undefined) {
          const n = Number(w.re.exec(slice[k])?.[1] ?? '-1')
          if (n < w.nAtLeast) this.problems.push(`log line ${i + 1}: ${show(slice[k])} counts ${n}, at least ${w.nAtLeast} expected`)
        }
      }
      i += g.length
    }
  }

  private judgeLastResult(entries: LastResultEntry[], before: Snapshot, after: Snapshot): void {
    const rel = 'updates/last-result.txt'
    const { lines, problem } = this.appended(rel, before, after)
    if (problem) {
      this.problems.push(`lastResult: ${problem}`)
      return
    }
    const got = lines ?? []
    if (entries.length === 0 && !before.nodes.has(rel) && after.nodes.has(rel)) this.problems.push(`lastResult: ${rel} was created`)
    if (got.length !== entries.length) {
      this.problems.push(`lastResult: ${entries.length} lines expected, ${got.length} appended: ${show(got.join(' | '))}`)
      return
    }
    entries.forEach((e, i) => {
      const text = typeof e === 'string' ? e : e.line
      const token = this.c.tokenIs ? escapeRe(this.c.tokenIs) : '[0-9]{3,15}'
      const re = new RegExp(`^${escapeRe(text).replace(/<token>/g, token)}$`)
      if (!re.test(got[i])) this.problems.push(`lastResult line ${i + 1}: expected ${show(text)}${this.c.tokenIs ? ` (token ${this.c.tokenIs})` : ''}, appended ${show(got[i])}`)
    })
  }

  /** The bytes a stand-in tag has on this twin (null: a startable Windows stand-in, judged by its file id). */
  private standBytes(tag: string): Buffer | null {
    const known = this.stands.get(tag)
    if (known?.master) return null
    if (known?.bytes) return known.bytes
    const spec = this.standSpec(tag)
    if (this.startable(spec) && this.twin === 'cmd') return null
    if (spec.kind === 'app' && this.startable(spec)) return Buffer.from(bashRecorder(tag, 'app'))
    if (spec.kind === 'app-folder') return Buffer.from(bashRecorder(tag, 'app'))
    if (spec.kind === 'apply-recorder') return Buffer.from(this.twin === 'cmd' ? CMD_APPLY_RECORDER(tag) : BASH_APPLY_RECORDER(tag))
    if (spec.kind === 'program') return Buffer.from(bashRecorder(tag, 'trap'))
    return this.plainBytes(tag, spec)
  }

  private judgeIs(rel: string, tag: string, x: boolean | undefined, after: Snapshot): void {
    const spec = this.standSpec(tag)
    const node = after.nodes.get(rel)
    if (!node) {
      this.problems.push(`after ${rel}: missing, expected stand-in ${tag}`)
      return
    }
    if (spec.kind === 'app-folder') {
      const bin = relative(this.root, this.appFolderBinary(this.abs(rel))).split(sep).join('/')
      const b = after.bytes.get(bin)
      if (node.kind !== 'dir' || !b || !b.equals(this.standBytes(tag) ?? Buffer.alloc(0))) this.problems.push(`after ${rel}: not the folder of stand-in ${tag}`)
      return
    }
    if (node.kind !== 'file') {
      this.problems.push(`after ${rel}: a ${node.kind}, expected stand-in ${tag}`)
      return
    }
    const bytes = this.standBytes(tag)
    if (bytes === null) {
      // The tag's own file: a hard link to its master (the same id), or, on a volume without hard links, a copy with the
      // master's size and modification time (a move keeps both; so does a copy, whose leftover source the tree checks
      // catch: T7.10 review M-4).
      const found = this.hn._masterTagOf(node, this.linkless)
      if (found !== tag) {
        this.problems.push(`after ${rel}: expected stand-in ${tag}, found ${found ? `stand-in ${found}` : this.linkless ? 'another file (not the size and time of any stand-in)' : 'another file (a copy, not the moved stand-in)'}`)
      }
    } else {
      const b = after.bytes.get(rel)
      if (!b || !b.equals(bytes)) {
        const other = [...this.stands.entries()].find(([, v]) => v.bytes && b && v.bytes.equals(b))?.[0]
        this.problems.push(`after ${rel}: expected stand-in ${tag}, found ${other ? `stand-in ${other}` : show(b ?? '(unreadable)')}`)
      }
    }
    if (x && (this.twin === 'sh' || this.twin === 'command') && (node.mode & 0o111) === 0) this.problems.push(`after ${rel}: no execute bit`)
  }

  private linesRe(lines: string[], eol: PathExpect['eol']): RegExp {
    const e = eolOf(this.twin, eol)
    return new RegExp(`^${lines.map((l) => escapeRe(fillText(l, this.values)).replace(/<token>/g, '[0-9]{3,15}') + escapeRe(e)).join('')}$`)
  }

  private judgeAfter(after: After | undefined, before: Snapshot, now: Snapshot, pickedRel: string | null): void {
    if (!after) return
    const covered: string[] = []
    const paths = Object.entries(after.paths ?? {}).map(([p, e]) => [this.p(p), e] as const)
    for (const [rel, e] of paths) {
      covered.push(rel)
      const node = now.nodes.get(rel)
      if (e.bashOwner) {
        if (this.twin !== 'sh' && this.twin !== 'command') continue
        this.judgeBashOwner(rel, now)
        continue
      }
      if (e.absent) {
        if (node) this.problems.push(`after ${rel}: expected absent, found a ${node.kind}`)
        continue
      }
      if (e.is) {
        this.judgeIs(rel, e.is, e.x, now)
        continue
      }
      if (!node) {
        this.problems.push(`after ${rel}: missing`)
        continue
      }
      if (e.dir) {
        if (node.kind !== 'dir') this.problems.push(`after ${rel}: a ${node.kind}, expected a folder`)
        continue
      }
      if (e.empty) {
        if (node.kind !== 'file' || node.size !== 0) this.problems.push(`after ${rel}: expected an empty file, found ${node.kind} of ${node.size} bytes`)
        continue
      }
      if (e.unchanged) {
        const was = before.nodes.get(rel)
        if (!was || was.kind !== node.kind || was.sum !== node.sum) this.problems.push(`after ${rel}: changed (expected unchanged)${now.bytes.get(rel) ? `: ${show(now.bytes.get(rel) ?? '')}` : ''}`)
        continue
      }
      const b = now.bytes.get(rel)
      if (e.text !== undefined) {
        if (!b || !b.equals(Buffer.from(fillText(e.text, this.values), 'utf8'))) this.problems.push(`after ${rel}: expected ${show(e.text)}, found ${show(b ?? '(unreadable)')}`)
        continue
      }
      if (e.lines !== undefined) {
        if (!b || !this.linesRe(e.lines, e.eol).test(b.toString('latin1'))) this.problems.push(`after ${rel}: expected lines ${show(e.lines.join(' | '))} (${e.eol}), found ${show(b ?? '(unreadable)')}`)
        continue
      }
    }
    const unstated = (after.unstated ?? []).map((p) => this.p(p))
    const mayExist = (after.mayExist ?? []).map((p) => this.p(p))
    const aside = (rel: string, list: string[]): boolean => list.some((p) => rel === p || rel.startsWith(`${p}/`))
    for (const [dirRel, names] of Object.entries(after.only ?? {})) {
      const d = this.p(dirRel)
      // From the snapshot judged, never the live folder: a park's snapshot is older than the drive (T7.10 review M-3).
      if (d && now.nodes.get(d)?.kind !== 'dir') {
        this.problems.push(`after only ${d}: no such folder`)
        continue
      }
      const prefix = d ? `${d}/` : ''
      const listed = [...now.nodes.keys()].filter((r) => r.startsWith(prefix) && !r.slice(prefix.length).includes('/')).map((r) => r.slice(prefix.length))
      const want = names.map((n) => this.p(n))
      const real = listed.filter((n) => !n.startsWith('._') && n !== '.DS_Store' && !aside(d ? `${d}/${n}` : n, [...unstated, ...mayExist]))
      const extra = real.filter((n) => !want.includes(n))
      const missing = want.filter((n) => !real.includes(n))
      if (extra.length + missing.length > 0) this.problems.push(`after only ${d || '(root)'}: ${extra.length ? `extra ${JSON.stringify(extra)}` : ''}${extra.length && missing.length ? ', ' : ''}${missing.length ? `missing ${JSON.stringify(missing)}` : ''}`)
    }
    if (after.rest === 'unchanged') {
      for (const [rel, was] of before.nodes) {
        if (aside(rel, covered) || aside(rel, unstated) || (pickedRel && aside(rel, [pickedRel]))) continue
        if (rel === 'updates/update.log' || rel === 'updates/last-result.txt') continue // appended to, judged by log and lastResult
        const node = now.nodes.get(rel)
        if (!node) this.problems.push(`rest: ${rel} is gone`)
        else if (node.kind !== was.kind || node.sum !== was.sum) this.problems.push(`rest: ${rel} changed${now.bytes.get(rel) ? ` to ${show(now.bytes.get(rel) ?? '')}` : ''}`)
      }
    }
  }

  private judgeBashOwner(rel: string, now: Snapshot): void {
    const b = now.bytes.get(rel)
    if (!b) {
      this.problems.push(`after ${rel}: no owner file`)
      return
    }
    const lines = b.toString('latin1').split('\n')
    if (lines[lines.length - 1] !== '') this.problems.push(`after ${rel}: does not end in LF`)
    const seen = new Map<string, string>()
    for (const l of lines.slice(0, -1)) {
      const m = /^(\S+) (.*)$/.exec(l)
      if (!m) {
        this.problems.push(`after ${rel}: line ${show(l)} is no "key value"`)
        continue
      }
      if (seen.has(m[1])) this.problems.push(`after ${rel}: ${m[1]} twice`)
      seen.set(m[1], m[2])
    }
    const pid = seen.get('pid')
    if (!pid || !/^\d+$/.test(pid) || Number(pid) !== this.scriptPid) this.problems.push(`after ${rel}: pid ${pid} is not the script's own process ${this.scriptPid}`)
    if (seen.get('os') !== this.os) this.problems.push(`after ${rel}: os ${seen.get('os')} (expected ${this.os})`)
    if (!/^\d+$/.test(seen.get('boot') ?? '')) this.problems.push(`after ${rel}: boot ${seen.get('boot')} is not decimal`)
    if (!(seen.get('lstart') ?? '').trim()) this.problems.push(`after ${rel}: no lstart`)
    for (const k of seen.keys()) if (!['pid', 'os', 'boot', 'lstart'].includes(k)) this.problems.push(`after ${rel}: unknown key ${k}`)
  }

  private scriptPid = -1

  /**
   * Two paths name the same file or folder: `..` resolved, case folded on Windows, then through realpath (short names
   * expanded, macOS /var as /private/var). For a started path and a working folder only; the two variables are compared
   * without realpath (judgeEnv, T7.10 review m-4).
   */
  private samePath(a: string, b: string): boolean {
    const ra = resolve(a)
    const rb = resolve(b)
    if (process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb) return true
    try {
      const fa = fs.realpathSync.native(ra)
      const fb = fs.realpathSync.native(rb)
      return process.platform === 'win32' ? fa.toLowerCase() === fb.toLowerCase() : fa === fb
    } catch {
      return false
    }
  }

  /** The two variables of drive.json `startedEnv` (and of `startedEnv` in an expect), judged per the schema. */
  private judgeEnv(r: StartRecord, what: string): void {
    const root = r.env.HILBERTRAUM_DRIVE_ROOT
    const man = r.env.HILBERTRAUM_MANIFESTS_DIR
    if (this.twin === 'cmd') {
      if (this.journal) {
        // The record names cmd's root %~dp0..\..\ without saying its .. parts are resolved: compared after resolving, the
        // one trailing backslash required (journal-states/drive.json startedEnv.root; T7.0b report-3). Resolved and case
        // folded only, never through realpath: release 1 compares roots after path.resolve alone (record 5.4), and %~dp0
        // keeps the spelling the script was started by, so a short-name or linked spelling is a different root (T7.10
        // review m-4).
        const sameRoot = (p: string): boolean => resolve(p).toLowerCase() === resolve(this.root).toLowerCase()
        if (root === null || root === undefined || !root.endsWith('\\') || root.endsWith('\\\\') || !sameRoot(root)) {
          this.problems.push(`${what}: HILBERTRAUM_DRIVE_ROOT ${show(root ?? '(unset)')} is not the root with one trailing backslash`)
        }
        const tail = '\\model-manifests'
        if (man === null || man === undefined || !man.endsWith(tail) || man.endsWith(`\\${tail}`) || !sameRoot(man.slice(0, -tail.length))) {
          this.problems.push(`${what}: HILBERTRAUM_MANIFESTS_DIR ${show(man ?? '(unset)')} is not <root>\\model-manifests`)
        }
      } else {
        if (root !== `${this.root}\\`) this.problems.push(`${what}: HILBERTRAUM_DRIVE_ROOT ${show(root ?? '(unset)')}, expected ${show(`${this.root}\\`)}`)
        if (man !== `${this.root}\\model-manifests`) this.problems.push(`${what}: HILBERTRAUM_MANIFESTS_DIR ${show(man ?? '(unset)')}, expected ${show(`${this.root}\\model-manifests`)}`)
      }
      return
    }
    const want = this.bashRoot
    if (root !== want) this.problems.push(`${what}: HILBERTRAUM_DRIVE_ROOT ${show(root ?? '(unset)')}, expected ${show(want)}`)
    if (man !== `${want}/model-manifests`) this.problems.push(`${what}: HILBERTRAUM_MANIFESTS_DIR ${show(man ?? '(unset)')}, expected ${show(`${want}/model-manifests`)}`)
  }

  /** The root as the bash twin names it: apply.sh `cd "$(dirname "$0")/../.." && pwd`, a start file `cd "$(dirname "$0")" && pwd`. */
  private bashRoot = ''

  private computeBashRoot(ev: CaseEvent, env: Record<string, string>): void {
    if (this.twin === 'cmd') return
    if (this.journal) {
      const cwd = ev.cwd ? this.abs(this.p(ev.cwd)) : this.abs('updates/applying')
      if (!fs.existsSync(cwd)) return
      const r = spawnSync(this.bash, ['-c', 'cd "$(dirname "$1")/../.." && pwd', 'hrh', './apply.sh'], { cwd, env, encoding: 'utf8', windowsHide: true })
      this.bashRoot = (r.stdout ?? '').replace(/\n$/, '')
    } else {
      const r = spawnSync(this.bash, ['-c', 'cd "$(dirname "$HRH_SF")" && pwd'], { cwd: this.cwdDir, env: { ...env, HRH_SF: join(this.root, this.scriptName) }, encoding: 'utf8', windowsHide: true })
      this.bashRoot = (r.stdout ?? '').replace(/\n$/, '')
    }
  }

  private startedOf(x: Expect): StartedOne | null {
    const s = x.started
    if (s === undefined || s === null) return null
    if ('byTwin' in s) {
      const key = this.twinKey()
      return s.byTwin[key] ?? null
    }
    return s
  }

  private judgeStarted(x: Expect, records: StartRecord[], pickedRel: string | null): void {
    const want = this.startedOf(x)
    const apps = records.filter((r) => r.kind === 'app' || r.kind === 'open')
    const applies = records.filter((r) => r.kind === 'apply')
    const traps = records.filter((r) => r.kind === 'trap')
    for (const t of traps) this.problems.push(`started: a planted program ran: ${t.exe}`)
    if (want === null) {
      if (apps.length + applies.length > 0) this.problems.push(`started: nothing may start, but ${records.map((r) => `${r.kind} ${r.exe ?? JSON.stringify(r.argv)}`).join(', ')} did`)
      return
    }
    if (want.apply) {
      if (apps.length > 0) this.problems.push(`started: only the apply may start, but an app did: ${apps.map((r) => r.exe).join(', ')}`)
      if (applies.length !== 1) {
        this.problems.push(`started: the apply script started ${applies.length} times (once expected)`)
        return
      }
      const r = applies[0]
      if (JSON.stringify(r.argv) !== JSON.stringify(want.apply)) this.problems.push(`started: the apply's arguments ${JSON.stringify(r.argv)}, expected ${JSON.stringify(want.apply)}`)
      const cwd = this.abs(this.p(want.cwd ?? 'updates/applying'))
      if (!this.samePath(r.cwdP ?? r.cwd, cwd) && !this.samePath(r.cwd, cwd)) this.problems.push(`started: the apply ran in ${show(r.cwd)}, expected ${want.cwd}`)
      return
    }
    if (applies.length > 0) this.problems.push(`started: an apply started (${JSON.stringify(applies[0].argv)}), not expected`)
    if (apps.length !== 1) {
      this.problems.push(`started: ${apps.length} starts (exactly one expected): ${apps.map((r) => r.exe).join(', ')}`)
      return
    }
    const r = apps[0]
    if (want.open) {
      if (r.kind !== 'open') this.problems.push(`started: ${r.exe} started directly, expected ${want.open} handed to open`)
      else if (r.argv.length !== 1 || !this.samePath(r.argv[0], this.abs(this.p(want.open)))) this.problems.push(`started: open got ${JSON.stringify(r.argv)}, expected <root>/${want.open}`)
    } else {
      const rel = want.picked ? pickedRel : this.p(want.app ?? want.artifact ?? '')
      if (rel === null) {
        this.problems.push('started: the picked entry is unknown')
        return
      }
      if (r.kind !== 'app') this.problems.push(`started: handed to open, expected ${rel} started`)
      this.judgeStartedPath(r, rel)
    }
    if (want.env === 'root') this.judgeEnv(r, `started ${r.exe}`)
    if (this.journal) {
      // Whatever is started runs in the root, only after applying/ is gone (schema.md `started`; the CE-1 rule).
      if (!this.samePath(r.cwdP ?? r.cwd, this.root) && !this.samePath(r.cwd, this.root)) this.problems.push(`started: working folder ${show(r.cwd)}, expected the drive root`)
      if (r.applyingExisted !== false) this.problems.push('started: updates/applying still existed when the app started (the CE-1 rule)')
      if (x.startedEnv) this.judgeStartedEnv(r, x.startedEnv)
    }
  }

  /** The .command's unpack caches present before this step's start (folder names under $HOME/Library/Caches/HilbertRaum). */
  private cachesBefore = new Set<string>()

  /** Whether a start of the zip `rel` unpacks it: its cache folder (the zip's name less `.zip`) was missing before. */
  private unpacks(rel: string): boolean {
    return /\.zip$/i.test(rel) && !this.cachesBefore.has(basename(rel).replace(/\.zip$/i, ''))
  }

  /** The zip the case expects this start to run (at the root, picked by rule 2, or in place), or null. */
  private startedZip(x: Expect, pickedRel: string | null): string | null {
    const want = this.startedOf(x)
    if (!want) return null
    const rel = want.picked ? pickedRel : want.app !== undefined ? this.p(want.app) : null
    return rel !== null && /\.zip$/i.test(rel) ? rel : null
  }

  private judgeStartedPath(r: StartRecord, rel: string): void {
    const exe = r.exe ?? ''
    if (!this.journal && this.twin === 'command' && /\.zip$/i.test(rel)) {
      // The .command runs a zip from $HOME's cache, unpacking it there first (one ditto call, the harness's stub) exactly
      // when its cache folder was missing before this start (start-file-cases/schema.md `printed`; T7.10 review B-3).
      const ditto = fs.existsSync(join(this.rec, 'ditto.log')) ? fs.readFileSync(join(this.rec, 'ditto.log'), 'utf8').split('\n').filter(Boolean) : []
      const want = this.unpacks(rel) ? [`${this.bashRoot}/${rel}`] : []
      if (JSON.stringify(ditto) !== JSON.stringify(want)) this.problems.push(`started: ditto unpacked ${JSON.stringify(ditto)}, expected ${want.length ? `<root>/${rel}` : 'nothing (its cache was there)'}`)
      if (!exe.includes(`/Library/Caches/HilbertRaum/${basename(rel).replace(/\.zip$/i, '')}/`)) this.problems.push(`started: ${exe} is not the cached bundle's binary of ${basename(rel)}`)
      return
    }
    if (!this.journal && this.twin === 'command' && /\.app$/.test(rel)) {
      const bin = `${this.bashRoot}/${rel}/Contents/MacOS/${basename(rel).replace(/\.app$/, '')}`
      if (exe !== bin) this.problems.push(`started: ${show(exe)}, expected the bundle's binary ${show(bin)}`)
      return
    }
    if (this.twin === 'cmd') {
      if (!this.samePath(exe, this.abs(rel))) this.problems.push(`started: ${show(exe)}, expected <root>\\${rel.split('/').join('\\')}`)
      return
    }
    const want = this.journal ? this.abs(rel) : `${this.bashRoot}/${rel}`
    if (!(this.journal ? this.samePath(exe, want) : exe === want)) this.problems.push(`started: ${show(exe)}, expected ${show(want)}`)
  }

  private judgeStartedEnv(r: StartRecord, se: NonNullable<Expect['startedEnv']>): void {
    for (const v of se.unset ?? []) if (r.env[v] !== null && r.env[v] !== undefined) this.problems.push(`startedEnv: ${v} is set (${show(r.env[v] ?? '')})`)
    for (const [v, under] of Object.entries(se.noEntryUnder ?? {})) {
      const folder = fillText(under, this.values)
      const entries = (r.env[v] ?? '').split(':').filter(Boolean)
      const bad = entries.filter((e) => e === folder || e.startsWith(`${folder}/`))
      if (bad.length) this.problems.push(`startedEnv: ${v} keeps ${JSON.stringify(bad)} under ${folder}`)
    }
    for (const [v, kept] of Object.entries(se.kept ?? {})) {
      const entries = (r.env[v] ?? '').split(':')
      for (const k of kept) if (!entries.includes(k)) this.problems.push(`startedEnv: ${v} lost ${k}`)
    }
  }

  /** rule 2's pick=first: which of `oneOf` moved to the root, and which the host lists first. */
  private judgePick(pick: NonNullable<Expect['pick']>, before: Snapshot, after: Snapshot): string | null {
    const cands = pick.oneOf.map((p) => this.p(p))
    const moved = cands.filter((p) => before.nodes.has(p) && !after.nodes.has(p) && after.nodes.has(basename(p)))
    if (moved.length !== 1) {
      this.problems.push(`pick: ${moved.length} of ${JSON.stringify(cands)} moved to the root (exactly one expected)`)
      return null
    }
    // The host's listing order was read before the start (`pickOrder`): the start moves the picked entry away.
    const order = this.pickOrder ?? []
    const first = order[0] ?? null
    if (first !== null && first !== moved[0]) this.problems.push(`pick: ${moved[0]} moved, but this host lists ${first} first (record 5.6 "Rule 2 as text")`)
    const byName = [...cands].sort()
    if (order.join('\n') === byName.join('\n') && first !== this.p(pick.byNameOrder)) this.problems.push(`pick: the host lists in name order, yet its first is not byNameOrder ${pick.byNameOrder}`)
    return basename(moved[0])
  }

  /** `cands` (paths in one folder) in the order the twin's glob lists that folder on this host: cmd's for, bash's glob. */
  private listingOrder(cands: string[]): string[] {
    const folder = dirname(cands[0]).split(sep).join('/')
    let names: string[] = []
    if (this.twin === 'cmd') names = fs.readdirSync(this.abs(folder))
    else {
      const r = spawnSync(this.bash, ['-c', 'cd "$HRH_A1" && for f in *; do printf "%s\\n" "$f"; done'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HRH_A1: this.abs(folder) } })
      names = (r.stdout ?? '').split('\n')
    }
    return names.map((n) => `${folder}/${n}`).filter((p) => cands.includes(p))
  }

  private pickOrder: string[] | null = null

  private judgeExit(x: Expect, exit: number | null | 'timeout' | 'running'): void {
    if (x.exit === undefined) return
    const want = typeof x.exit === 'number' ? x.exit : x.exit.byTwin[this.twinKey()]
    if (want === undefined) return
    if (exit !== want) this.problems.push(`exit: ${String(exit)}, expected ${want}`)
  }

  // --- printed ----------------------------------------------------------------------------------------------------------

  private listed: { apps: string[]; app: string | null; appIsFolder: boolean } = { apps: [], app: null, appIsFolder: false }

  /**
   * The artifacts today's root glob lists, in the host's order (today-lines.json placeholders {app}, {apps}), read before
   * the start: cmd's `for` lists the folder's own order (NTFS: name order), bash's glob its sorted order.
   */
  private listedApps(before: Snapshot): { apps: string[]; app: string | null; appIsFolder: boolean } {
    if (this.twin === 'cmd') {
      const apps = fs.readdirSync(this.root).filter((n) => /^hilbertraum-.*-portable\.exe$/i.test(n) && before.nodes.get(n)?.kind === 'file')
      return { apps, app: apps[0] ?? null, appIsFolder: false }
    }
    const glob = this.twin === 'sh' ? 'for f in HilbertRaum-*.AppImage; do [ -f "$f" ] && printf "%s\\n" "$f"; done' : 'for f in *.app HilbertRaum-*-mac-arm64.app.zip; do [ -e "$f" ] && printf "%s\\n" "$f"; done'
    const r = spawnSync(this.bash, ['-c', `cd "$HRH_A1" && ${glob}; true`], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HRH_A1: this.root } })
    const apps = (r.stdout ?? '').split('\n').filter(Boolean)
    if (this.twin === 'sh') return { apps, app: apps[0] ?? null, appIsFolder: false }
    const folder = apps.find((n) => n.endsWith('.app') && before.nodes.get(n)?.kind === 'dir')
    const zip = apps.find((n) => n.endsWith('.zip') && before.nodes.get(n)?.kind === 'file')
    return { apps, app: folder ?? zip ?? null, appIsFolder: folder !== undefined }
  }

  private async expectedPrinted(items: Printed[], before: Snapshot, x: Expect, pickedRel: string | null): Promise<Buffer> {
    const today = loadToday()
    const key = this.twinKey()
    const eol = Buffer.from(this.eol())
    const parts: Buffer[] = []
    const { apps, app, appIsFolder } = this.listed
    const rootText = this.twin === 'cmd' ? this.root : this.bashRoot
    const enc = async (s: string): Promise<Buffer> => (this.twin === 'cmd' ? this.hn.cmdBytes(s) : Buffer.from(s, 'utf8'))
    const fill = async (line: string): Promise<Buffer[]> => {
      if (line.includes('{apps}')) return Promise.all(apps.map(async (a) => Buffer.concat([await enc(line.replace('{apps}', a)), eol])))
      if (line.includes('{app}') && app === null) throw new Error('a template names {app}, but the root holds no artifact')
      const pieces = line.split('{root}')
      const bufs: Buffer[] = []
      for (const [i, piece] of pieces.entries()) {
        if (i > 0) bufs.push(await enc(rootText))
        bufs.push(await enc(piece.replace('{app}', app ?? '')))
      }
      return [Buffer.concat([...bufs, eol])]
    }
    for (const item of items) {
      if (typeof item === 'string') parts.push(Buffer.from(item, 'latin1'), eol)
      else if ('today' in item) {
        const variants = today.markers[item.today]?.[key]
        if (!variants) throw new Error(`today-lines.json has no ${item.today} for ${key}`)
        const v = variants.length === 1 ? variants[0] : variants.find((t) => t.when === (appIsFolder ? 'app-folder' : 'zip'))
        if (!v) throw new Error(`today-lines.json: no variant of ${item.today} fits`)
        for (const l of v.lines) parts.push(...(await fill(l)))
      } else if ('pause' in item) {
        if (this.twin === 'cmd') parts.push(await this.hn._pausePrompt(), eol)
      } else if ('verbatim' in item) {
        parts.push(before.bytes.get(this.p(item.verbatim)) ?? Buffer.alloc(0))
      }
    }
    // The .command's unpack line, after every listed item, exactly when the start runs a zip whose cache folder was missing
    // before it (today-lines.json afterListed; start-file-cases/schema.md `printed`; T7.10 review B-3).
    const zip = this.startedZip(x, pickedRel)
    for (const t of today.afterListed[key] ?? []) {
      if (t.when === 'zip-without-cache' && zip !== null && this.unpacks(zip)) for (const l of t.lines) parts.push(...(await fill(l)))
    }
    return Buffer.concat(parts)
  }

  private async judgePrinted(x: Expect, before: Snapshot, pickedRel: string | null): Promise<void> {
    if (x.printed === undefined) return
    const got = fs.existsSync(this.outFile()) ? fs.readFileSync(this.outFile()) : Buffer.alloc(0)
    const want = await this.expectedPrinted(x.printed, before, x, pickedRel)
    if (!got.equals(want)) {
      const lines = (b: Buffer): string[] => b.toString('latin1').split(this.eol())
      const g = lines(got)
      const w = lines(want)
      const at = g.findIndex((l, i) => l !== w[i])
      this.problems.push(`printed: differs at line ${at + 1}: expected ${show(w[at] ?? '(end)')}, printed ${show(g[at] ?? '(end)')}\n      expected all: ${show(want)}\n      printed all:  ${show(got)}`)
    }
  }

  // --- the whole judgment -------------------------------------------------------------------------------------------------

  async judge(x: Expect, before: Snapshot, after: Snapshot, records: StartRecord[], exit: number | null | 'timeout' | 'running', elapsed: number, probing = false): Promise<void> {
    if (x.log) this.judgeLog(x.log, before, after, 'updates/update.log')
    if (x.lastResult) this.judgeLastResult(x.lastResult, before, after)
    const pickedRel = x.pick ? this.judgePick(x.pick, before, after) : null
    this.judgeAfter(x.after, before, after, x.pick && pickedRel ? (x.pick.oneOf.map((p) => this.p(p)).find((p) => basename(p) === pickedRel) ?? null) : null)
    if (probing) return
    // A start-file log of [] also means update.log is as before (schema.md, start-file-cases "A path no key names").
    this.judgeStarted(x, records, pickedRel)
    this.judgeExit(x, exit)
    if (x.budgetUsed !== undefined && x.state !== 'waiting' && elapsed < x.budgetUsed * 1000) this.problems.push(`budgetUsed: the run took ${elapsed} ms, less than the ${x.budgetUsed} s floor`)
    if (!this.journal) await this.judgePrinted(x, before, pickedRel)
  }
}

/** `path` lies in the folder `dir` (case folded on Windows). */
function isUnder(path: string, dir: string): boolean {
  const rel = relative(resolve(dir), resolve(path))
  return rel !== '' && !rel.startsWith('..') && !/^[a-zA-Z]:/.test(rel)
}

/** The fixed delay of a hold or a live process released `until: delay`: below every budget such a case uses (30 s). */
const DELAY_MS = 1_500

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** A process id no live process has (schema.md `{pid.dead}`): a finished child's, checked dead. */
function deadPid(): number {
  for (let i = 0; i < 20; i++) {
    const r = spawnSync(process.execPath, ['-e', ''], { stdio: 'ignore', windowsHide: true })
    if (r.pid && !isAlive(r.pid)) return r.pid
  }
  throw new Error('no dead process id found')
}

/** `LC_ALL=C TZ=UTC ps -p <pid> -o lstart=`, trimmed (record 5.5 "Lock, bash"). */
function lstartOf(pid: number): string {
  const r = spawnSync('ps', ['-p', String(pid), '-o', 'lstart='], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })
  const out = (r.stdout ?? '').trim()
  if (!out) throw new Error(`ps gave no lstart for ${pid}`)
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// The command line: one case, outside vitest (the sh twin under WSL; any twin on any host)
//
//   node apps/desktop/tests/helpers/apply-harness.ts list <suite> <cmd|sh>
//   node apps/desktop/tests/helpers/apply-harness.ts run <suite> <case id> <twin> [--script <name>=<path>]... [--root <root id>]
//
// <suite> is journal-states or start-file-cases. --script names the script under test (apply.sh=/tmp/x/apply.sh), else
// the repo's. Exit 0 when the end is the case's, 1 when not, 2 on a usage error.

async function main(argv: string[]): Promise<number> {
  const [verb, suiteArg, a3, a4, ...rest] = argv
  if (verb === 'list' && (suiteArg === 'journal-states' || suiteArg === 'start-file-cases') && (a3 === 'cmd' || a3 === 'sh')) {
    const s = loadSuite(suiteArg)
    for (const row of rowsFor(suiteArg, a3, [...new Set(s.fileOf.values())])) console.log(`${row.skip ? 'skip' : row.box ? 'box ' : 'run '} ${row.title}${row.skip ? ` -- ${row.skip}` : ''}`)
    return 0
  }
  if (verb === 'sweep' && (suiteArg === 'journal-states' || suiteArg === 'start-file-cases') && (a3 === 'cmd' || a3 === 'sh')) {
    // Every row of a script twin this host can run, against the given script (a do-nothing one finds the cases the
    // harness itself cannot build or judge: a `harness:` problem, never an ordinary mismatch). Box rows included.
    const scripts: Record<string, string> = {}
    const all = [a4, ...rest].filter((x): x is string => x !== undefined)
    let waitMs = 3_000
    for (let i = 0; i < all.length; i++) {
      if (all[i] === '--script') {
        const [n, ...p] = (all[++i] ?? '').split('=')
        scripts[n] = resolve(p.join('='))
      } else if (all[i] === '--wait') waitMs = Number(all[++i])
    }
    const s = loadSuite(suiteArg)
    const rows = [...rowsFor(suiteArg, a3, [...new Set(s.fileOf.values())]), ...rootRowsFor(suiteArg, a3).filter((r) => r.box === null || !r.box.includes('full product'))]
    const hn = new Harness({ childMs: 60_000, waitMs, scripts })
    let harnessErrors = 0
    for (const row of rows) {
      if (row.skip) {
        console.log(`skip ${row.title} -- ${row.skip}`)
        continue
      }
      const r = await hn.run(row)
      const bad = r.problems.filter((p) => p.startsWith('harness:'))
      harnessErrors += bad.length > 0 ? 1 : 0
      console.log(`${bad.length > 0 ? 'HARNESS' : r.problems.length === 0 ? 'pass' : 'fail'} ${row.title} ${r.ms} ms${bad.length > 0 ? `\n  ${bad.join('\n  ')}` : ` (${r.problems.length} problems: ${r.problems.map((p) => p.split(':')[0]).join(', ')})`}`)
      const why = await removeDrive(r.dir, waitMs)
      if (why !== null) console.log(`  scratch left at ${r.dir}: ${why}`)
    }
    hn.dispose()
    await endProcessWatch()
    console.log(`rows with a harness error: ${harnessErrors}`)
    return harnessErrors === 0 ? 0 : 1
  }
  if (verb !== 'run' || (suiteArg !== 'journal-states' && suiteArg !== 'start-file-cases') || !a3 || !a4) {
    console.error('usage: apply-harness.ts run <journal-states|start-file-cases> <case id> <twin> [--script <name>=<path>]... [--root <root id>]')
    return 2
  }
  const scripts: Record<string, string> = {}
  let rootId: string | null = null
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--script') {
      const [n, ...p] = (rest[++i] ?? '').split('=')
      scripts[n] = resolve(p.join('='))
    } else if (rest[i] === '--root') rootId = rest[++i] ?? null
  }
  const suite = loadSuite(suiteArg)
  const twin = a4 as CaseTwin
  const c = caseOf(suite, a3)
  const root = rootId ? suite.roots.names.find((n) => n.id === rootId) ?? null : null
  const { skip, box } = conditions(suite, c, twin, host())
  if (skip) console.log(`note: a row would skip here: ${skip}`)
  if (box) console.log(`note: a row is box-only: ${box}`)
  const hn = new Harness({ childMs: 120_000, waitMs: 20_000, scripts, log: (l) => console.log(l) })
  const r = await hn.run({ suite: suiteArg, caseId: c.id, file: suite.fileOf.get(c.id) ?? '', twin, root, title: c.id, skip, box })
  console.log(r.problems.length === 0 ? `PASS ${c.id} [${twin}] in ${r.ms} ms` : `FAIL ${c.id} [${twin}] in ${r.ms} ms\n  ${r.problems.join('\n  ')}`)
  if (r.problems.length === 0 && !rest.includes('--keep')) {
    const why = await removeDrive(r.dir, 20_000)
    if (why !== null) console.log(`scratch left at ${r.dir}: ${why}`)
  } else console.log(`scratch (kept): ${r.dir}`)
  hn.dispose()
  await endProcessWatch()
  return r.problems.length === 0 ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error(e)
      process.exit(2)
    }
  )
}
