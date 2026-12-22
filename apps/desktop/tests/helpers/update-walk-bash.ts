// The packaged update walk's bash side (app-update P11a T11.1b; entry decisions A1, A3, rows 2, 9, 22, 23; plan W-35;
// T11.1b design.md): the means tests/manual/update-walk.test.ts walks A1's rows with on macOS (arm64) and Linux (x64).
// Only W1, K1 and F-E (and part 0's builds) run there, and since app-update T8.3 H1 (the post-update hook on each
// system's own start) and, on macOS, H4-mac (the app skills from the bundle), and since T7.5b GB1 ("Go back" through
// each system's own apply.sh and start), and since P11b T11.6 part 8's ED and EF (the engine update into the pin folder,
// by the download and by the file way) and RN (vAp's own engine install on the runner's own disk: RN-APFS on macOS,
// T11.3l 6.13 on Linux); every other row of the walk is Windows-only and refuses on a bash host by name
// (`bashRowRefusal`).
//
// What it holds:
// - part 0's bash builds (`makeBashBuilds`): walk-build.mjs's `mac-arm64` or `linux-x64` target of vA 0.1.66-e2e, vB
//   0.1.67-e2e, vAp 0.1.65-e2e (P11b T11.6: VAP_YAML_REV's engine pins) and the stub, and two update files (U-B, U-S) of
//   the walk's shape for this system, signed by a key made in this process and never written (the same rule as
//   update-walk.ts's `makeBuilds`), each read back by the trust core; MS-C (round 4): the builds also trust the box part
//   0's public key when the checkout carries it (`multi-key.pub`, `readMultiKey`), and builds.json names it (`multiKey`)
//   or why not (`multi`), so the box's part 0 can sign U-F for this system's vB and vAp (the job uploads them);
// - the starts: SF, the root's start file as a user starts it (Linux: the file itself, by its `#!` line and execute bit,
//   as a double-click or `./start-hilbertraum.sh` does; macOS: `/bin/bash <file>`, while the apply's `open` takes the
//   `.command` as a user's double-click does; T11.1b review S3-8); BX, a bare start with the walk profile and a DevTools
//   port (macOS: the start file's cached binary with HILBERTRAUM_DRIVE_ROOT only; Linux: the root AppImage). BX sets no
//   HILBERTRAUM_MANIFESTS_DIR, which the start file and the apply set, as the Windows BX starts the exe bare (review
//   S3-8). A start's ready line is the app's own `r1-app <os> startup` line plus a window of its main;
// - the native open dialog (the update file, the document), answered through System Events (macOS, osascript) or xdotool
//   under the walk's own Xvfb (Linux), each probed when the part opens;
// - the park (K1's kill point B-2, T11.0 lists/park-bash.md): a `mv` stub in `<run>/park/bin/` (outside every root) that
//   the apply finds first on the PATH the app hands on; armed by `<run>/park/point`, its ready line `<run>/park/parked`,
//   released by `<run>/park/release` or by its parent's death; every other call goes to /bin/mv;
// - the kills: by pid only, of a child this process spawned, a main of a walk build (macOS: its binary in an `-e2e`
//   cache folder; Linux: its APPIMAGE in the run folder, or its program's AppImage mount tied to the root's AppImage by
//   the mount's runtime: `linuxMainTies`), the apply (its lock's owner pid, whose argv names apply.sh) or
//   the park stub; Terminal.app (the macOS apply opens the start file in it) is never touched;
// - the named checks for this system (H, B-2's mid-state, T, CONF-AP), each the list of its problems.
//
// Its bounds (T11.1b review S2-1; these rows run on CI only, where `hangBudgetMs` stops at 45 s): a log line or a ready
// file is waited for the raw `ms` (as the Windows walk's `waitLine`); a start to its main, a window, the DevTools page and
// a child's end for `testBudgetMs(ms)` (as the Windows walk's `follow`); `hangBudgetMs` only for a bound of 10 s or less
// (one `ps`, `xdotool` or `osascript` call); the macOS picker script for 180 s, above its own loops' 120 s. Every message
// names the bound that was in force.
//
// The Linux open dialog (T11.1b fix round 2; walk run 5, where W1's documents dialog stayed 120 s after ctrl+L, the
// typed path and Return, each sent with exit 0, and nothing recorded what it showed): Electron's dialog there is GTK 3's
// own file chooser (no session bus, so no XDG portal) on the walk's Xvfb, with no window manager. The walk tries the
// ways of `LINUX_WAYS` in turn on one dialog, each after the dialog has the focus again, and waits `testBudgetMs(15 s)`
// after each way's last key for the dialog to go. At each stage (the dialog found, focused, after each key, gone or
// stayed, given up) it logs the focused window, the pointer and the visible windows (id, name, geometry) and saves a
// picture of the whole display, `<row>-pick-<n>-<stage>.png`, in the walk's logs folder (ImageMagick's `import`; no
// picture is a logged line, never a failure). Each of those calls is a quick one. The row's pass still rests on what
// the app then lists or stages, never on the keys.
//
// T11.1b fix round 3 (walk run 6): the ways' order follows run 6's pictures (`LINUX_WAYS`); the macOS picker script
// reads the sheet or dialog inside `try` in every loop (run 6's update pick died on one System Events error while the
// sheet closed); and a failed row keeps what its failure left (the processes, the root's drive log and `updates/`, a
// picture of the display) in the logs folder before CLEAN removes its root (`BashRow.keepFailureEvidence`; run 6's W1
// waited 1,200 s for vB's main and kept nothing).
//
// T11.1b fix round 4 (walk run 7): the update worked (the drive log ends `result code=applied`, vB's `startup` and
// `confirmed`) and vB's main ran the 20 minutes, but its /proc environ read as nothing while the walk's own starts'
// read, so W1 never took it. A Linux main is now the root's by its APPIMAGE when its environment holds one, else by its
// program's AppImage FUSE mount (/proc/self/mountinfo), whose source the type-2 runtime names by the AppImage's file name
// alone, tied to the root by the AppImage's runtime process (`linuxMainTies`); `mainOf` logs the first tie of each way
// in a row. The failure evidence names the environ read's error code, or that it read NUL bytes only, and lists the
// AppImage FUSE mounts and the mains each root's AppImage ties. W1's CE-5 reads the runtime's environment when the
// main's reads as nothing (`startEnvironment`).
//
// P11b T11.6 round 4b-3 (cut B; rulings 3 K-O1): part 8's image rows (IMAGE_ROWS: XF-PIN, XF-R5, XF-RM, bash-only) walk
// on a row's own exFAT image (`BashRow.image`, `root({ image })`): made only on a GitHub-hosted runner, in the run's
// images folder under RUNNER_TEMP (`imagePlace`; refused by name on a person's Mac or Linux computer and on a
// self-hosted runner); macOS a sparse `hdiutil` image, Linux `mkfs.exfat` on a sparse file, `losetup` and the kernel's
// own exfat driver through `sudo -n` (`imageArgv`); its mount's type read back (`mountTypeAt`), and anything but
// `exfat` (FUSE's `fuseblk` among them) makes the row NOT WALKED (`driverRefusal`). CLEAN detaches and removes each
// image after the row's apps, checks nothing of it is still attached, and only then removes its file and empty mount
// point. XF-RM's kill (`killGroup`) is the lists' `pkill -9 -x HilbertRaum; pkill -9 -x tar`: SIGKILL to the process
// group of a start this walk spawned, at the picture `momentTrigger` names; `momentHit` reads the picture after it.
//
// Importing this file starts nothing and reads no file.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import * as fs from 'node:fs'
import { homedir, release } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { hangBudgetMs, testBudgetMs } from './hang-budget'
import { REPO_ROOT } from './repo-files'
import { makeBundleSigners } from './update-bundles'
import {
  type AppRun,
  type ApplyingSnapshot,
  type Root,
  type Run,
  type UpdateFacts,
  type WalkBuilt,
  GuardRefusal,
  MULTI_KEY_FILE,
  RUNTIME_YAML,
  START_FILES,
  UPDATE_FILE,
  VA,
  VAP,
  VAP_YAML_REV,
  VAP_YAML_SHA256,
  VB,
  WALK_PACKAGE,
  appWriter,
  applyWriter,
  asarPackageName,
  at,
  buildsDrift,
  committedBytes,
  fileSha,
  findRun,
  freePort,
  keyValues,
  lastResultLines,
  logLines,
  nap,
  newRun,
  Page,
  payloadText,
  readMultiKey,
  redact,
  scrubbedEnv,
  sha256,
  updateFileBytes,
  yamlProblems
} from './update-walk'

export type BashOs = 'darwin' | 'linux'
/** The bash walk's host: macOS on arm64 or Linux on x64 (A1), else null. */
export const BASH_OS: BashOs | null = process.platform === 'darwin' && process.arch === 'arm64' ? 'darwin' : process.platform === 'linux' && process.arch === 'x64' ? 'linux' : null
export const IS_BASH_WALK_HOST = BASH_OS !== null
/** The rows on macOS and Linux: A1's, T8.3's H1 (the post-update hook on each system's own start) and H4-mac, T7.5b's
 *  GB1 ("Go back" on each system's own apply.sh and start), and P11b T11.6 part 8's RN, ED and EF and (round 4b-3) its
 *  image rows; every other row is Windows-only. */
export const BASH_WALK_ROWS = ['W1', 'K1', 'F-E', 'H1', 'H4-mac', 'GB1', 'RN', 'ED', 'EF', 'XF-PIN', 'XF-R5', 'XF-RM'] as const
/** P11b T11.6 round 4b-3 (cut B; rulings 3 K-O1): part 8's rows on an exFAT image of their own, made and removed by the
 *  row on a GitHub-hosted runner only (`imagePlace`): XF-PIN (r2-3, r1-4, CF61-a/b), XF-R5 (T11.3m 7B R5, T11.3l 6.9's
 *  "Install again"), XF-RM (T11.3m 7B's and T11.3l 6.10's kills RM-1a to RM-1d). */
export const IMAGE_ROWS = ['XF-PIN', 'XF-R5', 'XF-RM'] as const
/** Rows of a part that only a bash job walks, outside the test file's PART_ROWS (so the Windows final teardown never waits
 *  for them): T8.3's H4-mac (T8.1's check 4, the app skills on macOS), which the Linux job skips; T11.6's RN (vAp's own
 *  engine install on the runner's own disk: RN-APFS on macOS, T11.3l 6.13 on Linux), whose install the part's ED and EF
 *  then copy (one download a run); round 4b-3's image rows. */
export const BASH_ONLY_ROWS: Readonly<Record<string, readonly string[]>> = { '1': ['H4-mac'], '8': ['RN', ...IMAGE_ROWS] }
export const bashRowRefusal = (name: string): string =>
  `${name} is a Windows-only row of the walk: on macOS and Linux it walks the rows ${BASH_WALK_ROWS.join(', ')} only (P11a A1, app-update T8.3, T7.5b, P11b T11.6)`
export const BASH_UPDATES = ['U-B', 'U-S'] as const
export type BashUpdateId = (typeof BASH_UPDATES)[number]

const MIN = 60_000
/** A bound in whole seconds, for a message: the one in force, never the local value it was widened from (review S2-1). */
const secs = (ms: number): number => Math.round(ms / 1000)
/** One quick program call (`ps`, one `xdotool` or `osascript` question): 10 s, 40 s on CI. */
const callMs = (): number => hangBudgetMs(10_000)
/** The macOS picker script's bound: its own loops add up to 120 s (120 + 80 + 80 + 80 + 120 turns of 0.25 s, each
 *  naming its own failure), plus System Events' answers (review S2-1: at least its own 120 s). */
const PICK_SCRIPT_MS = 180_000
const ROW_NAME = /^[A-Za-z0-9-]{1,16}$/
const RUN_MARKER = 'hr-walk-run.json'

/** A system's root artifact: the names apply.sh (HRA_APP_SUF_*) and the start files look for. */
export const appName = (os: BashOs, version: string): string => (os === 'darwin' ? `HilbertRaum-${version}-mac-arm64.app.zip` : `HilbertRaum-${version}.AppImage`)
export const startFileOf = (os: BashOs): string => (os === 'darwin' ? 'Start HilbertRaum.command' : 'start-hilbertraum.sh')
/** The start files a user runs: executable, as every file on a FAT or exFAT stick reads on macOS and Linux. */
const EXECUTABLE_START = ['Start HilbertRaum.command', 'start-hilbertraum.sh']
/** The walk profile (entry decision row 14): `<the OS's app data>/@hilbertraum/desktop-walk`. */
export function bashWalkProfile(os: BashOs): string {
  const home = homedir()
  if (!home.startsWith('/')) throw new Error('HOME is not an absolute path')
  const data = os === 'darwin' ? join(home, 'Library', 'Application Support') : process.env.XDG_CONFIG_HOME?.startsWith('/') ? process.env.XDG_CONFIG_HOME : join(home, '.config')
  return join(data, ...WALK_PACKAGE.split('/'))
}
/** The macOS start file's unpack folder for a version (`Start HilbertRaum.command`: the zip's name without `.zip`). */
export const macCache = (version: string): string => join(homedir(), 'Library', 'Caches', 'HilbertRaum', `HilbertRaum-${version}-mac-arm64.app`)
export const macBinary = (version: string): string => join(macCache(version), 'HilbertRaum.app', 'Contents', 'MacOS', 'HilbertRaum')

// ---------------------------------------------------------------------------------------------------------------------
// The park stub (K1, B-2)

const shQuote = (text: string): string => `'${text.split("'").join("'\\''")}'`
/** The `mv` stub's text for the park folder `park` (T11.0 lists/park-bash.md, point B-2 `in-mac` / `in-linux`). apply.sh
 *  calls `command mv -f "$1" "$2"`, so the stub's `$2` is the source. */
export function parkStub(park: string): string {
  return [
    '#!/bin/sh',
    "# The update walk's park stub for mv (P11a T11.1b, B-2): parks the apply's in-move of the staged app while armed.",
    `P=${shQuote(park)}`,
    'case "$(/bin/cat "$P/point" 2>/dev/null)/$2" in',
    '  in-mac/*/updates/staging/*/files/HilbertRaum-*-mac-arm64.app.zip) ;;',
    '  in-linux/*/updates/staging/*/files/HilbertRaum-*.AppImage) ;;',
    '  *) exec /bin/mv "$@" ;;',
    'esac',
    'printf \'%s parked at %s: %s\\n\' "$(/bin/date +%T)" "$(/bin/cat "$P/point")" "$2" > "$P/parked.tmp" && /bin/mv -f "$P/parked.tmp" "$P/parked"',
    'until [ -e "$P/release" ]; do',
    '  kill -0 "$PPID" 2>/dev/null || exit 1',
    '  /bin/sleep 1',
    'done',
    '/bin/rm -f "$P/point" "$P/release"',
    'exec /bin/mv "$@"',
    ''
  ].join('\n')
}

// ---------------------------------------------------------------------------------------------------------------------
// The exFAT image (P11b T11.6 round 4b-3, cut B; rulings 3 K-O1; T11.0b draft §4 "Runners")

/** Where a row's image lies: the run's images folder `<real RUNNER_TEMP>/hr-walk-<run>-images`, the image file and its
 *  mount point in it. */
export interface ImagePlace {
  folder: string
  file: string
  mount: string
}
/** The image's size: vAp, vB, U-B's file, previous/, two engines and their archives fit (sparse on both systems: only what
 *  is written takes room on the runner's disk). */
const IMAGE_SIZE_GIB = 4
const IMAGE_LABEL = 'HRWALK'
const IMAGES_FOLDER = /^hr-walk-[0-9a-f]{12}-images$/
const LOOP_DEVICE = /^\/dev\/loop\d+$/
const imageFileName = (os: BashOs, row: string): string => `${row}${os === 'darwin' ? '.sparseimage' : '.img'}`
function imageRefuse(what: string): never {
  throw new GuardRefusal(`guard: ${what}`)
}

/**
 * A row's image place (round 4b-3, the brief's "Runners only"): only on a GitHub-hosted runner (GITHUB_ACTIONS `true`,
 * RUNNER_ENVIRONMENT `github-hosted`, RUNNER_TEMP an absolute folder that is there) that is the bash walk host, and only in
 * the run's own images folder under RUNNER_TEMP. The walk's run folder lies in the OS's temp folder (`realTemp`), which
 * on the runners is not RUNNER_TEMP, so the images get a folder of their own, named for the run. Anything else is refused
 * by name: on a person's Mac or Linux computer (the visits), or a self-hosted runner, no image is made, mounted or
 * removed. Makes nothing; reads only RUNNER_TEMP's real path.
 */
export function imagePlace(o: { os: BashOs | null; env: NodeJS.ProcessEnv; run: string; row: string; realpath?: (path: string) => string }): ImagePlace {
  const os = o.os
  if (os === null) imageRefuse('an exFAT image is made only on the bash walk host (macOS arm64 or Linux x64)')
  const actions = o.env.GITHUB_ACTIONS
  if (actions !== 'true') imageRefuse(`an exFAT image is made only on a GitHub-hosted runner, never on a person\u{2019}s Mac or Linux computer: GITHUB_ACTIONS is ${actions === undefined ? 'unset' : `"${actions}"`}, not true`)
  const hosted = o.env.RUNNER_ENVIRONMENT
  if (hosted !== 'github-hosted') imageRefuse(`an exFAT image is made only on a GitHub-hosted runner: RUNNER_ENVIRONMENT is ${hosted ?? 'unset'}, not github-hosted (a self-hosted runner is someone\u{2019}s computer)`)
  const temp = o.env.RUNNER_TEMP ?? ''
  if (temp === '' || !isAbsolute(temp)) imageRefuse(`RUNNER_TEMP is ${temp === '' ? 'unset' : 'not an absolute path'}`)
  let real = ''
  try {
    real = (o.realpath ?? fs.realpathSync.native)(temp)
  } catch (err) {
    imageRefuse(`RUNNER_TEMP is no folder here (${errorCode(err)})`)
  }
  if (!/^[0-9a-f]{12}$/.test(o.run)) imageRefuse(`no run id: ${o.run}`)
  if (!(IMAGE_ROWS as readonly string[]).includes(o.row)) imageRefuse(`${o.row} is no image row (${IMAGE_ROWS.join(', ')})`)
  const folder = join(real, `hr-walk-${o.run}-images`)
  return { folder, file: join(folder, imageFileName(os, o.row)), mount: join(folder, `${o.row}-mnt`) }
}

/** Why `place` is no image place of `os` (`imagePlace`'s shape: the images folder of a run, an image row's file and its
 *  own mount point in it), or null. */
function placeProblem(os: BashOs, place: ImagePlace): string | null {
  if (!isAbsolute(place.folder) || !IMAGES_FOLDER.test(basename(place.folder))) return `${basename(place.folder)} is no run\u{2019}s images folder`
  const row = IMAGE_ROWS.find((r) => place.file === join(place.folder, imageFileName(os, r)))
  if (row === undefined) return `${basename(place.file)} is no ${os} image of an image row in ${basename(place.folder)}`
  if (place.mount !== join(place.folder, `${row}-mnt`)) return `${basename(place.mount)} is not ${row}\u{2019}s mount point`
  return null
}

/** One step on a row's image. */
export type ImageStep = 'make' | 'attach' | 'mount' | 'detach' | 'force' | 'loop-off' | 'list'
/**
 * The program and arguments of one step on the image at `place` (round 4b-3), refused for a place `imagePlace` would not
 * answer, a device that is no loop device, or a step of the other system. macOS: `hdiutil` (a sparse exFAT image, attached
 * at the mount point as a stick is, no Finder window; detached, then forced). Linux: `mkfs.exfat` on the image file, then
 * through `sudo -n` (never a prompt) `losetup` and `mount -i -t exfat` (`-i`: never a mount.exfat helper, so never FUSE)
 * with a desktop automount's options (udisks2's for exFAT, its 0022 masks written out: the Linux exfat driver refuses a
 * chmod its masks do not allow, so the runner's umask must not decide them); `umount` (then lazy), `losetup -d`; `losetup -j` lists what
 * still holds the file. Pure.
 */
export function imageArgv(os: BashOs, step: ImageStep, place: ImagePlace, o: { device?: string; uid?: number; gid?: number } = {}): string[] {
  const problem = placeProblem(os, place)
  if (problem !== null) imageRefuse(problem)
  const device = (): string => {
    const d = o.device ?? ''
    if (!LOOP_DEVICE.test(d)) imageRefuse(`${d === '' ? 'no device' : d} is no loop device`)
    return d
  }
  const id = (n: number | undefined, what: string): number => {
    if (n === undefined || !Number.isInteger(n) || n < 0) imageRefuse(`no ${what} for the mount`)
    return n
  }
  if (os === 'darwin') {
    switch (step) {
      case 'make':
        return ['hdiutil', 'create', '-size', `${IMAGE_SIZE_GIB}g`, '-fs', 'ExFAT', '-volname', IMAGE_LABEL, '-type', 'SPARSE', place.file]
      case 'attach':
        return ['hdiutil', 'attach', '-noverify', '-noautoopen', '-mountpoint', place.mount, place.file]
      case 'detach':
        return ['hdiutil', 'detach', place.mount]
      case 'force':
        return ['hdiutil', 'detach', '-force', place.mount]
      case 'list':
        return ['hdiutil', 'info']
      default:
        return imageRefuse(`${step} is no macOS step`)
    }
  }
  switch (step) {
    case 'make':
      return ['mkfs.exfat', '-L', IMAGE_LABEL, place.file]
    case 'attach':
      return ['sudo', '-n', 'losetup', '--find', '--show', place.file]
    case 'mount':
      return ['sudo', '-n', 'mount', '-i', '-t', 'exfat', '-o', `uid=${id(o.uid, 'uid')},gid=${id(o.gid, 'gid')},fmask=0022,dmask=0022,iocharset=utf8,errors=remount-ro`, device(), place.mount]
    case 'detach':
      return ['sudo', '-n', 'umount', place.mount]
    case 'force':
      return ['sudo', '-n', 'umount', '-l', place.mount]
    case 'loop-off':
      return ['sudo', '-n', 'losetup', '-d', device()]
    case 'list':
      return ['sudo', '-n', 'losetup', '-j', place.file]
  }
}

/** The file system type of the mount at `point` (the last listed: the one on top), from Linux's /proc/self/mounts
 *  (`<source> <point> <type> <options> 0 0`, a space as `\040`) or macOS's `mount` (`<source> on <point> (<type>, …)`,
 *  the point maybe under /System/Volumes/Data); null when no mount is listed there. Pure. */
export function mountTypeAt(os: BashOs, text: string, point: string): string | null {
  let type: string | null = null
  for (const line of text.split('\n')) {
    if (os === 'linux') {
      const f = line.split(' ')
      if (f.length >= 3 && unescapeMount(f[1]!) === point) type = f[2]!
      continue
    }
    const m = /^\S+ on (.+) \(([^,)]+)[,)]/.exec(line)
    if (m !== null && (m[1] === point || m[1] === `/System/Volumes/Data${point}`)) type = m[2]!
  }
  return type
}
/** Rulings 3 K-O1: why the image rows go back to the visit, or null when the image is mounted as exfat (on Linux the
 *  kernel's own driver; FUSE's exFAT lists as fuseblk). */
export function driverRefusal(os: BashOs, type: string | null): string | null {
  if (type === 'exfat') return null
  if (type === null) return `the image\u{2019}s mount point is not listed as a mount (${os === 'linux' ? '/proc/self/mounts' : 'mount'})`
  if (os === 'darwin') return `the image is mounted as ${type}, not as exfat`
  return `the image is mounted as ${type}, not by the kernel\u{2019}s own exfat driver${type === 'fuseblk' ? ' (fuseblk is FUSE\u{2019}s exFAT)' : ''}`
}

/** A row's image as `BashRow.image` made it: its place, its loop device (Linux), whether it is attached now, its type. */
export interface ExfatImage {
  place: ImagePlace
  device: string | null
  attached: boolean
  type: string
}

/** XF-RM's kill points (T11.3m RM-1a to RM-1d, T11.3l W-a to W-d). */
export type KillPoint = '1a' | '1b' | '1c' | '1d'
/** `<os>`, `<os>.new` and `<os>.old` under `runtime/llama.cpp`: which are there and which hold the install marker. */
export interface EnginePicture {
  os: boolean
  osMarked: boolean
  next: boolean
  nextMarked: boolean
  old: boolean
  oldMarked: boolean
}
const ENGINE_MARKER = '.hilbertraum-runtime.json'
/** The picture under `llamaDir` for `os` (`mac`, `linux`), by existence alone: the watchers' read, a few `stat`s. */
export function enginePicture(llamaDir: string, os: string): EnginePicture {
  const at = (suffix: string, marker = false): boolean => fs.existsSync(marker ? join(llamaDir, `${os}${suffix}`, ENGINE_MARKER) : join(llamaDir, `${os}${suffix}`))
  return { os: at(''), osMarked: at('', true), next: at('.new'), nextMarked: at('.new', true), old: at('.old'), oldMarked: at('.old', true) }
}
/** The lists' watchers: RM-1a a `.new` folder (the unpack writes it; the kill a moment later); RM-1b its marker (before the
 *  first rename); RM-1c a `.old` folder (between the renames); RM-1d a `.old` folder without its marker (its delete,
 *  marker first). Pure. */
export function momentTrigger(point: KillPoint, p: EnginePicture): boolean {
  switch (point) {
    case '1a':
      return p.next
    case '1b':
      return p.nextMarked
    case '1c':
      return p.old
    case '1d':
      return p.old && !p.oldMarked
  }
}
/** T11.3l 6.10 (5) and T11.3m RM-e: the picture a kill at `point` must leave to count as a hit. a: `<os>` and `<os>.new`,
 *  no mark in `.new`; b: `<os>` and `.new`, the mark in both, no `.old`; c: `.new` and `.old`, no `<os>`; d: `<os>` and
 *  `.old`, no mark in `.old`. Any other picture is a miss. Pure. */
export function momentHit(point: KillPoint, p: EnginePicture): boolean {
  switch (point) {
    case '1a':
      return p.os && p.next && !p.nextMarked && !p.old
    case '1b':
      return p.os && p.osMarked && p.next && p.nextMarked && !p.old
    case '1c':
      return !p.os && p.next && p.old
    case '1d':
      return p.os && p.old && !p.oldMarked && !p.next
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Processes

export interface PsEntry {
  pid: number
  ppid: number
  args: string
}
const PS_ARGS = ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'args=']
/** `ps -o pid= -o ppid= -o args=` output as entries (a line that does not read so is left out). */
const psEntries = (out: string): PsEntry[] =>
  out
    .split('\n')
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), args: m[3]! }))
/** Every process: pid, parent and its full argument line (`ps -A -ww`, C locale). */
export function psList(): PsEntry[] {
  const res = spawnSync('ps', PS_ARGS, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, timeout: callMs() })
  return psEntries(String(res.stdout ?? ''))
}
export const alivePid = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}
/** `pid` and every process below it. */
export function treeOf(pid: number, all: readonly PsEntry[] = psList()): number[] {
  const tree = [pid]
  for (let i = 0; i < tree.length; i++) for (const p of all) if (p.ppid === tree[i] && !tree.includes(p.pid)) tree.push(p.pid)
  return tree
}
const isMainArgs = (args: string): boolean => !/\s--type=/.test(args)
/** A main's program name (the AppImage's executable, `productName`). */
const MAIN_PROGRAM = 'HilbertRaum'
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const errorCode = (err: unknown): string => (err as NodeJS.ErrnoException | null)?.code ?? errorText(err)

/** A Linux process's environment read from /proc/<pid>/environ: its entries (`NAME=value` each) and its size, or the
 *  read's error code (EACCES, ENOENT, ...). T11.1b fix round 4: run 7's evidence said "not read (ended, or not
 *  readable)" for an error and for a read of NUL bytes only alike. */
export type EnvironRead = { entries: string[]; bytes: number } | { error: string }
export function readEnviron(pid: number): EnvironRead {
  try {
    const bytes = fs.readFileSync(`/proc/${pid}/environ`)
    return { entries: bytes.toString('latin1').split('\0').filter((e) => e !== ''), bytes: bytes.length }
  } catch (err) {
    return { error: errorCode(err) }
  }
}
/** What an environment read gave, for a log line or the failure evidence. */
function environText(read: EnvironRead): string {
  if ('error' in read) return `its environment was not read (${read.error})`
  if (read.entries.length === 0) return read.bytes === 0 ? 'its environment was read and is empty (0 bytes)' : `its environment was read (${read.bytes} bytes) and holds no NAME=value entry: every byte is NUL`
  return `APPIMAGE=${envValue(read.entries, 'APPIMAGE') ?? '(unset)'} DISPLAY=${envValue(read.entries, 'DISPLAY') ?? '(unset)'} (${read.entries.length} entries, ${read.bytes} bytes)`
}
/** A variable's value among a process's environment entries (`NAME=value` each, as /proc/<pid>/environ holds them): the
 *  first entry of exactly that name, or null. The name is matched with its `=`, so APPIMAGE is never read from
 *  APPIMAGE_EXTRACT_AND_RUN, which every walk start carries when the FUSE check failed. Pure. */
export function envValue(entries: readonly string[], name: string): string | null {
  const entry = entries.find((e) => e.startsWith(`${name}=`))
  return entry === undefined ? null : entry.slice(name.length + 1)
}

/** One mount of a Linux mountinfo: its mount point, type and source, escapes decoded. */
export interface MountEntry {
  point: string
  type: string
  source: string
}
const unescapeMount = (field: string): string => field.replace(/\\([0-7]{3})/g, (_all, octal: string) => String.fromCharCode(parseInt(octal, 8)))
/** /proc/<pid>/mountinfo's lines as mounts. The kernel's line: mount id, parent id, major:minor, root, mount point, mount
 *  options, none or more optional fields, `-`, type, source, super options; a space, tab, newline or backslash inside a
 *  field written \040, \011, \012, \134. A line with no `-` after its sixth field, or none of the two fields after it,
 *  is left out. Pure. */
export function parseMountinfo(text: string): MountEntry[] {
  const mounts: MountEntry[] = []
  for (const line of text.split('\n')) {
    const fields = line.split(' ')
    const dash = fields.indexOf('-', 6)
    if (dash < 0 || fields.length < dash + 3) continue
    mounts.push({ point: unescapeMount(fields[4]!), type: unescapeMount(fields[dash + 1]!), source: unescapeMount(fields[dash + 2]!) })
  }
  return mounts
}
/** An AppImage's FUSE mount: a `fuse` type (the type-2 runtime's `fuse.<the AppImage's file name>`) at a `.mount_`
 *  folder (the runtime's `<TMPDIR>/.mount_<6 letters of the name><6 random>`). */
const isAppImageMount = (m: MountEntry): boolean => /^fuse(\.|$)/.test(m.type) && basename(m.point).startsWith('.mount_')
/** The mounts this process sees (the walk's starts mount in its namespace), or the read's error code. */
function readMounts(): { mounts: MountEntry[]; error: string | null } {
  try {
    return { mounts: parseMountinfo(fs.readFileSync('/proc/self/mountinfo', 'utf8')), error: null }
  } catch (err) {
    return { mounts: [], error: errorCode(err) }
  }
}

/** How the walk tied a main to its root: macOS, the cached binary; Linux, `linuxMainTies`'s three ways. */
export type MainWay = 'binary' | 'APPIMAGE' | 'mount source' | 'runtime'
export interface MainTie {
  pid: number
  way: MainWay
  /** The mount ways: the live processes whose program is the root's AppImage (its runtimes); else empty. */
  runtimes: number[]
  /** The tie in words, for the walk log. */
  how: string
}
const reEscape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Linux: the mains among `all` of the AppImage `image` (T11.1b fix round 4, walk run 7). A main has no `--type=` and its
 *  program is `HilbertRaum`. The ways, in this order:
 *  1. APPIMAGE: the main's environment holds an APPIMAGE, and it decides (another AppImage's: not this one's main);
 *  2. mount source: the environment cannot be read or holds no APPIMAGE (run 7's vB main, which the apply started; its
 *     read gave nothing for 20 minutes, while the walk's own starts read), and the program is `<point>/HilbertRaum` of an
 *     AppImage FUSE mount whose source is `image`;
 *  3. runtime: that mount's source is `image`'s file name alone, as the type-2 runtime (toolset 1.0.3) names it (spike
 *     T1.6 r2-item2: `<root-b>/HilbertRaum-0.0.2.AppImage` mounted from `HilbertRaum-0.0.2.AppImage`), and the
 *     runtimes tie it: every live process whose arguments name a file of that name (at their start or after a `/`, then
 *     a space or their end) has `image` as its program (its arguments `image`, or `image` and the app's switches: run 7's
 *     4065, the mount's daemon, which keeps the AppImage's arguments), there is one at least, and there are no more
 *     mounts of that source than such runtimes, so each mount of that name is one of `image`'s. Another root's runtime of
 *     that name, a mount whose daemon is gone, or any other process that names the file (the apply's last shell while it
 *     execs the AppImage) ties nothing, and `mainOf` asks again.
 *  Pure: `envOf` gives a pid's environment read. */
export function linuxMainTies(image: string, all: readonly PsEntry[], mounts: readonly MountEntry[], envOf: (pid: number) => EnvironRead): MainTie[] {
  const fuse = mounts.filter(isAppImageMount)
  const fileName = basename(image)
  const namesFile = new RegExp(`(^|/)${reEscape(fileName)}( |$)`)
  const ofImage = (args: string): boolean => args === image || args.startsWith(`${image} `)
  const ties: MainTie[] = []
  for (const p of all) {
    if (!isMainArgs(p.args)) continue
    const mount = fuse.find((m) => p.args === `${m.point}/${MAIN_PROGRAM}` || p.args.startsWith(`${m.point}/${MAIN_PROGRAM} `)) ?? null
    if (mount === null && basename(p.args.split(' ')[0]!) !== MAIN_PROGRAM) continue
    const env = envOf(p.pid)
    const appimage = 'entries' in env ? envValue(env.entries, 'APPIMAGE') : null
    if (appimage !== null) {
      if (appimage === image) ties.push({ pid: p.pid, way: 'APPIMAGE', runtimes: [], how: 'its environment\u{2019}s APPIMAGE' })
      continue
    }
    if (mount === null) continue
    const naming = all.filter((q) => namesFile.test(q.args))
    const runtimes = naming.filter((q) => ofImage(q.args)).map((q) => q.pid)
    if (mount.source === image) {
      ties.push({ pid: p.pid, way: 'mount source', runtimes, how: `its program\u{2019}s mount ${mount.point}, whose source is the AppImage (${environText(env)})` })
      continue
    }
    if (mount.source !== fileName) continue
    const sameSource = fuse.filter((m) => m.source === fileName).length
    if (runtimes.length > 0 && runtimes.length === naming.length && sameSource <= runtimes.length) {
      ties.push({ pid: p.pid, way: 'runtime', runtimes, how: `its program\u{2019}s mount ${mount.point} from ${fileName} and the AppImage\u{2019}s runtime ${runtimes.join(', ')} (${environText(env)})` })
    }
  }
  return ties
}

/** The main processes of a walk build of `version` from `root`, each with how it was tied (macOS: the cached binary;
 *  Linux: `linuxMainTies` on this process's mounts and the /proc environs). On macOS `root` is not read: the start file
 *  unpacks every root's app to the one cache folder of its version, so a main of that version is this root's only while
 *  the rows run one after another, as the walk runs them (review S3-11 (b)). */
export function walkMainTies(os: BashOs, root: Root, version: string, all: readonly PsEntry[] = psList()): MainTie[] {
  if (os === 'darwin') {
    const bin = macBinary(version)
    return all.filter((p) => (p.args === bin || p.args.startsWith(`${bin} `)) && isMainArgs(p.args)).map((p) => ({ pid: p.pid, way: 'binary', runtimes: [], how: `its program ${bin}` }))
  }
  return linuxMainTies(at(root, appName(os, version)), all, readMounts().mounts, readEnviron)
}
/** The pids of `walkMainTies`. */
export function walkMains(os: BashOs, root: Root, version: string, all: readonly PsEntry[] = psList()): number[] {
  return walkMainTies(os, root, version, all).map((t) => t.pid)
}

// ---------------------------------------------------------------------------------------------------------------------
// Part 0: the bash builds and the two update files

export interface BashBuild {
  version: string
  /** The root artifact: the macOS app zip or the AppImage. */
  exe: string
  sha256: string
  asar: string
}
export interface BashManifest {
  run: string
  commit: string
  publicKey: string
  os: BashOs
  arch: 'arm64' | 'x64'
  vA: BashBuild
  vB: BashBuild
  stub: BashBuild
  updates: Record<BashUpdateId, UpdateFacts>
  launchers: string
  apply: string
  manifests: string
  /** P11b T11.6: vAp (VAP_YAML_REV's engine pins) and the model manifests its roots get (this checkout's, with that
   *  revision's runtime-sources.yaml). */
  vAp: BashBuild
  manifestsAp: string
  /** MS-C (round 4): the box part 0's public key these builds trust beside their own (`readMultiKey`), or null; the box's
   *  `readMultiInput` takes this system's builds for U-F only when it is the box's key. */
  multiKey: string | null
  /** MS-C: `the box part 0's key trusted`, or MS NOT WALKED's reason. */
  multi: string
}
interface WalkBuildModule {
  makeBuildCopy(o: { repo: string; rev: string; root: string; publicKeys: string[]; name?: string }): Promise<{ dir: string; commit: string; remove(): void }>
  buildWalkApps(o: { repo: string; dir: string; apps: Array<{ version: string; stub?: boolean; yamlRev?: string }>; target: string }): Promise<{ builds: WalkBuilt[] }>
  processesInside(dir: string): Array<{ pid: number; command: string }>
}
type Members = Parameters<typeof payloadText>[2]

/** The members of an update to VB for `os`: this system's app, both apply scripts, the start files and the read-me. */
function bashMembers(os: BashOs, app: string, launchers: string, apply: string): Members {
  const start = (file: string): Buffer => fs.readFileSync(join(launchers, file))
  return [
    { name: appName(os, VB), data: fs.readFileSync(app), group: os, role: 'app', installAs: null },
    { name: 'apply.cmd', data: fs.readFileSync(join(apply, 'apply.cmd')), group: 'win32', role: 'apply', installAs: null },
    { name: 'apply.sh', data: fs.readFileSync(join(apply, 'apply.sh')), group: 'posix', role: 'apply', installAs: null },
    { name: 'start-hilbertraum.cmd', data: start('Start HilbertRaum.cmd'), group: 'win32', role: 'start', installAs: 'Start HilbertRaum.cmd' },
    { name: 'start-hilbertraum.command', data: start('Start HilbertRaum.command'), group: 'darwin', role: 'start', installAs: 'Start HilbertRaum.command' },
    { name: 'start-hilbertraum.sh', data: start('start-hilbertraum.sh'), group: 'linux', role: 'start', installAs: null },
    { name: 'read-me-first.txt', data: start('READ ME FIRST.txt'), group: null, role: 'doc', installAs: 'READ ME FIRST.txt' }
  ]
}

/** Part 0 on a bash host (design.md "Build"): a fresh run folder's builds. */
export async function makeBashBuilds(run: Run, os: BashOs): Promise<BashManifest> {
  if (fs.existsSync(run.builds)) throw new Error('the run folder holds builds already: the bash walk builds in a new run folder')
  const walkBuild = (await import(pathToFileURL(join(REPO_ROOT, 'scripts', 'release', 'walk-build.mjs')).href)) as WalkBuildModule
  const signers = makeBundleSigners()
  const publicKey = signers.test.spki.toString('base64')
  // MS-C (round 4): the box part 0's public key from the walk branch's top level, trusted beside this part 0's own; the
  // builds' own key signs U-B and U-S here, the box's signs U-F there. Its private half is never anywhere but the box's
  // part 0's memory.
  const boxKey = readMultiKey(join(REPO_ROOT, MULTI_KEY_FILE))
  const multiKey = 'key' in boxKey ? boxKey.key : null
  const multi = 'key' in boxKey ? `the box part 0\u{2019}s key trusted (${MULTI_KEY_FILE})` : boxKey.absent
  run.log(`part 0 (MS-C): ${multi}`)
  fs.mkdirSync(run.builds)
  const t0 = Date.now()
  const copy = await walkBuild.makeBuildCopy({ repo: REPO_ROOT, rev: 'HEAD', root: run.dir, publicKeys: multiKey === null ? [publicKey] : [publicKey, multiKey], name: 'copy' })
  run.time('make-build', Date.now() - t0)
  const t1 = Date.now()
  const target = os === 'darwin' ? 'mac-arm64' : 'linux-x64'
  // P11b T11.6: vAp bundles VAP_YAML_REV's engine pins (the checkout must hold that commit: fetch-depth 0, ruling F-1).
  const apps = [{ version: '0.1.66' }, { version: '0.1.67' }, { version: '0.1.65', yamlRev: VAP_YAML_REV }, { version: '0.1.67', stub: true }]
  const built = (await walkBuild.buildWalkApps({ repo: REPO_ROOT, dir: copy.dir, apps, target })).builds
  run.time(`build vA, vB, vAp and the stub (${target})`, Date.now() - t1)
  const head = sha256(committedBytes(copy.commit, RUNTIME_YAML))
  const wrongYaml = yamlProblems(built, head)
  if (wrongYaml.length > 0) throw new Error(`part 0: ${wrongYaml.join('; ')}`)
  run.log(`part 0: the bundled runtime-sources.yaml: vAp ${VAP_YAML_SHA256} (${VAP_YAML_REV}), every other build ${head} (${copy.commit})`)
  const keep = (label: 'vA' | 'vB' | 'vAp' | 'stub', kind: string, version: string): BashBuild => {
    const b = built.find((x) => x.kind === kind && x.version === version)
    if (!b) throw new Error(`walk-build made no ${kind} ${version}`)
    if (basename(b.exe) !== appName(os, version)) throw new Error(`walk-build named ${basename(b.exe)}, not ${appName(os, version)}`)
    const dir = join(run.builds, label)
    fs.mkdirSync(dir)
    const exe = join(dir, basename(b.exe))
    fs.copyFileSync(b.exe, exe, fs.constants.COPYFILE_EXCL)
    const asar = join(dir, 'app.asar')
    fs.copyFileSync(b.asar, asar, fs.constants.COPYFILE_EXCL)
    return { version, exe, sha256: fileSha(exe)!, asar }
  }
  const vA = keep('vA', 'app', VA)
  const vB = keep('vB', 'app', VB)
  const vAp = keep('vAp', 'app', VAP)
  const stub = keep('stub', 'stub', VB)
  const launchers = join(run.builds, 'launchers')
  const apply = join(run.builds, 'apply')
  const manifests = join(run.builds, 'model-manifests')
  const manifestsAp = join(run.builds, 'model-manifests-vAp')
  fs.mkdirSync(launchers)
  fs.mkdirSync(apply)
  for (const name of START_FILES) fs.copyFileSync(join(REPO_ROOT, 'launchers', name), join(launchers, name), fs.constants.COPYFILE_EXCL)
  for (const name of ['apply.cmd', 'apply.sh']) fs.copyFileSync(join(REPO_ROOT, 'launchers', 'apply', name), join(apply, name), fs.constants.COPYFILE_EXCL)
  fs.cpSync(join(REPO_ROOT, 'model-manifests'), manifests, { recursive: true, errorOnExist: true })
  fs.cpSync(manifests, manifestsAp, { recursive: true, errorOnExist: true })
  const apYaml = committedBytes(VAP_YAML_REV, RUNTIME_YAML)
  if (sha256(apYaml) !== VAP_YAML_SHA256) throw new Error(`part 0: ${VAP_YAML_REV}'s runtime-sources.yaml reads ${sha256(apYaml)}, not ${VAP_YAML_SHA256}`)
  fs.writeFileSync(join(manifestsAp, 'runtime-sources.yaml'), apYaml)
  const updatesDir = join(REPO_ROOT, 'apps', 'desktop', 'src', 'main', 'services', 'updates')
  const envelope = (await import(pathToFileURL(join(updatesDir, 'envelope.ts')).href)) as {
    parseKeySet(text: string): { valid: boolean; keys: unknown[] }
    verifyEnvelope(bytes: Buffer, keys: unknown[], running: string): { verified: boolean }
  }
  const payload = (await import(pathToFileURL(join(updatesDir, 'payload.ts')).href)) as { checkPayload(verified: unknown, input: Record<string, unknown>): { accepted: boolean; refusal?: unknown } }
  const version = (await import(pathToFileURL(join(updatesDir, 'version.ts')).href)) as { parseSemver(text: string): unknown }
  const marker = (JSON.parse(fs.readFileSync(join(updatesDir, 'keys.json'), 'utf8')) as { key_set: string }).key_set.split(':')[0]
  const keySet = envelope.parseKeySet(`${marker}:${publicKey}`)
  if (!keySet.valid) throw new Error('the test public key does not read as a key set')
  const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined
  const glibc = os === 'linux' ? (report?.header?.glibcVersionRuntime ?? null) : null
  const issued = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const updates = {} as Record<BashUpdateId, UpdateFacts>
  for (const id of BASH_UPDATES) {
    const members = bashMembers(os, id === 'U-S' ? stub.exe : vB.exe, launchers, apply)
    const { bytes, envelope: member0 } = updateFileBytes(signers, VB, issued, members)
    const verified = envelope.verifyEnvelope(member0, keySet.keys, VA)
    if (verified.verified !== true) throw new Error(`${id}: the trust core does not verify its envelope`)
    const accepted = payload.checkPayload(verified, { runningVersion: version.parseSemver(VA), driveAppVersion: null, rootApps: [], maxVersion: null, now: Date.now(), uiLanguage: 'en', os, osVersion: release(), glibc })
    if (accepted.accepted !== true) throw new Error(`${id}: the trust core refuses its payload for ${os}: ${JSON.stringify(accepted.refusal)}`)
    // P11b T11.6: vAp imports U-B (part 8's ED and EF), so U-B must read as an update for it too.
    if (id === 'U-B') {
      const forAp = payload.checkPayload(envelope.verifyEnvelope(member0, keySet.keys, VAP), { runningVersion: version.parseSemver(VAP), driveAppVersion: null, rootApps: [], maxVersion: null, now: Date.now(), uiLanguage: 'en', os, osVersion: release(), glibc })
      if (forAp.accepted !== true) throw new Error(`U-B: the trust core refuses its payload on ${os} for vAp ${VAP}: ${JSON.stringify(forAp.refusal)}`)
    }
    fs.mkdirSync(join(run.builds, id))
    const file = join(run.builds, id, UPDATE_FILE)
    fs.writeFileSync(file, bytes, { flag: 'wx' })
    updates[id] = { file, sha256: sha256(bytes), size: bytes.length, members: Object.fromEntries(members.map((m) => [m.name, sha256(m.data)])) }
    run.log(`part 0: ${id} for ${os} written, ${bytes.length} bytes, sha256 ${sha256(bytes)}`)
  }
  const bound = testBudgetMs(60_000)
  const until = Date.now() + bound
  while (walkBuild.processesInside(copy.dir).length > 0) {
    if (Date.now() > until) throw new Error(`processes of the build copy still run ${secs(bound)} s after the builds`)
    await nap(500)
  }
  copy.remove()
  const manifest: BashManifest = { run: run.id, commit: copy.commit, publicKey, os, arch: os === 'darwin' ? 'arm64' : 'x64', vA, vB, stub, updates, launchers, apply, manifests, vAp, manifestsAp, multiKey, multi }
  fs.writeFileSync(join(run.builds, 'builds.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' })
  for (const b of [vA, vB, vAp, stub]) if (asarPackageName(b.asar) !== WALK_PACKAGE) throw new Error(`${b.exe}: its app.asar is not ${WALK_PACKAGE}`)
  return manifest
}

// ---------------------------------------------------------------------------------------------------------------------
// The part

// The update picker is always a sheet on the app's window (update-service-deps.ts gives it the sender's window); the
// documents picker is one only while the window has the focus (registerDocsIpc.ts), else a panel of its own, found by
// its title or its dialog subrole. Every read of the sheet or the windows in a loop is inside `try` (T11.1b fix round 3:
// walk run 6's update pick died on "AppleEvent handler failed (-10000)" from the last loop's `exists sheet` while the
// sheet closed); a loop names System Events' last error when a read failed, and one whose every read failed says so.
// A sheet or panel still there 10 s and 20 s after the last Return gets the app to the front and that key once more each
// (hosted run 50949293137: one Return of the file way's update pick was lost, and the app got no file); the answer says
// so, and which program was in front.
const OSASCRIPT_PICK = `on run argv
\tset thePid to (item 1 of argv) as integer
\tset thePath to item 2 of argv
\tset theTitle to item 3 of argv
\ttell application "System Events"
\t\tset p to first process whose unix id is thePid
\t\tset frontmost of p to true
\t\tset found to ""
\t\tset lastError to ""
\t\trepeat 120 times
\t\t\ttry
\t\t\t\tif (count of windows of p) > 0 then
\t\t\t\t\tif exists sheet 1 of window 1 of p then
\t\t\t\t\t\tset found to "sheet"
\t\t\t\t\telse if (count of (windows of p whose name is theTitle)) > 0 or (count of (windows of p whose subrole is "AXDialog")) > 0 then
\t\t\t\t\t\tset found to "panel"
\t\t\t\t\tend if
\t\t\t\tend if
\t\t\ton error errText number errNum
\t\t\t\tset lastError to errText & " (" & errNum & ")"
\t\t\tend try
\t\t\tif found is not "" then exit repeat
\t\t\tdelay 0.25
\t\tend repeat
\t\tif found is "" and lastError is "" then return "no sheet or dialog of the app within 30 s"
\t\tif found is "" then return "no sheet or dialog of the app within 30 s (System Events: " & lastError & ")"
\t\tkeystroke "g" using {command down, shift down}
\t\tset f to missing value
\t\trepeat 80 times
\t\t\ttry
\t\t\t\tset f to value of attribute "AXFocusedUIElement" of p
\t\t\t\tif (role of f) is in {"AXTextField", "AXComboBox"} then exit repeat
\t\t\tend try
\t\t\tset f to missing value
\t\t\tdelay 0.25
\t\tend repeat
\t\tif f is missing value then return "no go-to field within 20 s"
\t\tkeystroke thePath
\t\trepeat 80 times
\t\t\ttry
\t\t\t\tif (value of f) is thePath then exit repeat
\t\t\tend try
\t\t\tdelay 0.25
\t\tend repeat
\t\tkeystroke return
\t\trepeat 80 times
\t\t\ttry
\t\t\t\tif (role of (value of attribute "AXFocusedUIElement" of p)) is not in {"AXTextField", "AXComboBox"} then exit repeat
\t\t\tend try
\t\t\tdelay 0.25
\t\tend repeat
\t\tkeystroke return
\t\tset misses to 0
\t\tset lastError to ""
\t\tset retryNote to ""
\t\trepeat with turn from 1 to 120
\t\t\ttry
\t\t\t\tif found is "sheet" then
\t\t\t\t\tif not (exists sheet 1 of window 1 of p) then return "closed: the sheet is gone" & retryNote
\t\t\t\telse
\t\t\t\t\tif (count of (windows of p whose name is theTitle)) = 0 and (count of (windows of p whose subrole is "AXDialog")) = 0 then return "closed: the dialog is gone" & retryNote
\t\t\t\tend if
\t\t\t\tif turn is 40 or turn is 80 then
\t\t\t\t\tset retryNote to retryNote & " (Return pressed again; in front: " & (name of first process whose frontmost is true) & ")"
\t\t\t\t\tset frontmost of p to true
\t\t\t\t\tkeystroke return
\t\t\t\tend if
\t\t\ton error errText number errNum
\t\t\t\tset misses to misses + 1
\t\t\t\tset lastError to errText & " (" & errNum & ")"
\t\t\tend try
\t\t\tdelay 0.25
\t\tend repeat
\t\tif misses is 120 then return "stayed: the " & found & " was never read in 30 s (System Events: " & lastError & ")"
\t\tif misses > 0 then return "stayed: the " & found & " is still there after 30 s (" & misses & " of 120 reads failed; System Events: " & lastError & ")" & retryNote
\t\treturn "stayed: the " & found & " is still there after 30 s" & retryNote
\tend tell
end run
`

/** One program run to its end within `ms` (the bound in force: the caller widens it, review S2-1): its exit code, its
 *  output (standard output, then standard error), its standard output alone, and the spawn's error code (`ENOENT`: no
 *  such program); a run cut at the bound says so in its output, so the caller's message names it. */
function runBounded(command: string, args: string[], env: NodeJS.ProcessEnv, ms: number): { code: number | null; out: string; stdout: string; error: string | null } {
  const res = spawnSync(command, args, { encoding: 'utf8', env, timeout: ms, killSignal: 'SIGKILL' })
  const stdout = String(res.stdout ?? '')
  const out = `${stdout}${String(res.stderr ?? '')}`.trim()
  const error = (res.error as NodeJS.ErrnoException | undefined)?.code ?? null
  if (error !== 'ETIMEDOUT') return { code: res.status, out, stdout, error }
  return { code: res.status, out: `${out}${out === '' ? '' : ' '}(${basename(command)} did not end within ${secs(ms)} s)`, stdout, error }
}

// ---------------------------------------------------------------------------------------------------------------------
// The Linux open dialog: GTK 3's file chooser (T11.1b fix round 2)

/** One key step of a way: its stage name (in the picture's name) and xdotool's arguments. */
export interface PickKey {
  stage: string
  args: (path: string) => string[]
}
const pressed = (stage: string, keys: string): PickKey => ({ stage, args: () => ['key', '--clearmodifiers', keys] })
/** The path typed 20 ms a character (a few seconds; each key step is bounded at a raw 60 s, far above it). */
const typedPath: PickKey = { stage: 'typed', args: (path) => ['type', '--delay', '20', '--', path] }

/** The ways through GTK 3's file chooser, tried in this order on one dialog. xdotool's keys go through XTEST to the X
 *  focus window, which `windowfocus` sets and `getwindowfocus` reads back; GTK takes key events on its toplevel without
 *  a window manager. The order is walk run 6's pictures' (T11.1b fix round 3): after ctrl+L the location entry held the
 *  whole typed path, the file list still showed the home folder, and Return did nothing (the same picture 60 s later);
 *  alt+Home, ctrl+A, the path and Return the same; ctrl+A, the path and alt+O closed both dialogs (the documents pick
 *  and the update pick). What each way relies on, as GTK 3.24's file chooser binds its keys (gtkfilechooserwidget.c,
 *  gtkfilechooserdialog.c):
 *  1. ctrl+L (`location-toggle-popup`) leaves the recent-files view the chooser opens in and shows and focuses the
 *     location entry; the path typed into it; alt+O, the Open button's mnemonic (`_Open`), which the window takes
 *     before the focused entry and its completion popup see the key. ctrl+L toggles (on an entry that already has the
 *     focus it hides the entry and focuses the file list), so it comes first, on the dialog as it opened.
 *  2. ctrl+A selects the text of the entry way 1 left focused (in the file list: its rows, which the typed entry then
 *     overrides); the path again; alt+O. Run 6's way 3, which closed both dialogs there.
 *  3. and 4., fallbacks only (Return did nothing in run 6): ctrl+L, the path, Return (runs 4 and 5's way: Return
 *     activates the default button, Open); alt+Home (`home-folder`: from the recent-files or search view to the home
 *     folder, where a `/` typed in the file list opens the location entry), ctrl+A, the path, Return. */
export const LINUX_WAYS: ReadonlyArray<{ name: string; keys: readonly PickKey[] }> = [
  { name: 'ctrl+L, the path, alt+O (the Open button)', keys: [pressed('ctrl-l', 'ctrl+l'), typedPath, pressed('alt-o', 'alt+o')] },
  { name: 'ctrl+A, the path, alt+O (the Open button)', keys: [pressed('ctrl-a', 'ctrl+a'), typedPath, pressed('alt-o', 'alt+o')] },
  { name: 'ctrl+L, the path, Return', keys: [pressed('ctrl-l', 'ctrl+l'), typedPath, pressed('return', 'Return')] },
  { name: 'alt+Home, ctrl+A, the path, Return', keys: [pressed('alt-home', 'alt+Home'), pressed('ctrl-a', 'ctrl+a'), typedPath, pressed('return', 'Return')] }
]
/** A pause inside a way (xdotool's own `sleep`): the chooser reads the folder it moved to before the next key. */
const settle: PickKey = { stage: 'settle', args: () => ['sleep', '1.5'] }
/** A click on the file list's first row, which selects it and gives the list the focus. The dialog sits at +0+0 under the
 *  walk's Xvfb, which has no window manager (runs 50772301208 to 50813757774: 1124x822+0+0, the rows at 83 and 106 px
 *  down). */
const firstRow: PickKey = { stage: 'first-row', args: () => ['mousemove', '300', '83', 'click', '1'] }
/** P11b T11.6 (EF on Linux): several files of one folder through GTK 3's chooser (the engine files dialog has
 *  `multiSelections`). Typing the folder into the location entry never got the chooser into it (the runs' pictures):
 *  - 50782042545: the inline completion stays selected after the `/`;
 *  - 50791975487: the completion's list of the folder's names takes the next key (alt+O, Return or a click only close it);
 *  - 50801594004: Return activates nothing on this runner (as `LINUX_WAYS`' run 6 found);
 *  - 50813757774: alt+O on the folder's path closed the dialog with the folder chosen, which the app reads as
 *    `cancelled` (it takes files only).
 *  So the chooser is moved by GTK's own `quick-bookmark` key, alt+1 (the first of GTK's bookmarks, which
 *  `BashRow.gtkBookmark` makes the pick folder before the dialog opens), then the first row clicked (the list's focus),
 *  every row selected (the walk's pick folder holds the plan's archives only) and alt+O. Way 1 selects by ctrl+A, way 2
 *  by shift+End. */
export const LINUX_MANY_WAYS: ReadonlyArray<{ name: string; keys: readonly PickKey[] }> = [
  {
    name: 'alt+1 (GTK bookmark 1, the pick folder), the first row clicked, ctrl+A, alt+O',
    keys: [pressed('alt-1', 'alt+1'), settle, firstRow, pressed('ctrl-a', 'ctrl+a'), pressed('alt-o-files', 'alt+o')]
  },
  {
    name: 'alt+1, the first row clicked, shift+End, alt+O',
    keys: [pressed('alt-1', 'alt+1'), settle, firstRow, pressed('shift-end', 'shift+End'), pressed('alt-o-files', 'alt+o')]
  }
]
/**
 * P11b T11.6 (EF on Linux, walk/p11b-6's finding): where the many-file pick may write GTK 3's bookmarks file, which GTK
 * reads as a file chooser is made: only on a GitHub-hosted Linux runner (GITHUB_ACTIONS `true`, RUNNER_ENVIRONMENT
 * `github-hosted`, the runner's throw-away account), `$XDG_CONFIG_HOME/gtk-3.0/bookmarks` when that is an absolute path,
 * else `<home>/.config/gtk-3.0/bookmarks`. On a person's Linux computer (a visit) or a self-hosted runner the bookmarks are
 * the person's own, so anything else is refused by name. Pure.
 */
export function gtkBookmarksFile(o: { os: BashOs | null; env: NodeJS.ProcessEnv; home: string }): string {
  const refuse = (what: string): never => {
    throw new GuardRefusal(`guard: ${what}`)
  }
  if (o.os !== 'linux') refuse('GTK\u{2019}s bookmarks are written only on the Linux walk host')
  const actions = o.env.GITHUB_ACTIONS
  if (actions !== 'true') refuse(`GTK\u{2019}s bookmarks are written only on a GitHub-hosted runner, never on a person\u{2019}s Linux computer: GITHUB_ACTIONS is ${actions === undefined ? 'unset' : `"${actions}"`}, not true`)
  const hosted = o.env.RUNNER_ENVIRONMENT
  if (hosted !== 'github-hosted') refuse(`GTK\u{2019}s bookmarks are written only on a GitHub-hosted runner: RUNNER_ENVIRONMENT is ${hosted ?? 'unset'}, not github-hosted (a self-hosted runner is someone\u{2019}s computer)`)
  if (!isAbsolute(o.home)) refuse('the home folder is not an absolute path')
  const config = o.env.XDG_CONFIG_HOME
  return join(config !== undefined && isAbsolute(config) ? config : join(o.home, '.config'), 'gtk-3.0', 'bookmarks')
}
/** The visible windows a stage's log line names, at most. */
const MAX_WINDOWS = 16

/** A failed row's evidence (`keepFailureEvidence`): each text at most 200 KiB, each root's `updates/` listing at most
 *  2,000 entries; the processes whose environment it reads: those whose arguments name HilbertRaum or an AppImage (a
 *  main, its helpers, the AppImage runtime, a FUSE mount's or an extracted copy's binary, the apply's last shell). */
const FAILURE_TEXT_MAX = 200 * 1024
const FAILURE_LIST_MAX = 2000
const APP_PROCESS = /HilbertRaum|AppImage|\/\.mount_|appimage_extracted_/

export interface DisplayWindow {
  id: string
  name: string
  /** `<width>x<height>+<x>+<y>`, `?` for a value the answer lacked. */
  geometry: string
}
const SHELL_LINE = /^(WINDOW|X|Y|WIDTH|HEIGHT|SCREEN)=(-?\d+)$/
/** xdotool's answer to `getwindowname <id> getwindowgeometry --shell <id>`, window after window (a name line, then
 *  `WINDOW=`, `X=`, `Y=`, `WIDTH=`, `HEIGHT=`, `SCREEN=` lines): one entry a `WINDOW=` line, named by the line just
 *  before it (`?` when that line is another window's geometry), its geometry from the lines after it. An answer cut
 *  short keeps what it holds. */
export function parseWindowList(out: string): DisplayWindow[] {
  const windows: Array<{ id: string; name: string; values: Map<string, string> }> = []
  let name: string | null = null
  let current: (typeof windows)[number] | null = null
  for (const line of out.split('\n')) {
    const m = SHELL_LINE.exec(line)
    if (m === null) {
      name = line
      current = null
      continue
    }
    if (m[1] === 'WINDOW') {
      current = { id: m[2]!, name: name ?? '?', values: new Map() }
      windows.push(current)
      name = null
      continue
    }
    current?.values.set(m[1]!, m[2]!)
  }
  const value = (w: (typeof windows)[number], key: string): string => w.values.get(key) ?? '?'
  return windows.map((w) => ({ id: w.id, name: w.name, geometry: `${value(w, 'WIDTH')}x${value(w, 'HEIGHT')}+${value(w, 'X')}+${value(w, 'Y')}` }))
}

export class BashWalk {
  readonly spawned = new Map<number, ChildProcess>()
  readonly park: string
  readonly stubBin: string
  display = ''
  extractAndRun = false
  stopped: string | null = null
  /** Linux: why the display's pictures cannot be taken (ImageMagick's `import` missing), once known; null until then. */
  noPictures: string | null = null
  private xvfb: ChildProcess | null = null
  private constructor(
    readonly part: string,
    readonly run: Run,
    readonly os: BashOs
  ) {
    this.park = join(run.dir, 'park')
    this.stubBin = join(this.park, 'bin')
  }

  /** The part's setup: the run (part 0 a new one), the means probed, the display, the park stub, the profile removed. */
  static async open(part: string): Promise<BashWalk> {
    if (BASH_OS === null) throw new Error('the bash walk runs on macOS arm64 or Linux x64 only')
    const run = part === '0' ? newRun('0') : findRun()
    const walk = new BashWalk(part, run, BASH_OS)
    run.log(`part ${part} opens on ${BASH_OS} ${process.arch} (run ${run.id}); the walk log and timing in ${redact(run.logDir)}`)
    if (part === '0') return walk
    const drift = buildsDrift(run)
    if (drift !== null) throw new Error(drift)
    fs.mkdirSync(walk.stubBin, { recursive: true })
    fs.writeFileSync(join(walk.stubBin, 'mv'), parkStub(walk.park), { mode: 0o755 })
    fs.writeFileSync(join(walk.park, 'pick.applescript'), OSASCRIPT_PICK)
    try {
      if (walk.os === 'linux') await walk.startDisplay()
      walk.probeMeans()
      walk.removeProfile('before the part')
      const left = walk.removeCaches('before the part')
      if (left.length > 0) throw new Error(left.join(' | '))
    } catch (err) {
      // The display and every other child of a part that did not open end here: no hook gets a walk to close.
      await walk.close()
      throw err
    }
    return walk
  }

  manifest(): BashManifest {
    return JSON.parse(fs.readFileSync(join(this.run.builds, 'builds.json'), 'utf8')) as BashManifest
  }

  /** Linux: the walk's own Xvfb; its display number on its first output line is the ready line. */
  private async startDisplay(): Promise<void> {
    const child = spawn('Xvfb', ['-displayfd', '1', '-screen', '0', '1280x1024x24', '-nolisten', 'tcp'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    if (child.pid === undefined) throw new Error('Xvfb did not start')
    this.xvfb = child
    this.spawned.set(child.pid, child)
    const bound = testBudgetMs(30_000)
    const display = await new Promise<string>((done, failed) => {
      let text = ''
      const timer = setTimeout(() => failed(new Error(`Xvfb gave no display within ${secs(bound)} s: ${text}`)), bound)
      child.stdout?.on('data', (chunk: Buffer) => {
        text += chunk.toString('latin1')
        const m = /^(\d+)\s*$/m.exec(text)
        if (m) {
          clearTimeout(timer)
          done(`:${m[1]}`)
        }
      })
      child.once('exit', (code) => failed(new Error(`Xvfb ended (${String(code)}) before it gave a display`)))
    })
    this.display = display
    this.run.log(`Xvfb ${child.pid} serves display ${display}`)
  }

  /** The picker and click means, probed before any row: a missing one fails the part by name (design.md). */
  private probeMeans(): void {
    if (this.os === 'darwin') {
      // System Events' first answer on a fresh runner may start the app: a start's bound, not a quick call's.
      const ax = runBounded('osascript', ['-e', 'tell application "System Events" to get UI elements enabled'], process.env, testBudgetMs(30_000))
      this.run.log(`runner fact: System Events accessibility: ${ax.out} (exit ${String(ax.code)})`)
      if (ax.code !== 0 || ax.out !== 'true') throw new Error(`System Events cannot drive the native open dialog here: ${ax.out}`)
      return
    }
    const env = { ...process.env, DISPLAY: this.display }
    const geometry = runBounded('xdotool', ['getdisplaygeometry'], env, callMs())
    this.run.log(`runner fact: xdotool on ${this.display}: ${geometry.out} (exit ${String(geometry.code)})`)
    if (geometry.code !== 0) throw new Error(`xdotool cannot reach the walk's display: ${geometry.out}`)
    const fuse = runBounded('sh', ['-c', 'command -v fusermount3 || command -v fusermount'], process.env, callMs())
    let device = false
    try {
      device = fs.statSync('/dev/fuse').isCharacterDevice()
    } catch {
      device = false
    }
    this.extractAndRun = fuse.code !== 0 || !device
    const userns = runBounded('unshare', ['-Ur', 'true'], process.env, callMs())
    this.run.log(`runner fact: fuse program ${fuse.out || 'none'}, /dev/fuse ${device ? 'a character device' : 'missing'}; unshare -Ur true exit ${String(userns.code)} ${userns.out}`)
    if (this.extractAndRun) this.run.log('the FUSE check failed: every AppImage start gets APPIMAGE_EXTRACT_AND_RUN=1 (design.md)')
  }

  /** The environment of a walk start (SF, BX): the scrubbed one, the display, extract-and-run when the FUSE check
   *  failed, and with `stub` the park stub's folder first on PATH (K1's BX vA, which hands its PATH to the apply). */
  appEnv(extra: Record<string, string> = {}, stub = false): NodeJS.ProcessEnv {
    const env = scrubbedEnv(extra)
    if (this.os === 'linux') env.DISPLAY = this.display
    if (this.extractAndRun) env.APPIMAGE_EXTRACT_AND_RUN = '1'
    if (stub) env.PATH = `${this.stubBin}:${process.env.PATH ?? '/usr/bin:/bin'}`
    return env
  }

  /** The walk profile removed by its full name when no process of a walk build runs (B10, CF-82). */
  removeProfile(when: string): void {
    const profile = bashWalkProfile(this.os)
    if (!fs.existsSync(profile)) return
    const lock = join(profile, 'SingletonLock')
    let holder = ''
    try {
      holder = fs.readlinkSync(lock)
    } catch {
      holder = ''
    }
    const pid = Number(/-(\d+)$/.exec(holder)?.[1] ?? 0)
    if (pid > 0 && alivePid(pid)) throw new Error(`the walk profile is held by process ${pid} (${when})`)
    fs.rmSync(profile, { recursive: true, force: true })
    this.run.log(`the walk profile was removed (${when})`)
  }

  /** macOS: the walk's unpack folders (vA's, vB's and, P11b T11.6, vAp's; and their partial siblings) removed by name
   *  when nothing runs from them. */
  removeCaches(when: string): string[] {
    if (this.os !== 'darwin') return []
    const problems: string[] = []
    const all = psList()
    for (const version of [VA, VB, VAP]) {
      const cache = macCache(version)
      if (all.some((p) => p.args.startsWith(`${cache}/`))) {
        problems.push(`a process still runs from the ${version} unpack folder (${when})`)
        continue
      }
      const parent = dirname(cache)
      if (!fs.existsSync(parent)) continue
      for (const name of fs.readdirSync(parent)) {
        if (name === basename(cache) || (name.startsWith(`${basename(cache)}.partial.`) && /^\d+$/.test(name.slice(basename(cache).length + 9)))) {
          fs.rmSync(join(parent, name), { recursive: true, force: true })
          this.run.log(`the unpack folder ${name} was removed (${when})`)
        }
      }
    }
    return problems
  }

  /** The part's end: every child this process spawned is ended; the display last. */
  async close(): Promise<string[]> {
    const problems = this.removeCaches('at the part\u{2019}s end')
    for (const [pid, child] of this.spawned) {
      if (child === this.xvfb || child.exitCode !== null || child.signalCode !== null) continue
      problems.push(`a child the part started still ran at its end: ${pid}`)
      killTree(pid)
    }
    if (this.xvfb !== null && this.xvfb.exitCode === null && this.xvfb.pid !== undefined) killTree(this.xvfb.pid)
    this.run.log(`part ${this.part} closes${problems.length > 0 ? `: ${problems.join(' | ')}` : ''}`)
    return problems
  }
}

/** SIGKILL of `pid` and every process below it (the caller decided it is the walk's). */
export function killTree(pid: number): void {
  for (const p of treeOf(pid).reverse()) {
    try {
      process.kill(p, 'SIGKILL')
    } catch {
      // gone already
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// A row

export class BashRow {
  readonly started = Date.now()
  readonly roots: Root[] = []
  readonly apps: AppRun[] = []
  readonly notes: string[] = []
  /** Why an image row walked nothing here (`image`'s answer), for its record in the run marker (`RowResult.notWalked`). */
  notWalked: string | undefined
  /** Linux: the row's open dialogs so far (each pick's pictures carry its number). */
  private picks = 0
  /** The ways `mainOf` has tied a main by in this row (each logged the first time). */
  private readonly ways = new Set<MainWay>()
  /** Round 4b-3: the row's exFAT images (`image`), each removed by CLEAN. */
  private readonly images: ExfatImage[] = []
  constructor(
    readonly walk: BashWalk,
    readonly name: string
  ) {
    if (!ROW_NAME.test(name)) throw new Error(`a row name is ${ROW_NAME}`)
    walk.run.log(`row ${name} begins (${walk.os})`)
  }
  get run(): Run {
    return this.walk.run
  }
  get os(): BashOs {
    return this.walk.os
  }
  note(text: string): void {
    this.notes.push(text)
    this.run.log(`${this.name}: ${text}`)
  }
  step(n: number): void {
    this.note(`step ${n} done (${Math.round((Date.now() - this.started) / 1000)} s into the row)`)
  }

  /** A new root (B5): `<run>/<row>`, the vA artifact (P11b T11.6, `exe: 'vAp'`: vAp's, with the model manifests its
   *  roots get), the start files (the bash ones executable), config, manifests. Round 4b-3: on the row's own exFAT image
   *  (`image`), `<mount point>/<row>`, which CLEAN removes with the image. */
  root(opts: { exe?: 'vA' | 'vAp'; image?: ExfatImage } = {}): Root {
    const m = this.walk.manifest()
    const ap = opts.exe === 'vAp'
    const build = ap ? m.vAp : m.vA
    if (opts.image !== undefined && (!this.images.includes(opts.image) || !opts.image.attached)) throw new Error(`${this.name}: a root on an image this row did not attach`)
    const dir = join(opts.image?.place.mount ?? this.run.dir, this.name)
    if (!fs.existsSync(join(this.run.dir, RUN_MARKER))) throw new Error('the run folder lacks its marker')
    fs.mkdirSync(dir)
    const root: Root = { row: this.name, leg: 'A', dir, letter: null, path: dir, runDir: this.run.dir }
    this.roots.push(root)
    const app = at(root, appName(this.os, build.version))
    fs.copyFileSync(build.exe, app, fs.constants.COPYFILE_EXCL)
    if (this.os === 'linux') fs.chmodSync(app, 0o755)
    for (const name of START_FILES) {
      fs.copyFileSync(join(m.launchers, name), at(root, name), fs.constants.COPYFILE_EXCL)
      if (EXECUTABLE_START.includes(name)) fs.chmodSync(at(root, name), 0o755)
    }
    fs.mkdirSync(at(root, 'config'))
    fs.writeFileSync(at(root, 'config', 'drive.json'), '{}')
    fs.writeFileSync(at(root, 'config', 'policy.json'), '{"workspace":{"encryption_required":true}}')
    fs.cpSync(ap ? m.manifestsAp : m.manifests, at(root, 'model-manifests'), { recursive: true, errorOnExist: true })
    fs.mkdirSync(at(root, 'models'))
    this.note(`root made (${this.os}${ap ? `; vAp ${VAP}` : ''}${opts.image === undefined ? '' : '; on the row\u{2019}s exFAT image'})`)
    return root
  }

  // ---- the exFAT image (round 4b-3, cut B; rulings 3 K-O1)

  /** One step on `image` (`imageArgv`), bounded (`testBudgetMs(2 min)`), its command and answer noted. */
  private imageStep(place: ImagePlace, step: ImageStep, o: { device?: string; uid?: number; gid?: number } = {}): ReturnType<typeof runBounded> {
    const [command, ...args] = imageArgv(this.os, step, place, o)
    const res = runBounded(command!, args, process.env, testBudgetMs(2 * MIN))
    this.note(`image ${step}: ${[command, ...args].join(' ')}: exit ${String(res.code)}${res.out === '' ? '' : `: ${res.out.replace(/\s+/g, ' ').slice(0, 300)}`}`)
    return res
  }
  /** The mount type listed at `point` now (Linux: /proc/self/mounts; macOS: `mount`), or null. */
  private mountedAt(point: string): string | null {
    const text = this.os === 'linux' ? fs.readFileSync('/proc/self/mounts', 'utf8') : runBounded('mount', [], process.env, callMs()).stdout
    return mountTypeAt(this.os, text, point)
  }
  /**
   * The row's own exFAT image (round 4b-3): its place (`imagePlace`, refused by name off a GitHub-hosted runner), made
   * (macOS: a sparse `hdiutil` image; Linux: a sparse file and `mkfs.exfat`), attached at its mount point (Linux: a loop
   * device and the kernel's `exfat`, through `sudo -n`), and its mount's type read: answers the image, or why every image
   * row is NOT WALKED here (Linux: no `mkfs.exfat`; a kernel that does not mount exfat; a mount that is not `exfat`, such
   * as FUSE's `fuseblk`). The image is the row's from its first step on, so CLEAN removes whatever was made.
   */
  async image(): Promise<ExfatImage | { notWalked: string }> {
    const place = imagePlace({ os: this.os, env: process.env, run: this.run.id, row: this.name })
    if (this.os === 'linux') {
      const tool = runBounded('sh', ['-c', 'command -v mkfs.exfat'], process.env, callMs())
      this.note(`mkfs.exfat: ${tool.out || 'none'}`)
      if (tool.code !== 0) return { notWalked: 'no mkfs.exfat on this runner (the workflow installs exfatprogs from Ubuntu\u{2019}s own sources only when it is missing, and that install gave none)' }
    }
    fs.mkdirSync(place.folder, { recursive: true })
    if (fs.existsSync(place.file) || fs.existsSync(place.mount)) imageRefuse(`${this.name}\u{2019}s image or mount point is there already`)
    fs.mkdirSync(place.mount)
    const image: ExfatImage = { place, device: null, attached: false, type: '' }
    this.images.push(image)
    if (this.os === 'linux') {
      const fd = fs.openSync(place.file, 'wx')
      try {
        fs.ftruncateSync(fd, IMAGE_SIZE_GIB * 1024 ** 3)
      } finally {
        fs.closeSync(fd)
      }
    }
    const made = this.imageStep(place, 'make')
    if (made.code !== 0) throw new Error(`${this.name}: the exFAT image was not made (${made.out.slice(0, 300) || `exit ${String(made.code)}`})`)
    if (this.os === 'darwin') {
      const attached = this.imageStep(place, 'attach')
      if (attached.code !== 0) throw new Error(`${this.name}: hdiutil did not attach the exFAT image (${attached.out.slice(0, 300) || `exit ${String(attached.code)}`})`)
      image.attached = true
    } else {
      const loop = this.imageStep(place, 'attach')
      const device = loop.stdout.trim()
      if (loop.code !== 0 || !LOOP_DEVICE.test(device)) throw new Error(`${this.name}: losetup gave no loop device (${loop.out.slice(0, 300) || `exit ${String(loop.code)}`})`)
      image.device = device
      const mounted = this.imageStep(place, 'mount', { device, uid: process.getuid?.(), gid: process.getgid?.() })
      if (mounted.code !== 0) return { notWalked: `the kernel did not mount the image as exfat (mount -i -t exfat: ${mounted.out.slice(0, 200) || `exit ${String(mounted.code)}`})` }
      image.attached = true
    }
    const type = this.mountedAt(place.mount)
    const refused = driverRefusal(this.os, type)
    this.run.fact(`part 8 ${this.name} (${this.os}): the exFAT image ${image.device ?? basename(place.file)} is mounted as ${type ?? 'nothing listed'}${refused === null ? (this.os === 'linux' ? ' (the kernel\u{2019}s own exfat driver, not fuseblk)' : '') : `: NOT WALKED, ${refused}`}`)
    if (refused !== null) return { notWalked: refused }
    image.type = type!
    return image
  }
  /** CLEAN's image half (after the row's apps and children are gone): each image unmounted (macOS: detached, then
   *  forced; Linux: `umount`, then lazy) and its loop device freed, then read back: no mount at its point, and `hdiutil
   *  info` or `losetup -j` names its file no more; only then its file and its empty mount point are removed (never a
   *  recursive removal of a mount point). Answers the problems. */
  private dropImages(): string[] {
    const problems: string[] = []
    for (const image of this.images) {
      const { place } = image
      const before = problems.length
      if (image.attached || this.mountedAt(place.mount) !== null) {
        if (this.imageStep(place, 'detach').code !== 0 && this.imageStep(place, 'force').code !== 0) problems.push(`${this.name}\u{2019}s image would not ${this.os === 'darwin' ? 'detach' : 'unmount'}`)
      }
      if (image.device !== null && this.imageStep(place, 'loop-off', { device: image.device }).code !== 0) problems.push(`${this.name}\u{2019}s loop device ${image.device} was not freed`)
      if (this.mountedAt(place.mount) !== null) problems.push(`a mount is still at ${this.name}\u{2019}s mount point`)
      const listed = this.imageStep(place, 'list')
      if (listed.stdout.includes(place.file)) problems.push(`${this.os === 'darwin' ? 'hdiutil info' : 'losetup -j'} still names ${basename(place.file)}`)
      if (problems.length > before) continue
      image.attached = false
      fs.rmSync(place.file, { force: true })
      try {
        fs.rmdirSync(place.mount)
      } catch (err) {
        if (errorCode(err) !== 'ENOENT') problems.push(`${this.name}\u{2019}s mount point was not removed (${errorCode(err)})`)
      }
    }
    if (this.images.length > 0) {
      try {
        fs.rmdirSync(this.images[0]!.place.folder)
      } catch {
        // another row's image is still there (never: one row at a time), or the folder is gone
      }
      this.run.log(`row ${this.name}: its exFAT image${this.images.length > 1 ? 's' : ''} ${problems.length === 0 ? 'detached and removed; nothing left attached' : `NOT removed: ${problems.join(' | ')}`}`)
    }
    return problems
  }

  /** XF-RM's strike (round 4b-3; T11.3m RM-b and T11.3l W-a to W-d: `pkill -9 -x HilbertRaum; pkill -9 -x tar`): SIGKILL
   *  to the process group of a BX start this process spawned (`detached`, so the group is the start's own: its main and
   *  every child, tar among them), at once, with no `ps` first. Refused for any other app. Answers whether its main was
   *  alive to kill. */
  killGroup(app: AppRun): boolean {
    const child = this.walk.spawned.get(app.stubPid)
    if (app.kind !== 'BX' || child === undefined || child.pid !== app.stubPid || !(child.spawnargs[0] ?? '').endsWith(basename(app.exe))) {
      throw new Error(`${this.name}: a group kill of an app this walk did not start bare`)
    }
    const alive = alivePid(app.mainPid)
    try {
      process.kill(-app.stubPid, 'SIGKILL')
    } catch {
      // the group is gone already
    }
    return alive
  }

  logCount(root: Root): number {
    return logLines(root).length
  }
  since(root: Root, offset: number): string[] {
    return logLines(root).slice(offset)
  }
  /** A log line, waited for the raw `ms` (review S2-1: as the Windows walk's `waitLine`; each caller's bound is its own). */
  async waitLine(root: Root, offset: number, match: (line: string) => boolean, ms: number, what: string): Promise<string> {
    const until = Date.now() + ms
    for (;;) {
      const hit = this.since(root, offset).find(match)
      if (hit !== undefined) return hit
      if (Date.now() > until) throw new Error(`${this.name}: no ${what} line within ${secs(ms)} s (after line ${offset})`)
      await nap(250)
    }
  }

  /** A child spawned detached (a group of its own), its output to the run's log folder. */
  private spawnChild(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, label: string): ChildProcess {
    const log = fs.openSync(join(this.run.logDir, `${this.name}-${label}-${Date.now()}.txt`), 'a')
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', log, log], detached: true })
    fs.closeSync(log)
    if (child.pid === undefined) throw new Error(`${label} did not spawn`)
    this.walk.spawned.set(child.pid, child)
    return child
  }

  /** Waits for a main of a walk build of `version` from `root`: the pid, from `among` first when given; `testBudgetMs(ms)`
   *  (a start to its main, review S2-1). Its timeout names the processes whose arguments hold the root's path (T11.1b
   *  fix round 3: run 6's W1 said only "0 main processes"). The first main each way ties in a row is logged with the
   *  tie (T11.1b fix round 4). */
  async mainOf(root: Root, version: string, ms: number, among: number | null = null): Promise<number> {
    const bound = testBudgetMs(ms)
    const until = Date.now() + bound
    for (;;) {
      const all = psList()
      const ties = walkMainTies(this.os, root, version, all)
      const tree = among === null ? null : treeOf(among, all)
      const own = tree === null ? ties : ties.filter((t) => tree.includes(t.pid))
      if (own.length === 1) {
        const tie = own[0]!
        if (!this.ways.has(tie.way)) {
          this.ways.add(tie.way)
          this.note(`the main ${tie.pid} of ${version} is the root\u{2019}s by ${tie.way}: ${tie.how} (each way logged once a row)`)
        }
        return tie.pid
      }
      if (Date.now() > until) {
        const withRoot = all.filter((p) => p.args.includes(root.path)).map((p) => p.pid)
        throw new Error(
          `${this.name}: ${own.length} main processes of ${version} (want 1) after ${secs(bound)} s; ${withRoot.length} process(es) ran with the root\u{2019}s path in their arguments${withRoot.length === 0 ? '' : ` (${withRoot.join(', ')})`}`
        )
      }
      await nap(250)
    }
  }

  /** Whether `pid` shows a window (System Events | xdotool) within `testBudgetMs(ms)` (review S2-1); throws, naming
   *  `what` and the bound, when it does not. */
  async window(pid: number, ms: number, what: string): Promise<void> {
    const bound = testBudgetMs(ms)
    const until = Date.now() + bound
    for (;;) {
      const r =
        this.os === 'darwin'
          ? runBounded('osascript', ['-e', `tell application "System Events" to count windows of (first process whose unix id is ${pid})`], process.env, callMs())
          : runBounded('xdotool', ['search', '--onlyvisible', '--pid', String(pid)], { ...process.env, DISPLAY: this.walk.display }, callMs())
      if (r.code === 0 && (this.os === 'darwin' ? Number(r.out) > 0 : r.out !== '')) return
      if (Date.now() > until) throw new Error(`${this.name}: ${what} showed no window within ${secs(bound)} s (the last answer: ${r.out || `exit ${String(r.code)}`})`)
      await nap(500)
    }
  }

  /** Linux: the main's execution mode and sandbox switch (S-P7-1), logged per start. */
  private linuxFacts(pid: number, what: string): void {
    if (this.os !== 'linux') return
    let exe = '?'
    let argv: string[] = []
    // Each read on its own (T11.1b fix round 4): /proc/<pid>/exe needs the right to trace the process, the arguments
    // do not; a failed read names its error.
    try {
      exe = fs.readlinkSync(`/proc/${pid}/exe`)
    } catch (err) {
      exe = `? (exe not read: ${errorCode(err)})`
    }
    try {
      argv = fs.readFileSync(`/proc/${pid}/cmdline`, 'latin1').split('\0')
    } catch {
      // ended already
    }
    const mode = exe.includes('/.mount_') ? 'FUSE' : exe.includes('appimage_extracted_') ? 'extract-and-run' : `other (${exe})`
    this.note(`${what}: execution mode ${mode}; --no-sandbox ${argv.includes('--no-sandbox') ? 'added' : 'not added'}`)
  }

  /** Linux, CE-5's witness (T11.1b fix round 4): the environment of the AP main `pid` of `version` from `root` when it
   *  holds an entry; else (walk run 7: the vB main the apply started read as nothing) that of the AppImage runtime its tie
   *  names, the process the apply's exec started, whose environment is the one the apply handed on, before the runtime
   *  set APPIMAGE, APPDIR, OWD and ARGV0 for the main. `whose` says which was read, and why not the main's. */
  startEnvironment(root: Root, version: string, pid: number): { whose: string; entries: string[] } {
    const main = readEnviron(pid)
    if ('entries' in main && main.entries.length > 0) return { whose: `main ${pid}`, entries: main.entries }
    const runtimes = walkMainTies(this.os, root, version).find((t) => t.pid === pid)?.runtimes ?? []
    for (const runtime of runtimes) {
      const env = readEnviron(runtime)
      if ('entries' in env && env.entries.length > 0) return { whose: `AppImage runtime ${runtime} (of the main ${pid}: ${environText(main)})`, entries: env.entries }
    }
    return { whose: `main ${pid} (${environText(main)}; ${runtimes.length === 0 ? 'no runtime tied' : `no environment of the runtime ${runtimes.join(', ')} read`})`, entries: [] }
  }

  private appRun(kind: AppRun['kind'], exe: string, child: number, main: number, port: number | null, page: Page | null, t0: number): AppRun {
    const app: AppRun = { kind, exe, stubPid: child, mainPid: main, tree: [main], unpack: '', port, page, windowMs: Date.now() - t0, windowAt: Date.now(), title: '' }
    this.apps.push(app)
    return app
  }

  /** SF: the root's start file started as a user starts it (`startFile`); ready on vA's or vB's startup line and its
   *  window. */
  async sf(root: Root, version: string, ms = 3 * MIN): Promise<AppRun> {
    const offset = this.logCount(root)
    const t0 = Date.now()
    const child = this.startFile(root)
    await this.waitLine(root, offset, (l) => osLine(this.os, l, appWriter, 'startup', `version=${version}`), ms, `startup version=${version}`)
    const main = await this.mainOf(root, version, 60_000)
    await this.window(main, 60_000, `the SF start of ${version}`)
    this.linuxFacts(main, `SF ${version}`)
    this.run.time(`SF ${version} to its window`, Date.now() - t0)
    return this.appRun('SF', at(root, startFileOf(this.os)), child.pid!, main, null, null, t0)
  }

  /** The start file run once (no wait): its child. Linux: the file itself, by its `#!` line and execute bit, as a user's
   *  double-click or `./start-hilbertraum.sh` runs it; macOS: `/bin/bash <file>` (the apply's `open` takes the
   *  `.command` as a user does; review S3-8). */
  startFile(root: Root): ChildProcess {
    const file = at(root, startFileOf(this.os))
    return this.os === 'linux' ? this.spawnChild(file, [], root.path, this.walk.appEnv(), 'sf') : this.spawnChild('/bin/bash', [file], root.path, this.walk.appEnv(), 'sf')
  }

  /** Waits for a child to end within `testBudgetMs(ms)` (a process's life, review S2-1): its exit code. */
  async ended(child: ChildProcess, ms: number, what: string): Promise<number | null> {
    const bound = testBudgetMs(ms)
    const until = Date.now() + bound
    while (child.exitCode === null && child.signalCode === null) {
      if (Date.now() > until) throw new Error(`${this.name}: ${what} did not end within ${secs(bound)} s`)
      await nap(250)
    }
    return child.exitCode
  }

  /** BX: a bare start with the walk profile and a DevTools port; `stub`: the park stub first on its PATH. */
  async bare(root: Root, version: string, opts: { env?: Record<string, string>; stub?: boolean } = {}): Promise<AppRun> {
    const port = await freePort()
    const t0 = Date.now()
    const switches = [`--user-data-dir=${bashWalkProfile(this.os)}`, `--remote-debugging-port=${port}`]
    const env = this.walk.appEnv({ ...(this.os === 'darwin' ? { HILBERTRAUM_DRIVE_ROOT: root.path } : {}), ...(opts.env ?? {}) }, opts.stub === true)
    const exe = this.os === 'darwin' ? macBinary(version) : at(root, appName(this.os, version))
    if (!fs.existsSync(exe)) throw new Error(`${this.name}: no ${redact(exe)} to start (macOS: the start file unpacks it first)`)
    const child = this.spawnChild(exe, switches, root.path, env, `bx-${version}`)
    const main = await this.mainOf(root, version, 2 * MIN, child.pid!)
    const pageMs = testBudgetMs(2 * MIN)
    const page = await Page.connect(port, pageMs).catch((err: unknown) => {
      throw new Error(`${this.name}: BX ${version}: ${err instanceof Error ? err.message : String(err)} within ${secs(pageMs)} s`)
    })
    this.linuxFacts(main, `BX ${version}`)
    this.run.time(`BX ${version} to its page`, Date.now() - t0)
    return this.appRun('BX', exe, child.pid!, main, port, page, t0)
  }

  /** An app this process did not start (the apply's start, AP, or a start file's after its resume or fallback, RS): the
   *  main of `version` from `root` and its window. */
  async ap(root: Root, version: string, ms = 5 * MIN, kind: 'AP' | 'RS' = 'AP'): Promise<AppRun> {
    const t0 = Date.now()
    const main = await this.mainOf(root, version, ms)
    await this.window(main, 2 * MIN, `the ${kind} start of ${version}`)
    this.linuxFacts(main, `${kind} ${version}`)
    return this.appRun(kind, version, main, main, null, null, t0)
  }

  /** A quit: SIGTERM to the main (Electron's own quit), its tree gone within 60 s, else SIGKILL (noted). The 60 s is
   *  raw: its end is a kill and a note, never a failure (review S2-1). */
  async quit(app: AppRun): Promise<void> {
    app.page?.close()
    const t0 = Date.now()
    const tree = treeOf(app.mainPid)
    try {
      process.kill(app.mainPid, 'SIGTERM')
    } catch {
      return
    }
    const until = Date.now() + 60_000
    while (tree.some(alivePid)) {
      if (Date.now() > until) {
        this.note(`the ${app.kind} app ${app.mainPid} did not quit on SIGTERM within 60 s: killed`)
        for (const pid of tree) killTree(pid)
        return
      }
      await nap(250)
    }
    this.run.time(`${app.kind} quit (SIGTERM to gone)`, Date.now() - t0)
  }

  /** The native open dialog of `app` answered with `path` (design.md "Import"): "closed: …" when it went, else what
   *  failed and within which bound (review S2-1). macOS: the picker script within `ms` (raw, above its own 120 s).
   *  Linux: the ways of `LINUX_WAYS` in turn, with the evidence of each stage (T11.1b fix round 2). */
  async pick(app: AppRun, path: string, title: string, ms = PICK_SCRIPT_MS, ways: typeof LINUX_WAYS = LINUX_WAYS): Promise<string> {
    if (this.os === 'darwin') {
      const r = runBounded('osascript', [join(this.walk.park, 'pick.applescript'), String(app.mainPid), path, title], process.env, ms)
      if (r.out.includes('pressed again')) this.note(`the open dialog: ${r.out}`)
      return r.out === '' ? `the picker script said nothing (exit ${String(r.code)})` : r.out
    }
    const n = ++this.picks
    const env = this.displayEnv()
    const search = (): string[] => runBounded('xdotool', ['search', '--onlyvisible', '--name', `^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`], env, callMs()).out.split('\n').filter((l) => /^\d+$/.test(l))
    // The dialog's window coming and going: window waits (testBudgetMs); the focus, a quick one (10 s).
    const windowMs = testBudgetMs(30_000)
    const until = Date.now() + windowMs
    let found = search()
    while (found.length === 0) {
      if (Date.now() > until) {
        this.displayEvidence(n, 'no-window')
        return `no window named "${title}" within ${secs(windowMs)} s (pick ${n}'s picture ${this.name}-pick-${n}-no-window.png)`
      }
      await nap(250)
      found = search()
    }
    const wid = found[0]!
    this.displayEvidence(n, 'found')
    const goneMs = testBudgetMs(15_000)
    const problems: string[] = []
    for (const [i, way] of ways.entries()) {
      const tag = `way${i + 1}`
      this.run.log(`${this.name} pick ${n}: way ${i + 1} (${way.name}) on the dialog ${wid} named "${title}"`)
      const unfocused = await this.focusDialog(wid, env)
      this.displayEvidence(n, `${tag}-focused`)
      if (unfocused !== null) {
        problems.push(`way ${i + 1}: ${unfocused}`)
        continue
      }
      let failed: string | null = null
      for (const k of way.keys) {
        // A key or the typed path: a raw 60 s, far above the few seconds the path takes at 20 ms a character.
        const r = runBounded('xdotool', k.args(path), env, 60_000)
        this.displayEvidence(n, `${tag}-${k.stage}`)
        if (r.code !== 0) {
          failed = `way ${i + 1}: xdotool ${k.args(path)[0]} (${k.stage}) ended ${String(r.code)}: ${r.out}`
          break
        }
      }
      if (failed !== null) {
        problems.push(failed)
        continue
      }
      const goneUntil = Date.now() + goneMs
      let gone = false
      for (;;) {
        if (!search().includes(wid)) {
          gone = true
          break
        }
        if (Date.now() > goneUntil) break
        await nap(250)
      }
      if (gone) {
        this.displayEvidence(n, `${tag}-closed`)
        return `closed: the dialog is gone (way ${i + 1}: ${way.name})`
      }
      this.displayEvidence(n, `${tag}-stayed`)
      problems.push(`way ${i + 1}: the dialog stayed ${secs(goneMs)} s after its last key`)
    }
    this.displayEvidence(n, 'gave-up')
    return `stayed: the dialog ${wid} is still there after ways 1 to ${ways.length} (${problems.join('; ')}); pick ${n}'s pictures ${this.name}-pick-${n}-*.png in the walk's logs folder`
  }

  /** P11b T11.6 (EF): the files of `files` (every one in one folder, which holds them only) through an open dialog with
   *  several selections: one file as `pick`; more on Linux by LINUX_MANY_WAYS on their folder; macOS has one llama.cpp
   *  archive a pin, so more is refused there. */
  async pickMany(app: AppRun, files: readonly string[], title: string): Promise<string> {
    if (files.length === 0) throw new Error(`${this.name}: no file to pick`)
    if (files.length === 1) return this.pick(app, files[0]!, title)
    const folder = dirname(files[0]!)
    if (files.some((f) => dirname(f) !== folder)) throw new Error(`${this.name}: the files of one pick lie in one folder`)
    const listed = fs.readdirSync(folder).sort()
    if (listed.join('/') !== files.map((f) => basename(f)).sort().join('/')) throw new Error(`${this.name}: the pick folder holds ${listed.join(', ')}, not the files only`)
    if (this.os === 'darwin') throw new Error(`${this.name}: macOS picks one engine archive (its pin has one)`)
    return this.pick(app, `${folder}/`, title, PICK_SCRIPT_MS, LINUX_MANY_WAYS)
  }

  /** Linux on a GitHub-hosted runner only (`gtkBookmarksFile` refuses anything else): GTK's bookmarks file holds `folder`
   *  alone, so it is bookmark 1 (alt+1 in the file chooser, `LINUX_MANY_WAYS`), for a dialog made after this call (GTK
   *  reads the file as a chooser is made). Answers the undo, which puts the file back as it was, or removes it. */
  gtkBookmark(folder: string): () => void {
    const file = gtkBookmarksFile({ os: this.os, env: process.env, home: homedir() })
    const before = fs.existsSync(file) ? fs.readFileSync(file) : null
    fs.mkdirSync(dirname(file), { recursive: true })
    fs.writeFileSync(file, `${pathToFileURL(folder).href} ${basename(folder)}\n`)
    this.run.log(`${this.name}: GTK\u{2019}s bookmarks file ${file} holds ${basename(folder)} alone (bookmark 1)${before === null ? ', made new' : `; its ${before.length} bytes kept to put back`}`)
    return () => {
      if (before === null) fs.rmSync(file, { force: true })
      else fs.writeFileSync(file, before)
      this.run.log(`${this.name}: GTK\u{2019}s bookmarks file ${before === null ? 'removed' : 'put back'}`)
    }
  }

  /** Linux: the walk's display for xdotool and import. */
  private displayEnv(): NodeJS.ProcessEnv {
    return { ...process.env, DISPLAY: this.walk.display }
  }

  /** Linux: the dialog focused (`windowfocus`) and read back (`getwindowfocus`) within a quick call's bound (10 s): null,
   *  or what went wrong. */
  private async focusDialog(wid: string, env: NodeJS.ProcessEnv): Promise<string | null> {
    const asked = runBounded('xdotool', ['windowfocus', wid], env, callMs())
    const focusMs = hangBudgetMs(10_000)
    const until = Date.now() + focusMs
    for (;;) {
      const now = runBounded('xdotool', ['getwindowfocus'], env, callMs()).out
      if (now === wid) return null
      if (Date.now() > until) return `the dialog ${wid} never took the focus within ${secs(focusMs)} s (windowfocus exit ${String(asked.code)}${asked.out === '' ? '' : `: ${asked.out}`}; the focus ${now || 'unread'})`
      await nap(250)
    }
  }

  /** Linux, one stage of a pick: the focused window, the pointer and the visible windows (id, name, geometry; at most
   *  MAX_WINDOWS) into the walk log, and a picture of the whole display, `<row>-pick-<n>-<stage>.png`, in the logs
   *  folder. Each call is a quick one (`hangBudgetMs(10 s)`); nothing here fails the row. */
  private displayEvidence(n: number, stage: string): void {
    const env = this.displayEnv()
    const focus = runBounded('xdotool', ['getwindowfocus'], env, callMs()).stdout.trim()
    const visible = runBounded('xdotool', ['search', '--onlyvisible', '--name', '.*'], env, callMs())
      .stdout.split('\n')
      .filter((l) => /^\d+$/.test(l))
    const ids = [...new Set([...(/^\d+$/.test(focus) ? [focus] : []), ...visible])].slice(0, MAX_WINDOWS + 1)
    const answer = ids.length === 0 ? null : runBounded('xdotool', ids.flatMap((id) => ['getwindowname', id, 'getwindowgeometry', '--shell', id]), env, callMs())
    const windows = answer === null ? [] : parseWindowList(answer.stdout)
    const named = (id: string): string => {
      const w = windows.find((x) => x.id === id)
      return w === undefined ? `${id} (unread)` : `${id} ${JSON.stringify(w.name)} ${w.geometry}`
    }
    const pointer = runBounded('xdotool', ['getmouselocation'], env, callMs()).out
    const listed = visible.slice(0, MAX_WINDOWS).map(named).join(', ')
    const more = visible.length > MAX_WINDOWS ? ` and ${visible.length - MAX_WINDOWS} more` : ''
    const cut = answer !== null && answer.code !== 0 ? ` (the window query ended ${String(answer.code)}: ${answer.out.split('\n').pop() ?? ''})` : ''
    this.run.log(
      `${this.name} pick ${n} ${stage}: focus ${/^\d+$/.test(focus) ? named(focus) : `none read (${focus || 'no answer'})`}; pointer ${pointer || 'unread'}; ${visible.length} visible window(s): ${listed || 'none'}${more}${cut}; ${this.picture(`${this.name}-pick-${n}-${stage}.png`, env)}`
    )
  }

  /** Linux: a picture of the whole display (ImageMagick's `import -window root`) as `file` in the logs folder; what was
   *  saved, or why not (the first missing `import` is said once, then each stage says "no picture"). */
  private picture(file: string, env: NodeJS.ProcessEnv): string {
    if (this.walk.noPictures !== null) return 'no picture'
    const path = join(this.run.logDir, file)
    // A picture of this name from an earlier run of the part would read as this stage's.
    fs.rmSync(path, { force: true })
    const r = runBounded('import', ['-silent', '-window', 'root', path], env, callMs())
    let size = 0
    try {
      size = fs.statSync(path).size
    } catch {
      size = 0
    }
    if (size > 0) return `picture ${file} (${size} bytes)`
    if (r.error === 'ENOENT') {
      this.walk.noPictures = "ImageMagick's import is not on this runner"
      return `no picture: ${this.walk.noPictures}; the walk takes none more`
    }
    return `no picture (import exit ${String(r.code)}${r.out === '' ? '' : `: ${r.out.slice(0, 200)}`})`
  }

  // ---- what a failure left (T11.1b fix round 3)

  /** A failed row's evidence, called by the row runner before CLEAN removes the root (walk run 6's W1 on Linux: the
   *  apply's start line 1.3 s after the press, then no main of vB for 1,200 s, and nothing kept). Into the walk's logs
   *  folder, which the failure-only diag upload carries after walk-artifact.mjs checked it:
   *  - `<row>-failure-ps.txt`: every process (pid, parent, arguments); on Linux also the APPIMAGE and DISPLAY of each
   *    process whose arguments name HilbertRaum or an AppImage (its /proc environ; no other variable is written), or
   *    the read's error code, or that it read NUL bytes only; the AppImage FUSE mounts (point, source, type); and the
   *    mains `walkMains` takes for each root and version, with their tie (T11.1b fix round 4);
   *  - `<row>-failure-drive-log.txt`: each root's update.log (`logLines`; a root is the row's own, so every line is
   *    since the row began), its last 200 KiB;
   *  - `<row>-failure-updates.txt`: each root's `updates/` listed with sizes (a link named, never followed), then every
   *    `.log`, `.txt` and `.json` file in it, the first 200 KiB of each;
   *  - Linux: `<row>-failure-display.png`, a picture of the display.
   *  Each program call is a quick one (`hangBudgetMs(10 s)`) and each piece its own `try`: nothing here throws, so the
   *  row's own error stays the row's. The walk's private key is never written (part 0 holds it in memory only), so no
   *  log, list or file here can carry it. */
  keepFailureEvidence(): void {
    const kept: string[] = []
    const piece = (file: string, make: () => string): void => {
      try {
        fs.writeFileSync(join(this.run.logDir, file), redact(make()))
        kept.push(file)
      } catch (err) {
        kept.push(`${file} not written (${errorText(err)})`)
      }
    }
    piece(`${this.name}-failure-ps.txt`, () => this.processEvidence())
    piece(`${this.name}-failure-drive-log.txt`, () => this.driveLogEvidence())
    piece(`${this.name}-failure-updates.txt`, () => this.updatesEvidence())
    if (this.os === 'linux') {
      try {
        kept.push(this.picture(`${this.name}-failure-display.png`, this.displayEnv()))
      } catch (err) {
        kept.push(`no picture of the display (${errorText(err)})`)
      }
    }
    try {
      this.run.log(`${this.name}: what its failure left, kept in the logs folder before CLEAN: ${kept.join('; ')}`)
    } catch {
      // the walk log itself is not writable: the files above are what is left
    }
  }

  private processEvidence(): string {
    const ps = runBounded('ps', PS_ARGS, { ...process.env, LC_ALL: 'C' }, callMs())
    const all = psEntries(ps.stdout)
    const out = [
      `The processes when ${this.name} failed, ${secs(Date.now() - this.started)} s into the row (ps -A -ww: pid, parent, arguments; exit ${String(ps.code)}${ps.error === null ? '' : `, ${ps.error}`}):`,
      ...all.map((p) => `${p.pid} ${p.ppid} ${p.args}`)
    ]
    if (all.length === 0) out.push(`none read: ${ps.out.slice(0, 500) || 'no output'}`)
    if (this.os === 'linux') {
      // T11.1b fix round 4: the read's error code, or what a read gave (run 7 said "not read" for both); then the
      // AppImage FUSE mounts and the mains the walk takes for each root, with their tie.
      out.push('', `Each process whose arguments name HilbertRaum or an AppImage: its APPIMAGE and DISPLAY (/proc/<pid>/environ), or what the read gave. The walk's display is ${this.walk.display}.`)
      for (const root of this.roots) out.push(`The walk takes a main of ${root.row} by its APPIMAGE, else by its program's AppImage FUSE mount: ${at(root, appName(this.os, VA))} (vA) or ${at(root, appName(this.os, VB))} (vB).`)
      const apps = all.filter((p) => APP_PROCESS.test(p.args))
      for (const p of apps) out.push(`${p.pid}: ${environText(readEnviron(p.pid))}`)
      if (apps.length === 0) out.push('none')
      const mi = readMounts()
      const fuse = mi.mounts.filter(isAppImageMount)
      out.push('', `The AppImage FUSE mounts (/proc/self/mountinfo: mount point, source, type)${mi.error === null ? ':' : `: not read (${mi.error})`}`)
      for (const m of fuse) out.push(`${m.point} from ${m.source} (${m.type})`)
      if (mi.error === null && fuse.length === 0) out.push('none')
      out.push('', 'The mains the walk takes for each root and version (walkMains), with their tie:')
      for (const root of this.roots) {
        for (const version of [VA, VB, VAP]) {
          const ties = linuxMainTies(at(root, appName(this.os, version)), all, mi.mounts, readEnviron)
          out.push(`${root.row} ${version}: ${ties.length === 0 ? 'none' : ties.map((t) => `${t.pid} by ${t.way}, ${t.how}`).join('; ')}`)
        }
      }
    }
    return `${out.join('\n')}\n`
  }

  private driveLogEvidence(): string {
    if (this.roots.length === 0) return `${this.name} made no root before it failed\n`
    const out: string[] = []
    for (const root of this.roots) {
      const text = logLines(root).join('\n')
      out.push(
        `The drive log of ${root.row}'s root (${at(root, 'updates', 'update.log')}); the root is the row's own, so every line is since the row began:`,
        text.length > FAILURE_TEXT_MAX ? `(its first ${text.length - FAILURE_TEXT_MAX} bytes left out)\n${text.slice(-FAILURE_TEXT_MAX)}` : text || '(no line)',
        ''
      )
    }
    return `${out.join('\n')}\n`
  }

  private updatesEvidence(): string {
    if (this.roots.length === 0) return `${this.name} made no root before it failed\n`
    const out: string[] = []
    for (const root of this.roots) {
      const top = at(root, 'updates')
      out.push(`${root.row}'s updates/ (${top}): each entry, a file with its size; a link is named, never followed:`)
      const texts: Array<{ rel: string; path: string; size: number }> = []
      let entries = 0
      const list = (folder: string, rel: string): void => {
        let names: string[]
        try {
          names = fs.readdirSync(folder).sort()
        } catch (err) {
          out.push(`${rel || '.'}: not listed (${errorText(err)})`)
          return
        }
        for (const name of names) {
          if (++entries > FAILURE_LIST_MAX) {
            if (entries === FAILURE_LIST_MAX + 1) out.push(`(more than ${FAILURE_LIST_MAX} entries: the rest left out)`)
            return
          }
          const path = join(folder, name)
          const r = rel === '' ? name : `${rel}/${name}`
          try {
            const st = fs.lstatSync(path)
            if (st.isSymbolicLink()) out.push(`${r} -> ${fs.readlinkSync(path)} (a link)`)
            else if (st.isDirectory()) {
              out.push(`${r}/`)
              list(path, r)
            } else if (st.isFile()) {
              out.push(`${r} ${st.size} bytes`)
              if (/\.(log|txt|json)$/i.test(name)) texts.push({ rel: r, path, size: st.size })
            } else out.push(`${r} (no file or folder)`)
          } catch (err) {
            out.push(`${r}: not read (${errorText(err)})`)
          }
        }
      }
      if (fs.existsSync(top)) list(top, '')
      else out.push('(no updates/ folder)')
      for (const t of texts) {
        out.push('', `===== ${t.rel} (${t.size} bytes${t.size > FAILURE_TEXT_MAX ? `; its first ${FAILURE_TEXT_MAX}` : ''})`)
        try {
          const fd = fs.openSync(t.path, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
          try {
            const buf = Buffer.alloc(Math.min(t.size, FAILURE_TEXT_MAX))
            const got = fs.readSync(fd, buf, 0, buf.length, 0)
            out.push(buf.subarray(0, got).toString('utf8'))
          } finally {
            fs.closeSync(fd)
          }
        } catch (err) {
          out.push(`(not read: ${errorText(err)})`)
        }
      }
      out.push('')
    }
    return `${out.join('\n')}\n`
  }

  // ---- the park (B-2)

  arm(): void {
    fs.writeFileSync(join(this.walk.park, 'point'), this.os === 'darwin' ? 'in-mac' : 'in-linux')
    for (const name of ['parked', 'release']) fs.rmSync(join(this.walk.park, name), { force: true })
    this.note('the park stub is armed at B-2 (the in-move)')
  }
  disarm(): void {
    for (const name of ['point', 'parked', 'release', 'parked.tmp']) fs.rmSync(join(this.walk.park, name), { force: true })
  }
  /** The stub's ready file, waited for the raw `ms` (a ready line, review S2-1). */
  async parked(ms: number): Promise<string> {
    const until = Date.now() + ms
    for (;;) {
      try {
        return fs.readFileSync(join(this.walk.park, 'parked'), 'utf8').trim()
      } catch {
        if (Date.now() > until) throw new Error(`${this.name}: the apply never parked at B-2 within ${secs(ms)} s`)
        await nap(100)
      }
    }
  }
  /** The stubs alive (their argv names the walk's stub). */
  stubs(): PsEntry[] {
    const stub = join(this.walk.stubBin, 'mv')
    return psList().filter((p) => p.args.includes(stub))
  }
  /** The apply's pid from its lock (`pid <n>`), checked against its argv (apply.sh), or null. */
  applyPid(root: Root): PsEntry | null {
    let owner = ''
    try {
      owner = fs.readFileSync(at(root, 'updates', 'applying', 'apply.lock.d', 'owner'), 'latin1')
    } catch {
      return null
    }
    const pid = Number(keyValues(owner).get('pid') ?? 0)
    const entry = psList().find((p) => p.pid === pid)
    return entry !== undefined && /(^|\/)(bash|sh)\s+\.\/apply\.sh\b/.test(entry.args) ? entry : null
  }
  /** The apply killed by its pid (SIGKILL), then the parked stub seen to end by itself (its parent died). */
  async killApply(root: Root): Promise<void> {
    const apply = this.applyPid(root)
    if (apply === null) throw new Error(`${this.name}: no apply process owns the lock`)
    this.note(`the apply ${apply.pid}: ${apply.args}`)
    if (this.os === 'linux') {
      let fds: string[] = []
      try {
        fds = fs.readdirSync(`/proc/${apply.pid}/fd`).map((fd) => `${fd}->${fs.readlinkSync(`/proc/${apply.pid}/fd/${fd}`)}`)
      } catch {
        fds = ['unreadable']
      }
      this.note(`the parked apply's descriptors (CE-5, recorded): ${redact(fds.join(', '))}`)
    }
    process.kill(apply.pid, 'SIGKILL')
    // Raw 20 s: the stub polls its parent once a second, and its end here is a kill and a note, never a failure.
    const until = Date.now() + 20_000
    while (alivePid(apply.pid) || this.stubs().length > 0) {
      if (Date.now() > until) {
        const left = this.stubs()
        this.note(`the stub did not end by itself within 20 s: ${left.map((p) => p.pid).join(', ')}; killed`)
        for (const p of left) killTree(p.pid)
        break
      }
      await nap(250)
    }
  }

  /** CLEAN: the row's apps and applies ended, the stub disarmed, the caches (macOS) and the roots removed, then (round
   *  4b-3) the row's exFAT images detached and removed, nothing of theirs left attached. */
  async clean(): Promise<string[]> {
    const problems: string[] = []
    for (const root of this.roots) {
      const apply = this.applyPid(root)
      if (apply !== null) {
        problems.push(`an apply still ran: ${apply.pid}`)
        killTree(apply.pid)
      }
      for (const version of [VA, VB, VAP]) {
        for (const pid of walkMains(this.os, root, version)) {
          this.note(`CLEAN quits ${version}'s main ${pid}`)
          await this.quit({ kind: 'RS', exe: '', stubPid: pid, mainPid: pid, tree: [pid], unpack: '', port: null, page: null, windowMs: 0, windowAt: 0, title: '' })
        }
      }
    }
    for (const p of this.stubs()) {
      problems.push(`a park stub still ran: ${p.pid}`)
      killTree(p.pid)
    }
    this.disarm()
    for (const [pid, child] of this.walk.spawned) {
      if (child.exitCode !== null || child.signalCode !== null) continue
      if (child.spawnargs[0] === 'Xvfb') continue
      if (treeOf(pid).some(alivePid)) {
        this.note(`CLEAN ends the row's child ${pid} (${redact(child.spawnargs.join(' '))})`)
        killTree(pid)
      }
    }
    problems.push(...this.walk.removeCaches(`CLEAN of ${this.name}`))
    for (const root of this.roots) {
      const onImage = this.images.some((i) => i.attached && dirname(root.dir) === i.place.mount)
      if (dirname(root.dir) !== this.run.dir && !onImage) {
        problems.push(`a root outside the run folder and the row\u{2019}s images: ${root.dir}`)
        continue
      }
      fs.rmSync(root.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
    // Round 4b-3: the row's exFAT images go last, once nothing of the row runs on them.
    problems.push(...this.dropImages())
    this.run.log(`row ${this.name}: CLEAN ${problems.length === 0 ? 'done' : problems.join(' | ')}`)
    return problems
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The checks for this system (update-walk.ts's, with the system's names)

/** A log line of `writer` and `event` on `os` (its fields after the event start with `rest`, when given). */
export const osLine = (os: BashOs, line: string, writer: string, event: string, rest = ''): boolean =>
  line.startsWith(`${writer} ${os} ${event}${rest === '' ? '' : ` ${rest}`}`) && new RegExp(`^\\S+ ${os} \\S+( |$)`).test(line)

export interface BashFacts {
  root: Root
  os: BashOs
  offset: number
  mainPid: number
  snap: ApplyingSnapshot | null
  update: UpdateFacts
  fromSha: string
  toSha: string
  /** The root's start files' inode numbers before the press. */
  startInodes: Map<string, bigint | null>
  launchers: string
  /** The version the update goes from: VA unless given (P11b T11.6: VAP, part 8's roots). */
  from?: string
}
export const inodeOf = (path: string): bigint | null => {
  try {
    return fs.statSync(path, { bigint: true }).ino
  } catch {
    return null
  }
}
export const startInodes = (root: Root): Map<string, bigint | null> => new Map(START_FILES.map((n) => [n, inodeOf(at(root, n))]))
const count = (f: BashFacts, lines: string[], writer: string, event: string, rest = ''): number => lines.filter((l) => osLine(f.os, l, writer, event, rest)).length
const rootApps = (f: BashFacts): string[] => (fs.existsSync(f.root.path) ? fs.readdirSync(f.root.path).filter((n) => n === appName(f.os, VA) || n === appName(f.os, VB) || /^HilbertRaum-.*(-mac-arm64\.app\.zip|\.AppImage)$/.test(n)) : [])

export function checkH(f: BashFacts, lines: string[]): string[] {
  const p: string[] = []
  for (const event of ['handoff-spawned', 'handoff-started']) if (count(f, lines, appWriter, event, `version=${VB}`) !== 1) p.push(`H: ${count(f, lines, appWriter, event, `version=${VB}`)} ${event} lines`)
  const bad = lines.filter((l) => new RegExp(`^r1-app ${f.os} handoff-(refused|aborted|no-ack|failed)( |$)`).test(l))
  if (bad.length > 0) p.push(`H: ${bad.join(' / ')}`)
  const s = f.snap
  if (s === null || s.handoff === null) p.push('H: handoff.txt was never seen in updates/applying')
  else {
    const kv = keyValues(s.handoff)
    if (kv.get('version') !== VB || kv.get('pid') !== String(f.mainPid) || kv.get('os') !== f.os) p.push(`H: handoff.txt version/pid/os ${kv.get('version')}/${kv.get('pid')}/${kv.get('os')} (the main ${f.mainPid})`)
    if (s.applySh !== f.update.members['apply.sh']) p.push('H: applying/apply.sh is not the staged member')
    if (!s.names.includes('started')) p.push(`H: applying/started was never seen (seen: ${s.names.join(', ')})`)
  }
  return p
}
/** B-2's mid-state (the in-move parked): vA out, vB not in, journal and unconfirmed.txt there. */
export function checkB2(f: BashFacts, lines: string[]): string[] {
  const p: string[] = []
  const w = applyWriter(VB)
  if (count(f, lines, w, 'moved', `os=${f.os} dir=out version=${f.from ?? VA}`) !== 1) p.push('B-2: no moved dir=out line')
  if (lines.some((l) => osLine(f.os, l, w, 'moved') && l.includes(' dir=in '))) p.push('B-2: a moved dir=in line')
  if (rootApps(f).length > 0) p.push(`B-2: the root holds ${rootApps(f).join(', ')}`)
  if (fileSha(at(f.root, 'updates', 'previous', appName(f.os, f.from ?? VA))) !== f.fromSha) p.push(`B-2: previous/ holds no ${f.from ?? VA}`)
  if (!fs.existsSync(at(f.root, 'updates', 'staging', VB, 'files', appName(f.os, VB)))) p.push('B-2: the staged member is gone')
  if (!fs.existsSync(at(f.root, 'updates', 'applying', 'journal.txt'))) p.push('B-2: no applying/journal.txt')
  let unconfirmed = ''
  try {
    unconfirmed = fs.readFileSync(at(f.root, 'updates', 'unconfirmed.txt'), 'latin1')
  } catch {
    p.push('B-2: no unconfirmed.txt')
  }
  if (unconfirmed !== '' && unconfirmed.trim().split(/\s+/)[0] !== VB) p.push('B-2: unconfirmed.txt does not name vB')
  return p
}
export function checkT(f: BashFacts, lines: string[]): string[] {
  const p: string[] = []
  const w = applyWriter(VB)
  if (fs.existsSync(at(f.root, 'updates', 'applying'))) p.push('T: applying/ is still there')
  const result = lines.findIndex((l) => osLine(f.os, l, w, 'result', 'code=applied'))
  const start = lines.findIndex((l) => osLine(f.os, l, w, 'start', `os=${f.os} version=${VB}`))
  if (result < 0) p.push('T: no result code=applied line')
  if (start < 0 || start < result) p.push('T: no start line after the result')
  if (!lines.some((l) => osLine(f.os, l, w, 'moved') && l.includes(` dir=in version=${VB}`))) p.push('T: no moved dir=in line')
  const replaced = lines.find((l) => osLine(f.os, l, w, 'launchers', 'replaced='))
  if (replaced === undefined || !/ replaced=[1-9]\d* deferred=0( |$)/.test(replaced)) p.push(`T: the launchers line is ${String(replaced)}`)
  const last = lastResultLines(f.root).pop() ?? null
  if (last === null || !/^applied \S+ [0-9A-Za-z]+( |$)/.test(last) || last.split(/\s+/)[1] !== VB) p.push(`T: the last result is ${String(last)}`)
  try {
    const applied = JSON.parse(fs.readFileSync(at(f.root, 'updates', 'applied', `${VB}.json`), 'utf8')) as { from?: Record<string, string> }
    if (applied.from?.[f.os] !== (f.from ?? VA)) p.push(`T: applied/${VB}.json from.${f.os} is ${String(applied.from?.[f.os])}`)
  } catch {
    p.push(`T: no updates/applied/${VB}.json`)
  }
  const apps = rootApps(f)
  if (apps.length !== 1 || apps[0] !== appName(f.os, VB)) p.push(`T: the root apps are ${apps.join(', ') || 'none'}`)
  else if (fileSha(at(f.root, appName(f.os, VB))) !== f.toSha) p.push('T: the root vB is not the payload\u{2019}s')
  if (fileSha(at(f.root, 'updates', 'previous', appName(f.os, f.from ?? VA))) !== f.fromSha) p.push(`T: previous/ holds no ${f.from ?? VA}`)
  // The start files the vB carries replaced the root's (spike 3: the macOS apply opens the new .command): new inodes,
  // the launchers' bytes, the bash ones executable.
  for (const n of START_FILES) {
    if (inodeOf(at(f.root, n)) === f.startInodes.get(n)) p.push(`T: ${n} was not replaced (same inode)`)
    if (fileSha(at(f.root, n)) !== fileSha(join(f.launchers, n))) p.push(`T: ${n} is not the launcher`)
  }
  for (const n of EXECUTABLE_START) {
    try {
      if ((fs.statSync(at(f.root, n)).mode & 0o111) === 0) p.push(`T: ${n} is not executable`)
    } catch {
      p.push(`T: no ${n}`)
    }
  }
  return p
}
export function checkConf(f: BashFacts, lines: string[]): string[] {
  const p: string[] = []
  const confirmed = at(f.root, 'updates', 'confirmed', `${VB}_${f.os}`)
  try {
    if (fs.statSync(confirmed).size !== 0) p.push(`CONF: confirmed/<vB>_${f.os} is not empty`)
  } catch {
    p.push(`CONF: no confirmed/<vB>_${f.os}`)
  }
  if (count(f, lines, appWriter, 'confirmed', `version=${VB}`) !== 1) p.push(`CONF: ${count(f, lines, appWriter, 'confirmed', `version=${VB}`)} confirmed lines`)
  if (fs.existsSync(at(f.root, 'updates', 'unconfirmed.txt'))) p.push('CONF: unconfirmed.txt is still there')
  if (fs.existsSync(at(f.root, 'updates')) && fs.readdirSync(at(f.root, 'updates')).some((n) => /^launch-count/.test(n))) p.push('CONF: a launch-count file is left')
  return p
}
