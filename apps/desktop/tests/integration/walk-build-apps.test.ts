import { describe, it, expect, afterAll } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { testBudgetMs } from '../helpers/hang-budget'
import {
  BUILDER_REL,
  BUILDER_YML,
  CHAT_REL,
  CHAT_YAML,
  DEAD_PROXY,
  DESKTOP_PACKAGE,
  ELECTRON_ZIP,
  ELECTRON_ZIP_SHA,
  NEW_YAML,
  OLD_YAML,
  PACKAGE_REL,
  RUNTIME_YAML_REL,
  SIGNING_ENV,
  WALK_NAME,
  asarFile,
  gitIn,
  manifest,
  manifestsSource,
  publicKey,
  scratch,
  setUpWalkFixtures,
  toolRuns,
  toolsSource,
  trackedChanges,
  unlinkByName,
  variantWith,
  walkBuild,
  withEnv,
  type BuildCopy,
  type ScratchCopy,
  type Source
} from '../helpers/walk-build-fixtures'

// T7.7a (app-update plan G-4 (d), W-35; docs/app-updates.md §10.4; CF-60 duties 2, 3; the phase sheet
// impl/p7/blast-7b rows A1-A24 and its rulings Q1-Q12), the builds: `buildWalkApps` builds walk apps of a build copy
// (one electron-vite build, one electron-builder run per app, a stub that ends at once), each `<v>-e2e` and named
// @hilbertraum/desktop-walk in its app.asar, its output only in the copy's own release folder; it refuses, before it
// writes or runs anything, what would build another profile's app, a release, or through the source. The rows run
// against throw-away repositories whose node_modules hold stand-in build tools (tests/helpers/walk-build-fixtures.ts).
// The checks after each electron-builder run are walk-build-checks.test.ts's; the waits for the copy's processes
// walk-build-wait.test.ts's; making the copies and the command line walk-build-copy.test.ts's; the real build
// walk-build-box.test.ts's.

setUpWalkFixtures()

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
      // A caller's environment that holds a signing certificate and publish tokens (review M2): none reaches a step.
      const signing = Object.fromEntries(SIGNING_ENV.map((name) => [name, `a stand-in value of ${name}`]))
      const { builds } = await withEnv({ ...signing, ELECTRON_RUN_AS_NODE: '1', NO_PROXY: '*', NODE_ENV: 'test', NODE_OPTIONS: '--no-warnings' }, () =>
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
          VITEST_POOL_ID: null,
          ...Object.fromEntries(SIGNING_ENV.map((name) => [name, null]))
        })
      }
      // The config: the copy's electron-builder.yml as it stands, the cached Electron zip's sha256 from the copy's
      // electron package, so that @electron/get fetches no checksum file (CF-49's offline recipe), and Windows signing
      // off (`win.signExecutable: false`: no file is signed, the exe's resources are still written; review M2).
      const yml = parseYaml(BUILDER_YML) as Record<string, unknown> & { win: Record<string, unknown> }
      for (const r of runs.slice(1)) {
        expect(r.config).toEqual({ ...yml, win: { ...yml.win, signExecutable: false }, electronDownload: { checksums: { [ELECTRON_ZIP]: ELECTRON_ZIP_SHA } } })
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
  // `kind`: a build copy, a copy `make` linked, a plain folder, or a detached worktree of the source without the walk's
  // marks; `rev`: the revision the copy is made of (a variant of HEAD, so the copy's marks stay the walk's own two);
  // `change`: what the row changes in the copy first; `stepLimitMs`: the build's step limit.
  type BuildCase = {
    kind: 'build' | 'links' | 'plain' | 'unmarked'
    apps?: unknown
    rev?: (src: Source) => string
    change?: (copy: ScratchCopy) => void
    stepLimitMs?: unknown
  }
  const APPS_LIST = 'walk-build: apps must list 1 to 8 walk apps, each { version, stub } once'
  const BAD_CONFIG = "walk-build: the copy's electron-builder.yml does not build the portable app into release; nothing built"
  const YAML_NO_COMMIT = "walk-build: an app's yaml revision does not name a commit; nothing built"
  const YAML_NO_FILE = "walk-build: an app's yaml revision holds no model-manifests/runtime-sources.yaml as a regular file; nothing built"
  const BAD_EXTRA = "walk-build: the copy's electron-builder.yml does not carry model-manifests once as an extra resource from ../../model-manifests, so no app can bundle another yaml; nothing built"
  const ymlVariant = (from: RegExp | null, to: string) => (src: Source) => variantWith(src, BUILDER_REL, from === null ? `${BUILDER_YML}${to}` : BUILDER_YML.replace(from, to))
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
    // Fix round 1 (review m5): the build re-checks the marks, so a changed config comes from a revision, not a mark.
    ['a build config that writes elsewhere than release', { kind: 'build', rev: ymlVariant(/^ {2}output: release$/m, '  output: ../dist') }, BAD_CONFIG],
    [
      'an electron package without the Electron zip\u{2019}s checksum',
      { kind: 'build', change: (copy) => writeFileSync(join(copy.dir, 'node_modules', 'electron', 'checksums.json'), '{}\n') },
      "walk-build: the copy's electron package has no checksum for the Electron zip the build config names; nothing built"
    ],
    // Fix round 1 (review m4, m5): the refusals that guard the profile, a release or the source, each with a row.
    [
      'a copy whose skip-worktree marks are not exactly its two rewritten files (a third file changed and marked)',
      {
        kind: 'build',
        change: (copy) => {
          writeFileSync(join(copy.dir, 'README.md'), 'changed and hidden\n')
          gitIn(copy.dir, ['update-index', '--skip-worktree', '--', 'README.md'])
        }
      },
      "walk-build: the copy's skip-worktree marks are not exactly its keys.json and apps/desktop/package.json; nothing built"
    ],
    ['a detached worktree of the source that carries no walk marks', { kind: 'unmarked' }, 'walk-build: the folder is not a detached worktree of the repository inside the temp folder'],
    ['a build config that sets electronDownload itself', { kind: 'build', rev: ymlVariant(null, 'electronDownload:\n  cache: ./electron-cache\n') }, BAD_CONFIG],
    ['a build config whose electronVersion is no version', { kind: 'build', rev: ymlVariant(/^electronVersion: .*$/m, 'electronVersion: latest') }, BAD_CONFIG],
    ['a portable artifact name without the version', { kind: 'build', rev: ymlVariant(/^ {2}artifactName: .*$/m, '  artifactName: HilbertRaum-portable.exe') }, BAD_CONFIG],
    ['a portable artifact name that does not restore on exFAT (a space)', { kind: 'build', rev: ymlVariant(/^ {2}artifactName: .*$/m, '  artifactName: HilbertRaum ${version}.exe') }, BAD_CONFIG],
    [
      'a package file whose main file is outside out/ (the stub would be written there)',
      { kind: 'build', change: (copy) => writeFileSync(join(copy.dir, ...PACKAGE_REL.split('/')), `${JSON.stringify({ ...JSON.parse(DESKTOP_PACKAGE), name: WALK_NAME, main: '../outside.mjs' }, null, 2)}\n`) },
      "walk-build: the copy's apps/desktop/package.json names no main file inside out/; nothing built"
    ],
    [
      'a copy whose packages hold no electron-builder program',
      { kind: 'build', change: (copy) => writeFileSync(join(copy.dir, 'node_modules', 'electron-builder', 'package.json'), '{ "name": "electron-builder" }\n') },
      'walk-build: the copy has no electron-builder to build with; nothing built'
    ],
    ['more than eight apps', { kind: 'build', apps: Array.from({ length: 9 }, (_, i) => ({ version: `0.1.${i}` })) }, APPS_LIST],
    ['an app with a key of another name', { kind: 'build', apps: [{ version: '0.1.66', name: '@hilbertraum/desktop' }] }, APPS_LIST],
    ['a step time limit below one second', { kind: 'build', stepLimitMs: 10 }, 'walk-build: stepLimitMs must be a whole number of milliseconds from 1000 to 14400000'],
    ['a step time limit that is no number', { kind: 'build', stepLimitMs: '60000' }, 'walk-build: stepLimitMs must be a whole number of milliseconds from 1000 to 14400000'],
    // P11b T11.6 (the per-app yaml): what an app's yaml revision names is checked before anything is written or run.
    ['an app whose yaml revision is no string', { kind: 'build', apps: [{ version: '0.1.65', yamlRev: 42 }] }, APPS_LIST],
    ['an app whose yaml revision is empty', { kind: 'build', apps: [{ version: '0.1.65', yamlRev: '' }] }, APPS_LIST],
    ['an app whose yaml revision names no commit', { kind: 'build', apps: [{ version: '0.1.65', yamlRev: 'no-such-revision' }] }, YAML_NO_COMMIT],
    ['an app whose yaml revision holds no model-manifests/runtime-sources.yaml (this source has none)', { kind: 'build', apps: [{ version: '0.1.65', yamlRev: 'HEAD' }] }, YAML_NO_FILE],
    [
      'a build config without the model-manifests resource while an app names a yaml revision',
      { kind: 'build', rev: ymlVariant(/^ {2}- from: \.\.\/\.\.\/model-manifests\r?\n {4}to: model-manifests\r?\n/m, ''), apps: [{ version: '0.1.65', yamlRev: 'HEAD' }] },
      BAD_EXTRA
    ]
  ]

  it.each(refusals)('refuses %s before it writes or runs anything', async (_label, given, message) => {
    const src = toolsSource()
    const modules = manifest(join(src.repo, 'node_modules'))
    const { makeBuildCopy, makeScratchCopy, buildWalkApps } = await walkBuild()
    const root = scratch('refuse-build-root')
    const rev = given.rev?.(src) ?? 'HEAD'
    const make = (): Promise<ScratchCopy> => (given.kind === 'links' ? makeScratchCopy : makeBuildCopy)({ repo: src.repo, rev, root, publicKeys: [publicKey()] })
    const shared = given.kind === 'build' && given.change === undefined && given.rev === undefined
    const copy = given.kind === 'plain' || given.kind === 'unmarked' ? null : shared ? (argumentCopy ??= (await make()) as BuildCopy) : await make()
    // A worktree of the source made by git itself, as another session would: detached, at HEAD, without the walk's marks.
    const unmarked = given.kind === 'unmarked' ? join(root, 'theirs') : null
    if (unmarked !== null) src.git('worktree', 'add', '-q', '--detach', unmarked, 'HEAD')
    const dir = copy?.dir ?? unmarked ?? root
    try {
      if (copy !== null) given.change?.(copy)
      const release = join(dir, 'apps', 'desktop', 'release')
      const hadRelease = existsSync(release)
      const options = { repo: src.repo, dir, apps: given.apps ?? [{ version: '0.1.66' }], ...('stepLimitMs' in given ? { stepLimitMs: given.stepLimitMs } : {}) }
      await expect(buildWalkApps(options)).rejects.toThrow(message)
      expect([existsSync(release) && readdirSync(release).length === 0, existsSync(release)]).toEqual([hadRelease, hadRelease])
      expect(existsSync(join(dir, '.walk-build'))).toBe(false)
      expect(copy === null ? [] : toolRuns(copy.dir)).toEqual([])
      expect(manifest(join(src.repo, 'node_modules'))).toEqual(modules)
    } finally {
      if (!shared) copy?.remove()
      if (unmarked !== null) src.git('worktree', 'remove', '--force', unmarked)
    }
  }, testBudgetMs(60_000))

  // The build folder is the copy's own: the config and the logs are written only into a real folder (review m4). A link
  // that leads out of the copy is refused by the link check before this one; here it leads into the copy.
  // App-update P11b T11.6 (design §2 "Pin change", round 1): the walk's fourth app vAp bundles an older revision's
  // engine pins (b9849's runtime-sources.yaml, `defe725b^`) while every other app bundles the copy's own (HEAD's), so
  // an update from vAp to vB is a pin change. electron-builder takes the bundle from the build config's extra resource
  // `../../model-manifests` (electron-builder.yml), so the app with a yaml revision gets a config of its own that points
  // that one entry at a folder in .walk-build holding the copy's model manifests with the revision's yaml; the copy's
  // tracked files stay untouched (its build date needs a clean tree). Each build names the sha256 of the yaml it bundles,
  // read from its own resources (part 0 writes it into builds.json).
  it('an app with a yaml revision bundles that revision\u{2019}s runtime-sources.yaml (its other manifests the copy\u{2019}s), every other app and the stub the copy\u{2019}s own; each build names its yaml\u{2019}s sha256; the copy\u{2019}s tracked files untouched', async () => {
    const src = manifestsSource('yaml-rev')
    const { makeBuildCopy, buildWalkApps } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('yaml-rev-root'), publicKeys: [publicKey()] })
    try {
      const apps = [{ version: '0.1.66' }, { version: '0.1.65', yamlRev: src.old }, { version: '0.1.67', stub: true }]
      const { builds } = await buildWalkApps({ repo: src.repo, dir: copy.dir, apps })
      const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
      expect(builds.map((b) => [b.kind, b.version, b.yaml])).toEqual([
        ['app', '0.1.66-e2e', sha(NEW_YAML)],
        ['app', '0.1.65-e2e', sha(OLD_YAML)],
        ['stub', '0.1.67-e2e', sha(NEW_YAML)]
      ])
      const bundled = (b: { asar: string }, rel: string): string => readFileSync(join(dirname(b.asar), ...rel.split('/')), 'utf8')
      expect(builds.map((b) => bundled(b, RUNTIME_YAML_REL))).toEqual([NEW_YAML, OLD_YAML, NEW_YAML])
      expect(builds.map((b) => bundled(b, CHAT_REL))).toEqual([CHAT_YAML, CHAT_YAML, CHAT_YAML])
      // The config of the app with the revision: the copy's own with only the manifests entry pointed at .walk-build.
      const folder = join(copy.dir, '.walk-build')
      const runs = toolRuns(copy.dir).filter((r) => r.tool === 'electron-builder')
      const configOf = (r: (typeof runs)[number]): string => r.argv[r.argv.indexOf('--config') + 1]!
      expect(runs.map(configOf)).toEqual([join(folder, 'builder.json'), join(folder, 'builder-app-0.1.65-e2e.json'), join(folder, 'builder.json')])
      const own = runs[0]!.config as { extraResources: Array<Record<string, unknown>> }
      const swapped = runs[1]!.config as typeof own
      const at = own.extraResources.findIndex((e) => e.from === '../../model-manifests')
      expect(at).toBeGreaterThanOrEqual(0)
      expect(swapped).toEqual({ ...own, extraResources: own.extraResources.map((e, i) => (i === at ? { ...e, from: '../../.walk-build/manifests-app-0.1.65-e2e' } : e)) })
      expect(readFileSync(join(copy.dir, ...RUNTIME_YAML_REL.split('/')), 'utf8')).toBe(NEW_YAML)
      expect(trackedChanges(copy.dir)).toBe('')
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))

  it('refuses a copy whose .walk-build is a link, and writes nothing through it', async () => {
    const src = toolsSource()
    const { makeBuildCopy, buildWalkApps } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('refuse-build-link-root'), publicKeys: [publicKey()] })
    const target = join(copy.dir, 'elsewhere')
    mkdirSync(target)
    const link = join(copy.dir, '.walk-build')
    symlinkSync(target, link, 'junction')
    try {
      await expect(buildWalkApps({ repo: src.repo, dir: copy.dir, apps: [{ version: '0.1.66' }] })).rejects.toThrow("walk-build: the copy's .walk-build is a link; nothing built")
      expect(readdirSync(target)).toEqual([])
      expect([existsSync(join(copy.desktopDir, 'release')), toolRuns(copy.dir)]).toEqual([false, []])
    } finally {
      unlinkByName(link)
      copy.remove()
    }
  }, testBudgetMs(60_000))
})
