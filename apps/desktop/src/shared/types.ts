// Shared type contracts between the Electron main process, preload bridge, and
// the React renderer. This is the typed surface referenced by BUILD_STATE.md §4.
// Keep these in sync with the IPC handlers in src/main/ipc and the spec §9.1.

import { t, type DataPlace, type UiLanguageSetting } from './i18n'
import type { SkillKind, SkillNoteRef, SkillPermissions, SkillTrustedLevel } from './skill-manifest'
import type { RuntimeFamily } from './runtime-sources'
export type { SkillNoteRef } from './skill-manifest'

export type HardwareProfile = 'TINY' | 'LITE' | 'BALANCED' | 'PRO' | 'UNKNOWN'

export type WorkspaceMode = 'encrypted' | 'plaintext_dev'

/**
 * Why OCR is or is not on offer (#232). `'missing'` = no language files on the drive; the other
 * three mirror the engine's `OcrAvailability`: `'probing'` = packaged build, startup proof still
 * running; `'unavailable'` = files present but the recognizer cannot run here; `'available'`.
 */
export type OcrState = 'available' | 'probing' | 'unavailable' | 'missing'

/**
 * What re-reading the drive's `ocr/` folder did to the OCR engine slot after an in-app install
 * (#410, `refreshOcrSlot` in `main/services/compose-services.ts`):
 *   - `'activated'`       — the slot was empty (or its engine could not start) and now holds an
 *                           engine that proved it runs; no restart needed;
 *   - `'restartRequired'` — a live engine is serving a different language set than the folder now
 *                           holds; it is never replaced mid-session, so the new files wait for a
 *                           restart;
 *   - `'unchanged'`       — nothing to activate (the engine already serves this language set, or
 *                           the folder still holds no language files);
 *   - `'startFailed'`     — an engine exists but could not start (the #232 verdict): a gap in this build, or
 *                           a language file that is still damaged.
 */
export type OcrRefreshOutcome = 'activated' | 'restartRequired' | 'unchanged' | 'startFailed'

/**
 * What keeps the speech transcriber (dictation + audio import) from being available (#527).
 * The transcriber needs TWO pieces — the whisper.cpp engine binary and the speech-model
 * weights — and each surface must name the one that is really missing:
 *   - `'model'`              — the engine is on the drive, the speech model is not;
 *   - `'engine'`             — the speech model is on the drive, the engine is not, and the
 *                              engine has a build for this system (the AI Model screen installs it);
 *   - `'model-and-engine'`   — neither is on the drive; both can be fetched in-app;
 *   - `'engine-unsupported'` — no engine on the drive AND no engine build for this system, so
 *                              nothing the app can download makes the transcriber work here.
 */
export type TranscriberMissing = 'model' | 'engine' | 'model-and-engine' | 'engine-unsupported'

/**
 * Why an engine that IS on the drive cannot run on this computer (#530): the operating system
 * refused to start the program before it printed a single line of its own.
 *   - `'library-missing'`    — a system library it needs is not installed (Linux: `libgomp.so.1`);
 *   - `'system-too-old'`     — the system predates what the engine was built for (Linux: a
 *                              `GLIBC_2.34` / `GLIBCXX_3.4.30` version, or OpenSSL 3, is missing);
 *   - `'files-damaged'`      — a library the ENGINE ships next to its program is missing or broken;
 *   - `'vc-runtime-missing'` — Windows lacks the Microsoft Visual C++ runtime every engine imports;
 *   - `'blocked'`            — Windows code integrity (Smart App Control) refused the program.
 * One reason is no refusal at its start (#1079):
 *   - `'processor-unsupported'` — the program ran into an instruction this computer's processor does not have
 *                              (Linux: the voice engine needs AVX2). Nothing the user can install changes that.
 */
export type EngineProblemReason =
  | 'library-missing'
  | 'system-too-old'
  | 'files-damaged'
  | 'vc-runtime-missing'
  | 'blocked'
  | 'processor-unsupported'

/**
 * The engine families an {@link EngineProblem} can name (#530). The knowledge-pack tools are
 * deliberately not one: their Linux and macOS builds are static, and the Windows case is a
 * documented limitation.
 */
export type EngineProblemFamily = 'llama_cpp' | 'whisper_cpp'

/**
 * A session verdict (#530, `architecture.md` "Engine load failures"): this engine cannot run on
 * this computer. Held in memory only — never persisted, so a restart after the fix starts clean —
 * and never a GPU or a model fault. Carries no path: `name` is a file NAME or a version tag.
 */
export interface EngineProblem {
  family: EngineProblemFamily
  reason: EngineProblemReason
  /** The system that refused it; the copy differs per OS. */
  os: 'win' | 'mac' | 'linux'
  /**
   * What the loader named, when it named something: a library file name (`libgomp.so.1`,
   * `msvcp140.dll`) or a version requirement (`GLIBC_2.34`). Never a path.
   */
  name?: string
  /** Diagnostics only (guidelines §7): how the program ended, e.g. `exit code 127`, `exit code 0xC0000135`. */
  exit: string
  /**
   * #532: a `'files-damaged'` verdict about the very program this session's engine install just
   * put on the drive — a fresh copy, checked against its pinned SHA-256, that still does not load.
   * Its own files are then unlikely to be the cause (on Windows, often an outdated Visual C++
   * Redistributable), so the UI stops offering another reinstall (#1026: except when `exit` is
   * `not started`: the check before the start found a file gone or changed since the install, and
   * another install repairs that). #670: the verdict keeps it for
   * every later damaged-files report until it is dropped, whichever program it is about (on a Kit,
   * the `cpu/` net the ladder reaches next). Absent otherwise.
   */
  afterInstall?: boolean
  /**
   * App-update F-31 (§6.6 "The lookup"; T8.8 E13): a `'files-damaged'` verdict about an update's pin folder
   * (`<os>@<P>/`, a file it recorded gone or its marker damaged), which the status read reports while the
   * lookup runs the current copy (`<os>/`): the engine keeps working. The notice says the new engine's files
   * are damaged and offers both reinstalls (download and files); "Check again" checks that folder's program.
   * Never `afterInstall`. Absent otherwise.
   */
  pinFolder?: boolean
}

/** What "Check again" (`engine:recheck`, #530) found: the problems still present after the check. */
export interface EngineRecheckResult {
  problems: EngineProblem[]
}

/**
 * #888: the window's answer to "save before the window closes" (`EVENTS.saveBeforeClose`).
 * `unsaved` = a change is still not written (a failed or hung write); main then asks the user
 * before closing. Only `unsaved: false` lets the window close without asking.
 */
export interface SaveBeforeCloseResult {
  unsaved: boolean
}

export interface AppStatus {
  appName: string
  appVersion: string
  /**
   * Effective offline state: true unless policy permits network AND the user has
   * opted in (`offlineMode = !networkAllowed`). See `PolicyStatus` (spec §3.6).
   */
  offlineMode: boolean
  /** Effective network permission = policy ceiling ∧ user setting. */
  networkAllowed: boolean
  activeModelId: string | null
  /**
   * W-70 (app-update plan, T3.11): `activeModelId` names a model this version cannot list (a newer version chose it
   * before a "Go back"), so it is never started (the unlock's notice C09 says why) and Home shows its no-model state
   * rather than "Getting ready…". Read once per unlocked session and model id. Optional so older status fixtures stay
   * valid; absent reads as false.
   */
  activeModelUnavailable?: boolean
  hardwareProfile: HardwareProfile
  workspaceMode: WorkspaceMode
  workspaceReady: boolean
  /** Total RAM of THIS machine, rounded to whole GB (drives the Models RAM gate copy). */
  machineRamGb: number
  /**
   * A speech transcriber is available (whisper binary + weights present). Gates the
   * composer mic — availability-driven, no settings key.
   */
  dictationAvailable: boolean
  /**
   * Why `dictationAvailable` is false (#527) — see `TranscriberMissing`; null while a
   * transcriber is selected. Optional so older status fixtures stay valid (the `ocrState`
   * shape); a renderer that finds it absent falls back to the speech-model copy.
   */
  transcriberMissing?: TranscriberMissing | null
  /**
   * Engines on the drive that cannot run on this computer (#530) — the chat engine first. Empty
   * while nothing has failed to load this session. Optional so older status fixtures stay valid.
   */
  engineProblems?: EngineProblem[]
  /**
   * Local text recognition (OCR) is available: the language files exist in the drive's `ocr/`
   * dir and the recognizer can run in this build (#232: false while a packaged build's startup
   * probe runs and after a worker failure). Gates the "Make searchable (OCR)" offer and photo
   * imports — availability-driven, no settings key.
   */
  ocrAvailable: boolean
  /**
   * Why `ocrAvailable` is what it is (#232) — see `OcrState`. Additive + optional so older
   * status fixtures stay valid (the `translationDevice` shape).
   */
  ocrState?: OcrState
  /**
   * The TranslateGemma translation sidecar is available (llama-server binary + the
   * translation-role GGUF present at startup). Gates the Documents "Translate" action —
   * availability-driven, no settings key (the `ocrAvailable` pattern). Read from the
   * composed `ctx.translator`, so this flag can never disagree with the doc-task guard.
   */
  translationAvailable: boolean
  /**
   * The translation sidecar's device outcome as of its LAST cold start (issue #42 reopen), or
   * null before the first start of the session / when translation is unavailable. Feeds the
   * Translate screen's #36-style device hint, so a silent `--fit` PARTIAL offload (a resident
   * chat model took the VRAM → ~CPU-speed decode under a GPU posture) is visible instead of
   * reading as "GPU translation not working". Optional so older status fixtures stay valid.
   */
  translationDevice?: TranslationDeviceStatus | null
  /**
   * Live state of the opt-in local API endpoint (`ctx.localApi?.status()`), or null when
   * no server object exists (workspace locked, feature never enabled). Additive +
   * optional so older status fixtures stay valid — the `translationDevice` shape.
   */
  localApi?: LocalApiStatus | null
}

/**
 * What the local API endpoint is doing right now — COUNTS AND STATE ONLY. The endpoint
 * stores no request content anywhere (D1), so nothing here can identify a caller or a
 * prompt. Produced by `LocalApiServer.status()` (main/services/local-api/server.ts) and
 * carried to the renderer on `AppStatus.localApi`.
 */
export interface LocalApiStatus {
  running: boolean
  port: number | null
  tokenRequired: boolean
  requestsServed: number
  rejectedCount: number
  /** Why the last start failed (the Settings card's error surface); null while clean. */
  lastError: 'port_in_use' | 'start_failed' | null
  /** An external request is generating RIGHT NOW (drives the D5 concurrent-use warning). */
  externalActive: boolean
  /**
   * Epoch ms of the last time an in-app turn pre-empted an external request (D8), or
   * null. Lets the card explain a collision that already happened instead of showing a
   * permanent scold — the warning fires when it is true (UX-L1).
   */
  lastPreemptedAt: number | null
}

/**
 * What the Settings card shows in its "Connect another app" block: the exact string to
 * paste as the client's base URL, and the access key MASKED (`hr-…abcd`). The full key
 * never crosses IPC — copying happens main-side (`localApi:copyKey`).
 */
export interface LocalApiConnectionInfo {
  /** e.g. `http://127.0.0.1:4980/v1` — the single source of truth for what to paste. */
  serverAddress: string
  /** Masked display form, or null when no key exists yet and none is required. */
  maskedKey: string | null
}

/**
 * The observed device outcome of one translation-sidecar cold start (issue #42 reopen; produced
 * by `TranslationRuntime.deviceStatus()` in `main/services/translation/runtime.ts`). The layer
 * split is parsed from llama.cpp's own load log (`load_tensors: offloaded X/Y layers to GPU`) —
 * the only place the real `--fit` outcome is reported; null when the server printed no offload
 * line. The line is no evidence of a card on its own (#671): see `gpuBuffers`.
 */
export interface TranslationDeviceStatus {
  /** The launch posture: 'auto' = GPU auto-offload (no device args), 'cpu' = forced `--device none`. */
  device: 'auto' | 'cpu'
  /** Layers the server reported offloaded to the GPU, or null when unreported. */
  gpuLayers: number | null
  /** The model's total layer count from the same log line, or null. */
  totalLayers: number | null
  /**
   * #671: did the same load log put any of the model's buffers — weights, context cache, recurrent
   * state or compute — on a device its own `device_info` block lists as a graphics device
   * (`PlacementParser.holdsGpuBuffers`, the evidence the chat label uses since #653)? `false` when
   * every buffer it printed was under a CPU-side label: a start with no usable graphics device, and
   * one under `--device none`, print `offloaded 49/49 layers to GPU` all the same, so such a start
   * ran on the processor whatever the split says. Absent when there is nothing to judge by: no
   * buffer line, or one under a label that is neither CPU-side nor a listed GPU
   * (`PlacementParser.gpuBufferEvidence`). Read through `translationRanOnProcessor`.
   */
  gpuBuffers?: boolean
  /** Is the sidecar currently up? False after the 2-min idle teardown / lock / a crash. */
  live: boolean
  /**
   * #473: why the headroom gate put this start on the processor, so the Translate screen can say
   * so. Absent on a GPU start, and on a processor start that Settings or the session fallback
   * latch chose.
   */
  cpuCause?: TranslationCpuCause
}

/**
 * #473: the headroom gate's reasons for a processor start — it would not fit beside the chat model
 * on the card; a chat model was starting (the chat model takes the card first); it does not fit on
 * this card at all.
 */
export type TranslationCpuCause = 'beside-chat' | 'chat-starting' | 'too-large'

// ---- Privacy / offline policy (spec §6 config/policy.json + §3.5/§3.6) ----

/** Network permissions (spec §6 policy.json `network` block). Deny-by-default. */
export interface NetworkPolicy {
  allowModelDownloads: boolean
  allowUpdateChecks: boolean
  /** Always treated as off; the app has no telemetry and no toggle for it. */
  allowTelemetry: boolean
  /**
   * Policy ceiling for the opt-in local API (loopback-only inbound endpoint, local-api
   * wave). Restrict-only like every policy field: effective = this ∧ the user's
   * `localApiEnabled` setting. File key: `allow_local_api`. O3: STANDALONE allows it
   * (the setting is still default-off behind consent); O4: commercial prepared drives
   * write an explicit `false`.
   */
  allowLocalApi: boolean
}

/** Workspace policy (spec §6 `workspace` block). */
export interface WorkspacePolicy {
  encryptionRequired: boolean
  allowPlaintextDevMode: boolean
}

/** Model-verification policy (spec §6 `models` block). */
export interface ModelsPolicy {
  allowUnverifiedModels: boolean
  requireManifest: boolean
  requireSha256Match: boolean
}

/** The merged, effective privacy policy (spec §6). */
export interface PrivacyPolicy {
  network: NetworkPolicy
  workspace: WorkspacePolicy
  models: ModelsPolicy
}

/**
 * What `getPolicy()` returns: the effective policy plus the derived network flags
 * the UI needs to distinguish "off by choice" from "disabled by policy" (spec §3.6).
 */
export interface PolicyStatus {
  policy: PrivacyPolicy
  /**
   * A `config/policy.json` was found and read: `true` for a malformed one too (its parse falls back to the base
   * policy), `false` when it is missing or the read failed. Not "the policy parsed": the update policy's "policy file
   * unreadable" comes from `readUpdatePolicy`'s `file`, never from this field.
   */
  policyFilePresent: boolean
  /** A `config/drive.json` was found + parsed. */
  driveFilePresent: boolean
  /** The user's `allowNetwork` setting (the Settings toggle). */
  allowNetworkSetting: boolean
  /** Policy ceiling: does the policy permit any network at all? */
  networkAllowedByPolicy: boolean
  /** Effective permission = policy ceiling ∧ user setting. */
  networkAllowed: boolean
  /** `!networkAllowed`. */
  offlineMode: boolean
  /** Always false — telemetry is never enabled and has no toggle. */
  telemetryAllowed: boolean
}

// ---- Workspace vault / encryption (spec §3.5/§7.9) ----

/** Lifecycle state of the workspace as seen by the app shell / unlock gate. `start_failed` (#1024): the back end's start
 *  threw, so nothing can be opened in this run; only the failure state's `getWorkspaceState` answers it
 *  (`main/ipc/registerStartFailureIpc.ts`), never the workspace controller. */
export type WorkspaceStateName = 'uninitialized' | 'locked' | 'unlocked' | 'start_failed'

/**
 * #1024: what the gate words about a back-end start that threw. `drive_not_writable`: the drive refused a write (an
 * access rule that denies new folders, a folder mode without write, a read-only mount, SQLite's read-only result);
 * `drive_full`: no space left (or a quota, or SQLite's full result); `other`: anything else, a fault of the app included.
 */
export type StartFailureCause = 'drive_not_writable' | 'drive_full' | 'other'

/** #1024: why the back end could not start. Content-free by construction: a cause and the error's code, never its
 *  message (which names the drive's paths) and never free text (`main/services/start-failure.ts`). */
export interface BackendStartFailure {
  cause: StartFailureCause
  /** An errno code (`EPERM`, `ENOSPC`), a Node code (`ERR_…`), `SQLITE_<n>` for SQLite's result code, or null. */
  code: string | null
}

/**
 * #1146: where this start's data lies, for the texts that name the place. Decided once per start
 * (`main/services/data-place.ts`), before anything is made on the computer. A fact that is left out is not known, and a
 * sentence that needs it does not show.
 */
export interface DataPlaceInfo {
  /** `computer`: no drive root was found, so the data lies in the app-data folder of the user's account. `drive`: every
   *  other root, a prepared drive or the folder a start file named. Picks the `@computer` form of the texts that have one. */
  place: DataPlace
  /** With the data on the computer: the folder that holds the app file, where the system tells it (not on a Mac). */
  startedFrom?: string
  /** With the data on the computer: whether `startedFrom` is on another drive than the data. True only without a doubt. */
  startedFromOtherDrive?: boolean
  /** On a prepared drive (not on a Mac): whether this computer's own app-data folder holds a workspace as well. */
  computerHoldsWorkspace?: boolean
}

/**
 * #1146: the question at the first start, where HilbertRaum keeps the data, as the gate shows it. `ask`: the card with its
 * two answers. `done`: the drive the app was started from is set up in this run, and the app has to be started again.
 */
export type PlaceQuestion =
  | {
      kind: 'ask'
      /** The folder that holds the app file: where the drive answer would put the data. */
      folder: string
      /** The one system the drive then works on (its app file is the only one there). Not translated. */
      system: 'Windows' | 'Linux'
      /** `folder` already holds a HilbertRaum workspace: the drive answer opens that one at the next start. */
      holdsWorkspace: boolean
      drive: PlaceDriveAnswer
    }
  | { kind: 'done' }

/** #1146: whether the drive answer can be given, or which sentence stands in its place. */
export type PlaceDriveAnswer =
  | { offered: true }
  /** The folder can't become a sound drive as it is; `appFileName` is the name the app file needs in a folder of its own. */
  | { offered: false; because: 'folder'; appFileName: string }
  | { offered: false; because: 'space'; freeBytes: number; neededBytes: number }

/**
 * #1146: the answer of the call that sets the drive up. `ok`: it is set up; `state` carries the question as `done`.
 * `changed`: nothing was written, because the facts are no longer the ones on the card; `state` carries the new ones.
 * `not_writable` and `other`: it is not set up and the card stays; `details` is what "Copy details for support" copies:
 * version, system, the step that failed and the system's error code, never a path.
 */
export type SetUpDriveResult =
  | { ok: true; state: WorkspaceStateInfo }
  | { ok: false; reason: 'changed'; state: WorkspaceStateInfo }
  | { ok: false; reason: 'not_writable' | 'other'; details: string }

/** What `getWorkspaceState()` returns — drives the onboarding/unlock gate. */
export interface WorkspaceStateInfo {
  state: WorkspaceStateName
  /** Active/declared mode; null only when uninitialized with no choice yet made. */
  mode: WorkspaceMode | null
  /** Whether choosing a plaintext (developer) workspace is permitted by policy + env. */
  plaintextAllowed: boolean
  /** Policy requires encryption — onboarding may not offer plaintext. */
  encryptionRequired: boolean
  /**
   * What the lock screen must tell the user before the unlock, one notice per value: why the changes since the previous
   * lock are lost, or (#911) that the encrypted file was missing and the start kept the only copy.
   * `working_copy_lost`: a lock finished at the last good snapshot because the working file was gone
   * or no longer a database (#855), or the startup salvage had to shred the last session's only
   * fresh copy (#875). `session_not_closed` (#892): the app ended without locking (a power cut, the
   * drive pulled out, a kill), and the startup sweep shredded the session it left;
   * `session_not_closed_full`: the same with less free space on the drive than a lock needs (how a
   * quit on a full drive ends), so the copy asks the user to free space. Set while the workspace is
   * locked, on what `lockWorkspace` returns and on `getWorkspaceState()` alike, until the next
   * successful unlock; `config/working-copy-lost.json` carries it across a restart (#875). Under a
   * newer-build verdict (#845) startup does not read the marker.
   * `encrypted_file_missing` (#911): `.enc` was missing from the drive, so the start kept the working
   * file, the only copy of the workspace, unencrypted as `<db>.recovery`; the next unlock with the
   * right password encrypts it again. Nothing is lost. Read from the disk at every start (no marker).
   */
  lockNotice?: 'working_copy_lost' | 'session_not_closed' | 'session_not_closed_full' | 'encrypted_file_missing'
  /** #1024: present exactly when `state` is `start_failed`: the cause the gate words and the code it shows. */
  startFailure?: BackendStartFailure
  /**
   * App-update T2.6: the running app's version (`app.getVersion()`, which `main/index.ts` passes the workspace IPC),
   * on what `getWorkspaceState` and `lockWorkspace` answer in a normal start: the states the gate is shown. The gate
   * fills the `{version}` of `main.workspace.newer` and `main.workspace.schemaUnreadable` with it before any unlock,
   * as main fills its own message (`workspaceFailureParams`, `shared/workspace-failure-keys.ts`). Absent in a failed
   * start (`start_failed`, where nothing is unlocked; the update plan's P6 adds it there) and on the states an unlock,
   * a create or a password change answers (the shell takes those, not the gate).
   */
  appVersion?: string
  /**
   * App-update T6.12 (F-21, W-58; docs/app-updates.md §3.6 "The macOS notice's values"): this start is a macOS copy run
   * from the start file's cache folder with no drive root, so the gate shows `UPD-MAC-CACHE-COPY` in place of the
   * unlock or the create screen. Present only on such a start, on the states the gate is shown (`getWorkspaceState`,
   * `lockWorkspace`'s answer), and only until this process's workspace is first `unlocked` (by an unlock, a create or
   * any other way): from then on no state carries it. Never on a failed start's state (`start_failed`).
   */
  macCacheCopy?: true
  /**
   * App-update T7.9 part B (docs/app-updates.md §5.7 "Older than the drive", "The older-than-drive notice"): the drive
   * holds a newer version of HilbertRaum than this one (`version`, the drive's), so the gate shows `UPD-OLDER-THAN-DRIVE`
   * in place of the unlock or the create screen. Present in the third start mode (a "yes" at the start: the state is
   * `{ state: 'locked', mode: null, plaintextAllowed: false, encryptionRequired: true, olderThanDrive }`) and, after a
   * "yes" the update service kept later in the run, on the states the gate is shown (`getWorkspaceState`,
   * `lockWorkspace`'s answer), as `macCacheCopy` rides. Never on a failed start's state (`start_failed`).
   */
  olderThanDrive?: { version: string }
  /**
   * #1146: where this start's data lies. On what `getWorkspaceState` and `lockWorkspace` answer, unlocked or not; a
   * failed start's state (`start_failed`) carries the place alone. Absent in the third start mode, which exists on a
   * prepared drive only: absent reads as `drive`.
   */
  dataPlace?: DataPlaceInfo
  /**
   * #1146: the question where to keep the data, on the `uninitialized` state alone and only where main's rule holds
   * (`main/services/place-question.ts`). The gate shows it in place of the first-run welcome. Absent: nothing is asked.
   */
  placeQuestion?: PlaceQuestion
}

/** Result of an unlock/create action (a wrong password is a normal, non-throwing result).
 *  `vault_damaged` (#208): the password verified but the vault ciphertext failed its tag
 *  (#860 V5b) or did not decrypt to an openable database — structurally NOT a password
 *  problem, and the copy must say so (retyping the password cannot help; restoring from a
 *  backup can).
 *  `vault_recovery_blocked` (#242): the last session's newest data still waits to be salvaged
 *  and another program holds the recovery file it must be moved onto — the unlock is refused
 *  (opening would decrypt the stale snapshot over it); close that program and retry, nothing
 *  is lost.
 *  `workspace_newer` (#247): the database was written by a NEWER build (`PRAGMA user_version`
 *  above this build's `SCHEMA_VERSION`) — refused before any write; the copy says to install the newer version. Also (#845)
 *  a vault format a newer build wrote (descriptor, KDF, `.enc` frame, rekey journal), refused
 *  before the password is checked.
 *  `vault_open_failed` (#844): the password verified and the data is a database SQLite does not
 *  call damaged, but opening it could not finish (an upgrade step: a full drive, an I/O error, a
 *  bug in a new step). The failed open never rewrites the encrypted vault: free space and retry,
 *  or after an update start the previous version.
 *  `workspace_schema_unreadable` (W-68, app-update wave T2.14): unlock only. The password verified,
 *  but SQLite cannot parse the database's schema ("malformed database schema", what a newer
 *  version's schema text does here, and also damage inside the schema itself). Refused like
 *  damage (the decrypted copy shredded, `.enc` untouched), with copy that names a newer version
 *  instead of a backup.
 *  `vault_missing` (#911): the password verified, but the encrypted workspace file is missing from
 *  the drive and no copy was left to restore it from (a damaged one is shredded at this unlock).
 *  Neither `.enc` nor the working file was written; put the file back or
 *  restore the workspace folder from a backup, and never create a new workspace.
 *  `vault_descriptor_missing` (#807, C-S2): the encrypted workspace file is on the drive, but
 *  `config/workspace.json` (the salt, the verifier and the wrapped data key) is missing or
 *  unreadable, so no password can open it; refused before the password is checked, nothing
 *  written. Put the file back or restore it from a backup; never create a new workspace.
 *  `vault_descriptor_unreadable` (#955 item 1): `config/workspace.json` is on the drive but cannot
 *  be read, and the encrypted workspace file is not beside it, so no password can open anything;
 *  refused before the password is checked, nothing written. Don't delete the key file (a `.recovery`,
 *  a staged `.enc.new` or stored documents may still need it); restore both files from a backup.
 *  A create over such a file (one that appeared under the create form) answers it too.
 *  `workspace_exists` (#807): create refused, a workspace is already on the drive (an encrypted
 *  descriptor, the `.enc`, an unreadable descriptor beside an `.enc` or a newer build's artifact;
 *  #954: any descriptor file, also one put back after the start); unlock it instead. Nothing on the
 *  disk changes. Since #955 the state then reads `locked`, and the gate re-reads it and shows its
 *  unlock form.
 *  `plaintext_not_allowed` (#807): a create without a password, which the policy or the build
 *  does not allow. `refused`: create's password under `MIN_PASSWORD_LENGTH` (or not a string);
 *  for a password change also the workspace locked or a lock under way, or document work in
 *  progress.
 *  `older_than_drive` (app-update T7.9 part B; rulings Q7): unlock only. The update service's older-than-drive check,
 *  made before the attempt, answered that the drive holds a newer version of HilbertRaum: no attempt was made and no
 *  `unlock` line written. Its `message` is a main text the gate never shows: the gate reads the workspace state again
 *  and shows the notice in place of the card. */
export type WorkspaceActionResult =
  | { ok: true; state: WorkspaceStateInfo }
  | {
      ok: false
      reason:
        | 'wrong_password'
        | 'vault_damaged'
        | 'vault_missing'
        | 'vault_descriptor_missing'
        | 'vault_descriptor_unreadable'
        | 'vault_open_failed'
        | 'vault_recovery_blocked'
        | 'workspace_newer'
        | 'workspace_schema_unreadable'
        | 'workspace_exists'
        | 'plaintext_not_allowed'
        | 'refused'
        | 'error'
        | 'older_than_drive'
      message: string
    }

/** Minimum password length for a new encrypted vault (create and change password): the
 *  at-rest key is only as strong as the password (the salt + KDF params live in the
 *  unencrypted descriptor). Main refuses a shorter one (`registerWorkspaceIpc.ts`); the
 *  first-run gate and the Settings change-password card hold the same floor before they send
 *  (so the gate never gets that refusal back), and the strength meter calls anything under it
 *  too short. */
export const MIN_PASSWORD_LENGTH = 8

export interface DriveStatus {
  /** Root directory that holds models + workspace (drive root or app-data fallback). */
  rootPath: string
  workspacePath: string
  modelsPath: string
  logsPath: string
  /** True when the app is running from a prepared external drive layout. */
  isPreparedDrive: boolean
  writable: boolean
  freeBytes: number | null
  /** On-disk footprint of `workspace/images/` — the saved image-analysis history (#122).
   *  `0` when empty/absent; `null` when the directory could not be read. */
  imagesBytes: number | null
  /** The app version the drive's builder recorded: `config/drive-release.json`'s valid `app_version` (F-13's
   *  reader, read again at every call; W-16). `null` on a standalone install, and on a drive without a readable
   *  record or whose record carries no valid version. Diagnostics shows it as "Version recorded on the drive". */
  driveAppVersion: string | null
  platform: string
  arch: string
}

/**
 * Launch preflight (spec §11.4). A friendly, NON-BLOCKING first-run check on a
 * (commercial) drive: writable? free space? known-slow drive? Surfaced on Home; never blocks.
 */
export interface PreflightResult {
  rootPath: string
  writable: boolean
  freeBytes: number | null
  /** Friendly slow-drive note (spec §11.4 tone), or null. */
  slowDriveWarning: string | null
  /** Issues worth showing (read-only / very low space). Empty on a healthy drive. */
  problems: string[]
}

/**
 * Which build of the chat engine a drive's `runtime/llama.cpp/<os>/` holds (W-70): the install marker's `version` and
 * `backend`, copied as written (F-24's strings, compared as exact text). `AppSettings.gpuAutoDisabledEngine`.
 */
export interface EngineBuildStamp {
  version: string
  backend: string
}

export interface AppSettings {
  /**
   * Whether the user permits network access for model/engine downloads. Default TRUE so
   * a fresh install can download new AI models out of the box (the policy ceiling is still
   * authoritative — a commercial `policy.json` with `allow_model_downloads: false` keeps the
   * app offline regardless). Telemetry is never gated by this and is always off.
   */
  allowNetwork: boolean
  workspaceMode: WorkspaceMode
  activeModelId: string | null
  activeEmbeddingModelId: string | null
  developerMode: boolean
  /** Retrieval + chat tuning, with safe defaults. */
  contextTokens: number
  /**
   * User override for the chat model's context window — the `--ctx-size` the next model start
   * launches with. NULL (default) = automatic: the model's `recommendedContextTokens`, falling
   * back to `contextTokens` for a manifest without one. Set from the AI Model screen's context-
   * size picker; a larger window lets conversations and document answers carry more text at once
   * but costs RAM (KV cache) and prefill time. Clamped by `updateSettings` to
   * [MIN_CONTEXT_TOKENS, MAX_CONTEXT_TOKENS_OVERRIDE]. Applies at the NEXT model start — the
   * launched window (`ModelRuntime.contextWindow()`) stays authoritative for all budgets (§L0).
   */
  contextTokensOverride: number | null
  // ---- RAG retrieval knobs (spec §7.8 defaults) ----
  /** How many chunks to pull from the vector index before dedup/trim. */
  ragTopKInitial: number
  /** How many chunks to keep in the grounded prompt after dedup + budget. */
  ragTopKFinal: number
  /** Token budget for the packed source excerpts (approximate token counter). */
  ragMaxContextTokens: number
  /** Drop hits below this cosine similarity (0 = keep all non-negative hits). */
  ragMinSimilarity: number
  /**
   * The `cpu-hi` rerank profile's opt-in (step 4-4, Wave 4 ruling (a)): rerank a wider
   * knowledge-pack candidate pool (`top48`) on a machine with no usable GPU but at least
   * `CPU_HI_MIN_THREADS` processor threads. Default OFF — the wider pool costs real per-question
   * latency (`rag/rerank-profile.ts`'s own header). Has NO effect on the `gpu` profile (every
   * fetched block is reranked there regardless) or the `default` profile (too few threads for
   * the wider pool to be offered at all).
   */
  ragRerankWideScope: boolean
  /**
   * Last hardware benchmark result, or null if never run. The persisted profile
   * (`lastBenchmark.profile`) drives model recommendation + `AppStatus.hardwareProfile`.
   */
  lastBenchmark: BenchmarkResult | null
  /**
   * One benchmark result per COMPUTER this drive has been checked on (benchmark.md
   * "History per machine"), newest first, keyed by the machine fingerprint
   * (`machineKey` in services/performance.ts: OS, arch, CPU model, cores, rounded RAM).
   * `lastBenchmark` is always the entry for the machine the app last ran on; the others
   * are what the Performance screen lists as "other computers", and what the moved-drive
   * check restores from so the recommendation follows the machine, not the drive.
   * Capped at `MAX_BENCHMARK_HISTORY`; default `[]` (older workspaces have no history).
   */
  benchmarkHistory: BenchmarkResult[]
  /**
   * The observed placement of each model's last start on this drive, keyed by model id
   * (benchmark.md "Your model"): what llama.cpp's own load log said about where the weights
   * and the context cache landed. Written by the placement observer after every successful
   * chat-runtime start; read by the Performance screen for the active model, and only when
   * the entry's machine matches the current one. Default `{}`.
   */
  modelPlacements: Record<string, ModelPlacement>
  // ---- GPU acceleration (architecture.md GPU record §5.4) ----
  /**
   * User intent: 'auto' (default — GPU when it works, the fallback ladder handles the
   * rest) or 'off' (the Settings "Use GPU acceleration" toggle, an explicit choice).
   */
  gpuMode: 'auto' | 'off'
  /**
   * Set by the fallback ladder after a failed GPU start or a mid-generation crash so
   * subsequent starts skip straight to CPU (no repeated health timeouts). Cleared by
   * Diagnostics' "Try GPU again" (e.g. after a driver update). Never a shipped default.
   */
  gpuAutoDisabled: boolean
  /**
   * W-70 (app-update plan, T3.11): the engine build `gpuAutoDisabled` was set under, from the install marker of
   * `runtime/llama.cpp/<os>/`, or null when that build was unknown. Rewritten with every set, before the flag (the
   * store writes key by key); cleared by "Try GPU again" and the #530 clear. Read only while the flag is set: the
   * session-start heal tries the card again when the drive's own build is another one (`healEngineLoadState`). A
   * flag with no stamp it can read stays. FROZEN for every later writer (release 1 reads it so for life): a plain
   * object of exactly these two non-empty strings of at most 128 characters, or null; anything more goes in a new key.
   */
  gpuAutoDisabledEngine: EngineBuildStamp | null
  /** Timestamped reason (stderr tail) for the last GPU failure, for Diagnostics. */
  gpuLastError: string | null
  /** Cached `--list-devices` probe result (feeds Diagnostics + classifyProfile). */
  gpuProbe: GpuProbeResult | null
  // ---- Startup & verification polish (post-MVP) ----
  /**
   * Start the runtime for the selected (active) chat model automatically when the
   * workspace becomes usable (app launch / unlock). Default ON — a restarted app
   * showing an "active" model that silently was not running confused users.
   */
  autoStartActiveModel: boolean
  /**
   * Persisted SHA-256 cache for model weight files, keyed by drive-RELATIVE path
   * (forward slashes — CODE-15, full-audit 2026-07-11; pre-migration entries were keyed by
   * absolute path and are lazily migrated on read/write by `createSettingsHashStore`). An entry
   * is trusted only while the file's size AND mtime still match; a replaced/changed
   * file is re-hashed. Lives in settings (like `lastBenchmark` — spec §8 defines no
   * extra table), so on an encrypted workspace it is encrypted at rest with the DB.
   */
  checksumCache: Record<string, ChecksumCacheEntry>
  // ---- Appearance (design-guidelines §5) ----
  /**
   * Theme preference. 'system' (default) follows the OS via
   * `prefers-color-scheme` and resolves to light when the OS reports nothing.
   * The pre-unlock gate cannot read settings (encrypted DB) — it always follows
   * the OS theme.
   */
  theme: ThemeSetting
  // ---- Language (i18n record §3.2, D-L2/D-L3) ----
  /**
   * UI language preference. 'system' (default) follows the OS locale's primary
   * subtag when that language is registered (`shared/i18n/languages.ts`), English
   * otherwise; a stored value this build does not know resolves like 'system'
   * (the write gate accepts only registered languages). The pre-unlock gate
   * cannot read settings (encrypted DB) — it resolves from the renderer's
   * localStorage mirror of the last RESOLVED language, falling back to
   * `navigator.language`.
   */
  uiLanguage: UiLanguageSetting
  // ---- Skills (skills-s13-plan.md §2.1 D4) ----
  /**
   * Whether the app may AUTO-FIRE an app skill on a turn the user left without one (S13b). The D4
   * opt-in gate: DEFAULT FALSE, so auto-fire is INERT in production until a user deliberately turns
   * it on (the Settings → Skills toggle is S13c). With this off, `resolveAutoFireSkill` is a no-op,
   * so S13b changes nothing observable. Even when on, only enabled + app + `triggers.autoFire` skills
   * are candidates and only when no skill is otherwise set (D5).
   */
  skillsAutoFireEnabled: boolean
  /**
   * #46 — the declared skill ids (manifest `id`, not installId) whose first-selection info card has
   * already been shown, so the what/needs/limits explanation appears ONCE per skill and never
   * re-nags (the ⓘ next to the composer picker re-opens it on demand). Ids only — content-free.
   */
  skillInfoSeen: string[]
  // ---- Conversation compaction (context-compaction plan §5.4) ----
  /**
   * Whether the chat history is COMPACTED as it approaches the model's context window —
   * older turns summarized once into a cached checkpoint and replayed as a compact note,
   * instead of silently dropped (the L1 trim floor). DEFAULT TRUE: a visible, auditable
   * summary is strictly better than silent forgetting, and every path fails safe to the L1
   * floor. When false, behaviour is byte-identical to the pre-feature app — no checkpoints are
   * created AND assembly ignores any existing checkpoint (pure L1, full-history replay).
   */
  chatCompactionEnabled: boolean
  // ---- Local API (opt-in loopback endpoint; local-api wave) ----
  /**
   * Master switch for the local OpenAI-compatible loopback endpoint. DEFAULT OFF (D3):
   * other programs on this machine can reach the loaded model only after an explicit,
   * confirmed opt-in — and only when the drive policy's ceiling also allows it
   * (effective = policy ∧ setting). The endpoint binds loopback ONLY, ever (D2).
   */
  localApiEnabled: boolean
  /** Loopback port for the endpoint. Clamped by `updateSettings` to
   *  [MIN_LOCAL_API_PORT, MAX_LOCAL_API_PORT]. */
  localApiPort: number
  /**
   * Require the access key (Bearer token) on local-API requests. ON by default; turning
   * it off is a deliberate user choice behind its own confirmation (D4). Web-origin
   * rejection + Host validation stay unconditional in BOTH modes. NOTE: the token itself
   * NEVER lives in AppSettings — `getSettings` returns every stored row to the renderer
   * on three IPC surfaces, so the secret has its own main-process-only store
   * (`services/local-api/token.ts`).
   */
  localApiTokenRequired: boolean
}

/** Appearance setting (see `AppSettings.theme`). */
export type ThemeSetting = 'system' | 'light' | 'dark'

/** One persisted weight-file hash (see `AppSettings.checksumCache`). */
export interface ChecksumCacheEntry {
  size: number
  mtimeMs: number
  sha256: string
}

export const DEFAULT_SETTINGS: AppSettings = {
  // Network is PERMITTED by default so model/engine downloads work on a fresh install
  // (the policy ceiling still wins — a commercial policy.json can force this back off).
  allowNetwork: true,
  workspaceMode: 'plaintext_dev',
  activeModelId: null,
  activeEmbeddingModelId: null,
  // Default OFF: developer affordances (unverified models, plaintext) must be an
  // explicit opt-in on a shipped build. A dev build (`!app.isPackaged`) is treated as a
  // developer regardless of this setting (`AppContext.isDev`).
  developerMode: false,
  contextTokens: 4096,
  // Automatic: launch with the model's recommended context size (see AppSettings doc).
  contextTokensOverride: null,
  ragTopKInitial: 12,
  ragTopKFinal: 6,
  ragMaxContextTokens: 2500,
  ragMinSimilarity: 0,
  // Opt-in (step 4-4): off by default — the wider `cpu-hi` rerank pool costs real latency.
  ragRerankWideScope: false,
  lastBenchmark: null,
  benchmarkHistory: [],
  modelPlacements: {},
  // GPU is ALWAYS the default ('auto'); only a detected problem or the explicit Settings
  // toggle moves a machine to CPU.
  gpuMode: 'auto',
  gpuAutoDisabled: false,
  gpuAutoDisabledEngine: null,
  gpuLastError: null,
  gpuProbe: null,
  autoStartActiveModel: true,
  checksumCache: {},
  theme: 'system',
  uiLanguage: 'system',
  // Auto-fire is OPT-IN: off by default so S13b ships inert (the toggle to flip it is S13c).
  skillsAutoFireEnabled: false,
  // #46: no skill's info card has been shown yet on a fresh install.
  skillInfoSeen: [],
  // Compaction is ON by default (D-a): silent drop-oldest is strictly worse than a visible,
  // auditable summary, and every new path fails safe to today's L1 trim.
  chatCompactionEnabled: true,
  // Local API is OPT-IN (D3): default off, token required by default (D4). 4980 avoids
  // the ecosystem's common defaults (Ollama 11434, LM Studio 1234).
  localApiEnabled: false,
  localApiPort: 4980,
  localApiTokenRequired: true
}

// ---- GPU probe ----
/** One device as enumerated by `llama-server --list-devices` (e.g. "Vulkan0"). */
export interface GpuDevice {
  id: string
  name: string
  totalMb: number
  freeMb: number
}

export interface GpuProbeResult {
  /** Every device the probe enumerated, in order (Diagnostics lists them all). */
  devices: GpuDevice[]
  probedAt: string
  /**
   * The computer the probe ran on (`machineKey`), stamped since the PR #303 audit (M8.3,
   * owner decision G3): a drive moved to a machine whose probe cannot refresh (no binary for
   * that OS) must not present the previous machine's devices as local. ABSENT on a probe
   * persisted before the stamp existed — such a probe stays eligible ("unverifiable until a
   * successful local refresh", never re-stamped); a probe stamped with ANOTHER machine's key
   * supplies nothing (`eligibleGpuProbe` in `shared/gpu-rules.ts`). `null` = the probe ran
   * here but this machine's identity could not be detected.
   */
  machineKey?: string | null
}

/**
 * Which sidecar build this drive carries — the `.hilbertraum-runtime.json` install marker
 * written by `fetch-runtime`. Surfaced on Diagnostics ("runtime build").
 */
export interface RuntimeInstallInfo {
  version: string
  backend: string
  os: string
  arch: string
}

// ---- Models ----
export type ModelState =
  | 'installed'
  | 'missing'
  | 'checksum_failed'
  | 'unsupported'
  | 'not_recommended'
  | 'ready'
  | 'running'

export interface ModelInfo {
  id: string
  displayName: string
  family: string
  /**
   * `'unknown'` (#847): a model for a newer HilbertRaum (`needsNewerApp`), listed for display only. Never a
   * known role, so no role branch (the active chat model, a task section, Use / Start) can take it.
   */
  role: 'chat' | 'embeddings' | 'reranker' | 'transcriber' | 'vision' | 'translation' | 'unknown'
  format: string
  runtime: string
  license: string
  sizeOnDiskGb: number
  recommendedMinRamGb: number
  recommendedRamGb: number
  recommendedContextTokens: number
  localPath: string
  state: ModelState
  recommended: boolean
  /**
   * True when this (missing, chat) model may be started anyway, falling back to the
   * built-in mock runtime — the zero-weights first-run journey. Computed in the main
   * process from developer mode AND the drive policy.
   */
  startableAsMock?: boolean
  /**
   * True when this machine's RAM is below the model's `recommendedMinRamGb` — the
   * model cannot run usefully here. The UI disables Select/Start and shows a flag;
   * the main process refuses to start installed weights that don't fit.
   */
  insufficientRam?: boolean
  /**
   * Upstream download metadata (the manifest's optional `download` block), present when
   * the model CAN be fetched by the in-app downloader. The renderer needs it for the
   * per-download confirmation (size, license link, URL, license acknowledgement).
   */
  download?: ModelDownloadInfo
  /**
   * #932: the `checksum_failed` state comes from a placeholder hash in the manifest (a file with no checksum on
   * record), not from a file that failed its check. Decided from the manifest alone. The card says "No checksum" and
   * what the model needs (developer mode on a drive whose policy allows unverified models), and offers no Download,
   * because a download cannot give it a checksum. `state` and every start gate are unchanged: the model is refused.
   */
  noChecksum?: true
  /**
   * #847: this entry is a manifest for a newer HilbertRaum (a role this build does not know, or a
   * `min_app_version` above this app): `role: 'unknown'`, `state: 'unsupported'`, never recommended, never a
   * `download`. The main process refuses it on every path (an unknown id), whatever the renderer asks.
   */
  needsNewerApp?: true
  /** #847: the role a `needsNewerApp` manifest declares, as written (absent when it names none). */
  declaredRole?: string
  /**
   * #847: for a `needsNewerApp` entry only — every file it declares exists on the drive (existence only, no
   * hash). The presence contract the "Installed" view reads for these entries (design-guidelines §15).
   */
  filesPresent?: boolean
}

/** A new model the "After the update" card names (app-update T8.10, F-32; docs/app-updates.md §6.4 "The part"). */
export interface AfterUpdateNewModel {
  id: string
  /** The bundle manifest's display name. */
  name: string
  /** The sum of its bundled `download` blocks' `size_bytes` (main file, mmproj, `files[]`; an unknown size counts 0). */
  sizeBytes: number
}

/** A line of the card's "Changes to your models" (§6.9 "W-32's lines"). */
export interface AfterUpdateChange {
  kind: 'repointed' | 'withdrawn' | 'shadowed'
  id: string
  /** The bundle manifest's display name; a `shadowed` change's is its id, the one name its line shows. */
  name: string
  /** `repointed`: the bytes its facts line names; else null. */
  sizeBytes: number | null
}

/** `models:afterUpdate`'s answer (§6.9 "Its data"): the facts of `updates/after-update.txt` for the running version. */
export interface AfterUpdateInfo {
  version: string
  newModels: AfterUpdateNewModel[]
  changes: AfterUpdateChange[]
}

/**
 * First-run / first-cold-visit checksum-verification progress (architecture.md
 * "Model verification progress"). Emitted from the `listModels` handler over
 * `EVENTS.modelVerifyProgress` while the multi-GB GGUF weights are hashed for the first
 * time (the two-tier cache makes this a first-run-only cost). Drives a determinate bar:
 * the byte-weighted `overallBytesHashed / overallBytesTotal` is the primary indicator,
 * `modelIndex / modelCount` the "how many steps left" label.
 */
export interface ModelVerifyProgress {
  /**
   * Identifies one verification pass. `listModels` can run as overlapping passes (a screen
   * remount, a concurrent poll), each with its own `modelCount` as the cache warms — the
   * renderer locks onto the first `runId` it sees and ignores the others until that pass's
   * `done`, so the bar can't flip between interleaved passes.
   */
  runId: string
  /** 1-based index of the model currently being hashed. */
  modelIndex: number
  /** How many models will be hashed this pass (the denominator of the step label). */
  modelCount: number
  modelId: string
  displayName: string
  /** Bytes hashed so far across ALL to-be-hashed files this pass. */
  overallBytesHashed: number
  /**
   * Total bytes that will be hashed this pass — the sum of only the weight files that
   * actually need hashing (cached / missing / placeholder-hash files are excluded).
   * `0` ⇒ nothing to hash (everything already cached) ⇒ the renderer skips the bar.
   */
  overallBytesTotal: number
  /** True on the final event of the pass, so the bar can settle to 100%. */
  done: boolean
}

/** What the per-download confirmation shows (from the manifest `download` block). */
export interface ModelDownloadInfo {
  url: string
  /** Every file the model downloads, summed from their `download` blocks (a vision model's
   *  projector too, #768); null when any file's `size_bytes` is undeclared. */
  sizeBytes: number | null
  licenseUrl: string | null
  /**
   * `license_review.status === 'approved'`. When false, the confirmation dialog must
   * collect an explicit license acknowledgement before the download may start (the
   * in-app mirror of the fetch scripts' `--accept-license`).
   */
  licenseApproved: boolean
  /**
   * The manifest's `download.withdrawn` note (issue #196) — present only when the pinned
   * upstream file is gone. The Models screen then shows the note INSTEAD of a Download
   * button; the main process refuses the start anyway (a renderer bug can only cost the
   * user a friendly error, never a doomed multi-GB request).
   */
  withdrawn?: string
}

// ---- In-app model downloader (architecture.md "In-app model downloader") ----

export type DownloadJobStatus =
  | 'queued'
  | 'downloading'
  | 'verifying'
  | 'done'
  | 'failed'
  | 'cancelled'

/**
 * One in-app model download (async-with-polling, like imports): the renderer polls
 * `getDownloadJob` to drive progress UI. One download runs at a time.
 */
export interface DownloadJob {
  jobId: string
  modelId: string
  status: DownloadJobStatus
  /** Bytes on disk so far (includes a resumed `.part` prefix). */
  receivedBytes: number
  /** Expected total bytes (manifest `size_bytes` or the server's Content-Length), or null. */
  totalBytes: number | null
  /**
   * True when the job finished but the manifest hash is still a placeholder — the file
   * is in place but the model stays UNVERIFIED (checksum honesty, R5): capture the real
   * hash with `verify-models --generate`.
   */
  unverified: boolean
  /** Friendly failure reason when status === 'failed'. */
  error: string | null
  /**
   * Why a `cancelled` job stopped when nobody pressed Cancel (#782): internet access was switched
   * off while it still had bytes to fetch. Absent for a cancel the user asked for.
   */
  stoppedBy?: 'networkOff'
}

// ---- In-app engine (llama.cpp sidecar) downloader -----------------------------------
//
// The in-app model downloader fetches model WEIGHTS; without the llama.cpp engine binary
// a started model falls back to the built-in demo runtime (services/runtime/factory.ts).
// This job fetches + verifies + extracts the host's prebuilt `llama-server` build from
// model-manifests/runtime-sources.yaml into runtime/llama.cpp/<os>/ so real models run.
// Same async-with-polling shape as DownloadJob; `extracting` is the extra archive step.

export type EngineDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'done'
  | 'failed'
  | 'cancelled'

export interface EngineDownloadJob {
  jobId: string
  status: EngineDownloadStatus
  /** Bytes of the release archive downloaded so far. */
  receivedBytes: number
  /** Expected archive size (server Content-Length), or null. */
  totalBytes: number | null
  /** True when finished but the runtime-sources hash was a placeholder (cannot verify). */
  unverified: boolean
  /** Absolute path of the installed binary when status === 'done'. */
  binaryPath: string | null
  /** Friendly failure reason when status === 'failed'. */
  error: string | null
  /**
   * The families this job installs (#532), so a screen showing more than one engine action can
   * attribute the progress to the right one. Absent on the synthetic "unknown job" answer and
   * from an older main.
   */
  families?: string[]
  /** True for a reinstall of an engine already on the drive (#532: `reinstall: true`). */
  reinstall?: boolean
  /** True for an update of an engine older than this app's pin (#516: `update: true`). */
  update?: boolean
  /**
   * App-update §6.5 "The file way" (T8.5b): `file` for a job that installs from files the user chose
   * (`engine:installFromFiles`); absent for a download.
   */
  way?: 'file'
  /**
   * T8.5b: a file job's chosen files whose size fits no archive needed, by base name (at most 20, in the
   * file window's order, each its first 128 UTF-16 units); the window names them under its end lines.
   */
  ignored?: string[]
  /** T8.5b: a file job's end once it has one (absent while it runs and on a done job): the word the window picks its text by. */
  fileEnd?: EngineFileEnd
}

/**
 * App-update §6.5 "Refusals and failures, and who picks their texts" (T8.5b): the closed word of
 * `engine:installFromFiles` refused before a job exists, in the order main tests them.
 */
export type EngineFileRefusal =
  | 'locked'
  | 'alreadyRunning'
  | 'updateBusy'
  | 'notOffered'
  | 'noSources'
  | 'noHostBuild'
  | 'placeholderHash'

/** T8.5b: the closed word of a file job's end (the record's set (2)). */
export type EngineFileEndReason =
  | 'wrongFiles'
  | 'missing'
  | 'copy'
  | 'cancelled'
  | 'noSpace'
  | 'incomplete'
  | 'install'
  | 'filesInUse'
  | 'fileMissing'
  | 'internal'
  | 'notReplaced'

/** T8.5b: a file job's end and its values; never a path, never a text main picked. */
export interface EngineFileEnd {
  reason: EngineFileEndReason
  /** `wrongFiles`: the wrong files' base names (at most 20, in the file window's order, each cut as `ignored`). */
  files?: string[]
  /** `wrongFiles`, `missing`: the names of the archives still missing, in the plan's order (possibly none). */
  missing?: string[]
  /** `notReplaced`: what refused the switch. */
  why?: 'busy' | 'locked'
  /** `noSpace`: the bytes needed and the bytes free (the figures of `main.engine.notEnoughSpace`). */
  space?: { neededBytes: number; freeBytes: number }
}

/** T8.5b: what `engine:installFromFiles` answers. */
export type EngineFilesAnswer =
  | { answer: 'started'; job: EngineDownloadJob }
  | { answer: 'cancelled' }
  | { answer: 'refused'; word: EngineFileRefusal }

/** How an engine on the drive relates to the version this app pins (#516). */
export type EngineVersionRelation = 'current' | 'older' | 'newer' | 'unknown'

/**
 * One engine family that is ON the drive, against this app's pin (#516). `older` = an update is
 * available (an older version, or the pinned version in another backend); `newer` = the drive's
 * engine is newer than this app (never replaced, so an older app cannot downgrade it); `unknown` =
 * no readable install record or an unorderable version (reported, never replaced).
 */
export interface EngineVersionInfo {
  /** The family key (`llama_cpp`, `whisper_cpp`, `kiwix_tools`). */
  family: string
  /** From the code-side family spec: an optional family is reported, never updated in-app. */
  optional: boolean
  /** The version the drive's install record states, or null when it has none. */
  installed: string | null
  installedBackend: string | null
  /** This app's pinned version and default backend for this computer. */
  pinned: string
  pinnedBackend: string
  relation: EngineVersionRelation
  /** The pure-CPU safety net beside the main build (`<os>/cpu/`), when the drive carries one. */
  cpuNet?: { installed: string | null; pinned: string; relation: EngineVersionRelation }
  /**
   * App-update F-31 (§6.6 "Pin-folder mode"; T8.8 E14): true when a job for this family now writes its pin folder, so an
   * update installs the main build at the pin too, never the net alone. Absent in release 1's mode.
   */
  writesPinFolder?: boolean
}

/** Whether the engine binaries are installed and (if not) whether they can be fetched. */
export interface EngineStatus {
  /** Every fetchable engine family's binary is present on the drive (real runtimes ready). */
  installed: boolean
  /** At least one engine family has a build for this host (os/arch) → fetchable. */
  available: boolean
  /** Pinned release tag of the chat engine (llama.cpp), when available. */
  version: string | null
  /** Backend label of the chat engine (vulkan/metal/cpu), when available. */
  backend: string | null
  /** Engine families with a host build but no binary yet (e.g. `llama_cpp`, `whisper_cpp`). */
  missingFamilies: string[]
  /**
   * REQUIRED families whose binary IS on the drive and that have a build for this host, so the
   * installer could fetch them again (#532: the "Install … again" repair). Optional on the type
   * so an older main simply offers no repair.
   */
  reinstallableFamilies?: string[]
  /**
   * #516: every family on the drive that has a build for this computer, against this app's pin —
   * what the update notice and Diagnostics read. Optional so an older main offers no update.
   */
  engineVersions?: EngineVersionInfo[]
  /**
   * OPTIONAL families (never a readiness prerequisite) with a host build but no binary yet —
   * today `kiwix_tools` (#339 P8-1). Never counted in `installed`, never listed in
   * `missingFamilies`, and never fetched by the argument-less `downloadEngine` IPC: an optional
   * family installs only on an explicit per-family request (the consent step, #339 P8-2).
   * Optional on the type so an older renderer simply ignores it.
   */
  missingOptionalFamilies?: string[]
  /**
   * Every OPTIONAL family with a host build, as the consent surface needs it (#339 P8-2): what
   * the dialog states — size, licence, source — comes from the pinned sources, never from copy.
   * `license` is the CODE-side family spec's string (a drive's user-writable yaml cannot change
   * what the user is asked to acknowledge). Optional on the type: an older renderer ignores it.
   */
  optionalFamilies?: EngineOptionalFamily[]
  /**
   * App-update §6.5 "When the offer stands" (T8.5a): for this system the post-update trigger holds
   * (`updates/confirmed/<running>_<system>` exists, or no `updates/unconfirmed.txt` names the running version; no
   * `updates/applying/`) and `updates/previous/` holds an app. Worked out live at every read; optional so an older main
   * offers nothing.
   */
  afterUpdate?: boolean
  /**
   * App-update §6.5 "A cut-off install" (T8.5a): this process's start removed a cut-off stage of the running pin (a
   * `.new`, or a `.download` while the pin folder is not complete), and no engine job has started since. In memory only.
   */
  interrupted?: boolean
}

/** One optional sidecar family as the consent dialog presents it (#339 P8-2). */
export interface EngineOptionalFamily {
  /** The family key (`kiwix_tools`). */
  family: string
  /** Pinned upstream release (the yaml's `version`). */
  version: string
  /** The host build's archive size from the yaml's `size_bytes`, or null when the pin has none. */
  sizeBytes: number | null
  /** The pinned download URL of the host build — the dialog shows its host. */
  url: string
  /** The licence the user acknowledges (SPDX-style, e.g. `GPL-3.0-or-later`). */
  license: string
  /** True when the family's primary binary is on the drive. */
  installed: boolean
}

/**
 * The `downloadEngine` IPC payload (#339 P8-2). Absent / `{}` = the DEFAULT install (every
 * missing REQUIRED family — never an optional one). `families` restricts the job to the named
 * families and is the ONLY way an optional family (`kiwix_tools`) is ever fetched: the renderer
 * sends it from the consent dialog after the user acknowledged the licence.
 */
export interface EngineDownloadRequest {
  families?: RuntimeFamily[]
  /**
   * #532: install the named families again although they are on the drive and their install
   * marker is current — the repair for an engine the OS refused because its own files are
   * missing or damaged. Needs an explicit `families` list of REQUIRED families, each holding a
   * `'files-damaged'` verdict this session; main refuses anything else.
   */
  reinstall?: boolean
  /**
   * #516: update the named REQUIRED families to this app's pin. Only a family whose install is
   * `older` is touched (never a downgrade), plus its `cpu/` safety net when that is older too. The
   * engine's users are paused only for the file swap, after every archive downloaded and verified,
   * and the selected model starts again afterwards. Not combinable with `reinstall`.
   */
  update?: boolean
}

/** Which kind of engine job a request starts (#843): the default install, an update or a reinstall. */
export type EngineDownloadKind = 'install' | 'update' | 'reinstall'

/** One archive an engine job would fetch, as its confirmation dialog states it (#843). */
export interface EngineDownloadPreviewItem {
  /** The family key (`llama_cpp`, `whisper_cpp`, `kiwix_tools`). */
  family: string
  /** The version this archive installs (this app's pin). */
  version: string
  /** What the install record in the target folder states today, or null when there is none. */
  installed: string | null
  backend: string
  os: string
  arch: string
  /** True for the family's pure-CPU safety net (`<os>/cpu/`), false for its main build. */
  safetyNet: boolean
  /** The pinned download address, shown in full. */
  url: string
  /** The pin's `size_bytes`, or null when the pin carries none. A label only, never checked. */
  sizeBytes: number | null
  /** The family's licence (SPDX-style), from the code-side family spec. */
  license: string
  /** The other licence this archive carries for a bundled library, or null (#843: Windows only). */
  bundledLicense: string | null
  /** The upstream `LICENSE` at the pinned tag, or null. */
  licenseUrl: string | null
}

/**
 * What an engine request would do (#843, `engine:plan`): the archives the job would fetch if it started
 * now, from the same step selection `EngineDownloadManager.start()` runs (`planEngineSteps`). The job
 * plans again when it starts (Confirm sends the same request), and main's gates decide then. Read-only:
 * it fetches nothing.
 */
export interface EngineDownloadPreview {
  kind: EngineDownloadKind
  items: EngineDownloadPreviewItem[]
  /** The sum of every item's size, or null when one of them is unknown. */
  totalBytes: number | null
  /**
   * App-update §6.5 "The consent" (T8.5b): true when the drive's root holds an app of this system and
   * of at least one other (`rootSystems`), so the consent says the engine is installed for this system
   * only. Absent from a preview built outside `engine:plan`.
   */
  otherSystems?: boolean
}

// ---- In-app OCR language-file install (#410) ----
//
// OCR is not an engine family: the language files are plain hash-verified files with their own
// narrow installer (`main/services/ocr-install.ts`). What is installed (language, sha256, size) is
// pinned in code; the drive's yaml only supplies the download URL.

/** One pinned OCR file as the install surfaces present it. */
export interface OcrInstallLanguage {
  /** Traineddata code (`deu`, `eng`, `osd`). */
  lang: string
  /**
   * `language`: a recognition language. `orientation`: the data that turns sideways pages
   * upright (#538) — OCR works without it, so the surfaces word a missing one differently.
   */
  role: 'language' | 'orientation'
  /** Exact size of the pinned file (code-side pin). */
  sizeBytes: number
  /** On the drive AND matching its pinned hash (the hash is the install state). */
  installed: boolean
}

/** What the OCR install dialog states and whether the action can be offered (`ocr:status`). */
export interface OcrInstallStatus {
  /** Every pinned file has an entry with its pinned hash in some source list (per file: the drive's
   *  yaml first, then the app's own copy, #841). */
  available: boolean
  /** Every pinned language, in pin order. */
  languages: OcrInstallLanguage[]
  /** Bytes still to download: the sizes of the languages not yet installed. */
  totalBytes: number
  /** The host(s) the files still to download come from (every file's once all are in place),
   *  computed in main from the pinned URLs; null when unavailable. */
  sourceHost: string | null
  /** The licence of the language data (code-side: `Apache-2.0`). */
  license: string
}

export type OcrInstallJobStatus =
  | 'queued'
  | 'downloading'
  | 'verifying'
  | 'activating'
  | 'done'
  | 'failed'
  | 'cancelled'

/** The in-app OCR install job (`ocr:install` / `ocr:getJob` / `ocr:cancel`). Session-only. */
export interface OcrInstallJob {
  jobId: string
  status: OcrInstallJobStatus
  /** Bytes downloaded so far across the whole job. */
  receivedBytes: number
  /** Sum of the pinned sizes of the files this job fetches. */
  totalBytes: number
  /** What activating the engine did — set when `status === 'done'`, else null. */
  outcome: OcrRefreshOutcome | null
  /** Friendly failure reason when `status === 'failed'`. */
  error: string | null
}

// ---- Image understanding (vision) — image-understanding plan §9.3 ----
//
// A separate, lazily-started `llama-server --mmproj` sidecar answers a question about ONE
// image (PNG/JPEG). The bytes are base64-inlined into the loopback request (no disk write on
// the ANALYZE path, V1-resolved). Since the §10 history (2026-06-20), a COMPLETED analysis IS
// persisted — the image encrypted-at-rest under workspace/images/ + its Q&A turns in
// image_sessions/image_turns (the sessionId fields below ride that contract); the live screen
// state remains renderer-only. (#120 item 5: this comment previously still claimed "nothing
// is persisted".)

/** Why image understanding is unavailable. NO `'locked'` reason (PROD-2): `getVisionStatus`
 *  is WORKSPACE-AGNOSTIC — vision weights aren't encrypted, so status doesn't fail on lock;
 *  the SCREEN owns the lock gate (it reads `workspaceReady`), and the sidecar is torn down on
 *  lock independently (§13). Status can read `available:true` while the screen shows locked.
 *  `damaged` (#913): a vision model on the drive failed its file check (a check found a file
 *  damaged, or its hash is a placeholder outside developer mode), so Images will not start it. */
export type VisionUnavailableReason = 'no-model' | 'no-runtime' | 'incompatible' | 'damaged'

export interface VisionStatus {
  available: boolean
  /** Present iff `!available`. */
  reason?: VisionUnavailableReason
  /** The vision model Images runs, if any: present, and no check found it damaged (only a cache read, #913). */
  modelId?: string
  /** Human label for the screen (no jargon — never "mmproj"/quantization). */
  modelDisplayName?: string
}

export interface ImageAnalyzeRequest {
  /** The (possibly downscaled / EXIF-normalized) PNG or JPEG bytes. */
  imageBytes: Uint8Array
  mimeType: 'image/png' | 'image/jpeg'
  question: string
  /** Original file name, stored as the history entry's title (older callers omit it). */
  name?: string
  /** Decoded pixel dimensions, persisted with the history session so a reopened entry can
   *  render the preview without re-decoding. Optional (older callers omit them). */
  width?: number
  height?: number
  /** History session this analyze belongs to. Absent ⇒ main CREATES a new session (storing
   *  the image, encrypted at rest) and returns its id on the job; present ⇒ the turn is
   *  APPENDED to that session (same loaded image — "try again" / a follow-up question). */
  sessionId?: string | null
}

/**
 * Lifecycle of one analyze job. `queued` is only the brief pre-`starting` state of the
 * SINGLE accepted job — never a backlog (a second analyze is busy-REJECTED, not queued,
 * IPC-3). Terminal: `done | failed | cancelled`.
 */
export type ImageJobState = 'queued' | 'starting' | 'analyzing' | 'done' | 'failed' | 'cancelled'

/**
 * A small enum the renderer maps to friendly localized copy — the technical reason stays in
 * the local log only (the chat `friendlyIpcError` precedent). `decodeFailed` is raised
 * CLIENT-side when `createImageBitmap` throws (corrupt / HEIC-as-jpg / animated-PNG / zero
 * byte). `busy` is a busy-REJECT (never a queue — §9.4). `timedOut` is the per-request
 * timeout (the remedy is retry / a smaller image, not "the runtime is broken");
 * `contextExceeded` is the sidecar's 4096-token context overflowing (ask shorter / start a
 * fresh analysis); `emptyQuestion` is a blank question (an input problem — distinct from
 * `emptyResponse`, which means the model returned nothing). Renderers must keep an
 * unknown-code fallback (AnswerThread falls back to the `runtimeFailed` copy), so adding
 * codes here stays skew-safe (#123 / #120). `engineCannotRun` (#530): the operating system
 * refused to start the AI engine program — another model would not help. `modelDamaged` (#913):
 * a check found the vision model's file damaged, so it was not started (the status reason
 * `damaged` says so first; this is the job's fallback when the status changed meanwhile).
 */
export type VisionErrorCode =
  | 'tooLarge'
  | 'unsupportedType'
  | 'decodeFailed'
  | 'runtimeFailed'
  | 'engineCannotRun'
  | 'emptyResponse'
  | 'emptyQuestion'
  | 'timedOut'
  | 'contextExceeded'
  | 'cancelled'
  | 'busy'
  | 'modelDamaged'
  /** #1012: an engine file could not be read just now (an antivirus scan holding it) — try again in a minute. */
  | 'filesUnreadable'
  /** #1102: the same for a file of the model itself. */
  | 'modelFileHeld'

export interface ImageJob {
  jobId: string
  state: ImageJobState
  /** Populated on `done` (or accumulated live via the STREAM.img* channels). */
  answer?: string
  /** A CODE, never raw model/runtime text (mapped to friendly copy). */
  error?: VisionErrorCode | null
  /** The history session this job persists into. Set by main when a session is created or
   *  reused; the renderer captures it so follow-up turns reuse the same session/stored image. */
  sessionId?: string | null
}

/** One persisted history entry (no image bytes — kept light for the list; the row label
 *  uses the first question). The image is only decrypted when the entry is OPENED. */
export interface ImageSessionSummary {
  id: string
  title: string
  mimeType: string
  sizeBytes: number
  width: number | null
  height: number | null
  turnCount: number
  /** The first question asked of the image, for the list row subtitle (may be empty). */
  firstQuestion: string
  createdAt: string
  updatedAt: string
}

/** One persisted history turn (a completed question + answer). */
export interface ImageHistoryTurn {
  id: string
  question: string
  answer: string
  createdAt: string
}

/** A fully reopened history entry: metadata + the decrypted image bytes + all turns. */
export interface ImageSessionDetail {
  id: string
  title: string
  mimeType: string
  sizeBytes: number
  width: number | null
  height: number | null
  /** The decrypted image bytes (the renderer builds a Blob/data URL). */
  imageBytes: Uint8Array
  turns: ImageHistoryTurn[]
  createdAt: string
  updatedAt: string
}

// ---- Document preview (post-MVP) ----
/**
 * Read-only, in-app preview of an imported document: the parser's extracted text
 * segments (with page/section labels), re-extracted on demand from the stored copy.
 * Deliberately NOT the original bytes — in an encrypted workspace the stored copy
 * rests encrypted and must never be handed to an external viewer in plaintext.
 */
export interface DocumentPreview {
  id: string
  title: string
  mimeType: string | null
  segments: DocumentPreviewSegment[]
  /**
   * FE-6 pagination (perf audit 2026-06-18, Wave P5). When the renderer-facing IPC returns a
   * BOUNDED page, `totalSegments` is the whole document's segment count and `nextOffset` is the
   * offset to request the next page (null on the last page). Both are ABSENT when `segments`
   * holds the whole document — i.e. the internal full-text reader (`extractDocumentPreview`,
   * consumed by skills + compare/translate) leaves them undefined, so those callers are
   * unaffected and a `nextOffset` of `undefined` simply means "no more pages".
   */
  totalSegments?: number
  nextOffset?: number | null
  /**
   * Total pages of the SOURCE file when the parser knows them (PDF: the declared page count),
   * independent of how many pages yielded text. Absent/null for page-less formats. Issue #58:
   * this is what lets the translation task detect a page whose extraction came back EMPTY —
   * such a page produces no segment, so `segments` alone cannot reveal a trailing gap.
   */
  pageCount?: number | null
}

export interface DocumentPreviewSegment {
  text: string
  /** 1-based page number when the format has pages (PDF); null otherwise. */
  pageNumber: number | null
  /** Section/heading label when the format exposes one (Markdown); null otherwise. */
  sectionLabel: string | null
}

// ---- Chat ----
export interface Conversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  modelId: string | null
  mode: 'chat' | 'documents'
  /**
   * "Ask selected documents" scope (spec §10.4): when non-null, document answers in
   * this conversation retrieve ONLY from these documents. Null = whole corpus. Only
   * meaningful for `mode: 'documents'`. Legacy single-list scope; the composite `scope`
   * below supersedes it when present (document-organization plan §8.3/D1).
   */
  scopeDocumentIds: string[] | null
  /**
   * Creation-anchor collection (document-organization plan §13.4): the project a chat was
   * started inside, or null for an unscoped/Library chat. Used for conversation-list
   * grouping (N8) and as the legacy single-project scope fallback. Persisted in
   * `conversations.collection_id`.
   */
  collectionId: string | null
  /**
   * The persisted composite source scope (document-organization plan §8.3/D1): the UNION
   * of whole collections (Library / projects) and specific documents the user composed in
   * the multi-select picker. Null ⇒ no composite scope stored (the legacy
   * `scopeDocumentIds`/`collectionId` interpretation applies). An empty scope
   * (`collectionIds:[]`, `documentIds:[]`) is the explicit "All documents" choice.
   * Persisted in `conversations.scope_v2_json`.
   */
  scope: DocumentScope | null
  /**
   * The sticky default skill for the next turn (skills plan §10.1) — the composer pre-fills it;
   * any turn can override or clear it, and past turns keep their own `messages.skill_id`. Null when
   * none. Persisted in `conversations.active_skill_id` (no FK — a deleted skill reads back as a
   * stale id, which the resolver skips gracefully). Optional so existing conversation fixtures
   * stay valid; `rowToConversation` always populates it (null when none).
   */
  activeSkillId?: string | null
}

export interface Citation {
  label: string // e.g. "S1"
  sourceTitle: string
  pageNumber?: number | null
  section?: string | null
  /**
   * The cited chunk text, truncated for storage, so the renderer's source-snippet
   * panel can show what was cited without a second lookup.
   */
  snippet?: string | null
  /**
   * EP-1 Phase 0 (evidence-pack plan §5 item 2) — the cited chunk's source document id
   * (`chunks.document_id`), captured ADDITIVELY at citation construction so an evidence
   * review can pin source identity exactly (hash freshness, spec §21). Absent on rows
   * persisted before this landed — legacy answers resolve best-effort by title with an
   * honest "unresolved" state (plan §1.2). Optional forever; the renderer ignores it.
   */
  documentId?: string | null
  /** EP-1 Phase 0 — the cited chunk's id (`chunks.id`), where cheaply available at
   *  construction. Same additive/back-compat rules as `documentId`. */
  chunkId?: string | null
  /**
   * Knowledge packs (ZIM wave): 'archive' marks a citation whose source is a registered
   * ZIM archive, NOT a `documents` row — `documentId` is then absent by construction, so
   * the evidence-pack resolver must not read it as a deleted document. Absent/'document'
   * ⇒ the classic document citation. Additive forever, like the EP-1 fields.
   */
  sourceKind?: 'document' | 'archive'
  /** Archive citations only: the registered pack's id (`knowledge_packs.id`, the ZIM UUID). */
  packId?: string | null
  /** Archive citations only: the pack's display title (e.g. "Klimawandel von Wikipedia"). */
  archiveTitle?: string | null
  /** Archive citations only: the article path within the archive (opens the article viewer). */
  articlePath?: string | null
}

/**
 * Which ceiling cut a reply short (#498). llama-server reports the same `finish_reason: 'length'`
 * for both, but the honest remedy differs: only `'context'` is fixed by raising the context size,
 * while `'cap'` is the app's own fixed per-reply token budget (grounded answers pin one per pass).
 * `'repeat'` (#994) is no ceiling: the app stopped a whole-document answer that started repeating
 * itself (rag-design.md §14.10), and the remedy is to ask again or narrow the question.
 */
export type TruncationCause = 'context' | 'cap' | 'repeat'

/**
 * #600 — what ended a turn before it was finished. Not a truncation (`truncated` means the model
 * ran out of room, and an older app reads any unknown cause as "raise the context size"), so it
 * lives in its own column (`messages.ended_early`) that older app versions simply ignore.
 *  - `'model'` — the user stopped or switched the chat model while the answer was being written (#600);
 *  - `'user'` — the chat's own Stop button (#612);
 *  - `'lock'` — "Lock now", or quitting the app, which locks the workspace too (#612).
 */
export type EndedEarly = 'model' | 'user' | 'lock'

export interface Message {
  id: string
  conversationId: string
  role: 'system' | 'user' | 'assistant'
  content: string
  createdAt: string
  tokenCount?: number | null
  citations?: Citation[]
  /**
   * Knowledge packs (#301 P4, findings M6/M7; owner ruling §7): the per-pack outcomes of the
   * ask that produced this assistant turn — one per pack id the ask's scope selected, persisted
   * in `messages.pack_outcomes_json` (additive, tolerant parse like `citations`). Present on
   * every grounded answer whose scope selected packs, INCLUDING zero-citation and no-context
   * answers and the whole-document / compare paths (`reason: 'mode'`). Undefined on legacy rows
   * and on turns whose scope selected no pack — the renderer shows an explicit "outcome not
   * recorded" line only when such a legacy turn cites an archive.
   */
  packOutcomes?: KnowledgePackOutcome[]
  /**
   * The skill that shaped this assistant turn (skills plan §8.2/DS16) — the install_id stamped at
   * generation. SKA-38 (skills audit 2026-07-03, U6): this is the RAW persisted `messages.skill_id`,
   * present even when the skill was later DELETED (so the glyph + the "answer without it" undo survive
   * a deletion, like a disabled skill already did). Null on user turns and turns produced without a
   * skill. The renderer keys the glyph off THIS, and labels a stamped turn whose skill is gone
   * "(removed skill)".
   */
  skillId?: string | null
  /** The shaping skill's title (JOIN-resolved), for the per-message glyph label. NULL when the skill
   *  was DELETED — the renderer then shows a localized "(removed skill)" label (SKA-38). */
  skillTitle?: string | null
  /**
   * S13c — true only when the app AUTO-FIRED `skillId` (the user set no skill; the resolver filled the
   * gap). Powers the "answer without it" undo. False on an explicit pick and a no-skill turn. SKA-38
   * (skills audit 2026-07-03, U6): `auto_fired` is a PERSISTED column that follows the stamp, so it
   * SURVIVES a skill deletion (a deleted auto-fired turn keeps `autoFired: true` and reads "Answered
   * with (removed skill)") — the glyph + undo no longer drop when the skill row is gone. A boolean —
   * never content.
   */
  autoFired?: boolean
  /**
   * The honest breadth behind this assistant answer (full-doc-skills plan §3.3/D48). Persisted as
   * `messages.coverage_json`; the renderer falls back to a `relevance` badge when absent, so a
   * pre-migration row (NULL) or a plain retrieval turn reads exactly as before. Counts/mode only —
   * never content. Undefined on user turns and turns that recorded no coverage.
   */
  coverage?: CoverageInfo
  /**
   * True when this assistant reply was CUT OFF because generation hit a ceiling (llama-server
   * `finish_reason: 'length'`) — the answer is incomplete, not a clean EOS. Surfaced so the
   * transcript can honestly say the reply was cut off instead of a silent mid-word stop (D:\
   * testing report, 2026-07-01). Persisted as `messages.truncated` (1/NULL); undefined on a
   * complete reply, on user turns, and on a user-initiated Stop (which carries no finish reason).
   * Stamped by the plain-chat path (`generateAssistantMessage`) AND — since 2026-07-04 / #491 —
   * by both grounded document-answer paths (`generateGroundedAnswer`, `generateGroundedDataAnswer`)
   * and the whole-document map-reduce. WHICH ceiling fired is carried separately in
   * `truncatedCause` (#498) — the badge itself names no cause.
   */
  truncated?: boolean
  /**
   * Which ceiling ended a `truncated` reply (#498), so the transcript offers the remedy that
   * actually applies instead of always blaming the context window:
   *  - `'context'` — the model ran out of context room ("raise the context size" is the fix);
   *  - `'cap'` — the app's own fixed per-reply token cap ended it (the window may be nearly empty);
   *  - `'repeat'` — #994: the app stopped a whole-document answer that kept repeating itself.
   * Set whenever `truncated` is true; undefined otherwise. Persisted as `messages.truncated_cause`
   * (TEXT/NULL) — a pre-#498 truncated row has NULL and reads back as `'context'`, the flag's
   * historical meaning.
   */
  truncatedCause?: TruncationCause
  /**
   * #600 — why this turn ended early (see `EndedEarly`). On an ASSISTANT row: the partial answer was
   * cut ("Reply stopped"). On a USER row: the question got no answer at all ("Not answered"). Persisted
   * as `messages.ended_early` (TEXT/NULL); undefined on every complete turn and every older row.
   */
  endedEarly?: EndedEarly
  /**
   * True when a generic RESULT TABLE is attached to this assistant answer (result-tables plan §4,
   * Phase 2) — the structured rows behind e.g. a bank "as CSV" answer, persisted in `result_tables`
   * keyed by this message. Drives the message-level "Export CSV" action; the table CONTENT itself is
   * loaded on demand by the export IPC, never carried on the message. Undefined on user turns and
   * answers without a table (pre-migration rows read as before).
   */
  hasResultTable?: boolean
  /**
   * The actionable skill OFFER attached to this assistant answer (issue #80, wave R80): the
   * engine that produced the answer could not serve the asked SHAPE (the #54 aggregation class /
   * a low-confidence router fallback), and this names the skill that can — one click re-runs the
   * turn with it (regenerate + explicit `skillInstallId`; the click IS the consent, S13b/D4).
   * Persisted as `messages.skill_offer_json` (structural only — id + title + provenance, never
   * content). Undefined on user turns, ordinary answers, and every pre-migration row.
   */
  skillOffer?: SkillOffer
}

/**
 * Answer-depth mode (spec §10.3): how much work the model puts into one
 * answer. 'fast' = direct + capped, 'balanced' = direct with the model's defaults
 * (the default everywhere, including document answers), 'deep' = the model's native
 * thinking mode (only offered when the active manifest has `supports_thinking_mode`).
 */
export type ChatDepthMode = 'fast' | 'balanced' | 'deep'

export interface ChatOptions {
  mode?: ChatDepthMode
  /** Re-answer the last user turn: drop the previous assistant reply, then stream a fresh one. */
  regenerate?: boolean
  /**
   * #613 "Send again": answer the conversation's unanswered last question — the id of that user
   * turn. Main re-checks that it IS still the last visible message (else `main.chat.nothingToResend`);
   * nothing is appended or deleted, and `content` is ignored. `regenerate` wins when both are set.
   */
  resendMessageId?: string
  /**
   * The skill for THIS turn (skills plan §10.1): `undefined` ⇒ use the conversation's sticky
   * default (`active_skill_id`); `null`/`''` ⇒ no skill this turn; a string ⇒ that skill. A
   * disabled/missing skill resolves to none (graceful — §10.3). Carried on BOTH chat channels.
   */
  skillInstallId?: string | null
}

// ---- Conversation search ----

/**
 * Markers FTS5's snippet() wraps around matched terms in `ConversationSearchHit.snippet`
 * (control characters, so they cannot collide with real message text). The renderer
 * splits on them to highlight matches; they never reach the DOM as text.
 */
export const SEARCH_MARK_START = '\u0001'
export const SEARCH_MARK_END = '\u0002'

/** One matching message inside a conversation (snippet around the matched terms). */
export interface ConversationSearchHit {
  messageId: string
  role: 'user' | 'assistant'
  /** Extract of the message around the match, matched terms wrapped in SEARCH_MARK_*. */
  snippet: string
  createdAt: string
}

/**
 * Search results for one conversation, best match first. The result list itself is
 * ordered by each conversation's best hit (bm25, newest-first tie-break).
 */
export interface ConversationSearchResult {
  conversationId: string
  conversationTitle: string
  hits: ConversationSearchHit[]
}

// ---- Document tasks (wave-3 plan §6) ----

/** What a document task runs over stored documents — all kinds share one engine
 * (queue, cancel, polling IPC). `tree` (deep-index summary tree) and `extract` (the
 * per-chunk structured-extract pass, Phase 3) are the whole-document-analysis YIELDING
 * background jobs — they cede the model slot to chat between units and resume in-session;
 * the other kinds run to completion and refuse chat while active. `categorize` (Phase 33)
 * is the bank-statement LLM categorizer: it runs in the task lane purely for the chat↔task
 * one-job-at-a-time exclusion (D26), and is the ONE kind that does NOT require a runtime —
 * with no model loaded it degrades to the deterministic rule pass (services/skills/categorizer.ts). */
export type DocTaskKind = 'summary' | 'translation' | 'compare' | 'ocr' | 'tree' | 'extract' | 'categorize'

/**
 * The translation language set — source AND target languages for document translation.
 * Issue #31 (2026-07-07, owner decision) widened the original curated 10 (TranslateGemma
 * wave, plan O4/D5) to the FULL TranslateGemma PRODUCTION tier: the 55 WMT24++-evaluated
 * locales (arXiv:2601.09012 — the shipped 12B scores MetricX-24 3.60 / COMET22 83.5
 * there), collapsed to 51 bare codes (the regional/script variants ar_EG/ar_SA,
 * fr_FR/fr_CA, pt_PT/pt_BR, sw_KE/sw_TZ, zh_CN/zh_TW fold into their base code; `zh` is
 * Simplified Chinese). The line holds at the VERIFIED tier: the model's chat template
 * lists ~160 languages, but Google flags the ~105 beyond the WMT24++ set as experimental
 * (GATITOS/SMOL-sourced, higher hallucination rates) — those stay OUT. Per-language
 * round-trip evidence exists for the original 10 (the TG-6 smoke); the widened rest ship
 * on the model's own WMT24++ evaluation as the quality evidence. A free-text language
 * field invites silent quality failures — this stays a CLOSED list, validated
 * server-side. Alphabetical by code (the pickers render in array order); the DEFAULT
 * pair is chosen by `initialTranslateChoice` (`renderer/lib/translateSession.ts`), not by
 * array position.
 * This array is the SINGLE source of truth for the codes: the sidecar prompt builder
 * (`main/services/translation/prompt.ts`) and its name maps key off this type.
 */
// prettier-ignore
export const TRANSLATION_LANGUAGE_CODES = [
  'ar', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es',
  'et', 'fa', 'fi', 'fil', 'fr', 'gu', 'he', 'hi', 'hr', 'hu',
  'id', 'is', 'it', 'ja', 'kn', 'ko', 'lt', 'lv', 'ml', 'mr',
  'nl', 'no', 'pa', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sr',
  'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'vi', 'zh',
  'zu'
] as const

export type TranslationLangCode = (typeof TRANSLATION_LANGUAGE_CODES)[number]

/** True when `x` is a supported translation language code (the server-side validation). */
export function isTranslationLangCode(x: unknown): x is TranslationLangCode {
  return typeof x === 'string' && (TRANSLATION_LANGUAGE_CODES as readonly string[]).includes(x)
}

/**
 * Native language names for UI labels + generated-document titles — untranslated by
 * design (the Settings language-picker precedent: a German speaker stuck on an English
 * UI must still recognize „Deutsch“). Shared because BOTH the renderer (the translate
 * modal's selects) and main (translated-document titles) render them.
 */
export const TRANSLATION_NATIVE_NAMES: Record<TranslationLangCode, string> = {
  ar: 'العربية',
  bg: 'Български',
  bn: 'বাংলা',
  ca: 'Català',
  cs: 'Čeština',
  da: 'Dansk',
  de: 'Deutsch',
  el: 'Ελληνικά',
  en: 'English',
  es: 'Español',
  et: 'Eesti',
  fa: 'فارسی',
  fi: 'Suomi',
  fil: 'Filipino',
  fr: 'Français',
  gu: 'ગુજરાતી',
  he: 'עברית',
  hi: 'हिन्दी',
  hr: 'Hrvatski',
  hu: 'Magyar',
  id: 'Bahasa Indonesia',
  is: 'Íslenska',
  it: 'Italiano',
  ja: '日本語',
  kn: 'ಕನ್ನಡ',
  ko: '한국어',
  lt: 'Lietuvių',
  lv: 'Latviešu',
  ml: 'മലയാളം',
  mr: 'मराठी',
  nl: 'Nederlands',
  no: 'Norsk',
  pa: 'ਪੰਜਾਬੀ',
  pl: 'Polski',
  pt: 'Português',
  ro: 'Română',
  ru: 'Русский',
  sk: 'Slovenčina',
  sl: 'Slovenščina',
  sr: 'Српски',
  sv: 'Svenska',
  sw: 'Kiswahili',
  ta: 'தமிழ்',
  te: 'తెలుగు',
  th: 'ไทย',
  tr: 'Türkçe',
  uk: 'Українська',
  ur: 'اردو',
  vi: 'Tiếng Việt',
  zh: '中文（简体）',
  zu: 'isiZulu'
}

/** Translation target language (the curated set above). */
export type TranslationTargetLang = TranslationLangCode
/**
 * Translation source language. TranslateGemma's trained prompt REQUIRES an explicit
 * source language (no auto-detect ships in v1), so translation asks for both ends.
 */
export type TranslationSourceLang = TranslationLangCode

// ---- Translate view job (TG-4) ------------------------------------------------------
// The Translate screen's live TEXT translation runs as a per-job streaming IPC on the
// SAME TranslateGemma sidecar the doc-task uses (plan §2 D6), keyed by jobId and mirroring
// the vision image-job contract (STREAM.trToken/trDone/trError). A single window is the
// fast path; longer text is planned with `planTranslationWindows` and streamed window by
// window into ONE output. NOTHING content-bearing (the source text or the translation) is
// logged or audited — only ids/kinds (security-model.md).

/** Lifecycle of a Translate-view job. Terminal: `done | failed | cancelled`. */
export type TranslateJobState = 'queued' | 'translating' | 'done' | 'failed' | 'cancelled'

/**
 * A small enum the renderer maps to friendly localized copy (the vision `VisionErrorCode`
 * precedent) — the technical reason stays in the local log only. `noModel`: no translation
 * model installed (the O2 install path). `badRequest`: bad/unknown/same source+target or
 * empty text (a backstop — the UI already guards). `busy`: a second view translate while one
 * runs (busy-REJECT, never queued). `docTaskBusy`: a document task holds the one-at-a-time
 * lane (D9). `empty`: the model returned nothing. `cancelled`: the user pressed Stop / a lock.
 * `startFailed`: the translation sidecar could not start (a latched start fault — most likely
 * transient memory pressure from the co-resident chat model; the UI asks the user to restart the
 * app or free memory — F-7 / FA-4 option c). `tooLong`: the pasted text exceeds
 * `TRANSLATE_MAX_TEXT_CHARS` (#160 BE-3 — the document path handles big inputs).
 * `engineCannotRun` (#530): the operating system refused to start the AI engine program — memory
 * is not the cause, so the `startFailed` copy would send the user the wrong way. `modelDamaged`
 * (#913): a check found the translation model's file damaged, so it was not started.
 */
export type TranslateErrorCode =
  | 'noModel'
  | 'badRequest'
  | 'busy'
  | 'docTaskBusy'
  | 'runtimeFailed'
  | 'startFailed'
  | 'engineCannotRun'
  | 'empty'
  | 'cancelled'
  | 'tooLong'
  | 'modelDamaged'
  /** #1012: an engine file could not be read just now (an antivirus scan holding it) — try again in a minute. */
  | 'filesUnreadable'
  /** #1102: the same for the model's own file. */
  | 'modelFileHeld'

/**
 * #160 (BE-3): upper bound on the view-translate paste, in characters. Planning (regex split +
 * the token-estimate walk) runs synchronously on the main process over the whole paste and the
 * window count is unbounded, so a multi-MB paste stalled the main thread and started an
 * effectively unbounded job (retained in the job history until lock/quit). 200 000 chars is
 * generous for interactive use (~30 000 words ≈ dozens of windows ≈ hours of sidecar decode
 * already); anything bigger belongs on the DOCUMENT path, which imports + plans off the
 * interactive loop. Keep the `translate.err.tooLong` copy (en+de) in sync with this value.
 */
export const TRANSLATE_MAX_TEXT_CHARS = 200_000

/** What the renderer sends to start a view translation (validated server-side). */
export interface TranslateRequest {
  sourceLang: TranslationSourceLang
  targetLang: TranslationTargetLang
  /** The source text to translate — transient; never persisted, logged, or audited. */
  text: string
}

export interface TranslateJob {
  jobId: string
  state: TranslateJobState
  /** The translation so far (accumulated as tokens stream; complete on `done`). */
  text?: string
  /** A CODE, never raw model/runtime text (mapped to friendly copy). */
  error?: TranslateErrorCode | null
  /** Coarse window progress for a long paste (`Translating… (3/12)`); 1 for the fast path. */
  windowsTotal?: number
  windowsDone?: number
}

/**
 * Provenance of a document the app GENERATED from other documents (translation,
 * comparison). Persisted in the additive `documents.origin_json` column. Provenance,
 * NOT sync: re-importing or re-indexing a source does not update this document — the
 * user re-runs the task.
 *
 * Rows persisted before the `type` discriminator existed parse as `'translation'`
 * (the only earlier shape).
 */
export interface TranslationOrigin {
  type: 'translation'
  /** The source document's id (it may have been deleted since). */
  translatedFrom: string
  targetLang: TranslationTargetLang
}

export interface CompareOrigin {
  type: 'compare'
  /** The two compared documents' ids, in A/B order (either may be deleted since). */
  comparedFrom: [string, string]
}

/** The kind of generation a `GeneratedProvenance` records. */
export type GeneratedKind = 'summary' | 'translation' | 'compare' | 'transcript' | 'other' | 'article'

/**
 * Structured provenance for a document the app GENERATED from other documents
 * (document-organization plan §15.1). This is the shape NEW generations write into
 * `documents.origin_json`; the legacy `TranslationOrigin`/`CompareOrigin` shapes still
 * parse (back-compat — the `parseOrigin` precedent). Like the legacy shapes this is
 * PROVENANCE, not sync: re-indexing or re-importing a source never updates this row.
 *
 * `createdAt` + `sourceDocumentIds` are kept so a later phase can compute a staleness
 * indicator (a source re-indexed/deleted after the output was made); v1 ships no
 * staleness UI (plan §15.3).
 */
export interface GeneratedProvenance {
  kind: GeneratedKind
  /** The source document id(s) this output was derived from (any may be deleted since). */
  sourceDocumentIds: string[]
  /** The source(s)' collection memberships captured at creation time (display/forward-use). */
  sourceCollectionIds?: string[]
  /** The model that produced the output, when cheaply known at creation. */
  modelId?: string
  createdAt: string
}

export type DocumentOrigin = TranslationOrigin | CompareOrigin | GeneratedProvenance | ArchiveOrigin

/**
 * Provenance of a document SAVED from a knowledge-pack article (#340 Tier-2, rag-design §17
 * D-Z21): the archive it came from and the entry inside it. No source DOCUMENT — the copy was
 * derived from a ZIM entry, so staleness never fires for it and the duplicate check keys on
 * (`packId`, `articlePath`). `archiveTitle` is the pack's title as it read at save time (display
 * only; the pack may be renamed or removed later). Stored in `documents.origin_json`.
 */
export interface ArchiveOrigin {
  type: 'archive'
  /** knowledge_packs.id — the ZIM UUID. */
  packId: string
  /** The entry key inside the archive (the viewer's `articlePath`). */
  articlePath: string
  archiveTitle: string | null
  createdAt: string
}

/** The result of `packs:saveArticle` (#340 Tier-2). `alreadySaved` = an earlier copy of this exact
 *  entry exists and was returned instead of a second one. */
export interface PackArticleSaveResult {
  documentId: string
  /** The document's title as filed (`<article> (<archive>).md`). */
  title: string
  alreadySaved: boolean
  /** Chunks the copy was indexed into (0 when `alreadySaved` — not re-counted). */
  chunkCount: number
}

/**
 * Normalize any stored provenance into the uniform view the UI renders: the generation
 * KIND plus the ordered source document ids. Reads either the structured
 * `GeneratedProvenance` (new) or a legacy `TranslationOrigin`/`CompareOrigin` (old rows),
 * so the provenance label is one code path regardless of when the row was written
 * (plan §15.3). Compare preserves A/B order.
 */
export function provenanceView(origin: DocumentOrigin): {
  kind: GeneratedKind
  sourceDocumentIds: string[]
} {
  if ('kind' in origin) {
    return { kind: origin.kind, sourceDocumentIds: origin.sourceDocumentIds }
  }
  // A saved knowledge-pack article (D-Z21): no source document — the archive is the source.
  if (origin.type === 'archive') {
    return { kind: 'article', sourceDocumentIds: [] }
  }
  if (origin.type === 'compare') {
    return { kind: 'compare', sourceDocumentIds: [...origin.comparedFrom] }
  }
  return { kind: 'translation', sourceDocumentIds: [origin.translatedFrom] }
}

export type DocTaskState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

/** Coarse step progress: model calls done / planned (map windows + reduce). */
export interface DocTaskProgress {
  stepsDone: number
  stepsTotal: number
}

export interface StartDocTaskRequest {
  kind: DocTaskKind
  documentIds: string[]
  /** Kind-specific parameters (e.g. the translation source + target languages). */
  params?: Record<string, unknown>
}

/**
 * One document task as the renderer polls it (async-with-polling, like imports and
 * downloads). Terminal states: done | failed | cancelled.
 */
export interface DocTaskStatus {
  jobId: string
  kind: DocTaskKind
  documentIds: string[]
  state: DocTaskState
  progress: DocTaskProgress
  /** Friendly failure reason when state === 'failed' (spec §11.4 — never raw errors). */
  error?: string | null
  /**
   * Where the result landed (summary: the document whose summary was written;
   * translation: the NEW materialized document).
   */
  resultRef?: { documentId: string } | null
  /**
   * Honest completeness accounting for a DONE translation (issue #58). Set only when the
   * output is incomplete — source pages that yielded no translatable text and/or windows the
   * model failed (both are also marked inline in the generated document). Absent/null means
   * the output covers the whole source. Other task kinds never set it.
   */
  gaps?: DocTaskGaps | null
}

/** The two gap classes a finished translation can carry (issue #58). */
export interface DocTaskGaps {
  /**
   * 1-based, inclusive SOURCE page ranges with no extractable text (scanned/empty pages).
   * Ranges, not a flat list — a crafted PDF can declare an enormous page count (audit M-2)
   * and consecutive empty pages collapse to one entry either way.
   */
  missingPageRanges: Array<{ from: number; to: number }>
  /** Windows the model failed after retry (original text kept under an inline notice). */
  failedWindows: number
}

/**
 * A persisted document summary (`documents.summary_json`). Summaries are CONTENT:
 * they live only in the (possibly encrypted) workspace DB, never in the audit log.
 * Cleared by re-index (content may have changed); gone with document delete.
 */
export interface DocumentSummary {
  text: string
  /** The model that generated it (the attribution line). */
  modelId: string
  createdAt: string
  /**
   * True when the document was longer than the map-call ceiling allows: the summary
   * honestly covers only the beginning, and the UI says so.
   */
  truncated: boolean
  /**
   * Which coverage tier produced this summary when it was served from a ready deep index
   * (whole-document-analysis plan §4.5): 1 = the stored root verbatim (0 model calls),
   * 2 = a section-by-section reduce, 3 = a detailed full-coverage reduce. Absent for the
   * capped map-reduce fallback (no deep index). Drives the depth line of the coverage meter.
   */
  tier?: CoverageTier
}

/**
 * Deep-index (summary-tree) build lifecycle, surfaced on `DocumentInfo.treeStatus`
 * (whole-document-analysis plan §3.2). NULL in the DB ⇒ no deep index yet. "Deeply indexed"
 * is the user-facing word for `'ready'`; the internal tree/node vocabulary never reaches UI.
 */
export type TreeBuildStatus = 'pending' | 'building' | 'ready' | 'stale' | 'failed'

/** A coverage tier (whole-document-analysis plan §4.5): how much precomputed depth to surface. */
export type CoverageTier = 1 | 2 | 3

/**
 * How a summary/answer covers the document(s) it is about (whole-document-analysis plan
 * §4.5/§5.1). The meter renders BREADTH ("covers the whole document" vs "the most relevant
 * passages") and DEPTH (the tier) as TWO separate honesty statements — breadth ≠ fidelity
 * [C1/L2]. "100%"/whole-document is claimed ONLY for `mode:'tree'` + `treeStatus:'ready'`
 * (where the stored chunks are provably the whole document — the `fully_chunked` invariant);
 * a `building`/`stale`/`pending` tree reports the partial fraction, never 100%.
 */
export type CoverageMode =
  /** Served from the ready deep-index tree — whole-document coverage at the chosen tier. */
  | 'tree'
  /** A relevance (RAG) answer — the most relevant passages, NOT exhaustive. */
  | 'relevance'
  /** The capped map-reduce summary — covers the beginning when `truncated`. */
  | 'capped'
  /** A structured-extract listing ("list every X") — exhaustive OVER INDEXED SECTIONS with
   *  per-item provenance, NOT guaranteed complete (per-chunk model recall, dedup, overlap).
   *  `chunksCovered`/`chunksTotal` are sections scanned/total; `unparsedChunks` is the count
   *  scanned but unparseable. Never rendered as "complete" (H7). */
  | 'extract'

export interface CoverageInfo {
  mode: CoverageMode
  /** The deep-index state when relevant (mode `tree`); absent for relevance/capped. */
  treeStatus?: Exclude<TreeBuildStatus, 'failed'>
  /** Document sections (chunks) reachable from the served material. */
  chunksCovered: number
  /** Total sections (chunks) in the document. */
  chunksTotal: number
  /** Levels in the deep-index tree (mode `tree`); display-internal, not shown verbatim. */
  treeLevels?: number
  /** The depth tier surfaced (mode `tree`). */
  tier?: CoverageTier
  /** Node ids behind the served summary (provenance plumbing); never `[Sn]` citations (M2). */
  nodeIds?: string[]
  /** True when the result honestly covers only the beginning (capped) — never shown as complete. */
  truncated?: boolean
  /**
   * Sections scanned but unparseable by the extract pass (mode `extract`, Phase 3). Surfaced
   * in the listing coverage line ("across N sections scanned (k unparsed)") so an item missed
   * in an unparsed section is never silently dropped from a "list every X" answer (H7). Since #1152 the list
   * answer stores it, 0 included, and no other answer does: that is how the two are told apart
   * (`isListingCoverage`, shared/evidence-review.ts).
   */
  unparsedChunks?: number
  /**
   * True when EVERY in-scope document is fully chunked (the `fully_chunked` invariant). Gates
   * the "whole document" wording of an extract listing — a legacy truncated doc says "sections
   * scanned", never "whole document" (mode `extract`; H7/C4). A list answer (#1152) stores true only when it
   * may say "the whole document" (`listingCoverage`): the label reads this field alone.
   */
  fullyChunked?: boolean
  /**
   * #643 (mode `capped` only): the model was shown every cited section under its `[Sn]` label — a
   * single-turn whole-document read or the 2-document compare read — so the citations are labelled
   * excerpts like a relevance answer's, not whole-document provenance. The chat cards keep their
   * `[Sn]`, and an evidence review links the answer's markers. Absent on the map-reduce and tree
   * answers (the model saw summaries or notes, never labels) and on every answer persisted before #643.
   */
  labelledExcerpts?: boolean
}

/**
 * What `analysis:coverage` returns for one document (whole-document-analysis plan §5.1): the
 * coverage of its current summary plus the source-chunk provenance behind it. Node summaries
 * are NEVER citations (M2) — `provenance` is the underlying SOURCE chunks only.
 */
export interface DocumentCoverage {
  coverage: CoverageInfo
  /** The leaf source chunks behind a ready-tree summary, as `[Sn]` citations (M2-safe). */
  provenance: Citation[]
}

// ---- Structured extract-then-aggregate (whole-document-analysis plan §3.3/§4.2, Phase 3) ----

/**
 * The fixed v1 extraction type set (plan Q3). The per-chunk extract pass surfaces items of
 * these types; the router maps a user's "list every {X}" to one of them via a synonym table
 * (defaulting to `generic`). Widen deliberately — a new type costs a re-extract.
 */
export type ExtractRecordType = 'generic' | 'date' | 'amount' | 'party' | 'obligation'

/** The fixed v1 type set as a value (for the prompt + validation). */
export const EXTRACT_RECORD_TYPES: readonly ExtractRecordType[] = [
  'generic',
  'date',
  'amount',
  'party',
  'obligation'
]

/**
 * Per-document structured-extract pass lifecycle, surfaced on `DocumentInfo.extractStatus`
 * (plan §3.3). NULL in the DB ⇒ no extract pass yet. Mirrors `TreeBuildStatus`.
 */
export type ExtractStatus = 'pending' | 'extracting' | 'ready' | 'stale' | 'failed'

/** Request shape for `analysis:listAll` — the record type + the scope to aggregate over. */
export interface ExtractionListingRequest {
  recordType: ExtractRecordType
  /** Specific documents to scope to (null/absent = no id filter). */
  documentIds?: string[] | null
  /** Collections (projects/Library) to scope to (null/absent = no membership filter). */
  collectionIds?: string[] | null
  /** Include archived documents (default false). */
  includeArchived?: boolean
}

/** One aggregated item in a "list every X" listing (plan §4.2 step 2). */
export interface ExtractionListingItem {
  /** A representative surfaced value for this normalized key. */
  value: string
  /** How many extracted occurrences share this normalized value (across in-scope docs). */
  count: number
  /** The source section (chunk) ids this item came from — per-item provenance (H7). */
  sourceChunkIds: string[]
}

/**
 * What `analysis:listAll(scope, recordType)` returns (plan §4.2/§5.1): the aggregated,
 * provenance-backed list plus the honest coverage line inputs. Exhaustive OVER INDEXED
 * SECTIONS — `scannedChunks`/`totalChunks`/`unparsedChunks` make that honest, never "complete".
 * Zero query-time model calls (a pure GROUP BY over the precomputed `extraction_records`).
 */
export interface ExtractionListing {
  recordType: ExtractRecordType
  items: ExtractionListingItem[]
  /** Sections the extract pass scanned (parsed OK or marked unparsed) within scope. */
  scannedChunks: number
  /** Sections scanned but unparseable (their items may be missing — surfaced, never dropped). */
  unparsedChunks: number
  /** Total sections in scope (the coverage denominator). */
  totalChunks: number
  /** Documents in scope, whatever their state: "the whole document" is said of one only (#1152). */
  documents: number
  /** True when every in-scope document is indexed and fully chunked (gates "whole document" wording). */
  fullyChunked: boolean
}

/**
 * Friendly copy thrown by chat/document-answer handlers while a document task runs
 * (strict one-at-a-time). Shared so the renderer can recognize it and offer the
 * cancel option next to the message. Canonical ENGLISH on the wire (i18n record §3.3):
 * the renderer recognizes it by exact match (`error.includes`), so it is never
 * localized at emission — the renderer display map translates it at display (D-L4).
 */
export const DOC_TASK_BUSY_MESSAGE = t('en', 'main.chat.docTaskBusy')

// ---- Documents ----
export type IngestionStatus =
  | 'queued'
  | 'extracting'
  | 'chunking'
  | 'embedding'
  | 'indexed'
  | 'failed'
  | 'deleted'

export interface DocumentInfo {
  id: string
  title: string
  originalPath: string | null
  /**
   * Whether the document's workspace copy is on disk right now (#188). `'missing'` means every
   * byte-level action — export the original, preview, re-index, OCR, skill runs — will fail, so
   * the `⋯` menu disables them with a reason instead of failing after the click. `undefined`
   * when not evaluated: only the callers that hold a store dir compute it (`listDocuments` with
   * its optional third argument), so a `DocumentInfo` from `getDocument`/`createQueuedDocument`
   * simply does not carry the signal. Treat undefined as "unknown", never as "missing".
   */
  storedCopy?: 'present' | 'missing'
  mimeType: string | null
  sizeBytes: number | null
  status: IngestionStatus
  errorMessage: string | null
  chunkCount: number
  /**
   * True when the document is indexed but its vectors were produced by a DIFFERENT
   * embedding model than the active one, so document search (scoped to the active model)
   * can no longer find it. Re-indexing re-embeds it with the active model. Undefined when
   * not evaluated (no active embedder context).
   */
  staleEmbeddings?: boolean
  /**
   * The persisted one-click summary, or null/undefined when none exists.
   * Parsed from `documents.summary_json`; re-index clears it.
   */
  summary?: DocumentSummary | null
  /**
   * Provenance when this document was GENERATED by the app (e.g. a translation),
   * or null/undefined for a normal import. Parsed from `documents.origin_json`;
   * survives re-index (provenance, not sync — the source may have changed since).
   */
  origin?: DocumentOrigin | null
  /**
   * Transcription progress (0–100) while an AUDIO document is being read.
   * In-memory only (merged in by the docs IPC layer during import/re-index polling);
   * undefined for text documents and outside an active transcription.
   */
  transcriptionProgress?: number
  /**
   * True when this PDF was detected as an image-only scan: it failed import with the
   * friendly scan notice and is the OCR candidate the row's "Make searchable (OCR)"
   * action targets. Derived (status + the exact notice), not stored.
   */
  scanDetected?: boolean
  /**
   * Recognition METADATA when this document's text came from local OCR, or
   * null/undefined otherwise. Read from `documents.ocr_meta_json` — ids/counts only;
   * the recognized text itself is content and stays in the (possibly encrypted) DB.
   * A scanned PDF's survives re-index like `origin` (it states where the text came from);
   * re-running the OCR task overwrites it. A photo's (#574) is rewritten by every import or
   * re-index, which reads the photo again, and cleared when that fails.
   */
  ocr?: DocumentOcrInfo | null
  /**
   * #575: a TEXT PDF that also holds scanned pages (under the text threshold, carrying an image):
   * how many, of how many pages. Null/undefined when there are none, for a whole scan (that is
   * `scanDetected`), and for a PDF not parsed since #575 (a re-index finds them). Counts only.
   */
  scannedPages?: { count: number; pageCount: number } | null
  /**
   * Collection memberships of this document (document-organization plan §16): the
   * Library/project/Temporary collections it belongs to, for the Documents-screen chips.
   * Empty array when filed nowhere. Built by `listDocuments` from `document_collections`.
   */
  collections?: DocumentCollectionMembership[]
  /**
   * Retention lifecycle (NULL in the DB ⇒ 'permanent'; document-organization plan §8.2).
   * `archived` documents are globally excluded from default retrieval (C1).
   */
  lifecycle?: DocumentLifecycle
  /**
   * Top-level folder name captured on a folder import (display-only metadata; plan §11.2).
   * Null/undefined for a file import. (`lastUsedAt` is deferred — L2.)
   */
  sourceFolderLabel?: string | null
  /**
   * Deep-index (summary-tree) build state (whole-document-analysis plan §3.2/§5.2). NULL/
   * undefined ⇒ no deep index yet ("Build deep index" offered); `'ready'` ⇒ "Deeply indexed"
   * — a whole-document summary is a cheap read. Drives the row's deep-index affordance + the
   * coverage meter. Read from `documents.tree_status`.
   */
  treeStatus?: TreeBuildStatus | null
  /**
   * True when the stored chunks are provably the WHOLE document (post-cap-honesty pipeline,
   * plan C4 — `documents.fully_chunked` is set). A legacy/truncated doc (`false`) must be
   * re-indexed before a deep index / 100%-coverage claim is allowed. Undefined ⇒ not read.
   */
  fullyChunked?: boolean
  /** Levels in the ready deep-index tree (from `tree_meta_json`); display-internal. */
  treeLevels?: number
  /**
   * Structured-extract pass state (whole-document-analysis plan §3.3/Phase 3). NULL/undefined
   * ⇒ no extract pass yet; `'ready'` ⇒ "list every X" answers from precomputed data at 0
   * query-time model calls. Read from `documents.extract_status`.
   */
  extractStatus?: ExtractStatus | null
  createdAt: string
  updatedAt: string
}

/** A document's membership in one collection, as surfaced on `DocumentInfo.collections`. */
export interface DocumentCollectionMembership {
  id: string
  /** Canonical stored name; the renderer localizes built-ins by `type`, never the name. */
  name: string
  type: CollectionType
  role: DocumentCollectionRole
}

/** Surface metadata of a stored OCR result (never the recognized text). */
export interface DocumentOcrInfo {
  /**
   * Pages the recognition read (photos: 1; a PDF with some text pages: only its scanned pages,
   * #575).
   */
  pageCount: number
  /**
   * Pages whose reading produced text (#576) — the searchable ones. Absent only on a sidecar the
   * open-time backfill has not reached yet; read it as `pageCount` then.
   */
  textPageCount?: number
  /**
   * Text pages the recognizer was unsure of: mean confidence below `OCR_LOW_CONFIDENCE` (#538).
   * Absent when the reading kept no confidence (recognitions before #538).
   */
  lowConfidencePageCount?: number
  /** Traineddata languages used, e.g. ['deu', 'eng']. */
  languages: string[]
  /** The OCR engine id, e.g. 'tesseract.js-7.0.0'. */
  engineId: string
  createdAt: string
}

export interface ImportJob {
  jobId: string
  documentIds: string[]
  /**
   * #274: set when the folder walk behind this job was cut by its budget (absent = complete).
   * Surfaced by the Documents screen; the chat attach path (`ChatScreen` drag-drop, which can
   * carry a folder) and the single-file translate path do not read it yet.
   */
  exhausted?: WalkExhausted
}

/**
 * Why a bounded folder walk stopped early (#274): the entry cap, the depth cap or the wall-clock
 * budget (`ingestion/limits.ts` `DEFAULT_WALK_BUDGET`). Carried as an ADDITIVE optional field on
 * the preflight result and the import job — absent whenever the walk completed.
 */
export type WalkExhausted = 'entries' | 'depth' | 'time'

/** What a picked selection contains — drives the size-aware audio import confirm. */
export interface ImportPreflight {
  fileCount: number
  audioFileCount: number
  audioBytes: number
  /** #274: set when the walk behind the count was cut — `fileCount` is then a lower bound. */
  exhausted?: WalkExhausted
}

export interface ImportJobStatus {
  jobId: string
  total: number
  completed: number
  failed: number
  done: boolean
  /** #274: mirrors `ImportJob.exhausted` so a poll (or the reload recovery) sees the cut too. */
  exhausted?: WalkExhausted
}

/**
 * Progress of a bulk "Re-index all" / "Retry all" run. Owned by the MAIN process (like
 * `ImportJobStatus`) so the determinate progress bar survives navigating away from the Documents
 * screen and back: the renderer recovers it with a parameterless `getReindexAllJob()` on mount and
 * polls until `done`. Only ONE reindex-all runs at a time (a start while one is in flight returns
 * the running job). `completed`/`failed` count documents that reached `indexed` / failed-or-skipped.
 */
export interface ReindexJobStatus {
  jobId: string
  total: number
  completed: number
  failed: number
  done: boolean
  /** True when the run was stopped by the user mid-batch (Cancel). The in-flight document finishes;
   *  the remaining documents are left untouched. Lets the renderer say "stopped" rather than "done". */
  cancelled: boolean
}

// ---- Document organization (architecture.md "Document organization — design record";
//      retrieval/scope half in rag-design.md §13) ----
//
// A collection-membership layer over the existing ingestion/retrieval pipeline: one
// stored file, one chunk set, one vector set per document; organization is metadata
// (`collections` + `document_collections`) plus a `lifecycle` attribute on documents.
// Five user-facing containers — Library, Projects, Temporary, Generated (a role/view),
// Archive — built on these primitives. Everything stays local + offline.

/**
 * Collection kind. `library`/`temporary` are the seeded built-ins (one each, `builtin`);
 * `project` is user-created. `archive`/`smart` are reserved in the domain but NOT stored
 * as rows in v1 (archive is a doc/project lifecycle; smart views are query-time filters).
 */
export type CollectionType = 'library' | 'project' | 'temporary' | 'archive' | 'smart'

/**
 * How a document belongs to a collection. `'generated'` is RESERVED (unused in v1):
 * generated documents get NO membership at all and are reached only via explicit
 * selection (plan §15.2 / N1).
 */
export type DocumentCollectionRole = 'source' | 'reference' | 'attachment' | 'generated'

/** A document's retention lifecycle. NULL in the DB is coalesced to `'permanent'`. */
export type DocumentLifecycle = 'permanent' | 'temporary' | 'archived'

/**
 * Size (bytes) at or above which a document counts as a "large file" in the
 * `large` smart view (document-organization plan §7.6/§12.1, Phase E). 10 MB is well
 * above an ordinary text/PDF document but below most recordings, so the view surfaces
 * the files that actually cost drive space — without a new column. Shared so the
 * renderer predicate (`inSection`) and the `docs:list` filter stay byte-for-byte equal.
 */
export const LARGE_FILE_BYTES = 10 * 1024 * 1024

/**
 * The query-time smart views (plan §7.6/§12.1). These are predicates/orderings over
 * `documents` metadata — NEVER stored collections (`CollectionType` keeps `'smart'`
 * reserved-unused). `'all'` (everything) and `'recent'` (a createdAt ordering, not a
 * membership predicate) are handled by the caller; `matchesSmartView` covers the rest.
 */
export type SmartListView =
  | 'generated'
  | 'archived'
  | 'all'
  | 'recent'
  | 'unfiled'
  | 'needsReindex'
  | 'large'
  | 'failed'
  | 'audio'
  | 'ocr'

/** The smart views that are a pure per-document predicate (excludes `all`/`recent`). */
export type SmartViewPredicate = Exclude<SmartListView, 'all' | 'recent'>

/**
 * Whether a document belongs in a predicate smart view (plan §7.6/§12.1). The single
 * source of truth so the renderer rail (`inSection`) and the `docs:list` filter never
 * drift apart. Tolerant: missing optional fields coalesce to a safe default, never throws.
 * - `generated`    — app-generated provenance (`origin != null`).
 * - `archived`     — `lifecycle === 'archived'`.
 * - `unfiled`      — not filed into any *project* (Library/Temporary builtins don't count).
 * - `needsReindex` — vectors produced by a different search model (`staleEmbeddings`).
 * - `large`        — `sizeBytes >= LARGE_FILE_BYTES`.
 * - `failed`       — import `status === 'failed'`.
 * - `audio`        — an audio file, or a generated transcript of one.
 * - `ocr`          — text came from OCR, a scan was detected, or a text PDF holds scanned pages
 *                    (#575).
 */
export function matchesSmartView(d: DocumentInfo, view: SmartViewPredicate): boolean {
  switch (view) {
    case 'generated':
      return d.origin != null
    case 'archived':
      return (d.lifecycle ?? 'permanent') === 'archived'
    case 'unfiled':
      return !(d.collections ?? []).some((c) => c.type === 'project')
    case 'needsReindex':
      return d.staleEmbeddings === true
    case 'large':
      return d.sizeBytes != null && d.sizeBytes >= LARGE_FILE_BYTES
    case 'failed':
      return d.status === 'failed'
    case 'audio':
      return (
        (d.mimeType?.startsWith('audio/') ?? false) ||
        (d.origin != null && provenanceView(d.origin).kind === 'transcript')
      )
    case 'ocr':
      return d.ocr != null || d.scanDetected === true || d.scannedPages != null
  }
}

/** Why a generated document is flagged stale (plan §15.3). */
export type GeneratedStaleReason = 'source-changed' | 'source-removed'

export interface GeneratedStaleness {
  stale: boolean
  reason: GeneratedStaleReason | null
}

/**
 * Whether a GENERATED document is out of date relative to its sources (plan §15.3).
 * Pure + tolerant — a derivation over already-listed `DocumentInfo` fields, NOT a
 * hot-path write. Flags stale when a source was updated (e.g. re-indexed) after this
 * output's `createdAt`, or a source was deleted/archived. Snapshot semantics are
 * unchanged: the only fix is re-running the task (this never auto-updates anything).
 *
 * Rules:
 * - A non-generated document (`origin == null`) is never evaluated ⇒ not stale.
 * - Only the structured `GeneratedProvenance` shape carries `createdAt`; a legacy
 *   `Translation/CompareOrigin` (or a malformed/empty `createdAt`) ⇒ no flag, never throws.
 * - A missing (deleted) or archived source ⇒ `source-removed`.
 * - Else a source whose `updatedAt` is after `createdAt` ⇒ `source-changed`.
 *
 * @param sources lookup of source documents by id (the renderer's already-listed docs).
 */
export function generatedStaleness(
  doc: Pick<DocumentInfo, 'origin'>,
  sources: ReadonlyMap<string, Pick<DocumentInfo, 'updatedAt' | 'lifecycle'>>
): GeneratedStaleness {
  const NOT_STALE: GeneratedStaleness = { stale: false, reason: null }
  const origin = doc.origin
  if (!origin) return NOT_STALE
  // `createdAt` exists only on the structured shape; legacy rows have none → no flag.
  const createdAt = 'kind' in origin ? origin.createdAt : ''
  const createdMs = Date.parse(createdAt)
  if (!createdAt || Number.isNaN(createdMs)) return NOT_STALE
  let changed = false
  for (const id of provenanceView(origin).sourceDocumentIds) {
    const src = sources.get(id)
    if (!src || (src.lifecycle ?? 'permanent') === 'archived') {
      return { stale: true, reason: 'source-removed' }
    }
    const updatedMs = Date.parse(src.updatedAt)
    if (!Number.isNaN(updatedMs) && updatedMs > createdMs) changed = true
  }
  return changed ? { stale: true, reason: 'source-changed' } : NOT_STALE
}

/**
 * A registered ZIM knowledge pack as surfaced over IPC (a `knowledge_packs` row plus the
 * availability recomputed at list time). Packs are external archive FILES (offline
 * Wikipedia etc.) registered in place — never copied into the workspace (they are
 * multi-GB, public, and read-only; the copy-into-workspace rule is for user documents).
 */
export interface KnowledgePack {
  /** The archive's UUID (ZIM header, via kiwix-manage) — stable across re-registration. */
  id: string
  title: string
  description: string | null
  /** ISO-639 code as recorded in the archive (e.g. "deu", "eng"). */
  language: string | null
  /** Archive build date, `YYYY-MM-DD`. */
  zimDate: string | null
  articleCount: number | null
  sizeBytes: number | null
  /** File basename — resolution tries `<drive>/zim/<leaf>` first (portable). */
  leaf: string
  enabled: boolean
  /** False when the archive could not be resolved at the last reconciliation (the file is
   *  gone, or a file with that name is no longer this archive). */
  available: boolean
  /**
   * WHY it is unavailable (#301 P3b, finding M5) — `null` whenever `available` is true.
   * `'missing'`: no file at the drive-relative location or the recorded path.
   * `'identity-mismatch'`: a file IS there, but its ZIM header carries a different archive
   * UUID — the pack was replaced or overwritten, so old citations still name the archive that
   * was registered and the viewer reports it as unavailable rather than reading a stranger's
   * article under this pack's title.
   * `'newer-format'` (W-71, app-update wave T2.14): the file IS this archive, but in a ZIM format
   * newer than the knowledge-pack tools read (a header major above 6), so it is never handed to
   * them. Stored `'newer_format'`; a stored value this build does not know reads as `null`.
   */
  unavailableReason: 'missing' | 'identity-mismatch' | 'newer-format' | null
  /**
   * Whether the archive carries a full-text (Xapian) index the sidecar can search (#301 P4,
   * finding M7, plan §2.5). CONFIRMED only by a validated `/suggest` probe run from the end of
   * a reconciliation: `'yes'` / `'no'`; `'unknown'` until then and again whenever the file's
   * size/mtime or the tool fingerprint changes (the verdict is cached against them). A 404, a
   * timeout, a malformed body or a response observed across a server change NEVER confirm
   * `'no'`. Unknown packs are searched like `'yes'`; a confirmed-`'no'` pack is skipped by the
   * ask with the outcome `not-searchable` but stays readable in the article viewer. Optional
   * on the type so pre-P4 fixtures stay valid — absent reads as `'unknown'`.
   */
  searchable?: 'yes' | 'no' | 'unknown'
  /** The archive's own `_ftindex` tag as kiwix-manage reported it — a HINT only (never sets
   *  `searchable`, never affects eligibility). `null` when the archive carries no such tag. */
  searchableHint?: 'yes' | 'no' | null
  addedAt: string
}

/**
 * The most packs one chat may select (#301 P4, finding M8, owner ruling 2026-09-05 — plan §7).
 * ONE constant read by the scope popover (the 13th tick is refused), the chip, the retrieval arm
 * and the outcomes: a persisted selection above it (older data, hand-edited settings) is trimmed
 * deterministically in `title COLLATE NOCASE, id` order and every trimmed pack gets the per-ask
 * outcome `selection-limit`. With `MAX_EXTERNAL_CANDIDATES = 24` this makes the `N > 24`
 * allocation branch unreachable, so it is not implemented.
 */
export const MAX_SELECTED_PACKS = 12

/** What happened to ONE selected pack during ONE ask (#301 P4, findings M6/M7/M8). */
export type KnowledgePackOutcomeStatus = 'searched' | 'skipped' | 'failed'

/**
 * WHY a selected pack was not searched (`skipped`) or its search did not complete (`failed`).
 * CODES ONLY — the copy lives in the renderer; never a path, a filename, a status text or a
 * tool's stderr. `selection-limit`: beyond `MAX_SELECTED_PACKS` in title order · `removed`: no
 * (live) registration for the persisted id · `disabled` · `file-missing` / `identity-mismatch`:
 * `KnowledgePack.unavailableReason` · `not-served`: a serving-name collision loser
 * (`ServedLibrary.excluded`) · `not-searchable`: confirmed no full-text index · `tools-missing`
 * · `mode`: a whole-document / compare answer, which reads the document only and never queries
 * packs · `search-failed`: `/search` answered non-200 (a 404 is ambiguous — never persisted as a
 * capability) or the request failed · `read-failed`: a pack with hits yielded no readable
 * article — every fetch failed or 404'd, or (#429) every hit was refused by the route guard
 * because the served library and the search response disagree about this pack's name
 * · `timeout`: the pack's request was cut by the per-ask deadline mid-flight · `deadline`:
 * the pack was never started before the per-ask deadline · `server-restarted`: the request guard
 * discarded both attempts (`StaleServerError`) · `newer-format` (W-71, app-update wave T2.14):
 * `KnowledgePack.unavailableReason` `newer-format`, the archive is in a ZIM format newer than the
 * tools read.
 */
export type KnowledgePackOutcomeReason =
  | 'selection-limit'
  | 'removed'
  | 'disabled'
  | 'file-missing'
  | 'identity-mismatch'
  | 'not-served'
  | 'not-searchable'
  | 'tools-missing'
  | 'mode'
  | 'search-failed'
  | 'read-failed'
  | 'timeout'
  | 'deadline'
  | 'server-restarted'
  | 'newer-format'

/**
 * The per-ask outcome of one selected pack (#301 P4, findings M6/M7/M8; owner ruling §7:
 * persisted with the answer message as additive JSON — `messages.pack_outcomes_json`). Every
 * pack id the ask's resolved scope selected gets exactly one, classified BEFORE any eligibility
 * filter, so a missing tools bundle, an all-unavailable selection or an empty candidate list can
 * never erase them. `found` = candidates the pack produced; `admitted` = candidates that entered
 * the ranking after the round-robin admission (a pack with `found > 0 && admitted === 0` was
 * searched but budget-truncated). `reason` is null exactly when `status === 'searched'`. `title`
 * is the pack's title as known at ask time (null for an id with no registration row at all —
 * rendered as "a removed pack"). Legacy messages carry no outcomes (`Message.packOutcomes`
 * undefined) and the renderer says so explicitly rather than inventing one.
 */
export interface KnowledgePackOutcome {
  packId: string
  title: string | null
  status: KnowledgePackOutcomeStatus
  reason: KnowledgePackOutcomeReason | null
  found: number
  admitted: number
}

/**
 * Why one archive of a `packs:add` batch was not registered (#301 P5, finding L1, plan §9.19
 * (c)). NEVER free text — the manager's stderr and the path are on neither this DTO, the audit
 * nor the log (`log.warn` gets this code and a path-free class, `zimErrorClass` — #712; kiwix-manage
 * runs with its stderr ignored). `'path-unsupported'` (#340, owner
 * ruling 2026-09-06, option M) is set ONLY on win32 when the pinned kiwix-manage 3.8.1 ran and
 * refused (a `KiwixManageError` of `kind: 'exit'`) AND its command line still carried a non-ASCII
 * character (`nonAsciiArgv`, #787: no ASCII spelling of the archive existed from the app's own
 * library folder — a non-ASCII file name, or a non-ASCII folder outside the app's own) — never on
 * other platforms, and never for a spawn/verify/timeout failure. `'newer-format'` (W-71, app-update
 * wave T2.14): the header says a ZIM format newer than the tools read (a major above 6); refused
 * before kiwix-manage runs.
 */
export type KnowledgePackAddFailureReason =
  | 'not-a-zim'
  | 'tools-missing'
  | 'manager'
  | 'path-unsupported'
  | 'newer-format'
  | 'other'

/**
 * The result of `packs:add` (#301 P5, finding L1, plan §9.19 (c)) — replaces the old
 * `KnowledgePack[] | null` bridge shape, which could not distinguish "the user cancelled the
 * dialog" from "every chosen archive failed" and silently discarded the successes of a MIXED
 * batch. Invariants: `'cancelled'` ⇒ `added=[]`, `failed=0`, `failureReason=null` (the dialog
 * was dismissed or chose nothing); `'success'` ⇒ `added.length >= 1`, `failed=0`; `'partial'` ⇒
 * `added.length >= 1 AND failed >= 1` (a mixed batch — the archives that DID register are
 * returned, never discarded); `'failure'` ⇒ `added=[]`, `failed >= 1`. `failureReason` is the
 * code of the FIRST failure and is `null` only for `'cancelled'`.
 */
export interface KnowledgePackAddResult {
  outcome: 'cancelled' | 'success' | 'partial' | 'failure'
  added: KnowledgePack[]
  failed: number
  failureReason: KnowledgePackAddFailureReason | null
}

/**
 * `packs:status` result (#301 P3b, finding L7) — additive over the P3a `{ toolsInstalled }`
 * shape. `refreshing` is true while a reconciliation pass is running (session start or an
 * explicit `packs:refresh`); `revision` is the service's pack-set counter, so a caller can tell
 * a status read apart from a `packs:changed` event carrying the same fields.
 */
export interface KnowledgePackStatus {
  toolsInstalled: boolean
  refreshing: boolean
  revision: number
  /**
   * The packs left OUT of the served library because an earlier archive (the smaller UUID —
   * libkiwix's own first-wins rule, rag-design D-Z11) already owns their serving name (#340,
   * D-Z16). A served-library fact, not a pack-row fact: computed from the registry at every
   * reconciliation and mutation, and from the resolved set at every library build. Additive;
   * absent (an older main) or `null` (nothing computed yet this session) both read "not known".
   */
  excluded?: KnowledgePackCollision[] | null
}

/** One pack excluded from the served library because an earlier book already owns its name. */
export interface KnowledgePackCollision {
  packId: string
  /** The pack id that KEEPS the name. */
  collidesWith: string
}

/**
 * The payload of `EVENTS.knowledgePacksChanged` (`packs:changed`, #301 P3b, plan §9.17 (e)3) —
 * broadcast to every window when the registered pack set's effective state changes
 * (`reconcile-start`/`reconcile-end`) or a mutation lands (register/remove/enable, `'mutation'`).
 * A consumer ignores an event whose `epoch` is BELOW the last one it saw (an old session's late
 * announcement) and clears its state on lock (the App unmounts the screens then).
 */
export interface KnowledgePacksChangedEvent {
  /** The unlock epoch the producing operation captured; 0 when no admission seam exists (tests
   *  / a partial context) — never a real session's epoch, which starts above zero. */
  epoch: number
  revision: number
  refreshing: boolean
  reason: 'reconcile-start' | 'reconcile-end' | 'mutation'
}

/** A collection as surfaced over IPC (a `collections` row). */
export interface Collection {
  id: string
  /** Stable canonical name; the UI localizes built-ins by `type`, never the stored name. */
  name: string
  type: CollectionType
  description: string | null
  /** True for the seeded Library/Temporary built-ins (undeletable). */
  builtin: boolean
  /** Optional UI accent; null = neutral. */
  color: string | null
  createdAt: string
  updatedAt: string
  /** Project-level archive timestamp (null = active). A scope-target change, not a global exclusion. */
  archivedAt: string | null
}

/**
 * The composite chat scope the user composes (plan §0.1 D1): a UNION of whole
 * collections (Library / projects) and specific documents. Persisted per conversation in
 * `conversations.scope_v2_json`. An empty scope (both arrays empty) means the explicit
 * "All documents" choice (whole corpus, archived excluded unless `includeArchived`).
 */
export interface DocumentScope {
  /** Any mix of library id, project ids (and later smart-view ids). */
  collectionIds: string[]
  /** Specific documents added to the union. */
  documentIds: string[]
  /** Include `lifecycle='archived'` documents. Default false. */
  includeArchived?: boolean
  /**
   * Knowledge packs (ZIM wave): registered packs this chat also retrieves from, by
   * `knowledge_packs.id`. Absent/empty ⇒ packs OFF for this chat (opt-in per chat — a
   * pack adds query-time latency, so it is never silently included). Additive: rows
   * persisted before this field parse unchanged.
   */
  packIds?: string[]
  /**
   * Knowledge packs (#301 P4, finding M10, owner ruling D4): the user's EXPLICIT choice to
   * answer without the document corpus — "packs only". Additive and NEVER derived from an
   * empty selection: `{ collectionIds: [], documentIds: [] }` without this flag still means
   * the whole corpus (the legacy meaning), and `{ …, packIds: ['p'] }` without it means
   * "all documents AND pack p". Only the literal `true` is ever serialized (absent otherwise,
   * so pre-P4 rows and documents-on scopes serialize byte-identically). Persisted by BOTH
   * scope owners (`serializeDocumentScope` in chat.ts, `parseDocumentScope` in
   * collections.ts). Files attached to the chat stay in retrieval regardless — the flag drops
   * projects and hand-picked documents, never attachments (rag-design §17 D-Z12).
   */
  documentsOff?: true
}

/**
 * The resolved, internal retrieval filter (plan §10.2). Produced by `resolveScope` from a
 * conversation's stored `DocumentScope` + chat attachments, and threaded into the vector /
 * keyword search. A document is in scope when it is a member of any `collectionIds` entry
 * OR its id is in `documentIds` (a UNION — plan D1). Empty/null both ⇒ whole corpus.
 * Re-exported from `services/rag` for callers that import it alongside `retrieve`.
 */
export interface RetrievalScope {
  /** Explicit selected docs ∪ chat attachments after `resolveScope` merges them. */
  documentIds?: string[] | null
  /** Membership filter: collections whose members are in scope. */
  collectionIds?: string[] | null
  /** Include `lifecycle='archived'` documents. Default false. */
  includeArchived?: boolean
  /**
   * True iff the user hand-picked specific documents (set BEFORE attachments/expansion are
   * merged into `documentIds`). Gates the filename auto-scope skip (plan §10.1 rule 5 / N2).
   */
  hasExplicitDocSelection?: boolean
  /**
   * Knowledge packs (ZIM wave): pack ids whose archives the ZIM retrieval arm queries.
   * Consumed ONLY by that arm — `buildScopeFilter` ignores it (packs are not
   * `documents`-table sources), which keeps the SQL scope machinery untouched.
   */
  packIds?: string[] | null
  /**
   * Knowledge packs (#301 P4, finding M10): the EXPLICIT deny-all document scope — set by
   * `resolveScope` alone, and only when the stored scope carries `documentsOff` AND no file
   * is attached to the chat (attachments are unioned into `documentIds` instead, so a chat
   * with attachments resolves to "exactly the attachments", never to deny-all). Deliberately
   * a separate flag: `documentIds`/`collectionIds` null/empty keep their whole-corpus meaning
   * verbatim (ruling D4 rejected overloading them). Every consumer honours it: the one SQL
   * builder `buildScopeFilter` is fail-closed (`0`), the resident-vector fast path is guarded,
   * and `retrieve` skips the document arms before embedding the question.
   */
  noDocuments?: true
}

/**
 * Where an import should land (document-organization plan §11.3, Phase C). Resolved
 * renderer-side per entry point (Documents screen ⇒ Library; inside a project ⇒ that
 * project; chat attach/drop ⇒ that conversation), persisted into
 * `documents.pending_destination_json` at queue time (M1) and applied on indexing success.
 * A `conversation` destination links the doc to its chat via `conversation_documents`
 * (C3) and makes it a Temporary doc — NEVER a `scope_json` mutation (N5/H4).
 */
export type ImportDestination =
  | { kind: 'library' }
  | { kind: 'collection'; collectionId: string }
  | { kind: 'temporary' }
  | { kind: 'conversation'; conversationId: string }

/**
 * Options for `importDocuments(paths, options?)` (plan §11.3). Entirely optional and
 * backward-compatible: an old no-options caller defaults to Library, byte-for-byte.
 */
export interface ImportOptions {
  /** Destination for every file in this import. Default `{ kind: 'library' }`. */
  destination?: ImportDestination
  /**
   * Capture `source_relative_path` / `source_folder_label` display metadata for a folder
   * import (N12). Default true for a folder import, false otherwise; display-only.
   */
  preserveRelativePaths?: boolean
  /**
   * D1 (vuln-scan-2026-06-21) — picker capability token. A PICKER import passes the one-time
   * token from `pickDocuments`; main resolves it to the exact paths it returned from the OS
   * dialog and IGNORES the renderer-supplied `paths`, so a code-exec'd renderer cannot forge a
   * picker-origin import of an arbitrary file (confused deputy, threat #1). Absent ⇒ the
   * drag-drop seam: main can't mint a token for an OS drop, so it hardens the raw paths
   * (canonicalize + reject symlinks) and the residual is documented in security-model.md.
   */
  pickerToken?: string
}

/** Result of `pickDocuments` (D1): the selected paths (renderer display only) + a one-time
 *  capability token to pass back to `importDocuments`. Empty selection ⇒ empty token+paths. */
export interface PickDocumentsResult {
  token: string
  paths: string[]
}

// ---- Benchmark ----
/**
 * An honest effective read-throughput sample measured from a REAL multi-GB sequential
 * read during normal use (issue #108): the model-load window (file size over the first
 * ladder rung's spawn-to-healthy) or a completed checksum pass (bytes hashed over
 * elapsed). Unlike the page-cache-served `driveReadMbps` probe leg (F-35, retired from
 * display), this is the throughput the user actually felt. `checksum` samples can
 * under-report on fast media (the hash is CPU-bound there), so a `model_load` sample
 * always replaces a `checksum` one, never vice versa (services/read-speed.ts).
 */
export interface EffectiveReadSample {
  /** MB/s (MB = 1e6 bytes), one decimal. */
  mbps: number
  bytes: number
  ms: number
  source: 'model_load' | 'checksum'
  /** Id of the model whose file produced the sample, or null when unknown. */
  modelId: string | null
  /** ISO-8601 timestamp of the observation. */
  at: string
}

/**
 * The conditions a benchmark's speed sample was measured under (`BenchmarkResult.speedIdentity`,
 * issue #322). `memoryClass` / `deviceName` are the NEXT start's class and budget device at
 * benchmark time (`GpuBenchmarkInput`); `contextTokens` is the running model's launched window
 * (`ModelRuntime.contextWindow`), `backend` the rung the ladder landed on — each null when the
 * runtime could not say.
 */
export interface SpeedSampleIdentity {
  memoryClass: MemoryClass
  deviceName: string | null
  contextTokens: number | null
  backend: 'gpu' | 'cpu' | 'mock' | null
}

export interface BenchmarkResult {
  os: string
  arch: string
  cpuModel: string
  cpuCores: number
  ramGb: number
  gpu: string | null
  /**
   * Total memory in MiB of the SAME device `gpu` names — the BUDGET device `nextStartMemory`
   * (services/performance.ts) selected from the `--list-devices` probe at benchmark time: the
   * largest usable card by the `shared/gpu-rules.ts` rule (PR #308 audit decision 9, unified
   * with the PR #303 audit M8.2 pairing at the merge of the two). null with no usable device,
   * or with the GPU switched off / auto-disabled (the next start runs from RAM). A result
   * persisted by the old `devices[0]` rule may name an integrated device's SHARED figure —
   * readers rate every recorded figure with `isUsefulDevice` and never call that "VRAM".
   * Optional: absent on results persisted before the field existed; the snapshot folds this
   * machine's eligible probe in for the current machine, and the screen says "Not recorded"
   * for another machine's. Graphics memory decides what runs accelerated, so it gets its own
   * tile beside RAM.
   */
  gpuVramMb?: number | null
  /**
   * The 8 MB probe's read-back leg — page-cache-served (F-35), ~100× inflated on slow
   * media, so it is NOT displayed and never gates a warning; kept for continuity with
   * old persisted results and the probe's own diagnostics. `effectiveRead` is the
   * honest read figure.
   */
  driveReadMbps: number | null
  driveWriteMbps: number | null
  /**
   * Decode speed in tokens/sec. Since #291 the runtime's own `timings.predicted_per_second`
   * (decode only, prefill excluded, tokens not chunks) whenever the stream carried it; see
   * `speedBasis` for which it was. null when nothing was measured.
   */
  tokensPerSecond: number | null
  /**
   * HOW `tokensPerSecond` was measured (#291): `basis: 'timings'` = the runtime's decode timings
   * over `tokens` generated tokens; `basis: 'chunks'` = the wall-clock chunk-count fallback (a
   * runtime that sent no timings — the mock) over `tokens` streamed chunks, approximate and
   * prefill-inclusive. Optional: ABSENT on results persisted before the field existed, which
   * were all chunk-based — readers render an absent basis as approximate. null when nothing
   * was measured. No migration.
   */
  speedBasis?: { basis: 'timings' | 'chunks'; tokens: number } | null
  /**
   * WHAT `tokensPerSecond` was measured UNDER (issue #322): the NEXT-start memory class at
   * benchmark time, the budget device's name (null with no card for that start), the context
   * window the running model was launched with, and the backend the ladder landed on. The
   * picker's §6.5 step-down (`speedSignalFor`) consumes the sample only while the class and the
   * device still match the next start — a GPU toggled off since, or a card swap, makes the crawl
   * no evidence about the coming start; the context and backend are recorded, not matched.
   * Optional: ABSENT on results persisted before the field existed — a legacy sample keeps
   * steering as before. null when nothing was measured. No migration.
   */
  speedIdentity?: SpeedSampleIdentity | null
  /**
   * Id of the model the tokens/sec probe streamed through — the CURRENTLY LOADED model at
   * benchmark time, which is often NOT `recommendedModelId` (issue #52). null when nothing
   * was measured; absent on results persisted before this field existed, so readers treat
   * missing as null.
   */
  measuredModelId?: string | null
  /**
   * Latest honest effective-read sample as of benchmark time (issue #108), carried
   * forward from the previous result when this session has none yet, and updated in
   * place by the IPC layer as new loads/hashes are observed. Optional: absent on
   * results persisted before this field existed; null when nothing has been measured
   * yet (a fresh install has no load window) — readers treat both as "not measured".
   */
  effectiveRead?: EffectiveReadSample | null
  profile: HardwareProfile
  recommendedModelId: string | null
  warnings: string[]
  ranAt: string
}

/** Most machines the drive keeps a benchmark result for (`AppSettings.benchmarkHistory`). */
export const MAX_BENCHMARK_HISTORY = 8

/**
 * The step the running benchmark is on (`EVENTS.benchmarkProgress`): the Performance screen
 * shows the steps as they complete instead of one opaque "Running…" button. 'speed' is
 * skipped entirely (no event) when no runtime is up. Addressed to the window that invoked
 * `benchmark:run`, so a run started anywhere else (first-run, moved-drive, another window)
 * produces none — the screen shows one background line for those rather than a list it could
 * never advance (#438).
 */
export type BenchmarkProgressStep = 'system' | 'drive' | 'speed' | 'done'

/**
 * How fast the last FINISHED chat answer of this session was (the #290 `chat:speed`
 * payload plus the model it ran on and when). Session-only, never persisted — the same
 * decision #290 made for the per-answer line; the Performance screen shows it as an
 * "observed" figure beside the benchmark probe.
 */
export interface ObservedAnswerSpeed {
  tokensPerSecond: number
  ttftMs: number
  tokens: number
  modelId: string | null
  /** ISO-8601 timestamp of the answer. */
  at: string
}

/**
 * Where one model's start actually put it (benchmark.md "Your model"), parsed from
 * llama.cpp's load log by `runtime/placement.ts`: the layer split (`offloaded X/Y layers to
 * GPU`), the per-device model buffers, the context-cache buffers, and on Apple Silicon the
 * memory Metal lets the GPU take. Every figure is null when its line was not printed (a log
 * below verbosity 4 prints none; a forced-CPU start does print the offload line, as `N/N`, #671).
 * MiB throughout, as the log prints them.
 */
export interface ModelPlacement {
  modelId: string
  /** The `--ctx-size` the server was launched with: the context the cache figures are for. */
  contextTokens: number
  backend: 'gpu' | 'cpu'
  gpuLayers: number | null
  totalLayers: number | null
  /** Weights resident on GPU devices (every "model buffer size" line of a GPU device summed). */
  gpuModelMb: number | null
  /**
   * Weights on the CPU side: the CPU and CPU_Mapped buffers PLUS the GPU backends' pinned
   * host buffers (`Vulkan_Host`, `CUDA_Host`), which are host memory, not card memory
   * (`isCpuDevice` in `runtime/placement.ts`).
   */
  cpuModelMb: number | null
  /** Context cache on GPU devices, MiB summed. */
  gpuKvMb: number | null
  /** Context cache on the CPU side, `*_Host` buffers included (the partial-offload spill). */
  cpuKvMb: number | null
  /** Metal's `recommendedMaxWorkingSetSize` in MB when printed: the unified-memory budget. */
  metalMaxWorkingSetMb: number | null
  /**
   * Free memory on the FIRST GPU device of the `device_info` block when the server started
   * ("N MiB free"), or null when not printed. Explains a partial offload on a card that would
   * hold the model when empty: `--fit` places layers into what was FREE at that moment, minus
   * its 1 GiB safety margin. Optional: absent on records persisted before the field existed.
   * On a multi-device box the figure is attributed to the SELECTED device through `devices`
   * instead (`attributedGpuFigures`, PR #303 audit DR2).
   */
  gpuFreeAtStartMb?: number | null
  /**
   * The working (compute) buffers the runtime reserved on GPU devices beside the weights and
   * the cache (`sched_reserve: <device> compute buffer size`), MiB summed over every GPU
   * device; null when not printed. Part of why a fit can leave layers off a card that would
   * hold the weights. Optional: absent on records persisted before the field existed. See
   * `devices` for the per-device figure. Counted once per llama_context (a speculative start
   * has two, and re-reserves the draft one — `runtime/placement.ts`, #329).
   */
  gpuComputeMb?: number | null
  /**
   * The RECURRENT-state cache a hybrid (Gated-DeltaNet) model allocates beside the KV cache
   * (`llama_memory_recurrent: <device> RS buffer size`), MiB summed over the GPU devices; null
   * when the model printed no RS line (a dense transformer has none). Allocated PER SEQUENCE,
   * so `-np 4` pays it four times where the KV cache is merely sliced — which is why it is not
   * folded into `gpuKvMb`. Optional: absent on records persisted before #329, whose `gpuKvMb`
   * is therefore KV-only.
   */
  gpuRsMb?: number | null
  /** The same recurrent state on the CPU side (`CPU RS buffer size`), MiB summed; see `gpuRsMb`. */
  cpuRsMb?: number | null
  /**
   * Every GPU row of the log's `device_info` block with the compute buffer reserved on it
   * (`runtime/placement.ts`; PR #303 audit DR2). The join between the log and the probe: the
   * verdict takes `freeAtStartMb`/`workingMb` from the row whose `name` is the selected
   * device's, so a dGPU's spill is never explained with the iGPU's free memory. Optional:
   * absent on records persisted before the rows existed (a lone device then attributes as it
   * always did, from the two summary fields above).
   */
  devices?: PlacementDevice[]
  /** The machine the start ran on (`machineKey`), so a travelling drive never shows another computer's placement. */
  machineKey: string | null
  at: string
}

/** One GPU device as the load log's `device_info` block listed it (`ModelPlacement.devices`). */
export interface PlacementDevice {
  /** ggml's device label (`Vulkan0`, `CUDA1`) — the name the buffer lines use. */
  label: string
  /** The driver's device name, as `--list-devices` prints it too (the join key to the probe). */
  name: string
  totalMb: number | null
  /** Free MiB on this device when the server started. */
  freeMb: number | null
  /** Working (compute) buffers reserved on THIS device, MiB; null when none was printed for its label. */
  computeMb: number | null
}

/**
 * How this computer's memory is organised for a model (benchmark.md "Your model"):
 * 'discrete' = a usable graphics card with its own memory (the budget is VRAM),
 * 'unified' = Apple Silicon, one pool shared by CPU and GPU (the budget is what Metal lets
 * the GPU take), 'cpu' = no usable graphics card (the budget is RAM). Not whether a start uses
 * the GPU: forced onto the processor, Apple Silicon stays 'unified' (`nextStartUsesGpu`, #746).
 */
export type MemoryClass = 'discrete' | 'unified' | 'cpu'

/** The one-word outcome of the fit question, always paired with the numbers behind it. */
export type PlacementKind = 'gpu' | 'partial' | 'cpu' | 'too_large' | 'unknown'

export interface PlacementVerdict {
  kind: PlacementKind
  /** What the model takes (observed: weights + context cache; estimated: the weights only), MiB. */
  needMb: number | null
  /** True before the model's first start on this machine: the figure is the file size, not a measurement. */
  estimated: boolean
  /** The memory the verdict was measured against (VRAM, the Metal budget, or RAM), MiB. */
  budgetMb: number | null
  /** Free memory on the card when the model started (observed only), MiB; null when unknown. */
  freeAtStartMb: number | null
  /** Working buffers the runtime reserved on the GPU (observed only), MiB; null when unknown. */
  workingMb: number | null
  /** Bytes that landed (or would land) outside the budget, MiB: the RAM spill of a partial offload. */
  spillMb: number | null
  gpuLayers: number | null
  totalLayers: number | null
}

/**
 * #933: what the checksum cache already knows about a model's files, read without hashing (`knownFileVerdict`):
 * `damaged` = a cached digest differs from the manifest's (a check found the file damaged); `unverified` = the
 * manifest has no checksum on record (a placeholder hash) outside developer leniency; `ok` = neither (verified, or
 * not checked yet). Both non-`ok` answers are refused at every start.
 */
export type ModelFileVerdict = 'ok' | 'damaged' | 'unverified'

/**
 * One model the app can hold in memory (benchmark.md "Models on this computer"): what it is,
 * whether its files are on this drive, where it runs under the CURRENT configuration, and
 * whether it is resident right now.
 */
export interface ResidentModelRow {
  role: 'chat' | 'translation' | 'vision' | 'embeddings' | 'reranker' | 'transcriber'
  /**
   * The model id for the role, or null when there is none: chat names the active model (null when
   * none is selected); every other role names the catalog's model for it (the one the app composes,
   * `pickManifestForRole`; for images the pick among the vision models on the drive, else the
   * catalog's), whether or not its files are on this drive (`onDrive` says which, #914).
   */
  modelId: string | null
  /**
   * GiB (the manifest's decimal figure converted), or null when unknown (no manifest: e.g. an
   * active model outside the catalog).
   */
  sizeOnDiskGb: number | null
  /**
   * #914: every file of the row's model is on this drive (`manifestFilesPresent`: presence only,
   * no hash). False for a catalog model that is not downloaded, and for a row with no manifest
   * (no model, or an active model outside the catalog). Unless the row is `loaded` (loaded beats
   * `onDrive`, #914 code review: a weight deleted while the runtime holds it open), the screen
   * shows "not installed" instead of "not loaded", and `totals.ramAllMb` leaves the row out.
   */
  onDrive: boolean
  /**
   * #933: what the checksum cache knows about the row's files (`ModelFileVerdict`; cache only, never a hash). `'ok'`
   * for a row that is not on this drive. Unless the row is `loaded` (loaded beats it, as for `onDrive`), a `damaged`
   * or `unverified` row says so instead of "not loaded", and `totals.ramAllMb` and the graphics-card lines leave it
   * out: every start refuses it.
   */
  fileCheck: ModelFileVerdict
  /**
   * 'gpu' = would auto-fit onto the graphics card as things stand: chat and translation on a
   * machine with a usable card, GPU acceleration not switched off or auto-disabled, and no
   * observation saying otherwise (PR #303 audit DR1 — the memory class alone used to decide);
   * document search's reranker when its own headroom gate proves room beside the committed chat
   * model (Wave 8 ruling (a), `rag/device-posture.ts`). 'cpu' = runs on the processor: pinned by
   * design (images, voice), because the reranker's headroom gate could not prove room for it (or
   * a chat-model start/translation occupant made headroom unprovable for that moment), or
   * because the configuration forces it (`gpuMode: 'off'`, `gpuAutoDisabled`, the translation
   * sidecar's `--device none` posture), or because the matching observed start landed there.
   */
  device: 'gpu' | 'cpu'
  /** Resident right now. */
  loaded: boolean
  /** 'session' = stays until stopped/lock; 'idle' = unloads after an idle window; 'per-use' = runs only while working (whisper CLI). */
  lifetime: 'session' | 'idle' | 'per-use'
  /** The translation sidecar's observed layer split when live (null otherwise / for other roles). */
  gpuLayers: number | null
  totalLayers: number | null
}

/**
 * The LIVE chat recommendation for the NEXT start (benchmark.md "Recommendation"; PR #308 audit
 * decision 8): what the Models screen stars right now, computed from the persisted probe, the GPU
 * flags, this machine's RAM and the persisted speed signal — never a figure saved at check time.
 */
export interface LiveRecommendation {
  /** The ★ model id (`recommendChatModelId`), or null when nothing in the catalog matches. */
  modelId: string | null
  /** The memory the pick was judged against: the card's budget (`discrete`), the unified pool, or RAM. */
  basis: MemoryClass
}

/**
 * What the moved-drive check did for THIS unlock session (`benchmark:moved-drive-notice`,
 * §5 item 22 (a), owner decision 2026-09-08). The check runs after every unlock and used to be
 * entirely silent; Home now reports it, and the two cases are DIFFERENT facts that must not
 * share a message:
 *
 * - `restored` — this computer had a stored result and it was put back as the headline. **Nothing
 *   was measured just now**, so what Performance shows was measured on `ranAt`, which may be
 *   long ago. A check is worth offering.
 * - `measuring` — this computer had no stored result, so a measurement is owed and runs in the
 *   background (behind the model auto-start). A check must NOT be offered: one is already under
 *   way, and asking for a second would be wrong.
 * - `owed` — that background measurement will not happen this session after all: it was skipped
 *   (the model was busy, the workspace locked, the app is quitting) or it failed. The honest
 *   message is that this computer has not been checked, with the check offered.
 *
 * Null when there is nothing to say: a same-machine launch, a first run on a fresh workspace
 * (not a moved drive), or a completed measurement. Session-scoped: a lock/unlock retires it.
 */
export type MovedDriveNotice =
  | { kind: 'restored'; /** ISO-8601 `ranAt` of the restored result. */ ranAt: string }
  | { kind: 'measuring' }
  | { kind: 'owed' }

/**
 * Everything the Performance screen renders, in one read (`performance:get`).
 * `current` is `settings.lastBenchmark`; `otherMachines` is the history minus the current
 * machine's entry; the `observed` figures come from real use (a finished chat answer, a
 * model start, a full file check), not from the probe.
 */
export interface PerformanceSnapshot {
  current: BenchmarkResult | null
  /**
   * The live recommendation, through the SAME inputs the `listModels` ★ uses
   * (`liveChatRecommendation` in registerModelIpc.ts), so the verdict sentence and the
   * "Start … and measure" target can never disagree with the Models screen. `current.recommendedModelId`
   * stays what it was at the time of the check (historical). Null when the app has no catalog.
   */
  recommendation: LiveRecommendation | null
  /** True when `current` was measured on the computer the app is running on right now. */
  currentMachine: boolean
  otherMachines: BenchmarkResult[]
  /**
   * The BUDGET device for the next start, from this machine's ELIGIBLE probe (`settings.gpuProbe`
   * when it is stamped with this machine's key or unstamped — never a probe stamped with another
   * machine's; `eligibleGpuProbe` in `shared/gpu-rules.ts`, then `nextStartMemoryFor` in
   * services/performance.ts): the largest usable card, the same device `BenchmarkResult.gpu`,
   * the placement budget and the Models ★ go by (PR #308 audit decision 9 merged with PR #303
   * audit M8). `useful` is the shared `isUsefulDevice` verdict on it (true for a discrete card
   * by construction; the Metal pool device on unified memory is rated by the same predicate).
   * `name` and `totalMb` always describe the SAME device. Null with no eligible probe, no
   * usable device (an integrated-only machine, or a discrete card under the gate — the tile then
   * names `graphicsDevice` below), or the GPU switched off / auto-disabled (the tile names the
   * cause). The screen never falls back to the raw settings probe.
   */
  currentGpu: { name: string; totalMb: number; useful: boolean } | null
  /**
   * The device the graphics tile NAMES — `displayDevice` in `shared/gpu-rules.ts` over the same
   * eligible probe: the budget device when there is one (then equal to `currentGpu`), else the
   * LARGEST card that does not look integrated even when it is under the usable gate (the common
   * 6 GB laptop card the Vulkan backend reports at 5,9xx MiB, #321), else the integrated device.
   * `useful` is the shared verdict on it, so the tile can show the real card and its memory and
   * still rate it "Small" / "Integrated" — whether the card is USED is `currentGpu`'s (and the
   * budget's) question, never this field's (owner decision 2026-09-07). Null with no eligible
   * probe, no device in it, or the GPU switched off / auto-disabled — the same cases as
   * `currentGpu`, so the tile's "acceleration is off" copy stands.
   */
  graphicsDevice: { name: string; totalMb: number; useful: boolean } | null
  /**
   * True while the benchmark occupancy span is held on this machine — a run THIS window
   * started or any other (first-run, moved-drive, another window). Assigned verbatim by the
   * screen on every read; the terminal performance:changed push after persistence + release
   * is what turns it off (the progress done step precedes both).
   */
  running: boolean
  /** The active model against this computer's memory (benchmark.md "Your model"). */
  placement: {
    memoryClass: MemoryClass
    ramMb: number | null
    vramMb: number | null
    /**
     * The active model, or null when none is selected. `sizeOnDiskGb` is the manifest's
     * decimal figure converted to GiB (1024³), the unit every other figure on the screen uses
     * (RAM, VRAM, the observed buffers), so the row never shows two sizes for one thing; null
     * for a model outside the catalog, whose size the app does not know (#914: it used to be 0,
     * shown as "0.0 GB"). `onDrive` (#914 code review): its files are on this drive
     * (`manifestFilesPresent`) or it is resident right now (loaded beats `onDrive`, as on the
     * rows). False → "Your model" claims no size on disk and no fit: the line leaves the size out,
     * no verdict is stated, and the pill says "not installed". `fileCheck` (#933): its row's
     * `fileCheck`, or `'ok'` while it is resident (loaded beats it); absent reads as `'ok'`. Not
     * `'ok'` → "Your model" claims no fit either, and the pill says what its row says.
     */
    model: {
      id: string
      sizeOnDiskGb: number | null
      onDrive: boolean
      fileCheck?: ModelFileVerdict
      contextTokens: number
    } | null
    /**
     * The context the LIVE recommended model (`recommendation.modelId`, PR #308 decision 8) would
     * launch with, resolved main-side by the SAME `launchContextTokens` the start path uses; null
     * when nothing is recommended. The screen used to recompute it with `??` over the catalog
     * entry, which showed a "0-token context" for a manifest whose `recommended_context_tokens`
     * is missing or 0 while the launch path (`||`) actually starts on `settings.contextTokens`
     * — PR #303 audit M5 residual.
     */
    recommendedContextTokens: number | null
    observed: ModelPlacement | null
    /**
     * A stored/latched placement that is real but does NOT describe the current configuration
     * (PR #303 audit, measured-evidence rule): its `contextTokens` differ from the context the
     * model would launch with now, or it was measured on the GPU while the configuration
     * forces the processor. The record is kept in settings, `observed` is null (the row falls
     * back to the weights-only ESTIMATE, which is what the current settings would actually
     * do), and this says what the earlier measurement was so the copy can be honest about it.
     * Null when the observation matches the configuration, or when there is none.
     */
    observedMismatch: { contextTokens: number; backend: 'gpu' | 'cpu'; at: string } | null
    verdict: PlacementVerdict
    /**
     * Every model the app can hold, chat first (benchmark.md "Models on this computer"), each
     * marked with whether its files are on this drive (`ResidentModelRow.onDrive`, #914).
     */
    models: ResidentModelRow[]
    totals: {
      /**
       * What everything loadable at once would take from the PROCESSOR's memory, MiB
       * (`loadedAtOnceMb` in `services/performance.ts`; PR #303 audit DR5, owner ruling; Wave 8
       * ruling (d)): on the `cpu` class every row's size; on `discrete` the rows that run on the
       * processor plus the active model's OBSERVED partial-offload spill, the live translation
       * sidecar's spill (size × the share of layers off the card — a not-live or all-on-card
       * translation contributes 0), and a `'gpu'`-posture reranker row (contributes 0: its own
       * headroom gate only resolves `'gpu'` when the whole placement fits, and no partial-offload
       * split is tracked for it); on `unified` the full sum (one pool — the copy says "memory",
       * not "RAM", and the pill compares against the unified budget). On every class only the
       * rows on this drive count (`onDrive`, #914): a row named from the catalog whose files are
       * not here adds nothing, and nor does one whose files a check found damaged or that has no
       * checksum on record (`fileCheck`, #933), unless it is loaded (its memory is in use). null
       * only when no counted row has a size (nothing installed, or nothing installed will start). 0 means every
       * counted row runs on the card (an estimated chat spill is not counted); a small value is an
       * observed small spill. The screen leaves the line out while it would read 0.0 GB.
       */
      ramAllMb: number | null
      /**
       * At least two of {chat, translation, reranker} are resident on the card right now, so
       * whichever loaded last got the leftovers (#476 added the reranker to what was originally
       * a chat/translation-only pair — the name stays `bothOnCard`, the count is now over three
       * candidates): chat needs its observed start actually on the GPU with at least one layer
       * offloaded (or no observation under a GPU-eligible configuration); translation needs the
       * sidecar live with layers on the card; the reranker needs its posture 'gpu' AND actually
       * loaded (no offload split is tracked for it, so residency is the whole check). Never
       * counts a row that says 'cpu'.
       */
      bothOnCard: boolean
      /**
       * #495 follow-up: chat AND translation SPECIFICALLY — never
       * the reranker. `perf.models.cardBoth`'s copy names one pair ("Both are on the card right
       * now. Whichever started second got what was left..."), so the chat/translation summary
       * line must append that sentence only when THIS pair is the one sharing the card, not
       * whenever `bothOnCard`'s now-three-way count crosses two (a chat+reranker or
       * translation+reranker pair would otherwise read as if the absent third model were on the
       * card too). The warning badge is unaffected — it stays keyed off `bothOnCard` on both
       * summary lines, since any two-or-more-of-three contention is still worth flagging.
       */
      chatAndTranslationOnCard: boolean
    }
  }
  observed: {
    lastAnswer: ObservedAnswerSpeed | null
    lastModelLoad: EffectiveReadSample | null
    lastChecksum: EffectiveReadSample | null
  }
}

// ---- Audit log (architecture.md "Audit log") ----
/**
 * What the app records to the `runtime_events` audit log — FOR THE USER, local only
 * (spec §7.11): the log lives in the workspace DB (encrypted at rest on encrypted
 * workspaces) and is never uploaded anywhere. Privacy rule (hard): events carry ids,
 * model ids, and counts — NEVER chat content, document text, passwords, OR user-chosen
 * names. Document titles/filenames and conversation/project names are CONTENT (S1,
 * full-audit-2026-06-30): a documentId, not its title, goes on record.
 */
/**
 * One installed skill over the IPC surface (skills plan §16) — a decoded `skills` row projected
 * for the renderer. NEW shared contract in S4; S5 (Settings list), S6 (composer picker) and S8
 * (selector) all consume it. STRUCTURAL fields only — `description`/`permissionSummary` come from
 * the skill's own (clamped) manifest, never from injected body text.
 */
export interface SkillInfo {
  /** Deterministic natural key `"<source>:<id>"` (the `skills` PK). */
  installId: string
  /** Declared skill id (kebab; non-unique across sources — DS12). */
  id: string
  title: string
  description: string
  /**
   * Optional per-locale DISPLAY overrides for `title`/`description` (additive; keyed by a short locale
   * tag e.g. 'de'). The renderer shows the running UI language's entry, falling back to
   * `title`/`description`. Display only — never the prompt/body language (D-L6).
   */
  localized?: Record<string, { title?: string; description?: string }>
  version: string
  kind: SkillKind
  author: string
  language: string
  /** Source folder = assigned trust ('app' read-only | 'user' read-write). */
  source: SkillTrustedLevel
  trustedLevel: SkillTrustedLevel
  enabled: boolean
  /** DS7: a view-imported user skill carries a persistent "review what it can do" warning
   *  (warningAck=false) until acknowledged. App skills are pre-acknowledged. */
  warningAck: boolean
  /** True once the on-disk folder has vanished (mark-unavailable; the row is kept). */
  unavailable: boolean
  /**
   * W-65 (app-update wave, T2.14 fix round 2, review R2-3): set on an `unavailable` row whose folder is still there
   * but now holds a skill made for a newer version, so the Skills tab shows "Needs newer app" (copy deck X03) instead
   * of "Files missing". Derived by the last reconcile, never stored; absent otherwise.
   */
  unavailableReason?: SkillUnavailableReason
  /**
   * True when the skill declares a `compatibility.minAppVersion` NEWER than this app (§6.5): it is
   * listed but cannot be enabled/suggested/run until the app is updated. Optional/additive.
   */
  incompatible?: boolean
  /** The declared `compatibility.minAppVersion`, when present — shown alongside `incompatible`. */
  minAppVersion?: string | null
  /** Effective (already clamped) permissions (DS6). */
  permissions: SkillPermissions
  /** The calm human permission summary (structural; §9.2/§15). */
  permissionSummary: string
  /** True when another installed skill declares the same `id` (DS12 coexist-and-warn). */
  duplicateId: boolean
  /**
   * True when the skill RESERVES Tier-2 tools (a non-empty `allowedTools`). In v1 the tools do
   * not execute (the list is ignored with a note, §6.5), but the flag lets the detail view show
   * the honest "adds guidance only; tools arrive with Tier-2" note for a tool-reserved
   * instruction skill (the bank-statement stub — skills plan §13/§22-D1). Optional/additive.
   */
  reservesTools?: boolean
  installedAt: string
  updatedAt: string
}

/** Result of `pickSkillPackage` (#240, the `PickDocumentsResult` precedent): the chosen path
 *  (renderer display only) + a one-time capability token that `previewSkillPackage` reads
 *  through and `importSkill` spends. Cancelled ⇒ null. */
export interface SkillPickResult {
  token: string
  path: string
}

/**
 * The result of validating an import source (a `.skill.zip` or a folder) FULLY in a transient
 * staging dir BEFORE the user confirms (OQ-2, lean-yes; skills plan §16). NOTHING is persisted to
 * produce this. On `ok: false`, `errors` carries friendly, STRUCTURAL-ONLY reasons (§22-M1: never
 * the attacker's member paths or content). NEW shared contract in S4; S5's import drawer renders it.
 */
export interface SkillPreview {
  ok: boolean
  /** 'zip' (a `.skill.zip`) or 'folder' (a picked directory). */
  sourceKind: 'zip' | 'folder'
  // ---- manifest summary (present only when ok) ----
  id?: string
  title?: string
  description?: string
  version?: string
  kind?: SkillKind
  author?: string
  permissions?: SkillPermissions
  /** The calm human permission summary (always present — the ceiling default when not ok). */
  permissionSummary: string
  // ---- lifecycle flags (present when ok) ----
  /** A user skill with this `id` is already installed (replace/upgrade/downgrade applies). */
  collision?: boolean
  /** Trust of the colliding installed skill, if any (an app skill shares this id). */
  collisionWith?: SkillTrustedLevel | null
  /** The currently-installed user-skill version for this id, if any. */
  installedVersion?: string | null
  /** Offered version is higher than the installed one. */
  isUpgrade?: boolean
  /** Offered version equals the installed one (a refresh/replace). */
  isReplace?: boolean
  /** Offered version is lower than the installed one. */
  isDowngrade?: boolean
  /** A downgrade the importer will REFUSE because developer mode is off (DS15). */
  downgradeBlocked?: boolean
  /** Friendly, structural-only validation problems (empty when ok). */
  errors: string[]
  /**
   * Stable, content-free reason CODES paralleling `errors` (e.g. 'pathTraversal' | 'tooLarge' |
   * 'invalidManifest'), which the renderer maps to localized copy so a German user never sees the
   * English structural string. Same length/order as `errors`; an unrecognized message → 'unknown'.
   */
  errorCodes?: string[]
  /** Non-fatal advisories (permission clamps, ignored fields) — fixed structural English. */
  notes: string[]
  /**
   * Stable, content-free note CODES + app-fixed params paralleling `notes` (SKA-35 — the
   * `errorCodes` precedent applied to advisories), which the renderer maps to localized copy so a
   * German user never sees the English structural string. Params only ever carry app-chosen
   * values (a fixed frontmatter field name, a cap) — never skill content. Same length/order as
   * `notes`; an entry the renderer doesn't know falls back to the structural message.
   */
  noteCodes?: SkillNoteRef[]
}

/**
 * Structural summary of the last skills disk-reconcile (SKA-32, skills audit 2026-07-03, U7).
 * Counts + fixed reason codes ONLY — never folder names or package content (§22-M1). Drives the
 * Settings → Skills "N skill folders could not be read" notice.
 */
/** W-65 (T2.14 fix round 2): why an unavailable skill row is unavailable, when more than "its folder is gone" is known.
 *  `needsNewerApp`: its folder now holds a skill made for a newer version (the discovery code of the same name). */
export type SkillUnavailableReason = 'needsNewerApp'

export interface SkillReconcileStatus {
  errorCount: number
  errorCodes: string[]
  /** W-65 (app-update wave, T2.14): skill folders made for a newer version, counted apart from `errorCount` (their own
   *  "made for a newer version" line, copy deck C06/C07). Absent when there are none. */
  needsNewerAppCount?: number
}

/**
 * A deterministic skill suggestion for the composer picker (skills plan §10.2 #2/DS14, S8). An
 * OFFER, never auto-applied: the picker pins it on top and the user taps to accept. STRUCTURAL only
 * (id + title) — never the matched keyword, the question, or any document text (§22-M1). Produced by
 * `suggestSkills(conversationId, question?)`; v1 returns at most one (the array keeps it future-proof).
 */
export interface SkillSuggestion {
  installId: string
  title: string
}

/**
 * A per-ANSWER skill offer (issue #80, wave R80) — the actionable sibling of the composer-picker
 * `SkillSuggestion`, attached to an assistant `Message` whose engine could not serve the asked
 * shape (the #54 aggregation class / a low-confidence router fallback). Same posture as the
 * picker offer: an OFFER, never auto-applied — the renderer shows a one-click "run the {title}
 * analysis" action and the CLICK is the consent (S13b/D4; the turn re-runs via the regenerate
 * path with the skill explicitly set). STRUCTURAL only (id + title + provenance) — never the
 * question, the matched trigger, or any document text (§22-M1). `source` is the provenance
 * marker: `'deterministic'` = the #54-class rule produced it (no model involved);
 * `'classifier'` = the bounded single-shot grammar-constrained classification picked it
 * (STR-1 §5.2). When both sources would offer the same skill, deterministic wins (dedupe).
 */
export interface SkillOffer extends SkillSuggestion {
  source: 'deterministic' | 'classifier'
}

// ---- Tier-2 skill tools (skills plan §12 — DESIGNED here in S10; the bank-statement tools land
// in S11). A tool is an APP-AUTHORED, typed, app-orchestrated capability a skill may *declare* (via
// `allowedTools`) but can never register or alter (§4/DS8). The model never executes a tool: the
// app validates input → runs → validates output → the model only *explains* the structured result
// (DS4/§2 — no model-native `tool_calls`). These types are net-new in S10 and additive to the S2
// type spine (flagged in the S10 handoff). ----

/**
 * A tiny subset of JSON Schema (draft-07-ish) — enough to express AND validate a tool's I/O
 * contract (skills plan §12.1). Hand-rolled rather than pulling a validator dependency (CLAUDE.md
 * §0: no new native deps, offline). The gate validates input against `inputSchema` BEFORE `run`
 * and output against `outputSchema` AFTER it.
 */
export interface JsonSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null'
  properties?: Record<string, JsonSchema>
  required?: string[]
  /** When `false`, properties not named in `properties` are rejected (the posture we ship). */
  additionalProperties?: boolean
  items?: JsonSchema
  enum?: unknown[]
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  minItems?: number
  maxItems?: number
  /** Standard JSON-Schema "contains" semantics (anchor with `^…$` for a full match). */
  pattern?: string
  description?: string
}

/**
 * Enumerated capability tokens a tool may require (skills plan §12.2). There is DELIBERATELY no
 * `read_arbitrary_fs`, `network`, or `raw_sql` token — those capabilities are unreachable by
 * construction (the `SkillToolContext` carries no such handle), not merely undeclared (§14). A
 * token implying a WRITE/EXPORT/destructive action forces a user-confirmation gate
 * (`toolRequiresConfirmation`); `read-selected-docs` is read-only and runs without a per-call prompt.
 */
export type ToolPermission = 'read-selected-docs' | 'write-generated-doc' | 'export-file'

/**
 * The structured result of a tool run (skills plan §12.1). On success the `output` has ALREADY been
 * validated against the tool's `outputSchema` by the gate — no half-trusted shape reaches the model.
 * On failure the `error` is FRIENDLY and content-free (the technical reason goes to the local log
 * only — §12.2); a failed run never persists a partial result.
 */
export type ToolResult =
  | { ok: true; output: unknown; resultRef?: string }
  | { ok: false; error: string }

/**
 * The ids/counts-only audit sink handed to a tool (skills plan §12.1/§22-M1). Narrower than the
 * app's `AuditRecorder` — there is no free-text message argument, so a tool (or the gate) can only
 * ever record `{skillId, toolName, documentCount}`, never inputs, outputs, or content.
 */
export type SkillToolAudit = (type: AuditEventType, meta?: Record<string, unknown>) => void

/**
 * One page-addressable chunk of a selected document's stored text (skills plan §12 / S11a). It is
 * the unit a tool reads through `SkillToolContext.readDocumentChunks` — chunk `text` plus its
 * `page` provenance (fills `transaction.sourcePage`) and `index` (stable order). The `text` is
 * CONTENT: it must never reach the audit log or the renderer un-summarized (§22-M1).
 */
export interface DocumentChunkRead {
  /** The chunk's stored text (content). */
  text: string
  /** 1-based source page if known (the `chunks.page_number` provenance), else null. */
  page: number | null
  /** The chunk's `chunk_index` — stable read order within the document. */
  index: number
}

/**
 * The NARROW, app-built context a tool runs inside (skills plan §12.1/§14). It is the WHOLE of a
 * tool's reach: a FIXED, read-only `documentIds` scope it cannot widen (the gate hands it a frozen
 * copy), a scope-bounded content read, an `AbortSignal`, optional progress, and the ids/counts-only
 * audit sink. There is DELIBERATELY no `Db`/SQL handle, no filesystem handle, and no network handle —
 * confused-deputy and model-over-reach containment is structural (§14), not policy.
 */
export interface SkillToolContext {
  /** The selected-only document scope (ids only). Frozen by the gate; a tool cannot widen it. */
  documentIds: readonly string[]
  /**
   * The ONLY content reach a tool has (skills plan §12 / S11a): the page-addressable chunks of a
   * document IN the frozen `documentIds` scope. An id outside the scope is refused (returns `[]`) —
   * the read can never widen scope and is NOT a general `Db`/SQL/FS handle (§14). Supplied by the
   * app's orchestration seam as a closure over a narrow per-document SELECT.
   */
  readDocumentChunks(documentId: string): DocumentChunkRead[]
  /** Cooperative cancellation (the chat/doc-task `stopGeneration`/`cancelDocTask` precedent). */
  signal: AbortSignal
  /** Optional progress, merged into the polling status by the app (no new event channel). */
  onProgress?: (p: { done: number; total: number }) => void
  /** ids/counts-only audit sink — never inputs, outputs, or content. */
  audit: SkillToolAudit
}

/**
 * An app-owned tool descriptor (skills plan §12.1). Lives ONLY in the app's static
 * `services/skills/tool-registry.ts` map — a skill references a tool BY NAME via `allowedTools` and
 * can never add or alter one. The gate validates `input` against `inputSchema` before `run`, and the
 * returned `output` against `outputSchema` (if present) after.
 */
export interface SkillTool {
  /** Stable id referenced by SKILL.md `allowedTools`. */
  name: string
  /** Human- + model-facing summary — promises nothing beyond what the gate actually enforces. */
  description: string
  inputSchema: JsonSchema
  outputSchema?: JsonSchema
  /** Capability tokens (§12.2). A write/export/destructive token ⇒ a user-confirmation gate. */
  permissions: ToolPermission[]
  run(input: unknown, ctx: SkillToolContext): Promise<ToolResult>
}

/**
 * A wired, runnable tool offered to the renderer for the active skill (skills plan §12.2/§16, S11b).
 * The renderer renders a calm "run" affordance per descriptor and never needs to know tool names or
 * bank specifics — main resolves WHICH tools apply (the run dispatch ∩ what the skill reserves) and
 * whether each needs a confirm modal. Carries NO content (no document ids, no figures).
 */
export interface RunnableTool {
  /** The registry tool name (e.g. `extract_transactions`). */
  name: string
  /** True for a write/export tool ⇒ the renderer raises the confirm modal before starting (S11c). */
  requiresConfirmation: boolean
}

/**
 * What `listRunnableTools` returns: the wired tools PLUS the in-scope target document IDS the run
 * would act on (skills audit U-1). The ids are content-free (the §6 ids/counts posture allows them
 * over IPC) and listed in main's resolution order — `documentIds[0]` is the default target a run
 * uses when the renderer passes none. Document TITLES/FILENAMES are CONTENT (S1) and NEVER cross
 * this boundary: the renderer maps these ids to NAMES from its own already-loaded document list, so
 * it can surface/choose the target without a title ever entering the IPC payload or the run state.
 */
export interface RunnableToolSet {
  /** Wired, runnable tools for the active skill in this conversation's scope (empty hides the offer). */
  tools: RunnableTool[]
  /** In-scope, indexed document ids in main's resolution order ([0] = the default single-doc target). */
  documentIds: string[]
}

/**
 * Start an app-orchestrated tool run from a USER action (skills plan §6/§16, DS4, S11b). The model
 * never emits this — a transcript/composer affordance does. The document scope is resolved MAIN-side
 * from `conversationId` (§22-C4); the renderer never assembles document ids.
 */
export interface StartSkillRunRequest {
  /** The active skill's install_id (`<source>:<id>`). */
  skillInstallId: string
  /** The registry tool to run (must be wired in the run dispatch). */
  toolName: string
  /** The conversation whose scope provides the target document(s). */
  conversationId: string
  /**
   * The chosen target document id for a multi-document scope (skills audit U-1). A content-free id
   * the renderer picks from `RunnableToolSet.documentIds`. UNTRUSTED: main re-resolves the in-scope
   * set and REFUSES an id not in it (never trusting a renderer id past the scope filter). Omitted ⇒
   * main targets the first in-scope document (the single-doc default, unchanged).
   */
  documentId?: string
  /** True once the user confirmed a write/export tool; read-only tools ignore it. */
  confirmed?: boolean
}

/**
 * The result of asking to start a run (skills plan §16, S11b). `needsConfirmation` means a
 * write/export tool was requested without `confirmed: true` — the renderer raises the confirm modal
 * and retries. Both `error` and the run are FRIENDLY + content-free (ids/counts only).
 *
 * SKA-6/SKA-17 (skills audit 2026-07-03, U6): a BUSY refusal (a run already in flight on the same
 * document) may carry that run's `runningHandle` so the renderer can RE-ADOPT the orphaned run
 * instead of losing it — the fallback re-attach path when the renderer's own store was reset (a
 * reload) but main still holds the run. Content-free (an opaque poll handle, never a document/title).
 */
export type StartSkillRunResult =
  | { started: true; run: SkillRunState }
  | { started: false; needsConfirmation: true }
  | { started: false; error: string; runningHandle?: string }

/**
 * The ids/counts-only snapshot of one app-orchestrated tool run, polled by the renderer's busy row
 * (skills plan §12.2, S11b — the doc-task polling-status precedent, no new event channel). It is the
 * WHOLE of what the renderer learns about a run: state + progress + counts, NEVER the extracted rows
 * (those stay content-class in the workspace DB — §9.5). `error` is friendly + content-free.
 */
export interface SkillRunState {
  /** An opaque poll/cancel handle (NOT the `skill_runs.id`, which the renderer never sees). */
  runHandle: string
  skillInstallId: string
  toolName: string
  /** How many documents the run processes (the busy row's "on N documents"). */
  documentCount: number
  /**
   * The conversation that started this run (SKA-6/SKA-17, skills audit 2026-07-03, U6). A content-free
   * id (like `conversationId` everywhere else — never a title). Threaded through the run state so the
   * renderer's per-run store can gate the run bar to the launching conversation AND re-adopt the right
   * conversation after a reload (the module-level renderer state that used to hold it dies on reload).
   * Absent on runs started before U6 / by callers that pass none (tests).
   */
  conversationId?: string
  /**
   * The document this run targets (SKA-6/SKA-17). A content-free id (the run's per-document
   * concurrency key — ids/refs only, like `skill_runs.document_ids_json` and `RunnableToolSet.
   * documentIds`, never a title). Threaded so a reload can re-pin the routed-run relay to the run's
   * document (ux-6) and refuse a cross-scope categorize (SKA-6) without renderer state. Absent when
   * the caller passed none.
   */
  documentId?: string
  state: 'running' | 'done' | 'failed' | 'cancelled'
  /** Merged from the tool's `onProgress` (no new event channel). */
  progress: { done: number; total: number }
  /**
   * The generic COUNT the run touched (transactions/line items/rows saved/redactions, or rows not
   * reconciling). A2 renamed the bank-shaped `transactionCount` to this domain-neutral field (audit
   * §6.2) since the same channel carries invoice and redaction counts. The renderer reads
   * `count ?? transactionCount`.
   */
  count?: number
  /** @deprecated alias for `count`, mirrored for one release so an un-migrated reader keeps working. */
  transactionCount?: number
  /**
   * A small, content-free outcome discriminator for tools whose result is more than a count (e.g.
   * `validate_statement_balances` → 'reconciled' | 'unreconciled' | 'unchecked'). The renderer maps
   * it to copy; it is NEVER a figure or row content. Unset for count-only outcomes.
   */
  resultKind?: string
  /**
   * A content-free reason CODE for a failure (e.g. 'unavailable' | 'needsExtraction' |
   * 'persistFailed' | 'exportWriteFailed'), which the renderer maps to localized copy — so a
   * German user never sees an English failure string (the seam/controller stay i18n-free). Unset
   * for a generic failure (the renderer falls back to the localized generic message).
   */
  errorCode?: string
  /** Friendly, content-free reason on failure (English; kept for logging/back-compat — the
   *  renderer prefers `errorCode`). */
  error?: string
}

export type AuditEventType =
  | 'runtime_started'
  | 'runtime_stopped'
  | 'runtime_crashed'
  | 'runtime_fallback'
  | 'model_selected'
  | 'model_verified'
  | 'model_download_started'
  | 'model_download_verified'
  | 'model_download_failed'
  // #843: installs of the AI engine (llama.cpp, whisper.cpp, the knowledge-pack tools) and of the
  // OCR language files. Metadata is CODE NAMES, VERSIONS AND COUNTS ONLY — engine: { jobId, kind,
  // families, versions, sizeBytes, trigger } (`trigger: 'user'` today; an app update will add its
  // own value, never new types); OCR: { jobId, languages, bytes, trigger }. A failure adds a content-free
  // `reason` code (`cancelled` and `networkOff` included) and maybe a `cause` label — never the
  // job's `error` text, which is friendly copy and can name a drive path.
  | 'engine_install_started'
  | 'engine_install_finished'
  | 'engine_install_failed'
  // App-update §6.5 "The audit events" (T8.5b): the file way's start (the same metadata; never a file's
  // name, a path or what was chosen). Its end is `engine_install_finished` / `_failed` with `source: 'file'`;
  // a job writing a pin folder adds `target: 'pinFolder'` to all of them, either way.
  | 'engine_install_file_started'
  | 'ocr_install_started'
  | 'ocr_install_finished'
  | 'ocr_install_failed'
  | 'document_imported'
  | 'document_reindexed'
  | 'document_deleted'
  // Document tasks: metadata = { kind, documentId } ONLY — the produced
  // summary/translation/report is content and never reaches the audit log.
  | 'document_task_completed'
  | 'document_task_failed'
  // A document's stored text saved to a user-chosen file. Metadata = { documentId }
  // only — never the path (user-chosen, content-adjacent) and never the text.
  | 'document_exported'
  // A document's summary saved to a user-chosen file. Same privacy rule as
  // document_exported: metadata = { documentId } only.
  | 'summary_exported'
  | 'conversation_deleted'
  | 'conversation_exported'
  // A message's attached result table exported as CSV (result-tables plan §4, Phase 2). Same
  // privacy rule as conversation_exported: metadata = { messageId, rows } only — the table's
  // columns/rows and the chosen path are content.
  | 'message_table_exported'
  // #286: one fenced code block of an assistant reply saved as a file. Same privacy rule:
  // metadata = { messageId, bytes, extension } only — the block's text, the raw fence info string
  // and the chosen path are content. `extension` is safe because it comes from the FIXED
  // allowlist in shared/code-block-export.ts (a closed set), never from the info string itself.
  | 'code_block_exported'
  // Document-organization (plan §17): collection/membership/lifecycle changes. Metadata is
  // id + type + COUNT ONLY — never the collection/project NAME (a project name like
  // "Divorce" is content — exactly like a document title/filename, which S1 now withholds too).
  | 'collection_created'
  | 'collection_renamed'
  | 'collection_archived'
  | 'collection_deleted'
  | 'documents_added_to_collection'
  | 'documents_removed_from_collection'
  | 'document_lifecycle_changed'
  // Skills (skills plan §16/§22-M1): lifecycle events. Metadata is IDS/COUNTS ONLY — the
  // skill's declared id + source/trust + (for import) the file count — NEVER the package
  // content, the SKILL.md body, or member file names that could carry user data.
  | 'skill_imported'
  | 'skill_deleted'
  | 'skill_enabled'
  | 'skill_disabled'
  // Tier-2 tool runs (skills plan §12.2/§22-M1, S10): brackets one app-orchestrated tool run.
  // Metadata is { skillId, toolName, documentCount } ONLY — NEVER the tool's input, output, or any
  // document/chat content (the `SkillToolContext.audit` sink cannot carry a free-text message).
  | 'skill_run_started'
  | 'skill_run_done'
  | 'skill_run_failed'
  | 'workspace_created'
  | 'workspace_unlocked'
  | 'workspace_locked'
  | 'workspace_unlock_failed'
  // Lock re-encrypt failed (e.g. disk full) — the workspace stayed unlocked and usable
  // (full-audit 2026-07-11 CODE-1a). Content-free, like the other workspace events.
  | 'workspace_lock_failed'
  | 'workspace_password_changed'
  // #875: the changes since the last saved state were lost, recorded by the unlock after the loss: the previous lock
  // finished at the last saved state (the working file gone or no longer a database), the start swept the working file,
  // the start swept the session an app that ended without a lock left (#892; 'unclean-full' on a drive too full to
  // lock), or this unlock discarded a broken recovery copy. Content-free; metadata { cause: 'lock' | 'startup' |
  // 'unclean' | 'unclean-full' | 'recovery', lostAt? } (lostAt: when the marker was written; none for 'recovery', the
  // event's own time).
  | 'workspace_working_copy_lost'
  | 'settings_changed'
  // The local API master switch flipped. Metadata is BOOLEANS ONLY ({ enabled }) — the
  // audit-log export writes metadata verbatim to plaintext JSON outside the vault, so
  // neither the port+token pairing nor any token material may ever ride here.
  | 'local_api_toggled'
  | 'policy_warning'
  | 'offline_guard_violation'
  // Evidence Pack / Review Mode (EP-1 plan §5 item 5): review lifecycle + pack export.
  // Metadata is IDS/COUNTS ONLY — never the review title, notes, reviewer label, snippets,
  // or the export path (all content, exactly like conversation/document exports). Literals
  // land in Phase 0; the first emitter is the Phase-1 IPC surface.
  | 'evidence_review_created'
  | 'evidence_review_ready'
  | 'evidence_review_deleted'
  | 'evidence_pack_exported'
  // Knowledge packs (ZIM wave): registration lifecycle. Metadata is IDS/COUNTS ONLY —
  // the pack id (archive UUID), sizeBytes, articleCount. The pack TITLE and FILENAME are
  // content by the export rule (they name what the user reads), exactly like document
  // filenames — never in message or metadata.
  | 'knowledge_pack_added'
  | 'knowledge_pack_removed'
  /** A pack article saved as a document (#340 Tier-2): ids + counts only — the pack id, the new
   *  document id, status, chunkCount. Never the entry path or either title. */
  | 'knowledge_pack_article_saved'
  /** App update (W-18, docs/app-updates.md §8.6; T6.10b): an import that prepared an update on the drive while the
   *  workspace admitted work (unlocked, no lock tearing down; one made otherwise is in the drive's `update.log` only).
   *  Content-free: a fixed message and metadata `{ version }` only, the version as staged; never a path or the update
   *  file's name. */
  | 'update_staged'
  /** App update (W-18, docs/app-updates.md §8.6; T7.5a part A2): the start confirmation newly made
   *  `updates/confirmed/<V>_<os>`; written at once while the workspace admits work, else kept in memory (one) and written
   *  at the process's first unlock or create (a process that never admits work drops it; its `confirmed` line in the
   *  drive's `update.log` is the record). Content-free: a fixed message and metadata `{ version }` only. */
  | 'update_applied'
  /** App update (W-18, docs/app-updates.md §8.6; T7.9 part A): the window closed the outcome `UPD-FALLBACK`,
   *  `UPD-FALLBACK-AGAIN` or `UPD-BLOCKED` and `updates/last-result.seen` was written for its line; written at once while
   *  the workspace admits work, else kept in memory (one) and written at the process's first unlock or create. At most
   *  once per line. Content-free: a fixed message and metadata `{ version }` only, the version that did not start. */
  | 'update_rolled_back'

/** One audit-log entry (a `runtime_events` row), newest-first over the IPC surface. */
export interface AuditEvent {
  id: string
  type: AuditEventType
  /** Human-readable summary (ids/counts only — never content, incl. titles/filenames; S1). */
  message: string
  /** Structured details (parsed `metadata_json`), or null. */
  metadata: Record<string, unknown> | null
  createdAt: string
}

/**
 * Live snapshot of a still-streaming generation (the `getActiveStream` IPC). Lets a Chat
 * screen that was unmounted mid-stream (the user navigated away and back) recover the
 * in-progress reply on remount — the token events it missed while gone are not replayed.
 */
export interface ActiveStreamSnapshot {
  /** Answer tokens accumulated so far. */
  content: string
  /** Deep-mode reasoning deltas accumulated so far (may be empty). */
  reasoning: string
}

export interface RuntimeStatus {
  running: boolean
  modelId: string | null
  port: number | null
  healthy: boolean
  message: string
  /**
   * The model whose runtime is currently being brought up (loading a large GGUF + the
   * health wait can take tens of seconds), or null when no start is in flight. Lets the
   * UI show a disabled "Starting…" state that survives leaving and re-entering a screen —
   * the per-component `busy` flag is lost on remount, this is server truth. While a start
   * is in flight `running` is still false (or reflects the previously-running model during
   * a switch).
   */
  startingModelId?: string | null
  /**
   * Which backend the active runtime landed on (the start ladder): 'gpu' (the
   * default build with a usable GPU), 'cpu' (the same build GPU-less or forced via
   * `--device none`, or the safety-net build), 'mock'. Absent when not running.
   */
  backend?: 'gpu' | 'cpu' | 'mock'
  /** The probed GPU name when backend === 'gpu' (e.g. for the Diagnostics line). */
  gpuName?: string | null
  /**
   * True when the GPU auto-disable latch (`settings.gpuAutoDisabled` — the crash-fallback
   * "compatibility mode") is set, so the Chat header hint can say WHY the backend is CPU
   * (#36). Enriched by the `getRuntimeStatus` IPC handler from settings; absent when not
   * running or when settings are unreadable (e.g. workspace just locked).
   */
  gpuAutoDisabled?: boolean
  /**
   * Whether the ACTIVE model's manifest declares `supports_thinking_mode`:
   * the renderer offers the Deep answer mode only when true. Enriched by the
   * `getRuntimeStatus` IPC handler from the manifest; absent when not running.
   */
  supportsThinkingMode?: boolean
  /**
   * The model's REAL context window — the token count the active runtime was launched
   * with as llama-server's `--ctx-size` (`manifest.recommendedContextTokens || settings.
   * contextTokens`, sidecar.ts). This is the authoritative budget the chat/RAG prompt
   * assembly trims against (context-compaction record §L0): `settings.contextTokens` can
   * diverge from the launched window, so trimming against it risks an over-window 400 or
   * wastes capacity. Reported by `ModelRuntime.contextWindow()`; absent when not running.
   */
  contextWindow?: number
  /**
   * Whether the active runtime has already streamed at least one real model generation
   * since it started (#39). `false` means the NEXT generation is the first since the model
   * start/switch and pays the one-time warm-up (weights into memory + the long system-prompt
   * prefill that `cache_prompt` then reuses) — the Chat screen shows its calm "the first
   * answer takes a little longer" hint only in that state, and only once the wait actually
   * exceeds a few seconds. Reported by `ModelRuntime.warmedUp()`; absent when not running
   * or for a runtime that can't report one (the hint then never shows).
   */
  warmedUp?: boolean
  /**
   * #600: true while a chat or document answer is being written on the running model (an in-flight
   * chat stream). Enriched by the `getRuntimeStatus` IPC handler; the AI Model card shows a calm note
   * then — stopping or switching the model ends that answer, keeping its text so far. Absent when
   * nothing is being written or no model runs.
   */
  answering?: boolean
  /**
   * #599: true when the running model stopped responding — a `/health` re-probe failed (a frozen or
   * suspended process; re-checked on status reads, at most every ~10 s), or an answer ended on the
   * CB-5 watchdog (`RuntimeUnresponsiveError`). A passing probe cannot clear the second: `/health` is
   * served by the HTTP thread while the compute loop can be wedged; the next completed answer or a
   * restart does. `healthy` reads false meanwhile. The AI Model card shows "Not responding" and offers
   * a Restart (`restartRuntime`). Absent otherwise.
   */
  unresponsive?: boolean
  /**
   * #599: true from the moment a model start is requested (`startModelRuntime`, before its weight
   * check — minutes on a freshly copied drive) until it settles; `startingModelId` is set only once
   * the load itself begins. The "is starting" copy (Chat's waiting screen, the `main.modelStarting`
   * refusal, the local API's `model_starting`) keys on either. Absent otherwise.
   */
  startRequested?: boolean
  /**
   * #107: honest load progress for the in-flight "Starting…" window. `elapsedMs` comes
   * from the runtime manager (present whenever `startingModelId` is); the
   * `getRuntimeStatus` IPC handler enriches `bytesTotal` (the starting model's on-disk
   * file size) and `expectedMs` (bytesTotal over the honest effective-read sample,
   * #108) when both are known. A fresh install with no read sample gets `elapsedMs`
   * only — the renderer then keeps its indeterminate line. `expectedMs` is an ESTIMATE
   * derived from a measured media speed, not a byte counter (the app has no in-process
   * bytes-read source for llama-server's mmap reads): the renderer must present it as
   * approximate and cap displayed progress below 100%.
   */
  starting?: { elapsedMs: number; bytesTotal?: number | null; expectedMs?: number | null }
}

/**
 * Context-window usage for the composer meter (context-compaction plan §5.1). `usedTokens` is the
 * assembled-prompt ESTIMATE (the word-based over-counting estimate, sum over the final assembled
 * message list — deliberately approximate, labelled as such in the UI); `window` is the real
 * launched context window (`effectiveContextWindow`), or with no model running the window the next
 * start launches with (`contextWindowOrNextLaunch`, #779). The renderer derives the % + calm/amber/
 * near-full tone from the two.
 */
export interface ContextUsage {
  usedTokens: number
  window: number
}

/**
 * The transcript summary marker (context-compaction plan §5.3, D-b): the latest checkpoint's
 * summary text plus `beforeMessageId` — the id of the first RENDERED turn the summary does not
 * subsume, i.e. where the "⌄ Earlier messages summarized" divider sits (the renderer places it
 * before that message). Null when no checkpoint has been cut. `beforeMessageId` is null only in the
 * degenerate case where the checkpoint covers every currently-rendered turn.
 */
export interface ConversationSummaryMarker {
  summary: string
  beforeMessageId: string | null
}

// ---- Evidence Pack / Review Mode (EP-1) — evidence-pack plan §5, spec §18 ----
// Phase 0 defines the persisted contracts + storage CRUD only (no IPC, no UI, no export).
// All shapes follow the repo data-contract rules: additive-nullable persistence, tolerant
// row→DTO parsing (malformed JSON → safe defaults, never a throw, never invented values).

/**
 * A human review decision on one review item (spec §6.7/§14.1). Machine values are persisted
 * verbatim in `evidence_review_items.decision` and localized only at render time (the
 * citation-label precedent). "Supported" refers ONLY to support found in the linked evidence,
 * never universal truth. 'not_reviewed' is the honest "no human decision recorded" state —
 * tolerant parsing degrades an unknown stored value to it, never to an invented judgment.
 */
export type ReviewDecision =
  | 'supported'
  | 'partly_supported'
  | 'not_supported'
  | 'follow_up'
  | 'not_reviewed'
  | 'not_applicable'

/**
 * Persisted review lifecycle status (spec §18.4). ONLY these two are ever stored in
 * `evidence_reviews.status`; `outdated` is a DERIVED overlay computed at open time (the
 * Phase-4 freshness engine) precisely so drifted sources can never erase the fact that a
 * review HAD been completed.
 */
export type EvidenceReviewStatus = 'draft' | 'ready'

/**
 * Deterministic markdown block classes the Phase-1 segmenter emits (plan §6.1). Persisted on
 * block items (`evidence_review_items.block_kind`, nullable) so the D-7 ready gate can exempt
 * headings without re-segmenting; NULL/absent = unknown → treated as REQUIRED (the safe
 * direction: an unclassified block never silently skips review).
 */
export type AnswerBlockKind = 'paragraph' | 'list_item' | 'heading' | 'fence' | 'table' | 'blockquote'

/**
 * One snapshotted source behind a reviewed answer (spec §18.2 + plan §1.2), an element of
 * `evidence_reviews.source_snapshot_json`. The snapshot keeps the review understandable after
 * the workspace changes, so it records source identity HONESTLY:
 *  - `identity: 'resolved'` — `documentId` names the source row (post-Phase-0 answers carry it
 *    on the `Citation`; a legacy citation resolves only on an UNAMBIGUOUS title match).
 *  - `identity: 'unresolved'` — the document could not be uniquely identified (zero OR
 *    multiple title matches — never guessed). DISTINCT from a missing document: freshness can
 *    only say "cannot verify", not "changed"/"deleted".
 * `availabilityAtCreation` records whether the resolved document row existed at review
 * creation; absent/null when identity is 'unresolved' (it cannot be known — never invented).
 */
export interface EvidenceSourceSnapshot {
  /** Stable key items link to (`evidence_review_links.evidence_key`), unique within the review. */
  key: string
  /** The persisted machine citation label (e.g. "S1"); absent for provenance-only sources. */
  machineLabel?: string | null
  /**
   * The honesty class of this source (spec §6.5/§6.6; Phase 1 derives it from
   * `coverage.mode`): 'direct_excerpt' = a labeled excerpt supplied to the model (relevance
   * path, or a #643 whole read stamped `labelledExcerpts`); 'whole_document_provenance' = contributed to a whole-document analysis — NEVER
   * presented as a direct citation; 'structured_record' = deterministic extraction output.
   */
  kind: 'direct_excerpt' | 'whole_document_provenance' | 'structured_record'
  identity: 'resolved' | 'unresolved'
  documentId?: string | null
  documentTitle: string
  /** `documents.sha256` at snapshot time (resolved sources only) — the Phase-4 freshness
   *  anchor (spec §21.2: compare stored hashes, never re-hash on open). */
  documentSha256?: string | null
  mimeType?: string | null
  pageNumber?: number | null
  sectionLabel?: string | null
  snippet?: string | null
  sourceChunkId?: string | null
  availabilityAtCreation?: 'available' | 'missing' | null
  /**
   * Knowledge packs (ZIM wave, P2 — PR #294 review H2/M11): 'archive' marks a source whose
   * citation named an article inside a registered ZIM archive, NOT a `documents` row. Such a
   * source is ALWAYS `identity: 'unresolved'` with null `documentId`/`documentSha256`/`mimeType` —
   * there is no workspace document to resolve or hash-compare, even when stale or malformed
   * data also supplies a document id (the resolver and the read whitelist both enforce it).
   * The three locator fields below are the source's display provenance AND its stable
   * identity for exports (the pack UUID + entry path), independent of resolution.
   * Absent/'document' ⇒ the classic document source. Additive: snapshot JSON written before
   * this field existed reads as 'document' (saved reviews from pre-merge ZIM builds are
   * disposable — no detection or migration; CHANGELOG).
   */
  sourceKind?: 'document' | 'archive'
  /** Archive sources only: the registered pack's display title (e.g. "Wikipedia (DE)"). */
  archiveTitle?: string | null
  /** Archive sources only: the registered pack's id (`knowledge_packs.id`, the ZIM UUID). */
  packId?: string | null
  /** Archive sources only: the article's entry path within the archive. */
  articlePath?: string | null
}

/**
 * How the reviewed answer was generated (spec §18.3), SYNTHESIZED at review creation from the
 * conversation row + live model catalog + app status (plan §1.3 — no per-message model id
 * exists in storage). EVERY field is optional: absent = rendered as "Unavailable", never
 * invented (spec §20.2/§25.5).
 */
export interface EvidenceGenerationSnapshot {
  /** The reviewed message's `createdAt`. */
  generatedAt?: string | null
  modelId?: string | null
  modelDisplayName?: string | null
  skillId?: string | null
  skillDisplayName?: string | null
  appVersion?: string | null
  /** The message's honest output-truncation flag (`messages.truncated`). */
  answerTruncated?: boolean | null
  /** #600/#612 — why the answer ended before it was finished (`messages.ended_early`): a model stop,
   *  the Stop button, or lock/quit. Null on a complete answer and on every snapshot taken before #612
   *  (#600's unreleased `answerStopped` boolean, which this replaced, never shipped). */
  answerEndedEarly?: EndedEarly | null
  /** The answer's `coverage.mode` at snapshot time; 'unknown' when none was recorded. */
  answerMode?: 'relevance' | 'tree' | 'capped' | 'extract' | 'unknown' | null
}

/**
 * One evidence link on a review item (spec §6.4/§13): item → source snapshot `key`. `origin`
 * is load-bearing honesty: 'answer_marker' = the ANSWER cited this source (an `[Sn]` marker in
 * the item's text — relevance answers and #643 labelled whole reads only; other whole-document
 * answers get ZERO auto-links, spec §13.3); 'reviewer' = a human associated it ("Reviewer linked", never presented as "Cited by
 * the answer"). Tolerant parsing degrades an unknown stored origin to 'reviewer' — the
 * claim-nothing default.
 */
export interface EvidenceLink {
  /** The linked source's `EvidenceSourceSnapshot.key`. At most one link per (item, key). */
  evidenceKey: string
  origin: 'answer_marker' | 'reviewer'
  /** Reviewer-assigned relation flag (spec §14.3); null/absent = none recorded. */
  relation?: 'supports' | 'qualifies' | 'contradicts' | 'context' | null
}

/**
 * One reviewable unit (spec §6.3/§12): an answer block (deterministic markdown segment,
 * Phase 1) or a reviewer-created text selection within one block. `textSnapshot` is the
 * unit's FROZEN text; selection offsets are UTF-16 code-unit indexes into the parent block's
 * `textSnapshot` (spec Risk 7 — offsets bind to the snapshot, never to live rendering).
 */
export interface EvidenceReviewItem {
  id: string
  reviewId: string
  /** Render order within the review (creation order; selections append after the blocks). */
  ordinal: number
  kind: 'block' | 'selection'
  /** Stable key of the answer block this item is (or was carved from) — plan §6.1. */
  blockKey: string
  blockKind?: AnswerBlockKind | null
  startOffset?: number | null
  endOffset?: number | null
  textSnapshot: string
  decision: ReviewDecision
  reviewerNote?: string | null
  links: EvidenceLink[]
  createdAt: string
  updatedAt: string
}

/**
 * Ready-gate progress (D-7): a review may be marked ready when every REQUIRED item is
 * decided. Required = block items that are not headings (`blockKind === 'heading'` is exempt;
 * NULL/unknown counts as required); selections are refinements and never gate. Decided = any
 * decision other than 'not_reviewed' ('not_applicable' COUNTS as decided). `decidedTotal`
 * counts decided REQUIRED items, so progress renders as decided/required.
 */
export interface EvidenceReadyGate {
  eligible: boolean
  requiredTotal: number
  decidedTotal: number
}

/**
 * The review head (spec §6.2/§18.1): one persisted review attached to one assistant message —
 * at most ONE active review per message in v1, enforced in service code (deliberately not a
 * UNIQUE constraint, so the spec's later relaxation stays additive). `outdated` is the derived
 * freshness overlay (spec §18.4): Phase 0/1 always report false; the Phase-4 engine computes
 * it. It is never stored, so it can never erase `status: 'ready'`.
 */
export interface EvidenceReview {
  id: string
  conversationId: string
  messageId: string
  /** The user question the answer replied to, when identifiable; null when not. */
  questionMessageId?: string | null
  /** Review title (D-6): defaults to the conversation title at creation, renameable. */
  title: string
  status: EvidenceReviewStatus
  outdated: boolean
  /** Free-text reviewer identity label (D-3) — user-entered, never a system identity. */
  reviewerLabel?: string | null
  generalNote?: string | null
  createdAt: string
  updatedAt: string
  /** When the review was last marked ready; null while draft (cleared on reopen). */
  completedAt?: string | null
}

/** A review's light summary: the chat's chip state, one per review in `evidence:summariesForConversation`
 *  (AUD-12); main's `getEvidenceReviewForMessage` builds the same shape for `evidence:create`'s idempotency check. */
export interface EvidenceReviewSummary {
  id: string
  conversationId: string
  messageId: string
  title: string
  status: EvidenceReviewStatus
  outdated: boolean
  gate: EvidenceReadyGate
  updatedAt: string
}

/**
 * The three sanctioned conservative bulk decision actions (spec §14.4), as ONE named
 * command applied in a single transaction (AUD-13 — the previous fan-out issued one write
 * per item, so a crash mid-run left the review half-changed):
 *  - `headings_not_applicable` — every heading block that is not already Not applicable;
 *  - `clear_decisions`         — every decided item back to Not reviewed (notes are kept);
 *  - `undecided_follow_up`     — every still-undecided item to Needs follow-up.
 * There is deliberately NO "mark all supported": a blanket supported-claim is the one bulk
 * action the spec forbids, and it has no name on this union, so it cannot be requested.
 */
export type EvidenceReviewBulkAction =
  | 'headings_not_applicable'
  | 'clear_decisions'
  | 'undecided_follow_up'

/** The full review read-model (`getEvidenceReview`): head + frozen snapshots + items + exports. */
export interface EvidenceReviewDetail extends EvidenceReview {
  /** The reviewed answer's frozen markdown — the review renders THIS, never the live message. */
  answerSnapshot: string
  /** The frozen question text ('' when none was identifiable). */
  questionSnapshot: string
  sources: EvidenceSourceSnapshot[]
  /** The answer's coverage stamp at snapshot time; null = none recorded (legacy answers). */
  coverageSnapshot: CoverageInfo | null
  generationSnapshot: EvidenceGenerationSnapshot | null
  items: EvidenceReviewItem[]
  exports: EvidenceExportRecord[]
  gate: EvidenceReadyGate
}

/** Export formats the plan ships ('html' Phase 3, 'pdf' Phase 6 — D-1). The column is plain
 *  TEXT, so a later format (spec §18.1 also names markdown) lands additively. */
export type EvidenceExportFormat = 'html' | 'pdf'

/** The pack's content language, chosen at export and FROZEN into the generated file (plan
 *  §8.2): a persisted pack is a snapshot — it is never re-localized later. */
export type EvidencePackLanguage = 'en' | 'de'

/**
 * Evidence-pack export option flags (spec §16.2, plan §8.1). The renderer sends a PARTIAL
 * set from the export panel; main resolves defaults (`resolveEvidencePackOptions`) and
 * persists the RESOLVED set into `evidence_exports.options_json` (D-4), so the export
 * history states exactly what each pack contained. Defaults live in
 * `EVIDENCE_PACK_OPTION_DEFAULTS` (shared/evidence-review.ts). Privacy note: original file
 * paths have NO flag — the review snapshot carries no paths, so no pack can ever contain
 * one (structurally stronger than the spec's "default off").
 */
export interface EvidencePackOptions {
  language: EvidencePackLanguage
  /** Item + general reviewer notes (§16.1.3/§16.1.4); off = omitted with an honest notice. */
  includeReviewerNotes: boolean
  /** Persisted source excerpts in the evidence register (§16.1.5). */
  includeSourceExcerpts: boolean
  /** Stored document SHA-256 values in the source register (§16.1.7). */
  includeDocumentHashes: boolean
  /** Items still 'not_reviewed' in the item-by-item section; off = counted, not listed. */
  includeUnreviewedItems: boolean
  /** Technical subsection (raw answer mode, coverage counters, chunk ids) — default OFF. */
  includeTechnicalDetails: boolean
}

/**
 * The renderer→main export request (one wire object on `evidence:export`): partial §16.2
 * option flags PLUS the requested format (P6). `format` is deliberately NOT an
 * `EvidencePackOptions` member — the recorded format lives in its own
 * `evidence_exports.format` column, never in `options_json`. Main resolves it through
 * `resolvePackExportFormat` ('pdf' only when literally 'pdf', else 'html'), and the
 * chosen destination's extension has the final word (`packFormatForDestination`).
 */
export type EvidencePackExportRequest = Partial<EvidencePackOptions> & {
  format?: EvidenceExportFormat
}

/**
 * One export event's metadata (D-8: metadata + content hash ONLY — no file copy kept, and the
 * destination path is deliberately NOT persisted, spec §18.1). `fileName` is the bare chosen
 * file name (no directory).
 */
export interface EvidenceExportRecord {
  id: string
  reviewId: string
  /**
   * The recorded format, passed through RAW from storage: writes are typed
   * `EvidenceExportFormat`, but a read never repairs an unknown stored value to a concrete
   * format (that would be an invented claim about what was exported). Display code maps the
   * known values and falls back verbatim for anything else.
   */
  format: string
  /** Pack schema version stamped into the export. */
  schemaVersion: number
  fileName: string
  fileSha256: string
  /** Export option flags as recorded (D-4); null = none stored / unparseable. */
  options: Record<string, unknown> | null
  createdAt: string
}

// Patch/input shapes for the Phase-1 IPC surface (spec §19). Omitted fields are left
// unchanged. The renderer sends ids + user-entered review text ONLY (spec §19 security
// rules) — snapshots, paths, and derived state are main-side.

export interface EvidenceReviewPatch {
  title?: string
  reviewerLabel?: string | null
  generalNote?: string | null
}

export interface EvidenceReviewItemPatch {
  decision?: ReviewDecision
  reviewerNote?: string | null
}

/** Create a reviewer selection (spec §12.1): UTF-16 code-unit offsets into the parent
 *  block's `textSnapshot`, exclusive end. Boundaries must not split a surrogate pair —
 *  a misaligned offset is REFUSED, never clamped (F-15: a cut inside an astral char would
 *  persist a lone surrogate into the selection snapshot). */
export interface EvidenceSelectionInput {
  blockKey: string
  startOffset: number
  endOffset: number
}

export interface EvidenceLinkInput {
  origin: 'answer_marker' | 'reviewer'
  relation?: 'supports' | 'qualifies' | 'contradicts' | 'context' | null
}

/**
 * Per-source freshness state (spec §21.2, Phase 4) — a comparison of STORED facts only
 * (snapshot hash vs the CURRENT `documents.sha256`; no re-hashing, no file I/O, ever):
 *  - 'unchanged'    — resolved, row exists, both hashes present and equal.
 *  - 'changed'      — resolved, row exists, both hashes present and DIFFERENT (spec §15.5).
 *  - 'missing'      — resolved, but the document row is gone (spec §15.4/§25.2). Includes
 *                     sources that were ALREADY missing at creation — join on the snapshot's
 *                     `availabilityAtCreation` to tell new deletions apart.
 *  - 'unverifiable' — the comparison is impossible: unresolved identity (NEVER reported as
 *                     'changed' — it cannot be compared), or a hash absent on either side.
 */
export type EvidenceSourceFreshnessState = 'unchanged' | 'changed' | 'missing' | 'unverifiable'

/** One source's freshness verdict, keyed by the snapshot's `EvidenceSourceSnapshot.key`. */
export interface EvidenceSourceFreshness {
  key: string
  state: EvidenceSourceFreshnessState
}

/** Snapshot-vs-workspace comparison verdict for the answer text / coverage metadata
 *  (spec §21.2). 'unverifiable' = the message row is gone (nothing to compare against) —
 *  honest "cannot verify", never a drift claim. */
export type EvidenceFreshnessComparison = 'unchanged' | 'changed' | 'unverifiable'

/**
 * Result of `refreshEvidenceReviewState` (spec §19/§21) — the Phase-4 freshness engine's
 * verdict, computed on demand from STORED facts only (spec §21.2: the stored
 * `documents.sha256` is the comparison basis; freshness never re-hashes, never touches
 * source files, never calls a model). The P1 stub shipped only `{reviewId, outdated}`;
 * Phase 4 widened the shape ADDITIVELY (every new field optional on the wire).
 *
 * `outdated` (spec §18.4/§15.5) is true when something POSITIVELY drifted: the answer text
 * or coverage metadata no longer matches the snapshot, or ≥1 source hash CHANGED. A
 * deleted source marks that source 'missing' but does NOT flip `outdated` (spec §25.2 and
 * §28.7 treat deletion as an unavailability warning, not an outdated overlay), and
 * 'unverifiable' never flips anything — unknown is not drift.
 */
export interface EvidenceReviewFreshness {
  reviewId: string
  outdated: boolean
  answerState?: EvidenceFreshnessComparison
  coverageState?: EvidenceFreshnessComparison
  sources?: EvidenceSourceFreshness[]
  /**
   * When the CURRENT drift state has been acknowledged (spec §15.5/§21.3/§28.6): the stored
   * acknowledge stamp when its recorded drift fingerprint still matches the drift computed
   * now; null when nothing is acknowledged, when the drift CHANGED since the acknowledge
   * (a new change re-demands one), or when the review is not outdated at all.
   */
  acknowledgedAt?: string | null
}

/**
 * Result of `getEvidenceSourceContext` (D-5, spec §10.2.4): the STORED extracted text
 * around one snapshotted source's persisted excerpt, resolved MAIN-SIDE from the review's
 * own snapshot (`reviewId` + source `key` — the renderer never passes document ids or
 * paths). Text comes from the `chunks` table (the stored extraction), NEVER from re-reading
 * or re-parsing the source file; `hashState` is the same stored-hash comparison the
 * freshness engine uses. Null (handler) = unknown review/key, or an unresolved-identity
 * source (there is no document to read).
 */
export interface EvidenceSourceContext {
  reviewId: string
  key: string
  /** The CURRENT stored document title when the row exists, else the snapshot title. */
  documentTitle: string
  availability: 'available' | 'missing'
  /** Stored-hash comparison: 'match' | 'mismatch' | 'unknown' (either hash absent). */
  hashState: 'match' | 'mismatch' | 'unknown'
  /** The persisted snapshot excerpt (the text the modal highlights); null = none persisted. */
  snippet: string | null
  /** True when the excerpt was located in the current stored extraction (`match` below). */
  located: boolean
  /** Bounded stored text before/after the located excerpt; null when not located. */
  before: string | null
  match: string | null
  after: string | null
  /** Where the located text sits (from the stored chunk row); null when unknown. */
  pageNumber: number | null
  sectionLabel: string | null
}
