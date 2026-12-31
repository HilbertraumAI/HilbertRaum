import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buttonPlace,
  continueOfferMessage,
  formatDay,
  formatSupportMonth,
  handoffRefusalMessage,
  outcomeMessage,
  refusalMessage,
  reminderMessage,
  warningMessage,
  type Translate,
  type UpdateMessage
} from '../../src/renderer/screens/updates/update-messages'
import { localToday } from '../../src/renderer/screens/updates/update-reminders'
import { t, tCount, type MessageKey } from '../../src/shared/i18n'
import { en } from '../../src/shared/i18n/en'
import type { UpdateOffer, UpdatesStatus } from '../../src/shared/updates/import-types'
import type { SystemFloor } from '../../src/shared/updates/types'
import { preparedDrive, updatesStatus } from '../helpers/status'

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
  vi.unstubAllGlobals()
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

// The Linux paragraph (owner 2026-12-29; docs/app-updates.md §5.7 "The start file on Linux"): on Linux the start file is
// `start-hilbertraum.sh`, which GNOME's file manager opens in a text editor on a double-click, so a message whose help
// says "double-click Start HilbertRaum" carries one paragraph more there, and nowhere else.
describe('update texts — the start file on Linux', () => {
  const NOTE = en['updates.notice.linuxStartFile']
  const onSystem = (platform: string): void => {
    vi.stubGlobal('window', { api: { platform } })
  }
  type ContinueOffer = Extract<UpdateOffer, { kind: 'continue' }>
  const BACK: ContinueOffer = { kind: 'continue', version: null, mode: 'back', to: '0.1.66' }
  const BACK_NO_VERSION: ContinueOffer = { ...BACK, to: null }
  const unfinished = (offer: ContinueOffer): UpdatesStatus => updatesStatus({ drive: preparedDrive({ inProgress: true, offer }) })
  const place = (offer: ContinueOffer): UpdateMessage => {
    const shown = buttonPlace(unfinished(offer), EN)
    if (shown?.kind !== 'notice') throw new Error('no line in the import button’s place')
    return shown.message
  }
  const goBack = { version: '0.1.66' }
  const PRESS = { kind: 'back', to: '0.1.66' } as const

  /** Each message whose help says it, by the help's key. */
  const SAYS_IT: Array<[help: MessageKey, message: () => UpdateMessage, params?: Record<string, string>]> = [
    [
      'updates.offer.olderThanDrive.help',
      () => refusalMessage({ code: 'UPD-OLDER-THAN-DRIVE', params: { version: '0.2.0', runningVersion: '0.1.66' } }, EN)
    ],
    ['updates.import.inProgress.help', () => refusalMessage({ code: 'UPD-IN-PROGRESS', params: {} }, EN)],
    ['updates.offer.continue.help', () => continueOfferMessage(EN)],
    ['updates.restart.notDriveApp.help', () => handoffRefusalMessage({ code: 'UPD-NOT-DRIVE-APP', params: {} }, false, EN)],
    ['updates.outcome.timeout.help', () => outcomeMessage({ code: 'UPD-TIMEOUT', version: '0.2.0', params: {} }, '0.1.66', EN)],
    [
      'updates.goBack.notDriveApp.help',
      () => handoffRefusalMessage({ code: 'UPD-NOT-DRIVE-APP', params: {} }, false, EN, PRESS, updatesStatus())
    ],
    [
      'updates.goBack.timeout.help',
      () => outcomeMessage({ code: 'UPD-GO-BACK-TIMEOUT', version: '0.2.0', params: { to: '0.1.66' } }, '0.2.0', EN),
      goBack
    ],
    [
      'updates.goBack.timeout.helpNoVersion',
      () => outcomeMessage({ code: 'UPD-GO-BACK-TIMEOUT', version: '0.2.0', params: { to: null } }, '0.2.0', EN)
    ],
    ['updates.goBack.continue.help', () => continueOfferMessage(EN, BACK)],
    ['updates.goBack.inProgress.help', () => place(BACK), goBack],
    ['updates.goBack.inProgress.helpNoVersion', () => place(BACK_NO_VERSION)]
  ]
  it.each(SAYS_IT)('%s: the paragraph on Linux, none on Windows and macOS', (help, message, params) => {
    onSystem('linux')
    expect(message().help).toBe(t('en', help, params))
    expect(message().startFile).toBe(NOTE)
    for (const other of ['win32', 'darwin']) {
      onSystem(other)
      expect(message().startFile, other).toBeUndefined()
    }
  })

  it('a re-check’s refusal and a refused "Go back" press, which rebuild their message, keep the paragraph', () => {
    onSystem('linux')
    const refusal = { code: 'UPD-OLDER-THAN-DRIVE', params: { version: '0.2.0', runningVersion: '0.1.66' } } as const
    const rebuilt = handoffRefusalMessage(refusal, true, EN, PRESS, updatesStatus())
    expect(rebuilt.text).toBe(en['updates.restart.recheckLead'])
    expect(rebuilt.lead).toBeDefined()
    expect(rebuilt.startFile).toBe(NOTE)
  })

  it('a help that doesn’t name the start file, and UPD-NOT-A-DRIVE’s (left out on purpose), carry none on Linux', () => {
    onSystem('linux')
    expect(refusalMessage({ code: 'UPD-DRIVE-READ-ONLY', params: {} }, EN).startFile).toBeUndefined()
    expect(refusalMessage({ code: 'UPD-NOT-A-DRIVE', params: { runningVersion: '0.1.66' } }, EN).startFile).toBeUndefined()
  })

  // A new text that sends the user to the start file needs the paragraph too, or a reason to go without.
  it('every update text that says "double-click Start HilbertRaum" is a row above, the dialog’s help or left out on purpose', () => {
    const ELSEWHERE: readonly MessageKey[] = [
      // Both dialogs print the paragraph themselves (UpdatesTab.test.tsx, UpdatesGoBack.test.tsx).
      'updates.restart.dialog.help',
      // Stands for everyone who runs a downloaded copy without a prepared drive (owner 2026-12-29).
      'updates.import.notADrive.help',
      // Shown on a Mac only.
      'updates.import.macCacheCopy.help'
    ]
    const saying = (Object.keys(en) as MessageKey[]).filter((key) => key.startsWith('updates.') && /double-click Start HilbertRaum/.test(en[key]))
    expect(saying.sort()).toEqual([...SAYS_IT.map(([help]) => help), ...ELSEWHERE].sort())
  })
})
