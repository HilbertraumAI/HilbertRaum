import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { commitDate } from '../../build-date-plugin'
import { builderRequire } from '../helpers/asar-layout'
import { tempRoot } from '../helpers/db-fixtures'
import { testBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'

// T7.7a (app-update plan G-4 (d), W-35; docs/app-updates.md §10.4, §2.7; CF-60, CF-70, CF-82; the phase sheet
// impl/p7/blast-7b rows A1-A24 and its rulings Q1-Q12), the copies: `make` marks every file it rewrites skip-worktree,
// so a keyed copy shows no tracked change and builds with HEAD's date; `makeBuildCopy` makes a copy whose package
// folders are real folders copied from the source (after its lockfile is proven the source's) and whose
// apps/desktop/package.json names the walk's package; loading the module starts nothing. The builds of a build copy are
// walk-build-apps.test.ts's; the scratch-copy half (T6.11) is walk-build.test.ts's. Every row runs against a git
// repository the test makes in a temp folder, some with stand-in build tools in their node_modules (`writeFakeTools`).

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

const KEYS_PATH = ['apps', 'desktop', 'src', 'main', 'services', 'updates', 'keys.json']
const KEYS_REL = KEYS_PATH.join('/')
/** This checkout's committed keys.json (the production set): the sources the test makes commit its bytes. */
const COMMITTED_KEYS = readFileSync(join(REPO_ROOT, ...KEYS_PATH))
const COMMITTED_VALUE = (JSON.parse(COMMITTED_KEYS.toString('utf8')) as { key_set: string }).key_set
/** The marker with its colon, taken from the committed value (never spelled here). */
const MARKER = COMMITTED_VALUE.slice(0, COMMITTED_VALUE.indexOf(':') + 1)

/** T7.7a: the app's package file and build config, '/'-separated, and this checkout's bytes of each. */
const PACKAGE_REL = 'apps/desktop/package.json'
const BUILDER_REL = 'apps/desktop/electron-builder.yml'
const DESKTOP_PACKAGE = readFileSync(join(REPO_ROOT, ...PACKAGE_REL.split('/')), 'utf8')
const BUILDER_YML = readFileSync(join(REPO_ROOT, ...BUILDER_REL.split('/')), 'utf8')
/** The walk builds' package name (record §10.4): their profile is `<app data>/@hilbertraum/desktop-walk`. */
const WALK_NAME = '@hilbertraum/desktop-walk'

/** A fresh Ed25519 public key in the record's form (base64 of the 44 SPKI bytes); the private half is never exported. */
const publicKey = (): string => generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
/** keys.json as the record's form writes it: one field, two-space indent, LF line ends, an LF at the end. */
const keysText = (keys: readonly string[]): string => `{\n  "key_set": "${MARKER}${keys.join(',')}"\n}\n`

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

/** The files `git ls-files -v` tags `S` (skip-worktree) in `dir`. */
const skipWorktree = (dir: string): string[] =>
  gitIn(dir, ['ls-files', '-v'])
    .split('\n')
    .filter((line) => line.startsWith('S '))
    .map((line) => line.slice(2))
/** The tracked changes git shows in `dir`, as the build-date step asks for them. */
const trackedChanges = (dir: string): string => gitIn(dir, ['status', '--porcelain', '--untracked-files=no'])
/** HEAD's committer date in `dir` as the build-date step writes it: UTC to the second, a `Z` at the end. */
const headDate = (dir: string): string => new Date(gitIn(dir, ['log', '-1', '--format=%cI']).trim()).toISOString().replace(/\.000Z$/, 'Z')

/** A commit on top of HEAD (on no branch), its tree changed by `change` through an index file of its own. */
function variantCommit(src: Source, change: (index: (args: string[], input?: string) => string) => void): string {
  const env = { GIT_INDEX_FILE: join(scratch('index'), 'index') }
  const index = (args: string[], input?: string): string => gitIn(src.repo, args, { env, input })
  index(['read-tree', src.head])
  change(index)
  const tree = index(['write-tree']).trim()
  return index(['commit-tree', tree, '-p', src.head, '-m', 'variant']).trim()
}

/** A scratch root as found: its entries when a folder, its text when a file. */
const rootState = (root: string): unknown => (statSync(root).isDirectory() ? readdirSync(root).sort() : readFileSync(root, 'utf8'))

/** What a refused call must leave as it was: the source's worktrees, refs, status and keys.json, and the root. */
function snapshot(src: Source, root: string): Record<string, unknown> {
  return {
    worktrees: src.git('worktree', 'list', '--porcelain'),
    refs: src.git('for-each-ref'),
    status: src.git('status', '--porcelain', '--ignored'),
    keys: readFileSync(join(src.repo, ...KEYS_PATH), 'utf8'),
    root: rootState(root)
  }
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

beforeAll(() => {
  emptyConfig = join(scratch('config'), 'empty.gitconfig')
  writeFileSync(emptyConfig, '')
})

// A row that fails half way (or runs under a mutation) may leave a link in its scratch folder: it goes by its own
// name here, before the harness removes the folders (this file's after-hook runs before the harness's).
afterAll(() => {
  for (const root of scratchRoots) if (existsSync(root)) for (const link of linksIn(root)) unlinkByName(link)
})

describe('make marks the files it rewrites skip-worktree, so the copy shows no tracked change and builds with HEAD\u{2019}s date (T7.7a, Q3, CF-70)', () => {
  it('make: keys.json alone is marked, git shows no tracked change in the copy, the build-date step reads HEAD\u{2019}s date, and remove() still removes the copy', async () => {
    const src = makeSource('mark')
    const before = src.git('worktree', 'list', '--porcelain')
    const copy = await (await walkBuild()).makeScratchCopy({ repo: src.repo, rev: 'HEAD', root: scratch('mark-root'), publicKeys: [publicKey()] })
    try {
      expect(readFileSync(copy.keysJson)).not.toEqual(COMMITTED_KEYS)
      expect(skipWorktree(copy.dir)).toEqual([KEYS_REL])
      expect(trackedChanges(copy.dir)).toBe('')
      expect(commitDate(copy.desktopDir)).toBe(headDate(src.repo))
    } finally {
      copy.remove()
    }
    expect(existsSync(copy.dir)).toBe(false)
    expect(src.git('worktree', 'list', '--porcelain')).toBe(before)
  }, testBudgetMs(60_000))

  // Fact 3 of the phase sheet (A8): the release tools still refuse a keyed copy once it is dated; the walk signs its
  // own payload in its test process (Q5).
  it('make-payload refuses a keyed copy by its skip-worktree mark, and writes nothing', async () => {
    const src = makeSource('payload')
    const copy = await (await walkBuild()).makeScratchCopy({ repo: src.repo, rev: 'HEAD', root: scratch('payload-root'), publicKeys: [publicKey()] })
    try {
      const none = join(scratch('payload-none'), 'none')
      const out = join(scratch('payload-out'), 'payload.json')
      const tool = join(REPO_ROOT, 'scripts', 'release', 'make-payload.mjs')
      const r = spawnSync(process.execPath, [tool, '--checkout', copy.dir, '--artifacts', none, '--apply', none, '--inputs', none, '--out', out], { encoding: 'utf8' })
      const own = String(r.stderr)
        .split(/\r?\n/)
        .filter((line) => line.startsWith('make-payload'))
      expect([r.status, own]).toEqual([
        1,
        [`make-payload: the checkout ${copy.dir} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone; nothing written`]
      ])
      expect(existsSync(out)).toBe(false)
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))
})

/** A path's manifest lines without the times: path, kind, size. */
const shape = (lines: readonly string[]): string[] => lines.map((line) => line.split('\t').slice(0, 3).join('\t'))

describe('makeBuildCopy: real package folders copied from the source, and the walk\u{2019}s package name (T7.7a, Q1, Q3, Q4; CF-60 duty 4)', () => {
  it('copies the source\u{2019}s packages into real folders (the app\u{2019}s workspace link under the walk\u{2019}s name, into the copy), renames the package in the copy only, marks both rewritten files, and leaves the source as it was', async () => {
    const src = makeSource('build-copy', 'tools')
    const modules = manifest(join(src.repo, 'node_modules'))
    const desktopModules = manifest(join(src.repo, 'apps', 'desktop', 'node_modules'))
    const status = src.git('status', '--porcelain', '--ignored')
    const refs = src.git('for-each-ref')
    const before = src.git('worktree', 'list', '--porcelain')
    const keys = [publicKey()]
    const copy = await (await walkBuild()).makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-copy-root'), publicKeys: keys })
    try {
      expect([copy.commit, copy.packageJson, copy.links]).toEqual([src.head, join(copy.dir, ...PACKAGE_REL.split('/')), []])
      // The walk's name, in the copy only: the revision's package file with its name changed and nothing else.
      const renamed = DESKTOP_PACKAGE.replace('"name": "@hilbertraum/desktop",', `"name": "${WALK_NAME}",`)
      expect(renamed).not.toBe(DESKTOP_PACKAGE)
      expect(readFileSync(copy.packageJson, 'utf8')).toBe(renamed)
      expect(readFileSync(copy.keysJson, 'utf8')).toBe(keysText(keys))
      expect(skipWorktree(copy.dir).sort()).toEqual([KEYS_REL, PACKAGE_REL].sort())
      expect(trackedChanges(copy.dir)).toBe('')
      expect(commitDate(copy.desktopDir)).toBe(headDate(src.repo))
      // The packages: real folders holding the source's files (npm's hidden lockfile left out), its workspace link to
      // the app made again under the walk's name and leading into the copy, so npm finds the renamed package there.
      expect(readFileSync(join(copy.dir, 'package-lock.json'))).toEqual(readFileSync(join(src.repo, 'package-lock.json')))
      for (const rel of ['node_modules', 'apps/desktop/node_modules']) expect(lstatSync(join(copy.dir, ...rel.split('/'))).isDirectory(), rel).toBe(true)
      const expected = shape(modules)
        .filter((line) => !line.startsWith('.package-lock.json\t') && !line.startsWith('@hilbertraum/desktop\t'))
        .concat('@hilbertraum/desktop-walk\tlink\t0')
        .sort()
      expect(shape(manifest(join(copy.dir, 'node_modules')))).toEqual(expected)
      expect(shape(manifest(join(copy.dir, 'apps', 'desktop', 'node_modules')))).toEqual(shape(desktopModules))
      expect(realpathSync.native(join(copy.dir, 'node_modules', '@hilbertraum', 'desktop-walk'))).toBe(realpathSync.native(copy.desktopDir))
      for (const rel of ['electron-builder/cli.js', 'electron/checksums.json', 'sentinel.txt']) {
        expect(readFileSync(join(copy.dir, 'node_modules', ...rel.split('/'))), rel).toEqual(readFileSync(join(src.repo, 'node_modules', ...rel.split('/'))))
      }
      expect(linksIn(copy.dir)).toEqual([join(copy.dir, 'node_modules', '@hilbertraum', 'desktop-walk')])
      // The source as it was: its packages, its package file, its status and its refs.
      expect(manifest(join(src.repo, 'node_modules'))).toEqual(modules)
      expect(readFileSync(join(src.repo, ...PACKAGE_REL.split('/')), 'utf8')).toBe(DESKTOP_PACKAGE)
      expect(src.git('status', '--porcelain', '--ignored')).toBe(status)
      expect(src.git('for-each-ref')).toBe(refs)
    } finally {
      copy.remove()
    }
    expect(existsSync(copy.dir)).toBe(false)
    expect(src.git('worktree', 'list', '--porcelain')).toBe(before)
    expect(manifest(join(src.repo, 'node_modules'))).toEqual(modules)
    expect(manifest(join(src.repo, 'apps', 'desktop', 'node_modules'))).toEqual(desktopModules)
  }, testBudgetMs(60_000))

  type BuildCopyCase = () => { repo?: string; rev?: string }
  const refusals: Array<[string, BuildCopyCase, string]> = [
    [
      "HEAD while the source's lockfile differs from HEAD's",
      () => {
        const changed = makeSource('bc-lockfile', 'tools')
        writeFileSync(join(changed.repo, 'package-lock.json'), '{ "lockfileVersion": 3, "changed": true }\n')
        return { repo: changed.repo }
      },
      "walk-build: the source's package-lock.json differs from the revision's"
    ],
    [
      "a revision whose lockfile is not the source's",
      () => {
        const src = makeSource('bc-rev-lockfile', 'tools')
        const rev = variantCommit(src, (index) => {
          const blob = index(['hash-object', '-w', '--stdin'], '{ "lockfileVersion": 3, "older": true }\n').trim()
          index(['update-index', '--cacheinfo', `100644,${blob},package-lock.json`])
        })
        return { repo: src.repo, rev }
      },
      "walk-build: the source's package-lock.json differs from the revision's"
    ],
    ['a source without node_modules', () => ({ repo: makeSource('bc-no-packages', 'none').repo }), 'walk-build: the source has no node_modules to copy'],
    [
      'a source whose node_modules holds a link out of the checkout',
      () => {
        const src = makeSource('bc-link-out', 'tools')
        symlinkSync(scratch('bc-link-out-target'), join(src.repo, 'node_modules', 'elsewhere'), 'junction')
        return { repo: src.repo }
      },
      "walk-build: the source's node_modules holds a link out of the checkout"
    ],
    [
      "a revision whose apps/desktop/package.json is not in npm's form",
      () => {
        const src = makeSource('bc-package-form', 'tools')
        const rev = variantCommit(src, (index) => {
          const blob = index(['hash-object', '-w', '--stdin'], '{"name":"@hilbertraum/desktop","version":"0.1.66"}\n').trim()
          index(['update-index', '--cacheinfo', `100644,${blob},${PACKAGE_REL}`])
        })
        return { repo: src.repo, rev }
      },
      "walk-build: the revision's apps/desktop/package.json is no package file in npm's form with a name"
    ],
    [
      'a revision whose apps/desktop/package.json names no package',
      () => {
        const src = makeSource('bc-package-name', 'tools')
        const rev = variantCommit(src, (index) => {
          const blob = index(['hash-object', '-w', '--stdin'], '{\n  "version": "0.1.66"\n}\n').trim()
          index(['update-index', '--cacheinfo', `100644,${blob},${PACKAGE_REL}`])
        })
        return { repo: src.repo, rev }
      },
      "walk-build: the revision's apps/desktop/package.json is no package file in npm's form with a name"
    ]
  ]

  it.each(refusals)('refuses %s before it writes anything', async (_label, make, message) => {
    const given = make()
    const repo = given.repo!
    const root = scratch('bc-guard-root')
    const watched: Source = { repo, first: '', head: '', git: (...args: string[]) => gitIn(repo, args) }
    const before = snapshot(watched, root)
    const modules = existsSync(join(repo, 'node_modules')) ? manifest(join(repo, 'node_modules')) : null
    await expect((await walkBuild()).makeBuildCopy({ repo, rev: given.rev ?? 'HEAD', root, publicKeys: [publicKey()] })).rejects.toThrow(message)
    expect(snapshot(watched, root)).toEqual(before)
    if (modules !== null) expect(manifest(join(repo, 'node_modules'))).toEqual(modules)
  }, testBudgetMs(60_000))

  // git stores a CRLF working lockfile and the LF blob alike (`* text=auto eol=lf`), so only the copy's checkout shows
  // that its package-lock.json is not the source's byte for byte.
  it("refuses a source whose working lockfile differs from the copy's checkout of it only in its line ends, and removes the copy again", async () => {
    const src = makeSource('bc-lockfile-crlf', 'tools')
    writeFileSync(join(src.repo, 'package-lock.json'), '{ "lockfileVersion": 3 }\r\n')
    const root = scratch('bc-lockfile-crlf-root')
    const before = snapshot(src, root)
    await expect((await walkBuild()).makeBuildCopy({ repo: src.repo, rev: 'HEAD', root, publicKeys: [publicKey()] })).rejects.toThrow(
      "walk-build: the copy's package-lock.json is not the source's byte for byte"
    )
    expect(snapshot(src, root)).toEqual(before)
  }, testBudgetMs(60_000))
})

describe('loading the module (T7.7a, A1, A2: the release tools and the signer import it)', () => {
  it('starts no process and writes no file when it is imported', () => {
    const dir = scratch('import')
    const preload = join(dir, 'watch.cjs')
    writeFileSync(
      preload,
      [
        "'use strict'",
        "const childProcess = require('node:child_process')",
        "const fs = require('node:fs')",
        "const { syncBuiltinESMExports } = require('node:module')",
        'const calls = []',
        "for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {",
        '  const real = childProcess[name]',
        '  childProcess[name] = function (...args) { calls.push(name); return real.apply(this, args) }',
        '}',
        "for (const name of ['writeFileSync', 'writeFile', 'appendFileSync', 'appendFile', 'mkdirSync', 'mkdir', 'mkdtempSync', 'rmSync', 'rm', 'rmdirSync', 'unlinkSync', 'renameSync', 'copyFileSync', 'cpSync', 'symlinkSync', 'createWriteStream']) {",
        '  const real = fs[name]',
        '  fs[name] = function (...args) { calls.push(name); return real.apply(this, args) }',
        '}',
        'syncBuiltinESMExports()',
        "process.on('exit', () => process.stdout.write(JSON.stringify(calls)))",
        ''
      ].join('\n')
    )
    const code = `const m = await import(${JSON.stringify(pathToFileURL(SCRIPT).href)}); if (typeof m.buildWalkApps !== 'function') process.exitCode = 3`
    const r = spawnSync(process.execPath, ['--require', preload, '--input-type=module', '-e', code], { encoding: 'utf8' })
    expect([r.status, r.stdout], String(r.stderr)).toEqual([0, '[]'])
  })
})
