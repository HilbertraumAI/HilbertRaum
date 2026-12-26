import { describe, it, expect, afterAll } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { checkBundleBuildDate, checkBundleKeys } from '../../src/main/services/updates/bundle-check'
import { asarFilesUnder } from '../helpers/asar-layout'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'
import { WALK_NAME, alive, asarFile, gitIn, manifest, publicKey, setUpWalkFixtures, walkBuild, type BuildCopy, type BuiltApp } from '../helpers/walk-build-fixtures'

setUpWalkFixtures()

// T7.7a (app-update plan G-4 (d), W-35; docs/app-updates.md §10.4, §2.7; CF-60, CF-82; the phase sheet impl/p7/blast-7b
// rows A9, A15, A18, A20, A23, A24). The box only (HILBERTRAUM_WALK_BUILD=1 on Windows, the heavy slot; skipped
// everywhere else): a real build copy of this checkout's HEAD, vA 0.1.66, vB 0.1.67 and the stub 0.1.67 built offline
// from the caches behind the dead proxy (Q8), none of them signed; the release guard's packed row run in the keyed copy
// over vA's app.asar (CF-60 duty 1, Q2); and the walk app's profile (CF-82, Q7): a bare-exe start with the walk
// profile's switch and a DevTools port, then one start through a scratch root's start file (no argument), each opening
// %APPDATA%\@hilbertraum\desktop-walk and nothing new under %APPDATA%\@hilbertraum\desktop, whose folder is read for its
// times and entry count only (never a file in it). The walk's profile is removed after.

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
    // Every process this file started from a walk build, by id (the folders their apps were unpacked into noted first:
    // a forced end leaves them, review m2); then the copy (no process of it may run), the roots, the unpack folders,
    // and the walk profile when this run made it (by its full name, never its parent; never the user's profile).
    const all = started.some(alive) ? winProcesses() : []
    for (const pid of started) for (const p of treeOf(pid, all)) if (p.name.toLowerCase() === 'hilbertraum.exe' && p.path) unpackDirs.add(dirname(p.path))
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
      // No walk exe carries a signature (review M2): the portable exe and the app inside it.
      const signed = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `@('${build.exe.replace(/'/g, "''")}', '${join(build.dir, 'win-unpacked', 'HilbertRaum.exe').replace(/'/g, "''")}') | ForEach-Object { [string](Get-AuthenticodeSignature -LiteralPath $_).Status }`
        ],
        { encoding: 'utf8', windowsHide: true }
      )
      expect(signed.stdout.trim().split(/\r?\n/), label).toEqual(['NotSigned', 'NotSigned'])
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
  // keys.json is HEAD's committed blob tells the copy from a release tree. The row runs this checkout's guard file in the
  // copy over vA's app.asar, as it is and with that one check taken out, with the copy's own vitest (fix round 1, M1 (b):
  // the row no longer compares with HEAD's file, which holds the check since T7.7a's commit).
  it('the release guard\u{2019}s packed row, run in the keyed copy over vA\u{2019}s app.asar: refused on the keys.json check, and passed with that one check taken out', () => {
    expect(copy).not.toBeNull()
    const unit = join(copy!.desktopDir, 'tests', 'unit')
    const guard = join(REPO_ROOT, 'apps', 'desktop', 'tests', 'unit', 'updates-bundle-check.test.ts')
    const lines = readFileSync(guard, 'utf8').split('\n')
    // The check line of checkPackedBuild (the guard's other rows call headKeysJson too, never with this text).
    const isCheck = (line: string): boolean => line.includes('expect(keys.equals(headKeysJson(desktopDir, env))')
    expect(lines.filter(isCheck), 'the guard file holds exactly one keys.json check line').toHaveLength(1)
    writeFileSync(join(unit, 'walk-guard-head.test.ts'), lines.filter((line) => !isCheck(line)).join('\n'))
    copyFileSync(guard, join(unit, 'walk-guard-now.test.ts'))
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
    const shown = (r: ReturnType<typeof spawnSync>): string =>
      redact(said(r))
        .split(/\r?\n/)
        .filter((l) => /keys\.json in the tree|expected|Tests {2}|passed|failed/.test(l))
        .join('\n')
    console.log(`walk-build box: the packed row in the copy: without the keys.json check, exit ${head.status}\n${shown(head)}\nas it is, exit ${now.status}\n${shown(now)}`)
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

    // 3. The stub, started bare: it ends by itself. Its id is recorded like the others', so the after-hook ends it and
    // its app (and notes its unpack folder) if it does not (review m2).
    const stubChild = spawn(stub.exe, [], { env, stdio: 'ignore', windowsHide: true })
    started.push(stubChild.pid!)
    const stubExit = new Promise<number | null>((resolve) => stubChild.once('exit', (code) => resolve(code)))
    await pollFor('the stub ended by itself', 300_000, () => !alive(stubChild.pid!))
    const stubCode = await stubExit
    console.log(`walk-build box: the stub ended with ${stubCode}`)
    expect(stubCode).toBe(0)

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
