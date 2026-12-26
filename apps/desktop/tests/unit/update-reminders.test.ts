// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DISMISSED_REMINDERS_KEY,
  hideReminder,
  localToday,
  readReminder
} from '../../src/renderer/screens/updates/update-reminders'
import { preparedDrive, updatesStatus } from '../helpers/status'

// The reminders' one renderer helper (app-update T6.4b; docs/app-updates.md §8.4 "Who reads it", "The dismissal's key
// and form"): the computer's local date from one `new Date()`, the dismissals under one localStorage key, and the one
// `supportNotice` call Home and Settings → Updates share. `supportNotice` itself is frozen and proven by its golden dates
// (updates-support.test.ts); these rows prove what the helper hands it and what it keeps.

/** The zone this worker started in, to put back after a row that moves it (deleting `TZ` does not restore it). */
const START_ZONE = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  process.env.TZ = START_ZONE
  window.localStorage.clear()
})

/** Noon UTC: the same local date from UTC-11 to UTC+11, so a row that does not move the zone reads one date. */
const at = (day: string): void => {
  vi.setSystemTime(new Date(`${day}T12:00:00Z`))
}

const stored = (): unknown => JSON.parse(window.localStorage.getItem(DISMISSED_REMINDERS_KEY) ?? 'null')

describe('the local date (A9: one new Date(), the local getters, never UTC)', () => {
  // 10:30 UTC on 8 December is already 9 December on Kiritimati (UTC+14) and still 7 December in Pago Pago (UTC-11).
  // The build day 2026-06-09 reaches 6 months on 2026-12-09: the reminder shows on the local 9th and not on the 7th,
  // while a UTC date (the 8th) would show it in neither zone.
  it.each([
    ['Pacific/Kiritimati', { year: 2026, month: 12, day: 9 }, { code: 'UPD-AGE-REMINDER', params: { ageMonths: 6 } }],
    ['Pacific/Pago_Pago', { year: 2026, month: 12, day: 7 }, null]
  ])('in %s the reminder follows the local date, not the UTC one', (zone, today, notice) => {
    process.env.TZ = zone
    vi.setSystemTime(new Date('2026-12-08T10:30:00Z'))
    expect(localToday()).toEqual(today)
    expect(readReminder(updatesStatus({ buildDate: '2026-06-09T00:00:00Z' }))?.notice ?? null).toEqual(notice)
  })

  it('"Hide for 6 months" stores the local date it was hidden on', () => {
    process.env.TZ = 'Pacific/Kiritimati'
    vi.setSystemTime(new Date('2026-12-08T10:30:00Z'))
    const shown = readReminder(updatesStatus({ buildDate: '2026-06-09T00:00:00Z' }))
    expect(shown).not.toBeNull()
    hideReminder('UPD-AGE-REMINDER', shown!.today)
    expect(stored()).toEqual({ 'UPD-AGE-REMINDER': { year: 2026, month: 12, day: 9 } })
  })
})

describe('which reminder shows, and where', () => {
  // A build day of 2020-01-15 and 2026-12-08: 82 whole months. A support month on a prepared drive only: with none
  // (a root that is no prepared drive, a DIY drive, an unreadable stamp) the age reminder shows on every copy.
  it.each([
    ['a root that is no prepared drive', 'UPD-AGE-REMINDER', updatesStatus({ buildDate: '2020-01-15T08:00:00Z' })],
    ['a prepared drive with no support month', 'UPD-AGE-REMINDER', updatesStatus({ buildDate: '2020-01-15T08:00:00Z', drive: preparedDrive() })],
    [
      'a prepared drive whose stamp does not read',
      'UPD-AGE-REMINDER',
      updatesStatus({ buildDate: '2020-01-15T08:00:00Z', drive: preparedDrive({ supportEnd: { state: 'unreadable' } }) })
    ],
    [
      'a stamped drive whose support ended',
      'UPD-SUPPORT-ENDED',
      updatesStatus({ buildDate: '2020-01-15T08:00:00Z', drive: preparedDrive({ supportEnd: { state: 'month', month: '2025-06' } }) })
    ],
    [
      'a stamped drive whose support ended more than 3 years ago',
      'UPD-SUPPORT-ENDED-LONG-AGO',
      updatesStatus({ buildDate: '2020-01-15T08:00:00Z', drive: preparedDrive({ supportEnd: { state: 'month', month: '2021-06' } }) })
    ]
  ])('%s: %s', (_title, code, status) => {
    at('2026-12-08')
    expect(readReminder(status)?.notice.code).toBe(code)
  })

  it('a build with no date shows none', () => {
    at('2026-12-08')
    expect(readReminder(updatesStatus({ buildDate: null, drive: preparedDrive({ supportEnd: { state: 'month', month: '2021-06' } }) }))).toBeNull()
  })
})

describe('the dismissal: read (§8.4: whatever does not read counts as no dismissal)', () => {
  const OLD_BUILD = updatesStatus({ buildDate: '2026-01-15T08:00:00Z' })

  it('a dismissal of that code a month ago hides the reminder', () => {
    at('2026-12-08')
    window.localStorage.setItem(DISMISSED_REMINDERS_KEY, JSON.stringify({ 'UPD-AGE-REMINDER': { year: 2026, month: 11, day: 8 } }))
    expect(readReminder(OLD_BUILD)).toBeNull()
  })

  it.each([
    ['no value', null],
    ['a value that does not parse', '{not json'],
    ['an array', JSON.stringify([{ 'UPD-AGE-REMINDER': { year: 2026, month: 11, day: 8 } }])],
    ['a string', JSON.stringify('UPD-AGE-REMINDER')],
    ['null', 'null'],
    ['a dismissal of another code only', JSON.stringify({ 'UPD-SUPPORT-ENDED': { year: 2026, month: 11, day: 8 } })]
  ])('%s: the reminder shows', (_title, value) => {
    at('2026-12-08')
    if (value !== null) window.localStorage.setItem(DISMISSED_REMINDERS_KEY, value)
    expect(readReminder(OLD_BUILD)?.notice).toEqual({ code: 'UPD-AGE-REMINDER', params: { ageMonths: 10 } })
  })

  it('a localStorage that throws: the reminder shows', () => {
    at('2026-12-08')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage refused')
    })
    expect(readReminder(OLD_BUILD)?.notice.code).toBe('UPD-AGE-REMINDER')
  })
})

describe('the dismissal: write (§8.4: every own entry kept, a foreign value replaced)', () => {
  it('keeps every entry it did not set, a later version’s included, and sets its own', () => {
    at('2026-12-08')
    const before = {
      'UPD-SUPPORT-ENDED': { year: 2026, month: 3, day: 1 },
      'UPD-FROM-A-LATER-VERSION': { year: 2027, month: 1, day: 2 }
    }
    window.localStorage.setItem(DISMISSED_REMINDERS_KEY, JSON.stringify(before))
    hideReminder('UPD-AGE-REMINDER', { year: 2026, month: 12, day: 8 })
    expect(stored()).toEqual({ ...before, 'UPD-AGE-REMINDER': { year: 2026, month: 12, day: 8 } })
  })

  it.each([
    ['a value that does not parse', '{not json'],
    ['an array', '[1,2]'],
    ['a number', '42']
  ])('replaces %s', (_title, value) => {
    at('2026-12-08')
    window.localStorage.setItem(DISMISSED_REMINDERS_KEY, value)
    hideReminder('UPD-AGE-REMINDER', { year: 2026, month: 12, day: 8 })
    expect(stored()).toEqual({ 'UPD-AGE-REMINDER': { year: 2026, month: 12, day: 8 } })
  })

  // The window's memory of a failed write lasts until a reload, and a module lives as long: this row dates its hide
  // after every other row's today, and a dismissal dated after today hides nothing, so no other row meets it.
  it('a write that fails keeps the reminder hidden in this window', () => {
    at('2031-05-20')
    const status = updatesStatus({ buildDate: '2026-01-15T08:00:00Z' })
    const shown = readReminder(status)
    expect(shown?.notice.code).toBe('UPD-AGE-REMINDER')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    hideReminder('UPD-AGE-REMINDER', shown!.today)
    expect(window.localStorage.getItem(DISMISSED_REMINDERS_KEY)).toBeNull()
    expect(readReminder(status)).toBeNull()
  })

  // T6.9b F1b (lens 1 m-1; record §8.4: "The click hides the reminder at once"): a hide whose write failed is kept for
  // this window; once its 6 months are over the reminder shows again, and a later hide whose write succeeds must hide
  // it at once, not lose to the window's older date. Like the row above, its dates come after every other row's today,
  // and after that row's hide has run out.
  it('a later hide whose write succeeds hides at once, though an earlier write of this window failed', () => {
    const status = updatesStatus({ buildDate: '2026-01-15T08:00:00Z' })
    at('2032-01-02')
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    hideReminder('UPD-AGE-REMINDER', readReminder(status)!.today)
    expect(readReminder(status)).toBeNull()
    write.mockRestore()

    at('2032-08-03')
    const shown = readReminder(status)
    expect(shown?.notice.code).toBe('UPD-AGE-REMINDER')
    hideReminder('UPD-AGE-REMINDER', shown!.today)
    expect(stored()).toEqual({ 'UPD-AGE-REMINDER': { year: 2032, month: 8, day: 3 } })
    expect(readReminder(status)).toBeNull()
  })
})
