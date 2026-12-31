import { fmtDiskSize } from '@shared/format'
import type { MessageKey, MessageParams, UiLanguage } from '@shared/i18n'
import { UPDATE_ADDRESS } from '@shared/update-address'
import type { SystemFloor, UpdateSystem } from '@shared/updates/types'
import type { CalendarDate, SupportNotice } from '@shared/updates/support'
import type {
  GoBackOutcomeCode,
  HandoffRefusal,
  ImportRefusal,
  ImportRefusalCode,
  ImportWarning,
  OldFileNotice,
  UpdateLastAttempt,
  UpdateOffer,
  UpdateOutcome,
  UpdatesStatus,
  UpdatesUpdated
} from '@shared/updates/import-types'
import type { I18n } from '../../i18n'
import type { GoBackPress } from './staged-facts'

// The update codes' copy (app-update T6.4b; copy deck §3.4, §3.5; docs/app-updates.md §3.7, §5.8): which catalog keys
// a code shows and what fills their placeholders. Every key is written here as a literal (the unused-keys row reads
// them so; a key built from parts would count as unused, blast-radius A11). A code is never translated: the notice
// frame prints it on its reference line as it stands. `{address}` is always `UPDATE_ADDRESS` (record §3.3).

/** The language binding a message is built in: one language throughout. */
export type Translate = Pick<I18n, 't' | 'tCount' | 'lang'>

/** One update notice's copy, as the notice frame shows it (copy deck §3.3). */
export interface UpdateMessage {
  /** The code's full name, for the reference line. */
  readonly code: string
  /** A line above the text, or none: a refused "Go back" press's `updates.goBack.refusedLead` (T7.5b part B; record
   *  §6.10 "The refusals' texts": above the refusal's approved text, help and reference, as `recheckLead` stands). */
  readonly lead?: string
  readonly text: string
  /** A second line under the text (`UPD-DRIVE-FULL`'s sizes, when both are known), or null. */
  readonly detail: string | null
  /** The paragraph under "What you can do". */
  readonly help: string
  /** Linux only, a paragraph under a help that names the start file: which file that is there (`startFileNote`). */
  readonly startFile?: string
}

/** The codes shown with a `.text` and `.help` pair: the import's answers, the sweep's notice, code 33 (PR-6b), and the
 *  hand-off's two refusals of its own that part C shows (T7.1 part C). */
type PairedCode =
  | ImportRefusalCode
  | ImportWarning['code']
  | OldFileNotice['code']
  | 'UPD-FILE-DAMAGED-ON-DRIVE'
  | 'UPD-POLICY-UNREADABLE'
  | 'UPD-NOT-DRIVE-APP'
  | Exclude<UpdateOutcome['code'], GoBackOutcomeCode>
  | 'UPD-UPDATED'
  | 'UPD-CONTINUE'

/** The code-to-key table (copy deck §3.4, codes 1 to 28; §3.5, codes 29 and 33; P7 copy deck §3.3, §3.5, §3.8, the
 *  hand-off's refusals). */
const KEYS = {
  'UPD-NOT-AVAILABLE': { text: 'updates.import.notAvailable.text', help: 'updates.import.notAvailable.help' },
  'UPD-TOO-NEW': { text: 'updates.import.tooNew.text', help: 'updates.import.tooNew.help' },
  'UPD-FILE-DAMAGED': { text: 'updates.import.damaged.text', help: 'updates.import.damaged.help' },
  'UPD-NOT-GENUINE': { text: 'updates.import.notGenuine.text', help: 'updates.import.notGenuine.help' },
  'UPD-UNKNOWN-SIGNER': { text: 'updates.import.unknownSigner.text', help: 'updates.import.unknownSigner.help' },
  'UPD-FOR-NEWER-HILBERTRAUM': {
    text: 'updates.import.forNewerHilbertRaum.text',
    help: 'updates.import.forNewerHilbertRaum.help'
  },
  'UPD-NOT-AN-UPDATE': { text: 'updates.import.notAnUpdate.text', help: 'updates.import.notAnUpdate.help' },
  'UPD-WRONG-CHANNEL': { text: 'updates.import.wrongChannel.text', help: 'updates.import.wrongChannel.help' },
  'UPD-NEEDS-IN-BETWEEN': { text: 'updates.import.needsInBetween.text', help: 'updates.import.needsInBetween.help' },
  'UPD-SAME-OR-OLDER': { text: 'updates.import.sameOrOlder.text', help: 'updates.import.sameOrOlder.help' },
  'UPD-ABOVE-MAX-VERSION': { text: 'updates.import.aboveMaxVersion.text', help: 'updates.import.aboveMaxVersion.help' },
  'UPD-CANT-CHECK-LINUX-FLOOR': {
    text: 'updates.import.cantCheckLinuxFloor.text',
    help: 'updates.import.cantCheckLinuxFloor.help'
  },
  'UPD-OS-TOO-OLD': { text: 'updates.import.osTooOld.text', help: 'updates.import.osTooOld.help' },
  'UPD-OTHER-SYSTEM-FLOOR': { text: 'updates.import.otherSystemFloor.text', help: 'updates.import.otherSystemFloor.help' },
  'UPD-ISSUED-IN-FUTURE': { text: 'updates.import.issuedInFuture.text', help: 'updates.import.issuedInFuture.help' },
  'UPD-OLD-FILE': { text: 'updates.import.oldFile.text', help: 'updates.import.oldFile.help' },
  'UPD-DOWNLOAD-INCOMPLETE': {
    text: 'updates.import.downloadIncomplete.text',
    help: 'updates.import.downloadIncomplete.help'
  },
  'UPD-NO-HELPER': { text: 'updates.import.noHelper.text', help: 'updates.import.noHelper.help' },
  'UPD-PATH-TOO-LONG': { text: 'updates.import.pathTooLong.text', help: 'updates.import.pathTooLong.help' },
  'UPD-DRIVE-READ-ONLY': { text: 'updates.drive.readOnly.text', help: 'updates.drive.readOnly.help' },
  'UPD-FILE-TOO-BIG-FOR-DRIVE': {
    text: 'updates.import.fileTooBigForDrive.text',
    help: 'updates.import.fileTooBigForDrive.help'
  },
  'UPD-CANT-READ-FILE': { text: 'updates.import.cantReadFile.text', help: 'updates.import.cantReadFile.help' },
  'UPD-CANT-WRITE-DRIVE': { text: 'updates.import.cantWriteDrive.text', help: 'updates.import.cantWriteDrive.help' },
  'UPD-IN-PROGRESS': { text: 'updates.import.inProgress.text', help: 'updates.import.inProgress.help' },
  'UPD-POLICY-MANAGED': { text: 'updates.policy.managed.text', help: 'updates.policy.managed.help' },
  'UPD-POLICY-INVALID': { text: 'updates.policy.invalid.text', help: 'updates.policy.invalid.help' },
  'UPD-DRIVE-FULL': { text: 'updates.drive.full.text', help: 'updates.drive.full.help' },
  'UPD-NOT-A-DRIVE': { text: 'updates.import.notADrive.text', help: 'updates.import.notADrive.help' },
  'UPD-SYNCED-FOLDER': { text: 'updates.drive.syncedFolder.text', help: 'updates.drive.syncedFolder.help' },
  // P7 copy deck, code 41 (T7.9 part B; record §5.7 "The older-than-drive notice"): the import's, the discard's and the
  // hand-off's refusal, and the notice in place of the unlock screen (whose title is the gate's own).
  'UPD-OLDER-THAN-DRIVE': { text: 'updates.offer.olderThanDrive.text', help: 'updates.offer.olderThanDrive.help' },
  'UPD-FILE-DAMAGED-ON-DRIVE': {
    text: 'updates.restart.damagedOnDrive.text',
    help: 'updates.restart.damagedOnDrive.help'
  },
  'UPD-POLICY-UNREADABLE': { text: 'updates.policy.unreadable.text', help: 'updates.policy.unreadable.help' },
  'UPD-NOT-DRIVE-APP': { text: 'updates.restart.notDriveApp.text', help: 'updates.restart.notDriveApp.help' },
  // The hand-off's refusal and the outcome notice (T7.9 part C): `.text` and `.help`; `.retry` is the notice's button.
  'UPD-HELPER-BLOCKED': { text: 'updates.outcome.helperBlocked.text', help: 'updates.outcome.helperBlocked.help' },
  // P7 copy deck §3.5 (T7.9 part C; record §5.8 table B.9): the outcome notices of `status.drive.outcome`.
  // `UPD-SYNCED-FOLDER` is the import's refusal above, the same text as an outcome.
  'UPD-FALLBACK': { text: 'updates.outcome.fallback.text', help: 'updates.outcome.fallback.help' },
  'UPD-FALLBACK-AGAIN': { text: 'updates.outcome.fallbackAgain.text', help: 'updates.outcome.fallbackAgain.help' },
  'UPD-WENT-BACK': { text: 'updates.outcome.wentBack.text', help: 'updates.outcome.wentBack.help' },
  'UPD-INCOMPLETE': { text: 'updates.outcome.incomplete.text', help: 'updates.outcome.incomplete.help' },
  'UPD-TIMEOUT': { text: 'updates.outcome.timeout.text', help: 'updates.outcome.timeout.help' },
  'UPD-IO-ERROR': { text: 'updates.outcome.ioError.text', help: 'updates.outcome.ioError.help' },
  'UPD-BLOCKED': { text: 'updates.outcome.blocked.text', help: 'updates.outcome.blocked.help' },
  'UPD-RESTORED': { text: 'updates.outcome.restored.text', help: 'updates.outcome.restored.help' },
  'UPD-UNKNOWN-RESULT': { text: 'updates.outcome.unknownResult.text', help: 'updates.outcome.unknownResult.help' },
  // P7 copy deck §3.7 (T7.5a part B): "Updated to version".
  'UPD-UPDATED': { text: 'updates.outcome.updated.text', help: 'updates.outcome.updated.help' },
  // P7 copy deck §3.4 (T7.9 part C): the offer "Continue the update" as a notice (Home, the unlock card).
  'UPD-CONTINUE': { text: 'updates.offer.continue.text', help: 'updates.offer.continue.help' }
} as const satisfies Record<PairedCode, { readonly text: MessageKey; readonly help: MessageKey }>

/** A system with its version (copy deck §3.4, the three `updates.system` texts). */
const SYSTEM_KEYS = {
  win32: 'updates.system.win32',
  darwin: 'updates.system.darwin',
  linux: 'updates.system.linux'
} as const satisfies Record<UpdateSystem, MessageKey>

/** The order codes 13 and 14 name systems in: Windows, Mac, Linux. */
const SYSTEM_ORDER: readonly UpdateSystem[] = ['win32', 'darwin', 'linux']

/**
 * Which file "Start HilbertRaum" is on Linux, and how to start it; undefined on Windows and macOS, whose start files
 * carry that name. On Linux the file is `start-hilbertraum.sh`; GNOME's file manager opens it in a text editor on a
 * double-click and runs it from its right-click menu, whose entry the text names in GNOME's own words in each language.
 * That entry starts the app inside a Terminal window, and closing the window ends the app (SIGHUP, #964).
 */
export function startFileNote({ t }: Pick<Translate, 't'>): string | undefined {
  const linux = typeof window !== 'undefined' && window.api?.platform === 'linux'
  return linux ? t('updates.notice.linuxStartFile') : undefined
}

/** A message whose help or text names the start file, with the Linux paragraph where it applies. */
export function withStartFileNote(message: UpdateMessage, i18n: Translate): UpdateMessage {
  const startFile = startFileNote(i18n)
  return startFile === undefined ? message : { ...message, startFile }
}

/**
 * The paired codes whose help tells the user to double-click "Start HilbertRaum". `UPD-NOT-A-DRIVE` is left out on
 * purpose (owner 2026-12-29): its line stands for everyone who runs a downloaded copy without a prepared drive.
 */
const NAMES_START_FILE: ReadonlySet<PairedCode> = new Set<PairedCode>([
  'UPD-IN-PROGRESS',
  'UPD-OLDER-THAN-DRIVE',
  'UPD-NOT-DRIVE-APP',
  'UPD-TIMEOUT',
  'UPD-CONTINUE'
])

/** A paired code's message; `{address}` is always filled. */
function paired(code: PairedCode, params: MessageParams, i18n: Translate, detail: string | null = null): UpdateMessage {
  const all = { ...params, address: UPDATE_ADDRESS }
  const message = { code, text: i18n.t(KEYS[code].text, all), detail, help: i18n.t(KEYS[code].help, all) }
  return NAMES_START_FILE.has(code) ? withStartFileNote(message, i18n) : message
}

const DAY_TEXT = /^([0-9]{4})-([0-9]{2})-([0-9]{2})/
const MONTH_TEXT = /^([0-9]{4})-([0-9]{2})$/

/** A calendar day in words in the user's language ("March 12, 2027", "12. März 2027"). */
function dayInWords(year: number, month: number, day: number, lang: UiLanguage): string {
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(lang, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  })
}

/**
 * The day of a `YYYY-MM-DDTHH:MM:SSZ` text (a build date, an update's `issued`), from its first ten characters as the
 * record reads them (a UTC date), in words; the text itself when it does not start with a date.
 */
export function formatDay(text: string, lang: UiLanguage): string {
  const match = DAY_TEXT.exec(text)
  return match === null ? text : dayInWords(Number(match[1]), Number(match[2]), Number(match[3]), lang)
}

/** A stamped support month (`YYYY-MM`) in words: "December 2031", "Dezember 2031". */
export function formatSupportMonth(month: string, lang: UiLanguage): string {
  const match = MONTH_TEXT.exec(month)
  if (match === null) return month
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)).toLocaleDateString(lang, {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC'
  })
}

/** A system with its version: "Windows version 10.0.19045", "macOS 13.0", "Linux with glibc 2.31". */
function systemText(system: UpdateSystem, version: string, { t }: Translate): string {
  return t(SYSTEM_KEYS[system], { version })
}

/** The placeholders a refusal fills from its parameters, beside `{address}`. */
function refusalParams(refusal: ImportRefusal, i18n: Translate): MessageParams {
  switch (refusal.code) {
    case 'UPD-TOO-NEW':
    case 'UPD-UNKNOWN-SIGNER':
    case 'UPD-FOR-NEWER-HILBERTRAUM':
    case 'UPD-CANT-CHECK-LINUX-FLOOR':
    case 'UPD-NOT-A-DRIVE':
      return { runningVersion: refusal.params.runningVersion }
    case 'UPD-NEEDS-IN-BETWEEN':
      return { runningVersion: refusal.params.runningVersion, minUpgradeFrom: refusal.params.minUpgradeFrom }
    case 'UPD-SAME-OR-OLDER':
    case 'UPD-OLDER-THAN-DRIVE':
      return { version: refusal.params.version, runningVersion: refusal.params.runningVersion }
    case 'UPD-ABOVE-MAX-VERSION':
      return { version: refusal.params.version, maxVersion: refusal.params.maxVersion }
    case 'UPD-OS-TOO-OLD': {
      const { runningVersion, system, floor, hostVersion } = refusal.params
      return {
        runningVersion,
        required: systemText(system, floor, i18n),
        installed: systemText(system, hostVersion, i18n)
      }
    }
    default:
      return {}
  }
}

/** A refusal's message: an import's answer, a discard's, or a line in the import button's place. */
export function refusalMessage(refusal: ImportRefusal, i18n: Translate): UpdateMessage {
  if (refusal.code === 'UPD-DRIVE-FULL') {
    const { requiredBytes, freeBytes } = refusal.params
    // A second line only when both sizes are known (after an ENOSPC both are null).
    const sizes =
      requiredBytes !== null && freeBytes !== null
        ? i18n.t('updates.drive.full.sizes', {
            required: fmtDiskSize(requiredBytes, i18n.lang),
            free: fmtDiskSize(freeBytes, i18n.lang)
          })
        : null
    return paired(refusal.code, {}, i18n, sizes)
  }
  return paired(refusal.code, refusalParams(refusal, i18n), i18n)
}

/**
 * A hand-off refusal's message (P7, T7.1 part C; P7 copy deck §3.3, §3.5, §3.8; docs/app-updates.md §5.4 "When it
 * fails", §3.7). The import's codes show as the import shows them, `UPD-OLDER-THAN-DRIVE` among them (T7.9 part B: its
 * notice text, T7.1 part C's F5); kind 1 (code 29) as the sweep's notice; kind 2 (`recheck`) under the lead line
 * `updates.restart.recheckLead`, the verdict's own text as the second line and its help under "What you can do" (the
 * frame prints `text`, then `detail`). The code stays the verdict's own on the reference line.
 *
 * T7.5b part B (record §6.10 "The refusals' texts"; T8.C's deck §3.2): a refused "Go back" press (`goBack`: `back`, or
 * `continue` of a "Go back" left unfinished) shows the lead line `updates.goBack.refusedLead` above the approved text,
 * its help and its reference, except the two refusals with texts of their own and no lead: `UPD-NOT-DRIVE-APP` as
 * `UPD-GO-BACK-NOT-DRIVE-APP` and `UPD-HELPER-BLOCKED` (the cap of three) as `UPD-GO-BACK-BLOCKED`. Both lead and
 * `notDriveApp` name the version gone back to: a press that names none (a `to` line that is not usable) keeps P7's texts.
 * `UPD-IN-PROGRESS` reads as the line in the import button's place does (`inProgressMessage`, `status`).
 */
export function handoffRefusalMessage(
  refusal: HandoffRefusal,
  recheck: boolean,
  i18n: Translate,
  goBack: GoBackPress | null = null,
  status: UpdatesStatus | null = null
): UpdateMessage {
  const { t } = i18n
  if (goBack !== null && refusal.code === 'UPD-NOT-DRIVE-APP' && goBack.to !== null) {
    return withStartFileNote(
      {
        code: 'UPD-GO-BACK-NOT-DRIVE-APP',
        text: t('updates.goBack.notDriveApp.text', { version: goBack.to }),
        detail: null,
        help: t('updates.goBack.notDriveApp.help')
      },
      i18n
    )
  }
  if (goBack !== null && refusal.code === 'UPD-HELPER-BLOCKED') return goBackBlockedMessage(goBack.to, i18n)
  let message: UpdateMessage
  switch (refusal.code) {
    case 'UPD-NOT-DRIVE-APP':
    case 'UPD-HELPER-BLOCKED':
    case 'UPD-FILE-DAMAGED-ON-DRIVE':
      message = paired(refusal.code, {}, i18n)
      break
    case 'UPD-IN-PROGRESS':
      message = status !== null ? inProgressMessage(status, i18n) : refusalMessage(refusal, i18n)
      break
    default:
      message = refusalMessage(refusal, i18n)
  }
  if (recheck) message = { ...message, text: t('updates.restart.recheckLead'), detail: message.text }
  if (goBack === null || goBack.to === null || status === null) return message
  return { ...message, lead: t('updates.goBack.refusedLead', { version: goBack.to, runningVersion: status.runningVersion }) }
}

/** `UPD-GO-BACK-BLOCKED` (T7.5b part B; codes-p8.json `goBackOutcomes`): the outcome, and the cap of three's refusal of
 *  a "Go back" press; `.textNoVersion` when no target was read. */
function goBackBlockedMessage(to: string | null, { t }: Translate): UpdateMessage {
  return {
    code: 'UPD-GO-BACK-BLOCKED',
    text: to !== null ? t('updates.goBack.blocked.text', { version: to }) : t('updates.goBack.blocked.textNoVersion'),
    detail: null,
    help: t('updates.goBack.blocked.help')
  }
}

/**
 * `UPD-IN-PROGRESS` (record §5.7 "Where the offers show"): the import's line, or, while the unfinished apply is a "Go
 * back" (`offer.mode` `back`), its variant `updates.goBack.inProgress.*` under the same code, whose help names "Continue
 * going back to version {n}" (`.helpNoVersion` when `to` is null). T7.5b part B.
 */
function inProgressMessage(status: UpdatesStatus, i18n: Translate): UpdateMessage {
  const offer = status.drive.kind === 'prepared' ? status.drive.offer : null
  if (offer?.kind !== 'continue' || offer.mode !== 'back') return refusalMessage({ code: 'UPD-IN-PROGRESS', params: {} }, i18n)
  const { t } = i18n
  return withStartFileNote(
    {
      code: 'UPD-IN-PROGRESS',
      text: t('updates.goBack.inProgress.text'),
      detail: null,
      help: offer.to !== null ? t('updates.goBack.inProgress.help', { version: offer.to }) : t('updates.goBack.inProgress.helpNoVersion')
    },
    i18n
  )
}

/**
 * The systems of code 14, each with its floor, as a list in the user's language, Windows first: the `unit` list (the
 * copy deck's comma list), or the `conjunction` list where the `unit` list separates its items with whitespace alone.
 */
function systemsList(floors: readonly SystemFloor[], i18n: Translate): string {
  const named = [...floors]
    .sort((a, b) => SYSTEM_ORDER.indexOf(a.system) - SYSTEM_ORDER.indexOf(b.system))
    .map((entry) => systemText(entry.system, entry.floor, i18n))
  const unit = new Intl.ListFormat(i18n.lang, { style: 'long', type: 'unit' })
  // CLDR 48's `unit` list for tr and ru has no separator, only a space (Δ-106). Decided from the formatter's own
  // output, not from a list of languages; `trim` removes every Unicode space, U+00A0 included.
  const bare = unit.formatToParts(named).some((part) => part.type === 'literal' && part.value.trim() === '')
  return (bare ? new Intl.ListFormat(i18n.lang, { style: 'long', type: 'conjunction' }) : unit).format(named)
}

/** A warning on an accepted file (codes 14 and 15): while it is copied, and on the prepared update's card. */
export function warningMessage(warning: ImportWarning, i18n: Translate): UpdateMessage {
  return warning.code === 'UPD-ISSUED-IN-FUTURE'
    ? paired(warning.code, { date: formatDay(warning.params.issued, i18n.lang) }, i18n)
    : paired(warning.code, { systems: systemsList(warning.params.floors, i18n) }, i18n)
}

/** The old-file question (code 16). */
export function oldFileMessage(notice: OldFileNotice, i18n: Translate): UpdateMessage {
  return paired(notice.code, { date: formatDay(notice.params.issued, i18n.lang) }, i18n)
}

/** The sweep's notice (code 29): the prepared update was found damaged on the drive at this start. */
export function damagedOnDriveMessage(i18n: Translate): UpdateMessage {
  return paired('UPD-FILE-DAMAGED-ON-DRIVE', {}, i18n)
}

/** Code 33: the drive's policy file is missing or does not read (`status.drive.policy.file === 'unreadable'`, CF-29). */
export function policyUnreadableMessage(i18n: Translate): UpdateMessage {
  return paired('UPD-POLICY-UNREADABLE', {}, i18n)
}

/**
 * Code 23 while `updates/` is no real folder (record §3.7): code 23's text, and in place of its help, whose advice on a
 * disconnected or write-protected drive does not fit, the text that names the cause. The reference stays code 23's.
 */
function folderNotRealMessage(i18n: Translate): UpdateMessage {
  return {
    code: 'UPD-CANT-WRITE-DRIVE',
    text: i18n.t('updates.import.cantWriteDrive.text'),
    detail: null,
    help: i18n.t('updates.drive.folderNotReal')
  }
}

/**
 * Code 34, the macOS notice (app-update T6.12; F-21, W-58; record §3.6 "The macOS notice's values"): a Mac copy started
 * from the start file's cache folder with no drive root. The gate shows it in place of the unlock or the create screen,
 * its help open and its reference line without the copy button (record §3.7). No `PairedCode`: it is no import answer.
 */
export function macCacheCopyMessage({ t }: Translate): UpdateMessage {
  return {
    code: 'UPD-MAC-CACHE-COPY',
    text: t('updates.import.macCacheCopy.text'),
    detail: null,
    help: t('updates.import.macCacheCopy.help')
  }
}

/** A reminder (codes 30 to 32, record §8.4), its address `{address}/from/{runningVersion}` (record §3.3). */
export function reminderMessage(
  notice: SupportNotice,
  today: CalendarDate,
  runningVersion: string,
  { t, tCount, lang }: Translate
): UpdateMessage {
  const address = { address: UPDATE_ADDRESS, runningVersion }
  switch (notice.code) {
    case 'UPD-AGE-REMINDER':
      return {
        code: notice.code,
        text: tCount('updates.reminder.age.text', notice.params.ageMonths, address),
        detail: null,
        help: t('updates.reminder.age.help', { runningVersion })
      }
    case 'UPD-SUPPORT-ENDED':
      return {
        code: notice.code,
        text: t('updates.reminder.supportEnded.text', {
          ...address,
          supportEnd: formatSupportMonth(notice.params.supportEnd, lang)
        }),
        detail: null,
        help: t('updates.reminder.supportEnded.help', { runningVersion })
      }
    case 'UPD-SUPPORT-ENDED-LONG-AGO':
      // `{count}` is whole years: the code's count of months divided by 12, rounded down (copy deck, code 32).
      return {
        code: notice.code,
        text: tCount('updates.reminder.supportEndedLongAgo.text', Math.floor(notice.params.ageMonths / 12), {
          ...address,
          today: dayInWords(today.year, today.month, today.day, lang),
          supportEnd: formatSupportMonth(notice.params.supportEnd, lang)
        }),
        detail: null,
        help: t('updates.reminder.supportEndedLongAgo.help', { runningVersion })
      }
  }
}

/**
 * An outcome notice (T7.9 part C; P7 copy deck §3.5; record §5.8 table B.9): `{version}` the line's version,
 * `{runningVersion}` the running one, `{code}` the line's own code for `UPD-UNKNOWN-RESULT` (a technical word, never
 * translated), `{address}` as every paired code.
 */
export function outcomeMessage(outcome: UpdateOutcome, runningVersion: string, i18n: Translate): UpdateMessage {
  const params: MessageParams = { version: outcome.version, runningVersion }
  const { t } = i18n
  // T7.5b part B (record §5.8 "F-20 (P8 adds)", codes-p8.json `goBackOutcomes`): a reverse apply's outcome names the
  // version it goes back to, `to`, as `{version}`, and the line's own version as `{runningVersion}`; `.textNoVersion`
  // (and the timeout's `.helpNoVersion`) where no `to` was read.
  switch (outcome.code) {
    case 'UPD-UNKNOWN-RESULT':
      return paired(outcome.code, { ...params, code: outcome.params.code }, i18n)
    case 'UPD-GO-BACK-BLOCKED':
      return goBackBlockedMessage(outcome.params.to, i18n)
    case 'UPD-GO-BACK-IO-ERROR':
      return {
        code: outcome.code,
        text: t('updates.goBack.ioError.text', { version: outcome.params.to, runningVersion: outcome.version }),
        detail: null,
        help: t('updates.goBack.ioError.help', { version: outcome.params.to })
      }
    case 'UPD-GO-BACK-TIMEOUT': {
      const to = outcome.params.to
      return withStartFileNote(
        {
          code: outcome.code,
          text: to !== null ? t('updates.goBack.timeout.text', { version: to }) : t('updates.goBack.timeout.textNoVersion'),
          detail: null,
          help: to !== null ? t('updates.goBack.timeout.help', { version: to }) : t('updates.goBack.timeout.helpNoVersion')
        },
        i18n
      )
    }
    case 'UPD-GO-BACK-SYNCED':
      return {
        code: outcome.code,
        text: t('updates.goBack.synced.text', { version: outcome.params.to, runningVersion: outcome.version }),
        detail: null,
        help: t('updates.goBack.synced.help')
      }
    default:
      return paired(outcome.code, params, i18n)
  }
}

/** The systems by their short names in `UPD-APP-DAMAGED` (P8 copy deck: "Windows, Mac, Linux"), the same in every
 *  language. */
const SYSTEM_SHORT_NAMES = { win32: 'Windows', darwin: 'Mac', linux: 'Linux' } as const satisfies Record<UpdateSystem, string>

/**
 * `UPD-APP-DAMAGED` (T8.3; record §6.9 "The re-verification (2a)"; P8 copy deck): `{systems}` the damaged systems in
 * the order Windows, Mac, Linux, joined as the UI language joins a list. Its help is the two steps
 * (`updates.outcome.appDamaged.help`) while "Go back" to `goBack.version` is offered, else
 * `updates.outcome.appDamaged.helpNoGoBack`.
 */
export function appDamagedMessage(systems: readonly UpdateSystem[], goBack: { readonly version: string } | null, runningVersion: string, i18n: Translate): UpdateMessage {
  const { t, lang } = i18n
  const names = SYSTEM_ORDER.filter((system) => systems.includes(system)).map((system) => SYSTEM_SHORT_NAMES[system])
  const text = t('updates.outcome.appDamaged.text', { systems: new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(names) })
  const help =
    goBack !== null
      ? t('updates.outcome.appDamaged.help', { version: goBack.version, runningVersion, address: UPDATE_ADDRESS })
      : t('updates.outcome.appDamaged.helpNoGoBack')
  return { code: 'UPD-APP-DAMAGED', text, detail: null, help }
}

/** "Updated to version" (T7.5a part B; P7 copy deck §3.7; record §5.7 "`UPD-UPDATED`"): `{version}` the confirmed one. */
export function updatedMessage(updated: UpdatesUpdated, i18n: Translate, withNews = false): UpdateMessage {
  const message = paired('UPD-UPDATED', { version: updated.version }, i18n)
  // App-update T8.10 (record §6.9, G-18): the "After the update" card's part (1) when the card names something to
  // download or install: `.helpWithNews` in place of `.help`.
  return withNews ? { ...message, help: i18n.t('updates.outcome.updated.helpWithNews', { version: updated.version }) } : message
}

/**
 * `UPD-UPDATED`'s summary line (record §5.7 "`UPD-UPDATED`"; §2.4; #1095): the window's own language's text, else
 * `en`'s, else none. Main never picks the language.
 */
export function updatedSummary(updated: UpdatesUpdated, lang: UiLanguage): string | null {
  const summary = updated.summary
  if (summary === null) return null
  const own = Object.hasOwn(summary, lang) ? summary[lang] : undefined
  if (typeof own === 'string') return own
  const en = Object.hasOwn(summary, 'en') ? summary.en : undefined
  return typeof en === 'string' ? en : null
}

/**
 * The offer "Continue the update" as a notice (T7.9 part C; P7 copy deck §3.4): Home and the unlock card. T7.5b part B
 * (record §5.7 `offer` (P8 adds), "Where the offers show"; offers-p8.json `matrix`): a "Go back" left unfinished
 * (`mode` `back`) shows the go-back text naming `to` (`.textNoVersion` when null) and its help, under the same code.
 */
export function continueOfferMessage(i18n: Translate, offer: Extract<UpdateOffer, { kind: 'continue' }> | null = null): UpdateMessage {
  if (offer?.mode !== 'back') return paired('UPD-CONTINUE', {}, i18n)
  const { t } = i18n
  return withStartFileNote(
    {
      code: 'UPD-CONTINUE',
      text: offer.to !== null ? t('updates.goBack.continue.text', { version: offer.to }) : t('updates.goBack.continue.textNoVersion'),
      detail: null,
      help: t('updates.goBack.continue.help')
    },
    i18n
  )
}

/**
 * The offer "Restart and update" as a notice (T7.1 part C's texts; P7 copy deck §3.1): Home and the unlock card show the
 * second help, `.helpNoDiscard`, since "Don't install this update" does not stand there (record §5.7 `offer`).
 */
export function readyOfferMessage(version: string, help: 'help' | 'noDiscard', { t }: Translate): UpdateMessage {
  return {
    code: 'UPD-READY',
    text: t('updates.offer.ready.text', { version }),
    detail: null,
    help: t(help === 'help' ? 'updates.offer.ready.help' : 'updates.offer.ready.helpNoDiscard')
  }
}

/** "Last update attempt"'s text per `last-result.txt` code (record §5.7 "'Last update attempt'"; codes.json
 *  `lastAttempt.byCode`); any other code reads `updates.lastAttempt.unknown`. */
const LAST_ATTEMPT_KEYS: Readonly<Record<string, MessageKey>> = {
  applied: 'updates.lastAttempt.applied',
  fallback: 'updates.lastAttempt.fallback',
  'went-back': 'updates.lastAttempt.wentBack',
  incomplete: 'updates.lastAttempt.incomplete',
  timeout: 'updates.lastAttempt.timeout',
  'io-error': 'updates.lastAttempt.ioError',
  'synced-folder': 'updates.lastAttempt.syncedFolder',
  'helper-blocked': 'updates.lastAttempt.helperBlocked',
  blocked: 'updates.lastAttempt.blocked',
  restored: 'updates.lastAttempt.restored'
}

/**
 * The text of "Last update attempt" (T7.9 part C; record §5.7 "'Last update attempt'"; P7 copy deck §3.5): one text per
 * code with `{version}` the line's version (the deck's name), `updates.lastAttempt.unknown` with `{code}` for any other
 * code, and `updates.lastAttempt.none` for null. The line's code is never translated.
 */
export function lastAttemptText(lastAttempt: UpdateLastAttempt | null, { t }: Translate): string {
  if (lastAttempt === null) return t('updates.lastAttempt.none')
  const { code, version } = lastAttempt
  // T7.5b part B (record §5.7 "'Last update attempt'" (P8 adds); codes-p8.json `lastAttempt.byCode`): a reverse apply's
  // line of these four codes reads its go-back text, `{runningVersion}` the line's version; any other code as before.
  const back = lastAttempt.mode === 'back' && Object.hasOwn(GO_BACK_LAST_ATTEMPT_KEYS, code) ? GO_BACK_LAST_ATTEMPT_KEYS[code] : undefined
  if (back !== undefined) return t(back, { runningVersion: version })
  const key = Object.hasOwn(LAST_ATTEMPT_KEYS, code) ? LAST_ATTEMPT_KEYS[code] : undefined
  return key === undefined ? t('updates.lastAttempt.unknown', { version, code }) : t(key, { version })
}

/** "Last update attempt"'s text of a reverse apply's line (`mode` `back`), per code (codes-p8.json `lastAttempt`). */
const GO_BACK_LAST_ATTEMPT_KEYS: Readonly<Record<string, MessageKey>> = {
  'helper-blocked': 'updates.lastAttempt.goBackBlocked',
  'io-error': 'updates.lastAttempt.goBackIoError',
  timeout: 'updates.lastAttempt.goBackTimeout',
  'synced-folder': 'updates.lastAttempt.goBackSynced'
}

/** What stands in the import button's place: a refusal's line with its code, or the drive check's text. */
export type ButtonPlace = { readonly kind: 'notice'; readonly message: UpdateMessage } | { readonly kind: 'sweeping' }

/**
 * The one line that stands in the import button's place when no import can run here, or null when the button is
 * offered: the first in the import's own order (record §3.7): `UPD-NOT-AVAILABLE`, `UPD-NOT-A-DRIVE`,
 * `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID`, `UPD-CANT-WRITE-DRIVE` while `updates/` is no real folder,
 * `UPD-IN-PROGRESS`; after these the drive check's text while `sweeping` holds.
 */
export function buttonPlace(status: UpdatesStatus, i18n: Translate): ButtonPlace | null {
  const notice = (message: UpdateMessage): ButtonPlace => ({ kind: 'notice', message })
  if (!status.available) return notice(refusalMessage({ code: 'UPD-NOT-AVAILABLE', params: {} }, i18n))
  const drive = status.drive
  if (drive.kind === 'none') {
    return notice(refusalMessage({ code: 'UPD-NOT-A-DRIVE', params: { runningVersion: status.runningVersion } }, i18n))
  }
  if (drive.policy.install === 'managed') return notice(refusalMessage({ code: 'UPD-POLICY-MANAGED', params: {} }, i18n))
  if (drive.policy.install === 'invalid') return notice(refusalMessage({ code: 'UPD-POLICY-INVALID', params: {} }, i18n))
  if (drive.updatesFolder === 'not-real') return notice(folderNotRealMessage(i18n))
  // T7.5b part B: the go-back variant while the unfinished apply is a "Go back" (`inProgressMessage`).
  if (drive.inProgress) return notice(inProgressMessage(status, i18n))
  if (drive.sweeping) return { kind: 'sweeping' }
  return null
}
