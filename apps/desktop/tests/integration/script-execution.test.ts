import { describe, it, expect, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { validateManifest, type ModelManifest } from '../../src/shared/manifest'
import { validateRuntimeSources } from '../../src/shared/runtime-sources'
import { readRuntimeMarkerState, runtimeMarkerPath, writeRuntimeMarker } from '../../src/main/services/assets'
import { assertCommercialDrive, DRIVE_LICENSE_ARTIFACTS } from '../../src/main/services/commercial-drive'
import { buildChecksumsJson, buildPolicyJson, DRIVE_LAYOUT_DIRS, type ChecksumsJson } from '../../src/main/services/drive'
import { discoverManifests, setManifestAppVersion } from '../../src/main/services/models'
import { makeZip } from '../helpers/archives'
import { DESKTOP_ROOT, REPO_ROOT, repoText } from '../helpers/repo-files'
import { SCRIPT_LEGS, downloadEnv, isolatedScripts, outputOf, scriptRoot } from '../helpers/script-legs'
import { sha256, writeDriveFile } from '../helpers/manifest-fixtures'
import { MARKER_GOLDENS, MARKER_ROWS, markerBytes, type MarkerFamily } from '../helpers/fetch-runtime-markers'
import { testBudgetMs } from '../helpers/hang-budget'
import { canMakeUnreadable, makeUnreadable } from '../helpers/unreadable-dir'
import { buildGateTool, defaultFiles, makeKitRelease, peStandIn, placeGateTool } from '../helpers/kit-release'
import { makeBundleSigner } from '../helpers/update-bundles'

// Executes the drive-builder scripts (#233, #234) — unlike script-drift.test.ts, which is
// text-only by charter. Every case is OFFLINE and deterministic: the fetch cases stop before
// any download (a dry run, a placeholder hash refused, or the install skipped), the builder
// cases run only its verify-only gate or its up-front refusal, and prepare-drive runs without
// its assets flag, so it fetches nothing. The .ps1 leg runs on Windows, the .sh leg elsewhere
// (CI runs `npm test` on both). The prepare-drive and builder rows run on a `scriptRoot()`, whose
// name holds a space and a `[` (#767). The dry pipelines that reach the child scripts live in
// script-orchestration.test.ts.

const GATE_TOOL = join(REPO_ROOT, 'apps', 'desktop', 'out', 'tools', 'assert-commercial-drive.mjs')
const toolBuilt = existsSync(GATE_TOOL)
if (!toolBuilt) {
  console.warn(`script-execution: ${GATE_TOOL} is not built (run \`npm run build\`) — the gate cases are skipped`)
}

const PLACEHOLDER = 'REPLACE_WITH_REAL_HASH'
const REAL_SHA = 'a'.repeat(64)
/** #1028: a raw control byte and a NUL byte, for the markers the app refuses. */
const CTRL = String.fromCharCode(1)
const NUL = String.fromCharCode(0)
/** #1028 final review: a C1 control (U+0085), and a UTF-8 locale this runner has (Ubuntu ships C.UTF-8; macOS and Git Bash en_US.UTF-8). */
const C1 = String.fromCharCode(0x85)
const UTF8_LOCALE = process.platform === 'linux' ? 'C.UTF-8' : 'en_US.UTF-8'

/** A Kit's support end five years ahead (W-17): a builder run without the verify-only flag needs one (T3.3b). */
const SUPPORT_END = `${new Date().getUTCFullYear() + 5}-06`

// The F-13 golden (tests/fixtures/readers/f13-drive-release/): T3.3a's tree and the record the helper writes for it,
// T3.3b's stamp bytes. prepare-drive calls the same helper as the Kit builders, so on every leg its twin over that tree
// must leave exactly the golden record (06 T3.3a: "each CI leg's builder twin produces that same file").
type F13Part = { text: string } | { base64: string }
const F13_DIR = join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'f13-drive-release')
const F13 = JSON.parse(readFileSync(join(F13_DIR, 'vectors.json'), 'utf8')) as {
  tree: { files: Record<string, string> }
  writes: { vectors: Array<{ id: string; stdout?: string; existing?: F13Part[]; append?: string }> }
}
const F13_RECORD = readFileSync(join(F13_DIR, 'expected-record.json'))
const F13_STAMP = (JSON.parse(readFileSync(join(F13_DIR, 'kit-support.json'), 'utf8')) as { builder: { text: string } }).builder.text
const f13Write = (id: string) => F13.writes.vectors.find((v) => v.id === id)!
const f13Bytes = (parts: F13Part[]): Buffer => Buffer.concat(parts.map((p) => ('text' in p ? Buffer.from(p.text, 'utf8') : Buffer.from(p.base64, 'base64'))))

const NODE_NAMES = ['node', 'node.exe', 'node.cmd', 'node.bat']
const pathKey = Object.keys(process.env).find((k) => /^path$/i.test(k)) ?? 'PATH'
/** This PATH without node: a Windows folder holding it is dropped, a POSIX one is mirrored without it (it holds the tools
 *  the scripts need too). */
function pathWithoutNode(): string {
  const dirs: string[] = []
  for (const dir of (process.env[pathKey] ?? '').split(delimiter)) {
    if (!dir) continue
    if (!NODE_NAMES.some((n) => existsSync(join(dir, n)))) dirs.push(dir)
    else if (process.platform !== 'win32') {
      const mirror = mkdtempSync(join(tmpdir(), 'hilbertraum-path-'))
      for (const name of readdirSync(dir)) if (!NODE_NAMES.includes(name)) symlinkSync(join(dir, name), join(mirror, name))
      dirs.push(mirror)
    }
  }
  return dirs.join(delimiter)
}

/** A PATH whose first folder holds a stub node that writes `lines` to stderr and exits `code`, then this PATH without node:
 *  a node.cmd for the .ps1 leg, a sh script for the .sh leg. No line holds a character cmd or sh reads specially. */
function stubNodePath(ext: 'ps1' | 'sh', lines: string[], code: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-script-stub-node-'))
  if (ext === 'ps1') writeFileSync(join(dir, 'node.cmd'), ['@echo off', ...lines.map((l) => `>&2 echo ${l}`), `exit /b ${code}`, ''].join('\r\n'))
  else writeFileSync(join(dir, 'node'), ['#!/bin/sh', ...lines.map((l) => `echo "${l}" >&2`), `exit ${code}`, ''].join('\n'), { mode: 0o755 })
  return `${dir}${delimiter}${pathWithoutNode()}`
}

/** A runtime-sources.yaml whose sha256 fields are all `sha`; URLs on a reserved TLD. */
function runtimeSourcesYaml(sha: string): string {
  return [
    'llama_cpp:',
    '  version: b9585',
    '  builds:',
    '    - os: win',
    '      arch: x64',
    '      backend: vulkan',
    '      url: https://example.invalid/llama-b9585-bin-win-vulkan-x64.zip',
    `      sha256: ${sha}`,
    '      extract_to: runtime/llama.cpp/win',
    '    - os: linux',
    '      arch: x64',
    '      backend: vulkan',
    '      url: https://example.invalid/llama-b9585-bin-ubuntu-vulkan-x64.tar.gz',
    `      sha256: ${sha}`,
    '      extract_to: runtime/llama.cpp/linux',
    '    - os: win',
    '      arch: x64',
    '      backend: cpu',
    '      url: https://example.invalid/llama-b9585-bin-win-cpu-x64.zip',
    `      sha256: ${sha}`,
    '      extract_to: runtime/llama.cpp/win/cpu',
    '    - os: mac',
    '      arch: arm64',
    '      backend: metal',
    '      url: https://example.invalid/llama-b9585-bin-macos-arm64.tar.gz',
    `      sha256: ${sha}`,
    '      extract_to: runtime/llama.cpp/mac',
    '    - os: linux',
    '      arch: x64',
    '      backend: cpu',
    '      url: https://example.invalid/llama-b9585-bin-ubuntu-x64.tar.gz',
    `      sha256: ${sha}`,
    '      extract_to: runtime/llama.cpp/linux/cpu',
    'kiwix_tools:',
    "  version: '3.8.1'",
    '  optional: true',
    '  executables: [kiwix-serve, kiwix-manage, kiwix-search]',
    '  builds:',
    '    - os: win',
    '      arch: x64',
    '      backend: cpu',
    '      url: https://example.invalid/kiwix-tools_win-x86_64-3.8.1.zip',
    `      sha256: ${sha}`,
    '      extract_to: runtime/kiwix-tools/win',
    '      runtime_files: [icudt74.dll, icuin74.dll, icuio74.dll, icutu74.dll, icuuc74.dll]',
    '    - os: mac',
    '      arch: arm64',
    '      backend: cpu',
    '      url: https://example.invalid/kiwix-tools_macos-arm64-3.8.1.tar.gz',
    `      sha256: ${sha}`,
    '      extract_to: runtime/kiwix-tools/mac',
    '    - os: mac',
    '      arch: x64',
    '      backend: cpu',
    '      url: https://example.invalid/kiwix-tools_macos-x86_64-3.8.1.tar.gz',
    `      sha256: ${sha}`,
    '      extract_to: runtime/kiwix-tools/mac',
    '    - os: linux',
    '      arch: x64',
    '      backend: cpu',
    '      url: https://example.invalid/kiwix-tools_linux-x86_64-3.8.1.tar.gz',
    `      sha256: ${sha}`,
    '      extract_to: runtime/kiwix-tools/linux',
    'ocr:',
    '  version: 4.0.0_best_int',
    '  files:',
    '    - lang: deu',
    '      url: https://example.invalid/deu.traineddata.gz',
    `      sha256: ${sha}`,
    '      dest: ocr/deu.traineddata.gz',
    ''
  ].join('\n')
}

/** A bracketed drive root (#767) whose runtime-sources.yaml is `runtimeSourcesYaml(sha)`, edited. */
function scratchTarget(sha: string, edit: (yaml: string) => string = (y) => y): string {
  const root = scriptRoot('script-exec-')
  mkdirSync(join(root, 'model-manifests'), { recursive: true })
  writeFileSync(join(root, 'model-manifests', 'runtime-sources.yaml'), edit(runtimeSourcesYaml(sha)))
  return root
}

/** A win vulkan install: binary + marker (hashless unless `withHash`). */
function installWinBuild(root: string, withHash: boolean): void {
  const dir = join(root, 'runtime', 'llama.cpp', 'win')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'llama-server.exe'), 'fake-binary')
  const marker: Record<string, unknown> = { version: 'b9585', backend: 'vulkan', os: 'win', arch: 'x64' }
  if (withHash) marker.binaries = { 'llama-server.exe': REAL_SHA }
  writeFileSync(join(dir, '.hilbertraum-runtime.json'), JSON.stringify(marker))
}

// Hand-written key order on purpose: this is what the scripts' flat parsers read.
const manifestYaml = (fields: { id: string; localPath: string; sha256: string; status?: string }, extra: string[] = []): string =>
  [
    `id: ${fields.id}`,
    `display_name: ${fields.id}`,
    'family: shard-test',
    'role: chat',
    'format: gguf',
    'runtime: llama_cpp',
    'license: test',
    'size_on_disk_gb: 0.000001',
    'recommended_min_ram_gb: 1',
    'recommended_ram_gb: 1',
    'recommended_context_tokens: 2048',
    `local_path: ${fields.localPath}`,
    `sha256: ${fields.sha256}`,
    'license_review:',
    `  status: ${fields.status ?? 'approved'}`,
    '  reviewed_by: test',
    "  reviewed_at: '2026-09-07'",
    '  notes: test fixture',
    ...extra,
    ''
  ].join('\n')

/** The `extra` line that puts a manifest in the Kit's bundled set (#766). */
const BUNDLED = 'bundled_on_preconfigured_drive: true'

const APP_VERSION = (JSON.parse(repoText('apps', 'desktop', 'package.json')) as { version: string }).version
const SELLABLE_BUILDS = [
  { family: 'llama_cpp', version: 'b9585', os: 'win', arch: 'x64', backend: 'vulkan', dir: 'runtime/llama.cpp/win', bin: 'llama-server.exe' },
  { family: 'llama_cpp', version: 'b9585', os: 'win', arch: 'x64', backend: 'cpu', dir: 'runtime/llama.cpp/win/cpu', bin: 'llama-server.exe' },
  { family: 'llama_cpp', version: 'b9585', os: 'mac', arch: 'arm64', backend: 'metal', dir: 'runtime/llama.cpp/mac', bin: 'llama-server' },
  { family: 'llama_cpp', version: 'b9585', os: 'linux', arch: 'x64', backend: 'vulkan', dir: 'runtime/llama.cpp/linux', bin: 'llama-server' },
  { family: 'llama_cpp', version: 'b9585', os: 'linux', arch: 'x64', backend: 'cpu', dir: 'runtime/llama.cpp/linux/cpu', bin: 'llama-server' },
  { family: 'whisper_cpp', version: 'v1.8.6', os: 'win', arch: 'x64', backend: 'cpu', dir: 'runtime/whisper.cpp/win', bin: 'whisper-cli.exe' },
  // T5.14: the builders' pre-flight checks the macOS and Linux voice engines too (every Kit carries all three).
  { family: 'whisper_cpp', version: 'v1.8.6', os: 'mac', arch: 'arm64', backend: 'cpu', dir: 'runtime/whisper.cpp/mac', bin: 'whisper-cli' },
  { family: 'whisper_cpp', version: 'v1.8.6', os: 'linux', arch: 'x64', backend: 'cpu', dir: 'runtime/whisper.cpp/linux', bin: 'whisper-cli' }
]

/** The runtime-sources.yaml of `sellableDrive()`: the two required families' builds of SELLABLE_BUILDS, no ocr: block. */
const SELLABLE_YAML = ((): string => {
  const yaml: string[] = []
  for (const family of ['llama_cpp', 'whisper_cpp']) {
    const builds = SELLABLE_BUILDS.filter((b) => b.family === family)
    yaml.push(`${family}:`, `  version: ${builds[0].version}`, '  builds:')
    for (const b of builds) {
      yaml.push(
        `    - os: ${b.os}`,
        `      arch: ${b.arch}`,
        `      backend: ${b.backend}`,
        `      url: https://example.invalid/${family}-${b.os}-${b.backend}.zip`,
        `      sha256: ${REAL_SHA}`,
        `      extract_to: ${b.dir}`
      )
    }
  }
  return `${yaml.join('\n')}\n`
})()

/** The root files of `sellableDrive()` that a release lists (T5.10): a timestamped PE stand-in as the Windows app, its
 *  start file and READ ME FIRST.txt. */
const SELLABLE_EXE = peStandIn()
const SELLABLE_READ_ME = 'Read me first.\r\n'

/**
 * The model manifest and the app skill of `sellableDrive()`: the files the test gate tool carries as its checkout's
 * (T8.9, W-33's M2 half; `testGateTool`), which the real tool, carrying the checkout's own, refuses.
 */
const SELLABLE_COPIES = {
  manifests: {
    'model-manifests/drive-model.yaml': manifestYaml({ id: 'drive-model', localPath: 'models/chat/drive-model.gguf', sha256: sha256('weight bytes') }, [BUNDLED])
  },
  appSkills: { 'app-skills/demo/SKILL.md': '---\nid: demo\n---\n' }
}

/** A drive that passes every check for win-x64, with one bundled weight and no ocr: block, so a row can flip one input. */
function sellableDrive(): string {
  const root = scriptRoot('script-sellable-')
  writeDriveFile(root, 'model-manifests/runtime-sources.yaml', SELLABLE_YAML)
  for (const b of SELLABLE_BUILDS) {
    const hash = writeDriveFile(root, `${b.dir}/${b.bin}`, `${b.dir} binary`)
    writeDriveFile(
      root,
      `${b.dir}/.hilbertraum-runtime.json`,
      JSON.stringify({ version: b.version, backend: b.backend, os: b.os, arch: b.arch, binaries: { [b.bin]: hash } })
    )
  }
  writeDriveFile(root, 'models/chat/drive-model.gguf', 'weight bytes')
  for (const [rel, text] of Object.entries({ ...SELLABLE_COPIES.manifests, ...SELLABLE_COPIES.appSkills })) writeDriveFile(root, rel, text)
  // A real drive keeps its manifests in per-role folders, and a folder is what a manifest walk must skip.
  mkdirSync(join(root, 'model-manifests', 'vision'))
  // The Kit's policy (the updates key) and the two files the Kit builder writes last (T3.3b Q-b, T3.8): the release
  // record naming the one app's version and the support end in the builder's bytes (the F-13 golden's).
  writeDriveFile(root, 'config/policy.json', JSON.stringify(buildPolicyJson({ kit: true }), null, 2))
  writeDriveFile(root, 'config/drive-release.json', `${JSON.stringify({ format: 1, app_version: APP_VERSION }, null, 2)}\n`)
  writeDriveFile(root, 'config/kit-support.txt', F13_STAMP)
  mkdirSync(join(root, 'user-skills'))
  // The folders a Kit build lays out empty, and the ones the app creates on first use and may leave empty (#893).
  for (const dir of ['workspace/documents', 'workspace/images', 'workspace/zim-transient', 'logs']) {
    mkdirSync(join(root, ...dir.split('/')), { recursive: true })
  }
  for (const name of DRIVE_LICENSE_ARTIFACTS) writeDriveFile(root, name, name)
  writeFileSync(join(root, `HilbertRaum-${APP_VERSION}-portable.exe`), SELLABLE_EXE)
  writeDriveFile(root, 'Start HilbertRaum.cmd', 'launcher')
  writeDriveFile(root, 'READ ME FIRST.txt', SELLABLE_READ_ME)
  return root
}

/**
 * T5.10 (W-33's envelope half; docs/app-updates.md §9.5; the T5.10 sheet decisions D1, D9). The real gate tool (out/tools)
 * embeds the checkout's key set and definitions, and no test can sign with a production key, so on a test drive it fails
 * exactly the checks that bind a drive to its release and to the checkout: the envelope, the release files that depend on
 * it, and the definitions (a test drive's yaml is no checkout's); since T8.9 (W-33's M2 half) also the app skills and the
 * manifests, which the tool carries from the checkout too (a test drive's are `SELLABLE_COPIES`), in the checks' order.
 * That holds before the key ceremony (an empty set) and after it, so a row that reached SELLABLE through the real tool now
 * holds this, and that the native pre-flight found nothing. The positive (SELLABLE) runs through a gate tool of this tree
 * that trusts a test key and carries `SELLABLE_COPIES` (`testGateTool`). The version check passes: the rows declare
 * apps/desktop/package.json's version, the one the real tool carries.
 */
const RELEASE_BOUND_CHECKS = ['appSkillsPresent', 'releaseEnvelopeVerified', 'releaseFilesMatch', 'kitDefinitionsMatch', 'kitManifestsMatch']
/** The checks a gate run printed as FAIL, in its order (the tool's `  FAIL <name>` lines). */
const failingChecks = (out: string): string[] => [...out.matchAll(/^ {2}FAIL (\w+)\r?$/gm)].map((m) => m[1]!)
/** The builder's own NOT SELLABLE list (four spaces; the tool's own list has two). */
const nativeProblems = (out: string): string[] => out.split(/\r?\n/).filter((l) => l.startsWith('    - '))

/** The signer the test gate tool trusts, and the release of `sellableDrive()`'s root files it signs (T5.10, D1). */
const TEST_SIGNER = makeBundleSigner()
const SELLABLE_DEFINITIONS = { runtimeSources: Buffer.from(SELLABLE_YAML), driveNotices: Buffer.from('DRIVE-NOTICES.md') }
const SELLABLE_RELEASE = makeKitRelease({
  version: APP_VERSION,
  definitions: SELLABLE_DEFINITIONS,
  // SELLABLE_YAML's engine pins (SELLABLE_BUILDS), as the payload names them (record §2.4 `engines`; T5.10 review M-2).
  engines: { llama_cpp: 'b9585', whisper_cpp: 'v1.8.6' },
  copies: SELLABLE_COPIES,
  signer: TEST_SIGNER,
  files: { ...defaultFiles(), apps: { ...defaultFiles().apps, 'win-x64': SELLABLE_EXE }, readMe: Buffer.from(SELLABLE_READ_ME) }
})
let testTool: Promise<string> | undefined
/** This tree's gate tool, built once per file, trusting TEST_SIGNER and carrying `sellableDrive()`'s definitions and
 *  (T8.9) its manifest, its app skill and APP_VERSION. */
const testGateTool = (): Promise<string> =>
  (testTool ??= buildGateTool({ signers: [TEST_SIGNER], definitions: SELLABLE_DEFINITIONS, copies: SELLABLE_RELEASE.copies }))

/** Rewrites one key of the drive's policy, as a drive owner or a stale build would leave it. */
function patchPolicy(root: string, section: string, key: string, value: boolean): void {
  const file = join(root, 'config', 'policy.json')
  const policy = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Record<string, unknown>>
  policy[section][key] = value
  writeFileSync(file, JSON.stringify(policy, null, 2))
}

/** OCR files whose bytes are their own language code, each pinned to that real hash. */
const ocrFilesBlock = (langs: string[]): string =>
  [
    'ocr:',
    '  version: 4.0.0_best_int',
    '  files:',
    ...langs.flatMap((lang) => [
      `    - lang: ${lang}`,
      `      url: https://example.invalid/${lang}.traineddata.gz`,
      `      sha256: ${sha256(lang)}`,
      `      dest: ocr/${lang}.traineddata.gz`
    ]),
    ''
  ].join('\n')

/** One OCR file. It stays the last block of the yaml, as it is in the committed one. */
const ocrBlock = (sha: string): string =>
  [
    'ocr:',
    '  version: 4.0.0_best_int',
    '  files:',
    '    - lang: deu',
    '      url: https://example.invalid/deu.traineddata.gz',
    `      sha256: ${sha}`,
    '      dest: ocr/deu.traineddata.gz',
    ''
  ].join('\n')

const downloadLines = (name: string, sha: string, withdrawn?: string): string[] => [
  'download:',
  `  url: https://example.invalid/${name}`,
  `  sha256: ${sha}`,
  '  size_bytes: 9',
  '  license_url: https://example.invalid/LICENSE',
  ...(withdrawn ? [`  withdrawn: "${withdrawn}"`] : [])
]

const fetchable = (id: string, o: { sha?: string; status?: string; withdrawn?: string; extra?: string[] } = {}): string =>
  manifestYaml({ id, localPath: `models/chat/${id}.gguf`, sha256: o.sha ?? REAL_SHA, status: o.status }, [
    ...downloadLines(`${id}.gguf`, o.sha ?? REAL_SHA, o.withdrawn),
    ...(o.extra ?? [])
  ])

const MMPROJ_LINES = [
  'mmproj:',
  '  local_path: models/vision/v2-mm.gguf',
  `  sha256: ${REAL_SHA}`,
  '  download:',
  '    url: https://example.invalid/v2-mm.gguf',
  `    sha256: ${REAL_SHA}`
]
const FILES_LINES = [
  'files:',
  '  - local_path: models/chat/s-2.gguf',
  `    sha256: ${REAL_SHA}`,
  '    download:',
  '      url: https://example.invalid/s-2.gguf',
  `      sha256: ${REAL_SHA}`,
  '      size_bytes: 9'
]

/** A model with no top-level `download` block. */
const sourceless = (id: string, extra: string[] = []): string =>
  manifestYaml({ id, localPath: `models/chat/${id}.gguf`, sha256: REAL_SHA }, extra)

function modelsTarget(manifests: string[], driveFiles: Record<string, string> = {}): string {
  const root = scriptRoot('script-models-')
  mkdirSync(join(root, 'model-manifests'), { recursive: true })
  manifests.forEach((y, i) => writeFileSync(join(root, 'model-manifests', `m${i}.yaml`), y))
  for (const [rel, content] of Object.entries(driveFiles)) writeDriveFile(root, rel, content)
  return root
}

const KIWIX_WIN = ['kiwix-serve.exe', 'kiwix-manage.exe', 'kiwix-search.exe', 'icudt74.dll', 'icuin74.dll', 'icuio74.dll', 'icutu74.dll', 'icuuc74.dll']

/** A kiwix_tools install: `present` on disk, `hashed` recorded in its marker. */
function installKiwixWin(root: string, present: readonly string[], hashed: readonly string[]): void {
  const dir = join(root, 'runtime', 'kiwix-tools', 'win')
  mkdirSync(dir, { recursive: true })
  for (const name of present) writeFileSync(join(dir, name), 'fake')
  const binaries = Object.fromEntries(hashed.map((n) => [n, REAL_SHA]))
  writeFileSync(
    join(dir, '.hilbertraum-runtime.json'),
    JSON.stringify({ version: '3.8.1', backend: 'cpu', os: 'win', arch: 'x64', binaries })
  )
}

// App-update wave T2.10 (W-62 (b)): the model scripts skip a manifest their checkout's app cannot use. The version they
// compare with is the checkout's apps/desktop/package.json, so a copy of scripts/ with a package.json of its own beside it
// runs the rule at any version, and a copy with none is an app that does not know its version.
function scriptsAt(version: string): string {
  const dir = isolatedScripts()
  if (version !== '') writeDriveFile(dirname(dir), 'apps/desktop/package.json', `${JSON.stringify({ name: '@hilbertraum/desktop', version }, null, 2)}\n`)
  return dir
}

/** The F-23 golden manifests and, per app version, what both twins of the model scripts do with each file (`scripts`). */
const F23_SET = join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'f23-manifests')
const F23 = JSON.parse(readFileSync(join(F23_SET, 'verdicts.json'), 'utf8')) as {
  appVersion: string
  appVersions: string[]
  single: { dir: string; files: Array<{ file: string; id?: string; scripts?: Record<string, 'use' | 'skip'> }> }
  /** Round 2: CRLF and byte-order-mark manifests, held as base64 and written into the drive with the single set. */
  escaped: Array<{ file: string; base64: string; id: string; scripts: Record<string, 'use' | 'skip'> }>
}
/** The files the scripts judge: every manifest of the set with an id and a verdict for them. */
const F23_JUDGED = [...F23.single.files, ...F23.escaped].filter((x) => x.id !== undefined && x.scripts !== undefined) as Array<{
  file: string
  id: string
  scripts: Record<string, 'use' | 'skip'>
}>
/** A drive whose model-manifests/ holds the whole single set, the files that are no manifest included. */
function f23Drive(): string {
  const root = scriptRoot('script-f23-')
  mkdirSync(join(root, 'model-manifests'))
  for (const x of F23.single.files) copyFileSync(join(F23_SET, F23.single.dir, x.file), join(root, 'model-manifests', x.file))
  for (const x of F23.escaped) writeFileSync(join(root, 'model-manifests', x.file), Buffer.from(x.base64, 'base64'))
  return root
}
/** The one line a twin prints for a manifest it skips. */
const SKIP_LINE = (id: string): string => `SKIP   ${id}: needs a newer HilbertRaum`
/** About forty manifests per run: a few seconds on PowerShell and Linux, far longer under Git Bash, where a fork is dear. */
const GOLDEN_RUN_MS = testBudgetMs(240_000)
const GOLDEN_TEST_MS = testBudgetMs(300_000)

// A shell + a node child per case: well under a second on Linux, several seconds under
// PowerShell or Git Bash on a loaded Windows runner — give every case in this file real headroom.
const CASE_TIMEOUT_MS = testBudgetMs(90_000)
vi.setConfig({ testTimeout: CASE_TIMEOUT_MS })

// `toolBuilt` skips every gate row below, so a build that stops writing the tool must not read as a pass.
it.runIf(process.env.CI)('the canonical gate tool is built on CI, so a skipped gate row is never a pass', () => {
  expect(existsSync(GATE_TOOL)).toBe(true)
})

// CI only: a desk Mac may well have a newer bash first on PATH, and nothing is wrong with that.
it.runIf(process.env.CI && process.platform === 'darwin')('bash on PATH is the stock 3.2 the sh leg claims to run under (#753)', () => {
  expect(spawnSync('bash', ['--version'], { encoding: 'utf8' }).stdout).toMatch(/^GNU bash, version 3\.2\./)
})

// The gate tool's own command line (#769): the builders call it with three flags, a maintainer by hand with any.
describe.skipIf(!toolBuilt)('assert-commercial-drive command line', () => {
  const gate = (args: string[]) => spawnSync(process.execPath, [GATE_TOOL, ...args], { encoding: 'utf8', timeout: testBudgetMs(60_000) })
  const declared = (root: string, platforms = 'win-x64'): string[] => ['--target', root, '--platforms', platforms, '--app-version', APP_VERSION]

  it.each<[string, () => string[], string]>([
    ['no argument', () => [], '--target is required'],
    ['an unknown argument', () => ['--bogus'], 'unknown argument: --bogus'],
    ['--target with no value', () => ['--target'], '--target needs a value'],
    // It reached the gate, which came back NOT SELLABLE (exit 1) for a drive that is fine.
    ['an unknown platform', () => declared(sellableDrive(), 'win-x64,win-arm64'), 'unknown platform "win-arm64"']
  ])('%s is a usage error: exit 2, the cause and the usage on stderr', (_title, args, cause) => {
    const r = gate(args())
    expect(r.status, outputOf(r)).toBe(2)
    expect(r.stderr).toContain(cause)
    expect(r.stderr).toContain('usage: node assert-commercial-drive.mjs')
    expect(r.stdout).toBe('')
  })

  it.each(['-h', '--help'])('%s prints the usage on stdout and exits 0', (help) => {
    const r = gate([help])
    expect(r.status, outputOf(r)).toBe(0)
    expect(r.stdout).toContain('usage: node assert-commercial-drive.mjs')
    expect(r.stderr).toBe('')
  })

  // #847: a Kit is built with its own app version, so a manifest for a newer HilbertRaum on it is always a defect, and
  // discovery no longer reports one as invalid (it is listed, not dropped): the gate counts it on its own, by name.
  it.each<[string, (yaml: string) => string, string]>([
    ['a role the app does not know', (y) => y.replace('role: chat', 'role: hologram'), 'role "hologram"'],
    ['a min_app_version above the app the Kit ships', (y) => `${y}min_app_version: 99.0.0\n`, 'min_app_version 99.0.0']
  ])('a manifest for a newer HilbertRaum makes the drive NOT SELLABLE: %s (#847)', (_title, edit, named) => {
    const root = sellableDrive()
    writeDriveFile(
      root,
      'model-manifests/future.yaml',
      edit(manifestYaml({ id: 'future', localPath: 'models/chat/future.gguf', sha256: REAL_SHA }))
    )
    const r = gate(declared(root))
    expect(r.status, outputOf(r)).toBe(1)
    expect(r.stdout).toContain('NOT SELLABLE')
    expect(r.stdout).toContain(named)
  })

  // T5.10 (D9): through the real tool only the release-bound checks fail on a test drive; the row's point stays that the
  // manifest is not counted. _Was:_ exit 0 and SELLABLE.
  it('a min_app_version the Kit app meets is judged against --app-version: no line for it, only the release-bound checks fail (#847; T5.10)', () => {
    const root = sellableDrive()
    writeDriveFile(
      root,
      'model-manifests/future.yaml',
      `${manifestYaml({ id: 'future', localPath: 'models/chat/future.gguf', sha256: REAL_SHA })}min_app_version: ${APP_VERSION}\n`
    )
    const r = gate(declared(root))
    expect(r.status, outputOf(r)).toBe(1)
    expect(failingChecks(r.stdout), outputOf(r)).toEqual(RELEASE_BOUND_CHECKS)
    expect(r.stdout).not.toContain('model manifest for a newer HilbertRaum')
  })

  // #767: verifying a weight logs a line through console.log, and it landed on stdout ahead of the object. T5.10 (D9):
  // the verdict through the real tool fails the release-bound checks alone. _Was:_ exit 0, ok, no problem, every check true.
  it('--json keeps stdout to the one verdict object while a weight is hashed', async () => {
    const root = sellableDrive()
    const r = gate([...declared(root), '--json'])
    expect(r.status, outputOf(r)).toBe(1)
    expect(r.stderr).toContain('Model checksum hashed')
    const lines = r.stdout.trim().split(/\r?\n/)
    expect(lines).toHaveLength(1)
    const verdict = JSON.parse(lines[0]) as { ok: boolean; problems: string[]; checks: Record<string, boolean> }
    expect(Object.keys(verdict).sort()).toEqual(['checks', 'ok', 'problems'])
    expect(verdict.ok).toBe(false)
    expect(verdict.problems.length).toBeGreaterThan(0)
    const inProcess = await assertCommercialDrive(root, [], null, null, null)
    expect(Object.keys(verdict.checks)).toEqual(Object.keys(inProcess.checks))
    expect(Object.entries(verdict.checks).flatMap(([name, ok]) => (ok ? [] : [name]))).toEqual(RELEASE_BOUND_CHECKS)
  })

  // T5.10: the release envelope's flag. A value is needed; the flag twice is a usage error (two envelopes: which release?).
  it.each<[string, () => string[], string]>([
    ['--release-envelope with no value', () => [...declared(scriptRoot('script-gate-noenv-')), '--release-envelope'], '--release-envelope needs a value'],
    [
      '--release-envelope given twice',
      () => [...declared(scriptRoot('script-gate-twoenv-')), '--release-envelope', 'a.dsse.json', '--release-envelope', 'b.dsse.json'],
      '--release-envelope given more than once'
    ]
  ])('%s is a usage error: exit 2, the cause and the usage on stderr (T5.10)', (_title, args, cause) => {
    const r = gate(args())
    expect(r.status, outputOf(r)).toBe(2)
    expect(r.stderr).toContain(cause)
    expect(r.stderr).toContain('[--release-envelope <hilbertraum-release.dsse.json>]')
    expect(r.stdout).toBe('')
  })
})

// T5.10 (D1, D6): this tree's gate tool, trusting a test key. Its summary names the embedded keys (count, each id's first
// 8 hex digits), so the operator sees which set judged; on an empty target it is NOT SELLABLE (exit 1).
describe('assert-commercial-drive built from this tree with a test key (T5.10, D1)', () => {
  it('names the embedded keys in its summary', async () => {
    const tool = await testGateTool()
    const r = spawnSync(process.execPath, [tool, '--target', scriptRoot('script-gate-keys-'), '--platforms', 'win-x64', '--app-version', APP_VERSION], {
      encoding: 'utf8',
      timeout: testBudgetMs(60_000)
    })
    expect(r.status, outputOf(r)).toBe(1)
    expect(r.stdout).toContain(`  release keys: 1 embedded (${TEST_SIGNER.id.slice(0, 8)})`)
    expect(r.stdout).toContain('NOT SELLABLE')
  })
})

// A name is bytes. BSD tr (macOS) refuses a sequence that is not valid UTF-8 in a UTF-8 locale ("Illegal byte sequence"), and
// under `set -euo pipefail` that ended the gate with no verdict. GNU tr never refuses, so this stand-in plays BSD tr: first on
// PATH it exits 1 on a non-UTF-8 name unless the locale is C. Whether a Mac can hold such a name at all (APFS refuses it) is owed by hand; the
// darwin row below pins what the real tr does with the byte.
const BSD_TR_STAND_IN = [
  '#!/bin/bash',
  'loc="${LC_ALL:-${LC_CTYPE:-${LANG:-}}}"',
  'input="$(cat; echo x)"; input="${input%x}"',
  'case "$loc" in',
  "  C|POSIX|'') ;;",
  '  *) if ! printf \'%s\' "$input" | iconv -f UTF-8 -t UTF-8 >/dev/null 2>&1; then echo "tr: Illegal byte sequence" >&2; exit 1; fi ;;',
  'esac',
  "printf '%s' \"$input\" | /usr/bin/tr \"$@\"",
  ''
].join('\n')

// The premise of the row below, on the real BSD tr: under LC_ALL=C a byte that is not UTF-8 passes through and the exit
// code is 0 (the fix relies on it). od's field width differs between BSD and GNU, so the hex bytes are normalised.
it.skipIf(process.platform !== 'darwin')('the real tr passes a non-UTF-8 byte under LC_ALL=C (#919 premise)', () => {
  const r = spawnSync('bash', ['-c', `set -o pipefail; printf '\\377x' | LC_ALL=C tr '[:upper:]' '[:lower:]' | od -An -tx1`], { encoding: 'utf8' })
  expect(r.status, outputOf(r)).toBe(0)
  expect(r.stdout.trim().split(/\s+/).join(' ')).toBe('ff 78')
})

for (const leg of SCRIPT_LEGS) {
  describe.skipIf(leg.skip)(`script execution — ${leg.name}`, () => {
    const builder = `build-commercial-drive.${leg.ext}`
    const fetcher = `fetch-runtime.${leg.ext}`
    const f = leg.flag

    // The drive's policy is the drive owner's to edit, so a re-run must leave it alone unless told
    // otherwise. build-commercial-drive passes the flag on purpose; every other caller must not need to.
    describe('prepare-drive keeps an existing config', () => {
      it('skips an edited config file on a re-run and rewrites it only with the force flag', () => {
        const preparer = `prepare-drive.${leg.ext}`
        const root = scriptRoot('script-prep-')
        const configFile = (name: string): string => join(root, 'config', name)
        const first = leg.run(preparer, [f('Target'), root])
        expect(first.status, outputOf(first)).toBe(0)
        const files = ['drive.json', 'policy.json']
        for (const name of files) writeFileSync(configFile(name), '{"edited":true}')

        const again = leg.run(preparer, [f('Target'), root])
        expect(again.status, outputOf(again)).toBe(0)
        for (const name of files) {
          expect(readFileSync(configFile(name), 'utf8')).toBe('{"edited":true}')
          expect(outputOf(again)).toContain(`skip config/${name}`)
        }

        const forced = leg.run(preparer, [f('Target'), root, f('Force')])
        expect(forced.status, outputOf(forced)).toBe(0)
        expect(JSON.parse(readFileSync(configFile('drive.json'), 'utf8')).product).toBe('HilbertRaum')
        expect(JSON.parse(readFileSync(configFile('policy.json'), 'utf8')).workspace.encryption_required).toBe(true)
      })

      // S-7 (P11a stage A; docs/app-updates.md §9.5, the S-7 row): a dry run names each config file the real run would skip
      // with the real run's own line, by the real run's own test (it exists, and no force flag), else `+ config/<name>`;
      // it writes nothing either way. The lines are the record's, word for word.
      it('a dry run prints the real run’s skip line for an existing config file, + for one it would write, and writes nothing (S-7)', () => {
        const preparer = `prepare-drive.${leg.ext}`
        const root = scriptRoot('script-prep-dry-skip-')
        const force = leg.ext === 'ps1' ? '-Force' : '--force'
        const skip = (name: string): string => `  skip config/${name} (exists; use ${force} to overwrite)`
        const plus = (name: string): string => `  + config/${name}`
        /** Every file under the drive root with its bytes, to show a dry run wrote nothing. */
        const snapshot = (dir: string, rel = ''): Array<[string, string]> =>
          readdirSync(join(dir, ...rel.split('/').filter(Boolean)), { withFileTypes: true })
            .sort((a, b) => (a.name < b.name ? -1 : 1))
            .flatMap((e): Array<[string, string]> =>
              e.isDirectory() ? [[`${rel}${e.name}/`, ''], ...snapshot(dir, `${rel}${e.name}/`)] : [[`${rel}${e.name}`, readFileSync(join(dir, ...`${rel}${e.name}`.split('/'))).toString('base64')]]
            )
        const lines = (r: ReturnType<typeof leg.run>): string[] => outputOf(r).split(/\r?\n/)
        const first = leg.run(preparer, [f('Target'), root])
        expect(first.status, outputOf(first)).toBe(0)
        writeFileSync(join(root, 'config', 'drive.json'), '{"edited":true}')
        rmSync(join(root, 'config', 'policy.json'))
        const before = snapshot(root)

        const dry = leg.run(preparer, [f('Target'), root, f('DryRun')])
        expect(dry.status, outputOf(dry)).toBe(0)
        expect(lines(dry)).toContain(skip('drive.json'))
        expect(lines(dry)).toContain(plus('policy.json'))
        expect(lines(dry)).not.toContain(plus('drive.json'))
        expect(snapshot(root), 'a dry run writes nothing').toEqual(before)

        const dryForced = leg.run(preparer, [f('Target'), root, f('DryRun'), f('Force')])
        expect(dryForced.status, outputOf(dryForced)).toBe(0)
        expect(lines(dryForced)).toContain(plus('drive.json'))
        expect(lines(dryForced)).toContain(plus('policy.json'))
        expect(outputOf(dryForced)).not.toContain('skip config/drive.json')
        expect(snapshot(root), 'a forced dry run writes nothing either').toEqual(before)

        // The real run the dry run stood for: it skips what the dry run said it would, and writes what it said it would.
        const real = leg.run(preparer, [f('Target'), root])
        expect(real.status, outputOf(real)).toBe(0)
        expect(lines(real)).toContain(skip('drive.json'))
        expect(readFileSync(join(root, 'config', 'drive.json'), 'utf8')).toBe('{"edited":true}')
        expect(existsSync(join(root, 'config', 'policy.json'))).toBe(true)
      })
    })

    describe('prepare-drive lays out a drive', () => {
      it('creates every layout dir and copies the notices, manifests, skills and docs (LIC-1)', () => {
        const root = scriptRoot('script-layout-')
        const r = leg.run(`prepare-drive.${leg.ext}`, [f('Target'), root])
        expect(r.status, outputOf(r)).toBe(0)
        for (const dir of DRIVE_LAYOUT_DIRS) expect(existsSync(join(root, ...dir.split('/'))), dir).toBe(true)
        for (const name of DRIVE_LICENSE_ARTIFACTS) expect(statSync(join(root, name)).size, name).toBeGreaterThan(0)
        expect(existsSync(join(root, 'model-manifests', 'runtime-sources.yaml'))).toBe(true)
        expect(existsSync(join(root, 'model-manifests', 'vision', 'qwen2.5-vl-3b-instruct-q4.yaml'))).toBe(true)
        expect(readdirSync(join(root, 'app-skills')).some((d) => existsSync(join(root, 'app-skills', d, 'SKILL.md')))).toBe(true)
        for (const doc of ['user-guide.md', 'troubleshooting.md', 'PRIVACY.md']) {
          expect(existsSync(join(root, 'docs', doc)), doc).toBe(true)
        }
        expect(readdirSync(join(root, 'user-skills'))).toEqual([])
      })
    })

    // W-33 (Δ-37, T1.11 P3-3; T3.8): release 1's Windows start file tells a running app by opening it for writing, so a
    // read-only root app reads "in flight" at every start and the launch counter never counts. prepare-drive refuses such
    // a drive before it writes anything, a dry run included, as its other refusals end (exit 1), and names each app.
    it('prepare-drive refuses a read-only root app before writing anything, a dry run included (W-33, T3.8)', () => {
      const preparer = `prepare-drive.${leg.ext}`
      const root = scriptRoot('script-prep-readonly-')
      const apps = [`HilbertRaum-${APP_VERSION}-portable.exe`, `HilbertRaum-${APP_VERSION}-mac-arm64.app.zip`, `HilbertRaum-${APP_VERSION}.AppImage`]
      for (const name of apps) {
        writeFileSync(join(root, name), 'app')
        chmodSync(join(root, name), 0o444)
      }
      try {
        for (const extra of [[], [f('DryRun')]]) {
          const r = leg.run(preparer, [f('Target'), root, ...extra])
          const out = outputOf(r)
          expect(r.status, out).toBe(1)
          expect(out).toContain('Refusing to prepare the drive: an app at the drive root is read-only')
          for (const name of apps) expect(out).toContain(`  - ${name}`)
          expect(readdirSync(root).sort(), 'nothing written').toEqual([...apps].sort())
        }
      } finally {
        for (const name of apps) chmodSync(join(root, name), 0o666)
      }
      const r = leg.run(preparer, [f('Target'), root])
      expect(r.status, outputOf(r)).toBe(0)
      expect(existsSync(join(root, 'config', 'policy.json'))).toBe(true)
    })

    // App-update W-20, F-13 (T3.3b): prepare-drive writes config/drive-release.json through the helper the Kit builders
    // call, when node is on PATH; a DIY drive is still built on a machine without node, and a helper failure is a note,
    // never the exit code. Under the Kit flag the builder writes the record as its last step instead. It never writes
    // config/kit-support.txt (only the Kit builder does, once).
    describe('prepare-drive writes the drive release record when node is there (W-20, F-13)', () => {
      const preparer = `prepare-drive.${leg.ext}`
      const record = (root: string): string => join(root, 'config', 'drive-release.json')
      /** The F-13 golden tree under a `scriptRoot()`, with a Kit's stamp in the builder bytes; made here, never committed
       *  (`models/`, `logs/`, `workspace/` and `*.log` are git-ignored). */
      function goldenTree(prefix: string): string {
        const root = scriptRoot(prefix)
        for (const [rel, text] of Object.entries(F13.tree.files)) writeDriveFile(root, rel, text)
        writeDriveFile(root, 'config/kit-support.txt', F13_STAMP)
        return root
      }

      it('over the F-13 golden tree it leaves the golden record byte for byte, and the stamp as it was', () => {
        const root = goldenTree('script-record-')
        const r = leg.run(preparer, [f('Target'), root])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(readFileSync(record(root))).toEqual(F13_RECORD)
        expect(readFileSync(join(root, 'config', 'kit-support.txt'), 'latin1')).toBe(F13_STAMP)
        expect(r.stdout).toContain(`  ${f13Write('W01').stdout}`)
      })

      // The record is derived from the drive, not an owner-edited file: rewritten on every run, while the two policy
      // files keep the force-flag rule; an existing record's unknown fields stay (the golden's W15).
      it('a re-run rewrites the record without the force flag and keeps its unknown fields, while drive.json and policy.json are skipped', () => {
        const root = goldenTree('script-record-again-')
        const w15 = f13Write('W15')
        writeFileSync(record(root), f13Bytes(w15.existing!))
        const r = leg.run(preparer, [f('Target'), root])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        for (const name of ['drive.json', 'policy.json']) {
          expect(out).toContain(`skip config/${name}`)
          expect(readFileSync(join(root, 'config', name), 'utf8')).toBe(F13.tree.files[`config/${name}`])
        }
        expect(readFileSync(record(root))).toEqual(Buffer.from(F13_RECORD.toString('utf8').replace(/\n}\n$/, `,\n${w15.append}\n}\n`), 'utf8'))
      })

      it('without node on PATH it lays the drive out, says it left the record, and exits 0', () => {
        const root = scriptRoot('script-record-no-node-')
        const r = leg.run(preparer, [f('Target'), root], { env: { PATH: pathWithoutNode() } })
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        for (const dir of DRIVE_LAYOUT_DIRS) expect(existsSync(join(root, ...dir.split('/'))), dir).toBe(true)
        expect(out).toContain('skip config/drive-release.json (no node on PATH; the drive works without it)')
        expect(existsSync(record(root))).toBe(false)
      })

      // A stub node that prints a line naming a path, then a line of the helper's own, and fails: the run shows the
      // helper's line only, notes the failure, and still exits 0.
      it("a node that fails is a note, never the exit code, and only the helper's own lines are shown", () => {
        const pathLine = leg.ext === 'ps1' ? 'at C:\\someone\\checkout\\x.mjs:1' : 'at /home/someone/checkout/x.mjs:1'
        const stubPath = stubNodePath(leg.ext, [pathLine, 'drive-release.json: stub refusal; nothing written'], 1)
        const root = scriptRoot('script-record-stub-')
        const r = leg.run(preparer, [f('Target'), root], { env: { PATH: stubPath } })
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(existsSync(join(root, 'config', 'policy.json')), 'the layout went on').toBe(true)
        expect(out).toContain('  drive-release.json: stub refusal; nothing written')
        expect(out).toContain('note: config/drive-release.json not written (exit 1); the drive works without it')
        expect(out).not.toContain('someone')
        expect(existsSync(record(root))).toBe(false)
      })

      // P3 exit L-2: the record is optional, so its helper's failure must not reach a caller in any form. `powershell -File`
      // exits 0 after a normal end, whatever ran last (the row above), but a caller in the same session reads
      // $LASTEXITCODE, which still held the failed node's exit when the script ended without an exit code of its own. Bash
      // has no such channel: the .sh twin's status is its last command's, an echo (the row above, on the .sh leg).
      it.runIf(leg.ext === 'ps1')('a caller in the same PowerShell session reads $LASTEXITCODE 0 after a record helper that failed (P3 exit L-2)', () => {
        const callerDir = mkdtempSync(join(tmpdir(), 'hilbertraum-script-caller-'))
        writeFileSync(join(callerDir, 'caller.ps1'), ['param([string]$Script, [string]$Target)', '& $Script -Target $Target', '"caller: LASTEXITCODE=$LASTEXITCODE"', ''].join('\r\n'))
        const root = scriptRoot('script-record-session-')
        const r = leg.run('caller.ps1', [join(REPO_ROOT, 'scripts', preparer), root], {
          scriptsDir: callerDir,
          env: { PATH: stubNodePath(leg.ext, ['drive-release.json: stub refusal; nothing written'], 1) }
        })
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out, 'the record helper failed').toContain('note: config/drive-release.json not written (exit 1); the drive works without it')
        expect(r.stdout).toContain('caller: LASTEXITCODE=0')
      })

      it('with the Kit flag it leaves the record to the builder, which writes it as its last step', () => {
        const root = goldenTree('script-record-kit-')
        const r = leg.run(preparer, [f('Target'), root, f('Kit')])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toContain('skip config/drive-release.json (build-commercial-drive writes it as its last step)')
        expect(existsSync(record(root))).toBe(false)
      })

      it('a dry run plans the record and writes none', () => {
        const root = goldenTree('script-record-dry-')
        const r = leg.run(preparer, [f('Target'), root, f('DryRun')])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toContain('+ config/drive-release.json')
        expect(existsSync(record(root))).toBe(false)
      })
    })

    describe('build-commercial-drive verify-only gate (#233)', () => {
      it.skipIf(!toolBuilt)('runs the canonical gate offline and prints NOT SELLABLE for an empty target', () => {
        const root = scriptRoot('script-gate-')
        const r = leg.run(builder, [f('Target'), root, f('VerifyOnly')])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('NOT SELLABLE')
        expect(out).toContain('Canonical gate:')
        // The tool's own lines. The pre-flight below would print NOT SELLABLE with the gate gone.
        expect(out).toContain('assert-commercial-drive:')
        expect(out).toContain('model-manifests/ missing on the drive')
        expect(out).toContain('canonical gate: not sellable (exit 1')
        // These two are the native pre-flight's.
        expect(out).toContain('config/policy.json missing')
        expect(out).toContain('model-manifests missing on the drive')
        expect(out).not.toMatch(/^\s*SELLABLE:/m)
        expect(out).not.toContain('Done. Test the drive')
      })

      // #986: an engine install interrupted on the drive leaves `<dir>.new` / `<dir>.old` beside a pinned
      // build until the app's next start there. The native pre-flight names it (the canonical gate does too).
      it('names a leftover from an interrupted engine install beside a pinned build (#986)', () => {
        const root = scriptRoot('script-swap-')
        writeDriveFile(root, 'model-manifests/runtime-sources.yaml', runtimeSourcesYaml(REAL_SHA))
        mkdirSync(join(root, 'runtime', 'llama.cpp', 'win.new'), { recursive: true })
        mkdirSync(join(root, 'runtime', 'llama.cpp', 'linux', 'cpu.old'), { recursive: true })
        // A pin folder's work folder (the app-update engine half's, §6.6): T8.9 names it too, in its own words.
        mkdirSync(join(root, 'runtime', 'llama.cpp', 'mac@b9999.new'), { recursive: true })
        const r = leg.run(builder, [f('Target'), root, f('VerifyOnly')])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('runtime: runtime/llama.cpp/win.new is left from an interrupted engine install')
        expect(out).toContain('runtime: runtime/llama.cpp/linux/cpu.old is left from an interrupted engine install')
        // T8.9 (§9.5, the engines row (b); C11): _Was:_ `expect(out).not.toContain('mac@b9999')`.
        expect(nativeProblems(out)).toContain('    - runtime: runtime/llama.cpp/mac@b9999.new is left from an interrupted engine install (delete it)')
      })

      // T8.9 (§9.5, the engines row (b)): every entry of a family dir whose name, its letters A-Z folded, is `<os>@<x>.new`
      // or `<os>@<x>.download` (any `<x>`, an empty one too) is named by the pre-flight, whatever the entry is (a folder, a
      // file, a link whose target is gone), in all three family dirs; a pin folder and any other `<os>@` name are the
      // canonical gate's alone (the pre-flight judges (b) only).
      it('names a pin work folder in every family dir by its name, and no other pin-folder name (T8.9)', () => {
        const root = scriptRoot('script-pin-work-')
        writeDriveFile(root, 'model-manifests/runtime-sources.yaml', runtimeSourcesYaml(REAL_SHA))
        const gone = mkdtempSync(join(tmpdir(), 'hilbertraum-script-pin-gone-'))
        mkdirSync(join(root, 'runtime', 'llama.cpp', 'MAC@b1.Download'), { recursive: true })
        writeDriveFile(root, 'runtime/llama.cpp/win@.new', 'x')
        mkdirSync(join(root, 'runtime', 'whisper.cpp'), { recursive: true })
        symlinkSync(gone, join(root, 'runtime', 'whisper.cpp', 'linux@v1.8.6.new'), process.platform === 'win32' ? 'junction' : 'dir')
        rmSync(gone, { recursive: true, force: true })
        mkdirSync(join(root, 'runtime', 'kiwix-tools', 'Win@3.8.1.NEW'), { recursive: true })
        // Hidden too, where an entry can be hidden without a dot name (a dot name never starts `<os>@`).
        if (process.platform === 'win32') {
          const hide = spawnSync('attrib', ['+h', join(root, 'runtime', 'kiwix-tools', 'Win@3.8.1.NEW')], { encoding: 'utf8', timeout: testBudgetMs(30_000) })
          expect(hide.status, `${hide.stdout}${hide.stderr}`).toBe(0)
        }
        // Not (b): a pin folder, an old-style suffix, a name of no `<os>@` start.
        for (const name of ['win@b1', 'linux@b1.old', 'winx@b1.new']) mkdirSync(join(root, 'runtime', 'llama.cpp', name), { recursive: true })
        const r = leg.run(builder, [f('Target'), root, f('VerifyOnly')])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        const named = nativeProblems(out).filter((l) => /@/.test(l))
        expect([...named].sort(), out).toEqual(
          [
            '    - runtime: runtime/kiwix-tools/Win@3.8.1.NEW is left from an interrupted engine install (delete it)',
            '    - runtime: runtime/llama.cpp/MAC@b1.Download is left from an interrupted engine install (delete it)',
            '    - runtime: runtime/llama.cpp/win@.new is left from an interrupted engine install (delete it)',
            '    - runtime: runtime/whisper.cpp/linux@v1.8.6.new is left from an interrupted engine install (delete it)'
          ].sort()
        )
      })

      // #986 review 2: the knowledge-pack tools have no row in the runtime matrix (optional family), and
      // their install can be interrupted all the same.
      it('names a leftover beside the knowledge-pack tools too (#986)', () => {
        const root = scriptRoot('script-swap-kiwix-')
        writeDriveFile(root, 'model-manifests/runtime-sources.yaml', runtimeSourcesYaml(REAL_SHA))
        mkdirSync(join(root, 'runtime', 'kiwix-tools', 'linux.old'), { recursive: true })
        mkdirSync(join(root, 'runtime', 'kiwix-tools', 'win.new'), { recursive: true })
        const r = leg.run(builder, [f('Target'), root, f('VerifyOnly')])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('runtime: runtime/kiwix-tools/linux.old is left from an interrupted engine install')
        expect(out).toContain('runtime: runtime/kiwix-tools/win.new is left from an interrupted engine install')
      })

      // #986 review: a leftover that is a link whose target is gone is still a leftover (the canonical
      // gate lstats it). The PowerShell twin looks at the entry itself, not its target.
      it('names a leftover that is a dangling link (#986)', () => {
        const root = scriptRoot('script-swap-link-')
        writeDriveFile(root, 'model-manifests/runtime-sources.yaml', runtimeSourcesYaml(REAL_SHA))
        const gone = mkdtempSync(join(tmpdir(), 'hilbertraum-script-gone-'))
        mkdirSync(join(root, 'runtime', 'llama.cpp'), { recursive: true })
        symlinkSync(gone, join(root, 'runtime', 'llama.cpp', 'win.old'), process.platform === 'win32' ? 'junction' : 'dir')
        rmSync(gone, { recursive: true, force: true })
        const r = leg.run(builder, [f('Target'), root, f('VerifyOnly')])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('runtime: runtime/llama.cpp/win.old is left from an interrupted engine install')
      })

      // T5.10 (D12): the envelope's flag is not needed to run (a rehearsal reaches the gate, which refuses the verdict), but
      // given, its file must exist, checked before step 1, in a verify-only run and a dry run too.
      it.each<[string, () => string[]]>([
        ['a verify-only run', () => [f('VerifyOnly')]],
        ['a dry run', () => [f('DryRun'), f('SupportEnd'), SUPPORT_END]]
      ])('%s with a release envelope that does not exist stops before step 1 (exit 1, T5.10)', (_title, mode) => {
        const root = scriptRoot('script-noenvelope-')
        const missing = join(mkdtempSync(join(tmpdir(), 'hilbertraum-script-envelope-')), 'hilbertraum-release.dsse.json')
        const r = leg.run(builder, [f('Target'), root, ...mode(), f('ReleaseEnvelope'), missing])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain(`${f('ReleaseEnvelope')} file not found:`)
        expect(out).not.toMatch(/^\[1\] /m)
        expect(out).not.toMatch(/^\[7\] /m)
        expect(readdirSync(root), 'nothing written').toEqual([])
      })

      // T5.10 review m-1: two envelopes would leave open which release the Kit is judged against. The gate tool refuses its
      // flag twice (exit 2) and PowerShell's binder the .ps1's parameter (exit 1, ParameterAlreadyBound); the .sh took the
      // last one, and now refuses the flag by its own line before anything runs, in either spelling.
      const envelope = SELLABLE_RELEASE.envelopePath
      it.skipIf(leg.ext !== 'sh').each<[string, string[]]>([
        ['the = spelling, then the spaced one', [`--release-envelope=${envelope}`, '--release-envelope', envelope]],
        ['the spaced spelling, then the = one', ['--release-envelope', envelope, `--release-envelope=${envelope}`]]
      ])('refuses the release envelope flag given twice (%s) before anything runs: exit 1 (T5.10 review m-1)', (_title, flags) => {
        const root = scriptRoot('script-twoenvelopes-')
        const r = leg.run(builder, [f('Target'), root, f('VerifyOnly'), ...flags])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('--release-envelope given more than once: two envelopes would leave open which release the Kit is judged against')
        expect(out).not.toContain('Build a COMMERCIAL')
        expect(readdirSync(root), 'nothing written').toEqual([])
      })

      it('rejects an unknown platform label before doing anything (exit 2)', () => {
        const root = scriptRoot('script-plat-')
        const r = leg.run(builder, [f('Target'), root, f('VerifyOnly'), f('Platforms'), 'win-arm64'])
        expect(r.status, outputOf(r)).toBe(2)
        expect(outputOf(r)).toContain('win-arm64')
        expect(outputOf(r)).not.toContain('Build a COMMERCIAL')
      })

      it('refuses to proceed when a differently named app artifact already sits at the root', () => {
        const root = scriptRoot('script-prior-')
        writeFileSync(join(root, 'HilbertRaum-0.1.58-portable.exe'), 'old')
        const src = mkdtempSync(join(tmpdir(), 'hilbertraum-script-artifact-'))
        const artifact = join(src, 'HilbertRaum-0.1.59-portable.exe')
        writeFileSync(artifact, 'new')
        const r = leg.run(builder, [f('Target'), root, f('AppArtifact'), artifact, f('DryRun'), f('SupportEnd'), SUPPORT_END])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('HilbertRaum-0.1.58-portable.exe')
        expect(out).not.toMatch(/^\[1\] /m) // refused before step 1 ran (the root's own name holds a "[1]")
        expect(existsSync(join(root, 'HilbertRaum-0.1.59-portable.exe'))).toBe(false)
      })

      // T3.6 B-1: the stamp check before step 1 shows only the lines that start with "kit-support.txt", so a node that
      // ended non-zero without one (a helper file missing from the checkout: Node's own "Cannot find module" line names a
      // path) left the run at its two header lines and exit 1. A stub node stands in for it; a dry run, so nothing runs
      // after the check even if it went on.
      it('a stamp check that fails before step 1 without a line of its own is named in one fixed line, exit 1 (T3.6 B-1)', () => {
        const missing = leg.ext === 'ps1'
          ? 'Error: Cannot find module C:\\someone\\checkout\\scripts\\lib\\ts-sibling-imports.mjs'
          : 'Error: Cannot find module /home/someone/checkout/scripts/lib/ts-sibling-imports.mjs'
        const root = scriptRoot('script-check-dies-')
        const r = leg.run(builder, [f('Target'), root, f('DryRun'), f('SupportEnd'), SUPPORT_END], {
          env: { PATH: stubNodePath(leg.ext, [missing], 1) }
        })
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('  write-kit-support.mjs failed (exit 1) before step 1: run it by hand with --check to see why')
        expect(out).not.toContain('someone')
        expect(out).not.toMatch(/^\[1\] /m)
        expect(readdirSync(root), 'nothing written').toEqual([])
      })

      // P3 exit L-1: that fixed line is for a check that ended without a word. A refusal of the helper's own (another month
      // already on the drive, a stamp not in the builder's bytes, an old Node) has said why in its line; the fixed line after
      // it called a deliberate refusal a broken toolchain and sent the owner to a hand run that only repeats it.
      it('a stamp check that refuses with a line of its own shows that line alone, once, exit 1 (P3 exit L-1)', () => {
        const refusal =
          `kit-support.txt: this drive's support end is already 2099-11; refusing to change it to ${SUPPORT_END}. It is written once per Kit. ` +
          'To re-stamp unsold stock, delete config/kit-support.txt on purpose and run again; nothing written'
        const root = scriptRoot('script-check-refuses-')
        const r = leg.run(builder, [f('Target'), root, f('DryRun'), f('SupportEnd'), SUPPORT_END], {
          env: { PATH: stubNodePath(leg.ext, [refusal], 1) }
        })
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out.split(`  ${refusal}`), 'the helper\'s line, once').toHaveLength(2)
        expect(out).not.toContain('write-kit-support.mjs failed')
        expect(out).not.toMatch(/^\[1\] /m)
        expect(readdirSync(root), 'nothing written').toEqual([])
      })
    })

    describe('fetch-runtime commercial mode (#234)', () => {
      // Most of these runs are meant to stop before a download, so a regression could reach one: a copy of scripts/ with no
      // repo pins beside it, under dead proxies, keeps it off the network (#767).
      const scriptsCopy = isolatedScripts()
      const fetchOffline = (args: string[]) => leg.run(fetcher, args, { scriptsDir: scriptsCopy, env: downloadEnv() })
      const commercialArgs = (root: string, extra: string[] = []): string[] => [
        f('Target'),
        root,
        f('Os'),
        'win',
        f('Commercial'),
        ...extra
      ]

      it('refuses a placeholder archive hash BEFORE any download: nothing extracted, no marker', () => {
        const root = scratchTarget(PLACEHOLDER)
        const r = fetchOffline(commercialArgs(root))
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toMatch(/placeholder/i)
        expect(existsSync(join(root, 'runtime'))).toBe(false)
      })

      it('does not SKIP a hashless (legacy) install: the placeholder is refused instead', () => {
        const root = scratchTarget(PLACEHOLDER)
        installWinBuild(root, false)
        const r = fetchOffline(commercialArgs(root))
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toMatch(/placeholder/i)
        expect(out).not.toMatch(/skip \(/)
      })

      it('without the flag a hashless install is still skipped (DIY tolerance unchanged)', () => {
        const root = scratchTarget(PLACEHOLDER)
        installWinBuild(root, false)
        const r = fetchOffline([f('Target'), root, f('Os'), 'win'])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toMatch(/skip \(/)
      })

      it('a hashed, matching install is skipped in commercial mode too (nothing to re-fetch)', () => {
        const root = scratchTarget(PLACEHOLDER)
        installWinBuild(root, true)
        const r = fetchOffline(commercialArgs(root))
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toMatch(/skip \(/)
      })

      it('a dry run in commercial mode reports the placeholder as a failure (exit 1)', () => {
        const root = scratchTarget(PLACEHOLDER)
        const r = fetchOffline(commercialArgs(root, [f('DryRun')]))
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toMatch(/placeholder/i)
      })

      it('the OCR family refuses a placeholder before any download too', () => {
        const root = scratchTarget(PLACEHOLDER)
        const r = fetchOffline([f('Target'), root, f('Family'), 'ocr', f('Commercial')])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toMatch(/placeholder/i)
        expect(existsSync(join(root, 'ocr')) ? readdirSync(join(root, 'ocr')) : []).toEqual([])
      })
    })

    // The kiwix_tools dry run of every pinned build (#339 P8-3) runs over the committed yaml, held to the app's own
    // reading of it, in script-fetch-runtime.test.ts.

    // #310: verify-models must enumerate every file a multi-file weight declares, not just the
    // primary GGUF — this executes the real script against a small on-disk shard set with REAL
    // sha256 hashes, entirely offline (verify-models never touches the network).
    describe('verify-models enumerates every declared file (#310)', () => {
      const verifier = `verify-models.${leg.ext}`

      /** A three-file shard model (shard 1 + two declared siblings) plus a single-file model. */
      function buildTempDrive(withThirdShard: boolean): { root: string; manifests: ModelManifest[] } {
        const root = scriptRoot('script-verify-')
        mkdirSync(join(root, 'model-manifests'), { recursive: true })
        mkdirSync(join(root, 'models', 'chat'), { recursive: true })

        const c1 = 'shard-one', c2 = 'shard-two', c3 = 'shard-three', cs = 'single-file-weight'
        const [sha1, sha2, sha3, shaS] = [c1, c2, c3, cs].map(sha256)

        writeFileSync(join(root, 'models', 'chat', 'x-00001-of-00003.gguf'), c1)
        writeFileSync(join(root, 'models', 'chat', 'x-00002-of-00003.gguf'), c2)
        if (withThirdShard) writeFileSync(join(root, 'models', 'chat', 'x-00003-of-00003.gguf'), c3)
        writeFileSync(join(root, 'models', 'chat', 'single.gguf'), cs)

        const shardYaml = manifestYaml(
          { id: 'shard-test-chat', localPath: 'models/chat/x-00001-of-00003.gguf', sha256: sha1 },
          [
            'files:',
            '  - local_path: models/chat/x-00002-of-00003.gguf',
            `    sha256: ${sha2}`,
            '  - local_path: models/chat/x-00003-of-00003.gguf',
            `    sha256: ${sha3}`
          ]
        )
        const singleYaml = manifestYaml({
          id: 'single-test-chat',
          localPath: 'models/chat/single.gguf',
          sha256: shaS
        })

        writeFileSync(join(root, 'model-manifests', 'shard-test.yaml'), shardYaml)
        writeFileSync(join(root, 'model-manifests', 'single-test.yaml'), singleYaml)

        const manifests = [shardYaml, singleYaml].map((y) => {
          const result = validateManifest(parseYaml(y))
          if (!result.ok) throw new Error(`fixture manifest invalid: ${result.errors.join('; ')}`)
          return result.manifest as ModelManifest
        })
        return { root, manifests }
      }

      const sortedEntries = (entries: ChecksumsJson['entries']): ChecksumsJson['entries'] =>
        [...entries].sort((a, b) => `${a.id}:${a.local_path}`.localeCompare(`${b.id}:${b.local_path}`))

      it('--generate reports every shard VERIFIED with an (file N/M) label and matches buildChecksumsJson', async () => {
        const { root, manifests } = buildTempDrive(true)
        const r = leg.run(verifier, [f('Target'), root, f('Generate')])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toContain('(file 2/3)')
        expect(out).toContain('(file 3/3)')
        expect(out).toContain('shard-test-chat')
        expect(out).toContain('single-test-chat')
        // Every reported line for these two models is VERIFIED — real hashes, present files.
        for (const line of out.split('\n')) {
          if (line.includes('shard-test-chat') || line.includes('single-test-chat')) {
            expect(line, `expected VERIFIED: ${line}`).toContain('VERIFIED')
          }
        }
        const checksumsPath = join(root, 'config', 'checksums.json')
        expect(existsSync(checksumsPath)).toBe(true)
        const written = JSON.parse(readFileSync(checksumsPath, 'utf8')) as ChecksumsJson
        const expected = await buildChecksumsJson(root, manifests)
        expect(sortedEntries(written.entries)).toEqual(sortedEntries(expected.entries))
      })

      it('a missing declared sibling reports MISSING with its (file N/M) label and fails --strict', () => {
        const { root } = buildTempDrive(false)
        const r = leg.run(verifier, [f('Target'), root, f('Strict')])
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('MISSING')
        expect(out).toContain('(file 3/3)')
        expect(out).toMatch(/MISSING\s+shard-test-chat \(file 3\/3\)/)
      })
    })

    // #767: the .ps1 died on a manifest with no runtime (a null table index) and reported nothing after it, and it
    // compared a missing format with the missing answer for a runtime it does not know; the .sh compared an empty format
    // with an empty answer. Each passed a manifest the app calls unsupported, or stopped the run.
    describe('verify-models answers as the app does (#767)', () => {
      const verifier = `verify-models.${leg.ext}`
      const present = (id: string): string => manifestYaml({ id, localPath: `models/chat/${id}.gguf`, sha256: sha256(id) })

      it('no runtime, or no format beside a runtime the app does not run, is UNSUPPORTED, and the next model is still verified', () => {
        const ids = ['n-model', 'o-model', 'u-model', 'z-model']
        // z-model sits in a role directory, as on a prepared drive: the .ps1 walk filters by hand what -Include ignores.
        const root = modelsTarget(
          [
            present('n-model').replace('runtime: llama_cpp\n', ''),
            present('o-model').replace('runtime: llama_cpp\n', '').replace('format: gguf\n', ''),
            present('u-model').replace('runtime: llama_cpp', 'runtime: other_cpp').replace('format: gguf\n', '')
          ],
          {
            ...Object.fromEntries(ids.map((id) => [`models/chat/${id}.gguf`, id])),
            'model-manifests/chat/z-model.yaml': present('z-model')
          }
        )
        const r = leg.run(verifier, [f('Target'), root])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toMatch(/UNSUPPORTED\s+n-model/)
        expect(out).toMatch(/UNSUPPORTED\s+o-model/)
        expect(out).toMatch(/UNSUPPORTED\s+u-model/)
        expect(out).toMatch(/VERIFIED\s+z-model/)
      })

      it('a projector block with a comment on its key line and one at column 0 inside is still verified (#767)', () => {
        const yaml = manifestYaml({ id: 'p-model', localPath: 'models/chat/p-model.gguf', sha256: sha256('p') }, [
          'mmproj:  # the vision projector',
          '  local_path: models/chat/p-mm.gguf',
          '# a note at column 0',
          `  sha256: ${sha256('pm')}`
        ])
        const root = modelsTarget([yaml], { 'models/chat/p-model.gguf': 'p', 'models/chat/p-mm.gguf': 'pm' })
        const r = leg.run(verifier, [f('Target'), root])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toMatch(/VERIFIED\s+p-model \(mmproj\)/)
      })

      it('--generate with no manifest writes the empty entries list buildChecksumsJson writes', async () => {
        const root = modelsTarget([])
        const r = leg.run(verifier, [f('Target'), root, f('Generate')])
        expect(r.status, outputOf(r)).toBe(0)
        const written = JSON.parse(readFileSync(join(root, 'config', 'checksums.json'), 'utf8')) as ChecksumsJson
        expect(written.entries).toEqual((await buildChecksumsJson(root, [])).entries)
      })
    })

    // App-update wave T2.10 (W-62 (b), 10.10, 10.16): both twins of both model scripts skip, with one line each, a manifest
    // whose role this checkout's app does not know or whose min_app_version is above the checkout's version, by the app's
    // exact rule (MAJOR.MINOR.PATCH, anything else newer, never a version cast). The F-23 golden set says, per version, what
    // the scripts do with each file; the copy of scripts/ carries that version in its own apps/desktop/package.json.
    describe("the model scripts skip what this checkout's app cannot use (W-62 (b), the F-23 goldens)", () => {
      const statusLine = (id: string): RegExp => new RegExp(`^\\s+(MISSING|UNSUPPORTED|VERIFIED|UNVERIFIED|MISMATCH)\\s+${id}\\s*$`, 'm')
      const fetchLine = (id: string): RegExp => new RegExp(`^\\s+fetch  ${id}\\s*$`, 'm')

      it.each(F23.appVersions.map((v) => [JSON.stringify(v), v] as const))(
        'verify-models over the golden set at version %s: one line per skip, a status line per manifest it uses, the count',
        (_label, version) => {
          const r = leg.run(`verify-models.${leg.ext}`, [f('Target'), f23Drive()], { scriptsDir: scriptsAt(version), timeoutMs: GOLDEN_RUN_MS })
          const out = outputOf(r)
          expect(r.status, out).toBe(0)
          for (const x of F23_JUDGED) {
            expect(out.includes(SKIP_LINE(x.id)), `${x.file}: ${x.scripts[version]}`).toBe(x.scripts[version] === 'skip')
            expect(statusLine(x.id).test(out), `${x.file}: ${x.scripts[version]}`).toBe(x.scripts[version] === 'use')
          }
          const skipped = F23_JUDGED.filter((x) => x.scripts[version] === 'skip').length
          expect(out).toContain(`${skipped} manifest(s) skipped: they need a newer HilbertRaum`)
          expect(out).not.toContain('g23-reserved-name') // runtime-sources.yaml is never a model manifest
        },
        GOLDEN_TEST_MS
      )

      it(
        'fetch-models over the golden set: every manifest it uses planned, every other one skipped and counted in the summary',
        () => {
          const version = F23.appVersion
          const r = leg.run(`fetch-models.${leg.ext}`, [f('Target'), f23Drive(), f('DryRun')], { scriptsDir: scriptsAt(version), timeoutMs: GOLDEN_RUN_MS })
          const out = outputOf(r)
          expect(r.status, out).toBe(0)
          for (const x of F23_JUDGED) {
            expect(out.includes(SKIP_LINE(x.id)), `${x.file}: ${x.scripts[version]}`).toBe(x.scripts[version] === 'skip')
            expect(fetchLine(x.id).test(out), `${x.file}: ${x.scripts[version]}`).toBe(x.scripts[version] === 'use')
          }
          const used = F23_JUDGED.filter((x) => x.scripts[version] === 'use').length
          expect(out).toContain(`Planned ${used} | fetched 0 | skipped 0 | for a newer HilbertRaum ${F23_JUDGED.length - used}`)
        },
        GOLDEN_TEST_MS
      )
    })

    // 10.11, 10.13 (W-62 (b), sheet decision 8): a drive holding a manifest for a newer HilbertRaum beside one this checkout
    // uses. --generate lists the usable one only, exactly what the app's own writer writes for the manifests its reader can
    // use; --strict judges the usable weight only (intended: the skipped weight is not this app's); --kit fails on the skip,
    // so a sold Kit is never silently smaller. The real scripts at this checkout's version: 99999.0.0 is above any of them.
    describe('verify-models on a drive with a manifest for a newer HilbertRaum (W-62 (b))', () => {
      const verifier = `verify-models.${leg.ext}`
      const newerDrive = (): string =>
        modelsTarget(
          [
            manifestYaml({ id: 'u-model', localPath: 'models/chat/u-model.gguf', sha256: sha256('u') }, [BUNDLED]),
            manifestYaml({ id: 'n-model', localPath: 'models/chat/n-model.gguf', sha256: sha256('n') }, [BUNDLED, 'min_app_version: 99999.0.0'])
          ],
          { 'models/chat/u-model.gguf': 'u', 'models/chat/n-model.gguf': 'n' }
        )

      it.each<[string, string[], number, string[], string[]]>([
        ['no flag: the newer one is skipped and counted', [], 0, ['1 manifest(s) skipped: they need a newer HilbertRaum'], ['STRICT', 'KIT']],
        ['--strict judges the usable weight only', [f('Strict')], 0, ['STRICT: all 1 weight(s) VERIFIED.', '1 manifest(s) skipped'], ['KIT']],
        ['--kit fails on the skip', [f('Kit')], 1, ['KIT: 1 manifest(s) need a newer HilbertRaum'], ['STRICT: all']]
      ])('%s', (_title, flags, status, contains, absent) => {
        const r = leg.run(verifier, [f('Target'), newerDrive(), ...flags])
        const out = outputOf(r)
        expect(r.status, out).toBe(status)
        expect(out).toContain(SKIP_LINE('n-model'))
        expect(out).toMatch(/VERIFIED\s+u-model/)
        expect(out).not.toMatch(/(VERIFIED|MISSING|CATALOG)\s+n-model/)
        for (const text of contains) expect(out).toContain(text)
        for (const text of absent) expect(out).not.toContain(text)
      })

      it("--generate lists only the usable manifest: what the app's writer writes for the manifests its reader uses (10.11)", async () => {
        const root = newerDrive()
        const r = leg.run(verifier, [f('Target'), root, f('Generate')])
        expect(r.status, outputOf(r)).toBe(0)
        const written = JSON.parse(readFileSync(join(root, 'config', 'checksums.json'), 'utf8')) as ChecksumsJson
        setManifestAppVersion(APP_VERSION)
        let found: ReturnType<typeof discoverManifests>
        try {
          found = discoverManifests(join(root, 'model-manifests'))
        } finally {
          setManifestAppVersion('')
        }
        expect(found.unsupported.map((u) => u.manifest.id)).toEqual(['n-model'])
        const app = await buildChecksumsJson(root, found.manifests.map((m) => m.manifest))
        expect({ ...written, generated_at: '' }).toEqual({ ...app, generated_at: '' })
        expect(written.entries.map((e) => e.id)).toEqual(['u-model'])
      })

      // T2.7 fix round (R1 MJ-5): the app reads a manifest whatever the case of its extension, so both twins do. The .sh
      // twins' `find -name` saw neither file below, and `--kit` failed for "no manifests" instead of on the newer one.
      it('manifests named in upper case are read as the app reads them: --kit fails on the newer .YAML, the .YML is used (T2.7, R1 MJ-5)', () => {
        const root = scriptRoot('script-models-')
        const usable = manifestYaml({ id: 'u-model', localPath: 'models/chat/u-model.gguf', sha256: sha256('u') }, [BUNDLED])
        writeDriveFile(root, 'model-manifests/U-MODEL.YML', usable)
        writeDriveFile(root, 'model-manifests/N-MODEL.YAML', fetchable('n-model', { extra: [BUNDLED, 'min_app_version: 99999.0.0'] }))
        writeDriveFile(root, 'models/chat/u-model.gguf', 'u')
        setManifestAppVersion(APP_VERSION)
        let found: ReturnType<typeof discoverManifests>
        try {
          found = discoverManifests(join(root, 'model-manifests'))
        } finally {
          setManifestAppVersion('')
        }
        expect([found.manifests.map((m) => m.manifest.id), found.unsupported.map((u) => u.manifest.id)]).toEqual([['u-model'], ['n-model']])

        const kit = leg.run(verifier, [f('Target'), root, f('Kit')])
        const out = outputOf(kit)
        expect(kit.status, out).toBe(1)
        expect(out).toContain(SKIP_LINE('n-model'))
        expect(out).toMatch(/VERIFIED\s+u-model/)
        expect(out).toContain('KIT: 1 manifest(s) need a newer HilbertRaum')

        // fetch-models plans the usable one (its weight is absent there) and counts the newer one.
        rmSync(join(root, 'models'), { recursive: true, force: true })
        writeDriveFile(root, 'model-manifests/U-MODEL.YML', fetchable('u-model', { extra: [BUNDLED] }))
        const plan = leg.run(`fetch-models.${leg.ext}`, [f('Target'), root, f('DryRun')])
        const planned = outputOf(plan)
        expect(plan.status, planned).toBe(0)
        expect(planned).toContain(SKIP_LINE('n-model'))
        expect(planned).toContain('fetch  u-model')
        expect(planned).toContain('Planned 1 | fetched 0 | skipped 0 | for a newer HilbertRaum 1')
      })
    })

    // Real manifests, the real script, no network: a dry run stops short of every download. The real
    // downloads (resume, the size-guarded delete, aria2) are script-fetch-models.test.ts.
    describe('fetch-models plans offline (--dry-run)', () => {
      interface PlanRow {
        manifests: string[]
        files?: Record<string, string>
        extra?: string[]
        status: number
        contains: string[]
        absent?: string[]
        /** Every error the validator gives a manifest of the row is a `BLOCK  <id>: <error>` line (#767). */
        refused?: true
      }
      const pending = [fetchable('p-model', { status: 'pending' })]
      const verified = { 'models/chat/v-model.gguf': 'bytes' }
      // A present verified primary and one files: member: one PSCustomObject has no .Count under PowerShell 5.1, so
      // the .ps1 read the absent member as nothing to fetch and passed the license gate and the withdrawn skip (#767).
      const onDisk = { 'models/chat/s-model.gguf': 'bytes' }
      const withMember = (o: { status?: string; withdrawn?: string } = {}): string[] => [
        fetchable('s-model', { ...o, sha: sha256('bytes'), extra: FILES_LINES })
      ]
      const MMPROJ_NO_DOWNLOAD = ['mmproj:', '  local_path: models/vision/h-mm.gguf', `  sha256: ${REAL_SHA}`]
      const FILES_NO_DOWNLOAD = ['files:', '  - local_path: models/chat/h-2.gguf', `    sha256: ${REAL_SHA}`]
      const rows: Array<[string, PlanRow]> = [
        [
          'plans an absent approved model: its fetch line, URL and path',
          {
            manifests: [fetchable('a-model')],
            status: 0,
            contains: ['fetch  a-model', 'https://example.invalid/a-model.gguf', '-> models/chat/a-model.gguf', 'Planned 1 | fetched 0 | skipped 0']
          }
        ],
        [
          'blocks a model whose review is not approved (exit 1)',
          {
            manifests: pending,
            status: 1,
            contains: ['BLOCK  p-model', `Re-run with ${f('AcceptLicense')}`, 'One or more models failed'],
            absent: ['fetch  p-model']
          }
        ],
        [
          '--accept-license lets the same model through with a note',
          { manifests: pending, extra: [f('AcceptLicense')], status: 0, contains: ['note   p-model', 'fetch  p-model'], absent: ['BLOCK'] }
        ],
        [
          'a withdrawn source is skipped ahead of the license gate',
          {
            manifests: [fetchable('w-model', { status: 'pending', withdrawn: '2026-11-02: removed upstream, issue 196' })],
            status: 0,
            contains: ['SKIP   w-model: upstream source withdrawn', 'Planned 1 | fetched 0 | skipped 1'],
            absent: ['BLOCK', 'fetch  w-model']
          }
        ],
        [
          '--only picks one model',
          {
            manifests: [fetchable('a-model'), fetchable('b-model')],
            extra: [f('Only'), 'b-model'],
            status: 0,
            contains: ['fetch  b-model', 'Planned 1'],
            absent: ['fetch  a-model']
          }
        ],
        [
          '--bundled plans only the Kit bundled set (#766)',
          {
            manifests: [fetchable('a-model'), fetchable('b-model', { extra: [BUNDLED] })],
            extra: [f('Bundled')],
            status: 0,
            contains: ['fetch  b-model', 'Planned 1'],
            absent: ['fetch  a-model']
          }
        ],
        [
          '--bundled with nothing bundled fails at once (#766)',
          {
            manifests: [fetchable('a-model')],
            extra: [f('Bundled')],
            status: 1,
            contains: ['Planned 0', 'No bundled model (bundled_on_preconfigured_drive: true) with a download block'],
            absent: ['fetch  a-model']
          }
        ],
        // App-update wave T2.10 (W-62 (b)): a manifest this checkout's app cannot use is skipped with one line and counted
        // in the summary. 99999.0.0 is above every checkout, 0.0.0 met by every one: the real scripts read their version.
        [
          'a role the app does not know, or a min_app_version above the checkout, is skipped with one line and counted (W-62 (b))',
          {
            manifests: [fetchable('a-model'), fetchable('n-model', { extra: ['min_app_version: 99999.0.0'] }), fetchable('r-model').replace('role: chat', 'role: hologram')],
            status: 0,
            contains: [
              'SKIP   n-model: needs a newer HilbertRaum (min_app_version 99999.0.0',
              'SKIP   r-model: needs a newer HilbertRaum (role "hologram"',
              'fetch  a-model',
              'Planned 1 | fetched 0 | skipped 0 | for a newer HilbertRaum 2'
            ],
            absent: ['fetch  n-model', 'fetch  r-model']
          }
        ],
        [
          'a min_app_version every checkout meets is planned as before, with no count (W-62 (b))',
          {
            manifests: [fetchable('o-model', { extra: ['min_app_version: 0.0.0'] })],
            status: 0,
            contains: ['fetch  o-model', 'Planned 1 | fetched 0 | skipped 0'],
            absent: ['SKIP', 'for a newer HilbertRaum']
          }
        ],
        [
          'a usable manifest keeps its id over a newer one of the same id: only the usable one is planned (W-62 (b))',
          {
            manifests: [fetchable('s-model', { extra: ['min_app_version: 99999.0.0'] }).replace('example.invalid/s-model.gguf', 'example.invalid/s-model-newer.gguf'), fetchable('s-model')],
            status: 0,
            contains: ['SKIP   s-model: needs a newer HilbertRaum', 'fetch  s-model', 'https://example.invalid/s-model.gguf', 'Planned 1 | fetched 0 | skipped 0 | for a newer HilbertRaum 1'],
            absent: ['s-model-newer.gguf']
          }
        ],
        [
          '--only naming a model only a newer manifest carries is a usage error (W-62 (b))',
          {
            manifests: [fetchable('n-model', { extra: ['min_app_version: 99999.0.0'] }), fetchable('a-model')],
            extra: [f('Only'), 'n-model'],
            status: 2,
            contains: ['SKIP   n-model: needs a newer HilbertRaum', "Model 'n-model' needs a newer HilbertRaum: nothing to fetch."],
            absent: ['fetch  n-model', 'fetch  a-model', 'SKIP   a-model']
          }
        ],
        [
          '--bundled whose only bundled model needs a newer HilbertRaum fails at once: the skipped one is not counted as bundled (W-62 (b))',
          {
            manifests: [fetchable('n-model', { extra: [BUNDLED, 'min_app_version: 99999.0.0'] }), fetchable('a-model')],
            extra: [f('Bundled')],
            status: 1,
            contains: ['SKIP   n-model: needs a newer HilbertRaum', 'Planned 0 | fetched 0 | skipped 0 | for a newer HilbertRaum 1', 'No bundled model'],
            absent: ['fetch  n-model', 'fetch  a-model']
          }
        ],
        [
          'a present verified weight is skipped with no license prompt',
          {
            manifests: [fetchable('v-model', { status: 'pending', sha: sha256('bytes') })],
            files: verified,
            status: 0,
            contains: ['skip   v-model (present + verified)'],
            absent: ['BLOCK']
          }
        ],
        [
          'a withdrawn model already on the drive still verifies',
          {
            manifests: [fetchable('v-model', { sha: sha256('bytes'), withdrawn: '2026-11-02: removed upstream, issue 196' })],
            files: verified,
            status: 0,
            contains: ['skip   v-model (present + verified)'],
            absent: ['upstream source withdrawn']
          }
        ],
        [
          'a present file with a placeholder hash is skipped, unverified',
          {
            manifests: [fetchable('h-model', { sha: PLACEHOLDER })],
            files: { 'models/chat/h-model.gguf': 'bytes' },
            status: 0,
            contains: ['skip   h-model (present; placeholder hash'],
            absent: ['fetch  h-model']
          }
        ],
        [
          'a present file with the wrong hash is planned as a redo, and left alone',
          {
            manifests: [fetchable('r-model', { sha: sha256('expected') })],
            files: { 'models/chat/r-model.gguf': 'other' },
            status: 0,
            contains: ['redo   r-model (present but checksum mismatch', 'fetch  r-model']
          }
        ],
        [
          'a vision pair plans both files',
          {
            manifests: [fetchable('v2-model', { extra: MMPROJ_LINES })],
            status: 0,
            contains: ['fetch  v2-model', 'fetch  v2-model (mmproj)', 'https://example.invalid/v2-mm.gguf']
          }
        ],
        [
          'a files: member is planned with its (file 2/2) label',
          {
            manifests: [fetchable('s-model', { extra: FILES_LINES })],
            status: 0,
            contains: ['fetch  s-model (file 2/2)', 'https://example.invalid/s-2.gguf', '-> models/chat/s-2.gguf']
          }
        ],
        [
          // Valid YAML the app reads: a comment on the block's key line, and one at column 0 inside it. The block reader
          // that replaced the flat url / size_bytes reads (#767) took the first for no block and ended at the second.
          'a download block with a comment on its key line and one at column 0 inside is still planned (#767)',
          {
            manifests: [
              manifestYaml({ id: 'c-model', localPath: 'models/chat/c-model.gguf', sha256: REAL_SHA }, [
                'download:  # pinned with the manifest',
                '  url: https://example.invalid/c-model.gguf',
                '# a note at column 0',
                `  sha256: ${REAL_SHA}`,
                '  size_bytes: 9'
              ])
            ],
            status: 0,
            contains: ['fetch  c-model', 'https://example.invalid/c-model.gguf', '-> models/chat/c-model.gguf', 'Planned 1'],
            absent: ['BLOCK']
          }
        ],
        [
          '--only naming a model outside --bundled says so, not that it has no download block (exit 2, #767)',
          {
            manifests: [fetchable('a-model')],
            extra: [f('Only'), 'a-model', f('Bundled')],
            status: 2,
            contains: ["Model 'a-model' is not in the bundled set"],
            absent: ['declares no download block', 'fetch  a-model']
          }
        ],
        [
          'one absent files: member beside a verified primary still meets the license gate (#767)',
          {
            manifests: withMember({ status: 'pending' }),
            files: onDisk,
            status: 1,
            contains: ['BLOCK  s-model', 'One or more models failed'],
            absent: ['fetch  s-model']
          }
        ],
        [
          'one absent files: member beside a verified primary still meets the withdrawn skip (#767)',
          {
            manifests: withMember({ withdrawn: '2026-11-02: removed upstream, issue 196' }),
            files: onDisk,
            status: 0,
            contains: ['SKIP   s-model: upstream source withdrawn'],
            absent: ['fetch  s-model']
          }
        ],
        [
          // A tab is IFS whitespace: the .sh collapsed the empty size field and read the member's state as its size.
          'a verified files: member with no size_bytes is skipped, not fetched (#767)',
          {
            manifests: [
              fetchable('s-model', {
                sha: sha256('bytes'),
                extra: FILES_LINES.filter((l) => !l.includes('size_bytes')).map((l) => l.replace(REAL_SHA, sha256('second')))
              })
            ],
            files: { ...onDisk, 'models/chat/s-2.gguf': 'second' },
            status: 0,
            contains: ['skip   s-model (present + verified)', 'skip   s-model (file 2/2) (present + verified)'],
            absent: ['fetch  s-model', 'redo']
          }
        ],
        [
          '--only with an id no manifest carries exits 2 and names it (#767)',
          {
            manifests: [fetchable('a-model')],
            extra: [f('Only'), 'zz-model'],
            status: 2,
            contains: ["No model manifest with id 'zz-model'"],
            absent: ['fetch  a-model']
          }
        ],
        [
          '--only with a model that declares no download block exits 2 (#767)',
          {
            manifests: [sourceless('n-model'), fetchable('a-model')],
            extra: [f('Only'), 'n-model'],
            status: 2,
            contains: ["Model 'n-model' declares no download block"],
            absent: ['fetch  ']
          }
        ],
        // Half a download pair, which the validator refuses: the scripts fetched the half that had a source, and with
        // no top-level download read another file's url as the primary's (#767).
        [
          'half a pair: a top-level download and no mmproj.download is refused, --accept-license or not, and the run goes on (#767)',
          {
            manifests: [fetchable('h-model', { status: 'pending', extra: MMPROJ_NO_DOWNLOAD }), fetchable('a-model')],
            extra: [f('AcceptLicense')],
            status: 1,
            refused: true,
            contains: ['fetch  a-model', 'Planned 2 | fetched 0 | skipped 0'],
            absent: ['fetch  h-model', 'note   h-model']
          }
        ],
        [
          'half a pair: an mmproj.download and no top-level download is refused (#767)',
          { manifests: [sourceless('h-model', MMPROJ_LINES)], status: 1, refused: true, contains: [], absent: ['fetch  h-model'] }
        ],
        [
          'half a pair: a top-level download and no files[0].download is refused, whatever is on disk (#767)',
          {
            manifests: [fetchable('h-model', { sha: sha256('bytes'), extra: FILES_NO_DOWNLOAD })],
            files: { 'models/chat/h-model.gguf': 'bytes' },
            status: 1,
            refused: true,
            contains: [],
            absent: ['fetch  h-model', 'skip   h-model']
          }
        ],
        [
          'half a pair: a files[0].download and no top-level download is refused (#767)',
          { manifests: [sourceless('h-model', FILES_LINES)], status: 1, refused: true, contains: [], absent: ['fetch  h-model'] }
        ]
      ]

      it.each(rows)('%s', (_title, row) => {
        const root = modelsTarget(row.manifests, row.files)
        const r = leg.run(`fetch-models.${leg.ext}`, [f('Target'), root, f('DryRun'), ...(row.extra ?? [])])
        const out = outputOf(r)
        expect(r.status, out).toBe(row.status)
        for (const text of row.contains) expect(out).toContain(text)
        for (const text of row.absent ?? []) expect(out).not.toContain(text)
        if (row.refused) {
          const refusals = row.manifests.flatMap((yaml) => {
            const doc = parseYaml(yaml) as { id: string }
            return validateManifest(doc).errors.map((error) => `BLOCK  ${doc.id}: ${error}`)
          })
          expect(refusals.length, 'the row must hold a manifest the validator refuses').toBeGreaterThan(0)
          for (const line of refusals) expect(out).toContain(line)
        }
        // A dry run writes nothing, and leaves what is there alone.
        if (!row.files) expect(existsSync(join(root, 'models'))).toBe(false)
        for (const [rel, content] of Object.entries(row.files ?? {})) {
          expect(readFileSync(join(root, ...rel.split('/')), 'utf8')).toBe(content)
        }
      })
    })

    // M18: the yaml on a drive is user-writable, so a tampered path must not write outside the root.
    describe('fetch-runtime escape guards (M18)', () => {
      const EXTRACT_TO = 'extract_to: runtime/llama.cpp/win'
      const OCR_DEST = 'dest: ocr/deu.traineddata.gz'
      const rows: Array<[string, string[], string, string, string]> = [
        ['a parent-relative extract_to is refused (exit 2)', [f('Os'), 'win'], EXTRACT_TO, 'extract_to: ../outside', 'extract_to escapes the drive root'],
        ['an absolute extract_to is refused (exit 2)', [f('Os'), 'win'], EXTRACT_TO, 'extract_to: /outside', 'extract_to escapes the drive root'],
        ['a drive-letter extract_to is refused (exit 2)', [f('Os'), 'win'], EXTRACT_TO, 'extract_to: C:/outside', 'extract_to escapes the drive root'],
        ['a parent-relative ocr dest is refused (exit 2)', [f('Family'), 'ocr'], OCR_DEST, 'dest: ../deu.traineddata.gz', 'ocr dest escapes the drive root'],
        ['an absolute ocr dest is refused (exit 2)', [f('Family'), 'ocr'], OCR_DEST, 'dest: /deu.traineddata.gz', 'ocr dest escapes the drive root']
      ]

      it.each(rows)('%s', (_title, args, from, to, message) => {
        const root = scratchTarget(REAL_SHA, (y) => y.replace(from, to))
        const r = leg.run(fetcher, [f('Target'), root, ...args, f('DryRun')])
        const out = outputOf(r)
        expect(r.status, out).toBe(2)
        expect(out).toContain(message)
        expect(existsSync(join(root, 'runtime'))).toBe(false)
        expect(existsSync(join(root, 'ocr'))).toBe(false)
      })
    })

    // A silent miss here would disable verification for good (the audited C1 bug).
    describe('fetch-runtime refuses a pin it cannot verify', () => {
      const drop = (line: string) => (y: string) => y.replace(line, '')
      const rows: Array<[string, (y: string) => string, string[], string]> = [
        ['a selected build with no url', drop('      url: https://example.invalid/llama-b9585-bin-win-vulkan-x64.zip\n'), [f('Os'), 'win'], "is missing 'url'"],
        ['a selected build with no sha256', drop(`      sha256: ${REAL_SHA}\n`), [f('Os'), 'win'], "is missing 'sha256'"],
        ['a selected build with no extract_to', drop('      extract_to: runtime/llama.cpp/win\n'), [f('Os'), 'win'], "is missing 'extract_to'"],
        ['an os with no build', (y) => y, [f('Os'), 'freebsd'], 'No runtime build for os=freebsd'],
        ['an arch with no build', (y) => y, [f('Os'), 'win', f('Arch'), 'arm64'], 'No runtime build for os=win arch=arm64'],
        ['a family the yaml does not declare', (y) => y, [f('Family'), 'whisper_cpp'], 'missing whisper_cpp.version'],
        // BSD seq counts DOWN from 0 to -1, so on macOS the selection loop read an unset build and died with exit 1 (#767).
        ['a family with a version and no builds', (y) => `${y}whisper_cpp:\n  version: v1.8.6\n  builds:\n`, [f('Family'), 'whisper_cpp', f('Os'), 'win'], 'No runtime build for os=win'],
        ['an ocr file with no url', drop('      url: https://example.invalid/deu.traineddata.gz\n'), [f('Family'), 'ocr'], "ocr.files (deu): missing 'url'"],
        ['a yaml with no ocr block', (y) => y.slice(0, y.indexOf('\nocr:\n') + 1), [f('Family'), 'ocr'], 'no ocr block']
      ]

      it.each(rows)('%s', (_title, edit, args, message) => {
        const root = scratchTarget(REAL_SHA, edit)
        const r = leg.run(fetcher, [f('Target'), root, ...args, f('DryRun')])
        const out = outputOf(r)
        expect(r.status, out).toBe(2)
        expect(out).toContain(message)
      })
    })

    describe('fetch-runtime re-fetches what the marker cannot vouch for', () => {
      const markerFile = (root: string): string => join(root, 'runtime', 'llama.cpp', 'win', '.hilbertraum-runtime.json')
      const withMarker = (fields: Record<string, string>) => (root: string) =>
        writeFileSync(markerFile(root), JSON.stringify({ version: 'b9585', backend: 'vulkan', os: 'win', arch: 'x64', ...fields }))
      const markers: Array<[string, (root: string) => void]> = [
        ['a stale version', withMarker({ version: 'b1' })],
        ['a stale backend', withMarker({ backend: 'cpu' })],
        ['a missing marker', (root) => rmSync(markerFile(root))],
        ['an unreadable marker', (root) => writeFileSync(markerFile(root), 'not json')],
        // #1028: the app refuses a marker that is there but is not one it can read as damaged engine files, so a re-run
        // must fetch the engine again. The .sh twin read the version and backend out of a cut text and skipped it, and
        // both twins skipped a whole marker whose fields or entries had the wrong type.
        ['a marker cut short after its version and backend', (root) => writeFileSync(markerFile(root), '{"version":"b9585","backend":"vulkan","os":"win"')],
        ['a marker whose arch is not a string', (root) => writeFileSync(markerFile(root), JSON.stringify({ version: 'b9585', backend: 'vulkan', os: 'win', arch: 64 }))],
        [
          'a marker recording a file under a value that is not a SHA-256',
          (root) =>
            writeFileSync(markerFile(root), JSON.stringify({ version: 'b9585', backend: 'vulkan', os: 'win', arch: 'x64', binaries: { 'llama-server.exe': 'not-a-hash' } }))
        ],
        [
          'a marker whose binaries is no map',
          (root) => writeFileSync(markerFile(root), JSON.stringify({ version: 'b9585', backend: 'vulkan', os: 'win', arch: 'x64', binaries: ['llama-server.exe'] }))
        ],
        [
          'a marker whose binaries is null',
          (root) => writeFileSync(markerFile(root), JSON.stringify({ version: 'b9585', backend: 'vulkan', os: 'win', arch: 'x64', binaries: null }))
        ],
        // #1028 review round 2: more of what the app refuses and a twin read on. Each one reads its version and backend
        // as matching (or newer), so a twin that takes it for a marker skips the engine (or keeps it as newer).
        ['a marker with a raw control byte in a value', (root) => writeFileSync(markerFile(root), `{"version":"b9585","backend":"vulkan","os":"w${CTRL}n","arch":"x64"}`)],
        [
          'a marker with a raw control byte in a recorded name',
          (root) => writeFileSync(markerFile(root), `{"version":"b9585","backend":"vulkan","os":"win","arch":"x64","binaries":{"llama-${CTRL}erver.exe":"${REAL_SHA}"}}`)
        ],
        ['a marker with garbage between its fields', (root) => writeFileSync(markerFile(root), '{"version":"b9585","backend":"vulkan","os":"win","arch":"x64" @@@@ }')],
        ['a marker with a second object after its closing brace', (root) => writeFileSync(markerFile(root), '{"version":"b9585","backend":"vulkan","os":"win","arch":"x64"}{}')],
        ['a marker with NUL bytes after its closing brace', (root) => writeFileSync(markerFile(root), `{"version":"b9585","backend":"vulkan","os":"win","arch":"x64"}${NUL.repeat(4)}`)],
        ['a marker with a trailing comma', (root) => writeFileSync(markerFile(root), '{"version":"b9585","backend":"vulkan","os":"win","arch":"x64",}')],
        ['a marker in single quotes', (root) => writeFileSync(markerFile(root), "{'version':'b9585','backend':'vulkan','os':'win','arch':'x64'}")],
        ['a marker whose field names are capitalised', (root) => writeFileSync(markerFile(root), '{"Version":"b9585","Backend":"vulkan","OS":"win","Arch":"x64"}')],
        [
          'a marker whose hash ends in an escaped line break',
          (root) => writeFileSync(markerFile(root), `{"version":"b9585","backend":"vulkan","os":"win","arch":"x64","binaries":{"llama-server.exe":"${REAL_SHA}\\n"}}`)
        ],
        // L-4: a damaged marker of a NEWER build is fetched again too, never kept as newer than the pin (#873).
        ['a damaged marker of a newer build', (root) => writeFileSync(markerFile(root), JSON.stringify({ version: 'b99999', backend: 'vulkan', os: 'win', arch: 64 }))]
      ]

      it.each(markers)('%s: the present binary is re-fetched, not skipped', (_title, marker) => {
        const root = scratchTarget(REAL_SHA)
        installWinBuild(root, false)
        marker(root)
        const r = leg.run(fetcher, [f('Target'), root, f('Os'), 'win', f('DryRun')])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out, out).toContain('present but install marker is missing or differs')
        expect(out).not.toMatch(/skip \(/)
      })

      // #1028: commercial mode reads the recorded hashes too; a marker cut before its last brace still shows them all.
      it('a marker cut before its last brace is re-fetched in commercial mode too, not skipped (#1028)', () => {
        const root = scratchTarget(REAL_SHA)
        installWinBuild(root, true)
        writeFileSync(markerFile(root), readFileSync(markerFile(root), 'utf8').slice(0, -1))
        const r = leg.run(fetcher, [f('Target'), root, f('Os'), 'win', f('Commercial'), f('DryRun')])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out, out).toContain('present but install marker is missing or differs')
        expect(out).not.toMatch(/skip \(/)
      })

      // #1028: the whole-marker check must not refuse what the app reads: a byte-order mark an editor put in front, and
      // (review round 2, L-2) a field a later release adds after the map, an object holding a list.
      it.each<[string, (whole: string) => string, NodeJS.ProcessEnv?]>([
        ['behind a UTF-8 byte-order mark', (whole) => String.fromCharCode(0xfeff) + whole],
        ['with an unknown top-level object after its map', (whole) => `${whole.slice(0, -1)},"signature":{"alg":"x","of":["llama-server.exe"],"n":-1.5e3}}`],
        // Code review (CR-4): a field a later release adds may hold its own `version` (a signature's format, G-28); the
        // marker's own version is the top-level one, never the last `"version":"…"` on the line.
        ['with a nested version and backend after its map', (whole) => `${whole.slice(0, -1)},"signature":{"version":"1","backend":"ed25519"}}`],
        // Final review: a C1 control (U+0085, bytes C2 85) is no control character to JSON, so the app reads it, and so must
        // the .sh twin under a UTF-8 locale, where bash's [[:cntrl:]] matches it (its reader runs under LC_ALL=C).
        ['with a C1 control in an unknown field, under a UTF-8 locale', (whole) => `${whole.slice(0, -1)},"note":"a${C1}b"}`, { LC_ALL: UTF8_LOCALE }]
      ])('a whole marker %s is still skipped (#1028)', (_title, edit, env) => {
        const root = scratchTarget(REAL_SHA)
        installWinBuild(root, true)
        writeFileSync(markerFile(root), edit(readFileSync(markerFile(root), 'utf8')))
        const r = leg.run(fetcher, [f('Target'), root, f('Os'), 'win', f('DryRun')], env ? { env } : {})
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out, out).toMatch(/skip \(/)
      })

      // Final review: the scripts read a marker up to 64 KiB, far above what any writer writes (~5 KB for 52 files); a
      // larger one is fetched again without being read through (the .sh reader is plain bash, slow on a large text, and
      // a garbled 1 MiB file would have held the script for minutes). The app reads markers up to 1 MiB.
      it('a marker over the scripts’ 64 KiB cap is fetched again, not read through (#1028)', () => {
        const root = scratchTarget(REAL_SHA)
        installWinBuild(root, true)
        const whole = readFileSync(markerFile(root), 'utf8')
        // A well-formed marker the app reads (under its 1 MiB), made large by a later field of many short strings.
        writeFileSync(markerFile(root), `${whole.slice(0, -1)},"pad":[${Array<string>(40_000).fill('"x"').join(',')}]}`)
        const r = leg.run(fetcher, [f('Target'), root, f('Os'), 'win', f('DryRun')])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out, out).toContain('present but install marker is missing or differs')
        expect(out).not.toMatch(/skip \(/)
      })

      const kiwix: Array<[string, (root: string) => void, string[], string, boolean]> = [
        ['a half-installed multi-file family is re-fetched', (root) => installKiwixWin(root, ['kiwix-serve.exe'], KIWIX_WIN), [], 'one or more required files are missing', false],
        [
          'one required file with no recorded hash is re-fetched in commercial mode',
          (root) => installKiwixWin(root, KIWIX_WIN, KIWIX_WIN.slice(0, -1)),
          [f('Commercial')],
          'records no binary hash for one or more required files',
          false
        ],
        ['a complete family with every file hashed is skipped in commercial mode', (root) => installKiwixWin(root, KIWIX_WIN, KIWIX_WIN), [f('Commercial')], 'already installed', true]
      ]

      it.each(kiwix)('%s', (_title, install, commercial, line, skipped) => {
        const root = scratchTarget(REAL_SHA)
        install(root)
        const r = leg.run(fetcher, [f('Target'), root, f('Family'), 'kiwix_tools', f('Os'), 'win', f('Arch'), 'x64', f('DryRun'), ...commercial])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toContain(line)
        expect(/skip \(/.test(out)).toBe(skipped)
      })
    })

    // #873: an engine newer than the drive's pin was put there by a newer app (#516, #842); the script used to
    // re-fetch the drive's older pin over it. The table is shared with script-drift.test.ts's ordering row.
    describe('fetch-runtime keeps an engine newer than the drive pin (#873)', () => {
      const WHISPER_BLOCK = [
        'whisper_cpp:',
        '  version: v1.8.6',
        '  builds:',
        '    - os: win',
        '      arch: x64',
        '      backend: cpu',
        '      url: https://example.invalid/whisper-bin-x64.zip',
        `      sha256: ${REAL_SHA}`,
        '      extract_to: runtime/whisper.cpp/win',
        ''
      ].join('\n')
      const DIRS: Record<MarkerFamily, string[]> = {
        llama_cpp: ['llama.cpp', 'win'],
        whisper_cpp: ['whisper.cpp', 'win'],
        kiwix_tools: ['kiwix-tools', 'win']
      }
      const FILES: Record<MarkerFamily, readonly string[]> = {
        llama_cpp: ['llama-server.exe'],
        whisper_cpp: ['whisper-cli.exe'],
        kiwix_tools: KIWIX_WIN
      }

      it.each(MARKER_ROWS.map((row) => [row.title, row] as const))('%s', (_title, row) => {
        const root = scratchTarget(REAL_SHA, (y) => `${y}${WHISPER_BLOCK}`)
        const dir = join(root, 'runtime', ...DIRS[row.family], ...(row.cpuNet ? ['cpu'] : []))
        mkdirSync(dir, { recursive: true })
        for (const name of FILES[row.family]) writeFileSync(join(dir, name), 'fake')
        // #729: an install the script keeps still loses the tunnel program, as on the current-pin skip path.
        if (row.family === 'llama_cpp') writeFileSync(join(dir, 'llama-connect.exe'), 'tunnel')
        writeFileSync(join(dir, '.hilbertraum-runtime.json'), JSON.stringify({ ...row.marker, os: 'win', arch: 'x64' }))
        const args = [f('Target'), root, f('Family'), row.family, f('Os'), 'win', f('Arch'), 'x64', ...(row.cpuNet ? [f('Backend'), 'cpu'] : [])]
        const r = leg.run(fetcher, [...args, f('DryRun'), ...row.flags.map((flag) => f(flag))])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        if (row.expect === 'skip-newer') {
          expect(out).toContain(`${row.marker.version} is newer than this drive's pin ${row.pin}, installed by the app; pass ${f('AllowDowngrade')} to replace it`)
          expect(out).not.toContain('present but')
          expect(out.includes('would leave out: llama-connect.exe')).toBe(row.family === 'llama_cpp')
        } else {
          expect(out).toContain('present but')
          expect(out).not.toMatch(/skip \(/)
          expect(out).not.toContain('is newer than')
        }
        expect(out.includes(`commercial: replacing the newer ${row.marker.version} with the pinned ${row.pin}`)).toBe(row.expect === 'refetch-commercial')
      })
    })

    // App-update wave T2.10 (W-62, F-24, 10.17, 10.18): the golden install markers (MARKER_GOLDENS, beside MARKER_ROWS)
    // through this twin's reader, in both modes; assets.test.ts holds the app's readers to the same vectors. Each vector is
    // the marker of a copy whose files are all there and whose pin it matches, so "skip" means the twin read it as the
    // pinned install and "refetch" that it could not. fetch-runtime itself is not changed (it is release 1's reader).
    describe('fetch-runtime reads the golden install markers as release 1 does (T2.10, W-62)', () => {
      const { copy, record, vectors, relations } = MARKER_GOLDENS
      /** A drive pinned to the golden copy (its version, or `pin`), holding the copy's files (plus a vector's own) and `marker` (or a folder there). */
      const goldenDrive = (marker: Buffer | null | 'folder', pin = copy.version, files: Record<string, string> = {}): { root: string; dir: string } => {
        const root = scratchTarget(REAL_SHA, (y) => y.replace(`  version: ${copy.version}\n`, `  version: ${pin}\n`))
        const dir = join(root, ...copy.extractTo.split('/'))
        mkdirSync(dir, { recursive: true })
        for (const [name, bytes] of Object.entries({ ...copy.files, ...files })) writeFileSync(join(dir, name), bytes)
        if (marker === 'folder') mkdirSync(runtimeMarkerPath(dir))
        else if (marker) writeFileSync(runtimeMarkerPath(dir), marker)
        return { root, dir }
      }
      const verdictOf = (root: string, mode: 'default' | 'commercial', opts: { env?: NodeJS.ProcessEnv; scriptsDir?: string } = {}): string => {
        const r = leg.run(fetcher, [f('Target'), root, f('Os'), copy.os, f('DryRun'), ...(mode === 'commercial' ? [f('Commercial')] : [])], opts)
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        if (/skip \(llama-server\.exe already installed/.test(out)) return 'skip'
        if (/skip \(llama-server\.exe \S+ is newer than this drive's pin/.test(out)) return 'keep'
        return out.includes('llama-server.exe present but') ? 'refetch' : `neither:\n${out}`
      }

      it.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
        const env = v.shLocale === 'utf8' && leg.ext === 'sh' ? { LC_ALL: UTF8_LOCALE } : undefined
        // Round 2: a vector the .sh twin reads differently carries its verdict under `sh`.
        const want = leg.ext === 'sh' && v.sh ? v.sh : v.twins
        const marker = v.absent ? null : v.folder ? 'folder' : markerBytes(v)
        for (const mode of ['default', 'commercial'] as const) {
          expect(verdictOf(goldenDrive(marker, v.pin, v.files).root, mode, { env }), mode).toBe(want[mode])
        }
      })

      // Round 2 (the Fable QA's M-12): the version relation through this twin; assets.test.ts holds the app to the same rows.
      it.each(relations.map((r) => [r.name, r] as const))('the version relation: %s', (_name, r) => {
        for (const mode of ['default', 'commercial'] as const) {
          const { root, dir } = goldenDrive(null, r.pin)
          // Round 3: a row with no `marker` is the copy with no marker file.
          if (r.marker) writeRuntimeMarker(dir, { version: r.marker.version, backend: r.marker.backend, os: copy.os, arch: copy.arch, binaries: record.binaries })
          expect(verdictOf(root, mode), mode).toBe(r.twins[mode])
        }
      })

      // 10.18: the in-app stage writes its marker with writeRuntimeMarker, so this row is that writer's too.
      it("writeRuntimeMarker's marker of the copy is read as the pinned install in both modes", () => {
        const { root, dir } = goldenDrive(null)
        writeRuntimeMarker(dir, { ...record, os: copy.os })
        for (const mode of ['default', 'commercial'] as const) expect(verdictOf(root, mode), mode).toBe('skip')
      })

      // 10.18: the marker this twin writes after a real install (an archive of the copy behind a file:// URL, offline) is the
      // record, written exactly as writeRuntimeMarker writes it, so the other twin reads it as the row above shows on its leg.
      it('the marker this twin writes after an install is the record, in the bytes writeRuntimeMarker writes, read back by the app and by this twin', () => {
        const archive = makeZip(Object.entries(copy.files).map(([name, bytes]) => ({ name, data: Buffer.from(bytes) })))
        const source = join(mkdtempSync(join(tmpdir(), 'hilbertraum-golden-src-')), 'llama-golden-bin-win-vulkan-x64.zip')
        writeFileSync(source, archive)
        const zipSha = createHash('sha256').update(archive).digest('hex')
        const root = scratchTarget(zipSha, (y) => y.replace('https://example.invalid/llama-b9585-bin-win-vulkan-x64.zip', pathToFileURL(source).href))
        const scripts = isolatedScripts()
        const r = leg.run(fetcher, [f('Target'), root, f('Os'), copy.os], { env: downloadEnv(), scriptsDir: scripts })
        expect(r.status, outputOf(r)).toBe(0)
        const dir = join(root, ...copy.extractTo.split('/'))
        const text = readFileSync(runtimeMarkerPath(dir), 'utf8')
        const written = JSON.parse(text) as typeof record
        expect(written).toEqual(record)
        const canonical = mkdtempSync(join(tmpdir(), 'hilbertraum-golden-writer-'))
        writeRuntimeMarker(canonical, { ...written, os: copy.os })
        expect(text).toBe(readFileSync(runtimeMarkerPath(canonical), 'utf8'))
        expect(readRuntimeMarkerState(dir)).toEqual({ kind: 'marker', marker: record })
        expect(verdictOf(root, 'commercial', { scriptsDir: scripts })).toBe('skip')
      })

      // T3.8 (W-33; T3.12 review 1 M-2): the sell gate fails a file in an engine folder that the marker does not record, by
      // the walk an install records. A copy this twin installed (a subfolder and macOS metadata in its archive) passes it:
      // what the twin leaves out of its marker, the gate leaves out too.
      it('a copy this twin installed has every file of its folder in its marker, by the walk of the sell gate (T3.8)', async () => {
        const members: Record<string, string> = {
          ...copy.files,
          'backends/ggml-vulkan.dll': 'vulkan bytes',
          '._ggml.dll': 'AppleDouble',
          '.DS_Store': 'Finder',
          '__MACOSX/._llama-server.exe': 'AppleDouble'
        }
        const archive = makeZip(Object.entries(members).map(([name, bytes]) => ({ name, data: Buffer.from(bytes) })))
        const source = join(mkdtempSync(join(tmpdir(), 'hilbertraum-walk-src-')), 'llama-walk-bin-win-vulkan-x64.zip')
        writeFileSync(source, archive)
        const zipSha = createHash('sha256').update(archive).digest('hex')
        const root = scratchTarget(zipSha, (y) => y.replace('https://example.invalid/llama-b9585-bin-win-vulkan-x64.zip', pathToFileURL(source).href))
        const r = leg.run(fetcher, [f('Target'), root, f('Os'), copy.os], { env: downloadEnv(), scriptsDir: isolatedScripts() })
        expect(r.status, outputOf(r)).toBe(0)
        const dir = join(root, ...copy.extractTo.split('/'))
        expect(existsSync(join(dir, 'backends', 'ggml-vulkan.dll')), 'the subfolder was installed').toBe(true)
        const state = readRuntimeMarkerState(dir)
        expect(state.kind === 'marker' ? Object.keys(state.marker.binaries ?? {}).sort() : state).toEqual(['backends/ggml-vulkan.dll', 'ggml.dll', 'llama-server.exe'])
        expect(existsSync(join(dir, '._ggml.dll')), 'the metadata is on the disk, so the gate has it to leave out').toBe(true)
        // The pin as the gate reads it (the file:// URL the twin fetched from is no URL a pin may hold; the gate reads none).
        const pin = validateRuntimeSources(parseYaml(runtimeSourcesYaml(zipSha))).sources
        expect(pin, 'the pin validates').toBeDefined()
        const res = await assertCommercialDrive(root, [], pin, null, null)
        expect(res.checks.runtimeCurrent, 'the other pinned builds are not installed: the engine check ran').toBe(false)
        expect(res.problems.filter((p) => p.startsWith('runtime build win/x64 vulkan:'))).toEqual([])
        expect(res.checks.runtimeHashed).toBe(true)
      })
    })

    // build-commercial-drive provisions every OS from one host, so it leans on both rules. Each CI leg has
    // one discriminating row: mac on x64 hosts, linux on the arm64 macOS runner.
    describe('fetch-runtime picks a build', () => {
      const rows: Array<[string, string[], string, string]> = [
        ['the default is the first build listed for the OS', [f('Os'), 'win'], 'win/x64 vulkan', 'runtime/llama.cpp/win'],
        ['--os alone ignores the host arch (mac)', [f('Os'), 'mac'], 'mac/arm64 metal', 'runtime/llama.cpp/mac'],
        ['--os alone ignores the host arch (linux)', [f('Os'), 'linux'], 'linux/x64 vulkan', 'runtime/llama.cpp/linux'],
        ['--backend cpu selects the safety net', [f('Os'), 'win', f('Backend'), 'cpu'], 'win/x64 cpu', 'runtime/llama.cpp/win/cpu']
      ]

      it.each(rows)('%s', (_title, args, build, dir) => {
        const root = scratchTarget(REAL_SHA)
        const r = leg.run(fetcher, [f('Target'), root, ...args, f('DryRun')])
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toContain(`build: ${build} @ b9585`)
        const into = out.replace(/\\/g, '/').split(/\r?\n/).find((l) => l.includes('into:'))
        expect(into?.trim().endsWith(dir), into).toBe(true)
      })
    })

    // The positive is what makes every NOT SELLABLE row mean something: a gate that can never pass would
    // pass all of them. The drive holds one weight and at most one OCR file.
    describe('build-commercial-drive verdict on a complete scratch drive (#233, #234)', () => {
      // A Kit build hands the builder the release's envelope; without it the builder refuses the verdict by its own line
      // (T5.10 review M-1, the stand-in row below), so the runs here pass SELLABLE_RELEASE's.
      const verify = (root: string) => leg.run(builder, [f('Target'), root, f('VerifyOnly'), f('Platforms'), 'win-x64', f('ReleaseEnvelope'), SELLABLE_RELEASE.envelopePath])
      const rm = (root: string, rel: string): void => rmSync(join(root, ...rel.split('/')), { recursive: true })
      const appendOcr = (root: string): void =>
        appendFileSync(join(root, 'model-manifests', 'runtime-sources.yaml'), ocrBlock(sha256('deu')))

      /** T5.10 (D9): through the real tool, only the release-bound checks fail, and the native pre-flight found nothing. */
      const expectOnlyReleaseBound = (r: ReturnType<typeof verify>): void => {
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(failingChecks(out), out).toEqual(RELEASE_BOUND_CHECKS)
        expect(nativeProblems(out), out).toEqual(['    - canonical gate: not sellable (exit 1, see above)'])
        expect(out).not.toContain('SELLABLE: canonical gate passed')
      }

      // T5.10 (D9): _Was:_ "reaches SELLABLE from the canonical verdict (exit 0)"; the SELLABLE positive is the next row's.
      it.skipIf(!toolBuilt)('a complete drive: the real gate tool fails only the release-bound checks, the pre-flight nothing (T5.10)', () => {
        expectOnlyReleaseBound(verify(sellableDrive()))
      })

      // T5.10 (D1): the positive every NOT SELLABLE row leans on. This tree's gate tool, trusting a test key, placed in an
      // isolated scripts root (the working tree's builders): without the envelope the drive is NOT SELLABLE by that line
      // alone, with it SELLABLE from the canonical verdict.
      it('a complete drive reaches SELLABLE with its release envelope, through this tree’s gate tool trusting a test key (T5.10, D1)', async () => {
        const scripts = isolatedScripts()
        placeGateTool(await testGateTool(), scripts, APP_VERSION)
        const root = sellableDrive()
        const args = [f('Target'), root, f('VerifyOnly'), f('Platforms'), 'win-x64']
        const without = leg.run(builder, args, { scriptsDir: scripts })
        const outWithout = outputOf(without)
        expect(without.status, outWithout).toBe(1)
        expect(failingChecks(outWithout), outWithout).toEqual(['releaseEnvelopeVerified', 'releaseFilesMatch'])
        expect(outWithout).toContain(
          "  - no release envelope given — pass the release's hilbertraum-release.dsse.json: build-commercial-drive -ReleaseEnvelope / --release-envelope <path>"
        )
        // A relative path, from the folder the envelope was downloaded into (the .ps1 makes it absolute as it does -Target).
        const r = leg.run(builder, [...args, f('ReleaseEnvelope'), 'hilbertraum-release.dsse.json'], { scriptsDir: scripts, cwd: dirname(SELLABLE_RELEASE.envelopePath) })
        const out = outputOf(r)
        expect(r.status, out).toBe(0)
        expect(out).toContain(`  release keys: 1 embedded (${TEST_SIGNER.id.slice(0, 8)})`)
        expect(out).toContain('SELLABLE: every check passed (26 checks).') // T8.9: _Was:_ 24 checks
        expect(out).toContain(`SELLABLE: canonical gate passed for win-x64 at ${APP_VERSION}.`)
        expect(out).not.toContain('NOT SELLABLE')
      })

      // T5.10 review M-1: a gate tool built before T5.10 (left in out/tools, which survives every checkout) knows no
      // envelope and passes such a drive; the builders cannot tell which tool they ran. Without the envelope each builder
      // adds its own line, whatever the tool answers. The stand-in exits 0 for any command line, so given the flag the same
      // run reaches SELLABLE from it: the builder's line is what refuses (with the flag, a pre-T5.10 tool stops at its
      // unknown argument, exit 2).
      it('without the release envelope the builder refuses the verdict by its own line, whatever the gate tool answers (T5.10 review M-1)', () => {
        const scripts = isolatedScripts()
        const standIn = join(mkdtempSync(join(tmpdir(), 'hilbertraum-script-standin-gate-')), 'assert-commercial-drive.mjs')
        writeFileSync(standIn, "console.log('a stand-in gate tool: it judges nothing and exits 0')\n")
        placeGateTool(standIn, scripts, APP_VERSION)
        const root = sellableDrive()
        const args = [f('Target'), root, f('VerifyOnly'), f('Platforms'), 'win-x64']
        const without = leg.run(builder, args, { scriptsDir: scripts })
        const out = outputOf(without)
        expect(out).toContain('a stand-in gate tool: it judges nothing and exits 0')
        expect(without.status, out).toBe(1)
        expect(nativeProblems(out), out).toEqual(['    - no release envelope given: pass -ReleaseEnvelope / --release-envelope <path>'])
        expect(out).not.toContain('SELLABLE: canonical gate passed')
        const given = leg.run(builder, [...args, f('ReleaseEnvelope'), SELLABLE_RELEASE.envelopePath], { scriptsDir: scripts })
        expect(given.status, outputOf(given)).toBe(0)
        expect(outputOf(given)).toContain(`SELLABLE: canonical gate passed for win-x64 at ${APP_VERSION}.`)
      })

      // F-8, G-14 built the simpler way: the native pre-flight reads `network.allow_update_checks` only, so neither the
      // Kit's `updates.allow_online_check: true` nor an administrator's install keys trip it, and the canonical gate agrees.
      // T5.10 (D9): the gate agrees by failing only the release-bound checks. _Was:_ "reaches SELLABLE (exit 0)".
      it.skipIf(!toolBuilt).each<[string, Record<string, unknown>]>([
        ["the Kit's policy", {}],
        ["the Kit's policy with an admin's allow_user_install false", { allow_user_install: false }]
      ])('%s: no pre-flight line, and the gate fails only the release-bound checks (T5.10)', (_title, extra) => {
        const root = sellableDrive()
        const policy = buildPolicyJson({ kit: true })
        expect(policy.updates, 'the Kit literal carries the block').toStrictEqual({ allow_online_check: true })
        writeDriveFile(root, 'config/policy.json', JSON.stringify({ ...policy, updates: { ...policy.updates, ...extra } }, null, 2))
        expectOnlyReleaseBound(verify(root))
      })

      // The positive behind the two ocr flips below: a pre-flight that called every OCR file a mismatch would pass both.
      // The sh pre-flight also died with no verdict on the second file, or on a key after the block (#765); and on Git
      // Bash it hashed by filename, so a backslash target read every file as a mismatch. T5.10 (D9): _Was:_ "reach SELLABLE".
      it.skipIf(!toolBuilt).each<[string, string[], string]>([
        ['one ocr file', ['deu'], ''],
        ['two ocr files', ['deu', 'eng'], ''],
        ['the committed three, osd included', ['deu', 'eng', 'osd'], ''],
        ['an ocr file followed by another top-level key', ['deu'], 'future_family:\n  version: 1\n']
      ])('%s with the pinned bytes: no pre-flight line, and the gate fails only the release-bound checks (T5.10)', (_title, langs, after) => {
        const root = sellableDrive()
        appendFileSync(join(root, 'model-manifests', 'runtime-sources.yaml'), ocrFilesBlock(langs) + after)
        for (const lang of langs) writeDriveFile(root, `ocr/${lang}.traineddata.gz`, lang)
        expectOnlyReleaseBound(verify(root))
      })

      const flips: Array<[string, (root: string) => void, string]> = [
        ['encryption off', (root) => patchPolicy(root, 'workspace', 'encryption_required', false), 'policy: encryption not required'],
        ['plaintext on', (root) => patchPolicy(root, 'workspace', 'allow_plaintext_dev_mode', true), 'policy: plaintext allowed'],
        ['update checks on', (root) => patchPolicy(root, 'network', 'allow_update_checks', true), 'policy: update checks allowed'],
        ['telemetry on', (root) => patchPolicy(root, 'network', 'allow_telemetry', true), 'policy: telemetry allowed'],
        ['sha256 match off', (root) => patchPolicy(root, 'models', 'require_sha256_match', false), 'policy: sha256 match not required'],
        ['a workspace database', (root) => writeDriveFile(root, 'workspace/hilbertraum.sqlite.enc', 'db'), 'user data present: workspace/hilbertraum.sqlite.enc'],
        // T3.8 (W-33): a start on a prepared drive writes updates/update.log, so a Kit that was started before it shipped.
        ['a started drive', (root) => writeDriveFile(root, 'updates/update.log', 'started'), 'user data present: updates/update.log'],
        ['an imported document', (root) => writeDriveFile(root, 'workspace/documents/a.enc', 'doc'), 'user data present: workspace/documents/*'],
        ['no app skills', (root) => rm(root, 'app-skills'), 'no app skills provisioned'],
        ['a user skill', (root) => writeDriveFile(root, 'user-skills/mine/SKILL.md', 'skill'), 'user skill present on a drive meant to ship empty: user-skills/mine'],
        [
          'a pending license review',
          (root) =>
            writeDriveFile(
              root,
              'model-manifests/drive-model.yaml',
              manifestYaml(
                { id: 'drive-model', localPath: 'models/chat/drive-model.gguf', sha256: sha256('weight bytes'), status: 'pending' },
                [BUNDLED]
              )
            ),
          'license_review not approved: drive-model'
        ],
        ['an empty notice', (root) => writeDriveFile(root, 'DRIVE-NOTICES.md', ''), 'license/attribution artifact missing or empty at the drive root: DRIVE-NOTICES.md'],
        ['a missing engine binary', (root) => rm(root, 'runtime/llama.cpp/win/cpu/llama-server.exe'), 'runtime: llama-server.exe missing under runtime/llama.cpp/win/cpu'],
        ['a missing install marker', (root) => rm(root, 'runtime/llama.cpp/mac/.hilbertraum-runtime.json'), 'runtime: no .hilbertraum-runtime.json install marker under runtime/llama.cpp/mac'],
        [
          'a stale install marker',
          (root) =>
            writeDriveFile(
              root,
              'runtime/whisper.cpp/win/.hilbertraum-runtime.json',
              JSON.stringify({ version: 'v0.0.1', backend: 'cpu', os: 'win', arch: 'x64' })
            ),
          'runtime: runtime/whisper.cpp/win marker does not match the pinned'
        ],
        ['a missing ocr file', appendOcr, 'ocr: ocr/deu.traineddata.gz missing'],
        [
          'an ocr file with the wrong bytes',
          (root) => {
            appendOcr(root)
            writeDriveFile(root, 'ocr/deu.traineddata.gz', 'other')
          },
          'ocr: ocr/deu.traineddata.gz checksum mismatch'
        ],
        ['a changed weight', (root) => writeDriveFile(root, 'models/chat/drive-model.gguf', 'other'), `weights: verify-models ${f('Kit')} failed`]
      ]

      // Four spaces: the native list. The tool's own list has two.
      it.skipIf(!toolBuilt).each(flips)('%s: the pre-flight refuses it', (_title, flip, line) => {
        const root = sellableDrive()
        flip(root)
        const r = verify(root)
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('NOT SELLABLE')
        expect(out).toContain(`    - ${line}`)
        expect(out).not.toContain('SELLABLE: canonical gate passed')
      })

      /** The native pre-flight's user-data lines (both families), whole and sorted. */
      const nativeUserData = (out: string): string[] =>
        out
          .split(/\r?\n/)
          .map((l) => l.trimEnd())
          .filter((l) => l.startsWith('    - user data '))
          .sort()

      // #893: a hand-wiped drive that kept files beside the workspace, in logs/ or in config/. The pre-flight names each one,
      // a file in a sub-folder by its folder and a link by its own name (never followed: its target here is an empty folder),
      // a config file in any case and with any suffix, and a dot file. One combined row per leg: a verify run is slow on the
      // Windows runner (#458).
      it.skipIf(!toolBuilt)('a used drive: the pre-flight names every leftover (#893)', () => {
        const root = sellableDrive()
        for (const rel of [
          'workspace/hilbertraum.sqlite.recovery',
          'workspace/hilbertraum.sqlite.tmp',
          'workspace/images/a.enc',
          'workspace/.write-test-1',
          'config/working-copy-lost.json',
          'config/Workspace.json.tmp',
          'logs/app.log.enc'
        ]) {
          writeDriveFile(root, rel, 'x')
        }
        const linkTarget = mkdtempSync(join(tmpdir(), 'hilbertraum-script-link-'))
        symlinkSync(linkTarget, join(root, 'workspace', 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
        const r = verify(root)
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('NOT SELLABLE')
        // Whole lines: `…sqlite.tmp` must not pass for `…sqlite`, and the empty folders sellableDrive() lays out stay unnamed.
        expect(nativeUserData(out), out).toEqual(
          [
            'config/Workspace.json.tmp',
            'config/working-copy-lost.json',
            'logs/app.log.enc',
            'workspace/.write-test-1',
            'workspace/hilbertraum.sqlite.recovery',
            'workspace/hilbertraum.sqlite.tmp',
            'workspace/images/*',
            'workspace/linked'
          ].map((rel) => `    - user data present: ${rel}`)
        )
      })

      // #893: the pre-flight read a folder it could not list, or a file where the folder belongs, as empty. It refuses each
      // and names it: logs/ and a workspace sub-folder that hold a file, and a config/ whose policy still opens by its path.
      it.skipIf(!toolBuilt || !canMakeUnreadable)('a drive the pre-flight cannot look into: it names each folder (#893)', () => {
        const root = sellableDrive()
        writeDriveFile(root, 'logs/app.log', 'x')
        writeDriveFile(root, 'workspace/documents/a.enc', 'x')
        const undo = [
          makeUnreadable(join(root, 'logs')),
          makeUnreadable(join(root, 'workspace', 'documents')),
          makeUnreadable(join(root, 'config'), { traverse: true })
        ]
        try {
          const r = verify(root)
          const out = outputOf(r)
          expect(r.status, out).toBe(1)
          expect(out).toContain('NOT SELLABLE')
          expect(nativeUserData(out), out).toEqual(
            ['config/', 'logs/', 'workspace/documents/'].map((rel) => `    - user data unreadable: ${rel}`)
          )
        } finally {
          for (const u of undo) u()
        }
      })

      it.skipIf(!toolBuilt)('a drive whose workspace and logs are files: the pre-flight names each (#893)', () => {
        const root = sellableDrive()
        for (const dir of ['workspace', 'logs']) {
          rm(root, dir)
          writeDriveFile(root, dir, 'x')
        }
        const r = verify(root)
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('NOT SELLABLE')
        expect(nativeUserData(out), out).toEqual(
          ['logs (not a folder)', 'workspace (not a folder)'].map((rel) => `    - user data unreadable: ${rel}`)
        )
      })

      // A POSIX name may hold a newline. Each entry is one name, as the TS gate reads it: an empty folder named so is no user
      // data, and `x<newline>workspace.json` is no vault descriptor, so the drive stays SELLABLE. Windows names hold none.
      // T5.10 (D9): "SELLABLE" through the real tool is now "only the release-bound checks fail". _Was:_ exit 0, SELLABLE.
      it.skipIf(!toolBuilt || process.platform === 'win32')('names holding a newline are one entry each: no pre-flight line, only the release-bound checks fail (#893; T5.10)', () => {
        const root = sellableDrive()
        mkdirSync(join(root, 'workspace', 'new\nline'))
        writeDriveFile(root, 'config/x\nworkspace.json', 'x')
        const r = verify(root)
        const out = outputOf(r)
        expect(nativeUserData(out), out).toEqual([])
        expectOnlyReleaseBound(r)
      })

      it.skipIf(!toolBuilt || process.platform === 'win32')(
        'a config/ name that is not UTF-8 is one entry: the gate still gives its verdict (#919)',
        (ctx) => {
          const root = sellableDrive()
          const odd = Buffer.concat([Buffer.from(join(root, 'config') + '/'), Buffer.from([0xff]), Buffer.from('x')])
          try {
            writeFileSync(odd, '')
          } catch (e) {
            // A file system that refuses a name that is not valid UTF-8 (APFS: EILSEQ; others EINVAL, ENOENT-style
            // refusals) cannot hold the row's premise. Any other error is a real failure.
            const code = (e as NodeJS.ErrnoException).code
            if (code === 'EILSEQ' || code === 'EINVAL') return ctx.skip()
            throw e
          }
          try {
            const stubs = mkdtempSync(join(tmpdir(), 'hilbertraum-bsd-tr-'))
            writeFileSync(join(stubs, 'tr'), BSD_TR_STAND_IN)
            chmodSync(join(stubs, 'tr'), 0o755)
            const r = leg.run(builder, [f('Target'), root, f('VerifyOnly'), f('Platforms'), 'win-x64', f('ReleaseEnvelope'), SELLABLE_RELEASE.envelopePath], {
              env: { PATH: `${stubs}${delimiter}${process.env.PATH ?? ''}`, LANG: 'C.UTF-8', LC_ALL: '', LC_CTYPE: '' }
            })
            const out = outputOf(r)
            // T5.10 (D9): the gate gives its verdict, failing only the release-bound checks. _Was:_ exit 0, SELLABLE.
            expectOnlyReleaseBound(r)
            expect(nativeUserData(out), out).toEqual([])
          } finally {
            // Unlink through the same bytes, so the scratch root can always be removed.
            rmSync(odd, { force: true })
          }
        }
      )

      // #766: a Kit ships its bundled set plus any model with a file on the drive, and lists every other manifest for in-app
      // download. The pre-flight and the canonical gate both leave a catalog model alone, and both refuse a drive that ships
      // something unverified or unreviewed, or bundles nothing.
      const addManifest = (root: string, id: string, o: { sha?: string; status?: string; extra?: string[] } = {}): void => {
        writeDriveFile(
          root,
          `model-manifests/${id}.yaml`,
          manifestYaml({ id, localPath: `models/chat/${id}.gguf`, sha256: o.sha ?? PLACEHOLDER, status: o.status }, o.extra)
        )
      }

      // T5.10 (D9): _Was:_ "the drive stays SELLABLE" (exit 0); through the real tool only the release-bound checks fail.
      it.skipIf(!toolBuilt)('a catalog model with no file on the drive is listed, not verified: no pre-flight line, only the release-bound checks fail (#766; T5.10)', () => {
        const root = sellableDrive()
        addManifest(root, 'catalog-model', { status: 'pending' })
        const r = verify(root)
        const out = outputOf(r)
        expect(out).toMatch(/CATALOG\s+catalog-model/)
        expectOnlyReleaseBound(r)
      })

      const kitWeights = `    - weights: verify-models ${f('Kit')} failed`
      const shipped: Array<[string, (root: string) => void, string[]]> = [
        [
          'a catalog model whose weight is on the drive, with an open review',
          (root) => addManifest(root, 'catalog-model', { status: 'pending', sha: writeDriveFile(root, 'models/chat/catalog-model.gguf', 'c') }),
          [
            '    - license_review not approved: catalog-model',
            'not bundled, its weight is on the drive: delete models/chat/catalog-model.gguf to list it for in-app download',
            'model "catalog-model" license_review.status is "pending"',
            'It is not bundled and ships only because a file of it is on the drive'
          ]
        ],
        [
          'a catalog model with only its projector on the drive',
          (root) =>
            addManifest(root, 'proj-model', {
              extra: ['mmproj:', '  local_path: models/chat/proj-model-mmproj.gguf', `  sha256: ${writeDriveFile(root, 'models/chat/proj-model-mmproj.gguf', 'p')}`]
            }),
          [kitWeights, 'weight "proj-model" is not VERIFIED (status: missing']
        ],
        [
          'a catalog model with only an extra file on the drive',
          (root) =>
            addManifest(root, 'shard-model', {
              extra: ['files:', '  - local_path: models/chat/shard-model-2.gguf', `    sha256: ${writeDriveFile(root, 'models/chat/shard-model-2.gguf', 's')}`]
            }),
          [kitWeights, 'weight "shard-model" is not VERIFIED (status: missing']
        ],
        [
          'a bundled model missing from the drive',
          (root) => addManifest(root, 'bundled-model', { sha: REAL_SHA, extra: [BUNDLED] }),
          [kitWeights, 'weight "bundled-model" is not VERIFIED (status: missing']
        ],
        // 10.12 (W-62 (b), sheet decision 8): both gates refuse a Kit holding a manifest its own app cannot use, and neither
        // counts that weight: verify-models --kit fails on the skip, the canonical gate names the manifest.
        [
          'a bundled manifest for a newer HilbertRaum, its weight on the drive (W-62 (b))',
          (root) => addManifest(root, 'newer-model', { sha: writeDriveFile(root, 'models/chat/newer-model.gguf', 'n'), extra: [BUNDLED, 'min_app_version: 99999.0.0'] }),
          [kitWeights, 'KIT: 1 manifest(s) need a newer HilbertRaum', 'model manifest for a newer HilbertRaum']
        ],
        [
          'no bundled model, though the one weight on the drive verifies',
          (root) =>
            writeDriveFile(
              root,
              'model-manifests/drive-model.yaml',
              manifestYaml({ id: 'drive-model', localPath: 'models/chat/drive-model.gguf', sha256: sha256('weight bytes') })
            ),
          ['KIT: no bundled model', kitWeights, 'no bundled model (bundled_on_preconfigured_drive: true)']
        ]
      ]

      it.skipIf(!toolBuilt).each(shipped)('%s: NOT SELLABLE from both gates (#766)', (_title, edit, lines) => {
        const root = sellableDrive()
        edit(root)
        const r = verify(root)
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        for (const line of lines) expect(out).toContain(line)
        expect(out).not.toContain('SELLABLE: canonical gate passed')
      })

      it.skipIf(!toolBuilt)('a drive only the canonical gate refuses is NOT SELLABLE', () => {
        const root = sellableDrive()
        rmSync(join(root, `HilbertRaum-${APP_VERSION}-portable.exe`))
        const r = verify(root)
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain('no app artifact at the drive root')
        expect(out).toContain('    - canonical gate: not sellable (exit 1')
        expect(out).not.toContain('SELLABLE: canonical gate passed')
      })

      // T3.3b F4 end to end (T3.8): apps copied by hand after the skip-package flag leave a record without an app version,
      // and the verify-only check writes nothing, so it refuses the drive and names the way out; after that one command
      // the same check passes. Neither check touched the record or the support end.
      // T5.10 (D9): after the helper, only the release-bound checks fail through the real tool. _Was:_ "SELLABLE once the
      // record helper ran" (exit 0).
      it.skipIf(!toolBuilt)('a record without an app version: NOT SELLABLE with the way out, the record line gone once the record helper ran (T3.8; T5.10)', () => {
        const root = sellableDrive()
        const record = join(root, 'config', 'drive-release.json')
        const stamp = join(root, 'config', 'kit-support.txt')
        writeFileSync(record, `${JSON.stringify({ format: 1, systems: [], files: [] }, null, 2)}\n`)
        writeDriveFile(root, 'config/drive.json', '{}') // the helper writes only on a prepared drive
        const before = [readFileSync(record), readFileSync(stamp)]
        const r = verify(root)
        const out = outputOf(r)
        expect(r.status, out).toBe(1)
        expect(out).toContain(
          '  - config/drive-release.json records no app version — the apps were copied onto the drive after the record was ' +
            'written: write it again: node --no-warnings scripts/lib/write-drive-release.mjs --target <drive root>, then run ' +
            'the check again (-VerifyOnly / --verify-only writes nothing)'
        )
        expect([readFileSync(record), readFileSync(stamp)], 'the check wrote nothing').toEqual(before)
        const helper = spawnSync(process.execPath, ['--no-warnings', join(REPO_ROOT, 'scripts', 'lib', 'write-drive-release.mjs'), '--target', root], {
          encoding: 'utf8'
        })
        expect(helper.status, outputOf(helper)).toBe(0)
        const again = verify(root)
        expectOnlyReleaseBound(again)
        expect(outputOf(again)).not.toContain('config/drive-release.json')
        expect(readFileSync(stamp), 'the support end as it was').toEqual(before[1])
      })
    })

    // The whole dry pipeline (six child fetch runs, all dry) takes ~30 s per leg and needs
    // -AcceptLicense to get past the license-blocked model in step 2 — opt in locally.
    describe.skipIf(!process.env.HILBERTRAUM_SCRIPT_DRY_RUN)('full -DryRun pipeline (opt-in)', () => {
      it.skipIf(!toolBuilt)(
        'a dry run reaches the canonical verdict: NOT SELLABLE on an empty target',
        () => {
          const root = scriptRoot('script-dry-')
          const r = leg.run(builder, [f('Target'), root, f('AcceptLicense'), f('DryRun'), f('SupportEnd'), SUPPORT_END], { timeoutMs: 240_000 })
          const out = outputOf(r)
          expect(r.status, out).toBe(1)
          expect(out).toContain('NOT SELLABLE')
          expect(out).toContain('[7]')
          expect(out).toContain('assert-commercial-drive:')
          expect(out).not.toContain('Done. Test the drive')
        },
        testBudgetMs(300_000)
      )
    })
  })
}
