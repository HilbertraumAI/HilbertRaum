import { vi } from 'vitest'
import type { PreloadApi } from '../../src/preload'
import {
  DEFAULT_SETTINGS,
  type DownloadJob,
  type EngineDownloadJob,
  type EngineDownloadPreview,
  type EngineDownloadPreviewItem,
  type EngineStatus,
  type ModelDownloadInfo,
  type ModelInfo,
  type OcrInstallStatus,
  type PolicyStatus
} from '../../src/shared/types'
import { stubApi } from './renderer'
import { STOPPED_RUNTIME, appStatus, makePolicyStatus, updatesStatus } from './status'

// Typed fixtures for the Models renderer suites and the pure library rules. `window` is touched only
// inside `stubModelsApi`, so a node-environment suite (unit/model-library) can import `modelInfo`.

/**
 * A complete `ModelInfo`: chat, llama_cpp, not on the drive, not recommended. `insufficientRam` and
 * `download` stay ABSENT: "absent means runnable" and "a manual entry has no download block" are rows.
 */
export function modelInfo(over: Partial<ModelInfo> = {}): ModelInfo {
  return {
    id: 'm',
    displayName: 'M',
    family: 'qwen3.8',
    role: 'chat',
    format: 'gguf',
    runtime: 'llama_cpp',
    license: 'apache-2.0',
    sizeOnDiskGb: 16,
    recommendedMinRamGb: 24,
    recommendedRamGb: 32,
    recommendedContextTokens: 8192,
    localPath: 'models/chat/m.gguf',
    state: 'missing',
    recommended: false,
    ...over
  }
}

export const OBTAINABLE_DOWNLOAD: ModelDownloadInfo = {
  url: 'https://example.test/weights.gguf',
  sizeBytes: 1000,
  licenseUrl: null,
  licenseApproved: true
}

/** #196: the pinned upstream file is gone; the row explains instead of offering a button. */
export const WITHDRAWN_DOWNLOAD: ModelDownloadInfo = {
  ...OBTAINABLE_DOWNLOAD,
  withdrawn: 'the publisher removed it'
}

export function downloadJob(over: Partial<DownloadJob> = {}): DownloadJob {
  return {
    jobId: 'j1',
    modelId: 'm',
    status: 'downloading',
    receivedBytes: 0,
    totalBytes: 100,
    unverified: false,
    error: null,
    ...over
  }
}

export function engineJob(over: Partial<EngineDownloadJob> = {}): EngineDownloadJob {
  return {
    jobId: 'e1',
    status: 'downloading',
    receivedBytes: 100_000_000,
    totalBytes: 400_000_000,
    unverified: false,
    binaryPath: null,
    error: null,
    ...over
  }
}

/** #843: one archive of an engine preview — the Windows chat engine at the b12110 pin, as main states it. */
export function enginePreviewItem(over: Partial<EngineDownloadPreviewItem> = {}): EngineDownloadPreviewItem {
  return {
    family: 'llama_cpp',
    version: 'b12110',
    installed: null,
    backend: 'vulkan',
    os: 'win',
    arch: 'x64',
    safetyNet: false,
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12110/llama-b12110-bin-win-vulkan-x64.zip',
    sizeBytes: 37_661_146,
    license: 'MIT',
    bundledLicense: 'Apache-2.0 WITH LLVM-exception (libomp.dll)',
    licenseUrl: 'https://github.com/ggml-org/llama.cpp/blob/b12110/LICENSE',
    ...over
  }
}

/** #843: what `getEnginePlan` answers — by default the plain install of the chat engine. */
export function enginePreview(over: Partial<EngineDownloadPreview> = {}): EngineDownloadPreview {
  const items = over.items ?? [enginePreviewItem()]
  const known = items.every((i) => i.sizeBytes != null)
  return { kind: 'install', items, totalBytes: known ? items.reduce((n, i) => n + (i.sizeBytes ?? 0), 0) : null, ...over }
}

/** The chat engine is fetchable and not on the drive: the screen's "Install AI engine" banner. */
export const ENGINE_MISSING: EngineStatus = {
  installed: false,
  available: true,
  version: null,
  backend: null,
  missingFamilies: ['llama_cpp']
}

/** Every required engine is in place: no banner. */
export const ENGINE_INSTALLED: EngineStatus = {
  installed: true,
  available: true,
  version: null,
  backend: null,
  missingFamilies: []
}

/** A drive with no usable OCR source list: the AI Model screen's OCR row stays hidden. */
export const NO_OCR_SOURCES: OcrInstallStatus = {
  available: false,
  languages: [],
  totalBytes: 0,
  sourceHost: null,
  license: 'Apache-2.0'
}

/** The policy allows downloads and the user's setting is on. */
export function downloadsAllowedPolicy(): PolicyStatus {
  return makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: true })
}

/** What `ModelsScreen` reads beyond the App shell: for a row that navigates there, spread into `appShellStubs`. */
export function modelsScreenStubs(): Partial<PreloadApi> {
  return {
    listModels: vi.fn(async (): Promise<ModelInfo[]> => []),
    getEngineStatus: vi.fn(async () => ENGINE_INSTALLED),
    listDownloadJobs: vi.fn(async (): Promise<DownloadJob[]> => []),
    onModelVerifyProgress: vi.fn(() => () => {}),
    getOcrInstallStatus: vi.fn(async () => NO_OCR_SOURCES),
    // App-update T8.10: the "After the update" card at the top of the screen reads the update status (its part (1)),
    // the card's facts and their change event; calm: no update confirmed, no facts.
    updatesStatus: vi.fn(async () => updatesStatus()),
    afterUpdate: vi.fn(async () => null),
    onAfterUpdateChanged: vi.fn(() => () => {})
  }
}

/**
 * Everything `ModelsScreen` calls at mount, idle: an empty catalog, no job to adopt, engine in place,
 * nothing running. So `assertNoUnexpectedApiCalls()` has teeth in a suite that uses this.
 */
export function stubModelsApi(over: Partial<PreloadApi> = {}): void {
  stubApi({
    ...modelsScreenStubs(),
    getSettings: vi.fn(async () => ({ ...DEFAULT_SETTINGS })),
    getPolicy: vi.fn(async () => downloadsAllowedPolicy()),
    getAppStatus: vi.fn(async () => appStatus({ machineRamGb: 32 })),
    getRuntimeStatus: vi.fn(async () => STOPPED_RUNTIME),
    onEngineProblemsChanged: vi.fn(() => () => {}),
    ...over
  })
}
