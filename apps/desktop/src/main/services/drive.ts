import { dirname, join } from 'node:path'
import { existsSync, readdirSync, statSync } from 'node:fs'
import type { ModelManifest } from '../../shared/manifest'
import { isRealSha256 } from '../../shared/manifest'
import { isSupportedRuntimeFormat, manifestFiles, sha256File, verifyChecksum } from './models'

// Drive preparation logic (spec §6 / §12).
//
// This module is the CANONICAL, unit-tested reference for parts of what `prepare-drive` and
// `verify-models` do: which directories a prepared drive contains, the exact shape of
// the `config/{drive,policy,checksums}.json` files, and how a weight file is verified
// against its manifest. The `scripts/prepare-drive.{ps1,sh}` + `scripts/verify-models.
// {ps1,sh}` do the whole job natively so a drive can be laid out on a fresh machine with
// no Node/npm (decision: drive-prep must not require a build). `script-drift` holds them to
// the layout and config shapes here; `tests/integration/drive.test.ts` exercises this file.
//
// LAY OUT WHAT THE CODE READS, not a parallel scheme: the directory names match
// `services/workspace.ts` (`resolvePaths`), the manifests live in a top-level
// `model-manifests/`, and the sidecar OS sub-dirs are `win`/`mac`/`linux` (the keys
// `services/runtime/sidecar.ts` `llamaOsDir` actually resolves — NOT windows/macos/linux).

/** Sidecar OS sub-directory keys under `runtime/llama.cpp/` — must match `llamaOsDir`. */
const DRIVE_OS_DIRS = ['win', 'mac', 'linux'] as const

/** Drive layout format version stamped into `drive.json`. */
export const DRIVE_FORMAT_VERSION = 1

/**
 * The directory tree a prepared drive contains (relative to the drive root), in the
 * order they are created. `mkdir -p` makes intermediate dirs implicit, but listing the
 * leaves gives `script-drift` one list to hold both prepare-drive scripts to. These are
 * exactly the dirs the app reads (`workspace`, `models`, `model-manifests`, `runtime/llama.cpp/<os>`, `logs`,
 * `config`) plus `docs/` for the bundled user guide (spec §6).
 */
export const DRIVE_LAYOUT_DIRS: readonly string[] = [
  'workspace',
  // Skill packages (skills plan §0/§7 — plaintext plain folders, OUTSIDE the encrypted
  // workspace). `app-skills/` is read-only product content (provisioned at drive-build, like
  // model-manifests); the committed repo `app-skills/` tree (e.g. bank-statement/) is COPIED
  // onto the drive by prepare-drive in S9, the same wholesale copy step as model-manifests/.
  // `user-skills/` is the read-write area the Skills view writes to and power users may drop a
  // folder into — it ships EMPTY on a sold drive (commercial-drive asserts both, §14). Both are
  // registered here in S3 (audit A4) so the registry never reads a directory the layout
  // machinery forgot to create.
  'app-skills',
  'user-skills',
  'models/chat',
  'models/embeddings',
  'models/reranker',
  'models/transcriber',
  // Vision (image-understanding) weights: the language GGUF + its mmproj projector
  // (image-understanding plan §8.4). Git-ignored like all weights; opt-in download.
  'models/vision',
  // Translation weights: the TranslateGemma GGUF served by its own sidecar (TranslateGemma
  // plan §2 D1). Git-ignored like all weights; opt-in download behind the license-ack gate.
  'models/translation',
  'model-manifests',
  // Committed vision manifests are discovered recursively under model-manifests/; the
  // sub-dir keeps the role's YAML tidy (the manifest walk is recursive, no code change).
  'model-manifests/vision',
  // Translation manifests (TranslateGemma role, TG-1) — same recursive discovery, tidy sub-dir.
  'model-manifests/translation',
  ...DRIVE_OS_DIRS.map((os) => `runtime/llama.cpp/${os}`),
  // Second sidecar family: the whisper.cpp transcriber CLI. Upstream ships
  // a prebuilt Windows build only; the mac/linux dirs exist for the documented
  // source-build provisioning step (drive-layout.md).
  ...DRIVE_OS_DIRS.map((os) => `runtime/whisper.cpp/${os}`),
  // Third sidecar family, OPTIONAL (#339 P8-3): the kiwix-tools knowledge-pack tools.
  // Never fetched by `prepare-drive --with-assets` — a DIY user runs
  // `fetch-runtime --family kiwix_tools` explicitly once they want ZIM knowledge packs.
  ...DRIVE_OS_DIRS.map((os) => `runtime/kiwix-tools/${os}`),
  // OCR language files: `<lang>.traineddata.gz`, vendored at drive-build time
  // (runtime-sources.yaml `ocr:` block) or fetched by the user-confirmed in-app OCR
  // installer (#410, services/ocr-install.ts). The recognizer itself never fetches.
  'ocr',
  // Knowledge packs (ZIM wave): external ZIM archives (offline Wikipedia etc.) the chat
  // can retrieve from. PLAIN files outside the encrypted workspace (public, read-only,
  // multi-GB — the skills-folder class, not user content). Ships EMPTY; the user drops
  // archives in (auto-discovered) or registers files elsewhere via the picker.
  'zim',
  'logs',
  'config',
  'docs'
]

/**
 * Resolve the app-shipped skills directory (skills plan §7.3; app-update F-28, docs/app-updates.md §6.2 "App skills"):
 * the app reads its OWN skills, as it reads its own model manifests. A packaged build takes exactly
 * `<resources>/app-skills` (the `extraResources` copy) and null when that is missing; it never reads the drive's
 * `<root>/app-skills/`, which stays as the Kit shipped it (the sell gate and a build older than release 1 read it). A
 * dev build takes the checkout's `app-skills/` by walking up from `appPath`, and null when there is none. Null means no
 * app skills (discovery reads none). App skills are read-only and never created here.
 */
export function resolveAppSkillsDir(opts: { isPackaged: boolean; resourcesPath: string; appPath: string }): string | null {
  const isFolder = (path: string): boolean => existsSync(path) && statSync(path).isDirectory()
  if (opts.isPackaged) {
    const bundled = join(opts.resourcesPath, 'app-skills')
    return isFolder(bundled) ? bundled : null
  }
  let dir = opts.appPath
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, 'app-skills')
    if (isFolder(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

/**
 * Resolve the knowledge-pack archive directory (ZIM wave) — always `<root>/zim/`.
 * Pure resolution like `resolveUserSkillsDir`; discovery tolerates an absent dir.
 */
export function resolveZimDir(rootPath: string): string {
  return join(rootPath, 'zim')
}

/**
 * Resolve the user-installed skills directory (skills plan §0/§7) — always `<root>/user-skills/`.
 * It is a single read-write location (no dev/repo fallback: user skills are user-created, never
 * committed). Pure resolution; the registry creates it on demand at reconcile time.
 */
export function resolveUserSkillsDir(rootPath: string): string {
  return join(rootPath, 'user-skills')
}

/**
 * List the skill folder names under a skills directory (a sub-directory that contains a
 * `SKILL.md`). Used to assert a sold drive ships at least one trusted product skill
 * (`assertCommercialDrive`). Returns `[]` for an absent/unreadable directory — discovery
 * tolerates an empty skills area. Sorted for stable, testable output.
 */
export function listSkillFolders(dir: string): string[] {
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .filter((name) => existsSync(join(dir, name, 'SKILL.md')))
      .sort()
  } catch {
    return []
  }
}

// ---- config/drive.json (the prepared-drive marker, spec §6) -----------------------

export interface DriveJson {
  product: string
  drive_format_version: number
  created_at: string
  edition: string
  offline_by_default: boolean
  models_dir: string
  workspace_dir: string
  allow_network_by_default: boolean
}

export interface DriveJsonOptions {
  createdAt?: string
}

/** Build `config/drive.json` — the marker `resolvePaths` keys off (spec §6 example). */
export function buildDriveJson(opts: DriveJsonOptions = {}): DriveJson {
  return {
    product: 'HilbertRaum',
    drive_format_version: DRIVE_FORMAT_VERSION,
    created_at: opts.createdAt ?? new Date().toISOString(),
    edition: 'lite',
    offline_by_default: true,
    models_dir: 'models',
    workspace_dir: 'workspace',
    allow_network_by_default: false
  }
}

// ---- config/policy.json (deny-by-default offline posture, spec §6) ----------------

export interface PolicyJson {
  network: {
    allow_model_downloads: boolean
    allow_update_checks: boolean
    allow_local_api: boolean
  }
  workspace: {
    encryption_required: boolean
    allow_plaintext_dev_mode: boolean
  }
  models: {
    allow_unverified_models: boolean
    require_manifest: boolean
    require_sha256_match: boolean
  }
  /**
   * Only on a Kit (`kit: true`): the reserved `updates.allow_online_check`, written `true` (F-8, U1 (b);
   * docs/app-updates.md §8.1). Release 1 does not act on it; DIY and dev drives carry no `updates` key at all.
   */
  updates?: { allow_online_check: boolean }
}

export interface PolicyJsonOptions {
  /**
   * `true` → a developer-friendly drive (plaintext workspace + unverified models
   * allowed). Default `false` → the commercial posture (spec §6 example): encryption
   * required, no plaintext, models must verify. Model downloads are PERMITTED either way
   * (the user still needs the `allowNetwork` setting on + a per-download confirmation);
   * update-checks + telemetry stay OFF — the app never phones home.
   */
  dev?: boolean
  /**
   * `true` → a Kit's policy: the posture above plus `"updates": { "allow_online_check": true }`, which only the Kit
   * builders write (`build-commercial-drive` passes `prepare-drive -Kit` / `--kit` at its step 1). Default `false`: no
   * `updates` key, so a DIY drive's policy.json is byte for byte what it was before the key existed.
   * `network.allow_update_checks` stays `false` either way (G-14 built the simpler way).
   */
  kit?: boolean
}

/**
 * Build `config/policy.json`. `allow_model_downloads` is the POLICY CEILING for the in-app
 * model downloader; it is `true` by default so a prepared drive can pull additional models
 * on demand. This does not weaken the offline guarantee: `services/policy.ts` resolves
 * effective network as policy ∧ the user's `allowNetwork` setting, every download needs an
 * explicit confirmation, and update-checks + telemetry remain denied (the app never phones
 * home). Workspace + model strictness depends on `dev`. The snake_case shape is exactly what
 * `parsePolicy`/`mergePolicyObject` accept.
 */
export function buildPolicyJson(opts: PolicyJsonOptions = {}): PolicyJson {
  const dev = opts.dev ?? false
  const policy: PolicyJson = {
    // Telemetry has no knob — the app has no telemetry at all, so policy.json does not
    // carry an `allow_telemetry` field (it would only ever be false). `buildPolicyStatus`
    // hardcodes `telemetryAllowed: false`.
    network: {
      allow_model_downloads: true,
      allow_update_checks: false,
      // Local API: commercial drives ship it policy-DISABLED explicitly (owner decision
      // O4, 2026-08-18) — the drive's policy author flips it on deliberately; dev drives
      // leave the ceiling open (the in-app setting is still default-off behind consent).
      allow_local_api: dev
    },
    workspace: {
      encryption_required: !dev,
      allow_plaintext_dev_mode: dev
    },
    models: {
      allow_unverified_models: dev,
      require_manifest: true,
      require_sha256_match: !dev
    }
  }
  // Only the Kit posture carries an `updates` key; without `kit` the key is absent, not `undefined`.
  if (opts.kit === true) policy.updates = { allow_online_check: true }
  return policy
}

// ---- config/checksums.json (per-weight expected hashes, from verify-models) -------

export type ModelVerifyStatus =
  | 'verified' // present + real expected hash + matches
  | 'unverified_placeholder' // present but the manifest carries REPLACE_WITH_REAL_HASH
  | 'mismatch' // present + real expected hash + does NOT match
  | 'missing' // weight file absent
  | 'unsupported' // runtime/format the app cannot load

export interface ModelVerifyResult {
  id: string
  localPath: string
  status: ModelVerifyStatus
  /** The manifest's expected SHA-256 (may be the placeholder). */
  expected: string
  /** The computed SHA-256 of the present file, or null when absent. */
  actual: string | null
  sizeBytes: number | null
}

/**
 * Verify each manifest's weight against its `sha256`, mirroring `services/models.ts`
 * `verifyChecksum`/`isRealSha256` so the script + the app agree. Honest reporting (no
 * developer-mode gate): a placeholder hash is `unverified_placeholder` (NOT a pass and
 * NOT a hard fail); a real-hash mismatch is `mismatch` (a fail).
 */
export async function verifyDriveModels(
  rootPath: string,
  manifests: ModelManifest[]
): Promise<ModelVerifyResult[]> {
  const out: ModelVerifyResult[] = []
  for (const manifest of manifests) {
    if (!isSupportedRuntimeFormat(manifest.runtime, manifest.format)) {
      out.push({
        id: manifest.id,
        localPath: manifest.localPath,
        status: 'unsupported',
        expected: manifest.sha256,
        actual: null,
        sizeBytes: null
      })
      continue
    }
    // DIST-2: a vision model is GGUF + mmproj. Verify EVERY file the install side requires
    // (`manifestFiles`) and fold to ONE per-model row, reporting the FIRST file that is not
    // `verified` so a half-installed vision drive (good GGUF, missing/corrupt projector) can
    // never pass the sell gate. Single-file (non-vision) models keep the old behaviour exactly.
    const files = manifestFiles(rootPath, manifest)
    let chosen: ModelVerifyResult | null = null
    for (const f of files) {
      const check = await verifyChecksum(f.path, f.sha)
      let status: ModelVerifyStatus
      if (!check.exists) status = 'missing'
      else if (!isRealSha256(f.sha)) status = 'unverified_placeholder'
      else status = check.matched ? 'verified' : 'mismatch'
      const result: ModelVerifyResult = {
        id: manifest.id,
        localPath: f.localPath,
        status,
        expected: f.sha,
        actual: check.actual,
        sizeBytes: check.exists ? safeSize(f.path) : null
      }
      // Default to the first file (the GGUF); the FIRST non-`verified` file then wins so the
      // report stably surfaces the least-healthy file (GGUF before mmproj).
      if (chosen === null || (chosen.status === 'verified' && status !== 'verified')) {
        chosen = result
      }
    }
    out.push(chosen as ModelVerifyResult)
  }
  return out
}

function safeSize(path: string): number | null {
  try {
    return statSync(path).size
  } catch {
    return null
  }
}

export interface ChecksumsJson {
  drive_format_version: number
  generated_at: string
  algorithm: 'sha256'
  entries: Array<{
    id: string
    local_path: string
    sha256: string | null
    size_bytes: number | null
    present: boolean
  }>
}

/**
 * Build `config/checksums.json` from the weights actually present on the drive (the
 * verify-models "generate" mode). Captures the real SHA-256 of each present weight so a
 * drive builder can record hashes once. Absent weights are recorded as `present:false`
 * with a null hash. This file is informational — the app still verifies against the
 * manifest `sha256`; checksums.json is a manifest of what was captured.
 */
export async function buildChecksumsJson(
  rootPath: string,
  manifests: ModelManifest[],
  generatedAt: string = new Date().toISOString()
): Promise<ChecksumsJson> {
  const entries: ChecksumsJson['entries'] = []
  for (const manifest of manifests) {
    // DIST-2: capture EVERY file (GGUF + a vision model's mmproj), one entry per file, so the
    // generated manifest records the projector's hash too — not just the language weight.
    for (const f of manifestFiles(rootPath, manifest)) {
      const present = existsSync(f.path)
      entries.push({
        id: manifest.id,
        local_path: f.localPath,
        sha256: present ? await sha256File(f.path) : null,
        size_bytes: present ? safeSize(f.path) : null,
        present
      })
    }
  }
  return {
    drive_format_version: DRIVE_FORMAT_VERSION,
    generated_at: generatedAt,
    algorithm: 'sha256',
    entries
  }
}
