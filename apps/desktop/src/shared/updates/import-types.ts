// The codes of an update import that P6 adds, and the verdicts of the update file container (app-update P6; F-16's
// reader side, F-5; docs/app-updates.md §3.5 "The types", §4.5, §4.7, §5.8): a reference code of §5.8 with its
// parameters, never copy and never an address, beside P4's union in ./types, which stays as it is. The five channels'
// argument and answer shapes are here too (T6.2, T6.10a; T6.3 and T6.10a register the channels; P7 adds the hand-off's
// and the notice channel's, T7.1 and T7.9). Types only: the reader
// (main/services/updates/bundle.ts) is loaded by the release tools through Node's own type stripping, which erases a
// type-only use of this file and could not resolve a value taken from it.
//
// Every parameter is a number or text the reader or the service computed or the payload wrote, never a path and never
// user text.

import type { UiLanguage } from '../i18n/languages'
import type { AcceptedFile, AcceptedPayload, EnvelopeRefusal, NoParams, PayloadRefusal, UpdateNotice, UpdateRefusal, UpdateSystem } from './types'

/**
 * P6's twelve refusal codes (§3.5 "The types"; table B.9), and P7's `UPD-SYNCED-FOLDER` (T7.1: §5.4 "The app's
 * synced-folder check", the import's refusal by it) and `UPD-OLDER-THAN-DRIVE` (T7.9 part B: §5.7 "Older than the
 * drive"; the import, the discard and the hand-off refuse by it, with no line). `UPD-DRIVE-FULL` carries the bytes the
 * free-space check needed and the free bytes it counted (integers from 0 to 2^53 - 1), both null after an ENOSPC;
 * `UPD-NOT-A-DRIVE` the running version, for the address; `UPD-OLDER-THAN-DRIVE` the newer version the drive holds and
 * the running version (rulings Q14). The other eleven have none.
 */
export type ImportOnlyRefusal =
  | { readonly code: 'UPD-DOWNLOAD-INCOMPLETE'; readonly params: NoParams }
  | { readonly code: 'UPD-NO-HELPER'; readonly params: NoParams }
  | { readonly code: 'UPD-PATH-TOO-LONG'; readonly params: NoParams }
  | { readonly code: 'UPD-DRIVE-READ-ONLY'; readonly params: NoParams }
  | { readonly code: 'UPD-FILE-TOO-BIG-FOR-DRIVE'; readonly params: NoParams }
  | { readonly code: 'UPD-CANT-READ-FILE'; readonly params: NoParams }
  | { readonly code: 'UPD-CANT-WRITE-DRIVE'; readonly params: NoParams }
  | { readonly code: 'UPD-IN-PROGRESS'; readonly params: NoParams }
  | { readonly code: 'UPD-POLICY-MANAGED'; readonly params: NoParams }
  | { readonly code: 'UPD-POLICY-INVALID'; readonly params: NoParams }
  | { readonly code: 'UPD-DRIVE-FULL'; readonly params: { readonly requiredBytes: number | null; readonly freeBytes: number | null } }
  | { readonly code: 'UPD-NOT-A-DRIVE'; readonly params: { readonly runningVersion: string } }
  | { readonly code: 'UPD-SYNCED-FOLDER'; readonly params: NoParams }
  | { readonly code: 'UPD-OLDER-THAN-DRIVE'; readonly params: { readonly version: string; readonly runningVersion: string } }

export type ImportOnlyRefusalCode = ImportOnlyRefusal['code']

/** Every refusal an import answers: P4's of the envelope, the payload and the version rule, P6's twelve and P7's two. */
export type ImportRefusal = UpdateRefusal | ImportOnlyRefusal

export type ImportRefusalCode = ImportRefusal['code']

/** The start-up sweep's notice (§3.5 "The sweep's notice, once"): a staged update it found damaged on the drive. */
export interface DamagedOnDriveNotice {
  readonly code: 'UPD-FILE-DAMAGED-ON-DRIVE'
  readonly params: NoParams
}

/**
 * The thrown error behind a refusal an I/O error gave, for `update.log`'s `err` and `syscall` (§4.5, the events of an
 * update import): the error's own `code` and `syscall`, each null when it is no string. The log's formatter checks each value
 * against its token rule; nothing here is a message or a path.
 */
export interface ImportIoCause {
  readonly code: string | null
  readonly syscall: string | null
}

/**
 * The update file's refusals up to the data pass (§4.5's order from the file's open to this system's apply script):
 * the open, the `HRUPDATE` prefix, member 0's header, the envelope (§2.3), the payload and the version rule (§2.4,
 * §2.5), the header walk (§4.3) and the apply script (§4.4).
 */
export type ContainerRefusal =
  | EnvelopeRefusal
  | PayloadRefusal
  | Extract<ImportOnlyRefusal, { code: 'UPD-DOWNLOAD-INCOMPLETE' | 'UPD-NO-HELPER' | 'UPD-CANT-READ-FILE' }>

/** The data pass's refusals (§4.5 "Where a member is written", "Errors while staging"; §4.3 "Then the data pass"). */
export type StagingRefusal = Extract<
  ImportRefusal,
  { code: 'UPD-FILE-DAMAGED' | 'UPD-DRIVE-FULL' | 'UPD-FILE-TOO-BIG-FOR-DRIVE' | 'UPD-CANT-READ-FILE' | 'UPD-CANT-WRITE-DRIVE' }
>

/**
 * What a read of the update file had learned when it ended, for the run's `update.log` line (§4.5's events):
 * `payload` once the payload check accepted it (the line's `version`), `staleDriveVersion` once the payload check ran,
 * either arm (`stale_drive_version`, CF-44); null before.
 */
export interface ContainerFacts {
  readonly payload: AcceptedPayload | null
  readonly staleDriveVersion: boolean | null
}

/** A read of the update file that ended before the data pass: refused at the first failing check, or cancelled. */
export type ContainerEnd = (
  | { readonly kind: 'refused'; readonly refusal: ContainerRefusal; readonly cause: ImportIoCause | null }
  | { readonly kind: 'cancelled' }
) &
  ContainerFacts

/**
 * The data pass's answer: every member present staged under `<v>/files/` (`files`: their `files[]` entries, in
 * `files[]` order, each hashed as written and equal to its `sha256`), or refused, or cancelled. A refusal and a cancel
 * leave whatever was written in the two folders the caller named, for the caller to remove (§4.5 "A refusal or a cancel
 * from the data pass on").
 */
export type StagingEnd =
  | { readonly kind: 'staged'; readonly files: readonly AcceptedFile[] }
  | { readonly kind: 'refused'; readonly refusal: StagingRefusal; readonly cause: ImportIoCause | null }
  | { readonly kind: 'cancelled' }

// ---- the drive side of staging (T6.2: main/services/updates/staging.ts; §3.5, §3.6, §4.2, §4.5, §4.6, §4.7)

/**
 * Which name under `updates/` blocked an import (update.log's `link`, §4.5's events): `updates/`, `updates/staging/`,
 * `updates/staging/<v>/` or `.incoming-<v>/` that exists and is not a real folder (or whose test proves nothing), or
 * `updates/.write-probe` still occupied (table A.1). Given with `UPD-CANT-WRITE-DRIVE` only.
 */
export type StagingLinkName = 'updates' | 'staging' | 'version' | 'incoming' | 'probe'

/**
 * The refusals of staging's own steps: the drive checks before the file dialog (`updates/`, `updates/staging/`,
 * `updates/applying/`, the writability probe, the 64 MiB margin), the path length, the staging folders and the
 * free-space formula before the data pass, and the drive's errors from the data pass's start to the commit (§4.5
 * "Errors while staging").
 */
export type StagingCheckRefusal = Extract<
  ImportOnlyRefusal,
  { code: 'UPD-CANT-WRITE-DRIVE' | 'UPD-DRIVE-READ-ONLY' | 'UPD-DRIVE-FULL' | 'UPD-IN-PROGRESS' | 'UPD-PATH-TOO-LONG' | 'UPD-FILE-TOO-BIG-FOR-DRIVE' }
>

/** A refusal of one of staging's steps, with the facts its update.log line takes: the thrown error behind it (null when
 *  none was thrown) and the name that blocked it (`link`, with `UPD-CANT-WRITE-DRIVE` only, else null). */
export interface StagingRefused {
  readonly kind: 'refused'
  readonly refusal: StagingCheckRefusal
  readonly cause: ImportIoCause | null
  readonly link: StagingLinkName | null
}

/** The start-up sweep's reasons (§4.5 "The start-up sweep"), in the order of its `staging-swept` lines. */
export type SweepReason = 'incoming' | 'no-marker' | 'invalid-marker' | 'member-missing' | 'not-a-folder' | 'link'

/**
 * What the start-up sweep's reads decided (§4.5 "The start step" (3), (4)): the entries of each reason (`n` of its line),
 * the staged update (the highest valid survivor in F-4's order, or null; never an entry decided for removal; its version
 * read from a `staged.json` release 1 does not verify again: data-fed) and the one-time notice (`member-missing` only).
 */
export interface SweepFacts {
  readonly counts: Readonly<Record<SweepReason, number>>
  readonly staged: { readonly version: string } | null
  readonly notice: DamagedOnDriveNotice | null
}

/** A removal the sweep decided that failed: reported in app.log by its reason and the error's code and system call. */
export interface SweepRemovalFailure {
  readonly reason: SweepReason
  readonly cause: ImportIoCause | null
}

/**
 * The drive side of `updates:discardStaged` (F-5's decline; §3.5, §4.5 "Don't install this update"): no staged update of
 * that version, the version's `updates/staging/<v>/` removed, or refused (`UPD-IN-PROGRESS` while `updates/applying/`
 * exists; `UPD-CANT-WRITE-DRIVE` for a removal that failed or a link at the name). The channel and its earlier answers
 * (not a drive, busy) are T6.3's and the service's.
 */
export type DiscardEnd =
  | { readonly kind: 'not-staged' }
  | { readonly kind: 'discarded'; readonly version: string }
  | {
      readonly kind: 'refused'
      readonly refusal: Extract<ImportOnlyRefusal, { code: 'UPD-IN-PROGRESS' | 'UPD-CANT-WRITE-DRIVE' }>
      readonly cause: ImportIoCause | null
    }

// ---- the five channels callable while locked (T6.2 part 2 and T6.10a: main/services/updates/service.ts answers them,
// T6.3 and T6.10a register them; record §3.5 "The channels' values"). This build's own contract between its main process and its renderer.

/** What an import shows of the update (§3.7): its version, its `issued` text (or null) and its `summary` in the UI
 *  language (or null). */
export interface ImportUpdateFacts {
  readonly version: string
  readonly issued: string | null
  readonly summary: string | null
}

/** The two warnings an accepted payload can carry (§2.10): shown while the update is copied and with the answer. */
export type ImportWarning = Extract<UpdateNotice, { code: 'UPD-ISSUED-IN-FUTURE' | 'UPD-OTHER-SYSTEM-FLOOR' }>

/** The old-file confirmation (§3.5 "The old-file confirmation"): one explicit answer before staging. */
export type OldFileNotice = Extract<UpdateNotice, { code: 'UPD-OLD-FILE' }>

/** `updates:importFile`'s argument: none, or an object of which only an own `confirmToken` is read (§3.5). Any other
 *  value opens the file dialog; no argument carries a path. */
export type ImportFileArgument = { readonly confirmToken: string } | undefined

/**
 * `updates:importFile`'s answer, one per call when its run ends (§3.5): `staged`; `confirm` (the old-file question, with a
 * one-time token the next call hands back); `refused` (one code of §4.5's order with its parameters); `cancelled` (the
 * user's `updates:cancel`); `closed` (the dialog closed without a file); `busy` (another run is going, or the start
 * step's sweep outlasted the channels' wait); `expired` (a token that is not live).
 */
export type ImportFileAnswer =
  | { readonly kind: 'staged'; readonly update: ImportUpdateFacts; readonly notices: readonly ImportWarning[] }
  | {
      readonly kind: 'confirm'
      readonly token: string
      readonly update: ImportUpdateFacts
      readonly notice: OldFileNotice
      readonly notices: readonly ImportWarning[]
    }
  | { readonly kind: 'refused'; readonly refusal: ImportRefusal }
  | { readonly kind: 'cancelled' | 'closed' | 'busy' | 'expired' }

/**
 * A run's state (§3.5 "A run's states"): `checking` (the checks before the dialog, and again once the file is open),
 * `choosing` (the dialog is open), `copying` (the data pass: the bytes staged of the members present, with the run's
 * update and warnings), `committing`; `idle` when no run goes.
 */
export type ImportRunStatus =
  | { readonly state: 'idle' | 'checking' | 'choosing' }
  | {
      readonly state: 'copying'
      readonly done: number
      readonly total: number
      readonly update: ImportUpdateFacts
      readonly notices: readonly ImportWarning[]
    }
  | { readonly state: 'committing'; readonly update: ImportUpdateFacts; readonly notices: readonly ImportWarning[] }

/** The update policy as `status` shows it (§8.1, readUpdatePolicy's three fields; `maxVersion` the cap's text). */
export interface UpdatePolicyStatus {
  readonly install: 'allowed' | 'managed' | 'invalid'
  readonly maxVersion: string | null
  readonly file: 'read' | 'none' | 'unreadable'
}

/** `config/kit-support.txt` as `status` shows it (§5.9's reading: a damaged stamp shows as `unreadable`). */
export type SupportEndStatus = { readonly state: 'month'; readonly month: string } | { readonly state: 'absent' | 'unreadable' }

/**
 * The drive part of `updates:status` (§3.5): on a prepared drive what `updates/` holds, else `none` (nothing under the
 * root is read). `updatesFolder`, `policy`, `inProgress` and `supportEnd` are read from the drive at most once per 250 ms;
 * `staged`, `notice` and `sweeping` are the service's own state, current in every answer. `offer` (P7, T7.1: §5.7
 * `offer`) is computed when asked, from reads under the same 250 ms rule, held while a run, a discard or a hand-off goes.
 * `updated` (P7, T7.5a part A2: §5.7 "`UPD-UPDATED`") is the service's own state too: set in the start that newly made
 * `updates/confirmed/<V>_<os>`, from that moment on in the process, until the window reports it `closed` (T7.9 part
 * A); no file records it. `outcome` and `lastAttempt` (P7, T7.9 part A: §5.7 "`updates:status`'s PR-7b fields",
 * "'Last update attempt'") come from the offer's one read of `last-result.txt`, under the same 250 ms rule, held as the
 * offer is; `outcome` is null for the rest of the process once the window's `closed` of it counted. `olderThanDrive`
 * (§5.7 "Older than the drive"; T7.9 part B) is the service's own state: the newer version the drive holds, from the
 * start's answer or the first later "yes", kept for the process; while it is set `staged` and `offer` are null.
 * `appDamaged` (P8, T8.3: §6.9 "The re-verification (2a)", §5.7) is the service's own state too: the systems whose root
 * app or start file's name this process's post-update hook found damaged, in the order win32, darwin, linux; null when
 * it found none or did not check. `goBack` (P8, T7.5b: §5.7 `drive.goBack`, §6.10 "When it is offered") is `{ version }`,
 * the target `<t>`, while "Go back to version {n}" is offered, else null; it follows §6.10's conditions alone (not the
 * drive's app and older than the drive are refusals, which do not hide it), computed with the offer's reads.
 */
export type UpdatesDriveStatus =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'prepared'
      readonly updatesFolder: 'real' | 'not-real'
      readonly policy: UpdatePolicyStatus
      readonly inProgress: boolean
      readonly staged: { readonly version: string } | null
      readonly notice: DamagedOnDriveNotice | null
      readonly sweeping: boolean
      readonly supportEnd: SupportEndStatus
      readonly offer: UpdateOffer | null
      readonly updated: UpdatesUpdated | null
      readonly outcome: UpdateOutcome | null
      readonly lastAttempt: UpdateLastAttempt | null
      readonly olderThanDrive: { readonly version: string } | null
      readonly appDamaged: { readonly systems: readonly UpdateSystem[] } | null
      readonly goBack: { readonly version: string } | null
    }

/** A reverse apply's outcome notices (P8, T7.5b; §5.8 "F-20 (P8 adds): a reverse apply's line", table B.9): a "Go
 *  back"'s `helper-blocked`, `io-error`, `timeout` and `synced-folder` lines. */
export type GoBackOutcomeCode = 'UPD-GO-BACK-BLOCKED' | 'UPD-GO-BACK-IO-ERROR' | 'UPD-GO-BACK-TIMEOUT' | 'UPD-GO-BACK-SYNCED'

/** The outcome notices (§5.8 table B.9): one per `last-result.txt` code that shows a notice, `UPD-FALLBACK-AGAIN` in
 *  place of `UPD-FALLBACK` at two or more, `UPD-UNKNOWN-RESULT` for a code release 1 does not know, and (P8) the four of
 *  a reverse apply's line. */
export type UpdateOutcomeCode =
  | 'UPD-FALLBACK'
  | 'UPD-FALLBACK-AGAIN'
  | 'UPD-WENT-BACK'
  | 'UPD-INCOMPLETE'
  | 'UPD-TIMEOUT'
  | 'UPD-IO-ERROR'
  | 'UPD-HELPER-BLOCKED'
  | 'UPD-BLOCKED'
  | 'UPD-RESTORED'
  | 'UPD-UNKNOWN-RESULT'
  | 'UPD-SYNCED-FOLDER'
  | GoBackOutcomeCode

/**
 * `status.drive.outcome` (§5.7 "`updates:status`'s PR-7b fields"): the notice of the last valid `last-result.txt` line
 * while that line is new, with the line's version. `params`: `{ code }` (the line's code) for `UPD-UNKNOWN-RESULT`,
 * `{ retry }` for `UPD-HELPER-BLOCKED` (true when "Try again on this computer" stands: the line names this computer and
 * boot and the offer is not null), else none. P8 (T7.5b; §5.8 "F-20 (P8 adds)"): a go-back code carries `{ to }`, the
 * target `<t>`, and `UPD-GO-BACK-BLOCKED` `{ to, retry }` (true when the line names this computer and boot and "Go back"
 * is offered now). `to` is null only for `UPD-GO-BACK-BLOCKED`, when the read that names it failed, and for
 * `UPD-GO-BACK-TIMEOUT`, when handoff.txt's `to` line is unusable: `UPD-GO-BACK-IO-ERROR` and `UPD-GO-BACK-SYNCED` are
 * read only while the folder test finds the target (T7.5b part B: the type says so, so a text naming it never lacks it).
 */
export type UpdateOutcome =
  | { readonly code: 'UPD-UNKNOWN-RESULT'; readonly version: string; readonly params: { readonly code: string } }
  | { readonly code: 'UPD-HELPER-BLOCKED'; readonly version: string; readonly params: { readonly retry: boolean } }
  | { readonly code: 'UPD-GO-BACK-BLOCKED'; readonly version: string; readonly params: { readonly to: string | null; readonly retry: boolean } }
  | { readonly code: 'UPD-GO-BACK-TIMEOUT'; readonly version: string; readonly params: { readonly to: string | null } }
  | { readonly code: 'UPD-GO-BACK-IO-ERROR' | 'UPD-GO-BACK-SYNCED'; readonly version: string; readonly params: { readonly to: string } }
  | { readonly code: Exclude<UpdateOutcomeCode, 'UPD-UNKNOWN-RESULT' | 'UPD-HELPER-BLOCKED' | GoBackOutcomeCode>; readonly version: string; readonly params: NoParams }

/** `status.drive.lastAttempt` (§5.7 "'Last update attempt'"): the code and version of the newest valid `last-result.txt`
 *  line that is not `cleared`, whatever `last-result.seen` holds. The code is the line's own (any code §5.3's rule
 *  admits), never a notice code. P8 (T7.5b; §5.7 "'Last update attempt'" (P8 adds)): `mode` `back` for a line §5.8's
 *  "F-20 (P8 adds)" reads as a reverse apply's, with `to` the target it names there (or null), else `forward` and null. */
export interface UpdateLastAttempt {
  readonly code: string
  readonly version: string
  readonly mode: 'forward' | 'back'
  readonly to: string | null
}

/**
 * A payload's `summary` as main hands it to the window (§2.4, W-75; #1095): only the ten UI languages' keys whose value
 * counts (1 to 400 code points, no lone surrogate). The window picks its own language's text, else `en`'s, else shows
 * no line: main never picks the language.
 */
export type UpdateSummaryMap = Readonly<Partial<Record<UiLanguage, string>>>

/**
 * `UPD-UPDATED`'s values (§5.7 "`UPD-UPDATED`"): the version this start confirmed (`V`, the running app's), and the
 * `summary` of the kept envelope `updates/applied/<V>.dsse.json` read and verified as §5.9's `Start files` reads it,
 * or null when it is absent, does not verify, is of another version or holds no such value.
 */
export interface UpdatesUpdated {
  readonly version: string
  readonly summary: UpdateSummaryMap | null
}

/** `updates:status`'s answer (§3.5): no argument. `available` is false when the build embeds no key. `handoff` (P7,
 *  T7.1: §5.4 "Progress and cancel") is the hand-off call's state; `import` stays `idle` during a hand-off. */
export interface UpdatesStatus {
  readonly runningVersion: string
  readonly available: boolean
  readonly import: ImportRunStatus
  readonly buildDate: string | null
  readonly drive: UpdatesDriveStatus
  readonly handoff: HandoffRunStatus
}

// ---- P7's hand-off (T7.1; record §5.4 "PR-7b's hand-off values": the channel `updates:handoff`, its answers, its
// progress; §5.7 `offer`). Codes and parameters only, never a text main picked (#1095), never a path.

/**
 * The offer (§5.7 `offer`): "Continue the update" while `updates/applying/` exists after step (1) (`version`: handoff.txt's
 * usable version as the apply reads it, or null), or "Restart and update" for the staged version "'Restart and update'
 * offered" allows. Null when neither applies. P8 (T7.5b; §5.7 `offer` (P8 adds), an F-19 "P8 adds"): `continue` carries
 * `mode` `back` when `applying/handoff.txt`'s `mode` line reads `back`, with `to` its usable `to` version (or null), else
 * `forward` and null.
 */
export type UpdateOffer =
  | { readonly kind: 'continue'; readonly version: string | null; readonly mode: 'forward' | 'back'; readonly to: string | null }
  | { readonly kind: 'ready'; readonly version: string }

/** A hand-off call's state (§5.4 "Progress and cancel"): its checks (`done` and `total` the re-hash's bytes read and to
 *  read, 0 and 0 before the re-hash and for `continue`), or #935's question or #888's save up; null when none goes. */
export type HandoffRunStatus = { readonly state: 'checking'; readonly done: number; readonly total: number } | { readonly state: 'asking' } | null

/** `updates:handoff`'s argument (§5.4 "The hand-off channel"): only own data properties are read; anything else answers
 *  `none`. No argument can carry a path. P8 (T7.5b; §6.10 "The channel"): `back`, "Go back to version {n}", with no
 *  other argument (main works out the target itself). */
export type HandoffArgument =
  | { readonly action: 'restart'; readonly version: string }
  | { readonly action: 'continue' }
  | { readonly action: 'back' }
  | { readonly action: 'confirm' | 'abort'; readonly confirmToken: string }

/** The verification's kind 2 (§5.4 "When it fails"): exactly these ten verdicts, each the import's code and parameters,
 *  shown under the lead line `updates.restart.recheckLead`. */
export type RecheckRefusal = Extract<
  ImportRefusal,
  {
    code:
      | 'UPD-OS-TOO-OLD'
      | 'UPD-CANT-CHECK-LINUX-FLOOR'
      | 'UPD-ABOVE-MAX-VERSION'
      | 'UPD-SAME-OR-OLDER'
      | 'UPD-UNKNOWN-SIGNER'
      | 'UPD-NEEDS-IN-BETWEEN'
      | 'UPD-TOO-NEW'
      | 'UPD-FOR-NEWER-HILBERTRAUM'
      | 'UPD-WRONG-CHANNEL'
      | 'UPD-NO-HELPER'
  }
>

/** `updates:handoff`'s refusals (§5.4 "Its answers"): a closed list of 23 codes (F-14), each with its parameters. */
export type HandoffRefusal =
  | Extract<
      ImportRefusal,
      {
        code:
          | 'UPD-NOT-A-DRIVE'
          | 'UPD-NOT-AVAILABLE'
          | 'UPD-IN-PROGRESS'
          | 'UPD-SYNCED-FOLDER'
          | 'UPD-CANT-WRITE-DRIVE'
          | 'UPD-DRIVE-READ-ONLY'
          | 'UPD-DRIVE-FULL'
          | 'UPD-POLICY-MANAGED'
          | 'UPD-POLICY-INVALID'
          | 'UPD-OLDER-THAN-DRIVE'
      }
    >
  | { readonly code: 'UPD-NOT-DRIVE-APP'; readonly params: NoParams }
  | { readonly code: 'UPD-HELPER-BLOCKED'; readonly params: NoParams }
  | { readonly code: 'UPD-FILE-DAMAGED-ON-DRIVE'; readonly params: NoParams }
  | RecheckRefusal

export type HandoffRefusalCode = HandoffRefusal['code']

/**
 * `updates:handoff`'s answer (§5.4 "Its answers"), one per call: `none` (nothing to hand off, or no argument of the four
 * forms), `busy`, `refused` (`recheck` true only for kind 2), `confirm` (every check passed and #935's question and #888's
 * save were answered to go on; `version` null for a `continue` that names none with nothing staged), `aborted`,
 * `expired` (a token that is not live, or a `confirm` whose new test of #935's case finds it applies now), `quitting`
 * (the quit starts at once). `confirm`'s `mac` (T7.1 part C, rulings Q3): true when the call's own listing of the drive's
 * root holds a root artifact of `darwin` (§5.7 "Which systems 'have a root artifact'"), or when that listing cannot be
 * read; the restart dialog's Mac sentence follows it.
 */
export type HandoffAnswer =
  | { readonly kind: 'none' | 'busy' | 'aborted' | 'expired' | 'quitting' }
  | { readonly kind: 'refused'; readonly refusal: HandoffRefusal; readonly recheck: boolean }
  | { readonly kind: 'confirm'; readonly token: string; readonly version: string | null; readonly mac: boolean }

/** `updates:cancel`'s answer (§3.5): `stopping` (the run stops at its next check point), `committing` (the commit
 *  finishes), `idle` (no run; a live confirmation token is spent). */
export interface CancelAnswer {
  readonly kind: 'stopping' | 'committing' | 'idle'
}

/** `updates:discardStaged`'s argument: an object with an own string `version`, compared byte for byte, never a path. */
export interface DiscardStagedArgument {
  readonly version: string
}

/**
 * `updates:discardStaged`'s answer (§3.5): `refused` (`UPD-NOT-A-DRIVE`, `UPD-IN-PROGRESS`, `UPD-CANT-WRITE-DRIVE`, and
 * P7's `UPD-OLDER-THAN-DRIVE`, T7.9 part B), `busy`, `not-staged` or `discarded`.
 */
export type DiscardStagedAnswer =
  | { readonly kind: 'not-staged' | 'busy' }
  | { readonly kind: 'discarded'; readonly version: string }
  | {
      readonly kind: 'refused'
      readonly refusal: Extract<ImportOnlyRefusal, { code: 'UPD-NOT-A-DRIVE' | 'UPD-IN-PROGRESS' | 'UPD-CANT-WRITE-DRIVE' | 'UPD-OLDER-THAN-DRIVE' }>
    }

/** `updates:supportDetails`'s argument (PR-6b, T6.10a; §3.5, §5.9): none, or an object of which only an own string
 *  `reference` is read, kept only when it equals one of `SUPPORT_REFERENCE_CODES` byte for byte. Never a path. */
export type SupportDetailsArgument = { readonly reference?: string } | undefined

/** `updates:supportDetails`'s answer (§3.5, §5.9): the block as one ASCII string, every line ending in LF. It never
 *  refuses: on a root that is no prepared drive the drive fields read `not a prepared drive`. */
export interface SupportDetailsAnswer {
  readonly kind: 'details'
  readonly text: string
}

// ---- P7's notice channel (T7.9 part A; record §5.7 "The notice channel", "When a shown notice is logged")

/** The notice channel's codes (§5.7 "The notice channel"), a closed list: PR-6b's notices, the two offers,
 *  `UPD-OLDER-THAN-DRIVE`, `UPD-UPDATED`, the eleven outcome codes and P8's `UPD-APP-DAMAGED` (§6.9). The list itself is
 *  main's (outcome.ts). */
export type UpdateNoticeCode =
  | 'UPD-FILE-DAMAGED-ON-DRIVE'
  | 'UPD-APP-DAMAGED'
  | 'UPD-POLICY-UNREADABLE'
  | 'UPD-AGE-REMINDER'
  | 'UPD-SUPPORT-ENDED'
  | 'UPD-SUPPORT-ENDED-LONG-AGO'
  | 'UPD-MAC-CACHE-COPY'
  | 'UPD-READY'
  | 'UPD-CONTINUE'
  | 'UPD-OLDER-THAN-DRIVE'
  | 'UPD-UPDATED'
  | UpdateOutcomeCode

/** `updates:notice`'s argument (§5.7 "The notice channel"): only own data string properties `event` and `code` are
 *  read; anything else answers `ignored`. Never a path. */
export interface NoticeArgument {
  readonly event: 'shown' | 'closed'
  readonly code: UpdateNoticeCode
}

/** `updates:notice`'s answer: `noted`, or `ignored` (an argument outside the forms, a notice main's reads say does not
 *  hold, a `closed` that does not count). It never refuses. */
export interface NoticeAnswer {
  readonly kind: 'noted' | 'ignored'
}
