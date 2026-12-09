import { supportNotice, type CalendarDate, type SupportNotice, type SupportNoticeCode } from '@shared/updates/support'
import type { UpdatesStatus } from '@shared/updates/import-types'

// The update reminders' one renderer helper (app-update T6.4b; docs/app-updates.md §8.4 "Who reads it", "The
// dismissal's key and form", "Per computer"): Home's notice slot and Settings → Updates both ask it, so both show the
// same notice on the same day, and a "Hide for 6 months" in one hides it in the other. It reads the computer's local
// date from one `new Date()` (never a UTC getter: a UTC date moves the support end and the reminder by a day), the
// dismissals from one localStorage key, and calls the frozen `supportNotice` (F-12) once.
//
// Also the slot's memory of this start: code 29 (the sweep's notice) shows once per start where the user is, on the
// unlock screen or Home (record §3.5 "The sweep's notice, once"). That memory is this module's, never a store: a
// reload or a new start begins again.

/**
 * The localStorage key of the dismissals (record §8.4; listed in repo-hygiene's W-15 row): `JSON.stringify` of an
 * object whose own keys are notice codes, each `{ year, month, day }`, the local date of the last "Hide for 6 months".
 * The profile lives on this computer, so a dismissal is kept here only, for every version and every Kit used here.
 */
export const DISMISSED_REMINDERS_KEY = 'hilbertraum.updates.dismissedReminders'

/** The computer's local calendar date, from one `new Date()`: `getFullYear()`, `getMonth() + 1`, `getDate()`. */
export function localToday(): CalendarDate {
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }
}

/** A plain object: never null, never an array. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The stored value as it parses, or null when there is none, it does not parse, or localStorage throws. */
function readStored(): unknown {
  try {
    const text = window.localStorage.getItem(DISMISSED_REMINDERS_KEY)
    return text === null ? null : (JSON.parse(text) as unknown)
  } catch {
    return null
  }
}

/** Hides whose write failed, kept until the window reloads (record §8.4: "a write that fails keeps it hidden"). */
const hiddenThisWindow: Partial<Record<SupportNoticeCode, CalendarDate>> = {}

/** What a place shows: the notice and the local date it was decided on (the date a hide then stores). */
export interface ShownReminder {
  readonly notice: SupportNotice
  readonly today: CalendarDate
}

/**
 * The one reminder that shows today, or null. The support month counts only on a prepared drive whose stamp reads
 * (`drive.supportEnd.state === 'month'`), so the two support-end notices show on a stamped drive only; the age reminder
 * shows on every copy with a build date. A stored value that is no plain object counts as no dismissal
 * (`supportNotice`'s own rule); this window's failed hides count on top of it.
 */
export function readReminder(status: UpdatesStatus): ShownReminder | null {
  const today = localToday()
  const stored = readStored()
  const dismissed = isPlainObject(stored) || Object.keys(hiddenThisWindow).length > 0
    ? { ...(isPlainObject(stored) ? stored : {}), ...hiddenThisWindow }
    : stored
  const supportMonth =
    status.drive.kind === 'prepared' && status.drive.supportEnd.state === 'month' ? status.drive.supportEnd.month : null
  const notice = supportNotice({
    buildDate: status.buildDate,
    supportMonth,
    today,
    dismissed: dismissed as Parameters<typeof supportNotice>[0]['dismissed']
  })
  return notice === null ? null : { notice, today }
}

/**
 * "Hide for 6 months" on a reminder, with the local date of the click: every own entry of the stored value stays as it
 * stands (another version may keep a fourth code there), the code's entry becomes `today`, and the whole value is
 * written again; a value that does not parse or is no plain object is replaced. A write that fails keeps the reminder
 * hidden in this window; a write that succeeds drops this window's entry for the code, so the stored date counts and
 * the click hides the reminder at once (T6.9b F1b, lens 1 m-1: the window's older date won over it).
 */
export function hideReminder(code: SupportNoticeCode, today: CalendarDate): void {
  const stored = readStored()
  const next = { ...(isPlainObject(stored) ? stored : {}), [code]: { year: today.year, month: today.month, day: today.day } }
  try {
    window.localStorage.setItem(DISMISSED_REMINDERS_KEY, JSON.stringify(next))
    delete hiddenThisWindow[code]
  } catch {
    hiddenThisWindow[code] = today
  }
}

let damagedNoticeClaimed = false

/**
 * True while code 29's claim of this start is still open. A place reads it in its render, so the render that will take
 * the claim (before the browser paints, `UpdateNotice.tsx`) already shows code 29 and never the notice behind it
 * (T6.9b F1b, lens 1 m-3).
 */
export function damagedNoticeOpen(): boolean {
  return !damagedNoticeClaimed
}

/**
 * True for the first place that asks in this start (the unlock screen or Home), false after: code 29 shows once per
 * start where the user is. Settings → Updates does not ask; it shows the notice while the status carries it.
 */
export function claimDamagedNotice(): boolean {
  if (damagedNoticeClaimed) return false
  damagedNoticeClaimed = true
  return true
}
