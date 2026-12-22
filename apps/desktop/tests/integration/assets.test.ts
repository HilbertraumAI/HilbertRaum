import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, win32 } from 'node:path'
import { parse as parseYaml } from 'yaml'
import {
  archiveNameFromUrl,
  engineFolderComplete,
  engineSwapDirs,
  markerBinaryKey,
  planInFolder,
  planModelDownloads,
  planOcrDownloads,
  selectRuntimeBuild,
  selectRuntimeBuilds,
  planRuntimeDownload,
  requiredInstallFiles,
  sidecarFamilySpec,
  verifyDownloadedFile,
  downloadToFile,
  formatAssetPlan,
  runtimeBinaryName,
  readRuntimeMarker,
  readRuntimeMarkerState,
  writeRuntimeMarker,
  runtimeInstallCurrent,
  runtimeInstallRelation,
  compareRuntimeVersions,
  runtimeMarkerPath,
  isPrivateOrLoopbackHost,
  effectiveDownloadCap,
  modelWeightMaxBytes,
  ENGINE_DOWNLOAD_MAX_BYTES,
  parseContentRangeStart,
  ResumeOffsetMismatchError,
  type FetchFn
} from '../../src/main/services/assets'
import { validateManifest, isRealSha256, type ModelManifest } from '../../src/shared/manifest'
import { validateRuntimeSources, type RuntimeSources } from '../../src/shared/runtime-sources'
import { initBinaryVerification, verifyBinaryBeforeSpawn } from '../../src/main/services/binary-verifier'
import { committedRuntimeSources } from '../helpers/catalog'
import { MARKER_GOLDENS, markerBytes } from '../helpers/fetch-runtime-markers'
import { sha256, validManifest } from '../helpers/manifest-fixtures'
import { repoText } from '../helpers/repo-files'

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

const manifest = (overrides: Record<string, unknown> = {}): ModelManifest =>
  validManifest({
    size_on_disk_gb: 2.5,
    download: {
      url: 'https://example.test/qwen3-4b.gguf',
      sha256: 'REPLACE_WITH_REAL_HASH',
      size_bytes: 2497280256,
      license_url: 'https://example.test/license'
    },
    ...overrides
  })

function writeWeight(root: string, m: ModelManifest, content: string): void {
  const dest = join(root, ...m.localPath.split('/'))
  mkdirSync(join(dest, '..'), { recursive: true })
  writeFileSync(dest, content)
}

/** A `role: vision` manifest (GGUF + mmproj projector, each with its own download — DIST-1). */
function visionManifest(overrides: Record<string, unknown> = {}): ModelManifest {
  const raw: Record<string, unknown> = {
    id: 'test-vlm',
    display_name: 'Test VLM',
    family: 'qwen2.5-vl',
    role: 'vision',
    format: 'gguf',
    runtime: 'llama_cpp',
    license: 'apache-2.0',
    size_on_disk_gb: 3.3,
    recommended_min_ram_gb: 8,
    recommended_ram_gb: 16,
    recommended_context_tokens: 4096,
    local_path: 'models/vision/vlm.gguf',
    sha256: 'REPLACE_WITH_REAL_HASH',
    license_review: { status: 'approved', reviewed_by: 'me', reviewed_at: '2026-01-01', notes: '' },
    download: {
      url: 'https://example.test/vlm.gguf',
      sha256: 'REPLACE_WITH_REAL_HASH',
      size_bytes: 1_930_000_000,
      license_url: 'https://example.test/license'
    },
    mmproj: {
      local_path: 'models/vision/vlm-mmproj.gguf',
      sha256: 'REPLACE_WITH_REAL_HASH',
      download: {
        url: 'https://example.test/vlm-mmproj.gguf',
        sha256: 'REPLACE_WITH_REAL_HASH',
        size_bytes: 1_340_000_000
      }
    },
    ...overrides
  }
  const res = validateManifest(raw)
  if (!res.manifest) throw new Error('vision fixture invalid: ' + res.errors.join(', '))
  return res.manifest
}

const runtimeSources = (): RuntimeSources => {
  const res = validateRuntimeSources({
    llama_cpp: {
      version: 'b9196',
      builds: [
        {
          os: 'win',
          arch: 'x64',
          backend: 'cpu-avx2',
          url: 'https://example.test/win-avx2.zip',
          sha256: 'REPLACE_WITH_REAL_HASH',
          extract_to: 'runtime/llama.cpp/win'
        },
        {
          os: 'win',
          arch: 'x64',
          backend: 'cuda',
          url: 'https://example.test/win-cuda.zip',
          sha256: 'REPLACE_WITH_REAL_HASH',
          extract_to: 'runtime/llama.cpp/win'
        },
        {
          os: 'mac',
          arch: 'arm64',
          backend: 'metal',
          url: 'https://example.test/mac-arm64.zip',
          sha256: 'REPLACE_WITH_REAL_HASH',
          extract_to: 'runtime/llama.cpp/mac'
        }
      ]
    }
  })
  if (!res.sources) throw new Error('runtime-sources fixture invalid: ' + res.errors.join(', '))
  return res.sources
}

describe('planModelDownloads', () => {
  it('excludes manifests with no download block', async () => {
    const root = tempDir('hilbertraum-assets-')
    const noDownload = manifest({ id: 'nodl', download: undefined, local_path: 'models/chat/nodl.gguf' })
    const tasks = await planModelDownloads(root, [noDownload])
    expect(tasks).toHaveLength(0)
  })

  it('plans a download for a missing weight (license accepted)', async () => {
    const root = tempDir('hilbertraum-assets-')
    const tasks = await planModelDownloads(root, [manifest()], { acceptLicense: true })
    expect(tasks).toHaveLength(1)
    expect(tasks[0].status).toBe('download')
    expect(tasks[0].url).toBe('https://example.test/qwen3-4b.gguf')
    expect(tasks[0].placeholderHash).toBe(true)
    expect(tasks[0].dest.endsWith(join('models', 'chat', 'qwen3-4b-instruct-q4.gguf'))).toBe(true)
  })

  it('blocks a download whose license is not approved without --accept-license', async () => {
    const root = tempDir('hilbertraum-assets-')
    const tasks = await planModelDownloads(root, [manifest()])
    expect(tasks[0].status).toBe('license-blocked')
    expect(tasks[0].licenseApproved).toBe(false)
  })

  it('plans a download for an approved license with no override', async () => {
    const root = tempDir('hilbertraum-assets-')
    const approved = manifest({
      license_review: { status: 'approved', reviewed_by: 'me', reviewed_at: '2026-01-01', notes: '' }
    })
    const tasks = await planModelDownloads(root, [approved])
    expect(tasks[0].status).toBe('download')
    expect(tasks[0].licenseApproved).toBe(true)
  })

  // Issue #196: unsloth deleted the exact Qwen3.8 files three manifests pinned. The planner is
  // the ONE place that decides "this file has to come off the network", so the withdrawal is
  // decided here and every caller (in-app downloader, dry-run report) inherits it.
  describe('a withdrawn upstream source (issue #196)', () => {
    const withdrawn = (extra: Record<string, unknown> = {}): ModelManifest =>
      manifest({
        license_review: { status: 'approved', reviewed_by: 'me', reviewed_at: '2026-01-01', notes: '' },
        download: {
          url: 'https://example.test/qwen3-4b.gguf',
          sha256: 'REPLACE_WITH_REAL_HASH',
          size_bytes: 2497280256,
          license_url: 'https://example.test/license',
          withdrawn: '2026-08-20: upstream deleted the file'
        },
        ...extra
      })

    it('plans source-withdrawn instead of download when the weight is absent', async () => {
      const root = tempDir('hilbertraum-assets-')
      const tasks = await planModelDownloads(root, [withdrawn()], { acceptLicense: true })
      expect(tasks).toHaveLength(1)
      expect(tasks[0].status).toBe('source-withdrawn')
      expect(tasks[0].withdrawn).toContain('2026-08-20')
    })

    it('outranks the license gate — no acknowledgement can conjure a deleted file back', async () => {
      const root = tempDir('hilbertraum-assets-')
      const pending = withdrawn({
        license_review: { status: 'pending', reviewed_by: null, reviewed_at: null, notes: '' }
      })
      const tasks = await planModelDownloads(root, [pending])
      expect(tasks[0].status).toBe('source-withdrawn')
    })

    it('never disturbs a drive that already carries the weight', async () => {
      const root = tempDir('hilbertraum-assets-')
      const content = 'real-weights'
      const hash = sha256(content)
      const m = manifest({
        sha256: hash,
        download: { url: 'https://x/y.gguf', sha256: hash, size_bytes: 1, license_url: null, withdrawn: 'gone' }
      })
      writeWeight(root, m, content)
      const tasks = await planModelDownloads(root, [m], { acceptLicense: true })
      expect(tasks[0].status).toBe('present-verified')
    })

    it('says so in the dry-run report instead of promising a fetch', async () => {
      const root = tempDir('hilbertraum-assets-')
      const tasks = await planModelDownloads(root, [withdrawn()], { acceptLicense: true })
      const report = formatAssetPlan(tasks, null)
      expect(report).toContain('source-withdrawn')
      expect(report).toContain('upstream source withdrawn')
    })
  })

  it('skips a present + verified weight (real hash matches)', async () => {
    const root = tempDir('hilbertraum-assets-')
    const content = 'real-weights'
    const hash = sha256(content)
    const m = manifest({ sha256: hash, download: { url: 'https://x/y.gguf', sha256: hash, size_bytes: 1, license_url: null } })
    writeWeight(root, m, content)
    const tasks = await planModelDownloads(root, [m], { acceptLicense: true })
    expect(tasks[0].status).toBe('present-verified')
  })

  it('skips a present weight with a placeholder hash as present-unverified', async () => {
    const root = tempDir('hilbertraum-assets-')
    const m = manifest()
    writeWeight(root, m, 'whatever')
    const tasks = await planModelDownloads(root, [m], { acceptLicense: true })
    expect(tasks[0].status).toBe('present-unverified')
  })

  it('re-plans a download when a present weight mismatches a real hash', async () => {
    const root = tempDir('hilbertraum-assets-')
    const m = manifest({ sha256: 'a'.repeat(64), download: { url: 'https://x/y.gguf', sha256: 'a'.repeat(64), size_bytes: 1, license_url: null } })
    writeWeight(root, m, 'wrong-content')
    const tasks = await planModelDownloads(root, [m], { acceptLicense: true })
    expect(tasks[0].status).toBe('download')
  })

  it('honours the --only filter', async () => {
    const root = tempDir('hilbertraum-assets-')
    const a = manifest({ id: 'a', local_path: 'models/chat/a.gguf' })
    const b = manifest({ id: 'b', local_path: 'models/chat/b.gguf' })
    const tasks = await planModelDownloads(root, [a, b], { acceptLicense: true, only: 'b' })
    expect(tasks.map((t) => t.id)).toEqual(['b'])
  })

  // DIST-1: a vision model is TWO DownloadJobs sharing one modelId (GGUF + mmproj projector).
  it('plans BOTH the GGUF and the mmproj projector for a vision model (two tasks, one modelId)', async () => {
    const root = tempDir('hilbertraum-assets-')
    const tasks = await planModelDownloads(root, [visionManifest()], { acceptLicense: true })
    expect(tasks).toHaveLength(2)
    expect(tasks.map((t) => t.id)).toEqual(['test-vlm', 'test-vlm'])
    expect(tasks.map((t) => t.relPath)).toEqual([
      'models/vision/vlm.gguf',
      'models/vision/vlm-mmproj.gguf'
    ])
    expect(tasks[1].url).toBe('https://example.test/vlm-mmproj.gguf')
    expect(tasks[1].dest).toBe(join(root, 'models', 'vision', 'vlm-mmproj.gguf'))
    // The projector inherits the model's (approved) license.
    expect(tasks[1].license).toBe('apache-2.0')
    expect(tasks[1].status).toBe('download')
  })

  it('plans the mmproj download even when the GGUF is already present + verified', async () => {
    const root = tempDir('hilbertraum-assets-')
    const content = 'vlm-gguf-bytes'
    const hash = sha256(content)
    const m = visionManifest({
      sha256: hash,
      download: { url: 'https://example.test/vlm.gguf', sha256: hash, size_bytes: 1, license_url: null }
    })
    writeWeight(root, m, content) // GGUF present + verified; mmproj still absent
    const tasks = await planModelDownloads(root, [m], { acceptLicense: true })
    expect(tasks).toHaveLength(2)
    expect(tasks[0].status).toBe('present-verified') // GGUF
    expect(tasks[1].status).toBe('download') // mmproj must still be fetched
    expect(tasks[1].relPath).toBe('models/vision/vlm-mmproj.gguf')
  })

  // #310: a shard set is N downloads of the SAME model. The validator's all-or-nothing rule
  // means a downloadable multi-file weight declares a source for every file, so the plan can
  // never install shard 1 alone and leave a model that cannot start.
  describe('multi-file weights (#310)', () => {
    const shardPath = (n: number): string => `models/chat/big-${String(n).padStart(5, '0')}-of-00003.gguf`
    const shardUrl = (n: number): string => `https://example.test/big-${n}.gguf`
    function shardedManifest(overrides: Record<string, unknown> = {}): ModelManifest {
      return manifest({
        id: 'sharded-chat',
        local_path: shardPath(1),
        license_review: { status: 'approved', reviewed_by: 'me', reviewed_at: '2026-01-01', notes: '' },
        download: {
          url: shardUrl(1),
          sha256: 'REPLACE_WITH_REAL_HASH',
          size_bytes: 100,
          license_url: 'https://example.test/license'
        },
        files: [2, 3].map((n) => ({
          local_path: shardPath(n),
          sha256: 'REPLACE_WITH_REAL_HASH',
          download: { url: shardUrl(n), sha256: 'REPLACE_WITH_REAL_HASH', size_bytes: n * 100 }
        })),
        ...overrides
      })
    }

    it('plans one task per declared file, in declaration order, with its own url/sha/size', async () => {
      const root = tempDir('hilbertraum-assets-')
      const tasks = await planModelDownloads(root, [shardedManifest()], { acceptLicense: true })
      expect(tasks).toHaveLength(3)
      expect(tasks.map((t) => t.id)).toEqual(['sharded-chat', 'sharded-chat', 'sharded-chat'])
      expect(tasks.map((t) => t.relPath)).toEqual([shardPath(1), shardPath(2), shardPath(3)])
      expect(tasks.map((t) => t.url)).toEqual([shardUrl(1), shardUrl(2), shardUrl(3)])
      expect(tasks.map((t) => t.sizeBytes)).toEqual([100, 200, 300])
      expect(tasks[2].dest).toBe(join(root, ...shardPath(3).split('/')))
      // The extra shards inherit the model's license gate, like the projector does.
      expect(tasks.every((t) => t.license === 'apache-2.0' && t.status === 'download')).toBe(true)
    })

    it('reports the per-file present/verified/mismatch state of every shard', async () => {
      const root = tempDir('hilbertraum-assets-')
      const hashes = [1, 2, 3].map((n) => sha256(`shard-${n}`))
      const m = shardedManifest({
        sha256: hashes[0],
        download: { url: shardUrl(1), sha256: hashes[0], size_bytes: 100, license_url: null },
        files: [2, 3].map((n) => ({
          local_path: shardPath(n),
          sha256: hashes[n - 1],
          download: { url: shardUrl(n), sha256: hashes[n - 1], size_bytes: n * 100 }
        }))
      })
      const write = (n: number, content: string): void => {
        const dest = join(root, ...shardPath(n).split('/'))
        mkdirSync(join(dest, '..'), { recursive: true })
        writeFileSync(dest, content)
      }
      write(1, 'shard-1') // verified
      write(3, 'stale bytes') // present but mismatched ⇒ re-fetch
      const tasks = await planModelDownloads(root, [m], { acceptLicense: true })
      expect(tasks.map((t) => t.status)).toEqual(['present-verified', 'download', 'download'])
    })

    it('skips the license gate for the whole set together', async () => {
      const root = tempDir('hilbertraum-assets-')
      const m = shardedManifest({
        license_review: { status: 'pending', reviewed_by: null, reviewed_at: null, notes: '' }
      })
      const tasks = await planModelDownloads(root, [m], {})
      expect(tasks.map((t) => t.status)).toEqual(['license-blocked', 'license-blocked', 'license-blocked'])
    })

    it('plans nothing extra for a manifest whose files: carry no download block', async () => {
      const root = tempDir('hilbertraum-assets-')
      const m = manifest({
        id: 'local-only-shards',
        local_path: shardPath(1),
        download: undefined,
        files: [2, 3].map((n) => ({ local_path: shardPath(n), sha256: 'REPLACE_WITH_REAL_HASH' }))
      })
      expect(await planModelDownloads(root, [m], { acceptLicense: true })).toEqual([])
    })
  })
})

describe('selectRuntimeBuild', () => {
  it('selects the default (first) CPU build for the host os/arch when no backend given', () => {
    const build = selectRuntimeBuild(runtimeSources(), { os: 'win', arch: 'x64' })
    expect(build?.backend).toBe('cpu-avx2')
  })

  it('honours a backend override', () => {
    const build = selectRuntimeBuild(runtimeSources(), { os: 'win', arch: 'x64', backend: 'cuda' })
    expect(build?.backend).toBe('cuda')
  })

  it('returns null when nothing matches the host', () => {
    expect(selectRuntimeBuild(runtimeSources(), { os: 'linux', arch: 'x64' })).toBeNull()
    expect(selectRuntimeBuild(runtimeSources(), { os: 'win', arch: 'arm64' })).toBeNull()
  })
})

// Phase 14: vulkan-first yaml ordering + the cpu safety net (architecture.md GPU record §6).
const vulkanFirstSources = (): RuntimeSources => {
  const res = validateRuntimeSources({
    llama_cpp: {
      version: 'b9585',
      builds: [
        {
          os: 'win',
          arch: 'x64',
          backend: 'vulkan',
          url: 'https://example.test/win-vulkan.zip',
          sha256: 'REPLACE_WITH_REAL_HASH',
          extract_to: 'runtime/llama.cpp/win'
        },
        {
          os: 'win',
          arch: 'x64',
          backend: 'cpu',
          url: 'https://example.test/win-cpu.zip',
          sha256: 'REPLACE_WITH_REAL_HASH',
          extract_to: 'runtime/llama.cpp/win/cpu'
        },
        {
          os: 'mac',
          arch: 'arm64',
          backend: 'metal',
          url: 'https://example.test/mac-arm64.tar.gz',
          sha256: 'REPLACE_WITH_REAL_HASH',
          extract_to: 'runtime/llama.cpp/mac'
        }
      ]
    }
  })
  if (!res.sources) throw new Error('fixture invalid: ' + res.errors.join(', '))
  return res.sources
}

describe('selectRuntimeBuild (vulkan-first default, Phase 14)', () => {
  it('defaults to the vulkan build when it is listed first', () => {
    const build = selectRuntimeBuild(vulkanFirstSources(), { os: 'win', arch: 'x64' })
    expect(build?.backend).toBe('vulkan')
    expect(build?.extractTo).toBe('runtime/llama.cpp/win')
  })

  it('backend=cpu selects the safety net extracting into <os>/cpu', () => {
    const build = selectRuntimeBuild(vulkanFirstSources(), { os: 'win', arch: 'x64', backend: 'cpu' })
    expect(build?.backend).toBe('cpu')
    expect(build?.extractTo).toBe('runtime/llama.cpp/win/cpu')
  })
})

describe('selectRuntimeBuilds (commercial pipeline, Phase 14)', () => {
  it('returns every build an OS ships, default first', () => {
    const builds = selectRuntimeBuilds(vulkanFirstSources(), { os: 'win' })
    expect(builds.map((b) => b.backend)).toEqual(['vulkan', 'cpu'])
  })

  it('returns only the metal build for mac (no cpu safety net there)', () => {
    const builds = selectRuntimeBuilds(vulkanFirstSources(), { os: 'mac' })
    expect(builds.map((b) => b.backend)).toEqual(['metal'])
  })

  it('filters by arch when given', () => {
    expect(selectRuntimeBuilds(vulkanFirstSources(), { os: 'win', arch: 'arm64' })).toEqual([])
  })
})

describe('runtime install marker (.hilbertraum-runtime.json, Phase 14)', () => {
  function planFor(root: string, backend?: string) {
    const build = selectRuntimeBuild(vulkanFirstSources(), { os: 'win', arch: 'x64', backend })!
    return planRuntimeDownload(root, build, 'b9585')
  }

  it('round-trips a marker through write + read', () => {
    const root = tempDir('hilbertraum-marker-')
    writeRuntimeMarker(root, { version: 'b9585', backend: 'vulkan', os: 'win', arch: 'x64' })
    expect(readRuntimeMarker(root)).toEqual({
      version: 'b9585',
      backend: 'vulkan',
      os: 'win',
      arch: 'x64'
    })
  })

  it('round-trips a marker WITH per-binary hashes (vuln-scan B)', () => {
    const root = tempDir('hilbertraum-marker-')
    writeRuntimeMarker(root, {
      version: 'b9585',
      backend: 'vulkan',
      os: 'win',
      arch: 'x64',
      binaries: { 'llama-server.exe': 'a'.repeat(64), 'cpu/llama-server.exe': 'b'.repeat(64) }
    })
    expect(readRuntimeMarker(root)?.binaries).toEqual({
      'llama-server.exe': 'a'.repeat(64),
      'cpu/llama-server.exe': 'b'.repeat(64)
    })
  })

  // #1028: one reading for every reader. A marker that is there but is not one this app can read is no marker to
  // the version relation, the install skip, the status and the swap's "complete" check, and the pre-spawn check
  // refuses it as damaged engine files (binary-verifier.test.ts). Before #1028 a bad `binaries` entry was dropped
  // and the marker read on without it, so the file it named went unchecked; a map that was no map read as none.
  const FIELDS = { version: 'b9585', backend: 'cpu', os: 'win', arch: 'x64' } as const
  const WHOLE = { ...FIELDS, binaries: { 'llama-server.exe': 'a'.repeat(64) } }
  const text = (marker: unknown): string => JSON.stringify(marker)

  it('readRuntimeMarker reads no file as no marker', () => {
    expect(readRuntimeMarker(tempDir('hilbertraum-marker-'))).toBeNull()
  })

  it.each<[string, string]>([
    ['not JSON', 'not-json'],
    ['cut short', text(WHOLE).slice(0, 40)],
    ['JSON null', 'null'],
    ['a JSON array', '[]'],
    ['incomplete (no backend, os or arch)', text({ version: 'b9585' })],
    ['a field that is not a string', text({ ...WHOLE, arch: 64 })],
    ['`binaries` that is an array', text({ ...FIELDS, binaries: ['not', 'a', 'map'] })],
    ['`binaries` that is null', text({ ...FIELDS, binaries: null })],
    ['a `binaries` entry that is a number', text({ ...FIELDS, binaries: { x: 5, y: 'b'.repeat(64) } })],
    ['a `binaries` entry that is an object', text({ ...FIELDS, binaries: { 'llama-server.exe': { sha256: 'a'.repeat(64) } } })],
    ['a `binaries` entry that is not a SHA-256', text({ ...FIELDS, binaries: { 'llama-server.exe': 'ok' } })],
    // No writer writes more than a few KB; a larger file is not read into memory at all.
    ['larger than 1 MiB', text(WHOLE) + ' '.repeat(1024 * 1024)]
  ])('readRuntimeMarker reads a marker that is %s as no marker, and never throws', (_name, body) => {
    const root = tempDir('hilbertraum-marker-')
    writeFileSync(runtimeMarkerPath(root), body)
    expect(readRuntimeMarker(root)).toBeNull()
  })

  it.each<[string, string, unknown]>([
    // No writer writes one, but an editor may, and both fetch-runtime twins read past it.
    ['a UTF-8 byte-order mark before it', String.fromCharCode(0xfeff) + text(WHOLE), WHOLE],
    // What a later writer adds at the top level (a signing record, G-28) is ignored, never a reason to refuse.
    ['an unknown top-level field', text({ ...WHOLE, signature: { alg: 'x' } }), WHOLE],
    ['a version of no known shape', text({ ...WHOLE, version: 'custom-1' }), { ...WHOLE, version: 'custom-1' }],
    ['an upper-case SHA-256', text({ ...FIELDS, binaries: { 'llama-server.exe': 'A'.repeat(64) } }), { ...FIELDS, binaries: { 'llama-server.exe': 'A'.repeat(64) } }],
    // A map that records nothing is a hash-less marker, as one with no map.
    ['an empty `binaries` map', text({ ...FIELDS, binaries: {} }), FIELDS]
  ])('readRuntimeMarker reads a whole marker with %s', (_name, body, expected) => {
    const root = tempDir('hilbertraum-marker-')
    writeFileSync(runtimeMarkerPath(root), body)
    expect(readRuntimeMarker(root)).toEqual(expected)
  })

  // App-update wave T2.10 (W-62, F-24): the golden markers, each with the verdict of every app-side reader, from the data
  // (`MARKER_GOLDENS`); the twins' verdicts on the same bytes are script-execution.test.ts's. A vector is the marker of
  // a real copy (its files and their bytes are in the set), so the pre-spawn check hashes what a drive would hold.
  describe('F-24 golden install markers: what release 1 reads (T2.10, W-62)', () => {
    const { copy, record, vectors, relations } = MARKER_GOLDENS
    /** A copy of the set's engine (plus a vector's own `files`) with `marker` as its install marker (none, or a folder at its name): the copy's folder. */
    const goldenCopy = (marker: Buffer | null | 'folder', files: Record<string, string> = {}): string => {
      const dir = tempDir('hilbertraum-golden-marker-')
      for (const [name, bytes] of Object.entries({ ...copy.files, ...files })) writeFileSync(join(dir, name), bytes)
      if (marker === 'folder') mkdirSync(runtimeMarkerPath(dir))
      else if (marker) writeFileSync(runtimeMarkerPath(dir), marker)
      return dir
    }
    const markerOf = (v: (typeof vectors)[number]): Buffer | null | 'folder' => (v.absent ? null : v.folder ? 'folder' : markerBytes(v))
    /** The pre-spawn verdict for the copy's program, with verification enforced as in a packaged build. */
    const preSpawn = async (dir: string): Promise<string> => {
      initBinaryVerification(false)
      try {
        return await verifyBinaryBeforeSpawn(join(dir, 'llama-server.exe'))
      } finally {
        initBinaryVerification(true)
      }
    }

    it('the set holds every class of W-62 and its copy is the record every writer writes', () => {
      expect(new Set(vectors.map((v) => v.class))).toEqual(new Set(['accepted', 'damaged', 'script-only refusal', 'absent']))
      expect(record.binaries).toEqual(Object.fromEntries(Object.entries(copy.files).map(([name, bytes]) => [name, sha256(bytes)])))
    })

    it.each(vectors.map((v) => [v.name, v] as const))('%s: the shared reading and the pre-spawn check', async (_name, v) => {
      const dir = goldenCopy(markerOf(v), v.files)
      const state = readRuntimeMarkerState(dir)
      expect(state.kind).toBe(v.app)
      if (state.kind === 'marker') expect({ version: state.marker.version, backend: state.marker.backend }).toEqual({ version: v.version, backend: v.backend })
      expect(await preSpawn(dir)).toBe(v.preSpawn)
    })

    // 10.18: the in-app stage writes its marker with writeRuntimeMarker (runtime-download.ts), so one row covers both.
    it("writeRuntimeMarker's marker of the copy is read back as the record and passes the pre-spawn check", async () => {
      const dir = goldenCopy(null)
      writeRuntimeMarker(dir, { ...record, os: 'win' })
      const state = readRuntimeMarkerState(dir)
      expect(state).toEqual({ kind: 'marker', marker: record })
      expect(await preSpawn(dir)).toBe('ok')
    })

    // Round 2 (the Fable QA's M-12): the version relation release 1 computes from a marker that reads, against the pin.
    it.each(relations.map((r) => [r.name, r] as const))('the version relation: %s', (_name, r) => {
      const root = tempDir('hilbertraum-golden-relation-')
      const build = { os: 'win' as const, arch: copy.arch, backend: copy.backend, url: 'https://example.test/x.zip', sha256: 'a'.repeat(64), extractTo: copy.extractTo }
      const plan = planRuntimeDownload(root, build, r.pin)
      mkdirSync(plan.extractTo, { recursive: true })
      for (const [name, bytes] of Object.entries(copy.files)) writeFileSync(join(plan.extractTo, name), bytes)
      // Round 3: a row with no `marker` is the copy with no marker file, which has no version to order.
      if (r.marker) {
        writeRuntimeMarker(plan.extractTo, { version: r.marker.version, backend: r.marker.backend, os: 'win', arch: copy.arch })
        expect(compareRuntimeVersions(r.marker.version, r.pin)).toBe(r.order)
      } else expect(r.order).toBeUndefined()
      expect(runtimeInstallRelation(plan)).toBe(r.relation)
      expect(runtimeInstallCurrent(plan)).toBe(r.installCurrent)
    })
  })

  it('runtimeInstallCurrent is false with no binary', () => {
    const root = tempDir('hilbertraum-marker-')
    expect(runtimeInstallCurrent(planFor(root))).toBe(false)
  })

  it('a present binary WITHOUT a marker is NOT current (CPU-era drive → vulkan re-fetches)', () => {
    const root = tempDir('hilbertraum-marker-')
    const plan = planFor(root)
    mkdirSync(plan.extractTo, { recursive: true })
    writeFileSync(plan.binaryPath, 'old-cpu-era-binary')
    expect(runtimeInstallCurrent(plan)).toBe(false)
  })

  it('a marker recording a DIFFERENT backend or version is NOT current', () => {
    const root = tempDir('hilbertraum-marker-')
    const plan = planFor(root)
    mkdirSync(plan.extractTo, { recursive: true })
    writeFileSync(plan.binaryPath, 'binary')
    writeRuntimeMarker(plan.extractTo, { version: 'b9585', backend: 'cpu', os: 'win', arch: 'x64' })
    expect(runtimeInstallCurrent(plan)).toBe(false)
    writeRuntimeMarker(plan.extractTo, { version: 'b9000', backend: 'vulkan', os: 'win', arch: 'x64' })
    expect(runtimeInstallCurrent(plan)).toBe(false)
  })

  it('binary + matching marker → current (idempotent skip)', () => {
    const root = tempDir('hilbertraum-marker-')
    const plan = planFor(root)
    mkdirSync(plan.extractTo, { recursive: true })
    writeFileSync(plan.binaryPath, 'binary')
    writeRuntimeMarker(plan.extractTo, { version: 'b9585', backend: 'vulkan', os: 'win', arch: 'x64' })
    expect(runtimeInstallCurrent(plan)).toBe(true)
  })

  // #516: an update replaces an install only when it is OLDER than the pin. Build tags order by
  // number — as strings 'b9849' sorts after 'b11146', which would read the drive as NEWER.
  it.each<[string, string, -1 | 0 | 1 | null]>([
    ['b9849', 'b11146', -1],
    ['b11146', 'b11146', 0],
    // #729: a drive still on b11146 reads OLDER than the b12110 pin, so the app offers the update (#516).
    ['b11146', 'b12110', -1],
    ['b11200', 'b11146', 1],
    ['v1.8.6', 'v1.8.10', -1],
    ['1.8.6', 'v1.8.6', 0],
    ['3.8', '3.8.1', -1],
    ['b9849', 'v1.8.6', null], // a build counter cannot be ordered against a release
    ['nightly', 'b11146', null],
    // F-24: each tag is read with the blanks around it trimmed, in both shapes and on both sides.
    [' b9849 ', 'b11146', -1],
    ['v1.8.6', ' v1.8.6 ', 0]
  ])('compareRuntimeVersions(%s, %s) = %s (#516)', (installed, pinned, order) => {
    expect(compareRuntimeVersions(installed, pinned)).toBe(order)
  })

  it('runtimeInstallRelation: older, current, newer, the pin in another backend, no record (#516)', () => {
    const root = tempDir('hilbertraum-marker-')
    const plan = planFor(root) // pins b9585, vulkan
    mkdirSync(plan.extractTo, { recursive: true })
    writeFileSync(plan.binaryPath, 'binary')
    const relationWith = (version: string, backend = 'vulkan'): string => {
      writeRuntimeMarker(plan.extractTo, { version, backend, os: 'win', arch: 'x64' })
      return runtimeInstallRelation(plan)
    }
    expect(relationWith('b9000')).toBe('older')
    expect(relationWith('b9585')).toBe('current')
    expect(relationWith('b9600')).toBe('newer')
    // The pinned version in another backend is the drive owner's choice (`fetch-runtime -Backend`):
    // current, so no "update" ever swaps the backend.
    expect(relationWith('b9585', 'cpu')).toBe('current')
    expect(relationWith('nightly')).toBe('unknown')
    writeFileSync(runtimeMarkerPath(plan.extractTo), 'not-json')
    expect(runtimeInstallRelation(plan)).toBe('unknown')
  })

  // Phase 36: the whisper family rides the exact same marker logic — its plan just
  // points at whisper-cli under runtime/whisper.cpp/<os>/. Version+backend skips hold.
  describe('whisper family (binaryBase = whisper-cli)', () => {
    const whisperBuild = {
      os: 'win' as const,
      arch: 'x64',
      backend: 'cpu',
      url: 'https://example.test/whisper-bin-x64.zip',
      sha256: 'REPLACE_WITH_REAL_HASH',
      extractTo: 'runtime/whisper.cpp/win'
    }
    const whisperPlan = (root: string) => planRuntimeDownload(root, whisperBuild, 'v1.8.6', 'whisper-cli')

    it('plans the whisper-cli binary path under runtime/whisper.cpp/<os>/', () => {
      const root = tempDir('hilbertraum-whisper-marker-')
      const plan = whisperPlan(root)
      expect(plan.extractTo).toBe(join(root, 'runtime', 'whisper.cpp', 'win'))
      expect(plan.binaryPath).toBe(join(root, 'runtime', 'whisper.cpp', 'win', 'whisper-cli.exe'))
    })

    it('skips only on a MATCHING version+backend marker; stale/absent re-fetches', () => {
      const root = tempDir('hilbertraum-whisper-marker-')
      const plan = whisperPlan(root)
      expect(runtimeInstallCurrent(plan)).toBe(false) // no binary
      mkdirSync(plan.extractTo, { recursive: true })
      writeFileSync(plan.binaryPath, 'whisper-binary')
      expect(runtimeInstallCurrent(plan)).toBe(false) // binary, no marker
      writeRuntimeMarker(plan.extractTo, { version: 'v1.7.0', backend: 'cpu', os: 'win', arch: 'x64' })
      expect(runtimeInstallCurrent(plan)).toBe(false) // version bump re-fetches
      writeRuntimeMarker(plan.extractTo, { version: 'v1.8.6', backend: 'cpu', os: 'win', arch: 'x64' })
      expect(runtimeInstallCurrent(plan)).toBe(true) // current → idempotent skip
    })
  })
})

// The COMMITTED runtime-sources.yaml is the actual pin a drive is provisioned from —
// assert the Phase-14 shape directly against it (mirrors the committed-manifest tests).
describe('committed model-manifests/runtime-sources.yaml (Phase 14 pin)', () => {
  const committed = (): RuntimeSources => {
    const { sources } = committedRuntimeSources()
    if (!sources) throw new Error('committed runtime-sources.yaml has no llama_cpp block')
    return sources
  }

  it('validates (incl. the duplicate-triple check)', () => {
    // Pin bumped b9585 → b9849 (Qwen3.5 compatibility gate, 2026-07-01), then b9849 → b11146
    // (= upstream stable v0.5.0, #512, 2026-09-27), then b11146 → b12110 (= v0.9.0, #729).
    expect(committed().version).toBe('b12110')
  })

  it('is vulkan-first on win/linux with the cpu safety net at <os>/cpu', () => {
    const sources = committed()
    const winDefault = selectRuntimeBuild(sources, { os: 'win', arch: 'x64' })
    expect(winDefault?.backend).toBe('vulkan')
    expect(winDefault?.extractTo).toBe('runtime/llama.cpp/win')
    const linuxDefault = selectRuntimeBuild(sources, { os: 'linux', arch: 'x64' })
    expect(linuxDefault?.backend).toBe('vulkan')
    expect(linuxDefault?.extractTo).toBe('runtime/llama.cpp/linux')
    expect(selectRuntimeBuilds(sources, { os: 'win' }).map((b) => b.backend)).toEqual([
      'vulkan',
      'cpu'
    ])
    expect(selectRuntimeBuild(sources, { os: 'win', arch: 'x64', backend: 'cpu' })?.extractTo).toBe(
      'runtime/llama.cpp/win/cpu'
    )
    expect(
      selectRuntimeBuild(sources, { os: 'linux', arch: 'x64', backend: 'cpu' })?.extractTo
    ).toBe('runtime/llama.cpp/linux/cpu')
    // mac is unchanged: Metal-only, no cpu net (Metal failure falls back inside llama.cpp).
    expect(selectRuntimeBuilds(sources, { os: 'mac' }).map((b) => b.backend)).toEqual(['metal'])
  })

  it('every build carries a REAL sha256 (no placeholders in the committed pin)', () => {
    for (const b of committed().builds) {
      expect(isRealSha256(b.sha256), `${b.os}/${b.arch}/${b.backend}`).toBe(true)
    }
  })

  // Phase 36: the committed whisper pin (the second family), CPU only, real hashes, own extract tree. Upstream ships a
  // Windows program only (R-W1); since T5.14 (W-78) the macOS arm64 and Linux x64 programs are the project's own builds
  // of the same tag (the engines-1 rows below).
  it('pins the whisper_cpp family at v1.8.6 for win x64, mac arm64 and linux x64, each with a real hash', () => {
    const res = committedRuntimeSources()
    expect(res.whisper?.version).toBe('v1.8.6')
    const builds = res.whisper!.builds
    expect(builds).toHaveLength(3)
    const of = (os: string) => builds.find((b) => b.os === os)
    expect([of('win'), of('mac'), of('linux')].map((b) => `${b?.os} ${b?.arch} ${b?.backend} ${b?.extractTo}`)).toEqual([
      'win x64 cpu runtime/whisper.cpp/win',
      'mac arm64 cpu runtime/whisper.cpp/mac',
      'linux x64 cpu runtime/whisper.cpp/linux'
    ])
    for (const b of builds) expect(isRealSha256(b.sha256), `${b.os}/${b.arch}`).toBe(true)
  })

  // App-update T5.14 (W-78, D9, D10; docs/app-updates.md §6.8, §9.7): release 1 freezes this yaml, and its project
  // addresses name the files-only release `engines-1`. Every file of it the yaml names, as run 46290418885 of
  // voice-engines.yml (at 88ad4902) recorded it in voice-engines-pins.json, an asset of the release: size, sha256 and,
  // for a re-hosted file, the upstream address its job fetched it from. Copied from that file, never retyped; the source
  // archive and the pins file itself are assets of the release but no yaml entry, and so are the run's three llama.cpp
  // archives (class-A review F1: upstream's carry `llama-connect`, so the yaml keeps upstream's addresses for them).
  const ENGINES_1 = 'https://github.com/HilbertraumAI/HilbertRaum/releases/download/engines-1/'
  const ENGINES_1_PINS: Record<string, { size: number; sha256: string; upstream?: string }> = {
    'kiwix-tools-3.8.1.tar.xz': { size: 531416, sha256: 'dd769c9bd3d75b59ad9e451b128187b128da6a10b1241bb2d0325fe4aafe51a3', upstream: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools-3.8.1.tar.xz' },
    'kiwix-tools_linux-x86_64-3.8.1.tar.gz': { size: 21503420, sha256: '46557f9a3c3eaada2556a957cf5bc662c07dc6286e8924e04fa3a173f83ff6dd', upstream: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_linux-x86_64-3.8.1.tar.gz' },
    'kiwix-tools_macos-arm64-3.8.1.tar.gz': { size: 10254751, sha256: '222e8398ca50ac005a7e92cf0116e0c83e3c44c79cab0bb7f6537943d517e8d3', upstream: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_macos-arm64-3.8.1.tar.gz' },
    'kiwix-tools_macos-x86_64-3.8.1.tar.gz': { size: 10768392, sha256: '70219e56f7c274e1fc0db8487abdcc91bde9a6f2923958894c0c81ee24b06c01', upstream: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_macos-x86_64-3.8.1.tar.gz' },
    'libkiwix-14.1.1.tar.xz': { size: 1123600, sha256: 'e232f42bba33561493e2d7318c3be60d8508e83a8891a8358135519dedc5ff5a', upstream: 'https://download.kiwix.org/release/libkiwix/libkiwix-14.1.1.tar.xz' },
    'libmicrohttpd-0.9.76.tar.gz': { size: 2199858, sha256: 'f0b1547b5a42a6c0f724e8e1c1cb5ce9c4c35fb495e7d780b9930d35011ceb4c', upstream: 'https://dev.kiwix.org/kiwix-build/libmicrohttpd-0.9.76.tar.gz' },
    'libzim-9.4.0.tar.xz': { size: 217752, sha256: '7fa374f4714b23c43afa3fb406d7e21c483d77e8218895e1408e2f037969b6ea', upstream: 'https://download.openzim.org/release/libzim/libzim-9.4.0.tar.xz' },
    'whisper-cli-v1.8.6-hr1-linux-x64.tar.gz': { size: 1505895, sha256: 'e7fb9255b1699a999a795d3c2d2f7f9b8d20c90e1b671b9ec537eb3854d43455' },
    'whisper-cli-v1.8.6-hr1-macos-arm64.tar.gz': { size: 1013231, sha256: '477ef4fd07649b001eef6f95fa0ec5a2fb37f0fa3f8ca4ffd7a46a6169f0d792' },
    'xapian-core-1.4.23.tar.xz': { size: 3024644, sha256: '30d3518172084f310dab86d262b512718a7f9a13635aaa1a188e61dc26b2288c', upstream: 'https://oligarchy.co.uk/xapian/1.4.23/xapian-core-1.4.23.tar.xz' }
  }
  /** Every address the validator reads from the engine families: each build's `url` and each kiwix source file's. */
  const engineAddresses = (): Array<{ what: string; url: string; sha256: string; size?: number }> =>
    Object.entries(committedRuntimeSources().families ?? {}).flatMap(([family, block]) => [
      ...block!.builds.map((b) => ({ what: `${family} ${b.os} ${b.arch} ${b.backend}`, url: b.url, sha256: b.sha256, size: b.sizeBytes })),
      ...(block!.sourceBundle?.files ?? []).map((f) => ({ what: `${family} source ${f.component}`, url: f.url, sha256: f.sha256, size: f.sizeBytes }))
    ])

  it('the macOS and Linux voice engines and kiwix-tools builds and the kiwix sources are engines-1 files at the size and sha256 its pins file records (T5.14)', () => {
    const hosted = engineAddresses().filter((a) => a.url.startsWith(ENGINES_1))
    // Which entries: every macOS and Linux build of whisper.cpp and kiwix-tools and every source tarball; no Windows build
    // (T5.14b's) and no llama.cpp build (below).
    expect(hosted.map((a) => a.what).sort()).toEqual(
      [
        'whisper_cpp mac arm64 cpu',
        'whisper_cpp linux x64 cpu',
        'kiwix_tools mac arm64 cpu',
        'kiwix_tools mac x64 cpu',
        'kiwix_tools linux x64 cpu',
        ...['kiwix-tools', 'libkiwix', 'libzim', 'xapian-core', 'libmicrohttpd'].map((c) => `kiwix_tools source ${c}`)
      ].sort()
    )
    // Each a plain file name on the release, at exactly the run's size and sha256, and each of the run's files used once.
    const byName = Object.fromEntries(hosted.map((a) => [a.url.slice(ENGINES_1.length), { size: a.size, sha256: a.sha256 }]))
    expect(Object.keys(byName)).toHaveLength(hosted.length)
    expect(byName).toEqual(Object.fromEntries(Object.entries(ENGINES_1_PINS).map(([name, p]) => [name, { size: p.size, sha256: p.sha256 }])))
    // The llama.cpp builds keep upstream's addresses on every system: upstream's archives carry `llama-connect`, which the
    // project never conveys, so T5.14b re-makes the macOS and Linux ones without it (class-A review F1; record §6.8).
    const llama = committedRuntimeSources().families?.llama_cpp
    expect(llama?.builds.map((b) => b.url.slice(0, b.url.lastIndexOf('/') + 1))).toEqual(
      Array.from({ length: 5 }, () => `https://github.com/ggml-org/llama.cpp/releases/download/${llama?.version}/`)
    )
  })

  it('every re-hosted entry keeps its upstream address as upstream_url, the https address its file was fetched from (T5.14, D10)', () => {
    // A plain key the validator ignores (F-24 golden a3-new-keys.yaml), so it is read from the yaml text itself.
    const raw = parseYaml(repoText('model-manifests', 'runtime-sources.yaml')) as Record<
      string,
      { builds?: Array<Record<string, unknown>>; source_bundle?: { files?: Array<Record<string, unknown>> } }
    >
    const entries = Object.values(raw).flatMap((block) => [...(block?.builds ?? []), ...(block?.source_bundle?.files ?? [])])
    const upstreamOf: Record<string, unknown> = {}
    for (const e of entries) {
      const url = String(e.url)
      if (!url.startsWith(ENGINES_1)) {
        expect(e.upstream_url, `${url}: only a re-hosted entry has an upstream_url`).toBeUndefined()
        continue
      }
      upstreamOf[url.slice(ENGINES_1.length)] = e.upstream_url
    }
    // The project's own builds have none; each re-hosted file names its upstream address, https, ending in its own name.
    // Strict: a key whose value is undefined (an engines-1 entry with no upstream_url) counts.
    expect(upstreamOf).toStrictEqual(Object.fromEntries(Object.entries(ENGINES_1_PINS).map(([name, p]) => [name, p.upstream])))
    for (const [name, upstream] of Object.entries(upstreamOf)) {
      if (upstream === undefined) continue
      expect(new URL(String(upstream)).protocol, name).toBe('https:')
      expect(String(upstream).endsWith(`/${name}`), name).toBe(true)
    }
  })

  // #339 P8-1: the third family — OPTIONAL, multi-executable, four builds (two mac archs
  // sharing one extract dir), real hashes throughout.
  it('pins the kiwix_tools family at 3.8.1 with real hashes for all four builds', () => {
    const res = committedRuntimeSources()
    const kiwix = res.families?.kiwix_tools
    expect(kiwix?.version).toBe('3.8.1')
    expect(kiwix?.optional).toBe(true)
    expect(kiwix?.executables).toEqual(['kiwix-serve', 'kiwix-manage', 'kiwix-search'])
    expect(kiwix?.builds).toHaveLength(4)
    for (const b of kiwix!.builds) expect(isRealSha256(b.sha256), `${b.os}/${b.arch}`).toBe(true)

    const win = kiwix!.builds.find((b) => b.os === 'win')
    expect(win?.arch).toBe('x64')
    expect(win?.extractTo).toBe('runtime/kiwix-tools/win')
    expect(win?.runtimeFiles).toEqual(['icudt74.dll', 'icuin74.dll', 'icuio74.dll', 'icutu74.dll', 'icuuc74.dll'])

    const macArm = kiwix!.builds.find((b) => b.os === 'mac' && b.arch === 'arm64')
    const macX64 = kiwix!.builds.find((b) => b.os === 'mac' && b.arch === 'x64')
    expect(macArm?.extractTo).toBe('runtime/kiwix-tools/mac')
    expect(macX64?.extractTo).toBe('runtime/kiwix-tools/mac')

    const linux = kiwix!.builds.find((b) => b.os === 'linux')
    expect(linux?.arch).toBe('x64')
    expect(linux?.extractTo).toBe('runtime/kiwix-tools/linux')

    // #339 P8-2: the sizes the consent dialog shows, pinned with the SHA-256s — nothing at
    // runtime can catch a mistyped figure (the download verifies the hash only), so this can.
    const sizes = Object.fromEntries(kiwix!.builds.map((b) => [`${b.os}/${b.arch}`, b.sizeBytes]))
    expect(sizes).toEqual({ 'win/x64': 18_301_924, 'mac/arm64': 10_254_751, 'mac/x64': 10_768_392, 'linux/x64': 21_503_420 })
  })

  it('the committed kiwix_tools pin carries the five-archive source_bundle with real hashes and the exact grant wording (#339 P8-4)', () => {
    const bundle = committedRuntimeSources().families?.kiwix_tools?.sourceBundle
    expect(bundle?.dir).toBe('runtime/kiwix-tools/source')
    expect(bundle?.recipeUrl).toBe('https://github.com/kiwix/kiwix-build')
    expect(bundle?.recipeCommit).toBeUndefined() // none is pinned — never invented
    expect(bundle?.files.map((f) => `${f.component} ${f.version}`)).toEqual([
      'kiwix-tools 3.8.1',
      'libkiwix 14.1.1',
      'libzim 9.4.0',
      'xapian-core 1.4.23',
      'libmicrohttpd 0.9.76'
    ])
    for (const f of bundle?.files ?? []) {
      expect(isRealSha256(f.sha256), f.name).toBe(true)
      expect(f.url.startsWith('https://'), f.name).toBe(true)
      expect(f.sizeBytes, f.name).toBeGreaterThan(0)
    }
    // The grants as the source trees state them — libzim is never "all GPL-3".
    expect(bundle?.files.find((f) => f.component === 'libzim')?.license).toBe('GPL-2.0-or-later, with GPL-3.0-or-later files')
    expect(bundle?.files.find((f) => f.component === 'libmicrohttpd')?.license).toBe('LGPL-2.1-or-later')
    expect(bundle?.files.find((f) => f.component === 'kiwix-tools')?.license).toBe('GPL-3.0-or-later')
  })
})

describe('planRuntimeDownload', () => {
  // #339 P8-1: the required file set of a multi-file family — the code floor (the spec's
  // `alsoRequired`) ∪ the yaml's `executables` ∪ the build's `runtime_files`, every path
  // resolved INSIDE the extract dir; a one-binary family gets exactly what it got before.
  it('resolves every declared executable and runtime file inside the extract dir', () => {
    const root = tempDir('hilbertraum-rt-')
    const build = {
      os: 'win' as const,
      arch: 'x64',
      backend: 'cpu',
      url: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_win-x86_64-3.8.1.zip',
      sha256: 'fcd01ed2b93e9a68632c7863c83b9f66bf64406a66357be1df7b8b75596f3e45',
      extractTo: 'runtime/kiwix-tools/win',
      runtimeFiles: ['icudt74.dll', 'icuuc74.dll']
    }
    const plan = planRuntimeDownload(root, build, '3.8.1', 'kiwix-serve', {
      alsoRequired: ['kiwix-manage'],
      declaredExecutables: ['kiwix-serve', 'kiwix-manage', 'kiwix-search']
    })
    const dir = join(root, 'runtime', 'kiwix-tools', 'win')
    expect(plan.binaryPath).toBe(join(dir, 'kiwix-serve.exe'))
    expect(plan.binaryPaths).toEqual([
      join(dir, 'kiwix-serve.exe'),
      join(dir, 'kiwix-manage.exe'),
      join(dir, 'kiwix-search.exe')
    ])
    expect(plan.runtimeFilePaths).toEqual([join(dir, 'icudt74.dll'), join(dir, 'icuuc74.dll')])
    expect(requiredInstallFiles(plan)).toEqual([...plan.binaryPaths, ...plan.runtimeFilePaths])
    // The floor holds without a yaml declaration, and a mac build carries no suffix.
    const mac = planRuntimeDownload(
      root,
      { ...build, os: 'mac', arch: 'arm64', extractTo: 'runtime/kiwix-tools/mac', runtimeFiles: undefined },
      '3.8.1',
      'kiwix-serve',
      { alsoRequired: ['kiwix-manage'] }
    )
    expect(mac.binaryPaths.map((p) => basename(p))).toEqual(['kiwix-serve', 'kiwix-manage'])
    expect(mac.runtimeFilePaths).toEqual([])
  })

  it('adds no extra required files for llama_cpp or whisper_cpp (the one-binary shape is unchanged)', () => {
    const root = tempDir('hilbertraum-rt-')
    const build = selectRuntimeBuild(runtimeSources(), { os: 'win', arch: 'x64' })!
    const plan = planRuntimeDownload(root, build, 'b9196')
    expect(plan.binaryPaths).toEqual([plan.binaryPath])
    expect(plan.runtimeFilePaths).toEqual([])
    expect(requiredInstallFiles(plan)).toEqual([plan.binaryPath])
  })

  // #729: the llama family's neverInstalled (llama-connect) is excluded, never required, whatever case
  // a drive yaml spells it in (NTFS and APFS would treat Llama-Connect.exe as the same file).
  it.each(['llama-connect', 'Llama-Connect', 'LLAMA-CONNECT'])(
    'a yaml that declares %s cannot make it required; it is removed instead (#729)',
    (declared) => {
      const root = tempDir('hilbertraum-rt-')
      const build = selectRuntimeBuild(runtimeSources(), { os: 'win', arch: 'x64' })!
      const spec = sidecarFamilySpec('llama_cpp')!
      const plan = planRuntimeDownload(root, build, 'b12110', spec.binaryBase, {
        alsoRequired: spec.alsoRequired,
        declaredExecutables: ['llama-server', declared],
        neverInstalled: spec.neverInstalled
      })
      const dir = join(root, 'runtime', 'llama.cpp', 'win')
      expect(requiredInstallFiles(plan)).toEqual([join(dir, 'llama-server.exe')])
      expect(plan.excludedPaths).toEqual([join(dir, 'llama-connect.exe')])
    }
  )

  it('resolves the extraction dir + binary path under the drive root', () => {
    const root = tempDir('hilbertraum-rt-')
    const build = selectRuntimeBuild(runtimeSources(), { os: 'win', arch: 'x64' })!
    const plan = planRuntimeDownload(root, build, 'b9196')
    expect(plan.extractTo).toBe(join(root, 'runtime', 'llama.cpp', 'win'))
    expect(plan.binaryPath).toBe(join(root, 'runtime', 'llama.cpp', 'win', 'llama-server.exe'))
    // The archive name follows the URL basename (fixture url ends win-avx2.zip).
    expect(plan.zipDest).toContain('win-avx2.zip')
    expect(plan.placeholderHash).toBe(true)
  })

  it('keeps a .tar.gz archive name from the URL (macOS/Linux release assets)', () => {
    const root = tempDir('hilbertraum-rt-')
    const build = selectRuntimeBuild(
      {
        version: 'b9585',
        builds: [
          {
            os: 'linux',
            arch: 'x64',
            backend: 'cpu',
            url: 'https://example.test/llama-b9585-bin-ubuntu-x64.tar.gz',
            sha256: 'REPLACE_WITH_REAL_HASH',
            extractTo: 'runtime/llama.cpp/linux'
          }
        ]
      },
      { os: 'linux', arch: 'x64' }
    )!
    const plan = planRuntimeDownload(root, build, 'b9585')
    expect(plan.zipDest.endsWith('llama-b9585-bin-ubuntu-x64.tar.gz')).toBe(true)
  })

  it('rejects an extract_to that escapes the drive root', () => {
    const root = tempDir('hilbertraum-rt-')
    const build = { os: 'win' as const, arch: 'x64', backend: 'cpu', url: 'https://x', sha256: 'x', extractTo: '../evil' }
    expect(() => planRuntimeDownload(root, build, 'b1')).toThrow(/escapes the drive root/)
  })

  it('maps the binary name per OS', () => {
    expect(runtimeBinaryName('win')).toBe('llama-server.exe')
    expect(runtimeBinaryName('mac')).toBe('llama-server')
    expect(runtimeBinaryName('linux')).toBe('llama-server')
  })
})

describe('the staged swap’s folders (#986)', () => {
  const build = (extractTo: string) => ({
    os: 'win' as const,
    arch: 'x64',
    backend: 'cpu',
    url: 'https://example.test/llama.zip',
    sha256: 'a'.repeat(64),
    extractTo
  })

  it('names the two siblings of an install folder, a trailing slash in the yaml included', () => {
    const root = tempDir('hilbertraum-swap-')
    for (const extractTo of ['runtime/llama.cpp/win', 'runtime/llama.cpp/win/']) {
      const plan = planRuntimeDownload(root, build(extractTo), 'b1')
      const live = join(root, 'runtime', 'llama.cpp', 'win')
      expect(engineSwapDirs(root, plan.extractTo)).toEqual({ live, staging: `${live}.new`, previous: `${live}.old` })
    }
  })

  // An `extract_to` of `.` passes `planRuntimeDownload`'s containment (it IS the root), but its swap would
  // move the whole drive to `<root>.old`, outside it.
  it.each(['.', ''])('refuses an install folder that is the drive root itself (extract_to %j)', (extractTo) => {
    const root = tempDir('hilbertraum-swap-root-')
    const plan = planRuntimeDownload(root, build(extractTo), 'b1')
    expect(() => engineSwapDirs(root, plan.extractTo)).toThrow(/inside the drive root/)
    expect(() => engineSwapDirs(root, join(root, '..', 'elsewhere'))).toThrow(/escapes the drive root/)
  })

  it('moves a plan into another folder file for file, so the marker keys stay the live folder’s', () => {
    const root = tempDir('hilbertraum-swap-plan-')
    const plan = planRuntimeDownload(root, { ...build('runtime/kiwix-tools/win'), runtimeFiles: ['icudt74.dll'] }, '3.8.1', 'kiwix-serve', {
      alsoRequired: ['kiwix-manage'],
      neverInstalled: ['kiwix-search']
    })
    const staged = planInFolder(plan, `${plan.extractTo}.new`)
    expect(staged.extractTo).toBe(`${plan.extractTo}.new`)
    expect(requiredInstallFiles(staged)).toEqual(requiredInstallFiles(plan).map((p) => p.replace(plan.extractTo, staged.extractTo)))
    expect(staged.excludedPaths).toEqual([join(staged.extractTo, 'kiwix-search.exe')])
    expect(staged.zipDest).toBe(join(staged.extractTo, 'llama.zip'))
    expect(requiredInstallFiles(staged).map((p) => markerBinaryKey(staged.extractTo, p))).toEqual(
      requiredInstallFiles(plan).map((p) => markerBinaryKey(plan.extractTo, p))
    )
  })

  // #986 gaps 2 and 3: a folder that exists, or a marker that survived a cut-short delete, is not a copy.
  it('calls a copy complete only with its marker AND every required file', () => {
    const root = tempDir('hilbertraum-swap-complete-')
    const plan = planRuntimeDownload(root, build('runtime/llama.cpp/win'), 'b1')
    const dir = `${plan.extractTo}.old`
    mkdirSync(dir, { recursive: true })
    expect(engineFolderComplete(plan, dir)).toBe(false)
    writeRuntimeMarker(dir, { version: 'b1', backend: 'cpu', os: 'win', arch: 'x64' })
    expect(engineFolderComplete(plan, dir)).toBe(false)
    writeFileSync(join(dir, 'llama-server.exe'), 'binary')
    expect(engineFolderComplete(plan, dir)).toBe(true)
    expect(engineFolderComplete(plan)).toBe(false) // the install folder itself is another folder
  })

  // #986 review 2: by the current pin's list, an old copy that lacks a file a newer pin adds read as
  // incomplete, and the start deleted it instead of rolling back to it.
  it('judges a copy by the files its own marker records, and by the plan only for a marker without them', () => {
    const root = tempDir('hilbertraum-swap-own-')
    const plan = planRuntimeDownload(root, { ...build('runtime/llama.cpp/win'), runtimeFiles: ['newdep.dll'] }, 'b2')
    const dir = `${plan.extractTo}.old`
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'llama-server.exe'), 'binary')
    const marker = { version: 'b1', backend: 'cpu', os: 'win' as const, arch: 'x64' }
    const sha = 'a'.repeat(64)
    writeRuntimeMarker(dir, { ...marker, binaries: { 'llama-server.exe': sha } })
    expect(engineFolderComplete(plan, dir)).toBe(true) // newdep.dll is the new pin's, not this copy's
    writeRuntimeMarker(dir, { ...marker, binaries: { 'llama-server.exe': sha, 'ggml.dll': sha } })
    expect(engineFolderComplete(plan, dir)).toBe(false) // a file the copy recorded is gone
    writeFileSync(join(dir, '..', 'outside.exe'), 'a file beside the copy')
    writeRuntimeMarker(dir, { ...marker, binaries: { '../outside.exe': sha } })
    expect(engineFolderComplete(plan, dir)).toBe(false) // a recorded name that leaves the folder
    writeRuntimeMarker(dir, marker)
    expect(engineFolderComplete(plan, dir)).toBe(false) // no map: the plan's list, newdep.dll missing
    writeFileSync(join(dir, 'newdep.dll'), 'library')
    expect(engineFolderComplete(plan, dir)).toBe(true)
    // #1028: a map that is no map is a damaged marker, not a marker without one: never complete by the plan's list.
    writeFileSync(runtimeMarkerPath(dir), JSON.stringify({ ...marker, binaries: ['llama-server.exe', 'newdep.dll'] }))
    expect(engineFolderComplete(plan, dir)).toBe(false)
  })
})

describe('planOcrDownloads (the ocr: asset class, D32)', () => {
  const sources = (sha: string) => ({
    version: 'v',
    files: [{ lang: 'deu', url: 'https://x/deu.gz', sha256: sha, dest: 'ocr/deu.traineddata.gz' }]
  })

  it('absent file → download; matching file → present-verified; mismatch → download; a placeholder pin → present-unverified', async () => {
    const root = tempDir('hilbertraum-ocr-assets-')
    const data = 'traineddata-bytes'
    const sha = sha256(data)

    let plan = await planOcrDownloads(root, sources(sha))
    expect(plan[0].status).toBe('download')

    mkdirSync(join(root, 'ocr'), { recursive: true })
    writeFileSync(join(root, 'ocr', 'deu.traineddata.gz'), data)
    plan = await planOcrDownloads(root, sources(sha))
    expect(plan[0].status).toBe('present-verified')

    writeFileSync(join(root, 'ocr', 'deu.traineddata.gz'), 'tampered')
    plan = await planOcrDownloads(root, sources(sha))
    expect(plan[0].status).toBe('download')

    plan = await planOcrDownloads(root, sources('REPLACE_WITH_REAL_HASH'))
    expect(plan[0].status).toBe('present-unverified')
  })

  it('rejects a dest escaping the drive root', async () => {
    const root = tempDir('hilbertraum-ocr-assets-')
    await expect(
      planOcrDownloads(root, {
        version: 'v',
        files: [{ lang: 'deu', url: 'https://x/f.gz', sha256: 'h', dest: '../outside.gz' }]
      })
    ).rejects.toThrow(/escapes the drive root/)
  })
})

describe('verifyDownloadedFile', () => {
  it('verifies a present file against a real hash', async () => {
    const root = tempDir('hilbertraum-verify-')
    const file = join(root, 'w.gguf')
    writeFileSync(file, 'abc')
    const ok = await verifyDownloadedFile(file, sha256('abc'))
    expect(ok.ok).toBe(true)
    expect(ok.actual).toBe(sha256('abc'))
  })

  it('reports a mismatch', async () => {
    const root = tempDir('hilbertraum-verify-')
    const file = join(root, 'w.gguf')
    writeFileSync(file, 'abc')
    const res = await verifyDownloadedFile(file, 'a'.repeat(64))
    expect(res.ok).toBe(false)
    expect(res.reason).toBe('mismatch')
  })

  it('reports a placeholder hash as not-a-pass', async () => {
    const root = tempDir('hilbertraum-verify-')
    const file = join(root, 'w.gguf')
    writeFileSync(file, 'abc')
    const res = await verifyDownloadedFile(file, 'REPLACE_WITH_REAL_HASH')
    expect(res.ok).toBe(false)
    expect(res.reason).toBe('placeholder')
  })

  it('rejects when its signal stops the hash, rather than give a verdict (#752)', async () => {
    const root = tempDir('hilbertraum-verify-')
    const file = join(root, 'w.gguf')
    writeFileSync(file, 'abc')
    await expect(
      verifyDownloadedFile(file, sha256('abc'), undefined, AbortSignal.abort())
    ).rejects.toThrow(/cancelled/i)
  })

  it('reports a missing file', async () => {
    const root = tempDir('hilbertraum-verify-')
    const res = await verifyDownloadedFile(join(root, 'gone.gguf'), sha256('abc'))
    expect(res.ok).toBe(false)
    expect(res.reason).toBe('missing')
  })
})

describe('downloadToFile (injected fetch — no real network)', () => {
  const fakeFetch = (body: string, ok = true): FetchFn =>
    (async () => new Response(ok ? body : null, { status: ok ? 200 : 404 })) as unknown as FetchFn

  it('streams a response body to disk via the injected fetch', async () => {
    const root = tempDir('hilbertraum-dl-')
    const dest = join(root, 'models', 'chat', 'x.gguf')
    let progress = 0
    await downloadToFile('https://example.test/x.gguf', dest, {
      fetchImpl: fakeFetch('hello-weights'),
      onProgress: (n) => (progress = n)
    })
    expect(existsSync(dest)).toBe(true)
    expect(readFileSync(dest, 'utf8')).toBe('hello-weights')
    expect(progress).toBe('hello-weights'.length)
  })

  it('throws on a non-OK HTTP status', async () => {
    const root = tempDir('hilbertraum-dl-')
    const dest = join(root, 'x.gguf')
    await expect(
      downloadToFile('https://example.test/missing', dest, { fetchImpl: fakeFetch('', false) })
    ).rejects.toThrow(/HTTP 404/)
  })

  it('refuses a non-HTTPS URL before fetching (L-2)', async () => {
    const root = tempDir('hilbertraum-dl-')
    const dest = join(root, 'x.gguf')
    const spy = vi.fn()
    await expect(
      downloadToFile('http://example.test/x.gguf', dest, {
        fetchImpl: (async (...a: unknown[]) => {
          spy(...a)
          return new Response('x')
        }) as unknown as FetchFn
      })
    ).rejects.toThrow(/non-HTTPS/)
    // The guard fires BEFORE any fetch — nothing was requested in cleartext.
    expect(spy).not.toHaveBeenCalled()
  })

  // D3 (vuln-scan-2026-06-21): redirects are followed MANUALLY and re-validated per hop, and the
  // body is size-capped — so a hostile/compromised origin can't SSRF to the LAN, downgrade to
  // http, or fill the drive.
  describe('D3 — redirect re-validation + size cap', () => {
    /** A fetch fake that dispatches by URL (so a redirect target gets a different response). */
    const routeFetch = (route: (url: string) => Response): FetchFn =>
      (async (u: unknown) => route(String(u))) as unknown as FetchFn
    const redirectTo = (location: string, status = 302): Response =>
      new Response(null, { status, headers: { location } })

    it('follows an https redirect to a public host and writes the final body', async () => {
      const root = tempDir('hilbertraum-dl-')
      const dest = join(root, 'x.gguf')
      await downloadToFile('https://cdn.example.test/a', dest, {
        fetchImpl: routeFetch((url) =>
          url.endsWith('/a') ? redirectTo('https://cdn.example.test/b') : new Response('final-bytes')
        )
      })
      expect(readFileSync(dest, 'utf8')).toBe('final-bytes')
    })

    it('refuses a redirect that downgrades to http:// (L-2)', async () => {
      const root = tempDir('hilbertraum-dl-')
      const dest = join(root, 'x.gguf')
      await expect(
        downloadToFile('https://cdn.example.test/a', dest, {
          fetchImpl: routeFetch(() => redirectTo('http://cdn.example.test/b'))
        })
      ).rejects.toThrow(/non-HTTPS/)
      expect(existsSync(dest)).toBe(false)
    })

    it('refuses a redirect to a private/loopback host (SSRF)', async () => {
      const root = tempDir('hilbertraum-dl-')
      const dest = join(root, 'x.gguf')
      await expect(
        downloadToFile('https://cdn.example.test/a', dest, {
          // The classic cloud-metadata SSRF target.
          fetchImpl: routeFetch(() => redirectTo('https://169.254.169.254/latest/meta-data'))
        })
      ).rejects.toThrow(/private\/loopback/)
      expect(existsSync(dest)).toBe(false)
    })

    it('gives up after too many redirects', async () => {
      const root = tempDir('hilbertraum-dl-')
      const dest = join(root, 'x.gguf')
      let n = 0
      await expect(
        downloadToFile('https://cdn.example.test/r0', dest, {
          fetchImpl: routeFetch(() => redirectTo(`https://cdn.example.test/r${++n}`))
        })
      ).rejects.toThrow(/too many redirects/)
    })

    it('rejects a body that streams past the maxBytes cap (disk-fill)', async () => {
      const root = tempDir('hilbertraum-dl-')
      const dest = join(root, 'x.gguf')
      // 2 MiB body but the manifest planned only a few bytes → over the cap (+1 MiB margin).
      const big = 'z'.repeat(2 * 1024 * 1024)
      await expect(
        downloadToFile('https://cdn.example.test/big', dest, {
          fetchImpl: routeFetch(() => new Response(big)),
          maxBytes: 100
        })
      ).rejects.toThrow(/size cap/)
    })

    // F15 (audit-postmerge-2026-06-29): the WHATWG URL parser canonicalizes an IPv4-mapped IPv6
    // literal to the hex-compressed form (`[::ffff:127.0.0.1]` → host `::ffff:7f00:1`), which the
    // old dotted-decimal-only regex (`^::ffff:(\d+\.\d+\.\d+\.\d+)$`) never matched — so mapped
    // loopback / RFC-1918 / 169.254.169.254 slipped the deny-list. The fix denies the mapped form.
    it('blocks a redirect to a mapped-IPv6 loopback address (F15 SSRF bypass)', async () => {
      const root = tempDir('hilbertraum-dl-')
      const dest = join(root, 'x.gguf')
      await expect(
        downloadToFile('https://cdn.example.test/a', dest, {
          fetchImpl: routeFetch(() => redirectTo('https://[::ffff:127.0.0.1]/x'))
        })
      ).rejects.toThrow(/private\/loopback/)
      expect(existsSync(dest)).toBe(false)
    })

    it('blocks a redirect to the mapped-IPv6 cloud-metadata address (F15)', async () => {
      const root = tempDir('hilbertraum-dl-')
      const dest = join(root, 'x.gguf')
      await expect(
        downloadToFile('https://cdn.example.test/a', dest, {
          fetchImpl: routeFetch(() => redirectTo('https://[::ffff:169.254.169.254]/latest/meta-data'))
        })
      ).rejects.toThrow(/private\/loopback/)
      expect(existsSync(dest)).toBe(false)
    })

    // T7 (full-audit-2026-06-30): decimal / hex / octal IPv4 ENCODINGS of a loopback / metadata host.
    // The audit flagged the deny-list as "literal-dotted-decimal only" — but the WHATWG URL parser
    // CANONICALIZES every numeric IPv4 spelling to dotted-decimal BEFORE the host classifier sees it
    // (`new URL('https://2130706433/').hostname === '127.0.0.1'`), so `assertSafeDownloadUrl` already
    // rejects them. These pin the REAL enforcement path (assertSafeDownloadUrl via downloadToFile)
    // against a redirect to each encoding — no src change was needed (the guard is NOT bypassable by
    // a numeric host).
    it('blocks a redirect to a decimal/hex/octal-encoded loopback or metadata IP (T7 SSRF)', async () => {
      const root = tempDir('hilbertraum-dl-')
      for (const target of [
        'https://2130706433/x', // decimal 127.0.0.1
        'https://0x7f000001/x', // hex     127.0.0.1
        'https://017700000001/x', // octal 127.0.0.1
        'https://2852039166/x' // decimal 169.254.169.254 (cloud metadata)
      ]) {
        const dest = join(root, 'x.gguf')
        await expect(
          downloadToFile('https://cdn.example.test/a', dest, {
            fetchImpl: routeFetch(() => redirectTo(target))
          })
        ).rejects.toThrow(/private\/loopback/)
        expect(existsSync(dest)).toBe(false)
      }
    })
  })

  // F15 — direct unit coverage on the host classifier. Feed it exactly what the enforcement seam
  // feeds it: `new URL(raw).hostname` (the canonicalized host), not the raw bracketed literal.
  describe('isPrivateOrLoopbackHost — IPv4-mapped IPv6 deny-list (F15)', () => {
    const hostOf = (raw: string): string => new URL(raw).hostname

    it('denies mapped-IPv6 loopback / private / link-local in every spelling', () => {
      // All of these canonicalize to `::ffff:<hex>:<hex>` and were NOT blocked before the fix.
      expect(isPrivateOrLoopbackHost(hostOf('https://[::ffff:127.0.0.1]/x'))).toBe(true)
      expect(isPrivateOrLoopbackHost(hostOf('https://[::ffff:169.254.169.254]/x'))).toBe(true)
      expect(isPrivateOrLoopbackHost(hostOf('https://[::ffff:10.0.0.1]/x'))).toBe(true)
      expect(isPrivateOrLoopbackHost(hostOf('https://[::ffff:192.168.1.1]/x'))).toBe(true)
      // The fully-expanded long form canonicalizes to the same `::ffff:7f00:1`.
      expect(isPrivateOrLoopbackHost(hostOf('https://[0:0:0:0:0:ffff:127.0.0.1]/x'))).toBe(true)
    })

    it('still denies the pre-existing IPv4 + bare-IPv6 cases', () => {
      expect(isPrivateOrLoopbackHost(hostOf('https://127.0.0.1/x'))).toBe(true)
      expect(isPrivateOrLoopbackHost(hostOf('https://169.254.169.254/x'))).toBe(true)
      expect(isPrivateOrLoopbackHost(hostOf('https://10.0.0.5/x'))).toBe(true)
      expect(isPrivateOrLoopbackHost('::1')).toBe(true)
      expect(isPrivateOrLoopbackHost('localhost')).toBe(true)
    })

    it('still passes a legitimate public https host (positive control — no over-block)', () => {
      expect(isPrivateOrLoopbackHost(hostOf('https://huggingface.co/x'))).toBe(false)
      expect(isPrivateOrLoopbackHost(hostOf('https://cdn-lfs.huggingface.co/x'))).toBe(false)
      expect(isPrivateOrLoopbackHost(hostOf('https://8.8.8.8/x'))).toBe(false)
    })

    // T7 (full-audit-2026-06-30): decimal / hex / octal IPv4 encodings of loopback + metadata. `new
    // URL` normalizes every numeric spelling to dotted-decimal, so the classifier — fed the
    // canonicalized host exactly as the enforcement seam feeds it — denies them. The deny-list is NOT
    // bypassable by a numeric encoding (the audit's "literal-dotted-decimal only" concern does not hold).
    it('denies decimal/hex/octal IPv4 encodings of loopback + metadata (T7 — canonicalized by new URL)', () => {
      expect(isPrivateOrLoopbackHost(hostOf('https://2130706433/x'))).toBe(true) // decimal 127.0.0.1
      expect(isPrivateOrLoopbackHost(hostOf('https://0x7f000001/x'))).toBe(true) // hex 127.0.0.1
      expect(isPrivateOrLoopbackHost(hostOf('https://0177.0.0.1/x'))).toBe(true) // octal first octet
      expect(isPrivateOrLoopbackHost(hostOf('https://017700000001/x'))).toBe(true) // octal whole
      expect(isPrivateOrLoopbackHost(hostOf('https://2852039166/x'))).toBe(true) // decimal metadata
    })
  })
})

// F17 (audit-postmerge-2026-06-29): the body size cap must always be BOUNDED — a redirected /
// Content-Length-less endpoint must never fall through to a multi-GiB disk-fill. The hard backstop
// is now only reached when NOTHING bounds the body, and both in-app downloaders always pass a cap.
describe('download size caps (F17)', () => {
  const GiB = 1024 * 1024 * 1024
  const MARGIN = 1024 * 1024

  it('effectiveDownloadCap composes the smallest known bound + margin', () => {
    // Content-Length only.
    expect(effectiveDownloadCap(500, undefined)).toBe(500 + MARGIN)
    // maxBytes only.
    expect(effectiveDownloadCap(null, 100)).toBe(100 + MARGIN)
    // Both → the smaller wins.
    expect(effectiveDownloadCap(900, 100)).toBe(100 + MARGIN)
    expect(effectiveDownloadCap(100, 900)).toBe(100 + MARGIN)
  })

  it('effectiveDownloadCap falls back to a FINITE backstop (never unbounded) when nothing bounds the body', () => {
    const cap = effectiveDownloadCap(null, undefined)
    expect(Number.isFinite(cap)).toBe(true)
    expect(cap).toBeGreaterThan(0)
    // The backstop was lowered toward a realistic max single weight (≤ the old 64 GiB).
    expect(cap).toBeLessThanOrEqual(64 * GiB)
  })

  it('modelWeightMaxBytes grows the known size by drift headroom (never the razor-thin exact size), else a bounded per-role default', () => {
    // BUG dl-size-cap-2026-07-03: the cap is size_bytes + headroom, NOT the exact size — a legitimate
    // file a few percent larger than the DECLARED size must still fit under the cap (the old exact cap
    // truncated it near ~95% and then the resume failed checksum).
    const declared = 16_729_015_680 // qwen3.5-27b's declared size_bytes
    const cap = modelWeightMaxBytes('chat', declared)
    expect(cap).toBeGreaterThan(declared)
    // A real file ~5% larger than declared (the reported case) fits comfortably under the cap.
    expect(cap).toBeGreaterThan(Math.ceil(declared * 1.05))
    // Small declared sizes still get a usable floor of slack (not just a tiny fraction).
    expect(modelWeightMaxBytes('chat', 1234)).toBeGreaterThan(1234 + 100 * 1024 * 1024)
    // Absent size → a bounded role default (never null/unbounded), below the hard backstop.
    const chatDefault = modelWeightMaxBytes('chat', null)
    expect(chatDefault).toBeGreaterThan(0)
    expect(chatDefault).toBeLessThan(64 * GiB)
    // The small roles get a TIGHTER ceiling than chat/vision.
    expect(modelWeightMaxBytes('embeddings', null)).toBeLessThan(chatDefault)
    expect(modelWeightMaxBytes('reranker', null)).toBeLessThan(chatDefault)
  })

  it('ENGINE_DOWNLOAD_MAX_BYTES is bounded well below the hard backstop', () => {
    expect(ENGINE_DOWNLOAD_MAX_BYTES).toBeGreaterThan(0)
    expect(ENGINE_DOWNLOAD_MAX_BYTES).toBeLessThan(64 * GiB)
  })
})

// BUG dl-size-cap-2026-07-03 — a 206 resume must continue from the EXACT byte we asked for; a server
// that answers 206 from a different offset (or with the whole object) would corrupt the file if its
// body were blindly appended. The guard validates the Content-Range start against the requested offset.
describe('resume-offset guard (Content-Range validation)', () => {
  it('parseContentRangeStart reads the start byte, and returns null when it cannot', () => {
    expect(parseContentRangeStart('bytes 6-17/18')).toBe(6)
    expect(parseContentRangeStart('bytes 0-99/500')).toBe(0)
    expect(parseContentRangeStart('bytes */18')).toBeNull() // unsatisfiable → cannot validate
    expect(parseContentRangeStart(null)).toBeNull()
    expect(parseContentRangeStart(undefined)).toBeNull()
  })

  it('appends a 206 whose Content-Range starts at the requested offset', async () => {
    const root = tempDir('hilbertraum-dl-')
    const dest = join(root, 'x.gguf')
    writeFileSync(dest, 'hello-') // the resume prefix (6 bytes)
    const rest = 'world-weights'
    const fetchImpl = (async () =>
      new Response(rest, {
        status: 206,
        headers: { 'content-length': String(rest.length), 'content-range': `bytes 6-17/${6 + rest.length}` }
      })) as unknown as FetchFn
    const res = await downloadToFile('https://cdn.example.test/x', dest, {
      fetchImpl,
      append: true,
      resumeFrom: 6,
      headers: { Range: 'bytes=6-' }
    })
    expect(res.status).toBe(206)
    expect(readFileSync(dest, 'utf8')).toBe('hello-world-weights')
  })

  it('refuses (ResumeOffsetMismatchError) a 206 whose Content-Range starts at the WRONG offset — writes nothing', async () => {
    const root = tempDir('hilbertraum-dl-')
    const dest = join(root, 'x.gguf')
    writeFileSync(dest, 'hello-') // 6-byte prefix; we ask to resume from byte 6…
    const fetchImpl = (async () =>
      new Response('THE-WHOLE-FILE', {
        status: 206,
        // …but the server answers 206 from byte 0 (e.g. served the whole object) — appending would corrupt.
        headers: { 'content-length': '14', 'content-range': 'bytes 0-13/14' }
      })) as unknown as FetchFn
    await expect(
      downloadToFile('https://cdn.example.test/x', dest, {
        fetchImpl,
        append: true,
        resumeFrom: 6,
        headers: { Range: 'bytes=6-' }
      })
    ).rejects.toBeInstanceOf(ResumeOffsetMismatchError)
    // The prefix is untouched — no wrong-offset bytes were appended.
    expect(readFileSync(dest, 'utf8')).toBe('hello-')
  })

  it('trusts a 206 with NO Content-Range header (cannot validate → appends as before)', async () => {
    const root = tempDir('hilbertraum-dl-')
    const dest = join(root, 'x.gguf')
    writeFileSync(dest, 'hello-')
    const rest = 'world'
    const fetchImpl = (async () =>
      new Response(rest, { status: 206, headers: { 'content-length': String(rest.length) } })) as unknown as FetchFn
    await downloadToFile('https://cdn.example.test/x', dest, {
      fetchImpl,
      append: true,
      resumeFrom: 6,
      headers: { Range: 'bytes=6-' }
    })
    expect(readFileSync(dest, 'utf8')).toBe('hello-world')
  })
})

describe('formatAssetPlan', () => {
  it('renders model tasks + the runtime plan', async () => {
    const root = tempDir('hilbertraum-fmt-')
    const tasks = await planModelDownloads(root, [manifest()], { acceptLicense: true })
    const build = selectRuntimeBuild(runtimeSources(), { os: 'win', arch: 'x64' })!
    const plan = planRuntimeDownload(root, build, 'b9196')
    const report = formatAssetPlan(tasks, plan)
    expect(report).toContain('Model weights:')
    expect(report).toContain('qwen3-4b-instruct-q4')
    expect(report).toContain('Runtime (llama.cpp sidecar):')
    expect(report).toContain('win/x64 cpu-avx2')
  })

  it('notes when no runtime build matched', () => {
    const report = formatAssetPlan([], null)
    expect(report).toContain('no matching build')
  })
})

// The archive's on-disk name comes from the URL (#245). A hostile `runtime-sources.yaml`
// used to put a raw basename with `..\` segments under the guarded extraction root and walk
// out of it on Windows. The name is now the URL's last path segment ONLY when it is a plain
// filename; anything else gets the synthetic fallback, and `planRuntimeDownload` passes the
// result through the same root guard as `extract_to`.
describe('archiveNameFromUrl (#245)', () => {
  const FALLBACK = 'llama-server-b1234-win-x64.zip'
  // A Windows extraction root as a STRING only: the name rule is checked with `path.win32`
  // on every platform, and no filesystem call is ever made with it.
  const WIN_ROOT = 'C:\\Users\\u\\AppData\\Roaming\\hilbertraum\\runtime\\llama.cpp\\win'
  const NAME_RULE = /^[A-Za-z0-9._-]{1,128}$/

  function staysInside(name: string): boolean {
    const full = win32.resolve(WIN_ROOT, name)
    return win32.dirname(full) === WIN_ROOT && win32.basename(full) === name
  }

  it('control: a release-asset URL with a query string yields exactly its basename', () => {
    const name = archiveNameFromUrl(
      'https://github.com/ggml-org/llama.cpp/releases/download/b1234/llama-b1234-win-x64.zip?download=true',
      FALLBACK
    )
    expect(name).toBe('llama-b1234-win-x64.zip')
    expect(staysInside(name)).toBe(true)
  })

  const hostile: Array<[string, string]> = [
    ['percent-encoded backslash traversal', 'https://example.test/dl/..%5C..%5C..%5Cevil.exe'],
    ['bare ..', 'https://example.test/dl/..'],
    ['empty basename', 'https://example.test/dl/?download=true'],
    ['percent-encoded ..', 'https://example.test/dl/%2e%2e%5cevil.exe'],
    ['drive-letter basename', 'https://example.test/dl/C:evil.exe'],
    ['UNC-looking basename', 'https://example.test/dl/%5C%5Chost%5Cshare%5Cevil.exe']
  ]
  for (const [label, url] of hostile) {
    it(`${label}: the synthetic fallback, never a name that leaves the root`, () => {
      const name = archiveNameFromUrl(url, FALLBACK)
      expect(name).toBe(FALLBACK)
      expect(name).toMatch(NAME_RULE)
      expect(staysInside(name)).toBe(true)
    })
  }

  it('a raw backslash basename is normalised by the URL parser and still ends as a plain filename', () => {
    // This is the form that escaped before the fix: the raw `split('/').pop()` kept
    // `..\..\..\evil.exe` verbatim and `path.join` walked up from the root on Windows.
    // `new URL` treats `\` as `/` in an https path and resolves the `..` segments itself.
    const name = archiveNameFromUrl('https://example.test/dl/..\\..\\..\\evil.exe', FALLBACK)
    expect(name).toBe('evil.exe')
    expect(staysInside(name)).toBe(true)
  })

  it('every shipped runtime-sources.yaml build keeps its real basename (no silent fallback)', () => {
    const res = committedRuntimeSources()
    // Iterate `res.families` (#339 P8-1) rather than hand-enumerating `sources`/`whisper` —
    // a new family that this test never learned about would otherwise stay invisible to it,
    // exactly the blind spot that let kiwix_tools ship unchecked before this change.
    const builds = Object.values(res.families ?? {}).flatMap((f) => f!.builds)
    expect(builds.length).toBeGreaterThan(0)
    for (const b of builds) {
      const name = archiveNameFromUrl(b.url, 'FALLBACK')
      expect(name, b.url).not.toBe('FALLBACK')
      expect(b.url.endsWith(`/${name}`)).toBe(true)
    }
  })

  it('an unparseable URL and an over-long basename fall back too', () => {
    expect(archiveNameFromUrl('not a url', FALLBACK)).toBe(FALLBACK)
    expect(archiveNameFromUrl(`https://example.test/${'a'.repeat(125)}.zip`, FALLBACK)).toBe(FALLBACK)
    expect(archiveNameFromUrl(`https://example.test/${'a'.repeat(124)}.zip`, FALLBACK)).toBe(
      `${'a'.repeat(124)}.zip`
    )
  })

  it('planRuntimeDownload guards the archive path like extract_to (a hostile fallback cannot escape either)', () => {
    const root = tempDir('hilbertraum-rt-')
    const build = {
      os: 'win' as const,
      arch: 'x64',
      backend: 'cpu',
      url: 'https://example.test/dl/',
      sha256: 'x',
      extractTo: 'runtime/llama.cpp/win'
    }
    // The fallback embeds the manifest's `version`, which is attacker-writable as well.
    expect(() => planRuntimeDownload(root, build, '../../../../x')).toThrow(/escapes the drive root/)
    const plan = planRuntimeDownload(root, build, 'b1')
    expect(plan.zipDest).toBe(join(root, 'runtime', 'llama.cpp', 'win', 'llama-server-b1-win-x64.zip'))
  })
})
