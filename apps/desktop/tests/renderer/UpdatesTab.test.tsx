// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import type { PreloadApi } from '../../src/preload'
import { SettingsScreen } from '../../src/renderer/screens/SettingsScreen'
import { __resetSupportCopyForTests } from '../../src/renderer/screens/updates/SupportCopy'
import { warningMessage, type Translate } from '../../src/renderer/screens/updates/update-messages'
import { t, tCount, type UiLanguage } from '../../src/shared/i18n'
import { ru } from '../../src/shared/i18n/ru'
import { tr } from '../../src/shared/i18n/tr'
import type {
  DiscardStagedAnswer,
  ImportFileAnswer,
  ImportRefusal,
  ImportUpdateFacts,
  SupportDetailsAnswer,
  UpdatesStatus
} from '../../src/shared/updates/import-types'
import type { SystemFloor } from '../../src/shared/updates/types'
import { deferred, type Deferred } from '../helpers/deferred'
import { renderHome, stubHomeApi } from '../helpers/home-screen'
import { stubApi } from '../helpers/renderer'
import { preparedDrive, updatesStatus } from '../helpers/status'

// Settings → Updates (app-update T6.4b; copy deck §3.1, §3.3–§3.5; docs/app-updates.md §3.5, §3.7, §5.7, §8.4): the
// version card, the import with the line that stands in its button's place, a run's states and answers, the prepared
// update's card, and one notice at a time. The answers and the status are the PR-6a channels' shapes, stubbed; the
// reminders are proven here with an injected status, since a dev build has no build date (build-date.json is null).

/** Noon UTC on 8 December 2026: the same local date wherever CI runs (UTC-11 to UTC+11). */
const NOW = '2026-12-08T12:00:00Z'

// T6.9b F1a: each update place has a visually hidden polite region that repeats a line two animation frames after it
// shows (`StatusRegion.tsx`). The rows of this file find what is shown on screen, so text queries skip the region's
// copies (its lines are the children of a `.sr-only` element); the region's own rows read it directly. This file runs in
// a fork of its own (`isolate: true`), so the setting stays here.
configure({ defaultIgnore: 'script, style, .sr-only *' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  window.localStorage.clear()
})

/** A prepared drive on which an update can be imported: the import button is offered. */
const CALM = updatesStatus({ drive: preparedDrive() })

const IMPORT = 'Install update from a file…'
const HINT = 'This version doesn’t look for updates on the internet. You install them from a file.'
const FAILED = 'Installing an update from a file isn’t possible right now. Start HilbertRaum again, then try once more.'
const SWEEPING =
  'HilbertRaum is checking the update files on this drive. Until that is finished, an update can’t be installed or removed.'
const DAMAGED_TEXT =
  'The update that was prepared on this drive is damaged or incomplete, so it can’t be installed. Your workspace is unchanged.'
const POLICY_UNREADABLE_TEXT =
  'This drive’s policy file (config/policy.json) is missing or can’t be read. Updates can still be installed.'
const AGE_TEXT =
  'According to this computer’s date, this version of HilbertRaum is 10 months old. Newer versions, if there are any, ' +
  'are listed at https://update-address.invalid/from/0.0.0-test.'

const FACTS: ImportUpdateFacts = { version: '0.2.0', issued: null, summary: null }

/** The tab over stubbed update channels; `status` may change between reads (a function is asked at every read). */
function renderTab(status: UpdatesStatus | (() => UpdatesStatus), over: Partial<PreloadApi> = {}): UserEvent {
  const user = userEvent.setup()
  stubApi({
    updatesStatus: vi.fn(async () => (typeof status === 'function' ? status() : status)),
    ...over
  })
  render(<SettingsScreen tab="updates" />)
  return user
}

/** A channel that rejects as Electron does when its handler is missing (record §3.5 "The service and its start"). */
const noHandler = (channel: string): (() => Promise<never>) =>
  vi.fn(async () => {
    throw new Error(`No handler registered for 'updates:${channel}'`)
  })

/** The `<details>` part of a notice that a heading opens. */
const partOf = (heading: HTMLElement): HTMLElement => heading.closest('details') as HTMLElement

describe('Settings → Updates — the version card and how updates arrive', () => {
  it.each([
    ['a root that is no prepared drive', { kind: 'none' } as const, false],
    ['a prepared drive with no support month', preparedDrive(), false],
    ['a drive the Kit builder stamped', preparedDrive({ supportEnd: { state: 'month', month: '2031-12' } }), true]
  ])('%s: the version, its date, and the support end and announcement on a Kit only', async (_title, drive, kit) => {
    renderTab(updatesStatus({ runningVersion: '0.1.66', buildDate: '2027-03-12T10:00:00Z', drive }))
    const card = (await screen.findByRole('heading', { name: 'This version' })).closest('section') as HTMLElement
    expect(within(card).getByText('Version')).toBeVisible()
    expect(within(card).getByText('0.1.66')).toBeVisible()
    expect(within(card).getByText('Date of this version')).toBeVisible()
    expect(within(card).getByText('March 12, 2027')).toBeVisible()
    const supportEnd = within(card).queryByText('Security updates until at least the end of December 2031.')
    if (kit) expect(supportEnd).toBeVisible()
    else expect(supportEnd).not.toBeInTheDocument()

    const arrive = screen.getByRole('heading', { name: 'How you get updates' }).closest('section') as HTMLElement
    expect(
      within(arrive).getByText(
        'New versions are listed at https://update-address.invalid. If that page can’t be reached, use ' +
          'https://github.com/HilbertraumAI/HilbertRaum/releases.'
      )
    ).toBeVisible()
    const announce = within(arrive).queryByText(
      'We announce important updates by email. If you didn’t buy this drive directly from us, register at ' +
        'https://registration-address.invalid to be told about security updates. Only an email address is needed.'
    )
    if (kit) expect(announce).toBeVisible()
    else expect(announce).not.toBeInTheDocument()
  })

  it('a build with no date shows no date row, and no reminder', async () => {
    renderTab(updatesStatus({ buildDate: null, drive: preparedDrive() }))
    const card = (await screen.findByRole('heading', { name: 'This version' })).closest('section') as HTMLElement
    expect(within(card).queryByText('Date of this version')).not.toBeInTheDocument()
    expect(screen.queryByText(/^Reference: UPD-AGE-REMINDER$/)).not.toBeInTheDocument()
  })
})

describe('Settings → Updates — the line in the import button’s place (record §3.7)', () => {
  const MANAGED = { install: 'managed', maxVersion: null, file: 'read' } as const
  const INVALID = { install: 'invalid', maxVersion: null, file: 'read' } as const

  // Each row holds every later cause too, so the line shown is the first in the import's own order.
  it.each<[string, UpdatesStatus, string, string, string]>([
    [
      'UPD-NOT-AVAILABLE (a build without keys, as this tree is)',
      updatesStatus({ available: false }),
      'UPD-NOT-AVAILABLE',
      'This copy of HilbertRaum can’t install update files.',
      'To get a newer version, download it from where you got this copy, and use the new download in place of this one.'
    ],
    [
      'UPD-NOT-AVAILABLE before every drive cause',
      updatesStatus({
        available: false,
        drive: preparedDrive({ policy: MANAGED, updatesFolder: 'not-real', inProgress: true, sweeping: true })
      }),
      'UPD-NOT-AVAILABLE',
      'This copy of HilbertRaum can’t install update files.',
      'To get a newer version, download it from where you got this copy, and use the new download in place of this one.'
    ],
    [
      'UPD-NOT-A-DRIVE',
      updatesStatus({ drive: { kind: 'none' } }),
      'UPD-NOT-A-DRIVE',
      'This copy of HilbertRaum isn’t running from a drive that was set up for HilbertRaum, so it can’t install update files.',
      'If you have such a drive, quit this copy and double-click Start HilbertRaum on the drive, then install the update ' +
        'there. Otherwise, download the new version from https://update-address.invalid/from/0.0.0-test and use it in ' +
        'place of this copy.'
    ],
    [
      'UPD-POLICY-MANAGED',
      updatesStatus({ drive: preparedDrive({ policy: MANAGED, updatesFolder: 'not-real', inProgress: true, sweeping: true }) }),
      'UPD-POLICY-MANAGED',
      'Updates for this drive are managed by your organization.',
      'For updates on this drive, ask your IT administrator.'
    ],
    [
      'UPD-POLICY-INVALID',
      updatesStatus({ drive: preparedDrive({ policy: INVALID, updatesFolder: 'not-real', inProgress: true, sweeping: true }) }),
      'UPD-POLICY-INVALID',
      'This drive’s policy has an invalid value for updates, so updates can’t be installed here.',
      'Ask your IT administrator to correct the policy. If you manage this drive yourself, correct the updates entry in ' +
        'the file config/policy.json on the drive.'
    ],
    [
      'UPD-CANT-WRITE-DRIVE while updates/ is no real folder, with that cause in place of its help',
      updatesStatus({ drive: preparedDrive({ updatesFolder: 'not-real', inProgress: true, sweeping: true }) }),
      'UPD-CANT-WRITE-DRIVE',
      'HilbertRaum couldn’t make changes in the updates folder on this drive. Your workspace is unchanged.',
      'The updates folder on this drive is not a normal folder (it is a link or a file), so updates can’t be installed ' +
        'here. To change that, rename it in your file manager.'
    ],
    [
      'UPD-IN-PROGRESS',
      updatesStatus({ drive: preparedDrive({ inProgress: true, sweeping: true }) }),
      'UPD-IN-PROGRESS',
      'An update of this drive was started and isn’t finished yet. It has to be finished first.',
      'Choose Continue the update. You can also quit HilbertRaum and double-click Start HilbertRaum on the drive: that ' +
        'continues the update too.'
    ]
  ])('%s stands there alone, its help open, with no ✕ and no import button', async (_title, status, code, text, help) => {
    renderTab(status)
    expect(await screen.findByText(text)).toBeVisible()
    expect(screen.getByText(help)).toBeVisible()
    expect(partOf(screen.getByText('What you can do'))).toHaveAttribute('open')
    expect(screen.getAllByText(/^Reference: /).map((line) => line.textContent)).toEqual([`Reference: ${code}`])
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  })

  it('code 23’s own help does not show while updates/ is no real folder', async () => {
    renderTab(updatesStatus({ drive: preparedDrive({ updatesFolder: 'not-real' }) }))
    await screen.findByText('HilbertRaum couldn’t make changes in the updates folder on this drive. Your workspace is unchanged.')
    expect(screen.queryByText(/^Check that the drive is still connected/)).not.toBeInTheDocument()
  })

  it('while the drive check runs, its text stands there, with no code', async () => {
    renderTab(updatesStatus({ drive: preparedDrive({ sweeping: true }) }))
    expect(await screen.findByText(SWEEPING)).toBeVisible()
    expect(screen.queryByText(/^Reference: /)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  })

  it('where an update can be installed, the hint stands with the button, and the drive’s version limit under it', async () => {
    renderTab(updatesStatus({ drive: preparedDrive({ policy: { install: 'allowed', maxVersion: '0.3.0', file: 'read' } }) }))
    expect(await screen.findByRole('button', { name: IMPORT })).toBeEnabled()
    expect(screen.getByText(HINT)).toBeVisible()
    expect(screen.getByText('Your organization allows updates on this drive up to version 0.3.0.')).toBeVisible()
  })
})

describe('Settings → Updates — a run and its answers (record §3.5)', () => {
  it('a run shows each state with its progress and Cancel, then its answer', async () => {
    let current = CALM
    const answer = deferred<ImportFileAnswer>()
    const importFile = vi.fn(() => answer.promise)
    const user = renderTab(() => current, { updatesImportFile: importFile })

    await user.click(await screen.findByRole('button', { name: IMPORT }))
    expect(importFile).toHaveBeenCalledWith()
    expect(await screen.findByText('Checking whether an update can be installed here…')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible()
    // T6.9b F1a (ruling G4): the import button stays during a run, marked disabled; it takes no press.
    expect(screen.getByRole('button', { name: IMPORT })).toHaveAttribute('aria-disabled', 'true')

    current = { ...CALM, import: { state: 'choosing' } }
    expect(await screen.findByText('Choose the update file in the window that opened.')).toBeVisible()

    current = { ...CALM, import: { state: 'copying', done: 25, total: 100, update: FACTS, notices: [] } }
    expect(await screen.findByText('Copying the update to this drive and checking it… 25%')).toBeVisible()
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '25')
    expect(screen.getByText('You can keep working while this runs.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible()

    current = { ...CALM, import: { state: 'committing', update: FACTS, notices: [] } }
    expect(await screen.findByText('Finishing…')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()

    current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) })
    answer.resolve({ kind: 'staged', update: FACTS, notices: [] })
    expect(await screen.findByRole('heading', { name: 'Prepared update' })).toBeVisible()
    expect(screen.getByRole('button', { name: IMPORT })).toBeEnabled()
    expect(screen.queryByText('Finishing…')).not.toBeInTheDocument()
  })

  it('a run started before this screen opened (a lock, the unlock screen) shows as it runs, with its Cancel (A14)', async () => {
    const cancel = vi.fn(async () => ({ kind: 'stopping' as const }))
    const user = renderTab(
      updatesStatus({ drive: preparedDrive(), import: { state: 'copying', done: 3, total: 4, update: FACTS, notices: [] } }),
      { updatesCancel: cancel }
    )
    expect(await screen.findByText('Copying the update to this drive and checking it… 75%')).toBeVisible()
    // T6.9b F1a (ruling G4): the same button, never a fresh one: it stands marked disabled while the run goes.
    expect(screen.getByRole('button', { name: IMPORT })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Stopping…')).toBeVisible()
  })

  const OLD_FILE: ImportFileAnswer = {
    kind: 'confirm',
    token: 'token-1',
    update: { version: '0.2.0', issued: '2025-01-02T00:00:00Z', summary: null },
    notice: { code: 'UPD-OLD-FILE', params: { issued: '2025-01-02T00:00:00Z' } },
    notices: []
  }
  const OLD_FILE_TEXT =
    'This update file is from January 2, 2025. According to this computer’s date, that is more than a year ago, so a ' +
    'newer update may exist.'

  it('the old-file question: “Use this file anyway” hands its token back', async () => {
    const importFile = vi
      .fn<PreloadApi['updatesImportFile']>()
      .mockResolvedValueOnce(OLD_FILE)
      .mockResolvedValueOnce({ kind: 'closed' })
    const user = renderTab(CALM, { updatesImportFile: importFile })
    await user.click(await screen.findByRole('button', { name: IMPORT }))

    expect(await screen.findByText(OLD_FILE_TEXT)).toBeVisible()
    expect(screen.getByText('Version 0.2.0 of HilbertRaum')).toBeVisible()
    expect(partOf(screen.getByText('What you can do'))).not.toHaveAttribute('open')
    expect(screen.getByText('Reference: UPD-OLD-FILE')).toBeInTheDocument()
    // T6.9b F1a (ruling G4): the import button stays while the question stands, marked disabled.
    expect(screen.getByRole('button', { name: IMPORT })).toHaveAttribute('aria-disabled', 'true')

    await user.click(screen.getByRole('button', { name: 'Use this file anyway' }))
    expect(importFile).toHaveBeenCalledTimes(2)
    expect(importFile).toHaveBeenLastCalledWith({ confirmToken: 'token-1' })
    expect(await screen.findByRole('button', { name: IMPORT })).toBeEnabled()
    expect(screen.queryByText(OLD_FILE_TEXT)).not.toBeInTheDocument()
  })

  it('the old-file question’s Cancel spends its token through updates:cancel and closes the question', async () => {
    const importFile = vi.fn(async () => OLD_FILE)
    const cancel = vi.fn(async () => ({ kind: 'idle' as const }))
    const user = renderTab(CALM, { updatesImportFile: importFile, updatesCancel: cancel })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    await screen.findByText(OLD_FILE_TEXT)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: IMPORT })).toBeEnabled()
    expect(screen.queryByText(OLD_FILE_TEXT)).not.toBeInTheDocument()
    expect(importFile).toHaveBeenCalledTimes(1)
  })

  it('after Cancel answered “stopping”, the run’s old-file question is dropped: its token is spent', async () => {
    let current = CALM
    const answer = deferred<ImportFileAnswer>()
    const importFile = vi.fn(() => answer.promise)
    const cancel = vi.fn(async () => ({ kind: 'stopping' as const }))
    const user = renderTab(() => current, { updatesImportFile: importFile, updatesCancel: cancel })

    await user.click(await screen.findByRole('button', { name: IMPORT }))
    current = { ...CALM, import: { state: 'checking' } }
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Stopping…')).toBeVisible()

    current = CALM
    answer.resolve(OLD_FILE)
    expect(await screen.findByText('Cancelled. Nothing was installed.')).toBeVisible()
    expect(screen.queryByText(OLD_FILE_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Use this file anyway' })).not.toBeInTheDocument()
    expect(importFile).toHaveBeenCalledTimes(1)
  })

  it.each<[string, ImportFileAnswer, string | null]>([
    ['cancelled', { kind: 'cancelled' }, 'Cancelled. Nothing was installed.'],
    ['busy', { kind: 'busy' }, 'HilbertRaum is still busy with the update files on this drive. Try again in a moment.'],
    [
      'expired',
      { kind: 'expired' },
      'This confirmation is no longer valid, so nothing was installed. To start again, choose Install update from a file…'
    ],
    ['closed (the file window closed without a file)', { kind: 'closed' }, null]
  ])('the answer %s shows its line, if any, beside the button', async (_title, answer, line) => {
    const user = renderTab(CALM, { updatesImportFile: vi.fn(async () => answer) })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    expect(await screen.findByRole('button', { name: IMPORT })).toBeEnabled()
    if (line !== null) expect(await screen.findByText(line)).toBeVisible()
    for (const other of ['Cancelled.', 'HilbertRaum is still busy', 'This confirmation is no longer valid']) {
      if (line === null || !line.startsWith(other)) expect(screen.queryByText(new RegExp(`^${other}`))).not.toBeInTheDocument()
    }
  })

  it('“busy” with a run in the status shows nothing: that run is the explanation, while it runs and after it ends', async () => {
    let current = CALM
    const user = renderTab(() => current, {
      updatesImportFile: vi.fn(async () => {
        current = { ...CALM, import: { state: 'copying', done: 1, total: 2, update: FACTS, notices: [] } }
        return { kind: 'busy' as const }
      })
    })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    expect(await screen.findByText('Copying the update to this drive and checking it… 50%')).toBeVisible()
    expect(screen.queryByText(/still busy/)).not.toBeInTheDocument()

    current = CALM
    expect(await screen.findByRole('button', { name: IMPORT })).toBeEnabled()
    expect(screen.queryByText(/still busy/)).not.toBeInTheDocument()
  })

  it.each<[string, ImportRefusal, string, string | null, string]>([
    [
      'UPD-NOT-GENUINE',
      { code: 'UPD-NOT-GENUINE', params: {} },
      'This file’s signature is not valid, so HilbertRaum can’t confirm that it is a genuine HilbertRaum update. Nothing ' +
        'was installed. Your workspace is unchanged.',
      null,
      'Delete this file, and download the update file from https://update-address.invalid.'
    ],
    [
      'UPD-DRIVE-FULL with both sizes known',
      { code: 'UPD-DRIVE-FULL', params: { requiredBytes: 2_400_000_000, freeBytes: 1_100_000_000 } },
      'There isn’t enough free space on this drive for the update. Your workspace is unchanged.',
      'The update needs at least 2.4 GB of free space. This drive has 1.1 GB free.',
      'Free up some space on this drive, then try again. Don’t delete the workspace folder: it holds your documents and chats.'
    ],
    [
      'UPD-OS-TOO-OLD',
      { code: 'UPD-OS-TOO-OLD', params: { runningVersion: '0.1.66', system: 'win32', floor: '10.0.22000', hostVersion: '10.0.19045' } },
      'This update needs Windows version 10.0.22000 or newer. This computer has Windows version 10.0.19045, so the update ' +
        'can’t be installed on this computer.',
      null,
      'You can keep using version 0.1.66 of HilbertRaum on this computer. To install the update, this computer’s system ' +
        'has to be updated first. More at https://update-address.invalid/from/0.1.66.'
    ],
    [
      'UPD-SAME-OR-OLDER',
      { code: 'UPD-SAME-OR-OLDER', params: { version: '0.1.60', runningVersion: '0.1.66', driveVersion: null } },
      'This update file contains version 0.1.60 of HilbertRaum. That is not newer than what this drive already has, so ' +
        'there is nothing to install. You are using version 0.1.66.',
      null,
      'If you’re looking for a version newer than 0.1.66, see https://update-address.invalid.'
    ]
  ])('a refusal (%s) shows its text with its help open, and closes with its ✕', async (_title, refusal, text, sizes, help) => {
    const user = renderTab(CALM, { updatesImportFile: vi.fn(async () => ({ kind: 'refused' as const, refusal })) })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    expect(await screen.findByText(text)).toBeVisible()
    if (sizes !== null) expect(screen.getByText(sizes)).toBeVisible()
    else expect(screen.queryByText(/^The update needs at least/)).not.toBeInTheDocument()
    expect(screen.getByText(help)).toBeVisible()
    expect(screen.getByText(`Reference: ${refusal.code}`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: IMPORT })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(text)).not.toBeInTheDocument()
  })

  it('UPD-DRIVE-FULL after a full drive (no sizes known) shows no sizes line', async () => {
    const user = renderTab(CALM, {
      updatesImportFile: vi.fn(async () => ({
        kind: 'refused' as const,
        refusal: { code: 'UPD-DRIVE-FULL' as const, params: { requiredBytes: null, freeBytes: null } }
      }))
    })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    await screen.findByText('There isn’t enough free space on this drive for the update. Your workspace is unchanged.')
    expect(screen.queryByText(/^The update needs at least/)).not.toBeInTheDocument()
  })
})

describe('Settings → Updates — every rejection of an update channel is the generic failure, never its message', () => {
  // The status row has no step: its read fails on mount, and the findBy below must already be waiting when it does.
  it.each<[string, UpdatesStatus, Partial<PreloadApi>, ((user: UserEvent) => Promise<void>) | null]>([
    ['updates:status', CALM, { updatesStatus: noHandler('status') }, null],
    [
      'updates:importFile',
      CALM,
      { updatesImportFile: noHandler('importFile') },
      async (user) => user.click(await screen.findByRole('button', { name: IMPORT }))
    ],
    [
      'updates:cancel',
      updatesStatus({ drive: preparedDrive(), import: { state: 'copying', done: 1, total: 4, update: FACTS, notices: [] } }),
      { updatesCancel: noHandler('cancel') },
      async (user) => user.click(await screen.findByRole('button', { name: 'Cancel' }))
    ],
    [
      'updates:discardStaged',
      updatesStatus({ drive: preparedDrive({ staged: { version: '0.4.0' } }) }),
      { updatesDiscardStaged: noHandler('discardStaged') },
      async (user) => user.click(await screen.findByRole('button', { name: 'Don’t install this update' }))
    ]
  ])('%s', async (_channel, status, over, step) => {
    const user = renderTab(status, over)
    if (step) await step(user)
    expect(await screen.findByText(FAILED)).toBeVisible()
    expect(document.body.textContent).not.toContain('No handler registered')
  })
})

describe('Settings → Updates — the prepared update (rulings Q4: what this window knows of it)', () => {
  it('known from the status alone (an earlier session), the card shows the version only, and never promises an install', async () => {
    renderTab(updatesStatus({ drive: preparedDrive({ staged: { version: '0.9.0' } }) }))
    const card = (await screen.findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
    expect(within(card).getByText('Version 0.9.0 of HilbertRaum')).toBeVisible()
    expect(within(card).queryByText(/^Date of this update/)).not.toBeInTheDocument()
    expect(within(card).queryByText('About this update')).not.toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Don’t install this update' })).toBeEnabled()
    expect(within(card).getByText('This removes the prepared update from this drive. Your update file isn’t changed.')).toBeVisible()
    expect(card.textContent).not.toMatch(/will (be )?install|verified/i)
  })

  it('imported in this window, the card shows every fact of the answer; “Don’t install this update” removes it', async () => {
    let current = CALM
    const staged = updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' } }) })
    const discard = vi.fn(async () => {
      current = CALM
      return { kind: 'discarded' as const, version: '0.3.0' }
    })
    const user = renderTab(() => current, {
      updatesImportFile: vi.fn(async () => {
        current = staged
        return {
          kind: 'staged' as const,
          update: { version: '0.3.0', issued: '2027-05-03T00:00:00Z', summary: 'Faster answers from long documents.' },
          notices: [
            { code: 'UPD-ISSUED-IN-FUTURE' as const, params: { issued: '2027-05-03T00:00:00Z' } },
            {
              code: 'UPD-OTHER-SYSTEM-FLOOR' as const,
              params: { floors: [{ system: 'win32' as const, floor: '10.0.19045' }, { system: 'darwin' as const, floor: '13.0' }] }
            }
          ]
        }
      }),
      updatesDiscardStaged: discard
    })
    await user.click(await screen.findByRole('button', { name: IMPORT }))

    const card = (await screen.findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
    expect(within(card).getByText('Version 0.3.0 of HilbertRaum')).toBeVisible()
    expect(within(card).getByText('Date of this update: May 3, 2027')).toBeVisible()
    expect(within(card).getByText('About this update')).toBeVisible()
    expect(within(card).getByText('Faster answers from long documents.')).toBeVisible()
    expect(
      within(card).getByText('This update file is dated May 3, 2027. According to this computer’s date, that is in the future.')
    ).toBeVisible()
    expect(
      within(card).getByText(
        'After this update, HilbertRaum on this drive needs at least: Windows version 10.0.19045, macOS 13.0. A computer ' +
          'with an older system can’t start the new version from this drive.'
      )
    ).toBeVisible()
    // Warnings show their help closed (record §3.7).
    expect(
      within(card).getByText(
        'Check this computer’s date and time, and correct them in this computer’s settings if they are wrong. The update ' +
          'isn’t refused because of this.'
      )
    ).not.toBeVisible()
    expect(card.textContent).not.toMatch(/will (be )?install|verified/i)

    await user.click(within(card).getByRole('button', { name: 'Don’t install this update' }))
    expect(discard).toHaveBeenCalledWith({ version: '0.3.0' })
    expect(await screen.findByText('The prepared update was removed from this drive.')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Prepared update' })).not.toBeInTheDocument()
  })

  it('while an update of the drive is in progress, the card offers no “Don’t install this update”', async () => {
    renderTab(updatesStatus({ drive: preparedDrive({ staged: { version: '0.5.0' }, inProgress: true }) }))
    const card = (await screen.findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
    expect(within(card).getByText('Version 0.5.0 of HilbertRaum')).toBeVisible()
    expect(within(card).queryByRole('button', { name: 'Don’t install this update' })).not.toBeInTheDocument()
  })
})

// App-update T6.6 step L (Δ-106; copy deck code 14: `{systems}` is a list in the user's language, Windows, Mac, Linux):
// English keeps the deck's comma list, with no "and"; where CLDR's list joins the systems with a bare space (tr and ru
// in CLDR 48), the list carries separators. This file renders English only, so these rows ask `warningMessage` in each
// language. CLDR's list data differs between Node versions (CI runs Node 22 and 24), so the tr and ru rows hold what the
// fix guarantees on any of them (step L rulings, S-L2): code 14's own text around the list, each system's own text in
// order, and between two systems a separator that is more than whitespace. Every text comes from the language's own
// catalog, so the ru row holds when ru's English placeholders are translated.
describe('Settings → Updates — code 14 lists the systems with separators in every language (Δ-106)', () => {
  const WINDOWS: SystemFloor = { system: 'win32', floor: '10.0.19045' }
  const MAC: SystemFloor = { system: 'darwin', floor: '13.0' }
  const LINUX: SystemFloor = { system: 'linux', floor: '2.31' }

  /** `lang`'s binding, as the renderer's `I18nProvider` makes it (`renderer/i18n.tsx`, `bind`). */
  const inLanguage = (lang: UiLanguage): Translate => ({
    lang,
    t: (key, params) => t(lang, key, params),
    tCount: (keyBase, count, params) => tCount(lang, keyBase, count, params)
  })

  /** Code 14's text for these floors in `lang`. */
  const listed = (lang: UiLanguage, floors: readonly SystemFloor[]): string =>
    warningMessage({ code: 'UPD-OTHER-SYSTEM-FLOOR', params: { floors } }, inLanguage(lang)).text

  it.each<[string, UiLanguage, typeof tr | typeof ru, SystemFloor[]]>([
    ['tr, two systems (the form the app shows: never this computer’s own system)', 'tr', tr, [WINDOWS, MAC]],
    ['tr, three systems', 'tr', tr, [WINDOWS, MAC, LINUX]],
    ['ru, two systems', 'ru', ru, [WINDOWS, MAC]]
  ])('%s: code 14’s own text, each system in order, separated by more than whitespace', (_title, lang, catalog, floors) => {
    const text = listed(lang, floors)
    const frame = catalog['updates.import.otherSystemFloor.text'].split('{systems}')
    expect(frame).toHaveLength(2)
    const [before = '', after = ''] = frame
    expect(text.startsWith(before), text).toBe(true)
    expect(text.endsWith(after), text).toBe(true)
    const systems = text.slice(before.length, text.length - after.length)

    const separators: string[] = []
    let from = 0
    for (const [index, { system, floor }] of floors.entries()) {
      const item = catalog[`updates.system.${system}`].replace('{version}', floor)
      const at = systems.indexOf(item, from)
      expect(at, `«${item}» in order in «${systems}»`).toBeGreaterThanOrEqual(0)
      if (index > 0) separators.push(systems.slice(from, at))
      from = at + item.length
    }
    expect(separators.filter((separator) => !/\S/.test(separator)), `separators in «${systems}»`).toEqual([])
  })

  it('en, three systems: the comma list, with no “and”', () => {
    expect(listed('en', [WINDOWS, MAC, LINUX])).toBe(
      'After this update, HilbertRaum on this drive needs at least: Windows version 10.0.19045, macOS 13.0, Linux with ' +
        'glibc 2.31. A computer with an older system can’t start the new version from this drive.'
    )
  })
})

describe('Settings → Updates — one notice at a time (record §5.7)', () => {
  it('code 29 first, then code 33, then a reminder: each ✕ shows the next, and “Hide for 6 months” the last', async () => {
    const user = renderTab(
      updatesStatus({
        buildDate: '2026-01-15T08:00:00Z',
        drive: preparedDrive({
          notice: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} },
          policy: { install: 'allowed', maxVersion: null, file: 'unreadable' }
        })
      })
    )
    expect(await screen.findByText(DAMAGED_TEXT)).toBeVisible()
    expect(screen.queryByText(POLICY_UNREADABLE_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByText(AGE_TEXT)).not.toBeInTheDocument()
    expect(partOf(screen.getByText('What you can do'))).not.toHaveAttribute('open')

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(await screen.findByText(POLICY_UNREADABLE_TEXT)).toBeVisible()
    expect(screen.getByText('Reference: UPD-POLICY-UNREADABLE')).toBeInTheDocument()
    expect(screen.queryByText(AGE_TEXT)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(await screen.findByText(AGE_TEXT)).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Hide for 6 months' }))
    expect(screen.queryByText(AGE_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByText(/^Reference: /)).not.toBeInTheDocument()
  })

  it('a drive whose support ended more than 3 years ago: the reworded notice with today’s date and the years', async () => {
    // 8 December 2026 at noon UTC is the 8th or the 9th, by the zone of the computer that runs this row.
    const today = new Date(NOW).toLocaleDateString('en', { year: 'numeric', month: 'long', day: 'numeric' })
    renderTab(
      updatesStatus({
        buildDate: '2020-01-15T08:00:00Z',
        drive: preparedDrive({ supportEnd: { state: 'month', month: '2021-06' } })
      })
    )
    expect(
      await screen.findByText(
        `According to this computer’s date (${today}), this version of HilbertRaum is 6 years old, and the support period ` +
          'stated at purchase has ended: it ran until the end of June 2021. If the date is wrong, correct it in this ' +
          'computer’s settings. HilbertRaum keeps working as it is. Newer versions, if there are any, are listed at ' +
          'https://update-address.invalid/from/0.0.0-test.'
      )
    ).toBeVisible()
    expect(screen.getByText('Reference: UPD-SUPPORT-ENDED-LONG-AGO')).toBeInTheDocument()
  })
})

// App-update T6.10a (W-16; record §3.5 "A second `importFile` while one runs", §3.7 "The notices that carry 'Copy
// details for support'", §8.3; sheet R1–R3, Q7, Q15): "Copy update details for support" at the foot of the tab, with
// what the details hold, and inside "Details for support" of every notice the tab shows, with the notice's own code as
// the reference; the contact line beside each on a Kit only. While the call has not answered, the import controls are
// disabled and the drive check's text explains it once, beside the first of them on screen.
describe('Settings → Updates — Copy update details for support (app-update T6.10a)', () => {
  afterEach(() => __resetSupportCopyForTests())

  const COPY = 'Copy update details for support'
  const WHAT =
    'The details are plain text in English: the reference of the message you copy them from, if any; the versions of ' +
    'HilbertRaum and of this computer’s system; the HilbertRaum versions on this drive and the state of its Start ' +
    'HilbertRaum files; the end of this drive’s support period and its policy for updates; whether an update is ' +
    'prepared or unfinished, and how the last update attempts ended; this drive’s free space and whether it can be ' +
    'written to; and the last lines of the update log (starts, unlock attempts and update steps, with their times). The ' +
    'log lines and the results come from files on this drive. What this version of HilbertRaum itself writes, there ' +
    'and in the rest of the details, contains no file paths, no user or computer name, and none of your documents, ' +
    'chats or passwords. Another program or a person may have written into those files too: HilbertRaum removes the ' +
    'user names and folders of this computer that it recognizes from their lines, as well as it can, but parts of a ' +
    'path, a file name or a name can remain.'
  const CONTACT = 'Paste them into a message to support: https://support-contact.invalid'
  const COPIED = 'Copied to clipboard'
  const BLOCK = 'HilbertRaum support details\nReference: none\n'
  const DETAILS: SupportDetailsAnswer = { kind: 'details', text: BLOCK }
  const KIT = { supportEnd: { state: 'month', month: '2031-12' } } as const
  const MANAGED = { install: 'managed', maxVersion: null, file: 'read' } as const
  const STAGED = { staged: { version: '0.4.0' } } as const
  const BUILT_10_MONTHS_AGO = '2026-01-15T08:00:00Z'
  const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING
  const OLD_FILE: ImportFileAnswer = {
    kind: 'confirm',
    token: 'token-1',
    update: { version: '0.2.0', issued: '2025-01-02T00:00:00Z', summary: null },
    notice: { code: 'UPD-OLD-FILE', params: { issued: '2025-01-02T00:00:00Z' } },
    notices: []
  }

  /** The copy channel (answering `answer`) and the clipboard, for `renderTab`'s `over`. */
  function copyStubs(answer: () => Promise<SupportDetailsAnswer> = async () => DETAILS) {
    return { updatesSupportDetails: vi.fn(answer), copyToClipboard: vi.fn(async () => true) }
  }

  /** The foot's button: the last copy button, outside every notice. */
  const footButton = (): HTMLElement => screen.getAllByRole('button', { name: COPY }).at(-1) as HTMLElement

  /** The section (card) a text stands in. */
  const sectionOf = (el: HTMLElement): HTMLElement => el.closest('section') as HTMLElement

  it.each<[string, UpdatesStatus['drive'], boolean]>([
    ['a root that is no prepared drive', { kind: 'none' }, false],
    ['a prepared drive with no support month', preparedDrive(), false],
    ['a Kit', preparedDrive(KIT), true]
  ])('the foot, on %s: the button with no reference, what the details hold, the contact line on a Kit only', async (_title, drive, kit) => {
    const copy = copyStubs()
    const user = renderTab(updatesStatus({ drive }), copy)
    const arrive = sectionOf(await screen.findByRole('heading', { name: 'How you get updates' }))
    const foot = footButton()
    expect(foot.closest('details')).toBeNull()
    expect(arrive.compareDocumentPosition(foot) & FOLLOWS).toBeTruthy()
    const what = screen.getByText(WHAT)
    expect(foot.compareDocumentPosition(what) & FOLLOWS).toBeTruthy()
    const contact = screen.queryAllByText(CONTACT)
    expect(contact).toHaveLength(kit ? 1 : 0)
    if (kit) expect(what.compareDocumentPosition(contact[0]!) & FOLLOWS).toBeTruthy()

    await user.click(foot)
    expect(copy.updatesSupportDetails.mock.calls).toEqual([[]])
    expect(await screen.findByText(COPIED)).toHaveAttribute('role', 'status')
    expect(copy.copyToClipboard).toHaveBeenCalledWith(BLOCK)
  })

  // Record §3.7: every notice the tab can show carries the button, its own code as the reference, above the reference
  // line; one row per place that renders a notice (sheet R1), on a Kit and elsewhere.
  type Site = { status: UpdatesStatus | (() => UpdatesStatus); over?: Partial<PreloadApi>; step?: (user: UserEvent) => Promise<void> }
  const clickImport = async (user: UserEvent): Promise<void> => user.click(await screen.findByRole('button', { name: IMPORT }))
  const SITES: Array<[string, string, (kit: boolean) => Site]> = [
    [
      'the line in the import button’s place',
      'UPD-POLICY-MANAGED',
      (kit) => ({ status: updatesStatus({ drive: preparedDrive({ policy: MANAGED, ...(kit ? KIT : {}) }) }) })
    ],
    [
      'a refused file',
      'UPD-NOT-GENUINE',
      (kit) => ({
        status: updatesStatus({ drive: preparedDrive(kit ? KIT : {}) }),
        over: {
          updatesImportFile: vi.fn(async () => ({ kind: 'refused' as const, refusal: { code: 'UPD-NOT-GENUINE' as const, params: {} } }))
        },
        step: clickImport
      })
    ],
    [
      'the old-file question',
      'UPD-OLD-FILE',
      (kit) => ({
        status: updatesStatus({ drive: preparedDrive(kit ? KIT : {}) }),
        over: { updatesImportFile: vi.fn(async () => OLD_FILE) },
        step: clickImport
      })
    ],
    [
      'a warning on the prepared update',
      'UPD-ISSUED-IN-FUTURE',
      (kit) => {
        let current = updatesStatus({ drive: preparedDrive(kit ? KIT : {}) })
        return {
          status: () => current,
          over: {
            updatesImportFile: vi.fn(async () => {
              current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' }, ...(kit ? KIT : {}) }) })
              return {
                kind: 'staged' as const,
                update: { version: '0.3.0', issued: '2027-05-03T00:00:00Z', summary: null },
                notices: [{ code: 'UPD-ISSUED-IN-FUTURE' as const, params: { issued: '2027-05-03T00:00:00Z' } }]
              }
            })
          },
          step: async (user) => {
            await clickImport(user)
            await screen.findByRole('heading', { name: 'Prepared update' })
          }
        }
      }
    ],
    [
      'the sweep’s notice',
      'UPD-FILE-DAMAGED-ON-DRIVE',
      (kit) => ({
        status: updatesStatus({
          drive: preparedDrive({ notice: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} }, ...(kit ? KIT : {}) })
        })
      })
    ],
    [
      'the policy file notice',
      'UPD-POLICY-UNREADABLE',
      (kit) => ({
        status: updatesStatus({
          drive: preparedDrive({ policy: { install: 'allowed', maxVersion: null, file: 'unreadable' }, ...(kit ? KIT : {}) })
        })
      })
    ],
    [
      'a reminder',
      'UPD-AGE-REMINDER',
      (kit) => ({ status: updatesStatus({ buildDate: BUILT_10_MONTHS_AGO, drive: preparedDrive(kit ? KIT : {}) }) })
    ]
  ]
  it.each(SITES.flatMap(([title, code, site]) => [true, false].map((kit) => [title, code, kit, site] as const)))(
    '%s (%s), on a Kit %s: its “Details for support” holds the button with its code',
    async (_title, code, kit, site) => {
      const { status, over, step } = site(kit)
      const copy = copyStubs()
      const user = renderTab(status, { ...over, ...copy })
      if (step) await step(user)
      const reference = await screen.findByText(`Reference: ${code}`)
      const part = partOf(reference)
      const button = within(part).getByRole('button', { name: COPY })
      expect(button.compareDocumentPosition(reference) & FOLLOWS).toBeTruthy()
      expect(within(part).queryByText(CONTACT) !== null).toBe(kit)

      await user.click(button)
      expect(copy.updatesSupportDetails.mock.calls).toEqual([[{ reference: code }]])
      expect(await within(part).findByText(COPIED)).toBeInTheDocument()
    }
  )

  it('while the call has not answered, the import button, “Don’t install this update” and every copy button are disabled; the text shows once, beside the import button', async () => {
    const held = deferred<SupportDetailsAnswer>()
    const user = renderTab(
      updatesStatus({ buildDate: BUILT_10_MONTHS_AGO, drive: preparedDrive(STAGED) }),
      copyStubs(() => held.promise)
    )
    const button = await screen.findByRole('button', { name: IMPORT })
    const discard = screen.getByRole('button', { name: 'Don’t install this update' })
    expect(screen.getAllByRole('button', { name: COPY })).toHaveLength(2) // the reminder's and the foot's
    await user.click(footButton())

    expect(button).toBeDisabled()
    expect(discard).toBeDisabled()
    // T6.9b F1a (ruling G3): the pressed (foot) button keeps the focus, marked disabled; the reminder's is disabled.
    const [reminderCopy, footCopy] = screen.getAllByRole('button', { name: COPY })
    expect(reminderCopy).toBeDisabled()
    expect(footCopy).toHaveAttribute('aria-disabled', 'true')
    const texts = screen.getAllByText(SWEEPING)
    expect(texts).toHaveLength(1)
    expect(sectionOf(texts[0]!)).toBe(sectionOf(button))
    expect(button.compareDocumentPosition(texts[0]!) & FOLLOWS).toBeTruthy()

    held.resolve(DETAILS)
    await waitFor(() => expect(button).toBeEnabled())
    expect(discard).toBeEnabled()
    for (const each of screen.getAllByRole('button', { name: COPY })) expect(each).toBeEnabled()
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
    expect(await screen.findByText(COPIED)).toBeInTheDocument()
  })

  it('with a line in the import button’s place, the text shows once, beside “Don’t install this update”', async () => {
    const held = deferred<SupportDetailsAnswer>()
    const user = renderTab(updatesStatus({ drive: preparedDrive({ policy: MANAGED, ...STAGED }) }), copyStubs(() => held.promise))
    const discard = await screen.findByRole('button', { name: 'Don’t install this update' })
    await user.click(footButton())

    expect(discard).toBeDisabled()
    const texts = screen.getAllByText(SWEEPING)
    expect(texts).toHaveLength(1)
    expect(sectionOf(texts[0]!)).toBe(sectionOf(discard))

    held.resolve(DETAILS)
    await waitFor(() => expect(discard).toBeEnabled())
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
  })

  it('the old-file question: “Use this file anyway” is disabled with the text beside it; its Cancel is not', async () => {
    const held = deferred<SupportDetailsAnswer>()
    const user = renderTab(updatesStatus({ drive: preparedDrive() }), {
      updatesImportFile: vi.fn(async () => OLD_FILE),
      ...copyStubs(() => held.promise)
    })
    await clickImport(user)
    const useIt = await screen.findByRole('button', { name: 'Use this file anyway' })
    await user.click(footButton())

    expect(useIt).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    const texts = screen.getAllByText(SWEEPING)
    expect(texts).toHaveLength(1)
    expect(useIt.compareDocumentPosition(texts[0]!) & FOLLOWS).toBeTruthy()

    held.resolve(DETAILS)
    await waitFor(() => expect(useIt).toBeEnabled())
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
  })

  // T6.10a fix round 1 (review m2 (b)): while an update is unfinished no import control is on screen (a notice stands in
  // the import button's place and the prepared update's card offers no “Don’t install this update”), so the text has
  // nothing to explain and shows nowhere.
  it('while an update is unfinished, a pending call shows the text nowhere, the prepared update’s card included', async () => {
    const held = deferred<SupportDetailsAnswer>()
    const user = renderTab(updatesStatus({ drive: preparedDrive({ inProgress: true, ...STAGED }) }), copyStubs(() => held.promise))
    await screen.findByRole('heading', { name: 'Prepared update' })
    await user.click(footButton())
    // T6.9b F1a (ruling G3): the pressed button is marked disabled, not `disabled`, so it keeps the focus.
    expect(footButton()).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()

    held.resolve(DETAILS)
    await waitFor(() => expect(footButton()).not.toHaveAttribute('aria-disabled'))
    expect(await screen.findByText(COPIED)).toBeInTheDocument()
  })

  it('while the drive check runs, its text stands once in the button’s place: the call adds no second one', async () => {
    const held = deferred<SupportDetailsAnswer>()
    const user = renderTab(updatesStatus({ drive: preparedDrive({ sweeping: true, ...STAGED }) }), copyStubs(() => held.promise))
    expect(await screen.findByText(SWEEPING)).toBeVisible()
    await user.click(footButton())
    expect(screen.getAllByText(SWEEPING)).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Don’t install this update' })).toBeDisabled()

    held.resolve(DETAILS)
    // T6.9b F1a (ruling G3): the pressed button is marked disabled until the call answers.
    await waitFor(() => expect(footButton()).not.toHaveAttribute('aria-disabled'))
    expect(screen.getAllByText(SWEEPING)).toHaveLength(1)
  })
})

// The import place's helpers (T6.9b F1a's rows, and F1b's after them).

/** "Install an update": the section of the tab's import control. */
const installSection = (): HTMLElement =>
  screen.getByRole('heading', { name: 'Install an update' }).closest('section') as HTMLElement
/** The one polite region of a place: the visually hidden status element inside `container`. */
function regionIn(container: HTMLElement): HTMLElement {
  const regions = container.querySelectorAll<HTMLElement>('[role="status"].sr-only')
  expect(regions).toHaveLength(1)
  return regions[0]!
}
/** What a region says: one entry per element it holds (two for "prepared"). */
const saidIn = (region: HTMLElement): string[] => Array.from(region.children, (el) => el.textContent ?? '')
/** Records each change of what a region says, an emptied region as `[]`, a repeat of the same once. */
function listen(region: HTMLElement): { heard: string[][]; stop: () => void } {
  const heard: string[][] = []
  const record = (): void => {
    const now = saidIn(region)
    if (heard.at(-1)?.join('\n') !== now.join('\n')) heard.push(now)
  }
  record()
  const observer = new MutationObserver(record)
  observer.observe(region, { childList: true, subtree: true, characterData: true })
  return { heard, stop: () => observer.disconnect() }
}
const importButton = (): HTMLElement => screen.getByRole('button', { name: IMPORT })
/** Three animation frames: a region speaks two frames after a change, so after these it says what it will say. */
const threeFrames = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  })

// App-update T6.9b F1a (T6.8's A1, A2, A4; review-4 D-1, D-2; rulings G3, G4, G5; record §3.5, §3.7): each import place
// has one polite region of its own, visually hidden and empty at rest; every state and answer of the import is written
// into it as a text change (the region emptied first, the text set two animation frames later), with approved texts
// only, and "prepared" in the card's two lines. The visible lines and notices carry no live role of their own. The
// import button stays while a run or the old-file question stands, marked disabled (it keeps the focus and takes no
// press), and a control that leaves by its own press hands the focus to it. The notice slot says the next notice when one
// is closed, and hands the focus to its first control, or to the slot itself when none is left.
describe('Settings → Updates — what a screen reader hears, and where the focus goes (T6.9b F1a)', () => {
  afterEach(() => __resetSupportCopyForTests())

  const CHECKING = 'Checking whether an update can be installed here…'
  const CHOOSING = 'Choose the update file in the window that opened.'
  const copying = (pct: number): string => `Copying the update to this drive and checking it… ${pct}%`
  const PREPARED = ['Prepared update', 'Version 0.2.0 of HilbertRaum']
  const NOT_GENUINE: ImportRefusal = { code: 'UPD-NOT-GENUINE', params: {} }
  const NOT_GENUINE_TEXT =
    'This file’s signature is not valid, so HilbertRaum can’t confirm that it is a genuine HilbertRaum update. Nothing ' +
    'was installed. Your workspace is unchanged.'
  const OLD_FILE: ImportFileAnswer = {
    kind: 'confirm',
    token: 'token-1',
    update: { version: '0.2.0', issued: '2025-01-02T00:00:00Z', summary: null },
    notice: { code: 'UPD-OLD-FILE', params: { issued: '2025-01-02T00:00:00Z' } },
    notices: []
  }
  const OLD_FILE_TEXT =
    'This update file is from January 2, 2025. According to this computer’s date, that is more than a year ago, so a ' +
    'newer update may exist.'
  const COPYING_ELSEWHERE = updatesStatus({
    drive: preparedDrive(),
    import: { state: 'copying', done: 1, total: 4, update: FACTS, notices: [] }
  })

  /** Every live role or attribute inside an element. */
  const liveInside = (el: HTMLElement): Array<string | null> =>
    Array.from(el.querySelectorAll('[role], [aria-live]'), (n) => n.getAttribute('role') ?? n.getAttribute('aria-live'))

  it('the import’s region is empty at mount, then says each state of a run once, each in an emptied region, and “prepared” in the card’s two lines', async () => {
    let current = CALM
    const answer = deferred<ImportFileAnswer>()
    const user = renderTab(() => current, { updatesImportFile: vi.fn(() => answer.promise) })
    const button = await screen.findByRole('button', { name: IMPORT })
    const region = regionIn(installSection())
    expect(region).toBeEmptyDOMElement()
    const { heard, stop } = listen(region)

    await user.click(button)
    await waitFor(() => expect(saidIn(region)).toEqual([CHECKING]))
    current = { ...CALM, import: { state: 'choosing' } }
    await waitFor(() => expect(saidIn(region)).toEqual([CHOOSING]))
    current = { ...CALM, import: { state: 'copying', done: 25, total: 100, update: FACTS, notices: [] } }
    await waitFor(() => expect(saidIn(region)).toEqual([copying(25)]))
    // The percent moves on screen only: the region said the copying once.
    current = { ...CALM, import: { state: 'copying', done: 75, total: 100, update: FACTS, notices: [] } }
    expect(await screen.findByText(copying(75))).toBeVisible()
    current = { ...CALM, import: { state: 'committing', update: FACTS, notices: [] } }
    await waitFor(() => expect(saidIn(region)).toEqual(['Finishing…']))
    // The visible line carries no live role of its own: the region is the one live element of the place (D-1 point 3).
    expect(screen.getByText('Finishing…')).not.toHaveAttribute('role')
    expect(liveInside(installSection())).toEqual(['status'])

    current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) })
    answer.resolve({ kind: 'staged', update: FACTS, notices: [] })
    await waitFor(() => expect(saidIn(region)).toEqual(PREPARED))
    stop()
    expect(heard).toEqual([[], [CHECKING], [], [CHOOSING], [], [copying(25)], [], ['Finishing…'], [], PREPARED])
    expect(regionIn(installSection())).toBe(region)
  })

  // Main ends the run (its status reads idle) a moment before the call's answer arrives; meanwhile the screen shows the
  // call as checking again. That is no news: the region keeps "Finishing…" and says the answer next.
  it('between the end of the run main reported and the call’s answer, the region says nothing new', async () => {
    let current = CALM
    const answer = deferred<ImportFileAnswer>()
    const user = renderTab(() => current, { updatesImportFile: vi.fn(() => answer.promise) })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    const region = regionIn(installSection())
    current = { ...CALM, import: { state: 'committing', update: FACTS, notices: [] } }
    await waitFor(() => expect(saidIn(region)).toEqual(['Finishing…']))
    const { heard, stop } = listen(region)

    current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) })
    expect(await screen.findByText(CHECKING)).toBeVisible()
    await threeFrames()
    expect(saidIn(region)).toEqual(['Finishing…'])
    answer.resolve({ kind: 'staged', update: FACTS, notices: [] })
    await waitFor(() => expect(saidIn(region)).toEqual(PREPARED))
    stop()
    expect(heard).toEqual([['Finishing…'], [], PREPARED])
  })

  it('a refusal: the region says its text, its notice carries no live role, and its ✕ hands the focus to the import button', async () => {
    const user = renderTab(CALM, { updatesImportFile: vi.fn(async () => ({ kind: 'refused' as const, refusal: NOT_GENUINE })) })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    await waitFor(() => expect(saidIn(regionIn(installSection()))).toEqual([NOT_GENUINE_TEXT]))
    const notice = screen.getByText(NOT_GENUINE_TEXT).closest('.banner') as HTMLElement
    expect(notice).not.toHaveAttribute('role')

    await user.click(within(notice).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(NOT_GENUINE_TEXT)).not.toBeInTheDocument()
    expect(document.activeElement).toBe(importButton())
  })

  it.each(['Use this file anyway', 'Cancel'])(
    'the old-file question: the region says its text; “%s” hands the focus to the import button',
    async (pressed) => {
      const importFile = vi
        .fn<PreloadApi['updatesImportFile']>()
        .mockResolvedValueOnce(OLD_FILE)
        .mockResolvedValueOnce({ kind: 'closed' })
      const user = renderTab(CALM, { updatesImportFile: importFile, updatesCancel: vi.fn(async () => ({ kind: 'idle' as const })) })
      await user.click(await screen.findByRole('button', { name: IMPORT }))
      await waitFor(() => expect(saidIn(regionIn(installSection()))).toEqual([OLD_FILE_TEXT]))

      await user.click(screen.getByRole('button', { name: pressed }))
      expect(screen.queryByText(OLD_FILE_TEXT)).not.toBeInTheDocument()
      expect(document.activeElement).toBe(importButton())
      await waitFor(() => expect(importButton()).not.toHaveAttribute('aria-disabled'))
      expect(document.activeElement).toBe(importButton())
    }
  )

  it.each<[string, ImportFileAnswer, string[]]>([
    ['cancelled', { kind: 'cancelled' }, ['Cancelled. Nothing was installed.']],
    ['busy', { kind: 'busy' }, ['HilbertRaum is still busy with the update files on this drive. Try again in a moment.']],
    [
      'expired',
      { kind: 'expired' },
      ['This confirmation is no longer valid, so nothing was installed. To start again, choose Install update from a file…']
    ],
    ['closed (the file window closed without a file)', { kind: 'closed' }, []]
  ])('the answer %s: the region says its line, or nothing; the focus stays on the import button', async (_title, answer, said) => {
    const user = renderTab(CALM, { updatesImportFile: vi.fn(async () => answer) })
    const button = await screen.findByRole('button', { name: IMPORT })
    await user.click(button)
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
    await threeFrames()
    expect(saidIn(regionIn(installSection()))).toEqual(said)
    expect(document.activeElement).toBe(button)
  })

  it('a rejected call: the region says the generic failure', async () => {
    const user = renderTab(CALM, { updatesImportFile: noHandler('importFile') })
    const button = await screen.findByRole('button', { name: IMPORT })
    const { heard, stop } = listen(regionIn(installSection()))
    await user.click(button)
    await waitFor(() => expect(heard.at(-1)).toEqual([FAILED]))
    stop()
    // The failure stays said once the call's state is over (main's status read may answer in a render of its own).
    expect(saidIn(regionIn(installSection()))).toEqual([FAILED])
  })

  it('“Don’t install this update” hands the focus to the import button at the press; the region says the removal', async () => {
    let current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' } }) })
    const answer = deferred<DiscardStagedAnswer>()
    const user = renderTab(() => current, { updatesDiscardStaged: vi.fn(() => answer.promise) })
    await user.click(await screen.findByRole('button', { name: 'Don’t install this update' }))
    const button = importButton()
    expect(document.activeElement).toBe(button)
    expect(button).toHaveAttribute('aria-disabled', 'true')

    current = CALM
    answer.resolve({ kind: 'discarded', version: '0.3.0' })
    await waitFor(() => expect(saidIn(regionIn(installSection()))).toEqual(['The prepared update was removed from this drive.']))
    expect(button).not.toHaveAttribute('aria-disabled')
    expect(document.activeElement).toBe(button)
  })

  // Ruling G4: the same button, never pressable twice. A press (a click, or Enter on the focused button) during a run
  // started elsewhere, or while the old-file question stands, calls no channel, and the button keeps the focus.
  it('a press on the import button during a run started elsewhere reaches no channel; the button keeps the focus', async () => {
    const importFile = vi.fn<PreloadApi['updatesImportFile']>()
    const user = renderTab(COPYING_ELSEWHERE, { updatesImportFile: importFile })
    await screen.findByText(copying(25))
    const button = importButton()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    await user.click(button)
    await user.keyboard('{Enter}')
    expect(document.activeElement).toBe(button)
    await act(async () => {})
    expect(importFile).not.toHaveBeenCalled()
  })

  it('a press on the import button while the old-file question stands reaches no channel', async () => {
    const importFile = vi.fn<PreloadApi['updatesImportFile']>().mockResolvedValue(OLD_FILE)
    const user = renderTab(CALM, { updatesImportFile: importFile })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    await screen.findByText(OLD_FILE_TEXT)
    await user.click(importButton())
    await act(async () => {})
    expect(importFile).toHaveBeenCalledTimes(1)
    expect(screen.getByText(OLD_FILE_TEXT)).toBeVisible()
  })

  it('the pressed import button keeps the focus through the file window and the run, and when the answer comes', async () => {
    let current = CALM
    const answer = deferred<ImportFileAnswer>()
    const user = renderTab(() => current, { updatesImportFile: vi.fn(() => answer.promise) })
    const button = await screen.findByRole('button', { name: IMPORT })
    await user.click(button)
    expect(document.activeElement).toBe(button)
    current = { ...CALM, import: { state: 'choosing' } }
    await screen.findByText(CHOOSING)
    expect(document.activeElement).toBe(button)
    current = { ...CALM, import: { state: 'copying', done: 1, total: 4, update: FACTS, notices: [] } }
    await screen.findByText(copying(25))
    expect(document.activeElement).toBe(button)

    current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) })
    answer.resolve({ kind: 'staged', update: FACTS, notices: [] })
    await screen.findByRole('heading', { name: 'Prepared update' })
    expect(importButton()).toBe(button)
    expect(document.activeElement).toBe(button)
  })

  it('the run’s Cancel hands the focus to the import button when it leaves at its own stop', async () => {
    const user = renderTab(COPYING_ELSEWHERE, { updatesCancel: vi.fn(async () => ({ kind: 'stopping' as const })) })
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Stopping…')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(importButton())
  })

  it('the run’s Cancel, focused when the run moves on without it, hands the focus to the import button', async () => {
    let current = COPYING_ELSEWHERE
    renderTab(() => current)
    const cancel = await screen.findByRole('button', { name: 'Cancel' })
    act(() => cancel.focus())
    current = { ...CALM, import: { state: 'committing', update: FACTS, notices: [] } }
    await screen.findByText('Finishing…')
    expect(cancel).not.toBeInTheDocument()
    expect(document.activeElement).toBe(importButton())
  })

  it('closing a notice: the next starts closed with no copy line, is said in the slot’s region and takes the focus; after the last, the slot does', async () => {
    const user = renderTab(
      updatesStatus({
        buildDate: '2026-01-15T08:00:00Z',
        drive: preparedDrive({
          notice: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} },
          policy: { install: 'allowed', maxVersion: null, file: 'unreadable' }
        })
      }),
      {
        updatesSupportDetails: vi.fn(async () => ({ kind: 'details' as const, text: 'HilbertRaum support details\n' })),
        copyToClipboard: vi.fn(async () => true)
      }
    )
    const damaged = (await screen.findByText(DAMAGED_TEXT)).closest('.banner') as HTMLElement
    const slot = damaged.parentElement as HTMLElement
    const region = regionIn(slot)
    // Nothing is said at mount: a notice that stands when the screen opens is page content (D-1 point 5).
    expect(region).toBeEmptyDOMElement()

    // Code 29's two parts opened and its details copied (lens 1 m-4, lens 2 m-2).
    for (const part of damaged.querySelectorAll('summary')) await user.click(part)
    expect(Array.from(damaged.querySelectorAll('details'), (d) => d.hasAttribute('open'))).toEqual([true, true])
    await user.click(within(damaged).getByRole('button', { name: 'Copy update details for support' }))
    expect(await within(damaged).findByText('Copied to clipboard')).toBeInTheDocument()

    await user.click(within(damaged).getByRole('button', { name: 'Dismiss' }))
    const policy = (await screen.findByText(POLICY_UNREADABLE_TEXT)).closest('.banner') as HTMLElement
    expect(Array.from(policy.querySelectorAll('details'), (d) => d.hasAttribute('open'))).toEqual([false, false])
    expect(screen.queryByText('Copied to clipboard')).not.toBeInTheDocument()
    await waitFor(() => expect(saidIn(region)).toEqual([POLICY_UNREADABLE_TEXT]))
    expect(document.activeElement).toBe(within(policy).getByText('What you can do'))

    await user.click(within(policy).getByRole('button', { name: 'Dismiss' }))
    const reminder = (await screen.findByText(AGE_TEXT)).closest('.banner') as HTMLElement
    await waitFor(() => expect(saidIn(region)).toEqual([AGE_TEXT]))
    expect(document.activeElement).toBe(within(reminder).getByText('What you can do'))

    await user.click(within(reminder).getByRole('button', { name: 'Hide for 6 months' }))
    expect(screen.queryByText(AGE_TEXT)).not.toBeInTheDocument()
    expect(slot).toBeInTheDocument()
    expect(slot).toHaveAttribute('tabindex', '-1')
    expect(document.activeElement).toBe(slot)
    expect(region).toBeEmptyDOMElement()
  })
})

// App-update T6.9b F1b (the disposition's F1b rows; record §3.5, §3.7, §5.7). Shared by the describes below.
const NOT_GENUINE: ImportRefusal = { code: 'UPD-NOT-GENUINE', params: {} }
const NOT_GENUINE_TEXT =
  'This file’s signature is not valid, so HilbertRaum can’t confirm that it is a genuine HilbertRaum update. Nothing ' +
  'was installed. Your workspace is unchanged.'
const OLD_FILE_QUESTION: ImportFileAnswer = {
  kind: 'confirm',
  token: 'token-1',
  update: { version: '0.2.0', issued: '2025-01-02T00:00:00Z', summary: null },
  notice: { code: 'UPD-OLD-FILE', params: { issued: '2025-01-02T00:00:00Z' } },
  notices: []
}
const OLD_FILE_QUESTION_TEXT =
  'This update file is from January 2, 2025. According to this computer’s date, that is more than a year ago, so a ' +
  'newer update may exist.'
const REMOVED = 'The prepared update was removed from this drive.'
const CHECKING_TEXT = 'Checking whether an update can be installed here…'
const CHOOSING_TEXT = 'Choose the update file in the window that opened.'
/** A run main reports, wherever it started: copying, a quarter done. */
const COPYING = updatesStatus({ drive: preparedDrive(), import: { state: 'copying', done: 1, total: 4, update: FACTS, notices: [] } })
const COPYING_TEXT = 'Copying the update to this drive and checking it… 25%'

// Lens 4 M-4 (record §3.7): main's run goes on when its screen unmounts (the user leaves the tab, as "You can keep working
// while this runs." invites, or the app locks), so its answer can come back to a screen that is gone. This window keeps
// that answer in memory and the next import place that reads a status showing no run shows it, once; a place that stands
// already takes it when it comes. A prepared update needs no keeping: its card shows from the status, as before.
describe('Settings → Updates — an answer that comes back after the tab was left (T6.9b F1b, lens 4 M-4)', () => {
  /** The tab over the status main reports (`main.status`, changed by the row), counting the reads. */
  function tabOverMain(): {
    main: { status: UpdatesStatus; reads: number }
    answer: Deferred<ImportFileAnswer>
    open: (over?: Partial<PreloadApi>) => UserEvent
  } {
    const main = { status: CALM, reads: 0 }
    const answer = deferred<ImportFileAnswer>()
    const read = (): UpdatesStatus => {
      main.reads += 1
      return main.status
    }
    return { main, answer, open: (over = {}) => renderTab(read, over) }
  }

  /** Starts an import in the tab, lets main report `during`, and leaves the tab: it unmounts while the run goes. */
  async function startAndLeave(tab: ReturnType<typeof tabOverMain>, during: UpdatesStatus, shown: string): Promise<void> {
    const user = tab.open({ updatesImportFile: vi.fn(() => tab.answer.promise) })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    tab.main.status = during
    await screen.findByText(shown)
    cleanup()
  }

  /** Main ends the run with `status` and answers `answer` to the screen that is gone; resolves once that screen has read
   *  the status after the answer (its last step). */
  async function answerTheGoneScreen(tab: ReturnType<typeof tabOverMain>, status: UpdatesStatus, answer: ImportFileAnswer): Promise<void> {
    tab.main.status = status
    const before = tab.main.reads
    tab.answer.resolve(answer)
    await waitFor(() => expect(tab.main.reads).toBeGreaterThan(before))
    await act(async () => {})
  }

  it('a refusal answered after the tab was left shows when the tab opens again, as the page shows it', async () => {
    const tab = tabOverMain()
    await startAndLeave(tab, COPYING, COPYING_TEXT)
    await answerTheGoneScreen(tab, CALM, { kind: 'refused', refusal: NOT_GENUINE })

    tab.open()
    expect(await screen.findByText(NOT_GENUINE_TEXT)).toBeVisible()
    expect(partOf(screen.getByText('What you can do'))).toHaveAttribute('open')
    expect(screen.getByText('Reference: UPD-NOT-GENUINE')).toBeInTheDocument()
    expect(importButton()).not.toHaveAttribute('aria-disabled')
    // It stands when the tab opens, so it is page content: the region says nothing at the mount (record §3.7).
    await threeFrames()
    expect(saidIn(regionIn(installSection()))).toEqual([])
  })

  it('the old-file question answered after the tab was left shows when the tab opens again; its spent token answers “expired”', async () => {
    const tab = tabOverMain()
    await startAndLeave(tab, { ...CALM, import: { state: 'checking' } }, CHECKING_TEXT)
    await answerTheGoneScreen(tab, CALM, OLD_FILE_QUESTION)

    const redeem = vi.fn(async (): Promise<ImportFileAnswer> => ({ kind: 'expired' }))
    const user = tab.open({ updatesImportFile: redeem })
    expect(await screen.findByText(OLD_FILE_QUESTION_TEXT)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Use this file anyway' }))
    expect(redeem).toHaveBeenCalledWith({ confirmToken: 'token-1' })
    expect(
      await screen.findByText(
        'This confirmation is no longer valid, so nothing was installed. To start again, choose Install update from a file…'
      )
    ).toBeVisible()
    expect(screen.queryByText(OLD_FILE_QUESTION_TEXT)).not.toBeInTheDocument()
  })

  // The run never reported `copying`, so the answer alone carries the date and the summary.
  it('a prepared update answered after the tab was left shows as before: its card, with the answer’s facts, and no other line', async () => {
    const tab = tabOverMain()
    await startAndLeave(tab, { ...CALM, import: { state: 'checking' } }, CHECKING_TEXT)
    await answerTheGoneScreen(tab, updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' } }) }), {
      kind: 'staged',
      update: { version: '0.3.0', issued: '2027-05-03T00:00:00Z', summary: 'Faster answers from long documents.' },
      notices: []
    })

    tab.open()
    const card = (await screen.findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
    expect(within(card).getByText('Version 0.3.0 of HilbertRaum')).toBeVisible()
    expect(within(card).getByText('Date of this update: May 3, 2027')).toBeVisible()
    expect(within(card).getByText('Faster answers from long documents.')).toBeVisible()
    expect(importButton()).not.toHaveAttribute('aria-disabled')
    // The import place holds its heading, the hint and the button: no answer's line or notice (and its region is silent).
    expect(installSection().textContent).toBe(`Install an update${HINT}${IMPORT}`)
  })

  it('an answer kept for a later screen shows once, never twice', async () => {
    const tab = tabOverMain()
    await startAndLeave(tab, COPYING, COPYING_TEXT)
    await answerTheGoneScreen(tab, CALM, { kind: 'refused', refusal: NOT_GENUINE })
    tab.open()
    expect(await screen.findByText(NOT_GENUINE_TEXT)).toBeVisible()
    cleanup()

    tab.open()
    await screen.findByRole('button', { name: IMPORT })
    await act(async () => {})
    expect(screen.queryByText(NOT_GENUINE_TEXT)).not.toBeInTheDocument()
  })

  // Main ends the run (its status reads idle) and the answer reaches the gone screen a moment later: the tab that stands
  // by then has stopped reading, and is told when the answer is kept.
  it('the tab opened again while the run still goes: the answer that comes after the run ended shows there, and is said', async () => {
    const tab = tabOverMain()
    await startAndLeave(tab, COPYING, COPYING_TEXT)
    tab.open()
    expect(await screen.findByText(COPYING_TEXT)).toBeVisible()
    tab.main.status = CALM
    await waitFor(() => expect(importButton()).not.toHaveAttribute('aria-disabled'))
    await act(async () => {})

    tab.answer.resolve({ kind: 'refused', refusal: NOT_GENUINE })
    expect(await screen.findByText(NOT_GENUINE_TEXT)).toBeVisible()
    await waitFor(() => expect(saidIn(regionIn(installSection()))).toEqual([NOT_GENUINE_TEXT]))
  })
})

describe('Settings → Updates — a failed status read, a discard under the question, a place with no button (T6.9b F1b)', () => {
  const MANAGED = { install: 'managed', maxVersion: null, file: 'read' } as const

  // Lens 4 m-4: the generic failure told the user to start again beside a healthy run.
  it('a status read that fails during a run, then reads that answer: the failure line goes, the run stays', async () => {
    let fail = false
    renderTab(() => {
      if (fail) {
        fail = false
        throw new Error("No handler registered for 'updates:status'")
      }
      return COPYING
    })
    expect(await screen.findByText(COPYING_TEXT)).toBeVisible()
    fail = true
    expect(await screen.findByText(FAILED)).toBeVisible()
    await waitFor(() => expect(screen.queryByText(FAILED)).not.toBeInTheDocument())
    expect(screen.getByText(COPYING_TEXT)).toBeVisible()
  })

  // Lens 4 m-5: the discard dropped the question without a word. Its token stays live in main (record §3.5: a discard
  // does not spend it), so the question stays; the removal, which the card's leaving shows, is said in the region.
  it('“Don’t install this update” while the old-file question is open: the question stays, and the region says the removal', async () => {
    let current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' } }) })
    const discard = vi.fn(async (): Promise<DiscardStagedAnswer> => {
      current = CALM
      return { kind: 'discarded', version: '0.3.0' }
    })
    const cancel = vi.fn(async () => ({ kind: 'idle' as const }))
    const user = renderTab(() => current, {
      updatesImportFile: vi.fn(async () => OLD_FILE_QUESTION),
      updatesDiscardStaged: discard,
      updatesCancel: cancel
    })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    expect(await screen.findByText(OLD_FILE_QUESTION_TEXT)).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Don’t install this update' }))
    expect(discard).toHaveBeenCalledWith({ version: '0.3.0' })
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Prepared update' })).not.toBeInTheDocument())
    await waitFor(() => expect(saidIn(regionIn(installSection()))).toEqual([REMOVED]))
    expect(screen.getByText(OLD_FILE_QUESTION_TEXT)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Use this file anyway' })).toBeEnabled()
    expect(cancel).not.toHaveBeenCalled()
  })

  // F1a's ruling (c): with a line in the import button's place (no button there), the pressed button is disabled at once
  // and its card then leaves; the focus goes to the import place itself, which stands for that (`tabIndex={-1}`).
  it('“Don’t install this update” with a line in the import button’s place hands the focus to the import place itself', async () => {
    let current = updatesStatus({ drive: preparedDrive({ policy: MANAGED, staged: { version: '0.3.0' } }) })
    const answer = deferred<DiscardStagedAnswer>()
    const user = renderTab(() => current, { updatesDiscardStaged: vi.fn(() => answer.promise) })
    await user.click(await screen.findByRole('button', { name: 'Don’t install this update' }))
    const place = document.activeElement as HTMLElement
    expect(place).toHaveAttribute('tabindex', '-1')
    expect(place).toContainElement(screen.getByText('Updates for this drive are managed by your organization.'))
    expect(installSection()).toContainElement(place)

    current = updatesStatus({ drive: preparedDrive({ policy: MANAGED }) })
    answer.resolve({ kind: 'discarded', version: '0.3.0' })
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Prepared update' })).not.toBeInTheDocument())
    expect(document.activeElement).toBe(place)
  })
})

// F1a's W-1 (its walk: "Checking…" stood about 240 ms, so both live events read "Choose…"; the orchestrator's ruling): the
// region says a passing state (checking, choosing, copying, finishing, stopping) only once it has stood PASSING_STATE_MS,
// and drops it when a newer state comes first; a result is said at once. The visible lines do not change. The clock is
// vitest's: the status reads, the region's wait and its two animation frames all run on it.
describe('Settings → Updates — when the region speaks (T6.9b F1b, F1a’s W-1)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] })
    vi.setSystemTime(new Date(NOW))
  })

  /** Moves the fake clock on in steps of 10 ms, each in its own `act`, so the screen draws after each step as a window
   *  would (an async `act` draws only when it ends): the status reads, the region's wait and its frames. */
  async function advance(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 10) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(Math.min(10, left))
      })
    }
    if (ms === 0) await act(async () => {})
  }
  /** Moves the fake clock on by `ms` in one `act` (the screen draws once, at its end). */
  const advanceAtOnce = (ms: number): Promise<void> =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  /** Moves the clock on 1 ms at a time until `text` is on screen: the moment the screen shows a new state. */
  async function untilShown(text: string): Promise<void> {
    for (let ms = 0; ms < 600 && screen.queryByText(text) === null; ms++) await advanceAtOnce(1)
    expect(screen.getByText(text)).toBeVisible()
  }

  // T6.9b F3 (the re-check's m-5): the times are written out (the record's 300 ms), so the value is held by this row,
  // not taken from the code. A state's words are set the moment it has stood 300 ms: the region is emptied then (the
  // words before it stand until that moment), and the new words come two animation frames later.
  it('a passing state is said once it has stood 300 ms (at 299 ms the words before it stand); one a newer state follows sooner is never said; a result is said at once', async () => {
    let current = CALM
    const answer = deferred<ImportFileAnswer>()
    renderTab(() => current, { updatesImportFile: vi.fn(() => answer.promise) })
    await advance(0)
    const region = regionIn(installSection())
    const { heard, stop } = listen(region)

    fireEvent.click(importButton())
    await advance(240)
    // The file window opens: main reports `choosing` at the next read (every 250 ms), before "Checking…" stood its time.
    current = { ...CALM, import: { state: 'choosing' } }
    await untilShown(CHOOSING_TEXT)
    expect(saidIn(region)).toEqual([])
    await advance(400)
    expect(saidIn(region)).toEqual([CHOOSING_TEXT])

    // The copy starts: 299 ms after "Copying…" shows, the region still holds "Choose…"; at 300 ms it is emptied, and
    // "Copying…" comes two frames later.
    current = COPYING
    await untilShown(COPYING_TEXT)
    await advanceAtOnce(299)
    expect(saidIn(region)).toEqual([CHOOSING_TEXT])
    await advanceAtOnce(1)
    expect(saidIn(region)).toEqual([])
    await advance(40)
    expect(saidIn(region)).toEqual([COPYING_TEXT])

    current = CALM
    answer.resolve({ kind: 'refused', refusal: NOT_GENUINE })
    await advance(50)
    expect(saidIn(region)).toEqual([NOT_GENUINE_TEXT])
    stop()
    expect(heard).toEqual([[], [CHOOSING_TEXT], [], [COPYING_TEXT], [], [NOT_GENUINE_TEXT]])
  })
})

// Lens 4 m-7: wrong changes that passed every row of this file (its "Mutations" table); one row each.
describe('Settings → Updates — the import’s other states and answers (T6.9b F1b, lens 4 m-7)', () => {
  it('a run started elsewhere and stopped here: “Stopping…” goes when the run ends, and the button takes presses again', async () => {
    let current = COPYING
    const user = renderTab(() => current, { updatesCancel: vi.fn(async () => ({ kind: 'stopping' as const })) })
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Stopping…')).toBeVisible()
    current = CALM
    await waitFor(() => expect(screen.queryByText('Stopping…')).not.toBeInTheDocument())
    expect(importButton()).not.toHaveAttribute('aria-disabled')
  })

  it('while the drive check runs the status is read again: the button is offered once it ends', async () => {
    let current = updatesStatus({ drive: preparedDrive({ sweeping: true }) })
    renderTab(() => current)
    expect(await screen.findByText(SWEEPING)).toBeVisible()
    current = CALM
    expect(await screen.findByRole('button', { name: IMPORT })).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
  })

  it('“Don’t install this update” is disabled while the drive check runs, and offered once it ends', async () => {
    let current = updatesStatus({ drive: preparedDrive({ sweeping: true, staged: { version: '0.3.0' } }) })
    renderTab(() => current)
    const discard = await screen.findByRole('button', { name: 'Don’t install this update' })
    expect(discard).toBeDisabled()
    current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' } }) })
    await waitFor(() => expect(discard).toBeEnabled())
  })

  it.each<[string, DiscardStagedAnswer, string, boolean]>([
    ['not-staged (nothing of that version was staged)', { kind: 'not-staged' }, REMOVED, false],
    ['busy, with no run on screen', { kind: 'busy' }, 'HilbertRaum is still busy with the update files on this drive. Try again in a moment.', false],
    [
      'refused (the removal failed)',
      { kind: 'refused', refusal: { code: 'UPD-CANT-WRITE-DRIVE', params: {} } },
      'HilbertRaum couldn’t make changes in the updates folder on this drive. Your workspace is unchanged.',
      true
    ]
  ])('a discard answered %s shows its line, or its refusal', async (_title, answer, text, refusal) => {
    const staged = updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' } }) })
    let current = staged
    const user = renderTab(() => current, {
      updatesDiscardStaged: vi.fn(async () => {
        if (answer.kind === 'not-staged') current = CALM
        return answer
      })
    })
    await user.click(await screen.findByRole('button', { name: 'Don’t install this update' }))
    expect(await screen.findByText(text)).toBeVisible()
    if (refusal) {
      expect(screen.getByText('Reference: UPD-CANT-WRITE-DRIVE')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Dismiss' })).toBeVisible()
    }
  })

  // Two presses inside one moment (a double click, before the screen has drawn the first): the second meets the call of
  // this window and starts nothing; main would answer it `busy`.
  it('two presses of the import button in one moment start one call', async () => {
    const importFile = vi.fn(() => new Promise<ImportFileAnswer>(() => {}))
    renderTab(CALM, { updatesImportFile: importFile })
    const button = await screen.findByRole('button', { name: IMPORT })
    act(() => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await act(async () => {})
    expect(importFile).toHaveBeenCalledTimes(1)
  })
})

// Lens 1 m-7 (1): Settings → Updates shows code 29 while the status carries it and never takes the once-per-start claim
// (record §3.5 "The sweep's notice, once"), so Home, opened after it in the same start, still shows code 29 once. This
// file's one row that renders Home: the claim lasts the module's life.
describe('Settings → Updates and Home — code 29’s claim (T6.9b F1b, lens 1 m-7)', () => {
  it('Settings → Updates shows code 29 and leaves the claim: Home shows it once after', async () => {
    const status = updatesStatus({ drive: preparedDrive({ notice: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} } }) })
    renderTab(status)
    expect(await screen.findByText(DAMAGED_TEXT)).toBeVisible()
    cleanup()

    stubHomeApi({ updatesStatus: vi.fn(async () => status) })
    renderHome()
    expect(await screen.findByText(DAMAGED_TEXT)).toBeVisible()
    cleanup()

    stubHomeApi({ updatesStatus: vi.fn(async () => status) })
    renderHome()
    await waitFor(() => expect(window.api.updatesStatus).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.queryByText(DAMAGED_TEXT)).not.toBeInTheDocument()
  })
})

// App-update T6.9b F3 (the re-check of the fix round, `recheck.md` m-1, m-2, m-4 (a), n-3; record §3.7).
describe('Settings → Updates — the re-check’s points (T6.9b F3)', () => {
  afterEach(() => __resetSupportCopyForTests())

  const COPY = 'Copy update details for support'
  /** The copy channel held open (a call of this window that has not answered), and the clipboard. */
  const heldCopy = (held: Deferred<SupportDetailsAnswer>): Partial<PreloadApi> => ({
    updatesSupportDetails: vi.fn(() => held.promise),
    copyToClipboard: vi.fn(async () => true)
  })
  /** The import place itself: the element that stands for it (`tabIndex={-1}`) in "Install an update". */
  const place = (): HTMLElement => installSection().querySelector('.update-import-place') as HTMLElement

  // Re-check m-1: while a "Copy update details for support" call of this window has not answered, the import button is
  // `disabled` (ruling G3), and a focus() on a disabled button does nothing: the pressed control then left the page and
  // the focus fell to <body>. It goes to the import place itself then.
  it.each<[string, ImportFileAnswer, string]>([
    ['a refusal’s ✕', { kind: 'refused', refusal: NOT_GENUINE }, 'Dismiss'],
    ['the old-file question’s Cancel', OLD_FILE_QUESTION, 'Cancel']
  ])('%s pressed while a copy call is pending hands the focus to the import place, not the page', async (_title, answer, pressed) => {
    const held = deferred<SupportDetailsAnswer>()
    const user = renderTab(CALM, {
      updatesImportFile: vi.fn(async () => answer),
      updatesCancel: vi.fn(async () => ({ kind: 'idle' as const })),
      ...heldCopy(held)
    })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    await screen.findByText(answer.kind === 'refused' ? NOT_GENUINE_TEXT : OLD_FILE_QUESTION_TEXT)
    await user.click(screen.getAllByRole('button', { name: COPY }).at(-1)!)
    expect(importButton()).toBeDisabled()

    await user.click(within(installSection()).getByRole('button', { name: pressed }))
    expect(screen.queryByText(answer.kind === 'refused' ? NOT_GENUINE_TEXT : OLD_FILE_QUESTION_TEXT)).not.toBeInTheDocument()
    expect(document.activeElement).toBe(place())
    expect(place()).toHaveAttribute('tabindex', '-1')

    held.resolve({ kind: 'details', text: 'HilbertRaum support details\n' })
    await waitFor(() => expect(importButton()).toBeEnabled())
    expect(document.activeElement).toBe(place())
  })

  // Re-check m-2 (its probe P2): a failure a status read raised was said, and its words stayed in the region after the
  // next read had cleared the line, so a screen reader kept the failure beside a healthy run. They go when it clears.
  it('a status read that fails during a run, then one that answers: the region no longer holds the failure', async () => {
    let fail = false
    renderTab(() => {
      if (fail) {
        fail = false
        throw new Error("No handler registered for 'updates:status'")
      }
      return COPYING
    })
    expect(await screen.findByText(COPYING_TEXT)).toBeVisible()
    const region = regionIn(installSection())
    const { heard, stop } = listen(region)
    fail = true
    await waitFor(() => expect(saidIn(region)).toEqual([FAILED]))
    await waitFor(() => expect(screen.queryByText(FAILED)).not.toBeInTheDocument())
    await threeFrames()
    expect(saidIn(region)).toEqual([])
    stop()
    expect(heard).toEqual([[], [FAILED], []])
  })

  // Re-check m-4 (a) (D-1 point 5): the notice that stands at the slot's first status answer is page content: the slot's
  // region says nothing for it, also once its two animation frames have passed.
  it('the slot says nothing for the notice that stands at its first status answer, three frames on', async () => {
    renderTab(updatesStatus({ drive: preparedDrive({ policy: { install: 'allowed', maxVersion: null, file: 'unreadable' } }) }))
    const notice = (await screen.findByText(POLICY_UNREADABLE_TEXT)).closest('.banner') as HTMLElement
    const region = regionIn(notice.parentElement as HTMLElement)
    await threeFrames()
    expect(region).toBeEmptyDOMElement()
  })

  // Re-check n-3: since a discard keeps an open old-file question (lens 4 m-5), the question stands while the discard
  // runs; its "Use this file anyway" is disabled then, as every control that calls `updates:importFile` is while a call
  // of this window goes (main would answer it `busy`).
  it('“Use this file anyway” is disabled while a discard runs under the question, and enabled once it has answered', async () => {
    let current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' } }) })
    const discard = deferred<DiscardStagedAnswer>()
    const importFile = vi.fn<PreloadApi['updatesImportFile']>().mockResolvedValueOnce(OLD_FILE_QUESTION)
    const user = renderTab(() => current, { updatesImportFile: importFile, updatesDiscardStaged: vi.fn(() => discard.promise) })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    await screen.findByText(OLD_FILE_QUESTION_TEXT)
    await user.click(screen.getByRole('button', { name: 'Don’t install this update' }))
    const useIt = screen.getByRole('button', { name: 'Use this file anyway' })
    expect(useIt).toBeDisabled()
    await user.click(useIt)
    expect(importFile).toHaveBeenCalledTimes(1)

    current = CALM
    discard.resolve({ kind: 'discarded', version: '0.3.0' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Use this file anyway' })).toBeEnabled())
    expect(screen.getByText(OLD_FILE_QUESTION_TEXT)).toBeVisible()
  })
})
