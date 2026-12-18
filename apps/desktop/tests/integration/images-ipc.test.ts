import { describe, it, expect, vi, beforeEach } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// IPC-layer tests for registerImagesIpc (image-understanding plan §9/§17): the images:*
// handlers return the right DTOs, an unknown jobId is a terminal failed, a second analyze is
// busy-REJECTED (not queued), validation rejects bad input with a code, and readBytes
// re-validates the extension + byte cap in MAIN (SEC-3). No real binary/model is involved.

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
const dialogState = vi.hoisted(() => ({ result: { canceled: true, filePaths: [] as string[] } }))
// PERF-1: wrap fs/promises `open` so a test can observe that the readBytes handler CLOSES the
// FileHandle on every path (incl. the over-cap reject). `vi.spyOn` on a Node-builtin named import is
// not reliably intercepted by the SUT, so we mock the module (delegating everything to the real impl;
// only the returned handle's close is counted). `fhState.closes` is reset per relevant test.
const fhState = vi.hoisted(() => ({ closes: 0 }))
vi.mock('node:fs/promises', async (importActual) => {
  const actual = await importActual<typeof import('node:fs/promises')>()
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const fh = await actual.open(...args)
      const realClose = fh.close.bind(fh)
      fh.close = async (): Promise<void> => {
        fhState.closes += 1
        return realClose()
      }
      return fh
    }
  }
})
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showOpenDialog: async () => dialogState.result }
}))

import { registerImagesIpc } from '../../src/main/ipc/registerImagesIpc'
import { tMain } from '../../src/main/services/i18n'
import { VisionService, type VisionAnalyzer } from '../../src/main/services/vision'
import { VISION_MAX_IMAGE_BYTES } from '../../src/main/services/vision/limits'
import { IPC, STREAM } from '../../src/shared/ipc'
import type {
  ImageAnalyzeRequest,
  ImageJob,
  ImageSessionDetail,
  ImageSessionSummary,
  VisionStatus
} from '../../src/shared/types'
import type { AppContext } from '../../src/main/services/context'
import { openDatabase, type Db } from '../../src/main/services/db'
import { VaultBusyError } from '../../src/main/services/workspace-vault'
import { testCipher } from '../helpers/test-cipher'
import { ANY_SENDER, invoke, invokeWithEvent, makeEvent, type FakeIpcEvent, type IpcHandlers } from '../helpers/ipc'
import { until, untilValue } from '../helpers/hang-budget'
import { pngHeader } from '../helpers/image-fixtures'
import { workspaceStandIn } from '../helpers/workspace-stand-in'
import { NO_MANIFEST_SOURCES } from '../helpers/manifest-sources'

const handlers = ipcState.handlers as unknown as IpcHandlers

function ctxFor(rootPath: string): AppContext {
  return {
    trustedSenders: ANY_SENDER,
    paths: { rootPath },
    manifestSources: NO_MANIFEST_SOURCES,
    isDev: false,
    workspace: workspaceStandIn()
  } as unknown as AppContext
}

const AVAILABLE: VisionStatus = {
  available: true,
  modelId: 'vlm',
  modelDisplayName: 'Test VLM'
}

/** A controllable fake analyzer: streams one token, then resolves with `answer` when released. */
function gatedAnalyzer(answer = 'a local answer'): {
  analyzer: VisionAnalyzer
  release: () => void
  calls: number
} {
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  let calls = 0
  return {
    release,
    get calls() {
      return calls
    },
    analyzer: {
      async analyze(opts) {
        calls++
        opts.onToken?.('tok ')
        await gate
        return answer
      }
    }
  }
}

/** An ungated analyzer that streams one token and resolves immediately (no release needed). */
function immediateAnalyzer(answer = 'a local answer'): VisionAnalyzer {
  return {
    async analyze(opts) {
      opts.onToken?.('tok ')
      return answer
    }
  }
}

/** The analyze service for tests that drive only the picker / readBytes handlers (it is never called). */
const idleVision = (): VisionService =>
  new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => immediateAnalyzer(), isWorkspaceLocking: () => false, checkModel: async () => 'ok' })

const goodReq = (): ImageAnalyzeRequest => ({
  imageBytes: pngHeader(2, 2),
  mimeType: 'image/png',
  question: 'What is in this image?'
})

async function waitForTerminal(jobId: string): Promise<ImageJob> {
  return untilValue(async () => {
    const job = (await invoke(handlers, IPC.imageGetJob, jobId)).result as ImageJob
    return job.state === 'done' || job.state === 'failed' || job.state === 'cancelled' ? job : undefined
  }, 'the analyze job reaching a terminal state')
}

// F-12 (audit 2026-07-16): history persistence is now ASYNC and the done EVENT is streamed only AFTER
// createImageSession/addImageTurn complete (so sessionId still rides it). The job STATE flips to 'done'
// a step earlier (in the service, before emit.done), so `waitForTerminal` alone can return before the
// session/turn/stored image exist. Wait for the streamed terminal (imgDone/imgError) — the renderer's
// real signal — which guarantees persistence is done. Returns the streamed job payload.
async function waitForImgSend(event: FakeIpcEvent, jobId: string): Promise<ImageJob> {
  const call = await untilValue(
    () =>
      event.sender.send.mock.calls.find(
        (c: unknown[]) => c[0] === STREAM.imgDone(jobId) || c[0] === STREAM.imgError(jobId)
      ),
    'the analyze job streaming a terminal event'
  )
  return call[1] as ImageJob
}

beforeEach(() => {
  ipcState.handlers.clear()
  dialogState.result = { canceled: true, filePaths: [] }
})

describe('registerImagesIpc — analyze job contract', () => {
  it('analyze returns an initial queued job and streams to done with the answer', async () => {
    const { analyzer, release } = gatedAnalyzer('the answer')
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => analyzer, isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    registerImagesIpc(ctxFor(mkdtempSync(join(tmpdir(), 'hr-img-'))), service)

    const event = makeEvent()
    const initial = (await invokeWithEvent(handlers, IPC.imageAnalyze, event, goodReq())) as ImageJob
    expect(initial.state).toBe('queued')
    expect(typeof initial.jobId).toBe('string')

    release()
    const done = await waitForTerminal(initial.jobId)
    expect(done.state).toBe('done')
    expect(done.answer).toBe('the answer')
    // The streamed token reached the renderer on the per-job channel.
    expect(event.sender.send).toHaveBeenCalledWith(STREAM.imgToken(initial.jobId), 'tok ')
    expect(event.sender.send).toHaveBeenCalledWith(
      STREAM.imgDone(initial.jobId),
      expect.objectContaining({ state: 'done' })
    )
  })

  it('busy-REJECTS a second analyze while one is in flight (never queued)', async () => {
    const { analyzer, release } = gatedAnalyzer()
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => analyzer, isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    registerImagesIpc(ctxFor(mkdtempSync(join(tmpdir(), 'hr-img-'))), service)

    const first = (await invoke(handlers, IPC.imageAnalyze, goodReq())).result as ImageJob
    expect(first.state).toBe('queued')
    const second = (await invoke(handlers, IPC.imageAnalyze, goodReq())).result as ImageJob
    expect(second.state).toBe('failed')
    expect(second.error).toBe('busy')

    // After the first finishes the slot frees and a new analyze is accepted again.
    release()
    await waitForTerminal(first.jobId)
    const third = (await invoke(handlers, IPC.imageAnalyze, goodReq())).result as ImageJob
    expect(third.state).toBe('queued')
  })

  it('getJob on an unknown jobId is a terminal failed', async () => {
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => gatedAnalyzer().analyzer, isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    registerImagesIpc(ctxFor(mkdtempSync(join(tmpdir(), 'hr-img-'))), service)
    const job = (await invoke(handlers, IPC.imageGetJob, 'no-such-job')).result as ImageJob
    expect(job.state).toBe('failed')
    expect(job.jobId).toBe('no-such-job')
  })

  it('rejects a WEBP request with unsupportedType — the analyze accept set stays PNG/JPEG (#124)', async () => {
    const { analyzer } = gatedAnalyzer()
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => analyzer, isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    registerImagesIpc(ctxFor(mkdtempSync(join(tmpdir(), 'hr-img-'))), service)
    const bad = (await invoke(handlers, IPC.imageAnalyze, { ...goodReq(), mimeType: 'image/webp' }))
      .result as ImageJob
    expect(bad.state).toBe('failed')
    expect(bad.error).toBe('unsupportedType')
  })

  it('fails the job with runtimeFailed when vision is unavailable (no fabricated answer)', async () => {
    const service = new VisionService({
      isWorkspaceLocking: () => false,
      checkModel: async () => 'ok',
      getStatus: async () => ({ available: false, reason: 'no-model' }),
      createRuntime: () => {
        throw new Error('should not build a runtime when unavailable')
      }
    })
    registerImagesIpc(ctxFor(mkdtempSync(join(tmpdir(), 'hr-img-'))), service)
    const job = (await invoke(handlers, IPC.imageAnalyze, goodReq())).result as ImageJob
    const terminal = await waitForTerminal(job.jobId)
    expect(terminal.state).toBe('failed')
    expect(terminal.error).toBe('runtimeFailed')
  })

  it('cancel marks an in-flight job cancelled', async () => {
    const { analyzer } = gatedAnalyzer()
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => analyzer, isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    registerImagesIpc(ctxFor(mkdtempSync(join(tmpdir(), 'hr-img-'))), service)
    const job = (await invoke(handlers, IPC.imageAnalyze, goodReq())).result as ImageJob
    const cancelled = (await invoke(handlers, IPC.imageCancel, job.jobId)).result as ImageJob
    expect(cancelled.state).toBe('cancelled')
  })

  // V4 lock/quit teardown mechanism: service.stop() aborts any in-flight job AND tears the
  // runtime down so a fresh analyze cold-starts. Since vuln-scan-2026-06-21 it ALSO purges the
  // job map (no answer residue survives lock), so a job is no longer queryable after stop().
  // This is exactly what registerWorkspaceIpc (lock) + will-quit call.
  it('stop() aborts the in-flight job, tears down the runtime, and purges the job map (lock/quit path)', async () => {
    let runtimeStopped = false
    let sawSignal: AbortSignal | undefined
    const analyzer = {
      async analyze(opts: { signal?: AbortSignal }) {
        sawSignal = opts.signal
        await new Promise<void>((_resolve, reject) => {
          opts.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          )
        })
        return 'never reached'
      },
      async stop() {
        runtimeStopped = true
      }
    }
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => analyzer, isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    registerImagesIpc(ctxFor(mkdtempSync(join(tmpdir(), 'hr-img-'))), service)

    const job = (await invoke(handlers, IPC.imageAnalyze, goodReq())).result as ImageJob
    expect(job.state).toBe('queued')
    await until(() => sawSignal !== undefined, 'the analyze reaching the runtime')

    await service.stop()
    expect(runtimeStopped).toBe(true)
    expect(sawSignal?.aborted).toBe(true)
    // The in-flight analyze was aborted, and stop() purged the job map — so the job is no longer
    // queryable (unknown ⇒ failed) and no answer text lingers past the lock.
    const purged = (await invoke(handlers, IPC.imageGetJob, job.jobId)).result as ImageJob
    expect(purged.state).toBe('failed')
    expect(purged.answer).toBeUndefined()
  })
})

describe('registerImagesIpc — readBytes token + main-side re-validation (SEC-3 / D2)', () => {
  // Mint a one-time picker token for `file` via the chooseImage handler (the only producer).
  async function tokenFor(file: string): Promise<string> {
    dialogState.result = { canceled: false, filePaths: [file] }
    const chosen = (await invoke(handlers, IPC.imageChooseImage)).result as { token: string } | null
    if (!chosen) throw new Error('chooseImage returned null')
    return chosen.token
  }

  it('reads a supported picked image (by its token) and returns its bytes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-img-'))
    const file = join(dir, 'pic.png')
    writeFileSync(file, Buffer.from([9, 8, 7]))
    registerImagesIpc(ctxFor(dir), idleVision())
    const token = await tokenFor(file)
    const { result } = await invoke(handlers, IPC.imageReadBytes, token)
    expect(Buffer.from(result as Uint8Array).equals(Buffer.from([9, 8, 7]))).toBe(true)
  })

  // #124: WEBP joins the INTAKE accept set (picker filter + readBytes). The ANALYZE accept set
  // stays PNG/JPEG — the renderer normalizes WEBP to PNG before imageAnalyze.
  it('reads a picked .webp (intake accepts it; analyze-side normalization happens renderer-side)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-img-'))
    const file = join(dir, 'shot.webp')
    writeFileSync(file, Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 2]))
    registerImagesIpc(ctxFor(dir), idleVision())
    const token = await tokenFor(file)
    const { result } = await invoke(handlers, IPC.imageReadBytes, token)
    expect(Buffer.from(result as Uint8Array).equals(Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 2]))).toBe(true)
  })

  it('refuses an unsupported extension (even via a real token)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-img-'))
    const file = join(dir, 'note.txt')
    writeFileSync(file, 'hi')
    registerImagesIpc(ctxFor(dir), idleVision())
    const token = await tokenFor(file)
    await expect(invoke(handlers, IPC.imageReadBytes, token)).rejects.toThrow(tMain('main.images.unsupportedType'))
  })

  // PERF-1: the read now runs on a fs/promises FileHandle. The over-cap reject must still close the
  // handle in the `finally` (a leaked-handle unlink does NOT throw on win32 — libuv opens with
  // FILE_SHARE_DELETE — so observe the close directly via the mocked `open`, above).
  it('refuses an over-cap image (one byte past the byte cap) and still closes the file handle (PERF-1)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-img-'))
    const file = join(dir, 'big2.jpg')
    // One byte past the cap the handler reads (20 MiB unless HILBERTRAUM_MAX_IMAGE_BYTES overrides it).
    writeFileSync(file, Buffer.alloc(VISION_MAX_IMAGE_BYTES + 1))
    registerImagesIpc(ctxFor(dir), idleVision())
    const token = await tokenFor(file)
    fhState.closes = 0
    await expect(invoke(handlers, IPC.imageReadBytes, token)).rejects.toThrow(tMain('main.images.tooLarge'))
    expect(fhState.closes).toBe(1) // the finally closed the handle even though the size guard rejected
  })

  // D2 regression: the confused-deputy gap is closed. A code-exec'd renderer handing back an
  // arbitrary ABSOLUTE PATH (not a main-minted token) reads NOTHING — even an existing,
  // supported-extension file is refused because it was never vetted through the picker.
  it('refuses an arbitrary (non-token) path — the confused-deputy gap is closed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-img-'))
    const file = join(dir, 'real.png')
    writeFileSync(file, Buffer.from([1, 2, 3]))
    registerImagesIpc(ctxFor(dir), idleVision())
    await expect(invoke(handlers, IPC.imageReadBytes, file)).rejects.toThrow(tMain('main.images.unsupportedType'))
  })

  it('treats a token as single-use (a replay reads nothing)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-img-'))
    const file = join(dir, 'once.png')
    writeFileSync(file, Buffer.from([5, 6]))
    registerImagesIpc(ctxFor(dir), idleVision())
    const token = await tokenFor(file)
    await invoke(handlers, IPC.imageReadBytes, token) // consumes it
    await expect(invoke(handlers, IPC.imageReadBytes, token)).rejects.toThrow(tMain('main.images.unsupportedType'))
  })
})

describe('registerImagesIpc — chooseImage', () => {
  it('returns null when the picker is cancelled', async () => {
    registerImagesIpc(ctxFor(mkdtempSync(join(tmpdir(), 'hr-img-'))), idleVision())
    const { result } = await invoke(handlers, IPC.imageChooseImage)
    expect(result).toBeNull()
  })

  it('returns {token,name,sizeBytes} for a chosen file (IPC-2 / D2 — token, not path)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hr-img-'))
    const file = join(dir, 'chosen.png')
    writeFileSync(file, Buffer.from([1, 2, 3, 4, 5]))
    dialogState.result = { canceled: false, filePaths: [file] }
    registerImagesIpc(ctxFor(dir), idleVision())
    const { result } = (await invoke(handlers, IPC.imageChooseImage)) as {
      result: { token: string; name: string; sizeBytes: number }
    }
    expect(result.name).toBe('chosen.png')
    expect(result.sizeBytes).toBe(5)
    expect(typeof result.token).toBe('string')
    expect(result.token.length).toBeGreaterThan(0)
    // The absolute path must NOT leak to the renderer.
    expect(result).not.toHaveProperty('path')
  })
})

// Image-analysis history (image-understanding history): analyze persists the image (encrypted)
// + the completed turn; a follow-up reuses the session; the list/get/delete handlers behave;
// a busy reject persists nothing (the locked-vault refusal of every images:* handler is
// ipc-lock-coverage.test.ts's MODULES row).
describe('registerImagesIpc — history persistence', () => {
  // Valid PNG header + a unique marker tail (SEC-6 requires a parseable header; the tail keeps
  // the sentinel uniquely identifiable for the encrypted-at-rest / round-trip leak checks).
  const SENTINEL = pngHeader(2, 2, [0xab, 0xcd, 0xef, 0x10, 0x20, 0x30, 0x40, 0x50])

  function ctxWithDb(): { ctx: AppContext; db: Db; workspacePath: string; imagesPath: string } {
    const workspacePath = mkdtempSync(join(tmpdir(), 'hr-imghist-'))
    const db = openDatabase(join(workspacePath, 'hilbertraum.sqlite'))
    const cipher = testCipher()
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: { rootPath: workspacePath, workspacePath },
      db,
      manifestSources: NO_MANIFEST_SOURCES,
      isDev: false,
      workspace: workspaceStandIn({ documentCipher: cipher })
    } as unknown as AppContext
    return { ctx, db, workspacePath, imagesPath: join(workspacePath, 'images') }
  }

  const histReq = (over: Partial<ImageAnalyzeRequest> = {}): ImageAnalyzeRequest => ({
    imageBytes: SENTINEL,
    mimeType: 'image/png',
    question: 'What is in this image?',
    name: 'pic.png',
    ...over
  })

  it('persists the image (encrypted) + a turn on done, and surfaces the sessionId', async () => {
    const { analyzer, release } = gatedAnalyzer('a local answer')
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => analyzer, isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    const { ctx, imagesPath } = ctxWithDb()
    registerImagesIpc(ctx, service)

    const event = makeEvent()
    const initial = (await invokeWithEvent(handlers, IPC.imageAnalyze, event, histReq())) as ImageJob
    release()
    // F-12: wait for the streamed done EVENT (fired after async persistence), not just job state.
    const done = await waitForImgSend(event, initial.jobId)
    expect(done.state).toBe('done')

    // The streamed done EVENT carries the sessionId (the renderer's contract for follow-ups).
    const doneSend = event.sender.send.mock.calls.find(
      (c: unknown[]) => c[0] === STREAM.imgDone(initial.jobId)
    )
    expect(typeof (doneSend?.[1] as ImageJob | undefined)?.sessionId).toBe('string')

    // One session listed, with the turn recorded.
    const list = (await invoke(handlers, IPC.imageListSessions)).result as ImageSessionSummary[]
    expect(list).toHaveLength(1)
    expect(list[0].title).toBe('pic.png')
    expect(list[0].turnCount).toBe(1)
    expect(list[0].firstQuestion).toBe('What is in this image?')

    // Encrypted at rest: a .enc copy with no plaintext image bytes on disk.
    const stored = readdirSync(imagesPath)
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatch(/\.enc$/)
    expect(readFileSync(join(imagesPath, stored[0])).includes(Buffer.from(SENTINEL))).toBe(false)

    // Open it back: decrypted bytes + the turn.
    const detail = (await invoke(handlers, IPC.imageGetSession, list[0].id)).result as ImageSessionDetail
    expect(Buffer.from(detail.imageBytes).equals(Buffer.from(SENTINEL))).toBe(true)
    expect(detail.turns).toHaveLength(1)
    expect(detail.turns[0].answer).toBe('a local answer')
  })

  it('a follow-up analyze with the sessionId APPENDS (one session, one stored image)', async () => {
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => immediateAnalyzer('ans'), isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    const { ctx, imagesPath } = ctxWithDb()
    registerImagesIpc(ctx, service)

    const firstInv = await invoke(handlers, IPC.imageAnalyze, histReq())
    const first = firstInv.result as ImageJob
    expect((await waitForImgSend(firstInv.event, first.jobId)).state).toBe('done')
    const afterFirst = (await invoke(handlers, IPC.imageListSessions)).result as ImageSessionSummary[]
    expect(afterFirst).toHaveLength(1)
    const sessionId = afterFirst[0].id

    const secondInv = await invoke(handlers, IPC.imageAnalyze, histReq({ question: 'and now?', sessionId }))
    const second = secondInv.result as ImageJob
    await waitForImgSend(secondInv.event, second.jobId)

    const list = (await invoke(handlers, IPC.imageListSessions)).result as ImageSessionSummary[]
    expect(list).toHaveLength(1)
    expect(list[0].turnCount).toBe(2)
    // Still a single stored image (the follow-up reused the session).
    expect(readdirSync(imagesPath)).toHaveLength(1)
  })

  // The renderer's vision store also guards a blank `done` (visionSession), a shape this pins main never
  // sends: an empty answer is a failure the user can act on, and no history entry is stored (#745).
  it('a blank answer fails the job with emptyResponse: an error event, no done, nothing stored', async () => {
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => immediateAnalyzer(' \n '), isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    const { ctx, imagesPath } = ctxWithDb()
    registerImagesIpc(ctx, service)

    const { event, result } = await invoke(handlers, IPC.imageAnalyze, histReq())
    const job = result as ImageJob
    const terminal = await waitForImgSend(event, job.jobId)
    expect(terminal).toMatchObject({ state: 'failed', error: 'emptyResponse' })
    expect(event.sender.send).not.toHaveBeenCalledWith(STREAM.imgDone(job.jobId), expect.anything())

    expect((await invoke(handlers, IPC.imageListSessions)).result).toEqual([])
    expect(existsSync(imagesPath) ? readdirSync(imagesPath) : []).toEqual([])
  })

  // #241 through the handler (#860 L9): the save takes the vault's document-work lease, so a save during a password
  // change is refused (`VaultBusyError`) — the answer still reaches the user, and nothing lands in images/ or the list.
  it('a save refused by the document-work lease (a password change running) still delivers the answer and stores nothing', async () => {
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => immediateAnalyzer('ans'), isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    const { ctx, imagesPath } = ctxWithDb()
    ;(ctx.workspace as unknown as { beginDocumentWork: () => () => void }).beginDocumentWork = () => {
      throw new VaultBusyError('A password change is running.')
    }
    registerImagesIpc(ctx, service)

    const { event, result } = await invoke(handlers, IPC.imageAnalyze, histReq())
    const job = result as ImageJob
    const done = await waitForImgSend(event, job.jobId)
    expect(done).toMatchObject({ state: 'done', answer: 'ans', sessionId: null })
    expect((await invoke(handlers, IPC.imageListSessions)).result).toEqual([])
    expect(existsSync(imagesPath) ? readdirSync(imagesPath) : []).toEqual([])
  })

  it('a busy-REJECTED analyze persists nothing', async () => {
    const { analyzer, release } = gatedAnalyzer()
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => analyzer, isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    const { ctx } = ctxWithDb()
    registerImagesIpc(ctx, service)

    const firstInv = await invoke(handlers, IPC.imageAnalyze, histReq())
    const first = firstInv.result as ImageJob
    const busy = (await invoke(handlers, IPC.imageAnalyze, histReq())).result as ImageJob
    expect(busy.error).toBe('busy')
    release()
    await waitForImgSend(firstInv.event, first.jobId)

    // Only the first (completed) analyze created a session.
    const list = (await invoke(handlers, IPC.imageListSessions)).result as ImageSessionSummary[]
    expect(list).toHaveLength(1)
  })

  it('deleteImageSession removes the entry and shreds the stored image', async () => {
    const service = new VisionService({ getStatus: async () => AVAILABLE, createRuntime: () => immediateAnalyzer('a'), isWorkspaceLocking: () => false, checkModel: async () => 'ok' })
    const { ctx, imagesPath } = ctxWithDb()
    registerImagesIpc(ctx, service)

    const jobInv = await invoke(handlers, IPC.imageAnalyze, histReq())
    const job = jobInv.result as ImageJob
    await waitForImgSend(jobInv.event, job.jobId)
    const list = (await invoke(handlers, IPC.imageListSessions)).result as ImageSessionSummary[]
    expect(readdirSync(imagesPath)).toHaveLength(1)

    await invoke(handlers, IPC.imageDeleteSession, list[0].id)
    expect((await invoke(handlers, IPC.imageListSessions)).result).toHaveLength(0)
    expect(existsSync(imagesPath) ? readdirSync(imagesPath) : []).toHaveLength(0)
  })
})
