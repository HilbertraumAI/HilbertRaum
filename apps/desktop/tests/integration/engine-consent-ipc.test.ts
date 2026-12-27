import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse as parseYaml, stringify } from 'yaml'

// #339 P8-2 — the consent step's IPC contract, through the REAL `downloadEngine` handler:
//
//   1. `{ families: ['kiwix_tools'] }` installs the optional family and nothing else, and ONE
//      knowledge-pack reconcile follows the completed install (the searchability cache key
//      carries the tools fingerprint — D-Z11/D-Z15 — so the packs re-probe with the new bundle);
//   2. the argument-less call (the "Install the AI engine" button) still NEVER fetches kiwix;
//   3. the payload is renderer input: an unknown family, an empty list, a duplicate, a
//      non-object or a non-list `families` is refused before any gate or network is touched;
//   4. `kiwixToolsActive` is wired from the per-family sidecar PID registry (P8-1 R-e): a live
//      kiwix child refuses the install with the friendly copy, an unregistered one admits it;
//   5. `getEngineStatus` carries `optionalFamilies` — size from the pin's `size_bytes`, the
//      code-side licence, the pinned URL — and `installed` flips after the install.
//
// Electron is mocked so `ipcMain.handle` records handlers; the network and the extraction are
// fakes (zero-network, no shell-out), the DB and policy are real files under a temp root.

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  app: { getVersion: () => '0.0.0-test' }
}))

import { IPC } from '../../src/shared/ipc'
import { registerEngineIpc } from '../../src/main/ipc/registerEngineIpc'
import { EngineDownloadManager, hostRuntimeArch, hostRuntimeOs, type ExtractFn } from '../../src/main/services/runtime-download'
import { SIDECAR_FAMILY_SPECS, readRuntimeMarker, runtimeMarkerPath, writeRuntimeMarker, type FetchFn } from '../../src/main/services/assets'
import { initBinaryVerification, verifyBinaryBeforeSpawn } from '../../src/main/services/binary-verifier'
import { checkProgramLoads } from '../../src/main/services/engine-health'
import { setEngineOfferRunningVersion } from '../../src/main/services/engine-offer'
import { llamaServerBinaryName, registerSidecarChild, unregisterSidecarChild, type SpawnFn } from '../../src/main/services/runtime/sidecar'
import { whisperCliBinaryName } from '../../src/main/services/transcriber'
import type { AppContext } from '../../src/main/services/context'
import { clearModelLoadLatches, latchModelLoad, modelLoadLatchReason } from '../../src/main/services/runtime/factory'
import { engineProblemFor, reportEngineProblem, resetEngineProblemsForTest } from '../../src/main/services/runtime/engine-load'
import { updateSettings } from '../../src/main/services/settings'
import { tMain } from '../../src/main/services/i18n'
import { log } from '../../src/main/services/logging'
import { bodyFetch, hangingFetch, runToEnd } from '../helpers/download-fixtures'
import { invoke, type IpcHandlers } from '../helpers/ipc'
import { closePerformanceFixture, ctxWith, freshRoot, seededDb, START_READS } from '../helpers/performance-fixture'
import type { EngineDownloadJob, EngineProblem, EngineStatus, RuntimeStatus } from '../../src/shared/types'
import { workspaceStandIn } from '../helpers/workspace-stand-in'
import { hangBudgetMs, within } from '../helpers/hang-budget'
import { verifierInert } from '../helpers/binary-fixtures'

const handlers = ipcState.handlers as IpcHandlers
const HOST_OS = hostRuntimeOs()
const HOST_ARCH = hostRuntimeArch()
const BIN_NAME = llamaServerBinaryName()
const WHISPER_BIN = whisperCliBinaryName()
const exe = (base: string): string => (HOST_OS === 'win' ? `${base}.exe` : base)
const KIWIX_FILES = [exe('kiwix-serve'), exe('kiwix-manage'), exe('kiwix-search'), 'icudt74.dll']
const BODY = 'archive-bytes'
const SHA = createHash('sha256').update(BODY).digest('hex')
const KIWIX_SIZE = 18_301_924

/** Drops the family's declared files at the extract root (the flat-zip shape). */
const extractAll: ExtractFn = async (_archive, destDir) => {
  await mkdir(destDir, { recursive: true })
  for (const f of [BIN_NAME, WHISPER_BIN, ...KIWIX_FILES]) await writeFile(join(destDir, f), `bytes of ${f}`)
}

/** A minimal VALID transcriber manifest for the #497 case (JSON is YAML). */
const WHISPER_MANIFEST = {
  id: 'whisper-test',
  display_name: 'Whisper (test)',
  family: 'whisper',
  role: 'transcriber',
  format: 'ggml',
  runtime: 'whisper_cpp',
  license: 'mit',
  size_on_disk_gb: 0.1,
  recommended_min_ram_gb: 1,
  recommended_ram_gb: 2,
  recommended_context_tokens: 0,
  local_path: 'models/transcriber/whisper-test.bin',
  sha256: 'REPLACE_WITH_REAL_HASH',
  recommended_profiles: [],
  license_review: { status: 'approved', reviewed_by: 'test', reviewed_at: '2026-09-21', notes: '' }
}

/** A chat model whose weight is NOT on the drive: a developer start falls back to the demo runtime. */
const CHAT_MANIFEST = {
  ...WHISPER_MANIFEST,
  id: 'chat-test',
  display_name: 'Chat (test)',
  family: 'qwen',
  role: 'chat',
  format: 'gguf',
  runtime: 'llama_cpp',
  recommended_context_tokens: 4096,
  local_path: 'models/chat/chat-test.gguf'
}

interface Drive {
  root: string
  handlers: IpcHandlers
  manager: EngineDownloadManager
  fetchSpy: ReturnType<typeof vi.fn>
  reconcile: ReturnType<typeof vi.fn>
  ctx: AppContext
}

/**
 * #532: the selected chat model answering on the demo runtime — what runs while the engine is
 * missing or refused. `stop`/`start` record the restart the completed install must make.
 */
function demoRuntime(): { status: () => RuntimeStatus; activeModelId: () => string; stop: Mock; start: Mock } {
  return {
    ...START_READS,
    activeModelId: () => 'chat-test',
    status: () => ({ running: true, modelId: 'chat-test', backend: 'mock', startingModelId: null, port: null, healthy: true, message: 'Running' }),
    stop: vi.fn(async () => undefined),
    start: vi.fn(async () => ({ running: true, modelId: 'chat-test', port: null, healthy: true, message: 'Running' }))
  }
}

/** A drive whose yaml pins the chat engine + the optional kiwix_tools family for this host,
 *  with a policy that allows downloads and the network setting on; the engine IPC registered
 *  over a real DB. `ctx.zim` is a stub whose `reconcile` the completed-install hook must call.
 *  `withWhisper` (#497) also pins the whisper_cpp family and provisions the speech model's
 *  manifest + weight, so only the voice ENGINE is missing — the "Install voice engine" case.
 *  `kit` (#678) pins the chat engine as a prepared Kit has it: a vulkan main build, plus the
 *  `cpu/` safety net in its own folder (each its own archive URL).
 *  The engine pins are the app's own copy (`ctx.bundledManifestsDir`, #842). By default the yaml
 *  lives ONLY there and the drive's folder holds the model manifests alone, so every engine row in
 *  this file fails if a path reads the drive's copy. `appLlamaVersion` keeps the yaml on the drive
 *  too, as its stale pin, and gives the app a newer chat-engine pin with its own archive URL
 *  (`…-app.zip`): a new app copied onto a drive whose manifests were not refreshed, started through
 *  the launcher. */
function makeDrive(
  opts: {
    withWhisper?: boolean
    runtime?: unknown
    llamaVersion?: string
    /** The voice engine's pin, with `withWhisper` (default `wtest`, no tag shape). */
    whisperVersion?: string
    appLlamaVersion?: string
    extract?: ExtractFn
    kit?: boolean
  } = {}
): Drive {
  const root = freshRoot()
  const manifests = join(root, 'model-manifests')
  mkdirSync(manifests, { recursive: true })
  mkdirSync(join(root, 'config'), { recursive: true })
  // `models`: a developer may start a model whose weight is missing (the demo-runtime journey, #532).
  writeFileSync(
    join(root, 'config', 'policy.json'),
    JSON.stringify({
      network: { allow_model_downloads: true },
      models: { allow_unverified_models: true, require_manifest: true, require_sha256_match: false }
    })
  )
  writeFileSync(join(manifests, 'chat-test.yaml'), JSON.stringify(CHAT_MANIFEST))
  if (opts.withWhisper) {
    writeFileSync(join(manifests, 'whisper-test.yaml'), JSON.stringify(WHISPER_MANIFEST))
    mkdirSync(join(root, 'models', 'transcriber'), { recursive: true })
    writeFileSync(join(root, 'models', 'transcriber', 'whisper-test.bin'), 'ggml-bytes')
  }
  writeFileSync(
    join(manifests, 'runtime-sources.yaml'),
    stringify({
      llama_cpp: {
        version: opts.llamaVersion ?? 'btest',
        builds: opts.kit
          ? [
              { os: HOST_OS, arch: HOST_ARCH, backend: 'vulkan', url: 'https://example.test/llama-vulkan.zip', sha256: SHA, extract_to: `runtime/llama.cpp/${HOST_OS}` },
              { os: HOST_OS, arch: HOST_ARCH, backend: 'cpu', url: 'https://example.test/llama-cpu.zip', sha256: SHA, extract_to: `runtime/llama.cpp/${HOST_OS}/cpu` }
            ]
          : [{ os: HOST_OS, arch: HOST_ARCH, backend: 'cpu', url: 'https://example.test/llama.zip', sha256: SHA, extract_to: `runtime/llama.cpp/${HOST_OS}` }]
      },
      ...(opts.withWhisper
        ? {
            whisper_cpp: {
              version: opts.whisperVersion ?? 'wtest',
              builds: [{ os: HOST_OS, arch: HOST_ARCH, backend: 'cpu', url: 'https://example.test/whisper.zip', sha256: SHA, extract_to: `runtime/whisper.cpp/${HOST_OS}` }]
            }
          }
        : {}),
      kiwix_tools: {
        version: '3.8.1',
        optional: true,
        executables: ['kiwix-serve', 'kiwix-manage', 'kiwix-search'],
        builds: [
          {
            os: HOST_OS,
            arch: HOST_ARCH,
            backend: 'cpu',
            url: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_test-3.8.1.zip',
            sha256: SHA,
            size_bytes: KIWIX_SIZE,
            extract_to: `runtime/kiwix-tools/${HOST_OS}`,
            runtime_files: ['icudt74.dll']
          }
        ]
      }
    })
  )
  const drivePins = join(manifests, 'runtime-sources.yaml')
  const appManifests = join(root, 'app-bundle', 'model-manifests')
  mkdirSync(appManifests, { recursive: true })
  if (opts.appLlamaVersion) {
    const sources = parseYaml(readFileSync(drivePins, 'utf8')) as {
      llama_cpp: { version: string; builds: Array<{ url: string }> }
    }
    sources.llama_cpp.version = opts.appLlamaVersion
    for (const build of sources.llama_cpp.builds) build.url = build.url.replace(/\.zip$/, '-app.zip')
    writeFileSync(join(appManifests, 'runtime-sources.yaml'), stringify(sources))
  } else {
    renameSync(drivePins, join(appManifests, 'runtime-sources.yaml'))
  }
  const db = seededDb(root)
  updateSettings(db, { allowNetwork: true })
  const reconcile = vi.fn(async () => undefined)
  const fetchSpy = vi.fn(bodyFetch(BODY))
  const ctx = ctxWith(root, db, {
    paths: { rootPath: root, workspacePath: join(root, 'workspace'), configPath: join(root, 'config') },
    // F-28: the app's copy is the bundle, the drive's folder the overlay (it holds the model manifests here).
    manifestSources: { bundled: appManifests, overlay: manifests },
    bundledManifestsDir: appManifests,
    runtime: opts.runtime ?? { activeModelId: () => null, status: () => ({ running: false, modelId: null, startingModelId: null, port: null, healthy: false, message: '' }) },
    zim: { reconcile },
    // #497: the startup composition found no whisper-cli, so the slot is null until an install.
    transcriber: null
  })
  handlers.clear()
  const manager = new EngineDownloadManager({ fetchImpl: fetchSpy as unknown as FetchFn, extractImpl: opts.extract ?? extractAll })
  registerEngineIpc(ctx, manager)
  return { root, handlers, manager, fetchSpy, reconcile, ctx }
}

describe('a completed whisper_cpp install activates dictation without a restart (#497)', () => {
  it('fills the null transcriber slot the moment the voice engine is on the drive', async () => {
    const d = makeDrive({ withWhisper: true })
    expect(d.ctx.transcriber).toBeNull()
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['whisper_cpp'] })
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe('done')
    expect(existsSync(join(d.root, 'runtime', 'whisper.cpp', HOST_OS, WHISPER_BIN))).toBe(true)
    // The completed install re-ran the transcriber selector — binary + weights are both present now.
    await vi.waitFor(() => expect(d.ctx.transcriber).not.toBeNull(), { timeout: hangBudgetMs(5000) })
    expect(d.ctx.transcriber?.id).toBe('whisper-test')
    // Only the requested family was fetched; the packs reconcile is the kiwix hook's, not this one's.
    expect(d.fetchSpy).toHaveBeenCalledTimes(1)
    expect(d.reconcile).not.toHaveBeenCalled()
  })

  it('a chat-engine install leaves the slot alone (the speech model is still unusable without whisper-cli)', async () => {
    const d = makeDrive({ withWhisper: true })
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'] })
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe('done')
    await new Promise((r) => setTimeout(r, 20))
    expect(d.ctx.transcriber).toBeNull()
  })
})

async function settle(d: Drive, job: EngineDownloadJob): Promise<EngineDownloadJob> {
  await vi.waitFor(() => expect(['done', 'failed', 'cancelled']).toContain(d.manager.get(job.jobId).status), { timeout: hangBudgetMs(5000) })
  return d.manager.get(job.jobId)
}

const kiwixDir = (root: string): string => join(root, 'runtime', 'kiwix-tools', HOST_OS)
const llamaBin = (root: string): string => join(root, 'runtime', 'llama.cpp', HOST_OS, BIN_NAME)

afterEach(async () => {
  resetEngineProblemsForTest()
  await closePerformanceFixture()
})

describe('downloadEngine({ families }) — the consent step (#339 P8-2)', () => {
  it('installs the optional kiwix_tools family on an explicit request and reconciles the packs once afterwards', async () => {
    const d = makeDrive()
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe('done')
    for (const f of KIWIX_FILES) expect(existsSync(join(kiwixDir(d.root), f)), f).toBe(true)
    // Only the requested family: the chat engine was NOT fetched by a kiwix request.
    expect(existsSync(llamaBin(d.root))).toBe(false)
    expect(d.fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(d.fetchSpy.mock.calls[0]?.[0])).toContain('download.kiwix.org')
    // The completed install re-probes the packs with the new bundle — exactly once.
    await vi.waitFor(() => expect(d.reconcile).toHaveBeenCalledTimes(1), { timeout: hangBudgetMs(5000) })
  })

  // #782: the registrar hands settings:update its engine manager (the switch itself: core-model-ipc).
  it('switching internet access off stops the knowledge-pack tools install the IPC started', async () => {
    const d = makeDrive()
    d.fetchSpy.mockImplementation(hangingFetch('partial-archive'))
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })
    const started = result as EngineDownloadJob
    await vi.waitFor(() => expect(d.manager.get(started.jobId).receivedBytes).toBeGreaterThan(0), { timeout: hangBudgetMs(5000) })
    const onStopped = vi.fn()
    d.ctx.installsNetworkSwitched?.(false, onStopped)
    expect((await runToEnd(d.manager, started.jobId)).status).toBe('cancelled')
    expect(onStopped).toHaveBeenCalledOnce()
    expect(existsSync(join(kiwixDir(d.root), KIWIX_FILES[0]))).toBe(false)
    expect(d.reconcile).not.toHaveBeenCalled()
  })

  it('the argument-less call still never fetches kiwix_tools, and installing the chat engine reconciles nothing', async () => {
    const d = makeDrive()
    // #372: a new runtime binary may load what the old one could not — the completed
    // chat-engine install re-arms EVERY model the ladder latched as unloadable this session.
    latchModelLoad('a', 'unknown model architecture')
    latchModelLoad('b', 'unknown model architecture')
    const { result } = await invoke(d.handlers, IPC.downloadEngine)
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe('done')
    expect(existsSync(llamaBin(d.root))).toBe(true)
    expect(existsSync(kiwixDir(d.root))).toBe(false)
    expect(d.fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(d.fetchSpy.mock.calls[0]?.[0])).not.toContain('kiwix')
    await new Promise((r) => setTimeout(r, 20))
    expect(d.reconcile).not.toHaveBeenCalled()
    expect(modelLoadLatchReason('a')).toBeNull()
    expect(modelLoadLatchReason('b')).toBeNull()
  })

  it('installing only the optional kiwix_tools family leaves the #372 latch alone (no new chat runtime)', async () => {
    const d = makeDrive()
    latchModelLoad('a', 'unknown model architecture')
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe('done')
    await vi.waitFor(() => expect(d.reconcile).toHaveBeenCalledTimes(1), { timeout: hangBudgetMs(5000) })
    expect(modelLoadLatchReason('a')).toBe('unknown model architecture')
    clearModelLoadLatches()
  })

  // #715: the reconcile after a kiwix_tools install runs only while the workspace admits work.
  // The install listener runs in the same turn the job turns `done`, so "never called" is final.
  it('a lock that lands during the kiwix_tools install owns the teardown: the install completes and no pack reconcile follows', async () => {
    let atExtract!: () => void
    const reached = new Promise<void>((r) => (atExtract = r))
    let release!: () => void
    const parked = new Promise<void>((r) => (release = r))
    const d = makeDrive({
      extract: async (archive, destDir) => {
        atExtract()
        await parked
        await extractAll(archive, destDir)
      }
    })
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })
    await reached
    // The lock begins (AUD-02: the database is still open, the workspace no longer admits work).
    ;(d.ctx as { workspace: unknown }).workspace = workspaceStandIn({ locking: true })
    release()
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe('done')
    expect(existsSync(join(kiwixDir(d.root), KIWIX_FILES[0]!))).toBe(true)
    expect(d.reconcile).not.toHaveBeenCalled()
  })

  // #712: the new tools' first reconcile wakes kiwix-serve (the searchability probe), and a start
  // failure — like an fs error — names the workspace path. The warning carries the class only.
  it.each([
    ['the lock aborting it (AbortError) is not worth a warning', new DOMException('The knowledge-pack reconcile was cancelled', 'AbortError'), []],
    [
      'any other failure is logged as a class, never with its message — an fs error by its errno code, not its path (#712)',
      Object.assign(new Error("EACCES: permission denied, mkdir 'C:\\Users\\XSENTINEL_712\\workspace\\zim-transient'"), {
        code: 'EACCES'
      }),
      [{ error: 'Error:EACCES' }]
    ]
  ] as const)('a pack reconcile after the kiwix_tools install that rejects: %s', async (_name, error, warnings) => {
    const d = makeDrive()
    d.reconcile.mockImplementationOnce(async () => {
      throw error
    })
    const warn = vi.spyOn(log, 'warn')
    try {
      const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })
      expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
      expect(d.reconcile).toHaveBeenCalledTimes(1)
      // Attached after the handler's own catch, so this settles once that one has run.
      await (d.reconcile.mock.results[0]!.value as Promise<void>).catch(() => undefined)
      const logged = warn.mock.calls.filter((c) => c[0] === 'Knowledge-pack reconcile after the tools install failed')
      expect(logged.map((c) => c[1])).toEqual(warnings)
      expect(JSON.stringify(warn.mock.calls)).not.toContain('XSENTINEL_712')
    } finally {
      warn.mockRestore()
    }
  })

  it('refuses a malformed payload before any gate or network is touched', async () => {
    const d = makeDrive()
    const bad: unknown[] = [
      { families: ['../kiwix_tools'] },
      { families: ['kiwix-tools'] },
      { families: [] },
      { families: ['kiwix_tools', 'kiwix_tools'] },
      // An optional family never rides with a required one: the dialog sends kiwix alone,
      // the engine button sends nothing — a mixed payload blurs which request was consented.
      { families: ['llama_cpp', 'kiwix_tools'] },
      { families: 'kiwix_tools' },
      { families: { length: 1, 0: 'kiwix_tools' } },
      'kiwix_tools',
      ['kiwix_tools'],
      42,
      // #532: a reinstall names its families explicitly, never reaches an optional family, and
      // is a real boolean.
      { reinstall: true },
      { families: ['kiwix_tools'], reinstall: true },
      { families: ['llama_cpp'], reinstall: 'yes' }
    ]
    for (const payload of bad) {
      await expect(invoke(d.handlers, IPC.downloadEngine, payload), JSON.stringify(payload)).rejects.toThrow(/was not understood/i)
    }
    expect(d.fetchSpy).not.toHaveBeenCalled()
    expect(d.manager.activeJob()).toBeNull()
  })

  it('is refused while a kiwix child is registered in the sidecar PID registry, and admitted once it is gone', async () => {
    const d = makeDrive()
    registerSidecarChild(7339, 'kiwix_tools')
    try {
      await expect(invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })).rejects.toThrow(/knowledge-pack tools/i)
      expect(d.fetchSpy).not.toHaveBeenCalled()
      // A live kiwix child does not block the CHAT engine.
      const { result } = await invoke(d.handlers, IPC.downloadEngine)
      expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    } finally {
      unregisterSidecarChild(7339)
    }
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
  })

  // T8.8 E2 (r3 run 3 (b)): in pin-folder mode the install is not refused up front (its folder is not the copy that
  // runs); its switch asks the IPC's `stillRunning` before it removes the entry standing at the pin, and a live kiwix
  // child refuses it with release 1's words. The entry is cut short (no marker), so the tools are offered again.
  it('in pin-folder mode, a live kiwix child refuses the switch over a standing entry with release 1\u{2019}s words; the entry stays (T8.8 E2)', async () => {
    const d = makeDrive()
    const entry = `${kiwixDir(d.root)}@3.8.1`
    mkdirSync(entry, { recursive: true })
    writeFileSync(join(entry, KIWIX_FILES[0]!), 'the tools that run')
    registerSidecarChild(970_339, 'kiwix_tools')
    try {
      const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })
      const job = await settle(d, result as EngineDownloadJob)
      await vi.waitFor(() => expect(d.manager.activeJob()).toBeNull(), { timeout: hangBudgetMs(5000) })
      expect(job.status).toBe('failed')
      expect(job.error).toBe(tMain('main.engine.knowledgePackToolsRunning'))
      expect(d.manager.endOf(job.jobId)?.reason).toBe('notReplaced')
      expect(readFileSync(join(entry, KIWIX_FILES[0]!), 'utf8'), 'the entry as it was').toBe('the tools that run')
      expect(existsSync(`${entry}.new`), 'the stage removed').toBe(false)
      expect(d.reconcile).not.toHaveBeenCalled()
    } finally {
      unregisterSidecarChild(970_339)
    }
  })

  it('getEngineStatus states what the dialog shows: the pinned size, the code-side licence, the pinned URL, and installed flips', async () => {
    const d = makeDrive()
    const before = (await invoke(d.handlers, IPC.getEngineStatus)).result as EngineStatus
    expect(before.missingOptionalFamilies).toEqual(['kiwix_tools'])
    expect(before.optionalFamilies).toEqual([
      {
        family: 'kiwix_tools',
        version: '3.8.1',
        sizeBytes: KIWIX_SIZE,
        url: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_test-3.8.1.zip',
        license: 'GPL-3.0-or-later',
        installed: false
      }
    ])
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['kiwix_tools'] })
    await settle(d, result as EngineDownloadJob)
    const after = (await invoke(d.handlers, IPC.getEngineStatus)).result as EngineStatus
    expect(after.missingOptionalFamilies).toEqual([])
    expect(after.optionalFamilies?.[0]?.installed).toBe(true)
    // Readiness is still the chat family's fact alone (P8-1 ruling 3): kiwix changed nothing.
    expect(after.installed).toBe(false)
    expect(after.missingFamilies).toEqual(['llama_cpp'])
    // `installed` means EVERY declared file — the panel's own `toolsInstalled` needs serve AND
    // manage, and the consent row must never say "installed" while the panel says "missing".
    rmSync(join(kiwixDir(d.root), exe('kiwix-manage')))
    const half = (await invoke(d.handlers, IPC.getEngineStatus)).result as EngineStatus
    expect(half.optionalFamilies?.[0]?.installed).toBe(false)
  })

  it('every optional family the code declares carries the licence its consent dialog names, and it is the one the drive notices state', () => {
    const optional = SIDECAR_FAMILY_SPECS.filter((s) => s.optional === true)
    expect(optional.map((s) => s.family)).toEqual(['kiwix_tools'])
    for (const spec of optional) expect(spec.license, spec.family).toMatch(/^[A-Za-z0-9.+-]+$/)
    const notices = readFileSync(join(__dirname, '..', '..', '..', '..', 'DRIVE-NOTICES.md'), 'utf8')
    expect(notices).toContain(`### kiwix-tools 3.8.1 — ${SIDECAR_FAMILY_SPECS.find((s) => s.family === 'kiwix_tools')?.license}`)
  })
})

// #530: the  handler and the install hook's verdict/latch handling.
describe('engine load verdicts over IPC (#530)', () => {
  const LLAMA_PROBLEM = { family: 'llama_cpp', reason: 'library-missing', os: 'linux', name: 'libgomp.so.1', exit: 'exit code 127' } as const

  it('engine:recheck is registered and refuses while the workspace does not admit work', async () => {
    const d = makeDrive()
    expect(d.handlers.has(IPC.recheckEngine)).toBe(true)
    ;(d.ctx as unknown as { workspace: unknown }).workspace = workspaceStandIn({ unlocked: false })
    await expect(invoke(d.handlers, IPC.recheckEngine)).rejects.toThrow(/locked/i)
    ;(d.ctx as unknown as { workspace: unknown }).workspace = workspaceStandIn({ locking: true })
    await expect(invoke(d.handlers, IPC.recheckEngine)).rejects.toThrow(/locked/i)
  })

  it('engine:recheck with no verdicts answers an empty problem list', async () => {
    const d = makeDrive()
    const { result } = await invoke(d.handlers, IPC.recheckEngine)
    expect(result).toEqual({ problems: [] })
  })

  it('a completed chat-engine install drops the old binary verdict and re-arms the consumers', async () => {
    const d = makeDrive()
    const resetStartFailure = vi.fn()
    Object.assign(d.ctx, { embedder: { resetStartFailure }, reranker: { resetStartFailure }, vision: { resetStartFailure } })
    reportEngineProblem(LLAMA_PROBLEM, '/drive/runtime/llama.cpp/linux/llama-server')
    reportEngineProblem({ ...LLAMA_PROBLEM, family: 'whisper_cpp' }, '/drive/runtime/whisper.cpp/linux/whisper-cli')
    const { result } = await invoke(d.handlers, IPC.downloadEngine)
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    await vi.waitFor(() => expect(resetStartFailure).toHaveBeenCalledTimes(3), { timeout: hangBudgetMs(5000) })
    expect(engineProblemFor('llama_cpp')).toBeNull()
    // Only the family that was installed loses its verdict.
    expect(engineProblemFor('whisper_cpp')).not.toBeNull()
  })

  it('a completed voice-engine install drops only the voice verdict', async () => {
    const d = makeDrive({ withWhisper: true })
    reportEngineProblem(LLAMA_PROBLEM, '/drive/runtime/llama.cpp/linux/llama-server')
    reportEngineProblem({ ...LLAMA_PROBLEM, family: 'whisper_cpp' }, '/drive/runtime/whisper.cpp/linux/whisper-cli')
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['whisper_cpp'] })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(engineProblemFor('whisper_cpp')).toBeNull()
    expect(engineProblemFor('llama_cpp')).not.toBeNull()
  })
})

// #532: "Install the AI engine again" — the repair for an engine on the drive whose own files the
// OS loader found missing or damaged. Before it, a present engine with a current marker could never
// be installed again, and the demo runtime standing in for it counted as "a model is running".
describe('downloadEngine({ families, reinstall }) — the damaged-files repair (#532)', () => {
  const DAMAGED: EngineProblem = { family: 'llama_cpp', reason: 'files-damaged', os: HOST_OS, exit: 'exit code 0xC0000135' }

  /**
   * The chat engine as the drive was prepared: on it and current by its marker. Not a copy this
   * session's install put there — one of those refused as damaged is `afterInstall`, which is offered
   * no reinstall (#678 closed the handler's side of that rule).
   */
  async function installChatEngine(d: Drive): Promise<void> {
    const dir = join(d.root, 'runtime', 'llama.cpp', HOST_OS)
    await mkdir(dir, { recursive: true })
    writeFileSync(join(dir, BIN_NAME), 'the prepared copy')
    writeRuntimeMarker(dir, { version: 'btest', backend: 'cpu', os: HOST_OS, arch: HOST_ARCH })
  }

  it('re-fetches a present, current engine whose files are damaged: the old copy goes, cpu/ stays, the fresh copy is remembered', async () => {
    const d = makeDrive()
    await installChatEngine(d)
    const dir = join(d.root, 'runtime', 'llama.cpp', HOST_OS)
    writeFileSync(join(dir, 'leftover-of-the-old-copy.dll'), 'old')
    mkdirSync(join(dir, 'cpu'), { recursive: true })
    writeFileSync(join(dir, 'cpu', BIN_NAME), 'the safety net')
    // Without the flag a current engine is never installed again — the dead end #532 removes.
    await expect(invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'] })).rejects.toThrow(/already installed/i)
    reportEngineProblem(DAMAGED, llamaBin(d.root))

    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
    // The job says what it is, so the screen shows its progress in the banner that started it.
    expect(result).toMatchObject({ families: ['llama_cpp'], reinstall: true })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(d.fetchSpy).toHaveBeenCalledTimes(1)
    expect(existsSync(join(dir, 'leftover-of-the-old-copy.dll'))).toBe(false)
    expect(readFileSync(join(dir, 'cpu', BIN_NAME), 'utf8')).toBe('the safety net') // owner: main build only
    expect(engineProblemFor('llama_cpp')).toBeNull()
    // The fresh copy is the program every spawn site resolves: should IT be refused as damaged
    // too, the verdict says so — and the screen offers no second reinstall.
    reportEngineProblem(DAMAGED, llamaBin(d.root))
    expect(engineProblemFor('llama_cpp')?.afterInstall).toBe(true)
  })

  // #1028: the whole repair, with nothing injected. An install marker cut short (an interrupted copy) read as a
  // hand-placed bundle: the check was skipped, the engine started unchecked, no verdict was recorded, and so the
  // reinstall had "nothing to repair". Now the real check refuses the copy as damaged files, which is the offer.
  it('a chat engine whose install marker is cut short: the real check refuses it, and the reinstall repairs it (#1028)', async () => {
    const d = makeDrive()
    await installChatEngine(d)
    const dir = join(d.root, 'runtime', 'llama.cpp', HOST_OS)
    const whole = readFileSync(runtimeMarkerPath(dir), 'utf8')
    writeFileSync(runtimeMarkerPath(dir), whole.slice(0, Math.floor(whole.length / 2)))
    initBinaryVerification(false) // a packaged build: the check is enforced
    try {
      const spawned: string[] = []
      const spawn: SpawnFn = (command) => {
        spawned.push(command)
        const child = Object.assign(new EventEmitter(), { killed: false, kill: () => true })
        queueMicrotask(() => child.emit('close', 0, null)) // if (wrongly) started, it loads at once
        return child
      }
      // "Check again" (the same check the probe and every start make).
      expect(await checkProgramLoads('llama_cpp', llamaBin(d.root), ['--version'], { spawn, timeoutMs: 200 })).toBe('refused')
      expect(spawned).toEqual([])
      expect(engineProblemFor('llama_cpp')).toMatchObject({ reason: 'files-damaged', exit: 'not started' })

      const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
      expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
      expect(readRuntimeMarker(dir)).toMatchObject({ version: 'btest', backend: 'cpu' })
      expect(await verifyBinaryBeforeSpawn(llamaBin(d.root))).toBe('ok')
    } finally {
      verifierInert()
    }
  })

  // #1026: a security program that takes a file of the copy the app just installed. The verdict is about a fresh copy
  // (`afterInstall`), which refused every further reinstall although this damage is what a reinstall repairs.
  it('a fresh copy that loses a file after its install: the real check refuses it, and it can be installed again (#1026)', async () => {
    const d = makeDrive()
    await installChatEngine(d)
    initBinaryVerification(false) // a packaged build: the check is enforced
    try {
      reportEngineProblem(DAMAGED, llamaBin(d.root))
      const first = (await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })).result as EngineDownloadJob
      expect((await settle(d, first)).status).toBe('done')

      writeFileSync(llamaBin(d.root), 'changed since')
      const spawn: SpawnFn = () => {
        throw new Error('a changed program must not be started')
      }
      expect(await checkProgramLoads('llama_cpp', llamaBin(d.root), ['--version'], { spawn, timeoutMs: 200 })).toBe('refused')
      expect(engineProblemFor('llama_cpp')).toMatchObject({ reason: 'files-damaged', afterInstall: true })

      const again = (await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })).result as EngineDownloadJob
      expect((await settle(d, again)).status).toBe('done')
      expect(engineProblemFor('llama_cpp')).toBeNull()
      expect(await verifyBinaryBeforeSpawn(llamaBin(d.root))).toBe('ok')
    } finally {
      verifierInert()
    }
  })

  it.each<[string, EngineProblem | null]>([
    ['no verdict at all', null],
    ['a verdict a reinstall cannot fix (a missing system library)', { ...DAMAGED, reason: 'library-missing', name: 'libgomp.so.1' }],
    ['a damaged-files verdict for the OTHER engine only', { ...DAMAGED, family: 'whisper_cpp' }]
  ])('is refused with %s — nothing is fetched', async (_label, problem) => {
    const d = makeDrive()
    await installChatEngine(d)
    if (problem) reportEngineProblem(problem, '/drive/runtime/refused-program')
    await expect(
      invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
    ).rejects.toThrow(/nothing to repair/i)
    expect(d.fetchSpy).not.toHaveBeenCalled()
  })

  it('is admitted while the demo runtime stands in for the model, and the model restarts on the engine afterwards', async () => {
    const runtime = demoRuntime()
    const d = makeDrive({ runtime })
    // The engine is missing, so the selected model answers in demo mode — before #532 the install
    // was refused here with "stop the model first" (CODE-13's registered polish candidate).
    const { result } = await invoke(d.handlers, IPC.downloadEngine)
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    // As after a healed "Check again": the demo runtime is stopped and the same model started again.
    await vi.waitFor(() => expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({ modelId: 'chat-test' })), { timeout: hangBudgetMs(5000) })
    expect(runtime.stop).toHaveBeenCalledTimes(1)
    expect(runtime.stop.mock.invocationCallOrder[0]).toBeLessThan(runtime.start.mock.invocationCallOrder[0] ?? 0)
  })
})

// #678: on a Kit the ladder reaches the cpu/ net (rung 3) only after the main build's rungs 1–2 failed,
// and they can fail for a reason that is not the loader's (a damaged weight file). A cpu/ refusal is
// then the verdict's only report. The reinstall used to re-fetch the main build alone, leave cpu/
// damaged, and bring the same offer back with the next walk; with an import done, the embedder running
// from the healthy main build refused it outright ("stop the model first").
describe('downloadEngine({ families, reinstall }) on a Kit — the builds the OS refused (#678)', () => {
  const DAMAGED: EngineProblem = { family: 'llama_cpp', reason: 'files-damaged', os: HOST_OS, exit: 'exit code 0xC0000135' }
  const mainDir = (d: Drive): string => join(d.root, 'runtime', 'llama.cpp', HOST_OS)
  const cpuBin = (d: Drive): string => join(mainDir(d), 'cpu', BIN_NAME)
  const fetched = (d: Drive): string[] => d.fetchSpy.mock.calls.map(([url]) => String(url))

  /** A prepared Kit: the main build and the cpu/ net on the drive, each current by its marker. */
  function kitDrive(runtime?: unknown): Drive {
    const d = makeDrive({ kit: true, runtime })
    for (const [dir, backend] of [[mainDir(d), 'vulkan'], [join(mainDir(d), 'cpu'), 'cpu']] as const) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, BIN_NAME), `old ${backend}`)
      writeRuntimeMarker(dir, { version: 'btest', backend, os: HOST_OS, arch: HOST_ARCH })
    }
    return d
  }

  it('a verdict only the cpu/ net reported re-fetches the cpu/ net alone; its fresh copy refused again offers nothing more', async () => {
    const d = kitDrive()
    reportEngineProblem(DAMAGED, cpuBin(d))
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
    expect(result).toMatchObject({ families: ['llama_cpp'], reinstall: true })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(fetched(d)).toEqual(['https://example.test/llama-cpu.zip'])
    expect(readFileSync(cpuBin(d), 'utf8')).toBe(`bytes of ${BIN_NAME}`)
    expect(readFileSync(llamaBin(d.root), 'utf8')).toBe('old vulkan') // the main build ran fine: left as it was
    expect(engineProblemFor('llama_cpp')).toBeNull()
    // The fresh cpu/ copy refused as damaged too: its files are not the cause — no second reinstall,
    // on the screen (afterInstall) or through the handler.
    reportEngineProblem(DAMAGED, cpuBin(d))
    expect(engineProblemFor('llama_cpp')?.afterInstall).toBe(true)
    await expect(
      invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
    ).rejects.toThrow(/nothing to repair/i)
  })

  it('a verdict both builds reported re-fetches both, the main build first', async () => {
    const d = kitDrive()
    reportEngineProblem(DAMAGED, llamaBin(d.root)) // rungs 1–2
    reportEngineProblem(DAMAGED, cpuBin(d)) // rung 3
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(fetched(d)).toEqual(['https://example.test/llama-vulkan.zip', 'https://example.test/llama-cpu.zip'])
    for (const bin of [llamaBin(d.root), cpuBin(d)]) expect(readFileSync(bin, 'utf8')).toBe(`bytes of ${BIN_NAME}`)
  })

  it('a cpu/ net whose program is gone since it was refused (a failed attempt) is re-fetched all the same', async () => {
    const d = kitDrive()
    reportEngineProblem(DAMAGED, cpuBin(d))
    rmSync(cpuBin(d))
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(fetched(d)).toEqual(['https://example.test/llama-cpu.zip'])
    expect(existsSync(cpuBin(d))).toBe(true)
  })

  it('a refused cpu/ net this drive pins no cpu/ build for is refused — nothing is fetched, the main build is not replaced instead', async () => {
    const d = makeDrive() // the main build IS the processor build: no cpu/ net in the pin
    await mkdir(join(mainDir(d), 'cpu'), { recursive: true })
    writeFileSync(llamaBin(d.root), 'old cpu')
    writeFileSync(cpuBin(d), 'an older Kit’s cpu/ net')
    reportEngineProblem(DAMAGED, cpuBin(d))
    await expect(
      invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
    ).rejects.toThrow(/no ai-engine build/i)
    expect(d.fetchSpy).not.toHaveBeenCalled()
  })

  // The helpers (embedder, reranker, vision, translation) run the main build only; the chat ladder's
  // rung 3 runs the cpu/ net, and the status cannot tell that rung from the main build's.
  it.each<[string, 'main' | 'cpu', 'helper' | 'chat', boolean]>([
    ['the cpu/ net is admitted while the embedder runs from the main build', 'cpu', 'helper', true],
    ['the main build is refused while the embedder runs from it', 'main', 'helper', false],
    ['the cpu/ net is refused while a model runs on the engine', 'cpu', 'chat', false]
  ])('the in-use guard, per build: %s', async (_label, refused, user, admitted) => {
    const chat = { activeModelId: () => 'chat-test', status: () => ({ running: true, modelId: 'chat-test', backend: 'cpu', startingModelId: null, port: 1, healthy: true, message: 'Running' }) }
    const d = kitDrive(user === 'chat' ? chat : undefined)
    reportEngineProblem(DAMAGED, refused === 'cpu' ? cpuBin(d) : llamaBin(d.root))
    const embedderPid = 970_678
    if (user === 'helper') registerSidecarChild(embedderPid, 'llama_cpp')
    try {
      const request = invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], reinstall: true })
      if (admitted) {
        expect((await settle(d, (await request).result as EngineDownloadJob)).status).toBe('done')
      } else {
        await expect(request).rejects.toThrow(/while a model is running/i)
        expect(d.fetchSpy).not.toHaveBeenCalled()
      }
    } finally {
      unregisterSidecarChild(embedderPid)
    }
  })
})

// #516: "Update the AI engine" through the real handler. The model keeps answering through the
// download; only then is everything that runs from the engine folder paused, the files swapped,
// and the model started again — and work in progress refuses the update rather than being cut off.
describe('downloadEngine({ families, update }) — pause, update, resume (#516)', () => {
  /** A model answering on the REAL engine; `stop`/`start` flip it the way the manager does. */
  function liveRuntime(): { status: () => RuntimeStatus; activeModelId: () => string | null; stop: Mock; start: Mock } {
    let running = true
    const status = (): RuntimeStatus =>
      running
        ? { running: true, modelId: 'chat-test', backend: 'gpu', startingModelId: null, port: 1, healthy: true, message: 'Running' }
        : { running: false, modelId: null, startingModelId: null, port: null, healthy: false, message: 'Stopped' }
    return {
      ...START_READS,
      status,
      activeModelId: () => (running ? 'chat-test' : null),
      stop: vi.fn(async () => {
        running = false
      }),
      start: vi.fn(async () => {
        running = true
        return status()
      })
    }
  }
  /** The engine's other users, as the pause sees them. */
  function helpers(): Record<string, Record<string, Mock>> {
    return {
      embedder: { suspend: vi.fn(async () => undefined), resetStartFailure: vi.fn() },
      reranker: { suspend: vi.fn(async () => undefined), resetStartFailure: vi.fn() },
      vision: { stop: vi.fn(async () => undefined), releaseRuntime: vi.fn(async () => undefined), resetStartFailure: vi.fn() },
      translator: { suspend: vi.fn(async () => undefined) }
    }
  }
  /** An older chat engine on the drive (the pin is b200). */
  function withOlderEngine(d: Drive): void {
    const dir = join(d.root, 'runtime', 'llama.cpp', HOST_OS)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, BIN_NAME), 'old engine')
    writeRuntimeMarker(dir, { version: 'b150', backend: 'cpu', os: HOST_OS, arch: HOST_ARCH })
  }
  const versionOnDrive = (d: Drive): string =>
    (JSON.parse(readFileSync(join(d.root, 'runtime', 'llama.cpp', HOST_OS, '.hilbertraum-runtime.json'), 'utf8')) as { version: string }).version

  it('downloads first, then pauses the model and every engine helper, swaps the files and starts the model again', async () => {
    const runtime = liveRuntime()
    const d = makeDrive({ runtime, llamaVersion: 'b200' })
    const h = helpers()
    Object.assign(d.ctx, h)
    withOlderEngine(d)
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true })
    expect(result).toMatchObject({ families: ['llama_cpp'], update: true })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(versionOnDrive(d)).toBe('b200')
    // The model kept answering through the download: it was stopped only after the archive arrived.
    expect(runtime.stop).toHaveBeenCalledTimes(1)
    expect(d.fetchSpy.mock.invocationCallOrder[0]).toBeLessThan(runtime.stop.mock.invocationCallOrder[0] ?? 0)
    // …and the same model comes back on the new engine…
    await vi.waitFor(() => expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({ modelId: 'chat-test' })), { timeout: hangBudgetMs(5000) })
    // …after every helper running from that folder was paused for the swap. (A model start
    // suspends the reranker again as any switch does, so only the first call is the pause.)
    for (const pause of [h.embedder.suspend, h.reranker.suspend, h.vision.releaseRuntime, h.translator.suspend]) {
      expect(pause.mock.invocationCallOrder[0]).toBeLessThan(runtime.start.mock.invocationCallOrder[0] ?? 0)
    }
    // Vision lets its idle sidecar go; it is never the lock-time stop() that purges finished answers.
    expect(h.vision.stop).not.toHaveBeenCalled()
  })

  // App-update T8.5a (record §6.6 "The switch" (b) and (f): "the users of the family's copy, when idle, paused as #516
  // pauses them"; "every end of a switch that paused resumes what it paused"): in pin-folder mode (`updates/previous/`
  // holds an app) the same update writes `<os>@<P>/` and leaves release 1's `<os>/` as it was, and the IPC's switch
  // hooks pause the model and its helpers after the download and start the same model again. The switch's own rules are
  // engine-pins/install.json's (engine-pins-golden.test.ts); this row is the IPC's wiring of its hooks.
  it('in pin-folder mode: the pin folder written, release 1\u{2019}s copy kept, the model paused after the download and started again (T8.5a)', async () => {
    const runtime = liveRuntime()
    const d = makeDrive({ runtime, llamaVersion: 'b200' })
    const h = helpers()
    Object.assign(d.ctx, h)
    withOlderEngine(d)
    mkdirSync(join(d.root, 'updates', 'previous'), { recursive: true })
    writeFileSync(join(d.root, 'updates', 'previous', 'HilbertRaum-1.0.0-portable.exe'), 'an app')
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(versionOnDrive(d), 'release 1\u{2019}s copy as it was').toBe('b150')
    const pinFolder = join(d.root, 'runtime', 'llama.cpp', `${HOST_OS}@b200`)
    expect(readRuntimeMarker(pinFolder)?.version).toBe('b200')
    expect(existsSync(join(pinFolder, BIN_NAME))).toBe(true)
    expect(runtime.stop).toHaveBeenCalledTimes(1)
    expect(d.fetchSpy.mock.invocationCallOrder[0]).toBeLessThan(runtime.stop.mock.invocationCallOrder[0] ?? 0)
    await vi.waitFor(() => expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({ modelId: 'chat-test' })), { timeout: hangBudgetMs(5000) })
    for (const pause of [h.embedder.suspend, h.reranker.suspend, h.vision.releaseRuntime, h.translator.suspend]) {
      expect(pause.mock.invocationCallOrder[0]).toBeLessThan(runtime.start.mock.invocationCallOrder[0] ?? 0)
    }
  })

  // App-update T8.5a (record §6.5 "When the offer stands"): `engine:status` answers with the offer's `afterUpdate` (this
  // system's trigger holds for the running version the composition root set, and `updates/previous/` holds an app) and
  // `interrupted`. Their values are engine-offer/offer.json's (engine-pins-golden.test.ts); this row is the handler's.
  it('getEngineStatus carries the offer\u{2019}s `afterUpdate` for the running version, and `interrupted` (T8.5a)', async () => {
    const d = makeDrive({ llamaVersion: 'b200' })
    withOlderEngine(d)
    mkdirSync(join(d.root, 'updates', 'previous'), { recursive: true })
    writeFileSync(join(d.root, 'updates', 'previous', 'HilbertRaum-1.0.0-portable.exe'), 'an app')
    const read = async (): Promise<EngineStatus> => (await invoke(d.handlers, IPC.getEngineStatus)).result as EngineStatus
    setEngineOfferRunningVersion('1.1.0')
    try {
      writeFileSync(join(d.root, 'updates', 'unconfirmed.txt'), '1.1.0 0123456789abcdef\n')
      expect(await read(), 'not yet confirmed on this system').toMatchObject({ afterUpdate: false, interrupted: false })
      mkdirSync(join(d.root, 'updates', 'confirmed'))
      writeFileSync(join(d.root, 'updates', 'confirmed', `1.1.0_${process.platform}`), '')
      const status = await read()
      expect(status).toMatchObject({ afterUpdate: true, interrupted: false })
      expect(status.engineVersions?.find((v) => v.family === 'llama_cpp')).toMatchObject({ installed: 'b150', pinned: 'b200', relation: 'older' })
    } finally {
      setEngineOfferRunningVersion('')
    }
  })

  // #1000 split this row by design: its "failed swap" was a failing extraction, which now ends the job
  // before the pause, so the model is never stopped for it.
  it('a failed unpack never stops the model: nothing is paused or restarted, and the engine stays as it was', async () => {
    const runtime = liveRuntime()
    const d = makeDrive({
      runtime,
      llamaVersion: 'b200',
      extract: async () => {
        throw new Error('tar exited with code 1')
      }
    })
    const h = helpers()
    Object.assign(d.ctx, h)
    withOlderEngine(d)
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('failed')
    await vi.waitFor(() => expect(d.manager.activeJob()).toBeNull(), { timeout: hangBudgetMs(5000) })
    expect(runtime.stop).not.toHaveBeenCalled()
    expect(h.embedder.suspend).not.toHaveBeenCalled()
    expect(runtime.start).not.toHaveBeenCalled()
    expect(versionOnDrive(d)).toBe('b150')
  })

  // …and a swap that fails after the pause still brings the model back. Here an antivirus took the new
  // program from the staged copy while the model was stopping: the check before the swap refuses it.
  it('a failed swap still brings the model back (on the engine left on the drive)', async () => {
    const runtime = liveRuntime()
    const d = makeDrive({ runtime, llamaVersion: 'b200' })
    Object.assign(d.ctx, helpers())
    withOlderEngine(d)
    const staged = join(d.root, 'runtime', 'llama.cpp', `${HOST_OS}.new`, BIN_NAME)
    const stop = runtime.stop.getMockImplementation()
    runtime.stop.mockImplementation(async (...args: unknown[]) => {
      rmSync(staged, { force: true })
      return stop?.(...args)
    })
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true })
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe('failed')
    expect(job.error).toBe(tMain('main.engine.extractFailed'))
    expect(runtime.stop).toHaveBeenCalledTimes(1)
    expect(versionOnDrive(d)).toBe('b150')
    await vi.waitFor(() => expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({ modelId: 'chat-test' })), { timeout: hangBudgetMs(5000) })
  })

  it.each<[string, (ctx: AppContext) => void]>([
    ['a document task is queued or running', (ctx) => Object.assign(ctx, { docTasks: { hasActiveTask: () => true } })],
    ['an import is running', (ctx) => Object.assign(ctx, { ingestionActive: () => true })],
    ['a document translation is running', (ctx) => Object.assign(ctx, { translateJobs: { getActiveJob: () => ({ jobId: 't1' }) } })],
    ['an image analysis is running', (ctx) => Object.assign(ctx, { vision: { hasActiveJob: () => true } })],
    // The local API's external lane holds no in-app stream and no span: only the runtime's own gate knows.
    ['a local-API completion is streaming', (ctx) => Object.assign(ctx.runtime, { isGenerating: () => true })],
    [
      'a model is still starting',
      (ctx) => {
        const status = ctx.runtime.status.bind(ctx.runtime)
        Object.assign(ctx.runtime, { status: () => ({ ...status(), startingModelId: 'chat-test' }) })
      }
    ],
    [
      // #599: before the load, the start checks the weights (minutes on a freshly copied drive); an
      // update then would resume the previous model behind the user's back and could undo a switch.
      'a model start is still checking its files',
      (ctx) => {
        const status = ctx.runtime.status.bind(ctx.runtime)
        Object.assign(ctx.runtime, { status: () => ({ ...status(), startRequested: true }) })
      }
    ]
  ])('is refused while %s — nothing is fetched, nothing is paused', async (_label, busy) => {
    const runtime = liveRuntime()
    const d = makeDrive({ runtime, llamaVersion: 'b200' })
    Object.assign(d.ctx, helpers())
    withOlderEngine(d)
    busy(d.ctx)
    await expect(
      invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true })
    ).rejects.toThrow(/in use right now/i)
    expect(d.fetchSpy).not.toHaveBeenCalled()
    expect(runtime.stop).not.toHaveBeenCalled()
  })

  // #842: a launcher start points the drive overlay (F-28) at the drive's `model-manifests/`, which a new
  // app copied onto the drive by hand leaves as it was: its yaml still pins the engine that is on the
  // drive. The status, the update and the plain install all take the app's own pin all the same.
  it('offers the update against the app’s pin when the drive’s yaml still pins the engine on it (#842)', async () => {
    const runtime = liveRuntime()
    const d = makeDrive({ runtime, llamaVersion: 'b150', appLlamaVersion: 'b200' })
    Object.assign(d.ctx, helpers())
    withOlderEngine(d) // b150: current by the drive's yaml, older by the app's
    const status = (await invoke(d.handlers, IPC.getEngineStatus)).result as EngineStatus
    expect(status.version).toBe('b200')
    expect(status.engineVersions?.find((v) => v.family === 'llama_cpp')).toMatchObject({
      installed: 'b150',
      pinned: 'b200',
      relation: 'older'
    })
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true })
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(d.fetchSpy.mock.calls.map(([url]) => String(url))).toEqual(['https://example.test/llama-app.zip'])
    expect(versionOnDrive(d)).toBe('b200')
  })

  it('installs a missing engine from the app’s pin, not the drive’s (#842)', async () => {
    const d = makeDrive({ llamaVersion: 'b150', appLlamaVersion: 'b200' })
    const { result } = await invoke(d.handlers, IPC.downloadEngine)
    expect((await settle(d, result as EngineDownloadJob)).status).toBe('done')
    expect(d.fetchSpy.mock.calls.map(([url]) => String(url))).toEqual(['https://example.test/llama-app.zip'])
    expect(versionOnDrive(d)).toBe('b200')
  })

  it('work that starts during the download refuses the swap at the pause — the old engine stays and keeps answering', async () => {
    const runtime = liveRuntime()
    const d = makeDrive({ runtime, llamaVersion: 'b200' })
    Object.assign(d.ctx, helpers())
    withOlderEngine(d)
    let importing = false
    Object.assign(d.ctx, { ingestionActive: () => importing })
    d.fetchSpy.mockImplementation(async () => {
      importing = true // an import began while the archive downloaded
      return new Response(BODY, { status: 200, headers: { 'content-length': String(BODY.length) } })
    })
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true })
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe('failed')
    expect(job.error).toMatch(/in use right now/i)
    expect(versionOnDrive(d)).toBe('b150')
    expect(runtime.stop).not.toHaveBeenCalled()
  })

  // T8.8 E2 (r1 m2, r3 MN-2): the pin-folder switch asks the IPC's `stillRunning` after its pause, by the tests #516's
  // `beforeReplace` makes: an engine helper whose child outlived the pause (still in the sidecar registry) refuses the
  // switch before the entry standing at the pin is removed. The entry is in08's shape (a program, no marker), so the
  // lookup still runs release 1's b150 and the update stands. The job ends as the busy refusal; the model comes back.
  it('in pin-folder mode, a helper still running after the pause refuses the switch over the standing entry; the model comes back (T8.8 E2)', async () => {
    const runtime = liveRuntime()
    const d = makeDrive({ runtime, llamaVersion: 'b200' })
    Object.assign(d.ctx, helpers())
    withOlderEngine(d)
    const entry = join(d.root, 'runtime', 'llama.cpp', `${HOST_OS}@b200`)
    mkdirSync(entry, { recursive: true })
    writeFileSync(join(entry, BIN_NAME), 'the program a helper runs')
    registerSidecarChild(970_516, 'llama_cpp')
    try {
      const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true })
      const job = await settle(d, result as EngineDownloadJob)
      await vi.waitFor(() => expect(d.manager.activeJob()).toBeNull(), { timeout: hangBudgetMs(5000) })
      expect(job.status).toBe('failed')
      expect(job.error).toBe(tMain('main.engine.updateBusy'))
      expect(d.manager.endOf(job.jobId)?.reason).toBe('notReplaced')
      expect(readFileSync(join(entry, BIN_NAME), 'utf8'), 'the entry as it was').toBe('the program a helper runs')
      expect(existsSync(`${entry}.new`), 'the stage removed').toBe(false)
      expect(runtime.stop, 'the pause').toHaveBeenCalledTimes(1)
      await vi.waitFor(() => expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({ modelId: 'chat-test' })), { timeout: hangBudgetMs(5000) })
    } finally {
      unregisterSidecarChild(970_516)
    }
  })

  // T8.8 E4 (r1 run 3): one update job of two families, the chat engine into its pin folder (an entry stands at
  // `<os>@b200`: an empty folder) and the voice engine by release 1's own install into `<os>/`. The pin switch pauses
  // the model and its install hook brings it back; release 1's `beforeReplace` then pauses it again. The model comes
  // back at the job's end, done or failed. The voice archive's download waits until the model is back, as on a drive.
  it.each([
    ['done', false],
    ['failed', true]
  ] as const)('a job of a pin folder and release 1\u{2019}s own install: the model paused twice comes back at the end (%s) (T8.8 E4)', async (status, failVoiceStage) => {
    const runtime = liveRuntime()
    const d = makeDrive({ runtime, llamaVersion: 'b200', withWhisper: true, whisperVersion: 'v1.8.7' })
    Object.assign(d.ctx, helpers())
    withOlderEngine(d)
    mkdirSync(join(d.root, 'runtime', 'llama.cpp', `${HOST_OS}@b200`), { recursive: true })
    const voice = join(d.root, 'runtime', 'whisper.cpp', HOST_OS)
    mkdirSync(voice, { recursive: true })
    writeFileSync(join(voice, WHISPER_BIN), 'old voice engine')
    writeRuntimeMarker(voice, { version: 'v1.8.6', backend: 'cpu', os: HOST_OS, arch: HOST_ARCH })
    let back!: () => void
    const backAgain = new Promise<void>((resolve) => (back = resolve))
    const start = runtime.start.getMockImplementation()
    runtime.start.mockImplementation(async (...args: unknown[]) => {
      const answer = await start?.(...args)
      back()
      return answer
    })
    if (failVoiceStage) {
      // An antivirus takes the staged voice program while the second pause stops the model (as in "a failed swap still
      // brings the model back").
      const stop = runtime.stop.getMockImplementation()
      let stops = 0
      runtime.stop.mockImplementation(async (...args: unknown[]) => {
        if (++stops === 2) rmSync(join(d.root, 'runtime', 'whisper.cpp', `${HOST_OS}.new`, WHISPER_BIN), { force: true })
        return stop?.(...args)
      })
    }
    const plain = bodyFetch(BODY)
    d.fetchSpy.mockImplementation(async (url: unknown, init?: unknown) => {
      if (String(url).includes('whisper')) await within(backAgain, 'the model back after the chat engine\u{2019}s switch')
      return plain(url as string, init as RequestInit)
    })
    const { result } = await invoke(d.handlers, IPC.downloadEngine, { families: ['llama_cpp', 'whisper_cpp'], update: true })
    const job = await settle(d, result as EngineDownloadJob)
    expect(job.status).toBe(status)
    expect(readRuntimeMarker(join(d.root, 'runtime', 'llama.cpp', `${HOST_OS}@b200`))?.version, 'the chat engine\u{2019}s pin folder').toBe('b200')
    expect(runtime.stop, 'the pin switch\u{2019}s pause, then release 1\u{2019}s').toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(runtime.status().running, 'the model back at the end').toBe(true), { timeout: hangBudgetMs(5000) })
    expect(runtime.start).toHaveBeenCalledTimes(2)
  })
})
