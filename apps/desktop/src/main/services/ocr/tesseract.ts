import { statSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import type { Worker } from 'node:worker_threads'
import { log } from '../logging'
import type {
  OcrAvailability,
  OcrEngine,
  OcrOrientation,
  OcrRecognizeOptions,
  OcrResult
} from './index'
import { languagesWithoutData } from './language-data'
import { OCR_ORIENTATION_LANG, orientImage, type OcrTurn } from './orientation'

// tesseract.js OCR backend. Node mode only: the worker script
// and the WASM core load from the app's own pinned npm packages; image bytes are
// decoded inside the WASM core (no canvas anywhere in the main process).
//
// The offline wiring is the load-bearing part — tesseract.js's DEFAULTS phone a
// CDN and write a cache into the current directory, so every option here is explicit:
//   - `langPath`  → the drive's `ocr/` dir (never the remote-CDN default)
//   - `gzip: true` → reads the vendored `<lang>.traineddata.gz` exactly as shipped
//   - `cacheMethod: 'none'` → no surprise `./{lang}.traineddata` writes
//   - `workerPath` → resolved explicitly, with the packaged-app `app.asar` →
//     `app.asar.unpacked` rewrite (worker_threads cannot load a script out of asar;
//     electron-builder.yml unpacks both tesseract packages)
//
// One worker is created lazily on first use and reused across pages/files (init costs
// ~0.3 s); recognitions are serialized through a promise chain — tesseract.js workers
// are single-job. Two teardowns (BE-5): `stop()` is the PERMANENT will-quit teardown — it
// terminates the worker and LATCHES (later recognitions reject); `suspend()` is the
// non-latching workspace-lock teardown — it terminates the warm worker so no decoded page
// bytes linger in a WASM worker across the re-encrypt, but the next recognition lazily
// respawns a fresh worker.
//
// Orientation (#538): a page turns upright through an orientation marker on its bytes
// (`orientation.ts`), and `detectOrientation` runs Tesseract OSD in a SECOND, lazily started
// worker — the legacy-capable core (`legacyCore`) over the drive's `osd.traineddata.gz`. That
// worker is optional in every sense: no file → no detection; a failed start, a timeout or a death →
// detection is off until that file is replaced (#1137), and a failed start or a death is logged; the
// recognizer's availability never changes.
// It is serialized on the same chain and torn down with the recognizer (lock, quit).

/** OEM 1 = LSTM_ONLY. The vendored traineddata is LSTM-only (the WASM core
 * cannot run legacy/float models — `tessdata_best` float crashes it). */
const OEM_LSTM_ONLY = 1

/** OEM 0 = TESSERACT_ONLY: the legacy engine, the only one Tesseract OSD runs on (#538). */
const OEM_TESSERACT_ONLY = 0

/**
 * Per-PAGE recognition timeout ceiling (REL-2). A tesseract.js WASM job cannot be
 * cooperatively cancelled — once `worker.recognize()` is in flight a crafted/huge image
 * could spin for the whole session, and because recognitions are serialized through one
 * worker chain, one wedged page would block every later page. So a page that exceeds this
 * ceiling terminates the worker (recreated lazily) and rejects, freeing the chain. 2 min is
 * generous for a single ≤4096px page even on slow hardware. Override with
 * `HILBERTRAUM_OCR_PAGE_TIMEOUT_MS`.
 */
export const DEFAULT_OCR_PAGE_TIMEOUT_MS = 2 * 60 * 1000

/**
 * Bound on one worker start (module load + WASM core + language init). tesseract.js never
 * settles `createWorker()` when its worker dies while loading, so without a bound a hung start
 * would block every later recognition. 30 s covers a cold USB read; a real load failure or a
 * damaged language file rejects at once via the worker hook and `errorHandler` below. (#232, #1049)
 */
export const DEFAULT_OCR_WORKER_START_TIMEOUT_MS = 30_000

/**
 * Delay before a re-probe after a LIVE worker death. One page's WASM abort is not proof that the
 * build cannot run OCR, so the engine goes back to `'probing'` and re-proves itself once:
 * success → `'available'`, a failed start → `'unavailable'`. (#232)
 */
export const DEFAULT_OCR_REPROBE_DELAY_MS = 1_000

function resolveOcrPageTimeoutMs(): number {
  const env = Number(process.env.HILBERTRAUM_OCR_PAGE_TIMEOUT_MS)
  return Number.isFinite(env) && env > 0 ? env : DEFAULT_OCR_PAGE_TIMEOUT_MS
}

/**
 * The tesseract.js Node worker entry this engine spawns. Exported so the asar closure test
 * (`tests/integration/asar-unpack-closure.test.ts`) walks the same entry. (#232)
 */
export const TESSERACT_WORKER_ENTRY = 'tesseract.js/src/worker-script/node/index.js'

function toError(err: unknown, fallback: string): Error {
  if (err instanceof Error) return err
  const text = typeof err === 'string' ? err : ''
  return new Error(text.length > 0 ? text : fallback)
}

export interface TesseractOcrEngineOptions {
  /** Directory containing the vendored `<lang>.traineddata.gz` files. */
  langDir: string
  /** Languages to recognize with (files proven present by the factory). */
  languages: string[]
  /**
   * The app's own files among them, which it can install again: one without data fails the start. Any other was added by
   * hand and is left out of the start instead (#1137). Default: all of them are its own.
   */
  ownLanguages?: readonly string[]
  /**
   * Injection seam for tests: returns the tesseract.js module (its `createWorker`).
   * Default lazily `require`s the real pinned package on first recognition.
   */
  loadTesseract?: () => Promise<TesseractModule>
  /**
   * Start in the `'probing'` state: the engine reports unavailable until `probe()` (or a first
   * recognition) proves the worker runs in this build. Set for packaged builds; dev builds start
   * `'available'`. (#232)
   */
  probeRequired?: boolean
}

/**
 * The installed tesseract.js version, for the engine id (BE-9). `createRequire` reads the
 * package's own `package.json` — the packaged-safe idiom (a JSON read needs no
 * `app.asar.unpacked` rewrite, unlike the worker_threads script). A future version bump then
 * stamps the RIGHT `ocr_json.engineId` provenance instead of a stale hardcoded string.
 */
function resolveTesseractVersion(): string {
  try {
    const req = createRequire(import.meta.url)
    const pkg = req('tesseract.js/package.json') as { version?: unknown }
    return typeof pkg.version === 'string' && pkg.version.length > 0 ? pkg.version : 'unknown'
  } catch {
    return 'unknown'
  }
}

/** The slice of tesseract.js this engine touches (kept narrow for the fake). */
export interface TesseractModule {
  createWorker(
    langs: string[],
    oem: number,
    options: Record<string, unknown>
  ): Promise<TesseractWorker>
}

export interface TesseractWorker {
  recognize(image: Buffer): Promise<{ data: { text: string; confidence: number } }>
  /** Tesseract OSD (a legacy-core worker only). Optional so the recognition fakes stay minimal. */
  detect?(image: Buffer): Promise<{
    data: { orientation_degrees: number | null; orientation_confidence: number | null }
  }>
  terminate(): Promise<unknown>
}

/**
 * Resolve the Node worker script tesseract.js spawns, rewriting an `app.asar` path to
 * its `app.asar.unpacked` twin: `worker_threads` loads scripts via real filesystem
 * reads, which cannot see inside the archive (packaged-app caveat). Exported for
 * the vendored-path unit test.
 */
export function resolveWorkerScriptPath(resolved: string): string {
  return resolved.replace(/\bapp\.asar([\\/])/, 'app.asar.unpacked$1')
}

/**
 * Put every 'message' listener on `raw` behind a try/catch that hands a throw to `onThrow` (guard (d) of `spawnNow`).
 * tesseract.js 7.0.0's worker answers a failed `initialize` twice, `reject('initialization failed')` and then
 * `resolve()` (worker-script/index.js:305-312), and its message handler then reads the settled job's entry again
 * (createWorker.js:208): a TypeError thrown from the Worker's 'message' event, so an uncaughtException that ended the app
 * at start-up (a damaged language file; measured on the packaged 0.1.64 and 0.1.66). The caller's `onThrow` fails the
 * start; once the start has settled, failing it changes nothing and the stray message is dropped.
 */
function guardMessageListeners(raw: Worker, onThrow: (err: Error) => void): void {
  for (const listener of raw.listeners('message') as Array<(value: unknown) => void>) {
    raw.off('message', listener)
    raw.on('message', (value: unknown) => {
      try {
        listener.call(raw, value)
      } catch (err) {
        onThrow(toError(err, 'OCR worker failed while starting'))
      }
    })
  }
}

async function loadRealTesseract(): Promise<TesseractModule> {
  // Lazy import: the package only loads when a recognition
  // actually happens. `tesseract.js` is CJS; the dynamic import interops fine.
  const mod = (await import('tesseract.js')) as unknown as
    | TesseractModule
    | { default: TesseractModule }
  return 'createWorker' in mod ? mod : (mod as { default: TesseractModule }).default
}

export class TesseractOcrEngine implements OcrEngine {
  readonly id: string
  /** What pages are read with: `opts.languages` without those a start left out (#1137). */
  languages: readonly string[]

  private readonly opts: TesseractOcrEngineOptions
  private readonly recognizeTimeoutMs: number
  private worker: TesseractWorker | null = null
  private starting: Promise<TesseractWorker> | null = null
  /** Serializes recognitions — a tesseract worker handles one job at a time. */
  private chain: Promise<unknown> = Promise.resolve()
  /** Recognitions enqueued and not yet settled (the probe releases the worker only at 0). */
  private queued = 0
  private stopped = false
  /** Execution state — see `OcrAvailability`. (#232) */
  private state: OcrAvailability
  /**
   * The raw `worker_threads.Worker` behind the live tesseract worker, captured via Node's
   * `process.on('worker')` hook at start. Membership means "ours and expected alive":
   * `terminateWorker()` clears the set before terminating, so our own teardown is not a death.
   */
  private readonly liveRaw = new Set<Worker>()
  /** Rejecters of the recognitions in flight on the live worker — a worker death rejects them. */
  private readonly inflight = new Set<(err: Error) => void>()
  private reprobeTimer: ReturnType<typeof setTimeout> | null = null
  /** The OSD worker (#538) — same lifecycle shape as `worker`/`starting`/`liveRaw`/`inflight`. */
  private osdWorker: TesseractWorker | null = null
  private osdStarting: Promise<TesseractWorker> | null = null
  private readonly osdRaw = new Set<Worker>()
  private readonly osdInflight = new Set<(err: Error) => void>()
  /** The OSD worker could not start, timed out or died on `osdFile`: detection stays off for that file. */
  private osdBroken = false
  /** The orientation file the last OSD worker was started on (see `osdOff`). */
  private osdFile: string | null = null
  /**
   * Worker starts run one at a time: the `process.on('worker')` capture window would otherwise see
   * both workers' threads, and a failed start reaps everything it captured.
   */
  private spawnTail: Promise<unknown> = Promise.resolve()

  constructor(opts: TesseractOcrEngineOptions) {
    this.opts = opts
    this.recognizeTimeoutMs = resolveOcrPageTimeoutMs()
    this.state = opts.probeRequired ? 'probing' : 'available'
    this.languages = [...opts.languages]
    // BE-9: derived from the installed package version, never a hardcoded literal.
    this.id = `tesseract.js-${resolveTesseractVersion()}`
  }

  private async ensureWorker(): Promise<TesseractWorker> {
    // BE-5: refuse to (re)spawn a worker once stopped. `recognize()` checks `stopped` at call
    // time, but a recognition QUEUED before stop() runs its `ensureWorker()` from the chain
    // AFTER the latch is set — without this guard that queued job would lazily respawn a worker
    // past the will-quit teardown. (suspend() does not set `stopped`, so it still respawns.)
    if (this.stopped) throw new Error('OCR engine is stopped')
    if (this.worker) return this.worker
    if (!this.starting) {
      this.starting = this.startWorker()
      this.starting.catch(() => {
        this.starting = null // a failed init must not poison later attempts
      })
    }
    return this.starting
  }

  /** Start the recognizer: a failed start latches `'unavailable'`, a healthy one `'available'`. */
  private async startWorker(): Promise<TesseractWorker> {
    let spawned: { worker: TesseractWorker; raws: Worker[] }
    try {
      await this.checkLanguages()
      spawned = await this.spawn([...this.languages], OEM_LSTM_ONLY, {})
    } catch (err) {
      // The rejection reaches the caller as a per-document error.
      this.state = 'unavailable'
      log.warn('OCR could not start', { error: err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300) })
      throw err
    }
    // A later death then rejects the in-flight page and re-arms (`onLiveWorkerFailure`) instead of
    // crashing the app.
    for (const raw of spawned.raws) {
      this.liveRaw.add(raw)
      raw.on('error', (err) => this.onLiveWorkerFailure(raw, toError(err, 'OCR worker error')))
      raw.on('exit', (code) =>
        this.onLiveWorkerFailure(raw, new Error(`OCR worker exited unexpectedly (code ${code})`))
      )
    }
    this.worker = spawned.worker
    this.state = 'available'
    return spawned.worker
  }

  /**
   * Settle what the recognizer starts with (#1137). tesseract.js starts as long as one language loads, so a damaged file of
   * the app's own beside a whole one would have its pages read with the other alone: that fails the start. A file added by
   * hand that holds no data is left out, and fails it only when nothing else is there.
   */
  private async checkLanguages(): Promise<void> {
    const { langDir, languages, ownLanguages = languages } = this.opts
    const { damaged, leftOut } = await languagesWithoutData(langDir, languages, ownLanguages)
    const usable = languages.filter((lang) => !leftOut.includes(lang))
    // Once, not at every start: the list shrinks at the first.
    if (usable.length < this.languages.length) {
      log.warn('OCR language files left out: they hold no language data', { langs: leftOut })
    }
    this.languages = usable
    if (damaged.length > 0) throw new Error(`no language data in the file for ${damaged.join(', ')}`)
    if (usable.length === 0) throw new Error('no language data in any language file')
  }

  /** Serialize worker starts (see `spawnTail`). */
  private spawn(
    langs: string[],
    oem: number,
    extra: Record<string, unknown>
  ): Promise<{ worker: TesseractWorker; raws: Worker[] }> {
    const run = this.spawnTail.then(() => this.spawnNow(langs, oem, extra))
    this.spawnTail = run.catch(() => undefined)
    return run
  }

  /**
   * One bounded worker start (#232). tesseract.js sets the browser-only `worker.onerror` on its
   * Node Worker (inert) and never settles `createWorker()` on a load failure, so a worker that
   * dies while loading used to surface as `uncaughtException` and kill the app. Four guards:
   *   (a) `process.on('worker')` captures the raw Worker as tesseract spawns it, so `'error'` /
   *       `'exit'` reject the start;
   *   (b) a start timeout, so a hung load rejects instead of blocking every later page;
   *   (c) tesseract's `errorHandler` option, so a `status: 'reject'` never throws from its
   *       message handler; while starting it fails the start, because createWorker() passes on a
   *       `load` reject alone and stays pending after a `loadLanguage` or `initialize` one: a
   *       language file that does not unpack used to wait out (b) (#1049);
   *   (d) its message handler runs guarded (`guardMessageListeners`): the throw that follows a
   *       failed `initialize` (a language file that is not language data) never ends the app, and any
   *       throw while starting fails the start (P2 exit).
   * Resolves with the worker and its OWN raw thread(s), start listeners detached — the caller
   * attaches the live-death handling. A failure reaps whatever was spawned and rejects.
   */
  private async spawnNow(
    langs: string[],
    oem: number,
    extra: Record<string, unknown>
  ): Promise<{ worker: TesseractWorker; raws: Worker[] }> {
    const tesseract = await (this.opts.loadTesseract ?? loadRealTesseract)()
    let workerPath: string | undefined
    try {
      // Our own `createRequire`, never the bare `require`: in the ESM main bundle that exists only through electron-vite's
      // CommonJS shim, and in 0.1.66 the shim landed inside a comment, so the resolve threw and the worker was started from
      // inside app.asar (P2 exit).
      workerPath = resolveWorkerScriptPath(createRequire(import.meta.url).resolve(TESSERACT_WORKER_ENTRY))
    } catch {
      workerPath = undefined // exotic layout without the package: use tesseract's default
    }

    const raws: Worker[] = []
    let rejectStart: (err: Error) => void = () => undefined
    const startFailed = new Promise<never>((_resolve, reject) => {
      rejectStart = reject
    })
    startFailed.catch(() => undefined) // like `created` below: it may reject before the race observes it
    const onRawError = (err: unknown): void =>
      rejectStart(toError(err, 'OCR worker failed while starting'))
    const onRawExit = (code: number): void =>
      rejectStart(new Error(`OCR worker exited while starting (code ${code})`))
    // (a) Attach inside the hook: Node emits 'worker' on the tick after construction, before the
    // thread can post anything back, so the listeners are in place ahead of any 'error'.
    // (d) tesseract attaches its own 'message' listener in the call that constructs the thread, so it
    // is there to be guarded by now, and before the first message is read.
    const onWorker = (raw: Worker): void => {
      raws.push(raw)
      raw.on('error', onRawError)
      raw.on('exit', onRawExit)
      guardMessageListeners(raw, (err) => rejectStart(err))
    }
    process.on('worker', onWorker)
    // A synchronous throw from the module becomes a rejection; a rejection settled before the
    // race below is observed must not surface as an unhandled rejection (the `.catch` branch).
    const created = (async () =>
      tesseract.createWorker(langs, oem, {
        // Every path explicit and LOCAL — never the CDN/cache defaults.
        langPath: this.opts.langDir,
        gzip: true,
        cacheMethod: 'none',
        // (c) Called for every `status: 'reject'`, in place of the `throw` tesseract would otherwise do.
        // Once the start has settled this changes nothing: a page's reject rejects that page's own job.
        errorHandler: (err: unknown): void => rejectStart(toError(err, 'OCR worker failed while starting')),
        ...extra,
        ...(workerPath ? { workerPath } : {})
      }))()
    created.catch(() => undefined)
    // The spawn happened synchronously inside createWorker; its 'worker' event lands one tick
    // later — wait one macrotask so the capture window closes with the set complete.
    await new Promise<void>((resolve) => setImmediate(resolve))
    process.off('worker', onWorker)

    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const worker = await Promise.race([
        created,
        startFailed,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(`OCR worker did not start within ${DEFAULT_OCR_WORKER_START_TIMEOUT_MS} ms`)
              ),
            DEFAULT_OCR_WORKER_START_TIMEOUT_MS
          )
          ;(timer as { unref?: () => void }).unref?.()
        })
      ])
      // Healthy: hand back OUR raw worker (tesseract exposes it as `.worker` on the resolved
      // object; a fake without the field is adopted as-is).
      const own = (worker as unknown as { worker?: unknown }).worker
      const mine: Worker[] = []
      for (const raw of raws) {
        raw.off('error', onRawError)
        raw.off('exit', onRawExit)
        if (own != null && raw !== own) continue
        mine.push(raw)
      }
      return { worker, raws: mine }
    } catch (err) {
      // Load error, tesseract reject, or timeout: reap whatever was spawned (a hung worker would
      // otherwise linger).
      for (const raw of raws) {
        raw.off('error', onRawError)
        raw.off('exit', onRawExit)
        raw.on('error', () => undefined)
        void raw.terminate().catch(() => undefined)
      }
      throw err
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  /**
   * A live worker died: fail the pages in flight, drop the worker, go back to `'probing'` and
   * schedule one re-probe (healthy → `'available'`, failed start → `'unavailable'`). Until it
   * settles the engine reports unavailable and the UI offers nothing.
   */
  private onLiveWorkerFailure(raw: Worker, err: Error): void {
    if (!this.liveRaw.has(raw)) return // our own terminate — expected
    this.liveRaw.delete(raw)
    this.state = 'probing'
    const dead = this.worker
    this.worker = null
    if (this.starting) this.starting = null
    if (dead) void dead.terminate().catch(() => undefined)
    for (const reject of this.inflight) reject(err)
    this.inflight.clear()
    if (!this.stopped && !this.reprobeTimer) {
      this.reprobeTimer = setTimeout(() => {
        this.reprobeTimer = null
        void this.probe()
      }, DEFAULT_OCR_REPROBE_DELAY_MS)
      ;(this.reprobeTimer as { unref?: () => void }).unref?.()
    }
  }

  async recognize(image: Buffer, opts: OcrRecognizeOptions = {}): Promise<OcrResult> {
    if (this.stopped) throw new Error('OCR engine is stopped')
    this.queued += 1
    const run = this.chain.then(async (): Promise<OcrResult> => {
      if (opts.signal?.aborted) {
        throw new DOMException('OCR recognition aborted', 'AbortError')
      }
      const worker = await this.ensureWorker()
      // #538: the turn (and the image's own EXIF orientation, in either byte order) rides on the
      // bytes as an orientation marker the core applies exactly.
      return this.recognizeWithTimeout(worker, orientImage(image, opts.turn ?? 0), opts.signal)
    })
    // The chain must survive a failed job (keep serializing, swallow for the chain only).
    this.chain = run.catch(() => undefined).finally(() => {
      this.queued -= 1
    })
    return run
  }

  /**
   * Tesseract OSD over the image (#538): the clockwise turn that makes its text upright, or null —
   * no orientation file on the drive, too little text to tell, or the OSD worker cannot run. Only
   * an abort rejects (AbortError), so a cancelled task still cancels. Serialized on the same chain
   * as recognitions and bounded by the same per-page timeout.
   */
  async detectOrientation(
    image: Buffer,
    opts: { signal?: AbortSignal } = {}
  ): Promise<OcrOrientation | null> {
    if (this.stopped) return null
    // The file is looked for at each call until the worker has started, so a file installed in-app
    // mid-session (#410 installer) is used without a restart.
    if (!this.osdWorker && this.osdOff()) return null
    this.queued += 1
    const run = this.chain.then(async (): Promise<OcrOrientation | null> => {
      if (opts.signal?.aborted) throw new DOMException('OCR recognition aborted', 'AbortError')
      let worker: TesseractWorker
      try {
        worker = await this.ensureOsdWorker()
      } catch {
        return null // `startOsdWorker` logged it and switched detection off
      }
      return this.detectWithTimeout(worker, orientImage(image, 0), opts.signal)
    })
    this.chain = run.catch(() => undefined).finally(() => {
      this.queued -= 1
    })
    return run
  }

  /** The orientation file on the drive now, told apart by its size and time; null when there is none. */
  private readOsdFile(): string | null {
    try {
      const stat = statSync(join(this.opts.langDir, `${OCR_ORIENTATION_LANG}.traineddata.gz`))
      return `${stat.size}:${stat.mtimeMs}`
    } catch {
      return null
    }
  }

  /** There is no orientation file, or it is the one detection was switched off on. A new one gets its own try (#1137). */
  private osdOff(): boolean {
    const file = this.readOsdFile()
    return file === null || (this.osdBroken && file === this.osdFile)
  }

  private ensureOsdWorker(): Promise<TesseractWorker> {
    if (this.stopped) return Promise.reject(new Error('OCR engine is stopped'))
    if (this.osdWorker) return Promise.resolve(this.osdWorker)
    if (!this.osdStarting) {
      // A detection queued before a failed start or a death must not start a worker again.
      if (this.osdOff()) return Promise.reject(new Error('OCR orientation detection is off'))
      this.osdStarting = this.startOsdWorker()
      this.osdStarting.catch(() => {
        this.osdStarting = null
      })
    }
    return this.osdStarting
  }

  private async startOsdWorker(): Promise<TesseractWorker> {
    // Read before the start: a file replaced while the worker starts on the old one is a new file.
    this.osdFile = this.readOsdFile()
    this.osdBroken = false
    let spawned: { worker: TesseractWorker; raws: Worker[] }
    try {
      spawned = await this.spawn([OCR_ORIENTATION_LANG], OEM_TESSERACT_ONLY, {
        legacyCore: true,
        legacyLang: true
      })
    } catch (err) {
      this.osdBroken = true
      log.warn('OCR orientation detection could not start — pages are read as they come', {
        error: err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300)
      })
      throw err
    }
    for (const raw of spawned.raws) {
      this.osdRaw.add(raw)
      raw.on('error', (err) => this.onOsdWorkerFailure(raw, toError(err, 'OCR orientation worker error')))
      raw.on('exit', (code) =>
        this.onOsdWorkerFailure(raw, new Error(`OCR orientation worker exited unexpectedly (code ${code})`))
      )
    }
    this.osdWorker = spawned.worker
    return spawned.worker
  }

  /** The OSD worker died: fail the detection in flight (it reads as null) and stop detecting. */
  private onOsdWorkerFailure(raw: Worker, err: Error): void {
    if (!this.osdRaw.has(raw)) return // our own terminate — expected
    this.osdRaw.delete(raw)
    this.osdBroken = true
    const dead = this.osdWorker
    this.osdWorker = null
    this.osdStarting = null
    if (dead) void dead.terminate().catch(() => undefined)
    for (const reject of this.osdInflight) reject(err)
    this.osdInflight.clear()
    log.warn('OCR orientation worker stopped — pages are read as they come', { error: err.message.slice(0, 300) })
  }

  /**
   * One OSD job, raced against the per-page timeout and the abort signal. A timeout, a worker
   * death or a job error reads as null (a timeout also terminates the OSD worker and switches
   * detection off — a page that wedges OSD would wedge it again); an abort rejects.
   */
  private async detectWithTimeout(
    worker: TesseractWorker,
    image: Buffer,
    signal?: AbortSignal
  ): Promise<OcrOrientation | null> {
    if (!worker.detect) return null
    let timer: ReturnType<typeof setTimeout> | undefined
    let onAbort: (() => void) | undefined
    let onWorkerDeath: ((err: Error) => void) | undefined
    let interrupted: 'timeout' | 'abort' | null = null
    try {
      const result = await new Promise<Awaited<ReturnType<NonNullable<TesseractWorker['detect']>>>>(
        (resolve, reject) => {
          timer = setTimeout(() => {
            interrupted = 'timeout'
            reject(new Error(`OCR orientation detection timed out after ${this.recognizeTimeoutMs} ms`))
          }, this.recognizeTimeoutMs)
          onAbort = (): void => {
            interrupted = 'abort'
            reject(new DOMException('OCR recognition aborted', 'AbortError'))
          }
          if (signal?.aborted) onAbort()
          else signal?.addEventListener('abort', onAbort, { once: true })
          onWorkerDeath = reject
          this.osdInflight.add(onWorkerDeath)
          worker.detect!(image).then(resolve, reject)
        }
      )
      const degrees = result.data.orientation_degrees
      if (degrees !== 0 && degrees !== 90 && degrees !== 180 && degrees !== 270) return null
      const confidence = result.data.orientation_confidence
      return {
        turn: degrees as OcrTurn,
        confidence: typeof confidence === 'number' && Number.isFinite(confidence) ? confidence : 0
      }
    } catch (err) {
      if (interrupted) await this.terminateOsdWorker()
      if (interrupted === 'abort') throw err
      if (interrupted === 'timeout') this.osdBroken = true
      return null
    } finally {
      if (timer) clearTimeout(timer)
      if (signal && onAbort) signal.removeEventListener('abort', onAbort)
      if (onWorkerDeath) this.osdInflight.delete(onWorkerDeath)
    }
  }

  /** `terminateWorker`'s twin for the OSD worker (same REL-1 handling of an in-flight start). */
  private async terminateOsdWorker(): Promise<void> {
    const starting = this.osdStarting
    if (starting) await starting.catch(() => undefined)
    const worker = this.osdWorker
    this.osdWorker = null
    this.osdRaw.clear()
    if (this.osdStarting === starting) this.osdStarting = null
    if (worker) await worker.terminate().catch(() => undefined)
  }

  /**
   * Race `worker.recognize` against the per-page timeout and the abort signal (REL-2). A
   * tesseract.js WASM job is not cooperatively cancellable, so on timeout OR abort the only
   * real recovery is to TERMINATE the worker (recreated lazily on the next page) and reject
   * — that frees the serialized chain so one wedged image can't block the rest of the scan.
   * A plain recognition error leaves the worker intact (its existing behaviour).
   */
  private async recognizeWithTimeout(
    worker: TesseractWorker,
    image: Buffer,
    signal?: AbortSignal
  ): Promise<OcrResult> {
    let timer: ReturnType<typeof setTimeout> | undefined
    let onAbort: (() => void) | undefined
    let onWorkerDeath: ((err: Error) => void) | undefined
    let interrupted: 'timeout' | 'abort' | null = null
    try {
      const result = await new Promise<{ data: { text: string; confidence: number } }>(
        (resolve, reject) => {
          timer = setTimeout(() => {
            interrupted = 'timeout'
            reject(new Error(`OCR recognition timed out after ${this.recognizeTimeoutMs} ms`))
          }, this.recognizeTimeoutMs)
          onAbort = (): void => {
            interrupted = 'abort'
            reject(new DOMException('OCR recognition aborted', 'AbortError'))
          }
          if (signal?.aborted) onAbort()
          else signal?.addEventListener('abort', onAbort, { once: true })
          // A worker death mid-page rejects this page now (tesseract's job promise would never
          // settle); `onLiveWorkerFailure` has already dropped the dead worker. (#232)
          onWorkerDeath = reject
          this.inflight.add(onWorkerDeath)
          // The WASM job keeps running after a timeout/abort win; terminate() (below)
          // discards it. Its late settle resolves into the void — harmless.
          worker.recognize(image).then(resolve, reject)
        }
      )
      const confidence =
        typeof result.data.confidence === 'number' && Number.isFinite(result.data.confidence)
          ? result.data.confidence
          : null
      return { text: result.data.text ?? '', confidence }
    } catch (err) {
      if (interrupted) await this.terminateWorker()
      throw err
    } finally {
      if (timer) clearTimeout(timer)
      if (signal && onAbort) signal.removeEventListener('abort', onAbort)
      if (onWorkerDeath) this.inflight.delete(onWorkerDeath)
    }
  }

  /**
   * Terminate the warm worker (best-effort) and clear it so it is recreated lazily.
   *
   * REL-1 (full-audit-2026-06-29 follow-up): an init may be IN FLIGHT when this runs out of band
   * — `stop()` (workspace lock / quit) calls this directly, NOT through `this.chain`, so it can
   * interleave with an `ensureWorker()` started inside a chained `recognize()`. The old code nulled
   * `this.starting` unconditionally; a still-PENDING init was then orphaned — it later resolved and
   * installed a worker that OUTLIVED this teardown (a leaked WASM worker), and a concurrent
   * `ensureWorker()` seeing a null latch could spawn a SECOND worker. Mirror the e5/reranker
   * teardown: AWAIT the in-flight init so the worker it produces is the one we terminate, and only
   * clear the latch if it is still that same promise (a fresh init started meanwhile is left to run).
   */
  private async terminateWorker(): Promise<void> {
    // Capture the init promise; if one is in flight, wait for it to settle so the worker it spawns
    // cannot survive this teardown (it assigns `this.worker` on success — we terminate that below).
    const starting = this.starting
    if (starting) {
      await starting.catch(() => undefined)
    }
    const worker = this.worker
    this.worker = null
    // The exit this teardown causes is expected: forget the raw workers first so
    // `onLiveWorkerFailure` ignores it.
    this.liveRaw.clear()
    // Only clear the latch if it is STILL the init we awaited — a concurrent ensureWorker() may have
    // replaced it with a newer attempt during the await, which must be allowed to proceed (not orphaned).
    if (this.starting === starting) this.starting = null
    if (worker) {
      try {
        await worker.terminate()
      } catch {
        // Best-effort: a timeout/abort/quit terminate that throws still leaves us
        // with a null worker, so the next recognition starts a fresh one.
      }
    }
  }

  async stop(): Promise<void> {
    this.stopped = true
    if (this.reprobeTimer) {
      clearTimeout(this.reprobeTimer)
      this.reprobeTimer = null
    }
    await this.terminateWorker()
    await this.terminateOsdWorker()
  }

  /**
   * BE-5 non-latching teardown for the workspace lock (REL-2 machinery, no latch): terminate the
   * warm worker so no decoded page bytes linger in a WASM worker while the vault re-encrypts, but
   * do NOT set `stopped` — the next recognition lazily respawns a fresh worker (unlike `stop()`,
   * which permanently latches for the will-quit path). Restores the sidecar parity on lock.
   */
  async suspend(): Promise<void> {
    await this.terminateWorker()
    await this.terminateOsdWorker()
  }

  /** Execution state (see `OcrAvailability`); a stopped engine is unavailable. */
  availability(): OcrAvailability {
    return this.stopped ? 'unavailable' : this.state
  }

  /**
   * Packaged-mode execution probe (#232): start the worker once under the bounded start (module
   * load + WASM core + language init — the chain a packaging gap breaks), then release it so no
   * warm worker is held; the first real recognition respawns lazily. No-op once proven. Never
   * throws.
   */
  async probe(): Promise<boolean> {
    if (this.stopped) return false
    if (this.state === 'available') return true
    try {
      await this.ensureWorker()
    } catch {
      return false // `startWorker` has latched 'unavailable'
    }
    // Narrow race, accepted: a recognize() enqueued between this check and the terminate fails
    // that one page (the worker respawns for the next). Only possible around startup/re-probe.
    if (this.queued === 0) await this.terminateWorker()
    return true
  }
}

export function createTesseractOcrEngine(opts: TesseractOcrEngineOptions): TesseractOcrEngine {
  return new TesseractOcrEngine(opts)
}
