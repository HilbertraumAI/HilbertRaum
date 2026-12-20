import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BrowserWindow, BrowserWindowConstructorOptions, MessageBoxReturnValue, OpenDialogOptions, OpenDialogReturnValue, WebContents } from 'electron'

// What main hands the update service (app-update T6.3 fix round 1, F1 + F2; T6.3 review M-1, m-2, m-4):
// src/main/update-service-deps.ts builds `UpdateServiceDeps` from the parts of Electron and Node that index.ts hands it
// (`app`, `dialog`, `BrowserWindow`, `process`), so each field has a run-time row here, where index.ts itself cannot be
// loaded (backend-start-wiring.test.ts pins that index.ts builds the service through this module and nothing else):
// - main's own dialog for an update file (record §3.5 "Who picks the file"): parented to the window that called, one
//   file, the two filters, no default folder, titled in main's language at each call; one path or closed;
// - the computer (CF-50): the system, its version (Windows, macOS), the runtime glibc (Linux only, read once per process
//   from Node's diagnostic report, never a throw), main's UI language;
// - the clock, the drive's own readers, the update.log appender and node:fs, by identity; the build date, the
//   build-date reader's value (T6.4a; record §5.10);
// - the version this app runs as, and the keys: fail closed when the version does not parse (T6.3 sheet answer 4);
// - step (1) as the start hook and what `updates:handoff` is handed (T7.1 part A1): the question and the save answer
//   `aborted` until part B, the older-than-drive check answers none until T7.9;
// - what the hand-off after the lock is handed (T7.1 part A2): the process id, the environment, node:fs's stat, the
//   timers' wait and main's helper-blocked box (main's words at the call, closed by its signal; no parent window on
//   Windows and Linux, and on macOS a small blank window of main's own, destroyed once the box closed: fix round 1),
//   and the boot time's formula (record §5.3 `boot`, handoff-file.json `boot`);
// - nothing else: no audit sink, no hand-off quit (the quit is set on the service after its build: backend-start).
// That the service then uses these as recorded is updates-service.test.ts's and updates-ipc.test.ts's (step (1) and the
// hand-off themselves: updates-step1.test.ts, updates-handoff.test.ts).

// The module takes Electron's parts as arguments and loads no Electron itself: a module of its graph that did would meet
// this mock and fail the file's load.
vi.mock('electron', () => {
  throw new Error('update-service-deps.ts loaded electron')
})

// A build that embeds a key: keys.json's production set stays empty until the owner's key ceremony (C15), so the
// embedded set stands in with the golden update file's public keys (tests/fixtures/updates/golden-keys.json; no private
// key anywhere). With an empty set "the keys" and "no key" could not be told apart.
vi.mock('../../src/main/services/updates/keys', async () => {
  const { readFileSync } = await import('node:fs')
  const { parseKeySet } = await import('../../src/main/services/updates/envelope')
  const { DESKTOP_ROOT } = await import('../helpers/repo-files')
  const { MARKER } = await import('../helpers/update-inputs')
  const { keys } = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'golden-keys.json'), 'utf8')) as { keys: string[] }
  const read = parseKeySet(MARKER + keys.join(','))
  return { embeddedKeySet: { keys: read.valid ? read.keys : [], valid: read.valid } }
})

// A build that carries a date: in a test run build-date.json is absent or a developer's leftover (record §5.10, "The
// build date's reader"), so the reader's value stands in with one, and "the date" cannot be told apart from "none".
const BUILD_DATE = '2027-03-15T09:30:00Z'
vi.mock('../../src/main/services/updates/build-date', () => ({ embeddedBuildDate: '2027-03-15T09:30:00Z' }))

// The computer's uptime, pinned by a row (T7.1 A2 fix round 1, B-6: the boot time's rounding, exactly); node:os's own
// when unpinned.
const osSeam = vi.hoisted(() => ({ uptime: null as number | null }))
vi.mock('node:os', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:os')>()
  const uptime = (() => osSeam.uptime ?? orig.uptime()) as typeof orig.uptime
  const mocked = { ...orig, uptime }
  return { ...mocked, default: mocked }
})

import { bootSeconds, olderThanDriveAtStart, updateServiceDepsFor, type UpdateServiceEnv } from '../../src/main/update-service-deps'
import { SECURE_WINDOW_WEB_PREFERENCES } from '../../src/main/window-security'
import { applyUiLanguageSetting, initMainI18n } from '../../src/main/services/i18n'
import { initLogging, log, readLogTail } from '../../src/main/services/logging'
import { readUpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps } from '../../src/main/services/updates/drive-release'
import { embeddedKeySet } from '../../src/main/services/updates/keys'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { NODE_BUNDLE_FS, NODE_START_FS } from '../../src/main/services/updates/service'
import { NODE_STAGING_FS } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import { parseSemver } from '../../src/main/services/updates/version'
import { resolvePaths } from '../../src/main/services/workspace'
import { de, en, UI_LANGUAGE_CODES } from '../../src/shared/i18n'
import { tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'

/** The window the calling renderer lives in, and its sender (the invoke event's `sender`). */
const WINDOW = { stands: 'for the window that called' } as unknown as BrowserWindow
const SENDER = { id: 7 } as unknown as WebContents
const CALLER = { sender: SENDER }
const PICKED = join('E:', 'downloads', 'hilbertraum-1.0.1.hrupdate')
const OTHER = join('E:', 'downloads', 'other.hrupdate')

/** The fixed reasons support greps app.log for. */
const VERSION_LINE = 'Update service: the app version does not parse, so no update file is accepted'
const GLIBC_LINE = 'Update service: the runtime glibc could not be read'

type Dialog = (...args: unknown[]) => Promise<OpenDialogReturnValue>
type WindowOf = (sender: WebContents) => BrowserWindow | null
type Box = (...args: unknown[]) => Promise<MessageBoxReturnValue>

/** A window main makes (T7.1 A2 fix round 1, A-M2: the macOS box's parent): its options, and what was done to it, in
 *  order, into the shared `events`. */
interface MadeWindow {
  options: BrowserWindowConstructorOptions
  excludedFromShownWindowsMenu: boolean
  destroyed: number
}

/** Electron's parts as index.ts hands them, each a recording stand-in: the app's version, the dialog (by default it
 *  answers one picked path), the window of a sender, the window class (each window it makes recorded), and a Windows
 *  process. `events` holds the box's and the made windows' steps in order. */
function envOf(
  parts: {
    version?: string
    process?: UpdateServiceEnv['process']
    dialog?: Dialog
    windowOf?: WindowOf
    box?: Box
    /** `app.isPackaged`; default false. */
    packaged?: boolean
    /** `BrowserWindow.getAllWindows()`'s answer; default none. */
    windows?: () => unknown[]
  } = {}
) {
  const events: string[] = []
  const made: MadeWindow[] = []
  const showOpenDialog = vi.fn<Dialog>(parts.dialog ?? (async () => ({ canceled: false, filePaths: [PICKED] })))
  const fromWebContents = vi.fn<WindowOf>(parts.windowOf ?? (() => WINDOW))
  const box = parts.box ?? (async () => ({ response: 0, checkboxChecked: false }))
  const showMessageBox = vi.fn<Box>(async (...args) => {
    events.push(`box (${args.length} argument${args.length === 1 ? '' : 's'})`)
    try {
      return await box(...args)
    } finally {
      events.push('box closed')
    }
  })
  /** Electron's BrowserWindow as far as main uses it: the constructor, `fromWebContents`, the menu flag, `destroy()`. */
  class Window implements MadeWindow {
    static fromWebContents = fromWebContents
    // T8.10 (a recorded setup change): every live window, which the post-update hook's `models:afterUpdateChanged` goes
    // to. _Was:_ the class without it.
    static getAllWindows = vi.fn(parts.windows ?? (() => []))
    readonly options: BrowserWindowConstructorOptions
    destroyed = 0
    private excluded = false
    constructor(options: BrowserWindowConstructorOptions) {
      this.options = options
      made.push(this)
      events.push(`window ${made.length} made`)
    }
    get excludedFromShownWindowsMenu(): boolean {
      return this.excluded
    }
    set excludedFromShownWindowsMenu(value: boolean) {
      events.push(`window ${made.indexOf(this) + 1} excludedFromShownWindowsMenu=${value}`)
      this.excluded = value
    }
    destroy(): void {
      this.destroyed++
      events.push(`window ${made.indexOf(this) + 1} destroyed`)
    }
  }
  // T8.3 (a recorded setup change): `app` also answers `isPackaged` and `getAppPath`, and `process` its `resourcesPath`
  // (the post-update hook's bundle, record §6.2), as Electron's do. _Was:_ `app: { getVersion }`, `process` without
  // `resourcesPath`.
  const env: UpdateServiceEnv = {
    app: { getVersion: () => parts.version ?? '0.1.66', isPackaged: parts.packaged ?? false, getAppPath: () => DESKTOP_ROOT },
    dialog: { showOpenDialog, showMessageBox },
    BrowserWindow: Window as unknown as UpdateServiceEnv['BrowserWindow'],
    process: parts.process ?? { platform: 'win32', getSystemVersion: () => '10.0.26300', resourcesPath: join(DESKTOP_ROOT, 'resources-stand-in') }
  }
  return { env, showOpenDialog, fromWebContents, showMessageBox, made, events }
}

/** The options main's dialog is opened with, in one catalog's words. */
const dialogOptions = (catalog: typeof en | typeof de): OpenDialogOptions => ({
  title: catalog['main.dialog.importUpdate'],
  properties: ['openFile'],
  filters: [
    { name: catalog['main.dialog.filterUpdate'], extensions: ['hrupdate'] },
    { name: catalog['main.dialog.filterAll'], extensions: ['*'] }
  ]
})

/** The app.log lines with `reason`, as the fields each carries (or '' for a line with none). */
function linesOf(reason: string): unknown[] {
  return readLogTail()
    .filter((line) => line.includes(reason))
    .map((line) => {
      const at = line.indexOf('{')
      return at === -1 ? '' : (JSON.parse(line.slice(at)) as unknown)
    })
}

const layoutAt = (label: string) => {
  const root = tempRoot(label)
  return resolvePaths({ envRoot: root, fallbackRoot: root })
}

beforeEach(() => {
  initLogging(join(tempRoot('update-service-deps-logs'), 'logs')) // a fresh, empty in-memory buffer
  initMainI18n('en-US')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs() // T8.6: a row's HOME (the hook's step (5b) reads process.env.HOME)
  osSeam.uptime = null
})

describe('update-service-deps: main\u{2019}s own dialog for an update file (record §3.5 "Who picks the file")', () => {
  it('parented to the window that called: one file, the two filters, no default folder, titled in main\u{2019}s language at each call', async () => {
    const { env, showOpenDialog, fromWebContents } = envOf()
    const deps = updateServiceDepsFor(env)(null)
    expect(await deps.chooseFile(CALLER)).toBe(PICKED)
    initMainI18n('de-DE') // main's language changes after the service was built: the next dialog speaks it
    expect(await deps.chooseFile(CALLER)).toBe(PICKED)
    expect(fromWebContents.mock.calls.map(([sender]) => sender === SENDER)).toEqual([true, true])
    // toStrictEqual: no other option (no `defaultPath`, no `multiSelections`), the window first.
    expect(showOpenDialog.mock.calls).toStrictEqual([
      [WINDOW, dialogOptions(en)],
      [WINDOW, dialogOptions(de)]
    ])
    expect(showOpenDialog.mock.calls.every(([parent]) => parent === WINDOW)).toBe(true)
  })

  it.each<[string, unknown, boolean]>([
    ['a sender with no window', CALLER, true],
    ['a caller with no sender', {}, false],
    ['no caller', undefined, false],
    ['a caller that is no object', 'a string', false]
  ])('%s: the dialog opens unparented, with the same options', async (_label, caller, asked) => {
    const { env, showOpenDialog, fromWebContents } = envOf({ windowOf: () => null })
    expect(await updateServiceDepsFor(env)(null).chooseFile(caller)).toBe(PICKED)
    expect(fromWebContents).toHaveBeenCalledTimes(asked ? 1 : 0)
    expect(showOpenDialog.mock.calls).toStrictEqual([[dialogOptions(en)]])
  })

  it.each<[string, OpenDialogReturnValue, string | null]>([
    ['one path: the service is handed that path', { canceled: false, filePaths: [PICKED] }, PICKED],
    ['cancelled: the service is handed null (closed)', { canceled: true, filePaths: [] }, null],
    ['cancelled with a path: the service is handed null (closed)', { canceled: true, filePaths: [PICKED] }, null],
    ['no path: the service is handed null (closed)', { canceled: false, filePaths: [] }, null],
    ['two paths: the service is handed null (closed)', { canceled: false, filePaths: [PICKED, OTHER] }, null]
  ])('the dialog answers %s', async (_label, picked, handed) => {
    const { env } = envOf({ dialog: async () => picked })
    expect(await updateServiceDepsFor(env)(null).chooseFile(CALLER)).toBe(handed)
  })

  it.each<[string, Parameters<typeof envOf>[0]]>([
    ['a dialog that rejects', { dialog: async () => Promise.reject(new Error(`EIO: i/o error, open '${PICKED}'`)) }],
    [
      'a dialog that throws',
      {
        dialog: () => {
          throw new Error('no display')
        }
      }
    ],
    [
      'a caller whose window is gone',
      {
        windowOf: () => {
          throw new TypeError('Object has been destroyed')
        }
      }
    ]
  ])('%s counts as closed: the service is handed null, never a rejection', async (_label, parts) => {
    const { env } = envOf(parts)
    await expect(updateServiceDepsFor(env)(null).chooseFile(CALLER)).resolves.toBeNull()
  })
})

describe('update-service-deps: the computer the update runs on (CF-50)', () => {
  it('the system and its version are Electron\u{2019}s process\u{2019}s, as it answers at each call', () => {
    const getSystemVersion = vi.fn<() => string>().mockReturnValueOnce('15.1.0').mockReturnValueOnce('15.2.0')
    const deps = updateServiceDepsFor(envOf({ process: { platform: 'darwin', getSystemVersion } }).env)(null)
    expect(deps.host.platform).toBe('darwin')
    expect([deps.host.osVersion(), deps.host.osVersion()]).toEqual(['15.1.0', '15.2.0'])
    expect(getSystemVersion).toHaveBeenCalledTimes(2)
  })

  it.each<NodeJS.Platform>(['win32', 'darwin'])('glibc only on Linux: on %s it is null, and no report is built', (platform) => {
    const getReport = vi.fn(() => ({ header: { glibcVersionRuntime: '2.39' } }))
    const deps = updateServiceDepsFor(envOf({ process: { platform, getSystemVersion: () => '1.0', report: { excludeNetwork: false, getReport } } }).env)(null)
    expect(deps.host.glibc()).toBeNull()
    expect(getReport).not.toHaveBeenCalled()
    expect(linesOf(GLIBC_LINE)).toEqual([])
  })

  it('the UI language is main\u{2019}s, one of the ten codes, as it is at each call', () => {
    const deps = updateServiceDepsFor(envOf().env)(null)
    expect(deps.host.uiLanguage()).toBe('en')
    for (const code of UI_LANGUAGE_CODES) {
      applyUiLanguageSetting(code)
      expect(deps.host.uiLanguage()).toBe(code)
    }
    initMainI18n('xx-YY') // a system language the app does not speak
    expect(deps.host.uiLanguage()).toBe('en')
    expect(UI_LANGUAGE_CODES).toHaveLength(10)
  })
})

describe('update-service-deps: the clock, the drive\u{2019}s readers, the appender and node:fs', () => {
  it('the clock is the wall clock and the monotonic one', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_764_201_600_000)
    vi.spyOn(performance, 'now').mockReturnValue(4242.5)
    const { clock } = updateServiceDepsFor(envOf().env)(null)
    expect([clock.now(), clock.monotonic()]).toEqual([1_764_201_600_000, 4242.5])
  })

  it('the reads are the drive\u{2019}s own readers, and the build date is the build-date reader\u{2019}s (T6.4a)', () => {
    const { reads } = updateServiceDepsFor(envOf().env)(null)
    expect(reads.policy).toBe(readUpdatePolicy)
    expect(reads.driveRelease).toBe(readDriveRelease)
    expect(reads.rootApps).toBe(rootApps)
    expect(reads.kitSupport).toBe(readKitSupport)
    expect(reads.buildDate()).toBe(BUILD_DATE)
  })

  it('update.log lines go through the one appender, and the files through node:fs as the service and staging export it', () => {
    const deps = updateServiceDepsFor(envOf().env)(null)
    expect(deps.appendLog).toBe(appendUpdateLogLine)
    expect(deps.fs.bundle).toBe(NODE_BUNDLE_FS)
    expect(deps.fs.staging).toBe(NODE_STAGING_FS)
    expect(deps.fs.start).toBe(NODE_START_FS)
  })

  // T8.3 (a recorded changed assertion; record §6.9 "The trigger": "The hook is a dependency the composition root passes
  // to the update service"): `postUpdate` joins the fields. _Was:_ the list without it, and the title "step (1) and the
  // hand-off's parts".
  it('the service is handed these fields and the layout it names, nothing else: step (1), the hand-off\u{2019}s parts and the post-update hook, no audit sink', () => {
    const depsFor = updateServiceDepsFor(envOf().env)
    const layout = layoutAt('update-service-deps-layout')
    const deps = depsFor(layout)
    expect(deps.paths).toBe(layout)
    expect(depsFor(null).paths).toBeNull()
    expect(Object.keys(deps).sort()).toEqual([
      'appendLog',
      'chooseFile',
      'clock',
      'fs',
      'handoff',
      'host',
      'keys',
      'paths',
      'postUpdate',
      'reads',
      'runningVersion',
      'startHook'
    ])
    // A hook per service, that has run nothing at its making (it runs only from the confirmation, §6.9).
    expect(deps.postUpdate?.state()).toEqual({ hook: false, perDrive: 'not-run', saveEnded: false, appDamaged: null })
    expect(depsFor(layout).postUpdate).not.toBe(deps.postUpdate)
    expect(Object.keys(deps.host).sort()).toEqual(['glibc', 'osVersion', 'platform', 'uiLanguage'])
    expect(Object.keys(deps.clock).sort()).toEqual(['monotonic', 'now'])
    expect(Object.keys(deps.reads).sort()).toEqual(['buildDate', 'driveRelease', 'kitSupport', 'policy', 'rootApps'])
    expect(Object.keys(deps.fs).sort()).toEqual(['bundle', 'staging', 'start'])
  })

  // T7.1 rulings Q9, Q13: the older-than-drive check answered none until T7.9 built it; since T7.9 part B (recorded: the
  // title said "never older", the `toBeNull` below stood for every layout) it is the start's one answer, null on a root
  // that is no prepared drive (this scratch folder; the answer's own rows are the describe after this one). Step (1) is
  // one object, the start hook and the hand-off's re-run of it. Part B (rulings Q2): #935's question, #888's save and the
  // confirm re-test are not these deps' (no stand-in is left here); index.ts sets the window's own on the service as it
  // is built (backend-start.ts's oneUpdateService, close-guard.ts's handoffQuestionsFor). _Was:_ the question and the
  // save answered `aborted` and the re-test found a task (part A's stand-ins).
  it('the hand-off\u{2019}s parts: step (1) once for both, no question, save or re-test of their own, not older off a prepared drive', async () => {
    const layout = layoutAt('update-service-deps-handoff')
    const deps = depsFor(layout)
    // T7.5b (recorded; record §6.10 "When it is offered": `app.isPackaged`, `<process.resourcesPath>/apply/`): "Go back"'s
    // deps join them, and none without `resourcesPath` (no Electron: never offered). _Was:_ the six keys without `goBack`.
    expect(Object.keys(deps.handoff).sort()).toEqual(['afterLock', 'computer', 'driveApp', 'goBack', 'olderThanDrive', 'step1', 'syncedFolder'])
    expect(deps.handoff.goBack).toMatchObject({ packaged: false, resourcesPath: join(DESKTOP_ROOT, 'resources-stand-in') })
    const noElectron = updateServiceDepsFor(envOf({ process: { platform: 'win32', getSystemVersion: () => '10.0.26300' } }).env)(layout)
    expect(noElectron.handoff, 'no resourcesPath: no "Go back"').not.toHaveProperty('goBack')
    expect(deps.handoff.step1).toBe(deps.startHook)
    expect(deps.handoff.olderThanDrive()).toBeNull()
    expect(deps.handoff.computer()).toEqual({ os: 'win32', boot: expect.any(Number) })
    // A scratch folder under the temp folder is no drive app and no synced folder.
    expect(deps.handoff.driveApp()).toBe(false)
    expect(await deps.handoff.syncedFolder(layout.rootPath)).toBe(false)
    expect(depsFor(null).handoff.driveApp()).toBe(false)

    function depsFor(at: ReturnType<typeof layoutAt> | null) {
      return updateServiceDepsFor(envOf().env)(at)
    }
  })
})

// App-update T8.10 (record docs/app-updates.md §6.9 "The \"After the update\" card": "Main broadcasts the payload-free
// `models:afterUpdateChanged` when (2b) and (2c) end, and the card reads the channel again"; the event's name is
// tests/fixtures/updates/after-update/channel.json's `changed`): the hook these deps make tells every live window. The
// hook's own order (the event once, after (2c), never after a failed save) is updates-post-update.test.ts's
// (hook/order.json); this row is the wiring. A scratch drive whose update 1.1.0 is newly confirmed on this system, and a
// packaged app whose bundle is an empty `model-manifests/`, so (2b) and (2c) run and end.
describe('update-service-deps: the post-update hook tells the windows that the card\u{2019}s facts changed (T8.10)', () => {
  const CHANGED = (
    JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'after-update', 'channel.json'), 'utf8')) as {
      changed: { event: string; payload: string }
    }
  ).changed

  it('once (2c) has ended, each live window gets the event with no payload; a window gone or a send that throws stops no other', async () => {
    expect(CHANGED.payload).toBe('none')
    const system = process.platform === 'darwin' || process.platform === 'linux' ? process.platform : 'win32'
    // T8.6 (a recorded setup change): on a Mac this hook also runs step (5b), which prunes the app cache under
    // process.env.HOME, so HOME is a scratch folder here and never the account's own. _Was:_ no HOME set.
    vi.stubEnv('HOME', tempRoot('update-service-deps-t810-home'))
    const resources = tempRoot('update-service-deps-resources')
    mkdirSync(join(resources, 'model-manifests'))
    const root = tempRoot('update-service-deps-drive')
    const updatesDir = join(root, 'updates')
    mkdirSync(join(updatesDir, 'confirmed'), { recursive: true })
    writeFileSync(join(updatesDir, 'confirmed', `1.1.0_${system}`), '')
    const timeline: string[] = []
    const windowOf = (label: string, state: { gone?: boolean; throws?: boolean } = {}) => ({
      isDestroyed: () => state.gone === true,
      webContents: {
        isDestroyed: () => false,
        send: (...args: unknown[]) => {
          timeline.push(`${label} ${JSON.stringify(args)}`)
          if (state.throws === true) throw new Error('a recipient that throws')
        }
      }
    })
    const { env } = envOf({
      version: '1.1.0',
      packaged: true,
      process: { platform: system, getSystemVersion: () => '10.0.26300', resourcesPath: resources },
      windows: () => [windowOf('first', { throws: true }), windowOf('gone', { gone: true }), windowOf('last')]
    })
    const hook = updateServiceDepsFor(env)(null).postUpdate!
    await hook.run({
      root,
      updatesDir,
      platform: system,
      system,
      runningVersion: '1.1.0',
      keys: [],
      envelopes: new Map(),
      log: (event) => timeline.push(`log ${event}`)
    })
    // The hook's last (2c) line, then one send per live window, each of the event's name alone.
    const from = timeline.indexOf('log reconciled')
    expect(from).toBeGreaterThanOrEqual(0)
    expect(timeline.slice(from).filter((line) => !line.startsWith('log '))).toEqual([
      `first ${JSON.stringify([CHANGED.event])}`,
      `last ${JSON.stringify([CHANGED.event])}`
    ])
    expect(timeline.slice(0, from).some((line) => !line.startsWith('log '))).toBe(false)
  })
})

// App-update T8.6 (record docs/app-updates.md §6.9 "The macOS cache prune: where and when": "`<HOME>` =
// `process.env.HOME`"; "… which entries": `process.kill(<pid>, 0)`, the real path of `process.execPath`, the rename to
// `<name>.partial.<process.pid>`): the hook these deps make hands in step (5b), built from this process's own HOME (read
// at the step's run), execPath, pid and kill, and node:fs. The step's rules are updates-mac-cache-prune.test.ts's, the
// hook's darwin gate updates-post-update.test.ts's; this row is the wiring. A darwin start on a scratch drive whose
// per-drive part is done (so only the steps run), and a scratch HOME stubbed into process.env.
describe('update-service-deps: the post-update hook prunes this Mac\u{2019}s app cache at step (5b) (T8.6)', () => {
  it('this process\u{2019}s HOME, execPath and kill: an older version\u{2019}s folder and a dead partial removed, a partial of this live process kept, one line', async () => {
    // 2147483646: no process has it on any system (above macOS's and Linux's pid range; no Windows pid). Asked first,
    // so a host where it lives cannot pass this row for the wrong reason.
    const deadPid = 2_147_483_646
    let answer: unknown = 'alive'
    try {
      process.kill(deadPid, 0)
    } catch (error) {
      answer = (error as { code?: unknown }).code
    }
    expect(answer, 'no process has this pid on this host').toBe('ESRCH')
    const home = tempRoot('update-service-deps-home')
    const cache = join(home, 'Library', 'Caches', 'HilbertRaum')
    mkdirSync(join(cache, 'HilbertRaum-1.0.0-mac-arm64.app', 'HilbertRaum.app', 'Contents'), { recursive: true })
    writeFileSync(join(cache, 'HilbertRaum-1.0.0-mac-arm64.app', 'HilbertRaum.app', 'Contents', 'Info.plist'), 'plist')
    mkdirSync(join(cache, `HilbertRaum-1.0.0-mac-arm64.app.partial.${deadPid}`))
    const live = `HilbertRaum-0.9.0-mac-arm64.app.partial.${process.pid}`
    mkdirSync(join(cache, live))
    mkdirSync(join(cache, 'HilbertRaum-1.1.0-mac-arm64.app'))
    vi.stubEnv('HOME', home)
    const root = tempRoot('update-service-deps-mac-drive')
    const updatesDir = join(root, 'updates')
    mkdirSync(join(updatesDir, 'confirmed'), { recursive: true })
    writeFileSync(join(updatesDir, 'confirmed', '1.1.0_darwin'), '')
    mkdirSync(join(root, 'config'))
    writeFileSync(join(root, 'config', 'drive-release.json'), '{"format":1,"app_version":"1.1.0","highest_version_seen":"1.1.0"}')
    // T8.8a fix round 1, K3 (a recorded setup change): the hook runs in a packaged app only. _Was:_ `isPackaged` false.
    const { env } = envOf({ version: '1.1.0', packaged: true, process: { platform: 'darwin', getSystemVersion: () => '15.1' } })
    const hook = updateServiceDepsFor(env)(null).postUpdate!
    const lines: string[] = []
    await hook.run({
      root,
      updatesDir,
      platform: 'darwin',
      system: 'darwin',
      runningVersion: '1.1.0',
      keys: [],
      envelopes: new Map(),
      log: (event, fields) => lines.push([event, ...fields.map(([key, value]) => `${key}=${value}`)].join(' '))
    })
    expect(readdirSync(cache).sort()).toEqual(['HilbertRaum-1.1.0-mac-arm64.app', live].sort())
    expect(lines).toEqual(['cache-pruned caches=1 partials=1 kept=0'])
  })
})

// App-update T8.5a (record docs/app-updates.md §6.9 step (5a); §6.6 "The prune": "Its line: `engines-pruned removed=<n>
// failed=<n>`, only when it removed or failed something"): the hook these deps make hands in step (5a), the prune of this
// drive's older pins' folders against the bundle index.ts resolves (#842's rule, a packaged app: `<resourcesPath>/
// model-manifests/`). The prune's rules are engine-pins/prune.json's (engine-pins-golden.test.ts); this row is the
// wiring. A Windows start on a scratch drive whose per-drive part is done (so only the steps run), the repo's
// runtime-sources.yaml as the bundle, and folders whose pins are older (`b1`, `v0.0.1`) or newer (`b999999999`) than any
// pin it can hold, so no row names the bundle's own pins.
describe('update-service-deps: the post-update hook prunes the drive\u{2019}s older engine folders at step (5a) (T8.5a)', () => {
  it('the bundle\u{2019}s pins: an older pin folder and work folder of each family removed, release 1\u{2019}s and a newer pin\u{2019}s kept, one line', async () => {
    const resources = tempRoot('update-service-deps-t85a-resources')
    mkdirSync(join(resources, 'model-manifests'))
    writeFileSync(join(resources, 'model-manifests', 'runtime-sources.yaml'), readFileSync(join(DESKTOP_ROOT, '..', '..', 'model-manifests', 'runtime-sources.yaml')))
    const root = tempRoot('update-service-deps-t85a-drive')
    const updatesDir = join(root, 'updates')
    mkdirSync(join(updatesDir, 'confirmed'), { recursive: true })
    writeFileSync(join(updatesDir, 'confirmed', '1.1.0_win32'), '')
    mkdirSync(join(root, 'config'))
    writeFileSync(join(root, 'config', 'drive-release.json'), '{"format":1,"app_version":"1.1.0","highest_version_seen":"1.1.0"}')
    const llama = join(root, 'runtime', 'llama.cpp')
    const whisper = join(root, 'runtime', 'whisper.cpp')
    for (const dir of [join(llama, 'win'), join(llama, 'win@b1'), join(llama, 'win@b1.download'), join(llama, 'win@b999999999'), join(whisper, 'win@v0.0.1')]) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'llama-server.exe'), 'program')
    }
    const { env } = envOf({ version: '1.1.0', packaged: true, process: { platform: 'win32', getSystemVersion: () => '10.0.26300', resourcesPath: resources } })
    const hook = updateServiceDepsFor(env)(null).postUpdate!
    const lines: string[] = []
    await hook.run({
      root,
      updatesDir,
      platform: 'win32',
      system: 'win32',
      runningVersion: '1.1.0',
      keys: [],
      envelopes: new Map(),
      log: (event, fields) => lines.push([event, ...fields.map(([key, value]) => `${key}=${value}`)].join(' '))
    })
    expect(readdirSync(llama).sort()).toEqual(['win', 'win@b999999999'])
    expect(readdirSync(whisper)).toEqual([])
    expect(lines).toEqual(['engines-pruned removed=3 failed=0'])
  })
})

// T8.8a fix round 1, K3 (review r6 F1; record §6.9 "The trigger", F-22 "a packaged app"): the hook these deps make runs
// only when `app.isPackaged`, as "Go back" is offered only then. A development run on Linux started with
// HILBERTRAUM_DRIVE_ROOT at a drive counts as the drive's own app, so without the gate its hook rewrote that drive.
describe('update-service-deps: the post-update hook runs in a packaged app only (T8.8a fix round 1, K3)', () => {
  it.each([
    [false, []],
    [true, ['reverified', 'reconciled']]
  ] as const)('`app.isPackaged` %s, on Linux, the drive app by HILBERTRAUM_DRIVE_ROOT, this version confirmed: the hook\u{2019}s lines %j', async (packaged, events) => {
    const resources = tempRoot('update-service-deps-k3-resources')
    mkdirSync(join(resources, 'model-manifests'))
    const root = tempRoot('update-service-deps-k3-drive')
    const updatesDir = join(root, 'updates')
    mkdirSync(join(updatesDir, 'confirmed'), { recursive: true })
    writeFileSync(join(updatesDir, 'confirmed', '1.1.0_linux'), '')
    vi.stubEnv('HILBERTRAUM_DRIVE_ROOT', root)
    const { env } = envOf({ version: '1.1.0', packaged, process: { platform: 'linux', getSystemVersion: () => '6.8', resourcesPath: resources } })
    const deps = updateServiceDepsFor(env)(resolvePaths({ envRoot: root, fallbackRoot: root }))
    expect(deps.handoff.driveApp(), 'the drive\u{2019}s own app, by HILBERTRAUM_DRIVE_ROOT').toBe(true)
    const lines: string[] = []
    await deps.postUpdate!.run({
      root,
      updatesDir,
      platform: 'linux',
      system: 'linux',
      runningVersion: '1.1.0',
      keys: [],
      envelopes: new Map(),
      log: (event) => lines.push(event)
    })
    expect(lines.filter((event) => event === 'reverified' || event === 'reconciled')).toEqual(events)
    expect(deps.postUpdate!.state().hook, 'the trigger held').toBe(packaged)
  })
})

// T7.9 part B (record §5.7 "Older than the drive": "the start's answer and the service's are one read: the deps module
// makes the start's listing of the root once, and the start and the service's step (0) both take that one answer, so a
// listing that fails once cannot give a start that writes nothing and a service that sweeps"; rulings Q3). The start
// asks `olderThanDriveAtStart` (index.ts, one more name in its one import); step (0) asks the deps' `olderThanDrive`.
// The check's own vectors are updates-older-than-drive.test.ts's; the start's mode and the service's step (0) their
// owners' (backend-start-failure.test.ts, updates-handoff.test.ts).
describe('update-service-deps: the start\u{2019}s older-than-drive answer, one read for the start and step (0) (T7.9 part B)', () => {
  const NEWER_WIN = 'HilbertRaum-1.2.0-portable.exe'
  const env = (): UpdateServiceEnv => envOf({ version: '1.1.0' }).env
  /** A prepared drive (config/drive.json) whose root holds `names`, resolved as index.ts resolves it. */
  const preparedAt = (label: string, names: string[]) => {
    const root = tempRoot(label)
    mkdirSync(join(root, 'config'))
    writeFileSync(join(root, 'config', 'drive.json'), '{}')
    for (const name of names) writeFileSync(join(root, name), 'app')
    const layout = resolvePaths({ envRoot: root, fallbackRoot: root })
    expect(layout.isPreparedDrive, `${label}: a prepared drive`).toBe(true)
    return layout
  }

  it('a newer artifact of this system: the start and step (0) answer it, from the start\u{2019}s one listing', () => {
    const layout = preparedAt('otd-deps-newer', [NEWER_WIN, 'HilbertRaum-1.1.0-portable.exe'])
    expect(olderThanDriveAtStart(env(), layout)).toEqual({ version: '1.2.0' })
    // The artifact taken off after the start's listing: both still answer what that one listing held.
    rmSync(join(layout.rootPath, NEWER_WIN))
    expect(olderThanDriveAtStart(env(), layout)).toEqual({ version: '1.2.0' })
    expect(updateServiceDepsFor(env())(layout).handoff.olderThanDrive()).toEqual({ version: '1.2.0' })
  })

  it('step (0) asked first makes the one listing, and the start takes its answer', () => {
    const layout = preparedAt('otd-deps-step0-first', [])
    expect(updateServiceDepsFor(env())(layout).handoff.olderThanDrive()).toBeNull()
    writeFileSync(join(layout.rootPath, NEWER_WIN), 'app')
    expect(olderThanDriveAtStart(env(), layout)).toBeNull()
  })

  // The failed check, as each caller takes it (part B's questions): the start goes on as an ordinary start (null; it
  // cannot name a version), and step (0) throws, so the start step, which never throws to its caller, decides nothing
  // (record §4.5 "The start step": "the service is then built with `staged` null and no notice"). Both from the one
  // listing that failed: a root that lists again later changes neither answer.
  it('the start\u{2019}s listing fails: the start answers null, step (0) throws, and both stay so for the process', () => {
    const layout = preparedAt('otd-deps-listing-fails', [NEWER_WIN])
    const moved = `${layout.rootPath}-away`
    renameSync(layout.rootPath, moved)
    expect(olderThanDriveAtStart(env(), layout)).toBeNull()
    renameSync(moved, layout.rootPath)
    expect(olderThanDriveAtStart(env(), layout)).toBeNull()
    expect(() => updateServiceDepsFor(env())(layout).handoff.olderThanDrive()).toThrow()
  })

  it.each([
    ['no prepared drive', () => layoutAt('otd-deps-not-prepared'), [NEWER_WIN]],
    ['the same version', () => preparedAt('otd-deps-same', []), ['HilbertRaum-1.1.0-portable.exe']],
    ['another system\u{2019}s newer artifact', () => preparedAt('otd-deps-other', []), ['HilbertRaum-1.2.0.AppImage']]
  ] as const)('%s: null for the start and for step (0)', (_label, layoutOf, names) => {
    const layout = layoutOf()
    for (const name of names) writeFileSync(join(layout.rootPath, name), 'app')
    expect(olderThanDriveAtStart(env(), layout)).toBeNull()
    expect(updateServiceDepsFor(env())(layout).handoff.olderThanDrive()).toBeNull()
  })

  it('no layout: null', () => {
    expect(olderThanDriveAtStart(env(), null)).toBeNull()
    expect(updateServiceDepsFor(env())(null).handoff.olderThanDrive()).toBeNull()
  })

  // Fix round 1 (A-5): a real root holding 1.10.0 and 1.9.0, listed by `rootApps` in the file system's own order (NTFS
  // lists by name, so 1.10.0 comes first there and a check that took the last listed would answer null). The answer is
  // the higher by number, whatever the order; the pure check's own row lists the higher first on every system
  // (updates-older-than-drive.test.ts).
  it('a root holding 1.10.0 and 1.9.0, running 1.9.0: the start and step (0) answer 1.10.0, whatever the listing order', () => {
    const names = ['HilbertRaum-1.10.0-portable.exe', 'HilbertRaum-1.9.0-portable.exe']
    const layout = preparedAt('otd-deps-two-versions', names)
    expect(rootApps(layout.rootPath).map((app) => app.name).sort(), 'the listing holds both').toEqual(names)
    const at19 = envOf({ version: '1.9.0' }).env
    expect(olderThanDriveAtStart(at19, layout)).toEqual({ version: '1.10.0' })
    expect(updateServiceDepsFor(at19)(layout).handoff.olderThanDrive()).toEqual({ version: '1.10.0' })
  })
})

// T7.1 part A2 (record §5.4 "Who hands off" … "End of the app"; "The `helper-blocked` notice after the teardown", CF-83;
// §5.3 `boot`): what the hand-off after the lock is handed. What the hand-off does with each part is
// updates-after-lock.test.ts's; the box's words and its missing parent window are here, from after-lock.json `box`.
describe('update-service-deps: what the hand-off after the lock is handed (T7.1 part A2)', () => {
  const HANDOFF = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'handoff')
  const BOX = (
    JSON.parse(readFileSync(join(HANDOFF, 'after-lock.json'), 'utf8')) as {
      box: { keys: { title: string; text: string; ok: string }; buttons: string[]; parentWindow: null }
    }
  ).box
  const BOOT = (
    JSON.parse(readFileSync(join(HANDOFF, 'handoff-file.json'), 'utf8')) as {
      boot: { vectors: Array<{ id: string; nowMs: number; uptimeSeconds: number; boot: string }> }
    }
  ).boot.vectors
  /** The after-lock parts a service built from `env` is handed (production always hands them). */
  const afterLockOf = (env: UpdateServiceEnv, label: string) => {
    const parts = updateServiceDepsFor(env)(layoutAt(label)).handoff.afterLock
    if (parts === undefined) throw new Error('no after-lock parts')
    return parts
  }

  it.each(BOOT)('$id: boot $boot', ({ nowMs, uptimeSeconds, boot }) => {
    expect(String(bootSeconds(nowMs, uptimeSeconds))).toBe(boot)
  })

  // Fix round 1 (B-6): the wall clock and the uptime pinned, so the rounding is exact: the two uptimes tell Math.round
  // from a floor (or a truncation) and from a ceiling, and a clock behind the uptime gives 0.
  it.each<[number, number, number]>([
    [1_781_000_000_000, 12_345.3, 1_780_987_655],
    [1_781_000_000_000, 12_345.7, 1_780_987_654],
    [1_000_000, 5_000, 0]
  ])('the computer\u{2019}s boot time is that formula over the wall clock and the uptime, exactly (now %d ms, uptime %d s: boot %d)', (nowMs, up, boot) => {
    vi.spyOn(Date, 'now').mockReturnValue(nowMs)
    osSeam.uptime = up
    const deps = updateServiceDepsFor(envOf().env)(layoutAt('update-service-deps-boot'))
    expect(deps.handoff.computer()).toEqual({ os: 'win32', boot })
    expect(bootSeconds(nowMs, up)).toBe(boot)
  })

  it('the parts: this process\u{2019}s id, its environment as it is at each call, node:fs\u{2019}s stat and the timers\u{2019} wait', async () => {
    const afterLock = afterLockOf(envOf().env, 'update-service-deps-after-lock')
    expect(Object.keys(afterLock).sort()).toEqual(['box', 'delay', 'env', 'pid', 'stat'])
    expect(afterLock.pid).toBe(process.pid)
    expect(afterLock.env()).toBe(process.env)
    const file = join(tempRoot('update-service-deps-stat'), 'shell')
    writeFileSync(file, '')
    const st = await afterLock.stat(file)
    expect([st.isFile(), typeof st.mode]).toEqual([true, 'number'])
    await expect(afterLock.stat(join(file, 'none'))).rejects.toMatchObject({ code: expect.stringMatching(/^(ENOENT|ENOTDIR)$/) })
    await expect(afterLock.delay(1)).resolves.toBeUndefined()
  })

  const words = (catalog: typeof en | typeof de, signal: AbortSignal) => ({
    title: catalog[BOX.keys.title as keyof typeof en],
    message: catalog[BOX.keys.text as keyof typeof en],
    buttons: BOX.buttons.map((key) => catalog[key as keyof typeof en]),
    signal
  })
  const processOf = (platform: NodeJS.Platform): UpdateServiceEnv['process'] => ({ platform, getSystemVersion: () => (platform === 'darwin' ? '15.1' : '10.0.26300') })

  // after-lock.json `box` `parentWindow: null` holds on Windows and Linux (record :1558 since fix round 1: "on Windows and
  // Linux with no parent window"); macOS is the next row's.
  it.each<NodeJS.Platform>(['win32', 'linux'])('the box on %s: no parent window, its title, text and one button in main\u{2019}s language at the call, closed by the signal it is handed', async (platform) => {
    const { env, showMessageBox, made } = envOf({ process: processOf(platform) })
    const { box } = afterLockOf(env, 'update-service-deps-box')
    const first = new AbortController()
    await box(first.signal)
    initMainI18n('de-DE') // main's language changes after the service was built: the next box speaks it
    const second = new AbortController()
    await box(second.signal)
    // toStrictEqual: one argument (`parentWindow: null`: no window first), no other option.
    expect(BOX.parentWindow).toBeNull()
    expect(showMessageBox.mock.calls).toStrictEqual([[words(en, first.signal)], [words(de, second.signal)]])
    expect(made, 'no window made').toEqual([])
    expect(en[BOX.keys.ok as keyof typeof en]).not.toBe('')
  })

  // App-update T7.5b part B (go-back/after-lock.json gb01, gb02 `window.box`; record §5.4 "After a failed spawn" (P8
  // adds): "main knows the action"; T8.C's deck §3.2): the box of a `back` hand-off, or of a "Continue going back" run,
  // that could not start or got no answer in time is told `back`, and shows the go-back title and text with P7's one
  // button (`main.dialog.helperBlocked.ok`, the deck: "P7's label unchanged, no new key"); told `forward`, or nothing,
  // P7's texts as before.
  const GO_BACK_BOXES = (
    JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'go-back', 'after-lock.json'), 'utf8')) as {
      cases: Array<{ id: string; expect: { window?: { box?: string[] } } }>
    }
  ).cases.flatMap((c) => (c.expect.window?.box === undefined ? [] : [[c.id, c.expect.window.box] as const]))
  it.each(GO_BACK_BOXES.flatMap(([id, keys]) => (['win32', 'darwin'] as const).map((platform) => [id, platform, keys] as const)))(
    '%s on %s: the box told `back` shows main.dialog.goBackBlocked.* and P7\u{2019}s button; `forward` and none show P7\u{2019}s texts',
    async (_id, platform, keys) => {
      expect(GO_BACK_BOXES.length).toBeGreaterThan(0)
      const { env, showMessageBox, made } = envOf({ process: processOf(platform) })
      const { box } = afterLockOf(env, 'update-service-deps-box-back')
      const signals = [new AbortController(), new AbortController(), new AbortController()].map((c) => c.signal)
      await box(signals[0]!, 'back')
      initMainI18n('de-DE')
      await box(signals[1]!, 'back')
      initMainI18n('en-US')
      await box(signals[2]!, 'forward')
      await box(new AbortController().signal)
      const [title, text] = keys
      const back = (catalog: typeof en | typeof de, signal: AbortSignal) => ({
        title: catalog[title as keyof typeof en],
        message: catalog[text as keyof typeof en],
        buttons: BOX.buttons.map((key) => catalog[key as keyof typeof en]),
        signal
      })
      const options = showMessageBox.mock.calls.map((call) => call.at(-1))
      expect(options.slice(0, 3)).toStrictEqual([back(en, signals[0]!), back(de, signals[1]!), words(en, signals[2]!)])
      expect((options[3] as { title: string }).title).toBe(en[BOX.keys.title as keyof typeof en])
      // The go-back words are their own, in both of the deck's languages.
      expect(back(en, signals[0]!).title).not.toBe(words(en, signals[0]!).title)
      expect(back(de, signals[0]!).message).not.toBe(words(de, signals[0]!).message)
      expect(made.length).toBe(platform === 'darwin' ? 4 : 0)
    }
  )

  // Fix round 1 (lens A major 2; owner 2026-12-12 "Small parent window"; record :1558): on macOS Electron's signal does
  // not close a message box with no parent window (electron.d.ts), so the box is attached to a small blank window of
  // main's own, made for it (no URL loaded, no preload, the secure web preferences, not closable, not resizable, shown,
  // out of the Window menu) and destroyed once the box closed, whatever closed it.
  it('the box on macOS: attached to a small blank window main makes for it, the same words and signal, the window destroyed once the box closed', async () => {
    const { env, showMessageBox, made, events } = envOf({ process: processOf('darwin') })
    const { box } = afterLockOf(env, 'update-service-deps-box-mac')
    const first = new AbortController()
    await box(first.signal)
    initMainI18n('de-DE')
    const second = new AbortController()
    await box(second.signal)
    expect(made).toHaveLength(2)
    expect(showMessageBox.mock.calls).toStrictEqual([
      [made[0], words(en, first.signal)],
      [made[1], words(de, second.signal)]
    ])
    expect(events).toEqual([
      'window 1 made',
      'window 1 excludedFromShownWindowsMenu=true',
      'box (2 arguments)',
      'box closed',
      'window 1 destroyed',
      'window 2 made',
      'window 2 excludedFromShownWindowsMenu=true',
      'box (2 arguments)',
      'box closed',
      'window 2 destroyed'
    ])
    for (const w of made) {
      const { webPreferences, ...rest } = w.options
      expect(rest).toStrictEqual({ width: 400, height: 200, show: true, resizable: false, closable: false, minimizable: false, maximizable: false, fullscreenable: false })
      // The shared secure preferences and nothing else: no preload, sandboxed, isolated, no Node in the page.
      expect(webPreferences).toStrictEqual({ ...SECURE_WINDOW_WEB_PREFERENCES })
      expect(w.destroyed).toBe(1)
    }
  })

  it.each<[string, Box]>([
    [
      'throws',
      async () => {
        throw new Error('injected: the box could not open')
      }
    ],
    // A box that stands until its signal (Electron's, with a parent window, closes then).
    ['is closed by its signal', (...args) => new Promise((resolve) => (args[1] as { signal: AbortSignal }).signal.addEventListener('abort', () => resolve({ response: 0, checkboxChecked: false })))]
  ])('the box on macOS that %s: its window destroyed all the same, once, after the box', async (what, answer) => {
    const stop = new AbortController()
    const { env, made, events } = envOf({ process: processOf('darwin'), box: answer })
    const { box } = afterLockOf(env, 'update-service-deps-box-mac-end')
    const shown = box(stop.signal)
    if (what === 'throws') await expect(shown).rejects.toThrow('injected: the box could not open')
    else {
      await Promise.resolve()
      expect(made[0]!.destroyed, 'not before the box closed').toBe(0)
      stop.abort()
      await shown
    }
    expect(made).toHaveLength(1)
    expect(made[0]!.destroyed).toBe(1)
    expect(events.at(-1)).toBe('window 1 destroyed')
  })
})

describe('update-service-deps: the version this app runs as, and the keys (T6.3 sheet answer 4: fail closed)', () => {
  it('a version that parses: the embedded keys and that version, and no line', () => {
    expect(embeddedKeySet.keys.length).toBeGreaterThan(0) // the stand-in build embeds a key
    const deps = updateServiceDepsFor(envOf({ version: '0.1.66' }).env)(null)
    expect(deps.keys).toBe(embeddedKeySet.keys)
    expect(deps.runningVersion).toEqual(parseSemver('0.1.66'))
    expect(linesOf(VERSION_LINE)).toEqual([])
  })

  it.each(['', 'not-a-version', '1.2', '01.2.3'])('a version that does not parse (%j): no key, 0.0.0, one fixed line per build', (version) => {
    const depsFor = updateServiceDepsFor(envOf({ version }).env)
    const deps = depsFor(null)
    expect(deps.keys).toEqual([])
    expect(deps.runningVersion).toEqual(parseSemver('0.0.0'))
    expect(linesOf(VERSION_LINE)).toEqual(['']) // the reason alone: no version text, no field
    depsFor(null)
    expect(linesOf(VERSION_LINE)).toEqual(['', ''])
  })

  // T6.9 lens 3 note: the module never throws, so the start and the failure state both get their service; the line is
  // best-effort, as the glibc hook's is.
  it('a logger that throws on that line changes nothing: the deps are built, no key, 0.0.0', () => {
    vi.spyOn(log, 'warn').mockImplementation(() => {
      throw new Error('the log is gone')
    })
    const deps = updateServiceDepsFor(envOf({ version: 'not-a-version' }).env)(null)
    expect({ keys: deps.keys, runningVersion: deps.runningVersion }).toEqual({ keys: [], runningVersion: parseSemver('0.0.0') })
  })
})

// T6.3 review M-1, m-4 (fix round 1, F1): the runtime glibc (CF-50) is `process.report.getReport().header
// .glibcVersionRuntime`, a full diagnostic report built synchronously on the main thread. The hook never throws: a runtime
// with no report, no getReport function, a report that throws or a header without the field answers null (every update
// that names a Linux floor then refuses UPD-CANT-CHECK-LINUX-FLOOR) and writes one fixed app.log line by a closed reason,
// never the error's message. It reads once per process and keeps that answer, null included; the service still asks it
// once per import. The report's network part is left out for the call when the setting is a boolean, and put back in the
// same synchronous step, a throw included.
describe('update-service-deps: the runtime glibc on Linux (CF-50; T6.3 review M-1, m-4)', () => {
  /** Node's diagnostic report as far as the hook reads it: getReport answers what `answer` makes (or throws it), and
   *  records the excludeNetwork setting each call ran under. */
  function reportOf(answer: () => unknown, setting: { excludeNetwork?: unknown } = { excludeNetwork: false }) {
    const ranWith: unknown[] = []
    const report: { excludeNetwork?: unknown; getReport: () => unknown } = {
      ...setting,
      getReport: vi.fn(() => {
        ranWith.push(report.excludeNetwork)
        return answer()
      })
    }
    return { report, ranWith }
  }
  const linux = (report?: unknown): UpdateServiceEnv['process'] => ({
    platform: 'linux',
    getSystemVersion: () => '6.6.87',
    ...(report === undefined ? {} : { report })
  })
  const glibcOf = (proc: UpdateServiceEnv['process']) => updateServiceDepsFor(envOf({ process: proc }).env)(null).host.glibc
  const GLIBC_2_39 = () => ({ header: { glibcVersionRuntime: '2.39', glibcVersionCompiler: '2.28', osName: 'Linux' } })
  const failing = () => {
    throw new Error("EIO: i/o error, open '/proc/self/maps'")
  }

  it.each([false, true])('reads the header\u{2019}s glibc with the network part left out, and puts the setting (%s) back', (setting) => {
    const { report, ranWith } = reportOf(GLIBC_2_39, { excludeNetwork: setting })
    expect(glibcOf(linux(report))()).toBe('2.39')
    expect(ranWith).toEqual([true])
    expect(report.excludeNetwork).toBe(setting)
    expect(linesOf(GLIBC_LINE)).toEqual([])
  })

  it('reads once per process: later calls, of this build or a later one, answer the first answer without a report', () => {
    const { report } = reportOf(GLIBC_2_39)
    const depsFor = updateServiceDepsFor(envOf({ process: linux(report) }).env)
    const first = depsFor(layoutAt('update-service-deps-glibc')).host.glibc
    const later = depsFor(null).host.glibc // a second build (the one service's build tried again)
    expect([first(), first(), later()]).toEqual(['2.39', '2.39', '2.39'])
    expect(report.getReport).toHaveBeenCalledTimes(1)
  })

  it('keeps a null first answer too: a report that failed once is not built again, and the line is written once', () => {
    const { report } = reportOf(failing)
    const glibc = glibcOf(linux(report))
    expect([glibc(), glibc(), glibc()]).toEqual([null, null, null])
    expect(report.getReport).toHaveBeenCalledTimes(1)
    expect(linesOf(GLIBC_LINE)).toEqual([{ reason: 'report-threw' }])
  })

  it.each<[string, () => UpdateServiceEnv['process'], string]>([
    ['no process.report', () => linux(), 'no-report'],
    ['a process.report that is null', () => linux(null), 'no-report'],
    ['a getReport that is no function', () => linux({ excludeNetwork: false, getReport: 'not a function' }), 'no-get-report'],
    ['a getReport that throws', () => linux(reportOf(failing).report), 'report-threw'],
    ['a header without the field (no glibc: musl)', () => linux(reportOf(() => ({ header: { osName: 'Linux' } })).report), 'no-glibc-field'],
    ['a report without a header', () => linux(reportOf(() => ({})).report), 'no-glibc-field'],
    ['a field that is no string', () => linux(reportOf(() => ({ header: { glibcVersionRuntime: 2.39 } })).report), 'no-glibc-field'],
    ['an empty field', () => linux(reportOf(() => ({ header: { glibcVersionRuntime: '' } })).report), 'no-glibc-field']
  ])('%s: null, no throw, one fixed line by its reason and never the error\u{2019}s text', (_label, proc, reason) => {
    expect(glibcOf(proc())()).toBeNull()
    expect(linesOf(GLIBC_LINE)).toEqual([{ reason }])
    for (const line of readLogTail()) expect(line).not.toContain('i/o error')
  })

  it.each([false, true])('a getReport that throws: the setting (%s) is put back all the same', (setting) => {
    const { report, ranWith } = reportOf(failing, { excludeNetwork: setting })
    expect(glibcOf(linux(report))()).toBeNull()
    expect(ranWith).toEqual([true])
    expect(report.excludeNetwork).toBe(setting)
  })

  it.each<[string, { excludeNetwork?: unknown }]>([
    ['no setting', {}],
    ['a setting that is no boolean', { excludeNetwork: 'no' }]
  ])('a report with %s: the setting is never written, and the report is still read', (_label, setting) => {
    const { report, ranWith } = reportOf(GLIBC_2_39, setting)
    expect(glibcOf(linux(report))()).toBe('2.39')
    expect(ranWith).toEqual([setting.excludeNetwork])
    expect(Object.hasOwn(report, 'excludeNetwork')).toBe('excludeNetwork' in setting)
    expect(report.excludeNetwork).toBe(setting.excludeNetwork)
  })

  // A Linux leg only (CI's ubuntu runner): Node's own report, through the same hook. Electron's main process on Linux is
  // the fix round's probe (impl/p6/T6.3/fix/linux-probe.out).
  it.runIf(process.platform === 'linux')('this runtime\u{2019}s own report: a glibc version, and the setting as it was', () => {
    const real = process.report as unknown as { excludeNetwork?: unknown }
    const before = real.excludeNetwork
    expect(glibcOf({ platform: process.platform, getSystemVersion: () => '', report: process.report })()).toMatch(/^\d+\.\d+/)
    expect(real.excludeNetwork).toBe(before)
  })
})
