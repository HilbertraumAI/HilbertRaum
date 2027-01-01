import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest'
import { promptCacheServerArgs } from '../../src/shared/prompt-cache-rules'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stringify } from 'yaml'

// IPC-layer tests for registerCoreIpc + registerModelIpc: the locked-workspace network
// fallback (the offline ceiling must hold pre-unlock, when allowNetwork is unreadable) and
// the model handler guards (no manifests dir → empty list; unknown model id → throw).

const ipcState = vi.hoisted(() => ({
  handlers: new Map<string, unknown>(),
  clipboardText: null as string | null,
  clipboardThrows: false,
  quits: 0
}))
const saveDialog = await vi.hoisted(async () => (await import('../helpers/save-dialog')).saveDialogFake())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  app: {
    getVersion: () => '0.0.0-test',
    quit: () => {
      ipcState.quits += 1
    }
  },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showSaveDialog: saveDialog.showSaveDialog },
  // As Electron 44 and later write: a promise, settled only some turns after the call.
  clipboard: {
    writeText: async (text: string) => {
      await new Promise((resolve) => setImmediate(resolve))
      if (ipcState.clipboardThrows) throw new Error('clipboard unavailable')
      ipcState.clipboardText = text
    }
  }
}))

// AUD-03: a controllable gate around `computeInstallState` — the long pre-start window
// `startModelRuntime` spends hashing a multi-GB GGUF (minutes on a cold checksum cache: the first
// unlock of a prepared or freshly-copied drive, since a copy changes mtime and invalidates the
// size+mtime cache). Wrapping the real implementation (default: no gate) lets a test hold a start
// INSIDE that window and complete a workspace lock underneath it, exactly as a real user would.
const hashGate = vi.hoisted(() => ({ hold: null as Promise<void> | null }))
vi.mock('../../src/main/services/models', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/services/models')>()
  return {
    ...actual,
    computeInstallState: async (
      ...args: Parameters<typeof actual.computeInstallState>
    ): ReturnType<typeof actual.computeInstallState> => {
      const state = await actual.computeInstallState(...args)
      if (hashGate.hold) await hashGate.hold
      return state
    }
  }
})

import { registerCoreIpc } from '../../src/main/ipc/registerCoreIpc'
import { maybeAutoStartActiveModel, registerModelIpc } from '../../src/main/ipc/registerModelIpc'
import { IPC } from '../../src/shared/ipc'
import { checksumCacheStats, discoverManifests, machineRamGb, primeChecksum } from '../../src/main/services/models'
import { applyUiLanguageSetting } from '../../src/main/services/i18n'
import { clearModelLoadLatches, latchModelLoad, modelLoadLatchReason } from '../../src/main/services/runtime/factory'
import type { Db } from '../../src/main/services/db'
import { recordChecksumRead, resetEffectiveReadForTests } from '../../src/main/services/read-speed'
import { getSettings, updateSettings } from '../../src/main/services/settings'
import type { AppSettings, AppStatus, ModelInfo, RuntimeStatus, WorkspaceStateInfo } from '../../src/shared/types'
import { RuntimeManager } from '../../src/main/services/runtime'
import type { AppContext } from '../../src/main/services/context'
import { t, type MessageKey, type MessageParams } from '../../src/shared/i18n'
import { reportEngineProblem, resetEngineProblemsForTest } from '../../src/main/services/runtime/engine-load'
import { ANY_SENDER, invoke, invokeWithEvent, makeEvent, type IpcHandlers } from '../helpers/ipc'
import { CARDS, CATALOG_MANIFESTS, committingRuntime, START_READS, writeChatManifest } from '../helpers/performance-fixture'
import { seededFreshDb } from '../helpers/seeded-db'
import { LlamaReranker } from '../../src/main/services/reranker/llama'
import { TranslationRuntime, isTranslationStartError } from '../../src/main/services/translation/runtime'
import { afterModelInstalled, shouldReplaceTranslator } from '../../src/main/services/compose-services'
import { createModelStartCheck } from '../../src/main/services/model-start-check'
import { fakeSpawn, sseBody } from '../helpers/fake-sidecar'
import type { ChildProcessLike } from '../../src/main/services/runtime/sidecar'
import {
  resolveRerankerDevicePosture,
  snapshotRerankerOccupancy,
  createPendingModelSwitchCounter
} from '../../src/main/services/rag/device-posture'
import { attachVaultKey, detachVaultKey, initLogging, log, usesPlaintextLog } from '../../src/main/services/logging'
import { setLogRedactionRoots } from '../../src/main/services/log-redact'
import { decrypt, deserializeBlob } from '../../src/main/services/security/crypto'
import { createLocalApiServer } from '../../src/main/services/local-api/lifecycle'
import type { MainSettingsKey, RendererSettingsPatch } from '../../src/shared/settings-writers'
import { benchmarkResult, modelPlacement } from '../helpers/benchmark-records'
import { manifestsDirWith, rawManifest, writeManifest } from '../helpers/manifest-fixtures'
import { bundleOnly, NO_MANIFEST_SOURCES } from '../helpers/manifest-sources'
import { until } from '../helpers/hang-budget'
import { freePort } from '../helpers/local-api-harness'
import { canMakeUnreadable, makeUnreadable } from '../helpers/unreadable-dir'
import { workspaceStandIn, type WorkspaceStandIn } from '../helpers/workspace-stand-in'

const handlers = ipcState.handlers as unknown as IpcHandlers

const seededDb = (): Db => seededFreshDb('coreipc')

function bogusConfigDir(): string {
  return join(tmpdir(), 'hilbertraum-no-such-config-dir')
}

afterEach(() => resetEngineProblemsForTest())

beforeEach(() => {
  ipcState.handlers.clear()
  ipcState.clipboardText = null
  ipcState.clipboardThrows = false
  ipcState.quits = 0
  saveDialog.reset()
})

describe('registerCoreIpc', () => {
  it('getAppStatus keeps the offline ceiling while the workspace is locked', async () => {
    const lockedWorkspace = {
      ...workspaceStandIn({ unlocked: false }),
      getState: (): WorkspaceStateInfo => ({
        state: 'locked',
        mode: null,
        plaintextAllowed: false,
        encryptionRequired: true
      })
    }
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: { configPath: bogusConfigDir() },
      workspace: lockedWorkspace
    } as unknown as AppContext
    registerCoreIpc(ctx)

    const { result } = await invoke(handlers, IPC.getAppStatus)
    const status = result as AppStatus
    // No policy file + locked DB → deny-by-default ceiling: offline, no network, not ready.
    expect(status.offlineMode).toBe(true)
    expect(status.networkAllowed).toBe(false)
    expect(status.workspaceReady).toBe(false)
    expect(status.activeModelId).toBeNull()
    expect(status.hardwareProfile).toBe('UNKNOWN')
    // No translator composed → no device outcome (issue #42 reopen), never a crash.
    expect(status.translationDevice).toBeNull()
    // No OCR engine composed → the language files are missing (#232 `ocrState`).
    expect(status.ocrAvailable).toBe(false)
    expect(status.ocrState).toBe('missing')
  })

  // #232: `ocrAvailable` was `ctx.ocrEngine != null` — a nullness
  // check on a stable object, so a packaged engine whose worker could not load (or died after a
  // passing probe) kept reporting true. The flag now reads the engine's execution state.
  it('getAppStatus reports ocrAvailable from the engine’s execution state, not its presence (#232)', async () => {
    const lockedWorkspace = {
      ...workspaceStandIn({ unlocked: false }),
      getState: (): WorkspaceStateInfo => ({
        state: 'locked',
        mode: null,
        plaintextAllowed: false,
        encryptionRequired: true
      })
    }
    const statusWith = async (ocrEngine: unknown): Promise<AppStatus> => {
      const ctx = {
        trustedSenders: ANY_SENDER,
        paths: { configPath: bogusConfigDir() },
        workspace: lockedWorkspace,
        ocrEngine
      } as unknown as AppContext
      registerCoreIpc(ctx)
      const { result } = await invoke(handlers, IPC.getAppStatus)
      return result as AppStatus
    }
    const engine = (state: string) => ({
      id: 'fake',
      languages: ['eng'],
      availability: () => state,
      recognize: async () => ({ text: '', confidence: null })
    })
    const unavailable = await statusWith(engine('unavailable'))
    expect(unavailable.ocrAvailable).toBe(false)
    expect(unavailable.ocrState).toBe('unavailable')
    const probing = await statusWith(engine('probing'))
    expect(probing.ocrAvailable).toBe(false)
    expect(probing.ocrState).toBe('probing')
    const available = await statusWith(engine('available'))
    expect(available.ocrAvailable).toBe(true)
    expect(available.ocrState).toBe('available')
  })

  // #527: the composer hint names the missing piece. The reason is stored on ctx with the slot
  // (startup + the install hooks) and only READ here — this handler is polled by the shell.
  it('getAppStatus reports why dictation is unavailable, and null once a transcriber is selected (#527)', async () => {
    const lockedWorkspace = {
      ...workspaceStandIn({ unlocked: false }),
      getState: (): WorkspaceStateInfo => ({
        state: 'locked',
        mode: null,
        plaintextAllowed: false,
        encryptionRequired: true
      })
    }
    const statusWith = async (slot: Record<string, unknown>): Promise<AppStatus> => {
      const ctx = {
        trustedSenders: ANY_SENDER,
        paths: { configPath: bogusConfigDir() },
        workspace: lockedWorkspace,
        ...slot
      } as unknown as AppContext
      registerCoreIpc(ctx)
      const { result } = await invoke(handlers, IPC.getAppStatus)
      return result as AppStatus
    }
    for (const missing of ['model', 'engine', 'model-and-engine', 'engine-unsupported'] as const) {
      const status = await statusWith({ transcriber: null, transcriberMissing: missing })
      expect(status.dictationAvailable).toBe(false)
      expect(status.transcriberMissing).toBe(missing)
    }
    // A live transcriber wins over a stale reason; an unset reason reads as the model copy.
    const live = await statusWith({
      transcriber: { id: 'w', transcribe: async () => [] },
      transcriberMissing: 'engine'
    })
    expect(live.dictationAvailable).toBe(true)
    expect(live.transcriberMissing).toBeNull()
    expect((await statusWith({ transcriber: null })).transcriberMissing).toBe('model')
  })

  // #530: the engine load verdicts ride getAppStatus — empty normally, the chat engine first.
  it('getAppStatus lists the engine problems a spawn reported this session (#530)', async () => {
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: { configPath: bogusConfigDir() },
      workspace: {
        ...workspaceStandIn({ unlocked: false }),
        getState: (): WorkspaceStateInfo => ({ state: 'locked', mode: null, plaintextAllowed: false, encryptionRequired: true })
      }
    } as unknown as AppContext
    registerCoreIpc(ctx)
    expect(((await invoke(handlers, IPC.getAppStatus)).result as AppStatus).engineProblems).toEqual([])
    const whisper = { family: 'whisper_cpp', reason: 'library-missing', os: 'linux', name: 'libgomp.so.1', exit: 'exit code 127' } as const
    const llama = { ...whisper, family: 'llama_cpp' } as const
    reportEngineProblem(whisper, '/drive/runtime/whisper.cpp/linux/whisper-cli')
    reportEngineProblem(llama, '/drive/runtime/llama.cpp/linux/llama-server')
    expect(((await invoke(handlers, IPC.getAppStatus)).result as AppStatus).engineProblems).toEqual([llama, whisper])
  })

  it('getAppStatus forwards the translation device outcome (issue #42 reopen — the Translate hint feed)', async () => {
    const lockedWorkspace = {
      ...workspaceStandIn({ unlocked: false }),
      getState: (): WorkspaceStateInfo => ({
        state: 'locked',
        mode: null,
        plaintextAllowed: false,
        encryptionRequired: true
      })
    }
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: { configPath: bogusConfigDir() },
      workspace: lockedWorkspace,
      // The Translator seam's OPTIONAL deviceStatus (a fake without it reads as null via `?.`).
      translator: {
        deviceStatus: () => ({ device: 'auto', gpuLayers: 12, totalLayers: 49, live: true })
      }
    } as unknown as AppContext
    registerCoreIpc(ctx)

    const { result } = await invoke(handlers, IPC.getAppStatus)
    const status = result as AppStatus
    expect(status.translationAvailable).toBe(true)
    // The partial-offload split reaches the renderer verbatim — the Translate screen's hint.
    expect(status.translationDevice).toEqual({ device: 'auto', gpuLayers: 12, totalLayers: 49, live: true })
  })

  // W-70 (app-update plan, T3.11): an active model this version cannot list (one a newer version chose before a "Go
  // back") is never started, so Home must not say "Getting ready…" for it for ever. The status says so. The shell polls
  // this handler, so the verdict is read once per unlocked session and model id, never a manifest walk per poll.
  it('getAppStatus says when the active model is one this version cannot list, read once per session and model (W-70)', async () => {
    const db = seededDb()
    const dir = manifestsDirWith(rawManifest())
    const ws = workspaceStandIn()
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: { configPath: bogusConfigDir() },
      db,
      manifestSources: bundleOnly(dir),
      workspace: {
        ...ws,
        getState: (): WorkspaceStateInfo => ({ state: 'unlocked', mode: 'encrypted', plaintextAllowed: false, encryptionRequired: true })
      }
    } as unknown as AppContext
    registerCoreIpc(ctx)
    const unavailable = async (): Promise<boolean | undefined> =>
      ((await invoke(handlers, IPC.getAppStatus)).result as AppStatus).activeModelUnavailable

    updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
    expect(await unavailable()).toBe(false)
    updateSettings(db, { activeModelId: 'qwen9-from-a-newer-version' })
    expect(await unavailable()).toBe(true)
    // Read once per session: a definition that appears now is looked for again only after the next unlock.
    writeManifest(
      dir,
      'qwen9.yaml',
      rawManifest({ id: 'qwen9-from-a-newer-version', display_name: 'Qwen9', local_path: 'models/chat/qwen9.gguf' })
    )
    expect(await unavailable()).toBe(true)
    ws.completeLock()
    ws.completeUnlock()
    expect(await unavailable()).toBe(false)
  })

  // W-70 review R1-4: the status's guard. No definition names an empty id or a value of another type, so without the guard
  // Home would show "Choose a model" for a stored value that is no model choice at all.
  it.each<[string, unknown]>([
    ['an empty id', ''],
    ['an id of another type (only a later writer could store one)', 42]
  ])('getAppStatus never flags %s as a model this version cannot list (W-70)', async (_label, stored) => {
    const db = seededDb()
    db.prepare("UPDATE settings SET value_json = ? WHERE key = 'activeModelId'").run(JSON.stringify(stored))
    expect(getSettings(db).activeModelId).toBe(stored)
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: { configPath: bogusConfigDir() },
      db,
      manifestSources: bundleOnly(manifestsDirWith(rawManifest())),
      workspace: {
        ...workspaceStandIn(),
        getState: (): WorkspaceStateInfo => ({ state: 'unlocked', mode: 'encrypted', plaintextAllowed: false, encryptionRequired: true })
      }
    } as unknown as AppContext
    registerCoreIpc(ctx)

    expect(((await invoke(handlers, IPC.getAppStatus)).result as AppStatus).activeModelUnavailable).toBe(false)
  })

  it('writeClipboard writes text via the MAIN clipboard module and reports success once it is written', async () => {
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: {},
      workspace: workspaceStandIn({ unlocked: false })
    } as unknown as AppContext
    registerCoreIpc(ctx)

    const { result } = await invoke(handlers, IPC.writeClipboard, 'copy me')
    expect(result).toBe(true)
    expect(ipcState.clipboardText).toBe('copy me')
  })

  // App-update T7.9 part C (docs/app-updates.md §5.7 "The older-than-drive notice"): "Quit HilbertRaum" in an unlocked
  // workspace's notice slot starts main's normal quit, once per press. It takes no argument (one sent is ignored) and
  // answers nothing. The refusal while locked or mid-lock is ipc-lock-coverage.test.ts's. This row proves the call only
  // (`app.quit()`, counted by the stand-in); that the close guard then saves first, as at every quit (`before-quit`), is
  // close-guard.test.ts's, and T7.7b walks it in the real app (T7.9 part C fix round 1, lens B T-9: _was_ "so the close
  // guard saves first", which this row does not show).
  it('quitApp starts the app\u{2019}s normal quit while the workspace is unlocked', async () => {
    const ctx = { trustedSenders: ANY_SENDER, paths: {}, workspace: workspaceStandIn() } as unknown as AppContext
    registerCoreIpc(ctx)
    expect((await invoke(handlers, IPC.quitApp)).result).toBeUndefined()
    expect(ipcState.quits).toBe(1)
    await invoke(handlers, IPC.quitApp, { reason: 'ignored' })
    expect(ipcState.quits).toBe(2)
  })

  it('writeClipboard returns false (never throws) when the clipboard write fails', async () => {
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: {},
      workspace: workspaceStandIn({ unlocked: false })
    } as unknown as AppContext
    registerCoreIpc(ctx)
    ipcState.clipboardThrows = true

    const { result } = await invoke(handlers, IPC.writeClipboard, 'copy me')
    expect(result).toBe(false)
  })

  // BE-1 (full-audit 2026-07-10): the handler used to call Object.keys(patch) before any
  // validation — a null patch threw a raw TypeError out of the IPC handler; other non-object
  // shapes silently no-oped. All must reject with the friendly localized copy.
  it('updateSettings rejects a null/non-object patch with the friendly copy (BE-1)', async () => {
    const ctx = {
      trustedSenders: ANY_SENDER,
      paths: { configPath: bogusConfigDir() },
      db: seededDb(),
      workspace: workspaceStandIn()
    } as unknown as AppContext
    registerCoreIpc(ctx)

    for (const junk of [null, 'allowNetwork', 42, true, ['allowNetwork']]) {
      await expect(invoke(handlers, IPC.updateSettings, junk)).rejects.toThrow(
        t('en', 'main.settings.invalidPatch')
      )
    }
    // A real object patch still flows through the handler.
    const { result } = await invoke(handlers, IPC.updateSettings, { theme: 'dark' })
    expect((result as AppSettings).theme).toBe('dark')
  })

  // #868 (after #858, which closed it for `workspaceMode` only): `settings:update` writes only the keys
  // SETTINGS_WRITERS gives the renderer. A main-owned key is dropped from the patch, whatever its value,
  // and the rest of the patch is saved.
  describe('updateSettings writes only the keys the renderer owns (#868)', () => {
    function ctxOn(db: Db, extra: Record<string, unknown> = {}): AppContext {
      const ctx = {
        trustedSenders: ANY_SENDER,
        paths: { configPath: bogusConfigDir() },
        db,
        workspace: workspaceStandIn(),
        ...extra
      } as unknown as AppContext
      registerCoreIpc(ctx)
      return ctx
    }

    // One well-formed value per main-owned key. Typed by the table: a key that becomes main-owned fails
    // typecheck here until it has a row, and one that becomes renderer-owned is an excess property.
    const MAIN_KEY_VALUES: { [K in MainSettingsKey]: NonNullable<AppSettings[K]> } = {
      workspaceMode: 'encrypted',
      activeModelId: 'qwen3-4b-instruct-q4',
      activeEmbeddingModelId: 'multilingual-e5-small-q8',
      lastBenchmark: benchmarkResult(),
      benchmarkHistory: [benchmarkResult()],
      modelPlacements: { qwen: modelPlacement() },
      gpuAutoDisabled: true,
      // W-70: the engine build the flag was set under (main-owned like the flag).
      gpuAutoDisabledEngine: { version: 'b9849', backend: 'vulkan' },
      gpuLastError: '2026-11-18T00:00:00.000Z: vk::Device::createBuffer failed',
      gpuProbe: { devices: [CARDS.RTX_3090], probedAt: '2026-11-18T00:00:00.000Z' },
      checksumCache: { 'models/chat/x.gguf': { size: 1, mtimeMs: 2, sha256: 'a'.repeat(64) } }
    }

    it.each(Object.entries(MAIN_KEY_VALUES) as Array<[MainSettingsKey, unknown]>)(
      'a renderer patch of %s leaves the stored value as it was',
      async (key, value) => {
        const db = seededDb()
        ctxOn(db)
        const before = getSettings(db)[key]
        await invoke(handlers, IPC.updateSettings, { [key]: value })
        expect(getSettings(db)[key]).toEqual(before)
        // The value is well formed: the main process's own write stores it. So the IPC drop above, not
        // the write gate, is what kept the stored value.
        expect(updateSettings(db, { [key]: value })[key]).toEqual(value)
      }
    )

    it('a mixed patch saves its renderer keys, and the log names no key the renderer made up', async () => {
      const db = seededDb()
      ctxOn(db)
      const lines: unknown[][] = []
      vi.spyOn(log, 'info').mockImplementation((...args) => void lines.push(args))
      vi.spyOn(log, 'warn').mockImplementation((...args) => void lines.push(args))
      onTestFinished(() => {
        vi.restoreAllMocks()
      })
      // Built with JSON.parse, as a patch arrives over IPC: an own `__proto__` key, not a prototype.
      const patch = JSON.parse('{"__proto__":{"theme":"light"},"theme":"dark","renderer-made-up-key":1}') as Record<string, unknown>
      patch.checksumCache = MAIN_KEY_VALUES.checksumCache
      patch.gpuProbe = undefined // main-owned, but it writes nothing: not worth a name in the log (#858 rule)
      const { result } = await invoke(handlers, IPC.updateSettings, patch)
      for (const settings of [result as AppSettings, getSettings(db)]) {
        expect(settings.theme).toBe('dark')
        expect(settings.checksumCache).toEqual({})
      }
      const logged = JSON.stringify(lines)
      expect(logged).toContain('checksumCache') // the dropped main-owned key is named
      expect(logged).not.toContain('gpuProbe')
      expect(logged).not.toContain('renderer-made-up-key')
      expect(logged).not.toContain('__proto__')
    })

    // A key sent as `undefined` writes nothing, so it must not act as a change either: before, the audit
    // trail recorded a privacy-relevant change that never happened.
    it('a renderer key sent as undefined records no settings change; the same key with a value does', async () => {
      const db = seededDb()
      const audit = vi.fn()
      ctxOn(db, { audit })
      await invoke(handlers, IPC.updateSettings, { allowNetwork: undefined, localApiEnabled: undefined })
      expect(audit).not.toHaveBeenCalled()
      await invoke(handlers, IPC.updateSettings, { allowNetwork: false })
      expect(audit.mock.calls.map((c) => c[0])).toEqual(['settings_changed'])
    })

    // The issue's "the allowed keys still save": each screen's own keys, at values other than the
    // defaults, in one patch.
    it('every key a screen writes still saves', async () => {
      const db = seededDb()
      ctxOn(db)
      const byScreen: Record<string, RendererSettingsPatch> = {
        Settings: {
          allowNetwork: false,
          theme: 'dark',
          uiLanguage: 'en',
          gpuMode: 'off',
          ragRerankWideScope: true,
          autoStartActiveModel: false,
          chatCompactionEnabled: false,
          developerMode: true
        },
        'Settings, Local API card': { localApiEnabled: true, localApiTokenRequired: false, localApiPort: 4990 },
        'Settings, Skills tab': { skillsAutoFireEnabled: true },
        'Chat, skill info card': { skillInfoSeen: ['bank-statement'] },
        'AI Model, context size': { contextTokensOverride: 16_384 },
        'retrieval tuning (no screen)': {
          contextTokens: 8192,
          ragTopKInitial: 20,
          ragTopKFinal: 8,
          ragMaxContextTokens: 4000,
          ragMinSimilarity: 0.25
        }
      }
      await invoke(handlers, IPC.updateSettings, Object.assign({}, ...Object.values(byScreen)))
      const stored = getSettings(db)
      for (const [screen, patch] of Object.entries(byScreen)) expect(stored, screen).toMatchObject(patch)
    })

    // #860 API7: "off" must close the port. The real server, through the real settings handler.
    it('a localApiEnabled patch opens the listener, and the next one closes it (#860 API7)', async () => {
      const db = seededDb()
      updateSettings(db, { localApiPort: await freePort() })
      const ctx = {
        trustedSenders: ANY_SENDER,
        paths: { configPath: bogusConfigDir() },
        isDev: true,
        db,
        workspace: workspaceStandIn(),
        runtime: new RuntimeManager(() => {
          throw new Error('no model in this row')
        })
      } as unknown as AppContext
      ctx.localApi = createLocalApiServer(ctx, '0.0.0-test')
      onTestFinished(() => ctx.localApi!.stop())
      registerCoreIpc(ctx)
      const models = (): Promise<Response> => fetch(`http://127.0.0.1:${getSettings(db).localApiPort}/v1/models`)

      await invoke(handlers, IPC.updateSettings, { localApiEnabled: true })
      await until(() => ctx.localApi!.status().running, 'the listener opening')
      expect((await models()).status).toBe(401) // answering, and asking for the key

      await invoke(handlers, IPC.updateSettings, { localApiEnabled: false })
      await until(() => !ctx.localApi!.status().running, 'the listener closing')
      await expect(models()).rejects.toThrow()
    })
  })

  // Step 4-4 (Wave 4 ruling (a)): a GPU settings change stops the reranker sidecar (suspend,
  // never the permanent stop()) so its NEXT start re-evaluates the device posture instead of
  // keeping a stale one for the rest of the session — a REAL flip only (BE-1 discipline).
  // #868: `gpuMode` is the one posture input a renderer patch can still carry. `gpuAutoDisabled`
  // and `activeModelId` are main-owned and dropped (the table above); `activeModelId` suspends
  // through `models:select` / `runtime:use` (the registerModelIpc rows below).
  describe('updateSettings stops the reranker on a REAL gpuMode flip (step 4-4)', () => {
    function ctxWithFakeReranker(): { ctx: AppContext; suspend: ReturnType<typeof vi.fn> } {
      const suspend = vi.fn(async () => undefined)
      const ctx = {
        trustedSenders: ANY_SENDER,
        paths: { configPath: bogusConfigDir() },
        db: seededDb(),
        workspace: workspaceStandIn(),
        reranker: { id: 'fake', rerank: async () => [], suspend }
      } as unknown as AppContext
      registerCoreIpc(ctx)
      return { ctx, suspend }
    }

    it('gpuMode auto -> off suspends the sidecar', async () => {
      const { suspend } = ctxWithFakeReranker()
      await invoke(handlers, IPC.updateSettings, { gpuMode: 'off' })
      expect(suspend).toHaveBeenCalledTimes(1)
    })

    it('gpuMode set to its CURRENT value (no real flip) does not suspend', async () => {
      const { suspend } = ctxWithFakeReranker()
      await invoke(handlers, IPC.updateSettings, { gpuMode: 'auto' }) // default is already 'auto'
      expect(suspend).not.toHaveBeenCalled()
    })

    it('an unrelated settings key never suspends the sidecar', async () => {
      const { suspend } = ctxWithFakeReranker()
      await invoke(handlers, IPC.updateSettings, { theme: 'dark' })
      expect(suspend).not.toHaveBeenCalled()
    })

    it('no reranker composed (null) never throws', async () => {
      const suspend = vi.fn()
      const ctx = {
        trustedSenders: ANY_SENDER,
        paths: { configPath: bogusConfigDir() },
        db: seededDb(),
        workspace: workspaceStandIn(),
        reranker: null
      } as unknown as AppContext
      registerCoreIpc(ctx)
      await expect(invoke(handlers, IPC.updateSettings, { gpuMode: 'off' })).resolves.toBeTruthy()
      expect(suspend).not.toHaveBeenCalled()
    })
  })

  // #782: switching internet access off stops the downloads and installs using it; back on withdraws a stop not yet
  // due — a REAL flip only. What each manager does is its own suite's; the chain through a real download, notice
  // included, is download-ipc's.
  describe('updateSettings tells the downloaders about a REAL allowNetwork flip (#782)', () => {
    function ctxWithDownloaders(allowNetwork: boolean, downloads = vi.fn()) {
      const db = seededDb()
      updateSettings(db, { allowNetwork })
      const installs = vi.fn()
      const ctx = {
        trustedSenders: ANY_SENDER,
        paths: { configPath: bogusConfigDir() },
        db,
        workspace: workspaceStandIn(),
        downloadsNetworkSwitched: downloads,
        installsNetworkSwitched: installs
      } as unknown as AppContext
      registerCoreIpc(ctx)
      return { downloads, installs }
    }

    it.each<[string, boolean, Partial<AppSettings>, boolean | null]>([
      ['on → off reports off to both', true, { allowNetwork: false }, false],
      ['off → on reports on to both', false, { allowNetwork: true }, true],
      ['already off reports nothing', false, { allowNetwork: false }, null],
      ['an unrelated key reports nothing', true, { theme: 'dark' }, null]
    ])('%s', async (_title, before, patch, reported) => {
      const { downloads, installs } = ctxWithDownloaders(before)
      await invoke(handlers, IPC.updateSettings, patch)
      for (const hook of [downloads, installs]) {
        if (reported === null) expect(hook).not.toHaveBeenCalled()
        else expect(hook.mock.calls.map((c) => c[0])).toEqual([reported])
      }
    })

    it('a throwing hook neither skips the other nor fails the save, which has landed', async () => {
      const { installs } = ctxWithDownloaders(
        true,
        vi.fn(() => {
          throw new Error('boom')
        })
      )
      const { result } = await invoke(handlers, IPC.updateSettings, { allowNetwork: false })
      expect((result as AppSettings).allowNetwork).toBe(false)
      expect(installs).toHaveBeenCalledOnce()
    })
  })

  // #975 (owner decision G-4 b, the exit rule): the log leaves the app two ways, the Diagnostics panel with its Copy
  // button (`getLogTail`) and Save log (`exportLog`). Both hand it out redacted in each of the log's modes: held in
  // memory before an unlock, sealed in app.log.enc while an encrypted workspace is open (both read the in-memory
  // buffer), and a plain app.log on a plaintext_dev workspace (read from the file). What is stored keeps the paths.
  // The redaction's own rules are log-redact.test.ts's; these rows hold the two exits and the registered roots.
  describe('the diagnostics log leaves the app with no path and no account name (#975)', () => {
    const account = 'hr975account'
    const kit = 'E:\\HilbertRaum Kit'
    const fileError = `EPERM: operation not permitted, open 'C:\\Users\\${account}\\AppData\\x'`
    type LogMode = 'before an unlock' | 'encrypted' | 'plaintext'
    const exits: Record<string, (dir: string) => Promise<string>> = {
      'getLogTail (the panel and Copy)': async () => ((await invoke(handlers, IPC.getLogTail)).result as string[]).join('\n'),
      'exportLog (Save log)': async (dir) => {
        const filePath = join(dir, 'hilbertraum-logs.txt')
        saveDialog.result = { canceled: false, filePath }
        expect((await invoke(handlers, IPC.exportLog)).result).toBe(filePath)
        return readFileSync(filePath, 'utf8')
      }
    }
    const modes: LogMode[] = ['before an unlock', 'encrypted', 'plaintext']

    it.each<[string, LogMode]>(Object.keys(exits).flatMap((exit) => modes.map((mode): [string, LogMode] => [exit, mode])))(
      '%s hands the log out redacted, %s',
      async (exit, mode) => {
        const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-coreipc-log-'))
        const key = randomBytes(32)
        const quiet = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
        initLogging(dir)
        if (mode === 'encrypted') attachVaultKey(key)
        if (mode === 'plaintext') usesPlaintextLog()
        setLogRedactionRoots({ driveRoot: kit })
        try {
          registerCoreIpc({
            trustedSenders: ANY_SENDER,
            paths: {},
            workspace: workspaceStandIn({ unlocked: false })
          } as unknown as AppContext)
          const marker = `#975 marker ${randomUUID()}`
          log.warn(`${marker} ${fileError}`) // in the message: the raw spelling
          log.warn(`${marker} as JSON`, { error: fileError }) // in the meta: JSON's doubled backslashes
          log.error(`${marker} engine refused`, { binPath: `${kit}\\runtime\\llama.cpp\\win\\llama-server.exe` })
          const lines = (await exits[exit](dir)).split(/\r?\n/).filter((l) => l.includes(marker))
          expect(lines).toHaveLength(3)
          expect(lines[0]).toContain("open 'C:\\Users\\<user>\\AppData\\x'")
          expect(lines[1]).toContain("open 'C:\\\\Users\\\\<user>\\\\AppData\\\\x'")
          expect(lines[2]).toContain('{"binPath":"<drive>\\\\runtime\\\\llama.cpp\\\\win\\\\llama-server.exe"}')
          for (const line of lines) {
            expect(line).not.toContain(account)
            expect(line).not.toContain('HilbertRaum Kit')
          }
          // The log at rest is unchanged: the paths are still in it.
          const stored =
            mode === 'plaintext'
              ? readFileSync(join(dir, 'app.log'), 'utf8')
              : mode === 'encrypted'
                ? decrypt(key, deserializeBlob(readFileSync(join(dir, 'app.log.enc')))).toString('utf8')
                : null
          if (stored !== null) {
            expect(stored).toContain(fileError)
            expect(stored).toContain(JSON.stringify(`${kit}\\runtime`).slice(1, -1))
          }
        } finally {
          setLogRedactionRoots({})
          if (mode === 'encrypted') detachVaultKey()
          initLogging(dir) // back to the in-memory mode the rest of this file logs in
          for (const spy of quiet) spy.mockRestore()
        }
      }
    )
  })
})

describe('registerModelIpc', () => {
  // F16 (audit-postmerge-2026-06-29): the DB-touching model handlers now require an unlocked
  // workspace. These fixtures predate that guard and omit `workspace`; default them to unlocked
  // (the locked-refusal behaviour is enumerated separately in ipc-lock-coverage.test.ts).
  // #477: pendingModelSwitches is also defaulted here (a fresh, always-zero counter) so a
  // fixture that omits it does not crash startModelRuntime's now-unconditional increment/
  // decrement; a fixture that wires its own (to assert on the counter) overrides it via spread.
  const reg = (ctx: AppContext): void =>
    registerModelIpc({
      trustedSenders: ANY_SENDER,
      workspace: workspaceStandIn(),
      pendingModelSwitches: createPendingModelSwitchCounter(),
      ...(ctx as object)
    } as unknown as AppContext)

  // Model handlers resolve the drive policy from `paths.configPath` (M10); a missing
  // config dir means "no policy file" → developer-friendly defaults.
  const noWeightPaths = (): { rootPath: string; configPath: string } => ({
    rootPath: join(tmpdir(), 'hilbertraum-no-weights'),
    configPath: bogusConfigDir()
  })

  // A config dir carrying a dev-friendly policy.json (allows unverified models). Used to
  // exercise developer leniency now that a MISSING policy.json on a packaged build fails
  // CLOSED to the strict posture (M-4) — leniency requires a policy that permits it.
  const devPolicyConfigDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-devpolicy-'))
    writeFileSync(
      join(dir, 'policy.json'),
      JSON.stringify({
        workspace: { encryption_required: false, allow_plaintext_dev_mode: true },
        models: { allow_unverified_models: true, require_manifest: true, require_sha256_match: false }
      })
    )
    return dir
  }

  // #930: a chat start refusal is the catalog's text in the interface language, and names the model by its display
  // name. Main's language is module state, so every row that sets it gets English back here. `expectRefusalInEnAndDe`
  // makes the same refused call in English, then in German: a refusal that falls back to English fails the German half.
  afterEach(() => applyUiLanguageSetting('en'))
  const refusalOf = (call: Promise<unknown>): Promise<string> =>
    call.then(
      () => 'started',
      (e: unknown) => (e instanceof Error ? e.message : String(e))
    )
  async function expectRefusalInEnAndDe(
    call: () => Promise<unknown>,
    key: MessageKey,
    params: (lang: 'en' | 'de') => MessageParams = () => ({})
  ): Promise<void> {
    applyUiLanguageSetting('en')
    expect(await refusalOf(call())).toBe(t('en', key, params('en')))
    applyUiLanguageSetting('de')
    const german = await refusalOf(call())
    expect(german).toBe(t('de', key, params('de')))
    expect(german).not.toBe(t('en', key, params('en')))
  }
  const catalogName = (id: string): string => {
    const found = discoverManifests(CATALOG_MANIFESTS).manifests.find((m) => m.manifest.id === id)
    if (!found) throw new Error(`no catalog manifest ${id}`)
    return found.manifest.displayName
  }
  /** The RAM refusal's figures, written as the interface language writes numbers (the AI Model card's RAM hint). */
  const hugeModelRam = (lang: 'en' | 'de'): MessageParams => ({
    name: 'Huge Model',
    min: (9999).toLocaleString(lang),
    ram: machineRamGb().toLocaleString(lang)
  })

  it('returns an empty model list when no manifests directory is configured', async () => {
    const ctx = { db: seededDb(), manifestSources: NO_MANIFEST_SOURCES } as unknown as AppContext
    reg(ctx)
    const { result } = await invoke(handlers, IPC.listModels)
    expect(result).toEqual([])
  })

  it('lists the committed manifests and reports their state', async () => {
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: false,
      runtime: { activeModelId: () => null }
    } as unknown as AppContext
    reg(ctx)
    const { result } = await invoke(handlers, IPC.listModels)
    const models = result as ModelInfo[]
    // The committed manifests are discovered; with no weights on disk they are 'missing'.
    expect(models.length).toBeGreaterThanOrEqual(4)
    expect(models.every((m) => typeof m.id === 'string')).toBe(true)
    // Not a developer (toggle off, packaged build) → no mock-start affordance (M10).
    expect(models.every((m) => m.startableAsMock !== true)).toBe(true)
  })

  // #382: `listModels(lazyVerify)` is what keeps a fresh workspace on a slow drive out of a
  // 25-minute hash before a model can be chosen (39.44 GB at a mean 25.8 MB/s, sequential, on
  // the #330 round trip). The Models screen passes `true` on every ordinary visit now; only its
  // explicit "Check all model files" action omits the flag.
  describe('listModels(lazyVerify) hashes one weight, not the corpus (#382)', () => {
    /** A temp drive with two present, correctly-hashed chat weights. */
    function twoWeightDrive(): { root: string; manifestsDir: string } {
      const root = mkdtempSync(join(tmpdir(), 'hilbertraum-lazy-'))
      const manifestsDir = join(root, 'model-manifests')
      mkdirSync(manifestsDir, { recursive: true })
      mkdirSync(join(root, 'models', 'chat'), { recursive: true })
      for (const id of ['alpha', 'beta']) {
        const rel = `models/chat/${id}.gguf`
        const body = `weight-body-${id}`
        writeFileSync(join(root, ...rel.split('/')), body)
        writeFileSync(
          join(manifestsDir, `${id}.yaml`),
          stringify({
            id,
            display_name: id,
            family: 'qwen3',
            role: 'chat',
            format: 'gguf',
            runtime: 'llama_cpp',
            license: 'apache-2.0',
            size_on_disk_gb: 0.1,
            recommended_min_ram_gb: 1,
            recommended_ram_gb: 1,
            recommended_context_tokens: 4096,
            local_path: rel,
            sha256: createHash('sha256').update(body).digest('hex'),
            license_review: { status: 'approved', reviewed_by: 'test', reviewed_at: '2026-09-08', notes: '' }
          })
        )
      }
      return { root, manifestsDir }
    }

    function lazyCtx(): AppContext {
      const { root, manifestsDir } = twoWeightDrive()
      const db = seededDb()
      updateSettings(db, { activeModelId: 'alpha' })
      return {
        db,
        manifestSources: bundleOnly(manifestsDir),
        paths: { rootPath: root, configPath: bogusConfigDir() },
        isDev: false,
        runtime: { activeModelId: () => null }
      } as unknown as AppContext
    }

    it('lazyVerify: true hashes ONLY the active model; both weights still report installed', async () => {
      reg(lazyCtx())
      const before = checksumCacheStats.computed
      const { result } = await invoke(handlers, IPC.listModels, true)
      expect(checksumCacheStats.computed).toBe(before + 1)
      const states = Object.fromEntries((result as ModelInfo[]).map((m) => [m.id, m.state]))
      expect(states['alpha']).toBe('installed') // hashed + verified
      expect(states['beta']).toBe('installed') // present, unhashed — display-only
    })

    it('no argument ("Check all model files") still hashes every present weight', async () => {
      reg(lazyCtx())
      const before = checksumCacheStats.computed
      await invoke(handlers, IPC.listModels)
      expect(checksumCacheStats.computed).toBe(before + 2)
    })

    it('lazyVerify: true with no active model hashes nothing at all', async () => {
      const ctx = lazyCtx()
      updateSettings(ctx.db, { activeModelId: null })
      reg(ctx)
      const before = checksumCacheStats.computed
      await invoke(handlers, IPC.listModels, true)
      expect(checksumCacheStats.computed).toBe(before)
    })
  })
  // #420 — the full pass is a 25-minute operation on a slow drive that the user starts on
  // purpose, so it must be stoppable. The handle is the run id the RENDERER mints and passes
  // to `listModels` (main used to mint it and only reveal it on the first progress event).
  describe('cancelModelVerify stops a full pass (#420)', () => {
    /** A drive with two present, correctly-hashed chat weights + a startable runtime. */
    function cancelCtx(): AppContext {
      const root = mkdtempSync(join(tmpdir(), 'hilbertraum-cancel-'))
      const manifestsDir = join(root, 'model-manifests')
      mkdirSync(manifestsDir, { recursive: true })
      mkdirSync(join(root, 'models', 'chat'), { recursive: true })
      for (const id of ['alpha', 'beta']) {
        const rel = `models/chat/${id}.gguf`
        const body = `weight-body-${id}`
        writeFileSync(join(root, ...rel.split('/')), body)
        writeFileSync(
          join(manifestsDir, `${id}.yaml`),
          stringify({
            id,
            display_name: id,
            family: 'qwen3',
            role: 'chat',
            format: 'gguf',
            runtime: 'llama_cpp',
            license: 'apache-2.0',
            size_on_disk_gb: 0.1,
            recommended_min_ram_gb: 1,
            recommended_ram_gb: 1,
            recommended_context_tokens: 4096,
            local_path: rel,
            sha256: createHash('sha256').update(body).digest('hex'),
            license_review: { status: 'approved', reviewed_by: 'test', reviewed_at: '2026-09-08', notes: '' }
          })
        )
      }
      return {
        db: seededDb(),
        manifestSources: bundleOnly(manifestsDir),
        paths: { rootPath: root, configPath: bogusConfigDir() },
        isDev: false,
        runtime: {
          ...START_READS,
          start: async () => ({ running: true, modelId: 'beta', port: null, healthy: true, message: 'ok' }),
          activeModelId: () => null
        }
      } as unknown as AppContext
    }

    /**
     * Start a full pass and click Cancel from inside its FIRST progress event — the real
     * sequence (the renderer draws the bar, the user stops it), and deterministic: main sends
     * that event from inside the hashing loop, so the abort lands before the next weight.
     */
    function passCancelledOnFirstProgress(runId: string): {
      pass: Promise<unknown>
      cancelled: () => boolean
    } {
      const event = makeEvent()
      let didCancel = false
      event.sender.send = vi.fn((_channel: string) => {
        if (didCancel) return
        didCancel = true
        ;(handlers.get(IPC.cancelModelVerify) as (e: unknown, id: string) => unknown)(event, runId)
      }) as unknown as typeof event.sender.send
      const pass = Promise.resolve(
        invokeWithEvent(handlers, IPC.listModels, event, undefined, runId)
      )
      return { pass, cancelled: () => didCancel }
    }

    it('cancels the in-flight pass: the weight it had not reached is never hashed', async () => {
      reg(cancelCtx())
      const before = checksumCacheStats.computed
      const { pass, cancelled } = passCancelledOnFirstProgress('run-420')
      const result = await pass

      expect(cancelled()).toBe(true)
      // ONE weight hashed: the cancel, fired from the first file's progress, stopped the pass before a second.
      expect(checksumCacheStats.computed).toBe(before + 1)
      // The list is still complete and calm — a cancelled pass is an ordinary result, never
      // a rejection: what finished is verified, the rest is simply unchecked.
      const states = Object.fromEntries((result as ModelInfo[]).map((m) => [m.id, m.state]))
      expect(states['alpha']).toBe('installed')
      expect(states['beta']).toBe('installed')
    })

    it('is a no-op (false) when nothing is running under that id — including after the pass ended', async () => {
      reg(cancelCtx())
      expect(await invoke(handlers, IPC.cancelModelVerify, 'never-started')).toMatchObject({
        result: false
      })
      await invoke(handlers, IPC.listModels, undefined, 'run-done')
      // The registration is retired with the pass, so a late Cancel click is harmless.
      expect(await invoke(handlers, IPC.cancelModelVerify, 'run-done')).toMatchObject({
        result: false
      })
    })

    it("does not disturb startModelRuntime's own §7.4 hash", async () => {
      reg(cancelCtx())
      const before = checksumCacheStats.computed
      await passCancelledOnFirstProgress('run-gate').pass
      expect(checksumCacheStats.computed).toBe(before + 1) // one of the two weights stayed unhashed

      // The start gate passes NO signal, so a cancelled display pass can never reach it: the
      // model it launches is hashed and verified exactly as before. `beta` is the weight the
      // cancelled pass never reached, so nothing has cached it.
      const beforeStart = checksumCacheStats.computed
      await invoke(handlers, IPC.startRuntime, 'beta')
      expect(checksumCacheStats.computed).toBe(beforeStart + 1)
    })
  })

  // #634: the search model's start-failure copy says "choose Check all model files — then try
  // again". The failed start is latched, so "then try again" works only if something re-arms it:
  // a completed full check that found the file intact does (a damaged file is re-armed by its
  // re-download instead); an ordinary visit's lazy check verifies only the chat model and does not.
  describe('a full model-file check re-arms the search model (#634)', () => {
    function searchModelCtx(damaged: boolean): { ctx: AppContext; resetStartFailure: ReturnType<typeof vi.fn> } {
      const root = mkdtempSync(join(tmpdir(), 'hilbertraum-rearm-'))
      const manifestsDir = join(root, 'model-manifests')
      mkdirSync(manifestsDir, { recursive: true })
      mkdirSync(join(root, 'models', 'embeddings'), { recursive: true })
      const rel = 'models/embeddings/e5-test.gguf'
      writeFileSync(join(root, ...rel.split('/')), damaged ? 'truncated' : 'weight-body-e5')
      writeFileSync(
        join(manifestsDir, 'e5-test.yaml'),
        stringify({
          id: 'e5-test',
          display_name: 'E5 test',
          family: 'e5',
          role: 'embeddings',
          format: 'gguf',
          runtime: 'llama_cpp',
          license: 'mit',
          size_on_disk_gb: 0.25,
          recommended_min_ram_gb: 1,
          recommended_ram_gb: 1,
          recommended_context_tokens: 512,
          dimensions: 384,
          local_path: rel,
          sha256: createHash('sha256').update('weight-body-e5').digest('hex'),
          license_review: { status: 'approved', reviewed_by: 'test', reviewed_at: '2026-10-07', notes: '' }
        })
      )
      const resetStartFailure = vi.fn()
      const ctx = {
        db: seededDb(),
        manifestSources: bundleOnly(manifestsDir),
        paths: { rootPath: root, configPath: bogusConfigDir() },
        isDev: false,
        runtime: { activeModelId: () => null },
        embedder: { id: 'e5-test', dimensions: 384, embed: async () => [], resetStartFailure }
      } as unknown as AppContext
      return { ctx, resetStartFailure }
    }

    it.each([
      { pass: 'a completed full check, file intact', damaged: false, lazy: undefined, rearmed: 1 },
      { pass: 'a completed full check, file damaged', damaged: true, lazy: undefined, rearmed: 0 },
      { pass: "an ordinary visit's lazy check", damaged: false, lazy: true, rearmed: 0 }
    ])('$pass → re-armed $rearmed time(s)', async ({ damaged, lazy, rearmed }) => {
      const { ctx, resetStartFailure } = searchModelCtx(damaged)
      reg(ctx)
      const { result } = await invoke(handlers, IPC.listModels, lazy, lazy ? undefined : 'run-634')
      if (lazy === undefined) {
        expect((result as ModelInfo[]).find((m) => m.id === 'e5-test')?.state).toBe(damaged ? 'checksum_failed' : 'installed')
      }
      expect(resetStartFailure).toHaveBeenCalledTimes(rearmed)
    })
  })

  // #913 review S1: a translation or re-ranking model that refused its start (a check found its file damaged) must
  // start again once the file is put right and a check says so: a clean "Verify checksum", a clean "Check all model
  // files", or a download. Before, only the chat ladder and the search model were re-armed, so Translate kept saying
  // "failed its file check" and document search kept the fused order until a restart. The services run their real
  // start checks (`createModelStartCheck` over the workspace store) against real files; only the spawn is fake.
  describe('a model put right is started again: every role re-armed (#913 review S1)', () => {
    const GOOD = 'the good weights'
    const BAD = 'the bad weightz!' // same length: a bit flip, the size the cache keys on
    const COMPLETION = 'data: {"content":"Good day.","stop":true,"stopping_word":"<end_of_turn>"}\n\n'
    const serve = (async (url: string | URL) => {
      const u = String(url)
      if (u.endsWith('/health')) return { ok: true, status: 200 } as Response
      if (u.endsWith('/completion')) return { ok: true, status: 200, body: sseBody(COMPLETION) } as unknown as Response
      if (u.endsWith('/v1/rerank')) {
        const results = [
          { index: 0, relevance_score: 0.9 },
          { index: 1, relevance_score: 0.1 }
        ]
        return { ok: true, status: 200, json: async () => ({ results }) } as Response
      }
      throw new Error(`unexpected url ${u}`)
    }) as typeof fetch

    function drive(): { root: string; manifestsDir: string; file: (id: string) => string } {
      const root = mkdtempSync(join(tmpdir(), 'hilbertraum-rearm-913-'))
      const manifestsDir = join(root, 'model-manifests')
      mkdirSync(manifestsDir, { recursive: true })
      for (const [id, role] of [
        ['tg-test', 'translation'],
        ['rr-test', 'reranker']
      ]) {
        mkdirSync(join(root, 'models', role), { recursive: true })
        writeFileSync(join(root, 'models', role, `${id}.gguf`), BAD)
        writeFileSync(
          join(manifestsDir, `${id}.yaml`),
          stringify({
            id,
            display_name: id,
            family: 'test',
            role,
            format: 'gguf',
            runtime: 'llama_cpp',
            license: 'apache-2.0',
            size_on_disk_gb: 0.1,
            recommended_min_ram_gb: 1,
            recommended_ram_gb: 1,
            recommended_context_tokens: 4096,
            local_path: `models/${role}/${id}.gguf`,
            sha256: createHash('sha256').update(GOOD).digest('hex'),
            license_review: { status: 'approved', reviewed_by: 'test', reviewed_at: '2026-11-19', notes: '' }
          })
        )
      }
      const file = (id: string): string => join(root, 'models', id === 'tg-test' ? 'translation' : 'reranker', `${id}.gguf`)
      return { root, manifestsDir, file }
    }

    function refusingCtx() {
      const d = drive()
      const db = seededDb()
      const paths = { rootPath: d.root, configPath: bogusConfigDir() }
      const checkModel = createModelStartCheck({
        manifestSources: bundleOnly(d.manifestsDir),
        paths,
        isDev: false,
        getSettings: () => getSettings(db),
        getDb: () => db
      })
      const translatorSpawn = fakeSpawn()
      const makeTranslator = (): TranslationRuntime =>
        new TranslationRuntime({
          modelId: 'tg-test',
          binPath: '/bin/llama-server',
          modelPath: d.file('tg-test'),
          findPort: async () => 51200,
          healthIntervalMs: 1,
          idleClock: { set: () => ({ clear: () => undefined }) },
          gpu: { getGpuMode: () => 'off' },
          spawn: translatorSpawn.spawn,
          fetchImpl: serve,
          checkModel: (signal) => checkModel('tg-test', { hash: false, signal })
        })
      const rerankerSpawn = fakeSpawn()
      const ctx = {
        db,
        manifestSources: bundleOnly(d.manifestsDir),
        paths,
        isDev: false,
        runtime: { activeModelId: () => null },
        checkModel,
        translator: makeTranslator() as TranslationRuntime,
        reranker: new LlamaReranker({
          id: 'rr-test',
          binPath: '/bin/llama-server',
          modelPath: d.file('rr-test'),
          findPort: async () => 53000,
          healthIntervalMs: 1,
          spawn: rerankerSpawn.spawn,
          fetchImpl: serve,
          checkModel: (signal) => checkModel('rr-test', { hash: false, signal })
        }),
        // What main/index.ts wires: the BE-7 rule, a latched instance is replaced by a fresh one.
        refreshTranslatorSlot: () => {
          if (shouldReplaceTranslator(ctx.translator)) ctx.translator = makeTranslator()
        }
      }
      return { ctx, d, spawned: () => translatorSpawn.calls.length + rerankerSpawn.calls.length }
    }

    const translate = (ctx: { translator: TranslationRuntime }): Promise<string> =>
      ctx.translator.translate({ sourceLang: 'de', targetLang: 'en', text: 'Guten Tag.' })

    /** The file put right: the good bytes, with the old mtime (a copy from a backup) or a new one. */
    function putRight(path: string, keepMtime: boolean): void {
      const st = statSync(path)
      writeFileSync(path, GOOD)
      const mtime = keepMtime ? st.mtime : new Date(st.mtimeMs + 5_000)
      utimesSync(path, st.atime, mtime)
    }

    it.each([
      ['a clean Verify checksum (the file back from a backup, old mtime)', true],
      ['a clean Check all model files (the file copied anew)', false],
      ['a download of the model (afterModelInstalled)', false]
    ] as const)('both refuse while damaged and start after %s', async (site, keepMtime) => {
      const { ctx, d, spawned } = refusingCtx()
      reg(ctx as unknown as AppContext)
      // "Check all model files" finds both files damaged; each role then refuses and latches.
      await invoke(handlers, IPC.listModels, undefined, 'run-913')
      expect(await translate(ctx).catch((e: unknown) => isTranslationStartError(e) && e.modelDamaged)).toBe(true)
      await expect(ctx.reranker.rerank('q', ['a', 'b'])).rejects.toThrow(/failed its check/)
      expect(spawned()).toBe(0)

      for (const id of ['tg-test', 'rr-test']) {
        putRight(d.file(id), keepMtime)
        if (site.startsWith('a clean Verify')) {
          expect((await invoke(handlers, IPC.verifyModel, id)).result).toBe('installed')
        } else if (site.startsWith('a download')) {
          primeChecksum(d.file(id), createHash('sha256').update(GOOD).digest('hex')) // what the downloader does
          afterModelInstalled(ctx as unknown as AppContext, id)
        }
      }
      if (site.startsWith('a clean Check all')) await invoke(handlers, IPC.listModels, undefined, 'run-913b')

      expect(await translate(ctx)).toBe('Good day.')
      expect(await ctx.reranker.rerank('q', ['a', 'b'])).toHaveLength(2)
      expect(spawned()).toBe(2)
      await Promise.all([ctx.translator.stop(), ctx.reranker.stop()])
    })

    // #913 code review: a clean check re-arms only the roles whose model it checked. A clean Verify of the re-ranking
    // model leaves the latched translator as it is: the same instance, with its session latches (the GPU fallback
    // among them), still refusing.
    it('a clean Verify of one model leaves the latch of another role alone', async () => {
      const { ctx, d } = refusingCtx()
      reg(ctx as unknown as AppContext)
      await invoke(handlers, IPC.listModels, undefined, 'run-913c')
      const latched = ctx.translator
      expect(await translate(ctx).catch((e: unknown) => isTranslationStartError(e) && e.modelDamaged)).toBe(true)
      await expect(ctx.reranker.rerank('q', ['a', 'b'])).rejects.toThrow(/failed its check/)
      putRight(d.file('rr-test'), true)
      expect((await invoke(handlers, IPC.verifyModel, 'rr-test')).result).toBe('installed')
      expect(await ctx.reranker.rerank('q', ['a', 'b'])).toHaveLength(2) // its own role: re-armed
      expect(ctx.translator).toBe(latched) // the other role: untouched
      expect(await translate(ctx).catch((e: unknown) => isTranslationStartError(e) && e.modelDamaged)).toBe(true)
      await Promise.all([ctx.translator.stop(), ctx.reranker.stop()])
    })
  })


  it('startRuntime throws on an unknown model id', async () => {
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: false,
      runtime: committingRuntime()
    } as unknown as AppContext
    reg(ctx)
    await expectRefusalInEnAndDe(() => invoke(handlers, IPC.startRuntime, 'definitely-not-a-real-model'), 'main.models.unknown')
  })

  // #930 (A S-A1): the refusal a user really sees (Use on a model whose file differs from its checksum: the lazy list
  // showed it installed, the start's full hash finds the mismatch). No row covered it.
  it('startRuntime refuses a chat model whose file failed its check, in the interface language (#930)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hilbertraum-damaged-chat-'))
    const manifestsDir = join(root, 'model-manifests')
    writeChatManifest(manifestsDir, {
      id: 'damaged-chat',
      display_name: 'Damaged Chat',
      recommended_min_ram_gb: 1,
      recommended_ram_gb: 1,
      local_path: 'models/chat/damaged.gguf',
      sha256: createHash('sha256').update('the bytes the manifest expects').digest('hex')
    })
    mkdirSync(join(root, 'models', 'chat'), { recursive: true })
    writeFileSync(join(root, 'models', 'chat', 'damaged.gguf'), 'other bytes')
    const runtime = committingRuntime() // commits the model `start` is given: nothing committed = never started
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(manifestsDir),
      paths: { rootPath: root, configPath: bogusConfigDir() },
      isDev: false,
      runtime
    } as unknown as AppContext
    reg(ctx)
    await expectRefusalInEnAndDe(() => invoke(handlers, IPC.startRuntime, 'damaged-chat'), 'main.models.startDamaged', () => ({
      name: 'Damaged Chat'
    }))
    expect(runtime.activeModelId()).toBeNull()
  })

  // H6 (audit round 4): the zero-weights first-run journey — a MISSING chat model may be
  // started by a developer (toggle or dev build; the selecting factory then yields the
  // mock runtime), so a fresh clone can actually chat. Everything else is gated in MAIN.
  it('startRuntime allows a missing chat model for a developer (mock fallback)', async () => {
    let startedWith: unknown = null
    const db = seededDb()
    updateSettings(db, { developerMode: true }) // explicit opt-in (default is now false, M10)
    const ctx = {
      db,
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      // A drive whose policy permits unverified models — leniency now needs both a
      // developer AND a permitting policy (M-4 fail-closed neutralizes M-6).
      paths: { rootPath: join(tmpdir(), 'hilbertraum-no-weights'), configPath: devPolicyConfigDir() },
      isDev: false,
      runtime: {
        ...START_READS,
        start: async (o: unknown) => {
          startedWith = o
          return { running: true, modelId: 'qwen3-4b-instruct-q4', port: null, healthy: true, message: 'ok' }
        },
        activeModelId: () => null
      }
    } as unknown as AppContext
    reg(ctx)
    await invoke(handlers, IPC.startRuntime, 'qwen3-4b-instruct-q4')
    expect(startedWith).not.toBeNull()
  })

  // Issue #182: the manifest's `speculative_decoding` opt-in has to REACH the start ladder —
  // it is the ladder, not the manifest, that decides whether the flags are actually used, so a
  // dropped field here would be invisible (the model just quietly never speeds up).
  it('forwards the manifest speculative_decoding opt-in into the runtime start options', async () => {
    const started: Array<Record<string, unknown>> = []
    const db = seededDb()
    updateSettings(db, { developerMode: true })
    const ctx = {
      db,
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: { rootPath: join(tmpdir(), 'hilbertraum-no-weights'), configPath: devPolicyConfigDir() },
      isDev: false,
      runtime: {
        ...START_READS,
        start: async (o: Record<string, unknown>) => {
          started.push(o)
          return { running: true, modelId: String(o.modelId), port: null, healthy: true, message: 'ok' }
        },
        activeModelId: () => null
      }
    } as unknown as AppContext
    reg(ctx)
    await invoke(handlers, IPC.startRuntime, 'qwen3.8-27b-q4')
    expect(started[0].speculativeDecoding).toBe('mtp')
    // Every other model passes an explicit null rather than an absent key — the ladder's
    // "did this manifest opt in?" question must never be answered by an undefined.
    await invoke(handlers, IPC.startRuntime, 'qwen3.8-27b-q6')
    expect(started[1].speculativeDecoding).toBeNull()
  })

  // Issue #512: the manifest's `disable_prompt_cache` has to REACH the runtime start options — it
  // is the only per-model input to the chat argv's prompt-cache flag (`shared/prompt-cache-rules.ts`),
  // and a dropped field here would be invisible: the model would go on writing a host-cache copy
  // llama-server can never read back.
  it('forwards disable_prompt_cache into the runtime start options (#512)', async () => {
    const manifestsDir = mkdtempSync(join(tmpdir(), 'hilbertraum-dpc-'))
    for (const [id, extra] of [
      ['no-restore', { disable_prompt_cache: true }],
      ['restores', {}]
    ] as const) {
      writeFileSync(
        join(manifestsDir, `${id}.yaml`),
        stringify({
          id,
          display_name: id,
          family: 'qwen3.5',
          role: 'chat',
          format: 'gguf',
          runtime: 'llama_cpp',
          license: 'apache-2.0',
          size_on_disk_gb: 0.1,
          recommended_min_ram_gb: 1,
          recommended_ram_gb: 1,
          recommended_context_tokens: 4096,
          ...extra,
          local_path: `models/chat/${id}.gguf`,
          sha256: 'a'.repeat(64),
          license_review: { status: 'approved', reviewed_by: 'test', reviewed_at: '2026-09-27', notes: '' }
        })
      )
    }
    const started: Array<Record<string, unknown>> = []
    const db = seededDb()
    updateSettings(db, { developerMode: true })
    const ctx = {
      db,
      manifestSources: bundleOnly(manifestsDir),
      paths: { rootPath: join(tmpdir(), 'hilbertraum-no-weights'), configPath: devPolicyConfigDir() },
      isDev: false,
      runtime: {
        ...START_READS,
        start: async (o: Record<string, unknown>) => {
          started.push(o)
          return { running: true, modelId: String(o.modelId), port: null, healthy: true, message: 'ok' }
        },
        activeModelId: () => null
      }
    } as unknown as AppContext
    reg(ctx)
    await invoke(handlers, IPC.startRuntime, 'no-restore')
    expect(started[0].disablePromptCache).toBe(true)
    expect(promptCacheServerArgs({ disablePromptCache: true, totalRamBytes: 64 * 1024 ** 3 })).toEqual([
      '--cache-ram',
      '0'
    ])
    // Without the field: an explicit false, so the argv carries the RAM-scaled ceiling.
    await invoke(handlers, IPC.startRuntime, 'restores')
    expect(started[1].disablePromptCache).toBe(false)
    // The #399 family field is gone from the start options.
    expect('family' in started[1]).toBe(false)
  })

  it('the four former #399 families start with the prompt cache on (#512)', async () => {
    const started: Array<Record<string, unknown>> = []
    const db = seededDb()
    updateSettings(db, { developerMode: true })
    const ctx = {
      db,
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: { rootPath: join(tmpdir(), 'hilbertraum-no-weights'), configPath: devPolicyConfigDir() },
      isDev: false,
      runtime: {
        ...START_READS,
        start: async (o: Record<string, unknown>) => {
          started.push(o)
          return { running: true, modelId: String(o.modelId), port: null, healthy: true, message: 'ok' }
        },
        activeModelId: () => null
      }
    } as unknown as AppContext
    reg(ctx)
    // The four former #399 families: cache on by owner ruling.
    for (const id of ['qwen3.5-9b-ud-q4kxl', 'qwen3.6-27b-q4', 'qwen3.8-27b-q4', 'gemma4-12b-it-qat-q4']) {
      await invoke(handlers, IPC.startRuntime, id)
    }
    expect(started.map((o) => o.disablePromptCache)).toEqual([false, false, false, false])
  })

  it('refuses the mock fallback on a PACKAGED build with no policy.json (M-4 fail-closed)', async () => {
    // developerMode is ON, but a packaged build (isDev:false) with a missing policy.json
    // now fails closed to the strict posture (allow_unverified_models:false), so the
    // unverified mock fallback is NOT granted — neutralizing M-6.
    const db = seededDb()
    updateSettings(db, { developerMode: true })
    const ctx = {
      db,
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(), // missing config dir → no policy.json
      isDev: false,
      runtime: committingRuntime()
    } as unknown as AppContext
    reg(ctx)
    await expectRefusalInEnAndDe(() => invoke(handlers, IPC.startRuntime, 'qwen3-4b-instruct-q4'), 'main.models.startMissing', () => ({
      name: catalogName('qwen3-4b-instruct-q4')
    }))
  })

  it('a dev build counts as developer even with the toggle off (isDev)', async () => {
    let started = false
    const ctx = {
      db: seededDb(), // developerMode defaults to FALSE (M10)
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: {
        ...START_READS,
        start: async () => {
          started = true
          return { running: true, modelId: 'qwen3-4b-instruct-q4', port: null, healthy: true, message: 'ok' }
        },
        activeModelId: () => null
      }
    } as unknown as AppContext
    reg(ctx)
    await invoke(handlers, IPC.startRuntime, 'qwen3-4b-instruct-q4')
    expect(started).toBe(true)
  })

  it('startRuntime refuses a missing model for a non-developer', async () => {
    const ctx = {
      db: seededDb(), // developerMode defaults to false
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: false,
      runtime: committingRuntime()
    } as unknown as AppContext
    reg(ctx)
    await expectRefusalInEnAndDe(() => invoke(handlers, IPC.startRuntime, 'qwen3-4b-instruct-q4'), 'main.models.startMissing', () => ({
      name: catalogName('qwen3-4b-instruct-q4')
    }))
  })

  // M10: the drive POLICY is authoritative — a commercial policy.json disables developer
  // leniency (and thus the mock fallback) even when the toggle/dev build says developer.
  it('a commercial policy vetoes developer leniency (no mock fallback)', async () => {
    const configPath = mkdtempSync(join(tmpdir(), 'hilbertraum-policy-'))
    writeFileSync(
      join(configPath, 'policy.json'),
      JSON.stringify({
        models: { allow_unverified_models: false, require_sha256_match: true }
      }),
      'utf8'
    )
    const db = seededDb()
    updateSettings(db, { developerMode: true })
    const ctx = {
      db,
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: { rootPath: join(tmpdir(), 'hilbertraum-no-weights'), configPath },
      isDev: true,
      runtime: committingRuntime()
    } as unknown as AppContext
    reg(ctx)
    await expectRefusalInEnAndDe(() => invoke(handlers, IPC.startRuntime, 'qwen3-4b-instruct-q4'), 'main.models.startMissing', () => ({
      name: catalogName('qwen3-4b-instruct-q4')
    }))
  })

  it('startRuntime rejects an embeddings model (the chat runtime loads chat models only)', async () => {
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: committingRuntime()
    } as unknown as AppContext
    reg(ctx)
    // #930: by its display name, without the role code ("a embeddings model" was never English either).
    await expectRefusalInEnAndDe(() => invoke(handlers, IPC.startRuntime, 'multilingual-e5-small-q8'), 'main.models.notChat', () => ({
      name: catalogName('multilingual-e5-small-q8')
    }))
  })

  // Post-MVP RAM gate: installed weights that exceed this machine's memory are refused
  // with a friendly error (the UI also disables the buttons; this guards auto-start and
  // non-UI callers). The mock fallback (missing weights) is NOT gated — it uses no RAM.
  it('startRuntime refuses installed weights that need more RAM than this machine has', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hilbertraum-ramgate-'))
    const manifestsDir = join(root, 'model-manifests')
    mkdirSync(manifestsDir, { recursive: true })
    writeChatManifest(manifestsDir)
    mkdirSync(join(root, 'models', 'chat'), { recursive: true })
    writeFileSync(join(root, 'models', 'chat', 'huge.gguf'), 'weights') // present → installed (dev leniency)

    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(manifestsDir),
      paths: { rootPath: root, configPath: bogusConfigDir() },
      isDev: true,
      runtime: committingRuntime()
    } as unknown as AppContext
    reg(ctx)
    await expectRefusalInEnAndDe(() => invoke(handlers, IPC.startRuntime, 'huge-model'), 'main.models.startNeedsRam', hugeModelRam)
  })

  // Phase 20: getRuntimeStatus enriches the running model with its manifest's
  // supports_thinking_mode flag (the renderer gates the Deep answer mode on it).
  it('getRuntimeStatus reports supportsThinkingMode for the running model', async () => {
    const status = {
      running: true,
      modelId: 'qwen3-4b-instruct-q4',
      port: 1234,
      healthy: true,
      message: 'ok'
    }
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: { status: () => ({ ...status }), activeModelId: () => status.modelId }
    } as unknown as AppContext
    reg(ctx)

    const { result } = await invoke(handlers, IPC.getRuntimeStatus)
    // All four bundled Qwen3 chat manifests declare supports_thinking_mode: true.
    expect(result).toMatchObject({ running: true, supportsThinkingMode: true })
  })

  it('getRuntimeStatus leaves the thinking flag absent when stopped or unknown', async () => {
    const stopped = { running: false, modelId: null, port: null, healthy: false, message: 'Stopped' }
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: { status: () => ({ ...stopped }), activeModelId: () => null }
    } as unknown as AppContext
    reg(ctx)

    const { result } = await invoke(handlers, IPC.getRuntimeStatus)
    expect((result as { supportsThinkingMode?: boolean }).supportsThinkingMode).toBeUndefined()
  })

  // #36: getRuntimeStatus enriches a RUNNING status with the settings' gpuAutoDisabled
  // latch, so the Chat header hint can say "compatibility mode" instead of a bare CPU.
  // A stopped runtime stays unenriched (the flag is meaningless with nothing running).
  it('getRuntimeStatus reports the gpuAutoDisabled latch while running — absent when stopped', async () => {
    const running = {
      running: true,
      modelId: 'qwen3-4b-instruct-q4',
      port: 1234,
      healthy: true,
      message: 'ok',
      backend: 'cpu' as const
    }
    const db = seededDb()
    updateSettings(db, { gpuAutoDisabled: true })
    const ctx = {
      db,
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: { status: () => ({ ...running }), activeModelId: () => running.modelId }
    } as unknown as AppContext
    reg(ctx)
    const { result } = await invoke(handlers, IPC.getRuntimeStatus)
    expect(result).toMatchObject({ running: true, backend: 'cpu', gpuAutoDisabled: true })

    const stopped = { running: false, modelId: null, port: null, healthy: false, message: 'Stopped' }
    const ctx2 = {
      db,
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: { status: () => ({ ...stopped }), activeModelId: () => null }
    } as unknown as AppContext
    reg(ctx2)
    const { result: stoppedResult } = await invoke(handlers, IPC.getRuntimeStatus)
    expect((stoppedResult as { gpuAutoDisabled?: boolean }).gpuAutoDisabled).toBeUndefined()
  })

  // #107 / #656: the "Starting…" window carries an expected load time: the bytes the start reads
  // over this drive's effective read speed (#108). The sample is read once per window, so the 2.5 s
  // status poll costs no settings read; a sample that lands mid-window counts from the next one.
  it('getRuntimeStatus estimates a start from the drive’s read speed, read once per load window (#107)', async () => {
    resetEffectiveReadForTests()
    const stopped: RuntimeStatus = { running: false, modelId: null, port: null, healthy: false, message: 'Stopped' }
    const loading = (bytesTotal: number | null): RuntimeStatus => ({
      ...stopped,
      message: 'Starting',
      startingModelId: 'qwen3-4b-instruct-q4',
      starting: { elapsedMs: 1_000, bytesTotal }
    })
    let current = loading(4e9)
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: { status: () => structuredClone(current), activeModelId: () => null }
    } as unknown as AppContext
    reg(ctx)
    const expectedMs = async (): Promise<number | null | undefined> =>
      ((await invoke(handlers, IPC.getRuntimeStatus)).result as RuntimeStatus).starting?.expectedMs
    try {
      // No sample on this computer yet (a fresh install): no estimate, the line stays indeterminate.
      expect(await expectedMs()).toBeUndefined()
      recordChecksumRead(500e6, 5_000, 'other-model') // 100 MB/s
      expect(await expectedMs()).toBeUndefined() // the window already read its sample
      current = stopped
      await expectedMs() // the window ends
      current = loading(4e9)
      expect(await expectedMs()).toBe(40_000) // 4 GB at 100 MB/s
      current = loading(null) // a weight that could not be measured
      expect(await expectedMs()).toBeUndefined()
    } finally {
      current = stopped
      await expectedMs()
      resetEffectiveReadForTests()
    }
  })

  it('verifyModel reports the fresh install state and throws on an unknown id', async () => {
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: { activeModelId: () => null }
    } as unknown as AppContext
    reg(ctx)
    const { result } = await invoke(handlers, IPC.verifyModel, 'qwen3-4b-instruct-q4')
    expect(result).toBe('missing') // no weights on disk in this fixture
    await expectRefusalInEnAndDe(() => invoke(handlers, IPC.verifyModel, 'nope'), 'main.models.unknown') // #930
  })

  it('verifyModel re-arms the #372 unloadable-model latch for THAT model only (a re-verified file is a new file)', async () => {
    const ctx = {
      db: seededDb(),
      manifestSources: bundleOnly(CATALOG_MANIFESTS),
      paths: noWeightPaths(),
      isDev: true,
      runtime: { activeModelId: () => null }
    } as unknown as AppContext
    reg(ctx)
    latchModelLoad('qwen3-4b-instruct-q4', 'unknown model architecture')
    latchModelLoad('other-model', 'unknown model architecture')
    await invoke(handlers, IPC.verifyModel, 'qwen3-4b-instruct-q4')
    expect(modelLoadLatchReason('qwen3-4b-instruct-q4')).toBeNull()
    expect(modelLoadLatchReason('other-model')).toBe('unknown model architecture')
    // An unknown id throws BEFORE the clear — nothing else is re-armed by a bad request.
    latchModelLoad('qwen3-4b-instruct-q4', 'again')
    await expect(invoke(handlers, IPC.verifyModel, 'nope')).rejects.toThrow(t('en', 'main.models.unknown'))
    expect(modelLoadLatchReason('qwen3-4b-instruct-q4')).toBe('again')
    clearModelLoadLatches()
  })

  // #310: the multi-file seams of the model IPC — the re-verify button's per-file cache
  // invalidation, and the #107/#108/#114 byte + path accounting the runtime start receives.
  describe('multi-file weights reach every IPC seam (#310)', () => {
    const shardRel = (n: number): string => `models/chat/big-${String(n).padStart(5, '0')}-of-00003.gguf`
    const shardBody = (n: number): string => `sharded-weight-body-${n}`
    const shardAbs = (root: string, n: number): string => join(root, ...shardRel(n).split('/'))

    /** A temp drive carrying a three-shard model, every file present with its real hash. */
    function shardedDrive(): { root: string; manifestsDir: string } {
      const root = mkdtempSync(join(tmpdir(), 'hilbertraum-shards-'))
      const manifestsDir = join(root, 'model-manifests')
      mkdirSync(manifestsDir, { recursive: true })
      mkdirSync(join(root, 'models', 'chat'), { recursive: true })
      const sha = (n: number): string => createHash('sha256').update(shardBody(n)).digest('hex')
      for (const n of [1, 2, 3]) writeFileSync(shardAbs(root, n), shardBody(n))
      writeFileSync(
        join(manifestsDir, 'sharded.yaml'),
        stringify({
          id: 'sharded-chat',
          display_name: 'Sharded Chat',
          family: 'qwen3',
          role: 'chat',
          format: 'gguf',
          runtime: 'llama_cpp',
          license: 'apache-2.0',
          size_on_disk_gb: 0.1,
          recommended_min_ram_gb: 1,
          recommended_ram_gb: 1,
          recommended_context_tokens: 4096,
          local_path: shardRel(1),
          sha256: sha(1),
          license_review: { status: 'approved', reviewed_by: 'test', reviewed_at: '2026-09-07', notes: '' },
          // Emitted AFTER the top-level path/hash keys — the key order the flat scrapers need.
          files: [2, 3].map((n) => ({ local_path: shardRel(n), sha256: sha(n) }))
        })
      )
      return { root, manifestsDir }
    }

    it('verifyModel invalidates the cache entry of EVERY declared file', async () => {
      const { root, manifestsDir } = shardedDrive()
      // A stale, WRONG cached hash for the LAST shard: only a per-file invalidation can
      // recover from it — a weight-only invalidation would keep serving 'checksum_failed'.
      primeChecksum(shardAbs(root, 3), 'a'.repeat(64))
      const ctx = {
        db: seededDb(),
        manifestSources: bundleOnly(manifestsDir),
        paths: { rootPath: root, configPath: bogusConfigDir() },
        isDev: true,
        runtime: { activeModelId: () => null }
      } as unknown as AppContext
      reg(ctx)
      const { result } = await invoke(handlers, IPC.verifyModel, 'sharded-chat')
      expect(result).toBe('installed')
    })

    it('startRuntime passes every file as weightPaths and their SUM as weightBytes', async () => {
      const { root, manifestsDir } = shardedDrive()
      const started: Array<Record<string, unknown>> = []
      const ctx = {
        db: seededDb(),
        manifestSources: bundleOnly(manifestsDir),
        paths: { rootPath: root, configPath: bogusConfigDir() },
        isDev: true,
        runtime: {
          ...START_READS,
          start: async (o: Record<string, unknown>) => {
            started.push(o)
            return { running: true, modelId: String(o.modelId), port: null, healthy: true, message: 'ok' }
          },
          activeModelId: () => null
        }
      } as unknown as AppContext
      reg(ctx)
      await invoke(handlers, IPC.startRuntime, 'sharded-chat')
      // `--model` still receives shard 1 (llama.cpp finds the siblings by name)…
      expect(started[0].modelPath).toBe(shardAbs(root, 1))
      // …while the #114 prefetch list and the #107/#108 denominator cover the whole weight.
      expect(started[0].weightPaths).toEqual([1, 2, 3].map((n) => shardAbs(root, n)))
      expect(started[0].weightBytes).toBe(
        [1, 2, 3].reduce((sum, n) => sum + Buffer.byteLength(shardBody(n)), 0)
      )
    })
  })

  // Beta #27 (D70): the Models screen's collapsed "Use this model" action = select + start in one
  // MAIN-side handler. It must BOTH persist the active chat slot AND start the runtime, while the
  // §7.4 install gate + the RAM gate still refuse and a non-chat role is rejected before any persist.
  describe('useModel — collapse select + start (beta #27, D70)', () => {
    it('persists the active selection AND starts the runtime', async () => {
      let started = false
      const db = seededDb()
      const audited: string[] = []
      const ctx = {
        db,
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        paths: noWeightPaths(),
        isDev: true, // dev leniency → the missing-weights chat model mock-starts
        audit: (kind: string) => audited.push(kind),
        runtime: {
          ...START_READS,
          start: async () => {
            started = true
            return { running: true, modelId: 'qwen3-4b-instruct-q4', port: null, healthy: true, message: 'ok' }
          },
          activeModelId: () => null
        }
      } as unknown as AppContext
      reg(ctx)
      await invoke(handlers, IPC.useModel, 'qwen3-4b-instruct-q4')
      // BOTH halves happened: the runtime started AND the choice is persisted as the active model.
      expect(started).toBe(true)
      expect(getSettings(db).activeModelId).toBe('qwen3-4b-instruct-q4')
      // One event chain: model_selected then runtime_started (the start emits its own).
      expect(audited).toEqual(['model_selected', 'runtime_started'])
    })

    it('aborts a yielding deep-index build before starting (mirrors startRuntime)', async () => {
      let aborted = false
      const ctx = {
        db: seededDb(),
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        paths: noWeightPaths(),
        isDev: true,
        docTasks: { abortActiveBuild: () => { aborted = true } },
        runtime: {
          ...START_READS,
          start: async () => ({ running: true, modelId: 'qwen3-4b-instruct-q4', port: null, healthy: true, message: 'ok' }),
          activeModelId: () => null
        }
      } as unknown as AppContext
      reg(ctx)
      await invoke(handlers, IPC.useModel, 'qwen3-4b-instruct-q4')
      expect(aborted).toBe(true)
    })

    it('the install gate still refuses a not-installed model for a non-developer (does not start)', async () => {
      let started = false
      const ctx = {
        db: seededDb(), // developerMode defaults to false → no mock fallback
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        paths: noWeightPaths(),
        isDev: false,
        runtime: { ...START_READS, start: async () => { started = true; return {} }, activeModelId: () => null }
      } as unknown as AppContext
      reg(ctx)
      await expectRefusalInEnAndDe(() => invoke(handlers, IPC.useModel, 'qwen3-4b-instruct-q4'), 'main.models.startMissing', () => ({
        name: catalogName('qwen3-4b-instruct-q4')
      }))
      expect(started).toBe(false)
    })

    it('the RAM gate still refuses installed weights that need more RAM (does not start)', async () => {
      const root = mkdtempSync(join(tmpdir(), 'hilbertraum-usemodel-ram-'))
      const manifestsDir = join(root, 'model-manifests')
      mkdirSync(manifestsDir, { recursive: true })
      writeChatManifest(manifestsDir)
      mkdirSync(join(root, 'models', 'chat'), { recursive: true })
      writeFileSync(join(root, 'models', 'chat', 'huge.gguf'), 'weights') // present → installed (dev leniency)
      let started = false
      const ctx = {
        db: seededDb(),
        manifestSources: bundleOnly(manifestsDir),
        paths: { rootPath: root, configPath: bogusConfigDir() },
        isDev: true,
        runtime: { ...START_READS, start: async () => { started = true; return {} }, activeModelId: () => null }
      } as unknown as AppContext
      reg(ctx)
      await expectRefusalInEnAndDe(() => invoke(handlers, IPC.useModel, 'huge-model'), 'main.models.startNeedsRam', hugeModelRam)
      expect(started).toBe(false)
    })

    it('rejects a non-chat role BEFORE persisting any selection', async () => {
      let started = false
      const db = seededDb()
      const ctx = {
        db,
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        paths: noWeightPaths(),
        isDev: true,
        runtime: { ...START_READS, start: async () => { started = true; return {} }, activeModelId: () => null }
      } as unknown as AppContext
      reg(ctx)
      await expectRefusalInEnAndDe(() => invoke(handlers, IPC.useModel, 'multilingual-e5-small-q8'), 'main.models.notChat', () => ({
        name: catalogName('multilingual-e5-small-q8')
      }))
      expect(started).toBe(false)
      // The upfront role guard runs before selectModel — the chat slot is untouched (no embeddings
      // slot side effect either).
      expect(getSettings(db).activeModelId).toBeNull()
    })
  })

  // Step 4-7 (Wave 7 rulings (a), (c) — resolving the scoped Opus review of step 4-6's finding
  // C2): `models:select` and `runtime:use` both reach `activeModelId` through `selectModel` ->
  // `updateSettings` (`services/models.ts`), bypassing `registerCoreIpc.ts`'s `settings:update`
  // handler (and its suspend hook) entirely — so each of these two channels must make the SAME
  // REAL-flip suspend decision on its own, through the SAME shared predicate
  // (`rerankerPostureInputsChanged`, `rag/device-posture.ts`), never a third independent copy.
  describe('models:select / runtime:use suspend the reranker on a REAL activeModelId change (step 4-7, Wave 7 rulings (a), (c))', () => {
    it('models:select with a chat model id suspends the sidecar (channel 2 of 3)', async () => {
      const suspend = vi.fn(async () => undefined)
      const ctx = {
        db: seededDb(),
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        reranker: { id: 'fake', rerank: async () => [], suspend }
      } as unknown as AppContext
      reg(ctx)
      await invoke(handlers, IPC.selectModel, 'qwen3-4b-instruct-q4')
      expect(suspend).toHaveBeenCalledTimes(1)
    })

    it('models:select with the SAME chat model id already active (no real flip) does not suspend', async () => {
      const suspend = vi.fn(async () => undefined)
      const db = seededDb()
      updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
      const ctx = {
        db,
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        reranker: { id: 'fake', rerank: async () => [], suspend }
      } as unknown as AppContext
      reg(ctx)
      await invoke(handlers, IPC.selectModel, 'qwen3-4b-instruct-q4')
      expect(suspend).not.toHaveBeenCalled()
    })

    // The channel that actually WRITES activeEmbeddingModelId: selecting an embeddings model
    // must not suspend the sidecar either (Wave 7 ruling (a): not a posture input), and the chat
    // slot (the actual posture input) is provably untouched by this selection.
    it('models:select with an embeddings model id writes activeEmbeddingModelId, never activeModelId, and does NOT suspend the sidecar', async () => {
      const suspend = vi.fn(async () => undefined)
      const db = seededDb()
      const ctx = {
        db,
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        reranker: { id: 'fake', rerank: async () => [], suspend }
      } as unknown as AppContext
      reg(ctx)
      await invoke(handlers, IPC.selectModel, 'multilingual-e5-small-q8')
      expect(getSettings(db).activeEmbeddingModelId).toBe('multilingual-e5-small-q8')
      expect(getSettings(db).activeModelId).toBeNull()
      expect(suspend).not.toHaveBeenCalled()
    })

    it('runtime:use (select + start) suspends the sidecar (channel 3 of 3) -- twice: the event-time release AND Wave 8 ruling (a)\'s committed-switch suspend (a REAL LlamaReranker\'s single-flight teardown shares these into ONE pass; this fake counts raw calls)', async () => {
      const suspend = vi.fn(async () => undefined)
      const ctx = {
        db: seededDb(),
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        paths: noWeightPaths(),
        isDev: true,
        reranker: { id: 'fake', rerank: async () => [], suspend },
        runtime: {
          ...START_READS,
          start: async () => ({ running: true, modelId: 'qwen3-4b-instruct-q4', port: null, healthy: true, message: 'ok' }),
          // Wave 8 ruling (a): nothing committed yet, and this fake never updates after
          // `start()` -- so the pending-switch check ALSO sees a genuine switch (null -> the
          // requested id), same as the event-time hook's `activeModelId` setting check.
          activeModelId: () => null
        }
      } as unknown as AppContext
      reg(ctx)
      await invoke(handlers, IPC.useModel, 'qwen3-4b-instruct-q4')
      expect(suspend).toHaveBeenCalledTimes(2)
    })

    it('runtime:use with the SAME chat model id already COMMITTED (no real flip on either check) does not suspend', async () => {
      const suspend = vi.fn(async () => undefined)
      const db = seededDb()
      updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
      const ctx = {
        db,
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        paths: noWeightPaths(),
        isDev: true,
        reranker: { id: 'fake', rerank: async () => [], suspend },
        runtime: {
          ...START_READS,
          start: async () => ({ running: true, modelId: 'qwen3-4b-instruct-q4', port: null, healthy: true, message: 'ok' }),
          // Wave 8 ruling (a): the runtime already has this SAME model committed, so the
          // pending-switch check also sees no flip -- the fake must say so for the fixture's
          // name ("no real flip on either check") to be honest about what it exercises.
          activeModelId: () => 'qwen3-4b-instruct-q4'
        }
      } as unknown as AppContext
      reg(ctx)
      await invoke(handlers, IPC.useModel, 'qwen3-4b-instruct-q4')
      expect(suspend).not.toHaveBeenCalled()
    })

    // Group 4 (ruling (c)'s end-to-end requirement), AMENDED by Wave 8 ruling (a) (step 4-8,
    // resolving the scoped Opus review of step 4-7's finding C3): the ORIGINAL test drove
    // `models:select`, which never commits a runtime at all — under Wave 8's option B′ the
    // posture reads `RuntimeManager.activeModelId()` (the COMMITTED model), never
    // `settings.activeModelId`, so a test that only ever writes the setting proves nothing about
    // the posture any more. This version drives `runtime:use` — a REAL committed switch — against
    // a fake runtime manager that tracks its own commit, and a REAL LlamaReranker wired to the
    // SAME shared posture helper `main/index.ts`'s own seam uses
    // (`resolveRerankerDevicePosture`/`snapshotRerankerOccupancy`), proving the caller's job that
    // the sidecar-level reranker suites leave out (`reranker-wave8.test.ts` drives a hand-held `posture`
    // variable directly; this one drives the REAL headroom gate off a REAL settings write
    // reaching a REAL manifest, through the actual IPC handler). What it proved BEFORE: the next
    // rerank() re-reads the posture after any settings-writing channel, never merely restarting
    // on a stale one. What it proves NOW: the same thing, but keyed to the moment the runtime
    // ACTUALLY commits — before that moment (the whole hash + gate window C3 exploited) the
    // posture still reads the OLD, still-resident model, which option B′ makes correct by
    // construction, not by a lucky suspend ordering. Fixture: the project's own measured GTX
    // 1070 Ti (#391 leg 2, {totalMb: 8273, freeMb: 7504} — cited in the scoped Opus review of
    // step 4-6, finding C2). Committed qwen3.5-9b-ud-q4kxl needs ~7284.1 MiB (remainder 219.9 <
    // the 2808.2 MiB floor) => posture 'cpu'; switching to qwen3.5-4b-ud-q4kxl needs ~3837.4 MiB
    // (remainder 3666.6 >= the floor) => posture 'gpu' once COMMITTED.
    it('end to end: a COMMITTED model switch (runtime:use) suspends the sidecar, and the NEXT rerank() lazily restarts and resolves the NEW posture from the runtime\'s committed model (not merely a restart)', async () => {
      class FakeChild extends EventEmitter implements ChildProcessLike {
        pid = 9
        killed = false
        kill(): boolean {
          this.killed = true
          queueMicrotask(() => this.emit('exit', 0, null))
          return true
        }
      }
      const calls: Array<{ args: string[] }> = []
      const spawn = (_c: string, args: string[]): ChildProcessLike => {
        calls.push({ args })
        return new FakeChild()
      }
      const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.endsWith('/health')) return { ok: true, status: 200 } as Response
        if (u.endsWith('/v1/rerank')) {
          const body = JSON.parse(String(init?.body)) as { documents: string[] }
          return {
            ok: true,
            status: 200,
            json: async () => ({ results: body.documents.map((_d, index) => ({ index, relevance_score: 0 })) })
          } as Response
        }
        throw new Error(`unexpected url ${u}`)
      }) as typeof fetch

      const db = seededDb()
      updateSettings(db, {
        gpuMode: 'auto',
        gpuAutoDisabled: false,
        gpuProbe: { devices: [CARDS.GTX_1070_TI], probedAt: new Date().toISOString() }
      })
      // `activeModelId()` returns the OLD model until `start()` resolves.
      const runtime = committingRuntime('qwen3.5-9b-ud-q4kxl')
      const pendingModelSwitches = createPendingModelSwitchCounter()
      // Mirrors main/index.ts's `createRerankerCallbacks` factory: read fresh, every call
      // (Wave 8 ruling (b)(Q) — no longer once per cold start).
      const devicePosture = vi.fn(() =>
        resolveRerankerDevicePosture(
          getSettings(db),
          bundleOnly(CATALOG_MANIFESTS),
          snapshotRerankerOccupancy(runtime, pendingModelSwitches, () => null)
        )
      )
      const reranker = new LlamaReranker({
        id: 'bge-reranker-v2-m3-f16',
        binPath: '/bin/llama-server',
        modelPath: '/models/reranker.gguf',
        findPort: async () => 53100,
        healthIntervalMs: 1,
        spawn,
        fetchImpl,
        devicePosture
      })
      const ctx = {
        db,
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        reranker,
        runtime,
        pendingModelSwitches,
        paths: noWeightPaths(),
        isDev: true
      } as unknown as AppContext
      reg(ctx)

      await reranker.rerank('q', ['d']) // cold start #1 — committed 9B
      expect(devicePosture).toHaveBeenCalledTimes(1)
      expect(devicePosture.mock.results[0]!.value).toBe('cpu') // T0: 9B committed, remainder < floor
      expect(calls[0]!.args).toContain('--device') // started CPU-pinned

      // Wave 8 ruling (a): `startModelRuntime` now AWAITS the reranker's single-flight suspend
      // itself (between the RAM gate and the shutdown re-check), so by the time this resolves
      // the teardown is guaranteed complete — no fire-and-forget capture hack needed any more.
      await invoke(handlers, IPC.useModel, 'qwen3.5-4b-ud-q4kxl') // a REAL committed switch
      expect(runtime.activeModelId()).toBe('qwen3.5-4b-ud-q4kxl') // the runtime actually committed
      expect(reranker.isLoaded()).toBe(false) // the teardown actually completed
      expect(pendingModelSwitches.count).toBe(0) // decremented, never stranded

      await reranker.rerank('q2', ['d2']) // the NEXT rerank() — must lazily restart
      expect(calls.length).toBe(2) // re-spawned, not reused
      expect(devicePosture).toHaveBeenCalledTimes(2) // re-READ, not merely a restart
      expect(devicePosture.mock.results[1]!.value).toBe('gpu') // T2: 4B committed, remainder >= floor
      expect(calls[1]!.args).not.toContain('--device') // the NEW start actually used the NEW posture
      await reranker.stop()
    })
  })

  // #599: the running model's liveness at the IPC boundary — the status read re-probes /health, a
  // start counts as "starting" from the request (its weight check included), and the AI Model card's
  // Restart starts the same model again. A real RuntimeManager over a stub runtime.
  describe('liveness of the running model (#599)', () => {
    const MODEL = 'qwen3-4b-instruct-q4'
    function liveCtx(): { ctx: AppContext; mgr: RuntimeManager; health: { healthy: boolean }; started: string[]; audits: string[] } {
      const health = { healthy: true }
      const started: string[] = []
      const audits: string[] = []
      const mgr = new RuntimeManager((o) => {
        started.push(o.modelId)
        return {
          modelId: o.modelId,
          start: async () => {},
          stop: async () => {},
          health: async () => ({ healthy: health.healthy, message: '', port: 1 }),
          // eslint-disable-next-line require-yield
          chatStream: async function* (): AsyncGenerator<string, void, unknown> {}
        }
      })
      const db = seededDb()
      updateSettings(db, { developerMode: true })
      const ctx = {
        db,
        manifestSources: bundleOnly(CATALOG_MANIFESTS),
        // The missing-weights developer start (mock fallback) — no multi-GB hash in a test.
        paths: { rootPath: join(tmpdir(), 'hilbertraum-no-weights'), configPath: devPolicyConfigDir() },
        isDev: false,
        runtime: mgr,
        audit: (_kind: string, message: string) => audits.push(message)
      } as unknown as AppContext
      reg(ctx)
      return { ctx, mgr, health, started, audits }
    }

    it('the status read re-checks a running model: a frozen process reads "not responding"', async () => {
      // Installed before the start, so the start's own health stamp lands on the fake clock.
      vi.useFakeTimers({ toFake: ['performance'] })
      try {
        const { mgr, health } = liveCtx()
        await invoke(handlers, IPC.startRuntime, MODEL)
        health.healthy = false // the process stopped answering /health (frozen, suspended)
        vi.advanceTimersByTime(10_000) // past the 10 s probe TTL
        const status = (await invoke(handlers, IPC.getRuntimeStatus)).result as RuntimeStatus
        expect(status).toMatchObject({ running: true, healthy: false, unresponsive: true })
        await mgr.stop()
      } finally {
        vi.useRealTimers()
      }
    })

    it('a start counts as starting from the request — while it still checks the weights', async () => {
      const { mgr } = liveCtx()
      let release!: () => void
      hashGate.hold = new Promise<void>((r) => (release = r))
      try {
        const start = invoke(handlers, IPC.startRuntime, MODEL)
        const during = (await invoke(handlers, IPC.getRuntimeStatus)).result as RuntimeStatus
        expect(during).toMatchObject({ running: false, startRequested: true })
        expect(during.startingModelId ?? null).toBeNull() // the load itself has not begun
        release()
        await start
      } finally {
        hashGate.hold = null
      }
      const after = (await invoke(handlers, IPC.getRuntimeStatus)).result as RuntimeStatus
      expect(after).toMatchObject({ running: true })
      expect(after.startRequested).toBeUndefined()
      await mgr.stop()
    })

    it('Restart starts the running model again and records it', async () => {
      const { mgr, started, audits } = liveCtx()
      await invoke(handlers, IPC.startRuntime, MODEL)
      const status = (await invoke(handlers, IPC.restartRuntime)).result as RuntimeStatus
      expect(status).toMatchObject({ running: true, modelId: MODEL })
      expect(started).toEqual([MODEL, MODEL])
      expect(audits).toContain(`Model runtime restarted: ${MODEL}`)
      await mgr.stop()
    })
  })
})

// Post-MVP: a restarted app showed an "active" model whose runtime was not running until
// the user manually pressed Start on the Models screen. maybeAutoStartActiveModel brings
// it up in the background once the workspace is usable — and must never throw/block.
describe('maybeAutoStartActiveModel', () => {
  function autoStartCtx(opts: {
    db: Db
    unlocked?: boolean
    runningModelId?: string | null
    onStart?: () => void
    /** AUD-03: a session-aware workspace stand-in (its `completeLock` / `completeUnlock` drive the session). */
    workspace?: WorkspaceStandIn
    /** The model definitions this version lists; default the committed catalog. */
    manifestsDir?: string | null
    /** The drive's own definitions folder (F-28's overlay); default none. */
    overlayDir?: string
    /** W-70: the notice bar (`ctx.runtimeNotice`). */
    runtimeNotice?: (message: string, target?: 'models') => void
    /** #599: a start request began (the runtime reads "starting" from here on). */
    onStartRequest?: () => void
  }): AppContext {
    return {
      db: opts.db,
      manifestSources: {
        ...bundleOnly(opts.manifestsDir === undefined ? CATALOG_MANIFESTS : opts.manifestsDir),
        overlay: opts.overlayDir ?? null
      },
      paths: { rootPath: join(tmpdir(), 'hilbertraum-no-weights'), configPath: bogusConfigDir() },
      isDev: true, // developer leniency → the missing-weights model may start (mock fallback)
      workspace: opts.workspace ?? workspaceStandIn({ unlocked: opts.unlocked !== false }),
      runtimeNotice: opts.runtimeNotice,
      runtime: {
        ...START_READS,
        beginStartRequest: () => {
          opts.onStartRequest?.()
          return START_READS.beginStartRequest()
        },
        start: async () => {
          opts.onStart?.()
          return { running: true, modelId: 'x', port: null, healthy: true, message: 'ok' }
        },
        activeModelId: () => opts.runningModelId ?? null
      },
      // #477: AppContext.pendingModelSwitches is required — startModelRuntime's committed-switch
      // branch calls it unconditionally now (no more `?.`/`??` fallback).
      pendingModelSwitches: createPendingModelSwitchCounter()
    } as unknown as AppContext
  }

  it('starts the persisted active model in the background', async () => {
    const db = seededDb()
    updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
    let resolveStarted!: () => void
    const started = new Promise<void>((r) => (resolveStarted = r))
    maybeAutoStartActiveModel(autoStartCtx({ db, onStart: resolveStarted }))
    await started // resolves only if the runtime start was actually invoked
  })

  it('does nothing without an active model, when disabled, when locked, or when already running', async () => {
    let starts = 0
    const onStart = (): void => {
      starts += 1
    }

    // No active model selected.
    maybeAutoStartActiveModel(autoStartCtx({ db: seededDb(), onStart }))

    // Toggle off.
    const dbOff = seededDb()
    updateSettings(dbOff, { activeModelId: 'qwen3-4b-instruct-q4', autoStartActiveModel: false })
    maybeAutoStartActiveModel(autoStartCtx({ db: dbOff, onStart }))

    // Workspace locked.
    const dbLocked = seededDb()
    updateSettings(dbLocked, { activeModelId: 'qwen3-4b-instruct-q4' })
    maybeAutoStartActiveModel(autoStartCtx({ db: dbLocked, unlocked: false, onStart }))

    // A runtime is already up — keep it.
    const dbRunning = seededDb()
    updateSettings(dbRunning, { activeModelId: 'qwen3-4b-instruct-q4' })
    maybeAutoStartActiveModel(autoStartCtx({ db: dbRunning, runningModelId: 'other', onStart }))

    // Deterministic teeth for the negative assert: drive a FIFTH, legitimate auto-start through
    // the SAME background path (discover → computeInstallState → runtime.start) and await its
    // landing. Any start wrongly launched by the four guarded calls above was enqueued on that
    // path earlier, so it has landed by now — no fixed "let any stray start land" sleep (TS-1).
    const dbSentinel = seededDb()
    updateSettings(dbSentinel, { activeModelId: 'qwen3-4b-instruct-q4' })
    let resolveSentinel!: () => void
    const sentinel = new Promise<void>((r) => (resolveSentinel = r))
    maybeAutoStartActiveModel(autoStartCtx({ db: dbSentinel, onStart: resolveSentinel }))
    await sentinel

    expect(starts).toBe(0)
  })

  // AUD-03 — the lock counterpart of the quit latch.
  //
  // `startModelRuntime` spends a long pre-start window in `computeInstallState`, hashing a
  // multi-GB GGUF. A quit landing inside that window is caught by the runtime manager's permanent
  // shutdown latch, which the start re-checks after the hash. A LOCK had no equivalent: the lock
  // handler's `runtime.stop()` finds no in-flight start (that is only registered once
  // `runtime.start()` is invoked, i.e. after the hash), the shutdown latch is quit-only, and
  // nothing downstream fails — the hash store deliberately swallows its write against a closed DB
  // to keep the session served, the RAM gate is OS-only, and the GPU-settings reads degrade to
  // safe defaults while locked. So the hash resolved after the lock finished and spawned a full
  // llama-server while the app sat at the unlock gate.

  /** Drive one legitimate auto-start to completion. Anything a previously-released start would
   *  have spawned was enqueued on this same path earlier, so it has landed by the time this
   *  resolves — a deterministic replacement for "wait a bit and hope" (the TS-1 sentinel idiom). */
  async function sentinelAutoStart(): Promise<void> {
    hashGate.hold = null
    const db = seededDb()
    updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
    let resolve!: () => void
    const landed = new Promise<void>((r) => (resolve = r))
    maybeAutoStartActiveModel(autoStartCtx({ db, onStart: resolve }))
    await landed
  }

  it('abandons a start whose weight-hash window spans a workspace LOCK (AUD-03)', async () => {
    const db = seededDb()
    updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
    let started = false
    const ws = workspaceStandIn()
    let release!: () => void
    hashGate.hold = new Promise<void>((r) => (release = r))

    maybeAutoStartActiveModel(
      autoStartCtx({ db, workspace: ws, onStart: () => { started = true } })
    )
    // Park the start inside the hash, then complete a lock underneath it.
    const tick = (): Promise<void> => new Promise((r) => setImmediate(r))
    for (let i = 0; i < 10; i++) await tick()
    expect(started).toBe(false) // still hashing — nothing spawned yet
    ws.completeLock()
    release()

    await sentinelAutoStart()
    expect(started).toBe(false) // the stale start refused instead of spawning a llama-server
  })

  it('abandons a start when a lock STARTS during the hash (DB still open, latch armed)', async () => {
    // The mid-teardown state is what the `isLocking()` half of the guard exists for: the lock is
    // under way but has not re-encrypted yet, so `isUnlocked()` is still true and the epoch is
    // unchanged — neither would refuse this start on its own.
    const db = seededDb()
    updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
    let started = false
    const ws = workspaceStandIn()
    let release!: () => void
    hashGate.hold = new Promise<void>((r) => (release = r))

    maybeAutoStartActiveModel(
      autoStartCtx({ db, workspace: ws, onStart: () => { started = true } })
    )
    const tick = (): Promise<void> => new Promise((r) => setImmediate(r))
    for (let i = 0; i < 10; i++) await tick()
    ws.beginLock()
    expect(ws.isUnlocked()).toBe(true) // the DB is open for the whole teardown…
    expect(ws.unlockEpoch()).toBe(1) // …and the session has not turned over
    release()

    await sentinelAutoStart()
    expect(started).toBe(false)
  })

  it('abandons a stale start when a lock AND a re-unlock both complete during the hash (epoch)', async () => {
    // The residual micro-window: after the re-unlock, `isUnlocked()` is true and `isLocking()` is
    // false again, so neither flag can tell this start apart from a fresh one — but it was
    // admitted into a session that no longer exists, and its weights/settings snapshot belongs to
    // that session. The monotonic unlock epoch is what catches it.
    const db = seededDb()
    updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
    let started = false
    const ws = workspaceStandIn()
    let release!: () => void
    hashGate.hold = new Promise<void>((r) => (release = r))

    maybeAutoStartActiveModel(
      autoStartCtx({ db, workspace: ws, onStart: () => { started = true } })
    )
    const tick = (): Promise<void> => new Promise((r) => setImmediate(r))
    for (let i = 0; i < 10; i++) await tick()
    ws.completeLock()
    ws.completeUnlock()
    expect(ws.isUnlocked()).toBe(true) // the flags alone now look exactly like "never locked"
    expect(ws.isLocking()).toBe(false)
    release()

    await sentinelAutoStart()
    expect(started).toBe(false)
  })

  it('a start whose hash window sees NO lock still starts (the guard is not a blanket refusal)', async () => {
    const db = seededDb()
    updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
    let started = false
    const ws = workspaceStandIn()
    let release!: () => void
    hashGate.hold = new Promise<void>((r) => (release = r))

    maybeAutoStartActiveModel(
      autoStartCtx({ db, workspace: ws, onStart: () => { started = true } })
    )
    const tick = (): Promise<void> => new Promise((r) => setImmediate(r))
    for (let i = 0; i < 10; i++) await tick()
    release()

    await sentinelAutoStart()
    expect(started).toBe(true)
  })

  // W-70 / C09 (app-update plan, T3.11; copy deck part 1): after a "Go back" the workspace keeps the newer version's
  // choice of model, which release 1 may not list. The auto-start then names it in the notice bar ("Go to AI Model")
  // instead of failing silently, once per unlocked session, and changes nothing: no start, no other model, no write.
  describe('an active model this version cannot list (W-70, C09)', () => {
    const NEWER = 'qwen9-from-a-newer-version'
    afterEach(() => applyUiLanguageSetting('en'))

    /** One auto-start of `NEWER` (or `modelId`) on a fresh context; what it noticed and how many starts it began. */
    async function autoStart(
      db: Db,
      over: { manifestsDir?: string | null; overlayDir?: string; workspace?: WorkspaceStandIn } = {}
    ): Promise<{ notices: Array<[string, string | undefined]>; startRequests: number }> {
      const notices: Array<[string, string | undefined]> = []
      let startRequests = 0
      await maybeAutoStartActiveModel(
        autoStartCtx({
          db,
          ...over,
          runtimeNotice: (message, target) => void notices.push([message, target]),
          onStartRequest: () => {
            startRequests += 1
          }
        })
      )
      return { notices, startRequests }
    }
    const settingsRows = (db: Db): unknown =>
      db.prepare('SELECT key, value_json, updated_at FROM settings ORDER BY key').all()

    it('names the model in the interface language with the AI Model button, starts nothing and changes nothing', async () => {
      const db = seededDb()
      updateSettings(db, { activeModelId: NEWER })
      const before = settingsRows(db)

      applyUiLanguageSetting('en')
      const en = await autoStart(db)
      applyUiLanguageSetting('de')
      const de = await autoStart(db)

      // The deck's text, byte for byte (C09, legal-sensitive and frozen).
      expect(en.notices).toEqual([
        [`${NEWER} isn’t available in this version of HilbertRaum, so it wasn’t started. Choose another model on the AI Model screen.`, 'models']
      ])
      expect(de.notices).toEqual([
        [
          `${NEWER} ist in dieser Version von HilbertRaum nicht verfügbar und wurde deshalb nicht gestartet. Wähle im KI-Modell-Bereich ein anderes Modell.`,
          'models'
        ]
      ])
      expect(en.startRequests + de.startRequests).toBe(0)
      // The choice is kept byte for byte (going forward again finds it), and nothing else was written.
      expect(settingsRows(db)).toEqual(before)
    })

    it('an id listed only as needing a newer HilbertRaum gets the same notice', async () => {
      // The usual case after a "Go back": the restored content keeps the newer version's definitions.
      const dir = manifestsDirWith(rawManifest(), rawManifest({ id: NEWER, local_path: 'models/chat/qwen9.gguf', min_app_version: '999.0.0' }))
      expect(discoverManifests(dir).unsupported.map((u) => u.manifest.id)).toEqual([NEWER])
      const db = seededDb()
      updateSettings(db, { activeModelId: NEWER })

      const { notices, startRequests } = await autoStart(db, { manifestsDir: dir })

      expect(notices).toEqual([[t('en', 'main.models.activeUnavailable', { model: NEWER }), 'models']])
      expect(startRequests).toBe(0)
    })

    it('says it once per unlocked session: a failed lock’s restart does not repeat it, the next unlock does', async () => {
      const db = seededDb()
      updateSettings(db, { activeModelId: NEWER })
      const ws = workspaceStandIn()

      expect((await autoStart(db, { workspace: ws })).notices).toHaveLength(1)
      // registerWorkspaceIpc's failed lock restarts the eager services in the same session (no epoch bump).
      expect((await autoStart(db, { workspace: ws })).notices).toHaveLength(0)
      ws.completeLock()
      ws.completeUnlock()
      expect((await autoStart(db, { workspace: ws })).notices).toHaveLength(1)
    })

    it.each<[string, string, () => string | null]>([
      // The catalog lists it; its weight file is not on this drive (the developer mock fallback starts it here).
      ['a listed model whose weight file is missing', 'qwen3-4b-instruct-q4', () => CATALOG_MANIFESTS],
      ['a listed model whose role is not chat', 'multilingual-e5-small-q8', () => CATALOG_MANIFESTS],
      ['no model definitions folder', NEWER, () => null],
      ['a definitions folder that is not there', NEWER, () => join(tmpdir(), 'hilbertraum-no-such-manifests-dir')]
    ])('not this case: %s (today’s start path, no notice)', async (_label, modelId, dir) => {
      const db = seededDb()
      updateSettings(db, { activeModelId: modelId })

      const { notices, startRequests } = await autoStart(db, { manifestsDir: dir() })

      expect(notices).toEqual([])
      expect(startRequests).toBe(1)
    })

    /**
     * Model definitions where one file cannot be read just now (review R1-3: an antivirus hold on a freshly plugged-in
     * stick): a folder link named like a definition, which the walk lists as a file and whose read fails (EISDIR) on every
     * OS. The walk reports it in `errors` and goes on. `junction` needs no privilege on Windows and is a folder symlink elsewhere.
     */
    function withHeldDefinition(...readable: Array<Record<string, unknown>>): string {
      const dir = manifestsDirWith(...readable)
      symlinkSync(mkdtempSync(join(tmpdir(), 'hilbertraum-held-definition-')), join(dir, 'held.yaml'), 'junction')
      return dir
    }

    /** Home's read in the same session: what the status the shell polls says, over the same workspace (one verdict). */
    async function homeFlagged(db: Db, ws: WorkspaceStandIn, manifestsDir: string = CATALOG_MANIFESTS): Promise<boolean | undefined> {
      registerCoreIpc({
        trustedSenders: ANY_SENDER,
        paths: { configPath: bogusConfigDir() },
        db,
        manifestSources: bundleOnly(manifestsDir),
        workspace: Object.assign(ws, {
          getState: (): WorkspaceStateInfo => ({ state: 'unlocked', mode: 'encrypted', plaintextAllowed: false, encryptionRequired: true })
        })
      } as unknown as AppContext)
      return ((await invoke(handlers, IPC.getAppStatus)).result as AppStatus).activeModelUnavailable
    }

    it('one definition that cannot be read just now: no notice, today’s start path, and Home not flagged (R1-3)', async () => {
      // The held file may be the active model's own: the walk cannot say, so "isn't available in this version" could be
      // false, and kept for the whole session. A manual start a moment later finds it.
      const dir = withHeldDefinition(rawManifest({ id: 'another-chat-model', local_path: 'models/chat/another.gguf' }))
      expect(discoverManifests(dir).errors).toHaveLength(1)
      const db = seededDb()
      updateSettings(db, { activeModelId: 'qwen3-4b-instruct-q4' })
      const ws = workspaceStandIn()

      const { notices, startRequests } = await autoStart(db, { manifestsDir: dir, workspace: ws })

      expect(notices).toEqual([])
      expect(startRequests).toBe(1)
      expect(await homeFlagged(db, ws, dir)).toBe(false)
    })

    it('an id listed as needing a newer HilbertRaum gets the notice even while another definition cannot be read (R1-3)', async () => {
      const dir = withHeldDefinition(rawManifest({ id: NEWER, local_path: 'models/chat/qwen9.gguf', min_app_version: '999.0.0' }))
      const walk = discoverManifests(dir)
      expect([walk.unsupported.map((u) => u.manifest.id), walk.errors.length]).toEqual([[NEWER], 1])
      const db = seededDb()
      updateSettings(db, { activeModelId: NEWER })
      const ws = workspaceStandIn()

      const { notices, startRequests } = await autoStart(db, { manifestsDir: dir, workspace: ws })

      expect(notices).toEqual([[t('en', 'main.models.activeUnavailable', { model: NEWER }), 'models']])
      expect(startRequests).toBe(0)
      expect(await homeFlagged(db, ws, dir)).toBe(true)
    })

    /** A definitions folder with one usable model and `text` as a second file, which the walk reads and cannot use. */
    function withBrokenDefinition(text: string): string {
      const dir = manifestsDirWith(rawManifest())
      writeFileSync(join(dir, 'broken.yaml'), text)
      expect(discoverManifests(dir).errors).toHaveLength(1)
      return dir
    }

    // #1062: a definition that was read and is bad stays bad, and it is another model's: nothing on the drive names the
    // active model, so the sentence is true and the notice shows.
    it.each<[string, string]>([
      ['fails validation', stringify({ id: 'my-other-model' })],
      ['is not valid YAML', 'id: my-other-model\ndisplay_name: [unclosed\n'],
      ['is JSON cut short', '{"id": "my-other-model", "role": '],
      ['is JSON cut short, one key a line', '{\n  "id": "my-other-model",\n  "role": '],
      ['is a duplicate', stringify(rawManifest())]
    ])('another model’s definition that %s does not silence the notice (#1062)', async (_label, text) => {
      const dir = withBrokenDefinition(text)
      const db = seededDb()
      updateSettings(db, { activeModelId: NEWER })
      const ws = workspaceStandIn()

      const { notices, startRequests } = await autoStart(db, { manifestsDir: dir, workspace: ws })

      expect(notices).toEqual([[t('en', 'main.models.activeUnavailable', { model: NEWER }), 'models']])
      expect(startRequests).toBe(0)
      expect(await homeFlagged(db, ws, dir)).toBe(true)
    })

    // The user has a definition of the active model, but a broken one: "isn’t available in this version" would blame the
    // version for a file they can mend, so nothing is said.
    it.each<[string, string]>([
      ['fails validation', stringify({ id: NEWER })],
      ['is not valid YAML (its id has no closing quote)', `id: "${NEWER}\ndisplay_name: My model\n`],
      ['is empty, so it may be any model’s', ''],
      ['has no id of its own, only one inside another key, so it may be any model’s', 'display_name: My model\nsource:\n  id: some-repository\n']
    ])('a definition of the active model that %s: no notice, today’s start path, and Home not flagged (#1062)', async (_label, text) => {
      const dir = withBrokenDefinition(text)
      const db = seededDb()
      updateSettings(db, { activeModelId: NEWER })
      const ws = workspaceStandIn()

      const { notices, startRequests } = await autoStart(db, { manifestsDir: dir, workspace: ws })

      expect(notices).toEqual([])
      expect(startRequests).toBe(1)
      expect(await homeFlagged(db, ws, dir)).toBe(false)
    })

    it.runIf(canMakeUnreadable)('the drive’s definitions folder cannot be read just now: no notice, today’s start path (#1062)', async () => {
      const overlayDir = manifestsDirWith(rawManifest({ id: 'my-own-model', local_path: 'models/chat/own.gguf' }))
      const db = seededDb()
      updateSettings(db, { activeModelId: 'my-own-model' })

      const undo = makeUnreadable(overlayDir)
      try {
        expect(() => readdirSync(overlayDir)).toThrow() // else its model is simply listed, which looks the same here
        const { notices, startRequests } = await autoStart(db, { overlayDir })
        expect(notices).toEqual([])
        expect(startRequests).toBe(1)
      } finally {
        undo()
      }
    })

    it.each<[string, () => string]>([
      ['nothing', () => join(tmpdir(), 'hilbertraum-no-such-manifests-dir')],
      [
        'a file',
        () => {
          const file = join(mkdtempSync(join(tmpdir(), 'hilbertraum-manifests-file-')), 'model-manifests')
          writeFileSync(file, '')
          return file
        }
      ]
    ])('the drive has %s at the definitions folder’s name: nothing names the model, so the notice shows (#1062)', async (_label, overlayDir) => {
      const db = seededDb()
      updateSettings(db, { activeModelId: 'my-own-model' })

      const { notices } = await autoStart(db, { overlayDir: overlayDir() })

      expect(notices).toEqual([[t('en', 'main.models.activeUnavailable', { model: 'my-own-model' }), 'models']])
    })

    it('an active model id of another type (only a later writer could store one) keeps today’s start path, no notice (R1-4)', async () => {
      const db = seededDb()
      db.prepare("UPDATE settings SET value_json = '42' WHERE key = 'activeModelId'").run()
      expect(getSettings(db).activeModelId).toBe(42)

      const { notices, startRequests } = await autoStart(db)

      expect(notices).toEqual([])
      expect(startRequests).toBe(1)
    })

    it('the auto-start switch off: no notice and no start, and Home still shows its no-model state (R1-4)', async () => {
      const db = seededDb()
      updateSettings(db, { activeModelId: NEWER, autoStartActiveModel: false })
      const ws = workspaceStandIn()

      const { notices, startRequests } = await autoStart(db, { workspace: ws })

      expect(notices).toEqual([])
      expect(startRequests).toBe(0)
      // The status does not read the switch: Home shows "Almost set up.", "No model selected yet" and "Choose a model"
      // (ChatHomeNav's W-70 row), which holds, since a manual start cannot run this model either.
      expect(await homeFlagged(db, ws)).toBe(true)
    })
  })
})
