import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  buildDriveStatus,
  ensureWorkspaceDirs,
  findPreparedDriveRoot,
  isMacCacheCopy,
  locateDriveRoot,
  resolvePaths,
  type ResolvedPaths
} from '../../src/main/services/workspace'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import { repoText } from '../helpers/repo-files'

// #858: main/index.ts hands `locateDriveRoot` the override and the app's real location; its result goes to
// `resolvePaths`. An empty or blank override is "not set", and each launch shape must find the drive it runs from.
describe('locateDriveRoot', () => {
  /** A prepared drive (`config/drive.json`) with the app somewhere below it. */
  function kit(): { drive: string; app: string } {
    const drive = tempRoot('drive-locate')
    mkdirSync(join(drive, 'config'), { recursive: true })
    writeFileSync(join(drive, 'config', 'drive.json'), '{}')
    const app = join(drive, 'app', 'linux')
    mkdirSync(app, { recursive: true })
    return { drive, app }
  }
  const nowhere = (): string => join(tempRoot('drive-none'), 'bin', 'hilbertraum')

  it.each([
    ['no override', undefined],
    ['an empty override (VAR= ./app)', ''],
    ['a blank override', '   ']
  ])('%s: the drive the executable sits on wins', (_label, envOverride) => {
    const { drive, app } = kit()
    expect(locateDriveRoot({ envOverride, exePath: join(app, 'hilbertraum') })).toEqual({ root: drive, fromOverride: false })
  })

  it('a real override wins, trimmed, over a detected drive', () => {
    const { app } = kit()
    expect(locateDriveRoot({ envOverride: '  /mnt/kit  ', exePath: join(app, 'hilbertraum') })).toEqual({
      root: '/mnt/kit',
      fromOverride: true
    })
  })

  it("a Linux AppImage is found from $APPIMAGE, not from its FUSE mount's executable", () => {
    const { drive, app } = kit()
    const fuseExe = nowhere() // the executable inside /tmp/.mount_XXXX: no drive above it
    const appImageDir = dirname(dirname(fuseExe)) // $APPDIR: the mount that holds the executable
    expect(
      locateDriveRoot({ appImagePath: join(app, 'HilbertRaum.AppImage'), appImageDir, exePath: fuseExe })
    ).toEqual({ root: drive, fromOverride: false })
  })

  it("an $APPIMAGE inherited from ANOTHER AppImage is ignored: the executable's own drive wins", () => {
    const own = kit()
    const other = kit() // a second Kit, holding the AppImage whose child this process is
    const otherMount = tempRoot('drive-other-mount') // that AppImage's $APPDIR; our executable is not in it
    expect(
      locateDriveRoot({
        appImagePath: join(other.app, 'Other.AppImage'),
        appImageDir: otherMount,
        exePath: join(own.app, 'hilbertraum')
      })
    ).toEqual({ root: own.drive, fromOverride: false })
  })

  it('an $APPIMAGE that sits on no drive falls through to the executable', () => {
    const { drive, app } = kit()
    const exePath = join(app, 'hilbertraum')
    expect(
      locateDriveRoot({ appImagePath: nowhere(), appImageDir: dirname(dirname(exePath)), exePath })
    ).toEqual({ root: drive, fromOverride: false })
  })

  it('the Windows portable exe is found from PORTABLE_EXECUTABLE_DIR, not from its temp extraction', () => {
    const { drive, app } = kit()
    expect(locateDriveRoot({ portableExeDir: app, exePath: nowhere() })).toEqual({ root: drive, fromOverride: false })
  })

  it('nothing set and no drive above the app → undefined (app-data)', () => {
    expect(locateDriveRoot({ envOverride: '', appImagePath: '', exePath: nowhere() })).toEqual({
      root: undefined,
      fromOverride: false
    })
  })
})

// App-update T6.12 (F-21, W-58; docs/app-updates.md §3.6 "The macOS notice's values", "The fact"): a Mac start of the
// copy the start file unpacks into `<home>/Library/Caches/HilbertRaum/` with no drive root shows the notice
// UPD-MAC-CACHE-COPY in place of the unlock or the create screen. Plain POSIX text on every leg: the prefix is compared
// byte for byte, with no case fold and no link resolved, so a `node:path` join (a `\` on Windows) or a looser match
// fails here on all nine legs. The executable's form is the cached bundle's binary (`.command:334`, `:398-401`).
describe('isMacCacheCopy: started from the Mac cache with no drive root (T6.12)', () => {
  const HOME = '/Users/anna'
  const APP = 'HilbertRaum.app/Contents/MacOS/HilbertRaum'
  const CACHED_EXE = `/Users/anna/Library/Caches/HilbertRaum/HilbertRaum-0.1.70-mac-arm64.app/${APP}`
  type Facts = Parameters<typeof isMacCacheCopy>[0]
  const facts = (over: Partial<Facts>): Facts => ({ platform: 'darwin', driveRoot: undefined, exePath: CACHED_EXE, home: HOME, ...over })
  // One home folder's name in the two Unicode forms macOS paths can arrive in: composed (NFC) and decomposed (NFD).
  const NFC_HOME = '/Users/zo\u{eb}'
  const NFD_HOME = '/Users/zoe\u{308}'
  const cachedUnder = (home: string): string => `${home}/Library/Caches/HilbertRaum/HilbertRaum-0.1.70-mac-arm64.app/${APP}`

  it.each<[string, boolean, Partial<Facts>]>([
    ['all three hold', true, {}],
    ['the home folder written with one trailing /', true, { home: '/Users/anna/' }],
    ['on Linux', false, { platform: 'linux' }],
    ['on Windows', false, { platform: 'win32' }],
    ['a drive root is known (the start file sets it, `.command:45`)', false, { driveRoot: '/Volumes/KIT' }],
    ['an app outside the cache folder', false, { exePath: `/Applications/${APP}` }],
    ['a sibling folder whose name starts the same', false, { exePath: `/Users/anna/Library/Caches/HilbertRaum2/${APP}` }],
    ['the folder’s name with nothing after it', false, { exePath: '/Users/anna/Library/Caches/HilbertRaum' }],
    ['the folder’s name in another case', false, { exePath: `/Users/anna/Library/Caches/hilbertraum/${APP}` }],
    ['the home folder in another case', false, { home: '/Users/Anna' }],
    ['the home folder reached through a link spelled otherwise', false, { exePath: `/private${CACHED_EXE}` }],
    ['the prefix in the middle of a path', false, { exePath: `/Volumes/KIT${CACHED_EXE}` }],
    ['another user’s cache', false, { home: '/Users/ann' }],
    // T6.12 review m3: the comparison as the record states it, each answer the safe side (no notice, a start as today).
    // One trailing `/` of the home folder is dropped, never more; the two paths' Unicode forms are compared as they
    // arrive, never normalized; a drive root of `''` is a root, not "none" (`locateDriveRoot` never answers one).
    ['the home folder written with two trailing slashes, the executable without them', false, { home: '/Users/anna//' }],
    ['the home folder in NFC, the executable in NFD', false, { home: NFC_HOME, exePath: cachedUnder(NFD_HOME) }],
    ['the home folder in NFD, the executable in NFC', false, { home: NFD_HOME, exePath: cachedUnder(NFC_HOME) }],
    ['an empty drive root', false, { driveRoot: '' }],
    // T6.9b lens 3 m3: the same form on both sides is recognized, whatever letters or blanks the home folder holds.
    ['the home folder and the executable both in NFC (a letter outside ASCII)', true, { home: NFC_HOME, exePath: cachedUnder(NFC_HOME) }],
    ['the home folder and the executable both in NFD (a letter outside ASCII)', true, { home: NFD_HOME, exePath: cachedUnder(NFD_HOME) }],
    ['a home folder with a space in its name', true, { home: '/Users/anna smith', exePath: cachedUnder('/Users/anna smith') }]
  ])('%s → %s', (_case, expected, over) => {
    expect(isMacCacheCopy(facts(over))).toBe(expected)
  })

  // Orchestrator's ruling Q6: no prefix can be built from an empty home folder or one of slashes only; `''` would make it
  // the system folder `/Library/Caches/HilbertRaum/`.
  it.each(['', '/', '//'])('a home folder of %j answers false, even for a path under /Library/Caches/HilbertRaum/', (home) => {
    expect(isMacCacheCopy(facts({ home, exePath: `/Library/Caches/HilbertRaum/${APP}` }))).toBe(false)
    expect(isMacCacheCopy(facts({ home, exePath: `//Library/Caches/HilbertRaum/${APP}` }))).toBe(false)
  })

  // The start file's `CACHE=` line is the path's one source (`launchers/Start HilbertRaum.command:334`, frozen as F-7):
  // the folder text after `$HOME` on that line, and nothing else, makes the function answer true. A folder renamed in
  // either place alone turns a row red.
  describe('the tie to the start file’s cache line (T6.12 d8)', () => {
    const cacheLines = repoText('launchers', 'Start HilbertRaum.command')
      .split(/\r?\n/)
      .filter((line) => /^\s*CACHE="\$HOME/.test(line))
    const folder = /^\s*CACHE="\$HOME(\/[^"$]*\/)\$\(basename "\$ZIP" \.zip\)"$/.exec(cacheLines[0] ?? '')?.[1] ?? ''
    const exeUnder = (dir: string): string => `${HOME}${dir}HilbertRaum-0.1.70-mac-arm64.app/${APP}`

    it('the start file holds exactly one CACHE="$HOME… line, and a path built from its folder text is recognized', () => {
      expect(cacheLines).toHaveLength(1)
      expect(folder).toMatch(/^\/.+\/$/)
      expect(isMacCacheCopy(facts({ exePath: exeUnder(folder) }))).toBe(true)
    })

    it('a path under that folder with any one of its names changed is not recognized', () => {
      const names = folder.split('/').filter(Boolean)
      expect(names.length).toBeGreaterThan(0)
      for (const [i, name] of names.entries()) {
        const changed = '/' + names.map((n, j) => (j === i ? `${n}x` : n)).join('/') + '/'
        expect(isMacCacheCopy(facts({ exePath: exeUnder(changed) })), changed).toBe(false)
      }
    })
  })

  // Orchestrator's ruling Q9: only on the macOS CI leg (skipped on Windows and Linux, and on a developer's Mac). It stands
  // in for Electron's answer (`app.getPath('exe')`, measured only by the owner's probe): a copy of this Node binary in a
  // new folder under the real `~/Library/Caches/HilbertRaum/` reports its own path, and the function, given the real
  // `os.homedir()`, recognizes it. It removes only its own folder, and `HilbertRaum` only when it made it and left it empty.
  it.runIf(process.platform === 'darwin' && Boolean(process.env.CI))(
    'stands in for Electron’s answer: a copy of Node run from the real Mac cache reports a path that is recognized (macOS CI only)',
    () => {
      const cacheDir = join(homedir(), 'Library', 'Caches', 'HilbertRaum')
      // Both folders are made inside the `try`, and each is removed only when this row made it (T6.12 review m5).
      let madeCacheDir = false
      let own: string | undefined
      let ran = false
      try {
        if (!existsSync(cacheDir)) {
          mkdirSync(cacheDir)
          madeCacheDir = true
        }
        own = mkdtempSync(join(cacheDir, 'hr-t612-'))
        const bin = join(own, 'node')
        copyFileSync(process.execPath, bin)
        const run = spawnSync(bin, ['-p', 'process.execPath'], { encoding: 'utf8', timeout: hangBudgetMs(20_000) })
        expect(run.status, run.stderr).toBe(0)
        const exePath = run.stdout.trim()
        expect(isMacCacheCopy({ platform: process.platform, driveRoot: undefined, exePath, home: homedir() }), exePath).toBe(true)
        expect(isMacCacheCopy({ platform: process.platform, driveRoot: '/Volumes/KIT', exePath, home: homedir() })).toBe(false)
        ran = true
      } finally {
        // Each clean-up step in its own `try`, so a step that throws skips no other; a clean-up failure is reported only
        // when the row itself passed, so it never replaces the row's own failure (T6.9b lens 3 m5).
        const cleanup: unknown[] = []
        try {
          if (own !== undefined) rmSync(own, { recursive: true, force: true })
        } catch (error) {
          cleanup.push(error)
        }
        try {
          if (madeCacheDir && readdirSync(cacheDir).length === 0) rmdirSync(cacheDir)
        } catch (error) {
          cleanup.push(error)
        }
        if (ran && cleanup.length > 0) throw cleanup[0]
      }
    }
  )
})

describe('resolvePaths', () => {
  // The drive layout (docs/drive-layout.md): the vault's `.enc` is `<dbPath>.enc`, so a database
  // moved out of `workspace/` would move the encrypted workspace with it.
  it('uses the fallback root when no env override is set', () => {
    const root = join(tmpdir(), 'appdata')
    const r = resolvePaths({ fallbackRoot: root })
    expect(r.rootPath).toBe(root)
    expect(r.workspacePath).toBe(join(root, 'workspace'))
    expect(r.modelsPath).toBe(join(root, 'models'))
    expect(r.logsPath).toBe(join(root, 'logs'))
    expect(r.configPath).toBe(join(root, 'config'))
    expect(r.dbPath).toBe(join(root, 'workspace', 'hilbertraum.sqlite'))
    expect(r.isPreparedDrive).toBe(false)
  })

  it('an envRoot (main passes HILBERTRAUM_DRIVE_ROOT) wins over the fallback root', () => {
    const r = resolvePaths({ envRoot: join(tmpdir(), 'drive'), fallbackRoot: join(tmpdir(), 'appdata') })
    expect(r.rootPath).toBe(join(tmpdir(), 'drive'))
  })

  it('detects a prepared drive via config/drive.json', () => {
    const root = tempRoot('drive')
    mkdirSync(join(root, 'config'), { recursive: true })
    writeFileSync(join(root, 'config', 'drive.json'), '{}')
    const r = resolvePaths({ envRoot: root, fallbackRoot: join(tmpdir(), 'appdata') })
    expect(r.isPreparedDrive).toBe(true)
  })

  it('treats a root without the marker as not-prepared', () => {
    const root = tempRoot('plain')
    const r = resolvePaths({ envRoot: root, fallbackRoot: join(tmpdir(), 'appdata') })
    expect(r.isPreparedDrive).toBe(false)
  })
})

// M16 (audit round 4): a buyer who double-clicks the portable .exe / .app directly
// (no launcher → no HILBERTRAUM_DRIVE_ROOT) must still land on the DRIVE workspace.
describe('findPreparedDriveRoot', () => {
  it('finds the marker by walking up from a nested app location', () => {
    const root = tempRoot('exe-drive')
    mkdirSync(join(root, 'config'), { recursive: true })
    writeFileSync(join(root, 'config', 'drive.json'), '{}')
    // macOS-style nesting: <drive>/HilbertRaum.app/Contents/MacOS/
    const deep = join(root, 'HilbertRaum.app', 'Contents', 'MacOS')
    mkdirSync(deep, { recursive: true })
    expect(findPreparedDriveRoot(deep)).toBe(root)
    // The exe directly at the drive root (Windows portable) also resolves.
    expect(findPreparedDriveRoot(root)).toBe(root)
  })

  it('returns null without a marker — an exe in Downloads must not create a workspace there', () => {
    const downloads = tempRoot('downloads')
    expect(findPreparedDriveRoot(downloads)).toBeNull()
    expect(findPreparedDriveRoot(undefined)).toBeNull()
    expect(findPreparedDriveRoot('')).toBeNull()
  })
})

// End-to-end Phase 1 init (without the Electron app object): resolve → create dirs → report
// status. Mirrors what main/index.ts initBackend() does.
describe('workspace initialization', () => {
  it('creates the required directory layout and reports a usable DriveStatus', async () => {
    const root = tempRoot('init')
    const paths = resolvePaths({ envRoot: root, fallbackRoot: root })

    ensureWorkspaceDirs(paths)
    expect(existsSync(paths.workspacePath)).toBe(true)
    expect(existsSync(paths.modelsPath)).toBe(true)
    expect(existsSync(paths.logsPath)).toBe(true)
    expect(existsSync(paths.configPath)).toBe(true)

    const status = await buildDriveStatus(paths)
    expect(status.rootPath).toBe(root)
    expect(status.writable).toBe(true)
    expect(status.platform).toBe(process.platform)
    expect(status.isPreparedDrive).toBe(false)
    // #122 (#860 W1): no saved image history yet reads 0, not "unknown"; then it is the sum of the stored files.
    expect(status.imagesBytes).toBe(0)
    mkdirSync(join(paths.workspacePath, 'images'))
    writeFileSync(join(paths.workspacePath, 'images', 'a.png.enc'), Buffer.alloc(300))
    writeFileSync(join(paths.workspacePath, 'images', 'b.jpg.enc'), Buffer.alloc(45))
    expect((await buildDriveStatus(paths)).imagesBytes).toBe(345)
  })

  // #1024 review M-1: Node's recursive mkdir reports only EACCES, ENOSPC, ENOTDIR and EPERM as they are. Any other
  // refusal of a missing folder (EROFS from a write-protected card or a read-only mount, EIO, EINVAL) it replaces with
  // the ENOENT of the stat it makes next, so the start-failure card showed the general text and "ENOENT" for a
  // lock-switched card. A dangling link at the folder's name masks the same way on every OS (mkdir says EEXIST, the stat
  // ENOENT), so it stands in for the card: the folder's own error must come through.
  it('reports a folder’s own error, never the ENOENT Node’s recursive mkdir masks it with (#1024)', () => {
    const root = tempRoot('init-masked')
    const paths = resolvePaths({ envRoot: root, fallbackRoot: root })
    symlinkSync(join(root, 'nowhere'), paths.workspacePath, process.platform === 'win32' ? 'junction' : 'dir')
    let thrown: unknown
    try {
      ensureWorkspaceDirs(paths)
    } catch (err) {
      thrown = err
    }
    expect(thrown).toMatchObject({ code: 'EEXIST', syscall: 'mkdir' })
  })

  // #1024 CR-3: the mask also hides a refusal several levels up, when the drive root itself and its parent are missing
  // (a launcher pointed at `E:\Kits\HilbertRaum` on a write-protected card with no `Kits` folder). The real error is the
  // one of the highest missing folder, right under the deepest folder that exists; the dangling link stands in for the
  // refusing medium there.
  it('reports the real error of the highest missing folder when the root and its parent are missing (#1024)', () => {
    const base = tempRoot('init-masked-deep')
    symlinkSync(join(base, 'nowhere'), join(base, 'kits'), process.platform === 'win32' ? 'junction' : 'dir')
    const root = join(base, 'kits', 'hilbertraum')
    const paths = resolvePaths({ envRoot: root, fallbackRoot: root })
    let thrown: unknown
    try {
      ensureWorkspaceDirs(paths)
    } catch (err) {
      thrown = err
    }
    expect(thrown).toMatchObject({ code: 'EEXIST', syscall: 'mkdir' })
  })
})

// W-16 (app-update plan; copy deck C10/C11): Diagnostics names the app version a drive's builder recorded in
// `config/drive-release.json`, through F-13's reader (updates/drive-release.ts, whose own golden covers every read
// kind). These rows prove what `buildDriveStatus` makes of it: the record's valid `app_version` as written, on a
// prepared drive only, read again at every call; anything else is null ("not recorded").
describe('buildDriveStatus: the app version recorded on the drive (W-16)', () => {
  /** A prepared drive (`config/drive.json`), with `record` as its `config/drive-release.json` when given. */
  function preparedDrive(label: string, record?: string): ResolvedPaths {
    const root = tempRoot(label)
    mkdirSync(join(root, 'config'), { recursive: true })
    writeFileSync(join(root, 'config', 'drive.json'), '{}')
    if (record !== undefined) writeFileSync(join(root, 'config', 'drive-release.json'), record)
    return resolvePaths({ envRoot: root, fallbackRoot: join(tmpdir(), 'appdata') })
  }

  it('a prepared drive with a record carries its app_version exactly as written', async () => {
    const paths = preparedDrive('release-valid', '{"format":1,"app_version":"1.4.0-rc.1"}')
    expect((await buildDriveStatus(paths)).driveAppVersion).toBe('1.4.0-rc.1')
  })

  it('a prepared drive without a record (every drive built before the record existed) carries null', async () => {
    expect((await buildDriveStatus(preparedDrive('release-absent'))).driveAppVersion).toBeNull()
  })

  it.each([
    ['an app_version that is a number', '{"format":1,"app_version":1}'],
    ['a 0-byte record', ''],
    ['a record that is no JSON object', '[]']
  ])('%s carries null', async (_case, record) => {
    expect((await buildDriveStatus(preparedDrive('release-unusable', record))).driveAppVersion).toBeNull()
  })

  it('reads the record again at every call: a rewritten record shows at the next read', async () => {
    const paths = preparedDrive('release-rewritten', '{"app_version":"1.0.0"}')
    expect((await buildDriveStatus(paths)).driveAppVersion).toBe('1.0.0')
    writeFileSync(join(paths.configPath, 'drive-release.json'), '{"app_version":"1.1.0"}')
    expect((await buildDriveStatus(paths)).driveAppVersion).toBe('1.1.0')
  })

  // A standalone install's root is the app-data folder: a record there is no drive's record (the builders' helper,
  // scripts/lib/write-drive-release.mjs, refuses a root without `config/drive.json`).
  it('a standalone install carries null, even with a valid record in its folder', async () => {
    const root = tempRoot('release-standalone')
    mkdirSync(join(root, 'config'), { recursive: true })
    writeFileSync(join(root, 'config', 'drive-release.json'), '{"format":1,"app_version":"1.4.0"}')
    const paths = resolvePaths({ fallbackRoot: root })
    expect(paths.isPreparedDrive).toBe(false)
    expect((await buildDriveStatus(paths)).driveAppVersion).toBeNull()
  })
})
