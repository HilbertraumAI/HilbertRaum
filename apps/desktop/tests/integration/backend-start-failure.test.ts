import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

// #1024: a back-end start that throws. `initBackend` (main/index.ts) builds everything and registers the IPC handlers at
// its end, so a throw before that left the window with no handler at all: the renderer's `getWorkspaceState` was refused
// ("No handler registered"), the screen pointed at a `logs/app.log` an encrypted workspace does not write before an
// unlock, and the one log line was `String(err)`, the drive's paths included (#956's rule broken).
//
// `index.ts` cannot be imported under vitest (it is the whole Electron main process), so these rows drive the runner it
// starts `initBackend` through (`runBackendStart`, main/backend-start.ts) over the same calls `initBackend` makes on a
// real drive: `resolvePaths` + `ensureWorkspaceDirs`, and the workspace controller's start. The wiring itself is pinned
// in tests/unit/backend-start-wiring.test.ts.

// The IPC transport, as Electron's: `ipcMain.handle` refuses a second handler for a channel (Electron throws "Attempted
// to register a second handler for '<channel>'"), so a failure state registered over a channel the partial start had
// already taken fails here as it would in the app.
const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => {
      if (ipcState.handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`)
      ipcState.handlers.set(channel, fn)
    },
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  clipboard: { writeText: () => {} }
}))

// #1024 review L-4: the failure context is what the update plan's channels (P6, W-82) are built from, so the registrar's
// call is watched (calling through to the real registrar) to hold that the runner hands it the layout the start
// resolved, and the app version and the update service's getter.
const { registerSpy } = vi.hoisted(() => ({ registerSpy: vi.fn() }))
vi.mock('../../src/main/ipc/registerStartFailureIpc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/ipc/registerStartFailureIpc')>()
  registerSpy.mockImplementation(actual.registerStartFailureIpc)
  return { ...actual, registerStartFailureIpc: registerSpy }
})

// T6.3 review m-1 (fix round 1, F3): the update channels' narrow context in the failure state is what PR-6b's "Copy
// details for support" channel and P7's hand-off will read the layout and the version from, so the update registrar's
// call is watched the same way (calling through) to hold what the failure state hands it.
const { registerUpdatesSpy } = vi.hoisted(() => ({ registerUpdatesSpy: vi.fn() }))
vi.mock('../../src/main/ipc/registerUpdatesIpc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/ipc/registerUpdatesIpc')>()
  registerUpdatesSpy.mockImplementation(actual.registerUpdatesIpc)
  return { ...actual, registerUpdatesIpc: registerUpdatesSpy }
})

import { oneUpdateService, runBackendStart } from '../../src/main/backend-start'
import { guardedHandle, releaseGuardedHandlers, type TrustedSenders } from '../../src/main/ipc/guarded-handle'
import { registerUpdatesIpc } from '../../src/main/ipc/registerUpdatesIpc'
import { registerWorkspaceIpc } from '../../src/main/ipc/registerWorkspaceIpc'
import { initLogging, log, readLogTail } from '../../src/main/services/logging'
import { setMainDataPlace } from '../../src/main/services/i18n'
import { DEFAULT_POLICY, readUpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps } from '../../src/main/services/updates/drive-release'
import { createStep1, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO } from '../../src/main/services/updates/handoff'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { createUpdateService, NODE_BUNDLE_FS, NODE_START_FS, type HandoffQuestions, type HandoffQuit, type UpdateService } from '../../src/main/services/updates/service'
import { NODE_STAGING_FS } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import { ensureWorkspaceDirs, resolvePaths, type ResolvedPaths } from '../../src/main/services/workspace'
import { WorkspaceController, vaultPathsFrom } from '../../src/main/services/workspace-vault'
import type { AppContext } from '../../src/main/services/context'
import { olderThanDriveAtStart, updateServiceDepsFor, type UpdateServiceEnv } from '../../src/main/update-service-deps'
import { IPC } from '../../src/shared/ipc'
import type { WorkspaceStateInfo } from '../../src/shared/types'
import { tempRoot } from '../helpers/db-fixtures'
import { ANY_SENDER, invoke, type IpcHandlers } from '../helpers/ipc'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { denyNewFolders } from '../helpers/unreadable-dir'
import { hostOf, keySet, semver } from '../helpers/update-inputs'
import { workspaceStandIn } from '../helpers/workspace-stand-in'

const handlers = ipcState.handlers as unknown as IpcHandlers

const UPDATES_FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
/** F-14's update channels: PR-6a's four, PR-6b's one and PR-7b's two (the hand-off and the notice channel), the golden
 *  list T6.0b, T6.10a and T7.0g wrote from the record (updates-ipc.test.ts's R1). T7.9 part A (a recorded changed
 *  assertion): the whole `pr7b`, where T7.1 took its hand-off entry alone. */
const F14 = JSON.parse(readFileSync(join(UPDATES_FIXTURES, 'import', 'f14-locked-channels.json'), 'utf8')) as {
  pr6a: string[]
  pr6b: string[]
  pr7b: Array<{ channel: string }>
}
const F14_CHANNELS = [...F14.pr6a, ...F14.pr6b, ...F14.pr7b.map((entry) => entry.channel)]
/** The gate's state and the "Copy details for support" pair. */
const GATE_CHANNELS = [IPC.getLogTail, IPC.getWorkspaceState, IPC.writeClipboard]

/** What the failure state answers on, and nothing more: the gate's channels, and F-14's update channels (app-update
 *  W-82), so a release that cannot start can still take the update that repairs it. */
const FAILURE_CHANNELS = [...GATE_CHANNELS, ...F14_CHANNELS].sort()

/** The update service where a row is not about it: fixed answers, no drive read. */
const STAND_IN_SERVICE: UpdateService = {
  importFile: async () => ({ kind: 'closed' }),
  status: async () => ({
    runningVersion: '0.1.66',
    available: false,
    import: { state: 'idle' },
    buildDate: null,
    drive: { kind: 'none' },
    handoff: null
  }),
  cancel: async () => ({ kind: 'idle' }),
  discardStaged: async () => ({ kind: 'not-staged' }),
  supportDetails: async () => ({ kind: 'details', text: 'HilbertRaum support details\n' }),
  handoff: async () => ({ kind: 'none' }),
  notice: async () => ({ kind: 'ignored' }),
  setAuditHook: () => undefined,
  setHandoffQuit: () => undefined,
  setHandoffQuestions: () => undefined,
  expectConfirmationAtWindowUp: () => undefined,
  confirmAtWindowUp: async () => undefined,
  workspaceUnlocked: () => undefined,
  // T7.9 part B: never older here.
  checkOlderThanDrive: () => null,
  keptOlderThanDrive: () => null,
  // T8.8a fix round 1, K10 (a recorded setup change): the service's new method; index.ts calls it, the runner never does.
  startFailed: () => undefined
}

/** The hand-off's questions where a row is not about them (part B): never asked here. */
const QUESTIONS: HandoffQuestions = {
  askTasks: async () => ({ kind: 'aborted' }),
  saveChanges: async () => 'aborted',
  tasksRunning: () => true
}

/** The runner's dependencies as `index.ts` hands them over (the paths are the seam for the update plan's P6; the
 *  version goes into the failed-start line of `update.log`, W-14; the update service's getter, W-82). */
const deps = { trustedSenders: ANY_SENDER, isDev: false, appVersion: '0.1.66', paths: () => null, updates: () => STAND_IN_SERVICE }

/** The first two steps of `initBackend` over `root`: resolve the layout, create its four folders. */
function startOver(root: string): () => void {
  return () => {
    ensureWorkspaceDirs(resolvePaths({ envRoot: root, fallbackRoot: root }))
  }
}

async function gateState(): Promise<WorkspaceStateInfo> {
  return (await invoke(handlers, IPC.getWorkspaceState)).result as WorkspaceStateInfo
}

/** The log lines "Copy details for support" hands out (the redacted tail; this file registers no redaction roots). */
async function copiedLines(): Promise<string[]> {
  return (await invoke(handlers, IPC.getLogTail)).result as string[]
}

/** The failure line, by its message (the text support greps for), and its fields. */
function failureLine(lines: string[]): { line: string; fields: Record<string, unknown> } {
  const line = lines.find((l) => l.includes('[ERROR] Backend initialization failed'))
  if (!line) throw new Error(`no failure line in: ${lines.join('\n')}`)
  return { line, fields: JSON.parse(line.slice(line.indexOf('{'))) as Record<string, unknown> }
}

/** The line names no part of `root`. A log line is JSON, which doubles every backslash of a Windows path, so the root is
 *  looked for as JSON writes it, and by its own folder name, which has none (review L-4: a raw `C:\…` never matched). */
function expectNoPath(line: string, root: string): void {
  expect(line).not.toContain(JSON.stringify(root).slice(1, -1))
  expect(line).not.toContain(basename(root))
}

beforeEach(() => {
  releaseGuardedHandlers()
  handlers.clear()
  registerSpy.mockClear()
  registerUpdatesSpy.mockClear()
  initLogging(join(tempRoot('backend-start-logs'), 'logs')) // a fresh, empty in-memory buffer
})

describe('a back-end start that throws answers the gate with the failure state (#1024)', () => {
  // POSIX root ignores a folder's mode, so it cannot be refused a folder there (`denyNewFolders` would throw).
  it.skipIf(process.getuid?.() === 0)(
    'a drive that refuses new folders: the gate hears drive_not_writable and its code, the log line names no path',
    async () => {
      const root = tempRoot('backend-start-refused')
      const undo = denyNewFolders(root)
      let failure
      try {
        failure = runBackendStart(startOver(root), deps)
      } finally {
        undo()
      }
      const code = process.platform === 'win32' ? 'EPERM' : 'EACCES'
      expect(failure).toEqual({ cause: 'drive_not_writable', code })
      expect(await gateState()).toEqual({
        state: 'start_failed',
        mode: null,
        plaintextAllowed: false,
        encryptionRequired: true,
        startFailure: { cause: 'drive_not_writable', code },
        dataPlace: { place: 'drive' }
      })
      // Exactly the failure state's channels: none of the back end's, which was never built.
      expect([...handlers.keys()].sort()).toEqual(FAILURE_CHANNELS)
      const { line, fields } = failureLine(await copiedLines())
      expect(fields).toEqual({ error: 'Error', code, syscall: 'mkdir' })
      expectNoPath(line, root)
    }
  )

  // Runs on every OS and as any user (CI's POSIX root too): a file at the name refuses the folder for everyone.
  it('a file where a folder should be: the gate hears other with EEXIST, the log line names no path', async () => {
    const root = tempRoot('backend-start-file-at-name')
    writeFileSync(join(root, 'workspace'), 'not a folder')
    expect(runBackendStart(startOver(root), deps)).toEqual({ cause: 'other', code: 'EEXIST' })
    expect((await gateState()).startFailure).toEqual({ cause: 'other', code: 'EEXIST' })
    const { line, fields } = failureLine(await copiedLines())
    expect(fields).toEqual({ error: 'Error', code: 'EEXIST', syscall: 'mkdir' })
    expectNoPath(line, root)
  })

  // #1146: `initBackend` tells main's texts where the data lies before it touches a folder, so the card a start that
  // throws leaves behind says "this computer" and not "the drive" when the app's own folder there refused it.
  it('a start that found the data on the computer and then threw: the gate hears the place with the cause', async () => {
    try {
      runBackendStart(() => {
        setMainDataPlace('computer')
        throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC', syscall: 'mkdir' })
      }, deps)
      expect(await gateState()).toMatchObject({
        state: 'start_failed',
        startFailure: { cause: 'drive_full', code: 'ENOSPC' },
        dataPlace: { place: 'computer' }
      })
    } finally {
      setMainDataPlace('drive')
    }
  })

  it('a plaintext dev workspace whose database cannot be opened: the gate hears SQLite’s code, the log names no path', async () => {
    const root = tempRoot('backend-start-plaintext')
    const paths = resolvePaths({ envRoot: root, fallbackRoot: root })
    ensureWorkspaceDirs(paths)
    writeFileSync(paths.dbPath, Buffer.alloc(8192, 0x41)) // not a database; no workspace.json, so the start opens plaintext
    const start = (): void => {
      new WorkspaceController(vaultPathsFrom(paths), DEFAULT_POLICY, true).init()
    }
    expect(runBackendStart(start, { ...deps, isDev: true })).toEqual({ cause: 'other', code: 'SQLITE_26' })
    expect((await gateState()).startFailure).toEqual({ cause: 'other', code: 'SQLITE_26' })
    const { line, fields } = failureLine(await copiedLines())
    // SQLite's text is fixed and names no file: the whole of what is logged.
    expect(fields).toEqual({
      error: 'Error',
      message: 'file is not a database',
      code: 'ERR_SQLITE_ERROR',
      sqliteCode: 26,
      sqlite: 'file is not a database'
    })
    expectNoPath(line, root)
  })

  it('a throw after some channels were registered: only the failure state answers, the workspace channels are gone', async () => {
    const ctx = { trustedSenders: ANY_SENDER, workspace: workspaceStandIn({ unlocked: false }) } as unknown as AppContext
    const start = (): void => {
      registerWorkspaceIpc(ctx) // takes getWorkspaceState, unlock, create, lock, the password change, setUpDrive
      throw new TypeError('a fault in a later step')
    }
    expect(runBackendStart(start, deps)).toEqual({ cause: 'other', code: null })
    expect([...handlers.keys()].sort()).toEqual(FAILURE_CHANNELS)
    expect((await gateState()).state).toBe('start_failed')
    const lines = await copiedLines()
    // A fault keeps its message (#956: only a file error's message names paths).
    expect(failureLine(lines).fields).toMatchObject({ error: 'TypeError', message: 'a fault in a later step' })
    // How many the start had registered: support reads a late throw (a back end half started behind the card) from it.
    expect(lines.some((l) => l.endsWith('Backend start: removed the channels the partial start had registered {"released":6}'))).toBe(true)
  })

  // #1024 final round: the release takes back only what the partial start registered. A channel registered before the
  // start began (the update plan's hand-off channel may be one) keeps answering after a late throw.
  it('a channel registered before the start keeps answering after a late throw', async () => {
    guardedHandle('updates:handOff', () => 'still here', { trustedSenders: ANY_SENDER })
    const ctx = { trustedSenders: ANY_SENDER, workspace: workspaceStandIn({ unlocked: false }) } as unknown as AppContext
    const start = (): void => {
      registerWorkspaceIpc(ctx)
      throw new TypeError('a fault in a later step')
    }
    runBackendStart(start, deps)
    expect((await invoke(handlers, 'updates:handOff')).result).toBe('still here')
    expect([...handlers.keys()].sort()).toEqual([...FAILURE_CHANNELS, 'updates:handOff'].sort())
  })

  it('a failure state that cannot be registered: the runner still returns and says so in the log', async () => {
    const start = (): void => {
      throw new TypeError('a fault')
    }
    const noSenders = { ...deps, trustedSenders: undefined as unknown as typeof ANY_SENDER }
    expect(runBackendStart(start, noSenders)).toEqual({ cause: 'other', code: null })
    expect(handlers.has(IPC.getWorkspaceState)).toBe(false)
    expect(readLogTail().some((l) => l.includes('[ERROR] Backend start: the failure state could not be registered'))).toBe(
      true
    )
  })

  // #1024 review L-1: reading what was thrown cannot throw out of the runner. `String()` of an object with no prototype
  // throws (in the log line), and so does a getter on `code` (in the log line and in the cause); either used to escape
  // the runner's catch, so the start ended with no failure state (and no window: the `whenReady` callback rejected).
  it.each<[string, () => unknown]>([
    ['an object with no prototype', () => Object.create(null)],
    [
      'an error whose code getter throws',
      () =>
        Object.defineProperty(new Error('x'), 'code', {
          get() {
            throw new Error('no code for you')
          }
        })
    ]
  ])('a thrown %s: the failure state still answers, with a fixed log line', async (_label, thrown) => {
    const start = (): void => {
      throw thrown()
    }
    expect(runBackendStart(start, deps)).toEqual({ cause: 'other', code: null })
    expect((await gateState()).startFailure).toEqual({ cause: 'other', code: null })
    expect(failureLine(await copiedLines()).fields).toEqual({ error: 'unreadable' })
  })

  // #1024 review L-4: the update plan's channels (W-82, P6) will find the drive's `updates/` folder through the failure
  // context's `paths`; the runner must hand over the layout the start resolved before it threw.
  it('hands the failure state the drive layout the start resolved', () => {
    const root = tempRoot('backend-start-layout')
    const layout = resolvePaths({ envRoot: root, fallbackRoot: root })
    const start = (): void => {
      throw new TypeError('a fault after the layout was resolved')
    }
    runBackendStart(start, { ...deps, isDev: true, paths: () => layout })
    expect(registerSpy).toHaveBeenCalledTimes(1)
    // App-update W-82: also the app version and the update service's getter, which the update channels' narrow context
    // and their service are made from.
    expect(registerSpy).toHaveBeenCalledWith(
      expect.objectContaining({ paths: layout, isDev: true, failure: { cause: 'other', code: null }, appVersion: '0.1.66', updates: deps.updates })
    )
  })
})

// App-update W-82 (F-14, frozen; T6.3): the five update channels answer in the failure state too, on the process's one
// update service: the one `initBackend` built when the start threw after it (the channels the partial start registered
// are removed with the rest, then registered again), or built there, start step included, when the throw came before
// it (record §3.5 "The service and its start"). The update part is registered last, in a `try` of its own, so nothing
// in it can take the gate's card with it. The three throw points of the T6.3 sheet's answer 9: before the service,
// after its channels were registered, and inside the update part itself. The service is the real one, on a scratch
// prepared drive, with the golden update file and its public key set.
const GOLDEN_KEYS = keySet((JSON.parse(readFileSync(join(UPDATES_FIXTURES, 'golden-keys.json'), 'utf8')) as { keys: string[] }).keys)
const GOLDEN_VERSION = (
  JSON.parse(readFileSync(join(UPDATES_FIXTURES, 'import', 'f5-staged.json'), 'utf8')) as { staged: Array<{ file: string; version: string }> }
).staged.find((s) => s.file === 'golden.hrupdate')!.version
/** The case table's win32 host (cases.json `schema.host`): the system, the versions and the clock of these rows. */
const WIN32 = hostOf({ id: 'the failure state\u{2019}s update channels', host: 'win32' })

/** The update service as index.ts builds it, with the win32 host and its clock and a dialog that answers `file`; `build`
 *  counts the builds, and `updates` is the one-service getter the runner is handed (backend-start.ts). Step (1) is the
 *  real one on node:fs (T7.1); the hand-off's questions answer `aborted` as production's stand-ins do until part B, and
 *  this app is no drive app (the hand-off's own rows are updates-handoff.test.ts's). */
function realUpdates(file: string | null) {
  const build = vi.fn((layout: ResolvedPaths | null) => {
    const computer = () => ({ os: WIN32.os, boot: 1_700_000_000 })
    const step1 = createStep1({
      platform: WIN32.os,
      computer,
      pids: { own: process.pid, parent: process.ppid },
      driveApp: () => false,
      signal: () => 'live',
      delay: async () => undefined,
      sync: NODE_APPLYING_SYNC_IO,
      io: NODE_APPLYING_IO
    })
    return createUpdateService({
      paths: layout,
      keys: GOLDEN_KEYS,
      runningVersion: semver(WIN32.runningVersion),
      host: { platform: WIN32.os, osVersion: () => WIN32.osVersion, glibc: () => WIN32.glibc, uiLanguage: () => WIN32.uiLanguage },
      clock: { now: () => Date.parse(WIN32.now), monotonic: () => performance.now() },
      reads: { policy: readUpdatePolicy, driveRelease: readDriveRelease, rootApps, kitSupport: readKitSupport, buildDate: () => null },
      chooseFile: async () => file,
      appendLog: appendUpdateLogLine,
      fs: { bundle: NODE_BUNDLE_FS, staging: NODE_STAGING_FS, start: NODE_START_FS },
      startHook: step1,
      handoff: {
        step1,
        olderThanDrive: () => null,
        driveApp: () => false,
        syncedFolder: async () => false,
        computer
      }
    })
  })
  return { build, updates: oneUpdateService(build, vi.fn<HandoffQuit>(), QUESTIONS) }
}

/** A prepared drive as the win32 host has it (its drive-release record and its root app). */
function updatableLayout(root: string): ResolvedPaths {
  const layout = preparedLayout(root)
  writeFileSync(join(root, 'config', 'drive-release.json'), JSON.stringify({ format: 1, app_version: WIN32.driveAppVersion }))
  for (const name of WIN32.rootApps ?? []) writeFileSync(join(root, name), '')
  return layout
}

/** The golden update file, copied off the drive. */
function goldenCopy(): string {
  const path = join(tempRoot('backend-start-update-file'), 'golden.hrupdate')
  writeFileSync(path, readFileSync(join(UPDATES_FIXTURES, 'golden.hrupdate')))
  return path
}

const updateLogEvents = (root: string): string[] =>
  readFileSync(join(root, 'updates', 'update.log'), 'latin1')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split(' ')[2]!)

/** The update part's own failure line, by its fixed reason, and its fields. */
function updatePartLines(lines: string[]): Array<{ line: string; fields: Record<string, unknown> }> {
  return lines
    .filter((l) => l.includes('[ERROR] Backend start: the update channels could not be registered'))
    .map((line) => ({ line, fields: JSON.parse(line.slice(line.indexOf('{'))) as Record<string, unknown> }))
}

describe('a back-end start that throws still answers the update channels, on the one update service (W-82, F-14)', () => {
  it('a throw before the service: the failure state builds it once, on its layout, and an import stages the golden file', async () => {
    const root = tempRoot('backend-start-updates-before')
    const layout = updatableLayout(root)
    writeFileSync(join(root, 'workspace'), 'not a folder')
    const { build, updates } = realUpdates(goldenCopy())
    expect(runBackendStart(startOver(root), { ...deps, paths: () => layout, updates })).toEqual({ cause: 'other', code: 'EEXIST' })
    // T7.1 rulings Q1: `pr7b` holds the hand-off and the notice channel; T7.9 part A registers both, F-14's final seven.
    expect(F14.pr7b.map((entry) => entry.channel)).toEqual(['updates:handoff', 'updates:notice'])
    expect(F14_CHANNELS).toHaveLength(7)
    expect([...handlers.keys()].sort()).toEqual(FAILURE_CHANNELS)
    expect(build).toHaveBeenCalledTimes(1)
    expect(build.mock.calls[0]![0]).toBe(layout)
    expect((await invoke(handlers, IPC.updatesImportFile)).result).toMatchObject({ kind: 'staged', update: { version: GOLDEN_VERSION } })
    expect(existsSync(join(root, 'updates', 'staging', GOLDEN_VERSION, 'staged.json'))).toBe(true)
    expect(updateLogEvents(root)).toEqual(['start-failed', 'import-staged'])
    expect(build).toHaveBeenCalledTimes(1)
  })

  it('a throw after the channels were registered: removed with the partial start, registered again on the service built once', async () => {
    const root = tempRoot('backend-start-updates-after')
    const layout = updatableLayout(root)
    ensureWorkspaceDirs(layout)
    writeFileSync(layout.dbPath, Buffer.alloc(8192, 0x41)) // not a database; no workspace.json, so the start opens plaintext
    const { build, updates } = realUpdates(null)
    const start = (): void => {
      // initBackend's order: the service and its channels right after the Update keys line, the workspace's start later.
      registerUpdatesIpc({ trustedSenders: ANY_SENDER, paths: layout, isDev: true, appVersion: '0.1.66' }, updates(layout))
      new WorkspaceController(vaultPathsFrom(layout), DEFAULT_POLICY, true).init()
    }
    expect(runBackendStart(start, { ...deps, isDev: true, paths: () => layout, updates })).toEqual({ cause: 'other', code: 'SQLITE_26' })
    expect([...handlers.keys()].sort()).toEqual(FAILURE_CHANNELS)
    expect(build).toHaveBeenCalledTimes(1)
    const lines = await copiedLines()
    // The update part's seven channels (T7.1 adds `updates:handoff`; T7.9 part A `updates:notice`, a recorded changed
    // assertion: 6 → 7).
    expect(lines.some((l) => l.endsWith('Backend start: removed the channels the partial start had registered {"released":7}'))).toBe(true)
    // Electron's second-handler refusal never met: nothing failed to register.
    expect(lines.filter((l) => l.includes('could not be registered'))).toEqual([])
    expect((await invoke(handlers, IPC.updatesStatus)).result).toMatchObject({
      runningVersion: WIN32.runningVersion,
      available: true,
      drive: { kind: 'prepared', staged: null, sweeping: false },
      handoff: null
    })
    // The hand-off channel answers in the failure state, from the same service: nothing to continue on this drive.
    expect((await invoke(handlers, IPC.updatesHandoff, { action: 'continue' })).result).toEqual({ kind: 'none' })
  })

  // App-update CF-59 (T6.10b; rulings Q2): `initBackend` sets the service's audit sink as its last statement, so a start
  // that throws after the service exists never set it (that placement is backend-start-wiring.test.ts's pin); this row
  // holds the runner's half: the failure state answers with that one service, and nothing in the runner sets a hook on
  // it (none, nor `null`), so an import from the failure card calls no recorder of a back end whose channels were
  // released. A spy service: the row is about the hook, not the import.
  it('a throw after the update service exists: the failure state answers with that service, and sets no audit hook on it (CF-59)', async () => {
    const layout = resolvePaths({ envRoot: tempRoot('backend-start-updates-hook'), fallbackRoot: tempRoot('backend-start-updates-hook-fallback') })
    const answered = {
      runningVersion: '0.1.66-cf59',
      available: false,
      import: { state: 'idle' },
      buildDate: null,
      drive: { kind: 'none' },
      handoff: null
    } as const
    const setAuditHook = vi.fn<UpdateService['setAuditHook']>()
    const setHandoffQuit = vi.fn<UpdateService['setHandoffQuit']>()
    const setHandoffQuestions = vi.fn<UpdateService['setHandoffQuestions']>()
    const service: UpdateService = { ...STAND_IN_SERVICE, status: async () => answered, setAuditHook, setHandoffQuit, setHandoffQuestions }
    const build = vi.fn((_layout: ResolvedPaths | null) => service)
    const quit = vi.fn<HandoffQuit>()
    const updates = oneUpdateService(build, quit, QUESTIONS)
    const start = (): void => {
      // initBackend's order: the service and its channels right after the Update keys line; a later step throws.
      registerUpdatesIpc({ trustedSenders: ANY_SENDER, paths: layout, isDev: false, appVersion: '0.1.66' }, updates(layout))
      throw new TypeError('a fault after the update service')
    }
    expect(runBackendStart(start, { ...deps, paths: () => layout, updates })).toEqual({ cause: 'other', code: null })
    expect(build).toHaveBeenCalledTimes(1)
    // The start's registration, then the failure state's, on the same service.
    expect(registerUpdatesSpy).toHaveBeenCalledTimes(2)
    expect(registerUpdatesSpy.mock.calls[1]![1]).toBe(service)
    expect((await invoke(handlers, IPC.updatesStatus)).result).toEqual(answered)
    expect(setAuditHook).not.toHaveBeenCalled()
    // T7.1 part A2 (rulings Q2): the hand-off's quit, unlike the audit sink, was set when the service was built.
    expect(setHandoffQuit.mock.calls).toEqual([[quit]])
    // Part B: so were #935's question, #888's save and the confirm re-test, once.
    expect(setHandoffQuestions.mock.calls).toEqual([[QUESTIONS]])
  })

  // T7.1 part A2 (record §5.4 "The hand-off channel"; rulings Q2): a start that throws before the update service exists
  // leaves the failure state to build it, and that service holds the hand-off's quit too, so the failure card's "Continue
  // the update" can quit; still no audit sink on it (CF-59). A spy service: the row is about what is set on it.
  // Part B (rulings Q2): its questions too (the failure card's "Restart and update" asks them).
  it('a throw before the update service: the service the failure state builds holds the hand-off\u{2019}s quit and its questions, and no audit hook', () => {
    const layout = resolvePaths({ envRoot: tempRoot('backend-start-updates-quit'), fallbackRoot: tempRoot('backend-start-updates-quit-fallback') })
    const setAuditHook = vi.fn<UpdateService['setAuditHook']>()
    const setHandoffQuit = vi.fn<UpdateService['setHandoffQuit']>()
    const setHandoffQuestions = vi.fn<UpdateService['setHandoffQuestions']>()
    const service: UpdateService = { ...STAND_IN_SERVICE, setAuditHook, setHandoffQuit, setHandoffQuestions }
    const build = vi.fn((_layout: ResolvedPaths | null) => service)
    const quit = vi.fn<HandoffQuit>()
    const start = (): void => {
      throw new TypeError('a fault before the update service')
    }
    expect(runBackendStart(start, { ...deps, paths: () => layout, updates: oneUpdateService(build, quit, QUESTIONS) })).toEqual({ cause: 'other', code: null })
    expect(build).toHaveBeenCalledTimes(1)
    expect(registerUpdatesSpy.mock.calls.map(([, registered]) => registered === service)).toEqual([true])
    expect(setHandoffQuit.mock.calls).toEqual([[quit]])
    expect(setHandoffQuestions.mock.calls).toEqual([[QUESTIONS]])
    expect(quit).not.toHaveBeenCalled()
    expect(setAuditHook).not.toHaveBeenCalled()
  })

  it('an update service that cannot be built: the card keeps its state and Copy details, no update channel, one fixed line', async () => {
    const root = tempRoot('backend-start-updates-throw')
    const updates = vi.fn((): UpdateService => {
      throw Object.assign(new Error(`EIO: i/o error, scandir '${root}'`), { code: 'EIO', syscall: 'scandir', path: root })
    })
    const start = (): void => {
      throw new TypeError('a fault')
    }
    expect(runBackendStart(start, { ...deps, updates })).toEqual({ cause: 'other', code: null })
    expect(updates).toHaveBeenCalledTimes(1)
    expect([...handlers.keys()].sort()).toEqual([...GATE_CHANNELS].sort())
    expect((await gateState()).state).toBe('start_failed')
    const lines = await copiedLines()
    const failed = updatePartLines(lines)
    expect(failed.map((f) => f.fields)).toEqual([{ error: 'Error', code: 'EIO', syscall: 'scandir' }])
    expectNoPath(failed[0]!.line, root)
    expect(lines.filter((l) => l.includes('the failure state could not be registered'))).toEqual([])
  })

  // P7's carried fact CF-58: a channel registered before the start survives the release, so the failure state's second
  // registration of it meets Electron's second-handler refusal. The update part then leaves none of its own channels.
  it('a second-handler refusal inside the update part: the card stays, and the update part leaves none of its channels', async () => {
    guardedHandle(IPC.updatesDiscardStaged, () => 'registered before the start', { trustedSenders: ANY_SENDER })
    const start = (): void => {
      throw new TypeError('a fault')
    }
    expect(runBackendStart(start, deps)).toEqual({ cause: 'other', code: null })
    expect([...handlers.keys()].sort()).toEqual([...GATE_CHANNELS, IPC.updatesDiscardStaged].sort())
    expect((await gateState()).state).toBe('start_failed')
    const lines = await copiedLines()
    expect(updatePartLines(lines).map((f) => f.fields)).toEqual([
      { error: 'Error', message: `Attempted to register a second handler for '${IPC.updatesDiscardStaged}'`, code: null, sqliteCode: null, sqlite: null }
    ])
    expect(lines.filter((l) => l.includes('the failure state could not be registered'))).toEqual([])
  })

  // T6.3 review m-6 (fix round 1, F4): the update part takes back what it registered before it writes its line, so the
  // all-or-none holds even when the line itself throws (not reachable with today's logger; the order is the guarantee).
  it('a throw part-way and a line that throws too: the update part still leaves none of its channels', async () => {
    guardedHandle(IPC.updatesDiscardStaged, () => 'registered before the start', { trustedSenders: ANY_SENDER })
    const writeLine = log.error
    const spy = vi.spyOn(log, 'error').mockImplementation((message, meta) => {
      if (message.startsWith('Backend start: the update channels')) throw new Error('the line could not be written')
      writeLine(message, meta)
    })
    try {
      const start = (): void => {
        throw new TypeError('a fault')
      }
      expect(runBackendStart(start, deps)).toEqual({ cause: 'other', code: null })
    } finally {
      spy.mockRestore()
    }
    expect([...handlers.keys()].sort()).toEqual([...GATE_CHANNELS, IPC.updatesDiscardStaged].sort())
    expect((await gateState()).state).toBe('start_failed')
  })

  // T6.3 review m-1 (fix round 1, F3): the failure state hands the update channels a narrow context of its own fields,
  // the senders and the layout the very objects it holds, and nothing else (no failure, no getter), on the one service.
  it('the failure state hands the update channels the narrow context of its own four fields, the layout by identity', () => {
    const root = tempRoot('backend-start-updates-narrow')
    const layout = resolvePaths({ envRoot: root, fallbackRoot: root })
    const senders: TrustedSenders = { isTrusted: () => true } // a set of its own, held by identity
    const start = (): void => {
      throw new TypeError('a fault after the layout was resolved')
    }
    runBackendStart(start, { ...deps, trustedSenders: senders, isDev: true, appVersion: '0.1.67', paths: () => layout })
    expect(registerUpdatesSpy).toHaveBeenCalledTimes(1)
    const [narrow, service] = registerUpdatesSpy.mock.calls[0]! as [Record<string, unknown>, unknown]
    expect(narrow).toStrictEqual({ trustedSenders: senders, paths: layout, isDev: true, appVersion: '0.1.67' })
    expect(narrow.trustedSenders).toBe(senders)
    expect(narrow.paths).toBe(layout)
    expect(service).toBe(STAND_IN_SERVICE)
  })
})

// T6.3 review m-6 (fix round 1, F4): the two rules of the one-service getter (backend-start.ts's oneUpdateService), which
// index.ts's updateServiceFor is. Both starts name the same layout in production, so neither rule is met there today:
// these rows hold them for the day a caller names another.
// T7.1 part A2 (rulings Q2): the getter sets the hand-off's quit on the service it builds, once, right after the build.
// Part B: and the hand-off's questions, the same way.
describe('oneUpdateService: one update service per process (W-82)', () => {
  /** A build that makes a new service at every call, so a second build shows as a second object; `quitSets` records
   *  each `setHandoffQuit` call with the service it was made on, `questionSets` each `setHandoffQuestions` call. */
  function freshBuild() {
    const quitSets: Array<[UpdateService, HandoffQuit | null]> = []
    const questionSets: Array<[UpdateService, HandoffQuestions | null]> = []
    const build = vi.fn((_layout: ResolvedPaths | null): UpdateService => {
      const service: UpdateService = {
        ...STAND_IN_SERVICE,
        setHandoffQuit: (quit) => void quitSets.push([service, quit]),
        setHandoffQuestions: (questions) => void questionSets.push([service, questions])
      }
      return service
    })
    return { build, quitSets, questionSets }
  }

  it.each<[string, () => Array<ResolvedPaths | null>]>([
    ['no layout first', () => [null, null, preparedLayout(tempRoot('one-service-a')), null]],
    ['a layout first', () => [preparedLayout(tempRoot('one-service-b')), null, preparedLayout(tempRoot('one-service-c'))]]
  ])('%s: every later call answers the service the first call built, whatever layout it names', (_label, layouts) => {
    const named = layouts()
    const { build, quitSets, questionSets } = freshBuild()
    const quit = vi.fn<HandoffQuit>()
    const updates = oneUpdateService(build, quit, QUESTIONS)
    const services = named.map((layout) => updates(layout))
    expect(services.every((service) => service === services[0])).toBe(true)
    expect(build).toHaveBeenCalledTimes(1)
    expect(build.mock.calls[0]![0]).toBe(named[0])
    expect(quitSets).toEqual([[services[0], quit]])
    expect(questionSets).toEqual([[services[0], QUESTIONS]])
    expect(quit).not.toHaveBeenCalled()
  })

  it('a build that throws builds nothing: the next call tries again, and the service it builds is kept', () => {
    const layout = preparedLayout(tempRoot('one-service-throw'))
    const { build, quitSets, questionSets } = freshBuild()
    build.mockImplementationOnce(() => {
      throw Object.assign(new Error('EIO: i/o error, scandir'), { code: 'EIO' })
    })
    const quit = vi.fn<HandoffQuit>()
    const updates = oneUpdateService(build, quit, QUESTIONS)
    expect(() => updates(layout)).toThrow('EIO')
    expect(quitSets).toEqual([])
    expect(questionSets).toEqual([])
    const service = updates(layout)
    expect(updates(null)).toBe(service)
    expect(build).toHaveBeenCalledTimes(2)
    expect(build.mock.calls.map(([named]) => named === layout)).toEqual([true, true])
    expect(quitSets).toEqual([[service, quit]])
    expect(questionSets).toEqual([[service, QUESTIONS]])
  })
})

// App-update W-14 (F-11; decision row 3): a start that throws on a prepared drive appends its failed-start line to
// `<drive>/updates/update.log`, the one trace of it that outlives the quit before an unlock. The line is the golden's
// (tests/fixtures/readers/f11-update-log/vectors.json, written by hand; the token rules are tests/unit/update-log.test.ts).
// Best-effort: the drive may be what failed, and nothing about the line may stop the runner from serving the gate.
interface F11Golden {
  emit: { start_failed: { base: { now: string }; vectors: Array<{ name: string; line: string }> } }
}
const F11 = JSON.parse(
  readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'f11-update-log', 'vectors.json'), 'utf8')
) as F11Golden
/** The golden's failed-start line, with this machine's OS token (the golden's are written on win32). */
const failedStartLine = (name: string): string =>
  F11.emit.start_failed.vectors.find((v) => v.name === name)!.line.replace(/^r1-app win32 /, `r1-app ${process.platform} `)

/** A prepared drive at `root` (config/drive.json = {}), resolved as the start resolves it. */
function preparedLayout(root: string): ReturnType<typeof resolvePaths> {
  mkdirSync(join(root, 'config'), { recursive: true })
  writeFileSync(join(root, 'config', 'drive.json'), '{}')
  return resolvePaths({ envRoot: root, fallbackRoot: root })
}
const updateLog = (root: string): string => join(root, 'updates', 'update.log')

/** Run with the golden's clock, so the line's time is the golden's. */
function atGoldenTime<T>(run: () => T): T {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(F11.emit.start_failed.base.now))
  try {
    return run()
  } finally {
    vi.useRealTimers()
  }
}

describe('a back-end start that throws on a prepared drive leaves its failed-start line in update.log (W-14, F-11)', () => {
  it('a file where a folder should be: the line with the cause, the code and the system call (golden f01)', () => {
    const root = tempRoot('backend-start-update-log')
    const layout = preparedLayout(root)
    writeFileSync(join(root, 'workspace'), 'not a folder')
    const failure = atGoldenTime(() => runBackendStart(startOver(root), { ...deps, paths: () => layout }))
    expect(failure).toEqual({ cause: 'other', code: 'EEXIST' })
    expect(readFileSync(updateLog(root))).toEqual(Buffer.from(`\n${failedStartLine('f01')}\n`, 'utf8'))
  })

  it('a drive root whose path holds non-ASCII text: the line is the same, and holds no byte of the path', () => {
    const root = join(tempRoot('backend-start-non-ascii'), 'Ärger 日本', 'HilbertRaum')
    mkdirSync(root, { recursive: true })
    const layout = preparedLayout(root)
    writeFileSync(join(root, 'workspace'), 'not a folder')
    atGoldenTime(() => runBackendStart(startOver(root), { ...deps, paths: () => layout }))
    const bytes = readFileSync(updateLog(root))
    expect(bytes).toEqual(Buffer.from(`\n${failedStartLine('f01')}\n`, 'utf8'))
    expect(bytes.every((b) => b < 0x80)).toBe(true)
  })

  // T3.2 review 1, m-6: libuv's code for a Windows error it does not map (seen on failing USB media). The gate shows
  // no such code (start-failure.ts's rule, unchanged); the line keeps it, as the literal it is.
  it('a start that throws libuv’s UNKNOWN: the gate shows no code, the line carries err=UNKNOWN (golden f15)', async () => {
    const root = tempRoot('backend-start-update-log-unknown')
    const layout = preparedLayout(root)
    const start = (): void => {
      const path = join(root, 'workspace')
      throw Object.assign(new Error(`UNKNOWN: unknown error, read '${path}'`), { code: 'UNKNOWN', errno: -4094, syscall: 'read', path })
    }
    const failure = atGoldenTime(() => runBackendStart(start, { ...deps, paths: () => layout }))
    expect(failure).toEqual({ cause: 'other', code: null })
    expect((await gateState()).startFailure).toEqual({ cause: 'other', code: null })
    expect(readFileSync(updateLog(root))).toEqual(Buffer.from(`\n${failedStartLine('f15')}\n`, 'utf8'))
  })

  // POSIX root ignores a folder's mode, so it cannot be refused a folder there (`denyNewFolders` would throw).
  it.skipIf(process.getuid?.() === 0)(
    'a prepared drive that refuses new folders: no line, the skip in app.log, and the gate still answers',
    async () => {
      const root = tempRoot('backend-start-update-log-refused')
      const layout = preparedLayout(root)
      const undo = denyNewFolders(root)
      let failure
      try {
        failure = runBackendStart(startOver(root), { ...deps, paths: () => layout })
      } finally {
        undo()
      }
      expect(failure).toEqual({ cause: 'drive_not_writable', code: process.platform === 'win32' ? 'EPERM' : 'EACCES' })
      expect(existsSync(join(root, 'updates'))).toBe(false)
      expect((await gateState()).state).toBe('start_failed')
      const skip = (await copiedLines()).find((l) => l.includes('Update log: line skipped'))
      expect(skip).toBeDefined()
      expect(JSON.parse(skip!.slice(skip!.indexOf('{')))).toMatchObject({ event: 'start-failed', reason: 'write-failed', syscall: 'mkdir' })
      expectNoPath(skip!, root)
    }
  )

  it('a root that is no prepared drive gets no update.log', () => {
    const root = tempRoot('backend-start-not-prepared')
    const layout = resolvePaths({ envRoot: root, fallbackRoot: root })
    writeFileSync(join(root, 'workspace'), 'not a folder')
    expect(runBackendStart(startOver(root), { ...deps, paths: () => layout })).toEqual({ cause: 'other', code: 'EEXIST' })
    expect(existsSync(join(root, 'updates'))).toBe(false)
  })

  // Review L-1 with the new line: nothing in the catch may throw out of it, the layout getter included.
  it('a layout getter that throws: the runner still returns the failure', () => {
    const start = (): void => {
      throw new TypeError('a fault')
    }
    const throwingPaths = (): never => {
      throw new Error('no layout')
    }
    expect(runBackendStart(start, { ...deps, paths: throwingPaths })).toEqual({ cause: 'other', code: null })
  })
})

// ---- T7.9 part B (docs/app-updates.md §5.7 "Older than the drive", "The third start mode", "The channels in that mode";
// rulings Q3-Q5; the golden offers/older-than-drive.json `atAStart`). index.ts's initBackend asks the deps module for the
// start's answer right after the drive is resolved (its place: backend-start-wiring.test.ts) and on a "yes" returns the
// mode; the runner then registers the third mode's channels, on the one update service built from the same deps module
// (whose step (0) takes the same one answer). These rows run the runner over a start that makes initBackend's calls up
// to and after that answer, on a scratch prepared drive, with the deps module's real service (Electron's parts stand-ins:
// a dialog that fails the row when it opens). What the service answers later in a run is updates-handoff.test.ts's.

const OTD = JSON.parse(readFileSync(join(UPDATES_FIXTURES, 'offers', 'older-than-drive.json'), 'utf8')) as {
  atAStart: { cases: Array<{ id: string; drive?: { base: string; set?: Record<string, Record<string, string>> }; host?: { prepared?: boolean }; expect: Record<string, unknown> & { calls?: Array<{ channel: string; arg?: unknown; expect: Record<string, unknown> }> } }> }
}
const OTD_ARTIFACT: Record<string, string> = { win32: 'HilbertRaum-<v>-portable.exe', darwin: 'HilbertRaum-<v>-mac-arm64.app.zip', linux: 'HilbertRaum-<v>.AppImage' }
const artifactOf = (version: string): string => (OTD_ARTIFACT[process.platform] ?? OTD_ARTIFACT.linux!).replace('<v>', version)
const OTD_CHANNEL_OF: Record<string, string> = {
  'updates:status': IPC.updatesStatus,
  'updates:importFile': IPC.updatesImportFile,
  'updates:discardStaged': IPC.updatesDiscardStaged,
  'updates:handoff': IPC.updatesHandoff,
  'updates:cancel': IPC.updatesCancel,
  'updates:supportDetails': IPC.updatesSupportDetails,
  'updates:notice': IPC.updatesNotice
}

/** The golden's drive in this file's words: handoff/bases.json's `kit` (the three apps at 1.0.0, the start files, the
 *  log with one line), a staged folder at 1.1.0 (its files only: no sweep may run in this mode, so a stand-in shows a
 *  removal as well as a real one), then the case's `set` ({artifact:<v>} this system's name). */
function otdDrive(label: string, set: Record<string, Record<string, string>> = {}, prepared = true): string {
  const root = tempRoot(label)
  const entries: Record<string, Record<string, string>> = {
    ...(prepared ? { 'config/drive.json': { text: '{}' } } : {}),
    'HilbertRaum-1.0.0-portable.exe': { file: 'app-win32-1.0.0' },
    'HilbertRaum-1.0.0-mac-arm64.app.zip': { file: 'app-darwin-1.0.0' },
    'HilbertRaum-1.0.0.AppImage': { file: 'app-linux-1.0.0' },
    'Start HilbertRaum.cmd': { file: 'start-cmd' },
    'start-hilbertraum.sh': { file: 'start-sh' },
    'updates/update.log': { text: `\nr1-app ${process.platform} unlock result=wrong_password t=2026-12-01T09:59:00Z\n` },
    'updates/staging/1.1.0/staged.json': { text: '{"format":1,"version":"1.1.0","files":[]}' },
    ...Object.fromEntries(Object.entries(set).map(([k, v]) => [k.replace(/\{artifact:([^}]+)\}/, (_m, v2: string) => artifactOf(v2)), v]))
  }
  for (const [rel, spec] of Object.entries(entries)) {
    const path = join(root, ...rel.split('/'))
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, spec.text ?? `file ${spec.file}\n`, 'latin1')
  }
  return root
}

/** Every entry under `root`: a folder as `dir`, a file by its bytes' hash. */
function driveTree(root: string, rel = '', out = new Map<string, string>()): Map<string, string> {
  for (const name of readdirSync(join(root, rel)).sort()) {
    const at = rel === '' ? name : `${rel}/${name}`
    const path = join(root, ...at.split('/'))
    if (lstatSync(path).isDirectory()) {
      out.set(at, 'dir')
      driveTree(root, at, out)
    } else out.set(at, createHash('sha256').update(readFileSync(path)).digest('hex'))
  }
  return out
}

/** Electron's parts as index.ts hands them to the deps module: version 1.0.0 on this system, and a dialog that fails
 *  the row when it opens (the golden's `fileDialog: false`). */
function otdEnv(): { env: UpdateServiceEnv; dialogs: number[] } {
  const dialogs: number[] = []
  const env: UpdateServiceEnv = {
    // T8.3 (a recorded setup change): `app` also answers `isPackaged` and `getAppPath`, the post-update hook's. _Was:_
    // `{ getVersion }` alone. A dev build's: the hook never runs here (no start confirms).
    app: { getVersion: () => '1.0.0', isPackaged: false, getAppPath: () => process.cwd() },
    dialog: {
      showOpenDialog: async () => {
        dialogs.push(1)
        return { canceled: true, filePaths: [] }
      },
      showMessageBox: async () => ({ response: 0, checkboxChecked: false })
    },
    BrowserWindow: Object.assign(function Window() {}, { fromWebContents: () => null }) as unknown as UpdateServiceEnv['BrowserWindow'],
    process: { platform: process.platform, getSystemVersion: () => '10.0.26300' }
  }
  return { env, dialogs }
}

/** initBackend's steps around the answer, in its order (index.ts): the layout resolved and kept for the runner, the
 *  start's answer, and on a "yes" the mode at once; else the workspace folders, the log file and the gate's channels
 *  on a workspace that waits for its password. */
function otdStart(root: string, env: UpdateServiceEnv) {
  const kept: { layout: ResolvedPaths | null } = { layout: null }
  const updates = oneUpdateService((layout) => createUpdateService(updateServiceDepsFor(env)(layout)), vi.fn<HandoffQuit>(), QUESTIONS)
  const ctx = {
    trustedSenders: ANY_SENDER,
    workspace: { ...workspaceStandIn({ unlocked: false }), getState: () => ({ state: 'locked', mode: 'encrypted', plaintextAllowed: false, encryptionRequired: true }) }
  } as unknown as AppContext
  const start = () => {
    const paths = resolvePaths({ envRoot: root, fallbackRoot: root })
    kept.layout = paths
    const older = olderThanDriveAtStart(env, paths)
    if (older !== null) return { olderThanDrive: older }
    ensureWorkspaceDirs(paths)
    initLogging(paths.logsPath)
    registerWorkspaceIpc(ctx, { olderThanDrive: updates(paths) })
  }
  return { start, updates, runnerDeps: { ...deps, paths: () => kept.layout, updates } }
}

describe('older than the drive at the start: the third start mode (older-than-drive.json `atAStart`, T7.9 part B)', () => {
  const cases = Object.fromEntries(OTD.atAStart.cases.map((c) => [c.id, c]))

  it('every case is run here, by id', () => {
    expect(Object.keys(cases).sort()).toEqual(['otd-start', 'otd-start-not-a-prepared-drive', 'otd-start-same-version'])
  })

  it('otd-start: the state in place of the unlock screen, the failure state\u{2019}s channels and no other, every call as the golden says, nothing written', async () => {
    const c = cases['otd-start']!
    const root = otdDrive('otd-start', c.drive!.set)
    const before = driveTree(root)
    const { env, dialogs } = otdEnv()
    const { start, runnerDeps } = otdStart(root, env)
    const answer = runBackendStart(start, runnerDeps)
    // The runner's answer: the mode, never null, so index.ts's tripwire statement (`if (startFailure && …)`) installs the
    // offline tripwire and `backendStarted` stays false: no confirmation at window up, and no signal that one comes.
    expect(answer).toEqual({ olderThanDrive: { version: '1.2.0' } })
    // Fix round 1 (B-3): the state carries this app's version (the runner's `appVersion`, `app.getVersion()` in index.ts),
    // so the notice's text, help and support copy stand at the first render. _Was:_ no `appVersion`.
    expect(await gateState()).toEqual({
      state: 'locked',
      mode: null,
      plaintextAllowed: false,
      encryptionRequired: true,
      appVersion: '0.1.66',
      olderThanDrive: { version: '1.2.0' }
    })
    // The failure state's channels and no other: no unlock, no create (the golden's notRegistered).
    expect([...handlers.keys()].sort()).toEqual(FAILURE_CHANNELS)
    expect(handlers.has(IPC.unlockWorkspace)).toBe(false)
    expect(handlers.has(IPC.createWorkspace)).toBe(false)
    expect(registerSpy).not.toHaveBeenCalled()
    for (const [i, call] of c.expect.calls!.entries()) {
      const label = `otd-start call ${i + 1} (${call.channel})`
      const got = (await invoke(handlers, OTD_CHANNEL_OF[call.channel]!, ...(call.arg === undefined ? [] : [call.arg]))).result as Record<string, unknown>
      const e = call.expect
      if (e.answer !== undefined) expect(got.kind, label).toBe(e.answer)
      if (e.code !== undefined) expect((got.refusal as { code: string }).code, label).toBe(e.code)
      if (e.status !== undefined) expect(got.drive, label).toMatchObject(e.status as object)
      if (typeof e.blockLine === 'string') expect((got.text as string).split('\n'), label).toContain(e.blockLine)
      expect(driveTree(root), `${label}: nothing written`).toEqual(before)
    }
    expect(dialogs, 'the file dialog never opened').toEqual([])
    // The golden's notWritten, one by one (the drive's tree above holds them all): no `startup` or `start-failed` line
    // (update.log as it was), no app.log file (no logs folder), no probe, no workspace folders, no confirmed/, no
    // last-result.seen.
    const layout = resolvePaths({ envRoot: root, fallbackRoot: root })
    expect(readFileSync(join(root, 'updates', 'update.log'), 'latin1')).toBe(`\nr1-app ${process.platform} unlock result=wrong_password t=2026-12-01T09:59:00Z\n`)
    for (const path of [layout.logsPath, layout.workspacePath, layout.modelsPath, join(root, 'updates', '.write-probe'), join(root, 'updates', 'confirmed'), join(root, 'updates', 'last-result.seen')])
      expect(existsSync(path), path).toBe(false)
    expect(c.expect.notWritten).toHaveLength(7)
  })

  it('a throw after the yes writes no start-failed line: the mode stands, its fixed app.log line in memory only (D26)', async () => {
    const root = otdDrive('otd-start-throw-after', { '{artifact:1.2.0}': { file: 'app-own-1.2.0' } })
    const before = driveTree(root)
    const { env } = otdEnv()
    const { start, runnerDeps } = otdStart(root, env)
    // The state's channel taken before the start: the mode's registration refuses its second handler.
    guardedHandle(IPC.getWorkspaceState, () => 'taken', { trustedSenders: ANY_SENDER })
    expect(runBackendStart(start, runnerDeps)).toEqual({ olderThanDrive: { version: '1.2.0' } })
    expect(driveTree(root)).toEqual(before)
    // The mode's channels went with the refused registration (the log copy's too): the tail is read directly.
    expect(handlers.has(IPC.getLogTail)).toBe(false)
    const lines = readLogTail()
    expect(lines.some((l) => l.includes('Backend initialization failed'))).toBe(false)
    expect(lines.some((l) => l.includes('[ERROR] Backend start: the older-than-drive state could not be registered'))).toBe(true)
  })

  it.each(['otd-start-not-a-prepared-drive', 'otd-start-same-version'])('%s: an ordinary start, no olderThanDrive on the state', async (id) => {
    const c = cases[id]!
    const set: Record<string, Record<string, string>> = id === 'otd-start-same-version' ? {} : { '{artifact:1.2.0}': { file: 'app-own-1.2.0' } }
    const root = otdDrive(id, set, c.host?.prepared !== false)
    const { env } = otdEnv()
    const { start, runnerDeps, updates } = otdStart(root, env)
    expect(runBackendStart(start, runnerDeps)).toBeNull()
    const state = await gateState()
    expect(state.state).toBe('locked')
    expect('olderThanDrive' in state, 'olderThanDrive absent').toBe(false)
    // The service's own answer agrees (otd-start-same-version's `status.olderThanDrive`; its `staged` is
    // updates-handoff.test.ts's, whose every ordinary start finds the kit's staged 1.1.0).
    const drive = (await updates(resolvePaths({ envRoot: root, fallbackRoot: root })).status()).drive
    if (drive.kind === 'prepared') expect(drive.olderThanDrive).toBeNull()
    else expect(id).toBe('otd-start-not-a-prepared-drive')
  })
})
