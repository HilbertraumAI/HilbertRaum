import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// #1024: the start's failure state exists only if `index.ts` runs `initBackend` through the runner that serves it
// (`runBackendStart`, main/backend-start.ts; its rows: tests/integration/backend-start-failure.test.ts). A plain
// `try { initBackend() } catch { log }` compiles, starts, and leaves the window with no handler again, so nothing else
// in the suite would notice. A source-text wiring pin, as for the other `index.ts` call sites
// (log-redact-wiring.test.ts, offline-tripwire-posture.test.ts): index.ts pulls in the whole Electron main process and
// cannot be imported under vitest. Each pin also runs over a mutated copy, which must fail it.
//
// What it holds, inside the `app.whenReady()` callback:
// - `initBackend` runs through `runBackendStart`, and nothing in the file calls it directly;
// - a start that failed installs the offline tripwire with a posture that always reads offline: `initBackend` installs
//   it as its last step but one (the update service's audit sink comes last, T6.10b), so a start that threw never did;
// - (review M-2) the protocol, the menu and the window start inside `runWindowStart`, whose rows are
//   tests/integration/window-start-failure.test.ts;
// - and, outside the callback (review L-3), the crash and rejection lines log `safeFailureForLog`.
//
// App-update T6.3 (F-14, W-82; docs/app-updates.md §3.5 "The service and its start", "Who picks the file"): the update
// service is built once per process, by one factory, inside `initBackend` right after the `Update keys` line and before
// the policy and the workspace's start, and its six channels are registered right after it on a narrow context written
// as an object literal, never `ctx`; the runner is handed the same factory for the failure state; and (fix round 1, F2)
// the service's dependencies are update-service-deps.ts's, handed Electron's `app`, `dialog`, `BrowserWindow` and
// `process`, and nothing else: index.ts adds no dependency of its own. What each dependency is (main's dialog, the host,
// the glibc hook, the readers, the fail-closed version) is tests/unit/update-service-deps.test.ts; what the channels do
// is updates-ipc.test.ts; the failure state's use of the factory, backend-start-failure.test.ts.
//
// App-update T6.10b (W-18, CF-59; rulings Q1 as amended in round 1 and Q2, Δ-105; docs/app-updates.md §8.6): the
// service's audit sink is set once, from index.ts, as initBackend's last statement, on the `updates` constant, handed
// `updateAuditHook(<the recorder>, () => workspaceAdmitsWork(workspace))` (services/updates/audit-hook.ts, whose rows are
// tests/unit/updates-audit-hook.test.ts): a start that throws never reaches it, so the failure state takes the service
// with no hook (the runner never sets one: backend-start-failure.test.ts). _Was:_ "sets no audit sink" (PR-6a).
//
// App-update T7.5a part A2 (docs/app-updates.md §5.7 "When an app confirms"; the owner's Q4; W5): the start
// confirmation's one call, at the main window's `ready-to-show`, after `show()`, on a start whose back end started, and
// inside a `try` (what the confirmation does is tests/integration/updates-confirm.test.ts). And (docs/app-updates.md
// §8.6; the orchestrator's Q1 and Q4) the hand-over of what the audit hook dropped, from the workspace IPC's `onUnlocked`
// after the quit closure's call (that order: tests/unit/shutdown.test.ts's #1002 row), under the same flag and inside a
// `try` (what the hand-over does is tests/integration/updates-service.test.ts).
//
// App-update T7.9 part A fix round (impl/p7/T7.9/A/review/disposition.md R-4; docs/app-updates.md §5.7 "`updates:status`'s
// PR-7b fields", rulings Q11): before the main window's page loads, on the same flag as the window-up call, main tells
// the update service that a confirmation comes, inside a `try` (what a status call then waits for is
// tests/integration/updates-service.test.ts's R-4 rows).

// #1146: where the data lies is read once in `initBackend`, from `locateDriveRoot`'s root and right after
// `resolvePaths`: before the first folder is made on the fallback root (a new app-data folder would hide a first start),
// and before the first statement that can throw, so the failure state words the right place. Main's texts take the place
// there, and the workspace IPC is handed the same facts for the window. What the facts are: data-place.test.ts; what the
// states carry: workspace-ipc.test.ts, backend-start-failure.test.ts.
// The question where to keep the data stands on the same moment: its service notes which folders are missing on the
// computer, so it is made before they are; the workspace IPC asks it, and the app's one ordinary exit lets it take the
// empty ones away again. What it asks and does: place-question.test.ts, prepare-drive-here.test.ts.

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

const indexSrc = stripComments(readFileSync(join(__dirname, '../../src/main/index.ts'), 'utf8'))

/** The `app.whenReady().then(` callback, up to the `activate` listener it registers last. */
function whenReady(src: string): string {
  const at = src.indexOf('app.whenReady().then(')
  const end = src.indexOf("app.on('activate'", at)
  return at === -1 || end === -1 ? '' : src.slice(at, end)
}

/** The argument text of the first `name(` call at or after `from`, or null. */
function callArgs(src: string, name: string, from = 0): { at: number; args: string } | null {
  const at = src.indexOf(`${name}(`, from)
  if (at === -1) return null
  let depth = 0
  for (let i = at + name.length; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')' && --depth === 0) return { at, args: src.slice(at + name.length + 1, i) }
  }
  return null
}

/** `initBackend` runs through the runner, and no direct call is left (its declaration aside). */
function startsThroughRunner(src: string): boolean {
  const run = callArgs(whenReady(src), 'runBackendStart')
  return run !== null && /^\s*initBackend\s*,/.test(run.args) && !/(?<!function\s+)\binitBackend\(\s*\)/.test(src)
}

/** After the runner, an `if` on its answer installs the tripwire with an always-offline posture, and only when
 *  `initBackend` did not get as far as installing it (final round: two guards log every remote connect twice). */
function failureInstallsTripwire(src: string): boolean {
  const body = whenReady(src)
  const run = body.match(/const\s+(\w+)\s*=\s*runBackendStart\(/)
  if (!run || run.index === undefined) return false
  const guard = body.indexOf(`if (${run[1]} && !offlineGuardInstalled())`, run.index)
  if (guard === -1) return false
  const tripwire = callArgs(body, 'assertOfflinePosture', guard)
  return tripwire !== null && /readPosture:\s*\(\)\s*=>\s*\(\{\s*offlineMode:\s*true\b/.test(tripwire.args)
}

/** #1024 review M-2: the steps after the back end (the protocol, the menu, the window) run inside `runWindowStart(`,
 *  which is handed the native error box and an exit that runs the emergency lock first. */
function windowStepsGuarded(src: string): boolean {
  const body = whenReady(src)
  const guard = callArgs(body, 'runWindowStart')
  if (!guard) return false
  const steps = ['installAppProtocol(', 'Menu.setApplicationMenu(', 'createWindow()']
  return (
    steps.every((s) => guard.args.includes(s)) &&
    steps.every((s) => body.split(s).length - 1 === 1) && // nowhere else in the callback
    /showErrorBox:\s*\([^)]*\)\s*=>\s*dialog\.showErrorBox\(/.test(guard.args) &&
    // the exit reaps what the back end started (the crash path's emergency lock) before it ends the app
    /exit:\s*\(code\)\s*=>\s*\{[\s\S]*?emergencyLock\(ctx\)[\s\S]*?app\.exit\(code\)/.test(guard.args)
  )
}

/** #1024 review L-3 (b): the crash and rejection lines log what `safeFailureForLog` keeps, never `String(…)` (a path,
 *  and a throw of its own for an object with no prototype, which skipped the emergency lock after it). */
function crashLinesContentFree(src: string): boolean {
  const crash = src.slice(src.indexOf("process.on('uncaughtException'"), src.indexOf("process.on('unhandledRejection'"))
  const rejection = src.slice(src.indexOf("process.on('unhandledRejection'"))
  return (
    /log\.error\('Uncaught exception',\s*safeFailureForLog\(err\)\)/.test(crash) &&
    /log\.warn\('Unhandled rejection',\s*safeFailureForLog\(reason\)\)/.test(rejection) &&
    !/String\((err|reason)\)/.test(crash + rejection.slice(0, rejection.indexOf('})') + 2))
  )
}

/** The body of `function initBackend(`, up to the next top-level function. */
function initBackendBody(src: string): string {
  const at = src.indexOf('\nfunction initBackend(')
  const end = src.indexOf('\nfunction ', at + 1)
  return at === -1 ? '' : src.slice(at, end === -1 ? undefined : end)
}

/** T6.3: the file's one `createUpdateService(` inside its one factory (`updateServiceFor = oneUpdateService(…)`, at module
 *  scope above initBackend); inside initBackend one call of the factory, after the Update keys line and before the
 *  policy and the workspace's start (record §3.5). */
function oneServiceInItsPlace(src: string): boolean {
  if (src.split('createUpdateService(').length - 1 !== 1 || src.split('oneUpdateService(').length - 1 !== 1) return false
  const factory = src.match(/\nconst updateServiceFor = oneUpdateService\(/)
  const initAt = src.indexOf('\nfunction initBackend(')
  if (!factory || factory.index === undefined || initAt === -1 || factory.index > initAt) return false
  const made = callArgs(src, 'oneUpdateService', factory.index)
  if (made === null || !made.args.includes('createUpdateService(')) return false
  const body = initBackendBody(src)
  const calls = [...body.matchAll(/\bupdateServiceFor\(/g)]
  if (calls.length !== 1) return false
  const at = calls[0]!.index!
  const keys = body.indexOf("log.info('Update keys'")
  return keys !== -1 && keys < at && ['loadPolicy(', 'workspace.init()'].every((s) => body.indexOf(s) > at)
}

/** T6.3: the file's one `registerUpdatesIpc(`, the statement right after the factory's call in initBackend, handed an
 *  object literal of the narrow context's four fields (never `ctx`) and that service. */
function channelsOnTheNarrowContext(src: string): boolean {
  if (src.split('registerUpdatesIpc(').length - 1 !== 1) return false
  const body = initBackendBody(src)
  const made = body.match(/const (\w+) = updateServiceFor\(paths\)\n\s*registerUpdatesIpc\(/)
  if (!made || made.index === undefined) return false
  const register = callArgs(body, 'registerUpdatesIpc', made.index)
  const literal = /^\{\s*trustedSenders,\s*paths,\s*isDev,\s*appVersion:\s*app\.getVersion\(\)\s*\},\s*(\w+)$/
  return register !== null && literal.exec(register.args.trim())?.[1] === made[1]
}

/** T7.5a part A2 (docs/app-updates.md §5.7 "When an app confirms"; the owner's Q4; W5): the start confirmation runs at
 *  window up, from the main window's `ready-to-show` right after `show()`, only when this start's back end started (a
 *  module flag set once, in the whenReady callback, from the runner's answer), through one function whose whole body
 *  is a `try` around the call, never awaited: a throw out of the handler would end the process at every start (the
 *  uncaughtException handler exits), and the call must never delay the show. */
function confirmsAtWindowUp(src: string): boolean {
  const fn = /\nfunction confirmUpdateAtWindowUp\(\): void \{\n\s*try \{\n\s*void updateServiceFor\(backendPaths\)\.confirmAtWindowUp\(\)\n\s*\} catch \((\w+)\) \{\n\s*log\.warn\('[^'\n]+', safeFailureForLog\(\1\)\)\n\s*\}\n\}\n/
  const ready = /mainWindow\.once\('ready-to-show', \(\) => \{\n\s*perfMark\('window_ready_to_show'\)\n\s*mainWindow\?\.show\(\)\n\s*if \(backendStarted\) confirmUpdateAtWindowUp\(\)\n\s*\}\)/
  const body = whenReady(src)
  const run = body.match(/const\s+(\w+)\s*=\s*runBackendStart\(/)
  // T7.9 part B (recorded; _Was:_ the statement without its line end): the whole statement, so the third start mode
  // (the runner's `{ olderThanDrive }` answer) can never count as a start whose back end started.
  const set = run === null || run.index === undefined ? -1 : body.indexOf(`\n  backendStarted = ${run[1]} === null\n`, run.index)
  return (
    src.split('.confirmAtWindowUp(').length - 1 === 1 &&
    fn.test(src) &&
    ready.test(src) &&
    [...src.matchAll(/\bconfirmUpdateAtWindowUp\(\)(?!:)/g)].length === 1 &&
    /\nlet backendStarted = false\n/.test(src) &&
    set !== -1 &&
    set < body.indexOf('runWindowStart(') &&
    [...src.matchAll(/\bbackendStarted\s*=(?!=)/g)].length === 2
  )
}

/** T7.9 part A fix round (R-4; docs/app-updates.md §5.7, rulings Q11): in `createWindow`, before its one
 *  `mainWindow.loadURL(`, a statement of the function's own (not inside a handler) tells the update service that a
 *  confirmation comes at window up, under the window-up call's flag ({@link confirmsAtWindowUp}), so the window's first
 *  status call, made once the page has loaded, waits for it. Through one function whose whole body is a `try` around the
 *  call: a throw there would stop the window from loading. */
function announcesConfirmationBeforeLoad(src: string): boolean {
  const fn = /\nfunction expectUpdateConfirmationAtWindowUp\(\): void \{\n\s*try \{\n\s*updateServiceFor\(backendPaths\)\.expectConfirmationAtWindowUp\(\)\n\s*\} catch \((\w+)\) \{\n\s*log\.warn\('[^'\n]+', safeFailureForLog\(\1\)\)\n\s*\}\n\}\n/
  const at = src.indexOf('\nfunction createWindow(')
  const end = src.indexOf('\nfunction ', at + 1)
  const body = at === -1 ? '' : src.slice(at, end === -1 ? undefined : end)
  const signal = body.indexOf('\n  if (backendStarted) expectUpdateConfirmationAtWindowUp()\n')
  const load = body.indexOf('mainWindow.loadURL(')
  return (
    src.split('.expectConfirmationAtWindowUp(').length - 1 === 1 &&
    fn.test(src) &&
    [...src.matchAll(/\bexpectUpdateConfirmationAtWindowUp\(\)(?!:)/g)].length === 1 &&
    body.split('mainWindow.loadURL(').length - 1 === 1 &&
    signal !== -1 &&
    signal < load
  )
}

/** T7.5a part A2 (docs/app-updates.md §8.6; the orchestrator's Q1, Q4): the one registration's `onUnlocked` hands the
 *  update service's kept audit events over (`workspaceUnlocked`) only on a start whose back end started (the window-up
 *  call's flag, {@link confirmsAtWindowUp}), through one function whose whole body is a `try` around the call: the hook
 *  runs inside the unlock's own `try` (registerWorkspaceIpc.ts), where a throw would turn an unlock that went through
 *  into a failed one. */
function handsOverAtUnlock(src: string): boolean {
  const fn = /\nfunction handOverUpdateAuditAtUnlock\(\): void \{\n\s*try \{\n\s*updateServiceFor\(backendPaths\)\.workspaceUnlocked\(\)\n\s*\} catch \((\w+)\) \{\n\s*log\.warn\('[^'\n]+', safeFailureForLog\(\1\)\)\n\s*\}\n\}\n/
  const register = callArgs(src, 'registerWorkspaceIpc')
  const hook = /\bonUnlocked: \(\) => \{\n\s*lifecycle\.onWorkspaceUnlocked\(\)\n\s*if \(backendStarted\) handOverUpdateAuditAtUnlock\(\)\n\s*\},/
  return (
    src.split('.workspaceUnlocked(').length - 1 === 1 &&
    fn.test(src) &&
    register !== null &&
    hook.test(register.args) &&
    [...src.matchAll(/\bhandOverUpdateAuditAtUnlock\(\)(?!:)/g)].length === 1
  )
}

/** T8.8a fix round 1, K10 (the owner's C22; docs/app-updates.md §6.10 "When it is offered"): on a start whose back end
 *  failed (the start-failure card), and never on the third start mode, main tells the update service so once, right
 *  after the runner's answer and before the window starts, so the card's first status read offers "Go back" on the
 *  confirmation of the running version alone (no hook runs in this process). Through one function whose whole body is a
 *  `try` around the call: a throw there would open no window. What the service then offers is updates-go-back.test.ts's
 *  go17 and go18; the card's button, UpdatesGoBack.test.tsx's "the start-failure card" rows. */
function tellsTheServiceTheStartFailed(src: string): boolean {
  const fn = /\nfunction tellUpdatesTheStartFailed\(\): void \{\n\s*try \{\n\s*updateServiceFor\(backendPaths\)\.startFailed\(\)\n\s*\} catch \((\w+)\) \{\n\s*log\.warn\('[^'\n]+', safeFailureForLog\(\1\)\)\n\s*\}\n\}\n/
  const body = whenReady(src)
  const run = body.match(/const\s+(\w+)\s*=\s*runBackendStart\(/)
  if (run === null || run.index === undefined) return false
  const answer = run[1]!
  // The statement right after the one that reads the third start mode from the same answer.
  const olderLine = `\n  olderThanDriveStart = ${answer} !== null && 'olderThanDrive' in ${answer}\n`
  const older = body.indexOf(olderLine, run.index)
  const next = older === -1 ? -1 : older + olderLine.length - 1
  return (
    src.split('.startFailed(').length - 1 === 1 &&
    fn.test(src) &&
    [...src.matchAll(/\btellUpdatesTheStartFailed\(\)(?!:)/g)].length === 1 &&
    next !== -1 &&
    body.startsWith(`\n  if (${answer} !== null && !('olderThanDrive' in ${answer})) tellUpdatesTheStartFailed()\n`, next) &&
    next < body.indexOf('runWindowStart(')
  )
}

/** T6.3 (W-82): the runner is handed the same factory, so a failed start gets the one service or builds it there. */
function runnerHandedTheFactory(src: string): boolean {
  const run = callArgs(whenReady(src), 'runBackendStart')
  return run !== null && /^\s*initBackend\s*,/.test(run.args) && /\bupdates:\s*updateServiceFor\s*\}\s*$/.test(run.args)
}

/** T6.3 fix round 1 (F2, review m-2): the service's dependencies are update-service-deps.ts's, made once at module scope
 *  from Electron's `app`, `dialog`, `BrowserWindow` and `process` and above the factory, which hands the service exactly
 *  what they build for the layout; index.ts names no dependency of its own (no dialog, no report, no reader, no
 *  appender, no node:fs object, no start hook: P7's start hook and the hand-off's dependencies are the deps module's,
 *  T7.1). The audit sink is T6.10b's: {@link auditSinkSetLast} (_Was:_ "and sets no audit sink (answer 3; T6.10b's,
 *  PR-6b)"). */
function serviceBuiltThroughTheDepsModule(src: string): boolean {
  const made = src.match(/\nconst updateServiceDeps = updateServiceDepsFor\(\{ app, dialog, BrowserWindow, process \}\)\n/)
  // T7.1 part A2 (rulings Q2, Q13): the factory's second argument is the hand-off's quit, the lifecycle's arm and then
  // its start. Part B (rulings Q2, Q8): that start is the guard-first quit over the current main window's guard (the
  // app's quit when no window is open), and the third argument is the hand-off's questions, asked through that guard and
  // re-tested on the doc-task manager's list; nothing of index.ts's own goes into the deps above. _Was:_ (part A2) the
  // second argument `handoffQuitFor(() => lifecycle, () => app.quit())` and no third; (T6.3) the factory's one argument.
  const factory = src.match(
    /\nconst updateServiceFor = oneUpdateService\(\n {2}\(layout\) => createUpdateService\(updateServiceDeps\(layout\)\),\n {2}handoffQuitFor\(\(\) => lifecycle, guardFirstQuit\(\{ guard: currentCloseGuard, quit: \(\) => app\.quit\(\) \}\)\),\n {2}handoffQuestionsFor\(\{ guard: currentCloseGuard, listActiveDocTasks: \(\) => ctx\?\.docTasks\?\.listActiveDocTasks\(\) \?\? \[\], log \}\)\n\)\n/
  )
  // T7.9 part B (rulings Q3; a recorded changed assertion): the one import from the deps module carries one more name,
  // the start's older-than-drive answer. _Was:_ /\nimport \{ updateServiceDepsFor \} from '\.\/update-service-deps'\n/
  // T8.1 (rulings Q7; a recorded changed assertion): one more name, the running bundle the manifests overlay's
  // drive-app test reads (F-28). _Was:_ /\nimport \{ olderThanDriveAtStart, updateServiceDepsFor \} from '\.\/update-service-deps'\n/
  return (
    /\nimport \{ olderThanDriveAtStart, runningBundle, updateServiceDepsFor \} from '\.\/update-service-deps'\n/.test(src) &&
    made?.index !== undefined &&
    factory?.index !== undefined &&
    made.index < factory.index &&
    src.split('updateServiceDepsFor(').length - 1 === 1 &&
    src.split('updateServiceDeps(').length - 1 === 1 &&
    !/\b(UpdateServiceDeps|chooseFile|showOpenDialog|getReport|getSystemVersion|readUpdatePolicy|readDriveRelease|rootApps|readKitSupport|appendUpdateLogLine|NODE_BUNDLE_FS|NODE_STAGING_FS|NODE_START_FS|startHook)\b/.test(src)
  )
}

/** T6.10b (W-18, CF-59; rulings Q1 as amended in round 1 and Q2, Δ-105): the file's one `setAuditHook(` is
 *  initBackend's last statement, on its own line after the recorder is made, called on the constant the factory's one
 *  call made (`updates`), and handed `updateAuditHook(<that recorder>, () => workspaceAdmitsWork(workspace))`: after
 *  every statement that can throw, so a start that throws never leaves a hook on the service the failure state takes;
 *  the event admitted as every workspace write is (AUD-02's predicate, read when the event fires), so it is dropped
 *  while the workspace is locked and while a lock tears down. */
function auditSinkSetLast(src: string): boolean {
  if (src.split('setAuditHook(').length - 1 !== 1) return false
  const body = initBackendBody(src)
  const service = body.match(/\n\s*const (\w+) = updateServiceFor\(paths\)\n/)
  const recorder = body.match(/\n\s*const (\w+) = createAuditRecorder\(/)
  if (!service || !recorder || recorder.index === undefined) return false
  const name = `${service[1]}.setAuditHook`
  const set = callArgs(body, name)
  if (set === null || set.at < recorder.index || !/\n\s*$/.test(body.slice(0, set.at))) return false
  const closing = set.at + name.length + 1 + set.args.length // the call's own ")"
  const hook = new RegExp(`^updateAuditHook\\(\\s*${recorder[1]}\\s*,\\s*\\(\\)\\s*=>\\s*workspaceAdmitsWork\\(\\s*workspace\\s*\\)\\s*\\)$`)
  return hook.test(set.args.trim()) && /^\s*\}\s*$/.test(body.slice(closing + 1))
}

/** #1146: in `initBackend`, the facts and main's place are the two statements read after `resolvePaths(` and before
 *  `olderThanDriveAtStart(` and `ensureWorkspaceDirs(`, from this start's root and layout, once in the file; and the one
 *  workspace registration is handed them. */
function readsTheDataPlaceFirst(src: string): boolean {
  const body = initBackendBody(src)
  const root = body.match(/\n\s*const (\w+) = locateDriveRoot\(/)
  const read = body.match(/\n\s*const dataPlace = dataPlaceAtStart\(\{ app, process \}, (\w+)\.root, paths\)\n\s*setMainDataPlace\(dataPlace\.place\)\n/)
  const register = callArgs(body, 'registerWorkspaceIpc')
  return (
    root !== null &&
    read?.index !== undefined &&
    read[1] === root[1] &&
    body.indexOf('const paths = resolvePaths(') < read.index &&
    ['olderThanDriveAtStart(', 'ensureWorkspaceDirs('].every((step) => body.indexOf(step) > read.index!) &&
    src.split('dataPlaceAtStart(').length - 1 === 1 &&
    src.split('setMainDataPlace(').length - 1 === 1 &&
    register !== null &&
    /\n\s*dataPlace,\n/.test(register.args)
  )
}

describe('wiring pin: index.ts reads where the data lies before it makes a folder, and hands it on (#1146)', () => {
  it('once, right after the layout, for main’s texts and for the states the window reads', () => {
    expect(readsTheDataPlaceFirst(indexSrc)).toBe(true)
    const statements = /\n\s*const dataPlace = dataPlaceAtStart\([^\n]*\n\s*setMainDataPlace\([^\n]*\n/
    const taken = indexSrc.match(statements)![0].trimEnd()
    // Controls: read after the folders are made ...
    const late = indexSrc.replace(statements, '\n').replace(/\n\s*ensureWorkspaceDirs\(paths\)/, (made) => `${made}${taken}`)
    expect(late).not.toBe(indexSrc)
    expect(readsTheDataPlaceFirst(late)).toBe(false)
    // ... main's texts not told ...
    const untold = indexSrc.replace(/\n\s*setMainDataPlace\([^\n]*/, '')
    expect(untold).not.toBe(indexSrc)
    expect(readsTheDataPlaceFirst(untold)).toBe(false)
    // ... and the window not told.
    const kept = indexSrc.replace(/\n\s*dataPlace,\n/, '\n')
    expect(kept).not.toBe(indexSrc)
    expect(readsTheDataPlaceFirst(kept)).toBe(false)
  })
})

/** #1146: the question's service is made once, right after main's place is set and before any folder is made, from the
 *  same facts; the workspace registration is handed it; and the lifecycle's exit tells it before the app ends. */
function asksForThePlace(src: string): boolean {
  const body = initBackendBody(src)
  const made = body.match(/\n\s*setMainDataPlace\([^\n]*\n\s*placeQuestion = placeQuestionAtStart\(\{ app, process \}, dataPlace, paths\)\n/)
  const register = callArgs(body, 'registerWorkspaceIpc')
  const lifecycle = callArgs(src, 'createAppLifecycleHandlers')
  return (
    made?.index !== undefined &&
    body.indexOf('ensureWorkspaceDirs(') > made.index &&
    src.split('placeQuestionAtStart(').length - 1 === 1 &&
    register !== null &&
    /\n\s*placeQuestion,\n/.test(register.args) &&
    lifecycle !== null &&
    /\n\s*exit: \(code\) => \{\s*placeQuestion\?\.tidyUp\(\)\s*app\.exit\(code\)\s*\},\n/.test(lifecycle.args)
  )
}

describe('wiring pin: index.ts makes the question where to keep the data, hands it on and tells it of the end (#1146)', () => {
  it('before the start makes a folder, for the workspace IPC and the one exit', () => {
    expect(asksForThePlace(indexSrc)).toBe(true)
    const statement = /\n\s*placeQuestion = placeQuestionAtStart\([^\n]*/
    const taken = indexSrc.match(statement)![0]
    // Controls: made after the folders (every one then reads as there before this start, and none is taken away again) ...
    const late = indexSrc.replace(statement, '').replace(/\n\s*ensureWorkspaceDirs\(paths\)/, (made) => `${made}${taken}`)
    expect(late).not.toBe(indexSrc)
    expect(asksForThePlace(late)).toBe(false)
    // ... not handed to the window ...
    const kept = indexSrc.replace(/\n\s*placeQuestion,\n/, '\n')
    expect(kept).not.toBe(indexSrc)
    expect(asksForThePlace(kept)).toBe(false)
    // ... and an exit that leaves the folders.
    const untold = indexSrc.replace(/\n\s*placeQuestion\?\.tidyUp\(\)[^\n]*/, '')
    expect(untold).not.toBe(indexSrc)
    expect(asksForThePlace(untold)).toBe(false)
  })
})

describe('wiring pin: index.ts builds the update service once and registers its channels on the narrow context (T6.3)', () => {
  it('one factory, called once in initBackend after the Update keys line and before the policy and the workspace start', () => {
    expect(oneServiceInItsPlace(indexSrc)).toBe(true)
    // Controls: the service built after the workspace's start (a start that throws there would have none) ...
    const late = indexSrc
      .replace(/\n(\s*)const updates = updateServiceFor\(paths\)\n/, '\n')
      .replace(/\n(\s*)workspace\.init\(\)\n/, '\n$1workspace.init()\n$1const updates = updateServiceFor(paths)\n')
    expect(late).not.toBe(indexSrc)
    expect(oneServiceInItsPlace(late)).toBe(false)
    // ... and a second service built for the failure state (its start step would run twice).
    const second = indexSrc.replace(/\bupdates:\s*updateServiceFor\b/, 'updates: oneUpdateService((layout) => createUpdateService(updateServiceDeps(layout)))')
    expect(second).not.toBe(indexSrc)
    expect(oneServiceInItsPlace(second)).toBe(false)
  })

  it('the six channels registered right after it, on an object literal of the narrow context, never ctx', () => {
    expect(channelsOnTheNarrowContext(indexSrc)).toBe(true)
    const full = indexSrc.replace(/registerUpdatesIpc\(\{[^}]*\}/, 'registerUpdatesIpc(ctx')
    expect(full).not.toBe(indexSrc)
    expect(channelsOnTheNarrowContext(full)).toBe(false)
    const later = indexSrc.replace(/(updateServiceFor\(paths\)\n)(\s*)registerUpdatesIpc\(/, '$1$2void 0\n$2registerUpdatesIpc(')
    expect(later).not.toBe(indexSrc)
    expect(channelsOnTheNarrowContext(later)).toBe(false)
  })

  it('the runner is handed the same factory for the failure state (W-82)', () => {
    expect(runnerHandedTheFactory(indexSrc)).toBe(true)
    const none = indexSrc.replace(/,\s*updates:\s*updateServiceFor\b/, '')
    expect(none).not.toBe(indexSrc)
    expect(runnerHandedTheFactory(none)).toBe(false)
  })

  it('the dependencies are update-service-deps.ts\u{2019}s, handed Electron\u{2019}s parts, and nothing else: no field of index.ts\u{2019}s own', () => {
    expect(serviceBuiltThroughTheDepsModule(indexSrc)).toBe(true)
    // Controls: a dependency written over in index.ts (the review's example: an appender that writes nothing) ...
    const over = indexSrc.replace('createUpdateService(updateServiceDeps(layout))', 'createUpdateService({ ...updateServiceDeps(layout), appendLog: () => false })')
    expect(over).not.toBe(indexSrc)
    expect(serviceBuiltThroughTheDepsModule(over)).toBe(false)
    // ... a P7 start hook added in index.ts ...
    const hook = indexSrc.replace('createUpdateService(updateServiceDeps(layout))', 'createUpdateService({ ...updateServiceDeps(layout), startHook: () => undefined })')
    expect(hook).not.toBe(indexSrc)
    expect(serviceBuiltThroughTheDepsModule(hook)).toBe(false)
    // ... a part of Electron that is not Electron's ...
    const stand = indexSrc.replace('updateServiceDepsFor({ app, dialog, BrowserWindow, process })', 'updateServiceDepsFor({ app, dialog, BrowserWindow: { fromWebContents: () => null }, process })')
    expect(stand).not.toBe(indexSrc)
    expect(serviceBuiltThroughTheDepsModule(stand)).toBe(false)
  })

  it('the audit sink is set once, as initBackend\u{2019}s last statement, on the updates constant, given updateAuditHook(audit, \u{2026}) (T6.10b, CF-59)', () => {
    expect(auditSinkSetLast(indexSrc)).toBe(true)
    const statement = /\n[ \t]*updates\.setAuditHook\([^\n]*\n/
    const line = indexSrc.match(statement)?.[0].trim()
    expect(line).toBeDefined()
    // Controls: the sink set before the channels are registered (before the recorder exists, and before steps that can
    // throw: the failure state would take a service with a hook) ...
    const early = indexSrc.replace(statement, '\n').replace(/(\n\s*)(registerUpdatesIpc\()/, `$1${line}$1$2`)
    expect(early).not.toBe(indexSrc)
    expect(auditSinkSetLast(early)).toBe(false)
    // ... set once more right after the channels (it stays last, but is set twice) ...
    const twice = indexSrc.replace(/(\n\s*)(registerUpdatesIpc\([^\n]*\n)/, `$1$2  ${line}\n`)
    expect(twice).not.toBe(indexSrc)
    expect(auditSinkSetLast(twice)).toBe(false)
    // ... a statement after it (it is no longer the last) ...
    const notLast = indexSrc.replace(statement, (s) => `${s}  void 0\n`)
    expect(notLast).not.toBe(indexSrc)
    expect(auditSinkSetLast(notLast)).toBe(false)
    // ... a hook that admits every event (it would write while locked) ...
    const always = indexSrc.replace(/\(\)\s*=>\s*workspaceAdmitsWork\(workspace\)\)\)/, '() => true))')
    expect(always).not.toBe(indexSrc)
    expect(auditSinkSetLast(always)).toBe(false)
    // ... and one that asks only whether the workspace is unlocked (it would write while a lock tears down, AUD-02).
    const bare = indexSrc.replace(/\(\)\s*=>\s*workspaceAdmitsWork\(workspace\)\)\)/, '() => workspace.isUnlocked()))')
    expect(bare).not.toBe(indexSrc)
    expect(auditSinkSetLast(bare)).toBe(false)
  })
})

describe('wiring pin: index.ts starts the back end through the failure-state runner (#1024)', () => {
  it('the protocol, the menu and the window start inside runWindowStart, with the error box and the exit (review M-2)', () => {
    expect(windowStepsGuarded(indexSrc)).toBe(true)
    // The control: the window started after the guard, as before the review, must fail the pin.
    const mutated = indexSrc.replace(/(\n\s*)createWindow\(\)\n/, '$1void 0\n') + '\ncreateWindow()\n'
    expect(mutated).not.toBe(indexSrc)
    expect(windowStepsGuarded(mutated)).toBe(false)
  })

  it('the start confirmation runs at window up, after show(), only on a start whose back end started, and can never throw out of the handler (T7.5a part A2, Q4, W5)', () => {
    expect(confirmsAtWindowUp(indexSrc)).toBe(true)
    // Controls: the call before show() (the show waits on it) ...
    const early = indexSrc.replace(/(\n\s*)(mainWindow\?\.show\(\))(\n\s*)(if \(backendStarted\) confirmUpdateAtWindowUp\(\))/, '$1$4$3$2')
    expect(early).not.toBe(indexSrc)
    expect(confirmsAtWindowUp(early)).toBe(false)
    // ... at every window up, a failed back end's included (Q4: such a start confirms nothing) ...
    const always = indexSrc.replace('if (backendStarted) confirmUpdateAtWindowUp()', 'confirmUpdateAtWindowUp()')
    expect(always).not.toBe(indexSrc)
    expect(confirmsAtWindowUp(always)).toBe(false)
    // ... a flag that does not read the runner's answer ...
    const unread = indexSrc.replace(/backendStarted = (\w+) === null/, 'backendStarted = true')
    expect(unread).not.toBe(indexSrc)
    expect(confirmsAtWindowUp(unread)).toBe(false)
    // ... and the call outside a try (a throw would end the process at every start).
    const bare = indexSrc.replace(/(\nfunction confirmUpdateAtWindowUp\(\): void \{\n)[\s\S]*?\n\}\n/, '$1  void updateServiceFor(backendPaths).confirmAtWindowUp()\n}\n')
    expect(bare).not.toBe(indexSrc)
    expect(confirmsAtWindowUp(bare)).toBe(false)
  })

  it('before the page loads, on the window-up call\u{2019}s flag, the update service hears that a confirmation comes, and that can never throw out (T7.9 part A fix round, R-4)', () => {
    expect(announcesConfirmationBeforeLoad(indexSrc)).toBe(true)
    const line = /\n {2}if \(backendStarted\) expectUpdateConfirmationAtWindowUp\(\)\n/
    // Controls: the signal after the page load starts (the page may ask before it) ...
    const late = indexSrc.replace(line, '\n').replace(/(\n {2}void mainWindow\.loadURL\([^\n]*\n)/, '$1  if (backendStarted) expectUpdateConfirmationAtWindowUp()\n')
    expect(late).not.toBe(indexSrc)
    expect(announcesConfirmationBeforeLoad(late)).toBe(false)
    // ... at every window, a failed back end's included (nothing would confirm, so every status call would wait) ...
    const always = indexSrc.replace('if (backendStarted) expectUpdateConfirmationAtWindowUp()', 'expectUpdateConfirmationAtWindowUp()')
    expect(always).not.toBe(indexSrc)
    expect(announcesConfirmationBeforeLoad(always)).toBe(false)
    // ... and the call outside a try (a throw would stop the window from loading).
    const bare = indexSrc.replace(/(\nfunction expectUpdateConfirmationAtWindowUp\(\): void \{\n)[\s\S]*?\n\}\n/, '$1  updateServiceFor(backendPaths).expectConfirmationAtWindowUp()\n}\n')
    expect(bare).not.toBe(indexSrc)
    expect(announcesConfirmationBeforeLoad(bare)).toBe(false)
  })

  it('the unlock hook hands the kept audit events over only on a start whose back end started, and can never throw into the unlock (T7.5a part A2, Q1, Q4)', () => {
    expect(handsOverAtUnlock(indexSrc)).toBe(true)
    // Controls: the hand-over at every unlock, a failed back end's included (Q4: no service call then) ...
    const always = indexSrc.replace('if (backendStarted) handOverUpdateAuditAtUnlock()', 'handOverUpdateAuditAtUnlock()')
    expect(always).not.toBe(indexSrc)
    expect(handsOverAtUnlock(always)).toBe(false)
    // ... and the call outside a try (a throw would fail an unlock that went through).
    const bare = indexSrc.replace(/(\nfunction handOverUpdateAuditAtUnlock\(\): void \{\n)[\s\S]*?\n\}\n/, '$1  updateServiceFor(backendPaths).workspaceUnlocked()\n}\n')
    expect(bare).not.toBe(indexSrc)
    expect(handsOverAtUnlock(bare)).toBe(false)
  })

  it('a start whose back end failed tells the update service, once, before the window starts, never on the third start mode, and can never throw out (T8.8a fix round 1, K10, C22)', () => {
    expect(tellsTheServiceTheStartFailed(indexSrc)).toBe(true)
    const line = /\n {2}if \(startFailure !== null && !\('olderThanDrive' in startFailure\)\) tellUpdatesTheStartFailed\(\)\n/
    // Controls: at every start, one whose back end started included (its hook decides the offer) ...
    const always = indexSrc.replace("if (startFailure !== null && !('olderThanDrive' in startFailure)) tellUpdatesTheStartFailed()", 'tellUpdatesTheStartFailed()')
    expect(always).not.toBe(indexSrc)
    expect(tellsTheServiceTheStartFailed(always)).toBe(false)
    // ... on the third start mode too (an app older than the drive offers nothing) ...
    const older = indexSrc.replace("if (startFailure !== null && !('olderThanDrive' in startFailure)) tellUpdatesTheStartFailed()", 'if (startFailure !== null) tellUpdatesTheStartFailed()')
    expect(older).not.toBe(indexSrc)
    expect(tellsTheServiceTheStartFailed(older)).toBe(false)
    // ... through the third mode's flag (B-4: the flag stays read by the close alone) ...
    const flag = indexSrc.replace("!('olderThanDrive' in startFailure)) tellUpdatesTheStartFailed()", '!olderThanDriveStart) tellUpdatesTheStartFailed()')
    expect(flag).not.toBe(indexSrc)
    expect(tellsTheServiceTheStartFailed(flag)).toBe(false)
    expect(thirdModeFlagged(flag)).toBe(false)
    // ... at the window's `ready-to-show` (the card's first status read may come before it) ...
    const late = indexSrc.replace(line, '\n').replace(/(\n\s*mainWindow\?\.show\(\)\n)/, "$1    if (startFailure !== null && !('olderThanDrive' in startFailure)) tellUpdatesTheStartFailed()\n")
    expect(late).not.toBe(indexSrc)
    expect(tellsTheServiceTheStartFailed(late)).toBe(false)
    // ... and the call outside a try (a throw would open no window).
    const bare = indexSrc.replace(/(\nfunction tellUpdatesTheStartFailed\(\): void \{\n)[\s\S]*?\n\}\n/, '$1  updateServiceFor(backendPaths).startFailed()\n}\n')
    expect(bare).not.toBe(indexSrc)
    expect(tellsTheServiceTheStartFailed(bare)).toBe(false)
  })

  it('the crash and rejection lines log safeFailureForLog, never String(…) (review L-3)', () => {
    expect(crashLinesContentFree(indexSrc)).toBe(true)
    const mutated = indexSrc.replace(/safeFailureForLog\(err\)/, 'String(err)')
    expect(mutated).not.toBe(indexSrc)
    expect(crashLinesContentFree(mutated)).toBe(false)
  })

  it('initBackend runs through runBackendStart, and nothing calls it directly', () => {
    expect(startsThroughRunner(indexSrc)).toBe(true)
    // The control: the pre-#1024 shape (a bare call in a try that only logs) must fail the pin.
    const mutated = indexSrc.replace(/runBackendStart\(\s*initBackend\s*,/, 'void (initBackend(), ')
    expect(mutated).not.toBe(indexSrc)
    expect(startsThroughRunner(mutated)).toBe(false)
  })

  it('a start that failed installs the offline tripwire, once, with a posture that reads offline', () => {
    expect(failureInstallsTripwire(indexSrc)).toBe(true)
    const mutated = indexSrc.replace(/offlineMode:\s*true\b/, 'offlineMode: false')
    expect(mutated).not.toBe(indexSrc)
    expect(failureInstallsTripwire(mutated)).toBe(false)
    const twice = indexSrc.replace(/ && !offlineGuardInstalled\(\)/, '')
    expect(twice).not.toBe(indexSrc)
    expect(failureInstallsTripwire(twice)).toBe(false)
  })
})

// ---- T7.9 part B (docs/app-updates.md §5.7 "Older than the drive"; T7.9 rulings Q3-Q7): the third start mode and the
// check's moments of main. What the runner does with the mode (the state, the channels, nothing written, an answer the
// tripwire's statement above takes and that leaves `backendStarted` false) is backend-start-failure.test.ts's; the
// service's check is updates-handoff.test.ts's; the unlock handler's call is workspace-ipc.test.ts's; the close's rule
// is shutdown.test.ts's.

/** The start's answer right after the drive is resolved and its root registered for redaction, before anything is made
 *  on the drive or the log file opens: one call of the deps module's `olderThanDriveAtStart` on Electron's `app` and
 *  `process` and the resolved layout, and on a "yes" initBackend returns the mode at once (record: "the start writes
 *  nothing: no ensureWorkspaceDirs, no workspace.init(), no startup or start-failed line, no app.log file, no probe";
 *  step (0) is the service's own, built by the runner from the same one answer). */
function thirdModeInItsPlace(src: string): boolean {
  if (src.split('olderThanDriveAtStart(').length - 1 !== 1) return false
  const body = initBackendBody(src)
  const check = body.match(/\n {2}const (\w+) = olderThanDriveAtStart\(\{ app, process \}, paths\)\n {2}if \(\1 !== null\) return \{ olderThanDrive: \1 \}\n/)
  if (check === null || check.index === undefined) return false
  const at = check.index
  const before = ['locateDriveRoot(', 'isMacCacheCopy(', 'resolvePaths(', 'backendPaths = paths', 'addLogRedactionRoots(']
  const after = ['ensureWorkspaceDirs(', 'initLogging(', 'reportCoreDumpLimit(', 'initPerf(', 'writeStartupLine(', 'updateServiceFor(', 'loadPolicy(', 'workspace.init()']
  return before.every((s) => body.indexOf(s) !== -1 && body.indexOf(s) < at) && after.every((s) => body.indexOf(s) > at)
}

/** main's two event moments (record "Later in a run": `second-instance` and `activate`): one function whose whole body
 *  is a `try` around the service's never-throwing check (a listener's throw would end the process), registered for
 *  both events in the whenReady callback, the `activate` one before the lifecycle's (the check comes before a window
 *  the click may open). No layout yet: no service to ask. */
function momentsCheckTheDrive(src: string): boolean {
  const fn = /\nfunction checkOlderThanDriveNow\(\): void \{\n\s*try \{\n\s*if \(backendPaths !== null\) updateServiceFor\(backendPaths\)\.checkOlderThanDrive\(\)\n\s*\} catch \((\w+)\) \{\n\s*log\.warn\('[^'\n]+', safeFailureForLog\(\1\)\)\n\s*\}\n\}\n/
  const ready = src.indexOf('app.whenReady().then(')
  const second = src.indexOf("\n  app.on('second-instance', checkOlderThanDriveNow)\n", ready)
  const activate = src.indexOf("\n  app.on('activate', checkOlderThanDriveNow)\n", ready)
  const lifecycleActivate = src.indexOf("\n  app.on('activate', lifecycle.onActivate)\n", ready)
  return fn.test(src) && ready !== -1 && second !== -1 && activate !== -1 && activate < lifecycleActivate && src.split('checkOlderThanDriveNow').length - 1 === 3
}

/** Q6: the close's reader of a kept "yes", the lifecycle's own dependency beside the cache copy's, with the state at
 *  the close (null with no context); the third start mode's flag first (fix round 1, B-4: no service is asked then),
 *  else the service through the one factory, only once a layout exists. _Was:_ the service only. */
function closeReadsTheKeptYes(src: string): boolean {
  const deps = callArgs(src, 'createAppLifecycleHandlers')
  return (
    deps !== null &&
    deps.args.includes(
      '\n  olderThanDriveClose: () => ({\n    olderThanDrive:\n      olderThanDriveStart || (backendPaths !== null && updateServiceFor(backendPaths).keptOlderThanDrive() !== null),\n    state: ctx?.workspace.getState().state ?? null\n  }),\n'
    )
  )
}

/** Fix round 1 (B-4): the third start mode kept as a module flag from the runner's answer, as the cache copy's start is:
 *  declared false, set once right after `backendStarted` from the same answer (the mode's object, never a failure), and
 *  read only by the close above. */
function thirdModeFlagged(src: string): boolean {
  return (
    src.includes('\nlet olderThanDriveStart = false\n') &&
    src.includes("\n  backendStarted = startFailure === null\n  olderThanDriveStart = startFailure !== null && 'olderThanDrive' in startFailure\n") &&
    src.split('olderThanDriveStart').length - 1 === 3
  )
}

/** Q7: the unlock handler's check is the one service's, handed to the workspace IPC with its other hooks. */
function unlockAsksTheService(src: string): boolean {
  const register = callArgs(src, 'registerWorkspaceIpc')
  return register !== null && /\n\s*olderThanDrive: updates\n\s*\}$/.test(register.args.trim())
}

describe('wiring pin: the older-than-drive answer at the start and main\u{2019}s moments (T7.9 part B)', () => {
  it('the start\u{2019}s answer comes right after the drive is resolved and registered for redaction, and a yes returns before anything is made', () => {
    expect(thirdModeInItsPlace(indexSrc)).toBe(true)
    const check = /\n {2}const (\w+) = olderThanDriveAtStart\(\{ app, process \}, paths\)\n {2}if \(\1 !== null\) return \{ olderThanDrive: \1 \}\n/
    // Controls: the answer after the workspace folders are made (the third mode would write them) ...
    const late = indexSrc
      .replace(check, '\n')
      .replace(/\n {2}ensureWorkspaceDirs\(paths\)\n/, '\n  ensureWorkspaceDirs(paths)\n  const older = olderThanDriveAtStart({ app, process }, paths)\n  if (older !== null) return { olderThanDrive: older }\n')
    expect(late).not.toBe(indexSrc)
    expect(thirdModeInItsPlace(late)).toBe(false)
    // ... a yes that goes on with the start ...
    const goesOn = indexSrc.replace(/\n {2}if \((\w+) !== null\) return \{ olderThanDrive: \1 \}\n/, '\n  void $1\n')
    expect(goesOn).not.toBe(indexSrc)
    expect(thirdModeInItsPlace(goesOn)).toBe(false)
    // ... and a second listing of the start's own (the start and step (0) would read the root apart).
    const twice = indexSrc.replace(/(\n {2}ensureWorkspaceDirs\(paths\)\n)/, '\n  void olderThanDriveAtStart({ app, process }, paths)$1')
    expect(twice).not.toBe(indexSrc)
    expect(thirdModeInItsPlace(twice)).toBe(false)
  })

  it('second-instance and activate ask the service to check the drive, before the Dock click\u{2019}s window, and can never throw out', () => {
    expect(momentsCheckTheDrive(indexSrc)).toBe(true)
    // Controls: the check after the lifecycle's activate (the click's window would open first) ...
    const late = indexSrc
      .replace("\n  app.on('activate', checkOlderThanDriveNow)\n", '\n')
      .replace("\n  app.on('activate', lifecycle.onActivate)\n", "\n  app.on('activate', lifecycle.onActivate)\n  app.on('activate', checkOlderThanDriveNow)\n")
    expect(late).not.toBe(indexSrc)
    expect(momentsCheckTheDrive(late)).toBe(false)
    // ... no check at second-instance ...
    const none = indexSrc.replace("\n  app.on('second-instance', checkOlderThanDriveNow)\n", '\n')
    expect(none).not.toBe(indexSrc)
    expect(momentsCheckTheDrive(none)).toBe(false)
    // ... and the call outside a try.
    const bare = indexSrc.replace(/(\nfunction checkOlderThanDriveNow\(\): void \{\n)[\s\S]*?\n\}\n/, '$1  if (backendPaths !== null) updateServiceFor(backendPaths).checkOlderThanDrive()\n}\n')
    expect(bare).not.toBe(indexSrc)
    expect(momentsCheckTheDrive(bare)).toBe(false)
  })

  it('the main window\u{2019}s close reads the kept yes with the state at the close (Q6), and the unlock handler asks the one service (Q7)', () => {
    expect(closeReadsTheKeptYes(indexSrc)).toBe(true)
    const stale = indexSrc.replace('updateServiceFor(backendPaths).keptOlderThanDrive() !== null', 'false')
    expect(stale).not.toBe(indexSrc)
    expect(closeReadsTheKeptYes(stale)).toBe(false)
    expect(unlockAsksTheService(indexSrc)).toBe(true)
    const none = indexSrc.replace(/,\n\s*olderThanDrive: updates\n/, '\n')
    expect(none).not.toBe(indexSrc)
    expect(unlockAsksTheService(none)).toBe(false)
  })

  // Fix round 1 (B-4; disposition B-4): in the third start mode main knows the run is older than the drive from the
  // runner's answer, so the close answers it with no service to ask (one that cannot be built would answer "no").
  it('the third start mode is a module flag from the runner\u{2019}s answer, and the close answers it before it asks the service (B-4)', () => {
    expect(thirdModeFlagged(indexSrc)).toBe(true)
    // Controls: the close that asks the service only ...
    const serviceOnly = indexSrc.replace('olderThanDriveStart || (backendPaths !== null && updateServiceFor(backendPaths).keptOlderThanDrive() !== null)', '(backendPaths !== null && updateServiceFor(backendPaths).keptOlderThanDrive() !== null)')
    expect(serviceOnly).not.toBe(indexSrc)
    expect(closeReadsTheKeptYes(serviceOnly)).toBe(false)
    expect(thirdModeFlagged(serviceOnly)).toBe(false)
    // ... a flag never set from the runner's answer ...
    const unset = indexSrc.replace("\n  olderThanDriveStart = startFailure !== null && 'olderThanDrive' in startFailure\n", '\n')
    expect(unset).not.toBe(indexSrc)
    expect(thirdModeFlagged(unset)).toBe(false)
    // ... and one set on any answer that is not null (a failed start would quit at the close as an older run does).
    const anyAnswer = indexSrc.replace("olderThanDriveStart = startFailure !== null && 'olderThanDrive' in startFailure", 'olderThanDriveStart = startFailure !== null')
    expect(anyAnswer).not.toBe(indexSrc)
    expect(thirdModeFlagged(anyAnswer)).toBe(false)
  })
})

/** App-update T8.5a (record §6.6 "The lookup", "The start's cleanup"; §6.5 "When the offer stands"): right after
 *  `recoverEngineSwaps(paths.rootPath, bundledManifestsDir, …)` and before the start reads the engine (the GPU probe it
 *  builds first), main hands the program resolvers the app's own bundle, the offer its running version, and starts the
 *  cleanup of the running pin's stages on the same root and bundle. Without the bundle every resolver reads release 1's
 *  `<os>/` alone, and a pin folder an update installed is never run. */
function startsEnginePins(src: string): boolean {
  const recover = callArgs(src, 'recoverEngineSwaps')
  if (recover === null || !/^\s*paths\.rootPath\s*,\s*bundledManifestsDir\s*,/.test(recover.args)) return false
  const end = src.indexOf('createCachedGpuProbe(', recover.at)
  if (end === -1) return false
  const between = src.slice(recover.at, end)
  const bundle = callArgs(between, 'setEnginePinBundle')
  const version = callArgs(between, 'setEngineOfferRunningVersion')
  const cleanup = callArgs(between, 'startEngineStageCleanup')
  return (
    bundle?.args.trim() === 'bundledManifestsDir' &&
    version?.args.trim() === 'app.getVersion()' &&
    /^\s*\{\s*rootPath:\s*paths\.rootPath\s*,\s*bundledDir:\s*bundledManifestsDir\s*\}\s*$/.test(cleanup?.args ?? '')
  )
}

describe('wiring pin: index.ts starts the engine pin folders beside the engine swap recovery (T8.5a)', () => {
  it('the bundle for the lookup, the running version for the offer and the start\u{2019}s cleanup, before the engine is read', () => {
    expect(startsEnginePins(indexSrc)).toBe(true)
    // Controls: no bundle for the lookup (every resolver reads release 1's folder) ...
    const noBundle = indexSrc.replace('setEnginePinBundle(bundledManifestsDir)', 'void 0')
    expect(noBundle).not.toBe(indexSrc)
    expect(startsEnginePins(noBundle)).toBe(false)
    // ... the cleanup on another bundle ...
    const otherBundle = indexSrc.replace('startEngineStageCleanup({ rootPath: paths.rootPath, bundledDir: bundledManifestsDir })', 'startEngineStageCleanup({ rootPath: paths.rootPath, bundledDir: null })')
    expect(otherBundle).not.toBe(indexSrc)
    expect(startsEnginePins(otherBundle)).toBe(false)
    // ... and the three after the start has read the engine.
    const late = indexSrc.replace(/(\n {2}setEnginePinBundle\(bundledManifestsDir\)\n)/, '\n').replace(/(\n\s*const gpuProbe = createCachedGpuProbe\(\)\n)/, '$1  setEnginePinBundle(bundledManifestsDir)\n')
    expect(late).not.toBe(indexSrc)
    expect(startsEnginePins(late)).toBe(false)
  })
})
