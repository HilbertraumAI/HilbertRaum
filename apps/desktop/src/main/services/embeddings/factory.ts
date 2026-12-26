import type { Embedder } from './index'
import { createMockEmbedder } from './mock'
import { createE5Embedder } from './e5'
import { llamaServerAtEachStart, resolveLlamaServerPath, type ProgramPath } from '../runtime/sidecar'
import { resolveSidecarSelection } from '../select-sidecar-backed'
import type { BoundModelStartCheck } from '../models'

// Availability-aware embedder selector (graceful-fallback rule), mirroring
// the runtime factory. The real `E5Embedder` (a loopback `llama-server --embedding`
// sidecar) is chosen only when BOTH the platform binary AND the E5 GGUF weights are
// present; otherwise we fall back to `MockEmbedder` so the app launches + tests pass
// with zero model files. The id/dimensions match the manifest, so existing vectors +
// `VectorIndex` are drop-in either way.

/** The embeddings model resolved from its manifest (id + GGUF weight path). */
export interface EmbeddingModelInfo {
  id: string
  /** Absolute path to the E5 GGUF weight file. */
  modelPath: string
  dimensions?: number
  contextTokens?: number
}

export interface EmbedderSelectionDeps {
  /** Drive root used to resolve `runtime/llama.cpp/<os>/llama-server`. */
  rootPath: string
  /** The embeddings model from the manifest, or null when none is configured. */
  model: EmbeddingModelInfo | null
  /** Dev build — gates the dev-only `HILBERTRAUM_LLAMA_BIN` override (M-5). Default false. */
  isDev?: boolean
  onSelect?: (kind: 'e5' | 'mock', reason: string) => void
  /** #913: the E5's start check (`E5EmbedderOptions.checkModel`). Absent ⇒ no check. */
  checkModel?: BoundModelStartCheck
}

/**
 * Build the active `Embedder`: a real `E5Embedder` when the sidecar binary + the E5
 * weights are present, else the `MockEmbedder`. Construction is cheap (the E5 sidecar
 * is lazy-started on first `embed()`), so this returns synchronously.
 */
export function createSelectedEmbedder(deps: EmbedderSelectionDeps): Embedder {
  const makeE5 = (model: EmbeddingModelInfo, binPath: ProgramPath): Embedder =>
    createE5Embedder({
      id: model.id,
      binPath,
      modelPath: model.modelPath,
      dimensions: model.dimensions,
      contextTokens: model.contextTokens,
      checkModel: deps.checkModel
    })

  // Shared model→binary→weights ladder (L16). The embedder is the one selector that
  // degrades to a MockEmbedder instead of null, so the app launches with zero model files.
  const sel = resolveSidecarSelection<EmbeddingModelInfo, Embedder>({
    rootPath: deps.rootPath,
    model: deps.model,
    resolveBin: (root) => resolveLlamaServerPath(root, process.platform, process.env, { isDev: deps.isDev }),
    makeReal: makeE5,
    binaryName: 'llama-server',
    modelNoun: 'embedding model'
  })
  if (!sel.available) {
    deps.onSelect?.('mock', sel.reason)
    return createMockEmbedder()
  }
  deps.onSelect?.('e5', sel.reason)
  // T8.8 E1 (F-31): the program is read through the lookup at each start, never kept from this selection; the model
  // chosen here stays this instance's for the session.
  return makeE5(sel.model, llamaServerAtEachStart(deps.rootPath, { isDev: deps.isDev }))
}
