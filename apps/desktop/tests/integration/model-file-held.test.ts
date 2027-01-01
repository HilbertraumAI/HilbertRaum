import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// #1102: another program holds the model's file at the moment of a start (a virus scanner, a backup). Windows then
// refuses every open with a sharing violation, which Node reports as EBUSY, and llama-server exits with "failed to open
// GGUF file … (Permission denied)". Nothing is wrong with the model or the graphics card, so nothing may be remembered
// against either: the user reads that the file could not be read just now, and the next start works. The other direction
// is the second half of this file: a file that is damaged, missing, shortened or denied keeps its own verdict.
//
// The faults sit on `node:fs` itself, by path: Node cannot hold a file closed to other programs. Which code and which
// engine line belong to which state of the file was measured with the pinned llama-server on Windows 11
// (docs/architecture.md "Engine load failures" §17).

const faults = vi.hoisted(() => ({
  /** path → the error code its open gives; `read:<code>` opens and then fails the read (a locked byte range). */
  byPath: new Map<string, string>(),
  error: (code: string, call: string, path: string): Error =>
    Object.assign(new Error(`${code}: a fault of this row, ${call} '${path}'`), { code, syscall: call, path })
}))
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const open: typeof actual.open = async (path, flags, mode) => {
    const fault = faults.byPath.get(String(path))
    if (fault && !fault.startsWith('read:')) throw faults.error(fault, 'open', String(path))
    const handle = await actual.open(path, flags, mode)
    if (fault) {
      handle.read = (async () => {
        throw faults.error(fault.slice('read:'.length), 'read', String(path))
      }) as typeof handle.read
    }
    return handle
  }
  return { ...actual, default: { ...actual, open }, open }
})
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const { Readable } = await import('node:stream')
  const createReadStream = ((path: string, options?: Parameters<typeof actual.createReadStream>[1]) => {
    const fault = faults.byPath.get(String(path))
    if (!fault) return actual.createReadStream(path, options)
    return new Readable({
      read() {
        this.destroy(faults.error(fault.replace('read:', ''), 'open', String(path)))
      }
    })
  }) as typeof actual.createReadStream
  return { ...actual, default: { ...actual, createReadStream }, createReadStream }
})

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  app: { getVersion: () => '0.0.0-test' }
}))

import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { maybeAutoStartActiveModel, registerModelIpc } from '../../src/main/ipc/registerModelIpc'
import type { AppContext } from '../../src/main/services/context'
import { E5Embedder } from '../../src/main/services/embeddings/e5'
import { isEmbedderError } from '../../src/main/services/embeddings/errors'
import { applyUiLanguageSetting } from '../../src/main/services/i18n'
import { createPendingModelSwitchCounter } from '../../src/main/services/rag/device-posture'
import { LlamaReranker } from '../../src/main/services/reranker/llama'
import { RuntimeManager, type RuntimeStartOptions } from '../../src/main/services/runtime'
import {
  clearModelLoadLatches,
  clearSpeculativeSuppression,
  createCpuCrashAutoRestart,
  createGpuCrashAutoFallback,
  createSelectingRuntimeFactory,
  isSpeculativeSuppressed,
  modelLoadLatchReason
} from '../../src/main/services/runtime/factory'
import { createLlamaRuntime } from '../../src/main/services/runtime/llama'
import { updateSettings } from '../../src/main/services/settings'
import { createWhisperCliTranscriber } from '../../src/main/services/transcriber/cli'
import { TranslationRuntime } from '../../src/main/services/translation/runtime'
import { VisionService } from '../../src/main/services/vision'
import { VisionRuntime } from '../../src/main/services/vision/runtime'
import { IPC } from '../../src/shared/ipc'
import { t } from '../../src/shared/i18n'
import type { GpuDevice, ModelInfo } from '../../src/shared/types'
import { tempRoot } from '../helpers/db-fixtures'
import { exitingChild, FakeChild, fakeSpawn } from '../helpers/fake-sidecar'
import { until, within } from '../helpers/hang-budget'
import { pngHeader } from '../helpers/image-fixtures'
import { ANY_SENDER, invoke, type IpcHandlers } from '../helpers/ipc'
import { ladderHarness } from '../helpers/ladder-harness'
import { manifestsDirWith, rawManifest, sha256, writeDriveFile } from '../helpers/manifest-fixtures'
import { bundleOnly } from '../helpers/manifest-sources'
import { seededFreshDb } from '../helpers/seeded-db'
import { workspaceStandIn } from '../helpers/workspace-stand-in'

const handlers = ipcState.handlers as unknown as IpcHandlers
const RTX: GpuDevice = { id: 'Vulkan0', name: 'NVIDIA GeForce RTX 3080 Ti', totalMb: 12300, freeMb: 11511 }

/** The sentence the user reads. A call, so a missing key fails the row that needs it. */
const heldText = (lang: 'en' | 'de' = 'en'): string => t(lang, 'main.models.fileHeld')

const died = (line: string): string => `llama-server exited before becoming healthy (code 1) — last output: ${line}`
/** The pinned engine's first error line for a file it may not open: a hold and a denied permission read the same. */
const DENIED = died(
  "0.00.418.018 E gguf_init_from_file: failed to open GGUF file 'D:\\models\\chat\\alpha.gguf' (Permission denied)\n" +
    '0.00.418.155 E llama_model_load_from_file_impl: failed to load model'
)
const DEVICE_LOST =
  'llama-server exited before becoming healthy (code 134) — last output: ggml_vulkan: vk error: device lost'

const BODY = 'the bytes of a model'
const REL = 'models/chat/alpha.gguf'

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
/** The rest of this row runs as on `value`: only Windows has the sharing violation. */
const onPlatform = (value: NodeJS.Platform): void => {
  Object.defineProperty(process, 'platform', { value, configurable: true })
}

beforeEach(() => {
  faults.byPath.clear()
  ipcState.handlers.clear()
  clearModelLoadLatches()
  clearSpeculativeSuppression()
})
afterEach(() => {
  Object.defineProperty(process, 'platform', realPlatform)
  applyUiLanguageSetting('en')
})

/** A drive with one model on it, and the start options the app builds for that model. */
function drive(): { root: string; file: string; opts: RuntimeStartOptions } {
  const root = tempRoot('model-held')
  writeDriveFile(root, REL, BODY)
  const file = join(root, 'models', 'chat', 'alpha.gguf')
  return { root, file, opts: { modelId: 'alpha', modelPath: file, weightPaths: [file], contextTokens: 2048 } }
}

/** How a call ended: 'done', or the message it failed with. */
const outcome = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'done',
    (err: unknown) => (err instanceof Error ? err.message : String(err))
  )

describe('a start whose model file another program holds blames nothing and says so (#1102)', () => {
  it.each<[string, string]>([
    ['held closed', 'EBUSY'],
    ['its first bytes locked', 'read:EBUSY']
  ])('%s: the user reads that, the demo runtime does not stand in, and the next start runs on the card', async (_how, fault) => {
    const { file, opts } = drive()
    // One failing attempt is all the hold may cost: a second one would show in `calls`.
    const h = ladderHarness({ failFirst: 1, failMessage: DENIED, probe: [RTX], latchGpuFailures: true })
    const manager = new RuntimeManager(h.factory)
    faults.byPath.set(file, fault)

    expect(await outcome(manager.start(opts))).toBe(heldText())
    expect(h.calls).toHaveLength(1)
    expect(h.wasMock()).toBe(false)
    expect(manager.status().running).toBe(false)
    expect(h.failures).toEqual([]) // no `gpuAutoDisabled`
    expect(h.modelLoadFailures).toEqual([])
    expect(modelLoadLatchReason('alpha')).toBeNull()

    faults.byPath.clear()
    expect((await manager.start(opts)).backend).toBe('gpu')
  })

  // The same hold through the app's own server start. What that start throws decides the walk: an error of the kind the other
  // models end with (an `EngineFilesUnreadableError`, below) sends the ladder on to the processor rungs, which read that same
  // held file, and then to the demo runtime.
  it('the chat model\'s server start hands the ladder the engine\'s own end, so the walk stops at the first rung', async () => {
    const { file, opts } = drive()
    faults.byPath.set(file, 'EBUSY')
    const { spawn, calls: starts } = fakeSpawn(() => exitingChild(1, `${DENIED.split('last output: ')[1]}\n`))
    const factory = createSelectingRuntimeFactory({
      rootPath: '/root',
      resolveBin: () => '/bin/llama-server',
      modelExists: () => true,
      makeLlama: (o, binPath, rung) =>
        createLlamaRuntime(o, {
          binPath,
          extraArgs: rung?.extraArgs,
          onUnexpectedExit: rung?.onUnexpectedExit,
          spawn,
          fetchImpl: (async () => ({ ok: false, status: 503 }) as Response) as typeof fetch,
          findPort: async () => 51500,
          healthIntervalMs: 1
        }),
      gpu: { getGpuMode: () => 'auto', probeDevices: async () => [RTX], resolveCpuBin: () => null }
    })
    const runtime = factory(opts)
    expect(await outcome(runtime.start())).toBe(heldText())
    expect(starts).toHaveLength(1)
    expect(runtime.backend).not.toBe('mock')
  })

  it('a hold on the second file of a model counts like one on the first', async () => {
    const { root, file, opts } = drive()
    writeDriveFile(root, 'models/chat/alpha-2.gguf', BODY)
    const second = join(root, 'models', 'chat', 'alpha-2.gguf')
    const h = ladderHarness({ failFirst: 1, failMessage: DENIED, probe: [RTX] })
    faults.byPath.set(second, 'EBUSY')
    expect(await outcome(h.factory({ ...opts, weightPaths: [file, second] }).start())).toBe(heldText())
  })

  // The hold may begin after a rung already failed of something else. What that rung proved needs its control rung (#312),
  // and the control could not read the file: nothing is kept from this walk, as for the engine's own files (#1012).
  it('a card failure whose control rung met the hold is not kept against the card, nor an MTP failure against MTP', async () => {
    const { file, opts } = drive()
    const mtp: RuntimeStartOptions = { ...opts, speculativeDecoding: 'mtp', weightBytes: 1024 * 1024 * 1024 }
    const h = ladderHarness({
      failFirst: 3,
      failMessages: [DEVICE_LOST, DEVICE_LOST, DENIED],
      probe: [RTX],
      latchGpuFailures: true,
      onStart: (index) => {
        if (index === 2) faults.byPath.set(file, 'EBUSY')
      }
    })
    expect(await outcome(h.factory(mtp).start())).toBe(heldText())
    expect(h.calls).toHaveLength(3) // rung 1a, rung 1, then the control rung that met the hold
    expect(h.failures).toEqual([])
    expect(isSpeculativeSuppressed('alpha')).toBe(false)
  })

  it('a stop during the look at the file settles as a cancelled start, not as a held file', async () => {
    const { file, opts } = drive()
    const h = ladderHarness({ failFirst: 1, failMessage: DENIED, probe: [RTX] })
    const runtime = h.factory(opts)
    faults.byPath.set(file, 'EBUSY')
    const start = outcome(runtime.start())
    await runtime.stop()
    expect(await start).toMatch(/cancelled/)
  })

  // A crash restart has no button to answer to: before, a failed one was dropped, and the model was simply gone.
  it.each([
    ['on the card', createGpuCrashAutoFallback, 'main.runtime.compatibilityMode'],
    ['on the processor', createCpuCrashAutoRestart, 'main.runtime.crashRestarting']
  ] as const)('a crashed model %s whose restart meets the hold: the notice says why it stays stopped', async (_where, make, first) => {
    const { file, opts } = drive()
    const h = ladderHarness({ failFirst: 1, failMessage: DENIED, probe: [RTX] })
    const manager = new RuntimeManager(h.factory)
    faults.byPath.set(file, 'EBUSY')
    const notices: string[] = []
    let told: () => void = () => {}
    const second = new Promise<void>((resolve) => (told = resolve))
    const onCrash = make({
      restart: (o) => manager.forceRestart(o),
      stop: async () => {},
      persistFailure: () => {},
      notify: (message) => {
        if (notices.push(message) === 2) told()
      }
    })
    onCrash(opts, { exitCode: 1, exitSignal: null, stderrTail: '' })
    await within(second, 'the second notice')
    expect(notices).toEqual([t('en', first), heldText()])
  })
})

// Windows: a hold that ends while the engine is on its way out leaves only the engine's line, which a denied permission
// gives too. One more attempt tells them apart, so a short hold costs nothing and a lasting denial never reads "busy".
describe('an engine that could not open a file the app can read now gets one more attempt (#1102)', () => {
  it('the hold was over: the same rung starts on the card, and nothing is said or kept', async () => {
    onPlatform('win32')
    const { opts } = drive()
    const h = ladderHarness({ failFirst: 1, failMessage: DENIED, probe: [RTX], latchGpuFailures: true })
    const runtime = h.factory(opts)
    expect(await outcome(runtime.start())).toBe('done')
    expect(runtime.backend).toBe('gpu')
    expect(h.calls.map((c) => c.extraArgs)).toEqual([[], []])
    expect(h.failures).toEqual([])
    expect(h.modelLoadFailures).toEqual([])
  })

  // Once, and no oftener: a second hold on the same rung leaves that rung failed, and the walk goes on to the processor. What
  // failed there is the file, not the card, so the next start is on the card again. So is a scanner that answers "access
  // denied" for a moment, which the app cannot tell from a user who may not read the file.
  it.each<[string, number, string | null]>([
    ['two short holds in a row', 2, null],
    ['"access denied" for a moment', 1, 'EPERM']
  ])('%s: this start runs on the processor, and the card is not given up', async (_what, refusals, fault) => {
    onPlatform('win32')
    const { file, opts } = drive()
    if (fault) faults.byPath.set(file, fault)
    const h = ladderHarness({
      failFirst: refusals,
      failMessage: DENIED,
      probe: [RTX],
      latchGpuFailures: true,
      onStart: (index) => {
        if (index === refusals) faults.byPath.clear()
      }
    })
    const first = h.factory(opts)
    expect(await outcome(first.start())).toBe('done')
    expect(first.backend).toBe('cpu')
    expect(h.calls).toHaveLength(refusals + 1)
    expect(h.failures).toEqual([]) // no `gpuAutoDisabled`
    expect(h.modelLoadFailures).toEqual([])
    const second = h.factory(opts)
    expect(await outcome(second.start())).toBe('done')
    expect(second.backend).toBe('gpu')
  })

  it.each<[NodeJS.Platform, number]>([
    ['win32', 4], // rung 1 twice, then the two processor rungs
    ['linux', 3] // no sharing violation exists there: no extra attempt
  ])('the engine alone is refused for good (%s): the model is named, never "try again in a minute"', async (platform, attempts) => {
    onPlatform(platform)
    const { opts } = drive()
    const h = ladderHarness({ failFirst: 9, failMessage: DENIED, probe: [RTX] })
    const runtime = h.factory(opts)
    expect(await outcome(runtime.start())).toBe('done')
    expect(runtime.backend).toBe('mock')
    expect(h.calls).toHaveLength(attempts)
    expect(h.modelLoadFailures).toHaveLength(1)
    expect(modelLoadLatchReason('alpha')).not.toBeNull()
  })
})

describe('a model file that is really broken keeps its verdict (#1102, the other direction)', () => {
  it.each<[string, string, string | null]>([
    ['damaged: other bytes', "0.00.205.285 E gguf_init_from_reader: invalid magic characters: 'this', expected 'GGUF'", null],
    ['shortened', '0.00.210.357 E gguf_init_from_reader: failed to read key-value pairs', null],
    ['gone', "0.00.205.878 E gguf_init_from_file: failed to open GGUF file 'x' (No such file or directory)", 'ENOENT'],
    ['this user may not read it', "0.00.201.296 E gguf_init_from_file: failed to open GGUF file 'x' (Permission denied)", 'EPERM'],
    ['on a worn part of the drive', '0.00.205.878 E gguf_init_from_reader: failed to read magic', 'read:EIO']
  ])('%s: the model is named and not tried again this session', async (_what, line, fault) => {
    onPlatform('win32')
    const { file, opts } = drive()
    if (fault) faults.byPath.set(file, fault)
    const h = ladderHarness({ failFirst: 9, failMessage: died(line), probe: [RTX] })
    const runtime = h.factory(opts)
    expect(await outcome(runtime.start())).toBe('done')
    expect(runtime.backend).toBe('mock')
    expect(h.calls).toHaveLength(3)
    expect(h.modelLoadFailures).toHaveLength(1)
    expect(h.failures).toEqual([]) // both sides died of the file: not the card (#312)
    expect(modelLoadLatchReason('alpha')).not.toBeNull()
  })
})

// The other models run on the same engine and read their file the same way, but each starts its own server at the first use
// and remembers a failed start: search, reranking and translation for the session, images for a few seconds, and the two
// that try the card first give it up. A hold proves none of that.
describe('a held file of a search, reranking, translation or image model (#1102)', () => {
  type Helper = 'search' | 'reranking' | 'translation' | 'images'
  /**
   * One model, built as the app builds it. `use` asks it for something and answers with what its caller is told; `starts`
   * holds the arguments of each start. The engine is refused its file at the starts `refusedAt` names (the first is 1);
   * otherwise its server comes up and answers nothing of use: these rows are about the start.
   */
  function helper(
    which: Helper,
    refusedAt: (start: number) => boolean
  ): { file: string; use: () => Promise<string>; starts: Array<{ args: string[] }> } {
    const { root, file } = drive()
    let up = false
    let start = 0
    const { spawn, calls: starts } = fakeSpawn(() => {
      up = !refusedAt(++start)
      return up ? new FakeChild() : exitingChild(1, `${DENIED.split('last output: ')[1]}\n`)
    })
    const fetchImpl = (async (url: string | URL) => {
      const ok = up && String(url).endsWith('/health')
      return { ok, status: ok ? 200 : 503, text: async () => '', body: null } as unknown as Response
    }) as typeof fetch
    const seams = { binPath: '/bin/llama-server', modelPath: file, spawn, fetchImpl, findPort: async () => 51500, healthIntervalMs: 1 }
    const told = (call: Promise<unknown>): Promise<string> =>
      call.then(
        () => 'done',
        (err: unknown) => (isEmbedderError(err) ? err.kind : err instanceof Error ? err.message : String(err))
      )
    if (which === 'search') {
      const embedder = new E5Embedder({ id: 'e5', ...seams })
      return { file, starts, use: () => told(embedder.embed(['a question'])) }
    }
    if (which === 'reranking') {
      const reranker = new LlamaReranker({ id: 'rr', devicePosture: () => 'gpu', ...seams })
      return { file, starts, use: () => told(reranker.rerank('a question', ['one', 'two'])) }
    }
    if (which === 'translation') {
      const translator = new TranslationRuntime({ modelId: 'tr', ...seams })
      const window = { sourceLang: 'de', targetLang: 'en', text: 'Guten Tag.' } as const
      return { file, starts, use: () => told(translator.translate(window)) }
    }
    // The image model's second file is the held one: both are read at a start.
    writeDriveFile(root, 'models/chat/projector.gguf', BODY)
    const projectorPath = join(root, 'models', 'chat', 'projector.gguf')
    const service = new VisionService({
      isWorkspaceLocking: () => false,
      checkModel: async () => 'ok',
      getStatus: async () => ({ available: true, modelId: 'vlm', modelDisplayName: 'VLM' }),
      createRuntime: () => new VisionRuntime({ modelId: 'vlm', ...seams, projectorPath })
    })
    return {
      file: projectorPath,
      starts,
      use: async () => {
        const request = { imageBytes: pngHeader(2, 2), mimeType: 'image/png' as const, question: 'What is this?' }
        const { jobId } = service.analyze(request, { token: () => {}, done: () => {}, error: () => {} })
        const ended = (): boolean => ['done', 'failed', 'cancelled'].includes(service.getJob(jobId).state)
        await until(ended, 'the image job ending')
        return String(service.getJob(jobId).error)
      }
    }
  }

  it.each<[Helper, () => string]>([
    ['search', () => 'failed'], // "ran into a problem. Try again", not "check all model files"
    ['reranking', heldText],
    ['translation', heldText],
    ['images', () => 'modelFileHeld']
  ])('%s: the caller is told so, and the next use starts it as if nothing had happened', async (which, told) => {
    const { file, use, starts } = helper(which, (start) => start === 1)
    faults.byPath.set(file, 'EBUSY')
    expect(await use()).toBe(told())
    expect(starts).toHaveLength(1) // neither a second try nor the processor: every start reads that same file

    faults.byPath.clear()
    await use()
    expect(starts).toHaveLength(2)
    expect(starts[1]!.args).toEqual(starts[0]!.args) // on the card again, where the model runs on one
  })

  it.each<Helper>(['search', 'reranking', 'translation', 'images'])(
    '%s: a hold that ended while the engine was on its way out costs one more attempt and nothing else',
    async (which) => {
      onPlatform('win32')
      const { use, starts } = helper(which, (start) => start === 1)
      await use()
      expect(starts).toHaveLength(2)
      expect(starts[1]!.args).toEqual(starts[0]!.args)
    }
  )

  it.each<[Helper, number]>([
    ['search', 2],
    ['reranking', 4], // the card twice, then the processor twice
    ['translation', 4],
    ['images', 2]
  ])('%s: an engine that is refused the file for good is remembered as a failed start, as before', async (which, attempts) => {
    onPlatform('win32')
    const { use, starts } = helper(which, () => true)
    const first = await use()
    expect(first).not.toBe(heldText())
    expect(first).not.toBe('modelFileHeld')
    expect(starts).toHaveLength(attempts)
    await use()
    expect(starts).toHaveLength(attempts)
  })
})

// whisper-cli says "failed to open" with no reason and ends with exit code 3, or 10 for the second file (measured). Only the
// file itself can tell.
describe('a held file of the voice model (#1102)', () => {
  it.each([
    ['the speech model', 'models/chat/alpha.gguf'],
    ['the model that finds the speech in a dictation', 'models/chat/vad.bin']
  ])('%s: the recording fails with the sentence of a held model file', async (_what, rel) => {
    const { root, file } = drive()
    writeDriveFile(root, 'models/chat/vad.bin', BODY)
    faults.byPath.set(join(root, ...rel.split('/')), 'EBUSY')
    const transcriber = createWhisperCliTranscriber({
      id: 'voice',
      binPath: '/bin/whisper-cli',
      modelPath: file,
      vadModelPath: join(root, 'models', 'chat', 'vad.bin'),
      spawnImpl: () => {
        const child = new EventEmitter()
        queueMicrotask(() => child.emit('close', 3, null))
        return child as unknown as ChildProcess
      }
    })
    expect(await outcome(transcriber.transcribe(join(root, 'speech.wav'), { workDir: root, vad: true }))).toBe(heldText())
  })
})

describe('the AI Model screen and the start after unlock (#1102)', () => {
  /** The app's own handlers over a real drive with two models; `alpha` is the active one. */
  function app() {
    const { root, file } = drive()
    writeDriveFile(root, 'models/chat/beta.gguf', BODY)
    const model = (id: string): Record<string, unknown> =>
      rawManifest({
        id,
        display_name: `${id} model`,
        local_path: `models/chat/${id}.gguf`,
        recommended_min_ram_gb: 1,
        sha256: sha256(BODY),
        license_review: { status: 'approved', reviewed_by: 'test', reviewed_at: '2026-12-31', notes: '' }
      })
    const db = seededFreshDb('model-held')
    updateSettings(db, { activeModelId: 'alpha' })
    const h = ladderHarness({ probe: [RTX] })
    const runtime = new RuntimeManager(h.factory)
    const notices: Array<{ message: string; target?: string }> = []
    const ctx = {
      trustedSenders: ANY_SENDER,
      db,
      manifestSources: bundleOnly(manifestsDirWith(model('alpha'), model('beta'))),
      paths: { rootPath: root, configPath: join(root, 'no-config') },
      isDev: false,
      workspace: workspaceStandIn(),
      pendingModelSwitches: createPendingModelSwitchCounter(),
      runtime,
      runtimeNotice: (message: string, target?: 'models') => notices.push({ message, target })
    } as unknown as AppContext
    registerModelIpc(ctx)
    const call = (channel: string, ...args: unknown[]): Promise<string> => outcome(invoke(handlers, channel, ...args))
    const cards = async (lazy?: boolean): Promise<Record<string, string>> => {
      const { result } = await invoke(handlers, IPC.listModels, lazy)
      return Object.fromEntries((result as ModelInfo[]).map((m) => [m.id, m.state]))
    }
    return { file, ctx, runtime, notices, call, cards }
  }

  // The file was never checked on this drive (a first start), so the check before the start is what meets the hold. Before,
  // the card showed "EBUSY: resource busy or locked, open '<the full path>'".
  it.each([
    ['Use', IPC.useModel],
    ['Start', IPC.startRuntime],
    ['Verify checksum', IPC.verifyModel]
  ])('%s on a held file answers with that sentence, in the interface language, and works once the hold ends', async (_button, channel) => {
    const a = app()
    faults.byPath.set(a.file, 'EBUSY')
    expect(await a.call(channel, 'alpha')).toBe(heldText())
    applyUiLanguageSetting('de')
    expect(await a.call(channel, 'alpha')).toBe(heldText('de'))
    expect(a.notices).toEqual([]) // the card says it: not a second time in the notice bar
    faults.byPath.clear()
    expect(await a.call(channel, 'alpha')).toBe('done')
  })

  it('choosing a held model that was checked before leaves the running model running', async () => {
    const a = app()
    expect(await a.call(IPC.verifyModel, 'alpha')).toBe('done') // its check is on record: the start reads no byte of it
    expect(await a.call(IPC.useModel, 'beta')).toBe('done')
    faults.byPath.set(a.file, 'EBUSY')
    expect(await a.call(IPC.useModel, 'alpha')).toBe(heldText())
    expect(a.runtime.activeModelId()).toBe('beta')
  })

  it('the start after unlock meets the hold: the notice bar says it, with the way to the AI Model screen', async () => {
    const a = app()
    faults.byPath.set(a.file, 'EBUSY')
    await maybeAutoStartActiveModel(a.ctx)
    expect(a.notices).toEqual([{ message: heldText(), target: 'models' }])
    expect(a.runtime.activeModelId()).toBeNull()
  })

  it.each<[string, boolean | undefined]>([
    ['the ordinary list', true],
    ['Check all model files', undefined]
  ])('%s keeps the card of a model whose file is held, unchecked', async (_name, lazy) => {
    const a = app()
    faults.byPath.set(a.file, 'EBUSY')
    expect(await a.cards(lazy)).toEqual({ alpha: 'installed', beta: 'installed' })
  })

  // A read error that is not a hold does not end by waiting, so it must not say "try again in a minute". The card says the
  // file failed its check, which is the state that offers the download again.
  it.each(['EIO', 'EPERM'])('a file that cannot be read for good (%s) is offered for download again, without its path', async (code) => {
    const a = app()
    faults.byPath.set(a.file, code)
    const damaged = t('en', 'main.models.startDamaged', { name: 'alpha model' })
    expect(await a.call(IPC.useModel, 'alpha')).toBe(damaged)
    expect(await a.call(IPC.verifyModel, 'alpha')).toBe(damaged)
    expect(await a.cards(true)).toEqual({ alpha: 'checksum_failed', beta: 'installed' })
  })
})
