import { describe, it, expect, vi, beforeEach } from 'vitest'
import { join } from 'node:path'
import { tempRoot } from '../helpers/db-fixtures'
import { discovered, manifestsDirWith, rawManifest, validManifest } from '../helpers/manifest-fixtures'
import { bundleOnly, NO_MANIFEST_SOURCES } from '../helpers/manifest-sources'
import type { ManifestSources } from '../../src/main/services/models'

// M-A3 (audit-2026-06-13): the one resolver that replaced the three copy-paste bodies. Real discovery over a real temp
// dir and the real path functions: the spy below only counts walks, so a `manifestFiles` regression reaches these rows.
// App-update F-28 (T8.1): the resolver's walk is `discoverModelManifests` (the bundle and the overlay); the one-folder
// walk it calls is module-internal, which a module mock cannot see, so the spy wraps the reader the resolver calls.
// _Was:_ the spy wrapped `discoverManifests(dir)`.
const { discoverCalls } = vi.hoisted(() => ({ discoverCalls: vi.fn() }))
vi.mock('../../src/main/services/models', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../src/main/services/models')>()
  return {
    ...orig,
    discoverModelManifests: (sources: ManifestSources) => {
      discoverCalls(sources)
      return orig.discoverModelManifests(sources)
    }
  }
})

import { resolveModelByRole } from '../../src/main/services/resolve-model'
import { setManifestAppVersion } from '../../src/main/services/models'

const ROOT = 'C:/drive'
const onDrive = (rel: string): string => join(ROOT, rel)
const roleManifest = (id: string, role: string, contextTokens = 4096): Record<string, unknown> =>
  rawManifest({ id, role, recommended_context_tokens: contextTokens, local_path: `models/${role}/${id}.gguf` })

const catalog = (): string =>
  manifestsDirWith(
    roleManifest('qwen3-chat', 'chat'),
    roleManifest('e5-embed', 'embeddings', 512),
    roleManifest('bge-rerank', 'reranker', 8192),
    roleManifest('whisper-base', 'transcriber', 0)
  )

describe('resolveModelByRole (M-A3)', () => {
  beforeEach(() => {
    discoverCalls.mockClear()
  })

  it('returns null when there is no manifests dir', () => {
    expect(resolveModelByRole(NO_MANIFEST_SOURCES, ROOT, 'embeddings')).toBeNull()
    expect(discoverCalls).not.toHaveBeenCalled()
  })

  it('resolves the model for the role with id + weight path + contextTokens', () => {
    const dir = catalog()
    expect(resolveModelByRole(bundleOnly(dir), ROOT, 'embeddings')).toEqual({
      id: 'e5-embed',
      modelPath: onDrive('models/embeddings/e5-embed.gguf'),
      requiredPaths: [onDrive('models/embeddings/e5-embed.gguf')],
      contextTokens: 512
    })
    expect(resolveModelByRole(bundleOnly(dir), ROOT, 'reranker')).toMatchObject({
      id: 'bge-rerank',
      contextTokens: 8192
    })
  })

  it('omits contextTokens when includeContextTokens:false (the transcriber)', () => {
    const m = resolveModelByRole(bundleOnly(catalog()), ROOT, 'transcriber', {
      includeContextTokens: false
    })
    expect(m).toEqual({
      id: 'whisper-base',
      modelPath: onDrive('models/transcriber/whisper-base.gguf'),
      requiredPaths: [onDrive('models/transcriber/whisper-base.gguf')]
    })
    expect(m).not.toHaveProperty('contextTokens')
  })

  // #310: the primary stays the `--model` argument; requiredPaths carries the whole weight.
  it('reports every required file of a multi-file weight (#310)', () => {
    const dir = manifestsDirWith(
      rawManifest({
        id: 'sharded-embed',
        role: 'embeddings',
        recommended_context_tokens: 512,
        local_path: 'models/embeddings/e-00001-of-00002.gguf',
        files: [{ local_path: 'models/embeddings/e-00002-of-00002.gguf', sha256: 'REPLACE_WITH_REAL_HASH' }]
      })
    )
    expect(resolveModelByRole(bundleOnly(dir), ROOT, 'embeddings')).toEqual({
      id: 'sharded-embed',
      modelPath: onDrive('models/embeddings/e-00001-of-00002.gguf'),
      requiredPaths: [onDrive('models/embeddings/e-00001-of-00002.gguf'), onDrive('models/embeddings/e-00002-of-00002.gguf')],
      contextTokens: 512
    })
  })

  it('returns null when no manifest matches the role', () => {
    expect(resolveModelByRole(bundleOnly(manifestsDirWith(roleManifest('qwen3-chat', 'chat'))), ROOT, 'reranker')).toBeNull()
  })

  // #848: which embeddings manifest is the embedder must not depend on the order a drive lists its files in (FAT/exFAT
  // and ext4 do not sort). The one flagged `default_for_role` wins in either order; without a flag, the first in walk
  // order (discovery sorts the walk, `manifest-discovery-order.test.ts`). Generic: every role resolved here.
  it('takes the manifest flagged default_for_role in either order, else the first in walk order (#848)', () => {
    const plain = validManifest({ id: 'a-embed', role: 'embeddings', local_path: 'models/embeddings/a.gguf' })
    const other = validManifest({ id: 'b-embed', role: 'embeddings', local_path: 'models/embeddings/b.gguf' })
    const flagged = validManifest({
      id: 'z-embed',
      role: 'embeddings',
      local_path: 'models/embeddings/z.gguf',
      default_for_role: true
    })
    const flaggedRerank = validManifest({ id: 'r', role: 'reranker', local_path: 'models/reranker/r.gguf', default_for_role: true })
    for (const list of [[plain, flagged, other], [flagged, other, plain], [other, plain, flagged]]) {
      const ids = list.map((m) => m.id).join(',')
      expect(resolveModelByRole(bundleOnly('C:/m'), ROOT, 'embeddings', { discovered: list.map((m) => discovered(m)) })?.id, ids).toBe('z-embed')
    }
    // A flag on another role decides nothing for this one.
    expect(
      resolveModelByRole(bundleOnly('C:/m'), ROOT, 'embeddings', { discovered: [flaggedRerank, plain, other].map((m) => discovered(m)) })?.id
    ).toBe('a-embed')
  })

  // #848 review (frozen constraint, model-policy `default_for_role`): the flag decides among the USABLE manifests. When
  // no usable manifest of the role is flagged (the flagged one is invalid, or a later release moved it to "needs a newer
  // HilbertRaum"), the first usable manifest of the role in walk order is the model, the rule of an unflagged set. So a
  // release must never make the flagged manifest unusable for an older build without flagging a replacement.
  it('falls back to the first usable manifest of the role when the flagged one is not usable (#848)', () => {
    setManifestAppVersion('1.0.0')
    try {
      const dir = manifestsDirWith(roleManifest('a-other', 'embeddings', 512), {
        ...roleManifest('z-default', 'embeddings', 512),
        default_for_role: true,
        min_app_version: '2.0.0'
      })
      expect(resolveModelByRole(bundleOnly(dir), ROOT, 'embeddings')?.id).toBe('a-other')
    } finally {
      setManifestAppVersion('')
    }
  })

  // #847 (a+): a manifest for a newer HilbertRaum is display-only. A known role whose `min_app_version` this app
  // does not meet must never become the role's model: this build would start a model it cannot run.
  it('never resolves a manifest for a newer HilbertRaum (#847)', () => {
    setManifestAppVersion('1.0.0')
    try {
      const dir = manifestsDirWith(
        { ...roleManifest('next-embed', 'embeddings', 512), min_app_version: '2.0.0' },
        roleManifest('holo', 'hologram')
      )
      expect(resolveModelByRole(bundleOnly(dir), ROOT, 'embeddings')).toBeNull()
    } finally {
      setManifestAppVersion('')
    }
  })

  // PF-4 (full-audit 2026-07-10): composeServices discovers once per composition pass and
  // threads the result in — the resolver must then NOT re-walk the manifests dir. A directory
  // that does not exist, so only `discovered` can answer.
  it('uses caller-provided discovered manifests without re-discovering (PF-4)', () => {
    const m = validManifest({ id: 'e5-embed', role: 'embeddings', recommended_context_tokens: 512, local_path: 'models/embeddings/e5-embed.gguf' })
    expect(resolveModelByRole(bundleOnly('C:/m'), ROOT, 'embeddings', { discovered: [discovered(m)] })).toEqual({
      id: 'e5-embed',
      modelPath: onDrive('models/embeddings/e5-embed.gguf'),
      requiredPaths: [onDrive('models/embeddings/e5-embed.gguf')],
      contextTokens: 512
    })
    expect(discoverCalls).not.toHaveBeenCalled()
  })

  it('never throws — a manifest-layer failure reads as "no model"', () => {
    // The walk throws ENOENT for real…
    expect(resolveModelByRole(bundleOnly(join(tempRoot('resolve'), 'missing')), ROOT, 'embeddings')).toBeNull()
    expect(discoverCalls).toHaveBeenCalledOnce()
    // …and so does the path guard, on a manifest that bypassed the validator.
    const escaping = { ...validManifest({ role: 'embeddings' }), localPath: '../../etc/passwd' }
    expect(resolveModelByRole(bundleOnly('C:/m'), ROOT, 'embeddings', { discovered: [discovered(escaping)] })).toBeNull()
  })
})
