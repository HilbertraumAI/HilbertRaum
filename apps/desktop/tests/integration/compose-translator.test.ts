import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { composeTranslator, shouldReplaceTranslator, translationGpuYield } from '../../src/main/services/compose-services'
import type { Reranker } from '../../src/main/services/reranker'
import type { Translator } from '../../src/main/services/translation'
import { llamaOsDir, llamaServerBinaryName } from '../../src/main/services/runtime/sidecar'
import { bundleOnly, NO_MANIFEST_SOURCES } from '../helpers/manifest-sources'

// Issue #40 — the post-download translator re-selection. `composeTranslator` is the ONE
// construction `composeServices` (startup) and `AppContext.onModelInstalled` (a completed in-app
// download) share, so this drives it over a REAL temp drive layout (manifest YAML + binary +
// weight files, no mocks): null while the weight is absent, a live selection the moment the GGUF
// lands — exactly the restart-free activation the issue asks for.

/** A minimal VALID translation manifest (JSON is YAML — discoverManifests parses it fine). */
const MANIFEST = {
  id: 'translategemma-test',
  display_name: 'TranslateGemma (test)',
  family: 'translategemma',
  role: 'translation',
  format: 'gguf',
  runtime: 'llama_cpp',
  license: 'gemma',
  size_on_disk_gb: 0.1,
  recommended_min_ram_gb: 1,
  recommended_ram_gb: 2,
  // Not the runtime's 4096 default, so the manifest's own value is what reaches `contextWindow()`.
  recommended_context_tokens: 8192,
  local_path: 'models/translation/tg-test.gguf',
  sha256: 'REPLACE_WITH_REAL_HASH',
  recommended_profiles: [],
  license_review: {
    status: 'approved',
    reviewed_by: 'test',
    reviewed_at: '2026-07-09',
    notes: ''
  }
}

function tempDrive(): { root: string; manifestsDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'hilbertraum-compose-translator-'))
  const manifestsDir = join(root, 'model-manifests')
  mkdirSync(manifestsDir, { recursive: true })
  writeFileSync(join(manifestsDir, 'translategemma-test.yaml'), JSON.stringify(MANIFEST))
  return { root, manifestsDir }
}

function installBinary(root: string): void {
  const binDir = join(root, 'runtime', 'llama.cpp', llamaOsDir())
  mkdirSync(binDir, { recursive: true })
  writeFileSync(join(binDir, llamaServerBinaryName()), '')
}

function installWeight(root: string): void {
  const dir = join(root, 'models', 'translation')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'tg-test.gguf'), 'gguf-bytes')
}

describe('composeTranslator (issue #40 — post-download re-selection)', () => {
  it('returns null while the weight is absent, then a live Translator once the GGUF lands', () => {
    const { root, manifestsDir } = tempDrive()
    installBinary(root)

    // The startup composition on a drive WITHOUT the translation weight — issue #40's step 1.
    expect(composeTranslator({ rootPath: root, manifestSources: bundleOnly(manifestsDir), checkModel: async () => 'ok' })).toBeNull()

    // The download completes (weight renamed into place) → onModelInstalled re-runs THIS —
    // and the selection flips without a restart.
    installWeight(root)
    const translator = composeTranslator({ rootPath: root, manifestSources: bundleOnly(manifestsDir), checkModel: async () => 'ok' })
    expect(translator).not.toBeNull()
    expect(translator?.modelId).toBe('translategemma-test')
    expect(translator?.contextWindow()).toBe(8192) // the manifest's recommended_context_tokens
  })

  it('stays null when only the weight (no llama-server binary) is present', () => {
    const { root, manifestsDir } = tempDrive()
    installWeight(root)
    expect(composeTranslator({ rootPath: root, manifestSources: bundleOnly(manifestsDir), checkModel: async () => 'ok' })).toBeNull()
  })

  it('returns null with no manifests dir (every role falls back)', () => {
    const { root } = tempDrive()
    installBinary(root)
    installWeight(root)
    expect(composeTranslator({ rootPath: root, manifestSources: NO_MANIFEST_SOURCES, checkModel: async () => 'ok' })).toBeNull()
  })
})

/** A minimal live Translator fake — the interface `AppContext.translator` carries. */
function fakeTranslator(overrides: Partial<Translator> = {}): Translator {
  return {
    modelId: 'live-instance',
    contextWindow: () => 4096,
    translate: async () => 'ok',
    stop: async () => undefined,
    ...overrides
  }
}

// full-audit 2026-07-10 BE-7: the onModelInstalled refresh (main/index.ts) replaces the slot
// per THIS rule — a startFailed-latched instance (corrupt GGUF) no longer blocks the
// delete-and-re-download repair until an app restart.
describe('shouldReplaceTranslator (BE-7 — latched instances repairable without restart)', () => {
  it.each<[string, boolean, Translator | null | undefined]>([
    ['a null slot (the original #40 case)', true, null],
    ['an undefined slot', true, undefined],
    ['a live instance', false, fakeTranslator({ isStartFailed: () => false })],
    ['a live instance with no latch reporter (assumed live)', false, fakeTranslator()],
    ['a startFailed-latched instance (the delete-and-re-download repair)', true, fakeTranslator({ isStartFailed: () => true })]
  ])('%s → replace: %s', (_label, replace, slot) => {
    expect(shouldReplaceTranslator(slot)).toBe(replace)
  })
})

// #473: the translator's beforeGpuStart hook. Only a reranker resident ON THE CARD yields it —
// suspending one on the processor (or not resident) frees no graphics memory and costs its next
// ask a cold start.
describe('translationGpuYield (#473)', () => {
  it('suspends a reranker only when it is resident on the graphics card', async () => {
    for (const [loaded, posture, expected] of [
      [true, 'gpu', 1],
      [true, 'cpu', 0],
      [false, 'gpu', 0]
    ] as const) {
      let suspends = 0
      const reranker = {
        isLoaded: () => loaded,
        devicePosture: () => posture,
        suspend: async () => void (suspends += 1)
      } as unknown as Reranker
      await translationGpuYield(reranker)?.()
      expect(suspends).toBe(expected)
    }
    expect(translationGpuYield(null)).toBeUndefined() // no reranker on this drive: no hook
  })

  it('a suspend that fails never fails the translation start', async () => {
    const reranker = {
      isLoaded: () => true,
      devicePosture: () => 'gpu',
      suspend: async () => {
        throw new Error('teardown failed')
      }
    } as unknown as Reranker
    await expect(translationGpuYield(reranker)?.()).resolves.toBeUndefined()
  })
})
