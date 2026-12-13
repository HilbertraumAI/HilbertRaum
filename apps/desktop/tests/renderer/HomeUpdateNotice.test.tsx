// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PreloadApi } from '../../src/preload'
import { __resetSupportCopyForTests } from '../../src/renderer/screens/updates/SupportCopy'
import { DISMISSED_REMINDERS_KEY } from '../../src/renderer/screens/updates/update-reminders'
import { t, type MessageKey, type UiLanguage } from '../../src/shared/i18n'
import type { HandoffAnswer, SupportDetailsAnswer, UpdateOutcome, UpdatesStatus } from '../../src/shared/updates/import-types'
import { deferred } from '../helpers/deferred'
import { renderHome, stubHomeApi } from '../helpers/home-screen'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { MAY_SHOW_STANDING, outcomeOf, preparedDrive, readyDrive, standingStatus, updatesStatus, type NoticeStanding } from '../helpers/status'

// Home's update notice slot (app-update T6.4b; copy deck §3.3; docs/app-updates.md §5.7 "One notice at a time", §8.4
// "Where the notices show"): the reminders, and once per start the sweep's notice (code 29); never code 33, which is
// Settings → Updates' only. A status read that fails leaves Home as it is with no notice (blast-radius A4).

/** Noon UTC on 8 December 2026: the same local date wherever CI runs (UTC-11 to UTC+11). */
const NOW = '2026-12-08T12:00:00Z'
/** A build day 10 whole months before NOW. */
const BUILD_DATE = '2026-01-15T08:00:00Z'

const AGE_TEXT =
  'According to this computer’s date, this version of HilbertRaum is 10 months old. Newer versions, if there are any, ' +
  'are listed at https://update-address.invalid/from/0.0.0-test.'
const DAMAGED_TEXT =
  'The update that was prepared on this drive is damaged or incomplete, so it can’t be installed. Your workspace is unchanged.'
const POLICY_UNREADABLE_TEXT =
  'This drive’s policy file (config/policy.json) is missing or can’t be read. Updates can still be installed.'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  window.localStorage.clear()
})

function homeWith(status: UpdatesStatus): void {
  stubHomeApi({ updatesStatus: vi.fn(async () => status) })
  renderHome()
}

describe('Home — the update notice slot (T6.4b)', () => {
  it('a reminder shows in the notice frame, its help closed, and "Hide for 6 months" hides it on this computer', async () => {
    const user = userEvent.setup()
    homeWith(updatesStatus({ buildDate: BUILD_DATE }))

    expect(await screen.findByText(AGE_TEXT)).toBeVisible()
    expect(screen.getByText('What you can do')).toBeVisible()
    expect(
      screen.getByText(
        'Open that address in a browser, on any device, and look for a version newer than yours (0.0.0-test). If there is ' +
          'one, follow the steps on that page. If this computer’s date is wrong, correct it in this computer’s settings.'
      )
    ).not.toBeVisible()
    expect(
      screen.getByText(
        'More help: https://update-address.invalid. If that page can’t be reached, use https://github.com/HilbertraumAI/HilbertRaum/releases.'
      )
    ).not.toBeVisible()
    expect(screen.getByText('Details for support')).toBeVisible()
    expect(screen.getByText('Reference: UPD-AGE-REMINDER')).not.toBeVisible()
    // A reminder closes with its own button, not with the ✕ of the other notices.
    expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Hide for 6 months' }))
    expect(screen.queryByText(AGE_TEXT)).not.toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem(DISMISSED_REMINDERS_KEY) ?? 'null')).toEqual({
      'UPD-AGE-REMINDER': { year: 2026, month: 12, day: 8 }
    })
  })

  // The claim lasts for this start (the module's life): this is the one row of the file that shows code 29.
  it('the sweep’s notice (code 29) shows once per start, before a reminder; its ✕ shows the reminder behind it', async () => {
    const user = userEvent.setup()
    const status = updatesStatus({
      buildDate: BUILD_DATE,
      drive: preparedDrive({ notice: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} } })
    })
    homeWith(status)
    expect(await screen.findByText(DAMAGED_TEXT)).toBeVisible()
    expect(screen.queryByText(AGE_TEXT)).not.toBeInTheDocument()
    expect(screen.getByText('Reference: UPD-FILE-DAMAGED-ON-DRIVE')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(await screen.findByText(AGE_TEXT)).toBeVisible()
    expect(screen.queryByText(DAMAGED_TEXT)).not.toBeInTheDocument()

    // Home again in the same start (a lock, another screen): the status still carries the notice; Home shows it no more.
    cleanup()
    homeWith(status)
    expect(await screen.findByText(AGE_TEXT)).toBeVisible()
    expect(screen.queryByText(DAMAGED_TEXT)).not.toBeInTheDocument()
  })

  // T6.9b F1a (review-4 D-1 point 5, D-2 point 3; T6.8's A2, lens 1 m-6): the slot says nothing at mount (a notice that
  // stands when Home opens is page content) and the notice itself is no live region; "Hide for 6 months" on the last
  // notice hands the focus to the slot, which stays in its place (`tabIndex={-1}`), so the next Tab goes on from there.
  it('the slot says nothing at mount; after “Hide for 6 months” on the last notice the slot takes the focus', async () => {
    const user = userEvent.setup()
    homeWith(updatesStatus({ buildDate: BUILD_DATE }))
    const notice = (await screen.findByText(AGE_TEXT)).closest('.banner') as HTMLElement
    expect(notice).not.toHaveAttribute('role')
    const slot = notice.parentElement as HTMLElement
    const region = slot.querySelector('[role="status"].sr-only')
    expect(region).toBeEmptyDOMElement()

    await user.click(screen.getByRole('button', { name: 'Hide for 6 months' }))
    expect(screen.queryByText(AGE_TEXT)).not.toBeInTheDocument()
    expect(slot).toBeInTheDocument()
    expect(slot).toHaveAttribute('tabindex', '-1')
    expect(document.activeElement).toBe(slot)
    expect(region).toBeEmptyDOMElement()
  })

  it('the policy file notice (code 33) never shows on Home: the reminder does', async () => {
    homeWith(
      updatesStatus({
        buildDate: BUILD_DATE,
        drive: preparedDrive({ policy: { install: 'allowed', maxVersion: null, file: 'unreadable' } })
      })
    )
    expect(await screen.findByText(AGE_TEXT)).toBeVisible()
    expect(screen.queryByText(POLICY_UNREADABLE_TEXT)).not.toBeInTheDocument()
  })

  it('on a stamped drive whose support ended, the support-end notice names the month in words', async () => {
    homeWith(
      updatesStatus({
        buildDate: '2024-01-15T08:00:00Z',
        drive: preparedDrive({ supportEnd: { state: 'month', month: '2025-06' } })
      })
    )
    expect(
      await screen.findByText(
        'According to this computer’s date, the support period stated at purchase has ended: it ran until the end of ' +
          'June 2025. HilbertRaum keeps working as it is. Newer versions, if there are any, are listed at ' +
          'https://update-address.invalid/from/0.0.0-test.'
      )
    ).toBeVisible()
    expect(screen.getByText('Reference: UPD-SUPPORT-ENDED')).toBeInTheDocument()
  })

  it('a status read that fails leaves Home exactly as a calm status does: no notice', async () => {
    /** Home once every mount read has answered: its text. */
    const settledText = async (): Promise<string> => {
      await screen.findByRole('heading', { level: 1 })
      await waitFor(() => {
        for (const read of ['getAppStatus', 'listDocuments', 'listKnowledgePacks', 'runPreflight', 'getMovedDriveNotice', 'updatesStatus'] as const) {
          expect(window.api[read]).toHaveBeenCalled()
        }
      })
      await act(async () => {})
      return document.body.textContent ?? ''
    }
    homeWith(updatesStatus())
    const calm = await settledText()
    cleanup()

    stubHomeApi({
      updatesStatus: vi.fn(async () => {
        throw new Error("No handler registered for 'updates:status'")
      })
    })
    renderHome()
    const failed = await settledText()
    expect(failed).toBe(calm)
    expect(failed).not.toMatch(/What you can do|Reference: UPD-|isn’t possible right now/)
  })

  // T6.9b F1b (lens 1 m-2; record §8.4: the entry is "the local date of the last 'Hide for 6 months'"): the date of the
  // click, not of the notice's last render. Home stood open while the date moved on (left open for weeks, or a date that
  // was wrong and has been corrected).
  it('“Hide for 6 months” stores the date of the click, not the date Home showed the reminder on', async () => {
    const user = userEvent.setup()
    homeWith(updatesStatus({ buildDate: BUILD_DATE }))
    expect(await screen.findByText(AGE_TEXT)).toBeVisible()
    vi.setSystemTime(new Date('2027-01-20T12:00:00Z'))
    await user.click(screen.getByRole('button', { name: 'Hide for 6 months' }))
    expect(JSON.parse(window.localStorage.getItem(DISMISSED_REMINDERS_KEY) ?? 'null')).toEqual({
      'UPD-AGE-REMINDER': { year: 2027, month: 1, day: 20 }
    })
    expect(screen.queryByText(AGE_TEXT)).not.toBeInTheDocument()
  })
})

// App-update T6.9b F3 (the re-check of the fix round, `recheck.md` m-4 (a), (b), (c)): three rules of F1b that no row
// held. The slot says nothing for the notice that stands when Home opens (D-1 point 5): read once the region's two
// animation frames have passed. Home reads the status again every 250 ms while the drive check runs (lens 1 m-5) and no
// more once it has ended, and never after Home is gone (with vitest's clock, so the absence of a read is seen at once).
describe('Home — the slot at its first status, and the status reads (T6.9b F3)', () => {
  /** Three animation frames: a region speaks two frames after a change. */
  const threeFrames = (): Promise<void> =>
    act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    })

  it('the slot says nothing for the notice that stands when Home opens, three frames on', async () => {
    homeWith(updatesStatus({ buildDate: BUILD_DATE }))
    const notice = (await screen.findByText(AGE_TEXT)).closest('.banner') as HTMLElement
    const region = (notice.parentElement as HTMLElement).querySelector('[role="status"].sr-only')
    expect(region).not.toBeNull()
    await threeFrames()
    expect(region).toBeEmptyDOMElement()
  })

  describe('on vitest’s clock', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      vi.setSystemTime(new Date(NOW))
    })

    /** Moves the clock on in steps of 10 ms, each in its own `act`, so Home draws after each step as a window would. */
    async function step(ms: number): Promise<void> {
      for (let left = ms; left > 0; left -= 10) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(Math.min(10, left))
        })
      }
      if (ms === 0) await act(async () => {})
    }

    const CHECKING_DRIVE = updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive({ sweeping: true }) })
    const CHECKED_DRIVE = updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive() })

    it('Home reads every 250 ms while the drive check runs, and no more once it has ended', async () => {
      let current = CHECKING_DRIVE
      const reads = vi.fn(async () => current)
      stubHomeApi({ updatesStatus: reads })
      renderHome()
      await step(0)
      expect(reads).toHaveBeenCalledTimes(1)
      await step(250)
      expect(reads).toHaveBeenCalledTimes(2)
      current = CHECKED_DRIVE
      await step(250)
      expect(reads).toHaveBeenCalledTimes(3)
      await step(2000)
      expect(reads).toHaveBeenCalledTimes(3)
    })

    it.each(['with its next read waiting', 'with a read under way'])('no read after Home is gone, %s', async (when) => {
      const second = deferred<UpdatesStatus>()
      const reads = vi
        .fn<() => Promise<UpdatesStatus>>()
        .mockResolvedValueOnce(CHECKING_DRIVE)
        .mockImplementationOnce(() => second.promise)
        .mockResolvedValue(CHECKING_DRIVE)
      stubHomeApi({ updatesStatus: reads })
      renderHome()
      await step(0)
      expect(reads).toHaveBeenCalledTimes(1)
      const underWay = when === 'with a read under way'
      if (underWay) {
        await step(250)
        expect(reads).toHaveBeenCalledTimes(2)
      }
      cleanup()
      second.resolve(CHECKING_DRIVE)
      await step(2000)
      expect(reads).toHaveBeenCalledTimes(underWay ? 2 : 1)
    })
  })
})

// T6.9b F1b: rows that need code 29's once-per-start claim still open. The claim lives as long as its module
// (`update-reminders.ts`), and this file's code 29 row above uses it, so each row here is a new start of the renderer:
// its modules loaded again (React and the testing library are packages, which vitest does not load again; the precedent:
// RerankWideScopeSwitch.test.tsx).
describe('Home — code 29 at a new start (T6.9b F1b)', () => {
  const DAMAGED = { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} } as const

  /** A new start: Home from freshly loaded modules, over the bridge `stubHomeApi` set. */
  async function newStart(): Promise<() => void> {
    vi.resetModules()
    const { I18nProvider } = await import('../../src/renderer/i18n')
    const { HomeScreen } = await import('../../src/renderer/screens/HomeScreen')
    return () => {
      render(
        <I18nProvider>
          <HomeScreen onNavigate={vi.fn()} />
        </I18nProvider>
      )
    }
  }

  /** The text a notice of the slot shows (its first paragraph), never the slot region's copy of it. */
  const noticeText = (): string | null => document.querySelector('.update-notice-slot .banner p')?.textContent ?? null

  // Lens 1 m-3: the claim was taken in an effect after the first commit, so the reminder was put into the page and then
  // replaced by code 29. It is decided before the browser paints: the reminder is never put into the page first.
  it('code 29 and a reminder both due: code 29 is put into the page, never the reminder before it', async () => {
    const home = await newStart()
    const seen: string[] = []
    const collect = (records: MutationRecord[]): void => {
      for (const record of records) {
        if (record.oldValue !== null) seen.push(record.oldValue)
        for (const node of [...record.addedNodes, ...record.removedNodes]) seen.push(node.textContent ?? '')
      }
    }
    const observer = new MutationObserver(collect)
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, characterDataOldValue: true })
    stubHomeApi({ updatesStatus: vi.fn(async () => updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive({ notice: DAMAGED }) })) })
    home()
    await waitFor(() => expect(noticeText()).toBe(DAMAGED_TEXT))
    collect(observer.takeRecords())
    observer.disconnect()
    expect(seen.filter((text) => text.includes(AGE_TEXT))).toEqual([])
  })

  // Lens 1 m-5 (record §3.5 "The sweep's notice, once": shown where the user is in that start): Home read the status
  // once, so a code 29 that the drive check found after Home opened never showed there. Home reads again while the answer
  // says `sweeping`, as the import control does. The notice that then takes the reminder's place is news: the slot's
  // region says it (F1a's region; nothing is said at the mount), and the focus stays where it was.
  it('Home reads the status again while the drive check runs: the code 29 it finds replaces the reminder and is said', async () => {
    const home = await newStart()
    let current = updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive({ sweeping: true }) })
    stubHomeApi({ updatesStatus: vi.fn(async () => current) })
    home()
    await waitFor(() => expect(noticeText()).toBe(AGE_TEXT))
    const slot = document.querySelector('.update-notice-slot') as HTMLElement
    const region = slot.querySelector('[role="status"].sr-only') as HTMLElement
    expect(region).toBeEmptyDOMElement()

    current = updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive({ notice: DAMAGED }) })
    await waitFor(() => expect(noticeText()).toBe(DAMAGED_TEXT))
    await waitFor(() => expect(region).toHaveTextContent(DAMAGED_TEXT))
    expect(document.activeElement).toBe(document.body)
  })

  // Lens 1 m-7 (5): code 29's help closed was held in Settings → Updates and on the unlock screen, not on Home.
  it('code 29 on Home shows its help closed', async () => {
    const home = await newStart()
    stubHomeApi({ updatesStatus: vi.fn(async () => updatesStatus({ drive: preparedDrive({ notice: DAMAGED }) })) })
    home()
    await waitFor(() => expect(noticeText()).toBe(DAMAGED_TEXT))
    const notice = document.querySelector('.update-notice-slot .banner') as HTMLElement
    expect(within(notice).getByText('What you can do').closest('details')).not.toHaveAttribute('open')
    expect(within(notice).getByText(/^If you no longer have the update file/)).not.toBeVisible()
  })
})

// App-update T6.10a (W-16; record §3.5 "A second `importFile` while one runs", §3.7, §8.3; sheet R1, R4, Q7, Q8): Home's
// notice carries "Copy update details for support" in its "Details for support", the notice's code as the reference,
// and the contact line beside it on a Kit only. Home has no import control: while the call has not answered, its lone
// copy button is disabled and no text explains it (the disabled state is the sign).
describe('Home — Copy update details for support (app-update T6.10a)', () => {
  afterEach(() => __resetSupportCopyForTests())

  const COPY = 'Copy update details for support'
  const CONTACT = 'Paste them into a message to support: https://support-contact.invalid'
  const COPIED = 'Copied to clipboard'
  const SWEEPING =
    'HilbertRaum is checking the update files on this drive. Until that is finished, an update can’t be installed or removed.'
  const BLOCK = 'HilbertRaum support details\nReference: UPD-AGE-REMINDER\n'
  const DETAILS: SupportDetailsAnswer = { kind: 'details', text: BLOCK }

  it.each<[string, UpdatesStatus['drive'], boolean]>([
    ['a root that is no prepared drive', { kind: 'none' }, false],
    ['a prepared drive with no support month', preparedDrive(), false],
    ['a Kit', preparedDrive({ supportEnd: { state: 'month', month: '2031-12' } }), true]
  ])('on %s, the reminder holds the button with its code, and the contact line on a Kit only', async (_title, drive, kit) => {
    const user = userEvent.setup()
    const details = vi.fn(async () => DETAILS)
    const copyToClipboard = vi.fn(async () => true)
    stubHomeApi({
      updatesStatus: vi.fn(async () => updatesStatus({ buildDate: BUILD_DATE, drive })),
      updatesSupportDetails: details,
      copyToClipboard
    })
    renderHome()
    const reference = await screen.findByText('Reference: UPD-AGE-REMINDER')
    const part = reference.closest('details') as HTMLElement
    const button = within(part).getByRole('button', { name: COPY })
    expect(button.compareDocumentPosition(reference) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('button', { name: COPY })).toEqual([button])
    expect(within(part).queryByText(CONTACT) !== null).toBe(kit)

    await user.click(button)
    expect(details.mock.calls).toEqual([[{ reference: 'UPD-AGE-REMINDER' }]])
    expect(await within(part).findByText(COPIED)).toHaveAttribute('role', 'status')
    expect(copyToClipboard).toHaveBeenCalledWith(BLOCK)
  })

  // Q8 (record §3.7): a copy button that stands alone is disabled without the drive check's text while its call goes.
  it('while the call has not answered, the lone button is disabled and Home shows no text for it', async () => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    stubHomeApi({
      updatesStatus: vi.fn(async () => updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive() })),
      updatesSupportDetails: vi.fn(() => held.promise),
      copyToClipboard: vi.fn(async () => true)
    })
    renderHome()
    const button = await screen.findByRole('button', { name: COPY })
    await user.click(button)
    // T6.9b F1a (ruling G3): the pressed button keeps the focus: marked disabled, not `disabled`.
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()

    held.resolve(DETAILS)
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
    expect(await screen.findByText(COPIED)).toBeInTheDocument()
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
  })
})

// ---- App-update T7.9 part C ------------------------------------------------------------------------------------------
//
// Home's slot shows the outcomes, "Updated to version", the offers and the older-than-drive notice too, one at a time by
// rank (docs/app-updates.md §5.7 "One notice at a time", "Where the offers show", "The outcome notices' buttons",
// "`UPD-UPDATED`", "Older than the drive", "When a shown notice is logged"). The goldens are read by id: places.json
// (`mayShow`, `cases`, `spoken`), codes.json (`buttons`, `copyButton`, `updated`) and confirm/cases.json (`window`,
// `updated`). Each row is a new start of the renderer (its modules loaded again, as the code 29 rows above): code 29's
// claim and a ✕ that closed a notice for the run live as long as their modules.

/** A golden of tests/fixtures/updates, read as the file stands. */
const golden = <T,>(...rel: string[]): T =>
  JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', ...rel), 'utf8')) as T

interface PlacesGolden {
  mayShow: { rows: Array<{ place: string; shows: string[]; never: string[] }> }
  cases: Array<{
    id: string
    standing: NoticeStanding
    shows: Record<string, string | null>
    afterTheOutcomeIsClosed?: Record<string, string | null>
    afterUpdatedIsClosed?: Record<string, string | null>
  }>
  spoken: { liveRoleOnTheNotice: boolean; saidWhenThePlaceOpens: boolean }
}
const PLACES = golden<PlacesGolden>('notices', 'places.json')

/** The codes the notices of Home's slot show, read from each notice's reference line. */
const slotCodes = (): string[] =>
  Array.from(document.querySelectorAll('.update-notice-slot > .banner'), (banner) => {
    const line = Array.from(banner.querySelectorAll('p'), (p) => p.textContent ?? '').find((text) => text.startsWith('Reference: '))
    return line === undefined ? '?' : line.slice('Reference: '.length)
  })

/** The notice of the slot (the one, or none). */
const slotNotice = (): HTMLElement | null => document.querySelector<HTMLElement>('.update-notice-slot > .banner')

/** A new start of the renderer, Home over `status`; `mount` renders Home again in the same start. */
async function homeStart(
  status: UpdatesStatus | (() => UpdatesStatus),
  over: Partial<PreloadApi> = {},
  lang: UiLanguage = 'en'
): Promise<{ notice: ReturnType<typeof vi.fn<PreloadApi['updatesNotice']>>; onTryImport: () => void; mount: () => void }> {
  vi.resetModules()
  const { I18nProvider, UI_LANGUAGE_STORAGE_KEY } = await import('../../src/renderer/i18n')
  const { HomeScreen } = await import('../../src/renderer/screens/HomeScreen')
  const notice = vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
  const onTryImport = vi.fn()
  stubHomeApi({ updatesStatus: vi.fn(async () => (typeof status === 'function' ? status() : status)), updatesNotice: notice, ...over })
  window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, lang)
  const mount = (): void => {
    render(
      <I18nProvider>
        <HomeScreen onNavigate={vi.fn()} onTryImport={onTryImport} />
      </I18nProvider>
    )
  }
  mount()
  return { notice, onTryImport, mount }
}

/** Once Home's status read has answered and drawn. */
async function settled(): Promise<void> {
  await waitFor(() => expect(window.api.updatesStatus).toHaveBeenCalled())
  await act(async () => {})
  await act(async () => {})
}

const FALLBACK_TEXT =
  'Version 0.2.0 of HilbertRaum didn’t start properly, so HilbertRaum is back on version 0.0.0-test. Your workspace is unchanged.'
const READY_TEXT = 'Version 0.2.0 of HilbertRaum is prepared on this drive. To install it, choose Restart and update.'
const CONTINUE_TEXT = 'An update of this drive was started and isn’t finished yet. To finish it, choose Continue the update.'
const UPDATED_TEXT = 'HilbertRaum was updated to version 0.2.0.'
const OLDER_TEXT =
  'This drive already has version 0.3.0 of HilbertRaum. This copy is the older version 0.0.0-test, so it shouldn’t be ' +
  'used with this drive.'

describe('Home — one notice at a time, by rank (T7.9 part C; places.json)', () => {
  const row = PLACES.mayShow.rows.find((r) => r.place === 'Home')!

  it.each(row.shows)('mayShow, Home shows %s, standing alone', async (item) => {
    const [standing, code] = MAY_SHOW_STANDING[item]!
    await homeStart(standingStatus(standing))
    await settled()
    expect(slotCodes()).toEqual([code])
  })

  it.each(row.never)('mayShow, Home never shows %s', async (item) => {
    const [standing] = MAY_SHOW_STANDING[item]!
    await homeStart(standingStatus(standing))
    await settled()
    expect(slotCodes()).toEqual([])
  })

  it.each(PLACES.cases.filter((c) => 'Home' in c.shows).map((c) => [c.id, c] as const))('%s', async (_id, golden) => {
    const user = userEvent.setup()
    await homeStart(standingStatus(golden.standing))
    await settled()
    expect(slotCodes()).toEqual(golden.shows.Home === null ? [] : [golden.shows.Home])
    const after = golden.afterTheOutcomeIsClosed ?? golden.afterUpdatedIsClosed
    if (after === undefined || !('Home' in after)) return
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    expect(slotCodes()).toEqual(after.Home === null ? [] : [after.Home])
  })

  // places.json `spoken`: no live role on the notice; nothing said when the place opens; said through the place's region
  // when the notice comes or changes after the place stands.
  it('spoken: the notice has no live role, nothing is said at mount, and the notice behind a closed outcome is said', async () => {
    expect(PLACES.spoken).toMatchObject({ liveRoleOnTheNotice: false, saidWhenThePlaceOpens: false })
    const user = userEvent.setup()
    await homeStart(standingStatus({ outcome: 'UPD-FALLBACK', offer: 'UPD-READY' }))
    const notice = (await screen.findByText(FALLBACK_TEXT)).closest('.banner') as HTMLElement
    expect(notice).not.toHaveAttribute('role')
    expect(notice.querySelector('[aria-live], [role="alert"]')).toBeNull()
    const region = document.querySelector('.update-notice-slot > [role="status"].sr-only') as HTMLElement
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    })
    expect(region).toBeEmptyDOMElement()

    await user.click(within(notice).getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(region).toHaveTextContent(READY_TEXT))
    expect(slotNotice()).not.toHaveAttribute('role')
  })
})

describe('Home — the outcome notices’ buttons and copy button (T7.9 part C; codes.json `buttons`, `copyButton`)', () => {
  interface CodesGolden {
    buttons: { rows: Array<{ notice: string; key: MessageKey }>; none: string[] }
    copyButton: { joinTheReferenceCodes: string[]; referenceLineOnly: string[] }
  }
  const CODES = golden<CodesGolden>('notices', 'codes.json')
  const COPY = 'Copy update details for support'
  /** The notice's own buttons: every button but its ✕ and the copy button. */
  const ownButtons = (notice: HTMLElement): string[] =>
    within(notice)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
      .filter((name) => name !== 'Dismiss' && name !== COPY)

  it.each(CODES.buttons.none)('%s carries no button of its own, only its ✕', async (code) => {
    await homeStart(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf(code as UpdateOutcome['code']) }) }))
    await settled()
    const notice = slotNotice()!
    expect(slotCodes()).toEqual([code])
    expect(ownButtons(notice)).toEqual([])
    expect(within(notice).getByRole('button', { name: 'Dismiss' })).toBeVisible()
  })

  it('UPD-FALLBACK: “Try again” asks App to open Settings → Updates and start the import there; Home calls nothing itself', async () => {
    const user = userEvent.setup()
    const key = CODES.buttons.rows.find((r) => r.notice === 'UPD-FALLBACK')!.key
    const { onTryImport } = await homeStart(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK') }) }))
    const notice = (await screen.findByText(FALLBACK_TEXT)).closest('.banner') as HTMLElement
    expect(ownButtons(notice)).toEqual([t('en', key)])
    await user.click(within(notice).getByRole('button', { name: 'Try again' }))
    expect(onTryImport).toHaveBeenCalledTimes(1)
    // Home stubs no import channel: a call of its own would fail the row (tests/setup.ts, #832).
  })

  it.each<[string, Partial<Parameters<typeof preparedDrive>[0]>, unknown]>([
    ['the offer is `ready`: `restart` with the staged version', readyDrive('0.2.0'), { action: 'restart', version: '0.2.0' }],
    ['the offer is `continue`: `continue`', { inProgress: true, offer: { kind: 'continue', version: null } }, { action: 'continue' }]
  ])('UPD-HELPER-BLOCKED with `retry`: “Try again on this computer” makes the offer’s own call; %s', async (_title, drive, call) => {
    const user = userEvent.setup()
    const key = CODES.buttons.rows.find((r) => r.notice === 'UPD-HELPER-BLOCKED')!.key
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => new Promise<HandoffAnswer>(() => {}))
    await homeStart(updatesStatus({ drive: preparedDrive({ ...drive, outcome: outcomeOf('UPD-HELPER-BLOCKED', '0.2.0', true) }) }), {
      updatesHandoff: handoff
    })
    await settled()
    const notice = slotNotice()!
    expect(slotCodes()).toEqual(['UPD-HELPER-BLOCKED'])
    expect(ownButtons(notice)).toEqual([t('en', key)])
    await user.click(within(notice).getByRole('button', { name: 'Try again on this computer' }))
    expect(handoff.mock.calls).toEqual([[call]])
  })

  it('UPD-HELPER-BLOCKED without `retry` (another computer, another boot, the cap): no “Try again on this computer”', async () => {
    await homeStart(updatesStatus({ drive: readyDrive('0.2.0', { outcome: outcomeOf('UPD-HELPER-BLOCKED', '0.2.0', false) }) }))
    await settled()
    expect(slotCodes()).toEqual(['UPD-HELPER-BLOCKED'])
    expect(ownButtons(slotNotice()!)).toEqual([])
  })

  it.each(CODES.copyButton.joinTheReferenceCodes.filter((code) => code !== 'UPD-NOT-DRIVE-APP' && code !== 'UPD-OLDER-THAN-DRIVE'))(
    'copyButton: the outcome %s carries “Copy update details for support” with its reference',
    async (code) => {
      await homeStart(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf(code as UpdateOutcome['code']) }) }))
      await settled()
      const reference = within(slotNotice()!).getByText(`Reference: ${code}`)
      expect(within(reference.closest('details') as HTMLElement).getByRole('button', { name: COPY })).toBeInTheDocument()
    }
  )

  it.each<[string, NoticeStanding]>([
    ['UPD-READY', { offer: 'UPD-READY' }],
    ['UPD-CONTINUE', { offer: 'UPD-CONTINUE' }],
    ['UPD-UPDATED', { updated: 'UPD-UPDATED' }]
  ])('copyButton: %s shows its reference line alone, no copy button', async (code, standing) => {
    expect(CODES.copyButton.referenceLineOnly).toContain(code)
    await homeStart(standingStatus(standing))
    await settled()
    const notice = slotNotice()!
    expect(within(notice).getByText(`Reference: ${code}`)).toBeInTheDocument()
    expect(within(notice).queryByRole('button', { name: COPY })).not.toBeInTheDocument()
  })
})

describe('Home — the offers in the notice place (T7.9 part C; offers.json `places`, row Home)', () => {
  it('“Restart and update”: the offer’s text, the help without “Don’t install this update”, its button; a press sends the version', async () => {
    const user = userEvent.setup()
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => new Promise<HandoffAnswer>(() => {}))
    await homeStart(updatesStatus({ drive: readyDrive('0.2.0') }), { updatesHandoff: handoff })
    const notice = (await screen.findByText(READY_TEXT)).closest('.banner') as HTMLElement
    expect(
      within(notice).getByText(
        'Before anything is installed, HilbertRaum checks the prepared update and tells you what happens next. If you ' +
          'don’t want this update, you can remove it in Settings → Updates (or, before you unlock, under Updates and help): ' +
          'choose Don’t install this update there.'
      )
    ).toBeInTheDocument()
    expect(within(notice).queryByRole('button', { name: 'Don’t install this update' })).not.toBeInTheDocument()
    await user.click(within(notice).getByRole('button', { name: 'Restart and update' }))
    expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }]])
  })

  it('“Continue the update”: the offer’s text and button; a press sends `continue`', async () => {
    const user = userEvent.setup()
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => new Promise<HandoffAnswer>(() => {}))
    await homeStart(standingStatus({ offer: 'UPD-CONTINUE' }), { updatesHandoff: handoff })
    const notice = (await screen.findByText(CONTINUE_TEXT)).closest('.banner') as HTMLElement
    await user.click(within(notice).getByRole('button', { name: 'Continue the update' }))
    expect(handoff.mock.calls).toEqual([[{ action: 'continue' }]])
  })

  it('a hand-off’s refusal shows in the slot, where the button was pressed, in place of the offer: one frame', async () => {
    const user = userEvent.setup()
    const text =
      'This copy of HilbertRaum isn’t the one that Start HilbertRaum on this drive opens, so it can’t install the update. ' +
      'Nothing was changed.'
    await homeStart(updatesStatus({ drive: readyDrive('0.2.0') }), {
      updatesHandoff: vi.fn(async (): Promise<HandoffAnswer> => ({ kind: 'refused', refusal: { code: 'UPD-NOT-DRIVE-APP', params: {} }, recheck: false }))
    })
    await user.click(await screen.findByRole('button', { name: 'Restart and update' }))
    expect(await screen.findByText(text)).toBeVisible()
    expect(document.querySelectorAll('.update-notice-slot .banner')).toHaveLength(1)
    expect(screen.queryByText(READY_TEXT)).not.toBeInTheDocument()
  })
})

describe('Home — `shown` and `closed` (T7.9 part C; record §5.7 "When a shown notice is logged", "The notice channel")', () => {
  it('`shown` once per mount, after the text stands, never awaited; a second mount reports it again', async () => {
    const held = deferred<{ kind: 'noted' }>()
    const textStood: boolean[] = []
    const notice = vi.fn<PreloadApi['updatesNotice']>(() => {
      textStood.push(document.body.textContent?.includes(FALLBACK_TEXT) ?? false)
      return held.promise
    })
    let current = updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK'), sweeping: true }) })
    const { mount } = await homeStart(() => current, { updatesNotice: notice })
    expect(await screen.findByText(FALLBACK_TEXT)).toBeVisible()
    // Home reads again while the drive check runs: renders follow, and no second report.
    await waitFor(() => expect((window.api.updatesStatus as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(3))
    current = updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK') }) })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300))
    })
    expect(notice.mock.calls).toEqual([[{ event: 'shown', code: 'UPD-FALLBACK' }]])
    expect(textStood).toEqual([true])

    cleanup()
    mount()
    expect(await screen.findByText(FALLBACK_TEXT)).toBeVisible()
    await waitFor(() => expect(notice).toHaveBeenCalledTimes(2))
    expect(notice.mock.calls[1]).toEqual([{ event: 'shown', code: 'UPD-FALLBACK' }])
  })

  it('an outcome’s ✕ reports `closed` and the notice stays gone at the next mount in this run, whatever main answers; a new start shows it again', async () => {
    const user = userEvent.setup()
    const status = updatesStatus({ drive: readyDrive('0.2.0', { outcome: outcomeOf('UPD-FALLBACK') }) })
    const { notice, mount } = await homeStart(status, { updatesNotice: vi.fn(() => new Promise<never>(() => {})) })
    const shown = (await screen.findByText(FALLBACK_TEXT)).closest('.banner') as HTMLElement
    await user.click(within(shown).getByRole('button', { name: 'Dismiss' }))
    expect(await screen.findByText(READY_TEXT)).toBeVisible()
    expect(window.api.updatesNotice).toHaveBeenCalledWith({ event: 'closed', code: 'UPD-FALLBACK' })
    expect(notice).not.toHaveBeenCalled() // the row's own bridge stands in for it

    cleanup()
    mount()
    await settled()
    expect(slotCodes()).toEqual(['UPD-READY'])

    cleanup()
    await homeStart(status)
    await settled()
    expect(slotCodes()).toEqual(['UPD-FALLBACK'])
  })

  // Rulings Q12: "once in that run" means until its ✕ reports `closed`, at every Home mount; no once-per-start claim.
  it('“Updated to version” stands at every Home mount until its ✕ reports `closed`; then not again in this run', async () => {
    const user = userEvent.setup()
    const status = standingStatus({ updated: 'UPD-UPDATED' })
    const { notice, mount } = await homeStart(status)
    expect(await screen.findByText(UPDATED_TEXT)).toBeVisible()
    cleanup()
    mount()
    const shown = (await screen.findByText(UPDATED_TEXT)).closest('.banner') as HTMLElement
    await user.click(within(shown).getByRole('button', { name: 'Dismiss' }))
    expect(notice).toHaveBeenLastCalledWith({ event: 'closed', code: 'UPD-UPDATED' })
    cleanup()
    mount()
    await settled()
    expect(slotCodes()).toEqual([])
  })
})

describe('Home — “Updated to version” (T7.5a part B; confirm/cases.json `window`, `updated`)', () => {
  interface ConfirmGolden {
    cases: Array<{ id: string; expect?: { status?: { updated?: { version: string } | null }; window?: { code: string; keys?: MessageKey[] } | null } }>
    updated: { cases: Array<{ id: string; expect: { updated: { version: string; summary: Record<string, string> | null } } }> }
  }
  const CONFIRM = golden<ConfirmGolden>('confirm', 'cases.json')
  const WINDOW_CASES = CONFIRM.cases.filter((c) => c.expect !== undefined && 'window' in c.expect)

  it.each(WINDOW_CASES.map((c) => [c.id, c] as const))('%s: Home as the case’s `window` says', async (_id, golden) => {
    const updated = golden.expect!.status?.updated ?? null
    await homeStart(updatesStatus({ drive: preparedDrive({ updated: updated === null ? null : { version: updated.version, summary: null } }) }))
    await settled()
    const window_ = golden.expect!.window!
    if (window_ === null) {
      expect(slotCodes()).toEqual([])
      return
    }
    expect(slotCodes()).toEqual([window_.code])
    for (const key of window_.keys ?? []) {
      expect(within(slotNotice()!).getByText(t('en', key, { version: updated!.version }))).toBeInTheDocument()
    }
    // No copy button (codes.json `updated.copyButton`), the reference line alone; a success, no live role.
    expect(within(slotNotice()!).queryByRole('button', { name: 'Copy update details for support' })).not.toBeInTheDocument()
  })

  /** The summary line under the notice's text, or null. */
  const summaryLine = (): string | null => {
    const title = document.querySelector('.update-notice-slot > .banner h3')
    return title === null ? null : (title.nextElementSibling?.textContent ?? null)
  }

  it.each(CONFIRM.updated.cases.map((c) => [c.id, c.expect.updated] as const))(
    '%s: the summary line in the window’s language, else `en`, else none',
    async (_id, updated) => {
      for (const lang of ['en', 'de', 'fr'] as const) {
        await homeStart(updatesStatus({ drive: preparedDrive({ updated }) }), {}, lang)
        await settled()
        expect(document.querySelectorAll('.update-notice-slot > .banner')).toHaveLength(1)
        expect(slotNotice()?.textContent).toContain('UPD-UPDATED')
        const summary = updated.summary
        const want = summary === null ? null : (summary[lang] ?? summary.en ?? null)
        expect(summaryLine()).toBe(want)
        cleanup()
      }
    }
  )
})

describe('Home — the older-than-drive notice in an unlocked workspace (T7.9 part C; older-than-drive.json)', () => {
  interface OlderGolden {
    laterInARun: { cases: Array<{ id: string; host?: { workspace: string }; expect: { workspaceStays?: string; window?: { places?: string[]; code: string } } }> }
    notice: { helpOpen: boolean; focusOnShow: string; buttons: MessageKey[] }
  }
  const OLDER = golden<OlderGolden>('offers', 'older-than-drive.json')

  it('otd-later-unlocked-workspace: Home shows the notice in its slot: title, text, help open, “Quit HilbertRaum”; the heading takes the focus', async () => {
    const golden = OLDER.laterInARun.cases.find((c) => c.id === 'otd-later-unlocked-workspace')!
    expect(golden.host?.workspace).toBe('unlocked')
    expect(golden.expect.window?.places).toContain('Home')
    const quitApp = vi.fn(async () => undefined)
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    const user = userEvent.setup()
    await homeStart(standingStatus({ olderThanDrive: 'UPD-OLDER-THAN-DRIVE' }), { quitApp })
    const notice = (await screen.findByText(OLDER_TEXT)).closest('.banner') as HTMLElement
    expect(slotCodes()).toEqual([golden.expect.window!.code])
    const heading = within(notice).getByRole('heading', { name: 'This drive has a newer version of HilbertRaum' })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(within(notice).getByText('What you can do').closest('details')).toHaveAttribute('open', '')
    expect(OLDER.notice.helpOpen).toBe(true)
    expect(within(notice).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Copy update details for support',
      ...OLDER.notice.buttons.map((key) => t('en', key))
    ])

    // An unlocked workspace's Quit is main's normal quit, never the page's own close (rulings Q6 as corrected, S-1).
    await user.click(within(notice).getByRole('button', { name: 'Quit HilbertRaum' }))
    expect(quitApp).toHaveBeenCalledTimes(1)
    expect(close).not.toHaveBeenCalled()
    close.mockRestore()
  })
})
