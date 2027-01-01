import { app } from 'electron'
import { guardedHandleFor } from './guarded-handle'
import { statSync } from 'node:fs'
import { EVENTS, IPC } from '../../shared/ipc'
import type { AppContext } from '../services/context'
import { afterUpdateAnswer } from '../services/updates/after-update'
import type {
  AfterUpdateInfo,
  AppSettings,
  EffectiveReadSample,
  LiveRecommendation,
  ModelFileVerdict,
  ModelInfo,
  ModelState,
  RuntimeInstallInfo,
  RuntimeStatus,
  SpeedSampleIdentity
} from '../../shared/types'
import type { ModelManifest } from '../../shared/manifest'
import { fileErrorCode, readRuntimeMarker } from '../services/assets'
import { llamaServerDir } from '../services/runtime/sidecar'
import { clearModelLoadLatch } from '../services/runtime/factory'
import { isHeldCode, isModelFileHeldError, ModelFileHeldError, readModelFiles } from '../services/runtime/model-file-hold'
import {
  buildModelList,
  checksumCacheStats,
  checksumCacheView,
  computeInstallState,
  createSettingsHashStore,
  discoverModelManifests,
  graphicsBudgetMib,
  invalidateChecksum,
  knownVerdicts,
  launchContextTokens,
  machineRamGb,
  manifestFiles,
  noManifestSources,
  recommendChatModelId,
  cardEvidenceFor,
  selectModel,
  weightPath,
  type BuildModelListOptions,
  type PickerSpeedSignal
} from '../services/models'
import { getSettings, updateSettings } from '../services/settings'
import { nextStartMemoryFor, nextStartUsesGpu, type NextStartMemory } from '../services/performance'
import { notifyPerformanceChanged } from './performance-notify'
import {
  rerankerPostureInputsChanged,
  type RerankerPostureSnapshot
} from '../services/rag/device-posture'
import {
  latestEffectiveRead,
  preferCandidate,
  setEffectiveReadObserver,
  suppressNextModelLoadSample
} from '../services/read-speed'
import { detectSystem } from '../services/benchmark'
import { machineKey } from '../services/performance'
import { effectiveReadPatch, eligiblePersistedSample } from '../services/benchmark-persistence'
import type { Db } from '../services/db'
import { developerLeniency } from '../services/policy'
import { rearmStartRefusals } from '../services/model-start-check'
import { mainUiLanguage, tMain } from '../services/i18n'
import { workspaceAdmitsWork } from '../services/workspace-vault'
import { log } from '../services/logging'
import { perfMark, perfMs } from '../services/perf'
import { isChatStreaming } from './inflight'

// IPC for model discovery/selection + runtime start/stop (spec §9.1).
// The hardware profile comes from the persisted benchmark (`lastBenchmark`),
// falling back to UNKNOWN until the user runs the benchmark for the first time.

/**
 * The memory inputs the chat ★ pick goes by (§6.6; PR #308 audit decisions 6 and 9): the class
 * and the BUDGET device for the NEXT start, read through `nextStartMemoryFor` from the
 * ELIGIBLE persisted probe (`eligibleGpuProbe`, PR #303 audit M8.3: a probe stamped with
 * another machine's key supplies nothing, an unstamped legacy one stays eligible) and the two
 * GPU flags — the same call `probeAndPersistGpu` and the Performance screen make, so the
 * Models ★ and the benchmark can never name different cards. Exported for the seam test,
 * which pins what the `listModels` handler feeds `buildModelList`.
 */
export function pickerMemoryFor(
  s: AppSettings
): Pick<BuildModelListOptions, 'memoryClass' | 'graphicsBudgetMb' | 'cardEvidence'> {
  const here = machineKey(detectSystem())
  const next = nextStartMemoryFor(s, here)
  // The budget is the device's FREE figure (else total − 1024), raw MiB — decision 10; the same
  // `graphicsBudgetMib` call `probeAndPersistGpu` makes for the benchmark.
  // §6.8: what earlier starts on this machine's card showed, so a model seen landing only partly
  // on it is not recommended for it again.
  return {
    memoryClass: next.memoryClass,
    graphicsBudgetMb: graphicsBudgetMib(next.device),
    cardEvidence: cardEvidenceFor(s, here)
  }
}

/**
 * The §6.5 speed signal the chat ★ goes by (issue #95): the persisted Diagnostics pairing
 * (tok/s + the model that produced it, issue #52), derived fresh from `lastBenchmark` on every
 * call — stateless, never compounds. Shared by the `listModels` handler and the Performance
 * snapshot's live recommendation so both surfaces read one signal.
 *
 * Sample identity (issue #322, §6.5 2026-09-06 amendment, owner-confirmed): a sample that
 * carries `speedIdentity` counts only when the NEXT start (`nextStartMemoryFor`) runs on a path
 * NO FASTER than the one the sample was measured on — the crawl is an upper bound on what a
 * slower path can do, never evidence about a faster one:
 *   - measured on the card, next start on the SAME card → counts;
 *   - measured on the card, next start on the processor (GPU switched off, auto-disabled) →
 *     counts (the processor will be slower still; dropping it would move the pick UP on the
 *     slowest configuration the machine has);
 *   - measured on the processor (the ladder's CPU rung, whatever the class was), next start on
 *     the card → dropped (a processor crawl says nothing about the card);
 *   - measured on a DIFFERENT card → dropped (ambiguous without the sizes; rare);
 *   - measured on the mock runtime → never counts (its figures are not the machine's).
 * The context is recorded but not matched — the step-down is an order-of-magnitude crawl gate
 * on a decode figure, and the context is a setting users change often. A legacy sample without
 * the field keeps steering exactly as before.
 */
function speedSignalFor(s: AppSettings): PickerSpeedSignal | null {
  const last = s.lastBenchmark
  if (!last) return null
  const identity = last.speedIdentity
  if (identity && !sampleCountsForNextStart(identity, nextStartMemoryFor(s, machineKey(detectSystem())))) return null
  return {
    tokensPerSecond: last.tokensPerSecond,
    measuredModelId: last.measuredModelId ?? null
  }
}

/** The one-directional rule above, pure: does a sample measured under `identity` describe `next`? */
function sampleCountsForNextStart(identity: SpeedSampleIdentity, next: NextStartMemory): boolean {
  if (identity.backend === 'mock') return false
  // The path the sample was measured on: the card only when the ladder actually landed there
  // under a card class; a CPU rung (or an unknown backend) under any class is the processor.
  const measuredOnCard = identity.backend === 'gpu' && identity.memoryClass !== 'cpu'
  if (!nextStartUsesGpu(next)) return true // the processor is never faster than what was measured
  if (!measuredOnCard) return false // a processor crawl says nothing about the card
  return (identity.deviceName ?? null) === (next.device?.name ?? null)
}

/**
 * The LIVE chat recommendation for the next start (PR #308 audit decision 8, finding R4), from
 * the SAME inputs the `listModels` handler feeds `buildModelList`: `pickerMemoryFor(s)` (class +
 * budget), `machineRamGb()` (whole GB — `buildModelList` reads `opts.machineRamGb` as is) and
 * `speedSignalFor(s)`; the two `??` defaults mirror `buildModelList`'s own. `buildPerformanceSnapshot`
 * returns it as `PerformanceSnapshot.recommendation`, so the Performance verdict and its "Start …
 * and measure" target can never diverge from the Models ★ — the saved
 * `lastBenchmark.recommendedModelId` is what the check said at the time and is left untouched.
 */
export function liveChatRecommendation(s: AppSettings, manifests: ModelManifest[]): LiveRecommendation {
  const memory = pickerMemoryFor(s)
  const basis = memory.memoryClass ?? 'cpu'
  const modelId = recommendChatModelId(
    manifests,
    { memoryClass: basis, ramGb: machineRamGb(), budgetMb: memory.graphicsBudgetMb ?? null, card: memory.cardEvidence ?? null },
    speedSignalFor(s)
  )
  return { modelId, basis }
}

/**
 * Start the runtime for a chat model with nobody waiting for the answer: after unlock, after an engine install or a
 * "Check again". Throws on any refusal, as {@link startRequestedModel} does; its callers log it. #1102: a model file held
 * by another program is told in the notice bar as well, or the model would just not be there.
 */
export async function startModelRuntime(ctx: AppContext, modelId: string): Promise<RuntimeStatus> {
  try {
    return await startRequestedModel(ctx, modelId)
  } catch (err) {
    if (isModelFileHeldError(err)) ctx.runtimeNotice?.(err.message, 'models')
    throw err
  }
}

/**
 * Start the runtime for a chat model, enforcing the spec §7.4 install gate. Throws on any refusal, in the words the
 * screen that asked shows.
 */
async function startRequestedModel(ctx: AppContext, modelId: string): Promise<RuntimeStatus> {
  // #599: "starting" counts from the request — the weight check below takes minutes on a freshly
  // copied drive, and a refusal in that window must say "is starting", not "start one first".
  const release = ctx.runtime.beginStartRequest()
  try {
    return await startModelRuntimeNow(ctx, modelId)
  } catch (err) {
    // The screen has the sentence; the log is where support can see it, wherever in the start the hold was met.
    if (isModelFileHeldError(err)) log.warn('Model start ended: another program holds a file of the model', { modelId })
    throw err
  } finally {
    release()
  }
}

/**
 * #959: what the checksum cache says about each manifest's files right now (`knownVerdicts`: no hashing, a read-only
 * view of the settings). A pass that may write the cache takes one before and one after and pushes the Performance
 * refresh only when a verdict moved, so the screen follows a file check without a reopen and a pass that merely
 * confirms the cache sends nothing. Null when the workspace cannot be read (locked mid-pass): nothing to announce.
 */
function snapshotVerdicts(ctx: AppContext, manifests: readonly ModelManifest[]): Map<string, ModelFileVerdict> | null {
  try {
    const s = getSettings(ctx.db)
    return knownVerdicts(manifests, ctx.paths.rootPath, {
      developerMode: developerLeniency(ctx, s.developerMode),
      hashStore: checksumCacheView(s.checksumCache, ctx.paths.rootPath)
    })
  } catch {
    return null
  }
}

/** One Performance push when any verdict differs between the two snapshots (#959). */
function pushIfVerdictsChanged(
  before: Map<string, ModelFileVerdict> | null,
  after: Map<string, ModelFileVerdict> | null
): void {
  if (!before || !after) return
  for (const [id, verdict] of after) {
    if (before.get(id) !== verdict) {
      notifyPerformanceChanged()
      return
    }
  }
}

/**
 * `computeInstallState` for an action of the user. #1102: a file it cannot read threw the raw error onto the screen, with
 * the full path in it. A held file is said as that; any other read error does not end by waiting, so the file failed its
 * check. Anything that is no read error is rethrown.
 */
async function checkInstallState(
  manifest: ModelManifest,
  rootPath: string,
  opts: Parameters<typeof computeInstallState>[2]
): Promise<ModelState> {
  try {
    return await computeInstallState(manifest, rootPath, opts)
  } catch (err) {
    const code = fileErrorCode(err)
    if (code === null || code.startsWith('ERR_')) throw err
    log.warn('A model file could not be read for its check', { modelId: manifest.id, code })
    if (isHeldCode(code)) throw new ModelFileHeldError()
    throw new Error(tMain('main.models.startDamaged', { name: manifest.displayName }))
  }
}

/**
 * #1102: `buildModelList` leaves out a model whose file its check could not read, so the card was gone just when the user
 * looked at it. Take it from a list made without that check (`unchecked`): a held file then reads as present, which is
 * what the list says of every model it did not check. After any other read error the file counts as one that failed its
 * check, the state that offers the download again. `errors` is the list's own `<id>: <message>` channel.
 */
async function withUnreadableModels(
  listed: ModelInfo[],
  errors: readonly string[],
  unchecked: () => Promise<{ models: ModelInfo[] }>
): Promise<ModelInfo[]> {
  const codes = new Map<string, string>()
  for (const line of errors) {
    const readError = /^([^:]+): (E[A-Z0-9]+|UNKNOWN): /.exec(line)
    if (readError) codes.set(readError[1], readError[2])
  }
  if (codes.size === 0) return listed
  const known = new Map(listed.map((m) => [m.id, m]))
  return (await unchecked()).models.map((m) => {
    const code = codes.get(m.id)
    const failed = code !== undefined && !isHeldCode(code) && m.state === 'installed'
    return known.get(m.id) ?? (failed ? { ...m, state: 'checksum_failed' } : m)
  })
}

async function startModelRuntimeNow(ctx: AppContext, modelId: string): Promise<RuntimeStatus> {
  // AUD-03 — snapshot WHICH unlocked session this start belongs to, before the long pre-start
  // window below. `computeInstallState` hashes a multi-GB GGUF, which takes minutes on a cold
  // checksum cache (the first unlock of a prepared or freshly-copied drive — a copy changes mtime
  // and invalidates the size+mtime cache). A lock, or a lock AND a re-unlock, can complete inside
  // that window; the epoch is the only thing that can tell the resulting stale start apart from a
  // legitimate one, because after a re-unlock `isUnlocked()` is true and `isLocking()` false
  // again.
  const startEpoch = ctx.workspace.unlockEpoch()
  if (noManifestSources(ctx.manifestSources)) throw new Error(tMain('main.models.noManifests'))
  const { manifests } = discoverModelManifests(ctx.manifestSources)
  const found = manifests.find((m) => m.manifest.id === modelId)
  // #930: every refusal below is in the interface language and names the model by its display name; an id or a role
  // code is never shown (the log keeps the id).
  if (!found) {
    log.warn('Model start refused: unknown model id', { modelId })
    throw new Error(tMain('main.models.unknown'))
  }
  // The chat runtime loads chat models only; an embeddings model here would start
  // llama-server in chat mode over a 384-dim embedder and produce garbage.
  if (found.manifest.role !== 'chat') {
    throw new Error(tMain('main.models.notChat', { name: found.manifest.displayName }))
  }

  const s = getSettings(ctx.db)
  // Enforce the spec §7.4 gate in the MAIN process (not just a disabled button): only
  // an installed (verified) model may start. One exception keeps the zero-weights
  // first-run journey alive — for a developer (toggle or dev build, when the drive
  // policy permits unverified models) a MISSING model may start, because the selecting
  // runtime factory then falls back to the built-in mock runtime.
  const lenient = developerLeniency(ctx, s.developerMode)
  // The multi-GB weight hash below is the dominant cold-start cost on slow media and is
  // otherwise invisible in the logs; `computed` moving distinguishes a real hash from a
  // (size+mtime) cache hit.
  const installT0 = performance.now()
  const computedBefore = checksumCacheStats.computed
  // #959: this check can change a model's file verdict too. It needs no push of its own: `startModelRuntime`
  // releases its start request (#599) after this, and that release is a runtime change, which the Performance
  // screen already follows (`runtime.onChange` in `main/index.ts`), refused start or not.
  const state = await checkInstallState(found.manifest, ctx.paths.rootPath, {
    developerMode: lenient,
    hashStore: createSettingsHashStore(() => ctx.db, ctx.paths.rootPath)
  })
  const cacheHit = checksumCacheStats.computed === computedBefore
  perfMark('install_state_done', {
    modelId,
    state,
    ms: perfMs(installT0),
    cacheHit
  })
  // #108/F-35: a real hash just pulled the weight through the page cache, so the load
  // window below would read RAM on a big-RAM machine — its sample would be the exact
  // inflated-figure class this wave retires. Suppress it; the next un-hashed start
  // samples honestly.
  if (!cacheHit) suppressNextModelLoadSample()
  const mockFallback = state === 'missing' && lenient
  if (state !== 'installed' && !mockFallback) {
    // §7 voice: the problem and the next step; the raw state code stays in Diagnostics/logs.
    const name = found.manifest.displayName
    throw new Error(
      state === 'checksum_failed'
        ? tMain('main.models.startDamaged', { name })
        : tMain('main.models.startMissing', { name })
    )
  }

  // RAM gate: loading real weights that exceed this machine's memory would
  // thrash or OOM mid-chat — refuse with a friendly, spec §11.4-toned message. Only
  // real weights are gated; the zero-weights mock fallback uses no real memory.
  if (state === 'installed' && found.manifest.recommendedMinRamGb > machineRamGb()) {
    // #930: both figures in the interface language's number format, as the AI Model card's RAM hint writes them.
    const lang = mainUiLanguage()
    throw new Error(
      tMain('main.models.startNeedsRam', {
        name: found.manifest.displayName,
        min: found.manifest.recommendedMinRamGb.toLocaleString(lang),
        ram: machineRamGb().toLocaleString(lang)
      })
    )
  }

  // #1102: a file checked before is not read above. Look at it now, before the running model is stopped for one that
  // cannot be loaded; a hold that begins later is met by the ladder, with the same answer.
  const weightPaths = manifestFiles(ctx.paths.rootPath, found.manifest).map((f) => f.path)
  if (state === 'installed' && (await readModelFiles(weightPaths)) === 'held') throw new ModelFileHeldError()

  // Wave 8 ruling (a) (step 4-8, resolving the scoped Opus review of step 4-7's finding C3): a
  // REAL committed switch (the model this call will load differs from what is actually running,
  // `ctx.runtime.activeModelId()` — never `settings.activeModelId`, which this exact hash window
  // is why C3 existed) increments the pending-switch counter, awaits the reranker's single-flight
  // suspend (`reranker/llama.ts`'s `suspend()`, Wave 8 ruling (c)(i)), then decrements in a
  // `finally` whose `try` begins IMMEDIATELY after the increment — never a function-wide
  // `finally`, which would also decrement for a start refused by an EARLIER gate (the unknown-id
  // or non-chat-role guard above, the install gate, or the RAM gate just above) and drive the
  // counter negative. The counter is what makes `rag/device-posture.ts`'s posture resolver read
  // `cpu` for the brief, synchronous-modulo-this-await stretch between here and `ctx.runtime.start`
  // below (`main/index.ts`'s `createRerankerCallbacks`) — placed AFTER the install/RAM gates and
  // BEFORE the shutdown re-check so the shutdown, lock and epoch re-checks below still IMMEDIATELY
  // precede `ctx.runtime.start` (AUD-03 and CODE-3 unchanged: nothing async is added between the
  // last re-check and the start call). A failing `suspend()` must not strand the counter or block
  // the start — caught and logged exactly like the existing event-time suspend hooks
  // (`suspendRerankerIfActiveModelChanged` below).
  if (ctx.runtime.activeModelId() !== modelId) {
    ctx.pendingModelSwitches.increment()
    try {
      await ctx.reranker?.suspend?.().catch((err: unknown) => {
        log.warn('Reranker sidecar suspend before a committed model switch failed', {
          modelId,
          error: err instanceof Error ? err.message : String(err)
        })
      })
    } finally {
      ctx.pendingModelSwitches.decrement()
    }
  }

  // CODE-3 (full-audit 2026-07-11): the multi-GB weight hash above (`computeInstallState`)
  // is the long pre-start window a quit can begin inside — re-check the manager's shutdown
  // latch before touching the runtime, so a background auto-start racing `performShutdown`
  // never enqueues a fresh start after the teardown's stop. `RuntimeManager.start()`
  // re-checks too; this earlier check just fails the auto-start cheaply and clearly.
  if (ctx.runtime.isShutdown()) {
    throw new Error('The app is quitting — the model start was abandoned')
  }
  // AUD-03: the same re-check for the LOCK path, which had no equivalent of the quit latch. The
  // lock handler's `runtime.stop()` finds `startingRuntime === null` (that is only set once
  // `runtime.start()` is invoked, i.e. after this hash), the shutdown latch above is quit-only,
  // and nothing else fails the pipeline: the hash store deliberately swallows its write against a
  // closed DB to keep the session served, the RAM gate is OS-only, and the GPU-settings reads
  // degrade to safe defaults while locked. So without this the hash would resolve after the lock
  // completed and spawn a full llama-server while the app sits at the unlock gate.
  if (!workspaceAdmitsWork(ctx.workspace)) {
    throw new Error('The workspace is locked — the model start was abandoned')
  }
  // …and the residual micro-window: a lock AND a subsequent unlock both completing inside the
  // hash leave the two flags above looking exactly like "still unlocked". The session epoch does
  // not — this start was admitted into a session that no longer exists.
  if (ctx.workspace.unlockEpoch() !== startEpoch) {
    throw new Error('The workspace was locked and re-opened — the stale model start was abandoned')
  }

  log.info('Start runtime', { modelId, state })
  const runtimeT0 = performance.now()
  const status = await ctx.runtime.start({
    modelId,
    modelPath: weightPath(ctx.paths.rootPath, found.manifest),
    // The user's context-size pick (AI Model screen) wins; automatic (null) = the model's
    // recommended window, falling back to the legacy setting for a manifest without one.
    // The precedence lives in launchContextTokens (shared with the no-runtime doc-task
    // budget fallback — full-audit 2026-07-10 BE-5). Every downstream budget follows the
    // LAUNCHED window via ModelRuntime.contextWindow() (§L0).
    contextTokens: launchContextTokens(s, found.manifest),
    // #107/#108: everything the load window reads (a vision model reads its mmproj
    // projector too) — the progress denominator and the read-sample byte count.
    weightBytes: manifestReadBytes(ctx.paths.rootPath, found.manifest),
    // #114: the same file set as paths, in load order — the concurrent prefetch
    // reads them sequentially alongside the first rung's load.
    weightPaths,
    // #182: the manifest's opt-in, not a decision. The ladder gates it on the hardware it
    // actually finds and silently drops it when the machine cannot benefit.
    speculativeDecoding: found.manifest.speculativeDecoding ?? null,
    // #512: the manifest states a fact (this model cannot restore an evicted prompt); the flag it
    // maps to is code-owned, in shared/prompt-cache-rules.
    disablePromptCache: found.manifest.disablePromptCache === true
  })
  perfMark('runtime_ready', {
    modelId,
    backend: status.backend ?? null,
    ms: perfMs(runtimeT0)
  })
  ctx.audit?.('runtime_started', `Model runtime started: ${modelId}`, {
    modelId,
    backend: status.backend ?? null
  })
  // #108: the load window (and/or the hash above) may have produced a fresh honest
  // read sample — fold it into the persisted benchmark result.
  persistEffectiveRead(ctx)
  return status
}

/**
 * Total bytes a start of this manifest will read (GGUF + a vision model's mmproj), or
 * null when any file is un-stattable — the #107 progress denominator and the #108
 * read-sample byte count. Never throws (an escaping mmproj path or vanished file just
 * degrades to the manager's bare modelPath stat).
 */
function manifestReadBytes(rootPath: string, manifest: ModelManifest): number | null {
  try {
    let total = 0
    for (const f of manifestFiles(rootPath, manifest)) total += statSync(f.path).size
    return total
  } catch {
    return null
  }
}

/**
 * The sample most recently written to EVERY eligible destination — lets the persist helper
 * no-op without a settings read on every poll/list call once a sample is stored. Scoped to
 * the workspace DB handle and this machine's key: a lock/unlock (a new `Db`) or a drive on
 * another computer re-evaluates rather than trusting a memo made against other settings.
 * Set only after a successful write to all eligible destinations, so a failed or deferred
 * write (a locked workspace, a closed DB) leaves it unset and the next call retries.
 */
let persistedSampleMemo: { at: string; db: Db; key: string | null } | null = null

/** #107: the effective-read sample resolved once per "Starting…" window (keyed on the
 *  starting model), so the 2.5 s status poll never re-reads settings mid-window. A
 *  sample landing MID-window (rare: a concurrent cold hash) is picked up next window. */
let startingSampleMemo: { forModelId: string; sample: EffectiveReadSample | null } | null = null

/**
 * Fold the session's latest honest effective-read sample (services/read-speed.ts) into
 * the persisted benchmark result for THIS machine (#108) — `settings.lastBenchmark` when
 * that result is this machine's (or unkeyed on either side, G3) AND this machine's
 * `benchmarkHistory` entry when one exists (L2: a restore after a round trip used to bring
 * back the stale copy) — re-keying the one warning that tracks the sample (#110,
 * `upsertSlowReadWarning`): the only automatic benchmark runs before any model exists, so
 * without this the primary slow-read warning would never appear on the default journey,
 * and a stale one could contradict the freshly updated Diagnostics row beside it. A
 * foreign `lastBenchmark` is never touched (a local sample never rides another computer's
 * result); with no eligible destination at all the sample stays un-handled — a benchmark
 * is never fabricated just to store it. Registered as the read-speed OBSERVER (fires on
 * every recorded sample, including a background download path with no model IPC
 * afterwards) and also invoked after start/list/verify as cheap retries for samples whose
 * observer-time persist hit a locked workspace. The cross-session source ranking is
 * enforced per destination (`effectiveReadPatch` → `preferCandidate`): a fresh session's
 * checksum sample never overwrites last session's persisted model-load sample. Never
 * throws (persistGpuFailure precedent). Exported as the explicit retry seam (and for the
 * persistence tests); production callers are this module's handlers and the observer
 * registered in `registerModelIpc`.
 *
 * The `performance:changed` push (P3): a retry call pushes only when it actually WROTE (the
 * Drive tile's persisted figure moved); the observer wiring pushes on every accepted sample
 * regardless (the observed rows read the per-source latches, which moved even when the
 * persist was a ranked no-op) — see `persistPendingEffectiveRead`.
 */
export function persistEffectiveRead(ctx: AppContext): void {
  if (persistPendingEffectiveRead(ctx)) notifyPerformanceChanged()
}

/** The persist itself; true when a settings write happened, false on a no-op or a deferral. */
function persistPendingEffectiveRead(ctx: AppContext): boolean {
  try {
    const sample = latestEffectiveRead()
    if (!sample) return false
    const here = machineKey(detectSystem())
    const db = ctx.db // throws while locked → the catch below, memo untouched, retried later
    const memo = persistedSampleMemo
    if (memo && memo.at === sample.at && memo.db === db && memo.key === here) return false
    const patch = effectiveReadPatch(getSettings(db), sample, here)
    if (patch === null) return false // no eligible destination yet — not handled, retry next call
    // Ordering (no multi-key transaction in the settings store): history first, then
    // lastBenchmark — a crash between the two loses at most the headline copy, never a machine.
    let wrote = false
    if (patch.benchmarkHistory || patch.lastBenchmark) {
      updateSettings(db, { benchmarkHistory: patch.benchmarkHistory, lastBenchmark: patch.lastBenchmark })
      wrote = true
    }
    persistedSampleMemo = { at: sample.at, db, key: here }
    return wrote
  } catch (err) {
    log.warn('Could not persist the effective-read sample', { error: String(err) })
    return false
  }
}

/**
 * The current effective-read sample for consumers OUTSIDE the recording path (#108):
 * this session's latch (always this machine's) vs the persisted sample THIS machine may
 * carry (`eligiblePersistedSample`: identity before ranking — a foreign `lastBenchmark`'s
 * sample is never a candidate, this machine's own history entry is), under the SAME
 * source ranking the latch itself uses (`preferCandidate`) — so a session checksum sample
 * never shadows last session's persisted model-load sample here either (it would bake the
 * worse figure into a fresh benchmark's warnings, or a wrong #107 estimate), while a local
 * checksum sample does beat a foreign persisted model-load one. The single definition of
 * this fallback, shared by the benchmark injection (before AND after the run, M6) and the
 * progress estimate; a settings error (locked workspace) reads as latch-only. Detection
 * (`detectSystem`) is a handful of `node:os` calls — computed per call, never memoized for
 * the process (the #107 poll memoizes the whole result per "Starting…" window itself).
 */
export function effectiveReadOrPersisted(ctx: AppContext): EffectiveReadSample | null {
  const latched = latestEffectiveRead()
  let persisted: EffectiveReadSample | null = null
  try {
    persisted = eligiblePersistedSample(getSettings(ctx.db), machineKey(detectSystem()))
  } catch {
    persisted = null
  }
  if (!latched) return persisted
  return preferCandidate(latched, persisted) ? latched : persisted
}

/** W-70: the verdict of `activeModelUnlisted` per workspace, for one unlocked session and one model id. */
const unlistedVerdicts = new WeakMap<object, { epoch: number; modelId: string; unlisted: boolean }>()
/** W-70 / C09: the unlocked session in which each workspace last showed the notice. */
const unavailableNoticed = new WeakMap<object, number>()

/**
 * An `id` key with a value, in YAML or JSON (#1062); it also finds the one in a text that does not parse. In YAML only at
 * the start of a line: an indented one belongs to another key, so the file does not say whose definition it is.
 */
const STATES_AN_ID = /(?:^|[{,]\s*)["']?id["']?[ \t]*:[ \t]*["']?[^\s"'#]/m

/**
 * W-70 (app-update plan, T3.11; frozen): is `modelId` a model this version cannot list, i.e. no entry of
 * `discoverModelManifests(...).manifests` has it, and the walk can say so? It can when the id is listed only as needing a
 * newer HilbertRaum (`unsupported`: the usual case after a "Go back", where the restored content keeps the newer
 * version's definitions), or when no file that gave no entry can be its definition (#1062): each was read, states an
 * id, and nowhere names this one. Not this case (false), since the sentence could be false: a file, or the drive's
 * definitions folder, that could not be read just now (review R1-3: an antivirus hold on a freshly plugged-in stick); a
 * broken definition that names this id, or states none (an empty file), since the user may then have a definition of the
 * active model to mend, and "isn't available in this version" would blame the version; also no definitions folder, or
 * a bundled one that cannot be read. The start path then runs as before and says what is wrong; the cost is that an id
 * whose only definition fails validation (a later writer's breach of F-23) gets no notice either. A listed model whose
 * weight file is missing or whose role is not chat is listed. The verdict is kept for the unlocked session (`unlockEpoch`)
 * and the id, so the status the shell polls costs one manifest walk per session, not one per poll; a walk that throws is
 * not kept. Never throws.
 */
export function activeModelUnlisted(ctx: Pick<AppContext, 'workspace' | 'manifestSources'>, modelId: string): boolean {
  try {
    const epoch = ctx.workspace.unlockEpoch()
    const kept = unlistedVerdicts.get(ctx.workspace)
    if (kept && kept.epoch === epoch && kept.modelId === modelId) return kept.unlisted
    if (noManifestSources(ctx.manifestSources)) return false
    const walk = discoverModelManifests(ctx.manifestSources)
    const unlisted =
      !walk.manifests.some((m) => m.manifest.id === modelId) &&
      (walk.unsupported.some((u) => u.manifest.id === modelId) ||
        walk.failed.every((text) => text !== null && STATES_AN_ID.test(text) && !text.includes(modelId)))
    unlistedVerdicts.set(ctx.workspace, { epoch, modelId, unlisted })
    return unlisted
  } catch {
    return false
  }
}

/**
 * C09 (copy deck part 1, `main.models.activeUnavailable`), once per unlocked session: the auto-start after unlock,
 * create or the plaintext start names the model (its id, a technical value) in the notice bar with "Go to AI Model".
 * The failed lock's restart of the eager services runs in the same session and does not repeat it. Nothing else
 * changes: `activeModelId` is kept byte for byte, no other model is chosen or started, nothing is written, no audit
 * event and no `update.log` line (Δ-59). Plaintext start: the notice may go out before a window listens (the channel
 * is not replayed); Home's no-model state (`AppStatus.activeModelUnavailable`) still says it.
 */
function noticeActiveModelUnavailable(ctx: AppContext, modelId: string): void {
  try {
    const epoch = ctx.workspace.unlockEpoch()
    if (unavailableNoticed.get(ctx.workspace) === epoch) return
    unavailableNoticed.set(ctx.workspace, epoch)
    log.warn('Auto-start skipped: this version does not list the active model', { modelId })
    ctx.runtimeNotice?.(tMain('main.models.activeUnavailable', { model: modelId }), 'models')
  } catch (err) {
    log.warn('Telling the user that the active model is not listed failed', { modelId, error: String(err) })
  }
}

/**
 * Auto-start the selected (active) chat model in the background once the workspace is
 * usable (app launch for plaintext_dev; unlock/create for encrypted) — a restarted app
 * used to show an "active" model whose runtime silently was not running until the user
 * visited Models and pressed Start. Never throws, never blocks; a failure is logged and the
 * manual start path still works.
 *
 * Returns a promise that settles when the start COMPLETED (health + the #109 warm-up), was
 * SKIPPED (no active model, the toggle off, a runtime already up, a locked workspace) or FAILED
 * — the rejection is caught here with the warn log, so the promise never rejects. The first-run
 * benchmark scheduler (`scheduleFirstBenchmark`, PR #303 audit L1 / owner decision G5) awaits
 * it: the benchmark's drive probe and speed leg then never contend with the multi-GB weight
 * hash + load, and the speed leg sees the runtime this start brought up. Callers that do not
 * care keep `void maybeAutoStartActiveModel(ctx)`.
 */
export async function maybeAutoStartActiveModel(ctx: AppContext): Promise<void> {
  let modelId: string | null = null
  try {
    // AUD-02/AUD-03: `workspaceAdmitsWork` — never begin an auto-start while a lock teardown is
    // running; `startModelRuntime` re-checks after its multi-GB weight hash as well.
    if (!workspaceAdmitsWork(ctx.workspace)) return
    const s = getSettings(ctx.db)
    if (!s.autoStartActiveModel) return
    modelId = s.activeModelId
    if (!modelId) return
    if (ctx.runtime.activeModelId()) return // something is already running — keep it
  } catch {
    return // settings unreadable (e.g. just locked again) — manual start still works
  }
  if (!modelId) return
  // W-70 / C09: a model this version cannot list is named in the notice bar and not started (a value of another type,
  // which only a later writer could store, keeps the start path below and its refusal).
  if (typeof modelId === 'string' && activeModelUnlisted(ctx, modelId)) {
    noticeActiveModelUnavailable(ctx, modelId)
    return
  }
  log.info('Auto-starting the active model runtime in the background', { modelId })
  try {
    await startModelRuntime(ctx, modelId)
  } catch (err) {
    log.warn('Auto-start of the active model failed (start it from the AI Model screen)', {
      modelId,
      error: String(err)
    })
  }
}

/**
 * Wave 7 rulings (a)/(c) (step 4-7, resolving the scoped Opus review of step 4-6's finding C2):
 * `models:select` and `runtime:use` are the only channels that move `activeModelId` (#868:
 * `settings:update` drops it from a renderer patch). Both reach it through `selectModel` →
 * `updateSettings` (`services/models.ts`), never through `registerCoreIpc.ts`'s `settings:update`
 * handler and its suspend hook, so both IPC handlers below call this, and the decision is made
 * through the SAME shared predicate that handler uses for `gpuMode` (`rerankerPostureInputsChanged`,
 * `rag/device-posture.ts`), never a second independent copy of the condition. `before` must be
 * read off `getSettings` BEFORE `selectModel` runs (the REAL-flip discipline); only
 * `activeModelId` can move through this path (`selectModel` never touches `gpuMode`/
 * `gpuAutoDisabled`), so `after` reuses `before`'s GPU fields verbatim.
 */
function suspendRerankerIfActiveModelChanged(
  ctx: AppContext,
  before: RerankerPostureSnapshot,
  afterActiveModelId: string | null
): void {
  if (!rerankerPostureInputsChanged(before, { ...before, activeModelId: afterActiveModelId })) return
  void ctx.reranker?.suspend?.().catch((err: unknown) => {
    log.warn('Reranker sidecar suspend after an active-model change failed', {
      error: err instanceof Error ? err.message : String(err)
    })
  })
}

/**
 * In-flight DISPLAY-side verification passes, keyed by the run id the renderer minted and
 * passed to `listModels` (#420) — the `inFlightStreams` pattern, with `cancelModelVerify`
 * playing the part of `chat:stop`. Module scope, like `inFlightStreams`, so the registry
 * survives a renderer navigating away and back: the pass keeps running in main and the
 * revisited screen can still stop it.
 *
 * Only a pass the renderer NAMED is in here. The §7.4 start gate, the per-model "Verify
 * checksum" button and the ship-time gates hash without a signal and are unreachable from
 * this map — and by the single-flight refcount in `models.ts`, a physical read one of them
 * shares with a cancelled pass keeps running for them.
 */
const verifyRuns = new Map<string, AbortController>()

export function registerModelIpc(ctx: AppContext): void {
  const ipcHandle = guardedHandleFor(ctx)
  // #108: persistence is a property of RECORDING — the observer fires on every sample
  // (including one from a background download's cold-file hash, which has no model IPC
  // afterwards to piggyback on). The explicit persistEffectiveRead calls after
  // start/list/verify remain as cheap retries for observer-time persists that hit a
  // locked workspace. The SINGLE observer wiring for the process: persist first, then the
  // Performance push — on EVERY accepted sample (P3), including a checksum that lost the
  // ranked slot to an earlier model load, whose per-source latch the observed rows show.
  setEffectiveReadObserver(() => {
    persistPendingEffectiveRead(ctx)
    notifyPerformanceChanged()
  })
  // F16 (audit-postmerge-2026-06-29): the DB-touching model handlers (list/select/verify/start all
  // read ctx.db via getSettings/selectModel/computeInstallState) fail-close when locked but throw
  // the raw English vault string; gate them with the localized copy (parity). stopRuntime + the two
  // read-only runtime channels (status/install) touch the in-memory runtime / disk marker, never
  // ctx.db, and must stay usable at the gate, so they are intentionally NOT gated.
  const requireUnlocked = (): void => {
    // AUD-02: `workspaceAdmitsWork`, never a bare `isUnlocked()` — the workspace DB stays
    // OPEN for the whole multi-second lock teardown, so a bare check admits work that then
    // lazily respawns the sidecars that teardown just killed. This module's copy is unchanged.
    if (!workspaceAdmitsWork(ctx.workspace)) throw new Error(tMain('main.models.locked'))
  }

  ipcHandle(
    IPC.listModels,
    async (event, lazyVerify?: boolean, verifyRunId?: string): Promise<ModelInfo[]> => {
      requireUnlocked()
      if (noManifestSources(ctx.manifestSources)) {
        log.warn('No model-manifests directory found; returning empty model list')
        return []
      }
      const s = getSettings(ctx.db)
      // #959: the verdicts the cache holds before this pass (see `snapshotVerdicts`). One manifest read serves both
      // snapshots: the pass changes the cache, not the manifest set (a download that lands mid-pass pushes on its own, #914).
      const verdictManifests = discoverModelManifests(ctx.manifestSources).manifests.map((m) => m.manifest)
      const verdictsBefore = snapshotVerdicts(ctx, verdictManifests)
      // #420: only a pass the renderer named is cancellable, and it is registered BEFORE any
      // hashing starts — so a Cancel clicked in the first seconds (before the first progress
      // event, or on a pass that emits none because everything is cached) still finds it.
      const controller = verifyRunId ? new AbortController() : undefined
      if (verifyRunId && controller) verifyRuns.set(verifyRunId, controller)
      try {
        const listOpts: BuildModelListOptions = {
          manifestSources: ctx.manifestSources,
          rootPath: ctx.paths.rootPath,
          developerMode: developerLeniency(ctx, s.developerMode),
          runningModelId: ctx.runtime.activeModelId(),
          hashStore: createSettingsHashStore(() => ctx.db, ctx.paths.rootPath),
          machineRamGb: machineRamGb(),
          // §6.6: the ★ pick goes by graphics memory on a discrete card, the SAME rule
          // runBenchmark applies, so the Performance screen and the Models screen agree.
          ...pickerMemoryFor(s),
          // §6.5 signal-aware step-down (issue #95): feed the persisted Diagnostics pairing
          // (tok/s + the model that produced it, issue #52) into the chat recommendation.
          // Derived fresh from lastBenchmark on every call — stateless, never compounds; the same
          // function feeds the Performance snapshot's live recommendation (`liveChatRecommendation`).
          speedSignal: speedSignalFor(s),
          // RT-3: every ROUTINE caller passes lazyVerify, so only the active model is hashed on
          // a cold cache — the chat path (the workspace gate into Chat), the Performance screen
          // and, since #382, an ordinary Models-screen visit. The full corpus of multi-GB GGUFs
          // is hashed only when the flag is omitted, which now means one explicit user action:
          // the Models screen's "Check all model files". Display-only; the start gate
          // (startModelRuntime) re-verifies the model it actually launches.
          ...(lazyVerify ? { onlyVerifyModelId: s.activeModelId } : {}),
          // First-run weight hashing can take a while on a fresh drive — stream progress back
          // to the calling renderer so the gate + Models screen show a determinate bar. Guard
          // against a closed/destroyed window (navigation away mid-hash).
          onProgress: (p) => {
            if (!event.sender.isDestroyed()) event.sender.send(EVENTS.modelVerifyProgress, p)
          },
          // #420: the renderer's id tags this pass's progress events, so the bar and the Cancel
          // button address the same run.
          ...(verifyRunId ? { runId: verifyRunId, signal: controller?.signal } : {})
        }
        const { models, manifestErrors } = await buildModelList(listOpts)
        if (manifestErrors.length > 0) {
          log.warn('Invalid model manifests skipped', manifestErrors)
        }
        // #108: a cold-cache visit just hashed real multi-GB files — persist any fresh sample.
        // A CANCELLED pass reaches here too: whatever finished hashing is a genuine sample.
        persistEffectiveRead(ctx)
        // #959: a pass that found a file damaged (or put a verdict right) tells the Performance screen once.
        // After a cancelled pass too: whatever finished hashing is in the cache.
        pushIfVerdictsChanged(verdictsBefore, snapshotVerdicts(ctx, verdictManifests))
        // #634: the search model's start-failure copy says "choose Check all model files — then try
        // again". A completed full check re-arms every role whose model it did not find damaged
        // (#913 review S1: the search model, the reranker, the images cooldown, the translator slot),
        // so "then try again" is a real attempt (a file put right by hand, a health timeout on a slow
        // drive, or a memory shortage, may pass now). A damaged file is re-armed by its re-download
        // (`onModelInstalled`) or a clean "Verify checksum".
        if (!lazyVerify && !controller?.signal.aborted) {
          rearmStartRefusals(
            ctx,
            models.filter((m) => m.state !== 'checksum_failed').map((m) => ({ id: m.id, role: m.role }))
          )
        }
        return await withUnreadableModels(models, manifestErrors, () =>
          buildModelList({ ...listOpts, onlyVerifyModelId: null, onProgress: undefined })
        )
      } finally {
        // Only ever retire our own registration.
        if (verifyRunId && verifyRuns.get(verifyRunId) === controller) verifyRuns.delete(verifyRunId)
      }
    }
  )

  // #420: stop an in-flight "Check all model files" pass. Deliberately NOT behind
  // `requireUnlocked` — like `stopRuntime` it only STOPS work that is already running and
  // touches no database, so a workspace that locked mid-pass must still be able to end it.
  // A missing id is a no-op (`false`), never an error: the pass may simply have finished.
  ipcHandle(IPC.cancelModelVerify, (_e, verifyRunId: string): boolean => {
    const controller = typeof verifyRunId === 'string' ? verifyRuns.get(verifyRunId) : undefined
    if (!controller) return false
    log.info('Cancelling model verification pass', { verifyRunId })
    controller.abort()
    return true
  })

  // App-update T8.10 (docs/app-updates.md §6.9 "The \"After the update\" card", "Its data"; F-32): the card's facts,
  // read from the drive at each call; no argument. Gated like the model list it agrees with: a new or repointed model
  // that reads `installed` by that list's own lazy check (`skipHash`, the hash cache read, no weight hashed) is left out.
  ipcHandle(IPC.afterUpdate, async (): Promise<AfterUpdateInfo | null> => {
    requireUnlocked()
    const s = getSettings(ctx.db)
    const rootPath = ctx.paths.rootPath
    const opts = {
      developerMode: developerLeniency(ctx, s.developerMode),
      hashStore: createSettingsHashStore(() => ctx.db, rootPath),
      skipHash: true
    }
    return afterUpdateAnswer({
      root: rootPath,
      platform: process.platform,
      runningVersion: app.getVersion(),
      bundledManifestsDir: ctx.manifestSources.bundled,
      isInstalled: async (manifest) => (await computeInstallState(manifest, rootPath, opts)) === 'installed'
    })
  })

  ipcHandle(IPC.selectModel, (_e, modelId: string) => {
    requireUnlocked()
    if (noManifestSources(ctx.manifestSources)) throw new Error(tMain('main.models.noManifests'))
    log.info('Select model', { modelId })
    // Wave 7 ruling (a)/(c) (step 4-7): read the posture's inputs BEFORE selectModel's write.
    const { gpuMode, gpuAutoDisabled, activeModelId } = getSettings(ctx.db)
    const result = selectModel(ctx.db, ctx.manifestSources, modelId)
    ctx.audit?.('model_selected', `Model selected: ${modelId}`, { modelId })
    // The Performance snapshot keys its "Your model" block on the active slots.
    notifyPerformanceChanged()
    suspendRerankerIfActiveModelChanged(ctx, { gpuMode, gpuAutoDisabled, activeModelId }, result.activeModelId)
    return result
  })

  // Forced re-verify (the "Verify checksum" button): drop the cached hash for this
  // model's weight file and re-hash it for real. `listModels` alone would read the
  // cache back and confirm nothing.
  ipcHandle(IPC.verifyModel, async (_e, modelId: string): Promise<ModelState> => {
    requireUnlocked()
    if (noManifestSources(ctx.manifestSources)) throw new Error(tMain('main.models.noManifests'))
    const { manifests } = discoverModelManifests(ctx.manifestSources)
    const found = manifests.find((m) => m.manifest.id === modelId)
    if (!found) {
      log.warn('Verify model: unknown model id', { modelId })
      throw new Error(tMain('main.models.unknown')) // #930
    }
    const store = createSettingsHashStore(() => ctx.db, ctx.paths.rootPath)
    // #959: capture BEFORE the invalidate below: it drops the evidence of a cached mismatch, so a
    // damaged-to-ok flip could not be told from "nothing changed" afterwards.
    const verdictsBefore = snapshotVerdicts(ctx, [found.manifest])
    // Invalidate EVERY file the manifest carries (#106 adjacent fix): this used to drop
    // only the GGUF's cache entry, so "Verify checksum" on a vision model re-hashed the
    // weight but silently served the mmproj projector from cache.
    for (const f of manifestFiles(ctx.paths.rootPath, found.manifest)) {
      invalidateChecksum(f.path, store)
    }
    // #372: a re-verified file is a new file — re-arm the ladder for this model, so a start
    // after the user checked (or replaced) the weight walks the rungs again instead of going
    // straight to the session's "cannot be loaded" verdict.
    clearModelLoadLatch(modelId)
    const state = await checkInstallState(found.manifest, ctx.paths.rootPath, {
      developerMode: developerLeniency(ctx, getSettings(ctx.db).developerMode),
      hashStore: store
    })
    pushIfVerdictsChanged(verdictsBefore, snapshotVerdicts(ctx, [found.manifest]))
    log.info('Model re-verified', { modelId, state })
    ctx.audit?.('model_verified', `Model checksum re-verified: ${modelId}`, { modelId, state })
    // #913 review S1: the forced re-hash is the one action that clears a stale mismatch (a file put
    // back from a backup keeps its size and mtime), so a clean answer re-arms every role that refused.
    if (state !== 'checksum_failed') rearmStartRefusals(ctx, [{ id: modelId, role: found.manifest.role }])
    // #108: the forced re-hash is a real full-file read — persist any fresh sample.
    persistEffectiveRead(ctx)
    return state
  })

  ipcHandle(IPC.startRuntime, (_e, modelId: string): Promise<RuntimeStatus> => {
    requireUnlocked()
    // Starting/switching the runtime tears down the current llama-server. A yielding
    // deep-index build holds that slot and is pinned to the current model (M12) — abort it
    // first so it doesn't keep calling a stopped/replaced runtime, and a parked build (waiting
    // on a chat handoff) doesn't hang. No-op when no build is running; the build is left
    // resumable (it rebuilds from the warm cache under the new model).
    ctx.docTasks?.abortActiveBuild()
    return startRequestedModel(ctx, modelId)
  })

  // The Models screen's one primary action per installed chat card (beta #27, D70): select the
  // model (persist the active chat slot + emit `model_selected`) AND start its runtime, both here
  // so the §7.4 install gate + RAM gate run once and the audit trail is a single event chain. A
  // first-time user had a "Select" AND a "Start runtime" button and couldn't tell which led to
  // chatting; collapsing them removes the ambiguity. Selected models already auto-start at launch,
  // and chat-send never auto-starts (registerChatIpc contract), so the merged action MUST start the
  // runtime — a select alone would still leave the runtime down mid-session.
  ipcHandle(IPC.useModel, async (_e, modelId: string): Promise<RuntimeStatus> => {
    requireUnlocked()
    if (noManifestSources(ctx.manifestSources)) throw new Error(tMain('main.models.noManifests'))
    // Reject a non-chat role BEFORE any persist (mirrors startModelRuntime's guard): an automatic
    // role (embeddings/reranker/transcriber/vision/translation) has no chat slot to claim, and
    // selecting an embeddings model here would silently touch its separate slot. The UI never
    // reaches this for those roles, but the handler stays honest for non-UI callers.
    const { manifests } = discoverModelManifests(ctx.manifestSources)
    const found = manifests.find((m) => m.manifest.id === modelId)
    // #930: the same catalog text as startModelRuntime's guards.
    if (!found) {
      log.warn('Use model: unknown model id', { modelId })
      throw new Error(tMain('main.models.unknown'))
    }
    if (found.manifest.role !== 'chat') {
      throw new Error(tMain('main.models.notChat', { name: found.manifest.displayName }))
    }
    // Select first so a refresh mid-load reflects the choice on the Active badge; selectModel
    // persists the active slot + emits its own `model_selected` audit event.
    log.info('Use model (select + start)', { modelId })
    // Wave 7 ruling (a)/(c) (step 4-7): same channel as models:select above.
    const { gpuMode, gpuAutoDisabled, activeModelId } = getSettings(ctx.db)
    const selected = selectModel(ctx.db, ctx.manifestSources, modelId)
    ctx.audit?.('model_selected', `Model selected: ${modelId}`, { modelId })
    notifyPerformanceChanged()
    suspendRerankerIfActiveModelChanged(ctx, { gpuMode, gpuAutoDisabled, activeModelId }, selected.activeModelId)

    // Mirror startRuntime: free the runtime slot from any yielding deep-index build before the
    // start tears down / replaces llama-server.
    ctx.docTasks?.abortActiveBuild()
    // No rollback on a start failure: selecting persisted (matching the old Select button, which
    // always persisted regardless of a later Start), and the freshly-selected model auto-starts at
    // the next launch + can be retried — so a transient start failure keeps the user's choice
    // rather than silently reverting it. The install/RAM gates inside startModelRuntime still throw
    // and DON'T start (the UI already disables the button for those, so this is the non-UI guard).
    return startRequestedModel(ctx, modelId)
  })

  // #599: the AI Model card's "Restart" for a model that stopped responding. The app offers it and
  // never performs it on its own: from outside, a long CPU prefill and a wedged compute loop look
  // alike. Same model, its own start options, past start()'s same-model guard; the in-flight answers
  // end as a switch ends them (#600).
  ipcHandle(IPC.restartRuntime, async (): Promise<RuntimeStatus | null> => {
    requireUnlocked()
    const modelId = ctx.runtime.activeModelId()
    log.info('Restart runtime', { modelId })
    ctx.docTasks?.abortActiveBuild()
    const status = await ctx.runtime.restartCurrent()
    if (modelId && status) {
      ctx.audit?.('runtime_started', `Model runtime restarted: ${modelId}`, {
        modelId,
        backend: status.backend ?? null
      })
    }
    return status
  })

  ipcHandle(IPC.stopRuntime, async (): Promise<void> => {
    log.info('Stop runtime')
    const modelId = ctx.runtime.activeModelId()
    ctx.docTasks?.abortActiveBuild()
    await ctx.runtime.stop()
    if (modelId) {
      ctx.audit?.('runtime_stopped', `Model runtime stopped: ${modelId}`, { modelId })
    }
  })

  // Read-only runtime state for the Diagnostics screen (spec §7.11),
  // enriched with the active model's `supports_thinking_mode` manifest flag
  // so the Chat composer knows whether to offer the Deep answer mode. Manifest reads
  // happen only while a runtime is actually running (the ChatScreen's not-running
  // poll stays I/O-free), and a read failure just leaves the flag absent.
  ipcHandle(IPC.getRuntimeStatus, async (): Promise<RuntimeStatus> => {
    // #599: re-check a running model's /health first (cached ~10 s, bounded at 3 s per probe), so a
    // frozen process stops reading "running, healthy" here, in Diagnostics and on the AI Model card.
    await ctx.runtime.refreshHealth?.()
    const status = ctx.runtime.status()
    if (status.running && status.modelId && !noManifestSources(ctx.manifestSources)) {
      try {
        const { manifests } = discoverModelManifests(ctx.manifestSources)
        const found = manifests.find((m) => m.manifest.id === status.modelId)
        if (found) status.supportsThinkingMode = found.manifest.supportsThinkingMode
      } catch {
        /* Diagnostics/Chat still get the plain status */
      }
    }
    // #36: whether CPU is the crash-fallback latch ("compatibility mode") — the Chat header
    // hint says so instead of a bare "CPU". Best-effort like the manifest read above.
    if (status.running) {
      try {
        status.gpuAutoDisabled = getSettings(ctx.db).gpuAutoDisabled
      } catch {
        /* settings unreadable (e.g. just locked) — the plain status still serves */
      }
    }
    // #600: an answer is being written on the running model — the AI Model card says that stopping
    // or switching the model now ends it (keeping its text so far), instead of a confirmation dialog.
    if (status.running && isChatStreaming()) status.answering = true
    // #107: enrich the "Starting…" window with an expected load duration from the
    // honest effective-read sample (#108). `bytesTotal` already rides the status (the
    // manager resolves it once per window); the sample is memoized per window too, so a
    // poll tick costs no settings read and no I/O — the pre-review shape re-scanned the
    // manifests dir + statted the weight on every 2.5 s tick, against the same drive
    // the load was saturating. Best-effort: no sample (fresh install) → expectedMs stays
    // absent → the indeterminate line.
    if (status.startingModelId && status.starting) {
      if (startingSampleMemo?.forModelId !== status.startingModelId) {
        startingSampleMemo = {
          forModelId: status.startingModelId,
          sample: effectiveReadOrPersisted(ctx)
        }
      }
      const sample = startingSampleMemo.sample
      const bytesTotal = status.starting.bytesTotal
      if (sample && sample.mbps > 0 && bytesTotal != null) {
        status.starting.expectedMs = Math.round((bytesTotal / 1e6 / sample.mbps) * 1000)
      }
    } else {
      startingSampleMemo = null
    }
    return status
  })

  // Which sidecar build the drive carries (the .hilbertraum-runtime.json install marker) —
  // the Diagnostics "runtime build" line. Null on unmarked/DIY drives.
  ipcHandle(
    IPC.getRuntimeInstall,
    (): RuntimeInstallInfo | null => readRuntimeMarker(llamaServerDir(ctx.paths.rootPath))
  )
}
