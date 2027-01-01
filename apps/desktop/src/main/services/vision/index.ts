import { randomUUID } from 'node:crypto'
import type { AppContext } from '../context'
import type { ImageAnalyzeRequest, ImageJob, VisionErrorCode, VisionStatus } from '../../../shared/types'
import { discoverModelManifests, mmprojPath, noManifestSources, weightPath, type ModelStartVerdict } from '../models'
import { resolveLlamaServerPath } from '../runtime/sidecar'
import { isEngineCannotRunError, isEngineFilesUnreadableError } from '../runtime/engine-load'
import { isModelFileHeldError } from '../runtime/model-file-hold'
import { log } from '../logging'
import { getVisionStatus } from './status'
import { VisionRuntime, VisionAnalyzeError } from './runtime'
import { validateAnalyzeRequest } from './limits'

// Vision job orchestration (image-understanding plan §9.4 / §10 `index.ts`). Owns the
// per-process ephemeral job map, vision's OWN one-job-at-a-time serialization (NET-NEW — the
// chat slot arbiter does NOT govern this separate sidecar, RUNTIME-3), and the busy-REJECT
// policy (a second analyze returns `busy`, never queued — IPC-3). No image/prompt/answer
// content is logged or audited (§12/§13).
//
// V2 SCOPE: the orchestration (jobs, serialization, busy-reject, cancel, getJob) is REAL.
// `createRuntime` is injected so tests can drive analyze without a real binary; production
// builds a `VisionRuntime` only when a model is actually available (no fabricated answers).

export { getVisionStatus } from './status'
export { VisionRuntime } from './runtime'

/** A per-job streaming sink, keyed by jobId (the IPC layer binds it to one renderer's sender). */
export interface VisionStreamEmitter {
  token: (jobId: string, delta: string) => void
  done: (jobId: string, job: ImageJob) => void
  error: (jobId: string, job: ImageJob) => void
}

/** What the runtime the service drives must do — `VisionRuntime` satisfies it (and tests fake it). */
export interface VisionAnalyzer {
  analyze(opts: {
    imageBytes: Uint8Array
    mimeType: string
    question: string
    signal?: AbortSignal
    onToken?: (delta: string) => void
  }): Promise<string>
  /** Optional teardown (the real `VisionRuntime` has one; test fakes may omit it). */
  stop?(): Promise<void>
  /** Optional: is the sidecar resident right now? (Performance screen.) */
  isLoaded?(): boolean
  /** Optional (#117): true once this runtime latched a FAILED start. The service discards such
   *  an instance after the failing job settles, so the next analyze rebuilds fresh. */
  isStartFailed?(): boolean
  /** Optional (PR #303 P3): subscribe to `isLoaded()` flips; returns the unsubscribe. The
   *  service forwards them to its own `onResidencyChange` subscribers. */
  onResidencyChange?(cb: () => void): () => void
}

export interface VisionServiceDeps {
  /** Current availability (the real `getVisionStatus`, injectable for tests). */
  getStatus: () => Promise<VisionStatus>
  /** Build/return the runtime for an available model. Called lazily, only when available. */
  createRuntime: (status: VisionStatus) => VisionAnalyzer
  /**
   * True while the workspace LOCK teardown is running (AUD-02). Distinct from the `tearingDown`
   * latch below: that one is cleared in `stop()`'s own `finally`, so it covers only the vision
   * teardown itself and NOT the rest of the lock handler (the stream settles, the doc-task
   * settle, the vector purge, the re-encrypt) — several more seconds during which the workspace
   * still reports unlocked and an `analyze()` would build a FRESH ~4.6 GB vision sidecar with
   * image-derived prefill that outlives the lock. Required: the composition root passes
   * `workspace.isLocking()`; a test that is not about the lock passes `() => false`.
   */
  isWorkspaceLocking: () => boolean
  /**
   * #913: the start check for the model `getStatus` named, run before a cold start (no resident
   * sidecar) builds or starts the runtime. The composition root passes the cache-only check
   * (`hash: false`, about 1 ms): `damaged` fails the job `modelDamaged` and arms the failed-start
   * cooldown. Required (#913 review S3, the `isWorkspaceLocking` rule): a test that is not about it
   * passes `async () => 'ok'`.
   */
  checkModel: (modelId: string, signal?: AbortSignal) => Promise<ModelStartVerdict>
}

export class VisionService {
  private readonly jobs = new Map<string, ImageJob>()
  private readonly controllers = new Map<string, AbortController>()
  /** The single in-flight job (vision's own serialization). Null when idle. */
  private activeJobId: string | null = null
  /** Lazily built once a model is available; reused across analyses. */
  private runtime: VisionAnalyzer | null = null
  /** The model `runtime` was built for (`status.modelId` at the build): what its next cold start loads. */
  private runtimeModelId: string | null = null

  /** Is the vision sidecar resident right now? (Performance screen.) */
  isLoaded(): boolean {
    return this.runtime?.isLoaded?.() ?? false
  }
  /**
   * #933 review N1: the id of the model the resident sidecar holds (the one its runtime was built for), or null when
   * nothing is resident. Read-only, for the Performance row, which names this model while it is loaded: it is not
   * always the pick (a pick a check found damaged is passed over at the next cold start).
   */
  loadedModelId(): string | null {
    return this.isLoaded() ? this.runtimeModelId : null
  }
  /**
   * Set WHILE `stop()` (workspace LOCK / quit) tears the runtime down, cleared in its `finally` —
   * the VisionService-level analogue of the e5/reranker `tearingDown` latch (F19, GPU §5.5c).
   * VisionService has NO orchestrator-level `stopped` latch and the per-`VisionRuntime` `stopped`
   * flag does not help (a rebuilt runtime starts without it), so without this a `run()` scheduled by
   * an `analyze()` that lands DURING a teardown would `this.runtime ??= createRuntime(status)` a
   * FRESH ~4.6 GB vision sidecar that outlives the teardown — co-resident with the vault re-encrypt
   * (image-derived prefill in process RAM across the lock boundary). That job carries a fresh,
   * UN-aborted controller (`stop()`'s synchronous abort loop already ran before the job existed), so
   * the `signal.aborted` re-check in `run()` does NOT catch it; this latch does. `run()` refuses
   * while it is set — at the top AND immediately after the `getStatus()` await — ending `cancelled`,
   * spawning nothing. (REL-2, full-audit-2026-06-29 follow-up.)
   */
  private tearingDown = false
  /** When the last FAILED runtime start settled (#117), or null. Gates the cooldown fast-fail. */
  private startFailedAt: number | null = null
  /** #530: the code that failed start reported — the cooldown fast-fail repeats it. */
  private startFailedCode: VisionErrorCode = 'runtimeFailed'

  /**
   * #530: drop the failed-start cooldown — the chat engine was just installed, or "Check again"
   * found that it runs now, so the next analyze should start fresh rather than wait the window out.
   */
  resetStartFailure(): void {
    this.startFailedAt = null
    this.startFailedCode = 'runtimeFailed'
  }
  /** Residency listeners (`onResidencyChange`), forwarded from every runtime this service builds. */
  private readonly residencyListeners = new Set<() => void>()

  constructor(private readonly deps: VisionServiceDeps) {}

  /**
   * Subscribe to `isLoaded()` transitions across every runtime this service builds (PR #303
   * P3): the runtime is rebuilt after a lock/quit teardown or a failed start, so the
   * subscription lives on the SERVICE and each new runtime is attached as it is created
   * (`attachRuntime`). Returns the unsubscribe. Observability only.
   */
  onResidencyChange(cb: () => void): () => void {
    this.residencyListeners.add(cb)
    return () => {
      this.residencyListeners.delete(cb)
    }
  }

  private emitResidencyChange(): void {
    for (const cb of this.residencyListeners) {
      try {
        cb()
      } catch {
        /* observability only */
      }
    }
  }

  /** Build the runtime through the injected factory and forward its residency flips. */
  private attachRuntime(status: VisionStatus): VisionAnalyzer {
    const runtime = this.deps.createRuntime(status)
    this.runtimeModelId = status.modelId ?? null
    runtime.onResidencyChange?.(() => this.emitResidencyChange())
    return runtime
  }

  /**
   * Start an analyze. Validates main-side (extension/MIME, byte cap, question), enforces
   * one-at-a-time (busy-REJECT), and returns the initial job IMMEDIATELY; the sidecar call
   * runs in the background and streams via `emit`. A validation failure or a busy reject
   * returns a terminal `failed` job with a code and is NOT tracked / does NOT take the slot.
   */
  analyze(req: ImageAnalyzeRequest | undefined, emit: VisionStreamEmitter): ImageJob {
    // AUD-02 — refuse for the WHOLE workspace lock teardown, not just this service's own
    // `stop()` window (see `isWorkspaceLocking`). `cancelled` is the same terminal `run()` uses
    // when the `tearingDown` latch bars it, so the renderer path is unchanged; the IPC handler
    // refuses earlier with the localized locked copy. The images IPC is the only caller today, so
    // this is defence in depth for a future caller outside IPC.
    if (this.deps.isWorkspaceLocking()) return failedJob('cancelled')
    const bytes = req?.imageBytes
    const code = validateAnalyzeRequest(bytes, req?.mimeType, req?.question)
    if (code) return failedJob(code)
    // Busy-REJECT (IPC-3): a second analyze while one runs is rejected, never queued.
    if (this.activeJobId) return failedJob('busy')

    const jobId = randomUUID()
    const job: ImageJob = { jobId, state: 'queued' }
    this.jobs.set(jobId, job)
    this.activeJobId = jobId
    const controller = new AbortController()
    this.controllers.set(jobId, controller)
    // Content-free lifecycle log (§12/§13 — jobId only, never image/prompt/answer). A started
    // analysis was previously invisible in the log; the run() terminal-state logs below close it.
    log.info('Vision analyze started', { jobId })
    // `req` is validated above — narrow for the background closure.
    void this.run(jobId, req as ImageAnalyzeRequest, controller.signal, emit)
    return { ...job }
  }

  private async run(
    jobId: string,
    req: ImageAnalyzeRequest,
    signal: AbortSignal,
    emit: VisionStreamEmitter
  ): Promise<void> {
    try {
      // REL-2: a stop() (lock/quit) already in progress has decided everything is torn down. A
      // run() scheduled by an analyze() that landed during that teardown window carries a FRESH
      // controller — stop()'s synchronous abort loop ran before this job existed — so the
      // `signal.aborted` check below would NOT catch it, and `this.runtime ??= createRuntime` would
      // spawn a fresh vision sidecar that survives the teardown. The `tearingDown` latch bars that.
      if (this.tearingDown) {
        this.cancel(jobId)
        return
      }
      const status = await this.deps.getStatus()
      if (!status.available) {
        // #913: the screen shows the `damaged` status copy; a job sent meanwhile says the same.
        this.fail(jobId, status.reason === 'damaged' ? 'modelDamaged' : 'runtimeFailed', emit)
        return
      }
      if (signal.aborted) {
        this.cancel(jobId)
        return
      }
      // REL-2: re-check AFTER the getStatus() await — a stop() may have begun while we were parked.
      // For a job whose controller WAS aborted by that stop() the `signal.aborted` check above
      // already returns; this is the defense-in-depth twin (mirrors e5/reranker `ensureStarted`'s
      // post-`await this.starting` re-check) that does not depend on abort reaching this signal.
      if (this.tearingDown) {
        this.cancel(jobId)
        return
      }

      // #117: within the cooldown after a failed start, fail fast WITHOUT re-spawning — the
      // corrupt-GGUF protection the sticky latch used to provide, now time-bounded. Past the
      // window the failure record clears and the analyze below rebuilds a fresh runtime.
      if (this.startFailedAt !== null) {
        if (Date.now() - this.startFailedAt < VISION_START_FAILURE_COOLDOWN_MS) {
          this.fail(jobId, this.startFailedCode, emit)
          return
        }
        this.startFailedAt = null
      }

      const cold = !(this.runtime?.isLoaded?.() ?? false)
      // #913 code review: a cold start loads the model the status names. An instance kept across an
      // idle teardown is bound to the model it was built for, which a check may since have found
      // damaged (the status then names the next model on the drive), so it is let go here, its
      // idle teardown awaited (never two sidecars at once), and the start below builds a fresh one.
      if (cold && this.runtime && this.runtimeModelId !== (status.modelId ?? null)) {
        const stale = this.runtime
        this.runtime = null
        await stale.stop?.()
        if (signal.aborted || this.tearingDown) {
          this.cancel(jobId)
          return
        }
      }
      // #913: a cold start (no resident sidecar) first checks the model's files against the cache,
      // so a file a check found damaged is never started, even when the status was read before
      // that check landed. Only a cold start: a resident sidecar already holds its model.
      if (status.modelId && cold) {
        const verdict = await this.deps.checkModel(status.modelId, signal)
        if (signal.aborted || this.tearingDown) {
          this.cancel(jobId)
          return
        }
        if (verdict === 'damaged') {
          // The #117 cooldown repeats the verdict for its window; past it, the next analyze checks
          // again (a re-download primes the cache with a good digest).
          this.startFailedAt = Date.now()
          this.startFailedCode = 'modelDamaged'
          this.fail(jobId, 'modelDamaged', emit)
          return
        }
      }

      this.set(jobId, { jobId, state: 'starting' })
      // #637: a cancelled job stops waiting for the start it began, so a start that failed after
      // every job left latched this instance with no run() here to see it. Discard it as the catch
      // below does, but without the #117 cooldown: this job starts fresh rather than failing on a
      // failure nobody waited for. If the fault is permanent, this job's own failure arms it.
      if (this.runtime?.isStartFailed?.()) {
        log.warn('Vision runtime discarded: its start failed after the job was cancelled', { jobId })
        this.runtime = null
      }
      const runtime = (this.runtime ??= this.attachRuntime(status))

      this.set(jobId, { jobId, state: 'analyzing' })
      const answer = await runtime.analyze({
        imageBytes: req.imageBytes,
        mimeType: req.mimeType,
        question: req.question,
        signal,
        onToken: (delta) => emit.token(jobId, delta)
      })

      if (signal.aborted) {
        this.cancel(jobId)
        return
      }
      if (answer.trim() === '') {
        this.fail(jobId, 'emptyResponse', emit)
        return
      }
      const done: ImageJob = { jobId, state: 'done', answer }
      // F18 (full-audit-2026-06-29-postmerge): route the terminal write through the cancelled-guarded
      // `set()` (not a raw `this.jobs.set`) so a concurrent cancel() that landed between the abort
      // check above and here is not silently overwritten by `done` (and emit.done not re-fired).
      // Latent today (no await between the abort check and this write), hardened against a refactor
      // that inserts one — see the architecture §-ledger (F18).
      if (!this.set(jobId, done)) return
      this.evictOldJobs()
      log.info('Vision analyze done', { jobId })
      emit.done(jobId, done)
    } catch (err) {
      // #117: a failed START latches the runtime instance permanently, and nothing else ever
      // discards it — so one transient cold-start failure (OOM under RAM pressure, the startup
      // port race) used to fail every later analyze instantly for the rest of the session.
      // Discard the latched instance (checked even on the abort path, so a cancelled job can't
      // strand it) and start the cooldown clock; the next analyze past the window cold-starts
      // a fresh runtime, so "Try again" can actually succeed.
      // #530: the OS refused to start the engine program — say so, not "pick another model".
      const engineCannotRun = isEngineCannotRunError(err)
      // #1012 code review round 5: an engine file could not be read just now — try again in a minute. The
      // runtime does not latch it (`isStartFailed()` stays false), so no cooldown starts either. #1102: nor
      // for a file of the model that another program holds.
      const filesUnreadable = isEngineFilesUnreadableError(err)
      if (this.runtime?.isStartFailed?.()) {
        this.runtime = null
        this.startFailedAt = Date.now()
        this.startFailedCode = engineCannotRun ? 'engineCannotRun' : 'runtimeFailed'
      }
      if (signal.aborted) {
        this.cancel(jobId)
        return
      }
      // The reason is for the local log only (stderr tails, never content); the renderer
      // gets a friendly code. A runtime failure that knows its own code (#123: timedOut /
      // contextExceeded) keeps it; everything else stays the generic runtimeFailed.
      log.warn('Vision analyze failed', { jobId, error: String(err) })
      this.fail(
        jobId,
        err instanceof VisionAnalyzeError
          ? err.code
          : engineCannotRun
            ? 'engineCannotRun'
            : filesUnreadable
              ? isModelFileHeldError(err)
                ? 'modelFileHeld'
                : 'filesUnreadable'
              : 'runtimeFailed',
        emit
      )
    } finally {
      // #120 item 3: the busy slot is released HERE — after the (possibly aborted) runtime call
      // fully unwound — never in cancel(), so a new analyze can't run concurrently against the
      // `--parallel 1` sidecar while the aborted request is still draining server-side. A job
      // cancelled during the cold start unwinds at once (#637): it has sent no request, so the next
      // job joins the same start and is still the only request on the sidecar.
      this.controllers.delete(jobId)
      if (this.activeJobId === jobId) this.activeJobId = null
    }
  }

  /** Poll one job (unknown jobId ⇒ terminal failed — the DownloadManager `get` precedent). */
  getJob(jobId: string): ImageJob {
    const job = this.jobs.get(jobId)
    return job ? { ...job } : { jobId, state: 'failed', error: null }
  }

  /**
   * Cancel an in-flight job (AbortController). Marks it `cancelled` and aborts the sidecar
   * fetch. Unknown jobId ⇒ terminal failed (consistent with `getJob`).
   */
  cancel(jobId: string): ImageJob {
    const controller = this.controllers.get(jobId)
    if (controller && !controller.signal.aborted) controller.abort()
    const existing = this.jobs.get(jobId)
    if (!existing) return { jobId, state: 'failed', error: null }
    if (existing.state !== 'done' && existing.state !== 'failed') {
      const cancelled: ImageJob = { jobId, state: 'cancelled', error: 'cancelled' }
      this.jobs.set(jobId, cancelled)
      // #120 item 3: deliberately does NOT free `activeJobId` — the aborted runtime call is
      // still unwinding, and a new analyze admitted now would run concurrently against the
      // `--parallel 1` sidecar (it queues server-side behind the draining request — the
      // RUNTIME-5 single-slot-server edge class). run()'s `finally` frees the slot once the
      // abort has fully unwound; until then a new analyze busy-rejects.
      this.evictOldJobs()
      return cancelled
    }
    return { ...existing }
  }

  /** #516: is an image analysis running? An engine update waits rather than cutting it off. */
  hasActiveJob(): boolean {
    return this.activeJobId !== null
  }

  /**
   * #516: let the idle sidecar go so an engine update can replace the folder it runs from —
   * unlike `stop()`, nothing is aborted and finished answers stay pollable (no lock-time purge).
   * A no-op while an analysis runs (the update refuses then); the next analyze rebuilds the
   * runtime, as after `stop()`.
   */
  async releaseRuntime(): Promise<void> {
    if (this.activeJobId !== null) return
    const runtime = this.runtime
    this.runtime = null
    await runtime?.stop?.()
  }

  /**
   * Tear down the lazily-built runtime — wired to workspace LOCK (registerWorkspaceIpc) and
   * QUIT (will-quit), and a safe no-op when nothing was ever built. Any in-flight job is
   * aborted FIRST so its sidecar fetch unwinds as `cancelled` (not a scary `runtimeFailed`)
   * before the child is killed; the next analyze rebuilds a fresh runtime (cold start).
   */
  async stop(): Promise<void> {
    // REL-2: arm the teardown latch FIRST (before any await), so a run() scheduled by an analyze()
    // that interleaves this teardown refuses to rebuild the runtime (see `tearingDown`). Cleared in
    // `finally` so the next analyze after lock/quit-cancel rebuilds a fresh runtime (cold start).
    this.tearingDown = true
    try {
      for (const controller of this.controllers.values()) {
        if (!controller.signal.aborted) controller.abort()
      }
      const runtime = this.runtime
      this.runtime = null
      await runtime?.stop?.()
      // Purge per-process residue at lock/quit (MEDIUM vuln-scan-2026-06-21). Completed-answer
      // text — content derived from the user's private image — must not survive the vault
      // re-encrypt, consistent with the lock path purging resident RAG vectors and zeroing the
      // vault key. Done AFTER the teardown await so an aborting in-flight run() that resumes mid-
      // await can't repopulate the map (and even then it re-records only a content-free terminal
      // job). The orchestrator rebuilds a fresh runtime on the next analyze.
      this.jobs.clear()
      this.controllers.clear()
      this.activeJobId = null
    } finally {
      this.tearingDown = false
    }
  }

  /**
   * Write a job state UNLESS the user cancelled it mid-flight (don't resurrect a `cancelled` job).
   * Returns whether the write was applied, so the terminal `done` path (F18) can also skip
   * `emit.done`/eviction when the job was cancelled — not just avoid the resurrection.
   */
  private set(jobId: string, job: ImageJob): boolean {
    if (this.jobs.get(jobId)?.state === 'cancelled') return false
    this.jobs.set(jobId, job)
    return true
  }

  private fail(jobId: string, error: VisionErrorCode, emit: VisionStreamEmitter): void {
    if (this.jobs.get(jobId)?.state === 'cancelled') return
    const job: ImageJob = { jobId, state: 'failed', error }
    this.jobs.set(jobId, job)
    this.evictOldJobs()
    emit.error(jobId, job)
  }

  /** Bound the job map: drop the oldest non-active entries past `VISION_MAX_JOB_HISTORY`
   *  (insertion order; the active job is never evicted). */
  private evictOldJobs(): void {
    if (this.jobs.size <= VISION_MAX_JOB_HISTORY) return
    for (const id of this.jobs.keys()) {
      if (this.jobs.size <= VISION_MAX_JOB_HISTORY) break
      if (id === this.activeJobId) continue
      this.jobs.delete(id)
    }
  }
}

/**
 * Cap on retained jobs (BUG vuln-scan-2026-06-21). Vision is one-at-a-time, so terminal jobs
 * (each holding its full answer string) accumulated unbounded for the process lifetime. The
 * renderer reads a completed answer from the streamed `done` event, then polls `getJob` a few
 * times — a small history is plenty; older terminal entries are evicted.
 */
const VISION_MAX_JOB_HISTORY = 16

/**
 * Fast-fail window after a FAILED runtime start (#117). Long enough to absorb a rapid retry
 * burst against a genuinely broken model (corrupt GGUF) without paying a re-spawn + full
 * health-timeout wait per attempt; short enough that a deliberate user retry ("Try again"
 * after freeing RAM) lands past it and gets a fresh cold start.
 */
export const VISION_START_FAILURE_COOLDOWN_MS = 5_000

/** A terminal failed job with a code, NOT tracked (validation reject / busy reject). */
function failedJob(error: VisionErrorCode): ImageJob {
  return { jobId: randomUUID(), state: 'failed', error }
}

/**
 * Production runtime factory: resolve the binary + the available model's GGUF + mmproj from
 * the AppContext and build a real `VisionRuntime`. Throws if the assets can't be resolved
 * (the orchestrator already gated on `status.available`, so this is a defensive backstop).
 */
export function createVisionRuntimeFromContext(ctx: AppContext, status: VisionStatus): VisionRuntime {
  const binPath = resolveLlamaServerPath(ctx.paths.rootPath, process.platform, process.env, {
    isDev: ctx.isDev
  })
  if (!binPath) throw new Error('No llama-server binary for the vision sidecar')
  if (noManifestSources(ctx.manifestSources) || !status.modelId) throw new Error('No vision model resolved')
  const found = discoverModelManifests(ctx.manifestSources).manifests.find(
    (m) => m.manifest.id === status.modelId
  )
  if (!found) throw new Error(`Vision model "${status.modelId}" not found`)
  return new VisionRuntime({
    modelId: found.manifest.id,
    binPath,
    modelPath: weightPath(ctx.paths.rootPath, found.manifest),
    projectorPath: mmprojPath(ctx.paths.rootPath, found.manifest),
    contextTokens: found.manifest.recommendedContextTokens
  })
}
