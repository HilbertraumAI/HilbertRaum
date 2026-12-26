import { expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { makeTarGz, makeUstarFile, ustarMember, type TarEntry } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'
import { DESKTOP_ROOT, filesUnder } from '../helpers/repo-files'
import {
  approved,
  assetOf,
  cdWorld,
  describeTools,
  download,
  emptyGitConfig,
  ENVELOPE_NAME,
  expectLine,
  gitEnv,
  gitIn,
  hex,
  load,
  MIRROR,
  mirrorDownload,
  refusedCheck,
  RELEASE,
  RELEASE1,
  runCheck,
  STAND_IN_HOOK,
  supportedEntry,
  type CdOptions,
  type CdWorld,
  type CheckOptions,
  type CheckRun,
  type StandInFetch
} from '../helpers/release-tooling-scenarios'

// ---- the toolchain archive (T5.12; W-60, O14, O16; record §9.9 "The archive tool", §5.10) --------------------------------
//
// scripts/release/archive-toolchain.mjs downloads what a Kit tag pins to a hash and copies what no pin covers. The rows run
// it over a throw-away git checkout made here (its package-lock.json, package.json, release.yml and runtime-sources.yaml
// written by the row, every pin the hash of stand-in bytes made here, never a real file's) with a stand-in io that answers
// each pinned address with those bytes and records every request; the addresses and the expected records are stated here,
// never taken from the tool. The CLI rows run it as the owner does, a child process, with STAND_IN_HOOK in place of node's
// fetch. Nothing reaches the network.

interface ArchiveIo {
  print(line: string): void
  download(url: string, path: string, maxBytes: number): Promise<{ status: number }>
}
interface ArchiveOptions {
  tag: string
  checkout: string
  nodeVersion: string
  /** Each build leg's electron-builder cache, its run artifact's file electron-builder-cache-<leg>.tar (T5.7 M-4; _Was:_ one folder, `electronBuilderCache`). */
  electronBuilderCacheWin?: string
  electronBuilderCacheMac?: string
  electronBuilderCacheLinux?: string
  buildLogs: string
  walkBuild?: string
  out: string
}
interface ArchiveModule {
  archiveToolchain(options: ArchiveOptions, io: ArchiveIo): Promise<{ files: number; missing: number }>
  ArchiveRefusal: new (message: string) => Error
  parseArgs(argv: string[]): unknown
  HELP: string
}
const archiveTool = await load<ArchiveModule>('archive-toolchain.mjs')
const ARCHIVE_TOOLCHAIN = join(RELEASE, 'archive-toolchain.mjs')

const AR_TAG = 'v1.2.0'
const AR_ELECTRON = '43.8.10'
const AR_NODE = '24.11.1'
const AR_MANIFEST = 'toolchain-archive.json'
/**
 * The bytes the stand-in host answers for an address (made here; a pin in the checkout is their hash). The macOS Node
 * installer's are larger than one 64 KiB chunk of STAND_IN_HOOK's answers, so the CLI rows hold that every chunk is kept.
 */
const standInBytes = (url: string): Buffer => {
  const text = Buffer.from(`a stand-in made here for ${url}\n`, 'utf8')
  return url.endsWith('.pkg') ? Buffer.concat([text, Buffer.alloc(200_000, 0x2e)]) : text
}
const sri = (bytes: Buffer, algorithm = 'sha512'): string => `${algorithm}-${createHash(algorithm).update(bytes).digest('base64')}`
const AR_NPM = {
  electron: `https://registry.npmjs.org/electron/-/electron-${AR_ELECTRON}.tgz`,
  tool: 'https://registry.npmjs.org/@scope/tool/-/tool-2.0.0.tgz',
  leftPad: 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz'
} as const
const AR_ENGINES = {
  llamaWin: 'https://github.com/ggml-org/llama.cpp/releases/download/b12110/llama-b12110-bin-win-vulkan-x64.zip',
  llamaLinux: 'https://github.com/ggml-org/llama.cpp/releases/download/b12110/llama-b12110-bin-ubuntu-x64.tar.gz',
  whisperWin: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.6/whisper-bin-x64.zip',
  kiwixLinux: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_linux-x86_64-3.8.1.tar.gz',
  kiwixSource: 'https://download.openzim.org/release/libzim/libzim-9.4.0.tar.xz',
  ocrEng: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz'
} as const
/** The Electron zips of the systems a release ships, and Node's files for the release legs' systems (record §9.9). */
const AR_ELECTRON_FILES = [`electron-v${AR_ELECTRON}-win32-x64.zip`, `electron-v${AR_ELECTRON}-darwin-arm64.zip`, `electron-v${AR_ELECTRON}-linux-x64.zip`]
const AR_NODE_FILES = [`node-v${AR_NODE}-win-x64.zip`, `node-v${AR_NODE}-x64.msi`, `node-v${AR_NODE}-darwin-arm64.tar.gz`, `node-v${AR_NODE}.pkg`, `node-v${AR_NODE}-linux-x64.tar.xz`]
const electronAt = (name: string): string => `https://github.com/electron/electron/releases/download/v${AR_ELECTRON}/${name}`
const nodeAt = (name: string): string => `https://nodejs.org/dist/v${AR_NODE}/${name}`
/** A download's place in the archive, downloads/<host>/<the address's path> (record §9.9), for these plain addresses. */
const archivedAt = (url: string): string => `downloads/${url.slice('https://'.length)}`
const AR_ACTIONS = [
  { uses: 'actions/checkout', ref: '34e114876b0b11c390a56381ad16ebd13914f8d5', comment: 'v4.3.1' },
  { uses: 'actions/setup-node', ref: '49933ea5288caeca8642d1e84afbd3f7d6820020', comment: 'v4.4.0' },
  { uses: 'softprops/action-gh-release', ref: '3bb12739c298aeb8a4eeaf626c5b8d85266b0e65', comment: null }
] as const
/**
 * The recorded "Set up job" heads of three real GitHub job logs (tests/fixtures/release-tooling/runner-logs/, its
 * PROVENANCE.md, which says why they are named .joblog; T5.7 M-2: _Was:_ a hand-written stand-in in the form the tool
 * expected): GitHub's raw job log and two of
 * `gh run view --log`'s form, each with its byte-order mark, a "Runner Image Provisioner" group before the "Runner Image"
 * one. The runner image each names, read from the files by eye (the PROVENANCE.md table), never by the tool.
 */
const RUNNER_LOGS = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'runner-logs')
const runnerLog = (name: string): Buffer => readFileSync(join(RUNNER_LOGS, name))
const RECORDED_IMAGES = {
  'windows-raw-head.joblog': { image: 'windows-2025-vs2026', version: '20261123.321.1' },
  'linux-ghview-head.joblog': { image: 'ubuntu-24.04', version: '20261122.23.1' },
  'mac-ghview-head.joblog': { image: 'macos-15-arm64', version: '20261123.0558.1' }
} as const
/**
 * The line setup-node prints for the Node it installed, in its "Environment details" group (`node: v<x.y.z>`), in the raw
 * job-log form. Its form is cited from a real log, not recorded here: impl/p5/T5.14/run-1/log-pins.txt lines 48-49 (run
 * 46290418885, `gh run view --log`: "##[group]Environment details", then "node: v24.22.3"; T5.7 m-4).
 */
const setupNodeLog = (v: string): Buffer => Buffer.from(`\u{FEFF}2026-11-28T10:08:20.1000000Z ##[group]Environment details\n2026-11-28T10:08:20.2000000Z node: v${v}\n2026-11-28T10:08:20.3000000Z ##[endgroup]\n`, 'utf8')
/**
 * Each build leg's electron-builder cache as its run artifact holds it (record §9.9; T5.7 M-4, amended): one tar of the
 * cache folder, `electron-builder-cache-<leg>.tar`, which the leg packs after its last build (pax, so modes and links
 * survive; a run artifact keeps neither). Here a ustar of stand-in files under names electron-builder uses, made by
 * tests/helpers/archives.ts: the tool copies the tar whole and reads nothing inside it.
 */
const cacheTar = (files: Readonly<Record<string, string>>): Buffer => makeUstarFile({ members: Object.entries(files).map(([name, text]) => ustarMember({ name: `./${name}` }, Buffer.from(text))) })
const AR_CACHES = {
  win: cacheTar({ 'nsis-3.0.4.1/nsis.7z': 'a stand-in nsis archive\n', 'winCodeSign-2.6.0/winCodeSign.7z': 'a stand-in winCodeSign archive\n' }),
  mac: cacheTar({ 'dmg-builder@1.2.0/dmgbuild-bundle.tar.gz': 'a stand-in dmgbuild archive\n' }),
  linux: cacheTar({ 'appimage@1.0.3/appimage-tools-runtime-20251108.tar.gz': 'a stand-in AppImage tools archive\n' })
} as const
type CacheLeg = keyof typeof AR_CACHES
const CACHE_LEGS: readonly CacheLeg[] = ['win', 'mac', 'linux']
const cacheOption = { win: 'electronBuilderCacheWin', mac: 'electronBuilderCacheMac', linux: 'electronBuilderCacheLinux' } as const
/** A leg's artifact file name, as release.yml packs it and archive-toolchain takes it. */
const cacheTarName = (leg: CacheLeg): string => `electron-builder-cache-${leg}.tar`
const AR_LOGS: Readonly<Record<string, Buffer>> = {
  '0_build-win.txt': runnerLog('windows-raw-head.joblog'),
  'build-win/3_setup-node.txt': setupNodeLog(AR_NODE),
  'gh-run-view-linux.txt': runnerLog('linux-ghview-head.joblog'),
  'gh-run-view-mac.txt': runnerLog('mac-ghview-head.joblog')
}
const AR_WALK: Readonly<Record<string, string>> = { 'HilbertRaum-1.1.0-portable.exe': 'a stand-in walk build\n' }

/** The electron package's checksums.json (its form: zip name → sha256), here the three zips' stand-ins and one other line. */
const arChecksums = (names: readonly string[] = AR_ELECTRON_FILES): Record<string, string> => ({
  [`chromedriver-v${AR_ELECTRON}-linux-x64.zip`]: '0'.repeat(64),
  ...Object.fromEntries(names.map((f) => [f, hex(standInBytes(electronAt(f)))]))
})
const ELECTRON_PACKAGE_JSON: TarEntry = { name: 'package/package.json', data: Buffer.from('{"name":"electron","version":"43.8.10"}\n') }
/** The electron package's npm tarball (gzipped ustar, made here by tests/helpers/archives.ts): package.json, checksums.json. */
const electronTarball = (members: TarEntry[] = [ELECTRON_PACKAGE_JSON, { name: 'package/checksums.json', data: Buffer.from(`${JSON.stringify(arChecksums(), null, 2)}\n`) }]): Buffer => makeTarGz(members)
const AR_ELECTRON_TGZ = electronTarball()
/** The bytes the stand-in registry answers for a lockfile address: the electron package's tarball, or stand-in bytes. */
const npmBytes = (url: string, tgz: Buffer = AR_ELECTRON_TGZ): Buffer => (url === AR_NPM.electron ? tgz : standInBytes(url))

/** The checkout's package-lock.json (version 3): a workspace link, three tarballs (left-pad under two keys), a bundled package. */
function arLockfile(tgz: Buffer = AR_ELECTRON_TGZ): Record<string, unknown> {
  const pkg = (url: string, v: string): Record<string, unknown> => ({ version: v, resolved: url, integrity: sri(npmBytes(url, tgz)) })
  return {
    name: 'hilbertraum',
    version: '1.2.0',
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: 'hilbertraum', version: '1.2.0', workspaces: ['apps/*'] },
      'apps/desktop': { name: '@hilbertraum/desktop', version: '1.2.0' },
      'node_modules/@hilbertraum/desktop': { resolved: 'apps/desktop', link: true },
      'node_modules/electron': pkg(AR_NPM.electron, AR_ELECTRON),
      'node_modules/@scope/tool': pkg(AR_NPM.tool, '2.0.0'),
      'node_modules/@scope/tool/node_modules/inner': { version: '0.1.0', inBundle: true },
      'node_modules/left-pad': pkg(AR_NPM.leftPad, '1.3.0'),
      'apps/desktop/node_modules/left-pad': pkg(AR_NPM.leftPad, '1.3.0')
    }
  }
}
/** The checkout's runtime-sources.yaml (the app's validator reads it): engine builds, a kiwix source tarball, an OCR file. */
function arYaml(sha: (url: string) => string = (url) => hex(standInBytes(url))): string {
  const build = (os: string, backend: string, url: string, extractTo: string): string[] => [`    - os: ${os}`, '      arch: x64', `      backend: ${backend}`, `      url: ${url}`, `      sha256: ${sha(url)}`, `      extract_to: ${extractTo}`]
  return [
    'llama_cpp:',
    '  version: b12110',
    '  builds:',
    ...build('win', 'vulkan', AR_ENGINES.llamaWin, 'runtime/llama.cpp/win'),
    ...build('linux', 'cpu', AR_ENGINES.llamaLinux, 'runtime/llama.cpp/linux/cpu'),
    'whisper_cpp:',
    '  version: v1.8.6',
    '  builds:',
    ...build('win', 'cpu', AR_ENGINES.whisperWin, 'runtime/whisper.cpp/win'),
    'kiwix_tools:',
    "  version: '3.8.1'",
    '  optional: true',
    '  executables: [kiwix-serve, kiwix-manage, kiwix-search]',
    '  source_bundle:',
    '    dir: runtime/kiwix-tools/source',
    '    files:',
    '      - component: libzim',
    "        version: '9.4.0'",
    '        license: GPL-2.0-or-later, with GPL-3.0-or-later files',
    '        name: libzim-9.4.0.tar.xz',
    `        sha256: ${sha(AR_ENGINES.kiwixSource)}`,
    `        url: ${AR_ENGINES.kiwixSource}`,
    '  builds:',
    ...build('linux', 'cpu', AR_ENGINES.kiwixLinux, 'runtime/kiwix-tools/linux'),
    'ocr:',
    '  version: 4.0.0_best_int',
    '  files:',
    '    - lang: eng',
    `      url: ${AR_ENGINES.ocrEng}`,
    `      sha256: ${sha(AR_ENGINES.ocrEng)}`,
    '      dest: ocr/eng.traineddata.gz',
    ''
  ].join('\n')
}
/** The checkout's release.yml: three action refs, the second job's setup-node without a comment; `node`: its node-version. */
function arWorkflow(node: string | null = '24'): string {
  const [checkout, setupNode, release] = AR_ACTIONS
  return [
    'name: release',
    'jobs:',
    '  build-win:',
    '    runs-on: windows-2025',
    '    steps:',
    `      - uses: ${checkout.uses}@${checkout.ref} # ${checkout.comment}`,
    `      - uses: ${setupNode.uses}@${setupNode.ref} # ${setupNode.comment}`,
    ...(node === null ? [] : [`        with: { node-version: ${node}, cache: npm }`]),
    '  release:',
    '    runs-on: ubuntu-24.04',
    '    steps:',
    `      - uses: ${checkout.uses}@${checkout.ref} # ${checkout.comment}`,
    `      - uses: ${release.uses}@${release.ref}`,
    ''
  ].join('\n')
}

interface ArchiveWorldOptions {
  readonly lock?: (lock: Record<string, unknown>) => void
  /** package-lock.json's bytes as they are. */
  readonly lockText?: string
  /** The electron package's tarball (the lockfile's integrity is its own): AR_ELECTRON_TGZ by default. */
  readonly electronTarball?: Buffer
  /** The Kit tag an annotated tag (a tag object that peels to the commit). */
  readonly annotated?: boolean
  readonly yaml?: string
  /** release.yml's text; null: the tag holds none. */
  readonly workflow?: string | null
  readonly packageManager?: string
  readonly logs?: Readonly<Record<string, string | Buffer>>
  /** A leg's electron-builder cache tar (AR_CACHES' by default); null: the leg's file not given. */
  readonly caches?: Partial<Record<CacheLeg, Buffer | null>>
}
interface ArchiveWorld {
  readonly root: string
  readonly checkout: string
  readonly out: string
  /** The stand-in host's answers by address: a status, and the bytes it writes (null: none written); `throws`: no answer. */
  readonly answers: Map<string, { status: number; bytes: Buffer | null; throws?: Error }>
  readonly options: ArchiveOptions
}
const arCheckouts = new Map<string, string>()
/** The checkout's first commit's file (no pin reads it; the bundle carries its blob). */
const AR_NOTES = 'notes.txt'
/**
 * A throw-away checkout of the Kit tag (HEAD at it, a clean tree), shared by shape unless `fresh` (a row that changes it):
 * a first commit (notes.txt), the tag's commit (the pins), and a later commit on another branch that no bundle of the tag
 * may hold (record §9.9; R10).
 */
function arCheckout(o: ArchiveWorldOptions, fresh: boolean): string {
  const files: Record<string, string> = {
    'package-lock.json': o.lockText ?? `${JSON.stringify(((lock) => (o.lock?.(lock), lock))(arLockfile(o.electronTarball)), null, 2)}\n`,
    'package.json': `${JSON.stringify({ name: 'hilbertraum', private: true, ...(o.packageManager === undefined ? {} : { packageManager: o.packageManager }) }, null, 2)}\n`,
    'model-manifests/runtime-sources.yaml': o.yaml ?? arYaml(),
    ...(o.workflow === null ? {} : { '.github/workflows/release.yml': o.workflow ?? arWorkflow() })
  }
  const shape = JSON.stringify({ files, annotated: o.annotated === true })
  const cached = arCheckouts.get(shape)
  if (cached !== undefined && !fresh) return cached
  const checkout = join(tempRoot('release-tooling-archive-clone'), 'checkout')
  mkdirSync(checkout)
  gitIn(checkout, ['init', '-q'])
  writeFileSync(join(checkout, AR_NOTES), 'the first commit\n')
  gitIn(checkout, ['add', '-A'])
  gitIn(checkout, ['commit', '-q', '-m', 'the first commit'])
  for (const [rel, text] of Object.entries(files)) {
    const file = join(checkout, ...rel.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  gitIn(checkout, ['add', '-A'])
  gitIn(checkout, ['commit', '-q', '-m', 'the Kit tag'])
  gitIn(checkout, o.annotated === true ? ['tag', '-a', '-m', 'the Kit tag', AR_TAG] : ['tag', AR_TAG])
  // A later commit on another branch, then back to the tag's branch (HEAD at the tag, the tree clean).
  gitIn(checkout, ['checkout', '-q', '-b', 'later'])
  writeFileSync(join(checkout, 'later.txt'), 'a later commit\n')
  gitIn(checkout, ['add', '-A'])
  gitIn(checkout, ['commit', '-q', '-m', 'a later commit'])
  gitIn(checkout, ['checkout', '-q', '-'])
  if (!fresh) arCheckouts.set(shape, checkout)
  return checkout
}
function arWorld(label: string, o: ArchiveWorldOptions = {}, fresh = false): ArchiveWorld {
  const root = tempRoot(`release-tooling-archive-${label}`)
  const checkout = arCheckout(o, fresh)
  const folder = (name: string, files: Readonly<Record<string, string | Buffer>>): string => {
    const dir = join(root, name)
    mkdirSync(dir)
    for (const [rel, text] of Object.entries(files)) {
      const file = join(dir, ...rel.split('/'))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
    return dir
  }
  const caches: Partial<Record<(typeof cacheOption)[CacheLeg], string>> = {}
  for (const leg of CACHE_LEGS) {
    const tar = o.caches?.[leg] === undefined ? AR_CACHES[leg] : o.caches[leg]
    if (tar !== null) caches[cacheOption[leg]] = join(folder(`eb-cache-${leg}`, { [cacheTarName(leg)]: tar }), cacheTarName(leg))
  }
  const answers: ArchiveWorld['answers'] = new Map()
  for (const url of Object.values(AR_NPM)) answers.set(url, { status: 200, bytes: npmBytes(url, o.electronTarball) })
  for (const url of [...Object.values(AR_ENGINES), ...AR_ELECTRON_FILES.map(electronAt), ...AR_NODE_FILES.map(nodeAt)]) answers.set(url, { status: 200, bytes: standInBytes(url) })
  // Electron's list in its own form (`<sha256> *<name>`), nodejs.org's in sha256sum's (`<sha256>  <name>`), each with a line
  // for a file the archive does not take.
  const sums = (files: readonly string[], at: (name: string) => string, sep: string, other: string): Buffer => Buffer.from(`${[other, ...files.map((f) => `${hex(standInBytes(at(f)))}${sep}${f}`)].join('\n')}\n`)
  answers.set(electronAt('SHASUMS256.txt'), { status: 200, bytes: sums(AR_ELECTRON_FILES, electronAt, ' *', `${'0'.repeat(64)} *chromedriver-v${AR_ELECTRON}-linux-x64.zip`) })
  answers.set(nodeAt('SHASUMS256.txt'), { status: 200, bytes: sums(AR_NODE_FILES, nodeAt, '  ', `${'1'.repeat(64)}  node-v${AR_NODE}-headers.tar.gz`) })
  const out = join(root, 'archive')
  return {
    root,
    checkout,
    out,
    answers,
    options: { tag: AR_TAG, checkout, nodeVersion: AR_NODE, ...caches, buildLogs: folder('logs', o.logs ?? AR_LOGS), walkBuild: folder('walk', AR_WALK), out }
  }
}
interface ArchiveRun {
  readonly refusal: string | null
  readonly lines: string[]
  readonly requests: Array<{ url: string; maxBytes: number }>
}
/** One run of the API over `w` (git without this box's settings): the refusal's text or null, the lines, every request. */
async function runArchive(w: ArchiveWorld, more: Partial<ArchiveOptions> = {}): Promise<ArchiveRun> {
  const lines: string[] = []
  const requests: Array<{ url: string; maxBytes: number }> = []
  const io: ArchiveIo = {
    print: (line) => lines.push(line),
    download: async (url, path, maxBytes) => {
      requests.push({ url, maxBytes })
      const answer = w.answers.get(url) ?? { status: 404, bytes: null }
      if (answer.throws !== undefined) throw answer.throws
      if (answer.status === 200 && answer.bytes !== null) writeFileSync(path, answer.bytes, { flag: 'wx' })
      return { status: answer.status }
    }
  }
  vi.stubEnv('GIT_CONFIG_GLOBAL', emptyGitConfig())
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  try {
    await archiveTool.archiveToolchain({ ...w.options, ...more }, io)
    return { refusal: null, lines, requests }
  } catch (err) {
    if (err instanceof archiveTool.ArchiveRefusal) return { refusal: err.message, lines, requests }
    throw err
  } finally {
    vi.unstubAllEnvs()
  }
}
interface ArchiveEntry {
  readonly path: string
  readonly size: number
  readonly sha256: string
  readonly source: string
  readonly pin: string
}
const readArchive = (w: ArchiveWorld): Record<string, unknown> & { files: ArchiveEntry[]; missing: Array<{ part: string; why: string }> } =>
  JSON.parse(readFileSync(join(w.out, AR_MANIFEST), 'utf8')) as Record<string, unknown> & { files: ArchiveEntry[]; missing: Array<{ part: string; why: string }> }
const HASH_LIST_PIN = 'no pin: the hash list the files beside it are checked against'

describeTools('archive-toolchain writes the toolchain archive of a Kit tag (T5.12; W-60; record §9.9)', () => {
  it('downloads exactly what the checkout pins, each checked against its pin, copies the owner’s folders, and records every file, the action refs and the runner images in toolchain-archive.json', async () => {
    const w = arWorld('ok')
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    const commit = gitIn(w.checkout, ['rev-parse', 'HEAD']).trim()
    // Exactly the pinned addresses, each once (left-pad's two entries one download): no other request.
    const pinned = [electronAt('SHASUMS256.txt'), ...AR_ELECTRON_FILES.map(electronAt), nodeAt('SHASUMS256.txt'), ...AR_NODE_FILES.map(nodeAt), ...Object.values(AR_ENGINES), ...Object.values(AR_NPM)]
    expect(run.requests.map((r) => r.url).sort()).toEqual([...pinned].sort())
    for (const r of run.requests) expect(r.maxBytes, r.url).toBeLessThanOrEqual(r.url.endsWith('/SHASUMS256.txt') ? 1_048_576 : 4_294_967_296)
    const fetched = (url: string, pin: string, bytes = standInBytes(url)): ArchiveEntry => ({ path: archivedAt(url), size: bytes.length, sha256: hex(bytes), source: url, pin })
    const list = (url: string): ArchiveEntry => {
      const bytes = w.answers.get(url)!.bytes!
      return { path: archivedAt(url), size: bytes.length, sha256: hex(bytes), source: url, pin: HASH_LIST_PIN }
    }
    const copied = (folder: string, flag: string, files: Readonly<Record<string, string | Buffer>>): ArchiveEntry[] =>
      Object.entries(files).map(([rel, text]) => ({ path: `${folder}/${rel}`, size: Buffer.from(text).length, sha256: hex(Buffer.from(text)), source: `${flag} ${rel}`, pin: 'no pin: copied' }))
    // The bundle's bytes are git's (not made here): its record names the file the run wrote; what it holds is proven by
    // the clone below.
    const bundle = readFileSync(join(w.out, 'source', `${AR_TAG}.bundle`))
    const expected: ArchiveEntry[] = [
      { path: `source/${AR_TAG}.bundle`, size: bundle.length, sha256: hex(bundle), source: `git bundle create of refs/tags/${AR_TAG} (--checkout)`, pin: `the tag ${AR_TAG} at ${commit}: a git bundle of that ref alone, fetched by git into an empty repository` },
      list(electronAt('SHASUMS256.txt')),
      ...AR_ELECTRON_FILES.map((f) => fetched(electronAt(f), `the electron package's checksums.json and Electron's SHASUMS256.txt: ${hex(standInBytes(electronAt(f)))}`)),
      list(nodeAt('SHASUMS256.txt')),
      ...AR_NODE_FILES.map((f) => fetched(nodeAt(f), `nodejs.org's SHASUMS256.txt: ${hex(standInBytes(nodeAt(f)))}`)),
      ...Object.values(AR_ENGINES).map((url) => fetched(url, `model-manifests/runtime-sources.yaml: ${hex(standInBytes(url))}`)),
      ...Object.values(AR_NPM).map((url) => fetched(url, `package-lock.json: ${sri(npmBytes(url))}`, npmBytes(url))),
      // Each leg's cache tar, one file each (T5.7 M-4, amended: _Was:_ one --electron-builder-cache folder copied file by
      // file into electron-builder-cache/).
      ...CACHE_LEGS.flatMap((leg) => copied('electron-builder-cache', `--electron-builder-cache-${leg}`, { [cacheTarName(leg)]: AR_CACHES[leg] })),
      ...copied('build-logs', '--build-logs', AR_LOGS),
      ...copied('walk-build', '--walk-build', AR_WALK)
    ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    const text = readFileSync(join(w.out, AR_MANIFEST), 'utf8')
    const manifest = JSON.parse(text) as Record<string, unknown>
    expect(manifest).toEqual({
      format: 1,
      tool: 'archive-toolchain',
      tag: AR_TAG,
      commit,
      electron: AR_ELECTRON,
      node: AR_NODE,
      actions: AR_ACTIONS,
      // From the recorded logs, in the order the folder is walked (T5.7 M-2; _Was:_ the stand-in's windows-2025 20251117.1.0
      // and ubuntu-24.04 20251117.2.0).
      runner_images: [
        { ...RECORDED_IMAGES['windows-raw-head.joblog'], log: 'build-logs/0_build-win.txt' },
        { ...RECORDED_IMAGES['linux-ghview-head.joblog'], log: 'build-logs/gh-run-view-linux.txt' },
        { ...RECORDED_IMAGES['mac-ghview-head.joblog'], log: 'build-logs/gh-run-view-mac.txt' }
      ],
      files: expected,
      missing: []
    })
    expect(text).toBe(`${JSON.stringify(manifest, null, 2)}\n`)
    // Every file on disk is the one its entry names, and the folder holds nothing else.
    for (const f of expected) expect(hex(readFileSync(join(w.out, ...f.path.split('/')))), f.path).toBe(f.sha256)
    expect(filesUnder(w.out, /./).length).toBe(expected.length + 1)
    // The electron package's tarball before any Electron zip: its checksums.json is read from it (ruling Q6).
    const order = run.requests.map((r) => r.url)
    expect(order.indexOf(AR_NPM.electron)).toBeLessThan(Math.min(...AR_ELECTRON_FILES.map((f) => order.indexOf(electronAt(f)))))
    expect(run.lines).toEqual([
      `archive-toolchain: the checkout ${w.checkout} is at the tag ${AR_TAG} (${commit}), its tree clean; the pins are read from git at the tag`,
      `archive-toolchain: source/${AR_TAG}.bundle: a git bundle of the tag ${AR_TAG} (${commit}) alone, read back whole by git`,
      `archive-toolchain: Electron ${AR_ELECTRON}: 3 files (${AR_ELECTRON_FILES.join(', ')}), each checked against the electron package's checksums.json (its tarball checked by its integrity) and SHASUMS256.txt, which agree`,
      `archive-toolchain: Node ${AR_NODE}: SHASUMS256.txt and 5 files (${AR_NODE_FILES.join(', ')}), each checked against it`,
      'archive-toolchain: 6 files model-manifests/runtime-sources.yaml pins (the engine builds, the kiwix source, the OCR data), each checked against its sha256',
      'archive-toolchain: 3 npm tarballs of package-lock.json, each checked against its integrity',
      // T5.7 M-4: a line per leg, its tar (_Was:_ 'copied 2 files from --electron-builder-cache into electron-builder-cache/ (no pin)').
      'archive-toolchain: copied 1 file from --electron-builder-cache-win into electron-builder-cache/ (no pin)',
      'archive-toolchain: copied 1 file from --electron-builder-cache-mac into electron-builder-cache/ (no pin)',
      'archive-toolchain: copied 1 file from --electron-builder-cache-linux into electron-builder-cache/ (no pin)',
      'archive-toolchain: copied 4 files from --build-logs into build-logs/ (no pin)',
      'archive-toolchain: copied 1 file from --walk-build into walk-build/ (no pin)',
      // T5.7 M-2: the recorded logs' images (_Was:_ the stand-in's 'windows-2025 20251117.1.0, ubuntu-24.04 20251117.2.0').
      'archive-toolchain: the runner images in the build logs: windows-2025-vs2026 20261123.321.1, ubuntu-24.04 20261122.23.1, macos-15-arm64 20261123.0558.1',
      // T5.7 m-4: the Node version --node-version names, shown in a log (_Was:_ no such line).
      `archive-toolchain: the Node version ${AR_NODE} is shown in build-logs/build-win/3_setup-node.txt`,
      `archive-toolchain: .github/workflows/release.yml pins 3 action refs: ${AR_ACTIONS.map((a) => `${a.uses}@${a.ref}${a.comment === null ? '' : ` (${a.comment})`}`).join(', ')}`,
      `archive-toolchain: wrote ${join(w.out, AR_MANIFEST)}: ${expected.length} files recorded, 0 parts missing`
    ])
  })

  it('names every part missing and downloads none of them: no walk build, a lockfile entry without an address or an integrity, a yaml pin that is a placeholder, the npm the packageManager names by version only, logs without a runner image or the Node version', async () => {
    const noIntegrity = 'https://registry.npmjs.org/no-integrity/-/no-integrity-1.0.0.tgz'
    const w = arWorld('missing', {
      lock: (l) => {
        const packages = l.packages as Record<string, unknown>
        packages['node_modules/no-integrity'] = { version: '1.0.0', resolved: noIntegrity }
        packages['node_modules/no-address'] = { version: '2.0.0' }
      },
      yaml: arYaml((url) => (url === AR_ENGINES.llamaLinux ? 'to-be-pinned' : hex(standInBytes(url)))),
      packageManager: 'npm@11.6.2',
      logs: { 'build-win/1_Set up job.txt': "2026-11-28T10:00:00.1234567Z Current runner version: '2.330.0'\n" }
    })
    const run = await runArchive(w, { walkBuild: undefined })
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    const missing = [
      { part: noIntegrity, why: 'package-lock.json gives node_modules/no-integrity no integrity this tool checks: not downloaded' },
      { part: 'package-lock.json node_modules/no-address', why: 'no resolved address: not downloaded' },
      { part: AR_ENGINES.llamaLinux, why: 'model-manifests/runtime-sources.yaml gives llama_cpp b12110 linux-x64-cpu no sha256 (a placeholder): not downloaded' },
      { part: 'npm@11.6.2 (package.json packageManager)', why: "pinned by version only, no hash at the tag: not downloaded (release.yml's SBOM step installs it)" },
      // T5.7 M-2: the group as GitHub names it (_Was:_ 'no "Runner Image" block in --build-logs').
      { part: 'the runner image versions', why: 'no "Runner Image" group in --build-logs' },
      // T5.7 m-4 (_Was:_ not named; 6 parts missing).
      { part: `the Node version of the release run (--node-version ${AR_NODE})`, why: `no file of --build-logs shows ${AR_NODE}, the version setup-node prints ("node: v${AR_NODE}"): the Node files kept are of the version given, unconfirmed` },
      { part: "the walk's test-key build (--walk-build)", why: 'not given (P11a builds it)' }
    ]
    const manifest = readArchive(w)
    expect(manifest.missing).toEqual(missing)
    expect(manifest.runner_images).toEqual([])
    expect(run.requests.map((r) => r.url)).not.toContain(noIntegrity)
    expect(run.requests.map((r) => r.url)).not.toContain(AR_ENGINES.llamaLinux)
    expect(manifest.files.filter((f) => f.path.startsWith('walk-build/') || f.source === AR_ENGINES.llamaLinux || f.source === noIntegrity)).toEqual([])
    expect(run.lines.filter((l) => l.startsWith('archive-toolchain: warning: '))).toEqual(missing.map((m) => `archive-toolchain: warning: missing: ${m.part}: ${m.why}`))
    expect(run.lines.at(-1)).toBe(`archive-toolchain: wrote ${join(w.out, AR_MANIFEST)}: ${manifest.files.length} files recorded, 7 parts missing`)
  })

  // T5.7 M-2: each recorded log alone (GitHub's raw job log; `gh run view --log`'s `<job>\t<step>\t` form), its image and
  // version read from the "Runner Image" group up to its "##[endgroup]", never from the "Runner Image Provisioner" group
  // before it, whose own Version line is 20261111.635.
  it.each(Object.keys(RECORDED_IMAGES) as Array<keyof typeof RECORDED_IMAGES>)('reads the runner image of the recorded job log %s, in the form GitHub writes it (T5.7 M-2)', async (name) => {
    const w = arWorld('runner-image', { logs: { [name]: runnerLog(name), 'setup-node.txt': setupNodeLog(AR_NODE) } })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).runner_images).toEqual([{ ...RECORDED_IMAGES[name], log: `build-logs/${name}` }])
    expect(readArchive(w).missing).toEqual([])
  })

  it('never takes the "Runner Image Provisioner" group for the runner image: the recorded Windows log with its "Runner Image" group cut out and an Image line added to the Provisioner group names no runner image (T5.7 M-2)', async () => {
    const lines = runnerLog('windows-raw-head.joblog').toString('utf8').split('\n')
    const start = lines.findIndex((l) => l.endsWith(' ##[group]Runner Image'))
    expect(start).toBeGreaterThan(0)
    const kept = [...lines.slice(0, start), ...lines.slice(start + lines.slice(start).findIndex((l) => l.endsWith(' ##[endgroup]')) + 1)]
    const provisioner = kept.findIndex((l) => l.endsWith(' ##[group]Runner Image Provisioner'))
    kept.splice(provisioner + 1, 0, '2026-11-28T10:08:00.0074000Z Image: windows-2025-vs2026')
    expect(kept.join('\n')).not.toContain('##[group]Runner Image\n')
    const w = arWorld('runner-image-provisioner', { logs: { '0_build-win.txt': Buffer.from(kept.join('\n'), 'utf8'), 'setup-node.txt': setupNodeLog(AR_NODE) } })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).runner_images).toEqual([])
    expect(readArchive(w).missing).toEqual([{ part: 'the runner image versions', why: 'no "Runner Image" group in --build-logs' }])
  })

  it('reads Image and Version up to the group’s ##[endgroup] only: the recorded Linux log with the group’s Version line moved after its end names no runner image (T5.7 M-2)', async () => {
    const lines = runnerLog('linux-ghview-head.joblog').toString('utf8').split('\n')
    const start = lines.findIndex((l) => l.endsWith(' ##[group]Runner Image'))
    const version = lines.findIndex((l, i) => i > start && / Version: 20261122\.23\.1$/.test(l))
    const end = lines.findIndex((l, i) => i > start && l.endsWith(' ##[endgroup]'))
    expect({ start: start > 0, inside: version > start && version < end }).toEqual({ start: true, inside: true })
    const moved = [...lines.slice(0, version), ...lines.slice(version + 1, end + 1), lines[version], ...lines.slice(end + 1)]
    const w = arWorld('runner-image-end', { logs: { 'gh-run-view-linux.txt': Buffer.from(moved.join('\n'), 'utf8'), 'setup-node.txt': setupNodeLog(AR_NODE) } })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).runner_images).toEqual([])
  })

  // T5.7 m-4 (record §9.9): --node-version is held to a log that shows that exact x.y.z, as setup-node prints it (its form
  // cited at setupNodeLog); a longer number that holds it, or a log of another version, shows nothing.
  it.each<[string, Buffer, boolean]>([
    ['the raw job log’s "node: v24.11.1"', setupNodeLog(AR_NODE), true],
    [
      'gh run view --log’s form, the tool cache path setup-node prints (impl/p5/T5.14/run-1/log-pins.txt line 45)',
      Buffer.from('build-linux\tRun actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020\t2026-11-28T10:08:14.4353276Z Found in cache @ /opt/hostedtoolcache/node/24.11.1/x64\n', 'utf8'),
      true
    ],
    ['a longer patch number, 24.11.10', setupNodeLog('24.11.10'), false],
    ['a longer major, 124.11.1', setupNodeLog('124.11.1'), false],
    ['a fourth component, 24.11.1.5', setupNodeLog('24.11.1.5'), false],
    ['another version, 24.13.0', setupNodeLog('24.13.0'), false]
  ])('names the Node version missing unless a --build-logs file shows %s exactly (T5.7 m-4)', async (_label, log, shown) => {
    const w = arWorld('node-version', { logs: { '0_build-win.txt': runnerLog('windows-raw-head.joblog'), 'build-win/3_setup-node.txt': log } })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).missing.map((m) => m.part)).toEqual(shown ? [] : [`the Node version of the release run (--node-version ${AR_NODE})`])
    expect(run.lines).toContain(shown ? `archive-toolchain: the Node version ${AR_NODE} is shown in build-logs/build-win/3_setup-node.txt` : `archive-toolchain: the Node version ${AR_NODE} is shown in no file of --build-logs`)
  })

  // T5.7 M-4 (record §9.9, amended 2026-11-30): each build leg's electron-builder cache, the tar the leg packs after its
  // last build and uploads as the run artifact electron-builder-cache-<leg>; copied whole, one file per leg. A leg not
  // given is named missing; a tar of an empty cache is that leg's fact, never a part missing (_Was:_ a cache folder per
  // leg, and a folder that held no file named missing).
  it('takes the electron-builder cache tar per build leg, copies each whole, and names each leg not given missing (T5.7 M-4)', async () => {
    const emptyCache = cacheTar({})
    const w = arWorld('caches', { caches: { mac: emptyCache, linux: null } })
    expect(w.options.electronBuilderCacheLinux).toBeUndefined()
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    const manifest = readArchive(w)
    const missingLinux = { part: 'the electron-builder cache of build-linux (--electron-builder-cache-linux)', why: "not given: give the release run's artifact electron-builder-cache-linux, its file electron-builder-cache-linux.tar (release.yml packs it after the leg's last build)" }
    expect(manifest.missing).toEqual([missingLinux])
    expect(manifest.files.filter((f) => f.path.startsWith('electron-builder-cache/'))).toEqual([
      { path: 'electron-builder-cache/electron-builder-cache-mac.tar', size: emptyCache.length, sha256: hex(emptyCache), source: '--electron-builder-cache-mac electron-builder-cache-mac.tar', pin: 'no pin: copied' },
      { path: 'electron-builder-cache/electron-builder-cache-win.tar', size: AR_CACHES.win.length, sha256: hex(AR_CACHES.win), source: '--electron-builder-cache-win electron-builder-cache-win.tar', pin: 'no pin: copied' }
    ])
    expect(readFileSync(join(w.out, 'electron-builder-cache', 'electron-builder-cache-win.tar')).equals(AR_CACHES.win)).toBe(true)
    expect(run.lines).toContain('archive-toolchain: copied 1 file from --electron-builder-cache-mac into electron-builder-cache/ (no pin)')
    expect(run.lines.filter((l) => l.includes('--electron-builder-cache-linux'))).toEqual([`archive-toolchain: warning: missing: ${missingLinux.part}: ${missingLinux.why}`])
  })

  it('never writes into an out folder that exists, and leaves it as it was', async () => {
    const w = arWorld('out-exists')
    mkdirSync(w.out)
    writeFileSync(join(w.out, 'kept.txt'), 'the owner’s\n')
    const run = await runArchive(w)
    expect(run.refusal).toBe(`the out folder ${w.out} exists already: name a new folder`)
    expect(run.requests).toEqual([])
    expect(readdirSync(w.out)).toEqual(['kept.txt'])
  })
})

/** A clone of a bundle at the Kit tag, as the drill makes one (record §9.9; R10): its HEAD, status and refs, and a probe of its objects. */
function cloneOfBundle(bundle: string): { head: string; status: string; refs: string[]; has: (object: string) => boolean } {
  const dir = join(tempRoot('release-tooling-archive-bundle-clone'), 'clone')
  gitIn(dirname(dir), ['clone', '-q', '--branch', AR_TAG, bundle, dir])
  const has = (object: string): boolean => spawnSync('git', ['-C', dir, 'cat-file', '-e', object], { env: gitEnv(), windowsHide: true }).status === 0
  return { head: gitIn(dir, ['rev-parse', 'HEAD']).trim(), status: gitIn(dir, ['status', '--porcelain']), refs: gitIn(dir, ['for-each-ref', '--format=%(refname)']).split('\n').filter((l) => l !== ''), has }
}
/** The run's own empty repositories (`archive-toolchain-*` in the OS temp folder): none may stay. */
const toolScratch = (): string[] => readdirSync(tmpdir()).filter((n) => n.startsWith('archive-toolchain-'))

describeTools('archive-toolchain writes the source: a git bundle of the tag alone (T5.12 fix F1; R10; record §9.9)', () => {
  it('writes source/<tag>.bundle, which clones to the tag’s commit with a clean tree and holds no other ref: the later branch and its commit are absent, the first commit present', async () => {
    const w = arWorld('bundle')
    const before = toolScratch()
    expect((await runArchive(w)).refusal).toBeNull()
    expect(toolScratch()).toEqual(before)
    const commit = gitIn(w.checkout, ['rev-parse', `refs/tags/${AR_TAG}^{commit}`]).trim()
    const later = gitIn(w.checkout, ['rev-parse', 'refs/heads/later']).trim()
    const bundle = join(w.out, 'source', `${AR_TAG}.bundle`)
    expect(gitIn(w.checkout, ['bundle', 'list-heads', bundle]).trim()).toBe(`${commit} refs/tags/${AR_TAG}`)
    const clone = cloneOfBundle(bundle)
    expect(clone.head).toBe(commit)
    expect(clone.status).toBe('')
    expect(clone.refs).toEqual([`refs/tags/${AR_TAG}`])
    expect(clone.has(later)).toBe(false)
    expect(clone.has(gitIn(w.checkout, ['rev-parse', `${commit}~1`]).trim())).toBe(true)
  })

  it('takes an annotated tag: the bundle’s one ref is the tag object, which peels to the commit the record names', async () => {
    const w = arWorld('bundle-annotated', { annotated: true })
    expect((await runArchive(w)).refusal).toBeNull()
    const commit = gitIn(w.checkout, ['rev-parse', `refs/tags/${AR_TAG}^{commit}`]).trim()
    const tagObject = gitIn(w.checkout, ['rev-parse', `refs/tags/${AR_TAG}`]).trim()
    expect(tagObject).not.toBe(commit)
    const bundle = join(w.out, 'source', `${AR_TAG}.bundle`)
    expect(gitIn(w.checkout, ['bundle', 'list-heads', bundle]).trim()).toBe(`${tagObject} refs/tags/${AR_TAG}`)
    expect(cloneOfBundle(bundle).head).toBe(commit)
    expect(readArchive(w).files.find((f) => f.path === `source/${AR_TAG}.bundle`)?.pin).toBe(`the tag ${AR_TAG} at ${commit}: a git bundle of that ref alone, fetched by git into an empty repository`)
  })

  it.each<[string, () => Promise<{ w: ArchiveWorld; checkout: string }>, RegExp]>([
    [
      'a shallow clone (git bundles it without the history it lacks, and git bundle verify takes that bundle), after the bundle was written',
      async () => {
        const w = arWorld('bundle-shallow')
        const checkout = join(tempRoot('release-tooling-archive-shallow'), 'checkout')
        gitIn(dirname(checkout), ['clone', '-q', '--depth', '1', '--branch', AR_TAG, pathToFileURL(w.checkout).href, checkout])
        return { w, checkout }
      },
      /^the bundle source\/v1\.2\.0\.bundle does not fetch into an empty repository \(git exit \d+\): its history is not complete \(a shallow clone\?\), so a clone could not be made from the archive$/
    ],
    [
      'a checkout that lacks an object of the tag’s history',
      async () => {
        const w = arWorld('bundle-corrupt', {}, true)
        const blob = gitIn(w.checkout, ['rev-parse', `${AR_TAG}:${AR_NOTES}`]).trim()
        const file = join(w.checkout, '.git', 'objects', blob.slice(0, 2), blob.slice(2))
        await fsp.chmod(file, 0o644)
        await fsp.unlink(file)
        return { w, checkout: w.checkout }
      },
      /^git could not write the bundle source\/v1\.2\.0\.bundle of the tag v1\.2\.0 \(git exit \d+\): its history cannot be read whole$/
    ]
  ])('refuses %s, before any download, and leaves nothing behind', async (_name, make, why) => {
    const { w, checkout } = await make()
    const before = toolScratch()
    const run = await runArchive(w, { checkout })
    expect(run.refusal ?? '(written)').toMatch(why)
    expect(run.requests).toEqual([])
    expect(existsSync(w.out)).toBe(false)
    expect(toolScratch()).toEqual(before)
  })
})

describeTools('archive-toolchain checks the Electron zips against the electron package’s checksums.json and SHASUMS256.txt (T5.12 fix F2; ruling Q6; record §9.9)', () => {
  const checksumsJson = (value: unknown): TarEntry => ({ name: 'package/checksums.json', data: Buffer.from(JSON.stringify(value)) })
  const zipRequests = (run: ArchiveRun): string[] => run.requests.map((r) => r.url).filter((u) => AR_ELECTRON_FILES.some((f) => u === electronAt(f)))

  it('checks the electron package’s tarball by its integrity before it reads its checksums.json: a tarball of other bytes refuses as an npm file, before any Electron zip or line', async () => {
    const w = arWorld('electron-integrity')
    w.answers.set(AR_NPM.electron, { status: 200, bytes: electronTarball([ELECTRON_PACKAGE_JSON, checksumsJson({})]) })
    const run = await runArchive(w)
    expect(run.refusal).toBe(`${AR_NPM.electron} does not match its integrity in package-lock.json (${sri(AR_ELECTRON_TGZ)}): a hash mismatch refuses the run`)
    expect(zipRequests(run)).toEqual([])
    expect(run.lines.filter((l) => l.startsWith('archive-toolchain: Electron'))).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })

  it.each<[string, () => Buffer, (url: string) => string]>([
    ['a package that holds no checksums.json', () => electronTarball([ELECTRON_PACKAGE_JSON]), (url) => `the electron package ${url} holds no package/checksums.json`],
    ['a checksums.json without one of the three zips', () => electronTarball([ELECTRON_PACKAGE_JSON, checksumsJson(arChecksums([AR_ELECTRON_FILES[0], AR_ELECTRON_FILES[2]]))]), () => `the electron package's checksums.json lists no sha256 for ${AR_ELECTRON_FILES[1]}`],
    [
      'a checksums.json that disagrees with SHASUMS256.txt on the last zip',
      () => electronTarball([ELECTRON_PACKAGE_JSON, checksumsJson({ ...arChecksums(), [AR_ELECTRON_FILES[2]]: 'e'.repeat(64) })]),
      () => `the electron package's checksums.json and Electron's SHASUMS256.txt disagree on ${AR_ELECTRON_FILES[2]} (${'e'.repeat(64)}, ${hex(standInBytes(electronAt(AR_ELECTRON_FILES[2])))})`
    ],
    ['a checksums.json that is no JSON', () => electronTarball([ELECTRON_PACKAGE_JSON, { name: 'package/checksums.json', data: Buffer.from('{"electron-v') }]), () => "the electron package's checksums.json is no JSON"],
    ['a tarball that is no gzip', () => Buffer.from('a tarball that is no gzip\n'), (url) => `the electron package ${url} cannot be read as a gzipped tarball (Z_DATA_ERROR)`],
    ['a damaged tar header', () => gzipSync(makeUstarFile({ members: [ustarMember({ name: 'package/checksums.json', checksum: '000000\0 ' }, Buffer.from('{}'))] })), (url) => `the electron package ${url} cannot be read as a tarball (a damaged header at byte 0)`],
    ['a member that runs past the tarball’s end', () => gzipSync(makeUstarFile({ members: [ustarMember({ name: 'package/package.json', size: 8192 }, Buffer.from('{}'))] })), (url) => `the electron package ${url} cannot be read as a tarball (the member package/package.json runs past its end)`],
    ['checksums.json twice', () => electronTarball([checksumsJson(arChecksums()), checksumsJson(arChecksums())]), (url) => `the electron package ${url} holds package/checksums.json twice`],
    ['a checksums.json that is no regular file (a link)', () => electronTarball([ELECTRON_PACKAGE_JSON, { name: 'package/checksums.json', symlink: 'package.json' }]), (url) => `the electron package ${url}'s package/checksums.json is no regular file`],
    ['a checksums.json over the 1 MiB cap', () => electronTarball([ELECTRON_PACKAGE_JSON, { name: 'package/checksums.json', data: Buffer.alloc(1_048_577, 0x20) }]), (url) => `the electron package ${url}'s package/checksums.json is larger than 1048576 bytes`]
  ])('refuses %s, by name, before any Electron zip is requested, and leaves nothing behind', async (_name, tgz, why) => {
    const w = arWorld('electron-checksums', { electronTarball: tgz() })
    const run = await runArchive(w)
    expect(run.refusal).toBe(why(AR_NPM.electron))
    expect(zipRequests(run)).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })
})

describeTools('archive-toolchain refuses before any download: the checkout, the pins, the owner’s folders, every address (T5.12; record §9.9, §5.10)', () => {
  const at = (w: ArchiveWorld, ...rel: string[]): string => join(w.root, ...rel)
  const lockWith = (url: string): ArchiveWorldOptions => ({
    lock: (l) => {
      const packages = l.packages as Record<string, Record<string, unknown>>
      for (const key of ['node_modules/left-pad', 'apps/desktop/node_modules/left-pad']) packages[key] = { ...packages[key], resolved: url }
    }
  })
  const FOLD_TWINS = ['https://registry.npmjs.org/JSONStream/-/JSONStream-1.3.5.tgz', 'https://registry.npmjs.org/jsonstream/-/jsonstream-1.3.5.tgz'] as const
  it.each<[string, () => { w: ArchiveWorld; more?: Partial<ArchiveOptions> }, (w: ArchiveWorld) => string | RegExp]>([
    [
      'an out folder whose parent is no folder',
      () => {
        const w = arWorld('pre-parent')
        return { w, more: { out: at(w, 'none', 'archive') } }
      },
      (w) => `the out folder's parent ${at(w, 'none')} is no folder`
    ],
    [
      'a folder that is no git checkout',
      () => {
        const w = arWorld('pre-no-git')
        return { w, more: { checkout: at(w, 'logs') } }
      },
      (w) => `the checkout ${at(w, 'logs')} is no git checkout at a commit`
    ],
    ['a tag the checkout lacks', () => ({ w: arWorld('pre-no-tag'), more: { tag: 'v9.9.9' } }), () => 'the checkout holds no tag v9.9.9: fetch every tag (git fetch --tags) first'],
    [
      'a checkout whose HEAD is a commit after the tag',
      () => {
        const w = arWorld('pre-head', {}, true)
        gitIn(w.checkout, ['commit', '-q', '--allow-empty', '-m', 'after the tag'])
        return { w }
      },
      () => /^the checkout's HEAD [0-9a-f]{40} is not the commit [0-9a-f]{40} of the tag v1\.2\.0: check the tag out first \(git checkout v1\.2\.0\)$/
    ],
    [
      'a checkout with a tracked change',
      () => {
        const w = arWorld('pre-tracked', {}, true)
        writeFileSync(join(w.checkout, 'package.json'), '{}\n')
        return { w }
      },
      (w) => `the checkout ${w.checkout} has tracked changes (git status): the archive is made at the tag with a clean tree (record §5.10, §9.9)`
    ],
    [
      'a checkout with a skip-worktree entry, which hides a change from git status',
      () => {
        const w = arWorld('pre-hidden', {}, true)
        gitIn(w.checkout, ['update-index', '--skip-worktree', 'package.json'])
        writeFileSync(join(w.checkout, 'package.json'), '{}\n')
        return { w }
      },
      (w) => `the checkout ${w.checkout} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone`
    ],
    [
      'a tag that holds no release.yml, though the working tree holds an untracked one (the pins are git’s at the tag)',
      () => {
        const w = arWorld('pre-no-workflow', { workflow: null }, true)
        mkdirSync(join(w.checkout, '.github', 'workflows'), { recursive: true })
        writeFileSync(join(w.checkout, '.github', 'workflows', 'release.yml'), arWorkflow())
        return { w }
      },
      () => 'the tag v1.2.0 holds no .github/workflows/release.yml'
    ],
    ['a lockfile that is no JSON', () => ({ w: arWorld('pre-lock-json', { lockText: '{"lockfileVersion": 3,\n' }) }), () => 'package-lock.json at v1.2.0 is no JSON'],
    ['a lockfile of version 1', () => ({ w: arWorld('pre-lock-v1', { lock: (l) => (l.lockfileVersion = 1) }) }), () => 'package-lock.json at v1.2.0 is no lockfile of version 2 or 3 (a "packages" object)'],
    ['a lockfile that locks no electron', () => ({ w: arWorld('pre-lock-electron', { lock: (l) => delete (l.packages as Record<string, unknown>)['node_modules/electron'] }) }), () => 'package-lock.json at v1.2.0 locks no electron version (node_modules/electron)'],
    [
      'a lockfile that gives the electron package no integrity (its checksums.json pins the zips; T5.12 fix F2)',
      () => ({ w: arWorld('pre-lock-electron-integrity', { lock: (l) => delete (l.packages as Record<string, Record<string, unknown>>)['node_modules/electron'].integrity }) }),
      () => 'package-lock.json at v1.2.0 gives the electron package (node_modules/electron) no address and integrity this tool checks: its checksums.json pins the Electron zips'
    ],
    [
      'a tag whose name no file of the archive may take (its bundle, source/<tag>.bundle; T5.12 fix F1)',
      () => {
        const w = arWorld('pre-tag-name', {}, true)
        gitIn(w.checkout, ['tag', 'v1.2.0#k'])
        return { w, more: { tag: 'v1.2.0#k' } }
      },
      () => 'the tag v1.2.0#k names no file the archive may take (source/v1.2.0#k.bundle)'
    ],
    [
      'one address under two integrities',
      () => ({ w: arWorld('pre-lock-twice', { lock: (l) => ((l.packages as Record<string, Record<string, unknown>>)['apps/desktop/node_modules/left-pad'].integrity = sri(Buffer.from('other'))) }) }),
      () => `package-lock.json at v1.2.0 pins ${AR_NPM.leftPad} with two integrities`
    ],
    ['an address that is no URL', () => ({ w: arWorld('pre-url-none', lockWith('left-pad-1.3.0.tgz')) }), () => 'package-lock.json at v1.2.0 names "left-pad-1.3.0.tgz", which is no URL'],
    ['an http address', () => ({ w: arWorld('pre-url-http', lockWith(AR_NPM.leftPad.replace('https:', 'http:'))) }), () => `package-lock.json at v1.2.0 names ${AR_NPM.leftPad.replace('https:', 'http:')}, which is no anonymous https download this tool keeps (not https)`],
    ['an address with a credential', () => ({ w: arWorld('pre-url-user', lockWith(AR_NPM.leftPad.replace('https://', 'https://owner@'))) }), () => `package-lock.json at v1.2.0 names ${AR_NPM.leftPad.replace('https://', 'https://owner@')}, which is no anonymous https download this tool keeps (a credential)`],
    ['an address with a port', () => ({ w: arWorld('pre-url-port', lockWith(AR_NPM.leftPad.replace('.org/', '.org:8443/'))) }), () => `package-lock.json at v1.2.0 names ${AR_NPM.leftPad.replace('.org/', '.org:8443/')}, which is no anonymous https download this tool keeps (a port)`],
    ['an address with a query', () => ({ w: arWorld('pre-url-query', lockWith(`${AR_NPM.leftPad}?token=1`)) }), () => `package-lock.json at v1.2.0 names ${AR_NPM.leftPad}?token=1, which is no anonymous https download this tool keeps (a query or a fragment)`],
    [
      // (An encoded dot segment, %2e%2e, is resolved by the URL parser itself, as fetch resolves it: no escape.)
      'an address whose path segment decodes to dots and slashes',
      () => ({ w: arWorld('pre-url-dots', lockWith('https://registry.npmjs.org/left-pad/-/..%2f..%2fleft-pad-1.3.0.tgz')) }),
      () => 'package-lock.json at v1.2.0 names https://registry.npmjs.org/left-pad/-/..%2f..%2fleft-pad-1.3.0.tgz, which is no anonymous https download this tool keeps (the path segment "../../left-pad-1.3.0.tgz", which no file of the archive may take)'
    ],
    [
      'an address whose path does not decode',
      () => ({ w: arWorld('pre-url-undecodable', lockWith('https://registry.npmjs.org/left-pad/-/left-pad-%E0%A4%A.tgz')) }),
      () => 'package-lock.json at v1.2.0 names https://registry.npmjs.org/left-pad/-/left-pad-%E0%A4%A.tgz, which is no anonymous https download this tool keeps (a path that does not decode)'
    ],
    [
      'an address whose path holds a Windows device name',
      () => ({ w: arWorld('pre-url-device', lockWith('https://registry.npmjs.org/con/-/con-1.0.0.tgz')) }),
      () => 'package-lock.json at v1.2.0 names https://registry.npmjs.org/con/-/con-1.0.0.tgz, which is no anonymous https download this tool keeps (the path segment "con", which no file of the archive may take)'
    ],
    [
      'an address whose path segment ends with a dot',
      () => ({ w: arWorld('pre-url-dot-end', lockWith('https://registry.npmjs.org/left-pad./-/left-pad-1.3.0.tgz')) }),
      () => 'package-lock.json at v1.2.0 names https://registry.npmjs.org/left-pad./-/left-pad-1.3.0.tgz, which is no anonymous https download this tool keeps (the path segment "left-pad.", which no file of the archive may take)'
    ],
    [
      // P5 exit review A L-3: two lockfile addresses whose folders are one name after the A-Z fold (a legacy upper-case
      // package name beside its lower-case twin), each answered with its own bytes. Before the fix the run downloaded
      // both: on Windows the second write failed (EEXIST) after the first was kept; on Linux both were written, an archive
      // Windows and exFAT cannot restore. The copied folders' rule (T5.7 m-5) holds for the downloads' places too.
      'two addresses whose places are one name after the A-Z fold',
      () => {
        const w = arWorld('pre-url-fold', {
          lock: (l) => {
            const packages = l.packages as Record<string, Record<string, unknown>>
            for (const [key, url] of [['node_modules/JSONStream', FOLD_TWINS[0]], ['node_modules/jsonstream', FOLD_TWINS[1]]] as const) packages[key] = { version: '1.3.5', resolved: url, integrity: sri(standInBytes(url)) }
          }
        })
        for (const url of FOLD_TWINS) w.answers.set(url, { status: 200, bytes: standInBytes(url) })
        return { w }
      },
      () =>
        `the downloads ${FOLD_TWINS[0]} and ${FOLD_TWINS[1]} are downloads/registry.npmjs.org/JSONStream and downloads/registry.npmjs.org/jsonstream in the archive, one name after the A-Z fold: they cannot be restored on Windows or exFAT side by side`
    ],
    ['a yaml that does not read', () => ({ w: arWorld('pre-yaml-text', { yaml: 'llama_cpp: [\n' }) }), () => /^model-manifests\/runtime-sources\.yaml at v1\.2\.0 does not read as YAML \([A-Za-z_]+\)$/],
    ['a yaml the app’s validator refuses', () => ({ w: arWorld('pre-yaml-valid', { yaml: 'whisper_cpp: {}\n' }) }), () => /^model-manifests\/runtime-sources\.yaml at v1\.2\.0 is refused by the app's validator: /],
    [
      'a yaml that pins one address with two sha256 values',
      () => ({ w: arWorld('pre-yaml-twice', { yaml: arYaml().replace(`url: ${AR_ENGINES.whisperWin}`, `url: ${AR_ENGINES.llamaWin}`) }) }),
      () => `model-manifests/runtime-sources.yaml at v1.2.0 pins ${AR_ENGINES.llamaWin} with two sha256 values`
    ],
    ['a Node version release.yml does not ask for', () => ({ w: arWorld('pre-node'), more: { nodeVersion: '22.20.0' } }), () => '.github/workflows/release.yml at v1.2.0 asks for Node 24, which --node-version 22.20.0 is not'],
    ['another patch of the exact Node version release.yml pins (#1077)', () => ({ w: arWorld('pre-node-exact', { workflow: arWorkflow("'24.11.1'") }), more: { nodeVersion: '24.11.2' } }), () => '.github/workflows/release.yml at v1.2.0 asks for Node 24.11.1, which --node-version 24.11.2 is not'],
    ['a node-version that names no version (lts/*)', () => ({ w: arWorld('pre-node-lts', { workflow: arWorkflow("'lts/*'") }) }), () => '.github/workflows/release.yml at v1.2.0 asks for Node lts/*, which --node-version 24.11.1 is not'],
    ['a release.yml that names no node-version', () => ({ w: arWorld('pre-node-none', { workflow: arWorkflow(null) }) }), () => '.github/workflows/release.yml at v1.2.0 names no node-version'],
    [
      // T5.7 M-4, amended: a leg's flag names its artifact's tar (_Was:_ 'an --electron-builder-cache that is a file',
      // refused as "is no folder").
      'an --electron-builder-cache-win that names a file of another name',
      () => {
        const w = arWorld('pre-cache-file')
        writeFileSync(at(w, 'a-file'), '')
        return { w, more: { electronBuilderCacheWin: at(w, 'a-file') } }
      },
      (w) => `--electron-builder-cache-win ${at(w, 'a-file')} is not the release run's artifact file electron-builder-cache-win.tar (its name is a-file)`
    ],
    [
      'an --electron-builder-cache-win that names another leg’s tar (T5.7 M-4)',
      () => {
        const w = arWorld('pre-cache-other-leg')
        return { w, more: { electronBuilderCacheWin: w.options.electronBuilderCacheMac } }
      },
      (w) => `--electron-builder-cache-win ${w.options.electronBuilderCacheMac} is not the release run's artifact file electron-builder-cache-win.tar (its name is electron-builder-cache-mac.tar)`
    ],
    [
      'an --electron-builder-cache-linux that names its tar’s name in another letter case (T5.7 M-4)',
      () => {
        const w = arWorld('pre-cache-case')
        const file = at(w, 'case', 'Electron-Builder-Cache-linux.tar')
        mkdirSync(dirname(file))
        writeFileSync(file, AR_CACHES.linux)
        return { w, more: { electronBuilderCacheLinux: file } }
      },
      (w) => `--electron-builder-cache-linux ${at(w, 'case', 'Electron-Builder-Cache-linux.tar')} is not the release run's artifact file electron-builder-cache-linux.tar (its name is Electron-Builder-Cache-linux.tar)`
    ],
    [
      'an --electron-builder-cache-mac that names a folder of its tar’s name (T5.7 M-4)',
      () => {
        const w = arWorld('pre-cache-folder')
        mkdirSync(at(w, 'folder', 'electron-builder-cache-mac.tar'), { recursive: true })
        return { w, more: { electronBuilderCacheMac: at(w, 'folder', 'electron-builder-cache-mac.tar') } }
      },
      (w) => `--electron-builder-cache-mac ${at(w, 'folder', 'electron-builder-cache-mac.tar')} is no regular file`
    ],
    [
      'a --build-logs folder that does not exist',
      () => {
        const w = arWorld('pre-logs-none')
        return { w, more: { buildLogs: at(w, 'no-such-logs') } }
      },
      (w) => `--build-logs ${at(w, 'no-such-logs')} cannot be read (ENOENT)`
    ]
  ])('refuses %s, before any request, and makes no out folder', async (_name, make, why) => {
    const { w, more = {} } = make()
    const run = await runArchive(w, more)
    const expected = why(w)
    if (typeof expected === 'string') expect(run.refusal).toBe(expected)
    else expect(run.refusal ?? '(written)').toMatch(expected)
    expect(run.requests).toEqual([])
    expect(existsSync(more.out ?? w.out)).toBe(false)
  })

  it('refuses a link inside a folder it copies (a junction on Windows), before any request: copy what it points to into the folder first', async () => {
    const w = arWorld('pre-link')
    // T5.7 M-4, amended: the logs' folder (a cache is a tar now; _Was:_ the cache folder, '--electron-builder-cache holds
    // linked, …').
    const link = join(w.options.buildLogs, 'linked')
    symlinkSync(w.options.walkBuild!, link, process.platform === 'win32' ? 'junction' : 'dir')
    try {
      const run = await runArchive(w)
      expect(run.refusal).toBe('--build-logs holds linked, which is no regular file or folder (a link?): copy what it points to into the folder first')
      expect(run.requests).toEqual([])
      expect(existsSync(w.out)).toBe(false)
    } finally {
      // The link itself, never what it points to (unlink removes a junction or a directory link by its name).
      await fsp.unlink(link)
    }
  })

  // T5.7 m-5 (record §9.9): every copied file's path can be restored on Windows and exFAT: each segment 1 to 255 bytes of
  // UTF-8, no control character, none of < > : " / \ | ? *, no trailing dot or space, no Windows device name, no two
  // siblings equal after the A-Z fold; refused before any request, by flag and relative path. A name with ':' cannot be
  // made on Windows (NTFS takes it for a stream), so that row runs on macOS and Linux; a trailing dot is made there
  // through the \\?\ prefix, which keeps it; the fold twins need a case-sensitive folder (fsutil on Windows; a
  // case-insensitive macOS volume cannot hold them, and the row says so and skips).
  const RESTORE = "cannot be restored on Windows or exFAT"
  it.skipIf(process.platform === 'win32')('refuses a log named with ":", before any request: Windows and exFAT hold no such name (T5.7 m-5)', async () => {
    const w = arWorld('m5-colon')
    mkdirSync(join(w.options.buildLogs, 'build-mac'))
    writeFileSync(join(w.options.buildLogs, 'build-mac', '2_Run a:b.txt'), 'a log\n')
    const run = await runArchive(w)
    expect(run.refusal).toBe(`--build-logs holds build-mac/2_Run a:b.txt, whose name "2_Run a:b.txt" ${RESTORE} (one of < > : " / \\ | ? *): rename it before the archive is made`)
    expect(run.requests).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })

  it('refuses a walk-build file whose name ends with a dot, before any request (T5.7 m-5)', async () => {
    const w = arWorld('m5-dot')
    const name = 'HilbertRaum-1.1.0-portable.exe.'
    // \\?\ keeps a trailing dot on Windows (Win32 drops it); elsewhere the name is made as it is.
    const file = process.platform === 'win32' ? `\\\\?\\${join(w.options.walkBuild!, name)}` : join(w.options.walkBuild!, name)
    writeFileSync(file, 'a stand-in walk build\n')
    try {
      expect(readdirSync(w.options.walkBuild!)).toContain(name)
      const run = await runArchive(w)
      expect(run.refusal).toBe(`--walk-build holds ${name}, whose name "${name}" ${RESTORE} (a trailing dot or space): rename it before the archive is made`)
      expect(run.requests).toEqual([])
      expect(existsSync(w.out)).toBe(false)
    } finally {
      // By the same name it was made under (on Windows the \\?\ form, which keeps the dot).
      await fsp.unlink(file)
    }
  })

  it('refuses two logs whose names are one after the A-Z fold, before any request (T5.7 m-5)', async (ctx) => {
    const w = arWorld('m5-fold')
    const dir = join(w.options.buildLogs, 'build-mac')
    mkdirSync(dir)
    // An empty folder made case-sensitive on Windows (no elevation needed); Linux's folders are.
    if (process.platform === 'win32') expect(spawnSync('fsutil.exe', ['file', 'setCaseSensitiveInfo', dir, 'enable'], { windowsHide: true }).status).toBe(0)
    writeFileSync(join(dir, '1_Set-up-job.txt'), 'a log\n')
    writeFileSync(join(dir, '1_set-up-job.txt'), 'another log\n')
    // A volume that folds letter case (macOS's default) holds one of the two: nothing to check there.
    if (readdirSync(dir).length !== 2) ctx.skip()
    const run = await runArchive(w)
    expect(run.refusal).toBe(`--build-logs holds build-mac/1_Set-up-job.txt and build-mac/1_set-up-job.txt, one name after the A-Z fold: they ${RESTORE} side by side`)
    expect(run.requests).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })

  it('copies names Windows and exFAT restore: a space, a leading dot, parentheses, a non-ASCII letter, a device name only begun (T5.7 m-5)', async () => {
    // As GitHub names a step's log in a run's log archive, and as the Windows cache holds them (`Contrib/Language files`,
    // `.DS_Store`; impl/p5/T5.7/fix-1/m5-stop-evidence.txt).
    const logs = { ...AR_LOGS, 'build-win/1_Set up job.txt': 'a log\n', 'build-win/.DS_Store': 'x', 'build-mac (arm64)/Schritt ü.txt': 'a log\n', 'build-linux/CON SOLE.txt': 'a log\n' }
    const w = arWorld('m5-pass', { logs })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).files.filter((f) => f.path.startsWith('build-logs/')).map((f) => f.path).sort()).toEqual(Object.keys(logs).map((rel) => `build-logs/${rel}`).sort())
  })
})

describeTools('archive-toolchain refuses a download that is not its pin’s, and leaves nothing behind (T5.12; record §9.9)', () => {
  const other = Buffer.from('other bytes than the pin names\n')
  const electronSums = (lines: (sums: string[]) => string[]): Buffer => {
    const text = `${lines(AR_ELECTRON_FILES.map((f) => `${hex(standInBytes(electronAt(f)))} *${f}`)).join('\n')}\n`
    return Buffer.from(text)
  }
  it.each<[string, ArchiveWorldOptions, (w: ArchiveWorld) => void, string]>([
    ['an npm tarball of other bytes', {}, (w) => w.answers.set(AR_NPM.tool, { status: 200, bytes: other }), `${AR_NPM.tool} does not match its integrity in package-lock.json (${sri(standInBytes(AR_NPM.tool))}): a hash mismatch refuses the run`],
    [
      'an npm tarball whose sha512 matches but whose second integrity (sha1) does not: every entry is checked',
      {
        lock: (l) => {
          const packages = l.packages as Record<string, Record<string, unknown>>
          for (const key of ['node_modules/left-pad', 'apps/desktop/node_modules/left-pad']) packages[key].integrity = `${sri(standInBytes(AR_NPM.leftPad))} ${sri(other, 'sha1')}`
        }
      },
      () => {},
      `${AR_NPM.leftPad} does not match its integrity in package-lock.json (${sri(standInBytes(AR_NPM.leftPad))} ${sri(other, 'sha1')}): a hash mismatch refuses the run`
    ],
    [
      'an Electron zip of other bytes',
      {},
      (w) => w.answers.set(electronAt(AR_ELECTRON_FILES[1]), { status: 200, bytes: other }),
      // T5.12 fix F2: both lists named (_Was:_ "does not match Electron's SHASUMS256.txt (sha256 …)").
      `${electronAt(AR_ELECTRON_FILES[1])} does not match the electron package's checksums.json and Electron's SHASUMS256.txt (sha256 ${hex(standInBytes(electronAt(AR_ELECTRON_FILES[1])))}): a hash mismatch refuses the run`
    ],
    ['a Node file of other bytes', {}, (w) => w.answers.set(nodeAt(AR_NODE_FILES[3]), { status: 200, bytes: other }), `${nodeAt(AR_NODE_FILES[3])} does not match nodejs.org's SHASUMS256.txt (sha256 ${hex(standInBytes(nodeAt(AR_NODE_FILES[3])))}): a hash mismatch refuses the run`],
    ['an engine archive of other bytes', {}, (w) => w.answers.set(AR_ENGINES.kiwixSource, { status: 200, bytes: other }), `${AR_ENGINES.kiwixSource} does not match its sha256 in model-manifests/runtime-sources.yaml (${hex(standInBytes(AR_ENGINES.kiwixSource))}): a hash mismatch refuses the run`],
    ['an answer other than HTTP 200', {}, (w) => w.answers.set(AR_ENGINES.ocrEng, { status: 503, bytes: null }), `${AR_ENGINES.ocrEng} answers HTTP 503: nothing is kept (run the tool again once the host answers)`],
    ['an answer the io reports but never wrote', {}, (w) => w.answers.set(AR_NPM.leftPad, { status: 200, bytes: null }), `${AR_NPM.leftPad} was not written into the archive (ENOENT)`],
    [
      'a hash list longer than its cap',
      {},
      (w) => w.answers.set(electronAt('SHASUMS256.txt'), { status: 200, bytes: Buffer.concat([electronSums((s) => s), Buffer.alloc(1_048_576, 0x0a)]) }),
      `${electronAt('SHASUMS256.txt')} is larger than 1048576 bytes`
    ],
    ['a hash list that lists no file of the three', {}, (w) => w.answers.set(electronAt('SHASUMS256.txt'), { status: 200, bytes: electronSums((s) => [s[0], s[2]]) }), `Electron's SHASUMS256.txt lists no ${AR_ELECTRON_FILES[1]}`],
    [
      'a hash list that lists a file twice with two sha256 values',
      {},
      (w) => w.answers.set(electronAt('SHASUMS256.txt'), { status: 200, bytes: electronSums((s) => [...s, `${'2'.repeat(64)} *${AR_ELECTRON_FILES[2]}`]) }),
      `Electron's SHASUMS256.txt lists ${AR_ELECTRON_FILES[2]} twice, with two sha256 values`
    ]
  ])('refuses %s, and removes everything the run wrote, the out folder included', async (_name, options, change, why) => {
    const w = arWorld('refused', options)
    change(w)
    const run = await runArchive(w)
    expect(run.refusal).toBe(why)
    expect(run.requests.length).toBeGreaterThan(0)
    expect(existsSync(w.out)).toBe(false)
  })

  // node's fetch throws the same TypeError, "fetch failed", for every network failure. The errors have the forms Node
  // 24.23's fetch gave for a failed local lookup, a closed port on both loopback addresses and a time limit; only the cause
  // that names an address is made up (no message of Node's was seen to name one).
  const fetchFailed = (cause: Error): Error => new TypeError('fetch failed', { cause })
  const coded = (code: string, message: string, more: Record<string, unknown> = {}): Error => Object.assign(new Error(message), { code, ...more })
  it.each<[string, Error, string]>([
    [
      'a name lookup that failed, by the host asked for: the file host GitHub redirects to, not the pin’s',
      fetchFailed(coded('ENOTFOUND', 'getaddrinfo ENOTFOUND release-assets.githubusercontent.com', { syscall: 'getaddrinfo', hostname: 'release-assets.githubusercontent.com' })),
      'ENOTFOUND release-assets.githubusercontent.com'
    ],
    [
      'a host none of whose addresses answers (an AggregateError), each reason once',
      fetchFailed(
        Object.assign(new AggregateError([coded('ETIMEDOUT', 'connect ETIMEDOUT 192.0.2.1:443'), coded('ETIMEDOUT', 'connect ETIMEDOUT 192.0.2.2:443'), coded('ENETUNREACH', 'connect ENETUNREACH 2001:db8::1:443 - Local (:::0)')]), { code: 'ETIMEDOUT' })
      ),
      'ETIMEDOUT, ENETUNREACH'
    ],
    [
      'a cause without a code, by its message on one line, a redirect’s address in it without its credential and its signed query',
      fetchFailed(new Error('cannot follow https://user:word@files.example.invalid/a.zip?sp=r&sig=c2VjcmV0&jwt=ey.J0 of the\nanswer')),
      'cannot follow https://files.example.invalid/a.zip of the answer'
    ],
    ['a download past its time limit, which has no cause', new DOMException('The operation was aborted due to timeout', 'TimeoutError'), 'The operation was aborted due to timeout'],
    ['a full disk, no network failure', coded('ENOSPC', 'ENOSPC: no space left on device, write'), 'ENOSPC']
  ])('names the address and the reason of %s (#1081)', async (_name, error, reason) => {
    const w = arWorld('failed')
    w.answers.set(AR_ENGINES.llamaWin, { status: 0, bytes: null, throws: error })
    const run = await runArchive(w)
    expect(run.refusal).toBe(`${AR_ENGINES.llamaWin} could not be downloaded (${reason})`)
    expect(existsSync(w.out)).toBe(false)
  })
})

/** archive-toolchain's CLI over `w` with STAND_IN_HOOK answering the world's addresses; its lines and what was served. */
function runArchiveCli(w: ArchiveWorld, argv: string[], fetches: Record<string, StandInFetch>): { status: number | null; stdout: string[]; stderr: string[]; served: Record<string, number> } {
  const dir = tempRoot('release-tooling-archive-standin')
  const hook = join(dir, 'stand-in-hook.mjs')
  writeFileSync(hook, STAND_IN_HOOK)
  const log = join(dir, 'log.jsonl')
  writeFileSync(log, '')
  const world = join(dir, 'world.json')
  writeFileSync(world, JSON.stringify({ log, gh: {}, fetch: fetches }))
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(gitEnv())) if (name.toUpperCase() !== 'NODE_OPTIONS') env[name] = value
  env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(hook).href}`.trim()
  env.HR_TEST_STAND_IN_WORLD = world
  const r = spawnSync(process.execPath, [ARCHIVE_TOOLCHAIN, ...argv], { encoding: 'utf8', env, windowsHide: true, timeout: hangBudgetMs(40_000) })
  const lines = (text: string): string[] => text.split(/\r?\n/).filter((l) => l.startsWith('archive-toolchain:'))
  const entries = readFileSync(log, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Record<string, unknown>)
  return { status: r.status, stdout: lines(r.stdout), stderr: lines(r.stderr), served: Object.assign({}, ...entries.filter((e) => e.served !== undefined).map((e) => e.served as Record<string, number>)) as Record<string, number> }
}
const archiveArgv = (w: ArchiveWorld): string[] => [
  '--tag', AR_TAG, '--checkout', w.checkout, '--node-version', AR_NODE,
  '--electron-builder-cache-win', w.options.electronBuilderCacheWin!, '--electron-builder-cache-mac', w.options.electronBuilderCacheMac!, '--electron-builder-cache-linux', w.options.electronBuilderCacheLinux!,
  '--build-logs', w.options.buildLogs, '--walk-build', w.options.walkBuild!, '--out', w.out
]
const standInAnswers = (w: ArchiveWorld): Record<string, StandInFetch> =>
  Object.fromEntries([...w.answers].map(([url, a]) => [url, { status: a.status, base64: (a.bytes ?? Buffer.alloc(0)).toString('base64') }]))

describeTools('archive-toolchain’s command line (T5.12)', () => {
  // T5.7 M-4: one cache flag per build leg, each optional (a leg not given is named missing); the single
  // --electron-builder-cache is gone (_Was:_ the rows below with '--electron-builder-cache', 'e', valid).
  const legs = ['--electron-builder-cache-win', 'ew', '--electron-builder-cache-mac', 'em', '--electron-builder-cache-linux', 'el']
  it.each<[string[], boolean]>([
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--out', 'o'], true],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--walk-build', 'w', '--out', 'o'], true],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', '--electron-builder-cache-win', 'ew', '--build-logs', 'l', '--out', 'o'], true],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', '--build-logs', 'l', '--out', 'o'], true],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', '--electron-builder-cache', 'e', '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--electron-builder-cache-win', 'ew2', '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24', ...legs, '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--out', 'o'], false],
    [['--tag', '-v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--tag', 'v1.2.1', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--out', 'o', '--mirror', 'm'], false]
  ])('parses %j as %s', (argv, valid) => {
    const parsed = archiveTool.parseArgs(argv)
    expect(parsed !== null && parsed !== 'help').toBe(valid)
  })

  it('prints its help (exit 0) and its usage on a usage error (exit 2)', () => {
    const help = spawnSync(process.execPath, [ARCHIVE_TOOLCHAIN, '--help'], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
    expect(help.status).toBe(0)
    expect(help.stdout.trim()).toBe(archiveTool.HELP)
    const usage = spawnSync(process.execPath, [ARCHIVE_TOOLCHAIN, '--tag', AR_TAG], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
    expect(usage.status).toBe(2)
    expect(usage.stderr).toMatch(/^archive-toolchain: usage: /)
  })

  it(
    'writes the archive as the owner runs it, node’s fetch answering each pinned address once, and nothing on stderr',
    () => {
      const w = arWorld('cli')
      const r = runArchiveCli(w, archiveArgv(w), standInAnswers(w))
      expect(r.stderr).toEqual([])
      expect(r.status).toBe(0)
      // 26 with the bundle (T5.12 fix F1; _Was:_ 25); 28 with a cache tar per leg (3 files for the 2 of one cache folder)
      // and the setup-node log (T5.7 M-4, m-4; _Was:_ 26).
      expect(r.stdout.at(-1)).toMatch(/^archive-toolchain: wrote .*toolchain-archive\.json: 28 files recorded, 0 parts missing$/)
      const pinned = [electronAt('SHASUMS256.txt'), ...AR_ELECTRON_FILES.map(electronAt), nodeAt('SHASUMS256.txt'), ...AR_NODE_FILES.map(nodeAt), ...Object.values(AR_ENGINES), ...Object.values(AR_NPM)]
      expect(Object.keys(r.served).sort()).toEqual([...pinned].sort())
      for (const url of pinned) expect(readFileSync(join(w.out, ...archivedAt(url).split('/')))).toEqual(w.answers.get(url)!.bytes)
    },
    testBudgetMs(60_000)
  )

  it(
    'stops reading an answer past its cap, never buffers or keeps the whole answer, and leaves nothing behind',
    () => {
      const w = arWorld('cli-cap')
      const fetches = standInAnswers(w)
      const url = nodeAt('SHASUMS256.txt')
      fetches[url] = { ...fetches[url], extra: 8 * 1_048_576 }
      const r = runArchiveCli(w, archiveArgv(w), fetches)
      expect(r.stderr).toEqual([`archive-toolchain: ${url} is larger than 1048576 bytes; nothing left behind`])
      expect(r.status).toBe(1)
      expect(r.served[url]).toBeGreaterThan(1_048_576)
      expect(r.served[url]).toBeLessThan(1_048_576 + 4 * 65536)
      expect(existsSync(w.out)).toBe(false)
    },
    testBudgetMs(60_000)
  )

  it(
    'names the address and the reason of a connection that breaks in the middle of a file, and leaves nothing behind (#1081)',
    () => {
      const w = arWorld('cli-breaks')
      const fetches = standInAnswers(w)
      const url = nodeAt(AR_NODE_FILES[3])
      fetches[url] = { status: 200, base64: Buffer.alloc(100_000).toString('base64'), breaks: { code: 'UND_ERR_SOCKET', message: 'other side closed' } }
      const r = runArchiveCli(w, archiveArgv(w), fetches)
      expect(r.stderr).toEqual([`archive-toolchain: ${url} could not be downloaded (UND_ERR_SOCKET); nothing left behind`])
      expect(r.status).toBe(1)
      expect(r.served[url]).toBe(100_000)
      expect(existsSync(w.out)).toBe(false)
    },
    testBudgetMs(60_000)
  )

  it('imports node built-ins, its siblings and the shared hook only (no tests/helpers/, no generator; CF-45)', () => {
    const specifiers = [...readFileSync(ARCHIVE_TOOLCHAIN, 'utf8').matchAll(/^import\s[^']*'([^']+)'/gm)].map((m) => m[1])
    expect(specifiers.length).toBeGreaterThan(0)
    for (const s of specifiers) expect(s).toMatch(/^(?:node:[a-z/_]+|\.\/(?:trust-core|walk-build)\.mjs)$/)
  })
})

// ---- check-draft post’s mirror step (T5.12; record §9.9; O14), with the archive tool’s rows of T5.12 (T5.7 split) ----
// The rows run check-draft over the world tests/helpers/release-tooling-scenarios.ts builds (cdWorld), as the draft
// check’s own rows do (release-tooling-check-draft.test.ts).

describeTools('check-draft post: the mirror step, the release’s second home (record §9.9; O14; T5.12)', () => {
  const mirrorLine = (n: number, tag: string): string => `check-draft: the mirror ${MIRROR}: ${n} assets of ${tag}, each the published asset's size and GitHub's sha256 (record §9.9; O14)`
  /** The hashed downloads at the mirror, in order. */
  const atMirror = (run: CheckRun): Array<{ url: string; maxBytes: number }> => run.hashed.filter((h) => h.url.startsWith(`${MIRROR}/`))

  it('fetches every asset of a Kit release from <mirror>/<tag>/<asset name>, read no further than the asset’s size, and passes when each is GitHub’s; a base given with a trailing slash names the same addresses', async () => {
    for (const mirror of [MIRROR, `${MIRROR}/`]) {
      const w = cdWorld('mirror-kit', { stage: 'post' })
      const run = await approved(w, { mirror })
      const assets = w.releases.get(w.tag)!.assets as Array<{ name: string; size: number }>
      expect(atMirror(run)).toEqual(assets.map((a) => ({ url: mirrorDownload(w.tag, a.name), maxBytes: a.size })))
      // 6 with CI's payload, which the release carries as release.yml makes its draft (T5.7 m-3; _Was:_ 5).
      expect(run.lines.slice(-2)).toEqual([mirrorLine(6, 'v1.2.0'), 'check-draft: post-publish check passed: v1.2.0 (kit)'])
    }
  })

  it.each<[string, (w: CdWorld) => void, (w: CdWorld) => string]>([
    [
      'a file the mirror lacks (HTTP 404)',
      (w) => w.hashes.delete(mirrorDownload(w.tag, 'update-1.2.0.hrupdate')),
      (w) => `the mirror has no update-1.2.0.hrupdate at ${mirrorDownload(w.tag, 'update-1.2.0.hrupdate')} (HTTP 404): the release's second home lacks it (record §9.9; O14)`
    ],
    [
      'a file of other bytes and the same size',
      (w) => w.hashes.set(mirrorDownload(w.tag, 'HilbertRaum-1.2.0.AppImage'), { status: 200, size: Number(assetOf(w, 'HilbertRaum-1.2.0.AppImage').size), sha256: 'd'.repeat(64) }),
      (w) => `the mirror's HilbertRaum-1.2.0.AppImage at ${mirrorDownload(w.tag, 'HilbertRaum-1.2.0.AppImage')} is not the published asset (its size or sha256 differs from GitHub's ${String(assetOf(w, 'HilbertRaum-1.2.0.AppImage').digest).slice('sha256:'.length)})`
    ],
    [
      'a file of another size (the stand-in answers GitHub’s sha256, so the size alone differs)',
      (w) => {
        const asset = assetOf(w, ENVELOPE_NAME)
        w.hashes.set(mirrorDownload(w.tag, ENVELOPE_NAME), { status: 200, size: Number(asset.size) - 1, sha256: String(asset.digest).slice('sha256:'.length) })
      },
      (w) => `the mirror's ${ENVELOPE_NAME} at ${mirrorDownload(w.tag, ENVELOPE_NAME)} is not the published asset (its size or sha256 differs from GitHub's ${String(assetOf(w, ENVELOPE_NAME).digest).slice('sha256:'.length)})`
    ]
  ])('refuses by name %s (record §9.9; O14)', async (_name, change, why) => {
    const w = cdWorld('mirror-refused', { stage: 'post' })
    change(w)
    await refusedCheck(w, why(w))
  })

  it.each<[string, CdOptions]>([
    ['a Kit release', { stage: 'post' }],
    ['a fix release', { stage: 'post', kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')], latestTag: 'v1.1.0' }]
  ])('refuses %s published without --mirror, after every other check: its second home is not checked (record §9.9; O14)', async (_name, options) => {
    const run = await refusedCheck(cdWorld('mirror-none', options), "no mirror given (--mirror): the release's second home is not checked (record §9.9; O14)", { mirror: undefined })
    expectLine(run.lines, /^check-draft: \d+ published assets re-hashed from their public addresses: /)
    expect(atMirror(run)).toEqual([])
  })

  it('prints a line for a DIY release published without --mirror, and compares its assets when one is given (record §9.9)', async () => {
    const without = await approved(cdWorld('mirror-diy', { stage: 'post', kind: 'diy' }))
    expect(without.lines.slice(-2)).toEqual(["check-draft: no mirror given (--mirror): the DIY release's second home is not checked (record §9.9)", 'check-draft: post-publish check passed: v1.2.0 (diy)'])
    expect(atMirror(without)).toEqual([])
    const given = await approved(cdWorld('mirror-diy-given', { stage: 'post', kind: 'diy' }), { mirror: MIRROR })
    // 6 with CI's payload, which a DIY draft carries too (T5.7 m-3; _Was:_ 5).
    expect(given.lines.slice(-2)).toEqual([mirrorLine(6, 'v1.2.0'), 'check-draft: post-publish check passed: v1.2.0 (diy)'])
  })

  it('checks a files-only engine release, its tag no v* tag, as a DIY one with --mirror: each engine archive at the mirror must be GitHub’s (record §9.7, §9.9)', async () => {
    const w = cdWorld('mirror-engines', { stage: 'post', kind: 'diy', tag: 'engines-2026-11' })
    const archives: Array<readonly [string, Buffer]> = [
      ['whisper-v1.8.6-bin-macos-arm64.tar.gz', Buffer.from('a stand-in engine archive made here\n')],
      ['whisper-v1.8.6-bin-linux-x64.tar.gz', Buffer.from('another stand-in engine archive made here\n')]
    ]
    w.releases.get(w.tag)!.assets = archives.map(([name, bytes]) => ({ name, size: bytes.length, digest: `sha256:${hex(bytes)}`, state: 'uploaded' }))
    for (const [name, bytes] of archives) {
      w.hashes.set(download(w.tag, name), { status: 200, size: bytes.length, sha256: hex(bytes) })
      w.hashes.set(mirrorDownload(w.tag, name), { status: 200, size: bytes.length, sha256: hex(bytes) })
    }
    const run = await approved(w, { mirror: MIRROR })
    expect(atMirror(run).map((h) => h.url)).toEqual(archives.map(([name]) => `${MIRROR}/engines-2026-11/${name}`))
    expect(run.lines.slice(-2)).toEqual([mirrorLine(2, 'engines-2026-11'), 'check-draft: post-publish check passed: engines-2026-11 (diy)'])
    w.hashes.delete(mirrorDownload(w.tag, archives[1][0]))
    await refusedCheck(w, `the mirror has no ${archives[1][0]} at ${MIRROR}/engines-2026-11/${archives[1][0]} (HTTP 404): the release's second home lacks it (record §9.9; O14)`, { mirror: MIRROR })
  })

  it.each<[string, Partial<CheckOptions>]>([
    ['an http address', { mirror: 'http://mirror.example.invalid/hilbertraum' }],
    ['an address with a credential', { mirror: 'https://owner:secret@mirror.example.invalid/hilbertraum' }],
    ['an address with a query', { mirror: `${MIRROR}?token=1` }],
    ['an address with an empty query', { mirror: `${MIRROR}?` }],
    ['an address with a fragment', { mirror: `${MIRROR}#top` }],
    ['an address with an empty fragment', { mirror: `${MIRROR}#` }],
    ['an address with a space', { mirror: `${MIRROR} x` }],
    ['no address', { mirror: 'mirror.example.invalid/hilbertraum' }],
    ['a pre-publish check', { stage: 'pre', mirror: MIRROR }]
  ])('refuses %s as --mirror, before anything is read: an https base address, post only (a usage error)', async (_name, more) => {
    const run = runCheck(cdWorld('mirror-usage', { stage: 'post' }), more)
    await expect(run).rejects.toThrow(TypeError)
    await expect(run).rejects.toThrow('mirror is the https base address of the release mirror (no credential, query or fragment), for the post-publish check only')
  })
})
