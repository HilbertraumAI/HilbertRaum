// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { __resetSupportCopyForTests } from '../../src/renderer/screens/updates/SupportCopy'
import { DISMISSED_REMINDERS_KEY } from '../../src/renderer/screens/updates/update-reminders'
import type { SupportDetailsAnswer, UpdatesStatus } from '../../src/shared/updates/import-types'
import { deferred } from '../helpers/deferred'
import { renderHome, stubHomeApi } from '../helpers/home-screen'
import { preparedDrive, updatesStatus } from '../helpers/status'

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
