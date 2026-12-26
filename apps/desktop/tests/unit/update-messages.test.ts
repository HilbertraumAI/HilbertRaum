import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatDay,
  formatSupportMonth,
  reminderMessage,
  warningMessage,
  type Translate
} from '../../src/renderer/screens/updates/update-messages'
import { localToday } from '../../src/renderer/screens/updates/update-reminders'
import { t, tCount } from '../../src/shared/i18n'
import type { SystemFloor } from '../../src/shared/updates/types'

// The update texts' dates and lists (app-update T6.4b, T6.6 step L; copy deck codes 14, 30 to 32; docs/app-updates.md
// §8.4 "The build day", "Parameters"). T6.9b lens 1 m-7 found three changes that every row passed: a day or a month
// printed in the process's own zone (one step early west of UTC: no row ran there), code 32's `{today}` taken from
// the UTC date of now instead of the local date handed in, and code 14's systems in the order main handed them. The
// rows here hold each, west of UTC where the zone matters (the zone is set in the row, as update-reminders.test.ts
// does, and put back after it).

/** The zone this worker started in, to put back after a row that moves it (deleting `TZ` does not restore it). */
const START_ZONE = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone

afterEach(() => {
  vi.useRealTimers()
  process.env.TZ = START_ZONE
})

/** English, as the renderer's `I18nProvider` binds it (`renderer/i18n.tsx`). */
const EN: Translate = {
  lang: 'en',
  t: (key, params) => t('en', key, params),
  tCount: (keyBase, count, params) => tCount('en', keyBase, count, params)
}

describe('update texts — dates and lists (T6.9b F1b, lens 1 m-7)', () => {
  // Record §8.4 "The build day": a build date's day is its first ten characters, a UTC date; a support month is the
  // stamp's `YYYY-MM`. Both print as written, whatever this computer's zone: at midnight UTC it is still the day
  // before in Los Angeles, so a day printed in the process's zone would read one step early there.
  it('west of UTC, a build day and a support month print as the text holds them', () => {
    process.env.TZ = 'America/Los_Angeles'
    expect(formatDay('2027-03-12T00:30:00Z', 'en')).toBe('March 12, 2027')
    expect(formatSupportMonth('2031-12', 'en')).toBe('December 2031')
  })

  // Code 32 shows "this computer's date" (record §8.4 "Parameters"): the local date the place took, never the UTC
  // date of now. At 03:00 UTC on 9 December it is still 8 December in Los Angeles.
  it('code 32’s {today} is the local date handed in, where the UTC date is already the next day', () => {
    process.env.TZ = 'America/Los_Angeles'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-09T03:00:00Z'))
    const today = localToday()
    expect(today).toEqual({ year: 2026, month: 12, day: 8 })
    const text = reminderMessage(
      { code: 'UPD-SUPPORT-ENDED-LONG-AGO', params: { supportEnd: '2021-06', ageMonths: 83 } },
      today,
      '0.1.66',
      EN
    ).text
    expect(text.startsWith('According to this computer’s date (December 8, 2026), this version of HilbertRaum is 6 years old')).toBe(
      true
    )
  })

  // Copy deck code 14: the systems in the order Windows, Mac, Linux, whatever order the warning's floors come in.
  it('code 14 names the systems Windows, Mac, Linux, though the floors come in another order', () => {
    const floors: SystemFloor[] = [
      { system: 'linux', floor: '2.31' },
      { system: 'darwin', floor: '13.0' },
      { system: 'win32', floor: '10.0.19045' }
    ]
    expect(warningMessage({ code: 'UPD-OTHER-SYSTEM-FLOOR', params: { floors } }, EN).text).toBe(
      'After this update, HilbertRaum on this drive needs at least: Windows version 10.0.19045, macOS 13.0, Linux with ' +
        'glibc 2.31. A computer with an older system can’t start the new version from this drive.'
    )
  })
})
