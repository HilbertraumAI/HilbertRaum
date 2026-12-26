// The packaged update walk's harness (app-update T7.7b; plan W-35 and §5 P7 "the packaged walk"; docs/app-updates.md
// §10.4, §5.3 to §5.7): what tests/manual/update-walk.test.ts runs its rows with. The walk starts real walk builds of
// this checkout (T7.7a's scripts/release/walk-build.mjs: `@hilbertraum/desktop-walk`, a per-run test public key) on
// scratch roots, hands an update over to the real apply script and reads what it did. It runs on Windows x64 only.
//
// What it holds:
// - the run folder `%TEMP%\hr-walk-<12 hex>\` (its marker `hr-walk-run.json`) with `builds\`, part 0's output: vA
//   0.1.66-e2e, vB 0.1.67-e2e, vAp 0.1.65-e2e (P11b T11.6) and the stub 0.1.67-e2e, their app.asar files, the start
//   files and apply scripts they were made with, the mutants' apply.cmd, and the seven signed update files (U-B, U-S,
//   U-N, U-M1 to U-M4; U-F too under MS-C). The private key is made in part 0's process, signs the files there and is
//   never written: parts 1 to 3 use the files only;
// - the guards (B5, B6, B10): a root is a new, empty folder inside a marked run folder under the OS temp folder or the
//   stick's walk folder; D: is refused, and F: outside the TF walk folder (below); a `subst` letter is checked against its folder before it is used and
//   removed at the row's end; a delete resolves its path to a marked run folder first; a kill is by process id only, of
//   a process the walk started, one running from the row's root or a recorded per-start unpack folder of a walk build
//   (`<run>\t\ns*.tmp\`, #1043's fix: each start of the portable stub unpacks into a folder of its own), or the
//   apply's cmd.exe by the Q2 rule (its command line, its parent and its creation time); the walk profile
//   `%APPDATA%\@hilbertraum\desktop-walk` is the only profile the walk names, removed by its full name when nothing holds
//   it. The user's own profile folder is never opened;
// - the means: a PowerShell server (one process per part: the process list, Win32 windows and native dialogs, UI
//   Automation, the clipboard), file holders (a PowerShell process that holds one file with the sharing a row names and
//   prints READY), DevTools over loopback for a bare start's window, and the update.log reader;
// - the named checks of the row plan (H, J1, J2, J3, J4s, T, CONF-AP, CONF-BX): each answers the list of its problems,
//   empty when it holds, so the control row can require every one of them to fail on a root no update ever touched;
// - P11a T11.8 (the restart's timing, part 5; T11.8 design.md §1.1 HF and §2): the timing legs TF (`<letter>:\HR-P7\T11.8`,
//   a stick on USB 2, checked by usb-port-speed.ps1 before every root, Q11) and TE (`<letter>:\HR-P11a\T11.8`, USB 3),
//   the only F: folder the guards let through; the last part (Q12) and a root kept past its row for it; the Restart
//   Manager guard (no query on a path under `updates\applying\`); the unlock by UI Automation in a window with no
//   DevTools (C8); HF's host facts (`host-facts.txt`); the generated texts of the large workspace; the rounding (Q2);
// - P11a T11.8 part 4 (design.md §1.1 and §1.2 as ruled): leg U, the run folder's folder `U` through its loopback
//   spelling `\\localhost\<letter>$\…` (Q8: a marker written through it first; the guards judge the local folder it maps
//   to, `uncLocal`); the race means (`HrWalkRace`: a spin on paths by GetFileAttributesW, which keeps no handle and asks
//   no Restart Manager, and at the moment one holds a kill by TerminateProcess through a handle opened at arming, only of
//   a process the kill rules let the row end, only while it is the process created then); a window minimized;
// - P11a T11.8 C4, parts 6 and 7 (the engine rows; design.md §1.3 and §1.4 as ruled, brief-impl-3's changes): leg P, the
//   pull stick's walk folder `<letter>:\HR-P11a\T11.8` (`pullParent`: never C:, D: or E:, a removable drive whose disk
//   holds that one partition and whose top level holds only `HR-P11a` and `System Volume Information`; its bus
//   recorded on every root by usb-port-speed.ps1, never refused), and leg V, R7-W's virtual disk (its label read before
//   the first write); holds armed now and taken at a moment (`holdWhen`); the engine
//   install's tar.exe under a recorded main in the kill rules (a race kill of the main leaves it running); a kill without
//   `/T` (R4); the owner's steps (a console window of the walk's own that shows the step and beeps, a bounded wait, no
//   click while it waits);
// - P11b T11.6 (design.md §2 to §4 as ruled, rounds 1 and 2): the fourth app vAp 0.1.65-e2e, which bundles b9849's engine
//   pins (`defe725b^`), each build's bundled yaml checked by its sha256; `HR-P11b\T11.6` in the three folder lists
//   (T6-O1); a stalled BX or SF start retried once (#1107), an AP stall labelled; the engine archives for the file way,
//   fetched once per run from github.com/ggml-org only, each checked against the pinning yaml and logged (C39, C41); the
//   app's network switch set through `window.api` and read back; a watch of the engine folders' work names; MS-C
//   (T6-O4): only the public half of part 0's test key written (`multi-key.pub`), a bounded wait for the other systems'
//   builds, U-F signed in part 0's memory; the WSL start of a root copied to the run folder on C: and compared with the
//   root it was copied from before it starts (W3), only its own process group ended;
// - P11b T11.0b (the visit kit, A2): on request (KIT_VARIABLE, part 8 only) two roots kept for the travel stick in the
//   stick's walk run folder, each with its tree's digest in the run's facts and in the folder's record (`kitKeep`), never
//   deleted by the walk.
//
// Importing this file starts nothing, reads no file and runs no PowerShell: a part's hooks do that.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey, randomBytes } from 'node:crypto'
import * as fs from 'node:fs'
import { createServer } from 'node:net'
import { release, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { rootApps, rootSystems, type DriveSystem } from '../../src/main/services/updates/drive-release'
import { de } from '../../src/shared/i18n/de'
import { en } from '../../src/shared/i18n/en'
import { validateRuntimeSources, type RuntimeOs } from '../../src/shared/runtime-sources'
import { fileIdOrNull, substFree, substRemove } from './apply-harness'
import { makeUstarFile, ustarMember } from './archives'
import { hangBudgetMs, testBudgetMs } from './hang-budget'
import { envelopeBytes, makeBundleSigners, type BundleSigner } from './update-bundles'
import { REPO_ROOT } from './repo-files'

// ---------------------------------------------------------------------------------------------------------------------
// Names

export const WALK_VARIABLE = 'HILBERTRAUM_UPDATE_WALK'
export const PART_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_PART'
/** Parts 1 to 3: the run whose builds they use (12 hex); unset, the one run folder under the temp folder with builds. */
export const RUN_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_RUN'
/** Debugging one row: `<row>:<step>` ends that row after the step, with its clean-up (the row is then `stopped`, never a
 *  pass, F7; a part run with it set does not fail on its stopped rows, T11.R M1). */
export const UNTIL_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_UNTIL'
/** Part 3: the stick's walk folder, one of STICK_FOLDERS (`<letter>:\HR-P7\T7.7b`, `<letter>:\HR-P8\T8.3`,
 *  `<letter>:\HR-P8\T7.5b`, `<letter>:\HR-P11b\T11.6`); never C:, D: or F:. */
export const STICK_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_STICK'
/** Part 3's walk folders below a stick's root: T7.7b's, T8.3's (H5-E; app-update P8, brief-step2: E: only there),
 *  T7.5b's (app-update P8 T7.5b step 2, "Go back": its re-run of part 3's stick rows; E: only there) and T11.6's
 *  (app-update P11b, rulings T6-O1: the walk's folder for every later run, in the three folder lists). */
export const STICK_FOLDERS = ['HR-P7\\T7.7b', 'HR-P8\\T8.3', 'HR-P8\\T7.5b', 'HR-P11b\\T11.6'] as const
/** P11b T11.6 (rulings T6-O1): the walk folder every later run may use, beside P11a's `HR-P11a\T11.8`, in the three folder
 *  lists (STICK_FOLDERS, leg TE's `timingParent`, part 7's `pullParent`). */
export const P11B_FOLDER = 'HR-P11b\\T11.6'
/** Part 5 (P11a T11.8, the restart's timing): leg TF's walk folder `<letter>:\HR-P7\T11.8`, a stick on USB 2; never C:
 *  or D:. The only F: folder the walk may touch. */
export const TIMING_F_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_TIMING_F'
/** Part 5: leg TE's walk folder `<letter>:\HR-P11a\T11.8` or (P11b T11.6) `<letter>:\HR-P11b\T11.6`, a stick on USB 3
 *  (rulings Q3); never C: or D:. */
export const TIMING_E_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_TIMING_E'
/** Q11: the path of usb-port-speed.ps1, run before every TF root and every TF run, and the hub port its stick is on. */
export const USB_SCRIPT_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_USB_SCRIPT'
export const USB_PORT_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_USB_PORT'
/** Q12: the walk's last part, 3 to 7 (default 3, as CI walks): its end runs the final teardown; a root a later part
 *  needs is kept past its row while the last part is later (T11.8's TF root, for part 7). */
export const LAST_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_LAST'
/** Part 5: the model file copied onto each timing root (design §2.3), read only: `qwen3-4b-instruct-q4.gguf`. */
export const MODEL_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_MODEL'
/** Part 7 (C4, brief-impl-3 change 1): the pull stick's walk folder `<letter>:\HR-P11a\T11.8` or (P11b T11.6)
 *  `<letter>:\HR-P11b\T11.6` (`pullParent`): never C:, D: or E:, a removable drive whose disk holds that one partition
 *  (T11.R S3-9) and whose top level holds only the walk's `HR-P11a` and `HR-P11b` and `System Volume Information`. */
export const PULL_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_PULL'
/** Part 6, RM-1a's true update (split-t85c §1 "Update job"): an older engine's install folder (`…\runtime\llama.cpp\win`,
 *  b9849 on this box's D:), copied onto the root, read only. */
export const OLD_ENGINE_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_OLD_ENGINE'
/** Δ61-16 (parts 6 and 7), each read only and optional: a knowledge pack (`.zim`) to serve and manage, and a folder
 *  holding the speech model's two files (`ggml-small.bin`, `ggml-silero-v5.1.2.bin`: `models\transcriber\`'s) for a first
 *  dictation. Unset: that half is written as not walked. */
export const ZIM_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_ZIM'
export const SPEECH_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_SPEECH'
/** Part 7, R7-W (rulings A11): the virtual disk's walk folder `<letter>:\HR-P11a\T11.8` once the owner's first admin
 *  prompt attached it (`vhdParent`); never C:, D:, E: or the pull stick's letter. */
export const VHD_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_VHD'
/** Part 7, Q14: the letter (`H:`) the owner's PC D stick gets on this box; the walk only watches the owner start it. */
export const PCD_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_PCD'
/** P11b T11.6, MS-C (rulings T6-O4): `1` makes part 0 write the public half of its test key to `<run>\multi-key.pub`
 *  and, after the seven files, wait (bounded) for the other systems' builds in `<run>\multi-in\` to sign U-F. */
export const MULTI_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_MULTI'
/** P11b T11.6 round 4b-1 (rulings 3 K-O6): whether the owner's Norton exception for the walk's folders was in place for
 *  this run, `in` or `out`, as the owner states it (`avException`); each PF, TC-E and TB-E row records it. */
export const AV_EXCEPTION_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_AV_EXCEPTION'
/** P11b T11.6 round 4b-2 (T11.0b draft §4: FL-U, VF): the path of the owner-round kit's `fat-lock-probe.cmd`, read only,
 *  started only as the kit's MANIFEST lists it (`fatProbe`). Unset: FL-U and VF stop at their probe. */
export const FAT_PROBE_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_FAT_PROBE'
/** The probe's sha256 in the kit's MANIFEST.txt (P11a T11.0 kit `pc-d`, after fix round KIT-3: the holder started with
 *  `start /b` and ended by its process id; CR LF line ends, as cmd wants). */
export const FAT_PROBE_SHA256 = '34f8f66e7683458f9f0d6d110829a0f6a61de81567faf4e1e090a4d3cc276178'
/** P11b T11.0b (the visit kit, A2; lists.md §5): `1` makes part 8's MS keep its root (`MS-kit`, the travel stick's
 *  `after-engine\`) and MS-K a byte-compared copy of its parked root before the WSL resume (`MS-K-kit`, the travel stick's
 *  `resume\`), both in the stick's walk run folder, never deleted by the walk (`kitRequested`, `kitKeep`). Refused on any
 *  other part and with any other value; unset or empty, nothing changes. */
export const KIT_VARIABLE = 'HILBERTRAUM_UPDATE_WALK_KIT'
/** The record of the kept roots in the stick's walk run folder (`kitKeep`), which travel-stick.ps1 reads; the final
 *  teardown leaves a run whose stick folder holds it. */
export const KIT_RECORD = 'kit-kept.json'
/** The kept roots by their name on the travel stick: the folder each is kept in, and the row that keeps it. */
export const KIT_ROOTS = { 'after-engine': { folder: 'MS-kit', row: 'MS' }, resume: { folder: 'MS-K-kit', row: 'MS-K' } } as const
export type KitName = keyof typeof KIT_ROOTS

export const VA = '0.1.66-e2e'
export const VB = '0.1.67-e2e'
/** P11b T11.6 (design §2 "Pin change"): vAp, the fourth app, which bundles the engine pins of `defe725b^` (llama.cpp
 *  b9849), the commit VAP_YAML_REV names, so a pin change runs between it and vB (b12110). */
export const VAP = '0.1.65-e2e'
export const VAP_YAML_REV = 'ff0ed68126f0b673a922f95784cf1283ed8a74a8'
/** That yaml's sha256 (15,248 bytes; an owned hash in scripts/release/owned-hashes.txt): a commit's bytes never change. */
export const VAP_YAML_SHA256 = '3d31dafa741f8d53e194eaf0fde8a1b641d4a1bcd02f659f27edcb4a9cbda6d3'
/** The engine pins' file, '/'-separated, in a checkout, a bundle's resources and a root. */
export const RUNTIME_YAML = 'model-manifests/runtime-sources.yaml'
export const exeName = (version: string): string => `HilbertRaum-${version}-portable.exe`
export const WALK_PACKAGE = '@hilbertraum/desktop-walk'
/** The update file's name in its builds folder. */
export const UPDATE_FILE = 'HilbertRaum_Update_0.1.67-e2e.hrupdate'
/** The update files part 0 makes (rows.md §2). */
export const UPDATES = ['U-B', 'U-S', 'U-N', 'U-M1', 'U-M2', 'U-M3', 'U-M4'] as const
export type UpdateId = (typeof UPDATES)[number]
/** The non-ASCII root's name (rulings Q8): a space, Latin-1, Cyrillic, CJK, `&`, parentheses. */
export const NON_ASCII_NAME = 'HR \u{C4} \u{416} \u{65E5}\u{672C} & (1)'
/** The start files of a root (drive-release.ts's START_FILE_NAMES, in its order). */
export const START_FILES = ['Start HilbertRaum.cmd', 'Start HilbertRaum.command', 'start-hilbertraum.sh', 'READ ME FIRST.txt'] as const
const RUN_MARKER = 'hr-walk-run.json'
const ROW_NAME = /^[A-Za-z0-9-]{1,16}$/

export const IS_WALK_HOST = process.platform === 'win32' && process.arch === 'x64'

/** A guard's refusal: the walk stops (rows.md §4 "Stop rule"). */
export class GuardRefusal extends Error {}
const refuse = (what: string): never => {
  throw new GuardRefusal(`guard: ${what}`)
}
/** A row cut short, which the row wrapper records `stopped`, never a pass (F7): UNTIL_VARIABLE's debugging cut and, since
 *  P11a, the walk's bounds and limits (an owner step not done within its bound, a pull beep missed in every try, a
 *  declined admin prompt, fsutil past its bound, a row process left after a re-plug, UNC's network-path limit). The
 *  part's end fails on a stopped row unless UNTIL_VARIABLE is set (`stoppedRows`, T11.R M1). */
export class StopAfter extends Error {}

export const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
export const fileSha = (path: string): string | null => {
  try {
    return sha256(fs.readFileSync(path))
  } catch {
    return null
  }
}
export const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
export const comparable = (path: string): string => resolve(path).toLowerCase()
export function inside(parent: string, child: string, orSame = false): boolean {
  const rel = relative(comparable(parent), comparable(child))
  if (rel === '') return orSame
  return !isAbsolute(rel) && rel.split(sep)[0] !== '..'
}
export const realTemp = (): string => fs.realpathSync.native(tmpdir())
/** The folder one start of the Windows portable stub unpacks into (#1043's fix, `portable.unpackDirName: true`): its NSIS
 *  plugins folder `%TEMP%\ns<chars>.tmp\`, which holds `app-64.7z`, `7z-out\` and the app in `app\` (portable.nsi's
 *  `$PLUGINSDIR\app`). The stub removes `app\` after its app exits and NSIS the whole folder as the stub ends; a killed
 *  stub leaves it. `<chars>`: a letter, then the number Windows' GetTempFileName gives, in hex without leading zeros, so
 *  one digit is a name too (`nsnC.tmp`, the closing run of 2026-12-26). */
const NS_TEMP = /^ns[0-9A-Za-z]{2,6}\.tmp$/i
/** The per-start folders directly in `dir` (names only; none when it cannot be read). */
export function nsFolders(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && NS_TEMP.test(e.name))
      .map((e) => e.name)
  } catch {
    return []
  }
}
/** The per-start folder of a main process's exe `<temp>\ns*.tmp\app\HilbertRaum.exe`, or null for any other shape. */
export function nsOf(temp: string, exe: string): string | null {
  const app = dirname(exe)
  const ns = dirname(app)
  if (basename(app).toLowerCase() !== 'app' || !NS_TEMP.test(basename(ns)) || comparable(dirname(ns)) !== comparable(temp)) return null
  return ns
}
/** The folder directly in `temp` that holds `path`, or null when `path` is not below `temp`. */
export function topUnder(temp: string, path: string): string | null {
  if (!inside(temp, path)) return null
  return join(temp, relative(temp, path).split(sep)[0]!)
}
/** Every file below `dir`, by count and bytes (0 and 0 when it cannot be read). */
export function filesIn(dir: string): { files: number; bytes: number } {
  let files = 0
  let bytes = 0
  const walkDir = (d: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(d, e.name)
      if (e.isDirectory()) walkDir(p)
      else {
        files++
        try {
          bytes += fs.statSync(p).size
        } catch {
          // gone meanwhile
        }
      }
    }
  }
  walkDir(dir)
  return { files, bytes }
}
export const SYSTEM32 = (): string => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')

// ---------------------------------------------------------------------------------------------------------------------
// The labels the walk presses, from the app's own catalogs (never spelled here)

export const L = {
  getStarted: en['gate.welcome.start'],
  create: en['gate.create.submit'],
  unlock: en['gate.unlock.submit'],
  skipFinishing: en['gate.finishing.skip'],
  skipStarter: en['gate.starter.skip'],
  lockNow: en['app.lockNow'],
  restart: en['updates.offer.ready.button'],
  continueUpdate: en['updates.offer.continue.button'],
  notNow: en['updates.restart.dialog.notNow'],
  restartTitle: en['updates.restart.dialog.title'],
  /** T7.5b: "Go back to version {version}" (the card's button and the dialog's confirm) and the dialog's title, each with
   *  its parameter unfilled (`goBackLabel` fills it). */
  goBackButton: en['updates.goBack.button'],
  goBackTitle: en['updates.goBack.dialog.title'],
  importButton: en['updates.import.button'],
  supportCopy: en['updates.support.copy'],
  copied: en['diag.copied'],
  copyFailed: en['diag.copyFailed'],
  settings: en['nav.settings'],
  updatesTab: en['settings.tab.updates'],
  diagnosticsTab: en['settings.tab.diagnostics'],
  stagedRow: en['diag.app.stagedUpdate'],
  lastRow: en['diag.app.lastUpdate'],
  helperRetry: en['updates.outcome.helperBlocked.retry'],
  fallbackRetry: en['updates.outcome.fallback.retry'],
  gateUpdates: en['gate.updates.link'],
  home: en['nav.home'],
  stagedInProgress: en['diag.app.stagedUpdateInProgress'],
  auditApplied: en['diag.audit.update_applied'],
  auditRolledBack: en['diag.audit.update_rolled_back'],
  /** Diagnostics' Activity panel loads its list only on this button (DiagnosticsTab.tsx). */
  showActivity: en['diag.activity.show'],
  quitApp: en['updates.import.macCacheCopy.quit'],
  dismiss: en['common.dismiss'],
  close: en['common.close'],
  /** "HilbertRaum was updated to version {version}." up to its parameter. */
  updatedLead: en['updates.outcome.updated.text'].split('{version}')[0]!
} as const
export const L_DE = {
  getStarted: de['gate.welcome.start'],
  settings: de['nav.settings'],
  diagnosticsTab: de['settings.tab.diagnostics'],
  stagedRow: de['diag.app.stagedUpdate'],
  lastRow: de['diag.app.lastUpdate'],
  copy: de['diag.copy'],
  copied: de['diag.copied']
} as const

// ---------------------------------------------------------------------------------------------------------------------
// The walk profile (B10, CF-82)

export function appData(): string {
  const value = process.env.APPDATA ?? ''
  if (value === '' || !/^[A-Za-z]:\\/.test(value)) refuse('APPDATA is empty or not an absolute path')
  return value
}
/** `%APPDATA%\@hilbertraum\desktop-walk`, built from constants: the only profile any walk start names. */
export const walkProfile = (): string => join(appData(), '@hilbertraum', 'desktop-walk')
/** A profile path as compared: children spell it with a `/` (T7.7a S2); case folded. */
export const asFolder = (path: string): string => path.split('/').join('\\').replace(/\\+$/, '').toLowerCase()
export const profileSwitches = (command: string): string[] =>
  [...command.matchAll(/--user-data-dir=("[^"]*"|\S+)/g)].map((m) => asFolder(m[1]!.replace(/^"|"$/g, '')))

// ---------------------------------------------------------------------------------------------------------------------
// The PowerShell server: one powershell.exe per part, one script per line in over stdin (printable ASCII, plain text),
// its output out as one JSON string per line, one at a time. Never base64 in: on this box a PowerShell that turns
// base64 into script blocks is ended after about 8 s (exit 0), the antivirus's script control (T7.7b step 2, S-1).

const PS_SERVER = String.raw`
$ErrorActionPreference = 'Stop'
$enc = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $enc
$reader = [Console]::In
while ($true) {
  $line = $reader.ReadLine()
  if ($null -eq $line) { break }
  try {
    $out = (& ([ScriptBlock]::Create($line)) | Out-String -Width 8192)
    [Console]::Out.WriteLine('OK ' + (ConvertTo-Json -Compress -InputObject ([string]$out)))
  } catch {
    [Console]::Out.WriteLine('ER ' + (ConvertTo-Json -Compress -InputObject ([string]$_)))
  }
  [Console]::Out.Flush()
}
`

/** Win32 windows and dialogs (compiled once per server). Only windows of a given process id are read or touched. */
const WIN_CS = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class HrWalkWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, StringBuilder l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  static string Cls(IntPtr h) { var sb = new StringBuilder(256); GetClassName(h, sb, 256); return sb.ToString(); }
  static string Title(IntPtr h) { var sb = new StringBuilder(1024); GetWindowText(h, sb, 1024); return sb.ToString(); }
  static string Text(IntPtr h) { var sb = new StringBuilder(4096); SendMessage(h, 0x000D, (IntPtr)4096, sb); return sb.ToString(); }
  static string Flat(string s) { return s.Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' '); }
  public static string[] Windows(int[] pids) {
    var want = new HashSet<uint>();
    foreach (var p in pids) want.Add((uint)p);
    var list = new List<string>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (want.Contains(pid)) list.Add(pid + "\t" + h.ToInt64() + "\t" + Flat(Cls(h)) + "\t" + (IsWindowVisible(h) ? 1 : 0) + "\t" + (IsIconic(h) ? 1 : 0) + "\t" + Flat(Title(h)));
      return true;
    }, IntPtr.Zero);
    return list.ToArray();
  }
  public static string[] AllWindows() {
    var list = new List<string>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      list.Add(pid + "\t" + h.ToInt64() + "\t" + Flat(Cls(h)) + "\t" + (IsWindowVisible(h) ? 1 : 0) + "\t" + (IsIconic(h) ? 1 : 0) + "\t" + Flat(Title(h)));
      return true;
    }, IntPtr.Zero);
    return list.ToArray();
  }
  [StructLayout(LayoutKind.Sequential)] struct Box { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Box r);
  /** A window's show state (S-14): IsWindowVisible, IsIconic and its rect (left, top, right, bottom), or "gone". */
  public static string Shape(long hwnd) {
    var h = new IntPtr(hwnd);
    if (!IsWindow(h)) return "gone";
    Box r;
    var got = GetWindowRect(h, out r);
    return "visible=" + (IsWindowVisible(h) ? 1 : 0) + " iconic=" + (IsIconic(h) ? 1 : 0) + " rect=" + (got ? r.L + "," + r.T + "," + r.R + "," + r.B : "none");
  }
  static List<IntPtr> Dialogs(uint want) {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { uint pid; GetWindowThreadProcessId(h, out pid); if (pid == want && IsWindowVisible(h) && Cls(h) == "#32770") list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
  static List<IntPtr> Children(IntPtr p) { var list = new List<IntPtr>(); EnumChildWindows(p, (h, l) => { list.Add(h); return true; }, IntPtr.Zero); return list; }
  public static string OpenDialog(int pid, string path, int waitMs) {
    var t0 = Environment.TickCount;
    IntPtr dlg = IntPtr.Zero;
    while (Environment.TickCount - t0 < waitMs) { var d = Dialogs((uint)pid); if (d.Count > 0) { dlg = d[0]; break; } Thread.Sleep(200); }
    if (dlg == IntPtr.Zero) return "no-dialog";
    Thread.Sleep(1500);
    IntPtr edit = IntPtr.Zero;
    foreach (var c in Children(dlg)) {
      if (Cls(c) != "Edit") continue;
      var p1 = GetParent(c); var p2 = GetParent(p1);
      if (GetDlgCtrlID(c) == 1148 || GetDlgCtrlID(p1) == 1148 || GetDlgCtrlID(p2) == 1148) { edit = c; break; }
      if (GetDlgCtrlID(c) == 1001 && Cls(p1) == "ComboBox") { edit = c; break; }
    }
    if (edit == IntPtr.Zero) return "no-file-name-box";
    SendMessage(edit, 0x000C, IntPtr.Zero, path);
    Thread.Sleep(300);
    if (Text(edit) != path) return "typed-differs";
    PostMessage(edit, 0x0100, (IntPtr)0x0D, (IntPtr)0x001C0001);
    PostMessage(edit, 0x0101, (IntPtr)0x0D, (IntPtr)unchecked((int)0xC01C0001));
    var t1 = Environment.TickCount;
    while (Environment.TickCount - t1 < 5000) { if (!IsWindow(dlg) || !IsWindowVisible(dlg)) return "closed-by-enter"; Thread.Sleep(100); }
    PostMessage(dlg, 0x0111, (IntPtr)1, IntPtr.Zero);
    var t2 = Environment.TickCount;
    while (Environment.TickCount - t2 < 5000) { if (!IsWindow(dlg) || !IsWindowVisible(dlg)) return "closed-by-idok"; Thread.Sleep(100); }
    return "still-open";
  }
  public static string PostClose(long hwnd) { return PostMessage((IntPtr)hwnd, 0x0010, IntPtr.Zero, IntPtr.Zero) ? "posted" : "failed"; }
  static bool Gone(IntPtr d, int ms) {
    var t = Environment.TickCount;
    while (Environment.TickCount - t < ms) { if (!IsWindow(d) || !IsWindowVisible(d)) return true; Thread.Sleep(50); }
    return false;
  }
  /** A native box's push button (a TaskDialog's CCPushButton, which UI Automation shows as a pane with no Invoke) by its
   *  caption, accelerator marks left out: BM_CLICK, posted; a box not active may drop it (BM_CLICK's documented limit),
   *  so when the box still stands after 1.5 s the TaskDialog's own TDM_CLICK_BUTTON (WM_USER + 102) is posted with the
   *  button's control id. "clicked" only when the box is gone. */
  public static string ClickButton(long dialog, string text) {
    var d = (IntPtr)dialog;
    foreach (var c in Children(d)) {
      var cls = Cls(c);
      if ((cls == "CCPushButton" || cls == "Button") && Title(c).Replace("&", "") == text) {
        var id = GetDlgCtrlID(c);
        PostMessage(c, 0x00F5, IntPtr.Zero, IntPtr.Zero);
        if (Gone(d, 1500)) return "clicked";
        PostMessage(d, 0x0466, (IntPtr)id, IntPtr.Zero);
        if (Gone(d, 3000)) return "clicked (TDM_CLICK_BUTTON " + id + ")";
        return "still-open " + id;
      }
    }
    return "no-button";
  }
  /** The taskbar's "Close window": WM_SYSCOMMAND SC_CLOSE, posted. */
  public static string PostSysClose(long hwnd) { return PostMessage((IntPtr)hwnd, 0x0112, (IntPtr)0xF060, IntPtr.Zero) ? "posted" : "failed"; }
  /** The title bar's "Minimize" (P11a T11.8 TK-S, TK-O): WM_SYSCOMMAND SC_MINIMIZE, posted. */
  public static string PostSysMinimize(long hwnd) { return PostMessage((IntPtr)hwnd, 0x0112, (IntPtr)0xF020, IntPtr.Zero) ? "posted" : "failed"; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  /** A real key chord (modifier, key) to process pid: its window hwnd is brought to the front first (this thread's
   *  input attached to the foreground's for the call, so no key goes anywhere else); the keys are sent only when the
   *  foreground window then belongs to pid, and the answer names that window. */
  public static string Chord(int pid, long hwnd, byte modifier, byte key) {
    var h = (IntPtr)hwnd;
    uint fgPid;
    var fg = GetForegroundWindow();
    var fgThread = GetWindowThreadProcessId(fg, out fgPid);
    if (fgPid != (uint)pid) {
      var me = GetCurrentThreadId();
      AttachThreadInput(me, fgThread, true);
      BringWindowToTop(h);
      SetForegroundWindow(h);
      AttachThreadInput(me, fgThread, false);
      Thread.Sleep(400);
    }
    fg = GetForegroundWindow();
    GetWindowThreadProcessId(fg, out fgPid);
    if (fgPid != (uint)pid) return "not-foreground " + fgPid;
    keybd_event(modifier, 0, 0, UIntPtr.Zero);
    keybd_event(key, 0, 0, UIntPtr.Zero);
    Thread.Sleep(60);
    keybd_event(key, 0, 2, UIntPtr.Zero);
    keybd_event(modifier, 0, 2, UIntPtr.Zero);
    return "sent to " + fg.ToInt64() + " " + Flat(Cls(fg)) + " " + Flat(Title(fg));
  }
}
/** HF (P11a T11.8): whether a process runs inside a Windows job, and the limits of this process's own job (the server's,
 *  which a child shares with its parent unless it broke away). Read only. */
public static class HrWalkHost {
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int infoClass, IntPtr info, int size, out int returned);
  /** "yes", "no", or why it could not be read. */
  public static string InJob(int pid) {
    var h = OpenProcess(0x1000, false, (uint)pid);
    if (h == IntPtr.Zero) return "unreadable (error " + Marshal.GetLastWin32Error() + ")";
    try {
      bool r;
      if (!IsProcessInJob(h, IntPtr.Zero, out r)) return "unreadable (error " + Marshal.GetLastWin32Error() + ")";
      return r ? "yes" : "no";
    } finally { CloseHandle(h); }
  }
  /** This process's job: "no job", or its JOBOBJECT_EXTENDED_LIMIT_INFORMATION's LimitFlags (offset 16 on x64). */
  public static string OwnJob() {
    bool r;
    if (!IsProcessInJob(GetCurrentProcess(), IntPtr.Zero, out r)) return "unreadable (error " + Marshal.GetLastWin32Error() + ")";
    if (!r) return "no job";
    var buf = Marshal.AllocHGlobal(144);
    try {
      int got;
      if (!QueryInformationJobObject(IntPtr.Zero, 9, buf, 144, out got)) return "in a job, its limits unreadable (error " + Marshal.GetLastWin32Error() + ")";
      var flags = (uint)Marshal.ReadInt32(buf, 16);
      return "in a job, limit flags 0x" + flags.ToString("x") + ((flags & 0x2000) != 0 ? " (kill on job close)" : "") + ((flags & 0x800) != 0 ? " (breakaway allowed)" : "") + ((flags & 0x1000) != 0 ? " (silent breakaway)" : "");
    } finally { Marshal.FreeHGlobal(buf); }
  }
}
/** The Restart Manager's list of the processes that hold files open (read only; the walk's guard decides which files may
 *  be asked about). Each answer: pid, application type, name; or the failing call and its code. */
public static class HrWalkRm {
  [StructLayout(LayoutKind.Sequential)] struct RmUniqueProcess { public int Pid; public uint StartLow; public uint StartHigh; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct RmProcessInfo {
    public RmUniqueProcess Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string AppName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string ServiceShortName;
    public int ApplicationType;
    public uint AppStatus;
    public uint TSSessionId;
    [MarshalAs(UnmanagedType.Bool)] public bool Restartable;
  }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint session, int flags, StringBuilder key);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint session);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint session, uint files, string[] names, uint apps, RmUniqueProcess[] processes, uint services, string[] serviceNames);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint session, out uint needed, ref uint count, [In, Out] RmProcessInfo[] info, ref uint reasons);
  public static string[] Holders(string[] files) {
    uint session;
    var key = new StringBuilder(64);
    var rc = RmStartSession(out session, 0, key);
    if (rc != 0) return new[] { "RmStartSession " + rc };
    try {
      rc = RmRegisterResources(session, (uint)files.Length, files, 0, null, 0, null);
      if (rc != 0) return new[] { "RmRegisterResources " + rc };
      uint needed = 0, count = 0, reasons = 0;
      rc = RmGetList(session, out needed, ref count, null, ref reasons);
      if (rc == 0) return new string[0];
      if (rc != 234) return new[] { "RmGetList " + rc };
      var info = new RmProcessInfo[needed];
      count = needed;
      rc = RmGetList(session, out needed, ref count, info, ref reasons);
      if (rc != 0) return new[] { "RmGetList " + rc };
      var list = new List<string>();
      for (var i = 0; i < count; i++) list.Add(info[i].Process.Pid + " type " + info[i].ApplicationType + " " + Flat(info[i].AppName ?? ""));
      return list.ToArray();
    } finally { RmEndSession(session); }
  }
  static string Flat(string s) { return s.Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' '); }
}
/** The race rows' means (P11a T11.8 part 4: KA, KD, KJ5, KJ6, KFL, KF): a spin on paths by GetFileAttributesW, which keeps
 *  no handle (never the Restart Manager), and at the moment one holds, a process ended by TerminateProcess through a
 *  handle opened before the spin, only while it is the process created at the time the walk read. A target is
 *  "+<path>" (holds once the path exists) or "-<path>" (holds once it is gone). Every answer is one line:
 *  "<kind> <target index, or -1> <epoch ms> <spins>[ <detail>]". */
public static class HrWalkRace {
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr h, uint code);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h, out long created, out long exited, out long kernel, out long user);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern uint GetFileAttributesW(string path);
  static long Now() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }
  static bool There(string path) { return GetFileAttributesW(path) != 0xFFFFFFFF; }
  static bool Hit(string t) { var there = There(t.Substring(1)); return t[0] == '+' ? there : !there; }
  static int First(string[] targets) { for (var i = 0; i < targets.Length; i++) if (Hit(targets[i])) return i; return -1; }
  /** pid opened with access (and the creation-time query) only when it is the process created at createdMs (epoch ms,
   *  within 1 s): a reused id is never touched. */
  static IntPtr Open(int pid, long createdMs, uint access, out string why) {
    why = "";
    var h = OpenProcess(access | 0x1000, false, (uint)pid);
    if (h == IntPtr.Zero) { why = "open " + Marshal.GetLastWin32Error(); return IntPtr.Zero; }
    long c, e, k, u;
    if (!GetProcessTimes(h, out c, out e, out k, out u)) { why = "times " + Marshal.GetLastWin32Error(); CloseHandle(h); return IntPtr.Zero; }
    var ms = (c - 116444736000000000L) / 10000L;
    if (Math.Abs(ms - createdMs) > 1000) { why = "another process (created " + ms + ")"; CloseHandle(h); return IntPtr.Zero; }
    return h;
  }
  /** killed (the target held and the process was ended), at-arming (a target held before the spin: nothing ended),
   *  ended (the process ended first), not-reached (ms passed), failed. */
  public static string Kill(int pid, long createdMs, string[] targets, int ms) {
    string why;
    var h = Open(pid, createdMs, 0x0001 | 0x00100000, out why);
    if (h == IntPtr.Zero) return "failed -1 " + Now() + " 0 " + why;
    try {
      var i = First(targets);
      if (i >= 0) return "at-arming " + i + " " + Now() + " 0";
      var end = Now() + ms;
      long n = 0;
      for (;;) {
        i = First(targets);
        if (i >= 0) {
          var ok = TerminateProcess(h, 1);
          var at = Now();
          return (ok ? "killed " : "failed ") + i + " " + at + " " + n + (ok ? "" : " terminate " + Marshal.GetLastWin32Error());
        }
        n++;
        if ((n & 255) == 0) {
          if (WaitForSingleObject(h, 0) == 0) { uint code; GetExitCodeProcess(h, out code); return "ended -1 " + Now() + " " + n + " exit " + code; }
          if (Now() > end) return "not-reached -1 " + Now() + " " + n;
        }
      }
    } finally { CloseHandle(h); }
  }
  /** seen (a target held), at-arming, not-reached. */
  public static string Wait(string[] targets, int ms) {
    var i = First(targets);
    if (i >= 0) return "at-arming " + i + " " + Now() + " 0";
    var end = Now() + ms;
    long n = 0;
    for (;;) {
      i = First(targets);
      if (i >= 0) return "seen " + i + " " + Now() + " " + n;
      n++;
      if ((n & 255) == 0 && Now() > end) return "not-reached -1 " + Now() + " " + n;
    }
  }
  /** Each path's first moment of existence within ms, until every one was seen: the detail lists them (epoch ms; 0:
   *  there at arming; -1: never seen), then the pass of the spin that first saw each (0: at arming; -1: never). Two
   *  paths seen in one pass came within microseconds of each other: their order is not known. */
  public static string FirstSeen(string[] paths, int ms) {
    var seen = new long[paths.Length];
    var pass = new long[paths.Length];
    var left = paths.Length;
    var t0 = Now();
    for (var i = 0; i < paths.Length; i++) { if (There(paths[i])) { seen[i] = 0; pass[i] = 0; left--; } else { seen[i] = -1; pass[i] = -1; } }
    long n = 0;
    while (left > 0) {
      n++;
      for (var i = 0; i < paths.Length; i++) if (seen[i] == -1 && There(paths[i])) { seen[i] = Now(); pass[i] = n; left--; }
      if ((n & 255) == 0 && Now() - t0 > ms) break;
    }
    return "seen -1 " + Now() + " " + n + " " + string.Join(",", Array.ConvertAll<long, string>(seen, x => x.ToString())) + " " + string.Join(",", Array.ConvertAll<long, string>(pass, x => x.ToString()));
  }
  /** exit (its code in the detail), running (still alive after ms), failed (not opened: ended before, or another). */
  public static string ExitOf(int pid, long createdMs, int ms) {
    string why;
    var h = Open(pid, createdMs, 0x00100000, out why);
    if (h == IntPtr.Zero) return "failed -1 " + Now() + " 0 " + why;
    try {
      if (WaitForSingleObject(h, (uint)ms) != 0) return "running -1 " + Now() + " 0";
      uint code;
      GetExitCodeProcess(h, out code);
      return "exit -1 " + Now() + " 0 " + code;
    } finally { CloseHandle(h); }
  }
}
`

/** Text as a PowerShell expression, printable ASCII on one line: a single-quoted JSON string literal (every character
 *  outside 0x20-0x7E escaped as \uXXXX) read back by ConvertFrom-Json. Data only: nothing decoded is ever run. */
export const psText = (text: string): string => {
  const json = JSON.stringify(text).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
  return `('${json.split("'").join("''")}' | ConvertFrom-Json)`
}

/** taskkill's bound, raw (T11.1b fix round 3, T11.8's H1). */
const TASKKILL_MS = 60_000

/**
 * taskkill with `args` (`/PID <pid>`, and `/T /F` for a forced end), without ever blocking Node's event loop: spawned,
 * waited for at most TASKKILL_MS, then ended (SIGKILL) and let go (`unref`), so the row or the part goes on and ends on
 * its own. Answers null when taskkill returned, else the line that names the pid it did not end. T11.8's H1: a USB stick
 * left the bus under a stub that ran from it, and Row.clean's taskkill of that stub never returned; as a spawnSync it
 * blocked the event loop for good, so neither the walk's bounds nor vitest's could fire. A spawnSync `timeout` would not
 * have ended it: after its kill signal spawnSync still waits until the child has exited (Node's child_process docs),
 * and H1's taskkill outlived a Stop-Process (TerminateProcess) too.
 */
export function taskkill(pid: number, args: readonly string[]): Promise<string | null> {
  return new Promise((done) => {
    const child = spawn(join(SYSTEM32(), 'taskkill.exe'), [...args], { stdio: 'ignore', windowsHide: true })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      child.unref()
      done(`taskkill ${args.join(' ')} did not return within ${TASKKILL_MS / 1000} s: processes left (${pid}; the taskkill ${String(child.pid)} itself)`)
    }, TASKKILL_MS)
    const end = (line: string | null): void => {
      clearTimeout(timer)
      done(line)
    }
    child.once('exit', () => end(null))
    child.once('error', (err) => end(`taskkill ${args.join(' ')} did not run (${err.message}): ${pid} left`))
  })
}

export class PsServer {
  private readonly child: ChildProcess
  private stopping = false
  private out = ''
  /** The server's stderr, its last 2000 characters (named when it ends). */
  private err = ''
  private readonly waiting: Array<(line: string | null) => void> = []
  private chain: Promise<unknown> = Promise.resolve()
  private compiled = false
  private readonly started = Date.now()
  /** Why the server ended, once it has; every later call fails at once with it. */
  ended: string | null = null

  /** `scratch`: a folder of the run where the window helper's source is written for Add-Type -Path. */
  constructor(private readonly scratch: string) {
    const encoded = Buffer.from(PS_SERVER, 'utf16le').toString('base64')
    this.child = spawn(join(SYSTEM32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })
    this.child.stdout?.setEncoding('utf8').on('data', (d: string) => {
      this.out += d
      for (;;) {
        const at = this.out.indexOf('\n')
        if (at < 0) break
        const line = this.out.slice(0, at).replace(/\r$/, '')
        this.out = this.out.slice(at + 1)
        this.waiting.shift()?.(line)
      }
    })
    this.child.stderr?.setEncoding('utf8').on('data', (d: string) => {
      this.err = (this.err + d).slice(-2000)
    })
    this.child.stdin?.on('error', () => undefined)
    // A server that ends answers every waiting call at once (no 120 s wait per call on a dead pipe).
    this.child.once('exit', (code, signal) => {
      const tail = this.err.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(-300)
      this.ended = `the PowerShell server ${String(this.child.pid)} ended (code ${String(code)}, signal ${String(signal)}) after ${Date.now() - this.started} ms${tail === '' ? '' : `; stderr: ${tail}`}`
      for (const w of this.waiting.splice(0)) w(null)
    })
  }

  get pid(): number {
    return this.child.pid ?? -1
  }

  /** Runs one script (one line of printable ASCII); answers its output as text (Out-String). One at a time, in order. */
  run(script: string, ms = 120_000): Promise<string> {
    if (/[^\x20-\x7e]/.test(script)) return Promise.reject(new Error('a server script is one line of printable ASCII (psText for data)'))
    const go = async (): Promise<string> => {
      if (this.ended !== null) throw new Error(this.ended)
      const answer = new Promise<string | null>((done, failed) => {
        const timer = setTimeout(() => failed(new Error(`the PowerShell server did not answer in ${ms} ms`)), ms)
        this.waiting.push((line) => {
          clearTimeout(timer)
          done(line)
        })
      })
      this.child.stdin?.write(`${script}\n`)
      const line = await answer
      if (line === null) throw new Error(this.ended ?? 'the PowerShell server ended')
      const text = JSON.parse(line.slice(3)) as string
      if (line.startsWith('OK ')) return text
      throw new Error(`PowerShell: ${text.trim()}`)
    }
    const next = this.chain.then(go, go)
    this.chain = next.catch(() => undefined)
    return next
  }

  async json<T>(script: string, ms?: number): Promise<T> {
    const text = (await this.run(script, ms)).trim()
    return (text === '' ? null : JSON.parse(text)) as T
  }

  /** The Win32 helper type, compiled once in this server from a file in the run folder (never from decoded text). */
  async win(): Promise<void> {
    if (this.compiled) return
    const file = join(this.scratch, 'hr-walk-win.cs')
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== WIN_CS) fs.writeFileSync(file, WIN_CS)
    await this.run(`if (-not ('HrWalkWin' -as [type])) { Add-Type -Path ${psText(file)} }`)
    this.compiled = true
  }

  /** Its input closed and its tree ended by one bounded taskkill (`taskkill`), started here and not waited for; a
   *  taskkill that did not return is said to `note` (by default the console). */
  stop(note: (line: string) => void = (line) => console.log(`update-walk: ${line}`)): void {
    this.child.stdin?.end()
    if (this.child.exitCode !== null || this.stopping) return
    this.stopping = true
    void taskkill(this.pid, ['/PID', String(this.pid), '/T', '/F']).then((left) => {
      if (left !== null) note(left)
    })
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Processes, windows, dialogs, the clipboard

export interface WinProc {
  pid: number
  parent: number
  name: string
  path: string
  command: string
  /** Its creation time, epoch ms (0 when Windows gives none). */
  created: number
}

export async function processes(ps: PsServer): Promise<WinProc[]> {
  return (
    (await ps.json<WinProc[]>(
      "ConvertTo-Json -Compress -Depth 2 -InputObject @(Get-CimInstance Win32_Process | ForEach-Object { $c = 0; if ($_.CreationDate) { $c = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; [pscustomobject]@{ pid = [int]$_.ProcessId; parent = [int]$_.ParentProcessId; name = [string]$_.Name; path = [string]$_.ExecutablePath; command = [string]$_.CommandLine; created = [int64]$c } })"
    )) ?? []
  )
}
/** `root` and every process below it, by parent ids. */
export function treeOf(root: number, all: readonly WinProc[]): WinProc[] {
  const found = all.filter((p) => p.pid === root)
  for (let i = 0; i < found.length; i++) for (const p of all) if (p.parent === found[i]!.pid && p.created >= found[i]!.created && !found.includes(p)) found.push(p)
  return found
}
/** One read of a race for the app's single-instance lock (K3; P11a walk runs 2 and 3): of the starts `stubs`, those whose
 *  tree holds a main and a renderer (`holders`: a start that loses the lock ends in its main before any renderer, so
 *  two holders are two instances) and those with any process left (`alive`). Which start wins is not specified (§5.6). */
export function lockRace(stubs: readonly number[], all: readonly WinProc[]): { holders: number[]; alive: number[] } {
  const holders: number[] = []
  const alive: number[] = []
  for (const stub of stubs) {
    const tree = treeOf(stub, all)
    if (tree.length === 0) continue
    alive.push(stub)
    const main = tree.some((p) => p.pid !== stub && p.name.toLowerCase() === 'hilbertraum.exe' && !/\s--type=/.test(p.command))
    if (main && tree.some((p) => /\s--type=renderer/.test(p.command))) holders.push(stub)
  }
  return { holders, alive }
}
/** A walk process seen while a start was followed (S-14): its facts as first read, when the walk first and last saw it. */
export interface Watched {
  p: WinProc
  first: number
  last: number
}
/** Records each process whose exe lies in one of `places` (the root as the app sees it, its real folder, the walk's
 *  TEMP): the stubs of every start on the root, the HilbertRaum.exe processes they unpack, and their children. */
export function noteWalkProcesses(watched: Map<number, Watched>, all: readonly WinProc[], places: readonly string[]): void {
  const now = Date.now()
  const where = places.map((x) => `${comparable(x).replace(/\\+$/, '')}\\`)
  for (const p of all) {
    if (!p.path || !where.some((w) => comparable(p.path).startsWith(w))) continue
    const seen = watched.get(p.pid)
    if (seen && seen.p.created === p.created) seen.last = now
    else watched.set(p.pid, { p, first: now, last: now })
  }
}
/** An Electron child's role (`--type=`), or `none` (a stub or a main process). */
export const childType = (command: string): string => /\s--type=([A-Za-z-]+)/.exec(command)?.[1] ?? 'none'

export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
/**
 * Which processes of `tree` (one `processes` read) still run in `now` (a later one): listed under the same id with the
 * same creation time (`running`, as listed now). `alive` reads the id alone, and Windows hands an ended process's id to
 * a new process soon after (a conhost.exe most often: T11.6 round 5's PF-AV, whose quit then met conhost.exe 24160 under
 * an id of the app's tree); one listed under the id with another creation time is that other process (`reused`). With
 * no creation time on either side (0: Windows gave none) the name decides.
 */
export function stillRunning(tree: readonly WinProc[], now: readonly WinProc[]): { running: WinProc[]; reused: WinProc[] } {
  const running: WinProc[] = []
  const reused: WinProc[] = []
  for (const p of tree) {
    const q = now.find((x) => x.pid === p.pid)
    if (q === undefined) continue
    const same = p.created !== 0 && q.created !== 0 ? q.created === p.created : q.name.toLowerCase() === p.name.toLowerCase()
    if (same) running.push(q)
    else reused.push(q)
  }
  return { running, reused }
}
/** A process as a note names it: its name, id, parent, creation time and path. */
export const procText = (p: WinProc): string =>
  `${p.name} ${p.pid} parent ${p.parent} created ${p.created === 0 ? 'unknown' : new Date(p.created).toISOString()} ${p.path === '' ? '(no path)' : redact(p.path)}`

/**
 * A file call of the walk's own clean-up right after a process of the walk ended (P11a walk run 3, K5's OD-1: the unlink
 * of the vA copy whose tree had just ended answered EPERM on windows-2025). Windows can still hold an ended process's exe
 * a moment after the tree is gone (an exe that runs answers EPERM to an unlink and to rmSync, never to a rename; on the
 * box the unlink passed at once after the exit, with or without a handle to the process open), so the call is tried
 * again on EPERM or EBUSY, with short naps, for hangBudgetMs(10 s); every try is logged through `log` (`what: try <n>
 * <code> …`, then `what: done on try <n> …`), and after the bound the last error is thrown. Any other error is thrown at
 * once. Never for a call whose answer a row asserts (the product's own refusal, a file's state): a retry there would hide
 * a product defect.
 */
export async function retryWhileHeld<T>(log: (text: string) => void, what: string, call: () => T): Promise<T> {
  const budget = hangBudgetMs(10_000)
  const t0 = Date.now()
  for (let tries = 1; ; tries++) {
    try {
      const out = call()
      log(`${what}: done on try ${tries} after ${Date.now() - t0} ms`)
      return out
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EBUSY') throw err
      const ms = Date.now() - t0
      if (ms >= budget) {
        log(`${what}: try ${tries} ${code} after ${ms} ms, past the bound (${budget} ms): failed`)
        throw err
      }
      const pause = Math.min(100 * 2 ** (tries - 1), 1000)
      log(`${what}: try ${tries} ${code} after ${ms} ms; again in ${pause} ms`)
      await nap(pause)
    }
  }
}

export interface WinWindow {
  pid: number
  hwnd: number
  cls: string
  visible: boolean
  iconic: boolean
  title: string
}
export async function windowsOf(ps: PsServer, pids: readonly number[]): Promise<WinWindow[]> {
  if (pids.length === 0) return []
  await ps.win()
  const lines = await ps.json<string[]>(`ConvertTo-Json -Compress -InputObject @([HrWalkWin]::Windows([int[]]@(${pids.join(',')})))`)
  return (lines ?? []).map((line) => {
    const [pid, hwnd, cls, visible, iconic, ...title] = line.split('\t')
    return { pid: Number(pid), hwnd: Number(hwnd), cls: cls ?? '', visible: visible === '1', iconic: iconic === '1', title: title.join('\t') }
  })
}
/** Answers the native open dialog of process `pid` with `path` (T6.7's dialog-open.ps1 way, Win32 only). */
export async function answerOpenDialog(ps: PsServer, pid: number, path: string, waitMs = 30_000): Promise<string> {
  await ps.win()
  return (await ps.run(`[HrWalkWin]::OpenDialog(${pid}, ${psText(path)}, ${waitMs})`, waitMs + 30_000)).trim()
}
/** Every UI Automation element name under the top-level windows of `pid` (a native box: its text and buttons). */
export async function uiaNames(ps: PsServer, pid: number): Promise<Array<{ type: string; name: string }>> {
  return (
    (await ps.json<Array<{ type: string; name: string }>>(
      `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $A = [System.Windows.Automation.AutomationElement]; $cond = New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, ${pid}); $out = @(); foreach ($w in $A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)) { $out += [pscustomobject]@{ type = 'window'; name = [string]$w.Current.Name }; foreach ($e in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) { if ($e.Current.Name) { $out += [pscustomobject]@{ type = [string]$e.Current.ControlType.ProgrammaticName; name = [string]$e.Current.Name } } } }; ConvertTo-Json -Compress -InputObject @($out)`
    )) ?? []
  )
}
/** Presses the UI Automation button named `name` in a top-level window of `pid`; answers whether one was invoked. */
export async function uiaPress(ps: PsServer, pid: number, name: string): Promise<boolean> {
  const said = await ps.run(
    `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $A = [System.Windows.Automation.AutomationElement]; $cond = New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, ${pid}); $want = ${psText(name)}; $done = 'no'; foreach ($w in $A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)) { foreach ($e in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)))) { if ($done -eq 'no' -and $e.Current.Name -eq $want) { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); $done = 'yes' } } }; $done`
  )
  return said.trim() === 'yes'
}
/** A native box of `pid` (a visible top-level `#32770`, as Electron's message box is): its title, its texts and its
 *  buttons, by UI Automation from the box's own handle (UI Automation puts an owned box under its owner, so a search
 *  of the desktop's children misses it). The main window's page is never walked. */
export interface NativeBox {
  hwnd: number
  title: string
  texts: string[]
  buttons: string[]
  /** Every named element (type|class|name, at most 30), only for a box where no button was found. */
  all?: string[]
}
async function boxHandles(ps: PsServer, pid: number): Promise<number[]> {
  return (await windowsOf(ps, [pid])).filter((x) => x.visible && x.cls === '#32770').map((x) => x.hwnd)
}
export async function uiaBoxes(ps: PsServer, pid: number): Promise<NativeBox[]> {
  const hwnds = await boxHandles(ps, pid)
  if (hwnds.length === 0) return []
  return (
    (await ps.json<NativeBox[]>(
      `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $A = [System.Windows.Automation.AutomationElement]; $out = @(); foreach ($h in @(${hwnds.join(',')})) { $w = $A::FromHandle([IntPtr][int64]$h); $texts = @(); $buttons = @(); $all = @(); foreach ($e in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) { $n = [string]$e.Current.Name; if (-not $n) { continue }; $all += ([string]$e.Current.ControlType.ProgrammaticName + '|' + [string]$e.Current.ClassName + '|' + $n); if ([bool]$e.GetCurrentPropertyValue($A::IsInvokePatternAvailableProperty) -or $e.Current.ClassName -eq 'CCPushButton' -or $e.Current.ClassName -eq 'Button') { $buttons += $n } elseif ($e.Current.ControlType -eq [System.Windows.Automation.ControlType]::Text) { $texts += $n } }; $o = [pscustomobject]@{ hwnd = [int64]$h; title = [string]$w.Current.Name; texts = @($texts); buttons = @($buttons) }; if ($buttons.Count -eq 0) { $o | Add-Member -NotePropertyName all -NotePropertyValue @($all | Select-Object -First 30) }; $out += $o }; ConvertTo-Json -Compress -Depth 3 -InputObject @($out)`
    )) ?? []
  )
}
/** The last native press's Win32 answer ("clicked", "clicked (TDM_CLICK_BUTTON <id>)", "still-open <id>"), for the notes. */
export let lastBoxPress = ''
/** Presses the button named `name` in a native box (`#32770`) of `pid`: its push button by Win32 (BM_CLICK, then the
 *  TaskDialog's TDM_CLICK_BUTTON when the box still stands), else by UI Automation's Invoke; answers whether one was
 *  pressed (by Win32: whether the box then closed). */
export async function uiaBoxPress(ps: PsServer, pid: number, name: string): Promise<boolean> {
  const hwnds = await boxHandles(ps, pid)
  if (hwnds.length === 0) return false
  await ps.win()
  for (const h of hwnds) {
    const said = (await ps.run(`[HrWalkWin]::ClickButton(${h}, ${psText(name)})`, 30_000)).trim()
    if (said === 'no-button') continue
    lastBoxPress = said
    return said.startsWith('clicked')
  }
  const said = await ps.run(
    `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $A = [System.Windows.Automation.AutomationElement]; $want = ${psText(name)}; $done = 'no'; foreach ($h in @(${hwnds.join(',')})) { $w = $A::FromHandle([IntPtr][int64]$h); foreach ($e in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::IsInvokePatternAvailableProperty, $true)))) { if ($done -eq 'no' -and $e.Current.Name -eq $want) { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); $done = 'yes' } } }; $done`
  )
  return said.trim() === 'yes'
}
/** The two posted closes and the real key chords of the D1 tries (UI Automation and keys only to the walk's own app). */
export async function postClose(ps: PsServer, hwnd: number, how: 'close' | 'sysclose'): Promise<string> {
  await ps.win()
  return (await ps.run(`[HrWalkWin]::${how === 'close' ? 'PostClose' : 'PostSysClose'}(${hwnd})`)).trim()
}
/** The title bar's Minimize (P11a T11.8 TK-S, TK-O): WM_SYSCOMMAND SC_MINIMIZE posted to the walk's own window. */
export async function minimize(ps: PsServer, hwnd: number): Promise<string> {
  await ps.win()
  return (await ps.run(`[HrWalkWin]::PostSysMinimize(${hwnd})`)).trim()
}
export async function keyChord(ps: PsServer, pid: number, hwnd: number, chord: 'alt-f4' | 'ctrl-q'): Promise<string> {
  await ps.win()
  const [modifier, key] = chord === 'alt-f4' ? [0x12, 0x73] : [0x11, 0x51]
  return (await ps.run(`[HrWalkWin]::Chord(${pid}, ${hwnd}, ${modifier}, ${key})`)).trim()
}
export async function clipboardText(ps: PsServer): Promise<string | null> {
  const text = (await ps.run("Add-Type -AssemblyName System.Windows.Forms; if ([System.Windows.Forms.Clipboard]::ContainsText()) { 'T' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([System.Windows.Forms.Clipboard]::GetText())) } else { 'N' }")).trim()
  return text.startsWith('T') ? Buffer.from(text.slice(1), 'base64').toString('utf8') : null
}
export async function setClipboardText(ps: PsServer, text: string | null): Promise<void> {
  await ps.run(text === null ? 'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::Clear()' : `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::SetText(${psText(text)})`)
}

/**
 * C8 (P11a T11.8 design §2.1): the gate's unlock in a window the walk has no DevTools for (the apply's start of vB), by UI
 * Automation only: in a top-level window of `pid`, the password field (IsPassword) gets `password` through its
 * ValuePattern, then the button named "Unlock" (the app's own label) is invoked. Answers `pressed`, or `no-field` /
 * `no-button` when the window does not show them (yet: Chromium builds its UI Automation tree once a client asks), or the
 * call's error. The password is data (psText), never logged.
 */
export async function uiaUnlock(ps: PsServer, pid: number, password: string): Promise<string> {
  try {
    return (
      await ps.run(
        `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $A = [System.Windows.Automation.AutomationElement]; $cond = New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, ${pid}); $want = ${psText(L.unlock)}; $field = $null; $button = $null; foreach ($w in $A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)) { foreach ($e in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) { if ($null -eq $field -and $e.Current.IsPassword) { $field = $e }; if ($null -eq $button -and $e.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $e.Current.Name -eq $want) { $button = $e } } }; if ($null -eq $field) { 'no-field' } elseif ($null -eq $button) { 'no-button' } else { $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue(${psText(password)}); Start-Sleep -Milliseconds 300; $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); 'pressed' }`,
        60_000
      )
    ).trim()
  } catch (err) {
    return `failed: ${String(err).replace(password, '<password>').slice(0, 300)}`
  }
}

/** HF (P11a T11.8): whether process `pid` runs inside a Windows job (`yes`, `no`, or why it could not be read). */
export async function inJob(ps: PsServer, pid: number): Promise<string> {
  await ps.win()
  return (await ps.run(`[HrWalkHost]::InJob(${pid})`)).trim()
}

/**
 * The Restart Manager guard (P11a T11.8 design HF): the first of `paths` that lies under `updates\applying\` (or names that
 * folder), or null. Read as Windows reads a path: either separator, any case, `.` and `..` segments resolved, a trailing
 * dot or space of a name dropped. Pure; `rmHolders` asks nothing about a path it names.
 */
export function rmRefusal(paths: readonly string[]): string | null {
  for (const path of paths) {
    const parts = win32
      .normalize(path.split('/').join('\\'))
      .split('\\')
      .map((part) => part.replace(/[. ]+$/, '').toLowerCase())
    for (let i = 0; i + 1 < parts.length; i++) if (parts[i] === 'updates' && parts[i + 1] === 'applying') return path
  }
  return null
}
/** The Restart Manager's holders of `files` (diagnostics only; read only), refused for any path under `updates\applying\`
 *  (`rmRefusal`) before anything is asked. */
export async function rmHolders(ps: PsServer, files: readonly string[]): Promise<string[]> {
  const bad = rmRefusal(files)
  if (bad !== null) refuse(`a Restart Manager query on a path under updates\\applying\\: ${redact(bad)}`)
  if (files.length === 0) return []
  await ps.win()
  return (await ps.json<string[]>(`ConvertTo-Json -Compress -InputObject @([HrWalkRm]::Holders([string[]]@(${files.map((f) => psText(f)).join(', ')})))`)) ?? []
}

/** A race's end (HrWalkRace; P11a T11.8 part 4): its kind, the index of the target that held (-1: none), when (epoch
 *  ms, this computer's clock), the spins it took, and its detail (an exit code, why a handle was refused, the times of
 *  FirstSeen). */
export interface RaceEnd {
  kind: 'killed' | 'seen' | 'at-arming' | 'ended' | 'not-reached' | 'failed' | 'exit' | 'running'
  target: number
  at: number
  spins: number
  detail: string
}
const RACE_KINDS: ReadonlySet<string> = new Set(['killed', 'seen', 'at-arming', 'ended', 'not-reached', 'failed', 'exit', 'running'])
/** One HrWalkRace answer, read; a line that does not read so is `failed`, its text the detail. */
export function raceEnd(said: string): RaceEnd {
  const m = /^(\S+) (-1|\d+) (\d+) (\d+)(?: (.*))?$/.exec(said.trim())
  if (m === null || !RACE_KINDS.has(m[1]!)) return { kind: 'failed', target: -1, at: Date.now(), spins: 0, detail: `unread answer: ${said.trim().slice(0, 300)}` }
  return { kind: m[1] as RaceEnd['kind'], target: Number(m[2]), at: Number(m[3]), spins: Number(m[4]), detail: m[5] ?? '' }
}
/** A race target: a path, holding once it exists, or (`gone`) once it is gone. */
export interface RaceTarget {
  path: string
  gone?: boolean
}
const raceTargets = (targets: readonly RaceTarget[]): string => `[string[]]@(${targets.map((t) => psText(`${t.gone === true ? '-' : '+'}${t.path}`)).join(', ')})`
const raceNames = (targets: readonly RaceTarget[]): string => targets.map((t) => `${t.gone === true ? 'gone' : 'made'} ${redact(t.path)}`).join(' | ')
/** A race under way: its end (never rejected: a server that fails answers `failed`), and its server's stop. */
export interface Race {
  end: Promise<RaceEnd>
  stop(): void
}

/**
 * HF (P11a T11.8 design §1.1; Δ-35, Δ-37): the host facts behind a start acknowledgement that never came, read in G0 of
 * every Windows part: cmd's LockBatchFilesWhenInUse in its three places, cmd.exe's file version, the OS build, whether the
 * walk process and the PowerShell server run in a Windows job, and that job's limit flags. Written (Run.fact), never
 * failed: a read that fails is written as such. Read only.
 */
export async function hostFacts(ps: PsServer, run: Run, part: string): Promise<void> {
  const read = async (what: string, script: string): Promise<void> => {
    try {
      run.fact(`part ${part}: ${what}: ${(await ps.run(script, 60_000)).trim().replace(/\s*\r?\n\s*/g, '; ')}`)
    } catch (err) {
      run.fact(`part ${part}: ${what}: not read (${String(err).slice(0, 300)})`)
    }
  }
  for (const key of ['HKLM:\\Software\\Microsoft\\Command Processor', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Command Processor', 'HKCU:\\Software\\Microsoft\\Command Processor']) {
    await read(
      `${key} LockBatchFilesWhenInUse`,
      `$k = ${psText(key)}; if (-not (Test-Path -LiteralPath $k)) { 'absent (no key)' } else { $p = Get-ItemProperty -LiteralPath $k -ErrorAction SilentlyContinue; if ($null -ne $p -and $null -ne $p.LockBatchFilesWhenInUse) { [string]$p.LockBatchFilesWhenInUse } else { 'absent (no value)' } }`
    )
  }
  await read(
    'cmd.exe file version',
    "$v = (Get-Item -LiteralPath (Join-Path $env:SystemRoot 'System32\\cmd.exe')).VersionInfo; '' + $v.FileMajorPart + '.' + $v.FileMinorPart + '.' + $v.FileBuildPart + '.' + $v.FilePrivatePart + ' (product ' + $v.ProductMajorPart + '.' + $v.ProductMinorPart + '.' + $v.ProductBuildPart + '.' + $v.ProductPrivatePart + ')'"
  )
  await read('OS', "$k = Get-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'; '' + $k.ProductName + ', ' + $k.DisplayVersion + ', build ' + $k.CurrentBuild + '.' + $k.UBR + ', ' + $env:PROCESSOR_ARCHITECTURE")
  try {
    await ps.win()
  } catch (err) {
    run.fact(`part ${part}: the job reads: not read (${String(err).slice(0, 300)})`)
    return
  }
  await read(`the walk process ${process.pid} in a job`, `[HrWalkHost]::InJob(${process.pid})`)
  await read(`the PowerShell server ${ps.pid}'s job (a child shares its parent's unless it broke away)`, '[HrWalkHost]::OwnJob()')
}

/** What Norton's own detection log says from a moment on (`parseNortonLog`); every time is epoch ms. */
export interface NortonLog {
  /** The log's first line: nothing earlier is in the text. */
  begins: number
  /** Each detection Norton raised (its Type; `how` as the log words it: `show and wait for user choice`, or `show and
   *  continue`, a notice that asks nothing). The log names no file or program for one. */
  detections: Array<{ at: number; type: string; how: string }>
  /** Each file Norton started a scan of: no finding by itself. */
  scans: Array<{ at: number; path: string }>
  /** The alert windows still open at the text's end, whenever they were shown. */
  openAlerts: Array<{ at: number; kind: string }>
}
/** A path in one of the walk's own folders (the run's in %TEMP%, or an `HR-…` folder at a drive's top). */
const WALK_PATH = /\\hr-walk-[^\\]*\\|^[A-Z]:\\HR-(?:P\d|UA)[^\\]*\\/i
/** A WALK_PATH as a note prints it: from its run folder on, whatever stands before it. That is the temp folder, which
 *  holds the Windows user's name, and Norton may spell it as `redact` does not know it: in another letter case, or with
 *  an 8.3 short name. A path at a drive's top holds no user's folder. */
function walkPathSaid(path: string): string {
  const at = path.search(/\\hr-walk-[^\\]*\\/i)
  return at === -1 ? redact(path) : `...${path.slice(at)}`
}
/** A word or phrase of the log as a note prints it: letters, digits, `_` and spaces, at most 60; anything else could
 *  carry a path or a name, so it reads "<what> not read". */
const logWord = (text: string | undefined, what: string): string => (text !== undefined && /^[\w ]{1,60}$/.test(text) ? text : `${what} not read`)
/** A line of the log: its time, four more fields in brackets (level, module, process:thread, file:line) and its text. */
const NORTON_LINE = /^\u{FEFF}?\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d\.\d{3})\] (?:\[[^\]]*\] ){4}(.*)$/u

/**
 * P11b T11.6: Norton's `detections.log` as text, read from `since` (epoch ms) on; null when no line has the known form.
 * Its forms are those of the box's own log (Norton 360, 2026-01 to 2026-12), whose times are UTC:
 * - `Detection request | <how> | Id: <id>, Type: <type>, wnd: <...>`. A second line `Detection request | Same detection
 *   is already being shown` follows its request at once, so it is not counted again;
 * - `snx scan started '<id>', '<path>'`;
 * - `dd_window_displayed: <window>` and `dd_window_closed: <window> reason: <n>`. A scan has a window too, its id a plain
 *   number: no alert. An alert's window is `<kind>Detection_<hex>`, about as often an earlier detection's id as its own
 *   request's, so the two are not paired;
 * - `initialize | ...`: Norton's window process started anew, so no window from before is open (a restart logs no close).
 */
export function parseNortonLog(text: string, since: number): NortonLog | null {
  let begins: number | null = null
  const detections: NortonLog['detections'] = []
  const scans: NortonLog['scans'] = []
  const open = new Map<string, number>()
  for (const line of text.split(/\r?\n/)) {
    const m = NORTON_LINE.exec(line)
    if (m === null) continue
    const at = Date.parse(`${m[1]}T${m[2]}Z`)
    const said = m[3]!
    begins ??= at
    if (said.startsWith('initialize | ')) open.clear()
    const shown = /^dd_window_displayed: (\S+)/.exec(said)?.[1]
    if (shown !== undefined && !/^\d+$/.test(shown)) open.set(shown, at)
    const closed = /^dd_window_closed: (\S+)/.exec(said)?.[1]
    if (closed !== undefined) open.delete(closed)
    if (at < since) continue
    if (said.startsWith('Detection request | ') && !said.includes('Same detection is already being shown')) {
      detections.push({ at, type: logWord(/, Type: ([^,]+)/.exec(said)?.[1], 'type'), how: logWord(said.split(' | ')[1], 'how') })
    }
    const path = /^snx scan started '[^']*', '(.*)'$/.exec(said)?.[1]
    if (path !== undefined) scans.push({ at, path })
  }
  return begins === null ? null : { begins, detections, scans, openAlerts: [...open].map(([id, at]) => ({ at, kind: logWord(id.split('_')[0], 'kind') })) }
}

/**
 * Norton's own detection log since `since`, as one text for a row's note, and the count of its detections: read, with
 * counts; "no Norton log on this PC"; or "not read (<why>)", never a bare 0. `detections.log.old` is read too when the
 * log begins after `since` (it rolled over); what is then still missing is said. Read only: Node opens a file with read,
 * write and delete shared, so Norton writes on and may roll the file over meanwhile. The log holds every scan on the PC and
 * a walk's notes are published as evidence, so a scan outside the walk's folders is counted, never named, and one inside
 * them is named without the user's folder (`walkPathSaid`).
 */
function nortonState(since: number): { text: string; detections: number } {
  const NAME = "Norton's detections.log"
  const why = (err: unknown): string => (err as NodeJS.ErrnoException).code ?? redact((err as Error).message).slice(0, 300)
  try {
    const data = process.env['ProgramData']
    if (!data) throw new Error('%ProgramData% is unset')
    const file = join(data, 'Norton', 'Antivirus', 'log', 'detections.log')
    let text: string
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { text: `${NAME}: no Norton log on this PC`, detections: 0 }
      throw err
    }
    let log = parseNortonLog(text, since)
    // A log of another form must not read as "nothing since" out of the older file.
    if (log === null && text.trim() !== '') throw new Error('no line of the form the walk knows')
    let older = 'is read too'
    if (log === null || log.begins > since) {
      try {
        log = parseNortonLog(`${fs.readFileSync(`${file}.old`, 'utf8')}\n${text}`, since)
      } catch (err) {
        older = `is ${(err as NodeJS.ErrnoException).code === 'ENOENT' ? 'not there' : `not read (${why(err)})`}`
      }
    }
    if (log === null) throw new Error(`empty; detections.log.old ${older}`)
    const iso = (at: number): string => new Date(at).toISOString()
    const own = log.scans.filter((s) => WALK_PATH.test(s.path))
    const elsewhere = log.scans.length - own.length
    const list = (items: string[]): string => `${items.length}${items.length === 0 ? '' : ` (${items.join('; ')})`}`
    return {
      text:
        `${NAME} since ${iso(since)}: detections ${list(log.detections.map((d) => `${iso(d.at)} ${d.type}, ${d.how}`))}` +
        `, scans ${list(own.map((s) => `${iso(s.at)} '${walkPathSaid(s.path)}'`))}` +
        (elsewhere === 0 ? '' : ` and ${elsewhere} outside the walk's folders`) +
        `, alert windows still open ${list(log.openAlerts.map((w) => `${w.kind}, shown ${iso(w.at)}`))}` +
        (log.begins > since ? `; earlier lines are missing: the log begins ${iso(log.begins)}, detections.log.old ${older}` : ''),
      detections: log.detections.length
    }
  } catch (err) {
    return { text: `${NAME}: not read (${why(err)})`, detections: 0 }
  }
}

/**
 * Design §2.1's "Norton's history delta", as far as it shows without the security program's own window, read only: the
 * antivirus products Windows lists (name, productState), the Application log's events of Norton-family providers since
 * `since` (count, by provider and id; T1.1's av-state.ps1) and Norton's own log (`nortonState`; P11b T11.6: Norton 360
 * writes nothing into the Application log, so that count alone read 0 through five alerts). Never fails: a read that
 * fails says so, and the other still stands.
 *
 * `events` is what K-O6 rules on: the Application log's events and Norton's detections. A scan is no event: Norton takes
 * the walk's new exes for a scan as a matter of course, so counting them would put any failed job down to Norton. An
 * alert still open from before `since` is no event either; the text shows it.
 */
export async function securityRead(ps: Pick<PsServer, 'run'>, since: number): Promise<{ state: string; events: number }> {
  const windows = await windowsSecurity(ps, since)
  const norton = nortonState(since)
  return { state: `${windows}; ${norton.text}`, events: Number(/Application-log events since: (\d+)/.exec(windows)?.[1] ?? 0) + norton.detections }
}
/** `securityRead`'s text, for the rows that only note it. */
export async function securityState(ps: Pick<PsServer, 'run'>, since: number): Promise<string> {
  return (await securityRead(ps, since)).state
}
/** `securityRead`'s first two parts, as Windows answers them. */
async function windowsSecurity(ps: Pick<PsServer, 'run'>, since: number): Promise<string> {
  try {
    return (
      await ps.run(
        `$p = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.displayName + ' 0x' + ('{0:X6}' -f [int]$_.productState) }); $e = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = [DateTimeOffset]::FromUnixTimeMilliseconds(${Math.round(since)}).LocalDateTime } -ErrorAction SilentlyContinue | Where-Object { $_.ProviderName -match 'Norton|Symantec|NortonLifeLock|Gen Digital' }); $g = @($e | Group-Object ProviderName, Id | ForEach-Object { [string]$_.Name + ' x' + $_.Count }); 'products: ' + ($p -join '; ') + '; Norton-family Application-log events since: ' + $e.Count + $(if ($g.Count -gt 0) { ' (' + ($g -join ', ') + ')' } else { '' })`,
        120_000
      )
    ).trim()
  } catch (err) {
    return `products and Application log: not read (${String(err).slice(0, 300)})`
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The run folder and its builds

export interface BuildFacts {
  exe: string
  sha256: string
  asar: string
  /** P11b T11.6: the sha256 of the runtime-sources.yaml the build bundles (walk-build's `yaml`), or null for none. */
  yamlSha256: string | null
}
export interface UpdateFacts {
  file: string
  sha256: string
  size: number
  /** Each member's sha256 by member name. */
  members: Record<string, string>
}
export interface BuildsManifest {
  run: string
  commit: string
  /** The test public key the walk builds embed (base64 of its SPKI bytes); its private half died with part 0. */
  publicKey: string
  vA: BuildFacts
  vB: BuildFacts
  stub: BuildFacts
  updates: Record<UpdateId, UpdateFacts>
  /** The four start files and the two apply scripts the update files carry, as copied at part 0. */
  launchers: string
  apply: string
  manifests: string
  /** P11b T11.6: vAp, which bundles VAP_YAML_REV's engine pins, and the model manifests its roots get (this checkout's,
   *  with that revision's runtime-sources.yaml). */
  vAp: BuildFacts
  manifestsAp: string
  /** MS-C (T6-O4): U-F, signed when MULTI_VARIABLE was set and the other systems' builds came within the bound (its
   *  systems in SYSTEM_FLOORS's order, and the other systems' builds it was made from); null otherwise, `multi` saying
   *  why. */
  uF: (UpdateFacts & { systems: WalkSystem[]; others: MultiInput[] }) | null
  multi: string
}

export class Run {
  readonly builds: string
  /** `%TEMP%\hr-walk-<run>-logs\`, beside the run folder: the walk log and the timing table outlive part 3's final
   *  teardown, which removes the run folder only. */
  readonly logDir: string
  readonly logFile: string
  readonly timingFile: string
  /** HF's host facts (P11a T11.8), one line each, beside the log. */
  readonly factsFile: string
  constructor(
    readonly id: string,
    readonly dir: string
  ) {
    this.builds = join(dir, 'builds')
    this.logDir = join(dirname(dir), `hr-walk-${id}-logs`)
    fs.mkdirSync(this.logDir, { recursive: true })
    this.logFile = join(this.logDir, 'walk-log.txt')
    this.timingFile = join(this.logDir, 'timing.tsv')
    this.factsFile = join(this.logDir, 'host-facts.txt')
  }
  /** A line for the run's log (and the console), the user's folders named by their variables. */
  log(line: string): void {
    const text = `${new Date().toISOString()} ${redact(line)}`
    fs.appendFileSync(this.logFile, `${text}\n`)
    console.log(`update-walk: ${text}`)
  }
  /** A host fact (HF): into host-facts.txt and the log. */
  fact(line: string): void {
    fs.appendFileSync(this.factsFile, `${new Date().toISOString()} ${redact(line)}\n`)
    this.log(`HF: ${line}`)
  }
  time(label: string, ms: number, leg = '-'): void {
    fs.appendFileSync(this.timingFile, `${new Date().toISOString()}\t${leg}\t${label}\t${Math.round(ms)}\n`)
    this.log(`time ${leg} ${label}: ${Math.round(ms)} ms`)
  }
  manifest(): BuildsManifest {
    return JSON.parse(fs.readFileSync(join(this.builds, 'builds.json'), 'utf8')) as BuildsManifest
  }
  /** Each row's last result in this run, by part (the run marker's `results`; part 0 empties it with new builds). */
  rowResults(): Record<string, Record<string, RowResult>> {
    const marker = JSON.parse(fs.readFileSync(join(this.dir, RUN_MARKER), 'utf8')) as { results?: Record<string, Record<string, RowResult>> }
    return marker.results ?? {}
  }
  /** #1107: the stalled starts retried in each row since its record was last written (`retried`), by row name. */
  private readonly retries = new Map<string, string[]>()
  /** #1107: a row's stalled start that was retried once, for its record's `retried` field. */
  retried(row: string, what: string): void {
    this.retries.set(row, [...(this.retries.get(row) ?? []), what])
  }
  /** Records a row's result in the run marker (F10): the final teardown reads every part's rows there. A row whose
   *  stalled start was retried (#1107) records each retry in `retried`; an image row that was NOT WALKED records why. */
  recordRow(part: string, row: string, result: RowResult['result'], notWalked?: string): void {
    const path = join(this.dir, RUN_MARKER)
    const marker = JSON.parse(fs.readFileSync(path, 'utf8')) as Record<string, unknown>
    const results = (marker.results ?? {}) as Record<string, Record<string, RowResult>>
    const retried = this.retries.get(row)
    this.retries.delete(row)
    results[part] = { ...(results[part] ?? {}), [row]: { result, at: new Date().toISOString(), ...(retried === undefined ? {} : { retried }), ...(notWalked === undefined ? {} : { notWalked }) } }
    fs.writeFileSync(path, `${JSON.stringify({ ...marker, results })}\n`)
  }
}

/** A row's result: `stopped` is a row cut short by a StopAfter (HILBERTRAUM_UPDATE_WALK_UNTIL's debugging cut, or one of
 *  the walk's bounds and limits), never a pass (F7). `retried`: the row's stalled starts retried once (#1107), absent
 *  when none was. `notWalked`: why an exFAT image row walked nothing on this runner (T11.Rb L4), though its body ended
 *  `passed`; walk-row-check.mjs reads it and passes the row only where the workflow's own step found the reason. */
export interface RowResult {
  result: 'passed' | 'failed' | 'stopped'
  at: string
  retried?: string[]
  notWalked?: string
}

/**
 * T11.R M1 (the exit code review): the part's end fails when a row of this run of the part ended `stopped` while
 * UNTIL_VARIABLE is unset. A stop is never a pass (F7), and P11a's bounded waits and limits end rows `stopped` too (an
 * owner step not done within its bound, a pull beep missed in every try, a declined admin prompt, fsutil past its bound,
 * a row process left after a re-plug, UNC's network-path limit), so vitest's green must not read as "every row passed";
 * each row keeps its own result in the run marker. With UNTIL_VARIABLE set (the debugging cut) the part stays green.
 * `results`: the part's rows run in this process, by name. Pure: answers the problem, or null.
 */
export function stoppedRows(part: string, results: ReadonlyMap<string, RowResult['result']>, until: string | undefined): string | null {
  if (until !== undefined && until !== '') return null
  const stopped = [...results].filter(([, result]) => result === 'stopped').map(([name]) => name)
  if (stopped.length === 0) return null
  return `part ${part}: ${stopped.length} ${stopped.length === 1 ? 'row' : 'rows'} ended stopped, which is never a pass, with ${UNTIL_VARIABLE} unset: ${stopped.join(', ')}`
}

export function redact(text: string): string {
  const pairs: Array<[string, string]> = []
  try {
    // The UNC row's loopback spelling of the run folders' parent (P11a T11.8 part 4).
    pairs.push([uncOf(realTemp()), '\\\\localhost\\%TEMP%'])
  } catch {
    // no temp folder, or one that is no drive path: nothing to name
  }
  try {
    pairs.push([realTemp(), '%TEMP%'])
  } catch {
    // no temp folder: nothing to name
  }
  for (const [name, label] of [
    ['TEMP', '%TEMP%'],
    ['APPDATA', '%APPDATA%'],
    ['USERPROFILE', '%USERPROFILE%']
  ] as const) {
    const value = process.env[name]
    if (value) pairs.push([value, label])
  }
  let out = text
  for (const [from, to] of pairs) out = out.split(from).join(to).split(from.toLowerCase()).join(to)
  return out
}

/** A new run folder `%TEMP%\hr-walk-<12 hex>\` with its marker (part 0). */
export function newRun(part: string): Run {
  const id = randomBytes(6).toString('hex')
  const dir = join(realTemp(), `hr-walk-${id}`)
  fs.mkdirSync(dir)
  fs.writeFileSync(join(dir, RUN_MARKER), `${JSON.stringify({ run: id, created: new Date().toISOString(), part })}\n`, { flag: 'wx' })
  return new Run(id, dir)
}

/** Part 0 in the run folder RUN_VARIABLE names, its id and path kept (the walk needs one run folder that the security
 *  program on its computer leaves alone, T7.7b step 2): an existing folder's marker must name the same run; a folder
 *  of that name that is gone (part 3's final teardown removed it) is made again with a fresh marker. Null when
 *  RUN_VARIABLE is unset: part 0 makes a new run. */
export function reuseRun(): Run | null {
  const named = process.env[RUN_VARIABLE]
  if (named === undefined || named === '') return null
  if (!/^[0-9a-f]{12}$/.test(named)) refuse(`${RUN_VARIABLE} is no run id`)
  const dir = join(realTemp(), `hr-walk-${named}`)
  const marker = join(dir, RUN_MARKER)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir)
    fs.writeFileSync(marker, `${JSON.stringify({ run: named, created: new Date().toISOString(), part: '0' })}\n`, { flag: 'wx' })
    return new Run(named, dir)
  }
  if (!fs.existsSync(marker)) refuse(`no marked run folder for ${RUN_VARIABLE}=${named}`)
  if ((JSON.parse(fs.readFileSync(marker, 'utf8')) as { run?: unknown }).run !== named) refuse('the run folder\u{2019}s marker names another run')
  return new Run(named, dir)
}

/** Where part 0 builds in a run folder that already holds builds: beside them, until they pass part 0's checks. */
const BUILDS_NEXT = 'builds-next'
const BUILDS_OLD = 'builds-old'

/** A rename that a scanner's open handle can refuse for a moment: retried for up to 10 s. */
function renameRetried(from: string, to: string): void {
  const until = Date.now() + 10_000
  for (;;) {
    try {
      fs.renameSync(from, to)
      return
    } catch (err) {
      if (Date.now() > until) throw err
      const wait = Date.now() + 500
      while (Date.now() < wait) {
        // a short synchronous wait between tries
      }
    }
  }
}

/**
 * Part 0 in a reused run folder: the new builds, which passed part 0's checks in `builds-next\`, take `builds\`'s place.
 * The old builds move aside first (and back if the swap fails); builds.json is written again with the paths the files now
 * have, each file's sha256 checked there; then the old builds go and the marker records the commit (the rows' results
 * emptied: they were the old builds'). A manifest made in
 * `builds\` itself (a new run) comes back as it is.
 */
export function adoptBuilds(run: Run, m: BuildsManifest): BuildsManifest {
  const next = join(run.dir, BUILDS_NEXT)
  if (!inside(next, m.vA.exe)) return m
  const old = join(run.dir, BUILDS_OLD)
  if (fs.existsSync(old)) fs.rmSync(old, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  renameRetried(run.builds, old)
  try {
    renameRetried(next, run.builds)
  } catch (err) {
    renameRetried(old, run.builds)
    throw err
  }
  const moved = (path: string): string => join(run.builds, relative(next, path))
  const build = (b: BuildFacts): BuildFacts => ({ ...b, exe: moved(b.exe), asar: moved(b.asar) })
  const out: BuildsManifest = {
    ...m,
    vA: build(m.vA),
    vB: build(m.vB),
    stub: build(m.stub),
    vAp: build(m.vAp),
    updates: Object.fromEntries(Object.entries(m.updates).map(([id, u]) => [id, { ...u, file: moved(u.file) }])) as Record<UpdateId, UpdateFacts>,
    uF: m.uF === null ? null : { ...m.uF, file: moved(m.uF.file) },
    launchers: moved(m.launchers),
    apply: moved(m.apply),
    manifests: moved(m.manifests),
    manifestsAp: moved(m.manifestsAp)
  }
  for (const b of [out.vA, out.vB, out.stub, out.vAp]) if (fileSha(b.exe) !== b.sha256) throw new Error(`the adopted build ${redact(b.exe)} is not the one part 0 made`)
  for (const [id, u] of [...Object.entries(out.updates), ...(out.uF === null ? [] : [['U-F', out.uF] as const])]) if (fileSha(u.file) !== u.sha256) throw new Error(`the adopted ${id} is not the one part 0 made`)
  fs.writeFileSync(join(run.builds, 'builds.json'), `${JSON.stringify(out, null, 2)}\n`)
  fs.rmSync(old, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  const markerPath = join(run.dir, RUN_MARKER)
  const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as Record<string, unknown>
  // The rows' results belong to the old builds: none stands for the new ones (F10).
  fs.writeFileSync(markerPath, `${JSON.stringify({ ...marker, part: '0', commit: out.commit, rebuilt: new Date().toISOString(), results: {} })}\n`)
  run.log(`part 0: the new builds took builds\\'s place in run ${run.id} (commit ${out.commit}); the old builds removed`)
  return out
}

/** The run of parts 1 to 3: RUN_VARIABLE's, or the one marked run folder under the temp folder that holds builds. */
export function findRun(): Run {
  const named = process.env[RUN_VARIABLE]
  const temp = realTemp()
  const candidates = fs
    .readdirSync(temp)
    .filter((name) => /^hr-walk-[0-9a-f]{12}$/.test(name))
    .filter((name) => (named === undefined ? true : name === `hr-walk-${named}`))
    .filter((name) => fs.existsSync(join(temp, name, RUN_MARKER)) && fs.existsSync(join(temp, name, 'builds', 'builds.json')))
  if (candidates.length !== 1) refuse(`expected one run folder with builds, found ${candidates.length}${named ? ` for ${RUN_VARIABLE}=${named}` : ''}`)
  const name = candidates[0]!
  return new Run(name.slice('hr-walk-'.length), join(temp, name))
}

/** The paths whose change since the builds' commit makes the builds stale (F8): what the walk builds and runs, and what
 *  the builds depend on (the packaging config, the app's package.json and the lockfile). */
export const BUILD_PATHS = ['apps/desktop/src', 'launchers', 'scripts/release', 'apps/desktop/electron-builder.yml', 'apps/desktop/package.json', 'package-lock.json'] as const

/**
 * F8, at a part's open (parts 1 to 3): the builds' commit (builds.json) against this checkout's HEAD, by read-only git.
 * Answers the blocking line when BUILD_PATHS changed (G0 fails with it), else null; a change elsewhere only logs a line.
 */
export function buildsDrift(run: Run): string | null {
  const commit = run.manifest().commit
  const git = (gitArgs: string[]): { status: number | null; out: string } => {
    const res = spawnSync('git', ['-C', REPO_ROOT, ...gitArgs], { encoding: 'utf8', windowsHide: true })
    return { status: res.status, out: `${String(res.stdout ?? '')}${String(res.stderr ?? '')}`.trim() }
  }
  const head = git(['rev-parse', 'HEAD']).out
  if (!/^[0-9a-f]{40}$/.test(commit)) return `the builds name no commit (${commit}); HEAD ${head}`
  const quiet = git(['diff', '--quiet', commit, 'HEAD', '--', ...BUILD_PATHS])
  const names = git(['diff', '--name-only', commit, 'HEAD']).out.split(/\r?\n/).filter((n) => n !== '')
  const inBuild = names.filter((n) => BUILD_PATHS.some((p) => n === p || n.startsWith(`${p}/`)))
  const elsewhere = names.filter((n) => !inBuild.includes(n))
  run.log(`F8: the builds' commit ${commit}, HEAD ${head}; changed since in ${BUILD_PATHS.join(', ')}: ${inBuild.length === 0 ? 'nothing' : inBuild.join(', ')}; elsewhere: ${elsewhere.length === 0 ? 'nothing' : elsewhere.join(', ')}`)
  if (quiet.status === 0) return null
  if (quiet.status === 1) return `the builds (commit ${commit}) are stale: ${inBuild.join(', ')} changed by HEAD ${head}; part 0 again`
  return `git could not compare the builds' commit ${commit} with HEAD (status ${String(quiet.status)}): ${quiet.out.slice(0, 300)}`
}

// ---------------------------------------------------------------------------------------------------------------------
// Part 0: the builds and the seven update files

export interface Member {
  name: string
  data: Buffer
  group: string | null
  role: string
  installAs: string | null
}

/** The Windows floor of every walk update file (record §2.4 `requires`). */
const WIN32_FLOOR = { win32: '10.0.19045' } as const
/**
 * MS-C (T6-O4): each system's floor in U-F, copied from the release update-file builder's inputs (make-payload.mjs's
 * `requires`, as tests/fixtures/release-tooling/payload-golden/inputs.json gives it), in its order (win32, darwin, linux).
 */
export const SYSTEM_FLOORS = { win32: '10.0.19045', darwin: '13.0', linux: '2.31' } as const
export type WalkSystem = keyof typeof SYSTEM_FLOORS

/** The payload's text: release 1's fields in the record's order (§2.4), `files[]` sorted by name; `requires` the
 *  floors of the systems the file carries (the Windows one unless given). */
export function payloadText(version: string, issued: string, members: readonly Member[], requires: Readonly<Partial<Record<WalkSystem, string>>> = WIN32_FLOOR): Buffer {
  const files = [...members]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((m) => ({ name: m.name, size: m.data.length, sha256: sha256(m.data), ...(m.group === null ? {} : { group: m.group }), role: m.role, ...(m.installAs === null ? {} : { install_as: m.installAs }) }))
  return Buffer.from(
    JSON.stringify({
      format: 1,
      product: 'hilbertraum',
      kind: 'release',
      channel: 'stable',
      version,
      issued,
      requires,
      summary: { en: 'A test update of the update walk.', de: 'Ein Test-Update des Update-Rundgangs.' },
      files
    }),
    'utf8'
  )
}

/** One update file: member 0 the envelope signed by `signers.test`, then the members. */
export function updateFileBytes(
  signers: { test: BundleSigner; other: BundleSigner },
  version: string,
  issued: string,
  members: readonly Member[],
  requires?: Readonly<Partial<Record<WalkSystem, string>>>
): { bytes: Buffer; envelope: Buffer } {
  const envelope = envelopeBytes(payloadText(version, issued, members, requires), { sign: 'test' }, signers)
  const bytes = makeUstarFile({ members: [ustarMember({ name: 'hilbertraum-release.dsse.json' }, envelope), ...members.map((m) => ustarMember({ name: m.name }, m.data))] })
  return { bytes, envelope }
}

/** The members of an update to `version`: its win32 app, the two apply scripts, the start files and the read-me
 *  (make-payload.mjs's START_MEMBERS names and groups). */
function updateMembers(appExe: string, version: string, applyCmd: Buffer, launchers: string, apply: string): Member[] {
  const start = (file: string): Buffer => fs.readFileSync(join(launchers, file))
  return [
    { name: exeName(version), data: fs.readFileSync(appExe), group: 'win32', role: 'app', installAs: null },
    { name: 'apply.cmd', data: applyCmd, group: 'win32', role: 'apply', installAs: null },
    { name: 'apply.sh', data: fs.readFileSync(join(apply, 'apply.sh')), group: 'posix', role: 'apply', installAs: null },
    { name: 'start-hilbertraum.cmd', data: start('Start HilbertRaum.cmd'), group: 'win32', role: 'start', installAs: 'Start HilbertRaum.cmd' },
    { name: 'start-hilbertraum.command', data: start('Start HilbertRaum.command'), group: 'darwin', role: 'start', installAs: 'Start HilbertRaum.command' },
    { name: 'start-hilbertraum.sh', data: start('start-hilbertraum.sh'), group: 'linux', role: 'start', installAs: null },
    { name: 'read-me-first.txt', data: start('READ ME FIRST.txt'), group: null, role: 'doc', installAs: 'READ ME FIRST.txt' }
  ]
}

/** An other system's app in U-F: its system and its root artifact's bytes. */
export interface OtherApp {
  system: Exclude<WalkSystem, 'win32'>
  data: Buffer
}
/** The other systems' app member names (make-payload.mjs's APP_MEMBER_NAMES): the macOS app zip, the AppImage. */
export const OTHER_APP_NAME: Readonly<Record<OtherApp['system'], (version: string) => string>> = {
  darwin: (v) => `HilbertRaum-${v}-mac-arm64.app.zip`,
  linux: (v) => `HilbertRaum-${v}.AppImage`
}
/**
 * MS-C (T6-O4, design §3.2 step 6): U-F's members and floors: the update to `version` as `updateMembers` gives it (the
 * win32 app, both apply scripts, every start file), plus each other system's app in its group under its member name,
 * and `requires` the floor (SYSTEM_FLOORS) of each system the file carries. Answers the systems in SYSTEM_FLOORS's order.
 */
export function ufMembers(
  appExe: string,
  version: string,
  applyCmd: Buffer,
  launchers: string,
  apply: string,
  others: readonly OtherApp[]
): { members: Member[]; requires: Partial<Record<WalkSystem, string>>; systems: WalkSystem[] } {
  if (new Set(others.map((o) => o.system)).size !== others.length) throw new Error('U-F: one app per system')
  const members = updateMembers(appExe, version, applyCmd, launchers, apply)
  for (const o of others) members.push({ name: OTHER_APP_NAME[o.system](version), data: o.data, group: o.system, role: 'app', installAs: null })
  const systems = (Object.keys(SYSTEM_FLOORS) as WalkSystem[]).filter((s) => s === 'win32' || others.some((o) => o.system === s))
  return { members, requires: Object.fromEntries(systems.map((s) => [s, SYSTEM_FLOORS[s]])), systems }
}

/** One line of apply.cmd replaced (a mutant, made from a copy in the run folder, never in the tree; B14). */
function mutate(text: string, from: string, to: string, what: string): string {
  const parts = text.split(from)
  if (parts.length !== 2) throw new Error(`the mutant ${what}: the line to replace occurs ${parts.length - 1} times`)
  return parts.join(to)
}
/** The mutants' apply.cmd (rows.md §1 M1–M4, CE3's U-N), each one change in a copy. */
export function mutants(applyCmd: string): Record<'U-N' | 'U-M1' | 'U-M2' | 'U-M3' | 'U-M4', string> {
  return {
    // U-N: the script exits before its first action, so `started` never appears (CE-3).
    'U-N': mutate(applyCmd, '\r\ncall :touch started\r\n', '\r\nexit /b 0\r\n', 'U-N'),
    // M1: J1's wait answers "free" at once (no probe, no attempt), so the apply runs on past the hold (F2): a waited
    // line, the journal and unconfirmed.txt while the old exe is still held. (A bare `exit /b 0` left HRA_FREE unset
    // and ended through :m_timeout, which tested J1's timeout problem, not the one M1 is for.)
    'U-M1': mutate(applyCmd, '\r\n:wait\r\n', '\r\n:wait\r\nset "HRA_N=0"\r\nset "HRA_FREE=1"\r\nexit /b 0\r\n', 'U-M1'),
    // M2: the first out-move retries 500 attempts, not budget x 250.
    'U-M2': mutate(applyCmd, '\r\nif not defined HRA_MV1 if "%HRA_OS%"=="win32" set "HRA_MO=%HRA_B%"\r\n', '\r\nrem M2: the first out-move keeps HRA_MO=2\r\n', 'U-M2'),
    // M3: the in-move gets no attempt.
    'U-M3': mutate(applyCmd, '\r\n:movein3\r\nset "HRA_MO=2"\r\n', '\r\n:movein3\r\nset "HRA_MO=0"\r\n', 'U-M3'),
    // M4: a start file's rename gets no attempt.
    'U-M4': mutate(applyCmd, '\r\nset "HRA_MT=%HRA_R%%HRA_SN%"\r\nset "HRA_MO=2"\r\n', '\r\nset "HRA_MT=%HRA_R%%HRA_SN%"\r\nset "HRA_MO=0"\r\n', 'U-M4')
  }
}

/** The package.json name inside an app.asar (its pickled header, then the file), or null. */
export function asarPackageName(asar: string): string | null {
  let fd: number | null = null
  try {
    fd = fs.openSync(asar, 'r')
    const head = Buffer.alloc(16)
    fs.readSync(fd, head, 0, 16, 0)
    const headerSize = head.readUInt32LE(4)
    const jsonSize = head.readUInt32LE(12)
    if (jsonSize > 64 * 1024 * 1024) return null
    const json = Buffer.alloc(jsonSize)
    fs.readSync(fd, json, 0, jsonSize, 16)
    const entry = (JSON.parse(json.toString('utf8')) as { files?: Record<string, { offset?: string; size?: number }> }).files?.['package.json']
    if (!entry || typeof entry.offset !== 'string' || typeof entry.size !== 'number' || entry.size > 1024 * 1024) return null
    const bytes = Buffer.alloc(entry.size)
    fs.readSync(fd, bytes, 0, entry.size, 8 + headerSize + Number(entry.offset))
    const name = (JSON.parse(bytes.toString('utf8')) as { name?: unknown }).name
    return typeof name === 'string' ? name : null
  } catch {
    return null
  } finally {
    if (fd !== null) fs.closeSync(fd)
  }
}

interface WalkBuildModule {
  makeBuildCopy(o: { repo: string; rev: string; root: string; publicKeys: string[]; name?: string }): Promise<{ dir: string; commit: string; remove(): void }>
  buildWalkApps(o: { repo: string; dir: string; apps: Array<{ version: string; stub?: boolean; yamlRev?: string }> }): Promise<{ builds: WalkBuilt[] }>
  processesInside(dir: string): Array<{ pid: number; command: string }>
}
/** One build walk-build made: `yaml` the sha256 of the runtime-sources.yaml it bundles, or null. */
export interface WalkBuilt {
  kind: string
  version: string
  dir: string
  exe: string
  asar: string
  yaml: string | null
}

/**
 * P11b T11.6 (part 0's check of round 1's builder): the yaml each build bundles against the one it was asked for: vAp
 * (the app VAP) VAP_YAML_SHA256, b9849's; every other build `head`'s, the builds' commit's. Answers the problems, empty
 * when each is right. Pure.
 */
export function yamlProblems(built: ReadonlyArray<Pick<WalkBuilt, 'kind' | 'version' | 'yaml'>>, head: string): string[] {
  return built.flatMap((b) => {
    const want = b.kind === 'app' && b.version === VAP ? VAP_YAML_SHA256 : head
    return b.yaml === want ? [] : [`${b.kind} ${b.version} bundles the runtime-sources.yaml ${b.yaml ?? '(none)'}, not ${want}`]
  })
}

/**
 * Part 0 (rows.md §2): a build copy of HEAD keyed with a fresh test public key, vA, vB, vAp (P11b T11.6) and the stub
 * built offline, the builds and the seven update files kept in `<run>\builds\`, the copy removed. The private key lives
 * in this function's memory only. Each update file is read back by release 1's own trust core before it is kept. With
 * MULTI_VARIABLE set (MS-C, T6-O4): the public half written to `<run>\multi-key.pub` first, and after the seven files a
 * bounded wait for the other systems' builds, then U-F signed here.
 */
export async function makeBuilds(run: Run): Promise<BuildsManifest> {
  const walkBuild = (await import(pathToFileURL(join(REPO_ROOT, 'scripts', 'release', 'walk-build.mjs')).href)) as WalkBuildModule
  const signers = makeBundleSigners()
  const publicKey = signers.test.spki.toString('base64')
  // MS-C: the public half for the other systems' part 0, as early as can be (they build while this part 0 does). An
  // earlier part 0's inputs trust a key that is gone: they go.
  const multi = process.env[MULTI_VARIABLE] === '1'
  if (multi) {
    if (fs.existsSync(join(run.dir, MULTI_IN))) {
      run.log(`part 0 (MS-C): removing the ${MULTI_IN} folder an earlier part 0 left (its builds trust that part 0's key)`)
      fs.rmSync(join(run.dir, MULTI_IN), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
    run.log(`part 0 (MS-C): the public half of this part 0's test key written to ${redact(writeMultiKey(run.dir, publicKey))}`)
  }
  // A run folder that already holds builds (part 0 again, `reuseRun`) gets the new ones beside them; `adoptBuilds` swaps
  // them in once part 0's checks pass. A `builds-next\` left by a part 0 that failed goes first.
  let target = run.builds
  if (fs.existsSync(run.builds)) {
    target = join(run.dir, BUILDS_NEXT)
    if (fs.existsSync(target)) {
      run.log(`part 0: removing the ${BUILDS_NEXT} folder an earlier part 0 left`)
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
  fs.mkdirSync(target)
  const t0 = Date.now()
  const copy = await walkBuild.makeBuildCopy({ repo: REPO_ROOT, rev: 'HEAD', root: run.dir, publicKeys: [publicKey], name: 'copy' })
  run.time('make-build', Date.now() - t0)
  const t1 = Date.now()
  // P11b T11.6: vAp bundles VAP_YAML_REV's engine pins (walk-build's per-app yaml revision; round 1).
  const apps = [{ version: '0.1.66' }, { version: '0.1.67' }, { version: '0.1.65', yamlRev: VAP_YAML_REV }, { version: '0.1.67', stub: true }]
  const built = (await walkBuild.buildWalkApps({ repo: REPO_ROOT, dir: copy.dir, apps })).builds
  run.time('build vA, vB, vAp and the stub', Date.now() - t1)
  const head = sha256(committedBytes(copy.commit, RUNTIME_YAML))
  const wrongYaml = yamlProblems(built, head)
  if (wrongYaml.length > 0) throw new Error(`part 0: ${wrongYaml.join('; ')}`)
  run.log(`part 0: the bundled runtime-sources.yaml: vAp ${VAP_YAML_SHA256} (${VAP_YAML_REV}), every other build ${head} (${copy.commit})`)
  const keep = (label: 'vA' | 'vB' | 'vAp' | 'stub', kind: string, version: string): BuildFacts => {
    const b = built.find((x) => x.kind === kind && x.version === version)
    if (!b) throw new Error(`walk-build made no ${kind} ${version}`)
    const dir = join(target, label)
    fs.mkdirSync(dir)
    const exe = join(dir, exeName(version))
    fs.copyFileSync(b.exe, exe, fs.constants.COPYFILE_EXCL)
    const asar = join(dir, 'app.asar')
    fs.copyFileSync(b.asar, asar, fs.constants.COPYFILE_EXCL)
    return { exe, sha256: fileSha(exe)!, asar, yamlSha256: b.yaml }
  }
  const vA = keep('vA', 'app', VA)
  const vB = keep('vB', 'app', VB)
  const vAp = keep('vAp', 'app', VAP)
  const stub = keep('stub', 'stub', VB)
  // The start files, the apply scripts and the model manifests as this checkout holds them (B2: byte copies); vAp's
  // roots get the same manifests with the yaml it bundles.
  const launchers = join(target, 'launchers')
  const apply = join(target, 'apply')
  const manifests = join(target, 'model-manifests')
  const manifestsAp = join(target, 'model-manifests-vAp')
  fs.mkdirSync(launchers)
  fs.mkdirSync(apply)
  for (const name of START_FILES) fs.copyFileSync(join(REPO_ROOT, 'launchers', name), join(launchers, name), fs.constants.COPYFILE_EXCL)
  for (const name of ['apply.cmd', 'apply.sh']) fs.copyFileSync(join(REPO_ROOT, 'launchers', 'apply', name), join(apply, name), fs.constants.COPYFILE_EXCL)
  fs.cpSync(join(REPO_ROOT, 'model-manifests'), manifests, { recursive: true, errorOnExist: true })
  fs.cpSync(manifests, manifestsAp, { recursive: true, errorOnExist: true })
  const apYaml = committedBytes(VAP_YAML_REV, RUNTIME_YAML)
  if (sha256(apYaml) !== VAP_YAML_SHA256) throw new Error(`part 0: ${VAP_YAML_REV}'s runtime-sources.yaml reads ${sha256(apYaml)}, not ${VAP_YAML_SHA256}`)
  fs.writeFileSync(join(manifestsAp, 'runtime-sources.yaml'), apYaml)
  const applyCmd = fs.readFileSync(join(apply, 'apply.cmd'))
  const mutantText = mutants(applyCmd.toString('latin1'))
  for (const [id, text] of Object.entries(mutantText)) {
    fs.mkdirSync(join(target, 'mutants', id), { recursive: true })
    fs.writeFileSync(join(target, 'mutants', id, 'apply.cmd'), Buffer.from(text, 'latin1'), { flag: 'wx' })
  }
  // The seven update files, each checked by the trust core the apps run (envelope, then payload) before it is kept.
  const t2 = Date.now()
  const updatesDir = join(REPO_ROOT, 'apps', 'desktop', 'src', 'main', 'services', 'updates')
  const envelope = (await import(pathToFileURL(join(updatesDir, 'envelope.ts')).href)) as {
    parseKeySet(text: string): { valid: boolean; keys: unknown[] }
    verifyEnvelope(bytes: Buffer, keys: unknown[], running: string): { verified: boolean }
  }
  const payload = (await import(pathToFileURL(join(updatesDir, 'payload.ts')).href)) as {
    checkPayload(verified: unknown, input: Record<string, unknown>): { accepted: boolean; refusal?: unknown }
  }
  const version = (await import(pathToFileURL(join(updatesDir, 'version.ts')).href)) as { parseSemver(text: string): unknown }
  const marker = (JSON.parse(fs.readFileSync(join(updatesDir, 'keys.json'), 'utf8')) as { key_set: string }).key_set.split(':')[0]
  const keySet = envelope.parseKeySet(`${marker}:${publicKey}`)
  if (!keySet.valid) throw new Error('the test public key does not read as a key set')
  const issued = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const updates = {} as Record<UpdateId, UpdateFacts>
  for (const id of UPDATES) {
    const appExe = id === 'U-S' ? stub.exe : vB.exe
    const script = id === 'U-B' || id === 'U-S' ? applyCmd : Buffer.from(mutantText[id], 'latin1')
    const members = updateMembers(appExe, VB, script, launchers, apply)
    const { bytes, envelope: member0 } = updateFileBytes(signers, VB, issued, members)
    const verified = envelope.verifyEnvelope(member0, keySet.keys, VA)
    if (verified.verified !== true) throw new Error(`${id}: the trust core does not verify its envelope`)
    const accepted = payload.checkPayload(verified, {
      runningVersion: version.parseSemver(VA),
      driveAppVersion: null,
      rootApps: [],
      maxVersion: null,
      now: Date.now(),
      uiLanguage: 'en',
      os: 'win32',
      osVersion: release(),
      glibc: null
    })
    if (accepted.accepted !== true) throw new Error(`${id}: the trust core refuses its payload: ${JSON.stringify(accepted.refusal)}`)
    // P11b T11.6: vAp imports U-B (part 8's EP), so U-B must read as an update for it too.
    if (id === 'U-B') {
      const forAp = payload.checkPayload(envelope.verifyEnvelope(member0, keySet.keys, VAP), { ...hostInput('win32', release()), runningVersion: version.parseSemver(VAP) })
      if (forAp.accepted !== true) throw new Error(`U-B: the trust core refuses its payload for vAp ${VAP}: ${JSON.stringify(forAp.refusal)}`)
    }
    fs.mkdirSync(join(target, id))
    const file = join(target, id, UPDATE_FILE)
    fs.writeFileSync(file, bytes, { flag: 'wx' })
    updates[id] = { file, sha256: sha256(bytes), size: bytes.length, members: Object.fromEntries(members.map((m) => [m.name, sha256(m.data)])) }
    run.log(`part 0: ${id} written, ${bytes.length} bytes, sha256 ${sha256(bytes)}`)
  }
  run.time('the seven update files', Date.now() - t2)
  // MS-C (T6-O4): the other systems' builds, waited for while the key is in this memory, then U-F signed and read back by
  // the trust core on each system it carries. Not here within the bound: MS is NOT WALKED, with its reason.
  let uF: BuildsManifest['uF'] = null
  let multiLine = `not asked (${MULTI_VARIABLE} unset)`
  if (multi) {
    const t4 = Date.now()
    const came = await waitMultiInputs(run.dir, publicKey, { log: (line) => run.log(line) })
    run.time('MS-C wait for the other systems\u{2019} builds', Date.now() - t4)
    if ('notWalked' in came) {
      multiLine = came.notWalked
    } else {
      const { members, requires, systems } = ufMembers(vB.exe, VB, applyCmd, launchers, apply, came.inputs.map((i) => ({ system: i.system, data: fs.readFileSync(i.vB.file) })))
      const { bytes, envelope: member0 } = updateFileBytes(signers, VB, issued, members, requires)
      for (const [system, running] of systems.flatMap((s) => [VA, VAP].map((v) => [s, v] as const))) {
        const verified = envelope.verifyEnvelope(member0, keySet.keys, running)
        if (verified.verified !== true) throw new Error(`U-F: the trust core does not verify its envelope (${system}, ${running})`)
        const accepted = payload.checkPayload(verified, { ...hostInput(system, system === 'win32' ? release() : null), runningVersion: version.parseSemver(running) })
        if (accepted.accepted !== true) throw new Error(`U-F: the trust core refuses its payload on ${system} for ${running}: ${JSON.stringify(accepted.refusal)}`)
      }
      fs.mkdirSync(join(target, 'U-F'))
      const file = join(target, 'U-F', UPDATE_FILE)
      fs.writeFileSync(file, bytes, { flag: 'wx' })
      uF = { file, sha256: sha256(bytes), size: bytes.length, members: Object.fromEntries(members.map((m) => [m.name, sha256(m.data)])), systems, others: came.inputs }
      multiLine = `U-F signed: ${systems.join(', ')}`
      run.log(`part 0 (MS-C): U-F written, ${bytes.length} bytes, sha256 ${sha256(bytes)}, systems ${systems.join(', ')}`)
    }
    run.log(`part 0 (MS-C): ${multiLine}`)
  }
  // The copy goes once no process of it runs (walk-build's own wait already ran; this is the harness's check).
  const t3 = Date.now()
  const until = Date.now() + 60_000
  while (walkBuild.processesInside(copy.dir).length > 0) {
    if (Date.now() > until) throw new Error('processes of the build copy still run')
    await nap(500)
  }
  copy.remove()
  run.time('copy removal', Date.now() - t3)
  const manifest: BuildsManifest = { run: run.id, commit: copy.commit, publicKey, vA, vB, stub, updates, launchers, apply, manifests, vAp, manifestsAp, uF, multi: multiLine }
  fs.writeFileSync(join(target, 'builds.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' })
  return manifest
}

/** The trust core's host input for a walk check on `system` (no root apps, no drive version, no policy bound). The
 *  Linux one names the walk's WSL distribution's glibc (Ubuntu 24.04: 2.39), the macOS one macOS 14. */
function hostInput(system: WalkSystem, osVersion: string | null): Record<string, unknown> {
  const common = { driveAppVersion: null, rootApps: [], maxVersion: null, now: Date.now(), uiLanguage: 'en' }
  if (system === 'linux') return { ...common, os: 'linux', osVersion: null, glibc: '2.39' }
  return { ...common, os: system, osVersion: osVersion ?? '14.0', glibc: null }
}

// ---------------------------------------------------------------------------------------------------------------------
// P11b T11.6, MS-C (rulings T6-O4): the public key file and the other systems' builds

/** MS-C: part 0's public key file at the run folder's top, which the other systems' part 0 adds as a second key (round
 *  4); the walk branch carries it outside BUILD_PATHS. */
export const MULTI_KEY_FILE = 'multi-key.pub'
/** MS-C: where the orchestrator puts the other systems' builds (T6-O5's `gh run download`): `<run>\multi-in\<system>\`,
 *  each with the `builds.json` of that system's part 0 (which names the key it embedded as `multiKey`), its `vB\` and
 *  `vAp\` root artifacts, and a `ready` file written last. */
export const MULTI_IN = 'multi-in'
/** MS-C's bound on the wait, and its poll (T6-O4: the heavy slot is held meanwhile). */
export const MULTI_BOUND_MS = 60 * 60_000
export const MULTI_POLL_MS = 30_000

/**
 * MS-C (T6-O4: only the public half of the test key leaves part 0's memory): writes `<run>\multi-key.pub`, the one line
 * `<base64>` of `publicKey`, which must read as an Ed25519 public key (SPKI DER, re-exported to the same bytes) and as no
 * private key; anything else is a guard's refusal and nothing is written. An earlier part 0's file is replaced (its key
 * died with that part 0). Answers the file.
 */
export function writeMultiKey(runDir: string, publicKey: string): string {
  if (!onePublicKey(publicKey)) refuse(`MS-C: only an Ed25519 public key (SPKI) is written to ${MULTI_KEY_FILE}; nothing written`)
  const file = join(runDir, MULTI_KEY_FILE)
  fs.rmSync(file, { force: true })
  fs.writeFileSync(file, `${publicKey}\n`, { flag: 'wx' })
  return file
}
/** Whether `text` is the base64 of one Ed25519 public key (SPKI DER, re-exported to the same bytes) and of no private key. */
function onePublicKey(text: string): boolean {
  const der = Buffer.from(text, 'base64')
  let isPublic = false
  try {
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' })
    isPublic = key.asymmetricKeyType === 'ed25519' && key.export({ type: 'spki', format: 'der' }).equals(der) && der.toString('base64') === text
  } catch {
    isPublic = false
  }
  let isPrivate = false
  try {
    createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
    isPrivate = true
  } catch {
    isPrivate = false
  }
  return isPublic && !isPrivate
}
/**
 * MS-C (round 4, rulings 3): the box part 0's public key as the walk branch carries it (`multi-key.pub` at the checkout's
 * top), which the bash part 0 adds as its builds' second key, so that U-F (signed by the box) verifies on that system.
 * Answers the key; without the file, `absent` is MS NOT WALKED's reason (the box's MS rows then read it from the bash
 * builds.json). A file that holds anything but one Ed25519 public key on its one line (a private key above all) is a
 * guard's refusal: nothing is built. Reads only.
 */
export function readMultiKey(file: string): { key: string } | { absent: string } {
  if (!fs.existsSync(file)) return { absent: `MS NOT WALKED: no ${MULTI_KEY_FILE} in this checkout (the box part 0\u{2019}s public key; MS-C)` }
  const text = fs.readFileSync(file, 'utf8').replace(/\r?\n$/, '')
  if (text.includes('\n') || !onePublicKey(text)) refuse(`MS-C: ${MULTI_KEY_FILE} holds no single Ed25519 public key (SPKI, base64, one line); nothing is built`)
  return { key: text }
}

/** One other system's builds for U-F and the MS row: its vB and vAp root artifacts, each as its part 0 recorded it. */
export interface MultiInput {
  system: OtherApp['system']
  vB: { file: string; sha256: string }
  vAp: { file: string; sha256: string }
}
/**
 * MS-C: the other system's builds in `dir` (`<run>\multi-in\<system>\`, see MULTI_IN): its builds.json must name the
 * system and, as `multiKey`, `publicKey` (its builds embed part 0's key); its vB and vAp must be the root artifacts of
 * VB and VAP by their member names (OTHER_APP_NAME), each file's sha256 the one recorded there. Answers the input or the
 * first problem. Reads only.
 */
export function readMultiInput(dir: string, system: OtherApp['system'], publicKey: string): { input: MultiInput } | { problem: string } {
  let m: Record<string, unknown> | null = null
  try {
    const read = JSON.parse(fs.readFileSync(join(dir, 'builds.json'), 'utf8')) as unknown
    m = read !== null && typeof read === 'object' && !Array.isArray(read) ? (read as Record<string, unknown>) : null
  } catch {
    m = null
  }
  if (m === null) return { problem: `${system}: no builds.json that reads as a JSON object` }
  if (m.os !== system) return { problem: `${system}: its builds.json names the system ${JSON.stringify(m.os)}` }
  // Round 4: a bash part 0 whose checkout carried no multi-key.pub records multiKey null (its builds.json's `multi` says why).
  const which = m.multiKey === undefined ? 'absent' : m.multiKey === null ? 'null: that checkout had no box key' : 'another key'
  if (m.multiKey !== publicKey) return { problem: `${system}: its builds do not embed this part 0\u{2019}s key (multiKey ${which})` }
  const take = (label: 'vB' | 'vAp', version: string): { file: string; sha256: string } | string => {
    const b = m![label] as { exe?: unknown; sha256?: unknown } | undefined
    const name = typeof b?.exe === 'string' ? (b.exe.split(/[\\/]/).pop() ?? '') : ''
    const want = OTHER_APP_NAME[system](version)
    if (name !== want) return `${system}: its ${label} is ${name === '' ? 'not named' : name}, not ${want}`
    if (typeof b?.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(b.sha256)) return `${system}: its ${label} names no sha256`
    const file = join(dir, label, name)
    const seen = fileSha(file)
    if (seen !== b.sha256) return `${system}: ${label}\\${name} ${seen === null ? 'is missing' : `reads sha256 ${seen}`}, not its part 0\u{2019}s ${b.sha256}`
    return { file, sha256: b.sha256 }
  }
  const vB = take('vB', VB)
  if (typeof vB === 'string') return { problem: vB }
  const vAp = take('vAp', VAP)
  if (typeof vAp === 'string') return { problem: vAp }
  return { input: { system, vB, vAp } }
}
/**
 * MS-C (T6-O4, design §3.2 steps 5 and 6): waits for the other systems' builds in `<run>\multi-in\`, polled every
 * `everyMs` (30 s) up to `boundMs` (60 min). The Linux builds are needed: once their `ready` file is there they are read
 * (`readMultiInput`), and the macOS ones too when theirs is (a problem there leaves macOS out, logged). Answers the
 * inputs, or `notWalked` (MS is NOT WALKED, with its reason): the bound ran out, or the Linux builds have a problem.
 */
export async function waitMultiInputs(
  runDir: string,
  publicKey: string,
  o: { log: (line: string) => void; boundMs?: number; everyMs?: number; wait?: (ms: number) => Promise<void>; now?: () => number }
): Promise<{ inputs: MultiInput[]; polls: number } | { notWalked: string; polls: number }> {
  const boundMs = o.boundMs ?? MULTI_BOUND_MS
  const everyMs = o.everyMs ?? MULTI_POLL_MS
  const now = o.now ?? Date.now
  const wait = o.wait ?? nap
  const t0 = now()
  const ready = (system: OtherApp['system']): boolean => fs.existsSync(join(runDir, MULTI_IN, system, 'ready'))
  o.log(`MS-C: waiting up to ${Math.round(boundMs / 60_000)} min for the other systems\u{2019} builds in ${redact(join(runDir, MULTI_IN))} (polled every ${Math.round(everyMs / 1000)} s)`)
  for (let polls = 1; ; polls++) {
    if (ready('linux')) {
      const inputs: MultiInput[] = []
      for (const system of ['darwin', 'linux'] as const) {
        if (!ready(system)) {
          o.log(`MS-C: no ${system} builds came; U-F leaves ${system} out`)
          continue
        }
        const read = readMultiInput(join(runDir, MULTI_IN, system), system, publicKey)
        if ('problem' in read) {
          if (system === 'linux') return { notWalked: `MS NOT WALKED: ${read.problem}`, polls }
          o.log(`MS-C: ${read.problem}; U-F leaves ${system} out`)
          continue
        }
        inputs.push(read.input)
      }
      o.log(`MS-C: the builds of ${inputs.map((i) => i.system).join(' and ')} came after ${Math.round((now() - t0) / 1000)} s (${polls} polls)`)
      return { inputs, polls }
    }
    if (now() - t0 >= boundMs) return { notWalked: `MS NOT WALKED: the Linux builds did not come within ${Math.round(boundMs / 60_000)} min (MS-C\u{2019}s bound, T6-O4)`, polls }
    await wait(everyMs)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// P11b T11.6: the engine rows' means (design §2: the offline archives, the network switch, the work folders)

/** One engine archive for the file way, as `fetchEngineArchives` holds it. */
export interface EngineArchive {
  os: RuntimeOs
  backend: string
  url: string
  sha256: string
  bytes: number
  file: string
  /** False: a file an earlier fetch of this run left, its sha256 checked again. */
  fetched: boolean
}
/** The hosts an engine archive's fetch may reach (C39, C41: github.com/ggml-org's release assets): the yaml's own host,
 *  and the release-asset hosts GitHub redirects a download to. */
export const ENGINE_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'] as const
const ENGINE_URL = /^https:\/\/github\.com\/ggml-org\/llama\.cpp\/releases\/download\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/
const ENGINE_FETCH_MS = 10 * 60_000

/**
 * Design §2 "The offline archives" (C39, C41; R-6): the llama.cpp archives `yamlText` (a runtime-sources.yaml, read by
 * the app's own validator) pins for `os`, fetched once per run into `<run>\engine-files\<pin>\<name>`. Only a yaml URL
 * of github.com/ggml-org/llama.cpp's release of that pin is fetched, over https, and a redirect is followed (at most 5)
 * only to an ENGINE_HOSTS host over https; the bytes go to `<name>.part` and become the file only when their sha256 (and
 * the size the yaml pins, when it does) is the yaml's, else the part is deleted and the fetch throws. A file an earlier
 * fetch left is checked again, never fetched twice. Each archive is logged: its URL, the hosts it came from, its size,
 * sha256 and time. `get` is the fetch (Node's unless given).
 */
export async function fetchEngineArchives(runDir: string, yamlText: string, os: RuntimeOs, o: { log: (line: string) => void; get?: typeof fetch }): Promise<EngineArchive[]> {
  const get = o.get ?? fetch
  const read = validateRuntimeSources(parseYaml(yamlText))
  if (!read.ok || read.sources === undefined) throw new Error(`the engine pins do not read as a runtime-sources.yaml: ${(read.errors ?? [])[0] ?? 'no reason given'}`)
  const pin = read.sources.version
  const builds = read.sources.builds.filter((b) => b.os === os)
  if (builds.length === 0) throw new Error(`the engine pins name no ${os} archive of llama.cpp ${pin}`)
  for (const b of builds) {
    const m = ENGINE_URL.exec(b.url)
    if (m === null || m[1] !== pin) refuse(`an engine archive is fetched only from github.com/ggml-org/llama.cpp\u{2019}s release ${pin}: ${b.url}`)
  }
  const dir = join(runDir, 'engine-files', pin)
  fs.mkdirSync(dir, { recursive: true })
  const out: EngineArchive[] = []
  for (const b of builds) {
    const name = ENGINE_URL.exec(b.url)![2]!
    const file = join(dir, name)
    const t0 = Date.now()
    if (fs.existsSync(file)) {
      const seen = fileSha(file)
      if (seen !== b.sha256) throw new Error(`the engine archive ${name} an earlier fetch of this run left reads sha256 ${seen ?? 'not read'}, not the yaml\u{2019}s ${b.sha256}`)
      const bytes = fs.statSync(file).size
      out.push({ os, backend: b.backend, url: b.url, sha256: b.sha256, bytes, file, fetched: false })
      o.log(`engine archive ${name}: kept from an earlier fetch of this run, ${bytes} bytes, sha256 ${b.sha256} checked again`)
      continue
    }
    let url = new URL(b.url)
    const hosts = [url.host]
    let res: Response | null = null
    for (let hop = 0; ; hop++) {
      res = await get(url.href, { redirect: 'manual', signal: AbortSignal.timeout(ENGINE_FETCH_MS) })
      if (res.status < 300 || res.status > 399) break
      const location = res.headers.get('location')
      await res.body?.cancel()
      const next = location === null ? null : new URL(location, url)
      if (next === null || next.protocol !== 'https:' || !(ENGINE_HOSTS as readonly string[]).includes(next.host) || hop >= 4) {
        refuse(`the fetch of ${name} was sent ${next === null ? 'nowhere' : `to ${next.protocol}//${next.host}`}, not to ${ENGINE_HOSTS.join(' or ')} over https (hop ${hop + 1})`)
      }
      url = next!
      hosts.push(url.host)
    }
    if (res === null || res.status !== 200 || res.body === null) throw new Error(`the fetch of ${name} answered ${res === null ? 'nothing' : res.status}`)
    const part = `${file}.part`
    const hash = createHash('sha256')
    let bytes = 0
    const fd = fs.openSync(part, 'wx')
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk)
        bytes += chunk.length
        fs.writeSync(fd, chunk)
      }
    } finally {
      fs.closeSync(fd)
    }
    const got = hash.digest('hex')
    if (got !== b.sha256 || (b.sizeBytes !== undefined && bytes !== b.sizeBytes)) {
      fs.rmSync(part, { force: true })
      throw new Error(`the fetched ${name} is ${bytes} bytes, sha256 ${got}, not the yaml\u{2019}s ${b.sizeBytes ?? 'unpinned size'} bytes, sha256 ${b.sha256}; deleted`)
    }
    fs.renameSync(part, file)
    out.push({ os, backend: b.backend, url: b.url, sha256: got, bytes, file, fetched: true })
    o.log(`engine archive fetched: ${b.url} from ${hosts.join(' > ')}, ${bytes} bytes, sha256 ${got}, ${Date.now() - t0} ms`)
  }
  return out
}

/** The page call of `setNetwork` (the DevTools page of a bare start, or a stand-in with its `eval`). */
export type PageEval = Pick<Page, 'eval'>
/**
 * Design §2 (as P8 step 2 R4 did): the app's network switch set to `allow` through `window.api.updateSettings`, then read
 * back through `window.api.getSettings`; a switch that does not read `allow` both times throws, so an offline row never
 * runs online unseen.
 */
export async function setNetwork(page: PageEval, allow: boolean): Promise<void> {
  const said = await page.eval<{ allowNetwork?: unknown } | null>(`window.api.updateSettings({ allowNetwork: ${allow} }).then((s) => ({ allowNetwork: s.allowNetwork }))`)
  const back = await page.eval<{ allowNetwork?: unknown } | null>('window.api.getSettings().then((s) => ({ allowNetwork: s.allowNetwork }))')
  if (said?.allowNetwork !== allow || back?.allowNetwork !== allow) {
    throw new Error(`the app\u{2019}s network switch is not ${allow ? 'on' : 'off'}: it answered ${JSON.stringify(said)} and reads ${JSON.stringify(back)}`)
  }
}

/** What `watchEngineFolders` saw: each work name's first and last sighting (ms since the watch began), the names new
 *  since it began, and its passes. */
export interface EngineFoldersSeen {
  download: { first: number; last: number } | null
  newFolder: { first: number; last: number } | null
  pinFolder: { first: number; last: number } | null
  others: string[]
  passes: number
}
/**
 * Design §2 (EP, EI, ED): watches `dir` (`<root>\runtime\llama.cpp`) every `everyMs` (50 ms) for the work names of an
 * install of `pin` on `os` (record §6.6): `<os>@<pin>.download`, `<os>@<pin>.new` and the pin folder `<os>@<pin>`, each
 * with its first and last sighting, and any other name new since the watch began. Reads only (the folder's listing).
 * `seen(name)` answers whether a name was ever listed; `stop()` ends the watch and answers what it saw.
 */
export function watchEngineFolders(dir: string, os: string, pin: string, everyMs = 50): { seen(name: string): boolean; stop(): EngineFoldersSeen } {
  const t0 = Date.now()
  const list = (): string[] => {
    try {
      return fs.readdirSync(dir)
    } catch {
      return []
    }
  }
  const before = new Set(list())
  const names = { download: `${os}@${pin}.download`, newFolder: `${os}@${pin}.new`, pinFolder: `${os}@${pin}` } as const
  const out: EngineFoldersSeen = { download: null, newFolder: null, pinFolder: null, others: [], passes: 0 }
  const ever = new Set<string>()
  const pass = (): void => {
    const at = Date.now() - t0
    out.passes++
    for (const name of list()) {
      ever.add(name)
      const key = (Object.keys(names) as Array<keyof typeof names>).find((k) => names[k] === name)
      if (key !== undefined) out[key] = { first: out[key]?.first ?? at, last: at }
      else if (!before.has(name) && !out.others.includes(name)) out.others.push(name)
    }
  }
  pass()
  const timer = setInterval(pass, everyMs)
  return {
    seen: (name) => ever.has(name),
    stop: () => {
      clearInterval(timer)
      pass()
      return out
    }
  }
}

/** What `removeAtSize` removed: the copy's name, when it was first seen whole and when its removal went through. */
export interface RemovedAtSize {
  name: string
  wholeAt: number
  removedAt: number
  /** The codes of the removals Windows refused first (a copy still open without delete sharing), each once. */
  refused: string[]
}
/**
 * PF-AV, r6-3 (T8.8 r6 :103; P11b T11.6 round 4b-1): the stand-in for a scanner that takes the file way's copy "between
 * flush and hash". Watches `dir` (a pin's `<os>@<pin>.download`, which may not exist yet) every `everyMs` and removes the
 * first `incoming-<n>` whose size is one of `sizes`: the file way writes that many bytes, then flushes and closes the copy
 * before it hashes it (engine-files.ts copyOne), so a part-written copy is left alone. A removal Windows refuses is tried
 * again on the next pass. The watch ends after its one removal or at `stop()`, which answers what it removed (null:
 * nothing came whole). Removes nothing else.
 */
export function removeAtSize(dir: string, sizes: readonly number[], everyMs = 5): { passes(): number; stop(): Promise<RemovedAtSize | null> } {
  let passes = 0
  let done: RemovedAtSize | null = null
  let stopped = false
  const refused: string[] = []
  let whole: { name: string; at: number } | null = null
  const pass = (): void => {
    passes++
    let names: string[]
    try {
      names = fs.readdirSync(dir)
    } catch {
      return
    }
    for (const name of names.filter((n) => /^incoming-\d+$/.test(n)).sort()) {
      const size = fs.statSync(join(dir, name), { throwIfNoEntry: false })?.size
      if (size === undefined || !sizes.includes(size)) continue
      if (whole?.name !== name) whole = { name, at: Date.now() }
      try {
        fs.unlinkSync(join(dir, name))
        done = { name, wholeAt: whole.at, removedAt: Date.now(), refused: [...refused] }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? String(err)
        if (code === 'ENOENT') continue
        if (!refused.includes(code)) refused.push(code)
      }
      return
    }
  }
  const loop = (async (): Promise<void> => {
    while (!stopped && done === null) {
      pass()
      await nap(everyMs)
    }
  })()
  return {
    passes: () => passes,
    stop: async () => {
      stopped = true
      await loop
      return done
    }
  }
}

/** An engine copy's install marker (runtime-download.ts stageEngineInstall: written last inside a staged copy). */
const ENGINE_MARKER = '.hilbertraum-runtime.json'
/** An engine folder's tree for `engineFolders`: each file's sha256, each folder `dir`, and each link (Linux's `.so` names,
 *  T11.3l 6.13's "links kept") as `link <its target>`, never followed (W3's `treeHashes` refuses a link). Reads only. */
function engineTree(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (rel: string): void => {
    for (const e of fs.readdirSync(join(dir, ...rel.split('/').filter((x) => x !== '')), { withFileTypes: true })) {
      const r = rel === '' ? e.name : `${rel}/${e.name}`
      const path = join(dir, ...r.split('/'))
      const st = fs.lstatSync(path)
      if (st.isSymbolicLink()) out.set(r, `link ${fs.readlinkSync(path)}`)
      else if (st.isDirectory()) {
        out.set(r, 'dir')
        walk(r)
      } else out.set(r, fileSha(path) ?? 'not read')
    }
  }
  walk('')
  return out
}
/** Every top-level entry of `llamaDir` (`<root>\runtime\llama.cpp`) with its tree's hashes (`engineTree`; a file or a
 *  link as one entry under the name ''): what `pinFolderProblems` compares after an install. Reads only. */
export function engineFolders(llamaDir: string): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>()
  if (!fs.existsSync(llamaDir)) return out
  for (const e of fs.readdirSync(llamaDir, { withFileTypes: true })) {
    const path = join(llamaDir, e.name)
    if (e.isSymbolicLink()) out.set(e.name, new Map([['', `link ${fs.readlinkSync(path)}`]]))
    else out.set(e.name, e.isDirectory() ? engineTree(path) : new Map([['', fileSha(path) ?? 'not read']]))
  }
  return out
}
/**
 * Rulings 3 fact 1, checks 1 to 3 of every engine row (design §2; record §6.6's pin-folder mode): after an install of
 * `pin` on `os` under `llamaDir`, (1) the pin folder `<os>@<pin>` is complete, every file its marker records there with
 * the marker's sha256 (and so is its `cpu` net, when it has one); (2) each marker names `pin`; no `<os>@<pin>.new` or
 * `.download` is left; (3) every entry of `before` (`engineFolders` before the install: `<os>`, a sibling, an earlier
 * pin folder) is byte-identical, and nothing new stands beside the pin folder. Answers the problems, empty when all
 * hold. Reads only. Check 4, the app's own engine check, is the row's (through the app).
 */
export function pinFolderProblems(llamaDir: string, os: string, pin: string, before: ReadonlyMap<string, ReadonlyMap<string, string>>): string[] {
  const p: string[] = []
  const name = `${os}@${pin}`
  const marked = (dir: string, what: string): void => {
    let m: { version?: unknown; binaries?: unknown } | null = null
    try {
      m = JSON.parse(fs.readFileSync(join(dir, ENGINE_MARKER), 'utf8')) as { version?: unknown; binaries?: unknown }
    } catch {
      m = null
    }
    if (m === null || typeof m !== 'object') {
      p.push(`${what}: no marker`)
      return
    }
    if (m.version !== pin) p.push(`${what}: its marker names ${String(m.version)}, not ${pin}`)
    const files = m.binaries !== null && typeof m.binaries === 'object' ? Object.entries(m.binaries as Record<string, unknown>) : []
    if (files.length === 0) p.push(`${what}: its marker records no file`)
    for (const [key, sha] of files) {
      const seen = fileSha(join(dir, ...key.split('/')))
      if (seen === null) p.push(`${what}: ${key} is missing`)
      else if (typeof sha !== 'string' || seen !== sha.toLowerCase()) p.push(`${what}: ${key} differs from its marker`)
    }
  }
  const dir = join(llamaDir, name)
  if (!fs.existsSync(dir)) p.push(`${name} is missing`)
  else {
    marked(dir, name)
    if (fs.existsSync(join(dir, 'cpu'))) marked(join(dir, 'cpu'), `${name}\\cpu`)
  }
  for (const work of ['.new', '.download']) if (fs.existsSync(join(llamaDir, `${name}${work}`))) p.push(`${name}${work} is left`)
  const now = engineFolders(llamaDir)
  for (const [entry, hashes] of before) {
    const seen = now.get(entry)
    if (seen === undefined) {
      p.push(`${entry} is gone`)
      continue
    }
    const changed = [...hashes].filter(([rel, sha]) => seen.get(rel) !== sha).map(([rel]) => rel)
    const added = [...seen.keys()].filter((rel) => !hashes.has(rel))
    if (changed.length + added.length > 0) p.push(`${entry} changed: ${[...changed, ...added].slice(0, 5).join(', ')}`)
  }
  for (const entry of now.keys()) if (entry !== name && !before.has(entry) && !entry.startsWith(`${name}.`)) p.push(`a new entry ${entry}`)
  return p
}

/**
 * r1-4 (T8.8 r1 :152-153; P11b T11.6 round 4b-1, every PF row): how `realpathSync.native` reads the entry `name` under
 * `familyDir` (`<root>\runtime\llama.cpp`, spelled as the app spells it) on this medium, as the app's containment test
 * reads a pin folder (workspace-vault.ts folderContainment): `inside` when its real path is the family folder's real path
 * joined with `name`, compared without case on Windows; `outside` (a link, a junction, a name the medium reads elsewhere);
 * `missing`. `real` is the real path read (the case the disk keeps). Reads only.
 */
export function realInside(familyDir: string, name: string): { verdict: 'inside' | 'outside' | 'missing'; real: string | null } {
  let real: string
  try {
    real = fs.realpathSync.native(join(familyDir, name))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { verdict: 'missing', real: null }
    throw err
  }
  const key = (path: string): string => (process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path))
  return { verdict: key(real) === key(join(fs.realpathSync.native(familyDir), name)) ? 'inside' : 'outside', real }
}

// ---------------------------------------------------------------------------------------------------------------------
// P11b T11.6: the WSL start of a multi-system root (rulings T6-O2 = W3)

/** The WSL distribution the walk starts the Linux app in (design §3.1). */
export const WSL_DISTRO = 'Ubuntu-24.04'
/** W3: a folder on C: as WSL names it (`/mnt/c/...`). Any other drive is refused: E: is never mounted as root, the
 *  root is copied to the run folder on C: first. Pure. */
export function wslPath(winPath: string): string {
  if (!/^[Cc]:\\[^\\]/.test(winPath)) refuse(`W3: only a folder on C: is started in WSL (E: is never mounted): ${redact(winPath)}`)
  const parts = winPath.slice(3).replace(/\\+$/, '').split('\\')
  if (parts.some((p) => p === '' || p === '.' || p === '..' || /[:*?"<>|\0]/.test(p))) refuse(`W3: an empty, . or .. segment or a reserved character: ${redact(winPath)}`)
  return `/mnt/c/${parts.join('/')}`
}
/** The Linux app's scratch home in WSL (design §3.3 step 5): `/tmp/hr-walk-<run>`. */
export function wslHome(run: string): string {
  if (!/^[0-9a-f]{12}$/.test(run)) refuse(`no run id: ${run}`)
  return `/tmp/hr-walk-${run}`
}
/**
 * W3 (design §3.3 step 5): wsl.exe's arguments that start the root copy `copyDir`'s `start-hilbertraum.sh` from that
 * folder, in a new session (`setsid -w`, so the shell's pid names the start's whole process group and wsl.exe stays
 * until it ends), which first prints `pid=<its pid>`, then runs the start file with an environment of its own: HOME and
 * XDG_* under `wslHome(run)`, the display WSLg serves, nothing of Windows'. Pure.
 */
export function wslStartArgv(copyDir: string, run: string): string[] {
  const home = wslHome(run)
  const dirs = ['home', 'config', 'cache', 'data', 'state'].map((d) => `${home}/${d}`)
  const env = [`HOME=${home}/home`, `XDG_CONFIG_HOME=${home}/config`, `XDG_CACHE_HOME=${home}/cache`, `XDG_DATA_HOME=${home}/data`, `XDG_STATE_HOME=${home}/state`, 'DISPLAY=:0', 'LANG=C.UTF-8', 'PATH=/usr/local/bin:/usr/bin:/bin']
  const script = `mkdir -p ${dirs.join(' ')} && echo pid=$$ && exec env -i ${env.join(' ')} ./start-hilbertraum.sh`
  return ['-d', WSL_DISTRO, '--cd', wslPath(copyDir), '--exec', 'setsid', '-w', 'bash', '-c', script]
}
/** W3: wsl.exe's arguments that end the process group a `wslStartArgv` start printed (`pid=<n>`), and nothing else: a
 *  pid that names no such group (0, 1, a negative, not a whole number, above Linux's limit) is refused. Pure. */
export function wslKillArgv(pid: number): string[] {
  if (!Number.isSafeInteger(pid) || pid < 2 || pid > 4_194_304) refuse(`W3: no process group of a WSL start: ${String(pid)}`)
  return ['-d', WSL_DISTRO, '--exec', 'kill', '-TERM', '--', `-${pid}`]
}
/**
 * W3 (T11.6 fix 6b): wsl.exe's arguments that end every process of the run's Linux starts still running in WSL, and
 * nothing else: those whose environment holds exactly `HOME=<wslHome(run)>/home` (the start's `env -i` gives it; every
 * child inherits it, and only a start of this run has it). The apply's restart of vB runs in a session of its own
 * (round 5's MS-K: the start's group ended, vB ran on for two hours and kept WSL up). TERM, up to 10 s, then KILL;
 * prints `swept=<n> left=<m>`. Pure.
 */
export function wslSweepArgv(run: string): string[] {
  const home = `HOME=${wslHome(run)}/home`
  const script = [
    `h='${home}'`,
    `list() { for e in /proc/[0-9]*/environ; do p=\${e#/proc/}; p=\${p%/environ}; [ "$p" = "$$" ] && continue; { tr '\\0' '\\n' < "$e"; } 2>/dev/null | grep -qxF "$h" && echo "$p"; done; }`,
    'first=$(list); set -- $first; n=$#',
    '[ -n "$first" ] && kill -TERM $first 2>/dev/null',
    'for i in $(seq 20); do [ -z "$(list)" ] && break; sleep 0.5; done',
    'left=$(list); [ -n "$left" ] && kill -KILL $left 2>/dev/null && sleep 1',
    'set -- $(list); echo "swept=$n left=$#"'
  ].join('\n')
  return ['-d', WSL_DISTRO, '--exec', 'bash', '-c', script]
}
/** `wslSweepArgv`'s answer: the processes found and those left after KILL; null when it printed no such line. */
export function wslSweepCounts(out: string): { swept: number; left: number } | null {
  const m = /(?:^|\n)swept=(\d+) left=(\d+)\s*$/.exec(out.trim())
  return m === null ? null : { swept: Number(m[1]), left: Number(m[2]) }
}
/** Every file under `dir` by its '/'-separated relative path, with its sha256 (a folder as `dir`); a link is refused. */
export function treeHashes(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (rel: string): void => {
    for (const e of fs.readdirSync(join(dir, ...rel.split('/').filter((x) => x !== '')), { withFileTypes: true })) {
      const r = rel === '' ? e.name : `${rel}/${e.name}`
      const st = fs.lstatSync(join(dir, ...r.split('/')))
      if (st.isSymbolicLink()) refuse(`W3: a link in the tree: ${redact(join(dir, ...r.split('/')))}`)
      if (st.isDirectory()) {
        out.set(r, 'dir')
        walk(r)
      } else out.set(r, fileSha(join(dir, ...r.split('/'))) ?? 'not read')
    }
  }
  walk('')
  return out
}
/** W3 (rulings 3, T6-O2): the differences of the tree `copy` from `source`: a file or folder missing, extra, or with
 *  other bytes. Empty when the copy is byte-identical. Reads only. */
export function treeDifferences(source: string, copy: string): string[] {
  const a = treeHashes(source)
  const b = treeHashes(copy)
  const out: string[] = []
  for (const [rel, sha] of a) {
    if (!b.has(rel)) out.push(`missing in the copy: ${rel}`)
    else if (b.get(rel) !== sha) out.push(`other bytes in the copy: ${rel}`)
  }
  for (const rel of b.keys()) if (!a.has(rel)) out.push(`extra in the copy: ${rel}`)
  return out
}
/** W3: the root `source` (on E:) copied into the new folder `copy` (in the run folder on C:), then compared file by file;
 *  any difference is a guard's refusal. Answers the number of files and folders compared. */
export function copyForWsl(source: string, copy: string): number {
  checkPlace(copy, 'new-root')
  fs.cpSync(source, copy, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
  const diff = treeDifferences(source, copy)
  if (diff.length > 0) refuse(`W3: the copy for WSL differs from its root (${diff.length}): ${diff.slice(0, 5).join('; ')}`)
  return treeHashes(copy).size
}

// ---------------------------------------------------------------------------------------------------------------------
// P11b T11.0b (the visit kit, A2; lists.md §5): two roots kept for the travel stick

/** One kept root in KIT_RECORD: its folder in the stick's walk run folder, the row that kept it, its tree's digest
 *  (`treeDigest`) with its counts, and when it was recorded. */
export interface KitEntry {
  folder: string
  row: string
  tree: string
  files: number
  folders: number
  bytes: number
  at: string
}
/** KIT_RECORD: the run and its kept roots by their name on the travel stick. */
export interface KitRecord {
  run: string
  kept: Partial<Record<KitName, KitEntry>>
}

/** Whether this part keeps the kit's roots (KIT_VARIABLE): unset or empty, no; `1` on part 8, yes. `1` on any other part,
 *  and any other value, is a guard's refusal (the part stops at its open). Pure. */
export function kitRequested(part: string, value: string | undefined = process.env[KIT_VARIABLE]): boolean {
  if (value === undefined || value === '') return false
  if (value !== '1') refuse(`${KIT_VARIABLE} is 1 or unset, not ${JSON.stringify(value)}`)
  if (part !== '8') refuse(`${KIT_VARIABLE} is part 8\u{2019}s only (MS and MS-K keep the travel stick\u{2019}s roots), not part ${part}\u{2019}s`)
  return true
}

/** The folder the kit root `name` of run `run` is kept in: `<stick's walk folder>\<run>\<MS-kit or MS-K-kit>` (leg E's
 *  run folder, STICK_VARIABLE; `stickParent` refuses any other walk folder). Pure. */
export function kitFolder(name: KitName, run: string): string {
  const stick = process.env[STICK_VARIABLE] ?? ''
  if (stick === '') refuse(`a kit root needs ${STICK_VARIABLE} (the stick\u{2019}s walk folder)`)
  if (!/^[0-9a-f]{12}$/.test(run)) refuse(`no run id: ${run}`)
  return join(stickParent(stick), run, KIT_ROOTS[name].folder)
}

/** The guard on a kit root (A2): `dir` must be exactly its `kitFolder`, inside the allowed parents, in a run folder that
 *  holds this run's marker. A root anywhere else (the run folder on C:, which the final teardown removes; a folder deeper
 *  down; another run's folder) is a guard's refusal. Answers the stick's walk run folder. Reads only the marker. */
export function kitPlace(name: KitName, dir: string, run: string): string {
  const want = kitFolder(name, run)
  if (!isAbsolute(dir) || comparable(dir) !== comparable(want)) refuse(`the kit root ${name} lies at ${redact(want)}, not at ${redact(dir)}`)
  if (!allowedParents().some((p) => inside(p, dir))) refuse(`a kit root outside the allowed parents: ${redact(dir)}`)
  const runDir = dirname(want)
  let marker: { run?: unknown } | null = null
  try {
    marker = JSON.parse(fs.readFileSync(join(runDir, RUN_MARKER), 'utf8')) as { run?: unknown }
  } catch {
    marker = null
  }
  if (marker?.run !== run) refuse(`the stick\u{2019}s walk run folder ${redact(runDir)} holds no marker of run ${run}`)
  return runDir
}

/**
 * A tree's digest, as the visit kit's travel-stick.ps1 computes it too (A2): one line per file and folder below `dir`,
 * `<path>` TAB `<the file's sha256, lower case, or dir>` (the path relative to `dir`, '/'-separated), the lines sorted by
 * UTF-16 code unit (.NET's ordinal order), each ended by LF, the whole as UTF-8 hashed by sha256; with the number of
 * files and folders and the files' bytes. A link is a guard's refusal. Each file is read in pieces (a model file is larger
 * than one Buffer). Reads only.
 */
export function treeDigest(dir: string): { digest: string; files: number; folders: number; bytes: number } {
  const lines: string[] = []
  const buf = Buffer.alloc(4 << 20)
  let files = 0
  let folders = 0
  let bytes = 0
  const walkDir = (rel: string): void => {
    for (const e of fs.readdirSync(join(dir, ...rel.split('/').filter((x) => x !== '')), { withFileTypes: true })) {
      const r = rel === '' ? e.name : `${rel}/${e.name}`
      const path = join(dir, ...r.split('/'))
      const st = fs.lstatSync(path)
      if (st.isSymbolicLink()) refuse(`a link in a kit root: ${redact(path)}`)
      if (st.isDirectory()) {
        folders++
        lines.push(`${r}\tdir`)
        walkDir(r)
        continue
      }
      if (!st.isFile()) refuse(`no plain file in a kit root: ${redact(path)}`)
      const h = createHash('sha256')
      const fd = fs.openSync(path, 'r')
      try {
        for (let n = fs.readSync(fd, buf, 0, buf.length, null); n > 0; n = fs.readSync(fd, buf, 0, buf.length, null)) h.update(buf.subarray(0, n))
      } finally {
        fs.closeSync(fd)
      }
      files++
      bytes += st.size
      lines.push(`${r}\t${h.digest('hex')}`)
    }
  }
  walkDir('')
  lines.sort()
  return { digest: createHash('sha256').update(lines.map((l) => `${l}\n`).join(''), 'utf8').digest('hex'), files, folders, bytes }
}

/** What stands already of the kit root `name` in this run (its folder, or its entry in KIT_RECORD), as a line, or null:
 *  a row that would keep it again ends at its start (the walk never replaces nor deletes a kept root). Reads only. */
export function kitStands(name: KitName, run: string): string | null {
  const dir = kitFolder(name, run)
  if (fs.existsSync(dir)) return `the kit root ${name} stands at ${redact(dir)} from an earlier row of run ${run}: the walk never deletes it; start a new run to keep another`
  try {
    const record = JSON.parse(fs.readFileSync(join(dirname(dir), KIT_RECORD), 'utf8')) as KitRecord
    if (record.kept?.[name] !== undefined) return `${KIT_RECORD} of run ${run} records the kit root ${name} already`
  } catch {
    // no record yet
  }
  return null
}

/** MS-K's kept copy (A2): the parked root `source` copied into the new folder `kitFolder('resume', run)`, then compared
 *  file by file (`treeDifferences`); a difference is a guard's refusal. */
export function copyForKit(source: string, run: string): string {
  const copy = kitFolder('resume', run)
  kitPlace('resume', copy, run)
  checkPlace(copy, 'new-root')
  if (fs.existsSync(copy)) refuse(`the kit copy ${redact(copy)} exists already`)
  fs.cpSync(source, copy, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
  const diff = treeDifferences(source, copy)
  if (diff.length > 0) refuse(`the kit copy differs from its root (${diff.length}): ${diff.slice(0, 5).join('; ')}`)
  return copy
}

/** A kit root recorded (A2): its tree's digest (`treeDigest`) into KIT_RECORD in the stick's walk run folder, under
 *  `name`. A name the record holds already is a guard's refusal: a kept root is never replaced. Answers the entry, which
 *  the row writes into the run's facts. */
export function kitKeep(name: KitName, dir: string, run: string): KitEntry {
  const runDir = kitPlace(name, dir, run)
  const path = join(runDir, KIT_RECORD)
  checkPlace(path, 'delete')
  let record: KitRecord = { run, kept: {} }
  if (fs.existsSync(path)) {
    record = JSON.parse(fs.readFileSync(path, 'utf8')) as KitRecord
    if (record.run !== run) refuse(`${redact(path)} is another run\u{2019}s record`)
    if (record.kept?.[name] !== undefined) refuse(`${redact(path)} records ${name} already: a kept root is never replaced`)
  }
  const t = treeDigest(dir)
  const entry: KitEntry = { folder: KIT_ROOTS[name].folder, row: KIT_ROOTS[name].row, tree: t.digest, files: t.files, folders: t.folders, bytes: t.bytes, at: new Date().toISOString() }
  record = { run, kept: { ...(record.kept ?? {}), [name]: entry } }
  fs.writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`)
  return entry
}
/** The run's facts line of a kit root (A2). Pure. */
export const kitFact = (part: string, name: KitName, dir: string, k: KitEntry): string =>
  `part ${part} ${k.row}: kept for the travel stick as ${name}: ${redact(dir)}, tree ${k.tree} (${k.files} files, ${k.folders} folders, ${k.bytes} bytes)`

// ---------------------------------------------------------------------------------------------------------------------
// #1107 (FU-P8-1): a stalled start retried once

/** A start that reached no window within its budget (#1107: a stub that stalls before its main, W2-NA, KF), thrown by
 *  `follow` and `followAny` after the stall's capture: its kind, the exe, the stub's pid and the time it took. */
export class StartStall extends Error {
  constructor(
    message: string,
    readonly kind: AppRun['kind'],
    readonly exe: string,
    readonly stubPid: number,
    readonly ms: number
  ) {
    super(message)
  }
}
/**
 * #1107: `start`, and on a stall (StartStall) of a BX or SF start with the walk's own budget, `again` once (the stalled
 * start's tree ended and the same file started again); a second stall throws as it is. An AP or RS stall is never
 * retried: its message is labelled so the row is re-run alone. A start whose row set its budget (`rowBudget`: a timing
 * row, a recovery's moment) and any other error pass unchanged. Answers the start and the stall that was retried (null:
 * none).
 */
export async function stallRetried<T>(kind: AppRun['kind'], rowBudget: boolean, start: () => Promise<T>, again: ((stall: StartStall) => Promise<T>) | null): Promise<{ app: T; retried: StartStall | null }> {
  try {
    return { app: await start(), retried: null }
  } catch (err) {
    if (!(err instanceof StartStall)) throw err
    if (kind === 'AP' || kind === 'RS') {
      err.message = `${err.message} (#1107: a stalled ${kind} start is not retried; re-run this row alone)`
      throw err
    }
    if (rowBudget || again === null) throw err
    return { app: await again(err), retried: err }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Roots (B5)

/** A: a folder in the run folder under the temp folder; N: the non-ASCII one there; E: the stick's walk folder (part 3);
 *  TF and TE (part 5, P11a T11.8): the timing legs' walk folders on the USB 2 stick (F:) and the USB 3 stick (E:); U
 *  (part 4, P11a T11.8, the UNC row, Q8): the run folder's folder `U` as the app sees it through its loopback spelling
 *  `\\localhost\<letter>$\…`; P (part 7, P11a T11.8 C4): the pull stick's walk folder (`pullParent`); V (part 7, R7-W):
 *  the virtual disk's walk folder (`vhdParent`). */
export type Leg = 'A' | 'N' | 'E' | 'TF' | 'TE' | 'U' | 'P' | 'V'
export interface Root {
  row: string
  leg: Leg
  /** The real folder. */
  dir: string
  /** The `subst` letter over it (every leg but N and U), or null. */
  letter: string | null
  /** The root as the app sees it, with one trailing backslash: `X:\`, the folder (leg N), or its loopback spelling (U). */
  path: string
  /** The marked run folder it lies in. */
  runDir: string
  /** Kept past its row's CLEAN (its letter removed, its folder left) for a later part (`LAST_VARIABLE`); the final
   *  teardown removes it with its run folder, unless it is a kit root (`kit`). */
  kept?: boolean
  /** P11b T11.0b (A2): a root kept for the travel stick (KIT_VARIABLE); CLEAN records it (`kitKeep`) once no process of
   *  the row is left, and the walk never deletes it. */
  kit?: KitName
}
/** A file or folder under the root, as the app sees it. */
export const at = (root: Root, ...rel: string[]): string => join(root.path, ...rel)

/** The allowed parents (B5): the OS temp folder's real path, and the sticks' walk folders when given. */
export function allowedParents(): string[] {
  const parents = [realTemp()]
  const stick = process.env[STICK_VARIABLE]
  if (stick !== undefined && stick !== '') parents.push(stickParent(stick))
  for (const leg of ['TF', 'TE'] as const) {
    const folder = process.env[timingVariable(leg)]
    if (folder !== undefined && folder !== '') parents.push(timingParent(folder, leg))
  }
  // C4: part 7's pull stick and R7-W's virtual disk, by their shape and letter only (a root's making reads the drive).
  for (const [variable, parent] of PART7_FOLDERS) {
    const folder = process.env[variable]
    if (folder !== undefined && folder !== '') parents.push(parent(folder))
  }
  return parents
}

/** The pull stick's drive as Windows reports it (`pullDrive`): its type (System.IO.DriveType's name), its top level,
 *  and the number of partitions on its disk that can hold data (null: not read). */
export interface PullDrive {
  type: string
  top: readonly string[]
  partitions: number | null
}
/** The names a pull stick's top level may hold (C4, brief-impl-3 change 1; P11b T11.6's `HR-P11b`), lower-cased. */
const PULL_TOP = new Set(['hr-p11a', 'hr-p11b', 'system volume information'])
/** The folders a Windows repair of the stick makes for the fragments it recovers (`FOUND.000`, `FOUND.001`, …; hidden
 *  system folders). On this stick they are pieces of the walk's own files, so they do not stop part 7 (P11b T11.3b). */
const REPAIR_TOP = /^found\.\d{3}$/i
/**
 * Part 7's pull stick (P11a T11.8 C4, brief-impl-3 change 1, which replaces rulings Q9's backup of a folder on F:): the
 * folder PULL_VARIABLE names is a walk parent only as `<letter>:\HR-P11a\T11.8` or (P11b T11.6, T6-O1)
 * `<letter>:\HR-P11b\T11.6`, never on C: (no stick), D: (a real Kit) or E: (the USB 3 stick, never pulled). With
 * `drive` (a root's making, G0): the drive must be removable, its disk hold that one volume and no other partition that
 * can hold data (T11.R S3-9: a pull cuts the whole disk, and a second partition is not seen at the letter's top level),
 * and its top level hold nothing but the walk's folders `HR-P11a` and `HR-P11b`, `System Volume Information` and a
 * Windows repair's `FOUND.nnn` folders, so a pull can damage nothing else on it. Throws GuardRefusal; answers the folder. Pure.
 */
export function pullParent(folder: string, drive?: PullDrive): string {
  if (!/^[A-Za-z]:\\(HR-P11a\\T11\.8|HR-P11b\\T11\.6)$/.test(folder)) refuse(`${PULL_VARIABLE} is not <letter>:\\HR-P11a\\T11.8 or <letter>:\\${P11B_FOLDER}`)
  const letter = folder[0]!.toUpperCase()
  if (letter === 'C' || letter === 'D' || letter === 'E') refuse(`the pull stick may not be ${letter}: (C: is no stick, D: is a real Kit, E: is never pulled)`)
  if (drive === undefined) return folder
  if (drive.type !== 'Removable') refuse(`the pull stick\u{2019}s drive ${letter}: is no removable drive (${drive.type === '' ? 'its type not read' : drive.type})`)
  if (drive.partitions !== 1) refuse(`the pull stick\u{2019}s disk holds ${drive.partitions === null ? 'partitions that were not read' : `${drive.partitions} partitions that can hold data`}, not the one of ${letter}: alone (a pull cuts them all)`)
  const other = drive.top.filter((name) => !PULL_TOP.has(name.toLowerCase()) && !REPAIR_TOP.test(name))
  if (other.length > 0) refuse(`the pull stick\u{2019}s top level holds more than HR-P11a, HR-P11b and System Volume Information: ${other.length} other (${other.slice(0, 5).join(', ')})`)
  return folder
}
/** The facts `pullParent` judges, read now: System.IO.DriveInfo's type of `letter`'s drive, its top level's names, and
 *  (T11.R S3-9, beside the type in the same read) the partitions of the disk the letter's partition lies on, by the
 *  Storage module, all but GPT's reserved one (it holds no file system). Partitions, not Windows' volumes: Get-Volume
 *  lists no partition Windows does not mount (a Linux file system; on this box's system disk 2 volumes for 3 such
 *  partitions), so a hidden second partition would pass a volume count. A drive that is not there (or a `subst` letter)
 *  reads as `NoRootDirectory` with an empty top level and its partitions not read. Reads only. */
export function pullDrive(letter: string): PullDrive {
  if (!/^[A-Za-z]$/.test(letter)) refuse(`no drive letter: ${letter}`)
  const l = letter.toUpperCase()
  const r = spawnSync(
    join(SYSTEM32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `[string]([System.IO.DriveInfo]::new('${l}').DriveType); try { $n = (Get-Partition -DriveLetter '${l}' -ErrorAction Stop | Get-Disk -ErrorAction Stop).Number; 'partitions ' + @(Get-Partition -DiskNumber $n -ErrorAction Stop | Where-Object { $_.Type -ne 'Reserved' }).Count } catch { 'partitions not read' }`
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 60_000 }
  )
  const said = String(r.stdout ?? '').split(/\r?\n/).map((x) => x.trim())
  const type = said[0] ?? ''
  const count = said.map((x) => /^partitions (\d+)$/.exec(x)?.[1]).find((x) => x !== undefined)
  const partitions = count === undefined ? null : Number(count)
  let top: string[] = []
  try {
    top = fs.readdirSync(`${l}:\\`)
  } catch {
    // no drive there: its type says so
  }
  return { type, top, partitions }
}
/** R7-W's virtual disk (rulings A11): VHD_VARIABLE's folder `<letter>:\HR-P11a\T11.8`, never on C:, D:, E: or the pull
 *  stick's letter. Pure. */
export function vhdParent(folder: string): string {
  if (!/^[A-Za-z]:\\HR-P11a\\T11\.8$/.test(folder)) refuse(`${VHD_VARIABLE} is not <letter>:\\HR-P11a\\T11.8`)
  const letter = folder[0]!.toUpperCase()
  const pull = process.env[PULL_VARIABLE]
  if (letter === 'C' || letter === 'D' || letter === 'E' || (pull !== undefined && pull !== '' && pull[0]!.toUpperCase() === letter)) refuse(`the virtual disk may not be ${letter}: (C:, D:, E: and the pull stick are refused)`)
  return folder
}
/** Part 7's bound on a re-plug (T11.R S2-4): nothing in part 7 goes on without the pull stick, so the wait is long and
 *  the owner's window beeps every 60 s meanwhile. */
export const REPLUG_MS = 30 * 60_000
/**
 * T11.R blast-radius Q7: a script the walk wrote and starts (the owner's window, `Row.ownerWindow`; R7-W's DiskPart
 * scripts, run elevated) is read back right before each start and must be the walk's own text, `want`: a file another
 * hand changed, or one that is gone, is a guard's refusal (the part stops) and is never started. Reads only (Δ-132: the
 * file is opened for reading). Answers `path`.
 */
export function scriptChecked(path: string, want: string): string {
  const expected = sha256(Buffer.from(want))
  const seen = fileSha(path)
  if (seen !== expected) refuse(`the walk\u{2019}s script ${redact(path)} is ${seen === null ? 'gone' : 'not the walk\u{2019}s own text'} (sha256 ${seen ?? 'not read'}, not ${expected}); it is not started`)
  return path
}
/** The owner's window (`Row.ownerWindow`), written once per run into its log folder and run with `-File`: a WinForms
 *  form that stays on top and never takes the focus (WS_EX_TOPMOST | WS_EX_NOACTIVATE), so the walk's clicks in the app
 *  go on; yellow across the top third (HRW_TEXT), green with HRW_QUIET, and at HRW_GO's file the whole screen flashing
 *  red with HRW_GOTEXT. Beeps where the box has sound. Ended by its pid (`close`). Shown on this box 2026-12-16. */
const OWNER_WINDOW_PS = [
  'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
  "Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition 'public class HrwOwnerForm : System.Windows.Forms.Form { protected override bool ShowWithoutActivation { get { return true; } } protected override System.Windows.Forms.CreateParams CreateParams { get { System.Windows.Forms.CreateParams p = base.CreateParams; p.ExStyle |= 0x08000008; return p; } } }'",
  '$global:f = New-Object HrwOwnerForm',
  "$f.Text = 'HilbertRaum walk: a step for you'",
  '$f.TopMost = $true',
  '$f.ControlBox = $false',
  "$f.FormBorderStyle = 'FixedSingle'",
  "$f.StartPosition = 'Manual'",
  '$s = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea',
  '$f.Bounds = New-Object System.Drawing.Rectangle($s.X, $s.Y, $s.Width, [int]($s.Height / 3))',
  '$global:l = New-Object System.Windows.Forms.Label',
  "$l.Dock = 'Fill'",
  "$l.TextAlign = 'MiddleCenter'",
  "$l.Font = New-Object System.Drawing.Font('Segoe UI', 22)",
  '$l.Text = $env:HRW_TEXT',
  '$f.Controls.Add($l)',
  "if ($env:HRW_QUIET) { $f.BackColor = 'LightGreen' } else { $f.BackColor = 'Gold'; try { [console]::beep(880, 250); [console]::beep(1175, 250) } catch {} }",
  '$global:red = $false',
  '$global:ticks = 0',
  '$global:t = New-Object System.Windows.Forms.Timer',
  '$t.Interval = 500',
  '$t.Add_Tick({',
  '  $global:ticks++',
  '  if ($env:HRW_GO -and -not $global:red -and (Test-Path -LiteralPath $env:HRW_GO)) {',
  '    $global:red = $true',
  '    $global:f.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
  "    $global:l.ForeColor = 'White'",
  "    $global:l.Font = New-Object System.Drawing.Font('Segoe UI', 60, [System.Drawing.FontStyle]::Bold)",
  '    $global:l.Text = $env:HRW_GOTEXT',
  '  }',
  '  if ($global:red) {',
  "    if ($global:ticks % 2 -eq 0) { $global:f.BackColor = 'Red' } else { $global:f.BackColor = 'DarkRed' }",
  '    try { [console]::beep(1568, 200) } catch {}',
  '  } elseif (-not $env:HRW_QUIET -and $global:ticks % 120 -eq 0) {',
  '    try { [console]::beep(880, 250); [console]::beep(1175, 250) } catch {}',
  '  }',
  '})',
  '$t.Start()',
  '[System.Windows.Forms.Application]::Run($f)',
  ''
].join('\r\n')
/** Part 7's re-plug window (T11.R S2-1): `what` (the row and the step), the pull stick's letter, the same port, and
 *  Windows' offer to scan. ASCII: a console of Windows PowerShell 5.1 may not show other characters. */
export function replugText(letter: string, what: string): string {
  return `${what}: plug the pull stick ${letter}: back in (the same port; it must come back as ${letter}:). If Windows offers to scan and fix it, say no (close the offer) and tell the orchestrator it asked. The walk goes on by itself.`
}
/** Part 7's walk folders: the pull stick's and the virtual disk's, each by its variable. */
const PART7_FOLDERS: ReadonlyArray<readonly [string, (folder: string) => string]> = [
  [PULL_VARIABLE, (folder) => pullParent(folder)],
  [VHD_VARIABLE, vhdParent]
]

/**
 * C4 (brief-impl-3 change 1): the bus of a part 7 root's drive, read by usb-port-speed.ps1 (Q11's variables) on the port
 * USB_PORT_VARIABLE names and written to `log`; never refused. Answers `USB 2`, `USB 3`, or the reason it was not read.
 */
export function busOf(log: (line: string) => void, what: string): string {
  const script = process.env[USB_SCRIPT_VARIABLE] ?? ''
  const port = process.env[USB_PORT_VARIABLE] ?? ''
  if (!isAbsolute(script) || basename(script).toLowerCase() !== 'usb-port-speed.ps1' || !fs.existsSync(script) || !/^\d{1,3}$/.test(port)) {
    const said = `not read (${USB_SCRIPT_VARIABLE} or ${USB_PORT_VARIABLE} not given)`
    log(`bus (${what}): ${said}`)
    return said
  }
  const res = spawnSync(join(SYSTEM32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Ports', port], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000
  })
  const v = usbVerdict(String(res.stdout ?? ''), Number(port))
  const bus = v.usb2 ? 'USB 2' : v.line !== null && /\boperatingAtSuperSpeed=True\b/.test(v.line) ? 'USB 3' : `not read (${v.why})`
  log(`bus (${what}): ${bus}; ${v.line ?? `no line for port ${port} (exit ${String(res.status)})`}`)
  return bus
}
/** Part 3's stick walk folder: `<letter>:\<one of STICK_FOLDERS>` exactly (no other folder, no trailing backslash), never on
 *  C:, D: or F:. Pure. */
export function stickParent(stick: string): string {
  if (!/^[A-Za-z]:\\/.test(stick) || !(STICK_FOLDERS as readonly string[]).includes(stick.slice(3))) refuse(`${STICK_VARIABLE} is not <letter>:\\${STICK_FOLDERS.join(' or <letter>:\\')}`)
  const letter = stick[0]!.toUpperCase()
  if (letter === 'C' || letter === 'D' || letter === 'F') refuse(`the stick may not be ${letter}: (D: is a real Kit, F: is refused, C: is no stick)`)
  return stick
}
export const timingVariable = (leg: 'TF' | 'TE'): string => (leg === 'TF' ? TIMING_F_VARIABLE : TIMING_E_VARIABLE)
/** A timing leg's walk folder (P11a T11.8; the brief's only places on the sticks): TF `<letter>:\HR-P7\T11.8`, TE
 *  `<letter>:\HR-P11a\T11.8` or (P11b T11.6, T6-O1) `<letter>:\HR-P11b\T11.6`; never C: (no stick) or D: (a real Kit). */
export function timingParent(folder: string, leg: 'TF' | 'TE'): string {
  const shape = leg === 'TF' ? /^[A-Za-z]:\\HR-P7\\T11\.8$/ : /^[A-Za-z]:\\(HR-P11a\\T11\.8|HR-P11b\\T11\.6)$/
  if (!shape.test(folder)) refuse(`${timingVariable(leg)} is not <letter>:\\${leg === 'TF' ? 'HR-P7\\T11.8' : `HR-P11a\\T11.8 or <letter>:\\${P11B_FOLDER}`}`)
  const letter = folder[0]!.toUpperCase()
  if (letter === 'C' || letter === 'D') refuse(`a timing leg may not be on ${letter}: (D: is a real Kit, C: is no stick)`)
  return folder
}
/** The timing legs' and (C4) part 7's walk folders on F: (an F: path is let through only inside one). */
function fParents(): string[] {
  const out: string[] = []
  for (const leg of ['TF', 'TE'] as const) {
    const folder = process.env[timingVariable(leg)]
    if (folder !== undefined && folder !== '' && folder[0]!.toUpperCase() === 'F') out.push(timingParent(folder, leg))
  }
  for (const [variable, parent] of PART7_FOLDERS) {
    const folder = process.env[variable]
    if (folder !== undefined && folder !== '' && folder[0]!.toUpperCase() === 'F') out.push(parent(folder))
  }
  return out
}

/** The UNC row's spelling of a local folder (P11a T11.8, Q8): `\\localhost\<letter>$\<the rest>`, the drive's own
 *  administrative share through the loopback name (no new share). Only an absolute drive path is spelled so. */
export function uncOf(local: string): string {
  if (!/^[A-Za-z]:\\[^\\]/.test(local)) refuse(`no folder below a drive root to spell as a loopback path: ${local}`)
  return `\\\\localhost\\${local[0]!.toUpperCase()}$\\${local.slice(3).replace(/\\+$/, '')}`
}
/**
 * The local folder a loopback spelling names (P11a T11.8, Q8): the guards judge a UNC path only through this map (B5),
 * so `\\localhost\<letter>$\<rest>` (the name in any case, one trailing backslash allowed) answers `<LETTER>:\<rest>`;
 * any other host or share, a device path (`\\?\`, `\\.\`), an empty, `.` or `..` segment, or a name with `:` `*` `?`
 * `"` `<` `>` `|` in it (a stream, a wildcard) is refused. Pure.
 */
export function uncLocal(unc: string): string {
  const m = /^\\\\localhost\\([A-Za-z])\$\\(.+)$/i.exec(unc)
  if (m === null) refuse(`not a loopback path to a drive's own share: ${redact(unc)}`)
  const rest = m![2]!.replace(/\\$/, '')
  const parts = rest.split('\\')
  if (parts.some((part) => part === '' || part === '.' || part === '..' || /[:*?"<>|]/.test(part))) refuse(`a loopback path with an empty, . or .. segment or a reserved character: ${redact(unc)}`)
  return `${m![1]!.toUpperCase()}:\\${parts.join('\\')}`
}
/** UNC (Q8): the marker `Row.root` wrote through the root's loopback spelling `path`, read back (`back`, null when absent)
 *  from the local folder `dir` the place guard judged, must be the text written. T11.R M1.5: otherwise the guard's
 *  premise (the loopback path names that folder) failed, a guard's refusal that stops the part, never a row's stop. Pure. */
export function uncReadBack(text: string, back: string | null, path: string, dir: string): void {
  if (back !== text) refuse(`UNC (Q8): the marker written through ${redact(path)} reads ${back === null ? 'as absent' : 'otherwise'} in ${redact(dir)}, the folder the place guard judged`)
}

/** The guard on a path the walk would make a root, write or delete (B5); throws GuardRefusal. */
export function checkPlace(path: string, kind: 'new-root' | 'delete'): void {
  if (!isAbsolute(path) || !/^[A-Za-z]:\\/.test(path)) refuse(`not an absolute drive path: ${redact(path)}`)
  const letter = path[0]!.toUpperCase()
  if (letter === 'D') refuse('D: is a real Kit and is never touched')
  if (letter === 'F' && !fParents().some((p) => inside(p, path))) refuse('F: is refused outside a named walk folder (the timing leg\u{2019}s, part 7\u{2019}s; P11a T11.8)')
  if (/^[A-Za-z]:\\?$/.test(path)) refuse('a drive root is never a walk path')
  const parents = allowedParents()
  const parent = parents.find((p) => inside(p, path))
  if (parent === undefined) refuse(`outside the allowed parents: ${redact(path)}`)
  // The marked run folder: the first folder below the parent, holding the marker.
  const first = relative(parent!, resolve(path)).split(sep)[0]!
  const runDir = join(parent!, first)
  if (!/^(hr-walk-)?[0-9a-f]{12}$/.test(first) || !fs.existsSync(join(runDir, RUN_MARKER))) refuse(`not inside a marked run folder: ${redact(path)}`)
  if (comparable(runDir) === comparable(path)) refuse('a run folder itself is never a root and never deleted here')
  if (kind === 'new-root' && fs.existsSync(path) && fs.readdirSync(path).length > 0) refuse(`a root must be a new, empty folder: ${redact(path)}`)
}

/** `subst`'s listing: letter → target. Bounded at a raw 60 s (T11.1b fix round 3): a listing cut there is empty, so the
 *  guards refuse (`checkSubst`) rather than wait. */
export function substListing(): Map<string, string> {
  const r = spawnSync(join(SYSTEM32(), 'subst.exe'), [], { encoding: 'latin1', windowsHide: true, timeout: 60_000, killSignal: 'SIGKILL' })
  const map = new Map<string, string>()
  for (const line of String(r.stdout ?? '').split(/\r?\n/)) {
    const m = /^([A-Z]):\\: => (.+)$/.exec(line.trim())
    if (m) map.set(m[1]!, m[2]!)
  }
  return map
}
/** The guard before a letter is used: `subst` must map it to exactly `dir`. */
export function checkSubst(letter: string, dir: string): void {
  const target = substListing().get(letter.toUpperCase())
  if (target === undefined || comparable(target) !== comparable(dir)) refuse(`the subst letter ${letter}: does not map to the row's folder (${target === undefined ? 'unmapped' : redact(target)})`)
}

// ---------------------------------------------------------------------------------------------------------------------
// The timing leg's means (P11a T11.8; G-39, W-6; T11.8 design.md §2 as ruled in design-rulings.md)

/** Q12: the walk's last part (LAST_VARIABLE, 3 to 8, P11b T11.6's part 8 the latest; unset: 3). */
export function lastPart(): number {
  const value = process.env[LAST_VARIABLE]
  if (value === undefined || value === '') return 3
  if (!/^[3-8]$/.test(value)) refuse(`${LAST_VARIABLE} is no part from 3 to 8`)
  return Number(value)
}

/** K-O6 (P11b T11.6 round 4b-1): the owner's Norton exception as AV_EXCEPTION_VARIABLE states it, `in` or `out`; unset or
 *  empty, "not stated" (the row still runs). Any other value is refused: no row records what the owner did not state. */
export function avException(): 'in' | 'out' | 'not stated' {
  const value = process.env[AV_EXCEPTION_VARIABLE]
  if (value === undefined || value === '') return 'not stated'
  if (value !== 'in' && value !== 'out') refuse(`${AV_EXCEPTION_VARIABLE} is neither in nor out`)
  return value as 'in' | 'out'
}

/** P11b T11.6 round 4b-2 (FL-U, VF; T11.R blast-radius Q7 as `scriptChecked`): the kit's probe is started only from an
 *  absolute path named `fat-lock-probe.cmd` whose bytes hash to `want` (the kit MANIFEST's line); anything else is a
 *  guard's refusal and is never started. Reads only. Answers `path`. */
export function fatProbe(path: string, want: string = FAT_PROBE_SHA256): string {
  if (!isAbsolute(path) || !/^[A-Za-z]:\\/.test(path) || basename(path).toLowerCase() !== 'fat-lock-probe.cmd') refuse(`${FAT_PROBE_VARIABLE} names no absolute path to fat-lock-probe.cmd: ${redact(path)}`)
  const seen = fileSha(path)
  if (seen !== want) refuse(`the probe ${redact(path)} is ${seen === null ? 'gone' : 'not the kit\u{2019}s'} (sha256 ${seen ?? 'not read'}, not ${want}); it is not started`)
  return path
}

/** a-r1-6 (T8.8a review-r1 :66-67; record only, disposition.md:64): exFAT's rename is not atomic, so a pull may leave
 *  `X.tmp` with `X` gone. Every file below `dir` named `<name>.tmp` (any case) whose `<name>` is not there, relative to
 *  `dir`, sorted; none when `dir` is absent. Links are not followed. Reads only. */
export function orphanTmps(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  return (fs.readdirSync(dir, { recursive: true }) as string[])
    .filter((rel) => /\.tmp$/i.test(rel) && fs.lstatSync(join(dir, rel), { throwIfNoEntry: false })?.isFile() === true && !fs.existsSync(join(dir, rel.slice(0, -'.tmp'.length))))
    .sort()
}

/**
 * Q11 on usb-port-speed.ps1's output (its lines `port <n>: status …, bcdUSB <hex>, legacy speed <n>,
 * operatingAtSuperSpeed=<bool> superSpeedCapable=<bool>`): the line of `port`, and whether it reads USB 2 (bcdUSB 0210 and
 * operatingAtSuperSpeed=False); `why` names a refusal. Pure.
 */
export function usbVerdict(output: string, port: number): { usb2: boolean; line: string | null; why: string } {
  const line =
    output
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.startsWith(`port ${port}:`)) ?? null
  if (line === null) return { usb2: false, line, why: `no line for port ${port}` }
  if (!/, bcdUSB 0210,/.test(line)) return { usb2: false, line, why: `port ${port} does not read bcdUSB 0210` }
  if (!/\boperatingAtSuperSpeed=False\b/.test(line)) return { usb2: false, line, why: `port ${port} does not read operatingAtSuperSpeed=False` }
  return { usb2: true, line, why: '' }
}

/** Q11: usb-port-speed.ps1 (USB_SCRIPT_VARIABLE) on the TF stick's hub port (USB_PORT_VARIABLE), read only; refuses
 *  (GuardRefusal) unless the port reads USB 2. Answers the port's line, which `log` gets too. */
export function checkUsb2(log: (line: string) => void, what: string): string {
  const script = process.env[USB_SCRIPT_VARIABLE] ?? ''
  const port = process.env[USB_PORT_VARIABLE] ?? ''
  if (!isAbsolute(script) || basename(script).toLowerCase() !== 'usb-port-speed.ps1' || !fs.existsSync(script)) refuse(`${USB_SCRIPT_VARIABLE} names no usb-port-speed.ps1`)
  if (!/^\d{1,3}$/.test(port)) refuse(`${USB_PORT_VARIABLE} is no hub port number`)
  const res = spawnSync(join(SYSTEM32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Ports', port], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000
  })
  const out = String(res.stdout ?? '')
  const v = usbVerdict(out, Number(port))
  log(`USB check (${what}): ${v.line ?? `no line for port ${port} (exit ${String(res.status)}): ${`${out} ${String(res.stderr ?? '')}`.replace(/\s+/g, ' ').trim().slice(0, 300)}`}`)
  if (!v.usb2) refuse(`the TF stick is not on USB 2 (Q11): ${v.why}`)
  return v.line!
}

/**
 * Q2 (W-6): the restart dialog's number of minutes from the worst "press to the new window" of every run:
 * ceil(max(1.25 x worst, worst + 30 s) / 60 s). Above the worst: the dialog's help sends a buyer to the start file after
 * that time, which then shows nothing for about 25 s (S-13) while the update may still run; the 25 % covers computers
 * slower than the walk's. A worst case that is no time (no run) throws a RangeError. Pure.
 */
export function statedMinutes(worstMs: number): number {
  if (!Number.isFinite(worstMs) || worstMs < 0) throw new RangeError(`no worst case to state (${worstMs})`)
  return Math.ceil(Math.max(1.25 * worstMs, worstMs + 30_000) / 60_000)
}

/** The run's folders on the sticks (leg E's `<stick>\<run>`, legs TF, TE, P and V's `<folder>\hr-walk-<run>`), each only
 *  when its marker names this run: what the final teardown removes beside the run folder. */
export function stickRunDirs(run: Run): string[] {
  const dirs: string[] = []
  const add = (dir: string): void => {
    try {
      if ((JSON.parse(fs.readFileSync(join(dir, RUN_MARKER), 'utf8')) as { run?: unknown }).run === run.id) dirs.push(dir)
    } catch {
      // absent, or no marker of this run: not the run's
    }
  }
  const stick = process.env[STICK_VARIABLE]
  if (stick !== undefined && stick !== '') add(join(stickParent(stick), run.id))
  for (const leg of ['TF', 'TE'] as const) {
    const folder = process.env[timingVariable(leg)]
    if (folder !== undefined && folder !== '') add(join(timingParent(folder, leg), `hr-walk-${run.id}`))
  }
  for (const [variable, parent] of PART7_FOLDERS) {
    const folder = process.env[variable]
    if (folder !== undefined && folder !== '') add(join(parent(folder), `hr-walk-${run.id}`))
  }
  return dirs
}

/**
 * Design §2.2: `count` plain-text files of at least `bytes` bytes each in `dir` (made if absent; a file of the same name
 * is written again), by spike 1's gen-text.js method: one 32-bit LCG stream from `seed`, words of one to three of twenty
 * made-up syllables, numbered sections of 60 to 139 words. No real data, no real name. Answers the paths, in order.
 */
export async function writeWalkTexts(dir: string, count: number, bytes: number, seed: number): Promise<string[]> {
  const syllables = ['ka', 'lo', 'mi', 'ren', 'to', 'sa', 'vi', 'den', 'ul', 'tra', 'mon', 'es', 'ri', 'qua', 'bel', 'nor', 'fi', 'ga', 'hel', 'pon']
  let state = seed >>> 0
  const rnd = (k: number): number => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    return (state >>> 16) % k
  }
  const word = (): string => {
    let w = ''
    for (let i = 1 + rnd(3); i > 0; i--) w += syllables[rnd(syllables.length)]
    return w
  }
  fs.mkdirSync(dir, { recursive: true })
  const paths: string[] = []
  for (let f = 1; f <= count; f++) {
    const parts: string[] = []
    let written = 0
    for (let section = 1; written < bytes; section++) {
      let s = `Section ${f}.${section}. `
      for (let i = 60 + rnd(80); i > 0; i--) s += word() + (rnd(12) === 0 ? '. ' : ' ')
      s += '\n\n'
      parts.push(s)
      written += Buffer.byteLength(s)
    }
    const path = join(dir, `t118-doc-${String(f).padStart(3, '0')}.txt`)
    await fs.promises.writeFile(path, parts.join(''))
    paths.push(path)
  }
  return paths
}

// ---------------------------------------------------------------------------------------------------------------------
// update.log, last-result.txt, the applying/ folder

export function logLines(root: Root): string[] {
  try {
    return fs.readFileSync(at(root, 'updates', 'update.log'), 'latin1').split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l !== '')
  } catch {
    return []
  }
}
/** A log line of `writer` and `event` (its fields after the event start with `rest`, when given). */
export const isLine = (line: string, writer: string, event: string, rest = ''): boolean => line.startsWith(`${writer} win32 ${event}${rest === '' ? '' : ` ${rest}`}`) && /^\S+ win32 \S+( |$)/.test(line)
export const appWriter = 'r1-app'
export const applyWriter = (version: string): string => (`apply-${version}`.length <= 32 ? `apply-${version}` : 'apply')
export function lastResultLines(root: Root): string[] {
  try {
    return fs
      .readFileSync(at(root, 'updates', 'last-result.txt'), 'latin1')
      .split('\n')
      .map((l) => l.replace(/\r$/, '').trim())
      .filter((l) => l !== '' && /^[a-z][a-z0-9-]{0,31}\s+\S+\s+\S+/.test(l))
  } catch {
    return []
  }
}
export const keyValues = (text: string): Map<string, string> => {
  const map = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+)[ \t]+(.*)$/.exec(line)
    if (m && !map.has(m[1]!)) map.set(m[1]!, m[2]!)
  }
  return map
}

/** What `updates/applying/` held while it stood, polled every 50 ms from a press until it goes or `stop()`. */
export interface ApplyingSnapshot {
  seenAt: number | null
  handoff: string | null
  applyCmd: string | null
  applySh: string | null
  /** Every name seen in the folder made or written after the press (watchApplying's three signals), in that order. */
  names: string[]
  /** Names seen first as files from before the press (a Continue finds the killed apply's), for the notes; a name
   *  made again after the press is in `names` as well. */
  stale: string[]
  goneAt: number | null
}
/**
 * F3: only what was made or written at or after `freshAfter` (the press) counts. A Continue finds the killed apply's
 * files in `applying/` (`started` and `finish-<n>` are made again after the press). A name counts once any of three
 * holds, each read after the press (every poll is): it was absent at an earlier poll (or the folder was), its file id
 * differs from the one first seen, or its mtime is the press's or later. The mtime alone is not enough: a file made
 * again under a deleted one's name within 15 s gets the old one's creation time on NTFS, and on exFAT (the stick) its
 * write time as well (T7.7b step 2, S-15: K-E's `started`). handoff.txt and the apply scripts are read last-wins
 * (handoff.txt is rewritten with the new pid; checkH compares the pid, and the scripts' content against the staged
 * members).
 */
export function watchApplying(root: Root, freshAfter: number): { snap: ApplyingSnapshot; stop: () => void } {
  const snap: ApplyingSnapshot = { seenAt: null, handoff: null, applyCmd: null, applySh: null, names: [], stale: [], goneAt: null }
  const dir = at(root, 'updates', 'applying')
  const firstId = new Map<string, bigint>()
  let previous: Set<string> | null = null
  const timer = setInterval(() => {
    let names: string[]
    try {
      names = fs.readdirSync(dir)
    } catch {
      if (snap.seenAt !== null && snap.goneAt === null) snap.goneAt = Date.now()
      previous = new Set()
      return
    }
    snap.seenAt ??= Date.now()
    const before = previous
    previous = new Set(names)
    for (const n of names) {
      if (snap.names.includes(n)) continue
      let id: bigint
      let mtime: number
      try {
        const st = fs.statSync(join(dir, n), { bigint: true })
        id = st.ino
        mtime = Number(st.mtimeMs)
      } catch {
        continue
      }
      const first = firstId.get(n)
      if (first === undefined) firstId.set(n, id)
      const made = (before !== null && !before.has(n)) || (first !== undefined && first !== id) || mtime >= freshAfter
      if (made) snap.names.push(n)
      else if (!snap.stale.includes(n)) snap.stale.push(n)
    }
    try {
      // The last read wins: "Continue the update" rewrites the file the first hand-off left (record §5.3, new pid).
      snap.handoff = fs.readFileSync(join(dir, 'handoff.txt'), 'latin1')
    } catch {
      // not written yet, or gone
    }
    snap.applyCmd = fileSha(join(dir, 'apply.cmd')) ?? snap.applyCmd
    snap.applySh = fileSha(join(dir, 'apply.sh')) ?? snap.applySh
  }, 50)
  return { snap, stop: () => clearInterval(timer) }
}

// ---------------------------------------------------------------------------------------------------------------------
// The page helper injected into a bare start's window over DevTools (pressed by the English labels above)

export function pageScript(): string {
  return `window.__walk = (() => {
  const L = ${JSON.stringify(L)};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el.textContent || '').trim();
  const shown = (el) => el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"]');
  const w = {
    L, sleep,
    buttons(label, scope = document) { return [...scope.querySelectorAll('button')].filter((b) => (text(b) === label || b.getAttribute('aria-label') === label) && shown(b)) },
    dialog() { return document.querySelector('[role="alertdialog"]') || document.querySelector('[role="dialog"]') },
    /** An offer's buttons, not the restart dialog's same-named confirm (an alertdialog); the gate's "Updates and help"
     *  sheet is a plain dialog, and its offers count. */
    outside(label) { return w.buttons(label).filter((b) => !b.closest('[role="alertdialog"]')) },
    click(label, scope = document, index = 0) {
      const all = w.buttons(label, scope)
      const b = index < 0 ? all[all.length + index] : all[index]
      if (!b) return 'no button ' + label
      if (b.disabled) return 'disabled ' + label
      b.click()
      return 'clicked ' + label + ' (' + all.length + ')'
    },
    /** S-16: tells the walk (a DevTools binding, Page.signals) what a press would answer, right before its final click:
     *  a page that closes after it ended as the press meant (the app quit). */
    signal(name, data) {
      try { if (typeof window.__walkSignal === 'function') window.__walkSignal(JSON.stringify({ name, data })) } catch (e) { /* no binding */ }
    },
    /** A click that may end the app: the button found, the final-click signal (its answer and \`data\`), then the click. */
    finalClick(label, scope = document, index = 0, data = {}) {
      const all = w.buttons(label, scope)
      const b = index < 0 ? all[all.length + index] : all[index]
      if (!b) return 'no button ' + label
      if (b.disabled) return 'disabled ' + label
      const said = 'clicked ' + label + ' (' + all.length + ')'
      w.signal('final-click', Object.assign({ answered: said }, data))
      b.click()
      return said
    },
    async until(find, what, ms = 20000) {
      const end = Date.now() + ms
      for (;;) { const v = find(); if (v) return v; if (Date.now() > end) throw new Error('not found: ' + what); await sleep(100) }
    },
    setValue(input, value) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    },
    /** A text field of any kind (a textarea too): its own prototype's value setter, then the input event React reads. */
    type(el, value) {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set
      setter.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      return 'typed'
    },
    /** One step of the gate towards the app shell: the welcome, the create form, the unlock card, the finishing and starter steps. */
    gateStep(pass) {
      if (document.querySelector('nav.sidebar')) return 'shell'
      const fields = [...document.querySelectorAll('.gate-card input[type="password"]')]
      if (fields.length >= 2 && w.buttons(L.create).length) { for (const f of fields) w.setValue(f, pass); return w.click(L.create) }
      if (fields.length === 1 && w.buttons(L.unlock).length) { w.setValue(fields[0], pass); return w.click(L.unlock) }
      for (const label of [L.getStarted, L.skipFinishing, L.skipStarter]) if (w.buttons(label).length) return w.click(label)
      return 'waiting'
    },
    async toShell(pass, ms = 120000) {
      const end = Date.now() + ms
      const said = []
      for (;;) {
        const s = w.gateStep(pass)
        if (said[said.length - 1] !== s) said.push(s)
        if (s === 'shell') return said
        if (Date.now() > end) throw new Error('the gate did not reach the app: ' + said.join(' / '))
        await sleep(400)
      }
    },
    async nav(label) {
      const b = await w.until(() => [...document.querySelectorAll('nav.sidebar button')].find((x) => x.querySelector('.nav-label')?.textContent === label), label)
      b.click(); await sleep(500); return 'nav ' + label
    },
    async home() { const b = await w.until(() => document.querySelector('nav.sidebar button.brand'), 'Home'); b.click(); await sleep(600); return 'home' },
    async settingsTab(settings, name) {
      await w.nav(settings)
      const r = await w.until(() => [...document.querySelectorAll('[role="radio"]')].find((x) => text(x) === name), name)
      r.click(); await sleep(700); return 'tab ' + name
    },
    async status() { return await window.api.updatesStatus() },
    async idle(ms = 120000) {
      const end = Date.now() + ms
      for (;;) {
        const s = await window.api.updatesStatus()
        if (s.import.state === 'idle' && !(s.drive.kind === 'prepared' && s.drive.sweeping) && s.handoff === null) return s
        if (Date.now() > end) throw new Error('the update run did not end: ' + JSON.stringify(s.import))
        await sleep(250)
      }
    },
    bodyText() { return document.body.innerText },
    /** The alertdialog whose text holds \`title\` (the restart dialog's by default; T7.5b: "Go back to version {n}?"). */
    dialogTitled(title) { const d = document.querySelector('[role="alertdialog"]'); return d && (d.textContent || '').includes(title) ? d : null },
    restartDialog() { return w.dialogTitled(L.restartTitle) },
    /** Press an offer's button (outside the restart dialog) once it is there and enabled (at most waitMs; foundAt is when
     *  it was), then answer the restart dialog: 'notNow' or 'confirm', the confirm found by its label: the pressed
     *  button's, or \`confirmLabel\` (after "Try again on this computer", the label of the offer whose call it makes:
     *  record §5.4 "The restart dialog"). A button that never comes answers the visible ones. \`title\`: the dialog's
     *  (T7.5b: Go back's dialog is the same alertdialog under its own title). */
    async restart(label, answer, ms = 180000, waitMs = 30000, confirmLabel = label, title = L.restartTitle) {
      const t0 = Date.now()
      let b = null
      for (;;) {
        b = w.outside(label)[0] || null
        if ((b && !b.disabled) || Date.now() - t0 > waitMs) break
        await sleep(100)
      }
      const foundAt = Date.now()
      if (!b || b.disabled) {
        const visible = [...document.querySelectorAll('button')].filter(shown).map((x) => text(x) || x.getAttribute('aria-label') || '?')
        return { pressed: (b ? 'disabled ' : 'no button ') + label, waitedMs: foundAt - t0, visible, text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 700) }
      }
      b.click()
      const said = 'clicked ' + label + ' (' + w.outside(label).length + ')'
      const d = await w.until(() => w.dialogTitled(title), 'the dialog ' + title, ms)
      const buttons = [...d.querySelectorAll('button')].map((x) => text(x))
      const chosen = answer === 'notNow' ? L.notNow : confirmLabel
      const pressedAt = Date.now()
      const r = answer === 'notNow' ? w.click(chosen, d, -1) : w.finalClick(chosen, d, -1, { pressed: said, dialogButtons: buttons, pressedAt, waitedMs: foundAt - t0, foundAt })
      return { pressed: said, dialogButtons: buttons, answered: r, pressedAt, waitedMs: foundAt - t0, foundAt }
    },
    async copySupport(index = 0) {
      const all = w.buttons(L.supportCopy)
      const b = index < 0 ? all[all.length + index] : all[index]
      if (!b) return { said: 'no copy button' }
      const line = b.closest('.actions')?.querySelector('span.hint')
      b.click()
      const said = await w.until(() => (line && (line.textContent.includes(L.copied) || line.textContent.includes(L.copyFailed)) ? line.textContent : null) || null, 'the copy line', 30000)
      return { said }
    },
    offers() { return [L.restart, L.continueUpdate, L.helperRetry, L.fallbackRetry].map((l) => [l, w.outside(l).length]) },
    /** Diagnostics' Activity list, opened by "Show activity" (loaded on demand): its text once it holds \`want\`, or
     *  whatever it holds after ms. */
    async activity(want, ms = 30000) {
      await w.until(() => w.buttons(L.showActivity).length > 0 || document.querySelector('ul.activity-list'), 'Show activity', ms)
      if (!document.querySelector('ul.activity-list')) w.click(L.showActivity)
      const end = Date.now() + ms
      for (;;) {
        const list = document.querySelector('ul.activity-list')
        const t = list ? list.textContent || '' : ''
        if (t.includes(want) || Date.now() > end) return t
        await sleep(200)
      }
    }
  };
  return w;
})(); 'ready'`
}

// ---------------------------------------------------------------------------------------------------------------------
// DevTools over loopback

interface CdpAnswer {
  id?: number
  method?: string
  params?: { name?: string; payload?: string }
  error?: { message?: string }
  result?: { result?: { value?: unknown }; exceptionDetails?: { text?: string; exception?: { description?: string } } }
}
/** The page helper's binding (its `signal`): the name pageScript calls as `window.__walkSignal`. */
const SIGNAL_BINDING = '__walkSignal'
/** What the page helper's `signal` sent over the binding (S-16), and when it came (this process's clock). */
export interface PageSignal {
  name: string
  data: unknown
  at: number
}
/** S-16: the DevTools socket closed or failed; every call still out rejects with this at once, as does any later one. */
export class PageClosed extends Error {
  constructor(
    readonly why: string,
    readonly at: number,
    readonly signals: readonly PageSignal[]
  ) {
    super(`the page closed with the call still out: ${why}`)
  }
  /** The last `name` signal that came at or after `since` and before the close. */
  signal(name: string, since: number): PageSignal | undefined {
    return [...this.signals].reverse().find((s) => s.name === name && s.at >= since && s.at <= this.at)
  }
}
export class Page {
  private next = 0
  private readonly pending = new Map<number, { answer: (data: CdpAnswer) => void; fail: (err: Error) => void }>()
  private closed: PageClosed | null = null
  /** The page helper's signals (S-16), in the order they came. */
  readonly signals: PageSignal[] = []
  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = (m: MessageEvent) => {
      const data = JSON.parse(String(m.data)) as CdpAnswer
      if (data.id !== undefined) {
        const call = this.pending.get(data.id)
        this.pending.delete(data.id)
        call?.answer(data)
      } else if (data.method === 'Runtime.bindingCalled' && data.params?.name === SIGNAL_BINDING) {
        try {
          const s = JSON.parse(data.params.payload ?? '') as { name?: unknown; data?: unknown }
          this.signals.push({ name: String(s.name), data: s.data, at: Date.now() })
        } catch {
          // not the helper's
        }
      }
    }
    // S-16: a socket that closes (the app quit) or fails ends every call still out at once, the close named.
    ws.onclose = (e: CloseEvent) => this.end(`the DevTools socket closed (code ${e.code}${e.reason ? `, ${e.reason}` : ''})`)
    ws.onerror = () => this.end('the DevTools socket failed')
  }
  private end(why: string): void {
    this.closed ??= new PageClosed(why, Date.now(), this.signals)
    const calls = [...this.pending.values()]
    this.pending.clear()
    for (const call of calls) call.fail(this.closed)
  }
  static async connect(port: number, ms: number): Promise<Page> {
    const until = Date.now() + ms
    for (;;) {
      let page: Page | null = null
      try {
        const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{ type: string; url: string; webSocketDebuggerUrl: string }>
        const target = list.find((t) => t.type === 'page' && !t.url.startsWith('devtools://'))
        if (target) {
          const ws = new WebSocket(target.webSocketDebuggerUrl)
          await new Promise((ok, no) => {
            ws.onopen = ok
            ws.onerror = no
          })
          page = new Page(ws)
        }
      } catch {
        // not up yet
      }
      if (page !== null) {
        // The signal binding (S-16): Runtime enabled, so its bindingCalled events come.
        await page.command('Runtime.enable', {}, 10_000)
        await page.command('Runtime.addBinding', { name: SIGNAL_BINDING }, 10_000)
        return page
      }
      if (Date.now() > until) throw new Error(`no DevTools page on port ${port}`)
      await nap(500)
    }
  }
  /** One DevTools command; answers its result, or throws its error, the close (PageClosed), or the timeout. */
  private command(method: string, params: Record<string, unknown>, ms: number): Promise<CdpAnswer> {
    return new Promise((done, failed) => {
      if (this.closed !== null) {
        failed(this.closed)
        return
      }
      const id = ++this.next
      const timer = setTimeout(() => {
        this.pending.delete(id)
        failed(new Error(`the page did not answer in ${ms} ms`))
      }, ms)
      this.pending.set(id, {
        answer: (data) => {
          clearTimeout(timer)
          if (data.error) failed(new Error(`DevTools ${method}: ${data.error.message ?? 'error'}`))
          else done(data)
        },
        fail: (err) => {
          clearTimeout(timer)
          failed(err)
        }
      })
      try {
        this.ws.send(JSON.stringify({ id, method, params }))
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(id)
        failed(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }
  /** Evaluates `expression` in the page (awaited); answers its value, or throws the page's exception. */
  async eval<T>(expression: string, ms = 300_000): Promise<T> {
    const data = await this.command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, ms)
    const exception = data.result?.exceptionDetails
    if (exception) throw new Error(`page: ${exception.exception?.description ?? exception.text ?? 'exception'}`)
    return data.result?.result?.value as T
  }
  /** Runs `body` (an async function body that may use `w`, the page helper) with the helper injected when missing. */
  run<T>(body: string, ms?: number): Promise<T> {
    return this.eval<T>(`(async () => { if (!window.__walk) { ${pageScript()} } const w = window.__walk; ${body} })()`, ms)
  }
  close(): void {
    try {
      this.ws.close()
    } catch {
      // closed already
    }
  }
}

/** A loopback port nothing listens on now. */
export async function freePort(): Promise<number> {
  for (let i = 0; i < 50; i++) {
    const port = 9400 + Math.floor(Math.random() * 500)
    const free = await new Promise<boolean>((done) => {
      const server = createServer()
      server.once('error', () => done(false))
      server.listen(port, '127.0.0.1', () => server.close(() => done(true)))
    })
    if (free) return port
  }
  throw new Error('no free loopback port')
}

// ---------------------------------------------------------------------------------------------------------------------
// The environment a walk start gets (S)

export function scrubbedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env)) {
    const u = k.toUpperCase()
    if (u.startsWith('HILBERTRAUM_') || u.startsWith('VITEST') || u === 'ELECTRON_RUN_AS_NODE' || u === 'NODE_ENV' || u === 'NODE_OPTIONS') continue
    env[k] = v
  }
  for (const [k, v] of Object.entries(extra)) {
    for (const key of Object.keys(env)) if (key.toUpperCase() === k.toUpperCase()) delete env[key]
    env[k] = v
  }
  return env
}

// ---------------------------------------------------------------------------------------------------------------------
// Holders (B7): a PowerShell process holding one file open with the sharing a row names, READY once held

export interface Hold {
  path: string
  /** The holder's end: null, or the line naming what a taskkill that did not return left (`taskkill`). Once: a later
   *  call answers the first one's result. */
  release(): Promise<string | null>
}
/** A holder's release: its input closed (it lets go and ends), 15 s for that, then a bounded taskkill of its tree. */
function releaser(child: ChildProcess): () => Promise<string | null> {
  let releasing: Promise<string | null> | null = null
  const release = async (): Promise<string | null> => {
    child.stdin?.end()
    const end = Date.now() + 15_000
    while (child.exitCode === null && Date.now() < end) await nap(50)
    return child.exitCode === null && child.pid ? await taskkill(child.pid, ['/PID', String(child.pid), '/T', '/F']) : null
  }
  return () => (releasing ??= release())
}
export async function holdFile(path: string, access: 'Read' | 'ReadWrite', share: 'Read' | 'ReadWrite' | 'None', onSpawn: (child: ChildProcess) => void): Promise<Hold> {
  const script = "$fs = [System.IO.File]::Open($env:HRW_HOLD, 'Open', $env:HRW_ACCESS, $env:HRW_SHARE); [Console]::Out.WriteLine('READY'); [Console]::Out.Flush(); [void][Console]::In.ReadLine(); $fs.Close()"
  const child = spawn(join(SYSTEM32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, HRW_HOLD: path, HRW_ACCESS: access, HRW_SHARE: share },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })
  onSpawn(child)
  let out = ''
  let err = ''
  child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
  child.stderr?.setEncoding('utf8').on('data', (d: string) => (err += d))
  child.stdin?.on('error', () => undefined)
  const until = Date.now() + 30_000
  while (!out.includes('READY')) {
    if (child.exitCode !== null || Date.now() > until) throw new Error(`the holder did not hold ${redact(path)}: ${err.trim() || out.trim() || 'no ready line'}`)
    await nap(50)
  }
  return { path, release: releaser(child) }
}

/**
 * C4 (the engine rows): a hold armed now and taken later. A PowerShell process says ARMED, spins (no sleep, no handle on
 * the paths) until one of `when` holds (a path there, or with `gone` not there; none: at once), then opens `path`
 * (FileMode.Open, `access`, `share`) again and again until it holds it (HELD and the moment, epoch ms) or `ms` passed
 * since its start (MISSED, and it ends). A file another program holds open or has not yet made is so taken the moment it
 * can be: tar's freshly written member right after tar closes it, or a folder's file right after a rename made the
 * folder. It lets go when its input closes (`release`).
 */
export async function holdWhen(path: string, access: 'Read' | 'ReadWrite', share: 'Read' | 'ReadWrite' | 'None', when: readonly RaceTarget[], ms: number, onSpawn: (child: ChildProcess) => void): Promise<Hold & { held: Promise<number | null> }> {
  const script =
    "$now = { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }; $end = (& $now) + [int64]$env:HRW_MS; $w = @(); if ($env:HRW_WHEN) { $w = $env:HRW_WHEN.Split('|') }; [Console]::Out.WriteLine('ARMED'); [Console]::Out.Flush(); $ok = $w.Count -eq 0; " +
    "while (-not $ok) { foreach ($t in $w) { $p = $t.Substring(1); $there = [System.IO.File]::Exists($p) -or [System.IO.Directory]::Exists($p); if (($t.StartsWith('+')) -eq $there) { $ok = $true; break } }; if (-not $ok -and (& $now) -gt $end) { break } }; " +
    "$fs = $null; while ($ok -and $fs -eq $null) { try { $fs = [System.IO.File]::Open($env:HRW_HOLD, 'Open', $env:HRW_ACCESS, $env:HRW_SHARE) } catch { if ((& $now) -gt $end) { break } } }; " +
    "if ($fs -eq $null) { [Console]::Out.WriteLine('MISSED'); [Console]::Out.Flush(); exit 0 }; [Console]::Out.WriteLine('HELD ' + (& $now)); [Console]::Out.Flush(); [void][Console]::In.ReadLine(); $fs.Close()"
  const child = spawn(join(SYSTEM32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, HRW_HOLD: path, HRW_ACCESS: access, HRW_SHARE: share, HRW_MS: String(ms), HRW_WHEN: when.map((t) => `${t.gone === true ? '-' : '+'}${t.path}`).join('|') },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })
  onSpawn(child)
  let out = ''
  let err = ''
  child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
  child.stderr?.setEncoding('utf8').on('data', (d: string) => (err += d))
  child.stdin?.on('error', () => undefined)
  const armedUntil = Date.now() + 30_000
  while (!out.includes('ARMED')) {
    if (child.exitCode !== null || Date.now() > armedUntil) throw new Error(`the hold on ${redact(path)} was not armed: ${err.trim() || out.trim() || 'no ARMED line'}`)
    await nap(50)
  }
  const held = (async (): Promise<number | null> => {
    const until = Date.now() + ms + 30_000
    for (;;) {
      const m = /HELD (\d+)/.exec(out)
      if (m !== null) return Number(m[1])
      if (out.includes('MISSED') || child.exitCode !== null || Date.now() > until) return null
      await nap(20)
    }
  })()
  return { path, release: releaser(child), held }
}

/** The #888 save fault (rulings Q4): a PowerShell process opens `path` (ReadWrite, sharing ReadWrite, as SQLite's own
 *  handle allows) and takes LockFile on `length` bytes at `offset`, trying every 50 ms for at most `tryMs`; READY with
 *  its try count once held, FAILED when the bytes could not be taken. Released by the row (Unlock, then the close). */
export async function holdLock(path: string, offset: number, length: number, tryMs: number, onSpawn: (child: ChildProcess) => void): Promise<Hold & { tries: number }> {
  const script =
    "$fs = [System.IO.File]::Open($env:HRW_HOLD, 'Open', 'ReadWrite', 'ReadWrite'); $o = [int64]$env:HRW_OFS; $n = [int64]$env:HRW_LEN; $tries = 0; $end = [DateTime]::UtcNow.AddMilliseconds([int]$env:HRW_TRY); while ($true) { $tries++; try { $fs.Lock($o, $n); break } catch { if ([DateTime]::UtcNow -gt $end) { [Console]::Out.WriteLine('FAILED ' + $tries + ' ' + $_.Exception.Message); [Console]::Out.Flush(); $fs.Close(); exit 3 }; Start-Sleep -Milliseconds 50 } }; [Console]::Out.WriteLine('READY ' + $tries); [Console]::Out.Flush(); [void][Console]::In.ReadLine(); $fs.Unlock($o, $n); $fs.Close()"
  const child = spawn(join(SYSTEM32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, HRW_HOLD: path, HRW_OFS: String(offset), HRW_LEN: String(length), HRW_TRY: String(tryMs) },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })
  onSpawn(child)
  let out = ''
  let err = ''
  child.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
  child.stderr?.setEncoding('utf8').on('data', (d: string) => (err += d))
  child.stdin?.on('error', () => undefined)
  const until = Date.now() + tryMs + 30_000
  while (!/READY \d+/.test(out)) {
    if (/FAILED/.test(out) || child.exitCode !== null || Date.now() > until) throw new Error(`the lock on ${redact(path)} at ${offset} (${length} bytes) was not taken: ${out.trim() || err.trim() || 'no ready line'}`)
    await nap(50)
  }
  const tries = Number(/READY (\d+)/.exec(out)![1])
  return { path, tries, release: releaser(child) }
}

// ---------------------------------------------------------------------------------------------------------------------
// The part (one vitest file run): the run, the PowerShell server, the walk profile, the decoys, what every row records

export interface AppRun {
  kind: 'BX' | 'SF' | 'AP' | 'RS'
  /** The exe as started (through the root's letter on legs A and E). */
  exe: string
  stubPid: number
  mainPid: number
  /** The app's tree when it was found (the stub, main and its children). */
  tree: number[]
  unpack: string
  port: number | null
  page: Page | null
  /** Milliseconds from the start to the window. */
  windowMs: number
  /** When the window was found (epoch ms, this machine's clock, as the page's Date.now()). */
  windowAt: number
  title: string
}

/** One sample of Row.watchStarts: the stubs alive, each per-start folder's `app\` and `7z-out\` file counts (null:
 *  absent). */
export interface StartsSample {
  at: number
  stubs: number[]
  folders: Record<string, { app: number | null; z: number | null }>
}
/** What Row.watchStarts saw: each stub and main process by pid (first and last seen, epoch ms; a main's per-start folder
 *  by name), and the samples. `apStub`: the start the watch began from (the AP's); `winner`: the start whose app runs on,
 *  named at `stop()` (K3: the start that took the single-instance lock, the AP's or a held one). */
export interface StartsWatch {
  apStub: number
  winner: number
  stubs: Map<number, { created: number; first: number; last: number }>
  mains: Map<number, { parent: number; created: number; ns: string; first: number; last: number }>
  samples: StartsSample[]
}

export class Walk {
  /** The per-start folders (`<run>\t\ns*.tmp`) the walk recorded as a walk build's: the kill rules' and CLEAN's. Only
   *  walk starts get `<run>\t` as TEMP, so the sweep also finds a killed stub's folder that no process path names. */
  readonly unpack = new Set<string>()
  /** TEMP and TMP of every start that can start an app (`appEnv`): `<run>\t`. A security program can remove the
   *  unpacked HilbertRaum.exe of the walk's vB under %TEMP% (T7.7b step 2, S-2; ledger Δ-124), so the walk needs a run
   *  folder that the security program on its computer leaves alone. Each start's stub unpacks there into a folder of
   *  its own (`ns*.tmp\app\`, #1043's fix), and the apply the app hands off to inherits it (§5.4 "Environment" keeps
   *  TEMP and TMP). The walk's own processes (vitest, the PowerShell server, the holders, the decoys) keep the real
   *  %TEMP%. */
  readonly appTemp: string
  /** F8: the builds against HEAD in BUILD_PATHS, read at the part's open (parts 1 to 3): G0 fails on a line here. */
  buildsDrift: string | null = null
  /** Every child this process spawned, by id: killed only while Node still holds it as running (exitCode null). */
  readonly spawned = new Map<number, ChildProcess>()
  readonly holds: Hold[] = []
  readonly firstStarts = new Set<string>()
  decoyPid = 0
  decoyCmdPid = 0
  decoyDir = ''
  stopped: string | null = null
  freeAtStart = 0
  private server: PsServer
  private constructor(
    readonly part: string,
    readonly run: Run
  ) {
    this.server = new PsServer(run.dir)
    this.appTemp = join(run.dir, 't')
  }

  /** The environment of a start that can start an app: the scrubbed one with TEMP and TMP at `appTemp`. */
  appEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
    return scrubbedEnv({ ...extra, TEMP: this.appTemp, TMP: this.appTemp })
  }

  /** The PowerShell server; one that ended is replaced (logged), so a row's clean-up still runs. */
  get ps(): PsServer {
    if (this.server.ended !== null) {
      const why = this.server.ended
      this.server = new PsServer(this.run.dir)
      this.run.log(`${why}: a new PowerShell server ${this.server.pid}`)
    }
    return this.server
  }

  /** The part's setup: the run, the server, APPDATA checked, the walk profile removed when nothing holds it, the decoys. */
  static async open(part: string): Promise<Walk> {
    if (!IS_WALK_HOST) refuse('the walk runs on Windows x64 only')
    // P11b T11.0b (A2): the kit's variable is part 8's only; refused before anything else is made.
    kitRequested(part)
    appData()
    const run = part === '0' ? (reuseRun() ?? newRun('0')) : findRun()
    const walk = new Walk(part, run)
    fs.mkdirSync(walk.appTemp, { recursive: true })
    // Retired with the per-build unpack folder (#1043's fix): the list of its ids an earlier walk kept.
    for (const ids of [join(walk.appTemp, 'unpack-ids.txt'), join(run.dir, 'unpack-ids.txt')]) {
      if (!fs.existsSync(ids)) continue
      fs.unlinkSync(ids)
      run.log(`the per-build unpack ids file ${redact(ids)} is retired: removed`)
    }
    run.log(`part ${part} opens (run ${run.id}); PowerShell server ${walk.ps.pid}; the apps' TEMP ${redact(walk.appTemp)}; the walk log and timing in ${redact(run.logDir)}`)
    if (part !== '0') walk.buildsDrift = buildsDrift(run)
    walk.freeAtStart = freeBytes('C:\\')
    await walk.removeProfile('before the part')
    if (part !== '0') await walk.startDecoys()
    return walk
  }

  get manifest(): BuildsManifest {
    return this.run.manifest()
  }

  /** The walk profile removed by its full name, only when no lockfile and no process names it (B10). */
  async removeProfile(when: string): Promise<void> {
    const profile = walkProfile()
    if (!fs.existsSync(profile)) return
    if (fs.existsSync(join(profile, 'lockfile'))) {
      // Chromium removes its lockfile at exit; a lockfile with no process naming the profile is a leftover of a forced end.
      const naming = (await processes(this.ps)).filter((p) => profileSwitches(p.command).includes(asFolder(profile)))
      if (naming.length > 0) refuse(`the walk profile is held by ${naming.map((p) => p.pid).join(', ')} (${when})`)
    }
    const naming = (await processes(this.ps)).filter((p) => profileSwitches(p.command).includes(asFolder(profile)))
    if (naming.length > 0) refuse(`processes name the walk profile (${when})`)
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    this.run.log(`the walk profile was removed (${when})`)
  }

  /** G0's decoys: node copied as HilbertRaum.exe outside every root, and a cmd.exe whose command line names
   *  `.\apply.cmd`, started by the walk; both must survive every row (rows.md G0, rulings Q2). */
  async startDecoys(): Promise<void> {
    this.decoyDir = join(realTemp(), `hr-walk-decoy-${this.run.id}`)
    fs.mkdirSync(this.decoyDir, { recursive: true })
    const exe = join(this.decoyDir, 'HilbertRaum.exe')
    // Only a file this call copied itself is started (T7.8 security review N4): whatever stands at the name (left by a
    // part ended before its close(), or put there by another program) is removed first, and the copy never overwrites.
    fs.rmSync(exe, { force: true })
    fs.copyFileSync(process.execPath, exe, fs.constants.COPYFILE_EXCL)
    const decoy = spawn(exe, ['-e', 'setInterval(() => {}, 3600000)'], { stdio: 'ignore', windowsHide: true, env: scrubbedEnv() })
    this.decoyPid = decoy.pid ?? 0
    this.spawned.set(this.decoyPid, decoy)
    const cmd = spawn(join(SYSTEM32(), 'cmd.exe'), ['/d', '/k', 'rem', '.\\apply.cmd', String(this.decoyPid)], { cwd: this.decoyDir, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, env: scrubbedEnv() })
    cmd.stdin?.on('error', () => undefined)
    this.decoyCmdPid = cmd.pid ?? 0
    this.spawned.set(this.decoyCmdPid, cmd)
    this.run.log(`decoys: HilbertRaum.exe (node) ${this.decoyPid}, cmd.exe ${this.decoyCmdPid}`)
  }

  decoysAlive(): boolean {
    const held = (pid: number): boolean => pid > 0 && this.spawned.get(pid)?.exitCode === null && alive(pid)
    return held(this.decoyPid) && held(this.decoyCmdPid)
  }

  /** The part's end: holders released, every walk process ended, the per-start folders and the walk profile removed, the
   *  decoys ended last by their own ids, the server stopped. Answers what it could not do. */
  async close(): Promise<string[]> {
    const problems: string[] = []
    for (const h of this.holds.splice(0)) {
      const left = await h.release()
      if (left !== null) problems.push(left)
    }
    try {
      await this.sweepUnpack(problems)
      await this.removeProfile('after the part')
    } catch (err) {
      problems.push(String(err))
    }
    for (const pid of [this.decoyCmdPid, this.decoyPid]) {
      const child = this.spawned.get(pid)
      if (!child || child.exitCode !== null) continue
      const left = await taskkill(pid, ['/PID', String(pid), '/T', '/F'])
      if (left !== null) problems.push(left)
    }
    if (this.decoyDir !== '') {
      const until = Date.now() + 10_000
      while (alive(this.decoyPid) && Date.now() < until) await nap(100)
      fs.rmSync(this.decoyDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
    const free = freeBytes('C:\\')
    this.run.log(`part ${this.part} closes: C: free ${(free / 1e9).toFixed(2)} GB (at the start ${(this.freeAtStart / 1e9).toFixed(2)} GB)`)
    this.server.stop((line) => this.run.log(`the PowerShell server: ${line}`))
    return problems
  }

  /** Records a start's folder directly in `appTemp` as a walk build's (the kill rules' and CLEAN's): `ns*.tmp`, or
   *  another shape a follow() refuses next (an old build's per-build folder, which the sweep leaves in place). */
  record(dir: string): void {
    this.unpack.add(dir)
  }

  /** What a stub leaves in `appTemp` when it is ended by force (B9; #1043's cost): its per-start folder `ns*.tmp\` with
   *  the archive and the app unpacked from it. Only walk starts get this TEMP, so every `ns*.tmp` there is a walk start's;
   *  an app.asar in it that reads as another package's keeps it in place. A folder goes only while no process runs from
   *  it and no HilbertRaum process but the decoy runs (a live stub runs from the root and may own a folder its app has
   *  not reached yet). Nothing else in `appTemp` is ever removed. Called once the row's processes are gone. */
  async sweepUnpack(problems: string[]): Promise<void> {
    const temp = this.appTemp
    for (const name of nsFolders(temp)) this.unpack.add(join(temp, name))
    if (this.unpack.size === 0) return
    const procs = await processes(this.ps)
    const stubs = procs.filter((p) => /^hilbertraum/i.test(p.name) && p.pid !== this.decoyPid)
    for (const dir of [...this.unpack]) {
      if (!fs.existsSync(dir)) {
        this.unpack.delete(dir)
        continue
      }
      const foreign = [join(dir, 'app', 'resources', 'app.asar'), join(dir, '7z-out', 'resources', 'app.asar')].some((a) => {
        const name = fs.existsSync(a) ? asarPackageName(a) : null
        return name !== null && name !== WALK_PACKAGE
      })
      if (comparable(dirname(dir)) !== comparable(temp) || !NS_TEMP.test(basename(dir)) || foreign) {
        problems.push(`a start's folder that is not a walk build's per-start folder in the walk's TEMP (left in place): ${redact(dir)}`)
        continue
      }
      if (procs.some((p) => p.path !== '' && inside(dir, p.path)) || stubs.length > 0) {
        problems.push(`a per-start folder is still in use: ${redact(dir)}`)
        continue
      }
      const size = filesIn(dir)
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
        this.unpack.delete(dir)
        this.run.log(`removed the per-start folder ${redact(dir)} (${size.files} files, ${size.bytes} bytes)`)
      } catch (err) {
        problems.push(`the per-start folder ${redact(dir)} could not be removed: ${String(err)}`)
      }
    }
  }
}

export function freeBytes(path: string): number {
  const s = fs.statfsSync(path)
  return Number(s.bavail) * Number(s.bsize)
}

/** One point of spike 6's disk cost (TC-E, TB-E). */
export interface DiskSnapshot {
  driveFree: number
  updatesBytes: number
  cFree: number
  line: string
}
/**
 * Spike 6's `Save-DiskSnapshot` (spike-6-steps.md:28-41), read by the walk (P11b T11.6 round 4b-1, TC-E and TB-E): the
 * free bytes of `rootDir`'s volume, the bytes of every file below `<rootDir>\updates` at any depth (0 when it is absent),
 * the free bytes of `cDrive`'s volume, and the spike's line `<time> <label> drive_free=<n> updates_bytes=<n> c_free=<n>`
 * (its time in UTC, to the second, where the spike wrote the local time). Reads only.
 */
export function diskSnapshot(label: string, rootDir: string, cDrive = 'C:\\', now = new Date()): DiskSnapshot {
  const driveFree = freeBytes(rootDir)
  const updatesBytes = filesIn(join(rootDir, 'updates')).bytes
  const cFree = freeBytes(cDrive)
  return { driveFree, updatesBytes, cFree, line: `${now.toISOString().replace(/\.\d{3}Z$/, 'Z')} ${label} drive_free=${driveFree} updates_bytes=${updatesBytes} c_free=${cFree}` }
}

// ---------------------------------------------------------------------------------------------------------------------
// The row

/** A start's key in `Walk.firstStarts` (a leg's first start of an exe gets the longer budget): the exe's name and the leg. */
const startKey = (root: Root, exe: string): string => `${comparable(exe).split('\\').pop()}|${root.leg}`

export class Row {
  readonly started = Date.now()
  readonly roots: Root[] = []
  readonly apps: AppRun[] = []
  /** The start files' cmd.exe the row started (the Q2 rule's parents of a resume). */
  readonly sfCmds: number[] = []
  /** Every app main process id the row recorded (the Q2 rule's parents and arguments). */
  readonly mainPids: number[] = []
  /** The first press of a hand-off in the row (the Q2 rule's creation-time floor). */
  pressedAt: number | null = null
  readonly notes: string[] = []
  /** Per-start folders a row left on purpose (a killed stub's, K5): CLEAN must remove each, else it reports a problem. */
  readonly mustGo: string[] = []
  /** The race rows' PowerShell servers (`raceServer`), each ended by CLEAN first. */
  private readonly races: PsServer[] = []
  /** W3: the row started Linux in WSL (`wslStart`): CLEAN then sweeps the run's Linux processes (`wslSweep`). */
  private wslStarted = false
  private readonly until: number | null
  /** The real %TEMP%'s per-start folders when the row began (the guard of `escapedTemp`). */
  private readonly realTempBefore: Set<string>
  /** C4: the bus the row's last pull-stick root was read on (`busOf`), for the USB 2 rows' words. */
  bus: string | null = null

  constructor(
    readonly walk: Walk,
    readonly name: string
  ) {
    if (!ROW_NAME.test(name)) throw new Error(`a row name is ${ROW_NAME}`)
    const until = process.env[UNTIL_VARIABLE]
    const m = until === undefined ? null : /^([A-Za-z0-9-]+):(\d+)$/.exec(until)
    this.until = m !== null && m[1] === name ? Number(m[2]) : null
    this.realTempBefore = new Set(nsFolders(realTemp()))
    walk.run.log(`row ${name} begins`)
  }

  /** The guard on the walk's TEMP: a per-start folder (`ns*.tmp\`) new in the real %TEMP% since the row began means a
   *  start escaped `appTemp` (or another NSIS program ran): one line each, nothing removed. */
  escapedTemp(): void {
    const temp = realTemp()
    for (const name of nsFolders(temp)) {
      if (this.realTempBefore.has(name)) continue
      let made = '?'
      try {
        made = fs.statSync(join(temp, name)).birthtime.toISOString()
      } catch {
        made = 'gone'
      }
      this.note(`TEMP guard: a new folder in the real %TEMP%: ${name} (made ${made}); a start may have escaped the walk's TEMP`)
    }
  }

  get run(): Run {
    return this.walk.run
  }
  get ps(): PsServer {
    return this.walk.ps
  }
  note(text: string): void {
    this.notes.push(text)
    this.run.log(`${this.name}: ${text}`)
  }
  /** The end of a numbered step: the debugging stop (UNTIL_VARIABLE) ends the row here. */
  step(n: number): void {
    this.note(`step ${n} done (${Math.round((Date.now() - this.started) / 1000)} s into the row)`)
    if (this.until !== null && n >= this.until) throw new StopAfter(`${this.name} stopped after step ${n} (${UNTIL_VARIABLE})`)
  }

  // ---- roots

  /** A new root (B5): an empty, marked folder, its layout, and a `subst` letter on every leg but N and U. Leg TF reads the
   *  USB check first (Q11); leg P (C4) judges the pull stick's drive (`pullParent` with `pullDrive`) and records its bus
   *  (`busOf`, never refused); leg U writes a marker through its loopback spelling first (Q8, `uncMarker`). `keep`: the
   *  root outlives the row's CLEAN (Root.kept). `exe` (P11b T11.6): `vAp` makes a vAp root, vAp's exe and the model
   *  manifests with its engine pins (`manifestsAp`) in place of vA's. */
  root(leg: Leg, opts: { gate?: boolean; suffix?: string; exe?: 'vA' | 'vAp' | 'none'; keep?: boolean } = {}): Root {
    const m = this.walk.manifest
    if (opts.exe === 'vAp' && (m.vAp === undefined || m.manifestsAp === undefined)) throw new Error('the builds predate vAp (P11b T11.6): part 0 again')
    let runDir: string
    let dir: string
    if (leg === 'E' || leg === 'TF' || leg === 'TE' || leg === 'P' || leg === 'V') {
      const variable = leg === 'E' ? STICK_VARIABLE : leg === 'P' ? PULL_VARIABLE : leg === 'V' ? VHD_VARIABLE : timingVariable(leg)
      const folder = process.env[variable]
      if (folder === undefined || folder === '') refuse(`leg ${leg} needs ${variable}`)
      // C4: the pull stick is judged with its drive's facts read now (a pull can damage nothing else on it), and its bus
      // recorded, never refused (brief-impl-3 change 1).
      const parent = leg === 'E' ? stickParent(folder!) : leg === 'P' ? pullParent(folder!, pullDrive(folder![0]!)) : leg === 'V' ? vhdParent(folder!) : timingParent(folder!, leg)
      if (leg === 'TF') checkUsb2((line) => this.note(line), `root ${this.name}${opts.suffix ?? ''}`)
      if (leg === 'P') this.bus = busOf((line) => this.note(line), `root ${this.name}${opts.suffix ?? ''}`)
      if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true })
      runDir = join(parent, leg === 'E' ? this.run.id : `hr-walk-${this.run.id}`)
      if (!fs.existsSync(runDir)) {
        fs.mkdirSync(runDir)
        fs.writeFileSync(join(runDir, RUN_MARKER), `${JSON.stringify({ run: this.run.id, created: new Date().toISOString(), part: this.walk.part })}\n`, { flag: 'wx' })
      }
      dir = join(runDir, `${this.name}${opts.suffix ?? ''}`)
    } else {
      runDir = this.run.dir
      dir = join(runDir, leg === 'N' ? NON_ASCII_NAME : leg === 'U' ? `U${opts.suffix ?? ''}` : `${this.name}${opts.suffix ?? ''}`)
    }
    // Leg U (Q8): the root is the loopback spelling; the guard judges the local folder it maps to.
    const unc = leg === 'U' ? uncOf(dir) : null
    if (unc !== null && comparable(uncLocal(unc)) !== comparable(dir)) refuse(`the loopback spelling of ${redact(dir)} maps elsewhere`)
    checkPlace(unc === null ? dir : uncLocal(unc), 'new-root')
    fs.mkdirSync(dir)
    const letter = leg === 'N' || leg === 'U' ? null : substFree(dir)
    if (letter !== null) checkSubst(letter, dir)
    const path = unc !== null ? `${unc}\\` : letter === null ? `${dir}\\` : `${letter}:\\`
    const root: Root = { row: this.name, leg, dir, letter, path, runDir, ...(opts.keep === true ? { kept: true } : {}) }
    this.roots.push(root)
    if (unc !== null) this.uncMarker(root)
    const t0 = Date.now()
    if (opts.exe === 'vAp') fs.copyFileSync(m.vAp.exe, at(root, exeName(VAP)), fs.constants.COPYFILE_EXCL)
    else if (opts.exe !== 'none') fs.copyFileSync(m.vA.exe, at(root, exeName(VA)), fs.constants.COPYFILE_EXCL)
    for (const name of START_FILES) fs.copyFileSync(join(m.launchers, name), at(root, name), fs.constants.COPYFILE_EXCL)
    fs.mkdirSync(at(root, 'config'))
    fs.writeFileSync(at(root, 'config', 'drive.json'), '{}')
    if (opts.gate !== false) fs.writeFileSync(at(root, 'config', 'policy.json'), '{"workspace":{"encryption_required":true}}')
    fs.cpSync(opts.exe === 'vAp' ? m.manifestsAp : m.manifests, at(root, 'model-manifests'), { recursive: true, errorOnExist: true })
    fs.mkdirSync(at(root, 'models'))
    this.run.time('root made (copies)', Date.now() - t0, leg)
    this.note(`root ${leg}${letter === null ? '' : ` on ${letter}:`} made${root.kept === true ? ` (kept past the row for a later part, ${LAST_VARIABLE}=${lastPart()})` : ''}`)
    return root
  }

  /** Q8 (the UNC row's first step): a marker written through the root's loopback spelling (never over an entry), read
   *  back from its local folder, then removed through the loopback spelling again. A write, read or removal the
   *  loopback path refuses ends the row as stopped (StopAfter), the refusal named: the owner is then asked (Q8), and
   *  the root, already the row's, goes in CLEAN. A marker that does not read back there is a guard's refusal
   *  (`uncReadBack`, T11.R M1.5). */
  private uncMarker(root: Root): void {
    const name = 'hr-walk-unc-marker.txt'
    const text = `${this.run.id} ${new Date().toISOString()}`
    const step = (what: string, call: () => void): void => {
      try {
        call()
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? 'no code'
        throw new StopAfter(`UNC (Q8): ${what} through the loopback path was refused (${code}: ${redact(String((err as Error).message ?? err))}); the owner is asked (Q8)`)
      }
    }
    step('the marker\u{2019}s write', () => fs.writeFileSync(join(root.path, name), text, { flag: 'wx' }))
    uncReadBack(text, fs.existsSync(join(root.dir, name)) ? fs.readFileSync(join(root.dir, name), 'utf8') : null, root.path, root.dir)
    step('the marker\u{2019}s removal', () => fs.unlinkSync(join(root.path, name)))
    this.note(`UNC (Q8): a marker written through ${redact(root.path)}, read back from ${redact(root.dir)} and removed`)
  }

  // ---- starts

  /** A bare start (BX): the root's exe with the walk profile's switch and a DevTools port; no HILBERTRAUM_DRIVE_ROOT. A
   *  stall with the walk's own budget is retried once (#1107, `stallRetried`). */
  async bare(root: Root, exe: string, opts: { env?: Record<string, string>; budgetMs?: number } = {}): Promise<AppRun> {
    const once = async (): Promise<AppRun> => {
      if (root.letter !== null) checkSubst(root.letter, root.dir)
      const port = await freePort()
      const t0 = Date.now()
      const child = spawn(exe, [`--user-data-dir=${walkProfile()}`, `--remote-debugging-port=${port}`], { cwd: dirname(exe), env: this.walk.appEnv(opts.env), stdio: 'ignore', windowsHide: false })
      if (child.pid === undefined) throw new Error(`the bare start of ${redact(exe)} did not spawn`)
      this.walk.spawned.set(child.pid, child)
      return this.follow('BX', root, exe, child.pid, t0, port, opts.budgetMs)
    }
    return this.retryStall('BX', opts.budgetMs !== undefined, once, once)
  }

  /** #1107: `start` through `stallRetried`; before `again`, the stalled start's tree is ended by its stub's pid (the kill
   *  rules), and the retry is noted and kept for the row's record (`Run.retried`). */
  private async retryStall(kind: AppRun['kind'], rowBudget: boolean, start: () => Promise<AppRun>, again: (() => Promise<AppRun>) | null): Promise<AppRun> {
    const out = await stallRetried(kind, rowBudget, start, again === null ? null : async (stall) => {
      await this.kill(stall.stubPid, `#1107: the stalled ${stall.kind} start of ${basename(stall.exe)}`)
      const until = Date.now() + 30_000
      while (treeOf(stall.stubPid, await processes(this.ps)).length > 0 && Date.now() < until) await nap(250)
      const text = `stalled start retried once (#1107): ${stall.kind} ${basename(stall.exe)} ${stall.ms}`
      this.note(text)
      this.run.retried(this.name, text)
      return again()
    })
    return out.app
  }

  /** A second start of the root's `exe` beside a running one (Q16: observed and recorded, never failed on): the walk
   *  profile's switch and no DevTools port, so its main finds the first instance's lock and hands it `second-instance`.
   *  Its own process tree is watched until it ends (at most `ms`); a native box one of its processes shows is recorded
   *  and closed (WM_CLOSE); a tree still there at the bound is ended by its stub's pid. */
  async secondStart(root: Root, exe: string, ms = 60_000): Promise<{ code: number | null | 'killed'; ms: number; boxes: string[] }> {
    if (root.letter !== null) checkSubst(root.letter, root.dir)
    const t0 = Date.now()
    const child = spawn(exe, [`--user-data-dir=${walkProfile()}`], { cwd: dirname(exe), env: this.walk.appEnv(), stdio: 'ignore', windowsHide: false })
    const pid = child.pid
    if (pid === undefined) throw new Error(`the second start of ${redact(exe)} did not spawn`)
    this.walk.spawned.set(pid, child)
    let code: number | null | 'killed' | undefined
    child.once('exit', (c) => {
      code = c
    })
    const boxes: string[] = []
    const closed = new Set<number>()
    while (code === undefined && Date.now() - t0 < ms) {
      const tree = treeOf(pid, await processes(this.ps)).map((x) => x.pid)
      for (const w of (await windowsOf(this.ps, tree)).filter((x) => x.visible && x.cls === '#32770' && !closed.has(x.hwnd))) {
        closed.add(w.hwnd)
        boxes.push(`+${Date.now() - t0} ms ${w.title}`)
        await postClose(this.ps, w.hwnd, 'close')
      }
      await nap(250)
    }
    if (code === undefined) {
      const left = await taskkill(pid, ['/PID', String(pid), '/T', '/F'])
      if (left !== null) this.note(`second start: ${left}`)
      code = 'killed'
    }
    this.note(`second start of ${redact(exe)}: ended (${String(code)}) after ${Date.now() - t0} ms; boxes ${JSON.stringify(boxes)}`)
    return { code, ms: Date.now() - t0, boxes }
  }

  /**
   * W3 (rulings T6-O2, design §3.3 step 5): the Linux app of the root copy `copy` (`copyForWsl`'s, in the run folder on
   * C:) started in WSL by its start file (`wslStartArgv`), only after the copy is compared with its root `source` again
   * (any difference is a guard's refusal: nothing starts). Answers the process group id the start printed, for
   * `wslKill`, and wsl.exe, the walk's own process.
   */
  async wslStart(source: string, copy: string, ms = 60_000): Promise<{ pid: number; child: ChildProcess }> {
    const diff = treeDifferences(source, copy)
    if (diff.length > 0) refuse(`W3: the copy for WSL differs from its root before the start (${diff.length}): ${diff.slice(0, 5).join('; ')}`)
    const child = spawn(join(SYSTEM32(), 'wsl.exe'), wslStartArgv(copy, this.run.id), { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    if (child.pid === undefined) throw new Error('wsl.exe did not spawn')
    this.walk.spawned.set(child.pid, child)
    const pid = await new Promise<number>((done, failed) => {
      let out = ''
      const timer = setTimeout(() => failed(new Error(`W3: the WSL start printed no process group within ${ms} ms`)), ms)
      child.stdout!.on('data', (d: Buffer) => {
        out = `${out}${d.toString('utf8')}`.slice(-4096)
        const m = /(?:^|\n)pid=(\d+)\r?\n/.exec(out)
        if (m !== null) {
          clearTimeout(timer)
          done(Number(m[1]))
        }
      })
      child.once('exit', (code) => {
        clearTimeout(timer)
        failed(new Error(`W3: wsl.exe ended (${String(code)}) before the start printed its process group`))
      })
    })
    this.note(`W3: the Linux start of ${redact(copy)} in WSL (${WSL_DISTRO}): process group ${pid}, home ${wslHome(this.run.id)}`)
    this.wslStarted = true
    return { pid, child }
  }
  /** W3: ends the WSL start's process group `pid` (`wslKillArgv`), then every other process of the run's starts
   *  (`wslSweep`: the apply's restart of vB runs in a session of its own); each bounded at 60 s, noted. */
  wslKill(pid: number, reason: string): void {
    const r = spawnSync(join(SYSTEM32(), 'wsl.exe'), wslKillArgv(pid), { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
    const said = String(r.stderr ?? '').trim()
    this.note(`W3: kill -TERM of the WSL process group ${pid} (${reason}): exit ${String(r.status)}${said === '' ? '' : `, ${said.slice(0, 200)}`}`)
    this.wslSweep(reason)
  }
  /** W3 (T11.6 fix 6b): `wslSweepArgv` run once, noted; answers its problem (a process of the run left, or no answer),
   *  or null. CLEAN runs it again for a row that started Linux and counts what it answers. */
  wslSweep(reason: string): string | null {
    const r = spawnSync(join(SYSTEM32(), 'wsl.exe'), wslSweepArgv(this.run.id), { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
    const counts = wslSweepCounts(String(r.stdout ?? ''))
    this.note(`W3: the sweep of the run's Linux processes (${reason}): ${counts === null ? `no answer (exit ${String(r.status)})` : `${counts.swept} found, ${counts.left} left`}`)
    if (counts === null) return `W3: the sweep of the run's Linux processes gave no answer (exit ${String(r.status)})`
    return counts.left > 0 ? `W3: ${counts.left} Linux process(es) of the run left in WSL after KILL` : null
  }

  /** A start-file start (SF), as a double-click runs it: `cmd.exe /d /c ""<root>\Start HilbertRaum.cmd""`, stdin
   *  ignored, NoDefaultCurrentDirectoryInExePath=1, the scrubbed environment. Answers once the cmd has ended. */
  async startFile(root: Root, ms = 120_000): Promise<{ code: number | null; ms: number; cmdPid: number; at: number }> {
    if (root.letter !== null) checkSubst(root.letter, root.dir)
    const t0 = Date.now()
    const child = spawn(join(SYSTEM32(), 'cmd.exe'), ['/d', '/c', `""${at(root, 'Start HilbertRaum.cmd')}""`], {
      cwd: root.path,
      env: this.walk.appEnv({ NoDefaultCurrentDirectoryInExePath: '1' }),
      stdio: ['ignore', 'ignore', 'ignore'],
      windowsVerbatimArguments: true,
      windowsHide: true
    })
    const pid = child.pid ?? -1
    this.walk.spawned.set(pid, child)
    this.sfCmds.push(pid)
    const code = await new Promise<number | null>((done) => {
      const timer = setTimeout(() => done(-1), ms)
      child.once('exit', (c) => {
        clearTimeout(timer)
        done(c)
      })
    })
    this.note(`start file ended with ${code} after ${Date.now() - t0} ms (cmd ${pid})`)
    return { code, ms: Date.now() - t0, cmdPid: pid, at: t0 }
  }

  /** The app a start file, the apply or a resume started from the root's exe (`name`), created at or after `since`. A
   *  start file's stall with the walk's own budget is retried once by running the start file again (#1107); an AP or RS
   *  stall is labelled (`stallRetried`). */
  async appFrom(root: Root, name: string, since: number, kind: AppRun['kind'], budgetMs?: number): Promise<AppRun> {
    const from = async (t: number): Promise<AppRun> => {
      const stub = await this.stubFrom(root, name, t, budgetMs ?? 300_000)
      return this.follow(kind, root, at(root, name), stub.pid, Math.max(stub.created, t), null, budgetMs)
    }
    const again = kind === 'SF' ? async (): Promise<AppRun> => from((await this.startFile(root)).at) : null
    return this.retryStall(kind, budgetMs !== undefined, () => from(since), again)
  }
  /** The first process from the root's `name` created at or after `since` (100 ms polls): a start's stub. */
  async stubFrom(root: Root, name: string, since: number, budgetMs = 300_000): Promise<WinProc> {
    const exe = at(root, name)
    const real = join(root.dir, name)
    const until = Date.now() + budgetMs
    for (;;) {
      const p = (await processes(this.ps)).find((x) => (comparable(x.path) === comparable(exe) || comparable(x.path) === comparable(real)) && x.created >= since - 2000)
      if (p) return p
      if (Date.now() > until) throw new Error(`${this.name}: no process from ${name} on the root within ${budgetMs} ms`)
      await nap(100)
    }
  }

  /** Follows a start to its window (B10's launch guard on the way): main found, the walk profile's lockfile, the asar's
   *  name, the profile every process of the app names, its per-start folder recorded, a visible titled window. */
  async follow(kind: AppRun['kind'], root: Root, exe: string, stubPid: number, since: number, port: number | null, budgetMs?: number): Promise<AppRun> {
    const key = startKey(root, exe)
    const first = !this.walk.firstStarts.has(key)
    // A hang detector (P11a T11.1 review S3-1): 60 s, 180 s for a leg's first start, on the box; times 4 on CI, where
    // windows-2025 took 13.4 to 15.1 s from a start to its window (the box's median 11.6 s). testBudgetMs, not
    // hangBudgetMs: the latter's 45 s CI ceiling would narrow it.
    const budget = budgetMs ?? testBudgetMs(first ? 180_000 : 60_000)
    const until = since + budget
    const profile = walkProfile()
    // S-14: every walk process seen while this start is followed (the root's exes, the walk's TEMP), for a stall's capture.
    const watched = new Map<number, Watched>()
    const sample = async (): Promise<WinProc[]> => {
      const all = await processes(this.ps)
      noteWalkProcesses(watched, all, [root.path, root.dir, this.walk.appTemp])
      return all
    }
    let main: WinProc | undefined
    let tree: WinProc[] = []
    for (;;) {
      tree = treeOf(stubPid, await sample())
      main = tree.find((p) => p.name.toLowerCase() === 'hilbertraum.exe' && p.pid !== stubPid && !/\s--type=/.test(p.command))
      const renderer = tree.some((p) => /\s--type=renderer/.test(p.command))
      if (main && renderer && fs.existsSync(join(profile, 'lockfile'))) break
      if (tree.length === 0) {
        await this.stallCapture(kind, exe, stubPid, root, since, watched)
        throw new Error(`${this.name}: the ${kind} start of ${basename(exe)} ended before its window (${Date.now() - since} ms)`)
      }
      if (Date.now() > until) {
        await this.stallCapture(kind, exe, stubPid, root, since, watched)
        await this.watchPast(kind, stubPid, since, watched, sample)
        throw new StartStall(`${this.name}: the ${kind} start of ${basename(exe)} reached no window within ${budget} ms`, kind, exe, stubPid, Date.now() - since)
      }
      await nap(400)
    }
    // The launch guard (B10, CF-82): the main process names the walk profile only on a bare start, every child names it.
    const mainSwitch = profileSwitches(main.command)
    if (JSON.stringify(mainSwitch) !== JSON.stringify(kind === 'BX' ? [asFolder(profile)] : [])) refuse(`${kind} main process names the profile ${JSON.stringify(mainSwitch)}`)
    const named = tree.filter((p) => /\s--type=/.test(p.command)).flatMap((p) => profileSwitches(p.command))
    if (named.length === 0 || named.some((p) => p !== asFolder(profile))) refuse(`${kind} children name another profile: ${JSON.stringify([...new Set(named)])}`)
    const unpack = dirname(main.path)
    const name = asarPackageName(join(unpack, 'resources', 'app.asar'))
    if (name !== WALK_PACKAGE) refuse(`${kind} runs an app.asar named ${String(name)}`)
    // #1043's fix: each start unpacks into a folder of its own in the walk's TEMP, `<run>\t\ns*.tmp\app\`; the folder
    // is recorded (the kill rules, CLEAN) before any other shape fails the row (an old build's per-build folder, or a
    // start that escaped the walk's TEMP).
    const top = topUnder(this.walk.appTemp, main.path)
    if (top !== null) this.walk.record(top)
    this.mainPids.push(main.pid)
    if (nsOf(this.walk.appTemp, main.path) === null) {
      throw new Error(`${this.name}: the ${kind} start of ${basename(exe)} runs from ${redact(unpack)}, not a per-start folder <run>\\t\\ns*.tmp\\app (${top === null ? 'outside the walk\u{2019}s TEMP' : 'the builds predate #1043\u{2019}s fix: part 0 again'})`)
    }
    let window: WinWindow | undefined
    for (;;) {
      window = (await windowsOf(this.ps, tree.map((p) => p.pid))).find((w) => w.visible && w.title !== '')
      if (window) break
      if (Date.now() > until) {
        await this.stallCapture(kind, exe, stubPid, root, since, watched)
        await this.watchPast(kind, stubPid, since, watched, sample)
        throw new StartStall(`${this.name}: the ${kind} start of ${basename(exe)} showed no window within ${budget} ms`, kind, exe, stubPid, Date.now() - since)
      }
      await nap(400)
      tree = treeOf(stubPid, await sample())
    }
    const windowAt = Date.now()
    const windowMs = windowAt - since
    this.walk.firstStarts.add(key)
    this.run.time(`${kind} ${basename(exe)} to its window${first ? ' (first start)' : ''}`, windowMs, root.leg)
    const page = port === null ? null : await Page.connect(port, 60_000)
    const app: AppRun = { kind, exe, stubPid, mainPid: main.pid, tree: tree.map((p) => p.pid), unpack, port, page, windowMs, windowAt, title: window.title }
    this.apps.push(app)
    this.note(`${kind} ${basename(exe)}: stub ${stubPid}, main ${main.pid}, window "${window.title}" after ${windowMs} ms; unpacked in ${redact(unpack)}`)
    return app
  }

  /**
   * K3 (P11a walk runs 2 and 3, windows-2025): `first` (the AP's stub) and the root's later starts of the same `exe` (CE-D1's
   * held starts: every stub from it created since `first`) unpack at once and race for the app's single-instance lock;
   * which one takes it is not specified (§5.6) and does not matter to the user (one window). The start that holds it
   * (`lockRace`) is followed to its window (`follow`: the launch guard, the per-start folder) and named in the log; a
   * start whose main ended at the lock is logged, not failed. Fails when every start ended or none held the lock within
   * the budget (as `follow`'s, from `first`), when two starts hold a renderer, and when a walk window other than the
   * holder's shows (another root's or version's, or a second one).
   */
  async followAny(kind: AppRun['kind'], root: Root, exe: string, first: WinProc, budgetMs?: number): Promise<AppRun> {
    // #1107: an AP stall is labelled (never retried: its row is re-run alone).
    return this.retryStall(kind, true, () => this.followAnyOnce(kind, root, exe, first, budgetMs), null)
  }
  private async followAnyOnce(kind: AppRun['kind'], root: Root, exe: string, first: WinProc, budgetMs?: number): Promise<AppRun> {
    const budget = budgetMs ?? testBudgetMs(this.walk.firstStarts.has(startKey(root, exe)) ? 60_000 : 180_000)
    const since = first.created
    const until = since + budget
    const exes = [comparable(exe), comparable(join(root.dir, basename(exe)))]
    const starts = new Map<number, WinProc>([[first.pid, first]])
    const mains = new Map<number, number>()
    const watched = new Map<number, Watched>()
    let holder: number
    for (;;) {
      const all = await processes(this.ps)
      noteWalkProcesses(watched, all, [root.path, root.dir, this.walk.appTemp])
      for (const p of all) if (exes.includes(comparable(p.path)) && p.created >= since && !starts.has(p.pid)) starts.set(p.pid, p)
      for (const stub of starts.keys()) {
        const main = treeOf(stub, all).find((p) => p.pid !== stub && p.name.toLowerCase() === 'hilbertraum.exe' && !/\s--type=/.test(p.command))
        if (main && !mains.has(stub)) mains.set(stub, main.pid)
      }
      const race = lockRace([...starts.keys()], all)
      if (race.holders.length > 1) {
        await this.stallCapture(kind, exe, first.pid, root, since, watched)
        throw new Error(`${this.name}: ${race.holders.length} starts of ${basename(exe)} hold a renderer at once (stubs ${race.holders.join(', ')}): two instances`)
      }
      if (race.holders.length === 1) {
        holder = race.holders[0]!
        break
      }
      if (race.alive.length === 0) {
        await this.stallCapture(kind, exe, first.pid, root, since, watched)
        throw new Error(`${this.name}: the ${kind} start of ${basename(exe)} and the ${starts.size - 1} starts after it ended before a window (${Date.now() - since} ms)`)
      }
      if (Date.now() > until) {
        await this.stallCapture(kind, exe, first.pid, root, since, watched)
        throw new StartStall(`${this.name}: no start of ${basename(exe)} since the ${kind} start held the lock within ${budget} ms (${race.alive.length} of ${starts.size} still running)`, kind, exe, first.pid, Date.now() - since)
      }
      await nap(400)
    }
    const held = [...starts.values()].filter((s) => s.pid !== first.pid).sort((a, b) => a.created - b.created || a.pid - b.pid)
    const label = (pid: number): string => (pid === first.pid ? kind : `held start ${held.findIndex((s) => s.pid === pid) + 1}`)
    // Followed from the holder's own start, to the same bound.
    const from = Math.max(starts.get(holder)!.created, since)
    const app = await this.follow(kind, root, exe, holder, from, null, until - from)
    this.note(`the lock went to ${label(holder)} (stub ${holder})`)
    // The other starts at the holder's window: a main that ended lost the lock (logged, not a failure).
    const all = await processes(this.ps)
    const others = [...starts.keys()].filter((pid) => pid !== holder)
    this.note(
      `the other starts at its window: ${others.map((pid) => `${label(pid)} (stub ${pid}): ${mains.has(pid) ? `its main ${mains.get(pid)} ${all.some((p) => p.pid === mains.get(pid)) ? 'still ending' : 'ended (the lock was taken)'}` : `no main seen${treeOf(pid, all).length === 0 ? ', the stub gone' : ''}`}`).join('; ') || 'none'}`
    )
    // One window of the walk: the holder's. A visible titled window of any other walk process (from the run folder or a
    // root of the row, or below one: a start of another root or version, a second instance) fails.
    const walkPids = new Set(
      all
        .filter((p) => p.pid !== this.walk.decoyPid && p.path !== '' && (inside(this.walk.run.dir, p.path) || this.roots.some((r) => inside(r.dir, p.path) || inside(r.path, p.path))))
        .flatMap((p) => treeOf(p.pid, all).map((x) => x.pid))
    )
    for (const p of treeOf(holder, all)) walkPids.delete(p.pid)
    const strays = (await windowsOf(this.ps, [...walkPids])).filter((w) => w.visible && w.title !== '')
    if (strays.length > 0) {
      const name = new Map(all.map((p) => [p.pid, redact(p.path)]))
      throw new Error(`${this.name}: a walk window beside ${label(holder)}'s: ${strays.map((w) => `pid ${w.pid} ${name.get(w.pid) ?? '?'} "${w.title}"`).join('; ')}`)
    }
    return app
  }

  /** A start that reached no window or ended before it (S-2), read only and written into the row's log before CLEAN:
   *  every top-level window by process name and pid (visible ones, plus every window of the start's tree and of the
   *  security programs; a title only for the start's and the security programs' windows, another program's title by its
   *  length only), each thread's state and wait reason in the start's tree, and what the walk's TEMP holds (each
   *  per-start folder's `app\` and `7z-out\`). S-14 adds the tree's command lines (each child's `--type=`), its windows'
   *  show state, every walk process seen while the start was followed (the root's other starts with them), and the
   *  newest lines of the app's own logs: the walk profile's text logs, the root's `logs\` and `update.log`. */
  private async stallCapture(kind: string, exe: string, stubPid: number, root: Root, since: number, watched: Map<number, Watched>): Promise<void> {
    await this.stallDetails(stubPid, root, since, watched)
    try {
      await this.ps.win()
      const procs = await processes(this.ps)
      const tree = treeOf(stubPid, procs)
      const inTree = new Set(tree.map((p) => p.pid))
      const names = new Map(procs.map((p) => [p.pid, p.name]))
      // A security program's windows are listed even when hidden; Windows Error Reporting's too (it may hold the start's
      // crash box), but its title is another program's name: its length only, as for every other program's.
      const security = (name: string): boolean => /^(norton|ns[a-z]*\.exe$|securityhealth|smartscreen|consent|msmpeng|mpdefender)/i.test(name)
      const titled = (pid: number, name: string): boolean => inTree.has(pid) || security(name)
      const listed = (pid: number, name: string): boolean => titled(pid, name) || /^werfault/i.test(name)
      const all = (await this.ps.json<string[]>('ConvertTo-Json -Compress -InputObject @([HrWalkWin]::AllWindows())')) ?? []
      const shown: string[] = []
      for (const line of all) {
        const [pid, hwnd, cls, visible, iconic, ...rest] = line.split('\t')
        const n = Number(pid)
        const name = names.get(n) ?? '?'
        if (visible !== '1' && !listed(n, name)) continue
        const title = rest.join(' ')
        shown.push(`${name} pid ${n} hwnd ${hwnd} class ${cls} visible=${visible} iconic=${iconic} ${titled(n, name) ? `title "${title}"` : `title not recorded (${title.length} chars)`}`)
      }
      this.note(`stall capture, ${kind} ${basename(exe)}: ${shown.length} top-level windows (visible, or of the start or a security program)`)
      for (const s of shown) this.note(`  window: ${s}`)
      if (tree.length === 0) this.note(`  the start ${stubPid} has no process left`)
      const temp = this.walk.appTemp
      const dirs = fs.existsSync(temp) ? fs.readdirSync(temp, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []
      if (dirs.length === 0) this.note(`  the walk's TEMP holds no folder`)
      const listing = (d: string, pre: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listing(join(d, e.name), `${pre}${e.name}\\`) : [`${pre}${e.name}`]))
      for (const name of dirs) {
        const dir = join(temp, name)
        if (!NS_TEMP.test(name)) {
          // Not a per-start folder: an old build's per-build folder, or something an app made in its TEMP.
          this.note(`  walk TEMP folder ${name} (not a per-start folder): ${filesIn(dir).files} files, HilbertRaum.exe ${fs.existsSync(join(dir, 'HilbertRaum.exe'))}`)
          continue
        }
        const app = filesIn(join(dir, 'app'))
        const z = filesIn(join(dir, '7z-out'))
        const all7 = filesIn(dir)
        this.note(`  walk TEMP folder ${name}: ${all7.files} files (${all7.bytes} bytes); app\\ ${fs.existsSync(join(dir, 'app')) ? `${app.files} files` : 'absent'}, HilbertRaum.exe ${fs.existsSync(join(dir, 'app', 'HilbertRaum.exe'))}, app.asar ${fs.existsSync(join(dir, 'app', 'resources', 'app.asar'))}; 7z-out\\ ${fs.existsSync(join(dir, '7z-out')) ? `${z.files} files` : 'absent'}`)
        // S-14: an app folder with few files left is named file by file (what something left of it).
        if (fs.existsSync(join(dir, 'app')) && app.files < 60) this.note(`  walk TEMP folder ${name}\\app holds: ${listing(join(dir, 'app'), '').join(', ') || 'nothing'}`)
      }
      this.escapedTemp()
      for (const p of tree) {
        const threads = await this.ps.json<string[]>(
          `ConvertTo-Json -Compress -InputObject @(Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue | ForEach-Object { $_.Threads | ForEach-Object { if ($_.ThreadState -eq 'Wait') { '' + $_.Id + ' Wait ' + $_.WaitReason } else { '' + $_.Id + ' ' + $_.ThreadState } } })`
        )
        const cpu = (await this.ps.run(`$q = Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue; if ($q) { '{0:N2}' -f $q.CPU }`)).trim()
        this.note(`  process ${p.name} ${p.pid} parent ${p.parent} cpu ${cpu || '?'} s ${redact(p.path)}: threads ${(threads ?? []).join('; ') || 'none read'}`)
      }
    } catch (err) {
      this.note(`stall capture failed: ${String(err)}`)
    }
  }

  /** S-14's part of a stall capture (read only, before CLEAN). Times are ms from the start (`+N`). */
  private async stallDetails(stubPid: number, root: Root, since: number, watched: Map<number, Watched>): Promise<void> {
    const rel = (ms: number): string => (ms > 0 ? `${ms - since >= 0 ? '+' : ''}${ms - since}` : '?')
    try {
      const procs = await processes(this.ps)
      noteWalkProcesses(watched, procs, [root.path, root.dir, this.walk.appTemp])
      const tree = treeOf(stubPid, procs)
      this.note(`stall details: the start at ${new Date(since).toISOString()}; times below are ms from it`)
      for (const p of tree) {
        const type = p.pid === stubPid ? 'stub' : childType(p.command) === 'none' ? 'main' : childType(p.command)
        this.note(`  tree: ${p.name} ${p.pid} parent ${p.parent} type=${type} created ${rel(p.created)}: ${redact(p.command).slice(0, 700)}`)
      }
      const types = tree.filter((p) => p.pid !== stubPid).map((p) => childType(p.command))
      this.note(`  tree's children by --type: ${types.join(', ') || 'none'}; a renderer ${types.includes('renderer') ? 'runs' : 'is missing'}; the walk profile's lockfile ${fs.existsSync(join(walkProfile(), 'lockfile')) ? 'exists' : 'is missing'}`)
      if (tree.length > 0) {
        for (const w of await windowsOf(this.ps, tree.map((p) => p.pid))) {
          const shape = (await this.ps.run(`[HrWalkWin]::Shape(${w.hwnd})`)).trim()
          this.note(`  tree window: pid ${w.pid} hwnd ${w.hwnd} class ${w.cls} title "${w.title}" ${shape}`)
        }
      }
      const now = Date.now()
      for (const w of [...watched.values()].sort((a, b) => a.p.created - b.p.created || a.p.pid - b.p.pid)) {
        const live = procs.some((x) => x.pid === w.p.pid && x.created === w.p.created)
        const type = childType(w.p.command) === 'none' ? (/-portable\.exe$/i.test(w.p.path) ? 'stub' : 'main') : childType(w.p.command)
        this.note(`  walk process: ${w.p.name} ${w.p.pid} parent ${w.p.parent} type=${type} created ${rel(w.p.created)}, seen ${rel(w.first)} to ${rel(w.last)}, ${live ? 'alive' : `gone (by ${rel(now)})`}${tree.some((t) => t.pid === w.p.pid) ? ', in the tree' : ''}: ${redact(w.p.path)}`)
      }
      this.appLogs(root, since)
    } catch (err) {
      this.note(`stall details failed: ${String(err)}`)
    }
  }

  /** The newest lines of the app's own logs (read only): text logs under the walk profile (never the owner's profile),
   *  the root's `logs\` (app.log.enc is encrypted: listed, not read) and the root's `updates\update.log`. */
  private appLogs(root: Root, since: number): void {
    const profile = walkProfile()
    const tail = (file: string, n: number): string[] => {
      const data = fs.readFileSync(file)
      const end = data.subarray(Math.max(0, data.length - 16_384))
      if (end.includes(0)) return ['(binary)']
      return end.toString('utf8').split(/\r?\n/).filter((l) => l.trim() !== '').slice(-n)
    }
    const files = (dir: string, depth: number): string[] => {
      if (!fs.existsSync(dir)) return []
      const out: string[] = []
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory() && depth > 0) out.push(...files(p, depth - 1))
        else if (e.isFile()) out.push(p)
      }
      return out
    }
    const listed = (file: string): string => {
      const s = fs.statSync(file)
      return `${redact(file)} ${s.size} bytes, written ${s.mtimeMs >= since ? '+' : ''}${Math.round(s.mtimeMs - since)}`
    }
    // Only the walk profile, by its constant name: never the owner's `%APPDATA%\@hilbertraum\desktop`.
    if (basename(profile) !== 'desktop-walk') return
    const profileLogs = files(profile, 2).filter((f) => /\.(log|txt)$/i.test(f) && inside(profile, f) && fs.statSync(f).size < 4_000_000)
    this.note(`  the walk profile's text logs: ${profileLogs.length === 0 ? 'none' : profileLogs.length}`)
    for (const f of profileLogs) {
      this.note(`  log ${listed(f)}`)
      for (const l of tail(f, 12)) this.note(`    ${redact(l).slice(0, 400)}`)
    }
    const rootLogs = files(join(root.dir, 'logs'), 1)
    this.note(`  the root's logs\\: ${rootLogs.length === 0 ? 'none' : rootLogs.length}`)
    for (const f of rootLogs) {
      this.note(`  log ${listed(f)}`)
      if (!/\.enc$/i.test(f) && fs.statSync(f).size < 4_000_000) for (const l of tail(f, 20)) this.note(`    ${redact(l).slice(0, 400)}`)
    }
    const update = join(root.dir, 'updates', 'update.log')
    if (fs.existsSync(update)) {
      this.note(`  update.log, its last lines:`)
      for (const l of tail(update, 25)) this.note(`    ${l.slice(0, 400)}`)
    }
  }

  /** After a stall's bound (S-14): the start watched on for up to 180 s from its start (times 4 on CI); the moments its renderer, the
   *  walk profile's lockfile and a visible titled window appear are logged, and the walk processes that came meanwhile.
   *  Read only; the row still fails at its bound. */
  private async watchPast(kind: string, stubPid: number, since: number, watched: Map<number, Watched>, sample: () => Promise<WinProc[]>): Promise<void> {
    // As far as a leg's first start's bound (follow's budget), on CI too.
    const end = since + testBudgetMs(180_000)
    const known = new Set(watched.keys())
    let renderer = false
    let lockfile = false
    let shown = false
    try {
      while (Date.now() < end) {
        const tree = treeOf(stubPid, await sample())
        if (tree.length === 0) {
          this.note(`watch past the bound: the ${kind} start's tree ended at +${Date.now() - since}`)
          break
        }
        if (!renderer && tree.some((p) => /\s--type=renderer/.test(p.command))) {
          renderer = true
          this.note(`watch past the bound: a renderer at +${Date.now() - since}`)
        }
        if (!lockfile && fs.existsSync(join(walkProfile(), 'lockfile'))) {
          lockfile = true
          this.note(`watch past the bound: the walk profile's lockfile at +${Date.now() - since}`)
        }
        const w = (await windowsOf(this.ps, tree.map((p) => p.pid))).find((x) => x.visible && x.title !== '')
        if (w) {
          shown = true
          this.note(`watch past the bound: the window "${w.title}" visible at +${Date.now() - since} (${(await this.ps.run(`[HrWalkWin]::Shape(${w.hwnd})`)).trim()})`)
          break
        }
        await nap(500)
      }
      if (!shown) this.note(`watch past the bound: no visible window by +${Date.now() - since}`)
      for (const [pid, w] of watched) if (!known.has(pid)) this.note(`watch past the bound: a new walk process ${w.p.name} ${pid} parent ${w.p.parent} type=${childType(w.p.command)} created +${w.p.created - since}`)
    } catch (err) {
      this.note(`watch past the bound failed: ${String(err)}`)
    }
  }

  /** Ends an app gracefully (`close`: window.close() over DevTools; `taskkill`: taskkill /PID main, no /F), waits for its
   *  tree and the lockfile to go; forces the tree when it does not within `ms` (60 s; part 5's large workspace locks for
   *  longer) (noted, `forceTree`). The tree is the one read at the quit's start, each process with its creation time
   *  (T11.6 fix 6): one counts as running only while `processes` lists it under its id with that time (`stillRunning`);
   *  `alive` (the id alone) is read only for "gone", and a listing every 2 s tells a reused id. A process of the tree that
   *  outlives the forced kills outside the kill rules fails the row naming it (a plain error: a possible app finding). */
  async quit(app: AppRun, how: 'close' | 'taskkill' = 'taskkill', ms = 60_000): Promise<void> {
    const t0 = Date.now()
    const tree = treeOf(app.stubPid, await processes(this.ps))
    if (tree.length === 0) return
    const pids = tree.map((p) => p.pid)
    if (how === 'close' && app.page) {
      app.page.eval('window.close()', 5000).catch(() => undefined)
    } else {
      await this.kill(app.mainPid, 'graceful quit', true)
    }
    const until = Date.now() + ms
    let running = tree.length
    let read = 0
    while (Date.now() < until) {
      if (!pids.some(alive)) {
        running = 0
        break
      }
      if (Date.now() - read >= 2000) {
        read = Date.now()
        const seen = stillRunning(tree, await processes(this.ps))
        running = seen.running.length
        if (running === 0) {
          this.noteReused(seen.reused)
          break
        }
      }
      await nap(250)
    }
    const outlived = running === 0 ? [] : await this.forceTree(app, tree, ms)
    const lock = join(walkProfile(), 'lockfile')
    const lockUntil = Date.now() + 30_000
    while (fs.existsSync(lock) && Date.now() < lockUntil) await nap(200)
    app.page?.close()
    app.page = null
    this.run.time(`${app.kind} ${basename(app.exe)} quit`, Date.now() - t0)
    if (outlived.length > 0) {
      throw new Error(`${app.kind} ${basename(app.exe)}: ${outlived.length} process(es) of its tree outlived its quit and the forced kills, outside the kill rules (B6, never widened; a possible app finding): ${outlived.map(procText).join('; ')}`)
    }
  }
  /** Notes each id of a quit-start tree that another process holds now (`stillRunning`'s `reused`): left alone. */
  private noteReused(reused: readonly WinProc[]): void {
    for (const q of reused) this.note(`pid ${q.pid} reused by ${q.name}: not the app\u{2019}s (${procText(q)})`)
  }
  /** `quit` past its bound (T11.6 fix 6): the quit-start tree read again; a reused id noted and left alone; every process
   *  still running (same id and creation time) noted, then killed by the kill rules with its creation time (`kill`). One
   *  the rules refuse (B6, C4's `engineTar`; never widened, owner rule) is noted and waited for hangBudgetMs(10 s);
   *  answers those still running then. */
  private async forceTree(app: AppRun, tree: readonly WinProc[], ms: number): Promise<WinProc[]> {
    const { running, reused } = stillRunning(tree, await processes(this.ps))
    this.noteReused(reused)
    if (running.length === 0) return []
    this.note(`${app.kind} ${basename(app.exe)} did not end within ${Math.round(ms / 1000)} s of its quit: forced; still running: ${running.map(procText).join('; ')}`)
    const refused: WinProc[] = []
    for (const q of running) {
      try {
        await this.kill(q.pid, 'quit did not end the app', false, false, q.created)
      } catch (err) {
        // kill() refuses before any taskkill: here the refusal is the row's finding, not a stop of the part.
        if (!(err instanceof GuardRefusal)) throw err
        this.note(`${procText(q)}: ${err.message}; waiting for it to end (hang budget)`)
        refused.push(q)
      }
    }
    const until = Date.now() + hangBudgetMs(10_000)
    let still = refused
    while (still.length > 0 && Date.now() < until) {
      await nap(500)
      still = stillRunning(still, await processes(this.ps)).running
    }
    return still
  }

  /** The Q2 rule: the apply's cmd.exe by its command line, its parent and its creation time. */
  isApplyCmd(p: WinProc): boolean {
    if (p.name.toLowerCase() !== 'cmd.exe' || comparable(p.path) !== comparable(join(SYSTEM32(), 'cmd.exe'))) return false
    const m = /^"?(?:[^"]*\\)?cmd(?:\.exe)?"?\s+\/d\s+\/c\s+\.\\apply\.cmd\s+(\S+)\s*$/i.exec(p.command.trim())
    if (!m || this.pressedAt === null || p.created < this.pressedAt - 1000) return false
    if (m[1] === 'resume') return this.sfCmds.includes(p.parent)
    return this.mainPids.includes(Number(m[1])) && this.mainPids.includes(p.parent)
  }
  async applyCmds(): Promise<WinProc[]> {
    return (await processes(this.ps)).filter((p) => this.isApplyCmd(p))
  }

  /** A kill by process id (B6), refused unless the walk started the process and Node still holds it, or it runs from the
   *  row's root or a recorded per-start folder and began after the row did, or it is the apply's cmd.exe (Q2). Logged.
   *  F-1 (P11a run 1, windows-2025, M2's CLEAN): a process still listed with no readable path is one that is ending (there,
   *  the main of a stub a tree kill had just ended). It is listed again until it leaves the list (`gone`, logged) or its
   *  path reads (then judged by the rules), for hangBudgetMs(5 s); listed with no path after that, it is refused as
   *  before. A process listed again under its id with another creation time is another process: the one asked for is
   *  gone. The taskkill is bounded (`taskkill`, T11.8's H1): one that did not return is noted by the pid, and CLEAN then
   *  names the processes left. `alone` (C4, R4): `/F` without `/T`, so the process's children stay (a killed app's
   *  engine server left running). `created` (T11.6 fix 6, `quit`): the creation time of the process meant; one listed
   *  under the id with another is another process (the id reused): no kill, `gone` (logged). */
  async kill(pid: number, reason: string, graceful = false, alone = false, created = 0): Promise<'killed' | 'gone'> {
    let p = (await processes(this.ps)).find((x) => x.pid === pid)
    if (!p) return 'gone'
    if (created !== 0 && p.created !== 0 && p.created !== created) {
      this.run.log(`kill ${pid}: the id is ${p.name}\u{2019}s now (created ${new Date(p.created).toISOString()}, not ${new Date(created).toISOString()}): no kill (${reason})`)
      return 'gone'
    }
    const child = this.walk.spawned.get(pid)
    const ours = child !== undefined && child.exitCode === null && pid !== this.walk.decoyPid && pid !== this.walk.decoyCmdPid
    if (!ours && p.path === '') {
      const first = p
      const t0 = Date.now()
      const until = t0 + hangBudgetMs(5_000)
      while (p.path === '' && Date.now() < until) {
        await nap(100)
        const again: WinProc | undefined = (await processes(this.ps)).find((x) => x.pid === pid)
        if (again === undefined || (first.created !== 0 && again.created !== 0 && again.created !== first.created)) {
          this.run.log(`kill ${pid}: listed with no path (ending), gone ${Date.now() - t0} ms later: no kill (${reason})`)
          return 'gone'
        }
        p = again
      }
      if (p.path !== '') this.run.log(`kill ${pid}: listed with no path, its path read ${Date.now() - t0} ms later: ${redact(p.path)}`)
    }
    if (!this.killable(p)) refuse(`a kill of ${pid} (${redact(p.path)}) is outside the kill rules`)
    const args = graceful ? ['/PID', String(pid)] : alone ? ['/PID', String(pid), '/F'] : ['/PID', String(pid), '/T', '/F']
    const left = await taskkill(pid, args)
    this.run.log(`${graceful ? 'close' : alone ? 'kill (alone)' : 'kill'} ${pid} parent ${p.parent} ${redact(p.path)} "${redact(p.command)}": ${reason}`)
    if (left !== null) this.note(`${reason}: ${left}`)
    return 'killed'
  }

  /** The kill rules (B6): the walk started the process and Node still holds it, or it runs from the row's root or a
   *  recorded per-start folder and began after the row did, or it is the apply's cmd.exe (Q2), or (C4) it is the
   *  engine install's tar (`engineTar`). */
  private killable(p: WinProc): boolean {
    const child = this.walk.spawned.get(p.pid)
    const ours = child !== undefined && child.exitCode === null && p.pid !== this.walk.decoyPid && p.pid !== this.walk.decoyCmdPid
    const inRoot = p.path !== '' && p.created >= this.started - 1000 && (this.roots.some((r) => inside(r.dir, p.path) || inside(r.path, p.path)) || [...this.walk.unpack].some((u) => inside(u, p.path)))
    return ours || inRoot || this.isApplyCmd(p) || this.engineTar(p)
  }
  /** C4 (the engine rows): Windows' tar.exe started by a main process the row recorded, after the row began: the engine
   *  install's unpack (`extractWithTar`), which a race kill of its main by TerminateProcess leaves running. */
  private engineTar(p: WinProc): boolean {
    return p.name.toLowerCase() === 'tar.exe' && comparable(p.path) === comparable(join(SYSTEM32(), 'tar.exe')) && this.mainPids.includes(p.parent) && p.created >= this.started - 1000
  }

  // ---- the race rows (P11a T11.8 part 4: KA, KD, KJ5, KJ6, KFL, KF)

  /** A PowerShell server of the row's own for one race (its spin keeps one core busy), the Win32 helper compiled in it
   *  (a second or two: made before the moment it waits for); CLEAN ends it. */
  async raceServer(): Promise<PsServer> {
    const server = new PsServer(this.run.dir)
    this.races.push(server)
    await server.win()
    return server
  }
  private raceRun(server: PsServer, script: string, ms: number, what: string): Promise<RaceEnd> {
    return server.run(script, ms + 60_000).then(raceEnd, (err: unknown) => ({ kind: 'failed' as const, target: -1, at: Date.now(), spins: 0, detail: `${what}: ${String(err).slice(0, 300)}` }))
  }

  /** A race kill (B6 by the moment): `of` (a pid, or a process just read, which spares a listing), judged by the kill
   *  rules now (refused outside them), is ended by TerminateProcess the moment one of `targets` holds, within `ms`,
   *  through a handle opened at arming and only while it is the process created then; `server` from `raceServer`, made
   *  beforehand. Logged when armed and when it ends. */
  async raceKill(server: PsServer, of: number | WinProc, targets: readonly RaceTarget[], ms: number, reason: string): Promise<Race> {
    const pid = typeof of === 'number' ? of : of.pid
    const p = typeof of === 'number' ? (await processes(this.ps)).find((x) => x.pid === pid) : of
    if (!p) throw new Error(`${this.name}: no process ${pid} to arm a race kill on (${reason})`)
    if (!this.killable(p)) refuse(`a race kill of ${pid} (${redact(p.path)}) is outside the kill rules`)
    this.run.log(`race kill armed on ${pid} parent ${p.parent} ${redact(p.path)} "${redact(p.command)}" at ${raceNames(targets)}: ${reason}`)
    const end = this.raceRun(server, `[HrWalkRace]::Kill(${pid}, ${p.created}, ${raceTargets(targets)}, ${ms})`, ms, 'the race kill').then((e) => {
      this.run.log(`race kill ${pid}: ${e.kind}${e.target >= 0 ? ` at ${raceNames([targets[e.target]!])}` : ''} (${e.spins} spins)${e.detail === '' ? '' : `; ${e.detail}`}: ${reason}`)
      return e
    })
    return { end, stop: () => server.stop((line) => this.note(line)) }
  }
  /** A race wait: answers (`seen`) the moment one of `targets` holds, within `ms`. */
  raceWait(server: PsServer, targets: readonly RaceTarget[], ms: number): Race {
    const end = this.raceRun(server, `[HrWalkRace]::Wait(${raceTargets(targets)}, ${ms})`, ms, 'the race wait')
    return { end, stop: () => server.stop((line) => this.note(line)) }
  }
  /** Each of `paths`' first moment of existence within `ms` (epoch ms; 0: there at arming; null: never seen), and the
   *  spin's pass that first saw it (0: at arming; null: never): two paths of one pass have no known order. */
  firstSeen(server: PsServer, paths: readonly string[], ms: number): { end: Promise<{ times: Array<number | null>; passes: Array<number | null> }>; stop(): void } {
    const end = this.raceRun(server, `[HrWalkRace]::FirstSeen([string[]]@(${paths.map((x) => psText(x)).join(', ')}), ${ms})`, ms, 'first seen').then((e) => {
      const [t = '', s = ''] = e.kind === 'seen' ? e.detail.split(' ') : []
      const read = (list: string): Array<number | null> => {
        const values = list === '' ? [] : list.split(',').map(Number)
        return paths.map((_x, i) => (values[i] === undefined || values[i] === -1 || !Number.isFinite(values[i]) ? null : values[i]!))
      }
      if (t.split(',').length !== paths.length || s.split(',').length !== paths.length) this.note(`first seen: ${e.kind} ${e.detail}`)
      return { times: read(t), passes: read(s) }
    })
    return { end, stop: () => server.stop((line) => this.note(line)) }
  }
  /** The exit code of process `p` (one the walk did not spawn) once it ends, within `ms`: `exit` and its code in the
   *  detail, `running`, or `failed` (ended before its handle was opened, or the id is another process's). */
  exitOf(server: PsServer, p: WinProc, ms: number): Promise<RaceEnd> {
    return this.raceRun(server, `[HrWalkRace]::ExitOf(${p.pid}, ${p.created}, ${ms})`, ms, 'the exit wait')
  }

  /** The main process of a start (in `stub`'s tree, a HilbertRaum.exe that is no Chromium child), within `ms`, before
   *  its window: its per-start folder recorded as a walk build's (the kill rules', CLEAN's; refused when its app.asar is
   *  not the walk's) and its id added to the row's mains. */
  async mainOf(stub: WinProc, ms = 120_000): Promise<WinProc> {
    const until = Date.now() + ms
    for (;;) {
      const main = treeOf(stub.pid, await processes(this.ps)).find((p) => p.pid !== stub.pid && p.name.toLowerCase() === 'hilbertraum.exe' && !/\s--type=/.test(p.command) && p.path !== '')
      if (main !== undefined) {
        const ns = nsOf(this.walk.appTemp, main.path)
        if (ns === null) throw new Error(`${this.name}: the main ${main.pid} of stub ${stub.pid} runs from ${redact(main.path)}, not a per-start folder of the walk\u{2019}s TEMP`)
        if (asarPackageName(join(dirname(main.path), 'resources', 'app.asar')) !== WALK_PACKAGE) refuse(`the main ${main.pid} runs an app.asar that is not the walk\u{2019}s`)
        this.walk.record(ns)
        this.mainPids.push(main.pid)
        this.note(`stub ${stub.pid}: main ${main.pid} ${Date.now() - stub.created} ms after the stub, in ${redact(ns)}`)
        return main
      }
      if (Date.now() > until) throw new Error(`${this.name}: no main process under stub ${stub.pid} within ${ms} ms`)
      await nap(50)
    }
  }

  async hold(path: string, share: 'Read' | 'ReadWrite' | 'None'): Promise<Hold> {
    const h = await holdFile(path, 'Read', share, (child) => {
      if (child.pid) this.walk.spawned.set(child.pid, child)
    })
    this.walk.holds.push(h)
    this.note(`holding ${redact(path.replace(this.roots[0]?.path ?? '\0', '<root>\\'))} with FileShare.${share}`)
    return h
  }

  /** C4 (the engine rows): a hold armed now on a file under one of the row's roots and taken later (`holdWhen`): once
   *  one of `when` holds (none: at once), within `ms`. Answers once armed; `held` tells when it held, or null. */
  async holdWhen(path: string, share: 'Read' | 'ReadWrite' | 'None', when: readonly RaceTarget[], ms: number): Promise<Hold & { held: Promise<number | null> }> {
    if (!this.roots.some((root) => inside(root.dir, path) || inside(root.path, path))) refuse(`a hold only on a file under the row\u{2019}s roots: ${redact(path)}`)
    const h = await holdWhen(path, 'Read', share, when, ms, (child) => {
      if (child.pid) this.walk.spawned.set(child.pid, child)
    })
    this.walk.holds.push(h)
    this.note(`a hold armed on ${redact(path)} with FileShare.${share}${when.length === 0 ? '' : ` once ${raceNames(when)}`}`)
    void h.held.then((at) => this.note(at === null ? `the hold on ${redact(path)} was not taken within ${ms} ms` : `the hold on ${redact(path)} taken at ${new Date(at).toISOString()}`))
    return h
  }

  // ---- the owner's steps (C4, part 7: the pulls and re-plugs, the network, the admin prompts, PC D's stick)

  /** A console window of its own (the walk's child, ended by its pid) that shows `text` to the owner and beeps; with
   *  `goText`, it then waits for the walk's `go()` (a file in the run's log folder) and from that moment shows `goText`
   *  and beeps every second until closed. `quiet` (T11.R S2-2): no beep at all, the text in green (a window that only
   *  tells, such as "Pulled"). The walk clicks nothing while a window waits (C7, S-13). `close` may be called again. */
  async ownerWindow(text: string, goText?: string, opts: { quiet?: boolean } = {}): Promise<{ go(): void; close(): Promise<void> }> {
    const trigger = join(this.run.logDir, `owner-go-${this.name}-${Date.now()}.txt`)
    const quiet = opts.quiet === true
    // H4 (2026-12-16): the box has no sound, and a console window sits under the app's window. So the window is a
    // form of its own that stays on top without taking the focus: yellow across the top third for a step, green for a
    // quiet one, the whole screen flashing red at `go()`. The beeps stay for a box with sound.
    // Named by its content: a changed script never meets an older copy in a kept run's log folder.
    const script = join(this.run.logDir, `owner-window-${sha256(Buffer.from(OWNER_WINDOW_PS)).slice(0, 8)}.ps1`)
    if (!fs.existsSync(script)) fs.writeFileSync(script, OWNER_WINDOW_PS)
    // T11.R blast-radius Q7: the file is the walk's own text right before each start (it runs with -ExecutionPolicy
    // Bypass), else a guard's refusal and no start.
    scriptChecked(script, OWNER_WINDOW_PS)
    const child = spawn(join(SYSTEM32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script], {
      env: { ...process.env, HRW_TEXT: text, HRW_GO: goText === undefined ? '' : trigger, HRW_GOTEXT: goText ?? '', HRW_QUIET: quiet ? '1' : '' },
      // Not detached: on Windows that is DETACHED_PROCESS, a powershell.exe with no console, which ends at once and shows
      // nothing (H4 step 3, 2026-12-16: two rows stopped on a window the owner never saw).
      detached: false,
      stdio: 'ignore',
      windowsHide: true
    })
    if (child.pid === undefined) throw new Error('the owner\u{2019}s window did not start')
    this.walk.spawned.set(child.pid, child)
    const pid = child.pid
    // The window must still be there after its form had time to show: one that ended is a walk fault, never a wait.
    await nap(5_000)
    if (child.exitCode !== null) throw new Error(`the owner\u{2019}s window (${pid}) ended at once (exit ${String(child.exitCode)}): the owner sees nothing`)
    this.note(`the owner\u{2019}s window (${pid}${quiet ? ', quiet' : ''}): ${text.replace(/\s+/g, ' ')}${goText === undefined ? '' : ` | at the beep: ${goText}`}`)
    let closed = false
    return {
      go: () => {
        if (goText !== undefined && !fs.existsSync(trigger)) fs.writeFileSync(trigger, `${Date.now()}\n`)
      },
      close: async () => {
        if (closed) return
        closed = true
        if (child.exitCode === null) await taskkill(pid, ['/PID', String(pid), '/T', '/F'])
        fs.rmSync(trigger, { force: true })
      }
    }
  }
  /** Waits for the owner (`done`, read every 250 ms) within `boundMs`: answers the milliseconds it took; at the bound
   *  the row stops (StopAfter: never a pass), the step named. */
  async ownerWait(what: string, done: () => boolean | Promise<boolean>, boundMs: number): Promise<number> {
    const t0 = Date.now()
    for (;;) {
      if (await done()) {
        this.note(`the owner: ${what}, after ${Math.round((Date.now() - t0) / 100) / 10} s`)
        return Date.now() - t0
      }
      if (Date.now() - t0 > boundMs) throw new StopAfter(`${this.name}: the owner did not ${what} within ${Math.round(boundMs / 1000)} s; the row is stopped, not passed`)
      await nap(250)
    }
  }
  /** One owner step: the window with `text`, the wait for `done`, the window closed whatever happened. */
  async ownerStep(text: string, what: string, done: () => boolean | Promise<boolean>, boundMs: number): Promise<number> {
    const w = await this.ownerWindow(text)
    try {
      return await this.ownerWait(what, done, boundMs)
    } finally {
      await w.close()
    }
  }

  /** The #888 fault (Q4): lock bytes of the row's scratch DB, held by a walk process until the row releases them. */
  async lockBytes(path: string, offset: number, length: number, tryMs = 10_000): Promise<Hold & { tries: number }> {
    if (!this.roots.some((root) => comparable(path).startsWith(comparable(root.path)) || comparable(path).startsWith(comparable(`${root.dir}\\`)))) refuse(`the #888 fault holds lock bytes only on a scratch root's DB: ${redact(path)}`)
    const h = await holdLock(path, offset, length, tryMs, (child) => {
      if (child.pid) this.walk.spawned.set(child.pid, child)
    })
    this.walk.holds.push(h)
    this.note(`locked ${length} byte(s) at 0x${offset.toString(16)} of ${redact(path.replace(this.roots[0]?.path ?? '\0', '<root>\\'))} after ${h.tries} tries`)
    return h
  }

  // ---- what a row reads

  logCount(root: Root): number {
    return logLines(root).length
  }
  since(root: Root, offset: number): string[] {
    return logLines(root).slice(offset)
  }
  /** Waits until a line since `offset` matches; answers it, or null after `ms`. */
  async waitLine(root: Root, offset: number, match: (line: string) => boolean, ms: number): Promise<string | null> {
    const until = Date.now() + ms
    for (;;) {
      const found = this.since(root, offset).find(match)
      if (found) return found
      if (Date.now() > until) return null
      await nap(50)
    }
  }
  /** The root's start files' file ids (T's "the start files were replaced", J4s's "not yet"). */
  startFileIds(root: Root): Map<string, bigint | null> {
    return new Map(START_FILES.map((n) => [n, fileIdOrNull(at(root, n))]))
  }
  rootApps(root: Root): string[] {
    return fs.readdirSync(root.path).filter((n) => /^HilbertRaum-.*-portable\.exe$/i.test(n))
  }

  /** "Copy update details for support" pressed in a bare start's window, the clipboard read; the clipboard's text is saved
   *  before and put back after (rulings Q10). */
  async supportRead(app: AppRun, index = 0): Promise<string> {
    if (!app.page) throw new Error('a support read needs a bare start')
    const saved = await clipboardText(this.ps)
    try {
      const said = await app.page.run<{ said: string }>(`return await w.copySupport(${index})`)
      if (!said.said.includes(L.copied)) throw new Error(`the support copy said: ${said.said}`)
      return (await clipboardText(this.ps)) ?? ''
    } finally {
      await setClipboardText(this.ps, saved)
    }
  }

  // ---- CLEAN

  /** The row's end (rows.md "CLEAN"): holders released, the row's processes ended (gracefully first), the roots and
   *  their letters removed, the per-start folders swept; the decoys must still run. Answers what failed. */
  async clean(): Promise<string[]> {
    const problems: string[] = []
    // A race still spinning ends first (its server starts no process; its stop is the bounded taskkill of its own tree).
    for (const server of this.races.splice(0)) server.stop((line) => this.note(line))
    for (const app of this.apps) app.page?.close()
    // T11.R S2-4: a leg P root whose stick is out (the row ended between a pull and its re-plug) is asked back first, the
    // same way as a re-plug (REPLUG_MS, the window's beep every 60 s): before the kills (a process whose image vanished
    // with the stick did not end until a re-plug, H1) and before the delete is judged (its marker is on the stick), so one
    // missed re-plug neither strands the row's folder on the stick nor stops the part.
    for (const root of this.roots) {
      const letter = root.dir[0]!.toUpperCase()
      if (root.leg !== 'P' || fs.existsSync(`${letter}:\\`)) continue
      try {
        await this.ownerStep(replugText(letter, `${this.name}, the row's clean-up`), `plug the stick ${letter}: back in (CLEAN)`, () => fs.existsSync(root.dir), REPLUG_MS)
        await nap(3000)
      } catch (err) {
        problems.push(`the pull stick ${letter}: was not plugged back in for CLEAN: ${String(err)}`)
      }
    }
    try {
      await this.noteUnpack()
      // Gracefully first: every app main process of the row still running.
      const procs = await processes(this.ps)
      for (const app of this.apps) if (procs.some((p) => p.pid === app.mainPid)) await this.kill(app.mainPid, 'CLEAN (graceful)', true).catch(() => undefined)
      // A parked apply ends before its holders go (Q2): released first, it resumes and starts an app no row followed (K1).
      for (const p of await this.applyCmds()) await this.kill(p.pid, 'CLEAN: the apply, before the holders').catch((err: unknown) => problems.push(String(err)))
      const applyUntil = Date.now() + 10_000
      while (Date.now() < applyUntil && (await this.applyCmds()).length > 0) await nap(200)
    } catch (err) {
      problems.push(String(err))
    }
    for (const h of this.walk.holds.splice(0)) {
      const left = await h.release()
      if (left !== null) problems.push(left)
    }
    try {
      const until = Date.now() + 20_000
      while (Date.now() < until && (await this.rowProcesses()).length > 0) await nap(500)
      await this.noteUnpack()
      for (const p of await this.rowProcesses()) await this.kill(p.pid, 'CLEAN').catch((err: unknown) => problems.push(String(err)))
      const end = Date.now() + 30_000
      while (Date.now() < end && (await this.rowProcesses()).length > 0) await nap(500)
      const left = await this.rowProcesses()
      if (left.length > 0) problems.push(`processes left: ${left.map((p) => `${p.pid} ${redact(p.path)}`).join('; ')}`)
    } catch (err) {
      problems.push(String(err))
    }
    // W3 (T11.6 fix 6b): no Linux process of the run may outlive a row that started Linux (round 5's MS-K left vB
    // running in WSL, and the next part's slot check found WSL busy).
    if (this.wslStarted) {
      this.wslStarted = false
      const left = this.wslSweep('CLEAN')
      if (left !== null) problems.push(left)
    }
    const lockUntil = Date.now() + 30_000
    while (fs.existsSync(join(walkProfile(), 'lockfile')) && Date.now() < lockUntil) await nap(200)
    for (const root of this.roots) this.handoffFacts(root)
    for (const root of this.roots.splice(0)) {
      try {
        if (root.letter !== null) {
          checkSubst(root.letter, root.dir)
          if (!substRemove(root.letter)) problems.push(`the letter ${root.letter}: could not be removed`)
        }
        if (root.kept === true) {
          // P11b T11.0b (A2): a kit root is recorded here, once no process of the row is left, and never deleted.
          if (root.kit !== undefined) {
            this.run.fact(kitFact(this.walk.part, root.kit, root.dir, kitKeep(root.kit, root.dir, this.run.id)))
            this.run.log(`row ${this.name} CLEAN: the root ${redact(root.dir)} is kept for the travel stick (${KIT_VARIABLE}); the walk never deletes it`)
            continue
          }
          this.run.log(`row ${this.name} CLEAN: the root ${redact(root.dir)} is kept for a later part (${LAST_VARIABLE}=${lastPart()})`)
          continue
        }
        checkPlace(root.dir, 'delete')
        fs.rmSync(root.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
      } catch (err) {
        problems.push(`the root ${redact(root.dir)}: ${String(err)}`)
      }
    }
    this.escapedTemp()
    await this.walk.sweepUnpack(problems)
    // A killed stub's folder the row left on purpose (K5, #1043's cost): CLEAN's sweep must have removed it.
    for (const dir of this.mustGo.splice(0)) {
      if (fs.existsSync(dir)) problems.push(`CLEAN left the killed stub\u{2019}s folder ${redact(dir)}`)
      else this.run.log(`CLEAN: the killed stub\u{2019}s folder ${redact(dir)} is gone`)
    }
    if (this.walk.part !== '0' && !this.walk.decoysAlive()) problems.push('a decoy did not survive the row')
    this.run.log(`row ${this.name} CLEAN: ${problems.length === 0 ? 'clean' : problems.join(' | ')}`)
    return problems
  }

  /** HF at the row's end (P11a T11.8 design §1.1; read only, never failed): each `handoff-no-ack` line of the root's
   *  update.log, and its hand-offs whose `started` never came (`handoff-spawned` lines against `handoff-started` ones). */
  handoffFacts(root: Root): void {
    try {
      const lines = logLines(root)
      if (lines.length === 0) return
      const count = (event: string): number => lines.filter((l) => isLine(l, appWriter, event)).length
      const noAck = lines.filter((l) => isLine(l, appWriter, 'handoff-no-ack'))
      this.run.fact(
        `part ${this.walk.part} row ${this.name} root ${root.leg}: ${count('handoff-spawned')} handoff-spawned, ${count('handoff-started')} handoff-started; handoff-no-ack: ${noAck.length === 0 ? 'none' : noAck.join(' / ')}`
      )
    } catch (err) {
      this.run.log(`HF: the update.log of root ${root.leg} not read: ${String(err)}`)
    }
  }

  /** The row's processes: from its roots or a recorded per-start folder (created after the row began), the apply's cmd,
   *  and (C4) an engine install's tar. */
  async rowProcesses(): Promise<WinProc[]> {
    return (await processes(this.ps)).filter(
      (p) =>
        p.pid !== this.walk.decoyPid &&
        (this.isApplyCmd(p) ||
          this.engineTar(p) ||
          (p.path !== '' && p.created >= this.started - 1000 && (this.roots.some((r) => inside(r.dir, p.path) || inside(r.path, p.path)) || [...this.walk.unpack].some((u) => inside(u, p.path)))))
    )
  }

  /** Records the per-start folder (`<run>\t\ns*.tmp`) of every walk build's main running from it under a stub from the
   *  row's roots, so a start no row followed (a stub CLEAN forces) is ended and swept too; a folder whose app.asar is not
   *  the walk's is never recorded. */
  private async noteUnpack(): Promise<void> {
    const procs = await processes(this.ps)
    const temp = this.walk.appTemp
    for (const p of procs) {
      if (p.path === '' || p.created < this.started - 1000 || p.name.toLowerCase() !== 'hilbertraum.exe') continue
      const ns = nsOf(temp, p.path)
      if (ns === null || this.walk.unpack.has(ns)) continue
      const parent = procs.find((x) => x.pid === p.parent)
      if (!parent || !this.roots.some((r) => inside(r.dir, parent.path) || inside(r.path, parent.path))) continue
      if (asarPackageName(join(dirname(p.path), 'resources', 'app.asar')) !== WALK_PACKAGE) continue
      this.walk.record(ns)
      this.run.log(`CLEAN: recorded the per-start folder ${redact(ns)} of ${p.pid} (stub ${parent.pid})`)
    }
  }

  /**
   * #1043's proof (K3), read only: from just before a start's other starts until `stop()`, every 150 ms or so, the stubs
   * from the root's `name` created since `apStub`, the walk builds' main processes in the walk's TEMP and the per-start
   * folder each runs from, and each per-start folder's `app\` and `7z-out\` file counts. `stop(winner)` waits until the
   * stubs other than `winner` (the start whose app runs on) have all ended, then takes one more sample (at most `ms` after
   * the stop was asked).
   */
  watchStarts(root: Root, name: string, apStub: WinProc): { stop(winner: number, ms?: number): Promise<StartsWatch> } {
    const exe = comparable(at(root, name))
    const real = comparable(join(root.dir, name))
    const temp = this.walk.appTemp
    const seen: StartsWatch = { apStub: apStub.pid, winner: apStub.pid, stubs: new Map(), mains: new Map(), samples: [] }
    let stopAsked = false
    let lastAfterHeld = false
    let ended = false
    const sampleOnce = async (): Promise<void> => {
      const procs = await processes(this.ps)
      const at0 = Date.now()
      const stubsNow = procs.filter((p) => (comparable(p.path) === exe || comparable(p.path) === real) && p.created >= apStub.created)
      for (const s of stubsNow) {
        const known = seen.stubs.get(s.pid)
        if (known && known.created === s.created) known.last = at0
        else seen.stubs.set(s.pid, { created: s.created, first: at0, last: at0 })
      }
      for (const p of procs) {
        if (p.path === '' || p.name.toLowerCase() !== 'hilbertraum.exe' || /\s--type=/.test(p.command) || p.created < apStub.created - 1000) continue
        const ns = nsOf(temp, p.path)
        const known = seen.mains.get(p.pid)
        if (known && known.created === p.created) known.last = at0
        else seen.mains.set(p.pid, { parent: p.parent, created: p.created, ns: ns === null ? `not per-start: ${redact(dirname(p.path))}` : basename(ns), first: at0, last: at0 })
      }
      const folders: StartsSample['folders'] = {}
      for (const n of nsFolders(temp)) {
        const app = join(temp, n, 'app')
        const z = join(temp, n, '7z-out')
        folders[n] = { app: fs.existsSync(app) ? filesIn(app).files : null, z: fs.existsSync(z) ? filesIn(z).files : null }
      }
      seen.samples.push({ at: at0, stubs: stubsNow.map((s) => s.pid), folders })
    }
    const loop = (async () => {
      while (!ended) {
        try {
          await sampleOnce()
        } catch (err) {
          this.note(`the starts' watch: a sample failed: ${String(err)}`)
        }
        const last = seen.samples[seen.samples.length - 1]
        const heldLeft = last === undefined ? true : last.stubs.some((pid) => pid !== seen.winner)
        if (stopAsked && !heldLeft) {
          if (lastAfterHeld) return
          lastAfterHeld = true
        }
        await nap(150)
      }
    })()
    return {
      stop: async (winner, ms = 120_000) => {
        seen.winner = winner
        stopAsked = true
        await Promise.race([loop, nap(ms)])
        ended = true
        await loop
        return seen
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The named checks (rows.md §0): each answers its problems, empty when it holds

export interface Facts {
  root: Root
  /** The log's line count before the press. */
  offset: number
  from: string
  to: string
  /** The main process id of the app that handed off (handoff.txt's pid). */
  mainPid: number
  /** finish-<n> of this hand-off. */
  n: number
  /** applying/ as watched from the press. */
  snap: ApplyingSnapshot | null
  /** The update file whose members were staged. */
  update: UpdateFacts
  /** sha256 of the from and to apps. */
  fromSha: string
  toSha: string
  /** The root's start files' ids before the press. */
  startIds: Map<string, bigint | null>
  /** The launchers' bytes the update carries (the builds folder's copies). */
  launchers: string
}

const has = (lines: string[], writer: string, event: string, rest = ''): number => lines.filter((l) => isLine(l, writer, event, rest)).length

export function checkH(f: Facts, lines: string[]): string[] {
  const p: string[] = []
  const spawned = lines.findIndex((l) => isLine(l, appWriter, 'handoff-spawned', `version=${f.to}`))
  const started = lines.findIndex((l) => isLine(l, appWriter, 'handoff-started', `version=${f.to} ms=`))
  if (has(lines, appWriter, 'handoff-spawned', `version=${f.to}`) !== 1) p.push(`H: ${has(lines, appWriter, 'handoff-spawned', `version=${f.to}`)} handoff-spawned lines`)
  if (has(lines, appWriter, 'handoff-started', `version=${f.to} ms=`) !== 1) p.push(`H: ${has(lines, appWriter, 'handoff-started', `version=${f.to} ms=`)} handoff-started lines`)
  if (spawned >= 0 && started >= 0 && started < spawned) p.push('H: handoff-started before handoff-spawned')
  const bad = lines.filter((l) => /^r1-app win32 handoff-(refused|aborted|no-ack|failed)( |$)/.test(l))
  if (bad.length > 0) p.push(`H: ${bad.join(' / ')}`)
  const s = f.snap
  if (s === null || s.handoff === null) p.push('H: handoff.txt was never seen in updates/applying')
  else {
    const kv = keyValues(s.handoff)
    if (kv.get('version') !== f.to) p.push(`H: handoff.txt version ${String(kv.get('version'))}`)
    if (kv.get('pid') !== String(f.mainPid)) p.push(`H: handoff.txt pid ${String(kv.get('pid'))}, the app's main ${f.mainPid}`)
    if (kv.get('budget') !== '30' || kv.get('os') !== 'win32' || !/^\d+$/.test(kv.get('boot') ?? '')) p.push(`H: handoff.txt budget/os/boot ${kv.get('budget')}/${kv.get('os')}/${kv.get('boot')}`)
    if (s.applyCmd !== f.update.members['apply.cmd']) p.push('H: applying/apply.cmd is not the staged member')
    if (s.applySh !== f.update.members['apply.sh']) p.push('H: applying/apply.sh is not the staged member')
    for (const name of ['started', `finish-${f.n}`]) if (!s.names.includes(name)) p.push(`H: applying/${name} was never seen (seen: ${s.names.join(', ')})`)
  }
  return p
}

const exists = (path: string): boolean => fs.existsSync(path)
const lastResult = (root: Root): string | null => lastResultLines(root).pop() ?? null

export function checkJ1(f: Facts, lines: string[]): string[] {
  const p: string[] = []
  if (exists(at(f.root, 'updates', 'applying', 'journal.txt'))) p.push('J1: applying/journal.txt exists')
  if (exists(at(f.root, 'updates', 'unconfirmed.txt'))) p.push('J1: unconfirmed.txt exists')
  if (!exists(at(f.root, 'updates', 'applying', 'started'))) p.push('J1: applying/started is missing')
  for (const event of ['waited', 'journal', 'moved', 'timeout']) if (has(lines, applyWriter(f.to), event) > 0) p.push(`J1: a ${event} line`)
  if (fileSha(at(f.root, exeName(f.from))) !== f.fromSha) p.push('J1: the root vA exe is not vA')
  return p
}
export function checkJ2(f: Facts, lines: string[]): string[] {
  const p: string[] = []
  if (has(lines, applyWriter(f.to), 'waited', 'attempts=') !== 1) p.push('J2: no waited line')
  if (has(lines, applyWriter(f.to), 'journal', `mode=forward to=${f.to}`) !== 1) p.push('J2: no journal mode=forward line')
  if (!exists(at(f.root, 'updates', 'applying', 'journal.txt'))) p.push('J2: no applying/journal.txt')
  let unconfirmed = ''
  try {
    unconfirmed = fs.readFileSync(at(f.root, 'updates', 'unconfirmed.txt'), 'latin1')
  } catch {
    p.push('J2: no unconfirmed.txt')
  }
  if (unconfirmed !== '' && unconfirmed.trim().split(/\s+/)[0] !== f.to) p.push('J2: unconfirmed.txt does not name vB')
  if (has(lines, applyWriter(f.to), 'moved') > 0) p.push('J2: a moved line')
  if (fileSha(at(f.root, exeName(f.from))) !== f.fromSha) p.push('J2: the root vA exe is not vA')
  return p
}
export function checkJ3(f: Facts, lines: string[]): string[] {
  const p: string[] = []
  if (has(lines, applyWriter(f.to), 'moved', `os=win32 dir=out version=${f.from}`) !== 1) p.push('J3: no moved dir=out line')
  if (lines.some((l) => isLine(l, applyWriter(f.to), 'moved') && l.includes(' dir=in '))) p.push('J3: a moved dir=in line')
  if (lines.some((l) => / io-error( |$)|^\S+ win32 io-error/.test(l))) p.push('J3: an io-error line')
  if (fs.existsSync(f.root.path) && fs.readdirSync(f.root.path).some((n) => /^HilbertRaum-.*-portable\.exe$/i.test(n))) p.push('J3: the root holds an app')
  if (fileSha(at(f.root, 'updates', 'previous', exeName(f.from))) !== f.fromSha) p.push('J3: previous/ holds no vA')
  if (!exists(at(f.root, 'updates', 'staging', f.to, 'files', exeName(f.to)))) p.push('J3: the staged member is gone')
  return p
}
export function checkJ4s(f: Facts, lines: string[]): string[] {
  const p: string[] = []
  if (!lines.some((l) => isLine(l, applyWriter(f.to), 'moved') && l.includes(` dir=in version=${f.to}`))) p.push('J4s: no moved dir=in line')
  if (fileSha(at(f.root, exeName(f.to))) !== f.toSha) p.push('J4s: the root vB exe is not the payload\u{2019}s')
  if (!exists(at(f.root, 'updates', 'applying', 'step-saved'))) p.push('J4s: no applying/step-saved')
  for (const n of START_FILES) if (!exists(at(f.root, 'updates', 'previous', n))) p.push(`J4s: previous/ lacks ${n}`)
  if (fileSha(at(f.root, 'Start HilbertRaum.cmd.new')) !== fileSha(join(f.launchers, 'Start HilbertRaum.cmd'))) p.push('J4s: Start HilbertRaum.cmd.new is not the launcher')
  if (fileIdOrNull(at(f.root, 'Start HilbertRaum.cmd')) !== f.startIds.get('Start HilbertRaum.cmd')) p.push('J4s: the root start file was replaced already')
  if (has(lines, applyWriter(f.to), 'launchers') > 0) p.push('J4s: a launchers line')
  return p
}
/** KJ5's expectation of T (every other row takes the default, unchanged): `launchers`, the count of `launchers` lines
 *  the killed apply wrote before the resume; T then finds exactly that many (no new one), and with 1 it is the
 *  `replaced=4 deferred=0 unsaved=0` line. apply.cmd:1183-1184 creates `step-launchers` before it logs
 *  `launchers replaced=…`, so a kill at "step-launchers made" can land between the two; the resume then goes past the
 *  start files (apply.cmd:291, `if exist step-launchers goto :m_j5`) and never writes the line, as the golden
 *  `back-j5-resume` (journal-states/apply.json:1582) logs none. */
export interface CheckTOptions {
  readonly launchers?: 0 | 1
}
export function checkT(f: Facts, lines: string[], o: CheckTOptions = {}): string[] {
  const p: string[] = []
  const w = applyWriter(f.to)
  if (exists(at(f.root, 'updates', 'applying'))) p.push('T: applying/ is still there')
  const result = lines.findIndex((l) => isLine(l, w, 'result', 'code=applied'))
  const start = lines.findIndex((l) => isLine(l, w, 'start', `os=win32 version=${f.to}`))
  if (result < 0) p.push('T: no result code=applied line')
  if (start < 0 || start < result) p.push('T: no start line after the result')
  if (o.launchers !== undefined && has(lines, w, 'launchers') !== o.launchers) p.push(`T: ${has(lines, w, 'launchers')} launchers lines, ${o.launchers} before the resume`)
  if (o.launchers !== 0 && has(lines, w, 'launchers', 'replaced=4 deferred=0 unsaved=0') !== 1) p.push('T: no launchers replaced=4 deferred=0 unsaved=0 line')
  const last = lastResult(f.root)
  // handoff.txt carries no token (record §5.3: pid, version, budget, os, boot): the apply draws the line's own token.
  if (last === null || !/^applied \S+ [0-9A-Za-z]+( |$)/.test(last) || last.split(/\s+/)[1] !== f.to) p.push(`T: the last result is ${String(last)}`)
  try {
    const applied = JSON.parse(fs.readFileSync(at(f.root, 'updates', 'applied', `${f.to}.json`), 'utf8')) as { from?: { win32?: string } }
    if (applied.from?.win32 !== f.from) p.push(`T: applied/${f.to}.json from.win32 is ${String(applied.from?.win32)}`)
  } catch {
    p.push(`T: no updates/applied/${f.to}.json`)
  }
  if (exists(at(f.root, 'updates', 'staging', f.to))) p.push('T: staging/<vB> is still there')
  const apps = exists(f.root.path) ? fs.readdirSync(f.root.path).filter((n) => /^HilbertRaum-.*-portable\.exe$/i.test(n)) : []
  if (apps.length !== 1 || apps[0] !== exeName(f.to)) p.push(`T: the root apps are ${apps.join(', ') || 'none'}`)
  else if (fileSha(at(f.root, exeName(f.to))) !== f.toSha) p.push('T: the root vB exe is not the payload\u{2019}s')
  if (fileSha(at(f.root, 'updates', 'previous', exeName(f.from))) !== f.fromSha) p.push('T: previous/ holds no vA')
  for (const n of START_FILES) {
    if (!exists(at(f.root, 'updates', 'previous', n))) p.push(`T: previous/ lacks ${n}`)
    if (fileIdOrNull(at(f.root, n)) === f.startIds.get(n)) p.push(`T: ${n} was not replaced (same file id)`)
    if (fileSha(at(f.root, n)) !== fileSha(join(f.launchers, n))) p.push(`T: ${n} is not the launcher`)
  }
  return p
}
/** The systems whose apps sit at the root's top, by the app's own root globs (drive-release.ts `rootApps` and
 *  `rootSystems`, which the confirmation reads: record §5.7 "Which systems 'have a root artifact'"), sorted; null when
 *  the root cannot be listed. */
export function rootSystemsOf(root: Root): DriveSystem[] | null {
  try {
    return rootSystems(rootApps(root.path))
  } catch {
    return null
  }
}
/** The version `updates/unconfirmed.txt` names: the first field of its first non-empty line (record §5.3; '' for a file
 *  with none); null when there is no file to read. */
export function unconfirmedVersion(root: Root): string | null {
  try {
    return fs.readFileSync(at(root, 'updates', 'unconfirmed.txt'), 'latin1').trim().split(/\s+/)[0] ?? ''
  } catch {
    return null
  }
}
export function checkConf(f: Facts, lines: string[]): string[] {
  const p: string[] = []
  const confirmed = at(f.root, 'updates', 'confirmed', `${f.to}_win32`)
  try {
    if (fs.statSync(confirmed).size !== 0) p.push('CONF: confirmed/<vB>_win32 is not empty')
  } catch {
    p.push('CONF: no confirmed/<vB>_win32')
  }
  if (has(lines, appWriter, 'confirmed', `version=${f.to}`) !== 1) p.push(`CONF: ${has(lines, appWriter, 'confirmed', `version=${f.to}`)} confirmed lines`)
  // Record §5.7: unconfirmed.txt goes once every system with a root artifact has its confirmed/<vB>_<os>. A Windows row
  // confirms Windows only, so on a root that also carries another system's app (U-F's roots: TC-E, MS) the file stays and
  // still names vB (T11.6 fix 6: round 5 read it there as a fault). A Windows-only root: gone, as before.
  const systems = rootSystemsOf(f.root)
  const others = (systems ?? []).filter((s) => s !== 'win32')
  if (systems === null) p.push('CONF: the root cannot be listed')
  else if (others.length > 0) {
    const named = unconfirmedVersion(f.root)
    if (named === null) p.push(`CONF: unconfirmed.txt is gone on a root that also carries ${others.join(', ')} (it stays until each confirms)`)
    else if (named !== f.to) p.push(`CONF: unconfirmed.txt names ${named === '' ? 'nothing' : named}, not vB`)
  } else if (exists(at(f.root, 'updates', 'unconfirmed.txt'))) p.push('CONF: unconfirmed.txt is still there')
  if (exists(at(f.root, 'updates')) && fs.readdirSync(at(f.root, 'updates')).some((n) => /^launch-count/.test(n))) p.push('CONF: a launch-count file is left')
  return p
}

// ---------------------------------------------------------------------------------------------------------------------
// T8.3: the post-update hook (docs/app-updates.md §6.9, §6.10; app-update P8 T8.3 step 2, walk-rows.md)

/** The hook's `update.log` events, in the order §6.9 "The order" writes them: (2a), (2b), (2c), (6). */
export const HOOK_EVENTS = ['reverified', 'content-saved', 'reconciled', 'release-written'] as const
/** A log line without its trailing `t=<UTC time>` (update-log.ts's frame), for an exact comparison. */
export const untimed = (line: string): string => line.replace(/ t=\S+$/, '')
/** The hook's lines among `lines` (the app's, on system `os`), each untimed, in log order. */
export const hookLinesOf = (lines: readonly string[], os: string): string[] =>
  lines.filter((l) => HOOK_EVENTS.some((e) => l.startsWith(`${appWriter} ${os} ${e} `))).map(untimed)
/** The `t=` of a log line (UTC, to the second), as epoch ms; null when it carries none. */
export function lineTime(line: string): number | null {
  const m = / t=(\S+)$/.exec(line)
  const ms = m === null ? Number.NaN : Date.parse(m[1]!)
  return Number.isNaN(ms) ? null : ms
}

/** What the hook writes on a walk root, none of which a walk root holds before vB's first start (`Row.root` makes no
 *  `docs/`, `LICENSE`, `THIRD-PARTY-NOTICES.md` or record, and the apply writes none of them): the "would fail with no
 *  hook" half of every H row. */
export const HOOK_OUTPUTS: ReadonlyArray<readonly string[]> = [
  ['docs'],
  ['LICENSE'],
  ['THIRD-PARTY-NOTICES.md'],
  ['config', 'drive-release.json'],
  ['updates', 'after-update.txt'],
  ['updates', 'previous', 'content']
]
/** The HOOK_OUTPUTS present on the root, as `a/b` paths. */
export const hookOutputs = (root: Root): string[] => HOOK_OUTPUTS.filter((rel) => fs.existsSync(at(root, ...rel))).map((rel) => rel.join('/'))

/** The drive files the reconcile adds to a walk root, in code-unit order, each with its source in the checkout
 *  (electron-builder.yml's `drive-content/` map; `DRIVE-NOTICES.md` is never written, `RECONCILE_NEVER_WRITES`). */
export const ADDED_ON_A_WALK_ROOT: ReadonlyArray<readonly [string, string]> = [
  ['LICENSE', 'LICENSE'],
  ['THIRD-PARTY-NOTICES.md', 'THIRD-PARTY-NOTICES.md'],
  ['docs/PRIVACY.md', 'PRIVACY.md'],
  ['docs/troubleshooting.md', 'docs/troubleshooting.md'],
  ['docs/user-guide.md', 'docs/user-guide.md']
]

/** A file's bytes at `rev` in this checkout (`git show`, read only, local): the builds' commit gives what their bundle
 *  carries. Throws when git cannot name it. */
export function committedBytes(rev: string, path: string): Buffer {
  const res = spawnSync('git', ['-C', REPO_ROOT, 'show', `${rev}:${path}`], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
  if (res.status !== 0 || !Buffer.isBuffer(res.stdout)) throw new Error(`git show ${rev}:${path} failed (${String(res.status)}): ${String(res.stderr ?? '').trim().slice(0, 300)}`)
  return res.stdout
}
/** Whether `rev` names a commit in this checkout (a shallow clone holds no release tag). */
export function hasRevision(rev: string): boolean {
  return spawnSync('git', ['-C', REPO_ROOT, 'rev-parse', '--verify', '--quiet', `${rev}^{commit}`], { windowsHide: true }).status === 0
}
/** The owned-hash table's lines of `path` at `rev` (scripts/release/owned-hashes.txt, the bundle's `owned-hashes.txt`). */
export function ownedHashLines(rev: string, path: string): Array<{ sha256: string; version: string; shipped: boolean }> {
  return committedBytes(rev, 'scripts/release/owned-hashes.txt')
    .toString('utf8')
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
    .filter((f) => f[0] === path)
    .map((f) => ({ sha256: f[1] ?? '', version: f[2] ?? '', shipped: f[3] === 'shipped' }))
}

export { fileIdOrNull, substFree, substRemove }
