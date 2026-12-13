import { guardedChannels, releaseGuardedHandlers, type TrustedSenders } from './ipc/guarded-handle'
import { registerOlderThanDriveState, registerStartFailureIpc } from './ipc/registerStartFailureIpc'
import { safeFailureForLog } from './services/failure-for-log'
import { tMain } from './services/i18n'
import { log } from './services/logging'
import { startFailureFrom } from './services/start-failure'
import type { HandoffQuestions, HandoffQuit, UpdateService } from './services/updates/service'
import { writeStartFailedLine } from './services/updates/update-log'
import type { ResolvedPaths } from './services/workspace'
import type { BackendStartFailure } from '../shared/types'

// #1024: the app's start in `app.whenReady` (main/index.ts), and what a start that throws leaves behind. Two steps:
//
// 1. The back end (`runBackendStart`). `initBackend` builds the workspace controller and every service and registers the
//    IPC handlers only at its end, so a throw before that (a drive that refuses the app's folders, a plaintext dev
//    database that cannot be opened, a fault in this version) used to leave the window with nothing to talk to: the
//    renderer's first `getWorkspaceState` was refused, the screen pointed at a `logs/app.log` that an encrypted
//    workspace does not write before an unlock, and the line logged was `String(err)`, the drive's paths included.
// 2. The window (`runWindowStart`, review M-2): the app protocol over the app's own renderer files, the menu, the window.
//    A throw there used to reject the callback's promise and open no window at all, while the process held the
//    single-instance lock against every later launch.
//
// Kept out of index.ts (which pulls in the whole Electron main process) so the integration rows can drive them:
// tests/integration/backend-start-failure.test.ts and window-start-failure.test.ts.

export interface BackendStartDeps {
  /** The main window's sender set (index.ts, module scope). */
  trustedSenders: TrustedSenders
  isDev: boolean
  /** This app's version (`app.getVersion()`), for the failed-start line of `updates/update.log` (W-14). */
  appVersion: string
  /** The drive layout the start resolved before it threw, or null; read only after a throw. */
  paths: () => ResolvedPaths | null
  /** The process's one update service (index.ts's `updateServiceFor`, made by {@link oneUpdateService}): the failure
   *  state registers the update channels again on it (app-update W-82). */
  updates: UpdateServiceGetter
}

/** The update service for a layout, built at most once per process (record §3.5 "The service and its start"). */
export type UpdateServiceGetter = (layout: ResolvedPaths | null) => UpdateService

/**
 * App-update W-82 (docs/app-updates.md §3.5 "The service and its start"): one update service per process, so its start
 * step runs once. `build` runs at the first call that does not throw, with the layout that call names; every later call
 * answers that service, whatever layout it names. `initBackend` calls it right after the `Update keys` line with the
 * layout it resolved; the failure state calls it again with the same layout, and gets the one built, or builds it, start
 * step included, when the start threw before that. A `build` that throws builds nothing: the next call tries again.
 * App-update T7.1 part A2 (record §5.4 "The hand-off channel"; rulings Q2): the hand-off's `quit` is set on the service
 * right after it is built, before anything that can throw, so the service of both start states holds it (the failure
 * card's "Continue the update" too), while the audit sink stays `initBackend`'s last statement (CF-59). Part B: so are
 * its `questions` (#935's question, #888's save and the re-test at `confirm`, asked through the main window's guard), the
 * same way and for the same reason.
 */
export function oneUpdateService(build: UpdateServiceGetter, quit: HandoffQuit, questions: HandoffQuestions): UpdateServiceGetter {
  let built: UpdateService | null = null
  return (layout) => {
    if (built === null) {
      const service = build(layout)
      service.setHandoffQuit(quit)
      service.setHandoffQuestions(questions)
      built = service
    }
    return built
  }
}

/** What the gate is told when even the thrown value cannot be read (a getter that throws on `code`). */
const UNREADABLE_FAILURE: BackendStartFailure = { cause: 'other', code: null }

/** App-update T7.9 part B (docs/app-updates.md §5.7 "Older than the drive"): the third start mode, which `initBackend`
 *  returns at once when the start's older-than-drive check answers "yes": the drive's newer version. */
export interface OlderThanDriveStart {
  readonly olderThanDrive: { readonly version: string }
}

/**
 * Run `start` (production passes `initBackend`). On a throw:
 * - one log line with `safeFailureForLog` (#956: a file error logs its code and system call, never its message, which
 *   names paths; any other error keeps its message; a value that cannot be read logs a fixed line);
 * - every handler the partial start had registered is removed (a throw after some registrars ran), and their count is
 *   logged, so a late throw (a back end half started behind the card) can be told apart; a channel registered before
 *   the start began stays (final round);
 * - the failure state's channels are registered (`registerStartFailureIpc`), so the gate shows why, in its language,
 *   and the update channels answer again, on the process's one update service (app-update W-82).
 * Returns the failure, or null when the start went through. Never throws: nothing in the catch may throw out of it
 * (review L-1), and a failure state that cannot be registered is logged too, and the window still opens onto the
 * renderer's fatal screen.
 *
 * App-update T7.9 part B (docs/app-updates.md §5.7 "Older than the drive", "The third start mode"): a start that returns
 * the older-than-drive mode (it wrote nothing) gets what the failure state registers, with the mode's workspace state
 * (`registerOlderThanDriveState`), and the runner returns the mode: never null, so index.ts's tripwire statement for a
 * start that did not go through installs the offline tripwire, and `backendStarted` stays false (no confirmation at
 * window up). No `start-failed` line and no "Backend initialization failed" line: no start failed. A registration that
 * throws is logged by a fixed reason, and the mode stands.
 */
export function runBackendStart(
  start: () => OlderThanDriveStart | void,
  deps: BackendStartDeps
): BackendStartFailure | OlderThanDriveStart | null {
  const registeredBefore = guardedChannels()
  let mode: OlderThanDriveStart | void
  try {
    mode = start()
  } catch (err) {
    let failure: BackendStartFailure
    try {
      failure = startFailureFrom(err)
    } catch {
      failure = UNREADABLE_FAILURE
    }
    log.error('Backend initialization failed', safeFailureForLog(err))
    // App-update W-14 (F-11): the failed-start line in the drive's `updates/update.log`, the one trace of this start that
    // outlives a quit before any unlock. Best-effort (the drive may be what failed): the cause, the code and the bare
    // system call, content-free by the line's grammar; nothing on a root that is no prepared drive. In a `try` of its
    // own, so neither the writer nor the layout getter can keep the failure state below from being registered.
    try {
      writeStartFailedLine(deps.paths(), { appVersion: deps.appVersion, thrown: err, failure })
    } catch {
      /* the writer never throws; the getter is the caller's */
    }
    try {
      const released = releaseGuardedHandlers(registeredBefore)
      if (released > 0) log.info('Backend start: removed the channels the partial start had registered', { released })
      registerStartFailureIpc({
        trustedSenders: deps.trustedSenders,
        failure,
        paths: deps.paths(),
        isDev: deps.isDev,
        appVersion: deps.appVersion,
        updates: deps.updates
      })
    } catch (registerErr) {
      log.error('Backend start: the failure state could not be registered', safeFailureForLog(registerErr))
    }
    return failure
  }
  if (typeof mode !== 'object' || mode === null) return null
  // The third start mode: what the failure state registers, all or none, with the mode's state.
  const registeredByMode = guardedChannels()
  try {
    registerOlderThanDriveState({
      trustedSenders: deps.trustedSenders,
      olderThanDrive: { version: mode.olderThanDrive.version },
      paths: deps.paths(),
      isDev: deps.isDev,
      appVersion: deps.appVersion,
      updates: deps.updates
    })
  } catch (registerErr) {
    try {
      releaseGuardedHandlers(registeredByMode)
    } catch {
      /* the release is best-effort; the line below still says why */
    }
    log.error('Backend start: the older-than-drive state could not be registered', safeFailureForLog(registerErr))
  }
  return mode
}

export interface WindowStartDeps {
  /** Electron's `dialog.showErrorBox`: a native box that needs no window (and no renderer). */
  showErrorBox: (title: string, body: string) => void
  /** `app.exit`: ends the process now, which releases the single-instance lock for the next launch. */
  exit: (code: number) => void
}

/**
 * #1024 review M-2: run the steps after the back end (production passes the rest of the `whenReady` callback). A throw
 * there leaves no window to show anything in, so: one log line with `safeFailureForLog`, a native error box in main's
 * language with fixed text (the card's own title, its general text and its help line: never the error), then
 * `exit(1)`. A box that cannot be shown (no display) still ends the app.
 */
export function runWindowStart(steps: () => void, deps: WindowStartDeps): void {
  try {
    steps()
  } catch (err) {
    log.error('App start failed after the back end', safeFailureForLog(err))
    try {
      deps.showErrorBox(
        tMain('app.fatal.title'),
        `${tMain('gate.startFailed.other')}\n\n${tMain('gate.startFailed.help')}`
      )
    } catch {
      /* no box (a Linux session with no display): the exit below still ends the app */
    }
    deps.exit(1)
  }
}
