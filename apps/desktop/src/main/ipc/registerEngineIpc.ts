import { BrowserWindow, dialog, type OpenDialogOptions } from 'electron'
import { guardedHandleFor } from './guarded-handle'
import { refreshGpuProbeAfterRuntimeInstall } from './registerBenchmarkIpc'
import { IPC } from '../../shared/ipc'
import type { AppContext } from '../services/context'
import type {
  AuditEventType,
  EngineDownloadJob,
  EngineDownloadPreview,
  EngineFileEnd,
  EngineFileEndReason,
  EngineFileRefusal,
  EngineFilesAnswer,
  EngineProblemFamily,
  EngineRecheckResult,
  EngineStatus,
  OcrInstallJob,
  OcrInstallStatus
} from '../../shared/types'
import {
  EngineDownloadManager,
  parseEngineDownloadRequest,
  planEngineSteps,
  previewEngineDownload,
  type EngineFamily,
  type EngineJobEnd,
  type PinSwitchHooks
} from '../services/runtime-download'
import { enginePinMode, setEngineJobProbe } from '../services/engine-pins'
import { EngineFileSet, NODE_ENGINE_FILE_FS, type EngineFileFs } from '../services/engine-files'
import { engineRootHoldsOtherSystems, readEngineStatus } from '../services/engine-offer'
import { offeredEngineFamilies } from '../../shared/engine-offer'
import { OcrInstallManager, assertNoOcrInstallPayload } from '../services/ocr-install'
import { registeredSidecarPids } from '../services/runtime/sidecar'
import {
  engineInstalled,
  engineProblemBuilds,
  engineProblemFor,
  type EngineProblemBuilds
} from '../services/runtime/engine-load'
import { engineProblemOffersReinstall } from '../../shared/engine-problem'
import { rearmLlamaConsumers, recheckEngines, restartChatOnRealEngine } from './engine-recheck'
import { modelBusyLane } from './model-busy'
import { startModelRuntime } from './registerModelIpc'
import { refreshOcrSlot, refreshTranscriberSlot } from '../services/compose-services'
import { workspaceAdmitsWork } from '../services/workspace-vault'
import { getSettings } from '../services/settings'
import { loadPolicy } from '../services/policy'
import { log } from '../services/logging'
import { zimErrorClass } from '../services/zim/error-class'
import { tMain } from '../services/i18n'
import type { RuntimeManager } from '../services/runtime'
import type { DownloadGates } from '../services/downloads'
import { isModelStarting } from '../../shared/runtime-status'

// IPC for the in-app engine (llama.cpp sidecar) downloader. Without the engine binary a
// started model falls back to the built-in demo runtime — this lets the user install the
// real engine from inside the app. The gates mirror the model downloader exactly (the
// policy ceiling AND the user's allowNetwork setting), re-checked HERE on every start.
// The OCR language-file installer (#410) lives here too — it shares the gates, but it is its
// own narrow service, not an engine family (`services/ocr-install.ts`).

/**
 * Is the chat engine's install dir in LIVE use? True while a model runtime is RUNNING or
 * still STARTING (full-audit 2026-07-11 CODE-13, review follow-up): `activeModelId()` is
 * null during a multi-GB load — the manager commits `current` only after health — but the
 * loading child is ALREADY executing from the llama_cpp dir, so an engine install begun
 * mid-start would still replace it. `status().startingModelId` names the in-flight start.
 * A model answering on the built-in DEMO runtime does not count (#532, the CODE-13 polish
 * candidate): the mock never executes the engine dir, and it is exactly what runs while the
 * engine is missing or refused — so the install or the repair the user needs is no longer
 * refused with "stop the model first". A start still counts: its ladder spawns the real binary.
 * Exported for the engine-download suite; the downloadEngine handler is the one consumer.
 */
export function chatEngineInUse(runtime: Pick<RuntimeManager, 'activeModelId' | 'status'>): boolean {
  const status = runtime.status()
  if (status.startingModelId != null) return true
  return runtime.activeModelId() !== null && status.backend !== 'mock'
}

/**
 * #516: is work running that an engine update's pause would cut off? On the chat engine: any
 * generation in either lane (an in-app answer, a local-API completion), a document task, a skill
 * run or the benchmark (`modelBusyLane`), a model that is still starting, a document translation,
 * or an image analysis. On either engine: an import, a re-index or a knowledge-pack article save
 * (the embedder; for audio, the voice engine). On the voice engine: a transcription or dictation.
 * Exported for the engine IPC suite.
 */
export function engineUpdateBusy(
  ctx: Pick<AppContext, 'runtime' | 'docTasks' | 'translateJobs' | 'ingestionActive' | 'vision'>,
  families: readonly string[]
): boolean {
  if (families.includes('llama_cpp')) {
    if (modelBusyLane(ctx) !== null) return true
    if (ctx.runtime.isGenerating?.() === true) return true
    // #599: a start still checking its weights counts too — an update then would resume the
    // previous model behind the user's back (`resumeChatModel`) and could undo their switch.
    if (isModelStarting(ctx.runtime.status())) return true
    if (ctx.translateJobs?.getActiveJob()) return true
    if (ctx.vision?.hasActiveJob?.() === true) return true
  }
  if (ctx.ingestionActive?.() === true) return true
  return families.includes('whisper_cpp') && whisperSidecarInUse()
}

/**
 * #516: stop everything that runs from the engine folders an update is about to replace. The
 * helpers come back by themselves on their next use (the lock teardown's `suspend()`s, never the
 * latching `stop()`; vision lets its idle sidecar go without the lock's purge of finished answers);
 * the chat model is brought back by the update's resume. Until the swap is over, any of them that
 * restarts waits at the spawn gate (`runtime/spawn-gate.ts`).
 */
async function pauseEngineUsers(ctx: AppContext, families: readonly string[]): Promise<void> {
  const stops: Array<Promise<unknown>> = []
  if (families.includes('llama_cpp')) {
    stops.push(
      ctx.runtime.stop({ startFollows: true }), // the update's resume starts it again (#600)
      ctx.embedder.suspend?.() ?? Promise.resolve(),
      ctx.reranker?.suspend?.() ?? Promise.resolve(),
      ctx.vision?.releaseRuntime?.() ?? Promise.resolve(),
      ctx.translator?.suspend?.() ?? Promise.resolve()
    )
  }
  if (families.includes('whisper_cpp')) stops.push(ctx.transcriber?.suspend?.() ?? Promise.resolve())
  await Promise.allSettled(stops)
}

/** #516: start `modelId` again after an update, unless the session moved on (locked, or another start). */
async function resumeChatModel(ctx: AppContext, modelId: string | null): Promise<void> {
  if (!modelId || !workspaceAdmitsWork(ctx.workspace)) return
  const status = ctx.runtime.status()
  if (status.running || isModelStarting(status)) return
  log.info('Engine update finished — starting the model again', { modelId })
  await startModelRuntime(ctx, modelId)
}

/**
 * #532: may `family` be installed again? Only while it holds a "files damaged" verdict this session —
 * the one refusal a fresh copy can fix — and not once a fresh copy was refused too (`afterInstall`,
 * #678: the renderer's own rule, so the check that holds matches what the screen offers). Engines the
 * verdict store does not cover (the knowledge-pack tools) never qualify.
 */
function repairable(family: EngineFamily): boolean {
  const problem = hasVerdicts(family) ? engineProblemFor(family) : null
  return problem !== null && engineProblemOffersReinstall(problem)
}

/** The engine families the verdict store covers (#530); the knowledge-pack tools are not one. */
function hasVerdicts(family: EngineFamily): family is EngineProblemFamily {
  return family === 'llama_cpp' || family === 'whisper_cpp'
}

/**
 * #678: the builds a reinstall of `families` replaces — the ones the OS refused. On a Kit a verdict
 * only the `cpu/` net reported is about the `cpu/` net: re-fetching the main build left it damaged
 * and brought the same offer back. Read after {@link repairable} admitted every family.
 */
function refusedBuilds(families: readonly EngineFamily[]): Partial<Record<EngineFamily, EngineProblemBuilds>> {
  const builds: Partial<Record<EngineFamily, EngineProblemBuilds>> = {}
  for (const family of families) {
    const refused = hasVerdicts(family) ? engineProblemBuilds(family) : null
    if (refused) builds[family] = refused
  }
  return builds
}

/**
 * Is ANY llama-server-backed sidecar's install dir in live use (F-32)? The E5 embedder, reranker,
 * vision and translation sidecars all execute the SAME `runtime/llama.cpp/<os>/` binary a
 * llama_cpp (re-)install replaces — not just the chat runtime CODE-13 covered. The CODE-11
 * per-family sidecar PID registry is the cheap unified signal (a live child ⇒ its family is in
 * use). Exported for the engine-download suite.
 */
export function llamaSidecarInUse(): boolean {
  return registeredSidecarPids('llama_cpp').length > 0
}

/** Is a whisper transcription/dictation child executing from `runtime/whisper.cpp/<os>/` (F-32)? */
export function whisperSidecarInUse(): boolean {
  return registeredSidecarPids('whisper_cpp').length > 0
}

/** Is a kiwix-serve / kiwix-manage child executing from `runtime/kiwix-tools/<os>/` (#339 P8-2)? */
export function kiwixToolsInUse(): boolean {
  return registeredSidecarPids('kiwix_tools').length > 0
}

/**
 * #843: what starts a job this registrar audits. Every engine and OCR job started here is one the user
 * confirmed in a dialog; an in-app updater will record the same audit types with its own trigger.
 */
const AUDIT_TRIGGER = 'user'

/**
 * #843: an engine job's audit metadata — code names, versions and counts only, from what the job
 * set out to fetch (`preview`, the same plan its dialog showed when it opened). Never the job's
 * `error`, which is friendly copy and can carry a drive path or a URL's failure text.
 */
function engineAuditMetadata(
  job: EngineDownloadJob,
  preview: EngineDownloadPreview,
  end?: Pick<EngineJobEnd, 'reason' | 'cause' | 'space'>
): Record<string, unknown> {
  const versions: Record<string, string> = {}
  for (const item of preview.items) versions[item.family] = item.version
  return {
    jobId: job.jobId,
    // The plan's kind, never rebuilt from the job's flags: one rule (`planEngineSteps`), so a kind
    // an in-app updater adds is recorded as planned.
    kind: preview.kind,
    families: [...(job.families ?? [])],
    versions,
    sizeBytes: preview.totalBytes,
    trigger: AUDIT_TRIGGER,
    ...(end?.reason ? { reason: end.reason } : {}),
    ...(end?.cause ? { cause: end.cause } : {}),
    // #986: a `noSpace` end's two byte counts, the figures its message named.
    ...(end?.space ? { neededBytes: end.space.neededBytes, freeBytes: end.space.freeBytes } : {})
  }
}

/** #516: a job that may pause the engine's users, and what its pause stopped. `resumed`: the install hook brought the
 *  model back, so the settle listener leaves it alone. */
interface PendingEngineUpdate {
  jobId: string
  modelId: string | null
  paused: boolean
  resumed: boolean
}

export interface RegisterEngineIpcOptions {
  /** The OCR installer (#410); tests inject one with a fake fetch and fake pins. */
  ocrInstaller?: OcrInstallManager
  /** The file way's reads and writes (T8.5b); the node one by default, a recording one in tests. */
  fileFs?: EngineFileFs
  /**
   * App-update §6.5 "The yaml and the notices" (T8.4): the refresh of the drive's yaml and notices at the end of a
   * pin-folder job that ended done, either way (`driveDefinitionsStep`, composed in main/index.ts). Absent: none.
   */
  driveDefinitions?: () => Promise<void>
}

/** How many file jobs' sets the registrar keeps for `engine:getJob` (the manager keeps few settled jobs too). */
const FILE_JOBS_KEPT = 8

/** The required families the offer after an update can name (§6.5 "Which families are offered"). */
const OFFER_FAMILIES: readonly EngineProblemFamily[] = ['llama_cpp', 'whisper_cpp']

/** T8.5b: the file job ends the window has a text for (the record's set (2)); any other reason reads `internal`. */
const FILE_END_REASONS: ReadonlySet<string> = new Set<EngineFileEndReason>([
  'wrongFiles',
  'missing',
  'copy',
  'cancelled',
  'noSpace',
  'incomplete',
  'install',
  'filesInUse',
  'fileMissing',
  'internal',
  'notReplaced'
])

/**
 * `engine:installFromFiles`'s argument, the consent's families: a list of the offer's family names, each once. Null for
 * anything else (refused `notOffered`: a family named is not offered).
 */
function fileWayFamilies(raw: unknown): EngineFamily[] | null {
  const families = (raw as { families?: unknown } | null)?.families
  if (!Array.isArray(families) || families.length === 0) return null
  if (!families.every((f): f is EngineProblemFamily => typeof f === 'string' && (OFFER_FAMILIES as readonly string[]).includes(f))) return null
  return [...new Set(families)]
}

/** A file job's end as the window reads it: the word and its values (never a text, never a path). */
function fileEndOf(end: EngineJobEnd, lists: ReturnType<EngineFileSet['outcome']>, lockedAtSwitch: boolean): EngineFileEnd {
  const reason = (end.reason !== null && FILE_END_REASONS.has(end.reason) ? end.reason : 'internal') as EngineFileEndReason
  return {
    reason,
    ...(reason === 'wrongFiles' ? { files: lists.files, missing: lists.missing } : {}),
    ...(reason === 'missing' ? { missing: lists.missing } : {}),
    ...(reason === 'notReplaced' ? { why: lockedAtSwitch ? ('locked' as const) : ('busy' as const) } : {}),
    ...(reason === 'noSpace' && end.space ? { space: { neededBytes: end.space.neededBytes, freeBytes: end.space.freeBytes } } : {})
  }
}

export function registerEngineIpc(
  ctx: AppContext,
  manager?: EngineDownloadManager,
  options: RegisterEngineIpcOptions = {}
): void {
  const ipcHandle = guardedHandleFor(ctx)
  const engine =
    manager ?? new EngineDownloadManager({ fetchImpl: fetch, log: (m, meta) => log.info(m, meta) })
  const ocrInstaller =
    options.ocrInstaller ?? new OcrInstallManager({ fetchImpl: fetch, log: (m, meta) => log.info(m, meta) })
  // Issue #323: a benchmark run BEFORE the chat engine existed persisted an empty stamped GPU
  // probe (PR #308 decision 6 — an honest "no card"), and nothing re-ran the probe until the
  // next unlock, the next check or "Try GPU again". Installing the chat engine is the moment
  // that answer can change, so it re-runs the once-per-session probe refresh — the benchmark
  // itself is not re-run, and a probe that already lists a device is left alone.
  // #516: the update in flight (the manager runs one job at a time), and what its pause stopped.
  // `resumed`: the install hook brought the model back, so the settle listener leaves it alone.
  let pendingUpdate: PendingEngineUpdate | null = null
  // The engine manager's "a job runs" test, for the post-update hook's prune (record §6.6 "The prune": it runs only
  // when no engine job runs; T8.5a).
  setEngineJobProbe(() => engine.activeJob() !== null)
  const fileFs = options.fileFs ?? NODE_ENGINE_FILE_FS
  /** T8.5b: each file job's chosen set and whether the lock refused its switch; the latest few (as the manager keeps them). */
  const fileJobs = new Map<string, { set: EngineFileSet; lockedAtSwitch: boolean }>()
  // T8.8 E9: the lock drops the names of the user's files every file job holds.
  ctx.forgetEngineFileNames = () => {
    for (const record of fileJobs.values()) record.set.forgetNames()
  }
  /** §6.5 "The audit events" (T8.5b): the jobs that write pin folders (`target: 'pinFolder'`), until their end is recorded. */
  const pinJobs = new Set<string>()
  const writesPinFolder = (job: EngineDownloadJob): boolean =>
    (job.families ?? []).some((f) => enginePinMode(ctx.paths.rootPath, ctx.bundledManifestsDir, f as EngineFamily).kind === 'pinFolder')

  /**
   * F-31 (record §6.6 "The switch"; T8.5a): what a job that writes a pin folder asks at its switch. (a) The update's busy
   * refusal (`engineUpdateBusy`) and the lock; (b) the pause of #516, which records the model it stopped on `update`;
   * (f) the users come back as after #516's update: the install hook on a switch that ended done, the settle listener on
   * every other end (both read `pendingUpdate`, which the starter sets to `update`), so `resume` itself does nothing.
   */
  const pinSwitchFor = (update: PendingEngineUpdate): PinSwitchHooks => ({
    busy: (families) => engineUpdateBusy(ctx, families),
    locked: () => !workspaceAdmitsWork(ctx.workspace),
    // T8.8 E2: what still runs, by the tests #516's update makes after its pause and release 1's start() makes for the
    // knowledge-pack tools.
    stillRunning: (families) =>
      families.filter((f) =>
        f === 'llama_cpp'
          ? chatEngineInUse(ctx.runtime) || llamaSidecarInUse()
          : f === 'whisper_cpp'
            ? whisperSidecarInUse()
            : f === 'kiwix_tools' && kiwixToolsInUse()
      ),
    pause: async (families) => {
      if (families.includes('llama_cpp')) {
        const status = ctx.runtime.status()
        update.modelId = status.running ? status.modelId : (status.startingModelId ?? null)
      }
      update.paused = true
      await pauseEngineUsers(ctx, families)
    },
    resume: async () => undefined,
    ...(options.driveDefinitions ? { driveDefinitions: options.driveDefinitions } : {})
  })

  engine.onInstalled((families, programs) => {
    if (families.includes('llama_cpp')) {
      // #372: a new runtime binary may load what the old one could not (a pin that adds an
      // architecture) — every model the ladder latched as unloadable this session is re-armed.
      // #530: and every other consumer's failed-start latch with it (the embedder's used to need
      // a lock/unlock), and the old binary's load verdict no longer describes the new one — a
      // refusal of the new binary re-reports itself on its first spawn (the probe just below).
      // #532: one that still says "files damaged" is then marked as about this fresh copy (#678:
      // either fresh copy, when the job replaced the `cpu/` net too).
      // #654: this call is the install's re-arm, verdict or not — the store's `installed` drop
      // heals nothing on its own (`rearmWhenChatEngineHeals` answers `started` only).
      engineInstalled('llama_cpp', programs.llama_cpp)
      rearmLlamaConsumers(ctx)
      // #532: a model the demo runtime stands in for comes back on the real engine, as after a
      // healed "Check again" — after the probe refresh, so the ladder reads this computer's answer.
      // #516: after an update, the model its pause stopped comes back the same way.
      const update = pendingUpdate?.paused ? pendingUpdate : null
      if (update) update.resumed = true
      void refreshGpuProbeAfterRuntimeInstall(ctx)
        .then(() => (update ? resumeChatModel(ctx, update.modelId) : restartChatOnRealEngine(ctx)))
        .catch((err: unknown) => {
          log.warn('Restarting the model after the engine install failed', { error: String(err) })
        })
    }
    // #497: the voice engine just arrived — when the speech model is already on the drive the
    // transcriber selects NOW, so the composer mic appears without a restart (the model-download
    // twin of this hook is `AppContext.onModelInstalled`). Never throws; a null slot only.
    if (families.includes('whisper_cpp')) {
      engineInstalled('whisper_cpp', programs.whisper_cpp) // #530/#532: a new binary; a refusal re-reports
      refreshTranscriberSlot(ctx)
    }
    // #339 P8-2: the knowledge-pack tools just arrived — the packs panel's status re-resolves
    // the binaries on its next read, and the searchability cache key carries the tools
    // fingerprint (rag-design §17 D-Z11/D-Z15), so one background reconcile re-probes every
    // pack with the new bundle and announces the result through `packs:changed`. Only while
    // the workspace still admits work: a lock that landed mid-download owns the teardown.
    if (families.includes('kiwix_tools') && ctx.zim && workspaceAdmitsWork(ctx.workspace)) {
      ctx.zim.reconcile(ctx.db).catch((err) => {
        // A lock that lands mid-pass aborts it by design — not a failure worth a warning.
        if (err instanceof Error && err.name === 'AbortError') return
        // The class, never `String(err)`: a failed start or an fs error names a path (#712).
        log.warn('Knowledge-pack reconcile after the tools install failed', { error: zimErrorClass(err) })
      })
    }
  })

  // #843: every engine job the user confirmed is recorded — once when it starts, once when it ends
  // (finished, or failed with a content-free reason: `cancelled` and `networkOff` included). A job
  // refused before it exists (a closed gate, nothing to do) records nothing, as a model download's.
  // The recorder buffers while the workspace is locked, so a lock in the middle needs nothing here.
  // The start is recorded when `start()` resolves. A job cannot settle before that: `start()` returns
  // before its run's first file operation completes, and the handler resumes on the next microtask.
  // `start()` stores every job's plan before it returns, so `preview` is always there; the null arm is
  // a type guard, never a second rule. Never throws: an audit fault must not fail the install it records.
  const auditEngine = (
    type: AuditEventType,
    job: EngineDownloadJob,
    preview: EngineDownloadPreview | null,
    end?: EngineJobEnd
  ): void => {
    try {
      if (!preview) {
        log.warn('Engine job audit skipped: no plan recorded for the job', { jobId: job.jobId, type })
        return
      }
      const metadata: Record<string, unknown> = {
        ...engineAuditMetadata(job, preview, end),
        // §6.5 "The audit events" (T8.5b): a pin-folder job, either way, and the file way's end.
        ...(pinJobs.has(job.jobId) ? { target: 'pinFolder' } : {}),
        ...(end && fileJobs.has(job.jobId) ? { source: 'file' } : {})
      }
      const families = (metadata.families as string[]).join(', ')
      const verb = type === 'engine_install_started' ? 'started' : type === 'engine_install_finished' ? 'finished' : 'failed'
      const message =
        type === 'engine_install_file_started' ? `Engine install from a file started: ${families}` : `Engine ${preview.kind} ${verb}: ${families}`
      ctx.audit?.(type, message, metadata)
    } catch (err) {
      log.warn('Engine job audit failed', { jobId: job.jobId, type, error: String(err) })
    }
  }
  engine.onSettled((job, end) => {
    auditEngine(job.status === 'done' ? 'engine_install_finished' : 'engine_install_failed', job, end.preview, end)
    pinJobs.delete(job.jobId)
  })

  // #516: a failed or cancelled update (or one the install hook did not resume) brings back the
  // model its pause stopped. The helpers need nothing: they restart on their next use.
  engine.onSettled((job) => {
    const update = pendingUpdate
    if (!update || update.jobId !== job.jobId) return
    pendingUpdate = null
    if (!update.paused || update.resumed) return
    void resumeChatModel(ctx, update.modelId).catch((err: unknown) => {
      log.warn('Restarting the model after the engine update failed', { error: String(err) })
    })
  })

  // #782: switching internet access off stops the running engine and OCR installs (settings:update
  // calls this). Each manager runs one job at a time; both can run at once.
  ctx.installsNetworkSwitched = (on, onStopped) => {
    engine.networkSwitched(on, onStopped)
    ocrInstaller.networkSwitched(on, onStopped)
  }

  // #842: every engine call below (the status, the install and repair, the update) reads the pins
  // from `ctx.bundledManifestsDir`, the app's own `runtime-sources.yaml`, never the drive overlay
  // (`ctx.manifestSources.overlay`, F-28), which holds the drive's copy. A new app on a drive whose
  // manifests were not refreshed then compared the engine with the drive's old pin, found it
  // current, and never offered its update. One source for all of them, so the notice never offers
  // what the update would refuse.
  const gates = (): DownloadGates => {
    const { policy } = loadPolicy(ctx.paths.configPath, (m) => log.warn(m), { isDev: ctx.isDev })
    const settingAllows = ctx.workspace.isUnlocked() && getSettings(ctx.db).allowNetwork
    return { policyAllows: policy.network.allowModelDownloads, settingAllows }
  }

  /**
   * #516 "Update the AI engine": download, verify and (#1000) unpack the pinned build(s) into their
   * staging folders while everything keeps running, then — in the manager's `beforeReplace`, after the
   * last copy is staged — refuse if work started meanwhile (during the download or the unpack), pause
   * what runs from the folders being replaced, check that nothing still does, and let the swap happen.
   * A download or unpack that fails or is cancelled never reaches the pause, so nothing stops for it.
   * Whatever happens after the pause, the model comes back (the install hook on success, the settle
   * listener otherwise).
   */
  const startEngineUpdate = async (families: EngineFamily[]): Promise<EngineDownloadJob> => {
    // F-31 (record §6.6 "The switch" (a); T8.5a): a family whose job writes its pin folder is refused for a busy engine
    // only at its switch, and only where an entry stands at `<os>@<P>`; the refusal up front stays release 1's.
    const release1 = families.filter((f) => enginePinMode(ctx.paths.rootPath, ctx.bundledManifestsDir, f).kind === 'release1')
    if (release1.length > 0 && engineUpdateBusy(ctx, release1)) throw new Error(tMain('main.engine.updateBusy'))
    const update: PendingEngineUpdate = { jobId: '', modelId: null, paused: false, resumed: false }
    const job = await engine.start({
      rootPath: ctx.paths.rootPath,
      manifestsDir: ctx.bundledManifestsDir,
      gates: gates(),
      families,
      update: true,
      pinSwitch: pinSwitchFor(update),
      beforeReplace: async () => {
        // What this job replaces (an update skips families that are already current).
        const replacing = (update.jobId && engine.get(update.jobId).families) || families
        if (!workspaceAdmitsWork(ctx.workspace)) throw new Error(tMain('main.settings.locked'))
        if (engineUpdateBusy(ctx, replacing)) throw new Error(tMain('main.engine.updateBusy'))
        if (replacing.includes('llama_cpp')) {
          // A start in flight was refused just above; `startingModelId` is the belt to that brace.
          const status = ctx.runtime.status()
          update.modelId = status.running ? status.modelId : (status.startingModelId ?? null)
        }
        update.paused = true
        // T8.8 E4: this pause stops what the pin-folder switch's install hook may already have brought back, so the
        // model comes back again at the job's end (the install hook on these families, else the settle listener).
        update.resumed = false
        await pauseEngineUsers(ctx, replacing)
        const stillInUse =
          (replacing.includes('llama_cpp') && (chatEngineInUse(ctx.runtime) || llamaSidecarInUse())) ||
          (replacing.includes('whisper_cpp') && whisperSidecarInUse())
        if (stillInUse) throw new Error(tMain('main.engine.updateBusy'))
      }
    })
    update.jobId = job.jobId
    pendingUpdate = update
    return job
  }

  // #530 "Check again": no payload; drive-local spawns only. Admission-gated like every
  // engine action — a re-check that re-arms sidecars must not run under a lock teardown.
  ipcHandle(IPC.recheckEngine, async (): Promise<EngineRecheckResult> => {
    if (!workspaceAdmitsWork(ctx.workspace)) throw new Error(tMain('main.settings.locked'))
    return recheckEngines(ctx)
  })

  // App-update §6.5 (T8.5a): the status read from the folders the lookup chooses, with the offer's `afterUpdate` and
  // `interrupted`, and a damaged pin folder reported as the damaged-files problem (§6.6 "The lookup").
  ipcHandle(
    IPC.getEngineStatus,
    (): Promise<EngineStatus> => readEngineStatus({ rootPath: ctx.paths.rootPath, manifestsDir: ctx.bundledManifestsDir })
  )

  /**
   * The request the renderer sent, validated — the same for `engine:plan` and `engine:download`, so
   * the preview a dialog shows and the job its Confirm starts are selected from one request. #532:
   * "Install … again" re-fetches an engine that is on the drive and current by its marker — admitted
   * only for a family whose files the OS loader found damaged this session.
   */
  const admittedRequest = (raw: unknown): ReturnType<typeof parseEngineDownloadRequest> => {
    const request = parseEngineDownloadRequest(raw)
    if (request.reinstall && !(request.families ?? []).every(repairable)) {
      throw new Error(tMain('main.engine.nothingToRepair'))
    }
    return request
  }

  // #843: what a request would fetch, for its confirmation dialog — the step selection `start()`
  // runs (`planEngineSteps`), with the same pins and, for a reinstall, the same refused builds. The
  // payload is the one Confirm then sends to `engine:download` unchanged: main keeps no consent
  // token, it checks the gates on every start. Read-only: no network, no write.
  ipcHandle(IPC.getEnginePlan, (_e, raw?: unknown): EngineDownloadPreview => {
    const request = admittedRequest(raw)
    const preview = previewEngineDownload({
      rootPath: ctx.paths.rootPath,
      manifestsDir: ctx.bundledManifestsDir,
      ...request,
      ...(request.reinstall ? { reinstallBuilds: refusedBuilds(request.families ?? []) } : {})
    })
    // §6.5 "The consent" (T8.5b): `updates.engine.confirm.perSystem` stands when the root holds an app of another system.
    return { ...preview, otherSystems: engineRootHoldsOtherSystems(ctx.paths.rootPath) }
  })

  const startEngineJob = async (request: ReturnType<typeof parseEngineDownloadRequest>): Promise<EngineDownloadJob> => {
    // #516: an update downloads first and pauses the engine's users only for the swap.
    if (request.update) return startEngineUpdate(request.families ?? [])
    // F-31 (T8.5a): an install or a reinstall that writes a pin folder pauses at its switch as an update does.
    const update: PendingEngineUpdate = { jobId: '', modelId: null, paused: false, resumed: false }
    const job = await engine.start({
      rootPath: ctx.paths.rootPath,
      manifestsDir: ctx.bundledManifestsDir,
      gates: gates(),
      pinSwitch: pinSwitchFor(update),
      ...request,
      // #678: what the reinstall replaces — the builds the OS refused, the `cpu/` net included.
      ...(request.reinstall ? { reinstallBuilds: refusedBuilds(request.families ?? []) } : {}),
      // CODE-13 (full-audit 2026-07-11): a llama_cpp (re-)install replaces the dir the
      // LIVE chat sidecar executes from — the manager refuses a job that would touch it
      // while a model runtime is up OR still starting (friendly copy; stop the model first).
      // The demo runtime is not "up" here (#532): it never executes that dir.
      chatRuntimeActive: chatEngineInUse(ctx.runtime),
      // F-32 (full-audit 2026-07-16): widen the guard per family — refuse a llama_cpp install
      // while ANY llama-server sidecar (embedder/reranker/vision/translation) has a live child,
      // and a whisper_cpp install mid-transcription/dictation. Installs touching only the other
      // family still proceed, and so does a repair of the `cpu/` net alone (#678: no sidecar runs it).
      llamaSidecarActive: llamaSidecarInUse(),
      whisperActive: whisperSidecarInUse(),
      // #339 P8-1 R-e / P8-2: a kiwix_tools (re-)install replaces the dir a live
      // kiwix-serve / kiwix-manage child executes from — refused while one is registered.
      kiwixToolsActive: kiwixToolsInUse()
    })
    update.jobId = job.jobId
    pendingUpdate = update
    return job
  }

  ipcHandle(IPC.downloadEngine, async (_e, raw?: unknown): Promise<EngineDownloadJob> => {
    // #339 P8-2: the OPTIONAL argument. Absent = the default install (required families
    // only — the manager never reaches an optional family without it). The consent dialog
    // sends `{ families: ['kiwix_tools'] }` after the licence acknowledgement; the payload
    // is renderer input and is validated against the code's own family names.
    const request = admittedRequest(raw)
    const job = await startEngineJob(request)
    if (writesPinFolder(job)) pinJobs.add(job.jobId)
    auditEngine('engine_install_started', job, engine.jobPreview(job.jobId))
    return job
  })

  // ---- App-update §6.5 "The file way" (T8.5b): `engine:installFromFiles` ----

  /**
   * Set (1) of "Refusals and failures", in the record's order, each tested before the file window and again after it
   * (the offer tested again at the job's start). `families` null: the argument named no family the offer can name.
   */
  const fileWayRefusal = async (families: EngineFamily[] | null): Promise<EngineFileRefusal | null> => {
    if (!workspaceAdmitsWork(ctx.workspace)) return 'locked'
    if (engine.activeJob() !== null) return 'alreadyRunning'
    if (families === null) return 'notOffered'
    const rootPath = ctx.paths.rootPath
    const manifestsDir = ctx.bundledManifestsDir
    const release1 = families.filter((f) => enginePinMode(rootPath, manifestsDir, f).kind === 'release1')
    if (release1.length > 0 && engineUpdateBusy(ctx, release1)) return 'updateBusy'
    // "When the offer stands", whole (T8.0h S4): the trigger, no `updates/applying/`, an app in `updates/previous/`, and
    // each family named offered now.
    const status = await readEngineStatus({ rootPath, manifestsDir })
    // T8.8 E13: a family whose problem is its pin folder's damage is not left out: the file way repairs that folder
    // (its notice offers it). Any other problem leaves the family out, as the offer does.
    const held = OFFER_FAMILIES.filter((f) => {
      const problem = engineProblemFor(f)
      return problem !== null && problem.pinFolder !== true
    })
    const offered = offeredEngineFamilies(status, held)
    if (status.afterUpdate !== true || !families.every((f) => offered.includes(f))) return 'notOffered'
    let steps
    try {
      steps = planEngineSteps({ rootPath, manifestsDir, families, update: true }).steps
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      if (message === tMain('main.engine.noSources')) return 'noSources'
      if (message === tMain('main.engine.noHostBuild')) return 'noHostBuild'
      return 'notOffered'
    }
    if (steps.some((s) => s.pin === undefined)) return 'notOffered'
    // No chosen file can match an archive whose pin has no sha256 or no size.
    if (steps.some((s) => s.plan.placeholderHash || s.sizeBytes === null)) return 'placeholderHash'
    return null
  }

  /** §6.5 "The file way: the window and the files": the system's file window, one or several files at once. */
  const chooseEngineFiles = async (): Promise<string[]> => {
    const options: OpenDialogOptions = {
      title: tMain('main.dialog.importEngine'),
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: tMain('main.dialog.filterEngine'), extensions: ['zip', 'gz'] },
        { name: tMain('main.dialog.filterAll'), extensions: ['*'] }
      ]
    }
    const win = BrowserWindow.getFocusedWindow()
    const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return canceled ? [] : filePaths
  }

  /** A job as the window reads it: a file job with its `ignored` list, and its end's word and values once it has ended. */
  const jobView = (job: EngineDownloadJob): EngineDownloadJob => {
    const record = fileJobs.get(job.jobId)
    if (!record) return job
    const lists = record.set.outcome()
    const end = engine.endOf(job.jobId)
    return {
      ...job,
      ignored: lists.ignored,
      ...(end !== null && end.reason !== null ? { fileEnd: fileEndOf(end, lists, record.lockedAtSwitch) } : {})
    }
  }

  ipcHandle(IPC.installEngineFromFiles, async (_e, raw?: unknown): Promise<EngineFilesAnswer> => {
    const families = fileWayFamilies(raw)
    const before = await fileWayRefusal(families)
    if (before !== null) return { answer: 'refused', word: before }
    const paths = await chooseEngineFiles()
    if (paths.length === 0) return { answer: 'cancelled' }
    const again = await fileWayRefusal(families)
    if (again !== null) return { answer: 'refused', word: again }
    // The copy stops at its next chunk once the workspace no longer admits work (a lock ends the job `cancelled`).
    const record = { set: new EngineFileSet(paths, fileFs, () => !workspaceAdmitsWork(ctx.workspace)), lockedAtSwitch: false }
    const update: PendingEngineUpdate = { jobId: '', modelId: null, paused: false, resumed: false }
    const hooks = pinSwitchFor(update)
    let job: EngineDownloadJob
    try {
      job = await engine.start({
        rootPath: ctx.paths.rootPath,
        manifestsDir: ctx.bundledManifestsDir,
        // §6.5 "The file way, the internet switch and the policy": neither gates it; it uses no network.
        gates: { policyAllows: true, settingAllows: true },
        families: families!,
        update: true,
        archiveSource: record.set,
        pinSwitch: { ...hooks, locked: () => (record.lockedAtSwitch = hooks.locked()) }
      })
    } catch {
      // A refusal the start itself makes between the test and the job (another job, a plan changed under it).
      return { answer: 'refused', word: engine.activeJob() !== null ? 'alreadyRunning' : 'notOffered' }
    }
    update.jobId = job.jobId
    pendingUpdate = update
    fileJobs.set(job.jobId, record)
    for (const old of [...fileJobs.keys()].slice(0, Math.max(0, fileJobs.size - FILE_JOBS_KEPT))) fileJobs.delete(old)
    pinJobs.add(job.jobId)
    auditEngine('engine_install_file_started', job, engine.jobPreview(job.jobId))
    return { answer: 'started', job: jobView(job) }
  })

  ipcHandle(IPC.getEngineJob, (_e, jobId: string): EngineDownloadJob => jobView(engine.get(jobId)))

  ipcHandle(
    IPC.cancelEngineDownload,
    (_e, jobId: string): EngineDownloadJob => jobView(engine.cancel(jobId))
  )

  // ---- In-app OCR language-file install (#410) ----
  // OCR is not an engine family: its own installer (`services/ocr-install.ts`) fetches the
  // code-pinned language files into `ocr/`, then `refreshOcrSlot` activates the engine without a
  // restart. Same gates as the engine (re-checked on every start); pre-unlock like the rest of
  // this registrar (the setting reads as off while locked, so a locked install is refused).
  const ocrSources = () => ({
    rootPath: ctx.paths.rootPath,
    overlayManifestsDir: ctx.manifestSources.overlay,
    bundledManifestsDir: ctx.bundledManifestsDir
  })

  ipcHandle(IPC.getOcrInstallStatus, (): Promise<OcrInstallStatus> => ocrInstaller.status(ocrSources()))

  ipcHandle(IPC.installOcr, (_e, ...args: unknown[]): Promise<OcrInstallJob> => {
    // The install takes NO payload — what is installed is pinned in code, never renderer input.
    assertNoOcrInstallPayload(args)
    return ocrInstaller.start({
      ...ocrSources(),
      gates: gates(),
      activate: () => refreshOcrSlot(ctx),
      // #843: the job's start and end reach the activity log (language codes and counts only), with
      // the trigger the engine rows carry: the rows are permanent, and an app update records its own.
      audit: (type, message, metadata) => ctx.audit?.(type, message, { ...metadata, trigger: AUDIT_TRIGGER })
    })
  })

  ipcHandle(IPC.getOcrInstallJob, (_e, jobId: unknown): OcrInstallJob =>
    ocrInstaller.get(typeof jobId === 'string' ? jobId : '')
  )

  ipcHandle(IPC.cancelOcrInstall, (_e, jobId: unknown): OcrInstallJob =>
    ocrInstaller.cancel(typeof jobId === 'string' ? jobId : '')
  )
}
