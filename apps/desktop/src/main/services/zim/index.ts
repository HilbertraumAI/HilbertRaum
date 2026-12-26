import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawn as nodeSpawn } from 'node:child_process'
import type {
  KnowledgePack,
  KnowledgePackOutcome,
  KnowledgePacksChangedEvent
} from '../../../shared/types'
import type { Db } from '../db'
import { removeSync } from '../fs-remove'
import { log } from '../logging'
import { resolveZimDir } from '../drive'
import { combineSignals, type SpawnFn } from '../runtime/sidecar'
import type { ExternalRetrievalArm, ExternalRetrievalOutput } from '../rag'
import type { RerankScope } from '../rag/rerank-profile'
import { EXTERNAL_RETRIEVAL_DEADLINE_MS, collectPackCandidates } from './arm'
import type { QueryExpander } from './expand'
import { fetchArticleHtml, probeSearchable } from './client'
import { articleSections, zimArticleToSegmentsAsync } from './html'
import {
  classifyPackSelection,
  listPacks,
  reconcile,
  registerPack,
  removePack,
  resetStaleSearchability,
  retrievablePacks,
  servedCandidates,
  servedRegistryRows,
  setPackEnabled,
  unknownSearchablePacks,
  writeLibraryXml,
  writeSearchableVerdicts,
  type PackDeps
} from './packs'
import { computeServedSet, type ServingNameCollision } from './identity'
import { KiwixServeStartError, KiwixServer } from './serve'
import {
  KiwixManageError,
  kiwixManageAdd,
  kiwixServeBinaryName,
  kiwixToolsDir,
  resolveKiwixManagePath,
  resolveKiwixServePath
} from './tools'
import { zimErrorClass } from './error-class'
import type { PlaintextOpKind, PlaintextOpsRegistry } from '../ingestion/plaintext-ops'
import { cleanupZimTransients, type ZimCleanupReport } from './transients'

// ZimService — the knowledge-packs facade the IPC layer and the RAG ask path talk to.
// Owns: kiwix-tools resolution, the (lazy, single) kiwix-serve instance, the generated
// library builds, registration wrappers that invalidate the running server, the retrieval
// arm factory, and the article read for the citation viewer.
//
// GENERATIONS AND PUBLICATION (#301 P3a, findings H3/M2; plan §9.15). The service publishes
// ONE coherent configuration per pack revision:
//
//     Published = { revision, build, generation, port, library.<build>.xml }
//
// - `packRevision` is bumped SYNCHRONOUSLY by every pack-set mutation (register / discover /
//   remove / enable). "Desired revision" is the value an `ensureServer` call reads before its
//   first await; every recheck compares against it.
// - ONE monotonic allocator (`nextGeneration`) hands out generations to library BUILDS and to
//   kiwix-serve CHILDREN alike, so no generation ever repeats in the process: a build takes
//   g₁ and writes `library.<g₁>.xml`, its first child takes g₂, a bind-race retry g₃, a
//   natural-crash restart g₄ (same XML — the pack set did not change, so the build is current;
//   W-71: as long as the packs, resolved again, are the same files, else a new build).
//   P5's alive/generation request guard consumes this through `serverState()`.
// - ONE promise chain (`chain`) carries every library rebuild, teardown and start in FIFO
//   order, so there is exactly ONE writer of library files at any time and no two builds
//   share a path — the M2 lost-update bug ("two callers both run writeLibraryXml on the same
//   path; a parked rebuild clears the staleness flag set by a NEWER invalidation") cannot
//   occur: staleness is a revision comparison, not a boolean.
// - A start captures { revision, signal, admissionEpoch } before its first await and rechecks
//   after the manager work and immediately before publishing (the server rechecks its own
//   signal after verification, port allocation and the health probe). A stale build deletes
//   ITS OWN file and yields; the caller re-loops under the current revision.
//
// Concurrent asks SHARE one start (`starting`); a cancelled ask stops waiting without
// cancelling the start (another live waiter may still consume it). Only `invalidateLibrary()`,
// `suspend()` and `stop()` abort the shared start, and then every waiter rejects `AbortError`.
//
// OPERATIONS AND ADMISSION (#301 P3b, finding H4; plan §9.17 (a)). Every entry point — the
// ask's arm, an article read, a registration, the discovery pass, the user's remove/enable —
// runs as a REGISTERED operation: `beginOp(kind, parent?)` captures the workspace's unlock
// epoch and registers with `ctx.zimOps` (the second `createPlaintextOps` instance), and its
// `assert()` re-checks admission, the epoch and its own cancellation after EVERY await and
// immediately before EVERY database write and EVERY content return, with `release()` in a
// `finally`. Lock and quit abort that registry, so a picker, an article read or a discovery
// pass that straddles the boundary is refused instead of writing into the closing session (or
// into the NEXT one after a lock + unlock — the epoch catches that half). The service, not the
// handler, owns the operations because it is the one place that knows the transient paths to
// `track()`. Without a registry (tests, partial contexts) an operation is a local no-op whose
// signal is the caller's own.
//
// IDENTITY, RECONCILIATION AND ROUTES (#301 P3b, findings M5/L4/L7; plan §9.17 (d)/(e)1). A
// pack IS its archive UUID: every resolve reads the file's 80-byte header and compares it to
// the row, at library-build time as well as on a read. The published configuration therefore
// carries the identity-checked SERVING MAP as part of the same object —
//
//     Published = { revision, build, generation, port, library.<build>.xml, names, excluded }
//
// — where `names` is pack id → the name kiwix-serve answers to (libkiwix's own slug rule) and
// `excluded` names the packs left OUT of the library because an earlier UUID already owns their
// name. The arm and the viewer resolve their route from `names`, never from a filename stem.
// The citation locator stays `packId + articlePath` with NO route hint (plan §9.17 (d)8): the
// service resolves the route on read against the CURRENT map, so an old citation, a renamed
// file, a restart and a drive-letter change all work, and a renderer can never select another
// book. `listPacks` is a pure database read; the one filesystem pass is `reconcile()`, which is
// single-flight and runs at session start and on an explicit Refresh.
//
// THE REQUEST GUARD (#301 P5, finding M1; plan §9.19 (a)). Every request the ask arm and the
// article viewer send to kiwix-serve runs inside `withServer(db, op, request)`. It captures the
// published tuple — revision, generation, port, alive — BEFORE the request and reads it again
// AFTER the response, and a response observed across a change of that tuple is DISCARDED
// whatever it contained, including a successful body: the port may have been answered by a
// process that is not our child. The whole attempt is discarded, not merely the failed call
// inside it — the arm's search-and-fetch batch is one guard window, because candidates
// collected before an unnoticed death cannot be told apart from a squatter's. A discarded
// attempt is retried EXACTLY ONCE, and only while the same unlocked session still admits the
// operation and it was not cancelled; the retry re-enters from `ensureServer`, so eligibility is
// recomputed under the CURRENT revision and the callback is handed the NEW `ServedLibrary` (a
// caller must therefore derive its pack list inside the callback, never from a list captured
// before the first attempt). A second discard rejects with `StaleServerError` — an ORDINARY
// error, so a caller can turn it into an honest per-ask outcome, while every admission or
// cancellation refusal stays the #159 `AbortError`.
//
// What the guard is NOT: it detects an OBSERVED LIFECYCLE CHANGE of this app's own child; it
// does not authenticate the server, because kiwix-serve has no request authentication upstream
// (owner ruling D1(a), residual R-9). The windows it leaves — the initial bind race, a delayed
// `exit` notification, and a same-user process that can bind a port a live child already holds —
// are named in `docs/security-model.md` "kiwix-serve — the one unauthenticated sidecar".
//
// TRANSIENT FILES (#301 P3b, findings L3/M4, residual R-7; plan §9.17 (c)). Nothing about the
// user's pack collection persists outside the workspace database EXCEPT the transient library
// builds under `<workspacePath>/zim-transient/` — `library.<build>.xml` (served builds) and
// `meta-<n>/library.xml` (registration throwaways) — which are PLAINTEXT while present and are
// removed at lock, at quit and at every session start (`transients.ts`, contained and
// link-refusing). The file of a child whose death could not be confirmed is KEPT and reported
// by every cleanup until that child's own exit is observed; it is removed then, through a pass
// scoped to it, or by the next app start's sweep if the exit never comes (#713).

/** How many times one `ensureServer` call re-loops under a newly current revision before
 *  giving up: a pack set that keeps changing must not spin. */
const MAX_ENSURE_ATTEMPTS = 3

const abortError = (message: string): DOMException => new DOMException(message, 'AbortError')

/** Internal: the build this operation produced is no longer current. Not an abort — the
 *  caller re-loops under the current revision instead of failing the ask. */
class StaleBuildError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StaleBuildError'
  }
}

/** Why the request guard discarded an attempt (#301 P5, plan §9.19 (a)4). */
export type StaleServerReason = 'child-died' | 'generation-changed' | 'unpublished'

/**
 * Two consecutive attempts were both observed across a lifecycle change of the pack server
 * (#301 P5, finding M1). Deliberately an ORDINARY error, never an `AbortError`: the workspace
 * still admits the work, so the caller reports "the pack server restarted during this question"
 * rather than treating it as a cancellation. `retrieve()`'s arm catch swallows it and the
 * `packs:getArticle` handler's catch turns it into the viewer's honest "unavailable" null.
 */
export class StaleServerError extends Error {
  readonly reason: StaleServerReason
  constructor(reason: StaleServerReason, message: string) {
    super(message)
    this.name = 'StaleServerError'
    this.reason = reason
  }
}

/** Test seams for the whole service (plan §9.15 item 11). Absent in production. */
export interface ZimServiceDeps {
  /** Replaces the on-drive binary resolution. Null ⇒ "kiwix-tools is not installed". */
  resolveTools?: () => { serve: string; manage: string } | null
  /** Spawn seam for kiwix-serve. */
  spawn?: SpawnFn
  /** Spawn seam for kiwix-manage (defaults to `spawn`). */
  manageSpawn?: SpawnFn
  findPort?: () => Promise<number>
  probe?: (port: number) => Promise<boolean>
  healthTimeoutMs?: number
  healthIntervalMs?: number
  killGraceMs?: number
  forceKillWaitMs?: number
  /**
   * The kiwix-serve binary's identity for the searchability cache key (#301 P4, finding M7).
   * Production computes `"<size>:<mtimeMs>"` from the resolved binary; a test injects it to
   * pin the "the tools bundle changed ⇒ re-probe" leg without touching a real file.
   */
  toolsFingerprint?: () => string | null
  /**
   * The per-ask archive deadline (`EXTERNAL_RETRIEVAL_DEADLINE_MS`, plan §9.21 (c)5) — the ONLY
   * override seam for it, so a test can drive the timeout/deadline outcomes in milliseconds
   * instead of waiting twenty seconds. Production never sets it.
   */
  externalDeadlineMs?: number
}

/**
 * Workspace admission seam (plan §9.15 item 1). P3a implements the RECHECK points; P3b wires
 * the real `{ admitsWork: workspaceAdmitsWork, epoch: unlockEpoch }` pair. Absent ⇒ no-op.
 */
export interface ZimAdmission {
  admitsWork(): boolean
  epoch(): number
}

export interface ZimServiceOptions {
  rootPath: string
  isDev: boolean
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  deps?: ZimServiceDeps
  admission?: ZimAdmission
  /**
   * The knowledge-pack operation registry (`ctx.zimOps`, #301 P3b). Absent ⇒ every operation is
   * a local no-op object whose signal is the caller's own, so nothing is tracked and nothing is
   * cancelled by an `abortAll()` that does not exist.
   */
  ops?: PlaintextOpsRegistry
  /**
   * `<workspacePath>/zim-transient` — where `library.<build>.xml` and `meta-<n>/` live
   * (#301 P3b, L3/M4). Created lazily; cleaned by the contained, link-refusing sweep, which
   * takes the folder's parent as the workspace — so pass `zimTransientDir(workspacePath)`.
   */
  transientDir: string
  /**
   * Broadcast one pack-set change to every window (#301 P3b, plan §9.17 (e)3 — wired in
   * `main/index.ts` like `notifyRenderer`, over `EVENTS.knowledgePacksChanged`). ABSENT ⇒
   * `emitPacksChanged` is a no-op (every test and partial context that does not wire it). Emitted
   * only AFTER an `assert()`, so a reconcile finishing under an old epoch writes nothing and
   * announces nothing.
   */
  notify?: (notice: KnowledgePacksChangedEvent) => void
}

/** The payload of the pack-set update event (plan §9.17 (e)3) — an alias of the shared
 *  `KnowledgePacksChangedEvent` (shared/types.ts), which is what actually crosses the
 *  `packs:changed` IPC event; kept as its own name here because every producer in this file
 *  reads more clearly against a service-scoped type. */
export type ZimPacksChangedNotice = KnowledgePacksChangedEvent

/**
 * One registered knowledge-pack operation (plan §9.17 (a)3). `assert()` throws the #159
 * `AbortError` when the service was stopped, the operation was cancelled, the workspace stopped
 * admitting work, or the unlock epoch moved since `epoch` was captured.
 */
export interface ZimOp {
  /** Aborted by `zimOps.abortAll()` (lock/quit) or by the parent signal, when there is one. */
  readonly signal: AbortSignal
  /** The unlock epoch captured when the operation began; null when no admission seam exists. */
  readonly epoch: number | null
  assert(): void
  /** Record a transient path BEFORE writing it, so the lock/quit sweep can shred it. */
  track(path: string): void
  /** The operation is over. Idempotent; belongs in a `finally`. */
  release(): void
}

/** Why a transient cleanup pass ran — the four entry points of plan §9.17 (c)3. */
export type ZimCleanupReason = 'lock' | 'quit' | 'session-start' | 'startup'

/** The published configuration, or the revision-keyed "nothing to serve" state. */
type Published =
  | {
      kind: 'served'
      revision: number
      build: number
      generation: number
      port: number
      libraryXmlPath: string
      /** The identity-resolved packs THIS build holds (`{ id, path }`): a crash restart reuses the build only while
       *  the packs still resolve to exactly these (W-71, T2.14 fix round 1). */
      winners: ReadonlyArray<{ id: string; path: string }>
      /** pack id → the name kiwix-serve answers to for THIS build (plan §9.17 (d)6). */
      names: ReadonlyMap<string, string>
      /** Packs deliberately left out of the build: an earlier UUID owns their serving name. */
      excluded: ReadonlyArray<ServingNameCollision>
    }
  | { kind: 'empty'; revision: number }

/**
 * What a successful `ensureServer` publishes to its caller (plan §9.17 (d)7). The port alone
 * is not enough any more: a caller that knows the port but not the serving map would have to
 * guess a route, which is finding L4. P5's `withServer` guard captures this whole tuple around
 * a request and re-reads `serverState()` afterwards.
 */
export interface ServedLibrary {
  port: number
  revision: number
  generation: number
  names: ReadonlyMap<string, string>
  excluded: ReadonlyArray<ServingNameCollision>
}

/** What P5's `withServer` alive/generation guard captures around a request (plan §9.15 item 9). */
export interface ZimServerState {
  revision: number
  build: number
  generation: number
  port: number
  /** The published record is still the server's current child AND it has not reached a
   *  terminal state. False after a crash, before a restart. */
  alive: boolean
}

export interface PackArticle {
  title: string
  sections: Array<{ label: string | null; text: string }>
  /** True when the converter stopped short of the whole article (input cap, work budget or
   *  unterminated markup — html.ts `ZimArticle.truncated`), so the viewer must not present
   *  the text as the complete article. */
  partial: boolean
  /** The archive's own license line (html.ts `ZimArticle.notice`, #662), or null: shown after
   *  the article in the viewer and in a saved copy's closing "License" section, never a section. */
  notice: string | null
}

/** One `ensureServer` call's captured tuple, read BEFORE its first await. */
interface Captured {
  revision: number
  signal: AbortSignal | undefined
  admissionEpoch: number | null
}

interface StartEntry {
  revision: number
  promise: Promise<Published>
  abort: AbortController
}

export class ZimService {
  private readonly opts: ZimServiceOptions
  private readonly deps: ZimServiceDeps
  readonly zimDir: string

  /** Bumped synchronously by every pack-set mutation. Never reset (P5's guard needs that). */
  private packRevision = 0
  /** ONE allocator for library builds AND kiwix-serve children (plan §9.15 item 1). */
  private generationCounter = 0
  /** The FIFO chain every rebuild / teardown / start passes through: the single-writer rule. */
  private chain: Promise<unknown> = Promise.resolve()

  private server: KiwixServer | null = null
  private transientDirCreated = false
  private published: Published | null = null
  private starting: StartEntry | null = null
  /** Revision-keyed start-failure latch: "a start failure latches until the pack set changes". */
  private startFailure: { revision: number; error: Error } | null = null
  /** Permanent quit latch (only `stop()` arms it; `suspend()` deliberately does not). */
  private stopped = false
  /** Transient paths no cleanup may remove, each with the number of kiwix children holding it
   *  whose stop could not be confirmed (plan §9.17 (c)2): the library file of a serve child, the
   *  meta dir or build file of a manager child. A path leaves when the last of those children is
   *  seen to exit (#713); the counts' sum is the cleanup report's `unconfirmedChildren`. */
  private readonly kept = new Map<string, number>()
  /** The reconciliation pass currently running, or null — the single-flight latch (§9.17 (d)4). */
  private reconcileInFlight: Promise<void> | null = null
  /** A Refresh arrived while a pass was running: run exactly ONE more, however many arrived. */
  private runAgain = false
  /** The post-registration searchability probe currently running, or null (#340, D-Z15) —
   *  the same single-flight shape as the reconcile. */
  private probeInFlight: Promise<void> | null = null
  /** A probe was requested while one ran: run exactly ONE more afterwards. */
  private probeAgain = false
  /** The collision losers of the served set (#340, D-Z16) — `packs:status.excluded`. Null until
   *  this session computed one (a reconciliation, a mutation or a library build); reset on
   *  suspend, so a locked workspace's list never outlives it. In memory only: `packs:status` is
   *  the lock-exempt channel and must not read the database. */
  private lastExcluded: ServingNameCollision[] | null = null

  constructor(opts: ZimServiceOptions) {
    this.opts = opts
    this.deps = opts.deps ?? {}
    this.zimDir = resolveZimDir(opts.rootPath)
  }

  // ---- operations (H4) ----------------------------------------------------------

  /**
   * Begin one registered operation (plan §9.17 (a)3). `parent` (an ask's own signal) also
   * cancels it. Without an operation registry the returned object is a local no-op whose
   * signal is the parent's — so a cancelled ask still cancels its arm, and every context that
   * never wired `zimOps` behaves exactly as it did before.
   */
  private beginOp(kind: PlaintextOpKind, parent?: AbortSignal): ZimOp {
    const epoch = this.opts.admission?.epoch() ?? null
    const registry = this.opts.ops
    if (!registry) {
      const signal = parent ?? new AbortController().signal
      return {
        signal,
        epoch,
        assert: () => this.assertLive(epoch, signal),
        track: () => undefined,
        release: () => undefined
      }
    }
    const op = registry.register(kind, parent)
    return {
      signal: op.signal,
      epoch,
      assert: () => this.assertLive(epoch, op.signal),
      track: (path) => op.track(path),
      release: () => op.release()
    }
  }

  /**
   * Register the operation that owns a native-picker wait (plan §9.17 (a)4). The handler opens
   * the OS dialog under it and `assert()`s the result: a picker resolving after a lock — or
   * after a lock + unlock, under a new epoch — is refused even though the dialog itself cannot
   * be cancelled. The op is the SERVICE'S, so `zimOps.abortAll()` reaches it.
   */
  beginRegistration(): ZimOp {
    return this.beginOp('zim-register')
  }

  /**
   * Run `body` and normalise a cancellation to the #159 `AbortError` convention. A
   * kiwix-manage child killed by the lock rejects with its own `KiwixManageError`; callers of
   * the service (the ask path, the session seam, the handlers) must not have to know every
   * inner error class to tell "the workspace stopped admitting this" from a real failure.
   */
  private async underOp<T>(op: ZimOp, body: () => Promise<T>): Promise<T> {
    try {
      return await body()
    } catch (err) {
      op.assert() // throws the AbortError when the operation is the reason
      throw err
    }
  }

  // ---- tools --------------------------------------------------------------------

  /** True when the kiwix-tools binaries are present (feature availability for the UI). */
  toolsInstalled(): boolean {
    return this.resolveToolPaths() !== null
  }

  /** `"<size>:<mtimeMs>"` of the kiwix-serve binary, or null when it cannot be stat'ed
   *  (tools missing, or an injected seam that says so). Identity, not integrity — the
   *  pre-spawn verifier owns integrity; this only has to MOVE when the bundle moves. */
  private toolsFingerprint(): string | null {
    const injected = this.deps.toolsFingerprint
    if (injected) return injected()
    const tools = this.resolveToolPaths()
    if (!tools) return null
    try {
      const stat = statSync(tools.serve)
      return `${stat.size}:${stat.mtimeMs}`
    } catch {
      return null
    }
  }

  private resolveToolPaths(): { serve: string; manage: string } | null {
    if (this.deps.resolveTools) return this.deps.resolveTools()
    const serve = resolveKiwixServePath(this.opts.rootPath, this.opts.platform, this.opts.env, {
      isDev: this.opts.isDev
    })
    const manage = resolveKiwixManagePath(serve, this.opts.platform)
    return serve && manage ? { serve, manage } : null
  }

  /**
   * The pack-registry dependencies for one operation. `signal` (when given) reaches every
   * `kiwix-manage` child, so a lock/quit teardown cancels the manager work instead of waiting
   * it out; `writeLibraryXml` rethrows on an abort or an `uncertain` manager child, because a
   * shared library.xml with an unconfirmed writer is not a publishable build (plan §9.15 item 8).
   */
  private packDeps(signal?: AbortSignal, op?: ZimOp): PackDeps {
    const tools = this.resolveToolPaths()
    const spawnFn: SpawnFn =
      this.deps.manageSpawn ?? this.deps.spawn ?? ((cmd, args, o) => nodeSpawn(cmd, args, o))
    return {
      zimDir: this.zimDir,
      // #429: the same injected platform the manager argv normalization uses, so a registration
      // stores a native `recorded_path` and the serving name derived from it stays routable.
      platform: this.opts.platform,
      // The registration throwaway lives in the owned transient dir, under a name taken from
      // the ONE generation allocator, and is tracked on the operation BEFORE it is written
      // (plan §9.17 (c)1) so the lock/quit sweep can shred it if the operation cannot cancel.
      metaDir: () => {
        const dir = join(this.ensureLibraryDir(), `meta-${this.nextGeneration()}`)
        op?.track(join(dir, 'library.xml'))
        return dir
      },
      onUncertain: (path, settled) => this.keepUntilExit(path, settled),
      assert: op ? () => op.assert() : undefined,
      // The TOOL half of the searchability cache key (#301 P4, finding M7): a swapped
      // kiwix-tools bundle invalidates every verdict, because "this archive has no full-text
      // index" is a statement about a binary as much as about a file.
      toolsFingerprint: () => this.toolsFingerprint(),
      manageAdd: async (libraryXmlPath, zimPath) => {
        if (!tools) throw new Error('kiwix-tools is not installed')
        await kiwixManageAdd(tools.manage, libraryXmlPath, zimPath, spawnFn, {
          signal,
          killGraceMs: this.deps.killGraceMs,
          forceKillWaitMs: this.deps.forceKillWaitMs,
          // #301 P5, finding L9: injected, not read from `process.platform`, so the native
          // separator normalization is pinned in tests independently of the host.
          platform: this.opts.platform
        })
      }
    }
  }

  // ---- registration (all mutations invalidate the running server's library) ------

  /** The registered packs, DATABASE-ONLY (finding L7): no disk probe, no availability UPDATE,
   *  no manager spawn. `reconcile()` is what writes the availability this reads. */
  listPacks(db: Db): KnowledgePack[] {
    return listPacks(db)
  }

  /**
   * Register (or re-register) one archive. `op` is the caller's registration operation — the
   * SAME one the native picker was awaited under (`beginRegistration`), so every file of one
   * "Add packs" runs under one cancellable ticket; absent, this call opens its own.
   */
  async registerPack(db: Db, zimPath: string, op?: ZimOp): Promise<KnowledgePack> {
    const own = op ?? this.beginOp('zim-register')
    try {
      own.assert()
      // `packDeps.assert` re-checks again inside, right before the UPSERT (after the manager).
      const pack = await this.underOp(own, () =>
        registerPack(db, this.packDeps(own.signal, own), zimPath)
      )
      own.assert()
      this.invalidateLibrary()
      this.refreshExcludedFromRegistry(db)
      // Mutation producer (plan §9.17 (e)3): AFTER the assert, so a registration that finished
      // under an old epoch (the op above would have thrown) never announces itself.
      this.emitPacksChanged(own, 'mutation', this.refreshing())
      return pack
    } finally {
      if (!op) own.release()
    }
  }

  /**
   * Reconcile the registry against the drive — the ONE filesystem pass (plan §9.17 (d)4–5,
   * findings M5/L7). Runs at every session start and on an explicit Refresh.
   *
   * SINGLE-FLIGHT: a second call while one is running does NOT start a second pass; it sets
   * `runAgain`, and exactly ONE more pass follows the current one however many Refreshes
   * arrive meanwhile. Two concurrent passes would fight over the same rows and spawn the same
   * managers twice.
   *
   * `invalidateLibrary()` fires ONLY when the effective served set actually moved, so a no-op
   * Refresh does not churn the publication revision and kill a healthy sidecar.
   */
  async reconcile(db: Db): Promise<void> {
    if (this.reconcileInFlight) {
      this.runAgain = true
      return this.reconcileInFlight
    }
    const run = this.reconcileOnce(db).finally(() => {
      this.reconcileInFlight = null
    })
    this.reconcileInFlight = run
    await run
    // Exactly ONE coalesced rerun, whatever number of Refreshes landed during the pass.
    if (this.runAgain) {
      this.runAgain = false
      await this.reconcile(db)
    }
  }

  /** True while a reconciliation pass is running (step 3's `packs:status.refreshing`). */
  refreshing(): boolean {
    return this.reconcileInFlight !== null
  }

  /** The served set's collision losers as last computed this session, or null before any
   *  reconciliation / mutation / build computed one (#340, D-Z16) — `packs:status.excluded`. */
  excluded(): ReadonlyArray<ServingNameCollision> | null {
    return this.lastExcluded
  }

  /**
   * Recompute the collision surface from the REGISTRY (no disk probe, D-Z16): the reconcile
   * writes the resolved winner into `recorded_path`, and the serving name depends only on the
   * leaf, so this matches the build's own computation up to files that vanished since the last
   * pass. Called under the producing operation, before its `packs:changed` notice, so the panel's
   * refetch already sees it. Best-effort: a read failure keeps the previous list.
   */
  private refreshExcludedFromRegistry(db: Db): void {
    try {
      this.lastExcluded = computeServedSet(servedRegistryRows(db), this.opts.platform ?? process.platform).excluded
    } catch {
      /* the next reconciliation or build recomputes it */
    }
  }

  private async reconcileOnce(db: Db): Promise<void> {
    const op = this.beginOp('zim-reconcile')
    try {
      op.assert()
      if (!this.toolsInstalled()) return
      this.emitPacksChanged(op, 'reconcile-start', true)
      const report = await this.underOp(op, () =>
        reconcile(db, this.packDeps(op.signal, op), { assert: () => op.assert() })
      )
      op.assert()
      if (report.changed) this.invalidateLibrary()
      this.refreshExcludedFromRegistry(db)
      // The capability probe runs at the END of the pass (#301 P4, finding M7; plan §9.21
      // (d)5) — after the reconcile has settled availability and the served set, and BEFORE
      // `reconcile-end`, so the panel refetches ONCE and already sees the verdicts.
      await this.probeUnknownSearchability(db, op)
      // AFTER the assert: a pass that finished under an old epoch wrote nothing above and must
      // announce nothing either. `refreshing` is still true when a Refresh queued a rerun.
      this.emitPacksChanged(op, 'reconcile-end', this.runAgain)
    } finally {
      op.release()
    }
  }

  /**
   * Confirm the full-text capability of every enabled ∧ available pack whose `searchable` is
   * still unknown (#301 P4, finding M7; plan §2.5 and §9.21 (d)5). Runs at the end of a
   * reconciliation, under the SAME `zim-reconcile` operation, because `reconcile()` is the one
   * write path for capability state.
   *
   * Cost, deliberately accepted: a session whose registered packs are all already confirmed
   * costs NOTHING (the list is empty and the sidecar is never woken); a session with one
   * unknown pack costs one background sidecar start (~0.8 s) at its reconcile.
   *
   * Nothing is written unless the request guard ACCEPTED the batch and the operation asserts
   * again afterwards: a `StaleServerError` (both attempts observed across a lifecycle change)
   * leaves every verdict unknown — a response that may not even have come from our child must
   * never become a persisted "this archive cannot be searched" — and an `AbortError` (lock,
   * quit, a new epoch) propagates without a write. `null` (unknown) verdicts are skipped, so a
   * 404, a timeout or a malformed body simply means "ask again next time".
   */
  private async probeUnknownSearchability(db: Db, op: ZimOp): Promise<number> {
    const pending = unknownSearchablePacks(db)
    if (pending.length === 0) return 0
    let verdicts: Array<{ id: string; verdict: 'yes' | 'no'; searchableKey: string | null }> | null
    try {
      verdicts = await this.withServer(db, op, async (library) => {
        const found: Array<{ id: string; verdict: 'yes' | 'no'; searchableKey: string | null }> = []
        // Sequential on purpose: this is background work at session start, and one book at a
        // time keeps it off the critical path of anything the user is waiting for.
        for (const pack of pending) {
          const name = library.names.get(pack.id)
          // An excluded collision loser or a pack that stopped resolving is not served under
          // any name — it stays unknown rather than being probed under someone else's.
          if (name === undefined) continue
          const verdict = await probeSearchable(library.port, name, op.signal)
          if (verdict !== null) found.push({ id: pack.id, verdict, searchableKey: pack.searchableKey })
        }
        return found
      })
    } catch (err) {
      if (err instanceof StaleServerError) {
        // Reason class only, never a port or a path. Unknown stays unknown; the next Refresh
        // or session start probes again.
        log.warn('Knowledge-pack searchability probe discarded — the pack server changed', {
          reason: err.reason
        })
        return 0
      }
      throw err // an AbortError (lock / quit / cancelled reconcile) propagates, unwritten
    }
    if (verdicts === null || verdicts.length === 0) return 0
    // The LAST recheck before the only capability write there is.
    op.assert()
    return writeSearchableVerdicts(db, verdicts)
  }

  /**
   * Probe the searchability of whatever is still unknown, in the background — the second
   * trigger of the capability probe (#340, rag-design D-Z15). The reconcile-end probe above
   * covers session start and Refresh; without this, a pack the user just ADDED (or ENABLED
   * after registering it disabled) stayed unknown — tickable, no badge — until the next Refresh,
   * and an ask in between reported an index-less pack as "search failed" instead of "no full-text
   * index". The IPC layer calls this once per completed `packs:add` batch (never per file: a
   * probe started between two files of one batch would be discarded as stale by the second
   * file's revision bump) and on `packs:setEnabled(…, true)`.
   *
   * Never on the caller's critical path (D3: the timer runs after the add/enable has resolved);
   * `getDb` is read when the pass runs, not when it is scheduled, so a workspace that locked
   * meanwhile is refused by the operation's admission check before any handle is touched.
   * Single-flight with one coalesced rerun, like `reconcile()`; while a reconciliation is in
   * flight nothing runs here — that pass's own end-probe sees the new row. The pass runs the
   * reconcile's key pass FIRST so the verdict is stored under the SAME cache key the reconcile
   * would compute, then the same guarded probe and the same conditional write, and announces
   * `'mutation'` when a verdict landed so the panel and the picker refetch without a Refresh.
   * Fully best-effort: an `AbortError` (lock / quit / a new session) writes nothing and is not
   * even logged; anything else is a warn line with the error class only.
   */
  scheduleSearchabilityProbe(getDb: () => Db): void {
    const timer = setTimeout(() => {
      void this.runScheduledProbe(getDb)
    }, 0)
    timer.unref?.()
  }

  private async runScheduledProbe(getDb: () => Db): Promise<void> {
    if (this.probeInFlight) {
      this.probeAgain = true
      return this.probeInFlight
    }
    const run = this.probeOnce(getDb).finally(() => {
      this.probeInFlight = null
    })
    this.probeInFlight = run
    await run
    if (this.probeAgain) {
      this.probeAgain = false
      await this.runScheduledProbe(getDb)
    }
  }

  private async probeOnce(getDb: () => Db): Promise<void> {
    if (this.reconcileInFlight) return // its end-probe covers whatever is unknown
    const op = this.beginOp('zim-reconcile')
    try {
      op.assert()
      if (!this.toolsInstalled()) return
      const db = getDb()
      resetStaleSearchability(db, this.packDeps(op.signal, op), () => op.assert())
      const written = await this.probeUnknownSearchability(db, op)
      if (written > 0) this.emitPacksChanged(op, 'mutation', this.refreshing())
    } catch (err) {
      if (isAbortError(err)) return
      log.warn('Knowledge-pack searchability probe failed (non-fatal)', {
        error: zimErrorClass(err)
      })
    } finally {
      op.release()
    }
  }

  /**
   * The pack-update broadcast hook (plan §9.17 (e)3). A NO-OP without `opts.notify`, which is
   * every context until step 3 of P3b wires `packs:changed` through `main/index.ts`. Kept here
   * rather than at the call sites so there is one place that decides what a notice carries.
   */
  private emitPacksChanged(
    op: ZimOp,
    reason: ZimPacksChangedNotice['reason'],
    refreshing: boolean
  ): void {
    // `op.epoch` is `null` only when no admission seam is wired (tests, a partial context) —
    // the shared event type is a plain `number` (0 in that case), never a real session's epoch.
    this.opts.notify?.({
      epoch: op.epoch ?? 0,
      revision: this.packRevision,
      refreshing,
      reason
    })
  }

  removePack(db: Db, id: string): boolean {
    // Synchronous, but still a registered operation: the recheck immediately before the write
    // is what a lock that armed its latch between the handler's guard and this line needs.
    const op = this.beginOp('zim-register')
    try {
      op.assert()
      const removed = removePack(db, id)
      if (removed) {
        this.invalidateLibrary()
        this.refreshExcludedFromRegistry(db)
        // Mutation producer (plan §9.17 (e)3) — only on a REAL change, like reconcile's own
        // `report.changed` gate; a no-op remove (unknown id) announces nothing.
        this.emitPacksChanged(op, 'mutation', this.refreshing())
      }
      return removed
    } finally {
      op.release()
    }
  }

  setPackEnabled(db: Db, id: string, enabled: boolean): boolean {
    const op = this.beginOp('zim-register')
    try {
      op.assert()
      const changed = setPackEnabled(db, id, enabled)
      if (changed) {
        this.invalidateLibrary()
        this.refreshExcludedFromRegistry(db)
        this.emitPacksChanged(op, 'mutation', this.refreshing())
      }
      return changed
    } finally {
      op.release()
    }
  }

  /**
   * The pack set changed (plan §9.15 item 4). SYNCHRONOUS by contract, so the very next
   * `ensureServer` already reads the new revision:
   *   1. bump the revision (every in-flight capture is now stale),
   *   2. clear a failure latch that belonged to the old revision (the change may be the fix),
   *   3. abort the shared in-flight start,
   *   4. drop the publication and enqueue a TRACKED teardown of the old child on the chain —
   *      the old build's XML is deleted inside that step, only after the child is terminal,
   *      and never the XML of a build this call did not own.
   */
  private invalidateLibrary(): void {
    this.packRevision++
    this.startFailure = null
    const inFlight = this.starting
    this.starting = null
    inFlight?.abort.abort()
    const stale = this.published
    this.published = null
    void this.enqueue(() => this.teardownPublished(stale)).catch(() => {
      /* the teardown is bounded and self-reporting; a rejection must not become unhandled */
    })
  }

  // ---- sidecar ------------------------------------------------------------------

  /** The current pack revision (a pack-set change bumps it; never reset). */
  revision(): number {
    return this.packRevision
  }

  /** The next generation for a library build or a kiwix-serve child. Monotonic per process. */
  private nextGeneration(): number {
    return ++this.generationCounter
  }

  /**
   * The coherent published tuple for P5's request guard, or null when nothing is published
   * (never started, an empty revision, suspended, stopped).
   */
  serverState(): ZimServerState | null {
    const pub = this.published
    if (!pub || pub.kind !== 'served') return null
    const server = this.server
    const alive = server !== null && server.alive() && server.generation() === pub.generation
    return {
      revision: pub.revision,
      build: pub.build,
      generation: pub.generation,
      port: pub.port,
      alive
    }
  }

  /**
   * Ensure a sidecar serving the CURRENT enabled+available packs; resolves its port, or null
   * when there is nothing to serve or no binaries. Concurrent calls share one start; a waiter
   * whose own `signal` fires rejects at once WITHOUT cancelling the shared start; a waiter
   * whose revision moved while it waited re-loops under the new revision (at most
   * `MAX_ENSURE_ATTEMPTS` rounds). Rejects with an `AbortError` when this operation itself is
   * cancelled, the workspace stopped admitting it, or the service was stopped.
   */
  async ensureServer(db: Db, signal?: AbortSignal, op?: ZimOp): Promise<ServedLibrary | null> {
    for (let attempt = 0; attempt < MAX_ENSURE_ATTEMPTS; attempt++) {
      const captured = this.capture(signal)
      this.assertAdmitted(captured)
      if (!this.resolveToolPaths()) return null

      // Fast path: a coherent publication under the desired revision with a live child.
      const pub = this.published
      if (pub && pub.revision === captured.revision) {
        if (pub.kind === 'empty') return null
        const server = this.server
        if (server && server.alive() && server.generation() === pub.generation) {
          this.assertAdmitted(captured)
          return servedLibraryOf(pub)
        }
        // Published but the child is gone (a natural crash): fall through and restart it
        // over the SAME build — a new generation, the same revision — while its packs still
        // resolve to the same files (W-71, T2.14 fix round 1: else over a new build).
      }
      if (this.startFailure) {
        if (this.startFailure.revision !== this.packRevision) this.startFailure = null
        else if (this.startFailure.revision === captured.revision) throw this.startFailure.error
      }

      const shared =
        this.starting && this.starting.revision === captured.revision
          ? this.starting
          : this.beginStart(db, captured.revision, op)

      let result: Published
      try {
        result = await raceSignal(shared.promise, captured.signal)
      } catch (err) {
        // My own cancellation / the quit latch / an admission change always wins.
        this.assertAdmitted(captured)
        // The pack set moved while I waited (an invalidate aborted the shared start, or the
        // op yielded a stale build): re-loop under the now-current revision.
        if (this.packRevision !== captured.revision) continue
        throw err
      }
      // Every waiter rechecks before CONSUMING a published result (plan §9.15 item 5).
      this.assertAdmitted(captured)
      if (result.revision !== this.packRevision) continue
      return result.kind === 'empty' ? null : servedLibraryOf(result)
    }
    throw new Error('The knowledge-pack set kept changing while the library server was starting')
  }

  /**
   * Run ONE kiwix-serve request batch under the alive/generation guard (#301 P5, finding M1;
   * plan §9.19 (a)). Resolves the callback's value, or null when there is nothing to serve —
   * the callers' existing "no packs / no tools" null.
   *
   * One attempt is:
   *
   *   assert → ensureServer → capture `serverState()` → request(library) → assert →
   *   one macrotask yield → re-read `serverState()` → accept or discard
   *
   * The BEFORE tuple must already be alive and describe the very library that was handed out
   * (a child that died between publication and this read is a lifecycle change *before* the
   * request), otherwise the attempt is spent without issuing anything. The AFTER tuple must be
   * alive and carry the same generation, revision and port; anything else discards the attempt
   * whatever it produced. An ordinary failure of the request itself — an HTTP 500, a parse
   * error — under a live, unchanged generation is NOT a lifecycle change: it is rethrown
   * unchanged so the arm's per-pack catch and the viewer's null keep their meaning.
   *
   * The single macrotask yield is a best-effort NARROWING, not a proof: it lets an `exit`
   * event already queued for the child be delivered before the second read. A death whose
   * notification has not been queued yet still passes, which is one of the residual R-9
   * windows recorded in `docs/security-model.md`.
   */
  async withServer<T>(
    db: Db,
    op: ZimOp,
    request: (library: ServedLibrary) => Promise<T>
  ): Promise<T | null> {
    // Exactly two: the attempt, and the ONE admitted retry of plan §9.19 (a)4.
    for (let attempt = 0; attempt < 2; attempt++) {
      op.assert()
      const library = await this.ensureServer(db, op.signal, op)
      op.assert()
      if (library === null) return null

      const before = this.serverState()
      if (!isLiveTuple(before, library)) {
        // The child was already gone when the request was about to go out. The attempt is
        // SPENT — nothing was asked, but the retry budget is the same one, because a caller
        // that could loop here would be a spin loop against a server that keeps dying.
        if (attempt === 0 && this.retryAdmitted(op)) continue
        throw staleServerError(staleReasonAgainst(before, library))
      }

      let value: T
      let failure: unknown
      let rejected = false
      try {
        value = await request(library)
      } catch (err) {
        rejected = true
        failure = err
        value = undefined as unknown as T
      }
      // Cancellation and the closing session always win over the response, however it ended.
      op.assert()
      // One macrotask, so an `exit` already queued for our child is observed before we decide.
      await yieldMacrotask()
      const after = this.serverState()
      if (isSameTuple(after, before)) {
        if (rejected) throw failure
        return value
      }
      // A lifecycle change across the response: the whole attempt goes, successful body
      // included — on this port that body may not have come from our child at all.
      if (attempt === 0 && this.retryAdmitted(op)) continue
      throw staleServerError(staleReasonAgainst(after, before))
    }
    /* c8 ignore next 2 -- the loop either returns, continues once, or throws above. */
    throw staleServerError('generation-changed')
  }

  /** May the discarded attempt be retried? Only while the SAME admitted session still wants
   *  it; a lock, a lock + unlock (new epoch), a cancelled ask or a stopped service make
   *  `assert()` throw the `AbortError`, which propagates INSTEAD of the retry. */
  private retryAdmitted(op: ZimOp): boolean {
    op.assert()
    return true
  }

  private capture(signal: AbortSignal | undefined): Captured {
    return {
      revision: this.packRevision,
      signal,
      admissionEpoch: this.opts.admission?.epoch() ?? null
    }
  }

  /** Cancellation / quit / admission recheck. A failed recheck REJECTS (never latches,
   *  never logs and continues) with the #159 `AbortError` convention. */
  private assertAdmitted(cap: Captured): void {
    this.assertLive(cap.admissionEpoch, cap.signal)
  }

  /** The one recheck body shared by `ensureServer`'s captured tuple and every `ZimOp`. */
  private assertLive(epoch: number | null, signal: AbortSignal | undefined): void {
    if (this.stopped) throw abortError('The knowledge-pack service has been stopped')
    if (signal?.aborted) throw abortError('The knowledge-pack operation was cancelled')
    const admission = this.opts.admission
    if (admission && (!admission.admitsWork() || admission.epoch() !== epoch)) {
      throw abortError('The workspace no longer admits this knowledge-pack operation')
    }
  }

  /** The full recheck an OPERATION performs at its recheck points: admission plus revision. */
  private assertCurrent(cap: Captured): void {
    this.assertAdmitted(cap)
    if (cap.revision !== this.packRevision) {
      throw new StaleBuildError(
        `The knowledge-pack set changed (revision ${cap.revision} → ${this.packRevision})`
      )
    }
  }

  /** Own the shared start for one revision. The start belongs to the SERVICE, not to any
   *  waiter, so an unconsumed successful start simply becomes the server for the next ask. */
  private beginStart(db: Db, revision: number, op?: ZimOp): StartEntry {
    const abort = new AbortController()
    const captured: Captured = {
      revision,
      signal: abort.signal,
      admissionEpoch: this.opts.admission?.epoch() ?? null
    }
    const promise = this.enqueue(() => this.startOp(db, captured, abort.signal, op)).catch(
      (err: unknown) => {
        // An aborted or superseded start NEVER latches (plan §9.15 item 7). The signal check
        // is the belt to the AbortError's braces: a start cancelled by invalidate / suspend /
        // stop can surface a child's own error class (a killed kiwix-manage rejects
        // `KiwixManageError`), and latching THAT would make the next ask after the unlock
        // rethrow it under the unchanged revision (#301 P3b).
        // #1012 code review round 5: nor does a kiwix-tools file that could not be read JUST NOW (an
        // antivirus hold): the next ask reads it again. A MISSING file still latches (no in-app repair; a
        // pack change clears it).
        if (!isAbortError(err) && !(err instanceof StaleBuildError) && !abort.signal.aborted && !isPassingFileHold(err)) {
          this.startFailure = {
            revision,
            error: err instanceof Error ? err : new Error(String(err))
          }
        }
        throw err
      }
    )
    const entry: StartEntry = { revision, promise, abort }
    this.starting = entry
    // Every waiter may have left before this settles; keep the rejection handled.
    promise.catch(() => undefined)
    void promise
      .then(
        () => undefined,
        () => undefined
      )
      .then(() => {
        if (this.starting === entry) this.starting = null
      })
    return entry
  }

  /**
   * One start, on the chain: build (or reuse) an immutable library file, spawn a child for it
   * and publish the still-current tuple. Recheck points per plan §9.15 item 1.
   */
  private async startOp(
    db: Db,
    cap: Captured,
    signal: AbortSignal,
    op?: ZimOp
  ): Promise<Published> {
    this.assertCurrent(cap)
    const tools = this.resolveToolPaths()
    if (!tools) throw new Error('kiwix-tools is not installed')
    const dir = this.ensureLibraryDir()

    const prior = this.published
    // IDENTITY FIRST (M5/L4, plan §9.17 (d)6). Resolve every enabled pack by its header
    // UUID, compute libkiwix's own serving-name map, and build ONLY the winners: the
    // collision losers never enter the XML, so the server cannot answer for the wrong book
    // and the outcome matches whichever book libkiwix would have kept.
    // W-71 (app-update wave, T2.14 fix round 1, review R1-1): on EVERY start, the natural-crash
    // restart included. A served file replaced under a running session (by one in a newer ZIM
    // format, which `resolvePack` never returns, or by another archive) must not reach the
    // restarted child through the earlier build, so that build is reused only while the packs
    // still resolve to exactly the files it holds.
    const resolved = servedCandidates(db, this.zimDir)
    const served = computeServedSet(resolved, this.opts.platform ?? process.platform)
    const winners = resolved.filter((c) => served.names.has(c.id))
    let build: number
    let libraryXmlPath: string
    let ownsBuild = false
    let names: ReadonlyMap<string, string>
    let excluded: ReadonlyArray<ServingNameCollision>
    if (
      prior &&
      prior.kind === 'served' &&
      prior.revision === cap.revision &&
      existsSync(prior.libraryXmlPath) &&
      sameServedPacks(prior.winners, winners)
    ) {
      // Natural-crash restart: the pack set did not change and its files did not either, so
      // the BUILD is still current. Reuse its exact XML — and therefore its exact serving map,
      // which describes that file — and take only a new child generation (plan §9.15 item 1).
      build = prior.build
      libraryXmlPath = prior.libraryXmlPath
      names = prior.names
      excluded = prior.excluded
    } else {
      build = this.nextGeneration()
      libraryXmlPath = join(dir, `library.${build}.xml`)
      ownsBuild = true
      // Tracked on the operation that asked for this start BEFORE the first byte is written,
      // so a lock's sweep shreds it even if the build cannot cancel (plan §9.17 (c)1).
      op?.track(libraryXmlPath)
      names = served.names
      excluded = served.excluded
      this.lastExcluded = [...excluded] // the authoritative (disk-resolved) list, D-Z16
      if (excluded.length > 0) {
        // Ids only — a title or a path names what the user reads (the sentinel rule).
        log.warn('Knowledge packs excluded from the served library: serving-name collision', {
          excluded: excluded.map((e) => ({ packId: e.packId, collidesWith: e.collidesWith }))
        })
      }
      let count: number
      try {
        count = await writeLibraryXml(this.packDeps(signal), libraryXmlPath, winners, signal)
        // Recheck after the manager work: a build nobody wants any more is deleted here,
        // and only ever THIS build's own file.
        this.assertCurrent(cap)
      } catch (err) {
        // A manager child that could not be confirmed stopped may still be appending to this
        // very file (`writeLibraryXml` rethrows exactly that case): keep it until it exits.
        if (err instanceof KiwixManageError && err.childState === 'uncertain' && err.settled) {
          this.keepUntilExit(libraryXmlPath, err.settled)
        }
        this.discardBuild(libraryXmlPath)
        // A build the teardown cancelled surfaces as the #159 `AbortError`, not as the
        // manager's own error class: every waiter rejects with one convention, and a start
        // aborted by a lock/quit must never look like a start FAILURE (which would latch).
        if (signal.aborted) throw abortError('The knowledge-pack library build was cancelled')
        throw err
      }
      if (count === 0) {
        // "Nothing to serve", keyed by revision: the next ask under the same revision
        // returns null without rebuilding (the old `libraryStale` boolean's job, M2).
        this.discardBuild(libraryXmlPath)
        const empty: Published = { kind: 'empty', revision: cap.revision }
        this.published = empty
        this.discardReplacedBuild(prior, cap.revision, libraryXmlPath)
        return empty
      }
    }

    const server = this.serverInstance()
    let started: { port: number; generation: number }
    try {
      started = await server.ensureStarted({ libraryXmlPath, signal })
    } catch (err) {
      // A failing start never calls the service's own stop() (self-await): the server tore
      // its own record down through the bounded record-level path before rejecting. A child
      // it could not confirm stopped has already been reported, so the build stays (#713).
      if (ownsBuild) this.discardBuild(libraryXmlPath)
      throw err
    }
    try {
      // Pre-publication recheck: the LAST gate before this tuple becomes the served truth.
      this.assertCurrent(cap)
    } catch (err) {
      await server.stop()
      if (ownsBuild) this.discardBuild(libraryXmlPath)
      throw err
    }
    const pub: Published = {
      kind: 'served',
      revision: cap.revision,
      build,
      generation: started.generation,
      port: started.port,
      libraryXmlPath,
      winners,
      names,
      excluded
    }
    this.published = pub
    this.discardReplacedBuild(prior, cap.revision, libraryXmlPath)
    return pub
  }

  /**
   * W-71 (T2.14 fix round 1): a crash restart that could not reuse the earlier build of the same revision (its packs no
   * longer resolve to the files it holds) has just replaced it, so that build's file goes now. Its child is already gone
   * (the restart runs only then); a build an unconfirmed child may still hold stays, as everywhere (`discardBuild`).
   * A build of an earlier revision was removed by the invalidation that moved the revision.
   */
  private discardReplacedBuild(prior: Published | null, revision: number, current: string): void {
    if (prior && prior.kind === 'served' && prior.revision === revision && prior.libraryXmlPath !== current) {
      this.discardBuild(prior.libraryXmlPath)
    }
  }

  /**
   * kiwix-serve through the lookup at each child start (T8.8 E1, F-31): the server is kept for the session, its program
   * never. A program gone from the drive reads as the lookup's own path, so that start fails as a missing program does.
   */
  private serveProgram(): string {
    const platform = this.opts.platform ?? process.platform
    return this.resolveToolPaths()?.serve ?? join(kiwixToolsDir(this.opts.rootPath, platform), kiwixServeBinaryName(platform))
  }

  private serverInstance(): KiwixServer {
    if (!this.server) {
      this.server = new KiwixServer({
        binPath: () => this.serveProgram(),
        spawn: this.deps.spawn,
        findPort: this.deps.findPort,
        probe: this.deps.probe,
        healthTimeoutMs: this.deps.healthTimeoutMs,
        healthIntervalMs: this.deps.healthIntervalMs,
        killGraceMs: this.deps.killGraceMs,
        forceKillWaitMs: this.deps.forceKillWaitMs,
        onUnconfirmedChild: (path, settled) => this.keepUntilExit(path, settled),
        // Builds and children draw from ONE service-owned counter, so every child of this
        // process — including a bind-race retry and a crash restart — has a distinct,
        // service-observable generation.
        allocateGeneration: () => this.nextGeneration()
      })
    }
    return this.server
  }

  /** FIFO: rebuild, teardown and start never overlap, so there is exactly one library writer. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn)
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  /** The transient directory (`opts.transientDir`), created lazily. */
  private ensureLibraryDir(): string {
    if (!this.transientDirCreated) {
      mkdirSync(this.opts.transientDir, { recursive: true })
      this.transientDirCreated = true
    }
    return this.opts.transientDir
  }

  /** Delete ONE build's own file. Never called for a build this operation did not own; a file
   *  a child whose stop could not be confirmed still holds is left alone (#713). */
  private discardBuild(libraryXmlPath: string): void {
    if (this.kept.has(libraryXmlPath)) return
    try {
      removeSync(libraryXmlPath, { force: true })
    } catch {
      /* transient dir — best-effort; P3b owns the crash sweep */
    }
  }

  /**
   * Keep `path` out of every cleanup while a kiwix child whose stop could not be confirmed may
   * still be writing it (plan §9.17 (c)2), and release it when `settled` — that child's own
   * `exit`/`error`, the evidence that the writer is gone — resolves (#713). The last release
   * removes the path at once, through the contained cleanup scoped to that one entry, so the
   * plaintext file does not wait for the next lock or session start; if the exit never comes,
   * the next app start's sweep removes it.
   */
  private keepUntilExit(path: string, settled: Promise<void>): void {
    this.kept.set(path, (this.kept.get(path) ?? 0) + 1)
    void settled.then(() => {
      const holders = (this.kept.get(path) ?? 1) - 1
      if (holders > 0) {
        this.kept.set(path, holders)
        return
      }
      this.kept.delete(path)
      const dir = this.opts.transientDir
      const report = cleanupZimTransients(dir, dirname(dir), {
        keep: new Set(this.kept.keys()),
        only: new Set([path]),
        platform: this.opts.platform
      })
      log.info('Knowledge-pack transient released: its kiwix child exited', { removed: report.removed })
    })
  }

  /** Stop the current child, then delete the build it was serving. A child the server could
   *  not confirm stopped has reported its build, so `discardBuild` leaves that file (#713). */
  private async teardownPublished(stale: Published | null): Promise<void> {
    if (this.server) await this.server.stop()
    if (stale && stale.kind === 'served') this.discardBuild(stale.libraryXmlPath)
  }

  /**
   * Kill the sidecar but allow a lazy restart on the next ask — the workspace LOCK path
   * (P3b calls it from `runLockTeardown`'s sidecar block after `zimOps.abortAll()`). Bounded
   * by the server's own SIGTERM → 2 s → SIGKILL → 3 s policy and NON-LATCHING: no flag that
   * only an unlock could clear.
   */
  async suspend(): Promise<void> {
    const inFlight = this.starting
    this.starting = null
    inFlight?.abort.abort()
    const stale = this.published
    this.published = null
    // D-Z16: a locked workspace's collision list must not outlive it on the exempt channel.
    this.lastExcluded = null
    await this.enqueue(() => this.teardownPublished(stale))
  }

  /** Stop the sidecar PERMANENTLY and remove the generated builds (quit path — shutdown.ts).
   *  Terminal: a racing ask must not resurrect the child as an orphan. */
  async stop(): Promise<void> {
    this.stopped = true
    const inFlight = this.starting
    this.starting = null
    inFlight?.abort.abort()
    const stale = this.published
    this.published = null
    await this.enqueue(() => this.teardownPublished(stale))
    this.server = null
    // The SAME dedicated cleanup the lock and the session start run — idempotent and kept-set
    // aware, so a quit that skipped `shutdown.ts`'s explicit step still cleans, and the file of
    // a child this service could not confirm stopped is kept and reported rather than removed
    // under a possibly-live process.
    this.cleanupTransients('quit')
  }

  /**
   * Remove this workspace's knowledge-pack transients (plan §9.17 (c)). Idempotent. Called at
   * lock, at quit and at every session start; the report's `confirmed` is false whenever
   * anything was left behind, and the caller logs "NOT confirmed" rather than "complete".
   */
  cleanupTransients(reason: ZimCleanupReason): ZimCleanupReport {
    const unsettledOps = this.opts.ops?.size() ?? 0
    // `<workspacePath>/zim-transient` goes through the CONTAINED cleanup (containment + link
    // refusal) against its parent, the workspace.
    const dir = this.opts.transientDir
    const report = cleanupZimTransients(dir, dirname(dir), {
      keep: new Set(this.kept.keys()),
      platform: this.opts.platform
    })
    log.info('Knowledge-pack transient cleanup', {
      reason,
      removed: report.removed,
      kept: report.kept,
      unknownEntries: report.unknownEntries
    })
    let unconfirmedChildren = 0
    for (const holders of this.kept.values()) unconfirmedChildren += holders
    return {
      ...report,
      unsettledOps,
      unconfirmedChildren,
      confirmed: report.confirmed && unsettledOps === 0
    }
  }

  // ---- retrieval + viewer -------------------------------------------------------

  /**
   * ONE ask against the knowledge packs (#301 P4, findings M6/M7/M8; plan §9.21 (c)/(e)2) —
   * candidates AND one outcome per selected pack id, so nothing the user ticked can vanish
   * silently.
   *
   * The order is deliberate:
   *
   *   1. `classifyPackSelection` FIRST, before any eligibility filter and before the tools
   *      check — a missing kiwix-tools bundle must still produce outcomes ("makeArm = null or
   *      an empty array cannot erase them"), and it produces them WITHOUT waking a sidecar;
   *   2. the per-ask DEADLINE is combined with the ask signal ONCE, OUTSIDE the request guard,
   *      so the guard's single admitted retry inherits the REMAINING time and `op.assert()`
   *      (which reads `op.signal`) can never mistake the deadline for a cancellation;
   *   3. everything the sidecar is asked runs inside ONE `withServer` callback that derives its
   *      pack list from the `library` it was handed (plan §9.19 (a)4), so a retry after a
   *      discarded attempt re-classifies under the CURRENT revision.
   *
   * `StaleServerError` (both attempts discarded) becomes one honest per-pack outcome and the
   * ask continues with what the document arm found; an `AbortError` — a cancelled ask, a lock,
   * a new epoch — always propagates and is never converted into an outcome or a fallback.
   */
  async runArm(
    db: Db,
    packIds: readonly string[] | null | undefined,
    question: string,
    signal?: AbortSignal,
    /** #340 L3-b (D-Z20): the ask's query expander (one local-model call per ask), or none. */
    expand?: QueryExpander,
    /** Step 4-4 (ruling (a)): this ask's candidate scope, resolved by the IPC layer from the
     *  hardware profile. Absent ⇒ `collectPackCandidates`'s own default (`'capped'`). */
    candidateScope?: RerankScope
  ): Promise<ExternalRetrievalOutput> {
    const ids = [...new Set(packIds ?? [])]
    if (ids.length === 0) return { candidates: [], outcomes: [] }
    const upfront = classifyPackSelection(db, this.zimDir, ids)
    if (!this.toolsInstalled()) {
      log.warn('Knowledge packs in scope but kiwix-tools is not installed — skipping the ZIM arm')
      return {
        candidates: [],
        outcomes: [...upfront.outcomes, ...skippedOutcomes(upfront.eligible, 'tools-missing')]
      }
    }
    // Nothing survived the classification (every selected pack removed, disabled, unavailable
    // or confirmed unsearchable): the outcomes are the whole answer, and no sidecar is woken.
    if (upfront.eligible.length === 0) return { candidates: [], outcomes: upfront.outcomes }
    // The whole arm is ONE registered operation with the ask's signal as its parent, so a lock
    // (`zimOps.abortAll()`) cancels it exactly like a cancelled ask does. The op's signal — not
    // the raw ask signal — reaches the library preparation, the sidecar start and the HTTP
    // calls, and admission/epoch are rechecked after every await (H4).
    const op = this.beginOp('zim-ask', signal)
    const deadline = combineSignals(
      op.signal,
      this.deps.externalDeadlineMs ?? EXTERNAL_RETRIEVAL_DEADLINE_MS
    )
    // #486 (rag-design.md §17 D-Z24): the ordered, deduped pack languages of THIS ask's
    // eligible packs, read from `upfront.eligible` (already ordered `title COLLATE NOCASE,
    // id`, so this order is deterministic and not question-dependent) before any eligibility
    // filter narrows it further.
    const askArchiveLanguages = orderedArchiveLanguages(upfront.eligible)
    // #340 L3-b (D-Z20): ONE model call per ask, even across the guard's single admitted retry —
    // the callback below is re-entered once when a discarded attempt is retried, and the
    // expansion must not be paid for twice out of the same deadline. Memoised on first use.
    let expansionOnce: ReturnType<QueryExpander> | null = null
    const expandOnce: QueryExpander | undefined = expand
      ? (q, s) => (expansionOnce ??= expand(q, s, askArchiveLanguages))
      : undefined
    try {
      op.assert()
      // The search + fetch batch is ONE guard window (#301 P5, finding M1; plan §9.19 (a)3):
      // a death noticed only afterwards cannot tell our child's candidates from a port
      // squatter's, so the batch is discarded and retried as a unit rather than per call.
      const result = await this.withServer(db, op, async (library) => {
        // Re-classified INSIDE the callback, per attempt: the retry re-enters under the
        // CURRENT revision, and a pack removed, disabled or vanished during the first attempt
        // must not be searched again from a list captured before it.
        const attempt = classifyPackSelection(db, this.zimDir, ids)
        const servable: typeof attempt.eligible = []
        const outcomes: KnowledgePackOutcome[] = [...attempt.outcomes]
        for (const pack of attempt.eligible) {
          if (library.names.has(pack.id)) {
            servable.push(pack)
            continue
          }
          // A pack the served library does not carry is SKIPPED rather than searched under a
          // name that belongs to another book (findings M5/L4): `not-served` when an earlier
          // UUID owns its serving name, `file-missing` when it simply stopped resolving
          // between the classification and the build.
          const collision = library.excluded.some((e) => e.packId === pack.id)
          outcomes.push({
            packId: pack.id,
            title: pack.title,
            status: 'skipped',
            reason: collision ? 'not-served' : 'file-missing',
            found: 0,
            admitted: 0
          })
        }
        if (servable.length === 0) return { candidates: [], outcomes }
        const produced = await collectPackCandidates(
          library.port,
          servable,
          question,
          deadline.signal,
          library.names,
          {
            askSignal: op.signal,
            expand: expandOnce,
            candidateScope
          }
        )
        // Step 4-5 (ruling (e)(i), B3/B7): `cappedCandidates` must reach `retrieve()` unchanged
        // — it is what the `!reranked` fallback restricts to on a rerank-call failure. Dropping
        // it here (as this line did before) would make the fallback fix in `rag/index.ts` dead
        // code for every real ask, since `retrieve()` sees only what THIS function returns.
        return {
          candidates: produced.candidates,
          outcomes: [...outcomes, ...produced.outcomes],
          cappedCandidates: produced.cappedCandidates
        }
      })
      // Before the CONTENT return: a lock that landed during the fetches must not hand
      // archive text back into the prompt of a session that is closing.
      op.assert()
      if (result === null) {
        // `ensureServer` had nothing to hand out: no tools (re-checked above, so not this) or
        // nothing servable at all — the eligible packs' files stopped resolving.
        return {
          candidates: [],
          outcomes: [...upfront.outcomes, ...skippedOutcomes(upfront.eligible, 'file-missing')]
        }
      }
      return result
    } catch (err) {
      if (err instanceof StaleServerError) {
        // An ORDINARY error, not a cancellation: the session still admits the work, so the ask
        // continues and every eligible pack says "the pack server restarted during this
        // question" instead of silently contributing nothing.
        return {
          candidates: [],
          outcomes: [
            ...upfront.outcomes,
            ...upfront.eligible.map((pack) => ({
              packId: pack.id,
              title: pack.title,
              status: 'failed' as const,
              reason: 'server-restarted' as const,
              found: 0,
              admitted: 0
            }))
          ]
        }
      }
      throw err
    } finally {
      deadline.clear()
      op.release()
    }
  }

  /**
   * The external retrieval arm for one ask, or null ONLY when the ask's scope selected no pack at
   * all — the byte-unchanged no-arm path (`retrieve` then produces no `packOutcomes` key and the
   * pre-change fixture still compares equal, L6). The arm starts the sidecar lazily on first use;
   * `retrieve` isolates any ordinary failure it throws.
   *
   * #301 P4 (plan §9.21 (e)3): a NON-EMPTY selection ALWAYS gets an arm, even when kiwix-tools is
   * missing or nothing is retrievable. Those used to return null, which erased the very facts the
   * user needs — "makeArm = null or an empty candidate array cannot erase the outcomes". `runArm`
   * classifies every selected pack before any eligibility filter and reports `tools-missing` /
   * `file-missing` / `disabled` / … without waking a sidecar, so the honest arm costs no more than
   * the null did.
   */
  makeArm(
    db: Db,
    packIds: readonly string[] | null | undefined,
    opts: { expand?: QueryExpander | null; candidateScope?: RerankScope } = {}
  ): ExternalRetrievalArm | null {
    if (!packIds || packIds.length === 0) return null
    return (question, signal) =>
      this.runArm(db, packIds, question, signal, opts.expand ?? undefined, opts.candidateScope)
  }

  /**
   * Read one article for the citation viewer: plain sectioned TEXT (the html.ts
   * extraction), never raw HTML — the renderer keeps its no-innerHTML posture.
   * Null when the pack/article cannot be served (pack gone, entry vanished).
   */
  async getArticle(db: Db, packId: string, articlePath: string): Promise<PackArticle | null> {
    // The read is its own registered operation (H4). Its signal reaches the sidecar start, the
    // HTTP fetch and the conversion, and `assert()` runs after the fetch AND after the
    // conversion — the "content returned after the lock" reproduction closes at those two
    // points, because everything before them can still be in flight when the lock lands.
    const op = this.beginOp('zim-article')
    try {
      op.assert()
      // Cheap pre-check: an unknown, removed or unresolvable pack is refused without waking
      // the sidecar at all. The authoritative, per-attempt check is inside the guard below.
      if (retrievablePacks(db, this.zimDir, [packId]).length === 0) return null
      // The fetch runs under the request guard (#301 P5, finding M1; plan §9.19 (a)6): a body
      // observed across a child death, a restart or an invalidation is discarded and the read
      // is retried once under the new generation.
      const html = await this.withServer(db, op, async (library) => {
        // Re-checked per attempt: the retry recomputes eligibility under the current revision.
        if (retrievablePacks(db, this.zimDir, [packId]).length === 0) return null
        // The route comes from the CURRENT serving map — never from the filename stem (finding
        // L4: libkiwix ≥ 14 slugifies case, accents, spaces and `+`). This is also why the
        // citation locator needs no URL hint: an old citation, a renamed file, a restart and a
        // drive-letter change all resolve here, and a pack that is unmapped or was excluded as
        // a collision loser returns the honest "unavailable" null, not another book's text.
        const name = library.names.get(packId)
        if (name === undefined) return null
        return fetchArticleHtml(library.port, name, articlePath, op.signal)
      })
      op.assert()
      // Null covers all three honest "unavailable" cases: nothing to serve, an unmapped pack,
      // and a 404 from the archive.
      if (html === null) return null
      // Sliced like the ask path (P1b) so a big article cannot stall the main process while
      // the viewer opens.
      const article = await zimArticleToSegmentsAsync(html, { signal: op.signal })
      op.assert()
      return {
        title: article.title ?? articlePath,
        sections: articleSections(article.segments),
        partial: article.truncated !== null,
        notice: article.notice
      }
    } finally {
      op.release()
    }
  }
}

/**
 * #486 (rag-design.md §17 D-Z24): the ordered, deduped `language` values of this ask's
 * eligible packs, for the planner's conditional archive-language prompt. `eligible` is already
 * ordered `title COLLATE NOCASE, id` (`classifyPackSelection`), so this order is deterministic
 * and not question-dependent; a null `language` contributes nothing.
 */
function orderedArchiveLanguages(
  eligible: ReadonlyArray<{ language: string | null }>
): readonly string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const pack of eligible) {
    if (!pack.language) continue
    if (seen.has(pack.language)) continue
    seen.add(pack.language)
    out.push(pack.language)
  }
  return out
}

/** One `skipped` outcome per pack, for the states that skip the sidecar entirely. */
function skippedOutcomes(
  packs: ReadonlyArray<{ id: string; title: string }>,
  reason: 'tools-missing' | 'file-missing'
): KnowledgePackOutcome[] {
  return packs.map((pack) => ({
    packId: pack.id,
    title: pack.title,
    status: 'skipped',
    reason,
    found: 0,
    admitted: 0
  }))
}

/** W-71 (T2.14 fix round 1): the same packs at the same resolved paths, in any order (the served candidates come in
 *  the database's row order). */
function sameServedPacks(
  a: ReadonlyArray<{ id: string; path: string }>,
  b: ReadonlyArray<{ id: string; path: string }>
): boolean {
  if (a.length !== b.length) return false
  const paths = new Map(a.map((p) => [p.id, p.path]))
  return b.every((p) => paths.get(p.id) === p.path)
}

/** The caller-facing view of one published configuration (the XML path stays internal). */
function servedLibraryOf(pub: Extract<Published, { kind: 'served' }>): ServedLibrary {
  return {
    port: pub.port,
    revision: pub.revision,
    generation: pub.generation,
    names: pub.names,
    excluded: pub.excluded
  }
}

/** #1012 code review round 5: a kiwix-tools file the pre-spawn check could not read just now — no lasting start failure. */
function isPassingFileHold(err: unknown): boolean {
  return (err instanceof KiwixServeStartError || err instanceof KiwixManageError) && err.kind === 'filesUnreadable'
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

/** One macrotask (#301 P5, plan §9.19 (a)2). `setImmediate` runs after the I/O callbacks of
 *  this turn, so a child `exit` the event loop has already queued is delivered before the
 *  post-request read of `serverState()`. A narrowing, never a proof — see residual R-9. */
function yieldMacrotask(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(resolve)
  })
}

/** The published tuple is alive AND describes exactly the library this attempt was handed. */
function isLiveTuple(
  state: ZimServerState | null,
  library: ServedLibrary
): state is ZimServerState {
  return (
    state !== null &&
    state.alive &&
    state.generation === library.generation &&
    state.revision === library.revision &&
    state.port === library.port
  )
}

/** Nothing about our own child moved across the response. */
function isSameTuple(after: ZimServerState | null, before: ZimServerState): boolean {
  return (
    after !== null &&
    after.alive &&
    after.generation === before.generation &&
    after.revision === before.revision &&
    after.port === before.port
  )
}

/** Classify WHAT changed, for the caller's outcome copy and the log — never a port or a path. */
function staleReasonAgainst(
  state: ZimServerState | null,
  reference: { generation: number; revision: number; port: number }
): StaleServerReason {
  if (state === null) return 'unpublished'
  if (!state.alive) return 'child-died'
  if (
    state.generation !== reference.generation ||
    state.revision !== reference.revision ||
    state.port !== reference.port
  ) {
    return 'generation-changed'
  }
  /* c8 ignore next -- only reached if a caller classifies an unchanged, live tuple. */
  return 'generation-changed'
}

function staleServerError(reason: StaleServerReason): StaleServerError {
  return new StaleServerError(
    reason,
    `The knowledge-pack server changed during the request (${reason})`
  )
}

/**
 * Race one waiter's own cancellation against the SHARED start (plan §9.15 item 5): the
 * cancelled waiter rejects at once and stops waiting, but the start keeps running for the
 * other waiters — and an unconsumed successful start simply becomes the next ask's server.
 */
function raceSignal<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError('The knowledge-pack ask was cancelled'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortError('The knowledge-pack ask was cancelled'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}
