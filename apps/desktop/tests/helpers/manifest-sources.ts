// The model-manifest sources a suite hands to a reader (app-update F-28, record docs/app-updates.md §6.2 "The one reader
// every consumer goes through"; T8.1). Before F-28 a suite handed one folder (`manifestsDir`); a reader now takes the
// app's bundle and the drive's overlay. A suite that means "this folder is what the app lists" hands it as the bundle with
// no overlay, which reads it exactly as the one folder was read (F-23's walk, nothing shadowed). Pure: no fs, no electron.
import type { ManifestSources } from '../../src/main/services/models'

/** No bundle and no overlay: every reader answers as it did for a null `manifestsDir`. */
export const NO_MANIFEST_SOURCES: ManifestSources = Object.freeze({ bundled: null, overlay: null })

/** `dir` as the app's bundle with no overlay (null: no sources). */
export function bundleOnly(dir: string | null): ManifestSources {
  return { bundled: dir, overlay: null }
}
