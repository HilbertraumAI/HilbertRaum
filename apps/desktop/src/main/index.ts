import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, powerMonitor, session, shell } from 'electron'
import { existsSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolvePaths, ensureWorkspaceDirs, locateDriveRoot, isMacCacheCopy, type ResolvedPaths } from './services/workspace'
import { oneUpdateService, runBackendStart, runWindowStart, type OlderThanDriveStart } from './backend-start'
import { olderThanDriveAtStart, runningBundle, updateServiceDepsFor } from './update-service-deps'
import { safeFailureForLog } from './services/failure-for-log'
import { applyUiLanguageSetting, initMainI18n, setMainDataPlace, tMain } from './services/i18n'
import { dataPlaceAtStart } from './services/data-place'
import { placeQuestionAtStart, type PlaceQuestionService } from './services/place-question'
import { healEngineLoadState, startEngineCheck } from './services/engine-health'
import { recoverEngineSwaps } from './services/runtime-download'
import { setEnginePinBundle, startEngineStageCleanup } from './services/engine-pins'
import { setEngineOfferRunningVersion } from './services/engine-offer'
import { onEngineProblemsChanged } from './services/runtime/engine-load'
import { createExternalOpener } from './external-open'
import { createMainWindowCloseGuard, guardFirstQuit, handoffQuestionsFor, holdQueueOnQuit, trackQuitRequests, type CloseGuard } from './close-guard'
import { installPermissionRequestHandler, installPermissionCheckHandler } from './services/permissions'
import { installNavigationGuard } from './services/navigation-guard'
import { appPageUrl, createMainWindowNavigationPredicate, devRendererUrl } from './app-protocol'
import { installAppProtocol, registerAppSchemePrivileges } from './install-app-protocol'
import { appMenuTemplate, mainWindowMenuBar } from './app-menu'
import {
  NO_PROXY_SWITCH,
  SECURE_WINDOW_WEB_PREFERENCES,
  buildCsp,
  createWindowOpenPolicy,
  devToolsAllowed,
  disableSpellCheckerDownloads
} from './window-security'
import { setStampAppVersion } from './services/db'
import { getSettings } from './services/settings'
import { contextWindowOrNextLaunch } from './services/chat'
import { loadPolicy, currentPolicyStatus, isCommercialPolicy } from './services/policy'
import { vaultPathsFrom, workspaceAdmitsWork, WorkspaceController } from './services/workspace-vault'
import { assertOfflinePosture, offlineGuardInstalled } from './services/offlineGuard'
import { initLogging, log, usesPlaintextLog } from './services/logging'
import { addLogRedactionRoots, currentAccountNames, setLogRedactionRoots } from './services/log-redact'
import { initPerf, perfMark, perfMs } from './services/perf'
import { createTrustedSenders } from './ipc/guarded-handle'
import { registerCoreIpc } from './ipc/registerCoreIpc'
import { logStampFailures, registerWorkspaceIpc } from './ipc/registerWorkspaceIpc'
import { maybeAutoStartActiveModel, registerModelIpc } from './ipc/registerModelIpc'
import { registerChatIpc } from './ipc/registerChatIpc'
import { endWorkOnModelStop } from './ipc/model-stop'
import { registerDocsIpc } from './ipc/registerDocsIpc'
import { registerCollectionsIpc } from './ipc/registerCollectionsIpc'
import { registerZimIpc } from './ipc/registerZimIpc'
import { notifyKnowledgePacksChanged } from './ipc/packs-notify'
import { ZimService } from './services/zim'
import { cleanupZimTransients, zimTransientDir } from './services/zim/transients'
import { startKnowledgePackSession } from './services/zim/session'
import { registerEvidenceReviewsIpc } from './ipc/registerEvidenceReviewsIpc'
import { registerSkillsIpc } from './ipc/registerSkillsIpc'
import { registerBuiltinSkillAnalysisHandlers } from './services/skills/analysis'
import { registerDocTasksIpc } from './ipc/registerDocTasksIpc'
import { DocTaskManager } from './services/doctasks'
import { documentsDir } from './services/ingestion'
import { createPlaintextOps } from './services/ingestion/plaintext-ops'
import { isChatStreaming } from './ipc/inflight'
import { registerDictationIpc } from './ipc/registerDictationIpc'
import { registerImagesIpc } from './ipc/registerImagesIpc'
import {
  createVisionRuntimeFromContext,
  getVisionStatus,
  VisionService
} from './services/vision'
import { registerTranslateIpc } from './ipc/registerTranslateIpc'
import { TranslateJobService } from './services/translation/jobs'
import { createLocalApiServer, maybeStartLocalApi } from './services/local-api/lifecycle'
import { registerDownloadIpc } from './ipc/registerDownloadIpc'
import { registerEngineIpc } from './ipc/registerEngineIpc'
import { rearmWhenChatEngineHeals } from './ipc/engine-recheck'
import { registerRagIpc } from './ipc/registerRagIpc'
import {
  registerBenchmarkIpc,
  observeAnswerSpeed,
  prepareFirstBenchmark,
  scheduleFirstBenchmark
} from './ipc/registerBenchmarkIpc'
import { notifyPerformanceChanged } from './ipc/performance-notify'
import { setAnswerSpeedObserver } from './ipc/chat-stream'
import { machineKey } from './services/performance'
import { detectSystem } from './services/benchmark'
import {
  cardIsShared,
  createPendingModelSwitchCounter,
  createRerankerCallbacks,
  createTranslationHeadroom
} from './services/rag/device-posture'
import { registerAuditIpc } from './ipc/registerAuditIpc'
import { registerLocalApiIpc } from './ipc/registerLocalApiIpc'
import { registerUpdatesIpc } from './ipc/registerUpdatesIpc'
import { createAuditRecorder } from './services/audit'
import { RuntimeManager, type RuntimeStartOptions } from './services/runtime'
import { occupiedLaneForDocTask } from './services/runtime/occupancy'
import {
  createGpuCrashAutoFallback,
  createSelectingRuntimeFactory,
  createSpeculativeCrashAutoFallback,
  createCpuCrashAutoRestart
} from './services/runtime/factory'
import { createGpuFailureRecorder } from './services/runtime/gpu-failure'
import { killRegisteredSidecarChildren } from './services/runtime/sidecar'
import { createCachedGpuProbe } from './services/runtime/gpu'
import { EVENTS, IPC } from '../shared/ipc'
import type { AppSettings } from '../shared/types'
import { rasterizePdfWithHiddenWindow } from './services/ocr/rasterizer'
import { resolveBundledManifestsDir, resolveManifestSources, setManifestAppVersion } from './services/models'
import { isDriveApp } from './services/updates/handoff'
import { writeStartupLine } from './services/updates/update-log'
import { driveDefinitionsStep } from './services/updates/drive-definitions'
import { embeddedKeySet } from './services/updates/keys'
import { createUpdateService } from './services/updates/service'
import { updateAuditHook } from './services/updates/audit-hook'
import { createModelStartCheck } from './services/model-start-check'
import { resolveAppSkillsDir, resolveUserSkillsDir } from './services/drive'
import { createSkillRegistry } from './services/skills/registry'
import {
  afterModelInstalled,
  composeServices,
  composeTranslator,
  probeOcrEngine,
  shouldReplaceTranslator
} from './services/compose-services'
import {
  initBinaryVerification,
  setBinaryVerificationPosture,
  REFUSE_HASHLESS_MARKERS_ON_COMMERCIAL_DRIVES
} from './services/binary-verifier'
import { createAppLifecycleHandlers, emergencyLock, handoffQuitFor, performShutdown } from './shutdown'
import { limitCoreDumps, reportCoreDumpLimit } from './services/core-dump-filter'
import type { AppContext } from './services/context'

// HilbertRaum — Electron main process (the "backend").
// Security posture (spec §3.5): context isolation on, node integration off,
// sandboxed renderer, and NO network code in the core path.

// #982: on Linux a crash of this process must not write its memory, the workspace key included, into a crash file.
// The first statement, at module scope: every child started later (the sidecars) inherits the filter, and nothing
// secret exists yet. Every other platform: a no-op. Logging does not exist yet, so `initBackend` reports a refusal.
const coreDumpLimit = limitCoreDumps({ platform: process.platform, writeFile: writeFileSync })

// App-update T2.2 (F-10): every database open stamps `last_writer` with this app's version, so it is set here, before
// anything can open one (the plaintext workspace opens inside `workspace.init()`). Until it is set an open writes none.
setStampAppVersion(app.getVersion())

// The main bundle is ESM (out/main/index.mjs) — `__dirname` doesn't exist. Reconstruct it
// from import.meta.url (the fileURLToPath idiom already used across the test suite).
const __dirname = dirname(fileURLToPath(import.meta.url))

const isDev = !app.isPackaged

// #208: dev runs used to share the packaged app's PRODUCTION workspace — `npm run dev`
// resolved the same userData fallback as every portable exe, so a dev build and a release
// operated on one real vault (mixed-version access is exactly the window the destroyed
// vault of issue #208 sat in). Give dev its own suffix BEFORE anything derives paths from
// userData. Prepared drives (HILBERTRAUM_DRIVE_ROOT / exe-adjacent drive detection) are
// unaffected — this only moves the no-drive fallback. Existing dev workspaces stay on
// disk under the unsuffixed path (CHANGELOG notes the move).
if (isDev) app.setPath('userData', `${app.getPath('userData')}-dev`)

// #975: what Diagnostics shows and Copy / Save log hand out names these folders by placeholder (`<app-data>`, …) and
// this computer's account as `<user>` (services/log-redact.ts). Registered here, before anything in the start can log
// or fail; the drive root is added once `resolvePaths` has found it (initBackend). The log at rest keeps the paths.
setLogRedactionRoots({
  appData: app.getPath('userData'),
  home: homedir(),
  temp: tmpdir(),
  app: [dirname(app.getPath('exe')), process.resourcesPath, app.getAppPath()],
  account: currentAccountNames()
})

// #208: refuse to run a second instance on the same userData. Two live instances destroy
// an encrypted vault: the second one's startup crash-sweep random-overwrites the first
// one's plaintext working DB in place (on Windows the overwrite passes SQLite's share
// modes while the unlink fails, so the noise keeps the file's name), the first instance
// notices nothing, and its lock-on-quit encrypts the noise over the good `.enc`. The lock
// is scoped to userData, so every portable release build AND dev (with its own suffix)
// contend correctly; it must be taken BEFORE app-ready, ahead of initBackend()'s
// workspace.init() sweep. The primary instance surfaces the attempt by focusing its
// window (the standard single-instance UX).
const isPrimaryInstance = app.requestSingleInstanceLock()
if (!isPrimaryInstance) {
  app.exit(0)
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    } else if (app.isReady()) {
      // #910: no main window — macOS after the red button, or a quit teardown on any OS. The Dock
      // click's path brings the window back, and opens none once a quit has begun (`onActivate`).
      // Electron emits `second-instance` only after `ready` (its docs guarantee it); the check only keeps
      // `createWindow` from ever running before `ready`, when no window can be made.
      lifecycle.onActivate()
    }
  })
}

// Re-hash sidecar binaries before spawn (vuln-scan B): enforce in packaged builds, skip in
// dev. Set once here so every spawn seam (chat/embedder/reranker/vision sidecars, the GPU
// probe, whisper-cli) shares one decision.
initBinaryVerification(isDev)

// #560: the app's pages are served from `hilbertraum://app/` (app-protocol.ts), not `file://`.
// Electron accepts scheme privileges only before `ready`; the handler is installed in whenReady.
registerAppSchemePrivileges()

// #567: two requests the browser engine makes on its own, which neither the CSP nor the offline
// tripwire sees — the WPAD proxy lookup and the spell checker's dictionary download
// (window-security.ts). Both before `ready`: the switch is read when the network context is
// created, and `session-created` reaches every session, the default one before the whenReady
// callback runs (measured).
app.commandLine.appendSwitch(NO_PROXY_SWITCH)
app.on('session-created', disableSpellCheckerDownloads)

let mainWindow: BrowserWindow | null = null
// WebContents ids allowed to invoke `handle` channels (#252): the main window's, added in
// createWindow. The OCR rasterizer window only `send`s and the print window has no preload.
const trustedSenders = createTrustedSenders()
let ctx: AppContext | null = null
// #1024: the drive layout `initBackend` resolved, kept for a start that throws after it: the failure state's context
// carries it (`backend-start.ts`), for the update plan's channels to find the drive.
let backendPaths: ResolvedPaths | null = null
// App-update T7.5a part A2 (docs/app-updates.md §5.7 "When an app confirms"; the owner's Q4): this start's back end
// started (the runner answered no failure). Set once in the whenReady callback from the runner's answer; read at the
// main window's `ready-to-show` and by the workspace IPC's unlock hook: a start whose back end failed confirms nothing
// and hands no kept audit event over.
let backendStarted = false
// App-update T6.12 (F-21, W-58; docs/app-updates.md §3.6 "The macOS notice's values"): this start is a Mac copy run from
// the start file's cache folder with no drive root. Decided once in `initBackend`; read by the gate's states (the
// workspace IPC's hooks) and by the main window's close (the lifecycle below). Nothing is written for it.
let macCacheCopyStart = false
// #1146: the question where to keep the data, on a start where it can come up (services/place-question.ts). Made once in
// `initBackend`; asked by the workspace IPC, and told of the app's end by the lifecycle below.
let placeQuestion: PlaceQuestionService | null = null
// App-update T7.9 part B, fix round 1 (B-4; docs/app-updates.md §5.7 "The third start mode"): this start answered older
// than the drive (the runner's answer carried the mode). Set once in the whenReady callback from that answer, as
// `backendStarted` is; read by the main window's close (the lifecycle below) before the update service is asked, so the
// close quits on that fact even when the service cannot be built.
let olderThanDriveStart = false

// App-update W-4 (F-14; docs/app-updates.md §3.5 "Who picks the file", "The service and its start"): what the update
// service is handed (update-service-deps.ts: main's own dialog, this computer and its runtime glibc, the clock, the
// drive's readers, the update.log appender, node:fs, and the embedded keys, none when this app's version does not
// parse), made once here from Electron's parts, so the glibc hook in it reads once per process. Nothing is added to it
// here: no start hook (P7). The audit sink is set on the service itself, as initBackend's last statement (T6.10b).
const updateServiceDeps = updateServiceDepsFor({ app, dialog, BrowserWindow, process })

// App-update T7.1 part B (rulings Q2): each main window's close guard (made in createWindow), so the update's questions
// and its quit find the current window's guard when they are called.
const closeGuards = new WeakMap<BrowserWindow, CloseGuard>()
const currentCloseGuard = (): CloseGuard | null => (mainWindow === null ? null : (closeGuards.get(mainWindow) ?? null))

// App-update W-82 (record §3.5 "The service and its start"): the process's one update service. initBackend builds it,
// start step included, right after the Update keys line; the failure state gets that one, or builds it when the start
// threw before that (backend-start.ts's oneUpdateService). App-update T7.1 part A2 (rulings Q2, Q13): the hand-off's quit
// is set on it as it is built, so both start states hold it; it hands the armed hand-off to the lifecycle (made below,
// resolved at the call), then starts the quit. Part B (rulings Q2, Q8): that start is the guard-first quit (the current
// window's close through its guard as a quit-started close, whose Keep open calls the held hand-off off; no window: the
// app's quit), and #935's question, #888's save and the re-test at confirm are set with it (close-guard.ts's
// handoffQuestionsFor: through the current window's guard, none: aborted; the re-test on the doc-task manager's list).
const updateServiceFor = oneUpdateService(
  (layout) => createUpdateService(updateServiceDeps(layout)),
  handoffQuitFor(() => lifecycle, guardFirstQuit({ guard: currentCloseGuard, quit: () => app.quit() })),
  handoffQuestionsFor({ guard: currentCloseGuard, listActiveDocTasks: () => ctx?.docTasks?.listActiveDocTasks() ?? [], log })
)

// The three model resolvers + the four availability-driven service selectors that used to
// live inline here were extracted (M-A3): `resolveModelByRole` (services/resolve-model.ts)
// collapses the embeddings/reranker/transcriber resolvers; `composeServices`
// (services/compose-services.ts) builds the embedder/reranker/transcriber/OCR bundle.

// Resolve the workspace/drive layout, open the database, and register IPC.
// Runs once at startup, before the window loads.
function initBackend(): OlderThanDriveStart | void {
  // A buyer who double-clicks the portable .exe / .app DIRECTLY (bypassing the
  // launcher) gets no HILBERTRAUM_DRIVE_ROOT — detect the drive from the app's own location so
  // they still land on the drive's (possibly encrypted) workspace, not a silent fresh
  // app-data one. PORTABLE_EXECUTABLE_DIR is set by the electron-builder portable target
  // (the exe extracts itself to a temp dir, so execPath alone would miss the drive), and
  // APPIMAGE by a Linux AppImage (it runs from a FUSE mount). An empty override counts as unset.
  const driveRoot = locateDriveRoot({
    envOverride: process.env.HILBERTRAUM_DRIVE_ROOT,
    portableExeDir: process.env.PORTABLE_EXECUTABLE_DIR,
    appImagePath: process.env.APPIMAGE,
    appImageDir: process.env.APPDIR,
    exePath: app.getPath('exe')
  })
  // App-update T6.12: decided from that answer before anything is made on the fallback root; the start goes on as on any
  // root that is no prepared drive, so the notice's second button needs no restart.
  macCacheCopyStart = isMacCacheCopy({
    platform: process.platform,
    driveRoot: driveRoot.root,
    exePath: app.getPath('exe'),
    home: homedir()
  })
  const paths = resolvePaths({
    envRoot: driveRoot.root,
    fallbackRoot: app.getPath('userData')
  })
  backendPaths = paths
  // #1146: where the data lies, for every text that names the place: read here, before anything is made on the fallback
  // root or can throw. Main's own texts take it now, so a start that fails further down names the right place too.
  const dataPlace = dataPlaceAtStart({ app, process }, driveRoot.root, paths)
  setMainDataPlace(dataPlace.place)
  // The same moment for the question at the first start: it notes which folders on the computer are not there yet, so the
  // ones this start makes can be taken away again when the user keeps the data on the drive.
  placeQuestion = placeQuestionAtStart({ app, process }, dataPlace, paths)
  // #975: the drive root joins the roots registered at the top of this module, before anything here touches the drive.
  addLogRedactionRoots({ driveRoot: paths.rootPath })
  // App-update T7.9 part B (docs/app-updates.md §5.7 "Older than the drive"): the start's older-than-drive answer, the
  // deps module's one listing of a prepared drive's root (the service's step (0) takes the same answer). On a "yes" the
  // start writes nothing: the third start mode returns at once, and the runner registers the failure state's channels
  // with the mode's state (backend-start.ts).
  const older = olderThanDriveAtStart({ app, process }, paths)
  if (older !== null) return { olderThanDrive: older }
  ensureWorkspaceDirs(paths)
  initLogging(paths.logsPath)
  // #982: the core dump filter ran before logging existed (`initLogging` starts an empty buffer); a refusal is
  // recorded here, once, by its errno code.
  reportCoreDumpLimit(coreDumpLimit, log)
  // Perf marks (opt-in, HILBERTRAUM_PERF_LOG=1) land beside app.log; buffered marks
  // (app_ready) flush here. See services/perf.ts for the content rules.
  initPerf(paths.logsPath)
  log.info('Workspace resolved', {
    root: paths.rootPath,
    preparedDrive: paths.isPreparedDrive,
    detectedFromAppLocation: !driveRoot.fromOverride && driveRoot.root !== undefined
  })
  // #842: the app's own copy of the manifests, never the launcher's override: the engine pins (the update log's
  // startup line below, the engine steps further down), and the OCR installer's second list (per file, #841).
  const bundledManifestsDir = resolveBundledManifestsDir({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath()
  })
  // App-update W-14 (F-11): one startup line in a prepared drive's `updates/update.log` (the app version, the engine
  // pins, the drive-release record, the drive format, the SQLite version). Here: after logging exists, so a skip is
  // reported, and before the policy and the workspace's start, so a start that throws there leaves this line and the
  // failed-start line. It never throws; a read-only or full drive only skips it. The perf mark times it (R3).
  const updateLogT0 = performance.now()
  writeStartupLine(paths, { appVersion: app.getVersion(), bundledManifestsDir })
  perfMark('update_log_startup', { ms: perfMs(updateLogT0) })
  // App-update W-1 (F-3): how many update keys this build embeds, and whether keys.json's set read (one that does not
  // embeds none, so every update file answers "not available"). A count and a flag only: never a key or an id. This use
  // also keeps the key set in the main bundle, where the release guard looks for it (docs/app-updates.md §2.7).
  log.info('Update keys', { count: embeddedKeySet.keys.length, valid: embeddedKeySet.valid })
  // App-update W-4, W-82 (F-14; record §3.5 "The service and its start"): the process's one update service, its start
  // step run now, before the policy and the workspace's start, so a start that throws there keeps it for the failure
  // state; and its five channels, callable while locked, on their narrow context (never `ctx`).
  const updates = updateServiceFor(paths)
  registerUpdatesIpc({ trustedSenders, paths, isDev, appVersion: app.getVersion() }, updates)

  // The workspace controller owns the DB lifecycle. In plaintext_dev mode the DB
  // opens immediately (current dev behavior); in encrypted mode it stays locked until the
  // unlock gate provides a password (the DB + key live only in memory while unlocked).
  const policyWarnings: string[] = []
  const { policy } = loadPolicy(
    paths.configPath,
    (m) => {
      log.warn(m)
      policyWarnings.push(m)
    },
    // M-4: a packaged build fails CLOSED (STRICT_POLICY) on a missing/malformed policy.json.
    { isDev }
  )
  // Drive posture for the pre-spawn binary verifier (#234): a commercial drive could refuse hashless
  // install markers, but that constant ships OFF and stays off (owner ruling 2026-11-25, #234).
  setBinaryVerificationPosture({
    commercial: isCommercialPolicy(policy),
    refuseHashlessMarkers: REFUSE_HASHLESS_MARKERS_ON_COMMERCIAL_DRIVES
  })
  const workspace = new WorkspaceController(
    vaultPathsFrom({ configPath: paths.configPath, dbPath: paths.dbPath, logsPath: paths.logsPath }),
    policy,
    isDev
  )
  workspace.init()
  // Knowledge packs (#301, findings L3/M4, residual R-7): the CRASH sweep of this workspace's
  // `zim-transient/` — the plaintext `library.<n>.xml` / `meta-<n>/library.xml` a hard exit,
  // a power loss or a killed process left behind. Runs in BOTH workspace modes (the directory
  // exists in plaintext_dev too) and with an EMPTY keep set (no child of THIS process can own
  // anything yet). It deliberately runs even when `isRecoveryBlocked()`: the directory never
  // holds user data, its removal cannot interfere with the `.recovery` salvage of the last
  // session's newest data, and leaving pack titles + absolute paths lying in plaintext until
  // the block clears would be the worse outcome. Contained and link-refusing (transients.ts).
  {
    const report = cleanupZimTransients(zimTransientDir(paths.workspacePath), paths.workspacePath, {
      keep: new Set<string>()
    })
    if (report.confirmed) {
      if (report.removed > 0) log.info('Startup: ZIM transients swept', { removed: report.removed })
    } else {
      // Counts only — never a pack title, never a path (the sentinel rule).
      log.warn('Startup: ZIM transient sweep NOT confirmed', {
        removed: report.removed,
        unknownEntries: report.unknownEntries
      })
    }
  }
  log.info('Workspace state', workspace.getState())
  if (workspace.isRecoveryBlocked()) {
    // #242: the salvage of the last session's newest data is blocked by a held recovery
    // file; the crash sweep was skipped and the unlock IPC refuses until a retry lands it.
    // #911: also a stat of `.enc` that failed other than ENOENT, or, with `.enc` missing, a `-wal` the replay could
    // not empty (a full drive, another program reading the file): nothing was moved or shredded.
    // #1015: or a password change's staged file the rekey recovery could not put in place (a held file, a folder at the
    // name); the journal stays, and the next start or unlock finishes it. Its file error's code only, never a path.
    const code = workspace.recoveryBlockedCode()
    log.warn(
      'Workspace recovery blocked: a recovery file is held, a workspace file could not be read or replayed, or a ' +
        "password change's staged file could not be put in place",
      code === null ? undefined : { code }
    )
  }
  // #1014: the rekey journal entries the start left as they were (outside the workspace folder and not the rotated log,
  // or not a stage at all; round 3: and the folders left in place; round 4: and the entries a stat that proves nothing
  // left unchecked, which wait). A count only: no path, no file name.
  const journalRefusals = workspace.takeJournalRefusals()
  if (journalRefusals > 0) {
    log.warn(
      "Workspace start: left as they are the password-change journal's entries it cannot vouch for or act on yet (#1014)",
      { refused: journalRefusals }
    )
  }
  // T2.16 (R2 B2): the workspace folder, the logs folder or (T2.7 security L-2) the config folder is a link to a folder
  // elsewhere, so the start skipped its clean-up there: no sweep or rekey recovery behind the first, no removal of the
  // rotated log behind the second, no write or removal of the #875 marker behind the third. Two steps still run behind a
  // linked workspace folder (T2.15 R2 N-1, T2.7 security note): the salvage (it can rename a working file to
  // `.recovery`, shredding an older one) and the ZIM transient sweep above (it removes only the app's own
  // `library.<n>.xml` and `meta-<n>/` names).
  // The folder kinds only (`workspace`, `logs`, `config`), never a path.
  const linkedFolders = workspace.linkedStartFolders()
  if (linkedFolders.length > 0) {
    log.warn('Workspace start: a folder is a link to a folder elsewhere; the start skipped its clean-up steps there', {
      folders: [...linkedFolders]
    })
  }
  logStampFailures(workspace) // T2.2: the plaintext open's `last_writer` stamp, when it could not be written (codes only)
  if (workspace.discardedOnlyCopy()) {
    // #911 (owner decision D3): `.enc` was missing and the working copy, the only one, was damaged, so the start swept
    // it. Content-free, no path; no marker and no audit type. The unlock then answers `vault_missing`.
    log.warn('Workspace start: the working copy left with no encrypted file did not read as a workspace and was removed')
  }
  if (workspace.isNewerWorkspace()) {
    // #247: the plaintext database on disk was written by a newer build — left closed and
    // untouched; the gate reports `workspace_newer` (the newer version opens it).
    log.warn('Workspace not opened: its database was last written by a newer version')
  }
  const newerVaultFormat = workspace.newerVaultFormat()
  if (newerVaultFormat) {
    // #845: a vault artifact (descriptor, KDF, `.enc` frame, rekey journal) is in a newer build's
    // format — startup wrote nothing (no salvage, sweep or rekey recovery); every unlock reports
    // `workspace_newer`. Buffered like every pre-unlock line: this build never unlocks this vault.
    log.warn('Workspace not opened: its vault format was written by a newer version', newerVaultFormat)
  }

  // Settings are readable right away on a plaintext workspace — resolve the UI language
  // for main-side emissions (tMain) now. Encrypted workspaces stay on the OS-locale
  // guess until unlock/create (registerWorkspaceIpc re-resolves there).
  if (workspace.isUnlocked()) {
    try {
      applyUiLanguageSetting(getSettings(workspace.requireDb()).uiLanguage)
    } catch {
      /* keep the OS-locale default */
    }
    // A workspace open at startup is plaintext_dev (encrypted ones stay locked until the
    // unlock gate). Flush the pre-unlock log buffer to a plain `app.log` and keep it
    // plaintext — matching the unencrypted dev DB. Encrypted workspaces instead adopt the
    // vault key in registerWorkspaceIpc's unlock/create handlers (`attachVaultKey`); until
    // then the log stays in memory, and a session spent entirely at the unlock gate is
    // discarded on quit (the pre-auth "no sensitive bytes on disk" trade — see logging.ts).
    usesPlaintextLog()
  }

  // The app-wide audit recorder (services/audit.ts). Backed by the workspace
  // DB getter — while the vault is locked, events buffer in memory and flush after the
  // next unlock (which is how `workspace_unlock_failed` survives at all). Startup policy
  // warnings are the first thing on the record.
  const audit = createAuditRecorder(() => workspace.requireDb())
  for (const warning of policyWarnings) audit('policy_warning', warning)

  // #847 (a+): every manifest discovery compares `min_app_version` with this one value; set before the first.
  setManifestAppVersion(app.getVersion())
  // F-28 (T8.1): the bundle is the authority, the drive's `model-manifests/` an overlay on it. `bundledManifestsDir`:
  // the app's own copy (#842), resolved once before the update log's startup line. The overlay: the start file's
  // variable, else the drive's folder when this packaged app is the drive's app (a start by a double click), else none.
  const manifestSources = resolveManifestSources({
    bundled: bundledManifestsDir,
    isPackaged: app.isPackaged,
    driveApp:
      app.isPackaged &&
      isDriveApp({ platform: process.platform, root: paths.rootPath, env: process.env, bundle: runningBundle(process.platform) }),
    driveRoot: paths.rootPath,
    envDir: process.env.HILBERTRAUM_MANIFESTS_DIR,
    platform: process.platform
  })
  log.info('Model manifests directories', { bundled: manifestSources.bundled, overlay: manifestSources.overlay })
  // #986: an engine install swaps its folders by rename; a kill, an unplug or a crash between the
  // renames leaves `<os>.new`/`<os>.old` beside the install. Finish or roll that back NOW, before
  // anything resolves an engine binary: the transcriber slot below is chosen once, from whether
  // whisper-cli is there, and the engine check (`startEngineCheck`) spawns the chat engine. Renames
  // only on this path (milliseconds); deletes run in the background. Reads the app's own pins (#842).
  recoverEngineSwaps(paths.rootPath, bundledManifestsDir, {
    log: (m, meta) => log.info(m, meta),
    // A refused move or delete, or a failure: the layout waits for the next start, worth a warning.
    warn: (m, meta) => log.warn(m, meta)
  })
  // App-update F-31 (record §6.6 "The lookup", "The start's cleanup"; T8.5a): every program resolver reads the running
  // version's pins from the app's own yaml (#842), set before anything resolves an engine; and beside the recovery above,
  // off the main thread, the running pin's cut-off stages (`<os>@<P>.new/`, `<os>@<P>.download/`) go. Every engine job
  // waits for that cleanup (`engineStageCleanupSettled`).
  setEnginePinBundle(bundledManifestsDir)
  setEngineOfferRunningVersion(app.getVersion())
  void startEngineStageCleanup({ rootPath: paths.rootPath, bundledDir: bundledManifestsDir })

  // Real llama.cpp runtime + real E5 embedder, behind the SAME interfaces.
  // Both are opt-in by availability — the selectors return the real backend only when
  // the platform `llama-server` binary AND the GGUF weights are present, else the mock,
  // so the app launches + tests pass with zero model files (graceful-fallback rule).
  // The runtime backend is picked per `start()` (when the model path is known); the
  // embedder is picked here from the embeddings manifest (settings are unreadable until
  // the workspace unlocks, so we use the manifest's default E5 model).
  //
  // GPU: the factory walks the start ladder (architecture.md GPU record §5.2). GPU
  // settings live inside the (possibly encrypted) DB — sidecars only ever start
  // post-unlock, but every read is still guarded (locked DB → safe defaults). A rung-1
  // failure or a mid-session GPU crash persists `gpuAutoDisabled` + `gpuLastError`;
  // the crash path additionally restarts the same model once at CPU and broadcasts the
  // friendly compatibility-mode notice to the renderer.
  const gpuProbe = createCachedGpuProbe()
  const persistGpuFailure = createGpuFailureRecorder({ requireDb: () => workspace.requireDb(), audit, paths, isDev })
  // `target` (#530): where the notice's button should take the user — omitted, it opens
  // Diagnostics ("Details"); 'models' opens the AI Model screen, where the engine banner says what to do.
  const notifyRenderer = (message: string, target?: 'models'): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(EVENTS.runtimeNotice, message, target)
    }
    log.info('Runtime notice', { message })
  }
  // #530: the engine verdict changed (a new refusal, or a re-check that healed it) — every window
  // re-reads the app status. Payload-free, like performance:changed.
  onEngineProblemsChanged(() => {
    for (const win of BrowserWindow.getAllWindows()) {
      try {
        if (win.isDestroyed() || win.webContents.isDestroyed()) continue
        win.webContents.send(EVENTS.engineProblemsChanged)
      } catch {
        /* one dead recipient never blocks the next */
      }
    }
  })
  // The crash handler needs the manager and the manager's factory needs the handler —
  // late-bind through a ref.
  let runtimeRef: RuntimeManager | null = null
  // The three crash handlers (GPU, speculative, CPU) share the restart and the audit event.
  // REL-1: a mid-session crash must FORCE a real stop-then-start. `start()` would hit the
  // same-model idempotency guard (the crashed runtime is still `current`) and no-op, so the
  // restart is silently swallowed and `status()` keeps reporting the dead server healthy.
  // `forceRestart` bypasses that guard atomically.
  // AUD-02: `forceRestart` re-checks only the QUIT latch, so a crash landing during or after a
  // workspace lock would respawn a llama-server past the lock — an unwanted multi-GB child while
  // the app sits at the unlock gate (resource/orphan, not a content leak: the crashed child's KV
  // cache died with it, and the replacement starts empty). The manager holds no workspace
  // reference, so the admission check goes here, at the composition seam that does. Nothing is
  // lost: the unlock auto-start brings the model back up.
  const guardedCrashRestart =
    (label: string) =>
    (opts: RuntimeStartOptions): Promise<unknown> => {
      if (!workspaceAdmitsWork(workspace)) {
        log.info(`${label} crash restart skipped — the workspace is locked or locking`)
        return Promise.resolve()
      }
      return runtimeRef?.forceRestart(opts) ?? Promise.resolve()
    }
  const auditCrash = (reason: string): void =>
    audit('runtime_crashed', 'Model runtime stopped unexpectedly', { reason: reason.slice(0, 500) })
  const gpuCrashFallback = createGpuCrashAutoFallback({
    // `persistGpuFailure` (below) runs first, so the rebuilt ladder lands on CPU and the fallback
    // can fire at most once (no restart loop); a lock skipping the restart loses nothing.
    restart: guardedCrashRestart('GPU'),
    persistFailure: (reason) => {
      // A mid-session crash is its own audit event; persistGpuFailure then records the
      // compatibility-mode fallback it triggers.
      auditCrash(reason)
      persistGpuFailure(reason)
    },
    notify: notifyRenderer
  })
  // #182: the same force-restart discipline for a crash of the SPECULATIVE rung — but the
  // GPU flags stay untouched, so the model comes back ON the GPU with MTP latched off for
  // the session (the ladder set that latch before calling this).
  const speculativeCrashFallback = createSpeculativeCrashAutoFallback({
    restart: guardedCrashRestart('Speculative'),
    onCrash: (reason) => {
      auditCrash(reason)
      log.warn('Speculative decoding crashed mid-session — restarting without it', { reason })
    },
    notify: notifyRenderer
  })
  // #599: a CPU-mode crash (or an OS kill) used to leave every surface saying "running" while each
  // turn failed on the dead port. Restart the model once per session, then leave it stopped. During
  // a lock it does nothing at all (`admitsWork`): the lock's teardown stops the model anyway, and
  // the restart is neither spent nor announced.
  const cpuCrashRestart = createCpuCrashAutoRestart({
    restart: guardedCrashRestart('CPU'),
    stop: (opts) => runtimeRef?.stopCrashed(opts.modelId) ?? Promise.resolve(),
    admitsWork: () => workspaceAdmitsWork(workspace),
    onCrash: (reason) => {
      auditCrash(reason)
      log.warn('The model crashed mid-session in CPU mode', { reason })
    },
    notify: notifyRenderer
  })
  const readGpuSetting = <T>(pick: (s: ReturnType<typeof getSettings>) => T, fallback: T): T => {
    try {
      return pick(getSettings(workspace.requireDb()))
    } catch {
      return fallback // locked workspace → safe default (sidecars start post-unlock)
    }
  }
  // The Settings-driven GPU intent, shared verbatim between the chat ladder and the translation
  // sidecar's device ladder (issue #42) so the two can never read the flags differently.
  const gpuSignals = {
    getGpuMode: () => readGpuSetting((s) => s.gpuMode, 'auto' as const),
    getGpuAutoDisabled: () => readGpuSetting((s) => s.gpuAutoDisabled, false)
  }
  // Wave 8 ruling (a) (step 4-8): the per-call counter of `startModelRuntime` calls presently
  // awaiting the reranker's single-flight suspend after a REAL committed model switch — created
  // here (one per session) so it can be shared between `registerModelIpc.ts` (increments it)
  // and the posture-callback factory below (reads only its count). See its own doc comment
  // (`rag/device-posture.ts`) for why it is a counter, never a boolean.
  const pendingModelSwitches = createPendingModelSwitchCounter()
  // The settings row, or null while locked — the sidecar gates and the chat-first hook below.
  const readSettingsOrNull = (): AppSettings | null => {
    try {
      return getSettings(workspace.requireDb())
    } catch {
      return null
    }
  }
  const runtime = new RuntimeManager(
    createSelectingRuntimeFactory({
      rootPath: paths.rootPath,
      // Stamps each placement record with this machine (benchmark.md "Your model").
      machineKey: () => machineKey(detectSystem()),
      // M-5: the dev-only HILBERTRAUM_LLAMA_BIN override is honoured only in a dev build.
      isDev,
      onSelect: (kind, opts, reason) => {
        log.info('Runtime backend selected', { kind, modelId: opts.modelId, reason })
        // The reason string names the winning ladder rung and backend (gpu/cpu/mock).
        perfMark('runtime_selected', { kind, modelId: opts.modelId, reason })
      },
      // #109: the hidden warm-up generation inside the "Starting…" window. A non-done
      // outcome never fails the start (the server is healthy) — it just means the first
      // prompt may still be cold, which the #39 warm-up hint then covers.
      onWarmup: (opts, event, detail) =>
        event === 'done'
          ? log.info('Model warm-up generation done', { modelId: opts.modelId })
          : log.warn('Model warm-up generation did not complete — proceeding to ready', {
              modelId: opts.modelId,
              event,
              detail
            }),
      // #114: the concurrent sequential prefetch riding the load window. Only a read
      // failure warns — 'aborted' is the normal outcome (the load finished first), and
      // none of the events affects the start. The mark pair (started → settle) lets a
      // HILBERTRAUM_PERF_LOG run time the window offline.
      // #182: whether the MTP rung ran, was skipped, or was latched off — the ONLY place
      // that decision is visible, and the answer to "is the speed-up actually on?".
      onSpeculative: (opts, event, detail) => {
        perfMark('runtime_speculative', { modelId: opts.modelId, event })
        const fields = { modelId: opts.modelId, ...(detail ? { detail } : {}) }
        if (event === 'enabled') log.info('Speculative decoding enabled (MTP draft head)', fields)
        else if (event === 'skipped') log.info('Speculative decoding not used', fields)
        else log.warn(`Speculative decoding ${event} — continuing without it`, fields)
      },
      // #312: every rung died the same way, so the MODEL is the common cause, not this
      // machine's GPU — nothing is persisted here (no `gpuAutoDisabled`, no `gpuLastError`,
      // no new audit type; the `runtime_started` entry already records `backend: 'mock'`).
      // The user is told which model, over the existing ephemeral runtime:notice channel.
      // #372: also fired with acceleration off (no GPU verdict to hold), and again — with no
      // rung spawned — on a later start of a model the ladder latched this session.
      onModelLoadFailure: (opts, reason) => {
        perfMark('runtime_model_load_failed', { modelId: opts.modelId })
        log.warn('Model could not be loaded on this computer — the GPU is not the suspect', {
          modelId: opts.modelId,
          reason
        })
        notifyRenderer(tMain('main.runtime.modelCannotLoad', { model: opts.modelId }))
      },
      // #530: every rung was refused by the OS loader — the ENGINE cannot run on this computer.
      // Nothing persisted, nothing latched (the verdict lives in engine-load.ts for the session);
      // the notice's button opens the AI Model screen, where the engine banner names the fix.
      onEngineCannotRun: (opts, problem) => {
        perfMark('runtime_engine_cannot_run', { modelId: opts.modelId, reason: problem.reason })
        log.warn('The AI engine cannot run on this computer — neither the GPU nor the model is blamed', {
          modelId: opts.modelId,
          reason: problem.reason,
          name: problem.name,
          exit: problem.exit
        })
        notifyRenderer(tMain('main.runtime.engineCannotRun'), 'models')
      },
      // #1012 code review round 3: every rung could not read an engine file just now (an antivirus scan
      // holding it). Nothing is blamed or latched; the user is told to try again in a minute.
      onEngineFilesUnreadable: (opts) => {
        perfMark('runtime_engine_files_unreadable', { modelId: opts.modelId })
        log.warn('The AI engine could not start: one of its files could not be read just now', { modelId: opts.modelId })
        // Code review round 5: the button opens the AI Model screen, where "Stop runtime" and then "Use this
        // model" start the model again (choosing the same model alone keeps the running demo runtime).
        notifyRenderer(tMain('main.engine.filesUnreadable'), 'models')
      },
      onPrefetch: (opts, event, detail) => {
        perfMark('model_prefetch', { modelId: opts.modelId, event })
        if (event === 'failed') {
          log.warn('Model prefetch failed — the load proceeds unassisted', {
            modelId: opts.modelId,
            detail
          })
        } else {
          log.info(`Model prefetch ${event}`, { modelId: opts.modelId, ...(detail ? { detail } : {}) })
        }
      },
      gpu: {
        ...gpuSignals,
        onGpuFailure: persistGpuFailure,
        probeDevices: gpuProbe,
        onGpuCrash: (opts, info) => gpuCrashFallback(opts, info),
        onSpeculativeCrash: (opts, info) => speculativeCrashFallback(opts, info),
        onCpuCrash: (opts, info) => cpuCrashRestart(opts, info)
      }
    }),
    {
      // #473 ruling 2: a chat start takes the graphics card first. Every start (Start, a switch, the
      // auto-start, Restart, the crash restarts) stops a translation sidecar resident on the card
      // before it spawns; the window in flight is retried, on the processor while this start runs.
      // Skipped when this machine has no card the gates share out (`cardIsShared`).
      beforeStart: async () => {
        if (!cardIsShared(readSettingsOrNull())) return
        await ctx?.translator?.yieldGpu?.()
      }
    }
  )
  runtimeRef = runtime
  // Wave 8 rulings (a), (b)(G), (b)(T), NF-1 (step 4-8): the reranker's device-posture and
  // CPU-request-ceiling callbacks, built from ONE set of dependencies by the exported factory
  // (`rag/device-posture.ts`) so a composition test can target the factory itself rather than
  // trusting that `composeServices` alone proves the wires are never silently dropped.
  // `getTranslator` reads `ctx.translator` LIVE (never captured): `onModelInstalled` below
  // re-composes it, and a closure that captured the startup value would consult a
  // permanently-null or stale instance once a mid-session download lands (B4, the Wave 8
  // analysis). `getSettings` keeps the SAME locked-workspace fallback (→ null) the old inline
  // posture closure used.
  const { devicePosture: rerankerDevicePosture, requestCeiling: rerankerRequestCeiling } = createRerankerCallbacks({
    runtimeManager: runtime,
    pendingModelSwitches,
    getTranslator: () => ctx?.translator ?? null,
    getSettings: readSettingsOrNull,
    manifestSources
  })
  // #473 ruling 1: translation's GPU signals add the headroom gate — a GPU-posture cold start only
  // when the model fully fits on the card beside the chat model already there. Same dependencies as
  // the reranker's callbacks, so the two gates read one occupancy snapshot. The chat ladder keeps
  // `gpuSignals` itself: the gate is translation's alone.
  const translationGpu = {
    ...gpuSignals,
    gpuHeadroom: createTranslationHeadroom({
      runtimeManager: runtime,
      pendingModelSwitches,
      getSettings: readSettingsOrNull,
      manifestSources
    })
  }
  // #913 (C §913.3): the start check every non-chat role runs at its cold start, before it spawns its
  // model — the chat start gate's rule for the other roles: a file a check found damaged never
  // starts. Built by the exported factory (`services/model-start-check.ts`), so its row reads what
  // production gets: the manifest by id, the policy-aware leniency chat uses (a locked workspace
  // reads the developer toggle as off), and this workspace's hash store. The composers bind it to
  // each role's model and hashing choice (required there, #913 review S3); vision binds it below.
  const checkModel = createModelStartCheck({
    manifestSources,
    paths,
    isDev,
    getSettings: readSettingsOrNull,
    getDb: () => workspace.requireDb(),
    // #959: a start check that finds a file damaged tells the Performance screen.
    onVerdictChanged: notifyPerformanceChanged
  })
  // The availability-driven services (embedder + reranker/transcriber/OCR) — built from
  // the drive layout in one place (M-A3, services/compose-services.ts). The runtime/GPU
  // wiring above stays inline because of its late-bound crash handler.
  const { embedder, reranker, transcriber, transcriberMissing, ocrEngine, translator } = composeServices({
    rootPath: paths.rootPath,
    manifestSources,
    bundledManifestsDir,
    // M-5: dev-only binary env overrides are honoured only in a dev build.
    isDev,
    // Issue #42: the translation sidecar honours the same gpuMode/gpuAutoDisabled the chat
    // ladder reads (read per cold start — a Settings flip needs no restart), plus #473's gate.
    gpu: translationGpu,
    // Wave 8 rulings (a)/(b)(Q)/(b)(G): consulted by `rerank()` on every call, never once per
    // cold start any more (see `createRerankerCallbacks`'s doc comment above).
    rerankerDevicePosture,
    rerankerRequestCeiling,
    checkModel
  })
  // Packaged-mode OCR execution probe (#232): one bounded worker start, released on success.
  // Fire-and-forget — startup never waits on it; a failure only latches the engine unavailable.
  // The helper (content-free log: outcome, duration, engine id) is shared with the #410
  // post-install refresh, which awaits it instead.
  if (ocrEngine) void probeOcrEngine(ocrEngine)

  // Document task engine: one-at-a-time summary/translation/compare jobs. The
  // chat-streaming guard reads the shared in-flight registry — tasks never put
  // entries INTO that map; they own their AbortControllers. The ingestion deps +
  // vault lease serve the translation materialize step: the new document goes
  // through the normal import path (embedded + `.enc`-encrypted) while holding
  // `beginDocumentWork()` for exactly that step.
  // #237: the registry of plaintext-materialising operations; the lock/quit teardowns abort,
  // settle and sweep it (see `shutdown.ts` / `registerWorkspaceIpc.ts`).
  const plaintextOps = createPlaintextOps()
  // #301 (H4): a SECOND instance of the same registry, dedicated to the knowledge-pack
  // operations (an ask's arm, an article read, a registration incl. the native picker wait, the
  // reconciliation). Separate so the lock/quit ZIM settle is its own bounded step and the paths
  // it tracks are only `zim-transient/` files, never a document transient.
  const zimOps = createPlaintextOps()
  const docTasks = new DocTaskManager({
    getDb: () => workspace.requireDb(),
    getRuntime: () => runtime.active(),
    isModelStarting: () => runtime.isStarting(),
    // TG-3: the translation kind runs on the TranslateGemma sidecar — availability-driven;
    // null → the friendly install path, never the chat runtime. Read LIVE off ctx (issue #40):
    // a mid-session model download re-assigns `ctx.translator`, and capturing the startup const
    // here was exactly the staleness that forced a restart. `ctx` is assigned below, before any
    // task can run.
    getTranslator: () => ctx?.translator ?? null,
    // D26: the shared predicate over the chat stream registry (#682), never a local copy of it.
    isChatStreaming,
    // Doc-task window budgets follow the REAL launched context window (§L0 — the same source
    // chat/RAG assembly budgets against), not bare `settings.contextTokens`: the runtime is
    // launched with the user's override ?? the manifest's recommended size, which can diverge
    // from the setting — "different context sizes in different areas" was exactly the 2026-07-04
    // user-report confusion. With no runtime up (tasks then refuse anyway) fall back to the
    // SAME value the next start would launch with — launchContextTokens over the ACTIVE
    // model's manifest, the one precedence startModelRuntime uses. The old fallback skipped
    // the manifest's recommended window, so maybeEnqueueTreeBuild's size gate planned against
    // the legacy 4096 default instead of the real 32k+ window and over-marked documents
    // tree_status='pending' (full-audit 2026-07-10 BE-5). `contextWindowOrNextLaunch` is that
    // rule's one spelling, shared with the composer meter (#779).
    getContextTokens: () =>
      contextWindowOrNextLaunch(runtime.active(), getSettings(workspace.requireDb()), manifestSources),
    getStoreDir: () => documentsDir(paths.workspacePath),
    // The embedder stays captured (an index embedded by one embedder is unusable with another);
    // the OCR engine is read LIVE off ctx (#410, the getTranslator argument above): an in-app
    // install fills a null slot mid-session, and a captured startup value would leave the
    // "Make searchable (OCR)" admission, photo re-extraction and categorize on the old null.
    getIngestionDeps: () => ({
      embedder,
      cipher: workspace.documentCipher(),
      ocrEngine: ctx?.ocrEngine ?? null,
      plaintextOps
    }),
    beginDocumentWork: () => workspace.beginDocumentWork(),
    // The OCR task's engine (read live, #410) + the hidden-window PDF rasterizer.
    getOcrEngine: () => ctx?.ocrEngine ?? null,
    rasterizePdf: rasterizePdfWithHiddenWindow,
    // BE-1 (ocr-audit 2026-07-18): the ingestion `processing` probe — the mirror of the docs
    // IPC `requireNoActiveTask` guard. Assigned by registerDocsIpc at registration time
    // (after this constructor runs), so read LIVE off ctx like getTranslator; unwired ⇒
    // never busy.
    isDocumentProcessing: (documentId) => ctx?.docIngestionActive?.(documentId) ?? false,
    // AUD-02: the workspace-lock admission signal. The lock arms this as its FIRST act and only
    // closes the DB at the very end of its multi-second teardown, so without it a task admitted
    // mid-teardown would pump immediately and lazily respawn the just-suspended sidecar.
    isWorkspaceLocking: () => workspace.isLocking(),
    // #185/#186: the other half of the chat exclusion. `isChatStreaming` above sees only the
    // lanes that register in `inFlightStreams`; a skill run's LLM locate pass and the hardware
    // benchmark's speed probe reach `chatStream` without ever appearing there. Never the doc
    // task's own span (see the helper).
    occupiedLane: () => occupiedLaneForDocTask(runtime.occupancy),
    // …and the span the RUNNING task holds, so a skill run, the benchmark, and external
    // local-API admission see a multi-step task as continuously busy rather than idle in the
    // gaps between its model calls.
    beginOccupancy: () => runtime.occupancy.begin('doc-task'),
    audit
  })

  // Skill registry (skills plan §8): the uniform disk-reconcile over the plain app skills +
  // user-skills/ folders (outside the encrypted workspace). F-25 (T8.1): the app skills are the
  // app's own, `<resources>/app-skills` in a packaged app and the checkout's in a dev build
  // (resolveAppSkillsDir, the bundled manifests' precedent), never the drive's. Reconcile needs an
  // unlocked DB, so it is best-effort here (works in plaintext_dev; a locked encrypted DB defers
  // it to the registry's first read after unlock, once per process — see createSkillRegistry).
  const skills = createSkillRegistry({
    getDb: () => workspace.requireDb(),
    appSkillsDir: resolveAppSkillsDir({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath()
    }),
    userSkillsDir: resolveUserSkillsDir(paths.rootPath),
    appVersion: app.getVersion()
  })

  // `db` is a getter over the controller: it throws while locked. DB-backed IPC is only
  // reachable after the renderer's unlock gate reports the workspace ready.
  ctx = {
    paths,
    trustedSenders,
    get db() {
      return workspace.requireDb()
    },
    workspace,
    runtime,
    embedder,
    reranker,
    transcriber,
    transcriberMissing,
    ocrEngine,
    // The TranslateGemma sidecar (TG wave). Held on ctx so the lock/quit teardowns reach it
    // (suspend/stop below); the translation doc-task consumes it via `getTranslator` above
    // (TG-3). Lazy — it spawns nothing until the first translate() of an available model.
    translator,
    manifestSources,
    bundledManifestsDir,
    probeGpu: gpuProbe,
    isDev,
    audit,
    docTasks,
    plaintextOps,
    zimOps,
    skills,
    // Wave 8 ruling (a): shared with `registerModelIpc.ts` (increments/decrements it) and the
    // posture-callback factory above (reads only its count).
    pendingModelSwitches,
    // #782: the IPC layer's notices (a download stopped because internet access was switched off)
    // go out the way the runtime factories' do.
    runtimeNotice: notifyRenderer,
    // #913: so a transcriber refreshed after an install gets the same start check.
    checkModel
  }
  // Knowledge packs (ZIM wave): registry + lazy kiwix-serve sidecar. Built here — not inside
  // registerZimIpc — so the quit teardown reaches it via `ctx.zim`. Spawns nothing until the
  // first ask with packs in scope (or a registration runs kiwix-manage briefly).
  ctx.zim = new ZimService({
    rootPath: paths.rootPath,
    isDev,
    // #301 (H4): the real admission pair. Every operation captures `unlockEpoch()` when it
    // begins and re-checks both after every await — so a lock refuses in-flight pack work, and
    // a lock + unlock (a NEW session with a NEW database) refuses it too, even though
    // `workspaceAdmitsWork` is true again by then.
    admission: {
      admitsWork: () => workspaceAdmitsWork(workspace),
      epoch: () => workspace.unlockEpoch()
    },
    ops: zimOps,
    // #301 (L3/M4): the transient library builds live inside the workspace, not in the host's
    // temp directory, so lock / quit / session start own them.
    transientDir: zimTransientDir(paths.workspacePath),
    notify: notifyKnowledgePacksChanged
  })
  // The vision sidecar orchestrator (image-understanding plan §10). Built here — not inside
  // registerImagesIpc — so the workspace-lock + quit teardown paths can reach it via `ctx.vision`.
  // Lazy: it spawns nothing until the first analyze of an available model.
  ctx.vision = new VisionService({
    getStatus: () => getVisionStatus(ctx as AppContext),
    createRuntime: (status) => createVisionRuntimeFromContext(ctx as AppContext, status),
    // AUD-02: refuse for the whole lock teardown, not just this service's own stop() window —
    // an analyze admitted after that window would build a fresh vision sidecar that outlives it.
    isWorkspaceLocking: () => workspace.isLocking(),
    // #913: the cache-only check (about 1 ms): vision is never hashed before its first start (G-4).
    checkModel: (modelId, signal) => checkModel(modelId, { hash: false, signal })
  })
  // The Translate-view job orchestrator (TG-4). Built here — not inside registerTranslateIpc — so
  // the lock/quit teardown paths can reach it via `ctx.translateJobs` and abort an in-flight text
  // translation before `translator.suspend()`/`stop()` kills the shared sidecar. Reads the composed
  // `translator` (null ⇒ friendly no-model refusal) and the doc-task lane state (D9) live.
  ctx.translateJobs = new TranslateJobService({
    getTranslator: () => (ctx as AppContext).translator ?? null,
    hasActiveDocTask: () => (ctx as AppContext).docTasks?.hasActiveTask() ?? false,
    // AUD-02: `stop()` aborts the in-flight job but takes no latch, so a start landing later in
    // the same lock teardown would get a fresh controller and respawn the suspended sidecar.
    isWorkspaceLocking: () => workspace.isLocking()
  })
  // The opt-in local API endpoint (local-api wave). Built here — not inside an IPC
  // registrar — so the lock/quit teardowns reach it via `ctx.localApi`. It binds nothing
  // until a post-unlock seam runs `maybeStartLocalApi` AND policy ∧ setting permit (D3/D7).
  ctx.localApi = createLocalApiServer(ctx as AppContext, app.getVersion())
  // #600: a deliberate stop or switch of the chat model ends the work running on it first — the
  // local API's request, a deep-index build, the chat and document answers — so each ends as a
  // clean stop instead of failing on the killed sidecar (`ipc/model-stop.ts`).
  runtime.setModelStopHook((kind) => {
    if (ctx) endWorkOnModelStop(ctx, kind)
  })
  // Issue #40: a completed in-app model download re-runs the translation selector, so the
  // Translate screen stops claiming the model is missing the moment the GGUF lands — no restart.
  // Only a NULL slot or a `startFailed`-latched instance is ever re-composed (BE-7, full-audit
  // 2026-07-10: a latched instance is lazy/dead, so the delete-and-re-download repair flips it
  // to a working translator; `shouldReplaceTranslator` holds the rule) — never a LIVE sidecar:
  // a running instance means the role was already available, and construction of the lazy
  // runtime spawns nothing. All translator consumers read `ctx.translator` live
  // (translateJobs/docTasks/IPC/lock/quit), so one re-assignment flips them together.
  // #497: the TRANSCRIBER joins the refresh (`refreshTranscriberSlot`, a null slot only). Every
  // consumer reads `ctx.transcriber` per call too — the dictation IPC, the per-operation
  // ingestion deps in registerDocsIpc, the pack-article save, the lock's suspend and the quit's
  // stop — and construction spawns nothing (the whisper CLI runs per transcribe). The engine
  // installer's `onInstalled` (`whisper_cpp`) runs the same refresh. The reranker keeps the
  // documented restart requirement (unaudited); the embedder is captured at wiring time
  // (`getIngestionDeps` above) and must stay startup-frozen — an index embedded by one embedder
  // is unusable with another. (App-update T8.8 E1: what stays frozen is the instance and its model;
  // the engine program the embedder, reranker, translator, transcriber and knowledge-pack server start
  // is read through the lookup at every start, F-31.)
  // The OCR engine is not a model download: the in-app OCR installer
  // refreshes its slot (`refreshOcrSlot`, wired in registerEngineIpc — #410).
  ctx.refreshTranslatorSlot = () => {
    if (!ctx || !shouldReplaceTranslator(ctx.translator)) return
    ctx.translator = composeTranslator(
      {
        rootPath: paths.rootPath,
        manifestSources,
        isDev,
        gpu: translationGpu,
        checkModel
      },
      ctx.reranker
    )
    // The replacement is a fresh instance: re-attach the Performance push to it.
    ctx.translator?.onResidencyChange?.(notifyPerformanceChanged)
  }
  // #654: a refused chat engine that starts again — a healthy start, the probe answering — re-arms
  // every consumer that latched the refusal (the embedder, reranker, vision and the translator slot
  // above) and brings a model the demo runtime stands in for back on the engine, without a
  // lock/unlock, a restart or "Check again".
  rearmWhenChatEngineHeals(ctx)
  // #372 / #497 / #634 / #913 review S1: the chat ladder for this model, an empty transcriber slot, and
  // every role that refused (the search model and the reranker by their id, the images cooldown, the
  // translator slot). One hook body, shared with the rows (`afterModelInstalled`).
  ctx.onModelInstalled = (modelId) => afterModelInstalled(ctx as AppContext, modelId)
  // The Performance screen's push (PR #303 P3, G6): every transition of the chat runtime
  // (starting / ready / stopped) and every resident sidecar loading or unloading (the
  // "Models on this computer" rows) tells every window to re-read `performance:get`. The
  // services stay Electron-free — the subscriptions live here, at the composition seam.
  runtime.onChange(notifyPerformanceChanged)
  embedder.onResidencyChange?.(notifyPerformanceChanged)
  reranker?.onResidencyChange?.(notifyPerformanceChanged)
  translator?.onResidencyChange?.(notifyPerformanceChanged)
  ctx.vision.onResidencyChange(notifyPerformanceChanged)
  // Best-effort first reconcile (skills plan §8). In plaintext_dev the DB is already open; in
  // encrypted mode `requireDb()` throws while locked, so swallow it — the registry's first read
  // after unlock reconciles instead.
  try {
    const result = skills.reconcile()
    // App-update W-65 (T2.14 S-2): the folders made for a newer version are counted apart from the unreadable ones, as
    // the Skills tab counts them (the status this reconcile just refreshed): they are no fault of the user's files.
    const status = skills.reconcileStatus()
    log.info('Skill registry reconciled', {
      present: result.present,
      inserted: result.inserted,
      updated: result.updated,
      markedUnavailable: result.markedUnavailable,
      errorCount: status.errorCount,
      needsNewerAppCount: status.needsNewerAppCount ?? 0
    })
    // SKA-32 (skills audit 2026-07-03, U7): discovery errors used to be silently dropped here.
    // COUNT + structural reason codes ONLY — never the human-readable lines, which can carry a
    // (validated) folder path, and never arbitrary folder names/content (§22-M1).
    if (status.errorCount > 0) {
      log.warn('Some skill folders could not be read', {
        count: status.errorCount,
        codes: [...status.errorCodes]
      })
    }
    if (status.needsNewerAppCount !== undefined) {
      log.warn('Some skill folders were made for a newer version of HilbertRaum', { count: status.needsNewerAppCount })
    }
  } catch {
    /* workspace locked — reconcile deferred to a post-unlock pass in a later phase */
  }
  // Full-doc-skills Phase 3 (§3.2/D49): populate the analysis-handler registry once, BEFORE any IPC
  // (so `askDocuments` can consult it on the very first chat turn). No import-time side effects — the
  // registry is opt-in per skill; an unregistered skill keeps the relevance path verbatim (R5).
  registerBuiltinSkillAnalysisHandlers()
  registerCoreIpc(ctx)
  // #1002: a successful unlock tells the quit closure, which leaves the state a session-end lock left behind when the
  // app ran on (`shutdown.ts`).
  // App-update T2.6: the version fills the newer-workspace copy and rides on the states the gate is shown.
  // App-update T3.10 (W-14, F-11): the drive of the startup line above gets an unlock line after every unlock attempt.
  // App-update T6.12: the macOS cache-copy fact rides on the gate's states until the first unlock.
  // App-update T7.5a part A2 (docs/app-updates.md §8.6; Q1, Q4): after the quit closure, the update service hands over the
  // audit events its hook dropped (the start confirmation's `update_applied`, the notice channel's `update_rolled_back`:
  // T7.9), on a start whose back end started.
  // App-update T7.9 part B (rulings Q7): the update service checks the drive before each unlock attempt; a kept
  // older-than-drive "yes" answers the attempt and rides on the gate's states.
  // #1146: where the data lies rides on every state, for the gate's and Settings' texts.
  registerWorkspaceIpc(ctx, {
    onUnlocked: () => {
      lifecycle.onWorkspaceUnlocked()
      if (backendStarted) handOverUpdateAuditAtUnlock()
    },
    appVersion: app.getVersion(),
    updateLog: paths,
    dataPlace,
    placeQuestion,
    macCacheCopy: macCacheCopyStart,
    olderThanDrive: updates
  })
  registerModelIpc(ctx)
  registerChatIpc(ctx)
  registerDocsIpc(ctx)
  registerCollectionsIpc(ctx)
  registerZimIpc(ctx)
  registerEvidenceReviewsIpc(ctx)
  registerSkillsIpc(ctx)
  registerDocTasksIpc(ctx)
  registerDictationIpc(ctx)
  registerImagesIpc(ctx, ctx.vision)
  registerTranslateIpc(ctx, ctx.translateJobs)
  registerDownloadIpc(ctx)
  // The engine pins are `ctx.bundledManifestsDir` (#842); the OCR installer takes each file the
  // drive's yaml does not pin with the right hash from it (#410, #841). App-update §6.5 "The yaml and
  // the notices" (T8.4): a pin-folder job that ended done refreshes the drive's yaml and notices from
  // this app's bundle, one `drive-definitions` line in update.log; a dev build writes neither.
  registerEngineIpc(ctx, undefined, {
    driveDefinitions: driveDefinitionsStep({
      packaged: app.isPackaged,
      paths,
      platform: process.platform,
      resourcesPath: process.resourcesPath,
      bundledManifestsDir
    })
  })
  registerRagIpc(ctx)
  registerBenchmarkIpc(ctx)
  // The Performance screen's "last answer" figure: every finished chat answer's #290 speed
  // payload lands in the session latch, tagged with the model that produced it, and the
  // screen is told (`observeAnswerSpeed`). Local-API answers do not pass through this
  // observer and therefore never latch.
  const appCtx = ctx as AppContext
  setAnswerSpeedObserver((speed) => observeAnswerSpeed(appCtx, speed))

  registerAuditIpc(ctx)
  registerLocalApiIpc(ctx)

  // Spec §2.1 first-run benchmark + the model auto-start, in the P7 order (PR #303 audit L1,
  // owner decision G5; encrypted workspaces run the same sequence after unlock/create in
  // registerWorkspaceIpc — settings are unreadable until then). A plaintext-dev workspace is
  // already open at startup, so: the CHEAP preparation first (a known computer's result is
  // restored, the history seeded, the GPU probe refreshed — synchronous, so the profile and ★
  // pick are right before anything heavy starts); then the selected model's runtime comes back
  // up in the background, so a restarted app matches what the Home screen shows; then the
  // benchmark's MEASUREMENT is scheduled behind that start's settlement — its drive probe and
  // speed leg never contend with the multi-GB weight hash + load, and the speed leg sees the
  // runtime the start brought up. Neither call blocks startup.
  // #530: the engine check — the session's device probe, started now, before any unlock (it is
  // the one spawn of the chat engine the session pays anyway), so a program the OS refuses is
  // known before anything tries to use it. Then heal what such a refusal wrote before the fix — a
  // compatibility-mode flag that blamed the GPU, raw loader lines on failed documents — BEFORE the
  // auto-start reads the flags (a locked workspace skips the heal; the unlock seams run it).
  startEngineCheck(appCtx)
  healEngineLoadState(appCtx)
  const firstBenchmark = prepareFirstBenchmark(ctx)
  // #380: the auto-start waits for the session's probe (≈1 s idle; resolved at once with no binary),
  // so the ladder finds a settled device list instead of racing the weight upload for the driver.
  // (`appCtx` rather than `ctx`: inside the closure the module-level handle widens back to null.)
  const autoStarted = firstBenchmark.probed.then(() => maybeAutoStartActiveModel(appCtx))
  void scheduleFirstBenchmark(ctx, firstBenchmark, autoStarted)
  // Plaintext-dev post-unlock seam for the local API (encrypted workspaces start it
  // after unlock/create in registerWorkspaceIpc); no-op unless policy ∧ setting permit.
  maybeStartLocalApi(ctx as AppContext)
  // Plaintext-dev knowledge-pack session seam (#301, L7 / D3): the workspace is already open at
  // startup here, so this is its session start — clean the transients, then reconcile the drive
  // folder once, both AFTER this function returns (never on the startup path).
  startKnowledgePackSession(ctx as AppContext)

  // Log the offline posture and install a defensive tripwire that flags any
  // attempt to reach a REMOTE host while offline (loopback is exempt — dev renderer +
  // llama.cpp sidecar bind 127.0.0.1). The guard only logs; it never blocks. It is
  // installed in ALL builds (not just dev) so a production regression that tried to phone
  // home would still be recorded in the local log.
  // #758: installed for the whole session, it asks at every remote connect whether the app is
  // offline RIGHT NOW — the reading `getPolicy` gives the Privacy screen, a locked workspace reading
  // as offline. Decided once here, it stayed armed after an encrypted workspace's unlock (so every
  // download the user accepted was recorded as a violation) and never armed on a plaintext one that
  // went offline later.
  assertOfflinePosture({
    readPosture: () => currentPolicyStatus(appCtx, (m) => log.warn(m)),
    log: (m, meta) => log.info(m, meta),
    warn: (m, meta) => log.warn(m, meta),
    // A tripped offline guard goes on the user's local audit record too.
    onViolation: (host) =>
      audit('offline_guard_violation', 'A remote connection attempt was detected while offline', {
        host
      })
  })
  // App-update W-18 (docs/app-updates.md §8.6; T6.10b, CF-59, rulings Q1 as amended and Q2): the update service's audit
  // sink, set as this function's last statement, after every step that can throw, so a start that throws never leaves a
  // hook on the service the failure state takes. The hook writes the service's events (`update_staged`, `update_applied`,
  // `update_rolled_back`) with the version only and answers whether it wrote. Writing is a workspace write, so it is
  // admitted as every other one is (AUD-02): while the workspace is locked or a lock tears down, an event is dropped (the
  // drive's update.log has its line, or last-result.seen for `update_rolled_back`), and the service keeps a dropped
  // `update_applied` or `update_rolled_back` for the next onUnlocked: services/updates/audit-hook.ts.
  updates.setAuditHook(updateAuditHook(audit, () => workspaceAdmitsWork(workspace)))
}

function createWindow(): void {
  // The brand-mark window/taskbar icon. On a packaged Windows build the .exe already
  // carries build/icon.ico (electron-builder embeds it), so build/ is not inside the
  // asar — this path only resolves in dev and on Linux, where the explicit icon matters.
  const iconPath = join(app.getAppPath(), 'build', 'icon.png')
  // #912 (`app-menu.ts`): on Windows and Linux a released build hides the menu bar for good and a
  // development build until Alt is pressed; the menu's shortcuts work either way.
  const menuBar = mainWindowMenuBar({ platform: process.platform, packaged: app.isPackaged })
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 880,
    minHeight: 600,
    show: false,
    title: 'HilbertRaum',
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    // Pre-paint window color: follow the OS theme (the renderer applies the real
    // theme tokens — --bg light/dark — before first paint; this only avoids a
    // mismatched flash while the window comes up).
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#f7f8fa',
    autoHideMenuBar: menuBar === 'autoHide',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      ...SECURE_WINDOW_WEB_PREFERENCES,
      // #912: no DevTools in a released build (window-security.ts); this window only.
      devTools: devToolsAllowed(app.isPackaged)
    }
  })
  if (menuBar === 'hidden') mainWindow.setMenuBarVisibility(false)

  // Content-Security-Policy as a response header (defence in depth on top of the
  // index.html meta tag, spec §3.5). The strings live in window-security.ts (TS-2),
  // pinned by tests/unit/window-security.test.ts — edit them THERE. This session hook covers
  // the dev server; the app's own scheme sets its production headers itself (app-protocol.ts:
  // the app pages and, since #563, the print pages), and this hook adds its own copy there in
  // packaged builds (both measured attaching on the app pages, #560).
  const csp = buildCsp(isDev)
  const win = mainWindow
  // Read now: `webContents` is gone by the time `closed` fires.
  const senderId = win.webContents.id
  trustedSenders.add(senderId)
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp]
      }
    })
  })

  // Deny-by-default permission handlers. Electron GRANTS permissions when no handler is
  // installed; this renderer needs exactly one: audio-only `media` from OUR OWN window for
  // voice dictation. Everything else — video, other permissions, other WebContents — is
  // refused. SEC-2 (backend-audit-2026-06-27): install BOTH the async *request* handler
  // AND the synchronous *check* handler (`navigator.permissions.query` / the internal
  // pre-getUserMedia check), which otherwise falls back to Electron's default-grant. Both
  // share one grant predicate (permissions.ts), so they can never disagree.
  installPermissionRequestHandler(mainWindow.webContents.session, {
    allowMicrophoneFor: mainWindow.webContents,
    onDeny: (permission) => log.warn('Renderer permission request denied', { permission })
  })
  installPermissionCheckHandler(mainWindow.webContents.session, {
    allowMicrophoneFor: mainWindow.webContents
  })

  mainWindow.once('ready-to-show', () => {
    perfMark('window_ready_to_show')
    mainWindow?.show()
    if (backendStarted) confirmUpdateAtWindowUp()
  })

  // #248: a Windows shutdown, restart or log-off with the app open never emits `will-quit`
  // (Electron's `app` docs) — it is a WINDOW event, `session-end`, after which the process is
  // killed. Lock the workspace synchronously in the handler (the crash path's `emergencyLock`,
  // shared closure with the quit handlers so it can never run beside a quit teardown). The
  // window exists for the whole unlocked session on Windows: its last close quits the app (#910,
  // `lifecycle.onMainWindowClosed` below), and Electron emits `session-end` on every window, so
  // this one listener is enough.
  if (process.platform === 'win32') mainWindow.on('session-end', lifecycle.onSessionEnd)

  // #888: every close of this window (X, Alt+F4, the taskbar, Ctrl+W, File → Exit, Cmd+Q, the
  // macOS red button) first asks the window to save its pending edits — a review change inside
  // its 600 ms pause, one whose save failed, the language pick — and closes exactly once after
  // the answer or the bound; a change that could not be saved asks the user first. A close that
  // came from a quit quits again (`close-guard.ts`). One guard per window: a macOS `activate`
  // window gets its own; the quit flag is the app's (`quitRequests`, below).
  // #935: on Windows and Linux (where this close quits) a close no quit started first asks while an
  // OCR run or a document translation is running or waiting. #936: a close that quits holds the
  // document-task queue (nothing new starts while the window saves); Keep open releases it.
  // App-update T7.1 part B: kept for this window (`closeGuards`), so "Restart and update" asks its two
  // questions and runs its quit through this guard.
  const closeGuard = createMainWindowCloseGuard({
    window: win,
    app,
    ipc: ipcMain,
    dialog,
    t: tMain,
    quitRequests,
    isShuttingDown: () => lifecycle.isShuttingDown(),
    platform: process.platform,
    listActiveDocTasks: () => ctx?.docTasks?.listActiveDocTasks() ?? [],
    holdWork: () => ctx?.docTasks?.holdQueueForQuit(),
    releaseWork: () => ctx?.docTasks?.releaseQueueHold(),
    log
  })
  closeGuards.set(win, closeGuard)
  win.on('close', closeGuard.onClose)
  // The window is gone: its sender id is no longer trusted, and `mainWindow` no longer points at a
  // destroyed window, which `second-instance` would call: on macOS the app stays open, and on every
  // OS a second launch can arrive during the quit teardown (up to 30 s after the window closed).
  // #910: then the app quits on Windows and Linux, even while a hidden helper window (an OCR run, a
  // PDF export's print) is still open; macOS stays open with no window (`shutdown.ts`).
  win.on('closed', () => {
    trustedSenders.delete(senderId)
    if (mainWindow === win) mainWindow = null
    lifecycle.onMainWindowClosed(closeGuard.closedForQuit())
  })

  // Open external links in the OS browser, never inside the app window — policy in
  // window-security.ts (only http(s) reaches the OS handler; the in-app open is always
  // denied), pinned by tests/unit/window-security.test.ts. #236: the OS handler is the
  // consenting opener (external-open.ts) — a native dialog names the site and the full URL
  // before anything reaches the browser, Cancel is the default, and further opens are dropped
  // while a dialog is up; pinned by tests/unit/external-open.test.ts.
  const openExternalWithConsent = createExternalOpener({
    dialog,
    shell,
    getWindow: () => mainWindow,
    t: tMain
  })
  mainWindow.webContents.setWindowOpenHandler(createWindowOpenPolicy(openExternalWithConsent))

  // Block in-app navigation to remote origins (defence in depth). SEC-3
  // (backend-audit-2026-06-27): the guard covers BOTH `will-navigate` and `will-redirect`
  // (a server/<meta> redirect reaches a remote origin via `will-redirect` without firing
  // `will-navigate`). Only the app's own shell may navigate — the dev server's exact origin in
  // dev, exactly `hilbertraum://app/index.html` otherwise (app-protocol.ts; #560 replaced the
  // `file://` prefix check, which let any local file through).
  const devServerUrl = devRendererUrl(app.isPackaged)
  installNavigationGuard(mainWindow.webContents, createMainWindowNavigationPredicate(devServerUrl))

  // App-update T7.9 part A fix round (R-4; docs/app-updates.md §5.7 "`updates:status`'s PR-7b fields", Q11): on the start
  // path whose `ready-to-show` confirms (the same flag), the update service hears before the page loads that the
  // confirmation comes, so the window's first status call waits for it (at most 10 s from the call) and a window that
  // reads once at mount still sees `updated`.
  if (backendStarted) expectUpdateConfirmationAtWindowUp()
  void mainWindow.loadURL(devServerUrl ?? appPageUrl('index'))
}

/** App-update T7.9 part A fix round (R-4): tells the update service, before the main window's page loads, that the start
 *  confirmation comes at that window's `ready-to-show` ({@link confirmUpdateAtWindowUp}), on a start whose back end
 *  started. It sets a flag and starts nothing; nothing it throws leaves this function, so the page always loads. */
function expectUpdateConfirmationAtWindowUp(): void {
  try {
    updateServiceFor(backendPaths).expectConfirmationAtWindowUp()
  } catch (error) {
    log.warn('The update confirmation could not be announced', safeFailureForLog(error))
  }
}

/** App-update T8.8a fix round 1, K10 (the owner's C22; docs/app-updates.md §6.10 "When it is offered"): on a start
 *  whose back end failed (the start-failure card; never the third start mode), main tells the update service so once,
 *  right after the runner's answer and before the window starts: no hook runs in this process, so the card offers
 *  "Go back" on the confirmation of the running version alone. Nothing it throws leaves this function: a throw here
 *  would open no window. Its caller tests the runner's answer itself, so `olderThanDriveStart` stays read by the close
 *  alone (B-4). */
function tellUpdatesTheStartFailed(): void {
  try {
    updateServiceFor(backendPaths).startFailed()
  } catch (error) {
    log.warn('The update service could not be told that the start failed', safeFailureForLog(error))
  }
}

/** App-update T7.5a part A2 (docs/app-updates.md §5.7 "When an app confirms"): the start confirmation at window up, on a
 *  start whose back end started. The update service runs it once per process (a later window answers the first run)
 *  and never rejects; it is not awaited, so the show never waits for it, and nothing it throws leaves this function: a
 *  throw out of `ready-to-show` would end the process at every start (W5). */
function confirmUpdateAtWindowUp(): void {
  try {
    void updateServiceFor(backendPaths).confirmAtWindowUp()
  } catch (error) {
    log.warn('The update confirmation could not start', safeFailureForLog(error))
  }
}

/** App-update T7.5a part A2 (docs/app-updates.md §8.6 `update_applied`, and T7.9's `update_rolled_back`; Q1, Q4): at each
 *  unlock or create that opened the workspace, after the quit closure heard of it, the update service hands its audit
 *  hook the events it kept and empties the slot. On a start whose back end started only. Nothing it throws leaves this
 *  function: the hook runs inside the unlock's own `try` (registerWorkspaceIpc.ts), where a throw would turn an unlock
 *  that went through into a failed one. */
function handOverUpdateAuditAtUnlock(): void {
  try {
    updateServiceFor(backendPaths).workspaceUnlocked()
  } catch (error) {
    log.warn('The kept update audit events could not be handed over', safeFailureForLog(error))
  }
}

/** App-update T7.9 part B (docs/app-updates.md §5.7 "Older than the drive", "Later in a run"): main's `second-instance`
 *  and `activate` moments ask the update service to check the drive; a "yes" is kept for the run, and the gate learns it
 *  at its next call (no channel pushes it). No layout yet: no service to ask. Nothing it throws leaves this function: a
 *  listener's throw would end the process (the service's check never throws). */
function checkOlderThanDriveNow(): void {
  try {
    if (backendPaths !== null) updateServiceFor(backendPaths).checkOlderThanDrive()
  } catch (error) {
    log.warn('The older-than-drive check could not run', safeFailureForLog(error))
  }
}

// The `will-quit` / `activate` handlers live in `./shutdown` over ONE shared `isShuttingDown`
// closure (#238): a second quit during the teardown is prevented
// (the exit comes only from the teardown's finally), a Dock click during it opens no window, and
// the teardown's awaited middle is bounded by `SHUTDOWN_OVERALL_DEADLINE_MS`. Its ORDERING is
// unit-testable there (REL-4: abort in-flight streams BEFORE runtime.stop so a partial reply
// persists, mirroring the lock path). `ctx` is read at call time, not here.
const lifecycle = createAppLifecycleHandlers({
  // App-update T7.1 part A2: the lock's typed result goes to the lifecycle (an armed hand-off reads it).
  performShutdown: (outcome) => performShutdown(ctx, { outcome }),
  // #982: the closure passes a budget on the Linux `quit` leg only.
  emergencyLock: (options) => emergencyLock(ctx, {}, options),
  exit: (code) => {
    placeQuestion?.tidyUp() // #1146: never throws
    app.exit(code)
  },
  createWindow,
  // #910: the main window only; the hidden helper windows do not count.
  mainWindowCount: () => (mainWindow === null ? 0 : 1),
  platform: process.platform,
  quit: () => app.quit(),
  killSidecarChildren: killRegisteredSidecarChildren,
  log,
  // App-update T6.12: on a macOS cache-copy start, the main window's close quits while no workspace is unlocked; the
  // state is read at the close (null before the context exists).
  macCacheCopyClose: () => ({ macCacheCopy: macCacheCopyStart, state: ctx?.workspace.getState().state ?? null }),
  // App-update T7.9 part B (rulings Q6): so does a run older than the drive, read at the close: the third start mode by
  // its flag (fix round 1, B-4: no service is asked then), else an older-than-drive "yes" the update service keeps (a
  // later "yes"); no layout yet, no service to ask.
  olderThanDriveClose: () => ({
    olderThanDrive:
      olderThanDriveStart || (backendPaths !== null && updateServiceFor(backendPaths).keptOlderThanDrive() !== null),
    state: ctx?.workspace.getState().state ?? null
  }),
  // #1002: a Dock click after a session-end lock opens the window only onto an encrypted workspace's unlock screen.
  workspaceLocked: () => ctx?.workspace.getState().state === 'locked'
})

app.whenReady().then(() => {
  // #567 second layer, first and synchronous: the dictionary download starts a few milliseconds
  // after `ready`. Repeating the `session-created` call costs nothing and holds even if the
  // default session ever exists before that listener does.
  disableSpellCheckerDownloads(session.defaultSession)
  // #208 belt: `app.exit` above is immediate, but if ready ever races it, a secondary
  // instance must not reach initBackend() — its workspace.init() crash-sweep is the very
  // thing that shreds the primary's live working DB.
  if (!isPrimaryInstance) return
  // #964 (Linux), #977 (macOS): the POSIX signal legs. A SIGTERM (`kill`, `systemctl stop`, `launchctl stop`, a
  // forced restart), SIGINT (Ctrl+C) or SIGHUP (the terminal closed) locks the workspace at once and ends the app, as
  // a Windows session end does; Electron's own handler made it an ordinary quit that the close guard's question could
  // hold, and a second signal then killed the app unlocked. On macOS the usual quits a user starts (⌘Q, the menu, the
  // Dock, a log-out) are Apple Events, not signals, so this changes mostly quits that nobody is there to answer.
  // Registered HERE, after `ready`, never at module scope: Electron installs its own handlers for these signals
  // after the main script has run and so replaces any listener registered at load time (measured on Electron 43.8.6
  // Linux: a module-scope listener never fires; Electron's handlers are in place by `ready`; the same code path on
  // macOS, read from Electron's source). And FIRST in this callback, before anything that can throw (the back end,
  // the protocol, the menu, the window), so a throw there cannot skip it. Never removed: removing the last listener
  // leaves the signal at its default action, so the next one would kill the app with nothing locked.
  if (process.platform === 'linux' || process.platform === 'darwin') {
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
      process.on(signal, () => lifecycle.onTerminationSignal(signal))
    }
  }
  // #964: on Linux a lost session (the display or the D-Bus session bus gone, which is how a log-out usually arrives)
  // emits neither `before-quit` nor `will-quit`, only `quit`: that leg locks if nothing has. Linux only: macOS has no
  // lost-session exit, so there the leg would only add a lock to an `app.exit` that needs none (an update hand-off).
  if (process.platform === 'linux') app.on('quit', () => lifecycle.onQuitEvent())
  // #248: the macOS session-end leg. A system shutdown or restart reaches the app as a `powerMonitor` event (usable
  // only after `ready`); registered here, before the code that can throw, for the same reason as the signals.
  // UNVERIFIED on a Mac (#226): Electron's source posts it before the system's quit (`terminate:`, Electron PR
  // #24111); how much time the app gets is not measured. Either order is safe: these legs all share the quit closure
  // (`createAppLifecycleHandlers`), and `ctx` is read when they run.
  if (process.platform === 'darwin') powerMonitor.on('shutdown', () => lifecycle.onSessionEnd())
  perfMark('app_ready')
  // `app.getLocale()` is only meaningful after whenReady (R-L1: verified on Windows —
  // it returns a BCP-47 tag like "en-US"/"de"). Best guess until settings are readable.
  initMainI18n(app.getLocale())
  const backendT0 = performance.now()
  // #1024: a start that throws still answers the gate. The runner logs the failure by its code (never the message, which
  // names the drive's paths), removes what the partial start registered, and registers the failure state: the gate
  // says why and what helps, in its language, and offers "Copy details for support" (`backend-start.ts`).
  const startFailure = runBackendStart(initBackend, {
    trustedSenders,
    isDev,
    appVersion: app.getVersion(),
    paths: () => backendPaths,
    updates: updateServiceFor
  })
  backendStarted = startFailure === null
  olderThanDriveStart = startFailure !== null && 'olderThanDrive' in startFailure
  if (startFailure !== null && !('olderThanDrive' in startFailure)) tellUpdatesTheStartFailed()
  // #1024 review M-2: everything after the back end runs inside `runWindowStart`. A throw here (the app's own renderer
  // files, the menu, the window) used to open no window at all while this process held the single-instance lock, so
  // every later launch only "focused" a window that did not exist. Now: a native error box with fixed text in main's
  // language, the error's code in the log, and the app ends. The exit first runs the crash path's emergency lock, which
  // reaps what the back end may have started (the engine check's child) and leaves a workspace that never opened as it is.
  runWindowStart(
    () => {
      if (startFailure && !offlineGuardInstalled()) {
        // #1024: the offline tripwire is one of `initBackend`'s last steps, so a start that threw almost always never
        // installed it (final round: when it did, a second guard would log every remote connect twice, so it is asked).
        // Nothing in the failure state may reach the network, so it reads offline here, always; no workspace to ask.
        assertOfflinePosture({
          readPosture: () => ({ offlineMode: true, networkAllowed: false }),
          log: (m, meta) => log.info(m, meta),
          warn: (m, meta) => log.warn(m, meta)
        })
      }
      perfMark('backend_init_done', { ms: perfMs(backendT0) })
      // The renderer's one allowed timing mark: the WorkspaceGate (password prompt) became
      // visible. Hard allowlist, since the renderer is the untrusted boundary (M-S2); any
      // other payload is dropped. No-op unless HILBERTRAUM_PERF_LOG=1.
      ipcMain.on(IPC.perfMark, (_e, event: unknown) => {
        if (event === 'gate_visible') perfMark('gate_visible')
      })
      // #560: serve the built renderer on `hilbertraum://app/` before the first window loads it.
      const protocolT0 = performance.now()
      const appFiles = installAppProtocol(join(__dirname, '../renderer'))
      perfMark('app_protocol_installed', { ms: perfMs(protocolT0), files: appFiles })
      // #912: the app's own menu (`app-menu.ts`) instead of Electron's default one, whose View → Reload
      // drops a review change not saved yet and whose Toggle Developer Tools opens a console with
      // `window.api`; a released build has neither. Set before the first window, which takes it.
      Menu.setApplicationMenu(
        Menu.buildFromTemplate(appMenuTemplate({ platform: process.platform, packaged: app.isPackaged }))
      )
      createWindow()
    },
    {
      showErrorBox: (title, body) => dialog.showErrorBox(title, body),
      exit: (code) => {
        try {
          emergencyLock(ctx)
        } catch {
          /* best-effort, as in the crash handler below; the exit still comes */
        }
        app.exit(code)
      }
    }
  )

  // App-update T7.9 part B: the older-than-drive check at main's two event moments. For `activate` it comes before the
  // lifecycle's own listener, so before a window the Dock click may open. For `second-instance` the module-scope
  // listener (focus the main window, or open one) was registered first and runs first (fix round 1, A-8 / B-11): no
  // harm, since the gate learns a "yes" only at its next call, never from the event.
  app.on('second-instance', checkOlderThanDriveNow)
  app.on('activate', checkOlderThanDriveNow)
  app.on('activate', lifecycle.onActivate)
})

// #888: every quit (File → Exit, Ctrl+Q, Cmd+Q, Dock Quit) fires `before-quit` before it closes the
// windows. Each main window's close guard reads and clears this app-level flag: a close it prevents
// cancels that quit, so the guard quits again after the save. The quit an X starts on Windows and
// Linux (#910) comes after the main window has closed, so no guard reads it.
const quitRequests = trackQuitRequests(app)
// #936: from the moment a quit begins, the document-task queue starts nothing new (a quit the guard
// holds closes the OCR window while the main window saves). A guard's Keep open releases it.
holdQueueOnQuit(app, () => ctx?.docTasks?.holdQueueForQuit())

// #1002: the closure notes a quit that began after a session-end lock (a Dock click or an unlock then changes
// nothing). At module scope beside `will-quit`, so it is in place for every quit.
app.on('before-quit', lifecycle.onBeforeQuit)
app.on('will-quit', lifecycle.onWillQuit)

// Last-resort crash safety: a hard `uncaughtException` skips `will-quit`, so lock the vault
// (re-encrypt + shred the plaintext working DB) and reap the sidecar children before the process
// dies — `emergencyLock` (`./shutdown`, shared with the OS session-end handler, #248): best-effort
// and synchronous; the startup crash-recovery shred is the robust backstop on next launch.
process.on('uncaughtException', (err) => {
  try {
    // #1024 review L-3: the error's code and system call, never a file error's message (a path), and a line that cannot
    // throw itself (`String()` of an object with no prototype did, which skipped the emergency lock after it).
    log.error('Uncaught exception', safeFailureForLog(err))
    emergencyLock(ctx)
  } catch {
    /* best-effort — the lock is throw-safe inside; this keeps exit(1) the exit code regardless */
  }
  process.exit(1)
})
// An unhandled rejection is usually NOT fatal (e.g. a stray `void promise()`), so only log
// it — force-exiting here would turn a benign rejection into an app crash.
process.on('unhandledRejection', (reason) => {
  log.warn('Unhandled rejection', safeFailureForLog(reason)) // #1024 review L-3, as the crash line above
})

// A fallback only (#910): on Windows and Linux the main window's `closed` already quit, and Electron
// does not emit this event during a quit. It still keeps macOS open with no window.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
