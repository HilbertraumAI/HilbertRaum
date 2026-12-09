// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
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
