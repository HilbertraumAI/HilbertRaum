// The update service (app-update W-4, W-5, W-82; F-5, F-14's service half, F-21's refusal; docs/app-updates.md §3.5,
// §3.6, §4.5): one object per process behind the update channels callable while locked (T6.3 registers its first
// four methods as `updates:importFile`, `updates:status`, `updates:cancel` and `updates:discardStaged`, T6.10a the fifth
// as `updates:supportDetails`, §5.9's block, T7.1 the sixth as `updates:handoff`, §5.4's checks before the lock, and
// T7.9 the seventh as `updates:notice`, §5.7's notice channel), built with its start step. It runs an update file's import in the
// record's order over the reader (bundle.ts) and the drive's functions (staging.ts), holds the run's state, the one-time old-file token, the staged update and the sweep's notice, and writes
// every update.log line of the import from the facts each verdict carries. Every answer is a typed code with its
// parameters (shared/updates/import-types.ts), never copy, never an address, never a path.
//
// The order of a call to importFile (record §4.5, its first row): a run already going, a discard, or the start step's
// sweep still going when the channels' wait ends: `busy`; a call that hands back a token: not live, `expired`, live,
// spent now; (0) older than the drive (T7.9 part B: the call's one listing of the root; no line); an empty key set:
// UPD-NOT-AVAILABLE; a root that is no prepared drive: UPD-NOT-A-DRIVE
// (nothing read or written under it, F-21); the policy, read from disk once for the run (managed, invalid; its cap is
// the payload check's); the drive's checks before the dialog (staging.ts); the dialog (main's own, handed in); the
// reader's checks (bundle.ts); the checks before the data pass (staging.ts); the old-file stop (a new token, nothing
// removed); the data pass; the commit. A run checks for a cancel when the dialog returns, between two checks, and once
// after the data pass, right before the commit; the reader asks the same hook at its own points. A refusal before the
// dialog writes its line only when the last import line this process wrote was not the same code from a check before the
// dialog (N-7). `staged` is null from the moment a run or a discard may have removed the staged update (§3.5): the data
// pass of its version (or of one equal after the folder-name fold), a commit that ends refused, a discard of it answered
// `not-staged` or refused UPD-CANT-WRITE-DRIVE.
//
// The start step (record §4.5 "The start step", CF-54): on a prepared drive only, never throwing. Its synchronous part
// lists the root and lstats `updates/` (the links row: a real folder by lstat and workspace-vault.ts's
// folderContainment), runs step (1)'s decision (handoff.ts: a finished or dead `updates/applying/`, or one A3 names), and
// lstats `updates/applying/` (step (2): present, or a stat that fails other than with ENOENT, means no sweep for this
// process). Its asynchronous part (a removal step (1) decided, its final lstat, then the sweep: staging.ts's planSweep
// and carryOutSweep, awaited calls that yield between entries) starts on a later turn of the event loop, so after
// initBackend has returned or thrown; every
// method waits for it until it ends or 10 s after it started, whichever comes first, and a call after that never waits.
//
// The start confirmation (record §5.7 "When an app confirms", "The confirmation module"; T7.5a part A2, T7.11):
// `confirmAtWindowUp`, which main calls when its first window shows on the backend start's success path, runs
// confirm.ts's confirmation once per process, after step (1)'s removal alone (at most 10 s, never the sweep). A newly
// made marker sets `status.drive.updated` for the process and tells the audit hook `update_applied`; one the hook drops
// is kept and handed over again at the next `workspaceUnlocked` (record §8.6). It is no run (Q12). A `status` call made
// while it runs answers once it has ended, but waits at most START_WAIT_MS from the call (T7.9 rulings Q11); so does one
// made after main said that it comes (`expectConfirmationAtWindowUp`, before the window's page loads: T7.9 part A fix
// round, R-4). Once one call has waited its whole bound with the confirmation still going, later calls do not wait (R-5).
//
// The outcome notices and the notice channel (record §5.7 "`updates:status`'s PR-7b fields", "The notice channel",
// "When a shown notice is logged"; T7.9 part A): `status.drive.outcome` and `lastAttempt` come from the offer's one read
// of `last-result.txt` (outcome.ts computes them), under the same 250 ms rule and held as the offer is. `notice` answers
// the window's `shown` and `closed`: one `notice` line per code and process, only for a notice that holds by these
// reads; a counted `closed` of an outcome ends `outcome` for the process and writes `last-result.seen` (outcome.ts's
// writeSeenLine), and for a rolled-back version tells the audit hook `update_rolled_back`, kept as `update_applied` is.
//
// What it does not do: open the file dialog (main hands its own in), register a channel or check a sender (T6.3), read
// or write anything under `workspace/`, or read anything under a root that is no prepared drive. It writes on the drive
// only through staging.ts, the reader's data pass into the folders staging made, confirm.ts (through the staging
// calls), outcome.ts's write of `last-result.seen` and the update.log appender. It takes
// every host value from its caller (the paths, the key set, the running version, the system and its version, the
// clock, the reads, the dialog, the appender and the file-system calls), so it runs in Node without Electron.

import { randomUUID } from 'node:crypto'
import { lstatSync, readdirSync } from 'node:fs'
import { open, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { bareSyscall } from '../failure-for-log'
import { renameWithRetry } from '../fs-retry'
import { logRedactionRoots } from '../log-redact'
import { log } from '../logging'
import type { UpdatePolicy } from '../policy'
import type { ResolvedPaths } from '../workspace'
import { folderContainment } from '../workspace-vault'
import { readUpdateFile, type BundleFileSystem, type CheckedUpdateFile } from './bundle'
import { confirmStart } from './confirm'
import { driveAppVersion, type DriveReleaseRead, type RootApp } from './drive-release'
import type { UpdateKey } from './envelope'
import {
  checkDriveForContinue,
  checkStaged,
  continueByLastResult,
  continueCap,
  handoffNamesThisComputer,
  handoffRequestOf,
  HANDOFF_TRIES,
  oneStagedVersion,
  readHandoffFile,
  resetMarkersOnAnotherComputer,
  restartByLastResult,
  type HandoffRead,
  type Step1,
  type Step1Decision,
  type Step1End,
  type Step1Facts,
  type Step1Plan,
  type VerifiedScript
} from './handoff'
import { goBackBeforeApplying, goBackOffered, goBackTargetOf, readBundledScripts, recordCheckOf, type GoBackDeps } from './go-back'
import { handOff, type AfterLockParts, type HandoffControl, type LockOutcome } from './handoff-spawn'
import { readKeptEnvelope, type KeptEnvelope } from './kept-envelope'
import type { KitSupportRead } from './kit-support'
import { appendHelperBlocked, failedHandoffCount, readLastResultForCount, type LastResultCountRead, type ThisComputer } from './last-result'
import { foldMemberName } from './member-name'
import { olderThanDrive as olderThanDriveOf } from './older-than-drive'
import {
  isOutcomeCode,
  lastAttemptOf,
  noticeRequestOf,
  outcomeOf,
  readSeenLine,
  withOffer,
  writeSeenLine,
  type GoBackTarget,
  type OutcomeRead,
  type ReverseFacts
} from './outcome'
import type { PayloadInput } from './payload'
import type { PostUpdateHook, PostUpdateState } from './post-update'
import {
  UPDATES_FOLDER,
  carryOutSweep,
  checkBeforeDataPass,
  checkDriveBeforeDialog,
  commitStaged,
  discardStaged as discardOnDrive,
  discardedLogFields,
  logVersion,
  planSweep,
  probeDrive,
  removeStagingFolders,
  requestedVersion,
  startDataPass,
  sweptLogFields,
  testRealFolder,
  type RemovalFailure,
  type StagingContext,
  type StagingFileSystem,
  type UpdatesDrive
} from './staging'
import { buildSupportFields, supportBlockText, type SupportDriveInput } from './support-details'
import { handoffLogVersion, type UpdateLogEvent, type UpdateLogField, type UpdateLogPaths } from './update-log'
import { compareSemver, parseSemver, type Semver } from './version'
import { isSupportReferenceCode } from '../../../shared/updates/support-reference'
import type { AcceptedPayload, UpdateSystem } from '../../../shared/updates/types'
import type {
  CancelAnswer,
  DamagedOnDriveNotice,
  DiscardStagedAnswer,
  HandoffAnswer,
  HandoffRefusal,
  HandoffRunStatus,
  ImportFileAnswer,
  ImportIoCause,
  ImportOnlyRefusal,
  ImportRefusal,
  ImportRunStatus,
  ImportUpdateFacts,
  ImportWarning,
  NoticeAnswer,
  StagingLinkName,
  StagingRefused,
  SupportDetailsAnswer,
  SupportEndStatus,
  UpdateLastAttempt,
  UpdateNoticeCode,
  UpdatePolicyStatus,
  UpdateOffer,
  UpdateSummaryMap,
  UpdatesDriveStatus,
  UpdatesUpdated,
  UpdatesStatus
} from '../../../shared/updates/import-types'

/** The channels' one wait for the start step's sweep, from its start (record §4.5 "The start step"). */
export const START_WAIT_MS = 10_000
/** The drive part of `status` is read at most once per this many milliseconds of the monotonic clock, and never while a
 *  run or a discard goes (§3.5). */
export const DRIVE_READS_MS = 250

const APPLYING_FOLDER = 'applying'
/** The codes an I/O error gives: only their lines carry `err` and `syscall` (§4.5's events). */
const IO_CODES: ReadonlySet<string> = new Set(['UPD-DRIVE-READ-ONLY', 'UPD-DRIVE-FULL', 'UPD-FILE-TOO-BIG-FOR-DRIVE', 'UPD-CANT-READ-FILE', 'UPD-CANT-WRITE-DRIVE'])

// ---- what the service is handed

/** The synchronous calls of the start step and of `status`'s drive reads: lstats and one listing, never a write. */
export interface StartFileSystem {
  readdirSync(path: string): string[]
  lstatSync(path: string): { isDirectory(): boolean; isSymbolicLink(): boolean }
}

/** node:fs's own, as main hands them in. */
export const NODE_START_FS: StartFileSystem = {
  readdirSync: (path) => readdirSync(path),
  lstatSync: (path) => lstatSync(path)
}

/** What the reader is handed (bundle.ts may import only its siblings): node:fs/promises, with fs-retry.ts's rename. */
export const NODE_BUNDLE_FS: BundleFileSystem = {
  open: (path, flags) => open(path, flags),
  rename: (from, to) => renameWithRetry(from, to),
  unlink: (path) => unlink(path)
}

/** The computer the import runs on (CF-50): the system whose rules apply, and what the payload check reads of it. */
export interface UpdateHost {
  /** process.platform. */
  readonly platform: NodeJS.Platform
  /** process.getSystemVersion() on Windows and macOS (read once per import). */
  osVersion(): string | null
  /** The runtime glibc on Linux (process.report's glibcVersionRuntime), or null. */
  glibc(): string | null
  /** The UI language, one of release 1's ten codes (the summary shown). */
  uiLanguage(): string
}

export interface UpdateClock {
  /** The wall clock in milliseconds (Date.now): the payload check's `now`, read once per import. */
  now(): number
  /** A monotonic clock in milliseconds (performance.now): the 250 ms of status's drive reads. */
  monotonic(): number
}

/** The reads the service makes on the drive, each its module's own (policy.ts, drive-release.ts, kit-support.ts). */
export interface UpdateReads {
  /** readUpdatePolicy(configPath): read from disk at every call. */
  policy(configPath: string): UpdatePolicy
  /** readDriveRelease(rootPath). */
  driveRelease(rootPath: string): DriveReleaseRead
  /** rootApps(rootPath): throws when the root cannot be listed (the payload check then takes null). */
  rootApps(rootPath: string): readonly RootApp[]
  /** readKitSupport(rootPath). */
  kitSupport(rootPath: string): KitSupportRead
  /** The build date (record §5.10's reader), or null. */
  buildDate(): string | null
}

/** A content-free event for the workspace's audit log (record §8.6, W-18): what the audit sink is told. `update_applied`
 *  (T7.5a part A2): the start confirmation newly made `confirmed/<V>_<os>`. `update_rolled_back` (T7.9 part A): a counted
 *  `closed` of UPD-FALLBACK, UPD-FALLBACK-AGAIN or UPD-BLOCKED whose write of `last-result.seen` succeeded; `version`
 *  the line's, the one that did not start. */
export interface UpdateAuditEvent {
  readonly event: 'update_staged' | 'update_applied' | 'update_rolled_back'
  readonly version: string
}
/** Whether the sink wrote the event, or dropped it because the workspace admits no work (record §5.7 "The confirmation
 *  module": the hook answers whether it wrote). */
export type UpdateAuditAnswer = 'written' | 'dropped'
export type UpdateAuditHook = (event: UpdateAuditEvent) => UpdateAuditAnswer

export interface UpdateServiceDeps {
  /** The layout (resolvePaths), or null in a failure state that has none: answered as a root that is no prepared drive. */
  readonly paths: Pick<ResolvedPaths, 'rootPath' | 'configPath' | 'isPreparedDrive'> | null
  /** The embedded key set (keys.ts, parseKeySet's keys); empty: every import answers UPD-NOT-AVAILABLE. */
  readonly keys: readonly UpdateKey[]
  /** The app's own version, parsed. */
  readonly runningVersion: Semver
  readonly host: UpdateHost
  readonly clock: UpdateClock
  readonly reads: UpdateReads
  /** Main's file dialog for the window that called (one file, the update file filters): a path, or null when closed. A
   *  dialog that cannot open counts as closed. */
  readonly chooseFile: (caller: unknown) => Promise<string | null>
  /** update-log.ts's appendUpdateLogLine: true when the line was written. */
  readonly appendLog: (paths: UpdateLogPaths, event: UpdateLogEvent, fields: readonly UpdateLogField[]) => boolean
  readonly fs: { readonly bundle: BundleFileSystem; readonly staging: StagingFileSystem; readonly start: StartFileSystem }
  /** Step (1) in the start step (CF-54; record §5.4 "Step (1)'s place in the start step"): its decision runs once
   *  `updates/` is found a real folder, before step (2) and the sweep, so before any channel answers; a removal it
   *  decides runs in the asynchronous part, before step (2)'s final lstat and the sweep. handoff.ts's createStep1. */
  readonly startHook?: Pick<Step1, 'decide' | 'remove'>
  /** What `updates:handoff` and the offer are handed (T7.1). */
  readonly handoff: HandoffDeps
  /** The post-update hook (F-22 "P8 adds", record §6.9; T8.3), built by update-service-deps.ts: started right after the
   *  start confirmation, in the same run of `confirm()`, and never awaited. A service built without it confirms alone,
   *  as P7's golden `confirm/` states. */
  readonly postUpdate?: PostUpdateHook
}

/** #935's question and #888's save as `updates:handoff` awaits them: go on, or the hand-off is aborted. */
export type HandoffGoOn = 'go-on' | 'aborted'

/** #935's answer (part B): aborted, or go on with the ids (`DocTaskStatus.jobId`) of the tasks the question named and the
 *  user agreed to stop ("Update anyway"; none when nothing was asked), which the re-test at `confirm` does not count. */
export type HandoffTasksAnswer = { readonly kind: 'aborted' } | { readonly kind: 'go-on'; readonly agreed: readonly string[] }

/**
 * Main's questions at `confirm` (T7.1 part B; record §5.4 "`busy` and the token", "Order before the lock"): #935's
 * question and #888's save, main's own dialogs with the update's labels (close-guard.ts's handoffQuestionsFor), set on
 * the service where the quit is set (backend-start.ts's oneUpdateService); none set means none can be asked, and the call
 * aborts.
 */
export interface HandoffQuestions {
  /** #935's question, asked when a text recognition or a translation runs or waits; `about` for a `back` call (T7.5b
   *  part B: F-14 (P8 adds), §6.10 "The order"), none for the others. */
  askTasks(about?: HandoffQuestionAbout): Promise<HandoffTasksAnswer>
  /** #888's save of the window's changes; `about` as `askTasks`'. */
  saveChanges(about?: HandoffQuestionAbout): Promise<HandoffGoOn>
  /** #935's case tested again at `confirm`: true when a text recognition or a translation runs or waits now that is not
   *  one of the `agreed` ids (started or queued since the question). */
  tasksRunning(agreed: readonly string[]): boolean
}

/** What the two questions before a `back` call's `confirm` are about (T7.5b part B; record §6.10 "The order"; T8.C's
 *  deck §3.2): "Go back" to `goBackTo`, which their texts name. */
export interface HandoffQuestionAbout {
  readonly goBackTo: string
}

/** What "Restart and update" and "Continue the update" are handed (record §5.4 "Order before the lock"). */
export interface HandoffDeps {
  /** Step (1) inside "Continue the update" (its finished-or-dead test) and its removal (handoff.ts's createStep1). */
  readonly step1: Pick<Step1, 'decideNow' | 'remove'>
  /** The start's older-than-drive answer (T7.9 part B; record §4.5 "The start step" (0)): the deps module's one read of
   *  the root, the one the start took (update-service-deps.ts's olderThanDriveAtStart): the newer version the drive
   *  holds, or null; it throws when that read failed. Asked once, by the start step. The later checks are the service's
   *  own, over `reads.rootApps`. */
  olderThanDrive(): { readonly version: string } | null
  /** The precondition (handoff.ts's isDriveApp): the running app is the drive's app. */
  driveApp(): boolean
  /** The app's synced-folder check of the drive root (synced-folder.ts). */
  syncedFolder(root: string): Promise<boolean>
  /** This computer's system token and boot time (record §5.3 `boot`). */
  computer(): ThisComputer
  /** What the hand-off after the lock is handed (T7.1 part A2: the spawn's facts, the helper-blocked box). A service
   *  built without it cannot hand off: its `confirm` rejects, as one with no quit does. */
  readonly afterLock?: AfterLockParts
  /** "Go back to version {n}" (P8, T7.5b; record §6.10): the bundle's place and the calls its reads and writes make. A
   *  service built without it never offers "Go back" (`drive.goBack` null; a `back` call answers `none`). */
  readonly goBack?: GoBackDeps
}

/** A hand-off a `confirm` redeemed: what the quit hands off. `calledOff` ends it before the lock (the quit stopped:
 *  rulings Q8): `handoff-aborted` once, status's held reads released, and the service is no longer occupied by it.
 *  `afterLock` is the rest, once the quit's lock answered (T7.1 part A2): after `clean` the writes of `applying/`, the
 *  spawn, the wait and the box (handoff-spawn.ts); after `working_copy_lost` or `failed` one `handoff-refused` line and
 *  nothing written. It never throws; the quit's lifecycle exits once it resolves. */
export interface ArmedHandoff {
  /** P8 (T7.5b): `back`, a redeemed "Go back", whose `version` is the running version (the one it leaves). */
  readonly action: 'restart' | 'continue' | 'back'
  readonly version: string | null
  /** The version as its update.log lines name it (V, or `unknown`). */
  readonly logVersion: string
  /** The apply scripts as the verification read them (restart), by member name; null for `continue`. */
  readonly scripts: ReadonlyMap<string, VerifiedScript> | null
  calledOff(): void
  afterLock(outcome: LockOutcome, control: HandoffControl): Promise<void>
}

/** The quit a redeemed `confirm` starts (set where the app's quit lives; none set means none can start). */
export type HandoffQuit = (armed: ArmedHandoff) => void

/** The seven channels' methods (record §3.5, §5.4, §5.7, §5.9), the audit sink the normal start sets and the failure
 *  state never sets, and the hand-off's quit and questions. */
export interface UpdateService {
  importFile(argument?: unknown, caller?: unknown): Promise<ImportFileAnswer>
  status(): Promise<UpdatesStatus>
  cancel(): Promise<CancelAnswer>
  discardStaged(argument?: unknown): Promise<DiscardStagedAnswer>
  /** "Copy details for support" (record §5.9): the block, never a refusal. */
  supportDetails(argument?: unknown): Promise<SupportDetailsAnswer>
  /** "Restart and update", "Continue the update", "Go back to version {n}" (P8, T7.5b; record §6.10 "The channel") and
   *  their confirmation (record §5.4 "The channel"). */
  handoff(argument?: unknown): Promise<HandoffAnswer>
  /** A notice the window showed or closed (record §5.7 "The notice channel"): `noted` or `ignored`, never a refusal. */
  notice(argument?: unknown): Promise<NoticeAnswer>
  setAuditHook(hook: UpdateAuditHook | null): void
  setHandoffQuit(quit: HandoffQuit | null): void
  setHandoffQuestions(questions: HandoffQuestions | null): void
  /** The start confirmation comes at window up (T7.9 part A fix round, R-4): main says so before the window's page
   *  loads, on the start path that calls `confirmAtWindowUp`; a `status` call made after this and before the
   *  confirmation ends waits for it, as for one that runs (Q11). It starts nothing, reads nothing, never throws. */
  expectConfirmationAtWindowUp(): void
  /** The start confirmation (record §5.7 "When an app confirms"; T7.5a part A2), which main calls when its first window
   *  shows, on the backend start's success path only: once per process (a later call answers the first call's run),
   *  never rejecting. */
  confirmAtWindowUp(): Promise<void>
  /** The workspace was unlocked or created (index.ts's `onUnlocked`): an audit event the hook dropped is handed over
   *  again, once (record §8.6). Never throws. */
  workspaceUnlocked(): void
  /** The older-than-drive check at main's three moments (T7.9 part B; record §5.7 "Later in a run": `second-instance`,
   *  `activate`, before each unlock attempt): one listing of the drive's root; the first "yes" is kept for the run. The
   *  kept "yes", or null (off a prepared drive, a drive not newer, or a listing that failed: nothing kept then). Writes
   *  nothing, never throws. */
  checkOlderThanDrive(): { readonly version: string } | null
  /** The kept older-than-drive "yes" (the start's or a later one), or null. Reads nothing, never throws. */
  keptOlderThanDrive(): { readonly version: string } | null
  /** This process's start failed (the start-failure card; never the third start mode): main says so once, right after
   *  the runner's answer. No hook runs in this process, so "Go back" is offered without the hook's condition (the
   *  owner's C22; record §6.10 "When it is offered"; T8.8a fix round 1, K10). It starts nothing, reads nothing, never
   *  throws. */
  startFailed(): void
}

// ---- small helpers

const IDLE: ImportRunStatus = Object.freeze({ state: 'idle' })
const CHECKING: ImportRunStatus = Object.freeze({ state: 'checking' })
const CHOOSING: ImportRunStatus = Object.freeze({ state: 'choosing' })
const BUSY = Object.freeze({ kind: 'busy' as const })
const EXPIRED = Object.freeze({ kind: 'expired' as const })
const CLOSED = Object.freeze({ kind: 'closed' as const })
const NO_DRIVE: UpdatesDriveStatus = Object.freeze({ kind: 'none' })

/** An error's code when it is one (an errno or a Node code, never a message), for app.log. */
function codeOf(error: unknown): string | null {
  try {
    const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
    return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,39}$/.test(code) ? code : null
  } catch {
    return null
  }
}

function syscallOf(error: unknown): string | null {
  try {
    return bareSyscall(typeof error === 'object' && error !== null ? (error as { syscall?: unknown }).syscall : undefined)
  } catch {
    return null
  }
}

/** app.log, by a fixed reason and the error's code and bare system call, never a path. */
function report(reason: string, error: unknown): void {
  try {
    log.warn(`Update service: ${reason}`, { code: codeOf(error), syscall: syscallOf(error) })
  } catch {
    /* the log is best-effort */
  }
}

function reportCause(reason: string, cause: ImportIoCause | null, extra: Record<string, unknown> = {}): void {
  try {
    log.warn(`Update service: ${reason}`, { ...extra, code: codeOf(cause), syscall: bareSyscall(cause?.syscall) })
  } catch {
    /* the log is best-effort */
  }
}

/** Why step (1) left `updates/applying/`, for app.log: a read that failed, or more than 64 entries (a live lock says
 *  nothing there). */
function reportHeld(decision: Extract<Step1Decision, { kind: 'held' }>): void {
  if (decision.why === 'read-failed') reportCause('step (1) could not read updates/applying/', decision.cause)
  else if (decision.why === 'too-many') reportCause('step (1) found more than 64 entries in updates/applying/', null)
}

function quietly<T>(fallback: T, read: () => T): T {
  try {
    return read()
  } catch {
    return fallback
  }
}

const yesNo = (flag: boolean): string => (flag ? 'yes' : 'no')

/** The system whose payload rules apply: release 1's three (anything else is checked as Linux is). */
const systemOf = (platform: NodeJS.Platform): UpdateSystem => (platform === 'win32' || platform === 'darwin' ? platform : 'linux')

type UpdatesFound = { readonly kind: 'absent' } | { readonly kind: 'real'; readonly dir: string } | { readonly kind: 'not-real' }
const ABSENT: UpdatesFound = { kind: 'absent' }
const NOT_REAL: UpdatesFound = { kind: 'not-real' }

/**
 * `updates/` under the drive root by the links row (record §4.5 "Links under updates/"): the entry spelled `updates` in
 * the root's listing, else the one entry equal after the ASCII fold, and that one only when an lstat of `updates` finds
 * it; then a real folder by lstat and folderContainment. A listing or a stat that proves nothing, and anything at the
 * name that is no real folder, are `not-real`.
 */
function findUpdates(fs: StartFileSystem, root: string): UpdatesFound {
  let names: string[]
  try {
    names = fs.readdirSync(root)
  } catch (error) {
    return codeOf(error) === 'ENOENT' ? ABSENT : NOT_REAL
  }
  let name = UPDATES_FOLDER
  if (!names.includes(UPDATES_FOLDER)) {
    const folded = names.filter((entry) => foldMemberName(entry) === UPDATES_FOLDER)
    try {
      fs.lstatSync(join(root, UPDATES_FOLDER))
    } catch (error) {
      return codeOf(error) === 'ENOENT' ? ABSENT : NOT_REAL
    }
    if (folded.length !== 1) return NOT_REAL
    name = folded[0]!
  }
  const dir = join(root, name)
  let info: { isDirectory(): boolean; isSymbolicLink(): boolean }
  try {
    info = fs.lstatSync(dir)
  } catch {
    return NOT_REAL
  }
  if (info.isSymbolicLink() || !info.isDirectory()) return NOT_REAL
  return folderContainment(root, dir) === 'inside' ? { kind: 'real', dir } : NOT_REAL
}

/** `updates/applying/` present: an lstat that does not answer ENOENT (any entry, or a stat that fails otherwise). */
function applyingPresent(fs: StartFileSystem, updatesDir: string): boolean {
  try {
    fs.lstatSync(join(updatesDir, APPLYING_FOLDER))
    return true
  } catch (error) {
    return codeOf(error) !== 'ENOENT'
  }
}

const policyStatus = (policy: UpdatePolicy): UpdatePolicyStatus => ({ install: policy.install, maxVersion: policy.maxVersion?.text ?? null, file: policy.file })
/** readUpdatePolicy's fail-safe answer (policy.ts), for a policy read that throws (a handed hook; main's own never throws). */
const UNREADABLE_POLICY: UpdatePolicyStatus = Object.freeze({ install: 'allowed', maxVersion: null, file: 'unreadable' })

/** The support block's `Reference` (record §5.9 V2): the argument's own data property `reference` when it is one of
 *  SUPPORT_REFERENCE_CODES byte for byte, else `none`. A getter is never called; nothing else of the argument is read. */
function referenceOf(argument: unknown): string {
  try {
    if (typeof argument !== 'object' || argument === null) return 'none'
    const own = Object.getOwnPropertyDescriptor(argument, 'reference')
    const value: unknown = own !== undefined && 'value' in own ? own.value : undefined
    return isSupportReferenceCode(value) ? value : 'none'
  } catch {
    return 'none'
  }
}

function supportEndOf(read: KitSupportRead): SupportEndStatus {
  if (read.kind === 'month') return { state: 'month', month: read.month }
  return read.kind === 'absent' ? { state: 'absent' } : { state: 'unreadable' }
}

const updateFacts = (payload: AcceptedPayload): ImportUpdateFacts => ({ version: payload.version, issued: payload.issued, summary: payload.summary })

/** The warnings shown while the update is copied and with the answer (§3.5's order: the future date, the other floors). */
function warningsOf(payload: AcceptedPayload): ImportWarning[] {
  const notices: ImportWarning[] = []
  if (payload.flags.issuedInFuture && payload.issued !== null) notices.push({ code: 'UPD-ISSUED-IN-FUTURE', params: { issued: payload.issued } })
  if (payload.flags.otherSystemFloors.length > 0) notices.push({ code: 'UPD-OTHER-SYSTEM-FLOOR', params: { floors: payload.flags.otherSystemFloors } })
  return notices
}

/** The version a refusal names itself (UPD-SAME-OR-OLDER, UPD-ABOVE-MAX-VERSION), for its line. */
function refusalVersion(refusal: ImportRefusal): string | null {
  return refusal.code === 'UPD-SAME-OR-OLDER' || refusal.code === 'UPD-ABOVE-MAX-VERSION' ? refusal.params.version : null
}

interface LineFacts {
  readonly version?: string | null
  readonly stale?: boolean | null
  readonly cause?: ImportIoCause | null
  readonly link?: StagingLinkName | null
}

/** `import-refused`'s fields (§4.5's events): the code; the version the run knows (V, or `unknown` for 25 to 64 bytes);
 *  `stale_drive_version` once the payload check ran; `err` and `syscall` for the codes an I/O error gives; `link` with
 *  UPD-CANT-WRITE-DRIVE only. */
function refusedFields(code: string, facts: LineFacts): UpdateLogField[] {
  const fields: UpdateLogField[] = [['code', code]]
  if (facts.version !== undefined && facts.version !== null) fields.push(['version', logVersion(facts.version)])
  if (facts.stale !== undefined && facts.stale !== null) fields.push(['stale_drive_version', yesNo(facts.stale)])
  if (IO_CODES.has(code) && facts.cause) {
    if (facts.cause.code !== null) fields.push(['err', facts.cause.code])
    const call = bareSyscall(facts.cause.syscall)
    if (call !== null) fields.push(['syscall', call])
  }
  if (code === 'UPD-CANT-WRITE-DRIVE' && facts.link) fields.push(['link', facts.link])
  return fields
}

// ---- the service

/** The live old-file confirmation (§3.5): bound to the picked file and the payload's version and `issued` text. */
interface Token {
  readonly value: string
  readonly path: string
  readonly version: string
  readonly issued: string
}

interface Run {
  status: ImportRunStatus
  cancel: boolean
  /** The run's own policy read (status shows it while the run goes). */
  policy: UpdatePolicy | null
}

/** A `restart` or `continue` call making its checks: `status.handoff` while it goes, and a cancel's flag. */
interface HandoffCall {
  status: NonNullable<HandoffRunStatus>
  cancel: boolean
}

/** The live hand-off token (§5.4 "The token"): a `crypto.randomUUID()` text and what its `confirm` hands off. */
interface HandoffToken {
  readonly value: string
  /** P8 (T7.5b): `back`, "Go back", whose `version` is the target `<t>` (the dialog's version). */
  readonly action: 'restart' | 'continue' | 'back'
  readonly version: string | null
  readonly logVersion: string
  readonly scripts: ReadonlyMap<string, VerifiedScript> | null
  /** The tasks the call's #935 question named and the user agreed to stop (part B): the re-test does not count them. */
  readonly agreed: readonly string[]
  /** `back` for "Go back" and for a "Continue going back" (its `handoff.txt` reads `mode back`): the hand-off's
   *  `helper-blocked` lines carry `mode=back` and its box the go-back texts (P8, T7.5b; §5.4 "After a failed spawn"). */
  readonly direction: 'forward' | 'back'
}

/** What a redeemed `confirm` hands the hand-off after the lock beside the armed hand-off (P8, T7.5b): the token's
 *  direction, and "Go back"'s target `<t>` (null for `restart` and `continue`). */
interface HandOffRoute {
  readonly direction: 'forward' | 'back'
  readonly target: string | null
}

/** `handoff-refused`'s reasons before the lock (update-log.ts lists them all). */
type HandoffRefusedReason =
  | 'read-only'
  | 'full'
  | 'cant-write'
  | 'cant-read'
  | 'policy-managed'
  | 'policy-invalid'
  | 'damaged'
  | 'recheck'
  | 'synced-folder'
  | 'not-available'
  | 'in-progress'
  | 'not-drive-app'

/** The reasons whose line carries the failed call's `err` and `syscall` (§5.4 "The hand-off's `update.log` events"). */
const IO_REASONS: ReadonlySet<HandoffRefusedReason> = new Set(['read-only', 'full', 'cant-write', 'cant-read'])

const NONE_HANDOFF: HandoffAnswer = Object.freeze({ kind: 'none' })
const ABORTED: HandoffAnswer = Object.freeze({ kind: 'aborted' })
const QUITTING: HandoffAnswer = Object.freeze({ kind: 'quitting' })
const CHECKING_HANDOFF = (): NonNullable<HandoffRunStatus> => ({ state: 'checking', done: 0, total: 0 })
const ASKING: NonNullable<HandoffRunStatus> = Object.freeze({ state: 'asking' })

const refusedAnswer = (refusal: HandoffRefusal, recheck: boolean): HandoffAnswer => ({ kind: 'refused', refusal, recheck })

/** `confirm`'s `mac` (record §5.4 "Its answers"; T7.1 part C, rulings Q3): the root holds a root artifact of `darwin` (a
 *  HilbertRaum-*-mac-arm64.app.zip, or a root *.app folder: §5.7 "Which systems 'have a root artifact'"), or its listing
 *  could not be read (null): the Mac sentence is then shown rather than lost. */
const carriesMacApp = (apps: readonly RootApp[] | null): boolean => apps === null || apps.some((app) => app.system === 'darwin')

interface DriveReads {
  /** `findUpdates`' answer, taken by the same read (record §5.9 V7): the support block's folder row needs the missing
   *  `updates/` that `updatesFolder` folds into `real`. */
  readonly found: UpdatesFound
  readonly updatesFolder: 'real' | 'not-real'
  readonly inProgress: boolean
  readonly policy: UpdatePolicyStatus
  readonly supportEnd: SupportEndStatus
}

/** What the offer's reads found (record §5.7 `offer`, `outcome`, "'Last update attempt'"): the offer and, from the same
 *  one read of `last-result.txt`, the outcome with the line it was read from, and the last attempt. */
interface NoticeReads {
  readonly offer: UpdateOffer | null
  readonly outcome: OutcomeRead | null
  readonly lastAttempt: UpdateLastAttempt | null
  /** P8 (T7.5b; §5.7 `drive.goBack`): "Go back to version {n}"'s target while it is offered (§6.10), else null. */
  readonly goBack: { readonly version: string } | null
}
const NO_NOTICE_READS: NoticeReads = Object.freeze({ offer: null, outcome: null, lastAttempt: null, goBack: null })

const NOTED: NoticeAnswer = Object.freeze({ kind: 'noted' })
const IGNORED: NoticeAnswer = Object.freeze({ kind: 'ignored' })
/** The notices main cannot check (record §5.7 "When a shown notice is logged"): the reminders and the Mac notice. */
const UNCHECKED_NOTICES: ReadonlySet<UpdateNoticeCode> = new Set<UpdateNoticeCode>(['UPD-AGE-REMINDER', 'UPD-SUPPORT-ENDED', 'UPD-SUPPORT-ENDED-LONG-AGO', 'UPD-MAC-CACHE-COPY'])
/** The outcomes whose counted `closed` is `update_rolled_back` (record §8.6). */
const ROLLED_BACK_NOTICES: ReadonlySet<UpdateNoticeCode> = new Set<UpdateNoticeCode>(['UPD-FALLBACK', 'UPD-FALLBACK-AGAIN', 'UPD-BLOCKED'])

type PreparedPaths = NonNullable<UpdateServiceDeps['paths']>

class Service implements UpdateService {
  private readonly deps: UpdateServiceDeps
  /** The layout when it is a prepared drive; null otherwise (nothing under the root is read, F-21). */
  private readonly drive: PreparedPaths | null
  private run: Run | null = null
  private discarding = false
  private sweeping = false
  private staged: { readonly version: string } | null = null
  /** This start's sweep proved the staged state, and nothing has set `staged` to null since (record §5.9 `Staged
   *  update`): set only where the sweep takes the plan's `staged`, cleared wherever `staged` goes to null. */
  private stagedProven = false
  /** The sweep's notice, UPD-FILE-DAMAGED-ON-DRIVE (`status.drive.notice`). */
  private sweepNotice: DamagedOnDriveNotice | null = null
  private token: Token | null = null
  /** The last import line this process wrote, for the repeated-refusal rule (N-7). */
  private lastImportLine: { readonly code: string | null; readonly beforeDialog: boolean } | null = null
  private driveReads: { readonly at: number; readonly reads: DriveReads } | null = null
  /** The drive reads the run or the discard going took when it started: every status answer while it goes carries them,
   *  and nothing of the drive is read for status meanwhile (§3.5; T6.2p). Null between them. */
  private heldReads: DriveReads | null = null
  private audit: UpdateAuditHook | null = null
  /** The support block's probe goes: counted in `occupied()` as a run is, never shown as one (record §5.9 V7). */
  private probing = false
  /** The last support block's fields and the monotonic time its drive reads began (V7: kept 250 ms). */
  private kept: { readonly at: number; readonly fields: readonly string[] } | null = null
  /** The support block being built: a call meanwhile waits for it (V7: one block at a time). */
  private building: Promise<readonly string[]> | null = null
  /** The applied envelope's verdict per SHA-256 of its bytes, for the process (`Start files`). */
  private readonly envelopes = new Map<string, KeptEnvelope>()
  /** The channels' one wait: resolved at once, or when the sweep ends or 10 s after it started. */
  private wait: Promise<void> = Promise.resolve()
  /** The start confirmation's one wait (record §5.7 "The confirmation module", Q3): resolved at once, or when step (1)'s
   *  removal and its final lstat end or 10 s after the asynchronous part started, never by the sweep. */
  private removal: Promise<void> = Promise.resolve()
  /** The start confirmation's run, once per process (the latch). */
  private confirmation: Promise<void> | null = null
  /** That run has ended: a `status` call no longer waits for it (T7.9 rulings Q11). */
  private confirmationEnded = false
  /** Main said the confirmation comes at window up (`expectConfirmationAtWindowUp`; T7.9 part A fix round, R-4): a
   *  `status` call waits for it from then on, though it has not started yet. */
  private confirmationComes = false
  /** One `status` call waited its whole START_WAIT_MS with the confirmation still going: later calls do not wait (R-5). */
  private confirmationWaitSpent = false
  /** Resolved when the confirmation ends, made before it starts (a call told it comes waits on this). */
  private endConfirmation: () => void = () => undefined
  private readonly confirmationOver = new Promise<void>((resolve) => (this.endConfirmation = resolve))
  /** `UPD-UPDATED` (record §5.7): set when this start newly made `confirmed/<V>_<os>`, for the process. */
  private updated: UpdatesUpdated | null = null
  /** The audit events the hook dropped, one per kind, handed over again at the next `workspaceUnlocked` (record §8.6). */
  private readonly keptEvents = new Map<UpdateAuditEvent['event'], UpdateAuditEvent>()
  /** A `restart` or `continue` call making its checks (record §5.4 "The token": counted in `occupied()`). */
  private handoffCall: HandoffCall | null = null
  /** The live hand-off token (one at a time, never kept past the process). */
  private handoffToken: HandoffToken | null = null
  /** The hand-off a `confirm` redeemed, until the process ends or the quit calls it off. */
  private armed: ArmedHandoff | null = null
  private quit: HandoffQuit | null = null
  /** #935's question, #888's save and the re-test at `confirm` (part B), set where the quit is set. */
  private questions: HandoffQuestions | null = null
  /** `updates/applying/` stays for this process: a step (1) that left it for a live lock or a read that failed, or a
   *  removal that did not end with it gone (no offer, `continue` answers `none`). */
  private applyingHeld = false
  /** The last hand-off line this process wrote: its event, reason, class and code (one line per repeated refusal). */
  private lastHandoffLine: string | null = null
  /** The offer's last reads (the offer, the outcome, the last attempt), by the monotonic time they were taken and the
   *  state they were taken in (the 250 ms rule). */
  private offerRead: { readonly at: number; readonly key: string; readonly reads: NoticeReads } | null = null
  /** The notice reads a held state started taking at its start, because none was kept (T7.9 part A fix round, R-3):
   *  `status` waits for them while the state holds; null once they are kept, or when no held state is taking any. */
  private noticeStart: Promise<NoticeReads> | null = null
  /** The outcome and its line of the last `status` answer that carried one (record §5.7 "The notice channel": a `closed`
   *  of an outcome counts only for that line, while it is still the last valid line). */
  private carried: OutcomeRead | null = null
  /** A `closed` of the outcome counted: `outcome` is null for the rest of the process (one try per process, Q9 (c)). */
  private outcomeClosed = false
  /** The codes the window reported `shown` in this process while their notice held, whether or not the line could be
   *  written (a `closed` counts only for these), and the codes whose `notice` line was written. */
  private readonly shownCodes = new Set<UpdateNoticeCode>()
  private readonly loggedCodes = new Set<UpdateNoticeCode>()
  /** The notice calls, one at a time: a `closed` and its write never overlap another call. */
  private noticeTail: Promise<unknown> = Promise.resolve()
  /** The older-than-drive "yes" kept for the process (T7.9 part B; record §5.7 "Older than the drive", "Later in a
   *  run"): the start's (`atStart`: the third start mode, where every hand-off action answers the refusal) or the first
   *  later one. While it is set `staged` and `offer` answer null and every update action is refused. */
  private older: { readonly version: string; readonly atStart: boolean } | null = null
  /** The latest older-than-drive check failed (its listing of the root): the notice channel writes nothing while it
   *  holds; the next check whose listing reads ends it. */
  private olderUnknown = false
  /** The start's older-than-drive read failed: the start step decided nothing, and for the process the start
   *  confirmation never runs and the notice channel writes nothing (T7.9 part B, each a ruling asked in its report). */
  private startCheckFailed = false
  /** This process's start failed (`startFailed`, T8.8a fix round 1, K10): no hook runs in it. */
  private failedStart = false

  constructor(deps: UpdateServiceDeps) {
    this.deps = deps
    this.drive = deps.paths !== null && deps.paths.isPreparedDrive ? deps.paths : null
    this.start()
  }

  // ---- the start step

  private start(): void {
    try {
      const drive = this.drive
      if (drive === null) return
      // (0) older than the drive (record §4.5 "The start step" (0), §5.7 "Older than the drive"; T7.9 part B): the start's
      // own answer, the deps module's one read of the root. A "yes" ends the start step here: nothing more of it runs (the
      // third start mode). A read that failed decides nothing either: the step stops, `staged` null and no notice, as on
      // any throw out of it.
      let atStart: { readonly version: string } | null
      try {
        atStart = this.deps.handoff.olderThanDrive()
      } catch (error) {
        this.startCheckFailed = true
        this.olderUnknown = true
        report('the start step failed', error)
        return
      }
      if (atStart !== null) {
        this.older = { version: atStart.version, atStart: true }
        return
      }
      const found = findUpdates(this.deps.fs.start, drive.rootPath)
      if (found.kind !== 'real') return
      // (1) step (1) (CF-54, §5.4): its decision here; a removal it decides runs first in the asynchronous part, and
      // step (2)'s lstat after it decides whether the sweep runs. A folder it leaves (a live lock, a read that failed)
      // stays for the process.
      const hook = this.deps.startHook
      const decision = hook?.decide({ root: drive.rootPath, updatesDir: found.dir, mode: 'start' }) ?? null
      if (hook !== undefined && decision?.kind === 'remove') {
        this.sweeping = true
        let removed = (): void => undefined
        this.removal = new Promise<void>((resolve) => (removed = resolve))
        this.wait = this.later(async () => {
          let gone = false
          try {
            gone = await this.removeApplying(hook, decision.plan)
          } finally {
            removed()
          }
          if (gone) await this.sweep(drive, found.dir)
        }, () => removed())
        return
      }
      if (decision?.kind === 'held') {
        this.applyingHeld = true
        reportHeld(decision)
        return
      }
      // (2) never a sweep while updates/applying/ exists (or its stat proves nothing): staged stays null for the process.
      if (applyingPresent(this.deps.fs.start, found.dir)) return
      this.sweeping = true
      this.wait = this.later(() => this.sweep(drive, found.dir))
    } catch (error) {
      this.sweeping = false
      report('the start step failed', error)
    }
  }

  /** The start step's asynchronous part, on a later turn of the event loop: the channels wait for it until it ends or
   *  10 s after it started. `sweeping` ends with it. `bounded` is called with the 10 s too, and when the part ends. */
  private later(work: () => Promise<void>, bounded: () => void = () => undefined): Promise<void> {
    return new Promise<void>((resolve) => {
      setImmediate(() => {
        const timer = setTimeout(() => {
          resolve()
          bounded()
        }, START_WAIT_MS)
        ;(timer as { unref?: () => void }).unref?.()
        void work()
          .catch((error: unknown) => report('the start step failed', error))
          .finally(() => {
            this.sweeping = false
            clearTimeout(timer)
            resolve()
            bounded()
          })
      })
    })
  }

  /** A removal step (1) decided, then the final lstat of `updates/applying` (§5.4 "Step (1)'s place in the start
   *  step"): true when it answers ENOENT, with the `applying-removed` line; otherwise the folder stays for this process,
   *  and a removal cut short goes to app.log (its code and system call, or the live lock; never a path). */
  private async removeApplying(step1: Pick<Step1, 'remove'>, plan: Step1Plan): Promise<boolean> {
    let end: Step1End
    try {
      end = await step1.remove(plan)
    } catch (error) {
      end = { kind: 'cut-short', cause: { code: codeOf(error), syscall: syscallOf(error) } }
    }
    let gone = false
    try {
      await this.deps.fs.staging.lstat(plan.applyingDir)
    } catch (error) {
      gone = codeOf(error) === 'ENOENT'
    }
    if (gone) {
      this.appendLine('applying-removed', [
        ['version', handoffLogVersion(plan.version)],
        ['reason', plan.reason]
      ])
      return true
    }
    this.applyingHeld = true
    if (end.kind === 'cut-short' && end.cause === 'live-lock') reportCause('the removal of updates/applying/ stopped at a live lock', null)
    else if (end.kind === 'cut-short') reportCause('the removal of updates/applying/ was cut short', end.cause)
    return false
  }

  /** (3) the sweep's reads and decisions, (4) the staged update and the notice, (5) its removals, then its lines. */
  private async sweep(drive: PreparedPaths, updatesDir: string): Promise<void> {
    try {
      const ctx = this.context(drive)
      const plan = await planSweep(ctx, updatesDir)
      this.staged = plan.staged
      this.stagedProven = plan.stagedProven
      this.sweepNotice = plan.notice
      for (const failure of await carryOutSweep(ctx, plan)) reportCause('a removal the start-up sweep decided failed', failure.cause, { reason: failure.reason })
      for (const fields of sweptLogFields(plan)) this.appendLine('staging-swept', fields)
    } catch (error) {
      this.staged = null
      this.stagedProven = false
      this.sweepNotice = null
      report('the start-up sweep failed', error)
    } finally {
      this.sweeping = false
    }
  }

  // ---- updates:importFile

  async importFile(argument?: unknown, caller?: unknown): Promise<ImportFileAnswer> {
    await this.wait
    if (this.occupied()) return BUSY
    // An import past busy spends the live hand-off token (§5.4 "The token").
    this.handoffToken = null
    const redeem = this.takeToken(argument)
    if (redeem === 'expired') return EXPIRED
    const run: Run = { status: CHECKING, cancel: false, policy: null }
    this.run = run
    try {
      return await this.runImport(run, redeem, caller)
    } finally {
      this.run = null
      this.heldReads = null
      // The reads it took at its start show the run's own policy: the next answer reads again (§3.5's 250 ms rule), the
      // offer's with them.
      this.driveReads = null
      this.offerRead = null
      this.noticeStart = null
    }
  }

  /** null: the call opens the dialog; a token: the live one, spent now; `expired`: an own `confirmToken` not live. */
  private takeToken(argument: unknown): Token | null | 'expired' {
    let asked: unknown
    try {
      if (typeof argument !== 'object' || argument === null || !Object.hasOwn(argument, 'confirmToken')) return null
      asked = (argument as Record<string, unknown>).confirmToken
    } catch {
      return 'expired'
    }
    const live = this.token
    if (live === null || typeof asked !== 'string' || asked !== live.value) return 'expired'
    this.token = null
    return live
  }

  private async runImport(run: Run, redeem: Token | null, caller: unknown): Promise<ImportFileAnswer> {
    // (0) older than the drive (T7.9 part B; record §5.7 "Later in a run"): the call's one listing of the root, which the
    // payload check's input takes too (D20). A "yes", kept or new, refuses here with no line, before the dialog.
    const apps = this.drive === null ? null : this.rootListing(this.drive.rootPath)
    const older = this.checkOlder(apps)
    if (older !== null) return { kind: 'refused', refusal: this.olderThanDriveRefusal(older) }
    if (this.deps.keys.length === 0) return this.refuseBeforeDialog({ code: 'UPD-NOT-AVAILABLE', params: {} })
    const drive = this.drive
    if (drive === null) return { kind: 'refused', refusal: this.notADrive() }
    const policy = this.deps.reads.policy(drive.configPath)
    run.policy = policy
    // Status's drive reads, taken once here with the run's own policy, before its first check of the drive and its first
    // write: every answer while the run goes carries them (§3.5; T6.2p). The notice reads with them, when none is kept.
    this.heldReads = this.startReads(drive, run)
    const notices = this.holdNoticeReads(drive)
    if (notices !== null) await notices
    if (policy.install === 'managed') return this.refuseBeforeDialog({ code: 'UPD-POLICY-MANAGED', params: {} })
    if (policy.install === 'invalid') return this.refuseBeforeDialog({ code: 'UPD-POLICY-INVALID', params: {} })
    // The app's synced-folder check (§5.4 "The app's synced-folder check"), before `updates/` is made: its line only
    // where `updates/` is already a real folder (the appender writes nowhere else, and none is made for it).
    if (await this.syncedFolder(drive.rootPath)) {
      const synced: ImportRefusal = { code: 'UPD-SYNCED-FOLDER', params: {} }
      if (findUpdates(this.deps.fs.start, drive.rootPath).kind === 'real') return this.refuseBeforeDialog(synced)
      return { kind: 'refused', refusal: synced }
    }
    const ctx = this.context(drive)
    const pre = await checkDriveBeforeDialog(ctx)
    if (pre.kind === 'refused') return this.refuseBeforeDialog(pre.refusal, { cause: pre.cause, link: pre.link })
    if (run.cancel) return this.cancelledBeforeRead()
    let path: string
    if (redeem !== null) path = redeem.path
    else {
      run.status = CHOOSING
      this.token = null // a call that opens the dialog spends the live token
      const picked = await this.choose(caller)
      // T7.9 part B, fix round 1 (S-2): the kept "yes" asked again when the dialog answers, in memory (no new listing):
      // one of main's moments may have kept it while the dialog was open. Refused as step (0) refuses, with no line,
      // before the file is read; first, so a cancel or a closed dialog meanwhile answers the refusal too.
      if (this.older !== null) return { kind: 'refused', refusal: this.olderThanDriveRefusal(this.older) }
      if (run.cancel) return this.cancelledBeforeRead()
      if (picked === null) return CLOSED
      path = picked
      run.status = CHECKING
    }
    const read = await readUpdateFile(path, {
      keys: this.deps.keys,
      input: this.payloadInput(policy, apps, drive.rootPath),
      fs: this.deps.fs.bundle,
      cancelled: () => run.cancel === true
    })
    if (read.kind === 'cancelled') return this.cancelled(read.payload?.version ?? null)
    if (read.kind === 'refused') {
      const version = read.payload?.version ?? refusalVersion(read.refusal)
      return this.refuseRead(read.refusal, { version, stale: read.staleDriveVersion, cause: read.cause })
    }
    try {
      return await this.stage(run, read.file, ctx, pre.drive, redeem, path)
    } finally {
      await quietlyAsync(() => read.file.close())
    }
  }

  /** From the reader's checked answer to the commit: the checks before the data pass, the old-file stop, the data pass. */
  private async stage(run: Run, file: CheckedUpdateFile, ctx: StagingContext, drive: UpdatesDrive, redeem: Token | null, path: string): Promise<ImportFileAnswer> {
    const payload = file.payload
    const version = payload.version
    const stale = payload.flags.staleDriveVersion
    const update = updateFacts(payload)
    const notices = warningsOf(payload)
    // The reader asked for a cancel as its last step; the next check point follows the checks before the data pass.
    const post = await checkBeforeDataPass(ctx, drive, { version, present: file.present })
    if (post.kind === 'refused') return this.refuseRead(post.refusal, { version, stale, cause: post.cause, link: post.link })
    if (run.cancel) return this.cancelled(version)
    const confirmed = payload.flags.oldFile && redeem !== null && redeem.version === version && redeem.issued === payload.issued
    if (payload.flags.oldFile && payload.issued !== null && !confirmed) {
      // The old-file stop: nothing removed, a new token (minting one spends the one before), and the question.
      const token: Token = { value: randomUUID(), path, version, issued: payload.issued }
      this.token = token
      this.importLine('import-refused', refusedFields('UPD-OLD-FILE', { version, stale }), 'UPD-OLD-FILE', false)
      return { kind: 'confirm', token: token.value, update, notice: { code: 'UPD-OLD-FILE', params: { issued: payload.issued } }, notices }
    }
    run.status = Object.freeze({ state: 'copying', done: 0, total: file.totalBytes, update, notices })
    // The data pass starts by removing <v>/ (§4.5 "The data pass starts"), found by the folder-name fold of staging's
    // listing rule (member-name.ts's foldMemberName): the staged update may be gone from here, whatever the run answers.
    if (this.staged !== null && foldMemberName(this.staged.version) === foldMemberName(version)) this.stagedMayBeGone()
    const start = await startDataPass(ctx, drive, post.targets, version)
    if (start.kind === 'refused') return this.refuseRead(start.refusal, { version, stale, cause: start.cause, link: start.link })
    const end = await file.stage({
      incomingDir: start.folders.incomingDir,
      filesDir: start.folders.filesDir,
      cancelled: () => run.cancel === true,
      progress: (done) => {
        try {
          const now = run.status
          if (now.state === 'copying') run.status = Object.freeze({ ...now, done: Math.min(Math.max(done, 0), now.total) })
        } catch {
          // A status write that fails here must never reach the reader, which would answer the throw as the I/O step it
          // interrupted (T6.1 review m-3): the bytes shown wait for the next slice.
        }
      }
    })
    if (end.kind !== 'staged') {
      this.reportLeft('the data pass', await removeStagingFolders(ctx, start.folders))
      if (end.kind === 'cancelled') return this.cancelled(version)
      return this.refuseRead(end.refusal, { version, stale, cause: end.cause })
    }
    // T7.9 part B, fix round 1 (S-2): the kept "yes" asked again right before the commit, in memory (no new listing):
    // one of main's moments may have kept it while the run read and copied. The run ends through its ordinary refusal
    // path, which removes only its own folders (the `.incoming-` one it made), so nothing is staged; no line, as step
    // (0)'s refusal. No await between this check and `committing` either, unless it refuses.
    const older = this.older
    if (older !== null) {
      this.reportLeft('the data pass', await removeStagingFolders(ctx, start.folders))
      return { kind: 'refused', refusal: this.olderThanDriveRefusal(older) }
    }
    // The last check point (§3.5 updates:cancel): a cancel answered `stopping` while the last member was closed and moved.
    // No await between this check and `committing`, so a cancel never answers `stopping` after it.
    if (run.cancel) {
      this.reportLeft('the data pass', await removeStagingFolders(ctx, start.folders))
      return this.cancelled(version)
    }
    run.status = Object.freeze({ state: 'committing', update, notices })
    const commit = await commitStaged(ctx, start.folders, { envelope: file.envelope, files: end.files })
    if (commit.kind === 'refused') {
      // Its removal of the other versions may have run (§4.5 "The commit").
      this.stagedMayBeGone()
      this.reportLeft('the commit', await removeStagingFolders(ctx, start.folders))
      return this.refuseRead(commit.refusal, { version, stale, cause: commit.cause, link: commit.link })
    }
    this.reportLeft('the commit', commit.incomingLeft)
    this.staged = { version }
    this.sweepNotice = null
    this.driveReads = null
    // The notice reads the run holds stay until it ends (T7.9 part A fix round, R-3); a `cleared` line the commit
    // appended is now the last line, which shows no notice: the outcome ends with it (`lastAttempt` skips that line, and
    // the offer is heldOffer's). The run's end reads them again.
    const kept = this.offerRead
    if (commit.cleared && kept !== null) this.offerRead = { ...kept, reads: { ...kept.reads, outcome: null } }
    this.importLine(
      'import-staged',
      [
        ['version', logVersion(version)],
        ['stale_drive_version', yesNo(stale)],
        ['files', String(end.files.length)],
        ['old_file', confirmed ? 'confirmed' : 'no'],
        ['issued_in_future', yesNo(notices.some((n) => n.code === 'UPD-ISSUED-IN-FUTURE'))],
        ['other_floors', yesNo(notices.some((n) => n.code === 'UPD-OTHER-SYSTEM-FLOOR'))]
      ],
      null,
      false
    )
    this.tellAudit({ event: 'update_staged', version })
    return { kind: 'staged', update, notices }
  }

  /** The payload check's input, built once per run (CF-50): the host's system and its version (Windows, macOS) or its
   *  glibc (Linux), the policy's cap, the drive record's app_version and the root's apps (the call's one listing, null
   *  when the root could not be listed: T7.9 part B, D20), the clock now. */
  private payloadInput(policy: UpdatePolicy, apps: readonly RootApp[] | null, root: string): PayloadInput {
    const release = this.deps.reads.driveRelease(root)
    const common = {
      runningVersion: this.deps.runningVersion,
      driveAppVersion: driveAppVersion(release),
      rootApps: apps,
      maxVersion: policy.maxVersion,
      now: this.deps.clock.now(),
      uiLanguage: quietly('en', () => this.deps.host.uiLanguage())
    }
    const os = systemOf(this.deps.host.platform)
    if (os === 'linux') {
      const glibc = quietly(null, () => this.deps.host.glibc())
      return { ...common, os, osVersion: null, glibc: typeof glibc === 'string' ? glibc : null }
    }
    const osVersion = quietly(null, () => this.deps.host.osVersion())
    return { ...common, os, osVersion: typeof osVersion === 'string' ? osVersion : '', glibc: null }
  }

  private async choose(caller: unknown): Promise<string | null> {
    try {
      const picked = await this.deps.chooseFile(caller)
      return typeof picked === 'string' && picked !== '' ? picked : null
    } catch {
      return null // a dialog that cannot open counts as closed
    }
  }

  // ---- updates:status

  async status(): Promise<UpdatesStatus> {
    // Q11: the confirmation at window up changes the drive too, so a call made while it runs, or after main said it comes
    // (R-4), waits for it, but at most START_WAIT_MS from the call (its own file calls have no bound). Both waits run
    // from the call, side by side.
    const confirmation = this.confirmationWait()
    await this.wait
    await confirmation
    const run = this.run
    const call = this.handoffCall
    // T7.9 part B (record §5.7 "Later in a run"): whenever this call reads the drive (the 250 ms rule; never while a run,
    // a discard or a hand-off holds its reads), the older-than-drive check comes first, so no cache outlives a "yes".
    if (this.drive !== null && this.heldReads === null && this.driveReadsDue()) this.checkOlderThanDrive()
    const drive = this.driveStatus(run)
    return {
      runningVersion: this.deps.runningVersion.text,
      available: this.deps.keys.length > 0,
      import: run?.status ?? IDLE,
      buildDate: quietly(null, () => this.deps.reads.buildDate()),
      drive: drive.kind === 'prepared' ? await this.withNotices(drive) : drive,
      handoff: call === null ? null : call.status
    }
  }

  /** Resolved once the confirmation at window up has ended, or START_WAIT_MS after this call, whichever comes first (T7.9
   *  rulings Q11); at once when it has ended, when it neither runs nor was said to come (R-4: a failed start, a test), or
   *  once an earlier call waited its whole bound with it still going (R-5). */
  private confirmationWait(): Promise<void> {
    if (this.confirmationEnded || this.confirmationWaitSpent || (this.confirmation === null && !this.confirmationComes)) return Promise.resolve()
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (!this.confirmationEnded) this.confirmationWaitSpent = true
        resolve()
      }, START_WAIT_MS)
      ;(timer as { unref?: () => void }).unref?.()
      void this.confirmationOver.then(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  /** The prepared drive part with the offer's reads: the offer, the outcome (null once a `closed` of it counted) and the
   *  last attempt. An answer that carries an outcome is the one a later `closed` names. */
  private async withNotices(drive: Extract<UpdatesDriveStatus, { kind: 'prepared' }>): Promise<UpdatesDriveStatus> {
    const reads = await this.answeredNoticeReads(drive)
    const outcome = this.outcomeClosed ? null : reads.outcome
    if (outcome !== null) this.carried = outcome
    return { ...drive, offer: reads.offer, outcome: outcome?.outcome ?? null, lastAttempt: reads.lastAttempt, goBack: reads.goBack }
  }

  private driveStatus(run: Run | null): UpdatesDriveStatus {
    const drive = this.drive
    if (drive === null) return NO_DRIVE
    // While a run or a discard goes: the reads it took at its start, and nothing of the drive is read (§3.5; T6.2p).
    const { updatesFolder, inProgress, policy, supportEnd } = this.heldReads ?? this.lastReads(drive, run)
    return {
      kind: 'prepared',
      updatesFolder,
      policy: run?.policy ? policyStatus(run.policy) : policy,
      inProgress,
      // T7.9 part B (Q9 (d)): a run older than the drive answers no staged update (and no offer: withNotices).
      staged: updatesFolder === 'real' && this.older === null ? this.staged : null,
      notice: this.sweepNotice,
      sweeping: this.sweeping,
      supportEnd,
      updated: this.updated,
      offer: null,
      outcome: null,
      lastAttempt: null,
      olderThanDrive: this.keptOlderThanDrive(),
      // T8.3 (record §6.9 "The re-verification (2a)", §5.7): the damaged systems this process's hook found.
      appDamaged: this.appDamaged(),
      // T7.5b (record §5.7 `drive.goBack`): with the offer's reads (withNotices).
      goBack: null
    }
  }

  /** `drive.appDamaged`: the systems the post-update hook's (2a) found damaged in this process, or null. */
  private appDamaged(): { readonly systems: readonly UpdateSystem[] } | null {
    const systems = quietly<readonly UpdateSystem[] | null>(null, () => this.deps.postUpdate?.state().appDamaged ?? null)
    return systems === null || systems.length === 0 ? null : { systems: [...systems] }
  }

  /** Whether `status` reads the drive now (§3.5's 250 ms rule, as `lastReads` decides it): no reads kept, or the kept
   *  ones 250 ms old or ended. A clock that throws reads as NaN, never younger than anything. */
  private driveReadsDue(): boolean {
    const cached = this.driveReads
    return cached === null || !(quietly(Number.NaN, () => this.deps.clock.monotonic()) - cached.at < DRIVE_READS_MS)
  }

  /** The notice reads as `status` answers them and the notice channel holds them: in a run older than the drive the
   *  offer goes (and the outcome is taken for that offer: UPD-HELPER-BLOCKED's `retry`); the outcome and the last attempt
   *  stay (T7.9 part B; Q9 (d)). The kept "yes" is asked after the reads, so a cache taken before it never answers. */
  private async answeredNoticeReads(drive: Extract<UpdatesDriveStatus, { kind: 'prepared' }>): Promise<NoticeReads> {
    const reads = await this.noticeReads(drive)
    if (this.older === null) return reads
    return { ...reads, offer: null, outcome: withOffer(reads.outcome, null) }
  }

  /**
   * `status`'s `offer`, `outcome` and `lastAttempt` (§5.7): nothing while `updates/` is no real folder. Else one read
   * of `last-result.txt` for the three, and `last-result.seen`'s line when it holds a valid line. The offer: none while
   * the start step's asynchronous part goes; "Continue the update" for an `updates/applying/` this process does not
   * hold, whose `handoff.txt` reads and whose cap and failed-hand-off count leave a try; else "Restart and update" for
   * a staged version above the running one that the last `last-result.txt` line does not hold back and the count
   * allows. Read at most once per 250 ms of the monotonic clock, ended where the drive reads end; never read while a
   * run, a discard or a hand-off goes: then the reads it kept or took at its start (holdNoticeReads), the offer only
   * while it agrees with the service's own state (heldOffer), and UPD-HELPER-BLOCKED's `retry` for that offer (T7.9
   * part A fix round, R-2, R-3). Never throws.
   */
  private async noticeReads(status: Extract<UpdatesDriveStatus, { kind: 'prepared' }>): Promise<NoticeReads> {
    const drive = this.drive
    if (drive === null || status.updatesFolder !== 'real') return NO_NOTICE_READS
    if (this.holdsReads()) {
      const taking = this.noticeStart
      const last = this.offerRead?.reads ?? (taking === null ? NO_NOTICE_READS : await taking)
      const offer = this.heldOffer(status, last.offer)
      return { ...last, offer, outcome: withOffer(last.outcome, offer) }
    }
    const key = this.noticeKey(status.inProgress)
    const now = this.deps.clock.monotonic()
    const last = this.offerRead
    if (last !== null && last.key === key && now - last.at < DRIVE_READS_MS) return last.reads
    let reads = NO_NOTICE_READS
    try {
      reads = await this.readNotices(drive, status.inProgress)
    } catch {
      reads = NO_NOTICE_READS
    }
    this.offerRead = { at: now, key, reads }
    return reads
  }

  /** Whether a held state goes: a run, a discard, a hand-off call or a redeemed `confirm`, each of which holds the notice
   *  reads it took at its start (or the ones kept then) until its end, which clears them. */
  private holdsReads(): boolean {
    return this.run !== null || this.discarding || this.handoffCall !== null || this.armed !== null
  }

  /** The state the notice reads were taken in (the 250 ms rule reads again when it changed). The hook's `saveEnded` and
   *  `perDrive` are part of it: "Go back"'s offer and `UPD-APP-DAMAGED` follow them, and the window reads again at
   *  `models:afterUpdateChanged`, often within 250 ms of its last read (T8.8a fix round 1, K1). */
  private noticeKey(inProgress: boolean): string {
    const hook = quietly<PostUpdateState | null>(null, () => this.deps.postUpdate?.state() ?? null)
    return `${inProgress}|${this.applyingHeld}|${this.staged?.version ?? ''}|${this.sweeping}|${hook?.saveEnded ?? ''}|${hook?.perDrive ?? ''}`
  }

  /**
   * The notice reads a run, a discard, a hand-off call or a redeemed `confirm` takes at its start when none is kept
   * (T7.9 part A fix round, R-3; §5.7 `offer`: the reads are held while one goes, as `status`'s other drive reads are),
   * on the drive reads it took there (`heldReads`); none while `updates/` is no real folder or no drive reads were
   * taken. Kept once they end, unless the state ended first (its end reads again); a `status` call while the state
   * goes waits for them. Null when none are taken. Never throws; the promise never rejects.
   */
  private holdNoticeReads(drive: PreparedPaths): Promise<NoticeReads> | null {
    const held = this.heldReads
    if (this.offerRead !== null || held === null || held.updatesFolder !== 'real') return null
    const key = this.noticeKey(held.inProgress)
    const at = quietly(Number.NaN, () => this.deps.clock.monotonic())
    const taking: Promise<NoticeReads> = this.readNotices(drive, held.inProgress)
      .catch(() => NO_NOTICE_READS)
      .then((reads) => {
        if (this.noticeStart === taking) {
          this.noticeStart = null
          this.offerRead = { at, key, reads }
        }
        return reads
      })
    this.noticeStart = taking
    return taking
  }

  /** The last offer while a run, a discard or a hand-off goes, only while it agrees with the service's own state:
   *  `ready` while `staged` names its version, `continue` while `updates/applying/` stands and this process does not
   *  hold it; else none. */
  private heldOffer(status: Extract<UpdatesDriveStatus, { kind: 'prepared' }>, last: UpdateOffer | null): UpdateOffer | null {
    if (last === null) return null
    if (last.kind === 'ready') return this.staged !== null && this.staged.version === last.version ? last : null
    return status.inProgress && !this.applyingHeld ? last : null
  }

  /** The offer's one read of `last-result.txt` (readLastResultForCount, the hand-off's own), and from it the offer, the
   *  outcome (outcome.ts) and the last attempt. P8 (T7.5b): `applying/handoff.txt` read once while `updates/applying/`
   *  stands (the offer's and the outcome's direction), "Go back"'s folder test, and its offer (`drive.goBack`). */
  private async readNotices(drive: PreparedPaths, inProgress: boolean): Promise<NoticeReads> {
    const found = findUpdates(this.deps.fs.start, drive.rootPath)
    if (found.kind !== 'real') return NO_NOTICE_READS
    const ctx = this.context(drive)
    const computer = this.deps.handoff.computer()
    const read = await readLastResultForCount(found.dir, ctx.fs, ctx.platform)
    const lines = read.kind === 'lines' ? read.lines : []
    const seen = lines.length > 0 ? await readSeenLine(found.dir, ctx.fs, ctx.platform) : null
    const handoff = inProgress ? await this.applyingHandoff(ctx, found.dir) : null
    const offer = this.sweeping ? null : await this.readOffer(ctx, found.dir, inProgress, read, computer, handoff)
    const target = await this.goBackTarget(ctx, drive, found.dir)
    const goBack = await this.goBackOffer(ctx, found.dir, target, true)
    const facts = handoff?.kind === 'read' ? handoff.facts : null
    const reverse: ReverseFacts = { target, goBackOffered: goBack !== null, applying: facts === null ? null : { mode: facts.mode, to: facts.to } }
    const running = this.deps.runningVersion.text
    return {
      offer,
      outcome: outcomeOf({ lines, seen, running, inProgress, computer, offer, reverse }),
      lastAttempt: lastAttemptOf(lines, running, reverse),
      goBack: goBack === null ? null : { version: goBack }
    }
  }

  /** `updates/applying/handoff.txt` as "Continue the update" reads it (a real `applying/` folder), or null. */
  private async applyingHandoff(ctx: StagingContext, updatesDir: string): Promise<HandoffRead | null> {
    const applyingDir = join(updatesDir, APPLYING_FOLDER)
    if ((await testRealFolder(ctx, applyingDir)) !== 'real') return null
    return readHandoffFile(ctx, applyingDir)
  }

  /** "Go back"'s folder test of `updates/previous/` (go-back.ts; record §6.10 "When it is offered"), over the service's
   *  own listing of the root (`reads.rootApps`). */
  private goBackTarget(ctx: StagingContext, drive: PreparedPaths, updatesDir: string): Promise<GoBackTarget> {
    return goBackTargetOf(ctx, updatesDir, this.deps.runningVersion, () => this.deps.reads.rootApps(drive.rootPath))
  }

  /** `<t>` while "Go back" is offered (record §6.10 "When it is offered"; `applying`: whether "no entry at
   *  `updates/applying`" is tested), else null; null too for a service built without `handoff.goBack`. */
  private async goBackOffer(ctx: StagingContext, updatesDir: string, target: GoBackTarget, applying: boolean): Promise<string | null> {
    const deps = this.deps.handoff.goBack
    if (deps === undefined) return null
    return goBackOffered({ deps, ctx, updatesDir, running: this.deps.runningVersion.text, hook: this.deps.postUpdate, startFailed: this.failedStart, target, applying })
  }

  /** The offer on the one read of `last-result.txt`. The count's steps are the call's own functions (continueCap's
   *  markers, continueByLastResult, restartByLastResult), so the two never disagree. `handoff`: `applying/handoff.txt`
   *  as readNotices read it (null: no real `applying/` folder). */
  private async readOffer(
    ctx: StagingContext,
    updatesDir: string,
    inProgress: boolean,
    read: LastResultCountRead,
    computer: ThisComputer,
    handoff: HandoffRead | null
  ): Promise<UpdateOffer | null> {
    if (inProgress) {
      if (this.applyingHeld || handoff === null) return null
      if (handoff.kind === 'failed') return null
      const facts = handoff.kind === 'read' ? handoff.facts : null
      // The count is the call's: for handoff.txt's usable version, else the one staged version; the offer names the
      // usable one (none: an offer that names no version).
      const counted = facts?.version ?? (await oneStagedVersion(ctx, updatesDir))
      // continueCap's markers step (with no version it reads no last-result.txt), then its count over this one read.
      const markers = await continueCap(ctx, updatesDir, null, computer, handoffNamesThisComputer(facts, computer))
      if (markers.kind !== 'go') return null
      if (continueByLastResult(read, counted, computer).kind !== 'go') return null
      // P8 (T7.5b; §5.7 `offer` (P8 adds)): handoff.txt's direction and target ("Continue going back").
      return { kind: 'continue', version: facts?.version ?? null, mode: facts?.mode ?? 'forward', to: facts?.to ?? null }
    }
    const staged = this.staged
    const parsed = staged === null ? null : parseSemver(staged.version)
    if (staged === null || parsed === null || compareSemver(parsed, this.deps.runningVersion) <= 0) return null
    const count = restartByLastResult(read, staged.version, computer)
    return count.kind === 'go' ? { kind: 'ready', version: staged.version } : null
  }

  /** The last drive reads while they are younger than DRIVE_READS_MS by the monotonic clock and not ended, else new ones
   *  (§3.5's 250 ms rule). */
  private lastReads(drive: PreparedPaths, run: Run | null): DriveReads {
    const now = this.deps.clock.monotonic()
    let cached = this.driveReads
    if (cached === null || !(now - cached.at < DRIVE_READS_MS)) {
      cached = { at: now, reads: this.readDrive(drive, run) }
      this.driveReads = cached
    }
    return cached.reads
  }

  /** The reads a run or a discard takes when it starts (§3.5): the last ones, or new ones when those are 250 ms old or
   *  ended. A read that throws (a handed hook; none of main's own throws) leaves none held, so status reads as between
   *  runs, and the run or the discard goes on as before. */
  private startReads(drive: PreparedPaths, run: Run | null): DriveReads | null {
    return quietly(null, () => this.lastReads(drive, run))
  }

  /** The drive part's reads: `updates/` by the links row, `updates/applying/` by one lstat, the policy (the run's own
   *  when a run takes them at its start, never read again for it) and the support end. */
  private readDrive(drive: PreparedPaths, run: Run | null): DriveReads {
    const found = findUpdates(this.deps.fs.start, drive.rootPath)
    return {
      found,
      updatesFolder: found.kind === 'not-real' ? 'not-real' : 'real',
      inProgress: found.kind === 'real' && applyingPresent(this.deps.fs.start, found.dir),
      policy: policyStatus(run?.policy ?? this.deps.reads.policy(drive.configPath)),
      supportEnd: supportEndOf(this.deps.reads.kitSupport(drive.rootPath))
    }
  }

  // ---- updates:cancel

  async cancel(): Promise<CancelAnswer> {
    await this.wait
    // Every cancel spends the live confirmation token (§3.5 updates:cancel, "The old-file confirmation"; T6.9 lens 3 m-1,
    // m-2): a run cancelled before its dialog leaves no earlier one to redeem, and a run past its last check point that
    // answers confirm after a `stopping` hands on a spent one.
    this.token = null
    // ... and the live hand-off token (§5.4 "The token"). A hand-off call stops at its next check point, but not while
    // #935's question or #888's save is up: the window's own answer ends that.
    this.handoffToken = null
    const call = this.handoffCall
    if (call !== null) {
      if (call.status.state === 'asking') return { kind: 'idle' }
      call.cancel = true
      return { kind: 'stopping' }
    }
    const run = this.run
    if (run === null) return { kind: 'idle' }
    if (run.status.state === 'committing') return { kind: 'committing' }
    run.cancel = true
    return { kind: 'stopping' }
  }

  // ---- updates:discardStaged

  async discardStaged(argument?: unknown): Promise<DiscardStagedAnswer> {
    await this.wait
    const drive = this.drive
    if (drive === null) return { kind: 'refused', refusal: this.notADrive() }
    if (this.occupied()) return BUSY
    // A discard past busy spends the live hand-off token (§5.4 "The token").
    this.handoffToken = null
    // Older than the drive (T7.9 part B; record §5.7 "Later in a run"): the call's one listing of the root; a "yes", kept
    // or new, refuses here with no line, and nothing is removed.
    const older = this.checkOlder(this.rootListing(drive.rootPath))
    if (older !== null) return { kind: 'refused', refusal: this.olderThanDriveRefusal(older) }
    this.discarding = true
    try {
      // Status's drive reads, taken once here: every answer while the discard goes carries them (§3.5; T6.2p). The notice
      // reads with them, when none is kept.
      this.heldReads = this.startReads(drive, null)
      const notices = this.holdNoticeReads(drive)
      if (notices !== null) await notices
      // The request's own string version, read once: the drive half and the answer below see the same one.
      const asked = requestedVersion(argument)
      const staged = this.staged
      // T7.9 part B, fix round 1 (S-2): the kept "yes" asked again right before the discard's first removal, in memory
      // (no new listing): the drive half is staging.ts's, so the check sits in the removal calls it is handed. A "yes"
      // there removes nothing and refuses as the call's own check does, with no line.
      const guard = this.firstRemovalGuard(this.context(drive))
      const end = await discardOnDrive(guard.ctx, staged, asked === null ? null : { version: asked })
      const stoppedBy = guard.stopped()
      if (stoppedBy !== null) return { kind: 'refused', refusal: this.olderThanDriveRefusal(stoppedBy) }
      if (end.kind === 'discarded') {
        this.stagedMayBeGone()
        this.appendLine('staging-discarded', discardedLogFields(end.version))
        return { kind: 'discarded', version: end.version }
      }
      if (end.kind === 'not-staged') {
        // The staged version was asked for and the drive does not hold it (§3.5 `staged`).
        if (staged !== null && asked === staged.version) this.stagedMayBeGone()
        return { kind: 'not-staged' }
      }
      // Staging answers UPD-CANT-WRITE-DRIVE only once the staged version was asked for: its removal failed after taking
      // its staged.json first, or a name on its way proves nothing. It may be gone. UPD-IN-PROGRESS removes nothing.
      if (end.refusal.code === 'UPD-CANT-WRITE-DRIVE') this.stagedMayBeGone()
      if (end.cause !== null) reportCause('a discard failed', end.cause)
      return { kind: 'refused', refusal: end.refusal }
    } finally {
      this.discarding = false
      this.heldReads = null
      // The reads it took at its start: the next answer reads again, the offer's and the notice reads with them, as at the
      // end of an import and of a hand-off call (fix round 1, A-4: a first "yes" while the discard went leaves them to this
      // end). _Was:_ `driveReads` and `offerRead` cleared after the drive half, `noticeStart` not here.
      this.driveReads = null
      this.offerRead = null
      this.noticeStart = null
    }
  }

  /**
   * T7.9 part B, fix round 1 (S-2): `ctx` with the kept "yes" asked right before the first removal call (`unlink` or
   * `rmdir`) made through it, in memory. On a "yes" that call throws before it reaches the drive (staging takes it as a
   * removal that failed, with nothing removed) and `stopped` answers the "yes"; the calls after the first go through as
   * they are. The discard's drive half is staging.ts's, so its check sits in the calls it is handed.
   */
  private firstRemovalGuard(ctx: StagingContext): { ctx: StagingContext; stopped: () => { readonly version: string } | null } {
    let asked = false
    let stopped: { readonly version: string } | null = null
    const first = (): void => {
      if (asked) return
      asked = true
      const older = this.older
      if (older === null) return
      stopped = older
      throw new Error('older than the drive: nothing is removed')
    }
    const fs = ctx.fs
    return {
      ctx: {
        ...ctx,
        fs: {
          ...fs,
          unlink: async (path) => {
            first()
            return fs.unlink(path)
          },
          rmdir: async (path) => {
            first()
            return fs.rmdir(path)
          }
        }
      },
      stopped: () => stopped
    }
  }

  // ---- updates:supportDetails

  /**
   * The support block (record §5.9, V7): never a refusal. Its `Reference` is the argument's own data property
   * `reference` when it equals one of SUPPORT_REFERENCE_CODES byte for byte, else `none` (V2); the rest is the kept
   * block's fields while they are younger than DRIVE_READS_MS by the monotonic clock, the block being built when one
   * is, else a new block's.
   */
  async supportDetails(argument?: unknown): Promise<SupportDetailsAnswer> {
    await this.wait
    const reference = referenceOf(argument)
    return { kind: 'details', text: supportBlockText(reference, await this.supportFields()) }
  }

  /** One block at a time, its drive reads at most once per DRIVE_READS_MS. A clock that answers NaN or throws reads as
   *  NaN, and a NaN time is never younger than anything, so no block is answered again (Q12: as `status` reads it). */
  private supportFields(): Promise<readonly string[]> {
    if (this.building !== null) return this.building
    const now = quietly(Number.NaN, () => this.deps.clock.monotonic())
    const kept = this.kept
    if (kept !== null && now - kept.at < DRIVE_READS_MS) return Promise.resolve(kept.fields)
    const building = this.buildFields().then((fields) => {
      this.kept = { at: now, fields }
      return fields
    })
    this.building = building
    // A build that rejects reaches its callers through `building`; the promise `finally` makes is held by nobody, so its
    // rejection is caught here and dropped, never left unhandled (T6.9b lens 2 m-4).
    void building
      .finally(() => {
        if (this.building === building) this.building = null
      })
      .catch(() => undefined)
    return building
  }

  /** The builder's input from what the service holds (V7): the reads `status` uses (the ones held for a run or a
   *  discard while one goes) with `findUpdates`' answer, the staged update and the sweep's proof, whether a run, a
   *  discard or the sweep goes, `process.arch` and the log redaction's roots read here, and the probe counted as a run. */
  private buildFields(): Promise<string[]> {
    const deps = this.deps
    const platform = quietly<NodeJS.Platform | null>(null, () => deps.host.platform)
    const osVersion = quietly<unknown>(null, () => deps.host.osVersion())
    const system = { platform: platform ?? '', osVersion: typeof osVersion === 'string' ? osVersion : null, arch: process.arch }
    const common = { appVersion: deps.runningVersion.text, system, roots: logRedactionRoots() }
    const drive = this.drive
    if (drive === null) return buildSupportFields({ ...common, drive: null })
    const run = this.run
    const reads = this.supportReads(drive, run)
    const root = drive.rootPath
    const ctx: StagingContext = { root, platform: platform ?? process.platform, fs: deps.fs.staging }
    const input: SupportDriveInput = {
      ctx,
      updates: reads.found,
      policy: run?.policy ? policyStatus(run.policy) : reads.policy,
      supportEnd: reads.supportEnd,
      staged: this.staged,
      stagedProven: this.stagedProven,
      busy: this.occupied(),
      apps: () => deps.reads.rootApps(root),
      driveRelease: () => deps.reads.driveRelease(root),
      probe: (updatesDir) => this.supportProbe(ctx, updatesDir),
      keys: deps.keys,
      envelopes: this.envelopes
    }
    return buildSupportFields({ ...common, drive: input })
  }

  /** The drive reads the block uses: the ones held for a run or a discard, else `status`'s (250 ms); when those throw (a
   *  clock that throws, a handed hook), fresh ones for this call, each read that throws giving its fail-safe value. */
  private supportReads(drive: PreparedPaths, run: Run | null): DriveReads {
    const held = this.heldReads
    if (held !== null) return held
    const last = quietly<DriveReads | null>(null, () => this.lastReads(drive, run))
    if (last !== null) return last
    const found = findUpdates(this.deps.fs.start, drive.rootPath)
    return {
      found,
      updatesFolder: found.kind === 'not-real' ? 'not-real' : 'real',
      inProgress: found.kind === 'real' && applyingPresent(this.deps.fs.start, found.dir),
      policy: quietly(UNREADABLE_POLICY, () => policyStatus(run?.policy ?? this.deps.reads.policy(drive.configPath))),
      supportEnd: quietly<SupportEndStatus>({ state: 'unreadable' }, () => supportEndOf(this.deps.reads.kitSupport(drive.rootPath)))
    }
  }

  /** Staging's probe for `Drive writable`, counted in `occupied()` while it goes (so an import or a discard answers
   *  busy), never shown as a run: `busy` when a run, a discard or the sweep began since the block's start; `not-real`
   *  when `updates/`, tested again right before the probe, is no real folder or the test proves nothing (the folder
   *  read the block took may be up to 250 ms old; T6.9b lens 5 L-2). */
  private async supportProbe(ctx: StagingContext, updatesDir: string): Promise<StagingRefused | null | 'busy' | 'not-real'> {
    // T7.9 part B (record §5.9; §5.7 "Older than the drive"): a run older than the drive writes nothing, the probe's
    // file included: `Drive writable: not checked`.
    if (this.occupied() || this.older !== null) return 'busy'
    this.probing = true
    try {
      if ((await testRealFolder(ctx, updatesDir)) !== 'real') return 'not-real'
      return await probeDrive(ctx, updatesDir)
    } finally {
      this.probing = false
    }
  }

  setAuditHook(hook: UpdateAuditHook | null): void {
    this.audit = hook
  }

  setHandoffQuit(quit: HandoffQuit | null): void {
    this.quit = quit
  }

  setHandoffQuestions(questions: HandoffQuestions | null): void {
    this.questions = questions
  }

  // ---- the start confirmation (record §5.7 "When an app confirms", "The confirmation module"; T7.5a part A2, T7.11)

  /** T7.9 part A fix round (R-4): main says the confirmation comes, before the window's page loads; from then on a
   *  `status` call waits for it as for one that runs. A flag only: nothing starts, nothing is read. */
  expectConfirmationAtWindowUp(): void {
    this.confirmationComes = true
  }

  confirmAtWindowUp(): Promise<void> {
    this.confirmation ??= this.confirm().finally(() => {
      this.confirmationEnded = true
      this.endConfirmation()
    })
    return this.confirmation
  }

  /**
   * The one run of this process, never rejecting. Only on a prepared drive, by the drive's own app (`isDriveApp`, the
   * hand-off's precondition), never in a run older than the drive (a "yes" kept, at the start or since) and never after
   * a start whose older-than-drive read failed (T7.9 part B: the confirmation never runs on a failed check): such a run
   * reads and writes none of the confirmation's files. Then the wait for step (1)'s removal alone (at most 10 s, never
   * the sweep); nothing while this process holds `updates/applying/`; then `findUpdates` and, on its `real` answer,
   * confirm.ts's run. It is no run: `occupied()` never counts it (Q12).
   */
  private async confirm(): Promise<void> {
    try {
      const drive = this.drive
      if (drive === null) return
      if (this.older !== null || this.startCheckFailed) return
      if (!quietly(false, () => this.deps.handoff.driveApp())) return
      await this.removal
      if (this.applyingHeld) return
      const found = findUpdates(this.deps.fs.start, drive.rootPath)
      if (found.kind !== 'real') return
      const ctx = this.context(drive)
      const running = this.deps.runningVersion.text
      await confirmStart({
        ctx,
        updatesDir: found.dir,
        running,
        system: systemOf(this.deps.host.platform),
        apps: () => this.deps.reads.rootApps(drive.rootPath),
        append: (event, fields) => this.appendLine(event, fields),
        newlyConfirmed: () => this.newlyConfirmed(ctx, found.dir, running)
      })
      this.startPostUpdate(drive.rootPath, found.dir, running)
    } catch (error) {
      report('the start confirmation failed', error)
    }
  }

  /** The post-update hook's run (record §6.9 "The trigger"), after this run's confirmation; the hook decides the rest of
   *  its trigger. Not awaited, so the confirmation ends and the status, unlock, lock and quit never wait for it; a
   *  rejection is reported. */
  private startPostUpdate(rootPath: string, updatesDir: string, running: string): void {
    const hook = this.deps.postUpdate
    if (hook === undefined) return
    const platform = this.deps.host.platform
    void hook
      .run({
        root: rootPath,
        updatesDir,
        platform,
        system: systemOf(platform),
        runningVersion: running,
        keys: this.deps.keys,
        envelopes: this.envelopes,
        log: (event, fields) => {
          this.appendLine(event, fields)
        }
      })
      .catch((error: unknown) => report('the post-update hook failed', error))
  }

  /** A newly made `confirmed/<V>_<os>`, right after its line: `UPD-UPDATED` with the kept envelope's summary (null when
   *  the envelope does not read, does not verify or names another version), then `update_applied`. Never rejects. */
  private async newlyConfirmed(ctx: StagingContext, updatesDir: string, version: string): Promise<void> {
    let summary: UpdateSummaryMap | null = null
    try {
      const kept = await readKeptEnvelope(ctx, updatesDir, version, this.deps.keys, this.envelopes)
      if (kept !== null && kept.version === version) summary = kept.summary ?? null
    } catch (error) {
      // A failed read answers null (testRealFolder and readCheckedFile answer every failed call); only a throw out of
      // verifyEnvelope, readPayloadFiles or summaryMap comes here, which no row reaches without a test-only seam. Without
      // this the throw would lose the notice and the event of a marker that is never newly made again.
      report('the kept envelope could not be read', error)
    }
    this.updated = { version, summary }
    this.tellOrKeep({ event: 'update_applied', version })
  }

  workspaceUnlocked(): void {
    const events = [...this.keptEvents.values()]
    this.keptEvents.clear()
    for (const event of events) this.tellAudit(event)
  }

  // ---- updates:notice (record §5.7 "The notice channel", "When a shown notice is logged"; T7.9 part A)

  /**
   * One call, after the calls before it: an argument outside the forms answers `ignored` (noticeRequestOf); `shown` and
   * `closed` by their rules below. It never refuses: anything that throws inside answers `ignored`. Off a prepared drive
   * and in a run that answers older than the drive every answer is a normal run's, and nothing is written (Q9 (d)).
   */
  notice(argument?: unknown): Promise<NoticeAnswer> {
    const answer = this.noticeTail.then(() => this.noticeNow(argument))
    this.noticeTail = answer.catch(() => undefined)
    return answer
  }

  private async noticeNow(argument: unknown): Promise<NoticeAnswer> {
    await this.wait
    try {
      const request = noticeRequestOf(argument)
      if (request === null) return IGNORED
      return request.event === 'shown' ? await this.noticeShown(request.code) : await this.noticeClosed(request.code)
    } catch (error) {
      report('a notice call failed', error)
      return IGNORED
    }
  }

  /** `shown` (record §5.7 "When a shown notice is logged"): `noted` when the notice holds now by main's own reads (the
   *  four main cannot check always do), else `ignored`; one `notice` line per code and process, the first time it holds
   *  (a line that could not be written is tried again at a later `shown`). A second `shown` answers as the first would
   *  and writes no second line (Q9 (e)). */
  private async noticeShown(code: UpdateNoticeCode): Promise<NoticeAnswer> {
    if (!(await this.noticeHolds(code))) return IGNORED
    this.shownCodes.add(code)
    if (!this.loggedCodes.has(code) && this.mayWriteNotices() && this.appendLine('notice', [['code', code]])) this.loggedCodes.add(code)
    return NOTED
  }

  /** Whether the notice of `code` holds now by main's own reads: the drive part `status` answers, under the same 250 ms
   *  rule and held as it is. */
  private async noticeHolds(code: UpdateNoticeCode): Promise<boolean> {
    if (UNCHECKED_NOTICES.has(code)) return true
    // The kept "yes" only: the notice channel makes no check of its own (T7.9 part B, ruled).
    if (code === 'UPD-OLDER-THAN-DRIVE') return this.older !== null
    if (code === 'UPD-UPDATED') return this.updated !== null
    const drive = this.driveStatus(this.run)
    if (drive.kind !== 'prepared') return false
    if (code === 'UPD-FILE-DAMAGED-ON-DRIVE') return drive.notice !== null
    if (code === 'UPD-APP-DAMAGED') return drive.appDamaged !== null
    if (code === 'UPD-POLICY-UNREADABLE') return drive.policy.file === 'unreadable'
    const reads = await this.answeredNoticeReads(drive)
    if (code === 'UPD-READY') return reads.offer?.kind === 'ready'
    if (code === 'UPD-CONTINUE') return reads.offer?.kind === 'continue'
    return !this.outcomeClosed && reads.outcome?.outcome.code === code
  }

  /**
   * `closed` (record §5.7 "The notice channel"): counts only for a code reported `shown` in this process; for an outcome
   * only when it is the outcome of the last `status` answer that carried one and that line is still the last valid
   * line (a new read); anything else answers `ignored` and changes nothing. A counted `closed` of an outcome ends
   * `outcome` for the process and writes `last-result.seen` (a write that fails is ignored, one try per process: Q9
   * (c)); after a write that succeeded, a rolled-back version is told as `update_rolled_back` (record §8.6). `closed` of
   * UPD-UPDATED clears `updated` for the process; of any other code it writes nothing. No `update.log` line.
   */
  private async noticeClosed(code: UpdateNoticeCode): Promise<NoticeAnswer> {
    if (!this.shownCodes.has(code)) return IGNORED
    if (!isOutcomeCode(code)) {
      if (code === 'UPD-UPDATED') this.updated = null
      return NOTED
    }
    const carried = this.carried
    const drive = this.drive
    if (this.outcomeClosed || carried === null || carried.outcome.code !== code || drive === null) return IGNORED
    const found = findUpdates(this.deps.fs.start, drive.rootPath)
    if (found.kind !== 'real') return IGNORED
    const read = await readLastResultForCount(found.dir, this.deps.fs.staging, this.deps.host.platform)
    if (read.kind !== 'lines' || read.lines.at(-1)?.text !== carried.line) return IGNORED
    this.outcomeClosed = true
    if (this.mayWriteNotices() && writeSeenLine(found.dir, carried.line) && ROLLED_BACK_NOTICES.has(code)) {
      this.tellOrKeep({ event: 'update_rolled_back', version: carried.outcome.version })
    }
    return NOTED
  }

  /** The notice channel writes only on a prepared drive, and nothing in a run that answers older than the drive, while
   *  the latest older-than-drive check failed, or after a start whose older-than-drive read failed (T7.9 part B). */
  private mayWriteNotices(): boolean {
    return this.drive !== null && this.older === null && !this.olderUnknown && !this.startCheckFailed
  }

  // ---- updates:handoff (record §5.4 "The channel", "Order before the lock"; the lock and what follows are part A2's)

  /**
   * One call: an argument of none of the five forms answers `none`; `confirm` and `abort` redeem the live token; a
   * `restart`, `continue` or `back` (P8, T7.5b: also while the hook's per-drive part runs) while anything else goes
   * answers `busy`, and past busy spends the live token and runs its checks in the record's order, the first that
   * applies deciding. A handed dependency that throws rejects the call
   * (the channel's fixed error, `updates.restart.failed`: "a call that answers nothing"), never an answer of its own.
   */
  async handoff(argument?: unknown): Promise<HandoffAnswer> {
    await this.wait
    const request = handoffRequestOf(argument)
    if (request === null) return NONE_HANDOFF
    if (request.action === 'confirm' || request.action === 'abort') {
      // T7.9 part B (record §5.7 "Later in a run"; at a865d9a1): the call's own check first, from one listing of the
      // root. A first "yes" spends the live token, so the redeem below answers `expired` (nothing done, no line); in the
      // third start mode every action answers the refusal.
      if (this.drive !== null) this.checkOlder(this.rootListing(this.drive.rootPath))
      if (this.older?.atStart === true) return refusedAnswer(this.olderThanDriveRefusal(this.older), false)
      return this.redeemHandoff(request.action, request.token)
    }
    // P8 (T7.5b; record §6.10 "Its answers before the lock"): `back` is `busy` too while the hook's per-drive part runs.
    if (this.occupied() || (request.action === 'back' && this.hookPartRuns())) return BUSY
    this.handoffToken = null
    const call: HandoffCall = { status: CHECKING_HANDOFF(), cancel: false }
    this.handoffCall = call
    try {
      // Status's drive reads, taken once here and held while the call goes, as during a run or a discard (§5.7 `offer`:
      // "the reads are held while a run, a discard or a hand-off goes, as `status`'s other drive reads are"). The notice
      // reads with them, when none is kept.
      if (this.drive !== null) {
        this.heldReads = this.startReads(this.drive, null)
        const notices = this.holdNoticeReads(this.drive)
        if (notices !== null) await notices
      }
      if (request.action === 'restart') return await this.restart(call, request.version)
      return request.action === 'back' ? await this.back(call) : await this.continueUpdate(call)
    } finally {
      this.handoffCall = null
      this.heldReads = null
      this.driveReads = null
      this.offerRead = null
      this.noticeStart = null
    }
  }

  /** "Restart and update": busy, not-a-drive, older-than-drive, none, not-drive-app, not-available, in-progress,
   *  synced-folder, cap, pre-check, policy, verification, re-hash, #935's question, #888's save, confirm. */
  private async restart(call: HandoffCall, version: string): Promise<HandoffAnswer> {
    const drive = this.drive
    if (drive === null) return refusedAnswer(this.notADrive(), false)
    // The call's one listing of the drive's root (T7.1 part C, rulings Q3; T7.9 part B, D20): the older-than-drive check,
    // "made at this call from one listing of the root" (record §5.4 "Order before the lock"), `confirm`'s `mac` (record
    // §5.4 "Its answers") and the payload check's input read it.
    const apps = this.rootListing(drive.rootPath)
    const older = this.checkOlder(apps)
    if (older !== null) return refusedAnswer(this.olderThanDriveRefusal(older), false)
    const found = findUpdates(this.deps.fs.start, drive.rootPath)
    const staged = this.staged
    const parsed = parseSemver(version)
    if (found.kind !== 'real' || staged === null || staged.version !== version || parsed === null) return NONE_HANDOFF
    if (compareSemver(parsed, this.deps.runningVersion) <= 0) return NONE_HANDOFF
    const ctx = this.context(drive)
    const computer = this.deps.handoff.computer()
    // last-result.txt's one read: its last line's hold-back here, the count at its own step (restartByLastResult, the
    // offer's function too).
    const count = restartByLastResult(await readLastResultForCount(found.dir, ctx.fs, ctx.platform), version, computer)
    if (count.kind === 'held-back') return NONE_HANDOFF
    const logV = logVersion(version)
    // A cancel answered `stopping` stops the call at its next check point (§5.4 "Progress and cancel"): after each awaited
    // step that comes before a line or a removal.
    if (call.cancel) return this.handoffAborted(logV)
    if (!quietly(false, () => this.deps.handoff.driveApp())) return this.handoffRefused(logV, 'not-drive-app', { code: 'UPD-NOT-DRIVE-APP', params: {} })
    if (this.deps.keys.length === 0) return this.handoffRefused(logV, 'not-available', { code: 'UPD-NOT-AVAILABLE', params: {} })
    if (applyingPresent(this.deps.fs.start, found.dir)) return this.handoffRefused(logV, 'in-progress', { code: 'UPD-IN-PROGRESS', params: {} })
    const synced = await this.syncedFolder(drive.rootPath)
    if (call.cancel) return this.handoffAborted(logV)
    if (synced) return this.handoffRefused(logV, 'synced-folder', { code: 'UPD-SYNCED-FOLDER', params: {} })
    if (count.kind === 'cant-read') return this.handoffRefused(logV, 'cant-read', { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, false, count.cause)
    if (count.kind === 'cap') return this.capRefused(logV)
    const pre = await checkDriveBeforeDialog(ctx)
    if (call.cancel) return this.handoffAborted(logV)
    if (pre.kind === 'refused') return this.preCheckRefused(logV, pre)
    const policy = this.deps.reads.policy(drive.configPath)
    if (policy.install === 'managed') return this.handoffRefused(logV, 'policy-managed', { code: 'UPD-POLICY-MANAGED', params: {} })
    if (policy.install === 'invalid') return this.handoffRefused(logV, 'policy-invalid', { code: 'UPD-POLICY-INVALID', params: {} })
    const check = await checkStaged({
      ctx,
      versionDir: join(found.dir, 'staging', version),
      version,
      keys: this.deps.keys,
      input: this.payloadInput(policy, apps, drive.rootPath),
      progress: (done, total) => {
        call.status = { state: 'checking', done, total }
      },
      cancelled: () => call.cancel
    })
    // Before kind 1's removal and every line of the verification's end too.
    if (check.kind === 'cancelled' || call.cancel) return this.handoffAborted(logV)
    if (check.kind === 'recheck') return this.handoffRefused(logV, 'recheck', check.refusal, true)
    if (check.kind === 'cant-read') return this.handoffRefused(logV, 'cant-read', { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, false, check.cause)
    if (check.kind === 'damaged') {
      // Kind 1 and the re-hash: the staged folder is removed as a discard removes it; a removal that fails goes to
      // app.log, and the answer stays.
      const end = await discardOnDrive(ctx, staged, { version })
      this.stagedMayBeGone()
      if (end.kind === 'refused' && end.cause !== null) reportCause('a damaged staged update could not be removed', end.cause)
      return this.handoffRefused(logV, 'damaged', { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} })
    }
    const agreed = await this.askBeforeConfirm(call)
    if (agreed === null) return this.handoffAborted(logV)
    // T7.9 part B, fix round 1 (A-1): a "yes" one of main's moments kept while the questions were up (a check made
    // meanwhile) refuses here, with no line, as the call's own check does: no token is minted after a "yes".
    if (this.older !== null) return refusedAnswer(this.olderThanDriveRefusal(this.older), false)
    return this.mintHandoffToken({ action: 'restart', version, logVersion: logV, scripts: check.scripts, agreed, direction: 'forward' }, carriesMacApp(apps))
  }

  /** "Continue the update": busy, not-a-drive, older-than-drive, none, finished-or-dead (step (1)), not-drive-app, cap,
   *  pre-check, #935's question, #888's save, confirm. */
  private async continueUpdate(call: HandoffCall): Promise<HandoffAnswer> {
    const drive = this.drive
    if (drive === null) return refusedAnswer(this.notADrive(), false)
    // The call's one listing of the root, as `restart`'s: the older-than-drive check reads it (T7.9 part B, D20).
    const older = this.checkOlder(this.rootListing(drive.rootPath))
    if (older !== null) return refusedAnswer(this.olderThanDriveRefusal(older), false)
    const found = findUpdates(this.deps.fs.start, drive.rootPath)
    if (found.kind !== 'real' || this.applyingHeld) return NONE_HANDOFF
    const step1 = this.deps.handoff.step1
    const decision = await step1.decideNow({ root: drive.rootPath, updatesDir: found.dir, mode: 'continue' } satisfies Step1Facts)
    if (decision.kind === 'remove') {
      // A finished or dead folder is removed here as at a start; no sweep follows in this process. A cancel answered
      // `stopping` during the decision stops the call before the removal (§5.4 "Progress and cancel").
      if (call.cancel) return this.handoffAborted(handoffLogVersion(decision.plan.version))
      await this.removeApplying(step1, decision.plan)
      return NONE_HANDOFF
    }
    if (decision.kind === 'held') {
      // A live lock or more than 64 entries holds the folder for the process (no offer); a read that failed goes to
      // app.log only.
      if (decision.why !== 'read-failed') this.applyingHeld = true
      reportHeld(decision)
      return NONE_HANDOFF
    }
    if (decision.kind !== 'in-progress') return NONE_HANDOFF
    const ctx = this.context(drive)
    const applyingDir = join(found.dir, APPLYING_FOLDER)
    const read = await readHandoffFile(ctx, applyingDir)
    if (read.kind === 'failed') return NONE_HANDOFF
    // The version the call names: handoff.txt's usable one, else the one staged version (§5.3); the lines name it too,
    // `unknown` when it is none or fails V.
    const usable = read.kind === 'read' ? read.facts.version : null
    const version = usable ?? (await oneStagedVersion(ctx, found.dir))
    const logV = handoffLogVersion(version)
    // P8 (T7.5b): a "Continue going back" (handoff.txt reads `mode back`).
    const direction = read.kind === 'read' ? read.facts.mode : 'forward'
    if (call.cancel) return this.handoffAborted(logV)
    if (!quietly(false, () => this.deps.handoff.driveApp())) return this.handoffRefused(logV, 'not-drive-app', { code: 'UPD-NOT-DRIVE-APP', params: {} })
    const computer = this.deps.handoff.computer()
    // Cap (a): another computer or boot (or no readable hand-off file) gets three new tries.
    for (const failure of await resetMarkersOnAnotherComputer(ctx, applyingDir, read, computer)) reportCause('a finish marker could not be removed', failure)
    // Cap (b) and (d): the three tries spent, a marker or last-result.txt that could not be read, the failed-hand-off count
    // of this version on this computer and boot (continueCap, the offer's function too).
    const cap = await continueCap(ctx, found.dir, version, computer, true)
    if (call.cancel) return this.handoffAborted(logV)
    if (cap.kind === 'cant-read') return this.handoffRefused(logV, 'cant-read', { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, false, cap.cause)
    if (cap.kind === 'markers-spent') {
      this.handoffLine('handoff-failed', [['version', logV], ['class', 'finish-cap'], ['code', 'UPD-HELPER-BLOCKED']])
      if (version !== null && parseSemver(version) !== null) {
        // P8 (T7.5b; §5.4 "After a failed spawn" (P8 adds)): a "Continue going back" run's line carries `mode=back`.
        const end = await appendHelperBlocked(found.dir, version, computer, ctx.fs, ctx.platform, direction)
        if (end.kind === 'failed') reportCause('the helper-blocked line could not be written', end.cause)
      }
      return refusedAnswer({ code: 'UPD-HELPER-BLOCKED', params: {} }, false)
    }
    if (cap.kind === 'cap') return this.capRefused(logV)
    const pre = await checkDriveForContinue(ctx, found.dir)
    if (call.cancel) return this.handoffAborted(logV)
    if (pre !== null) return this.preCheckRefused(logV, pre)
    const agreed = await this.askBeforeConfirm(call)
    if (agreed === null) return this.handoffAborted(logV)
    // As `restart`'s (fix round 1, A-1): no token after a "yes" kept while the questions were up.
    if (this.older !== null) return refusedAnswer(this.olderThanDriveRefusal(this.older), false)
    // `mac` is true for `continue` whatever the listing holds (T7.9 part B, rulings Q10): a stop in the middle of the Mac
    // app's swap can leave its artifact out of the root.
    return this.mintHandoffToken({ action: 'continue', version, logVersion: logV, scripts: null, agreed, direction }, true)
  }

  /**
   * "Go back to version {n}" (P8, T7.5b; record §6.10 "Its answers before the lock", in this order, the first that applies
   * deciding; `busy` is handoff()'s): not-a-drive, older-than-drive, `none` when the offer's conditions no longer hold
   * (but "no entry at `updates/applying`", which keeps its own step), not-drive-app, in-progress, synced-folder, the
   * failed-hand-off count, the pre-check, the record check (§8.5), the policy read again, the two bundled scripts read
   * whole (a read that fails: `none`), #935's question and #888's save, confirm with `<t>`. Not for `back`: the empty
   * key set, the verification and the re-hash. The lines name the running version.
   */
  private async back(call: HandoffCall): Promise<HandoffAnswer> {
    const drive = this.drive
    if (drive === null) return refusedAnswer(this.notADrive(), false)
    const apps = this.rootListing(drive.rootPath)
    const older = this.checkOlder(apps)
    if (older !== null) return refusedAnswer(this.olderThanDriveRefusal(older), false)
    const found = findUpdates(this.deps.fs.start, drive.rootPath)
    const goBack = this.deps.handoff.goBack
    if (found.kind !== 'real' || goBack === undefined) return NONE_HANDOFF
    const ctx = this.context(drive)
    const target = await this.goBackOffer(ctx, found.dir, await this.goBackTarget(ctx, drive, found.dir), false)
    if (target === null) return NONE_HANDOFF
    const running = this.deps.runningVersion.text
    const logV = handoffLogVersion(running)
    if (call.cancel) return this.handoffAborted(logV)
    if (!quietly(false, () => this.deps.handoff.driveApp())) return this.handoffRefused(logV, 'not-drive-app', { code: 'UPD-NOT-DRIVE-APP', params: {} })
    if (applyingPresent(this.deps.fs.start, found.dir)) return this.handoffRefused(logV, 'in-progress', { code: 'UPD-IN-PROGRESS', params: {} })
    const synced = await this.syncedFolder(drive.rootPath)
    if (call.cancel) return this.handoffAborted(logV)
    if (synced) return this.handoffRefused(logV, 'synced-folder', { code: 'UPD-SYNCED-FOLDER', params: {} })
    const count = await readLastResultForCount(found.dir, ctx.fs, ctx.platform)
    if (call.cancel) return this.handoffAborted(logV)
    if (count.kind === 'failed') return this.handoffRefused(logV, 'cant-read', { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, false, count.cause)
    if (failedHandoffCount(count.lines, running, this.deps.handoff.computer()) >= HANDOFF_TRIES) return this.capRefused(logV)
    const pre = await checkDriveBeforeDialog(ctx)
    if (call.cancel) return this.handoffAborted(logV)
    if (pre.kind === 'refused') return this.preCheckRefused(logV, pre)
    let release: DriveReleaseRead | null
    try {
      release = this.deps.reads.driveRelease(drive.rootPath)
    } catch {
      release = null
    }
    const record = release === null ? ({ kind: 'cant-read', code: null } as const) : await recordCheckOf(ctx, release, target)
    if (call.cancel) return this.handoffAborted(logV)
    // The reader keeps the errno token only (record §6.10 "What it logs"): `err` and no `syscall`.
    if (record.kind === 'cant-read') return this.handoffRefused(logV, 'cant-read', { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, false, { code: record.code, syscall: null })
    if (record.kind === 'cant-write') return this.handoffRefused(logV, 'cant-write', { code: 'UPD-CANT-WRITE-DRIVE', params: {} })
    const policy = this.deps.reads.policy(drive.configPath)
    if (policy.install === 'managed') return this.handoffRefused(logV, 'policy-managed', { code: 'UPD-POLICY-MANAGED', params: {} })
    if (policy.install === 'invalid') return this.handoffRefused(logV, 'policy-invalid', { code: 'UPD-POLICY-INVALID', params: {} })
    const scripts = await readBundledScripts(goBack, ctx.platform)
    if (scripts === null) return NONE_HANDOFF
    // T7.5b part B (F-14 (P8 adds), §6.10 "The order"): the questions are told they are "Go back"'s, to `target`.
    const agreed = await this.askBeforeConfirm(call, { goBackTo: target })
    if (agreed === null) return this.handoffAborted(logV)
    // As `restart`'s (fix round 1, A-1): no token after a "yes" kept while the questions were up.
    if (this.older !== null) return refusedAnswer(this.olderThanDriveRefusal(this.older), false)
    return this.mintHandoffToken({ action: 'back', version: target, logVersion: logV, scripts, agreed, direction: 'back' }, carriesMacApp(apps))
  }

  /** Whether the post-update hook's per-drive part runs now (record §6.9 "How long it may take": a `back` call is `busy`
   *  then), or (T8.5a, brief-notes r3 N5) its steps (3), (5a) and (5b) run, also after a part that was already done. A
   *  hook whose state cannot be read counts as not running. */
  private hookPartRuns(): boolean {
    return quietly(false, () => {
      const hook = this.deps.postUpdate?.state()
      return hook?.perDrive === 'running' || hook?.steps === true
    })
  }

  /** `confirm`'s re-test of "Go back"'s offer before its first write (record §6.10 "When it is offered", every condition;
   *  T7.5b question 3): `<t>` while it stands, else null. `status.handoff` is `checking` meanwhile, and any other call
   *  answers `busy`. */
  private async goBackStands(): Promise<string | null> {
    const drive = this.drive
    if (drive === null) return null
    const found = findUpdates(this.deps.fs.start, drive.rootPath)
    if (found.kind !== 'real') return null
    const ctx = this.context(drive)
    return this.goBackOffer(ctx, found.dir, await this.goBackTarget(ctx, drive, found.dir), true)
  }

  /** #935's question, then #888's save (part B: main's own, set by setHandoffQuestions), each asking only when it
   *  applies: `status.handoff` is `asking` while either is up. The ids of the tasks the question named and the user
   *  agreed to stop, or null when the call is aborted (an abort answer, a question that throws, or none set). The two
   *  `call.cancel` checks are a belt: `cancel` changes nothing while a question is up, and no order reaches them. */
  private async askBeforeConfirm(call: HandoffCall, about?: HandoffQuestionAbout): Promise<readonly string[] | null> {
    const questions = this.questions
    if (questions === null) {
      report('the hand-off\'s questions are not set; not updating', null)
      return null
    }
    // T7.5b part B: a `back` call tells each question what it is about; the others call them as P7 did.
    const tasks = await this.asking(call, () => (about === undefined ? questions.askTasks() : questions.askTasks(about)))
    if (tasks === null || tasks.kind !== 'go-on' || call.cancel) return null
    const saved = await this.asking(call, () => (about === undefined ? questions.saveChanges() : questions.saveChanges(about)))
    if (saved !== 'go-on' || call.cancel) return null
    return tasks.agreed
  }

  /** One question with `status.handoff` `asking` while it is up; one that throws answers null (aborted). */
  private async asking<T>(call: HandoffCall, ask: () => Promise<T>): Promise<T | null> {
    const before = call.status
    call.status = ASKING
    try {
      return await ask()
    } catch (error) {
      report('a question before the hand-off failed', error)
      return null
    } finally {
      call.status = before
    }
  }

  /** `mac`: the restart dialog's Mac sentence (record §5.4 "Its answers", "The restart dialog"; T7.1 part C). */
  private mintHandoffToken(token: Omit<HandoffToken, 'value'>, mac: boolean): HandoffAnswer {
    const value = randomUUID()
    this.handoffToken = { ...token, value }
    return { kind: 'confirm', token: value, version: token.version, mac }
  }

  /** The drive root's apps from one `reads.rootApps` listing, or null when the root cannot be listed. */
  private rootListing(root: string): readonly RootApp[] | null {
    try {
      return this.deps.reads.rootApps(root)
    } catch {
      return null
    }
  }

  /** `confirm` or `abort` with a token: one that is not live answers `expired`; a live one is spent. `abort` ends the
   *  hand-off; `confirm` tests #935's case again (a task now that the call's question did not name, or no questions to
   *  test with: `expired`) and starts the quit (`quitting`). P8 (T7.5b question 3): a `confirm` of "Go back" then tests
   *  the offer's conditions again before its first write (a failed test: `none`, the token spent, nothing written, no
   *  line), then logs the line `go-back` before the teardown and the lock (record §6.10 "The order"). */
  private async redeemHandoff(action: 'confirm' | 'abort', asked: string): Promise<HandoffAnswer> {
    // T7.9 part B, fix round 1 (A-1): no token is redeemed after a "yes" (the first "yes" spends the live one, and none
    // is minted after it; this holds even so): the token is spent, nothing done, no line.
    if (this.older !== null) {
      this.handoffToken = null
      return EXPIRED
    }
    const live = this.handoffToken
    if (live === null || asked !== live.value) return EXPIRED
    this.handoffToken = null
    if (action === 'abort') return this.handoffAborted(live.logVersion)
    const questions = this.questions
    if (quietly(true, () => questions === null || questions.tasksRunning(live.agreed))) return EXPIRED
    const quit = this.quit
    const parts = this.deps.handoff.afterLock
    // T7.1 part A2 (A1 review R2): a `confirm` whose quit cannot start rejects, so the window shows the channel's fixed
    // error (`updates.restart.failed`), never `expired`: the token was live, and nothing changed on the drive.
    if (quit === null || parts === undefined) throw new Error('Update service: the hand-off has no quit to start')
    // "Go back" leaves the running version: its hand-off names it (handoff.txt's `version`, the lines' `<v>`) and goes
    // to the target `<t>`, the token's version.
    const running = this.deps.runningVersion.text
    const target = live.action === 'back' ? live.version : null
    if (live.action === 'back') {
      const call: HandoffCall = { status: CHECKING_HANDOFF(), cancel: false }
      this.handoffCall = call
      let stands: string | null
      try {
        stands = await this.goBackStands()
      } finally {
        this.handoffCall = null
      }
      // T8.8a fix round 1, K7 (review r3 N1): the re-test also holds the hook's per-drive part to "not running now", as
      // the `back` call does (`busy` then); one that runs fails the re-test as any other condition does.
      if (stands === null || stands !== target || this.hookPartRuns()) return NONE_HANDOFF
      // A cancel answered `stopping` meanwhile stops it here, and a "yes" kept meanwhile refuses as above (A-1).
      if (call.cancel) return this.handoffAborted(live.logVersion)
      if (this.older !== null) return EXPIRED
      this.appendLine('go-back', [
        ['version', running],
        ['to', stands]
      ])
    }
    // Taken by the quit once its lock answered; a call-off after that changes nothing.
    let begun = false
    const route: HandOffRoute = { direction: live.direction, target }
    const armed: ArmedHandoff = {
      action: live.action,
      version: live.action === 'back' ? running : live.version,
      logVersion: live.logVersion,
      scripts: live.scripts,
      calledOff: () => {
        if (this.armed !== armed || begun) return
        this.armed = null
        this.releaseHeldReads()
        this.handoffAborted(armed.logVersion)
      },
      afterLock: async (outcome, control) => {
        if (this.armed !== armed || begun) return
        begun = true
        await this.afterLock(armed, route, parts, outcome, control)
      }
    }
    this.armed = armed
    // Status's drive reads, taken once here and held from the redeemed `confirm` to the end of the process (the hand-off
    // goes until then: record §5.7 `offer`, "the reads are held while a run, a discard or a hand-off goes"). The notice
    // reads with them, when none is kept: started here and not awaited, so nothing comes between #935's test above and
    // the quit (a status call meanwhile waits for them).
    if (this.drive !== null) {
      this.heldReads = this.startReads(this.drive, null)
      void this.holdNoticeReads(this.drive)
    }
    try {
      quit(armed)
    } catch (error) {
      this.armed = null
      this.releaseHeldReads()
      report('the hand-off quit could not start', error)
      throw error
    }
    return QUITTING
  }

  /** The drive reads a redeemed `confirm` held, released by its call-off (or by a quit that could not start). */
  private releaseHeldReads(): void {
    this.heldReads = null
    this.driveReads = null
    this.offerRead = null
    this.noticeStart = null
  }

  /** After the quit's lock (T7.1 part A2; record §5.4 "Who hands off"): `clean` hands off (handoff-spawn.ts); a lock
   *  that lost the working copy or failed refuses with one line (no code: the window is closed) and writes nothing, the
   *  update still staged. Never throws. */
  private async afterLock(armed: ArmedHandoff, route: HandOffRoute, parts: AfterLockParts, outcome: LockOutcome, control: HandoffControl): Promise<void> {
    try {
      if (outcome !== 'clean') {
        this.handoffLine('handoff-refused', [
          ['version', armed.logVersion],
          ['reason', outcome === 'working_copy_lost' ? 'working-copy-lost' : 'lock-failed']
        ])
        return
      }
      const drive = this.drive
      if (drive === null) return
      const found = findUpdates(this.deps.fs.start, drive.rootPath)
      const updatesDir = found.kind === 'real' ? found.dir : join(drive.rootPath, UPDATES_FOLDER)
      const target = route.target
      // P8 (T7.5b; record §6.10 "The order"): "Go back"'s record write and content set, after the lock and before
      // `applying/` (go-back.ts); with no `goBack` deps nothing can be written, and the hand-off ends there. Every `back`
      // has its writes: one with no target fails them, so it ends as a failed write and never writes `applying/` (T8.8a
      // fix round 1, K8, review r3 N2; _Was:_ no writes for a target null, and the hand-off went on).
      const goBack = this.deps.handoff.goBack
      const prepare =
        armed.action !== 'back'
          ? null
          : async (): Promise<boolean> =>
              target !== null &&
              goBack !== undefined &&
              goBackBeforeApplying({
                deps: goBack,
                root: drive.rootPath,
                updatesDir,
                platform: this.deps.host.platform,
                running: this.deps.runningVersion.text,
                target,
                log: (event, fields) => void this.appendLine(event, fields)
              })
      await handOff({
        ctx: this.context(drive),
        updatesDir,
        plan: { action: armed.action, version: armed.version, logVersion: armed.logVersion, scripts: armed.scripts, direction: route.direction, target, prepare },
        computer: this.deps.handoff.computer(),
        parts,
        monotonic: () => this.deps.clock.monotonic(),
        line: (event, fields) => this.handoffLine(event, fields),
        report: (reason, cause) => reportCause(reason, cause),
        control
      })
    } catch (error) {
      report('the hand-off after the lock failed', error)
    }
  }

  // ---- older than the drive, later in a run (T7.9 part B; record §5.7 "Older than the drive", "Later in a run")

  checkOlderThanDrive(): { readonly version: string } | null {
    try {
      const drive = this.drive
      if (drive === null) return null
      return this.checkOlder(this.rootListing(drive.rootPath))
    } catch (error) {
      report('the older-than-drive check failed', error)
      return this.keptOlderThanDrive()
    }
  }

  keptOlderThanDrive(): { readonly version: string } | null {
    const older = this.older
    return older === null ? null : { version: older.version }
  }

  /** K10 (C22): a flag only, set once by main right after the runner's answer; nothing starts, nothing is read. */
  startFailed(): void {
    this.failedStart = true
  }

  /**
   * One check over a call's listing of the root (null: the listing failed): the kept "yes", or the check (older-than-
   * drive.ts) over that listing with this system and the running version. The first "yes" is kept for the run: it spends
   * the live hand-off token and ends the offer's cache, unless a held state goes, whose end clears the reads it holds
   * (`carried` stays: Q9 (d)). A listing that failed decides nothing and keeps nothing; until a later check reads the
   * root, the notice channel writes nothing. Writes nothing on the drive, no line.
   */
  private checkOlder(apps: readonly RootApp[] | null): { readonly version: string } | null {
    if (this.drive === null) return null
    let answer: { readonly version: string } | null = null
    try {
      if (apps === null) throw new Error('the root could not be listed')
      if (this.older === null) answer = olderThanDriveOf({ platform: this.deps.host.platform, runningVersion: this.deps.runningVersion, rootApps: apps })
      this.olderUnknown = false
    } catch {
      this.olderUnknown = true
      return this.keptOlderThanDrive()
    }
    if (answer !== null && this.older === null) {
      this.older = { version: answer.version, atStart: false }
      this.handoffToken = null
      // Fix round 1 (A-4): the cache ends only while no held state goes. A run, a discard, a hand-off call or a redeemed
      // `confirm` keeps its reads to its end, which clears them, so the answers meanwhile keep `outcome` and `lastAttempt`
      // (Q9 (d)); the offer goes with the kept "yes" (answeredNoticeReads). _Was:_ both cleared in every state.
      if (!this.holdsReads()) {
        this.offerRead = null
        this.noticeStart = null
      }
    }
    return this.keptOlderThanDrive()
  }

  /** The refusal (rulings Q14): the drive's version and the running one. The import, the discard and the hand-off give
   *  it with no line. */
  private olderThanDriveRefusal(older: { readonly version: string }): Extract<ImportOnlyRefusal, { code: 'UPD-OLDER-THAN-DRIVE' }> {
    return { code: 'UPD-OLDER-THAN-DRIVE', params: { version: older.version, runningVersion: this.deps.runningVersion.text } }
  }

  /** The app's synced-folder check; one that throws counts as no (it is handed in never throwing). */
  private async syncedFolder(root: string): Promise<boolean> {
    try {
      return (await this.deps.handoff.syncedFolder(root)) === true
    } catch (error) {
      report('the synced-folder check failed', error)
      return false
    }
  }

  /** The pre-check's refusal by its reason: the codes an import gives (UPD-DRIVE-READ-ONLY, UPD-DRIVE-FULL,
   *  UPD-CANT-WRITE-DRIVE), with the failed call's `err` and `syscall`. */
  private preCheckRefused(logV: string, pre: StagingRefused): HandoffAnswer {
    const refusal = pre.refusal
    if (refusal.code === 'UPD-IN-PROGRESS') return this.handoffRefused(logV, 'in-progress', refusal)
    if (refusal.code === 'UPD-DRIVE-READ-ONLY') return this.handoffRefused(logV, 'read-only', refusal, false, pre.cause)
    if (refusal.code === 'UPD-DRIVE-FULL') return this.handoffRefused(logV, 'full', refusal, false, pre.cause)
    return this.handoffRefused(logV, 'cant-write', { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, false, pre.cause)
  }

  private handoffRefused(logV: string, reason: HandoffRefusedReason, refusal: HandoffRefusal, recheck = false, cause: ImportIoCause | null = null): HandoffAnswer {
    const fields: UpdateLogField[] = [
      ['version', logV],
      ['reason', reason],
      ['code', refusal.code]
    ]
    if (cause !== null && IO_REASONS.has(reason)) {
      const err = codeOf(cause)
      if (err !== null) fields.push(['err', err])
      const call = bareSyscall(cause.syscall)
      if (call !== null) fields.push(['syscall', call])
    }
    this.handoffLine('handoff-refused', fields)
    return refusedAnswer(refusal, recheck)
  }

  /** Cap (d) (§5.4): the line, and nothing appended to `last-result.txt`. */
  private capRefused(logV: string): HandoffAnswer {
    this.handoffLine('handoff-failed', [
      ['version', logV],
      ['class', 'finish-cap'],
      ['code', 'UPD-HELPER-BLOCKED']
    ])
    return refusedAnswer({ code: 'UPD-HELPER-BLOCKED', params: {} }, false)
  }

  private handoffAborted(logV: string): HandoffAnswer {
    this.handoffLine('handoff-aborted', [['version', logV]])
    return ABORTED
  }

  /** One hand-off line, unless the last hand-off line this process wrote had the same event, reason, class and code
   *  (a refusal repeated by the window adds one line). Remembered only when the appender wrote it. */
  private handoffLine(event: UpdateLogEvent, fields: readonly UpdateLogField[]): void {
    const value = (key: string): string => fields.find(([k]) => k === key)?.[1] ?? ''
    const key = [event, value('reason'), value('class'), value('code')].join(' ')
    if (this.lastHandoffLine === key) return
    if (this.appendLine(event, fields)) this.lastHandoffLine = key
  }

  // ---- the answers and their lines

  private occupied(): boolean {
    return this.run !== null || this.discarding || this.sweeping || this.probing || this.handoffCall !== null || this.armed !== null
  }

  private notADrive(): Extract<ImportOnlyRefusal, { code: 'UPD-NOT-A-DRIVE' }> {
    return { code: 'UPD-NOT-A-DRIVE', params: { runningVersion: this.deps.runningVersion.text } }
  }

  private context(drive: PreparedPaths): StagingContext {
    return { root: drive.rootPath, platform: this.deps.host.platform, fs: this.deps.fs.staging }
  }

  private refuseBeforeDialog(refusal: ImportRefusal, facts: LineFacts = {}): ImportFileAnswer {
    this.importLine('import-refused', refusedFields(refusal.code, facts), refusal.code, true)
    return { kind: 'refused', refusal }
  }

  private refuseRead(refusal: ImportRefusal, facts: LineFacts): ImportFileAnswer {
    this.importLine('import-refused', refusedFields(refusal.code, facts), refusal.code, false)
    return { kind: 'refused', refusal }
  }

  /** A cancel before the file was read writes no line (§3.5 updates:cancel). */
  private cancelledBeforeRead(): ImportFileAnswer {
    return { kind: 'cancelled' }
  }

  /** A cancel once the file was read: `import-cancelled`, with the version when the payload was accepted. */
  private cancelled(version: string | null): ImportFileAnswer {
    this.importLine('import-cancelled', version === null ? [] : [['version', logVersion(version)]], null, false)
    return { kind: 'cancelled' }
  }

  /** One import line, unless it is a refusal before the dialog of the same code as the last import line this process
   *  wrote, which was one too (N-7: a page that repeats a refused call adds one line, not one per call). Remembered only
   *  when the appender wrote it. Only on a prepared drive. */
  private importLine(event: 'import-refused' | 'import-staged' | 'import-cancelled', fields: readonly UpdateLogField[], code: string | null, beforeDialog: boolean): void {
    if (this.drive === null) return
    const last = this.lastImportLine
    if (beforeDialog && last !== null && last.beforeDialog && last.code === code) return
    if (this.appendLine(event, fields)) this.lastImportLine = { code, beforeDialog }
  }

  /** Hands a line to the appender: true when it wrote it (an appender that throws wrote nothing). */
  private appendLine(event: UpdateLogEvent, fields: readonly UpdateLogField[]): boolean {
    const drive = this.drive
    if (drive === null) return false
    try {
      return this.deps.appendLog(drive, event, fields) === true
    } catch (error) {
      report('an update.log line could not be handed on', error)
      return false
    }
  }

  /** A run or a discard may have removed the staged update: none is claimed from here (null while the drive still holds
   *  it is the safe direction; the next start reads again), and the support block's `Staged update` reads `not checked`
   *  from here (§5.9). It sets `staged` to null and ends the sweep's proof, nothing else; the run's drive reads end where
   *  importFile ends the run, in its `finally`, and after a commit (§3.5). */
  private stagedMayBeGone(): void {
    this.staged = null
    this.stagedProven = false
  }

  private reportLeft(step: string, failure: RemovalFailure | null): void {
    if (failure !== null) reportCause('a staging folder was left after a failed removal', failure.cause, { step, link: failure.link })
  }

  /** The hook's answer: `dropped` when none is set; null when it threw (reported, and never kept). */
  private tellAudit(event: UpdateAuditEvent): UpdateAuditAnswer | null {
    const hook = this.audit
    if (hook === null) return 'dropped'
    try {
      return hook(event)
    } catch (error) {
      report('the audit hook threw', error)
      return null
    }
  }

  /** An event the hook drops is kept, one per kind, until the next `workspaceUnlocked` (record §8.6; `update_staged`
   *  never comes here: it stays dropped, Δ-105). */
  private tellOrKeep(event: UpdateAuditEvent): void {
    if (this.tellAudit(event) === 'dropped') this.keptEvents.set(event.event, event)
  }
}

async function quietlyAsync(work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch {
    /* the answer is already decided */
  }
}

/** The update service of this process, its start step run (record §3.5 "The service and its start"). Never throws. */
export function createUpdateService(deps: UpdateServiceDeps): UpdateService {
  return new Service(deps)
}
