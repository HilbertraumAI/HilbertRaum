import type { Embedder, EmbedOptions } from './index'
import { EmbedderError, isEmbedderError } from './errors'
import {
  LlamaServer,
  combineSignals,
  failureSignature,
  isBindRaceError,
  isStartAbortError,
  programPath,
  waitUnlessAborted,
  type LlamaServerOptions,
  type ProgramPath,
  type UnexpectedExitInfo
} from '../runtime/sidecar'
import { isEngineCannotRunError, isEngineFilesUnreadableError } from '../runtime/engine-load'
import { isModelFileHeldError, startHelperModel } from '../runtime/model-file-hold'
import { truncateToContext } from '../runtime/context-budget'
import { log } from '../logging'
import type { BoundModelStartCheck } from '../models'

// Real on-device embedder (spec §6, §9.2). Drops in behind the existing
// `Embedder` interface with the SAME id/dimensions as the E5-small manifest, so the
// locked 384-dim Float32 BLOB encoding + `VectorIndex` are unchanged.
//
// Backend choice: a `llama.cpp` `llama-server --embedding` sidecar over loopback —
// the SAME prebuilt binary the chat runtime uses (`runtime/sidecar.ts`). This adds
// ZERO new npm dependencies and no fragile native build (the alternative, an
// onnxruntime-node + tokenizer stack, is a heavier, native add).
// The embeddings server is lazy-started on first `embed()` and reused; `stop()` kills
// it (wired into `will-quit` so no orphan survives). Fully offline: loopback only.

const DEFAULT_DIMENSIONS = 384
const DEFAULT_CONTEXT_TOKENS = 512
// Inputs are truncated to fit the sidecar context BEFORE sending: chunks are sized by
// `approxTokenCount` (~500), but the embedding sidecar context is real BPE tokens (E5-small caps
// at 512) and a chunk's real-token cost is heavier than the estimate, so unmodified inputs
// routinely 500'd the request. The truncation is CJK/Thai-aware and uses the SHARED real-BPE
// safety factor (`REAL_TOKENS_PER_APPROX_TOKEN`) so the embedder and the reranker can't diverge
// (MAINT-2). See `runtime/context-budget.ts` for the factor's rationale (worst-case multilingual
// German ~2 real tokens/word).
/** Embed in bounded batches instead of one giant request (up to 1000 chunks). */
const DEFAULT_EMBED_BATCH_SIZE = 32
/**
 * RT-4 — physical batch (`--batch-size`/`--ubatch-size`) for the embedding sidecar.
 *
 * In embedding mode llama-server FORCES `n_batch = n_ubatch` and DEFAULTS both to 512
 * (it logs "embeddings enabled with n_batch (2048) > n_ubatch (512) … setting
 * n_batch = n_ubatch = 512"). We POST `DEFAULT_EMBED_BATCH_SIZE` (32) inputs per request,
 * each truncated to at most the context, so with the 512 default only ~1 full-length
 * sequence co-decodes per physical batch — the 32-input request is processed in many
 * micro-batches instead of packing several short sequences into one decode.
 *
 * Sizing the physical batch above the context lets multiple in-context sequences co-decode
 * per ubatch (each input ≤ `contextTokens` < this value, so every sequence still fits one
 * ubatch — required because mean pooling cannot split a sequence across ubatches). 2048
 * mirrors the chat sidecar's `CHAT_MAX_PHYSICAL_BATCH` (RT-1); for the 384-dim E5 the extra
 * compute buffer is negligible. We take `max(ctx, …)` so a raised context never exceeds the
 * batch. The reranker raises its batch for the same n_batch=n_ubatch reason
 * (`reranker/llama.ts`), but to fit ONE big query+doc sequence rather than to pack many.
 */
const EMBED_PHYSICAL_BATCH_TOKENS = 2048
/** Per-request bound so a wedged sidecar fails the document instead of hanging it. */
const DEFAULT_REQUEST_TIMEOUT_MS = 120_000
// E5's positional limit is a HARD 512 tokens, and the `REAL_TOKENS_PER_APPROX_TOKEN` factor is a
// heuristic — a dense-enough chunk (heavy subword/code/agglutinative) can still tokenize over the
// context after truncation and the sidecar 400s with `exceed_context_size_error`. On that specific
// overflow we HALVE this batch's truncation budget and retry, down to this floor, so the chunk's
// head still gets embedded instead of failing the whole document. Only an overflowing batch pays.
const MIN_TRUNCATE_CONTEXT_TOKENS = 64
const MAX_TRUNCATE_RETRIES = 5

export type E5EmbedderDeps = Pick<
  LlamaServerOptions,
  'spawn' | 'fetchImpl' | 'findPort' | 'healthTimeoutMs' | 'healthIntervalMs'
>

export interface E5EmbedderOptions extends E5EmbedderDeps {
  /** Embedding-model id tag (the manifest id) written to `embeddings.embedding_model_id`. */
  id: string
  /** The `llama-server` program; a resolver is read at each start (T8.8 E1, `ProgramPath`). */
  binPath: ProgramPath
  /** Absolute path to the E5 GGUF weight file. */
  modelPath: string
  contextTokens?: number
  dimensions?: number
  /** Texts per `/v1/embeddings` request (default 32). */
  batchSize?: number
  /**
   * #913 (G-4 d2): checks the E5's file before each cold start spawns, inside the single-flight start. The composition
   * passes the hashing check: the first start in a workspace hashes the file (the vectors it writes are stored in the
   * index, so a damaged file would spoil it), later ones read the cache. The start-abort signal goes in, so a lock or
   * quit during the hash ends the start at once. `damaged` latches a `start` failure. Absent ⇒ no check.
   */
  checkModel?: BoundModelStartCheck
}

interface EmbeddingResponse {
  data?: Array<{ embedding?: number[]; index?: number }>
}

/**
 * Pull the human-readable reason out of a llama-server error body. It returns the OpenAI-shaped
 * `{ error: { message, type } }` (also `{ error: "…" }` / `{ message }` from older builds); we want
 * the message + type, NOT the JSON envelope dumped at the user. Falls back to the raw (whitespace-
 * collapsed) text for a non-JSON body.
 */
function parseLlamaError(body: string): { message: string; type: string } {
  if (!body) return { message: '', type: '' }
  try {
    const p = JSON.parse(body) as {
      error?: { message?: string; type?: string } | string
      message?: string
    }
    if (p && typeof p.error === 'object' && p.error) {
      return { message: (p.error.message ?? '').trim(), type: (p.error.type ?? '').trim() }
    }
    if (typeof p?.error === 'string') return { message: p.error.trim(), type: '' }
    if (typeof p?.message === 'string') return { message: p.message.trim(), type: '' }
  } catch {
    // Not JSON — fall through to the raw text.
  }
  return { message: body.replace(/\s+/g, ' ').trim(), type: '' }
}

/** True for the sidecar's "input … is larger than the max context size" rejection (the one a
 *  harder truncation + retry can fix), by error `type` or message text across llama.cpp versions. */
function isContextOverflow(err: { message: string; type: string }): boolean {
  return (
    err.type === 'exceed_context_size_error' ||
    /larger than the max context|exceeds? the context|max context size/i.test(err.message)
  )
}

// ---- Opt-in chunk-coverage measurement (dev only; set HR_EMBED_COVERAGE=1) ---------------------
// Answers "what fraction of each chunk does its vector actually cover, and how many chunks exceed
// the embedder's hard context?" using the REAL tokenizer (the sidecar's /tokenize) — the only
// source of truth (the chunker sizes by an APPROX heuristic). Zero cost when the flag is unset.
// Accumulates across a whole re-index and logs a cumulative summary each call, so the LAST line is
// the corpus-wide answer used to decide the upstream chunk size.
function coverageEnabled(): boolean {
  return process.env.HR_EMBED_COVERAGE === '1'
}
const coverageFull: number[] = [] // real tokens of each FULL (untruncated) chunk
const coverageSent: number[] = [] // real tokens actually embedded (after truncation)

async function tokenizeCount(server: LlamaServer, content: string): Promise<number> {
  if (content.trim().length === 0) return 0
  try {
    const res = await server.fetch('/tokenize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content })
    })
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined)
      return -1
    }
    const j = (await res.json()) as { tokens?: unknown[] }
    return Array.isArray(j.tokens) ? j.tokens.length : -1
  } catch {
    return -1
  }
}

function pctl(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]
}

function logCoverageSummary(ctxRealTokens: number): void {
  const full = coverageFull.filter((n) => n >= 0).sort((a, b) => a - b)
  if (full.length === 0) return
  const coverages = coverageSent
    .map((s, i) => (coverageFull[i] > 0 ? Math.min(1, s / coverageFull[i]) : 1))
    .filter((c) => Number.isFinite(c))
    .sort((a, b) => a - b)
  const overflow = full.filter((n) => n > ctxRealTokens).length
  const mean = full.reduce((a, b) => a + b, 0) / full.length
  log.info('[embed-coverage] chunk real-token distribution (cumulative)', {
    chunks: full.length,
    ctxRealTokens,
    fullTokens: { p50: pctl(full, 50), p90: pctl(full, 90), p99: pctl(full, 99), max: full[full.length - 1], mean: Math.round(mean) },
    overflowPct: Math.round((overflow / full.length) * 1000) / 10, // chunks whose full text exceeds ctx
    vectorCoverage: { p10: round2(pctl(coverages, 10)), p50: round2(pctl(coverages, 50)), mean: round2(coverages.reduce((a, b) => a + b, 0) / Math.max(1, coverages.length)) }
  })
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

// ---- #634: typed failures ------------------------------------------------------------------------
// Every failure leaves `embed()` as an `EmbedderError` (or the caller's own AbortError, or #530's
// `EngineCannotRunError`), so callers choose copy by kind. The messages below are the local log's.

const STOPPED_MESSAGE = 'Embedder is stopped (app is shutting down)'
const SUSPENDING_MESSAGE = 'Embedder is suspending (workspace is locking)'

function interrupted(message: string): EmbedderError {
  return new EmbedderError('interrupted', message)
}

/**
 * The path-free form of a start failure. The raw message ends in llama-server's stderr tail, which
 * names the weight file by absolute path (`failed to load model 'D:\…\models\embeddings\….gguf'`),
 * so only the CLASS of `failureSignature` is kept — `exit:code 1`, `timeout`, `launch`, `integrity`
 * — never the tail line it appends (that line can be the path-bearing one).
 */
function startFailure(raw: Error): EmbedderError {
  const kind = failureSignature(raw.message)?.split(' | ')[0]
  return new EmbedderError('start', `The search model could not start${kind ? ` (${kind})` : ''}`)
}

/** undici's socket error with its cause code — `terminated (UND_ERR_SOCKET)` — for the log line. */
function describeRequestError(err: unknown): string {
  if (!(err instanceof Error)) return String(err)
  const code = (err.cause as { code?: unknown } | undefined)?.code
  return `${err.name === 'Error' ? '' : `${err.name}: `}${err.message}${typeof code === 'string' ? ` (${code})` : ''}`
}

/** L2-normalize a vector in place so cosine similarity == dot product (interface contract). */
function l2normalize(vec: Float32Array): Float32Array {
  let norm = 0
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i]
  norm = Math.sqrt(norm)
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm
  }
  return vec
}

/** #475 (ported from `reranker/llama.ts`'s Wave 8 ruling (c)(i), the M5 single-flight teardown
 *  pass): `requesterCount` lives on THIS per-pass object, not on a field the shared promise's
 *  `finally` clears — a field cleared together with the promise reads 0 by the time an awaiting
 *  requester resumes. Unlike the reranker, nothing here re-derives a restart decision from
 *  `requesterCount` (the embedder has no posture-driven restart), but the shape stays identical
 *  so the two sidecars' teardown lifecycles read the same way. */
interface TeardownPass {
  promise: Promise<void>
  requesterCount: number
}

export class E5Embedder implements Embedder {
  readonly id: string
  readonly dimensions: number
  private server: LlamaServer | null = null

  /** Resident right now? (The sidecar is lazy-started and then held for the session.) */
  isLoaded(): boolean {
    return this.server !== null
  }
  private starting: Promise<void> | null = null
  /** Set by `stop()`; a racing lazy start must not resurrect the sidecar after quit. */
  private stopped = false
  /**
   * Set WHILE a teardown pass is in flight (the lock/quit kill path) and cleared together with
   * `teardownPass` when the shared pass settles — the `suspend()` analogue of `stopped` (F19,
   * full-audit-2026-06-29-postmerge). `stop()` arms the permanent `stopped` latch before tearing
   * down so a racing `ensureStarted` can't spawn an orphan; `suspend()` (workspace lock) does NOT,
   * so without this flag a `suspend()` that interleaves with a concurrent `embed()` (a RAG query /
   * tree-build embedding, NOT in `inFlightStreams`) could stop the OLD sidecar while a fresh
   * `ensureStarted` spawns and RETAINS a new one — surviving the lock with chunk-text-derived
   * state in process memory. `ensureStarted` refuses while it is set. Unlike `stopped` it CLEARS
   * when the shared pass settles (#475: together with `teardownPass`, never per-caller), so a
   * normal post-suspend `embed()` still lazily restarts.
   */
  private tearingDown = false
  /**
   * #475: the in-flight single-flight teardown pass (ported from `reranker/llama.ts`'s Wave 8
   * ruling (c)(i), the M5 pattern). Every overlapping `suspend()`/`stop()` call SHARES this one
   * promise; without it, a second overlapping call would see `this.server` already nulled by the
   * first (the no-op branch) and clear `tearingDown` in its OWN `finally` while the first caller's
   * `await server.stop()` was still in flight — the exact race #475 reported. Null when no
   * teardown is in flight.
   */
  private teardownPass: TeardownPass | null = null
  /**
   * Failed-start latch (the LlamaReranker's pattern): a sidecar that could not start for a
   * PERMANENT fault (e.g. a corrupt/incompatible GGUF) must not be re-spawned and re-awaited for
   * the full health timeout on EVERY embed. A TRANSIENT port-bind race does NOT arm it (F4 — see
   * `ensureStarted`'s `.catch`): leaving it null lets the next embed() re-attempt a fresh start.
   * Unlike the reranker's, this latch CLEARS on `suspend()` (workspace lock): the embedder has no
   * graceful degradation — a latched failure blocks all imports — so the user must be able to
   * replace the weight file and retry via lock/unlock without restarting the app.
   */
  private startFailed: Error | null = null
  /**
   * #634: every sidecar a teardown (lock/quit) took down. A request that dies with one of these was
   * interrupted; one that dies with a sidecar that crashed on its own failed. `this.server` alone
   * cannot tell them apart, since both null it. Weak, so a retired server is not kept alive.
   */
  private readonly retired = new WeakSet<LlamaServer>()
  /**
   * Aborts the IN-FLIGHT lazy start on lock/quit (#244 — the translation
   * runtime's #159 / BE-1 pattern, ported): the child is killed inside the health wait and the
   * start rejects with an AbortError, instead of the teardown awaiting the full health window
   * (180 s by default) of a wedged cold start it is about to kill anyway. One per start.
   */
  private startAbort: AbortController | null = null
  /** Residency listeners (`onResidencyChange`): fired after `isLoaded()` flips. */
  private readonly residencyListeners = new Set<() => void>()

  constructor(private readonly opts: E5EmbedderOptions) {
    this.id = opts.id
    this.dimensions = opts.dimensions ?? DEFAULT_DIMENSIONS
  }

  /**
   * Subscribe to residency transitions (PR #303 P3): the lazy start landing and the
   * suspend/stop teardown — everything that flips `isLoaded()`. Fired synchronously after
   * the flip, before the kill is awaited. Observability only; a throwing listener never
   * breaks the sidecar's lifecycle. Returns the unsubscribe.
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

  /**
   * #634: a sidecar that dies on its own after it was healthy (a crash, an OS kill) is dropped, so
   * the next `embed()` starts a fresh one. Before, the dead server stayed `this.server` and every
   * later request failed "fetch failed" until a lock/unlock — the row's Try again could not work.
   * No crash latch: the embedder has no degraded mode, and a restart of the small E5 model is cheap.
   */
  private handleUnexpectedExit(server: LlamaServer, info: UnexpectedExitInfo): void {
    if (this.server !== server) return
    this.server = null
    this.emitResidencyChange()
    log.warn('The search model (embeddings sidecar) exited unexpectedly; the next request starts it again', {
      exitCode: info.exitCode,
      exitSignal: info.exitSignal
    })
  }

  /** Lazily spawn the embeddings sidecar (once). Concurrent callers share one start. `callerSignal`
   *  ends only this caller's wait for it (#635: before, a Stop during a start that hung waited out
   *  the 180 s health budget), never the start: an import embedding with no signal may share it. */
  private async ensureStarted(callerSignal?: AbortSignal): Promise<LlamaServer> {
    if (this.stopped) throw interrupted(STOPPED_MESSAGE)
    // F19: refuse to spawn while a teardown (lock/quit) is in progress — a sidecar started here
    // would survive the lock. The `suspend()` analogue of the `stopped` guard for `stop()`.
    if (this.tearingDown) throw interrupted(SUSPENDING_MESSAGE)
    if (this.startFailed) throw this.startFailed
    if (this.server) return this.server
    if (!this.starting) {
      const abort = new AbortController()
      this.startAbort = abort
      // #913 (G-4 d2): the file check runs first, inside this single-flight start, and nothing spawns
      // until it says `ok`; a teardown aborts it like the health wait. Without a check the spawn stays
      // synchronous, as before.
      const check = this.opts.checkModel
      const launched = check
        ? check(abort.signal).then((verdict) => {
            if (abort.signal.aborted) throw new DOMException('The search model start was aborted', 'AbortError')
            if (verdict === 'damaged') throw new EmbedderError('start', 'The search model file failed its check')
            return this.launch(abort)
          })
        : this.launch(abort)
      this.starting = launched
        .catch((err) => {
          const error = err instanceof Error ? err : new Error(String(err))
          // #244: a teardown-ABORTED start is not a load fault — never latch
          // `startFailed`; the next embed() after unlock must attempt a fresh start.
          if (isStartAbortError(err) || abort.signal.aborted) {
            throw interrupted(this.stopped ? STOPPED_MESSAGE : SUSPENDING_MESSAGE)
          }
          // #913: the check found the file damaged — already the path-free `start` failure (the copy
          // sends the user to "Check all model files"). Latched like a load fault; a re-download
          // (`onModelInstalled`), a clean check of the file (`rearmStartRefusals`) or a lock re-arms it.
          if (isEmbedderError(err)) {
            this.startFailed = err
            throw err
          }
          // #530: the OS refused the program — its own typed, path-free error and copy.
          // #634: anything else becomes the path-free `start` failure — except a bind race, which
          // is transient and never latched (F4 below): a retry fixes it, so it reads `failed`, not
          // "check the model files". The raw message, whose stderr tail names the weight file by
          // absolute path, goes to the local log only, once.
          const bindRace = isBindRaceError(error.message)
          // #1012 code review: an engine file the pre-spawn check could not read just now (an antivirus
          // holding it) is as transient as a bind race: `failed` (try again), never latched. #1102: so is the
          // search model's own file, held by another program.
          const unreadable = isEngineFilesUnreadableError(error)
          const typed = isEngineCannotRunError(error)
            ? error
            : bindRace
              ? new EmbedderError('failed', 'The search model lost its port while starting (address already in use)')
              : unreadable
                ? new EmbedderError(
                    'failed',
                    `The search model was not started: ${isModelFileHeldError(error) ? 'its file' : 'a file of the AI engine'} could not be read just now`
                  )
                : startFailure(error)
          if (typed !== error) log.warn('The search model could not start', { error: error.message })
          // F4 (post-merge audit): a TRANSIENT port-bind race must NOT arm the failed-start latch.
          // LlamaServer.start retries a bind race only ONCE (REL-1); losing the port twice during
          // the near-simultaneous chat+embedder+reranker+vision startup throws a bind-class error.
          // The latch is for a PERMANENT fault (a bad/incompatible GGUF) — arming it for a race
          // silently disabled ALL imports for the session (the embedder has no graceful
          // degradation) until lock/unlock. Leave it null so the next embed() re-attempts a fresh
          // start on a new port — mirroring the GPU ladder's transient treatment of the same class.
          if (!bindRace && !unreadable) this.startFailed = typed
          throw typed
        })
        .finally(() => {
          this.starting = null
          if (this.startAbort === abort) this.startAbort = null
        })
    }
    await waitUnlessAborted(this.starting, callerSignal)
    // F19: a teardown (lock/quit) may have begun during the await above and already nulled the
    // server we'd return — re-check rather than hand back a sidecar that's being / about to be
    // stopped (mirrors the top-of-function guards).
    if (this.stopped) throw interrupted(STOPPED_MESSAGE)
    if (this.tearingDown) throw interrupted(SUSPENDING_MESSAGE)
    if (!this.server) throw this.failed('Embeddings server failed to start')
    return this.server
  }

  /** Spawn the sidecar for the start `abort` belongs to and install it once healthy. */
  private launch(abort: AbortController): Promise<void> {
    const ctx = this.opts.contextTokens ?? DEFAULT_CONTEXT_TOKENS
    // RT-4: size the physical batch above the context so multiple in-context inputs of a
    // 32-input request co-decode per ubatch instead of the 512 embedding-mode default
    // processing them ~1 at a time. `max(ctx, …)` keeps batch ≥ ctx for raised contexts.
    const physicalBatch = Math.max(ctx, EMBED_PHYSICAL_BATCH_TOKENS)
    const server = new LlamaServer({
      binPath: programPath(this.opts.binPath),
      modelPath: this.opts.modelPath,
      contextTokens: ctx,
      // `--embedding` switches llama-server to the embeddings endpoint; mean pooling
      // is what E5 expects. `--device none` PINS the embedder to CPU
      // (architecture.md GPU record §7): the 384-dim model gains little from a GPU,
      // and pinning keeps ingestion immune to driver flakiness and VRAM contention
      // with the chat model. `--batch-size`/`--ubatch-size` raise the physical batch
      // for multi-sequence throughput (RT-4; see EMBED_PHYSICAL_BATCH_TOKENS).
      extraArgs: [
        '--embedding',
        '--pooling',
        'mean',
        '--device',
        'none',
        '--batch-size',
        String(physicalBatch),
        '--ubatch-size',
        String(physicalBatch)
      ],
      spawn: this.opts.spawn,
      fetchImpl: this.opts.fetchImpl,
      findPort: this.opts.findPort,
      healthTimeoutMs: this.opts.healthTimeoutMs,
      healthIntervalMs: this.opts.healthIntervalMs,
      // #244: let a lock/quit teardown abort this start mid-health-wait (the child is killed
      // via the normal stop path; start() rejects AbortError — never latched, see `ensureStarted`).
      startAbortSignal: abort.signal,
      // #634: a crash after the start drops the server, so the next embed() starts a fresh one.
      onUnexpectedExit: (info) => this.handleUnexpectedExit(server, info)
    })
    return startHelperModel(server, [this.opts.modelPath]).then(() => {
      this.server = server
      this.emitResidencyChange()
    })
  }

  /**
   * Truncate an input to the context budget (the vector covers the chunk's head). CJK/Thai-aware
   * via the shared `truncateToContext` so space-less scripts and subword-heavy languages can't
   * slip past a naive word count and overflow the sidecar (HTTP 500); the budget uses the shared
   * real-BPE safety factor (`runtime/context-budget.ts`).
   */
  private truncateForContext(text: string): string {
    return truncateToContext(text, this.opts.contextTokens ?? DEFAULT_CONTEXT_TOKENS)
  }

  /** #634: a request that went wrong once the sidecar was up; the detail goes to the local log. */
  private failed(message: string): EmbedderError {
    log.warn('A search-model request failed', { error: message })
    return new EmbedderError('failed', message)
  }

  /**
   * #634: what a request that threw means. The caller's own Stop passes through untouched — a
   * clean cancellation, never a failure. A request whose sidecar a lock or quit took down was
   * interrupted (the teardown kills the child under it, so undici reports "terminated" or "fetch
   * failed"); our own deadline is a timeout; anything else failed — undici's socket errors after a
   * crash included.
   */
  private requestFailure(
    err: unknown,
    server: LlamaServer,
    request: AbortSignal,
    caller: AbortSignal | undefined,
    timeoutMs: number
  ): unknown {
    if (caller?.aborted || isEmbedderError(err)) return err
    if (this.stopped) return interrupted(STOPPED_MESSAGE)
    if (this.tearingDown || this.retired.has(server)) return interrupted(SUSPENDING_MESSAGE)
    if (request.aborted && (request.reason as { name?: unknown } | undefined)?.name === 'TimeoutError') {
      log.warn('A search-model request timed out', { timeoutMs })
      return new EmbedderError('timeout', `The search model did not answer within ${timeoutMs} ms`)
    }
    return this.failed(`Embedding request failed: ${describeRequestError(err)}`)
  }

  /**
   * Embed texts → L2-normalized `Float32Array`s, one per input, in order. Inputs are
   * truncated to the sidecar context (see `truncateForContext` / `runtime/context-budget.ts`),
   * sent in bounded batches, and each request carries a timeout so a wedged sidecar cannot park a
   * document in `embedding` forever. `opts.signal` (a user "Stop") is combined with
   * the timeout so query embedding cancels promptly (M-C5). Both cover the whole request, the
   * body read included (#607). The signal also ends this caller's wait for a cold start, which
   * keeps running for anyone else sharing it (#635). A failure rejects with an `EmbedderError` whose
   * `kind` says what went wrong (#634), with #530's `EngineCannotRunError`, or — for a Stop — with
   * the caller's own abort.
   */
  async embed(texts: string[], opts?: EmbedOptions): Promise<Float32Array[]> {
    if (texts.length === 0) return []
    // #635: a caller already stopped starts nothing; one stopped during the start stops waiting.
    opts?.signal?.throwIfAborted()
    const server = await this.ensureStarted(opts?.signal)
    const prepared = texts.map((t) => this.truncateForContext(t))
    const batchSize = Math.max(1, this.opts.batchSize ?? DEFAULT_EMBED_BATCH_SIZE)
    const ctxBudget = this.opts.contextTokens ?? DEFAULT_CONTEXT_TOKENS

    // Empty/whitespace inputs are NEVER sent to the sidecar: llama.cpp's `/v1/embeddings` rejects an
    // empty input with HTTP 400, and an empty chunk has nothing to embed. They take an all-zero
    // vector (cosine 0 — never a false match), matching the mock embedder's documented contract for
    // empty text. Only the non-empty inputs are batched; results are placed back by original index.
    const out: Float32Array[] = new Array<Float32Array>(prepared.length)
    const pending: number[] = []
    for (let i = 0; i < prepared.length; i++) {
      if (prepared[i].trim().length === 0) out[i] = new Float32Array(this.dimensions)
      else pending.push(i)
    }
    // Dev measurement (HR_EMBED_COVERAGE=1): tokenize FULL chunk vs what we actually send, to size
    // the upstream chunker against E5's hard context. Separate pass so the embed loop stays clean.
    if (coverageEnabled()) {
      for (const i of pending) {
        coverageFull.push(await tokenizeCount(server, texts[i]))
        coverageSent.push(await tokenizeCount(server, prepared[i]))
      }
      logCoverageSummary(ctxBudget)
    }
    for (let start = 0; start < pending.length; start += batchSize) {
      // REL-3 (full-audit-2026-06-29 follow-up): re-check teardown BETWEEN batches. `server` was
      // captured once above; a suspend()/stop() mid-loop (workspace lock / quit, racing a large
      // ingestion's many batches) nulls `this.server` and kills the child, so the NEXT
      // `server.fetch` would throw the runtime's "llama-server is not started" (or a count
      // mismatch) — a confusing per-document error. Surface the SAME clean, recognizable
      // cancellation `ensureStarted` raises instead. `this.server !== server` is the durable
      // signal: teardown nulls (or replaces) `this.server` and that staleness persists even after
      // `tearingDown` clears in teardown's `finally` (so a suspend that COMPLETED between batches is
      // caught too, not only one still in progress). `stopped` is checked first for the quit path.
      // #634: the durable signal is now `retired`, since a crash nulls `this.server` too (and that
      // batch failed: it would go to a dead sidecar, so it ends here as `failed`).
      if (this.stopped) throw interrupted(STOPPED_MESSAGE)
      if (this.tearingDown || this.retired.has(server)) throw interrupted(SUSPENDING_MESSAGE)
      if (this.server !== server) throw this.failed('The search model stopped during the request')
      const batchIdx = pending.slice(start, start + batchSize)
      // First attempt uses the already-prepared (default-budget) truncation; a context overflow
      // re-truncates THIS batch from the originals at a smaller budget and retries (see below).
      let batch = batchIdx.map((i) => prepared[i])
      let truncCtx = ctxBudget
      let json!: EmbeddingResponse
      for (let attempt = 0; ; attempt++) {
        // REL-4: own the per-attempt timeout so it is cleared the instant the request settles —
        // hundreds of batches in a large ingestion otherwise leave hundreds of live timers. #607: the
        // request settles once its BODY is read, not when `fetch` resolves at the headers. Clearing
        // there left the body read with no deadline of ours (only undici's 300 s idle limit) and
        // detached the caller's signal, so a Stop could not reach a stalled body either.
        const combined = combineSignals(opts?.signal, DEFAULT_REQUEST_TIMEOUT_MS)
        let res: Response
        let errorBody: string
        try {
          res = await server.fetch('/v1/embeddings', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ model: this.id, input: batch }),
            signal: combined.signal
          })
          if (res.ok) {
            json = (await res.json()) as EmbeddingResponse
            break
          }
          // llama.cpp wraps the reason in `{ error: { message, type } }`. Read it (also drains the
          // body, releasing the connection). Still under the deadline: a stalled error body leaves
          // only the status (#594's rule for the chat error body).
          errorBody = (await res.text().catch(() => '')).trim()
        } catch (err) {
          throw this.requestFailure(err, server, combined.signal, opts?.signal, DEFAULT_REQUEST_TIMEOUT_MS)
        } finally {
          combined.clear()
        }
        // Surface just the message — never the JSON envelope.
        const err = parseLlamaError(errorBody)
        // Context overflow despite truncation (the heuristic factor can't guarantee fit for an
        // arbitrary-density chunk against E5's hard 512): halve this batch's budget and retry so the
        // chunk's head still embeds instead of failing the document. Only this batch is re-truncated.
        if (isContextOverflow(err) && truncCtx > MIN_TRUNCATE_CONTEXT_TOKENS && attempt < MAX_TRUNCATE_RETRIES) {
          truncCtx = Math.max(MIN_TRUNCATE_CONTEXT_TOKENS, Math.floor(truncCtx / 2))
          batch = batchIdx.map((i) => truncateToContext(texts[i], truncCtx))
          continue
        }
        throw this.failed(
          `Embedding request failed: HTTP ${res.status}${err.message ? ` — ${err.message.slice(0, 500)}` : ''}`
        )
      }
      const data = json.data ?? []
      if (data.length !== batch.length) {
        throw this.failed(`Embedding count mismatch: expected ${batch.length}, got ${data.length}`)
      }
      // Order by `index` so the result lines up with the input batch. The OpenAI
      // embeddings schema makes `index` optional, so handle the two clean cases and
      // reject the mixed one (L3): if EVERY entry carries an `index`, sort by it; if
      // NONE do, trust the response's array order. A partial mix would collapse the
      // missing entries to 0 and silently misalign vectors↔chunks (the count guard
      // above still passes), so fail loudly instead.
      const withIndex = data.filter((d) => typeof d.index === 'number').length
      if (withIndex !== 0 && withIndex !== data.length) {
        throw this.failed(
          `Embedding response mixes indexed and unindexed entries (${withIndex}/${data.length}); cannot order safely`
        )
      }
      const ordered =
        withIndex === data.length
          ? [...data].sort((a, b) => (a.index as number) - (b.index as number))
          : data
      for (let k = 0; k < ordered.length; k++) {
        // Reject a missing/short vector rather than storing a 0/short-dim row: such a row
        // is silently un-searchable (the VectorIndex dimension guard skips it) and the
        // document would still report `indexed`. Failing here surfaces it as a doc error.
        const raw = ordered[k].embedding ?? []
        if (raw.length !== this.dimensions) {
          throw this.failed(`Embedding dimension mismatch: expected ${this.dimensions}, got ${raw.length}`)
        }
        // ordered[k] lines up with batch position k (sorted by `index` when present, else array
        // order) → place it at the original input index this batch entry came from.
        out[batchIdx[k]] = l2normalize(Float32Array.from(raw))
      }
    }
    return out
  }

  /**
   * Kill the embeddings sidecar (no-op if it was never started). PERMANENT — used on
   * `will-quit`, where a racing lazy start must not resurrect the child as an orphan.
   */
  async stop(): Promise<void> {
    this.stopped = true
    await this.teardown()
  }

  /**
   * Kill the sidecar but allow a lazy restart on the next `embed()`.
   * Used on workspace LOCK: the in-memory chunk text must go, but the app keeps
   * running — the permanent `stop()` latch would make every post-lock/unlock
   * import fail with "Embedder is stopped". Also clears the failed-start latch
   * (see its declaration for why this differs from the reranker).
   */
  async suspend(): Promise<void> {
    // Cleared after the teardown. The teardown aborts an in-flight start first, so that start's
    // failure never latches (#244, `ensureStarted`'s `.catch`); clearing last is a second guard for
    // the same outcome (L4).
    await this.teardown()
    this.startFailed = null
  }

  /**
   * #530: re-arm the failed-start latch WITHOUT a teardown — called when the chat engine is
   * installed or "Check again" found that the engine runs now. Before #530 only a lock/unlock
   * (or a restart) re-armed it, so an engine repaired mid-session still failed every import.
   * Harmless on a live sidecar: the latch is only ever set on a start that did not come up.
   */
  resetStartFailure(): void {
    this.startFailed = null
  }

  /**
   * #475: start or join the single-flight teardown pass and return the PASS object (mirroring
   * `reranker/llama.ts`'s `beginOrJoinTeardown`) — an overlapping `suspend()`/`stop()` joins the
   * SAME in-flight pass instead of racing a second `doTeardown()` that would see `this.server`
   * already nulled and return early while the first caller's kill is still in flight.
   */
  private beginOrJoinTeardown(): TeardownPass {
    if (this.teardownPass) {
      this.teardownPass.requesterCount++
      return this.teardownPass
    }
    this.tearingDown = true
    const pass: TeardownPass = { promise: Promise.resolve(), requesterCount: 1 }
    pass.promise = this.doTeardown().finally(() => {
      // Cleared together, only when THIS shared pass has fully settled — never by an earlier
      // caller's `finally` while a later joiner is still inside it (single-flight, M5).
      this.tearingDown = false
      this.teardownPass = null
    })
    this.teardownPass = pass
    return pass
  }

  private async teardown(): Promise<void> {
    await this.beginOrJoinTeardown().promise
  }

  /**
   * The actual kill, run exactly once per pass regardless of how many callers joined it (#475,
   * ported from `reranker/llama.ts`'s `doTeardown`).
   */
  private async doTeardown(): Promise<void> {
    // A lazy start may be IN FLIGHT (first embed() racing app quit): `this.server` is
    // only assigned after start() resolves, so returning here would let the spawned
    // child outlive the app as an orphan. #244: ABORT it rather than
    // wait it out — the abort kills the child inside the health wait (the normal stop
    // path, no orphan), the start rejects AbortError (never latches `startFailed`), and
    // the await below settles in about one health-poll interval instead of the full
    // 180 s health window of a wedged cold start.
    this.startAbort?.abort()
    if (this.starting) {
      await this.starting.catch(() => undefined)
    }
    const server = this.server
    this.server = null
    if (server) {
      // #634: before the kill, so a request the kill ends reads as interrupted, not failed.
      this.retired.add(server)
      this.emitResidencyChange()
      await server.stop()
    }
  }
}

/** Factory mirroring `createMockEmbedder`; selected when the binary + E5 weights exist. */
export function createE5Embedder(opts: E5EmbedderOptions): E5Embedder {
  return new E5Embedder(opts)
}
