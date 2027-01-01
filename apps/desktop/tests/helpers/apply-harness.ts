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
//   harness's stub folder at the head of PATH (Git Bash's bash puts its /usr/bin ahead of an inherited PATH);
// - a joint row (T7.13, "The joint rows" below): a journal case with the twin's real start file started as above in front
//   of it, whose rule 1 starts the real apply's resume.
// Never a pipe from the harness's own console: from a console at code page 65001 a cmd child reads a lone non-ASCII byte
// as U+FFFD (T7.0b re-check N-2). Every run's code page is in its run log (`RunResult.log`).
// One exception to "stdin ignored" (T7.0e round 2, M-2; record 5.6 "Every path ends in one parsed block"): a cmd start
// file whose event says `cmd.replaceAtPause` gets a pipe on stdin, so its `pause` waits (with stdin ignored it returns at
// once). The harness waits until the start's output ends in cmd's pause prompt, replaces the start file by one rename
// with a decoy of its own (DECOY_LINE, longer than the start file: any line of it cmd reads writes a marker at the drive
// root), then sends one key and closes the pipe; the end must be the case's, the start file the decoy, and no marker.
// Every other row's stdio is as above.
// T7.10b round 13 (T7.0e round 3; the first Fable review of the bash start files): a bash start file's event may give it
// a standard output that cannot be written (`bash.stdout`: a closed descriptor, `/dev/full`, or a pipe whose only reader
// has ended before the start runs, so a write there raises SIGPIPE at its default), with standard error alone captured;
// may start it by a relative path from the drive root's parent (`bash.byRelativePath`); and may keep rule 1's
// apply-recorder alive for a time after it recorded (`applyLives`), the row passing only when the start file ended first.
// Each means proves itself in the row (the started app's record says its output was unwritable, its working folder the
// parent; the apply-recorder's end marker lands after the start's end, and lands), so a means that did not take fails.
// The harness's own helper shells run with stdin ignored: with a socket on stdin (libuv's 'pipe' stdio) and a shell level
// below 2 (SHLVL 0 or unset, as a subshell's last command passes it), bash takes itself for a shell rshd or sshd started
// and runs the user's ~/.bashrc first (measured: 350 ms a call with nvm loaded there, five calls a row; T7.4b review N-7).
// T7.10b round 14 (T7.0e round 4; the second Fable review of the bash start files, R2-m4, R2-m5): an inherited SHELLOPTS
// (a case's `env`, bash twins of either folder) proves that it reached the script's own bash: a BASH_ENV file of the
// harness's own, which bash reads as it starts, before the script's first line, appends that bash's options, and every
// option the case's SHELLOPTS names must be among them (bash holds SHELLOPTS read-only, so `SHELLOPTS=… bash …` inside a
// bash script never reaches the child: the variable goes through the spawn's environment). And a bash start file's
// event may start it as the first process of a session on a pty (`bash.sessionLeader`: util-linux script(1), measured
// once per process, never taken from a name), so its end hangs up its terminal: the row's own proof is the process's
// session, group and terminal as script(1)'s shell saw them right before it became the start file.
// T7.10b round 15 (T7.0e round 5; the first Fable review of F-7, T7.8a m-1 and m-2): a start-file case may name its drive
// root after one of roots-env.json's roots (`before.root`), and a cmd start file's event may start its cmd with delayed
// expansion on (`cmd.delayedExpansion`: `cmd.exe /v:on`, as a host with DelayedExpansion=1 starts every cmd), proven by
// the start's own output redirection, which names its file through a variable in `!` form that only delayed expansion
// turns into the output's name. A bash twin's artifact planted without its execute bit (`x: false`) needs a file system
// that keeps a file's mode (`needs: fs-keeps-modes`, measured once per process where the drives are made, never taken
// from a name); in a start-file case the planting proves itself before the start (the twin's bash takes the file as no
// executable), so a host where the means does not take fails the row, never passes it.
// T7.10b round 16 (T7.8a's class-B review, M-1 and M-2; the orchestrator's rulings of 2026-12-05): a bash fault with
// `times` proves itself too: its stub's count must reach `times` (judgeFaultCounts), so a script whose move goes past
// the stub, or never comes, fails the row instead of ending as a run without the fault does. And a start-file row fails
// on a path its start file made that no key of the case names (judgeNewPaths), and on anything new in the folder the
// start file was started from (judgeStartFolder); start-file-cases/schema.md "The expected end" says which keys name a
// path. The journal rows keep their `only` lists.
// T7.15 (journal-states/duties.json, duties-schema.md; record 5.5, the duty row "Every later apply script, for A3 and
// every step-(1) removal"): an event's `beforeLock` holds the apply after its start's reads of handoff.txt and
// journal.txt (their spread reads included) and before it takes its lock, changes the drive while it is held, then lets
// it go. That is the point the duty row is about: every read the run made at its start lies behind it, and its lock and
// everything the row asks "right after it takes its lock" (the `done` test, the own-script test, the re-read) ahead.
// Each twin is held by a means of the file system or of PATH, never by a variable a script reads:
// - apply.sh (sh, command): a stub of `mkdir` first on PATH (writeBashStub's `lockGate`, the stub `event.sync` uses
//   too) holds the first `mkdir` of `updates/applying/apply.lock.d`, the lock's step (1) ("Lock, bash"), which apply.sh
//   runs as `command mkdir`, found through PATH: it writes `<gate>.asked`, waits for `<gate>.go`, and then hands the
//   call to the real mkdir. The `started` line and both reads come before that call, and nothing of the lock before it.
// - apply.cmd (cmd): a batch oplock (FSCTL_REQUEST_BATCH_OPLOCK, OPLOCK_CS) on `updates/applying/apply.lock`, which
//   the holder creates empty before the spawn. The lock test `2>nul (9>>"%~dp0apply.lock" (call ))` ("Lock, cmd") opens
//   that file for writing, which breaks the oplock, and Windows holds that open until the holder closes its handle. The
//   row changes the drive only once the oplock broke and the run's `started` line stands in update.log: both reads lie
//   before that line, the lock test right after it. The holder's file is the one entry the means adds: the lock test
//   itself creates it, empty, when it is missing (`>>`), no line of apply.cmd before that test reads the name, and the
//   record gives its presence no meaning (B.1; T7.15's disposition, Q1); the cases name it in `mayExist` where the
//   folder stays, and the snapshots taken while the oplock stands leave it aside (an open of it would wait on the
//   harness's own oplock).
// `unchanged` and `rest: unchanged` are judged against a snapshot of the drive as `beforeLock` left it, taken while the
// script is held; `log` and `lastResult` against the drive before the start. `unreadable` begins as the script is let
// go (cmd: a hold that shares nothing, taken while it is held; bash: the file's mode 000) and ends after `until`. A
// `set` that removes the running apply.cmd needs `cmd-file-removable`: LockBatchFilesWhenInUse is read, never set, and
// a removal the host refuses all the same skips the row, counted. The three ends duties-schema.md adds (`yielded`,
// `ended-at-once`, `ended-at-next-line`) are held as that file defines them whatever the case's paths name
// (judgeDutyEnd), a new name anywhere on the drive (but update.log) included: one no key of the case names fails the row.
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
// copy's file id, which a move keeps and a copy does not, so "a move or a copy can be told afterwards". `is` holds that
// id and the size the master was made with (T7.10b round 16, T7.8a review m-2: a move keeps the size, an append or a cut
// changes it); the bytes of a Windows stand-in are not compared, so a rewrite in place that keeps the size passes `is`,
// and only a row that starts that file afterwards (`started`) meets it. On a volume without hard links (exFAT: the box's
// stick) a stand-in is a copy of its tag's copy instead, and each tag's copy has a modification time of its own, which
// a move keeps on NTFS and exFAT alike: identity is then size and that time. Its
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
import { basename, dirname, join, parse, posix, relative, resolve, sep } from 'node:path'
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
  /**
   * A link (journal-states/schema.md "link"): the string form is a symbolic link to that root-relative path; the object
   * form (T7.0c) a link to a target outside the drive, a folder link (a junction on Windows) or a file symbolic link;
   * `holds: "base"` plants the entries of the drive before below this path in the target instead, reached through it.
   */
  link?: string | LinkSpec
  /** sh and command: a root or previous/ artifact planted without its execute bit (T7.0c). */
  x?: boolean
}
export interface LinkSpec {
  kind: 'dir' | 'file'
  to: string
  holds?: 'base'
}
export interface Before {
  base?: string | null
  set?: Record<string, Entry | null>
  sameAs?: string
  /** Entries planted in a folder beside the drive root, `{outside}` (T7.0c). */
  outside?: Record<string, Entry | null>
  /** A folder's last name spelled another way on a file system that folds case (T7.0c; cmd). */
  spell?: Record<string, string>
  /** Cloud Files placeholders (T7.0d; cmd only, `needs: cloud-files`): `""` the root, else a path of the drive before. */
  cloud?: Record<string, CloudKind>
  /** The root as a folder of a scratch home that `HOME` names (T7.0d; sh and command only). */
  home?: HomeSpec
  /** The root reached through a folder link beside it, the script started through the link (T7.0d; every twin). */
  through?: { kind: 'dir' }
  /** The drive root a folder named as roots-env.json's root of this id (T7.0e round 5; start-file-cases, no `kind` root). */
  root?: string
}
export type CloudKind = 'folder' | 'file' | 'file-online-only'
export interface HomeSpec {
  /** The root: `$HOME/<at>`. */
  at: string
  /** A symbolic link at `$HOME/<through>` to the root; the script is started through it. */
  through?: string
  /**
   * `link`: HOME names a symbolic link to the scratch home; `trailing-slash`: HOME is the home's path and one `/`;
   * `upper-case`: HOME is the home's physical path with every ASCII a-z upper-cased (T7.0d addendum 2, STOP-1).
   */
  given?: 'link' | 'trailing-slash' | 'upper-case'
}

/**
 * HOME for `before.home.given: "upper-case"` (T7.0d addendum 2, the orchestrator's STOP-1 ruling): the home's physical
 * path with every ASCII `a`-`z` upper-cased, nothing else changed and nothing made there. Answers the value and why the
 * row proves nothing on this host (skipped and counted, never passed), else null: the form equals the physical path; on
 * `sh`, anything exists at it (HOME would then name a folder: another case); on `command`, it does not name the same
 * folder as the home (a case-sensitive volume, such as WSL's /tmp standing in for macOS: the case presumes macOS's
 * case-insensitive default, so it runs on CI's macOS leg). On a darwin host that last guard is a harness failure
 * (`fail`), never a skip (T7.10b round 3, N-3, the orchestrator's ruling): there the `command` entry is the only golden
 * of the macOS fold and must run; a case-sensitive runner or TMPDIR is the harness's to fix.
 */
export function upperCaseHome(real: string, twin: CaseTwin, hostOs: NodeJS.Platform = process.platform): { value: string; skip: string | null; fail: string | null } {
  const value = real.replace(/[a-z]/g, (ch) => ch.toUpperCase())
  if (value === real) return { value, skip: "the upper-cased HOME equals the home's physical path (no ASCII a-z in it): given upper-case tests nothing here", fail: null }
  if (twin === 'command') {
    const same = ((): boolean => {
      try {
        const a = fs.statSync(real, { bigint: true })
        const b = fs.statSync(value, { bigint: true })
        return a.ino === b.ino && a.dev === b.dev
      } catch {
        return false
      }
    })()
    if (same) return { value, skip: null, fail: null }
    if (hostOs === 'darwin') return { value, skip: null, fail: 'the macOS leg cannot run given upper-case here: the upper-cased HOME does not name the home (a case-sensitive runner, or TMPDIR on a case-sensitive volume)' }
    return { value, skip: "the upper-cased HOME names no folder here, or another one (a case-sensitive volume; the case presumes macOS's case-insensitive default, given upper-case)", fail: null }
  }
  return { value, skip: fs.existsSync(value) ? 'something exists at the upper-cased HOME on this host (HOME would name a folder: another case, given upper-case)' : null, fail: null }
}
export interface Hold {
  path: string
  share: 'read' | 'read+write'
  /** `end`, `delay` (the harness's 1.5 s), or `<n>s`; counted from the hold's start (the spawn unless `when: created`). */
  until: 'end' | 'delay' | `${number}s`
  /** `created`: taken as soon as the path exists (a file the run itself writes), never before the start (T7.0c). */
  when?: 'created'
  note?: string
}
export interface Fault {
  /**
   * `mode` (T7.0e S6: changing `path`'s mode fails, a chmod stub) and `no-program` (S7: `program` is not found, a stub
   * that exits 127) are bash's: each is a stub first on PATH, and cmd has no such means. `unreadable` (T7.0e round 3,
   * m-6; bash): `path` cannot be opened for reading: its mode loses every read bit (a write bit it has stays).
   */
  op: 'move' | 'copy' | 'write' | 'append' | 'delete' | 'create' | 'mode' | 'no-program' | 'unreadable'
  from?: string
  to?: string
  path?: string
  in?: string
  /** `no-program`'s program name (a plain command name). */
  program?: string
  note?: string
  /** The operation fails the first `times` times it is tried and works from then on (bash; T7.0c). */
  times?: number
  /** The operation makes the name and refuses the data: the target holds no byte, or the first half of its bytes (T7.0c). */
  stores?: 'nothing' | 'half'
}
export interface BashPart {
  faults?: Fault[]
  pid?: 'app' | 'dead'
  app?: { comm: string; lives: 'end' | 'delay' | 'zombie' }
  live?: { note?: string }
  /**
   * A start file's standard output (T7.0e round 3, M-1): `closed`, `full` (/dev/full), `dead-pipe` (a pipe whose only
   * reader has ended). Standard error alone is captured; `printed` is not judged, standard error must stay empty.
   */
  stdout?: 'closed' | 'full' | 'dead-pipe'
  /** A start file started as `<root name>/<start file>` from the drive root's parent (T7.0e round 3, m-2). */
  byRelativePath?: boolean
  /**
   * A start file started as the first process of a new session whose controlling terminal is a pty, so its end hangs
   * the terminal up (T7.0e round 4, R2-m5 (a); util-linux `script -qec`; a host without it skips the row, counted).
   */
  sessionLeader?: boolean
}
export interface CaseEvent {
  start?: 'handoff' | 'rule1' | 'args'
  run?: 'start' | 'check'
  argv?: string[]
  cwd?: string
  shell?: string
  /**
   * The cmd twin's part: `held`, and `replaceAtPause` (T7.0e round 2, start-file-cases): the start file is replaced by one
   * rename while it waits at its pause (stdin a pipe), then the key is sent (schema.md "The event"); `delayedExpansion`
   * (T7.0e round 5, start-file-cases): the start file's cmd runs with delayed expansion on from its start (`/v:on`).
   */
  cmd?: { held?: Hold[]; replaceAtPause?: boolean; delayedExpansion?: boolean }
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
  /** `first-out-move`; or `after-move` with `from`, `to`: held right after that move is done (bash; T7.0c). */
  park?: { at: 'first-out-move' | 'after-move'; from?: string; to?: string }
  unreadable?: { path: string; until: string }[]
  note?: string
  /** The script started twice, or three times (one event; bash; T7.0c), with `sync` holding the instances at a point of the lock. */
  instances?: number
  /**
   * `create`: both instances meet at their first `mkdir` of `path` (T7.0c). `put-back` (#1156): instance 2 renames away
   * the fresh owner instance 1 has just put into the lock folder `path`, and keeps it `until` a named point (StubTakeover).
   */
  sync?: { op: 'create' | 'put-back'; path: string; until?: StubTakeover['until']; note?: string }
  /**
   * `<n>s` (T7.0e round 3, PA-1; start files, every twin): rule 1's apply-recorder lives on for that time after it
   * recorded; the start file must have ended before it ends.
   */
  applyLives?: string
  /** The drive changed while the apply is held after its start's reads and before its lock (T7.15, duties-schema.md). */
  beforeLock?: BeforeLock
}
/** duties-schema.md's `beforeLock` (T7.15): `set` (paths added, replaced or removed), `becomes` (exactly that drive), `unreadable`. */
export interface BeforeLock {
  set?: Record<string, Entry | null>
  becomes?: { base?: string | null; set?: Record<string, Entry | null> }
  unreadable?: { path: string; until: string }[]
}
/** A log line; `{text, time: 'empty'}` (T7.0e S8, sh and command) is the text, one space and `t=` with nothing after it. */
export type LogEntry = string | { byTwin: Record<string, string>; nAtLeast?: number } | { anyOrder: string[] } | { text: string; time: 'empty' }
/** `log` with `event.instances` (T7.0c): the one instance's lines in order, the others' (of three: the two others' in one sequence) exactly one of `anyOf`. */
export interface InstancesLog {
  instances: { one: string[]; other: { anyOf: string[][] } }
}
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
  /** The path is a link to the same target as before the event (or the link that was moved there; T7.0c). */
  link?: boolean
}
export interface After {
  paths?: Record<string, PathExpect>
  only?: Record<string, string[]>
  rest?: 'unchanged'
  mayExist?: string[]
  unstated?: string[]
  /** `unchanged`: the outside folder holds exactly what was planted there, byte for byte (T7.0c). */
  outside?: 'unchanged'
}
export interface StartedOne {
  artifact?: string
  open?: string
  app?: string
  inPlace?: boolean
  picked?: boolean
  apply?: string[]
  cwd?: string
  /**
   * `root` on an app: the two variables (schema.md `started`). A map on an apply (T7.0e round 2, cmd): for each name, the
   * exact value the apply script inherited, or null for not defined (the apply-recorder records the names it gives).
   */
  env?: 'root' | Record<string, string | null>
}
export type Started = null | StartedOne | { byTwin: Record<string, StartedOne | null> }
export interface Expect {
  state?: string
  log?: LogEntry[] | InstancesLog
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
  /** With `sameAs` (duties-schema.md, T7.15): the named case's `expect` with these entries replaced; `log` by index from 0. */
  but?: { log?: Record<string, string> }
  steps?: { event: CaseEvent; expect: Expect }[]
  tokenIs?: string
}
export interface RootName {
  id: string
  /** The folder's name; absent for a `kind` root. */
  name: string
  twins: CaseTwin[]
  bashOnly?: boolean
  /** The case ids this root runs, in place of the list's (T7.0c). */
  scenarios?: string[]
  /** The scenarios a CI run takes for this root, each of them, per twin (T7.0c). */
  ci?: string[]
  /** The root of a drive letter: `subst` (a free letter mapped onto a scratch folder) or `volume-root` (T7.0c). */
  kind?: 'subst' | 'volume-root'
  /** Run on the box only, never in CI. */
  box?: boolean
  needs?: string[]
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

/**
 * The case's expected end: its own `expect`, or the `expect` its `sameAs` chain ends at, with every `but` on the way
 * applied, the one nearest that `expect` first (duties-schema.md: `but.log` maps an index of the named case's `log`,
 * from 0, to the line that stands there instead).
 */
export function expectOf(suite: Suite, c: Case): Expect {
  const seen = new Set<string>()
  const buts: NonNullable<Case['but']>[] = []
  let at: Case = c
  while (!at.expect) {
    if (!at.sameAs || seen.has(at.id)) throw new Error(`${suite.name}: ${c.id} has no expect`)
    seen.add(at.id)
    if (at.but) buts.unshift(at.but)
    at = caseOf(suite, at.sameAs)
  }
  let x = at.expect
  for (const but of buts) {
    if (!but.log) continue
    if (!Array.isArray(x.log)) throw new Error(`${suite.name}: ${c.id}: but.log on a log that is no list of lines`)
    const log = [...x.log]
    for (const [k, line] of Object.entries(but.log)) {
      if (!/^\d+$/.test(k) || Number(k) >= log.length) throw new Error(`${suite.name}: ${c.id}: but.log names line ${k}, outside the ${log.length} lines of the log`)
      log[Number(k)] = line
    }
    x = { ...x, log }
  }
  return x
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
  /** A symbolic link to a file can be made here (Windows: with the privilege or Developer Mode; `needs: file-symlink`). */
  symlinks: boolean
  /** A folder link can be made where the drives are made (a junction on NTFS, a symbolic link elsewhere; `needs: dir-link`). */
  dirLinks: boolean
  /** Runs as root (a mode bit fails nothing then). */
  isRoot: boolean
  /** This computer's boot time in epoch seconds, as the twin's own wait reads it (bash: btime / kern.boottime). */
  boot: number
}

let hostCache: Host | null = null

/**
 * stdio for every spawnSync of a shell (T7.10b round 13, T7.4b review N-7): stdin ignored. libuv's 'pipe' stdin is a
 * socket, and a bash whose stdin is a socket and whose shell level is below 2 (SHLVL 0 or unset, as the last command of
 * a subshell passes it) takes itself for a shell rshd or sshd started and runs ~/.bashrc first: the user's own file inside
 * the harness's helpers (350 ms a call with nvm loaded there, measured in WSL; and whatever it prints).
 */
const NO_STDIN: ['ignore', 'pipe', 'pipe'] = ['ignore', 'pipe', 'pipe']

function findBash(): string | null {
  if (process.platform !== 'win32') {
    for (const p of ['/bin/bash', '/usr/bin/bash']) if (isExec(p)) return p
    const r = spawnSync('sh', ['-c', 'command -v bash'], { encoding: 'utf8', stdio: NO_STDIN })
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
  const uname = bash ? (spawnSync(bash, ['-c', 'uname -s'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true }).stdout ?? '').trim() || null : null
  const probe = fs.mkdtempSync(join(drivesParent(), 'hilbertraum-apply-host-'))
  let foldsCase = false
  let symlinks = false
  let dirLinks = false
  try {
    fs.writeFileSync(join(probe, 'case'), '')
    foldsCase = fs.existsSync(join(probe, 'CASE'))
    try {
      fs.symlinkSync('case', join(probe, 'link'))
      symlinks = true
    } catch {
      symlinks = false
    }
    try {
      fs.mkdirSync(join(probe, 'target'))
      fs.symlinkSync(join(probe, 'target'), join(probe, 'dirlink'), 'junction')
      dirLinks = fs.lstatSync(join(probe, 'dirlink')).isSymbolicLink()
    } catch {
      dirLinks = false
    }
  } finally {
    fs.rmSync(probe, { recursive: true, force: true })
  }
  let shIsNotBash = false
  if (process.platform !== 'win32' && fs.existsSync('/bin/sh')) {
    const r = spawnSync('/bin/sh', ['-c', 'echo "${BASH_VERSION:-}"'], { encoding: 'utf8', stdio: NO_STDIN })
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
    dirLinks,
    isRoot: typeof process.getuid === 'function' && process.getuid() === 0,
    boot: bootTime()
  }
  return hostCache
}

/**
 * The means a bash row's event names that this host may not have (T7.10b round 13, T7.0e round 3), measured once per
 * process, the first time a row asks: `/dev/full` that refuses a write (Linux; macOS has none: `bash.stdout: full`); a
 * pipe whose only reader has ended, written to by a child whose SIGPIPE is at its default, killing it (`dead-pipe`); a
 * file mode that denies this user a read (`unreadable`; not as root, and not on NTFS under Git Bash, where a mode sets
 * only the read-only attribute). Each answers null when met, else why not.
 */
export interface HostMeans {
  devFull: string | null
  deadPipe: string | null
  modeDeniesRead: string | null
  /**
   * T7.10b round 14 (T7.0e round 4, R2-m5 (a)): `script -qec <command> /dev/null` (util-linux script(1)) runs the command
   * as the first process of a new session on a pty and hands back its exit code (`bash.sessionLeader`). Measured in the
   * harness's own form (PTY_PROOF_SH under SHELL=/bin/sh, exit 7), never from a name: macOS's BSD script and a host with
   * none (Git Bash) answer why not.
   */
  ptySession: string | null
  /** The script(1) the probe met (an absolute path), when `ptySession` is null. */
  scriptProgram: string
  /**
   * T7.10b round 15 (T7.0e round 5, T7.8a m-2; `needs: fs-keeps-modes`): the folder the drives are made in keeps a file's
   * mode as set. A file that begins `#!`, as a bash stand-in does, set to mode 644 reads back with no execute bit and is
   * no executable to this host's bash (`test -x`); set to 755 it reads back with all three. Measured, never from a name:
   * NTFS under Git Bash answers why not (a mode sets only the read-only attribute there, and that bash takes a file that
   * begins `#!` as executable whatever its mode), as does a drvfs mount without metadata.
   */
  modesKept: string | null
}
let meansCache: HostMeans | null = null
/**
 * The shell text that makes fd 1 a pipe whose only reader has ended (the FIFO's path in HRH_FIFO): a background reader
 * opens the FIFO, the shell opens it for writing, the reader ends and is waited for, and the name is removed. Run before
 * PATH takes the stub folder (no stub of rm or mkfifo meets it). PR-7a CI round 1 (M2): the setup proves itself before
 * the name goes: fd 1 is a pipe, else the shell ends with DEAD_PIPE_UNSET, its own code (bash outside POSIX mode goes on
 * past an `exec` redirection that failed, which would leave the spawn's /dev/null there). PR-7a CI round 2 (M2): on macOS
 * (bash 3.2) the writer's open once did not take, the reader having ended meanwhile (likely its SIGCHLD interrupting the
 * open: exit 97, CI run 2). So a handshake: the reader opens the FIFO both ways (its open never waits, and it never
 * meets an end of file) and leaves only after it has read the line the shell writes once its own open has returned (or
 * after 10 s, so an orphaned reader ends); the shell tries its open up to three times, and if fd 1 is still no pipe ends
 * the reader and exits DEAD_PIPE_UNSET at once, never waiting for a reader that would read nothing.
 */
const DEAD_PIPE_UNSET = 97
const DEAD_PIPE_SH = `command -p rm -f "$HRH_FIFO"; command -p mkfifo "$HRH_FIFO" || exit 95; ( exec 0<>"$HRH_FIFO"; read -r -t 10 hrh_l; exit 0 ) & hrh_r=$!; for hrh_i in 1 2 3; do exec 1>"$HRH_FIFO" && break; done; [ -p /dev/fd/1 ] || { kill "$hrh_r" 2>/dev/null; exit ${DEAD_PIPE_UNSET}; }; printf '\\n'; wait "$hrh_r"; [ -p /dev/fd/1 ] || exit ${DEAD_PIPE_UNSET}; command -p rm -f "$HRH_FIFO"; `
/**
 * The start by a relative path (`bash.byRelativePath`): from the folder in HRH_CWD, the file HRH_REL as written, through
 * env(1). bash's own exec hands the kernel the name made absolute (measured in WSL, bash 5.2: `exec drive/s` gives the
 * script $0 = /…/drive/s), env's execvp hands it as written, as a terminal's start does; the pid stays. `builtin cd`: no
 * exported cd function or CDPATH of the case meets the harness's own step. Harness._bashFacts runs its probe in this
 * very form and says whether $0 arrived as written (a row fails as the harness's error where it did not).
 */
const REL_EXEC = 'builtin cd "$HRH_CWD" || exit 96; exec /usr/bin/env "$HRH_REL"'
/**
 * T7.10b round 15 (`cmd.delayedExpansion`): the name a cmd start's output redirection gives its file, as written: with
 * delayed expansion on, cmd writes the file HRH_DXO names (the run's printed.txt); with it off, a file of this very name.
 */
const DX_LITERAL = '!HRH_DXO!'
/**
 * T7.10b round 14 (`bash.sessionLeader`): the first words of the command script(1)'s shell runs. They write, to the file
 * HRH_PTYPROOF, the shell's own process number, session, process group, its terminal's foreground group and the
 * terminal, as ps(1) sees them (`command -p`: no stub folder meets it); the command then becomes the start file by
 * `exec`, which keeps the process. A leader on a pty reads `<p> <p> <p> <p> pts/<n>` (ptyLeads).
 */
const PTY_PROOF_SH = 'command -p ps -o pid= -o sid= -o pgid= -o tpgid= -o tty= -p $$ > "$HRH_PTYPROOF" 2>&1; '
/** The process number of a PTY_PROOF_SH record whose process led its own session on a terminal, else null. */
export function ptyLeads(said: string): number | null {
  const f = said.trim().split(/\s+/)
  if (f.length !== 5 || !/^\d+$/.test(f[0]) || f[1] !== f[0] || f[2] !== f[0] || f[3] !== f[0] || f[4] === '?' || f[4] === '-') return null
  return Number(f[0])
}
export function hostMeans(): HostMeans {
  if (meansCache) return meansCache
  const h = host()
  const out: HostMeans = { devFull: 'no bash on this host', deadPipe: 'no bash on this host', modeDeniesRead: null, ptySession: 'no bash on this host', scriptProgram: '', modesKept: 'no bash on this host' }
  const probe = fs.mkdtempSync(join(drivesParent(), 'hilbertraum-apply-means-'))
  try {
    if (h.bash) {
      const full = spawnSync(h.bash, ['-c', 'if [ -c /dev/full ]; then if (printf x > /dev/full) 2>/dev/null; then echo writes; else echo refuses; fi; else echo none; fi'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true })
      const f = (full.stdout ?? '').trim()
      out.devFull = f === 'refuses' ? null : f === 'none' ? 'this host has no /dev/full (bash.stdout full: macOS has none)' : `/dev/full ${f || 'could not be tried'} here (bash.stdout full)`
      // The spawn's own form: the dead pipe on fd 1, then a child bash that writes to it and, if it lives, says so.
      const dp = spawnSync(h.bash, ['-c', `${DEAD_PIPE_SH}exec "$BASH" -c 'printf x; printf lived >&2'`], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true, env: { ...process.env, HRH_FIFO: join(probe, 'fifo') }, timeout: 15_000 })
      out.deadPipe = dp.signal === 'SIGPIPE' ? null : `a write into a pipe whose reader ended did not end the writer by SIGPIPE here (bash.stdout dead-pipe; ${dp.signal ? `signal ${dp.signal}` : `exit ${String(dp.status)}`}${dp.status === DEAD_PIPE_UNSET ? ': fd 1 was no pipe once the dead pipe was set up' : ''}${(dp.stderr ?? '').includes('lived') ? ', the writer lived on' : ''})`
      // T7.10b round 14 (T7.0e round 4): script(1) in the row's own form (spawnStart's `bash.sessionLeader`).
      const which = spawnSync(h.bash, ['-c', 'command -v script'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true })
      const prog = (which.stdout ?? '').trim()
      if (process.platform === 'win32' || !prog.startsWith('/')) out.ptySession = 'this host has no script(1) to start a file as the first process of a session on a pty (bash.sessionLeader: util-linux script)'
      else {
        const proof = join(probe, 'pty')
        const r = spawnSync(prog, ['-qec', `${PTY_PROOF_SH}exit 7`, '/dev/null'], { stdio: 'ignore', timeout: 15_000, env: { ...process.env, SHELL: '/bin/sh', HRH_PTYPROOF: proof } })
        const said = fs.existsSync(proof) ? fs.readFileSync(proof, 'utf8').trim() : ''
        out.ptySession = r.status === 7 && ptyLeads(said) !== null ? null : `${prog} -qec did not run a command as the first process of a session on a pty with its exit code handed back (bash.sessionLeader: util-linux script; exit ${String(r.status)}${r.signal ? `, signal ${r.signal}` : ''}; the command saw ${JSON.stringify(said || '(nothing)')})`
        if (out.ptySession === null) out.scriptProgram = prog
      }
      // T7.10b round 15 (T7.0e round 5): a file's mode kept as set (`needs: fs-keeps-modes`), in the form a stand-in has.
      const mf = join(probe, 'mode')
      fs.writeFileSync(mf, '#!/bin/sh\nexit 0\n')
      fs.chmodSync(mf, 0o644)
      const read644 = fs.statSync(mf).mode & 0o777
      const said = (spawnSync(h.bash, ['-c', 'if [ -x ./mode ]; then echo x; else echo no; fi'], { cwd: probe, encoding: 'utf8', stdio: NO_STDIN, windowsHide: true }).stdout ?? '').trim()
      fs.chmodSync(mf, 0o755)
      const read755 = fs.statSync(mf).mode & 0o777
      out.modesKept =
        (read644 & 0o111) === 0 && said === 'no' && (read755 & 0o111) === 0o111
          ? null
          : `the folder the drives are made in keeps no file mode as set (needs fs-keeps-modes): mode 644 reads back ${read644.toString(8)}${said === 'x' ? ' and is an executable to this bash' : said === 'no' ? '' : `, this bash's test -x said ${JSON.stringify(said)}`}, 755 reads back ${read755.toString(8)} (NTFS under Git Bash keeps none: a mode sets only the read-only attribute there)`
    }
    const f = join(probe, 'unreadable')
    fs.writeFileSync(f, 'x')
    fs.chmodSync(f, 0o200)
    let read = true
    try {
      fs.readFileSync(f)
    } catch {
      read = false
    }
    fs.chmodSync(f, 0o600)
    out.modeDeniesRead = h.isRoot ? 'root ignores the file modes a fault sets' : read ? "a file mode does not deny this user a read here (an unreadable fault: on NTFS under Git Bash a mode sets only the read-only attribute)" : null
  } finally {
    fs.rmSync(probe, { recursive: true, force: true })
  }
  meansCache = out
  return out
}

/** closedStdoutMeans' answers by the start file's first line (one probe per line and process). */
const closedOutCache = new Map<string, string | null>()
/**
 * PR-7a CI round 1 (U2): why a closed standard output (`bash.stdout: closed`) cannot reach a start file whose first line
 * is `firstLine` here, else null; measured once per first line (so once per twin), never from a name. A first line that
 * goes through env(1) (`#!/usr/bin/env bash`, start-hilbertraum.sh's) hands the file to this host's env, and an env that
 * opens /dev/null on each standard descriptor it finds closed before it runs bash (a Rust program does so before its
 * main: uutils' env, Ubuntu 26.04's coreutils) gives the start file, and the app it starts, a writable standard output.
 * The probe: two files of two lines, each started as spawnStart starts a start file with its output closed (`exec` of
 * the file, standard error to a file, `>&-`), one with the start file's first line, one naming this host's bash directly
 * (`#!` and `command -v bash`); each runs the stand-in app's check and says on standard error whether its standard output
 * took a write. Only where the env form's took it and the direct form's was closed does a `closed` row of the twin skip,
 * counted, with that reason; any other answer runs the row, which judges its own means (judgeMeans).
 */
export function closedStdoutMeans(firstLine: string, h: Host = host()): string | null {
  const known = closedOutCache.get(firstLine)
  if (known !== undefined) return known
  let out: string | null = null
  const bash = h.bash
  if (bash && /^#!\s*\S*\/env(\s|$)/.test(firstLine)) {
    const probe = fs.mkdtempSync(join(drivesParent(), 'hilbertraum-apply-means-'))
    try {
      const said = (name: string, first: string): string => {
        const file = join(probe, name)
        const err = join(probe, `${name}.err`)
        fs.writeFileSync(file, `${first}\nif ( printf x ) 2>/dev/null; then echo writable >&2; else echo closed >&2; fi\n`, { mode: 0o755 })
        spawnSync(bash, ['-c', 'exec "$HRH_SF" 2>"$HRH_OUT" >&-', 'hrh'], { stdio: 'ignore', windowsHide: true, timeout: 15_000, env: { ...process.env, HRH_SF: file, HRH_OUT: err } })
        try {
          return fs.readFileSync(err, 'utf8').trim()
        } catch {
          return '(nothing)'
        }
      }
      const direct = (spawnSync(bash, ['-c', 'command -v bash'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true }).stdout ?? '').trim()
      const viaEnv = said('env-form', firstLine)
      const viaBash = direct.startsWith('/') ? said('direct-form', `#!${direct}`) : '(no bash path)'
      if (viaEnv === 'writable' && viaBash === 'closed') {
        out = `a closed standard output does not reach a start file whose first line is ${firstLine} here: this host's env does not hand a closed standard output on (bash.stdout closed: the same two-line file found it writable through that line, closed through #!${direct})`
      }
    } finally {
      fs.rmSync(probe, { recursive: true, force: true })
    }
  }
  closedOutCache.set(firstLine, out)
  return out
}

/** gitBashCreateMeans' answer, measured once per process (undefined: not yet). */
let createMeansCache: string | null | undefined
/**
 * PR-7a CI round 1 (W1): why a bash twin's `create` fault (schema.md "faults": adding a file or folder in `in` fails)
 * cannot be made for Git Bash here (Windows), else null; measured once per process, never from a name. The fault is the
 * access rule cmd's twin uses (_denyCreate: deny Everyone write data and append data on the folder). An elevated
 * administrator's Git Bash (the MSYS runtime, a Cygwin fork) holds the backup and restore privileges and opens files with
 * backup intent, which an access rule does not refuse (CI's windows runners), while node and cmd are refused. The probe
 * sets that rule on a scratch folder; node must then be refused a file there, else the rule itself did not bind (the
 * harness's error); then Git Bash adds a file and a folder. Where it makes either, a row with that fault skips, counted,
 * with the reason; elsewhere (on POSIX, and an unelevated Git Bash) null.
 */
export function gitBashCreateMeans(h: Host = host()): string | null {
  if (createMeansCache !== undefined) return createMeansCache
  let out: string | null = null
  const bash = h.bash
  if (process.platform === 'win32' && bash) {
    const icacls = (args: string[]): void => {
      const r = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), args, { encoding: 'utf8', windowsHide: true })
      if (r.status !== 0) throw new Error(`icacls ${args.join(' ')}: ${r.stdout}${r.stderr}`)
    }
    const dir = fs.mkdtempSync(join(tmpdir(), 'hilbertraum-apply-means-'))
    try {
      icacls([dir, '/deny', '*S-1-1-0:(WD,AD)'])
      try {
        let nodeMade = true
        try {
          fs.writeFileSync(join(dir, 'node'), 'x')
        } catch {
          nodeMade = false
        }
        if (nodeMade) throw new Error(`the access rule of a create fault (deny Everyone WD,AD) did not refuse node a file in ${dir}: the rule itself does not bind here (the means did not take)`)
        const r = spawnSync(bash, ['-c', 'if : > "$HRH_A1/file" 2>/dev/null; then echo file made; else echo file refused; fi; if mkdir "$HRH_A1/folder" 2>/dev/null; then echo folder made; else echo folder refused; fi'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true, env: { ...process.env, HRH_A1: dir.split('\\').join('/') } })
        const said = (r.stdout ?? '').split(/\r?\n/).filter(Boolean)
        const made = said.filter((s) => s.endsWith(' made')).map((s) => s.slice(0, -' made'.length))
        if (said.length !== 2 || said.some((s) => !s.endsWith(' made') && !s.endsWith(' refused'))) throw new Error(`Git Bash could not try the create fault's folder: ${JSON.stringify(r.stdout)} ${JSON.stringify(r.stderr)}`)
        if (made.length > 0) out = `the access rule of a bash twin's create fault denies Git Bash nothing here: it made a ${made.join(' and a ')} in a folder whose rule refused node a file (an elevated account's Git Bash holds the backup and restore privileges, which pass an access rule)`
      } finally {
        icacls([dir, '/remove:d', '*S-1-1-0'])
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
  createMeansCache = out
  return out
}

/** What the bash a start file runs under answers (by the start file's own first line; T7.10b round 13). */
export interface BashFacts {
  /** `drops`: `a<NUL>b c` reads as `ab c`; `keeps`: as `a` (the byte stays and ends the shell string); else `other`. */
  nul: 'drops' | 'keeps' | 'other'
  /** A function exported as `BASH_FUNC_cd%%=() { …; }` reaches it as a function named cd. */
  funcEnv: boolean
  /** Started in the relative form (REL_EXEC), its $0 is the relative name as written. */
  relZero: boolean
  /** What the probe printed, for a skip's reason. */
  said: string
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
  /** A joint row (T7.13): the case started through the twin's real start file, rule 1 handing over to the real apply. */
  joint?: JointSpec
}

/** The box variable: rows that need the box (slow waits, a host without bash, the full product of the roots) run under it. */
export const BOX_VARIABLE = 'HILBERTRAUM_APPLY_BOX'
/** Under the box variable, a folder to make the drive roots in (an exFAT stick's `F:\HR-P7\<task>`); default the temp folder. */
export const ROOT_DIR_VARIABLE = 'HILBERTRAUM_APPLY_ROOT_DIR'
/**
 * Under the box variable, the root folder of a real volume given whole to the `volume-root` root (`needs: volume`): a disk
 * image the owner mounts at an admin prompt (`X:\`). Unset: the rows that need it are skipped with that reason.
 */
export const VOLUME_VARIABLE = 'HILBERTRAUM_APPLY_VOLUME'

/** Where the case folders are made: the temp folder, or under the box variable the root folder it names. */
function drivesParent(): string {
  return process.env[BOX_VARIABLE] && process.env[ROOT_DIR_VARIABLE] ? process.env[ROOT_DIR_VARIABLE] ?? tmpdir() : tmpdir()
}

/**
 * T7.10b round 11 (the re-check's R-2, the orchestrator's ruling): a row file killed mid-run leaves its support folder
 * (the stand-in masters: up to about 1.3 GB a counter file with the rotation) and its case folders, and nothing ended
 * them. So each folder the harness makes carries an owner record, OWNER_FILE: the making process's number and start,
 * written as the folder is made (`ownedTempDir`). The first harness of a process removes the `hilbertraum-apply-*`
 * folders whose recorded owner has ended: the number names no process, or a process started at another time
 * (`sweepOrphans`). A folder with no record, or with one it cannot read, is never touched.
 */
const OWNER_FILE = '.hrh-owner'
/**
 * How far a recorded start may lie from the live process's and still be that process. Node's uptime against the
 * system's start: on Linux /proc/stat's btime is whole seconds (0.8 s apart measured in WSL), and macOS's `ps` gives
 * seconds. Wide on purpose: a wider window can only keep a folder (a number reused that soon after its owner's start),
 * never remove a running owner's.
 */
const OWNER_START_SLACK_MS = 10_000
let ownStart: number | null = null
/** This process's start in epoch milliseconds: Node's uptime counted back from the first call. */
const ownStartMs = (): number => (ownStart ??= Math.round(Date.now() - process.uptime() * 1000))

/** A folder the harness owns: made under `parent` (mkdtemp with `prefix`), its owner record written at once. */
export function ownedTempDir(parent: string, prefix: string): string {
  const dir = fs.mkdtempSync(join(parent, prefix))
  fs.writeFileSync(join(dir, OWNER_FILE), `pid ${process.pid}\nstart ${ownStartMs()}\n`)
  return dir
}

/** A folder's owner record, or null: none, or one that does not read as `pid <n>` then `start <epoch ms>`. */
export function ownerOf(dir: string): { pid: number; start: number } | null {
  let text: string
  try {
    text = fs.readFileSync(join(dir, OWNER_FILE), 'utf8')
  } catch {
    return null
  }
  const m = /^pid (\d+)\nstart (\d+)\n$/.exec(text)
  return m ? { pid: Number(m[1]), start: Number(m[2]) } : null
}

/** `ps -o lstart=` under LC_ALL=C TZ=UTC (`Thu Dec  4 12:00:00 2026`) in epoch milliseconds, or null. */
const lstartMs = (s: string): number | null => {
  const m = /^\w{3} (\w{3}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(s.trim())
  const month = m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[1]) : -1
  return m && month >= 0 ? Date.UTC(Number(m[6]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])) : null
}

/**
 * The live processes among `pids`, each with its start in epoch milliseconds (null: it runs, its start unreadable):
 * Windows by one PowerShell query, Linux by /proc/<pid>/stat and /proc/stat's btime, any other system by `ps -o lstart=`.
 * A number missing from the map names no process now. A query that fails as a whole answers every number as running.
 */
export function liveStarts(pids: number[]): Map<number, number | null> {
  const out = new Map<number, number | null>()
  if (pids.length === 0) return out
  if (process.platform === 'win32') {
    const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    // The last line is DONE: an answer without it (the query failed or was cut short) is no answer. PowerShell's own exit
    // code says nothing here (-Command exits 1 when the last Get-Process found no process).
    const script = `$ErrorActionPreference = 'SilentlyContinue'; foreach ($i in @(${pids.join(',')})) { $p = Get-Process -Id $i; if ($null -ne $p) { $t = $null; try { $t = ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() } catch { }; if ($null -eq $t) { "$i ?" } else { "$i $t" } } }; 'DONE'; exit 0`
    const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 30_000 })
    if (r.error || !/(^|\n)DONE\r?\n?$/.test(r.stdout ?? '')) {
      for (const p of pids) out.set(p, null)
      return out
    }
    for (const line of (r.stdout ?? '').split(/\r?\n/)) {
      const m = /^(\d+) (\d+|\?)$/.exec(line.trim())
      if (m) out.set(Number(m[1]), m[2] === '?' ? null : Number(m[2]))
    }
    return out
  }
  if (process.platform === 'linux') {
    let btime: number | null = null
    try {
      btime = Number(/^btime (\d+)$/m.exec(fs.readFileSync('/proc/stat', 'utf8'))?.[1] ?? 'NaN')
    } catch {
      btime = null
    }
    const hz = Number((spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).stdout ?? '').trim()) || 100
    for (const p of pids) {
      let st: string
      try {
        st = fs.readFileSync(`/proc/${p}/stat`, 'utf8')
      } catch {
        continue
      }
      // starttime is field 22 of /proc/<pid>/stat; the fields after the command's closing parenthesis start at field 3.
      const ticks = Number(st.slice(st.lastIndexOf(')') + 2).split(' ')[19])
      out.set(p, btime === null || !Number.isFinite(btime) || !Number.isFinite(ticks) ? null : Math.round((btime + ticks / hz) * 1000))
    }
    return out
  }
  for (const p of pids) {
    const r = spawnSync('ps', ['-o', 'lstart=', '-p', String(p)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })
    const t = (r.stdout ?? '').trim()
    if (r.status === 0 && t !== '') out.set(p, lstartMs(t))
  }
  return out
}

/** What one sweep did: the folders removed, kept (their owner runs) and the removals that failed (left for a later one). */
export interface Sweep {
  removed: string[]
  kept: string[]
  failed: string[]
}

/** In each parent, removes the `hilbertraum-apply-*` folders whose recorded owner has ended (OWNER_FILE, R-2's ruling). */
export function sweepOrphans(parents: string[]): Sweep {
  const out: Sweep = { removed: [], kept: [], failed: [] }
  const found: { dir: string; pid: number; start: number }[] = []
  for (const parent of new Set(parents)) {
    let names: string[]
    try {
      names = fs.readdirSync(parent)
    } catch {
      continue
    }
    for (const name of names) {
      if (!name.startsWith('hilbertraum-apply-')) continue
      const dir = join(parent, name)
      try {
        if (!fs.lstatSync(dir).isDirectory()) continue
      } catch {
        continue
      }
      // No record, or one that cannot be read: never touched.
      const o = ownerOf(dir)
      if (o !== null) found.push({ dir, ...o })
    }
  }
  const live = liveStarts([...new Set(found.map((f) => f.pid).filter((p) => p !== process.pid))])
  live.set(process.pid, ownStartMs())
  for (const f of found) {
    const s = live.get(f.pid)
    if (live.has(f.pid) && (s === null || s === undefined || Math.abs(s - f.start) <= OWNER_START_SLACK_MS)) {
      out.kept.push(f.dir)
      continue
    }
    try {
      fs.rmSync(f.dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
      out.removed.push(f.dir)
    } catch (e) {
      out.failed.push(`${f.dir}: ${(e as Error).message}`)
    }
  }
  return out
}

/** The first harness of this process's sweep (R-2), for its log; null until one has run. */
let processSweep: Sweep | null = null
/** @internal The sweep the first harness of this process made. */
export const _processSweep = (): Sweep | null => processSweep

/** The reason a row that needs a refused write is pending on every host (T7.0c `write-refusal`; T7.10b's finding). */
export const NO_WRITE_REFUSAL = 'no means on this host (needs write-refusal: a layer that refuses exactly one named write)'
/**
 * The reason a cmd row with `before.cloud` is pending (T7.0d `cloud-files`): its only means is a Cloud Files sync root of
 * the harness's own, a change to the system that runs in the owner's admin session alone, never the user's own client.
 */
export const NO_CLOUD_FILES = "no cloud-files means on this host (needs cloud-files: a sync root of the harness's own, the owner's admin session)"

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

/** The drive before holds a link of the string form (a symbolic link within the drive; the object form names its need). */
function usesLink(before: Before, suite: Suite): boolean {
  const hasLink = (entries: Record<string, Entry | null>): boolean => Object.values(entries).some((e) => e !== null && typeof e.link === 'string')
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
  twin !== 'cmd' && ([...(ev.faults ?? []), ...(ev.bash?.faults ?? [])].some((f) => f.op === 'write' || f.op === 'append' || f.op === 'create' || f.op === 'unreadable') || (ev.unreadable ?? []).length > 0 || (ev.beforeLock?.unreadable ?? []).length > 0)

/**
 * Why this host cannot make a means one bash step's event names (T7.10b round 13; hostMeans), else null: the start
 * file's output `full` or `dead-pipe`, a file that cannot be read (`unreadable`), a pty session the start file leads
 * (`bash.sessionLeader`, T7.10b round 14); PR-7a CI round 1: the start file's output `closed` through the twin's own
 * first line (U2, closedStdoutMeans), a folder Git Bash cannot add to (`create`, W1, gitBashCreateMeans). Only asked of a
 * row that names one.
 */
function meansSkip(ev: CaseEvent, twin: CaseTwin): string | null {
  if (twin === 'cmd') return null
  const out = ev.bash?.stdout
  const faults = [...(ev.faults ?? []), ...(ev.bash?.faults ?? [])]
  // T7.15: a `beforeLock` file that cannot be read is a file mode on bash too.
  const unreadable = faults.some((f) => f.op === 'unreadable') || (ev.beforeLock?.unreadable ?? []).length > 0
  const create = process.platform === 'win32' && faults.some((f) => f.op === 'create')
  const leader = ev.bash?.sessionLeader === true
  if (out === undefined && !unreadable && !create && !leader) return null
  if (out === 'full' || out === 'dead-pipe' || unreadable || leader) {
    const m = hostMeans()
    if (out === 'full' && m.devFull) return m.devFull
    if (out === 'dead-pipe' && m.deadPipe) return m.deadPipe
    if (unreadable && m.modeDeniesRead) return m.modeDeniesRead
    // T7.10b round 14 (T7.0e round 4): a pty session led by the start file (util-linux script(1), measured).
    if (leader && m.ptySession) return m.ptySession
  }
  // PR-7a CI round 1 (U2): the start file's own first line, the repo's (REPO_SCRIPTS), measured once per line.
  if (out === 'closed') {
    const file = REPO_SCRIPTS[startFileOf(twin === 'sh-on-another-system' ? 'sh' : twin)]
    const first = file && fs.existsSync(file) ? fs.readFileSync(file, 'latin1').split('\n')[0].replace(/\r$/, '') : null
    const why = first === null ? null : closedStdoutMeans(first)
    if (why) return why
  }
  // PR-7a CI round 1 (W1): Git Bash's create fault (Windows), measured once per process.
  if (create) return gitBashCreateMeans()
  return null
}

let cmdLockRead: string | null | undefined
/**
 * `needs: cmd-file-removable` (T7.15, duties-schema.md): why this host cannot remove the file of a running apply.cmd,
 * else null. With `LockBatchFilesWhenInUse` not 0 under `Software\Microsoft\Command Processor` (HKLM, or HKCU), cmd holds
 * a running batch file (record 5.5 "The new app's start"). Read once per process with reg.exe, never set; an absent
 * value reads as 0. A removal the host refuses all the same skips the run, counted (CaseRun.beforeLockChange).
 */
function cmdFileRemovable(): string | null {
  if (cmdLockRead !== undefined) return cmdLockRead
  cmdLockRead = null
  if (process.platform !== 'win32') return (cmdLockRead = 'the cmd twin runs on Windows only')
  for (const hive of ['HKLM', 'HKCU']) {
    const r = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe'), ['query', `${hive}\\Software\\Microsoft\\Command Processor`, '/v', 'LockBatchFilesWhenInUse'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true })
    const m = /LockBatchFilesWhenInUse\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(r.stdout ?? '')
    if (m && Number.parseInt(m[1], 16) !== 0) return (cmdLockRead = `LockBatchFilesWhenInUse is 0x${m[1]} under ${hive}: cmd holds a running apply.cmd, which the harness then cannot remove (needs cmd-file-removable; no harness changes the value)`)
  }
  return cmdLockRead
}

/** The host and box conditions of one case and twin (and of a root's own `needs`). */
function conditions(suite: Suite, c: Case, twin: CaseTwin, h: Host, extraNeeds: readonly string[] = []): { skip: string | null; box: string | null } {
  let skip = twinSkip(suite.name, twin, h, (c.needs ?? []).includes('no-bash'))
  const box: string[] = []
  for (const need of [...(c.needs ?? []), ...extraNeeds]) {
    if (need === 'slow') box.push('waits longer than a CI row may (needs slow)')
    else if (need === 'dir-link') skip ??= h.dirLinks ? null : 'the drives\' file system holds no folder link (needs dir-link)'
    else if (need === 'file-symlink') skip ??= h.symlinks ? null : 'this host cannot make a symbolic link to a file (needs file-symlink: the privilege or Developer Mode on Windows)'
    else if (need === 'write-refusal') {
      // Box only, and pending on every host: no means here refuses exactly the one named write while every later write
      // lands (T7.0c `write-refusal`; T7.10b's notes say why none was built).
      box.push('needs write-refusal')
      skip ??= NO_WRITE_REFUSAL
    } else if (need === 'cloud-files') {
      // cmd: box only, and pending until the owner's admin session gives the means; sh and command: always met (their
      // rows place the root under a scratch HOME, `before.home`, and run in CI; T7.0d).
      if (twin === 'cmd') {
        box.push('needs cloud-files')
        skip ??= NO_CLOUD_FILES
      }
    } else if (need === 'volume') {
      box.push('needs a volume given whole')
      skip ??= process.env[VOLUME_VARIABLE] ? null : `no volume given (needs volume: ${VOLUME_VARIABLE}, a disk image the owner mounts)`
    } else if (need === 'no-bash') {
      box.push('needs a host with no bash')
      skip ??= h.binBash || h.usrBinBash || h.bash ? 'this host has bash (needs no-bash)' : null
    } else if (need === 'bash-only-on-path') {
      box.push('needs bash only on PATH')
      skip ??= h.binBash || h.usrBinBash ? 'this host has /bin/bash or /usr/bin/bash (needs bash-only-on-path)' : null
    } else if (need === 'sh-is-not-bash') skip ??= h.shIsNotBash ? null : "this host's /bin/sh is bash (needs sh-is-not-bash)"
    else if (need === 'fs-case-exact') skip ??= h.foldsCase ? 'the temp folder folds case (needs fs-case-exact)' : null
    else if (need === 'fs-folds-case') skip ??= h.foldsCase ? null : 'the temp folder does not fold case (needs fs-folds-case)'
    // T7.10b round 13 (T7.0e round 3, M-2, m-2): what the start file's own bash answers is measured when the row runs,
    // with the start file under test's first line (Harness._bashFacts); an unmet one skips the run, counted.
    else if (need === 'bash-drops-nul' || need === 'bash-keeps-nul' || need === 'bash-func-env') skip ??= twin === 'cmd' ? `${need} is a bash start file's need` : null
    // T7.10b round 15 (T7.0e round 5, m-2): a mode kept as set where the drives are made (hostMeans: measured; a bash
    // twin's need, asked only of a row that can otherwise run).
    else if (need === 'fs-keeps-modes') skip ??= twin === 'cmd' ? "fs-keeps-modes is a bash twin's need" : hostMeans().modesKept
    // T7.15 (duties-schema.md): the host lets the harness remove the file of a running apply.cmd (read, never set).
    else if (need === 'cmd-file-removable') skip ??= twin === 'cmd' ? cmdFileRemovable() : "cmd-file-removable is the cmd twin's need"
    else throw new Error(`${c.id}: unknown need ${need}`)
  }
  if (usesLink(beforeOf(suite, c), suite) && !h.symlinks) skip ??= 'this host cannot make a symbolic link'
  // A name the host's file system cannot hold (Windows: " * ? < > | : in a name): skipped and counted, as for a root.
  if (h.os === 'win32') {
    const os: Os = twin === 'sh-on-another-system' ? 'linux' : TWIN_OS[twin]
    const names: Names = { twin: twin === 'sh-on-another-system' ? 'sh' : twin, os, script: 'script' }
    const before = beforeOf(suite, c)
    const paths = [...basesOf(suite, before.base ?? null).flatMap((b) => Object.keys(b.entries)), ...Object.keys(before.set ?? {}), ...Object.keys(before.outside ?? {})].map((p) => fillPath(suite.name, p, names))
    const bad = paths.find((p) => p.split('/').some((seg) => /["*?<>|:]/.test(seg)))
    if (bad) skip ??= `the host file system cannot hold the name ${JSON.stringify(bad)}`
  }
  for (const s of stepsOf(suite, c)) if (h.isRoot && modeFaults(s.event, twin)) skip ??= 'root ignores the file modes a fault sets'
  // T7.10b round 13: a means this host cannot make (no /dev/full, no SIGPIPE from a dead pipe, a mode that denies no read).
  if (skip === null) for (const s of stepsOf(suite, c)) skip ??= meansSkip(s.event, twin)
  return { skip, box: box.length > 0 ? box.join('; ') : null }
}

/** A row pending on every host until a means exists says why in its title (T7.0c: `write-refusal`, `volume`; T7.0d: `cloud-files`). */
const pendingNote = (skip: string | null): string => (skip !== null && (skip === NO_WRITE_REFUSAL || skip === NO_CLOUD_FILES || skip.startsWith('no volume given')) ? ` (pending: ${skip})` : '')

/**
 * The root a case names for its drive (`before.root`, T7.0e round 5: a root of the suite's `roots` by its id, made by its
 * name), else null: the plain root.
 */
export function caseRoot(suite: Suite, c: Case): RootName | null {
  const id = beforeOf(suite, c).root
  if (id === undefined) return null
  const r = suite.roots.names.find((n) => n.id === id)
  if (!r) throw new Error(`${suite.name}: ${c.id}: before.root names no root: ${id}`)
  return r
}

/** The rows of one row file: every case of `files` (case files of the suite) for each twin of `script`. */
export function rowsFor(suite: SuiteName, script: ScriptTwin, files: string[], h: Host = host()): Row[] {
  const s = loadSuite(suite)
  const rows: Row[] = []
  for (const twin of twinsOf(suite, script)) {
    for (const [id, c] of s.cases) {
      if (!files.includes(s.fileOf.get(id) ?? '') || !c.twins.includes(twin)) continue
      // T7.10b round 15: a case that names its root (`before.root`) runs there, with the root's own needs and name check.
      const root = caseRoot(s, c)
      const cond = conditions(s, c, twin, h, root?.needs ?? [])
      const box = cond.box
      let skip = cond.skip
      if (!skip && root !== null && !nameFits(root.name)) skip = 'the host file system cannot hold this name'
      rows.push({ suite, caseId: id, file: s.fileOf.get(id) ?? '', twin, root, title: `${id} [${twin}]${root ? ` root=${root.id}` : ''}${box ? ` (box only: ${box})` : ''}${pendingNote(skip)}`, skip, box })
    }
  }
  return rows
}

/**
 * The hostile-root rows: every root of the suite's `roots` by every scenario it runs (its own `scenarios`, else the
 * list's), for each twin of `script` the root names. CI takes a fixed subset in which every root stands once and every
 * scenario at least once: root i (in file order, per twin) with scenario i mod (number of the list's scenarios); a root
 * with its own `ci` stands with each of those scenarios instead; a `box` root never stands in CI. The rest of the product
 * is box-only. A `kind` root is the root of a drive letter: `subst` (Windows; the harness maps a free letter) or
 * `volume-root` (a volume given whole, `needs: volume`).
 */
export function rootRowsFor(suite: SuiteName, script: ScriptTwin, h: Host = host()): Row[] {
  const s = loadSuite(suite)
  const rows: Row[] = []
  for (const twin of twinsOf(suite, script)) {
    const names = s.roots.names.filter((n) => n.twins.includes(twin))
    names.forEach((root, i) => {
      for (const scenario of root.scenarios ?? s.roots.scenarios) {
        const c = caseOf(s, scenario)
        if (!c.twins.includes(twin)) continue
        const cond = conditions(s, c, twin, h, root.needs ?? [])
        const ci = !root.box && (root.ci ? root.ci.includes(scenario) : scenario === s.roots.scenarios[i % s.roots.scenarios.length])
        const box = [cond.box, root.box ? 'a box root' : null, ci ? null : 'the full product of roots and scenarios'].filter((b) => b !== null).join('; ') || null
        let skip = cond.skip
        if (!skip && root.kind === 'subst' && h.os !== 'win32') skip = 'subst is a Windows command (a subst root)'
        if (!skip && root.kind === undefined && !nameFits(root.name)) skip = 'the host file system cannot hold this name'
        rows.push({ suite, caseId: scenario, file: 'roots', twin, root, title: `${scenario} [${twin}] root=${root.id}${box ? ` (box only: ${box})` : ''}${pendingNote(skip)}`, skip, box })
      }
    })
  }
  return rows
}

// ---------------------------------------------------------------------------------------------------------------------
// The joint rows (T7.13; plan P7 "Tests": a start file's rule 1 delegates to the real apply and the drive converges, the
// kill-point matrix's second half, the cross-OS resume; Δ-93 rows 6, 9, 16)
//
// A joint row runs a journal-states case with the twin's own start file in front of it: the real start file at its root
// name, the real apply scripts in updates/applying/, the start file started as a double-click starts it (start-file-cases
// schema.md `run: start`), and rule 1 starting `apply resume` there (record 5.6 "Rule 1"). Its expected end is composed
// from the goldens and the record, never from a run:
// - The drive before is the case's, but every entry of the stand-in that the case plants at the twin's start-file root
//   name is the twin's real start file, byte for byte (executable on sh and command): the start file the state holds is
//   release 1's own. Every `is` of that stand-in in the expected end then means those bytes, and staged.txt lists their
//   size. The apply copies, moves and renames start files as bytes it never reads (record 5.5 "Start files"; C12: no
//   hash), so its end is the case's end.
// - The start file prints nothing, appends no line and exits 0 when rule 1 hands over (start-file-cases r1-first-resume:
//   printed [], log [], exit 0); it makes the lowest free launch-<n>, which the apply that takes the lock deletes with
//   every other marker (record 5.5 "Markers on the lock"), so the case's `log`, `lastResult`, `started` (the CE-1 order
//   and the two variables included) and `after` are the joint row's. The case's `exit` is the apply's code, which a
//   detached resume hands no one: not asserted.
// - `cross-os` (record 5.5, the one state machine both twins resume; 5.11 "The other twin and the other system";
//   cross-os.json): updates/applying/handoff.txt comes from another computer: its `pid` names a process alive on this
//   host that has nothing to do with the update (on sh and command one whose `comm` is HilbertRaum, so only `os` and
//   `boot` keep the wait from it; on cmd a node process: apply.cmd reads no pid, 5.5 "Reading handoff.txt"), `os
//   {host.os}` becomes `os {other.os}` and `boot {host.boot}` `boot {host.boot+3600}` (another os or boot already there
//   stays). The wait gate (5.5 "Wait, macOS and Linux": only this system's `os`, a `boot` within 300 s) never waits for
//   that process, so the end is the case's, as cross-os.json's sameAs rows state; with `budget 30` a wait for it would end
//   as `timeout` instead. The process must still be alive once the run has ended, else the row proved nothing (a harness
//   failure).
// - `kill` (the kill-point matrix, plan P7 "Tests"; record 5.5 "Lock, cmd" and "Lock, bash"): step 1 is the park case as
//   it is written, its mid-state asserted at the park; the script is then killed there while parked (`taskkill /T /F`;
//   bash a SIGKILL of its process group), never released first. Step 2 is the start file, as above, on the drive the kill
//   left, with `resume`'s expected end: the park leaves the state that golden starts from (first-out-move: the journal and
//   unconfirmed.txt written, nothing moved, J2; bash after the linux in-move: every system at `to`, no step file, J4),
//   plus the dead run's lock: cmd's apply.lock, whose handle died with the process; bash's apply.lock.d naming a dead pid,
//   which the next instance takes over as stale (j3-resume-stale-bash-lock is sameAs j3-resume). The token of
//   unconfirmed.txt is matched by shape, whichever run wrote it.
// - `rule1`: the case's own drive (a state with no handoff.txt to come from elsewhere).

export type JointKind = 'rule1' | 'cross-os' | 'kill'
export interface JointSpec {
  kind: JointKind
  /** `kill`: the resume case whose expected end step 2 takes. */
  resume?: string
}
export interface JointCase extends JointSpec {
  caseId: string
  /** The state of table B.5 (or the record's other named state) the row starts from, for the reader. */
  state: string
}

/**
 * The joint rows' cases. `cross-os`: every named journal state (table B.5's J0 to J6 and J4 saved, a run that found
 * `done`, a `timeout` left behind) by its resume golden, and cross-os.json's four fixtures (written by the other twin or
 * handed off elsewhere); `rule1`: applying/ holding only the scripts (5.5 "Nothing to resume"), which has no
 * handoff.txt; `kill`: the parked cases with a resume golden for the state the park leaves (no resume golden starts
 * from the J2 that the back park or the unknown-and-none park leaves, so those two are not joint rows).
 */
export const JOINT_CASES: readonly JointCase[] = [
  { caseId: 'j0-resume', kind: 'cross-os', state: 'J0 handed off' },
  { caseId: 'j1-resume', kind: 'cross-os', state: 'J1 acknowledged' },
  { caseId: 'j2-resume', kind: 'cross-os', state: 'J2 journal open' },
  { caseId: 'j3-resume', kind: 'cross-os', state: 'J3 swapping' },
  { caseId: 'j4-resume', kind: 'cross-os', state: 'J4 swapped' },
  { caseId: 'j4-saved-resume', kind: 'cross-os', state: 'J4 saved' },
  { caseId: 'j5-resume', kind: 'cross-os', state: 'J5 start files done' },
  { caseId: 'j6-resume', kind: 'cross-os', state: 'J6 recorded' },
  { caseId: 'j6-done-resume', kind: 'cross-os', state: 'done (J6 and done)' },
  { caseId: 'timeout-state-resume', kind: 'cross-os', state: 'timeout (J1 and its line)' },
  { caseId: 'cross-os-j3-written-by-cmd', kind: 'cross-os', state: 'J3, written by apply.cmd on Windows' },
  { caseId: 'cross-os-j3-written-by-bash', kind: 'cross-os', state: 'J3, written by apply.sh on Linux' },
  { caseId: 'cross-os-j0-handed-off-elsewhere', kind: 'cross-os', state: 'J0, handed off on another system' },
  { caseId: 'cross-os-j4-saved-written-by-other-twin', kind: 'cross-os', state: 'J4 saved, written by the other twin' },
  { caseId: 'nothing-only-scripts-resume', kind: 'rule1', state: 'applying/ with only the scripts' },
  { caseId: 'j2-journal-as-written-forward', kind: 'kill', resume: 'j2-resume', state: 'killed at the first out-move (J2)' },
  { caseId: 'j0-linux-member-has-its-bit-when-it-arrives', kind: 'kill', resume: 'j4-resume', state: 'killed after the linux in-move (J4)' }
]

/** Each twin's start file (start-file-cases/drive.json `twins.<twin>.start`), at its root name. */
export function startFileOf(twin: 'cmd' | 'sh' | 'command'): string {
  const name = loadSuite('start-file-cases').drive.twins[twin]?.start
  if (!name) throw new Error(`start-file-cases/drive.json names no start file for ${twin}`)
  return name
}

/** A joint row's steps: the start file in front of the case, or for `kill` the park, then the start file (above). */
export function jointSteps(suite: Suite, c: Case, joint: JointSpec): { event: CaseEvent; expect: Expect }[] {
  const start: CaseEvent = { run: 'start' }
  if (joint.kind !== 'kill') return [{ event: start, expect: expectOf(suite, c) }]
  if (!joint.resume) throw new Error(`${c.id}: a kill row names no resume case`)
  return [{ event: c.event ?? {}, expect: expectOf(suite, c) }, { event: start, expect: expectOf(suite, caseOf(suite, joint.resume)) }]
}

/**
 * What makes a case unfit for a joint row (empty: fit): the composition above holds only for a resume whose event is
 * `start: rule1` and nothing else (a hold, a fault or an inherited variable of the apply's own start would be dropped),
 * whose end is terminal, and whose drive plants a stand-in at the twin's start-file root name; a kill row's case parks a
 * hand-off, and its resume case is such a resume.
 */
export function jointUnfit(jc: JointCase, twin: 'cmd' | 'sh' | 'command'): string[] {
  const s = loadSuite('journal-states')
  const out: string[] = []
  const c = s.cases.get(jc.caseId)
  if (!c) return [`${jc.caseId}: no such case`]
  const resumeFit = (r: Case, what: string): void => {
    if (JSON.stringify(r.event) !== JSON.stringify({ start: 'rule1' })) out.push(`${what} ${r.id}: its event is ${JSON.stringify(r.event)}, not exactly {"start":"rule1"}`)
    if (!/^T-/.test(expectOf(s, r).state ?? '')) out.push(`${what} ${r.id}: its end ${expectOf(s, r).state} is not terminal`)
    if (!r.twins.includes(twin)) out.push(`${what} ${r.id}: no ${twin} twin`)
  }
  if (jc.kind === 'kill') {
    const ev = c.event ?? {}
    if (ev.start !== 'handoff' || !ev.park || Object.keys(ev).some((k) => k !== 'start' && k !== 'park')) out.push(`${c.id}: a kill row's case parks a hand-off and nothing else, not ${JSON.stringify(ev)}`)
    const r = jc.resume ? s.cases.get(jc.resume) : undefined
    if (!r) out.push(`${c.id}: the resume case ${jc.resume ?? '(none)'} does not exist`)
    else resumeFit(r, 'the resume case')
  } else resumeFit(c, 'the case')
  if (!c.twins.includes(twin)) out.push(`${c.id}: no ${twin} twin`)
  const name = startFileOf(twin)
  let planted: Entry | null | undefined
  for (const b of basesOf(s, beforeOf(s, c).base ?? null)) if (name in b.entries) planted = b.entries[name]
  const set = beforeOf(s, c).set ?? {}
  if (name in set) planted = set[name]
  if (!planted?.stand) out.push(`${c.id}: the drive plants no stand-in at ${name}`)
  if (jc.kind === 'cross-os') {
    const h = [...basesOf(s, beforeOf(s, c).base ?? null).map((b) => b.entries['updates/applying/handoff.txt']), set['updates/applying/handoff.txt']].filter((e) => e !== undefined).pop()
    if (!h?.lines?.some((l) => l.startsWith('pid '))) out.push(`${c.id}: no handoff.txt with a pid line to come from another computer`)
  }
  return out
}

/** The joint rows of a script's twins (cmd: cmd; sh: sh and command), each with its host conditions (both cases' needs). */
export function jointRowsFor(script: ScriptTwin, h: Host = host()): Row[] {
  const s = loadSuite('journal-states')
  const rows: Row[] = []
  for (const twin of script === 'cmd' ? (['cmd'] as const) : (['sh', 'command'] as const)) {
    for (const jc of JOINT_CASES) {
      const c = caseOf(s, jc.caseId)
      if (!c.twins.includes(twin)) continue
      const unfit = jointUnfit(jc, twin)
      if (unfit.length > 0) throw new Error(`joint row ${jc.caseId} [${twin}]: ${unfit.join('; ')}`)
      const own = conditions(s, c, twin, h)
      const resume = jc.resume ? conditions(s, caseOf(s, jc.resume), twin, h) : { skip: null, box: null }
      const skip = own.skip ?? resume.skip
      const box = [own.box, resume.box].filter((b) => b !== null).join('; ') || null
      const name = `joint ${jc.kind}: ${jc.caseId}${jc.resume ? ` then ${jc.resume}` : ''} [${twin}]`
      rows.push({ suite: 'journal-states', caseId: jc.caseId, file: s.fileOf.get(jc.caseId) ?? '', twin, root: null, title: `${name}${box ? ` (box only: ${box})` : ''}${pendingNote(skip)}`, skip, box, joint: { kind: jc.kind, ...(jc.resume ? { resume: jc.resume } : {}) } })
    }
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

const KNOWN_WORDS = new Set(['script', 'start', 'apply', 'other.apply', 'os', 'other.os', 'pid', 'pid.dead', 'pid.other', 'pid.pad10', 'pid.pad11', 'host.os', 'host.boot', 'host.boot+3600', 'host.boot.pad13', 'live.pid', 'live.lstart', 'live.lstart.wide', 'host.path', 'appdir', 'wait', 'wait0', 'outside'])
/** Every need a case may name (both schema.md files; T7.0c added dir-link, file-symlink, write-refusal, volume; T7.0d cloud-files; T7.0e round 5 fs-keeps-modes; T7.0g's duties-schema.md cmd-file-removable). */
export const KNOWN_NEEDS = ['slow', 'no-bash', 'sh-is-not-bash', 'bash-only-on-path', 'fs-folds-case', 'fs-case-exact', 'dir-link', 'file-symlink', 'write-refusal', 'volume', 'cloud-files', 'bash-drops-nul', 'bash-keeps-nul', 'bash-func-env', 'fs-keeps-modes', 'cmd-file-removable'] as const
/** Every end a case may name (journal-states/schema.md "The expected end"; duties-schema.md's three, T7.15). */
export const KNOWN_STATES = ['T-done', 'T-refused', 'T-io-error', 'T-aborted', 'T-nothing', 'timeout', 'lock-busy', 'refused-to-run', 'no-bash', 'cut-script', 'waiting', 'parked', 'lock-not-made', 'yielded', 'ended-at-once', 'ended-at-next-line'] as const
const KNOWN_FNS = new Set(['artifact', 'app', 'app.lower', 'other.app'])
/** The fault ops the harness makes (both schema.md files; `mode` and `no-program`: T7.0e S6, S7, bash stubs; `unreadable`: T7.0e round 3, a file mode). */
export const KNOWN_FAULT_OPS = ['move', 'copy', 'write', 'append', 'delete', 'create', 'mode', 'no-program', 'unreadable'] as const
const ENTRY_KEYS =['text', 'lines', 'hex', 'empty', 'dir', 'script', 'stand', 'staged', 'link'] as const

/**
 * The keys the harness reads, by where they stand in a case of either folder (T7.10 review m-1): a key outside its
 * place's list would change nothing in silence, so lintCase names it; and the shared test files hold these lists equal
 * to the keys the goldens use, place by place. Maps whose keys are data (env, exportedFunctions, sizes, only, paths,
 * byTwin's twins, noEntryUnder, kept, cloud) are not places; their values are, where they are objects.
 */
export const KEYS_BY_PLACE: Record<string, readonly string[]> = {
  case: ['id', 'why', 'twins', 'needs', 'before', 'event', 'expect', 'sameAs', 'but', 'steps', 'tokenIs'],
  but: ['log'],
  before: ['base', 'set', 'sameAs', 'outside', 'spell', 'cloud', 'home', 'through', 'root'],
  'home{}': ['at', 'through', 'given'],
  'through{}': ['kind'],
  entry: ['text', 'lines', 'eol', 'hex', 'empty', 'dir', 'script', 'cut', 'stand', 'staged', 'sizes', 'link', 'x'],
  'link{}': ['kind', 'to', 'holds'],
  step: ['event', 'expect'],
  event: ['start', 'run', 'argv', 'cwd', 'shell', 'cmd', 'bash', 'held', 'attributes', 'running', 'faults', 'lockHolder', 'env', 'unsetEnv', 'exportedFunctions', 'endAfter', 'park', 'unreadable', 'note', 'instances', 'sync', 'applyLives', 'beforeLock'],
  beforeLock: ['set', 'becomes', 'unreadable'],
  becomes: ['base', 'set'],
  'event.cmd': ['held', 'replaceAtPause', 'delayedExpansion'],
  'event.bash': ['faults', 'pid', 'app', 'live', 'stdout', 'byRelativePath', 'sessionLeader'],
  'event.bash.app': ['comm', 'lives'],
  'event.bash.live': ['note'],
  held: ['path', 'share', 'until', 'when', 'note'],
  fault: ['op', 'from', 'to', 'path', 'in', 'note', 'times', 'stores', 'program'],
  attribute: ['path', 'readOnly'],
  running: ['path', 'note'],
  park: ['at', 'from', 'to'],
  sync: ['op', 'path', 'until', 'note'],
  unreadable: ['path', 'until'],
  expect: ['state', 'log', 'lastResult', 'started', 'startedEnv', 'exit', 'budgetUsed', 'after', 'printed', 'pick'],
  'log{}': ['byTwin', 'nAtLeast', 'anyOrder', 'text', 'time'],
  'log.instances': ['instances'],
  'log.instances.both': ['one', 'other'],
  'log.instances.other': ['anyOf'],
  'lastResult{}': ['line', 'readerValid', 'whyNot'],
  'printed{}': ['today', 'pause', 'verbatim'],
  started: ['byTwin', 'artifact', 'open', 'app', 'inPlace', 'picked', 'apply', 'cwd', 'env'],
  startedEnv: ['unset', 'noEntryUnder', 'kept'],
  'exit{}': ['byTwin'],
  after: ['paths', 'only', 'rest', 'mayExist', 'unstated', 'outside'],
  pathExpect: ['absent', 'is', 'x', 'lines', 'eol', 'empty', 'dir', 'unchanged', 'bashOwner', 'link'],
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
    if (isObj(m)) for (const e of Object.values(m)) if (at('entry', e) && isObj(e) && isObj(e.link)) at('link{}', e.link)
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
    at('sync', e.sync)
    each('unreadable', e.unreadable)
    // T7.15: `beforeLock`, its entries and the drive it `becomes` (its base's entries too).
    const bl = at('beforeLock', e.beforeLock)
    if (bl) {
      entries(bl.set)
      const to = at('becomes', bl.becomes)
      if (to) {
        entries(to.set)
        if (typeof to.base === 'string' && suite.drive.bases[to.base]) for (const b of basesOf(suite, to.base)) entries(b.entries)
      }
      each('unreadable', bl.unreadable)
    }
  }
  const started = (v: unknown): void => {
    const s = at('started', v)
    if (s && isObj(s.byTwin)) for (const one of Object.values(s.byTwin)) at('started', one)
  }
  const expectAt = (v: unknown): void => {
    const x = at('expect', v)
    if (!x) return
    each('log{}', x.log)
    const inst = at('log.instances', x.log)
    if (inst) {
      const both = at('log.instances.both', inst.instances)
      if (both) at('log.instances.other', both.other)
    }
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
  at('but', c.but)
  const before = at('before', c.before)
  if (before) {
    entries(before.set)
    entries(before.outside)
    at('home{}', before.home)
    at('through{}', before.through)
  }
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
  for (const n of c.needs ?? []) if (!(KNOWN_NEEDS as readonly string[]).includes(n)) say(`unknown need ${n}`)
  const unknownKeys = new Set<string>()
  keysOfCase(suite, c, (place, key) => {
    if (!(KEYS_BY_PLACE[place] ?? []).includes(key)) unknownKeys.add(`unknown key ${key} in ${place}`)
  })
  for (const u of unknownKeys) say(u)
  // T7.10b round 10 (T7.0e S6, S7): every fault op is one the harness makes; `mode` names a path, `no-program` a plain
  // command name; both are bash stubs, with no means on cmd.
  for (const s of steps) {
    // PR-7a exit review L-2: a hold taken when its file appears is judged, when it was not taken, by the name that file is
    // renamed to (heldTarget); journal.tmp's hold is the access rule, which does not race.
    for (const hd of [...(s.event.held ?? []), ...(s.event.cmd?.held ?? [])]) {
      if (hd.when === 'created' && !/(^|\/)journal\.tmp$/.test(hd.path) && heldTarget(hd.path) === null) say(`a when-created hold on ${hd.path}, whose rename target schema.md does not name`)
    }
    for (const f of [...(s.event.faults ?? []), ...(s.event.bash?.faults ?? [])]) {
      if (!(KNOWN_FAULT_OPS as readonly string[]).includes(f.op)) say(`a fault op the harness does not make: ${String(f.op)}`)
      if (f.op === 'mode' && typeof f.path !== 'string') say('a mode fault without its path')
      if (f.op === 'no-program' && !(typeof f.program === 'string' && /^[A-Za-z0-9._+-]+$/.test(f.program))) say(`a no-program fault without a plain program name: ${JSON.stringify(f.program)}`)
      if ((f.op === 'mode' || f.op === 'no-program') && twin === 'cmd') say(`a ${f.op} fault on cmd (a bash stub; cmd has no such means)`)
      // T7.10b round 13 (T7.0e round 3, m-6): a file mode, bash's; it names a file.
      if (f.op === 'unreadable' && typeof f.path !== 'string') say('an unreadable fault without its path')
      if (f.op === 'unreadable' && twin === 'cmd') say('an unreadable fault on cmd (a file mode; cmd has no such means here)')
    }
    // T7.10b round 13 (T7.0e round 3): the start file's output, its start by a relative path, the apply-recorder's life.
    const b = s.event.bash
    if (b?.stdout !== undefined && !['closed', 'full', 'dead-pipe'].includes(b.stdout)) say(`bash.stdout is closed, full or dead-pipe, not ${JSON.stringify(b.stdout)}`)
    if ((b?.stdout !== undefined || b?.byRelativePath !== undefined) && suite.name !== 'start-file-cases') say('bash.stdout and bash.byRelativePath are a start file\'s')
    if (b?.byRelativePath !== undefined && b.byRelativePath !== true) say(`bash.byRelativePath is true or absent, not ${JSON.stringify(b.byRelativePath)}`)
    if (b?.byRelativePath === true && (before.home || before.through)) say('bash.byRelativePath with before.home or before.through: the root is placed one way')
    // T7.10b round 14 (T7.0e round 4, R2-m5 (a)): a pty session the start file leads: a plain start of a bash start
    // file, in its own spawn form (no other output, no relative name).
    if (b?.sessionLeader !== undefined) {
      if (b.sessionLeader !== true) say(`bash.sessionLeader is true or absent, not ${JSON.stringify(b.sessionLeader)}`)
      if (suite.name !== 'start-file-cases' || twin === 'cmd') say("bash.sessionLeader is a bash start file's")
      if (s.event.run !== 'start') say('bash.sessionLeader on a step that is no plain start (run: start)')
      if (b.stdout !== undefined || b.byRelativePath !== undefined) say('bash.sessionLeader with bash.stdout or bash.byRelativePath: the start file is started one way')
    }
    // T7.10b round 14 (T7.0e round 4, R2-m4): an inherited SHELLOPTS is proven by the harness's own BASH_ENV (step), so
    // the case gives no BASH_ENV of its own, and no option that would make that file's lines show (verbose, xtrace).
    const so = s.event.env?.SHELLOPTS
    if (so !== undefined && twin !== 'cmd') {
      if (s.event.env?.BASH_ENV !== undefined) say('env BASH_ENV with SHELLOPTS: the harness proves SHELLOPTS through a BASH_ENV of its own')
      const shown = so.split(':').filter((o) => o === 'verbose' || o === 'xtrace')
      if (shown.length > 0) say(`env SHELLOPTS names ${shown.join(' and ')}: the harness's BASH_ENV, which proves SHELLOPTS, would print its own lines`)
    }
    if (s.event.applyLives !== undefined) {
      const n = Number(/^(\d+)s$/.exec(s.event.applyLives)?.[1] ?? 'NaN')
      if (!(n >= 1 && n <= 10)) say(`applyLives is 1s to 10s, not ${JSON.stringify(s.event.applyLives)}`)
      const st = s.expect.started
      const mine = st && typeof st === 'object' && 'byTwin' in st ? st.byTwin[twin === 'sh-on-another-system' ? 'sh' : twin] ?? null : st ?? null
      if (suite.name !== 'start-file-cases' || !mine?.apply) say('applyLives on a step that starts no apply (rule 1\'s resume of a start file)')
    }
    // T7.10b round 15 (T7.0e round 5, m-1): a cmd start file's cmd with delayed expansion on.
    const dx = s.event.cmd?.delayedExpansion
    if (dx !== undefined) {
      if (dx !== true) say(`cmd.delayedExpansion is true or absent, not ${JSON.stringify(dx)}`)
      if (suite.name !== 'start-file-cases' || twin !== 'cmd') say("cmd.delayedExpansion is a cmd start file's")
    }
    // T7.15 (duties-schema.md): `beforeLock` holds an apply before its lock, one way at a time; the end a case names is
    // one the schemas define.
    const bl = s.event.beforeLock
    if (bl !== undefined) {
      if (suite.name !== 'journal-states') say("beforeLock outside journal-states (an apply script's lock)")
      if (bl.set === undefined && bl.becomes === undefined && bl.unreadable === undefined) say('beforeLock that changes nothing')
      if (bl.set !== undefined && bl.becomes !== undefined) say('beforeLock with both set and becomes')
      if (bl.becomes !== undefined && bl.becomes.base === undefined && bl.becomes.set === undefined) say('beforeLock.becomes names no drive')
      if (s.event.park || s.event.sync || s.event.instances || s.event.lockHolder || s.event.endAfter || s.event.run) say('beforeLock with park, sync, instances, lockHolder, endAfter or a start file: the apply is held one way')
      for (const u of bl.unreadable ?? []) if (typeof u.path !== 'string' || !(u.until === 'end' || /^[1-9]\d*s$/.test(u.until))) say(`a beforeLock unreadable the harness cannot make: ${JSON.stringify(u)}`)
    }
    // #1156: a put-back names its point, and is held by stubs of its own; only `third-takes` needs the third instance.
    const sy = s.event.sync
    if (sy !== undefined) {
      const want = sy.op === 'create' ? 2 : sy.until === 'third-takes' ? 3 : 2
      if (sy.op === 'create' ? sy.until !== undefined : sy.op !== 'put-back' || !(KNOWN_PUT_BACKS as readonly (string | undefined)[]).includes(sy.until)) say(`a sync the harness cannot make: ${JSON.stringify(sy)}`)
      if (s.event.instances !== want) say(`this sync needs event.instances: ${want}`)
      if (sy.op === 'put-back' && (s.event.faults || s.event.park)) say('a put-back sync with faults or park: mv, mkdir and rm are stubbed one way')
    }
    if (s.expect.state !== undefined && !(KNOWN_STATES as readonly string[]).includes(s.expect.state)) say(`an end the schemas do not name: ${s.expect.state}`)
  }
  if (c.but !== undefined && (c.expect !== undefined || c.sameAs === undefined)) say("but without sameAs, or beside the case's own expect")
  if ((c.needs ?? []).includes('cmd-file-removable') && twin !== 'cmd') say("need cmd-file-removable on a bash twin (the cmd twin's)")
  for (const n of c.needs ?? []) if ((n === 'bash-drops-nul' || n === 'bash-keeps-nul' || n === 'bash-func-env') && twin === 'cmd') say(`need ${n} on cmd (a bash start file's)`)
  // T7.10b round 15 (T7.0e round 5): `before.root`, a root of roots-env.json made by its name; `fs-keeps-modes`, a bash
  // twin's need, which a start-file case with an artifact planted without its execute bit names.
  if (before.root !== undefined) {
    const r = suite.name === 'start-file-cases' ? suite.roots.names.find((n) => n.id === before.root) : undefined
    if (!r || r.kind !== undefined) say(`before.root names no root of roots-env.json that is made by its name: ${JSON.stringify(before.root)}`)
    else if (!r.twins.includes(twin)) say(`before.root ${r.id} is no root of this twin`)
    if (before.home || before.through) say('before.root with before.home or before.through: the root is placed one way')
  }
  if ((c.needs ?? []).includes('fs-keeps-modes') && twin === 'cmd') say("need fs-keeps-modes on cmd (a bash twin's)")
  const lockEntries = (bl: BeforeLock | undefined): (Entry | null)[] => {
    if (!bl) return []
    let based: (Entry | null)[] = []
    try {
      based = basesOf(suite, bl.becomes?.base ?? null).flatMap((b) => Object.values(b.entries))
    } catch (e) {
      say(`beforeLock.becomes: ${(e as Error).message}`)
    }
    return [...Object.values(bl.set ?? {}), ...Object.values(bl.becomes?.set ?? {}), ...based]
  }
  const entries = [...basesOf(suite, before.base ?? null).flatMap((b) => Object.values(b.entries)), ...Object.values(before.set ?? {}), ...Object.values(before.outside ?? {}), ...steps.flatMap((s) => lockEntries(s.event.beforeLock))]
  if (suite.name === 'start-file-cases' && twin !== 'cmd' && entries.some((e) => e?.x === false) && !(c.needs ?? []).includes('fs-keeps-modes')) say('an entry planted without its execute bit (x: false) without needs fs-keeps-modes')
  for (const e of entries) {
    if (e === null) continue
    const kinds = ENTRY_KEYS.filter((k) => e[k] !== undefined && e[k] !== false)
    if (kinds.length !== 1) say(`an entry of ${kinds.length} kinds: ${JSON.stringify(e)}`)
    if (e.stand && !suite.drive.stands[e.stand]) say(`no stand-in ${e.stand}`)
    if (typeof e.link === 'object' && (!['dir', 'file'].includes(e.link.kind) || !e.link.to.startsWith('{outside}/') || (e.link.holds !== undefined && e.link.holds !== 'base'))) say(`a link the harness cannot make: ${JSON.stringify(e.link)}`)
  }
  // T7.0d's placements, as the harness can make them: a `cloud` path is the root or an entry of the drive before of its
  // kind (a folder, or a planted file); `home` and `through` name relative paths; the needs that gate them are named.
  const planted = new Map<string, Entry>()
  for (const set of [...basesOf(suite, before.base ?? null).map((b) => b.entries), before.set ?? {}]) {
    for (const [p, e] of Object.entries(set)) {
      if (e === null) planted.delete(p)
      else planted.set(p, e)
    }
  }
  const isFolder = (p: string): boolean => p === '' || planted.get(p)?.dir === true || [...planted.keys()].some((k) => k.startsWith(`${p}/`))
  for (const [p, kind] of Object.entries(before.cloud ?? {})) {
    if (!['folder', 'file', 'file-online-only'].includes(kind)) say(`a cloud kind the schema does not name: ${p} ${String(kind)}`)
    else if (kind === 'folder' ? !isFolder(p) : !planted.has(p) || isFolder(p)) say(`a cloud ${kind} at ${JSON.stringify(p)}, which the drive before does not hold as one`)
  }
  if (before.cloud && !(c.needs ?? []).includes('cloud-files')) say('before.cloud without needs cloud-files')
  const relPath = (p: unknown): boolean => typeof p === 'string' && p !== '' && !p.startsWith('/') && !p.split('/').some((s) => s === '' || s === '.' || s === '..')
  if (before.home) {
    const hm = before.home
    if (!relPath(hm.at) || (hm.through !== undefined && !relPath(hm.through)) || (hm.given !== undefined && hm.given !== 'link' && hm.given !== 'trailing-slash' && hm.given !== 'upper-case')) say(`a home the harness cannot make: ${JSON.stringify(hm)}`)
    if (hm.through !== undefined && (hm.through === hm.at || hm.through.startsWith(`${hm.at}/`) || hm.at.startsWith(`${hm.through}/`))) say(`a home link at or around its own root: ${JSON.stringify(hm)}`)
  }
  if (before.through) {
    if (before.through.kind !== 'dir') say(`a through the harness cannot make: ${JSON.stringify(before.through)}`)
    if (!(c.needs ?? []).includes('dir-link')) say('before.through without needs dir-link')
    if (before.home && twin !== 'cmd') say('before.through and before.home together: the root is placed one way')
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
    if (x.log !== undefined && !Array.isArray(x.log) && !((s.event.instances ?? 1) > 1)) say('log by instances without event.instances')
    for (const l of Array.isArray(x.log) ? x.log : []) {
      if (typeof l === 'object' && 'byTwin' in l && l.byTwin[key] === undefined && !(key !== 'cmd' && l.byTwin.bash !== undefined)) say(`a log byTwin without ${key}`)
      // T7.0e S8: a line with an empty time field, bash's (cmd's lines carry `d="…"`).
      if (typeof l === 'object' && 'text' in l && (typeof l.text !== 'string' || l.time !== 'empty' || key === 'cmd')) say(`a log line with an empty time the harness cannot read for ${key}: ${JSON.stringify(l)}`)
    }
    if (x.started && typeof x.started === 'object' && 'byTwin' in x.started && !(key in x.started.byTwin)) say(`started byTwin without ${key}`)
    // T7.0e round 2 (M-2): `cmd.replaceAtPause` is true or absent, on a start file's start (never /check) whose end for
    // the cmd twin holds cmd's pause: the row waits for that prompt (schema.md "The event").
    const rp = s.event.cmd?.replaceAtPause
    if (rp !== undefined) {
      if (rp !== true) say(`cmd.replaceAtPause is true or absent, not ${JSON.stringify(rp)}`)
      if (suite.name !== 'start-file-cases') say('cmd.replaceAtPause outside start-file-cases (a start file waits at a pause; an apply never does)')
      else if (key === 'cmd') {
        if (s.event.run === 'check') say('cmd.replaceAtPause on a /check start, which never pauses')
        if (!(x.printed ?? []).some((p) => typeof p === 'object' && 'pause' in p && p.pause === 'cmd')) say('cmd.replaceAtPause on a start whose printed holds no {"pause": "cmd"}')
      }
    }
    // T7.0e round 2 (m-2): an apply's `env` map (cmd; its stand-in records the names, as plain names in HRH_APPENV), each
    // value a string or null; `env` on an app is "root" alone.
    const mine = x.started && typeof x.started === 'object' && 'byTwin' in x.started ? x.started.byTwin[key] ?? null : x.started ?? null
    const env: unknown = mine?.env
    if (mine && env !== undefined && env !== 'root') {
      if (typeof env !== 'object' || env === null || Array.isArray(env)) say(`started env ${JSON.stringify(env)}: "root" on an app, a map on an apply`)
      else {
        if (!mine.apply) say('started env map on a start that is no apply (an app takes env "root")')
        if (key !== 'cmd') say("started env map on a bash twin: the apply's env map is the cmd stand-in's to record")
        for (const [k, v] of Object.entries(env)) {
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) say(`started env name ${JSON.stringify(k)} is no plain name`)
          if (v !== null && typeof v !== 'string') say(`started env ${k}: a string or null, not ${JSON.stringify(v)}`)
        }
      }
    }
    for (const p of x.printed ?? []) {
      if (typeof p === 'object' && 'today' in p && !today?.markers[p.today]?.[key as 'cmd' | 'sh' | 'command']) say(`today-lines.json has no ${p.today} for ${key}`)
    }
  }
  return problems
}

// ---------------------------------------------------------------------------------------------------------------------
// Placeholders

const OTHER_OS: Record<Os, Os> = { win32: 'darwin', darwin: 'win32', linux: 'win32' }
/**
 * `{other.os}` of a twin (schema.md "Placeholders"): in start-file-cases the system of `{other.app}` (T7.0e's m-6
 * note, the orchestrator's sentence, round 10): linux for cmd and command (the AppImage), win32 for sh (the portable
 * exe); in journal-states another one of the three (OTHER_OS).
 */
export function otherOsOf(suite: SuiteName, twin: CaseTwin, os: Os): Os {
  if (suite === 'start-file-cases') return twin === 'sh' || twin === 'sh-on-another-system' ? TWIN_OS.cmd : TWIN_OS.sh
  return OTHER_OS[os]
}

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
    if (word === 'other.os') return otherOsOf(suite, n.twin, n.os)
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
  /** `{pid.other}` (duties-schema.md, T7.15): a dead process id that is not `{pid}` (another hand-off's app). */
  otherPid?: string
  hostOs: string
  otherOs: string
  boot: number
  livePid?: string
  liveLstart?: string
  hostPath?: string
  appdir?: string
  /** The folder beside the drive root that `before.outside` plants (T7.0c), as the twin's script names paths. */
  outside?: string
}

/**
 * `{live.lstart.wide}` (T7.0c): `{live.lstart}` with every run of blanks written twice as long and one blank added in
 * front and at the end; the same start time under record 5.5 "Lock, bash"'s compare.
 */
export const wideLstart = (lstart: string): string => ` ${lstart.replace(/ +/g, (b) => b + b)} `

export function fillText(t: string, v: TextValues): string {
  return t.replace(/\{(pid|pid\.dead|pid\.other|pid\.pad10|pid\.pad11|host\.os|other\.os|host\.boot|host\.boot\+3600|host\.boot\.pad13|live\.pid|live\.lstart|live\.lstart\.wide|host\.path|appdir|outside|os)\}/g, (m, k: string) => {
    switch (k) {
      case 'pid':
        return v.pid
      case 'pid.dead':
        return v.deadPid
      case 'pid.other':
        if (v.otherPid === undefined) throw new Error('{pid.other} unset')
        return v.otherPid
      case 'pid.pad10':
        return v.pid.padStart(10, '0')
      case 'pid.pad11':
        return v.pid.padStart(11, '0')
      case 'outside':
        if (v.outside === undefined) throw new Error('{outside} unset')
        return v.outside
      case 'live.lstart.wide':
        if (v.liveLstart === undefined) throw new Error('{live.lstart.wide} without a live process')
        return wideLstart(v.liveLstart)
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

/**
 * A file's id, or null once the path is gone, in one read: a script moves a held file at any moment, between any two
 * calls (T7.10b: an existsSync then a statSync threw ENOENT out of a timed hold's poll and ended the process).
 */
export function fileIdOrNull(path: string): bigint | null {
  try {
    return fs.statSync(path, { bigint: true }).ino
  } catch {
    return null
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

/** The spinning opener of a `when: created` hold (watchHold): opens the file the moment it exists and can be opened. */
const WATCHHOLD_CS = [
  '// T7.10b: opens a file the run itself writes as soon as it exists, with the sharing the case names (a hold taken when',
  '// the file appears). Spins without sleeping: cmd writes a temp file and renames it within milliseconds.',
  'using System;',
  'using System.Diagnostics;',
  'using System.IO;',
  'public static class HrhWatchHold {',
  '  // Whether the name ever existed while the opener watched (a miss then was a rename first; else never written).',
  '  public static bool Seen = false;',
  '  public static FileStream Take(string path, FileShare share, int timeoutMs, string stopPath) {',
  '    Stopwatch sw = Stopwatch.StartNew();',
  '    while (sw.ElapsedMilliseconds < timeoutMs) {',
  '      if (!File.Exists(path)) { if (File.Exists(stopPath)) return null; continue; }',
  '      Seen = true;',
  '      try { return new FileStream(path, FileMode.Open, FileAccess.Read, share); }',
  '      catch (IOException) { } catch (UnauthorizedAccessException) { }',
  '    }',
  '    return null;',
  '  }',
  '}',
  ''
].join('\r\n')

const WATCHHOLD_PS1 = [
  '# T7.10b watching holder: READY once the opener is compiled, TOOK <epoch ms> when the file is held, MISSED seen|never',
  '# when not within the timeout or once the stop file exists (seen: the name existed, the run renamed it first); the hold',
  '# ends when stdin ends.',
  'param([string]$Source, [string]$Path, [string]$Share, [int]$TimeoutMs, [string]$StopPath)',
  "$ErrorActionPreference = 'Stop'",
  'Add-Type -Path $Source',
  "[Console]::Out.WriteLine('READY')",
  '[Console]::Out.Flush()',
  '$fs = [HrhWatchHold]::Take($Path, [System.IO.FileShare]$Share, $TimeoutMs, $StopPath)',
  "if ($null -eq $fs) { [Console]::Out.WriteLine('MISSED ' + $(if ([HrhWatchHold]::Seen) { 'seen' } else { 'never' })); [Console]::Out.Flush(); exit 0 }",
  "[Console]::Out.WriteLine('TOOK ' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())",
  '[Console]::Out.Flush()',
  '$null = [Console]::In.ReadLine()',
  '$fs.Dispose()',
  ''
].join('\r\n')

/**
 * The batch oplock of a `beforeLock` hold (T7.15, cmd): the file opened (created when missing) with every sharing and
 * a batch oplock requested on that handle. An open by another process that is no attribute-only open breaks it, and
 * Windows holds that open until this handle closes: the opener waits for the holder's word.
 */
const OPLOCK_CS = [
  '// T7.15: a batch oplock on one file (FSCTL_REQUEST_BATCH_OPLOCK on an overlapped handle). Take answers 0 when it is',
  '// held (the request pends), else the Win32 error; Broken whether an open broke it; Close ends the hold.',
  'using System;',
  'using System.Runtime.InteropServices;',
  'using System.Threading;',
  'using Microsoft.Win32.SafeHandles;',
  'public static class HrhOplock {',
  '  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]',
  '  static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);',
  '  [DllImport("kernel32.dll", SetLastError = true)]',
  '  static extern bool DeviceIoControl(SafeFileHandle device, uint code, IntPtr inBuffer, uint inSize, IntPtr outBuffer, uint outSize, IntPtr returned, IntPtr overlapped);',
  '  static SafeFileHandle handle;',
  '  static ManualResetEvent broke;',
  '  static IntPtr overlapped = IntPtr.Zero;',
  '  static bool pending;',
  '  public static int Take(string path) {',
  '    Close();',
  '    // GENERIC_READ, FILE_SHARE_READ | WRITE | DELETE, OPEN_ALWAYS, FILE_FLAG_OVERLAPPED',
  '    handle = CreateFileW(path, 0x80000000, 7, IntPtr.Zero, 4, 0x40000000, IntPtr.Zero);',
  '    if (handle.IsInvalid) { int e = Marshal.GetLastWin32Error(); handle = null; return e; }',
  '    broke = new ManualResetEvent(false);',
  '    overlapped = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(NativeOverlapped)));',
  '    NativeOverlapped o = new NativeOverlapped();',
  '    o.EventHandle = broke.SafeWaitHandle.DangerousGetHandle();',
  '    Marshal.StructureToPtr(o, overlapped, false);',
  '    // FSCTL_REQUEST_BATCH_OPLOCK; ERROR_IO_PENDING (997): granted',
  '    if (DeviceIoControl(handle, 0x00090008, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, overlapped)) { Close(); return -1; }',
  '    int err = Marshal.GetLastWin32Error();',
  '    if (err == 997) { pending = true; return 0; }',
  '    Close();',
  '    return err;',
  '  }',
  '  public static bool Broken(int ms) { return pending && broke.WaitOne(ms); }',
  '  public static void Close() {',
  '    if (handle != null) { handle.Dispose(); handle = null; }',
  '    // A pending request completes when its handle closes: its OVERLAPPED is freed only then.',
  '    if (overlapped != IntPtr.Zero) { if (pending) broke.WaitOne(5000); Marshal.FreeHGlobal(overlapped); overlapped = IntPtr.Zero; }',
  '    pending = false;',
  '  }',
  '}',
  ''
].join('\r\n')

const OPLOCK_PS1 = [
  '# T7.15 oplock holder: READY once the batch oplock on the file is held (the file made when missing), BROKE <epoch ms>',
  '# when an open broke it (that open now waits), CLOSED once the stop file exists and the handle is closed (the open',
  '# goes on); FAILED <error> when no oplock could be had within about 5 s. The class is compiled once per harness.',
  'param([string]$Source, [string]$Dll, [string]$Path, [string]$StopPath)',
  "$ErrorActionPreference = 'Stop'",
  'if (-not (Test-Path -LiteralPath $Dll)) { Add-Type -Path $Source -OutputAssembly $Dll -OutputType Library }',
  'Add-Type -Path $Dll',
  '$e = -2',
  'for ($n = 0; $n -lt 100; $n++) { $e = [HrhOplock]::Take($Path); if ($e -eq 0) { break }; Start-Sleep -Milliseconds 50 }',
  "if ($e -ne 0) { [Console]::Out.WriteLine('FAILED ' + $e); [Console]::Out.Flush(); exit 1 }",
  "[Console]::Out.WriteLine('READY')",
  '[Console]::Out.Flush()',
  'while (-not [HrhOplock]::Broken(20)) { if (Test-Path -LiteralPath $StopPath) { [HrhOplock]::Close(); exit 0 } }',
  "[Console]::Out.WriteLine('BROKE ' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())",
  '[Console]::Out.Flush()',
  'while (-not (Test-Path -LiteralPath $StopPath)) { Start-Sleep -Milliseconds 20 }',
  '[HrhOplock]::Close()',
  "[Console]::Out.WriteLine('CLOSED')",
  '[Console]::Out.Flush()',
  ''
].join('\r\n')

const PROCWATCH_PS1 = [
  '# T7.10 process watch, one per test file (apply-harness.ts keeps it at module level): answers each line of stdin with',
  "# one line of stdout tagged with that line's id. A process is named by its number AND its creation time (a FILETIME,",
  '# UTC, to the microsecond WMI gives): a number alone can be another process later (T7.10 re-check N-1). It ends a',
  '# process only on KILL, and only when both still match.',
  '#   <id> TREE <pid> <since> <end> [open]: the run whose script had the number <pid>, started at <since> and ended at',
  '#     <end> (0: it still runs): every live process whose parent is <pid> and that was made at or after <since> and at',
  '#     or before <end>; below each such process, every live process whose parent it is and that was made at or after it',
  "#     (a live process's number is its own). A process whose creation time is unknown is never listed. `open` (#1111:",
  "#     <end> is the harness's clock, the creation times are the system's, and a child the script made in its last",
  '#     milliseconds can be stamped after <end>): a child of <pid> stamped after <end> is listed too, marked',
  '#     <pid>@<ct>@late, unless a live process has the number <pid> now and was made at or before that child (the script',
  "#     has ended, so that process is a later one and the child may be its own). The guard is partial: a later process",
  '#     that had the number, made a child and ended before this look is not told apart; its child is listed too.',
  '#   <id> EXE <base64 of the UTF-8 path>: the live processes running that executable.',
  '#   <id> KILL <base64 path, or -> <pid>@<ct> ...: opens each listed process by its number and holds that handle first',
  '#     (`$proc.Handle`: Windows gives no other process that number while a handle to it is open, so the number cannot',
  '#     change hands meanwhile; a Process object alone holds none, T7.10 re-check 2 N-5), then ends it only if its start',
  '#     time is <ct> and, given a path, it runs that executable.',
  '#   <id> ENV <base64 of the UTF-8 text> <pid>@<ct> [<base64 fault>]: whether the value of NODE_OPTIONS in the',
  '#     environment block of the process (read from its PEB, T7.10b round 3), if it still has that start time, holds that',
  '#     text (round 4, nit a: that one entry, never the whole block): a stand-in carrying its recorder in NODE_OPTIONS.',
  '#     Three answers (round 4, N-4): "ENV <id> found", "ENV <id> absent", "ENV <id> unreadable <why>"',
  '#     (the process could not be opened or read, or had ended). A fault (the harness rows of its own, never a case',
  '#     row) makes the read fail with that text, where a failing read would.',
  '# Answer: "PIDS <id> <pid>@<ct>,..." (for KILL, the ones it ended); ENV as above; "ERR <id> <message>" when a query',
  '# fails (the read compiled at the first ENV, a malformed query).',
  "$ErrorActionPreference = 'Stop'",
  'function Get-Ct($d) { if ($null -eq $d) { return $null }; return [long]$d.ToUniversalTime().ToFileTimeUtc() }',
  '# A process environment block, read through its PEB (x64): compiled at the first ENV query only.',
  "$pebSrc = @'",
  'using System;',
  'using System.Runtime.InteropServices;',
  'using System.Text;',
  'public static class HrhPeb {',
  '  [StructLayout(LayoutKind.Sequential)]',
  '  struct Pbi { public IntPtr ExitStatus; public IntPtr PebBaseAddress; public IntPtr AffinityMask; public IntPtr BasePriority; public IntPtr UniqueProcessId; public IntPtr InheritedFrom; }',
  '  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int cls, ref Pbi pbi, int len, out int ret);',
  '  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(int access, bool inherit, int pid);',
  '  [DllImport("kernel32.dll", SetLastError = true)] static extern bool ReadProcessMemory(IntPtr h, IntPtr addr, byte[] buf, IntPtr size, out IntPtr read);',
  '  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);',
  '  // Every failure throws with its step and the system error (round 4, N-4): never an empty answer read as "absent".',
  '  static Exception Fail(string what) { return new Exception(what + ": " + new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()).Message); }',
  '  static long Ptr(IntPtr h, long addr, string what) { byte[] b = new byte[8]; IntPtr r; if (!ReadProcessMemory(h, new IntPtr(addr), b, new IntPtr(8), out r)) throw Fail("ReadProcessMemory (" + what + ")"); return BitConverter.ToInt64(b, 0); }',
  '  public static string Environment(int pid) {',
  '    IntPtr h = OpenProcess(0x0410, false, pid);',
  '    if (h == IntPtr.Zero) throw Fail("OpenProcess");',
  '    try {',
  '      Pbi pbi = new Pbi(); int ret;',
  '      int st = NtQueryInformationProcess(h, 0, ref pbi, Marshal.SizeOf(typeof(Pbi)), out ret);',
  '      if (st != 0) throw new Exception("NtQueryInformationProcess: status 0x" + st.ToString("X8"));',
  '      long pp = Ptr(h, pbi.PebBaseAddress.ToInt64() + 0x20, "the process parameters");',
  '      if (pp == 0) throw new Exception("the PEB names no process parameters");',
  '      long env = Ptr(h, pp + 0x80, "the environment pointer");',
  '      if (env == 0) throw new Exception("the process parameters name no environment block");',
  '      long size = 0;',
  '      byte[] sz = new byte[8]; IntPtr szr;',
  '      if (ReadProcessMemory(h, new IntPtr(pp + 0x3F0), sz, new IntPtr(8), out szr)) size = BitConverter.ToInt64(sz, 0);',
  '      if (size <= 0 || size > 0x100000) size = 0x10000;',
  '      StringBuilder sb = new StringBuilder();',
  '      for (long off = 0; off < size; off += 0x1000) {',
  '        long n = Math.Min(0x1000, size - off);',
  '        byte[] buf = new byte[n]; IntPtr r;',
  '        if (!ReadProcessMemory(h, new IntPtr(env + off), buf, new IntPtr(n), out r)) {',
  '          // Past the end of the block (its two NULs read already) the memory may end: the block is whole.',
  '          if (sb.ToString().Contains("\\0\\0")) break;',
  '          throw Fail("ReadProcessMemory (the environment block, at +0x" + off.ToString("X") + ")");',
  '        }',
  '        sb.Append(Encoding.Unicode.GetString(buf, 0, (int)r.ToInt64()));',
  '      }',
  '      return sb.ToString();',
  '    } finally { CloseHandle(h); }',
  '  }',
  '  // The value of one variable in an environment block (NAME=value entries, each ended by a NUL; an empty one ends the',
  '  // block): its name compared as Windows does (case-insensitive); an entry such as =C:=C:\\x is skipped. Null: none.',
  '  public static string Variable(string block, string name) {',
  '    foreach (string entry in block.Split((char)0)) {',
  '      if (entry.Length == 0) break;',
  '      int eq = entry.IndexOf((char)61, 1);',
  '      if (eq > 0 && string.Equals(entry.Substring(0, eq), name, StringComparison.OrdinalIgnoreCase)) return entry.Substring(eq + 1);',
  '    }',
  '    return null;',
  '  }',
  '}',
  "'@",
  '$pebReady = $false',
  'while ($true) {',
  '  $line = [Console]::In.ReadLine()',
  '  if ($null -eq $line) { break }',
  "  $parts = $line.Split(' ')",
  '  $id = $parts[0]',
  '  try {',
  '    $found = New-Object System.Collections.ArrayList',
  '    $answer = $null',
  "    if ($parts[1] -eq 'ENV') {",
  '      if (-not $pebReady) { Add-Type -TypeDefinition $pebSrc; $pebReady = $true }',
  '      $needle = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[2]))',
  "      $pair = $parts[3].Split('@')",
  '      $procId = [int]$pair[0]',
  '      $ct = [long]$pair[1]',
  '      $fault = if ($parts.Length -gt 4) { [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[4])) } else { $null }',
  "      $state = 'unreadable'",
  "      $why = 'the process had ended before its environment was read'",
  '      $proc = $null',
  '      try { $proc = [System.Diagnostics.Process]::GetProcessById($procId) } catch { $proc = $null }',
  '      if ($null -ne $proc) {',
  '        try {',
  '          $null = $proc.Handle',
  '          $start = [long]$proc.StartTime.ToUniversalTime().ToFileTimeUtc()',
  '          if ([Math]::Abs($start - $ct) -lt 10) {',
  '            if ($null -ne $fault) { throw $fault }',
  '            $envText = [HrhPeb]::Environment($procId)',
  "            $value = [HrhPeb]::Variable($envText, 'NODE_OPTIONS')",
  "            $state = if ($null -ne $value -and $value.IndexOf($needle, [StringComparison]::OrdinalIgnoreCase) -ge 0) { 'found' } else { 'absent' }",
  "          } else { $why = 'the process number names another process now (its start time differs): it had ended' }",
  '        } catch {',
  '          $e = $_.Exception',
  '          if ($null -ne $e.InnerException) { $e = $e.InnerException }',
  "          $state = 'unreadable'",
  "          $why = $e.Message -replace '[\\r\\n]+', ' '",
  '        } finally { $proc.Dispose() }',
  '      }',
  "      $answer = 'ENV ' + $id + ' ' + $state",
  "      if ($state -eq 'unreadable') { $answer += ' ' + $why }",
  "    } elseif ($parts[1] -eq 'KILL') {",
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
  "        $open = $parts.Length -gt 5 -and $parts[5] -eq 'open'",
  '        $holder = $null',
  '        $byParent = @{}',
  '        foreach ($p in $all) {',
  '          $ct = Get-Ct $p.CreationDate',
  '          if ($null -eq $ct) { continue }',
  '          if ([int]$p.ProcessId -eq $root) { $holder = $ct }',
  '          $key = [int]$p.ParentProcessId',
  '          if (-not $byParent.ContainsKey($key)) { $byParent[$key] = New-Object System.Collections.ArrayList }',
  '          [void]$byParent[$key].Add([pscustomobject]@{ Id = [int]$p.ProcessId; Ct = $ct })',
  '        }',
  '        $seen = @{}',
  '        $queue = New-Object System.Collections.Queue',
  '        if ($byParent.ContainsKey($root)) {',
  '          foreach ($c in $byParent[$root]) {',
  '            if ($c.Id -eq $root -or $c.Ct -lt $since) { continue }',
  '            $late = $end -ne 0 -and $c.Ct -gt $end',
  '            if ($late -and (-not $open -or ($null -ne $holder -and $holder -le $c.Ct))) { continue }',
  "            $mark = if ($late) { '@late' } else { '' }",
  '            $seen[$c.Id] = $true; [void]$found.Add("$($c.Id)@$($c.Ct)$mark"); $queue.Enqueue($c)',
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
  "    if ($null -ne $answer) { [Console]::Out.WriteLine($answer) } else { [Console]::Out.WriteLine('PIDS ' + $id + ' ' + ($found -join ',')) }",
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

/**
 * #1111: what this file's rows met that a row's log shows only when it fails (collectStarts): by how many ms each
 * process counted at an `open` look was stamped after its script's end as read, and how many joint runs the folder their
 * apply had not yet removed (APPLYING_STANDS) kept waiting while the watch listed no process of theirs. The first three
 * failures left no record of either, so a file that met one says so in one line of output when its watch ends
 * (endProcessWatch), on a green run too; a file that met neither prints nothing. The app's start is not counted: it
 * follows the apply's own end, so every run owes it for a moment with no process of the run listed.
 */
const rowsMet = { lateMs: [] as number[], blindRuns: 0 }

/** What a cmd joint row owes while its apply has not reached its last line (CaseRun.step): the state `rowsMet` counts by. */
const APPLYING_STANDS = 'updates/applying still stands, which the apply removes in its last line'

function startWatch(): Watch {
  const dir = ownedTempDir(tmpdir(), 'hilbertraum-apply-watch-')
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
      const m = /^(?:PIDS|ENV|ERR) (\d+)/.exec(got)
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
  return ((await watchAnswer(cmd, waitMs)).split(' ')[2] ?? '')
    .split(',')
    .filter(Boolean)
    .map((x) => {
      const [pid, ct] = x.split('@')
      return { pid: Number(pid), created: BigInt(ct) }
    })
}

/** `TREE`'s answer: the processes listed, and those among them a look made `open` marked `@late` (PROCWATCH_PS1). */
async function watchTree(cmd: string, waitMs: number): Promise<{ tree: Proc[]; late: Proc[] }> {
  const tree: Proc[] = []
  const late: Proc[] = []
  for (const x of ((await watchAnswer(cmd, waitMs)).split(' ')[2] ?? '').split(',').filter(Boolean)) {
    const [pid, ct, mark] = x.split('@')
    const p = { pid: Number(pid), created: BigInt(ct) }
    tree.push(p)
    if (mark === 'late') late.push(p)
  }
  return { tree, late }
}

/** The process watch's answer line to `cmd` (its id included); throws on `ERR`, on no answer within `waitMs`. */
async function watchAnswer(cmd: string, waitMs: number): Promise<string> {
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
  return got
}

/** Ends the process watch of this test file (afterAll), if one runs, and removes its folder. */
export async function endProcessWatch(): Promise<void> {
  const met: string[] = []
  if (rowsMet.lateMs.length > 0) met.push(`${rowsMet.lateMs.length} process(es) stamped after their script's end as Node read it, by ${Math.min(...rowsMet.lateMs).toFixed(1)} to ${Math.max(...rowsMet.lateMs).toFixed(1)} ms, were counted as the run's`)
  if (rowsMet.blindRuns > 0) met.push(`${rowsMet.blindRuns} run(s) were kept waiting by updates/applying, which their apply had not yet removed, while the process watch listed no process of theirs`)
  if (met.length > 0) console.log(`apply-harness (#1111): ${met.join('; ')}`)
  rowsMet.lateMs = []
  rowsMet.blindRuns = 0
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
  /** The recorder's path as NODE_OPTIONS names it: a stand-in whose NODE_OPTIONS holds it is still starting. */
  recorder?: string
  /** A fault for the harness's own rows (T7.10b round 4, N-4): every environment read fails with it. No case row sets it. */
  envFault?: string
  /**
   * A process of the run may still start a stand-in after the script has ended (a joint row: the apply's last `start`,
   * T7.13). `images` is then not read while the script runs or a process of the run lives, within the wait: its
   * write-open of a stand-in makes a start that lands during it fail (Windows maps no image a handle holds open for
   * writing: a sharing violation), so that stand-in never runs and never records (PR-7b CI rounds 1 and 3: "0 starts").
   * The run's tree keeps the wait going meanwhile; once it is empty no start can follow, and `images` is read as before.
   * That tree is all that shows such a run's process, so `lateStarts` takes `lateChildren` with it.
   */
  lateStarts?: boolean
  /**
   * The first look after the script's end is made `open` (#1111, PROCWATCH_PS1 `TREE`): a child stamped after the end the
   * harness read is counted there, and only there. Every case row's run (collectStarts): a start file may hand over in
   * its last line, and its row is judged by what that start leaves.
   */
  lateChildren?: boolean
  /**
   * What the run still owes: a state its end is judged by that has not come about (a joint row: the folder its apply
   * removes in its last line still stands), or null. While it is owed the wait goes on within its bound, as while a
   * process of the run lives, and with `lateStarts` the images stay unread: a run is not judged before the state it is
   * judged by, whatever the process watch shows (#1111). Not for ever: a state still owed when no look has shown the
   * script or a process of the run for the harness's own wait is given up, with a note (`_settleRun`).
   */
  pending?: () => string | null
}

/**
 * A stand-in's environment as the process watch read it (`ENV`, T7.10b round 4, N-4): it holds the recorder (`found`),
 * it does not (`absent`), or it could not be read (`unreadable`, with the read's error): never "absent" for a failed read.
 */
export type EnvRead = { state: 'found' } | { state: 'absent' } | { state: 'unreadable'; error: string }

/** A stand-in process the settle saw running (T7.10b round 3, N-1): its image, and whether it carried the recorder. */
export interface SeenStandIn {
  pid: number
  created: bigint
  image: string
  /** Its environment (NODE_OPTIONS as the harness set it holds the recorder: it was started with it, not without). */
  env: EnvRead
  /**
   * Still running at the bound: in the watch made just before the kills (T7.10b round 4, nit b). Only such a stand-in
   * can have been "still starting at the bound"; one that ended before it, unrecorded, ended by itself.
   */
  atBound: boolean
}

export interface Settled {
  /** How long the run took to settle (the wait, bounded). */
  waitedMs: number
  /** What still ran after the bound and the kills. */
  left: Proc[]
  /** The process numbers ended, each by number and creation time together. */
  killed: number[]
  notes: string[]
  /** Every stand-in process the settle saw running (T7.10b round 3): each must have its record, or the run fails. */
  standIns?: SeenStandIn[]
  /** By how many ms each process the `open` look counted was stamped after the script's end as read (#1111). */
  lateMs?: number[]
  /** The looks that listed no process of the run while it still owed its end, by what it owed (`RunRef.pending`, #1111). */
  blindLooks?: Record<string, number>
}

/** A tag's copy of this Node binary, the master its Windows stand-ins are hard links to (or, without links, copies of). */
interface Master {
  tag: string
  /** Which of the tag's MASTERS_PER_TAG copies (T7.10b round 9: the rows take them in turn). */
  slot: number
  path: string
  ino: bigint
  size: number
  /** Whole seconds: each master its own (MASTER_EPOCH_S + 2 n), so a copy names its master, and so its tag. */
  mtime: number
}
/**
 * How many masters each tag has (T7.10b round 9, the orchestrator's ruling on round 8's after-exit antivirus hold): the
 * rows take them in turn, so a row's stand-ins are never links of the file the row before ran, and a scan of that file
 * after its exit cannot hold them. Each master is a copy of this Node binary, made when a row first needs it.
 */
const MASTERS_PER_TAG = 3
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
  /** Fail only the first `times` calls that name it, then hand them on (T7.0c `faults[].times`). */
  times?: number
  /** cp: make the target with no byte (`nothing`) or the first half of the source's bytes (`half`), then fail (T7.0c). */
  stores?: 'nothing' | 'half'
}

/**
 * A fault with `times` (T7.10b round 16, T7.8a review M-1): its stub's count file, which the stub raises each time it
 * fails the call (up to `times`), and the words a problem names it by.
 */
interface CountedFault {
  file: string
  times: number
  what: string
}

/** Where a stub holds the run (T7.0c `park`): the first out-move (before it), or right after a named move. */
export type StubPark = { at: 'first-out-move' } | { at: 'after-move'; from: string; to: string }

/**
 * #1156, `event.sync.op: "put-back"`: where the stubs of mv, mkdir and rm hold the instances on one stale lock folder
 * (`folder`). Instance 1 wins the takeover; instance 2 has judged the same stale owner before, renames instance 1's fresh
 * owner away, and so makes its read-back miss it. Instance 2 then puts it back only
 * - `next-turn`: once instance 1 has missed it and asks for the folder again (it finds its owner at that look),
 * - `marker`: once instance 1 has also looked again, found no owner and left its marker (it finds it a second later),
 * - `third-takes`: once instance 3, started in the meantime, has looked twice, found no owner and is about to rename the
 *   folder away. Instance 3 does that when instance 1 has found its owner and removes its first name in the folder, or
 *   has ended; instance 1 goes on after it.
 */
export interface StubTakeover {
  folder: string
  until: 'next-turn' | 'marker' | 'third-takes'
  /** Each wait's ceiling, in seconds (the harness's own `waitMs`, at least 15 s). */
  waitS: number
}
export const KNOWN_PUT_BACKS = ['next-turn', 'marker', 'third-takes'] as const satisfies readonly StubTakeover['until'][]

/**
 * The stub lines of StubTakeover. The instances tell each other what they have reached by files at $HRH_SYNC (outside
 * the drive). A wait ends after `waitS` seconds by the clock; it then writes what never came to $HRH_SYNC.missed, which ends every
 * other wait too and fails the row (step), as does a put-back that never came.
 */
function takeoverLines(name: 'mv' | 'mkdir' | 'rm', k: StubTakeover): string[] {
  const head = [
    `hrh_lock="$hrh_root"/${shq(k.folder)}`,
    'hrh_at() {',
    '  case "$1" in',
    '    1.marked) local m; for m in "$hrh_lock"/seen.*; do if [ -e "$m" ]; then return 0; fi; done; return 1 ;;',
    '    1.removing) if [ -e "$HRH_SYNC.$1" ]; then return 0; fi; ! kill -0 "$(cat "$HRH_SYNC.1.installed")" 2>/dev/null ;;',
    '    *) [ -e "$HRH_SYNC.$1" ] ;;',
    '  esac',
    '}',
    'hrh_for() {',
    '  local w=$SECONDS',
    '  until hrh_at "$1"; do',
    '    if [ -e "$HRH_SYNC.missed" ]; then return 0; fi',
    `    if [ "$((SECONDS - w))" -ge ${k.waitS} ]; then echo "$1" > "$HRH_SYNC.missed"; return 0; fi`,
    '    sleep 0.02',
    '  done',
    '}'
  ]
  if (name === 'mkdir') {
    return [
      ...head,
      'if [ "$hrh_n" -gt 0 ] && [ "$(hrh_place "${hrh_ops[0]}")" = "$hrh_lock" ]; then',
      '  case "$HRH_INSTANCE" in',
      // Instance 1 after its missed read-back.
      `    1) if [ -e "$HRH_SYNC.1.installed" ]; then : > "$HRH_SYNC.1.asked"${k.until === 'marker' ? '' : '; hrh_for 2.putback'}; fi ;;`,
      // Instance 3 first looks while the owner is away.
      '    3) hrh_for 2.caught ;;',
      '  esac',
      'fi'
    ]
  }
  if (name === 'rm') {
    return [
      ...head,
      'if [ "$HRH_INSTANCE" = 1 ] && [ -e "$HRH_SYNC.1.installed" ] && [ ! -e "$HRH_SYNC.1.removing" ]; then',
      '  for hrh_s in "${hrh_ops[@]}"; do',
      '    case "$(hrh_place "$hrh_s")" in "$hrh_lock"/*) : > "$HRH_SYNC.1.removing"; hrh_for 3.taken; break ;; esac',
      '  done',
      'fi'
    ]
  }
  return [
    ...head,
    'hrh_what=other',
    'if [ "$hrh_n" = 2 ]; then',
    '  case "$(hrh_place "${hrh_ops[0]}")>$(hrh_place "$hrh_last")" in',
    '    "$hrh_lock/owner>$hrh_lock/owner."*) hrh_what=catch ;;',
    '    "$hrh_lock/owner."*".new>$hrh_lock/owner") hrh_what=install ;;',
    '    "$hrh_lock/owner."*">$hrh_lock/owner") hrh_what=putback ;;',
    '    "$hrh_lock>$hrh_lock."*) hrh_what=folder ;;',
    '  esac',
    'fi',
    'case "$HRH_INSTANCE.$hrh_what" in',
    '  1.catch) hrh_for 2.judged ;;',
    '  2.catch) : > "$HRH_SYNC.2.judged"; hrh_for 1.installed ;;',
    `  2.putback) hrh_for ${k.until === 'next-turn' ? '1.asked' : k.until === 'marker' ? '1.marked' : '3.taking'} ;;`,
    '  3.folder) : > "$HRH_SYNC.3.taking"; hrh_for 1.removing ;;',
    'esac',
    '"$hrh_real" "$@"',
    'hrh_rc=$?',
    'case "$HRH_INSTANCE.$hrh_what" in',
    // The caller is the script itself (`command mv`): its number says whether instance 1 still runs.
    '  1.install) echo "$PPID" > "$HRH_SYNC.1.installed"; hrh_for 2.caught ;;',
    '  2.catch) : > "$HRH_SYNC.2.caught" ;;',
    '  2.putback) : > "$HRH_SYNC.2.putback" ;;',
    '  3.folder) : > "$HRH_SYNC.3.taken" ;;',
    'esac',
    'exit "$hrh_rc"'
  ]
}

const shq = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`

/**
 * T7.0e S6 (T7.10b round 10; round 11, the re-check's R-1: every operand, not only the last): a stub of chmod in `dir`,
 * put first on PATH by the run. A call any of whose operands is one of the named files fails: one line on stderr for each
 * such operand, exit 1, nothing changed (as the mv, cp and rm stubs fail their named operation with nothing done). The
 * file is matched by place, as the other stubs match theirs: its folder resolved (`pwd -P`), its own name kept, against
 * the drive root (`$HRH_ROOT`, resolved the same way) plus the path; an option or the mode names no such place. Every
 * other call is handed to the real chmod with the same arguments.
 */
export function writeChmodStub(bash: string, dir: string, places: string[]): void {
  const real = (spawnSync(bash, ['-c', 'command -v chmod'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true }).stdout ?? '').trim()
  if (!real) throw new Error('no chmod for the stub to hand on to')
  const text = [
    '#!/bin/bash',
    "# T7.10b stub of chmod (T7.0e S6): fails changing the named files' mode, hands every other call on",
    `hrh_real=${shq(real)}`,
    'hrh_dir() { (CDPATH= cd -- "$1" 2>/dev/null && pwd -P); }',
    'hrh_place() { local p="${1%/}" d n; case "$p" in */*) d="${p%/*}"; n="${p##*/}"; [ -n "$d" ] || d=/ ;; *) d=.; n="$p" ;; esac; d=$(hrh_dir "$d") || return 1; printf "%s/%s" "${d%/}" "$n"; }',
    'hrh_root=$(hrh_dir "$HRH_ROOT")',
    `hrh_fail=(${places.map((p) => shq(p)).join(' ')})`,
    'hrh_hit=0',
    'for hrh_a in "$@"; do',
    '  hrh_ap=$(hrh_place "$hrh_a") || hrh_ap=""',
    '  [ -n "$hrh_ap" ] || continue',
    '  for hrh_f in "${hrh_fail[@]}"; do',
    '    if [ "$hrh_ap" = "$hrh_root/$hrh_f" ]; then',
    "      printf 'chmod: changing permissions of %s: Operation not permitted\\n' \"$hrh_a\" >&2",
    '      hrh_hit=1',
    '    fi',
    '  done',
    'done',
    '[ "$hrh_hit" = 0 ] || exit 1',
    'exec "$hrh_real" "$@"',
    ''
  ].join('\n')
  fs.writeFileSync(join(dir, 'chmod'), text, { mode: 0o755 })
}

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
export function writeBashStub(bash: string, dir: string, name: 'mv' | 'rm' | 'rmdir' | 'cp' | 'mkdir', opts: { fail: StubFault[]; park?: boolean | StubPark; sync?: string; lockGate?: string; takeover?: StubTakeover }): void {
  const real = (spawnSync(bash, ['-c', `command -v ${name}`], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true }).stdout ?? '').trim()
  if (!real) throw new Error(`no ${name} for the stub to hand on to`)
  // rm and rmdir name only sources; mkdir names only the folders it makes (the sync's place, never a fault's).
  const allSources = name === 'rm' || name === 'rmdir' || name === 'mkdir'
  const park: StubPark | null = opts.park === true ? { at: 'first-out-move' } : opts.park === false || opts.park === undefined ? null : opts.park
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
    `hrh_times=(${opts.fail.map((f) => String(f.times ?? 0)).join(' ')})`,
    `hrh_stores=(${opts.fail.map((f) => shq(f.stores ?? '')).join(' ')})`,
    // Does source $1 (at place $2) match fault $3 (its `to` included)? A fault with `times` counts its matches in a file
    // outside the drive ($HRH_FAULTS) and matches only the first `times` of them (T7.0c `faults[].times`).
    'hrh_match() {',
    '  [ "$2" = "$hrh_root/${hrh_from[$3]}" ] || return 1',
    '  if [ "${hrh_hasto[$3]}" = 1 ]; then',
    '    local t w',
    '    t=$(hrh_target "$1") || t=""',
    '    w="${hrh_to[$3]}"',
    '    case "$w" in',
    '      ""|*/) [ "${t%/*}" = "$hrh_root${w:+/${w%/}}" ] || return 1 ;;',
    '      *) [ "$t" = "$hrh_root/$w" ] || return 1 ;;',
    '    esac',
    '  fi',
    '  if [ "${hrh_times[$3]}" -gt 0 ]; then',
    // One count per fault: rm and rmdir share a delete fault's (T7.10b review m-11), the other stubs keep their own.
    `    local f="$HRH_FAULTS/${name === 'rm' || name === 'rmdir' ? 'delete' : name}-$3.count" n=0`,
    '    [ -f "$f" ] && read -r n < "$f"',
    '    [ "$n" -lt "${hrh_times[$3]}" ] || return 1',
    '    printf "%s\\n" "$((n + 1))" > "$f"',
    '  fi',
    '  return 0',
    '}',
    'hrh_hits=0',
    'hrh_keep=()',
    'hrh_i=0',
    'while [ "$hrh_i" -lt "$hrh_nsrc" ]; do',
    '  hrh_s="${hrh_ops[$hrh_i]%/}"',
    '  hrh_sp=$(hrh_place "$hrh_s") || hrh_sp=""',
    '  hrh_hit=0',
    '  hrh_k=0',
    '  while [ -n "$hrh_sp" ] && [ "$hrh_hit" = 0 ] && [ "$hrh_k" -lt "${#hrh_from[@]}" ]; do',
    '    if hrh_match "$hrh_s" "$hrh_sp" "$hrh_k"; then',
    '      hrh_hit=1',
    // cp with `stores` (T7.0c): the name is made and the data refused, as a write that runs out of space.
    '      if [ -n "${hrh_stores[$hrh_k]}" ]; then',
    '        hrh_t=$(hrh_target "$hrh_s") || hrh_t=""',
    '        if [ -n "$hrh_t" ]; then',
    '          if [ "${hrh_stores[$hrh_k]}" = half ]; then hrh_sz=$(command wc -c < "$hrh_s"); command head -c "$((hrh_sz / 2))" "$hrh_s" > "$hrh_t"; else : > "$hrh_t"; fi',
    '        fi',
    '        echo "harness fault: $hrh_s: No space left on device" >&2',
    '        exit 1',
    '      fi',
    '    fi',
    '    hrh_k=$((hrh_k + 1))',
    '  done',
    '  if [ "$hrh_hit" = 1 ]; then hrh_hits=$((hrh_hits + 1)); else hrh_keep+=("${hrh_ops[$hrh_i]}"); fi',
    '  hrh_i=$((hrh_i + 1))',
    'done',
    'if [ "$hrh_hits" -gt 0 ]; then',
    ...(allSources
      ? [
          // rm, rmdir: the faulted names fail; the call's other names are handed on (T7.0c's delete-stub precision).
          '  hrh_opts=()',
          '  for hrh_a in "$@"; do case "$hrh_a" in --) ;; -*) hrh_opts+=("$hrh_a") ;; esac; done',
          '  if [ "${#hrh_keep[@]}" -gt 0 ]; then "$hrh_real" "${hrh_opts[@]}" -- "${hrh_keep[@]}"; fi'
        ]
      : []),
    '  echo "harness fault: ${hrh_ops[0]}" >&2',
    '  exit 1',
    'fi',
    ...(park?.at === 'first-out-move'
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
    ...(park?.at === 'after-move'
      ? [
          // T7.0c `park.at: "after-move"`: the named move is done, then the stub holds at the gate and never returns.
          `hrh_pfrom=${shq(park.from)}`,
          `hrh_pto=${shq(park.to)}`,
          'hrh_i=0',
          'while [ "$hrh_i" -lt "$hrh_nsrc" ]; do',
          '  hrh_s="${hrh_ops[$hrh_i]%/}"',
          '  hrh_sp=$(hrh_place "$hrh_s") || hrh_sp=""',
          '  hrh_t=$(hrh_target "$hrh_s") || hrh_t=""',
          '  hrh_ok=0',
          '  if [ -n "$hrh_sp" ] && [ "$hrh_sp" = "$hrh_root/$hrh_pfrom" ]; then',
          '    case "$hrh_pto" in',
          '      ""|*/) [ "${hrh_t%/*}" = "$hrh_root${hrh_pto:+/${hrh_pto%/}}" ] && hrh_ok=1 ;;',
          '      *) [ "$hrh_t" = "$hrh_root/$hrh_pto" ] && hrh_ok=1 ;;',
          '    esac',
          '  fi',
          '  if [ "$hrh_ok" = 1 ]; then',
          '    "$hrh_real" "$@"',
          '    hrh_rc=$?',
          '    : > "$HRH_GATE.started"',
          '    while [ ! -e "$HRH_GATE.go" ]; do sleep 0.05; done',
          '    exit "$hrh_rc"',
          '  fi',
          '  hrh_i=$((hrh_i + 1))',
          'done'
        ]
      : []),
    ...(opts.sync !== undefined
      ? [
          // T7.0c `event.sync`: each instance's first mkdir of the named folder waits until both instances have asked
          // ($HRH_SYNC.<instance>.asked), at most 5 s; a peer that never asks leaves $HRH_SYNC.nomeet (the row is skipped).
          `hrh_sync=${shq(opts.sync)}`,
          'hrh_i=0',
          'while [ "$hrh_i" -lt "$hrh_nsrc" ]; do',
          '  hrh_s="${hrh_ops[$hrh_i]%/}"',
          '  hrh_sp=$(hrh_place "$hrh_s") || hrh_sp=""',
          '  if [ -n "$hrh_sp" ] && [ "$hrh_sp" = "$hrh_root/$hrh_sync" ] && [ ! -e "$HRH_SYNC.$HRH_INSTANCE.asked" ]; then',
          '    : > "$HRH_SYNC.$HRH_INSTANCE.asked"',
          // Bounded by the clock (bash's SECONDS), not by a count of sleeps: a sleep costs a fork, slow under Git Bash.
          '    hrh_w=$SECONDS',
          '    while { [ ! -e "$HRH_SYNC.1.asked" ] || [ ! -e "$HRH_SYNC.2.asked" ]; } && [ "$((SECONDS - hrh_w))" -lt 5 ]; do sleep 0.02; done',
          '    if [ ! -e "$HRH_SYNC.1.asked" ] || [ ! -e "$HRH_SYNC.2.asked" ]; then : > "$HRH_SYNC.nomeet"; fi',
          '  fi',
          '  hrh_i=$((hrh_i + 1))',
          'done'
        ]
      : []),
    ...(opts.lockGate !== undefined
      ? [
          // T7.15 `beforeLock`: the first mkdir of the lock folder (the lock's step (1)) writes $HRH_LOCKGATE.asked and
          // waits until the row has changed the drive ($HRH_LOCKGATE.go), at most 600 s by the clock, then goes on.
          `hrh_lockgate=${shq(opts.lockGate)}`,
          'hrh_i=0',
          'while [ "$hrh_i" -lt "$hrh_nsrc" ]; do',
          '  hrh_s="${hrh_ops[$hrh_i]%/}"',
          '  hrh_sp=$(hrh_place "$hrh_s") || hrh_sp=""',
          '  if [ -n "$hrh_sp" ] && [ "$hrh_sp" = "$hrh_root/$hrh_lockgate" ] && [ ! -e "$HRH_LOCKGATE.asked" ]; then',
          '    : > "$HRH_LOCKGATE.asked"',
          '    hrh_w=$SECONDS',
          '    while [ ! -e "$HRH_LOCKGATE.go" ] && [ "$((SECONDS - hrh_w))" -lt 600 ]; do sleep 0.02; done',
          '  fi',
          '  hrh_i=$((hrh_i + 1))',
          'done'
        ]
      : []),
    ...(opts.takeover !== undefined && (name === 'mv' || name === 'mkdir' || name === 'rm') ? takeoverLines(name, opts.takeover) : []),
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
  /** The process watch's time to answer one query, ms (absent: `waitMs`): for a row whose `waitMs` is short on purpose. */
  answerMs?: number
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
  /**
   * Why the run proves nothing (a `when: created` hold not taken before the script's rename; two instances that never
   * met): the row is skipped and counted, never passed or failed (T7.0c). Never set beside a problem that names
   * something other than a late-held file, nor for a held name the script never wrote: those fail (PR-7a exit L-2).
   */
  skipped?: string
}

/**
 * What a run that found a reason to be skipped reports (Harness.run; PR-7a exit review L-2). A run whose two instances
 * never met, or one skipped before its start (`late` empty), keeps T7.0c's rule: every problem goes to the log and the
 * row is skipped. A run skipped because a `when: created` hold was taken too late (`late`: those holds' paths from the
 * root) excuses only the problems that name a held file, by its path or its name: those are the held step's own, which
 * met no hold. Any other problem stays the row's failure, and then the row is not skipped. Without a reason, nothing
 * changes.
 */
export function skipVerdict(problems: readonly string[], reason: string | null, late: readonly string[]): { problems: string[]; excused: string[]; skipped: string | null } {
  if (reason === null) return { problems: [...problems], excused: [], skipped: null }
  const isExcused = (p: string): boolean => late.length === 0 || late.some((rel) => p.includes(rel) || p.includes(posix.basename(rel)))
  const kept = problems.filter((p) => !isExcused(p))
  return { problems: kept, excused: problems.filter(isExcused), skipped: kept.length === 0 ? reason : null }
}

/**
 * The name a `when: created` hold's file is renamed to, by the record's write rules (schema.md `held[].when: created`;
 * PR-7a exit review L-2): `updates/unconfirmed.tmp` to `updates/unconfirmed.txt` (5.5 B.5 "J2 journal open"), a
 * record's `<name>.tmp` in `updates/applied/` to `<name>` (5.5 "J5's records"), a start file's `<name>.new` at the root
 * to `<name>` (5.5 "Start files", sub-steps (3) and (4)). Null for any other name (`updates/applying/journal.tmp` is held
 * by an access rule, which does not race, and never needs one); lintCase refuses a case that holds such a name.
 */
export function heldTarget(path: string): string | null {
  if (path === 'updates/unconfirmed.tmp') return 'updates/unconfirmed.txt'
  if (/^updates\/applied\/[^/]+\.tmp$/.test(path)) return path.slice(0, -'.tmp'.length)
  if (/^[^/]+\.new$/.test(path)) return path.slice(0, -'.new'.length)
  return null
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
  '// T7.10 apply recorder: run by the stand-in apply.cmd that rule 1 starts; records its arguments and working folder,',
  '// and (T7.0e round 2) the value of each variable HRH_APPENV names (comma-separated), null for one not defined.',
  "const fs = require('fs')",
  "const path = require('path')",
  'const env = {}',
  "for (const n of (process.env.HRH_APPENV || '').split(',').filter(Boolean)) env[n] = process.env[n] === undefined ? null : process.env[n]",
  "const rec = { kind: 'apply', argv: process.argv.slice(2), cwd: process.cwd(), env }",
  "const f = path.join(process.env.HRH_REC, 'apply-' + process.pid + '-' + Date.now() + '.json')",
  "fs.writeFileSync(f + '.tmp', JSON.stringify(rec))",
  "fs.renameSync(f + '.tmp', f)",
  '// T7.10b round 13 (PA-1): with HRH_APPLIVE (seconds) it lives on that long, then leaves its end marker and ends.',
  "const live = Number(process.env.HRH_APPLIVE || '0')",
  "if (live > 0) setTimeout(() => fs.writeFileSync(path.join(process.env.HRH_REC, 'apply-' + process.pid + '.lived'), ''), live * 1000)",
  ''
].join('\n')
const CALIBRATE_CMD = ['@echo off', 'setlocal enableextensions enabledelayedexpansion', 'if defined HRH_CAL echo(!HRH_CAL!', 'if not defined HRH_CAL pause', 'exit /b 0', ''].join('\r\n')
/** The start file's in-flight probe text (record 5.6 "In flight, Windows"), the path in HRH_P (T7.10b round 7). */
const INFLIGHT_CMD = ['@echo off', '2>nul (>>"%HRH_P%" (call )) || echo HELD', ''].join('\r\n')
/**
 * After a Windows stand-in (a hard link to its tag's node master) has ended, an antivirus may scan the file: every link
 * of that master then reads "held" to a write-open, 240 to 590 ms after the exit and up to 962 ms after it (T7.4a STOP-2,
 * 10 of 10 on the box; T7.10b round 7: 1 of 8 the day it measured), and on the box sometimes beginning 1.0 to 1.6 s
 * after it (T7.10b round 8). A start file's in-flight probe would read "in flight" and skip its count. Across rows the
 * masters' rotation (MASTERS_PER_TAG) keeps that scan away; a row that starts again on its own drive (`steps`) first
 * waits until this long after its own stand-in ended, then until the stand-ins read free (T7.10b round 9, ruled).
 */
const STANDIN_QUIET_MS = 1_000
/** The bound of that wait: still held after it is a harness failure, never a pass (the orchestrator's ruling). */
const STANDIN_FREE_MS = 10_000
/**
 * `cmd.replaceAtPause` (T7.0e round 2, M-2): the decoy that replaces a start file while it waits at its pause is this
 * line, CR LF, repeated past twice the start file's size (at least 700 times, the review's probe). cmd reads on, if at
 * all, at the start file's old byte offset: at most one partial line there (a suffix of this line; cmd may print its
 * own error for it), then whole lines, each of which appends one line to DECOY_MARKER at the drive root and starts
 * nothing.
 */
const DECOY_MARKER = 'hrh-decoy-ran.txt'
const DECOY_LINE = `@echo hrh decoy line>>"%~dp0${DECOY_MARKER}"`
/** How long the decoy's one rename is tried again while another process holds the start file (an antivirus scan). */
const DECOY_RENAME_MS = 2_000
function decoyFor(startSize: number): Buffer {
  const line = `${DECOY_LINE}\r\n`
  return Buffer.from(line.repeat(Math.max(700, Math.ceil((2 * startSize) / line.length) + 1)), 'latin1')
}
/**
 * How long the stand-ins must read free without a break after the quiet window, or after a hold seen (T7.10b round 8:
 * 0.5 s; round 9, ruled: 2 s, now that only a row's own later starts wait).
 */
const STANDIN_STABLE_MS = 2_000
/**
 * The live processes of a run under Git Bash (Windows; T7.10b round 6), found as the POSIX path finds them: by this
 * run's HRH_REC in their environment. Cygwin hands a child its environment through its own process table, and the
 * Windows environment block of an MSYS process started by another holds only a handful of variables (measured: 7, no
 * HRH_REC), so only Cygwin's /proc/<pid>/environ tells. Builtins only, no fork per process. The wanted entry comes in
 * PROCMARK_WANT (an argument would be reparsed by Cygwin's command line). "list" prints each match's pid; "kill" ends
 * each first (kill -9, after reading its environment again in the same pass, as carriesMark does on POSIX).
 */
const PROCMARK_SH = [
  '#!/bin/bash',
  '# T7.10b: the live MSYS processes whose environment holds exactly "$PROCMARK_WANT"; procmark.sh list|kill',
  'for d in /proc/[0-9]*; do',
  '  p=${d#/proc/}',
  '  [ "$p" = "$$" ] && continue',
  '  hit=0',
  '  { while IFS= read -r -d \'\' kv; do if [ "$kv" = "$PROCMARK_WANT" ]; then hit=1; break; fi; done; } 2>/dev/null < "$d/environ"',
  '  [ "$hit" = 1 ] || continue',
  '  if [ "$1" = kill ]; then kill -9 "$p" 2>/dev/null; fi',
  "  printf '%s\\n' \"$p\"",
  'done',
  'exit 0',
  ''
].join('\n')

/** The bash recorder stub: an artifact (kind app), `open` (kind open), or the cache bundle's binary. */
function bashRecorder(tag: string, kind: 'app' | 'open' | 'trap'): string {
  return [
    '#!/bin/bash',
    `# hilbertraum harness stand-in: ${tag}`,
    '[ -n "${HRH_REC:-}" ] || exit 0',
    'hrh_f="$HRH_REC/start-$$-$RANDOM"',
    // T7.10b round 13: under HRH_OUTCHECK, whether its standard output (the start file's) takes a write, tried in a
    // subshell, so a dead pipe's SIGPIPE ends the subshell, never the recorder. PR-7a CI round 1 (M2): with it, what the
    // write met: the subshell's status (0, 1 for an error it reported, 128 + the signal that ended it) and whether fd 1
    // was a pipe.
    "hrh_o=''",
    "hrh_os=''",
    "hrh_op=''",
    'if [ -n "${HRH_OUTCHECK:-}" ]; then if [ -p /dev/fd/1 ]; then hrh_op=1; else hrh_op=0; fi; if ( printf x ) 2>/dev/null; then hrh_o=writable; hrh_os=0; else hrh_os=$?; hrh_o=unwritable; fi; fi',
    '{',
    `  printf 'kind=%s\\n' '${kind}'`,
    "  if [ -n \"$hrh_o\" ]; then printf 'stdout=%s\\n' \"$hrh_o\"; printf 'stdoutStatus=%s\\n' \"$hrh_os\"; printf 'stdoutPipe=%s\\n' \"$hrh_op\"; fi",
    "  for hrh_n in ${HRH_FNCHECK:-}; do printf 'fn.%s=%s\\n' \"$hrh_n\" \"$(type -t \"$hrh_n\" 2>/dev/null)\"; done",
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
    // T7.10b round 13 (PA-1): with HRH_APPLIVE (seconds) it lives on that long, then leaves its end marker and ends.
    'if [ -n "${HRH_APPLIVE:-}" ]; then sleep "$HRH_APPLIVE"; : > "$HRH_REC/apply-$$.lived"; fi',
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
  /** bash stand-ins under HRH_OUTCHECK (T7.10b round 13): whether its standard output took a write. */
  stdout?: 'writable' | 'unwritable'
  /** With `stdout` (PR-7a CI round 1, M2): the write's subshell status (128 + a signal that ended it), fd 1 a pipe. */
  stdoutStatus?: number
  stdoutPipe?: boolean
  /** bash stand-ins: `type -t` of each name HRH_FNCHECK lists (T7.10b round 13). */
  fns?: Record<string, string>
  file: string
}

export interface Snapshot {
  nodes: Map<string, SnapNode>
  bytes: Map<string, Buffer>
}
export interface SnapNode {
  kind: 'file' | 'dir' | 'link'
  size: number
  sum: string
  ino: bigint
  mode: number
  /** Whole seconds. */
  mtime: number
}

const SMALL_FILE = 4 * 1024 * 1024

/**
 * The folder an entry of the drive goes into, made as `mkdirSync(dir, { recursive: true })` makes it, except a drive's own
 * root folder: Node refuses `mkdir` on a real volume's root with EPERM although it exists (`C:\`, `E:\`; a `subst`
 * letter's root does not refuse), so no file at the top of a `volume-root` drive was ever planted (PR-7a's admin session,
 * 2026-12-08). A root folder exists whenever its drive does, so skipping it changes nothing for any other root.
 */
function mkdirFor(dir: string): void {
  if (dir === parse(dir).root) return
  fs.mkdirSync(dir, { recursive: true })
}

/** What a snapshot leaves aside or rewrites (T7.0c): the volume root's own entries, a folder name's other spelling. */
export interface ScanOptions {
  /** Names at the root that the snapshot skips (a volume root: `System Volume Information`, `$RECYCLE.BIN`, what it held). */
  skipAtRoot?: ReadonlySet<string>
  /** `before.spell`: a folder path of the case and its other spelling; either spelling is recorded as the case's. */
  spell?: Record<string, string>
  /** Paths the snapshot neither opens nor records (T7.15: the file a `beforeLock` oplock stands on). */
  skipPaths?: ReadonlySet<string>
}

/**
 * A snapshot of a folder: every entry by its path, a small file with its bytes. A link is recorded as a link (its target),
 * and a link to a folder is walked too, so the paths below it (reached through it, as the scripts reach them) are
 * judged as the drive's (T7.0c `link` objects, `holds: "base"`).
 */
export function scan(root: string, linkless = false, opts: ScanOptions = {}): Snapshot {
  const nodes = new Map<string, SnapNode>()
  const bytes = new Map<string, Buffer>()
  const walk = (abs: string, rel: string, depth: number): void => {
    let names: string[]
    try {
      names = fs.readdirSync(abs)
    } catch {
      return
    }
    for (const name of names) {
      if (rel === '' && opts.skipAtRoot?.has(name)) continue
      const a = join(abs, name)
      const r = rel ? `${rel}/${name}` : name
      if (opts.skipPaths?.has(r)) continue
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
        let toDir = false
        try {
          toDir = fs.statSync(a).isDirectory()
        } catch {
          toDir = false
        }
        if (toDir && depth < 32) walk(a, r, depth + 1)
      } else if (st.isDirectory()) {
        nodes.set(r, { kind: 'dir', size: 0, sum: 'dir', ino: st.ino, mode: Number(st.mode), mtime: 0 })
        walk(a, r, depth)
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
  walk(root, '', 0)
  if (!opts.spell || Object.keys(opts.spell).length === 0) return { nodes, bytes }
  // `before.spell`: a path under either spelling of a spelled folder is recorded under the case's own (an ASCII fold of
  // just those names), so `paths` and `only` match it under either.
  const fold = new Map(Object.keys(opts.spell).map((p) => [p.toLowerCase(), p]))
  const caseOwn = (key: string): string => {
    const segs = key.split('/')
    for (let i = 0; i < segs.length; i++) {
      const base = fold.get(segs.slice(0, i + 1).join('/').toLowerCase())
      if (base !== undefined) segs.splice(0, i + 1, ...base.split('/'))
    }
    return segs.join('/')
  }
  return { nodes: new Map([...nodes].map(([k, v]) => [caseOwn(k), v])), bytes: new Map([...bytes].map(([k, v]) => [caseOwn(k), v])) }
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
    // T7.10b round 11 (R-2): the first harness of this process removes what killed runs left (their owner ended).
    processSweep ??= sweepOrphans([tmpdir(), drivesParent()])
    this.support = ownedTempDir(tmpdir(), 'hilbertraum-apply-support-')
    fs.writeFileSync(join(this.support, 'recorder.cjs'), RECORDER_CJS)
    fs.writeFileSync(join(this.support, 'apply-recorder.cjs'), APPLY_RECORDER_CJS)
    if (process.platform === 'win32') {
      fs.writeFileSync(join(this.support, 'holder.ps1'), HOLDER_PS1)
      fs.writeFileSync(join(this.support, 'calibrate.cmd'), CALIBRATE_CMD)
      fs.writeFileSync(join(this.support, 'procmark.sh'), PROCMARK_SH)
      fs.writeFileSync(join(this.support, 'inflight.cmd'), INFLIGHT_CMD)
    }
  }

  /** cygpath -w's answers (Windows, Git Bash), by the MSYS path asked. */
  private msysPaths = new Map<string, string>()

  /**
   * @internal The Windows path an MSYS path (Git Bash's `/tmp/…`, `/c/…`) names, by Git Bash's own `cygpath -w` (T7.10b
   * round 7, T7.4b STOP-3); any other path, or on any other host, as it is. A path cygpath cannot read stays as it is (it
   * then names no file, and a comparison with it fails, never passes).
   */
  _fromMsys(p: string): string {
    if (process.platform !== 'win32' || !p.startsWith('/') || p.startsWith('//') || !this.h.bash) return p
    const known = this.msysPaths.get(p)
    if (known !== undefined) return known
    const up = dirname(dirname(this.h.bash))
    const root = basename(up).toLowerCase() === 'usr' ? dirname(up) : up
    const r = spawnSync(join(root, 'usr', 'bin', 'cygpath.exe'), ['-w', p], { encoding: 'utf8', windowsHide: true, timeout: 15_000 })
    const w = r.status === 0 ? (r.stdout ?? '').replace(/\r?\n$/, '') : ''
    const out = w !== '' ? w : p
    this.msysPaths.set(p, out)
    return out
  }

  /**
   * @internal For the harness's own rows only (T7.10b round 7, T7.4a STOP-2; round 9: only the masters the run used):
   * once a run's stand-in has ended, the masters its stand-ins are links of are held without write sharing for `holdMs`,
   * as an antivirus scan of the file after the process exits holds it. No case row sets it.
   */
  _afterExitHold: { holdMs: number } | null = null
  /** The scan stand-ins of `_afterExitHold` still holding (ended at dispose()). */
  private scans: Spawned[] = []
  /** The next row's master slot (T7.10b round 9): the rows take the masters of each tag in turn. */
  private slotNext = 0

  /** @internal A stand-in of a run ran and has now ended (Windows): `_afterExitHold`'s scan of the masters it used. */
  async _standInsEnded(masters: string[]): Promise<void> {
    if (this._afterExitHold) await this.scanHold(masters, this._afterExitHold.holdMs)
  }

  /** @internal The master slot of the next row that plants a startable Windows stand-in (round robin, T7.10b round 9). */
  _nextSlot(): number {
    const s = this.slotNext % MASTERS_PER_TAG
    this.slotNext++
    return s
  }

  /**
   * @internal Whether a write-open of `path` fails now (Windows; T7.10b round 7): Node's open for writing first, then, when
   * that opens, the start file's own probe text through cmd (`2>nul (>>"<path>" (call )) || echo HELD`, the path in a
   * variable, never on a command line), so "free" is what a start file's in-flight probe would read.
   */
  _writeOpenHeld(path: string): boolean {
    try {
      fs.closeSync(fs.openSync(path, 'r+'))
    } catch {
      return true
    }
    const r = spawnSync(cmdExe(), ['/d', '/c', `""${join(this.support, 'inflight.cmd')}""`], { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true, env: { ...process.env, HRH_P: path }, timeout: 15_000 })
    return (r.stdout ?? '').includes('HELD')
  }

  /** `_afterExitHold`'s scan: a holder of the given masters, without write sharing, released by its own clock (no cleanup ends it). */
  private async scanHold(masters: string[], holdMs: number): Promise<void> {
    const specs: HoldSpec[] = [...new Set(masters)].map((path) => ({ path, mode: 'Open', access: 'Read', share: 'Read' }))
    if (specs.length === 0) return
    const specFile = join(this.support, `scan-${Date.now()}.json`)
    fs.writeFileSync(specFile, JSON.stringify(specs), 'utf8')
    const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const s = track(spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(this.support, 'holder.ps1'), specFile], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }), 'scan hold')
    this.scans.push(s)
    let out = ''
    s.child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
    s.child.stdin?.on('error', () => undefined)
    if (!(await pollUntil(() => out.includes('HELD') || s.code !== undefined, this.opts.waitMs)) || !out.includes('HELD')) throw new Error('the scan hold did not hold the masters')
    const t = realSetTimeout(() => s.child.stdin?.end(), holdMs)
    ;(t as unknown as { unref?: () => void }).unref?.()
  }

  /**
   * @internal The live MSYS processes (Git Bash on Windows) that carry `mark` (NAME=value) in their environment, read
   * through Cygwin's /proc by procmark.sh (T7.10b round 6); `kill` ends them first. Run by this host's bash with the
   * harness's own environment (no HRH_ variable, so the reader itself never matches).
   */
  _msysMarked(mark: string, mode: 'list' | 'kill'): number[] {
    if (process.platform !== 'win32' || !this.h.bash) return []
    const env: NodeJS.ProcessEnv = {}
    for (const [k, v] of Object.entries(process.env)) if (!k.startsWith('HRH_')) env[k] = v
    env.PROCMARK_WANT = mark
    const r = spawnSync(this.h.bash, [join(this.support, 'procmark.sh').split(sep).join('/'), mode], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true, env, timeout: Math.max(this.opts.waitMs, 15_000) })
    if (r.error || r.status !== 0) throw new Error(`procmark.sh ${mode}: ${r.error?.message ?? `exit ${r.status}`} ${(r.stderr ?? '').trim()}`)
    return (r.stdout ?? '')
      .split(/\r?\n/)
      .filter((l) => /^\d+$/.test(l))
      .map(Number)
  }

  /** bashFacts' answers by the start file's first line (one probe per line and harness). */
  private facts = new Map<string, BashFacts>()

  /**
   * @internal What the bash a start file runs under answers (T7.10b round 13; T7.0e round 3, M-2 and m-2): a probe whose
   * first line is the start file's own (`#!/usr/bin/env bash`, `#!/bin/bash`), started as the row starts a start file
   * (`exec` of the file from this host's bash, the harness's PATH), reads `a<NUL>b c` as the start file's read does and
   * says whether `cd` arrived as a function from `BASH_FUNC_cd%%`. Measured once per first line; never from a version
   * string. A probe that says nothing answers `other` and no function.
   */
  _bashFacts(firstLine: string): BashFacts {
    const known = this.facts.get(firstLine)
    if (known) return known
    const name = `facts-${this.facts.size}`
    const dir = join(this.support, name)
    fs.mkdirSync(dir, { recursive: true })
    const probe = join(dir, 'probe')
    const input = join(dir, 'nul.txt')
    fs.writeFileSync(input, Buffer.from('6100622063' + '0a', 'hex'))
    fs.writeFileSync(
      probe,
      [
        firstLine,
        '# T7.10b round 13: the start file\'s own bash: does read drop a NUL; does BASH_FUNC_cd%% reach it as a function;',
        '# and the $0 the relative start form hands it',
        'HRL=""',
        'IFS= read -r HRL < "$1" || true',
        "case \"$HRL\" in 'ab c') n=drops ;; a) n=keeps ;; *) n=other ;; esac",
        'if [ "$(type -t cd 2>/dev/null)" = function ]; then f=yes; else f=no; fi',
        "printf 'nul=%s func=%s zero=%s\\n' \"$n\" \"$f\" \"$0\"",
        ''
      ].join('\n'),
      { mode: 0o755 }
    )
    // Started as a row starts a start file by a relative path (REL_EXEC, from the support folder: `facts-<n>/probe`).
    const rel = `${name}/probe`
    const r = this.h.bash
      ? spawnSync(this.h.bash, ['-c', `${REL_EXEC} "$@"`, 'hrh', input], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true, timeout: 15_000, env: { ...process.env, HRH_CWD: this.support, HRH_REL: rel, 'BASH_FUNC_cd%%': '() { builtin cd "$@"; }' } })
      : null
    const said = `${(r?.stdout ?? '').trim()}${r?.stderr ? ` ${r.stderr.trim()}` : ''}`.trim() || '(nothing)'
    const m = /nul=(drops|keeps|other) func=(yes|no) zero=(.*)/.exec(r?.stdout ?? '')
    const facts: BashFacts = { nul: (m?.[1] as BashFacts['nul'] | undefined) ?? 'other', funcEnv: m?.[2] === 'yes', relZero: m?.[3] === rel, said }
    this.facts.set(firstLine, facts)
    return facts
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
    for (const s of this.scans.splice(0)) endChild(s)
    fs.rmSync(this.support, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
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

  /**
   * A hold taken when the file appears (Windows; T7.0c `held.when: created`): a PowerShell process that compiles a small
   * spinning opener (`watchhold.cs`), prints READY before the script starts, then opens `path` with `share` the moment it
   * can (the file the run itself writes), and prints TOOK with the time. `took` answers that time, or null when the
   * opener never got the file under that name within `timeoutMs` (the script renamed it first: the run met no hold).
   * release() ends the hold. Opening the file under its temp name is the proof the hold landed before the rename (a
   * renamed file no longer has that name); the final name's creation time is never used (an NTFS rename keeps it).
   */
  async watchHold(path: string, share: HoldSpec['share'], timeoutMs: number): Promise<{ took: Promise<number | null>; seen: Promise<boolean>; release: () => Promise<void>; stop: () => Promise<void> }> {
    if (process.platform !== 'win32') throw new Error('watchHold() is the Windows holder')
    if (!fs.existsSync(join(this.support, 'watchhold.cs'))) {
      fs.writeFileSync(join(this.support, 'watchhold.cs'), WATCHHOLD_CS)
      fs.writeFileSync(join(this.support, 'watchhold.ps1'), WATCHHOLD_PS1)
    }
    // The opener gives up when this file exists (stop(), once the script has ended), saying whether it saw the name.
    const stopPath = join(this.support, `watchstop-${++this.watchCount}`)
    const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const s = this.spawnTracked(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(this.support, 'watchhold.ps1'), join(this.support, 'watchhold.cs'), path, share, String(timeoutMs), stopPath], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }, 'watching holder')
    let out = ''
    let err = ''
    s.child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
    s.child.stderr?.setEncoding('utf8').on('data', (d: string) => (err += d))
    s.child.stdin?.on('error', () => undefined)
    // Compiling the opener takes a second or two: the ready line comes before the spawn, so it never races the script.
    const ready = await pollUntil(() => out.includes('READY') || s.code !== undefined, Math.max(this.opts.waitMs, 30_000))
    if (!ready || !out.includes('READY')) {
      endChild(s)
      throw new Error(`the watching holder did not start for ${path}: ${err.trim() || out.trim() || 'no ready line'}`)
    }
    const took = (async (): Promise<number | null> => {
      await pollUntil(() => /TOOK \d+|MISSED/.test(out) || s.code !== undefined, timeoutMs + this.opts.waitMs)
      const m = /TOOK (\d+)/.exec(out)
      return m ? Number(m[1]) : null
    })()
    const seen = took.then((at) => at !== null || /MISSED seen/.test(out))
    let released = false
    const release = async (): Promise<void> => {
      if (released) return
      released = true
      s.child.stdin?.end()
      await waitExit(s, this.opts.waitMs)
    }
    this.cleanups.push(release)
    // Once the script has ended, a holder still spinning can take nothing more: stop() asks it to give up (it then says
    // whether it saw the name), and ends it if it does not answer within the wait (`took` then answers null).
    const stop = async (): Promise<void> => {
      if (/TOOK \d+|MISSED/.test(out) || s.code !== undefined) return
      fs.writeFileSync(stopPath, '')
      if (!(await pollUntil(() => /TOOK \d+|MISSED/.test(out) || s.code !== undefined, this.opts.waitMs))) endChild(s)
    }
    return { took, seen, release, stop }
  }

  private watchCount = 0

  /**
   * A batch oplock on `path` (Windows; T7.15 `beforeLock`, cmd): a PowerShell process that makes the file when missing,
   * takes the oplock and prints READY before the script starts (OPLOCK_PS1). `broke()` says whether an open broke it
   * (that open then waits); release() closes the handle, which lets the open go on, and ends the holder.
   */
  async oplock(path: string): Promise<{ broke: () => boolean; release: () => Promise<void> }> {
    if (process.platform !== 'win32') throw new Error('oplock() is a Windows means')
    if (!fs.existsSync(join(this.support, 'oplock.cs'))) {
      fs.writeFileSync(join(this.support, 'oplock.cs'), OPLOCK_CS)
      fs.writeFileSync(join(this.support, 'oplock.ps1'), OPLOCK_PS1)
    }
    const stopPath = join(this.support, `oplockstop-${++this.oplockCount}`)
    const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const s = this.spawnTracked(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(this.support, 'oplock.ps1'), join(this.support, 'oplock.cs'), join(this.support, 'oplock-holder.dll'), path, stopPath], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }, 'oplock holder')
    let out = ''
    let err = ''
    s.child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
    s.child.stderr?.setEncoding('utf8').on('data', (d: string) => (err += d))
    // The first holder of a harness compiles the class (a second or two); the ready line comes before the spawn.
    const ready = await pollUntil(() => /READY|FAILED/.test(out) || s.code !== undefined, Math.max(this.opts.waitMs, 30_000))
    if (!ready || !out.includes('READY')) {
      endChild(s)
      throw new Error(`the oplock holder did not hold ${path}: ${err.trim() || out.trim() || 'no ready line'}`)
    }
    let released = false
    const release = async (): Promise<void> => {
      if (released) return
      released = true
      fs.writeFileSync(stopPath, '')
      await waitExit(s, this.opts.waitMs)
    }
    this.cleanups.push(release)
    return { broke: () => /BROKE \d+/.test(out), release }
  }

  private oplockCount = 0

  private icacls(args: string[]): void {
    const r = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), args, { encoding: 'utf8', windowsHide: true })
    if (r.status !== 0) throw new Error(`icacls ${args.join(' ')}: ${r.stdout}${r.stderr}`)
  }

  /** Folders a run made its own outside the temp folder (a `subst` letter's root): access rules may be set below them. */
  private ownRoots = new Set<string>()
  /** @internal */ _ownRoot(path: string, own: boolean): void {
    if (own) this.ownRoots.add(path)
    else this.ownRoots.delete(path)
  }

  /**
   * An access rule (Windows) that denies `rights` to Everyone on one entry inside a scratch root (`flags`, such as
   * `(OI)(CI)(IO)`, for a rule its new entries inherit); undone at cleanup, or earlier by the answer's remove().
   */
  private deny(path: string, rights: string, flags = ''): { remove: () => void } {
    // Below a scratch root, by whole names: `…\Temp2\…` is not below `…\Temp` (T7.10b review m-7).
    const below = (r: string): boolean => path.toLowerCase().startsWith(`${r.replace(/[\\/]+$/, '')}${sep}`.toLowerCase())
    const inside = [tmpdir(), process.env[ROOT_DIR_VARIABLE] ?? '\0', ...this.ownRoots].some((r) => r !== '\0' && below(r))
    if (!inside) throw new Error(`refusing an access rule outside the scratch roots: ${path}`)
    this.icacls([path, '/deny', `*S-1-1-0:${flags}(${rights})`])
    let removed = false
    const remove = (): void => {
      if (removed) return
      // Marked removed only once icacls succeeded, so a failed removal is tried again at cleanup (review m-7).
      this.icacls([path, '/remove:d', '*S-1-1-0'])
      removed = true
    }
    this.cleanups.push(remove)
    return { remove }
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

  /**
   * A per-tag copy of this Node binary that a startable Windows stand-in is a hard link to: the tag's master in `slot`
   * (0 to MASTERS_PER_TAG - 1; a row keeps one slot for all its tags and steps, T7.10b round 9).
   */
  private master(tag: string, slot = 0): Master {
    const key = `${tag}#${slot}`
    const known = this.masters.get(key)
    if (known) {
      // A master is planted writable whatever an earlier row's attribute left on it (its links share the attribute).
      fs.chmodSync(known.path, 0o666)
      return known
    }
    const path = join(this.support, slot === 0 ? `master-${tag}.exe` : `master-${tag}-${slot}.exe`)
    fs.copyFileSync(process.execPath, path)
    // Each master has its own modification time, in even whole seconds (FAT keeps two), so a copy of it on a volume
    // without hard links is still told apart from another tag's (T7.10 review M-4). The bytes stay node.exe's.
    const mtime = MASTER_EPOCH_S + 2 * this.masters.size
    fs.utimesSync(path, mtime, mtime)
    const st = fs.statSync(path, { bigint: true })
    const m: Master = { tag, slot, path, ino: st.ino, size: Number(st.size), mtime }
    this.masters.set(key, m)
    return m
  }

  /** The tag of a Windows stand-in by its file: the file id (a hard link), else, on a volume without links, size and time. */
  private masterTagOfFile(node: { ino: bigint; size: number; mtime: number }, linkless: boolean): string | null {
    return this.masterOfFile(node, linkless)?.tag ?? null
  }

  /** The master a Windows stand-in is (masterTagOfFile's rule), with the size it was made with, or null. */
  private masterOfFile(node: { ino: bigint; size: number; mtime: number }, linkless: boolean): Master | null {
    for (const m of this.masters.values()) if (m.ino === node.ino) return m
    if (linkless) for (const m of this.masters.values()) if (m.size === node.size && m.mtime === node.mtime) return m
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
  async _descendants(pid: number, sinceMs: number, endMs: number | null): Promise<Proc[]> {
    return (await this._tree(pid, fileTime(sinceMs), endMs === null ? 0n : fileTime(endMs), false)).tree
  }

  /**
   * @internal `_descendants` by FILETIMEs (`end` 0n: the script still runs). `open` (#1111): a child of `pid` stamped
   * after `end` is listed as well and named in `late`, unless a later process has the number now (PROCWATCH_PS1 `TREE`).
   */
  _tree(pid: number, since: bigint, end: bigint, open: boolean): Promise<{ tree: Proc[]; late: Proc[] }> {
    return watchTree(`TREE ${pid} ${since} ${end}${open ? ' open' : ''}`, this.opts.answerMs ?? this.opts.waitMs)
  }

  /** @internal The live processes running the executable at `path` (Windows). */
  _runningImage(path: string): Promise<Proc[]> {
    return watchQuery(`EXE ${Buffer.from(path, 'utf8').toString('base64')}`, this.opts.answerMs ?? this.opts.waitMs)
  }

  /**
   * @internal Ends each listed process only if a live process still has both its number and its creation time (and,
   * given `image`, runs that executable); answers the numbers ended (Windows; PROCWATCH_PS1 `KILL`).
   */
  async _killVerified(procs: readonly Proc[], image?: string): Promise<number[]> {
    return (await this._endVerified(procs, image)).map((p) => p.pid)
  }

  /** @internal `_killVerified`, answering each process ended by its number and creation time. */
  async _endVerified(procs: readonly Proc[], image?: string): Promise<Proc[]> {
    if (procs.length === 0) return []
    return watchQuery(`KILL ${image ? Buffer.from(image, 'utf8').toString('base64') : '-'} ${procs.map((p) => `${p.pid}@${p.created}`).join(' ')}`, this.opts.answerMs ?? this.opts.waitMs)
  }

  /**
   * @internal Waits until no process of the run lives (Windows), polled, bounded by `waitMs`: while the script's
   * tracked child runs, while `_descendants` lists a process, and while a stand-in image is held. At the bound it ends
   * only what is provably the run's (T7.10 re-check N-1): a listed process made before the script ended (its number and
   * creation time checked again at the kill), and a process running a stand-in image of the run's own drive (an
   * executable no other process can be running; number, creation time and executable checked at the kill). A listed
   * process made after the script ended is never killed, only named; nor is the script itself (its tracked child is the
   * caller's). Every stand-in process seen running (an image of the run's own drive held by a live process) is
   * returned with its environment as read (`run.recorder`: found, absent or unreadable) and whether it still ran at the
   * bound (round 4, nit b), so the caller fails the run for any that never recorded (T7.10b round 3, N-1). Past `waitMs` only a stand-in that may still be starting (its
   * environment carries the recorder, or could not be read: round 4, N-4) is waited for, up to `imagesMs`: the
   * antivirus may hold its start (review M-3); one run without the recorder never records, and a file the antivirus
   * holds with no process is no start (round 2). With `run.lateStarts` the stand-in images are not read while the
   * script runs or `_descendants` lists a process, within `waitMs` (a start may still come, and the read's write-open
   * would refuse it), and are read again at the bound.
   *
   * #1111, three additions. (1) The script's end is Node's clock and a creation time the system's, and Node's can read
   * behind (three joint rows, and later a row whose apply is a stand-in, were judged the moment their start file had
   * ended, as if the apply it had started milliseconds before were no process of the run). So the first look after the
   * script's end of a run with `lateChildren` or `lateStarts` is made `open` (`_tree`): a child stamped after the end as
   * read is counted, unless a later process has the number. That
   * look's latest such stamp is the bound of every later look, so what it counted stays counted and nothing made later
   * joins; such a process is waited for and never killed (the kill keeps to the end as read, N-1). The guard is
   * partial: a later process that had the number, made a child and ended before this look is not told apart; its child
   * is counted, waited for within the bound and never killed, and no verdict uses it. (2) While the run
   * owes a state it is judged by (`run.pending`) the wait goes on within `waitMs` as while a process lives, whatever the
   * tree shows, and the notes say when the tree showed nothing meanwhile. Nothing alive, nothing to wait for: once no
   * look has shown the script or a process of the run for the harness's own wait (`opts.waitMs`), the state is given up
   * with a note and the run is judged as it stands, so a resume that is dead costs that wait and not the whole bound (a
   * joint row's is its child budget, 195 s a row on CI: a fault that broke every joint row could otherwise end as a
   * cancelled job with no message). (3) A kill returns before Windows has taken
   * the process off its list (the leftover row: ended and named as left in one settle), so after the kills the tree is
   * read again until nothing ended is listed; only then is what is left named. That lasts at most what this settle has
   * left of the harness's wait, and 5 s where it has less: a joint row's settle may have run for 195 s, its test ends at 240 s.
   */
  async _settleRun(run: RunRef, waitMs: number, imagesMs = waitMs): Promise<Settled> {
    const t0 = Date.now()
    const notes: string[] = []
    const since = fileTime(run.startMs)
    const ms = (ft: bigint): string => (Number(ft) / 10_000).toFixed(1)
    // The bound of the script's own children once it has ended: the end as read, or the first look's latest stamp past it.
    let bound: bigint | null = null
    // The looks that listed no process of the run while it still owed its end (`pending`), by what it owed, and when the last was.
    const blind = new Map<string, { looks: number; lastMs: number }>()
    // When a look last showed the script running or a process of the run (the settle's start until one does): an owed
    // state keeps the wait for the harness's own wait after that and no longer, and the notes say once that it was given up.
    const alive = { at: t0, shown: false, gaveUp: false }
    const lateMs: number[] = []
    const open = run.lateStarts === true || run.lateChildren === true
    const look = async (): Promise<{ running: boolean; tree: Proc[]; images: string[]; unread: boolean; owed: string | null }> => {
      const end = run.endMs()
      let tree: Proc[]
      if (end === null) tree = (await this._tree(run.pid, since, 0n, false)).tree
      else if (bound !== null) tree = (await this._tree(run.pid, since, bound, false)).tree
      else {
        const endFt = fileTime(end)
        const first = await this._tree(run.pid, since, endFt, open)
        tree = first.tree
        bound = first.late.reduce((b, p) => (p.created > b ? p.created : b), endFt)
        if (open) {
          const late = new Set(first.late.map((p) => p.pid))
          const when = (p: Proc): string => (p.created <= endFt ? `made ${ms(endFt - p.created)} ms before that end as read` : late.has(p.pid) ? `stamped ${ms(p.created - endFt)} ms after that end as read` : `made ${ms(p.created - endFt)} ms after that end, below a process of the run`)
          notes.push(`the first look after the script's end (${Date.now() - end} ms after it) listed ${tree.length === 0 ? 'no process of the run' : tree.map((p) => `${p.pid} (${when(p)})`).join(', ')}`)
        }
        if (first.late.length > 0) {
          for (const p of first.late) lateMs.push(Number(p.created - endFt) / 10_000)
          notes.push(`counted ${first.late.length} process${first.late.length === 1 ? '' : 'es'} stamped after that end as read: ${first.late.map((p) => `${p.pid} (${ms(p.created - endFt)} ms after it)`).join(', ')}: waited for, never killed`)
        }
      }
      if (end === null || tree.length > 0) Object.assign(alive, { at: Date.now(), shown: true })
      const owes = run.pending?.() ?? null
      const idleMs = Date.now() - alive.at
      const owed = owes !== null && idleMs >= this.opts.waitMs ? null : owes
      if (owes !== null && owed === null && !alive.gaveUp) {
        alive.gaveUp = true
        notes.push(`gave the owed state up ${idleMs} ms ${alive.shown ? 'after the last look that showed the script or a process of the run' : 'into the wait, in which no look showed the script or a process of the run'}: ${owes}`)
      }
      if (end !== null && tree.length === 0 && owed !== null) {
        blind.set(owed, { looks: (blind.get(owed)?.looks ?? 0) + 1, lastMs: Date.now() - t0 })
      }
      const unread = run.lateStarts === true && (end === null || tree.length > 0 || owed !== null) && Date.now() - t0 < waitMs
      return { running: end === null, tree, images: unread ? [] : run.images?.() ?? [], unread, owed }
    }
    const seen = new Map<string, SeenStandIn>()
    let lastSeenAt = 0
    const readEnv = (p: Proc): Promise<EnvRead> => (run.recorder ? this._envRead(p, run.recorder, run.envFault) : Promise.resolve({ state: 'absent' }))
    // The live processes of the busy images, each noted with its environment at first sight. A read that failed is
    // made again at each later sight: only one that never succeeds stays unreadable (with its first error).
    const watchStandIns = async (images: string[], force: boolean): Promise<SeenStandIn[]> => {
      if (images.length === 0 || (!force && Date.now() - lastSeenAt < 200)) return []
      lastSeenAt = Date.now()
      const live: SeenStandIn[] = []
      for (const img of images) {
        for (const p of await this._runningImage(img)) {
          const key = `${p.pid}@${p.created}`
          let s = seen.get(key)
          if (!s) {
            s = { pid: p.pid, created: p.created, image: img, env: await readEnv(p), atBound: false }
            seen.set(key, s)
          } else if (s.env.state === 'unreadable') {
            const again = await readEnv(p)
            if (again.state !== 'unreadable') s.env = again
          }
          live.push(s)
        }
      }
      return live
    }
    let now = await look()
    const within = async (): Promise<boolean> => {
      const el = Date.now() - t0
      if (el < waitMs) {
        await watchStandIns(now.images, false)
        return true
      }
      if (now.images.length === 0 || el >= imagesMs) return false
      return (await watchStandIns(now.images, true)).some((s) => s.env.state !== 'absent')
    }
    while ((now.running || now.tree.length > 0 || now.images.length > 0 || now.owed !== null) && (await within())) {
      await nap(25)
      now = await look()
    }
    const waitedMs = Date.now() - t0
    const killed: number[] = []
    for (const [what, b] of blind) notes.push(`${b.looks} look${b.looks === 1 ? '' : 's'}, the last ${b.lastMs} ms into the wait, listed no process of the run while it still owed its end (${what}): the wait went on for that state, not for a process the watch showed`)
    const blindLooks = Object.fromEntries([...blind].map(([what, b]) => [what, b.looks]))
    if (now.owed !== null) notes.push(`at the bound the run still owed its end: ${now.owed}`)
    // A last look that left the images unread (`lateStarts`, the bound reached while a process of the run lived): the
    // bound judges and ends the stand-ins as they stand now.
    if (now.unread) now = { ...now, images: run.images?.() ?? [], unread: false }
    // The stand-ins still running at the bound are seen before any kill, so none escapes the judgement; only these were
    // running at the bound (round 4, nit b).
    for (const s of await watchStandIns(now.images, true)) s.atBound = true
    const standIns = [...seen.values()]
    if (now.tree.length === 0 && now.images.length === 0) return { waitedMs, left: [], killed, notes, standIns, lateMs, blindLooks }
    const end = run.endMs()
    const endFt = end === null ? null : fileTime(end)
    const before = endFt === null ? [] : now.tree.filter((p) => p.created <= endFt)
    const ended = await this._endVerified(before)
    for (const img of now.images) ended.push(...(await this._endVerified(await this._runningImage(img), img)))
    killed.push(...ended.map((p) => p.pid))
    // What was ended leaves the list a moment after its kill (#1111): looked for again until it has, within the rest of
    // the wait (at least 5 s, never more than the wait).
    const goneMs = Math.min(this.opts.waitMs, Math.max(5_000, this.opts.waitMs - waitedMs))
    const gone = new Set(ended.map((p) => `${p.pid}@${p.created}`))
    const listed = (tree: readonly Proc[]): Proc[] => tree.filter((p) => gone.has(`${p.pid}@${p.created}`))
    const killedAt = Date.now()
    let after = await look()
    while (listed(after.tree).length > 0 && Date.now() - killedAt < goneMs) {
      await nap(25)
      after = await look()
    }
    const left = after.tree
    if (killed.length > 0) notes.push(`still running ${waitedMs} ms after the script's end, ended (number and creation time checked): ${killed.join(', ')}`)
    if (listed(left).length > 0) notes.push(`ended and still listed ${Date.now() - killedAt} ms later: ${listed(left).map((p) => p.pid).join(', ')}`)
    if (left.length > 0) notes.push(`left running (made after the script ended, or no longer matching: never killed): ${left.map((p) => p.pid).join(', ')}`)
    if (after.images.length > 0) notes.push(`stand-in images still in use: ${after.images.join(', ')}`)
    return { waitedMs, left, killed, notes, standIns, lateMs, blindLooks }
  }

  /**
   * @internal Whether NODE_OPTIONS in the process's environment (still the same process: number and creation time)
   * holds `text` (T7.10b round 4, nit a: that variable's value only): found, absent, or unreadable with the read's error
   * (N-4). `fault` makes the read fail with it (the harness's own rows).
   */
  async _envRead(p: Proc, text: string, fault?: string): Promise<EnvRead> {
    const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')
    const got = await watchAnswer(`ENV ${b64(text)} ${p.pid}@${p.created}${fault === undefined ? '' : ` ${b64(fault)}`}`, Math.max(this.opts.waitMs, 15_000))
    const m = /^ENV \d+ (found|absent|unreadable)(?: (.*))?$/.exec(got)
    if (!m) throw new Error(`the process watch answered ENV with ${JSON.stringify(got)}`)
    return m[1] === 'unreadable' ? { state: 'unreadable', error: m[2] || '(no reason given)' } : { state: m[1] === 'found' ? 'found' : 'absent' }
  }

  // --- one run --------------------------------------------------------------------------------------------------------

  /** The scripts under test of the run in progress (run's own, else the harness's). */
  private runScripts: Partial<Record<string, string>> | undefined

  /**
   * Builds the case's drive, runs every step, judges each end. `scripts` names the scripts under test for this run
   * only (one harness then serves a file's proofs: its node copies, calibration and process watch made once).
   * `over.envFault` (the harness's own rows only, T7.10b round 4 N-4): every stand-in environment read of this run fails
   * with that text, inside the process watch's read, where a read that cannot open or read the process fails.
   */
  async run(row: Row, scripts?: Partial<Record<string, string>>, over: { settleMs?: number; envFault?: string } = {}): Promise<RunResult> {
    const t0 = Date.now()
    const suite = loadSuite(row.suite)
    const c = caseOf(suite, row.caseId)
    this.runScripts = scripts ?? this.opts.scripts
    this.runSettleMs = over.settleMs ?? null
    this.runEnvFault = over.envFault ?? null
    const run = new CaseRun(this, suite, c, row)
    try {
      if (row.twin === 'cmd') run.log.push(`code pages: ${await this.codePages()}`)
      await run.build()
      for (const [i, step] of run.steps().entries()) {
        // A run skipped before its first step (a guard of the drive's placement, `given: upper-case`) starts nothing.
        if (run.skipped !== null) break
        await run.step(step.event, step.expect, i)
        if (run.problems.length > 0 || run.skipped !== null) break
      }
    } catch (e) {
      run.problems.push(`harness: ${(e as Error).stack ?? String(e)}`)
    } finally {
      await this.cleanup()
      run.dispose()
    }
    // A run that met no hold, or whose two instances never met, proves nothing: skipped and counted, never passed or
    // failed (T7.0c `held.when: created`, `event.sync`); what it found stays in the log. A hold taken too late excuses
    // only the problems that name the held file (its path from the root, or its name): every other problem stays the
    // row's failure, and the run is then not skipped (PR-7a exit review L-2).
    const sv = skipVerdict(run.problems, run.skipped, run.lateHolds)
    const skipped = sv.skipped
    if (run.skipped !== null) {
      for (const p of sv.excused) run.log.push(`(skipped run) ${p}`)
      run.problems.splice(0, run.problems.length, ...sv.problems)
      // The reason in the log too, so a kept log and a sweep line say the same (T7.10b review M-1).
      const tag = `[${c.id} ${row.twin}${row.root ? ` root=${row.root.id}` : ''}]`
      if (skipped !== null) run.log.push(`${tag} skipped: ${skipped}`)
      else run.log.push(`${tag} not skipped, failed: ${sv.problems.length} problem(s) name something other than the held file (${run.lateHolds.join(', ')}), although ${run.skipped}`)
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
    return { problems: run.problems, log: run.log, dir: run.dir, ms: Date.now() - t0, ...(left ? { left } : {}), ...(skipped !== null ? { skipped } : {}) }
  }

  /** This run's bound for its processes to end after the script (`over.settleMs`, a proof's own), else waitMs. */
  private runSettleMs: number | null = null
  /** This run's fault for every environment read (`over.envFault`, the harness's own rows), else none. */
  private runEnvFault: string | null = null

  // Internals CaseRun needs.
  /** @internal The bound for a run's processes to end after its script (waitMs unless the run names its own). */
  _settleMs(): number {
    return this.runSettleMs ?? this.opts.waitMs
  }
  /** @internal The fault every environment read of this run fails with (the harness's own rows), else undefined. */
  _envFault(): string | undefined {
    return this.runEnvFault ?? undefined
  }
  /** @internal */ _scripts(): Partial<Record<string, string>> | undefined {
    return this.runScripts ?? this.opts.scripts
  }
  /** @internal */ _spawn(cmd: string, args: string[], options: Parameters<typeof spawn>[2], what: string): Spawned {
    return this.spawnTracked(cmd, args, options, what)
  }
  /** @internal */ _master(tag: string, slot = 0): Master {
    return this.master(tag, slot)
  }
  /** @internal This harness's support folder (the masters, the holder, the recorders), for its rows (R-2). */
  _supportDir(): string {
    return this.support
  }
  /** @internal The path of the master a file is a link of (by its file id), without master()'s making it writable (null: none). */
  _masterPathOf(ino: bigint): string | null {
    for (const m of this.masters.values()) if (m.ino === ino) return m.path
    return null
  }
  /** @internal */ _masterTagOf(node: { ino: bigint; size: number; mtime: number }, linkless: boolean): string | null {
    return this.masterTagOfFile(node, linkless)
  }
  /** @internal */ _masterOf(node: { ino: bigint; size: number; mtime: number }, linkless: boolean): { tag: string; size: number } | null {
    return this.masterOfFile(node, linkless)
  }
  /** @internal */ _deny(path: string, rights: string, flags = ''): { remove: () => void } {
    return this.deny(path, rights, flags)
  }
  /** @internal */ _chmodFor(path: string, mode: number, restore: number): void {
    this.chmodFor(path, mode, restore)
  }
  /**
   * @internal A bash twin's `create` fault (schema.md "faults": adding a file or folder in `in` fails): a folder's mode
   * on POSIX; on Windows (Git Bash, NTFS) a folder's mode denies nothing, so the access rule cmd's twin uses (deny write
   * data and append data, which add a file and a folder), removed at cleanup (T7.10b round 7, T7.4b STOP-3).
   */
  _denyCreate(path: string): void {
    if (process.platform === 'win32') this.deny(path, 'WD,AD')
    else this.chmodFor(path, 0o555, 0o755)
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
const substExe = (): string => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'subst.exe')

/**
 * Maps a free drive letter onto `target` with `subst` (no privilege needed; T7.0c `kind: subst`) and answers the letter.
 * A letter is free when nothing answers at its root; the letters are tried from Q down, never one in use.
 */
export function substFree(target: string): string {
  for (const letter of 'QRSTUVWXYZPONMLKJIH') {
    if (fs.existsSync(`${letter}:\\`)) continue
    const r = spawnSync(substExe(), [`${letter}:`, target], { encoding: 'utf8', windowsHide: true })
    if (r.status === 0 && fs.existsSync(`${letter}:\\`)) {
      liveSubst.add(letter)
      if (!substExitHook) {
        // A worker that ends with a letter still mapped (a row cut short) removes it on its way out (T7.10b review m-10).
        substExitHook = true
        process.on('exit', () => {
          for (const l of liveSubst) spawnSync(substExe(), [`${l}:`, '/d'], { stdio: 'ignore', windowsHide: true })
        })
      }
      return letter
    }
  }
  throw new Error('no free drive letter for a subst root')
}

/** The `subst` letters this process mapped and has not removed yet. */
const liveSubst = new Set<string>()
let substExitHook = false

/** Removes a `subst` letter this harness made; answers whether the letter is gone (a leftover is the caller's to name). */
export function substRemove(letter: string): boolean {
  spawnSync(substExe(), [`${letter}:`, '/d'], { stdio: 'ignore', windowsHide: true })
  const gone = !fs.existsSync(`${letter}:\\`)
  if (gone) liveSubst.delete(letter)
  return gone
}

/**
 * Sets (or with `undefined` removes) one variable. Windows env names are case-insensitive: one key per name, the last
 * write wins. Elsewhere the name is exact (T7.10b: before this, a removal outside Windows removed nothing, so an
 * `unsetEnv` of the sh and command twins left the variable set; T7.0d's HOME probe found it).
 */
function envSet(env: Record<string, string>, key: string, value: string | undefined): void {
  for (const k of Object.keys(env)) if (process.platform === 'win32' ? k.toLowerCase() === key.toLowerCase() : k === key) delete env[k]
  if (value !== undefined) env[key] = value
}

/** A `beforeLock` hold's means (T7.15): bash the mkdir stub's gate files; cmd the batch oplock on apply.lock. */
type LockHold = { kind: 'gate'; gate: string } | { kind: 'oplock'; oplock: { broke: () => boolean; release: () => Promise<void> } }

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
  /** This row's master slot (T7.10b round 9): taken at its first startable Windows stand-in, kept for all its steps. */
  private slot: number | null = null
  /** When a stand-in of this row last ended (T7.10b round 9): this row's next start waits from it; 0, none yet. */
  private standInsEndedAt = 0
  /** The drive's volume gave no hard link: Windows stand-ins are copies, told apart by size and time (M-4). */
  private linkless = false
  /** While `before.outside` is planted (T7.0e S4): a Windows stand-in is then a copy, never a link to its master. */
  private plantingOutside = false
  /** The `no-program` stubs (T7.0e S7) the step before wrote: removed before the next step's faults are made. */
  private programStubs: string[] = []
  /** This step's faults with `times` (bash), each with its stub's count file (T7.10b round 16): judgeFaultCounts. */
  private countedFaults: CountedFault[] = []
  private rootForm = ''
  private stubsForm = ''

  constructor(hn: Harness, suite: Suite, c: Case, row: Row) {
    this.hn = hn
    this.suite = suite
    this.c = c
    this.row = row
    this.twin = row.twin
    this.os = row.twin === 'sh-on-another-system' ? 'linux' : TWIN_OS[row.twin]
    const parent = drivesParent()
    if (parent !== tmpdir()) fs.mkdirSync(parent, { recursive: true })
    this.dir = ownedTempDir(parent, `hilbertraum-apply-${c.id.slice(0, 40)}-`)
    this.rec = join(this.dir, 'rec')
    this.stubs = join(this.dir, 'stubs')
    this.home = join(this.dir, 'home')
    this.cwdDir = join(this.dir, 'cwd')
    // Beside the drive root, never inside it and never a parent of it (T7.0c `before.outside`).
    this.outside = join(this.dir, 'outside')
    for (const d of [this.rec, this.stubs, this.home, this.cwdDir, this.outside]) fs.mkdirSync(d, { recursive: true })
    const kind = row.root?.kind
    if (kind === 'subst') {
      // The root of a drive letter (T7.0c `kind: subst`): a free letter mapped onto a scratch folder, removed after the run.
      const target = join(this.dir, 'drive')
      fs.mkdirSync(target, { recursive: true })
      this.substLetter = substFree(target)
      this.root = `${this.substLetter}:\\`
      hn._ownRoot(this.root, true)
    } else if (kind === 'volume-root') {
      // The root folder of a volume given whole (`needs: volume`); what it held before stays aside (`volumeHeld`).
      const v = process.env[VOLUME_VARIABLE]
      if (!v) throw new Error(`a volume-root row without ${VOLUME_VARIABLE}`)
      this.root = v
      this.volumeHeld = new Set(fs.readdirSync(v))
    } else {
      const before = beforeOf(suite, c)
      const home = row.twin !== 'cmd' && !row.root ? before.home : undefined
      if (home) {
        // T7.0d `before.home` (sh, command): the root is `$HOME/<at>` of a scratch home, which HOME names by its physical
        // path (macOS's /var and /tmp are links); `through` a symbolic link in that home to the root, the script started
        // through it; `given` how HOME names the home. An `event.env` or `unsetEnv` for HOME wins (envFor).
        const real = fs.realpathSync(this.home)
        const drive = join(real, ...home.at.split('/'))
        fs.mkdirSync(drive, { recursive: true })
        if (home.given === 'link') {
          const link = join(fs.realpathSync(this.dir), 'home-link')
          fs.symlinkSync(real, link, 'junction')
          this.homeValue = link
        } else if (home.given === 'upper-case') {
          // T7.0d addendum 2 (STOP-1): nothing is made at the upper-cased path; a guard that fails skips the run (counted).
          const u = upperCaseHome(real, row.twin)
          this.homeValue = u.value
          if (u.skip) this.skipped = u.skip
          // On a darwin host the case-sensitive guard is the harness's failure (N-3): build() throws it, a `harness:` problem.
          if (u.fail) this.placementError = u.fail
        } else this.homeValue = home.given === 'trailing-slash' ? `${real}/` : real
        if (home.through !== undefined) {
          const link = join(real, ...home.through.split('/'))
          fs.mkdirSync(dirname(link), { recursive: true })
          fs.symlinkSync(drive, link, 'junction')
          this.root = link
          this.physicalRoot = drive
        } else this.root = drive
      } else if (before.through && !row.root) {
        // T7.0d `before.through`: the root reached through a folder link the harness makes beside it (cmd: a junction;
        // sh, command: a symbolic link), the script started through it. Nothing on the drive is a link.
        const drive = join(this.dir, 'drive')
        fs.mkdirSync(drive, { recursive: true })
        this.root = join(this.dir, 'drive-link')
        fs.symlinkSync(drive, this.root, 'junction')
        this.physicalRoot = drive
      } else {
        this.root = join(this.dir, row.root ? row.root.name : 'drive')
        fs.mkdirSync(this.root, { recursive: true })
      }
    }
  }

  /** HOME as `before.home` gives it to the bash twins (null: inherited; T7.0d). */
  private homeValue: string | null = null
  /** The folder a link leads to when the script is started through one (`before.home.through`, `before.through`). */
  private physicalRoot: string | null = null
  /** Why the root's placement cannot be made as the case says on this host: build() throws it (a `harness:` problem). */
  private placementError: string | null = null

  /** The folder beside the drive root (`{outside}`). */
  readonly outside: string
  /** The drive letter of a `subst` root, removed by dispose(). */
  private substLetter: string | null = null
  /** What a volume root held before the drive was planted: left aside by `only` and the snapshots (T7.0c `volume-root`). */
  private volumeHeld: Set<string> | null = null

  /** Undoes what the run mapped (a `subst` letter) and, on a volume root, removes what the run left there. Never throws. */
  dispose(): void {
    if (this.substLetter) {
      this.hn._ownRoot(this.root, false)
      if (!substRemove(this.substLetter)) this.note(`the subst letter ${this.substLetter}: is still mapped after its removal (removed again when this process exits)`)
      this.substLetter = null
    }
    if (this.volumeHeld) {
      for (const n of fs.readdirSync(this.root)) {
        if (this.volumeHeld.has(n)) continue
        try {
          fs.rmSync(join(this.root, n), { recursive: true, force: true })
        } catch {
          this.note(`the volume root kept ${n}`)
        }
      }
    }
  }

  private get journal(): boolean {
    return this.suite.name === 'journal-states'
  }

  /** The run's steps: the case's own, or a joint row's (jointSteps, T7.13). */
  steps(): { event: CaseEvent; expect: Expect }[] {
    return this.row.joint ? jointSteps(this.suite, this.c, this.row.joint) : stepsOf(this.suite, this.c)
  }

  /** A joint row's step that starts the twin's start file in front of the apply (T7.13): `run: start` in a journal case. */
  private jointStart(ev: CaseEvent): boolean {
    return this.journal && this.row.joint !== undefined && ev.run === 'start'
  }

  /** The start file a step starts: a start-file case's script, or a joint row's twin's start file (T7.13). */
  private get startName(): string {
    return this.journal ? startFileOf(this.twinKey()) : this.scriptName
  }

  /** A joint row's stand-in tag at the twin's start-file root name, planted as the real start file (T7.13); else null. */
  private jointTag: string | null = null
  /** The real start file's bytes for `jointTag` (the one under test). */
  private jointBytes: Buffer = Buffer.alloc(0)
  /** A `cross-os` joint row's live process named by handoff.txt's `pid` (T7.13); null otherwise. */
  private jointLivePid: number | null = null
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
  /** A `held` path: one beginning `{outside}/` names a file of the outside folder (T7.0e S4), any other one of the drive. */
  private heldAbs(path: string): string {
    return path.startsWith('{outside}/') ? join(this.outside, ...this.p(path.slice('{outside}/'.length)).split('/')) : this.abs(this.p(path))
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
    // A joint row (T7.13): the stand-in at the twin's start-file root name is the real start file, wherever it is planted
    // (executable on sh and command, as a Kit's drive gives it).
    if (this.jointTag !== null && tag === this.jointTag) {
      fs.writeFileSync(abs, this.jointBytes, { mode: 0o755 })
      if (this.twin !== 'cmd') fs.chmodSync(abs, 0o755)
      this.stands.set(tag, { bytes: this.jointBytes })
      return
    }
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
        // The row's slot, taken once (T7.10b round 9): the row before ran another master of each tag.
        this.slot ??= this.hn._nextSlot()
        const m = this.hn._master(tag, this.slot)
        if (this.plantingOutside) {
          // Outside the drive (T7.0e S4): a copy of its own, with the tag's time (no link: another file object).
          fs.copyFileSync(m.path, abs)
          fs.utimesSync(abs, m.mtime, m.mtime)
          return
        }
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
    if (e.stand !== undefined && this.jointTag !== null && e.stand === this.jointTag) return this.jointBytes.length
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
    return this.entriesOf(beforeOf(this.suite, this.c))
  }

  /** entries() of any drive named as `before` names one (`base` and `set`; T7.15: a `beforeLock.becomes`). */
  private entriesOf(before: { base?: string | null; set?: Record<string, Entry | null> }): { final: Map<string, Entry>; based: Map<string, Entry> } {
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
    if (this.placementError) throw new Error(this.placementError)
    // T7.10b round 13 (T7.0e round 3, M-2, m-2): what the start file's own bash answers, measured with the first line of
    // the start file under test (Harness._bashFacts, once per line); a need it does not meet skips the run, counted.
    const factNeeds = (this.c.needs ?? []).filter((n) => n === 'bash-drops-nul' || n === 'bash-keeps-nul' || n === 'bash-func-env')
    const relative = this.steps().some((s) => s.event.bash?.byRelativePath === true)
    if ((factNeeds.length > 0 || relative) && !this.journal && this.twin !== 'cmd') {
      const firstLine = this.scriptBytes(this.scriptName).toString('latin1').split('\n')[0].replace(/\r$/, '')
      const f = this.hn._bashFacts(firstLine)
      this.note(`the start file's bash (${firstLine}): ${f.said}`)
      // The relative start's own proof (T7.10b round 13): its form hands the file its name as written.
      if (relative && !f.relZero) throw new Error(`bash.byRelativePath: the start form handed a probe of ${firstLine} an absolute or other $0 (${f.said}): the start would not be by a relative path`)
      for (const n of factNeeds) {
        const met = n === 'bash-drops-nul' ? f.nul === 'drops' : n === 'bash-keeps-nul' ? f.nul === 'keeps' : f.funcEnv
        if (!met) {
          this.skipped = n === 'bash-func-env' ? `the bash of ${firstLine} on this host takes no function from BASH_FUNC_cd%% (needs ${n}; it said ${f.said})` : `the bash of ${firstLine} on this host reads a<NUL>b c ${f.nul === 'drops' ? 'as "ab c" (it drops the byte)' : f.nul === 'keeps' ? 'as "a" (the byte ends the string)' : 'neither as "ab c" nor as "a"'} (needs ${n}; it said ${f.said})`
          return
        }
      }
    }
    const h = this.hn.h
    this.values = {
      pid: '',
      deadPid: String(deadPid()),
      hostOs: this.os,
      otherOs: otherOsOf(this.suite.name, this.twin, this.os),
      boot: h.boot,
      hostPath: undefined,
      appdir: undefined
    }
    this.values.pid = this.values.deadPid
    // `{pid.other}` (T7.15): another dead process id, never `{pid}`'s.
    if (JSON.stringify([beforeOf(this.suite, this.c), this.steps()]).includes('{pid.other}')) {
      let other = deadPid()
      for (let i = 0; i < 20 && String(other) === this.values.pid; i++) other = deadPid()
      if (String(other) === this.values.pid) throw new Error('no second dead process id found for {pid.other}')
      this.values.otherPid = String(other)
    }
    if (this.twin !== 'cmd') {
      this.stubsForm = this.bashPwd(this.stubs)
      // {host.path}: the PATH the script inherits from the harness, as its shell spells it, the stub folder first.
      const shellPath = (spawnSync(this.bash, ['-c', 'printf "%s" "$PATH"'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true }).stdout ?? '').trim()
      this.values.hostPath = `${this.stubsForm}:${shellPath}`
      const appdir = join(this.dir, 'appdir')
      fs.mkdirSync(join(appdir, 'usr', 'bin'), { recursive: true })
      this.values.appdir = appdir
    }
    const steps = this.steps()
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
    // A joint row (T7.13, "The joint rows" above): the stand-in at the twin's start-file root name is the start file under
    // test wherever it is planted; a `cross-os` row's handoff.txt comes from another computer, its pid a live process here.
    if (this.row.joint) {
      const name = this.startName
      const at = final.get(name)
      if (!at?.stand) throw new Error(`a joint row whose drive plants no stand-in at ${name}`)
      this.jointTag = at.stand
      this.jointBytes = this.scriptBytes(name)
      this.note(`joint ${this.row.joint.kind}: the stand-in ${at.stand} is ${name} under test (${this.jointBytes.length} bytes) wherever the drive plants it`)
      if (this.row.joint.kind === 'cross-os') {
        const rel = 'updates/applying/handoff.txt'
        const hf = final.get(rel)
        if (!hf?.lines) throw new Error(`a cross-os joint row whose ${rel} is no lines entry`)
        const live = this.twin === 'cmd' ? await this.sleeper() : await this.liveApp({ comm: 'HilbertRaum', lives: 'end' })
        this.jointLivePid = live
        const lines = hf.lines.map((l) => (l.startsWith('pid ') ? `pid ${live}` : l === 'os {host.os}' ? 'os {other.os}' : l === 'boot {host.boot}' ? 'boot {host.boot+3600}' : l))
        final.set(rel, { ...hf, lines })
        this.note(`cross-os: handoff.txt from another computer: ${lines.join(' | ')} (pid ${live}: a live process ${this.twin === 'cmd' ? 'of node' : 'named HilbertRaum'} that has nothing to do with the update)`)
      }
    }
    const before = beforeOf(this.suite, this.c)
    // T7.0d `before.cloud` (cmd): placeholders need a sync root of the harness's own, which runs in the owner's admin
    // session only (`needs: cloud-files` skips the row before this); a run without one would prove nothing.
    if (this.twin === 'cmd' && before.cloud) throw new Error(NO_CLOUD_FILES)
    // The folder beside the drive root (T7.0c `before.outside`): always made, planted from `outside`, snapshot as planted.
    this.values.outside = this.outside
    // A Windows stand-in out there is a file of its own, never a link to its tag's master (T7.0e S4): another Kit's exe,
    // held by its own app, must not hold this drive's artifact, which a link to the same master would be.
    this.plantingOutside = true
    try {
      for (const [p, e] of Object.entries(before.outside ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
        if (e === null) continue
        const abs = join(this.outside, ...this.p(p).split('/'))
        if (e.dir) fs.mkdirSync(abs, { recursive: true })
        else this.plant(e, abs, p, final, based)
      }
    } finally {
      this.plantingOutside = false
    }
    // Folder names spelled another way (T7.0c `before.spell`, cmd): made first, so every path of the case reaches them.
    for (const [p, name] of Object.entries(before.spell ?? {}).sort(([a], [b]) => a.split('/').length - b.split('/').length)) {
      fs.mkdirSync(join(this.abs(dirname(p) === '.' ? '' : dirname(p)), name), { recursive: true })
    }
    // Links to a target outside the drive (T7.0c `link` objects), made before any entry, so that an entry the drive holds
    // below a `holds: "base"` link is planted through it, into its target.
    const links = [...final.entries()].filter(([, e]) => typeof e.link === 'object')
    for (const [p, e] of links) {
      const spec = e.link as LinkSpec
      const target = resolve(fillText(spec.to, this.values))
      const abs = this.abs(p)
      mkdirFor(dirname(abs))
      if (spec.kind === 'dir') fs.mkdirSync(target, { recursive: true })
      fs.symlinkSync(target, abs, spec.kind === 'dir' ? 'junction' : 'file')
      this.linkTargets.set(p, target)
      const below = [...final.keys()].filter((q) => q.startsWith(`${p}/`))
      if (below.length > 0 && spec.holds !== 'base') throw new Error(`entries below the link ${p} without holds: ${below.join(', ')}`)
    }
    if (links.length > 0) this.note(`links: ${links.map(([p, e]) => `${p} -> ${(e.link as LinkSpec).to} (${(e.link as LinkSpec).kind}${process.platform === 'win32' && (e.link as LinkSpec).kind === 'dir' ? ', a junction' : ''})`).join('; ')}`)
    // Folders first, then files in path order, so a file's folder exists.
    for (const p of [...final.keys()].sort()) {
      const e = final.get(p)!
      const abs = this.abs(p)
      if (typeof e.link === 'object') continue
      if (e.dir) {
        fs.mkdirSync(abs, { recursive: true })
        continue
      }
      mkdirFor(dirname(abs))
      this.plant(e, abs, p, final, based)
    }
    // A start file runs by its own first line (bash) or by cmd; it is executable as a Kit's drive gives it.
    if (!this.journal && this.twin !== 'cmd') {
      const sf = join(this.root, this.scriptName)
      if (fs.existsSync(sf)) fs.chmodSync(sf, 0o755)
    }
    this.outsidePlanted = scan(this.outside, this.linkless)
    this.rootForm = this.twin === 'cmd' ? this.root : this.journal ? this.root : this.bashPwd(this.root)
    this.note(`drive at ${this.root}${this.physicalRoot ? `, a link to ${this.physicalRoot}` : ''}${this.homeValue !== null ? `; HOME ${this.homeValue}` : ''}`)
  }

  /** A snapshot of the drive: a volume root's own entries left aside, a spelled folder under the case's spelling. */
  private snap(skipPaths?: ReadonlySet<string>): Snapshot {
    const skipAtRoot = this.volumeHeld ? new Set([...this.volumeHeld, 'System Volume Information', '$RECYCLE.BIN']) : undefined
    return scan(this.root, this.linkless, { skipAtRoot, spell: beforeOf(this.suite, this.c).spell, skipPaths })
  }

  /** What the outside folder held as planted (T7.0c `after.outside: "unchanged"`). */
  private outsidePlanted: Snapshot | null = null
  /** Each `link` object of the drive before: its path and the absolute target made (`{"link": true}` judges against it). */
  private linkTargets = new Map<string, string>()

  /** Plants one entry of the drive before (or of the outside folder) at `abs`; `p` is its case path. */
  private plant(e: Entry, abs: string, p: string, final: Map<string, Entry>, based: Map<string, Entry>): void {
    mkdirFor(dirname(abs))
    {
      if (typeof e.link === 'string') {
        fs.symlinkSync(relative(dirname(abs), this.abs(this.p(e.link))), abs)
      } else if (e.stand !== undefined) {
        this.makeStand(e.stand, abs)
        // sh and command: an artifact at the root or in previous/ planted without its bit (T7.0c `x: false`).
        if (e.x === false && this.twin !== 'cmd') {
          fs.chmodSync(abs, 0o644)
          // T7.10b round 15 (T7.0e round 5, m-2): in a start-file case the means proves itself before the start: the
          // twin's bash takes the file as no executable (test -x), else the row fails as the harness's error, never a
          // pass (a file system that keeps no mode: under Git Bash on NTFS a file that begins `#!` is executable whatever
          // its mode; `needs: fs-keeps-modes` skips such a host, counted).
          if (!this.journal) {
            const r = spawnSync(this.bash, ['-c', 'if [ -x "./$1" ]; then echo x; else echo no; fi', 'hrh', basename(abs)], { cwd: dirname(abs), encoding: 'utf8', stdio: NO_STDIN, windowsHide: true })
            const said = (r.stdout ?? '').trim()
            if (said !== 'no') throw new Error(`${p}: planted without its execute bit, but the twin's bash ${said === 'x' ? 'takes it as an executable' : `could not say (${JSON.stringify(said)})`}: the means did not take (needs fs-keeps-modes)`)
          }
        }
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
  }

  /** The folder as bash prints it after `cd` (the start files' and apply.sh's root form; Git Bash's /c/… or /tmp/…). */
  private bashPwd(dir: string, cwd?: string, env?: NodeJS.ProcessEnv): string {
    // A path reaches bash through the environment, never the command line: Git Bash's runtime glob-expands an unquoted
    // argument a Windows process hands it (`{kit}` arrives as `kit`, `[kit]` as whatever it matches).
    const r = spawnSync(this.bash, ['-c', 'cd "$HRH_A1" && pwd'], { encoding: 'utf8', stdio: NO_STDIN, cwd, env: { ...(env ?? process.env), HRH_A1: dir }, windowsHide: true })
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

  /**
   * A live process whose `ps -o comm=` ends in `comm`, as the case's `app` says. PR-7a CI round 2 (U1-r2): on Linux it
   * is a copy of the harness's own bash under that name, blocked in its builtin `read -t 600` on a pipe the harness holds
   * as its standard input, and released by a line written there (`lives: delay`). Linux names a process by the file it
   * runs (its `comm`), and this form needs no coreutils: a copy of Ubuntu 26.04's sleep (uutils) ended at once with exit
   * 1 under any argv[0] (CI round 2; round 1's argv[0] `sleep` did not help), however that binary is bound to its own
   * installed file. macOS keeps a copy of its sleep (its `ps -o comm=` shows argv[0], and BSD sleep runs under any name;
   * it passes there). A case whose `comm` is `sleep` runs the system's sleep by its own path. The process's standard error
   * goes to a file of the run, quoted in every problem line about it. The means proves itself before the step: the
   * process reads as the apply's wait gate reads it (gateState): under the case's name, running, or for `zombie` a
   * zombie; else the row is the harness's error, never a pass, and the poll stops as soon as the process has ended. A
   * `lives: end` app must still run when the run has ended, a `delay` one when the harness releases it (judgeLiveApps; a
   * joint row's own check, step(), holds its cross-os process).
   */
  private async liveApp(app: { comm: string; lives: 'end' | 'delay' | 'zombie' }): Promise<number> {
    const sleepPath = (spawnSync('sh', ['-c', 'command -v sleep'], { encoding: 'utf8', stdio: NO_STDIN }).stdout ?? '').trim()
    const binDir = join(this.dir, 'bin')
    fs.mkdirSync(binDir, { recursive: true })
    const n = ++this.liveAppCount
    const errPath = join(binDir, `live-app-${n}.err`)
    const asBash = process.platform === 'linux' && app.comm !== 'sleep'
    let prog = sleepPath
    if (app.comm !== 'sleep') {
      prog = join(binDir, app.comm)
      fs.copyFileSync(asBash ? (this.hn.h.bash ?? '/bin/bash') : sleepPath, prog)
      fs.chmodSync(prog, 0o755)
    }
    // No startup file of the harness's environment reaches the copy's bash (it reads none but BASH_ENV, run with -c).
    const env: NodeJS.ProcessEnv = { ...process.env }
    for (const k of ['BASH_ENV', 'ENV', 'SHELLOPTS', 'BASHOPTS']) delete env[k]
    const said = (): string => {
      let t = ''
      try {
        t = fs.readFileSync(errPath, 'utf8').trim()
      } catch {
        t = ''
      }
      return t === '' ? 'its standard error empty' : `its standard error ${show(t.length > 400 ? `${t.slice(0, 400)}…` : t)}`
    }
    const seen = (pid: number): string => {
      const r = gateRead(pid)
      return `ps -o comm= ${show(r.comm || '(nothing)')}, -o stat= ${show(r.stat || '(nothing)')}; ${said()}`
    }
    const form = asBash ? `a copy of ${this.hn.h.bash ?? '/bin/bash'} in read -t` : app.comm === 'sleep' ? 'the system sleep' : 'a copy of sleep'
    const errFd = fs.openSync(errPath, 'w')
    let s: Spawned
    try {
      if (app.lives === 'zombie') {
        // The child exits; its parent (a sleep that bash became, by its own name) never reaps it, so ps shows it as Z.
        // The bash copy's child waits 0.5 s on the pipe first (on fd 3: a background job's own stdin is /dev/null when
        // job control is off; measured, 5 ms against 505 ms), so its parent has become that sleep by then.
        const child = asBash ? `exec 3<&0; ( exec "$HRH_A1" -c 'read -r -t 0.5 _ 0<&3' "$HRH_A2" ) & exec 3<&-;` : '"$HRH_A1" 0.5 &'
        s = this.hn._spawn(this.bash, ['-c', `${child} echo $!; exec sleep 600`], { stdio: [asBash ? 'pipe' : 'ignore', 'pipe', errFd], detached: true, env: { ...env, HRH_A1: prog, HRH_A2: app.comm } }, 'zombie parent')
      } else {
        s = this.hn._spawn(prog, asBash ? ['-c', 'read -r -t 600 _', app.comm] : ['600'], { stdio: [asBash ? 'pipe' : 'ignore', 'ignore', errFd], detached: true, env }, `live ${app.comm}`)
      }
    } finally {
      fs.closeSync(errFd)
    }
    s.child.stdin?.on('error', () => undefined)
    if (app.lives === 'zombie') {
      let out = ''
      s.child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
      if (!(await pollUntil(() => out.includes('\n') || s.code !== undefined, this.hn.opts.waitMs)) || !out.includes('\n')) throw new Error(`the zombie parent printed no pid (${s.code === undefined ? 'running' : `ended, exit ${String(s.code)}`}; ${said()})`)
      const pid = Number(out.trim())
      // Until it is a zombie, or nothing has that number any more (reaped: it never will be).
      await pollUntil(() => {
        const st = gateState(pid, app.comm)
        return st === 'zombie' || (st === 'other' && gateRead(pid).stat === '')
      }, this.hn.opts.waitMs)
      if (gateState(pid, app.comm) !== 'zombie') throw new Error(`process ${pid} never became a zombie named ${app.comm} as the apply's wait gate reads it (${form}; ${seen(pid)}): the means did not take`)
      this.note(`live app: pid ${pid}, a zombie named ${app.comm} (${form})`)
      return pid
    }
    const live = await pollUntil(() => s.code !== undefined || gateState(s.pid, app.comm) === 'running', this.hn.opts.waitMs)
    if (!live || s.code !== undefined || gateState(s.pid, app.comm) !== 'running') throw new Error(`the live app is not a live process named ${app.comm} here (pid ${s.pid}, ${form}, ${s.code === undefined ? 'running' : `ended, exit ${String(s.code)}`}; ${seen(s.pid)}): the means did not take`)
    this.note(`live app: pid ${s.pid}, running, named ${app.comm} (${form})`)
    if (app.lives === 'delay') {
      this.later(DELAY_MS, () => {
        if (s.code !== undefined || gateState(s.pid, app.comm) !== 'running') this.liveAppGone.push(`harness: the live app ${s.pid} (${app.comm}, lives: delay) had ended before the harness released it ${DELAY_MS} ms after the spawn (${s.code === undefined ? seen(s.pid) : `exit ${String(s.code)}; ${said()}`}): the row proves nothing about a live pid`)
        // The bash copy's release: a line on its pipe ends its `read` and it exits; any other form is ended.
        if (asBash && s.child.stdin && !s.child.stdin.destroyed) s.child.stdin.end('\n')
        else endChild(s)
      })
    } else this.liveApps.push({ s, comm: app.comm, said })
    return s.pid
  }

  /** The live apps this run made (liveApp), for their files' names. */
  private liveAppCount = 0
  /** The `lives: end` apps of this run (liveApp), judged when the run has ended (judgeLiveApps), each with its stderr. */
  private liveApps: { s: Spawned; comm: string; said: () => string }[] = []
  /** A `lives: delay` app found ended before the harness's own release of it (liveApp). */
  private liveAppGone: string[] = []

  /** PR-7a CI round 1 (U1): the run's live apps lived as the case says: an `end` one runs still, a `delay` one lived. */
  private judgeLiveApps(): void {
    this.problems.push(...this.liveAppGone.splice(0))
    for (const { s, comm, said } of this.liveApps) {
      if (s.code !== undefined || gateState(s.pid, comm) !== 'running') this.problems.push(`harness: the live app ${s.pid} (${comm}, lives: end) had ended before the run did (${s.code === undefined ? 'no longer running' : `exit ${String(s.code)}`}; ${said()}): the row proves nothing about a live pid`)
    }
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
    // No stand-in still held from a run before (an antivirus scan after its exit; T7.10b round 7, T7.4a STOP-2).
    await this.waitStandInsFree(ev)
    const before = this.snap()
    const env = this.envFor(ev)
    // T7.0e round 2 (m-2): the names an apply's `env` map asks for, which the cmd apply-recorder records (a harness
    // variable, inherited by the start file and passed on to the resume either way; no script reads it).
    const asked = this.startedOf(x)
    if (this.twin === 'cmd' && asked?.apply && typeof asked.env === 'object') envSet(env, 'HRH_APPENV', Object.keys(asked.env).join(','))
    // T7.10b round 13 (T7.0e round 3): the stand-ins' own proofs of this step's means (harness variables no script reads):
    // the apply-recorder's life (`applyLives`, every twin), whether a started app's standard output took a write
    // (`bash.stdout`), and how each function the case exports as BASH_FUNC_<name>%% reached it.
    this.lives = ev.applyLives === undefined ? null : Number(/^(\d+)s$/.exec(ev.applyLives)?.[1] ?? 'NaN')
    if (this.lives !== null) {
      if (!(this.lives >= 1)) throw new Error(`applyLives ${ev.applyLives}: not <n>s`)
      envSet(env, 'HRH_APPLIVE', String(this.lives))
    }
    this.stdoutKind = this.twin !== 'cmd' && !this.journal ? ev.bash?.stdout ?? null : null
    if (this.stdoutKind !== null) envSet(env, 'HRH_OUTCHECK', '1')
    this.fnChecks = this.twin === 'cmd' ? [] : Object.keys(ev.env ?? {}).flatMap((k) => /^BASH_FUNC_([A-Za-z_][A-Za-z0-9_]*)%%$/.exec(k)?.[1] ?? [])
    if (this.fnChecks.length > 0) envSet(env, 'HRH_FNCHECK', this.fnChecks.join(' '))
    this.relativeStart = this.twin !== 'cmd' && !this.journal && ev.bash?.byRelativePath === true
    // T7.10b round 14 (T7.0e round 4): a pty session the start file leads (`bash.sessionLeader`), and the witness of the
    // script's own bash as it starts (the harness's BASH_ENV, bashWitness): an inherited SHELLOPTS reached it, and with
    // `bash.sessionLeader` it led the session.
    this.sessionLeader = this.twin !== 'cmd' && !this.journal && ev.bash?.sessionLeader === true
    this.bashWitness(ev, env)
    this.computeBashRoot(ev, env)
    if (!this.journal) this.listed = this.listedApps(before)
    this.pickOrder = x.pick ? this.listingOrder(x.pick.oneOf.map((p) => this.p(p))) : null
    // The .command's unpack cache as this start finds it (one HOME per case: a later step meets an earlier one's cache).
    const caches = join(this.home, 'Library', 'Caches', 'HilbertRaum')
    this.cachesBefore = new Set(fs.existsSync(caches) ? fs.readdirSync(caches) : [])
    this.createdHolds = []
    this.holdNotes = []
    this.paused = this.replacesAtPause(ev) ? { decoy: null } : null
    await this.applyEvent(ev, env)
    // T7.15 `beforeLock`: the hold's means, set up before the spawn (after applyEvent, which clears the bash stubs).
    this.lockSnap = null
    const lockHold = ev.beforeLock ? await this.prepareBeforeLock(env) : null
    // T7.10b round 16 (T7.8a review M-2): a start-file row's start folder as it stands right before the start; what it
    // holds afterwards that it did not hold here fails the row (judgeStartFolder).
    const startFolder = this.journal ? null : this.startFolderNow(ev)
    const t0 = Date.now()
    this.runStart = t0
    // `event.instances` (T7.0c, bash): the script started two or three times, one event; each instance knows its number
    // only for the harness's stubs (HRH_INSTANCE), which no script reads.
    const instances = ev.instances ?? 1
    const all: Spawned[] = []
    for (let i = 1; i <= instances; i++) {
      const own = { ...env }
      if (instances > 1) envSet(own, 'HRH_INSTANCE', String(i))
      all.push(this.journal && !this.jointStart(ev) ? this.spawnApply(ev, own) : this.spawnStart(ev, own))
    }
    const s = all[0]
    this.scriptPid = s.pid
    this.script = s
    for (const f of this.afterSpawn.splice(0)) f()
    if (lockHold && ev.beforeLock) await this.holdBeforeLock(s, ev.beforeLock, lockHold, before)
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
      // T7.0e round 2 (M-2): the start file replaced while it waits at its pause, then the key; all within the row's
      // budget counted from the spawn.
      if (this.paused) await this.replaceAtPause(s, t0)
      exit = await waitExit(s, this.paused ? Math.max(1_000, this.hn.opts.childMs - (Date.now() - t0)) : this.hn.opts.childMs)
      // T7.10b round 13 (T7.0e round 3, PA-1): the moment the start file is seen ended, the apply-recorder it started
      // must still live (its end marker not yet there).
      if (this.lives !== null) {
        const ended = this.livedMarkers()
        if (ended.length > 0) this.problems.push(`applyLives: the start file ended ${Date.now() - t0} ms after its spawn, after the resume it started had lived its ${this.lives} s and ended (${ended.join(', ')}): the start waited for the resume`)
      }
      // T7.10b round 14 (T7.0e round 4): script(1) has ended, so the start file that led its session must have ended
      // too (its terminal hung up then); the apply-recorder's life above is judged from this same moment.
      if (this.sessionLeader && exit !== 'timeout') {
        const leader = ptyLeads(this.ptyProof())
        if (leader !== null && isAlive(leader)) this.problems.push(`bash.sessionLeader: the start file (pid ${leader}), its session's leader, still ran when script(1) ended`)
      }
      if (exit === 'timeout') this.problems.push(`the script did not end within ${this.hn.opts.childMs} ms (killed)`)
      for (const [i, other] of all.slice(1).entries()) {
        const e = await waitExit(other, this.hn.opts.childMs)
        if (e === 'timeout') this.problems.push(`instance ${i + 2} did not end within ${this.hn.opts.childMs} ms (killed)`)
        this.note(`instance ${i + 2}: exit ${String(e)}`)
      }
    }
    const elapsed = Date.now() - t0
    this.runEnd = Date.now()
    this.note(`step ${index + 1}: ${s.what}${instances > 1 ? ` (${instances} instances)` : ''}, exit ${String(exit)}, ${elapsed} ms`)
    // PR-7a CI round 1 (M2): the dead pipe's own setup check (DEAD_PIPE_SH) ended the spawn before the start file ran.
    if (this.stdoutKind === 'dead-pipe' && exit === DEAD_PIPE_UNSET) this.problems.push(`bash.stdout dead-pipe: fd 1 was no pipe once the dead pipe was set up, so the start file never ran (exit ${DEAD_PIPE_UNSET}; the means did not take)`)
    // T7.10b round 15 (T7.0e round 5, m-1): `cmd.delayedExpansion`'s proof (spawnStart): the start's output landed under
    // the name only delayed expansion gives its redirection, and not under the name as written.
    if (this.twin === 'cmd' && !this.journal && ev.cmd?.delayedExpansion === true) {
      const literal = fs.existsSync(join(this.dir, DX_LITERAL))
      if (literal || !fs.existsSync(this.outFile())) this.problems.push(`cmd.delayedExpansion: the start file's cmd did not run with delayed expansion on: its output went ${literal ? `to the name as written, ${DX_LITERAL}` : 'nowhere the harness can find'} (the means did not take)`)
    }
    // A hold taken when the file appears proves something only if it was taken before the script's rename (T7.0c).
    // One not taken is judged by the drive the run left (classifyMissedHolds, once the end is read).
    const missed: { rel: string; target: string | null; seen: boolean }[] = []
    for (const ch of this.createdHolds) {
      await ch.stop()
      if ((await ch.took) === null) missed.push({ rel: ch.rel, target: ch.target, seen: await ch.seen })
    }
    if (ev.sync && fs.existsSync(join(this.dir, 'sync.nomeet'))) this.skipped ??= `no meeting: the two instances did not both ask for ${ev.sync.path} within 5 s (event.sync)`
    // #1156: the put-back's means took only when no wait ran out and the caught owner went back; else the run proves
    // nothing about the two starts, and the row fails (never a skip: every step of the schedule is the script's own).
    if (ev.sync?.op === 'put-back') {
      const at = (f: string): string => join(this.dir, `sync.${f}`)
      if (fs.existsSync(at('missed'))) this.problems.push(`event.sync put-back: ${fs.readFileSync(at('missed'), 'utf8').trim()} never came within ${this.syncWaitS()} s: the starts were not held where the case says (the means did not take)`)
      else if (!fs.existsSync(at('2.putback'))) this.problems.push('event.sync put-back: instance 2 put no caught owner back (the means did not take)')
    }
    await Promise.all(this.holdNotes)
    let records: StartRecord[]
    if (this.jointStart(ev)) {
      // A joint row (T7.13): the start file has handed over and ended; the resume it started runs on. The run's processes
      // (the resume and what it starts) are waited for before anything the event set up ends, so a cross-os row's live
      // process lives through the whole apply, and must still live now. The apply starts the app after the start file
      // has ended: no write-open of a stand-in while a process of the run lives (RunRef `lateStarts`).
      // #1111: three such rows were judged the moment the start file had ended, with nothing in their logs about the
      // apply. A cmd row whose end has no updates/applying is therefore not judged while that folder stands (the apply
      // removes it in its last line, record 5.5 "The new app's start"), whatever the process watch shows, within the
      // same bound; and what the hand-over left is logged at the start file's end and again once the run has settled.
      // That last line starts the app after it has removed the folder: where the end has an app's start, the row owes
      // that start's record as well, or a look that fell between the two would read the stand-in images as free and
      // judge "0 starts". A row whose end has no start owes none. Neither is owed for ever: with no process of the run
      // shown alive for the harness's own wait the settle gives the state up and the row is judged as it stands, so a
      // resume that is dead fails after that wait (45 s a row on CI), with its log, not after the whole child budget.
      const goes = this.twin === 'cmd' && exit === 0 && Object.entries(x.after?.paths ?? {}).some(([k, v]) => this.p(k) === 'updates/applying' && v.absent === true)
      const want = goes ? this.startedOf(x) : null
      const starts = want !== null && want.apply === undefined
      const owes = goes
        ? (): string | null => {
            if (fs.existsSync(this.abs('updates/applying'))) return APPLYING_STANDS
            if (starts && !fs.readdirSync(this.rec).some((f) => /^start-\d+-.*\.json$/.test(f))) return "the app's start, which follows the folder's removal in that line, has left no record yet"
            return null
          }
        : undefined
      this.note(`the hand-over at the start file's end: ${this.handOver(before)}`)
      records = await this.collectStarts(true, owes)
      this.note(`the hand-over once the run had settled: ${this.handOver(before)}`)
      if (this.jointLivePid !== null && !isAlive(this.jointLivePid)) this.problems.push(`harness: the cross-os row's live process ${this.jointLivePid} (handoff.txt's pid) had ended before the run did: the row proves nothing about a live pid`)
      await this.hn.cleanup()
    } else {
      // PR-7a CI round 1 (U1): the case's live app lived through the run (liveApp), judged before cleanup ends it.
      this.judgeLiveApps()
      // Everything the event set up ends before the drive is read: holds, access rules, modes, helper processes.
      await this.hn.cleanup()
      records = await this.collectStarts()
    }
    // T7.10b round 13: the apply-recorder lived its time and ended (proof the means took: HRH_APPLIVE reached it).
    if (this.lives !== null && this.livedMarkers().length !== 1) this.problems.push(`applyLives: ${this.livedMarkers().length} end markers of the apply-recorder after the run (exactly 1 expected: it lives ${this.lives} s once it has recorded, then marks its end)`)
    // A cmd park is judged as it was at the moment it matched, before its hold was released (waitParked).
    const after = parked?.after ?? this.snap()
    this.classifyMissedHolds(missed, before, after)
    if (this.jointStart(ev)) {
      // A joint row (T7.13): the case's end but its `exit` (the apply's, which no one is handed), then the start file's own
      // part of rule 1 (start-file-cases r1-first-resume): nothing printed, exit 0.
      await this.judge({ ...x, exit: undefined }, before, after, records, exit, elapsed)
      this.judgeJointStart(exit)
    } else await this.judge(x, before, after, parked?.records ?? records, exit, elapsed, false, this.lockSnap)
    this.judgeDutyEnd(x, ev, this.lockSnap ?? before, before, after, parked?.records ?? records)
    this.judgeMeans(parked?.records ?? records)
    this.judgeFaultCounts()
    this.judgeDecoy(after)
    if (startFolder !== null) this.judgeStartFolder(startFolder)
  }

  /**
   * A `when: created` hold the run never met (T7.0c), judged by the drive the run left, never by whether the opener
   * happened to see the name in the milliseconds it stood (PR-7a exit review L-2, the orchestrator's follow-up): the held
   * name still there, or its rename target (heldTarget, schema.md) made or replaced by the run (absent before, or another
   * file or other bytes after), means the script wrote it and renamed it before the hold landed: taken too late, skipped
   * and counted (run() excuses only the held file's own problems). Neither means the script never wrote it: a fault of
   * the script, since a case holds a name the run writes on the case's way, so the row fails. What the opener saw is
   * logged beside the verdict, as evidence only.
   */
  private classifyMissedHolds(missed: readonly { rel: string; target: string | null; seen: boolean }[], before: Snapshot, after: Snapshot): void {
    for (const m of missed) {
      const b = m.target === null ? undefined : before.nodes.get(m.target)
      const a = m.target === null ? undefined : after.nodes.get(m.target)
      const made = a !== undefined && (b === undefined || b.ino !== a.ino || b.sum !== a.sum)
      const left = after.nodes.has(m.rel)
      this.note(`the hold on ${m.rel} was not taken; after the run the name is ${left ? 'there' : 'gone'} and ${m.target === null ? 'it has no rename target' : `${m.target} is ${made ? 'made or replaced by the run' : a ? 'as it was before' : 'absent'}`}; the opener ${m.seen ? 'saw' : 'never saw'} the name (evidence only)`)
      if (left || made) {
        this.skipped ??= `the hold on ${m.rel} was not taken before the script renamed it (when: created; ${left ? 'the name is still there' : `${m.target} was written by the run`}): the run met no hold`
        this.lateHolds.push(m.rel)
      } else this.problems.push(`held: the hold on ${m.rel} was never taken: the script never wrote that name (when: created; neither it nor ${m.target ?? 'a rename target'} was written by the run), which the case's way writes`)
    }
  }

  /** This step's `applyLives` in seconds (null: none; T7.10b round 13). */
  private lives: number | null = null
  /** This step's `bash.stdout` (null: the start's output is the harness's file). */
  private stdoutKind: 'closed' | 'full' | 'dead-pipe' | null = null
  /** The functions this step's env exports as BASH_FUNC_<name>%% (bash twins). */
  private fnChecks: string[] = []
  /** This step starts the start file by a relative path from the root's parent (`bash.byRelativePath`). */
  private relativeStart = false
  /** This step starts the start file as the first process of a session on a pty (`bash.sessionLeader`; round 14). */
  private sessionLeader = false
  /** The options this step's inherited SHELLOPTS names, which the script's bash must have as it starts (round 14). */
  private optsWanted: string[] = []
  /** This step's BASH_ENV witness is set (bashWitness): its records are judged (round 14). */
  private witnessed = false

  /** The witness's records of the script's own bash as it started: its process number and its SHELLOPTS (bashWitness). */
  private witnessRecords(): { pid: number; opts: string }[] {
    let text = ''
    try {
      text = fs.readFileSync(join(this.rec, 'bash-start.txt'), 'utf8')
    } catch {
      return []
    }
    return text
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const sp = l.indexOf(' ')
        return { pid: Number(sp < 0 ? l : l.slice(0, sp)), opts: sp < 0 ? '' : l.slice(sp + 1) }
      })
  }

  /** What PTY_PROOF_SH recorded of the process that became the start file ('' when nothing). */
  private ptyProof(): string {
    try {
      return fs.readFileSync(join(this.rec, 'pty-session.txt'), 'utf8')
    } catch {
      return ''
    }
  }

  /** The script this step's bash rows run: the start file, or apply.sh (journal-states). */
  private witnessedName(): string {
    return this.journal ? 'apply.sh' : this.scriptName
  }

  /**
   * T7.10b round 14 (T7.0e round 4): a witness of the script's own bash as it starts, a BASH_ENV file of the harness's
   * own, which a non-interactive bash reads as it starts, before the script's first line. It appends `<pid> <SHELLOPTS>`
   * for the bash whose $0 names the script (the start file, or apply.sh) and writes nothing for any other bash (the
   * stand-ins, the harness's own helpers). It serves two proofs (judgeMeans):
   * - R2-m4: an inherited SHELLOPTS (the step's `env`, a bash twin) reached the script's bash: every option the case
   *   names is among its options. bash holds SHELLOPTS read-only, so a prefix assignment of it inside a bash script never
   *   reaches a child, while the spawn's environment does (measured in WSL, bash 5.2). bash in POSIX mode reads no
   *   BASH_ENV, so a step that also inherits POSIXLY_CORRECT, or whose SHELLOPTS names posix, has no such proof: the run
   *   log says so (one journal case, env-bash-shell-options);
   * - R2-m5 (a): with `bash.sessionLeader` the start file's bash is the very process that led the pty session
   *   (PTY_PROOF_SH's record names the same process), so the start file, not a shell around it, was the leader.
   * PR-7a CI round 1 (M1): bash 5.2 sets $0 to the script's name while it reads BASH_ENV (its NEWS, item p); an older
   * bash (macOS's /bin/bash 3.2) leaves bash's own name there (`/bin/bash`, `bash`). Where $0 is bash's own name the
   * witness reads the process's own command line (`ps -ww -o "args="`: quoted, since an inherited `keyword` option would
   * move an unquoted `args=` into ps's environment) and matches the script's name in it as a word or after a /; never for a
   * `bash -c` (BASH_EXECUTION_STRING set: no script file; its $0 is the name after the command, or bash's own when none is
   * given, on 5.2 too, measured in WSL); it sets no shell variable (it runs in the script's own shell), and for any other
   * bash it still writes nothing.
   */
  private bashWitness(ev: CaseEvent, env: Record<string, string>): void {
    this.optsWanted = []
    this.witnessed = false
    if (this.twin === 'cmd') return
    const so = ev.env?.SHELLOPTS
    let wanted = so === undefined ? [] : so.split(':').filter(Boolean)
    if (so !== undefined && (ev.env?.POSIXLY_CORRECT !== undefined || wanted.includes('posix'))) {
      this.note('SHELLOPTS: not proven to reach the script (POSIX mode, which POSIXLY_CORRECT or posix gives, reads no BASH_ENV)')
      wanted = []
    }
    if (wanted.length === 0 && !this.sessionLeader) return
    const name = this.witnessedName()
    const rec = this.bashPwd(this.rec)
    if (name.includes("'") || rec.includes("'")) throw new Error(`the bash start witness cannot quote ${JSON.stringify(name)} or ${JSON.stringify(rec)}`)
    const file = join(this.dir, 'bash-env.sh')
    fs.writeFileSync(
      file,
      [
        "# The harness's own BASH_ENV (T7.10b round 14; no script reads it): the script's bash as it starts, its options.",
        '# $0 ends in the script\'s name after a / (or, under Git Bash, after the \\ of a Windows path).',
        '# Before bash 5.2 $0 there is bash\'s own name: then the name is matched in the process\'s own command line.',
        'case $0 in',
        `  '${name}'|*/'${name}'|*\\\\'${name}') printf '%s\\n' "$$ \${SHELLOPTS-}" 2>/dev/null >> '${rec}/bash-start.txt' || : ;;`,
        `  bash|*/bash|-bash) if [ -z "\${BASH_EXECUTION_STRING+x}" ]; then case " $(command -p ps -ww -o "args=" -p $$ 2>/dev/null) " in *' ${name} '*|*'/${name} '*) printf '%s\\n' "$$ \${SHELLOPTS-}" 2>/dev/null >> '${rec}/bash-start.txt' || : ;; esac; fi ;;`,
        'esac',
        ''
      ].join('\n')
    )
    envSet(env, 'BASH_ENV', `${this.bashPwd(this.dir)}/bash-env.sh`)
    this.optsWanted = wanted
    this.witnessed = true
  }

  /** The apply-recorder's end markers in the record folder (`applyLives`). */
  private livedMarkers(): string[] {
    return fs.readdirSync(this.rec).filter((f) => /^apply-\d+\.lived$/.test(f))
  }

  /**
   * T7.10b round 13 (T7.0e round 3): each means of the step proves itself on what started, so a means that did not take
   * fails the row (never a pass): every app the start file started found its standard output unwritable (`bash.stdout`),
   * ran in the root's parent (`bash.byRelativePath`: the start's own working folder, which the start file never leaves),
   * and found each function the case exports (BASH_FUNC_<name>%%) as a function. A row whose expected end starts no app
   * has nothing to prove it by: the lint keeps these keys to rows that start one.
   */
  private judgeMeans(records: StartRecord[]): void {
    // T7.10b round 14 (T7.0e round 4): the inherited SHELLOPTS reached the script's own bash, and the start file's own
    // bash led a session on a pty (bashWitness, PTY_PROOF_SH). Neither needs an app to have started.
    const name = this.witnessedName()
    const seen = this.witnessed ? this.witnessRecords() : []
    for (const w of seen) this.note(`the bash of ${name} (pid ${w.pid}) started with the options ${w.opts || '(none)'} (the harness's BASH_ENV)`)
    if (this.witnessed && seen.length === 0) this.problems.push(`no bash of ${name} recorded its start (the harness's BASH_ENV), so the step's means (an inherited SHELLOPTS, bash.sessionLeader) are not shown to have reached it (the means did not take)`)
    if (this.optsWanted.length > 0) {
      for (const w of seen) {
        const missing = this.optsWanted.filter((o) => !w.opts.split(':').includes(o))
        if (missing.length > 0) this.problems.push(`SHELLOPTS: the bash of ${name} (pid ${w.pid}) started with ${show(w.opts || '(no options)')}, without ${missing.join(', ')} (the means did not take)`)
      }
    }
    if (this.sessionLeader) {
      const said = this.ptyProof().trim()
      this.note(`bash.sessionLeader: the process script(1)'s shell made the start file (ps pid sid pgid tpgid tty): ${said.replace(/\s+/g, ' ') || '(nothing recorded)'}`)
      const leader = ptyLeads(said)
      if (leader === null) this.problems.push(`bash.sessionLeader: the process that became the start file was no session's leader on a terminal (ps: ${show(said || '(nothing recorded)')}; the means did not take)`)
      else if (seen.length > 0 && !seen.some((w) => w.pid === leader)) this.problems.push(`bash.sessionLeader: the start file's bash (pid ${seen.map((w) => w.pid).join(', ')}) is not the session's leader (pid ${leader}; the means did not take)`)
    }
    const apps = records.filter((r) => r.kind === 'app')
    if (this.stdoutKind === null && !this.relativeStart && this.fnChecks.length === 0) return
    if (apps.length === 0) this.problems.push('means: no app started, so the step\'s means (bash.stdout, bash.byRelativePath, an exported function) proved nothing')
    for (const r of apps) {
      // PR-7a CI round 1 (M2): with what the write met (the recorder's status and fd 1), so a failure says why.
      const met = r.stdoutStatus === undefined ? 'its write unrecorded' : `its write's subshell ${r.stdoutStatus > 128 ? `ended by signal ${r.stdoutStatus - 128}` : `exited ${r.stdoutStatus}`}`
      if (this.stdoutKind !== null && r.stdout !== 'unwritable') this.problems.push(`bash.stdout ${this.stdoutKind}: the started app found its standard output ${r.stdout ?? 'unrecorded'} (the means did not take; ${met}, fd 1 ${r.stdoutPipe === undefined ? 'unrecorded' : r.stdoutPipe ? 'a pipe' : 'no pipe'})`)
      if (this.relativeStart && !this.samePath(r.cwdP ?? r.cwd, dirname(this.root)) && !this.samePath(r.cwd, dirname(this.root))) this.problems.push(`bash.byRelativePath: the started app ran in ${show(r.cwd)}, not the root's parent (the means did not take)`)
      for (const n of this.fnChecks) if (r.fns?.[n] !== 'function') this.problems.push(`an exported function ${n}: the started app found ${n} as ${show(r.fns?.[n] ?? 'unrecorded')}, not a function (the means did not take)`)
    }
  }

  /**
   * T7.10b round 16 (T7.8a review M-1; journal-states/schema.md `times`): a fault with `times` must have failed the
   * operation that many times. Its stub counts each call it fails (up to `times`) in a file outside the drive; a count
   * below `times` after the step means the script tried the operation fewer times than the case says, or not through the
   * stub (a move made past `mv` found on PATH), and the row proved no retry: it fails, as a means that did not take.
   * The stub never fails a call beyond `times`, so the count is at most `times`.
   */
  private judgeFaultCounts(): void {
    for (const c of this.countedFaults) {
      let text = ''
      try {
        text = fs.readFileSync(c.file, 'utf8').trim()
      } catch {
        text = ''
      }
      const n = /^\d+$/.test(text) ? Number(text) : 0
      this.note(`faults: ${c.what} failed ${n} of its ${c.times} times (the stub's count)`)
      if (n < c.times) this.problems.push(`faults: ${c.what} (times ${c.times}) failed ${n} time${n === 1 ? '' : 's'}: the script met the stub fewer times than the case says, or made the operation past it (the means did not take)`)
    }
  }

  /**
   * T7.10b round 16 (T7.8a review M-2; start-file-cases/schema.md "The expected end", its last paragraph): the folder a
   * start-file row's start file is started from, and the names it holds right before the start. That is the run's own
   * `cwd` folder (made empty, and nothing of the harness's is ever written there), or with `bash.byRelativePath` the
   * drive root's parent, the run's own folder.
   */
  private startFolderNow(ev: CaseEvent): { dir: string; names: Set<string> } {
    const dir = this.twin !== 'cmd' && ev.bash?.byRelativePath === true ? dirname(this.root) : this.cwdDir
    return { dir, names: new Set(fs.readdirSync(dir)) }
  }

  /**
   * The start folder holds nothing new afterwards (startFolderNow): a start file writes no file where it was started
   * from. In the run's own folder (`bash.byRelativePath`) the harness itself makes two entries during a step, left aside
   * by name: its capture of the start's output (`outFile`) and the dead pipe of `bash.stdout: dead-pipe` (removed before
   * the start, DEAD_PIPE_SH). Nothing else of the harness's is made there once the step's event is set up.
   */
  private judgeStartFolder(before: { dir: string; names: Set<string> }): void {
    const own = before.dir === this.dir ? new Set([basename(this.outFile()), 'dead-pipe']) : new Set<string>()
    let now: string[]
    try {
      now = fs.readdirSync(before.dir)
    } catch (e) {
      this.problems.push(`start folder: ${show(before.dir)} could not be read afterwards: ${(e as Error).message}`)
      return
    }
    const fresh = now.filter((n) => !before.names.has(n) && !own.has(n)).sort()
    const where = before.dir === this.cwdDir ? 'the folder the start file was started from' : "the drive root's parent, the folder the start file was started from"
    if (fresh.length > 0) this.problems.push(`start folder: ${where} holds ${JSON.stringify(fresh)} afterwards, which it did not hold before the start`)
  }

  /**
   * T7.10b round 16 (T7.8a review M-2; start-file-cases/schema.md "The expected end", its last paragraph, the
   * orchestrator's ruling of 2026-12-05): every path of the drive afterwards that was not on it before the start must be
   * named by a key of the expected end, else the row fails. Named: each path `paths` names, whatever it expects there
   * (for `is` of an `app-folder` stand-in also the folder's own `Contents/MacOS/<name>` and the folders between); an
   * `only` folder and each name it lists; what `unstated` or `mayExist` names, and below it; `updates/update.log` where
   * `log` holds a line, `updates/last-result.txt` where `lastResult` does; `pick`'s entry at the root, and below it what
   * lay below its source before. A named path names the folders it lies in. Everything the harness and its stand-ins
   * write lies outside the drive (their records, the `.command`'s unpack cache in the scratch HOME), so nothing of the
   * drive is left aside by a wildcard. A path the drive held before is `rest`'s, `paths`'s and `only`'s, as it was.
   */
  private judgeNewPaths(x: Expect, before: Snapshot, after: Snapshot, pickedRel: string | null, pickedFrom: string | null): void {
    const a = x.after ?? {}
    const named = new Set<string>()
    const name = (rel: string): void => {
      for (let p = rel; p !== '' && p !== '.'; p = posix.dirname(p)) named.add(p)
    }
    for (const [p, e] of Object.entries(a.paths ?? {})) {
      const rel = this.p(p)
      name(rel)
      if (e.is !== undefined && this.standSpec(e.is).kind === 'app-folder') name(relative(this.root, this.appFolderBinary(this.abs(rel))).split(sep).join('/'))
    }
    for (const [d, names] of Object.entries(a.only ?? {})) {
      const dir = this.p(d)
      if (dir !== '') name(dir)
      for (const n of names) name(dir === '' ? this.p(n) : `${dir}/${this.p(n)}`)
    }
    const logged = Array.isArray(x.log) ? x.log.length > 0 : x.log !== undefined
    if (logged) name('updates/update.log')
    if ((x.lastResult ?? []).length > 0) name('updates/last-result.txt')
    if (pickedRel !== null && pickedFrom !== null) {
      name(pickedRel)
      for (const r of before.nodes.keys()) if (r.startsWith(`${pickedFrom}/`)) name(`${pickedRel}/${r.slice(pickedFrom.length + 1)}`)
    }
    const aside = [...(a.unstated ?? []), ...(a.mayExist ?? [])].map((p) => this.p(p))
    const fresh = [...after.nodes.entries()].filter(([rel]) => !before.nodes.has(rel) && !named.has(rel) && !aside.some((p) => rel === p || rel.startsWith(`${p}/`)))
    if (fresh.length > 0) this.problems.push(`new: ${fresh.map(([rel, n]) => `${rel} (a ${n.kind})`).join(', ')} not on the drive before the start, and no key of the case names ${fresh.length === 1 ? 'it' : 'them'}`)
  }

  /** When this step's script was started (the Windows process watch counts only processes made since). */
  private runStart = 0
  /** When this step's script was seen ended (T7.10b round 13: a bash start file's logged time lies between the two). */
  private runEnd = 0

  // --- replaced while it waits (T7.0e round 2, M-2) ----------------------------------------------------------------------

  /** This step's start file is replaced while it waits at its pause: the cmd twin of a start-file case (schema.md "The event"). */
  private replacesAtPause(ev: CaseEvent): boolean {
    return !this.journal && this.twin === 'cmd' && ev.cmd?.replaceAtPause === true
  }

  /** This step's `cmd.replaceAtPause` (null: not this step's kind); `decoy`, once it replaced the start file. */
  private paused: { decoy: Buffer | null } | null = null

  /**
   * Record 5.6 "Every path ends in one parsed block", as schema.md's `cmd.replaceAtPause` makes it: waits, within the
   * row's budget from the spawn, until the start's output ends in cmd's pause prompt (`_pausePrompt`, the prompt as
   * this console form prints it) while the start still runs; then replaces the start file by one rename with the decoy
   * (written beside it first), sends one key and closes stdin. A start that ends first, or no prompt within the budget,
   * fails the row; a rename that still fails after DECOY_RENAME_MS (a file another process holds without delete sharing)
   * is the harness's error (it throws: a `harness:` problem, never a pass). Stdin is closed on every path.
   */
  private async replaceAtPause(s: Spawned, t0: number): Promise<void> {
    const stdin = s.child.stdin
    stdin?.on('error', () => undefined)
    try {
      const prompt = await this.hn._pausePrompt()
      if (prompt.length === 0) throw new Error("replaceAtPause: cmd's pause prompt read as no bytes (the calibration)")
      const out = this.outFile()
      const atPrompt = (): boolean => {
        let b: Buffer
        try {
          b = fs.readFileSync(out)
        } catch {
          return false
        }
        return b.length >= prompt.length && b.subarray(b.length - prompt.length).equals(prompt)
      }
      const budget = Math.max(0, this.hn.opts.childMs - (Date.now() - t0))
      await pollUntil(() => s.code !== undefined || atPrompt(), budget)
      if (s.code !== undefined) {
        this.problems.push(`replaceAtPause: the start ended (exit ${String(s.code)}) before its output ended in cmd's pause prompt (the case's printed holds a pause)`)
        return
      }
      if (!atPrompt()) {
        this.problems.push(`replaceAtPause: no pause prompt at the end of the start's output within ${budget} ms`)
        return
      }
      const waited = Date.now() - t0
      const sf = join(this.root, this.scriptName)
      const size = fs.statSync(sf).size
      const decoy = decoyFor(size)
      const tmp = `${sf}.hrh-decoy`
      fs.writeFileSync(tmp, decoy)
      const end = Date.now() + DECOY_RENAME_MS
      let tries = 0
      for (;;) {
        tries++
        try {
          fs.renameSync(tmp, sf)
          break
        } catch (e) {
          if (Date.now() < end) {
            await nap(50)
            continue
          }
          fs.rmSync(tmp, { force: true })
          throw new Error(`replaceAtPause: the decoy's rename over ${this.scriptName} failed for ${DECOY_RENAME_MS} ms (${tries} tries): ${(e as Error).message}`)
        }
      }
      if (this.paused) this.paused.decoy = decoy
      this.note(`replaceAtPause: the prompt ${waited} ms after the spawn; ${this.scriptName} (${size} bytes) replaced by one rename${tries > 1 ? ` (${tries} tries)` : ''} with the decoy (${decoy.length} bytes); one key sent`)
      stdin?.write('\r')
    } finally {
      stdin?.end()
    }
  }

  /**
   * The two rules `cmd.replaceAtPause` adds to the case's end (schema.md): the start file holds the decoy's bytes (the
   * replacement happened) and the decoy's marker is absent (no line of the decoy was read). `rest` leaves the start file
   * to this (judgeAfter).
   */
  private judgeDecoy(after: Snapshot): void {
    if (!this.paused) return
    const rel = this.scriptName
    const b = after.bytes.get(rel)
    if (this.paused.decoy === null) this.problems.push(`replaceAtPause: ${rel} was never replaced by the decoy`)
    else if (!b || !b.equals(this.paused.decoy)) this.problems.push(`replaceAtPause: ${rel} does not hold the decoy's bytes afterwards${b ? ` (${b.length} bytes)` : ' (missing)'}`)
    const m = after.nodes.get(DECOY_MARKER)
    if (m) {
      const text = after.bytes.get(DECOY_MARKER)
      this.problems.push(`replaceAtPause: the decoy's marker ${DECOY_MARKER} exists (${m.size} bytes${text ? `, ${text.toString('latin1').split('\r\n').filter(Boolean).length} lines` : ''}): the start file read on in the file that replaced it, after its pause`)
    }
  }

  /** Why this run proves nothing (Harness.run reports the row skipped and counted), else null. */
  skipped: string | null = null
  /** The `when: created` holds taken too late (the name seen, renamed first): only problems naming them are excused. */
  lateHolds: string[] = []

  /** The environment the twin's spawn gives the script (record 5.4 "Environment" for the hand-off; unfiltered otherwise). */
  private envFor(ev: CaseEvent): Record<string, string> {
    const env: Record<string, string> = {}
    // A joint row's start file inherits a double-click's environment, unfiltered, as a start-file row's does (T7.13).
    const handoff = this.journal && ev.start !== 'rule1' && !this.jointStart(ev)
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
    // T7.0d `before.home`: HOME names the scratch home (as `given` says); an `env` or `unsetEnv` for HOME, below, wins.
    if (this.homeValue !== null) envSet(env, 'HOME', this.homeValue)
    // T7.0d's `{root}` rule (schema.md "The drive before"): rule 1's start file `cd`s to the working folder in a subshell
    // before it starts the script, so the script inherits a PWD naming that folder as it was spelled (through a link: the
    // link). The hand-off sets the working folder alone and passes the PWD it inherited, which names another folder, so
    // the script's shell takes its physical path.
    if (this.journal && ev.start === 'rule1' && (this.twin === 'sh' || this.twin === 'command')) envSet(env, 'PWD', this.startCwd(ev))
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
    this.countedFaults = []
    const holds: HoldSpec[] = []
    const held = [...(ev.held ?? []), ...(cmd ? ev.cmd?.held ?? [] : [])]
    // A timed hold (`until: delay` or `<n>s`) is released by the harness's own clock from its start: the spawn, or for
    // `when: created` the moment the file was taken (T7.0c).
    const timed = new Map<number, HoldSpec[]>()
    for (const hd of held) {
      if (!cmd) continue
      const spec: HoldSpec = { path: this.heldAbs(hd.path), mode: 'Open', access: 'Read', share: SHARE_OF_HELD[hd.share] }
      const ms = holdMs(hd.until)
      // `until: end` (null) keeps a created hold to the run's end (T7.10b review m-2), released with the event's cleanup.
      if (hd.when === 'created') await this.createdHold(hd, spec, ms)
      else if (ms === null) holds.push(spec)
      else timed.set(ms, [...(timed.get(ms) ?? []), spec])
    }
    const bashFaults = cmd ? [] : ev.bash?.faults ?? []
    const faults = [...(ev.faults ?? []), ...bashFaults]
    const mvFail: StubFault[] = []
    const rmFail: StubFault[] = []
    const cpFail: StubFault[] = []
    // T7.0e S6 and S7 (T7.10b round 10): the files whose mode change fails (chmod's stub), the programs not found.
    const modeFail: string[] = []
    const noProgram: string[] = []
    // T7.10b round 13 (T7.0e round 3, m-6): the files that cannot be read.
    const unreadable: string[] = []
    const placeOf = (f: Fault): StubFault => ({ from: this.p(f.from ?? ''), to: f.to === undefined ? undefined : this.p(f.to), times: f.times, stores: f.stores })
    for (const f of faults) {
      const target = (rel: string): string => this.abs(this.p(rel))
      // A refused store is made only by cp's stub; a redirection, and cmd's built-in copy, need a means no host has
      // (`needs: write-refusal`, skipped before this; T7.0c).
      if (f.stores !== undefined && (cmd || f.op !== 'copy')) throw new Error(NO_WRITE_REFUSAL)
      if (cmd && f.times !== undefined) throw new Error('faults[].times is a bash stub; cmd\'s "for a moment" is a hold until: delay')
      if (cmd && (f.op === 'mode' || f.op === 'no-program')) throw new Error(`a ${f.op} fault is a bash stub (T7.0e S6, S7); cmd has no such means`)
      if (cmd && f.op === 'unreadable') throw new Error('an unreadable fault is a file mode (T7.0e round 3); cmd has no such means here')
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
        else if (f.op === 'delete') rmFail.push({ from: this.p(f.path ?? ''), times: f.times })
        else if (f.op === 'copy') cpFail.push(placeOf(f))
        else if (f.op === 'write' || f.op === 'append') this.hn._chmodFor(target(f.path ?? ''), 0o444, 0o644)
        // T7.10b round 7 (T7.4b STOP-3): on NTFS (Git Bash) a folder's mode denies nothing, so the same access rule as
        // cmd's denies adding a file or folder there.
        else if (f.op === 'create') this.hn._denyCreate(target(f.in ?? ''))
        else if (f.op === 'mode') modeFail.push(this.p(f.path ?? ''))
        else if (f.op === 'no-program') noProgram.push(f.program ?? '')
        else if (f.op === 'unreadable') unreadable.push(target(f.path ?? ''))
      }
    }
    // T7.10b round 13 (T7.0e round 3, m-6): after the other faults (a `write` fault's 0444 first), every read bit off, the
    // file's mode as it then stood restored at cleanup, before the drive is read. The harness, this same user, must then
    // fail to read it: else the means did not take (a harness failure, never a pass).
    for (const abs of unreadable) {
      const mode = fs.statSync(abs).mode & 0o7777
      this.hn._chmodFor(abs, mode & ~0o444, mode)
      let read = true
      try {
        fs.readFileSync(abs)
      } catch {
        read = false
      }
      if (read) throw new Error(`unreadable: ${relative(this.root, abs)} can still be read after its mode change to ${(mode & ~0o444).toString(8)}: the means did not take`)
      this.note(`unreadable: ${relative(this.root, abs).split(sep).join('/')} mode ${(mode & ~0o444).toString(8).padStart(3, '0')} (was ${mode.toString(8)})`)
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
    // The read-only attribute (cmd); on sh and command `chmod a-w`, its folder still writable (T7.0c's extension).
    for (const a of ev.attributes ?? []) {
      if (!a.readOnly) continue
      const abs = this.abs(this.p(a.path))
      if (cmd) {
        // A Windows stand-in is a hard link to its tag's master, and the attribute belongs to the file, not the name:
        // it is cleared through the master too, since the run may have moved the drive's name away (else every later
        // stand-in of that tag would be planted read-only). The master's path is read without master(), which makes a
        // master writable and so every link of it (T7.10b: master() here cleared the attribute it was asked to set, and
        // readonly-artifact-running-app-never-released timed out in the cmd sweep).
        this.hn._chmodFor(abs, 0o444, 0o666)
        const st = fs.statSync(abs, { bigint: true })
        const master = !this.linkless ? this.hn._masterPathOf(st.ino) : null
        if (master !== null) this.hn._onCleanup(() => fs.chmodSync(master, 0o666))
      } else {
        const mode = fs.statSync(abs).mode & 0o7777
        this.hn._chmodFor(abs, mode & ~0o222, mode)
      }
    }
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
    // The bash stubs: open (macOS's final step), ditto and unzip (the .command's unpack and its test of the zip), and the
    // fault and park stubs.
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
        // The harness's zips are plain bytes, so the real unzip would call every one damaged.
        fs.writeFileSync(join(this.stubs, 'unzip'), '#!/bin/bash\nexit 0\n', { mode: 0o755 })
      }
      // A step's faults are its own: no stub of an earlier step stays on PATH (T7.10 review B-2); a fault's count too.
      for (const n of ['mv', 'rm', 'rmdir', 'cp', 'mkdir', 'chmod', ...this.programStubs]) fs.rmSync(join(this.stubs, n), { force: true })
      this.programStubs = []
      // T7.0e S6: chmod fails for the named files, saying so on stderr, and hands every other call on.
      if (modeFail.length > 0) writeChmodStub(this.bash, this.stubs, modeFail)
      // T7.0e S7: the program is not found: a stub of its name that writes nothing and exits 127, bash's own code.
      for (const name of noProgram) {
        if (['open', 'ditto', 'unzip'].includes(name)) throw new Error(`a no-program fault on ${name}, a stub the harness itself needs`)
        fs.writeFileSync(join(this.stubs, name), '#!/bin/bash\n# T7.10b stub (T7.0e S7): no such program\nexit 127\n', { mode: 0o755 })
        this.programStubs.push(name)
      }
      const faultsDir = join(this.dir, 'faults')
      fs.rmSync(faultsDir, { recursive: true, force: true })
      fs.mkdirSync(faultsDir, { recursive: true })
      envSet(env, 'HRH_FAULTS', faultsDir)
      // T7.10b round 16 (T7.8a review M-1): each fault with `times` has its stub's count file (writeBashStub: mv and cp
      // their own, rm and rmdir a delete fault's), read after the step (judgeFaultCounts).
      const counted = (stub: 'mv' | 'cp' | 'delete', op: string, list: StubFault[]): CountedFault[] =>
        list.flatMap((f, i) => (f.times !== undefined && f.times > 0 ? [{ file: join(faultsDir, `${stub}-${i}.count`), times: f.times, what: `the ${op} of ${f.from}${f.to === undefined ? '' : ` to ${f.to === '' ? 'the root' : f.to}`}` }] : []))
      this.countedFaults = [...counted('mv', 'move', mvFail), ...counted('delete', 'delete', rmFail), ...counted('cp', 'copy', cpFail)]
      const park: StubPark | undefined = ev.park === undefined ? undefined : ev.park.at === 'after-move' ? { at: 'after-move', from: this.p(ev.park.from ?? ''), to: this.p(ev.park.to ?? '') } : { at: 'first-out-move' }
      if (mvFail.length > 0 || park) writeBashStub(this.bash, this.stubs, 'mv', { fail: mvFail, park })
      // A delete fault stubs rm and rmdir alike (its path may be a folder; T7.0c's delete-stub precision).
      if (rmFail.length > 0) {
        writeBashStub(this.bash, this.stubs, 'rm', { fail: rmFail })
        writeBashStub(this.bash, this.stubs, 'rmdir', { fail: rmFail })
      }
      if (cpFail.length > 0) writeBashStub(this.bash, this.stubs, 'cp', { fail: cpFail })
      if (ev.park) envSet(env, 'HRH_GATE', join(this.dir, 'gate'))
      if (ev.sync) {
        const sync = join(this.dir, 'sync')
        for (const f of fs.readdirSync(this.dir).filter((n) => n.startsWith('sync.'))) fs.rmSync(join(this.dir, f), { force: true })
        if (ev.sync.op === 'create') writeBashStub(this.bash, this.stubs, 'mkdir', { fail: [], sync: this.p(ev.sync.path) })
        else {
          const takeover: StubTakeover = { folder: this.p(ev.sync.path), until: ev.sync.until ?? 'next-turn', waitS: this.syncWaitS() }
          // Only a third instance waits for a removal of the first's.
          for (const n of takeover.until === 'third-takes' ? (['mv', 'mkdir', 'rm'] as const) : (['mv', 'mkdir'] as const)) writeBashStub(this.bash, this.stubs, n, { fail: [], takeover })
        }
        envSet(env, 'HRH_SYNC', sync)
      }
    }
    if (holds.length > 0) await this.hn.hold(holds)
    for (const [ms, specs] of timed) {
      const holder = await this.hn.hold(specs)
      this.later(ms, () => {
        void holder.release()
        for (const sp of specs) this.metNote(sp.path, `held ${relative(this.root, sp.path)} for ${ms} ms from the spawn`)
      })
    }
    if (holds.length + timed.size > 0) this.note(`held: ${[...holds, ...[...timed.values()].flat()].map((x) => `${relative(this.root, x.path)} share=${x.share}`).join(', ')}`)
  }

  /**
   * After a timed hold's release (T7.0c: "a harness note says for every delayed hold whether the script's step met it"):
   * the held path still in place at the release and changed within 250 ms after it means the script was at that step,
   * retrying, while the hold stood; a later change is a slow run (the step came after the release), not a proof.
   */
  private metNote(path: string, what: string): void {
    const t = Date.now()
    const inoOf = (): bigint | null => fileIdOrNull(path)
    const ino = inoOf()
    const inPlace = ino !== null
    const changed = (): boolean => {
      const now = inoOf()
      return now === null || now !== ino
    }
    this.holdNotes.push(
      pollUntil(() => changed() || this.script?.code !== undefined, this.hn.opts.childMs).then(() => {
        const after = Date.now() - t
        // The facts only (T7.10b review m-1): a change within 250 ms is a step that was retrying against the hold; a later
        // one may be a slow run or a step that meets the hold through a loop of its own (J1's wait moves the path only
        // after the journal and the moves before it; its `waited attempts=<n>` line says whether it waited).
        if (!inPlace) this.note(`${what}: the path was gone at the release (the step came before the hold or never needed it)`)
        else if (!changed()) this.note(`${what}: the path stayed after the release (the step never moved it)`)
        else this.note(`${what}: in place at the release; changed ${after} ms after it${after <= 250 ? ' (the step was retrying against the hold)' : ' (later than 250 ms: a slow step, or one that waited in a loop of its own; the log says which)'}`)
      })
    )
  }

  private holdNotes: Promise<void>[] = []

  /**
   * A hold taken when the path appears (T7.0c `held.when: created`, cmd). `journal.tmp` by the means that does not race: an
   * access rule on `updates/applying/` that denies delete to the new file by inheritance and delete-child on the folder,
   * set at the spawn, removed at `ms`. Any other file by the watching holder (`Harness.watchHold`), released `ms` after it
   * took the file; one it never took is judged by the drive the run left (classifyMissedHolds, by its rename target).
   */
  private async createdHold(hd: Hold, spec: HoldSpec, ms: number | null): Promise<void> {
    const rel = this.p(hd.path)
    if (/(^|\/)journal\.tmp$/.test(rel)) {
      const folder = dirname(spec.path)
      const inherited = this.hn._deny(folder, 'DE', '(OI)(CI)(IO)')
      const own = this.hn._deny(folder, 'DC')
      this.note(`held ${rel} by an access rule on ${relative(this.root, folder)} (deny delete, inherited; deny delete-child), set before the spawn${ms === null ? ', kept to the run\'s end' : ''}`)
      // until: end: the rule stays until the event's cleanup (both removers are among the harness's cleanups).
      if (ms !== null) this.later(ms, () => {
        const waiting = fs.existsSync(spec.path) && !fs.existsSync(join(folder, 'journal.txt'))
        try {
          inherited.remove()
          own.remove()
        } catch (e) {
          // A timer must not throw; the cleanup tries the removal again (deny() marks it removed only on success).
          this.note(`the access rule on ${relative(this.root, folder)} could not be removed at ${ms} ms (tried again at cleanup): ${(e as Error).message}`)
          return
        }
        this.note(`the access rule on ${relative(this.root, folder)} removed after ${ms} ms: ${waiting ? 'journal.tmp still waited for its rename (the step met the rule)' : 'journal.tmp was not waiting (the step had not come, or came before)'}`)
      })
      return
    }
    const w = await this.hn.watchHold(spec.path, spec.share, this.hn.opts.childMs)
    this.note(`watching ${rel} to hold it when it appears (share=${spec.share}), released ${ms === null ? 'at the run\'s end' : `${ms} ms after it is taken`}`)
    const target = heldTarget(hd.path)
    this.createdHolds.push({
      rel,
      target: target === null ? null : this.p(target),
      stop: w.stop,
      seen: w.seen,
      took: w.took.then((at) => {
        if (at !== null) {
          if (ms !== null) {
            const t = realSetTimeout(() => void w.release(), Math.max(0, at + ms - Date.now()))
            this.hn._onCleanup(() => realClearTimeout(t))
          }
          this.note(`took ${rel} ${at - this.runStart} ms after the spawn`)
        }
        return at
      })
    })
  }

  private createdHolds: { rel: string; target: string | null; took: Promise<number | null>; seen: Promise<boolean>; stop: () => Promise<void> }[] = []

  // --- the hold before the lock (T7.15, duties-schema.md `beforeLock`; the file header says why there) ---------------

  /** The drive as a `beforeLock` left it, taken while the script is held (null: no such hold this step). */
  private lockSnap: Snapshot | null = null

  /** The hold's means, before the spawn: bash the mkdir stub's gate; cmd the batch oplock on apply.lock. */
  private async prepareBeforeLock(env: Record<string, string>): Promise<LockHold> {
    if (this.twin === 'cmd') {
      const oplock = await this.hn.oplock(this.abs('updates/applying/apply.lock'))
      this.note('beforeLock: a batch oplock on updates/applying/apply.lock (the holder made the file, empty), held before the spawn')
      return { kind: 'oplock', oplock }
    }
    const gate = join(this.dir, 'lockgate')
    for (const f of ['asked', 'go']) fs.rmSync(`${gate}.${f}`, { force: true })
    writeBashStub(this.bash, this.stubs, 'mkdir', { fail: [], lockGate: 'updates/applying/apply.lock.d' })
    envSet(env, 'HRH_LOCKGATE', gate)
    this.note('beforeLock: the mkdir stub holds the first mkdir of updates/applying/apply.lock.d')
    return { kind: 'gate', gate }
  }

  /**
   * Waits until the script is held before its lock (bash: its first mkdir of the lock folder asked; cmd: the oplock broke
   * and its `started` line stands), changes the drive as `beforeLock` says, takes the snapshot the end's `unchanged` and
   * `rest` compare with, makes a file unreadable, and lets the script go; an `unreadable` ends `until` after that. A
   * script that ends, or is not held, first fails the row: the drive was not changed.
   */
  private async holdBeforeLock(s: Spawned, bl: BeforeLock, hold: LockHold, before: Snapshot): Promise<void> {
    const t0 = Date.now()
    const logRel = 'updates/update.log'
    const startedLine = (): boolean => {
      try {
        return fs.readFileSync(this.abs(logRel)).subarray(before.bytes.get(logRel)?.length ?? 0).toString('latin1').includes(' started by=')
      } catch {
        return false
      }
    }
    const reached = (): boolean => (hold.kind === 'gate' ? fs.existsSync(`${hold.gate}.asked`) : hold.oplock.broke() && startedLine())
    const letGo = async (): Promise<void> => {
      if (hold.kind === 'gate') fs.writeFileSync(`${hold.gate}.go`, '')
      else await hold.oplock.release()
    }
    await pollUntil(() => reached() || s.code !== undefined, this.hn.opts.childMs)
    if (!reached()) {
      const means = hold.kind === 'gate' ? 'its mkdir of the lock folder never came' : `the oplock ${hold.oplock.broke() ? 'broke' : 'never broke'}, the started line ${startedLine() ? 'stands' : 'does not stand'}`
      this.problems.push(`beforeLock: the script ${s.code !== undefined ? `ended (exit ${String(s.code)})` : `was not held within ${this.hn.opts.childMs} ms`} before its lock (${means}): the drive was not changed`)
      await letGo()
      return
    }
    this.note(`beforeLock: held ${Date.now() - t0} ms after the spawn, ${hold.kind === 'gate' ? 'at its first mkdir of the lock folder' : 'at its lock test (the oplock broken, the started line written)'}`)
    const ends: { ms: number | null; end: () => void }[] = []
    try {
      const refused = this.beforeLockChange(bl)
      if (refused !== null) {
        this.skipped ??= refused
        endChild(s)
        return
      }
      // cmd: the oplocked file left aside (an open of it would wait on the harness's own oplock).
      this.lockSnap = this.snap(hold.kind === 'oplock' ? new Set(['updates/applying/apply.lock']) : undefined)
      for (const u of bl.unreadable ?? []) {
        const ms = u.until === 'end' ? null : Number(/^(\d+)s$/.exec(u.until)?.[1] ?? 'NaN') * 1000
        const abs = this.abs(this.p(u.path))
        if (this.twin === 'cmd') {
          const holder = await this.hn.hold([{ path: abs, mode: 'Open', access: 'Read', share: 'None' }])
          ends.push({ ms, end: () => void holder.release() })
        } else {
          const mode = fs.statSync(abs).mode & 0o7777
          this.hn._chmodFor(abs, 0o000, mode)
          let read = true
          try {
            fs.readFileSync(abs)
          } catch {
            read = false
          }
          if (read) throw new Error(`beforeLock unreadable: ${u.path} can still be read after its mode change to 000: the means did not take`)
          ends.push({ ms, end: () => void (fs.existsSync(abs) && fs.chmodSync(abs, mode)) })
        }
        this.note(`beforeLock: ${u.path} cannot be read from the release ${ms === null ? "to the run's end" : `for ${ms} ms`}`)
      }
    } finally {
      await letGo()
    }
    for (const e of ends) {
      if (e.ms === null) continue
      const t = realSetTimeout(e.end, e.ms)
      this.hn._onCleanup(() => realClearTimeout(t))
    }
  }

  /**
   * Changes the drive as `beforeLock` says while the script is held: `set` on the drive as it stands (a path given null
   * removed, any other planted anew); `becomes` by the difference between the case's drive before and the one named (a
   * path the named drive lacks removed, with the folders that leaves empty and the named drive does not hold; a path it
   * holds otherwise planted). What the run itself made (its `started`, its update.log line) is no path of the case's
   * drive and stays as it stands unless the named drive holds that path. Answers why the run proves nothing (the host
   * keeps the running apply.cmd: `needs: cmd-file-removable`), else null.
   */
  private beforeLockChange(bl: BeforeLock): string | null {
    const now = this.entries()
    const target = bl.becomes ? this.entriesOf(bl.becomes) : null
    const changes = new Map<string, Entry | null>()
    const final = target ? target.final : new Map(now.final)
    const based = new Map([...now.based, ...(target?.based ?? [])])
    if (target) {
      for (const p of now.final.keys()) if (!target.final.has(p)) changes.set(p, null)
      for (const [p, e] of target.final) if (JSON.stringify(now.final.get(p)) !== JSON.stringify(e)) changes.set(p, e)
    } else {
      for (const [p0, e] of Object.entries(bl.set ?? {})) {
        const p = this.p(p0)
        changes.set(p, e)
        if (e === null) final.delete(p)
        else {
          final.set(p, e)
          based.set(p, e)
        }
      }
    }
    const kept = (p: string, err: string): string | null => (this.twin === 'cmd' && p === 'updates/applying/apply.cmd' ? `the host keeps the running apply.cmd (${err}): it cannot be removed while the script runs (needs cmd-file-removable: LockBatchFilesWhenInUse)` : null)
    const removed: string[] = []
    for (const [p, e] of changes) {
      if (e !== null) continue
      const abs = this.abs(p)
      try {
        fs.rmSync(abs, { recursive: true, force: true })
      } catch (err) {
        const why = kept(p, (err as Error).message)
        if (why !== null) return why
        throw err
      }
      if (fs.existsSync(abs)) {
        const why = kept(p, 'it still stands after its removal')
        if (why !== null) return why
        throw new Error(`beforeLock: ${p} still stands after its removal`)
      }
      removed.push(p)
      for (let d = posix.dirname(p); target && d !== '.' && d !== ''; d = posix.dirname(d)) {
        const absd = this.abs(d)
        if (!fs.existsSync(absd) || fs.readdirSync(absd).length > 0 || target.final.has(d) || [...target.final.keys()].some((k) => k.startsWith(`${d}/`))) break
        fs.rmdirSync(absd)
      }
    }
    const planted: string[] = []
    for (const p of [...changes.keys()].sort()) {
      const e = changes.get(p)
      if (!e) continue
      if (typeof e.link === 'object') throw new Error(`beforeLock: ${p} is a link object, which a beforeLock cannot plant`)
      const abs = this.abs(p)
      if (e.dir) fs.mkdirSync(abs, { recursive: true })
      else {
        fs.rmSync(abs, { recursive: true, force: true })
        this.plant(e, abs, p, final, based)
      }
      planted.push(p)
    }
    this.note(`beforeLock: ${target ? `became ${bl.becomes?.base ?? 'an empty root'}${bl.becomes?.set ? ' and its set' : ''}` : 'set'}: removed ${removed.length > 0 ? removed.join(', ') : 'nothing'}; planted ${planted.length > 0 ? planted.join(', ') : 'nothing'}`)
    return null
  }

  /**
   * duties-schema.md's three ends (T7.15), held as that file defines them whatever the case's paths name: `yielded` and
   * `ended-at-once` wait for nothing (no `waited` or `timeout` line), leave no `done`, write no last-result.txt line,
   * start nothing, give their lock back (bash: no apply.lock.d) and delete exactly the one marker their own start caused
   * (the highest-numbered `launch-<n>` for `resume`, `finish-<n>` for a pid, none when there is none), every other kept;
   * `ended-at-next-line` (cmd) writes no line after its `started` line, touches no marker, leaves no `done` and starts
   * nothing. `held` is the drive the script was let go on.
   */
  private judgeDutyEnd(x: Expect, ev: CaseEvent, held: Snapshot, before: Snapshot, after: Snapshot, records: StartRecord[]): void {
    const st = x.state
    if (st !== 'yielded' && st !== 'ended-at-once' && st !== 'ended-at-next-line') return
    const say = (m: string): void => void this.problems.push(`state ${st}: ${m}`)
    const events = (this.appended('updates/update.log', before, after).lines ?? []).map((l) => l.split(' ')[2] ?? '')
    if (st === 'ended-at-next-line') {
      if (events.length !== 1 || events[0] !== 'started') say(`the run wrote ${events.length} line(s) (${events.join(', ')}), its started line alone expected`)
    } else if (events.some((e) => e === 'waited' || e === 'timeout')) say(`the run waited (${events.join(', ')})`)
    if (after.nodes.has('updates/applying/done')) say('done stands')
    const lr = this.appended('updates/last-result.txt', before, after).lines ?? []
    if (lr.length > 0) say(`last-result.txt took ${lr.length} line(s)`)
    if (records.length > 0) say(`it started ${records.length} program(s)`)
    if (this.twin !== 'cmd' && after.nodes.has('updates/applying/apply.lock.d')) say('apply.lock.d stands: the lock was not given back')
    const marks = (snap: Snapshot): string[] => ['launch', 'finish'].flatMap((k) => [1, 2, 3].map((n) => `${k}-${n}`)).filter((m) => snap.nodes.get(`updates/applying/${m}`)?.kind === 'file')
    const had = marks(held)
    const has = marks(after)
    const gone = had.filter((m) => !has.includes(m))
    const made = has.filter((m) => !had.includes(m))
    const own = st === 'ended-at-next-line' ? undefined : had.filter((m) => m.startsWith(ev.start === 'rule1' ? 'launch-' : 'finish-')).sort().pop()
    const want = own === undefined ? [] : [own]
    if (gone.join() !== want.join() || made.length > 0) say(`markers: ${gone.length > 0 ? `${gone.join(', ')} deleted` : 'none deleted'}${made.length > 0 ? `, ${made.join(', ')} made` : ''}; expected ${want.length > 0 ? `${want[0]} deleted` : 'none deleted'}, every other kept`)
    // T7.15 fix round 1 (review m1): these ends leave the folder as they found it, so a name of the whole drive that the
    // held drive lacks is a problem unless a key of the case names it: a `paths` key (and the folders it lies in), or a
    // `mayExist` or `unstated` entry (and what lies below it). `updates/update.log` is the log's, judged line by line.
    const a = x.after ?? {}
    const named = new Set<string>()
    for (const p of Object.keys(a.paths ?? {})) for (let r = this.p(p); r !== '' && r !== '.'; r = posix.dirname(r)) named.add(r)
    const aside = [...(a.mayExist ?? []), ...(a.unstated ?? [])].map((p) => this.p(p))
    const fresh = [...after.nodes.keys()].filter((rel) => rel !== 'updates/update.log' && !held.nodes.has(rel) && !named.has(rel) && !aside.some((p) => rel === p || rel.startsWith(`${p}/`)))
    if (fresh.length > 0) say(`new: ${fresh.join(', ')} not on the drive the script was let go on, and no key of the case names ${fresh.length === 1 ? 'it' : 'them'}`)
  }

  // --- spawning -------------------------------------------------------------------------------------------------------

  /** The working folder an apply is started in: `event.cwd`, else `<root>/updates/applying` (through a link: the link's). */
  private startCwd(ev: CaseEvent): string {
    return ev.cwd ? this.abs(this.p(ev.cwd)) : this.abs('updates/applying')
  }

  private spawnApply(ev: CaseEvent, env: Record<string, string>): Spawned {
    const cwd = this.startCwd(ev)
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
    // The start file: the case's script, or a joint row's twin's start file in front of the apply (T7.13).
    const startName = this.startName
    const sf = join(this.root, startName)
    const out = this.outFile()
    fs.rmSync(out, { force: true })
    if (this.twin === 'cmd') {
      const arg = ev.run === 'check' ? ' /check' : ''
      // `cmd.replaceAtPause` (T7.0e round 2): stdin a pipe, so the pause waits for the harness's key; every other row's
      // stdin stays ignored (the header's production stdio).
      const pipe = this.replacesAtPause(ev)
      // T7.10b round 15 (T7.0e round 5, m-1): `cmd.delayedExpansion`: cmd with delayed expansion on from its start
      // (`/v:on`, as a host with DelayedExpansion=1 starts every cmd). Its proof: the output's redirection names the file
      // as `<run folder>\!HRH_DXO!`, HRH_DXO the output file's name (a harness variable no start file reads), so the
      // output lands at <out> only where delayed expansion turned the name into it (judged after the run, step()).
      const dx = ev.cmd?.delayedExpansion === true
      if (dx) {
        if (/[!^]/.test(this.dir)) throw new Error(`cmd.delayedExpansion: the run's folder holds ! or ^, which the proof's redirection cannot name: ${this.dir}`)
        fs.rmSync(join(this.dir, DX_LITERAL), { force: true })
        envSet(env, 'HRH_DXO', basename(out))
      }
      const target = dx ? `${dirname(out)}\\${DX_LITERAL}` : out
      this.note(`spawn: cmd.exe${dx ? ' /v:on' : ''} /d /c ""<root>\\${startName}"${arg} >"<out>" 2>&1" (a console of its own, hidden${pipe ? '; stdin a pipe' : ''}${dx ? `; <out> named as ${DX_LITERAL}` : ''})`)
      return this.hn._spawn(cmdExe(), [...(dx ? ['/v:on'] : []), '/d', '/c', `""${sf}"${arg} >"${target}" 2>&1"`], { cwd: this.cwdDir, stdio: pipe ? ['pipe', 'ignore', 'ignore'] : 'ignore', windowsHide: true, windowsVerbatimArguments: true, env }, startName)
    }
    const args = ev.run === 'check' ? ['--check'] : []
    envSet(env, 'HRH_OUT', out)
    envSet(env, 'HRH_STUBS', this.stubsForm)
    envSet(env, 'HRH_SF', sf)
    // T7.10b round 13 (T7.0e round 3): the start file's standard output (`bash.stdout`; standard error alone to the file)
    // and its start by a relative path from the root's parent (`bash.byRelativePath`, `builtin cd`: no exported cd
    // function or CDPATH of the case meets the harness's own step).
    const b = ev.bash ?? {}
    const rel = b.byRelativePath === true
    if (rel) {
      envSet(env, 'HRH_CWD', dirname(this.root))
      envSet(env, 'HRH_REL', `${basename(this.root)}/${startName}`)
    }
    const redir = b.stdout === 'closed' ? '2>"$HRH_OUT" >&-' : b.stdout === 'full' ? '>/dev/full 2>"$HRH_OUT"' : b.stdout === 'dead-pipe' ? '2>"$HRH_OUT"' : '>"$HRH_OUT" 2>&1'
    if (b.stdout === 'dead-pipe') envSet(env, 'HRH_FIFO', join(this.dir, 'dead-pipe'))
    const pre = b.stdout === 'dead-pipe' ? DEAD_PIPE_SH : ''
    if (b.sessionLeader === true) {
      // T7.10b round 14 (T7.0e round 4, R2-m5 (a)): the start file as the first process of a new session on a pty, as a
      // terminal or file manager that runs the file itself starts it. util-linux script(1) (hostMeans: measured) makes
      // the session and runs its command by SHELL=/bin/sh; that shell restores the SHELL the start would inherit, writes
      // its own session facts (PTY_PROOF_SH) and becomes the start file by exec, its output to the harness's file and its
      // standard input the pty. script(1) ends when the start file has ended, handing back its exit code (-e).
      const m = hostMeans()
      if (m.ptySession !== null) throw new Error(`bash.sessionLeader on a host without the means: ${m.ptySession}`)
      const shell0 = env.SHELL
      envSet(env, 'HRH_PTYPROOF', join(this.rec, 'pty-session.txt'))
      envSet(env, 'HRH_SCRIPT', m.scriptProgram)
      if (shell0 !== undefined) envSet(env, 'HRH_SHELL0', shell0)
      envSet(env, 'HRH_PTYCMD', `${shell0 !== undefined ? 'SHELL=$HRH_SHELL0; export SHELL; ' : 'unset SHELL; '}${PTY_PROOF_SH}exec "$HRH_SF" >"$HRH_OUT" 2>&1`)
      envSet(env, 'SHELL', '/bin/sh')
      this.note(`spawn: script -qec 'exec "<root>/${startName}" >out 2>&1' /dev/null (the start file the first process of a session on a pty), stub folder first on PATH`)
      return this.hn._spawn(this.bash, ['-c', 'PATH="$HRH_STUBS:$PATH"; exec "$HRH_SCRIPT" -qec "$HRH_PTYCMD" /dev/null', 'hrh'], { cwd: this.cwdDir, detached: true, stdio: 'ignore', windowsHide: true, env }, startName)
    }
    const how = `${rel ? `from the root's parent: exec "<root name>/${startName}"` : `exec "<root>/${startName}"`}${args.length ? ' --check' : ''} ${b.stdout === undefined ? '>out 2>&1' : `with standard output ${b.stdout === 'closed' ? 'closed' : b.stdout === 'full' ? '/dev/full' : 'a pipe whose reader has ended'}, 2>out`}`
    this.note(`spawn: ${how}, stub folder first on PATH`)
    const script = `${pre}PATH="$HRH_STUBS:$PATH"; ${rel ? REL_EXEC : 'exec "$HRH_SF"'} "$@" ${redir}`
    return this.hn._spawn(this.bash, ['-c', script, 'hrh', ...args], { cwd: this.cwdDir, detached: true, stdio: 'ignore', windowsHide: true, env }, startName)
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
        const after = this.snap()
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
      else if (got.snap && this.row.joint?.kind === 'kill') {
        // A joint kill row (T7.13, the kill-point matrix): killed where it is parked (`taskkill /T /F`), the hold still
        // standing, then the hold released; the held artifact must still be at the root (the kill came before the move).
        const snap = got.snap
        endChild(s)
        if ((await waitExit(s, this.hn.opts.waitMs)) === 'timeout') this.problems.push('kill: the parked script did not end at its kill')
        await this.parkHolder?.release()
        const moved = this.parkNames.filter((n) => !snap.after.nodes.has(`updates/previous/${n}`) && fs.existsSync(this.abs(`updates/previous/${n}`)))
        if (moved.length > 0) this.problems.push(`kill: ${moved.join(', ')} reached updates/previous/ after the park matched: the script was not held there when it was killed`)
        this.note(`kill: taskkill /T /F at the park; hold released on ${this.parkNames.join(', ') || 'nothing'} after the kill`)
      } else if (got.snap) {
        const snap = got.snap
        const fresh = this.parkNames.filter((n) => !snap.after.nodes.has(`updates/previous/${n}`))
        const matchedMs = Date.now() - this.runStart
        await this.parkHolder?.release()
        this.note(`park: matched ${matchedMs} ms after the spawn; hold released on ${this.parkNames.join(', ') || 'nothing'} at ${Date.now() - this.runStart} ms`)
        // Polled until it arrives or the script has ended (after which nothing moves it), bounded by waitMs.
        const there = (): boolean => fresh.some((n) => fs.existsSync(this.abs(`updates/previous/${n}`)))
        await pollUntil(() => there() || s.code !== undefined, this.hn.opts.waitMs)
        const arrived = fresh.length > 0 && there()
        // #1111: what the release found, in the log either way. A script that never retries passes here when its one
        // try comes after the release; the times say when that happened (the j2 mutation, CI: no problem and no word).
        this.note(`park: ${fresh.join(', ') || 'no held artifact'} ${arrived ? 'had reached' : 'had not reached'} updates/previous/ ${Date.now() - this.runStart} ms after the spawn; the script ${s.code === undefined ? 'still ran' : `had ended (exit ${s.code})`}`)
        if (!arrived) this.problems.push(`park: the hold was released, and ${fresh.join(', ') || 'no held artifact'} never reached updates/previous/ (the script did not keep retrying its first out-move)`)
      }
    } else {
      const gate = join(this.dir, 'gate.started')
      const parked = await pollUntil(() => fs.existsSync(gate) || s.code !== undefined, this.hn.opts.waitMs)
      if (!parked || !fs.existsSync(gate)) this.problems.push('the script never reached the park (the mv stub saw no move of a root artifact into updates/previous, or not the named move)')
      else got.snap = { after: this.snap(), records: this.readRecords() }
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
          else if (k === 'stdout') r.stdout = v === 'writable' || v === 'unwritable' ? v : undefined
          else if (k === 'stdoutStatus') r.stdoutStatus = /^\d+$/.test(v) ? Number(v) : undefined
          else if (k === 'stdoutPipe') r.stdoutPipe = v === '1' ? true : v === '0' ? false : undefined
          else if (k.startsWith('fn.')) (r.fns ??= {})[k.slice(3)] = v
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

  /** Every stand-in in the drive that is a link to a master (Windows, cmd): the root artifacts and any other the run may start. */
  private standInFiles(): string[] {
    const out: string[] = []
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
          try {
            const st = fs.statSync(a, { bigint: true })
            if (this.hn._masterTagOf({ ino: st.ino, size: Number(st.size), mtime: Math.round(Number(st.mtimeMs) / 1000) }, this.linkless) !== null) out.push(a)
          } catch {
            // gone meanwhile
          }
        }
      }
    }
    walk(this.root)
    return out
  }

  /**
   * Whether the event holds something of the drive itself (held, unreadable, park, the lock holder, or a cmd fault made
   * as a hold). A hold of the outside folder (`{outside}/…`, T7.0e S4: another Kit's exe) holds nothing of the drive.
   */
  private declaresHold(ev: CaseEvent): boolean {
    const inDrive = (h: Hold): boolean => !h.path.startsWith('{outside}/')
    if ((ev.held ?? []).some(inDrive) || (ev.cmd?.held ?? []).some(inDrive) || (ev.unreadable?.length ?? 0) > 0 || ev.park || ev.lockHolder) return true
    return (ev.faults ?? []).some((f) => f.op === 'move' || f.op === 'delete' || f.op === 'write' || f.op === 'append')
  }

  /**
   * T7.10b round 7 (T7.4a STOP-2, the orchestrator's ruling), as round 9 ruled it: before a start whose event declares no
   * hold of its own (cmd, Windows, stand-ins linked to their masters), and only when a stand-in of this same row has run
   * (a later step: it starts the same files again; any other row's stand-ins were links of other masters, MASTERS_PER_TAG),
   * waits until STANDIN_QUIET_MS after this row's stand-in ended (an antivirus scan of its master begins up to about 0.9 s
   * after the exit, on the box up to 1.6 s), then until every stand-in in the drive reads free to the start file's own
   * write-open probe for STANDIN_STABLE_MS. Bounded by STANDIN_FREE_MS; a note when it waited; still held at the bound, a
   * harness failure (never a pass). An event that holds something itself is left as it is.
   */
  private async waitStandInsFree(ev: CaseEvent): Promise<void> {
    const since = this.standInsEndedAt
    if (since === 0 || process.platform !== 'win32' || this.twin !== 'cmd' || this.linkless || this.declaresHold(ev)) return
    const t0 = Date.now()
    const quiet = since > 0 ? since + STANDIN_QUIET_MS - t0 : 0
    if (quiet > 0) await nap(quiet)
    const files = this.standInFiles()
    const rel = (f: string): string => relative(this.root, f).split(sep).join('/')
    const nodeHeld = (f: string): boolean => {
      try {
        fs.closeSync(fs.openSync(f, 'r+'))
        return false
      } catch {
        return true
      }
    }
    // T7.10b round 8: the stand-ins must read free without a break from the quiet window's end until STANDIN_STABLE_MS
    // later, and again STANDIN_STABLE_MS after any hold seen; then the start file's own probe decides. A hold can begin
    // later than the quiet window: three-start runs whose apps lived 1.5 s met one 1.0 to 1.6 s after an app ended (1 in
    // 5 runs read "in flight" with the quiet window alone, 1 in 30 with a 0.5 s window; T7.10b round 8's report; round 9
    // ruled 2 s).
    const stableUntil = since > 0 && files.length > 0 ? since + STANDIN_QUIET_MS + STANDIN_STABLE_MS : 0
    const heldAt = Date.now()
    let first: string[] = []
    let freeSince: number | null = null
    let heldSeen = false
    let held: string[] = []
    for (;;) {
      held = files.filter(nodeHeld)
      if (held.length > 0) {
        if (first.length === 0) first = held.map(rel)
        heldSeen = true
        freeSince = null
      } else freeSince ??= Date.now()
      const now = Date.now()
      if (freeSince !== null && now >= stableUntil && now - freeSince >= (heldSeen ? STANDIN_STABLE_MS : 0)) {
        held = files.filter((f) => this.hn._writeOpenHeld(f))
        if (held.length === 0) break
        if (first.length === 0) first = held.map(rel)
        heldSeen = true
        freeSince = null
      }
      if (now - t0 >= STANDIN_FREE_MS) break
      await nap(25)
    }
    if (held.length > 0) {
      throw new Error(`${held.map((f) => relative(this.root, f).split(sep).join('/')).join(', ')} still read held to a write-open ${Date.now() - t0} ms before the start (the last stand-in ended ${since > 0 ? `${t0 - since} ms` : 'never'} before): another process holds the stand-in (an antivirus scan?), and a start now would read "in flight"`)
    }
    const heldMs = first.length > 0 ? Date.now() - heldAt : 0
    this.note(`waited ${Date.now() - t0} ms before the start: ${[quiet > 0 ? `${quiet} ms of the stand-ins' quiet window (this row's last ended ${t0 - since} ms before)` : `this row's stand-in ended ${t0 - since} ms before`, heldMs > 0 ? `${heldMs} ms while ${first.join(', ')} read held to a write-open` : `free until ${STANDIN_STABLE_MS} ms after the quiet window`].join('; ')}`)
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

  /**
   * What a joint row's hand-over has left right now, for the log (#1111): the launch markers (the start file makes one,
   * the apply that takes the lock deletes them), the apply's `started` (its first write) and lock, and how far
   * update.log has grown since the start.
   */
  private handOver(before: Snapshot): string {
    const was = (name: string): string => (before.nodes.has(`updates/applying/${name}`) ? 'there' : 'absent')
    const had = [...before.nodes.keys()].flatMap((k) => /^updates\/applying\/(launch-\d+)$/.exec(k)?.[1] ?? []).sort()
    let names: string[]
    try {
      names = fs.readdirSync(this.abs('updates/applying'))
    } catch {
      names = []
    }
    const is = (name: string): string => (names.includes(name) ? 'there' : 'absent')
    let log = 'absent'
    try {
      log = `${fs.statSync(this.abs('updates/update.log')).size - (before.nodes.get('updates/update.log')?.size ?? 0)} bytes longer`
    } catch {
      // absent
    }
    const marks = names.filter((n) => /^launch-\d+$/.test(n)).sort()
    return `updates/applying ${fs.existsSync(this.abs('updates/applying')) ? 'there' : 'gone'}; launch markers ${marks.join(', ') || 'none'} (before the start: ${had.join(', ') || 'none'}); started ${is('started')} (before: ${was('started')}); apply.lock ${is('apply.lock')} (before: ${was('apply.lock')}); update.log ${log}`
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
   * images held), and for a bash twin (Git Bash) then the MSYS processes that carry this run's HRH_REC (T7.10b round 6:
   * an orphaned background start no process tree shows). POSIX: the processes that carry this run's HRH_REC, each checked
   * again just before its kill, which ends that process alone. `lateStarts`: a joint row's, whose apply starts the app
   * after the start file has ended (RunRef `lateStarts`); `pending`: the state such a row still owes (RunRef `pending`).
   */
  private async collectStarts(lateStarts = false, pending?: () => string | null): Promise<StartRecord[]> {
    if (process.platform === 'win32') {
      // A stand-in still starting (its image in use, no record yet) gets the rest of the child budget, counted from the
      // spawn, never less than waitMs: row files 45 s after the spawn on the box, 195 s on CI (T7.10b review M-3).
      const settleMs = this.hn._settleMs()
      const rest = Math.max(settleMs, this.hn.opts.childMs - (Date.now() - this.runStart))
      // The recorder's path as NODE_OPTIONS names it (envFor): a stand-in whose environment holds it was started with
      // its recorder, so one that never recorded was still starting; one without it ran unrecorded (the script's).
      const recorder = join(this.hn._support(), 'recorder.cjs').split(sep).join('/')
      const envFault = this.hn._envFault()
      const r = await this.hn._settleRun({ pid: this.scriptPid, startMs: this.runStart, endMs: () => this.scriptEnd(), images: () => (this.twin === 'cmd' ? this.busyImages() : []), recorder, lateChildren: true, ...(envFault === undefined ? {} : { envFault }), ...(lateStarts ? { lateStarts } : {}), ...(pending ? { pending } : {}) }, settleMs, rest)
      for (const n of r.notes) this.note(n)
      rowsMet.lateMs.push(...(r.lateMs ?? []))
      if ((r.blindLooks?.[APPLYING_STANDS] ?? 0) > 0) rowsMet.blindRuns++
      // T7.10b round 3 (N-1, the orchestrator's ruling): every stand-in process seen that never recorded fails the run,
      // whatever else was recorded; the label says whose it is (N-2: from the process's own environment). Round 4: an
      // environment the watch could not read says so, with the read's error, and is labelled neither's (N-4); "still
      // starting at the bound" (the harness's) only for a stand-in still running at the bound, one that ended before it
      // with its recorder and no record ended by itself (the script's, nit b).
      const recorded = new Set(fs.readdirSync(this.rec).map((f) => /^start-(\d+)-/.exec(f)?.[1]).filter((x): x is string => x !== undefined))
      for (const s of r.standIns ?? []) {
        if (recorded.has(String(s.pid))) continue
        const what = `started: ${relative(this.root, s.image) || s.image} (process ${s.pid}) ended unrecorded`
        this.problems.push(
          s.env.state === 'unreadable'
            ? `${what}: environment unreadable: ${s.env.error} (whether it carried its recorder cannot be told)`
            : s.env.state === 'found' && s.atBound
              ? `${what}: still starting at the bound (it carried its recorder in NODE_OPTIONS and had not run it ${r.waitedMs} ms after the script's end): the harness's`
              : s.env.state === 'found'
                ? `${what}: an unrecorded start (no NODE_OPTIONS record: it carried its recorder and ended before the bound without a record): the script's`
                : `${what}: an unrecorded start (no NODE_OPTIONS record: it ran without the harness's recorder): the script's`
        )
      }
      // T7.10b round 7: a stand-in of this run ran (seen running or recorded): the next start's quiet window counts from now.
      // Round 9: the row's own clock (its next start waits from it), and the scan seam on the masters this row used.
      if (this.twin === 'cmd' && ((r.standIns?.length ?? 0) > 0 || recorded.size > 0)) {
        this.standInsEndedAt = Date.now()
        await this.hn._standInsEnded([...this.stands.values()].flatMap((v) => (v.master ? [v.master] : [])))
      }
      // T7.10b round 6: a bash twin under Git Bash. An MSYS fork orphans a backgrounded start at once (`( … & )`: its
      // Windows parent, the subshell, ends as soon as it has forked), so the run's process tree above never lists it,
      // and its record could land after the read: launcher-recovery's r1-check-starts-no-resume mutation passed in 3 of
      // 8 runs, its resume's record 30 to 140 ms late. As on POSIX, every process that carries this run's HRH_REC is
      // waited for (Cygwin's own /proc, procmark.sh), bounded as the rest, and ended at the bound.
      if (this.twin !== 'cmd' && this.hn.h.bash) {
        const mark = `HRH_REC=${this.rec}`
        let pids = this.hn._msysMarked(mark, 'list')
        const end = Date.now() + this.hn._settleMs()
        while (pids.length > 0 && Date.now() < end) {
          await nap(25)
          pids = this.hn._msysMarked(mark, 'list')
        }
        if (pids.length > 0) {
          const killed = this.hn._msysMarked(mark, 'kill')
          if (killed.length > 0) this.note(`still running ${this.hn._settleMs()} ms after the script's end, ended (this run's HRH_REC checked, Git Bash): ${killed.join(', ')}`)
        }
      }
    } else {
      let pids = this.posixRunPids()
      const end = Date.now() + this.hn._settleMs()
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
      if (killed.length > 0) this.note(`still running ${this.hn._settleMs()} ms after the script's end, ended (this run's HRH_REC checked): ${killed.join(', ')}`)
    }
    const recs = this.readRecords()
    for (const r of recs) this.note(`started: ${r.kind} ${r.exe ?? ''} argv=${JSON.stringify(r.argv)} cwd=${r.cwd}${r.kind === 'apply' && r.env && Object.keys(r.env).length > 0 ? ` env=${JSON.stringify(r.env)}` : ''}`)
    return recs
  }

  // --- judging ----------------------------------------------------------------------------------------------------------

  private twinKey(): 'cmd' | 'sh' | 'command' {
    return this.twin === 'sh-on-another-system' ? 'sh' : this.twin
  }

  private eol(): string {
    return this.twin === 'cmd' ? '\r\n' : '\n'
  }

  /**
   * The regex of one expected update.log line (schema.md "The expected end": up to its time field). `emptyTime` (T7.0e
   * S8, bash): the time field is `t=` with nothing after it.
   */
  private logLineRe(text: string, bash: { nAtLeast?: number }, emptyTime = false): { re: RegExp; nAtLeast?: number } {
    const t = text.replace(/\{os\}/g, this.os).replace(/\{wait0\}/g, this.twin === 'cmd' ? 'attempts=<n>' : 's=0').replace(/\{wait\}/g, this.twin === 'cmd' ? 'attempts=<n>' : 's=<n>')
    const body = escapeRe(t).replace(/<n>/g, '([0-9]+)')
    if (emptyTime && this.twin === 'cmd') throw new Error('a log line with an empty time is bash\'s (T7.0e S8); cmd writes d="…"')
    const time = emptyTime ? ' t=' : this.twin === 'cmd' ? ' d="[^"\\r\\n]*"' : ' t=[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z'
    return { re: new RegExp(`^${body}${time}$`), nAtLeast: this.twin === 'cmd' ? undefined : bash.nAtLeast }
  }

  /** The lines appended (each an empty line then the line, the twin's line end), or a problem. */
  private appended(rel: string, before: Snapshot, after: Snapshot): { lines: string[] | null; problem?: string } {
    // T7.10b round 7 (T7.4b STOP-2): a link at the name is no file appended to (5.6: a link at update.log is not
    // followed). It is judged as the link itself, unchanged, with nothing written through it: the file it names, when
    // that lies in the drive, unchanged too. The snapshot records a link by its target, never by the bytes it reaches.
    const bn = before.nodes.get(rel)
    const an = after.nodes.get(rel)
    if (bn?.kind === 'link' || an?.kind === 'link') {
      const target = (n: SnapNode): string => n.sum.replace(/^link:/, '')
      if (bn?.kind !== 'link') return { lines: null, problem: `${rel}: ${bn ? `a ${bn.kind}` : 'absent'} before the run, a link to ${show(target(an as SnapNode))} after it` }
      if (an?.kind !== 'link') return { lines: null, problem: `${rel}: a link to ${show(target(bn))} before the run, ${an ? `a ${an.kind}` : 'gone'} after it` }
      if (an.sum !== bn.sum) return { lines: null, problem: `${rel}: a link to ${show(target(bn))} before the run, to ${show(target(an))} after it` }
      const t = target(bn).split('\\').join('/')
      const at = t.startsWith('/') || /^[A-Za-z]:\//.test(t) ? null : posix.normalize(posix.join(posix.dirname(rel), t))
      if (at !== null && !at.startsWith('../') && at !== '..' && (before.nodes.get(at)?.sum ?? null) !== (after.nodes.get(at)?.sum ?? null)) {
        return { lines: null, problem: `${rel}: written through the link: ${at}, the file it names, changed` }
      }
      return { lines: [] }
    }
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
    // T7.10b round 13 (T7.0e round 3; the review's probe 21): a bash start file logs its own UTC time (record 5.6:
    // `t=<UTC>`; the log function's `date -u`), so every `t=` it appends names a second from the one before its spawn to
    // the one after its end. A local time under a TZ far from UTC falls outside.
    if (!this.journal && this.twin !== 'cmd') {
      const from = Math.floor(this.runStart / 1000) - 1
      const to = Math.ceil((this.runEnd || Date.now()) / 1000) + 1
      for (const l of got) {
        const m = / t=(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/.exec(l)
        if (!m) continue
        const sec = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])) / 1000
        if (sec < from || sec > to) this.problems.push(`log: ${show(l)} names ${new Date(sec * 1000).toISOString()}, not the start's own UTC time (${new Date(from * 1000).toISOString()} to ${new Date(to * 1000).toISOString()})`)
      }
    }
    type Want = { re: RegExp; nAtLeast?: number; text: string }
    const groups: Want[][] = entries.map((e) => {
      if (typeof e === 'string') return [{ ...this.logLineRe(e, {}), text: e }]
      if ('anyOrder' in e) return e.anyOrder.map((l) => ({ ...this.logLineRe(l, {}), text: l }))
      if ('text' in e) return [{ ...this.logLineRe(e.text, {}, e.time === 'empty'), text: `${e.text} (t= empty)` }]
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

  /** The ceiling of a wait in the put-back stubs (#1156), in seconds. */
  private syncWaitS(): number {
    return Math.ceil(Math.max(this.hn.opts.waitMs, 15_000) / 1000)
  }

  /**
   * `log` by instances (T7.0c, with `event.instances`): the appended lines are an interleaving of `one` (each line once,
   * in order) and exactly one sequence of `other.anyOf` (in order), and nothing else. Checked by walking both sequences
   * at once over the appended lines (each line matched as a log line: up to its time field).
   */
  private judgeLogInstances(want: InstancesLog, before: Snapshot, after: Snapshot, rel: string): void {
    const { lines, problem } = this.appended(rel, before, after)
    if (problem) {
      this.problems.push(`log: ${problem}`)
      return
    }
    const got = lines ?? []
    const res = (ls: string[]): RegExp[] => ls.map((l) => this.logLineRe(l, {}).re)
    const one = res(want.instances.one)
    const fits = want.instances.other.anyOf.map(res).filter((other) => interleaves(got, one, other))
    if (fits.length === 0) {
      const strip = (l: string): string => l.replace(/ (d="[^"]*"|t=\S*)$/, '')
      this.problems.push(`log: the appended lines are no interleaving of the one instance's ${one.length} lines and any one of the other's ${want.instances.other.anyOf.length} sequences:\n      appended: ${got.map(strip).join('\n                ')}`)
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
      // catch: T7.10 review M-4). T7.10b round 16 (T7.8a review m-2): and its size is the master's as it was made (a move
      // keeps it; an append or a cut through any of its names changes it). Its bytes are not compared (the header).
      const found = this.hn._masterOf(node, this.linkless)
      if (found?.tag !== tag) {
        this.problems.push(`after ${rel}: expected stand-in ${tag}, found ${found ? `stand-in ${found.tag}` : this.linkless ? 'another file (not the size and time of any stand-in)' : 'another file (a copy, not the moved stand-in)'}`)
      } else if (node.size !== found.size) {
        this.problems.push(`after ${rel}: stand-in ${tag} (its file id) of ${node.size} bytes, made with ${found.size} (written to after it was planted)`)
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
      if (e.link) {
        this.judgeLink(rel, before, now)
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
    if (after.outside === 'unchanged') this.judgeOutside()
    if (after.rest === 'unchanged') {
      for (const [rel, was] of before.nodes) {
        if (aside(rel, covered) || aside(rel, unstated) || (pickedRel && aside(rel, [pickedRel]))) continue
        // `cmd.replaceAtPause` (T7.0e round 2): the start file is the decoy's afterwards, which judgeDecoy holds.
        if (this.paused && rel === this.scriptName) continue
        if (rel === 'updates/update.log' || rel === 'updates/last-result.txt') continue // appended to, judged by log and lastResult
        const node = now.nodes.get(rel)
        if (!node) this.problems.push(`rest: ${rel} is gone`)
        else if (node.kind !== was.kind || node.sum !== was.sum) this.problems.push(`rest: ${rel} changed${now.bytes.get(rel) ? ` to ${show(now.bytes.get(rel) ?? '')}` : ''}`)
      }
    }
  }

  /** A link's target, comparable: resolved, its trailing separator dropped, case folded on Windows. */
  private linkTarget(abs: string, raw: string): string {
    const t = resolve(dirname(abs), raw.replace(/^\\\\\?\\/, '')).replace(/[\\/]+$/, '')
    return process.platform === 'win32' ? t.toLowerCase() : t
  }

  /**
   * `{"link": true}` (T7.0c): the path is a link, to the same target as before the event: its own target when it was a
   * link before, else the target of a link of the drive before (the link that was moved there).
   */
  private judgeLink(rel: string, before: Snapshot, now: Snapshot): void {
    const node = now.nodes.get(rel)
    if (!node || node.kind !== 'link') {
      this.problems.push(`after ${rel}: expected a link, found ${node ? `a ${node.kind}` : 'nothing'}`)
      return
    }
    const target = (r: string, snap: Snapshot): string => this.linkTarget(this.abs(r), snap.nodes.get(r)?.sum.replace(/^link:/, '') ?? '')
    const got = target(rel, now)
    const was = before.nodes.get(rel)
    // On a path that was no link: the link that was moved there, i.e. a link of the drive before of the same name (a move
    // keeps the name), to its target (T7.10b review m-3: no longer any link of the drive before).
    const wants = was?.kind === 'link' ? [target(rel, before)] : [...before.nodes].filter(([r, n]) => n.kind === 'link' && basename(r) === basename(rel)).map(([r]) => target(r, before))
    if (!wants.includes(got)) this.problems.push(`after ${rel}: a link to ${show(got)}, expected one to ${wants.length ? wants.map((w) => show(w)).join(' or ') : `(no link of the drive before is named ${basename(rel)})`}`)
  }

  /** `after.outside: "unchanged"` (T7.0c): the outside folder holds exactly what was planted there, byte for byte. */
  private judgeOutside(): void {
    const was = this.outsidePlanted
    if (!was) return
    const now = scan(this.outside, this.linkless)
    for (const [rel, n] of was.nodes) {
      const m = now.nodes.get(rel)
      if (!m) this.problems.push(`outside: ${rel} is gone`)
      else if (m.kind !== n.kind || m.sum !== n.sum) this.problems.push(`outside: ${rel} changed`)
    }
    for (const rel of now.nodes.keys()) if (!was.nodes.has(rel)) this.problems.push(`outside: ${rel} is new`)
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
    // T7.10b round 7 (T7.4b STOP-3): under Git Bash a bash recorder writes MSYS paths (/tmp/…, /c/…), which Node reads as
    // a folder of the current drive (C:\tmp\…); Git Bash's own cygpath -w names the Windows path they mean.
    const ra = resolve(this.hn._fromMsys(a))
    const rb = resolve(this.hn._fromMsys(b))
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
        // `{root}` (start-file-cases/drive.json startedEnv) is the root without a trailing separator: at a letter root
        // (`kind: subst`, T7.0e S3) the letter and its colon, so the variables are `<L>:\` and `<L>:\model-manifests`.
        const r0 = this.cmdRootText()
        if (root !== `${r0}\\`) this.problems.push(`${what}: HILBERTRAUM_DRIVE_ROOT ${show(root ?? '(unset)')}, expected ${show(`${r0}\\`)}`)
        if (man !== `${r0}\\model-manifests`) this.problems.push(`${what}: HILBERTRAUM_MANIFESTS_DIR ${show(man ?? '(unset)')}, expected ${show(`${r0}\\model-manifests`)}`)
      }
      return
    }
    const want = this.bashRoot
    if (root !== want) this.problems.push(`${what}: HILBERTRAUM_DRIVE_ROOT ${show(root ?? '(unset)')}, expected ${show(want)}`)
    if (man !== `${want}/model-manifests`) this.problems.push(`${what}: HILBERTRAUM_MANIFESTS_DIR ${show(man ?? '(unset)')}, expected ${show(`${want}/model-manifests`)}`)
  }

  /**
   * The start file's `{root}` on cmd: the drive root without a trailing separator, so `{root}\` is what `%~dp0` names.
   * At a letter root (`kind: subst`, T7.0e S3) that is the letter and its colon (`Q:`), never `Q:\`.
   */
  private cmdRootText(): string {
    return this.root.replace(/\\+$/, '')
  }

  /** The root as the bash twin names it: apply.sh `cd "$(dirname "$0")/../.." && pwd`, a start file `cd "$(dirname "$0")" && pwd`. */
  private bashRoot = ''

  private computeBashRoot(ev: CaseEvent, env: Record<string, string>): void {
    if (this.twin === 'cmd') return
    if (this.journal) {
      // In the script's own working folder and environment (so its PWD, below a link), as the script will name it. A
      // joint row's resume inherits the PWD rule 1's `cd "$DIR/updates/applying"` gives it, `$DIR` the start file's own
      // folder as named from its full path (T7.13).
      const cwd = this.startCwd(ev)
      if (!fs.existsSync(cwd)) return
      const r = spawnSync(this.bash, ['-c', 'cd "$(dirname "$1")/../.." && pwd', 'hrh', './apply.sh'], { cwd, env: this.jointStart(ev) ? { ...env, PWD: cwd } : env, encoding: 'utf8', stdio: NO_STDIN, windowsHide: true })
      this.bashRoot = (r.stdout ?? '').replace(/\n$/, '')
    } else {
      // T7.10b round 13 (T7.0e round 3, m-2): the record's root line (5.6 "The order", at 9925cc94: `CDPATH=''
      // command cd "$(command dirname "$0")" && command pwd`), run from the start's own working folder with the start's
      // own name for itself: by a relative path (`bash.byRelativePath`) from the root's parent, else the full path.
      const rel = ev.bash?.byRelativePath === true
      const r = spawnSync(this.bash, ['-c', 'builtin cd "$HRH_CWD" && CDPATH=\'\' command cd "$(command dirname "$HRH_SF")" && command pwd'], {
        cwd: this.cwdDir,
        env: { ...env, HRH_CWD: rel ? dirname(this.root) : this.cwdDir, HRH_SF: rel ? `${basename(this.root)}/${this.scriptName}` : join(this.root, this.scriptName) },
        encoding: 'utf8',
        stdio: NO_STDIN,
        windowsHide: true
      })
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
      // T7.0e round 2 (m-2): the variables the apply inherited, each exactly, null for not defined (HRH_APPENV names them).
      if (typeof want.env === 'object') {
        const not = (v: string | null): string => (v === null ? '(not defined)' : show(v))
        for (const [k, v] of Object.entries(want.env)) {
          const got = r.env?.[k]
          if (got === undefined) this.problems.push(`started: the apply's record holds no ${k} (the apply-recorder records the names HRH_APPENV gives)`)
          else if (got !== v) this.problems.push(`started: the apply inherited ${k} ${not(got)}, expected ${not(v)}`)
        }
      }
      return
    }
    if (applies.length > 0) this.problems.push(`started: an apply started (${JSON.stringify(applies[0].argv)}), not expected`)
    if (apps.length !== 1) {
      // A stand-in that never recorded has its own problem, with whose it is (collectStarts, T7.10b round 3).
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
      // `unstated: updates/applying` lifts this check (T7.0c: the case's hold keeps a file there, so cmd's final line
      // starts the app after a removal that hold cut short; the line's order is still the record's).
      const lifted = (x.after?.unstated ?? []).some((u) => this.p(u) === 'updates/applying')
      if (r.applyingExisted !== false && !lifted) this.problems.push('started: updates/applying still existed when the app started (the CE-1 rule)')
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
      const r = spawnSync(this.bash, ['-c', 'cd "$HRH_A1" && for f in *; do printf "%s\\n" "$f"; done'], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true, env: { ...process.env, HRH_A1: this.abs(folder) } })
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
    const r = spawnSync(this.bash, ['-c', `cd "$HRH_A1" && ${glob}; true`], { encoding: 'utf8', stdio: NO_STDIN, windowsHide: true, env: { ...process.env, HRH_A1: this.root } })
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
    const rootText = this.twin === 'cmd' ? this.cmdRootText() : this.bashRoot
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

  /** `held` (T7.15): the drive as a `beforeLock` left it, which `unchanged` and `rest: unchanged` compare with. */
  async judge(x: Expect, before: Snapshot, after: Snapshot, records: StartRecord[], exit: number | null | 'timeout' | 'running', elapsed: number, probing = false, held: Snapshot | null = null): Promise<void> {
    if (x.log) {
      if (Array.isArray(x.log)) this.judgeLog(x.log, before, after, 'updates/update.log')
      else this.judgeLogInstances(x.log, before, after, 'updates/update.log')
    }
    if (x.lastResult) this.judgeLastResult(x.lastResult, before, after)
    const pickedRel = x.pick ? this.judgePick(x.pick, before, after) : null
    const pickedFrom = x.pick && pickedRel ? (x.pick.oneOf.map((p) => this.p(p)).find((p) => basename(p) === pickedRel) ?? null) : null
    this.judgeAfter(x.after, held ?? before, after, pickedFrom)
    if (probing) return
    // T7.10b round 16 (T7.8a review M-2): a start file makes no path the case does not name.
    if (!this.journal) this.judgeNewPaths(x, before, after, pickedRel, pickedFrom)
    // A start-file log of [] also means update.log is as before (start-file-cases/schema.md, "The expected end", its last
    // paragraph: judgeLog's "was created" and judgeNewPaths).
    this.judgeStarted(x, records, pickedRel)
    this.judgeExit(x, exit)
    if (x.budgetUsed !== undefined && x.state !== 'waiting' && elapsed < x.budgetUsed * 1000) this.problems.push(`budgetUsed: the run took ${elapsed} ms, less than the ${x.budgetUsed} s floor`)
    // T7.10b round 13 (T7.0e round 3, M-1): with `bash.stdout` the output cannot be captured where it cannot be written,
    // so `printed` is not judged; standard error, captured alone, must hold nothing (a message that cannot be written
    // costs only the message: record 5.6 "Every message before the start stands in `( … ) 2>/dev/null || true`").
    if (!this.journal && this.stdoutKind !== null) this.judgeStderrEmpty()
    else if (!this.journal) await this.judgePrinted(x, before, pickedRel)
  }

  /**
   * A joint row's start file (T7.13): rule 1 handed over, so it printed nothing and exited 0 (start-file-cases
   * r1-first-resume: printed [], exit 0; record 5.6 "Rule 1": the block ends in `exit /b 0` / `exit 0`).
   */
  private judgeJointStart(exit: number | null | 'timeout' | 'running'): void {
    if (exit !== 0) this.problems.push(`joint: the start file exited ${String(exit)}, expected 0 (rule 1 hands over and exits 0)`)
    const got = fs.existsSync(this.outFile()) ? fs.readFileSync(this.outFile()) : Buffer.alloc(0)
    if (got.length > 0) this.problems.push(`joint: the start file printed ${show(got)}, expected nothing (rule 1 prints nothing when it hands over)`)
  }

  private judgeStderrEmpty(): void {
    const got = fs.existsSync(this.outFile()) ? fs.readFileSync(this.outFile()) : Buffer.alloc(0)
    if (got.length > 0) this.problems.push(`printed: bash.stdout ${this.stdoutKind}: standard error must hold nothing, it holds ${show(got)}`)
  }
}

/** `path` lies in the folder `dir` (case folded on Windows). */
function isUnder(path: string, dir: string): boolean {
  const rel = relative(resolve(dir), resolve(path))
  return rel !== '' && !rel.startsWith('..') && !/^[a-zA-Z]:/.test(rel)
}

/** The fixed delay of a hold or a live process released `until: delay`: below every budget such a case uses (30 s). */
const DELAY_MS = 1_500

/**
 * Whether `got` (the appended lines, in order) is an interleaving of `one` and `other` (each matched in order, each line
 * used once, nothing left over): the log of two instances (T7.0c `log.instances`). reach holds every i for which the
 * first k lines are one[0..i) and other[0..k-i) interleaved.
 */
export function interleaves(got: readonly string[], one: readonly RegExp[], other: readonly RegExp[]): boolean {
  if (got.length !== one.length + other.length) return false
  let reach = new Set<number>([0])
  for (let k = 0; k < got.length; k++) {
    const next = new Set<number>()
    for (const i of reach) {
      const j = k - i
      if (i < one.length && one[i].test(got[k])) next.add(i + 1)
      if (j < other.length && other[j].test(got[k])) next.add(i)
    }
    reach = next
    if (reach.size === 0) return false
  }
  return reach.has(one.length)
}

/** A hold's time in ms: `end` none (null), `delay` the harness's 1.5 s, `<n>s` that many seconds (T7.0c). */
export function holdMs(until: Hold['until']): number | null {
  if (until === 'end') return null
  if (until === 'delay') return DELAY_MS
  const m = /^(\d+)s$/.exec(until)
  if (!m) throw new Error(`a hold until ${until}: not end, delay or <n>s`)
  return Number(m[1]) * 1000
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * PR-7a CI round 1 (U1): a process as apply.sh's wait gate reads it (hr_gate; record 5.5, "Wait, macOS and Linux"):
 * `LC_ALL=C TZ=UTC ps -p <pid> -o comm=` and `-o stat=`, each with its blanks folded to one space (hr_norm); empty when
 * ps names none.
 */
function gateRead(pid: number): { comm: string; stat: string } {
  const env = { ...process.env, LC_ALL: 'C', TZ: 'UTC' }
  const field = (f: string): string => (spawnSync('ps', ['-p', String(pid), '-o', `${f}=`], { encoding: 'utf8', env }).stdout ?? '').trim().split(/\s+/).join(' ')
  return { comm: field('comm'), stat: field('stat') }
}

/** gateRead judged as the gate judges it: the name's part after its last / is `comm`, and the state is a zombie (Z…) or not. */
function gateState(pid: number, comm: string): 'running' | 'zombie' | 'other' {
  const r = gateRead(pid)
  if (r.comm === '' || r.stat === '' || r.comm.split('/').pop() !== comm) return 'other'
  return r.stat.startsWith('Z') ? 'zombie' : 'running'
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
// the repo's. Exit 0 when the end is the case's (PASS), 1 when not (FAIL, or HARNESS: the harness itself could not
// build or judge the run), 3 when the run proved nothing and is skipped (SKIPPED with the reason: a `when: created` hold
// taken too late, two instances that never met; never a pass, T7.10b review M-1; a held name the script never wrote
// fails, PR-7a exit review L-2), 2 on a usage error.

/** A run's verdict, as both `run` and `sweep` print it, and `run`'s exit code (T7.10b review M-1: the two agree). */
export function verdictOf(r: Pick<RunResult, 'problems' | 'skipped'>): { word: 'pass' | 'fail' | 'skipped' | 'HARNESS'; code: 0 | 1 | 3 } {
  if (r.problems.some((p) => p.startsWith('harness:'))) return { word: 'HARNESS', code: 1 }
  if (r.skipped) return { word: 'skipped', code: 3 }
  return r.problems.length === 0 ? { word: 'pass', code: 0 } : { word: 'fail', code: 1 }
}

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
    // Options: --script <name>=<path> (repeatable), --wait <ms>, --ids <file> (only the plain rows of those case ids, one
    // per line; no root row unless --roots names its roots), --roots <id,id> (only those roots' rows), --twin <twin>,
    // --problems (print every problem line of a failing row).
    const scripts: Record<string, string> = {}
    const all = [a4, ...rest].filter((x): x is string => x !== undefined)
    let waitMs = 3_000
    let ids: Set<string> | null = null
    let rootIds: Set<string> | null = null
    let onlyTwin: string | null = null
    let full = false
    // --any-system: run a twin whose system is not this host's (the command twin in WSL with a Mac's stand-ins first on
    // PATH, as T7.3 did); every other skip reason stands.
    let anySystem = false
    for (let i = 0; i < all.length; i++) {
      if (all[i] === '--script') {
        const [n, ...p] = (all[++i] ?? '').split('=')
        scripts[n] = resolve(p.join('='))
      } else if (all[i] === '--wait') waitMs = Number(all[++i])
      else if (all[i] === '--ids') ids = new Set(fs.readFileSync(all[++i] ?? '', 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean))
      else if (all[i] === '--roots') rootIds = new Set((all[++i] ?? '').split(',').filter(Boolean))
      else if (all[i] === '--twin') onlyTwin = all[++i] ?? null
      else if (all[i] === '--problems') full = true
      else if (all[i] === '--any-system') anySystem = true
    }
    const s = loadSuite(suiteArg)
    // With --any-system and one twin, the rows are made for a host of that twin's system (its other conditions stand).
    const asHost: Host = anySystem && onlyTwin && onlyTwin in TWIN_OS ? { ...host(), os: TWIN_OS[onlyTwin as 'cmd' | 'sh' | 'command'] } : host()
    const plain = rowsFor(suiteArg, a3, [...new Set(s.fileOf.values())], asHost).filter((r) => ids === null || ids.has(r.caseId))
    const roots = ids !== null && rootIds === null ? [] : rootRowsFor(suiteArg, a3, asHost).filter((r) => (r.box === null || !r.box.includes('full product')) && (rootIds === null || rootIds.has(r.root?.id ?? '')))
    const rows = [...plain, ...roots].filter((r) => onlyTwin === null || r.twin === onlyTwin)
    const hn = new Harness({ childMs: 60_000, waitMs, scripts })
    // T7.2 review S6: a `needs: slow` row waits longer than a CI row may (a full budget of 30 s), so the sweep gives it the
    // box's own budget; a correct script's sweep can then be all green.
    const slowHn = new Harness({ childMs: 600_000, waitMs, scripts })
    let harnessErrors = 0
    for (const row of rows) {
      if (row.skip) {
        console.log(`skip ${row.title} -- ${row.skip}`)
        continue
      }
      const r = await (row.box?.includes('needs slow') ? slowHn : hn).run(row)
      const bad = r.problems.filter((p) => p.startsWith('harness:'))
      harnessErrors += bad.length > 0 ? 1 : 0
      const verdict = verdictOf(r).word
      console.log(`${verdict} ${row.title} ${r.ms} ms${bad.length > 0 ? `\n  ${bad.join('\n  ')}` : r.skipped ? ` (${r.skipped})` : ` (${r.problems.length} problems: ${r.problems.map((p) => p.split(':')[0]).join(', ')})`}`)
      if (full && verdict === 'fail') for (const p of r.problems) console.log(`    | ${p.split('\n').join('\n    | ')}`)
      const why = await removeDrive(r.dir, waitMs)
      if (why !== null) console.log(`  scratch left at ${r.dir}: ${why}`)
    }
    hn.dispose()
    slowHn.dispose()
    await endProcessWatch()
    console.log(`rows with a harness error: ${harnessErrors}`)
    return harnessErrors === 0 ? 0 : 1
  }
  if (verb === 'joint' && (suiteArg === 'cmd' || suiteArg === 'sh')) {
    // T7.13: the joint rows of a script twin (cmd; sh for both bash twins) this host can run, each with its time, against
    // the scripts given (--script <name>=<path>: an apply script or a start file; the repo's otherwise). Options: --twin
    // <twin>, --ids <id,id> (only those cases), --any-system (as sweep's), --problems.
    const scripts: Record<string, string> = {}
    const all = [a3, a4, ...rest].filter((x): x is string => x !== undefined)
    let onlyTwin: string | null = null
    let ids: Set<string> | null = null
    let anySystem = false
    let full = false
    let withLog = false
    for (let i = 0; i < all.length; i++) {
      if (all[i] === '--script') {
        const [n, ...p] = (all[++i] ?? '').split('=')
        scripts[n] = resolve(p.join('='))
      } else if (all[i] === '--twin') onlyTwin = all[++i] ?? null
      else if (all[i] === '--ids') ids = new Set((all[++i] ?? '').split(',').filter(Boolean))
      else if (all[i] === '--any-system') anySystem = true
      else if (all[i] === '--problems') full = true
      else if (all[i] === '--log') withLog = true
    }
    const asHost: Host = anySystem && onlyTwin && onlyTwin in TWIN_OS ? { ...host(), os: TWIN_OS[onlyTwin as 'cmd' | 'sh' | 'command'] } : host()
    const rows = jointRowsFor(suiteArg, asHost).filter((r) => (onlyTwin === null || r.twin === onlyTwin) && (ids === null || ids.has(r.caseId)))
    const hn = new Harness({ childMs: 60_000, waitMs: 15_000, scripts, ...(withLog ? { log: (l: string) => console.log(`  ${l}`) } : {}) })
    let failed = 0
    const t0 = Date.now()
    for (const row of rows) {
      if (row.skip) {
        console.log(`skip ${row.title} -- ${row.skip}`)
        continue
      }
      const r = await hn.run(row, undefined, { settleMs: 45_000 })
      const v = verdictOf(r).word
      if (v !== 'pass') failed++
      console.log(`${v} ${row.title} ${r.ms} ms${r.skipped ? ` (${r.skipped})` : r.problems.length > 0 ? ` (${r.problems.length} problems: ${r.problems.map((p) => p.split(':')[0]).join(', ')})` : ''}`)
      if (full && v !== 'pass') for (const p of r.problems) console.log(`    | ${p.split('\n').join('\n    | ')}`)
      // A passing row's scratch goes; a failing one's stays for a look (removed by the next harness once this one ends).
      const why = v === 'pass' ? await removeDrive(r.dir, 15_000) : `kept (${v})`
      if (why !== null) console.log(`  scratch left at ${r.dir}: ${why}`)
    }
    hn.dispose()
    await endProcessWatch()
    console.log(`joint rows: ${rows.length}, not passed: ${failed}, ${Date.now() - t0} ms`)
    return failed === 0 ? 0 : 1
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
  // T7.10b round 15: without --root, the root the case names (`before.root`), else the plain root.
  const root = rootId ? suite.roots.names.find((n) => n.id === rootId) ?? null : caseRoot(suite, c)
  const { skip, box } = conditions(suite, c, twin, host(), root?.needs ?? [])
  if (skip) console.log(`note: a row would skip here: ${skip}`)
  if (box) console.log(`note: a row is box-only: ${box}`)
  const hn = new Harness({ childMs: 120_000, waitMs: 20_000, scripts, log: (l) => console.log(l) })
  const r = await hn.run({ suite: suiteArg, caseId: c.id, file: suite.fileOf.get(c.id) ?? '', twin, root, title: c.id, skip, box })
  const v = verdictOf(r)
  const title = `${c.id} [${twin}]${root ? ` root=${root.id}` : ''}`
  if (v.word === 'skipped') console.log(`SKIPPED ${title} in ${r.ms} ms: ${r.skipped}`)
  else console.log(v.word === 'pass' ? `PASS ${title} in ${r.ms} ms` : `${v.word.toUpperCase()} ${title} in ${r.ms} ms\n  ${r.problems.join('\n  ')}`)
  if (v.word === 'pass' && !rest.includes('--keep')) {
    const why = await removeDrive(r.dir, 20_000)
    if (why !== null) console.log(`scratch left at ${r.dir}: ${why}`)
  } else console.log(`scratch (kept): ${r.dir}`)
  hn.dispose()
  await endProcessWatch()
  return v.code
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
