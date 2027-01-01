// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PreloadApi } from '../../src/preload'
import { __resetSupportCopyForTests } from '../../src/renderer/screens/updates/SupportCopy'
import { takeUnheldOutcome } from '../../src/renderer/screens/updates/staged-facts'
import { DISMISSED_REMINDERS_KEY } from '../../src/renderer/screens/updates/update-reminders'
import { appDamagedMessage, type Translate } from '../../src/renderer/screens/updates/update-messages'
import { t, tCount, type MessageKey, type UiLanguage } from '../../src/shared/i18n'
import { UPDATE_ADDRESS } from '../../src/shared/update-address'
import type { HandoffAnswer, ImportFileAnswer, SupportDetailsAnswer, UpdateOutcome, UpdatesStatus } from '../../src/shared/updates/import-types'
import { deferred } from '../helpers/deferred'
import { renderHome, stubHomeApi } from '../helpers/home-screen'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { MAY_SHOW_STANDING, outcomeOf, preparedDrive, readyDrive, standingStatus, updatesStatus, type NoticeStanding } from '../helpers/status'
import { copyCallWaited } from '../helpers/support-copy'

// Home's update notice slot (app-update T6.4b; copy deck §3.3; docs/app-updates.md §5.7 "One notice at a time", §8.4
// "Where the notices show"): the reminders, and once per start the sweep's notice (code 29); never code 33, which is
// Settings → Updates' only. A status read that fails leaves Home as it is with no notice (blast-radius A4).

/**
 * For a query by a notice's text after a press: the slot also says the new notice's text in its hidden status region, two
 * animation frames after the turn, and on a slow machine the press outlasts them, so the text stands twice.
 */
const SHOWN = { ignore: 'script, style, [role="status"].sr-only *' }

/** Noon UTC on 8 December 2026: the same local date wherever CI runs (UTC-11 to UTC+11). */
const NOW = '2026-12-08T12:00:00Z'
/** A build day 10 whole months before NOW. */
const BUILD_DATE = '2026-01-15T08:00:00Z'

const AGE_TEXT =
  'According to this computer’s date, this version of HilbertRaum is 10 months old. Newer versions, if there are any, ' +
  'are listed at https://hilbertraum.ai/updates/from/0.0.0-test.'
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
        'More help: https://hilbertraum.ai/updates. If that page can’t be reached, use https://github.com/HilbertraumAI/HilbertRaum/releases.'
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
    expect(await screen.findByText(AGE_TEXT, SHOWN)).toBeVisible()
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
          'https://hilbertraum.ai/updates/from/0.0.0-test.'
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

    // T7.9 part C, fix round 1 (disposition U-3; lens B B-1 and B-6; verify-1 R3 turned round, R6; record D35 as
    // rewritten): Home reads every 250 ms while the status it last read shows the drive check, a run or a hand-off,
    // whoever started it, so a button it holds comes free when that ends, and while its own call goes; a read that fails
    // ends the repeated reads. It never takes an answer kept for an import place.
    describe('the reads while something goes (fix round 1, U-3)', () => {
      // A call whose screen is gone keeps its answer in this window (the static modules here): no later row meets it.
      afterEach(() => {
        takeUnheldOutcome()
      })

      const READY = updatesStatus({ drive: readyDrive('0.2.0') })
      const CHECKS = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 500, total: 1000 } })
      const RESTART = 'Restart and update'
      const REHASH = 'Checking the prepared update… 50%'
      const COPYING = updatesStatus({
        buildDate: BUILD_DATE,
        drive: preparedDrive(),
        import: { state: 'copying', done: 1, total: 4, update: { version: '0.3.0', issued: null, summary: null }, notices: [] }
      })
      const NO_HANDLER = new Error("No handler registered for 'updates:status'")

      it('a hand-off pressed elsewhere (Settings → Updates): Home reads every 250 ms while main reports it, its offer held; when it ends the offer comes free and the reads stop', async () => {
        let current = CHECKS
        const reads = vi.fn(async () => current)
        stubHomeApi({ updatesStatus: reads })
        renderHome()
        await step(0)
        const offer = screen.getByRole('button', { name: RESTART })
        expect(offer).toHaveAttribute('aria-disabled', 'true')
        // Home draws no check of a press made elsewhere: its slot's box holds its own calls only.
        expect(screen.queryByText(REHASH)).not.toBeInTheDocument()
        expect(reads).toHaveBeenCalledTimes(1)
        await step(250)
        expect(reads).toHaveBeenCalledTimes(2)
        await step(250)
        expect(reads).toHaveBeenCalledTimes(3)
        current = READY
        await step(250)
        expect(reads).toHaveBeenCalledTimes(4)
        expect(offer).not.toHaveAttribute('aria-disabled')
        await step(2000)
        expect(reads).toHaveBeenCalledTimes(4)
      })

      it('lens B’s B-1 state: a press on Home, Home left during the checks and opened again; it reads while main reports them, its offer comes free when they end, and the `confirm` kept for an import place opens nothing here', async () => {
        const answer = deferred<HandoffAnswer>()
        const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => answer.promise)
        let current = READY
        const reads = vi.fn(async () => current)
        stubHomeApi({ updatesStatus: reads, updatesHandoff: handoff })
        renderHome()
        await step(0)
        await act(async () => {
          screen.getByRole('button', { name: RESTART }).click()
        })
        expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }]])
        current = CHECKS
        await step(250)
        // Home left during the checks (another screen), then opened again: its new mount reads main's checks.
        cleanup()
        renderHome()
        await step(0)
        const offer = screen.getByRole('button', { name: RESTART })
        expect(offer).toHaveAttribute('aria-disabled', 'true')
        const before = reads.mock.calls.length
        await step(250)
        expect(reads).toHaveBeenCalledTimes(before + 1)
        // Main ends its checks and answers `confirm` to the call whose screen is gone: kept for an import place.
        current = READY
        answer.resolve({ kind: 'confirm', token: 'token-1', version: '0.2.0', mac: false })
        await step(250)
        expect(offer).not.toHaveAttribute('aria-disabled')
        const after = reads.mock.calls.length
        await step(2000)
        expect(reads).toHaveBeenCalledTimes(after)
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      })

      it.each<[string, UpdatesStatus]>([
        ['the drive check runs', CHECKING_DRIVE],
        ['a run goes', COPYING]
      ])('a read that fails ends the reads while %s', async (_title, going) => {
        const reads = vi
          .fn<() => Promise<UpdatesStatus>>()
          .mockResolvedValueOnce(going)
          .mockResolvedValueOnce(going)
          .mockRejectedValue(NO_HANDLER)
        stubHomeApi({ updatesStatus: reads })
        renderHome()
        await step(0)
        expect(reads).toHaveBeenCalledTimes(1)
        await step(250)
        expect(reads).toHaveBeenCalledTimes(2)
        await step(250)
        expect(reads).toHaveBeenCalledTimes(3)
        await step(2000)
        expect(reads).toHaveBeenCalledTimes(3)
      })

      it.each<[string, UpdatesStatus]>([
        ['main had reported its checks', CHECKS],
        ['main had not reported them yet', READY]
      ])('a read that fails during Home’s own hand-off (%s): the call’s reads go on until it answers, then the reads end', async (_title, during) => {
        const answer = deferred<HandoffAnswer>()
        let failing = false
        let current = READY
        const reads = vi.fn(async () => {
          if (failing) throw NO_HANDLER
          return current
        })
        stubHomeApi({ updatesStatus: reads, updatesHandoff: vi.fn<PreloadApi['updatesHandoff']>(() => answer.promise) })
        renderHome()
        await step(0)
        await act(async () => {
          screen.getByRole('button', { name: RESTART }).click()
        })
        current = during
        await step(250)
        expect(reads).toHaveBeenCalledTimes(2)
        failing = true
        await step(250)
        const failedAt = reads.mock.calls.length
        await step(250)
        // The call still goes: its reads go on after a failed one.
        expect(reads.mock.calls.length).toBeGreaterThan(failedAt)
        answer.resolve({ kind: 'refused', refusal: { code: 'UPD-NOT-DRIVE-APP', params: {} }, recheck: false })
        await step(0)
        const after = reads.mock.calls.length
        await step(2000)
        expect(reads).toHaveBeenCalledTimes(after)
      })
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
  const CONTACT = 'Paste them into a message to support: support@hilbertraum.ai'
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
    await copyCallWaited()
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

// App-update T8.10 (record §5.7 "One notice at a time" (P8), §6.9 "The \"After the update\" card"; codes-p8.json
// `ranks.homeSlotNeverChooses`): on Home "Updated to version" is the "After the update" card's part (1), directly below
// the slot, and the slot never chooses it. The rows below that P7 wrote for the slot's UPD-UPDATED read the card.
const HOME_SLOT_NEVER_CHOOSES = golden<{ ranks: { homeSlotNeverChooses: string } }>('notices', 'codes-p8.json').ranks
  .homeSlotNeverChooses

/** The "After the update" card under Home's slot (T8.10), or none. */
const cardNotice = (): HTMLElement | null => document.querySelector<HTMLElement>('.after-update-card > .banner')

/** The reference codes the card shows (part (1)'s `UPD-UPDATED`, or none). */
const cardCodes = (): string[] =>
  Array.from(cardNotice()?.querySelectorAll('p') ?? [], (p) => p.textContent ?? '')
    .filter((text) => text.startsWith('Reference: '))
    .map((text) => text.slice('Reference: '.length))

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

  // T8.10: UPD-UPDATED stands in the card below the slot, never in the slot (P8). _Was:_ `slotCodes()` `[code]` for
  // every item.
  it.each(row.shows)('mayShow, Home shows %s, standing alone', async (item) => {
    const [standing, code] = MAY_SHOW_STANDING[item]!
    await homeStart(standingStatus(standing))
    await settled()
    const inCard = code === HOME_SLOT_NEVER_CHOOSES
    expect(slotCodes()).toEqual(inCard ? [] : [code])
    expect(cardCodes()).toEqual(inCard ? [code] : [])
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
    // T8.10 (P8): where P7's slot showed UPD-UPDATED, the slot shows what stood behind it (`afterUpdatedIsClosed`) and
    // the card's part (1) shows UPD-UPDATED; the card's x then leaves the slot as it is. _Was:_ `slotCodes()`
    // `[golden.shows.Home]`, and the ✕ of the slot's UPD-UPDATED showed `afterUpdatedIsClosed.Home`.
    if (golden.shows.Home === HOME_SLOT_NEVER_CHOOSES) {
      expect(golden.afterUpdatedIsClosed).toHaveProperty('Home')
      const behind = golden.afterUpdatedIsClosed!.Home ?? null
      expect(slotCodes()).toEqual(behind === null ? [] : [behind])
      expect(cardCodes()).toEqual([HOME_SLOT_NEVER_CHOOSES])
      await user.click(within(cardNotice()!).getByRole('button', { name: 'Dismiss' }))
      expect(cardCodes()).toEqual([])
      expect(slotCodes()).toEqual(behind === null ? [] : [behind])
      return
    }
    expect(slotCodes()).toEqual(golden.shows.Home === null ? [] : [golden.shows.Home])
    const after = golden.afterTheOutcomeIsClosed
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
    ['the offer is `continue`: `continue`', { inProgress: true, offer: { kind: 'continue', version: null, mode: 'forward', to: null } }, { action: 'continue' }]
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

  // T7.9 part C fix round 1 (lens B T-4): a state main sends. R-13 gives `retry: false` beside an offer of another version
  // (a `helper-blocked 0.2.0` line, `ready 0.3.0`); the offer then stands where offers stand. _Was:_ `ready 0.2.0` beside
  // `retry: false` (main sends `retry: true` there), titled "another computer, another boot, the cap" (the first two give
  // no outcome at all).
  it('UPD-HELPER-BLOCKED without `retry` (an offer of another version, R-13): no “Try again on this computer”', async () => {
    await homeStart(updatesStatus({ drive: readyDrive('0.3.0', { outcome: outcomeOf('UPD-HELPER-BLOCKED', '0.2.0', false) }) }))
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
    // T8.10 (P8): UPD-UPDATED in the card's part (1). _Was:_ `slotNotice()` for every code.
    const notice = code === HOME_SLOT_NEVER_CHOOSES ? cardNotice()! : slotNotice()!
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

  // S-9 (the update walk's K2; owner 2026-12-13): the offer shows by its rank whatever the policy says, since main's
  // `continue` reads no policy (record §5.4 "Order before the lock"; §8: "Continue the update" is not gated).
  it.each<[string, UpdatesStatus]>([
    ['the policy allows updates', standingStatus({ offer: 'UPD-CONTINUE' })],
    [
      'allow_user_install false (S-9)',
      updatesStatus({
        drive: preparedDrive({
          policy: { install: 'managed', maxVersion: null, file: 'read' },
          inProgress: true,
          offer: { kind: 'continue', version: null, mode: 'forward', to: null }
        })
      })
    ]
  ])('“Continue the update”, %s: the offer’s text and button; a press sends `continue`', async (_title, status) => {
    const user = userEvent.setup()
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => new Promise<HandoffAnswer>(() => {}))
    await homeStart(status, { updatesHandoff: handoff })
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
    expect(await screen.findByText(text, SHOWN)).toBeVisible()
    expect(document.querySelectorAll('.update-notice-slot .banner')).toHaveLength(1)
    expect(screen.queryByText(READY_TEXT)).not.toBeInTheDocument()
  })
})

// T7.8 A1, A2, A6 (record §3.7 "What a screen reader hears, and where the focus goes"; §5.7 "Where the offers show"): a
// slot's offer button is described by its notice's text, as `ReadyOffer`'s is. A refusal of a call pressed in the slot
// takes the notice's place, so the pressed button leaves the page: the focus goes to the refusal's first control, never
// to the page; the refusal's ✕ gives it to the first control of the notice that comes back, never to the box's place.
describe('Home — the slot’s offers for the keyboard and the screen reader (T7.8 A1, A2, A6)', () => {
  const HELPER_BLOCKED_TEXT =
    'The update couldn’t start on this computer. A security program on this computer (an antivirus program, for ' +
    'example) may be blocking it. Your workspace is unchanged.'
  const NOT_DRIVE_APP_TEXT =
    'This copy of HilbertRaum isn’t the one that Start HilbertRaum on this drive opens, so it can’t install the update. ' +
    'Nothing was changed.'
  /** A notice's first control: its "What you can do" (the slot's FOCUSABLE rule: a notice's first part's summary). */
  const firstControl = (notice: HTMLElement): HTMLElement => within(notice).getByText('What you can do')

  it.each<[string, UpdatesStatus, string, string]>([
    ['“Restart and update”', updatesStatus({ drive: readyDrive('0.2.0') }), 'Restart and update', READY_TEXT],
    ['“Continue the update”', standingStatus({ offer: 'UPD-CONTINUE' }), 'Continue the update', CONTINUE_TEXT],
    [
      '“Try again on this computer”',
      updatesStatus({ drive: readyDrive('0.2.0', { outcome: outcomeOf('UPD-HELPER-BLOCKED', '0.2.0', true) }) }),
      'Try again on this computer',
      HELPER_BLOCKED_TEXT
    ]
  ])('%s: described by its notice’s text; refused, the focus goes to the refusal, and its ✕ gives it to the notice', async (_title, status, name, text) => {
    const user = userEvent.setup()
    const refused: HandoffAnswer = { kind: 'refused', refusal: { code: 'UPD-NOT-DRIVE-APP', params: {} }, recheck: false }
    await homeStart(status, { updatesHandoff: vi.fn(async () => refused) })
    const button = await screen.findByRole('button', { name })
    expect(button).toHaveAccessibleDescription(text)

    await user.click(button)
    const refusal = (await screen.findByText(NOT_DRIVE_APP_TEXT, SHOWN)).closest('.banner') as HTMLElement
    expect(button).not.toBeInTheDocument()
    expect(document.activeElement).toBe(firstControl(refusal))

    const place = document.querySelector('.update-notice-slot .update-import-place') as HTMLElement
    let placeFocused = 0
    place.addEventListener('focus', () => {
      placeFocused += 1
    })
    await user.click(within(refusal).getByRole('button', { name: 'Dismiss' }))
    const notice = (await screen.findByText(text, SHOWN)).closest('.banner') as HTMLElement
    expect(document.activeElement).toBe(firstControl(notice))
    expect(placeFocused).toBe(0)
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
    const reads = (): number => (window.api.updatesStatus as ReturnType<typeof vi.fn>).mock.calls.length
    await waitFor(() => expect(reads()).toBeGreaterThanOrEqual(3))
    current = updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK') }) })
    // T7.9 part C fix round 1 (lens B T-5): the read that answers the ended check has come and drawn. _Was:_ a fixed
    // 300 ms sleep, which under load saw fewer reads and passed for that reason.
    const before = reads()
    await waitFor(() => expect(reads()).toBeGreaterThan(before))
    await act(async () => {})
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
    expect(await screen.findByText(READY_TEXT, SHOWN)).toBeVisible()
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
  // T8.10 (P8): the card's part (1) keeps the rule (§6.9 "Part (1) keeps `UPD-UPDATED`'s frozen rule"); the ✕ is the
  // card's. _Was:_ the slot's notice, and `slotCodes()` `[]` after the ✕.
  it('“Updated to version” stands at every Home mount until its ✕ reports `closed`; then not again in this run', async () => {
    const user = userEvent.setup()
    const status = standingStatus({ updated: 'UPD-UPDATED' })
    const { notice, mount } = await homeStart(status)
    expect(await screen.findByText(UPDATED_TEXT)).toBeVisible()
    cleanup()
    mount()
    const shown = (await screen.findByText(UPDATED_TEXT)).closest('.banner') as HTMLElement
    expect(shown).toBe(cardNotice())
    await user.click(within(shown).getByRole('button', { name: 'Dismiss' }))
    expect(notice).toHaveBeenLastCalledWith({ event: 'closed', code: 'UPD-UPDATED' })
    cleanup()
    mount()
    await settled()
    expect(cardCodes()).toEqual([])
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

  // T8.10 (P8): on Home the `window` code UPD-UPDATED is the card's part (1), and the slot shows nothing for it.
  // _Was:_ `slotCodes()` `[window_.code]` and the keys and the copy button looked up in `slotNotice()`; the card is
  // also checked empty where `window` is null.
  it.each(WINDOW_CASES.map((c) => [c.id, c] as const))('%s: Home as the case’s `window` says', async (_id, golden) => {
    const updated = golden.expect!.status?.updated ?? null
    await homeStart(updatesStatus({ drive: preparedDrive({ updated: updated === null ? null : { version: updated.version, summary: null } }) }))
    await settled()
    const window_ = golden.expect!.window!
    expect(slotCodes()).toEqual([])
    if (window_ === null) {
      expect(cardCodes()).toEqual([])
      return
    }
    expect(window_.code).toBe(HOME_SLOT_NEVER_CHOOSES)
    expect(cardCodes()).toEqual([window_.code])
    for (const key of window_.keys ?? []) {
      expect(within(cardNotice()!).getByText(t('en', key, { version: updated!.version }))).toBeInTheDocument()
    }
    // No copy button (codes.json `updated.copyButton`), the reference line alone; a success, no live role.
    expect(within(cardNotice()!).queryByRole('button', { name: 'Copy update details for support' })).not.toBeInTheDocument()
  })

  /** The summary line under the notice's text, or null. T7.8 A10: found by the title's class, since the title is an h2
   *  in the slot now. _Was:_ `.banner h3`. T8.10 (P8): in the card's part (1). _Was:_ `.update-notice-slot > .banner`. */
  const summaryLine = (): string | null => {
    const title = document.querySelector('.after-update-card > .banner .staged-summary-title')
    return title === null ? null : (title.nextElementSibling?.textContent ?? null)
  }

  // T7.9 part C fix round 1 (lens B T-2): the summary line each case shows, written out per language (the window's
  // language, else `en`, else none). _Was:_ computed by the rule under test (`summary[lang] ?? summary.en ?? null`).
  const SUMMARY_LINES: Record<string, Record<'en' | 'de' | 'fr', string | null>> = {
    'cf-summary-from-the-kept-envelope': {
      en: "<the payload's en text>",
      de: "<the payload's de text>",
      fr: "<the payload's en text>"
    },
    'cf-summary-envelope-missing': { en: null, de: null, fr: null },
    'cf-summary-envelope-does-not-verify': { en: null, de: null, fr: null },
    'cf-summary-envelope-of-another-version': { en: null, de: null, fr: null },
    'cf-summary-payload-has-none': { en: null, de: null, fr: null },
    'cf-summary-envelope-over-4-mib': { en: null, de: null, fr: null }
  }

  it('every `updated` case of confirm/cases.json has its lines written out here', () => {
    expect(CONFIRM.updated.cases.map((c) => c.id).sort()).toEqual(Object.keys(SUMMARY_LINES).sort())
  })

  it.each(CONFIRM.updated.cases.map((c) => [c.id, c.expect.updated] as const))(
    '%s: the summary line in the window’s language, else `en`, else none',
    async (id, updated) => {
      for (const lang of ['en', 'de', 'fr'] as const) {
        await homeStart(updatesStatus({ drive: preparedDrive({ updated }) }), {}, lang)
        await settled()
        // T8.10 (P8): the card's part (1), and the slot empty. _Was:_ one `.update-notice-slot > .banner`, holding
        // UPD-UPDATED (the reference line is in the window's language, so the code is looked for in the text).
        expect(document.querySelectorAll('.after-update-card > .banner')).toHaveLength(1)
        expect(cardNotice()?.textContent).toContain('UPD-UPDATED')
        expect(slotNotice()).toBeNull()
        expect(summaryLine(), `${id}, ${lang}`).toBe(SUMMARY_LINES[id]![lang])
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

// ---- App-update T7.9 part C, fix round 1 -----------------------------------------------------------------------------
//
// The rows of the review's disposition (impl\p7\T7.9\C\review\disposition.md) on Home: code 29's claim only when code 29
// is the notice shown (U-6; lens A's PROBE-A A, A2), the outcome notices' texts and ranks (U-7; lens A's K, J, S2, S2b and
// a row that reads codes.json `ranks`), "Try again" while a copy call goes (U-1), and an import's late answer, which Home
// never takes (U-3; verify-1's R1). Each row is a new start of the renderer, as the rows above.

describe('Home — code 29’s claim only when code 29 is the notice shown (T7.9 part C fix round 1, U-6)', () => {
  const FAILURE_OVER_DAMAGED = standingStatus({ outcome: 'UPD-IO-ERROR', sweep: 'UPD-FILE-DAMAGED-ON-DRIVE' })

  // Lens A's A: the failure stands above code 29 at two mounts; closed at the second, code 29 shows then (its claim was
  // never taken while it did not show), and at a third mount no more (taken by the second).
  it('code 29 behind a failure, Home left and opened again before the failure is closed: code 29 shows when it is closed, once', async () => {
    const user = userEvent.setup()
    const { mount } = await homeStart(FAILURE_OVER_DAMAGED)
    await settled()
    expect(slotCodes()).toEqual(['UPD-IO-ERROR'])
    cleanup()
    mount()
    await settled()
    expect(slotCodes()).toEqual(['UPD-IO-ERROR'])
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    expect(slotCodes()).toEqual(['UPD-FILE-DAMAGED-ON-DRIVE'])
    cleanup()
    mount()
    await settled()
    expect(slotCodes()).toEqual([])
  })

  // Lens A's A2 (places.json `pl-failure-over-the-sweeps-notice` within one mount): the contrast.
  it('code 29 behind a failure closed in the same mount: code 29 shows', async () => {
    const user = userEvent.setup()
    await homeStart(FAILURE_OVER_DAMAGED)
    await settled()
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    expect(slotCodes()).toEqual(['UPD-FILE-DAMAGED-ON-DRIVE'])
  })
})

describe('Home — the outcome notices’ texts and their ranks (T7.9 part C fix round 1, U-7; codes.json `codes`, `ranks`)', () => {
  interface CodesGolden {
    codes: { rows: Array<{ code: string; notice: string | null; prefix?: string }> }
    ranks: { order: Array<{ rank: string; codes?: string[]; inThisOrder?: string[][] }> }
  }
  const CODES = golden<CodesGolden>('notices', 'codes.json')
  const WITH_PREFIX = CODES.codes.rows.filter((r) => r.notice !== null && r.prefix !== undefined).map((r) => [r.notice!, r.prefix!] as const)

  it('ten outcome notices carry a prefix of their own', () => {
    expect(WITH_PREFIX).toHaveLength(10)
  })

  // Lens A's K: each outcome notice shows its own text and help (codes.json `codes.rows[*].prefix`), with the line's
  // version as {version} and the running one as {runningVersion}.
  it.each(WITH_PREFIX)('%s shows the text and the help of %s', async (notice, prefix) => {
    await homeStart(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf(notice as UpdateOutcome['code']) }) }))
    await settled()
    const params = { version: '0.2.0', runningVersion: '0.0.0-test', code: 'a-later-code', address: UPDATE_ADDRESS }
    const shown = slotNotice()!
    expect(slotCodes()).toEqual([notice])
    expect(within(shown).getByText(t('en', `${prefix}.text` as MessageKey, params))).toBeInTheDocument()
    expect(within(shown).getByText(t('en', `${prefix}.help` as MessageKey, params))).toBeInTheDocument()
  })

  // Lens A's J: a summary in neither the window's language nor `en` shows no summary line, and no heading over it.
  it('“Updated to version” with a summary in neither the window’s language nor `en`: no summary line', async () => {
    await homeStart(updatesStatus({ drive: preparedDrive({ updated: { version: '0.2.0', summary: { de: 'Nur deutsch.' } } }) }), {}, 'fr')
    await settled()
    // T8.10 (P8): the card's part (1), and the slot empty. _Was:_ `slotNotice()` holding UPD-UPDATED, and the title
    // looked for in `.update-notice-slot > .banner` (the window's language is fr: the code is looked for in the text).
    expect(cardNotice()?.textContent).toContain('UPD-UPDATED')
    expect(slotNotice()).toBeNull()
    // T7.8 A10: the title by its class (an h2 now). _Was:_ `.banner h3`, which an h2 would pass for the wrong reason.
    expect(document.querySelector('.after-update-card > .banner .staged-summary-title')).toBeNull()
    expect(document.body.textContent).not.toContain('Nur deutsch.')
  })

  // T7.8 A10 (record §5.7 "`UPD-UPDATED`"): "About this update" is a heading of the level its place gives it: an h2,
  // under Home's h1, with no other heading between them. _Was:_ an h3 with no h2 above it.
  it('“Updated to version” with a summary: “About this update” is an h2, the first heading under Home’s h1 (T7.8 A10)', async () => {
    await homeStart(updatesStatus({ drive: preparedDrive({ updated: { version: '0.2.0', summary: { en: 'What is new.' } } }) }))
    await settled()
    // T8.10 (P8): in the card's part (1). _Was:_ `within(slotNotice()!)`.
    const title = within(cardNotice()!).getByRole('heading', { name: 'About this update' })
    expect(title.tagName).toBe('H2')
    const headings = screen.getAllByRole('heading')
    expect(headings[0]?.tagName).toBe('H1')
    expect(headings[1]).toBe(title)
  })

  // Lens A's S2 and S2b (record §5.7 "One notice at a time", R-6: inside the outcome rank "Updated to version" before an
  // outcome of last-result.txt; a failure before both). T8.10 (P8; record §6.9: part (1) "is hidden in a place whose
  // notice slot shows a failure, an outcome or `UPD-APP-DAMAGED`"): on Home the slot shows the outcome and the card's
  // part (1) waits behind it. _Was:_ "“Updated to version” before an outcome of last-result.txt; its ✕ shows the
  // outcome": `slotCodes()` `['UPD-UPDATED']`, then `['UPD-INCOMPLETE']` after its ✕.
  it('“Updated to version” behind an outcome of last-result.txt on Home: the outcome’s ✕ shows the card’s part (1)', async () => {
    const user = userEvent.setup()
    await homeStart(standingStatus({ updated: 'UPD-UPDATED', outcome: 'UPD-INCOMPLETE' }))
    await settled()
    expect(slotCodes()).toEqual(['UPD-INCOMPLETE'])
    expect(cardCodes()).toEqual([])
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    expect(slotCodes()).toEqual([])
    expect(cardCodes()).toEqual(['UPD-UPDATED'])
  })

  // T8.10 (P8): the card's part (1) is hidden too. _Was:_ the slot's code alone.
  it('a failure before “Updated to version”', async () => {
    await homeStart(standingStatus({ updated: 'UPD-UPDATED', outcome: 'UPD-HELPER-BLOCKED' }))
    await settled()
    expect(slotCodes()).toEqual(['UPD-HELPER-BLOCKED'])
    expect(cardCodes()).toEqual([])
  })

  // codes.json `ranks`, read: inside the outcome rank "Updated to version" (its second group) comes before every outcome
  // of last-result.txt (its third), and every code of the failure rank before it. The outcome names another version than
  // the running one, which `updated` names (N-3: a `fallback` line naming the running version gives none). T8.10 (P8;
  // codes-p8.json `ranks.homeSlotNeverChooses`; record §6.9): Settings → Updates keeps that order (UpdatesTab.test.tsx);
  // on Home the slot shows each of those codes and the card's part (1) is hidden beside each. _Was:_ "codes.json
  // `ranks`: “Updated to version” before each outcome of its third group; each failure before it", `slotCodes()`
  // `['UPD-UPDATED']` beside each outcome of the third group.
  it('codes.json `ranks` on Home (P8): beside each outcome of the third group and each failure, the slot shows that code and the card no part (1)', async () => {
    const failures = CODES.ranks.order.find((r) => r.rank === 'failure')!.codes!
    const outcomeRank = CODES.ranks.order.find((r) => r.rank === 'outcome')!.inThisOrder!
    expect(outcomeRank[1]).toEqual([HOME_SLOT_NEVER_CHOOSES])
    const shownBeside = async (code: string): Promise<{ slot: string[]; card: string[] }> => {
      await homeStart(
        updatesStatus({
          runningVersion: '0.2.0',
          drive: preparedDrive({ updated: { version: '0.2.0', summary: null }, outcome: outcomeOf(code as UpdateOutcome['code'], '0.3.0') })
        })
      )
      await settled()
      const codes = { slot: slotCodes(), card: cardCodes() }
      cleanup()
      return codes
    }
    for (const code of [...outcomeRank[2]!, ...failures]) expect(await shownBeside(code), code).toEqual({ slot: [code], card: [] })
  })
})

describe('Home — UPD-FALLBACK’s “Try again” follows the import button’s rule (T7.9 part C fix round 1, U-1)', () => {
  // Lens A's F2 on Home (brief-common.md:45): while this window's "Copy update details for support" call has not
  // answered, "Try again" is `disabled`, as the import button and the offers are.
  it('while the copy call has not answered, “Try again” is disabled; it takes presses again once the call answers', async () => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const { onTryImport } = await homeStart(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK') }) }), {
      updatesSupportDetails: vi.fn(() => held.promise),
      copyToClipboard: vi.fn(async () => true)
    })
    const notice = (await screen.findByText(FALLBACK_TEXT)).closest('.banner') as HTMLElement
    const tryAgain = within(notice).getByRole('button', { name: 'Try again' })
    expect(tryAgain).toBeEnabled()
    await user.click(within(notice).getByRole('button', { name: 'Copy update details for support' }))
    expect(tryAgain).toBeDisabled()
    expect(tryAgain).not.toHaveAttribute('aria-disabled')
    await user.click(tryAgain)
    expect(onTryImport).not.toHaveBeenCalled()

    held.resolve({ kind: 'details', text: 'HilbertRaum support details\n' })
    await waitFor(() => expect(tryAgain).toBeEnabled())
    await user.click(tryAgain)
    expect(onTryImport).toHaveBeenCalledTimes(1)
  })

  // The held marks go only where a press does nothing (Settings → Updates). On Home a press always acts: it opens
  // Settings → Updates, whose tab then drops the request where no import is offered. So with a line in the import
  // button's place, Home's "Try again" carries no held marks and still opens the tab (the orchestrator's ruling on fix
  // round 1's reading).
  it('a line in the import button’s place (UPD-POLICY-MANAGED): “Try again” carries no held marks and opens Settings → Updates', async () => {
    const user = userEvent.setup()
    const { onTryImport } = await homeStart(
      updatesStatus({
        drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK'), policy: { install: 'managed', maxVersion: null, file: 'read' } })
      })
    )
    await settled()
    const tryAgain = within(slotNotice()!).getByRole('button', { name: 'Try again' })
    expect(tryAgain).not.toHaveAttribute('aria-disabled')
    expect(tryAgain).not.toHaveClass('update-held')
    expect(tryAgain).toBeEnabled()
    await user.click(tryAgain)
    expect(onTryImport).toHaveBeenCalledTimes(1)
  })
})

// Verify-1's R1 (disposition U-3: "Home never takes an answer kept for an import place"): an import's answer that comes
// back after Settings → Updates is gone is kept for the next import place. Home is none: a mount of Home in between takes
// nothing of it (an old-file question it took would hold its offer, with no question on screen), and Settings → Updates
// shows it when it opens.
describe('Home never takes an import’s late answer (T7.9 part C fix round 1, U-3; verify-1 R1)', () => {
  it('an import in Settings → Updates, Home while its answer comes, another screen and Home again: Home takes nothing of it; Settings → Updates then shows it', async () => {
    vi.resetModules()
    const { I18nProvider } = await import('../../src/renderer/i18n')
    const { HomeScreen } = await import('../../src/renderer/screens/HomeScreen')
    const { SettingsScreen } = await import('../../src/renderer/screens/SettingsScreen')
    const OLD_FILE: ImportFileAnswer = {
      kind: 'confirm',
      token: 'token-1',
      update: { version: '0.3.0', issued: '2025-01-02T00:00:00Z', summary: null },
      notice: { code: 'UPD-OLD-FILE', params: { issued: '2025-01-02T00:00:00Z' } },
      notices: []
    }
    const USE_IT = 'Use this file anyway'
    const user = userEvent.setup()
    const answer = deferred<ImportFileAnswer>()
    const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => answer.promise)
    const reads = vi.fn(async () => updatesStatus({ drive: readyDrive('0.2.0') }))
    stubHomeApi({ updatesStatus: reads, updatesImportFile: importFile })
    const settings = (): void => {
      render(
        <I18nProvider>
          <SettingsScreen tab="updates" />
        </I18nProvider>
      )
    }
    const home = (): void => {
      render(
        <I18nProvider>
          <HomeScreen onNavigate={vi.fn()} />
        </I18nProvider>
      )
    }

    settings()
    await user.click(await screen.findByRole('button', { name: 'Install update from a file…' }))
    expect(importFile).toHaveBeenCalledTimes(1)
    cleanup()
    home()
    await screen.findByRole('button', { name: 'Restart and update' })
    const before = reads.mock.calls.length
    answer.resolve(OLD_FILE)
    // The gone call reads once more, then keeps its answer for the next import place.
    await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(before))
    await act(async () => {})

    // Another screen, then Home again: its mount read takes nothing.
    cleanup()
    home()
    const offer = await screen.findByRole('button', { name: 'Restart and update' })
    await act(async () => {})
    expect(offer).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByRole('button', { name: USE_IT })).not.toBeInTheDocument()

    cleanup()
    settings()
    expect(await screen.findByRole('button', { name: USE_IT })).toBeVisible()
  })
})

// App-update T8.3 (docs/app-updates.md §6.9 "The re-verification (2a)"; §5.7 "One notice at a time" (P8), `appDamaged`;
// notices/codes-p8.json `appDamaged`; T8.C's deck: `{systems}` the systems' short names, Windows, Mac, Linux, in the
// order win32, darwin, linux, joined as the language joins a list): UPD-APP-DAMAGED on Home. Its rank is Settings →
// Updates' rows (UpdatesTab.test.tsx); the unlock card never shows it (WorkspaceGate.test.tsx).
describe('Home — UPD-APP-DAMAGED (T8.3; codes-p8.json `appDamaged`)', () => {
  interface P8Golden {
    appDamaged: { places: string[]; buttons: unknown[]; copyButton: boolean; keys: { text: string; help: string } }
  }
  const P8 = golden<P8Golden>('notices', 'codes-p8.json')
  const COPY = 'Copy update details for support'
  const HELP_NO_GO_BACK =
    'HilbertRaum can’t repair this from here. A security program on this computer (an antivirus program, for example) may be ' +
    'changing files on the drive: try another computer, or ask your IT administrator.'

  it('stands on Home, naming the damaged systems in order; help `.helpNoGoBack` (no “Go back” offered); the copy button and no button of its own; `shown` once; its ✕ closes it for the run', async () => {
    expect(P8.appDamaged.places).toContain('Home')
    expect(P8.appDamaged).toMatchObject({ buttons: [], copyButton: true })
    const user = userEvent.setup()
    const { notice, mount } = await homeStart(standingStatus({ appDamaged: ['win32', 'darwin', 'linux'] }))
    await settled()
    expect(slotCodes()).toEqual(['UPD-APP-DAMAGED'])
    const banner = slotNotice()!
    expect(within(banner).getByText('HilbertRaum for Windows, Mac, and Linux on this drive is damaged or incomplete.')).toBeVisible()
    expect(within(banner).getByText(HELP_NO_GO_BACK)).toBeInTheDocument()
    expect(within(banner).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '').sort()).toEqual([COPY, 'Dismiss'])
    await waitFor(() => expect(notice).toHaveBeenCalledWith({ event: 'shown', code: 'UPD-APP-DAMAGED' }))

    await user.click(within(banner).getByRole('button', { name: 'Dismiss' }))
    expect(slotCodes()).toEqual([])
    await waitFor(() => expect(notice).toHaveBeenCalledWith({ event: 'closed', code: 'UPD-APP-DAMAGED' }))
    // Closed for the run: Home mounted again in the same start shows it no more, and reports nothing more.
    cleanup()
    mount()
    await settled()
    expect(slotCodes()).toEqual([])
    expect(notice.mock.calls.filter(([call]) => call?.code === 'UPD-APP-DAMAGED').map(([call]) => call?.event)).toEqual(['shown', 'closed'])
  })

  // T8.8a fix round 1, K1 (reviews r3 F1/F3, r4 m4): the re-verification (2a) runs after Home's first read, and Home's
  // slot polls nothing while nothing goes. It reads the status again at main's `models:afterUpdateChanged`, sent once
  // the hook's per-drive part has ended, so the notice shows in the same run.
  it('a damage found after Home\u{2019}s first read shows at `models:afterUpdateChanged` (K1)', async () => {
    const main = { status: standingStatus({}) }
    const listeners = new Set<() => void>()
    const onAfterUpdateChanged = vi.fn((listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    })
    await homeStart(() => main.status, { onAfterUpdateChanged })
    await settled()
    expect(slotCodes()).toEqual([])
    main.status = standingStatus({ appDamaged: ['win32'] })
    await act(async () => listeners.forEach((listener) => listener()))
    await waitFor(() => expect(slotCodes()).toEqual(['UPD-APP-DAMAGED']))
  })

  it('in German, the systems are joined as German joins a list', async () => {
    await homeStart(standingStatus({ appDamaged: ['win32', 'linux'] }), {}, 'de')
    await settled()
    expect(within(slotNotice()!).getByText('HilbertRaum für Windows und Linux auf diesem Laufwerk ist beschädigt oder unvollständig.')).toBeVisible()
  })

  // The help while "Go back" is offered (record: `.help`, the two steps), which the slot passes once T7.5b offers
  // "Go back" (its seam: `appDamagedMessage`'s `goBack`); `{address}` is the update address, as every paired code's.
  it('the message: `.help` with the two steps while “Go back” to a version is offered, else `.helpNoGoBack`', async () => {
    const en: Translate = { lang: 'en', t: (key, params) => t('en', key, params), tCount: (keyBase, count, params) => tCount('en', keyBase, count, params) }
    expect(P8.appDamaged.keys.help).toContain('updates.outcome.appDamaged.help while')
    expect(appDamagedMessage(['darwin'], { version: '1.0.0' }, '1.1.0', en)).toEqual({
      code: 'UPD-APP-DAMAGED',
      text: 'HilbertRaum for Mac on this drive is damaged or incomplete.',
      detail: null,
      help:
        'To repair it, go back to version 1.0.0 in Settings → Updates, then install version 1.1.0 again from its update file. ' +
        `If you no longer have that file, you can download it from ${UPDATE_ADDRESS}.`
    })
    expect(appDamagedMessage(['darwin'], null, '1.1.0', en).help).toBe(HELP_NO_GO_BACK)
  })
})
