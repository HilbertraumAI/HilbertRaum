import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  rmdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { checkBundleBuildDate, checkBundleKeys } from '../../src/main/services/updates/bundle-check'
import { asarFilesUnder, builderRequire } from '../helpers/asar-layout'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs, testBudgetMs, within } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'

// T7.7a (app-update plan G-4 (d), W-35; docs/app-updates.md §10.4; CF-60, CF-70, CF-82; the phase sheet
// impl/p7/blast-7b rows A1-A24 and its rulings Q1-Q12), the builds: `buildWalkApps` builds walk apps of a build copy
// (one electron-vite build, one electron-builder run per app, a stub that ends at once), each `<v>-e2e` and named
// @hilbertraum/desktop-walk in its app.asar, its output only in the copy's own release folder, and returns once no
// process of the copy runs (`processesInside`). The rows run against throw-away repositories whose node_modules hold
// stand-in build tools (`writeFakeTools`); the real build and the real app's profile run on the box only
// (HILBERTRAUM_WALK_BUILD=1, below). Making the copies is walk-build-copy.test.ts's.

interface ScratchLink {
  readonly path: string
  readonly target: string
}
interface ScratchCopy {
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
/** T7.7a: a build copy is a scratch copy with real package folders and the walk's package name. */
interface BuildCopy extends ScratchCopy {
  readonly packageJson: string
}
interface BuiltApp {
  readonly kind: 'app' | 'stub'
  readonly version: string
  /** The build's own folder, `<copy>/apps/desktop/release/walk/<kind>-<version>`. */
  readonly dir: string
  readonly exe: string
  readonly asar: string
}
interface WalkBuild {
  makeScratchCopy(o: MakeOptions): Promise<ScratchCopy>
  makeBuildCopy(o: MakeOptions): Promise<BuildCopy>
  buildWalkApps(o: { repo: string; dir: string; apps: unknown }): Promise<{ builds: BuiltApp[] }>
  processesInside(dir: string): Array<{ pid: number; command: string }>
  removeScratchCopy(o: { repo: string; dir: string }): void
  versionOverride(version: unknown): { version: string; arg: string }
}

const SCRIPT = join(REPO_ROOT, 'scripts', 'release', 'walk-build.mjs')
/** The script is plain ESM without a declaration file: loaded by URL, typed above. */
const walkBuild = async (): Promise<WalkBuild> => (await import(pathToFileURL(SCRIPT).href)) as WalkBuild
/** The script run as the program by plain Node. */
const runScript = (...args: string[]): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })

const KEYS_PATH = ['apps', 'desktop', 'src', 'main', 'services', 'updates', 'keys.json']
const KEYS_REL = KEYS_PATH.join('/')
/** This checkout's committed keys.json (the production set): the sources the test makes commit its bytes. */
const COMMITTED_KEYS = readFileSync(join(REPO_ROOT, ...KEYS_PATH))

/** T7.7a: the app's package file and build config, '/'-separated, and this checkout's bytes of each. */
const PACKAGE_REL = 'apps/desktop/package.json'
const BUILDER_REL = 'apps/desktop/electron-builder.yml'
const DESKTOP_PACKAGE = readFileSync(join(REPO_ROOT, ...PACKAGE_REL.split('/')), 'utf8')
const BUILDER_YML = readFileSync(join(REPO_ROOT, ...BUILDER_REL.split('/')), 'utf8')
/** The walk builds' package name (record §10.4): their profile is `<app data>/@hilbertraum/desktop-walk`. */
const WALK_NAME = '@hilbertraum/desktop-walk'

/** A fresh Ed25519 public key in the record's form (base64 of the 44 SPKI bytes); the private half is never exported. */
const publicKey = (): string => generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

/** The developer's global and system git config (hooks, templates, signing) and a hook's GIT_DIR stay out. */
let emptyConfig = ''
function gitIn(cwd: string, args: string[], options: { env?: NodeJS.ProcessEnv; input?: string } = {}): string {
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
function scratch(label: string): string {
  const root = realpathSync.native(tempRoot(`walk-${label}`))
  scratchRoots.push(root)
  return root
}

interface Source {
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
 * the root (`root`) or none; `tools` is `both` with the stand-in build tools of `writeFakeTools` (T7.7a). Each
 * node_modules folder holds a sentinel file.
 */
function makeSource(label: string, packages: 'both' | 'root' | 'none' | 'tools' = 'both'): Source {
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
  // The repository's own line-end rule (T7.7a): the script's git calls read the developer's config (core.autocrlf), the
  // test's do not; with the rule both check out and compare the same bytes, as in this repository.
  write('.gitattributes', '* text=auto eol=lf\n')
  write('README.md', 'one\n')
  // T7.7a: the app's package file and build config (this checkout's bytes), and the build-date step's file, whose
  // presence in HEAD's tree the step needs before it gives a date (a stand-in, as tests/unit/build-date.test.ts writes).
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
  'VITEST_POOL_ID'
]
/** The Electron the build config names, and the zip whose sha256 the stand-in electron package's checksums.json holds. */
const ELECTRON_VERSION = (parseYaml(BUILDER_YML) as { electronVersion: string }).electronVersion
const ELECTRON_ZIP = `electron-v${ELECTRON_VERSION}-win32-x64.zip`
const ELECTRON_ZIP_SHA = createHash('sha256').update('a stand-in Electron zip').digest('hex')

/**
 * T7.7a: stand-ins for the build tools in a source's node_modules, as `npm ci` puts the real ones there (the build
 * function runs whatever its copy's packages hold, so these stand at the boundary a real build crosses): electron-vite
 * (`bin/electron-vite.js`: writes `out/main/index.mjs`) and electron-builder (`cli.js`: packs `package.json`, with the
 * version its `-c.extraMetadata.version=` names, and `out/main/index.mjs` into `release/win-unpacked/resources/app.asar`
 * with the @electron/asar electron-builder packs with, and writes the portable exe, named with that version, as a text
 * file). Each appends its argv, cwd, `TOOL_ENV` and (electron-builder) the config it read to `node_modules/tools.jsonl`.
 * electron-builder's `mode.json` beside it changes what it packs (`packageJson` fields over the package file's, the
 * exe's name unchanged), whether it prints its output lines (`silent`), where it writes the exe
 * (`exeOutside`), and starts a detached child that outlives it by `lingerMs` (its pid in `linger-pid.txt`). Also the
 * electron package's checksums.json, the npm workspace link of the app (`node_modules/@hilbertraum/desktop`, a junction
 * to apps/desktop) and npm's hidden lockfile.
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
      "const exe = mode.exeOutside ? path.join('..', 'outside-portable.exe') : path.join(out, config.portable.artifactName.replace('${version}', version))",
      "asar.createPackage(stage, path.join(resources, 'app.asar')).then(() => {",
      '  fs.rmSync(stage, { recursive: true })',
      "  fs.writeFileSync(exe, 'a stand-in portable exe\\n')",
      '  if (mode.lingerMs) {',
      "    const child = spawn(process.execPath, [path.join(__dirname, 'linger.js'), String(mode.lingerMs)], { detached: true, stdio: 'ignore', windowsHide: true })",
      "    fs.writeFileSync(path.join(__dirname, 'linger-pid.txt'), String(child.pid))",
      '    child.unref()',
      '  }',
      '  if (!mode.silent) {',
      "    console.log('  \\u2022 packaging       platform=win32 arch=x64 electron=0 appOutDir=' + path.join(out, 'win-unpacked'))",
      "    console.log('  \\u2022 building        target=portable file=' + exe + ' archs=x64')",
      '  }',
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

/** One source with the stand-in build tools, shared by the build rows (no build writes its source: the rows check). */
let sharedTools: Source | null = null
const toolsSource = (): Source => (sharedTools ??= makeSource('tools', 'tools'))

/** Every entry under `dir` (links never followed) as `path kind size mtime`, sorted: a folder's state before and after. */
function manifest(dir: string): string[] {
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

/** A link removed by its own name (never a recursive removal): a junction on Windows, a symlink elsewhere. */
const unlinkByName = (link: string): void => (process.platform === 'win32' ? rmdirSync(link) : unlinkSync(link))

/** Every link under `dir`, sorted; links are never followed. */
function linksIn(dir: string): string[] {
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

/** `vars` set in this process's environment while `run` runs (the script's git calls read it), restored after. */
async function withEnv<T>(vars: Readonly<Record<string, string>>, run: () => T | Promise<T>): Promise<T> {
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

beforeAll(() => {
  emptyConfig = join(scratch('config'), 'empty.gitconfig')
  writeFileSync(emptyConfig, '')
})

// A row that fails half way (or runs under a mutation) may leave a link in its scratch folder: it goes by its own
// name here, before the harness removes the folders (this file's after-hook runs before the harness's).
afterAll(() => {
  for (const root of scratchRoots) if (existsSync(root)) for (const link of linksIn(root)) unlinkByName(link)
})

/** One run of a stand-in build tool, as it recorded itself. */
interface ToolRun {
  tool: 'electron-vite' | 'electron-builder'
  argv: string[]
  cwd: string
  env: Record<string, string | null>
  config?: unknown
}
const toolRuns = (copyDir: string): ToolRun[] => {
  const log = join(copyDir, 'node_modules', 'tools.jsonl')
  return existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as ToolRun)
    : []
}
/** The proxy every build tool is given: nothing listens there, so any download fails at once (CF-49's guard). */
const DEAD_PROXY = 'http://127.0.0.1:9'
const asarFile = (asar: string, rel: string): Buffer =>
  (builderRequire()('@electron/asar') as { extractFile(archive: string, file: string): Buffer }).extractFile(asar, join(...rel.split('/')))

describe('buildWalkApps: the walk apps of one build copy (T7.7a, Q1, Q6, Q8, Q12; CF-60 duties 2, 3, 5), through stand-in build tools', () => {
  // One build copy for the refusals of the arguments alone (they change nothing in it), made on first use.
  let argumentCopy: BuildCopy | null = null
  afterAll(() => argumentCopy?.remove())

  it('one electron-vite build and one electron-builder run per app, offline: each <v>-e2e and named @hilbertraum/desktop-walk in its app.asar, its output only in the copy\u{2019}s release folder, the stub built last; the source untouched', async () => {
    const src = toolsSource()
    const modules = manifest(join(src.repo, 'node_modules'))
    const status = src.git('status', '--porcelain', '--ignored')
    const refs = src.git('for-each-ref')
    const before = src.git('worktree', 'list', '--porcelain')
    const { makeBuildCopy, buildWalkApps, processesInside } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-root'), publicKeys: [publicKey()] })
    try {
      const release = join(copy.desktopDir, 'release')
      // The stub is listed between the two apps: it is built last all the same, after the one electron-vite build.
      const apps = [{ version: '0.1.66' }, { version: '0.1.67', stub: true }, { version: '0.1.67' }]
      const { builds } = await withEnv({ ELECTRON_RUN_AS_NODE: '1', NO_PROXY: '*', NODE_ENV: 'test', NODE_OPTIONS: '--no-warnings' }, () =>
        buildWalkApps({ repo: src.repo, dir: copy.dir, apps })
      )
      expect(builds.map((b) => [b.kind, b.version])).toEqual([
        ['app', '0.1.66-e2e'],
        ['app', '0.1.67-e2e'],
        ['stub', '0.1.67-e2e']
      ])
      const runs = toolRuns(copy.dir)
      expect(runs.map((r) => r.tool)).toEqual(['electron-vite', 'electron-builder', 'electron-builder', 'electron-builder'])
      expect(runs[0]!.argv).toEqual(['build'])
      const config = join(copy.dir, '.walk-build', 'builder.json')
      // No output override and no name override: the version alone, always with -e2e.
      expect(runs.slice(1).map((r) => r.argv)).toEqual(
        ['0.1.66', '0.1.67', '0.1.67'].map((v) => ['--win', 'portable', '--publish', 'never', '--config', config, `-c.extraMetadata.version=${v}-e2e`])
      )
      for (const r of runs) {
        expect(realpathSync.native(r.cwd), r.tool).toBe(realpathSync.native(copy.desktopDir))
        expect(r.env, r.tool).toEqual({
          HTTP_PROXY: DEAD_PROXY,
          HTTPS_PROXY: DEAD_PROXY,
          GLOBAL_AGENT_HTTP_PROXY: DEAD_PROXY,
          GLOBAL_AGENT_HTTPS_PROXY: DEAD_PROXY,
          ELECTRON_GET_USE_PROXY: '1',
          NO_PROXY: null,
          NO_UPDATE_NOTIFIER: '1',
          CSC_IDENTITY_AUTO_DISCOVERY: 'false',
          ELECTRON_RUN_AS_NODE: null,
          NODE_ENV: null,
          NODE_OPTIONS: null,
          VITEST: null,
          VITEST_POOL_ID: null
        })
      }
      // The config: the copy's electron-builder.yml as it stands, and the cached Electron zip's sha256 from the copy's
      // electron package, so that @electron/get fetches no checksum file (CF-49's offline recipe).
      for (const r of runs.slice(1)) {
        expect(r.config).toEqual({ ...(parseYaml(BUILDER_YML) as Record<string, unknown>), electronDownload: { checksums: { [ELECTRON_ZIP]: ELECTRON_ZIP_SHA } } })
      }
      for (const build of builds) {
        const label = `${build.kind}-${build.version}`
        expect([build.dir, build.exe, build.asar]).toEqual([
          join(release, 'walk', label),
          join(release, 'walk', label, `HilbertRaum-${build.version}-portable.exe`),
          join(release, 'walk', label, 'win-unpacked', 'resources', 'app.asar')
        ])
        expect(JSON.parse(asarFile(build.asar, 'package.json').toString('utf8')), label).toEqual({ ...JSON.parse(DESKTOP_PACKAGE), name: WALK_NAME, version: build.version })
        const main = asarFile(build.asar, 'out/main/index.mjs').toString('utf8')
        if (build.kind === 'app') expect(main, label).toBe('// the stand-in electron-vite build\n')
        else expect(main, label).toMatch(/\bapp\.exit\(0\)/)
        // Names that restore on Windows and on exFAT (archive-toolchain's --walk-build, A5).
        for (const name of relative(release, build.exe).split(sep)) expect(name).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9]$/)
      }
      expect(readdirSync(release)).toEqual(['walk'])
      expect(readdirSync(join(release, 'walk')).sort()).toEqual(['app-0.1.66-e2e', 'app-0.1.67-e2e', 'stub-0.1.67-e2e'])
      // No gate tool is built in a keyed copy (A10), and no process of the copy is left running (duty 5).
      expect(existsSync(join(copy.desktopDir, 'out', 'tools'))).toBe(false)
      expect(processesInside(copy.dir)).toEqual([])
      // The source as it was (A18, A22).
      expect(manifest(join(src.repo, 'node_modules'))).toEqual(modules)
      expect(src.git('status', '--porcelain', '--ignored')).toBe(status)
      expect(src.git('for-each-ref')).toBe(refs)
    } finally {
      copy.remove()
    }
    expect(src.git('worktree', 'list', '--porcelain')).toBe(before)
    expect(manifest(join(src.repo, 'node_modules'))).toEqual(modules)
  }, testBudgetMs(60_000))

  // Each refusal comes before anything is written or run: no release folder, no .walk-build folder, no tool run.
  type BuildCase = { kind: 'build' | 'links' | 'plain'; apps?: unknown; change?: (copy: ScratchCopy) => void }
  const refusals: Array<[string, BuildCase, string]> = [
    ['a copy whose packages are links to the source (made by make)', { kind: 'links' }, 'walk-build: the copy builds through a link out of it (a copy made by make, not make-build); nothing built'],
    [
      'a build copy whose package file names the release\u{2019}s package again',
      { kind: 'build', change: (copy) => writeFileSync(join(copy.dir, ...PACKAGE_REL.split('/')), DESKTOP_PACKAGE) },
      "walk-build: the copy's apps/desktop/package.json does not name the walk's package; nothing built"
    ],
    ['a version with a pre-release part', { kind: 'build', apps: [{ version: '0.1.66-e2e' }] }, 'walk-build: the version is not MAJOR.MINOR.PATCH'],
    ['no app', { kind: 'build', apps: [] }, 'walk-build: apps must list 1 to 8 walk apps, each { version, stub } once'],
    ['the same app twice', { kind: 'build', apps: [{ version: '0.1.66' }, { version: '0.1.66', stub: false }] }, 'walk-build: apps must list 1 to 8 walk apps, each { version, stub } once'],
    ['apps that are no list', { kind: 'build', apps: { version: '0.1.66' } }, 'walk-build: apps must list 1 to 8 walk apps, each { version, stub } once'],
    ['an app whose stub flag is no boolean', { kind: 'build', apps: [{ version: '0.1.66', stub: 'yes' }] }, 'walk-build: apps must list 1 to 8 walk apps, each { version, stub } once'],
    ['a folder that is no walk copy', { kind: 'plain' }, 'walk-build: the folder is not a detached worktree of the repository inside the temp folder'],
    [
      'a copy with a tracked change git shows',
      { kind: 'build', change: (copy) => writeFileSync(join(copy.dir, 'README.md'), 'changed\n') },
      'walk-build: the copy has a tracked change git shows, so its build would have no release date; nothing built'
    ],
    [
      'a copy that already holds a release folder',
      { kind: 'build', change: (copy) => mkdirSync(join(copy.desktopDir, 'release')) },
      'walk-build: the copy already holds apps/desktop/release; nothing built'
    ],
    [
      'a build config that writes elsewhere than release',
      {
        kind: 'build',
        change: (copy) => {
          writeFileSync(join(copy.dir, ...BUILDER_REL.split('/')), BUILDER_YML.replace(/^ {2}output: release$/m, '  output: ../dist'))
          gitIn(copy.dir, ['update-index', '--skip-worktree', '--', BUILDER_REL])
        }
      },
      "walk-build: the copy's electron-builder.yml does not build the portable app into release; nothing built"
    ],
    [
      'an electron package without the Electron zip\u{2019}s checksum',
      { kind: 'build', change: (copy) => writeFileSync(join(copy.dir, 'node_modules', 'electron', 'checksums.json'), '{}\n') },
      "walk-build: the copy's electron package has no checksum for the Electron zip the build config names; nothing built"
    ]
  ]

  it.each(refusals)('refuses %s before it writes or runs anything', async (_label, given, message) => {
    const src = toolsSource()
    const modules = manifest(join(src.repo, 'node_modules'))
    const { makeBuildCopy, makeScratchCopy, buildWalkApps } = await walkBuild()
    const root = scratch('refuse-build-root')
    const make = (): Promise<ScratchCopy> => (given.kind === 'links' ? makeScratchCopy : makeBuildCopy)({ repo: src.repo, rev: 'HEAD', root, publicKeys: [publicKey()] })
    const shared = given.kind === 'build' && given.change === undefined
    const copy = given.kind === 'plain' ? null : shared ? (argumentCopy ??= (await make()) as BuildCopy) : await make()
    const dir = copy?.dir ?? root
    try {
      if (copy !== null) given.change?.(copy)
      const release = join(dir, 'apps', 'desktop', 'release')
      const hadRelease = existsSync(release)
      await expect(buildWalkApps({ repo: src.repo, dir, apps: given.apps ?? [{ version: '0.1.66' }] })).rejects.toThrow(message)
      expect([existsSync(release) && readdirSync(release).length === 0, existsSync(release)]).toEqual([hadRelease, hadRelease])
      expect(existsSync(join(dir, '.walk-build'))).toBe(false)
      expect(copy === null ? [] : toolRuns(copy.dir)).toEqual([])
      expect(manifest(join(src.repo, 'node_modules'))).toEqual(modules)
    } finally {
      if (!shared) copy?.remove()
    }
  }, testBudgetMs(60_000))

  // What the build function checks after each electron-builder run (Q1, A15, A16): a build whose app.asar would open
  // another profile than the walk's, or that carries a release's version, or an output named outside release/, is
  // deleted, and nothing after it is built.
  it.each([
    ["the release's package name", { packageJson: { name: '@hilbertraum/desktop' } }, "walk-build: the built app.asar does not carry the walk's name and its -e2e version; the build output was deleted"],
    ['a version without -e2e', { packageJson: { version: '0.1.66' } }, "walk-build: the built app.asar does not carry the walk's name and its -e2e version; the build output was deleted"],
    ['a productName (Electron would name the profile after it)', { packageJson: { productName: 'HilbertRaum' } }, "walk-build: the built app.asar does not carry the walk's name and its -e2e version; the build output was deleted"],
    ['an exe outside the release folder', { exeOutside: true }, "walk-build: electron-builder named an output outside the copy's release folder; the build output was deleted"],
    ['no output named in its log', { silent: true }, 'walk-build: electron-builder did not name its portable app and win-unpacked in the release folder; the build output was deleted']
  ] as const)('an electron-builder run whose output has %s: refused, the release folder deleted, nothing built after it', async (_label, mode, message) => {
    const src = toolsSource()
    const { makeBuildCopy, buildWalkApps } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-checked-root'), publicKeys: [publicKey()] })
    try {
      writeFileSync(join(copy.dir, 'node_modules', 'electron-builder', 'mode.json'), JSON.stringify(mode))
      await expect(buildWalkApps({ repo: src.repo, dir: copy.dir, apps: [{ version: '0.1.66' }, { version: '0.1.67' }] })).rejects.toThrow(message)
      expect(existsSync(join(copy.desktopDir, 'release'))).toBe(false)
      expect(toolRuns(copy.dir).map((r) => r.tool)).toEqual(['electron-vite', 'electron-builder'])
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))

  it('returns only once a process that a build tool left behind in the copy has ended (duty 5)', async () => {
    const src = toolsSource()
    const { makeBuildCopy, buildWalkApps, processesInside } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-linger-root'), publicKeys: [publicKey()] })
    try {
      writeFileSync(join(copy.dir, 'node_modules', 'electron-builder', 'mode.json'), JSON.stringify({ lingerMs: 4000 }))
      await buildWalkApps({ repo: src.repo, dir: copy.dir, apps: [{ version: '0.1.66' }] })
      const pid = Number(readFileSync(join(copy.dir, 'node_modules', 'electron-builder', 'linger-pid.txt'), 'utf8'))
      expect(pid).toBeGreaterThan(0)
      expect(() => process.kill(pid, 0)).toThrow()
      expect(processesInside(copy.dir)).toEqual([])
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))
})

describe('processesInside: the processes whose program or command line names a path inside a folder (T7.7a, duty 5)', () => {
  it('lists a process started from a script inside the folder, never one from beside it, and none once it ended', async () => {
    const dir = join(scratch('procs'), 'copy')
    const beside = join(dirname(dir), 'copy-beside')
    mkdirSync(dir)
    mkdirSync(beside)
    const hold = "process.stdout.write('ready'); setInterval(() => {}, 1000)\n"
    writeFileSync(join(dir, 'held.js'), hold)
    writeFileSync(join(beside, 'held.js'), hold)
    const start = async (script: string): Promise<{ pid: number; end: () => Promise<void> }> => {
      const child = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
      await within(new Promise<void>((resolve, reject) => (child.stdout!.once('data', () => resolve()), child.once('error', reject))), 'the held script started')
      return { pid: child.pid!, end: async () => (child.kill(), await within(exited, 'the held script ended')) }
    }
    const inside = await start(join(dir, 'held.js'))
    const outside = await start(join(beside, 'held.js'))
    const { processesInside } = await walkBuild()
    try {
      const listed = processesInside(dir)
      expect(listed.map((p) => p.pid)).toEqual([inside.pid])
      expect(listed[0]!.command).toContain('held.js')
    } finally {
      await inside.end()
      await outside.end()
    }
    expect(processesInside(dir)).toEqual([])
  }, testBudgetMs(30_000))
})

describe('the command line: make-build, build and remove (T7.7a)', () => {
  const run = runScript

  it('make-build prints the build copy as one JSON line, build prints the walk apps it built, and remove removes the copy (T7.7a)', () => {
    const src = makeSource('cli-build', 'tools')
    const before = src.git('worktree', 'list', '--porcelain')
    const made = run('make-build', '--repo', src.repo, '--rev', 'HEAD', '--root', scratch('cli-build-root'), '--key', publicKey())
    expect(made.status, String(made.stderr)).toBe(0)
    const copy = JSON.parse(String(made.stdout).trim()) as Omit<BuildCopy, 'remove'>
    expect([copy.links, copy.packageJson]).toEqual([[], join(copy.dir, ...PACKAGE_REL.split('/'))])
    const built = run('build', '--repo', src.repo, '--dir', copy.dir, '--app', '0.1.66', '--stub', '0.1.67')
    expect(built.status, String(built.stderr)).toBe(0)
    const { builds } = JSON.parse(String(built.stdout).trim()) as { builds: BuiltApp[] }
    expect(builds.map((b) => [b.kind, b.version, existsSync(b.exe)])).toEqual([
      ['app', '0.1.66-e2e', true],
      ['stub', '0.1.67-e2e', true]
    ])
    expect([run('build', '--dir', copy.dir).status, run('build', '--dir', copy.dir, '--app').status]).toEqual([2, 2])
    const removed = run('remove', '--repo', src.repo, '--dir', copy.dir)
    expect(removed.status, String(removed.stderr)).toBe(0)
    expect(existsSync(copy.dir)).toBe(false)
    expect(src.git('worktree', 'list', '--porcelain')).toBe(before)
  }, testBudgetMs(60_000))
})

// ---------------------------------------------------------------------------------------------------------------------
// The box only (HILBERTRAUM_WALK_BUILD=1 on Windows, the heavy slot; skipped everywhere else): a real build copy of this
// checkout's HEAD, vA 0.1.66, vB 0.1.67 and the stub 0.1.67 built offline from the caches behind the dead proxy (Q8),
// the release guard's packed row run in the keyed copy (CF-60 duty 1, Q2), and the walk app's profile (CF-82, Q7): a
// bare-exe start with the walk profile's switch and a DevTools port, then one start through a scratch root's start file
// (no argument), each opening %APPDATA%\@hilbertraum\desktop-walk and nothing new under %APPDATA%\@hilbertraum\desktop,
// whose folder is read for its times and entry count only (never a file in it). The walk's profile is removed after.

const WALK_BOX = process.env.HILBERTRAUM_WALK_BUILD === '1' && process.platform === 'win32'

interface WinProcess {
  pid: number
  parent: number
  name: string
  path: string | null
  command: string | null
}
/** Every process (Win32_Process): id, parent, image name, executable path and command line. */
function winProcesses(): WinProcess[] {
  const script =
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; ConvertTo-Json -Compress -Depth 2 @(Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; parent = [int]$_.ParentProcessId; name = [string]$_.Name; path = $_.ExecutablePath; command = $_.CommandLine } })'
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`the process list failed (${r.status}): ${r.stderr}`)
  return JSON.parse(r.stdout) as WinProcess[]
}
/** `root` and every process below it. */
function treeOf(root: number, all: readonly WinProcess[]): WinProcess[] {
  const found = all.filter((p) => p.pid === root)
  for (let i = 0; i < found.length; i++) for (const p of all) if (p.parent === found[i]!.pid && !found.includes(p)) found.push(p)
  return found
}
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
async function pollFor(what: string, ms: number, cond: () => boolean): Promise<void> {
  const until = Date.now() + ms
  while (!cond()) {
    if (Date.now() > until) throw new Error(`timed out: ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}
/** A folder's times and its number of entries; the entries themselves are never opened. */
function folderFacts(path: string): { mtimeMs: number; birthtimeMs: number; entries: number } | 'absent' {
  if (!existsSync(path)) return 'absent'
  const st = statSync(path)
  return { mtimeMs: st.mtimeMs, birthtimeMs: st.birthtimeMs, entries: readdirSync(path).length }
}
/** A line for the report: the user's folders named by their variables. */
const redact = (text: string): string =>
  [
    [process.env.APPDATA ?? '\0', '%APPDATA%'],
    [realpathSync.native(tmpdir()), '%TEMP%'],
    [process.env.USERPROFILE ?? '\0', '%USERPROFILE%']
  ].reduce((t, [from, to]) => t.split(from!).join(to!), text)

describe.runIf(WALK_BOX)('the box only: a real walk build of this checkout, the release guard in its copy, and the walk app\u{2019}s profile (T7.7a; HILBERTRAUM_WALK_BUILD=1)', () => {
  const APPDATA = process.env.APPDATA ?? ''
  const walkProfile = join(APPDATA, '@hilbertraum', 'desktop-walk')
  const realProfiles = ['desktop', 'desktop-dev'].map((name) => join(APPDATA, '@hilbertraum', name))
  let root = ''
  let copy: BuildCopy | null = null
  let builds: BuiltApp[] = []
  const started: number[] = []
  /** Set once the profile row found no walk profile: from then on the walk profile is this run's to remove. */
  let profileIsOurs = false
  /** The folders the portable exe unpacked the walk app into (the stub removes its own when the app ends; a forced
   *  end leaves it, phase sheet B9). */
  const unpackDirs = new Set<string>()

  afterAll(async () => {
    // Every process this file started from a walk build, by id; then the copy (no process of it may run), the roots,
    // and the walk profile when this run made it (by its full name, never its parent; never the user's profile).
    for (const pid of started) if (alive(pid)) spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
    for (const pid of started) await pollFor(`process ${pid} ended`, hangBudgetMs(60_000), () => !alive(pid))
    const { processesInside } = await walkBuild()
    if (copy !== null) {
      await pollFor('no process of the copy runs', hangBudgetMs(60_000), () => processesInside(copy!.dir).length === 0)
      copy.remove()
    }
    if (root !== '') rmSync(root, { recursive: true, force: true })
    if (profileIsOurs && APPDATA !== '' && lstatSync(walkProfile, { throwIfNoEntry: false })?.isDirectory()) rmSync(walkProfile, { recursive: true })
    for (const dir of unpackDirs) {
      const own = dirname(dir) === realpathSync.native(tmpdir()) && existsSync(join(dir, 'resources', 'app.asar'))
      if (own && lstatSync(dir).isDirectory()) rmSync(dir, { recursive: true })
    }
  })

  it('builds vA, vB and the stub offline from one keyed copy: each exe and app.asar carries its <v>-e2e and the walk\u{2019}s name, the apps embed the copy\u{2019}s keys and HEAD\u{2019}s date, and the source is as it was', async () => {
    expect(APPDATA).toMatch(/^[A-Za-z]:\\/)
    const sourceModules = [manifest(join(REPO_ROOT, 'node_modules')), manifest(join(REPO_ROOT, 'apps', 'desktop', 'node_modules'))]
    const git = (...args: string[]): string => gitIn(REPO_ROOT, args)
    const sourceState = [git('status', '--porcelain', '--ignored'), git('for-each-ref')]
    root = realpathSync.native(mkdtempSync(join(tmpdir(), 'hr-wb-')))
    const { makeBuildCopy, buildWalkApps, processesInside } = await walkBuild()
    const t0 = Date.now()
    copy = await makeBuildCopy({ repo: REPO_ROOT, rev: 'HEAD', root, publicKeys: [publicKey()] })
    const t1 = Date.now()
    ;({ builds } = await buildWalkApps({ repo: REPO_ROOT, dir: copy.dir, apps: [{ version: '0.1.66' }, { version: '0.1.67' }, { version: '0.1.67', stub: true }] }))
    const t2 = Date.now()
    expect(builds.map((b) => [b.kind, b.version])).toEqual([
      ['app', '0.1.66-e2e'],
      ['app', '0.1.67-e2e'],
      ['stub', '0.1.67-e2e']
    ])
    for (const build of builds) {
      const label = `${build.kind}-${build.version}`
      expect(basename(build.exe), label).toBe(`HilbertRaum-${build.version}-portable.exe`)
      const info = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `(Get-Item -LiteralPath '${build.exe.replace(/'/g, "''")}').VersionInfo | Select-Object ProductVersion, FileVersion, ProductName | ConvertTo-Json -Compress`],
        { encoding: 'utf8', windowsHide: true }
      )
      const version = JSON.parse(info.stdout) as { ProductVersion: string; FileVersion: string; ProductName: string }
      expect(version.ProductVersion, label).toBe(build.version)
      const pkg = JSON.parse(asarFile(build.asar, 'package.json').toString('utf8')) as Record<string, unknown>
      expect([pkg.name, pkg.version, 'productName' in pkg], label).toEqual([WALK_NAME, build.version, false])
      if (build.kind === 'app') {
        const files = asarFilesUnder(build.asar, 'out/main')
        expect(checkBundleKeys(files, readFileSync(copy.keysJson)), label).toMatchObject({ ok: true, keyCount: 1 })
        expect(checkBundleBuildDate(files, gitIn(copy.dir, ['log', '-1', '--format=%cI']).trim()), label).toMatchObject({ ok: true })
      } else expect(asarFile(build.asar, 'out/main/index.mjs').toString('utf8'), label).toMatch(/\bapp\.exit\(0\)/)
      console.log(`walk-build box: ${label}: ${redact(build.exe)}; ProductVersion ${version.ProductVersion}, FileVersion ${version.FileVersion}, ProductName ${version.ProductName}; asar name ${String(pkg.name)} version ${String(pkg.version)}`)
    }
    expect(existsSync(join(copy.desktopDir, 'out', 'tools'))).toBe(false)
    expect(processesInside(copy.dir)).toEqual([])
    // The longest path the copy holds (MAX_PATH, A20), and what the build logs say about caches and downloads.
    const longest = manifest(copy.dir).reduce((a, line) => Math.max(a, join(copy!.dir, line.split('\t')[0]!).length), 0)
    const logs = readdirSync(join(copy.dir, '.walk-build')).filter((n) => n.endsWith('.txt'))
    const fetchLines = logs.flatMap((n) => readFileSync(join(copy!.dir, '.walk-build', n), 'utf8').split(/\r?\n/).filter((l) => /download|cache|fetch|proxy/i.test(l)).map((l) => `${n}: ${l.trim()}`))
    console.log(`walk-build box: make-build ${t1 - t0} ms, build ${t2 - t1} ms; longest path ${longest} characters; log lines on caches and downloads:\n${fetchLines.join('\n')}`)
    // The source checkout as it was (A12, A18, A22).
    expect([manifest(join(REPO_ROOT, 'node_modules')), manifest(join(REPO_ROOT, 'apps', 'desktop', 'node_modules'))]).toEqual(sourceModules)
    expect([git('status', '--porcelain', '--ignored'), git('for-each-ref')]).toEqual(sourceState)
  }, testBudgetMs(60 * 60_000))

  // CF-60 duty 1 (Q2): inside a keyed, dated copy the guard's key and date checks both pass; only the check that
  // keys.json is HEAD's committed blob tells the copy from a release tree. The row runs HEAD's packed row and this
  // checkout's (the copy is HEAD: the working file goes in beside it) over vA's app.asar, with the copy's own vitest.
  it('the release guard\u{2019}s packed row, run in the keyed copy over vA\u{2019}s app.asar: HEAD\u{2019}s passes it, this checkout\u{2019}s refuses it for keys.json alone', () => {
    expect(copy).not.toBeNull()
    const unit = join(copy!.desktopDir, 'tests', 'unit')
    const headText = gitIn(REPO_ROOT, ['show', 'HEAD:apps/desktop/tests/unit/updates-bundle-check.test.ts'])
    writeFileSync(join(unit, 'walk-guard-head.test.ts'), headText)
    copyFileSync(join(REPO_ROOT, 'apps', 'desktop', 'tests', 'unit', 'updates-bundle-check.test.ts'), join(unit, 'walk-guard-now.test.ts'))
    const env: NodeJS.ProcessEnv = { ...process.env, HILBERTRAUM_PACKED_ASAR: builds[0]!.asar, npm_config_update_notifier: 'false' }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.CI
    const vitest = (file: string): ReturnType<typeof spawnSync> =>
      spawnSync(process.execPath, [join(copy!.dir, 'node_modules', 'vitest', 'vitest.mjs'), 'run', `tests/unit/${file}`, '-t', 'the packed app.asar', '--maxWorkers=1', '--no-file-parallelism'], {
        cwd: copy!.desktopDir,
        env,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10 * 60_000
      })
    const head = vitest('walk-guard-head.test.ts')
    const now = vitest('walk-guard-now.test.ts')
    // vitest prints a failure on stderr; the curly apostrophe may not survive the console's code page.
    const said = (r: ReturnType<typeof spawnSync>): string => `${String(r.stdout)}${String(r.stderr)}`
    const lines = (r: ReturnType<typeof spawnSync>): string =>
      redact(said(r))
        .split(/\r?\n/)
        .filter((l) => /keys\.json in the tree|expected|Tests {2}|passed|failed/.test(l))
        .join('\n')
    console.log(`walk-build box: the packed row in the copy: HEAD's exit ${head.status}\n${lines(head)}\nthis checkout's exit ${now.status}\n${lines(now)}`)
    expect(head.status, said(head)).toBe(0)
    expect(now.status, said(now)).toBe(1)
    expect(said(now)).toMatch(/keys\.json in the tree the build was made from is HEAD.s committed blob: expected false to be true/)
  }, testBudgetMs(30 * 60_000))

  it('the walk app\u{2019}s profile (CF-82, Q7): a bare start with the walk profile\u{2019}s switch, then one start through a start file with no argument, each opening desktop-walk and nothing new under desktop; the stub ends at once', async () => {
    expect(builds).toHaveLength(3)
    expect(existsSync(walkProfile), `${walkProfile} is absent before the walk`).toBe(false)
    profileIsOurs = true
    const before = realProfiles.map(folderFacts)
    console.log(`walk-build box: real profile folders before: ${JSON.stringify(before)}`)
    const vA = builds[0]!
    const stub = builds[2]!
    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const lockfile = join(walkProfile, 'lockfile')
    // A profile path as compared: Electron joins the package name, which holds a `/`, to the app-data folder, so a
    // child's switch reads `...\@hilbertraum/desktop-walk` for the same folder; letter case folded (Windows).
    const asFolder = (path: string): string => path.split('/').join('\\').toLowerCase()
    const profileSwitches = (command: string | null): string[] =>
      [...(command ?? '').matchAll(/--user-data-dir=("[^"]*"|\S+)/g)].map((m) => asFolder(m[1]!.replace(/^"|"$/g, '')))
    const checkTree = (stubPid: number, label: string, mainHasSwitch: boolean): void => {
      const tree = treeOf(stubPid, winProcesses())
      const app = tree.filter((p) => p.name.toLowerCase() === 'hilbertraum.exe')
      expect(app.length, `${label}: HilbertRaum.exe processes`).toBeGreaterThan(1)
      for (const p of tree) console.log(`walk-build box: ${label}: pid ${p.pid} parent ${p.parent} ${p.name}: ${redact(p.command ?? '')}`)
      const main = app.filter((p) => !/\s--type=/.test(p.command ?? ''))
      expect(main, `${label}: one main process`).toHaveLength(1)
      expect(profileSwitches(main[0]!.command), `${label}: the main process`).toEqual(mainHasSwitch ? [asFolder(walkProfile)] : [])
      const children = app.filter((p) => /\s--type=/.test(p.command ?? ''))
      const named = children.flatMap((p) => profileSwitches(p.command))
      expect(named.length, `${label}: children naming a profile`).toBeGreaterThan(0)
      expect([...new Set(named)], `${label}: the profile the children name`).toEqual([asFolder(walkProfile)])
    }
    const quitTree = async (stubPid: number, label: string, how: () => void): Promise<void> => {
      const pids = treeOf(stubPid, winProcesses()).map((p) => p.pid)
      how()
      await pollFor(`${label}: every process of the app ended`, 120_000, () => pids.every((pid) => !alive(pid)))
      await pollFor(`${label}: the lockfile went with the app`, 30_000, () => !existsSync(lockfile))
    }
    const noteUnpack = (stubPid: number): void => {
      for (const p of treeOf(stubPid, winProcesses())) if (p.name.toLowerCase() === 'hilbertraum.exe' && p.path) unpackDirs.add(dirname(p.path))
    }

    // 1. A bare start: the walk profile's switch and a DevTools port; quit through the page.
    const drive = join(root, 'drive')
    mkdirSync(join(drive, 'config'), { recursive: true })
    writeFileSync(join(drive, 'config', 'drive.json'), '{}')
    const port = 9400 + Math.floor(Math.random() * 400)
    const bare = spawn(vA.exe, [`--user-data-dir=${walkProfile}`, `--remote-debugging-port=${port}`], { env: { ...env, HILBERTRAUM_DRIVE_ROOT: `${drive}\\` }, stdio: 'ignore', windowsHide: false })
    started.push(bare.pid!)
    await pollFor('the bare start holds the walk profile\u{2019}s lockfile', 300_000, () => existsSync(lockfile))
    await pollFor('the bare start\u{2019}s renderer runs', 60_000, () => treeOf(bare.pid!, winProcesses()).filter((p) => /\s--type=renderer/.test(p.command ?? '')).length > 0)
    checkTree(bare.pid!, 'bare start', true)
    noteUnpack(bare.pid!)
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{ type: string; webSocketDebuggerUrl: string }>
    const page = targets.find((t) => t.type === 'page')!
    await quitTree(bare.pid!, 'bare start', () => {
      const ws = new WebSocket(page.webSocketDebuggerUrl)
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'window.close()' } }))
    })

    // 2. A start through a scratch root's start file: no argument reaches the app.
    const kit = join(root, 'kit')
    mkdirSync(join(kit, 'config'), { recursive: true })
    writeFileSync(join(kit, 'config', 'drive.json'), '{}')
    copyFileSync(join(REPO_ROOT, 'launchers', 'Start HilbertRaum.cmd'), join(kit, 'Start HilbertRaum.cmd'))
    const kitExe = join(kit, basename(vA.exe))
    copyFileSync(vA.exe, kitExe)
    // As launcher-execution.test.ts runs it: cmd's own quoting, so the arguments go verbatim.
    const launched = spawnSync('cmd.exe', ['/d', '/c', `""${join(kit, 'Start HilbertRaum.cmd')}""`], {
      cwd: kit,
      env: { ...env, NoDefaultCurrentDirectoryInExePath: '1' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsVerbatimArguments: true,
      windowsHide: true,
      timeout: 60_000
    })
    expect(launched.status, `${launched.stdout}${launched.stderr}`).toBe(0)
    let stubPid = 0
    await pollFor('the start file started the kit\u{2019}s exe', 60_000, () => {
      stubPid = winProcesses().find((p) => (p.path ?? '').toLowerCase() === kitExe.toLowerCase())?.pid ?? 0
      return stubPid !== 0
    })
    started.push(stubPid)
    await pollFor('the start file\u{2019}s app holds the walk profile\u{2019}s lockfile', 300_000, () => existsSync(lockfile))
    await pollFor('the start file\u{2019}s renderer runs', 60_000, () => treeOf(stubPid, winProcesses()).filter((p) => /\s--type=renderer/.test(p.command ?? '')).length > 0)
    checkTree(stubPid, 'start file', false)
    noteUnpack(stubPid)
    const main = treeOf(stubPid, winProcesses()).find((p) => p.name.toLowerCase() === 'hilbertraum.exe' && !/\s--type=/.test(p.command ?? ''))!
    await quitTree(stubPid, 'start file', () => spawnSync('taskkill.exe', ['/PID', String(main.pid)], { windowsHide: true }))

    // 3. The stub, started bare: it ends by itself.
    const stubRun = spawnSync(stub.exe, [], { env, windowsHide: true, timeout: 300_000 })
    console.log(`walk-build box: the stub ended with ${stubRun.status} (${stubRun.error?.message ?? 'no error'})`)
    expect(stubRun.error).toBeUndefined()

    // The owner's profile folders as they were; nothing of the walk is left running; the walk's profile goes.
    const after = realProfiles.map(folderFacts)
    console.log(`walk-build box: real profile folders after: ${JSON.stringify(after)}; the walk profile held ${readdirSync(walkProfile).length} entries`)
    expect(after).toEqual(before)
    const ours = (p: WinProcess): boolean =>
      [root, ...unpackDirs].some((d) => (p.path ?? '').toLowerCase().startsWith(`${d.toLowerCase()}\\`)) || started.includes(p.pid)
    expect(winProcesses().filter(ours).map((p) => `${p.pid} ${redact(p.path ?? '')}`)).toEqual([])
    expect(lstatSync(walkProfile).isDirectory()).toBe(true)
    rmSync(walkProfile, { recursive: true })
    for (const d of unpackDirs) console.log(`walk-build box: the unpack folder ${redact(d)} ${existsSync(d) ? 'is still there' : 'is gone'}`)
  }, testBudgetMs(30 * 60_000))
})
