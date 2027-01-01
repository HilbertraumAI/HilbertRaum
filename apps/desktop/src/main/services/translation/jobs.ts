import { randomUUID } from 'node:crypto'
import type {
  TranslateJob,
  TranslateErrorCode,
  TranslateRequest,
  TranslationSourceLang,
  TranslationTargetLang
} from '../../../shared/types'
import { TRANSLATE_MAX_TEXT_CHARS, isTranslationLangCode } from '../../../shared/types'
import { planTranslationWindows } from '../doctasks/translation'
import { log } from '../logging'
import { isCleanStop } from './completion'
import type { CompletionFinal } from './completion'
import { isRequestTimeoutError, isTranslationStartError } from './runtime'
import { isEngineFilesUnreadableError } from '../runtime/engine-load'
import { isModelFileHeldError } from '../runtime/model-file-hold'
import type { Translator } from './index'

// Translate-view job orchestration (TG wave, plan §2 D6). The Translate screen's live TEXT
// translation runs here as a per-job, streaming job on the SAME `ctx.translator` TranslateGemma
// sidecar the document-translation doc-task uses — NOT a second model. A single window is the
// fast path; longer pasted text is planned with the SHARED `planTranslationWindows` (the doc-task
// planner, imported not duplicated — it carries the D4 ≤2K-input clamp) and streamed
// window-by-window into ONE output. The contract mirrors the vision image-job service (jobs map,
// one-at-a-time, busy-REJECT, getActiveJob for remount recovery, stop() on lock/quit).
//
// Privacy (§12/§13, security-model.md): the source text and its translation are TRANSIENT — held
// only in this per-process job map for the life of the job and dropped on lock/quit. NOTHING
// content-bearing is logged or audited; the lifecycle logs and the renderer errors are ids/codes.
//
// D9 busy-gating (recorded): the view job takes the SAME one-at-a-time lane as the doc-task. It
// REFUSES to start while a document task is active (`docTaskBusy`) — the D9 RAM co-residency
// argument (12B translate + a resident chat model + embedder) applies whether the running task is
// a translation (same sidecar) or a summary/compare (chat model). A second view translate while
// one runs is `busy`. The doc-task manager is left unchanged (plan D9 "all other kinds
// unchanged"); the shared sidecar is `--parallel 1`, so the rare reverse race (a doc task started
// while a view translate runs) serializes safely rather than crashing — since #605 in the runtime's
// one-slot queue (`TranslationRuntime.takeSlot`), no longer at the server.

/** A per-job streaming sink, keyed by jobId (the IPC layer binds it to one renderer's sender). */
export interface TranslateStreamEmitter {
  token: (jobId: string, delta: string) => void
  done: (jobId: string, job: TranslateJob) => void
  error: (jobId: string, job: TranslateJob) => void
}

export interface TranslateJobServiceDeps {
  /** The composed translation sidecar handle, or null when no model is installed (O2). */
  getTranslator: () => Translator | null
  /** True while a document task holds the one-at-a-time lane (D9). */
  hasActiveDocTask: () => boolean
  /**
   * True while the workspace LOCK teardown is running (AUD-02). `stop()` below aborts the
   * IN-FLIGHT job, but it takes no permanent latch (a lock must leave the view usable after the
   * next unlock), so a start landing later in that same teardown gets a FRESH, un-aborted
   * controller and its first window would call `translate()` — lazily respawning the ~10 GB
   * sidecar the teardown just suspended, with the pasted source text in its KV cache. The
   * workspace is still "unlocked" throughout (the DB closes only at the very end), so this is
   * the signal that expresses it. Required: the composition root passes `workspace.isLocking()`;
   * a test that is not about the lock passes `() => false`.
   */
  isWorkspaceLocking: () => boolean
}

/** Cap on retained terminal jobs — the interactive view is one-at-a-time, so a tiny history
 *  is plenty (the renderer reads the answer from the streamed `done` event). */
const TRANSLATE_MAX_JOB_HISTORY = 8

/** A terminal failed job with a code, NOT tracked (validation / busy / no-model reject). */
function failedJob(error: TranslateErrorCode): TranslateJob {
  return { jobId: randomUUID(), state: 'failed', error }
}

export class TranslateJobService {
  private readonly jobs = new Map<string, TranslateJob>()
  private readonly controllers = new Map<string, AbortController>()
  /** The single in-flight job (the view's own one-at-a-time serialization). Null when idle. */
  private activeJobId: string | null = null
  /** F-25: purge observers. `stop()` (the lock/quit terminal) emits neither trDone nor trError and
   *  does NOT destroy the window, so it is the THIRD terminal the F-4 IPC detach missed — the IPC
   *  layer subscribes here to run its per-job `destroyed`-listener detach on a purge. */
  private readonly stopListeners = new Set<() => void>()

  constructor(private readonly deps: TranslateJobServiceDeps) {}

  /** Subscribe to `stop()` purges (lock/quit). Returns an unsubscribe. */
  onStop(listener: () => void): () => void {
    this.stopListeners.add(listener)
    return () => this.stopListeners.delete(listener)
  }

  /**
   * Start a view translation. Validates (a model is present, both languages are curated codes,
   * source ≠ target, non-empty text — mirroring the TG-3 server-side rules), enforces the D9
   * lane (busy-REJECT a second view job; refuse while a document task runs), and returns the
   * initial job IMMEDIATELY; the sidecar calls run in the background and stream via `emit`. A
   * refusal returns a terminal `failed` job with a code and is NOT tracked / takes no slot.
   */
  start(req: TranslateRequest | undefined, emit: TranslateStreamEmitter): TranslateJob {
    // AUD-02 — a workspace lock teardown is under way: refuse before anything can reach the
    // sidecar (see `isWorkspaceLocking`). `cancelled` is the honest existing code: the lock IS
    // what cancelled it, and it is the same terminal `stop()` produces for the in-flight job.
    // NOTE on what the user would see: the Translate screen's error map has no `cancelled`
    // entry, so this would fall through to its generic "something went wrong" banner rather
    // than locked-specific copy. That is accepted, not overlooked — this guard is unreachable
    // in production today (the one call site is the IPC handler, which refuses first with the
    // module's localized locked copy), so it is defence in depth for a future caller outside IPC,
    // and adding a renderer code + en/de copy for a path no user can reach would be dead weight.
    if (this.deps.isWorkspaceLocking()) return failedJob('cancelled')
    const translator = this.deps.getTranslator()
    if (!translator) return failedJob('noModel')
    const source = req?.sourceLang
    const target = req?.targetLang
    const text = typeof req?.text === 'string' ? req.text : ''
    if (!isTranslationLangCode(source) || !isTranslationLangCode(target) || source === target) {
      return failedJob('badRequest')
    }
    if (text.trim() === '') return failedJob('badRequest')
    // #160 (BE-3): a generous but FINITE input bound (mirroring the ingest-side caps). Window
    // planning runs synchronously on the main process over the whole paste and the window count
    // is unbounded, so a multi-MB paste stalled the main thread and started an effectively
    // unbounded job; the honest `tooLong` copy points at the document path instead.
    if (text.length > TRANSLATE_MAX_TEXT_CHARS) return failedJob('tooLong')
    // Busy-REJECT (never queue) then the doc-task lane guard (D9).
    if (this.activeJobId) return failedJob('busy')
    if (this.deps.hasActiveDocTask()) return failedJob('docTaskBusy')

    const jobId = randomUUID()
    const job: TranslateJob = { jobId, state: 'queued', text: '', windowsDone: 0 }
    this.jobs.set(jobId, job)
    this.activeJobId = jobId
    const controller = new AbortController()
    this.controllers.set(jobId, controller)
    // Content-free lifecycle log (§12/§13 — jobId + lang pair only, never the text).
    log.info('Translate job started', { jobId, source, target })
    void this.run(jobId, { sourceLang: source, targetLang: target, text }, translator, controller.signal, emit)
    return { ...job }
  }

  private async run(
    jobId: string,
    req: { sourceLang: TranslationSourceLang; targetLang: TranslationTargetLang; text: string },
    translator: Translator,
    signal: AbortSignal,
    emit: TranslateStreamEmitter
  ): Promise<void> {
    // #160 (BE-4): yield one microtask before ANY fallible step. run() executes synchronously up
    // to its first await, so a synchronous terminal (a sync throw, or the plan.windows === 0
    // fail path if it ever became reachable) would emit BEFORE start() returned — the renderer
    // would miss trError against its stale 'queued' snapshot and the IPC layer would attach a
    // destroyed listener + detachers entry for an already-terminal job. The deferral makes every
    // terminal emit strictly-after-return by construction instead of by a packer invariant.
    await Promise.resolve()
    try {
      // The real defense against a start that interleaves a lock/quit teardown is `signal.aborted`:
      // `stop()` aborts every controller BEFORE the vault re-encrypts, so a run() scheduled just
      // before then sees its signal already aborted and bails without touching the suspended sidecar.
      // (A FRESH start during the lock is barred by the AUD-02 admission gate — the IPC
      // `requireUnlocked` and `start()`'s own `isWorkspaceLocking` check, both of which now hold
      // for the WHOLE teardown rather than only after the final re-encrypt; this covers the
      // already-in-flight race, whose controller `stop()` aborted.)
      if (signal.aborted) {
        this.cancel(jobId)
        return
      }
      // Plan the windows against the SIDECAR's launched --ctx-size (+ the D4 ≤2K-input clamp
      // inside the shared planner). Split the paste on BLANK LINES into paragraph "segments"
      // first (mirroring the doc-task, which feeds real parser segments) so a multi-window paste
      // cuts on paragraph boundaries and the '\n\n' window joins fall on real breaks — passing the
      // whole blob would let the planner slice mid-sentence and insert a spurious blank line there.
      // A single over-budget paragraph still splits by token budget (packIntoWindows); a single
      // window round-trips the text verbatim.
      const segments = req.text.split(/\n\s*\n+/).map((s) => s.trim()).filter((s) => s.length > 0)
      const plan = planTranslationWindows(segments.length > 0 ? segments : [req.text], translator.contextWindow())
      if (plan.windows.length === 0) {
        // All-whitespace after normalization (start() already rejected empty) — nothing to do.
        this.fail(jobId, 'badRequest', emit)
        return
      }
      this.patch(jobId, { state: 'translating', windowsTotal: plan.windows.length, windowsDone: 0 })

      // Strictly SEQUENTIAL windows (the sidecar is --parallel 1; #25142). Each window streams
      // its deltas; a blank-line separator is emitted between windows so the live stream AND the
      // final text carry the same joins (the doc-task's '\n\n' framing).
      for (let i = 0; i < plan.windows.length; i++) {
        if (signal.aborted) {
          this.cancel(jobId)
          return
        }
        if (i > 0) this.emitDelta(jobId, '\n\n', emit)
        // TA-5 M7: the view must not silently drop a paragraph. A window that comes back empty,
        // TRUNCATED (no clean stop — M6), or throwing a runtime error is a failed attempt; if it
        // still fails, fail the WHOLE job visibly (runtimeFailed) — an interactive user is better
        // served by an honest failure than by a finished translation with a missing paragraph.
        // (A user cancel aborts `signal` and is handled as `cancelled`, never a failed window.)
        //
        // FA-2 F-2: classify the failure before retrying. A THROW or an EMPTY reply is TRANSIENT
        // (a server-side close, a per-request timeout, an M1 crash-recovery) — retry once. A
        // NON-EMPTY window that did NOT stop cleanly is a deterministic temperature-0 LIMIT stop
        // (a greedy-decode repetition loop / a token-dense clip at the cap): the sidecar decodes
        // greedily with `cache_prompt`, so a retry reproduces the identical truncation and burns
        // another full ~30-min decode for the same outcome. So a limit-stop skips the retry and
        // fails the job now (`limitStop` breaks the attempt loop).
        //
        // FA-1 F-1: checkpoint the accumulated text HERE — after the '\n\n' window separator (i>0),
        // before the attempt loop. A transiently-failed attempt has ALREADY streamed its deltas
        // through emitDelta into job.text; without rollback the retry appends the window a SECOND
        // time and that duplication survives into the terminal `done` text (the silent-output-
        // corruption class the TA wave closed). Restoring the checkpoint before each retry attempt
        // drops the failed attempt's deltas. (The live view may briefly flash the duplicate, but
        // trDone carries the full text and the renderer replaces its output with it.)
        const checkpoint = this.jobs.get(jobId)?.text ?? ''
        let clean = false
        let limitStop = false
        let startFailed = false
        /** #530: the latched start failure was the OS refusing the engine program. */
        let engineCannotRun = false
        /** #913: the latched start failure was the start check finding the model's file damaged. */
        let modelDamaged = false
        /** #1012: the engine's files could not be read just now (#1102: or the model's) — the job stops, no retry. */
        let unreadable: 'filesUnreadable' | 'modelFileHeld' | null = null
        let timedOutSlow = false
        for (
          let attempt = 1;
          attempt <= 2 && !clean && !limitStop && !startFailed && !timedOutSlow && !unreadable;
          attempt++
        ) {
          // Roll back a prior failed attempt's streamed deltas. patch-level, so the cancelled
          // guard in patch() holds — a job cancelled mid-flight is never resurrected by the restore.
          if (attempt > 1) this.patch(jobId, { text: checkpoint })
          let final: CompletionFinal | undefined
          // #160 (BE-2): did any token flow during THIS attempt? Splits the per-request timeout
          // into its two causes — see the classification note in the catch below.
          let sawTokens = false
          try {
            const out = await translator.translate({
              sourceLang: req.sourceLang,
              targetLang: req.targetLang,
              text: plan.windows[i],
              maxTokens: plan.windowMaxTokens,
              signal,
              onToken: (delta) => {
                sawTokens = true
                this.emitDelta(jobId, delta, emit)
              },
              onFinal: (info) => {
                final = info
              }
            })
            if (signal.aborted) {
              this.cancel(jobId)
              return
            }
            clean = out.trim() !== '' && isCleanStop(final)
            if (!clean) {
              // F-2: a non-empty reply that did not stop cleanly is the deterministic limit-stop —
              // do not retry it. An empty reply is the transient class → the loop retries once.
              limitStop = out.trim() !== ''
              log.warn('Translate view window incomplete', { jobId, window: i + 1, attempt, limitStop })
            }
          } catch (err) {
            if (signal.aborted) {
              this.cancel(jobId)
              return
            }
            // A LATCHED sidecar start failure (F-7 / FA-4): the latch re-throws, so a retry is
            // futile, and the user needs the actionable "restart / free memory" copy rather than
            // "runtime failed" — surface the DISTINCT code and stop the attempt loop. Log
            // content-free (the runtime/stderr string, never source/translation text — §Translate
            // view content-free logs).
            if (isTranslationStartError(err)) {
              log.warn('Translate view start failed', { jobId, window: i + 1, error: String(err) })
              startFailed = true
              engineCannotRun = err.engineCannotRun
              modelDamaged = err.modelDamaged
              break
            }
            // #1012 code review round 4: an engine file could not be read just now (the runtime latches
            // nothing, so it rethrows it raw). Every window would fail alike until the lock clears: stop the
            // job with its own "try again in a minute" code — no retry, no generic runtime failure.
            if (isEngineFilesUnreadableError(err)) {
              unreadable = isModelFileHeldError(err) ? 'modelFileHeld' : 'filesUnreadable'
              log.warn('Translate view start failed: a file could not be read', { jobId, window: i + 1, code: unreadable })
              break
            }
            // #160 (BE-2): a per-request TIMEOUT during a LIVE decode (tokens flowed) is as
            // deterministic as a limit stop — temperature-0 on the same hardware reproduces the
            // same too-slow decode, so a retry burns another full timeout for the same outcome.
            // A timeout with NO tokens is a wedged server, where a fresh request IS a reasonable
            // transient bet — that class keeps the retry (fall through).
            if (isRequestTimeoutError(err) && sawTokens) {
              log.warn('Translate view window timed out mid-decode — not retried', {
                jobId,
                window: i + 1,
                attempt
              })
              timedOutSlow = true
              break
            }
            // A runtime error / no-tokens timeout — never a user cancel (that aborts `signal`).
            // A throw is TRANSIENT (F-2): log content-free and let the retry run; a second failure
            // fails the job below. #605: a hung sidecar (`RuntimeUnresponsiveError`) lands here
            // too, tokens or not: the runtime stopped it, so the retry runs on a fresh one.
            log.warn('Translate view window failed', { jobId, window: i + 1, attempt, error: String(err) })
          }
        }
        if (startFailed) {
          this.fail(jobId, engineCannotRun ? 'engineCannotRun' : modelDamaged ? 'modelDamaged' : 'startFailed', emit)
          return
        }
        if (unreadable) {
          this.fail(jobId, unreadable, emit)
          return
        }
        if (!clean) {
          this.fail(jobId, 'runtimeFailed', emit)
          return
        }
        this.patch(jobId, { windowsDone: i + 1 })
      }

      if (signal.aborted) {
        this.cancel(jobId)
        return
      }
      const finalText = (this.jobs.get(jobId)?.text ?? '').trim()
      if (finalText === '') {
        this.fail(jobId, 'empty', emit)
        return
      }
      const done: TranslateJob = {
        jobId,
        state: 'done',
        text: finalText,
        windowsTotal: plan.windows.length,
        windowsDone: plan.windows.length
      }
      // Route through the cancelled-guarded set() so a cancel that landed mid-flight is not
      // overwritten by `done` (and emit.done not re-fired) — the vision F18 hardening.
      if (!this.set(jobId, done)) return
      this.evictOldJobs()
      log.info('Translate job done', { jobId })
      emit.done(jobId, done)
    } catch (err) {
      if (signal.aborted) {
        this.cancel(jobId)
        return
      }
      // The reason is for the local log only (stderr tails, never content); renderer gets a code.
      log.warn('Translate job failed', { jobId, error: String(err) })
      this.fail(jobId, 'runtimeFailed', emit)
    } finally {
      this.controllers.delete(jobId)
      if (this.activeJobId === jobId) this.activeJobId = null
    }
  }

  /** The active job's snapshot (accumulated text + progress) for remount recovery, or null. */
  getActiveJob(): TranslateJob | null {
    if (!this.activeJobId) return null
    const job = this.jobs.get(this.activeJobId)
    return job ? { ...job } : null
  }

  /**
   * Cancel an in-flight job (AbortController). Marks it `cancelled` and aborts the sidecar
   * fetch. Unknown jobId ⇒ terminal failed (the unknown-id shape). Idempotent: the
   * aborted `run()` also lands here.
   */
  cancel(jobId: string): TranslateJob {
    const controller = this.controllers.get(jobId)
    if (controller && !controller.signal.aborted) controller.abort()
    const existing = this.jobs.get(jobId)
    if (!existing) return { jobId, state: 'failed', error: null }
    if (existing.state !== 'done' && existing.state !== 'failed') {
      const cancelled: TranslateJob = { ...existing, state: 'cancelled', error: 'cancelled' }
      this.jobs.set(jobId, cancelled)
      if (this.activeJobId === jobId) this.activeJobId = null
      this.evictOldJobs()
      return cancelled
    }
    return { ...existing }
  }

  /**
   * Abort any in-flight job and purge the job map — wired to workspace LOCK
   * (registerWorkspaceIpc) and QUIT (will-quit / shutdown). The transient source/translation
   * text must not linger past a lock (parity with vision's job-map purge). The sidecar ITSELF is
   * suspended/stopped separately (`ctx.translator`); aborting here BEFORE that keeps the loop
   * from calling `translate()` for the next window and lazily RESPAWNING the just-suspended
   * ~10 GB server. A safe no-op when idle.
   */
  async stop(): Promise<void> {
    for (const controller of this.controllers.values()) {
      if (!controller.signal.aborted) controller.abort()
    }
    this.jobs.clear()
    this.controllers.clear()
    this.activeJobId = null
    // F-25: notify the IPC layer so it detaches each job's `destroyed` once-listener + detachers
    // entry — this terminal fires no trDone/trError and lock does not destroy the window, so without
    // this each lock-during-in-flight cycle leaks one listener (MaxListenersExceededWarning at ~11).
    for (const listener of [...this.stopListeners]) listener()
  }

  /** Append a streamed delta to the job's accumulated text AND forward it to the renderer.
   *  A no-op once the job left `translating` (a late onToken must not resurrect a cancelled job). */
  private emitDelta(jobId: string, delta: string, emit: TranslateStreamEmitter): void {
    const job = this.jobs.get(jobId)
    if (!job || job.state !== 'translating') return
    this.jobs.set(jobId, { ...job, text: (job.text ?? '') + delta })
    emit.token(jobId, delta)
  }

  /** Merge a patch into a job UNLESS it was cancelled (don't resurrect a cancelled job). */
  private patch(jobId: string, patch: Partial<TranslateJob>): void {
    const job = this.jobs.get(jobId)
    if (!job || job.state === 'cancelled') return
    this.jobs.set(jobId, { ...job, ...patch })
  }

  /**
   * Write a terminal job state UNLESS the user cancelled it mid-flight. Returns whether the
   * write was applied, so the `done` path can also skip `emit.done`/eviction on a cancelled job.
   */
  private set(jobId: string, job: TranslateJob): boolean {
    if (this.jobs.get(jobId)?.state === 'cancelled') return false
    this.jobs.set(jobId, job)
    return true
  }

  private fail(jobId: string, error: TranslateErrorCode, emit: TranslateStreamEmitter): void {
    if (this.jobs.get(jobId)?.state === 'cancelled') return
    const job: TranslateJob = { jobId, state: 'failed', error }
    this.jobs.set(jobId, job)
    this.evictOldJobs()
    emit.error(jobId, job)
  }

  /** Bound the job map: drop the oldest non-active entries past the history cap. */
  private evictOldJobs(): void {
    if (this.jobs.size <= TRANSLATE_MAX_JOB_HISTORY) return
    for (const id of this.jobs.keys()) {
      if (this.jobs.size <= TRANSLATE_MAX_JOB_HISTORY) break
      if (id === this.activeJobId) continue
      this.jobs.delete(id)
    }
  }
}
