import type { App, BrowserWindow, BrowserWindowConstructorOptions, Dialog, MessageBoxOptions, OpenDialogOptions, WebContents } from 'electron'
import { realpathSync } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { homedir, uptime, userInfo } from 'node:os'
import { dirname } from 'node:path'
import { mainUiLanguage, tMain } from './services/i18n'
import { log } from './services/logging'
import { readUpdatePolicy } from './services/policy'
import { embeddedBuildDate } from './services/updates/build-date'
import { readDriveRelease, rootApps } from './services/updates/drive-release'
import { embeddedKeySet } from './services/updates/keys'
import { createStep1, isDriveApp, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO } from './services/updates/handoff'
import { readKitSupport } from './services/updates/kit-support'
import type { ThisComputer } from './services/updates/last-result'
import { isSyncedFolder, SYNC_INFO_MAX_BYTES } from './services/updates/synced-folder'
import { NODE_BUNDLE_FS, NODE_START_FS, type UpdateServiceDeps } from './services/updates/service'
import { NODE_STAGING_FS } from './services/updates/staging'
import { appendUpdateLogLine } from './services/updates/update-log'
import { parseSemver, type Semver } from './services/updates/version'
import type { ResolvedPaths } from './services/workspace'
import { SECURE_WINDOW_WEB_PREFERENCES } from './window-security'

// App-update W-4 (F-14; docs/app-updates.md §3.5 "The service and its start", "Who picks the file"; T6.2's notes-2 "What
// T6.3 hands in"): what main hands the process's one update service. Kept out of index.ts (which pulls in the whole
// Electron main process) and handed Electron's parts as arguments, so its rows can run without Electron:
// tests/unit/update-service-deps.test.ts. index.ts makes it once, at module scope, and builds the service from it and
// from nothing else (backend-start-wiring.test.ts).

/** The parts of `process` the glibc hook reads: the system, and Node's diagnostic report, typed loosely because the
 *  hook checks at run time that the report and its `getReport` are there (T6.3 review M-1). */
export interface GlibcProcess {
  readonly platform: NodeJS.Platform
  readonly report?: unknown
}

/** What index.ts hands in: Electron's `app`, `dialog`, `BrowserWindow` and `process`, as far as the service needs them
 *  (the window class also made: the macOS helper-blocked box's parent, T7.1 A2 review, major 2). */
export interface UpdateServiceEnv {
  readonly app: Pick<App, 'getVersion'>
  readonly dialog: Pick<Dialog, 'showOpenDialog' | 'showMessageBox'>
  readonly BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'> & (new (options: BrowserWindowConstructorOptions) => BrowserWindow)
  readonly process: GlibcProcess & { getSystemVersion(): string }
}

/** The running version of a build whose own version does not parse: that build embeds no key (fail closed). */
const UNPARSED_VERSION: Semver = { text: '0.0.0', major: '0', minor: '0', patch: '0', prerelease: [], build: [] }

/** Why the runtime glibc could not be read: a closed list, the one field of its app.log line. */
type GlibcUnread = 'no-report' | 'no-get-report' | 'report-threw' | 'no-glibc-field'

/**
 * The service's dependencies for a layout, from Electron's parts. Made once per process (index.ts, module scope), so
 * the glibc hook it holds reads once per process. For each layout: the embedded key set and this app's version (a
 * version that does not parse fails closed: no key, so every update file answers UPD-NOT-AVAILABLE, and one fixed
 * app.log line; T6.3 sheet answer 4), the computer (CF-50), the clock, the drive's own readers, the build date this
 * build embeds (build-date.ts, record §5.10; `updates:status` answers it), main's dialog, the update.log appender,
 * node:fs, step (1) as the start hook (T7.1, record §5.4 "Step (1)'s place in the start step") and what
 * `updates:handoff` is handed. Not handed: an audit sink (PR-6b's T6.10b sets that on the service) and the hand-off's
 * quit (set where the quit lives). Never throws.
 */
export function updateServiceDepsFor(env: UpdateServiceEnv): (layout: ResolvedPaths | null) => UpdateServiceDeps {
  const glibc = runtimeGlibcHook(env.process, glibcUnread)
  return (layout) => {
    const running = parseSemver(env.app.getVersion())
    if (running === null) {
      try {
        log.warn('Update service: the app version does not parse, so no update file is accepted')
      } catch {
        /* the log is best-effort: the start and the failure state get their service all the same (T6.9 lens 3) */
      }
    }
    return {
      paths: layout,
      keys: running === null ? [] : embeddedKeySet.keys,
      runningVersion: running ?? UNPARSED_VERSION,
      host: {
        platform: env.process.platform,
        osVersion: () => env.process.getSystemVersion(),
        glibc,
        uiLanguage: mainUiLanguage
      },
      clock: { now: () => Date.now(), monotonic: () => performance.now() },
      reads: { policy: readUpdatePolicy, driveRelease: readDriveRelease, rootApps, kitSupport: readKitSupport, buildDate: () => embeddedBuildDate },
      chooseFile: (caller) => chooseUpdateFile(env, caller),
      appendLog: appendUpdateLogLine,
      fs: { bundle: NODE_BUNDLE_FS, staging: NODE_STAGING_FS, start: NODE_START_FS },
      ...handoffDepsFor(env, layout)
    }
  }
}

/** Record §5.3 `boot`: a computer's boot time in epoch seconds from the wall clock and its uptime,
 *  `max(0, Math.round(nowMs / 1000 - uptimeSeconds))` (a dead clock battery can make the difference negative; L2-24). */
export function bootSeconds(nowMs: number, uptimeSeconds: number): number {
  return Math.max(0, Math.round(nowMs / 1000 - uptimeSeconds))
}

/** This computer as release 1 names it (record §5.3 `boot`): the system token and the boot time in epoch seconds. */
function thisComputer(platform: NodeJS.Platform): ThisComputer {
  return { os: platform, boot: bootSeconds(Date.now(), uptime()) }
}

/** A wait of `ms` milliseconds on the event loop's timers. */
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The macOS box's parent (record :1558, owner 2026-12-12): small, blank (no URL loaded, no preload), the shared secure
 *  web preferences, shown, and not closable, resizable, minimizable, zoomable or full-screen by the user. */
const BOX_PARENT_OPTIONS: BrowserWindowConstructorOptions = {
  width: 400,
  height: 200,
  show: true,
  resizable: false,
  closable: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false
}

/**
 * Main's helper-blocked box (record §5.4 "The `helper-blocked` notice after the teardown", CF-83): the window is closed by
 * then, so a native message box of main, its title, text and one button from main's catalogs in main's language at the
 * call; `signal` closes it (the hand-off's 60 s, or a `started` that appeared). Resolves once it closed. On Windows and
 * Linux it has no parent window. On macOS Electron's signal does not close a message box with no parent window
 * (electron.d.ts, `showMessageBox`'s `signal`), so there it is attached to a small blank window made for it and
 * destroyed once the box closed, whatever closed it (T7.1 A2 review, major 2; owner 2026-12-12). That window's close
 * starts nothing: index.ts's `window-all-closed` does nothing on macOS, and no other handler watches every window.
 */
async function helperBlockedBox(env: UpdateServiceEnv, signal: AbortSignal): Promise<void> {
  const options: MessageBoxOptions = {
    title: tMain('main.dialog.helperBlocked.title'),
    message: tMain('main.dialog.helperBlocked.text'),
    buttons: [tMain('main.dialog.helperBlocked.ok')],
    signal
  }
  if (env.process.platform !== 'darwin') {
    await env.dialog.showMessageBox(options)
    return
  }
  const parent = new env.BrowserWindow({ ...BOX_PARENT_OPTIONS, webPreferences: { ...SECURE_WINDOW_WEB_PREFERENCES } })
  try {
    parent.excludedFromShownWindowsMenu = true
    await env.dialog.showMessageBox(parent, options)
  } finally {
    try {
      parent.destroy()
    } catch {
      /* a window already gone */
    }
  }
}

/** `process.kill(pid, 0)`: `dead` only for ESRCH (a process that exists and may not be signalled lives). */
function signal(pid: number): 'dead' | 'live' {
  try {
    process.kill(pid, 0)
    return 'live'
  } catch (error) {
    return (error as { code?: unknown }).code === 'ESRCH' ? 'dead' : 'live'
  }
}

/** The running `.app` bundle on macOS (process.execPath is `<bundle>/Contents/MacOS/<name>`), else null. */
function runningBundle(platform: NodeJS.Platform): string | null {
  if (platform !== 'darwin') return null
  const bundle = dirname(dirname(dirname(process.execPath)))
  return bundle.endsWith('.app') ? bundle : null
}

/** The home folders the synced-folder check reads (`os.homedir()` and the account's own), each that answers. */
function homes(): string[] {
  const out: string[] = []
  for (const read of [() => homedir(), () => userInfo().homedir]) {
    try {
      const home = read()
      if (typeof home === 'string' && home !== '' && !out.includes(home)) out.push(home)
    } catch {
      /* a home that cannot be read adds none */
    }
  }
  return out
}

/** A regular file's first SYNC_INFO_MAX_BYTES + 1 bytes, or null (not a regular file, or a call failed). */
async function readBounded(path: string): Promise<Uint8Array | null> {
  try {
    const handle = await open(path, 'r')
    try {
      if (!(await handle.stat()).isFile()) return null
      const buffer = Buffer.alloc(SYNC_INFO_MAX_BYTES + 1)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      return buffer.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

/** Step (1) for the layout's drive, and what `updates:handoff` is handed (T7.1 parts A1 and A2: the checks, then what the
 *  hand-off after the lock is handed). #935's question and #888's save
 *  are part B's: until it lands, both answer `aborted` (no hand-off is confirmed) and the `confirm` re-test finds a task.
 *  The older-than-drive check is T7.9's: until it lands, none. */
function handoffDepsFor(env: UpdateServiceEnv, layout: ResolvedPaths | null): Pick<UpdateServiceDeps, 'startHook' | 'handoff'> {
  const platform = env.process.platform
  const driveApp = (): boolean => layout !== null && isDriveApp({ platform, root: layout.rootPath, env: process.env, bundle: runningBundle(platform) })
  const step1 = createStep1({
    platform,
    computer: () => thisComputer(platform),
    pids: { own: process.pid, parent: process.ppid },
    driveApp,
    signal,
    delay,
    sync: NODE_APPLYING_SYNC_IO,
    io: NODE_APPLYING_IO
  })
  return {
    startHook: step1,
    handoff: {
      step1,
      olderThanDrive: () => null, // T7.9
      driveApp,
      syncedFolder: (root) =>
        isSyncedFolder({
          platform,
          root,
          env: process.env,
          home: homes(),
          readFile: readBounded,
          realpath: (path) => {
            try {
              return realpathSync.native(path)
            } catch {
              return null
            }
          }
        }),
      computer: () => thisComputer(platform),
      askTasks: async () => 'aborted', // part B (#935)
      saveChanges: async () => 'aborted', // part B (#888)
      tasksRunning: () => true, // part B (#935's re-test at confirm)
      // T7.1 part A2: after the lock (record §5.4): the spawn's facts (node:child_process's spawn is handoff-spawn.ts's
      // own) and the helper-blocked box.
      afterLock: { pid: process.pid, env: () => process.env, stat: (path) => stat(path), delay, box: (signal) => helperBlockedBox(env, signal) }
    }
  }
}

/**
 * Main's own dialog for an update file (record §3.5 "Who picks the file"): parented to the window that called (a window
 * driven without focus gets it too; unparented when the caller has none), one file, the update file filter and "All
 * files", no default folder, titled in main's language at each call. One path, or null for a dialog that was cancelled
 * or answered anything else. A dialog that cannot open (a caller whose window is gone, no display) counts as closed
 * here as it does in the service. The picked path never leaves main.
 */
async function chooseUpdateFile(env: UpdateServiceEnv, caller: unknown): Promise<string | null> {
  try {
    const sender = (caller as { sender?: WebContents } | null | undefined)?.sender
    const parent = sender ? env.BrowserWindow.fromWebContents(sender) : null
    const options: OpenDialogOptions = {
      title: tMain('main.dialog.importUpdate'),
      properties: ['openFile'],
      filters: [
        { name: tMain('main.dialog.filterUpdate'), extensions: ['hrupdate'] },
        { name: tMain('main.dialog.filterAll'), extensions: ['*'] }
      ]
    }
    const picked = parent ? await env.dialog.showOpenDialog(parent, options) : await env.dialog.showOpenDialog(options)
    return picked.canceled || picked.filePaths.length !== 1 ? null : picked.filePaths[0]!
  } catch {
    return null // counted as closed
  }
}

/** The glibc hook's app.log line: a fixed reason and a closed-list field, never an error's message. */
function glibcUnread(reason: GlibcUnread): void {
  try {
    log.warn('Update service: the runtime glibc could not be read', { reason })
  } catch {
    /* the log is best-effort */
  }
}

/**
 * CF-50: the runtime glibc on Linux (T6.3 review M-1, m-4), null on every other system without a report. Read at the
 * first call and kept for the process: the runtime's glibc cannot change while it runs, and the report is built
 * synchronously on the main thread (tens of milliseconds). A null first answer is kept too: no report object, no
 * getReport function and a header without the field (a runtime with no glibc) are facts of this runtime, and a report
 * that threw would stall the main thread again at each later call for the same refusal; so every update that names a
 * Linux floor answers UPD-CANT-CHECK-LINUX-FLOOR until the app starts again, and the line is written once. The service
 * still asks once per import. Never throws.
 */
function runtimeGlibcHook(proc: GlibcProcess, unread: (reason: GlibcUnread) => void): () => string | null {
  let kept: { readonly glibc: string | null } | null = null
  return () => {
    if (proc.platform !== 'linux') return null
    kept ??= { glibc: readRuntimeGlibc(proc, unread) }
    return kept.glibc
  }
}

/** One read of Node's report: its network part left out for the call when the setting is a boolean (T6.3 sheet answer
 *  5), and the setting put back in the same synchronous step, a throw included. */
function readRuntimeGlibc(proc: GlibcProcess, unread: (reason: GlibcUnread) => void): string | null {
  try {
    const report = proc.report as { excludeNetwork?: unknown; getReport?: unknown } | null | undefined
    if (typeof report !== 'object' || report === null) {
      unread('no-report')
      return null
    }
    if (typeof report.getReport !== 'function') {
      unread('no-get-report')
      return null
    }
    const previous = report.excludeNetwork
    const exclude = typeof previous === 'boolean'
    if (exclude) report.excludeNetwork = true
    let header: unknown
    try {
      header = (report.getReport() as { header?: unknown } | null)?.header
    } finally {
      if (exclude) report.excludeNetwork = previous
    }
    const glibc = typeof header === 'object' && header !== null ? (header as { glibcVersionRuntime?: unknown }).glibcVersionRuntime : null
    if (typeof glibc === 'string' && glibc !== '') return glibc
    unread('no-glibc-field')
    return null
  } catch {
    unread('report-threw')
    return null
  }
}
