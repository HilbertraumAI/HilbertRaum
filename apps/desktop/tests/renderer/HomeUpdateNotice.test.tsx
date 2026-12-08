// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DISMISSED_REMINDERS_KEY } from '../../src/renderer/screens/updates/update-reminders'
import type { UpdatesStatus } from '../../src/shared/updates/import-types'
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
