// The update service (app-update W-4, W-5, W-82; F-5, F-14's service half, F-21's refusal; docs/app-updates.md §3.5,
// §3.6, §4.5): one object per process behind the five update channels callable while locked (T6.3 registers its first
// four methods as `updates:importFile`, `updates:status`, `updates:cancel` and `updates:discardStaged`, T6.10a the fifth
// as `updates:supportDetails`, §5.9's block), built with its start step. It runs an update file's import in the
// record's order over the reader (bundle.ts) and the drive's functions (staging.ts), holds the run's state, the one-time old-file token, the staged update and the sweep's notice, and writes
// every update.log line of the import from the facts each verdict carries. Every answer is a typed code with its
// parameters (shared/updates/import-types.ts), never copy, never an address, never a path.
//
// The order of a call to importFile (record §4.5, its first row): a run already going, a discard, or the start step's
// sweep still going when the channels' wait ends: `busy`; a call that hands back a token: not live, `expired`, live,
// spent now; (0) P7's place; an empty key set: UPD-NOT-AVAILABLE; a root that is no prepared drive: UPD-NOT-A-DRIVE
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
// folderContainment), runs P7's place (step (1), the removal of a finished or dead `updates/applying/`, empty in
// PR-6a), and lstats `updates/applying/` (step (2): present, or a stat that fails other than with ENOENT, means no sweep
// for this process). Its asynchronous part, the sweep (staging.ts's planSweep and carryOutSweep, awaited calls that
// yield between entries), starts on a later turn of the event loop, so after initBackend has returned or thrown; every
// method waits for it until it ends or 10 s after it started, whichever comes first, and a call after that never waits.
//
// What it does not do: open the file dialog (main hands its own in), register a channel or check a sender (T6.3), read
// or write anything under `workspace/`, or read anything under a root that is no prepared drive. It writes on the drive
// only through staging.ts, the reader's data pass into the folders staging made, and the update.log appender. It takes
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
import { driveAppVersion, type DriveReleaseRead, type RootApp } from './drive-release'
import type { UpdateKey } from './envelope'
import type { KitSupportRead } from './kit-support'
import { foldMemberName } from './member-name'
import type { PayloadInput } from './payload'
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
import { buildSupportFields, supportBlockText, type KeptEnvelope, type SupportDriveInput } from './support-details'
import type { UpdateLogEvent, UpdateLogField, UpdateLogPaths } from './update-log'
import type { Semver } from './version'
import { isSupportReferenceCode } from '../../../shared/updates/support-reference'
import type { AcceptedPayload, UpdateSystem } from '../../../shared/updates/types'
import type {
  CancelAnswer,
  DamagedOnDriveNotice,
  DiscardStagedAnswer,
  ImportFileAnswer,
  ImportIoCause,
  ImportOnlyRefusal,
  ImportRefusal,
  ImportRunStatus,
  ImportUpdateFacts,
  ImportWarning,
  StagingLinkName,
  StagingRefused,
  SupportDetailsAnswer,
  SupportEndStatus,
  UpdatePolicyStatus,
  UpdatesDriveStatus,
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

/** A content-free event for the workspace's audit log (record §8.6, W-18): what the audit sink is told. */
export interface UpdateAuditEvent {
  readonly event: 'update_staged'
  readonly version: string
}
export type UpdateAuditHook = (event: UpdateAuditEvent) => void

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
  /** P7's place in the start step (CF-54): runs once `updates/` is found a real folder, before step (2) and the sweep,
   *  so before any channel answers. Empty in PR-6a. */
  readonly startHook?: (facts: { readonly updatesDir: string }) => void
}

/** The five channels' methods (record §3.5, §5.9), and the audit sink the normal start sets and the failure state never
 *  sets. */
export interface UpdateService {
  importFile(argument?: unknown, caller?: unknown): Promise<ImportFileAnswer>
  status(): Promise<UpdatesStatus>
  cancel(): Promise<CancelAnswer>
  discardStaged(argument?: unknown): Promise<DiscardStagedAnswer>
  /** "Copy details for support" (record §5.9): the block, never a refusal. */
  supportDetails(argument?: unknown): Promise<SupportDetailsAnswer>
  setAuditHook(hook: UpdateAuditHook | null): void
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

interface DriveReads {
  /** `findUpdates`' answer, taken by the same read (record §5.9 V7): the support block's folder row needs the missing
   *  `updates/` that `updatesFolder` folds into `real`. */
  readonly found: UpdatesFound
  readonly updatesFolder: 'real' | 'not-real'
  readonly inProgress: boolean
  readonly policy: UpdatePolicyStatus
  readonly supportEnd: SupportEndStatus
}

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
  private notice: DamagedOnDriveNotice | null = null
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
      const found = findUpdates(this.deps.fs.start, drive.rootPath)
      if (found.kind !== 'real') return
      // (1) P7's place: a finished or dead updates/applying/ is removed here, before step (2) and the sweep (CF-54).
      this.deps.startHook?.({ updatesDir: found.dir })
      // (2) never a sweep while updates/applying/ exists (or its stat proves nothing): staged stays null for the process.
      if (applyingPresent(this.deps.fs.start, found.dir)) return
      this.sweeping = true
      this.wait = new Promise<void>((resolve) => {
        setImmediate(() => {
          const timer = setTimeout(resolve, START_WAIT_MS)
          ;(timer as { unref?: () => void }).unref?.()
          void this.sweep(drive, found.dir).finally(() => {
            clearTimeout(timer)
            resolve()
          })
        })
      })
    } catch (error) {
      this.sweeping = false
      report('the start step failed', error)
    }
  }

  /** (3) the sweep's reads and decisions, (4) the staged update and the notice, (5) its removals, then its lines. */
  private async sweep(drive: PreparedPaths, updatesDir: string): Promise<void> {
    try {
      const ctx = this.context(drive)
      const plan = await planSweep(ctx, updatesDir)
      this.staged = plan.staged
      this.stagedProven = plan.stagedProven
      this.notice = plan.notice
      for (const failure of await carryOutSweep(ctx, plan)) reportCause('a removal the start-up sweep decided failed', failure.cause, { reason: failure.reason })
      for (const fields of sweptLogFields(plan)) this.appendLine('staging-swept', fields)
    } catch (error) {
      this.staged = null
      this.stagedProven = false
      this.notice = null
      report('the start-up sweep failed', error)
    } finally {
      this.sweeping = false
    }
  }

  // ---- updates:importFile

  async importFile(argument?: unknown, caller?: unknown): Promise<ImportFileAnswer> {
    await this.wait
    if (this.occupied()) return BUSY
    const redeem = this.takeToken(argument)
    if (redeem === 'expired') return EXPIRED
    const run: Run = { status: CHECKING, cancel: false, policy: null }
    this.run = run
    try {
      return await this.runImport(run, redeem, caller)
    } finally {
      this.run = null
      this.heldReads = null
      // The reads it took at its start show the run's own policy: the next answer reads again (§3.5's 250 ms rule).
      this.driveReads = null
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
    // (0) P7's place: a start that answers UPD-OLDER-THAN-DRIVE refuses here and writes no line (no such check in PR-6a).
    if (this.deps.keys.length === 0) return this.refuseBeforeDialog({ code: 'UPD-NOT-AVAILABLE', params: {} })
    const drive = this.drive
    if (drive === null) return { kind: 'refused', refusal: this.notADrive() }
    const policy = this.deps.reads.policy(drive.configPath)
    run.policy = policy
    // Status's drive reads, taken once here with the run's own policy, before its first check of the drive and its first
    // write: every answer while the run goes carries them (§3.5; T6.2p).
    this.heldReads = this.startReads(drive, run)
    if (policy.install === 'managed') return this.refuseBeforeDialog({ code: 'UPD-POLICY-MANAGED', params: {} })
    if (policy.install === 'invalid') return this.refuseBeforeDialog({ code: 'UPD-POLICY-INVALID', params: {} })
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
      if (run.cancel) return this.cancelledBeforeRead()
      if (picked === null) return CLOSED
      path = picked
      run.status = CHECKING
    }
    const read = await readUpdateFile(path, {
      keys: this.deps.keys,
      input: this.payloadInput(policy, drive.rootPath),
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
    this.notice = null
    this.driveReads = null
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
   *  glibc (Linux), the policy's cap, the drive record's app_version and the root's apps (null when the root cannot be
   *  listed), the clock now. */
  private payloadInput(policy: UpdatePolicy, root: string): PayloadInput {
    const release = this.deps.reads.driveRelease(root)
    let apps: readonly RootApp[] | null
    try {
      apps = this.deps.reads.rootApps(root)
    } catch {
      apps = null
    }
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
    await this.wait
    const run = this.run
    return {
      runningVersion: this.deps.runningVersion.text,
      available: this.deps.keys.length > 0,
      import: run?.status ?? IDLE,
      buildDate: quietly(null, () => this.deps.reads.buildDate()),
      drive: this.driveStatus(run)
    }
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
      staged: updatesFolder === 'real' ? this.staged : null,
      notice: this.notice,
      sweeping: this.sweeping,
      supportEnd
    }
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
    // P7's place: a start that answers UPD-OLDER-THAN-DRIVE refuses here and writes no line (no such check in PR-6a).
    this.discarding = true
    try {
      // Status's drive reads, taken once here: every answer while the discard goes carries them (§3.5; T6.2p).
      this.heldReads = this.startReads(drive, null)
      // The request's own string version, read once: the drive half and the answer below see the same one.
      const asked = requestedVersion(argument)
      const staged = this.staged
      const end = await discardOnDrive(this.context(drive), staged, asked === null ? null : { version: asked })
      this.driveReads = null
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
    if (this.occupied()) return 'busy'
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

  // ---- the answers and their lines

  private occupied(): boolean {
    return this.run !== null || this.discarding || this.sweeping || this.probing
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

  private tellAudit(event: UpdateAuditEvent): void {
    const hook = this.audit
    if (hook === null) return
    try {
      hook(event)
    } catch (error) {
      report('the audit hook threw', error)
    }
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
