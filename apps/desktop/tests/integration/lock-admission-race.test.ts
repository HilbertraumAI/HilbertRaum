import { describe, it, expect, vi, beforeEach } from 'vitest'
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

// AUD-02 — the lock-teardown ADMISSION window.
//
// "Lock now" runs a multi-second AWAITED teardown (sidecar suspends, in-flight-stream settles,
// doc-task settle, resident-vector purge) and only re-encrypts the vault at the very END. Every
// content-surface guard used to be a bare `workspace.isUnlocked()`, which is literally "the DB
// handle is non-null" — still true for the whole teardown. An `ipcMain.handle` yields the main
// thread at each `await`, so an invoke that lands 1-10 s after the user clicks Lock now was
// DISPATCHED and ADMITTED, pumped immediately, and — because `suspend()`/`stop()` are deliberately
// non-latching for the remainder of the handler — lazily RESPAWNED the sidecar the teardown had
// just killed: a ~10 GB TranslateGemma with document text in its KV cache, or a ~4.6 GB vision
// runtime with image-derived prefill, still running after the workspace reports locked.
//
// These tests park the lock handler INSIDE its awaited teardown (a boundary-fake sidecar suspend
// that resolves on command), prove the DB is still open in that window, and then drive each
// content surface through its real IPC handler. Each must refuse with its module's existing
// friendly locked copy, and no spawn observable (`translate()` / vision `createRuntime` /
// a queued documents row) may fire.
//
// Real encrypted vault + real SQLite + the real DocTaskManager / TranslateJobService /
// VisionService; only the sidecars and the embedder are boundary fakes.

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
// #274: park the (asynchronous) import walk inside one directory's `readdir` so a lock can land
// mid-walk. Pass-through — every other call, and every path without the probe, reaches the real
// filesystem untouched (the vault's own I/O included). Disarmed before every test.
const walkGate = vi.hoisted(() => ({ probe: '', gate: null as Promise<void> | null }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const readdir: typeof actual.readdir = (async (...args: unknown[]) => {
    const p = String(args[0])
    if (walkGate.gate !== null && walkGate.probe !== '' && p.includes(walkGate.probe)) await walkGate.gate
    return (actual.readdir as unknown as (...a: unknown[]) => Promise<unknown>)(...args)
  }) as unknown as typeof actual.readdir
  const mocked = { ...actual, readdir }
  return { ...mocked, default: mocked }
})
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  // Only referenced inside picker handlers this file never drives.
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  app: { getVersion: () => '0.0.0-test' },
  clipboard: { writeText: () => {} }
}))

import { registerWorkspaceIpc } from '../../src/main/ipc/registerWorkspaceIpc'
import { registerDocTasksIpc } from '../../src/main/ipc/registerDocTasksIpc'
import { registerTranslateIpc } from '../../src/main/ipc/registerTranslateIpc'
import { registerImagesIpc } from '../../src/main/ipc/registerImagesIpc'
import { registerDocsIpc } from '../../src/main/ipc/registerDocsIpc'
import { IPC } from '../../src/shared/ipc'
import { DEFAULT_POLICY } from '../../src/main/services/policy'
import { WorkspaceController, workspaceAdmitsWork } from '../../src/main/services/workspace-vault'
import type { AppContext } from '../../src/main/services/context'
import { DocTaskManager } from '../../src/main/services/doctasks'
import { TranslateJobService } from '../../src/main/services/translation/jobs'
import { VisionService, type VisionAnalyzer } from '../../src/main/services/vision'
import type { Translator, TranslateOptions } from '../../src/main/services/translation'
import type { Embedder } from '../../src/main/services/embeddings'
import type { OcrEngine } from '../../src/main/services/ocr'
import { createQueuedDocument, documentsDir, processDocument } from '../../src/main/services/ingestion'
import { createPlaintextOps } from '../../src/main/services/ingestion/plaintext-ops'
import { performShutdown } from '../../src/main/shutdown'
import { t, type MessageKey } from '../../src/shared/i18n'
import { CATALOG_MANIFESTS } from '../helpers/gpu-fixtures'
import { bundleOnly } from '../helpers/manifest-sources'
import { ANY_SENDER, invoke, type IpcHandlers } from '../helpers/ipc'
import { deferred } from '../helpers/deferred'
import { until } from '../helpers/hang-budget'
import {
  ENCRYPTION_REQUIRED,
  FAST_KDF,
  freshVaultPaths,
  lockedVault,
  workspaceIpcCtx,
  type FreshVaultPaths
} from '../helpers/vault-fixtures'
import { registerChatIpc } from '../../src/main/ipc/registerChatIpc'
import { startModelRuntime } from '../../src/main/ipc/registerModelIpc'
import { createPendingModelSwitchCounter } from '../../src/main/services/rag/device-posture'
import { RuntimeManager } from '../../src/main/services/runtime'
import { createMockRuntime } from '../../src/main/services/runtime/mock'
import { createConversation, listMessages } from '../../src/main/services/chat'
import { updateSettings } from '../../src/main/services/settings'
import type { LocalApiServer } from '../../src/main/services/local-api/server'
import type { Message } from '../../src/shared/types'

const handlers = ipcState.handlers as unknown as IpcHandlers

/**
 * One real macrotask (≥ 1 ms). Used only as a bounded CEILING for "nothing else happened".
 * A `setImmediate` loop would starve the libuv poll phase where fs callbacks land, so a helper
 * waiting on real file I/O (the async decrypt of a preview) would never see it progress (#258).
 */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 1))

/**
 * A minimal PNG whose HEADER parses (signature + a 2x2 IHDR): the main-side analyze validation
 * rejects a claimed png/jpeg with an unparseable header as `decodeFailed`, which would make the
 * "no vision runtime was built" assertion pass for the wrong reason.
 */
function validPngBytes(): Uint8Array {
  const b = new Uint8Array(24)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  const dv = new DataView(b.buffer)
  dv.setUint32(16, 2) // width
  dv.setUint32(20, 2) // height
  return b
}

/** A deterministic 4-dim embedder — the ingestion fixture needs vectors, not quality. */
const fakeEmbedder: Embedder = {
  id: 'mock-embedder',
  dimensions: 4,
  embed: async (texts) => texts.map(() => Float32Array.from([1, 0, 0, 0]))
}

interface Harness {
  vp: FreshVaultPaths
  ctrl: WorkspaceController
  ctx: AppContext
  documentId: string
  /** The imported photo (an encrypted stored copy) when an `ocrEngine` was supplied. */
  photoId: string | null
  translator: Translator & { translate: ReturnType<typeof vi.fn> }
  createRuntime: ReturnType<typeof vi.fn>
  /** Resolves once the lock handler has entered the gated sidecar suspend. */
  suspendEntered: () => boolean
  /** Let the parked teardown continue. */
  releaseSuspend: () => void
  /** #389: the lock/quit teardown reached the plaintext-operation settle. */
  settleEntered: () => boolean
  /** #389: one entry per settle — the registry's own verdict (`true` settled, `false` bounded). */
  settleOutcomes: () => boolean[]
  /** #389: one entry per settle — live operations AT ENTRY, so a `true` verdict is not vacuous. */
  settleLive: () => number[]
}

interface HarnessOptions {
  /**
   * Fail the vault re-encrypt (the CODE-1a disk-full shape) through the controller's own
   * `encryptFileImpl` seam, so `lock()` throws AFTER the teardown and the controller restores
   * itself to a consistently UNLOCKED state — the path whose latch disarm must be proven.
   */
  failReEncrypt?: boolean
  /**
   * Make the gated sidecar boundary throw SYNCHRONOUSLY instead of parking. The teardown's
   * `Promise.allSettled([...])` evaluates its elements before `allSettled` ever sees them, so a
   * synchronous throw escapes the whole handler — the shape that would strand the latch armed
   * over a still-open workspace without a structural disarm.
   */
  suspendThrowsSync?: boolean
  /**
   * An OCR engine for the photo the harness then also imports — the park seam for the
   * plaintext-operation cases (#237): a photo preview re-recognizes its decrypted stored copy,
   * so a gated `recognize()` parks the preview with its `.parse-preview-*` transient on disk.
   */
  ocrEngine?: OcrEngine
  /**
   * Shorten the lock/quit plaintext-operation settle bound (5 s in production) through the
   * registry seam on ctx, so the sweep-bounded cases do not wait out the real constant.
   */
  settleBoundMs?: number
  /**
   * #344: the REAL `RuntimeManager` (its `stop()`/`start()`/`active()` lifecycle is what the
   * failed-lock re-arm acts on) plus the repo manifests + a dev context, so the real
   * `startModelRuntime` install gate resolves the owner's model to the mock fallback. Also
   * registers the chat IPC so the ask goes through `assertChatStreamReady`, the guard that
   * refused the owner's question.
   */
  chatEngine?: { runtime: RuntimeManager; localApi: LocalApiServer }
}

async function harness(opts: HarnessOptions = {}): Promise<Harness> {
  const vp = lockedVault('lockrace', 'right-password')
  const root = vp.root
  const workspacePath = dirname(vp.dbPath)
  const ctrl = new WorkspaceController(
    vp,
    ENCRYPTION_REQUIRED,
    false,
    opts.failReEncrypt
      ? () => {
          throw new Error('ENOSPC: no space left on device')
        }
      : undefined
  )
  ctrl.init()
  ctrl.unlock('right-password')
  const storeDir = documentsDir(workspacePath)

  // A REAL imported document (encrypted `.enc` sidecar), so `startDocTask('translation')` clears
  // every validation guard and the only thing that can refuse it is the admission gate.
  const srcPath = join(root, 'source.txt')
  writeFileSync(srcPath, Array.from({ length: 400 }, (_, i) => `word${i}`).join(' '), 'utf8')
  const queued = createQueuedDocument(ctrl.requireDb(), srcPath)
  const imported = await processDocument(ctrl.requireDb(), storeDir, queued.id, {
    embedder: fakeEmbedder,
    cipher: ctrl.documentCipher()
  })
  expect(imported.status).toBe('indexed')

  // The photo for the plaintext-operation cases: imported (and OCR'd once, unparked) so its
  // stored copy is an `.enc` whose preview must decrypt to a transient.
  let photoId: string | null = null
  if (opts.ocrEngine) {
    const photoPath = join(root, 'photo.png')
    writeFileSync(photoPath, validPngBytes())
    const photo = createQueuedDocument(ctrl.requireDb(), photoPath)
    const indexed = await processDocument(ctrl.requireDb(), storeDir, photo.id, {
      embedder: fakeEmbedder,
      cipher: ctrl.documentCipher(),
      ocrEngine: opts.ocrEngine
    })
    expect(indexed.status).toBe('indexed')
    photoId = photo.id
  }

  const translate = vi.fn(async (opts: TranslateOptions) => opts.text)
  const translator = {
    modelId: 'fake-translator',
    contextWindow: () => 4096,
    translate,
    stop: async () => {},
    suspend: async () => {}
  } as unknown as Translator & { translate: ReturnType<typeof vi.fn> }

  // The gated boundary: the lock handler awaits this suspend, so it parks mid-teardown with the
  // DB still open — exactly the window a real multi-second sidecar teardown opens.
  let entered = false
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  // The failed-re-encrypt case is about what happens AFTER the teardown, so let it run straight
  // through instead of parking (nothing releases the gate there).
  if (opts.failReEncrypt) release()

  const ctx = {
    trustedSenders: ANY_SENDER,
    paths: { rootPath: root, configPath: join(root, 'config'), workspacePath, dbPath: vp.dbPath },
    get db() {
      return ctrl.requireDb()
    },
    workspace: ctrl,
    // `shutdown` is the quit path's runtime latch — present so the quit teardown runs the same
    // shape it does in production (a missing method there would throw into a best-effort catch).
    runtime: opts.chatEngine?.runtime ?? {
      stop: async () => {},
      shutdown: () => {},
      isShutdown: () => false,
      activeModelId: () => null,
      active: () => null
    },
    ...(opts.chatEngine ? { localApi: opts.chatEngine.localApi } : {}),
    embedder: {
      ...fakeEmbedder,
      suspend: (): Promise<void> => {
        entered = true
        if (opts.suspendThrowsSync) throw new Error('embedder suspend blew up synchronously')
        return gate
      },
      // QUIT stops the embedder (`stop()`) where LOCK suspends it — gate both on the same handle
      // so `performShutdown` parks in exactly the same window.
      stop: (): Promise<void> => {
        entered = true
        return gate
      }
    },
    translator,
    ocrEngine: opts.ocrEngine ?? null,
    // The repo's manifest tree, so the REAL `startModelRuntime` install gate runs (#344 leg).
    manifestSources: bundleOnly(opts.chatEngine ? CATALOG_MANIFESTS : null),
    isDev: opts.chatEngine !== undefined,
    // #477: pendingModelSwitches is required — startModelRuntime's committed-switch branch
    // (the #344 harness drives a real one below) calls it unconditionally now.
    pendingModelSwitches: createPendingModelSwitchCounter()
  } as unknown as AppContext

  // The plaintext-operation registry (#237), as `main/index.ts` wires it; optionally with the
  // settle bound shortened through the seam (the constant itself stays the production value).
  // #389: the wrapper is UNCONDITIONAL so every case records the settle — that it was entered (the
  // window under test, reached only after `abortAll()`), how many operations were LIVE at entry,
  // and the registry's own verdict per call: `true` = every live operation released inside the
  // bound, `false` = the bound won. That verdict is the observable for "the settle, not merely the
  // bound"; wall-clock margin measured against the very constant under test is not one. The live
  // count is what keeps a `true` honest: `awaitSettled` returns `true` immediately for an empty
  // registry (plaintext-ops.ts, `if (live.size === 0) return true`).
  // Every registry member is named explicitly rather than spread, so a member added to
  // `PlaintextOpsRegistry` later is a compile error here instead of a silently dropped delegate.
  const ops = createPlaintextOps()
  const bound = opts.settleBoundMs
  let settleEntered = false
  const settleOutcomes: boolean[] = []
  const settleLive: number[] = []
  ctx.plaintextOps = {
    register: (kind, parent) => ops.register(kind, parent),
    size: () => ops.size(),
    abortAll: () => ops.abortAll(),
    sweepRegistered: () => ops.sweepRegistered(),
    awaitSettled: async (ms) => {
      settleEntered = true
      settleLive.push(ops.size())
      const outcome = await ops.awaitSettled(bound === undefined ? ms : Math.min(ms, bound))
      settleOutcomes.push(outcome)
      return outcome
    }
  }

  ctx.docTasks = new DocTaskManager({
    getDb: () => ctrl.requireDb(),
    getRuntime: () => null,
    getTranslator: () => ctx.translator ?? null,
    isChatStreaming: () => false,
    getContextTokens: () => 4096,
    getStoreDir: () => storeDir,
    getIngestionDeps: () => ({ embedder: fakeEmbedder, cipher: ctrl.documentCipher() }),
    beginDocumentWork: () => ctrl.beginDocumentWork(),
    isWorkspaceLocking: () => ctrl.isLocking()
  })
  ctx.translateJobs = new TranslateJobService({
    getTranslator: () => ctx.translator ?? null,
    hasActiveDocTask: () => ctx.docTasks?.hasActiveTask() ?? false,
    isWorkspaceLocking: () => ctrl.isLocking()
  })
  const analyzer: VisionAnalyzer = { analyze: async () => 'an answer', stop: async () => {} }
  const createRuntime = vi.fn(() => analyzer)
  ctx.vision = new VisionService({
    getStatus: async () => ({ available: true, modelId: 'fake-vision', modelDisplayName: 'Fake' }),
    createRuntime,
    isWorkspaceLocking: () => ctrl.isLocking(),
    checkModel: async () => 'ok'
  })

  registerWorkspaceIpc(ctx)
  registerDocTasksIpc(ctx)
  registerTranslateIpc(ctx, ctx.translateJobs)
  registerImagesIpc(ctx, ctx.vision)
  registerDocsIpc(ctx)
  if (opts.chatEngine) registerChatIpc(ctx)

  return {
    vp,
    ctrl,
    ctx,
    documentId: queued.id,
    photoId,
    translator,
    createRuntime,
    suspendEntered: () => entered,
    releaseSuspend: release,
    settleEntered: () => settleEntered,
    settleOutcomes: () => [...settleOutcomes],
    settleLive: () => [...settleLive]
  }
}

/** Rows in the harness workspace's `documents` table. */
function documentCount(h: Harness): number {
  return (h.ctrl.requireDb().prepare('SELECT COUNT(*) AS n FROM documents').get() as unknown as { n: number }).n
}

/**
 * Park the lock handler inside its awaited teardown and assert the DB is still open there.
 * The in-flight lock promise is returned WRAPPED — an `async` function that returned it bare
 * would adopt (await) it, which is precisely the promise this helper must not wait on.
 */
async function parkedLock(h: Harness): Promise<{ lockP: Promise<{ result: unknown }> }> {
  const lockP = invoke(handlers, IPC.lockWorkspace)
  await until(() => h.suspendEntered(), 'the lock teardown reaching the gated sidecar suspend')
  // THE window: the teardown is running, the vault has NOT re-encrypted, `isUnlocked()` is true.
  expect(h.ctrl.isUnlocked()).toBe(true)
  return { lockP }
}

/**
 * A content surface the latch must refuse: its call, its module's own locked sentence, and the harm an admitted call
 * would leave behind (`untouched` snapshots before the park and returns the check, run after a bounded drain).
 */
interface Surface {
  call: (h: Harness) => Promise<unknown>
  lockedCopy: MessageKey
  untouched: (h: Harness) => () => void
}

const SURFACES = {
  startDocTask: {
    call: (h) =>
      invoke(handlers, IPC.startDocTask, {
        kind: 'translation',
        documentIds: [h.documentId],
        params: { sourceLang: 'en', targetLang: 'de' }
      }),
    lockedCopy: 'main.task.workspaceLocked',
    untouched: (h) => () => {
      expect(h.translator.translate).not.toHaveBeenCalled()
      expect(h.ctx.docTasks?.hasActiveTask()).toBe(false)
    }
  },
  translateStart: {
    call: () => invoke(handlers, IPC.translateStart, { sourceLang: 'en', targetLang: 'de', text: 'hello world' }),
    lockedCopy: 'main.docs.locked',
    untouched: (h) => () => expect(h.translator.translate).not.toHaveBeenCalled()
  },
  imageAnalyze: {
    call: () =>
      invoke(handlers, IPC.imageAnalyze, { imageBytes: validPngBytes(), mimeType: 'image/png', question: 'what is this?' }),
    lockedCopy: 'main.docs.locked',
    untouched: (h) => () => expect(h.createRuntime).not.toHaveBeenCalled()
  },
  importDocuments: {
    call: (h) => {
      const dropped = join(h.ctx.paths.rootPath, 'dropped.txt')
      writeFileSync(dropped, 'some text to import', 'utf8')
      return invoke(handlers, IPC.importDocuments, [dropped])
    },
    lockedCopy: 'main.docs.locked',
    untouched: (h) => {
      const before = documentCount(h)
      return () => expect(documentCount(h)).toBe(before)
    }
  }
} satisfies Record<string, Surface>

/** The quit teardown's deps: no in-flight streams, the real log key untouched, a silent log. */
const quitDeps = {
  inFlightStreams: new Map<string, AbortController>(),
  streamSettled: new Map<string, Promise<void>>(),
  detachVaultKey: (): void => {},
  log: { error: (): undefined => undefined, info: (): undefined => undefined }
}

beforeEach(() => {
  ipcState.handlers.clear()
  walkGate.probe = ''
  walkGate.gate = null
})

describe('admission during the lock teardown (AUD-02)', () => {
  it('stops the local API BEFORE the sidecar suspends (local-api D7 — the lock-path ordering pin)', async () => {
    // The quit-path twin lives in shutdown.test.ts; without THIS pin a runLockTeardown
    // reorder could let an external stream hold the model while the vault re-encrypts.
    // The API's stop is held open: the teardown must AWAIT it before the sidecar block, not merely call it first.
    // The fake only records (an assertion thrown inside it would land in the teardown's best-effort catch).
    const h = await harness()
    const apiStopped = deferred()
    let stopCalls = 0
    let suspendEnteredAtStop: boolean | null = null
    ;(h.ctx as { localApi?: { stop: () => Promise<void> } }).localApi = {
      stop: () => {
        stopCalls += 1
        suspendEnteredAtStop = h.suspendEntered()
        return apiStopped.promise
      }
    }
    const lockP = invoke(handlers, IPC.lockWorkspace)
    await until(() => stopCalls === 1, 'the lock teardown stopping the local API')
    // A bounded drain while the API's stop is still pending: the teardown must not move on.
    for (let i = 0; i < 20; i++) await tick()
    expect(suspendEnteredAtStop).toBe(false)
    expect(h.suspendEntered()).toBe(false)

    apiStopped.resolve()
    await until(() => h.suspendEntered(), 'the lock teardown reaching the gated sidecar suspend')
    expect(stopCalls).toBe(1)
    h.releaseSuspend()
    await lockP
    expect(h.ctrl.isUnlocked()).toBe(false)
  })

  // Each surface refuses with its module's EXACT sentence (the shared "Workspace is locked." prefix cannot tell
  // them apart), and the harm an admitted call would cause never happens. Two guards stop a doc task (the IPC's and
  // DocTaskManager's own); ipc-lock-coverage's locking pass isolates the IPC one.
  it.each<[string, string, Surface]>([
    ['startDocTask("translation")', 'no sidecar respawn (the IPC guard or the manager guard)', SURFACES.startDocTask],
    ['translateStart', 'no sidecar respawn', SURFACES.translateStart],
    ['imageAnalyze', 'no vision runtime is built', SURFACES.imageAnalyze],
    ['importDocuments', 'no document row is queued', SURFACES.importDocuments]
  ])('refuses %s while the lock teardown is parked — %s', async (_surface, _harm, surface) => {
    const h = await harness()
    const expectUntouched = surface.untouched(h)
    const { lockP } = await parkedLock(h)

    await expect(surface.call(h)).rejects.toMatchObject({ message: t('en', surface.lockedCopy) })
    // Teeth: give the queue/pump a bounded budget to prove nothing reached the sidecar or the store.
    for (let i = 0; i < 20; i++) await tick()
    expectUntouched()

    h.releaseSuspend()
    await lockP
    expect(h.ctrl.isUnlocked()).toBe(false)
  })

  // D24 + AUD-02: a password change re-wraps the descriptor (and on a v1 vault re-encrypts every `.enc` sidecar),
  // which must never interleave with the lock's own re-encrypt of the working DB. `isUnlocked()` stays true for the
  // whole teardown, so only the latch refuses the change here.
  it('refuses changeWorkspacePassword while the lock teardown is parked — the descriptor is untouched', async () => {
    const h = await harness()
    const descriptorBefore = readFileSync(h.vp.descriptorPath)
    const { lockP } = await parkedLock(h)

    const { result } = await invoke(handlers, IPC.changeWorkspacePassword, 'right-password', 'next-password-1')
    expect(result).toEqual({ ok: false, reason: 'refused', message: t('en', 'main.workspace.unlockBeforeChange') })
    expect(readFileSync(h.vp.descriptorPath).equals(descriptorBefore)).toBe(true)

    h.releaseSuspend()
    await lockP
    expect(h.ctrl.isUnlocked()).toBe(false)
    // Nothing was re-wrapped: the OLD password still opens the vault.
    expect(h.ctrl.unlock('right-password').state).toBe('unlocked')
  })

  // #274: the import walk is asynchronous, so a lock can now land WHILE a dropped folder is being
  // walked. The import must then fail without touching the workspace: the unlock gate is re-checked
  // after the walk (no row is queued into the closing DB) and the document-work lease is taken only
  // after it — so nothing stays held, and a password change after the next unlock is not refused
  // as "documents are still being imported". Real encrypted vault, real controller, real handlers.
  it('a lock landing mid-walk fails the import cleanly — no row queued, no lease held (#274)', async () => {
    const h = await harness()
    const before = documentCount(h)
    const probe = `probe-${Math.random().toString(36).slice(2)}`
    const folder = join(h.ctx.paths.rootPath, `${probe}-folder`)
    mkdirSync(folder)
    writeFileSync(join(folder, 'dropped.txt'), 'some text to import', 'utf8')
    let release!: () => void
    walkGate.probe = probe
    walkGate.gate = new Promise<void>((r) => (release = r))

    // Admitted (the workspace is unlocked and idle) — then parked inside the folder's readdir.
    const importP = invoke(handlers, IPC.importDocuments, [folder])
    const { lockP } = await parkedLock(h)
    release()
    await expect(importP).rejects.toThrow(/Workspace is locked\./)
    for (let i = 0; i < 20; i++) await tick()
    // The DB is still open here (the teardown is parked): no row was queued by the aborted import.
    expect(documentCount(h)).toBe(before)

    h.releaseSuspend()
    await lockP
    expect(h.ctrl.isUnlocked()).toBe(false)
    // No lease was left held across the lock: a password change on the re-unlocked vault would be
    // refused with the "still being imported" VaultBusyError while one is live.
    h.ctrl.unlock('right-password')
    expect(() => h.ctrl.changePassword('right-password', 'next-password', FAST_KDF)).not.toThrow()
  })

  // The latch must not outlive a FAILED lock. The re-encrypt realistically fails on ENOSPC (during
  // a lock the plaintext DB + the old `.enc` + the new `.enc.tmp` coexist, so each lock needs
  // ~DB-size free space on a nearly-full stick). The controller then restores itself to a
  // consistently UNLOCKED state — plaintext DB re-opened, key kept for the retry — so the session
  // must keep working; a latch left armed there would refuse every content surface for the rest of
  // the session with the workspace wide open and no recovery short of a relaunch.
  //
  // #344 (the owner's T19 leg (vii) on the real K: drive): the teardown stops EVERY sidecar before
  // the vault re-encrypts, and a failed lock never reaches the post-unlock seam that brings the two
  // EAGER ones back — the chat runtime (`runtime.stop()`) and an opted-in local API
  // (`localApi.stop()`). The latch disarmed and every content surface admitted work again, but the
  // next question met `assertChatStreamReady`'s "No AI model is running" until the user re-started
  // the model by hand. Everything else the teardown suspended restarts lazily on its next use (the
  // #301 P3b/P5 non-latching pattern); these two need the restart re-run.
  //
  // Real vault, real handler, the real failure seam (the controller's own `encryptFileImpl`), the
  // REAL `RuntimeManager` lifecycle and the real `startModelRuntime` install gate (the owner's model
  // resolves to the mock fallback in a dev context, so no weights are needed); the ask goes through
  // the real chat IPC. The oracle is the RESULT — an assistant reply after the failed lock, the local
  // API running again — never a call count; the wait is bounded, never a fixed sleep. Reverting the
  // two re-arm lines in the lock handler's catch turns this red at the second ask (verified by hand
  // before the fix landed).
  it('a FAILED lock re-arms the chat engine and the local API — an ask through the chat path answers again, in the SAME session (#344)', async () => {
    const runtime = new RuntimeManager((opts) => createMockRuntime(opts))
    // A state-holding local-API stand-in: `stop()` is the teardown's call, `applySettings` the
    // post-unlock seam's — exactly the two the real server exposes to the lock lifecycle.
    let apiRunning = false
    const localApi = {
      stop: async () => {
        apiRunning = false
      },
      applySettings: async (next: { shouldRun: boolean }) => {
        apiRunning = next.shouldRun
      }
    } as unknown as LocalApiServer
    const h = await harness({ failReEncrypt: true, chatEngine: { runtime, localApi } })
    const modelId = 'gemma4-e2b-it-qat-q4'
    updateSettings(h.ctrl.requireDb(), { activeModelId: modelId, autoStartActiveModel: true, localApiEnabled: true })

    // A session in use: the model up through the real start path, the API on, one answer given.
    await startModelRuntime(h.ctx, modelId)
    await localApi.applySettings({ shouldRun: true })
    expect(runtime.activeModelId()).toBe(modelId)
    const conv = createConversation(h.ctrl.requireDb(), {})
    const first = (await invoke(handlers, IPC.sendChatMessage, conv.id, 'before the lock')).result as Message
    expect(first.role).toBe('assistant')
    const epochBefore = h.ctrl.unlockEpoch()

    // The lock runs its whole teardown — the runtime and the API are stopped — then fails at the
    // re-encrypt and rejects with the friendly copy, exactly (never the raw ENOSPC appended to it);
    // the workspace is genuinely open again.
    await expect(invoke(handlers, IPC.lockWorkspace)).rejects.toMatchObject({
      message: t('en', 'main.workspace.lockFailed')
    })
    expect(h.ctrl.isUnlocked()).toBe(true)
    expect(h.ctrl.isLocking()).toBe(false)
    expect(workspaceAdmitsWork(h.ctrl)).toBe(true)

    // The re-arm is the post-unlock restart, fire-and-forget: the model comes back in the
    // background (the mock start is quick; a real one takes the load window, which is why the
    // Chat screen keeps polling `runtime:status` until it flips), the API at once.
    await until(() => runtime.activeModelId() === modelId, 'the chat runtime back up after the failed lock')
    expect(apiRunning).toBe(true)
    // …in the SAME session: no new unlock epoch — a failed lock is not an unlock.
    expect(h.ctrl.unlockEpoch()).toBe(epochBefore)

    // The property that matters, driven through the real chat path: the next question answers.
    const second = (await invoke(handlers, IPC.sendChatMessage, conv.id, 'after the failed lock')).result as Message
    expect(second.role).toBe('assistant')
    expect(second.content).toContain('after the failed lock')
    expect(listMessages(h.ctrl.requireDb(), conv.id).map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant'
    ])
    await runtime.stop()
  })

  // A throw ANYWHERE between arming the latch and `lock()` must disarm it too. Arming a latch
  // ahead of multi-second work introduces a failure mode the pre-latch code did not have: the
  // workspace stays UNLOCKED (DB open, key live) while every guard reports locked, and `unlock()`
  // cannot rescue it — it early-returns on an already-unlocked controller before it can start a
  // new session. The teardown boundaries are all async today, so this drives the one shape that
  // still escapes: a boundary that throws SYNCHRONOUSLY while the `allSettled` array is being
  // built, before `allSettled` can swallow anything.
  it('a synchronous throw mid-teardown still disarms the latch (structural, not per-boundary)', async () => {
    const h = await harness({ suspendThrowsSync: true })

    await expect(invoke(handlers, IPC.lockWorkspace)).rejects.toThrow(/blew up synchronously/)
    // The workspace never locked — and must not be stranded behind an armed latch.
    expect(h.ctrl.isUnlocked()).toBe(true)
    expect(h.ctrl.isLocking()).toBe(false)
    expect(workspaceAdmitsWork(h.ctrl)).toBe(true)

    const { result } = await invoke(handlers, IPC.startDocTask, {
      kind: 'translation',
      documentIds: [h.documentId],
      params: { sourceLang: 'en', targetLang: 'de' }
    })
    expect(result).toMatchObject({ jobId: expect.any(String) })
    h.ctx.docTasks?.cancelAllDocTasks()
    await h.ctx.docTasks?.awaitActiveTaskSettled()
  })

  // #855: a working file overwritten in place (#208's noise) or gone leaves nothing newer than `.enc`,
  // so the lock FINISHES at the last good snapshot. Before, the controller kept a closed handle and
  // threw: the handler read `isUnlocked()` as "open again", disarmed the latch, restarted the
  // eager sidecars against a database no call could use, and answered "free some space", while
  // every further "Lock now" was refused and the key stayed in memory until quit. The armed latch
  // is the observable that the handler did not take that path (its first act there is the disarm).
  it('a lock whose working file is no longer a database finishes: locked with the notice, the latch armed, and the same session unlocks again (#855)', async () => {
    const h = await harness()
    h.releaseSuspend() // run the teardown straight through
    // Checkpointed first, so the lock's own checkpoint has no page to write back over the noise.
    h.ctrl.requireDb().exec('PRAGMA wal_checkpoint(TRUNCATE);')
    const size = statSync(h.vp.dbPath).size
    const fd = openSync(h.vp.dbPath, 'r+')
    try {
      writeSync(fd, randomBytes(size), 0, size, 0)
    } finally {
      closeSync(fd)
    }

    const { result } = await invoke(handlers, IPC.lockWorkspace)
    expect(result).toMatchObject({ state: 'locked', lockNotice: 'working_copy_lost' })
    expect(h.ctrl.isUnlocked()).toBe(false)
    expect(h.ctrl.isLocking()).toBe(true)
    expect(workspaceAdmitsWork(h.ctrl)).toBe(false)

    const unlocked = await invoke(handlers, IPC.unlockWorkspace, 'right-password')
    expect(unlocked.result).toMatchObject({ ok: true, state: { state: 'unlocked' } })
    expect(unlocked.result).not.toHaveProperty('state.lockNotice')
    expect(h.ctrl.isLocking()).toBe(false)
  })

  // An `unlockWorkspace` landing mid-teardown must NOT disarm the latch: `unlock()` early-returns
  // on an already-unlocked controller, deliberately before it can start a new session. Pinning it
  // here so the ordering stays an intentional guarantee rather than an accident.
  it('an unlock landing mid-teardown cannot re-open the admission window', async () => {
    const h = await harness()
    const { lockP } = await parkedLock(h)

    const { result } = await invoke(handlers, IPC.unlockWorkspace, 'right-password')
    expect(result).toMatchObject({ ok: true }) // already unlocked → a no-op success
    expect(h.ctrl.isLocking()).toBe(true) // …but the latch is untouched
    // The IPC answers an open workspace before it reaches the controller (#858), so hold the
    // controller's own early return to the same contract: a direct unlock keeps the latch and the epoch.
    const epoch = h.ctrl.unlockEpoch()
    expect(h.ctrl.unlock('right-password').state).toBe('unlocked')
    expect(h.ctrl.isLocking()).toBe(true)
    expect(h.ctrl.unlockEpoch()).toBe(epoch)
    await expect(
      invoke(handlers, IPC.startDocTask, {
        kind: 'translation',
        documentIds: [h.documentId],
        params: { sourceLang: 'en', targetLang: 'de' }
      })
    ).rejects.toThrow(/Workspace is locked\./)

    h.releaseSuspend()
    await lockP
    expect(h.ctrl.isUnlocked()).toBe(false)
  })

  // A `plaintext_dev` workspace has no vault to re-encrypt, so `lock()` is a deliberate no-op and
  // the DB stays open. The latch must NOT survive that: only an unlock clears it, and a plaintext
  // workspace never unlocks again — a "Lock now" there would otherwise refuse every content
  // surface for the rest of the session with nothing able to undo it.
  it('does not leave a plaintext_dev workspace latched after its no-op lock', async () => {
    const ctrl = new WorkspaceController(freshVaultPaths('lockrace-plain'), DEFAULT_POLICY, true) // dev → opens at init()
    ctrl.init()
    expect(ctrl.isUnlocked()).toBe(true)
    registerWorkspaceIpc(workspaceIpcCtx(ctrl))

    const { result } = await invoke(handlers, IPC.lockWorkspace)
    expect(result).toMatchObject({ state: 'unlocked', mode: 'plaintext_dev' })
    expect(ctrl.isLocking()).toBe(false)
    expect(workspaceAdmitsWork(ctrl)).toBe(true)
  })

  // A COMPLETED lock deliberately leaves the latch armed (isUnlocked() already reports locked);
  // the NEXT unlock is what clears it, so the workspace is fully usable again afterwards.
  it('clears the latch on the next unlock (a locked-then-unlocked session admits work again)', async () => {
    const h = await harness()
    const epochBefore = h.ctrl.unlockEpoch()
    const { lockP } = await parkedLock(h)
    h.releaseSuspend()
    await lockP
    expect(h.ctrl.isUnlocked()).toBe(false)
    expect(h.ctrl.isLocking()).toBe(true) // armed until the next unlock

    h.ctrl.unlock('right-password')
    expect(h.ctrl.isUnlocked()).toBe(true)
    expect(h.ctrl.isLocking()).toBe(false)
    // The unlock also starts a NEW session epoch, which is what invalidates a stale model start
    // whose multi-GB weight hash spanned the whole lock → unlock cycle (AUD-03).
    expect(h.ctrl.unlockEpoch()).toBe(epochBefore + 1)
  })
})

// The QUIT teardown opens the same admission window as the lock: the DB stays open while it
// awaits the sidecar stops, the stream settles and the doc-task settle — up to ~10 s before
// `app.exit(0)`. Most sidecars are safe there because quit uses the permanently-latching `stop()`
// where lock uses the non-latching `suspend()`, so an admitted call fails at `ensureStarted`
// rather than respawning. Two are not, and are covered here. `performShutdown` arms the latch as its
// first act; these rows are that arm's only proof (shutdown.test.ts's stand-in `beginLock` is a no-op;
// that file pins emergencyLock's arm).
describe('admission during the QUIT teardown (AUD-02)', () => {
  /** Park `performShutdown` inside its awaited sidecar-stop window (wrapped — see `parkedLock`). */
  async function parkedQuit(h: Harness): Promise<{ quitP: Promise<void> }> {
    const quitP = performShutdown(h.ctx, quitDeps)
    await until(() => h.suspendEntered(), 'the quit teardown reaching the gated sidecar stop')
    expect(h.ctrl.isUnlocked()).toBe(true) // the vault has not re-encrypted yet
    return { quitP }
  }

  // - Vision: VisionService rebuilds its runtime per analyze and clears its own `tearingDown` flag in
  //   `stop()`'s `finally`, so the moment quit's `vision.stop()` resolves inside the `allSettled`
  //   an admitted analyze builds a FRESH ~4.6 GB llama-server — which then orphans at
  //   `app.exit(0)`, holding a loopback port and GBs of RAM.
  // - Import: an import admitted during quit decrypts a document to a plaintext transient; `app.exit(0)`
  //   landing between that write and the `finally` that shreds it strands plaintext on the drive
  //   until the next launch's crash sweep.
  it.each<[string, string, Surface]>([
    ['imageAnalyze', 'no fresh vision sidecar to orphan at app.exit', SURFACES.imageAnalyze],
    ['importDocuments', 'no plaintext transient stranded by app.exit', SURFACES.importDocuments]
  ])('refuses %s — %s', async (_surface, _harm, surface) => {
    const h = await harness()
    const expectUntouched = surface.untouched(h)
    const { quitP } = await parkedQuit(h)

    await expect(surface.call(h)).rejects.toMatchObject({ message: t('en', surface.lockedCopy) })
    for (let i = 0; i < 20; i++) await tick()
    expectUntouched()

    h.releaseSuspend()
    await quitP
    expect(h.ctrl.isUnlocked()).toBe(false)
  })
})

// ---- #237 — plaintext operations already IN FLIGHT at lock/quit ------------------
//
// A preview of an encrypted stored copy decrypts it to a `.parse-preview-<uuid><ext>` transient
// and shreds it only in its own `finally`. Lock and quit awaited chat streams, doc tasks and the
// sidecar stops but held no handle on that work: they reported `locked` / resolved (with
// `app.exit(0)` next) while the parse was still running and the decrypted file sat on the drive,
// and the preview then delivered its text across IPC after the lock. Now every such operation
// registers with `ctx.plaintextOps`; lock and quit abort the registry, await its settle within
// the task-settle bound, and shred whatever is still registered before the vault re-encrypts.
//
// The parked document is a photo with a gated OCR engine — there is no parser-injection seam for
// pdf/docx. Two engine flavours: one that honours the abort signal (the photo and audio parsers
// forward it) and one that ignores it, modelling pdfjs/mammoth. For the latter the transient is
// shredded under the parser at the settle bound (sweep-bounded) and the preview handler's
// admission re-check refuses the text afterwards. The real tesseract `suspend()` would also
// terminate its worker mid-recognition; the fake's no-op `suspend()`/`stop()` remove that partial
// mitigation so the photo stands in for the parsers that have none. The transient lands under
// `documents/` (the photo is a stored document), so that is the directory the name sweeps read.
//
// Does not prove: that quit residue survives a real process exit (asserted at `performShutdown`
// resolution, the instant `app.exit(0)` would run), nor pdf/docx parses themselves.

interface GatedOcrEngine extends OcrEngine {
  /** Park the NEXT recognition until `release()` (or its abort signal, when honoured). */
  parkNext(): void
  release(): void
  entered(): boolean
  abortSeen(): boolean
}

function gatedOcrEngine(opts: { honoursSignal: boolean }): GatedOcrEngine {
  let park = false
  let entered = false
  let abortSeen = false
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  return {
    id: 'gated-ocr',
    languages: ['eng'],
    recognize: async (_image, o) => {
      if (!park) return { text: 'SECRET PLAINTEXT', confidence: 90 }
      park = false
      entered = true
      if (opts.honoursSignal) {
        await new Promise<void>((resolve, reject) => {
          const onAbort = (): void => {
            abortSeen = true
            reject(new Error('recognition aborted'))
          }
          if (o?.signal?.aborted) {
            onAbort()
            return
          }
          o?.signal?.addEventListener('abort', onAbort, { once: true })
          void gate.then(() => {
            o?.signal?.removeEventListener('abort', onAbort)
            resolve()
          })
        })
      } else {
        o?.signal?.addEventListener(
          'abort',
          () => {
            abortSeen = true
          },
          { once: true }
        )
        await gate
      }
      return { text: 'SECRET PLAINTEXT', confidence: 90 }
    },
    availability: () => 'available',
    probe: async () => true,
    suspend: async () => {},
    stop: async () => {},
    parkNext: () => {
      park = true
    },
    release: () => release(),
    entered: () => entered,
    abortSeen: () => abortSeen
  }
}

/** Every decrypted-transient name under `dir` — the same patterns the startup crash sweep uses. */
function transientNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((n) => n.includes('.parse') || n.endsWith('.tmp'))
    .sort()
}

/** The encrypted stored copies under `dir` — what the sweep must never touch. */
function storedCopies(dir: string): string[] {
  return readdirSync(dir)
    .filter((n) => n.endsWith('.enc'))
    .sort()
}

/** Park a preview of the harness photo on the gated engine, transient on disk. */
async function parkedPreview(
  h: Harness,
  ocr: GatedOcrEngine
): Promise<{ previewP: Promise<{ result: unknown }>; docs: string }> {
  const docs = documentsDir(h.ctx.paths.workspacePath)
  ocr.parkNext()
  const previewP = invoke(handlers, IPC.previewDocument, h.photoId)
  previewP.catch(() => undefined) // asserted later; never an unhandled rejection meanwhile
  // A real async decrypt + row read precede the park — a generous bound for a starved runner, still
  // under the local testTimeout so a park that never happens names itself.
  await until(() => ocr.entered(), 'the preview parking in the gated OCR engine', 10_000)
  const during = transientNames(docs)
  expect(during).toHaveLength(1)
  expect(during[0]).toMatch(/\.parse-preview-/)
  return { previewP, docs }
}

describe('plaintext operations across the lock boundary (#237)', () => {
  // The WAIT for the parser's unwind is the next row's proof: this parser honours the abort and unwinds during the
  // teardown's earlier awaits, so the settle finds nothing left to wait for.
  it('lock aborts a parked preview and reports locked with no transient on the drive', async () => {
    const ocr = gatedOcrEngine({ honoursSignal: true })
    const h = await harness({ ocrEngine: ocr })
    h.releaseSuspend() // the sidecar gate is not the subject here
    const { previewP, docs } = await parkedPreview(h, ocr)
    const storedBefore = storedCopies(docs)
    expect(storedBefore).toHaveLength(2) // the text document + the photo

    const { result } = await invoke(handlers, IPC.lockWorkspace)
    expect(result).toMatchObject({ state: 'locked' })
    expect(h.ctrl.isUnlocked()).toBe(false)
    // At the instant lock reported locked: nothing decrypted is left under documents/
    // (a name sweep, not the registry's view of itself).
    expect(transientNames(docs)).toEqual([])
    // …and the stored copies beside the transient were never touched.
    expect(storedCopies(docs)).toEqual(storedBefore)
    // The abort reached the parser — nothing had to release it.
    expect(ocr.abortSeen()).toBe(true)
    // The preview REJECTS with the locked copy; it never delivers text after the lock.
    await expect(previewP).rejects.toThrow(t('en', 'main.docs.locked'))
  })

  it('lock waits for a parser that ignores the abort until it unwinds — the settle, not merely the bound', async () => {
    const ocr = gatedOcrEngine({ honoursSignal: false })
    // The production bound (5 s `LOCK_TASK_SETTLE_TIMEOUT_MS`) is in force; the release below must
    // be what lets the lock through, and the registry's OWN settle verdict says which it was (#389).
    const h = await harness({ ocrEngine: ocr })
    h.releaseSuspend()
    const { previewP, docs } = await parkedPreview(h, ocr)

    let lockSettled = false
    const lockP = invoke(handlers, IPC.lockWorkspace).finally(() => {
      lockSettled = true
    })
    lockP.catch(() => undefined)
    // Gate on the teardown actually reaching the plaintext settle — the window under test — rather
    // than assuming a fixed drain got there. The bound (3 s locally, widened on CI) is deliberate: a
    // longer one would outlast the testTimeout, so a settle that is never entered would report a
    // vitest timeout instead of naming itself.
    await until(() => h.settleEntered(), 'the lock reaching the plaintext-operation settle', 3_000)
    // A SHORT drain over real time: it observes that the lock does not return on its own, and that
    // nothing settled early, while the parser is parked. Ten ticks is ~3 % of the bound on a slow
    // Windows runner, where the old 50-tick drain burned ~15 % of it (≈777 ms) inside the very
    // window it then measured (#389).
    for (let i = 0; i < 10; i++) await tick()
    expect(lockSettled).toBe(false)
    expect(h.ctrl.isUnlocked()).toBe(true)
    expect(ocr.abortSeen()).toBe(true) // it was asked to stop; it just cannot

    ocr.release()
    const { result } = await lockP
    expect(result).toMatchObject({ state: 'locked' })
    // The parked preview's operation was LIVE when the settle was entered, so the verdict below was
    // earned: `awaitSettled` returns `true` at once for an empty registry, which would make the
    // proof vacuous.
    expect(h.settleLive()).toEqual([1])
    // THE proof, and the whole claim: the registry's own verdict for that settle. `true` = every
    // live plaintext operation released inside the bound — the RELEASE let the lock through. Had the
    // bound won it would read `false`, as the sweep-bounded sibling below asserts.
    // No wall clock stands beside it ON PURPOSE. The release→locked interval is not microtask hops:
    // it contains the parser's own transient shred (overwrite + `fsyncSync` + `rmSync`) and then the
    // whole vault re-encrypt (`wal_checkpoint(TRUNCATE)`, close, scrypt + AES, another fsync-ing
    // shred) — real synchronous disk I/O whose duration is the runner's, not ours. Reconstructing
    // the 5132 ms CI failure of the old assertion puts that tail at ~4.3 s, so any bound here would
    // just reintroduce the flake class. "Never returned" is already covered by vitest's own
    // `testTimeout`.
    expect(h.settleOutcomes()).toEqual([true])
    expect(transientNames(docs)).toEqual([])
    // The parser finished with text in hand — the handler's admission re-check refuses it.
    await expect(previewP).rejects.toThrow(t('en', 'main.docs.locked'))
  })

  it('a parser that ignores the abort is sweep-bounded: locked at the bound, its transient shredded under it', async () => {
    const ocr = gatedOcrEngine({ honoursSignal: false })
    const h = await harness({ ocrEngine: ocr, settleBoundMs: 100 })
    h.releaseSuspend()
    const { previewP, docs } = await parkedPreview(h, ocr)
    const storedBefore = storedCopies(docs)

    const { result } = await invoke(handlers, IPC.lockWorkspace)
    expect(result).toMatchObject({ state: 'locked' })
    expect(h.ctrl.isUnlocked()).toBe(false)
    expect(transientNames(docs)).toEqual([])
    expect(storedCopies(docs)).toEqual(storedBefore)
    // The negative control for the proof above: here the BOUND won, and the registry says so (#389).
    expect(h.settleOutcomes()).toEqual([false])

    // Nothing released the parser: the lock went on at the bound. Let it finish now.
    ocr.release()
    await expect(previewP).rejects.toThrow(t('en', 'main.docs.locked'))
    expect(transientNames(docs)).toEqual([]) // its own finally found nothing left to shred
  })
})

describe('plaintext operations across the QUIT boundary (#237)', () => {
  // As on the lock path, this parser honours the abort. The quit path waits on its own settle call
  // (shutdown.ts `awaitPlaintextOpsSettled`), which the lock-path rows never run: its proof is
  // tests/unit/shutdown.test.ts "aborts, settles and sweeps the plaintext operations — abort before the
  // sidecars, sweep before lock (#237)" (settle before the sweep, by call order), plus the next row's
  // settle-outcome count.
  it('performShutdown aborts a parked preview — no transient left for app.exit', async () => {
    const ocr = gatedOcrEngine({ honoursSignal: true })
    const h = await harness({ ocrEngine: ocr })
    h.releaseSuspend()
    const { previewP, docs } = await parkedPreview(h, ocr)
    const storedBefore = storedCopies(docs)

    await performShutdown(h.ctx, quitDeps)
    // The instant `app.exit(0)` would run:
    expect(h.ctrl.isUnlocked()).toBe(false)
    expect(transientNames(docs)).toEqual([])
    expect(storedCopies(docs)).toEqual(storedBefore)
    expect(ocr.abortSeen()).toBe(true)
    await expect(previewP).rejects.toThrow(t('en', 'main.docs.locked'))
  })

  it('a parser that ignores the abort is sweep-bounded on quit too', async () => {
    const ocr = gatedOcrEngine({ honoursSignal: false })
    const h = await harness({ ocrEngine: ocr, settleBoundMs: 100 })
    h.releaseSuspend()
    const { previewP, docs } = await parkedPreview(h, ocr)
    const storedBefore = storedCopies(docs)

    await performShutdown(h.ctx, quitDeps)
    expect(h.ctrl.isUnlocked()).toBe(false)
    expect(transientNames(docs)).toEqual([])
    expect(storedCopies(docs)).toEqual(storedBefore)
    // The negative control on the quit path too: `performShutdown` settles once, and the BOUND won.
    expect(h.settleOutcomes()).toEqual([false])

    ocr.release()
    await expect(previewP).rejects.toThrow(t('en', 'main.docs.locked'))
    // The reproduction's post-quit self-heal check, carried: the parser's own shred finds nothing.
    await until(() => transientNames(docs).length === 0, "the parser's own finally leaving nothing to shred")
  })
})
