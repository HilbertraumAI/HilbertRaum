// The packaged update walk (app-update T7.7b; plan W-35 and §5 P7 "the packaged walk"; docs/app-updates.md §10.4):
// real walk builds of this checkout (T7.7a's walk-build.mjs) started on scratch roots, an update handed over to the
// real apply script, and what it did read back from the root, update.log, the process list and the windows. The rows
// and their checks are the T7.7b row plan's (22 rows in three parts, plus part 0, which builds and signs).
//
// Skipped unless HILBERTRAUM_UPDATE_WALK=1. HILBERTRAUM_UPDATE_WALK_PART picks the part (times: the last run, 2026-12-14):
//   0  builds vA 0.1.66-e2e, vB 0.1.67-e2e, vAp 0.1.65-e2e (P11b T11.6: this checkout with VAP_YAML_REV's engine pins,
//      b9849) and the stub, and signs the seven update files, and U-F when HILBERTRAUM_UPDATE_WALK_MULTI is set (about
//      11 min; no window);
//   1  G0, W1, H1, H2, H3, H4 (app-update T8.3: the post-update hook, the reconcile, UPD-APP-DAMAGED, the model
//      manifests' overlay), GB1 (app-update T7.5b: "Go back to version {n}" after a real update, the data kept), GB2
//      (P11b T11.6: Go back writes the saved bytes back; needs the tag v0.1.65, so a full clone), K1, K1b, K2, K3, K4, K5
//      (about 18.5 min before GB1, 2026-12-19; GB2 about 12 min more);
//   2  G0, R, M1, M2, M3, M4, X1, CE3, D1, OD-2 (about 14 min);
//   3  G0, W2-NA, K-NA, W-E, H5-E (T8.3: the hook's times on the stick), K-E, F-E, then the final teardown (about 6 min
//      before H5-E; HILBERTRAUM_UPDATE_WALK_STICK = <letter>:\HR-P7\T7.7b, <letter>:\HR-P8\T8.3 or
//      <letter>:\HR-P8\T7.5b);
//   4  (P11a T11.8, Windows only, this box; design.md §1.1 and §1.2 as ruled) G0, PO (an older version on the browser
//      profile a newer one wrote), TK-S and TK-O (a second Kit on this computer, the same and another version: K1 in the
//      run folder, K2 on the USB 3 stick's walk folder HILBERTRAUM_UPDATE_WALK_TIMING_E = <letter>:\HR-P11a\T11.8), the
//      race rows KA, KD, KJ5, KJ6, KFL, KF (a kill or a start file at a moment §10.4 names, three tries each; a moment
//      never reached is written so, not failed), UNC (the hand-off from the run folder's loopback path \\localhost\C$\…).
//      No engine, no model, no internet. About 1 h 30 (2 h 30 with every race tried three times);
//   5  (P11a T11.8, Windows only, this box) G0, TM-F, TM-E, S10: the restart's timing on the USB 2 stick (TM-F, its
//      walk folder HILBERTRAUM_UPDATE_WALK_TIMING_F = <letter>:\HR-P7\T11.8, its port read by the usb-port-speed.ps1
//      HILBERTRAUM_UPDATE_WALK_USB_SCRIPT names on HILBERTRAUM_UPDATE_WALK_USB_PORT before every root and run) and on the
//      USB 3 stick (TM-E, HILBERTRAUM_UPDATE_WALK_TIMING_E = <letter>:\HR-P11a\T11.8), each with the engine the app
//      installs once per run on a root in the run folder (the internet used for that install only; copied onto each
//      stick's root, as the app's own install onto exFAT fails, #1100) and the model file HILBERTRAUM_UPDATE_WALK_MODEL
//      names (read only), three runs each on a large generated workspace; and OD-2's fifth measurement on the USB 2
//      stick (S10).
//      About 3 h; the times and the dialog's number go to restart-timing.txt beside the walk log;
//   6  (P11a T11.8 C4, Windows only, this box; design.md §1.3 and §1.4 as ruled, brief-impl-3's changes) the engine rows on
//      the USB 3 stick (HILBERTRAUM_UPDATE_WALK_TIMING_E): G0, RM-1a to RM-1d, R1, D-1 (kills at the swap's moments), R6
//      (the stick nearly full), RM-2a to RM-2e and RM-3a/b (holds, a quarantined library, a server from win.old), R4,
//      D61-1 to D61-4, D61-16, D61-9, (P11b T11.6 round 4b-1) PF-HOLD, PF-NEW, PF-NOTICE, PF-KILL, PF-AV, PF-CASE (the
//      pin folder win@b12110 that vB's jobs write on part 8's updated root: held, killed, read-only, an antivirus'
//      stand-ins, its name's case), R3. Each row's root gets the model (HILBERTRAUM_UPDATE_WALK_MODEL, read only) and
//      the engine the app installs on it (the PF rows: vAp's b9849 and vB's b12110, C39); the drive's policy and the
//      app's internet switch are open for an engine job only. RM-1a's first try is a true update from
//      HILBERTRAUM_UPDATE_WALK_OLD_ENGINE's older engine when it is set; D61-16's halves use HILBERTRAUM_UPDATE_WALK_ZIM
//      and HILBERTRAUM_UPDATE_WALK_SPEECH when set; the PF rows record HILBERTRAUM_UPDATE_WALK_AV_EXCEPTION (in, out,
//      or not stated: the owner's Norton exception, K-O6). About 9 h (the PF rows about 4 h);
//   7  (P11a T11.8 C4, Windows only, with the owner at the box) G0, RM-1e and R2 (the owner pulls the pull stick
//      HILBERTRAUM_UPDATE_WALK_PULL = <letter>:\HR-P11a\T11.8 at a beep), D61-14 and D61-15 (re-plugs, the network off),
//      R8, D61-16 on the pull stick (its bus read by HILBERTRAUM_UPDATE_WALK_USB_SCRIPT on
//      HILBERTRAUM_UPDATE_WALK_USB_PORT, never refused), (P11b T11.6 round 4b-2, Δ-145) S5-P2 and S5-P3 (pulls with the
//      apply parked after its out-move, and right after the update), S5-E1 to S5-E5 (spike 5 Part E: pulls 1, 3 and 6 s
//      after vAp's restart to vB, at vB's window, 60 s after it), M2D6 and PF-U1 to PF-U4 (pulls in vB's pin-folder job:
//      `.new` standing, around the switch's rename, in the drive definitions' refresh, and in vAp's own install after Go
//      back), D61-11 and D61-12 (a pull at the model's start after the unlock; one with the app open), FL-U (the owner
//      kit's fat-lock-probe.cmd, HILBERTRAUM_UPDATE_WALK_FAT_PROBE, on the stick; a pull while its holder holds the
//      lock), VF and RO (virtual disks in HILBERTRAUM_UPDATE_WALK_VHD's folder: FAT32 with two admin prompts; exFAT
//      attached read-only three times, eight prompts), R7-W (a virtual disk HILBERTRAUM_UPDATE_WALK_VHD =
//      <letter>:\HR-P11a\T11.8 through the owner's four admin prompts) and Q14 (the owner starts PC D's stick,
//      HILBERTRAUM_UPDATE_WALK_PCD = <letter>:, once, the walk profile removed first; the walk only watches, and lists
//      the stick's updates\, config\ and workspace\ before and after, read only). The new rows record
//      HILBERTRAUM_UPDATE_WALK_AV_EXCEPTION (K-O6); the PF rows and S5-E need HILBERTRAUM_UPDATE_WALK_MODEL and
//      HILBERTRAUM_UPDATE_WALK_OLD_ENGINE as part 8 does. The walk beeps in a window of its own
//      and waits, with a bound, for each step of the owner's; it clicks nothing while it waits. A missed pull beep is a
//      try not reached (a moment missed in every try, or R2's one, stops the row); a re-plug waits up to 30 min, CLEAN's
//      too (T11.R S2-3, S2-4). About 3 h before round 4b-2's rows, about 10 h with them (three sittings by `-t`);
//   8  (P11b T11.6, design.md §2 and §3 as ruled) the engines after an update: G0, EF, ED, EI, EG on roots in the run
//      folder (vAp with b9849 in runtime\llama.cpp\win, updated by U-B to vB, whose job writes win@b12110 and never
//      win\), then on the USB 3 stick (HILBERTRAUM_UPDATE_WALK_STICK = <letter>:\HR-P11b\T11.6) EP (a model answers on
//      b12110, HILBERTRAUM_UPDATE_WALK_MODEL), MS and MS-K (one root of three systems by U-F, then Linux in WSL on a C:
//      copy; MS NOT WALKED without U-F). Each engine row ends at four checks (rulings 3 fact 1); the archives come only
//      from github.com/ggml-org/llama.cpp's pinned releases, each download logged with its host, size and sha256 (C39,
//      C41); no model is fetched. vAp's b9849 is HILBERTRAUM_UPDATE_WALK_OLD_ENGINE's copy when set, else vAp's own
//      install, once per run. (P11b T11.6 round 4b-1) TC-E (three whole updates by U-F on MS's root, timed, seven disk
//      points each; NOT WALKED without U-F) and TB-E (two timed downloads of b12110 on the stick), spike 6's parts A and
//      B, the box's only. About 3 h 45 on the box (EI with every moment tried three times: 4 h 45); windows-2025 runs EF,
//      ED, EI and EG (about 1 h 15), windows-11-arm EF and ED (the x64 app under emulation, the x64 archives), macOS and
//      Linux RN, ED and EF (below), and (P11b T11.6 round 4b-3, cut B) in their own step XF-PIN, XF-R5 and XF-RM, each on
//      its own exFAT image a GitHub-hosted runner makes (Linux without the kernel's exfat driver: NOT WALKED). (P11b
//      T11.0b, the visit kit) With HILBERTRAUM_UPDATE_WALK_KIT=1 (part 8 only) MS keeps its root as MS-kit and MS-K a
//      byte-compared copy of its parked root, made before the WSL resume, as MS-K-kit, both in the stick's walk run
//      folder with their tree digests in kit-kept.json and the run's facts, for the kit's travel-stick.ps1; the walk
//      never deletes them, and the final teardown then leaves the run folder and that stick folder;
// HILBERTRAUM_UPDATE_WALK_LAST (3 to 8, default 3) names the walk's last part: the final teardown runs at its end (only
// when every row of every part up to it passed in this run), and part 5 keeps its TM-F root while the last part is later.
// Parts 1 to 3 use part 0's run folder (HILBERTRAUM_UPDATE_WALK_RUN, or the only one). Part 0 with
// HILBERTRAUM_UPDATE_WALK_RUN set builds again in that run folder (its id and path kept): beside the old builds, which
// the new ones replace once they pass part 0's checks. For debugging,
// HILBERTRAUM_UPDATE_WALK_UNTIL=<row>:<step> ends that row after the step, with its clean-up, and `-t <row>` runs one.
//
// While a part runs the walk owns this computer's focus, its clipboard (saved and put back around each support read)
// and its native dialogs: nobody may use the box. Windows x64, and (P11a T11.1b, entry decision A1) macOS arm64 and
// Linux x64 for A1's rows, two of T8.3's and T7.5b's GB1 only: part 0's builds of that system, W1, H1, GB1 ("Go back"
// on each system's own apply.sh and start) and K1 (part 1, `-t '(W1|H1|GB1|K1):'`; macOS adds H4-mac, the app skills,
// `-t '(W1|H1|GB1|K1|H4-mac):'`), F-E (part 3, `-t '(F-E):'`) and (P11b T11.6) RN, ED and EF (part 8,
// `-t '(RN|ED|EF):'`: RN, vAp's own engine install on the runner's own disk, macOS APFS and Linux ext4, which ED's and
// EF's roots then copy, and (round 4b-4) Install the AI engine again on it from the AI Model screen with no model, T11.3l
// 6.14 b and T11.3m R5-6; each of the two ends at the four checks), with update-walk-bash.ts's means (the start file as a
// user starts it; the native open dialog through System Events or xdotool under the walk's own Xvfb; K1 parked at B-2,
// the in-move, by a PATH stub for mv, and recovered by the start file's resume; F-E's fallback through the start file's
// counter). Every other row refuses there by name,
// and part 3's final teardown does not run there (the job packs the builds after the walk, A3). Run it from apps/desktop
// with `--maxWorkers=1 --no-file-parallelism`, one file, no other vitest run at the same time.
//
// Each row's result goes into the run marker (passed, failed, or stopped: cut short by UNTIL or by one of the walk's
// bounds and limits, never a pass); part 0's new builds empty them. A part with a stopped row fails at its end unless
// UNTIL is set (T11.R M1). The last part's final teardown removes the run folder only when every row of every part up
// to it passed in this run; the walk log and timing live beside it in `hr-walk-<run>-logs\`, which nothing removes. At each part's open the
// builds' commit is compared with HEAD (BUILD_PATHS: `apps/desktop/src`, `launchers`, `scripts/release`, and the
// packaging config, the app's package.json and the lockfile): a change there fails G0.
//
// Known limits (the T7.7b review's, recorded, not fixed):
// - F6: the "notice shown" checks read main's state (`updatesStatus()`), not the rendered notice; the renderer tests pin that.
// - F9: the apps' TEMP and the A and N roots lie in the run folder, which the security program must leave alone (Δ-124): the
//   security program sees an unpack and a start only on E:.
// - F11: CE-2's "no resume console" is one read about 11 s after the start; a console shown later is not seen.
// - F11: W1's no-console watch samples every 0.5 to 1 s; a console shown and gone between two samples is not seen.
// - F15: G0's decoy probes run before any press, so the Q2 rule's parent and time conditions are never probed by a decoy.
// - F16: T's "start file replaced" rests on file ids, which exFAT (the stick) makes up; the hashes still prove the content.
//
// Walk run 4 (T11.1b fix round 1): a body read right after a navigation waits first. A read for a text waits for it
// (`bodyHolding`); a read that a text is absent waits until the place is drawn and its status read is in (`settledBody`),
// so it cannot pass only because it came before the notice was drawn.

import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import * as fs from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { MessageKey } from '../../src/shared/i18n'
import { en } from '../../src/shared/i18n/en'
import { type RuntimeOs, validateRuntimeSources } from '../../src/shared/runtime-sources'
import type { WorkspaceStateInfo } from '../../src/shared/types'
import { UNLOCK_FAILURE_KEYS, startFailureKey } from '../../src/shared/workspace-failure-keys'
import { parse as parseYaml } from 'yaml'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'
import * as bash from '../helpers/update-walk-bash'
import {
  type AppRun,
  type ApplyingSnapshot,
  type BuildsManifest,
  type CheckTOptions,
  type DiskSnapshot,
  type Facts,
  type NativeBox,
  PageClosed,
  type PageSignal,
  PsServer,
  type RaceEnd,
  type RaceTarget,
  type StartsWatch,
  type WinProc,
  GuardRefusal,
  type Hold,
  FAT_PROBE_VARIABLE,
  L,
  L_DE,
  LAST_VARIABLE,
  MODEL_VARIABLE,
  OLD_ENGINE_VARIABLE,
  OTHER_APP_NAME,
  P11B_FOLDER,
  PCD_VARIABLE,
  PULL_VARIABLE,
  REPLUG_MS,
  RUNTIME_YAML,
  SPEECH_VARIABLE,
  VAP_YAML_SHA256,
  VHD_VARIABLE,
  ZIM_VARIABLE,
  type Root,
  Row,
  type RowResult,
  START_FILES,
  STICK_VARIABLE,
  StopAfter,
  TIMING_E_VARIABLE,
  type UpdateId,
  UNTIL_VARIABLE,
  ADDED_ON_A_WALK_ROOT,
  AV_EXCEPTION_VARIABLE,
  HOOK_EVENTS,
  KIT_RECORD,
  KIT_ROOTS,
  KIT_VARIABLE,
  VA,
  VAP,
  VAP_YAML_REV,
  VB,
  WALK_PACKAGE,
  WALK_VARIABLE,
  PART_VARIABLE,
  Walk,
  adoptBuilds,
  alive,
  answerOpenDialog,
  appData,
  appWriter,
  applyWriter,
  asarPackageName,
  at,
  avException,
  busOf,
  checkConf,
  checkH,
  checkJ1,
  checkJ2,
  checkJ3,
  checkJ4s,
  checkPlace,
  checkSubst,
  checkT,
  checkUsb2,
  clipboardText,
  committedBytes,
  comparable,
  copyForKit,
  copyForWsl,
  diskSnapshot,
  engineFolders,
  exeName,
  fatProbe,
  fetchEngineArchives,
  fileSha,
  filesIn,
  freeBytes,
  freePort,
  hasRevision,
  hookLinesOf,
  hookOutputs,
  hostFacts,
  inJob,
  isLine,
  keyChord,
  keyValues,
  kitFact,
  kitFolder,
  kitKeep,
  kitRequested,
  kitStands,
  lastBoxPress,
  lastPart,
  lastResultLines,
  lineTime,
  logLines,
  makeBuilds,
  minimize,
  nap,
  nsFolders,
  orphanTmps,
  ownedHashLines,
  pinFolderProblems,
  postClose,
  processes,
  psText,
  pullDrive,
  pullParent,
  realTemp,
  redact,
  replugText,
  retryWhileHeld,
  realInside,
  removeAtSize,
  rmHolders,
  rmRefusal,
  rootSystemsOf,
  scriptChecked,
  securityRead,
  securityState,
  setClipboardText,
  setNetwork,
  sha256,
  statedMinutes,
  stickParent,
  stickRunDirs,
  stoppedRows,
  substFree,
  substRemove,
  timingParent,
  treeOf,
  uiaBoxPress,
  uiaBoxes,
  uiaNames,
  uiaUnlock,
  uncLocal,
  unconfirmedVersion,
  untimed,
  vhdParent,
  walkProfile,
  watchApplying,
  watchEngineFolders,
  windowsOf,
  writeWalkTexts,
  wslKillArgv,
  wslPath
} from '../helpers/update-walk'

const ON = process.env[WALK_VARIABLE] === '1'
const PART = process.env[PART_VARIABLE] ?? ''
const part = (n: string): boolean => ON && PART === n

const MIN = 60_000
const PASS = 'walk-7b-scratch-pass-0001'
/** The Continue after a parked apply makes finish-1 again, not rows.md's finish-2: the apply that took the lock deleted
 *  every launch-<n> and finish-<n> (record "Markers on the lock", W-7), and cap (c) takes the lowest free one. */
const CONTINUE_N = 1
const DOC_TITLE = 'walk-doc'
/** Each part's rows (F10): every one of every part up to the last (Q12) must have passed in this run before the final
 *  teardown removes the run folder; a row whose name is not its part's is refused. */
const PART_ROWS: Record<string, readonly string[]> = {
  '1': ['G0', 'W1', 'H1', 'H2', 'H3', 'H4', 'GB1', 'GB2', 'K1', 'K1b', 'K2', 'K3', 'K4', 'K5'],
  '2': ['G0', 'R', 'M1', 'M2', 'M3', 'M4', 'X1', 'CE3', 'D1', 'OD-2'],
  '3': ['G0', 'W2-NA', 'K-NA', 'W-E', 'H5-E', 'K-E', 'F-E'],
  '4': ['G0', 'PO', 'TK-S', 'TK-O', 'KA', 'KD', 'KJ5', 'KJ6', 'KFL', 'KF', 'UNC'],
  '5': ['G0', 'TM-F', 'TM-E', 'S10'],
  // P11b T11.6 round 4b-1 (draft §4): the pin-folder rows (PF-*) on the USB 3 stick go before R3, which reads the
  // security program's events since the part's first engine root.
  '6': ['G0', 'RM-1a', 'RM-1b', 'RM-1c', 'RM-1d', 'R1', 'D-1', 'R6', 'RM-2a', 'RM-2b', 'RM-2c', 'RM-2d', 'RM-2e', 'RM-3a', 'RM-3b', 'R4', 'D61-1', 'D61-2', 'D61-3', 'D61-4', 'D61-16', 'D61-9', 'PF-HOLD', 'PF-NEW', 'PF-NOTICE', 'PF-KILL', 'PF-AV', 'PF-CASE', 'R3'],
  // P11b T11.6 round 4b-2 (draft §4 "Box, part 7"; ledger Δ-145): the owner-round rows on the pull stick and on two
  // virtual disks go between D61-16 and R7-W.
  '7': ['G0', 'RM-1e', 'R2', 'D61-14', 'D61-15', 'R8', 'D61-16', 'S5-P2', 'S5-P3', 'S5-E1', 'S5-E2', 'S5-E3', 'S5-E4', 'S5-E5', 'M2D6', 'PF-U1', 'PF-U2', 'PF-U3', 'PF-U4', 'D61-11', 'D61-12', 'FL-U', 'VF', 'RO', 'R7-W', 'Q14'],
  // P11b T11.6 (design §2 as ruled): the engines after an update. The rows on the USB 3 stick (EP, MS, MS-K) come last
  // (rulings 3, K-O6: a scanned-E: engine row runs last).
  '8': ['G0', 'EF', 'ED', 'EI', 'EG', 'EP', 'MS', 'MS-K', 'TC-E', 'TB-E']
}

let walk: Walk
/** The bash walk of a macOS or Linux part (P11a T11.1b); `walk` stays unset there. */
let bwalk: bash.BashWalk
const BASH = bash.IS_BASH_WALK_HOST
/** The applying/ watchers of the current row: stopped at its end whatever happened. */
const watchers = new Set<() => void>()
/** T11.R M1: each Windows row's result in this run of the part (one part a process), read by the part's end. */
const partResults = new Map<string, RowResult['result']>()

/** icacls on a folder of a root (R3, CE-2); the deny entries are removed by the row that set them. */
function icacls(args: string[]): void {
  const res = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), args, { encoding: 'utf8', windowsHide: true })
  if (res.status !== 0) throw new Error(`icacls failed (${String(res.status)}): ${res.stdout} ${res.stderr}`)
}
const currentUser = (): string => `${process.env.USERDOMAIN ?? ''}\\${process.env.USERNAME ?? ''}`
/** A deny ACE for the current user on a root's folder, inherited below it, with only write rights (R3, CE-2). Set
 *  through .NET, which leaves SYNCHRONIZE out of a deny rule; icacls's /deny adds it even to a list of specific rights
 *  (measured: `(WD,AD,WEA,WA)` reads back as `(W)` and denies every listing too). Removed by `icacls /remove:d`. */
async function denyWrites(r: Row, dir: string, rights: string): Promise<void> {
  checkPlace(join(dir, 'x'), 'delete')
  await r.ps.run(
    `$p = ${psText(dir)}; $acl = Get-Acl -LiteralPath $p; $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule(${psText(currentUser())}, ${psText(rights)}, 'ContainerInherit, ObjectInherit', 'None', 'Deny'))); Set-Acl -LiteralPath $p -AclObject $acl`
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// The part's hooks and the row runner (rows.md §4 "Stop rule")

function partHooks(n: string): void {
  beforeAll(async () => {
    if (!BASH) {
      walk = await Walk.open(n)
      return
    }
    // The bash part's guards (G0 is Windows-only): BashWalk.open refuses stale builds (F8); the builds and update files are
    // part 0's bytes (G0's (4) and (5)).
    bwalk = await bash.BashWalk.open(n)
    if (n === '0') return
    const m = bwalk.manifest()
    for (const b of [m.vA, m.vB, m.vAp, m.stub]) expect(fileSha(b.exe), `${basename(b.exe)} is unchanged since part 0`).toBe(b.sha256)
    for (const [id, u] of Object.entries(m.updates)) expect(fileSha(u.file), `${id} is unchanged since part 0`).toBe(u.sha256)
  }, testBudgetMs(5 * MIN))
  afterAll(async () => {
    if (BASH) {
      if (bwalk === undefined) return
      expect(await bwalk.close(), 'the part\u{2019}s end').toEqual([])
      return
    }
    if (walk === undefined) return
    // T11.R M1: a row that ended stopped fails the part here, unless UNTIL is set (the debugging cut stays green); the
    // run marker keeps each row's own result.
    const stopped = stoppedRows(n, partResults, process.env[UNTIL_VARIABLE])
    if (stopped !== null) walk.run.log(`the part\u{2019}s end: ${stopped}`)
    const problems = await walk.close()
    expect(problems, 'the part\u{2019}s end').toEqual([])
    expect(stopped, 'the part\u{2019}s end: no row stopped (T11.R M1)').toBeNull()
  }, testBudgetMs(5 * MIN))
}

/** One row: the body, then CLEAN whatever happened. A guard refusal or a failed CLEAN stops the part; W1's failure too.
 *  Its result goes into the run marker (F10); a row a StopAfter cut short (UNTIL, or a bound or limit of the walk) is
 *  `stopped`, never `passed` (F7), and fails the part at its end unless UNTIL is set (T11.R M1, `partHooks`). */
async function row(name: string, body: (r: Row) => Promise<void>): Promise<'passed' | 'stopped'> {
  // P11a A1: on macOS and Linux only W1, K1 and F-E walk (bashRow); every other row is Windows-only and says so.
  if (BASH) throw new Error(bash.bashRowRefusal(name))
  if (walk.stopped !== null) throw new Error(`the part stopped: ${walk.stopped}`)
  if (walk.part !== '0' && !(PART_ROWS[walk.part] ?? []).includes(name)) throw new Error(`${name} is no row of part ${walk.part}`)
  const r = new Row(walk, name)
  let failure: unknown = null
  let stopped = false
  try {
    await body(r)
  } catch (err) {
    if (err instanceof StopAfter) {
      r.note(err.message)
      stopped = true
    } else failure = err
  }
  for (const stop of watchers) stop()
  watchers.clear()
  const problems = await r.clean()
  r.run.time(`row ${name}`, Date.now() - r.started)
  if (failure instanceof GuardRefusal) walk.stopped = `${name}: ${failure.message}`
  else if (problems.length > 0) walk.stopped = `CLEAN of ${name}: ${problems.join(' | ')}`
  else if (failure !== null && name === 'W1') walk.stopped = 'W1 failed: no park row means anything without the main path'
  const result = failure !== null || problems.length > 0 ? 'failed' : stopped ? 'stopped' : 'passed'
  walk.run.recordRow(walk.part, name, result)
  partResults.set(name, result)
  if (failure !== null) {
    r.run.log(`row ${name} FAILED: ${failure instanceof Error ? (failure.stack ?? failure.message) : String(failure)}`)
    throw failure
  }
  expect(problems, `CLEAN of ${name}`).toEqual([])
  return result === 'stopped' ? 'stopped' : 'passed'
}

// ---------------------------------------------------------------------------------------------------------------------
// The flows the rows share

function docFile(runDir: string = walk.run.dir): string {
  const dir = join(runDir, 'walk-docs')
  const file = join(dir, `${DOC_TITLE}.txt`)
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(file, 'The update walk\u{2019}s document.\nIt must be listed after the update.\n', { flag: 'wx' })
  }
  return file
}

/** What the shared flows need of a row: its notes (a Windows Row or a BashRow). */
interface Noter {
  note(text: string): void
}

function page(app: AppRun): NonNullable<AppRun['page']> {
  if (!app.page) throw new Error(`${app.kind} has no DevTools page`)
  return app.page
}

/**
 * S-16: a press whose final click may end the app. The page's answer, or, when the DevTools socket closed after the
 * press's final-click signal (sent right before that click, at or after `since`, by default when this call began),
 * `closed(signal, close)`: the expected end. A close with no such signal (before the final click) stays the failure it is.
 */
async function untilQuit<T>(r: Noter, what: string, call: () => Promise<T>, closed: (s: PageSignal, err: PageClosed) => T, since = Date.now()): Promise<T> {
  try {
    return await call()
  } catch (err) {
    if (!(err instanceof PageClosed)) throw err
    const s = err.signal('final-click', since)
    if (s === undefined) throw err
    r.note(`${what}: the page closed ${err.at - s.at} ms after the final click\u{2019}s signal (${err.why}): the app ended as the press meant`)
    return closed(s, err)
  }
}

/** The page loaded and the window API there (a reload in between is waited out). */
async function settle(app: AppRun): Promise<void> {
  const until = Date.now() + 60_000
  for (;;) {
    try {
      if (await page(app).run<boolean>("return document.readyState === 'complete' && !!window.api && document.body.innerText.trim().length > 0", 10_000)) return
    } catch {
      // the page is reloading
    }
    if (Date.now() > until) throw new Error('the page did not settle')
    await nap(500)
  }
}

/** English (rows.md §4 "Language"): the stored choice and a reload when it was another. */
async function english(app: AppRun): Promise<void> {
  await settle(app)
  if ((await page(app).eval<string | null>("localStorage.getItem('hilbertraum.uiLanguage')", 10_000)) !== 'en') {
    await page(app).eval("localStorage.setItem('hilbertraum.uiLanguage', 'en'); setTimeout(() => location.reload(), 100); 'ok'", 10_000)
    await nap(2500)
    await settle(app)
  }
}

/** Through the gate to the app shell (create or unlock), English saved in the settings too: the window applies a
 *  setting it did not pick itself only when it loads the settings, so a changed language takes a reload. `pass`: the
 *  workspace's password (part 5's large workspace has its own, T11.8 design §2.2); `gateMs`: the page's bound on the gate
 *  (that workspace's unlock on a USB 2 stick takes minutes). */
async function toShell(r: Noter, app: AppRun, pass = PASS, gateMs = 120_000): Promise<void> {
  const said = await page(app).run<string[]>(`return await w.toShell(${JSON.stringify(pass)}, ${gateMs})`, gateMs + 120_000)
  r.note(`gate: ${said.join(' / ')}`)
  await language(r, app, 'en', L.settings, pass)
}

/** The create form (two password fields), from the welcome. */
async function toCreateForm(app: AppRun): Promise<void> {
  await page(app).run(
    "await w.until(() => { if (document.querySelectorAll('.gate-card input[type=\"password\"]').length >= 2) return true; if (w.buttons(w.L.getStarted).length) w.click(w.L.getStarted); return false }, 'the create form', 60000); return 'ok'",
    90_000
  )
}

/** The page's part of a document's import: the picked path imported by its token, then listed (true) within 120 s. */
const DOC_IMPORTED = `const p = await window.__walkPick; if (!p || !p.paths || p.paths.length !== 1) throw new Error('picked ' + JSON.stringify(p)); await window.api.importDocuments(p.paths, { pickerToken: p.token }); const end = Date.now() + 120000; for (;;) { const docs = await window.api.listDocuments(); if (docs.some((d) => String(d.title).includes(${JSON.stringify(DOC_TITLE)}))) return true; if (Date.now() > end) return false; await w.sleep(500) }`

/** The walk's document added through the open dialog (dialog-open.ps1's way) and listed. */
async function addDoc(r: Row, app: AppRun): Promise<void> {
  await page(app).eval("(window.__walkPick = window.api.pickDocuments('files'), 'ok')", 10_000)
  const said = await answerOpenDialog(r.ps, app.mainPid, docFile())
  if (!said.startsWith('closed')) throw new Error(`the documents open dialog: ${said}`)
  const listed = await page(app).run<boolean>(DOC_IMPORTED, 180_000)
  if (!listed) throw new Error('the document was not listed after its import')
  r.note('the document was added')
}
async function docListed(app: AppRun): Promise<boolean> {
  return page(app).run<boolean>(`const docs = await window.api.listDocuments(); return docs.some((d) => String(d.title).includes(${JSON.stringify(DOC_TITLE)}))`, 60_000)
}

interface Status {
  import: { state: string }
  handoff: unknown
  drive: {
    kind: string
    inProgress?: boolean
    staged?: { version: string } | null
    offer?: { kind: string; version: string | null } | null
    updated?: { version: string; summary: unknown } | null
    outcome?: { code: string; version: string; params?: Record<string, unknown> } | null
    lastAttempt?: { code: string; version: string; mode?: string; to?: string | null } | null
    olderThanDrive?: { version: string } | null
    /** T8.3: the systems the hook's (2a) found damaged in this process, or null. */
    appDamaged?: { systems: string[] } | null
    /** T7.5b: the version "Go back" offers (§5.7 `drive.goBack`), or null. */
    goBack?: { version: string } | null
  }
}
const status = (app: AppRun): Promise<Status> => page(app).eval<Status>('window.api.updatesStatus()', 30_000)
/** `status.drive.goBack` once it stands, polled within `ms`. `updates:status` answers from drive reads up to 250 ms old
 *  (§3.5, `DRIVE_READS_MS`), and the offer is one of those reads, so a read right after (2b) may still be the page's
 *  own from before it (CI walk run 50541965332, H3 on windows-2025: null 174 ms after the window). */
async function goBackOf(app: AppRun, ms = 10_000): Promise<{ readonly version: string } | null> {
  const until = Date.now() + ms
  for (;;) {
    const offer = (await status(app)).drive.goBack ?? null
    if (offer !== null || Date.now() > until) return offer
    await nap(300)
  }
}
/** The page's wait for an import's end: the staged version once the import is idle and the drive prepared (300 s). */
const STAGED_POLL =
  "const end = Date.now() + 300000; for (;;) { const s = await window.api.updatesStatus(); const v = s.drive.kind === 'prepared' && s.drive.staged ? s.drive.staged.version : null; if (s.import.state === 'idle' && v) return { version: v, state: s.import.state }; if (Date.now() > end) return { version: v, state: s.import.state }; await w.sleep(300) }"

/** An update file imported through the import button the screen shows (`open` first: the gate's sheet link). */
async function importUpdate(r: Row, root: Root, app: AppRun, id: UpdateId, opts: { open?: string; file?: string } = {}): Promise<void> {
  const file = opts.file ?? walk.manifest.updates[id].file
  if (opts.open !== undefined) {
    const opened = await page(app).run<string>(`await w.until(() => w.buttons(${JSON.stringify(opts.open)}).length > 0, 'the link', 30000); return w.click(${JSON.stringify(opts.open)})`, 40_000)
    if (!opened.startsWith('clicked')) throw new Error(`the sheet: ${opened}`)
  }
  const t0 = Date.now()
  const clicked = await page(app).run<string>("await w.until(() => w.buttons(w.L.importButton).length > 0, 'the import button', 30000); return w.click(w.L.importButton)", 40_000)
  if (!clicked.startsWith('clicked')) throw new Error(`the import button: ${clicked}`)
  const said = await answerOpenDialog(r.ps, app.mainPid, file, 60_000)
  if (!said.startsWith('closed')) throw new Error(`the update open dialog: ${said}`)
  const staged = await page(app).run<{ version: string | null; state: string }>(STAGED_POLL, 330_000)
  if (staged.version !== VB) throw new Error(`the import of ${id} staged ${String(staged.version)} (${staged.state})`)
  r.run.time(`import ${id} (copy and hash)`, Date.now() - t0, root.leg)
  r.note(`${id} imported and staged`)
}

/** The page helper's restart: press an offer's button, answer the restart dialog. */
interface RestartSaid {
  pressed: string
  dialogButtons?: string[]
  answered?: string
  pressedAt?: number
  /** How long the page waited for the offer's button, and when it found it (epoch ms). */
  waitedMs?: number
  foundAt?: number
  /** The visible buttons, and the page's text (its first 700 characters), when the offer's button never came. */
  visible?: string[]
  text?: string
}
interface Pressed {
  f: Facts
  stop(): void
  at: number
  /** When the old app's main and its stub were seen gone (20 ms polls; null: not seen), for part 5's segments. */
  mainExit?: number | null
  stubExit?: number | null
  /** The dialog's buttons as the page saw them before the confirm (T7.5b: Go back's dialog). */
  dialogButtons?: string[]
}

/** Part 8 (P11b T11.6): an update from vAp (`from`), or by U-F (`uF`: MS's file of three systems). */
interface FactsFrom {
  from?: 'vAp'
  uF?: boolean
}
function facts(root: Root, offset: number, mainPid: number, n: number, snap: ApplyingSnapshot | null, id: UpdateId, startIds: Map<string, bigint | null>, o: FactsFrom = {}): Facts {
  const m = walk.manifest
  const update = o.uF === true && m.uF !== null ? m.uF : m.updates[id]
  const [from, fromSha] = o.from === 'vAp' ? [VAP, m.vAp.sha256] : [VA, m.vA.sha256]
  return { root, offset, from, to: VB, mainPid, n, snap, update, fromSha, toSha: id === 'U-S' ? m.stub.sha256 : m.vB.sha256, startIds, launchers: m.launchers }
}

/** "Restart and update" (or `label`) pressed and confirmed; the app's tree is waited out (the acknowledgement plus its
 *  quit) for `goneMs` (60 s; part 5's large workspace locks for longer). `startIds` defaults to the root's start files'
 *  ids now. `from`, `uF`: part 8's update from vAp, by U-F (`facts`). */
async function pressRestart(r: Row, root: Root, app: AppRun, id: UpdateId, opts: { label?: string; title?: string; n?: number; startIds?: Map<string, bigint | null>; goneMs?: number } & FactsFrom = {}): Promise<Pressed> {
  const offset = r.logCount(root)
  const startIds = opts.startIds ?? r.startFileIds(root)
  // Cap (c): the app makes the lowest free finish-<n>; `n` must be it before the press.
  const n = opts.n ?? 1
  const standing = [1, 2, 3].filter((k) => fs.existsSync(at(root, 'updates', 'applying', `finish-${k}`)))
  expect(standing, `finish-${n} is the lowest free marker before the press`).toEqual([1, 2, 3].filter((k) => k < n))
  const pids = treeOf(app.stubPid, await processes(r.ps)).map((p) => p.pid)
  const t0 = Date.now()
  // F3: only what is written in applying/ from the press on counts (a Continue finds the killed apply's files there).
  const watch = watchApplying(root, t0)
  watchers.add(watch.stop)
  r.pressedAt ??= t0
  const label = opts.label ?? L.restart
  // T7.5b: Go back's dialog is the restart dialog under its own title, its confirm the pressed button's label.
  const call = opts.title === undefined ? `w.restart(${JSON.stringify(label)}, 'confirm')` : `w.restart(${JSON.stringify(label)}, 'confirm', 180000, 30000, ${JSON.stringify(label)}, ${JSON.stringify(opts.title)})`
  // S-16: the confirm can end the app before its answer crosses DevTools; a close after the confirm's final-click
  // signal answers what the page would have.
  const said = await untilQuit(
    r,
    `"${label}"`,
    () => page(app).run<RestartSaid>(`return await ${call}`, 240_000),
    (s, err) => ({ ...(s.data as RestartSaid), answered: `${String((s.data as { answered?: unknown }).answered)} (the page closed after it: ${err.why})` })
  )
  if (said.foundAt !== undefined) {
    // The offer's button after the window (a user sees the offer without its button that long).
    r.run.time(`"${label}" button after the window`, said.foundAt - app.windowAt, root.leg)
    r.note(`"${label}" button found ${said.foundAt - app.windowAt} ms after the window (the press waited ${said.waitedMs ?? 0} ms)`)
  }
  if (said.answered === undefined || !said.answered.startsWith('clicked')) {
    watch.stop()
    throw new Error(`the restart was not confirmed: ${JSON.stringify(said)}`)
  }
  r.note(`pressed "${label}"; the restart dialog's buttons: ${(said.dialogButtons ?? []).join(' | ')}`)
  const pressed = said.pressedAt ?? t0
  // The old app at the hand-off: its stub ends after its main (it removes its per-start app\ folder first, #1043's
  // fix); the apply waits for the stub (record §5.11, spike 1's budget). Polled every 20 ms: each exit to within that.
  let mainExit: number | null = null
  let stubExit: number | null = null
  const goneMs = opts.goneMs ?? 60_000
  const until = Date.now() + goneMs
  while (pids.some(alive) && Date.now() < until) {
    const now = Date.now()
    if (mainExit === null && !alive(app.mainPid)) mainExit = now
    if (stubExit === null && !alive(app.stubPid)) stubExit = now
    await nap(20)
  }
  const now = Date.now()
  mainExit ??= alive(app.mainPid) ? null : now
  stubExit ??= alive(app.stubPid) ? null : now
  app.page?.close()
  app.page = null
  if (pids.some(alive)) {
    watch.stop()
    throw new Error(`the app did not end within ${Math.round(goneMs / 1000)} s of the confirmed restart`)
  }
  r.run.time('press to the app gone', Date.now() - pressed, root.leg)
  if (mainExit !== null && stubExit !== null) {
    r.run.time('the old app at the hand-off: main\u{2019}s exit to its stub\u{2019}s exit', stubExit - mainExit, root.leg)
    r.note(`the old app at the hand-off: main ${app.mainPid} ended ${mainExit - pressed} ms after the press, its stub ${app.stubPid} ${stubExit - mainExit} ms after main (20 ms polls)`)
  }
  if (watch.snap.stale.length > 0) r.note(`applying/ held files from before the press (F3: counted only once made or written again): ${watch.snap.stale.join(', ')}; counted so far: ${watch.snap.names.join(', ')}`)
  return { f: facts(root, offset, app.mainPid, n, watch.snap, id, startIds, { from: opts.from, uF: opts.uF }), stop: watch.stop, at: pressed, mainExit, stubExit, dialogButtons: said.dialogButtons ?? [] }
}

function lines(r: Row, p: Pressed): string[] {
  return r.since(p.f.root, p.f.offset)
}
function timeHandoff(r: Row, p: Pressed): void {
  const started = lines(r, p).find((l) => isLine(l, appWriter, 'handoff-started', `version=${VB} ms=`))
  const ms = started === undefined ? null : /\bms=(\d+)/.exec(started)?.[1]
  if (ms) r.run.time('handoff-started ms=', Number(ms), p.f.root.leg)
}

/** H (B4: first). */
function assertH(r: Row, p: Pressed): void {
  timeHandoff(r, p)
  expect(checkH(p.f, lines(r, p)), 'H').toEqual([])
}

/** The apply's cmd.exe by the Q2 rule (one), within `ms`. */
async function applyCmd(r: Row, ms = 15_000): Promise<number> {
  const until = Date.now() + ms
  for (;;) {
    const cmds = await r.applyCmds()
    if (cmds.length === 1) return cmds[0]!.pid
    if (cmds.length > 1) throw new Error(`${cmds.length} apply cmd.exe match the Q2 rule`)
    if (Date.now() > until) throw new Error('no apply cmd.exe matches the Q2 rule')
    await nap(200)
  }
}

/** Ends the apply's cmd by its id (/T /F) and waits for it to go. */
async function endApply(r: Row, pid: number, why: string): Promise<void> {
  await r.kill(pid, why)
  const until = Date.now() + 30_000
  while (alive(pid) && Date.now() < until) await nap(100)
  expect(alive(pid), 'the apply cmd ended').toBe(false)
  expect(await r.applyCmds(), 'no apply cmd left').toEqual([])
}

/** Waits for the apply's `start` line (or a refusing result), then for applying/ to go; answers T's problems. */
async function waitT(r: Row, p: Pressed, ms = 6 * MIN, t: CheckTOptions = {}): Promise<string[]> {
  const w = applyWriter(VB)
  const line = await r.waitLine(p.f.root, p.f.offset, (l) => isLine(l, w, 'start', `os=win32 version=${VB}`) || (isLine(l, w, 'result') && !l.includes(' code=applied')), ms)
  if (line === null) throw new Error(`no start line of the apply within ${ms} ms`)
  if (!isLine(line, w, 'start')) throw new Error(`the apply ended otherwise: ${line}`)
  const until = Date.now() + 60_000
  while (fs.existsSync(at(p.f.root, 'updates', 'applying')) && Date.now() < until) await nap(200)
  p.stop()
  r.run.time('press to the apply\u{2019}s start line', Date.now() - p.at, p.f.root.leg)
  return checkT(p.f, lines(r, p), t)
}

/** CONF-AP: the apply's vB (from the root, its stub's parent a cmd) to its window and its confirmation. */
async function confAp(r: Row, p: Pressed, applySeen: ReadonlySet<number> = new Set()): Promise<AppRun> {
  const ap = await r.appFrom(p.f.root, exeName(VB), p.at, 'AP')
  r.run.time('press to the vB window', Date.now() - p.at, p.f.root.leg)
  const stub = (await processes(r.ps)).find((x) => x.pid === ap.stubPid)
  if (stub !== undefined && applySeen.size > 0) expect(applySeen.has(stub.parent), 'the AP stub\u{2019}s parent is the apply\u{2019}s cmd').toBe(true)
  r.note(`AP vB stub ${ap.stubPid} parent ${String(stub?.parent)}; apply cmds seen ${[...applySeen].join(', ') || 'none'}`)
  await confirmed(r, p, ap)
  return ap
}
/** F13: "window to confirmed" is the confirmed file's creation time less the window's time (this machine's clock, both),
 *  read without the 1000 ms nap below (that nap only lets the log lines land before CONF's check). At or below 0: the
 *  app confirms at or before its window. CONF reads the root's systems (T11.6 fix 6): on a root that also carries another
 *  system's app (U-F's: TC-E, MS) unconfirmed.txt stays, naming vB (record §5.7), which is noted. */
async function confirmed(r: Row, p: Pressed, app: AppRun): Promise<void> {
  const file = at(p.f.root, 'updates', 'confirmed', `${VB}_win32`)
  const until = Date.now() + 90_000
  while (!fs.existsSync(file) && Date.now() < until) await nap(200)
  let made: number | null = null
  try {
    made = Math.round(fs.statSync(file).birthtimeMs)
  } catch {
    // not made: CONF's check names it
  }
  if (made !== null) {
    r.run.time(`${app.kind} vB window to confirmed (the file\u{2019}s creation time less the window\u{2019}s)`, made - app.windowAt, p.f.root.leg)
    r.note(`${app.kind}: confirmed/${VB}_win32 made ${made - app.windowAt} ms after the window (its creation time; negative: before)`)
  }
  await nap(1000)
  const systems = rootSystemsOf(p.f.root) ?? []
  if (systems.some((s) => s !== 'win32')) r.note(`${app.kind}: the root carries apps of ${systems.join(', ')}: unconfirmed.txt names ${String(unconfirmedVersion(p.f.root))} after Windows confirmed (it stays until each system confirms)`)
  expect(checkConf(p.f, lines(r, p)), `CONF-${app.kind}`).toEqual([])
}
async function confBx(r: Row, p: Pressed, app: AppRun): Promise<void> {
  await confirmed(r, p, app)
  const s = await status(app)
  expect(s.drive.updated?.version, 'CONF-BX: status.drive.updated').toBe(VB)
}

/** The no-console check (review-3 duty): while the apply runs, no visible window is owned by a cmd.exe or conhost.exe
 *  of its tree, and no terminal process starts; the apply's cmd ids seen on the way. */
function watchConsoles(r: Row, since: number): { stop(): Promise<{ consoles: string[]; applyCmds: Set<number> }> } {
  const consoles: string[] = []
  const seen = new Set<number>()
  let going = true
  const loop = (async () => {
    while (going) {
      try {
        const procs = await processes(r.ps)
        const cmds = procs.filter((p) => r.isApplyCmd(p))
        for (const c of cmds) seen.add(c.pid)
        const tree = cmds.flatMap((c) => treeOf(c.pid, procs)).filter((p) => /^(cmd|conhost)\.exe$/i.test(p.name))
        for (const w of await windowsOf(r.ps, tree.map((p) => p.pid))) if (w.visible) consoles.push(`${w.pid} ${w.cls} "${w.title}"`)
        for (const t of procs.filter((p) => /^(WindowsTerminal|OpenConsole)\.exe$/i.test(p.name) && p.created >= since)) consoles.push(`${t.name} ${t.pid} started`)
      } catch (err) {
        consoles.push(`the watch failed: ${String(err)}`)
      }
      await nap(250)
    }
  })()
  return {
    stop: async () => {
      going = false
      await loop
      return { consoles: [...new Set(consoles)], applyCmds: seen }
    }
  }
}

/** The support copy's start-files line after a clean update to vB: each start file found by its entry's root name and
 *  compared (record §5.9 "Start files", CF-90; `start-hilbertraum.sh` carries no `install_as`). */
const START_FILES_SAME = 'Start files: Start HilbertRaum.cmd=same, Start HilbertRaum.command=same, start-hilbertraum.sh=same, READ ME FIRST.txt=same'

/** A support read: the copy pressed in the window, the clipboard read, its text saved before and put back (Q10). `here`:
 *  the notice on screen (the third start mode's), its closed "Details for support" opened by its summary first. */
async function supportRead(r: Row, app: AppRun, where: 'settings' | 'gate' | 'here'): Promise<string> {
  if (where === 'settings') await page(app).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  else if (where === 'gate') await page(app).run("await w.until(() => w.buttons(w.L.gateUpdates).length > 0, 'the gate link', 30000); return w.click(w.L.gateUpdates)", 40_000)
  else {
    const opened = await page(app).run<string>(
      `const s = await w.until(() => [...document.querySelectorAll('details.tech-details > summary')].find((x) => x.textContent === ${JSON.stringify(en['updates.notice.details'])}), 'Details for support', 30000); if (!s.parentElement.open) s.click(); return 'opened'`,
      40_000
    )
    r.note(`support read here: ${opened}`)
  }
  await page(app).run("return await w.until(() => w.buttons(w.L.supportCopy).length > 0, 'the support copy', 30000) && 'ok'", 40_000)
  const text = await r.supportRead(app)
  fs.writeFileSync(join(walk.run.dir, `support-${r.name}-${Date.now()}.txt`), text, { flag: 'wx' })
  return text
}

/** A UI language saved in the settings (and the window's mirror), the window reloaded when it shows another, waited for
 *  in the navigation (through the gate again if the reload shows it). */
async function language(r: Noter, app: AppRun, lang: 'en' | 'de', settingsLabel: string, pass = PASS): Promise<void> {
  const shows = `[...document.querySelectorAll('nav.sidebar .nav-label')].some((x) => x.textContent === ${JSON.stringify(settingsLabel)})`
  await page(app).eval(`localStorage.setItem('hilbertraum.uiLanguage', '${lang}'); window.api.updateSettings({ uiLanguage: '${lang}' }).then(() => 'ok')`, 30_000)
  if (await page(app).eval<boolean>(shows, 10_000)) return
  await page(app).eval("setTimeout(() => location.reload(), 100); 'ok'", 10_000)
  await nap(2500)
  await settle(app)
  const said = await page(app).run<string[]>(`return await w.toShell(${JSON.stringify(pass)})`, 240_000)
  if (said.length > 1) r.note(`gate after the reload: ${said.join(' / ')}`)
  await page(app).run(`return await w.until(() => ${shows}, 'the ${lang} navigation', 30000) && 'ok'`, 40_000)
}

/** Lock now from the shell. */
async function lockNow(app: AppRun): Promise<void> {
  await page(app).run("await w.until(() => w.buttons(w.L.lockNow).length > 0, 'Lock now', 30000); w.click(w.L.lockNow); return await w.until(() => document.querySelector('.gate-card'), 'the unlock card', 60000) && 'ok'", 90_000)
}

/** The text of the window's body. */
const body = (app: AppRun): Promise<string> => page(app).eval<string>('document.body.innerText', 30_000)
/** A body's text for a note: one line, redacted as the walk log is, at most 1,500 characters. */
const bodyNote = (text: string): string => redact(text.replace(/\s+/g, ' ').trim()).slice(0, 1500)
/**
 * A read for text right after a navigation (walk run 4, windows-2025, K5 step 6: Home was read once, before its status
 * read had drawn the notice). The body once it holds every one of `texts`, polled within hangBudgetMs(ms); on a timeout
 * the last body, its text noted, so the assertion after it fails as it did before.
 */
async function bodyHolding(r: Noter, app: AppRun, texts: string[], ms = 10_000): Promise<string> {
  const bound = hangBudgetMs(ms)
  const until = Date.now() + bound
  for (;;) {
    const text = await body(app)
    if (texts.every((t) => text.includes(t))) return text
    if (Date.now() > until) {
      r.note(`the body did not hold ${texts.map((t) => JSON.stringify(t)).join(' and ')} within ${Math.round(bound / 1000)} s; it read: ${bodyNote(text)}`)
      return text
    }
    await nap(250)
  }
}
/**
 * A read that a text is absent, right after a navigation (run 4's fix): the body once the place is drawn (`selector`,
 * within hangBudgetMs(10 s)) and the page's own status read has answered, two frames later. The place's own read went at
 * its mount, before this one, so its answer is in and React has drawn whatever notice it calls for: a notice that was due
 * is in the body, and the read cannot pass only because it came early. The status's `updated` is noted.
 */
async function settledBody(r: Noter, app: AppRun, selector: string, place: string): Promise<string> {
  const bound = hangBudgetMs(10_000)
  const frame = "new Promise((ok) => { const t = setTimeout(ok, 250); requestAnimationFrame(() => { clearTimeout(t); ok() }) })"
  const updated = await page(app).run<string>(
    `await w.until(() => document.querySelector(${JSON.stringify(selector)}), ${JSON.stringify(place)}, ${bound}); const s = await window.api.updatesStatus(); await ${frame}; await ${frame}; return JSON.stringify(s.drive.updated ?? null)`,
    bound + 15_000
  )
  r.note(`${place} drawn and its status read in; the status's updated: ${updated}`)
  return body(app)
}
/** The notices' reference lines on screen: they sit in the closed "Details for support" part (UpdateNotice.tsx
 *  NoticeParts), which innerText skips, so they are read by textContent. */
const references = (app: AppRun): Promise<string> =>
  page(app).eval<string>("[...document.querySelectorAll('details.tech-details p.hint')].map((p) => p.textContent).join('\\n')", 30_000)

/** A free folder for a moved file (inside the run folder, removed at the row's end). */
function aside(r: Row): string {
  const dir = join(walk.run.dir, `aside-${r.name}`)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
function removeAside(r: Row): void {
  const dir = join(walk.run.dir, `aside-${r.name}`)
  if (!fs.existsSync(dir)) return
  checkPlace(join(dir, 'x'), 'delete')
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

/** The root's start-file start, the app it started from `name` followed to its window. */
async function sfApp(r: Row, root: Root, name: string): Promise<{ app: AppRun; code: number | null }> {
  const t0 = Date.now()
  const sf = await r.startFile(root)
  const app = await r.appFrom(root, name, t0, 'SF')
  return { app, code: sf.code }
}

/** A bare start of vA to the shell (create or unlock) with the document, or to the create form. */
async function vaReady(r: Row, root: Root, to: 'shell' | 'create-form', opts: { doc?: boolean; env?: Record<string, string>; exe?: string } = {}): Promise<AppRun> {
  const app = await r.bare(root, opts.exe ?? at(root, exeName(VA)), { env: opts.env })
  await english(app)
  if (to === 'create-form') {
    await toCreateForm(app)
    return app
  }
  await toShell(r, app)
  if (opts.doc !== false) await addDoc(r, app)
  return app
}

/** The root's apps (HilbertRaum-*-portable.exe at its top). */
const rootApps = (root: Root): string[] => fs.readdirSync(root.path).filter((n) => /^HilbertRaum-.*-portable\.exe$/i.test(n))

/** Waits for a log line since `offset`; fails with `what` when none comes. */
async function line(r: Row, root: Root, offset: number, match: (l: string) => boolean, what: string, ms = 60_000): Promise<string> {
  const found = await r.waitLine(root, offset, match, ms)
  if (found === null) throw new Error(`no ${what} line within ${ms} ms; the log since: ${JSON.stringify(r.since(root, offset).slice(-12))}`)
  return found
}

/** The J-state checks again `ms` later, the apply still alive and parked. */
async function stillParked(r: Row, root: Root, pid: number, check: () => string[], ms: number, what: string): Promise<void> {
  const before = r.logCount(root)
  await nap(ms)
  expect(alive(pid), `${what}: the apply is alive ${ms} ms later`).toBe(true)
  expect(check(), `${what} ${ms} ms later`).toEqual([])
  r.note(`${what} still holds ${ms} ms later (${r.logCount(root) - before} new log lines)`)
}

/** No new log line for `ms` (tells a parked step from the mutants' quick ends). */
async function quiet(r: Row, root: Root, ms: number, what: string): Promise<void> {
  const before = r.logCount(root)
  await nap(ms)
  expect(r.since(root, before), `${what}: no new log line for ${ms} ms`).toEqual([])
}

/**
 * #1043's proof (K3, CE-D1's held starts), from Row.watchStarts: every start ran from a per-start folder of its own, and
 * the primary's `app\` kept its full file count (its `7z-out\`'s, which stays beside it while its stub lives) from its
 * window until after every other stub had ended. The primary is the start that took the single-instance lock (`ap`, the
 * app Row.followAny followed; `sw.winner` its stub): the AP's or a held one (P11a walk runs 2 and 3). `nsBefore`: the
 * per-start folders before the AP's start (no start of this watch).
 */
function provePerStart(r: Row, sw: StartsWatch, ap: AppRun, nsBefore: ReadonlySet<string>): void {
  const primary = basename(dirname(ap.unpack))
  const folders = new Map<string, { app: number; z: number; first: number; last: number }>()
  for (const s of sw.samples) {
    for (const [n, f] of Object.entries(s.folders)) {
      if (n !== primary && nsBefore.has(n)) continue
      const known = folders.get(n) ?? { app: -1, z: -1, first: s.at, last: s.at }
      folders.set(n, { app: Math.max(known.app, f.app ?? -1), z: Math.max(known.z, f.z ?? -1), first: known.first, last: s.at })
    }
  }
  const rel = (t: number): string => `${t - ap.windowAt >= 0 ? '+' : ''}${t - ap.windowAt} ms`
  const stubs = [...sw.stubs.entries()].map(([pid, s]) => `${pid}${pid === sw.apStub ? ' (AP)' : ''}${pid === sw.winner ? ' (the lock)' : ''} seen ${rel(s.first)} to ${rel(s.last)}`)
  const mains = [...sw.mains.entries()].map(([pid, m]) => `${pid} in ${m.ns} seen ${rel(m.first)} to ${rel(m.last)}`)
  r.note(`#1043: ${sw.stubs.size} stubs (times from the window): ${stubs.join('; ')}`)
  r.note(`#1043: ${folders.size} per-start folders: ${[...folders.entries()].map(([n, f]) => `${n}${n === primary ? ' (the window\u{2019}s)' : ''} app\\ max ${f.app < 0 ? 'never' : f.app} files, 7z-out\\ max ${f.z < 0 ? 'never' : f.z}, seen ${rel(f.first)} to ${rel(f.last)}`).join('; ')}`)
  r.note(`#1043: ${sw.mains.size} main processes: ${mains.join('; ')}`)
  expect(sw.stubs.size, '#1043: the AP stub and the three held starts\u{2019} stubs').toBe(4)
  expect(sw.stubs.has(sw.winner), '#1043: the start that took the lock is one of them').toBe(true)
  expect(folders.has(primary), '#1043: the window\u{2019}s per-start folder was watched').toBe(true)
  expect(folders.size, '#1043: one per-start folder per start (distinct)').toBe(sw.stubs.size)
  const mainNs = [...sw.mains.values()].map((m) => m.ns)
  expect(mainNs.filter((n) => !folders.has(n)), '#1043: every main runs from a watched per-start folder').toEqual([])
  expect(new Set(mainNs).size, '#1043: no two mains share a per-start folder').toBe(mainNs.length)
  // The primary's app\ from its window on: its full count in every sample, the last one after the other stubs ended.
  const fromWindow = sw.samples.filter((s) => s.at >= ap.windowAt)
  const full = fromWindow[0]?.folders[primary]?.z ?? null
  const counts = fromWindow.map((s) => s.folders[primary]?.app ?? null)
  const last = sw.samples[sw.samples.length - 1]
  const heldEnd = Math.max(...[...sw.stubs.entries()].filter(([pid]) => pid !== sw.winner).map(([, s]) => s.last))
  const known = counts.filter((c): c is number => c !== null)
  r.note(
    `#1043: the window\u{2019}s app\\ files: full ${String(full)} (its 7z-out\\ at the window), at the window ${String(counts[0])}, min ${known.length > 0 ? Math.min(...known) : 'none'} over ${counts.length} samples from the window to ${last === undefined ? '?' : rel(last.at)} (the other stubs last seen ${rel(heldEnd)})`
  )
  expect(full, '#1043: the window\u{2019}s 7z-out\\ count at the window').toBeGreaterThan(0)
  expect(counts.filter((c) => c !== full), '#1043: the window\u{2019}s app\\ keeps its full file count from the window').toEqual([])
  expect(last?.stubs.filter((pid) => pid !== sw.winner), '#1043: the last sample after every other stub ended').toEqual([])
  expect(last !== undefined && last.at > heldEnd && last.at >= ap.windowAt, '#1043: the last sample is after the window and the other stubs').toBe(true)
}

/** A killed stub's per-start folders (made in the walk's TEMP since `since`, not yet named): each one's size into the
 *  log, and onto the row's list CLEAN must empty (K5). */
function leftovers(r: Row, since: number, what: string): void {
  const made = nsFolders(walk.appTemp)
    .map((n) => join(walk.appTemp, n))
    .filter((d) => !r.mustGo.includes(d) && fs.statSync(d).birthtimeMs >= since)
  if (made.length === 0) r.note(`${what}: no per-start folder left (killed before it made one, or removed)`)
  for (const d of made) {
    const { files, bytes } = filesIn(d)
    r.note(`${what}: its per-start folder ${basename(d)} is left with ${bytes} bytes in ${files} files (app\\ ${fs.existsSync(join(d, 'app')) ? filesIn(join(d, 'app')).files : 'absent'}, 7z-out\\ ${fs.existsSync(join(d, '7z-out')) ? filesIn(join(d, '7z-out')).files : 'absent'})`)
    r.mustGo.push(d)
  }
}

/** The R5 control: every named check on a root no apply ever touched must report problems (B12). */
function controlFacts(root: Root, offset: number, startIds: Map<string, bigint | null>): Facts {
  return facts(root, offset, 0, 1, null, 'U-B', startIds)
}

// ---------------------------------------------------------------------------------------------------------------------
// G0: the guards (every part)

async function g0(r: Row): Promise<void> {
  const m = walk.manifest
  // (1) APPDATA must be set; the walk profile is absent (the part's start removed it). The user's own profile is not
  // read at all: the brief forbids opening it (a deviation from rows.md G0 (1), reported).
  const saved = process.env.APPDATA
  try {
    process.env.APPDATA = ''
    expect(() => appData(), 'an empty APPDATA is refused').toThrow(GuardRefusal)
  } finally {
    process.env.APPDATA = saved
  }
  expect(fs.existsSync(walkProfile()), 'the walk profile is absent').toBe(false)
  // (2) the decoys run.
  expect(walk.decoysAlive(), 'the decoys run').toBe(true)
  // (3) each bad case is refused.
  const refusals: string[] = []
  const refused = async (what: string, f: () => unknown): Promise<void> => {
    try {
      await f()
    } catch (err) {
      if (err instanceof GuardRefusal) {
        refusals.push(what)
        r.note(`refused ${what}: ${err.message}`)
        return
      }
      throw err
    }
    throw new Error(`the guard let ${what} through`)
  }
  const nonEmpty = join(walk.run.dir, 'g0-nonempty')
  fs.mkdirSync(nonEmpty)
  fs.writeFileSync(join(nonEmpty, 'x.txt'), 'x')
  try {
    await refused('a non-empty folder as a root', () => checkPlace(nonEmpty, 'new-root'))
  } finally {
    fs.rmSync(nonEmpty, { recursive: true, force: true })
  }
  await refused('a root outside the allowed parents', () => checkPlace(`C:\\hr-walk-outside-${walk.run.id}`, 'new-root'))
  await refused('a temp folder that is no marked run folder', () => checkPlace(join(realTemp(), `hr-walk-unmarked-${walk.run.id}`, 'x'), 'new-root'))
  await refused('D:\\', () => checkPlace('D:\\', 'new-root'))
  await refused('a D: path', () => checkPlace('D:\\HR-P7\\T7.7b\\x', 'delete'))
  await refused('an F: path', () => checkPlace('F:\\HR-P7\\T7.7b\\x', 'new-root'))
  await refused('the run folder itself', () => checkPlace(walk.run.dir, 'delete'))
  const a = join(walk.run.dir, 'g0-a')
  const b = join(walk.run.dir, 'g0-b')
  fs.mkdirSync(a)
  fs.mkdirSync(b)
  const letter = substFree(a)
  try {
    checkSubst(letter, a)
    await refused('a subst letter over another folder', () => checkSubst(letter, b))
  } finally {
    expect(substRemove(letter), 'the G0 letter removed').toBe(true)
    fs.rmSync(a, { recursive: true, force: true })
    fs.rmSync(b, { recursive: true, force: true })
  }
  await refused('a kill of the decoy HilbertRaum.exe', () => r.kill(walk.decoyPid, 'G0 probe'))
  await refused('a kill of the decoy cmd.exe naming .\\apply.cmd', () => r.kill(walk.decoyCmdPid, 'G0 probe'))
  if (walk.part === '3') {
    const stick = process.env[STICK_VARIABLE] ?? ''
    expect(stickParent(stick), 'the stick\u{2019}s walk folder').toBe(stick)
    await refused('a stick path outside its walk folder', () => checkPlace(`${stick.slice(0, 3)}HR-P7\\other\\x`, 'new-root'))
  }
  expect(refusals.length).toBe(walk.part === '3' ? 11 : 10)
  // (3b) P11a T11.8: the Restart Manager guard (every part); part 5's timing folders of another shape or on D:. With
  // part 5's TF folder on F:, the F: probe above still meets the refusal: it lies outside that folder.
  const t118 = refusals.length
  await refused('a Restart Manager query on a path under updates\\applying\\', () => rmHolders(r.ps, [join(walk.run.dir, 'g0', 'updates', 'applying', 'apply.cmd')]))
  if (walk.part === '4') {
    // Part 4: UNC's loopback spelling names this computer's own drive share only; TK's K2 lives in the USB 3 stick's
    // walk folder, never on F:.
    await refused('a loopback spelling of another host', () => uncLocal('\\\\hr-walk-no-such-host\\C$\\hr-walk'))
    await refused('a timing walk folder on D:', () => timingParent('D:\\HR-P11a\\T11.8', 'TE'))
    expect(timingParent(process.env[TIMING_E_VARIABLE] ?? '', 'TE')[0]?.toUpperCase(), `part 4: ${TIMING_E_VARIABLE} names the USB 3 stick, not F:`).not.toBe('F')
  }
  if (walk.part === '5') {
    await refused('a TF walk folder of another shape', () => timingParent('F:\\HR-P7\\T7.7b', 'TF'))
    await refused('a timing walk folder on D:', () => timingParent('D:\\HR-P11a\\T11.8', 'TE'))
  }
  if (walk.part === '6') {
    // Part 6 (C4): every root in the USB 3 stick's walk folder, never on D: or F:.
    await refused('a timing walk folder on D:', () => timingParent('D:\\HR-P11a\\T11.8', 'TE'))
    expect(timingParent(process.env[TIMING_E_VARIABLE] ?? '', 'TE')[0]?.toUpperCase(), `part 6: ${TIMING_E_VARIABLE} names the USB 3 stick, not F:`).not.toBe('F')
    // T11.R L2 (a): whether RM-1a's first try can be the true update, in the log before any row.
    r.note((process.env[OLD_ENGINE_VARIABLE] ?? '') === '' ? `${OLD_ENGINE_VARIABLE} is unset: RM-1a's true update will be NOT WALKED (its tries run the reinstall stand-in)` : `${OLD_ENGINE_VARIABLE} is set: RM-1a's first try is the true update`)
    // P11b T11.6 round 4b-1 (K-O6): the owner's Norton exception the PF rows record (a value neither in nor out stops G0).
    r.note(`K-O6: the owner\u{2019}s Norton exception for the walk\u{2019}s folders: ${avException()} (${AV_EXCEPTION_VARIABLE})`)
  }
  if (walk.part === '7') {
    // Part 7 (C4, brief-impl-3 change 1): the pull stick is never E: and has its shape; read now, it is removable, its
    // disk holds that one partition (T11.R S3-9) and its top level holds nothing else (a refusal here stops the part).
    await refused('the USB 3 stick as the pull stick', () => pullParent('E:\\HR-P11a\\T11.8'))
    await refused('a pull walk folder of another shape', () => pullParent('G:\\HR-P7\\T11.8'))
    const pull = process.env[PULL_VARIABLE] ?? ''
    const drive = pullDrive(pull[0] ?? '?')
    r.note(`the pull stick\u{2019}s drive: ${drive.type || 'type not read'}; ${drive.partitions ?? 'not read'} partition(s) that can hold data on its disk; its top level: ${drive.top.join(', ') || 'empty'}`)
    expect(pullParent(pull, drive), 'the pull stick\u{2019}s walk folder').toBe(pull)
    r.note(`the pull stick\u{2019}s bus: ${busOf((line) => r.note(line), 'G0')}`)
    // T11.R S3-8: the stick's quick-removal policy before any pull (read only), as R2 reads it after RM-1e's pulls.
    await removalPolicy(r, 'G0')
    // P11b T11.6 round 4b-2: K-O6 (the new rows record the owner's Norton exception; a value neither in nor out stops
    // G0) and the kit's probe FL-U and VF start (its sha256 the kit MANIFEST's, else a refusal stops G0).
    r.note(`K-O6: the owner\u{2019}s Norton exception for the walk\u{2019}s folders: ${avException()} (${AV_EXCEPTION_VARIABLE})`)
    const probe = process.env[FAT_PROBE_VARIABLE] ?? ''
    r.note(probe === '' ? `${FAT_PROBE_VARIABLE} is unset: FL-U and VF stop at their probe` : `the kit\u{2019}s probe for FL-U and VF: ${redact(fatProbe(probe))}`)
  }
  if (walk.part === '8') {
    // Part 8 (P11b T11.6, W3): a WSL start only from a copy on C: (E: is never mounted), and a kill of no group but the
    // start's own. Its rows need vAp (round 1's part 0).
    await refused('a WSL start from E:', () => wslPath(`E:\\${P11B_FOLDER}\\x`))
    await refused('a WSL kill of process group 1', () => wslKillArgv(1))
    expect(m.vAp === undefined ? null : basename(m.vAp.exe), 'part 8: the builds hold vAp').toBe(exeName(VAP))
    const stick = process.env[STICK_VARIABLE] ?? ''
    r.note(stick === '' ? `${STICK_VARIABLE} is unset: EP, MS and MS-K (the USB 3 stick\u{2019}s rows) stop at their root` : `EP, MS and MS-K\u{2019}s walk folder: ${stickParent(stick)}`)
    r.note((process.env[MODEL_VARIABLE] ?? '') === '' ? `${MODEL_VARIABLE} is unset: no row starts a model (a runner\u{2019}s four checks only)` : `${MODEL_VARIABLE} is set: EP\u{2019}s model answers, EG\u{2019}s older engine starts to health`)
    // P11b T11.6 round 4b-1 (K-O6): the owner's Norton exception TC-E and TB-E record (a value neither in nor out stops G0).
    r.note(`K-O6: the owner\u{2019}s Norton exception for the walk\u{2019}s folders: ${avException()} (${AV_EXCEPTION_VARIABLE})`)
    // P11b T11.0b (A2): whether MS and MS-K keep the travel stick's roots (Walk.open refused the variable on other parts).
    r.note(
      kitRequested(walk.part)
        ? `${KIT_VARIABLE} is set: MS keeps its root as ${KIT_ROOTS['after-engine'].folder} and MS-K a byte-compared copy of its parked root, made before the WSL resume, as ${KIT_ROOTS.resume.folder}, in ${redact(dirname(kitFolder('resume', walk.run.id)))}, for the travel stick; the walk never deletes them`
        : `${KIT_VARIABLE} is unset: MS and MS-K keep nothing`
    )
  }
  expect(refusals.length - t118, 'the T11.8 probes refused').toBe(({ '4': 3, '5': 3, '6': 2, '7': 3, '8': 3 } as Record<string, number>)[walk.part] ?? 1)
  expect(walk.decoysAlive(), 'the decoys survived the probes').toBe(true)
  // (4) each build is the walk's; (5) distinct builds (vA, vB, the stub and, since P11b T11.6, vAp), unchanged since part 0.
  const builds = [m.vA, m.vB, m.stub, ...(m.vAp === undefined ? [] : [m.vAp])]
  for (const b of builds) {
    expect(asarPackageName(b.asar), 'the asar\u{2019}s package name').toBe(WALK_PACKAGE)
    expect(fileSha(b.exe), 'the build is unchanged since part 0').toBe(b.sha256)
  }
  expect(new Set(builds.map((b) => b.sha256)).size, 'vA, vB, vAp and the stub differ').toBe(builds.length)
  for (const [id, u] of Object.entries(m.updates)) expect(fileSha(u.file), `${id} is unchanged since part 0`).toBe(u.sha256)
  // (6) F8: the builds are HEAD's in what they build and run (read at the part's open; a change elsewhere only logged).
  expect(walk.buildsDrift, 'F8: the builds against HEAD in BUILD_PATHS').toBeNull()
  // (7) HF (P11a T11.8 design §1.1): the host facts, written to host-facts.txt beside the walk log, never failed.
  await hostFacts(r.ps, walk.run, walk.part)
}

// ---------------------------------------------------------------------------------------------------------------------
// The bash side (P11a T11.1b; A1's rows on macOS arm64 and Linux x64; T11.1b design.md): its row runner, its flows and
// the three rows' bodies. The shared flows above (english, toShell, status, docListed, untilQuit) drive the window over
// DevTools as on Windows; the native dialog, the starts, the kills and the checks are update-walk-bash.ts's.

type BashRowName = (typeof bash.BASH_WALK_ROWS)[number]

/** One bash row: the body, then CLEAN whatever happened; a failed CLEAN or W1's failure stops the part. Its result goes
 *  into the run marker, which walk-row-check.mjs reads after the job's last part. */
async function bashRow(name: BashRowName, body: (r: bash.BashRow) => Promise<void>): Promise<void> {
  if (bwalk.stopped !== null) throw new Error(`the part stopped: ${bwalk.stopped}`)
  if (![...(PART_ROWS[bwalk.part] ?? []), ...(bash.BASH_ONLY_ROWS[bwalk.part] ?? [])].includes(name)) throw new Error(`${name} is no row of part ${bwalk.part}`)
  const r = new bash.BashRow(bwalk, name)
  let failure: unknown = null
  try {
    await body(r)
  } catch (err) {
    failure = err
    r.keepFailureEvidence() // T11.1b fix round 3: what the failure left, kept before CLEAN removes the root
  }
  for (const stop of watchers) stop()
  watchers.clear()
  const problems = await r.clean()
  r.run.time(`row ${name}`, Date.now() - r.started)
  if (problems.length > 0) bwalk.stopped = `CLEAN of ${name}: ${problems.join(' | ')}`
  else if (failure !== null && name === 'W1') bwalk.stopped = 'W1 failed: no park row means anything without the main path'
  bwalk.run.recordRow(bwalk.part, name, failure !== null || problems.length > 0 ? 'failed' : 'passed', r.notWalked)
  if (failure !== null) {
    r.run.log(`row ${name} FAILED: ${failure instanceof Error ? (failure.stack ?? failure.message) : String(failure)}`)
    throw failure
  }
  expect(problems, `CLEAN of ${name}`).toEqual([])
}

/** BX vA to the app shell (a workspace made or unlocked), the document added when `doc`. */
async function bashReady(r: bash.BashRow, root: Root, opts: { doc?: boolean; env?: Record<string, string>; stub?: boolean } = {}): Promise<AppRun> {
  const app = await r.bare(root, VA, { env: opts.env, stub: opts.stub })
  await english(app)
  await toShell(r, app)
  if (opts.doc === true) await bashAddDoc(r, app)
  return app
}

/** The walk's document through the native open dialog (System Events or xdotool), imported and listed. */
async function bashAddDoc(r: bash.BashRow, app: AppRun): Promise<void> {
  await page(app).eval("(window.__walkPick = window.api.pickDocuments('files'), 'ok')", 10_000)
  const said = await r.pick(app, docFile(bwalk.run.dir), en['main.dialog.importDocuments'])
  if (!said.startsWith('closed')) throw new Error(`the documents open dialog: ${said}`)
  if (!(await page(app).run<boolean>(DOC_IMPORTED, 180_000))) throw new Error('the document was not listed after its import')
  r.note(`the document was added (${said})`)
}

/** An update file of this system imported through the import button the screen shows and the native open dialog. */
async function bashImport(r: bash.BashRow, root: Root, app: AppRun, id: bash.BashUpdateId): Promise<void> {
  const file = bwalk.manifest().updates[id].file
  const t0 = Date.now()
  const clicked = await page(app).run<string>("await w.until(() => w.buttons(w.L.importButton).length > 0, 'the import button', 30000); return w.click(w.L.importButton)", 40_000)
  if (!clicked.startsWith('clicked')) throw new Error(`the import button: ${clicked}`)
  const said = await r.pick(app, file, en['main.dialog.importUpdate'])
  if (!said.startsWith('closed')) throw new Error(`the update open dialog: ${said}`)
  const staged = await page(app).run<{ version: string | null; state: string }>(STAGED_POLL, 330_000)
  if (staged.version !== VB) throw new Error(`the import of ${id} staged ${String(staged.version)} (${staged.state})`)
  r.run.time(`import ${id} (the dialog, the copy and the hash)`, Date.now() - t0, root.leg)
  r.note(`${id} imported and staged (${said})`)
}

interface BashPressed {
  f: bash.BashFacts
  stop(): void
  at: number
}

/** "Restart and update" (or T7.5b's `label` under the dialog `title`: "Go back to version {n}") pressed and confirmed over
 *  DevTools; the app's tree waited out (bounded), the press timed. `from: 'vAp'`: part 8's update from vAp (P11b T11.6). */
async function bashPress(r: bash.BashRow, root: Root, app: AppRun, id: bash.BashUpdateId, opts: { label?: string; title?: string; from?: 'vAp' } = {}): Promise<BashPressed> {
  const m = bwalk.manifest()
  const offset = r.logCount(root)
  const startInodes = bash.startInodes(root)
  const tree = bash.treeOf(app.mainPid)
  const t0 = Date.now()
  const watch = watchApplying(root, t0)
  watchers.add(watch.stop)
  const label = opts.label ?? L.restart
  const call = opts.title === undefined ? `w.restart(${JSON.stringify(label)}, 'confirm')` : `w.restart(${JSON.stringify(label)}, 'confirm', 180000, 30000, ${JSON.stringify(label)}, ${JSON.stringify(opts.title)})`
  const said = await untilQuit(
    r,
    `"${label}"`,
    () => page(app).run<RestartSaid>(`return await ${call}`, 240_000),
    (s, err) => ({ ...(s.data as RestartSaid), answered: `${String((s.data as { answered?: unknown }).answered)} (the page closed after it: ${err.why})` })
  )
  if (said.answered === undefined || !said.answered.startsWith('clicked')) {
    watch.stop()
    throw new Error(`the restart was not confirmed: ${JSON.stringify(said)}`)
  }
  r.note(`pressed "${label}"; the dialog\u{2019}s buttons: ${(said.dialogButtons ?? []).join(' | ')}`)
  const pressed = said.pressedAt ?? t0
  // T11.1b review S2-1: a short wait, so hangBudgetMs stays; the message names the bound in force (45 s on CI).
  const gone = hangBudgetMs(60_000)
  const until = Date.now() + gone
  while (tree.some(bash.alivePid) && Date.now() < until) await nap(50)
  app.page?.close()
  app.page = null
  if (tree.some(bash.alivePid)) {
    watch.stop()
    throw new Error(`the app did not end within ${Math.round(gone / 1000)} s of the confirmed restart`)
  }
  r.run.time('press to the app gone', Date.now() - pressed, root.leg)
  const ap = opts.from === 'vAp'
  const f: bash.BashFacts = { root, os: r.os, offset, mainPid: app.mainPid, snap: watch.snap, update: m.updates[id], fromSha: ap ? m.vAp.sha256 : m.vA.sha256, toSha: id === 'U-S' ? m.stub.sha256 : m.vB.sha256, startInodes, launchers: m.launchers, ...(ap ? { from: VAP } : {}) }
  return { f, stop: watch.stop, at: pressed }
}

/** Waits for the apply's `start` line (or a refusing result), then for applying/ to go; answers T's problems. */
async function bashWaitT(r: bash.BashRow, p: BashPressed, ms = 6 * MIN): Promise<string[]> {
  const w = applyWriter(VB)
  const found = await r.waitLine(p.f.root, p.f.offset, (l) => bash.osLine(r.os, l, w, 'start', `os=${r.os} version=${VB}`) || (bash.osLine(r.os, l, w, 'result') && !l.includes(' code=applied')), ms, `the apply\u{2019}s start (or a refusing result)`)
  if (!bash.osLine(r.os, found, w, 'start')) throw new Error(`the apply ended otherwise: ${found}`)
  const until = Date.now() + hangBudgetMs(60_000)
  while (fs.existsSync(at(p.f.root, 'updates', 'applying')) && Date.now() < until) await nap(200)
  p.stop()
  r.run.time('press to the apply\u{2019}s start line', Date.now() - p.at, p.f.root.leg)
  return bash.checkT(p.f, r.since(p.f.root, p.f.offset))
}

/** CONF-AP: the vB the apply started (macOS: through the start file it opens) to its window and its confirmation. The
 *  confirmation's files are polled until CONF holds (bounded), no fixed wait; the start file's counter lines noted. */
async function bashConfAp(r: bash.BashRow, p: BashPressed): Promise<AppRun> {
  const ap = await r.ap(p.f.root, VB, 5 * MIN)
  r.run.time('press to the vB window', Date.now() - p.at, p.f.root.leg)
  await r.waitLine(p.f.root, p.f.offset, (l) => bash.osLine(r.os, l, appWriter, 'confirmed', `version=${VB}`), 90_000, `confirmed version=${VB}`)
  const until = Date.now() + hangBudgetMs(30_000)
  let problems = bash.checkConf(p.f, r.since(p.f.root, p.f.offset))
  while (problems.length > 0 && Date.now() < until) {
    await nap(250)
    problems = bash.checkConf(p.f, r.since(p.f.root, p.f.offset))
  }
  const counters = r.since(p.f.root, p.f.offset).filter((l) => /^r1-launcher \S+ counter/.test(l))
  r.note(`the start file\u{2019}s counter lines since the press (macOS: the apply opens it; spike 3): ${counters.join(' / ') || 'none'}`)
  expect(problems, 'CONF-AP').toEqual([])
  return ap
}

/** B-2 holds for `ms`, sampled: the apply alive and one stub parked all along, then the mid-state again. */
async function bashStillParked(r: bash.BashRow, pid: number, check: () => string[], ms: number): Promise<void> {
  const until = Date.now() + ms
  let samples = 0
  while (Date.now() < until) {
    expect(bash.alivePid(pid), 'B-2: the apply stays alive').toBe(true)
    expect(r.stubs().length, 'B-2: one stub stays parked').toBe(1)
    samples++
    await nap(500)
  }
  expect(check(), `B-2 ${ms} ms later`).toEqual([])
  r.note(`B-2 still holds ${ms} ms later (${samples} samples)`)
}

/** W1 on macOS and Linux: the build's first start, the import, "Not now", the good path, vB on the data vA made. */
async function bashW1(r: bash.BashRow): Promise<void> {
  const m = bwalk.manifest()
  const root = r.root()
  // CF-82: the root app is vA's bytes, whose app.asar is named @hilbertraum/desktop-walk (the walk profile's name).
  expect(fileSha(at(root, bash.appName(r.os, VA))), 'CF-82: the root app is vA').toBe(m.vA.sha256)
  expect(asarPackageName(m.vA.asar), 'CF-82: vA\u{2019}s package name').toBe(WALK_PACKAGE)
  r.step(1)
  // 2 SF vA: the start file as a user runs it (macOS: it unpacks the zip to its cache first).
  const sf = await r.sf(root, VA)
  r.note(`SF vA: main ${sf.mainPid}, its window ${sf.windowMs} ms after the start`)
  await r.quit(sf)
  r.step(2)
  // 3 BX vA: a workspace, the document, Settings, Updates, U-B staged.
  const va = await bashReady(r, root, { doc: true })
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await bashImport(r, root, va, 'U-B')
  r.step(3)
  // 4 "Restart and update", then "Not now": one handoff-aborted line (the ready line), no applying/, the offer stays.
  const offset4 = r.logCount(root)
  const notNow = await page(va).run<RestartSaid>("return await w.restart(w.L.restart, 'notNow')", 240_000)
  expect(notNow.answered, 'Not now pressed').toMatch(/^clicked/)
  expect([...(notNow.dialogButtons ?? [])].sort(), 'the restart dialog\u{2019}s two buttons').toEqual([L.notNow, L.restart].sort())
  await page(va).run("return await w.until(() => !w.restartDialog(), 'the dialog gone', 20000) && 'ok'", 30_000)
  const aborted = await r.waitLine(root, offset4, (l) => bash.osLine(r.os, l, appWriter, 'handoff-aborted', `version=${VB}`), 20_000, 'handoff-aborted')
  expect(r.since(root, offset4).filter((l) => new RegExp(`^r1-app ${r.os} handoff-`).test(l)), 'Not now: one hand-off line, handoff-aborted').toEqual([aborted])
  expect(fs.existsSync(at(root, 'updates', 'applying')), 'Not now: no applying/').toBe(false)
  expect((await status(va)).drive.offer?.kind, 'Not now: the offer stays').toBe('ready')
  r.step(4)
  // 5 "Restart and update", confirmed: H first.
  const p = await bashPress(r, root, va, 'U-B')
  expect(bash.checkH(p.f, r.since(root, p.f.offset)), 'H').toEqual([])
  r.step(5)
  // 6 T and CONF-AP; Linux: the vB the apply started names no part of vA's AppImage (CE-5, the dropped APPIMAGE). Its
  // main's environment, or (T11.1b fix round 4: run 7's read as nothing) its AppImage runtime's, the one the apply's exec
  // handed on.
  expect(await bashWaitT(r, p), 'T').toEqual([])
  const ap = await bashConfAp(r, p)
  if (r.os === 'linux') {
    const env = r.startEnvironment(root, VB, ap.mainPid)
    r.note(`CE-5: the AP vB ${env.whose}: ${env.entries.filter((e) => /^(APPIMAGE|APPDIR|OWD|ARGV0)=/.test(e)).join(' ') || 'none of APPIMAGE, APPDIR, OWD, ARGV0'}`)
    expect(env.entries.length, `CE-5: the environment of the AP vB (${env.whose}) was read`).toBeGreaterThan(0)
    expect(env.entries.filter((e) => e.includes(bash.appName('linux', VA))), 'CE-5: no variable of the AP vB names vA\u{2019}s AppImage').toEqual([])
  }
  r.step(6)
  // 7 BX vB: unlock, the document vA added.
  await r.quit(ap)
  const vb = await r.bare(root, VB)
  await english(vb)
  await toShell(r, vb)
  expect(await docListed(vb), 'vB lists the document vA added').toBe(true)
  await r.quit(vb)
  r.step(7)
}

/** K1 on macOS and Linux: the apply parked at B-2 (the in-move) by the mv stub, killed, recovered by the start file. */
async function bashK1(r: bash.BashRow): Promise<void> {
  const root = r.root()
  await r.quit(await r.sf(root, VA))
  // BX vA hands its PATH (the stub first) to the apply; POSIXLY_CORRECT and BASHOPTS are what the apply must shed (CE-5).
  const va = await bashReady(r, root, { stub: true, env: { POSIXLY_CORRECT: '1', BASHOPTS: 'failglob' } })
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await bashImport(r, root, va, 'U-B')
  r.step(1)
  r.arm()
  const p = await bashPress(r, root, va, 'U-B')
  expect(bash.checkH(p.f, r.since(root, p.f.offset)), 'H').toEqual([])
  const parked = await r.parked(3 * MIN)
  r.note(`the stub: ${parked}`)
  expect(parked, 'parked at the staged app\u{2019}s in-move').toContain(`/updates/staging/${VB}/files/${bash.appName(r.os, VB)}`)
  r.step(2)
  const apply = r.applyPid(root)
  if (apply === null) throw new Error('no apply process owns the lock while the stub is parked')
  expect(bash.checkB2(p.f, r.since(root, p.f.offset)), 'B-2').toEqual([])
  await bashStillParked(r, apply.pid, () => bash.checkB2(p.f, r.since(root, p.f.offset)), 5000)
  r.step(3)
  // 4 the apply killed by its pid; the stub ends by itself (its parent died) without moving; B-2 holds again.
  await r.killApply(root)
  expect(r.applyPid(root), 'the apply ended').toBeNull()
  expect(r.stubs(), 'the stub ended with it').toEqual([])
  expect(bash.checkB2(p.f, r.since(root, p.f.offset)), 'B-2 after the kill').toEqual([])
  r.disarm()
  r.step(4)
  // 5 recovery: the start file (rule 1) hands over to `apply.sh resume` and exits 0; T; CONF-AP.
  const sf = r.startFile(root)
  expect(await r.ended(sf, 60_000, 'the resume start'), 'rule 1: the start file exits 0').toBe(0)
  expect(await bashWaitT(r, p), 'T after the resume').toEqual([])
  const ap = await bashConfAp(r, p)
  r.step(5)
  // 6 BX vB unlocks the workspace vA made.
  await r.quit(ap)
  const vb = await r.bare(root, VB)
  await english(vb)
  await toShell(r, vb)
  await r.quit(vb)
  r.step(6)
}

/** F-E on macOS and Linux: the stub applied, then the start file's counted starts until its fallback restores vA. */
async function bashFE(r: bash.BashRow): Promise<void> {
  const m = bwalk.manifest()
  const root = r.root()
  await r.quit(await r.sf(root, VA))
  const va = await bashReady(r, root)
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await bashImport(r, root, va, 'U-S')
  const p = await bashPress(r, root, va, 'U-S')
  expect(bash.checkH(p.f, r.since(root, p.f.offset)), 'H').toEqual([])
  expect(await bashWaitT(r, p), 'T (the stub at the root)').toEqual([])
  r.step(1)
  // 2 the counted starts (record 5.6): n=1, 2, 3, the fallback at the third. Linux: the apply's exec of the stub is no
  // counted start. macOS: the apply opens the start file, whose count (spike 3's open question) is read, not assumed.
  const v = VB.replace(/\./g, '\\.')
  const counterLine = new RegExp(`^r1-launcher ${r.os} counter(-\\S+)? `)
  const nOf = (l: string): number | null => {
    const hit = new RegExp(`^r1-launcher ${r.os} counter n=(\\d+) version=${v}( |$)`).exec(l)
    return hit === null ? null : Number(hit[1])
  }
  const isFallback = (l: string): boolean => new RegExp(`^r1-launcher ${r.os} counter-fallback version=${v}( |$)`).test(l)
  const ns: number[] = []
  if (r.os === 'darwin') {
    let byApply: string | null = null
    try {
      byApply = await r.waitLine(root, p.f.offset, (l) => counterLine.test(l), 2 * MIN, 'a counter line of the apply\u{2019}s start')
    } catch {
      byApply = null
    }
    r.note(`the apply\u{2019}s open of the start file: ${byApply ?? 'no counter line within 2 min'}`)
    const n = byApply === null ? null : nOf(byApply)
    if (byApply !== null) expect(n, `the apply\u{2019}s start: ${byApply}`).not.toBeNull()
    if (n !== null) ns.push(n)
  } else expect(r.since(root, p.f.offset).filter((l) => counterLine.test(l)), 'the apply\u{2019}s exec is no counted start').toEqual([])
  while (!ns.includes(3) && ns.length < 3) {
    const offset = r.logCount(root)
    const child = r.startFile(root)
    const counted = await r.waitLine(root, offset, (l) => counterLine.test(l), 2 * MIN, `a counter line of start ${ns.length + 1}`)
    const n = nOf(counted)
    expect(n, `start ${ns.length + 1}: ${counted}`).not.toBeNull()
    ns.push(n!)
    if (n === 3) await r.waitLine(root, offset, isFallback, 60_000, 'counter-fallback')
    else r.note(`counter n=${n}: the start file and the stub ended (${String(await r.ended(child, 2 * MIN, `the start of n=${n}`))})`)
    expect(r.since(root, offset).filter((l) => counterLine.test(l)), `counter n=${n}: no other counter line`).toEqual(n === 3 ? [counted, r.since(root, offset).find(isFallback)] : [counted])
  }
  expect(ns, 'the counted starts').toEqual([1, 2, 3])
  expect(lastResultLines(root).some((l) => l.startsWith(`fallback ${VB} `)), 'the fallback line').toBe(true)
  // 3 the fallback's start runs vA (its window); vA back at the root, the stub in updates/previous/.
  const restored = await r.ap(root, VA, 3 * MIN, 'RS')
  expect(fileSha(at(root, bash.appName(r.os, VA))), 'vA back at the root').toBe(m.vA.sha256)
  expect(fileSha(at(root, 'updates', 'previous', bash.appName(r.os, VB))), 'the stub in updates/previous/').toBe(m.stub.sha256)
  await r.quit(restored)
  r.step(3)
  // 4 BX vA: the fallback's notice.
  const va2 = await r.bare(root, VA)
  await english(va2)
  expect((await status(va2)).drive.outcome?.code, 'the gate\u{2019}s notice').toMatch(/^UPD-FALLBACK/)
  await r.quit(va2)
  r.step(4)
}

/** H1 on macOS and Linux (T8.3, brief-step2 "H1-bash"): the hook after the confirmation of vB's first start, which the
 *  apply starts through this system's own start file on macOS and by its own exec on Linux; its four lines in order
 *  (`starts=1`: this system's start file), the facts file, the content set, the added files and the record; a second
 *  start of vB writes no hook line (the part is done). */
async function bashH1(r: bash.BashRow): Promise<void> {
  const m = bwalk.manifest()
  const root = r.root()
  // CF-82, before the first start-file start (bashW1's).
  expect(fileSha(at(root, bash.appName(r.os, VA))), 'CF-82: the root app is vA').toBe(m.vA.sha256)
  expect(asarPackageName(m.vA.asar), 'CF-82: vA\u{2019}s package name').toBe(WALK_PACKAGE)
  await r.quit(await r.sf(root, VA))
  const va = await bashReady(r, root)
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await bashImport(r, root, va, 'U-B')
  // 1 the mid-state: none of the hook's files on the root (the half that fails with no hook).
  expect(hookOutputs(root), 'before the press: none of the hook\u{2019}s files').toEqual([])
  r.step(1)
  // 2 the update; vB's first start (the AP); the hook's end waited for (bounded), so the quit never cuts it.
  const p = await bashPress(r, root, va, 'U-B')
  expect(bash.checkH(p.f, r.since(root, p.f.offset)), 'H').toEqual([])
  expect(await bashWaitT(r, p), 'T').toEqual([])
  const ap = await bashConfAp(r, p)
  await r.waitLine(root, p.f.offset, (l) => bash.osLine(r.os, l, appWriter, 'release-written'), 120_000, 'the hook\u{2019}s release-written')
  expectHook(r.since(root, p.f.offset), r.os, firstHook(r.os), 'vB\u{2019}s first start')
  expectFirstHookFiles(root, m.commit, 'vB\u{2019}s first start')
  r.step(2)
  // 3 a second start of vB: the record names vB, so the per-drive part is done and no hook line is written (tr09).
  await r.quit(ap)
  const off3 = r.logCount(root)
  const vb = await r.bare(root, VB)
  await english(vb)
  expect((await status(vb)).drive.appDamaged ?? null, 'the second start: nothing damaged').toBeNull()
  await nap(3000)
  expect(hookLinesOf(r.since(root, off3), r.os), 'the second start: no hook line').toEqual([])
  await r.quit(vb)
  r.step(3)
}

/** The app skills' ids the bundle carries: each `app-skills/<folder>/SKILL.md`'s `id:` in this checkout (electron-builder.yml
 *  ships that folder as `<resources>/app-skills`). */
function bundledSkillIds(): string[] {
  const dir = join(REPO_ROOT, 'app-skills')
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => /^id:\s*(\S+)\s*$/m.exec(fs.readFileSync(join(dir, e.name, 'SKILL.md'), 'utf8'))?.[1] ?? `<no id in ${e.name}>`)
    .sort()
}

/**
 * H4-mac (T8.3; T8.1's packaged check (4), on the macOS job): the app skills come from `<resources>/app-skills` and the
 * drive's own `app-skills/` is never read. The drive holds a changed copy of one app skill (another title) and a skill
 * the bundle lacks; after the unlock, the app-source skills are the bundle's by id, that skill shows the bundle's title,
 * and the drive's extra skill is listed nowhere. Check (4)'s other half (a macOS Kit whose bundle has no `app-skills`
 * lists none) needs the signed app changed and is not walked here: its unit rows stand (T8.1).
 */
async function bashH4mac(r: bash.BashRow): Promise<void> {
  const m = bwalk.manifest()
  const root = r.root()
  const bundled = bundledSkillIds()
  const invoice = fs.readFileSync(join(REPO_ROOT, 'app-skills', 'invoice', 'SKILL.md'), 'utf8')
  const title = /^title:\s*(.+?)\s*$/m.exec(invoice)?.[1]
  if (title === undefined) throw new Error('app-skills/invoice/SKILL.md names no title')
  const driveTitle = 'The drive copy of the invoice skill (H4-mac)'
  fs.mkdirSync(at(root, 'app-skills', 'invoice'), { recursive: true })
  fs.writeFileSync(at(root, 'app-skills', 'invoice', 'SKILL.md'), invoice.replace(/^title:.*$/m, `title: ${driveTitle}`), { flag: 'wx' })
  fs.mkdirSync(at(root, 'app-skills', 'hr-walk-drive-skill'))
  fs.writeFileSync(at(root, 'app-skills', 'hr-walk-drive-skill', 'SKILL.md'), invoice.replace(/^id:.*$/m, 'id: hr-walk-drive-skill').replace(/^title:.*$/m, 'title: A skill only the drive holds (H4-mac)'), { flag: 'wx' })
  expect(fileSha(at(root, bash.appName(r.os, VA))), 'CF-82: the root app is vA').toBe(m.vA.sha256)
  expect(asarPackageName(m.vA.asar), 'CF-82: vA\u{2019}s package name').toBe(WALK_PACKAGE)
  await r.quit(await r.sf(root, VA))
  r.step(1)
  const va = await bashReady(r, root)
  const skills = await page(va).run<Array<{ id: string; title: string; source: string; unavailable: boolean }>>(
    'return (await window.api.listSkills()).map((s) => ({ id: s.id, title: s.title, source: s.source, unavailable: s.unavailable }))',
    60_000
  )
  r.note(`the skills: ${JSON.stringify(skills)}`)
  const app = skills.filter((s) => s.source === 'app' && !s.unavailable)
  expect(app.map((s) => s.id).sort(), '(4) the app skills are the bundle\u{2019}s').toEqual(bundled)
  expect(app.find((s) => s.id === 'invoice')?.title, '(4) the invoice skill is the bundle\u{2019}s, not the drive\u{2019}s copy').toBe(title)
  expect(skills.filter((s) => s.id === 'hr-walk-drive-skill'), '(4) the drive\u{2019}s app-skills are never read').toEqual([])
  await r.quit(va)
  r.step(2)
}

// ---------------------------------------------------------------------------------------------------------------------
// T8.3: the post-update hook (docs/app-updates.md §6.9, §6.10; app-update P8 T8.3 step 2, walk-rows.md). A walk root
// holds none of what the hook writes (`hookOutputs`), so every H row reads that first (the half that fails with no hook),
// then the hook's lines after the confirmation and what it wrote. Each row waits for the hook's last line (bounded)
// before it quits the app that runs it: the record lets a quit cut the hook (the next start finishes it), and these rows
// check one run whole.

/** One hook line as `hookLinesOf` gives it (untimed). */
const hookLine = (os: string, event: string, fields: string): string => `${appWriter} ${os} ${event} version=${VB} ${fields}`
/** The hook's lines on vB's first start on a plain walk root (§6.9): one app and its start file, nothing damaged; the
 *  five drive files added (ADDED_ON_A_WALK_ROOT), none saved; the record written. */
const firstHook = (os: string): string[] => [
  hookLine(os, 'reverified', 'apps=1 starts=1 damaged=0 envelope=verified'),
  hookLine(os, 'content-saved', `saved=0 added=${ADDED_ON_A_WALK_ROOT.length} facts=written result=saved`),
  hookLine(os, 'reconciled', `written=${ADDED_ON_A_WALK_ROOT.length} removed=0 kept=0 failed=0 chat=unchanged`),
  hookLine(os, 'release-written', `seen=${VB} by=hook result=written`)
]

/** The hook's lines among `since` (a start's log lines), untimed and in order, against `want`; where the start
 *  confirmed, every hook line after the `confirmed` line (§6.9 "The trigger"). */
function expectHook(since: readonly string[], os: string, want: readonly string[], what: string): void {
  expect(hookLinesOf(since, os), `${what}: the hook\u{2019}s lines, in order`).toEqual(want)
  const confirmedAt = since.findIndex((l) => l.startsWith(`${appWriter} ${os} confirmed version=${VB}`))
  const first = since.findIndex((l) => HOOK_EVENTS.some((e) => l.startsWith(`${appWriter} ${os} ${e} `)))
  if (confirmedAt >= 0 && first >= 0) expect(first, `${what}: the hook\u{2019}s first line after the confirmation`).toBeGreaterThan(confirmedAt)
}

/** What vB's first start leaves on a plain walk root (§6.9 (2b), (2c), (6); §6.10): the facts file of one line, the
 *  content set (nothing saved, the added paths), the added files as the bundle carries them (the builds' commit), the
 *  record naming vB. */
function expectFirstHookFiles(root: Root, commit: string, what: string): void {
  const facts = at(root, 'updates', 'after-update.txt')
  expect(fs.readFileSync(facts).toString('latin1'), `${what}: after-update.txt (ASCII, LF, one LF at its end)`).toBe(`version ${VB}\n`)
  expect(fs.existsSync(`${facts}.tmp`), `${what}: no after-update.txt.tmp left`).toBe(false)
  const content = at(root, 'updates', 'previous', 'content')
  expect(fs.readFileSync(join(content, 'saved.txt')).toString('latin1'), `${what}: saved.txt`).toBe(`version ${VB}\n`)
  expect(fs.readFileSync(join(content, 'added.txt')).toString('latin1'), `${what}: added.txt, in code-unit order`).toBe(ADDED_ON_A_WALK_ROOT.map(([p]) => `${p}\n`).join(''))
  expect(filesIn(join(content, 'files')).files, `${what}: nothing saved`).toBe(0)
  expect(fs.existsSync(at(root, 'updates', 'previous', 'content.new')), `${what}: no content.new left`).toBe(false)
  for (const [drive, source] of ADDED_ON_A_WALK_ROOT) expect(fileSha(at(root, ...drive.split('/'))), `${what}: ${drive} is the bundle\u{2019}s`).toBe(sha256(committedBytes(commit, source)))
  const record = JSON.parse(fs.readFileSync(at(root, 'config', 'drive-release.json'), 'utf8')) as Record<string, unknown>
  expect(record.app_version, `${what}: the record\u{2019}s app_version`).toBe(VB)
  expect(record.highest_version_seen, `${what}: the record\u{2019}s highest_version_seen`).toBe(VB)
  expect(Object.keys(record).at(-1), `${what}: highest_version_seen last`).toBe('highest_version_seen')
}

/** The hook's last line since `offset` (`release-written`, or `reconciled` where (6) is held), within `ms`. */
const hookEnd = (r: Row, root: Root, offset: number, last: 'release-written' | 'reconciled' = 'release-written', ms = 90_000): Promise<string> =>
  line(r, root, offset, (l) => isLine(l, appWriter, last), `the hook\u{2019}s ${last}`, ms)

/** vA to a workspace (no document), U-B imported in Settings → Updates and staged. CF-82 first: the apply starts vB
 *  with no profile switch, so both builds' app.asar must be named @hilbertraum/desktop-walk. */
async function hookReady(r: Row, root: Root): Promise<AppRun> {
  const m = walk.manifest
  expect(fileSha(at(root, exeName(VA))), 'CF-82: the root exe is vA').toBe(m.vA.sha256)
  for (const b of [m.vA, m.vB]) expect(asarPackageName(b.asar), `CF-82: ${basename(b.exe)}\u{2019}s package name`).toBe(WALK_PACKAGE)
  const va = await vaReady(r, root, 'shell', { doc: false })
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await importUpdate(r, root, va, 'U-B')
  return va
}

/** "Restart and update": H, T, CONF-AP, then the AP's hook waited out to its `release-written` line. */
async function hookRun(r: Row, root: Root, va: AppRun): Promise<{ p: Pressed; ap: AppRun }> {
  const p = await pressRestart(r, root, va, 'U-B')
  assertH(r, p)
  expect(await waitT(r, p), 'T').toEqual([])
  const ap = await confAp(r, p)
  await hookEnd(r, root, p.f.offset)
  return { p, ap }
}

/** The text of the notice slot's banners that hold `text` (their closed parts too: textContent), or ''. */
const bannerText = (app: AppRun, text: string): Promise<string> =>
  page(app).eval<string>(`[...document.querySelectorAll('.banner')].map((b) => b.textContent).filter((t) => t.includes(${JSON.stringify(text)})).join('\\n')`, 30_000)

/** H1 (T8.3): the hook on a real update, on a root as the walk makes it. */
async function h1(r: Row): Promise<void> {
  const m = walk.manifest
  const root = r.root('A')
  const va = await hookReady(r, root)
  // 1 the mid-state: none of the hook's files on the root (the half that fails with no hook).
  expect(hookOutputs(root), 'before the press: none of the hook\u{2019}s files').toEqual([])
  r.step(1)
  // 2 the update and vB's first start: the hook's lines after the confirmation, in order; what it wrote.
  const { p, ap } = await hookRun(r, root, va)
  expectHook(lines(r, p), 'win32', firstHook('win32'), 'vB\u{2019}s first start')
  expectFirstHookFiles(root, m.commit, 'vB\u{2019}s first start')
  r.step(2)
  // 3 a second start of vB: the record names vB, so the per-drive part is done: no hook line at all (tr09).
  await r.quit(ap)
  const off3 = r.logCount(root)
  const vb = await r.bare(root, at(root, exeName(VB)))
  await english(vb)
  expect((await status(vb)).drive.appDamaged ?? null, 'the second start: nothing damaged').toBeNull()
  await nap(3000)
  expect(hookLinesOf(r.since(root, off3), 'win32'), 'the second start: no hook line').toEqual([])
  await r.quit(vb)
  r.step(3)
}

/** H2 (a)'s earlier release: its `docs/user-guide.md` is listed in the owned-hash table and is not the shipped one. */
const OLDER_TAG = 'v0.1.65'
/** H2 (c)'s manifest: a bundled chat manifest whose owned file the row takes off the drive. */
const OWN_MANIFEST = ['model-manifests', 'chat', 'qwen3.5-0.8b-q6.yaml'] as const
const manifestId = (text: string): string => {
  const id = /^id:\s*(\S+)\s*$/m.exec(text)?.[1]
  if (id === undefined) throw new Error('a manifest without an id line')
  return id
}

/**
 * H2 (T8.3; §6.3, §6.10): the reconcile on a drive with (a) an owned file at an earlier release's bytes the table lists
 * (`git show` of OLDER_TAG, local only; GitHub's shallow checkout holds no tag, so there (a) is named not walked), (b) a
 * file of an owned path with the user's own bytes, (c) a user manifest whose id the bundle ships, the owned file of that
 * id taken off the drive (so the user's file is that id's only holder: `shadowed`). After vB's first start: (a) is vB's
 * and its old bytes are in the content set; (b) and (c) are as the user left them; the owned file of (c) is back.
 */
async function h2(r: Row): Promise<void> {
  const m = walk.manifest
  const root = r.root('A')
  const guide = 'docs/user-guide.md'
  let older: Buffer | null = null
  if (hasRevision(OLDER_TAG)) {
    older = committedBytes(OLDER_TAG, guide)
    const listed = ownedHashLines(m.commit, guide).filter((l) => l.sha256 === sha256(older!))
    if (listed.length === 0 || listed.some((l) => l.shipped)) throw new Error(`STOP: ${OLDER_TAG}\u{2019}s ${guide} (sha256 ${sha256(older)}) is no earlier bytes the table lists: ${JSON.stringify(listed)}`)
    fs.mkdirSync(at(root, 'docs'), { recursive: true })
    fs.writeFileSync(at(root, 'docs', 'user-guide.md'), older, { flag: 'wx' })
    r.note(`(a) ${guide} at ${OLDER_TAG}\u{2019}s bytes, listed for ${listed.map((l) => l.version).join(', ')}`)
  } else if (process.env.GITHUB_ACTIONS === 'true') {
    r.note(`(a) NOT WALKED: this checkout holds no ${OLDER_TAG} (a shallow clone), so no earlier release\u{2019}s ${guide}; (b) and (c) walk`)
  } else throw new Error(`(a) needs ${OLDER_TAG} in this checkout (git show, local only)`)
  const userBytes = Buffer.from('My own notes on troubleshooting (H2 (b)).\n', 'latin1')
  fs.mkdirSync(at(root, 'docs'), { recursive: true })
  fs.writeFileSync(at(root, 'docs', 'troubleshooting.md'), userBytes, { flag: 'wx' })
  const ownedBytes = fs.readFileSync(at(root, ...OWN_MANIFEST))
  const id = manifestId(ownedBytes.toString('utf8'))
  fs.unlinkSync(at(root, ...OWN_MANIFEST))
  const own = Buffer.concat([Buffer.from("# The user's own copy (H2 (c)).\n", 'latin1'), ownedBytes])
  fs.writeFileSync(at(root, 'model-manifests', 'chat', 'hr-walk-own.yaml'), own, { flag: 'wx' })
  r.step(1)
  const va = await hookReady(r, root)
  // 2 the mid-state: (a) to (c) as put, and nothing else of the hook's on the root.
  expect(hookOutputs(root), 'before the press: only docs/ (a and b) of the hook\u{2019}s files').toEqual(['docs'])
  expect(fs.existsSync(at(root, ...OWN_MANIFEST)), 'before the press: the owned manifest is off the drive').toBe(false)
  r.step(2)
  // 3 vB's first start: (a) replaced and saved, (b) kept, (c) shadowed and its owned file added back.
  const { p, ap } = await hookRun(r, root, va)
  const added = [...ADDED_ON_A_WALK_ROOT.map(([path]) => path).filter((path) => path !== 'docs/troubleshooting.md' && (older === null || path !== guide)), OWN_MANIFEST.join('/')].sort()
  expectHook(lines(r, p), 'win32', [
    hookLine('win32', 'reverified', 'apps=1 starts=1 damaged=0 envelope=verified'),
    hookLine('win32', 'content-saved', `saved=${older === null ? 0 : 1} added=${added.length} facts=written result=saved`),
    hookLine('win32', 'reconciled', `written=${added.length + (older === null ? 0 : 1)} removed=0 kept=1 failed=0 chat=refreshed`),
    hookLine('win32', 'release-written', `seen=${VB} by=hook result=written`)
  ], 'vB\u{2019}s first start')
  const content = at(root, 'updates', 'previous', 'content')
  expect(fs.readFileSync(join(content, 'added.txt')).toString('latin1'), 'added.txt').toBe(added.map((path) => `${path}\n`).join(''))
  expect(fs.readFileSync(at(root, 'updates', 'after-update.txt')).toString('latin1'), '(c) after-update.txt: shadowed').toBe(`version ${VB}\nshadowed ${id}\n`)
  expect(fileSha(at(root, 'docs', 'user-guide.md')), '(a) the guide is vB\u{2019}s').toBe(sha256(committedBytes(m.commit, guide)))
  expect(filesIn(join(content, 'files')).files, 'the content set: (a) alone').toBe(older === null ? 0 : 1)
  if (older !== null) expect(fileSha(join(content, 'files', 'docs', 'user-guide.md')), '(a) its old bytes saved').toBe(sha256(older))
  expect(fs.readFileSync(at(root, 'docs', 'troubleshooting.md')).equals(userBytes), '(b) the user\u{2019}s file kept').toBe(true)
  expect(fs.readFileSync(at(root, 'model-manifests', 'chat', 'hr-walk-own.yaml')).equals(own), '(c) the user\u{2019}s manifest kept').toBe(true)
  expect(fileSha(at(root, ...OWN_MANIFEST)), '(c) the owned manifest added back').toBe(sha256(committedBytes(m.commit, OWN_MANIFEST.join('/'))))
  await r.quit(ap)
  r.step(3)
}

/**
 * H3 (T8.3; §6.9 "The re-verification (2a)"): `UPD-APP-DAMAGED`. After the update, the record removed (so the per-drive
 * part runs again) and a folder at `Start HilbertRaum.cmd`: a bare start of vB finds the damage, skips (2b) (saved.txt
 * names vB), keeps the folder in (2c) and holds (6); the notice shows on Home and in Settings → Updates (its help and
 * the support copy in its closed parts), never on the unlock card; its ✕ closes it for the run and writes nothing. Then
 * the repair: a third start finds nothing, writes the record and shows no notice.
 */
async function h3(r: Row): Promise<void> {
  const root = r.root('A')
  const va = await hookReady(r, root)
  expect(hookOutputs(root), 'before the press: none of the hook\u{2019}s files').toEqual([])
  const { p, ap } = await hookRun(r, root, va)
  expectHook(lines(r, p), 'win32', firstHook('win32'), 'vB\u{2019}s first start')
  await r.quit(ap)
  r.step(1)
  // 2 the damage.
  const factsFile = at(root, 'updates', 'after-update.txt')
  const facts = fs.readFileSync(factsFile)
  const factsWritten = fs.statSync(factsFile).mtimeMs
  const startFile = 'Start HilbertRaum.cmd'
  fs.unlinkSync(at(root, 'config', 'drive-release.json'))
  fs.renameSync(join(root.dir, startFile), join(aside(r), startFile))
  fs.mkdirSync(join(root.dir, startFile))
  r.step(2)
  // 3 a bare start of vB: (2a) finds the damage; the notice's places.
  const text = en['updates.outcome.appDamaged.text'].replace('{systems}', 'Windows')
  const reference = en['updates.notice.reference'].replace('{code}', 'UPD-APP-DAMAGED')
  const off3 = r.logCount(root)
  const vb = await r.bare(root, at(root, exeName(VB)))
  await english(vb)
  await hookEnd(r, root, off3, 'reconciled')
  const damaged = await status(vb)
  expect(damaged.drive.appDamaged, 'status: the damaged system').toEqual({ systems: ['win32'] })
  // T7.5b step 2: since "Go back" (§6.10) it is offered here (vA in previous/, vB confirmed, (2b) ended), so the help is
  // the two steps (§6.9 "The re-verification (2a)": `.help` while "Go back" is offered, else `.helpNoGoBack`).
  expect(await goBackOf(vb), 'status: "Go back" offered (T7.5b)').toEqual({ version: VA })
  expect(await settledBody(r, vb, '.gate-card', 'the unlock card'), 'the unlock card shows no app-damaged notice').not.toContain(text)
  await toShell(r, vb)
  await page(vb).run('return await w.home()', 30_000)
  expect(await bodyHolding(r, vb, [text]), 'Home shows the notice').toContain(text)
  const parts = await bannerText(vb, text)
  r.note(`Home's notice: ${bodyNote(parts)}`)
  const twoSteps = en['updates.outcome.appDamaged.help'].replace('{version}', VA).replace('{runningVersion}', VB).split('{address}')[0]!
  expect(parts, 'its help ("Go back" offered: the two steps; T7.5b)').toContain(twoSteps)
  expect(parts, 'its support copy').toContain(L.supportCopy)
  expect(parts, 'its reference').toContain(reference)
  await page(vb).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  expect(await bodyHolding(r, vb, [text]), 'Settings \u{2192} Updates shows the notice').toContain(text)
  expect(r.since(root, off3).filter((l) => isLine(l, appWriter, 'notice', 'code=UPD-APP-DAMAGED')).length, 'one notice line').toBe(1)
  // ✕: closed for the run (Home too), nothing written.
  const offX = r.logCount(root)
  const lastResult = lastResultLines(root).join('\n')
  const closed = await page(vb).run<string>(
    `const b = [...document.querySelectorAll('.banner')].find((x) => x.textContent.includes(${JSON.stringify(text)})); const x = b && b.querySelector('.banner-dismiss'); if (!x) return 'no dismiss'; x.click(); return 'clicked'`,
    30_000
  )
  expect(closed, 'the notice\u{2019}s \u{2715}').toBe('clicked')
  expect(await settledBody(r, vb, '.settings-tabs, nav.sidebar', 'Settings \u{2192} Updates'), '\u{2715} hides it').not.toContain(text)
  await page(vb).run('return await w.home()', 30_000)
  expect(await settledBody(r, vb, 'nav.sidebar button.brand.active', 'Home'), 'closed for the run: not on Home').not.toContain(text)
  expect(r.since(root, offX).filter((l) => l.includes('UPD-APP-DAMAGED')), '\u{2715}: no line').toEqual([])
  expect(lastResultLines(root).join('\n'), '\u{2715}: last-result.txt unchanged').toBe(lastResult)
  // Read last, seconds after the reconcile: no content-saved (2b skipped), no release-written (6 held).
  expectHook(r.since(root, off3), 'win32', [
    hookLine('win32', 'reverified', 'apps=1 starts=1 damaged=1 envelope=verified'),
    hookLine('win32', 'reconciled', 'written=0 removed=0 kept=1 failed=0 chat=unchanged')
  ], 'the damaged start')
  expect(fs.existsSync(at(root, 'config', 'drive-release.json')), '(6) held: no record').toBe(false)
  expect(fs.readFileSync(factsFile).equals(facts) && fs.statSync(factsFile).mtimeMs === factsWritten, '(2b) skipped: after-update.txt as it was').toBe(true)
  await r.quit(vb)
  r.step(3)
  // 4 the repair: the folder gone, the start file back; a third start finds nothing and writes the record.
  fs.rmdirSync(join(root.dir, startFile))
  fs.renameSync(join(aside(r), startFile), join(root.dir, startFile))
  removeAside(r)
  const off4 = r.logCount(root)
  const vb3 = await r.bare(root, at(root, exeName(VB)))
  await english(vb3)
  await hookEnd(r, root, off4)
  expectHook(r.since(root, off4), 'win32', [
    hookLine('win32', 'reverified', 'apps=1 starts=1 damaged=0 envelope=verified'),
    hookLine('win32', 'reconciled', 'written=0 removed=0 kept=0 failed=0 chat=unchanged'),
    hookLine('win32', 'release-written', `seen=${VB} by=hook result=written`)
  ], 'the repaired start')
  expect((await status(vb3)).drive.appDamaged ?? null, 'the repaired start: nothing damaged').toBeNull()
  await toShell(r, vb3)
  await page(vb3).run('return await w.home()', 30_000)
  expect(await settledBody(r, vb3, 'nav.sidebar button.brand.active', 'Home'), 'the repaired start: no notice').not.toContain(text)
  await r.quit(vb3)
  r.step(4)
}

/** The ids `listModels` answers (lazy: no weights hashed). */
const modelIds = (app: AppRun): Promise<string[]> => page(app).run<string[]>('return (await window.api.listModels(true)).map((x) => x.id)', 120_000)
/** The app log's last lines as Diagnostics' copy reads them (`getLogTail`, redacted). */
const logTail = (app: AppRun): Promise<string[]> => page(app).run<string[]>('return await window.api.getLogTail()', 30_000)

/**
 * H4 (T8.3; T8.1's packaged checks (1) to (3) and (5), F-28): on a vA root, before any update (the reader is the same
 * code in vA and vB). (1) A bundled manifest taken off the drive's mirror is still listed: the list is the bundle's;
 * (2) a bare start (no start file, so no HILBERTRAUM_MANIFESTS_DIR: `isDriveApp`'s overlay) lists a manifest only the
 * drive holds; (3) a drive manifest of a bundled id is listed once, with no error; (5) with the drive's
 * `model-manifests` a file, the bundle alone is listed and app.log holds exactly one warning, its cause only.
 */
async function h4(r: Row): Promise<void> {
  const root = r.root('A')
  const goneRel = ['model-manifests', 'embeddings', 'multilingual-e5-small-q8.yaml']
  const goneId = manifestId(fs.readFileSync(at(root, ...goneRel), 'utf8'))
  fs.unlinkSync(at(root, ...goneRel))
  const base = fs.readFileSync(at(root, ...OWN_MANIFEST), 'utf8')
  const bothId = manifestId(base)
  const driveOnly = 'hr-walk-drive-only'
  fs.writeFileSync(at(root, 'model-manifests', 'chat', 'hr-walk-drive-only.yaml'), base.replace(/^id:.*$/m, `id: ${driveOnly}`), { flag: 'wx' })
  fs.writeFileSync(at(root, 'model-manifests', 'chat', 'hr-walk-own.yaml'), `# The user's own copy (H4 (3)).\n${base}`, { flag: 'wx' })
  expect(walk.appEnv().HILBERTRAUM_MANIFESTS_DIR, '(2) a bare start names no manifests folder').toBeUndefined()
  r.step(1)
  const va = await vaReady(r, root, 'shell', { doc: false })
  const ids = await modelIds(va)
  r.note(`(1) to (3): ${ids.length} models listed`)
  expect(ids.filter((x) => x === goneId).length, '(1) the bundle\u{2019}s manifest is listed once, off the drive').toBe(1)
  expect(ids.filter((x) => x === driveOnly).length, '(2) the drive\u{2019}s own manifest is listed once').toBe(1)
  expect(ids.filter((x) => x === bothId).length, '(3) an id in both folders is listed once').toBe(1)
  const tail1 = await logTail(va)
  expect(tail1.filter((l) => /Invalid model manifests skipped|duplicate id|hr-walk-own/.test(l)), '(3) no error for it').toEqual([])
  await r.quit(va)
  r.step(2)
  // (5) the drive's model-manifests a file: the overlay cannot be used.
  fs.renameSync(join(root.dir, 'model-manifests'), join(aside(r), 'model-manifests'))
  fs.writeFileSync(join(root.dir, 'model-manifests'), 'not a folder\n', { flag: 'wx' })
  const va2 = await r.bare(root, at(root, exeName(VA)))
  await english(va2)
  await toShell(r, va2)
  const first = await modelIds(va2)
  const second = await modelIds(va2)
  expect(first, '(5) the bundle alone, the same at each read').toEqual(second)
  expect(first.includes(goneId) && first.includes(bothId) && !first.includes(driveOnly), '(5) the bundle\u{2019}s ids, not the drive\u{2019}s').toBe(true)
  const warns = (await logTail(va2)).filter((l) => l.includes('the drive overlay cannot be used'))
  r.note(`(5) the overlay warnings: ${JSON.stringify(warns)}`)
  expect(warns.length, '(5) exactly one warning').toBe(1)
  expect(warns[0], '(5) a warning').toMatch(/ \[WARN\] /)
  const meta = JSON.parse(/ (\{.*\})$/.exec(warns[0]!)?.[1] ?? 'null') as Record<string, unknown> | null
  expect(Object.keys(meta ?? {}), '(5) its cause only').toEqual(['cause'])
  expect(String(meta?.cause), '(5) a code, no path').toMatch(/^(E[A-Z]+|other)$/)
  await r.quit(va2)
  fs.unlinkSync(join(root.dir, 'model-manifests'))
  fs.renameSync(join(aside(r), 'model-manifests'), join(root.dir, 'model-manifests'))
  removeAside(r)
  r.step(3)
}

/**
 * H5-E (T8.3; §6.9 on a slow medium): the hook on the USB 3 stick (exFAT) after the main path's update. Each event's
 * time is read twice: its line's t= (the app's clock, to the second) and the first moment the walk saw the line (the
 * log polled every 100 ms). The unlock is pressed by UI Automation in the window the apply started (no DevTools there)
 * as soon as that window offers the field, and Home's "updated" notice is read the same way, so the times say whether
 * the unlock answered while (2a) still ran. The walk's update files carry only the Windows app, so the three-app root
 * of walk-rows.md is not measured here.
 */
async function h5e(r: Row): Promise<void> {
  const m = walk.manifest
  const t0 = Date.now()
  const root = r.root('E')
  r.run.time('stick root made', Date.now() - t0, 'E')
  const va = await hookReady(r, root)
  await page(va).run('return await w.home()', 30_000)
  expect(hookOutputs(root), 'before the press: none of the hook\u{2019}s files').toEqual([])
  r.step(1)
  // 2 the press; the log watched from here (first-seen moments of the confirmation and the hook's four lines).
  const watched = ['confirmed', ...HOOK_EVENTS]
  const seen = new Map<string, { at: number; line: string }>()
  let read = r.logCount(root)
  let going = true
  const stopWatch = (): void => {
    going = false
  }
  watchers.add(stopWatch)
  const loop = (async () => {
    while (going) {
      const fresh = r.since(root, read)
      read += fresh.length
      const at0 = Date.now()
      for (const l of fresh) for (const e of watched) if (!seen.has(e) && isLine(l, appWriter, e)) seen.set(e, { at: at0, line: l })
      await nap(100)
    }
  })()
  const p = await pressRestart(r, root, va, 'U-B')
  const t = settled(waitT(r, p))
  const ap = await r.appFrom(root, exeName(VB), p.at, 'AP')
  // 3 the unlock pressed as soon as the field is there, then Home's notice (UI Automation, the AP's own window).
  const until = Date.now() + testBudgetMs(3 * MIN)
  let said: string
  for (;;) {
    said = await uiaUnlock(r.ps, ap.mainPid, PASS)
    if (!/^no-(field|button)$/.test(said) || Date.now() > until) break
    await nap(100)
  }
  const pressedAt = Date.now()
  r.note(`the unlock by UI Automation: ${said}`)
  expect(said, 'the unlock pressed').toBe('pressed')
  const homeAt = await uiaShown(r, ap.mainPid, `${L.updatedLead}${VB}`, GATE_MS)
  expect(homeAt, 'Home\u{2019}s "updated" notice read').not.toBeNull()
  assertH(r, p)
  expect(unwrap(await t), 'T').toEqual([])
  await confirmed(r, p, ap)
  await hookEnd(r, root, p.f.offset, 'release-written', testBudgetMs(5 * MIN))
  await nap(300)
  stopWatch()
  await loop
  watchers.delete(stopWatch)
  expectHook(lines(r, p), 'win32', firstHook('win32'), 'vB\u{2019}s first start on the stick')
  expectFirstHookFiles(root, m.commit, 'vB\u{2019}s first start on the stick')
  r.step(3)
  // 4 the times: t= against the confirmation's t=, and the walk's own moments against the press.
  const tConfirmed = lineTime(seen.get('confirmed')?.line ?? '')
  const rows: string[] = []
  const from = (ms: number | null | undefined): number | null => (ms === null || ms === undefined ? null : ms - p.at)
  for (const e of watched) {
    const s = seen.get(e)
    const tLine = s === undefined ? null : lineTime(s.line)
    const tDelta = tLine === null || tConfirmed === null ? null : Math.round((tLine - tConfirmed) / 1000)
    rows.push(`${e}: t=+${tDelta === null ? '?' : tDelta} s after confirmed; seen ${from(s?.at) ?? '?'} ms after the press`)
    if (s !== undefined) r.run.time(`H5-E press to ${e} seen`, s.at - p.at, 'E')
  }
  r.run.time('H5-E press to the vB window', ap.windowAt - p.at, 'E')
  r.run.time('H5-E press to the unlock pressed', pressedAt - p.at, 'E')
  r.run.time('H5-E press to Home\u{2019}s notice', homeAt! - p.at, 'E')
  const reverifiedAt = seen.get('reverified')?.at ?? null
  const answered =
    reverifiedAt === null ? 'not measured (no reverified line seen)'
    : pressedAt >= reverifiedAt ? 'not measured: (2a) had ended before the unlock was pressed'
    : homeAt! < reverifiedAt ? 'yes: Home showed before (2a)\u{2019}s line'
    : 'no: Home showed after (2a)\u{2019}s line'
  r.note(`the hook's times: ${rows.join(' | ')}; vB window ${ap.windowAt - p.at} ms, unlock pressed ${pressedAt - p.at} ms, Home ${homeAt! - p.at} ms after the press; the unlock answered while (2a) ran: ${answered}`)
  await r.quit(ap)
  r.step(4)
}

// ---------------------------------------------------------------------------------------------------------------------
// T7.5b: "Go back to version {n}" (docs/app-updates.md §6.10, §8.5, §5.8; plan W-80 (a) to (c), W-22; app-update P8
// T7.5b step 2, walk-rows.md). GB1 updates vA to vB on a walk root, works under vB, then presses vB's "Go back to version
// vA" in Settings → Updates and follows the apply in reverse to vA's start. Before the press it reads the offer and the
// hook's files (the half that fails with no update); after it, what only Go back's code writes: its three app lines
// before the hand-off's, handoff.txt's `mode back` and `to`, the record's app_version vA, the five added drive files
// removed, the apply's `went-back`. The dialog's confirm answers `quitting` through the bridge, which the walk cannot
// read (contextBridge freezes window.api): its witnesses are the `go-back` line (logged right before that answer), the
// page that closes after the final-click signal and the app's tree that ends (S-16).

/** A `{version}` message of the catalog filled as the app's `t` fills it (shared/i18n interpolate). */
const filled = (template: string, version: string): string => template.split('{version}').join(version)
/** The card's button and the dialog's confirm, and the dialog's title, for vA (part 8's EG: for vAp). */
const goBackButton = (to = VA): string => filled(L.goBackButton, to)
const goBackTitle = (to = VA): string => filled(L.goBackTitle, to)

/** The app's lines of Go back's quit (§6.10 "The order"), untimed, `ms=` emptied: the go-back line, the record, the
 *  content set put back (five added files removed, nothing saved; GB2: its own counts), then the hand-off's two. */
const goBackAppLines = (os: string, restore: { restored: number; removed: number } = { restored: 0, removed: ADDED_ON_A_WALK_ROOT.length }): string[] => [
  `${appWriter} ${os} go-back version=${VB} to=${VA}`,
  `${appWriter} ${os} release-written version=${VA} seen=${VB} by=go-back result=written`,
  `${appWriter} ${os} content-restored version=${VA} restored=${restore.restored} removed=${restore.removed} kept=0 failed=0`,
  `${appWriter} ${os} handoff-spawned version=${VB}`,
  `${appWriter} ${os} handoff-started version=${VB} ms=`
]
/** Those events among `since`, in log order (a refusal, an abort or a second line of one shows as a difference). */
const goBackLinesOf = (since: readonly string[], os: string): string[] =>
  since
    .filter((l) => new RegExp(`^${appWriter} ${os} (go-back|release-written|content-restored|handoff-\\S+) `).test(l))
    .map((l) => untimed(l).replace(/ ms=\d+$/, ' ms='))
/** The apply's lines in reverse on a root of one system's artifact (golden journal-states/apply.json `back-app`; its
 *  writer the hand-off's version, vB), `waited`'s count emptied: golden `{wait0}`, `attempts=<n>` from apply.cmd and
 *  `s=<n>` from apply.sh (journal-states/schema.md; CI walk run 50541965332 read `waited s=1` on Linux and macOS). */
const backApplyLines = (os: string, to = VA): string[] => {
  const w = `${applyWriter(VB)} ${os}`
  return [
    `${w} started by=app`,
    `${w} waited ${os === 'win32' ? 'attempts' : 's'}=`,
    `${w} journal mode=back to=${to}`,
    `${w} moved os=${os} dir=out version=${VB}`,
    `${w} moved os=${os} dir=in version=${to}`,
    `${w} launchers replaced=0 deferred=0 unsaved=0`,
    `${w} result code=went-back`,
    `${w} start os=${os} version=${to}`
  ]
}
/** The apply's lines among `since`, each without its trailing time (the scripts' own ` d="<local date and time>"`, or
 *  ` t=`), `waited`'s count emptied (debug run 1: apply.cmd ends each line with `d="19.12.2026 22:03:50,56"`). */
const backApplyLinesOf = (since: readonly string[], os: string): string[] =>
  since
    .filter((l) => l.startsWith(`${applyWriter(VB)} ${os} `))
    .map((l) => untimed(l).replace(/ d="[^"]*"$/, '').replace(/ waited (attempts|s)=\d+.*$/, ' waited $1='))

/** handoff.txt of a `back` hand-off (§5.3 and §6.10): pid, version, budget, os, boot, then `mode back` and `to vA`, each
 *  once, in that order; answers its problems. */
function backHandoffProblems(snap: ApplyingSnapshot | null, mainPid: number, os: string): string[] {
  if (snap === null || snap.handoff === null) return ['handoff.txt was never seen in updates/applying']
  const p: string[] = []
  const keys = snap.handoff.split(/\r?\n/).filter((l) => l !== '').map((l) => l.split(/[ \t]/)[0])
  if (keys.join(' ') !== 'pid version budget os boot mode to') p.push(`handoff.txt's keys are ${keys.join(' ')}`)
  const kv = keyValues(snap.handoff)
  const want: Record<string, string> = { pid: String(mainPid), version: VB, budget: '30', os, mode: 'back', to: VA }
  for (const [k, v] of Object.entries(want)) if (kv.get(k) !== v) p.push(`handoff.txt ${k} is ${String(kv.get(k))}, not ${v}`)
  if (!/^\d+$/.test(kv.get('boot') ?? '')) p.push(`handoff.txt boot is ${String(kv.get('boot'))}`)
  return p
}

/** What Go back leaves on a root (§6.10, §8.5; golden `back-app`'s `after`), its problems: the record names vA and keeps
 *  vB as the highest seen; the five drive files the hook added are gone and so is saved.txt; the last result is
 *  `went-back vB <token>`; applying/, the confirmation and its counter are gone, applied/<vB>.json stays. */
function backRootProblems(root: Root, os: string, o: { to?: string; kept?: readonly string[] } = {}): string[] {
  const p: string[] = []
  try {
    const record = JSON.parse(fs.readFileSync(at(root, 'config', 'drive-release.json'), 'utf8')) as Record<string, unknown>
    if (record.app_version !== (o.to ?? VA)) p.push(`the record's app_version is ${String(record.app_version)}`)
    if (record.highest_version_seen !== VB) p.push(`the record's highest_version_seen is ${String(record.highest_version_seen)}`)
    if (Object.keys(record).at(-1) !== 'highest_version_seen') p.push(`the record's last key is ${String(Object.keys(record).at(-1))}`)
  } catch (err) {
    p.push(`the record: ${String(err)}`)
  }
  // GB2: the paths the update saved or kept (the guide put back, the user's file) stay; every other added one goes.
  for (const [path] of ADDED_ON_A_WALK_ROOT) if (!(o.kept ?? []).includes(path) && fs.existsSync(at(root, ...path.split('/')))) p.push(`${path} is still there`)
  if (fs.existsSync(at(root, 'updates', 'previous', 'content', 'saved.txt'))) p.push('content/saved.txt is still there')
  const last = lastResultLines(root).pop() ?? null
  if (last === null || !/^went-back \S+ [0-9A-Za-z]+( |$)/.test(last) || last.split(/\s+/)[1] !== VB) p.push(`the last result is ${String(last)}`)
  for (const rel of [['applying'], ['confirmed', `${VB}_${os}`], ['unconfirmed.txt'], ['launch-count.txt']]) if (fs.existsSync(at(root, 'updates', ...rel))) p.push(`updates/${rel.join('/')} is still there`)
  if (!fs.existsSync(at(root, 'updates', 'applied', `${VB}.json`))) p.push(`updates/applied/${VB}.json is gone`)
  return p
}

/** GB1's user skill (W-80 (b)): a drop-in in `user-skills/`, written before vA's first start (DS19: it installs
 *  disabled; the row enables it). */
const GB_SKILL = 'hr-walk-gb'
const GB_SKILL_MD = `---\nid: ${GB_SKILL}\ntitle: Walk go-back skill\ndescription: A user skill the walk drops in before an update and reads back after Go back.\nversion: 1.0.0\n---\nAnswer as the go-back skill of the update walk (app-update T7.5b).\n`
/** W-80 (a): the drive's own files Go back keeps byte for byte (policy with its admin keys, the drive's settings, the
 *  workspace's pointer, the support month), and the skill's SKILL.md (b). */
const GB_KEPT = [
  ['config', 'policy.json'],
  ['config', 'drive.json'],
  ['config', 'workspace.json'],
  ['config', 'kit-support.txt'],
  ['user-skills', GB_SKILL, 'SKILL.md']
] as const
const keptShas = (root: Root): Record<string, string> => Object.fromEntries(GB_KEPT.map((rel) => [rel.join('/'), fileSha(at(root, ...rel)) ?? 'absent']))

interface SkillSeen {
  installId: string
  id: string
  source: string
  enabled: boolean
  unavailable?: boolean
}
/** The skill list's entries of GB_SKILL (listSkills reconciles the drive's folders at its first read after the unlock). */
const gbSkills = (app: AppRun): Promise<SkillSeen[]> =>
  page(app).run<SkillSeen[]>(
    `return (await window.api.listSkills()).filter((s) => s.id === ${JSON.stringify(GB_SKILL)}).map((s) => ({ installId: s.installId, id: s.id, source: s.source, enabled: s.enabled, unavailable: s.unavailable }))`,
    60_000
  )

/** W-80 (c): the conversation made under vB and its message, read back by id. */
interface GbChat {
  id: string
  title: string
  text: string
}
const chatSeen = (app: AppRun, chat: GbChat): Promise<{ found: boolean; title: string | null; text: boolean }> =>
  page(app).run(
    `const c = (await window.api.listConversations()).find((x) => x.id === ${JSON.stringify(chat.id)}); if (!c) return { found: false, title: null, text: false }; const ms = await window.api.listMessages(c.id); return { found: true, title: c.title, text: ms.some((m) => m.role === 'user' && m.content === ${JSON.stringify(chat.text)}) }`,
    60_000
  )

/** vB's Settings → Updates, the "Previous version" card's text once its button shows. */
async function goBackCard(app: AppRun, to = VA): Promise<string> {
  await page(app).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  return page(app).run<string>(
    `const label = ${JSON.stringify(goBackButton(to))}; await w.until(() => w.outside(label).length > 0, 'the Go back button', 60000); const b = w.outside(label)[0]; return ((b.closest('section') || b.parentElement || b).textContent || '').replace(/\\s+/g, ' ').trim()`,
    70_000
  )
}

/** GB1 (Windows): an update, work under vB, "Go back to version vA" through the window, vA again with vB's data. */
async function gb1(r: Row): Promise<void> {
  const m = walk.manifest
  const root = r.root('A')
  // 0 the root as a user's drive before vA's first start: the policy with its admin keys (the mock runtime's leniency, no
  // `updates` key: Go back is not managed), a far support month, the user skill.
  fs.writeFileSync(at(root, 'config', 'policy.json'), MOCK_POLICY)
  fs.writeFileSync(at(root, 'config', 'kit-support.txt'), '2031-06\n', { flag: 'wx' })
  fs.mkdirSync(at(root, 'user-skills', GB_SKILL), { recursive: true })
  fs.writeFileSync(at(root, 'user-skills', GB_SKILL, 'SKILL.md'), GB_SKILL_MD, { flag: 'wx' })
  // 1 vA: the workspace, the drop-in listed disabled (DS19) and enabled, the kept files' bytes, U-B imported.
  const va = await hookReady(r, root)
  const dropped = await gbSkills(va)
  expect(dropped.map((s) => [s.source, s.enabled]), '(b) the drop-in under vA: one user skill, installed disabled (DS19)').toEqual([['user', false]])
  const enabled = await page(va).run<SkillSeen>(`const s = await window.api.enableSkill(${JSON.stringify(dropped[0]!.installId)}); return { installId: s.installId, id: s.id, source: s.source, enabled: s.enabled }`, 60_000)
  expect(enabled.enabled, '(b) the user skill enabled under vA').toBe(true)
  const kept = keptShas(root)
  expect(Object.values(kept).filter((v) => v === 'absent'), '(a) every kept file there before the update').toEqual([])
  r.note(`the kept files before the update: ${JSON.stringify(kept)}`)
  expect(hookOutputs(root), 'before the update: none of the hook\u{2019}s files').toEqual([])
  r.step(1)
  // 2 the update and vB's first start, the hook waited out (its lines and files as H1's).
  const { p: up, ap } = await hookRun(r, root, va)
  expectHook(lines(r, up), 'win32', firstHook('win32'), 'vB\u{2019}s first start')
  expectFirstHookFiles(root, m.commit, 'vB\u{2019}s first start')
  await r.quit(ap)
  r.step(2)
  // 3 vB again (a bare start): the mid-state Go back starts from (the offer once the hook passed; the data as kept),
  // then the user's work under vB: a conversation with one message through the mock runtime.
  const vb = await r.bare(root, at(root, exeName(VB)))
  await english(vb)
  await toShell(r, vb)
  expect(await goBackOf(vb), '(2b) status.drive.goBack under vB, the hook passed').toEqual({ version: VA })
  expect(keptShas(root), '(a) the kept files under vB').toEqual(kept)
  expect((await gbSkills(vb)).map((s) => [s.source, s.enabled]), '(b) the user skill under vB').toEqual([['user', true]])
  for (const [path] of ADDED_ON_A_WALK_ROOT) expect(fs.existsSync(at(root, ...path.split('/'))), `before Go back: ${path} (the hook added it)`).toBe(true)
  const started = await page(vb).run<string>(`await window.api.updateSettings({ developerMode: true }); return JSON.stringify(await window.api.startRuntime(${JSON.stringify(MOCK_MODEL)}))`, 120_000)
  r.note(`the mock runtime under vB: ${started.slice(0, 160)}`)
  const chat: GbChat = { id: '', title: `GB1 walk chat ${walk.run.id}`, text: `GB1: written under ${VB} (run ${walk.run.id})` }
  const sent = await page(vb).run<{ id: string; reply: string }>(
    `const c = await window.api.createConversation({ title: ${JSON.stringify(chat.title)} }); const m = await window.api.sendChatMessage(c.id, ${JSON.stringify(chat.text)}); return { id: c.id, reply: String(m && m.content).slice(0, 80) }`,
    180_000
  )
  chat.id = sent.id
  r.note(`(c) conversation ${chat.id} under vB; the mock\u{2019}s reply begins "${sent.reply}"`)
  expect(await chatSeen(vb, chat), '(c) the conversation and its message under vB').toEqual({ found: true, title: chat.title, text: true })
  r.step(3)
  // 4 the press: the card in Settings → Updates, its button, the dialog under Go back's title, its confirm.
  const card = await goBackCard(vb)
  r.note(`the card: ${card}`)
  expect(card, 'the card "Previous version"').toContain(en['updates.goBack.title'])
  const p = await pressRestart(r, root, vb, 'U-B', { label: goBackButton(), title: goBackTitle() })
  expect(p.dialogButtons ?? [], 'the dialog\u{2019}s buttons: Not now, then the confirm').toEqual([L.notNow, goBackButton()])
  const quit = lines(r, p)
  expect(goBackLinesOf(quit, 'win32'), 'the app\u{2019}s lines of Go back\u{2019}s quit, in order').toEqual(goBackAppLines('win32'))
  expect(checkH(p.f, quit), 'H (the hand-off\u{2019}s own: version vB, pid, budget, os, boot, the scripts, started, finish-1)').toEqual([])
  expect(backHandoffProblems(p.f.snap, vb.mainPid, 'win32'), 'handoff.txt of a back hand-off').toEqual([])
  expect([p.f.snap?.applyCmd, p.f.snap?.applySh], 'applying/\u{2019}s scripts are vB\u{2019}s bundled ones (the builds\u{2019} launchers/apply)').toEqual([fileSha(join(m.apply, 'apply.cmd')), fileSha(join(m.apply, 'apply.sh'))])
  r.step(4)
  // 5 the apply in reverse to vA's start; what it and Go back left on the root.
  const w = applyWriter(VB)
  const end = await r.waitLine(root, p.f.offset, (l) => isLine(l, w, 'start', `os=win32 version=${VA}`) || (isLine(l, w, 'result') && !l.includes(' code=went-back')), 6 * MIN)
  if (end === null || !isLine(end, w, 'start')) throw new Error(`the apply in reverse did not start vA: ${String(end)}`)
  const until = Date.now() + 60_000
  while (fs.existsSync(at(root, 'updates', 'applying')) && Date.now() < until) await nap(200)
  p.stop()
  r.run.time('Go back: press to the apply\u{2019}s start line', Date.now() - p.at, root.leg)
  expect(backApplyLinesOf(lines(r, p), 'win32'), 'the apply\u{2019}s lines in reverse (golden back-app)').toEqual(backApplyLines('win32'))
  expect(backRootProblems(root, 'win32'), 'the root after Go back').toEqual([])
  expect(rootApps(root), 'the root\u{2019}s app is vA').toEqual([exeName(VA)])
  expect(fileSha(at(root, exeName(VA))), 'the root vA is vA').toBe(m.vA.sha256)
  expect(fileSha(at(root, 'updates', 'previous', exeName(VB))), 'previous/ holds vB').toBe(m.vB.sha256)
  expect(fs.existsSync(at(root, 'updates', 'previous', exeName(VA))), 'previous/ holds no vA').toBe(false)
  const ids = r.startFileIds(root)
  for (const n of START_FILES) {
    expect(ids.get(n), `${n} kept (its file id)`).toBe(p.f.startIds.get(n))
    expect(fileSha(at(root, n)), `${n} is still the launcher`).toBe(fileSha(join(m.launchers, n)))
  }
  r.step(5)
  // 6 the vA the apply started, to its window; then vA bare: vB's workspace with the conversation, the skill, the bytes.
  const apA = await r.appFrom(root, exeName(VA), p.at, 'AP')
  r.run.time('Go back: press to the vA window', Date.now() - p.at, root.leg)
  await r.quit(apA)
  const back = await r.bare(root, at(root, exeName(VA)))
  await english(back)
  await toShell(r, back)
  expect(await chatSeen(back, chat), '(c) vB\u{2019}s conversation and its message under vA').toEqual({ found: true, title: chat.title, text: true })
  expect((await gbSkills(back)).map((s) => [s.source, s.enabled]), '(b) the user skill under vA after Go back').toEqual([['user', true]])
  expect(keptShas(root), '(a) the kept files after Go back').toEqual(kept)
  const after = await status(back)
  expect([after.drive.outcome?.code, after.drive.outcome?.version], 'vA\u{2019}s notice').toEqual(['UPD-WENT-BACK', VB])
  expect([after.drive.lastAttempt?.code, after.drive.lastAttempt?.version], 'vA\u{2019}s last update attempt').toEqual(['went-back', VB])
  expect(after.drive.goBack ?? null, 'vA offers no Go back').toBeNull()
  expect(after.drive.olderThanDrive ?? null, 'vA is not older than the drive').toBeNull()
  r.note(`vA after Go back: lastAttempt ${JSON.stringify(after.drive.lastAttempt)}`)
  await r.quit(back)
  r.step(6)
}

/**
 * GB2 (P11b T11.6, design §2 "Further rows"): "Go back" writes the saved bytes back (§6.10 "Who puts it back, and how";
 * no packaged row did before, record :7865). Before vA's first start, H2's (a) and (b): `docs/user-guide.md` at
 * OLDER_TAG's bytes (an earlier release's, listed in the owned-hash table) and `docs/troubleshooting.md` with the user's
 * own bytes. The update saves (a) and replaces it and keeps (b); Go back to vA puts (a)'s old bytes back (`restored=1`),
 * removes the other added files and leaves (b) as the user wrote it, also after vA's next start. Needs OLDER_TAG in this
 * checkout (windows-2025: `fetch-depth: 0`, ruling F-1); without it the row fails, as it would prove nothing.
 */
async function gb2(r: Row): Promise<void> {
  const m = walk.manifest
  if (!hasRevision(OLDER_TAG)) throw new Error(`GB2 needs ${OLDER_TAG} in this checkout (git show, local only; on a runner, F-1's fetch-depth 0)`)
  const guide = 'docs/user-guide.md'
  const older = committedBytes(OLDER_TAG, guide)
  const listed = ownedHashLines(m.commit, guide).filter((l) => l.sha256 === sha256(older))
  if (listed.length === 0 || listed.some((l) => l.shipped)) throw new Error(`STOP: ${OLDER_TAG}\u{2019}s ${guide} (sha256 ${sha256(older)}) is no earlier bytes the table lists: ${JSON.stringify(listed)}`)
  const root = r.root('A')
  const userBytes = Buffer.from('My own notes on troubleshooting (GB2 (b)).\n', 'latin1')
  fs.mkdirSync(at(root, 'docs'))
  fs.writeFileSync(at(root, 'docs', 'user-guide.md'), older, { flag: 'wx' })
  fs.writeFileSync(at(root, 'docs', 'troubleshooting.md'), userBytes, { flag: 'wx' })
  r.note(`(a) ${guide} at ${OLDER_TAG}\u{2019}s bytes, listed for ${listed.map((l) => l.version).join(', ')}; (b) docs/troubleshooting.md with the user\u{2019}s bytes`)
  r.step(1)
  // 2 the update and vB's first start: (a) saved and replaced by vB's, (b) kept, the rest added.
  const va = await hookReady(r, root)
  const { p: up, ap } = await hookRun(r, root, va)
  const kept = [guide, 'docs/troubleshooting.md']
  const added = ADDED_ON_A_WALK_ROOT.map(([path]) => path).filter((path) => !kept.includes(path))
  expectHook(lines(r, up), 'win32', [
    hookLine('win32', 'reverified', 'apps=1 starts=1 damaged=0 envelope=verified'),
    hookLine('win32', 'content-saved', `saved=1 added=${added.length} facts=written result=saved`),
    hookLine('win32', 'reconciled', `written=${added.length + 1} removed=0 kept=1 failed=0 chat=unchanged`),
    hookLine('win32', 'release-written', `seen=${VB} by=hook result=written`)
  ], 'vB\u{2019}s first start')
  const content = at(root, 'updates', 'previous', 'content')
  expect(fileSha(join(content, 'files', 'docs', 'user-guide.md')), '(a) its old bytes saved').toBe(sha256(older))
  expect(fileSha(at(root, 'docs', 'user-guide.md')), '(a) the guide is vB\u{2019}s').toBe(sha256(committedBytes(m.commit, guide)))
  expect(fs.readFileSync(at(root, 'docs', 'troubleshooting.md')).equals(userBytes), '(b) the user\u{2019}s file kept').toBe(true)
  await r.quit(ap)
  r.step(2)
  // 3 vB again, Go back offered and pressed: the restore's line counts (a) put back and the other added files removed.
  const vb = await r.bare(root, at(root, exeName(VB)))
  await english(vb)
  await toShell(r, vb)
  expect(await goBackOf(vb), 'status.drive.goBack under vB').toEqual({ version: VA })
  r.note(`the card: ${await goBackCard(vb)}`)
  const p = await pressRestart(r, root, vb, 'U-B', { label: goBackButton(), title: goBackTitle() })
  expect(goBackLinesOf(lines(r, p), 'win32'), 'the app\u{2019}s lines of Go back\u{2019}s quit: (a) restored, the other added files removed').toEqual(goBackAppLines('win32', { restored: 1, removed: added.length }))
  r.step(3)
  // 4 the apply in reverse to vA's start; (a)'s old bytes back, (b) as the user wrote it.
  const w = applyWriter(VB)
  const end = await r.waitLine(root, p.f.offset, (l) => isLine(l, w, 'start', `os=win32 version=${VA}`) || (isLine(l, w, 'result') && !l.includes(' code=went-back')), 6 * MIN)
  if (end === null || !isLine(end, w, 'start')) throw new Error(`the apply in reverse did not start vA: ${String(end)}`)
  const until = Date.now() + 60_000
  while (fs.existsSync(at(root, 'updates', 'applying')) && Date.now() < until) await nap(200)
  p.stop()
  expect(backApplyLinesOf(lines(r, p), 'win32'), 'the apply\u{2019}s lines in reverse (golden back-app)').toEqual(backApplyLines('win32'))
  expect(backRootProblems(root, 'win32', { kept }), 'the root after Go back').toEqual([])
  const bytesBack = (what: string): void => {
    expect(fileSha(at(root, 'docs', 'user-guide.md')), `(a) ${guide} holds ${OLDER_TAG}\u{2019}s bytes again (${what})`).toBe(sha256(older))
    expect(fs.readFileSync(at(root, 'docs', 'troubleshooting.md')).equals(userBytes), `(b) the user\u{2019}s file as written (${what})`).toBe(true)
  }
  bytesBack('after Go back')
  r.step(4)
  // 5 the vA the apply started, then vA bare: the bytes stay (a start of vA writes nothing of the update back).
  const apA = await r.appFrom(root, exeName(VA), p.at, 'AP')
  await r.quit(apA)
  const off5 = r.logCount(root)
  const back = await r.bare(root, at(root, exeName(VA)))
  await english(back)
  await toShell(r, back)
  const after = await status(back)
  expect([after.drive.outcome?.code, after.drive.outcome?.version], 'vA\u{2019}s notice').toEqual(['UPD-WENT-BACK', VB])
  r.note(`vA\u{2019}s start after Go back: the hook\u{2019}s lines ${JSON.stringify(hookLinesOf(r.since(root, off5), 'win32'))}`)
  bytesBack('after vA\u{2019}s next start')
  await r.quit(back)
  r.step(5)
}

/** GB1 on macOS and Linux: the press through the window and the apply in reverse on each system's own apply.sh and start
 *  (macOS: the apply opens Start HilbertRaum.command; Linux: it starts the AppImage); a conversation made under vB read
 *  back under vA. The mock runtime's message, the user skill and the config bytes are the Windows row's. */
async function bashGb1(r: bash.BashRow): Promise<void> {
  const m = bwalk.manifest()
  const root = r.root()
  expect(fileSha(at(root, bash.appName(r.os, VA))), 'CF-82: the root app is vA').toBe(m.vA.sha256)
  expect(asarPackageName(m.vA.asar), 'CF-82: vA\u{2019}s package name').toBe(WALK_PACKAGE)
  await r.quit(await r.sf(root, VA))
  const va = await bashReady(r, root)
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await bashImport(r, root, va, 'U-B')
  expect(hookOutputs(root), 'before the update: none of the hook\u{2019}s files').toEqual([])
  r.step(1)
  // 2 the update, vB's first start, the hook waited out.
  const up = await bashPress(r, root, va, 'U-B')
  expect(bash.checkH(up.f, r.since(root, up.f.offset)), 'H').toEqual([])
  expect(await bashWaitT(r, up), 'T').toEqual([])
  const ap = await bashConfAp(r, up)
  await r.waitLine(root, up.f.offset, (l) => bash.osLine(r.os, l, appWriter, 'release-written'), 120_000, 'the hook\u{2019}s release-written')
  expectHook(r.since(root, up.f.offset), r.os, firstHook(r.os), 'vB\u{2019}s first start')
  await r.quit(ap)
  r.step(2)
  // 3 vB bare: the offer, a conversation.
  const vb = await r.bare(root, VB)
  await english(vb)
  await toShell(r, vb)
  expect(await goBackOf(vb), '(2b) status.drive.goBack under vB').toEqual({ version: VA })
  for (const [path] of ADDED_ON_A_WALK_ROOT) expect(fs.existsSync(at(root, ...path.split('/'))), `before Go back: ${path}`).toBe(true)
  const chat: GbChat = { id: '', title: `GB1 walk chat ${bwalk.run.id}`, text: '' }
  chat.id = await page(vb).run<string>(`return (await window.api.createConversation({ title: ${JSON.stringify(chat.title)} })).id`, 60_000)
  r.step(3)
  // 4 the press.
  const card = await goBackCard(vb)
  r.note(`the card: ${card}`)
  const p = await bashPress(r, root, vb, 'U-B', { label: goBackButton(), title: goBackTitle() })
  const quit = r.since(root, p.f.offset)
  expect(goBackLinesOf(quit, r.os), 'the app\u{2019}s lines of Go back\u{2019}s quit, in order').toEqual(goBackAppLines(r.os))
  expect(bash.checkH(p.f, quit), 'H').toEqual([])
  expect(backHandoffProblems(p.f.snap, vb.mainPid, r.os), 'handoff.txt of a back hand-off').toEqual([])
  r.step(4)
  // 5 the apply in reverse to vA's start.
  const w = applyWriter(VB)
  const end = await r.waitLine(root, p.f.offset, (l) => bash.osLine(r.os, l, w, 'start', `os=${r.os} version=${VA}`) || (bash.osLine(r.os, l, w, 'result') && !l.includes(' code=went-back')), 6 * MIN, `the apply\u{2019}s start of ${VA}`)
  if (!bash.osLine(r.os, end, w, 'start')) throw new Error(`the apply in reverse did not start vA: ${end}`)
  const until = Date.now() + hangBudgetMs(60_000)
  while (fs.existsSync(at(root, 'updates', 'applying')) && Date.now() < until) await nap(200)
  p.stop()
  r.run.time('Go back: press to the apply\u{2019}s start line', Date.now() - p.at, root.leg)
  expect(backApplyLinesOf(r.since(root, p.f.offset), r.os), 'the apply\u{2019}s lines in reverse (golden back-app)').toEqual(backApplyLines(r.os))
  expect(backRootProblems(root, r.os), 'the root after Go back').toEqual([])
  expect(fileSha(at(root, bash.appName(r.os, VA))), 'the root vA is vA').toBe(m.vA.sha256)
  expect(fileSha(at(root, 'updates', 'previous', bash.appName(r.os, VB))), 'previous/ holds vB').toBe(m.vB.sha256)
  expect(fs.existsSync(at(root, bash.appName(r.os, VB))), 'the root holds no vB').toBe(false)
  expect(bash.startInodes(root), 'the start files kept (their inodes)').toEqual(p.f.startInodes)
  r.step(5)
  // 6 the vA the apply started (its own start), then vA bare: the conversation, the notice.
  const apA = await r.ap(root, VA, 5 * MIN)
  r.run.time('Go back: press to the vA window', Date.now() - p.at, root.leg)
  await r.quit(apA)
  const back = await r.bare(root, VA)
  await english(back)
  await toShell(r, back)
  expect((await chatSeen(back, chat)).found, '(c) vB\u{2019}s conversation under vA').toBe(true)
  const after = await status(back)
  expect([after.drive.outcome?.code, after.drive.outcome?.version], 'vA\u{2019}s notice').toEqual(['UPD-WENT-BACK', VB])
  expect(after.drive.goBack ?? null, 'vA offers no Go back').toBeNull()
  await r.quit(back)
  r.step(6)
}

// ---------------------------------------------------------------------------------------------------------------------
// Part 0

describe.runIf(part('0'))('update walk part 0: the builds and the update files', () => {
  partHooks('0')
  it(
    'builds vA, vB and the stub, signs the seven update files (macOS and Linux: two, U-B and U-S) and keeps them',
    async () => {
      if (BASH) {
        // P11a T11.1b: this system's builds (walk-build.mjs's mac-arm64 or linux-x64 target) in a new run folder.
        const bm = await bash.makeBashBuilds(bwalk.run, bwalk.os)
        for (const b of [bm.vA, bm.vB, bm.stub]) expect(asarPackageName(b.asar)).toBe(WALK_PACKAGE)
        expect(new Set([bm.vA.sha256, bm.vB.sha256, bm.stub.sha256]).size).toBe(3)
        expect(Object.keys(bm.updates).sort()).toEqual([...bash.BASH_UPDATES].sort())
        bwalk.run.log(`part 0 done: run ${bwalk.run.id}, commit ${bm.commit}, ${bm.os} ${bm.arch}`)
        return
      }
      const built = await makeBuilds(walk.run)
      for (const b of [built.vA, built.vB, built.stub]) expect(asarPackageName(b.asar)).toBe(WALK_PACKAGE)
      expect(new Set([built.vA.sha256, built.vB.sha256, built.stub.sha256]).size).toBe(3)
      expect(Object.keys(built.updates).length).toBe(7)
      // In a reused run folder (HILBERTRAUM_UPDATE_WALK_RUN) the new builds take the old ones' place only now.
      const m = adoptBuilds(walk.run, built)
      expect(walk.run.manifest(), 'builds.json names the builds where they now are').toEqual(m)
      walk.run.log(`part 0 done: run ${walk.run.id}, commit ${m.commit}`)
    },
    testBudgetMs(40 * MIN)
  )
})

// ---------------------------------------------------------------------------------------------------------------------
// Part 1: the core

describe.runIf(part('1'))('update walk part 1: the core', () => {
  partHooks('1')

  it('G0: the guards', () => row('G0', g0), testBudgetMs(5 * MIN))

  it(
    'W1: the main path (CE-1, CE-4, CE-D2; macOS and Linux: the first start, the import, the good path)',
    () =>
      BASH ? bashRow('W1', bashW1) :
      row('W1', async (r) => {
        const m = walk.manifest
        const root = r.root('A')
        // CF-82, before the first start-file start: the root's exe is vA's bytes, whose app.asar is named
        // @hilbertraum/desktop-walk, so an argument-less start can only use %APPDATA%\@hilbertraum\desktop-walk.
        expect(fileSha(at(root, exeName(VA))), 'CF-82: the root exe is vA').toBe(m.vA.sha256)
        expect(asarPackageName(m.vA.asar), 'CF-82: vA\u{2019}s package name').toBe(WALK_PACKAGE)
        r.step(1)
        // 2 SF vA: the start path, and an argument-less start names the walk profile (the launch guard in follow()).
        const sf = await sfApp(r, root, exeName(VA))
        r.note(`SF vA: the start file\u{2019}s cmd ended ${String(sf.code)}, window "${sf.app.title}"`)
        await r.quit(sf.app)
        r.step(2)
        // 3 BX vA: a workspace, the document, Settings → Updates, U-B staged.
        const va = await vaReady(r, root, 'shell')
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root, va, 'U-B')
        r.step(3)
        // 4 "Restart and update", then "Not now": nothing written to applying/, the offer stays. The log takes exactly one
        // `handoff-aborted` line ("the user's abort choice", record §5.4's update.log events), and nothing else of the
        // hand-off (rows.md said "no new handoff-* line"; the record decides).
        const offset4 = r.logCount(root)
        const notNow = await page(va).run<RestartSaid>("return await w.restart(w.L.restart, 'notNow')", 240_000)
        expect(notNow.answered, 'Not now pressed').toMatch(/^clicked/)
        expect([...(notNow.dialogButtons ?? [])].sort(), 'the restart dialog\u{2019}s two buttons').toEqual([L.notNow, L.restart].sort())
        await page(va).run("return await w.until(() => !w.restartDialog(), 'the dialog gone', 20000) && 'ok'", 30_000)
        await nap(1500)
        expect(fs.existsSync(at(root, 'updates', 'applying')), 'Not now: no applying/').toBe(false)
        const aborted = r.since(root, offset4).filter((l) => /^r1-app win32 handoff-/.test(l))
        expect(aborted.length, 'Not now: one hand-off line').toBe(1)
        expect(isLine(aborted[0] ?? '', appWriter, 'handoff-aborted', `version=${VB}`), 'Not now: it is handoff-aborted').toBe(true)
        expect((await status(va)).drive.offer?.kind, 'Not now: the offer stays').toBe('ready')
        r.step(4)
        // 5 "Restart and update", then "Restart and update": H first (B4).
        const consoles = watchConsoles(r, Date.now())
        const p = await pressRestart(r, root, va, 'U-B')
        assertH(r, p)
        r.step(5)
        // 6 T and CONF-AP; no console window while the apply ran.
        const tProblems = await waitT(r, p)
        const seen = await consoles.stop()
        expect(tProblems, 'T').toEqual([])
        expect(seen.consoles, 'no console window while the apply ran').toEqual([])
        r.note(`apply cmd.exe seen while it ran: ${[...seen.applyCmds].join(', ') || 'none (it ran unparked)'}`)
        const ap = await confAp(r, p, seen.applyCmds)
        r.step(6)
        // 7 BX vB: unlock, the document; support read 2; German Diagnostics and its copy; back to English.
        await r.quit(ap)
        const vb = await r.bare(root, at(root, exeName(VB)))
        await english(vb)
        await toShell(r, vb)
        expect(await docListed(vb), 'vB lists the document vA added').toBe(true)
        const read2 = await supportRead(r, vb, 'settings')
        // The applied line as last-result.txt holds it (handoff.txt has no token: the apply draws its own).
        const applied = lastResultLines(root).filter((l) => l.startsWith(`applied ${VB} `)).pop() ?? '<no applied line>'
        expect(read2, 'support read 2: the applied line').toContain(applied)
        expect(read2, 'support read 2: the apply\u{2019}s lines').toContain(`${applyWriter(VB)} win32 result code=applied`)
        // Each start file by its entry's root name (record §5.9 "Start files", CF-90): after a clean update, four `same`.
        expect(read2, 'support read 2: the start files').toContain(START_FILES_SAME)
        await language(r, vb, 'de', L_DE.settings)
        await page(vb).run(`return await w.settingsTab(${JSON.stringify(L_DE.settings)}, ${JSON.stringify(L_DE.diagnosticsTab)})`, 60_000)
        const deBody = await bodyHolding(r, vb, [L_DE.stagedRow, L_DE.lastRow])
        expect(deBody, 'Diagnostics (de): the prepared-update row').toContain(L_DE.stagedRow)
        expect(deBody, 'Diagnostics (de): the last-attempt row').toContain(L_DE.lastRow)
        const saved = await clipboardText(r.ps)
        let report = ''
        try {
          const copied = await page(vb).run<string>(
            `const b = w.buttons(${JSON.stringify(L_DE.copy)})[0]; if (!b) return 'no copy button'; b.click(); return await w.until(() => document.body.innerText.includes(${JSON.stringify(L_DE.copied)}) ? 'copied' : null, 'the copy line', 30000)`,
            40_000
          )
          expect(copied, 'the German Diagnostics copy').toBe('copied')
          report = (await clipboardText(r.ps)) ?? ''
        } finally {
          await setClipboardText(r.ps, saved)
        }
        fs.writeFileSync(join(walk.run.dir, `diagnostics-de-${r.name}-${Date.now()}.txt`), report, { flag: 'wx' })
        expect(report, 'the copied report (de)').toContain(L_DE.lastRow)
        await language(r, vb, 'en', L.settings)
        r.step(7)
        // 8 CE-4: a stale unconfirmed.txt naming 0.1.99-e2e: one unconfirmed-stale line, the file gone, nothing confirmed.
        await r.quit(vb)
        const confirmedBefore = fs.readdirSync(at(root, 'updates', 'confirmed')).sort()
        const offset8 = r.logCount(root)
        fs.writeFileSync(at(root, 'updates', 'unconfirmed.txt'), `0.1.99-e2e ${randomBytes(16).toString('hex')}\r\n`, { flag: 'wx' })
        const vb2 = await r.bare(root, at(root, exeName(VB)))
        await line(r, root, offset8, (l) => isLine(l, appWriter, 'unconfirmed-stale'), 'unconfirmed-stale', 30_000)
        await nap(1000)
        expect(r.since(root, offset8).filter((l) => isLine(l, appWriter, 'unconfirmed-stale')).length, 'CE-4: one unconfirmed-stale line').toBe(1)
        expect(fs.existsSync(at(root, 'updates', 'unconfirmed.txt')), 'CE-4: the stale file is gone').toBe(false)
        expect(fs.readdirSync(at(root, 'updates', 'confirmed')).sort(), 'CE-4: nothing new confirmed').toEqual(confirmedBefore)
        await r.quit(vb2)
        r.step(8)
        // 9 CE-D2: vB moved aside; the start file restores vA from previous\ and starts it; vA opens vB's data.
        const offset9 = r.logCount(root)
        fs.renameSync(join(root.dir, exeName(VB)), join(aside(r), exeName(VB)))
        const restored = await sfApp(r, root, exeName(VA))
        await line(r, root, offset9, (l) => /^\S+ win32 launcher-restore pick=/.test(l), 'launcher-restore pick=', 10_000)
        await r.quit(restored.app)
        const va2 = await r.bare(root, at(root, exeName(VA)))
        await english(va2)
        await toShell(r, va2)
        expect(await docListed(va2), 'vA lists the document after vB ran').toBe(true)
        await r.quit(va2)
        expect(rootApps(root), 'CE-D2: one root app, vA').toEqual([exeName(VA)])
        expect(fileSha(at(root, exeName(VA))), 'CE-D2: the root app is vA').toBe(m.vA.sha256)
        expect(fs.existsSync(at(root, 'updates', 'previous', exeName(VA))), 'CE-D2: previous\\ without vA').toBe(false)
        removeAside(r)
        r.step(9)
      }),
    testBudgetMs(40 * MIN)
  )

  it(
    'H1: the post-update hook after vB\u{2019}s first start, then none at the second (T8.3; macOS and Linux too, on each system\u{2019}s own start)',
    () => (BASH ? bashRow('H1', bashH1) : row('H1', h1)),
    testBudgetMs(30 * MIN)
  )

  it('H2: the reconcile with an earlier release\u{2019}s file, the user\u{2019}s own bytes and a shadowed manifest (T8.3)', () => row('H2', h2), testBudgetMs(30 * MIN))

  it('H3: a damaged start file, UPD-APP-DAMAGED on Home and in Settings, then the repair (T8.3)', () => row('H3', h3), testBudgetMs(35 * MIN))

  it('H4: the model manifests from the bundle, the drive\u{2019}s as an overlay (T8.3; T8.1\u{2019}s checks 1 to 3 and 5)', () => row('H4', h4), testBudgetMs(25 * MIN))

  it(
    'GB1: \u{201C}Go back to version vA\u{201D} after an update, the drive\u{2019}s files, a user skill and vB\u{2019}s conversation kept (T7.5b; macOS and Linux too, on each system\u{2019}s own apply and start)',
    () => (BASH ? bashRow('GB1', bashGb1) : row('GB1', gb1)),
    testBudgetMs(40 * MIN)
  )

  it(
    'GB2: \u{201C}Go back\u{201D} writes the saved bytes back: an earlier release\u{2019}s guide restored, the user\u{2019}s file kept (P11b T11.6; needs the tag v0.1.65)',
    () => row('GB2', gb2),
    testBudgetMs(30 * MIN)
  )

  it(
    'K1: parked in the wait (J1), read 1, recovered by Continue from the unlock card\u{2019}s place (macOS and Linux: parked at the in-move, B-2, recovered by the start file)',
    () =>
      BASH ? bashRow('K1', bashK1) :
      row('K1', async (r) => {
        const root = r.root('A')
        const va = await vaReady(r, root, 'shell')
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root, va, 'U-B')
        r.step(1)
        const hold = await r.hold(at(root, exeName(VA)), 'Read')
        r.step(2)
        const p = await pressRestart(r, root, va, 'U-B')
        r.step(3)
        assertH(r, p)
        const cmd = await applyCmd(r)
        expect(checkJ1(p.f, lines(r, p)), 'J1').toEqual([])
        await stillParked(r, root, cmd, () => checkJ1(p.f, lines(r, p)), 5000, 'J1')
        r.step(4)
        // 5 read 1 in the old app while the apply is parked (the gate's sheet: no unlock needed).
        const va2 = await r.bare(root, at(root, exeName(VA)))
        await english(va2)
        const read1 = await supportRead(r, va2, 'gate')
        // hand-offs=0, not rows.md's 1: the instance that takes the lock deletes every launch-<n> and finish-<n>
        // (record "Markers on the lock", W-7; apply.cmd :marks), and the parked apply took it.
        expect(read1, 'support read 1').toMatch(new RegExp(`Update in progress: yes version=${VB.replace(/\./g, '\\.')} launches=0 hand-offs=0 started=yes`))
        await r.quit(va2)
        r.step(5)
        // 6 the apply ended by its id; J1 holds again.
        await endApply(r, cmd, 'K1: the park in the wait')
        await hold.release()
        expect(checkJ1(p.f, lines(r, p)), 'J1 after the kill').toEqual([])
        r.step(6)
        // 7 recovery: Continue everywhere it is offered; the import refused; Lock; Continue in the card's place.
        const va3 = await r.bare(root, at(root, exeName(VA)))
        await english(va3)
        await toShell(r, va3)
        const s = await status(va3)
        expect(s.drive.offer?.kind, 'the offer is Continue').toBe('continue')
        expect(s.drive.inProgress, 'status: in progress').toBe(true)
        await page(va3).run('return await w.home()', 30_000)
        expect((await page(va3).run<Array<[string, number]>>('return w.offers()', 30_000)).find(([l]) => l === L.continueUpdate)?.[1], 'Home offers Continue').toBeGreaterThan(0)
        await page(va3).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        expect((await page(va3).run<Array<[string, number]>>('return w.offers()', 30_000)).find(([l]) => l === L.continueUpdate)?.[1], 'Settings offers Continue').toBeGreaterThan(0)
        expect(await references(va3), 'Settings shows UPD-IN-PROGRESS').toContain('UPD-IN-PROGRESS')
        const refused = await page(va3).run<{ kind?: string; refusal?: { code?: string } } | string>(
          "const p = window.api.updatesImportFile(); return await Promise.race([p, w.sleep(8000).then(() => 'pending')])",
          30_000
        )
        expect(typeof refused === 'object' ? refused.refusal?.code : refused, 'an import is refused UPD-IN-PROGRESS').toBe('UPD-IN-PROGRESS')
        await page(va3).run(`return await w.settingsTab(w.L.settings, ${JSON.stringify(en['settings.tab.diagnostics'])})`, 60_000)
        expect(await bodyHolding(r, va3, [L.stagedInProgress]), 'Diagnostics: update in progress').toContain(L.stagedInProgress)
        await lockNow(va3)
        const p2 = await pressRestart(r, root, va3, 'U-B', { label: L.continueUpdate, n: CONTINUE_N, startIds: p.f.startIds })
        assertH(r, p2)
        expect(await waitT(r, p2), 'T').toEqual([])
        await confAp(r, p2)
        r.step(7)
      }),
    testBudgetMs(30 * MIN)
  )

  it(
    'K1b: the wait runs out (timeout), then Continue from the create form\u{2019}s sheet',
    () =>
      row('K1b', async (r) => {
        const root = r.root('A')
        const va = await vaReady(r, root, 'create-form')
        await importUpdate(r, root, va, 'U-B', { open: L.gateUpdates })
        r.step(1)
        const hold = await r.hold(at(root, exeName(VA)), 'Read')
        r.step(2)
        const p = await pressRestart(r, root, va, 'U-B')
        assertH(r, p)
        const cmd = await applyCmd(r)
        expect(checkJ1(p.f, lines(r, p)), 'J1').toEqual([])
        // A hang detector (P11a T11.1 review S3-1): the wait's 7,500 attempts took 99.8 s on the box (12.5 ms each); on
        // windows-2025 an attempt took 16.8 ms. testBudgetMs: 170 s on the box, times 4 on CI (hangBudgetMs's 45 s CI
        // ceiling would narrow it). The time itself is recorded below, never asserted.
        const timeout = await line(r, root, p.f.offset, (l) => isLine(l, applyWriter(VB), 'timeout', 'attempts='), 'timeout attempts=', testBudgetMs(170_000))
        r.run.time('J1 bound (press to timeout)', Date.now() - p.at, root.leg)
        r.note(timeout)
        const until = Date.now() + 15_000
        while (alive(cmd) && Date.now() < until) await nap(200)
        expect(alive(cmd), 'the apply ended after its timeout').toBe(false)
        for (const n of ['handoff.txt', 'apply.cmd', 'started']) expect(fs.existsSync(at(root, 'updates', 'applying', n)), `applying/${n} stays`).toBe(true)
        await nap(30_000)
        expect(await r.rowProcesses(), 'no process runs from the root 30 s after the timeout').toEqual([])
        p.stop()
        r.step(3)
        await hold.release()
        const va2 = await r.bare(root, at(root, exeName(VA)))
        await english(va2)
        await toCreateForm(va2)
        expect((await status(va2)).drive.outcome?.code, 'the create form\u{2019}s notice').toBe('UPD-TIMEOUT')
        await page(va2).run("await w.until(() => w.buttons(w.L.gateUpdates).length > 0, 'the sheet link', 30000); return w.click(w.L.gateUpdates)", 40_000)
        const p2 = await pressRestart(r, root, va2, 'U-B', { label: L.continueUpdate, n: CONTINUE_N, startIds: p.f.startIds })
        assertH(r, p2)
        expect(await waitT(r, p2), 'T').toEqual([])
        await confAp(r, p2)
        r.step(4)
      }),
    testBudgetMs(25 * MIN)
  )

  it(
    'K2: parked at the first out-move (J2) from the start-failure card; a concurrent start file; Continue under a managed policy',
    () =>
      row('K2', async (r) => {
        const root = r.root('A')
        fs.rmdirSync(at(root, 'models'))
        fs.writeFileSync(at(root, 'models'), 'not a folder', { flag: 'wx' })
        const va = await r.bare(root, at(root, exeName(VA)))
        await english(va)
        await importUpdate(r, root, va, 'U-B')
        const hold = await r.hold(at(root, exeName(VA)), 'ReadWrite')
        const p = await pressRestart(r, root, va, 'U-B')
        r.step(1)
        assertH(r, p)
        const cmd = await applyCmd(r)
        await line(r, root, p.f.offset, (l) => isLine(l, applyWriter(VB), 'journal', `mode=forward to=${VB}`), 'journal mode=forward', 60_000)
        await nap(500)
        expect(checkJ2(p.f, lines(r, p)), 'J2').toEqual([])
        r.step(2)
        // 3 a start file during the park: lock-busy, the marker removed again, nothing started.
        const offset3 = r.logCount(root)
        const sf = await r.startFile(root)
        await line(r, root, offset3, (l) => /^\S+ win32 lock-busy marker=launch-1( |$)/.test(l), 'lock-busy marker=launch-1', 10_000)
        expect(fs.existsSync(at(root, 'updates', 'applying', 'launch-1')), 'the launch marker removed again').toBe(false)
        expect((await processes(r.ps)).filter((x) => x.created >= sf.at && comparable(x.path).startsWith(comparable(root.path))), 'the start file started nothing').toEqual([])
        await stillParked(r, root, cmd, () => checkJ2(p.f, lines(r, p)), 30_000, 'J2')
        r.step(3)
        await endApply(r, cmd, 'K2: the park at the first out-move')
        await hold.release()
        r.step(4)
        // 5 a managed policy; the card's Continue is not gated; vB fails to start and confirms nothing.
        fs.writeFileSync(at(root, 'config', 'policy.json'), '{"workspace":{"encryption_required":true},"updates":{"allow_user_install":false}}')
        const va2 = await r.bare(root, at(root, exeName(VA)))
        await english(va2)
        expect((await status(va2)).drive.offer?.kind, 'the card offers Continue').toBe('continue')
        // Read before the press (S-9, owner 2026-12-13): the start-failure card's import place holds one frame with the
        // managed policy's line, the sentence that the started update can still be finished (shown only when Continue
        // stands beside a line other than UPD-IN-PROGRESS), and "Continue the update" beside them. Both texts from the
        // en catalog by key; a key missing at run time is a fail.
        const stillFinish = (en as Record<string, string | undefined>)['updates.offer.continue.stillFinish']
        expect(stillFinish, 'the en catalog\u{2019}s updates.offer.continue.stillFinish').toBeTypeOf('string')
        const frame5 = await page(va2).run<{ found: number; foundAt: number; refs: string[]; text: string }>(
          `const label = ${JSON.stringify(L.continueUpdate)}; const b = await w.until(() => w.outside(label)[0] || null, label, 60000); const foundAt = Date.now(); const f = b.closest('.banner'); return { found: w.outside(label).length, foundAt, refs: f ? [...f.querySelectorAll('details.tech-details p.hint')].map((p) => p.textContent) : [], text: f ? f.innerText : '' }`,
          70_000
        )
        r.run.time(`"${L.continueUpdate}" button beside the policy line after the window`, frame5.foundAt - va2.windowAt, root.leg)
        r.note(`"${L.continueUpdate}" found ${frame5.foundAt - va2.windowAt} ms after the window (read before the press); its frame: ${JSON.stringify(frame5.text.slice(0, 600))}`)
        expect(frame5.found, 'one "Continue the update" on the card').toBe(1)
        expect(frame5.refs, 'Continue\u{2019}s frame is UPD-POLICY-MANAGED\u{2019}s').toContain(en['updates.notice.reference'].replace('{code}', 'UPD-POLICY-MANAGED'))
        expect(frame5.text, 'the policy line beside Continue').toContain(en['updates.policy.managed.text'])
        expect(frame5.text, 'the still-finish sentence in the same frame').toContain(stillFinish)
        const p2 = await pressRestart(r, root, va2, 'U-B', { label: L.continueUpdate, n: CONTINUE_N, startIds: p.f.startIds })
        assertH(r, p2)
        expect(await waitT(r, p2), 'T').toEqual([])
        const ap = await r.appFrom(root, exeName(VB), p2.at, 'AP')
        await nap(60_000)
        expect(fs.existsSync(at(root, 'updates', 'confirmed')), 'a vB whose start failed confirms nothing').toBe(false)
        expect(fs.readFileSync(at(root, 'updates', 'unconfirmed.txt'), 'latin1').trim().split(/\s+/)[0], 'unconfirmed.txt names vB').toBe(VB)
        expect(lines(r, p2).filter((l) => isLine(l, appWriter, 'confirmed')), 'no confirmed line').toEqual([])
        await r.quit(ap)
        r.step(5)
        await retryWhileHeld((t) => r.note(t), 'the models file removed', () => fs.unlinkSync(at(root, 'models')))
        fs.mkdirSync(at(root, 'models'))
        fs.writeFileSync(at(root, 'config', 'policy.json'), '{"workspace":{"encryption_required":true}}')
        const vb = await r.bare(root, at(root, exeName(VB)))
        await english(vb)
        await confBx(r, p2, vb)
        r.step(6)
      }),
    testBudgetMs(30 * MIN)
  )

  it(
    'K3: parked after the out-move (J3), resumed by a start file; CE-D1\u{2019}s held starts',
    () =>
      row('K3', async (r) => {
        const root = r.root('A')
        const va = await vaReady(r, root, 'shell')
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root, va, 'U-B')
        await lockNow(va)
        r.step(1)
        const hold = await r.hold(at(root, 'updates', 'staging', VB, 'files', exeName(VB)), 'ReadWrite')
        r.step(2)
        const p = await pressRestart(r, root, va, 'U-B')
        r.step(3)
        assertH(r, p)
        const cmd = await applyCmd(r)
        await line(r, root, p.f.offset, (l) => isLine(l, applyWriter(VB), 'moved', `os=win32 dir=out version=${VA}`), 'moved dir=out', 200_000)
        const seenAt = Date.now()
        await quiet(r, root, 2000, 'J3')
        expect(checkJ3(p.f, lines(r, p)), 'J3').toEqual([])
        await endApply(r, cmd, 'K3: the park after the out-move')
        r.run.time('J3: moved dir=out to the kill', Date.now() - seenAt, root.leg)
        r.step(4)
        await hold.release()
        expect(checkJ3(p.f, lines(r, p)), 'J3 after the kill').toEqual([])
        r.step(5)
        // 6 the start file resumes (minimized), the in-move, T, CONF-AP; 7 CE-D1 while the AP vB has no window yet.
        const offset6 = r.logCount(root)
        // #1043's proof: the per-start folders before any start of the watch below (the AP's and the held ones' are all
        // made after this).
        const nsBefore = new Set(nsFolders(walk.appTemp))
        const t6 = Date.now()
        const consoles = watchConsoles(r, t6)
        const sf = await r.startFile(root)
        r.note(`after the start file: ${r.since(root, offset6).join(' / ')}`)
        // F11: the resume's console must be seen (up to 3 s of reads), and minimized: a check that never saw it fails.
        const resumePids = new Set<number>()
        const iconic: string[] = []
        const until6 = Date.now() + 3000
        for (;;) {
          const procs = await processes(r.ps)
          const resume = procs.filter((x) => r.isApplyCmd(x) && /resume\s*$/.test(x.command))
          for (const x of resume) resumePids.add(x.pid)
          for (const x of resume) for (const win of await windowsOf(r.ps, treeOf(x.pid, procs).map((y) => y.pid))) if (win.visible) iconic.push(`${win.cls} iconic=${win.iconic}`)
          if (iconic.length > 0 || Date.now() > until6) break
          await nap(100)
        }
        r.note(`the resume: ${[...resumePids].join(', ') || 'not seen'}; its console windows: ${iconic.join('; ') || 'none seen'}`)
        expect(iconic.length, 'the resume\u{2019}s console was seen').toBeGreaterThan(0)
        expect(iconic.filter((x) => x.endsWith('iconic=false')), 'the resume\u{2019}s console is minimized').toEqual([])
        const stub = await r.stubFrom(root, exeName(VB), t6)
        // #1043's proof: the starts watched until every stub but the one whose app runs on has ended.
        const sw = r.watchStarts(root, exeName(VB), stub)
        const offset7 = r.logCount(root)
        for (let i = 0; i < 3; i++) await r.startFile(root)
        const ce = r.since(root, offset7)
        r.note(`CE-D1 lines: ${ce.join(' / ')}`)
        // The four starts unpack at once and race for the single-instance lock (P11a walk runs 2 and 3: on windows-2025 a
        // held start took it, the AP's main ended at the lock); the record does not say which wins (§5.6), so the one
        // that does is followed, and the confirmation and #1043's proof judge it.
        const ap = await r.followAny('AP', root, at(root, exeName(VB)), stub)
        const seen = await consoles.stop()
        expect(checkT(p.f, lines(r, p)), 'T after the resume').toEqual([])
        await confirmed(r, p, ap)
        provePerStart(r, await sw.stop(ap.stubPid), ap, nsBefore)
        expect(ce.filter((l) => /^\S+ win32 counter-skip reason=in-flight version=/.test(l) && l.includes(`version=${VB}`)).length, 'CE-D1: three counter-skip lines').toBe(3)
        expect(ce.filter((l) => /^\S+ win32 counter n=/.test(l)), 'CE-D1: no counter line').toEqual([])
        expect(fs.existsSync(at(root, 'updates', 'launch-count.txt')), 'CE-D1: no launch-count.txt').toBe(false)
        expect(lastResultLines(root).filter((l) => l.startsWith('fallback ')), 'CE-D1: no fallback').toEqual([])
        r.note(`SF ${sf.cmdPid}; consoles: ${seen.consoles.join('; ') || 'none'}`)
        r.step(7)
      }),
    testBudgetMs(30 * MIN)
  )

  it(
    'K4: parked after the in-move (J4 saved) with an inherited ComSpec and COPYCMD; resumed by vB\u{2019}s bare start',
    () =>
      row('K4', async (r) => {
        const root = r.root('A')
        const env = { ComSpec: join(walk.run.dir, 'no-such', 'cmd.exe'), COPYCMD: '/-Y' }
        const va = await vaReady(r, root, 'create-form', { env })
        await importUpdate(r, root, va, 'U-B', { open: L.gateUpdates })
        const startIds = r.startFileIds(root)
        const hold = await r.hold(at(root, 'Start HilbertRaum.cmd'), 'ReadWrite')
        const p = await pressRestart(r, root, va, 'U-B', { startIds })
        r.step(1)
        assertH(r, p)
        const cmd = await applyCmd(r)
        const until = Date.now() + 300_000
        while (!(fs.existsSync(at(root, 'updates', 'applying', 'step-saved')) && fs.existsSync(at(root, 'Start HilbertRaum.cmd.new'))) && Date.now() < until) await nap(50)
        const seenAt = Date.now()
        await quiet(r, root, 2000, 'J4s')
        expect(checkJ4s(p.f, lines(r, p)), 'J4s').toEqual([])
        await endApply(r, cmd, 'K4: the park after the in-move')
        r.run.time('J4s: step-saved to the kill', Date.now() - seenAt, root.leg)
        r.step(2)
        await hold.release()
        r.step(3)
        const vb = await r.bare(root, at(root, exeName(VB)))
        await english(vb)
        await nap(5000)
        expect(fs.existsSync(at(root, 'updates', 'confirmed')), 'no confirmation while applying/ exists').toBe(false)
        expect(lines(r, p).filter((l) => isLine(l, appWriter, 'confirmed')), 'no confirmed line').toEqual([])
        await toCreateForm(vb)
        await page(vb).run("await w.until(() => w.buttons(w.L.gateUpdates).length > 0, 'the sheet link', 30000); return w.click(w.L.gateUpdates)", 40_000)
        expect(await references(vb), 'the sheet shows UPD-IN-PROGRESS').toContain('UPD-IN-PROGRESS')
        const p2 = await pressRestart(r, root, vb, 'U-B', { label: L.continueUpdate, n: CONTINUE_N, startIds })
        assertH(r, p2)
        expect(await waitT(r, p2), 'T').toEqual([])
        await confAp(r, p2)
        r.step(4)
      }),
    testBudgetMs(25 * MIN)
  )

  it(
    'K5: vB ended before its window; the nine confirmation reads; OD-1 (the older beside the newer)',
    () =>
      row('K5', async (r) => {
        const m = walk.manifest
        const root = r.root('A')
        const va = await vaReady(r, root, 'shell')
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root, va, 'U-B')
        await page(va).run('return await w.home()', 30_000)
        const p = await pressRestart(r, root, va, 'U-B')
        r.step(1)
        assertH(r, p)
        // 2 the AP vB stub ended by its id as soon as it shows (100 ms polls), before any window.
        const stub = await r.stubFrom(root, exeName(VB), p.at)
        const wins = await windowsOf(r.ps, treeOf(stub.pid, await processes(r.ps)).map((x) => x.pid))
        await r.kill(stub.pid, 'K5: vB before its window')
        r.run.time('AP vB stub seen to its kill', Date.now() - stub.created, root.leg)
        expect(wins.filter((w) => w.visible && w.title !== ''), 'no vB window before the kill').toEqual([])
        // The killed stub's leftover (#1043's cost, record's open item): its per-start folder stays (no stub to remove
        // it); its size, then CLEAN must remove it.
        await nap(1500)
        leftovers(r, p.at, 'the killed AP vB stub')
        const until = Date.now() + 60_000
        while (fs.existsSync(at(root, 'updates', 'applying')) && Date.now() < until) await nap(200)
        p.stop()
        expect(checkT(p.f, lines(r, p)), 'T').toEqual([])
        r.step(2)
        expect(fs.readFileSync(at(root, 'updates', 'unconfirmed.txt'), 'latin1').trim().split(/\s+/)[0], 'unconfirmed.txt names vB').toBe(VB)
        expect(fs.existsSync(at(root, 'updates', 'confirmed')), 'no confirmed/').toBe(false)
        expect(lines(r, p).filter((l) => isLine(l, appWriter, 'confirmed')), 'no confirmed line').toEqual([])
        expect(fs.readdirSync(at(root, 'updates')).filter((n) => n.startsWith('launch-count')), 'no launch-count file').toEqual([])
        r.step(3)
        // 4 read 9: a vB copy in sub\ is no drive app and confirms nothing.
        fs.mkdirSync(at(root, 'sub'))
        fs.copyFileSync(m.vB.exe, at(root, 'sub', exeName(VB)), fs.constants.COPYFILE_EXCL)
        const copy = await r.bare(root, at(root, 'sub', exeName(VB)))
        await nap(3000)
        expect(fs.existsSync(at(root, 'updates', 'confirmed')), 'read 9: the sub\\ copy confirms nothing').toBe(false)
        await r.quit(copy)
        await retryWhileHeld((t) => r.note(t), 'read 9: the sub\\ copy removed', () => fs.rmSync(at(root, 'sub'), { recursive: true, force: true }))
        r.step(4)
        // 5 read 1: two start files, each vB stub ended before its window: the count.
        // Each count starts with vB's exe free for writing, as the start file probes it: in the closing run of 2026-12-26
        // something still held the exe 1.6 s after the first stub had been killed, and start 2 read "in flight" and did not
        // count, which is §5.6's intended, safe side ("an exe held by a scanner"), not what this row counts.
        for (const n of [1, 2]) {
          await retryWhileHeld((t) => r.note(t), `vB\u{2019}s exe free for writing before the count, start ${n}`, () => fs.closeSync(fs.openSync(at(root, exeName(VB)), 'r+')))
          const offset = r.logCount(root)
          const t0 = Date.now()
          const sf = r.startFile(root)
          const s = await r.stubFrom(root, exeName(VB), t0)
          await r.kill(s.pid, `K5: the count, start ${n}`)
          await sf
          while (alive(s.pid)) await nap(100)
          await nap(1500)
          leftovers(r, t0, `the killed count start ${n}\u{2019}s stub`)
          await line(r, root, offset, (l) => new RegExp(`^\\S+ win32 counter n=${n}( |$)`).test(l), `counter n=${n}`, 10_000)
        }
        expect(fs.readFileSync(at(root, 'updates', 'launch-count.txt'), 'latin1').trim().split(/\s+/).slice(0, 2), 'read 1: launch-count.txt').toEqual(['2', VB])
        r.step(5)
        // 6 BX vB confirms (reads 2-5); "Updated to version" once; the Activity entry (read 6); read 7.
        const vb = await r.bare(root, at(root, exeName(VB)))
        await english(vb)
        await confBx(r, p, vb)
        expect(fs.readdirSync(at(root, 'updates')).filter((n) => n.startsWith('launch-count')), 'the count files are gone').toEqual([])
        expect(await settledBody(r, vb, '.gate-card', 'the gate'), 'the gate shows no "Updated to version"').not.toContain(L.updatedLead)
        await toShell(r, vb)
        await page(vb).run(`return await w.settingsTab(w.L.settings, ${JSON.stringify(en['settings.tab.diagnostics'])})`, 60_000)
        expect(await page(vb).run<string>(`return await w.activity(w.L.auditApplied)`, 60_000), 'read 6: the Activity entry').toContain(L.auditApplied)
        await page(vb).run('return await w.home()', 30_000)
        // Walk run 4: Home was read before its status read had drawn the notice; the notice is waited for, then counted.
        expect((await bodyHolding(r, vb, [L.updatedLead])).split(L.updatedLead).length - 1, 'Home shows "Updated to version" once').toBe(1)
        r.note(`dismiss: ${await page(vb).run<string>('return w.click(w.L.dismiss)', 30_000)}`)
        await nap(1000)
        expect(await body(vb), '\u{2715} hides it').not.toContain(L.updatedLead)
        await lockNow(vb)
        await toShell(r, vb)
        await page(vb).run('return await w.home()', 30_000)
        expect(await settledBody(r, vb, 'nav.sidebar button.brand.active', 'Home'), 'not back after Lock and unlock').not.toContain(L.updatedLead)
        await r.quit(vb)
        const vb2 = await r.bare(root, at(root, exeName(VB)))
        await english(vb2)
        await nap(3000)
        expect(lines(r, p).filter((l) => isLine(l, appWriter, 'confirmed')).length, 'read 7: one confirmed line').toBe(1)
        expect((await status(vb2)).drive.updated, 'read 7: updated is null').toBeNull()
        await r.quit(vb2)
        r.step(6)
        // 7 OD-1: vA beside vB: the third start mode; nothing written to the root.
        fs.copyFileSync(m.vA.exe, at(root, exeName(VA)), fs.constants.COPYFILE_EXCL)
        const listing = (): string => {
          const out: string[] = []
          const walkDir = (dir: string, rel: string): void => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
              const s = fs.statSync(join(dir, e.name))
              out.push(`${rel}${e.name}\t${e.isDirectory() ? 'd' : s.size}\t${s.mtimeMs}`)
              if (e.isDirectory()) walkDir(join(dir, e.name), `${rel}${e.name}\\`)
            }
          }
          walkDir(root.path, '')
          return out.sort().join('\n')
        }
        const l1 = listing()
        const old = await r.bare(root, at(root, exeName(VA)))
        await english(old)
        expect((await status(old)).drive.olderThanDrive?.version, 'OD-1: older than the drive').toBe(VB)
        const read = await supportRead(r, old, 'here').catch((err: unknown) => `no read: ${String(err)}`)
        expect(read, 'OD-1: the support copy').toContain('Reference: UPD-OLDER-THAN-DRIVE')
        expect(read, 'OD-1: the support copy checks no drive').toContain('Drive writable: not checked')
        const oldPids = treeOf(old.stubPid, await processes(r.ps)).map((x) => x.pid)
        r.note(`OD-1 quit: ${await untilQuit(r, 'OD-1 quit', () => page(old).run<string>('return w.finalClick(w.L.quitApp)', 30_000), (s) => String((s.data as { answered?: unknown }).answered))}`)
        const end = Date.now() + 60_000
        while (oldPids.some(alive) && Date.now() < end) await nap(200)
        expect(oldPids.some(alive), 'OD-1: the tree ended').toBe(false)
        expect(listing(), 'OD-1: nothing on the root changed').toBe(l1)
        // P11a walk run 3 (windows-2025): this unlink answered EPERM a moment after the tree had ended (Windows still held
        // the exe the stub ran from); the walk's own clean-up, so it is retried (retryWhileHeld).
        await retryWhileHeld((t) => r.note(t), 'OD-1: the vA copy removed', () => fs.unlinkSync(at(root, exeName(VA))))
        r.step(7)
      }),
    testBudgetMs(40 * MIN)
  )

  // A macOS-only row (bash.BASH_ONLY_ROWS): the Windows and Linux jobs skip it; it is no row of PART_ROWS.
  it('H4-mac: the app skills from the bundle, never from the drive (T8.3; T8.1\u{2019}s check 4)', (ctx) => {
    if (!(BASH && bash.BASH_OS === 'darwin')) ctx.skip('the macOS job\u{2019}s row')
    return bashRow('H4-mac', bashH4mac)
  }, testBudgetMs(20 * MIN))
})

// ---------------------------------------------------------------------------------------------------------------------
// Part 2: the edges

/** A mutant row: U-M<n> imported at the create form, its hold, the restart; the J-check of its row must go red. */
/** A script line's time of day from its `d=` stamp (the system's own date text: the time read as h:mm:ss and two
 *  decimals), in ms; NaN when it does not read so. */
function clockOf(line: string): number {
  const m = /d="[^"]*?(\d{1,2}):(\d{2}):(\d{2})[,.](\d{2})/.exec(line)
  if (m === null) return Number.NaN
  return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]) * 10
}

/**
 * The bound of one `:mvr` attempt against a held file on this box (F5): the builds' apply.cmd `:mvr` block, run with
 * HRA_MO=1 (250 attempts) on a scratch file held as M2 holds vA, timed from outside; milliseconds per attempt.
 */
async function mvrAttemptMs(r: Row): Promise<number> {
  const text = fs.readFileSync(join(walk.manifest.apply, 'apply.cmd'), 'latin1')
  const start = text.indexOf('\r\n:mvr\r\n')
  const end = start < 0 ? -1 : text.indexOf('\r\nexit /b 0\r\n', start)
  if (start < 0 || end < 0) throw new Error('M2: the builds\u{2019} apply.cmd has no :mvr block')
  const dir = aside(r)
  const src = join(dir, 'held.bin')
  const dst = join(dir, 'target.bin')
  fs.writeFileSync(src, 'm2 calibration', { flag: 'wx' })
  const script = join(dir, 'mvr-calibrate.cmd')
  const body = [
    '@echo off',
    'setlocal enableextensions disabledelayedexpansion',
    `set "HRA_MS=${src}"`,
    `set "HRA_MT=${dst}"`,
    'set "HRA_MO=1"',
    'set "HRA_MD="',
    'call :mvr',
    'if defined HRA_OK (echo moved) else echo held',
    'exit /b 0',
    text.slice(start + 2, end + '\r\nexit /b 0'.length),
    ':mvrc',
    'exit /b 0',
    ''
  ].join('\r\n')
  fs.writeFileSync(script, Buffer.from(body, 'latin1'), { flag: 'wx' })
  const hold = await r.hold(src, 'ReadWrite')
  try {
    const t0 = Date.now()
    const out = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/c', script], { encoding: 'latin1', windowsHide: true, timeout: 120_000 })
    const ms = Date.now() - t0
    const said = (out.stdout ?? '').trim()
    r.note(`M2 calibration: 250 :mvr attempts against a held file took ${ms} ms (${(ms / 250).toFixed(2)} ms each); the script said "${said}"`)
    if (said !== 'held') throw new Error(`M2 calibration: the held file ${said === 'moved' ? 'moved' : `gave "${said}"`}`)
    return ms / 250
  } finally {
    await hold.release()
    removeAside(r)
  }
}

async function mutantRow(r: Row, mutant: 'U-M1' | 'U-M2' | 'U-M3' | 'U-M4'): Promise<void> {
  const id: UpdateId = mutant
  const root = r.root('A')
  const perAttempt = mutant === 'U-M2' ? await mvrAttemptMs(r) : 0
  const va = await vaReady(r, root, 'create-form')
  await importUpdate(r, root, va, id, { open: L.gateUpdates })
  const target = mutant === 'U-M1' ? at(root, exeName(VA)) : mutant === 'U-M2' ? at(root, exeName(VA)) : mutant === 'U-M3' ? at(root, 'updates', 'staging', VB, 'files', exeName(VB)) : at(root, 'Start HilbertRaum.cmd')
  const hold = await r.hold(target, mutant === 'U-M1' ? 'Read' : 'ReadWrite')
  const p = await pressRestart(r, root, va, id)
  assertH(r, p)
  const w = applyWriter(VB)
  if (mutant === 'U-M1') {
    // F2: the mutant's J1 wait answers "free" at once, so the apply runs past the hold: a waited line with no attempt,
    // the journal line and journal.txt, while the old exe is still held. The real script stays parked in the wait
    // (no waited line), so this is J1's own problem, not its timeout's.
    const past = ['J1: a waited line', 'J1: a journal line', 'J1: applying/journal.txt exists']
    const until = Date.now() + 20_000
    let red = checkJ1(p.f, lines(r, p))
    while (!past.every((x) => red.includes(x)) && Date.now() < until) {
      await nap(500)
      red = checkJ1(p.f, lines(r, p))
    }
    r.note(`J1 says ${JSON.stringify(red)}`)
    expect(red, 'M1: J1 sees the apply run past the hold').toEqual(expect.arrayContaining(past))
    expect(red, 'M1: not J1\u{2019}s timeout').not.toContain('J1: a timeout line')
    expect(lines(r, p).find((l) => isLine(l, w, 'waited')), 'M1: the wait made no attempt').toMatch(/ waited attempts=0 /)
  } else if (mutant === 'U-M2') {
    const cmd = await applyCmd(r)
    // F5: the signature is the count the mutation changes: the first out-move's attempts, budget x 250 (7,500) in the
    // real script, 500 in the mutant (HRA_MO stays 2). No attempt is logged, so the count is the journal line to the
    // io-error line (both the script's own d= stamps; the out-move's retry is nearly all of it) over one attempt's time,
    // measured here before the press. 240 s covers the real script's whole retry.
    const io = await line(r, root, p.f.offset, (l) => isLine(l, w, 'io-error', 'step=out'), 'io-error step=out', 240_000)
    r.run.time('M2: press to io-error step=out', Date.now() - p.at, root.leg)
    r.note(io)
    const journal = lines(r, p).find((l) => isLine(l, w, 'journal', `mode=forward to=${VB}`))
    const span = journal === undefined ? Number.NaN : (clockOf(io) - clockOf(journal) + 86_400_000) % 86_400_000
    const attempts = span / perAttempt
    r.run.time('M2: the journal line to io-error step=out (d= stamps)', span, root.leg)
    r.note(`M2: the first out-move ran about ${Math.round(attempts)} attempts (${span} ms over ${perAttempt.toFixed(2)} ms each)`)
    expect(Number.isFinite(attempts), 'M2: the journal and io-error lines read').toBe(true)
    expect(attempts, 'M2: the first out-move made 500 attempts, not 7,500 (at least 250)').toBeGreaterThanOrEqual(250)
    expect(attempts, 'M2: the first out-move made 500 attempts, not 7,500 (fewer than 2,000)').toBeLessThan(2000)
    // K2's J2 check in full as well (rows.md J2): its facts, and the apply still parked 30 s later. After the
    // out-move's io-error the apply rolls back (journal.txt and unconfirmed.txt removed) and ends, so J2 is red.
    await nap(30_000)
    const red = [...checkJ2(p.f, lines(r, p)), ...(alive(cmd) ? [] : ['J2: the apply is not parked 30 s later (its cmd ended)'])]
    r.note(`J2 30 s later says ${JSON.stringify(red)}`)
    expect(red.length, 'M2: J2 goes red').toBeGreaterThan(0)
    expect(lines(r, p).some((l) => isLine(l, w, 'moved')), 'M2: nothing moved').toBe(false)
  } else if (mutant === 'U-M3') {
    await line(r, root, p.f.offset, (l) => isLine(l, w, 'moved', 'os=win32 dir=out'), 'moved dir=out', 200_000)
    await nap(2000)
    expect(checkJ3(p.f, lines(r, p)).length, 'M3: J3 goes red').toBeGreaterThan(0)
    expect(lines(r, p).some((l) => isLine(l, w, 'io-error', 'step=in')), 'M3: io-error step=in').toBe(true)
  } else {
    const launchers = await line(r, root, p.f.offset, (l) => isLine(l, w, 'launchers'), 'launchers', 200_000)
    // J4s is read for the notes only: the real script's run past a held start file ends the same way (a launchers
    // line, no park), so J4s red does not tell the mutant from it (F1).
    const red = checkJ4s(p.f, lines(r, p))
    r.note(`J4s says ${JSON.stringify(red)}; the apply's lines ${JSON.stringify(lines(r, p).filter((l) => l.startsWith(w)))}`)
    // F1: the mutant sets HRA_MO=0 for the start files' rename, and the bound is HRA_MO rounds of 250 attempts
    // (apply.cmd :mvr): no start file gets an attempt, so all four are deferred at once and none replaced, with no wait
    // after the in-move (D-20: 590 ms). The real script replaces the three free ones and defers the held one after its
    // 500 attempts.
    expect(launchers, 'M4: all four start files deferred, none replaced').toMatch(/ launchers replaced=0 deferred=4 /)
    const movedIn = lines(r, p).find((l) => isLine(l, w, 'moved') && l.includes(' dir=in '))
    const gap = movedIn === undefined ? null : (clockOf(launchers) - clockOf(movedIn) + 86_400_000) % 86_400_000
    r.note(`the launchers line ${gap === null ? 'with no in-move line' : `${gap} ms after the in-move (by the lines\u{2019} d= stamps)`}`)
    expect(gap, 'M4: an in-move line before the launchers line').not.toBeNull()
    expect(Number.isFinite(gap), 'M4: both lines\u{2019} d= stamps read').toBe(true)
    expect(gap, 'M4: no wait for the held start file (under 3 s after the in-move)').toBeLessThan(3000)
  }
  p.stop()
  for (const c of await r.applyCmds()) await r.kill(c.pid, `${mutant}: the end of the mutant row`)
  await hold.release()
}

// ---- D1 and OD-2's m3: the #888 save fault (rulings Q4)

/** A repo chat manifest with no weights on a scratch root: the selecting runtime factory starts the mock runtime for it
 *  (services/runtime/factory.ts:1042) once developer mode's leniency allows a missing model (registerModelIpc.ts). */
const MOCK_MODEL = 'qwen3-4b-instruct-2507-q4'
/** The root's policy for that leniency: unverified models allowed, no sha256 match (a packaged build's partial policy
 *  file is read over the strict posture). Updates keep their default (no `updates` key). */
const MOCK_POLICY = '{"workspace":{"encryption_required":true},"models":{"allow_unverified_models":true,"require_sha256_match":false}}'
/** The main file's PENDING byte (os_win.c), with RESERVED after it: the fault's first try. A WAL connection keeps its
 *  SHARED lock and writes through the -shm's locks, so these two are not expected to stop a save. */
const PENDING_BYTE = 0x40000000
/** SQLite's WAL write lock in the working copy's -shm (os_win.c: WIN_SHM_BASE = (22 + SQLITE_SHM_NLOCK) * 4 = 120;
 *  WAL_WRITE_LOCK is lock 0). Held by a walk process, every write waits the busy timeout (5000 ms, db.ts
 *  applyPragmasAndMigrations) and fails SQLITE_BUSY; reads go on. */
const SHM_WRITE_LOCK = 120

const D888 = {
  tryAgain: en['main.dialog.unsavedReview.tryAgain'],
  keepOpen: en['main.dialog.unsavedReview.keepOpen'],
  closeAnyway: en['main.dialog.unsavedReview.closeAnyway'],
  cancelUpdate: en['updates.restart.unsaved.cancel'],
  updateAnyway: en['updates.restart.unsaved.proceed']
}

/** The review a row edits, and the note it typed last (the one the next start must show). */
interface ReviewNote {
  reviewId: string
  last: string
}

/** A note typed into the review screen's first item note (the review store queues it; its debounce saves it). */
async function typeNote(app: AppRun, rv: ReviewNote, text: string): Promise<void> {
  await page(app).run(`const t = await w.until(() => document.querySelector('textarea.review-note-input'), 'the note field', 30000); return w.type(t, ${JSON.stringify(text)})`, 40_000)
  rv.last = text
}
/** Whether the DB holds `text` as an item's note within `ms` (a read: the fault holds no read). */
async function noteSaved(app: AppRun, rv: ReviewNote, text: string, ms: number): Promise<boolean> {
  return page(app).run<boolean>(
    `const end = Date.now() + ${ms}; for (;;) { const d = await window.api.getEvidenceReview(${JSON.stringify(rv.reviewId)}); if (d && d.items.some((i) => i.reviewerNote === ${JSON.stringify(text)})) return true; if (Date.now() > end) return false; await w.sleep(400) }`,
    ms + 30_000
  )
}

/** Every review's id (a page script). */
const ALL_REVIEWS = 'const ids = []; for (const c of await window.api.listConversations()) for (const s of await window.api.getEvidenceReviewSummariesForConversation(c.id)) ids.push(s.id); return ids'
/** Back into the newest review from Chat: Chat mounts with no conversation chosen (and its list collapsed in a narrow
 *  window: its "»" shows it), so the newest one in the list is opened first, then its answer's "Continue review"; the
 *  review screen if it is still open. */
const CONTINUE_REVIEW = `const want = ${JSON.stringify(en['review.action.continue'])}; const end = Date.now() + 30000; let picked = false; for (;;) { if (document.querySelector('textarea.review-note-input')) return picked ? 'picked the newest chat; the review screen' : 'the review screen'; const b = w.buttons(want).find((x) => !x.disabled); if (b) { b.click(); await w.until(() => document.querySelector('textarea.review-note-input'), 'the review screen', 30000); return picked ? 'picked the newest chat, then Continue review' : 'Continue review' } if (!picked) { const c = document.querySelector('.chat-conv-list .chat-conv'); if (c) { c.click(); picked = true } else { const show = document.querySelector('button.chat-list-show'); if (show) show.click() } } if (Date.now() > end) throw new Error('not found: Continue review (' + (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400) + ')'); await w.sleep(200) }`

/** A chat answer from the mock runtime, its review opened in the window ("Review evidence"), and a first note saved. */
async function reviewWithNote(r: Row, app: AppRun): Promise<ReviewNote> {
  const started = await page(app).run<string>(`await window.api.updateSettings({ developerMode: true }); return JSON.stringify(await window.api.startRuntime(${JSON.stringify(MOCK_MODEL)}))`, 120_000)
  r.note(`the mock runtime: ${started.slice(0, 160)}`)
  await page(app).run(`return await w.nav(${JSON.stringify(en['nav.chat'])})`, 30_000)
  // "Ask my documents": a review needs an answer with sources or a coverage label (isReviewEligible, #976).
  const sent = await page(app).run<string>(
    `const box = await w.until(() => document.querySelector('textarea.chat-input'), 'the composer', 30000); const mode = w.click(${JSON.stringify(en['chat.mode.documents'])}); await w.sleep(800); const box2 = document.querySelector('textarea.chat-input') || box; w.type(box2, 'What does the walk document say?'); await w.sleep(400); return mode + ' / ' + w.click(${JSON.stringify(en['chat.send.ask'])})`,
    40_000
  )
  r.note(`chat: ${sent}`)
  const before = await page(app).run<string[]>(ALL_REVIEWS, 30_000)
  const opened = await page(app)
    .run<string>(
      `const b = await w.until(() => w.buttons(${JSON.stringify(en['review.action.start'])}).find((x) => !x.disabled), 'Review evidence', 90000); b.click(); await w.until(() => document.querySelector('textarea.review-note-input'), 'the review screen', 60000); return 'opened'`,
      170_000
    )
    .catch(async (err: unknown) => {
      const seen = await page(app).eval<string>("JSON.stringify({ buttons: [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => (b.textContent || b.getAttribute('aria-label') || '?').trim()).slice(0, 60), text: document.body.innerText.slice(-1500) })", 20_000).catch(() => 'no read')
      throw new Error(`${String(err)}; the page: ${seen}`)
    })
  const reviewId = (await page(app).run<string[]>(ALL_REVIEWS, 30_000)).find((id) => !before.includes(id))
  if (reviewId === undefined) throw new Error('the review was not made')
  r.note(`review ${opened}: ${reviewId}`)
  const rv: ReviewNote = { reviewId, last: '' }
  const first = `walk note 0 ${Date.now()}`
  await typeNote(app, rv, first)
  expect(await noteSaved(app, rv, first, 15_000), 'the first note saves (no fault)').toBe(true)
  return rv
}

/** OD-2's m5 and part 5's S10 (Q17): a watch in the page that presses the slot's Quit as soon as it stands while the
 *  import copies (S-16's final-click signal first); `pressed: false` once the import went idle, or after 30 s. */
const M5_WATCH =
  "window.__m5 = (async () => { const end = Date.now() + 30000; const seen = []; for (;;) { const s = await window.api.updatesStatus(); const q = w.buttons(w.L.quitApp)[0]; const now = s.import.state + (q ? '+quit' : ''); if (seen[seen.length - 1] !== now) seen.push(now); if (q && s.import.state === 'copying') { w.signal('final-click', { pressed: true, seen }); q.click(); return { pressed: true, seen } } if (Date.now() > end || (s.import.state === 'idle' && seen.length > 2)) return { pressed: false, seen } ; await w.sleep(20) } })(); return 'watching'"

/** m5's end (OD-2, S10): once the next start's sweep has run, no staging folder without staged.json, no .incoming-*. */
async function noHalfImport(r: Row, root: Root, va: AppRun, what: string): Promise<void> {
  await page(va).run("const end = Date.now() + 60000; for (;;) { const s = await window.api.updatesStatus(); if (!(s.drive.kind === 'prepared' && s.drive.sweeping)) return 'ok'; if (Date.now() > end) return 'sweeping'; await w.sleep(250) }", 70_000)
  const updatesDir = at(root, 'updates')
  const staging = join(updatesDir, 'staging')
  const half = fs.existsSync(staging) ? fs.readdirSync(staging).filter((v) => !fs.existsSync(join(staging, v, 'staged.json'))) : []
  const incoming = fs.readdirSync(updatesDir).filter((n) => n.startsWith('.incoming-'))
  r.note(`${what}: after the next start: staging ${fs.existsSync(staging) ? fs.readdirSync(staging).join(', ') || 'empty' : 'absent'}; .incoming-* ${incoming.join(', ') || 'none'}`)
  expect(half, `${what}: no staging folder without staged.json`).toEqual([])
  expect(incoming, `${what}: .incoming-* gone at the next start`).toEqual([])
}

/** The #888 fault (Q4), tried in order on the scratch root's working copy: (1) the main file's PENDING and RESERVED
 *  bytes, (2) the -shm's WAL write lock. Each try types a note and reads whether it was saved. Answers the hold that
 *  makes a save fail (kept until the row releases it), or null, D1 then "not reached" with the tries logged. */
async function saveFault(r: Row, root: Root, app: AppRun, rv: ReviewNote): Promise<Awaited<ReturnType<Row['lockBytes']>> | null> {
  const db = at(root, 'workspace', 'hilbertraum.sqlite')
  r.note(`the working copy's folder: ${fs.readdirSync(at(root, 'workspace')).join(', ')}`)
  const tries: Array<[string, string, number, number]> = [
    ['the main file\u{2019}s PENDING and RESERVED bytes', db, PENDING_BYTE, 2],
    ['the -shm\u{2019}s WAL write lock (byte 120)', `${db}-shm`, SHM_WRITE_LOCK, 1]
  ]
  for (const [n, [what, file, offset, length]] of tries.entries()) {
    const hold = await r.lockBytes(file, offset, length)
    const text = `walk note try ${n + 1} ${Date.now()}`
    const t0 = Date.now()
    await typeNote(app, rv, text)
    const saved = await noteSaved(app, rv, text, 9_000)
    const line = await page(app).eval<string>(`[${JSON.stringify(en['review.autosave.error'])}, ${JSON.stringify(en['review.autosave.saved'])}, ${JSON.stringify(en['review.autosave.saving'])}].filter((x) => document.body.innerText.includes(x)).join(' | ')`, 30_000)
    r.note(`fault try (${what}): the save ${saved ? 'landed' : 'did not land'} within ${Date.now() - t0} ms; the screen says: ${line || 'nothing'}`)
    if (!saved) return hold
    await hold.release()
  }
  r.note('D1: not reached: no tried fault made the save fail within the bound (Q4); the unit rows stand')
  return null
}

/** The app log's last lines that name the update, a close or a save (window.api.getLogTail, as "Copy details for
 *  support" reads them). */
const appLogTail = (app: AppRun): Promise<string> =>
  page(app)
    .run<string>("const lines = await window.api.getLogTail(); return JSON.stringify(lines.filter((l) => /update|close|save|quit|handoff|busy|SQLITE/i.test(l)).slice(-30))", 30_000)
    .catch((err: unknown) => `no read: ${String(err)}`)

/** Presses the offer ("Restart and update") outside any dialog; the #888 box comes before the restart dialog. */
const pressOffer = (app: AppRun): Promise<string> =>
  page(app).run<string>("await w.until(() => w.outside(w.L.restart).length > 0, 'Restart and update', 60000); return w.click(w.L.restart)", 70_000)

/** The main window's handle (the visible Chromium window titled HilbertRaum). */
async function mainHwnd(r: Row, app: AppRun): Promise<number> {
  const all = await windowsOf(r.ps, [app.mainPid])
  const found = all.find((x) => x.visible && x.cls.startsWith('Chrome_WidgetWin') && x.title.includes('HilbertRaum'))
  if (found === undefined) throw new Error(`no main window: ${JSON.stringify(all.filter((x) => x.visible))}`)
  return found.hwnd
}

/** CF-83's native box after a hand-off with no acknowledgement (CE3, and part 4's UNC; at most 70 s): read from its own
 *  handle (a TaskDialog: its buttons are CCPushButtons, which UI Automation shows with no Invoke), its first button
 *  pressed once it shows; the app's tree then ends. Answers the box's title, texts and buttons. */
async function cf83Box(r: Row, app: AppRun, pids: number[], what: string): Promise<string[]> {
  const box = Date.now() + 70_000
  let boxText: string[] = []
  while (pids.some(alive) && Date.now() < box) {
    const found = (await uiaBoxes(r.ps, app.mainPid).catch(() => [] as NativeBox[])).find((x) => x.buttons.length > 0)
    if (found !== undefined && boxText.length === 0) {
      boxText = [found.title, ...found.texts, ...found.buttons]
      r.note(`${what}: the box: ${JSON.stringify(found)}`)
      r.note(`${what}: ${found.buttons[0]} pressed ${String(await uiaBoxPress(r.ps, app.mainPid, found.buttons[0]!))} (${lastBoxPress})`)
    }
    await nap(1000)
  }
  expect(boxText.length, `${what}: CF-83's box was read`).toBeGreaterThan(0)
  app.page?.close()
  app.page = null
  return boxText
}

/** Waits for a native box of the app that holds `button`. */
async function waitBox(r: Row, app: AppRun, button: string, ms: number): Promise<NativeBox> {
  const end = Date.now() + ms
  for (;;) {
    const boxes = await uiaBoxes(r.ps, app.mainPid).catch(() => [] as NativeBox[])
    const found = boxes.find((b) => b.buttons.includes(button))
    if (found !== undefined) return found
    if (Date.now() > end) throw new Error(`no box with "${button}" within ${ms} ms (boxes: ${JSON.stringify(boxes)})`)
    await nap(400)
  }
}

/** Watches what comes after a close and a press (D1 (c)): the update's #888 box is answered Cancel the update, the
 *  restart dialog its confirm, the close's #888 box Keep open; ends 8 s after the last event, or when the app ends.
 *  Answers the events in order. */
async function settleBoxes(r: Row, app: AppRun, ms: number): Promise<string> {
  const events: string[] = []
  const t0 = Date.now()
  let last = t0
  while (Date.now() - t0 < ms && alive(app.mainPid)) {
    const boxes = await uiaBoxes(r.ps, app.mainPid).catch(() => [] as NativeBox[])
    const update = boxes.find((b) => b.buttons.includes(D888.updateAnyway))
    const close = boxes.find((b) => b.buttons.includes(D888.closeAnyway))
    const dialog = await page(app)
      .eval<boolean>(`!!(document.querySelector('[role="alertdialog"]') && document.querySelector('[role="alertdialog"]').textContent.includes(${JSON.stringify(L.restartTitle)}))`, 10_000)
      .catch(() => false)
    if (update !== undefined) {
      events.push(`+${Date.now() - t0} ms the update's #888 box ${JSON.stringify(update.buttons)}: Cancel the update ${String(await uiaBoxPress(r.ps, app.mainPid, D888.cancelUpdate))}`)
      last = Date.now()
    } else if (close !== undefined) {
      events.push(`+${Date.now() - t0} ms the close's #888 box ${JSON.stringify(close.buttons)}: Keep open ${String(await uiaBoxPress(r.ps, app.mainPid, D888.keepOpen))}`)
      last = Date.now()
    } else if (dialog) {
      events.push(`+${Date.now() - t0} ms the restart dialog: ${await page(app).run<string>('return w.click(w.L.restart, w.restartDialog(), -1)', 20_000).catch((err: unknown) => String(err))}`)
      last = Date.now()
    } else if (events.length > 0 && Date.now() - last > 8000) break
    else if (events.length === 0 && Date.now() - t0 > 30_000) break
    await nap(600)
  }
  if (!alive(app.mainPid)) events.push(`+${Date.now() - t0} ms the app ended`)
  return events.length > 0 ? events.join('; ') : 'nothing came'
}

describe.runIf(part('2'))('update walk part 2: the edges', () => {
  partHooks('2')

  it('G0: the guards', () => row('G0', g0), testBudgetMs(5 * MIN))

  it(
    'R: the refusals and the control row R5',
    () =>
      row('R', async (r) => {
        const m = walk.manifest
        const root = r.root('A')
        const startIds = r.startFileIds(root)
        // R5 first: every named check on this root, no apply ever run, reports red (B12).
        const control = controlFacts(root, 0, startIds)
        for (const [name, check] of [['H', checkH], ['J1', checkJ1], ['J2', checkJ2], ['J3', checkJ3], ['J4s', checkJ4s], ['T', checkT], ['CONF', checkConf]] as const) {
          const problems = check(control, [])
          r.note(`R5 ${name}: ${problems.length} problems`)
          expect(problems.length, `R5: ${name} is red with no update`).toBeGreaterThan(0)
        }
        const va = await vaReady(r, root, 'shell')
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        // R1 a staged member changed after the import.
        await importUpdate(r, root, va, 'U-B')
        const member = at(root, 'updates', 'staging', VB, 'files', exeName(VB))
        const fd = fs.openSync(member, 'r+')
        const one = Buffer.alloc(1)
        fs.readSync(fd, one, 0, 1, 4096)
        one[0] = one[0]! ^ 0xff
        fs.writeSync(fd, one, 0, 1, 4096)
        fs.closeSync(fd)
        const offset1 = r.logCount(root)
        // A refusal shows no restart dialog: the press alone (w.restart would wait for the dialog).
        const said1 = await page(va).run<string>("await w.until(() => w.outside(w.L.restart).length > 0, 'Restart and update', 30000); return w.click(w.L.restart)", 40_000)
        r.note(`R1: ${said1}`)
        await line(r, root, offset1, (l) => isLine(l, appWriter, 'handoff-refused') && l.includes('code=UPD-FILE-DAMAGED-ON-DRIVE'), 'handoff-refused UPD-FILE-DAMAGED-ON-DRIVE', 60_000)
        expect(fs.existsSync(at(root, 'updates', 'staging', VB)), 'R1: staging removed').toBe(false)
        expect(fs.existsSync(at(root, 'updates', 'applying')), 'R1: no applying/').toBe(false)
        expect(await references(va), 'R1: the notice').toContain('UPD-FILE-DAMAGED-ON-DRIVE')
        r.step(1)
        // R2 a managed policy after the import.
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root, va, 'U-B')
        fs.writeFileSync(at(root, 'config', 'policy.json'), '{"workspace":{"encryption_required":true},"updates":{"allow_user_install":false}}')
        await lockNow(va)
        const offset2 = r.logCount(root)
        const said2 = await page(va).run<unknown>(
          "await w.until(() => w.outside(w.L.restart).length > 0, 'Restart and update', 30000); const s = w.click(w.L.restart); await w.sleep(4000); return { s, focus: document.activeElement ? document.activeElement.outerHTML.slice(0, 120) : null }",
          40_000
        )
        r.note(`R2: ${JSON.stringify(said2)}`)
        await line(r, root, offset2, (l) => isLine(l, appWriter, 'handoff-refused') && l.includes('code=UPD-POLICY-MANAGED'), 'handoff-refused UPD-POLICY-MANAGED', 30_000)
        expect(await references(va), 'R2: the refusal in the card\u{2019}s place').toContain('UPD-POLICY-MANAGED')
        expect(fs.existsSync(at(root, 'updates', 'applying')), 'R2: no applying/').toBe(false)
        fs.writeFileSync(at(root, 'config', 'policy.json'), '{"workspace":{"encryption_required":true}}')
        r.step(2)
        // R3 a deny-write ACL on updates\: the pre-check refuses before any lock (judged in the UI).
        const updates = join(root.dir, 'updates')
        const user = currentUser()
        // Write rights only (a read-only updates\): icacls's deny carries SYNCHRONIZE and denied every read of the folder
        // too, so the app read updates\ as no real folder and offered nothing.
        await denyWrites(r, updates, 'WriteData, AppendData, WriteExtendedAttributes, WriteAttributes, Delete, DeleteSubdirectoriesAndFiles')
        try {
          await toShell(r, va)
          // The window offers no Restart then (the folder's line stands in the offer's place, and the status offers
          // none), so the hand-off is called over CDP, as the row says; a confirm would be aborted at once.
          const s3 = await status(va)
          const staging = at(root, 'updates', 'staging')
          r.note(`R3: the status ${JSON.stringify(s3.drive).slice(0, 900)}; staging/ holds ${fs.existsSync(staging) ? fs.readdirSync(staging).join(', ') : 'nothing'}`)
          const said3 = await page(va).run<{ kind: string; refusal?: { code: string }; token?: string }>(`return await window.api.updatesHandoff({ action: 'restart', version: ${JSON.stringify(VB)} })`, 60_000)
          r.note(`R3: the hand-off answered ${JSON.stringify(said3)}`)
          if (said3.kind === 'confirm' && said3.token) await page(va).run(`return await window.api.updatesHandoff({ action: 'abort', confirmToken: ${JSON.stringify(said3.token)} })`, 30_000)
          expect(said3.refusal?.code, 'R3: the pre-check refusal').toMatch(/^UPD-CANT-WRITE-DRIVE$|^UPD-DRIVE-READ-ONLY$/)
          expect(await page(va).eval<boolean>("!!document.querySelector('nav.sidebar')", 10_000), 'R3: no lock').toBe(true)
          expect(fs.existsSync(at(root, 'updates', 'applying')), 'R3: no applying/').toBe(false)
        } finally {
          icacls([updates, '/remove:d', user])
        }
        r.step(3)
        await r.quit(va)
        // R4 a vA copy in sub\: no drive app.
        fs.mkdirSync(at(root, 'sub'))
        fs.copyFileSync(m.vA.exe, at(root, 'sub', exeName(VA)), fs.constants.COPYFILE_EXCL)
        const sub = await r.bare(root, at(root, 'sub', exeName(VA)))
        await english(sub)
        const s4 = await status(sub)
        r.note(`R4: drive ${s4.drive.kind}, offer ${JSON.stringify(s4.drive.offer ?? null)}`)
        if (s4.drive.offer) {
          // Offered (record §5.4 precondition row: the import and the staging stay allowed): the press is refused.
          await toShell(r, sub)
          await page(sub).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
          const offset4 = r.logCount(root)
          r.note(`R4 press: ${await page(sub).run<string>("await w.until(() => w.outside(w.L.restart).length > 0, 'Restart and update', 30000); return w.click(w.L.restart)", 40_000)}`)
          r.note(await line(r, root, offset4, (l) => isLine(l, appWriter, 'handoff-refused') && l.includes('code=UPD-NOT-DRIVE-APP'), 'handoff-refused UPD-NOT-DRIVE-APP', 30_000))
          expect(fs.existsSync(at(root, 'updates', 'applying')), 'R4: no applying/').toBe(false)
          expect(fs.existsSync(at(root, 'updates', 'staging', VB, 'staged.json')), 'R4: the update stays staged').toBe(true)
        }
        await r.quit(sub)
        await retryWhileHeld((t) => r.note(t), 'R4: the sub\\ copy removed', () => fs.rmSync(at(root, 'sub'), { recursive: true, force: true }))
        expect(fileSha(at(root, exeName(VA))), 'vA still at the root').toBe(m.vA.sha256)
        r.step(4)
      }),
    testBudgetMs(30 * MIN)
  )

  for (const id of ['U-M1', 'U-M2', 'U-M3', 'U-M4'] as const) {
    it(`${id.slice(2)}: the mutant goes red`, () => row(id.slice(2), (r) => mutantRow(r, id)), testBudgetMs(12 * MIN))
  }

  it(
    'X1: the refusing ends: incomplete (a member changed during J1) and io-error (a hold past the bound)',
    () =>
      row('X1', async (r) => {
        const m = walk.manifest
        // (a)
        const root = r.root('A', { suffix: 'a' })
        const va = await vaReady(r, root, 'create-form')
        await importUpdate(r, root, va, 'U-B', { open: L.gateUpdates })
        const hold = await r.hold(at(root, exeName(VA)), 'Read')
        const p = await pressRestart(r, root, va, 'U-B')
        assertH(r, p)
        expect(checkJ1(p.f, lines(r, p)), 'J1').toEqual([])
        const member = at(root, 'updates', 'staging', VB, 'files', exeName(VB))
        fs.truncateSync(member, fs.statSync(member).size - 1)
        await hold.release()
        await line(r, root, p.f.offset, (l) => isLine(l, applyWriter(VB), 'result', 'code=incomplete'), 'result code=incomplete', 200_000)
        const old = await r.appFrom(root, exeName(VA), p.at, 'AP')
        p.stop()
        await r.quit(old)
        const va2 = await r.bare(root, at(root, exeName(VA)))
        await english(va2)
        expect((await status(va2)).drive.outcome?.code, '(a) the notice').toBe('UPD-INCOMPLETE')
        expect(fileSha(at(root, exeName(VA))), '(a) vA at the root').toBe(m.vA.sha256)
        await r.quit(va2)
        r.step(1)
        // (b)
        const rootB = r.root('A', { suffix: 'b' })
        const vb0 = await vaReady(r, rootB, 'create-form')
        await importUpdate(r, rootB, vb0, 'U-B', { open: L.gateUpdates })
        const holdB = await r.hold(at(rootB, 'updates', 'staging', VB, 'files', exeName(VB)), 'ReadWrite')
        const pb = await pressRestart(r, rootB, vb0, 'U-B')
        assertH(r, pb)
        await line(r, rootB, pb.f.offset, (l) => isLine(l, applyWriter(VB), 'moved', 'os=win32 dir=out'), 'moved dir=out', 200_000)
        expect(checkJ3(pb.f, lines(r, pb)), 'J3 while held').toEqual([])
        await line(r, rootB, pb.f.offset, (l) => isLine(l, applyWriter(VB), 'io-error', 'step=in'), 'io-error step=in', 60_000)
        const oldB = await r.appFrom(rootB, exeName(VA), pb.at, 'AP')
        await holdB.release()
        pb.stop()
        expect(fileSha(at(rootB, exeName(VA))), '(b) vA back at the root').toBe(m.vA.sha256)
        expect(lastResultLines(rootB).pop()?.startsWith('io-error '), '(b) last-result io-error').toBe(true)
        await r.quit(oldB)
        const va3 = await r.bare(rootB, at(rootB, exeName(VA)))
        await english(va3)
        expect((await status(va3)).drive.outcome?.code, '(b) the notice').toBe('UPD-IO-ERROR')
        await r.quit(va3)
        r.step(2)
      }),
    testBudgetMs(30 * MIN)
  )

  it(
    'CE3: a helper that never acknowledges; the cap; CE-2',
    () =>
      row('CE3', async (r) => {
        const m = walk.manifest
        const noAckBox = (app: AppRun, pids: number[], what: string): Promise<string[]> => cf83Box(r, app, pids, what)
        const root = r.root('A')
        const va = await vaReady(r, root, 'shell')
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root, va, 'U-N')
        let app = va
        for (let n = 1; n <= 4; n++) {
          if (n > 1) {
            const offStart = r.logCount(root)
            app = await r.bare(root, at(root, exeName(VA)))
            await english(app)
            await toShell(r, app)
            // Home: the notice's "Try again on this computer" stands only where the offer does not (record §5.7 "The
            // outcome notices' buttons"); Settings → Updates holds the in-progress line with "Continue the update".
            await page(app).run('return await w.home()', 30_000)
            const outcome = (await status(app)).drive.outcome
            expect(outcome?.code, `start ${n}: the notice`).toBe('UPD-HELPER-BLOCKED')
            r.note(`start ${n}: retry ${JSON.stringify(outcome?.params ?? null)}; offers ${JSON.stringify(await page(app).run('return w.offers()', 30_000))}`)
            if (n === 4) {
              expect(outcome?.params?.retry, 'the fourth start: no "Try again on this computer"').toBe(false)
              // A3 (b) (record §5.4 "A3"): only a hand-off's names, no `started`, every try spent, no live lock: this
              // drive-aware start removes applying/.
              const removed = r.since(root, offStart).filter((l) => /^\S+ win32 applying-removed /.test(l))
              r.note(`start 4: applying/ ${fs.existsSync(at(root, 'updates', 'applying')) ? 'stands' : 'gone'}; ${JSON.stringify(removed)}`)
              expect(removed.some((l) => l.includes(`version=${VB} reason=stuck`)), 'start 4: applying-removed reason=stuck (A3 (b))').toBe(true)
              expect(fs.existsSync(at(root, 'updates', 'applying')), 'start 4: applying/ removed').toBe(false)
              await r.quit(app)
              break
            }
          }
          const offset = r.logCount(root)
          const label = n === 1 ? L.restart : L.helperRetry
          const t0 = Date.now()
          r.pressedAt ??= t0
          const pids = treeOf(app.stubPid, await processes(r.ps)).map((x) => x.pid)
          // After "Try again on this computer" the confirm reads the label of the offer whose call it makes: "Continue the
          // update" while applying/ stands (record §5.4 "The restart dialog").
          const confirmLabel = n === 1 ? L.restart : L.continueUpdate
          const said = await page(app).run<RestartSaid>(`return await w.restart(${JSON.stringify(label)}, 'confirm', 180000, 30000, ${JSON.stringify(confirmLabel)})`, 240_000)
          r.note(`press ${n}: ${JSON.stringify(said)}`)
          expect(said.dialogButtons, `press ${n}: the restart dialog\u{2019}s buttons`).toEqual([L.notNow, confirmLabel])
          await line(r, root, offset, (l) => isLine(l, appWriter, 'handoff-no-ack', `version=${VB} code=UPD-HELPER-BLOCKED`), 'handoff-no-ack', 30_000)
          await noAckBox(app, pids, `press ${n}`)
          r.run.time(`CE3 press ${n} to the app gone`, Date.now() - t0, root.leg)
          expect(pids.some(alive), `press ${n}: the app exits after the box`).toBe(false)
          expect(r.since(root, offset).filter((l) => isLine(l, appWriter, 'handoff-started')), 'no handoff-started').toEqual([])
          expect(fs.existsSync(at(root, 'updates', 'applying', `finish-${n}`)), `finish-${n}`).toBe(true)
          expect(lastResultLines(root).pop()?.startsWith(`helper-blocked ${VB} `), 'the last result helper-blocked').toBe(true)
        }
        expect(fileSha(at(root, exeName(VA))), 'vA still at the root').toBe(m.vA.sha256)
        r.step(3)
        // 4 CE-2 on root A2: A3 (b) removed root A's applying/ at its fourth start, so CE-2 takes a folder of its own: U-N,
        //   one hand-off (finish-1, no `started`), then no create or write on updates\applying\: the start file falls
        //   through (one line), and vA starts from it.
        const root2 = r.root('A', { suffix: '2' })
        const v2 = await vaReady(r, root2, 'shell')
        await page(v2).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root2, v2, 'U-N')
        const offset2 = r.logCount(root2)
        const pids2 = treeOf(v2.stubPid, await processes(r.ps)).map((x) => x.pid)
        r.note(`CE-2's hand-off: ${JSON.stringify(await page(v2).run<RestartSaid>(`return await w.restart(${JSON.stringify(L.restart)}, 'confirm')`, 240_000))}`)
        await line(r, root2, offset2, (l) => isLine(l, appWriter, 'handoff-no-ack', `version=${VB} code=UPD-HELPER-BLOCKED`), 'handoff-no-ack', 30_000)
        await noAckBox(v2, pids2, 'CE-2\u{2019}s hand-off')
        expect(pids2.some(alive), 'CE-2: the app exits after the box').toBe(false)
        expect(fs.existsSync(at(root2, 'updates', 'applying', 'finish-1')), 'CE-2: applying/ stands with finish-1').toBe(true)
        const applying = join(root2.dir, 'updates', 'applying')
        const user = currentUser()
        // No create or write (icacls's deny would carry SYNCHRONIZE and deny reads too).
        await denyWrites(r, applying, 'WriteData, AppendData, WriteExtendedAttributes, WriteAttributes')
        try {
          const offset = r.logCount(root2)
          const sf = await sfApp(r, root2, exeName(VA))
          await line(r, root2, offset, (l) => /^\S+ win32 launcher-fallthrough reason=marker-not-created/.test(l), 'launcher-fallthrough', 10_000)
          const falls = r.since(root2, offset).filter((l) => /^\S+ win32 launcher-fallthrough /.test(l))
          r.note(`CE-2: ${JSON.stringify(falls)}`)
          expect(falls.length, 'CE-2: one fall-through line').toBe(1)
          expect((await r.applyCmds()).length, 'CE-2: no resume console').toBe(0)
          await r.quit(sf.app)
        } finally {
          icacls([applying, '/remove:d', user])
        }
        expect(fileSha(at(root2, exeName(VA))), 'CE-2: vA still at the root').toBe(m.vA.sha256)
        r.step(4)
      }),
    testBudgetMs(30 * MIN)
  )

  it(
    'D1: the #888 dialogs through a held scratch DB (Q4)',
    () =>
      row('D1', async (r) => {
        const m = walk.manifest
        const root = r.root('A')
        fs.writeFileSync(at(root, 'config', 'policy.json'), MOCK_POLICY)
        const va = await vaReady(r, root, 'shell')
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root, va, 'U-B')
        const rv = await reviewWithNote(r, va)
        r.step(1)
        const fault = await saveFault(r, root, va, rv)
        if (fault === null) return
        r.step(2)
        // (a) Restart → the update's #888 box; the four closes tried; then its Keep open ("Cancel the update").
        await page(va).run('return await w.home()', 60_000)
        const offA = r.logCount(root)
        r.note(`(a) press: ${await pressOffer(va)}`)
        const boxA = await waitBox(r, va, D888.updateAnyway, 90_000).catch(async (err: unknown) => {
          const text = await page(va).eval<string>("document.body.innerText.slice(0, 1500) + ' | dialog: ' + (document.querySelector('[role=\"alertdialog\"]') ? document.querySelector('[role=\"alertdialog\"]').textContent : 'none')", 20_000).catch(() => 'no read')
          r.note(`(a) no box: the page: ${text.replace(/\s+/g, ' ')}; the log since the press: ${JSON.stringify(r.since(root, offA))}; windows: ${JSON.stringify((await windowsOf(r.ps, [va.mainPid])).filter((x) => x.visible))}`)
          r.note(`(a) the app log's tail: ${await appLogTail(va)}`)
          throw err
        })
        r.note(`(a) the update's #888 box: ${JSON.stringify(boxA)}`)
        expect(boxA.buttons, '(a) the box\u{2019}s buttons').toEqual(expect.arrayContaining([D888.tryAgain, D888.cancelUpdate, D888.updateAnyway]))
        const mainWin = await mainHwnd(r, va)
        const boxWin = async (): Promise<number> => (await windowsOf(r.ps, [va.mainPid])).find((x) => x.visible && x.cls === '#32770')?.hwnd ?? mainWin
        const tries: Array<[string, () => Promise<string>]> = [
          ['the X (WM_CLOSE to the main window)', () => postClose(r.ps, mainWin, 'close')],
          ['the taskbar\u{2019}s Close window (SC_CLOSE to the main window)', () => postClose(r.ps, mainWin, 'sysclose')],
          ['Ctrl+Q (real keys, the box in front)', async () => keyChord(r.ps, va.mainPid, await boxWin(), 'ctrl-q')],
          ['Alt+F4 (real keys, the box in front)', async () => keyChord(r.ps, va.mainPid, await boxWin(), 'alt-f4')]
        ]
        let boxOpen = true
        for (const [what, act] of tries) {
          if (!boxOpen) break
          const off = r.logCount(root)
          const t0 = Date.now()
          const said = await act()
          // Watched for up to 9 s (the close's save waits up to its 8 s bound before its own box): each try's effect is its own.
          let boxes: NativeBox[] = []
          let closeBoxAt = -1
          while (Date.now() - t0 < 9000) {
            await nap(250)
            boxes = await uiaBoxes(r.ps, va.mainPid).catch((err: unknown): NativeBox[] => [{ hwnd: 0, title: String(err), texts: [], buttons: [] }])
            if (!boxes.some((b) => b.buttons.includes(D888.updateAnyway))) break
            if (boxes.some((b) => b.buttons.includes(D888.closeAnyway))) {
              closeBoxAt = Date.now() - t0
              break
            }
            if (!alive(va.mainPid)) break
          }
          boxOpen = boxes.some((b) => b.buttons.includes(D888.updateAnyway))
          const seen = closeBoxAt >= 0 ? `the close\u{2019}s own #888 box at +${closeBoxAt} ms` : `watched ${Date.now() - t0} ms`
          r.note(`(a) ${what}: ${said}; then (${seen}): the app ${alive(va.mainPid) ? 'runs' : 'is gone'}, boxes ${JSON.stringify(boxes)}, new log lines ${JSON.stringify(r.since(root, off))}`)
          if (closeBoxAt >= 0) {
            r.note(`(a) ${what}: the close\u{2019}s box answered Keep open: ${String(await uiaBoxPress(r.ps, va.mainPid, D888.keepOpen))}`)
            await nap(1500)
          }
        }
        expect(alive(va.mainPid), '(a) the app survives the four tries').toBe(true)
        // A close's own #888 box a try started is kept open first (recorded), then the update's box gets its Keep open.
        const after = await uiaBoxes(r.ps, va.mainPid).catch(() => [] as NativeBox[])
        if (after.some((b) => b.buttons.includes(D888.closeAnyway))) r.note(`(a) a close's box stood after the tries: Keep open ${String(await uiaBoxPress(r.ps, va.mainPid, D888.keepOpen))}`)
        // A try that answered the update's box (Alt+F4: the box's cancel) wrote the one handoff-aborted line; the Keep open
        // of the box asked again then writes none, since a second handoff-aborted in a row is not logged (record :1571).
        const abortedByTry = !boxOpen
        if (abortedByTry) {
          const lines = r.since(root, offA)
          r.note(`(a) the update's box was answered by a try (log since the press: ${JSON.stringify(lines)}); asked again for its Keep open`)
          expect(lines.filter((l) => isLine(l, appWriter, 'handoff-aborted')).length, '(a) one handoff-aborted line (the try\u{2019}s)').toBe(1)
          await nap(2000)
          r.note(`(a) press again: ${await pressOffer(va)}`)
          await waitBox(r, va, D888.updateAnyway, 90_000)
        }
        const offK = r.logCount(root)
        const cancelled = await uiaBoxPress(r.ps, va.mainPid, D888.cancelUpdate)
        r.note(`(a) Cancel the update: ${lastBoxPress}`)
        expect(cancelled, '(a) Keep open (Cancel the update) pressed').toBe(true)
        await nap(3000)
        r.note(`(a) after Keep open: ${JSON.stringify(r.since(root, offK))}`)
        expect(r.since(root, offK).filter((l) => isLine(l, appWriter, 'handoff-aborted')).length, abortedByTry ? '(a) no second handoff-aborted in a row (record :1571)' : '(a) one handoff-aborted line').toBe(abortedByTry ? 0 : 1)
        expect(fs.existsSync(at(root, 'updates', 'applying')), '(a) no applying/').toBe(false)
        const t0 = Date.now()
        const st = await status(va)
        r.note(`(a) a status read answered in ${Date.now() - t0} ms (handoff ${JSON.stringify(st.handoff)})`)
        expect(Date.now() - t0, '(a) reads are not held').toBeLessThan(15_000)
        expect(st.handoff ?? null, '(a) status.handoff is null again').toBeNull()
        r.step(3)
        // (b) Restart again (not busy: the box comes again) → Update anyway → the restart dialog → its confirm → the quit's
        //     save fails again → the close's own #888 box → Keep open: the update is called off.
        const offB = r.logCount(root)
        r.note(`(b) press: ${await pressOffer(va)}`)
        await waitBox(r, va, D888.updateAnyway, 90_000)
        expect(await uiaBoxPress(r.ps, va.mainPid, D888.updateAnyway), '(b) Update anyway pressed').toBe(true)
        const confirmB = await page(va).run<string>('const d = await w.until(() => w.restartDialog(), \'the restart dialog\', 60000); return w.click(w.L.restart, d, -1)', 70_000)
        r.note(`(b) the restart dialog: ${confirmB}`)
        const boxB = await waitBox(r, va, D888.closeAnyway, 60_000)
        r.note(`(b) the close's #888 box: ${JSON.stringify(boxB)}`)
        expect(boxB.buttons, '(b) the close\u{2019}s own labels').toEqual(expect.arrayContaining([D888.tryAgain, D888.keepOpen, D888.closeAnyway]))
        expect(await uiaBoxPress(r.ps, va.mainPid, D888.keepOpen), '(b) Keep open pressed').toBe(true)
        await nap(5000)
        r.note(`(b) after Keep open: ${JSON.stringify(r.since(root, offB))}`)
        expect(alive(va.mainPid), '(b) the app stays').toBe(true)
        expect(fs.existsSync(at(root, 'updates', 'applying')), '(b) the update is called off: no applying/').toBe(false)
        expect(r.since(root, offB).filter((l) => isLine(l, appWriter, 'handoff-spawned')), '(b) no handoff-spawned').toEqual([])
        r.step(4)
        // (c) A plain close already saving (the X while the slowed save runs), then Restart and its confirm: recorded.
        const offC = r.logCount(root)
        r.note(`(c) the X: ${await postClose(r.ps, mainWin, 'close')}`)
        await nap(800)
        r.note(`(c) press: ${await pressOffer(va)}`)
        r.note(`(c) what the close decides: ${await settleBoxes(r, va, 60_000)}`)
        r.note(`(c) log lines: ${JSON.stringify(r.since(root, offC))}`)
        expect(fs.existsSync(at(root, 'updates', 'applying')), '(c) no applying/').toBe(false)
        r.step(5)
        // (d) The fault off; a plain quit: the save lands, the process ends; the next start shows the note.
        await fault.release()
        r.note('(d) the fault is off')
        const appAlive = alive(va.mainPid)
        if (appAlive) {
          const pids = treeOf(va.stubPid, await processes(r.ps)).map((x) => x.pid)
          const q = await keyChord(r.ps, va.mainPid, await mainHwnd(r, va), 'ctrl-q')
          let end = Date.now() + 10_000
          while (pids.some(alive) && Date.now() < end) await nap(200)
          r.note(`(d) Ctrl+Q: ${q}; the app ${pids.some(alive) ? 'still runs (no quit key on Windows): the X instead' : 'ended'}`)
          if (pids.some(alive)) {
            r.note(`(d) the X: ${await postClose(r.ps, await mainHwnd(r, va), 'close')}`)
            end = Date.now() + 60_000
            while (pids.some(alive) && Date.now() < end) await nap(200)
          }
          expect(pids.some(alive), '(d) the plain quit ends the process').toBe(false)
          va.page?.close()
          va.page = null
        } else r.note('(d) the app had already ended in (c)')
        const va2 = await r.bare(root, at(root, exeName(VA)))
        await english(va2)
        await toShell(r, va2)
        const notes = await page(va2).run<string[]>(`const d = await window.api.getEvidenceReview(${JSON.stringify(rv.reviewId)}); return d ? d.items.map((i) => i.reviewerNote || '') : []`, 30_000)
        r.note(`(d) the notes after the next start: ${JSON.stringify(notes)}`)
        expect(notes, '(d) the next start shows the note').toContain(rv.last)
        expect(fileSha(at(root, exeName(VA))), 'vA stays at the root').toBe(m.vA.sha256)
        expect(fileSha(at(root, 'updates', 'staging', VB, 'files', exeName(VB))), 'vB staged and unchanged').toBe(m.vB.sha256)
        await r.quit(va2)
        r.step(6)
      }),
    testBudgetMs(30 * MIN)
  )

  it(
    'OD-2: a later "yes" while unlocked: the slot and its Quit',
    () =>
      row('OD-2', async (r) => {
        const m = walk.manifest
        const root = r.root('A')
        fs.writeFileSync(at(root, 'config', 'policy.json'), MOCK_POLICY)
        const vbAt = at(root, exeName(VB))
        const vbOn = (): void => {
          if (!fs.existsSync(vbAt)) fs.copyFileSync(m.vB.exe, vbAt, fs.constants.COPYFILE_EXCL)
        }
        /** Right after vA's process ended (`next`): the walk's own setup between measurements. */
        const vbOff = async (): Promise<void> => {
          if (fs.existsSync(vbAt)) await retryWhileHeld((t) => r.note(t), 'vB taken off the root', () => fs.unlinkSync(vbAt))
        }
        /** The app's tree has ended within 60 s. */
        const ends = async (app: AppRun, pids: number[], what: string): Promise<number> => {
          const t0 = Date.now()
          while (pids.some(alive) && Date.now() - t0 < 60_000) await nap(200)
          expect(pids.some(alive), `${what}: the process ends`).toBe(false)
          app.page?.close()
          app.page = null
          return Date.now() - t0
        }
        /** "Between measurements": vB off the root, BX vA, unlock, the mock runtime again (for the chat). */
        const next = async (): Promise<AppRun> => {
          await vbOff()
          const app = await r.bare(root, at(root, exeName(VA)))
          await english(app)
          await toShell(r, app)
          return app
        }
        /** vB back on the root, then Home until its slot shows the older-than-drive notice's Quit (the status read: Home
         *  reads the status as it mounts, so a window already on Home goes to Chat and back, as a user would). */
        const yesOnHome = async (app: AppRun, what: string): Promise<void> => {
          vbOn()
          const t0 = Date.now()
          const detour = await page(app).run<boolean>(`if (!document.querySelector('nav.sidebar button.brand.active')) return false; await w.nav(${JSON.stringify(en['nav.chat'])}); return true`, 30_000)
          if (detour) r.note(`${what}: Home was showing: to Chat and back for the window's next status read`)
          await page(app).run('return await w.home()', 30_000)
          const ms = await page(app).run<number>("const t0 = Date.now(); await w.until(() => w.buttons(w.L.quitApp).length > 0, 'the slot’s Quit', 30000); return Date.now() - t0", 40_000)
          r.note(`${what}: the slot shows the older-than-drive notice ${ms} ms after Home (${Date.now() - t0} ms after vB was put back)`)
        }
        /** The timed press: the note typed on the review screen, Home, the slot's Quit as soon as it is there (m3: up to
         *  30 s, since a save held by the fault blocks main for its busy timeout, 5 s, at each try). */
        const typeThenQuit = async (app: AppRun, rv: ReviewNote, text: string, quitWaitMs = 5000): Promise<{ msAfterEdit: number; clicked: string }> => {
          rv.last = text
          return untilQuit(
            r,
            'the slot\u{2019}s Quit after the note',
            () =>
              page(app).run<{ msAfterEdit: number; clicked: string }>(
                `const t = await w.until(() => document.querySelector('textarea.review-note-input'), 'the note field', 30000); w.type(t, ${JSON.stringify(text)}); const t0 = Date.now(); document.querySelector('nav.sidebar button.brand').click(); const q = await w.until(() => w.buttons(w.L.quitApp)[0], 'the slot’s Quit', ${quitWaitMs}); const said = { msAfterEdit: Date.now() - t0, clicked: 'clicked Quit HilbertRaum' }; w.signal('final-click', said); q.click(); return said`,
                quitWaitMs + 15_000
              ),
            (s) => s.data as { msAfterEdit: number; clicked: string }
          )
        }
        // 1 The later yes while in Chat: vB put on the root, then Home → Settings: where and when the notice shows.
        let va = await vaReady(r, root, 'shell')
        await page(va).run(`return await w.nav(${JSON.stringify(en['nav.chat'])})`, 30_000)
        vbOn()
        const t0 = Date.now()
        await page(va).run('return await w.home()', 30_000)
        const onHome = await page(va).run<boolean>("const end = Date.now() + 5000; for (;;) { if (w.buttons(w.L.quitApp).length > 0) return true; if (Date.now() > end) return false; await w.sleep(100) }", 20_000)
        r.note(`1: Home ${onHome ? 'shows' : 'does not show'} the notice ${Date.now() - t0} ms after vB was put on the root`)
        await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        const s = await page(va).run<Status>("const end = Date.now() + 30000; for (;;) { const s = await window.api.updatesStatus(); if ((s.drive.olderThanDrive) || Date.now() > end) return s; await w.sleep(500) }", 40_000)
        const inSettings = await page(va).run<boolean>("return w.buttons(w.L.quitApp).length > 0", 10_000)
        r.note(`1: Settings → Updates ${inSettings ? 'shows' : 'does not show'} it; the status's yes ${JSON.stringify(s.drive.olderThanDrive ?? null)} after ${Date.now() - t0} ms`)
        expect(s.drive.olderThanDrive?.version, 'the slot learns the later yes').toBe(VB)
        expect(fs.existsSync(at(root, 'updates', 'applying')), 'no applying/').toBe(false)
        r.step(1)
        // m1: a note edited less than 600 ms before the slot's Quit: the save lands before the lock; the process ends.
        const rv1 = await reviewWithNote(r, va)
        await yesOnHome(va, 'm1')
        await page(va).run(`return await w.nav(${JSON.stringify(en['nav.chat'])})`, 30_000)
        r.note(`m1: back in the review: ${await page(va).run<string>(CONTINUE_REVIEW, 40_000)}`)
        let pids = treeOf(va.stubPid, await processes(r.ps)).map((x) => x.pid)
        const m1 = await typeThenQuit(va, rv1, `walk note m1 ${Date.now()}`)
        r.note(`m1: ${JSON.stringify(m1)}`)
        r.run.time('OD-2 m1 the slot’s Quit to the process gone', await ends(va, pids, 'm1'), root.leg)
        va = await next()
        expect(await noteSaved(va, rv1, rv1.last, 5_000), 'm1: the next start shows the note').toBe(true)
        r.step(2)
        // m3 (Q4): the save fails → #888 (the close's box) → Keep open → the app stays usable.
        const rv3 = await reviewWithNote(r, va)
        await yesOnHome(va, 'm3')
        await page(va).run(`return await w.nav(${JSON.stringify(en['nav.chat'])})`, 30_000)
        r.note(`m3: back in the review: ${await page(va).run<string>(CONTINUE_REVIEW, 40_000)}`)
        const fault = await r.lockBytes(`${at(root, 'workspace', 'hilbertraum.sqlite')}-shm`, SHM_WRITE_LOCK, 1)
        const m3 = await typeThenQuit(va, rv3, `walk note m3 ${Date.now()}`, 30_000)
        r.note(`m3: ${JSON.stringify(m3)}`)
        const box3 = await waitBox(r, va, D888.closeAnyway, 60_000).catch(async (err: unknown) => {
          r.note(`m3: no box: ${String(err)}; the app ${alive(va.mainPid) ? 'runs' : 'is gone'}; log ${await appLogTail(va)}`)
          throw err
        })
        r.note(`m3: the #888 box: ${JSON.stringify(box3)}`)
        expect(await uiaBoxPress(r.ps, va.mainPid, D888.keepOpen), 'm3: Keep open pressed').toBe(true)
        await nap(3000)
        expect(alive(va.mainPid), 'm3: the app stays').toBe(true)
        const usable = await page(va).run<string>("await w.home(); const s = await window.api.updatesStatus(); return 'home ' + !!document.querySelector('nav.sidebar') + ', status ' + s.drive.kind", 60_000)
        r.note(`m3: after Keep open: ${usable}`)
        expect(usable, 'm3: the app usable').toContain('home true')
        await fault.release()
        await r.quit(va)
        va = await next()
        expect(await noteSaved(va, rv3, rv3.last, 5_000), 'm3: the note saved at the plain quit after the fault').toBe(true)
        r.step(3)
        // m4: the slot's Quit pressed while Lock now tears down: one quit, the process ends, the data intact.
        await yesOnHome(va, 'm4')
        pids = treeOf(va.stubPid, await processes(r.ps)).map((x) => x.pid)
        const m4 = await untilQuit<unknown>(
          r,
          'm4',
          () =>
            page(va).run<unknown>(
              "const t0 = Date.now(); w.click(w.L.lockNow); const seen = []; for (;;) { const q = w.buttons(w.L.quitApp)[0]; const gate = !!document.querySelector('.gate-card'); if (q) { const said = { pressedAfterLockMs: Date.now() - t0, gate, seen }; w.signal('final-click', said); q.click(); return said } seen.push(gate ? 'gate' : 'shell'); if (Date.now() - t0 > 20000) return { pressedAfterLockMs: null, seen: seen.slice(-10) }; await w.sleep(10) }",
              30_000
            ),
          (s) => s.data
        ).catch((err: unknown) => `the page ended: ${String(err)}`)
        // F14: m4 names its path; only the Quit pressed while the shell still stood (Lock's teardown) is m4's.
        const m4Said = typeof m4 === 'object' && m4 !== null ? (m4 as { pressedAfterLockMs?: number | null; gate?: boolean }) : null
        const m4Path =
          m4Said === null ? 'the page ended before it answered' : typeof m4Said.pressedAfterLockMs !== 'number' ? 'not pressed within 20 s' : m4Said.gate === true ? 'pressed at the gate' : 'pressed during the teardown'
        r.note(`m4: ${m4Path}: ${JSON.stringify(m4)}`)
        expect(m4Path, 'm4: the path taken').toBe('pressed during the teardown')
        r.run.time('OD-2 m4 the press to the process gone', await ends(va, pids, 'm4'), root.leg)
        va = await next()
        expect(await docListed(va), 'm4: the data intact (the document)').toBe(true)
        expect(await noteSaved(va, rv3, rv3.last, 5_000), 'm4: the data intact (the note)').toBe(true)
        r.step(4)
        // m5 (Q17, best effort): the slot's Quit while an update import copies: it quits, with no half import.
        // Tries 1 and 2 leave the "yes" to the window's status reads, which a run's held reads skip (service.ts, `status`:
        // the check runs only when no run holds its reads); try 3 gives main the record's `second-instance` moment
        // (§5.7 "Later in a run"), a second start of vA while the import's dialog is open (Q16: observed and recorded).
        let m5: unknown = null
        for (let tryN = 1; tryN <= 3 && m5 === null; tryN++) {
          await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
          pids = treeOf(va.stubPid, await processes(r.ps)).map((x) => x.pid)
          r.note(`m5 try ${tryN}: ${await page(va).run<string>("await w.until(() => w.buttons(w.L.importButton).length > 0, 'the import button', 30000); return w.click(w.L.importButton)", 40_000)}`)
          // The import's own older-than-drive check ran at the press; vB goes on the root while its file dialog is open.
          await nap(800)
          vbOn()
          if (tryN === 3) {
            const second = await r.secondStart(root, at(root, exeName(VA)))
            const seen = await page(va).run<string>("const s = await window.api.updatesStatus(); return 'import ' + s.import.state + ', olderThanDrive ' + JSON.stringify(s.drive.olderThanDrive ?? null) + ', the slot\u{2019}s Quit ' + (w.buttons(w.L.quitApp).length > 0)", 20_000)
            r.note(`m5 try 3: the second start ${JSON.stringify(second)}; then ${seen}`)
            expect(pids.some(alive), 'm5 try 3: the first instance still runs').toBe(true)
          }
          const watchFrom = Date.now()
          await page(va).run(M5_WATCH, 10_000)
          const dialog = await answerOpenDialog(r.ps, va.mainPid, m.updates['U-B'].file, 60_000)
          const watched = await untilQuit<{ pressed: boolean; seen: string[] } | { pressed: boolean; ended: true; seen: string[] }>(
            r,
            `m5 try ${tryN}`,
            () => page(va).run<{ pressed: boolean; seen: string[] }>('return await window.__m5', 40_000),
            (s) => s.data as { pressed: boolean; seen: string[] },
            watchFrom
          ).catch((err: unknown) => ({ pressed: false, ended: true as const, seen: [`the page ended before it answered: ${String(err)}`] }))
          // F14: m5 names its path: pressed while copying (m5's), not reached (retried), or the page ended (a fail: an
          // app that died during the import is no press of the slot's Quit).
          const m5Path = 'ended' in watched ? 'the page ended' : watched.pressed ? 'pressed while copying' : 'not reached'
          r.note(`m5 try ${tryN}: ${m5Path}; the dialog ${dialog}; ${JSON.stringify(watched)}`)
          expect(m5Path, `m5 try ${tryN}: the path taken`).not.toBe('the page ended')
          if (watched.pressed) {
            r.run.time('OD-2 m5 the press to the process gone', await ends(va, pids, 'm5'), root.leg)
            m5 = watched
          } else {
            r.note(`m5 try ${tryN}: not reached (the copy did not stand with the slot’s Quit on screen)`)
            await r.quit(va)
            // The import ended staged: taken off again for the next try (the walk's own setup between measurements).
            const staging = join(root.dir, 'updates', 'staging')
            if (fs.existsSync(staging)) {
              for (const v of fs.readdirSync(staging)) r.note(`m5: staging holds ${v} (staged.json ${fs.existsSync(join(staging, v, 'staged.json')) ? 'present' : 'absent'}); removed for the next try`)
              checkPlace(join(staging, 'x'), 'delete')
              fs.rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
            }
            va = await next()
          }
        }
        if (m5 !== null) {
          va = await next()
          await noHalfImport(r, root, va, 'm5')
        } else r.note('m5: not reached in three tries (Q17): the slot\u{2019}s Quit never stood while the import copied (the states seen above)')
        await r.quit(va)
        r.step(5)
        // S-3 on root A2 (vA only, no workspace): at the create form, vB put in, then Create → refused older_than_drive;
        // the gate reads the state again and shows the notice.
        const root2 = r.root('A', { suffix: '2' })
        const a2 = await r.bare(root2, at(root2, exeName(VA)))
        await english(a2)
        await toCreateForm(a2)
        fs.copyFileSync(m.vB.exe, at(root2, exeName(VB)), fs.constants.COPYFILE_EXCL)
        const created = await page(a2).run<string>(
          `const f = [...document.querySelectorAll('.gate-card input[type="password"]')]; for (const x of f) w.setValue(x, ${JSON.stringify(PASS)}); const c = w.click(w.L.create); await w.until(() => document.body.innerText.includes(${JSON.stringify(en['updates.offer.olderThanDrive.title'])}), 'the older-than-drive notice', 30000); return c`,
          45_000
        )
        r.note(`S-3: ${created}; the gate shows the older-than-drive notice`)
        expect(fs.existsSync(at(root2, 'workspace', 'hilbertraum.sqlite.enc')), 'S-3: no workspace made').toBe(false)
        const pids2 = treeOf(a2.stubPid, await processes(r.ps)).map((x) => x.pid)
        r.note(`S-3 quit: ${await untilQuit(r, 'S-3 quit', () => page(a2).run<string>('return w.finalClick(w.L.quitApp)', 30_000), (s) => String((s.data as { answered?: unknown }).answered))}`)
        await ends(a2, pids2, 'S-3')
        r.step(6)
      }),
    testBudgetMs(40 * MIN)
  )
})

// ---------------------------------------------------------------------------------------------------------------------
// Part 3: other roots (the non-ASCII root, the stick)

/** The main path on a root: BX vA, a workspace, the document, U-B, Lock; the press where `place` says; H, T, CONF-AP;
 *  BX vB: unlock, the document, support read (answered). */
async function mainPath(r: Row, root: Root, place: 'unlock-card' | 'home'): Promise<string> {
  const va = await vaReady(r, root, 'shell')
  if (place === 'unlock-card') {
    await lockNow(va)
    await importUpdate(r, root, va, 'U-B', { open: L.gateUpdates })
    await page(va).run(`const close = w.buttons(w.L.close)[0]; if (close) close.click(); return 'ok'`, 10_000)
  } else {
    await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    await importUpdate(r, root, va, 'U-B')
    await page(va).run('return await w.home()', 30_000)
  }
  const p = await pressRestart(r, root, va, 'U-B')
  assertH(r, p)
  expect(await waitT(r, p), 'T').toEqual([])
  const ap = await confAp(r, p)
  await r.quit(ap)
  const vb = await r.bare(root, at(root, exeName(VB)))
  await english(vb)
  await toShell(r, vb)
  expect(await docListed(vb), 'vB lists the document').toBe(true)
  const read = await supportRead(r, vb, 'settings')
  await r.quit(vb)
  expect(read, 'the support read: the start files').toContain(START_FILES_SAME)
  return read
}

/**
 * The final teardown, at the end of the walk's last part (Q12, P11a T11.8: HILBERTRAUM_UPDATE_WALK_LAST, default 3, as
 * CI walks): the run folder and the run's folders on the sticks go, only when every row of every part up to the last
 * passed in this run (F10), each part's results read from the run marker (part 0 empties them): a filtered run (-t)
 * skips rows, and a skipped row never set a failure, so "no failure" alone would remove the builds after one row; a row
 * UNTIL cut short is `stopped`, not passed (F7). It is registered before the part's hooks (Q1): vitest runs afterAll
 * hooks in the reverse order of their registration (`sequence.hooks` 'stack'), so the part's own end (walk.close: its
 * holders, its processes, its last log lines, the PowerShell server) runs first, and a problem there stops the teardown.
 * The walk log and timing live in the sibling hr-walk-<run>-logs folder, which the teardown never removes. Answers the
 * part's row wrapper, which records what passed here.
 */
function finalTeardown(n: string): (name: string, body: (r: Row) => Promise<void>) => () => Promise<void> {
  const passed = new Set<string>()
  let failed = false
  afterAll(() => {
    if (walk === undefined) return
    const last = String(lastPart())
    if (last !== n) {
      walk.run.log(`the final teardown is not part ${n}\u{2019}s: ${LAST_VARIABLE} names part ${last}`)
      return
    }
    // The builds folder and the sticks' run folders, only when every row of every part up to this one passed in this run.
    const results = walk.run.rowResults()
    const parts = Object.keys(PART_ROWS).filter((k) => Number(k) <= Number(last))
    const missing = parts.flatMap((k) => (PART_ROWS[k] ?? []).filter((name) => results[k]?.[name]?.result !== 'passed').map((name) => `${k}:${name}=${results[k]?.[name]?.result ?? 'not run'}`))
    if (failed || missing.length > 0) {
      walk.run.log(`the final teardown is skipped: ${failed ? 'a row of this part failed; ' : ''}not passed in this run: ${missing.join(', ') || 'none'}; part ${n} passed here: ${[...passed].join(', ') || 'none'}`)
      return
    }
    const temp = comparable(realTemp())
    if (comparable(join(walk.run.dir, '..')) !== temp || !/^hr-walk-[0-9a-f]{12}$/.test(walk.run.dir.split('\\').pop() ?? '')) throw new Error('the run folder is not where the walk made it')
    if (!fs.existsSync(join(walk.run.dir, 'hr-walk-run.json'))) throw new Error('the run folder lacks its marker')
    const sticks = stickRunDirs(walk.run)
    // P11b T11.0b (A2): a run that kept the travel stick's roots keeps its folders: the kept roots are never deleted by
    // the walk, and travel-stick.ps1 -Write reads the builds (vAp, its start files and manifests) from the run folder.
    const kit = sticks.filter((dir) => fs.existsSync(join(dir, KIT_RECORD)))
    if (kit.length > 0) {
      walk.run.log(`the final teardown leaves the run folder and the run\u{2019}s stick folders: ${kit.map((d) => redact(d)).join(', ')} holds the travel stick\u{2019}s roots (${KIT_RECORD}, ${KIT_VARIABLE})`)
      return
    }
    walk.run.log('the final teardown removes the run folder')
    fs.rmSync(walk.run.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    for (const dir of sticks) {
      walk.run.log(`the final teardown removes the run\u{2019}s folder ${redact(dir)}`)
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    }
  })
  return (name, body) => async (): Promise<void> => {
    try {
      if ((await row(name, body)) === 'passed') passed.add(name)
    } catch (err) {
      failed = true
      throw err
    }
  }
}

describe.runIf(part('3'))('update walk part 3: other roots', () => {
  // The final teardown (when part 3 is the last part, as by default) goes before the part's hooks (finalTeardown).
  const track = finalTeardown('3')
  partHooks('3')

  it('G0: the guards (with the stick\u{2019}s walk folder)', track('G0', g0), testBudgetMs(5 * MIN))

  it(
    'W2-NA: the gate path on the non-ASCII root; support read 4',
    track('W2-NA', async (r) => {
      const root = r.root('N')
      const read4 = await mainPath(r, root, 'unlock-card')
      expect(read4.split('').every((c) => c === '\n' || (c >= ' ' && c <= '~')), 'read 4: LF and printable ASCII only').toBe(true)
      expect(read4, 'read 4: no path').not.toContain(':\\')
      for (const part of ['\u{C4}', '\u{416}', '\u{65E5}']) expect(read4, 'read 4: the root\u{2019}s name nowhere').not.toContain(part)
    }),
    testBudgetMs(30 * MIN)
  )

  it(
    'K-NA: J1 park and a start-file resume on the non-ASCII root',
    track('K-NA', async (r) => {
      const root = r.root('N')
      const va = await vaReady(r, root, 'create-form')
      await importUpdate(r, root, va, 'U-B', { open: L.gateUpdates })
      const hold = await r.hold(at(root, exeName(VA)), 'Read')
      const p = await pressRestart(r, root, va, 'U-B')
      assertH(r, p)
      const cmd = await applyCmd(r)
      expect(checkJ1(p.f, lines(r, p)), 'J1').toEqual([])
      // F4: K1's stability read before the kill.
      await stillParked(r, root, cmd, () => checkJ1(p.f, lines(r, p)), 5000, 'J1')
      await endApply(r, cmd, 'K-NA: the park in the wait')
      await hold.release()
      const offset = r.logCount(root)
      await r.startFile(root)
      r.note(`after the start file: ${r.since(root, offset).join(' / ')}`)
      expect(await waitT(r, p), 'T').toEqual([])
      await confAp(r, p)
    }),
    testBudgetMs(25 * MIN)
  )

  it(
    'W-E: the main path on the stick (exFAT): read 8',
    track('W-E', async (r) => {
      const t0 = Date.now()
      const root = r.root('E')
      r.run.time('stick root made', Date.now() - t0, 'E')
      const read = await mainPath(r, root, 'home')
      expect(read, 'support read 2 on the stick').toContain(`applied ${VB} `)
    }),
    testBudgetMs(40 * MIN)
  )

  it('H5-E: the post-update hook\u{2019}s times on the stick, the unlock pressed while it runs (T8.3)', track('H5-E', h5e), testBudgetMs(40 * MIN))

  it(
    'K-E: J1 park on the stick; Continue from the gate\u{2019}s sheet',
    track('K-E', async (r) => {
      const root = r.root('E')
      const va = await vaReady(r, root, 'shell')
      await lockNow(va)
      await importUpdate(r, root, va, 'U-B', { open: L.gateUpdates })
      await page(va).run(`const close = w.buttons(w.L.close)[0]; if (close) close.click(); return 'ok'`, 10_000)
      const hold = await r.hold(at(root, exeName(VA)), 'Read')
      const p = await pressRestart(r, root, va, 'U-B')
      assertH(r, p)
      const cmd = await applyCmd(r)
      expect(checkJ1(p.f, lines(r, p)), 'J1').toEqual([])
      // F4: K1's stability read before the kill.
      await stillParked(r, root, cmd, () => checkJ1(p.f, lines(r, p)), 5000, 'J1')
      await endApply(r, cmd, 'K-E: the park in the wait')
      await hold.release()
      const va2 = await r.bare(root, at(root, exeName(VA)))
      await english(va2)
      await page(va2).run("await w.until(() => w.buttons(w.L.gateUpdates).length > 0, 'the sheet link', 30000); return w.click(w.L.gateUpdates)", 40_000)
      const p2 = await pressRestart(r, root, va2, 'U-B', { label: L.continueUpdate, n: CONTINUE_N, startIds: p.f.startIds })
      assertH(r, p2)
      expect(await waitT(r, p2), 'T').toEqual([])
      await confAp(r, p2)
    }),
    testBudgetMs(30 * MIN)
  )

  it(
    'F-E: the stub fallback on the stick; read 3 (macOS and Linux: in the run folder, through the start file\u{2019}s counter)',
    BASH ? () => bashRow('F-E', bashFE) :
    track('F-E', async (r) => {
      const m = walk.manifest
      const root = r.root('E')
      const va = await vaReady(r, root, 'shell')
      await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
      await importUpdate(r, root, va, 'U-S')
      const p = await pressRestart(r, root, va, 'U-S')
      assertH(r, p)
      expect(await waitT(r, p), 'T (the stub at the root)').toEqual([])
      r.step(1)
      for (const n of [1, 2, 3]) {
        // Each start file after the last start has ended (the stub vB the apply started, then each start file's): a
        // root exe still held reads "in flight" and the counter skips (record §5.6 "In flight, Windows").
        const until = Date.now() + 120_000
        while ((await r.rowProcesses()).length > 0 && Date.now() < until) await nap(500)
        const offset = r.logCount(root)
        await r.startFile(root)
        // F17: the n the record gives for each start (`counter n=<n>` on every counted start, n=3's included), then at n=3
        // only the fallback (Start HilbertRaum.cmd, record §5.6).
        await line(r, root, offset, (l) => new RegExp(`^\\S+ win32 counter n=${n} version=${VB.replace(/\./g, '\\.')}( |$)`).test(l), `counter n=${n}`, 120_000)
        if (n === 3) await line(r, root, offset, (l) => new RegExp(`^\\S+ win32 counter-fallback version=${VB.replace(/\./g, '\\.')}( |$)`).test(l), 'counter-fallback', 60_000)
        const others = r.since(root, offset).filter((l) => /^\S+ win32 counter(-\S+)? /.test(l) && !(new RegExp(`^\\S+ win32 counter n=${n} `).test(l) || (n === 3 && /^\S+ win32 counter-fallback /.test(l))))
        expect(others, `start ${n}: no other counter line`).toEqual([])
      }
      expect(lastResultLines(root).some((l) => l.startsWith(`fallback ${VB} `)), 'the fallback line').toBe(true)
      const restored = await r.appFrom(root, exeName(VA), p.at, 'SF')
      expect(fileSha(at(root, exeName(VA))), 'vA back at the root').toBe(m.vA.sha256)
      await r.quit(restored)
      r.step(2)
      const va2 = await r.bare(root, at(root, exeName(VA)))
      await english(va2)
      expect((await status(va2)).drive.outcome?.code, 'the gate\u{2019}s notice').toMatch(/^UPD-FALLBACK/)
      await toShell(r, va2)
      const read3 = await supportRead(r, va2, 'settings')
      expect(read3, 'read 3: the fallback line').toContain(`fallback ${VB}`)
      await r.quit(va2)
      r.step(4)
    }),
    testBudgetMs(40 * MIN)
  )
})

// ---------------------------------------------------------------------------------------------------------------------
// Part 4: an older version on the profile a newer one wrote, a second Kit, §10.4's moments, a network path (P11a T11.8;
// design.md §1.1 and §1.2 as ruled in design-rulings.md). Windows only: a bash host refuses each row by name. No engine,
// no model, no internet. update-walk-workflow.test.ts reads part 3's rows from the text up to the next part's describe,
// so nothing between here and that describe may hold a vitest test call.

const VB_RE = VB.replace(/\./g, '\\.')

/** design.md §5.2: a race not reached in three tries passes, labelled so, naming the scripts' cases that test the states
 *  its moment leaves. */
function notReached(r: Row | bash.BashRow, what: string, cases: string): void {
  r.note(`NOT REACHED (design.md \u{a7}5.2): ${what} was not reached in three tries on the measured PC; the states it leaves are tested by the scripts' cases (${cases})`)
}

/** A try that missed its moment (a kill that came too late, an apply it let run): the apply waited out (at most 6 min),
 *  then every process of the row ended by its id, and the walk profile's lock waited for; the next try takes a new root. */
async function settleMiss(r: Row, what: string): Promise<void> {
  const until = Date.now() + 6 * MIN
  while ((await r.applyCmds()).length > 0 && Date.now() < until) await nap(500)
  for (const p of await r.rowProcesses()) await r.kill(p.pid, `${what}: the missed try ends`)
  const end = Date.now() + 60_000
  while ((await r.rowProcesses()).length > 0 && Date.now() < end) await nap(500)
  const lock = join(walkProfile(), 'lockfile')
  while (fs.existsSync(lock) && Date.now() < end + 30_000) await nap(200)
  for (const app of r.apps) {
    app.page?.close()
    app.page = null
  }
  r.note(`${what}: the try settled (${(await r.rowProcesses()).length} row processes left)`)
}

/** applying\'s names, sorted, or null when it is absent. */
function applyingNames(root: Root): string[] | null {
  const dir = at(root, 'updates', 'applying')
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null
}
const namesNote = (names: string[] | null): string => (names === null ? 'absent' : `[${names.join(', ')}]`)
/** The lowest finish-<n> free in applying\ (cap (c)): the n of the next press. */
const freeFinish = (root: Root): number => [1, 2, 3].find((k) => !fs.existsSync(at(root, 'updates', 'applying', `finish-${k}`))) ?? 4

/** The six localStorage keys the allow-list keeps (record :6158-6167; renderer-storage-keys.test.ts), read as one text. */
const PROFILE_KEYS = ['hilbertraum.uiLanguage', 'hilbertraum.chat.listCollapsed', 'hilbertraum.docs.railCollapsed', 'hilbertraum.docs.locationsMoreOpen', 'hilbertraum.updates.dismissedReminders', 'hilbertraum.updates.afterUpdateDismissed']
const profileKeys = (app: AppRun): Promise<string> => page(app).eval<string>(`JSON.stringify(Object.fromEntries(${JSON.stringify(PROFILE_KEYS)}.map((k) => [k, localStorage.getItem(k)])))`, 10_000)
/** The walk profile's top level (a folder with its file count): what a start left there. */
function profileListing(): string {
  const dir = walkProfile()
  if (!fs.existsSync(dir)) return 'no profile'
  return fs
    .readdirSync(dir)
    .sort()
    .map((n) => (fs.statSync(join(dir, n)).isDirectory() ? `${n}\\ (${filesIn(join(dir, n)).files} files)` : n))
    .join(', ')
}

/**
 * PO (design.md §1.1; PA-237, lens E-10): vA starts on the browser profile vB wrote. BX vB on root P1 (vB only): a
 * workspace, Documents and Settings opened (their caches written), the three UI keys and one hidden reminder set, German
 * saved; quit. BX vA on root P2 (no workspace) with the same walk profile: its window and no box, the six keys as vB
 * left them, the German welcome. BX vB again on P1: no box, the keys as before. The app keeps only the six allow-listed
 * keys and no other store of the profile (record :6158-6167; design.md cites :6530-6538, which in this checkout holds
 * other text); the profile is put back (the four keys removed, English) for the part's later rows.
 */
async function po(r: Row): Promise<void> {
  const m = walk.manifest
  const p1 = r.root('A', { suffix: '-P1', exe: 'none' })
  fs.copyFileSync(m.vB.exe, at(p1, exeName(VB)), fs.constants.COPYFILE_EXCL)
  const vb = await r.bare(p1, at(p1, exeName(VB)))
  await english(vb)
  await toShell(r, vb)
  r.note(`PO: ${await page(vb).run<string>(`return await w.nav(${JSON.stringify(en['nav.documents'])})`, 60_000)}; ${await page(vb).run<string>('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)}`)
  const now = new Date()
  const reminders = JSON.stringify({ 'UPD-AGE-REMINDER': { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() } })
  await page(vb).eval(
    `localStorage.setItem('hilbertraum.chat.listCollapsed', '1'); localStorage.setItem('hilbertraum.docs.railCollapsed', '1'); localStorage.setItem('hilbertraum.docs.locationsMoreOpen', '1'); localStorage.setItem('hilbertraum.updates.dismissedReminders', ${JSON.stringify(reminders)}); 'ok'`,
    10_000
  )
  await language(r, vb, 'de', L_DE.settings)
  const keys = await profileKeys(vb)
  r.note(`PO: vB's keys: ${keys}`)
  expect((JSON.parse(keys) as Record<string, string | null>)['hilbertraum.uiLanguage'], 'PO: vB saved German').toBe('de')
  // Chromium writes Local Storage behind a short delay; the graceful quit writes what is left.
  await nap(3000)
  await r.quit(vb)
  r.note(`PO: the profile vB left: ${profileListing()}`)
  r.step(1)
  const p2 = r.root('A', { suffix: '-P2' })
  const va = await r.bare(p2, at(p2, exeName(VA)))
  await settle(va)
  await nap(3000)
  expect(await uiaBoxes(r.ps, va.mainPid), 'PO: vA shows no box').toEqual([])
  expect(await profileKeys(va), 'PO: vA reads the five keys as vB left them').toBe(keys)
  expect(await bodyHolding(r, va, [L_DE.getStarted]), 'PO: vA shows the German welcome').toContain(L_DE.getStarted)
  r.note(`PO: vA's localStorage keys: ${await page(va).eval<string>('JSON.stringify(Object.keys(localStorage).sort())', 10_000)}`)
  await r.quit(va)
  r.note(`PO: the profile after vA: ${profileListing()}`)
  r.step(2)
  const vb2 = await r.bare(p1, at(p1, exeName(VB)))
  await settle(vb2)
  await nap(3000)
  expect(await uiaBoxes(r.ps, vb2.mainPid), 'PO: vB again shows no box').toEqual([])
  expect(await profileKeys(vb2), 'PO: vB again reads the keys').toBe(keys)
  await page(vb2).eval(
    "localStorage.removeItem('hilbertraum.chat.listCollapsed'); localStorage.removeItem('hilbertraum.docs.railCollapsed'); localStorage.removeItem('hilbertraum.docs.locationsMoreOpen'); localStorage.removeItem('hilbertraum.updates.dismissedReminders'); 'ok'",
    10_000
  )
  await english(vb2)
  await nap(3000)
  await r.quit(vb2)
  r.step(3)
}

/**
 * TK-S and TK-O (design.md §1.1; record :7152-7157, kl.md :5132-5137): a second Kit on this computer. K2, on the USB 3
 * stick's walk folder, holds an unconfirmed vB (its apply ended, the AP vB killed before its window, as K5 does). K1, in
 * the run folder, runs `k1` started from its start file (a deviation from the design's BX: a bare start spells the walk
 * profile with a backslash, the app's default with a slash (T7.7a S2), and Chromium's instance lock goes by that text,
 * so only two starts spelled alike meet; a start file is the user's way). One start of K2 while its root exe is held
 * (the in-flight probe: not counted), then three starts of its start file at least 20 s apart: K1's app takes each
 * (`second-instance`: its minimized window comes back) and K2's app exits; each is counted (`counter n=1..3`) and the
 * third falls back to vA; no `start-swallowed` line; K1's app\ keeps its files throughout.
 */
async function secondKit(r: Row, k1: 'vA' | 'vB'): Promise<void> {
  const m = walk.manifest
  const k2 = r.root('TE', { suffix: '-K2' })
  const va = await vaReady(r, k2, 'shell', { doc: false })
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await importUpdate(r, k2, va, 'U-B')
  await page(va).run('return await w.home()', 30_000)
  const p = await pressRestart(r, k2, va, 'U-B')
  assertH(r, p)
  const ap = await r.stubFrom(k2, exeName(VB), p.at)
  await r.kill(ap.pid, 'TK: the AP vB before its window')
  await nap(1500)
  leftovers(r, p.at, 'the killed AP vB stub')
  const gone = Date.now() + 60_000
  while (fs.existsSync(at(k2, 'updates', 'applying')) && Date.now() < gone) await nap(200)
  p.stop()
  expect(checkT(p.f, lines(r, p)), 'K2: T').toEqual([])
  expect(fs.readFileSync(at(k2, 'updates', 'unconfirmed.txt'), 'latin1').trim().split(/\s+/)[0], 'K2: unconfirmed.txt names vB').toBe(VB)
  r.step(1)
  const one = r.root('A', { suffix: '-K1', exe: k1 === 'vA' ? 'vA' : 'none' })
  if (k1 === 'vB') fs.copyFileSync(m.vB.exe, at(one, exeName(VB)), fs.constants.COPYFILE_EXCL)
  const kit1 = (await sfApp(r, one, exeName(k1 === 'vA' ? VA : VB))).app
  const hwnd = await mainHwnd(r, kit1)
  const k1Files = filesIn(kit1.unpack).files
  r.note(`K1 (${k1}): ${k1Files} files in its app\\`)
  const server = await r.raceServer()
  const k1Iconic = async (): Promise<boolean> => (await windowsOf(r.ps, [kit1.mainPid])).find((x) => x.hwnd === hwnd)?.iconic === true
  r.step(2)
  let lastStart = 0
  /** One start of K2's start file, K1's window minimized first: K2's app (`name`) followed to its main and its exit;
   *  then K1's window restored, K1 alive, its app\ whole. Answers the log's line count before the start. */
  const k2Start = async (what: string, name: string): Promise<number> => {
    const gap = 20_000 - (Date.now() - lastStart)
    if (gap > 0) await nap(gap)
    r.note(`${what}: K1's window minimized: ${await minimize(r.ps, hwnd)}`)
    const minimized = Date.now() + 10_000
    while (!(await k1Iconic()) && Date.now() < minimized) await nap(200)
    expect(await k1Iconic(), `${what}: K1's window is minimized before the start`).toBe(true)
    const offset = r.logCount(k2)
    const t0 = Date.now()
    lastStart = t0
    const sf = r.startFile(k2)
    const stub = await r.stubFrom(k2, name, t0, 120_000)
    const main = await r.mainOf(stub, 60_000).catch((err: unknown) => {
      r.note(`${what}: K2's main not seen (${String(err)})`)
      return null
    })
    if (main !== null) {
      const e = await r.exitOf(server, main, 60_000)
      r.note(`${what}: K2's main ${main.pid}: ${e.kind} ${e.detail} (${e.at - main.created} ms after it began)`)
      expect(e.kind, `${what}: K2's app ends (K1's app holds the instance lock)`).not.toBe('running')
      if (e.kind === 'exit') expect(e.detail, `${what}: K2's app exits 0`).toBe('0')
    }
    const until = Date.now() + 60_000
    while (alive(stub.pid) && Date.now() < until) await nap(200)
    expect(alive(stub.pid), `${what}: K2's stub ended`).toBe(false)
    await sf
    const back = Date.now() + 15_000
    while ((await k1Iconic()) && Date.now() < back) await nap(250)
    expect(await k1Iconic(), `${what}: K1's window came back (second-instance)`).toBe(false)
    expect(alive(kit1.mainPid), `${what}: K1's app runs on`).toBe(true)
    expect(filesIn(kit1.unpack).files, `${what}: K1's app\\ keeps its files`).toBe(k1Files)
    return offset
  }
  const counter = (l: string): boolean => /^\S+ win32 counter(-\S+)? /.test(l)
  const held = await r.hold(at(k2, exeName(VB)), 'Read')
  const offHeld = await k2Start('the held start', exeName(VB))
  await held.release()
  const heldLines = r.since(k2, offHeld)
  r.note(`the held start: ${heldLines.join(' / ')}`)
  expect(heldLines.filter((l) => new RegExp(`^\\S+ win32 counter-skip reason=in-flight version=${VB_RE}( |$)`).test(l)).length, 'the held start: one counter-skip in-flight line').toBe(1)
  expect(heldLines.filter((l) => /^\S+ win32 counter n=/.test(l)), 'the held start is not counted').toEqual([])
  r.step(3)
  for (const n of [1, 2, 3]) {
    const off = await k2Start(`K2 start ${n}`, exeName(n === 3 ? VA : VB))
    await line(r, k2, off, (l) => new RegExp(`^\\S+ win32 counter n=${n} version=${VB_RE}( |$)`).test(l), `counter n=${n}`, 30_000)
    if (n === 3) await line(r, k2, off, (l) => new RegExp(`^\\S+ win32 counter-fallback version=${VB_RE}( |$)`).test(l), 'counter-fallback', 30_000)
    const others = r.since(k2, off).filter((l) => counter(l) && !new RegExp(`^\\S+ win32 counter n=${n} `).test(l) && !(n === 3 && /^\S+ win32 counter-fallback /.test(l)))
    expect(others, `K2 start ${n}: no other counter line`).toEqual([])
  }
  r.step(4)
  const after = r.since(k2, p.f.offset)
  r.note(`K2 after the fallback: the root apps ${r.rootApps(k2).join(', ')}; last result ${String(lastResultLines(k2).pop())}`)
  expect(fileSha(at(k2, exeName(VA))), 'K2: vA back at its root').toBe(m.vA.sha256)
  expect(lastResultLines(k2).pop()?.startsWith(`fallback ${VB} `), 'K2: the last result is the fallback').toBe(true)
  expect(fs.existsSync(at(k2, 'updates', 'unconfirmed.txt')), 'K2: unconfirmed.txt is gone').toBe(false)
  expect(fs.existsSync(at(k2, 'updates', 'launch-count.txt')), 'K2: launch-count.txt is gone').toBe(false)
  expect(after.filter((l) => l.includes('start-swallowed')), 'no start-swallowed line').toEqual([])
  expect(after.filter((l) => isLine(l, appWriter, 'confirmed')), 'K2 never confirmed').toEqual([])
  await r.quit(kit1)
  r.step(5)
}

/**
 * KA (record :6886-6887, §10.4 (a)): vA's main killed by its id while step 7 writes applying\: at its creation, at
 * handoff.txt.tmp, at apply.cmd.tmp (one target a try, three tries each; the spin and the kill are HrWalkRace's). The
 * next start (BX vA) meets each layout as a state with rows: a dead applying\ (no script, none re-copyable without
 * handoff.txt's version) removed with `reason=no-script`, a whole one (handoff.txt, the script re-copyable from staging)
 * offered as "Continue the update", which then applies (record :1544, :1552; after-lock.json's
 * `wo-continue-over-left-over-temp-files`); vA stays at the root and the workspace opens with its document. A try whose
 * kill came after the spawn is a miss: its apply runs out, and the next try takes a new root.
 */
async function ka(r: Row): Promise<void> {
  const m = walk.manifest
  const targets: string[][] = [['updates', 'applying'], ['updates', 'applying', 'handoff.txt.tmp'], ['updates', 'applying', 'apply.cmd.tmp']]
  let k = 0
  let spent = true
  let root: Root | null = null
  let app: AppRun | null = null
  for (const [i, rel] of targets.entries()) {
    const name = rel.join('\\')
    let reached = false
    for (let t = 1; t <= 3 && !reached; t++) {
      const what = `KA at ${name}, try ${t}`
      if (spent || root === null || app === null) {
        k++
        root = r.root('A', { suffix: `-${k}` })
        app = await vaReady(r, root, 'shell')
        await page(app).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
        await importUpdate(r, root, app, 'U-B')
        await page(app).run('return await w.home()', 30_000)
        spent = false
      }
      expect((await status(app)).drive.offer?.kind, `${what}: "Restart and update" before the press`).toBe('ready')
      const server = await r.raceServer()
      const race = await r.raceKill(server, app.mainPid, [{ path: join(root.dir, ...rel) }], 5 * MIN, what)
      const p = await pressRestart(r, root, app, 'U-B')
      const end = await race.end
      race.stop()
      p.stop()
      const names = applyingNames(root)
      const spawned = r.since(root, p.f.offset).filter((l) => isLine(l, appWriter, 'handoff-spawned'))
      reached = end.kind === 'killed' && spawned.length === 0 && names !== null && (rel.length === 2 || names.includes(rel[2]!))
      r.note(`${what}: ${end.kind} (${end.spins} spins${end.detail === '' ? '' : `; ${end.detail}`}); applying\\ ${namesNote(names)}; ${spawned.length} handoff-spawned: ${reached ? 'REACHED' : 'missed'}`)
      if (end.kind !== 'killed' || spawned.length > 0 || names === null) {
        await settleMiss(r, what)
        spent = true
        continue
      }
      const offNext = r.logCount(root)
      app = await r.bare(root, at(root, exeName(VA)))
      await english(app)
      await toShell(r, app)
      expect(await docListed(app), `${what}: the workspace opens with its document`).toBe(true)
      expect(fileSha(at(root, exeName(VA))), `${what}: vA at the root`).toBe(m.vA.sha256)
      await page(app).run('return await w.home()', 30_000)
      const s = await status(app)
      const removed = r.since(root, offNext).filter((l) => isLine(l, appWriter, 'applying-removed'))
      r.note(`${what}: the next start: ${JSON.stringify(removed)}; the offer ${JSON.stringify(s.drive.offer ?? null)}; applying\\ ${namesNote(applyingNames(root))}`)
      if (names.includes('handoff.txt')) {
        expect(removed, `${what}: nothing removed`).toEqual([])
        expect(s.drive.offer?.kind, `${what}: "Continue the update" offered`).toBe('continue')
        const p2 = await pressRestart(r, root, app, 'U-B', { label: L.continueUpdate, n: freeFinish(root) })
        assertH(r, p2)
        expect(await waitT(r, p2), `${what}: T after Continue`).toEqual([])
        await r.quit(await confAp(r, p2))
        spent = true
      } else {
        expect(removed.filter((l) => / reason=no-script( |$)/.test(l)).length, `${what}: applying-removed reason=no-script`).toBe(1)
        expect(fs.existsSync(at(root, 'updates', 'applying')), `${what}: the dead applying\\ is gone`).toBe(false)
        expect(s.drive.offer?.kind, `${what}: "Restart and update" offered again`).toBe('ready')
      }
    }
    if (!reached) notReached(r, `KA's moment at ${name}`, 'handoff/after-lock.json; step1-removal/decision.json')
    r.step(i + 1)
  }
}

/**
 * KD (record :6891-6892, §10.4 (d)): a start file run between apply.cmd's rename and the spawn: one joint run. A spin on
 * applying\apply.cmd answers the moment it lands, and the start file starts at once; the try counts when the start
 * file's launch-1 came before the apply's `started` (rule 1 writes no log line, so its marker is its trace; the design
 * names its line). One instance holds apply.lock; the other finds it held, removes the marker it caused if one is left
 * and logs `lock-busy` with it, or `marker=none` when the taker had deleted it (plan :1010; record :1608); the apply
 * ends `applied`, vB confirmed, one move out and one in.
 */
async function kd(r: Row): Promise<void> {
  const w = applyWriter(VB)
  for (let t = 1; t <= 3; t++) {
    const what = `KD try ${t}`
    const root = r.root('A', { suffix: `-${t}` })
    const va = await vaReady(r, root, 'shell', { doc: false })
    await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    await importUpdate(r, root, va, 'U-B')
    await page(va).run('return await w.home()', 30_000)
    const applying = join(root.dir, 'updates', 'applying')
    const watched = ['apply.cmd', 'launch-1', 'started', 'finish-1']
    const wait = r.raceWait(await r.raceServer(), [{ path: join(applying, 'apply.cmd') }], 5 * MIN)
    const seen = r.firstSeen(await r.raceServer(), watched.map((n) => join(applying, n)), 3 * MIN)
    const sf = wait.end.then(async (e): Promise<Awaited<ReturnType<Row['startFile']>> | RaceEnd> => (e.kind === 'seen' ? r.startFile(root) : e))
    const p = await pressRestart(r, root, va, 'U-B')
    assertH(r, p)
    expect(await waitT(r, p), `${what}: T`).toEqual([])
    const ap = await confAp(r, p)
    const sfEnd = await sf
    const firsts = await Promise.race([seen.end, nap(5000).then(() => null)])
    seen.stop()
    const all = lines(r, p)
    const count = (match: (l: string) => boolean): number => all.filter(match).length
    const bySf = count((l) => /^\S+ win32 started by=start-file( |$)/.test(l))
    const busy = all.filter((l) => /^\S+ win32 lock-busy /.test(l))
    const pass = (n: string): number | null => firsts?.passes[watched.indexOf(n)] ?? null
    const counted = bySf === 1 && pass('launch-1') !== null && pass('started') !== null && pass('launch-1')! > 0 && pass('launch-1')! < pass('started')!
    const t0 = firsts?.times[0] ?? null
    r.note(
      `${what}: the start file ${'cmdPid' in sfEnd ? `cmd ${sfEnd.cmdPid} ended ${String(sfEnd.code)}` : `not started (the spin: ${sfEnd.kind} ${sfEnd.detail})`}; first seen (ms after apply.cmd, pass): ${watched.map((n, j) => `${n} ${firsts === null || firsts.times[j] === null || t0 === null ? 'never' : `+${firsts.times[j]! - t0} (${String(firsts.passes[j])})`}`).join(', ')}; started by=start-file ${bySf}; ${JSON.stringify(busy)}: ${counted ? 'REACHED' : 'not counted'}`
    )
    expect(count((l) => /^\S+ win32 started by=app( |$)/.test(l)), `${what}: the app's apply started once`).toBe(1)
    expect(count((l) => isLine(l, w, 'result', 'code=applied')), `${what}: one result`).toBe(1)
    expect(count((l) => isLine(l, w, 'moved') && l.includes(' dir=out ')), `${what}: one move out`).toBe(1)
    expect(count((l) => isLine(l, w, 'moved') && l.includes(' dir=in ')), `${what}: one move in`).toBe(1)
    if (bySf === 1) {
      expect(busy.length, `${what}: the other instance found apply.lock held`).toBe(1)
      // T11.R S3-3 (record :1608, :1636): `launch-1` or `finish-1` names the marker the instance that found the lock
      // held removed (the one its own start caused); `none` says no such marker was left when it looked, since the
      // lock's taker deletes every launch-<n> and finish-<n> first. A `none` run does not show "removes the marker it
      // caused"; that sub-claim rests on apply-joint.cmd*.test.ts. The note names the case the run met.
      const marker = / lock-busy marker=(\S+)/.exec(busy[0]!)?.[1] ?? 'not named'
      r.note(`${what}: lock-busy marker=${marker}: ${marker === 'none' ? 'no marker of its kind was left when it found the lock held (the lock\u{2019}s taker had deleted it), so it removed none; "removes the marker it caused" is not shown by this try (apply-joint.cmd*.test.ts)' : marker === 'launch-1' || marker === 'finish-1' ? `it removed the marker its own start caused (${marker})` : 'not a value of the contract'}`)
      expect(busy[0], `${what}: lock-busy names the marker it removed (launch-1, finish-1), or none when the lock\u{2019}s taker had deleted it first (record :1608)`).toMatch(/ lock-busy marker=(launch-1|finish-1|none)( |$)/)
    } else expect(busy, `${what}: no joint run, no lock-busy`).toEqual([])
    await r.quit(ap)
    if (counted) {
      r.step(1)
      return
    }
  }
  notReached(r, 'KD\u{2019}s moment (the start file\u{2019}s marker before the apply\u{2019}s started)', 'apply-joint.cmd*.test.ts')
}

/**
 * KJ5, KJ6, KFL (record :6892-6893, §10.4 (e)): the apply's cmd.exe killed by its id (the Q2 rule) at a moment of J5, of
 * J6, or inside the final line. The apply parks at J4 saved first (K4's hold on the root's start file, FileShare
 * ReadWrite: J4's rename waits, ~7.8 s at most), the kill is armed on it, the hold let go: the spin ends it the moment
 * its target holds. KJ5: `step-launchers` made (nothing of J5 written yet); the start file's resume runs J5 once (its
 * records, `result`, `last-result.txt`; record :1661, :1625). KJ6: `step-result` made, no `done`; the resume writes
 * neither `result` nor `last-result.txt` again, creates `done`, removes staging (record :1645, :1662). KFL: apply.cmd
 * gone (the final line's rmdir under way; the design's `done` comes before J6's staging removal, so a kill there is
 * J6's): the next start falls through (no script), its app removes the finished applying\ (record :1552), vB confirmed.
 */
async function jKill(r: Row, row: 'KJ5' | 'KJ6' | 'KFL'): Promise<void> {
  const target: RaceTarget = row === 'KJ5' ? { path: 'step-launchers' } : row === 'KJ6' ? { path: 'step-result' } : { path: 'apply.cmd', gone: true }
  const w = applyWriter(VB)
  for (let t = 1; t <= 3; t++) {
    const what = `${row} try ${t}`
    const root = r.root('A', { suffix: `-${t}` })
    const va = await vaReady(r, root, 'create-form')
    await importUpdate(r, root, va, 'U-B', { open: L.gateUpdates })
    const startIds = r.startFileIds(root)
    const server = await r.raceServer()
    const hold = await r.hold(at(root, 'Start HilbertRaum.cmd'), 'ReadWrite')
    const p = await pressRestart(r, root, va, 'U-B', { startIds })
    assertH(r, p)
    const cmd = await applyCmd(r)
    const until = Date.now() + 300_000
    while (!(fs.existsSync(at(root, 'updates', 'applying', 'step-saved')) && fs.existsSync(at(root, 'Start HilbertRaum.cmd.new'))) && Date.now() < until) await nap(50)
    const parked = fs.existsSync(at(root, 'updates', 'applying', 'step-saved'))
    const race = await r.raceKill(server, cmd, [{ ...target, path: join(root.dir, 'updates', 'applying', target.path) }], 2 * MIN, what)
    await nap(300)
    await hold.release()
    const end = await race.end
    race.stop()
    const names = applyingNames(root)
    const results = lines(r, p).filter((l) => isLine(l, w, 'result')).length
    const applied = lastResultLines(root).filter((l) => l.startsWith(`applied ${VB} `)).length
    let reached = end.kind === 'killed' && names !== null
    if (names !== null && row === 'KJ5') reached &&= names.includes('step-launchers') && !names.includes('step-result') && results === 0 && applied === 0
    if (names !== null && row === 'KJ6') reached &&= names.includes('step-result') && !names.includes('done')
    if (names !== null && row === 'KFL') reached &&= !names.includes('apply.cmd')
    r.note(`${what}: parked at J4 saved ${String(parked)}; ${end.kind} (${end.spins} spins${end.detail === '' ? '' : `; ${end.detail}`}); applying\\ ${namesNote(names)}; ${results} result lines, ${applied} applied lines: ${reached ? 'REACHED' : 'missed'}`)
    if (end.kind !== 'killed' || names === null) {
      p.stop()
      await settleMiss(r, what)
      continue
    }
    expect(await r.applyCmds(), `${what}: the killed apply is gone`).toEqual([])
    if (row === 'KFL') {
      const done = names.includes('done')
      const offS = r.logCount(root)
      const { app } = await sfApp(r, root, exeName(VB))
      await line(r, root, offS, (l) => new RegExp(`^\\S+ win32 applying-removed version=\\S+ reason=${done ? 'done' : 'no-script'}( |$)`).test(l), 'applying-removed', 30_000)
      expect(r.since(root, offS).filter((l) => /^\S+ win32 launcher-fallthrough reason=no-script( |$)/.test(l)).length, `${what}: the start file falls through (no script)`).toBe(1)
      expect(fs.existsSync(at(root, 'updates', 'applying')), `${what}: the finished applying\\ is removed`).toBe(false)
      await confirmed(r, p, app)
      p.stop()
      expect(checkT(p.f, lines(r, p)), `${what}: T`).toEqual([])
      await r.quit(app)
    } else {
      // KJ5: the killed apply's `launchers` lines (0 or 1): `step-launchers` comes before its line (apply.cmd:1183-1184)
      // and the resume never writes it (apply.cmd:291; golden `back-j5-resume`, journal-states/apply.json:1582), so T
      // finds exactly this count after the resume (CheckTOptions). KJ6's kill comes after the line: T stays strict.
      const launchersBefore = lines(r, p).filter((l) => isLine(l, w, 'launchers')).length
      if (row === 'KJ5') r.note(`${what}: ${launchersBefore} launchers lines before the resume`)
      if (row === 'KJ5') expect(launchersBefore, `${what}: at most one launchers line before the resume`).toBeLessThanOrEqual(1)
      const t: CheckTOptions = row === 'KJ5' ? { launchers: launchersBefore === 0 ? 0 : 1 } : {}
      const offR = r.logCount(root)
      await r.startFile(root)
      r.note(`${what}: after the start file: ${r.since(root, offR).join(' / ')}`)
      expect(await waitT(r, p, undefined, t), `${what}: T after the resume`).toEqual([])
      const after = lines(r, p)
      const resultsAfter = after.filter((l) => isLine(l, w, 'result')).length
      const appliedAfter = lastResultLines(root).filter((l) => l.startsWith(`applied ${VB} `)).length
      r.note(`${what}: after the resume: ${resultsAfter} result lines, ${appliedAfter} applied lines`)
      expect(after.filter((l) => /^\S+ win32 started by=start-file( |$)/.test(l)).length, `${what}: one resume`).toBe(1)
      if (reached) {
        expect(resultsAfter, `${what}: one result line`).toBe(1)
        expect(appliedAfter, `${what}: one applied line in last-result.txt`).toBe(1)
      }
      expect(fs.existsSync(at(root, 'updates', 'applied', `${VB}.dsse.json`)), `${what}: applied\\<vB>.dsse.json`).toBe(true)
      await r.quit(await confAp(r, p))
    }
    if (reached) {
      r.step(1)
      return
    }
  }
  notReached(r, `${row}'s moment`, row === 'KFL' ? 'step1-removal/decision.json (a finished applying\\)' : 'journal-states/ with apply-script.cmd.*.test.ts')
}

/**
 * KF's next starts (record :2709-2711): BX vB finds the marker: no second `confirmed` line, no "Updated to version", at
 * most one Activity event, the counts reset and unconfirmed.txt deleted; then a start-file start counts nothing and
 * never falls back.
 */
async function kfNext(r: Row, root: Root, p: Pressed, what: string): Promise<void> {
  const confirmedLines = (): number => lines(r, p).filter((l) => isLine(l, appWriter, 'confirmed', `version=${VB}`)).length
  const counts = (): string[] => fs.readdirSync(at(root, 'updates')).filter((n) => n.startsWith('launch-count'))
  const before = confirmedLines()
  r.note(`${what}: before the next start: ${before} confirmed lines; unconfirmed.txt ${fs.existsSync(at(root, 'updates', 'unconfirmed.txt')) ? 'stands' : 'gone'}; ${counts().join(', ') || 'no count file'}`)
  expect(before, `${what}: at most one confirmed line`).toBeLessThanOrEqual(1)
  expect(fs.existsSync(at(root, 'updates', 'confirmed', `${VB}_win32`)), `${what}: the marker stands`).toBe(true)
  const vb = await r.bare(root, at(root, exeName(VB)))
  await english(vb)
  const updated = (await status(vb)).drive.updated ?? null
  const until = Date.now() + 30_000
  while (fs.existsSync(at(root, 'updates', 'unconfirmed.txt')) && Date.now() < until) await nap(200)
  expect(fs.existsSync(at(root, 'updates', 'unconfirmed.txt')), `${what}: the next start deletes unconfirmed.txt`).toBe(false)
  expect(counts(), `${what}: no count file`).toEqual([])
  expect(confirmedLines(), `${what}: no second confirmed line`).toBe(before)
  expect(updated, `${what}: the next start shows no "Updated to version"`).toBeNull()
  await toShell(r, vb)
  await page(vb).run(`return await w.settingsTab(w.L.settings, ${JSON.stringify(en['settings.tab.diagnostics'])})`, 60_000)
  const activity = await page(vb).run<string>('return await w.activity(w.L.auditApplied, 5000)', 60_000)
  const events = activity.split(L.auditApplied).length - 1
  r.note(`${what}: ${events} "${L.auditApplied}" entries in Activity`)
  expect(events, `${what}: at most one update_applied event`).toBeLessThanOrEqual(1)
  await r.quit(vb)
  const offS = r.logCount(root)
  const sf = await sfApp(r, root, exeName(VB))
  await nap(2000)
  expect(r.since(root, offS).filter((l) => /^\S+ win32 counter/.test(l)), `${what}: the start file counts nothing`).toEqual([])
  expect(lastResultLines(root).filter((l) => l.startsWith('fallback ')), `${what}: never a fallback`).toEqual([])
  expect(confirmedLines(), `${what}: still no second confirmed line`).toBe(before)
  await r.quit(sf.app)
}

/**
 * KF (record :6893-6894, §10.4 (f)): vB's main (the AP) killed by its id the moment the confirmation's marker
 * `confirmed\<vB>_win32` lands, before unconfirmed.txt is deleted (the try counts when unconfirmed.txt still stands);
 * then kfNext. Not reached in three tries: the stand-in, labelled: unconfirmed.txt held (FileShare.Read, a deviation
 * from the design's None: the app reads it before the delete) from the apply's `start` line on, so the confirmation's
 * delete fails, which the record treats like the kill (record :2711); then kfNext.
 */
async function kf(r: Row): Promise<void> {
  const marker = (root: Root): string => at(root, 'updates', 'confirmed', `${VB}_win32`)
  for (let t = 1; t <= 4; t++) {
    const standIn = t === 4
    const what = standIn ? 'KF\u{2019}s stand-in (a failed delete of unconfirmed.txt)' : `KF try ${t}`
    if (standIn) notReached(r, 'KF\u{2019}s moment (between the marker and the delete of unconfirmed.txt)', 'confirm/cases.json')
    const root = r.root('A', { suffix: `-${t}` })
    const va = await vaReady(r, root, 'shell', { doc: false })
    await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    await importUpdate(r, root, va, 'U-B')
    await page(va).run('return await w.home()', 30_000)
    const server = standIn ? null : await r.raceServer()
    const p = await pressRestart(r, root, va, 'U-B')
    assertH(r, p)
    if (server === null) {
      await line(r, root, p.f.offset, (l) => isLine(l, applyWriter(VB), 'start', `os=win32 version=${VB}`), 'the apply\u{2019}s start', 6 * MIN)
      const hold = await r.hold(at(root, 'updates', 'unconfirmed.txt'), 'Read')
      const ap = await r.appFrom(root, exeName(VB), p.at, 'AP')
      const until = Date.now() + 90_000
      while (!fs.existsSync(marker(root)) && Date.now() < until) await nap(200)
      await nap(3000)
      p.stop()
      r.note(`${what}: the log since the press: ${JSON.stringify(r.since(root, p.f.offset).slice(-8))}`)
      expect(fs.existsSync(marker(root)), `${what}: the marker is made`).toBe(true)
      expect(fs.existsSync(at(root, 'updates', 'unconfirmed.txt')), `${what}: unconfirmed.txt stays (its delete failed)`).toBe(true)
      await r.quit(ap)
      await hold.release()
      await kfNext(r, root, p, what)
      return
    }
    const stub = await r.stubFrom(root, exeName(VB), p.at)
    const main = await r.mainOf(stub)
    const race = await r.raceKill(server, main, [{ path: join(root.dir, 'updates', 'confirmed', `${VB}_win32`) }], 3 * MIN, what)
    const end = await race.end
    race.stop()
    const unconfirmed = fs.existsSync(at(root, 'updates', 'unconfirmed.txt'))
    const reached = end.kind === 'killed' && unconfirmed
    r.note(`${what}: ${end.kind} (${end.spins} spins${end.detail === '' ? '' : `; ${end.detail}`}); unconfirmed.txt ${unconfirmed ? 'stands' : 'gone'}: ${reached ? 'REACHED' : 'missed'}`)
    if (!reached) {
      p.stop()
      await settleMiss(r, what)
      continue
    }
    const until = Date.now() + 60_000
    while (alive(stub.pid) && Date.now() < until) await nap(200)
    expect(await waitT(r, p), `${what}: T`).toEqual([])
    await kfNext(r, root, p, what)
    return
  }
}

/** A start from a loopback root that showed no window (`Row.follow`'s three ways): the network path's limit, if proved. */
const LOOPBACK_NO_WINDOW = /ended before its window|reached no window|showed no window/
/**
 * T11.R M2: the network path's limit (design.md §5.2: vA may not start from a loopback root) is written only once a
 * control proves it is the path's: the row's processes ended, vA started from the same folder's local spelling must show
 * its window (the limit is then the network path's), else the row fails (the fault is not the path's: a product fault,
 * or the harness). Answers the limit's line, which the row ends `stopped` with (never `passed`).
 */
async function loopbackLimit(r: Row, root: Root, err: unknown): Promise<string> {
  for (const p of await r.rowProcesses()) await r.kill(p.pid, `${r.name}: before the control start from the local spelling`)
  const lockUntil = Date.now() + 30_000
  while (fs.existsSync(join(walkProfile(), 'lockfile')) && Date.now() < lockUntil) await nap(200)
  let control: AppRun
  try {
    control = await r.bare(root, join(root.dir, exeName(VA)))
  } catch (cerr) {
    throw new Error(`${r.name}: vA starts neither from the loopback path (${String(err)}) nor, as the control, from the same folder\u{2019}s local spelling (${String(cerr)}): no limit of the network path`)
  }
  r.note(`${r.name}: the control start of vA from the folder\u{2019}s local spelling showed its window "${control.title}" after ${control.windowMs} ms`)
  await r.quit(control)
  return `LIMIT (design.md \u{a7}5.2): vA does not start from the loopback path (${String(err)}), and from the same folder\u{2019}s local spelling it does (the control start), so the limit is the network path\u{2019}s; the row is stopped, not passed`
}

/**
 * UNC (design.md §1.2; Q8; kl.md :5180-5188, record §10.6 row 10): the hand-off from a drive opened through a network
 * path. The root is the run folder's loopback spelling `\\localhost\C$\…\hr-walk-<id>\U\`; Row.root writes a marker
 * through it first (refused: the row stops, the refusal named, Q8). BX vA from the loopback exe; U-B; "Restart and
 * update": the script cannot start from a network path (cmd.exe refuses a UNC current folder), so no `started`: after
 * 10 s "The update couldn't start." (CF-83's box), HilbertRaum closes, the update stays prepared; three tries, and the
 * fourth start offers no "Try again on this computer" and removes the stuck applying\ (as CE3). If vA does not start from
 * the loopback path, a control start proves the limit first (`loopbackLimit`, T11.R M2), and the row ends `stopped`
 * with the limit's words (design.md §5.2), never `passed`.
 */
async function unc(r: Row): Promise<void> {
  const root = r.root('U')
  let va: AppRun
  try {
    va = await r.bare(root, at(root, exeName(VA)))
  } catch (err) {
    if (!LOOPBACK_NO_WINDOW.test(String(err))) throw err
    throw new StopAfter(await loopbackLimit(r, root, err))
  }
  await english(va)
  await toShell(r, va)
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await importUpdate(r, root, va, 'U-B')
  r.step(1)
  let app = va
  for (let n = 1; n <= 4; n++) {
    if (n > 1) {
      const offStart = r.logCount(root)
      app = await r.bare(root, at(root, exeName(VA)))
      await english(app)
      await toShell(r, app)
      await page(app).run('return await w.home()', 30_000)
      const s = await status(app)
      r.note(`start ${n}: the notice ${JSON.stringify(s.drive.outcome ?? null)}; staged ${JSON.stringify(s.drive.staged ?? null)}; offers ${JSON.stringify(await page(app).run('return w.offers()', 30_000))}`)
      expect(s.drive.outcome?.code, `start ${n}: the notice`).toBe('UPD-HELPER-BLOCKED')
      // The update stays prepared, read on the drive: the sweep reports nothing staged while updates\applying\ exists
      // (staging.ts:991-995), so `drive.staged` is null while the hand-off's folder stands (as CE3, which never reads
      // it); staging\<vB> stands with its staged.json (R4's mark of a staged update).
      expect(fs.existsSync(at(root, 'updates', 'staging', VB)), `start ${n}: staging\\${VB} stands`).toBe(true)
      expect(fs.existsSync(at(root, 'updates', 'staging', VB, 'staged.json')), `start ${n}: the update stays prepared (staged.json)`).toBe(true)
      if (n === 4) {
        expect(s.drive.outcome?.params?.retry, 'the fourth start: no "Try again on this computer"').toBe(false)
        const removed = r.since(root, offStart).filter((l) => isLine(l, appWriter, 'applying-removed'))
        r.note(`start 4: ${JSON.stringify(removed)}`)
        expect(removed.some((l) => l.includes(`version=${VB} reason=stuck`)), 'start 4: applying-removed reason=stuck (A3 (b))').toBe(true)
        expect(fs.existsSync(at(root, 'updates', 'applying')), 'start 4: applying\\ removed').toBe(false)
        await r.quit(app)
        break
      }
    }
    const offset = r.logCount(root)
    const label = n === 1 ? L.restart : L.helperRetry
    const confirmLabel = n === 1 ? L.restart : L.continueUpdate
    const t0 = Date.now()
    r.pressedAt ??= t0
    const pids = treeOf(app.stubPid, await processes(r.ps)).map((x) => x.pid)
    const said = await page(app).run<RestartSaid>(`return await w.restart(${JSON.stringify(label)}, 'confirm', 180000, 30000, ${JSON.stringify(confirmLabel)})`, 240_000)
    r.note(`press ${n}: ${JSON.stringify(said)}`)
    expect(said.dialogButtons, `press ${n}: the restart dialog\u{2019}s buttons`).toEqual([L.notNow, confirmLabel])
    await line(r, root, offset, (l) => isLine(l, appWriter, 'handoff-no-ack', `version=${VB} code=UPD-HELPER-BLOCKED`), 'handoff-no-ack', 30_000)
    const waited = Date.now() - (said.pressedAt ?? t0)
    r.run.time('UNC press to handoff-no-ack', waited, root.leg)
    expect(waited, `press ${n}: the app waited its 10 s for started`).toBeGreaterThanOrEqual(9000)
    const box = await cf83Box(r, app, pids, `press ${n}`)
    expect(box.some((x) => x.includes(en['main.dialog.helperBlocked.title'])), `press ${n}: "${en['main.dialog.helperBlocked.title']}"`).toBe(true)
    expect(pids.some(alive), `press ${n}: HilbertRaum closes after the box`).toBe(false)
    expect(r.since(root, offset).filter((l) => isLine(l, appWriter, 'handoff-started')), `press ${n}: no handoff-started`).toEqual([])
    expect(fs.existsSync(at(root, 'updates', 'applying', `finish-${n}`)), `press ${n}: finish-${n}`).toBe(true)
    expect(lastResultLines(root).pop()?.startsWith(`helper-blocked ${VB} `), `press ${n}: the last result helper-blocked`).toBe(true)
    r.step(n + 1)
  }
  expect(fileSha(at(root, exeName(VA))), 'vA still at the root').toBe(walk.manifest.vA.sha256)
}

describe.runIf(part('4'))('update walk part 4: an older version, a second Kit, \u{a7}10.4\u{2019}s moments, a network path (Windows only)', () => {
  // The final teardown (when part 4 is the last part) goes before the part's hooks (finalTeardown).
  const track = finalTeardown('4')
  partHooks('4')

  it('G0: the guards and the host facts', track('G0', g0), testBudgetMs(5 * MIN))

  it('PO: an older version on the browser profile a newer one wrote', track('PO', po), testBudgetMs(20 * MIN))

  it('TK-S: a second Kit on this computer, the same version', track('TK-S', (r) => secondKit(r, 'vB')), testBudgetMs(30 * MIN))

  it('TK-O: a second Kit on this computer, another version', track('TK-O', (r) => secondKit(r, 'vA')), testBudgetMs(30 * MIN))

  it('KA: the app killed while step 7 writes applying\\ (\u{a7}10.4 (a))', track('KA', ka), testBudgetMs(45 * MIN))

  it('KD: a start file between apply.cmd\u{2019}s rename and the spawn, one joint run (\u{a7}10.4 (d))', track('KD', kd), testBudgetMs(45 * MIN))

  it('KJ5: a live kill in J5, resumed by the start file (\u{a7}10.4 (e))', track('KJ5', (r) => jKill(r, 'KJ5')), testBudgetMs(40 * MIN))

  it('KJ6: a live kill in J6, resumed by the start file (\u{a7}10.4 (e))', track('KJ6', (r) => jKill(r, 'KJ6')), testBudgetMs(40 * MIN))

  it('KFL: a live kill in the final line, the finished applying\\ removed at the next start (\u{a7}10.4 (e))', track('KFL', (r) => jKill(r, 'KFL')), testBudgetMs(40 * MIN))

  it('KF: a kill between the confirmation\u{2019}s marker and the delete of unconfirmed.txt (\u{a7}10.4 (f))', track('KF', kf), testBudgetMs(50 * MIN))

  it('UNC: the hand-off from a loopback network path', track('UNC', unc), testBudgetMs(30 * MIN))
})

// ---------------------------------------------------------------------------------------------------------------------
// Part 5: the restart's timing (P11a T11.8; G-39, W-6; T11.8 design.md §2 as ruled in design-rulings.md), and S10.
// Windows only: a bash host refuses each row by name. update-walk-workflow.test.ts reads part 4's rows from the text up
// to the next part's describe, so nothing between here and that describe may hold a vitest test call.

type TimingLeg = 'TF' | 'TE'
/** Design §2.2 (Q1): 160 generated texts of 1.25 MiB (each under MAX_CHUNKS_PER_DOCUMENT, 1,000), spike 1's seed. */
const GEN = { files: 160, bytes: 1.25 * 1024 * 1024, seed: 12345 } as const
/** Design §2.3: the chat model on every timing root (its manifest's id and file name), from MODEL_VARIABLE's file. */
const TIMING_MODEL = 'qwen3-4b-instruct-q4'
const TIMING_MODEL_FILE = `${TIMING_MODEL}.gguf`
/** A walk root's policy (Row.root's), and the engine install's: the drive allows the download (A9) for the install only;
 *  the app's own internet switch still decides, and is turned off again after it. */
const GATE_POLICY = '{"workspace":{"encryption_required":true}}'
const INSTALL_POLICY = '{"workspace":{"encryption_required":true},"network":{"allow_model_downloads":true}}'
/** The page's bound on the gate with the large workspace: its unlock writes the ~1 GB working copy onto the stick. */
const GATE_MS = 15 * MIN
/** S10: the second start is fired this long before the import's dialog is answered; its `second-instance` comes about
 *  25 s after its start (S-13), while U-B copies onto the USB 2 stick (about 8 to 10 s). */
const S10_LEAD_MS = 22_000
/** Design §2.1's segments, each from the press, in the timing file's order. */
const SEGMENTS = ['vA window gone', 'working copy gone', 'vA main exit', 'vA stub exit', 'applying\\started', 'vB stub', 'vB window', 'Unlock your workspace'] as const

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown }
/** A promise that runs beside the row's next steps, its rejection kept for when it is read (never unhandled). */
const settled = <T>(promise: Promise<T>): Promise<Settled<T>> =>
  promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error })
  )
function unwrap<T>(s: Settled<T>): T {
  if (!s.ok) throw s.error
  return s.value
}

/** The reset copy (design §2.2, §2.4): `<run>\reset\` holds vA's exe, the four start files and the locked large workspace. */
interface ResetCopy {
  dir: string
  password: string
  docs: number
  workingCopyBytes: number
  lockedBytes: number
  importMs: number
}

/** The large workspace's throwaway password (design §2.2): drawn once per walk run into `<run>\T11.8-password.txt` for
 *  the owner's lists (§2.7); never logged. */
function timingPassword(): string {
  const file = join(walk.run.dir, 'T11.8-password.txt')
  if (!fs.existsSync(file)) fs.writeFileSync(file, `t118-${randomBytes(12).toString('hex')}\n`, { flag: 'wx' })
  const pass = fs.readFileSync(file, 'utf8').trim()
  if (!/^t118-[0-9a-f]{24}$/.test(pass)) throw new Error('T11.8-password.txt holds no walk password')
  return pass
}

/** The working copy's bytes: `workspace\hilbertraum.sqlite` and its -wal. */
function workingCopyBytes(root: Root): number {
  let bytes = 0
  for (const name of ['hilbertraum.sqlite', 'hilbertraum.sqlite-wal']) {
    try {
      bytes += fs.statSync(at(root, 'workspace', name)).size
    } catch {
      // absent
    }
  }
  return bytes
}

/**
 * Design §2.2: the large workspace and its reset copy, made once per walk run (`<run>\reset\reset.json` names a whole
 * one; a half one from a broken try is removed first). The texts go to `<run>\gen\`; vA on a root in the run folder
 * creates the workspace with the run's password and the app's internet switch off, imports the texts through
 * `window.api.importDocuments` (the drag-drop seam, spike 1's), waits until the import job is done and no document task
 * runs, then quits (locks); vA's exe, the start files and the locked `workspace\` are copied to `<run>\reset\`.
 */
async function resetCopy(r: Row): Promise<ResetCopy> {
  const dir = join(walk.run.dir, 'reset')
  const record = join(dir, 'reset.json')
  const password = timingPassword()
  // H1e run 4 (2026-12-15): the vault descriptor (`config\workspace.json`: the salt, the KDF parameters, the verifier
  // and the wrapped data key) belongs with the locked `workspace\`; a reset copy made before it was kept is a half one.
  if (fs.existsSync(record) && !fs.existsSync(join(dir, 'config', 'workspace.json'))) {
    checkPlace(join(dir, 'x'), 'delete')
    r.note('a reset copy without its vault descriptor (config\\workspace.json) is removed and made again')
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
  if (fs.existsSync(record)) {
    const kept = JSON.parse(fs.readFileSync(record, 'utf8')) as Omit<ResetCopy, 'dir' | 'password'>
    r.note(`the reset copy of this run is used again: ${JSON.stringify(kept)}`)
    return { ...kept, dir, password }
  }
  if (fs.existsSync(dir)) {
    checkPlace(join(dir, 'x'), 'delete')
    r.note('a half reset copy (no reset.json) is removed first')
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
  const t0 = Date.now()
  const texts = await writeWalkTexts(join(walk.run.dir, 'gen'), GEN.files, GEN.bytes, GEN.seed)
  r.run.time('the large workspace\u{2019}s texts written', Date.now() - t0)
  const root = r.root('A', { suffix: 'W' })
  const va = await r.bare(root, at(root, exeName(VA)))
  await english(va)
  await toShell(r, va, password)
  await page(va).eval("window.api.updateSettings({ allowNetwork: false }).then(() => 'ok')", 30_000)
  const t1 = Date.now()
  const job = await page(va).eval<{ jobId: string; documentIds: string[] }>(`window.api.importDocuments(${JSON.stringify(texts)})`, 300_000)
  r.note(`the import of ${texts.length} texts: job ${job.jobId}, ${job.documentIds.length} documents`)
  const until = Date.now() + testBudgetMs(90 * MIN)
  let told = Date.now()
  for (;;) {
    const s = await page(va).eval<{ total: number; completed: number; failed: number; done: boolean }>(`window.api.getImportJob(${JSON.stringify(job.jobId)})`, 60_000)
    if (s.done) {
      r.note(`the import job is done: ${JSON.stringify(s)}`)
      break
    }
    if (Date.now() > until) throw new Error(`the import job is not done: ${JSON.stringify(s)}`)
    if (Date.now() - told > 5 * MIN) {
      told = Date.now()
      r.note(`the import: ${s.completed} of ${s.total} done, ${s.failed} failed, ${Math.round((Date.now() - t1) / 1000)} s in`)
    }
    await nap(2000)
  }
  for (;;) {
    const tasks = await page(va).eval<number>('window.api.listActiveDocTasks().then((t) => t.length)', 60_000)
    if (tasks === 0) break
    if (Date.now() > until) throw new Error(`${tasks} document tasks still run`)
    await nap(2000)
  }
  const importMs = Date.now() - t1
  r.run.time('the large workspace\u{2019}s import (to no document task left)', importMs)
  const statuses = await page(va).eval<string[]>('window.api.listDocuments().then((d) => d.map((x) => x.status))', 60_000)
  const counts = [...new Set(statuses)].map((s) => `${statuses.filter((x) => x === s).length} ${s}`).join(', ')
  const wc = workingCopyBytes(root)
  r.note(`the large workspace: ${statuses.length} documents (${counts}); the working copy ${wc} bytes`)
  expect(statuses.length, 'every generated text is listed').toBe(GEN.files)
  await r.quit(va, 'taskkill', 15 * MIN)
  expect(fs.existsSync(at(root, 'workspace', 'hilbertraum.sqlite')), 'locked: the working copy is gone').toBe(false)
  const t2 = Date.now()
  fs.mkdirSync(dir)
  await fs.promises.copyFile(walk.manifest.vA.exe, join(dir, exeName(VA)), fs.constants.COPYFILE_EXCL)
  for (const name of START_FILES) await fs.promises.copyFile(join(walk.manifest.launchers, name), join(dir, name), fs.constants.COPYFILE_EXCL)
  await fs.promises.cp(at(root, 'workspace'), join(dir, 'workspace'), { recursive: true, errorOnExist: true, force: false })
  fs.mkdirSync(join(dir, 'config'))
  await fs.promises.copyFile(at(root, 'config', 'workspace.json'), join(dir, 'config', 'workspace.json'), fs.constants.COPYFILE_EXCL)
  const kept = { docs: statuses.length, workingCopyBytes: wc, lockedBytes: filesIn(join(dir, 'workspace')).bytes, importMs }
  fs.writeFileSync(record, `${JSON.stringify(kept)}\n`, { flag: 'wx' })
  r.run.time('the reset copy made', Date.now() - t2)
  r.note(`the reset copy ${redact(dir)}: ${JSON.stringify(kept)}`)
  return { ...kept, dir, password }
}

let modelChecked: { path: string; size: number } | null = null
/** Design §2.3: MODEL_VARIABLE's file (read only; D: is a real Kit), its size and sha256 read against its manifest in the
 *  builds' model-manifests, once per part. */
async function modelSource(r: Row): Promise<{ path: string; size: number }> {
  if (modelChecked !== null) return modelChecked
  const path = process.env[MODEL_VARIABLE] ?? ''
  if (!isAbsolute(path) || basename(path) !== TIMING_MODEL_FILE || !fs.existsSync(path)) throw new Error(`${MODEL_VARIABLE} names no ${TIMING_MODEL_FILE}`)
  const manifest = fs.readFileSync(join(walk.manifest.manifests, 'chat', `${TIMING_MODEL}.yaml`), 'utf8')
  const sha = /^sha256: ([0-9a-f]{64})\s*$/m.exec(manifest)?.[1]
  const size = Number(/^ {2}size_bytes: (\d+)\s*$/m.exec(manifest)?.[1])
  if (sha === undefined || !Number.isSafeInteger(size)) throw new Error(`the manifest of ${TIMING_MODEL} names no sha256 or size`)
  expect(fs.statSync(path).size, 'the model file\u{2019}s size is its manifest\u{2019}s').toBe(size)
  const t0 = Date.now()
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(path, { highWaterMark: 4 << 20 })) hash.update(chunk as Buffer)
  expect(hash.digest('hex'), 'the model file\u{2019}s sha256 is its manifest\u{2019}s').toBe(sha)
  r.note(`the model file ${redact(path)} (read only): ${size} bytes, its manifest\u{2019}s sha256, read in ${Date.now() - t0} ms`)
  modelChecked = { path, size }
  return modelChecked
}

/**
 * Design §2.3, as changed at H1e (2026-12-15, owner: "install on C:, copy over"): the engine for the timing roots, installed
 * once per walk run by the app itself on a root in the run folder (NTFS) and kept as `<run>\engine\runtime\`
 * (`engine.json` names a whole one; a half one from a broken try is removed first). The app's own install onto the exFAT
 * timing sticks fails: Windows' tar unpacks every file but exits 1 on "Can't restore time" (#1100, fixed apart on master;
 * the walk's builds come from this branch). So a timing root gets this copy, as a Kit prepared before sale has its
 * engine. The drive's policy and the app's internet switch are opened for the install only (A9), and closed again.
 */
async function engineCopy(r: Row): Promise<string> {
  const dir = join(walk.run.dir, 'engine')
  const record = join(dir, 'engine.json')
  if (fs.existsSync(record)) {
    r.note(`the engine copy of this run is used again: ${fs.readFileSync(record, 'utf8').trim()}`)
    return join(dir, 'runtime')
  }
  if (fs.existsSync(dir)) {
    checkPlace(join(dir, 'x'), 'delete')
    r.note('a half engine copy (no engine.json) is removed first')
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
  const root = r.root('A', { suffix: 'EN' })
  fs.writeFileSync(at(root, 'config', 'policy.json'), INSTALL_POLICY)
  try {
    const va = await r.bare(root, at(root, exeName(VA)))
    await english(va)
    await toShell(r, va)
    const t1 = Date.now()
    await page(va).eval("window.api.updateSettings({ allowNetwork: true }).then(() => 'ok')", 30_000)
    const plan = await page(va).eval<{ kind: string; items: Array<{ family: string; version: string; backend: string; safetyNet: boolean; sizeBytes: number | null }> }>('window.api.getEnginePlan()', 60_000)
    r.note(`the engine plan (${plan.kind}): ${plan.items.map((i) => `${i.family} ${i.version} ${i.backend}${i.safetyNet ? ' (safety net)' : ''} ${String(i.sizeBytes)} bytes`).join('; ')}`)
    const job = await page(va).eval<{ jobId: string }>('window.api.downloadEngine()', 60_000)
    const until = Date.now() + testBudgetMs(30 * MIN)
    let s: { status: string; error: string | null; unverified: boolean; families?: string[] }
    for (;;) {
      s = await page(va).eval<typeof s>(`window.api.getEngineJob(${JSON.stringify(job.jobId)})`, 30_000)
      if (['done', 'failed', 'cancelled'].includes(s.status) || Date.now() > until) break
      await nap(1000)
    }
    await page(va).eval("window.api.updateSettings({ allowNetwork: false }).then(() => 'ok')", 30_000)
    const on = await page(va).eval<boolean>('window.api.getSettings().then((x) => x.allowNetwork)', 30_000)
    r.note(`the engine install: ${JSON.stringify(s)} after ${Date.now() - t1} ms; the app\u{2019}s internet switch ${on ? 'still on' : 'off again'}`)
    // H1e (2026-12-15): a failed install says only "could not be unpacked", and CLEAN removes the root with its log; the
    // app's own log tail names the step and the file.
    if (s.status !== 'done') {
      const tail = await page(va)
        .eval<string[]>('window.api.getLogTail()', 30_000)
        .catch((err: unknown) => [`the app\u{2019}s log tail was not read: ${String(err)}`])
      const lines = tail.filter((l) => /engine|extract|unpack|archive|tar |staging|runtime/i.test(l)).slice(-40)
      r.note(`the engine install failed; the app\u{2019}s log tail, ${lines.length} of ${tail.length} lines:\n${lines.join('\n')}`)
    }
    expect(s.status, 'the engine install').toBe('done')
    expect(on, 'the app\u{2019}s internet switch is off again').toBe(false)
    const st = await page(va).eval<{ installed: boolean; version: string | null; backend: string | null; missingFamilies: string[] }>('window.api.getEngineStatus()', 60_000)
    r.note(`the engine on the root: ${JSON.stringify(st).slice(0, 400)}`)
    expect(st.missingFamilies, 'the chat engine is on the root').not.toContain('llama_cpp')
    r.run.time('the engine installed by the app (on a root in the run folder)', Date.now() - t1)
    await r.quit(va)
  } finally {
    fs.writeFileSync(at(root, 'config', 'policy.json'), GATE_POLICY)
  }
  const t2 = Date.now()
  fs.mkdirSync(dir)
  await fs.promises.cp(at(root, 'runtime'), join(dir, 'runtime'), { recursive: true, errorOnExist: true, force: false })
  const kept = filesIn(join(dir, 'runtime'))
  fs.writeFileSync(record, `${JSON.stringify(kept)}\n`)
  r.run.time('the engine copy made', Date.now() - t2)
  r.note(`the engine copy: ${JSON.stringify(kept)}`)
  return join(dir, 'runtime')
}

/**
 * Design §2.3: a timing root (TF's kept for part 7 while the last part is later than 5, Q12) with the chat model copied
 * onto it and the run's engine copy (`engineCopy`), then vA started once on it, its throwaway workspace made (the reset
 * replaces it), and the engine read as installed by the app on this root.
 */
async function timingRoot(r: Row, leg: TimingLeg): Promise<Root> {
  const model = await modelSource(r)
  const engine = await engineCopy(r)
  const root = r.root(leg, { keep: leg === 'TF' && lastPart() > 5 })
  const t0 = Date.now()
  const dest = at(root, 'models', 'chat', TIMING_MODEL_FILE)
  fs.mkdirSync(dirname(dest), { recursive: true })
  await fs.promises.copyFile(model.path, dest, fs.constants.COPYFILE_EXCL)
  expect(fs.statSync(dest).size, 'the model copy\u{2019}s size').toBe(model.size)
  r.run.time('the model copied onto the root', Date.now() - t0, leg)
  const t1 = Date.now()
  await fs.promises.cp(engine, at(root, 'runtime'), { recursive: true, errorOnExist: true, force: false })
  const copied = filesIn(at(root, 'runtime'))
  expect(copied, 'the engine copy on the root').toEqual(filesIn(engine))
  r.run.time('the engine copied onto the root', Date.now() - t1, leg)
  const va = await r.bare(root, at(root, exeName(VA)))
  await english(va)
  await toShell(r, va)
  const st = await page(va).eval<{ installed: boolean; version: string | null; backend: string | null; missingFamilies: string[] }>('window.api.getEngineStatus()', 60_000)
  r.note(`the engine on the root (copied, ${JSON.stringify(copied)}): ${JSON.stringify(st).slice(0, 400)}`)
  expect(st.missingFamilies, 'the chat engine is on the root').not.toContain('llama_cpp')
  await r.quit(va)
  return root
}

/**
 * Design §2.4, the agent's reset between runs: with none of the row's apps running, `updates\`, `workspace\`, every root
 * app and the start files (and a `.new` beside one) removed; vA's exe, the start files, the locked `workspace\` and its
 * vault descriptor `config\workspace.json` (H1e run 4: without it the root kept the throwaway workspace's, and the reset
 * workspace never unlocked) copied back from the reset copy; `runtime\`, `models\` and the rest of `config\` stay. OK
 * when the root holds vA's bytes only and no `updates\`. A removal that fails names the Restart Manager's holders of what
 * it left (never a file under `updates\applying\`: the guard refuses those).
 */
async function resetRoot(r: Row, root: Root, copy: ResetCopy): Promise<void> {
  const t0 = Date.now()
  if (root.letter !== null) checkSubst(root.letter, root.dir)
  const running = await r.rowProcesses()
  if (running.length > 0) throw new Error(`the reset needs no app of the row running: ${running.map((p) => `${p.pid} ${redact(p.path)}`).join('; ')}`)
  for (const name of ['updates', 'workspace', ...rootApps(root), ...START_FILES.flatMap((n) => [n, `${n}.new`])]) {
    const path = join(root.dir, name)
    if (!fs.existsSync(path)) continue
    checkPlace(path, 'delete')
    try {
      await fs.promises.rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch (err) {
      const left = fs.statSync(path).isDirectory()
        ? (fs.readdirSync(path, { recursive: true }) as string[]).map((n) => join(path, n)).filter((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile() === true)
        : [path]
      const asked = left.filter((f) => rmRefusal([f]) === null).slice(0, 50)
      const holders = await rmHolders(r.ps, asked).catch((e: unknown) => {
        if (e instanceof GuardRefusal) throw e
        return [`not read: ${String(e)}`]
      })
      r.note(`the reset could not remove ${name}: ${String(err)}; the Restart Manager on ${asked.length} of the ${left.length} files left: ${holders.join(' / ') || 'no holder'}`)
      throw err
    }
  }
  await fs.promises.copyFile(join(copy.dir, exeName(VA)), at(root, exeName(VA)), fs.constants.COPYFILE_EXCL)
  for (const name of START_FILES) await fs.promises.copyFile(join(copy.dir, name), at(root, name), fs.constants.COPYFILE_EXCL)
  await fs.promises.cp(join(copy.dir, 'workspace'), at(root, 'workspace'), { recursive: true, errorOnExist: true, force: false })
  await fs.promises.copyFile(join(copy.dir, 'config', 'workspace.json'), at(root, 'config', 'workspace.json'))
  expect(rootApps(root), 'reset: the root holds vA only').toEqual([exeName(VA)])
  expect(fileSha(at(root, exeName(VA))), 'reset: vA\u{2019}s bytes').toBe(walk.manifest.vA.sha256)
  expect(fs.existsSync(at(root, 'updates')), 'reset: no updates\\').toBe(false)
  r.run.time('reset (design \u{a7}2.4)', Date.now() - t0, root.leg)
  r.note(`the root reset in ${Date.now() - t0} ms`)
}

/** Design §2.5: whether this box started vB's bytes before: a start of vB in this walk run's log, or vB's sha256 in another
 *  walk run's restart timing (each part 0 builds its own key into vB, so its hash is new to the box). */
function vbSeen(): string {
  const sha = walk.manifest.vB.sha256
  const starts = fs.readFileSync(walk.run.logFile, 'utf8').split('\n').filter((l) => l.includes(`${exeName(VB)}: stub `)).length
  const temp = realTemp()
  const others = fs
    .readdirSync(temp)
    .filter((n) => /^hr-walk-[0-9a-f]{12}-logs$/.test(n) && n !== basename(walk.run.logDir))
    .filter((n) => {
      try {
        return fs.readFileSync(join(temp, n, 'restart-timing.jsonl'), 'utf8').includes(sha)
      } catch {
        return false
      }
    })
  return starts === 0 && others.length === 0 ? 'no' : `yes (${starts} vB starts in this run\u{2019}s log${others.length > 0 ? `; its hash in ${others.join(', ')}` : ''})`
}

/** C4: the model running on the root's engine (not the mock runtime) and one answer given, before the press. */
async function modelAnswer(r: Row, app: AppRun, leg: TimingLeg): Promise<void> {
  const t0 = Date.now()
  const started = await page(app).run<string>(`return JSON.stringify(await window.api.useModel(${JSON.stringify(TIMING_MODEL)}))`, testBudgetMs(10 * MIN))
  r.note(`useModel: ${started.slice(0, 200)}`)
  const s = await page(app).run<{ running: boolean; healthy: boolean; modelId: string | null; backend?: string; gpuName?: string | null; message: string }>(
    `const end = Date.now() + ${10 * MIN}; for (;;) { const s = await window.api.getRuntimeStatus(); if ((s.running && s.healthy) || Date.now() > end) return s; await w.sleep(1000) }`,
    11 * MIN
  )
  if (!s.running || !s.healthy) throw new Error(`the model does not run: ${JSON.stringify(s).slice(0, 300)}`)
  expect(s.backend, 'the root\u{2019}s engine, not the mock runtime').not.toBe('mock')
  r.run.time('the model running (useModel to healthy)', Date.now() - t0, leg)
  const t1 = Date.now()
  const answer = await page(app).run<string>(
    "const c = await window.api.createConversation({ mode: 'chat' }); const m = await window.api.sendChatMessage(c.id, 'In one short sentence: what is a portable drive?'); return String(m.content || '')",
    testBudgetMs(10 * MIN)
  )
  expect(answer.trim().length, 'one answer given').toBeGreaterThan(0)
  r.run.time('one answer', Date.now() - t1, leg)
  r.note(`the model ${String(s.modelId)} on ${String(s.backend)}${s.gpuName ? ` (${s.gpuName})` : ''} answered ${answer.length} characters in ${Date.now() - t1} ms`)
}

interface Moments {
  wcGone: number | null
  started: number | null
  windowGone: number | null
  /** The working copy was absent when the watch began (its moment then means nothing). */
  wcAbsent: boolean
}
/**
 * Design §2.1's moments from the press that no other read gives: the working copy gone and `updates\applying\started`
 * made (20 ms file polls), and vA's window hidden or gone (20 ms Win32 polls in a PowerShell server of the watch's own,
 * which the walk's busy server would delay; it is stopped by its own id).
 */
async function watchMoments(r: Row, root: Root, hwnd: number | null, ms: number): Promise<{ stop(): Promise<Moments> }> {
  const wc = at(root, 'workspace', 'hilbertraum.sqlite')
  const started = at(root, 'updates', 'applying', 'started')
  const seen: Moments = { wcGone: null, started: null, windowGone: null, wcAbsent: !fs.existsSync(wc) }
  let going = true
  const files = (async () => {
    const until = Date.now() + ms
    while (going && Date.now() < until && (seen.wcGone === null || seen.started === null)) {
      const now = Date.now()
      if (seen.wcGone === null && !fs.existsSync(wc)) seen.wcGone = now
      if (seen.started === null && fs.existsSync(started)) seen.started = now
      await nap(20)
    }
  })()
  const server = new PsServer(walk.run.dir)
  let win: Promise<void> = Promise.resolve()
  try {
    if (hwnd === null) throw new Error('vA\u{2019}s window was not found')
    await server.win()
    win = server
      .run(
        `$h = [long]${hwnd}; $end = [DateTimeOffset]::UtcNow.AddMilliseconds(${ms}); $at = 'not seen'; while ([DateTimeOffset]::UtcNow -lt $end) { $s = [HrWalkWin]::Shape($h); if ($s -eq 'gone' -or $s.StartsWith('visible=0')) { $at = [string][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + ' ' + $s; break }; Start-Sleep -Milliseconds 20 }; $at`,
        ms + 30_000
      )
      .then(
        (said) => {
          const m = /^(\d+) (.*)$/.exec(said.trim())
          if (m) seen.windowGone = Number(m[1])
          else r.note(`the window watch: ${said.trim()}`)
        },
        (err: unknown) => {
          if (going) r.note(`the window watch: ${String(err)}`)
        }
      )
  } catch (err) {
    r.note(`the window watch did not start: ${String(err)}`)
  }
  return {
    stop: async () => {
      going = false
      await files
      if (seen.windowGone === null) server.stop()
      await win
      server.stop()
      return seen
    }
  }
}

/** HF (design §1.1): every apply cmd.exe seen from the press (the Q2 rule), and whether it runs in a Windows job. */
function watchApplyJobs(r: Row): { stop(): Promise<string[]> } {
  const said: string[] = []
  const seen = new Set<number>()
  let going = true
  const loop = (async () => {
    while (going) {
      try {
        for (const c of await r.applyCmds()) {
          if (seen.has(c.pid)) continue
          seen.add(c.pid)
          const job = await inJob(r.ps, c.pid)
          said.push(`${c.pid} ${job}`)
          r.run.fact(`part ${walk.part} row ${r.name}: the apply cmd.exe ${c.pid} in a job: ${job}`)
        }
      } catch (err) {
        r.note(`the apply cmd watch: ${String(err)}`)
      }
      await nap(250)
    }
  })()
  return {
    stop: async () => {
      going = false
      await loop
      return said
    }
  }
}

/** The first moment a UI Automation name in `pid`'s windows holds `text` (polled), or null after `ms` (noted). */
async function uiaShown(r: Row, pid: number, text: string, ms: number): Promise<number | null> {
  const until = Date.now() + ms
  let last = ''
  for (;;) {
    try {
      if ((await uiaNames(r.ps, pid)).some((e) => e.name.includes(text))) return Date.now()
    } catch (err) {
      last = String(err)
    }
    if (Date.now() > until) {
      r.note(`UI Automation never read "${text}" in ${pid}\u{2019}s windows within ${Math.round(ms / 1000)} s${last === '' ? '' : ` (the last error: ${last.slice(0, 200)})`}`)
      return null
    }
    await nap(250)
  }
}

/** C8 (design §2.1) in the window the apply started (no DevTools there): the unlock by UI Automation, then Home's notice
 *  "HilbertRaum was updated to version <vB>." read the same way. Answers `read`, or `not read (why)`. */
async function c8Read(r: Row, ap: AppRun, password: string): Promise<string> {
  const until = Date.now() + testBudgetMs(60_000)
  let said: string
  for (;;) {
    said = await uiaUnlock(r.ps, ap.mainPid, password)
    if (!/^no-(field|button)$/.test(said) || Date.now() > until) break
    await nap(1000)
  }
  r.note(`C8: the unlock by UI Automation: ${said}`)
  if (said !== 'pressed') return `not read (the unlock: ${said})`
  const shown = await uiaShown(r, ap.mainPid, `${L.updatedLead}${VB}`, GATE_MS)
  if (shown === null) return 'not read (the notice not found by UI Automation)'
  r.note(`C8: Home shows "${L.updatedLead}${VB}." (UI Automation)`)
  return 'read'
}

/** One run of the timing file (restart-timing.jsonl beside the walk log). */
interface TimingRecord {
  run: string
  leg: TimingLeg
  n: number
  at: string
  /** The press to "Unlock your workspace" in vB's window, or to vB's window when UI Automation did not read that title. */
  stated: number
  statedBy: 'Unlock your workspace' | 'the vB window'
  segments: Record<string, number | null>
  handoffStartedMs: number | null
  workingCopyBytes: number
  importMs: number
  vbSha: string
  vbSeen: string
  usb: string | null
  c8: string
  applyJobs: string[]
  security: { before: string; after: string }
}

/** The lock's time per GB (Q1): the press to the working copy gone, per 10^9 bytes of the working copy (ms). */
function lockPerGb(x: TimingRecord): number | null {
  const ms = x.segments['working copy gone']
  return ms === null || ms === undefined || x.workingCopyBytes === 0 ? null : ms / (x.workingCopyBytes / 1e9)
}

/** The timing file (design §2.1, §2.6; Q1, Q2): the run appended to restart-timing.jsonl, and restart-timing.txt written
 *  again from every run there: the table, the worst case, the dialog's number, the lock's time per GB, each run's USB
 *  line, apply cmd.exe and security reads, and the host facts. */
function recordTiming(rec: TimingRecord): void {
  const dir = walk.run.logDir
  fs.appendFileSync(join(dir, 'restart-timing.jsonl'), `${JSON.stringify(rec)}\n`)
  const all = fs
    .readFileSync(join(dir, 'restart-timing.jsonl'), 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as TimingRecord)
  const sec = (ms: number | null | undefined): string => (ms === null || ms === undefined ? '-' : (ms / 1000).toFixed(1))
  const out: string[] = [
    `The restart's timing (P11a T11.8; design 2.1 and 2.6; G-39, W-6), walk run ${walk.run.id}, written ${new Date().toISOString()}`,
    'Seconds from the click on the restart dialog\u{2019}s confirm; "stated" ends when vB\u{2019}s window shows "Unlock your workspace" (read by UI Automation), or at vB\u{2019}s window when that was not read.',
    ['leg', 'run', 'stated', 'by', ...SEGMENTS, 'handoff-started ms', 'import', 'working copy GB', 'lock s/GB', 'vB seen before', 'C8'].join('\t'),
    ...all.map((x) => {
      const perGb = lockPerGb(x)
      return [x.leg, x.n, sec(x.stated), x.statedBy, ...SEGMENTS.map((k) => sec(x.segments[k])), x.handoffStartedMs ?? '-', sec(x.importMs), (x.workingCopyBytes / 1e9).toFixed(3), perGb === null ? '-' : sec(perGb), x.vbSeen, x.c8].join('\t')
    })
  ]
  const worst = all.reduce<TimingRecord | null>((w, x) => (w === null || x.stated > w.stated ? x : w), null)
  // T11.R L4: where the worst run's "stated" ended, and every run that ended at the vB window (its title not read): such
  // a run's "stated" is short of "Unlock your workspace", so the minutes may come out one too few.
  const atWindow = all.filter((x) => x.statedBy === 'the vB window').map((x) => `${x.leg} run ${x.n}`)
  const ends = atWindow.length === 0 ? 'every run ended at "Unlock your workspace"' : `${atWindow.length} of ${all.length} runs ended at the vB window (the title not read; their stated time is short of "Unlock your workspace"): ${atWindow.join(', ')}`
  if (worst !== null) out.push(`worst: ${sec(worst.stated)} s (${worst.leg} run ${worst.n}, stated by ${worst.statedBy === 'the vB window' ? 'the vB window' : '"Unlock your workspace"'}; ${ends}); the dialog's number (Q2: ceil(max(1.25 x worst, worst + 30 s) / 60 s)): ${statedMinutes(worst.stated)} minutes; the Mac USB 2 estimate (design 2.5) is not in it`)
  for (const leg of ['TF', 'TE'] as const) {
    const per = all.filter((x) => x.leg === leg).map(lockPerGb).filter((v): v is number => v !== null)
    if (per.length > 0) out.push(`the lock's time per GB on ${leg} (Q1; the press to the working copy gone, per 10^9 bytes of it): ${per.map((v) => sec(v)).join(', ')} s/GB (mean ${sec(per.reduce((a, b) => a + b, 0) / per.length)})`)
  }
  for (const x of all) out.push(`${x.leg} run ${x.n} (${x.at}): vB ${x.vbSha.slice(0, 16)}; USB ${x.usb ?? '-'}; apply cmd.exe ${x.applyJobs.join(', ') || 'none seen'}; security before: ${x.security.before}; after: ${x.security.after}`)
  try {
    out.push('the host facts (host-facts.txt):', ...fs.readFileSync(walk.run.factsFile, 'utf8').split('\n').filter((l) => l.trim() !== ''))
  } catch {
    out.push('the host facts: host-facts.txt not read')
  }
  fs.writeFileSync(join(dir, 'restart-timing.txt'), `${out.join('\n')}\n`)
}

/**
 * One timed run (design §2.1): TF's USB 2 check, the reset, BX vA with the large workspace unlocked, the model running
 * and one answer given, U-B imported, then "Restart and update" pressed with the moments watched; H, T, CONF-AP; C8 in
 * the apply's window, else BX vB proves the documents and CONF-BX with the notice "not read". Nothing starts the app
 * while the walk waits for vB (C7, S-13).
 */
async function timingRun(r: Row, root: Root, leg: TimingLeg, n: number, copy: ResetCopy): Promise<void> {
  const usb = leg === 'TF' ? checkUsb2((l) => r.note(l), `${r.name} run ${n}`) : null
  await resetRoot(r, root, copy)
  const seenBefore = vbSeen()
  const since = Date.now()
  const before = await securityState(r.ps, since)
  const va = await r.bare(root, at(root, exeName(VA)), { budgetMs: testBudgetMs(6 * MIN) })
  await english(va)
  const tu = Date.now()
  try {
    await toShell(r, va, copy.password, GATE_MS)
  } catch (err) {
    // H1e run 4 (2026-12-15): the unlock of the reset workspace went back to its form, and CLEAN removes the root with
    // its update.log (one line per unlock attempt): what the window shows and the drive's own lines, before it does.
    const shown = await page(va)
      .eval<string>('document.body.innerText', 10_000)
      .catch((e: unknown) => `the window's text was not read: ${String(e)}`)
    const log = at(root, 'updates', 'update.log')
    const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split(/\r?\n/).slice(-30) : ['(no updates\\update.log)']
    r.note(`run ${n}: the unlock did not reach the app; the window shows: ${shown.replace(/\s+/g, ' ').slice(0, 1500)}`)
    r.note(`run ${n}: the drive's update.log, last ${lines.length} lines:\n${lines.join('\n')}`)
    throw err
  }
  r.run.time('the large workspace unlocked (BX vA)', Date.now() - tu, leg)
  await modelAnswer(r, va, leg)
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  const ti = Date.now()
  await importUpdate(r, root, va, 'U-B')
  const importMs = Date.now() - ti
  await page(va).run('return await w.home()', 30_000)
  const wc = workingCopyBytes(root)
  const hwnd = (await windowsOf(r.ps, [va.mainPid])).find((x) => x.visible && x.title !== '')?.hwnd ?? null
  const moments = await watchMoments(r, root, hwnd, testBudgetMs(15 * MIN))
  const jobs = watchApplyJobs(r)
  const stopWatches = async (): Promise<{ seen: Moments; applyJobs: string[] }> => ({ seen: await moments.stop(), applyJobs: await jobs.stop() })
  let p: Pressed
  let t: Promise<Settled<string[]>>
  let ap: AppRun
  try {
    p = await pressRestart(r, root, va, 'U-B', { goneMs: 10 * MIN })
    t = settled(waitT(r, p, testBudgetMs(15 * MIN)))
    ap = await r.appFrom(root, exeName(VB), p.at, 'AP', testBudgetMs(15 * MIN))
  } catch (err) {
    await stopWatches()
    throw err
  }
  const { seen, applyJobs } = await stopWatches()
  const titleAt = await uiaShown(r, ap.mainPid, en['gate.unlock.title'], testBudgetMs(3 * MIN))
  const stubAt = (await processes(r.ps)).find((x) => x.pid === ap.stubPid)?.created ?? null
  assertH(r, p)
  expect(unwrap(await t), 'T').toEqual([])
  await confirmed(r, p, ap)
  const c8 = await c8Read(r, ap, copy.password)
  await r.quit(ap, 'taskkill', 15 * MIN)
  if (c8 !== 'read') {
    // The fallback: BX vB proves the documents, and the confirmation stands (CONF read again; a later start of vB reads
    // no `updated`, K5's read 7: only the confirming start shows the notice, here the apply's).
    const vb = await r.bare(root, at(root, exeName(VB)), { budgetMs: testBudgetMs(6 * MIN) })
    await english(vb)
    await toShell(r, vb, copy.password, GATE_MS)
    expect(await page(vb).run<number>('return (await window.api.listDocuments()).length', 60_000), 'BX vB lists the large workspace\u{2019}s documents').toBe(copy.docs)
    expect(checkConf(p.f, lines(r, p)), 'CONF after BX vB').toEqual([])
    await r.quit(vb, 'taskkill', 15 * MIN)
  }
  const after = await securityState(r.ps, since)
  const from = (moment: number | null | undefined): number | null => (moment === null || moment === undefined ? null : moment - p.at)
  if (seen.wcAbsent) r.note('the working copy was absent when the watch began: its moment is not recorded')
  const segments: Record<(typeof SEGMENTS)[number], number | null> = {
    'vA window gone': from(seen.windowGone),
    'working copy gone': seen.wcAbsent ? null : from(seen.wcGone),
    'vA main exit': from(p.mainExit),
    'vA stub exit': from(p.stubExit),
    'applying\\started': from(seen.started),
    'vB stub': from(stubAt),
    'vB window': from(ap.windowAt),
    'Unlock your workspace': from(titleAt)
  }
  for (const [k, v] of Object.entries(segments)) if (v !== null) r.run.time(`the press to ${k}`, v, leg)
  const stated = segments['Unlock your workspace'] ?? segments['vB window']!
  const handoff = /\bms=(\d+)/.exec(lines(r, p).find((l) => isLine(l, appWriter, 'handoff-started', `version=${VB} ms=`)) ?? '')?.[1]
  r.note(`run ${n}: stated ${stated} ms (${titleAt === null ? 'to the vB window' : 'to "Unlock your workspace"'}); ${JSON.stringify(segments)}; C8 ${c8}`)
  recordTiming({
    run: walk.run.id,
    leg,
    n,
    at: new Date(p.at).toISOString(),
    stated,
    statedBy: titleAt === null ? 'the vB window' : 'Unlock your workspace',
    segments,
    handoffStartedMs: handoff === undefined ? null : Number(handoff),
    workingCopyBytes: wc,
    importMs,
    vbSha: walk.manifest.vB.sha256,
    vbSeen: seenBefore,
    usb,
    c8,
    applyJobs,
    security: { before, after }
  })
}

/** TM-F and TM-E (design §2.5, Q3): the reset copy (made once per walk run), the timing root, then three timed runs. */
async function timingLeg(r: Row, leg: TimingLeg): Promise<void> {
  const copy = await resetCopy(r)
  r.step(1)
  const root = await timingRoot(r, leg)
  r.step(2)
  for (const n of [1, 2, 3]) {
    await timingRun(r, root, leg, n, copy)
    r.step(2 + n)
  }
}

/**
 * S10 (design §1.2; OD-2's m5 on the USB 2 stick, Q17): vA on a TF root, its import's dialog open, vB put on the root, a
 * second start of vA fired S10_LEAD_MS before the dialog is answered, so its `second-instance` lands while U-B copies onto
 * the stick; the slot's Quit pressed while copying (M5_WATCH); after the next start no half import. Three tries; "not
 * reached" is a recorded limit, never a failure, as m5's.
 */
async function s10(r: Row): Promise<void> {
  const m = walk.manifest
  const root = r.root('TF')
  const vbAt = at(root, exeName(VB))
  const next = async (): Promise<AppRun> => {
    if (fs.existsSync(vbAt)) await retryWhileHeld((t) => r.note(t), 'vB taken off the root', () => fs.unlinkSync(vbAt))
    const app = await r.bare(root, at(root, exeName(VA)))
    await english(app)
    await toShell(r, app)
    return app
  }
  let va = await vaReady(r, root, 'shell', { doc: false })
  r.step(1)
  let pressed: { pressed: boolean; seen: string[] } | null = null
  for (let tryN = 1; tryN <= 3 && pressed === null; tryN++) {
    const what = `S10 try ${tryN}`
    await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    const pids = treeOf(va.stubPid, await processes(r.ps)).map((x) => x.pid)
    r.note(`${what}: ${await page(va).run<string>("await w.until(() => w.buttons(w.L.importButton).length > 0, 'the import button', 30000); return w.click(w.L.importButton)", 40_000)}`)
    // As m5: the import's own older-than-drive check ran at the press; vB goes on the root while its dialog is open.
    await nap(800)
    const t0 = Date.now()
    if (!fs.existsSync(vbAt)) await fs.promises.copyFile(m.vB.exe, vbAt, fs.constants.COPYFILE_EXCL)
    r.note(`${what}: vB put on the root in ${Date.now() - t0} ms`)
    const fired = Date.now()
    const second = settled(r.secondStart(root, at(root, exeName(VA))))
    await nap(Math.max(0, fired + S10_LEAD_MS - Date.now()))
    const watchFrom = Date.now()
    await page(va).run(M5_WATCH, 10_000)
    const dialog = await answerOpenDialog(r.ps, va.mainPid, m.updates['U-B'].file, 60_000)
    r.note(`${what}: the dialog answered ${Date.now() - fired} ms after the second start: ${dialog}`)
    const watched = await untilQuit<{ pressed: boolean; seen: string[] } | { pressed: boolean; ended: true; seen: string[] }>(
      r,
      what,
      () => page(va).run<{ pressed: boolean; seen: string[] }>('return await window.__m5', 40_000),
      (s) => s.data as { pressed: boolean; seen: string[] },
      watchFrom
    ).catch((err: unknown) => ({ pressed: false, ended: true as const, seen: [`the page ended before it answered: ${String(err)}`] }))
    // F14, as m5: pressed while copying, not reached (tried again), or the page ended (a failure).
    const path = 'ended' in watched ? 'the page ended' : watched.pressed ? 'pressed while copying' : 'not reached'
    r.note(`${what}: ${path}; ${JSON.stringify(watched)}`)
    expect(path, `${what}: the path taken`).not.toBe('the page ended')
    if (watched.pressed) {
      const t1 = Date.now()
      while (pids.some(alive) && Date.now() - t1 < 60_000) await nap(200)
      expect(pids.some(alive), `${what}: the process ends`).toBe(false)
      va.page?.close()
      va.page = null
      r.run.time('S10 (OD-2 m5 on USB 2) the press to the process gone', Date.now() - t1, root.leg)
      pressed = watched
    }
    const s = await second
    r.note(`${what}: the second start ${s.ok ? JSON.stringify(s.value) : `failed: ${String(s.error)}`}`)
    if (!watched.pressed) {
      await r.quit(va)
      // The import ended staged: taken off again for the next try (the walk's own setup between tries).
      const staging = join(root.dir, 'updates', 'staging')
      if (fs.existsSync(staging)) {
        for (const v of fs.readdirSync(staging)) r.note(`${what}: staging holds ${v} (staged.json ${fs.existsSync(join(staging, v, 'staged.json')) ? 'present' : 'absent'}); removed for the next try`)
        checkPlace(join(staging, 'x'), 'delete')
        fs.rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      }
      va = await next()
    }
  }
  if (pressed !== null) {
    va = await next()
    await noHalfImport(r, root, va, 'S10')
  } else r.note('S10: not reached in three tries (Q17, a limit): the slot\u{2019}s Quit never stood while the import copied (the states seen above)')
  await r.quit(va)
  r.step(2)
}

describe.runIf(part('5'))('update walk part 5: the restart\u{2019}s timing (Windows only)', () => {
  // The final teardown (when part 5 is the last part) goes before the part's hooks (finalTeardown).
  const track = finalTeardown('5')
  partHooks('5')

  it('G0: the guards and the host facts', track('G0', g0), testBudgetMs(5 * MIN))

  it(
    'TM-F: the restart\u{2019}s timing on the USB 2 stick, three runs (the first with a vB this box never started)',
    track('TM-F', (r) => timingLeg(r, 'TF')),
    testBudgetMs(240 * MIN)
  )

  it('TM-E: the restart\u{2019}s timing on the USB 3 stick, three runs', track('TM-E', (r) => timingLeg(r, 'TE')), testBudgetMs(180 * MIN))

  it('S10: OD-2\u{2019}s fifth measurement on the USB 2 stick (the slot\u{2019}s Quit while an import copies)', track('S10', s10), testBudgetMs(40 * MIN))
})

// ---------------------------------------------------------------------------------------------------------------------
// Parts 6 and 7: the engine rows (P11a T11.8 C4; design.md §1.3 and §1.4 as ruled in design-rulings.md Q9, Q13, Q14,
// A10, A11, and as brief-impl-3 changed them). Every row has its own root: in E:'s walk folder in part 6
// (HILBERTRAUM_UPDATE_WALK_TIMING_E), on the pull stick in part 7 (HILBERTRAUM_UPDATE_WALK_PULL), the model copied from
// HILBERTRAUM_UPDATE_WALK_MODEL (read only), the engine installed by the app on the root itself (#1101: its unpack works on
// exFAT). The drive's policy and the app's internet switch are opened for an engine job, D-1's download and Δ61-16's
// copies only, and closed again after it (A9). A row's job is a true update from the older engine
// HILBERTRAUM_UPDATE_WALK_OLD_ENGINE names (RM-1a), or the reinstall stand-in (split-t85c §1): a recorded library moved
// away, a model start (the "files damaged" verdict), the library moved back, then the job **Install the AI engine
// again** starts (its IPC request). After every row: the folder listing, a model start on the engine with one answer,
// and the app's log tail saved to `<logs>\engine-logs\`. A moment is classified by the layout it left (split-t85c §2) and
// judged by the recovery branch that layout takes (runtime-download.ts recoverEngineFolder).

type EngineLeg = 'TE' | 'P' | 'V' | 'U'
/** The engine's install marker, written last inside a staged copy (runtime-download.ts stageEngineInstall). */
const MARKER = '.hilbertraum-runtime.json'
/** The stand-ins' library: one every Windows build records. */
const LIB = 'ggml-base.dll'
const SERVER = 'llama-server.exe'
const REINSTALL = { families: ['llama_cpp'], reinstall: true } as const
const UPDATE = { families: ['llama_cpp'], update: true } as const
/** The start's recovery lines (runtime-download.ts:2712, :2758, :2771, :2784, :2789) and a held marker's (:1962). */
const RECOVERY = {
  moved: 'Engine swap recovery: a folder could not be moved; left as it is',
  complete: 'Engine swap recovery: the install is complete; its leftovers are deleted',
  finished: 'Engine swap recovery: the interrupted swap is finished',
  rolledBack: 'Engine swap recovery: the interrupted swap is rolled back',
  incomplete: 'Engine swap recovery: incomplete leftovers are deleted',
  held: 'Engine swap recovery: a marker could not be read just now; this family is left as it is'
} as const
/** RM-1a: the kill this long after `win.new` appeared (split-t85c §2's watcher: "sleep 1"), while tar writes. */
const TAR_LEAD_MS = 700
/** D-1: the kill this long after the archive appeared in `win\`, while it downloads. */
const DOWNLOAD_LEAD_MS = 300
/** A moment's bound: the job's download, unpack and swap (about 10 s on E: at H1e) with room to spare. */
const MOMENT_MS = 5 * MIN
const TRIES = 3
/** When the part's first engine root was begun (R3's read of the security program's events since then). */
let engineSince = 0

const llamaDir = (root: Root): string => join(root.dir, 'runtime', 'llama.cpp')
const winDir = (root: Root, suffix: '' | '.new' | '.old' = ''): string => join(llamaDir(root), `win${suffix}`)

interface EngineMarker {
  version: string
  binaries: Record<string, string>
}
function markerOf(dir: string): EngineMarker | null {
  try {
    const m = JSON.parse(fs.readFileSync(join(dir, MARKER), 'utf8')) as Partial<EngineMarker>
    return typeof m.version === 'string' ? { version: m.version, binaries: m.binaries ?? {} } : null
  } catch {
    return null
  }
}
/** A copy as the app judges it (engineFolderComplete): `whole` when its marker parses and every file it records is
 *  there; `short` when a recorded file is missing; `unmarked` with no marker; `absent`. */
type FolderState = 'absent' | 'whole' | 'short' | 'unmarked'
function stateOf(dir: string): FolderState {
  if (!fs.existsSync(dir)) return 'absent'
  const m = markerOf(dir)
  if (m === null) return 'unmarked'
  const keys = Object.keys(m.binaries)
  return keys.length > 0 && keys.every((k) => fs.existsSync(join(dir, ...k.split('/')))) ? 'whole' : 'short'
}
interface Layout {
  win: FolderState
  next: FolderState
  old: FolderState
  versions: Record<'win' | 'next' | 'old', string | null>
}
function layoutOf(root: Root): Layout {
  const v = (suffix: '' | '.new' | '.old'): string | null => markerOf(winDir(root, suffix))?.version ?? null
  return { win: stateOf(winDir(root)), next: stateOf(winDir(root, '.new')), old: stateOf(winDir(root, '.old')), versions: { win: v(''), next: v('.new'), old: v('.old') } }
}
const layoutText = (l: Layout): string =>
  (['win', 'next', 'old'] as const).map((k) => `${k === 'win' ? 'win' : k === 'next' ? 'win.new' : 'win.old'} ${l[k]}${l.versions[k] === null ? '' : ` ${l.versions[k]}`}`).join(', ')
/** An interrupted swap: a staging or a replaced copy beside the install folder. */
const interrupted = (l: Layout): boolean => l.next !== 'absent' || l.old !== 'absent'
/** What the next start makes of a layout (runtime-download.ts recoverEngineFolder, :2753-2790): the version the install
 *  folder holds after it (null: no engine) and the line it logs (null: no leftovers, nothing logged). */
function recoveryOf(l: Layout): { version: string | null; line: string | null } {
  if (!interrupted(l)) return { version: l.win === 'whole' ? l.versions.win : null, line: null }
  if (l.win === 'whole') return { version: l.versions.win, line: RECOVERY.complete }
  if (l.next === 'whole') return { version: l.versions.next, line: RECOVERY.finished }
  if (l.old === 'whole') return { version: l.versions.old, line: RECOVERY.rolledBack }
  return { version: null, line: RECOVERY.incomplete }
}

/** Every file below `dir` as `<relative path> <sha256>`, sorted; none when `dir` is absent. */
function treeHashes(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  return (fs.readdirSync(dir, { recursive: true }) as string[])
    .filter((rel) => fs.statSync(join(dir, rel)).isFile())
    .map((rel) => `${rel} ${fileSha(join(dir, rel)) ?? '?'}`)
    .sort()
}
/** R2 ("a marker never stands over a short file", split-delta61 row 5): every file a marked copy records, read against the
 *  marker's SHA-256; answers the files that are missing or differ. */
function markerMismatches(dir: string): string[] {
  const m = markerOf(dir)
  if (m === null) return []
  return Object.entries(m.binaries)
    .filter(([key, sha]) => fileSha(join(dir, ...key.split('/'))) !== sha.toLowerCase())
    .map(([key]) => key)
}

/** A file of evidence beside the walk log: `<logs>\engine-logs\part<n>-<row>-<label>.txt`. */
function evidence(r: Row, label: string, lines: readonly string[]): string {
  const dir = join(walk.run.logDir, 'engine-logs')
  fs.mkdirSync(dir, { recursive: true })
  const file = join(dir, `part${walk.part}-${r.name}-${label}.txt`)
  fs.writeFileSync(file, `${lines.join('\n')}\n`)
  return file
}
/** The app's log tail (its own redaction applied; at most 200 lines), saved as evidence (split-t85c §2 "After every row";
 *  the Save to file dialog's whole log is not driven: a deviation). Δ61-9 reads every one of them for `name-refused`. */
async function appLog(r: Row, app: AppRun, label: string): Promise<string[]> {
  const lines = await page(app)
    .eval<string[]>('window.api.getLogTail()', 30_000)
    .catch((err: unknown) => [`${LOG_NOT_READ}: ${String(err)}`])
  evidence(r, `log-${label}`, lines)
  const refused = lines.filter((l) => l.includes('name-refused'))
  if (refused.length > 0) r.note(`\u{394}61-9: ${refused.length} name-refused line(s) in the log (${label})`)
  return lines
}
/** The one line `appLog` saves in place of a log tail it could not read. */
const LOG_NOT_READ = 'the log tail was not read'
/** T11.R L3: the saved app logs among `files` (`part<n>-<row>-log-<label>.txt` in `dir`) that hold LOG_NOT_READ's line in
 *  place of a tail: a count over one of them proves nothing, so Δ61-9 and R3 fail on one. */
function unreadLogs(dir: string, files: readonly string[]): string[] {
  return files.filter((n) => n.includes('-log-') && fs.readFileSync(join(dir, n), 'utf8').startsWith(`${LOG_NOT_READ}: `))
}
/** The engine folder's listing (split-t85c §2 "After every row"): each entry with its file count and marker. */
function listing(r: Row, root: Root, what: string): string {
  const dir = llamaDir(root)
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
  const text = names
    .map((n) => {
      const p = join(dir, n)
      const st = fs.statSync(p, { throwIfNoEntry: false })
      if (st === undefined || !st.isDirectory()) return `${n} (${st?.size ?? '?'} bytes)`
      const m = markerOf(p)
      return `${n}\\ (${filesIn(p).files} files, ${m === null ? 'no marker' : `marker ${m.version}`}${fs.existsSync(join(p, 'cpu')) ? `; cpu\\ ${stateOf(join(p, 'cpu'))}` : ''})`
    })
    .join('; ')
  r.note(`runtime\\llama.cpp ${what}: ${text || 'empty'}`)
  return text
}
/** The siblings (split-t85c §2, review-1 :82): a marked copy and a half-filled one beside the install folder, which no job
 *  and no start may touch; their files and hashes. */
const SIBLINGS = ['win@b99999', 'win@b99999.new'] as const
const siblingsList = (root: Root): string[] => SIBLINGS.flatMap((n) => treeHashes(join(llamaDir(root), n)).map((l) => `${n}\\${l}`))
function siblingsMake(r: Row, root: Root): string[] {
  const win = winDir(root)
  fs.cpSync(win, join(llamaDir(root), SIBLINGS[0]), { recursive: true, errorOnExist: true, force: false })
  fs.mkdirSync(join(llamaDir(root), SIBLINGS[1]))
  for (const n of fs.readdirSync(win).filter((x) => /^ggml.*\.dll$/i.test(x))) fs.copyFileSync(join(win, n), join(llamaDir(root), SIBLINGS[1], n), fs.constants.COPYFILE_EXCL)
  const list = siblingsList(root)
  evidence(r, 'siblings-before', list)
  r.note(`the siblings ${SIBLINGS.join(' and ')} made: ${list.length} files`)
  return list
}
function siblingsSame(r: Row, root: Root, before: readonly string[]): void {
  const after = siblingsList(root)
  evidence(r, 'siblings-after', after)
  expect(after, 'the siblings are as they were (split-t85c \u{a7}2)').toEqual(before)
}

/** The drive's policy closed again (GATE_POLICY); a root a pull took away is closed after its re-plug (`replug`). */
function closePolicy(r: Row | bash.BashRow, root: Root): boolean {
  try {
    fs.writeFileSync(at(root, 'config', 'policy.json'), GATE_POLICY)
    return true
  } catch (err) {
    r.note(`the drive\u{2019}s policy is not closed now (${(err as NodeJS.ErrnoException).code ?? String(err)}): the root is not there (a pull); closed after the re-plug`)
    return false
  }
}
/** Part 6 and 7's policy and internet window (A9): the drive's policy allows the download and the app's switch is on for
 *  `body` only; both closed again after it, whatever happened (a killed app keeps its switch on until the next start
 *  turns it off: `engineApp`). */
async function netWindow<T>(r: Row | bash.BashRow, root: Root, app: AppRun, what: string, body: () => Promise<T>): Promise<T> {
  fs.writeFileSync(at(root, 'config', 'policy.json'), INSTALL_POLICY)
  const t0 = Date.now()
  r.note(`the network window opens: ${what}`)
  try {
    await page(app).eval("window.api.updateSettings({ allowNetwork: true }).then(() => 'ok')", 30_000)
    return await body()
  } finally {
    // A struck app has no page any more: `page` throws at once, which the async wrapper turns into the catch.
    const on = await (async () => page(app).eval<boolean>('window.api.updateSettings({ allowNetwork: false }).then((s) => s.allowNetwork)', 30_000))().catch(() => null)
    const closed = closePolicy(r, root)
    r.note(`the network window closes (${what}) after ${Date.now() - t0} ms; the drive\u{2019}s policy ${closed ? 'closed' : 'closed after the re-plug'}; the app\u{2019}s switch ${on === false ? 'off' : `not read as off (${String(on)}; the app ended)`}`)
    r.run.time(`network window: ${what}`, Date.now() - t0, root.leg)
  }
}

interface EngineJob {
  jobId: string
  status: string
  error: string | null
  families?: string[]
  reinstall?: boolean
  update?: boolean
  /** Part 8: the archives' sha256 checked against the pins (false), the bytes, the file way's end (types.ts). */
  unverified?: boolean
  receivedBytes?: number
  totalBytes?: number | null
  way?: 'file'
  ignored?: string[]
  fileEnd?: { reason: string; files?: string[]; missing?: string[] }
}
interface EnginePreview {
  kind: string
  items: Array<{ family: string; version: string; backend: string; safetyNet: boolean; url: string; sizeBytes: number | null }>
}
interface EngineState {
  installed: boolean
  version: string | null
  missingFamilies: string[]
  /** An optional family (kiwix-tools) missing: never in `missingFamilies` (runtime-download.ts:301-304). */
  missingOptionalFamilies?: string[]
  reinstallableFamilies?: string[]
  engineVersions?: Array<{ family: string; installed: string | null; pinned: string; relation: string; writesPinFolder?: boolean }>
  /** Part 8 (record §6.5): the offer's trigger after an update, and a cut-off install this start removed. */
  afterUpdate?: boolean
  interrupted?: boolean
}
interface EngineProblemSeen {
  family: string
  reason: string
  afterInstall?: boolean
  /** P11b T11.6 round 4b-1: the verdict is on the pin folder (`win@<P>`), not `win\` (engineProblems' `pinFolder`). */
  pinFolder?: boolean
}
const TERMINAL = ['done', 'failed', 'cancelled']
const engineState = (app: AppRun): Promise<EngineState> => page(app).eval<EngineState>('window.api.getEngineStatus()', 60_000)
const problemsOf = (app: AppRun): Promise<EngineProblemSeen[]> =>
  page(app)
    .eval<{ engineProblems?: EngineProblemSeen[] }>('window.api.getAppStatus()', 30_000)
    .then((s) => s.engineProblems ?? [])
const enginePlan = (app: AppRun, request: object | null): Promise<EnginePreview> =>
  page(app).eval<EnginePreview>(`window.api.getEnginePlan(${request === null ? '' : JSON.stringify(request)})`, 60_000)
/** A job started as the screen's Confirm starts it (`downloadEngine`); a refusal at its start answers `refused` with the
 *  text the app gave. */
async function jobStart(r: Row | bash.BashRow, app: AppRun, request: object | null): Promise<EngineJob | { refused: string }> {
  const said = await page(app).run<EngineJob | { refused: string }>(
    `try { return await window.api.downloadEngine(${request === null ? '' : JSON.stringify(request)}) } catch (e) { return { refused: String((e && e.message) || e) } }`,
    60_000
  )
  r.note(`the engine job ${JSON.stringify(request)}: ${'refused' in said ? `refused: ${said.refused}` : `${said.jobId} ${said.status}`}`)
  return said
}
function started(said: EngineJob | { refused: string }): EngineJob {
  if ('refused' in said) throw new Error(`the engine job was refused: ${said.refused}`)
  return said
}
async function jobEnd(r: Row | bash.BashRow, app: AppRun, jobId: string, ms: number): Promise<EngineJob> {
  const until = Date.now() + ms
  for (;;) {
    const s = await page(app).eval<EngineJob>(`window.api.getEngineJob(${JSON.stringify(jobId)})`, 30_000)
    if (TERMINAL.includes(s.status) || Date.now() > until) {
      r.note(`the engine job ${jobId}: ${s.status}${s.error === null ? '' : ` (${s.error})`}`)
      return s
    }
    await nap(250)
  }
}

/** A start on an engine root: english, its log tail read before the unlock (the start's recovery lines) and saved, the
 *  workspace unlocked, the app's internet switch off. */
async function engineApp(r: Row, root: Root, label: string): Promise<{ app: AppRun; log: string[] }> {
  const app = await r.bare(root, at(root, exeName(VA)))
  await english(app)
  const log = await appLog(r, app, `${label}-start`)
  await toShell(r, app)
  await page(app).eval("window.api.updateSettings({ allowNetwork: false }).then(() => 'ok')", 30_000)
  return { app, log: [...log, ...(await appLog(r, app, `${label}-unlocked`))] }
}
/** OLD_ENGINE_VARIABLE's folder (read only), or null when unset: an install folder `…\runtime\llama.cpp\win` whose marker
 *  names a version. */
function oldEngine(): string | null {
  const dir = process.env[OLD_ENGINE_VARIABLE] ?? ''
  if (dir === '') return null
  if (!isAbsolute(dir) || !/\\runtime\\llama\.cpp\\win$/i.test(dir) || markerOf(dir) === null) throw new Error(`${OLD_ENGINE_VARIABLE} names no engine install folder with a marker`)
  return dir
}
/** The default install by the app on the root (network window), its plan noted. */
async function installDefault(r: Row, root: Root, app: AppRun): Promise<void> {
  const t0 = Date.now()
  const plan = await enginePlan(app, null)
  r.note(`the engine plan (${plan.kind}): ${plan.items.map((i) => `${i.family} ${i.version} ${i.backend}${i.safetyNet ? ' (safety net)' : ''} ${String(i.sizeBytes)} bytes`).join('; ')}`)
  const job = await netWindow(r, root, app, 'the engine install', async () => jobEnd(r, app, started(await jobStart(r, app, null)).jobId, testBudgetMs(30 * MIN)))
  if (job.status !== 'done') await appLog(r, app, 'install-failed')
  expect(job.status, 'the engine install by the app on the root').toBe('done')
  r.run.time('the engine installed by the app (on the root)', Date.now() - t0, root.leg)
  expect((await engineState(app)).missingFamilies, 'the chat engine is on the root').not.toContain('llama_cpp')
}
/**
 * A root with the model (MODEL_VARIABLE's file, read only) and an engine: the app's install, OLD_ENGINE_VARIABLE's copy,
 * or none; vA started on it and its workspace made. After the app's install the row gets a fresh session (fix round 1,
 * H3a): a "files damaged" verdict in the session that installed the copy is `afterInstall` (engine-load.ts, #532/#670):
 * it has a text of its own, and no reinstall when the loader refused the copy (`repairable`, #678, #1026). A person meets
 * a damaged engine in a later session. A row that needs the install session itself (Δ61-1: the first hash after a fresh install) asks
 * for it with `session` 'install'.
 */
async function engineRoot(r: Row, leg: EngineLeg, engine: 'install' | 'old' | 'none' = 'install', session: 'fresh' | 'install' = 'fresh'): Promise<{ root: Root; app: AppRun }> {
  if (engineSince === 0) engineSince = Date.now()
  const model = await modelSource(r)
  const root = r.root(leg)
  const t0 = Date.now()
  const dest = at(root, 'models', 'chat', TIMING_MODEL_FILE)
  fs.mkdirSync(dirname(dest), { recursive: true })
  await fs.promises.copyFile(model.path, dest, fs.constants.COPYFILE_EXCL)
  expect(fs.statSync(dest).size, 'the model copy\u{2019}s size').toBe(model.size)
  r.run.time('the model copied onto the root', Date.now() - t0, leg)
  if (engine === 'old') {
    const old = oldEngine()
    if (old === null) throw new Error(`${OLD_ENGINE_VARIABLE} is not set`)
    fs.cpSync(old, winDir(root), { recursive: true, errorOnExist: true, force: false })
    r.note(`the older engine copied from ${redact(old)} (read only): marker ${markerOf(winDir(root))?.version ?? '?'}`)
  }
  const { app } = await engineApp(r, root, 'setup')
  if (engine === 'install') await installDefault(r, root, app)
  listing(r, root, 'after the setup')
  if (engine !== 'install' || session === 'install') return { root, app }
  await r.quit(app)
  const fresh = await engineApp(r, root, 'fresh')
  r.note('a fresh session after the install (a verdict in the installing session would be afterInstall, with a text of its own)')
  return { root, app: fresh.app }
}

interface RunSeen {
  running: boolean
  healthy: boolean
  modelId: string | null
  startingModelId?: string | null
  /** #599: a start requested and not settled (its weight check included). */
  startRequested?: boolean
  backend?: string
  message?: string
}
/** A model start (the runtime stopped first): the status once it runs healthy, or once nothing runs or starts. */
async function modelRun(r: Row, app: AppRun, label: string, ms = 10 * MIN): Promise<RunSeen> {
  await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  const t0 = Date.now()
  const said = await page(app).run<string>(
    `try { return JSON.stringify(await window.api.useModel(${JSON.stringify(TIMING_MODEL)})) } catch (e) { return 'refused: ' + String((e && e.message) || e) }`,
    testBudgetMs(ms)
  )
  const s = await page(app).run<RunSeen>(
    `const t0 = Date.now(); for (;;) { const s = await window.api.getRuntimeStatus(); if ((s.running && s.healthy) || (!s.running && !s.startingModelId && Date.now() - t0 > 3000) || Date.now() - t0 > ${ms}) return s; await w.sleep(500) }`,
    ms + MIN
  )
  r.note(`a model start (${label}): ${said.slice(0, 160)}; ${s.running ? 'running' : 'not running'}${s.healthy ? ', healthy' : ''} on ${String(s.backend)} after ${Date.now() - t0} ms${s.message ? ` (${s.message})` : ''}`)
  return s
}
/** The model on the root's engine (not the demo runtime) and one answer: split-t85c §2's "a model start (expected ok)". */
async function modelOk(r: Row, app: AppRun, label: string): Promise<number> {
  const t0 = Date.now()
  const s = await modelRun(r, app, label)
  expect(s.running && s.healthy, `the model runs (${label})`).toBe(true)
  expect(s.backend, `the root\u{2019}s engine, not the demo runtime (${label})`).not.toBe('mock')
  const answer = await page(app).run<string>(
    "const c = await window.api.createConversation({ mode: 'chat' }); const m = await window.api.sendChatMessage(c.id, 'In one short sentence: what is a portable drive?'); return String(m.content || '')",
    testBudgetMs(10 * MIN)
  )
  expect(answer.trim().length, `one answer (${label})`).toBeGreaterThan(0)
  r.run.time(`a model start and one answer (${label})`, Date.now() - t0, r.roots[0]?.leg ?? '-')
  return Date.now() - t0
}
/** split-t85c §2 "After every row": the listing, a model start on the engine with one answer (the older engine: its
 *  start to health only, `oldEngineStarts`), the saved log. */
async function rowEnd(r: Row, root: Root, app: AppRun): Promise<void> {
  listing(r, root, 'at the row\u{2019}s end')
  const old = oldEngine()
  const version = markerOf(winDir(root))?.version ?? null
  if (old !== null && version !== null && version === markerOf(old)?.version) await oldEngineStarts(r, app)
  else await modelOk(r, app, 'the row\u{2019}s end')
  await appLog(r, app, 'end')
}
/**
 * The older engine (b9849) at a row's end: "it starts" is its llama-server reaching health, never a chat answer
 * (orchestrator, H3a go, 2026-12-15: b9849 on Vulkan has hung mid-chat on this GTX 1070 Ti). A start that hangs (a server
 * running, no health within 5 min) has its servers' threads (state and wait reason) recorded and is labelled, not read as
 * the product's fault; a start that ended with no server of the engine fails.
 */
async function oldEngineStarts(r: Row, app: AppRun): Promise<void> {
  const s = await modelRun(r, app, 'the older engine at the row\u{2019}s end (to health only)', 5 * MIN).catch((err: unknown) => {
    r.note(`the older engine\u{2019}s start did not answer: ${String(err).slice(0, 200)}`)
    return null
  })
  if (s !== null && s.running && s.healthy && s.backend !== 'mock') {
    r.note(`the older engine starts (health on ${String(s.backend)}; no chat answer asked of it)`)
    return
  }
  const servers = (await r.rowProcesses()).filter((p) => p.name.toLowerCase() === SERVER)
  for (const p of servers) {
    const threads = await r.ps
      .run(`@((Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue).Threads | Group-Object ThreadState, WaitReason | ForEach-Object { [string]$_.Name + ' x' + $_.Count }) -join '; '`, 60_000)
      .catch((err: unknown) => `not read (${String(err).slice(0, 200)})`)
    r.note(`B9849 HANG (labelled, not read as the product\u{2019}s fault): llama-server ${p.pid}, its threads: ${threads.trim()}`)
  }
  expect(servers.length, 'the older engine starts: a server of it runs (a hang is labelled, not failed)').toBeGreaterThan(0)
}

/** Whether this computer's engine plan has the `cpu\` safety net: the app's install put a `win\cpu\` (b12110 Vulkan on
 *  Box-W has none). A half that needs one is labelled with NO_CPU_NET and passes (fix round 1, H3a). */
const cpuNetIn = (root: Root): boolean => fs.existsSync(join(winDir(root), 'cpu'))
const NO_CPU_NET = 'not on this computer\u{2019}s engine plan (no cpu\\ net)'
/** What a start could persist for the next session: the GPU latch (`gpuAutoDisabled`, `gpuLastError`,
 *  `gpuAutoDisabledEngine`), as one string to compare. */
const latchOf = (app: AppRun): Promise<string> =>
  page(app).eval<string>('window.api.getSettings().then((s) => JSON.stringify([s.gpuAutoDisabled, s.gpuLastError, s.gpuAutoDisabledEngine]))', 30_000)
/** The mock runtime's own words in every reply (runtime/mock.ts:100-102). */
const SIMULATED = 'this reply is simulated'
/**
 * A model start that ended on the ladder's rung-4 mock (factory.ts:832-837; #530 when the OS refused every rung) is never
 * accepted silently (fix round 1, H3a): its designed outcome is checked. The notice in the window (`notice`, when not
 * null), a reply that says it is simulated, and the GPU latch as it was before the start (nothing the next session keeps;
 * #530: nothing persisted, nothing latched).
 */
async function mockOutcome(r: Row, app: AppRun, label: string, notice: string | null, latchBefore: string): Promise<void> {
  const shown = notice === null ? '' : await bodyHolding(r, app, [notice], 60_000)
  const reply = await page(app).run<string>(
    "const c = await window.api.createConversation({ mode: 'chat' }); const m = await window.api.sendChatMessage(c.id, 'In one short sentence: what is a portable drive?'); return String(m.content || '')",
    testBudgetMs(3 * MIN)
  )
  const latch = await latchOf(app)
  r.note(`${label}: the start ended on the rung-4 mock; the notice ${notice === null ? 'not asked' : shown.includes(notice) ? 'shown' : 'NOT shown'}; a reply: ${JSON.stringify(reply.slice(0, 200))}; the GPU latch ${latch} (before the start ${latchBefore})`)
  if (notice !== null) expect(shown, `${label}: the rung-4 mock\u{2019}s notice`).toContain(notice)
  expect(reply, `${label}: the rung-4 mock\u{2019}s reply says it is simulated`).toContain(SIMULATED)
  expect(latch, `${label}: nothing persisted that the next session would keep`).toBe(latchBefore)
}

/** The reinstall stand-in's verdict (split-t85c §1): LIB moved out of `win\` (within the root), a model start (the OS
 *  loader's "files damaged" verdict for the main build), the runtime stopped, LIB moved back. The session keeps the
 *  verdict, so **Install the AI engine again** is admitted (registerEngineIpc `repairable`). `keep` (R4): the model the
 *  ladder started on the `cpu\` net is left running. Without a `cpu\` net the start ends on the rung-4 mock, whose
 *  designed outcome is checked (`mockOutcome`). Answers the model start's status. */
async function verdict(r: Row, root: Root, app: AppRun, keep = false): Promise<RunSeen> {
  const file = join(winDir(root), LIB)
  const away = join(root.dir, 'hr-walk-aside', LIB)
  const latch = await latchOf(app)
  fs.mkdirSync(dirname(away), { recursive: true })
  fs.renameSync(file, away)
  try {
    const seen = await modelRun(r, app, 'the stand-in\u{2019}s verdict', 5 * MIN)
    if (seen.backend === 'mock') await mockOutcome(r, app, 'the stand-in\u{2019}s verdict', en['main.runtime.engineCannotRun'], latch)
    const until = Date.now() + 2 * MIN
    let problems = await problemsOf(app)
    while (!problems.some((p) => p.family === 'llama_cpp' && p.reason === 'files-damaged') && Date.now() < until) {
      await nap(500)
      problems = await problemsOf(app)
    }
    r.note(`the stand-in\u{2019}s verdict (${LIB} moved away): ${JSON.stringify(problems)}`)
    expect(problems.some((p) => p.family === 'llama_cpp' && p.reason === 'files-damaged' && p.afterInstall !== true), 'the "files damaged" verdict').toBe(true)
    return seen
  } finally {
    if (!keep) {
      await page(app)
        .eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
        .catch(() => undefined)
    }
    fs.renameSync(away, file)
  }
}
/** The job a try runs: the true update when asked and the engine is older than the pin, else the reinstall stand-in. */
async function jobFor(r: Row, root: Root, app: AppRun, update: boolean): Promise<object> {
  if (update) {
    const v = (await engineState(app)).engineVersions?.find((f) => f.family === 'llama_cpp')
    if (v?.relation === 'older') {
      r.note(`the job: a true update, ${String(v.installed)} to ${v.pinned}`)
      return UPDATE
    }
    r.note(`the job: the reinstall stand-in (no older engine on the root: ${JSON.stringify(v ?? null)})`)
  }
  await verdict(r, root, app)
  return REINSTALL
}
/** The main build's archive name, as the job downloads it into `win\` (assets.ts archiveNameFromUrl). */
async function mainArchive(app: AppRun, request: object): Promise<string> {
  const plan = await enginePlan(app, request)
  const item = plan.items.find((i) => i.family === 'llama_cpp' && !i.safetyNet)
  if (item === undefined) throw new Error(`no main build in the plan: ${JSON.stringify(plan)}`)
  return basename(new URL(item.url).pathname)
}

/** The moments (split-t85c §2; design.md §1.3): RM-1a while tar writes `win.new`; RM-1b after its marker, before the first
 *  rename; RM-1c between the renames; RM-1d during the `cpu\` carry and during `win.old`'s delete; D-1 while the archive
 *  downloads; R2's 1 s after the job is done. */
type Moment = '1a' | '1b' | '1c' | '1d-carry' | '1d-old' | 'download' | 'done'
/** design.md §5.2's case names, per moment: the scripts' and the engine suite's cases for the state each leaves. */
const MOMENT_CASES: Record<Moment, string> = {
  '1a': 'engine-download.test.ts: a staging folder without its marker is deleted at the start',
  '1b': 'engine-download.test.ts: a whole staging folder beside a complete install is deleted at the start',
  '1c': 'engine-download.test.ts: the interrupted swap is finished at the start, the cpu/ net carried',
  '1d-carry': 'engine-download.test.ts: a cpu/ net left in .old is carried at the start',
  '1d-old': 'engine-download.test.ts: an unmarked .old beside a complete install is deleted at the start',
  download: 'engine-download.test.ts: a partial archive in the install folder',
  done: 'engine-download.test.ts: the background delete of .old'
}

/**
 * One try at a moment: the job's holds and watchers armed (design.md §1.3's means, widened as split-t85c §2 says by holds
 * that make a rename retry for 12 s), the job started in a network window, and at the moment `strike` (a kill of the app's
 * tree by its pid, or the owner's pull). Answers whether the watcher saw the moment, whether the strike was done (a kill
 * done, a pull seen) and the job's last state read.
 */
async function moment(r: Row, root: Root, app: AppRun, m: Moment, request: object, strike: () => Promise<boolean>): Promise<{ seen: boolean; struck: boolean; job: EngineJob | null }> {
  const win = winDir(root)
  const next = winDir(root, '.new')
  const old = winDir(root, '.old')
  const server = await r.raceServer()
  const holds: Array<{ release(): Promise<string | null> }> = []
  let job: EngineJob | null = null
  const zip = m === 'download' ? await mainArchive(app, request) : ''
  try {
    let first: RaceTarget[] = []
    if (m === '1a') first = [{ path: next }]
    if (m === 'download') first = [{ path: join(win, zip) }, { path: join(win, `${zip}.part`) }]
    if (m === '1b') {
      holds.push(await r.hold(join(win, SERVER), 'Read'))
      first = [{ path: join(next, MARKER) }]
    }
    if (m === '1c') {
      holds.push(await r.holdWhen(join(next, SERVER), 'Read', [{ path: join(next, MARKER) }], MOMENT_MS))
      first = [{ path: win, gone: true }]
    }
    let hA: (Hold & { held: Promise<number | null> }) | null = null
    let hB: (Hold & { held: Promise<number | null> }) | null = null
    if (m === '1d-carry') {
      const cpu = fs.existsSync(join(win, 'cpu')) ? (fs.readdirSync(join(win, 'cpu')).filter((n) => fs.statSync(join(win, 'cpu', n)).isFile()).sort()[0] ?? null) : null
      if (cpu === null) {
        r.note(`1d-carry: ${NO_CPU_NET}: no file in it to carry`)
        return { seen: false, struck: false, job: null }
      }
      hA = await r.holdWhen(join(next, SERVER), 'Read', [{ path: join(next, MARKER) }], MOMENT_MS)
      hB = await r.holdWhen(join(old, 'cpu', cpu), 'Read', [{ path: old }], MOMENT_MS)
      holds.push(hA, hB)
    }
    if (m === '1d-old') {
      hB = await r.holdWhen(join(old, LIB), 'ReadWrite', [{ path: old }], MOMENT_MS)
      holds.push(hB)
    }
    const wait = first.length > 0 ? r.raceWait(server, first, MOMENT_MS) : null
    const t0 = Date.now()
    job = started(await jobStart(r, app, request))
    let seen = false
    if (wait !== null) {
      const e = await wait.end
      r.note(`${m}: the watcher ${e.kind} ${e.kind === 'seen' || e.kind === 'at-arming' ? `${e.at - t0} ms after the job\u{2019}s start` : e.detail}`)
      seen = e.kind === 'seen'
      if (seen && m === '1a') await nap(TAR_LEAD_MS)
      if (seen && m === 'download') await nap(DOWNLOAD_LEAD_MS)
    } else if (m === 'done') {
      job = await jobEnd(r, app, job.jobId, MOMENT_MS)
      seen = job.status === 'done'
      if (seen) await nap(1000)
    } else if (hB !== null) {
      // 1d: the hold in win.old\ is taken once win.old is there (right after the first rename).
      const heldAt = await hB.held
      r.note(`${m}: the hold in win.old\\ ${heldAt === null ? 'not taken' : `taken ${heldAt - t0} ms after the job\u{2019}s start`}`)
      if (heldAt !== null) {
        const then: RaceTarget[] = m === '1d-carry' ? [{ path: join(win, MARKER) }] : [{ path: join(old, MARKER), gone: true }]
        const w2 = r.raceWait(await r.raceServer(), then, MOMENT_MS)
        if (hA !== null) await hA.release() // 1d-carry: the second rename goes through; the carry waits on the hold in .old\cpu\
        const e = await w2.end
        r.note(`${m}: the watcher ${e.kind} ${e.kind === 'seen' || e.kind === 'at-arming' ? `${e.at - t0} ms after the job\u{2019}s start` : e.detail}`)
        seen = e.kind === 'seen' || e.kind === 'at-arming'
      }
    }
    let struck = false
    if (seen) struck = await strike()
    else job = await jobEnd(r, app, job.jobId, MOMENT_MS).catch(() => job)
    return { seen, struck, job }
  } finally {
    for (const h of holds) await h.release()
    server.stop((line) => r.note(line))
  }
}

/**
 * The next start after a moment (kill or pull): the layout the moment left classified, the start, its recovery read
 * against recoveryOf (runtime-download.ts recoverEngineFolder), the background deletes waited for (60 s), the cpu\ net
 * and every marked copy's files read against its marker. Answers the new app and whether the moment interrupted a swap:
 * only a try whose strike happened (`struck`: a kill or a pull done in it) reaches its moment (T11.R S2-7 (a), (b)): a
 * leftover a missed watcher let the job leave is no interruption the try made. The "the layout ..." line is kept so a
 * report can classify each try by the layout it left (S2-7 (c)).
 */
async function afterMoment(r: Row, root: Root, m: Moment, label: string, struck: boolean): Promise<{ app: AppRun; reached: boolean }> {
  const l = layoutOf(root)
  const partial = m === 'download' ? fs.readdirSync(winDir(root)).filter((n) => /\.(zip|part)$/i.test(n)) : []
  const reached = struck && (m === 'download' ? partial.length > 0 && l.next === 'absent' : interrupted(l) || m === 'done')
  listing(r, root, `after the moment ${m} (${label})`)
  r.note(`${m} (${label}): the layout ${layoutText(l)}${partial.length > 0 ? `; in win\\: ${partial.join(', ')}` : ''}: ${reached ? 'the moment is reached' : struck ? 'the moment is not reached' : 'the moment is not reached (no strike in this try)'}`)
  for (const dir of [winDir(root), winDir(root, '.new'), winDir(root, '.old')]) {
    const bad = markerMismatches(dir)
    expect(bad, `a marker never stands over a short or other file (${basename(dir)})`).toEqual([])
  }
  const cpuBefore = [winDir(root), winDir(root, '.new'), winDir(root, '.old')].some((d) => stateOf(join(d, 'cpu')) === 'whole')
  const want = recoveryOf(l)
  const { app, log } = await engineApp(r, root, `${label}-next`)
  if (want.line !== null) expect(log.some((x) => x.includes(want.line!)), `the next start\u{2019}s recovery line: ${want.line}`).toBe(true)
  const until = Date.now() + 60_000
  while ((fs.existsSync(winDir(root, '.new')) || fs.existsSync(winDir(root, '.old'))) && Date.now() < until) await nap(500)
  const after = layoutOf(root)
  r.note(`${m} (${label}): after the next start ${layoutText(after)} (expected ${String(want.version)})`)
  expect(after.versions.win, 'the engine the recovery branch leaves in win\\').toBe(want.version)
  expect(after.next === 'absent' && after.old === 'absent', 'no leftovers after the next start').toBe(true)
  if (cpuBefore) expect(stateOf(join(winDir(root), 'cpu')), 'one whole cpu\\ net in win\\').toBe('whole')
  if (m === 'download') r.note(`D-1: the partial archive in win\\ after the next start (record :3345-3346, a limit): ${fs.readdirSync(winDir(root)).filter((n) => /\.(zip|part)$/i.test(n)).map((n) => `${n} ${fs.statSync(join(winDir(root), n)).size} bytes`).join(', ') || 'gone'}`)
  return { app, reached }
}

/** Kill mode's strike: the app's tree by its main's pid (taskkill /T /F, split-t85c §2), then every row process left.
 *  Answers whether the kill was done (a main already gone is no strike). */
const killStrike = (r: Row, app: AppRun, what: string) => async (): Promise<boolean> => {
  const done = await r.kill(app.mainPid, `${what}: the moment`)
  await settleMiss(r, what)
  return done === 'killed'
}

/**
 * RM-1a to RM-1d, R1's recovery point and D-1 (kill mode, part 6), RM-1e and R2 (pull mode, part 7): each moment tried
 * up to three times (a fresh app session each, so the verdict is never one about this session's own install) until it
 * interrupts a swap; one not reached in three tries is written in §5.2's words and passes. RM-1a's first try is a true
 * update when OLD_ENGINE_VARIABLE is set (split-t85c §1 "Update job"). The siblings must be as they were at the end.
 * Pull mode (T11.R S2-3): a missed pull beep is a try not reached, never the row's stop; a moment whose every try was a
 * missed beep ends the row `stopped` at its end (StopAfter, never a pass). `stopOnMiss` (R2, whose one moment is its
 * whole point): the first missed beep ends the moment, and the row ends `stopped` at its end.
 */
async function momentRow(r: Row, leg: EngineLeg, moments: readonly Moment[], mode: 'kill' | 'pull', opts: { stopOnMiss?: boolean } = {}): Promise<void> {
  const update = moments.includes('1a') && mode === 'kill' && oldEngine() !== null
  // T11.R L2 (a): without the older engine RM-1a's tries all run the reinstall stand-in, and the row's title names the true
  // update: the log says it was not walked (the marker's `passed` does not).
  if (moments.includes('1a') && mode === 'kill' && !update) r.note(`NOT WALKED: the true update (${OLD_ENGINE_VARIABLE} is unset): every try of ${r.name} runs the reinstall stand-in`)
  let { root, app } = await engineRoot(r, leg, update ? 'old' : 'install')
  const siblings = siblingsMake(r, root)
  const stops: string[] = []
  let step = 0
  for (const m of moments) {
    if (m === '1d-carry' && !cpuNetIn(root)) {
      r.note(`1d-carry: ${NO_CPU_NET}: no carry to strike at, not walked`)
      r.step(++step)
      continue
    }
    let reached = false
    let tries = 0
    let missed = 0
    for (let k = 1; k <= TRIES && !reached; k++) {
      tries = k
      const label = `${m}-try${k}`
      const request = await jobFor(r, root, app, update && m === '1a')
      // Pull mode: the owner's window is up before the job (C7: the walk clicks nothing while it waits); it names the row,
      // the moment and the try (T11.R S2-1 (c)) and beeps fast at the moment.
      const w = mode === 'pull' ? await r.ownerWindow(pullText(`${r.name}, moment ${m}, try ${k} of ${TRIES}`), pullNow()) : null
      const strike = w === null ? killStrike(r, app, `${m} try ${k}`) : pullStrike(r, w, `${m} try ${k}`)
      let seen = false
      let struck = false
      let job: EngineJob | null = null
      try {
        ;({ seen, struck, job } = await netWindow(r, root, app, `${m} try ${k}`, () => moment(r, root, app, m, request, strike)))
      } finally {
        await w?.close()
      }
      const miss = mode === 'pull' && seen && !struck
      if (miss) missed++
      const strikeNote = mode === 'pull' ? (struck ? 'pulled' : miss ? 'the beep was missed' : 'no pull asked') : struck ? 'killed' : seen ? 'the kill found the app gone' : 'no kill'
      r.note(`${m} try ${k}: the watcher ${seen ? 'fired' : 'never fired'}; ${strikeNote}; the job ${job === null ? 'not started' : `${job.status}${job.error === null ? '' : ` (${job.error})`}`}`)
      if (!seen) await settleMiss(r, `${m} try ${k}`)
      // The stick back before the next start: after a pull, and after a pull the owner made late (after a missed beep).
      if (mode === 'pull' && (struck || !stickThere())) await replug(r, root)
      ;({ app, reached } = await afterMoment(r, root, m, label, struck))
      if (miss && opts.stopOnMiss === true) break
    }
    if (!reached && missed > 0 && (missed === tries || opts.stopOnMiss === true)) {
      const why = `${r.name} ${m}: the pull beep was missed in ${missed} of ${tries} ${tries === 1 ? 'try' : 'tries'}${opts.stopOnMiss === true ? ' (R2 stops on a miss)' : ''}`
      r.note(`STOPPED at the row's end: ${why}`)
      stops.push(why)
    } else if (!reached) notReached(r, `${r.name} ${m}${missed > 0 ? ` (the pull beep missed in ${missed} of ${tries} tries)` : ''}`, MOMENT_CASES[m])
    r.step(++step)
  }
  siblingsSame(r, root, siblings)
  await rowEnd(r, root, app)
  await r.quit(app)
  if (stops.length > 0) throw new StopAfter(`${r.name}: ${stops.join('; ')}; the row is stopped, not passed`)
}

/**
 * R1's seventh point: a kill during the next start's recovery. RM-1c's layout made by hand (LIN-6: `win` copied to
 * `win.new`, `win` renamed to `win.old`), a library in `win.old\` held without delete sharing (the background delete then
 * stops after the marker, as 1d-old's hold makes it), the app started, and its tree killed by the stub's pid the moment
 * the start's background delete has taken `win.old`'s marker; up to three tries. The start after it must leave the new
 * copy in, one whole cpu\ net, and no leftovers.
 */
async function r1(r: Row): Promise<void> {
  let { root, app } = await engineRoot(r, 'TE')
  const siblings = siblingsMake(r, root)
  let reached = false
  for (let k = 1; k <= TRIES && !reached; k++) {
    await r.quit(app)
    fs.cpSync(winDir(root), winDir(root, '.new'), { recursive: true, errorOnExist: true, force: false })
    fs.renameSync(winDir(root), winDir(root, '.old'))
    listing(r, root, `RM-1c\u{2019}s layout by hand (try ${k})`)
    await r.hold(join(winDir(root, '.old'), LIB), 'ReadWrite')
    const server = await r.raceServer()
    const wait = r.raceWait(server, [{ path: join(winDir(root, '.old'), MARKER), gone: true }], 2 * MIN)
    const t0 = Date.now()
    const start = settled(r.bare(root, at(root, exeName(VA)), { budgetMs: 120_000 }))
    const e = await wait.end
    r.note(`recovery try ${k}: the watcher ${e.kind} ${e.kind === 'seen' || e.kind === 'at-arming' ? `${e.at - t0} ms after the start began` : e.detail}`)
    // T11.R S2-7: the try reaches its moment only when its kill was done.
    let struck = false
    if (e.kind === 'seen') {
      const stub = (await r.rowProcesses()).find((p) => p.name.toLowerCase() === exeName(VA).toLowerCase())
      if (stub !== undefined) struck = (await r.kill(stub.pid, `recovery try ${k}: the moment`)) === 'killed'
    }
    server.stop((line) => r.note(line))
    const s = await start
    if (!s.ok) r.note(`recovery try ${k}: the start ended as killed (${String(s.error).slice(0, 200)})`)
    await settleMiss(r, `recovery try ${k}`)
    await releaseHolds(r)
    const l = layoutOf(root)
    reached = struck && interrupted(l)
    r.note(`recovery try ${k}: ${layoutText(l)}: ${reached ? 'killed during the recovery' : struck ? 'the recovery had ended' : 'no kill in this try'}`)
    ;({ app } = await afterMoment(r, root, '1c', `recovery-try${k}`, struck))
  }
  if (!reached) notReached(r, 'R1 (a kill during the next start\u{2019}s recovery)', 'engine-download.test.ts: an unmarked .old beside a complete install is deleted at the start')
  r.step(1)
  siblingsSame(r, root, siblings)
  await rowEnd(r, root, app)
  await r.quit(app)
}

/** A stand-in job (the verdict, then REINSTALL) started in a network window and waited for; answers its end. */
async function standInJob(r: Row, root: Root, app: AppRun, what: string, before?: () => Promise<void>): Promise<EngineJob | { refused: string }> {
  await verdict(r, root, app)
  if (before) await before()
  return netWindow(r, root, app, what, async () => {
    const said = await jobStart(r, app, REINSTALL)
    return 'refused' in said ? said : jobEnd(r, app, said.jobId, MOMENT_MS)
  })
}
const failedWith = (r: Row, job: EngineJob | { refused: string }, text: string, what: string): void => {
  const said = 'refused' in job ? job.refused : `${job.status}: ${String(job.error)}`
  r.note(`${what}: ${said}`)
  expect(said, what).toContain(text)
}

/** RM-2a (stand-in for Norton's hold of a fresh file): a share-None hold on `win.new\llama-server.exe` the moment tar has
 *  closed it; the stage cannot hash it: `incomplete`, "could not be unpacked"; `win\` untouched. */
async function rm2a(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  const before = treeHashes(winDir(root))
  // Taken the moment tar has closed the file: a share-None open fails while tar's write handle is open.
  const hold = await r.holdWhen(join(winDir(root, '.new'), SERVER), 'None', [], 2 * MOMENT_MS)
  const job = await standInJob(r, root, app, 'RM-2a\u{2019}s job')
  const heldAt = await Promise.race([hold.held, nap(5000).then(() => null)])
  r.note(`RM-2a: the hold ${heldAt === null ? 'was never taken' : `was taken at ${new Date(heldAt).toISOString()}`}`)
  failedWith(r, job, en['main.engine.extractFailed'], 'RM-2a: the stage could not hash a held file')
  expect(treeHashes(winDir(root)), 'win\\ untouched').toEqual(before)
  await releaseHolds(r)
  r.step(1)
  await r.quit(app)
  const next = await engineApp(r, root, 'rm2a-next')
  await rowEnd(r, root, next.app)
  await r.quit(next.app)
}

/** The row's holds let go now (each once; CLEAN would too), a holder a taskkill did not end noted. */
async function releaseHolds(r: Row): Promise<void> {
  for (const h of r.walk.holds.splice(0)) {
    const left = await h.release()
    if (left !== null) r.note(left)
  }
}
/** The next start after a row's fault, its expected recovery line (null: none asserted), the leftovers waited for (60 s)
 *  and gone; answers the new app. */
async function nextStart(r: Row, root: Root, label: string, line: string | null): Promise<AppRun> {
  const { app, log } = await engineApp(r, root, label)
  if (line !== null) expect(log.some((x) => x.includes(line)), `${label}: the start\u{2019}s line: ${line}`).toBe(true)
  const until = Date.now() + 60_000
  while ((fs.existsSync(winDir(root, '.new')) || fs.existsSync(winDir(root, '.old'))) && Date.now() < until) await nap(500)
  listing(r, root, `after the start ${label}`)
  expect(fs.existsSync(winDir(root, '.new')) || fs.existsSync(winDir(root, '.old')), `${label}: no leftovers`).toBe(false)
  expect(stateOf(winDir(root)), `${label}: a whole engine in win\\`).toBe('whole')
  return app
}

/** RM-2b: a hold in `win\` kept past the swap's 12 s of rename retries (fs-retry.ts:25): `filesInUse` about 12 s after the
 *  staged copy's marker, `win\` as it was. */
async function rm2b(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  const server = await r.raceServer()
  const box: { before: string[]; seen: ReturnType<Row['firstSeen']> | null } = { before: [], seen: null }
  const job = await standInJob(r, root, app, 'RM-2b\u{2019}s job', async () => {
    box.before = treeHashes(winDir(root))
    await r.hold(join(winDir(root), SERVER), 'Read')
    box.seen = r.firstSeen(server, [join(winDir(root, '.new'), MARKER)], MOMENT_MS)
  })
  const end = Date.now()
  const marked = box.seen === null ? null : (await box.seen.end).times[0] ?? null
  r.note(`RM-2b: the staged copy\u{2019}s marker ${marked === null ? 'never seen' : `seen; the job ended ${end - marked} ms after it`}`)
  failedWith(r, job, en['main.engine.filesInUse'], 'RM-2b: the swap refused a held file')
  if (marked !== null && marked > 0) expect(end - marked, 'about 12 s of rename retries (fs-retry.ts:25) and the clean-up').toBeLessThan(45_000)
  expect(treeHashes(winDir(root)), 'win\\ as it was').toEqual(box.before)
  await releaseHolds(r)
  server.stop((line) => r.note(line))
  r.step(1)
  await r.quit(app)
  const next = await nextStart(r, root, 'rm2b-next', null)
  await rowEnd(r, root, next)
  await r.quit(next)
}

/**
 * RM-2c: a hold at the start's single rename after RM-1c's layout (made by hand, LIN-6). Two variants: (1) a hold in
 * `win.new\` only: as built the start puts `win.old` back (runtime-download.ts:2764-2766), the engine runs this session
 * and `win.new` waits; (2) holds in `win.new\` and `win.old\`: no engine this session. Each logs the refused move; the next
 * start without the holds heals.
 */
async function rm2c(r: Row): Promise<void> {
  let { root, app } = await engineRoot(r, 'TE')
  let step = 0
  for (const variant of ['win.new', 'both'] as const) {
    await r.quit(app)
    fs.cpSync(winDir(root), winDir(root, '.new'), { recursive: true, errorOnExist: true, force: false })
    fs.renameSync(winDir(root), winDir(root, '.old'))
    listing(r, root, `RM-1c\u{2019}s layout by hand (${variant})`)
    await r.hold(join(winDir(root, '.new'), SERVER), 'Read')
    if (variant === 'both') await r.hold(join(winDir(root, '.old'), SERVER), 'Read')
    const held = await engineApp(r, root, `rm2c-${variant}-held`)
    expect(held.log.some((x) => x.includes(RECOVERY.moved)), `RM-2c (${variant}): the refused move is logged`).toBe(true)
    const l = layoutOf(root)
    listing(r, root, `after the held start (${variant})`)
    const state = await engineState(held.app)
    r.note(`RM-2c (${variant}): ${layoutText(l)}; the engine this session: ${JSON.stringify(state.missingFamilies)} missing`)
    if (variant === 'win.new') {
      expect([l.win, l.next], 'RM-2c (win.new): win.old put back, win.new waits (as built)').toEqual(['whole', 'whole'])
    } else {
      expect(l.win, 'RM-2c (both): no install folder').toBe('absent')
      expect(state.missingFamilies, 'RM-2c (both): no engine this session').toContain('llama_cpp')
    }
    await releaseHolds(r)
    await r.quit(held.app)
    app = await nextStart(r, root, `rm2c-${variant}-heal`, variant === 'win.new' ? RECOVERY.complete : RECOVERY.finished)
    r.step(++step)
  }
  await rowEnd(r, root, app)
  await r.quit(app)
}

/** RM-2d: the install marker held (share None) at a start with a whole `win.old` beside: the family is left as it is
 *  (runtime-download.ts:1962); without the hold the next start deletes the leftover. */
async function rm2d(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  await r.quit(app)
  fs.cpSync(winDir(root), winDir(root, '.old'), { recursive: true, errorOnExist: true, force: false })
  await r.hold(join(winDir(root), MARKER), 'None')
  const held = await engineApp(r, root, 'rm2d-held')
  expect(held.log.some((x) => x.includes(RECOVERY.held)), 'RM-2d: the held marker\u{2019}s line').toBe(true)
  expect(fs.existsSync(winDir(root)) && stateOf(winDir(root, '.old')) === 'whole', 'RM-2d: win and the whole win.old left as they are').toBe(true)
  await releaseHolds(r)
  r.step(1)
  await r.quit(held.app)
  const next = await nextStart(r, root, 'rm2d-next', RECOVERY.complete)
  await rowEnd(r, root, next)
  await r.quit(next)
}

/** The AI Model screen and its body once it holds `texts` (`bodyHolding`, within `ms`). */
async function modelsBody(r: Noter, app: AppRun, texts: string[], ms = 60_000): Promise<string> {
  await page(app).run(`return await w.nav(${JSON.stringify(en['nav.models'])})`, 60_000)
  return bodyHolding(r, app, texts, ms)
}
/** A library moved out of `win\` (within the root) and a model start: the "files damaged" verdict (without a `cpu\` net
 *  the start ends on the rung-4 mock, its designed outcome checked). Answers the place it went to. */
async function libraryOut(r: Row, root: Root, app: AppRun, label: string): Promise<{ file: string; away: string }> {
  const file = join(winDir(root), LIB)
  const away = join(root.dir, 'hr-walk-aside', LIB)
  const latch = await latchOf(app)
  fs.mkdirSync(dirname(away), { recursive: true })
  fs.renameSync(file, away)
  r.note(`${label}: ${LIB} moved out of win\\`)
  const seen = await modelRun(r, app, label, 5 * MIN)
  if (seen.backend === 'mock') await mockOutcome(r, app, label, en['main.runtime.engineCannotRun'], latch)
  await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  return { file, away }
}

/**
 * RM-2e (a quarantined library). With the drive's policy closed the screen says the files are damaged without the
 * reinstall sentence, and shows the button with "Downloads are disabled by this drive's policy." (fix round 2, H3b: the
 * sentence follows the policy, src/shared/engine-problem.ts:70 `opts.reinstall`). In the network window the screen, read
 * again (it reads the policy when it opens: ModelsScreen `refresh`), offers **Install the AI engine again**; its confirm
 * runs the job and the screen says "The AI engine was installed again."
 */
async function rm2e(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  await libraryOut(r, root, app, 'RM-2e')
  const label = en['models.engineProblem.reinstall']
  const policy = en['models.downloads.blockedByPolicy']
  const closed = await modelsBody(r, app, [en['models.engineProblem.title'], en['models.engineProblem.filesDamaged'], label, policy])
  expect(closed, 'RM-2e (the policy closed): the damaged-files text').toContain(en['models.engineProblem.filesDamaged'])
  expect(closed, 'RM-2e (the policy closed): the button').toContain(label)
  expect(closed, 'RM-2e (the policy closed): "Downloads are disabled by this drive\u{2019}s policy."').toContain(policy)
  expect(closed, 'RM-2e (the policy closed): no reinstall sentence (engine-problem.ts:70)').not.toContain(en['models.engineProblem.filesDamagedReinstall'])
  r.step(1)
  const t0 = Date.now()
  const done = await netWindow(r, root, app, 'RM-2e\u{2019}s reinstall from the screen', async () => {
    await page(app).run(`return await w.nav(${JSON.stringify(en['nav.chat'])})`, 30_000)
    const open = await modelsBody(r, app, [en['models.engineProblem.title'], en['models.engineProblem.filesDamagedReinstall'], label])
    expect(open, 'RM-2e (the window open): the reinstall sentence (engine-problem.ts:70)').toContain(en['models.engineProblem.filesDamagedReinstall'])
    const said = await page(app).run<string>(
      `await w.until(() => w.buttons(${JSON.stringify(label)}).length > 0, 'the reinstall button', 30000); const a = w.click(${JSON.stringify(label)}); const d = await w.until(() => w.dialog(), 'the confirm dialog', 30000); return a + ' / ' + w.click(${JSON.stringify(label)}, d, -1)`,
      60_000
    )
    r.note(`RM-2e: ${said}`)
    return bodyHolding(r, app, [en['models.engineProblem.reinstalled']], 5 * MIN)
  })
  r.run.time('the reinstall from the screen, to its notice', Date.now() - t0, root.leg)
  expect(done, 'RM-2e: "The AI engine was installed again."').toContain(en['models.engineProblem.reinstalled'])
  expect(stateOf(winDir(root)), 'RM-2e: the library is back in a whole copy').toBe('whole')
  r.step(2)
  await rowEnd(r, root, app)
  await r.quit(app)
}

/** A llama-server of an earlier session started by hand from `dir` (P1's D-5 commands: the model on the CPU, a free
 *  port), held by the walk and ended by its pid. */
async function serverFrom(r: Row, root: Root, dir: string): Promise<number> {
  const port = await freePort()
  const child = spawn(join(dir, SERVER), ['-m', at(root, 'models', 'chat', TIMING_MODEL_FILE), '--host', '127.0.0.1', '--port', String(port), '-ngl', '0', '-c', '512'], {
    cwd: dir,
    stdio: 'ignore',
    windowsHide: true
  })
  if (child.pid === undefined) throw new Error('the server by hand did not spawn')
  walk.spawned.set(child.pid, child)
  await nap(3000)
  expect(child.exitCode, 'the server by hand runs').toBeNull()
  r.note(`a llama-server started by hand from ${basename(dir)}\\ (${child.pid}, port ${port})`)
  return child.pid
}

/** RM-3a: a server of an earlier session runs from `win.old\`; the job cannot delete the stale `.old` first: `filesInUse`
 *  before `win\` is touched (runtime-download.ts:2527, `swapEngineFolder`'s first step, its rule :2505-2507; T11.R
 *  S3-16 re-checked at 23060c45: the leftover refusal at :1337-1339 does not fire here, `win\` whole and no `cpu\`). */
async function rm3a(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  const box: { before: string[]; pid: number } = { before: [], pid: 0 }
  const job = await standInJob(r, root, app, 'RM-3a\u{2019}s job', async () => {
    fs.cpSync(winDir(root), winDir(root, '.old'), { recursive: true, errorOnExist: true, force: false })
    box.before = treeHashes(winDir(root))
    box.pid = await serverFrom(r, root, winDir(root, '.old'))
  })
  failedWith(r, job, en['main.engine.filesInUse'], 'RM-3a: the stale win.old is held')
  expect(treeHashes(winDir(root)), 'RM-3a: win\\ untouched').toEqual(box.before)
  r.note(`RM-3a: the Restart Manager on win.old\\${SERVER}: ${(await rmHolders(r.ps, [join(winDir(root, '.old'), SERVER)])).join('; ') || 'no holder named'}`)
  await r.kill(box.pid, 'RM-3a: the server by hand ends')
  r.step(1)
  await r.quit(app)
  const next = await nextStart(r, root, 'rm3a-next', RECOVERY.complete)
  await rowEnd(r, root, next)
  await r.quit(next)
}

/** RM-3b: the same at an app start: `win.old` loses its marker and stays while the server runs
 *  (runtime-download.ts:1833, `deleteEngineFolderLater`: `removeEngineFolder`, marker first; T11.R S3-16), and goes at
 *  the next start after the server ended. */
async function rm3b(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  await r.quit(app)
  fs.cpSync(winDir(root), winDir(root, '.old'), { recursive: true, errorOnExist: true, force: false })
  const pid = await serverFrom(r, root, winDir(root, '.old'))
  const held = await engineApp(r, root, 'rm3b-held')
  expect(held.log.some((x) => x.includes(RECOVERY.complete)), 'RM-3b: the start drops the leftover').toBe(true)
  const until = Date.now() + 60_000
  while (markerOf(winDir(root, '.old')) !== null && Date.now() < until) await nap(500)
  await nap(2000)
  listing(r, root, 'with the server running from win.old')
  expect(stateOf(winDir(root, '.old')), 'RM-3b: win.old has lost its marker and stays').toBe('unmarked')
  r.note(`RM-3b: the Restart Manager on win.old\\${SERVER}: ${(await rmHolders(r.ps, [join(winDir(root, '.old'), SERVER)])).join('; ') || 'no holder named'}`)
  await r.quit(held.app)
  await r.kill(pid, 'RM-3b: the server by hand ends')
  r.step(1)
  const next = await nextStart(r, root, 'rm3b-next', RECOVERY.complete)
  await rowEnd(r, root, next)
  await r.quit(next)
}

/**
 * R4: (a) the app's own model running on the engine (the ladder's `cpu\` net, after the stand-in's verdict) refuses the
 * job (`runtimeRunning`); (b) its main killed alone (`taskkill /PID <main> /F`, no `/T`) leaves that server running from
 * `win\cpu\`; a new session's job then meets it: `filesInUse`, or done with an unmarked `.old` the next start deletes.
 * Both halves need the model running on the engine while the verdict stands, which only the `cpu\` net gives (a start
 * of the main build drops the verdict, #655): without one they are labelled NO_CPU_NET and the row's end is walked.
 */
async function r4(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  if (!cpuNetIn(root)) {
    r.note(`R4 (a) and (b): ${NO_CPU_NET}: the model never runs on the engine while the verdict stands`)
    r.step(1)
    r.step(2)
    await rowEnd(r, root, app)
    await r.quit(app)
    return
  }
  const seen = await verdict(r, root, app, true)
  expect(seen.running && seen.backend !== 'mock', 'R4: the model runs on the engine (the cpu\\ net)').toBe(true)
  const refused = await jobStart(r, app, REINSTALL)
  failedWith(r, refused, en['main.engine.runtimeRunning'], 'R4 (a): the running model refuses the job')
  r.step(1)
  const server = (await r.rowProcesses()).find((p) => p.name.toLowerCase() === SERVER && p.parent === app.mainPid)
  r.note(`R4 (b): the app\u{2019}s server ${server === undefined ? 'not found' : `${server.pid} ${redact(server.path)}`}`)
  await r.kill(app.mainPid, 'R4 (b): the app ends, its server stays', false, true)
  const end = Date.now() + 60_000
  while ((await r.rowProcesses()).some((p) => p.pid !== server?.pid && p.name.toLowerCase() !== SERVER) && Date.now() < end) await nap(500)
  const lock = join(walkProfile(), 'lockfile')
  while (fs.existsSync(lock) && Date.now() < end + 30_000) await nap(200)
  app.page?.close()
  app.page = null
  const orphan = server === undefined ? false : alive(server.pid)
  r.note(`R4 (b): the server ${orphan ? 'outlived its app' : 'ended with its app: (b) has no left-over server'}`)
  const next = await engineApp(r, root, 'r4-next')
  const job = await standInJob(r, root, next.app, 'R4 (b)\u{2019}s job')
  const said = 'refused' in job ? job.refused : `${job.status}: ${String(job.error)}`
  r.note(`R4 (b): the job beside the left-over server: ${said}`)
  if (orphan) expect(said.includes(en['main.engine.filesInUse']) || ('status' in job && job.status === 'done'), 'R4 (b): filesInUse, or done').toBe(true)
  if (orphan && server !== undefined) await r.kill(server.pid, 'R4 (b): the left-over server ends')
  r.step(2)
  await r.quit(next.app)
  const last = await nextStart(r, root, 'r4-last', null)
  await rowEnd(r, root, last)
  await r.quit(last)
}

/** R6's filler (`fsutil file createnew`, no admin) in the row's root on E:, or its size changed (`seteof`); a zero fill
 *  past 15 min stops the row. */
function filler(r: Row, file: string, bytes: number): void {
  const fsutil = join(SYSTEM32_DIR, 'fsutil.exe')
  const t0 = Date.now()
  const args = fs.existsSync(file) ? ['file', 'seteof', file, String(bytes)] : ['file', 'createnew', file, String(bytes)]
  const res = spawnSync(fsutil, args, { encoding: 'utf8', windowsHide: true, timeout: 15 * MIN })
  if (res.error !== undefined && (res.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') throw new StopAfter(`R6: fsutil ${args[1]} ran past 15 min (a zero fill); the row is stopped`)
  if (res.status !== 0) throw new Error(`R6: fsutil ${args[1]} failed (${String(res.status)}): ${`${res.stdout} ${res.stderr}`.trim()}`)
  r.note(`R6: the filler ${args[1] === 'createnew' ? 'made' : 'set'} at ${bytes} bytes in ${Date.now() - t0} ms; ${freeBytes(dirname(file))} bytes free`)
}
const SYSTEM32_DIR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
/** The last refused job's figures (`engine_install_failed`'s neededBytes and freeBytes). */
async function spaceFigures(app: AppRun): Promise<{ needed: number; free: number } | null> {
  const events = await page(app).eval<Array<{ type: string; createdAt: string; metadata: Record<string, unknown> | null }>>('window.api.getAuditEvents(50)', 30_000)
  const e = events
    .filter((x) => x.type === 'engine_install_failed' && typeof x.metadata?.neededBytes === 'number')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  return e === undefined ? null : { needed: Number(e.metadata!.neededBytes), free: Number(e.metadata!.freeBytes) }
}

/**
 * R6 (exFAT above 32 GB, nearly full): a filler leaves room for the downloads only: refused with `notEnoughSpace` and
 * the job's own figures; then the free space after the downloads set just below them (refused) and just above (done).
 * Nothing is touched while it is refused. The filler is the row's and goes with it (and with CLEAN's root).
 */
async function r6(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  const file = join(root.dir, 'hr-walk-filler.bin')
  // The job is the design's **Install the AI engine again** over the installed copy (split-t85c :96; T11.3l-linux 6.18 c),
  // so "nothing touched" reads that copy; its plan is refused until the engine was found damaged (`repairable`): the
  // verdict first (fix round 1, H3a).
  await verdict(r, root, app)
  const plan = await enginePlan(app, REINSTALL)
  const archives = plan.items.reduce((n, i) => n + (i.sizeBytes ?? 0), 0)
  r.note(`R6: the reinstall\u{2019}s plan: ${plan.items.map((i) => `${i.family} ${i.version} ${i.backend} ${String(i.sizeBytes)} bytes`).join('; ')}`)
  expect(archives, 'R6: the plan names its archives\u{2019} sizes').toBeGreaterThan(0)
  const before = treeHashes(winDir(root))
  const lead = en['main.engine.notEnoughSpace'].split('{needed}')[0]!
  const job = async (what: string): Promise<EngineJob | { refused: string }> =>
    netWindow(r, root, app, what, async () => {
      const said = await jobStart(r, app, REINSTALL)
      return 'refused' in said ? said : jobEnd(r, app, said.jobId, MOMENT_MS)
    })
  try {
    filler(r, file, Math.max(0, freeBytes(root.dir) - (archives + 16 * 1024 * 1024)))
    failedWith(r, await job('R6: room for the downloads only'), lead, 'R6: refused, the figures')
    const first = await spaceFigures(app)
    r.note(`R6: the job\u{2019}s figures ${JSON.stringify(first)}`)
    expect(first, 'R6: the refusal\u{2019}s figures in the audit').not.toBeNull()
    expect(treeHashes(winDir(root)), 'R6: nothing touched').toEqual(before)
    r.step(1)
    filler(r, file, fs.statSync(file).size - (first!.needed - 4 * 1024 * 1024 - first!.free))
    failedWith(r, await job('R6: just below'), lead, 'R6: just below: refused')
    const below = await spaceFigures(app)
    r.note(`R6: just below: ${JSON.stringify(below)}`)
    expect(treeHashes(winDir(root)), 'R6: nothing touched').toEqual(before)
    r.step(2)
    filler(r, file, fs.statSync(file).size - (below!.needed + 8 * 1024 * 1024 - below!.free))
    const above = await job('R6: just above')
    r.note(`R6: just above: ${'refused' in above ? above.refused : `${above.status} ${String(above.error)}`}`)
    expect('status' in above && above.status, 'R6: just above: done').toBe('done')
    r.step(3)
  } finally {
    fs.rmSync(file, { force: true })
  }
  await rowEnd(r, root, app)
  await r.quit(app)
}

/** Holds (share None) on the same name in `win\` and, when there, `win\cpu\`: the ladder walks on to the `cpu\` net after
 *  a main build whose files cannot be read (factory.ts:571-588), so both are held for a "try again". */
async function holdBoth(r: Row, root: Root, name: string): Promise<void> {
  await r.hold(join(winDir(root), name), 'None')
  if (fs.existsSync(join(winDir(root), 'cpu', name))) await r.hold(join(winDir(root), 'cpu', name), 'None')
}
/** The "could not read one of its files just now" outcome of a model start: the start's warning and its notice in the log. */
const UNREADABLE_LINE = 'one of its files could not be read just now'
function unreadableSeen(log: readonly string[]): boolean {
  return log.some((l) => l.includes(UNREADABLE_LINE) || l.includes(en['main.engine.filesUnreadable']))
}

/** The log lines (`appLog`) written at `iso` or later: each line starts with its ISO time. */
const linesSince = (log: readonly string[], iso: string): string[] => log.filter((l) => /^\d{4}-\d\d-\d\dT/.test(l) && l.slice(0, 24) >= iso)
/** The app's line when an install of the chat engine refreshes the GPU probe: the session's first spawn of the new copy. */
const PROBE_REFRESH = 'refreshing the GPU probe'

/**
 * Δ61-1: an antivirus hold of a DLL at the first hash after a fresh install (stand-in: share None on `ggml-base.dll`), a
 * model start: "try again"; the hold let go: the engine re-checked and runs. Norton's own first look observed.
 * Fix round 2 (H3b): a session keeps its first `ok` hash for every later spawn (binary-verifier.ts:142-143, 453-458), and
 * the GPU probe refresh right after the install is that first hash; so the hold is armed before the install and taken
 * the moment the new copy's marker appears in `win\` (the swap's rename, `holdWhen`). A try whose model start does not
 * say "try again" missed the first hash; the next try is a new session and a new install of the chat engine (the walk's
 * own copy in the row's root removed). After three misses the row moves to a fresh session, the hold taken before its
 * start, labelled in design.md §5.2's words ("not reached in three tries", T11.R S3-5).
 */
async function d61x1(r: Row): Promise<void> {
  const t0 = Date.now()
  let { root, app } = await engineRoot(r, 'TE', 'none')
  let met = false
  for (let n = 1; n <= 3 && !met; n++) {
    const net = (await enginePlan(app, null)).items.some((i) => i.family === 'llama_cpp' && i.safetyNet)
    const when = [{ path: join(winDir(root), MARKER) }]
    const hold = await r.holdWhen(join(winDir(root), LIB), 'None', when, testBudgetMs(30 * MIN))
    if (net) await r.holdWhen(join(winDir(root), 'cpu', LIB), 'None', when, testBudgetMs(30 * MIN))
    await installDefault(r, root, app)
    const heldAt = await Promise.race([hold.held, nap(5000).then(() => null)])
    const installed = await appLog(r, app, `install${n}`)
    const at = (text: string): string => installed.find((l) => l.includes(text))?.slice(0, 24) ?? 'not logged'
    r.note(`\u{394}61-1 try ${n}: the hold ${heldAt === null ? 'not taken' : `taken at ${new Date(heldAt).toISOString()}`}; the engine installed at ${at('Engine installed')}; the probe refresh at ${at(PROBE_REFRESH)}`)
    if (n === 1) r.note(`\u{394}61-1: the security program since the install began: ${await securityState(r.ps, t0)}`)
    listing(r, root, `after the install (try ${n})`)
    await modelRun(r, app, `\u{394}61-1 held (try ${n})`, 5 * MIN)
    met = unreadableSeen(await appLog(r, app, `held${n}`))
    if (met) {
      r.note(`\u{394}61-1 try ${n}: the hold met the first hash after the install ("try again")`)
      break
    }
    r.note(`\u{394}61-1 try ${n}: MISSED, the model start did not say "try again" (the first hash came before the hold)`)
    await releaseHolds(r)
    await r.quit(app)
    if (n === 3) break
    fs.rmSync(winDir(root), { recursive: true, force: true })
    r.note(`\u{394}61-1: the walk\u{2019}s own chat engine removed from the row\u{2019}s root for try ${n + 1}`)
    app = (await engineApp(r, root, `d61-1-try${n + 1}`)).app
  }
  if (!met) {
    // T11.R S3-5: design.md §5.2's words, so the limits list finds it.
    r.note('NOT REACHED (design.md \u{a7}5.2): \u{394}61-1\u{2019}s moment (the hold meeting the first hash after the install) was not reached in three tries on the measured PC; its "try again" is read in a fresh session instead, the hold taken before its start (fix round 2)')
    await holdBoth(r, root, LIB)
    app = (await engineApp(r, root, 'd61-1-fresh')).app
    await modelRun(r, app, '\u{394}61-1 held (a fresh session)', 5 * MIN)
    expect(unreadableSeen(await appLog(r, app, 'held-fresh')), '\u{394}61-1 (a fresh session): "could not read one of its files just now"').toBe(true)
  }
  expect((await problemsOf(app)).some((p) => p.family === 'llama_cpp'), '\u{394}61-1: no verdict').toBe(false)
  r.step(1)
  await releaseHolds(r)
  const again = await page(app).eval<{ problems: EngineProblemSeen[] }>('window.api.recheckEngine()', 120_000)
  r.note(`\u{394}61-1: Check again (recheckEngine): ${JSON.stringify(again)}`)
  expect(again.problems.filter((p) => p.family === 'llama_cpp'), '\u{394}61-1: Check again: ok').toEqual([])
  await rowEnd(r, root, app)
  await r.quit(app)
}

/**
 * Δ61-2: a lasting deny, the hold kept across two starts: "try again" both times, **Install the AI engine again** never
 * offered. Fix round 2 (H3b): each session starts with the hold already taken, so its pre-spawn hash meets it (a hold
 * after the session's first hash is never read: `lateHold`, observed after the two starts).
 */
async function d61x2(r: Row): Promise<void> {
  const { root, app: setup } = await engineRoot(r, 'TE')
  await r.quit(setup)
  await holdBoth(r, root, LIB)
  for (const n of [1, 2]) {
    const { app } = await engineApp(r, root, `d61-2-start${n}`)
    await modelRun(r, app, `\u{394}61-2 start ${n}`, 5 * MIN)
    expect(unreadableSeen(await appLog(r, app, `start${n}`)), `\u{394}61-2 start ${n}: "try again"`).toBe(true)
    expect((await problemsOf(app)).some((p) => p.family === 'llama_cpp'), `\u{394}61-2 start ${n}: no verdict`).toBe(false)
    // T11.R S3-4: the absence is read on the AI Model screen as drawn with its models (its lead line shows only then),
    // then 10 s more for the offer to come.
    const shown = await modelsBody(r, app, [en['models.lead']])
    expect(shown, `\u{394}61-2 start ${n}: the AI Model screen is drawn (its lead line)`).toContain(en['models.lead'])
    const text = await bodyHolding(r, app, [en['models.engineProblem.reinstall']], 10_000)
    expect(text, `\u{394}61-2 start ${n}: the AI Model screen still drawn when the offer is read`).toContain(en['models.lead'])
    expect(text, `\u{394}61-2 start ${n}: the reinstall never offered`).not.toContain(en['models.engineProblem.reinstall'])
    r.step(n)
    await r.quit(app)
  }
  await releaseHolds(r)
  const app = await lateHold(r, root)
  await rowEnd(r, root, app)
  await r.quit(app)
}

/** The label of each note of Δ61-2's late hold (fix round 2, orchestrator). */
const LATE_HOLD = 'late hold (after the session\u{2019}s cached hash): product question, see the orchestrator'
/**
 * Δ61-2's late hold (fix round 2; observed, never asserted): the hold taken AFTER the session's first successful hash,
 * which the session keeps (binary-verifier.ts:142-143, 453-458), so the pre-spawn check never meets it. Two starts of the
 * model with the hold, each recorded: the loader's exit, the notice (log and window), the log's WARN lines, the backend
 * selected, and whether the model is latched for the session (#372, factory.ts:458-463, 827-828: the second start then
 * goes to the mock without walking the ladder). The hold let go and the session ended; answers the next session's app,
 * whose start of the model the row's end checks (`rowEnd`).
 */
async function lateHold(r: Row, root: Root): Promise<AppRun> {
  const { app } = await engineApp(r, root, 'd61-2-late')
  const tail = en['main.runtime.modelCannotLoad'].split('{model}')[1]!.trim()
  try {
    const first = await modelRun(r, app, `${LATE_HOLD}: the first start, no hold`, 10 * MIN)
    r.note(`${LATE_HOLD}: the first start, no hold: ${first.running && first.healthy ? `runs on ${String(first.backend)}` : 'does not run'}`)
    await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
    const latchBefore = await latchOf(app)
    await holdBoth(r, root, LIB)
    for (const n of [1, 2]) {
      const from = new Date().toISOString()
      const t0 = Date.now()
      const s = await modelRun(r, app, `${LATE_HOLD}: start ${n} with the hold`, 5 * MIN)
      const ms = Date.now() - t0
      const lines = linesSince(await appLog(r, app, `late-${n}`), from)
      evidence(r, `late-${n}-lines`, lines)
      const exits = [...new Set(lines.flatMap((l) => [...l.matchAll(/exited before becoming healthy \(code (-?\d+)\)/g)].map((m) => Number(m[1]))))]
      const exitText = exits.map((c) => `${c} (0x${(c >>> 0).toString(16).toUpperCase()})`).join(', ') || 'none logged'
      const probes = lines.filter((l) => l.includes('device probe')).map((l) => l.slice(0, 24) + ' ' + (/"detail":"([^"]*)"/.exec(l)?.[1] ?? l.slice(25, 120)))
      const selected = lines.filter((l) => l.includes('Runtime backend selected')).map((l) => l.slice(25))
      const notices = lines.filter((l) => l.includes('Runtime notice')).map((l) => l.slice(25))
      const warns = lines.filter((l) => l.includes('[WARN]')).map((l) => l.slice(25))
      const latched = lines.some((l) => l.includes('latched as unloadable'))
      const walked = lines.some((l) => l.includes('all llama-server start attempts failed'))
      const shown = await bodyHolding(r, app, [tail], 20_000)
      const inWindow = shown.split('\n').find((l) => l.includes(tail.split(' \u{2014} ')[0]!)) ?? 'not shown'
      r.note(`${LATE_HOLD}: start ${n}: ${s.running ? 'running' : 'not running'} on ${String(s.backend)} after ${ms} ms; the loader\u{2019}s exit ${exitText}; the device probe ${probes.join(' | ') || 'not logged'}`)
      r.note(`${LATE_HOLD}: start ${n}: the backend selected ${selected.join(' | ') || 'not logged'}; latched for the session ${latched ? 'YES (a "latched as unloadable" line)' : 'no line'}; the ladder walked (a spawn of the model\u{2019}s server) ${walked ? 'yes' : 'no'}`)
      r.note(`${LATE_HOLD}: start ${n}: the notice in the log ${notices.join(' | ') || 'none'}; in the window: ${bodyNote(inWindow)}; the WARN lines: ${warns.join(' | ') || 'none'}`)
    }
    r.note(`${LATE_HOLD}: the GPU latch ${await latchOf(app)} (before the held starts ${latchBefore})`)
  } catch (err) {
    r.note(`${LATE_HOLD}: the observation broke off: ${String(err).slice(0, 300)}`)
  }
  await releaseHolds(r)
  await r.quit(app)
  const next = await engineApp(r, root, 'd61-2-after-late')
  r.note(`${LATE_HOLD}: the hold let go and the session ended; the next session\u{2019}s start of the model is the row\u{2019}s end`)
  return next.app
}

/** Δ61-3 (with RM-2e): a library quarantined and restored: the damaged-files screen; **Check again** → "The AI engine
 *  runs again." */
async function d61x3(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  const { file, away } = await libraryOut(r, root, app, '\u{394}61-3')
  const shown = await modelsBody(r, app, [en['models.engineProblem.title'], en['models.engineProblem.check']])
  expect(shown, '\u{394}61-3: the damaged-files screen').toContain(en['models.engineProblem.title'])
  fs.renameSync(away, file)
  r.step(1)
  const said = await page(app).run<string>(`await w.until(() => w.buttons(${JSON.stringify(en['models.engineProblem.check'])}).length > 0, 'Check again', 30000); return w.click(${JSON.stringify(en['models.engineProblem.check'])})`, 40_000)
  r.note(`\u{394}61-3: ${said}`)
  const after = await bodyHolding(r, app, [en['models.engineProblem.fixed']], 2 * MIN)
  expect(after, '\u{394}61-3: "The AI engine runs again."').toContain(en['models.engineProblem.fixed'])
  r.step(2)
  await rowEnd(r, root, app)
  await r.quit(app)
}

/** Δ61-4 (with RM-2d): (i) the markers of `win\` and `win\cpu\` held at a model start: "try again", and the log names no
 *  `skip-legacy`; (ii) the `cpu\` marker alone: observed. Fix round 2 (H3b): each hold is taken before its session
 *  starts, so the session's pre-spawn hash reads the held marker (a session reads it once: binary-verifier.ts:142-143). */
async function d61x4(r: Row): Promise<void> {
  const { root, app: setup } = await engineRoot(r, 'TE')
  await r.quit(setup)
  await holdBoth(r, root, MARKER)
  let { app } = await engineApp(r, root, 'd61-4-both')
  await modelRun(r, app, '\u{394}61-4 (i)', 5 * MIN)
  const log = await appLog(r, app, 'both')
  expect(unreadableSeen(log), '\u{394}61-4 (i): "try again"').toBe(true)
  expect(log.filter((l) => l.includes('skip-legacy')), '\u{394}61-4 (i): no skip-legacy').toEqual([])
  await releaseHolds(r)
  r.step(1)
  if (fs.existsSync(join(winDir(root), 'cpu', MARKER))) {
    await r.quit(app)
    await r.hold(join(winDir(root), 'cpu', MARKER), 'None')
    app = (await engineApp(r, root, 'd61-4-cpu')).app
    const s = await modelRun(r, app, '\u{394}61-4 (ii)', 5 * MIN)
    const l2 = await appLog(r, app, 'cpu')
    r.note(`\u{394}61-4 (ii), the cpu\\ marker alone (observed): ${s.running ? `runs on ${String(s.backend)}` : 'does not run'}; "try again" ${unreadableSeen(l2) ? 'logged' : 'not logged'}; skip-legacy lines ${l2.filter((l) => l.includes('skip-legacy')).length}`)
    await releaseHolds(r)
  } else r.note(`\u{394}61-4 (ii): ${NO_CPU_NET}`)
  r.step(2)
  await rowEnd(r, root, app)
  await r.quit(app)
}

/** Δ61-9: no `name-refused` fault in any saved log of the part (every engine start), every saved log read (T11.R L3),
 *  and one engine start from the loopback root (Q8): the E: root's engine and the model copied into the run folder's `U`
 *  and started through `\\localhost\<letter>$\…`; a start there with no window is the network path's limit only once the
 *  control start proves it (`loopbackLimit`, T11.R M2), and the row then ends `stopped` after the log check. */
async function d61x9(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'TE')
  await modelOk(r, app, '\u{394}61-9 on E:')
  await r.quit(app)
  const u = r.root('U')
  const t0 = Date.now()
  fs.cpSync(join(root.dir, 'runtime'), join(u.dir, 'runtime'), { recursive: true, errorOnExist: true, force: false })
  fs.mkdirSync(join(u.dir, 'models', 'chat'), { recursive: true })
  await fs.promises.copyFile(at(root, 'models', 'chat', TIMING_MODEL_FILE), join(u.dir, 'models', 'chat', TIMING_MODEL_FILE), fs.constants.COPYFILE_EXCL)
  r.run.time('the engine and the model copied into the loopback root', Date.now() - t0, 'U')
  const s = await settled(engineApp(r, u, 'd61-9-unc'))
  // T11.R M2: the limit only once the control start proves it; the row then ends stopped, after the log check below.
  let limit: string | null = null
  if (!s.ok) {
    if (!LOOPBACK_NO_WINDOW.test(String(s.error))) throw s.error
    limit = await loopbackLimit(r, u, s.error)
    r.note(limit)
  } else {
    const run = await modelRun(r, s.value.app, '\u{394}61-9 from the loopback root')
    r.note(`\u{394}61-9: the engine from the loopback root ${run.running && run.healthy ? `runs on ${String(run.backend)}` : 'does not run'}`)
    await appLog(r, s.value.app, 'unc')
    await r.quit(s.value.app)
  }
  r.step(1)
  const dir = join(walk.run.logDir, 'engine-logs')
  const files = fs.readdirSync(dir).filter((n) => n.startsWith(`part${walk.part}-`))
  const refused = files.flatMap((n) => fs.readFileSync(join(dir, n), 'utf8').split('\n').filter((l) => l.includes('name-refused')).map((l) => `${n}: ${l.slice(0, 200)}`))
  const unread = unreadLogs(dir, files)
  r.note(`\u{394}61-9: ${files.length} saved logs of part ${walk.part} read; name-refused lines: ${refused.length}; logs whose tail was not read: ${unread.length === 0 ? 'none' : unread.join(', ')}`)
  expect(refused, '\u{394}61-9: no name-refused fault (record :3381-3382)').toEqual([])
  expect(unread, '\u{394}61-9: every saved log was read (T11.R L3: a log not read shows no fault)').toEqual([])
  if (limit !== null) throw new StopAfter(limit)
}

/** A PCM16 mono WAV of a 440 Hz tone, 16 kHz (the dictation's own format): loud enough for the level gate, no speech for
 *  the voice-activity model. */
function toneWav(ms: number): Buffer {
  const rate = 16_000
  const n = Math.round((rate * ms) / 1000)
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0, 'ascii')
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8, 'ascii')
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36, 'ascii')
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(0.3 * 32767 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2)
  return b
}
const SPEECH_FILES = ['ggml-small.bin', 'ggml-silero-v5.1.2.bin'] as const

/**
 * Δ61-16 (observation): the cost of the kiwix-tools and whisper.cpp copies on the stick. The two families installed by
 * the app when the default install left them out (network window); a knowledge pack (ZIM_VARIABLE, read only) copied onto
 * the root, added through the open dialog and served, then disabled and enabled; the speech model (SPEECH_VARIABLE's
 * folder, read only) copied, and a first dictation (a generated tone through `transcribeDictation`, not the headset
 * microphone: a deviation) timed. An unset variable leaves its half written as not walked.
 */
async function d61x16(r: Row, leg: EngineLeg): Promise<void> {
  let { root, app } = await engineRoot(r, leg)
  if (leg === 'P') r.note(`\u{394}61-16 on the pull stick, its bus: ${String(r.bus)}`)
  const st = await engineState(app)
  const missing = [...st.missingFamilies, ...(st.missingOptionalFamilies ?? [])].filter((f) => f === 'kiwix_tools' || f === 'whisper_cpp')
  if (missing.length > 0) {
    const request = { families: missing }
    const plan = await enginePlan(app, request)
    const t0 = Date.now()
    const job = await netWindow(r, root, app, `\u{394}61-16: ${missing.join(' and ')}`, async () => jobEnd(r, app, started(await jobStart(r, app, request)).jobId, testBudgetMs(30 * MIN)))
    r.note(`\u{394}61-16: ${plan.items.map((i) => `${i.family} ${i.version} ${String(i.sizeBytes)} bytes`).join('; ')}: ${job.status}`)
    r.run.time(`\u{394}61-16: ${missing.join(' and ')} installed by the app`, Date.now() - t0, leg)
    expect(job.status, '\u{394}61-16: the copies installed').toBe('done')
  } else r.note('\u{394}61-16: kiwix-tools and whisper.cpp came with the default install (its plan above)')
  const runtime = join(root.dir, 'runtime')
  r.note(`\u{394}61-16: runtime\\ holds ${fs.readdirSync(runtime).map((n) => `${n} (${filesIn(join(runtime, n)).files} files, ${filesIn(join(runtime, n)).bytes} bytes)`).join('; ')}`)
  r.step(1)
  const zim = process.env[ZIM_VARIABLE] ?? ''
  if (zim === '') r.note(`\u{394}61-16: the knowledge-pack half is not walked (${ZIM_VARIABLE} unset)`)
  else {
    if (!isAbsolute(zim) || !/\.zim$/i.test(zim) || !fs.existsSync(zim)) throw new Error(`${ZIM_VARIABLE} names no .zim file`)
    const dest = join(root.dir, 'zim', basename(zim))
    const t0 = Date.now()
    fs.mkdirSync(dirname(dest), { recursive: true })
    await fs.promises.copyFile(zim, dest, fs.constants.COPYFILE_EXCL)
    r.run.time('\u{394}61-16: the knowledge pack copied onto the root', Date.now() - t0, leg)
    const t1 = Date.now()
    await page(app).eval("(window.__walkPacks = window.api.addKnowledgePacks(), 'ok')", 10_000)
    const said = await answerOpenDialog(r.ps, app.mainPid, at(root, 'zim', basename(zim)), 60_000)
    if (!said.startsWith('closed')) throw new Error(`the knowledge pack open dialog: ${said}`)
    const added = await page(app).run<{ outcome: string; added: Array<{ id: string }>; failed: number }>('return await window.__walkPacks', testBudgetMs(10 * MIN))
    r.note(`\u{394}61-16: the pack added: ${added.outcome}, ${added.added.length} added, ${added.failed} failed`)
    expect(added.outcome, '\u{394}61-16: the pack added').toBe('success')
    const id = JSON.stringify(added.added[0]?.id ?? '')
    const served = `const end = Date.now() + 300000; for (;;) { const s = await window.api.getKnowledgePackStatus(); const p = (await window.api.listKnowledgePacks()).find((x) => x.id === ${id}); if (p && p.available && !s.refreshing) return JSON.stringify({ tools: s.toolsInstalled, enabled: p.enabled, available: p.available }); if (Date.now() > end) return 'not served: ' + JSON.stringify({ s, p }); await w.sleep(500) }`
    r.note(`\u{394}61-16: served: ${await page(app).run<string>(served, 330_000)}`)
    r.run.time('\u{394}61-16: the pack added and served', Date.now() - t1, leg)
    const t2 = Date.now()
    await page(app).eval(`window.api.setKnowledgePackEnabled(${id}, false).then(() => window.api.setKnowledgePackEnabled(${id}, true)).then(() => 'ok')`, 300_000)
    r.note(`\u{394}61-16: managed (disabled, enabled): ${await page(app).run<string>(served, 330_000)}`)
    r.run.time('\u{394}61-16: the pack disabled and enabled', Date.now() - t2, leg)
  }
  r.step(2)
  const speech = process.env[SPEECH_VARIABLE] ?? ''
  if (speech === '') r.note(`\u{394}61-16: the dictation half is not walked (${SPEECH_VARIABLE} unset)`)
  else {
    if (!isAbsolute(speech) || SPEECH_FILES.some((n) => !fs.existsSync(join(speech, n)))) throw new Error(`${SPEECH_VARIABLE} names no folder with ${SPEECH_FILES.join(' and ')}`)
    const t0 = Date.now()
    fs.mkdirSync(join(root.dir, 'models', 'transcriber'), { recursive: true })
    for (const n of SPEECH_FILES) await fs.promises.copyFile(join(speech, n), join(root.dir, 'models', 'transcriber', n), fs.constants.COPYFILE_EXCL)
    r.run.time('\u{394}61-16: the speech model copied onto the root', Date.now() - t0, leg)
    // The transcriber is chosen at the start: a new session sees the copied model.
    await r.quit(app)
    app = (await engineApp(r, root, 'd61-16-speech')).app
    const wav = toneWav(3000).toString('base64')
    const t1 = Date.now()
    const said = await page(app).run<string>(
      `const b = Uint8Array.from(atob(${JSON.stringify(wav)}), (c) => c.charCodeAt(0)); try { return 'text: ' + JSON.stringify(await window.api.transcribeDictation(b)) } catch (e) { return 'refused: ' + String((e && e.message) || e) }`,
      testBudgetMs(12 * MIN)
    )
    r.note(`\u{394}61-16: a first dictation (a 3 s tone) after ${Date.now() - t1} ms: ${said.slice(0, 300)}`)
    r.run.time('\u{394}61-16: a first dictation (a 3 s tone)', Date.now() - t1, leg)
    await appLog(r, app, 'dictation')
  }
  r.step(3)
  await rowEnd(r, root, app)
  await r.quit(app)
}

/** R3 (observation, rides along): what the security program showed during the part's engine rows (Windows' read of it and
 *  Norton's own log) and the saved logs' counts of unreadable files, refused replacements and recoveries; it fails when a
 *  saved log was not read (T11.R L3: its counts would cover less than they say). */
async function r3(r: Row): Promise<void> {
  const dir = join(walk.run.logDir, 'engine-logs')
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.startsWith(`part${walk.part}-`) && n.includes('-log-')) : []
  const count = (needle: string): number => files.reduce((n, f) => n + fs.readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => l.includes(needle)).length, 0)
  const unread = unreadLogs(dir, files)
  r.note(`R3: ${files.length} saved logs; "could not be read just now" ${count(UNREADABLE_LINE)}, filesInUse ${count(en['main.engine.filesInUse'].slice(0, 60))}, "Engine swap recovery" ${count('Engine swap recovery')}, unreadable ${count('unreadable')}; logs whose tail was not read: ${unread.length === 0 ? 'none' : unread.join(', ')}`)
  r.note(`R3: the security program since the part\u{2019}s first engine row: ${await securityState(r.ps, engineSince === 0 ? r.started : engineSince)}`)
  expect(unread, 'R3: every saved log was read (T11.R L3)').toEqual([])
}

// Part 7's owner steps (C7, S-13: the walk beeps and waits, with a bound, and clicks nothing while it waits). The owner's
// windows are ASCII (a console of Windows PowerShell 5.1 may not show other characters) and name the pull stick by its
// letter, from PULL_VARIABLE (T11.R S2-1): three sticks are plugged in during part 7.
const PULL_MS = 2 * MIN
const PLUG_MS = 5 * MIN
const pullLetter = (): string => (process.env[PULL_VARIABLE] ?? '?')[0]!.toUpperCase()
const stickThere = (): boolean => fs.existsSync(`${pullLetter()}:\\`)
/** A pull's window (T11.R S2-1, S2-2, S2-3): `what` names the row, the moment and the try ("RM-1e, moment 1b, try 2 of
 *  3"); the stick by its letter; what follows the pull and a missed beep. */
const pullText = (what: string): string => {
  const s = `${pullLetter()}:`
  return `Part 7, ${what}: a pull of the stick ${s}. Keep a hand on ${s} but do not pull yet. When this window shows PULL in red and beeps every second, pull ${s} out at once (no safe removal). The walk waits up to 2 minutes. When it sees ${s} gone, this window closes and a quiet one says "Pulled": keep the stick out until a window asks for it. A window that closes without turning red needed no pull. If you miss the beep, do not pull late: the walk notes the miss and goes on by itself.`
}
const pullNow = (): string => `PULL THE STICK ${pullLetter()}: OUT NOW.`

/** Pull mode's strike: the owner's window turns red and beeps, the walk waits (PULL_MS) until the stick's drive is gone;
 *  then at once the red window closes and its beep stops, a quiet one says "Pulled" (T11.R S2-2), and every row process
 *  is ended by its id. A pull not seen within PULL_MS is a missed beep (S2-3): noted, the red window closed, the try
 *  settled, answered as no strike, so the try is not reached; the row goes on. Answers whether the pull was done. */
const pullStrike = (r: Row, w: Awaited<ReturnType<Row['ownerWindow']>>, what: string) => async (): Promise<boolean> => {
  w.go()
  let pulled = true
  try {
    await r.ownerWait(`pull the stick ${pullLetter()}: (${what})`, () => !stickThere(), PULL_MS)
  } catch (err) {
    if (!(err instanceof StopAfter)) throw err
    pulled = false
    r.note(`${what}: the beep was missed (no pull within ${PULL_MS / 1000} s); the try settles and is not reached`)
  }
  await w.close()
  const told = await r.ownerWindow(
    pulled ? `Pulled. Keep the stick ${pullLetter()}: out until a window asks for it.` : `The walk saw no pull this time (the beep was missed). Do not pull now: the walk goes on by itself.`,
    undefined,
    { quiet: true }
  )
  try {
    await settleMiss(r, what)
  } finally {
    await told.close()
  }
  return pulled
}
/** The owner plugs the pull stick back in (the same port, the same letter), within REPLUG_MS (T11.R S2-4: nothing in part
 *  7 goes on without the stick; the window beeps every 60 s). Then the root's letter is checked before anything is
 *  written through it (S3-1), the drive's policy closed again, and (S2-5) the row's processes and the walk profile's
 *  lockfile waited for. A pull may leave processes whose image vanished with the stick (H1: they ended only after a
 *  re-plug): what is left is ended by its id, and after 2 min the row stops (StopAfter) naming the pids, so the next
 *  start never meets the old app's profile lock; a lockfile left with no process then fails the row (T11.R M1.3: a stale
 *  single-instance lock is a state the product's next start meets). T11.R M1.2: the wait is for the stick's letter
 *  (`replugWait`). */
async function replug(r: Row, root: Root): Promise<void> {
  const s = `${pullLetter()}:`
  await replugWait(r, root, replugText(pullLetter(), `Part 7, ${r.name}`), `plug the stick ${s} back in`)
  await nap(3000)
  if (root.letter !== null) checkSubst(root.letter, root.dir)
  closePolicy(r, root)
  r.note(`the stick is back; its bus: ${busOf((line) => r.note(line), `re-plug ${r.name}`)}`)
  const lock = join(walkProfile(), 'lockfile')
  const t0 = Date.now()
  const ended = new Set<number>()
  for (;;) {
    const left = await r.rowProcesses()
    const locked = fs.existsSync(lock)
    if (left.length === 0 && !locked) {
      r.note(`after the re-plug: no row process and no profile lockfile (${Date.now() - t0} ms)`)
      return
    }
    if (Date.now() - t0 > 2 * MIN) {
      // T11.R M1.3: no process left (so the lockfile is), a stale single-instance lock: a failure, not a stop.
      if (left.length === 0) throw new Error(`${r.name}: after the re-plug, 2 min on, the walk profile\u{2019}s lockfile is left with no row process: a stale single-instance lock, which the next start meets`)
      throw new StopAfter(`${r.name}: after the re-plug, 2 min on, the row processes ${left.map((p) => `${p.pid} ${p.name}`).join(', ')} and ${locked ? 'the walk profile\u{2019}s lockfile' : 'no lockfile'} left; the row is stopped, not passed`)
    }
    for (const p of left.filter((x) => !ended.has(x.pid))) {
      ended.add(p.pid)
      await r.kill(p.pid, 'after the re-plug: left by the pull')
    }
    await nap(500)
  }
}
/**
 * T11.R M1.2: the owner's re-plug (`text`, `what`; REPLUG_MS) is waited for by the pull stick's letter, never by the row's
 * folder (a folder a pull lost would read as an owner who never plugged the stick back in). Once the letter is back (its
 * folder given 30 s to show), a row folder that is not there, lost or renamed by the pull or a repair (the damage RM-1e
 * and R2 look for), fails the row: the stick's top level, its walk folder and the run's folder are listed in the log.
 */
async function replugWait(r: Row, root: Root, text: string, what: string): Promise<void> {
  if (!stickThere()) await r.ownerStep(text, what, stickThere, REPLUG_MS)
  const until = Date.now() + 30_000
  while (!fs.existsSync(root.dir) && Date.now() < until) await nap(500)
  if (fs.existsSync(root.dir)) return
  const list = (dir: string): string => {
    try {
      return fs.readdirSync(dir).sort().join(', ') || 'empty'
    } catch (err) {
      return `not read (${(err as NodeJS.ErrnoException).code ?? String(err).slice(0, 100)})`
    }
  }
  const walkDir = dirname(root.runDir)
  r.note(`after the re-plug the stick ${pullLetter()}: is back and the row\u{2019}s folder ${redact(root.dir)} is not; the stick\u{2019}s top level: ${list(`${pullLetter()}:\\`)}; ${redact(walkDir)}: ${list(walkDir)}; ${redact(root.runDir)}: ${list(root.runDir)}`)
  throw new Error(`${r.name}: after the re-plug the stick ${pullLetter()}: is back but the row\u{2019}s folder ${redact(root.dir)} is not (lost to the pull; the stick\u{2019}s listing is in the log)`)
}

/** The pull stick's quick-removal policy (read only): its disk's `UserRemovalPolicy` under its device parameters. Read
 *  in part 7's G0 (T11.R S3-8: a "better performance" policy changes how RM-1e's marker checks read) and in R2. */
async function removalPolicy(r: Row, label: string): Promise<void> {
  const said = await r.ps
    .run(
      `$n = (Get-Partition -DriveLetter '${pullLetter()}' -ErrorAction Stop | Get-Disk).Number; $d = Get-CimInstance Win32_DiskDrive | Where-Object { $_.Index -eq $n }; $k = 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\' + $d.PNPDeviceID + '\\Device Parameters\\Classpnp'; $v = (Get-ItemProperty -LiteralPath $k -Name UserRemovalPolicy -ErrorAction SilentlyContinue).UserRemovalPolicy; 'disk ' + $n + ' ' + $d.Model + ': UserRemovalPolicy ' + $(if ($null -eq $v) { 'not set (the default)' } else { $v })`,
      60_000
    )
    .catch((err: unknown) => `not read (${String(err).slice(0, 200)})`)
  r.note(`${label}: the quick-removal policy: ${said.trim()}`)
  r.run.fact(`part 7 ${label}: the pull stick\u{2019}s removal policy: ${said.trim()}`)
}

/** Δ61-14 and Δ61-15's measure: the owner re-plugs the stick (the app quit), then a start: unlock to the first answer,
 *  cold; three times. T11.R S3-2: 5 s after the quit before the pull is asked (its last writes may still be in Windows'
 *  cache), and two windows, one action each: pull, then plug in (REPLUG_MS, S2-4). */
async function coldRuns(r: Row, root: Root, app: AppRun, what: string): Promise<AppRun> {
  let cur = app
  const s = `${pullLetter()}:`
  for (const n of [1, 2, 3]) {
    await r.quit(cur)
    await nap(5000)
    await r.ownerStep(`Part 7, ${what}, run ${n} of 3: the app has quit. Pull the stick ${s} out now. The walk goes on by itself.`, `pull the stick ${s} (run ${n})`, () => !stickThere(), PLUG_MS)
    await replugWait(r, root, replugText(pullLetter(), `Part 7, ${what}, run ${n} of 3 (wait 5 seconds first)`), `plug the stick ${s} back in (run ${n})`)
    await nap(3000)
    if (root.letter !== null) checkSubst(root.letter, root.dir)
    const bus = busOf((line) => r.note(line), `${what} run ${n}`)
    cur = await r.bare(root, at(root, exeName(VA)))
    await english(cur)
    const t0 = Date.now()
    await toShell(r, cur)
    await page(cur).eval("window.api.updateSettings({ allowNetwork: false }).then(() => 'ok')", 30_000)
    await modelOk(r, cur, `${what} run ${n}`)
    r.run.time(`${what}: unlock to the first answer, cold after a re-plug (${bus})`, Date.now() - t0, root.leg)
    r.note(`${what} run ${n}: unlock to the first answer ${Date.now() - t0} ms on ${bus}`)
    r.step(n)
  }
  return cur
}
/** Whether a network profile reads Internet (read only). */
async function internetUp(r: Row): Promise<boolean> {
  const said = await r.ps.run("@(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.IPv4Connectivity -eq 'Internet' -or $_.IPv6Connectivity -eq 'Internet' }).Count", 60_000)
  return said.trim() !== '0'
}

/** Δ61-14: the USB 2 cost, unlock to the first answer after a re-plug, the real engine; three times (the bus recorded). */
async function d61x14(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'P')
  r.note(`\u{394}61-14 on ${String(r.bus)} (compared with record :3395-3402)`)
  const last = await coldRuns(r, root, app, 'D61-14')
  await rowEnd(r, root, last)
  await r.quit(last)
}
/** Δ61-15: the same with the network off (the owner turns it off, and on after): the security program offline. */
async function d61x15(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'P')
  // The owner's windows are ASCII: a console of Windows PowerShell 5.1 may not show other characters.
  await r.ownerStep("D61-15: turn this computer's network off (Wi-Fi off and the cable out). The walk goes on by itself.", 'turn the network off', async () => !(await internetUp(r)), PLUG_MS)
  let last = app
  let bodyError: unknown = null
  try {
    last = await coldRuns(r, root, app, 'D61-15 (network off)')
  } catch (err) {
    bodyError = err
    throw err
  } finally {
    // T11.R M1.1 (as R7-W's undo): the body's error stands; a stop here (the owner late, or no profile read Internet)
    // after a failed body is noted, never thrown over it. A guard's refusal still stops the part.
    try {
      await r.ownerStep("D61-15: turn this computer's network on again. The walk goes on by itself.", 'turn the network on', () => internetUp(r), PLUG_MS)
    } catch (err) {
      if (bodyError === null || err instanceof GuardRefusal) throw err
      r.note(`D61-15: the network-on step after the row had already failed: ${String(err).slice(0, 300)} (the row\u{2019}s own failure stands)`)
    }
  }
  await rowEnd(r, root, last)
  await r.quit(last)
}

/** R8: two whole leftovers (`win.new`, `win.old`) beside an install folder missing one file, on the stick: the start
 *  deletes the incomplete folder on its main thread (the delay against a start without them), moves the new copy in and
 *  drops the other. */
async function r8(r: Row): Promise<void> {
  const { root, app } = await engineRoot(r, 'P')
  await r.quit(app)
  const base = await r.bare(root, at(root, exeName(VA)))
  r.note(`R8: a start without leftovers: its window after ${base.windowMs} ms`)
  await r.quit(base)
  for (const s of ['.new', '.old'] as const) fs.cpSync(winDir(root), winDir(root, s), { recursive: true, errorOnExist: true, force: false })
  fs.rmSync(join(winDir(root), LIB))
  listing(r, root, 'R8\u{2019}s layout')
  const l = layoutOf(root)
  expect([l.win, l.next, l.old], 'R8: an incomplete install folder and two whole leftovers').toEqual(['short', 'whole', 'whole'])
  const start = await r.bare(root, at(root, exeName(VA)))
  await english(start)
  const log = await appLog(r, start, 'layout-start')
  r.note(`R8: the start with the layout: its window after ${start.windowMs} ms (${start.windowMs - base.windowMs} ms more; bus ${String(r.bus)})`)
  r.run.time(`R8: the start\u{2019}s delay with two leftovers (${String(r.bus)})`, start.windowMs - base.windowMs, root.leg)
  expect(log.some((x) => x.includes(RECOVERY.finished)), 'R8: the new copy moved in').toBe(true)
  await r.quit(start)
  r.step(1)
  const next = await nextStart(r, root, 'r8-next', null)
  await rowEnd(r, root, next)
  await r.quit(next)
}

/**
 * R7-W protected (T11.R S2-8; record :3298-3300, "an encrypted workspace cannot be opened on it either"): the workspace
 * must not open on the write-protected disk. A locked workspace gets one unlock try in the gate with its right password;
 * after it the gate's own state must not be `unlocked`, no app shell may show, and the gate must show a failed unlock's
 * text from the catalog (the gate's own table, UNLOCK_FAILURE_KEYS; the wrong-password text is left out: the password is
 * right, so it would mislead). A start that failed (`start_failed`) offers no unlock: the gate must show the catalog's
 * text for its cause (`startFailureKey`). `name` (P11b T11.6 round 4b-2: RO's read-only disk too) labels its lines.
 */
async function protectedWorkspace(r: Row, app: AppRun, name = 'R7-W'): Promise<void> {
  // A catalog text as the gate draws it up to its first parameter (`{version}`, `{address}`), at most 60 characters.
  const lead = (key: MessageKey): string => en[key].split('{')[0]!.slice(0, 60)
  const before = await page(app).eval<WorkspaceStateInfo>('window.api.getWorkspaceState()', 30_000)
  if (before.state === 'start_failed') {
    const want = lead(startFailureKey(before.startFailure))
    const shown = await bodyHolding(r, app, [want], 60_000)
    r.note(`${name} protected: the start failed (${JSON.stringify(before.startFailure ?? null)}), no unlock offered; the gate reads: ${bodyNote(shown)}`)
    expect(shown, `${name} protected: the gate words the failed start (the catalog\u{2019}s text for its cause)`).toContain(want)
    return
  }
  expect(before.state, `${name} protected: the workspace is locked before the unlock try`).toBe('locked')
  const reasons = Object.entries(UNLOCK_FAILURE_KEYS).flatMap(([reason, key]) => (key === null || reason === 'wrong_password' ? [] : [[reason, lead(key)] as const]))
  const texts = [...new Set(reasons.map(([, text]) => text))]
  const tried = await page(app).run<{ said: string; shown: string | null; shell: boolean; state: string }>(
    `await w.until(() => document.querySelectorAll('.gate-card input[type="password"]').length === 1 && w.buttons(w.L.unlock).length > 0, 'the unlock card', 60000); const said = w.gateStep(${JSON.stringify(PASS)}); const texts = ${JSON.stringify(texts)}; const end = Date.now() + 120000; let shown = null; for (;;) { const b = document.body.innerText; const hit = texts.find((x) => b.includes(x)); if (hit) { shown = hit; break } if (document.querySelector('nav.sidebar') || Date.now() > end) break; await w.sleep(500) } const s = await window.api.getWorkspaceState(); return { said, shown, shell: !!document.querySelector('nav.sidebar'), state: s.state }`,
    200_000
  )
  // H4 (h4-report.md): several reasons share one text (`older_than_drive` and `error` both show
  // main.workspace.openFailed), so the note names the text shown, and its reason only when no other reason has it.
  const sharing = reasons.filter(([, text]) => text === tried.shown).map(([reason]) => reason)
  const why = tried.shown === null ? 'none' : `"${tried.shown}" (${sharing.length === 1 ? `the reason ${sharing[0]}` : `a text ${sharing.length} reasons share, so no reason is named`})`
  r.note(`${name} protected: the unlock try: ${tried.said}; the gate\u{2019}s state after it: ${tried.state}; ${tried.shell ? 'THE APP SHELL SHOWS' : 'no app shell'}; the failed unlock\u{2019}s text shown: ${why}; the window reads: ${bodyNote(await body(app))}`)
  expect(tried.state, `${name} protected: the workspace does not open`).not.toBe('unlocked')
  expect(tried.shell, `${name} protected: no app shell`).toBe(false)
  expect(tried.shown, `${name} protected: the gate shows a failed unlock\u{2019}s text from the catalog`).not.toBeNull()
}

/** The elevated launcher's code when the admin prompt was declined or could not be shown (ERROR_CANCELLED): its catch
 *  answers it (T11.R S2-9), so it is told apart from diskpart's own exit code. */
const DECLINED = 1223
/** R7-W's virtual disk's volume label (prompt 1's format), read on its letter before the row's first write there. */
const VHD_LABEL = 'HRWALK7W'

/** Whether the walk can write a probe file in the root's folder (R7-W, RO: the disk attached read-only or writable). */
function writableRoot(root: Root): boolean {
  const probe = join(root.dir, 'hr-walk-write-probe.txt')
  try {
    fs.writeFileSync(probe, 'x', { flag: 'wx' })
    fs.rmSync(probe)
    return true
  } catch {
    return false
  }
}

/** A virtual disk row's DiskPart means (R7-W's; P11b T11.6 round 4b-2: shared with VF and RO, R7-W's texts and order
 *  kept): the disk file `<run>\<folder>\<file>`, the admin prompts `name, admin prompt n of total`. */
interface VhdSteps {
  dir: string
  vhd: string
  /** DiskPart's `select vdisk` line for the disk. */
  select: string
  prompt(n: number, lines: readonly string[], what: string, ask?: number): Promise<number>
  admin(n: number, lines: readonly string[], what: string, done: () => boolean): Promise<void>
  detach(n: number, why: string): Promise<void>
}
function vhdSteps(r: Row, name: string, total: number, folder: string, file: string): VhdSteps {
  const dir = join(walk.run.dir, folder)
  const vhd = join(dir, file)
  const select = `select vdisk file="${vhd}"`
  /** One admin prompt: the owner's window, diskpart started elevated with the step's script (`-ErrorAction Stop`: a
   *  declined prompt is caught and answered as DECLINED), its end waited for (PLUG_MS; not answered: the launcher ended
   *  by its pid and the row stopped). Answers the launcher's exit code. */
  const prompt = async (n: number, lines: readonly string[], what: string, ask = 1): Promise<number> => {
    fs.mkdirSync(dir, { recursive: true })
    const script = join(dir, `diskpart-${n}.txt`)
    const text = `${lines.join('\r\n')}\r\n`
    fs.writeFileSync(script, text)
    const again = ask > 1 ? ', asked again' : ''
    const w = await r.ownerWindow(
      `${name}, admin prompt ${n} of ${total} (${what}${again}): a Windows prompt for DiskPart (publisher Microsoft Windows) comes now. Choose Yes. Any other prompt: No. If Windows says "You need to format the disk", choose Cancel. The walk goes on by itself.`
    )
    // T11.R blast-radius Q7: the script DiskPart runs elevated is the walk's own text right before the start, else a
    // guard's refusal and no start (the owner's window closed first).
    try {
      scriptChecked(script, text)
    } catch (err) {
      await w.close()
      throw err
    }
    const child = spawn(
      join(SYSTEM32_DIR, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', `try { $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\diskpart.exe') -ArgumentList '/s', ('"' + $env:HRW_SCRIPT + '"') -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ErrorAction Stop } catch { exit ${DECLINED} }; exit $p.ExitCode`],
      { env: { ...process.env, HRW_SCRIPT: script }, stdio: 'ignore', windowsHide: true }
    )
    if (child.pid !== undefined) walk.spawned.set(child.pid, child)
    try {
      await r.ownerWait(`answer admin prompt ${n}${again}`, () => child.exitCode !== null, PLUG_MS)
    } finally {
      await w.close()
      if (child.exitCode === null && child.pid !== undefined) await r.kill(child.pid, `${name}: admin prompt ${n} not answered`)
    }
    const code = child.exitCode ?? -1
    r.note(`${name}: admin prompt ${n} (${what}${again}): ${code === DECLINED ? `declined, or the prompt could not be shown (the launcher\u{2019}s ${DECLINED})` : `diskpart ended ${code}`}`)
    return code
  }
  const admin = async (n: number, lines: readonly string[], what: string, done: () => boolean): Promise<void> => {
    const code = await prompt(n, lines, what)
    if (code === DECLINED) throw new StopAfter(`${name}: admin prompt ${n} (${what}) was declined; the row is stopped, not passed`)
    const until = Date.now() + 60_000
    while (!done() && Date.now() < until) await nap(500)
    if (!done()) throw new Error(`${name}: after admin prompt ${n} (${what}) the disk is not as asked (diskpart ended ${code})`)
  }
  /** The last step: prompt `n` (`select`, `detach vdisk`), asked a second time before giving up; done once the disk's
   *  file is deleted (Windows holds an attached disk's file); then the row's folder goes. Given up: the hand step in the
   *  log, and an error. */
  const detach = async (n: number, why: string): Promise<void> => {
    for (const ask of [1, 2]) {
      try {
        await prompt(n, [select, 'detach vdisk'], `detach the disk${why}`, ask)
      } catch (err) {
        if (!(err instanceof StopAfter)) throw err
        r.note(err.message)
      }
      const until = Date.now() + 60_000
      for (;;) {
        try {
          fs.rmSync(vhd, { force: true })
        } catch {
          // still attached: Windows holds the file
        }
        if (!fs.existsSync(vhd) || Date.now() > until) break
        await nap(1000)
      }
      if (!fs.existsSync(vhd)) {
        fs.rmSync(dir, { recursive: true, force: true })
        r.note(`${name}: the virtual disk detached and its file removed${why}`)
        return
      }
    }
    const hand = `${name} HAND STEP (the disk is still attached after prompt ${n} was asked twice): Disk Management -> the 8 GB disk -> Detach VHD, or restart Windows; then delete ${redact(dir)}`
    r.note(hand)
    throw new Error(hand)
  }
  return { dir, vhd, select, prompt, admin, detach }
}
/** Before a virtual disk row's first prompt (T11.R S2-9): a disk file an earlier try left is detached (prompt `last`) and
 *  deleted; the disk's letter must be free. */
async function vhdFresh(r: Row, v: VhdSteps, letter: string, last: number): Promise<void> {
  if (fs.existsSync(v.vhd)) {
    r.note(`${r.name}: a virtual disk file an earlier try left is there: step ${last} first, then it is deleted`)
    await v.detach(last, ' (left by an earlier try)')
  }
  if (fs.existsSync(`${letter}:\\`)) throw new GuardRefusal(`${r.name}: ${letter}: is taken; the virtual disk needs a free letter`)
}
/** T11.R S3-9: the letter must be the virtual disk's (its label from the first prompt) before anything is written there. */
async function vhdLabel(r: Row, letter: string, want: string): Promise<void> {
  const label = (await r.ps.run(`[string]([System.IO.DriveInfo]::new('${letter}').VolumeLabel)`, 60_000).catch(() => '')).trim()
  r.note(`${r.name}: ${letter}: reads the volume label ${label === '' ? '(none, or not read)' : label}`)
  if (label !== want) throw new GuardRefusal(`${r.name}: ${letter}: is not the virtual disk (its label reads ${label === '' ? 'empty or not read' : label}, not ${want}); nothing is written there`)
}
/**
 * A virtual disk row's undo (R7-W's): the roots leave with the disk, their letters removed and the roots taken off the
 * row's list before the detach, so CLEAN finds nothing of them. T11.R S2-9: each step on its own, so the detach (prompt
 * `last`) is always asked; a guard's refusal among them still stops the part, and an undo that failed after a passing
 * body fails the row.
 */
async function vhdUndo(r: Row, v: VhdSteps, last: number, attached: boolean, bodyError: unknown): Promise<void> {
  const undo: unknown[] = []
  const step = async (what: string, f: () => void | Promise<void>): Promise<void> => {
    try {
      await f()
    } catch (err) {
      undo.push(err)
      r.note(`${r.name}\u{2019}s undo: ${what} failed: ${String(err).slice(0, 300)}`)
    }
  }
  await step('the row\u{2019}s processes ended', async () => {
    for (const p of await r.rowProcesses()) await r.kill(p.pid, `${r.name}: before the detach`)
  })
  for (const root of r.roots.filter((x) => x.leg === 'V')) {
    await step(`the letter ${String(root.letter)}: removed`, () => {
      if (root.letter === null) return
      checkSubst(root.letter, root.dir)
      if (!substRemove(root.letter)) r.note(`${r.name}: the letter ${root.letter}: could not be removed`)
    })
    r.roots.splice(r.roots.indexOf(root), 1)
  }
  if (attached || fs.existsSync(v.vhd)) await step(`the virtual disk detached (prompt ${last})`, () => v.detach(last, ''))
  const guard = undo.find((e) => e instanceof GuardRefusal)
  if (guard !== undefined) throw guard
  if (undo.length > 0 && bodyError === null) throw undo[0]
}

/**
 * R7-W (rulings A11): write protection after RM-1c's layout, on a virtual disk the owner's four admin prompts make
 * (diskpart: made and attached; attached read-only; attached writable; detached). Protected: no engine and no workspace
 * this session (T11.R S2-8); writable: the next start heals. The disk is a file in the run folder, removed by the row
 * after its detach. T11.R S2-9: every undo step runs on its own, so prompt 4 is always asked; prompt 4 is asked a second
 * time before the walk gives up and writes the hand step to the log; a disk file an earlier try left is detached and
 * deleted at the row's start. T11.R S3-9: the letter's volume label must read VHD_LABEL before the row's first write
 * there, else a guard's refusal.
 */
async function r7w(r: Row): Promise<void> {
  const folder = process.env[VHD_VARIABLE] ?? ''
  vhdParent(folder)
  const letter = folder[0]!.toUpperCase()
  const v = vhdSteps(r, 'R7-W', 4, 'r7w', 'r7w.vhdx')
  const steps: Record<1 | 2 | 3, string[]> = {
    1: [`create vdisk file="${v.vhd}" maximum=8192 type=expandable`, v.select, 'attach vdisk', 'create partition primary', `format fs=exfat quick label=${VHD_LABEL}`, `assign letter=${letter}`],
    2: [v.select, 'detach vdisk', 'attach vdisk readonly', 'select partition 1', `assign letter=${letter} noerr`],
    3: [v.select, 'detach vdisk', 'attach vdisk', 'select partition 1', `assign letter=${letter} noerr`]
  }
  await vhdFresh(r, v, letter, 4)
  let attached = false
  let bodyError: unknown = null
  try {
    await v.admin(1, steps[1], 'make and attach the disk', () => fs.existsSync(`${letter}:\\`))
    attached = true
    await vhdLabel(r, letter, VHD_LABEL)
    const made = await engineRoot(r, 'V')
    const root = made.root
    await r.quit(made.app)
    fs.cpSync(winDir(root), winDir(root, '.new'), { recursive: true, errorOnExist: true, force: false })
    fs.renameSync(winDir(root), winDir(root, '.old'))
    listing(r, root, 'RM-1c\u{2019}s layout by hand')
    const l = layoutOf(root)
    r.step(1)
    await v.admin(2, steps[2], 'attach it read-only', () => fs.existsSync(root.dir) && !writableRoot(root))
    const s = await settled(r.bare(root, at(root, exeName(VA))))
    // T11.R S2-8: the protected half needs the start's window (the engine and the workspace are read there).
    if (!s.ok) throw new Error(`R7-W: the start on the protected disk showed no window: ${String(s.error).slice(0, 300)}`)
    await english(s.value)
    await appLog(r, s.value, 'protected')
    const state = await engineState(s.value)
    r.note(`R7-W protected: the engine ${JSON.stringify(state.missingFamilies)} missing; the window reads: ${bodyNote(await body(s.value))}`)
    expect(state.missingFamilies, 'R7-W protected: no engine this session').toContain('llama_cpp')
    await protectedWorkspace(r, s.value)
    await r.quit(s.value)
    // T11.R S2-8: nothing of the row runs when prompt 3 detaches the disk under it.
    for (const p of await r.rowProcesses()) await r.kill(p.pid, 'R7-W: before prompt 3')
    r.step(2)
    await v.admin(3, steps[3], 'attach it writable', () => fs.existsSync(root.dir) && writableRoot(root))
    const heal = await nextStart(r, root, 'r7w-heal', recoveryOf(l).line)
    await rowEnd(r, root, heal)
    await r.quit(heal)
    r.step(3)
  } catch (err) {
    bodyError = err
    throw err
  } finally {
    // The root leaves with the disk (vhdUndo: T11.R S2-9, prompt 4 always asked).
    await vhdUndo(r, v, 4, attached, bodyError)
  }
}

/** Q14's folders of the PC D stick (T11.R S2-12 (b)), listed before the start and after the app ended. */
const Q14_FOLDERS = ['updates', 'config', 'workspace'] as const
/** At most this many entries of each are written to the log. */
const Q14_LIST = 300
/** Q14's read-only listing of the PC D stick (T11.R S2-12 (b)): every entry below `updates\`, `config\` and
 *  `workspace\`, sorted, with a file's size and each entry's last write time, into the log. A link is listed, never
 *  entered. */
function stickListing(r: Row, letter: string, when: string): void {
  for (const top of Q14_FOLDERS) {
    const dir = `${letter}\\${top}`
    let names: string[]
    try {
      names = (fs.readdirSync(dir, { recursive: true }) as string[]).sort()
    } catch (err) {
      r.note(`Q14 ${when}: ${top}\\ not read (${(err as NodeJS.ErrnoException).code ?? String(err).slice(0, 100)})`)
      continue
    }
    const shown = names.slice(0, Q14_LIST).map((rel) => {
      const st = fs.lstatSync(join(dir, rel), { throwIfNoEntry: false })
      if (st === undefined) return `${rel} (gone)`
      return `${rel}${st.isDirectory() ? '\\' : st.isSymbolicLink() ? ' (a link)' : ` ${st.size} B`} ${st.mtime.toISOString()}`
    })
    r.note(`Q14 ${when}: ${top}\\ holds ${names.length} entries${names.length > Q14_LIST ? ` (the first ${Q14_LIST} listed)` : ''}: ${shown.join('; ') || 'none'}`)
  }
}

/**
 * Q14: the owner's PC D stick started once on this box, by its start file, as on PC D; the walk only watches its
 * processes (never ends one) and records the start, the window and the end. T11.R S2-12, before Q14 runs: (a) the walk
 * profile goes first, so the start meets none of the part's earlier rows' settings, as on another PC (the walk builds
 * all use it); (b) the stick's `updates\`, `config\` and `workspace\` listed (read only) once it is plugged in, before
 * the plug-in step ends, and again after the app ended; (c) three windows, one action each; (d) its letter must read as
 * a removable drive (`pullDrive`'s type read). T11.R M1.4: an app from the stick still running at step 3's 20 min bound
 * "did not end", a failure with its pids logged.
 */
async function q14(r: Row): Promise<void> {
  const letter = (process.env[PCD_VARIABLE] ?? '').toUpperCase()
  if (!/^[A-Z]:$/.test(letter) || 'CDE'.includes(letter[0]!) || letter[0] === pullLetter()) throw new GuardRefusal(`${PCD_VARIABLE} is no other stick\u{2019}s letter (X:)`)
  const fromStick = (path: string): boolean => path.toUpperCase().startsWith(`${letter}\\`)
  await walk.removeProfile('before Q14')
  const plug = await r.ownerWindow(`Q14, step 1 of 3: plug in PC D's stick (it comes as ${letter}). Do not start anything yet. The walk goes on by itself.`)
  try {
    await r.ownerWait('plug in PC D\u{2019}s stick', () => fs.existsSync(`${letter}\\`), PLUG_MS)
    const type = pullDrive(letter[0]!).type
    r.note(`Q14: ${letter} reads as a drive of type ${type || '(not read)'}`)
    if (type !== 'Removable') throw new GuardRefusal(`Q14: ${letter} is no removable drive (${type === '' ? 'its type not read' : type}); nothing more is read there`)
    stickListing(r, letter, 'before the start')
  } finally {
    await plug.close()
  }
  await r.ownerStep(
    `Q14, step 2 of 3: start HilbertRaum from PC D's stick (${letter}) with its start file, as on PC D. The walk goes on by itself.`,
    'start HilbertRaum from it',
    async () => (await processes(r.ps)).some((p) => fromStick(p.path)),
    10 * MIN
  )
  const t0 = Date.now()
  const first = (await processes(r.ps)).filter((p) => fromStick(p.path))
  r.note(`Q14: started: ${first.map((p) => `${p.pid} ${p.name}`).join(', ')}`)
  const w = await r.ownerWindow(
    "Q14, step 3 of 3: in HilbertRaum's window, unlock it, look around for a minute, then quit it from its window. The walk only watches; it touches nothing on that stick and ends nothing."
  )
  try {
    let windowed = false
    try {
      await r.ownerWait(
        'use it and quit it',
        async () => {
          const all = await processes(r.ps)
          const pids = first.flatMap((p) => treeOf(p.pid, all).map((x) => x.pid))
          if (!windowed && pids.length > 0 && (await windowsOf(r.ps, pids)).some((x) => x.visible)) {
            windowed = true
            r.note(`Q14: its window ${Date.now() - t0} ms after the first process seen`)
            r.run.time('Q14: PC D\u{2019}s stick, start to its window', Date.now() - t0)
          }
          return !all.some((p) => fromStick(p.path)) && !pids.some(alive)
        },
        20 * MIN
      )
    } catch (err) {
      // T11.R M1.4: an app from the stick still running at the bound did not end (a hang at its quit, or no quit): a
      // failure with its pids in the log, never "the owner did not use it" (the earlier waits keep the owner's words).
      // The walk still ends none of them.
      if (!(err instanceof StopAfter)) throw err
      const all = await processes(r.ps)
      const tree = new Set(first.flatMap((p) => treeOf(p.pid, all).map((x) => x.pid)))
      const still = all.filter((p) => fromStick(p.path) || tree.has(p.pid)).map((p) => `${p.pid} ${p.name}`)
      if (still.length > 0) {
        r.note(`Q14: the app from PC D\u{2019}s stick did not end within 20 min of its start (a window ${windowed ? 'was' : 'was never'} seen); still running: ${still.join(', ')}`)
        throw new Error(`Q14: the app from PC D\u{2019}s stick did not end within 20 min of its start (still running: ${still.join(', ')}; the walk ends none of them)`)
      }
      r.note('Q14: it ended right at the 20 min bound')
    }
    r.note(`Q14: it ended ${Date.now() - t0} ms after its start; a window ${windowed ? 'was' : 'was never'} seen`)
  } finally {
    await w.close()
  }
  stickListing(r, letter, 'after the app ended')
}

// ---------------------------------------------------------------------------------------------------------------------
// P11b T11.6 round 4b-2 (T11.0b draft section 4 "Box, part 7"; ledger Delta-145): the owner-round visit steps that become
// part 7 rows on this box. Every pull is asked in a window that is up before its moment (C7: the walk clicks nothing
// while it waits) and turns red at the moment (`pullSeen`); a missed beep is a try not reached, three tries, and a row
// whose every try was missed is stopped, never passed (T11.R S2-3). Every row records the owner's Norton exception
// (K-O6, `avStart`); a quarantine or a block stops it (`avStop`, `avJob`), never worked around. A virtual disk is made,
// attached, detached and deleted only through R7-W's DiskPart means (`vhdSteps`) in the folder VHD_VARIABLE names.

type OwnerWin = Awaited<ReturnType<Row['ownerWindow']>>

/**
 * A pull asked in `w` (its window up since before the moment, `pullText`): the beep (`go`), the wait for the stick's
 * letter to go (PULL_MS), then a quiet window, which stays until the caller closes it (`told`). Answers when the walk
 * saw the letter gone (null: the beep was missed, T11.R S2-3). `settle`: every row process ended after it, as
 * `pullStrike` does (`settleMiss`); without it the open app is left as the pull left it (D61-11, D61-12, FL-U).
 */
async function pullSeen(r: Row, w: OwnerWin, what: string, settle: boolean): Promise<{ at: number | null; told: OwnerWin }> {
  w.go()
  const t0 = Date.now()
  let at: number | null = null
  try {
    at = t0 + (await r.ownerWait(`pull the stick ${pullLetter()}: (${what})`, () => !stickThere(), PULL_MS))
  } catch (err) {
    if (!(err instanceof StopAfter)) throw err
    r.note(`${what}: the beep was missed (no pull within ${PULL_MS / 1000} s); the try is not reached`)
  }
  await w.close()
  const told = await r.ownerWindow(
    at !== null ? `Pulled. Keep the stick ${pullLetter()}: out until a window asks for it.` : 'The walk saw no pull this time (the beep was missed). Do not pull now: the walk goes on by itself.',
    undefined,
    { quiet: true }
  )
  if (settle) {
    try {
      await settleMiss(r, what)
    } catch (err) {
      await told.close()
      throw err
    }
  }
  return { at, told }
}
/** D61-12's re-plug with the app left open (`replug` would end it): the letter waited for (`replugWait`), the root's
 *  letter checked before anything is written through it (S3-1), the drive's policy closed again. */
async function replugOpen(r: Row, root: Root): Promise<void> {
  await replugWait(r, root, replugText(pullLetter(), `Part 7, ${r.name} (the app stays open)`), `plug the stick ${pullLetter()}: back in`)
  await nap(3000)
  if (root.letter !== null) checkSubst(root.letter, root.dir)
  closePolicy(r, root)
  r.note(`the stick is back, the app left open; its bus: ${busOf((line) => r.note(line), `re-plug ${r.name}`)}`)
}
/** A row's end when no try reached its moment: stopped, never a pass (the brief's rule for the owner's rows). */
function stopUnreached(r: Row, why: string): never {
  r.note(`STOPPED: ${why}`)
  throw new StopAfter(`${r.name}: ${why}; the row is stopped, not passed`)
}

/** Start HilbertRaum.cmd's fall-through lines (:63-64): the update in progress could not go on from this start. */
const FALLTHROUGH = ['The update in progress could not continue from here.', 'Your workspace is unchanged. See READ ME FIRST.txt on the drive.'] as const
/** The start file run as a double-click runs it (`Row.startFile`'s way), with `args` (`/check`) and its output kept (RO,
 *  S5-E): its exit code (-1: still running at `ms`, then ended by its id), its output and its time. */
async function startFileOut(r: Row, root: Root, args: string, ms: number): Promise<{ code: number | null; out: string; at: number; ms: number }> {
  if (root.letter !== null) checkSubst(root.letter, root.dir)
  const t0 = Date.now()
  const child = spawn(join(SYSTEM32_DIR, 'cmd.exe'), ['/d', '/c', `""${at(root, 'Start HilbertRaum.cmd')}"${args === '' ? '' : ` ${args}`}"`], {
    cwd: root.path,
    env: walk.appEnv({ NoDefaultCurrentDirectoryInExePath: '1' }),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsVerbatimArguments: true,
    windowsHide: true
  })
  const pid = child.pid ?? -1
  walk.spawned.set(pid, child)
  r.sfCmds.push(pid)
  let out = ''
  child.stdout?.on('data', (d: Buffer) => {
    out += d.toString('latin1')
  })
  child.stderr?.on('data', (d: Buffer) => {
    out += d.toString('latin1')
  })
  const code = await new Promise<number | null>((done) => {
    const timer = setTimeout(() => done(-1), ms)
    child.once('exit', (c) => {
      clearTimeout(timer)
      done(c)
    })
  })
  if (code === -1 && pid > 0) await r.kill(pid, `${r.name}: the start file did not end within ${ms} ms`)
  r.note(`start file${args === '' ? '' : ` ${args}`} ended with ${String(code)} after ${Date.now() - t0} ms (cmd ${pid}); it said: ${out.replace(/\s+/g, ' ').trim().slice(0, 600) || 'nothing'}`)
  return { code, out, at: t0, ms: Date.now() - t0 }
}
/** The app a start started from either of the root's exes `names` (S5-E: vB, or vAp after a cut update), created at or
 *  after `since` (Row.stubFrom's read), followed to its window; null when none came within `ms`. */
async function eitherFrom(r: Row, root: Root, names: readonly string[], since: number, kind: AppRun['kind'], ms: number): Promise<AppRun | null> {
  const until = Date.now() + ms
  for (;;) {
    const all = await processes(r.ps)
    for (const name of names) {
      const want = [comparable(at(root, name)), comparable(join(root.dir, name))]
      const p = all.find((x) => want.includes(comparable(x.path)) && x.created >= since - 2000)
      if (p !== undefined) return r.follow(kind, root, at(root, name), p.pid, Math.max(p.created, since), null)
    }
    if (Date.now() > until) return null
    await nap(100)
  }
}
/** RO 3.4 and 4.10 (list 2 Part C): `Start HilbertRaum.cmd /check` on the read-only disk ends by itself within 10 s and
 *  reports (Start HilbertRaum.cmd:294-301), never the fall-through (:55: /check skips it). Its output saved. */
async function launcherCheck(r: Row, root: Root, what: string): Promise<void> {
  const said = await startFileOut(r, root, '/check', 60_000)
  evidence(r, `launcher-check-${what}`, said.out.split(/\r?\n/))
  r.run.time(`${r.name} ${what}: Start HilbertRaum.cmd /check on the read-only disk`, said.ms, root.leg)
  expect([said.code, said.ms <= 10_000], `${what}: /check ends by itself within 10 s`).toEqual([0, true])
  for (const t of ['HilbertRaum launcher check', 'Drive root :', 'Nothing was started.']) expect(said.out, `${what}: /check says ${t}`).toContain(t)
  expect(said.out, `${what}: /check never says the update could not continue`).not.toContain(FALLTHROUGH[0])
}
/** A catalog text up to its first parameter, at most 60 characters (protectedWorkspace's `lead`). */
const leadOf = (key: MessageKey): string => en[key].split('{')[0]!.slice(0, 60)
/**
 * RO's refusals on the read-only disk (list 2 Part C 3.3, 4.4, 4.8b): `label`'s button (after `open`, the gate's sheet
 * link) clicked as a user clicks it; within 20 s the window shows the read-only text (`updates.drive.readOnly.text`, or
 * the import's `updates.import.cantWriteDrive.text`), no restart dialog and no file window open, and the app stays. A
 * button not offered must leave the read-only text on screen in its place (the drive's state says why). Answers the
 * lead text shown.
 */
async function refusedHere(r: Row, app: AppRun, label: string, what: string, open?: string): Promise<string> {
  const leads = [leadOf('updates.drive.readOnly.text'), leadOf('updates.import.cantWriteDrive.text')]
  if (open !== undefined) r.note(`${what}: ${await page(app).run<string>(`try { await w.until(() => w.buttons(${JSON.stringify(open)}).length > 0, 'the link', 30000); return w.click(${JSON.stringify(open)}) } catch (e) { return 'no link: ' + String(e) }`, 40_000)}`)
  const there = await page(app).run<boolean>(`try { await w.until(() => w.buttons(${JSON.stringify(label)}).length > 0, 'the button', 30000); return true } catch { return false }`, 40_000)
  if (!there) {
    const text = await bodyHolding(r, app, [leads[0]!], 20_000)
    r.note(`${what}: "${label}" is not offered; the window reads: ${bodyNote(text)}`)
    r.run.fact(`part 7 ${r.name} ${what}: "${label}" not offered on the read-only disk`)
    expect(text, `${what}: the read-only text stands where "${label}" is not offered`).toContain(leads[0]!)
    return leads[0]!
  }
  r.note(`${what}: ${await page(app).run<string>(`return w.click(${JSON.stringify(label)})`, 30_000)}`)
  const until = Date.now() + hangBudgetMs(20_000)
  let text = ''
  let dialog = false
  let boxes: string[] = []
  for (;;) {
    text = await body(app)
    dialog = await page(app).run<boolean>('return !!w.restartDialog()', 10_000)
    boxes = (await windowsOf(r.ps, treeOf(app.stubPid, await processes(r.ps)).map((p) => p.pid))).filter((x) => x.visible && x.cls === '#32770').map((x) => `${x.hwnd} "${x.title}"`)
    if (leads.some((l) => text.includes(l)) || dialog || boxes.length > 0 || Date.now() > until) break
    await nap(250)
  }
  for (const b of boxes) await postClose(r.ps, Number(b.split(' ')[0]), 'close')
  const shown = leads.find((l) => text.includes(l)) ?? null
  r.note(`${what}: the window says ${shown === null ? 'NO read-only text' : `"${shown}"`}; the restart dialog ${dialog ? 'OPENED' : 'not opened'}; file windows ${boxes.join(', ') || 'none'}; it reads: ${bodyNote(text)}`)
  if (shown === leads[0]) r.note(`${what}: references ${(await references(app)).replace(/\s+/g, ' ')}`)
  expect([shown !== null, dialog, boxes, alive(app.mainPid)], `${what}: refused with the read-only text, no dialog, no file window, the app stays`).toEqual([true, false, [], true])
  return shown!
}

/**
 * S5-P2 (draft section 4; T11.3a M-A2, list 2 W-0 to W-15 and P-2): the stick pulled while the apply is parked after the
 * out-move (J3, K3's means: the staged vB held, `moved dir=out`, the park read, the apply ended by its id, the hold let
 * go). The parked state stands until a start resumes it, so up to three pulls ask on the same root. After the re-plug
 * J3 still holds; the start file resumes it (T), the AP vB confirms (CONF-AP), and vB's bare start lists the document.
 */
async function s5p2(r: Row): Promise<void> {
  avStart(r)
  const root = r.root('P')
  const va = await vaReady(r, root, 'shell')
  await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await importUpdate(r, root, va, 'U-B')
  await lockNow(va)
  const hold = await r.hold(at(root, 'updates', 'staging', VB, 'files', exeName(VB)), 'ReadWrite')
  const p = await pressRestart(r, root, va, 'U-B')
  assertH(r, p)
  const cmd = await applyCmd(r)
  await line(r, root, p.f.offset, (l) => isLine(l, applyWriter(VB), 'moved', `os=win32 dir=out version=${VA}`), 'moved dir=out', 200_000)
  await quiet(r, root, 2000, 'J3')
  expect(checkJ3(p.f, lines(r, p)), 'S5-P2: J3').toEqual([])
  await endApply(r, cmd, 'S5-P2: the park after the out-move')
  await hold.release()
  // The applying\ watch ends with the park: a pull is no change of the apply's (T and CONF read the root, not the watch).
  p.stop()
  r.step(1)
  let pulled = false
  for (let k = 1; k <= TRIES && !pulled; k++) {
    const what = `S5-P2, the stick parked after the out-move, try ${k} of ${TRIES}`
    const w = await r.ownerWindow(pullText(what), pullNow())
    const { at: t, told } = await pullSeen(r, w, what, true)
    await told.close()
    pulled = t !== null
    if (pulled || !stickThere()) await replug(r, root)
  }
  if (!pulled) stopUnreached(r, `the pull beep was missed in ${TRIES} tries`)
  listing(r, root, 'S5-P2: after the re-plug')
  expect(checkJ3(p.f, lines(r, p)), 'S5-P2: J3 after the pull and the re-plug').toEqual([])
  r.step(2)
  const t0 = Date.now()
  await r.startFile(root)
  const ap = await r.appFrom(root, exeName(VB), t0, 'AP')
  const until = Date.now() + 60_000
  while (fs.existsSync(at(root, 'updates', 'applying')) && Date.now() < until) await nap(200)
  expect(checkT(p.f, lines(r, p)), 'S5-P2: T after the resume').toEqual([])
  await confirmed(r, p, ap)
  await r.quit(ap)
  const vb = await r.bare(root, at(root, exeName(VB)))
  await english(vb)
  await toShell(r, vb)
  expect(await docListed(vb), 'S5-P2: the document is listed after the pull and the resume').toBe(true)
  await r.quit(vb)
  r.step(3)
}

/**
 * S5-P3 (M-A2, P-3): the stick pulled right after the apply's end (T: `applying\` came and went, then 2 s; the AP vB may
 * be starting), each try on a new root. After the re-plug the start file starts vB, the update stands confirmed once
 * (CONF), and vB's bare start lists the document.
 */
async function s5p3(r: Row): Promise<void> {
  avStart(r)
  for (let k = 1; k <= TRIES; k++) {
    const what = `S5-P3, the pull right after the update, try ${k} of ${TRIES}`
    const root = r.root('P', { suffix: `-t${k}` })
    const va = await vaReady(r, root, 'shell')
    await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    await importUpdate(r, root, va, 'U-B')
    const w = await r.ownerWindow(pullText(what), pullNow())
    let p: Pressed
    try {
      p = await pressRestart(r, root, va, 'U-B')
      assertH(r, p)
      expect(await waitT(r, p), 'S5-P3: T').toEqual([])
      await nap(2000)
    } catch (err) {
      await w.close()
      throw err
    }
    const { at: t, told } = await pullSeen(r, w, what, true)
    await told.close()
    if (t !== null || !stickThere()) await replug(r, root)
    if (t === null) continue
    r.note(`${what}: pulled ${t - p.at} ms after the press`)
    listing(r, root, `${what}: after the re-plug`)
    const t0 = Date.now()
    await r.startFile(root)
    const sf = await r.appFrom(root, exeName(VB), t0, 'SF')
    await confirmed(r, p, sf)
    await r.quit(sf)
    // No confBx: `updated` belongs to the start that newly confirmed (K5 read 7), here SF's or the pulled apply's own vB.
    const vb = await r.bare(root, at(root, exeName(VB)))
    await english(vb)
    await toShell(r, vb)
    expect(await docListed(vb), 'S5-P3: the document is listed after the pull').toBe(true)
    await r.quit(vb)
    r.step(1)
    return
  }
  stopUnreached(r, `the pull beep was missed in ${TRIES} tries`)
}

/** S5-E1 to S5-E3's lead after the restart's confirm (spike 5 Part E runs 1 to 3). */
const S5E_LEAD_MS: Readonly<Record<number, number>> = { 1: 1000, 2: 3000, 3: 6000 }
/**
 * S5-E1 to S5-E5 (spike 5 Part E, impl\p1\spike-5-steps.md:270-288): vAp's update to vB on the pull stick (vAp's b9849 in
 * `win\`, the document), the stick pulled 1, 3 or 6 s after the restart's confirm (runs 1 to 3; the flash at that lead,
 * the owner's reaction on top, the real delay recorded), at vB's new window (4), or 60 s after it (5). After the re-plug
 * (steps 11 to 15): the start file up to three times until an app opens, vB or vAp (fail: none, or "More than one
 * HilbertRaum app was found"); its workspace unlocks and lists the document; its engine reads normal for the version that
 * runs; every engine folder byte-identical (the update and its hook never write one, and no engine job ran). The drive's
 * runtime-sources.yaml stays vAp's and DRIVE-NOTICES.md absent: their only writer is the refresh after a done pin-folder
 * job (runtime-download.ts:1189, drive-definitions.ts:115-135), never the reconcile (reconcile.ts:48). a-r1-6 (record
 * only): every `X.tmp` without its `X` under the root (`orphanTmps`). Each try a new root.
 */
async function s5e(r: Row, n: number): Promise<void> {
  avStart(r)
  const moment = n <= 3 ? `${S5E_LEAD_MS[n]! / 1000} s after the restart's confirm` : n === 4 ? `at vB's new window` : `60 s after vB's window`
  for (let k = 1; k <= TRIES; k++) {
    const what = `S5-E${n}, the pull ${moment}, try ${k} of ${TRIES}`
    const root = r.root('P', { exe: 'vAp', suffix: `-t${k}` })
    const vap = await apEngine(r, root)
    await addDoc(r, vap)
    await page(vap).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    await importUpdate(r, root, vap, 'U-B')
    const before = engineFolders(llamaDir(root))
    const w = await r.ownerWindow(pullText(what), pullNow())
    let clickAt = 0
    try {
      r.pressedAt ??= Date.now()
      const said = await untilQuit(
        r,
        `"${L.restart}"`,
        () => page(vap).run<RestartSaid>(`return await w.restart(${JSON.stringify(L.restart)}, 'confirm')`, 240_000),
        (s, err) => ({ ...(s.data as RestartSaid), answered: `${String((s.data as { answered?: unknown }).answered)} (the page closed after it: ${err.why})` })
      )
      if (said.answered === undefined || !said.answered.startsWith('clicked')) throw new Error(`${what}: the restart was not confirmed: ${JSON.stringify(said)}`)
      clickAt = said.pressedAt ?? Date.now()
      vap.page?.close()
      vap.page = null
      if (n <= 3) await nap(Math.max(0, clickAt + S5E_LEAD_MS[n]! - Date.now()))
      else {
        const ap = await r.appFrom(root, exeName(VB), clickAt, 'AP')
        r.note(`${what}: vB\u{2019}s window ${ap.windowAt - clickAt} ms after the confirm\u{2019}s click`)
        if (n === 5) {
          await nap(60_000)
          const shown = await windowsOf(r.ps, treeOf(ap.stubPid, await processes(r.ps)).map((x) => x.pid))
          r.note(`${what}: 60 s on, vB\u{2019}s visible windows: ${shown.filter((x) => x.visible).map((x) => `${x.cls} "${x.title}"`).join(', ') || 'none'}`)
        }
      }
    } catch (err) {
      await w.close()
      throw err
    }
    const { at: t, told } = await pullSeen(r, w, what, true)
    await told.close()
    if (t !== null || !stickThere()) await replug(r, root)
    if (t === null) continue
    r.note(`${what}: pulled ${t - clickAt} ms after the confirm\u{2019}s click`)
    r.run.time(`S5-E${n}: the confirm\u{2019}s click to the pull`, t - clickAt, root.leg)
    listing(r, root, `${what}: after the re-plug`)
    r.note(`${what}: applying\\ ${namesNote(applyingNames(root))}; the root\u{2019}s apps ${rootApps(root).join(', ') || 'none'}; the last result lines ${JSON.stringify(lastResultLines(root))}`)
    const orphans = orphanTmps(root.dir)
    r.note(`a-r1-6 (record only): X.tmp without X under the root: ${orphans.join(', ') || 'none'}`)
    r.run.fact(`part 7 S5-E${n}: pulled ${t - clickAt} ms after the confirm; a-r1-6: ${orphans.length} X.tmp without X${orphans.length === 0 ? '' : ` (${orphans.join(', ')})`}`)
    r.step(1)
    let app: AppRun | null = null
    for (let s = 1; s <= 3 && app === null; s++) {
      const sf = await startFileOut(r, root, '', 120_000)
      expect(sf.out, `S5-E${n}: the start file never finds two apps (spike 5 step 13)`).not.toContain('More than one HilbertRaum app was found')
      app = await eitherFrom(r, root, [exeName(VB), exeName(VAP)], sf.at, 'SF', 300_000)
      r.note(`${what}: the start file\u{2019}s start ${s}: ${app === null ? 'no app opened' : basename(app.exe)}`)
    }
    if (app === null) throw new Error(`S5-E${n}: no app opened after three starts of the start file (spike 5 step 13)`)
    const version = basename(app.exe) === exeName(VB) ? VB : VAP
    r.run.fact(`part 7 S5-E${n}: the next start opened ${version}`)
    await r.quit(app)
    r.step(2)
    const { app: next } = await engineStart(r, root, version, `s5e${n}-next`)
    expect(await docListed(next), `S5-E${n}: the document is listed`).toBe(true)
    const s = await engineState(next)
    const v = llamaOf(s)
    r.note(`S5-E${n}: ${version}\u{2019}s engine status ${JSON.stringify({ missing: s.missingFamilies, llama: v ?? null })}`)
    // First, so that a quarantine in win\ stops the row as one instead of failing it as the app's fault.
    await avStop(r, [winDir(root)], `S5-E${n}: win\\ after the pull`)
    expect([v?.relation, v?.installed, s.missingFamilies.includes('llama_cpp')], `S5-E${n}: the engine reads normal for ${version}`).toEqual([version === VB ? 'older' : 'current', fromPins().pin, false])
    expect(engineFolders(llamaDir(root)), `S5-E${n}: every engine folder byte-identical (no engine job ran)`).toEqual(before)
    const definitions = definitionsState(root)
    r.note(`S5-E${n}: the drive definitions ${JSON.stringify(definitions)}`)
    expect(definitions, `S5-E${n}: the yaml still vAp\u{2019}s, no DRIVE-NOTICES.md (only a done pin-folder job writes them)`).toEqual({ 'DRIVE-NOTICES.md': 'absent', 'DRIVE-NOTICES.md.tmp': 'absent', [RUNTIME_YAML]: VAP_YAML_SHA256, [`${RUNTIME_YAML}.tmp`]: 'absent' })
    await appLog(r, next, 'end')
    await r.quit(next)
    r.step(3)
    return
  }
  stopUnreached(r, `the pull beep was missed in ${TRIES} tries`)
}

/**
 * M2D6 (plan :1347, M2's DoD 6): the stick pulled while vB's pin-folder job stands at `win@<P>.new` (the file way, the
 * network off; 20 ms polls), on part 8's updated root on the pull stick. After the re-plug the next start removes the
 * work folders (engine-pins.ts:572-596): no `.new`, no `.download`, no pin folder, `interrupted`, the offer stands again,
 * every engine folder as before the job (`win\` byte-identical). Then the file way installs the pin folder (the four
 * checks). Each try not reached is reset as EI's (`resetPin`).
 */
async function m2d6(r: Row): Promise<void> {
  avStart(r)
  const ready = await updatedRoot(r, 'P')
  const root = ready.root
  let app = ready.app
  const name = pinName(toPins().pin)
  const pinDir = join(llamaDir(root), name)
  const stage = `${pinDir}.new`
  const download = `${pinDir}.download`
  const files = await planArchives(r, app)
  let reached = false
  for (let k = 1; k <= TRIES && !reached; k++) {
    const what = `M2D6, the pull while ${name}.new stands, try ${k} of ${TRIES}`
    const before = engineFolders(llamaDir(root))
    const w = await r.ownerWindow(pullText(what), pullNow())
    let seenAt: number | null = null
    let jobAt = 0
    try {
      const said = await filesJob(r, app, files)
      if (said.answer !== 'started') throw new Error(`${what}: the file way did not start: ${JSON.stringify(said)}`)
      jobAt = Date.now()
      const until = Date.now() + testBudgetMs(15 * MIN)
      while (seenAt === null && !fs.existsSync(pinDir) && Date.now() < until) {
        if (fs.existsSync(stage)) seenAt = Date.now()
        else await nap(20)
      }
    } catch (err) {
      await w.close()
      throw err
    }
    if (seenAt === null) {
      await w.close()
      r.note(`${what}: ${name}.new was never seen (the job ran past it): not reached`)
      await r.quit(app)
      resetPin(r, root, `${what} not reached`)
      app = (await engineStart(r, root, VB, `m2d6-again-${k}`)).app
      continue
    }
    r.note(`${what}: ${name}.new seen ${seenAt - jobAt} ms after the job began`)
    const { at: t, told } = await pullSeen(r, w, what, true)
    await told.close()
    if (t !== null || !stickThere()) await replug(r, root)
    const l = [fs.existsSync(stage), fs.existsSync(download), fs.existsSync(pinDir)]
    listing(r, root, `${what}: after the ${t === null ? 'missed beep' : 're-plug'}`)
    reached = t !== null && (l[0]! || (l[1]! && !l[2]!))
    r.note(`${what}: ${t === null ? 'no pull' : `pulled ${t - seenAt} ms after ${name}.new was seen`}; .new ${l[0]}, .download ${l[1]}, the pin folder ${l[2]}: ${reached ? 'the moment is reached' : 'not reached'}`)
    app = (await engineStart(r, root, VB, `m2d6-next-${k}`)).app
    if (!reached) {
      await r.quit(app)
      resetPin(r, root, `${what} not reached`)
      app = (await engineStart(r, root, VB, `m2d6-again-${k}`)).app
      continue
    }
    const until = Date.now() + 60_000
    while ((fs.existsSync(stage) || fs.existsSync(download)) && Date.now() < until) await nap(500)
    const s = await engineState(app)
    r.note(`M2D6: the next start\u{2019}s engine status ${JSON.stringify({ interrupted: s.interrupted, llama: llamaOf(s) ?? null })}`)
    expect([fs.existsSync(stage), fs.existsSync(download), fs.existsSync(pinDir)], 'M2D6: the next start removes .new and .download; no pin folder').toEqual([false, false, false])
    expect([s.interrupted, llamaOf(s)?.relation], 'M2D6: interrupted, and the offer stands again').toEqual([true, 'older'])
    expect(engineFolders(llamaDir(root)), 'M2D6: every engine folder as before the job').toEqual(before)
    await avStop(r, [winDir(root)], 'M2D6: win\\ after the pull')
  }
  if (!reached) stopUnreached(r, `the moment (${name}.new standing at the pull) was not reached in ${TRIES} tries`)
  r.step(3)
  const before = new Map([...engineFolders(llamaDir(root))].filter(([n]) => n !== name))
  await fileInstall(r, app, files)
  app = await fourChecks(r, root, app, before, 'M2D6: the install after the re-plug')
  pinInside(r, root)
  await r.quit(app)
}

/** A PF pull row's root on the pull stick (leg P): part 8's updated root with the model on it (`pfRoot`'s, there on E:). */
async function pfPullRoot(r: Row): Promise<{ root: Root; app: AppRun }> {
  if (!modelHere()) throw new Error(`${r.name} needs ${MODEL_VARIABLE} (a PF row ends on the model\u{2019}s answer)`)
  avStart(r)
  return updatedRoot(r, 'P', { model: true })
}
/**
 * PF-U1 and PF-U2 (draft section 4; T8.8 r1 :151 r1-3, its unplug halves): a pull inside the pin-folder switch
 * (runtime-download.ts:1829-1847). PF-U1, between (c) and (d): a standing complete `win@<P>` (`pfInstall`), its "files
 * damaged" verdict (`pinVerdict`), then the file way repairs it; PF-NEW's hold (share Read on
 * `win@<P>.new\llama-server.exe`, taken at the stage's marker) keeps (d)'s rename in its 12 s of retries
 * (engine-pins.ts:446-460) after (c) removed the standing folder; the pull once no pin folder and only `.new` stands.
 * The next start removes `.new` and `.download` (engine-pins.ts:572-596, `interrupted`), the offer stands again, every
 * other folder as before; the file way installs again. PF-U2, right after (d): a hold (share Read) on a small file the
 * row puts into `win@<P>.download\` once the stage stands (the stage moves each archive out of that folder,
 * runtime-download.ts:2762, so none is left there to hold), taken at the stage's marker, keeps step (4)'s removal of
 * `.download` in its 12 s of retries
 * (engine-pins.ts:413-428; that removal's end is not the job's, runtime-download.ts:1846); the pull once `win@<P>`
 * stands. The next start removes `.download` (not `interrupted`: the pin folder is complete) and the pin folder passes
 * checks 1 to 3 and the app's own check 4. The drive's two definition files are written only by the refresh after a done
 * pin-folder job (runtime-download.ts:1189; drive-definitions.ts:115-135; never the reconcile, reconcile.ts:48): a pull
 * before it leaves them as they stood, which the next start does not change (recorded, then asserted unchanged).
 */
async function pfU(r: Row, which: 'U1' | 'U2'): Promise<void> {
  const ready = await pfPullRoot(r)
  const root = ready.root
  let app = ready.app
  const name = pinName(toPins().pin)
  const pinDir = join(llamaDir(root), name)
  const stage = `${pinDir}.new`
  const download = `${pinDir}.download`
  const files = await planArchives(r, app)
  if (which === 'U1') app = await pfInstall(r, root, app, files, 'PF-U1: the standing pin folder')
  let reached = false
  let stands: Record<string, string> = {}
  let before: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map()
  for (let k = 1; k <= TRIES && !reached; k++) {
    const what = `PF-${which}, the pull ${which === 'U1' ? 'between (c) and (d)' : 'right after (d)'}, try ${k} of ${TRIES}`
    let back = (): void => undefined
    if (which === 'U1') {
      // As PF-HOLD (ii) (fix 6): the model this root carries starts at every unlock, and its healthy start drops the
      // verdict; and LIB stays away until the file way has answered: a whole pin folder is the one the lookup picks, so
      // the engine reads `current` and the file way is not offered (registerEngineIpc.ts fileWayRefusal).
      await runtimeStopped(r, app, `pf-u1-${k}`)
      back = await pinVerdict(r, root, app, `pf-u1-${k}`, true)
    }
    before = new Map([...engineFolders(llamaDir(root))].filter(([n]) => n !== name))
    const held = which === 'U1' ? join(stage, SERVER) : join(download, 'hr-walk-hold.txt')
    let placed = which === 'U1'
    let seenAt: number | null = null
    let over = false
    let off = 0
    let w: Awaited<ReturnType<Row['ownerWindow']>> | null = null
    try {
      await r.holdWhen(held, 'Read', [{ path: join(stage, MARKER) }], testBudgetMs(15 * MIN))
      off = r.logCount(root)
      w = await r.ownerWindow(pullText(what), pullNow())
      const said = await filesJob(r, app, files).finally(back)
      if (said.answer !== 'started') throw new Error(`${what}: the file way did not start: ${JSON.stringify(said)}`)
      void jobEnd(r, app, said.job.jobId, testBudgetMs(15 * MIN)).then(
        () => {
          over = true
        },
        () => {
          over = true
        }
      )
      const until = Date.now() + testBudgetMs(15 * MIN)
      while (seenAt === null && !over && Date.now() < until) {
        const s = fs.existsSync(stage)
        const p = fs.existsSync(pinDir)
        if (!placed && s) {
          fs.writeFileSync(held, 'held by the update walk')
          placed = true
        }
        if (which === 'U1' ? s && !p : p && !s) seenAt = Date.now()
        else await nap(20)
      }
    } catch (err) {
      back()
      await w?.close()
      throw err
    }
    let t: number | null = null
    if (seenAt === null) {
      await w.close()
      r.note(`${what}: the moment never stood (the job ${over ? 'ended first' : 'ran past the bound'}): not reached`)
    } else {
      const pulled = await pullSeen(r, w, what, true)
      t = pulled.at
      await pulled.told.close()
    }
    await releaseHolds(r)
    if (t !== null || !stickThere()) await replug(r, root)
    listing(r, root, `${what}: after the ${t === null ? 'try' : 're-plug'}`)
    const refreshed = r.since(root, off).find((x) => isLine(x, appWriter, 'drive-definitions')) ?? null
    reached = t !== null && seenAt !== null && t - seenAt < 11_000 && (which === 'U1' || refreshed === null)
    r.note(`${what}: ${t === null || seenAt === null ? 'no pull' : `pulled ${t - seenAt} ms after the moment was seen`}; the drive-definitions line ${refreshed === null ? 'not written' : untimed(refreshed)}: ${reached ? 'the moment is reached' : 'not reached'}`)
    if (reached && which === 'U2') {
      stands = definitionsState(root)
      r.note(`PF-U2: at the paths after the re-plug ${JSON.stringify(stands)}`)
      r.run.fact(`part 7 PF-U2: after a pull right after (d) the drive definitions read ${JSON.stringify(stands)}`)
    }
    if (seenAt !== null || t !== null) app = (await engineStart(r, root, VB, `pf-${which.toLowerCase()}-next-${k}`)).app
    if (reached) break
    await r.quit(app)
    resetPin(r, root, `${what} not reached`)
    app = (await engineStart(r, root, VB, `pf-${which.toLowerCase()}-again-${k}`)).app
    if (which === 'U1') app = await pfInstall(r, root, app, files, `PF-U1: the standing pin folder again (try ${k + 1})`)
  }
  if (!reached) stopUnreached(r, `the moment was not reached in ${TRIES} tries`)
  r.step(3)
  const until = Date.now() + 60_000
  while ((fs.existsSync(stage) || fs.existsSync(download)) && Date.now() < until) await nap(500)
  const s = await engineState(app)
  r.note(`PF-${which}: the next start\u{2019}s engine status ${JSON.stringify({ interrupted: s.interrupted, llama: llamaOf(s) ?? null })}`)
  if (which === 'U1') {
    expect([fs.existsSync(stage), fs.existsSync(download), fs.existsSync(pinDir)], 'PF-U1: the next start removes .new and .download; no pin folder').toEqual([false, false, false])
    expect([s.interrupted, llamaOf(s)?.relation], 'PF-U1: interrupted, and the offer stands again').toEqual([true, 'older'])
    expect(engineFolders(llamaDir(root)), 'PF-U1: every other engine folder as before the job').toEqual(before)
    app = await pfInstall(r, root, app, files, 'PF-U1: the re-install')
  } else {
    expect([fs.existsSync(stage), fs.existsSync(download), s.interrupted === true], 'PF-U2: the next start removes .download, not interrupted (the pin folder is complete)').toEqual([false, false, false])
    expect(pinFolderProblems(llamaDir(root), 'win', toPins().pin, before), 'PF-U2: checks 1 to 3').toEqual([])
    await engineOwn(app, toPins().pin, 'PF-U2: check 4 after the pull')
    expect(definitionsState(root), 'PF-U2: the next start changes neither definition file (reconcile.ts:48; no job ran)').toEqual(stands)
    await avStop(r, [winDir(root), pinDir], 'PF-U2: after the pull')
    pinInside(r, root)
  }
  r.step(4)
  await pfEnd(r, root, app)
}

/**
 * PF-U3 (draft section 4; T8.8 r2 :98-99 r2-2, its unplug half; PF-KILL (i)'s means): `DRIVE-NOTICES.md` holds
 * VAP_YAML_REV's bytes (which the refresh replaces) and is held (share Read), so the refresh after the done job
 * (runtime-download.ts:1189; drive-definitions.ts:115-135, its paths in order, DRIVE-NOTICES.md first, each by a
 * retrying rename) is in its rename's retries; the pull once the job reads done (the page polls it every 10 ms). After
 * the re-plug what stands at the two paths and their `.tmp` names is recorded (no `drive-definitions` line: the refresh
 * did not end); the next start changes none of them (the reconcile never writes them, reconcile.ts:48, and no job runs);
 * the pin folder passes checks 1 to 3 and the app's own check 4.
 */
async function pfU3(r: Row): Promise<void> {
  const ready = await pfPullRoot(r)
  const root = ready.root
  let app = ready.app
  const name = pinName(toPins().pin)
  const files = await planArchives(r, app)
  const { older } = noticeBytes()
  const notices = join(root.dir, 'DRIVE-NOTICES.md')
  let reached = false
  for (let k = 1; k <= TRIES && !reached; k++) {
    const what = `PF-U3, the pull in the refresh's retries, try ${k} of ${TRIES}`
    if (k > 1) {
      await r.quit(app)
      resetPin(r, root, `before ${what}`)
      app = (await engineStart(r, root, VB, `pf-u3-${k}`)).app
    }
    const before = new Map([...engineFolders(llamaDir(root))].filter(([n]) => n !== name))
    fs.writeFileSync(notices, older)
    await r.hold(notices, 'Read')
    const off = r.logCount(root)
    const w = await r.ownerWindow(pullText(what), pullNow())
    let job: EngineJob
    try {
      const said = await filesJob(r, app, files)
      if (said.answer !== 'started') throw new Error(`${what}: the file way did not start: ${JSON.stringify(said)}`)
      const end = await page(app).run<string>(`for (;;) { const s = await window.api.getEngineJob(${JSON.stringify(said.job.jobId)}); if (['done', 'failed', 'cancelled'].includes(s.status)) return s.status; await w.sleep(10) }`, testBudgetMs(15 * MIN))
      job = await page(app).eval<EngineJob>(`window.api.getEngineJob(${JSON.stringify(said.job.jobId)})`, 30_000)
      r.note(`${what}: the job ${end}`)
    } catch (err) {
      await w.close()
      throw err
    }
    if (job.status !== 'done') {
      await w.close()
      await releaseHolds(r)
      await avJob(r, job, what)
      expect(job.status, `${what}: the install`).toBe('done')
    }
    const doneAt = Date.now()
    const { at: t, told } = await pullSeen(r, w, what, true)
    await told.close()
    await releaseHolds(r)
    if (t !== null || !stickThere()) await replug(r, root)
    const refreshed = r.since(root, off).find((x) => isLine(x, appWriter, 'drive-definitions')) ?? null
    const stands = definitionsState(root)
    listing(r, root, `${what}: after the ${t === null ? 'missed beep' : 're-plug'}`)
    reached = t !== null && refreshed === null
    r.note(`${what}: ${t === null ? 'no pull' : `pulled ${t - doneAt} ms after done was read`}; the drive-definitions line ${refreshed === null ? 'not written' : untimed(refreshed)}; at the paths ${JSON.stringify(stands)}: ${reached ? 'the moment is reached' : 'not reached'}`)
    app = (await engineStart(r, root, VB, `pf-u3-next-${k}`)).app
    if (!reached) continue
    r.run.fact(`part 7 PF-U3: a pull in the refresh's retries left ${JSON.stringify(stands)}`)
    await engineState(app)
    expect(definitionsState(root), 'PF-U3: the next start changes none of them (reconcile.ts:48; no job ran)').toEqual(stands)
    expect(pinFolderProblems(llamaDir(root), 'win', toPins().pin, before), 'PF-U3: checks 1 to 3').toEqual([])
    await engineOwn(app, toPins().pin, 'PF-U3: check 4 after the pull')
  }
  if (!reached) stopUnreached(r, `the moment was not reached in ${TRIES} tries`)
  r.step(3)
  pinInside(r, root)
  await pfEnd(r, root, app)
}

/**
 * PF-U4 (draft section 4; T8.8 r3 :120-122 r3-P1, its unplug half; PF-KILL (ii)'s means): vB's pin folder installed,
 * then Go back to vAp (EG's way); the later version's `win@<P2>\` (installed), `.new` and `.download` (the walk's
 * copies) beside; vAp's own pin-folder install (its verdict on `win\`, Install the AI engine again, the download of b9849
 * by vAp in a network window, C39) with a hold (share Read) on `win@b9849.new\llama-server.exe` taken at its marker, which
 * keeps (d)'s rename in its 12 s of retries; the pull while `win@b9849.new` stands. vAp's next start: the three later
 * folders byte-identical, its own work folders gone, its engine runs (b9849, to health only).
 */
async function pfU4(r: Row): Promise<void> {
  const ready = await pfPullRoot(r)
  const root = ready.root
  const name = pinName(toPins().pin)
  const files = await planArchives(r, ready.app)
  const vb = await pfInstall(r, root, ready.app, files, 'PF-U4: the later version\u{2019}s pin folder')
  await engineOwn(vb, toPins().pin, 'PF-U4: before Go back')
  await goBackToVap(r, root, vb, engineFolders(llamaDir(root)))
  const p2 = join(llamaDir(root), name)
  fs.cpSync(p2, `${p2}.new`, { recursive: true, errorOnExist: true, force: false })
  fs.mkdirSync(`${p2}.download`)
  fs.copyFileSync(files[0]!, join(`${p2}.download`, basename(files[0]!)), fs.constants.COPYFILE_EXCL)
  const later = new Map([...engineFolders(llamaDir(root))].filter(([n]) => n === name || n === `${name}.new` || n === `${name}.download`))
  const own = pinName(fromPins().pin)
  const ownDir = join(llamaDir(root), own)
  const ownStage = `${ownDir}.new`
  r.step(3)
  let reached = false
  for (let k = 1; k <= TRIES && !reached; k++) {
    const what = `PF-U4, the pull while ${own}.new stands, try ${k} of ${TRIES}`
    const { app: vap } = await engineStart(r, root, VAP, `pf-u4-vap-${k}`)
    await verdict(r, root, vap)
    noteDownload(r, await enginePlan(vap, REINSTALL), fromPins())
    const hold = await r.holdWhen(join(ownStage, SERVER), 'Read', [{ path: join(ownStage, MARKER) }], testBudgetMs(15 * MIN))
    const w = await r.ownerWindow(pullText(what), pullNow())
    let heldAt: number | null = null
    try {
      await netWindow(r, root, vap, `${what}: vAp\u{2019}s own install of ${own}`, async () => {
        const job = started(await jobStart(r, vap, REINSTALL))
        const ended = jobEnd(r, vap, job.jobId, testBudgetMs(15 * MIN)).then(
          () => null,
          () => null
        )
        heldAt = await Promise.race([hold.held, ended])
      })
    } catch (err) {
      await w.close()
      throw err
    }
    let t: number | null = null
    if (heldAt === null) {
      await w.close()
      r.note(`${what}: the hold on ${own}.new was not taken before the job ended: not reached`)
    } else {
      const pulled = await pullSeen(r, w, what, true)
      t = pulled.at
      await pulled.told.close()
    }
    await releaseHolds(r)
    if (t !== null || !stickThere()) await replug(r, root)
    else if (vap.page !== null) await r.quit(vap)
    listing(r, root, `${what}: after the ${t === null ? 'try' : 're-plug'}`)
    const staged = fs.existsSync(ownStage)
    reached = t !== null && heldAt !== null && t - heldAt < 11_000 && staged && !fs.existsSync(ownDir)
    r.note(`${what}: ${t === null || heldAt === null ? 'no pull' : `pulled ${t - heldAt} ms after the hold was taken`}; ${own}.new ${staged ? 'stands' : 'gone'}, ${own} ${fs.existsSync(ownDir) ? 'stands' : 'absent'}: ${reached ? 'the moment is reached' : 'not reached'}`)
    if (!reached) {
      for (const n of [own, `${own}.new`, `${own}.download`]) {
        const dir = join(llamaDir(root), n)
        if (!fs.existsSync(dir)) continue
        checkPlace(dir, 'delete')
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      }
      r.note(`${what}: the walk removed vAp\u{2019}s ${own} and its work folders from its own root`)
      continue
    }
    expect(new Map([...engineFolders(llamaDir(root))].filter(([n]) => later.has(n))), `${what}: the three later folders byte-identical after the pull`).toEqual(later)
  }
  if (!reached) stopUnreached(r, `the moment (${own}.new standing at the pull) was not reached in ${TRIES} tries`)
  r.step(4)
  const { app: next } = await engineStart(r, root, VAP, 'pf-u4-vap-next')
  const until = Date.now() + 60_000
  while ((fs.existsSync(ownStage) || fs.existsSync(join(llamaDir(root), `${own}.download`))) && Date.now() < until) await nap(500)
  const s = await engineState(next)
  r.note(`PF-U4: vAp\u{2019}s next start ${JSON.stringify({ interrupted: s.interrupted, llama: llamaOf(s) ?? null })}`)
  expect([fs.existsSync(ownStage), fs.existsSync(join(llamaDir(root), `${own}.download`))], 'PF-U4: vAp\u{2019}s own work folders gone').toEqual([false, false])
  expect(new Map([...engineFolders(llamaDir(root))].filter(([n]) => later.has(n))), 'PF-U4: the three later folders byte-identical').toEqual(later)
  await oldEngineStarts(r, next)
  const servers = await chatFrom(r, root, 'PF-U4: vAp\u{2019}s engine')
  expect(servers.length > 0 && servers.every((x) => x === 'win' || x === 'win\\cpu' || x === own || x === `${own}\\cpu`), 'PF-U4: vAp\u{2019}s engine runs from its own pin\u{2019}s folders').toBe(true)
  await page(next).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  listing(r, root, 'at the row\u{2019}s end')
  await avStop(r, [winDir(root), p2], 'the row\u{2019}s end')
  pinInside(r, root)
  await appLog(r, next, 'end')
  r.note(`PF-U4: the security program since the row began: ${(await avSeen(r)).state}`)
  await r.quit(next)
  r.step(5)
}

/**
 * D61-11 (T11.3a D-C12, list 1 C-12; Delta-61 row 11): three tries, each one session: the stick pulled about 2 s after the
 * unlock, while the active model starts by itself (registerModelIpc.ts:552-) and its engine's files are checked; what
 * the window shows one minute on is recorded (its words, the runtime's status, the engine's problems, the app's visible
 * windows: a race, so any message is a result); the app closed (forced after 30 s), the stick plugged back in, and a
 * fresh start answers a question (fail: the workspace does not open, or no answer). The flash leads the 2 s by the
 * owner's reaction (1 s for try 1, then the last try's measured one).
 */
async function d61x11(r: Row): Promise<void> {
  avStart(r)
  const made = await engineRoot(r, 'P')
  const root = made.root
  await modelOk(r, made.app, 'D61-11: the active model set')
  await r.quit(made.app)
  r.step(1)
  // Box sittings 3 and 4: the owner's pulls came 2.9 to 4.7 s after the flash.
  let reaction = 4000
  let pulls = 0
  for (let k = 1; k <= TRIES; k++) {
    const what = `D61-11, the pull about 2 s after the unlock, try ${k} of ${TRIES}`
    const cur = await r.bare(root, at(root, exeName(VA)))
    await english(cur)
    const w = await r.ownerWindow(pullText(what), pullNow())
    let unlockAt = 0
    const unlock = (): Promise<string> => {
      unlockAt = Date.now()
      return toShell(r, cur).then(
        () => 'unlocked',
        (err: unknown) => `the unlock did not end: ${String(err).slice(0, 200)}`
      )
    }
    // A hand slower than 2 s sees the flash before the unlock begins, a quicker one after it.
    let unlocked = reaction > 2000 ? null : unlock()
    if (unlocked !== null) await nap(2000 - reaction)
    const flashAt = Date.now()
    const pull = pullSeen(r, w, what, false)
    if (unlocked === null) {
      pull.catch(() => undefined)
      await nap(reaction - 2000)
      unlocked = unlock()
    }
    const { at: t, told } = await pull
    if (t !== null) {
      pulls++
      reaction = t - flashAt
      r.note(`${what}: pulled ${t - unlockAt} ms after the unlock began (the owner\u{2019}s reaction ${reaction} ms)`)
      r.run.fact(`part 7 D61-11 try ${k}: pulled ${t - unlockAt} ms after the unlock began`)
    }
    r.note(`${what}: ${await unlocked}`)
    await nap(60_000)
    const state = await page(cur)
      .run<string>('const s = await window.api.getRuntimeStatus(); return JSON.stringify(s)', 30_000)
      .catch((err: unknown) => `not read (${String(err).slice(0, 200)})`)
    const problems = await problemsOf(cur).catch(() => [])
    const shown = await windowsOf(r.ps, treeOf(cur.stubPid, await processes(r.ps)).map((x) => x.pid))
    const text = await body(cur).catch((err: unknown) => `not read (${String(err).slice(0, 200)})`)
    r.note(`${what}: one minute on: the runtime ${state.slice(0, 400)}; the engine\u{2019}s problems ${JSON.stringify(problems)}; visible windows ${shown.filter((x) => x.visible).map((x) => `${x.cls} "${x.title}"`).join(', ') || 'none'}; the window reads: ${bodyNote(text)}`)
    await appLog(r, cur, `try${k}-pulled`).catch(() => [])
    await told.close()
    // With the stick out a process of it may read no path, which the kill rules refuse: `replug` ends what is left.
    await r.quit(cur, 'close', 30_000).catch((err: unknown) => {
      if (t === null) throw err
      r.note(`${what}: the quit with the stick out: ${String(err).slice(0, 300)}`)
    })
    if (t !== null || !stickThere()) await replug(r, root)
    const next = await engineApp(r, root, `d61-11-next-${k}`)
    await modelOk(r, next.app, `D61-11 try ${k}: the start after the re-plug`)
    await r.quit(next.app)
    r.step(k + 1)
  }
  if (pulls === 0) stopUnreached(r, `the pull beep was missed in ${TRIES} tries`)
}

/**
 * D61-12 (T11.3a D-C13, list 1 C-13; Delta-61 row 12): with the model answering, the runtime stopped, the stick pulled
 * and plugged back in after 10 s with the app open (`replugOpen`); Use this model again in the same session (recorded:
 * the app does not check the files again until its next start) and a question (recorded: a message is a result); then
 * the app closed and a fresh start's row end (a model answer).
 */
async function d61x12(r: Row): Promise<void> {
  avStart(r)
  const { root, app } = await engineRoot(r, 'P')
  await modelOk(r, app, 'D61-12: the model answering before the pull')
  await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  r.step(1)
  let pulled = false
  for (let k = 1; k <= TRIES && !pulled; k++) {
    const what = `D61-12, the pull with the app open, try ${k} of ${TRIES}`
    const w = await r.ownerWindow(pullText(what), pullNow())
    const { at: t, told } = await pullSeen(r, w, what, false)
    pulled = t !== null
    if (pulled) await nap(10_000)
    await told.close()
    if (pulled || !stickThere()) await replugOpen(r, root)
  }
  if (!pulled) stopUnreached(r, `the pull beep was missed in ${TRIES} tries`)
  r.step(2)
  const s = await modelRun(r, app, 'D61-12: Use this model again in the same session').catch((err: unknown) => `refused: ${String(err).slice(0, 300)}`)
  const answer = await page(app)
    .run<string>("const c = await window.api.createConversation({ mode: 'chat' }); const m = await window.api.sendChatMessage(c.id, 'In one short sentence: what is a portable drive?'); return String(m.content || '')", testBudgetMs(10 * MIN))
    .catch((err: unknown) => `NO ANSWER: ${String(err).slice(0, 300)}`)
  r.note(`D61-12: after the re-plug in the same session: the model ${typeof s === 'string' ? s : JSON.stringify(s)}; the question: ${JSON.stringify(answer.slice(0, 200))}; the window reads: ${bodyNote(await body(app))}`)
  r.run.fact(`part 7 D61-12: the same session after the re-plug: ${typeof s === 'string' ? s.slice(0, 120) : s.running && s.healthy ? 'the model runs' : 'the model does not run'}; ${answer.startsWith('NO ANSWER') ? 'no answer' : 'an answer'}`)
  await appLog(r, app, 'after-replug')
  await r.quit(app, 'close', 30_000)
  r.step(3)
  const next = await engineApp(r, root, 'd61-12-next')
  await rowEnd(r, root, next.app)
  await r.quit(next.app)
}

/** The fat-lock probe's lines that pass (the kit's fat-lock-probe.cmd:20-35; list 2 B-6 to B-8). */
const PROBE_PASS = ['while held: LOCKFAIL - excluded, as on NTFS', 'holder ended by its process id: 1', 'after taskkill /T /F: ACQUIRED - no stale lock', 'rename while held: FAILED - sharing violation, as on NTFS', 'rename after close: SUCCEEDED', 'move: OK'] as const
/** The kit's probe (FAT_PROBE_VARIABLE, checked by `fatProbe` right before the start) on `dir`, a new folder under a
 *  row's root; its result.txt read and saved, each of PROBE_PASS among its lines and its last line "done.". */
async function runProbe(r: Row, dir: string, what: string, again = true): Promise<void> {
  const probe = fatProbe(process.env[FAT_PROBE_VARIABLE] ?? '')
  const child = spawn(join(SYSTEM32_DIR, 'cmd.exe'), ['/d', '/c', `""${probe}" "${dir}""`], { cwd: dir, env: walk.appEnv(), stdio: 'ignore', windowsVerbatimArguments: true, windowsHide: true })
  const pid = child.pid ?? -1
  walk.spawned.set(pid, child)
  const t0 = Date.now()
  const code = await new Promise<number | null>((done) => {
    const timer = setTimeout(() => done(-1), 3 * MIN)
    child.once('exit', (c) => {
      clearTimeout(timer)
      done(c)
    })
  })
  if (code === -1 && pid > 0) await r.kill(pid, `${what}: the probe did not end within 3 min`)
  const out = fs.existsSync(join(dir, 'result.txt')) ? fs.readFileSync(join(dir, 'result.txt'), 'latin1') : ''
  const said = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '')
  evidence(r, `fat-lock-probe-${r.name}`, said)
  r.note(`${what}: the probe ended ${String(code)} after ${Date.now() - t0} ms: ${said.join(' / ') || 'no result.txt'}`)
  // The probe leaves its reader about 1 s to start before the second rename (fat-lock-probe.cmd:27-31), and its bytes
  // are pinned: a slow PowerShell start alone is asked once more, in a new folder.
  const missing = PROBE_PASS.filter((l) => !said.includes(l))
  if (again && missing.length === 1 && missing[0] === 'rename after close: SUCCEEDED') {
    r.note(`${what}: only the rename after the close failed (the reader may have started late): the probe runs once more`)
    fs.mkdirSync(`${dir}-2`)
    return runProbe(r, `${dir}-2`, `${what}, again`, false)
  }
  for (const l of PROBE_PASS) expect(said, `${what}: the probe says ${l}`).toContain(l)
  expect(said.at(-1)?.startsWith('done.'), `${what}: the probe ran to its end`).toBe(true)
}
/** A volume's file system name as Windows reads it (DriveInfo.DriveFormat), or '' when not read. */
async function driveFormat(r: Row, letter: string): Promise<string> {
  return (await r.ps.run(`[string]([System.IO.DriveInfo]::new('${letter}').DriveFormat)`, 60_000).catch(() => '')).trim()
}
/** B-13's and B-14's read of the probe's lock: `cmd` takes `lock` as the apply does (a redirection handle on 9);
 *  ACQUIRED or LOCKFAIL (fat-lock-probe.cmd:36's line). */
function lockTry(r: Row, lock: string, what: string): string {
  const said = spawnSync(join(SYSTEM32_DIR, 'cmd.exe'), ['/d', '/s', '/c', `"2>nul (9>>"${lock}" (call )) && echo ACQUIRED || echo LOCKFAIL"`], { encoding: 'latin1', windowsVerbatimArguments: true, windowsHide: true, timeout: 30_000 })
  const out = String(said.stdout ?? '').trim()
  r.note(`${what}: the lock reads ${out || `nothing (exit ${String(said.status)})`}`)
  return out
}

/**
 * FL-U (T11.3a M-B5, list 2 B-13 and B-14; B-8 on the real stick): the kit's fat-lock-probe.cmd on the pull stick (its
 * file system recorded): its reads (the lock held excludes, the holder ended by its id leaves no stale lock, a held file's
 * rename refused, a move), then its holder.cmd started alone (unchanged since the probe wrote it) and the stick pulled
 * within the holder's 20 s; after the re-plug the lock can be taken: ACQUIRED, no stale lock after the unplug (read again
 * once after 30 s).
 */
async function flU(r: Row): Promise<void> {
  avStart(r)
  if ((process.env[FAT_PROBE_VARIABLE] ?? '') === '') stopUnreached(r, `${FAT_PROBE_VARIABLE} is unset: the kit\u{2019}s fat-lock-probe.cmd is not named`)
  fatProbe(process.env[FAT_PROBE_VARIABLE]!)
  const root = r.root('P', { exe: 'none' })
  const format = await driveFormat(r, pullLetter())
  r.note(`FL-U: the pull stick\u{2019}s file system: ${format || 'not read'}`)
  r.run.fact(`part 7 FL-U: the pull stick ${pullLetter()}: reads ${format || 'no file system'}`)
  const dir = at(root, 'fl-probe')
  fs.mkdirSync(dir)
  await runProbe(r, dir, `FL-U B-8 (${format || '?'})`)
  r.step(1)
  const holder = join(dir, 'holder.cmd')
  const holderText = fs.readFileSync(holder, 'latin1')
  const lock = join(dir, 'updates', 'applying', 'apply.lock')
  let reached = false
  for (let k = 1; k <= TRIES && !reached; k++) {
    const what = `FL-U, the pull while the probe's holder holds the lock, try ${k} of ${TRIES}`
    const w = await r.ownerWindow(pullText(what), pullNow())
    let child: ReturnType<typeof spawn>
    let started = 0
    try {
      scriptChecked(holder, holderText)
      started = Date.now()
      child = spawn(join(SYSTEM32_DIR, 'cmd.exe'), ['/d', '/c', `""${holder}""`], { cwd: dir, env: walk.appEnv(), stdio: 'ignore', windowsVerbatimArguments: true, windowsHide: true })
      if (child.pid !== undefined) walk.spawned.set(child.pid, child)
      await nap(3000)
      expect(lockTry(r, lock, `${what}: while held`), 'B-13: the lock excludes while the holder holds it').toBe('LOCKFAIL')
    } catch (err) {
      await w.close()
      throw err
    }
    const { at: t, told } = await pullSeen(r, w, what, false)
    const holding = child.exitCode === null
    await told.close()
    if (child.pid !== undefined && child.exitCode === null) await r.kill(child.pid, `${what}: the holder after the pull`)
    if (t !== null || !stickThere()) await replug(r, root)
    reached = t !== null && t - started < 19_000 && holding
    r.note(`${what}: ${t === null ? 'no pull' : `pulled ${t - started} ms after the holder started`}; the holder ${holding ? 'still held' : 'had ended'}: ${reached ? 'the moment is reached' : 'not reached'}`)
    if (!reached) continue
    let after = lockTry(r, lock, `${what}: after the re-plug`)
    if (after !== 'ACQUIRED') {
      await nap(30_000)
      after = lockTry(r, lock, `${what}: 30 s later`)
    }
    r.run.fact(`part 7 FL-U (${format || '?'}): after the unplug the lock reads ${after}`)
    expect(after, 'B-14: no stale lock after the unplug').toBe('ACQUIRED')
  }
  if (!reached) stopUnreached(r, `the moment (the holder holding at the pull) was not reached in ${TRIES} tries`)
  r.step(2)
}

/** VF's virtual disk's volume label (prompt 1's format). */
const VF_LABEL = 'HRWALKVF'
/**
 * VF (T11.3a M-B1: list 2 B-1, B-4 to B-7, B-17 and B-18; M-B3: B-11; M-B4: B-12, Delta-61 row 5): a FAT32 virtual disk
 * of 8 GB through R7-W's DiskPart means (two admin prompts: made and attached; detached), its label read before the first
 * write (T11.R S3-9), its file system FAT32; the kit's probe there; an update imported onto it (the prepared update
 * stands); RM-1a's kill while tar writes `win.new` there (`momentRow`, the model fitting FAT32's 4 GB); the disk
 * detached and its file removed, its letter gone. M-B2's Norton half (B-9, scripts/release/run-hold.ps1) is not built:
 * run-hold refuses while any HilbertRaum process runs (lib.ps1 Wait-NoApp), and the walk's decoy HilbertRaum.exe runs
 * the whole part (a ruling is asked).
 */
async function vf(r: Row): Promise<void> {
  avStart(r)
  if ((process.env[FAT_PROBE_VARIABLE] ?? '') === '') stopUnreached(r, `${FAT_PROBE_VARIABLE} is unset: the kit\u{2019}s fat-lock-probe.cmd is not named`)
  fatProbe(process.env[FAT_PROBE_VARIABLE]!)
  const model = await modelSource(r)
  if (model.size >= 4 * 1024 ** 3) stopUnreached(r, `the model (${model.size} bytes) does not fit FAT32`)
  const folder = process.env[VHD_VARIABLE] ?? ''
  vhdParent(folder)
  const letter = folder[0]!.toUpperCase()
  const v = vhdSteps(r, 'VF', 2, 'vf', 'vf.vhdx')
  await vhdFresh(r, v, letter, 2)
  r.note(`VF B-1: the security program now: ${await securityState(r.ps, r.started)}`)
  let attached = false
  let bodyError: unknown = null
  try {
    await v.admin(1, [`create vdisk file="${v.vhd}" maximum=8192 type=expandable`, v.select, 'attach vdisk', 'create partition primary', `format fs=fat32 quick label=${VF_LABEL}`, `assign letter=${letter}`], 'make a FAT32 disk and attach it', () => fs.existsSync(`${letter}:\\`))
    attached = true
    await vhdLabel(r, letter, VF_LABEL)
    const format = await driveFormat(r, letter)
    r.note(`VF B-5: ${letter}: reads ${format || 'no file system'}`)
    expect(format, 'VF B-5: the disk is FAT32').toBe('FAT32')
    r.step(1)
    const probeRoot = r.root('V', { exe: 'none', suffix: '-probe' })
    const dir = at(probeRoot, 'fl-probe')
    fs.mkdirSync(dir)
    await runProbe(r, dir, 'VF B-6/B-7 (FAT32)')
    r.note('VF B-9: run-hold.ps1 NOT WALKED (it refuses while the walk\u{2019}s decoy HilbertRaum.exe runs; a ruling is asked)')
    r.step(2)
    // Its own name: `momentRow` below makes the row's plain root on this disk.
    const root = r.root('V', { suffix: '-import' })
    const va = await vaReady(r, root, 'shell', { doc: false })
    await page(va).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    // B-11: importUpdate throws unless the import ends idle with vB staged and the drive prepared (STAGED_POLL).
    await importUpdate(r, root, va, 'U-B')
    r.note('VF B-11: the prepared update stands on FAT32')
    await r.quit(va)
    r.step(3)
    await momentRow(r, 'V', ['1a'], 'kill')
    r.step(4)
  } catch (err) {
    bodyError = err
    throw err
  } finally {
    await vhdUndo(r, v, 2, attached, bodyError)
    r.note(`VF B-18: after the detach ${letter}: ${fs.existsSync(`${letter}:\\`) ? 'STILL THERE' : 'is gone'}, the disk file ${fs.existsSync(v.vhd) ? 'STILL THERE' : 'removed'}`)
  }
}

/** RO's virtual disk's volume label (prompt 1's format). */
const RO_LABEL = 'HRWALKRO'
/**
 * RO (T11.3a M-C, list 2 Part C 1.1 to 4.11, on a virtual disk as rulings 3 K-O2 rules): an exFAT virtual disk through
 * R7-W's DiskPart means, attached read-only three times and writable in between (eight admin prompts). S0 (read-only):
 * the start, the workspace not opened (`protectedWorkspace`), the import refused with the read-only text, /check reports
 * and ends. S2: the update imported (writable); read-only, Restart and update refused. S4: the apply parked at its wait
 * (writable; K1's means) and ended by its id, `applying\` left with vA alone at the top; read-only, three start files
 * each print the fall-through's two lines (Start HilbertRaum.cmd:57-65: no launch marker can be made) and open vA,
 * Continue refused, /check without the fall-through; writable again, the start file finishes the update (T, CONF), and
 * vB lists the document and says it was updated. The disk is detached and its file removed at the end.
 */
async function ro(r: Row): Promise<void> {
  avStart(r)
  const folder = process.env[VHD_VARIABLE] ?? ''
  vhdParent(folder)
  const letter = folder[0]!.toUpperCase()
  const v = vhdSteps(r, 'RO', 8, 'ro', 'ro.vhdx')
  const readOnlyLines = [v.select, 'detach vdisk', 'attach vdisk readonly', 'select partition 1', `assign letter=${letter} noerr`]
  const writableLines = [v.select, 'detach vdisk', 'attach vdisk', 'select partition 1', `assign letter=${letter} noerr`]
  await vhdFresh(r, v, letter, 8)
  let attached = false
  let bodyError: unknown = null
  try {
    await v.admin(1, [`create vdisk file="${v.vhd}" maximum=8192 type=expandable`, v.select, 'attach vdisk', 'create partition primary', `format fs=exfat quick label=${RO_LABEL}`, `assign letter=${letter}`], 'make and attach the disk', () => fs.existsSync(`${letter}:\\`))
    attached = true
    await vhdLabel(r, letter, RO_LABEL)
    const root = r.root('V')
    // Nothing of the row runs when a prompt detaches the disk under it (T11.R S2-8, as R7-W).
    const attach = async (n: number, readOnly: boolean, what: string): Promise<void> => {
      for (const p of await r.rowProcesses()) await r.kill(p.pid, `RO: before prompt ${n}`)
      await v.admin(n, readOnly ? readOnlyLines : writableLines, what, () => fs.existsSync(root.dir) && writableRoot(root) !== readOnly)
      if (root.letter !== null) checkSubst(root.letter, root.dir)
    }
    const va = await vaReady(r, root, 'shell')
    await r.quit(va)
    r.step(1)
    // S0 (3.1 to 3.4).
    await attach(2, true, 'S0: attach it read-only')
    const s0 = await settled(r.bare(root, at(root, exeName(VA))))
    if (!s0.ok) throw new Error(`RO S0: the start on the read-only disk showed no window: ${String(s0.error).slice(0, 300)}`)
    await english(s0.value)
    const state = await page(s0.value).eval<WorkspaceStateInfo>('window.api.getWorkspaceState()', 30_000)
    await protectedWorkspace(r, s0.value, 'RO S0')
    if (state.state === 'start_failed') r.note('RO S0 3.3: the start failed, so no gate sheet: the import is not offered')
    else await refusedHere(r, s0.value, L.importButton, 'RO S0 3.3: the import', L.gateUpdates)
    await r.quit(s0.value)
    await launcherCheck(r, root, 'S0')
    r.step(2)
    // S2 (4.2 to 4.4).
    await attach(3, false, 'S2: attach it writable')
    const va2 = await vaReady(r, root, 'shell', { doc: false })
    await page(va2).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    await importUpdate(r, root, va2, 'U-B')
    await r.quit(va2)
    await attach(4, true, 'S2: attach it read-only')
    const s2 = await r.bare(root, at(root, exeName(VA)))
    await english(s2)
    await refusedHere(r, s2, L.restart, 'RO S2 4.4: Restart and update', L.gateUpdates)
    await r.quit(s2)
    r.step(3)
    // S4 (4.6): the apply parked at its wait and ended by its id.
    await attach(5, false, 'S4: attach it writable')
    const va4 = await vaReady(r, root, 'shell', { doc: false })
    await page(va4).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    const hold = await r.hold(at(root, exeName(VA)), 'Read')
    const p = await pressRestart(r, root, va4, 'U-B')
    assertH(r, p)
    const cmd = await applyCmd(r)
    expect(checkJ1(p.f, lines(r, p)), 'RO S4: J1').toEqual([])
    await endApply(r, cmd, 'RO S4: the park in the wait')
    await hold.release()
    // The applying\ watch ends with the park: the disk is detached under it below (T and CONF read the root).
    p.stop()
    const names = applyingNames(root)
    r.note(`RO S4 4.6: applying\\ ${namesNote(names)} at the park`)
    expect(['apply.cmd', 'handoff.txt', 'started'].filter((n) => !(names ?? []).includes(n)), 'RO S4: applying\\ holds the hand-off\u{2019}s files').toEqual([])
    expect([applyingNames(root) !== null, rootApps(root)], 'RO S4: applying\\ stays, vA alone at the top').toEqual([true, [exeName(VA)]])
    r.step(4)
    // 4.8 to 4.10: read-only.
    await attach(6, true, 'S4: attach it read-only')
    for (const n of [1, 2, 3]) {
      const sf = await startFileOut(r, root, '', 120_000)
      for (const l of FALLTHROUGH) expect(sf.out, `RO S4 start ${n}: the start file says: ${l}`).toContain(l)
      const app = await r.appFrom(root, exeName(VA), sf.at, 'SF', testBudgetMs(3 * MIN))
      await r.quit(app)
      if (n === 1) {
        const back = await r.bare(root, at(root, exeName(VA)))
        await english(back)
        await refusedHere(r, back, L.continueUpdate, 'RO S4 4.8b: Continue the update', L.gateUpdates)
        await r.quit(back)
      }
    }
    expect(applyingNames(root), 'RO S4: applying\\ as the park left it').toEqual(names)
    await launcherCheck(r, root, 'S4')
    r.step(5)
    // 4.11: writable, the start file finishes the update.
    await attach(7, false, 'S4: attach it writable')
    const t7 = Date.now()
    await r.startFile(root)
    const ap = await r.appFrom(root, exeName(VB), t7, 'AP')
    const until = Date.now() + 6 * MIN
    while (fs.existsSync(at(root, 'updates', 'applying')) && Date.now() < until) await nap(200)
    expect(checkT(p.f, lines(r, p)), 'RO S4 4.11: T after the start file').toEqual([])
    // CONF's files and log lines only: the start file's app has no DevTools page, so nothing can read its
    // `status.drive.updated` (T11.6 fix 6c), and a later start reads it null (K5 read 7).
    await confirmed(r, p, ap)
    await r.quit(ap)
    const vb = await r.bare(root, at(root, exeName(VB)))
    await english(vb)
    await toShell(r, vb)
    expect(await docListed(vb), 'RO S4 4.11: the document is listed').toBe(true)
    await r.quit(vb)
    r.step(6)
  } catch (err) {
    bodyError = err
    throw err
  } finally {
    await vhdUndo(r, v, 8, attached, bodyError)
  }
}

describe.runIf(part('6'))('update walk part 6: the engine rows on the USB 3 stick (Windows only)', () => {
  const track = finalTeardown('6')
  partHooks('6')

  it('G0: the guards and the host facts', track('G0', g0), testBudgetMs(5 * MIN))
  it('RM-1a: a kill while tar writes win.new (the true update first, with the older engine)', track('RM-1a', (r) => momentRow(r, 'TE', ['1a'], 'kill')), testBudgetMs(45 * MIN))
  it('RM-1b: a kill after the staged marker, before the first rename', track('RM-1b', (r) => momentRow(r, 'TE', ['1b'], 'kill')), testBudgetMs(45 * MIN))
  it('RM-1c: a kill between the renames', track('RM-1c', (r) => momentRow(r, 'TE', ['1c'], 'kill')), testBudgetMs(45 * MIN))
  it('RM-1d: a kill during the cpu\\ carry and during win.old\u{2019}s delete', track('RM-1d', (r) => momentRow(r, 'TE', ['1d-carry', '1d-old'], 'kill')), testBudgetMs(75 * MIN))
  it('R1: a kill during the next start\u{2019}s recovery', track('R1', r1), testBudgetMs(40 * MIN))
  it('D-1: a kill while the archive downloads', track('D-1', (r) => momentRow(r, 'TE', ['download'], 'kill')), testBudgetMs(40 * MIN))
  it('R6: the stick nearly full, below and just above the job\u{2019}s figure', track('R6', r6), testBudgetMs(75 * MIN))
  it('RM-2a: a fresh file held in win.new during the stage', track('RM-2a', rm2a), testBudgetMs(25 * MIN))
  it('RM-2b: a hold in win\\ past the renames\u{2019} retries', track('RM-2b', rm2b), testBudgetMs(25 * MIN))
  it('RM-2c: a hold at the start\u{2019}s rename after RM-1c\u{2019}s layout', track('RM-2c', rm2c), testBudgetMs(30 * MIN))
  it('RM-2d: the marker held at a start beside a whole win.old', track('RM-2d', rm2d), testBudgetMs(25 * MIN))
  it('RM-2e: a quarantined library, Install the AI engine again', track('RM-2e', rm2e), testBudgetMs(25 * MIN))
  it('RM-3a: a server of an earlier session in win.old, a job', track('RM-3a', rm3a), testBudgetMs(30 * MIN))
  it('RM-3b: a server of an earlier session in win.old, a start', track('RM-3b', rm3b), testBudgetMs(30 * MIN))
  it('R4: the running model refuses the job; a server its killed app left', track('R4', r4), testBudgetMs(40 * MIN))
  it('D61-1: a DLL held at the first hash, then Check again', track('D61-1', d61x1), testBudgetMs(30 * MIN))
  it('D61-2: a lasting hold across two starts', track('D61-2', d61x2), testBudgetMs(30 * MIN))
  it('D61-3: a library quarantined and restored, Check again', track('D61-3', d61x3), testBudgetMs(25 * MIN))
  it('D61-4: the markers held at a model start', track('D61-4', d61x4), testBudgetMs(25 * MIN))
  it('D61-16: the kiwix-tools and whisper.cpp copies on the USB 3 stick', track('D61-16', (r) => d61x16(r, 'TE')), testBudgetMs(60 * MIN))
  it('D61-9: no name-refused fault, and an engine start from the loopback root', track('D61-9', d61x9), testBudgetMs(40 * MIN))
  // P11b T11.6 round 4b-1 (draft §4): the pin folder `win@<P>` that vB's jobs write after an update (part 8's root).
  it('PF-HOLD: a standing win@<P> held at the switch (a server from it, a held DLL); an older pin folder held at the prune', track('PF-HOLD', pfHold), testBudgetMs(80 * MIN))
  it('PF-NEW: a hold on win@<P>.new at the rename, let go within its retries and kept past them', track('PF-NEW', pfNew), testBudgetMs(60 * MIN))
  it('PF-NOTICE: DRIVE-NOTICES.md held, read-only and free at the install\u{2019}s end', track('PF-NOTICE', pfNotice), testBudgetMs(60 * MIN))
  it('PF-KILL: a kill right after done; vAp\u{2019}s own pin-folder install killed after Go back', track('PF-KILL', pfKill), testBudgetMs(90 * MIN))
  it('PF-AV: an antivirus\u{2019} stand-ins on a new pin folder (a library away, a hold, a copy removed)', track('PF-AV', pfAv), testBudgetMs(150 * MIN))
  it('PF-CASE: the pin folder renamed Win@<P>', track('PF-CASE', pfCase), testBudgetMs(40 * MIN))
  it('R3: what the security program showed during the engine rows (observation)', track('R3', r3), testBudgetMs(5 * MIN))
})

describe.runIf(part('7'))('update walk part 7: the pulls, the re-plugs and the write protection, with the owner (Windows only)', () => {
  const track = finalTeardown('7')
  partHooks('7')

  it('G0: the guards, the pull stick and the host facts', track('G0', g0), testBudgetMs(5 * MIN))
  // The budgets of the rows with a re-plug hold one REPLUG_MS wait beyond their measured time (T11.R S2-4).
  it('RM-1e: pulls at the moments of RM-1a to RM-1d', track('RM-1e', (r) => momentRow(r, 'P', ['1a', '1b', '1c', '1d-carry', '1d-old'], 'pull')), testBudgetMs(180 * MIN))
  it(
    'R2: the quick-removal policy, and a pull 1 s after the job is done',
    track('R2', async (r) => {
      await removalPolicy(r, 'R2')
      await momentRow(r, 'P', ['done'], 'pull', { stopOnMiss: true })
    }),
    testBudgetMs(80 * MIN)
  )
  it('D61-14: unlock to the first answer, cold after a re-plug, three times', track('D61-14', d61x14), testBudgetMs(80 * MIN))
  it('D61-15: the same with the network off', track('D61-15', d61x15), testBudgetMs(90 * MIN))
  it('R8: two whole leftovers beside an incomplete install folder on the stick', track('R8', r8), testBudgetMs(40 * MIN))
  it('D61-16: the kiwix-tools and whisper.cpp copies on the pull stick', track('D61-16', (r) => d61x16(r, 'P')), testBudgetMs(60 * MIN))
  // P11b T11.6 round 4b-2 (draft §4 "Box, part 7"; ledger Δ-145): spike 5's pulls, the pin folder's pulls, D61-11/12, the
  // probe on the stick, and two virtual disks (FAT32; exFAT attached read-only). Each budget: up to three tries and one
  // REPLUG_MS wait beyond the measured time.
  it('S5-P2: a pull with the apply parked after the out-move (J3); the start file resumes it', track('S5-P2', s5p2), testBudgetMs(50 * MIN))
  it('S5-P3: a pull right after the update; vB starts, confirms and lists the document', track('S5-P3', s5p3), testBudgetMs(70 * MIN))
  it('S5-E1: a pull 1 s after the restart\u{2019}s confirm (vAp to vB); the next start opens one app', track('S5-E1', (r) => s5e(r, 1)), testBudgetMs(70 * MIN))
  it('S5-E2: a pull 3 s after the restart\u{2019}s confirm', track('S5-E2', (r) => s5e(r, 2)), testBudgetMs(70 * MIN))
  it('S5-E3: a pull 6 s after the restart\u{2019}s confirm', track('S5-E3', (r) => s5e(r, 3)), testBudgetMs(70 * MIN))
  it('S5-E4: a pull at vB\u{2019}s new window', track('S5-E4', (r) => s5e(r, 4)), testBudgetMs(70 * MIN))
  it('S5-E5: a pull 60 s after vB\u{2019}s window', track('S5-E5', (r) => s5e(r, 5)), testBudgetMs(75 * MIN))
  it('M2D6: a pull while win@<P>.new stands; the next start removes it, the file way installs', track('M2D6', m2d6), testBudgetMs(80 * MIN))
  it('PF-U1: a pull between the switch\u{2019}s (c) and (d)', track('PF-U1', (r) => pfU(r, 'U1')), testBudgetMs(110 * MIN))
  it('PF-U2: a pull right after the switch\u{2019}s (d)', track('PF-U2', (r) => pfU(r, 'U2')), testBudgetMs(100 * MIN))
  it('PF-U3: a pull in the drive definitions\u{2019} refresh (DRIVE-NOTICES.md held)', track('PF-U3', pfU3), testBudgetMs(90 * MIN))
  it('PF-U4: a pull in vAp\u{2019}s own pin-folder install after Go back', track('PF-U4', pfU4), testBudgetMs(110 * MIN))
  it('D61-11: a pull about 2 s after the unlock, three tries', track('D61-11', d61x11), testBudgetMs(80 * MIN))
  it('D61-12: a pull and re-plug with the app open; the model again in the same session', track('D61-12', d61x12), testBudgetMs(55 * MIN))
  it('FL-U: the kit\u{2019}s fat-lock probe on the stick; a pull while its holder holds the lock', track('FL-U', flU), testBudgetMs(50 * MIN))
  it('VF: a FAT32 virtual disk: the probe, an import, a kill while tar writes (two admin prompts)', track('VF', vf), testBudgetMs(80 * MIN))
  it('RO: a read-only virtual disk at S0, S2 and S4 (eight admin prompts)', track('RO', ro), testBudgetMs(100 * MIN))
  it('R7-W: write protection after RM-1c\u{2019}s layout on a virtual disk (four admin prompts)', track('R7-W', r7w), testBudgetMs(75 * MIN))
  it('Q14: the owner\u{2019}s PC D stick started once on this box', track('Q14', q14), testBudgetMs(45 * MIN))
})

// ---------------------------------------------------------------------------------------------------------------------
// Part 8 (P11b T11.6; design.md §2 and §3 as ruled: rulings-design-1 and -3, the owner's C39 and C41): the engines after
// an update. vAp (0.1.65-e2e, which bundles b9849's pins) runs on a root whose `runtime\llama.cpp\win` holds b9849; U-B
// updates it to vB (b12110's pins); vB's engine job then writes the pin folder `win@b12110` (record §6.6) and never
// `win\`. The engine archives come only from github.com/ggml-org/llama.cpp's pinned releases (C39, C41): the app's own
// download (vAp's b9849 on a runner, ED) or the walk's fetch into `<run>\engine-files\` for the file way
// (`fetchEngineArchives`), each logged with its host, size and sha256; every file-way job runs with the app's network
// switch off. A row ends at rulings 3's four checks (`fourChecks`); "a model answers" only where
// HILBERTRAUM_UPDATE_WALK_MODEL is set (the box: EP, and EG's older engine to health); no runner fetches a model.

/** One request: the chat engine's family only (C39/C41: whisper.cpp is never fetched here). */
const LLAMA = { families: ['llama_cpp'] } as const
/** The llama.cpp pin and its archives for `os` that the runtime-sources.yaml in `manifests` names (the app's validator). */
interface Pins {
  pin: string
  builds: Array<{ backend: string; url: string; sha256: string; sizeBytes: number | null }>
}
function pinsOf(manifests: string, os: RuntimeOs): Pins {
  const read = validateRuntimeSources(parseYaml(fs.readFileSync(join(manifests, 'runtime-sources.yaml'), 'utf8')))
  if (!read.ok || read.sources === undefined) throw new Error(`${redact(manifests)}: no runtime-sources.yaml the app reads`)
  return { pin: read.sources.version, builds: read.sources.builds.filter((b) => b.os === os).map((b) => ({ backend: b.backend, url: b.url, sha256: b.sha256, sizeBytes: b.sizeBytes ?? null })) }
}
/** vB's pins (this checkout's yaml) and vAp's (VAP_YAML_REV's), on Windows. */
const toPins = (): Pins => pinsOf(walk.manifest.manifests, 'win')
const fromPins = (): Pins => pinsOf(walk.manifest.manifestsAp, 'win')
const pinName = (pin: string, os = 'win'): string => `${os}@${pin}`
const llamaOf = (s: EngineState): NonNullable<EngineState['engineVersions']>[number] | undefined => s.engineVersions?.find((f) => f.family === 'llama_cpp')
/** "A model answers" is the box's (rulings 3 fact 1): only where the model file is named. */
const modelHere = (): boolean => (process.env[MODEL_VARIABLE] ?? '') !== ''
/** The engine folder's system name of a row (record §6.6: `<os>` and `<os>@<pin>`): `win` on Windows, `mac` or `linux`
 *  on a bash job (round 4: ED and EF walk there too). */
const engineOsOf = (r: Row | bash.BashRow): RuntimeOs => (r instanceof bash.BashRow ? (r.os === 'darwin' ? 'mac' : 'linux') : 'win')
/** vB's pins and vAp's for the row's system. */
const pinsTo = (r: Row | bash.BashRow): Pins => (r instanceof bash.BashRow ? pinsOf(bwalk.manifest().manifests, engineOsOf(r)) : toPins())
const pinsFrom = (r: Row | bash.BashRow): Pins => (r instanceof bash.BashRow ? pinsOf(bwalk.manifest().manifestsAp, engineOsOf(r)) : fromPins())

/** The plan's llama.cpp archives (`engine:plan`), each logged as the download it is (C39/C41: its host, size and the
 *  sha256 the app checks it against); anything but github.com, a family but llama.cpp or an archive the yaml does not pin
 *  fails. Answers the plan's bytes. */
function noteDownload(r: Row | bash.BashRow, plan: EnginePreview, pins: Pins): number {
  expect(plan.items.map((i) => i.family).filter((f) => f !== 'llama_cpp'), 'C39/C41: the chat engine only').toEqual([])
  let bytes = 0
  for (const i of plan.items) {
    const pinned = pins.builds.find((b) => b.url === i.url)
    r.note(`engine download (C39/C41): ${i.url} from ${new URL(i.url).host}, ${String(i.sizeBytes)} bytes, sha256 ${pinned?.sha256 ?? 'NOT PINNED'} (the app checks it)`)
    expect(pinned, `${i.url} is an archive the yaml pins`).toBeDefined()
    expect(new URL(i.url).host, 'C39/C41: github.com only').toBe('github.com')
    bytes += i.sizeBytes ?? 0
  }
  return bytes
}

/** The run's b9849 for vAp's roots (design §2 "Where vAp's win/ comes from"): made by the first row of the run that needs
 *  it. */
const apSeedDir = (): string => join(walk.run.dir, 'engine-vAp', 'win')
/** A bare start of `version`'s exe on the root: English, its log tail before the unlock (a start's recovery lines), the
 *  workspace made or unlocked, the app's network switch off and read back off (`setNetwork`). */
async function engineStart(r: Row, root: Root, version: string, label: string): Promise<{ app: AppRun; log: string[] }> {
  const app = await r.bare(root, at(root, exeName(version)))
  await english(app)
  const log = await appLog(r, app, `${label}-start`)
  await toShell(r, app)
  await setNetwork(page(app), false)
  return { app, log }
}
/**
 * vAp's engine in `<root>\runtime\llama.cpp\win` before the update: the run's copy (`apSeedDir`, an earlier row's), else
 * HILBERTRAUM_UPDATE_WALK_OLD_ENGINE's (the box: D:'s b9849, read only), else vAp's own install in release 1's mode (a
 * runner; RN-APFS's "R1's own install"): the network window, the llama.cpp family only, its `win\` then kept as the run's
 * copy. Its marker must name vAp's pin. Answers vAp, started on the root, either way.
 */
async function apEngine(r: Row, root: Root): Promise<AppRun> {
  const pin = fromPins().pin
  const seed = apSeedDir()
  const old = oldEngine()
  if (fs.existsSync(seed) || old !== null) {
    const from = fs.existsSync(seed) ? seed : old!
    fs.mkdirSync(llamaDir(root), { recursive: true })
    fs.cpSync(from, winDir(root), { recursive: true, errorOnExist: true, force: false })
    r.note(`vAp\u{2019}s engine copied from ${from === seed ? 'the run\u{2019}s copy' : `${redact(old!)} (read only)`}: marker ${markerOf(winDir(root))?.version ?? 'none'}`)
    expect(markerOf(winDir(root))?.version, 'win\\ holds vAp\u{2019}s pin').toBe(pin)
    return (await engineStart(r, root, VAP, 'vAp')).app
  }
  const { app } = await engineStart(r, root, VAP, 'vAp-own-install')
  const plan = await enginePlan(app, LLAMA)
  const bytes = noteDownload(r, plan, fromPins())
  const t0 = Date.now()
  const job = await netWindow(r, root, app, 'vAp\u{2019}s own install (release 1\u{2019}s mode)', async () => jobEnd(r, app, started(await jobStart(r, app, LLAMA)).jobId, testBudgetMs(30 * MIN)))
  expect([job.status, job.unverified ?? false], 'vAp\u{2019}s own install: done, its archives\u{2019} sha256 the pins\u{2019}').toEqual(['done', false])
  r.run.time('vAp\u{2019}s own engine install (download and unpack)', Date.now() - t0, root.leg)
  r.run.fact(`part 8 ${r.name}: vAp\u{2019}s own install of llama.cpp ${pin} into win\\, ${bytes} bytes by the plan`)
  expect([markerOf(winDir(root))?.version, fs.existsSync(join(llamaDir(root), pinName(pin)))], 'release 1\u{2019}s mode: win\\ holds vAp\u{2019}s pin, no pin folder').toEqual([pin, false])
  fs.mkdirSync(dirname(seed), { recursive: true })
  fs.cpSync(winDir(root), seed, { recursive: true, errorOnExist: true, force: false })
  r.note('vAp\u{2019}s win\\ kept as the run\u{2019}s copy for the later rows')
  return app
}

/** vAp's update to vB on an engine root (U-B; MS: U-F), as H1's: the import in Settings → Updates, the press, H, T,
 *  CONF-AP, the hook to its end; previous\ holds vAp and the root's runtime-sources.yaml is as it was before the update:
 *  the reconcile never writes it (record §6.3, RECONCILE_NEVER_WRITES), only §6.5's refresh after an engine job does
 *  (fourChecks reads that). Walk/p11b-2 (run 50772301208) found "vB's" wrong; walk/p11b-3 (run 50782042545) found
 *  "vAp's" wrong for EG's forward re-import, whose root an earlier install had already refreshed. Answers the press and
 *  the AP (vB). */
async function apUpdate(r: Row, root: Root, app: AppRun, uF = false): Promise<{ p: Pressed; ap: AppRun }> {
  const m = walk.manifest
  const yamlBefore = yamlOf(r, root, 'before the update')
  await page(app).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await importUpdate(r, root, app, 'U-B', uF && m.uF !== null ? { file: m.uF.file } : {})
  const p = await pressRestart(r, root, app, 'U-B', { from: 'vAp', uF })
  assertH(r, p)
  expect(await waitT(r, p), 'T').toEqual([])
  const ap = await confAp(r, p)
  await hookEnd(r, root, p.f.offset)
  const hook = hookLinesOf(lines(r, p), 'win32')
  r.note(`the hook on the vAp root: ${JSON.stringify(hook)}`)
  expect(hook[0] ?? '', 'the hook\u{2019}s (2a)').toMatch(/ reverified version=\S+ apps=\d starts=\d damaged=0 envelope=verified$/)
  expect(hook.at(-1), 'the hook\u{2019}s (6)').toBe(hookLine('win32', 'release-written', `seen=${VB} by=hook result=written`))
  expect(fileSha(at(root, 'updates', 'previous', exeName(VAP))), 'previous\\ holds vAp').toBe(m.vAp.sha256)
  expect(yamlOf(r, root, 'after the update'), 'the root\u{2019}s runtime-sources.yaml as before the update (the reconcile never writes it, record \u{a7}6.3)').toBe(yamlBefore)
  return { p, ap }
}
/** The root's runtime-sources.yaml's sha256, noted as vAp's (VAP_YAML_REV's), vB's (this checkout's, an earlier
 *  install's refresh, record §6.5) or neither. */
function yamlOf(r: Row | bash.BashRow, root: Root, when: string): string | null {
  const sha = fileSha(at(root, ...RUNTIME_YAML.split('/')))
  const vb = fileSha(join((r instanceof bash.BashRow ? bwalk.manifest() : walk.manifest).manifests, 'runtime-sources.yaml'))
  r.note(`the root\u{2019}s runtime-sources.yaml ${when}: ${sha === VAP_YAML_SHA256 ? 'vAp\u{2019}s' : sha === vb ? 'vB\u{2019}s' : `neither (${String(sha)})`}`)
  return sha
}

/** A part 8 root (vAp, its b9849) updated to vB, and vB started again with the offer standing (record §6.5 "When the
 *  offer stands", §6.6): llama.cpp `older` from vAp's pin to vB's, written to the pin folder, after the update. */
async function updatedRoot(r: Row, leg: 'A' | 'E' | 'TE' | 'P', opts: { model?: boolean } = {}): Promise<{ root: Root; app: AppRun }> {
  const root = r.root(leg, { exe: 'vAp' })
  if (opts.model === true) await modelOnto(r, root)
  const vap = await apEngine(r, root)
  r.step(1)
  const { ap } = await apUpdate(r, root, vap)
  await r.quit(ap)
  const { app } = await engineStart(r, root, VB, 'vB')
  await expectOffer(r, app)
  r.step(2)
  return { root, app }
}
async function expectOffer(r: Row | bash.BashRow, app: AppRun): Promise<void> {
  const s = await engineState(app)
  const v = llamaOf(s)
  r.note(`the engine status after the update: ${JSON.stringify({ afterUpdate: s.afterUpdate, interrupted: s.interrupted, llama: v })}`)
  expect([v?.relation, v?.installed, v?.pinned, v?.writesPinFolder, s.afterUpdate], 'the offer: older, vAp\u{2019}s pin to vB\u{2019}s, into its pin folder, after the update').toEqual(['older', pinsFrom(r).pin, pinsTo(r).pin, true, true])
}
/** The model (HILBERTRAUM_UPDATE_WALK_MODEL, read only) onto the root, as part 6's engine roots get it. */
async function modelOnto(r: Row, root: Root): Promise<void> {
  const model = await modelSource(r)
  const dest = at(root, 'models', 'chat', TIMING_MODEL_FILE)
  fs.mkdirSync(dirname(dest), { recursive: true })
  await fs.promises.copyFile(model.path, dest, fs.constants.COPYFILE_EXCL)
  expect(fs.statSync(dest).size, 'the model copy\u{2019}s size').toBe(model.size)
}

/** The archives the file way gives (the plan's llama.cpp items), from the run's fetch into `<run>\engine-files\<pin>\`
 *  (`fetchEngineArchives`: github.com/ggml-org only, sha256 and size checked, each fetch logged; once per run). On a bash
 *  job (round 4) they are copied alone into `<run>/<row>-files/`, the folder its dialog's select-all picks from. */
async function planArchives(r: Row | bash.BashRow, app: AppRun): Promise<string[]> {
  const plan = await enginePlan(app, UPDATE)
  const need = plan.items.filter((i) => i.family === 'llama_cpp').map((i) => basename(new URL(i.url).pathname))
  const manifests = r instanceof bash.BashRow ? bwalk.manifest().manifests : walk.manifest.manifests
  const all = await fetchEngineArchives(r.run.dir, fs.readFileSync(join(manifests, 'runtime-sources.yaml'), 'utf8'), engineOsOf(r), { log: (line) => r.note(line) })
  const files = need.map((n) => all.find((a) => basename(a.file) === n)?.file)
  if (need.length === 0 || files.some((f) => f === undefined)) throw new Error(`the plan\u{2019}s archives (${need.join(', ') || 'none'}) are not among those fetched: ${all.map((a) => basename(a.file)).join(', ')}`)
  r.note(`the file way\u{2019}s archives (the plan\u{2019}s, ${plan.kind}): ${need.join(', ')}`)
  if (!(r instanceof bash.BashRow)) return files as string[]
  const pick = join(r.run.dir, `${r.name}-files`)
  fs.mkdirSync(pick)
  return (files as string[]).map((f) => {
    const to = join(pick, basename(f))
    fs.copyFileSync(f, to, fs.constants.COPYFILE_EXCL)
    return to
  })
}
type FilesAnswer = { answer: 'started'; job: EngineJob } | { answer: 'cancelled' } | { answer: 'refused'; word: string }
/**
 * The file way (record §6.5; preload `installEngineFromFiles`): asked for as the screen asks, its open dialog (several
 * files) answered by the Win32 driver: one archive by its path; more by the folder first (the dialog moves there and
 * stays open), then their names, quoted, in the file name box. Answers what the app answered.
 */
async function filesJob(r: Row, app: AppRun, files: readonly string[]): Promise<FilesAnswer> {
  await page(app).eval("(window.__walkFiles = window.api.installEngineFromFiles({ families: ['llama_cpp'] }), 'ok')", 10_000)
  const dialog: string[] = []
  if (files.length === 1) dialog.push(await answerOpenDialog(r.ps, app.mainPid, files[0]!, 60_000))
  else {
    const folder = dirname(files[0]!)
    if (files.some((f) => comparable(dirname(f)) !== comparable(folder))) throw new Error('the archives of one dialog lie in one folder')
    dialog.push(await answerOpenDialog(r.ps, app.mainPid, folder, 60_000))
    if (dialog[0]!.startsWith('closed')) throw new Error(`the engine files dialog closed on the folder: ${dialog[0]}`)
    dialog.push(await answerOpenDialog(r.ps, app.mainPid, files.map((f) => `"${basename(f)}"`).join(' '), 30_000))
  }
  r.note(`the engine files dialog: ${dialog.join(' / ')}`)
  if (!dialog.at(-1)!.startsWith('closed')) {
    // No dialog can mean that the app refused at once: say what it answered, if it did.
    const early = await page(app).run<unknown>("return await Promise.race([window.__walkFiles, w.sleep(2000).then(() => 'no answer yet')])", 10_000).catch((err: unknown) => String(err))
    throw new Error(`the engine files dialog: ${dialog.join(' / ')}; the app answered ${JSON.stringify(early).slice(0, 200)}`)
  }
  const said = await page(app).run<FilesAnswer>('return await window.__walkFiles', 60_000)
  r.note(`installEngineFromFiles answered ${JSON.stringify(said).slice(0, 300)}`)
  return said
}
/** The file way on a bash job (round 4): the same call, its dialog answered by `pickMany` (System Events on macOS, one
 *  archive; xdotool's select-all in the pick folder on Linux). */
async function bashFilesJob(r: bash.BashRow, app: AppRun, files: readonly string[]): Promise<FilesAnswer> {
  // Linux, several files: GTK's bookmark 1 is their folder before the dialog is made (LINUX_MANY_WAYS' alt+1; walk/p11b-6).
  const undo = r.os === 'linux' && files.length > 1 ? r.gtkBookmark(dirname(files[0]!)) : null
  let said: string
  try {
    await page(app).eval("(window.__walkFiles = window.api.installEngineFromFiles({ families: ['llama_cpp'] }), 'ok')", 10_000)
    said = await r.pickMany(app, files, en['main.dialog.importEngine'])
  } finally {
    undo?.()
  }
  r.note(`the engine files dialog: ${said}`)
  if (!said.startsWith('closed')) throw new Error(`the engine files dialog: ${said}`)
  const answer = await page(app).run<FilesAnswer>('return await window.__walkFiles', 60_000)
  r.note(`installEngineFromFiles answered ${JSON.stringify(answer).slice(0, 300)}`)
  return answer
}
/** A file job to its end: started, then done as a file job with no end word (`fileEnd`) and nothing ignored. */
async function fileInstall(r: Row | bash.BashRow, app: AppRun, files: readonly string[]): Promise<EngineJob> {
  const said = r instanceof bash.BashRow ? await bashFilesJob(r, app, files) : await filesJob(r, app, files)
  if (said.answer !== 'started') throw new Error(`the file way did not start: ${JSON.stringify(said)}`)
  const job = await jobEnd(r, app, said.job.jobId, testBudgetMs(15 * MIN))
  expect([job.status, job.way, job.fileEnd ?? null, job.ignored ?? []], 'the file job').toEqual(['done', 'file', null, []])
  return job
}

/**
 * Rulings 3 fact 1: an engine row's four checks after vB installed its pin on `root`: (1) to (3) `pinFolderProblems`
 * against `before` (the pin folder complete under its marker, no work folder, `win\` and every other folder
 * byte-identical); (4) the app's own engine check: its status names the pin current and Check again (recheckEngine)
 * finds no llama.cpp problem, in the installing session and after a fresh start, which then reads (1) to (3) again.
 * Before check 4 the root's runtime-sources.yaml is vB's: the done pin-folder job's refresh from the app's bundle (record
 * §6.5 "The yaml and the notices", drive-definitions.ts), read for up to 2 min, as PF-NOTICE waits for its line.
 * Answers the fresh start.
 */
async function fourChecks(r: Row | bash.BashRow, root: Root, app: AppRun, before: ReadonlyMap<string, ReadonlyMap<string, string>>, what: string): Promise<AppRun> {
  const pin = pinsTo(r).pin
  const os = engineOsOf(r)
  if (r instanceof bash.BashRow) r.note(`runtime/llama.cpp ${what}: ${[...engineFolders(llamaDir(root)).keys()].sort().join(', ') || 'empty'}`)
  else listing(r, root, what)
  expect(pinFolderProblems(llamaDir(root), os, pin, before), `${what}: checks 1 to 3`).toEqual([])
  const yaml = at(root, ...RUNTIME_YAML.split('/'))
  const vbYaml = fileSha(join((r instanceof bash.BashRow ? bwalk.manifest() : walk.manifest).manifests, 'runtime-sources.yaml'))
  const until = Date.now() + 2 * MIN
  while (fileSha(yaml) !== vbYaml && Date.now() < until) await nap(250)
  expect(fileSha(yaml), `${what}: the root\u{2019}s runtime-sources.yaml is vB\u{2019}s (\u{a7}6.5\u{2019}s refresh after the job)`).toBe(vbYaml)
  await engineOwn(app, pin, `${what}: check 4 (the installing session)`)
  await r.quit(app)
  const fresh = await engineAgain(r, root, VB, `${r.name}-fresh`)
  await engineOwn(fresh, pin, `${what}: check 4 (a fresh start)`)
  expect(pinFolderProblems(llamaDir(root), os, pin, before), `${what}: checks 1 to 3 after a fresh start`).toEqual([])
  return fresh
}
/** Check 4 (rulings 3 fact 1), the app's own engine check: its status names `pin` current with nothing missing, and
 *  Check again (recheckEngine) finds no llama.cpp problem. */
async function engineOwn(app: AppRun, pin: string, what: string): Promise<void> {
  const s = await engineState(app)
  const v = llamaOf(s)
  expect([v?.relation, v?.installed, s.missingFamilies.includes('llama_cpp')], `${what}: the engine status`).toEqual(['current', pin, false])
  const again = await page(app).eval<{ problems: EngineProblemSeen[] }>('window.api.recheckEngine()', 120_000)
  expect(again.problems.filter((p) => p.family === 'llama_cpp'), `${what}: Check again`).toEqual([])
}
/** A bare start on an engine root, on either side (`engineStart`, `bashEngineStart`). */
const engineAgain = async (r: Row | bash.BashRow, root: Root, version: string, label: string): Promise<AppRun> =>
  r instanceof bash.BashRow ? bashEngineStart(r, root, version) : (await engineStart(r, root, version, label)).app
/** The folders under `runtime\llama.cpp` the running llama-servers of the row come from (Win32_Process's path); `except`
 *  (P11b T11.6 round 4b-1: PF-HOLD's server started by hand) left out. */
async function serverFolders(r: Row, root: Root, except = 0): Promise<string[]> {
  const bases = [llamaDir(root), at(root, 'runtime', 'llama.cpp')].map((b) => `${comparable(b)}\\`)
  return (await r.rowProcesses())
    .filter((p) => p.name.toLowerCase() === SERVER && p.pid !== except)
    .map((p) => {
      const dir = `${comparable(dirname(p.path))}\\`
      const base = bases.find((b) => dir.startsWith(b))
      return base === undefined ? redact(p.path) : dir.slice(base.length, -1)
    })
}
/** The walk's reset of its own root between EI's tries: the pin folder and its work folders removed, so the offer stands
 *  again (never `win\`). */
function resetPin(r: Row, root: Root, why: string): void {
  const name = pinName(toPins().pin)
  for (const n of [name, `${name}.new`, `${name}.download`]) {
    const dir = join(llamaDir(root), n)
    if (!fs.existsSync(dir)) continue
    checkPlace(dir, 'delete')
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  r.note(`the walk removed ${name} and its work folders from its own root (${why}); the offer stands again`)
}

// ---- Part 8 on macOS and Linux (round 4; rulings 3 RN-APFS; C39, C41): vAp's own install on the runner's own disk (RN,
// macOS APFS and Linux ext4), then ED and EF on roots in the run folder that copy it (one b9849 download a run).

/** An engine folder copied with its links as links, their targets as written (Linux's `.so` names, T11.3l 6.13). */
const COPY_ENGINE = { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true } as const
/** The run's vAp engine for the bash roots: RN's install (else the first row's own), `<run>/engine-vAp/<os>`. */
const bashSeedDir = (r: bash.BashRow): string => join(r.run.dir, 'engine-vAp', engineOsOf(r))
/** A root's own install folder `<os>` (release 1's mode). */
const osDirOf = (r: Row | bash.BashRow, root: Root): string => join(llamaDir(root), engineOsOf(r))

/** A bare start on a bash engine root: English, the workspace made or unlocked, the app's network switch off and read
 *  back off (`setNetwork`). macOS: the root's start file has unpacked `version` before (BX starts the cached binary). */
async function bashEngineStart(r: bash.BashRow, root: Root, version: string): Promise<AppRun> {
  const app = await r.bare(root, version)
  await english(app)
  await toShell(r, app)
  await setNetwork(page(app), false)
  return app
}

/** vAp's own install in release 1's mode on a bash root (RN-APFS's "R1's own install", C39): the network window for the
 *  job only, the llama.cpp family only, each archive logged; then `<os>/` holds vAp's pin and no pin folder stands. The
 *  run's first one is kept as the run's copy (`bashSeedDir`), unless `keepSeed` is false (round 4b-3: an install on an
 *  exFAT image, whose links the app copied, is never the copy the runner's-disk rows start from). Answers vAp, still
 *  running, and its log tail after the install. */
async function bashOwnInstall(r: bash.BashRow, root: Root, keepSeed = true): Promise<{ app: AppRun; log: string[] }> {
  const from = pinsFrom(r)
  const os = engineOsOf(r)
  const app = await bashEngineStart(r, root, VAP)
  const plan = await enginePlan(app, LLAMA)
  const bytes = noteDownload(r, plan, from)
  const t0 = Date.now()
  const job = await netWindow(r, root, app, 'vAp\u{2019}s own install (release 1\u{2019}s mode)', async () => jobEnd(r, app, started(await jobStart(r, app, LLAMA)).jobId, testBudgetMs(30 * MIN)))
  expect([job.status, job.unverified ?? false], 'vAp\u{2019}s own install: done, its archives\u{2019} sha256 the pins\u{2019}').toEqual(['done', false])
  r.run.time('vAp\u{2019}s own engine install (download and unpack)', Date.now() - t0, root.leg)
  r.run.fact(`part 8 ${r.name} (${os}): vAp\u{2019}s own install of llama.cpp ${from.pin} into ${os}/, ${bytes} bytes by the plan`)
  expect([markerOf(osDirOf(r, root))?.version, fs.existsSync(join(llamaDir(root), pinName(from.pin, os)))], `release 1\u{2019}s mode: ${os}/ holds vAp\u{2019}s pin, no pin folder`).toEqual([from.pin, false])
  const log = await page(app)
    .eval<string[]>('window.api.getLogTail()', 30_000)
    .catch((err: unknown) => [`${LOG_NOT_READ}: ${String(err)}`])
  const seed = bashSeedDir(r)
  if (keepSeed && !fs.existsSync(seed)) {
    fs.mkdirSync(dirname(seed), { recursive: true })
    fs.cpSync(osDirOf(r, root), seed, COPY_ENGINE)
    r.note(`vAp\u{2019}s ${os}/ kept as the run\u{2019}s copy for the later rows`)
  }
  return { app, log }
}

/** vAp on a new bash root with its engine in `<os>/`: the run's copy (RN's), else vAp's own install. The start file starts
 *  vAp once first (macOS: it unpacks the app). Answers vAp, started bare. */
async function bashApEngine(r: bash.BashRow, root: Root): Promise<AppRun> {
  await r.quit(await r.sf(root, VAP))
  const seed = bashSeedDir(r)
  if (!fs.existsSync(seed)) return (await bashOwnInstall(r, root)).app
  fs.mkdirSync(llamaDir(root), { recursive: true })
  fs.cpSync(seed, osDirOf(r, root), COPY_ENGINE)
  expect(markerOf(osDirOf(r, root))?.version, `${engineOsOf(r)}/ holds vAp\u{2019}s pin (the run\u{2019}s copy)`).toBe(pinsFrom(r).pin)
  r.note(`vAp\u{2019}s engine copied from the run\u{2019}s copy (links as links)`)
  return bashEngineStart(r, root, VAP)
}

/** vAp's update to vB on a bash engine root (U-B), as H1-bash's: the import, the press, H, T, CONF-AP, the hook to its end
 *  ((2a) and (6) read); previous/ holds vAp and the root's runtime-sources.yaml is as before the update (apUpdate's note).
 *  `afterImport` (round 4b-3, XF-PIN's CF61-a) reads the staged import before the press. Answers the AP (vB). */
async function bashApUpdate(r: bash.BashRow, root: Root, app: AppRun, opts: { afterImport?: () => void } = {}): Promise<AppRun> {
  const m = bwalk.manifest()
  const yamlBefore = yamlOf(r, root, 'before the update')
  await page(app).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await bashImport(r, root, app, 'U-B')
  opts.afterImport?.()
  const p = await bashPress(r, root, app, 'U-B', { from: 'vAp' })
  expect(bash.checkH(p.f, r.since(root, p.f.offset)), 'H').toEqual([])
  expect(await bashWaitT(r, p), 'T').toEqual([])
  const ap = await bashConfAp(r, p)
  await r.waitLine(root, p.f.offset, (l) => bash.osLine(r.os, l, appWriter, 'release-written'), 120_000, 'the hook\u{2019}s release-written')
  const hook = hookLinesOf(r.since(root, p.f.offset), r.os)
  r.note(`the hook on the vAp root: ${JSON.stringify(hook)}`)
  expect(hook[0] ?? '', 'the hook\u{2019}s (2a)').toMatch(/ reverified version=\S+ apps=\d starts=\d damaged=0 envelope=verified$/)
  expect(hook.at(-1), 'the hook\u{2019}s (6)').toBe(hookLine(r.os, 'release-written', `seen=${VB} by=hook result=written`))
  expect(fileSha(at(root, 'updates', 'previous', bash.appName(r.os, VAP))), 'previous/ holds vAp').toBe(m.vAp.sha256)
  expect(yamlOf(r, root, 'after the update'), 'the root\u{2019}s runtime-sources.yaml as before the update (the reconcile never writes it, record \u{a7}6.3)').toBe(yamlBefore)
  return ap
}

/** A bash part 8 root (vAp, its engine) updated to vB, and vB started again with the offer standing (`updatedRoot`'s). */
async function bashUpdatedRoot(r: bash.BashRow): Promise<{ root: Root; app: AppRun }> {
  const root = r.root({ exe: 'vAp' })
  const vap = await bashApEngine(r, root)
  r.step(1)
  await r.quit(await bashApUpdate(r, root, vap))
  const app = await bashEngineStart(r, root, VB)
  await expectOffer(r, app)
  r.step(2)
  return { root, app }
}
const updatedRootOf = (r: Row | bash.BashRow): Promise<{ root: Root; app: AppRun }> => (r instanceof bash.BashRow ? bashUpdatedRoot(r) : updatedRoot(r, 'A'))

/**
 * RN (round 4; rulings 3 RN-APFS; T11.3l 6.13, the control): vAp's own engine install in release 1's mode on the runner's
 * own disk (macOS APFS, `mac/`; Linux ext4, `linux/`), C39's download of vAp's pin from github.com/ggml-org only, each
 * archive logged. `<os>/` whole under vAp's marker, each file it records its sha256, nothing else under runtime/llama.cpp;
 * the app's own engine check, again after a fresh start, which changes no engine folder. Linux (6.13): the archive's links
 * kept as links and no "links copied" line; macOS: its links counted, never asserted. The install is the run's copy ED and
 * EF start from. Round 4b-4: then 6.14 b (T11.3m 7D's R5-6 on macOS), Install the AI engine again on that install with no
 * model (`rnAgain`); 6.14 c stays on the Linux visit (its note).
 */
async function bashRn(r: bash.BashRow): Promise<void> {
  const root = r.root({ exe: 'vAp' })
  const os = engineOsOf(r)
  const pin = pinsFrom(r).pin
  await r.quit(await r.sf(root, VAP))
  r.step(1)
  const { app, log } = await bashOwnInstall(r, root)
  const dir = osDirOf(r, root)
  const tree = engineFolders(llamaDir(root))
  expect([...tree.keys()], `RN: runtime/llama.cpp holds ${os}/ only`).toEqual([os])
  expect(stateOf(dir), `RN: ${os}/ whole under its marker`).toBe('whole')
  expect(markerMismatches(dir), `RN: each file ${os}/\u{2019}s marker records, its sha256`).toEqual([])
  if (fs.existsSync(join(dir, 'cpu'))) expect(markerMismatches(join(dir, 'cpu')), `RN: each file ${os}/cpu\u{2019}s marker records, its sha256`).toEqual([])
  const links = [...tree.get(os)!.values()].filter((v) => v.startsWith('link ')).length
  const copied = log.filter((l) => l.includes('links copied'))
  r.note(`RN: ${os}/ holds ${tree.get(os)!.size} entries, ${links} of them links; ${copied.length} "links copied" line(s) in the log tail`)
  r.run.fact(`part 8 RN (${os}): ${links} links kept in ${os}/ on the runner\u{2019}s own disk`)
  if (r.os === 'linux') {
    expect(links, 'RN (6.13): the archive\u{2019}s links kept as links').toBeGreaterThan(0)
    expect(copied, 'RN (6.13): no "links copied" line').toEqual([])
  }
  r.step(2)
  await engineOwn(app, pin, 'RN: vAp\u{2019}s own engine check (the installing session)')
  await r.quit(app)
  const fresh = await bashEngineStart(r, root, VAP)
  await engineOwn(fresh, pin, 'RN: vAp\u{2019}s own engine check (a fresh start)')
  expect(engineFolders(llamaDir(root)), 'RN: a fresh start changes no engine folder').toEqual(tree)
  await r.quit(fresh)
  r.step(3)
  await rnAgain(r, root, tree)
  r.step(4)
}

/** An engine tree (`engineFolders`) without its install markers' bytes: a marker is read (`markerOf`), never compared
 *  byte for byte. */
const withoutMarkers = (tree: ReadonlyMap<string, ReadonlyMap<string, string>>): Map<string, Map<string, string>> =>
  new Map([...tree].map(([name, files]) => [name, new Map([...files].filter(([rel]) => rel !== MARKER && !rel.endsWith(`/${MARKER}`)))]))

/** The replaced copy's delete after an engine job (round 4b-4; walk/p11b-5's XF-R5 on macOS read the folder in between):
 *  the job is done before the app's background delete of `<os>.old` ends (runtime-download.ts deleteEngineFolderLater),
 *  so `<os>.new` and `<os>.old` are waited for, every 500 ms within testBudgetMs(60 s), and then none may be left. */
async function swapLeftoversGone(r: bash.BashRow, root: Root, what: string): Promise<void> {
  const os = engineOsOf(r)
  const left = (): string[] => ['.new', '.old'].filter((s) => fs.existsSync(`${osDirOf(r, root)}${s}`)).map((s) => `${os}${s}`)
  const t0 = Date.now()
  const until = t0 + testBudgetMs(60_000)
  while (left().length > 0 && Date.now() < until) await nap(500)
  const still = left()
  r.note(`${what}: ${still.length === 0 ? `no ${os}.new or ${os}.old` : still.join(' and ')} after ${Date.now() - t0} ms (the app\u{2019}s background delete of the replaced copy)`)
  expect(still, `${what}: no ${os}.new or ${os}.old left (the app\u{2019}s background delete)`).toEqual([])
}

/**
 * RN's 6.14 b (round 4b-4; T11.3l 6.14 b on the ext4 control, T11.3m 7D R5-6 on the APFS one; rulings 3 fact 1, K-Q2):
 * Install the AI engine again on RN's own install from the AI Model screen, as a person does it, with no model. The
 * verdict from a fresh start's own engine check (`bashVerdict`: a library aside); the reinstall's plan is vAp's pin from
 * github.com only (`noteDownload`, C39); in the network window the screen, read again (its policy), shows the notice with
 * "Install it again to replace them." and the button; the button, the library moved back (T11.3l [V] (iv)), then the
 * dialog's confirm; the job (its id from the audit's engine_install_started of kind reinstall) done with its archives'
 * sha256 the pins'; "The AI engine was installed again.". Then the replaced copy's delete (`swapLeftoversGone`) and RN's
 * checks again: `<os>/` whole under vAp's marker, each file it records its sha256; file for file RN's install (each
 * sha256, each link and its target; the marker read, `withoutMarkers`); Linux: its links kept, no "links copied" line;
 * the app's own engine check in this session and after a fresh start, which changes no engine folder.
 */
async function rnAgain(r: bash.BashRow, root: Root, tree: ReadonlyMap<string, ReadonlyMap<string, string>>): Promise<void> {
  const os = engineOsOf(r)
  const pin = pinsFrom(r).pin
  const dir = osDirOf(r, root)
  const marker = markerOf(dir)
  const label = en['models.engineProblem.reinstall']
  const { app, back } = await bashVerdict(r, root, VAP)
  const t0 = Date.now()
  let bytes = 0
  const job = await (async () => {
    try {
      const plan = await enginePlan(app, REINSTALL)
      bytes = noteDownload(r, plan, pinsFrom(r))
      expect([plan.kind, [...new Set(plan.items.map((i) => i.version))]], 'RN 6.14: the plan reinstalls vAp\u{2019}s pin').toEqual(['reinstall', [pin]])
      return await netWindow(r, root, app, 'RN 6.14: Install the AI engine again from the AI Model screen', async () => {
        await page(app).run(`return await w.nav(${JSON.stringify(en['nav.chat'])})`, 30_000)
        const shown = await modelsBody(r, app, [en['models.engineProblem.title'], en['models.engineProblem.filesDamagedReinstall'], label])
        expect(shown, 'RN 6.14: the notice\u{2019}s title').toContain(en['models.engineProblem.title'])
        expect(shown, 'RN 6.14: "Install it again to replace them."').toContain(en['models.engineProblem.filesDamagedReinstall'])
        const pressed = await page(app).run<string>(
          `await w.until(() => w.buttons(${JSON.stringify(label)}).length > 0, 'the reinstall button', 30000); const a = w.click(${JSON.stringify(label)}); if (!a.startsWith('clicked ')) return a; const d = await w.until(() => w.dialog(), 'the confirm dialog', 30000); await w.until(() => w.buttons(${JSON.stringify(label)}, d).length > 0, 'the dialog\u{2019}s confirm', 30000); return a`,
          100_000
        )
        expect(pressed, 'RN 6.14: the notice\u{2019}s Install the AI engine again').toMatch(/^clicked /)
        back()
        const confirmed = await page(app).run<string>(`const d = w.dialog(); return d ? w.click(${JSON.stringify(label)}, d, -1) : 'no dialog'`, 30_000)
        r.note(`RN 6.14: ${pressed} / the library back / the dialog: ${confirmed}`)
        expect(confirmed, 'RN 6.14: the dialog\u{2019}s Install the AI engine again').toMatch(/^clicked /)
        const id = await page(app).run<string | null>(
          "const end = Date.now() + 30000; for (;;) { const e = (await window.api.getAuditEvents(50)).find((x) => x.type === 'engine_install_started' && x.metadata && x.metadata.kind === 'reinstall'); if (e) return String(e.metadata.jobId); if (Date.now() > end) return null; await w.sleep(250) }",
          60_000
        )
        if (id === null) throw new Error('RN 6.14: no engine_install_started of kind reinstall in the audit within 30 s')
        const end = await jobEnd(r, app, id, testBudgetMs(30 * MIN))
        const toast = await bodyHolding(r, app, [en['models.engineProblem.reinstalled']], 60_000)
        expect([end.status, end.reinstall ?? false, end.unverified ?? false], 'RN 6.14: the reinstall done, its archives\u{2019} sha256 the pins\u{2019}').toEqual(['done', true, false])
        expect(toast, 'RN 6.14: "The AI engine was installed again."').toContain(en['models.engineProblem.reinstalled'])
        return end
      })
    } finally {
      back()
    }
  })()
  r.run.time('RN 6.14: Install the AI engine again from the screen (start to done)', Date.now() - t0, root.leg)
  r.note(`RN 6.14: the job ${JSON.stringify(job)}`)
  await swapLeftoversGone(r, root, 'RN 6.14')
  const after = engineFolders(llamaDir(root))
  expect([...after.keys()], `RN 6.14: runtime/llama.cpp holds ${os}/ only`).toEqual([os])
  expect([stateOf(dir), markerOf(dir)?.version], `RN 6.14: ${os}/ whole under vAp\u{2019}s marker`).toEqual(['whole', pin])
  expect(markerMismatches(dir), `RN 6.14: each file ${os}/\u{2019}s marker records, its sha256`).toEqual([])
  if (fs.existsSync(join(dir, 'cpu'))) expect(markerMismatches(join(dir, 'cpu')), `RN 6.14: each file ${os}/cpu\u{2019}s marker records, its sha256`).toEqual([])
  expect(withoutMarkers(after), `RN 6.14: ${os}/ file for file RN\u{2019}s install (each sha256, each link and its target)`).toEqual(withoutMarkers(tree))
  expect(markerOf(dir), `RN 6.14: ${os}/\u{2019}s marker records what RN\u{2019}s install recorded`).toEqual(marker)
  const links = [...after.get(os)!.values()].filter((v) => v.startsWith('link ')).length
  const copied = (await bashLogTail(app)).filter((l) => l.includes('links copied'))
  r.note(`RN 6.14: ${os}/ holds ${after.get(os)!.size} entries, ${links} of them links; ${copied.length} "links copied" line(s) in the log tail`)
  r.run.fact(`part 8 RN (${os}) 6.14 b: Install the AI engine again from the AI Model screen with no model, ${bytes} bytes by the plan; ${links} links kept in ${os}/`)
  if (r.os === 'linux') {
    expect(links, 'RN 6.14: the archive\u{2019}s links kept as links').toBeGreaterThan(0)
    expect(copied, 'RN 6.14: no "links copied" line').toEqual([])
  }
  await engineOwn(app, pin, 'RN 6.14: the app\u{2019}s own engine check (the reinstalling session)')
  await r.quit(app)
  const fresh = await bashEngineStart(r, root, VAP)
  await engineOwn(fresh, pin, 'RN 6.14: the app\u{2019}s own engine check (a fresh start)')
  expect(engineFolders(llamaDir(root)), 'RN 6.14: a fresh start changes no engine folder').toEqual(after)
  await r.quit(fresh)
  r.note(
    'RN: 6.14 c (\u{394}-61 row 2, chmod 000 on a library) NOT WALKED: "could not read one of its files just now" comes only from a model start (index.ts onEngineFilesUnreadable); the startup check and Check again leave an unreadable file with no verdict and no notice (gpu.ts, engine-health.ts), and no runner starts a model (rulings 3 fact 1): it stays on the Linux visit'
  )
}

/** EF (design §2; rulings 3 fact 1): the file way with the network switch off, on a root in the run folder; the work
 *  folders watched every 50 ms (no other name may come), then the four checks. Round 4: on macOS and Linux too (EF-m,
 *  EF-l), its dialog answered by `pickMany`. */
async function ef(r: Row | bash.BashRow): Promise<void> {
  const { root, app } = await updatedRootOf(r)
  const files = await planArchives(r, app)
  const pin = pinsTo(r).pin
  const before = engineFolders(llamaDir(root))
  const watch = watchEngineFolders(llamaDir(root), engineOsOf(r), pin)
  watchers.add(() => void watch.stop())
  const t0 = Date.now()
  await fileInstall(r, app, files)
  const seen = watch.stop()
  r.run.time('EF: the file way (dialog to done)', Date.now() - t0, root.leg)
  r.note(`EF: the work folders seen (50 ms polls): ${JSON.stringify(seen)}`)
  expect(seen.others, 'EF: no other name beside the pin folder\u{2019}s work folders').toEqual([])
  r.step(3)
  await fourChecks(r, root, app, before, 'EF')
  r.step(4)
}

/** ED-w (design §2; C41): the download way, the network window open for the job only; the plan's archives logged; the
 *  download's work folder seen; then the four checks. Round 4: on macOS and Linux too (ED-m, ED-l). */
async function ed(r: Row | bash.BashRow): Promise<void> {
  const { root, app } = await updatedRootOf(r)
  await pinDownload(r, root, app, 'ED')
}
/** ED's download into the pin folder on an updated root with the offer standing (round 4b-3: XF-PIN's too, on exFAT): the
 *  plan's archives logged, the network window for the job only, the work folders watched every 50 ms (the download's
 *  came, no other name), then the four checks. Answers the four checks' fresh start. */
async function pinDownload(r: Row | bash.BashRow, root: Root, app: AppRun, what: string): Promise<AppRun> {
  const pin = pinsTo(r).pin
  const plan = await enginePlan(app, UPDATE)
  const bytes = noteDownload(r, plan, pinsTo(r))
  const before = engineFolders(llamaDir(root))
  const watch = watchEngineFolders(llamaDir(root), engineOsOf(r), pin)
  watchers.add(() => void watch.stop())
  const t0 = Date.now()
  const job = await netWindow(r, root, app, `${what}: the engine update by download`, async () => jobEnd(r, app, started(await jobStart(r, app, UPDATE)).jobId, testBudgetMs(30 * MIN)))
  const seen = watch.stop()
  r.run.time(`${what}: the download way (start to done)`, Date.now() - t0, root.leg)
  r.note(`${what}: the work folders seen (50 ms polls): ${JSON.stringify(seen)}; the job ${JSON.stringify(job)}`)
  r.run.fact(`part 8 ${what}: ${bytes} bytes of llama.cpp ${pin} by the plan (${plan.items.map((i) => i.backend).join(', ')})`)
  expect([job.status, job.unverified ?? false], `${what}: done, its archives\u{2019} sha256 the pins\u{2019}`).toEqual(['done', false])
  expect(seen.download, `${what}: the download\u{2019}s work folder came`).not.toBeNull()
  expect(seen.others, `${what}: no other name beside the pin folder\u{2019}s work folders`).toEqual([])
  r.step(3)
  const fresh = await fourChecks(r, root, app, before, what)
  r.step(4)
  return fresh
}

// ---- Part 8 on an exFAT image (P11b T11.6 round 4b-3, cut B; rulings 3 K-O1; T11.0b draft §4 "Runners"): the macOS and
// Linux visit steps a GitHub runner can walk on an exFAT file system, each row on its own image (bash.BashRow.image:
// macOS hdiutil, Linux a loop device and the kernel's exfat driver; made only on a GitHub-hosted runner, in the run's
// images folder under RUNNER_TEMP; detached and removed by CLEAN, nothing left attached). A Linux runner that cannot
// mount exFAT with the kernel's own driver makes each row NOT WALKED, with its reason, and fails none; the job's row check
// then fails, unless the workflow's exFAT step had found the tools or the module missing (T11.Rb L4). No row starts a
// model (rulings 3 fact 1): the "files damaged" verdict comes from a start's own engine check (`bashVerdict`).

/** The row's exFAT image and a vAp root on it, the start file run once (macOS: it unpacks vAp); null when the row is NOT
 *  WALKED here (its reason noted, a host fact, and in the row's record). */
async function imageRoot(r: bash.BashRow): Promise<Root | null> {
  const image = await r.image()
  if ('notWalked' in image) {
    r.notWalked = image.notWalked
    r.note(`${r.name} NOT WALKED: ${image.notWalked}`)
    r.run.fact(`part 8 ${r.name} (${r.os}) NOT WALKED: ${image.notWalked}`)
    return null
  }
  const root = r.root({ exe: 'vAp', image })
  await r.quit(await r.sf(root, VAP))
  return root
}
/** macOS keeps extended attributes on exFAT in AppleDouble files (`._<name>`): listed apart, noted, never counted. */
const appleDouble = (r: bash.BashRow, name: string): boolean => r.os === 'darwin' && name.startsWith('._')
/** The app's log tail (at most 200 lines; LOG_NOT_READ's line when it could not be read). */
const bashLogTail = (app: AppRun): Promise<string[]> =>
  page(app)
    .eval<string[]>('window.api.getLogTail()', 30_000)
    .catch((err: unknown) => [`${LOG_NOT_READ}: ${String(err)}`])

/** Release 1's mode on exFAT (T11.0b r2-3 and Mc-7B; T11.3l 6.9): `<os>/` whole under vAp's marker, each file it records
 *  its sha256. Linux: no link (the kernel's exfat holds none) and at least one "links copied" line (the app's copy of the
 *  archive's links after tar failed, runtime-download.ts:2729); macOS (its exFAT driver keeps links in its own way): links and
 *  lines counted and written, never asserted. */
function exfatInstall(r: bash.BashRow, root: Root, log: readonly string[], what: string): void {
  const os = engineOsOf(r)
  const dir = osDirOf(r, root)
  const links = [...(engineFolders(llamaDir(root)).get(os)?.values() ?? [])].filter((v) => v.startsWith('link ')).length
  const copied = log.filter((l) => l.includes('links copied'))
  r.note(`${what}: ${os}/ on exFAT holds ${links} link(s); ${copied.length} "links copied" line(s) in the log tail${copied.length === 0 ? '' : `: ${copied[0]}`}`)
  r.run.fact(`part 8 ${r.name} (${os}): ${what}: ${links} link(s) in ${os}/ on exFAT, ${copied.length} "links copied" line(s)`)
  expect([stateOf(dir), markerOf(dir)?.version], `${what}: ${os}/ whole under vAp\u{2019}s marker`).toEqual(['whole', pinsFrom(r).pin])
  expect(markerMismatches(dir), `${what}: each file ${os}/\u{2019}s marker records, its sha256`).toEqual([])
  if (r.os === 'linux') {
    expect(links, `${what}: no link in ${os}/ on exFAT`).toBe(0)
    expect(copied.length, `${what}: the archive\u{2019}s links copied (a "links copied" line)`).toBeGreaterThan(0)
  }
}

/** CF61-a (T11.3m :448-459; CF-61, the import's folder fsyncs on exFAT): after the import `updates/staging` holds one
 *  `<vB>` folder (nothing named `.incoming-…`), which holds `files/`, the envelope, staged.txt and staged.json and no
 *  `.tmp` name; one import-staged line of vB since `offset`. Answers the problems. */
function stagingProblems(r: bash.BashRow, root: Root, offset: number): string[] {
  const p: string[] = []
  const names = (dir: string): string[] => {
    const all = fs.existsSync(dir) ? fs.readdirSync(dir) : []
    const apple = all.filter((n) => appleDouble(r, n))
    if (apple.length > 0) r.note(`CF61-a: AppleDouble names in ${basename(dir)}: ${apple.join(', ')}`)
    return all.filter((n) => !apple.includes(n)).sort()
  }
  const staging = at(root, 'updates', 'staging')
  const top = names(staging)
  const inV = names(join(staging, VB))
  r.note(`CF61-a: updates/staging holds ${top.join(', ') || 'nothing'}; ${VB}/ holds ${inV.join(', ') || 'nothing'}`)
  if (top.length !== 1 || top[0] !== VB) p.push(`staging holds ${top.join(', ') || 'nothing'}, not one ${VB} folder`)
  for (const want of ['files', 'hilbertraum-release.dsse.json', 'staged.txt', 'staged.json']) if (!inV.includes(want)) p.push(`${VB}/ lacks ${want}`)
  if (inV.includes('files') && !fs.statSync(join(staging, VB, 'files')).isDirectory()) p.push(`${VB}/files is no folder`)
  const tmp = inV.filter((n) => n.endsWith('.tmp'))
  if (tmp.length > 0) p.push(`${VB}/ holds ${tmp.join(', ')}`)
  const staged = r.since(root, offset).filter((l) => bash.osLine(r.os, l, appWriter, 'import-staged', `version=${VB}`))
  r.note(`CF61-a: ${staged.join(' / ') || 'no import-staged line'}`)
  if (staged.length !== 1) p.push(`${staged.length} import-staged lines of ${VB}`)
  return p
}

/**
 * XF-PIN (round 4b-3; T11.0b r2-3, r1-4, Mc-1's CF61-a and CF61-b; a-r4-m7): part 8's download way on an exFAT root. vAp's
 * own install there (release 1's mode; `exfatInstall`); the update to vB, CF61-a read after the import (`stagingProblems`)
 * and CF61-b after the press (one handoff-spawned, then one handoff-started, its ms written; checkH counts them too);
 * vB's download of its pin into `<os>@<pin>` (`pinDownload`: the work folders, the four checks); r1-4 (`pinInside`): the
 * pin folder reads inside runtime/llama.cpp; a case-changed spelling's read is written, never asserted.
 */
async function xfPin(r: bash.BashRow): Promise<void> {
  const root = await imageRoot(r)
  if (root === null) return
  const os = engineOsOf(r)
  const { app: vap, log } = await bashOwnInstall(r, root, false)
  exfatInstall(r, root, log, 'XF-PIN: vAp\u{2019}s own install')
  r.step(1)
  const offset = r.logCount(root)
  const ap = await bashApUpdate(r, root, vap, { afterImport: () => expect(stagingProblems(r, root, offset), 'CF61-a: the staged import on exFAT').toEqual([]) })
  const lines = r.since(root, offset)
  const spawned = lines.filter((l) => bash.osLine(r.os, l, appWriter, 'handoff-spawned', `version=${VB}`))
  const handed = lines.filter((l) => bash.osLine(r.os, l, appWriter, 'handoff-started', `version=${VB}`))
  const ms = handed.length === 1 ? (/ ms=(\d+)( |$)/.exec(handed[0]!)?.[1] ?? null) : null
  r.note(`CF61-b: ${[...spawned, ...handed].join(' / ') || 'no hand-off line'}`)
  r.run.fact(`part 8 XF-PIN (${os}): CF61-b handoff-started ms=${String(ms)} on exFAT`)
  expect([spawned.length, handed.length, ms !== null], 'CF61-b: one handoff-spawned, one handoff-started with its ms').toEqual([1, 1, true])
  expect(lines.findIndex((l) => spawned.includes(l)), 'CF61-b: handoff-spawned before handoff-started').toBeLessThan(lines.findIndex((l) => handed.includes(l)))
  await r.quit(ap)
  const app = await bashEngineStart(r, root, VB)
  await expectOffer(r, app)
  r.step(2)
  const fresh = await pinDownload(r, root, app, 'XF-PIN')
  const name = pinName(pinsTo(r).pin, os)
  pinInside(r, root, name)
  const other = realInside(llamaDir(root), name.toUpperCase())
  r.note(`r1-4 (exFAT): the case-changed spelling ${name.toUpperCase()} reads ${other.verdict} (realpathSync.native: ${other.real === null ? 'none' : redact(other.real)})`)
  await r.quit(fresh)
  r.step(5)
}

/** A top-level library `<os>/`'s marker records (a `.dylib` or `.so`), the stand-in's file to move aside. */
function standInLib(r: bash.BashRow, root: Root): string {
  const keys = Object.keys(markerOf(osDirOf(r, root))?.binaries ?? {})
  const lib = keys.filter((k) => !k.includes('/') && /\.(dylib|so)$|\.so\.\d/.test(k)).sort()[0]
  if (lib === undefined) throw new Error(`${engineOsOf(r)}/\u{2019}s marker records no library: ${keys.join(', ')}`)
  return lib
}
/**
 * The reinstall stand-in's verdict without a model (round 4b-3; `verdict`'s, whose model start no runner makes): a
 * library `<os>/`'s marker records moved aside within the root (`hr-walk-aside/`, the same file system), then a fresh
 * bare start of `version`. Its engine check at startup verifies the engine's files before it spawns anything
 * (engine-health.ts startEngineCheck, gpu.ts probeGpuDevices, binary-verifier.ts verifyBinaryBeforeSpawn) and reports
 * "files damaged" (engine-load.ts reportDamagedEngineFiles), not `afterInstall` (no copy installed in this session), so
 * Install the AI engine again is admitted (registerEngineIpc `repairable`). Answers the app and `back`, which moves the
 * library back once: the caller's, right before the job (no later check may clear the verdict first); on a failure here
 * it is moved back at once.
 */
async function bashVerdict(r: bash.BashRow, root: Root, version: string): Promise<{ app: AppRun; back: () => void }> {
  const lib = standInLib(r, root)
  const file = join(osDirOf(r, root), lib)
  const away = join(root.dir, 'hr-walk-aside', lib)
  fs.mkdirSync(dirname(away), { recursive: true })
  fs.renameSync(file, away)
  let aside = true
  const back = (): void => {
    if (!aside) return
    aside = false
    fs.renameSync(away, file)
  }
  try {
    const app = await bashEngineStart(r, root, version)
    const until = Date.now() + 2 * MIN
    let problems = await problemsOf(app)
    while (!problems.some((p) => p.family === 'llama_cpp' && p.reason === 'files-damaged') && Date.now() < until) {
      await nap(500)
      problems = await problemsOf(app)
    }
    r.note(`the stand-in\u{2019}s verdict without a model (${lib} moved aside, a fresh start): ${JSON.stringify(problems)}`)
    expect(problems.some((p) => p.family === 'llama_cpp' && p.reason === 'files-damaged' && p.afterInstall !== true), 'the "files damaged" verdict, not afterInstall').toBe(true)
    return { app, back }
  } catch (err) {
    back()
    throw err
  }
}
/** T11.3l 6.9's and T11.3m 7B's siblings beside `<os>/`: `<os>@b99999`, a marked copy of it (its links as written), and
 *  `<os>@b99999.new`, one library of it. Answers their trees (`engineFolders`) for the end's comparison. */
function bashSiblings(r: bash.BashRow, root: Root): Map<string, ReadonlyMap<string, string>> {
  const os = engineOsOf(r)
  const dir = osDirOf(r, root)
  const names = [`${os}@b99999`, `${os}@b99999.new`]
  fs.cpSync(dir, join(llamaDir(root), names[0]!), { ...COPY_ENGINE, filter: (src) => !appleDouble(r, basename(src)) })
  fs.mkdirSync(join(llamaDir(root), names[1]!))
  const lib = standInLib(r, root)
  fs.copyFileSync(join(dir, lib), join(llamaDir(root), names[1]!, lib), fs.constants.COPYFILE_EXCL)
  const tree = engineFolders(llamaDir(root))
  r.note(`the siblings ${names.join(' and ')} made: ${names.map((n) => `${tree.get(n)?.size ?? 0} entries`).join(', ')}`)
  return new Map(names.map((n) => [n, tree.get(n)!]))
}
/** XF-R5's and XF-RM's end (T11.3l 6.9 (4), T11.3m 7B): `<os>/` whole under vAp's marker, each file it records its sha256
 *  (its `cpu/` net's too), Linux: no link; no `<os>.new` or `.old` and no other name under runtime/llama.cpp (AppleDouble
 *  names noted, not counted); the siblings as they were. Answers the tree. */
function osChecks(r: bash.BashRow, root: Root, siblings: ReadonlyMap<string, ReadonlyMap<string, string>>, what: string): Map<string, Map<string, string>> {
  const os = engineOsOf(r)
  const dir = osDirOf(r, root)
  const tree = engineFolders(llamaDir(root))
  const apple = [...tree.keys()].filter((n) => appleDouble(r, n))
  if (apple.length > 0) r.note(`${what}: AppleDouble names in runtime/llama.cpp: ${apple.join(', ')}`)
  const names = [...tree.keys()].filter((n) => !apple.includes(n)).sort()
  r.note(`${what}: runtime/llama.cpp holds ${names.join(', ') || 'nothing'}`)
  expect(names, `${what}: ${os}/ and the siblings, nothing else`).toEqual([os, ...siblings.keys()].sort())
  expect([stateOf(dir), markerOf(dir)?.version], `${what}: ${os}/ whole under vAp\u{2019}s marker`).toEqual(['whole', pinsFrom(r).pin])
  expect(markerMismatches(dir), `${what}: each file ${os}/\u{2019}s marker records, its sha256`).toEqual([])
  if (fs.existsSync(join(dir, 'cpu'))) expect(markerMismatches(join(dir, 'cpu')), `${what}: each file ${os}/cpu\u{2019}s marker records, its sha256`).toEqual([])
  if (r.os === 'linux') expect([...tree.get(os)!.values()].filter((v) => v.startsWith('link ')).length, `${what}: no link in ${os}/ on exFAT`).toBe(0)
  for (const [name, files] of siblings) expect(tree.get(name), `${what}: the sibling ${name} as it was`).toEqual(files)
  return tree
}

/**
 * XF-R5 (round 4b-3; T11.3m 7B's R5 and T11.3l 6.9 and [V]; T11.0b Mc-7B, L-6b): Install the AI engine again on an exFAT
 * root with two siblings beside `<os>/` that no job may touch. vAp's own install there (`exfatInstall`), the siblings
 * (`bashSiblings`), the verdict without a model (`bashVerdict`), the library back, the reinstall to its end in the network
 * window; then `osChecks` (Linux: the archive's links copied again), the app's own engine check in the installing
 * session and after a fresh start, which changes no engine folder.
 */
async function xfR5(r: bash.BashRow): Promise<void> {
  const root = await imageRoot(r)
  if (root === null) return
  const pin = pinsFrom(r).pin
  const { app: first, log } = await bashOwnInstall(r, root, false)
  exfatInstall(r, root, log, 'XF-R5: vAp\u{2019}s own install')
  await r.quit(first)
  const siblings = bashSiblings(r, root)
  r.step(1)
  const { app, back } = await bashVerdict(r, root, VAP)
  const t0 = Date.now()
  const job = await (async () => {
    try {
      return await netWindow(r, root, app, 'XF-R5: Install the AI engine again', async () => {
        back()
        return jobEnd(r, app, started(await jobStart(r, app, REINSTALL)).jobId, testBudgetMs(30 * MIN))
      })
    } finally {
      back()
    }
  })()
  r.run.time('XF-R5: the reinstall on exFAT (start to done)', Date.now() - t0, root.leg)
  expect([job.status, job.unverified ?? false], 'XF-R5: the reinstall done, its archives\u{2019} sha256 the pins\u{2019}').toEqual(['done', false])
  r.step(2)
  // Run 50801594004's macOS XF-R5 listed `mac.old` and lost it while reading: the job's done comes before the
  // background delete of the replaced copy ends.
  await swapLeftoversGone(r, root, 'XF-R5')
  exfatInstall(r, root, await bashLogTail(app), 'XF-R5: the reinstall')
  const tree = osChecks(r, root, siblings, 'XF-R5 after the reinstall')
  await engineOwn(app, pin, 'XF-R5: the app\u{2019}s own engine check (the installing session)')
  await r.quit(app)
  const fresh = await bashEngineStart(r, root, VAP)
  await engineOwn(fresh, pin, 'XF-R5: the app\u{2019}s own engine check (a fresh start)')
  expect(engineFolders(llamaDir(root)), 'XF-R5: a fresh start changes no engine folder').toEqual(tree)
  await r.quit(fresh)
  r.step(3)
}

/** `<os>`, `<os>.new` and `<os>.old` as the next start judges them (`layoutOf`'s, with the bash system's names), for
 *  `recoveryOf`. */
function bashLayoutOf(r: bash.BashRow, root: Root): Layout {
  const dir = (suffix: '' | '.new' | '.old'): string => `${osDirOf(r, root)}${suffix}`
  const v = (suffix: '' | '.new' | '.old'): string | null => markerOf(dir(suffix))?.version ?? null
  return { win: stateOf(dir('')), next: stateOf(dir('.new')), old: stateOf(dir('.old')), versions: { win: v(''), next: v('.new'), old: v('.old') } }
}
/** XF-RM's points by MOMENT_CASES' names (RM-1d: the delete of `.old`). */
const XF_RM_CASES: Record<bash.KillPoint, Moment> = { '1a': '1a', '1b': '1b', '1c': '1c', '1d': '1d-old' }

/**
 * One XF-RM try at `point` (T11.3m RM-a to RM-e, T11.3l 6.10 W-a to W-d): the verdict (`bashVerdict`), a watcher on the
 * engine folder's picture every 5 ms (bash.enginePicture), Install the AI engine again in the network window, and at
 * the watcher's trigger (bash.momentTrigger; RM-1a TAR_LEAD_MS later, while tar writes) the start's whole process group
 * killed (`killGroup`: the lists' `pkill -9 -x HilbertRaum; pkill -9 -x tar`). The picture once the group is gone is a
 * hit or a miss (bash.momentHit, the lists' pictures). Then the next start: its recovery line as `recoveryOf` says, no
 * `.new` or `.old` within 60 s, `<os>/` whole under vAp's marker, every marked copy's files as their marker records.
 * A try whose job ended before its trigger is a miss with no kill. Answers whether the try hit.
 */
async function xfRmTry(r: bash.BashRow, root: Root, point: bash.KillPoint, t: number): Promise<boolean> {
  const os = engineOsOf(r)
  const dir = llamaDir(root)
  const label = `XF-RM ${point} try ${t}`
  const { app, back } = await bashVerdict(r, root, VAP)
  const tree = bash.treeOf(app.mainPid)
  const strike: { fired: number | null; at: number | null; alive: boolean } = { fired: null, at: null, alive: false }
  let lead: NodeJS.Timeout | null = null
  const kill = (): void => {
    if (strike.at !== null) return
    strike.alive = r.killGroup(app)
    strike.at = Date.now()
  }
  const watch = setInterval(() => {
    if (strike.fired !== null || !bash.momentTrigger(point, bash.enginePicture(dir, os))) return
    strike.fired = Date.now()
    clearInterval(watch)
    if (point === '1a') lead = setTimeout(kill, TAR_LEAD_MS)
    else kill()
  }, 5)
  const stopWatch = (): void => {
    clearInterval(watch)
    if (lead !== null) clearTimeout(lead)
  }
  watchers.add(stopWatch)
  const t0 = Date.now()
  const last: { job: EngineJob | null } = { job: null }
  try {
    await netWindow(r, root, app, label, async () => {
      back()
      const id = started(await jobStart(r, app, REINSTALL)).jobId
      const until = Date.now() + MOMENT_MS
      while (strike.at === null && Date.now() < until) {
        const s = await page(app)
          .eval<EngineJob>(`window.api.getEngineJob(${JSON.stringify(id)})`, 30_000)
          .catch(() => null)
        if (s !== null) last.job = s
        if (s !== null && TERMINAL.includes(s.status) && strike.fired === null) break
        await nap(100)
      }
    })
  } finally {
    back()
    stopWatch()
  }
  if (strike.at === null) {
    r.note(`${label}: MOMENT MISSED, the watcher never fired (the job ${last.job === null ? 'not read' : `${last.job.status}${last.job.error === null ? '' : ` (${last.job.error})`}`}); no kill`)
    await r.quit(app)
    return false
  }
  const gone = Date.now() + hangBudgetMs(10_000)
  while (tree.some(bash.alivePid) && Date.now() < gone) await nap(50)
  const left = tree.filter(bash.alivePid)
  for (const pid of left) bash.killTree(pid)
  app.page?.close()
  app.page = null
  const picture = bash.enginePicture(dir, os)
  const hit = bash.momentHit(point, picture)
  const l = bashLayoutOf(r, root)
  r.note(
    `${label}: the watcher fired ${strike.fired! - t0} ms after the job\u{2019}s window opened, the group killed ${strike.at - strike.fired!} ms later (its main ${strike.alive ? 'alive' : 'gone already'}; ${left.length} process(es) left after it, killed); the picture ${JSON.stringify(picture)}: ${hit ? 'a hit' : 'a miss'}; the layout ${JSON.stringify(l)}`
  )
  for (const d of ['', '.new', '.old']) expect(markerMismatches(`${osDirOf(r, root)}${d}`), `${label}: a marker never stands over a short or other file (${os}${d})`).toEqual([])
  const want = recoveryOf(l)
  const next = await r.bare(root, VAP)
  await english(next)
  const log = await bashLogTail(next)
  await toShell(r, next)
  await setNetwork(page(next), false)
  if (want.line !== null) expect(log.some((x) => x.includes(want.line!)), `${label}: the next start\u{2019}s recovery line: ${want.line}`).toBe(true)
  const until = Date.now() + 60_000
  while ((fs.existsSync(`${osDirOf(r, root)}.new`) || fs.existsSync(`${osDirOf(r, root)}.old`)) && Date.now() < until) await nap(500)
  const after = bashLayoutOf(r, root)
  r.note(`${label}: after the next start ${JSON.stringify(after)} (expected ${String(want.version)})`)
  expect([after.win, after.versions.win, after.next, after.old], `${label}: the next start leaves ${os}/ whole under vAp\u{2019}s marker and no leftovers`).toEqual(['whole', want.version ?? pinsFrom(r).pin, 'absent', 'absent'])
  expect(markerMismatches(osDirOf(r, root)), `${label}: each file ${os}/\u{2019}s marker records, its sha256`).toEqual([])
  await r.quit(next)
  return hit
}

/**
 * XF-RM (round 4b-3; T11.3m RM-1a to RM-1d with RM-e, T11.3l 6.10; T11.0b Mc-7B's RM half): the engine swap killed at its
 * four points on an exFAT root, siblings beside `<os>/`. vAp's own install there (`exfatInstall`), the siblings, then
 * each point tried up to TRIES times (`xfRmTry`); a point not hit in TRIES tries is NOT REACHED in design.md §5.2's words
 * (`notReached`) and fails nothing. At the end `osChecks`.
 */
async function xfRm(r: bash.BashRow): Promise<void> {
  const root = await imageRoot(r)
  if (root === null) return
  const { app: first, log } = await bashOwnInstall(r, root, false)
  exfatInstall(r, root, log, 'XF-RM: vAp\u{2019}s own install')
  await r.quit(first)
  const siblings = bashSiblings(r, root)
  r.step(1)
  let step = 1
  for (const point of ['1a', '1b', '1c', '1d'] as const) {
    let hit = false
    for (let t = 1; t <= TRIES && !hit; t++) hit = await xfRmTry(r, root, point, t)
    r.run.fact(`part 8 XF-RM (${engineOsOf(r)}): RM-${point} ${hit ? 'hit' : 'NOT REACHED'} on exFAT`)
    if (!hit) notReached(r, `XF-RM ${point}`, MOMENT_CASES[XF_RM_CASES[point]])
    r.step(++step)
  }
  osChecks(r, root, siblings, 'XF-RM at its end')
}

/**
 * EI (design §2): the file way cut off while `win@<pin>.new` stands, first by a kill of vB's tree (its stub's pid), then by
 * a quit through the window. Each try: the job started, `.new` polled every 20 ms, the strike. vB's next start removes
 * the cut-off stage (no `.new`, no `.download`), says `interrupted` exactly when a stage stood, has no pin folder and
 * left `win\` byte-identical; the offer stands, and a re-install completes (the four checks). A moment not reached in
 * TRIES tries is written so (part 4's rule) and fails nothing; before another try the walk removes the install it let
 * finish (`resetPin`, its own root).
 */
async function ei(r: Row): Promise<void> {
  const ready = await updatedRoot(r, 'A')
  const root = ready.root
  let app = ready.app
  const files = await planArchives(r, app)
  const pin = toPins().pin
  const name = pinName(pin)
  const stage = join(llamaDir(root), `${name}.new`)
  const download = join(llamaDir(root), `${name}.download`)
  const pinDir = join(llamaDir(root), name)
  for (const strike of ['kill', 'quit'] as const) {
    let reached = false
    for (let t = 1; t <= TRIES && !reached; t++) {
      const before = engineFolders(llamaDir(root))
      const said = await filesJob(r, app, files)
      if (said.answer !== 'started') throw new Error(`EI ${strike} try ${t}: the file way did not start: ${JSON.stringify(said)}`)
      const until = Date.now() + testBudgetMs(10 * MIN)
      let seenAt: number | null = null
      while (Date.now() < until) {
        if (fs.existsSync(stage)) {
          seenAt = Date.now()
          break
        }
        if (fs.existsSync(pinDir) && !fs.existsSync(download)) break
        await nap(20)
      }
      if (seenAt !== null) {
        if (strike === 'kill') {
          await r.kill(app.stubPid, `EI try ${t}: vB\u{2019}s tree while ${name}.new stands`)
          const gone = Date.now() + 30_000
          while ((alive(app.mainPid) || alive(app.stubPid)) && Date.now() < gone) await nap(100)
          app.page?.close()
          app.page = null
        } else {
          const noted = r.notes.length
          await r.quit(app, 'close')
          if (r.notes.slice(noted).some((n) => n.includes('did not end within'))) r.note(`EI quit try ${t}: the window\u{2019}s close did not end vB within 60 s: the walk forced it (a kill, written so)`)
        }
      } else {
        await jobEnd(r, app, said.job.jobId, testBudgetMs(10 * MIN))
        await r.quit(app)
      }
      const cut = fs.existsSync(stage) || (fs.existsSync(download) && !fs.existsSync(pinDir))
      listing(r, root, `EI ${strike} try ${t} after the ${seenAt === null ? 'job\u{2019}s end' : strike}`)
      if (seenAt === null || (fs.existsSync(pinDir) && !cut)) {
        r.note(`EI ${strike} try ${t}: MOMENT MISSED (${seenAt === null ? `the install ended before ${name}.new was seen` : `the switch happened before the ${strike} landed`})`)
        resetPin(r, root, `EI ${strike} try ${t} missed`)
        app = (await engineStart(r, root, VB, `ei-${strike}-${t}-again`)).app
        continue
      }
      reached = true
      r.note(`EI ${strike} try ${t}: struck ${name}.new; a cut-off stage stood after it: ${cut}`)
      const next = await engineStart(r, root, VB, `ei-${strike}-next`)
      app = next.app
      const s = await engineState(app)
      r.note(`EI ${strike}: the next start\u{2019}s engine status ${JSON.stringify({ interrupted: s.interrupted, llama: llamaOf(s) })}`)
      expect([fs.existsSync(stage), fs.existsSync(download), fs.existsSync(pinDir)], `EI ${strike}: the next start leaves no .new, no .download, no pin folder`).toEqual([false, false, false])
      expect(s.interrupted ?? false, `EI ${strike}: interrupted, exactly when a cut-off stage stood`).toBe(cut)
      expect(engineFolders(llamaDir(root)).get('win'), `EI ${strike}: win\\ byte-identical`).toEqual(before.get('win'))
      expect(llamaOf(s)?.relation, `EI ${strike}: the offer stands again`).toBe('older')
      const again = engineFolders(llamaDir(root))
      await fileInstall(r, app, files)
      app = await fourChecks(r, root, app, again, `EI ${strike}: the re-install`)
      if (strike === 'kill') {
        await r.quit(app)
        resetPin(r, root, 'before the quit\u{2019}s tries')
        app = (await engineStart(r, root, VB, 'ei-quit')).app
      }
    }
    if (!reached) {
      r.note(`EI ${strike}: the moment was not reached in ${TRIES} tries (written so, part 4\u{2019}s rule)`)
      r.run.fact(`part 8 EI: the ${strike}\u{2019}s moment (${name}.new standing) not reached in ${TRIES} tries`)
    }
    r.step(strike === 'kill' ? 3 : 4)
  }
}

/**
 * EG (design §2): "Go back" after a pin-folder install. The file way installs `win@<pin>` (the four checks); Go back to
 * vAp (GB1's way): Go back leaves `win@<pin>` byte-identical; vAp runs its own pin from `win\` (F-31: release 1 reads only
 * its own pin's folders; the box: its server's path and a start to health, `oldEngineStarts`); then the forward re-import
 * of U-B: vB starts on `win@<pin>` with no offer, no job and no work folder, every engine folder byte-identical.
 */
async function eg(r: Row): Promise<void> {
  const { root, app } = await updatedRoot(r, 'A', { model: modelHere() })
  const pin = toPins().pin
  const files = await planArchives(r, app)
  const before = engineFolders(llamaDir(root))
  await fileInstall(r, app, files)
  const vb = await fourChecks(r, root, app, before, 'EG: the install')
  const installed = engineFolders(llamaDir(root))
  r.step(3)
  // 4 Go back to vAp.
  await goBackToVap(r, root, vb, installed)
  r.step(4)
  // 5 vAp on its own pin from win\.
  const { app: vap } = await engineStart(r, root, VAP, 'vAp-after-go-back')
  const s = await engineState(vap)
  r.note(`vAp after Go back: ${JSON.stringify({ afterUpdate: s.afterUpdate, llama: llamaOf(s) })}`)
  expect([llamaOf(s)?.relation, llamaOf(s)?.installed], 'vAp after Go back: its own pin, current').toEqual(['current', fromPins().pin])
  if (modelHere()) {
    await oldEngineStarts(r, vap)
    expect(await serverFolders(r, root), 'vAp\u{2019}s server runs from win\\').toEqual(['win'])
    await page(vap).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  } else r.note('no model here (a runner): vAp\u{2019}s server is not started (rulings 3 fact 1)')
  expect(engineFolders(llamaDir(root)), 'vAp reads and writes no engine folder').toEqual(installed)
  r.step(5)
  // 6 the forward re-import: vB on its pin folder, no offer, no job.
  const { ap } = await apUpdate(r, root, vap)
  await r.quit(ap)
  const watch = watchEngineFolders(llamaDir(root), 'win', pin)
  watchers.add(() => void watch.stop())
  const { app: vb2 } = await engineStart(r, root, VB, 'vB-again')
  const s2 = await engineState(vb2)
  await nap(10_000)
  const seen = watch.stop()
  expect([llamaOf(s2)?.relation, llamaOf(s2)?.installed], 'vB after the re-import: its pin, current (no offer)').toEqual(['current', pin])
  expect([seen.download, seen.newFolder, seen.others], 'vB after the re-import: no job, no work folder').toEqual([null, null, []])
  const again = await page(vb2).eval<{ problems: EngineProblemSeen[] }>('window.api.recheckEngine()', 120_000)
  expect(again.problems.filter((x) => x.family === 'llama_cpp'), 'vB after the re-import: Check again').toEqual([])
  expect(engineFolders(llamaDir(root)), 'after the re-import every engine folder is byte-identical').toEqual(installed)
  r.step(6)
}
/** EG's Go back from vB to vAp (GB1's way): the card, the press, the apply in reverse to its start of vAp, its lines and
 *  the root as GB1 reads them, every engine folder byte-identical (`installed`); the AP vAp quit. PF-KILL's (ii) walks
 *  it too. */
async function goBackToVap(r: Row, root: Root, vb: AppRun, installed: ReadonlyMap<string, ReadonlyMap<string, string>>): Promise<void> {
  expect(await goBackOf(vb), 'status.drive.goBack under vB').toEqual({ version: VAP })
  r.note(`the card: ${await goBackCard(vb, VAP)}`)
  const p = await pressRestart(r, root, vb, 'U-B', { label: goBackButton(VAP), title: goBackTitle(VAP) })
  const w = applyWriter(VB)
  const end = await r.waitLine(root, p.f.offset, (l) => isLine(l, w, 'start', `os=win32 version=${VAP}`) || (isLine(l, w, 'result') && !l.includes(' code=went-back')), 6 * MIN)
  if (end === null || !isLine(end, w, 'start')) throw new Error(`the apply in reverse did not start vAp: ${String(end)}`)
  const until = Date.now() + 60_000
  while (fs.existsSync(at(root, 'updates', 'applying')) && Date.now() < until) await nap(200)
  p.stop()
  expect(backApplyLinesOf(lines(r, p), 'win32'), 'the apply\u{2019}s lines in reverse').toEqual(backApplyLines('win32', VAP))
  expect(backRootProblems(root, 'win32', { to: VAP }), 'the root after Go back').toEqual([])
  expect(engineFolders(llamaDir(root)), 'Go back leaves every engine folder byte-identical').toEqual(installed)
  const apA = await r.appFrom(root, exeName(VAP), p.at, 'AP')
  await r.quit(apA)
}

/**
 * EP (design §2; the box): the pin change on the USB 3 stick (leg E, HILBERTRAUM_UPDATE_WALK_STICK), the file way with
 * the network off, the model on the root. The four checks, then the model on b12110 with one answer and its server's
 * path in `win@<pin>` (Win32_Process). A file the security program takes fails the row by its name (K-O6: reported,
 * never worked around); its state since the row began is noted.
 */
async function ep(r: Row): Promise<void> {
  if (!modelHere()) throw new Error(`EP needs ${MODEL_VARIABLE} (the box: a model answers on b12110)`)
  const { root, app } = await updatedRoot(r, 'E', { model: true })
  const pin = toPins().pin
  const files = await planArchives(r, app)
  const before = engineFolders(llamaDir(root))
  const watch = watchEngineFolders(llamaDir(root), 'win', pin)
  watchers.add(() => void watch.stop())
  await fileInstall(r, app, files)
  const seen = watch.stop()
  r.note(`EP: the work folders seen (50 ms polls): ${JSON.stringify(seen)}`)
  expect(seen.others, 'EP: no other name beside the pin folder\u{2019}s work folders').toEqual([])
  r.step(3)
  const vb = await fourChecks(r, root, app, before, 'EP')
  await modelOk(r, vb, 'EP: vB on b12110')
  const servers = await serverFolders(r, root)
  r.note(`EP: the llama-servers run from ${servers.join(', ') || 'nowhere'}`)
  expect(servers.length > 0 && servers.every((s) => s === pinName(pin) || s === `${pinName(pin)}\\cpu`), `EP: vB\u{2019}s server runs from ${pinName(pin)}`).toBe(true)
  await appLog(r, vb, 'end')
  r.note(`EP: the security program since the row began: ${await securityState(r.ps, r.started)}`)
  r.step(4)
}

/** A root as Linux's start finds it: the W3 copy as a Root of its own (never in the row's roots: the walk removes it). */
const copyRoot = (root: Root, copy: string): Root => ({ ...root, dir: copy, path: `${copy}\\`, letter: null, kept: undefined })
/** W3's copy in the run folder, removed by the walk at the row's end (it is no root of the row). */
function dropCopy(r: Row, copy: string): void {
  if (!fs.existsSync(copy)) return
  checkPlace(copy, 'delete')
  fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  r.note(`W3: the copy ${redact(copy)} removed`)
}
/** MS and MS-K's root on the USB 3 stick: vAp of every system U-F carries at its root name (`suffix`: TC-E's three). */
function msRoot(r: Row, uF: NonNullable<BuildsManifest['uF']>, suffix = ''): Root {
  const root = r.root('E', { exe: 'vAp', suffix })
  for (const o of uF.others) fs.copyFileSync(o.vAp.file, at(root, OTHER_APP_NAME[o.system](VAP)), fs.constants.COPYFILE_EXCL)
  r.note(`the root holds vAp for win32${uF.others.map((o) => `, ${o.system}`).join('')}`)
  return root
}

/**
 * MS (design §3 as ruled: MS-C, W3): one root of three systems on the USB 3 stick (two when no macOS build came), with
 * stand-ins in `runtime\llama.cpp\linux` and `mac` (D:'s are empty). Windows: vAp imports U-F, the apply replaces every
 * system's app, vB installs its pin by the file way (the four checks). Then W3: the root copied to C: byte for byte and
 * Linux vB started there in WSL to its confirmation; `config\drive-release.json` removed from the stick's root (H3's
 * trick), copied again, Linux's start runs (2a), which verifies the envelope. The stand-ins stay byte-identical. Without
 * U-F the row is MS NOT WALKED with part 0's reason. Its named limit: Linux runs on the C: copy through /mnt/c.
 * P11b T11.0b (A2): with KIT_VARIABLE set its root is `MS-kit`, kept when the row reaches its end (CLEAN records its
 * tree's digest, `kitKeep`): the travel stick's `after-engine\`. A failed row's root goes as any other.
 */
async function ms(r: Row): Promise<void> {
  const m = walk.manifest
  if (m.uF === null || !m.uF.others.some((o) => o.system === 'linux')) {
    r.note(`MS NOT WALKED: ${m.uF === null ? m.multi : 'U-F carries no Linux app'}`)
    r.run.fact(`part 8 MS NOT WALKED: ${m.uF === null ? m.multi : 'U-F carries no Linux app'}`)
    return
  }
  const kit = kitRequested(walk.part)
  const kitThere = kit ? kitStands('after-engine', walk.run.id) : null
  if (kitThere !== null) throw new Error(`MS (${KIT_VARIABLE}): ${kitThere}`)
  const uF = m.uF
  const { root, app } = await updatedMsRoot(r, uF, kit ? KIT_ROOTS['after-engine'].folder.slice(r.name.length) : '')
  const files = await planArchives(r, app)
  const before = engineFolders(llamaDir(root))
  await fileInstall(r, app, files)
  const vb = await fourChecks(r, root, app, before, 'MS: the Windows install')
  await r.quit(vb)
  const stands = new Map([...engineFolders(llamaDir(root))].filter(([n]) => n === 'linux' || n === 'mac'))
  r.step(3)
  // 4 W3: Linux vB on the copy, to its confirmation.
  const linuxLine = (copy: string, offset: number, event: string, rest: string, what: string, ms: number): Promise<string> =>
    line(r, copyRoot(root, copy), offset, (l) => l.startsWith(`${appWriter} linux ${event} `) && l.includes(rest), what, ms)
  const copy1 = join(walk.run.dir, 'ms-linux-1')
  const copy2 = join(walk.run.dir, 'ms-linux-2')
  try {
    r.note(`W3: ${copyForWsl(root.dir, copy1)} entries copied to ${redact(copy1)}, byte-identical`)
    const off1 = logLines(copyRoot(root, copy1)).length
    const s1 = await r.wslStart(root.dir, copy1)
    try {
      r.note(await linuxLine(copy1, off1, 'confirmed', `version=${VB}`, 'Linux vB\u{2019}s confirmation', 5 * MIN))
    } finally {
      r.wslKill(s1.pid, 'MS: Linux vB confirmed')
    }
    r.step(4)
    // 5 H3's trick on the stick's root, a new copy: Linux's (2a) verifies the envelope of every app.
    fs.rmSync(at(root, 'config', 'drive-release.json'))
    r.note(`W3: ${copyForWsl(root.dir, copy2)} entries copied to ${redact(copy2)}, byte-identical`)
    const off2 = logLines(copyRoot(root, copy2)).length
    const s2 = await r.wslStart(root.dir, copy2)
    let reverified = ''
    try {
      reverified = await linuxLine(copy2, off2, 'reverified', `version=${VB}`, 'Linux\u{2019}s (2a)', 5 * MIN)
    } finally {
      r.wslKill(s2.pid, 'MS: Linux\u{2019}s (2a) read')
    }
    r.note(`MS: Linux\u{2019}s (2a): ${reverified}`)
    expect(untimed(reverified), 'MS: Linux\u{2019}s (2a): every app, verified').toMatch(new RegExp(` apps=${uF.systems.length} .*damaged=0 envelope=verified$`))
    for (const [where, dir] of [['the stick', llamaDir(root)], ['the Linux copy', join(copy2, 'runtime', 'llama.cpp')]] as const) {
      expect(new Map([...engineFolders(dir)].filter(([n]) => n === 'linux' || n === 'mac')), `MS: the linux and mac stand-ins byte-identical (${where})`).toEqual(stands)
    }
    for (const o of uF.others) expect(fileSha(at(root, OTHER_APP_NAME[o.system](VB))), `MS: the ${o.system} app is U-F\u{2019}s`).toBe(o.vB.sha256)
    r.note('MS: a named limit: Linux started on the C: copy through /mnt/c, not on the stick\u{2019}s exFAT (W3)')
    r.step(5)
    if (kit) {
      root.kept = true
      root.kit = 'after-engine'
      r.note(`MS (${KIT_VARIABLE}): the root ${redact(root.dir)} is kept for the travel stick as after-engine; CLEAN records its tree`)
    }
  } finally {
    dropCopy(r, copy1)
    dropCopy(r, copy2)
  }
}
/** MS's root (`msRoot`, `suffix` its name's end) with the stand-ins and vAp's b9849, updated by U-F, vB started again with
 *  the offer standing; the apply replaced every system's app. */
async function updatedMsRoot(r: Row, uF: NonNullable<BuildsManifest['uF']>, suffix = ''): Promise<{ root: Root; app: AppRun }> {
  const root = msRoot(r, uF, suffix)
  for (const os of ['linux', 'mac']) {
    fs.mkdirSync(join(llamaDir(root), os), { recursive: true })
    fs.writeFileSync(join(llamaDir(root), os, 'hr-walk-stand-in.txt'), `A stand-in of the ${os} engine (MS: byte-identical after every start).\n`, { flag: 'wx' })
  }
  const vap = await apEngine(r, root)
  r.step(1)
  const { p, ap } = await apUpdate(r, root, vap, true)
  const reverified = hookLinesOf(lines(r, p), 'win32')[0] ?? ''
  expect(reverified, 'MS: Windows\u{2019} (2a), every app verified').toMatch(new RegExp(` apps=${uF.systems.length} .*damaged=0 envelope=verified$`))
  for (const o of uF.others) {
    expect(fileSha(at(root, OTHER_APP_NAME[o.system](VB))), `MS: the ${o.system} app replaced by U-F\u{2019}s`).toBe(o.vB.sha256)
    expect(fs.existsSync(at(root, OTHER_APP_NAME[o.system](VAP))), `MS: the ${o.system} vAp moved out`).toBe(false)
  }
  await r.quit(ap)
  const { app } = await engineStart(r, root, VB, 'vB')
  await expectOffer(r, app)
  r.step(2)
  return { root, app }
}

/**
 * MS-K (K-O3, rulings 3): the Windows-to-Linux resume on MS's root of three systems. The Windows apply of U-F is held at
 * its in-move (the staged vB held, share none) and killed once the root's vAp moved out (J3; a Windows kill in place of
 * the pull); the root copied to C: (W3) and Linux's start file resumes the update in WSL: apply.sh ends it applied and
 * Linux vB confirms. Without U-F: MS NOT WALKED. Its named limit: Linux resumes on the C: copy through /mnt/c, not on the
 * stick's exFAT.
 * P11b T11.0b (A2): with KIT_VARIABLE set the parked root is first copied to `MS-K-kit` in the stick's walk run folder,
 * compared byte for byte and its tree's digest recorded (`copyForKit`, `kitKeep`): the travel stick's `resume\`. It is
 * kept whatever the Linux resume then does (it holds the state before it), and never deleted by the walk.
 */
async function msK(r: Row): Promise<void> {
  const m = walk.manifest
  if (m.uF === null || !m.uF.others.some((o) => o.system === 'linux')) {
    r.note(`MS NOT WALKED (MS-K): ${m.uF === null ? m.multi : 'U-F carries no Linux app'}`)
    r.run.fact(`part 8 MS-K NOT WALKED: ${m.uF === null ? m.multi : 'U-F carries no Linux app'}`)
    return
  }
  const kit = kitRequested(walk.part)
  const kitThere = kit ? kitStands('resume', walk.run.id) : null
  if (kitThere !== null) throw new Error(`MS-K (${KIT_VARIABLE}): ${kitThere}`)
  const uF = m.uF
  const root = msRoot(r, uF)
  const { app } = await engineStart(r, root, VAP, 'vAp')
  await page(app).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
  await importUpdate(r, root, app, 'U-B', { file: uF.file })
  await lockNow(app)
  r.step(1)
  // K3's park after the out-move (J3): the staged vB held, the apply parked at its in-move, then killed.
  const hold = await r.hold(at(root, 'updates', 'staging', VB, 'files', exeName(VB)), 'ReadWrite')
  const p = await pressRestart(r, root, app, 'U-B', { from: 'vAp', uF: true })
  assertH(r, p)
  const cmd = await applyCmd(r)
  await line(r, root, p.f.offset, (l) => isLine(l, applyWriter(VB), 'moved', `os=win32 dir=out version=${VAP}`), 'moved dir=out', 200_000)
  await quiet(r, root, 2000, 'J3')
  expect(checkJ3(p.f, lines(r, p)), 'J3').toEqual([])
  await endApply(r, cmd, 'MS-K: the Windows kill in place of the pull')
  await hold.release()
  p.stop()
  expect(checkJ3(p.f, lines(r, p)), 'J3 after the kill').toEqual([])
  r.step(2)
  // P11b T11.0b (A2): the parked root kept for the travel stick, before the WSL resume.
  if (kit) {
    const kept = copyForKit(root.dir, walk.run.id)
    r.run.fact(kitFact(walk.part, 'resume', kept, kitKeep('resume', kept, walk.run.id)))
    r.note(`MS-K (${KIT_VARIABLE}): the parked root copied to ${redact(kept)}, byte-identical, kept for the travel stick as resume`)
  }
  // 3 W3: the copy, then Linux's start file resumes in WSL.
  const copy = join(walk.run.dir, 'ms-k-linux')
  try {
    r.note(`W3: ${copyForWsl(root.dir, copy)} entries copied to ${redact(copy)}, byte-identical`)
    const cr = copyRoot(root, copy)
    const off = logLines(cr).length
    const s = await r.wslStart(root.dir, copy)
    try {
      const w = applyWriter(VB)
      const end = await line(r, cr, off, (l) => l.startsWith(`${w} linux result `), 'the Linux apply\u{2019}s result', 10 * MIN)
      r.note(`MS-K: Linux\u{2019}s resume: ${end}`)
      expect(end, 'MS-K: the Linux resume ends applied').toContain(' code=applied')
      r.note(await line(r, cr, off, (l) => l.startsWith(`${appWriter} linux confirmed version=${VB}`), 'Linux vB\u{2019}s confirmation', 5 * MIN))
    } finally {
      r.wslKill(s.pid, 'MS-K: Linux vB confirmed')
    }
    const linux = uF.others.find((o) => o.system === 'linux')!
    expect(fileSha(join(copy, OTHER_APP_NAME.linux(VB))), 'MS-K: the copy\u{2019}s Linux app is U-F\u{2019}s').toBe(linux.vB.sha256)
    // T11.6 fix 6, record §5.7 on the copy: Linux's confirmation keeps unconfirmed.txt (naming vB) while a system with an
    // app at the copy's top lacks its confirmed/<vB>_<os> (Windows and macOS never started vB there). Only that way is
    // asserted: the start was ended right after its confirmed line, so a delete that was due may not have run yet.
    expect(fs.existsSync(at(cr, 'updates', 'confirmed', `${VB}_linux`)), 'MS-K: confirmed/<vB>_linux on the copy').toBe(true)
    const unconfirmedOn = (rootSystemsOf(cr) ?? []).filter((s) => !fs.existsSync(at(cr, 'updates', 'confirmed', `${VB}_${s}`)))
    r.note(`MS-K: on the copy, the systems without confirmed/<vB>_<os>: ${unconfirmedOn.join(', ') || 'none'}; unconfirmed.txt names ${String(unconfirmedVersion(cr))}`)
    if (unconfirmedOn.length > 0) expect(unconfirmedVersion(cr), `MS-K: unconfirmed.txt stays on the copy, naming vB (${unconfirmedOn.join(', ')} unconfirmed)`).toBe(VB)
    evidence(r, 'linux-log', logLines(cr).slice(off))
    r.note(`MS-K: the copy\u{2019}s Windows app after the Linux resume: ${fileSha(join(copy, exeName(VB))) === m.vB.sha256 ? 'vB' : 'not vB'} (recorded)`)
    r.note('MS-K: a named limit: Linux resumed on the C: copy through /mnt/c, not on the stick\u{2019}s exFAT (W3)')
    r.step(3)
  } finally {
    dropCopy(r, copy)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// P11b T11.6 round 4b-1 (T11.0b draft.md §4; rulings 3 K-O1 (2), K-O6; the owner's C39): part 6's pin-folder rows (PF-*)
// on the USB 3 stick (leg TE, HILBERTRAUM_UPDATE_WALK_TIMING_E's scanned E:) and part 8's timing rows TC-E and TB-E (spike
// 6's parts A and B), the box's only (a bash host refuses each by name). A PF root is part 8's (`pfRoot`: vAp with b9849,
// U-B to vB, whose jobs write `win@b12110` and never `win\`, record §6.6), the model on it; part 6's own means (RM-2b's,
// RM-2e's, RM-3a's, Δ61-3's and D61-4's holds, watchers and screens) act on the pin folder and its work folders, and the
// engines come from the rows' own installs (b12110; b9849 only through vAp). Every PF row reads r1-4 (`pinInside`) and
// records K-O6: the owner's Norton exception (`avStart`), and a file a marker records gone from a copy the walk did not
// touch, or a job that failed while Norton logged, stops the row (`avStop`, `avJob`: stopped, never a pass), written with
// what the walk saw; it is never worked around. A moment is tried three times; one missed is written so (part 4's rule).
// PF-PACK is not built (a ruling is asked: kiwix-tools' Windows archive comes from download.kiwix.org, outside C39).

/** K-O6: the owner's Norton exception for the walk's folders, recorded at a row's start (G0 refused a value not stated). */
function avStart(r: Row): void {
  if (engineSince === 0) engineSince = Date.now()
  r.note(`K-O6: the owner\u{2019}s Norton exception for the walk\u{2019}s folders: ${avException()} (${AV_EXCEPTION_VARIABLE})`)
}
/** K-O6: the security program's state since the row began, and the count of its events in it: Norton's detections and the
 *  Application log's Norton-family events, never a scan alone (`securityRead`). */
async function avSeen(r: Row): Promise<{ state: string; events: number }> {
  return securityRead(r.ps, r.started)
}
/** K-O6: a file a marker records gone or changed in `dirs` (and their `cpu\` nets), copies the walk did not touch, stops the
 *  row: recorded with the security program's state since the row began, never worked around. */
async function avStop(r: Row, dirs: readonly string[], what: string): Promise<void> {
  const gone = dirs.flatMap((d) => [d, join(d, 'cpu')].flatMap((x) => markerMismatches(x).map((k) => `${basename(d)}${x === d ? '' : '\\cpu'}\\${k}`)))
  if (gone.length === 0) return
  const seen = await avSeen(r)
  r.note(`K-O6 STOP (${what}): ${gone.join(', ')} gone or changed under a marker in a copy the walk did not touch; the security program since the row began: ${seen.state}`)
  r.run.fact(`part ${walk.part} ${r.name}: K-O6 stop (${what}): ${gone.join(', ')}`)
  throw new StopAfter(`${r.name}: K-O6: ${gone.join(', ')} gone or changed (${what}): a quarantine or a block, recorded and never worked around`)
}
const AV_NOT_TIED = 'none of them is tied to this job (Norton\u{2019}s log names no file), so read the job\u{2019}s own error first: it may be the app\u{2019}s fault'
/** K-O6: a job that should have ended done and did not, while Norton raised a detection (or its family logged) since the
 *  row began, stops the row (recorded); without such an event the row's own check fails on it. A scan is none, so a
 *  failed job Norton only looked at still fails, and a job that ended done passes here whatever Norton logged. Norton's
 *  log names no file for a detection, so nothing ties one to this job: the note and the stop say so, for whoever files it. */
async function avJob(r: Row, job: EngineJob | { refused: string }, what: string): Promise<void> {
  if (!('refused' in job) && job.status === 'done') return
  const seen = await avSeen(r)
  r.note(`K-O6 (${what}): the job ${'refused' in job ? `was refused: ${job.refused}` : `ended ${job.status} (${String(job.error)}${job.fileEnd ? `; ${JSON.stringify(job.fileEnd)}` : ''})`}; the security program since the row began: ${seen.state}${seen.events === 0 ? '' : `; ${AV_NOT_TIED}`}`)
  if (seen.events === 0) return
  r.run.fact(`part ${walk.part} ${r.name}: K-O6 stop (${what}): the job did not end done, ${seen.events} Norton detections and events (${AV_NOT_TIED})`)
  throw new StopAfter(`${r.name}: K-O6: ${what} did not end done while the security program logged ${seen.events} events: recorded, never worked around; ${AV_NOT_TIED}`)
}
/** r1-4 (T8.8 r1 :152-153): `name` (the pin folder by default) reads inside `runtime\llama.cpp`, spelled as the app spells
 *  the root (its subst letter); the real path the medium answers is noted. */
function pinInside(r: Row | bash.BashRow, root: Root, name = pinName(toPins().pin)): void {
  const read = realInside(at(root, 'runtime', 'llama.cpp'), name)
  r.note(`r1-4: ${name} reads ${read.verdict} (realpathSync.native: ${read.real === null ? 'none' : redact(read.real)})`)
  expect(read.verdict, `r1-4: ${name} reads inside runtime\\llama.cpp`).toBe('inside')
}
/** A PF row's root on E: (leg TE): `updatedRoot`'s, the model on it (part 6's roots all carry it). */
async function pfRoot(r: Row): Promise<{ root: Root; app: AppRun }> {
  if (!modelHere()) throw new Error(`${r.name} needs ${MODEL_VARIABLE} (part 6\u{2019}s roots carry the model)`)
  avStart(r)
  return updatedRoot(r, 'TE', { model: true })
}
/** A file way job (`files`, C39's archives, the network off) to its end; K-O6 read on a job that did not end done. */
async function pfFileJob(r: Row, app: AppRun, files: readonly string[], what: string): Promise<EngineJob> {
  const said = await filesJob(r, app, files)
  if (said.answer !== 'started') throw new Error(`${what}: the file way did not start: ${JSON.stringify(said)}`)
  const job = await jobEnd(r, app, said.job.jobId, testBudgetMs(15 * MIN))
  await avJob(r, job, what)
  return job
}
/** vB's pin folder by the file way, then K-O6's read of it, the four checks against every engine folder but the pin's own
 *  name now (a leftover of it is replaced), and r1-4. Answers the fresh start. */
async function pfInstall(r: Row, root: Root, app: AppRun, files: readonly string[], what: string): Promise<AppRun> {
  const name = pinName(toPins().pin)
  const before = new Map([...engineFolders(llamaDir(root))].filter(([n]) => n !== name))
  const job = await pfFileJob(r, app, files, what)
  expect([job.status, job.way, job.fileEnd ?? null, job.ignored ?? []], `${what}: the file job`).toEqual(['done', 'file', null, []])
  await avStop(r, [join(llamaDir(root), name)], what)
  const fresh = await fourChecks(r, root, app, before, what)
  pinInside(r, root)
  return fresh
}
/** A download-way job (`request`) in a network window (C39: github.com only; its plan logged by the caller), to its end. */
const netJob = (r: Row, root: Root, app: AppRun, request: object, what: string): Promise<EngineJob | { refused: string }> =>
  netWindow(r, root, app, what, async () => {
    const said = await jobStart(r, app, request)
    return 'refused' in said ? said : jobEnd(r, app, said.jobId, testBudgetMs(30 * MIN))
  })
/** The pin folder's "files damaged" verdict (T8.8 E13): LIB moved out of `win@<P>\` (within the root), the engine status
 *  read (readEngineStatus reports it, `pinFolder`), LIB moved back; with `keep`, LIB stays away and the answer moves it
 *  back (call it in a `finally`; a pin folder that holds a LIB again, or is gone, keeps the moved one in the aside
 *  folder, noted). The session keeps the verdict until a program it is about runs (a healthy start or the device probe:
 *  engine-load.ts clearEngineProblemFor, #530/#655), so **Install the AI engine again** of the pin folder is admitted
 *  (registerEngineIpc `repairable`) while it stands. */
async function pinVerdict(r: Row, root: Root, app: AppRun, label: string, keep = false): Promise<() => void> {
  const dir = join(llamaDir(root), pinName(toPins().pin))
  const away = join(root.dir, 'hr-walk-aside', label, LIB)
  fs.mkdirSync(dirname(away), { recursive: true })
  fs.renameSync(join(dir, LIB), away)
  const back = (): void => {
    if (!fs.existsSync(away)) return
    if (fs.existsSync(dir) && !fs.existsSync(join(dir, LIB))) fs.renameSync(away, join(dir, LIB))
    else r.note(`${label}: ${LIB} stays in hr-walk-aside\\${label} (${basename(dir)}\\ ${fs.existsSync(dir) ? 'holds one again' : 'is gone'})`)
  }
  try {
    await engineState(app)
    const problems = await problemsOf(app)
    r.note(`${label}: the pin folder\u{2019}s verdict (${LIB} moved away${keep ? ', kept away until the request has run' : ''}): ${JSON.stringify(problems)}`)
    expect(problems.some((p) => p.family === 'llama_cpp' && p.reason === 'files-damaged' && p.pinFolder === true && p.afterInstall !== true), `${label}: the pin folder\u{2019}s "files damaged" verdict`).toBe(true)
  } catch (err) {
    back()
    throw err
  }
  if (keep) return back
  back()
  return () => undefined
}
/** P11b T11.6 fix 6 (round 5's PF-HOLD (ii)): no model start of the app in flight, then the runtime stopped, before a
 *  pin-folder verdict. A workspace that has used a model starts it again at every unlock (`autoStartActiveModel`, on by
 *  default: src/shared/types.ts:750; registerModelIpc.ts maybeAutoStartActiveModel), from the folder the lookup picks;
 *  its healthy start drops a verdict about its own program (sidecar.ts:924 → engine-load.ts:458
 *  clearEngineProblemFor), which then refuses the reinstall ("There is nothing to repair"). */
async function runtimeStopped(r: Row, app: AppRun, label: string, ms = 5 * MIN): Promise<void> {
  const s = await page(app).run<RunSeen>(
    `const t0 = Date.now(); for (;;) { const s = await window.api.getRuntimeStatus(); if ((s.startingModelId == null && s.startRequested !== true) || Date.now() - t0 > ${ms}) return s; await w.sleep(250) }`,
    ms + MIN
  )
  r.note(`${label}: the runtime before the verdict: ${s.running ? `running ${String(s.modelId)}` : 'not running'}${s.healthy ? ', healthy' : ''} on ${String(s.backend)}${s.startingModelId != null || s.startRequested === true ? ' (a start still in flight at the bound)' : ''}; stopped`)
  await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
}
/** The counts an update.log line carries (`removed=`, `failed=`, `written=`, `kept=`); null for no line. */
const countsOf = (line: string | null): Record<string, number> | null =>
  line === null ? null : Object.fromEntries([...untimed(line).matchAll(/ (removed|failed|written|kept)=(\d+)/g)].map((m) => [m[1]!, Number(m[2])]))
/** The chat servers' folders the row's processes run from (`serverFolders`), the walk's own server by hand left out. */
async function chatFrom(r: Row, root: Root, label: string, except = 0): Promise<string[]> {
  const servers = await serverFolders(r, root, except)
  r.note(`${label}: the chat server runs from ${servers.join(', ') || 'nowhere'}`)
  return servers
}
const runsFrom = (servers: readonly string[], name: string): boolean => servers.length > 0 && servers.every((s) => s === name || s === `${name}\\cpu`)
/** A PF row's end: the listing, K-O6's read of `win\` and the pin folder, r1-4, the model on b12110 with one answer from
 *  the pin folder (Win32_Process's path), the log saved, the security program noted. */
async function pfEnd(r: Row, root: Root, app: AppRun): Promise<void> {
  const name = pinName(toPins().pin)
  listing(r, root, 'at the row\u{2019}s end')
  await avStop(r, [winDir(root), join(llamaDir(root), name)], 'the row\u{2019}s end')
  pinInside(r, root)
  await modelOk(r, app, `${r.name}: the row\u{2019}s end on ${toPins().pin}`)
  expect(runsFrom(await chatFrom(r, root, `${r.name}: the row\u{2019}s end`), name), `${r.name}: the chat server runs from ${name}`).toBe(true)
  await appLog(r, app, 'end')
  r.note(`${r.name}: the security program since the row began: ${(await avSeen(r)).state}`)
  await r.quit(app)
}

/**
 * PF-HOLD (draft §4; T8.8 r1 :148 r1-1, r5 :135 r5-2, r6 :104 r6-4): the switch's step (c) meets a standing `win@<P>` that
 * cannot go. (i) RM-3a's means: a llama-server started by hand from `win@<P>\`, then **Install the AI engine again** of the
 * pin folder (`pinVerdict`; the download in a network window, C39): the removal's 12 s of retries (engine-pins.ts
 * removePinFolderTree), then `filesInUse`; `.new` and `.download` gone, `win@<P>` left without its marker (m4: the marker
 * goes first), `win\` byte-identical; the offer stands again and the Kit's chat server then runs from `win\` (b9849, to
 * health only); the server ended, the file way heals it (the four checks). (ii) The same with a share-None hold on a
 * library in `win@<P>\` (`ggml.dll` where the build has one), `ggml-base.dll` kept away until the request has run (T11.6
 * fix 6: the verdict stands; before each verdict the runtime is stopped, `runtimeStopped`). (iii) Step (5a): a share-None
 * hold in an older pin folder `win@b9849\` (the walk's copy of `win\`) at vB's start: `engines-pruned removed=0
 * failed=1`; the next start without the hold `removed=1 failed=0`. On a walk root W's envelope
 * (`updates\applied\<vAp>.dsse.json`) is never kept, so the prune keeps every pin folder (engine-pins.ts
 * previousEnginePins); vAp is set aside from `updates\previous\` for (iii) (W none: no limit) and put back.
 */
async function pfHold(r: Row): Promise<void> {
  const ready = await pfRoot(r)
  const root = ready.root
  const name = pinName(toPins().pin)
  const pinDir = join(llamaDir(root), name)
  const files = await planArchives(r, ready.app)
  let app = await pfInstall(r, root, ready.app, files, 'PF-HOLD: the first install')
  r.step(3)
  for (const variant of ['server', 'held DLL'] as const) {
    const label = `PF-HOLD (${variant})`
    const dll = variant === 'held DLL'
    // T11.6 fix 6: round 5's (ii) was refused "There is nothing to repair". The server half's oldEngineStarts had selected
    // the model, so this session's unlock started it again from the whole pin folder, and its healthy start dropped the
    // verdict before the request (`runtimeStopped`). Now no start runs while the verdict stands, and in (ii) LIB stays
    // away until the request has run, so a later status read reports the folder again and no start runs from it; the
    // share-None hold is then on another library inside win@<P>\, which step (c) meets as it met LIB.
    const libs = fs.readdirSync(pinDir).filter((n) => /\.dll$/i.test(n) && n !== LIB).sort()
    const heldFile = join(pinDir, dll ? (libs.includes('ggml.dll') ? 'ggml.dll' : (libs[0] ?? LIB)) : SERVER)
    if (dll && basename(heldFile) === LIB) throw new Error(`${label}: ${name}\\ holds no library but ${LIB} to hold`)
    await runtimeStopped(r, app, label)
    const back = await pinVerdict(r, root, app, `pf-hold-${dll ? 'dll' : 'server'}`, dll)
    const win = engineFolders(llamaDir(root)).get('win')
    let pid = 0
    let job: EngineJob | { refused: string }
    let t0 = 0
    let end = 0
    let marked: number | null = null
    try {
      noteDownload(r, await enginePlan(app, REINSTALL), toPins())
      if (dll) await r.hold(heldFile, 'None')
      else pid = await serverFrom(r, root, pinDir)
      const server = await r.raceServer()
      const seen = r.firstSeen(server, [join(llamaDir(root), `${name}.new`, MARKER)], MOMENT_MS)
      t0 = Date.now()
      job = await netJob(r, root, app, REINSTALL, `${label}: ${name} installed again`)
      end = Date.now()
      marked = (await seen.end).times[0] ?? null
      server.stop((line) => r.note(line))
    } finally {
      back()
    }
    r.note(`${label}: the job ended ${end - t0} ms after its start; ${marked === null ? 'the staged marker never seen' : `${end - marked} ms after the staged marker (the hang)`}`)
    if (marked !== null && marked > 0) r.run.time(`${label}: the staged marker to the job\u{2019}s end`, end - marked, root.leg)
    failedWith(r, job, en['main.engine.filesInUse'], `${label}: (c) could not remove the standing ${name}`)
    if (marked !== null && marked > 0) {
      expect(end - marked, `${label}: the removal\u{2019}s 12 s of retries (engine-pins.ts removePinFolderTree)`).toBeGreaterThanOrEqual(10_000)
      expect(end - marked, `${label}: the retries and the clean-up within 45 s`).toBeLessThan(45_000)
    }
    listing(r, root, `after (c) refused (${variant})`)
    expect([fs.existsSync(`${pinDir}.new`), fs.existsSync(`${pinDir}.download`)], `${label}: the failure removed .new and .download`).toEqual([false, false])
    expect([markerOf(pinDir), fs.existsSync(heldFile)], `${label}: m4: the marker went first; the held file stays`).toEqual([null, true])
    expect(engineFolders(llamaDir(root)).get('win'), `${label}: win\\ byte-identical`).toEqual(win)
    r.note(`${label}: the Restart Manager on ${name}\\${basename(heldFile)}: ${(await rmHolders(r.ps, [heldFile])).join('; ') || 'no holder named'}`)
    const s = await engineState(app)
    r.note(`${label}: the engine status after the refusal ${JSON.stringify({ afterUpdate: s.afterUpdate, llama: llamaOf(s) })}`)
    expect([llamaOf(s)?.relation, llamaOf(s)?.installed], `${label}: the offer stands again, the engine b9849 from win\\`).toEqual(['older', fromPins().pin])
    // r1-1 "what the Kit runs afterwards": the chat server from win\ (b9849, to health only).
    await oldEngineStarts(r, app)
    expect(runsFrom(await chatFrom(r, root, `${label}: what the Kit runs afterwards`, pid), 'win'), `${label}: the chat server runs from win\\`).toBe(true)
    await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
    if (pid !== 0) await r.kill(pid, `${label}: the server by hand ends`)
    else await releaseHolds(r)
    app = await pfInstall(r, root, app, files, `${label}: the file way heals`)
    r.step(variant === 'server' ? 4 : 5)
  }
  // (iii) r6-4: a held file in an older pin folder at the hook's step (5a).
  await r.quit(app)
  const older = join(llamaDir(root), pinName(fromPins().pin))
  fs.cpSync(winDir(root), older, { recursive: true, errorOnExist: true, force: false })
  const kept = new Map([...engineFolders(llamaDir(root))].filter(([n]) => n !== basename(older)))
  const previous = at(root, 'updates', 'previous', exeName(VAP))
  const aside = join(root.dir, 'hr-walk-aside', 'pf-hold-previous', exeName(VAP))
  fs.mkdirSync(dirname(aside), { recursive: true })
  fs.renameSync(previous, aside)
  r.note(`PF-HOLD (iii): ${basename(older)}\\ made (the walk\u{2019}s copy of win\\); vAp set aside from updates\\previous\\ (W none: the prune keeps no older pin folder; with vAp there W\u{2019}s envelope is missing on a walk root, which keeps every one)`)
  try {
    await r.hold(join(older, LIB), 'None')
    const off1 = r.logCount(root)
    const held = await engineStart(r, root, VB, 'pf-hold-5a-held')
    const line1 = await r.waitLine(root, off1, (l) => isLine(l, appWriter, 'engines-pruned'), 2 * MIN)
    r.note(`PF-HOLD (iii): with the hold: ${String(line1)}`)
    expect(countsOf(line1), 'PF-HOLD (iii): engines-pruned failed=1 (the held older pin folder)').toEqual({ removed: 0, failed: 1 })
    expect(fs.existsSync(join(older, LIB)), 'PF-HOLD (iii): the held file stays').toBe(true)
    await releaseHolds(r)
    await r.quit(held.app)
    const off2 = r.logCount(root)
    const next = await engineStart(r, root, VB, 'pf-hold-5a-next')
    app = next.app
    const line2 = await r.waitLine(root, off2, (l) => isLine(l, appWriter, 'engines-pruned'), 2 * MIN)
    r.note(`PF-HOLD (iii): the next start: ${String(line2)}`)
    expect(countsOf(line2), 'PF-HOLD (iii): the next start removes it').toEqual({ removed: 1, failed: 0 })
    expect(fs.existsSync(older), `PF-HOLD (iii): ${basename(older)} gone`).toBe(false)
    expect(engineFolders(llamaDir(root)), 'PF-HOLD (iii): every other engine folder byte-identical').toEqual(kept)
  } finally {
    if (!fs.existsSync(previous) && fs.existsSync(aside)) fs.renameSync(aside, previous)
  }
  r.step(6)
  await pfEnd(r, root, app)
}

/**
 * PF-NEW (draft §4; T8.8 r1 :150 r1-2, r6 :101-102 r6-2; RM-2b's means): a hold (share Read, as a scan holds a fresh file)
 * on `win@<P>.new\llama-server.exe`, taken the moment the stage's marker is written, meets the switch's rename (d) and its
 * 12 s of retries (engine-pins.ts renamePinFolder). (i) Let go 4 s after it was taken: the retries clear it, the pin folder
 * appears only after the release and the job is done (the four checks). (ii) Kept: `filesInUse`, `.new` and `.download`
 * both kept; the next start removes both (the file way's copies), says `interrupted`, the offer stands again and `win\` is
 * byte-identical; a re-install passes the four checks. Each half's moment (the hold taken while the job runs) is tried
 * three times, the file way each time. r5-3's second family is not built (a ruling is asked: only llama.cpp's pin changes
 * between vAp and vB).
 */
async function pfNew(r: Row): Promise<void> {
  const ready = await pfRoot(r)
  const root = ready.root
  let app = ready.app
  const name = pinName(toPins().pin)
  const pinDir = join(llamaDir(root), name)
  const stage = `${pinDir}.new`
  const download = `${pinDir}.download`
  const files = await planArchives(r, app)
  for (const half of ['clears', 'kept'] as const) {
    const label = `PF-NEW (${half})`
    let reached = false
    for (let t = 1; t <= TRIES && !reached; t++) {
      const before = engineFolders(llamaDir(root))
      const hold = await r.holdWhen(join(stage, SERVER), 'Read', [{ path: join(stage, MARKER) }], testBudgetMs(15 * MIN))
      const server = await r.raceServer()
      const appeared = r.firstSeen(server, [pinDir], MOMENT_MS)
      const t0 = Date.now()
      const said = await filesJob(r, app, files)
      if (said.answer !== 'started') throw new Error(`${label} try ${t}: the file way did not start: ${JSON.stringify(said)}`)
      const ended = jobEnd(r, app, said.job.jobId, testBudgetMs(15 * MIN))
      const first = await Promise.race([hold.held.then((at) => ({ at, job: null })), ended.then((job) => ({ at: null, job }))])
      const running = first.at !== null && !TERMINAL.includes((await page(app).eval<EngineJob>(`window.api.getEngineJob(${JSON.stringify(said.job.jobId)})`, 30_000)).status)
      if (!running) {
        await hold.release()
        const job = await ended
        server.stop((line) => r.note(line))
        r.note(`${label} try ${t}: MOMENT MISSED (the hold was ${first.at === null ? 'not taken before the job ended' : 'taken as the job ended'}; the job ${job.status})`)
        await r.quit(app)
        resetPin(r, root, `${label} try ${t} missed`)
        app = (await engineStart(r, root, VB, `pf-new-${half}-${t}-again`)).app
        continue
      }
      reached = true
      const heldAt = first.at!
      let releasedAt = 0
      if (half === 'clears') {
        await nap(4000)
        await hold.release()
        releasedAt = Date.now()
      }
      const job = await ended
      const end = Date.now()
      // The kept half's pin folder never comes: its watch is ended at once (the folder's absence read below).
      const pinAt = half === 'clears' ? ((await appeared.end).times[0] ?? null) : null
      server.stop((line) => r.note(line))
      r.note(`${label}: the hold taken ${heldAt - t0} ms after the file way was asked; the job ended ${end - heldAt} ms after the hold${half === 'clears' ? `; ${name} ${pinAt === null ? 'never appeared' : `appeared ${pinAt - heldAt} ms after the hold`}` : ''}${releasedAt === 0 ? '' : `; the hold let go ${releasedAt - heldAt} ms after it was taken`}`)
      if (half === 'clears') {
        await avJob(r, job, label)
        expect(job.status, `${label}: the rename\u{2019}s retries clear the hold`).toBe('done')
        expect(pinAt !== null && pinAt >= releasedAt - 50, `${label}: ${name} appears only after the release (the rename waited)`).toBe(true)
        await avStop(r, [pinDir], label)
        app = await fourChecks(r, root, app, before, label)
        pinInside(r, root)
        await r.quit(app)
        resetPin(r, root, 'before the kept hold')
        app = (await engineStart(r, root, VB, 'pf-new-kept')).app
      } else {
        failedWith(r, job, en['main.engine.filesInUse'], `${label}: the rename refused after its retries`)
        expect(end - heldAt, `${label}: the 12 s of retries and the end within 45 s`).toBeLessThan(45_000)
        expect([fs.existsSync(stage), fs.existsSync(download), fs.existsSync(pinDir)], `${label}: .new and .download both kept, no pin folder`).toEqual([true, true, false])
        listing(r, root, `${label}: after the refusal`)
        await releaseHolds(r)
        await r.quit(app)
        app = (await engineStart(r, root, VB, 'pf-new-next')).app
        const s = await engineState(app)
        r.note(`${label}: the next start\u{2019}s engine status ${JSON.stringify({ interrupted: s.interrupted, llama: llamaOf(s) })}`)
        expect([fs.existsSync(stage), fs.existsSync(download), fs.existsSync(pinDir)], `${label}: the next start removes .new and .download`).toEqual([false, false, false])
        expect([s.interrupted, llamaOf(s)?.relation], `${label}: interrupted, and the offer stands again`).toEqual([true, 'older'])
        expect(engineFolders(llamaDir(root)), `${label}: every engine folder as before the job`).toEqual(before)
        app = await pfInstall(r, root, app, files, `${label}: the re-install`)
      }
    }
    if (!reached) {
      r.note(`${label}: the moment was not reached in ${TRIES} tries (written so, part 4\u{2019}s rule)`)
      r.run.fact(`part 6 PF-NEW: the ${half} half\u{2019}s moment not reached in ${TRIES} tries`)
    }
    r.step(half === 'clears' ? 3 : 4)
  }
  r.note('PF-NEW: r5-3\u{2019}s second family NOT WALKED (a ruling is asked: vAp and vB pin the same whisper.cpp and kiwix-tools, so only llama.cpp is offered)')
  await pfEnd(r, root, app)
}

/** The bytes of `DRIVE-NOTICES.md` the PF rows put on a root (r2-1): VAP_YAML_REV's, whose hash the bundle's table lists
 *  for the path without marking it shipped (so the refresh replaces it), and the bundle's own (the builds' commit, marked
 *  shipped). */
function noticeBytes(): { older: Buffer; bundle: Buffer } {
  const m = walk.manifest
  const older = committedBytes(VAP_YAML_REV, 'DRIVE-NOTICES.md')
  const bundle = committedBytes(m.commit, 'DRIVE-NOTICES.md')
  const table = ownedHashLines(m.commit, 'DRIVE-NOTICES.md')
  const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
  expect(table.some((l) => l.sha256 === sha(older) && !l.shipped), 'the older DRIVE-NOTICES.md: a listed hash, not shipped').toBe(true)
  expect(table.some((l) => l.sha256 === sha(bundle) && l.shipped), 'the bundle\u{2019}s DRIVE-NOTICES.md: marked shipped').toBe(true)
  return { older, bundle }
}
/** What stands at the two drive definition paths and their `.tmp` names (r2-2): each one's sha256, or absent. */
function definitionsState(root: Root): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rel of ['DRIVE-NOTICES.md', RUNTIME_YAML]) for (const n of [rel, `${rel}.tmp`]) out[n] = fileSha(join(root.dir, ...n.split('/'))) ?? 'absent'
  return out
}

/**
 * PF-NOTICE (draft §4; T8.8 r2 :96-97 r2-1): `DRIVE-NOTICES.md` at the install's end (the drive definitions' refresh, record
 * §6.5 "The yaml and the notices", drive-definitions.ts). It holds VAP_YAML_REV's bytes, which the refresh replaces; (i)
 * held open by another program (share Read: it reads, its rename is refused), (ii) read-only (its attribute), (iii)
 * neither. Each: a file way install of `win@<P>`, then the file way's answer polled from "done" until the job slot is
 * free (no longer `alreadyRunning`: a second job would be accepted), the `drive-definitions` line, the bytes, the `.tmp`
 * name, and in (i) and (ii) the rename's code read by the walk's own rename of the same bytes over it. (i) and (ii):
 * `kept=0 failed=1`, the older bytes kept; (iii): `failed=0`, the bundle's bytes. `written` also counts the yaml: the
 * update left it vAp's (the reconcile never writes it, record §6.3), so the first case's refresh writes it (vB's bundle;
 * vAp's bytes are a line of the bundle's table) and the later cases find it vB's already. The pin folder is reset between
 * them (the offer stands again).
 */
async function pfNotice(r: Row): Promise<void> {
  const ready = await pfRoot(r)
  const root = ready.root
  let app = ready.app
  const files = await planArchives(r, app)
  const { older, bundle } = noticeBytes()
  const notices = join(root.dir, 'DRIVE-NOTICES.md')
  const yaml = at(root, ...RUNTIME_YAML.split('/'))
  const vbYaml = fileSha(join(walk.manifest.manifests, 'runtime-sources.yaml'))
  let step = 3
  for (const how of ['held', 'read-only', 'free'] as const) {
    const label = `PF-NOTICE (${how})`
    if (how !== 'held') {
      await r.quit(app)
      resetPin(r, root, `before ${label}`)
      app = (await engineStart(r, root, VB, `pf-notice-${how}`)).app
    }
    fs.writeFileSync(notices, older)
    if (how === 'held') await r.hold(notices, 'Read')
    if (how === 'read-only') fs.chmodSync(notices, 0o444)
    try {
      const yamlWrites = fileSha(yaml) === vbYaml ? 0 : 1
      r.note(`${label}: the yaml before the job is ${yamlWrites === 0 ? 'vB\u{2019}s' : fileSha(yaml) === VAP_YAML_SHA256 ? 'vAp\u{2019}s' : 'neither vAp\u{2019}s nor vB\u{2019}s'}`)
      const off = r.logCount(root)
      const job = await pfFileJob(r, app, files, label)
      const doneAt = Date.now()
      expect(job.status, `${label}: the install`).toBe('done')
      const words: string[] = []
      let freeAt: number | null = null
      const until = Date.now() + 2 * MIN
      while (freeAt === null && Date.now() < until) {
        const a = await page(app).run<FilesAnswer>("return await window.api.installEngineFromFiles({ families: ['llama_cpp'] })", 30_000)
        const word = a.answer === 'refused' ? a.word : a.answer
        if (words.at(-1) !== word) words.push(word)
        if (word !== 'alreadyRunning') freeAt = Date.now()
        else await nap(100)
      }
      r.note(`${label}: the file way\u{2019}s answers after done: ${words.join(' -> ')}; the job slot free ${freeAt === null ? 'NOT within 2 min' : `${freeAt - doneAt} ms after done was read`}`)
      if (freeAt !== null) r.run.time(`${label}: done to a second job accepted`, freeAt - doneAt, root.leg)
      expect([freeAt !== null, words.at(-1)], `${label}: the job slot free again, the offer gone`).toEqual([true, 'notOffered'])
      const line = await r.waitLine(root, off, (l) => isLine(l, appWriter, 'drive-definitions'), 2 * MIN)
      const state = definitionsState(root)
      r.note(`${label}: ${String(line)}; at the paths: ${JSON.stringify(state)}`)
      if (how !== 'free') {
        const probe = join(root.dir, 'DRIVE-NOTICES.md.hr-walk-probe')
        fs.writeFileSync(probe, older, { flag: 'wx' })
        let code = 'went through'
        try {
          fs.renameSync(probe, notices)
        } catch (err) {
          code = (err as NodeJS.ErrnoException).code ?? String(err)
        } finally {
          fs.rmSync(probe, { force: true })
        }
        r.note(`${label}: the rename\u{2019}s code on this medium (the walk\u{2019}s own rename of the same bytes over it): ${code}`)
        r.run.fact(`part 6 ${label}: the rename\u{2019}s code ${code}`)
        expect(code, `${label}: a rename over it is refused`).not.toBe('went through')
        expect(countsOf(line), `${label}: the drive-definitions line`).toEqual({ written: yamlWrites, kept: 0, failed: 1 })
        expect(fileSha(notices), `${label}: the older bytes kept`).toBe(createHash('sha256').update(older).digest('hex'))
      } else {
        expect(countsOf(line), `${label}: the drive-definitions line`).toEqual({ written: yamlWrites + 1, kept: 0, failed: 0 })
        expect(fileSha(notices), `${label}: the bundle\u{2019}s bytes`).toBe(createHash('sha256').update(bundle).digest('hex'))
      }
      expect(fileSha(yaml), `${label}: the yaml is vB\u{2019}s after the refresh`).toBe(vbYaml)
    } finally {
      if (how === 'read-only') fs.chmodSync(notices, 0o666)
      if (how === 'held') await releaseHolds(r)
    }
    r.step(step++)
  }
  pinInside(r, root)
  await r.quit(app)
  await pfEnd(r, root, (await engineStart(r, root, VB, 'pf-notice-end')).app)
}

/**
 * PF-KILL (draft §4; T8.8 r2 :98-99 r2-2, r3 :120-122 r3-P1, their kill halves). (i) r2-2: vB's tree killed right after the
 * job reads done (the page polls it every 10 ms): what stands at `DRIVE-NOTICES.md` (VAP_YAML_REV's bytes, which the
 * refresh replaces), `runtime-sources.yaml` and their `.tmp` names is recorded, and the next start changes none; first
 * with the file free, then held (share Read) so the refresh is in its rename's retries at the kill. (ii) r3-P1: "Go back"
 * to vAp (EG's way); the later version's `win@<P2>\` (installed), `.new` and `.download` (the walk's copies) beside; vAp's
 * own pin-folder install (its verdict on `win\`, **Install the AI engine again**, the download of b9849 by vAp, C39) killed
 * while `win@b9849.new` stands (20 ms polls; three tries); vAp's next start: the three later folders byte-identical, its
 * own work folders gone, its engine runs (b9849, to health only). Between the switch's delete and its rename is no
 * separate moment here: no `win@b9849` stands, so (c) removes nothing.
 */
async function pfKill(r: Row): Promise<void> {
  const ready = await pfRoot(r)
  const root = ready.root
  let app = ready.app
  const name = pinName(toPins().pin)
  const files = await planArchives(r, app)
  const { older } = noticeBytes()
  const notices = join(root.dir, 'DRIVE-NOTICES.md')
  for (const how of ['free', 'held'] as const) {
    const label = `PF-KILL (i, ${how})`
    if (how === 'held') {
      await r.quit(app)
      resetPin(r, root, `before ${label}`)
      app = (await engineStart(r, root, VB, 'pf-kill-held')).app
    }
    fs.writeFileSync(notices, older)
    if (how === 'held') await r.hold(notices, 'Read')
    const off = r.logCount(root)
    const said = await filesJob(r, app, files)
    if (said.answer !== 'started') throw new Error(`${label}: the file way did not start: ${JSON.stringify(said)}`)
    const end = await page(app).run<string>(`for (;;) { const s = await window.api.getEngineJob(${JSON.stringify(said.job.jobId)}); if (['done', 'failed', 'cancelled'].includes(s.status)) return s.status; await w.sleep(10) }`, testBudgetMs(15 * MIN))
    expect(end, `${label}: the job`).toBe('done')
    const killed = await r.kill(app.stubPid, `${label}: vB\u{2019}s tree right after done`)
    const gone = Date.now() + 30_000
    while ((alive(app.mainPid) || alive(app.stubPid)) && Date.now() < gone) await nap(100)
    app.page?.close()
    app.page = null
    const stands = definitionsState(root)
    const line = logLines(root).slice(off).find((l) => isLine(l, appWriter, 'drive-definitions')) ?? null
    const sha = createHash('sha256').update(older).digest('hex')
    r.note(`${label}: the kill ${killed}; DRIVE-NOTICES.md ${stands['DRIVE-NOTICES.md'] === sha ? 'the older bytes' : stands['DRIVE-NOTICES.md']}; at the paths: ${JSON.stringify(stands)}; the drive-definitions line ${line ?? 'not written'}`)
    r.run.fact(`part 6 ${label}: at the kill ${JSON.stringify(stands)}; the line ${line === null ? 'not written' : untimed(line)}`)
    if (how === 'held') await releaseHolds(r)
    listing(r, root, `${label}: after the kill`)
    app = (await engineStart(r, root, VB, `pf-kill-${how}-next`)).app
    await engineState(app)
    expect(definitionsState(root), `${label}: the next start changes none of them`).toEqual(stands)
    r.step(how === 'free' ? 3 : 4)
  }
  // (ii) r3-P1: Go back to vAp, the later folders beside, vAp's own install killed at its stage.
  await engineOwn(app, toPins().pin, 'PF-KILL (ii): before Go back')
  await goBackToVap(r, root, app, engineFolders(llamaDir(root)))
  const p2 = join(llamaDir(root), name)
  fs.cpSync(p2, `${p2}.new`, { recursive: true, errorOnExist: true, force: false })
  fs.mkdirSync(`${p2}.download`)
  fs.copyFileSync(files[0]!, join(`${p2}.download`, basename(files[0]!)), fs.constants.COPYFILE_EXCL)
  const later = new Map([...engineFolders(llamaDir(root))].filter(([n]) => n === name || n === `${name}.new` || n === `${name}.download`))
  r.note(`PF-KILL (ii): the later version\u{2019}s ${name}\\ (${fs.existsSync(join(p2, 'cpu')) ? 'its cpu\\ net inside' : `${NO_CPU_NET}`}), ${name}.new\\ and ${name}.download\\ (the walk\u{2019}s copies) beside`)
  const own = pinName(fromPins().pin)
  const ownStage = join(llamaDir(root), `${own}.new`)
  let reached = false
  for (let t = 1; t <= TRIES && !reached; t++) {
    const label = `PF-KILL (ii) try ${t}`
    const { app: vap } = await engineStart(r, root, VAP, `pf-kill-vap-${t}`)
    r.note(`${label}: vAp\u{2019}s engine status ${JSON.stringify(llamaOf(await engineState(vap)) ?? null)}`)
    await verdict(r, root, vap)
    noteDownload(r, await enginePlan(vap, REINSTALL), fromPins())
    let seenAt: number | null = null
    await netWindow(r, root, vap, `${label}: vAp\u{2019}s own install of ${own}`, async () => {
      const job = started(await jobStart(r, vap, REINSTALL))
      const until = Date.now() + testBudgetMs(15 * MIN)
      while (Date.now() < until) {
        if (fs.existsSync(ownStage)) {
          seenAt = Date.now()
          break
        }
        const s = await page(vap).eval<EngineJob>(`window.api.getEngineJob(${JSON.stringify(job.jobId)})`, 30_000)
        if (TERMINAL.includes(s.status)) break
        await nap(20)
      }
      if (seenAt !== null) {
        await r.kill(vap.stubPid, `${label}: vAp\u{2019}s tree while ${own}.new stands`)
        const gone = Date.now() + 30_000
        while ((alive(vap.mainPid) || alive(vap.stubPid)) && Date.now() < gone) await nap(100)
        vap.page?.close()
        vap.page = null
      } else await jobEnd(r, vap, job.jobId, testBudgetMs(15 * MIN))
    })
    listing(r, root, `${label}: after the ${seenAt === null ? 'job\u{2019}s end' : 'kill'}`)
    const staged = fs.existsSync(ownStage)
    if (seenAt === null || !staged) {
      r.note(`${label}: MOMENT MISSED (${seenAt === null ? `the install ended before ${own}.new was seen` : `${own}.new was gone when the kill landed`})`)
      if (vap.page !== null) await r.quit(vap)
      for (const n of [own, `${own}.new`, `${own}.download`]) {
        const dir = join(llamaDir(root), n)
        if (!fs.existsSync(dir)) continue
        checkPlace(dir, 'delete')
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      }
      r.note(`${label}: the walk removed vAp\u{2019}s ${own} and its work folders from its own root`)
      continue
    }
    reached = true
    r.note(`${label}: killed while ${own}.new stood`)
    expect(new Map([...engineFolders(llamaDir(root))].filter(([n]) => later.has(n))), `${label}: the three later folders byte-identical after the kill`).toEqual(later)
  }
  if (!reached) {
    r.note(`PF-KILL (ii): the moment was not reached in ${TRIES} tries (written so, part 4\u{2019}s rule)`)
    r.run.fact(`part 6 PF-KILL (ii): the moment (${own}.new standing) not reached in ${TRIES} tries`)
  }
  r.step(5)
  const { app: next } = await engineStart(r, root, VAP, 'pf-kill-vap-next')
  const s = await engineState(next)
  r.note(`PF-KILL (ii): vAp\u{2019}s next start ${JSON.stringify({ interrupted: s.interrupted, llama: llamaOf(s) })}`)
  expect([fs.existsSync(ownStage), fs.existsSync(join(llamaDir(root), `${own}.download`))], 'PF-KILL (ii): vAp\u{2019}s own work folders gone').toEqual([false, false])
  expect(new Map([...engineFolders(llamaDir(root))].filter(([n]) => later.has(n))), 'PF-KILL (ii): the three later folders byte-identical').toEqual(later)
  await oldEngineStarts(r, next)
  const servers = await chatFrom(r, root, 'PF-KILL (ii): vAp\u{2019}s engine')
  expect(servers.length > 0 && servers.every((x) => x === 'win' || x === 'win\\cpu' || x === own || x === `${own}\\cpu`), 'PF-KILL (ii): vAp\u{2019}s engine runs from its own pin\u{2019}s folders').toBe(true)
  await page(next).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  listing(r, root, 'at the row\u{2019}s end')
  await avStop(r, [winDir(root), p2], 'the row\u{2019}s end')
  pinInside(r, root)
  await appLog(r, next, 'end')
  r.note(`PF-KILL: the security program since the row began: ${(await avSeen(r)).state}`)
  r.step(6)
  await r.quit(next)
}

/** A body read of the AI Model screen with each of `texts` (`modelsBody`); each asserted. */
async function modelsHolding(r: Row, app: AppRun, texts: string[], what: string): Promise<string> {
  const shown = await modelsBody(r, app, texts)
  for (const t of texts) expect(shown, `${what}: ${t}`).toContain(t)
  return shown
}
/** Check again on the AI Model screen (Δ61-3's means): clicked; answers what the screen says within 2 min ("runs again";
 *  "still can't start" once that text is new since the click, or stands at the bound), or that the button was not there
 *  (no verdict stands). */
async function checkAgain(r: Row, app: AppRun, what: string): Promise<string> {
  const label = en['models.engineProblem.check']
  const fixed = en['models.engineProblem.fixed']
  const still = en['models.engineProblem.stillFailing']
  const there = await page(app).run<boolean>(`try { await w.until(() => w.buttons(${JSON.stringify(label)}).length > 0, 'Check again', 15000); return true } catch { return false }`, 30_000)
  if (!there) {
    r.note(`${what}: no Check again on the screen (no verdict stands)`)
    return 'no button'
  }
  const before = await body(app)
  r.note(`${what}: ${await page(app).run<string>(`return w.click(${JSON.stringify(label)})`, 30_000)}`)
  const until = Date.now() + hangBudgetMs(2 * MIN)
  let text = before
  for (;;) {
    text = await body(app)
    if (text.includes(fixed) || (text.includes(still) && !before.includes(still)) || Date.now() > until) break
    await nap(250)
  }
  const said = text.includes(fixed) ? 'runs again' : text.includes(still) ? 'still can\u{2019}t start' : 'neither text within 2 min'
  r.note(`${what}: Check again says: ${said}`)
  return said
}
/** A library of `dir` moved to its own place under `<root>\hr-walk-aside\<label>\` (each move its own: nothing is
 *  overwritten or deleted). Answers its way back. */
function libraryAway(r: Row, root: Root, dir: string, label: string): () => void {
  const away = join(root.dir, 'hr-walk-aside', label, LIB)
  fs.mkdirSync(dirname(away), { recursive: true })
  fs.renameSync(join(dir, LIB), away)
  r.note(`${label}: ${LIB} moved out of ${basename(dir)}\\ (the quarantine\u{2019}s stand-in)`)
  return () => fs.renameSync(away, join(dir, LIB))
}

/**
 * PF-AV (draft §4; T8.8 r3 :125-128 r3-P3/P4, r4 :120-122 r4-1, r5 :133 r5-1, r6 :98-99 and :103 r6-1/r6-3): what an
 * antivirus does to a new pin folder, by stand-ins (a library moved away, a share-None hold, a watcher's removal); what
 * Norton itself does on the scanned E: is recorded (K-O6), never worked around.
 * (a) r4-1, the updated Kit whose `win\` lost a library: the model start's verdict, **Install the AI engine again** (the
 *     download, C39), which in pin-folder mode writes `win@<P>` and leaves `win\` as it was; the model again without a
 *     restart (from `win@<P>`: the walk's stand-in for "import"); whether the verdict comes back after each reinstall
 *     (recorded); a second one while it stands; a restart heals.
 * (b) r3-P3/r6-1, the download way's new pin folder loses a library before its first start: the AI Model screen's pin
 *     notice (its title, the reinstall sentence, "keeps working"), the chat server from `win\`; Check again with the
 *     library away (recorded), then with it back: no verdict left.
 * (c) r3-P3 "reinstall with the hold still on": the library away and a share-None hold on `llama-server.exe` in
 *     `win@<P>\`: Install the AI engine again ends `filesInUse`; the hold let go, the file way installs (the four checks).
 * (d) r5-1, after that file-way install: the library away at the next start; the screen and Check again read; the file
 *     way repairs the folder (T8.8 E13), the four checks.
 * (e) r3-P4 (D61-4's means): `win@<P>`'s marker held (share None) before a start: the folder chat runs from that session
 *     (recorded); without the hold, the next start runs it from `win@<P>`. As ruled (round 4b-2's brief): chat stands
 *     in for search (chat, embeddings and the reranker all go through `resolveLlamaServerPath`), and dictation is out
 *     of scope (whisper.cpp's pin is the same in vAp and vB).
 * (f) r6-3: the file way's `incoming-<n>` removed once whole, before its hash (`removeAtSize`): `fileMissing`, whose text
 *     names a security program; three tries; then the file way installs.
 */
async function pfAv(r: Row): Promise<void> {
  const ready = await pfRoot(r)
  const root = ready.root
  let app = ready.app
  const pin = toPins().pin
  const name = pinName(pin)
  const pinDir = join(llamaDir(root), name)
  const files = await planArchives(r, app)
  const llama = (ps: readonly EngineProblemSeen[]): EngineProblemSeen[] => ps.filter((p) => p.family === 'llama_cpp')
  // (a) r4-1
  const winWhole = engineFolders(llamaDir(root)).get('win')
  const winBack = libraryAway(r, root, winDir(root), 'pf-av-a')
  const winShort = engineFolders(llamaDir(root)).get('win')
  const latch = await latchOf(app)
  const first = await modelRun(r, app, 'PF-AV (a): the model with win\\ short', 5 * MIN)
  if (first.backend === 'mock') await mockOutcome(r, app, 'PF-AV (a)', en['main.runtime.engineCannotRun'], latch)
  await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  for (const k of [1, 2]) {
    let before = llama(await problemsOf(app))
    const until = Date.now() + 2 * MIN
    while (k === 1 && !before.some((p) => p.reason === 'files-damaged') && Date.now() < until) {
      await nap(500)
      before = llama(await problemsOf(app))
    }
    r.note(`PF-AV (a) before reinstall ${k}: ${JSON.stringify(before)}`)
    if (k === 1) expect(before.some((p) => p.reason === 'files-damaged' && p.pinFolder !== true), 'PF-AV (a): the verdict on win\\').toBe(true)
    if (before.length === 0) {
      r.note('PF-AV (a): no verdict stands after the first reinstall, so none is offered again (r4-1: the notice did not return)')
      break
    }
    noteDownload(r, await enginePlan(app, REINSTALL), toPins())
    const job = await netJob(r, root, app, REINSTALL, `PF-AV (a): Install the AI engine again ${k}`)
    await avJob(r, job, `PF-AV (a) reinstall ${k}`)
    expect('refused' in job ? job.refused : job.status, `PF-AV (a) reinstall ${k}`).toBe('done')
    await avStop(r, [pinDir], `PF-AV (a) reinstall ${k}`)
    expect([stateOf(pinDir), markerOf(pinDir)?.version], `PF-AV (a) reinstall ${k}: written into ${name}`).toEqual(['whole', pin])
    expect(engineFolders(llamaDir(root)).get('win'), `PF-AV (a) reinstall ${k}: win\\ as it was (short)`).toEqual(winShort)
    await modelOk(r, app, `PF-AV (a): the model without a restart, after reinstall ${k}`)
    expect(runsFrom(await chatFrom(r, root, `PF-AV (a) after reinstall ${k}`), name), `PF-AV (a) after reinstall ${k}: from ${name}`).toBe(true)
    r.note(`PF-AV (a) after reinstall ${k}: the verdict ${JSON.stringify(llama(await problemsOf(app)))} (r4-1: whether the notice returns)`)
    // The chat server from the pin folder ends before another job (a running model refuses it, R4).
    await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  }
  await r.quit(app)
  app = (await engineStart(r, root, VB, 'pf-av-a-restart')).app
  expect(llama(await problemsOf(app)), 'PF-AV (a): the restart heals (no verdict)').toEqual([])
  await modelOk(r, app, 'PF-AV (a): after the restart')
  expect(runsFrom(await chatFrom(r, root, 'PF-AV (a) after the restart'), name), `PF-AV (a): after the restart from ${name}`).toBe(true)
  winBack()
  expect(engineFolders(llamaDir(root)).get('win'), 'PF-AV (a): win\\ whole again').toEqual(winWhole)
  pinInside(r, root)
  r.step(3)
  // (b) r3-P3, r6-1: the download way's new pin folder, a library gone before its first start.
  await r.quit(app)
  resetPin(r, root, 'PF-AV (b): a new pin folder by the download way')
  app = (await engineStart(r, root, VB, 'pf-av-b-install')).app
  expect(llamaOf(await engineState(app))?.relation, 'PF-AV (b): the offer stands again').toBe('older')
  noteDownload(r, await enginePlan(app, UPDATE), toPins())
  const update = await netJob(r, root, app, UPDATE, 'PF-AV (b): the download way')
  await avJob(r, update, 'PF-AV (b): the download way')
  expect('refused' in update ? update.refused : update.status, 'PF-AV (b): the download way').toBe('done')
  await avStop(r, [pinDir], 'PF-AV (b): the download way')
  pinInside(r, root)
  const pinBack = libraryAway(r, root, pinDir, 'pf-av-b')
  await r.quit(app)
  app = (await engineStart(r, root, VB, 'pf-av-b-first')).app
  await modelsHolding(r, app, [en['models.engineProblem.pinTitle'], en['models.engineProblem.filesDamagedReinstall'], en['models.engineProblem.pinKeepsWorking']], 'PF-AV (b): the pin notice')
  await oldEngineStarts(r, app)
  expect(runsFrom(await chatFrom(r, root, 'PF-AV (b): with the pin folder short'), 'win'), 'PF-AV (b): the chat server from win\\ (keeps working)').toBe(true)
  await page(app).eval("window.api.stopRuntime().then(() => 'ok')", 120_000)
  await checkAgain(r, app, 'PF-AV (b), the library away')
  pinBack()
  const said = await checkAgain(r, app, 'PF-AV (b), the library back')
  r.note(`PF-AV (b): Check again with the library back: ${said}`)
  expect(llama(await problemsOf(app)), 'PF-AV (b): no verdict left with the library back').toEqual([])
  r.step(4)
  // (c) r3-P3: Install the AI engine again with the hold still on.
  libraryAway(r, root, pinDir, 'pf-av-c')
  await engineState(app)
  expect(llama(await problemsOf(app)).some((p) => p.pinFolder === true), 'PF-AV (c): the pin folder\u{2019}s verdict').toBe(true)
  await r.hold(join(pinDir, SERVER), 'None')
  noteDownload(r, await enginePlan(app, REINSTALL), toPins())
  const heldJob = await netJob(r, root, app, REINSTALL, 'PF-AV (c): Install the AI engine again, the hold on')
  failedWith(r, heldJob, en['main.engine.filesInUse'], 'PF-AV (c): the reinstall with the hold still on')
  listing(r, root, 'PF-AV (c): after the reinstall with the hold')
  await releaseHolds(r)
  r.note(`PF-AV (c): ${name} after it: ${stateOf(pinDir)}; its library ${fs.existsSync(join(pinDir, LIB)) ? 'there' : 'away'} (the moved one stays in hr-walk-aside\\pf-av-c; the file way writes the folder whole)`)
  app = await pfInstall(r, root, app, files, 'PF-AV (c): the file way after the hold')
  r.step(5)
  // (d) r5-1: after a file-way install, a library gone at the next start; the file way again.
  await r.quit(app)
  libraryAway(r, root, pinDir, 'pf-av-d')
  app = (await engineStart(r, root, VB, 'pf-av-d')).app
  await modelsHolding(r, app, [en['models.engineProblem.pinTitle'], en['models.engineProblem.filesDamagedReinstall']], 'PF-AV (d): the pin notice after the file way')
  await checkAgain(r, app, 'PF-AV (d), the library away')
  const s = await engineState(app)
  r.note(`PF-AV (d): the engine status ${JSON.stringify({ afterUpdate: s.afterUpdate, llama: llamaOf(s) })} (T8.8 E13: the file way repairs a damaged pin folder)`)
  app = await pfInstall(r, root, app, files, 'PF-AV (d): the file way again')
  r.step(6)
  // (e) r3-P4: the pin folder's marker held at a start.
  await r.quit(app)
  await r.hold(join(pinDir, MARKER), 'None')
  if (fs.existsSync(join(pinDir, 'cpu', MARKER))) await r.hold(join(pinDir, 'cpu', MARKER), 'None')
  const heldApp = (await engineStart(r, root, VB, 'pf-av-e-held')).app
  const hs = await engineState(heldApp)
  const run = await modelRun(r, heldApp, 'PF-AV (e): the marker held', 5 * MIN)
  r.note(`PF-AV (e): with ${name}\u{2019}s marker held: the status ${JSON.stringify({ llama: llamaOf(hs), missing: hs.missingFamilies })}; the verdict ${JSON.stringify(llama(await problemsOf(heldApp)))}; the model ${run.running ? `runs on ${String(run.backend)}` : 'does not run'}`)
  r.run.fact(`part 6 PF-AV (e): with ${name}\u{2019}s marker held chat runs from ${(await chatFrom(r, root, 'PF-AV (e): the marker held')).join(', ') || 'nowhere'}`)
  r.note('PF-AV (e): chat stands in for search (chat, embeddings and the reranker all go through resolveLlamaServerPath); dictation is out of scope (whisper.cpp\u{2019}s pin is the same in vAp and vB)')
  await appLog(r, heldApp, 'pf-av-e-held')
  await releaseHolds(r)
  await r.quit(heldApp)
  app = (await engineStart(r, root, VB, 'pf-av-e-next')).app
  await modelOk(r, app, 'PF-AV (e): without the hold')
  expect(runsFrom(await chatFrom(r, root, 'PF-AV (e): without the hold'), name), `PF-AV (e): the next start runs chat from ${name}`).toBe(true)
  r.step(7)
  // (f) r6-3: incoming-<n> removed between the copy's flush and its hash.
  const sizes = files.map((f) => fs.statSync(f).size)
  let reached = false
  for (let t = 1; t <= TRIES && !reached; t++) {
    await r.quit(app)
    resetPin(r, root, `PF-AV (f) try ${t}`)
    app = (await engineStart(r, root, VB, `pf-av-f-${t}`)).app
    const watch = removeAtSize(join(llamaDir(root), `${name}.download`), sizes)
    watchers.add(() => void watch.stop())
    const said = await filesJob(r, app, files)
    if (said.answer !== 'started') throw new Error(`PF-AV (f) try ${t}: the file way did not start: ${JSON.stringify(said)}`)
    const job = await jobEnd(r, app, said.job.jobId, testBudgetMs(15 * MIN))
    const removed = await watch.stop()
    r.note(`PF-AV (f) try ${t}: the watcher ${removed === null ? 'removed nothing' : `removed ${removed.name} ${removed.removedAt - removed.wholeAt} ms after it was whole${removed.refused.length > 0 ? ` (refused first: ${removed.refused.join(', ')})` : ''}`}; the job ${job.status} ${JSON.stringify(job.fileEnd ?? null)}`)
    reached = removed !== null && job.status === 'failed' && job.fileEnd?.reason === 'fileMissing'
    if (!reached) r.note(`PF-AV (f) try ${t}: MOMENT MISSED (${removed === null ? 'no copy came whole' : `the job ended ${job.status} ${job.fileEnd?.reason ?? String(job.error)}, not fileMissing`})`)
  }
  if (reached) {
    r.note(`PF-AV (f): fileMissing; its words: ${en['updates.engine.file.fileMissing']}`)
    expect([fs.existsSync(`${pinDir}.new`), fs.existsSync(`${pinDir}.download`), fs.existsSync(pinDir)], 'PF-AV (f): the failure leaves no work folder and no pin folder').toEqual([false, false, false])
  } else {
    r.note(`PF-AV (f): the moment was not reached in ${TRIES} tries (written so, part 4\u{2019}s rule)`)
    r.run.fact(`part 6 PF-AV (f): incoming-<n> between flush and hash not reached in ${TRIES} tries`)
    await r.quit(app)
    resetPin(r, root, 'PF-AV (f): before the last install')
    app = (await engineStart(r, root, VB, 'pf-av-f-last')).app
  }
  app = await pfInstall(r, root, app, files, 'PF-AV (f): the file way')
  r.step(8)
  await pfEnd(r, root, app)
}

/**
 * A case-only rename of the entry `from` to `to` in `dir` (T11.6 fix 6c, PF-CASE), through a temporary name in the same
 * folder (`<to>.tmp-case`): on exFAT a one-step case-only rename of a folder succeeds and leaves the old name (measured on
 * the box, 2026-12-21; NTFS takes either way). Then the listing must hold the name once, spelled `to`, and no temporary
 * name. Noted, so the record can name the way.
 */
function renameCase(r: Row, dir: string, from: string, to: string, what: string): void {
  if (from === to || from.toLowerCase() !== to.toLowerCase()) throw new Error(`${what}: ${from} to ${to} is no case-only rename`)
  const tmp = `${to}.tmp-case`
  expect(fs.existsSync(join(dir, tmp)), `${what}: no ${tmp} before the rename`).toBe(false)
  fs.renameSync(join(dir, from), join(dir, tmp))
  fs.renameSync(join(dir, tmp), join(dir, to))
  const names = fs.readdirSync(dir)
  expect([names.filter((n) => n.toLowerCase() === to.toLowerCase()), names.includes(tmp)], `${what}: ${to} is the name on the disk (through ${tmp})`).toEqual([[to], false])
  r.note(`${what}: ${from} renamed ${to} through the temporary name ${tmp} (two renames: on exFAT a one-step case-only rename succeeds and leaves the old name)`)
}

/**
 * PF-CASE (draft §4; T8.8 r3 :129 r3-P5's Windows half, r1 :152-153 r1-4's other case): the pin folder renamed `Win@<P>`
 * (its case only): it reads inside under either spelling; vB's start keeps it (no prune, no clean-up: every engine folder
 * byte-identical), its status names the pin current with no offer, no verdict and no notice on the AI Model screen, and
 * the chat server runs from it; the name put back. Both renames go through a temporary name (`renameCase`, T11.6 fix 6c):
 * the root is on the USB 3 stick's exFAT, where a one-step case-only rename keeps the old name.
 */
async function pfCase(r: Row): Promise<void> {
  const ready = await pfRoot(r)
  const root = ready.root
  const pin = toPins().pin
  const name = pinName(pin)
  const upper = pinName(pin, 'Win')
  const files = await planArchives(r, ready.app)
  await r.quit(await pfInstall(r, root, ready.app, files, 'PF-CASE: the install'))
  renameCase(r, llamaDir(root), name, upper, 'PF-CASE: the rename')
  const renamed = engineFolders(llamaDir(root))
  expect(renamed.has(upper), `PF-CASE: ${upper} is the name on the disk`).toBe(true)
  pinInside(r, root, upper)
  pinInside(r, root, name)
  r.step(3)
  const { app } = await engineStart(r, root, VB, 'pf-case')
  const s = await engineState(app)
  r.note(`PF-CASE: the engine status ${JSON.stringify({ afterUpdate: s.afterUpdate, llama: llamaOf(s) })}`)
  expect([llamaOf(s)?.relation, llamaOf(s)?.installed, s.missingFamilies.includes('llama_cpp')], `PF-CASE: the pin current from ${upper}`).toEqual(['current', pin, false])
  expect((await problemsOf(app)).filter((p) => p.family === 'llama_cpp'), 'PF-CASE: no verdict').toEqual([])
  await modelsHolding(r, app, [en['models.lead']], 'PF-CASE: the AI Model screen drawn')
  // An absent notice: the screen drawn, then 10 s for either to come (neither may).
  const absentUntil = Date.now() + hangBudgetMs(10_000)
  let text = await body(app)
  while (!text.includes(en['models.engineProblem.pinTitle']) && !text.includes(en['models.engineUpdate.title']) && Date.now() < absentUntil) {
    await nap(250)
    text = await body(app)
  }
  expect([text.includes(en['models.engineProblem.pinTitle']), text.includes(en['models.engineUpdate.title'])], 'PF-CASE: no pin notice, no update offer').toEqual([false, false])
  await modelOk(r, app, `PF-CASE: the model from ${upper}`)
  expect(runsFrom(await chatFrom(r, root, `PF-CASE: ${upper}`), name), `PF-CASE: the chat server runs from ${upper}`).toBe(true)
  expect(engineFolders(llamaDir(root)), 'PF-CASE: the start kept every engine folder (no prune, no clean-up)').toEqual(renamed)
  await appLog(r, app, 'pf-case')
  await r.quit(app)
  renameCase(r, llamaDir(root), upper, name, 'PF-CASE: the name put back')
  r.step(4)
  await pfEnd(r, root, (await engineStart(r, root, VB, 'pf-case-end')).app)
}

/** A disk snapshot of TC-E and TB-E (spike 6's `Save-DiskSnapshot`), its line in the walk log and in
 *  `<logs>\engine-logs\part8-<row>-disk.txt`. */
function snapshot(r: Row, root: Root, label: string): DiskSnapshot {
  const s = diskSnapshot(label, root.dir)
  r.note(`disk: ${s.line}`)
  const dir = join(walk.run.logDir, 'engine-logs')
  fs.mkdirSync(dir, { recursive: true })
  fs.appendFileSync(join(dir, `part${walk.part}-${r.name}-disk.txt`), `${s.line}\n`)
  return s
}

/**
 * TC-E (draft §4; S6-A-N, spike-6-steps.md:49-99, its Part A on the box): three whole updates of MS's root of three systems
 * by the full file U-F on the USB 3 stick, each on a root of its own and timed as spike 6 times it, read at seven points by
 * `diskSnapshot` (spike A's five, and the walk's "after restart" and "after the hook"): vAp with b9849 and one document;
 * the import (to "Restart and update"); the restart (the press to vB's window); the first start (the window to the unlock
 * screen); the hook (the window to its release-written line); the unlock, the document listed and the offer; the engine
 * offer's install by the download (C39; the network window for the job only) and one answer (spike A step 11); a second
 * start to the unlocked app. Each run's update.log is saved and the security program read (K-O6: recorded, never worked
 * around). Without U-F: TC-E NOT WALKED with MS's reason.
 *
 * T11.6 fix 6c: the AP (the apply's start of vB) has no DevTools page, so the first start is read in its window by UI
 * Automation (the unlock screen's title, as the timing leg reads it; not read within its bound: null, noted, the row goes
 * on). After the hook (and its snapshot) the AP is quit, and the unlock, the document, the offer, the AI Model screen, the
 * engine install and the answer run in a walk start of vB with DevTools (as TB-E and MS reach their offer after the
 * update), not in the AP's own session; the second start (`secondStart`) is the start after that one. The snapshot names
 * stay.
 */
async function tcE(r: Row): Promise<void> {
  const m = walk.manifest
  if (m.uF === null) {
    r.note(`TC-E NOT WALKED: ${m.multi}`)
    r.run.fact(`part 8 TC-E NOT WALKED: ${m.multi}`)
    return
  }
  const uF = m.uF
  r.note(`K-O6: the owner\u{2019}s Norton exception for the walk\u{2019}s folders: ${avException()} (${AV_EXCEPTION_VARIABLE})`)
  if (!modelHere()) r.note(`TC-E: ${MODEL_VARIABLE} is unset: spike A step 11\u{2019}s answer is NOT WALKED (the install is)`)
  r.note('TC-E (T11.6 fix 6c): the AP has no DevTools page: its first start is read by UI Automation; after the hook the AP is quit, and the checks after the hook and the engine install run in a walk start of vB, not in the AP\u{2019}s own session; secondStart is the start after that one')
  const pin = toPins().pin
  for (const n of [1, 2, 3]) {
    const t0Run = Date.now()
    const t: Record<string, number | null> = {}
    const root = msRoot(r, uF, `-${n}`)
    for (const os of ['linux', 'mac']) {
      fs.mkdirSync(join(llamaDir(root), os), { recursive: true })
      fs.writeFileSync(join(llamaDir(root), os, 'hr-walk-stand-in.txt'), `A stand-in of the ${os} engine (TC-E).\n`, { flag: 'wx' })
    }
    if (modelHere()) await modelOnto(r, root)
    const vap = await apEngine(r, root)
    await addDoc(r, vap)
    snapshot(r, root, 'A before import')
    await page(vap).run('return await w.settingsTab(w.L.settings, w.L.updatesTab)', 60_000)
    let t0 = Date.now()
    await importUpdate(r, root, vap, 'U-B', { file: uF.file })
    t.import = Date.now() - t0
    const imported = snapshot(r, root, 'A after import')
    r.note(`TC-E run ${n}: U-F is ${uF.size} bytes; updates\\ holds ${imported.updatesBytes} bytes after the import`)
    const p = await pressRestart(r, root, vap, 'U-B', { from: 'vAp', uF: true })
    assertH(r, p)
    expect(await waitT(r, p), 'T').toEqual([])
    const ap = await confAp(r, p)
    t.restart = ap.windowAt - p.at
    snapshot(r, root, 'A after restart')
    // The AP has no DevTools page (fix 6c): the unlock screen's title read in its window by UI Automation.
    const unlockAt = await uiaShown(r, ap.mainPid, en['gate.unlock.title'], testBudgetMs(5 * MIN))
    t.firstStart = unlockAt === null ? null : unlockAt - ap.windowAt
    if (unlockAt === null) r.note(`TC-E run ${n}: firstStart null: UI Automation did not read "${en['gate.unlock.title']}" in the AP\u{2019}s window within its bound`)
    const last = await hookEnd(r, root, p.f.offset, 'release-written', testBudgetMs(5 * MIN))
    // The hook's end by its release-written line's own time (to the second), else when the walk read it.
    t.hook = (lineTime(last) ?? Date.now()) - ap.windowAt
    const hook = hookLinesOf(lines(r, p), 'win32')
    r.note(`TC-E run ${n}: the hook ${JSON.stringify(hook)} (its release-written ${lineTime(last) === null ? 'without a time, read' : 'timed'} ${t.hook} ms after the window)`)
    expect(hook[0] ?? '', `TC-E run ${n}: Windows\u{2019} (2a), every app verified`).toMatch(new RegExp(` apps=${uF.systems.length} .*damaged=0 envelope=verified$`))
    expect(hook.at(-1), `TC-E run ${n}: the hook\u{2019}s (6)`).toBe(hookLine('win32', 'release-written', `seen=${VB} by=hook result=written`))
    snapshot(r, root, 'A after the hook')
    // Fix 6c: the AP quit; the rest of the first start in a walk start of vB (English, the shell, the network off), as
    // TB-E's and MS's after the update.
    await r.quit(ap)
    const vb = (await engineStart(r, root, VB, `tc-e-${n}-vb`)).app
    expect(await docListed(vb), `TC-E run ${n}: the document is in Documents`).toBe(true)
    await expectOffer(r, vb)
    await modelsBody(r, vb, [en['models.lead']])
    snapshot(r, root, 'A after first start')
    const before = engineFolders(llamaDir(root))
    noteDownload(r, await enginePlan(vb, UPDATE), toPins())
    t0 = Date.now()
    const job = await netWindow(r, root, vb, `TC-E run ${n}: the engine offer\u{2019}s install`, async () => jobEnd(r, vb, started(await jobStart(r, vb, UPDATE)).jobId, testBudgetMs(30 * MIN)))
    t.engine = Date.now() - t0
    await avJob(r, job, `TC-E run ${n}: the engine offer\u{2019}s install`)
    expect([job.status, job.unverified ?? false], `TC-E run ${n}: the engine installed, its archives\u{2019} sha256 the pins\u{2019}`).toEqual(['done', false])
    await avStop(r, [join(llamaDir(root), pinName(pin))], `TC-E run ${n}: the engine offer\u{2019}s install`)
    if (modelHere()) await modelOk(r, vb, `TC-E run ${n}: the model after the engine`)
    snapshot(r, root, 'A after engine')
    await r.quit(vb)
    t0 = Date.now()
    const second = await engineStart(r, root, VB, `tc-e-${n}-second`)
    t.secondStart = Date.now() - t0
    expect(await docListed(second.app), `TC-E run ${n}: the document after the second start`).toBe(true)
    expect(pinFolderProblems(llamaDir(root), 'win', pin, before), `TC-E run ${n}: checks 1 to 3`).toEqual([])
    await engineOwn(second.app, pin, `TC-E run ${n}: check 4`)
    await r.quit(second.app)
    snapshot(r, root, 'A after second start')
    for (const [k, ms] of Object.entries(t)) if (ms !== null) r.run.time(`TC-E: ${k}`, ms, root.leg)
    r.note(`TC-E run ${n} (ms): ${JSON.stringify(t)}`)
    r.run.fact(`part 8 TC-E run ${n} (ms): ${JSON.stringify(t)}`)
    evidence(r, `run${n}-update-log`, logLines(root))
    r.note(`TC-E run ${n}: the security program since the run began: ${await securityState(r.ps, t0Run)}`)
    r.step(n)
  }
}

/** A job's statuses (downloading, verifying, extracting, done) as the screen shows them, each with its first sighting
 *  (100 ms polls) after `t0`; answers them and the job's end. */
async function phasesOf(r: Row, app: AppRun, jobId: string, t0: number, ms: number): Promise<{ job: EngineJob; phases: Array<[string, number]> }> {
  const phases: Array<[string, number]> = []
  const until = Date.now() + ms
  for (;;) {
    const s = await page(app).eval<EngineJob>(`window.api.getEngineJob(${JSON.stringify(jobId)})`, 30_000)
    if (phases.at(-1)?.[0] !== s.status) phases.push([s.status, Date.now() - t0])
    if (TERMINAL.includes(s.status) || Date.now() > until) {
      r.note(`the engine job ${jobId}: ${s.status}${s.error === null ? '' : ` (${s.error})`}; its statuses ${phases.map(([st, at]) => `${st} at ${at} ms`).join(', ')}`)
      return { job: s, phases }
    }
    await nap(100)
  }
}

/**
 * TB-E (draft §4; S6-B-N, spike-6-steps.md:101-132, its Part B on the box; C39): two timed real downloads of b12110 into
 * `win@b12110\` on the USB 3 stick: the first is the offer after U-B; for the second the pin folder is moved away within
 * the root (spike B step 1's move), so the offer stands again. Each: the plan logged (host, size, sha256), the job's
 * statuses with their first sightings (`phasesOf`), the four checks, the model's answer from the pin folder, the engine
 * folder's bytes and B's snapshots; the moved folder deleted after the second (step 8). K-O6: the security program read
 * and recorded.
 */
async function tbE(r: Row): Promise<void> {
  if (!modelHere()) throw new Error(`TB-E needs ${MODEL_VARIABLE} (spike B step 5: the model answers)`)
  r.note(`K-O6: the owner\u{2019}s Norton exception for the walk\u{2019}s folders: ${avException()} (${AV_EXCEPTION_VARIABLE})`)
  const ready = await updatedRoot(r, 'E', { model: true })
  const root = ready.root
  let app = ready.app
  const name = pinName(toPins().pin)
  const moved = join(root.dir, 'spike6-engine-moved')
  for (const n of [1, 2]) {
    if (n === 2) {
      await r.quit(app)
      fs.renameSync(join(llamaDir(root), name), moved)
      snapshot(r, root, 'B engine moved away')
      app = (await engineStart(r, root, VB, 'tb-e-2')).app
      expect(llamaOf(await engineState(app))?.relation, 'TB-E: the offer stands again (the pin folder moved away)').toBe('older')
    }
    const before = engineFolders(llamaDir(root))
    const bytes = noteDownload(r, await enginePlan(app, UPDATE), toPins())
    const t0 = Date.now()
    const { job, phases } = await netWindow(r, root, app, `TB-E download ${n}`, async () => phasesOf(r, app, started(await jobStart(r, app, UPDATE)).jobId, t0, testBudgetMs(30 * MIN)))
    for (const [status, ms] of phases) r.run.time(`TB-E: ${status} first seen`, ms, root.leg)
    r.run.fact(`part 8 TB-E download ${n}: ${bytes} bytes by the plan; ${phases.map(([s, ms]) => `${s} ${ms} ms`).join(', ')}`)
    await avJob(r, job, `TB-E download ${n}`)
    expect([job.status, job.unverified ?? false], `TB-E download ${n}: done, its archives\u{2019} sha256 the pins\u{2019}`).toEqual(['done', false])
    await avStop(r, [join(llamaDir(root), name)], `TB-E download ${n}`)
    app = await fourChecks(r, root, app, before, `TB-E download ${n}`)
    await modelOk(r, app, `TB-E download ${n}`)
    expect(runsFrom(await chatFrom(r, root, `TB-E download ${n}`), name), `TB-E download ${n}: the chat server runs from ${name}`).toBe(true)
    r.note(`TB-E download ${n}: ${filesIn(llamaDir(root)).bytes} bytes in the engine folder`)
    snapshot(r, root, 'B after engine install')
    r.note(`TB-E download ${n}: the security program since the row began: ${await securityState(r.ps, r.started)}`)
    r.step(n + 2)
  }
  checkPlace(moved, 'delete')
  fs.rmSync(moved, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  snapshot(r, root, 'B old engine deleted')
  await r.quit(app)
}

describe.runIf(part('8'))('update walk part 8: the engines after an update (P11b T11.6; the box and windows-2025, three rows on macOS and Linux, three more on their exFAT images)', () => {
  // The final teardown (when part 8 is the last part) goes before the part's hooks (finalTeardown).
  const track = finalTeardown('8')
  partHooks('8')

  it('G0: the guards, vAp and the host facts', track('G0', g0), testBudgetMs(5 * MIN))
  // Round 4 (rulings 3 RN-APFS): the macOS and Linux jobs' row (bash.BASH_ONLY_ROWS, outside PART_ROWS), before their ED
  // and EF, whose roots copy its install; the Windows side skips it.
  it(
    'RN: vAp\u{2019}s own engine install on the runner\u{2019}s own disk, its links kept, then Install the AI engine again with no model (macOS and Linux; RN-APFS, T11.3l 6.13 and 6.14 b)',
    (ctx) => {
      if (!BASH) ctx.skip('the macOS and Linux jobs\u{2019} row')
      return bashRow('RN', bashRn)
    },
    testBudgetMs(40 * MIN)
  )
  it('EF: the file way with the network off, the four checks', BASH ? () => bashRow('EF', ef) : track('EF', ef), testBudgetMs(40 * MIN))
  it('ED: the download way, the network on for the job only, the four checks', BASH ? () => bashRow('ED', ed) : track('ED', ed), testBudgetMs(40 * MIN))
  // Round 4b-3 (cut B; rulings 3 K-O1): the macOS and Linux visit steps on an exFAT image a GitHub-hosted runner makes
  // (bash.IMAGE_ROWS, bash-only rows outside PART_ROWS, walked by the bash jobs' own step after RN, EF and ED); the
  // Windows side skips them. On a Linux runner whose kernel does not mount the image as exfat each is NOT WALKED, written.
  it(
    'XF-PIN: on an exFAT image, vAp\u{2019}s own install, the update with its folder fsyncs (CF-61), the download into the pin folder, r1-4 (macOS and Linux runners)',
    (ctx) => {
      if (!BASH) ctx.skip('the macOS and Linux jobs\u{2019} row')
      return bashRow('XF-PIN', xfPin)
    },
    testBudgetMs(40 * MIN)
  )
  it(
    'XF-R5: on an exFAT image, Install the AI engine again beside two siblings, the verdict without a model (macOS and Linux runners; T11.3m 7B, T11.3l 6.9)',
    (ctx) => {
      if (!BASH) ctx.skip('the macOS and Linux jobs\u{2019} row')
      return bashRow('XF-R5', xfR5)
    },
    testBudgetMs(30 * MIN)
  )
  it(
    'XF-RM: on an exFAT image, the engine swap killed at its four points and the next start\u{2019}s recovery (macOS and Linux runners; T11.3m RM, T11.3l 6.10)',
    (ctx) => {
      if (!BASH) ctx.skip('the macOS and Linux jobs\u{2019} row')
      return bashRow('XF-RM', xfRm)
    },
    testBudgetMs(60 * MIN)
  )
  it('EI: the file way cut off at the stage, by a kill and by a quit; the next start and a re-install', track('EI', ei), testBudgetMs(120 * MIN))
  it('EG: Go back after a pin-folder install, then the forward re-import', track('EG', eg), testBudgetMs(60 * MIN))
  // The rows on the USB 3 stick, last (rulings 3, K-O6).
  it('EP: the pin change on the USB 3 stick, the file way offline, a model answers (the box)', track('EP', ep), testBudgetMs(45 * MIN))
  it('MS: one root of three systems, U-F, then Linux in WSL on its copy (the box)', track('MS', ms), testBudgetMs(90 * MIN))
  it('MS-K: the Windows-to-Linux resume, a kill in place of the pull (the box)', track('MS-K', msK), testBudgetMs(60 * MIN))
  // P11b T11.6 round 4b-1 (draft §4): spike 6's timings on the box (S6-A-N, S6-B-N).
  it('TC-E: three whole updates by U-F on MS\u{2019}s root, timed, seven disk points each (spike 6 A, the box)', track('TC-E', tcE), testBudgetMs(150 * MIN))
  it('TB-E: two timed downloads of b12110 into its pin folder on the USB 3 stick (spike 6 B, the box)', track('TB-E', tbE), testBudgetMs(60 * MIN))
})
