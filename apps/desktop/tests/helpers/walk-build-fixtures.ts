import { afterAll, beforeAll } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { builderRequire } from './asar-layout'
import { tempRoot } from './db-fixtures'
import { REPO_ROOT } from './repo-files'

// The fixtures of the walk-build rows that T7.7a added (app-update plan G-4 (d), W-35; docs/app-updates.md §10.4):
// walk-build-copy.test.ts, walk-build-apps.test.ts, walk-build-checks.test.ts, walk-build-wait.test.ts and
// walk-build-box.test.ts. Throw-away
// source repositories in temp folders (some with stand-in build tools in their node_modules), the module's loader and
// types, and small readers of what a build left. Importing this file starts no process, runs no git and writes no file
// (it reads this checkout's keys.json, app package file and build config); a test file calls `setUpWalkFixtures()` once
// for its git configuration and its link sweep. walk-build.test.ts (T6.11's rows) keeps fixtures of its own.

interface ScratchLink {
  readonly path: string
  readonly target: string
}
export interface ScratchCopy {
  /** The copy's id: 32 lower-case hex, the text of its markers. */
  readonly id: string
  readonly dir: string
  readonly desktopDir: string
  readonly keysJson: string
  readonly commit: string
  readonly keyIds: readonly string[]
  readonly links: readonly ScratchLink[]
  remove(): void
}
interface MakeOptions {
  repo: string
  rev: unknown
  root: string
  publicKeys: unknown
  name?: string
}
/** A build copy is a scratch copy with real package folders and the walk's package name. */
export interface BuildCopy extends ScratchCopy {
  readonly packageJson: string
}
export interface BuiltApp {
  readonly kind: 'app' | 'stub'
  readonly version: string
  /** The build's own folder, `<copy>/apps/desktop/release/walk/<kind>-<version>`. */
  readonly dir: string
  readonly exe: string
  readonly asar: string
  /** P11b T11.6: the sha256 of the `model-manifests/runtime-sources.yaml` the build bundles, or null when it bundles none. */
  readonly yaml: string | null
}
interface WalkBuild {
  makeScratchCopy(o: MakeOptions): Promise<ScratchCopy>
  makeBuildCopy(o: MakeOptions): Promise<BuildCopy>
  buildWalkApps(o: { repo: string; dir: string; apps: unknown; stepLimitMs?: unknown }): Promise<{ builds: BuiltApp[] }>
  processesInside(dir: string): Array<{ pid: number; command: string }>
  removeScratchCopy(o: { repo: string; dir: string }): void
  versionOverride(version: unknown): { version: string; arg: string }
}

export const SCRIPT = join(REPO_ROOT, 'scripts', 'release', 'walk-build.mjs')
/** The script is plain ESM without a declaration file: loaded by URL, typed above. */
export const walkBuild = async (): Promise<WalkBuild> => (await import(pathToFileURL(SCRIPT).href)) as WalkBuild
/** The script run as the program by plain Node. */
export const runScript = (...args: string[]): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })

const KEYS_PATH = ['apps', 'desktop', 'src', 'main', 'services', 'updates', 'keys.json']
export const KEYS_REL = KEYS_PATH.join('/')
/** This checkout's committed keys.json (the production set): the sources the tests make commit its bytes. */
export const COMMITTED_KEYS = readFileSync(join(REPO_ROOT, ...KEYS_PATH))
const COMMITTED_VALUE = (JSON.parse(COMMITTED_KEYS.toString('utf8')) as { key_set: string }).key_set
/** The marker with its colon, taken from the committed value (never spelled here). */
const MARKER = COMMITTED_VALUE.slice(0, COMMITTED_VALUE.indexOf(':') + 1)

/** The app's package file and build config, '/'-separated, and this checkout's bytes of each. */
export const PACKAGE_REL = 'apps/desktop/package.json'
export const BUILDER_REL = 'apps/desktop/electron-builder.yml'
export const DESKTOP_PACKAGE = readFileSync(join(REPO_ROOT, ...PACKAGE_REL.split('/')), 'utf8')
export const BUILDER_YML = readFileSync(join(REPO_ROOT, ...BUILDER_REL.split('/')), 'utf8')
/** The walk builds' package name (record §10.4): their profile is `<app data>/@hilbertraum/desktop-walk`. */
export const WALK_NAME = '@hilbertraum/desktop-walk'

/** A fresh Ed25519 public key in the record's form (base64 of the 44 SPKI bytes); the private half is never exported. */
export const publicKey = (): string => generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
/** keys.json as the record's form writes it: one field, two-space indent, LF line ends, an LF at the end. */
export const keysText = (keys: readonly string[]): string => `{\n  "key_set": "${MARKER}${keys.join(',')}"\n}\n`

/** The developer's global and system git config (hooks, templates, signing) and a hook's GIT_DIR stay out. */
let emptyConfig = ''
export function gitIn(cwd: string, args: string[], options: { env?: NodeJS.ProcessEnv; input?: string } = {}): string {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: '1' }
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[k]
  return execFileSync('git', ['-c', 'user.name=walk-test', '-c', 'user.email=walk-test@example.invalid', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    env: { ...env, ...options.env },
    encoding: 'utf8',
    input: options.input,
    stdio: ['pipe', 'pipe', 'pipe']
  })
}

/** Every scratch folder this file made: the teardown removes any link left in one by its own name. */
const scratchRoots: string[] = []
/** A folder of its own under the OS temp folder, in the file system's spelling. */
export function scratch(label: string): string {
  const root = realpathSync.native(tempRoot(`walk-${label}`))
  scratchRoots.push(root)
  return root
}

/** A link removed by its own name (never a recursive removal): a junction on Windows, a symlink elsewhere. */
export const unlinkByName = (link: string): void => (process.platform === 'win32' ? rmdirSync(link) : unlinkSync(link))

/** Every link under `dir`, sorted; links are never followed. */
export function linksIn(dir: string): string[] {
  const found: string[] = []
  const folders = [dir]
  while (folders.length > 0) {
    const folder = folders.pop()!
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isSymbolicLink()) found.push(path)
      else if (entry.isDirectory()) folders.push(path)
    }
  }
  return found.sort()
}

/**
 * Registers the file's hooks: before its rows, the empty git configuration `gitIn` uses; after them, every link left
 * in a scratch folder (by a row that failed half way, or under a mutation) removed by its own name, before the harness
 * removes the folders (a file's after-hook runs before the harness's).
 */
export function setUpWalkFixtures(): void {
  beforeAll(() => {
    emptyConfig = join(scratch('config'), 'empty.gitconfig')
    writeFileSync(emptyConfig, '')
  })
  afterAll(() => {
    for (const root of scratchRoots) if (existsSync(root)) for (const link of linksIn(root)) unlinkByName(link)
  })
}

export interface Source {
  readonly repo: string
  /** The first commit and HEAD (the second). */
  readonly first: string
  readonly head: string
  git(...args: string[]): string
}

/**
 * A source repository: keys.json (this checkout's committed bytes), a lockfile, a .gitignore for node_modules/, a
 * README, the app's package.json and electron-builder.yml (this checkout's bytes) and a stand-in build-date-plugin.ts,
 * in two commits; then the packages a checkout has: node_modules/ at the root and under apps/desktop (`both`), only at
 * the root (`root`) or none; `tools` is `both` with the stand-in build tools of `writeFakeTools`. Each node_modules
 * folder holds a sentinel file.
 */
export function makeSource(label: string, packages: 'both' | 'root' | 'none' | 'tools' = 'both'): Source {
  const repo = scratch(label)
  const git = (...args: string[]): string => gitIn(repo, args)
  const write = (rel: string, data: string | Buffer): void => {
    const file = join(repo, ...rel.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, data)
  }
  write(KEYS_REL, COMMITTED_KEYS)
  write('package-lock.json', '{ "lockfileVersion": 3 }\n')
  write('.gitignore', 'node_modules/\n')
  // The repository's own line-end rule: the script's git calls read the developer's config (core.autocrlf), the
  // tests' do not; with the rule both check out and compare the same bytes, as in this repository.
  write('.gitattributes', '* text=auto eol=lf\n')
  write('README.md', 'one\n')
  // The app's package file and build config (this checkout's bytes), and the build-date step's file, whose presence in
  // HEAD's tree the step needs before it gives a date (a stand-in, as tests/unit/build-date.test.ts writes).
  write(PACKAGE_REL, DESKTOP_PACKAGE)
  write(BUILDER_REL, BUILDER_YML)
  write('apps/desktop/build-date-plugin.ts', '// the app\u{2019}s build-date step (a stand-in)\n')
  git('init', '-q', '--initial-branch=main')
  git('add', '--', KEYS_REL, 'package-lock.json', '.gitignore', '.gitattributes', 'README.md', PACKAGE_REL, BUILDER_REL, 'apps/desktop/build-date-plugin.ts')
  git('commit', '-q', '-m', 'one')
  const first = git('rev-parse', 'HEAD').trim()
  write('README.md', 'two\n')
  git('add', '--', 'README.md')
  git('commit', '-q', '-m', 'two')
  const head = git('rev-parse', 'HEAD').trim()
  if (packages !== 'none') write('node_modules/sentinel.txt', 'root packages\n')
  if (packages === 'both' || packages === 'tools') write('apps/desktop/node_modules/sentinel.txt', 'desktop packages\n')
  if (packages === 'tools') writeFakeTools(repo)
  return { repo, first, head, git }
}

/** The engine pins' file in a tree and in a build's resources (P11b T11.6), '/'-separated. */
export const RUNTIME_YAML_REL = 'model-manifests/runtime-sources.yaml'
/** Stand-in texts of the pins' file: the older revision's (an app built from it, as the walk's vAp bundles b9849's) and
 *  HEAD's. */
export const OLD_YAML = 'llama_cpp:\n  version: b9849\n'
export const NEW_YAML = 'llama_cpp:\n  version: b12110\n'
/** A model manifest beside the pins' file, the same at both revisions. */
export const CHAT_REL = 'model-manifests/chat/one.yaml'
export const CHAT_YAML = 'id: one\n'
/** A source with stand-in build tools (`makeSource`'s `tools`) and model-manifests/ in two more commits: `old` adds the
 *  older pins' file and a chat manifest, HEAD (`head`) holds the newer pins' file (P11b T11.6, the per-app yaml). */
export function manifestsSource(label: string): Source & { readonly old: string } {
  const src = makeSource(label, 'tools')
  const write = (rel: string, text: string): void => {
    const file = join(src.repo, ...rel.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  write(RUNTIME_YAML_REL, OLD_YAML)
  write(CHAT_REL, CHAT_YAML)
  src.git('add', '--', RUNTIME_YAML_REL, CHAT_REL)
  src.git('commit', '-q', '-m', 'three')
  const old = src.git('rev-parse', 'HEAD').trim()
  write(RUNTIME_YAML_REL, NEW_YAML)
  src.git('add', '--', RUNTIME_YAML_REL)
  src.git('commit', '-q', '-m', 'four')
  return { ...src, old, head: src.git('rev-parse', 'HEAD').trim() }
}

/** A commit on top of HEAD (on no branch), its tree changed by `change` through an index file of its own. */
export function variantCommit(src: Source, change: (index: (args: string[], input?: string) => string) => void): string {
  const env = { GIT_INDEX_FILE: join(scratch('index'), 'index') }
  const index = (args: string[], input?: string): string => gitIn(src.repo, args, { env, input })
  index(['read-tree', src.head])
  change(index)
  const tree = index(['write-tree']).trim()
  return index(['commit-tree', tree, '-p', src.head, '-m', 'variant']).trim()
}

/** A variant commit whose file at `rel` holds `text`. */
export const variantWith = (src: Source, rel: string, text: string): string =>
  variantCommit(src, (index) => {
    const blob = index(['hash-object', '-w', '--stdin'], text).trim()
    index(['update-index', '--cacheinfo', `100644,${blob},${rel}`])
  })

/** A scratch root as found: its entries when a folder, its text when a file. */
const rootState = (root: string): unknown => (statSync(root).isDirectory() ? readdirSync(root).sort() : readFileSync(root, 'utf8'))

/** What a refused call must leave as it was: the source's worktrees, refs, status and keys.json, and the root. */
export function snapshot(src: Source, root: string): Record<string, unknown> {
  return {
    worktrees: src.git('worktree', 'list', '--porcelain'),
    refs: src.git('for-each-ref'),
    status: src.git('status', '--porcelain', '--ignored'),
    keys: readFileSync(join(src.repo, ...KEYS_PATH), 'utf8'),
    root: rootState(root)
  }
}

/** Every entry under `dir` (links never followed) as `path kind size mtime`, sorted: a folder's state before and after. */
export function manifest(dir: string): string[] {
  const lines: string[] = []
  const folders = [dir]
  while (folders.length > 0) {
    const folder = folders.pop()!
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      const st = lstatSync(path)
      const kind = st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : 'file'
      lines.push(`${relative(dir, path).split(sep).join('/')}\t${kind}\t${kind === 'file' ? st.size : 0}\t${kind === 'dir' ? 0 : Math.trunc(st.mtimeMs)}`)
      if (kind === 'dir') folders.push(path)
    }
  }
  return lines.sort()
}
/** A path's manifest lines without the times: path, kind, size. */
export const shape = (lines: readonly string[]): string[] => lines.map((line) => line.split('\t').slice(0, 3).join('\t'))

/** The files `git ls-files -v` tags `S` (skip-worktree) in `dir`. */
export const skipWorktree = (dir: string): string[] =>
  gitIn(dir, ['ls-files', '-v'])
    .split('\n')
    .filter((line) => line.startsWith('S '))
    .map((line) => line.slice(2))
/** The tracked changes git shows in `dir`, as the build-date step asks for them. */
export const trackedChanges = (dir: string): string => gitIn(dir, ['status', '--porcelain', '--untracked-files=no'])
/** HEAD's committer date in `dir` as the build-date step writes it: UTC to the second, a `Z` at the end. */
export const headDate = (dir: string): string => new Date(gitIn(dir, ['log', '-1', '--format=%cI']).trim()).toISOString().replace(/\.000Z$/, 'Z')

/** `vars` set in this process's environment while `run` runs (the script's git calls read it), restored after. */
export async function withEnv<T>(vars: Readonly<Record<string, string>>, run: () => T | Promise<T>): Promise<T> {
  const saved = Object.keys(vars).map((name) => [name, process.env[name]] as const)
  Object.assign(process.env, vars)
  try {
    return await run()
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

/**
 * The signing and publishing variables a build step must never see (review M2): the certificate and its password in
 * each of electron-builder's spellings, Apple's notarization names, the publish tokens. The rows set each of them for a
 * build and expect none in the stand-in tools' recorded environment.
 */
export const SIGNING_ENV = [
  'CSC_LINK',
  'CSC_KEY_PASSWORD',
  'CSC_NAME',
  'CSC_INSTALLER_LINK',
  'CSC_INSTALLER_KEY_PASSWORD',
  'WIN_CSC_LINK',
  'WIN_CSC_KEY_PASSWORD',
  'MY_CSC_LINK',
  'APPLE_ID',
  'APPLE_APP_SPECIFIC_PASSWORD',
  'APPLE_TEAM_ID',
  'GH_TOKEN',
  'GITHUB_TOKEN'
]
/** The build environment's variables the stand-in tools record (the dead proxy, the update check, run-as-node). */
const TOOL_ENV = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'GLOBAL_AGENT_HTTP_PROXY',
  'GLOBAL_AGENT_HTTPS_PROXY',
  'ELECTRON_GET_USE_PROXY',
  'NO_PROXY',
  'NO_UPDATE_NOTIFIER',
  'CSC_IDENTITY_AUTO_DISCOVERY',
  'ELECTRON_RUN_AS_NODE',
  // What a test runner leaves in the environment: electron-builder logs nothing under VITEST, and a NODE_ENV of `test`
  // is no release build's.
  'NODE_ENV',
  'NODE_OPTIONS',
  'VITEST',
  'VITEST_POOL_ID',
  ...SIGNING_ENV
]
/** The Electron the build config names, and the zip whose sha256 the stand-in electron package's checksums.json holds. */
const ELECTRON_VERSION = (parseYaml(BUILDER_YML) as { electronVersion: string }).electronVersion
export const ELECTRON_ZIP = `electron-v${ELECTRON_VERSION}-win32-x64.zip`
export const ELECTRON_ZIP_SHA = createHash('sha256').update('a stand-in Electron zip').digest('hex')

/**
 * Stand-ins for the build tools in a source's node_modules, as `npm ci` puts the real ones there (the build function
 * runs whatever its copy's packages hold, so these stand at the boundary a real build crosses): electron-vite
 * (`bin/electron-vite.js`: writes `out/main/index.mjs`) and electron-builder (`cli.js`: packs `package.json`, with the
 * version its `-c.extraMetadata.version=` names, and `out/main/index.mjs` into `release/win-unpacked/resources/app.asar`
 * with the @electron/asar electron-builder packs with, and writes the portable exe, named with that version, as a text
 * file). Each appends its argv, cwd, `TOOL_ENV` and (electron-builder) the config it read to `node_modules/tools.jsonl`.
 * electron-builder also copies each of the config's `extraResources` (`{ from, to }`, `from` read from its working
 * folder) that exists into `win-unpacked/resources/<to>`, as the real one does (P11b T11.6: the model manifests an app
 * bundles). electron-builder's `mode.json` beside it changes what it does: `packageJson` fields over the package file's
 * (the exe's name unchanged); `silent` prints no output line; `exeOutside` writes the exe beside apps/desktop; `noExe`
 * names the exe but writes none; `noExtra` copies no extra resource; `yamlText` writes that text over the bundled
 * `model-manifests/runtime-sources.yaml`; `lingerMs` starts a detached child that outlives it (its pid in
 * `linger-pid.txt`); `exitCode` ends it with that code after all that; `hangMs` makes it start a detached child (pid in
 * `hang-child-pid.txt`, its own in `hang-pid.txt`) and wait that long before it does anything else. Also the electron
 * package's checksums.json, the npm workspace link of the app (`node_modules/@hilbertraum/desktop`, a junction to
 * apps/desktop) and npm's hidden lockfile.
 */
function writeFakeTools(repo: string): void {
  const write = (rel: string, text: string): void => {
    const file = join(repo, ...rel.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  const asarModule = builderRequire().resolve('@electron/asar')
  const record = (tool: string, extra: string): string =>
    `fs.appendFileSync(LOG, JSON.stringify({ tool: ${JSON.stringify(tool)}, argv: process.argv.slice(2), cwd: process.cwd(), env: Object.fromEntries(${JSON.stringify(TOOL_ENV)}.map((n) => [n, process.env[n] ?? null]))${extra} }) + '\\n')`
  write('node_modules/electron-vite/package.json', `${JSON.stringify({ name: 'electron-vite', version: '0.0.0-stand-in', bin: { 'electron-vite': 'bin/electron-vite.js' } })}\n`)
  write(
    'node_modules/electron-vite/bin/electron-vite.js',
    [
      "'use strict'",
      "const fs = require('node:fs')",
      "const path = require('node:path')",
      "const LOG = path.join(__dirname, '..', '..', 'tools.jsonl')",
      record('electron-vite', ''),
      "fs.mkdirSync(path.join('out', 'main'), { recursive: true })",
      "fs.writeFileSync(path.join('out', 'main', 'index.mjs'), '// the stand-in electron-vite build\\n')",
      ''
    ].join('\n')
  )
  write(
    'node_modules/electron-builder/package.json',
    `${JSON.stringify({ name: 'electron-builder', version: '0.0.0-stand-in', bin: { 'electron-builder': './cli.js', 'install-app-deps': './install-app-deps.js' } })}\n`
  )
  write(
    'node_modules/electron-builder/cli.js',
    [
      "'use strict'",
      "const fs = require('node:fs')",
      "const path = require('node:path')",
      "const { spawn } = require('node:child_process')",
      `const asar = require(${JSON.stringify(asarModule)})`,
      "const LOG = path.join(__dirname, '..', 'tools.jsonl')",
      "const modeFile = path.join(__dirname, 'mode.json')",
      "const mode = fs.existsSync(modeFile) ? JSON.parse(fs.readFileSync(modeFile, 'utf8')) : {}",
      'const argv = process.argv.slice(2)',
      "const config = JSON.parse(fs.readFileSync(argv[argv.indexOf('--config') + 1], 'utf8'))",
      record('electron-builder', ', config'),
      'if (mode.hangMs) {',
      // Detached: on Windows a child outside the tool's job object, elsewhere one in a process group of its own, so only
      // an end of the whole tree reaches it (fix round 1, mutation F05).
      "  const child = spawn(process.execPath, [path.join(__dirname, 'linger.js'), String(mode.hangMs)], { detached: true, stdio: 'ignore', windowsHide: true })",
      '  child.unref()',
      "  fs.writeFileSync(path.join(__dirname, 'hang-child-pid.txt'), String(child.pid))",
      "  fs.writeFileSync(path.join(__dirname, 'hang-pid.txt'), String(process.pid))",
      '  setTimeout(() => {}, mode.hangMs)',
      '  return',
      '}',
      "const PREFIX = '-c.extraMetadata.version='",
      'const set = argv.filter((a) => a.startsWith(PREFIX))',
      "const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))",
      'if (set.length === 1) pkg.version = set[0].slice(PREFIX.length)',
      'const version = pkg.version',
      'Object.assign(pkg, mode.packageJson || {})',
      'const out = config.directories.output',
      "const stage = path.join(out, 'stage')",
      "fs.mkdirSync(path.join(stage, 'out', 'main'), { recursive: true })",
      "fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(pkg, null, 2) + '\\n')",
      "fs.copyFileSync(path.join('out', 'main', 'index.mjs'), path.join(stage, 'out', 'main', 'index.mjs'))",
      "const resources = path.join(out, 'win-unpacked', 'resources')",
      'fs.mkdirSync(resources, { recursive: true })',
      'if (!mode.noExtra) for (const e of config.extraResources || []) {',
      "  if (e === null || typeof e !== 'object' || !fs.existsSync(e.from)) continue",
      '  fs.cpSync(e.from, path.join(resources, e.to), { recursive: true })',
      '}',
      "if (typeof mode.yamlText === 'string') fs.writeFileSync(path.join(resources, 'model-manifests', 'runtime-sources.yaml'), mode.yamlText)",
      "const exe = mode.exeOutside ? path.join('..', 'outside-portable.exe') : path.join(out, config.portable.artifactName.replace('${version}', version))",
      "asar.createPackage(stage, path.join(resources, 'app.asar')).then(() => {",
      '  fs.rmSync(stage, { recursive: true })',
      "  if (!mode.noExe) fs.writeFileSync(exe, 'a stand-in portable exe\\n')",
      '  if (mode.lingerMs) {',
      "    const child = spawn(process.execPath, [path.join(__dirname, 'linger.js'), String(mode.lingerMs)], { detached: true, stdio: 'ignore', windowsHide: true })",
      "    fs.writeFileSync(path.join(__dirname, 'linger-pid.txt'), String(child.pid))",
      '    child.unref()',
      '  }',
      '  if (!mode.silent) {',
      "    console.log('  \\u2022 packaging       platform=win32 arch=x64 electron=0 appOutDir=' + path.join(out, 'win-unpacked'))",
      "    console.log('  \\u2022 building        target=portable file=' + exe + ' archs=x64')",
      '  }',
      '  if (mode.exitCode) process.exitCode = mode.exitCode',
      '})',
      ''
    ].join('\n')
  )
  write('node_modules/electron-builder/linger.js', "'use strict'\nsetTimeout(() => {}, Number(process.argv[2]))\n")
  write('node_modules/electron/package.json', `${JSON.stringify({ name: 'electron', version: ELECTRON_VERSION })}\n`)
  write('node_modules/electron/checksums.json', `${JSON.stringify({ [ELECTRON_ZIP]: ELECTRON_ZIP_SHA }, null, 2)}\n`)
  write('node_modules/.package-lock.json', '{ "name": "npm\u{2019}s hidden lockfile" }\n')
  mkdirSync(join(repo, 'node_modules', '@hilbertraum'), { recursive: true })
  symlinkSync(join(repo, 'apps', 'desktop'), join(repo, 'node_modules', '@hilbertraum', 'desktop'), 'junction')
}

/** One source with the stand-in build tools, shared by a file's build rows (no build writes its source: rows check). */
let sharedTools: Source | null = null
export const toolsSource = (): Source => (sharedTools ??= makeSource('tools', 'tools'))

/** One run of a stand-in build tool, as it recorded itself. */
interface ToolRun {
  tool: 'electron-vite' | 'electron-builder'
  argv: string[]
  cwd: string
  env: Record<string, string | null>
  config?: unknown
}
/** The stand-in tools' runs in a copy, in their order. */
export const toolRuns = (copyDir: string): ToolRun[] => {
  const log = join(copyDir, 'node_modules', 'tools.jsonl')
  return existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as ToolRun)
    : []
}
/** The proxy every build tool is given: nothing listens there, so any download fails at once (CF-49's guard). */
export const DEAD_PROXY = 'http://127.0.0.1:9'
/** A file inside an `app.asar`, read with the @electron/asar electron-builder packs with. */
export const asarFile = (asar: string, rel: string): Buffer =>
  (builderRequire()('@electron/asar') as { extractFile(archive: string, file: string): Buffer }).extractFile(asar, join(...rel.split('/')))
/** Whether a process id still runs. */
export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
