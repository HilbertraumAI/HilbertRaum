// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import type { PreloadApi } from '../../src/preload'
import { UpdatesImportRequestContext } from '../../src/renderer/navigation'
import { SettingsScreen } from '../../src/renderer/screens/SettingsScreen'
import { __resetSupportCopyForTests } from '../../src/renderer/screens/updates/SupportCopy'
import { takeUnheldOutcome } from '../../src/renderer/screens/updates/staged-facts'
import { warningMessage, type Translate } from '../../src/renderer/screens/updates/update-messages'
import { t, tCount, type MessageKey, type UiLanguage } from '../../src/shared/i18n'
import { ru } from '../../src/shared/i18n/ru'
import { tr } from '../../src/shared/i18n/tr'
import { RELEASES_ADDRESS, UPDATE_ADDRESS } from '../../src/shared/update-address'
import type {
  DiscardStagedAnswer,
  HandoffAnswer,
  HandoffRefusal,
  HandoffRunStatus,
  ImportFileAnswer,
  ImportRefusal,
  ImportUpdateFacts,
  RecheckRefusal,
  SupportDetailsAnswer,
  UpdatesStatus
} from '../../src/shared/updates/import-types'
import type { SystemFloor } from '../../src/shared/updates/types'
import { deferred, type Deferred } from '../helpers/deferred'
import { renderHome, stubHomeApi } from '../helpers/home-screen'
import { renderInLanguage } from '../helpers/render-language'
import { stubApi } from '../helpers/renderer'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { MAY_SHOW_STANDING, outcomeOf, preparedDrive, readyDrive, standingStatus, updatesStatus, type NoticeStanding } from '../helpers/status'
import { copyCallWaited } from '../helpers/support-copy'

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
  'are listed at https://hilbertraum.ai/updates/from/0.0.0-test.'

const FACTS: ImportUpdateFacts = { version: '0.2.0', issued: null, summary: null }

/** App-update T8.8a fix round 1, K1 (a recorded setup change): the tab’s status read listens for main’s
 *  `models:afterUpdateChanged`; every stub below adds this, which never fires it. */
const afterUpdateQuiet = (): Partial<PreloadApi> => ({ onAfterUpdateChanged: vi.fn(() => () => undefined) })

/** The tab over stubbed update channels; `status` may change between reads (a function is asked at every read). */
function renderTab(status: UpdatesStatus | (() => UpdatesStatus), over: Partial<PreloadApi> = {}): UserEvent {
  const user = userEvent.setup()
  stubApi({
    ...afterUpdateQuiet(),
    updatesStatus: vi.fn(async () => (typeof status === 'function' ? status() : status)),
    // App-update T7.9 part C (record §5.7 "When a shown notice is logged"): the slot reports a notice it shows.
    updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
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
        'New versions are listed at https://hilbertraum.ai/updates. If that page can’t be reached, use ' +
          'https://github.com/HilbertraumAI/HilbertRaum/releases.'
      )
    ).toBeVisible()
    const announce = within(arrive).queryByText(
      'We announce important updates by email. If you didn’t buy this drive directly from us, register at ' +
        'https://hilbertraum.ai/register to be told about security updates. Only an email address is needed.'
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
        'there. Otherwise, download the new version from https://hilbertraum.ai/updates/from/0.0.0-test and use it in ' +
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
      'Delete this file, and download the update file from https://hilbertraum.ai/updates.'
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
        'has to be updated first. More at https://hilbertraum.ai/updates/from/0.1.66.'
    ],
    [
      'UPD-SAME-OR-OLDER',
      { code: 'UPD-SAME-OR-OLDER', params: { version: '0.1.60', runningVersion: '0.1.66', driveVersion: null } },
      'This update file contains version 0.1.60 of HilbertRaum. That is not newer than what this drive already has, so ' +
        'there is nothing to install. You are using version 0.1.66.',
      null,
      'If you’re looking for a version newer than 0.1.66, see https://hilbertraum.ai/updates.'
    ],
    // App-update T7.9 part B (record §5.7 "Older than the drive", "The older-than-drive notice"; rulings Q14): an import
    // refused because the drive has a newer version of HilbertRaum shows the deck's text in the import box, `{version}`
    // the drive's and `{runningVersion}` the running one, and its help.
    [
      'UPD-OLDER-THAN-DRIVE',
      { code: 'UPD-OLDER-THAN-DRIVE', params: { version: '0.2.0', runningVersion: '0.1.66' } },
      'This drive already has version 0.2.0 of HilbertRaum. This copy is the older version 0.1.66, so it shouldn’t be ' +
        'used with this drive.',
      null,
      'Quit HilbertRaum, then double-click Start HilbertRaum on the drive.'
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
          'https://hilbertraum.ai/updates/from/0.0.0-test.'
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
  const CONTACT = 'Paste them into a message to support: support@hilbertraum.ai'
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
    await copyCallWaited()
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
    await copyCallWaited()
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
    await copyCallWaited()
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
    await copyCallWaited()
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
    await copyCallWaited()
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
  afterEach(() => __resetSupportCopyForTests())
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

  // #1092 item 1: on a fast disk the call answers within some 20 ms, so the text about it came and went as a flicker.
  it('a “Copy update details for support” call holds the import from the press on, and shows its text once it has waited 300 ms (at 299 ms not yet), never when it answers sooner (#1092)', async () => {
    const calls: Deferred<SupportDetailsAnswer>[] = []
    renderTab(CALM, {
      updatesSupportDetails: vi.fn(() => {
        const call = deferred<SupportDetailsAnswer>()
        calls.push(call)
        return call.promise
      }),
      copyToClipboard: vi.fn(async () => true)
    })
    await advance(0)
    const press = (): boolean => fireEvent.click(screen.getByRole('button', { name: 'Copy update details for support' }))
    const answer = async (call: number): Promise<void> => {
      calls[call]!.resolve({ kind: 'details', text: 'HilbertRaum support details\n' })
      await advance(0)
      expect(importButton()).toBeEnabled()
      expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
    }

    press()
    expect(importButton()).toBeDisabled()
    await advanceAtOnce(200)
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
    await answer(0)

    // The next call waits its own 300 ms, not what was left of the first one's.
    press()
    expect(importButton()).toBeDisabled()
    await advanceAtOnce(299)
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
    await advanceAtOnce(1)
    expect(screen.getByText(SWEEPING)).toBeVisible()
    await answer(1)
  })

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

// ---- App-update T7.1 part C: "Restart and update" in Settings → Updates (docs/app-updates.md §5.4 "PR-7b's hand-off
// values": "Its answers", "Progress and cancel", "The restart dialog"; §5.7 `offer`, "Where the offers show"; §3.7; the
// goldens offers/offers.json `offers.ready`, `places`, handoff/token.json `progress`, `cancel`, `token.window`, `dialog`,
// handoff/recheck.json `kind1`, `kind2`, `readFails`). The offer stands in the prepared update's card; the call's
// progress, its Cancel and its answer stand in the import place, "in the same box as an import's answer"; the restart
// dialog follows the answer `confirm`. Main's channels are stubbed; the texts are the approved deck's (T7.14), written
// out here, and an import code's text is its catalog key's (those are PR-6b's rows above).

/** handoff/token.json and handoff/recheck.json, the parts the window reads. */
const HANDOFF_GOLDEN = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'handoff')
const TOKEN_GOLDEN = JSON.parse(readFileSync(join(HANDOFF_GOLDEN, 'token.json'), 'utf8')) as {
  token: { window: { expired: string; noAnswer: string } }
  progress: { states: Array<{ id: string; handoff?: HandoffRunStatus; windowKey?: string; pct?: number }> }
  cancel: { cases: Array<{ id: string; expect: { then?: { windowKeys?: string[] } } }> }
  dialog: { role: string; focusOnOpen: string; escape: string; notNow: { sends: { action: string }; neverOn: string } }
}
const RECHECK_GOLDEN = JSON.parse(readFileSync(join(HANDOFF_GOLDEN, 'recheck.json'), 'utf8')) as {
  kind1: { expect: { window: { code: string; leadLine: null } } }
  kind2: { ten: string[]; expect: { window: { leadLine: string } } }
}

/** A prepared drive that offers "Restart and update" for 0.2.0 (`drive.offer` `ready`). */
const READY = updatesStatus({ drive: readyDrive('0.2.0') })
const RESTART = 'Restart and update'
const readyText = (version: string): string =>
  `Version ${version} of HilbertRaum is prepared on this drive. To install it, choose Restart and update.`
const READY_HELP =
  'Before anything is installed, HilbertRaum checks the prepared update and tells you what happens next. If you don’t ' +
  'want this update, choose Don’t install this update: the prepared update is then removed from this drive, and your ' +
  'update file isn’t changed.'
const READY_HELP_NO_DISCARD =
  'Before anything is installed, HilbertRaum checks the prepared update and tells you what happens next. If you don’t ' +
  'want this update, you can remove it in Settings → Updates (or, before you unlock, under Updates and help): choose ' +
  'Don’t install this update there.'
const MORE_HELP = `More help: ${UPDATE_ADDRESS}. If that page can’t be reached, use ${RELEASES_ADDRESS}.`
const restartChecking = (pct: number): string => `Checking the prepared update… ${pct}%`
const RESTART_EXPIRED = 'This confirmation is no longer valid, so nothing was changed. Start the update again.'
const RESTART_FAILED = 'The update can’t be started right now. Start HilbertRaum again, then try once more.'
const RECHECK_LEAD = 'The prepared update can’t be installed on this computer right now. It stays prepared on this drive.'
const DIALOG_TITLE = 'Restart HilbertRaum now?'
const DIALOG_TEXT =
  'HilbertRaum closes now to install the update, and then opens again by itself. This can take a few minutes. During ' +
  'that time no HilbertRaum window is open, and nothing on the screen shows that the update is running; that is normal. ' +
  'Don’t unplug the drive until HilbertRaum is open again.'
const DIALOG_HELP = 'If HilbertRaum hasn’t opened again after that time, double-click Start HilbertRaum on the drive.'
const DIALOG_MAC = 'On a Mac, a Terminal window opens the first time the new version starts, and unpacks it. Leave that window open.'
const NOT_NOW = 'Not now'
const NOT_DRIVE_APP_TEXT =
  'This copy of HilbertRaum isn’t the one that Start HilbertRaum on this drive opens, so it can’t install the update. ' +
  'Nothing was changed.'
const NOT_DRIVE_APP_HELP = 'Quit this copy, then double-click Start HilbertRaum on the drive and install the update there.'
const HELPER_BLOCKED_TEXT =
  'The update couldn’t start on this computer. A security program on this computer (an antivirus program, for ' +
  'example) may be blocking it. Your workspace is unchanged.'
const HELPER_BLOCKED_HELP =
  'You can try again on this computer, up to three times in all. After that, restart this computer and start ' +
  'HilbertRaum from the drive to try once more. If the update still can’t start, use this drive on another computer: ' +
  'start HilbertRaum from the drive there and finish the update. Or ask your IT administrator to allow HilbertRaum to ' +
  'install its updates on this computer.'
const BUSY_TEXT = 'HilbertRaum is still busy with the update files on this drive. Try again in a moment.'
const CANCELLED_TEXT = 'Cancelled. Nothing was installed.'
const STOPPING_TEXT = 'Stopping…'
const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING
/** The answer `confirm` for the offer's version, with its token. */
const confirmAnswer = (mac = false): HandoffAnswer => ({ kind: 'confirm', token: 'token-7', version: '0.2.0', mac })
const refusedAnswer = (refusal: HandoffRefusal, recheck = false): HandoffAnswer => ({ kind: 'refused', refusal, recheck })
/** An import code's text in English, as its catalog key gives it (`{address}` filled as every update text fills it). */
const en = (key: MessageKey, params: Record<string, string> = {}): string => t('en', key, { address: UPDATE_ADDRESS, ...params })

/** The prepared update's card, once it shows. */
const findCard = async (): Promise<HTMLElement> =>
  (await screen.findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
/** Presses the card's "Restart and update"; returns the button. */
async function pressRestart(user: UserEvent): Promise<HTMLElement> {
  const button = await within(await findCard()).findByRole('button', { name: RESTART })
  await user.click(button)
  return button
}
/** Every live role or attribute inside an element. */
const liveRolesIn = (el: HTMLElement): Array<string | null> =>
  Array.from(el.querySelectorAll('[role], [aria-live]'), (n) => n.getAttribute('role') ?? n.getAttribute('aria-live'))

describe('Settings → Updates — “Restart and update” offered (T7.1 part C; offers.json `offers.ready`, `places` row 1)', () => {
  it('the prepared update’s card shows UPD-READY: its text, “What you can do” closed with the card’s help, “Details for support” with the reference line alone, then “Restart and update”', async () => {
    renderTab(READY)
    const card = await findCard()
    const text = within(card).getByText(readyText('0.2.0'))
    const help = within(card).getByText(READY_HELP)
    expect(partOf(help)).not.toHaveAttribute('open')
    expect(within(partOf(help)).getByText(MORE_HELP)).toBeInTheDocument()
    expect(within(card).queryByText(READY_HELP_NO_DISCARD)).not.toBeInTheDocument()
    const reference = within(card).getByText('Reference: UPD-READY')
    // `copyButton` false: the offer's "Details for support" holds the reference line alone.
    expect(within(partOf(reference)).queryByRole('button')).not.toBeInTheDocument()
    const button = within(card).getByRole('button', { name: RESTART })
    expect(button).toBeEnabled()
    expect(button).not.toHaveAttribute('aria-disabled')
    // Rulings Q11: one primary per view (the import is this tab's), so the offer is a plain button.
    expect(button).not.toHaveClass('primary')
    // Rulings Q18: the button is described by the offer's text.
    expect(button).toHaveAccessibleDescription(readyText('0.2.0'))
    expect(text.compareDocumentPosition(reference) & FOLLOWS).toBeTruthy()
    expect(reference.compareDocumentPosition(button) & FOLLOWS).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Don’t install this update' })).toBeEnabled()
    // The card is no live region, and holds none (record §3.7): the import place's region speaks for the call.
    expect(liveRolesIn(card)).toEqual([])
  })

  it.each<[string, UpdatesStatus['drive']]>([
    ['no offer (the rule holds the update back)', preparedDrive({ staged: { version: '0.2.0' } })],
    ['an offer for another version', preparedDrive({ staged: { version: '0.2.0' }, offer: { kind: 'ready', version: '0.3.0' } })],
    ['“Continue the update” offered (T7.9’s)', preparedDrive({ staged: { version: '0.2.0' }, offer: { kind: 'continue', version: null, mode: 'forward', to: null } })]
  ])('%s: the card and “Don’t install this update” stand, with no UPD-READY and no “Restart and update”', async (_title, drive) => {
    renderTab(updatesStatus({ drive }))
    const card = await findCard()
    expect(within(card).getByText('Version 0.2.0 of HilbertRaum')).toBeVisible()
    expect(within(card).getByRole('button', { name: 'Don’t install this update' })).toBeEnabled()
    expect(screen.queryByText(readyText('0.2.0'))).not.toBeInTheDocument()
    expect(screen.queryByText('Reference: UPD-READY')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: RESTART })).not.toBeInTheDocument()
  })

  it('a press sends the offer’s version once; the button stays, marked disabled, with the focus; the import controls wait', async () => {
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => new Promise<HandoffAnswer>(() => {}))
    const user = renderTab(READY, { updatesHandoff: handoff })
    const card = await findCard()
    const button = await pressRestart(user)
    expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }]])
    // The same element, marked disabled (`aria-disabled`, presses ignored), so it keeps the focus (record §3.7).
    expect(within(card).getByRole('button', { name: RESTART })).toBe(button)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    expect(document.activeElement).toBe(button)
    await user.click(button)
    await user.keyboard('{Enter}')
    await act(async () => {})
    expect(handoff).toHaveBeenCalledTimes(1)
    // Main would answer an import or a discard `busy` while the call checks (token.json `busy`).
    expect(importButton()).toHaveAttribute('aria-disabled', 'true')
    expect(within(card).getByRole('button', { name: 'Don’t install this update' })).toBeDisabled()
  })
})

describe('Settings → Updates — the hand-off’s checks, their progress and Cancel (T7.1 part C; token.json `progress`, `cancel`)', () => {
  const WINDOW_TEXT: Record<string, (pct: number) => string> = {
    'updates.run.checking': () => CHECKING_TEXT,
    'updates.restart.checking': restartChecking
  }
  // `prog-restart-re-hash-nothing-read-yet` names no value: the re-hash has begun (its total known) and read nothing.
  const STATES = TOKEN_GOLDEN.progress.states
    .filter((s) => s.windowKey !== undefined)
    .map((s) => [s.id, s.handoff ?? { state: 'checking' as const, done: 0, total: 1000 }, s.windowKey!, s.pct ?? 0] as const)

  it.each(STATES)('%s: the import place shows the golden’s text, with its Cancel', async (_id, handoff, key, pct) => {
    renderTab(updatesStatus({ drive: readyDrive('0.2.0'), handoff }))
    const card = await findCard()
    const section = installSection()
    const shown = await within(section).findByText(WINDOW_TEXT[key]!(pct))
    expect(shown).toBeVisible()
    expect(within(section).getByRole('button', { name: 'Cancel' })).toBeVisible()
    const bar = within(section).queryByRole('progressbar')
    if (key === 'updates.restart.checking' && handoff !== null && handoff.state === 'checking') {
      // The re-hash's bytes, never a word per percent: the bar's value and its label (record §5.4).
      expect(bar).toHaveAttribute('value', String(handoff.done))
      expect(bar).toHaveAttribute('max', String(handoff.total))
      expect(bar).toHaveAccessibleName(restartChecking(pct))
    } else expect(bar).not.toBeInTheDocument()
    expect(within(card).getByRole('button', { name: RESTART })).toHaveAttribute('aria-disabled', 'true')
    expect(importButton()).toHaveAttribute('aria-disabled', 'true')
    // Main would answer a discard `busy` while a hand-off goes (token.json `busy`).
    expect(within(card).getByRole('button', { name: 'Don’t install this update' })).toBeDisabled()
  })

  it('prog-asking, can-while-asking: while main’s question is up the place shows no line and no Cancel, and says nothing; the buttons wait', async () => {
    renderTab(updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'asking' } }))
    const restart = within(await findCard()).getByRole('button', { name: RESTART })
    const section = installSection()
    expect(restart).toHaveAttribute('aria-disabled', 'true')
    expect(importButton()).toHaveAttribute('aria-disabled', 'true')
    expect(within(section).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    expect(within(section).queryByText(CHECKING_TEXT)).not.toBeInTheDocument()
    expect(within(section).queryByText(/^Checking the prepared update/)).not.toBeInTheDocument()
    await threeFrames()
    expect(saidIn(regionIn(section))).toEqual([])
  })

  it('while main reports a hand-off the status is read again, and the reads stop once it ends', async () => {
    let current = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 0, total: 0 } })
    let reads = 0
    renderTab(() => {
      reads += 1
      return current
    })
    await waitFor(() => expect(reads).toBeGreaterThanOrEqual(3))
    current = READY
    await waitFor(() => expect(within(installSection()).queryByText(CHECKING_TEXT)).not.toBeInTheDocument())
    const settled = reads
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600))
    })
    expect(reads).toBe(settled)
  })

  it('can-while-checking: Cancel calls updates:cancel, never the hand-off channel; “Stopping…”, then “Cancelled.”; the focus goes to the import button', async () => {
    const windowKeys = TOKEN_GOLDEN.cancel.cases.find((c) => c.id === 'can-while-checking')?.expect.then?.windowKeys
    expect(windowKeys).toEqual(['updates.run.stopping', 'updates.run.cancelled'])
    let current = READY
    const answer = deferred<HandoffAnswer>()
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => answer.promise)
    const cancel = vi.fn(async () => ({ kind: 'stopping' as const }))
    const user = renderTab(() => current, { updatesHandoff: handoff, updatesCancel: cancel })
    await pressRestart(user)
    current = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 500, total: 1000 } })
    const section = installSection()
    expect(await within(section).findByText(restartChecking(50))).toBeVisible()

    await user.click(within(section).getByRole('button', { name: 'Cancel' }))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(await within(section).findByText(STOPPING_TEXT)).toBeVisible()
    expect(within(section).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(importButton())

    current = READY
    answer.resolve({ kind: 'aborted' })
    expect(await within(section).findByText(CANCELLED_TEXT)).toBeVisible()
    expect(within(section).queryByText(STOPPING_TEXT)).not.toBeInTheDocument()
    expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }]])
  })
})

// The 300 ms rule (record §3.7 "What a screen reader hears"; §5.4 "Progress and cancel": "says the check by the 300 ms
// rule, never a word per percent"), on vitest's clock as the import's row above.
describe('Settings → Updates — when the region speaks for the hand-off (T7.1 part C)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] })
    vi.setSystemTime(new Date(NOW))
  })

  async function advance(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 10) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(Math.min(10, left))
      })
    }
    if (ms === 0) await act(async () => {})
  }
  const advanceAtOnce = (ms: number): Promise<void> =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  async function untilShown(text: string): Promise<void> {
    for (let ms = 0; ms < 600 && screen.queryByText(text) === null; ms++) await advanceAtOnce(1)
    expect(screen.getByText(text)).toBeVisible()
  }

  it('the check is said once it has stood 300 ms (one a newer state follows sooner never), once only while its percent moves; the answer at once', async () => {
    let current = READY
    const answer = deferred<HandoffAnswer>()
    renderTab(() => current, { updatesHandoff: vi.fn(() => answer.promise) })
    await advance(0)
    const region = regionIn(installSection())
    const { heard, stop } = listen(region)

    fireEvent.click(screen.getByRole('button', { name: RESTART }))
    await advance(240)
    // The re-hash starts before "Checking whether…" stood its time: that line is never said.
    current = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 100, total: 1000 } })
    await untilShown(restartChecking(10))
    expect(saidIn(region)).toEqual([])
    await advanceAtOnce(299)
    expect(saidIn(region)).toEqual([])
    await advanceAtOnce(1)
    await advance(40)
    expect(saidIn(region)).toEqual([restartChecking(10)])

    // The percent moves on screen only.
    current = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 500, total: 1000 } })
    await untilShown(restartChecking(50))
    current = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 900, total: 1000 } })
    await untilShown(restartChecking(90))
    await advance(400)
    expect(saidIn(region)).toEqual([restartChecking(10)])

    current = READY
    answer.resolve({ kind: 'expired' })
    await advance(50)
    expect(saidIn(region)).toEqual([RESTART_EXPIRED])
    stop()
    expect(heard).toEqual([[], [restartChecking(10)], [], [RESTART_EXPIRED]])
  })

  it.each<[string, HandoffRunStatus, string[]]>([
    ['the re-hash', { state: 'checking', done: 100, total: 1000 }, [restartChecking(10)]],
    ['main’s question', { state: 'asking' }, []]
  ])('after %s main reported, while the call has not answered: no second “Checking whether…” is said', async (_title, reported, said) => {
    let current = READY
    const answer = deferred<HandoffAnswer>()
    renderTab(() => current, { updatesHandoff: vi.fn(() => answer.promise) })
    await advance(0)
    const region = regionIn(installSection())
    fireEvent.click(screen.getByRole('button', { name: RESTART }))
    current = updatesStatus({ drive: readyDrive('0.2.0'), handoff: reported })
    await advance(700)
    expect(saidIn(region)).toEqual(said)

    // Main's checks have ended and the call has not answered yet: "Checking whether…" shows again, and is not news.
    current = READY
    await untilShown(CHECKING_TEXT)
    await advance(700)
    expect(saidIn(region)).toEqual(said)

    answer.resolve({ kind: 'expired' })
    await advance(50)
    expect(saidIn(region)).toEqual([RESTART_EXPIRED])
  })
})

describe('Settings → Updates — the hand-off’s answers, where the button was pressed (T7.1 part C; token.json `token.window`)', () => {
  it('the golden names the two lines of the window', () => {
    expect(TOKEN_GOLDEN.token.window).toMatchObject({ expired: 'updates.restart.expired', noAnswer: 'updates.restart.failed' })
  })

  it.each<[string, HandoffAnswer | 'rejects' | 'nothing', string[]]>([
    ['none', { kind: 'none' }, []],
    ['busy, with no run on screen', { kind: 'busy' }, [BUSY_TEXT]],
    ['aborted, with no Cancel of this window', { kind: 'aborted' }, []],
    ['quitting', { kind: 'quitting' }, []],
    ['expired', { kind: 'expired' }, [RESTART_EXPIRED]],
    ['a rejected call (the channel’s fixed error)', 'rejects', [RESTART_FAILED]],
    ['a call that resolves with no answer', 'nothing', [RESTART_FAILED]]
  ])('the answer %s: the import place shows its line, or nothing, and its region says the same', async (_title, answer, lines) => {
    const handoff =
      answer === 'rejects'
        ? vi.fn(async (): Promise<HandoffAnswer> => {
            throw new Error("No handler registered for 'updates:handoff'")
          })
        : vi.fn(async () => (answer === 'nothing' ? (undefined as unknown as HandoffAnswer) : answer))
    const user = renderTab(READY, { updatesHandoff: handoff })
    const button = await pressRestart(user)
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
    await threeFrames()
    const section = installSection()
    expect(saidIn(regionIn(section))).toEqual(lines)
    for (const line of lines) expect(within(section).getByText(line)).toBeVisible()
    for (const other of [BUSY_TEXT, RESTART_EXPIRED, RESTART_FAILED, CANCELLED_TEXT, FAILED, CHECKING_TEXT]) {
      if (!lines.includes(other)) expect(screen.queryByText(other)).not.toBeInTheDocument()
    }
    expect(document.body.textContent).not.toContain('No handler registered')
    expect(document.activeElement).toBe(button)
  })

  it('“busy” while the read after it shows a run: no busy line, the run shows', async () => {
    let current = READY
    const user = renderTab(() => current, {
      updatesHandoff: vi.fn(async () => {
        current = updatesStatus({ drive: readyDrive('0.2.0'), import: { state: 'copying', done: 1, total: 2, update: FACTS, notices: [] } })
        return { kind: 'busy' as const }
      })
    })
    await pressRestart(user)
    expect(await screen.findByText('Copying the update to this drive and checking it… 50%')).toBeVisible()
    expect(screen.queryByText(BUSY_TEXT)).not.toBeInTheDocument()
    // Nor once that run has ended: the answer was the run's, which spoke for itself.
    current = READY
    await waitFor(() => expect(screen.queryByText('Copying the update to this drive and checking it… 50%')).not.toBeInTheDocument())
    await threeFrames()
    expect(screen.queryByText(BUSY_TEXT)).not.toBeInTheDocument()
  })

  // Every refusal of the closed list but kind 2's ten (below) and UPD-OLDER-THAN-DRIVE (T7.9 part B's notice: its row is
  // F5's, in the review's describe below).
  it.each<[string, HandoffRefusal, string, string]>([
    ['UPD-NOT-A-DRIVE', { code: 'UPD-NOT-A-DRIVE', params: { runningVersion: '0.0.0-test' } }, en('updates.import.notADrive.text', { runningVersion: '0.0.0-test' }), en('updates.import.notADrive.help', { runningVersion: '0.0.0-test' })],
    ['UPD-NOT-AVAILABLE', { code: 'UPD-NOT-AVAILABLE', params: {} }, en('updates.import.notAvailable.text'), en('updates.import.notAvailable.help')],
    ['UPD-IN-PROGRESS', { code: 'UPD-IN-PROGRESS', params: {} }, en('updates.import.inProgress.text'), en('updates.import.inProgress.help')],
    ['UPD-SYNCED-FOLDER', { code: 'UPD-SYNCED-FOLDER', params: {} }, en('updates.drive.syncedFolder.text'), en('updates.drive.syncedFolder.help')],
    ['UPD-CANT-WRITE-DRIVE', { code: 'UPD-CANT-WRITE-DRIVE', params: {} }, en('updates.import.cantWriteDrive.text'), en('updates.import.cantWriteDrive.help')],
    ['UPD-DRIVE-READ-ONLY', { code: 'UPD-DRIVE-READ-ONLY', params: {} }, en('updates.drive.readOnly.text'), en('updates.drive.readOnly.help')],
    ['UPD-DRIVE-FULL (no sizes known)', { code: 'UPD-DRIVE-FULL', params: { requiredBytes: null, freeBytes: null } }, en('updates.drive.full.text'), en('updates.drive.full.help')],
    ['UPD-POLICY-MANAGED', { code: 'UPD-POLICY-MANAGED', params: {} }, en('updates.policy.managed.text'), en('updates.policy.managed.help')],
    ['UPD-POLICY-INVALID', { code: 'UPD-POLICY-INVALID', params: {} }, en('updates.policy.invalid.text'), en('updates.policy.invalid.help')],
    ['UPD-NOT-DRIVE-APP', { code: 'UPD-NOT-DRIVE-APP', params: {} }, NOT_DRIVE_APP_TEXT, NOT_DRIVE_APP_HELP],
    ['UPD-HELPER-BLOCKED (the cap)', { code: 'UPD-HELPER-BLOCKED', params: {} }, HELPER_BLOCKED_TEXT, HELPER_BLOCKED_HELP]
  ])('refused %s: its text with no lead line, its help open, its reference, its ✕; no “Try again on this computer”', async (_title, refusal, text, help) => {
    const user = renderTab(READY, { updatesHandoff: vi.fn(async () => refusedAnswer(refusal)) })
    await pressRestart(user)
    const section = installSection()
    const shown = await within(section).findByText(text)
    expect(shown).toBeVisible()
    const notice = shown.closest('.banner') as HTMLElement
    expect(partOf(within(notice).getByText(help))).toHaveAttribute('open')
    expect(within(notice).getByText(`Reference: ${refusal.code}`)).toBeInTheDocument()
    expect(within(notice).getByRole('button', { name: 'Dismiss' })).toBeVisible()
    expect(within(notice).queryByText(RECHECK_LEAD)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again on this computer' })).not.toBeInTheDocument()
    await waitFor(() => expect(saidIn(regionIn(section))).toEqual([text]))
  })

  // An Intl row (docs: CI runs Node 22 and 24): the sizes go through toLocaleString; exact for English only.
  it('refused UPD-DRIVE-FULL with both sizes known: the sizes line under the text (Intl: en only)', async () => {
    const user = renderTab(READY, {
      updatesHandoff: vi.fn(async () => refusedAnswer({ code: 'UPD-DRIVE-FULL', params: { requiredBytes: 2_400_000_000, freeBytes: 1_100_000_000 } }))
    })
    await pressRestart(user)
    const text = await within(installSection()).findByText(en('updates.drive.full.text'))
    expect(text.nextElementSibling?.textContent).toBe('The update needs at least 2.4 GB of free space. This drive has 1.1 GB free.')
  })

  // recheck.json `kind2`: the ten verdicts, each the import's own code, text and parameters, under the one lead line.
  const KIND2: Array<[RecheckRefusal, string, string]> = [
    [
      { code: 'UPD-OS-TOO-OLD', params: { runningVersion: '0.1.66', system: 'win32', floor: '10.0.22000', hostVersion: '10.0.19045' } },
      'This update needs Windows version 10.0.22000 or newer. This computer has Windows version 10.0.19045, so the update ' +
        'can’t be installed on this computer.',
      'You can keep using version 0.1.66 of HilbertRaum on this computer. To install the update, this computer’s system ' +
        'has to be updated first. More at https://hilbertraum.ai/updates/from/0.1.66.'
    ],
    [
      { code: 'UPD-CANT-CHECK-LINUX-FLOOR', params: { runningVersion: '0.1.66' } },
      en('updates.import.cantCheckLinuxFloor.text', { runningVersion: '0.1.66' }),
      en('updates.import.cantCheckLinuxFloor.help', { runningVersion: '0.1.66' })
    ],
    [
      { code: 'UPD-ABOVE-MAX-VERSION', params: { version: '0.2.0', maxVersion: '0.1.9' } },
      en('updates.import.aboveMaxVersion.text', { version: '0.2.0', maxVersion: '0.1.9' }),
      en('updates.import.aboveMaxVersion.help', { version: '0.2.0', maxVersion: '0.1.9' })
    ],
    [
      { code: 'UPD-SAME-OR-OLDER', params: { version: '0.1.60', runningVersion: '0.1.66', driveVersion: null } },
      'This update file contains version 0.1.60 of HilbertRaum. That is not newer than what this drive already has, so ' +
        'there is nothing to install. You are using version 0.1.66.',
      'If you’re looking for a version newer than 0.1.66, see https://hilbertraum.ai/updates.'
    ],
    [
      { code: 'UPD-UNKNOWN-SIGNER', params: { runningVersion: '0.1.66' } },
      en('updates.import.unknownSigner.text', { runningVersion: '0.1.66' }),
      en('updates.import.unknownSigner.help', { runningVersion: '0.1.66' })
    ],
    [
      { code: 'UPD-NEEDS-IN-BETWEEN', params: { runningVersion: '0.1.0', minUpgradeFrom: '0.1.50' } },
      en('updates.import.needsInBetween.text', { runningVersion: '0.1.0', minUpgradeFrom: '0.1.50' }),
      en('updates.import.needsInBetween.help', { runningVersion: '0.1.0', minUpgradeFrom: '0.1.50' })
    ],
    [
      { code: 'UPD-TOO-NEW', params: { runningVersion: '0.1.66' } },
      en('updates.import.tooNew.text', { runningVersion: '0.1.66' }),
      en('updates.import.tooNew.help', { runningVersion: '0.1.66' })
    ],
    [
      { code: 'UPD-FOR-NEWER-HILBERTRAUM', params: { runningVersion: '0.1.66' } },
      en('updates.import.forNewerHilbertRaum.text', { runningVersion: '0.1.66' }),
      en('updates.import.forNewerHilbertRaum.help', { runningVersion: '0.1.66' })
    ],
    [{ code: 'UPD-WRONG-CHANNEL', params: {} }, en('updates.import.wrongChannel.text'), en('updates.import.wrongChannel.help')],
    [{ code: 'UPD-NO-HELPER', params: {} }, en('updates.import.noHelper.text'), en('updates.import.noHelper.help')]
  ]

  it('kind 2’s rows here are the golden’s ten, and its lead line is the golden’s key', () => {
    expect(KIND2.map(([refusal]) => refusal.code)).toEqual(RECHECK_GOLDEN.kind2.ten)
    expect(RECHECK_GOLDEN.kind2.expect.window.leadLine).toBe('updates.restart.recheckLead')
    expect(RECHECK_GOLDEN.kind1.expect.window).toMatchObject({ code: 'UPD-FILE-DAMAGED-ON-DRIVE', leadLine: null })
  })

  it.each(KIND2.map(([refusal, text, help]) => [refusal.code, refusal, text, help] as const))(
    'kind 2, %s: the lead line, then the code’s own text as an element of its own; the code’s help and reference; the card stays',
    async (code, refusal, text, help) => {
      const user = renderTab(READY, { updatesHandoff: vi.fn(async () => refusedAnswer(refusal, true)) })
      await pressRestart(user)
      const section = installSection()
      const lead = await within(section).findByText(RECHECK_LEAD)
      expect(lead.nextElementSibling?.textContent).toBe(text)
      const notice = lead.closest('.banner') as HTMLElement
      expect(partOf(within(notice).getByText(help))).toHaveAttribute('open')
      expect(within(notice).getByText(`Reference: ${code}`)).toBeInTheDocument()
      await waitFor(() => expect(saidIn(regionIn(section))).toEqual([RECHECK_LEAD, text]))
      // The folder is kept: the card and its offer stay.
      expect(within(await findCard()).getByRole('button', { name: RESTART })).toBeInTheDocument()
    }
  )

  it('readFails (a read in the re-check that fails): UPD-CANT-WRITE-DRIVE’s own text and help, with no lead line', async () => {
    const user = renderTab(READY, { updatesHandoff: vi.fn(async () => refusedAnswer({ code: 'UPD-CANT-WRITE-DRIVE', params: {} })) })
    await pressRestart(user)
    const section = installSection()
    const text = await within(section).findByText(en('updates.import.cantWriteDrive.text'))
    expect(within(section).getByText(en('updates.import.cantWriteDrive.help'))).toBeVisible()
    expect(within(section).queryByText(en('updates.drive.folderNotReal'))).not.toBeInTheDocument()
    expect(within(section).queryByText(RECHECK_LEAD)).not.toBeInTheDocument()
    expect(text).toBeVisible()
  })

  it('kind 1: UPD-FILE-DAMAGED-ON-DRIVE with no lead line; the folder is gone, so the card leaves and the focus goes to the import button', async () => {
    let current = READY
    const user = renderTab(() => current, {
      updatesHandoff: vi.fn(async () => {
        current = CALM
        return refusedAnswer({ code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} })
      })
    })
    await pressRestart(user)
    const section = installSection()
    expect(await within(section).findByText(DAMAGED_TEXT)).toBeVisible()
    expect(within(section).getByText('Reference: UPD-FILE-DAMAGED-ON-DRIVE')).toBeInTheDocument()
    expect(within(section).queryByText(RECHECK_LEAD)).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Prepared update' })).not.toBeInTheDocument())
    expect(document.activeElement).toBe(importButton())
  })

  it('the answer stands in the import place of “Install an update”, not in the prepared update’s card nor in the notice slot', async () => {
    const user = renderTab(READY, { updatesHandoff: vi.fn(async () => refusedAnswer({ code: 'UPD-NOT-DRIVE-APP', params: {} })) })
    await pressRestart(user)
    const shown = await screen.findByText(NOT_DRIVE_APP_TEXT)
    expect(installSection().querySelector('.update-import-place')).toContainElement(shown)
    expect(await findCard()).not.toContainElement(shown)
    expect(document.querySelector('.update-notice-slot')).toBeNull()
  })

  it('a refusal’s ✕ hands the focus to the import button', async () => {
    const user = renderTab(READY, { updatesHandoff: vi.fn(async () => refusedAnswer({ code: 'UPD-NOT-DRIVE-APP', params: {} })) })
    await pressRestart(user)
    const notice = (await screen.findByText(NOT_DRIVE_APP_TEXT)).closest('.banner') as HTMLElement
    await user.click(within(notice).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(NOT_DRIVE_APP_TEXT)).not.toBeInTheDocument()
    expect(document.activeElement).toBe(importButton())
  })

  // T7.8 A5 (record §3.7 "Where the focus goes"): the refusal stands in the import place, above the prepared update's
  // card, and pushes the card down; the offer button that keeps the focus is scrolled back into view, as little as it
  // takes. jsdom has no layout, so the row records the calls (the setup's no-op stands in for the browser's).
  it('a refusal drawn above the card scrolls the focused “Restart and update” into view, `block: nearest` (T7.8 A5)', async () => {
    const scrolled: Array<[Element, unknown]> = []
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element, arg?: unknown) {
      scrolled.push([this, arg])
    })
    try {
      const user = renderTab(READY, { updatesHandoff: vi.fn(async () => refusedAnswer({ code: 'UPD-NOT-DRIVE-APP', params: {} })) })
      const button = await pressRestart(user)
      const shown = await within(installSection()).findByText(NOT_DRIVE_APP_TEXT)
      expect(shown.compareDocumentPosition(button) & FOLLOWS).toBeTruthy()
      expect(document.activeElement).toBe(button)
      expect(scrolled).toEqual([[button, { block: 'nearest' }]])
    } finally {
      spy.mockRestore()
    }
  })
})

describe('Settings → Updates — the restart dialog (T7.1 part C; token.json `dialog`)', () => {
  it('the golden’s dialog: an alertdialog, the focus on “Not now” at open, Escape answers “Not now”, which sends abort and never updates:cancel', () => {
    expect(TOKEN_GOLDEN.dialog).toMatchObject({
      role: 'alertdialog',
      focusOnOpen: 'notNow',
      escape: 'notNow',
      notNow: { sends: { action: 'abort' }, neverOn: 'updates:cancel' }
    })
  })

  it('after `confirm`: an alertdialog named by its title and described by its text alone; its help; the focus on “Not now”; the confirm repeats “Restart and update”; no reference line', async () => {
    const user = renderTab(READY, { updatesHandoff: vi.fn(async () => confirmAnswer(false)) })
    await pressRestart(user)
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    expect(dialog).toHaveAccessibleDescription(DIALOG_TEXT)
    expect(within(dialog).getByText(DIALOG_TEXT)).toBeVisible()
    expect(within(dialog).getByText(DIALOG_HELP)).toBeVisible()
    expect(within(dialog).queryByText(DIALOG_MAC)).not.toBeInTheDocument()
    const notNow = within(dialog).getByRole('button', { name: NOT_NOW })
    expect(document.activeElement).toBe(notNow)
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual([NOT_NOW, RESTART])
    expect(dialog.textContent).not.toMatch(/Reference:/)
    expect(within(dialog).queryByRole('button', { name: 'Copy update details for support' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  // Owner 2026-12-29 (docs/app-updates.md §5.7 "The start file on Linux"): its help names the start file, which is
  // another file on Linux.
  it.each<[NodeJS.Platform, boolean]>([
    ['linux', true],
    ['win32', false]
  ])('on %s: the paragraph on the start file under the help, before the Mac sentence: %s', async (platform, shown) => {
    const user = renderTab(READY, { platform, updatesHandoff: vi.fn(async () => confirmAnswer(true)) })
    await pressRestart(user)
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    expect(Array.from(dialog.querySelectorAll('.modal-body > p'), (p) => p.textContent)).toEqual([
      DIALOG_TEXT,
      DIALOG_HELP,
      ...(shown ? [en('updates.notice.linuxStartFile')] : []),
      DIALOG_MAC
    ])
    expect(dialog).toHaveAccessibleDescription(DIALOG_TEXT)
  })

  it.each([
    ['a drive that carries the Mac app (`mac` true)', true],
    ['a drive with no Mac app (`mac` false)', false]
  ])('%s: the Mac sentence shows as the answer says, on every system', async (_title, mac) => {
    const user = renderTab(READY, { updatesHandoff: vi.fn(async () => confirmAnswer(mac)) })
    await pressRestart(user)
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    if (mac) expect(within(dialog).getByText(DIALOG_MAC)).toBeVisible()
    else expect(within(dialog).queryByText(DIALOG_MAC)).not.toBeInTheDocument()
    // The description stays the text alone.
    expect(dialog).toHaveAccessibleDescription(DIALOG_TEXT)
  })

  it.each([
    ['“Not now”', async (user: UserEvent, dialog: HTMLElement) => user.click(within(dialog).getByRole('button', { name: NOT_NOW }))],
    ['Escape', async (user: UserEvent) => user.keyboard('{Escape}')]
  ])('%s sends abort with the token, never confirm and never updates:cancel; nothing shows after `aborted`; the focus goes back to the offer', async (_title, answer) => {
    const handoff = vi
      .fn<PreloadApi['updatesHandoff']>()
      .mockResolvedValueOnce(confirmAnswer())
      .mockResolvedValueOnce({ kind: 'aborted' })
    const cancel = vi.fn(async () => ({ kind: 'idle' as const }))
    const user = renderTab(READY, { updatesHandoff: handoff, updatesCancel: cancel })
    const button = await pressRestart(user)
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    await answer(user, dialog)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }], [{ action: 'abort', confirmToken: 'token-7' }]])
    expect(cancel).not.toHaveBeenCalled()
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
    await threeFrames()
    expect(saidIn(regionIn(installSection()))).toEqual([])
    expect(screen.queryByText(CANCELLED_TEXT)).not.toBeInTheDocument()
    expect(document.activeElement).toBe(button)
  })

  // T7.8 A9 (record §5.4 "The restart dialog"; §3.7): "Not now" gives the focus back to the offer while the call that
  // sends its answer still stands. The offer takes it unmarked (no `aria-disabled` when the focus lands: never a focus on
  // a disabled button), and a press is ignored until that call has ended. _Was:_ marked then, freed with no event.
  it('“Not now” while its call stands: the focus comes back to an unmarked offer, which ignores a press until the call ends (T7.8 A9)', async () => {
    const redeem = deferred<HandoffAnswer>()
    const handoff = vi.fn<PreloadApi['updatesHandoff']>().mockResolvedValueOnce(confirmAnswer()).mockReturnValueOnce(redeem.promise)
    const user = renderTab(READY, { updatesHandoff: handoff })
    const button = await pressRestart(user)
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    const markedAtFocus: Array<string | null> = []
    button.addEventListener('focus', () => markedAtFocus.push(button.getAttribute('aria-disabled')))
    await user.click(within(dialog).getByRole('button', { name: NOT_NOW }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await waitFor(() => expect(document.activeElement).toBe(button))
    expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }], [{ action: 'abort', confirmToken: 'token-7' }]])
    expect(markedAtFocus).toEqual([null])
    expect(button).not.toHaveAttribute('aria-disabled')
    await user.click(button)
    expect(handoff).toHaveBeenCalledTimes(2)

    redeem.resolve({ kind: 'aborted' })
    await act(async () => {})
    await act(async () => {})
    expect(document.activeElement).toBe(button)
    expect(button).not.toHaveAttribute('aria-disabled')
    expect(markedAtFocus).toEqual([null])
  })

  it.each<[string, HandoffAnswer, string | null]>([
    ['quitting (the quit starts)', { kind: 'quitting' }, null],
    ['expired (the token is spent, or a task started meanwhile)', { kind: 'expired' }, RESTART_EXPIRED]
  ])('the confirm sends confirm with the token; %s: the import place shows its line, or nothing', async (_title, end, line) => {
    const handoff = vi.fn<PreloadApi['updatesHandoff']>().mockResolvedValueOnce(confirmAnswer()).mockResolvedValueOnce(end)
    const user = renderTab(READY, { updatesHandoff: handoff })
    await pressRestart(user)
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    await user.click(within(dialog).getByRole('button', { name: RESTART }))
    expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }], [{ action: 'confirm', confirmToken: 'token-7' }]])
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    if (line !== null) expect(await within(installSection()).findByText(line)).toBeVisible()
    else {
      await waitFor(() => expect(within(installSection()).getByRole('button', { name: IMPORT })).not.toHaveAttribute('aria-disabled'))
      expect(screen.queryByText(RESTART_EXPIRED)).not.toBeInTheDocument()
      expect(screen.queryByText(RESTART_FAILED)).not.toBeInTheDocument()
    }
  })
})

// Record §5.7 "Where the offers show" (the hand-off's answer: "a late one goes to staged-facts.ts's store and shows
// once"); rulings Q8 (a late `confirm` opens the dialog once at the next import place, or is dropped when that place's
// status does not offer its version).
describe('Settings → Updates — a hand-off answer that comes back after the tab was left (T7.1 part C)', () => {
  const CHECKS = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 500, total: 1000 } })

  function tabOverMain(): {
    main: { status: UpdatesStatus; reads: number }
    answer: Deferred<HandoffAnswer>
    open: (over?: Partial<PreloadApi>) => UserEvent
  } {
    const main = { status: READY, reads: 0 }
    const answer = deferred<HandoffAnswer>()
    const read = (): UpdatesStatus => {
      main.reads += 1
      return main.status
    }
    return { main, answer, open: (over = {}) => renderTab(read, over) }
  }

  /** Presses "Restart and update", lets main report the re-hash, and leaves the tab while the call checks. */
  async function pressAndLeave(tab: ReturnType<typeof tabOverMain>): Promise<void> {
    const user = tab.open({ updatesHandoff: vi.fn(() => tab.answer.promise) })
    await pressRestart(user)
    tab.main.status = CHECKS
    await screen.findByText(restartChecking(50))
    cleanup()
  }

  /** Main reports `status` and answers `answer` to the screen that is gone; resolves once that screen has read after it. */
  async function answerTheGoneScreen(tab: ReturnType<typeof tabOverMain>, status: UpdatesStatus, answer: HandoffAnswer): Promise<void> {
    tab.main.status = status
    const before = tab.main.reads
    tab.answer.resolve(answer)
    await waitFor(() => expect(tab.main.reads).toBeGreaterThan(before))
    await act(async () => {})
  }

  it('a refusal answered after the tab was left shows in the next import place, once, as page content', async () => {
    const tab = tabOverMain()
    await pressAndLeave(tab)
    await answerTheGoneScreen(tab, READY, refusedAnswer({ code: 'UPD-NOT-DRIVE-APP', params: {} }))

    tab.open()
    const shown = await screen.findByText(NOT_DRIVE_APP_TEXT)
    expect(installSection()).toContainElement(shown)
    await threeFrames()
    expect(saidIn(regionIn(installSection()))).toEqual([])
    cleanup()

    tab.open()
    await findCard()
    await act(async () => {})
    expect(screen.queryByText(NOT_DRIVE_APP_TEXT)).not.toBeInTheDocument()
  })

  it('the tab opened again while the call still checks: the answer that comes after the checks ended shows there, and is said', async () => {
    const tab = tabOverMain()
    await pressAndLeave(tab)
    tab.open()
    expect(await screen.findByText(restartChecking(50))).toBeVisible()
    tab.main.status = READY
    await waitFor(() => expect(within(installSection()).queryByText(restartChecking(50))).not.toBeInTheDocument())
    await act(async () => {})

    tab.answer.resolve({ kind: 'expired' })
    expect(await within(installSection()).findByText(RESTART_EXPIRED)).toBeVisible()
    await waitFor(() => expect(saidIn(regionIn(installSection()))).toEqual([RESTART_EXPIRED]))
  })

  it('a late `confirm` opens the restart dialog once at the next import place; “Not now” spends its token', async () => {
    const tab = tabOverMain()
    await pressAndLeave(tab)
    await answerTheGoneScreen(tab, READY, confirmAnswer(true))

    const redeem = vi.fn(async (): Promise<HandoffAnswer> => ({ kind: 'aborted' }))
    const user = tab.open({ updatesHandoff: redeem })
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    expect(within(dialog).getByText(DIALOG_MAC)).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: NOT_NOW }))
    expect(redeem.mock.calls).toEqual([[{ action: 'abort', confirmToken: 'token-7' }]])
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    cleanup()

    tab.open()
    await findCard()
    await act(async () => {})
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it.each<[string, UpdatesStatus]>([
    ['the offer is gone (the rule holds the update back)', updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) })],
    ['the offer is for another version', updatesStatus({ drive: readyDrive('0.3.0') })]
  ])('a late `confirm` when %s: dropped, with no dialog and no call', async (_title, after) => {
    const tab = tabOverMain()
    await pressAndLeave(tab)
    await answerTheGoneScreen(tab, after, confirmAnswer())

    const redeem = vi.fn(async (): Promise<HandoffAnswer> => ({ kind: 'aborted' }))
    tab.open({ updatesHandoff: redeem })
    await findCard()
    await act(async () => {})
    await threeFrames()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(redeem).not.toHaveBeenCalled()
  })

  // Fix round 1, F6 (lens B m4): a `confirm` that names no version (main answers so only for T7.9's `continue` with
  // nothing staged; the channel's type allows it for every call) is dropped, never matched against "no offer".
  it.each<[string, UpdatesStatus]>([
    ['main offers nothing', updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) })],
    ['main offers “Continue the update” with no version (T7.9’s)', updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' }, offer: { kind: 'continue', version: null, mode: 'forward', to: null } }) })]
  ])('a late `confirm` with no version when %s: dropped, with no dialog and no call', async (_title, after) => {
    const tab = tabOverMain()
    await pressAndLeave(tab)
    await answerTheGoneScreen(tab, after, { kind: 'confirm', token: 'token-7', version: null, mac: false })

    const redeem = vi.fn(async (): Promise<HandoffAnswer> => ({ kind: 'aborted' }))
    tab.open({ updatesHandoff: redeem })
    // The card's version line (a text query, which a dialog over the page does not hide), then the dialog's absence.
    await screen.findByText('Version 0.2.0 of HilbertRaum')
    await act(async () => {})
    await threeFrames()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(redeem).not.toHaveBeenCalled()
  })
})

describe('Settings → Updates — the offer and “Copy update details for support” (T7.1 part C)', () => {
  afterEach(() => __resetSupportCopyForTests())

  const COPY = 'Copy update details for support'

  it('while a copy call of this window is pending, “Restart and update” is disabled, and the drive check’s text shows once', async () => {
    const held = deferred<SupportDetailsAnswer>()
    const user = renderTab(READY, { updatesSupportDetails: vi.fn(() => held.promise), copyToClipboard: vi.fn(async () => true) })
    const card = await findCard()
    const restart = within(card).getByRole('button', { name: RESTART })
    await user.click(screen.getAllByRole('button', { name: COPY }).at(-1)!)
    expect(restart).toBeDisabled()
    await copyCallWaited()
    expect(screen.getAllByText(SWEEPING)).toHaveLength(1)

    held.resolve({ kind: 'details', text: 'HilbertRaum support details\n' })
    await waitFor(() => expect(restart).toBeEnabled())
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
  })

  it.each([
    ['UPD-NOT-DRIVE-APP', NOT_DRIVE_APP_TEXT],
    ['UPD-HELPER-BLOCKED', HELPER_BLOCKED_TEXT]
  ] as const)('refused %s: its “Details for support” holds the copy button with its code', async (code, text) => {
    const details = vi.fn(async (): Promise<SupportDetailsAnswer> => ({ kind: 'details', text: 'HilbertRaum support details\n' }))
    const user = renderTab(READY, {
      updatesHandoff: vi.fn(async () => refusedAnswer({ code, params: {} })),
      updatesSupportDetails: details,
      copyToClipboard: vi.fn(async () => true)
    })
    await pressRestart(user)
    const notice = (await within(installSection()).findByText(text)).closest('.banner') as HTMLElement
    const reference = within(notice).getByText(`Reference: ${code}`)
    await user.click(within(partOf(reference)).getByRole('button', { name: COPY }))
    expect(details.mock.calls).toEqual([[{ reference: code }]])
  })
})

// T7.1 part C, fix round 1 (disposition-1.md; record §3.7 "What a screen reader hears, and where the focus goes", §5.7
// "Where the offers show"): lens A's probe rows on Settings → Updates, as rows of this file. F1: "Cancelled." after a
// Cancel of this window on a screen opened again; F4: the focus when the prepared update's card leaves with the focus
// inside it; F5: UPD-OLDER-THAN-DRIVE holds nothing; R1, R3, R4, R5: behaviours no row held; R6: the texts in German.
describe('Settings → Updates — the review’s rows (T7.1 part C, fix round 1)', () => {
  afterEach(() => {
    __resetSupportCopyForTests()
    // A row that leaves an answer in this window's keeping would hand it to the next row's first read.
    takeUnheldOutcome()
  })

  const CHECKS = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 500, total: 1000 } })
  const MANAGED = updatesStatus({ drive: readyDrive('0.2.0', { policy: { install: 'managed', maxVersion: null, file: 'read' } }) })
  const MANAGED_TEXT = en('updates.policy.managed.text')
  const COPY = 'Copy update details for support'
  const KIND1: HandoffAnswer = refusedAnswer({ code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} })
  const pause = (ms: number): Promise<void> =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms))
    })

  /** The tab over the status main reports (`main.status`, changed by the row); `api` stays for every opening. */
  function tabOverMain(api: Partial<PreloadApi>): { main: { status: UpdatesStatus }; open: () => UserEvent } {
    const main = { status: READY }
    return { main, open: () => renderTab(() => main.status, api) }
  }

  /** Presses "Restart and update", lets main report the re-hash, leaves the tab while the call checks, and opens it again;
   *  resolves with the section of the screen that stands, once it shows the check. */
  async function pressLeaveAndOpenAgain(tab: ReturnType<typeof tabOverMain>): Promise<{ user: UserEvent; section: HTMLElement }> {
    await pressRestart(tab.open())
    tab.main.status = CHECKS
    await screen.findByText(restartChecking(50))
    cleanup()
    const user = tab.open()
    const section = await waitFor(() => installSection())
    expect(await within(section).findByText(restartChecking(50))).toBeVisible()
    return { user, section }
  }

  it('F1: a Cancel pressed on a screen opened again while the call checks: “Stopping…”, then “Cancelled.”, shown and said by the screen that stands', async () => {
    const answer = deferred<HandoffAnswer>()
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => answer.promise)
    const cancel = vi.fn(async () => ({ kind: 'stopping' as const }))
    const tab = tabOverMain({ updatesHandoff: handoff, updatesCancel: cancel })
    const { user, section } = await pressLeaveAndOpenAgain(tab)
    await user.click(within(section).getByRole('button', { name: 'Cancel' }))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(await within(section).findByText(STOPPING_TEXT)).toBeVisible()

    tab.main.status = READY
    answer.resolve({ kind: 'aborted' })
    expect(await within(section).findByText(CANCELLED_TEXT)).toBeVisible()
    expect(within(section).queryByText(STOPPING_TEXT)).not.toBeInTheDocument()
    await waitFor(() => expect(saidIn(regionIn(section))).toEqual([CANCELLED_TEXT]))
    // The offer and the import button take presses again; the one call was the gone screen's.
    expect(within(await findCard()).getByRole('button', { name: RESTART })).not.toHaveAttribute('aria-disabled')
    expect(importButton()).not.toHaveAttribute('aria-disabled')
    expect(handoff).toHaveBeenCalledTimes(1)
  })

  it('R4: on a screen opened again, its “Stopping…” stays while main still reports the hand-off, with no Cancel', async () => {
    const answer = deferred<HandoffAnswer>()
    const tab = tabOverMain({
      updatesHandoff: vi.fn(() => answer.promise),
      updatesCancel: vi.fn(async () => ({ kind: 'stopping' as const }))
    })
    const { user, section } = await pressLeaveAndOpenAgain(tab)
    await user.click(within(section).getByRole('button', { name: 'Cancel' }))
    expect(await within(section).findByText(STOPPING_TEXT)).toBeVisible()
    await pause(700) // three more status reads, main still stopping
    expect(within(section).getByText(STOPPING_TEXT)).toBeVisible()
    expect(within(section).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()

    tab.main.status = READY
    answer.resolve({ kind: 'aborted' })
    await waitFor(() => expect(within(section).queryByText(STOPPING_TEXT)).not.toBeInTheDocument())
    await pause(100)
  })

  // Lens A probe 3 row 4, turned around. A disabled button takes no focus, so "Don't install this update" has it before
  // the press, which leaves the focus where it is (a click that does not focus), and keeps it while it is disabled.
  it.each<[string, (card: HTMLElement) => HTMLElement, boolean]>([
    ['the offer’s “What you can do”', (card) => within(card).getAllByText('What you can do')[0]!, false],
    ['“Don’t install this update”', (card) => within(card).getByRole('button', { name: 'Don’t install this update' }), true]
  ])('F4: kind 1 removes the card while %s has the focus: the import button takes it', async (_title, control, before) => {
    let current = READY
    const answer = deferred<HandoffAnswer>()
    const user = renderTab(() => current, { updatesHandoff: vi.fn(() => answer.promise) })
    const card = await findCard()
    const offer = within(card).getByRole('button', { name: RESTART })
    const focused = control(card)
    if (before) {
      act(() => focused.focus())
      act(() => offer.click())
    } else {
      await user.click(offer)
      act(() => focused.focus())
    }
    expect(offer).toHaveAttribute('aria-disabled', 'true')
    expect(document.activeElement).toBe(focused)

    current = CALM
    answer.resolve(KIND1)
    expect(await within(installSection()).findByText(DAMAGED_TEXT)).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Prepared update' })).not.toBeInTheDocument())
    expect(document.activeElement).toBe(importButton())
  })

  // App-update T7.9 part B turns F5 back into a notice, as `handoffOutcome` said it would (rulings Q2): the code has its
  // text now (rulings Q14, its parameters `{version}` and `{runningVersion}`). T7.9 part C (rulings Q15): main's status
  // after the refusal carries the kept "yes" (older-than-drive.json `otd-later-hand-off-call`, `otd-later-status-read`:
  // `olderThanDrive` set, `offer` and `staged` null), so the slot shows UPD-OLDER-THAN-DRIVE and the import place draws no
  // second frame: the slot's heading takes the focus. _Was:_ the status stayed READY, and the notice showed in the
  // import place, said there ("F5: refused UPD-OLDER-THAN-DRIVE shows its notice as every refusal does: the deck’s text,
  // its help open, its reference, said; the import button is free"; part B); before it, "nothing shows and nothing is
  // said; the offer and the import button are free" (T7.1 part C, fix round 1, F5), while the code had no text.
  it('F5 (rulings Q15): refused UPD-OLDER-THAN-DRIVE, the slot already showing it: one frame, the slot’s, its help open; its heading takes the focus; the import place draws and says nothing', async () => {
    const text =
      'This drive already has version 0.3.0 of HilbertRaum. This copy is the older version 0.0.0-test, so it shouldn’t ' +
      'be used with this drive.'
    let current = READY
    const user = renderTab(() => current, {
      updatesHandoff: vi.fn(async () => {
        current = updatesStatus({ drive: preparedDrive({ olderThanDrive: { version: '0.3.0' } }) })
        return refusedAnswer({ code: 'UPD-OLDER-THAN-DRIVE', params: { version: '0.3.0', runningVersion: '0.0.0-test' } })
      })
    })
    await pressRestart(user)
    const heading = await screen.findByRole('heading', { name: 'This drive has a newer version of HilbertRaum' })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.getAllByText(text)).toHaveLength(1)
    const notice = screen.getByText(text).closest('.banner') as HTMLElement
    expect(notice.parentElement).toHaveClass('update-notice-slot')
    expect(partOf(within(notice).getByText('Quit HilbertRaum, then double-click Start HilbertRaum on the drive.'))).toHaveAttribute('open')
    expect(within(notice).getByText('Reference: UPD-OLDER-THAN-DRIVE')).toBeInTheDocument()
    const section = installSection()
    expect(within(section).queryByText(text)).not.toBeInTheDocument()
    await threeFrames()
    expect(saidIn(regionIn(section))).toEqual([])
    expect(importButton()).not.toHaveAttribute('aria-disabled')
  })

  // T7.9 part C fix round 1 (disposition U-4, as the orchestrator ruled lens A's F5 after the STOP; its PROBE-A W1, W2):
  // a refusal of UPD-SYNCED-FOLDER or UPD-HELPER-BLOCKED while the slot shows that outcome draws no second frame either.
  // Their notices have no heading, so the slot itself takes the focus (F5 above keeps the heading for UPD-OLDER-THAN-DRIVE).
  it('W1 (U-4): an import refused UPD-SYNCED-FOLDER, the slot showing that outcome: one frame, the slot’s; the slot takes the focus; the import place draws and says nothing', async () => {
    const importFile = vi.fn(async (): Promise<ImportFileAnswer> => ({ kind: 'refused', refusal: { code: 'UPD-SYNCED-FOLDER', params: {} } }))
    const user = renderTab(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-SYNCED-FOLDER', '0.2.1') }) }), {
      updatesImportFile: importFile
    })
    await tabSettled()
    expect(slotCodes()).toEqual(['UPD-SYNCED-FOLDER'])
    await user.click(importButton())
    const slot = document.querySelector('.update-notice-slot') as HTMLElement
    await waitFor(() => expect(document.activeElement).toBe(slot))
    expect(importFile).toHaveBeenCalledTimes(1)
    expect(screen.getAllByText('Reference: UPD-SYNCED-FOLDER')).toHaveLength(1)
    expect(slotCodes()).toEqual(['UPD-SYNCED-FOLDER'])
    const section = installSection()
    expect(within(section).queryByText('Reference: UPD-SYNCED-FOLDER')).not.toBeInTheDocument()
    await threeFrames()
    expect(saidIn(regionIn(section))).toEqual([])
    expect(document.activeElement).toBe(slot)
    expect(importButton()).not.toHaveAttribute('aria-disabled')
  })

  it('W2 (U-4): a hand-off refused UPD-HELPER-BLOCKED in the prepared update’s card, main then showing that outcome: one frame, the slot’s; the slot takes the focus; the import place draws and says nothing', async () => {
    let current = updatesStatus({ drive: readyDrive('0.2.2') })
    const user = renderTab(() => current, {
      updatesHandoff: vi.fn(async () => {
        current = updatesStatus({ drive: readyDrive('0.2.2', { outcome: outcomeOf('UPD-HELPER-BLOCKED', '0.2.2', true) }) })
        return refusedAnswer({ code: 'UPD-HELPER-BLOCKED', params: {} })
      })
    })
    await pressRestart(user)
    await waitFor(() => expect(slotCodes()).toEqual(['UPD-HELPER-BLOCKED']))
    const slot = document.querySelector('.update-notice-slot') as HTMLElement
    await waitFor(() => expect(document.activeElement).toBe(slot))
    expect(screen.getAllByText('Reference: UPD-HELPER-BLOCKED')).toHaveLength(1)
    const section = installSection()
    expect(within(section).queryByText('Reference: UPD-HELPER-BLOCKED')).not.toBeInTheDocument()
    expect(within(section).queryByText(HELPER_BLOCKED_TEXT)).not.toBeInTheDocument()
    await threeFrames()
    expect(saidIn(regionIn(section))).toEqual([])
    expect(document.activeElement).toBe(slot)
  })

  it('R1 (rulings Q12): with a line in the import button’s place, the hand-off’s refusal shows below it, is said, and its ✕ hands the focus to the place', async () => {
    const user = renderTab(MANAGED, {
      updatesHandoff: vi.fn(async () => refusedAnswer({ code: 'UPD-POLICY-MANAGED', params: {} }))
    })
    const card = await findCard()
    const section = installSection()
    expect(within(section).queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
    expect(within(section).getAllByText(MANAGED_TEXT)).toHaveLength(1)
    await user.click(within(card).getByRole('button', { name: RESTART }))
    await waitFor(() => expect(within(section).getAllByText(MANAGED_TEXT)).toHaveLength(2))
    // Below the line: the second text is the refusal's notice, the one with a ✕.
    const [line, refusal] = within(section).getAllByText(MANAGED_TEXT)
    const dismiss = within(section).getByRole('button', { name: 'Dismiss' })
    expect(refusal!.closest('.banner')).toContainElement(dismiss)
    expect(line!.closest('.banner')).not.toContainElement(dismiss)
    expect(within(section).getAllByText('Reference: UPD-POLICY-MANAGED')).toHaveLength(2)
    await waitFor(() => expect(saidIn(regionIn(section))).toEqual([MANAGED_TEXT]))
    await user.click(dismiss)
    expect(within(section).getAllByText(MANAGED_TEXT)).toHaveLength(1)
    expect(document.activeElement).toBe(section.querySelector('.update-import-place'))
  })

  it('R3 (O-1): the dialog’s confirm is disabled while a copy call of this window has not answered, and takes one press after it answers', async () => {
    const answer = deferred<HandoffAnswer>()
    const copy = deferred<SupportDetailsAnswer>()
    const handoff = vi.fn<PreloadApi['updatesHandoff']>().mockReturnValueOnce(answer.promise).mockResolvedValueOnce({ kind: 'quitting' })
    const user = renderTab(READY, {
      updatesHandoff: handoff,
      updatesSupportDetails: vi.fn(() => copy.promise),
      copyToClipboard: vi.fn(async () => true)
    })
    await pressRestart(user)
    // A copy started while the call checks is still pending when the dialog opens.
    await user.click(screen.getAllByRole('button', { name: COPY }).at(-1)!)
    answer.resolve(confirmAnswer())
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    const confirm = within(dialog).getByRole('button', { name: RESTART })
    expect(confirm).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: NOT_NOW })).toBeEnabled()
    await user.click(confirm)
    expect(handoff).toHaveBeenCalledTimes(1)

    copy.resolve({ kind: 'details', text: 'HilbertRaum support details\n' })
    await waitFor(() => expect(confirm).toBeEnabled())
    await user.click(confirm)
    expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }], [{ action: 'confirm', confirmToken: 'token-7' }]])
  })

  it('R5: a click outside the dialog is “Not now” (abort, never updates:cancel); two presses of the confirm in one tick send one confirm', async () => {
    const handoff = vi
      .fn<PreloadApi['updatesHandoff']>()
      .mockResolvedValueOnce(confirmAnswer())
      .mockResolvedValueOnce({ kind: 'aborted' })
      .mockResolvedValueOnce(confirmAnswer())
      .mockReturnValue(new Promise<HandoffAnswer>(() => {}))
    const cancel = vi.fn(async () => ({ kind: 'idle' as const }))
    const user = renderTab(READY, { updatesHandoff: handoff, updatesCancel: cancel })
    const offer = await pressRestart(user)
    await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    await user.click(document.querySelector('.dialog-overlay') as HTMLElement)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(handoff.mock.calls[1]).toEqual([{ action: 'abort', confirmToken: 'token-7' }])
    expect(cancel).not.toHaveBeenCalled()
    await waitFor(() => expect(offer).not.toHaveAttribute('aria-disabled'))

    await user.click(offer)
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    const confirm = within(dialog).getByRole('button', { name: RESTART })
    act(() => {
      confirm.click()
      confirm.click()
    })
    await pause(50)
    expect(handoff.mock.calls.filter(([arg]) => arg.action === 'confirm')).toHaveLength(1)
  })

  it('R6: in German, kind 2’s lead line and verdict, and the restart dialog, are the `de` catalog’s texts', async () => {
    const de = (key: MessageKey, params: Record<string, string> = {}): string => t('de', key, { address: UPDATE_ADDRESS, ...params })
    const keys: MessageKey[] = [
      'updates.offer.ready.button',
      'updates.restart.recheckLead',
      'updates.import.wrongChannel.text',
      'updates.import.wrongChannel.help',
      'updates.restart.dialog.title',
      'updates.restart.dialog.text',
      'updates.restart.dialog.help',
      'updates.restart.dialog.mac',
      'updates.restart.dialog.notNow'
    ]
    // Each text the row reads differs from the English one, so an English text written into the code fails it.
    for (const key of keys) expect(de(key)).not.toBe(en(key))
    const user = userEvent.setup()
    const handoff = vi
      .fn<PreloadApi['updatesHandoff']>()
      .mockResolvedValueOnce(refusedAnswer({ code: 'UPD-WRONG-CHANNEL', params: {} }, true))
      .mockResolvedValueOnce(confirmAnswer(true))
    stubApi({ ...afterUpdateQuiet(), updatesStatus: vi.fn(async () => READY), updatesHandoff: handoff })
    renderInLanguage(<SettingsScreen tab="updates" />, 'de')
    const offer = await screen.findByRole('button', { name: de('updates.offer.ready.button') })
    await user.click(offer)
    const place = document.querySelector('.update-import-place') as HTMLElement
    const lead = await within(place).findByText(de('updates.restart.recheckLead'))
    expect(lead.nextElementSibling?.textContent).toBe(de('updates.import.wrongChannel.text'))
    expect(within(place).getByText(de('updates.import.wrongChannel.help'))).toBeInTheDocument()
    await waitFor(() => expect(saidIn(regionIn(place))).toEqual([de('updates.restart.recheckLead'), de('updates.import.wrongChannel.text')]))

    await waitFor(() => expect(offer).not.toHaveAttribute('aria-disabled'))
    await user.click(offer)
    const dialog = await screen.findByRole('alertdialog', { name: de('updates.restart.dialog.title') })
    expect(dialog).toHaveAccessibleDescription(de('updates.restart.dialog.text'))
    expect(within(dialog).getByText(de('updates.restart.dialog.help'))).toBeVisible()
    expect(within(dialog).getByText(de('updates.restart.dialog.mac'))).toBeVisible()
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual([
      de('updates.restart.dialog.notNow'),
      de('updates.offer.ready.button')
    ])
  })
})

// ---- App-update T7.9 part C ------------------------------------------------------------------------------------------
//
// Settings → Updates' slot shows the outcomes, "Updated to version" and the older-than-drive notice too, never an offer
// (record §5.7 "One notice at a time", "Where the offers show"); "Continue the update" stands beside the line
// UPD-IN-PROGRESS; "Last update attempt" stands under the card "This version"; Home's "Try again" hands the tab one
// request to start the import (rulings Q13). The goldens are read by id.

/** A golden of tests/fixtures/updates, read as the file stands. */
const goldenOf = <T,>(...rel: string[]): T =>
  JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', ...rel), 'utf8')) as T
/** The codes the notices of the slot show, read from each notice's reference line. */
const slotCodes = (): string[] =>
  Array.from(document.querySelectorAll('.update-notice-slot > .banner'), (banner) => {
    const line = Array.from(banner.querySelectorAll('p'), (p) => p.textContent ?? '').find((text) => text.startsWith('Reference: '))
    return line === undefined ? '?' : line.slice('Reference: '.length)
  })
const slotNotice = (): HTMLElement | null => document.querySelector<HTMLElement>('.update-notice-slot > .banner')
/** Once the tab's import state has read. */
async function tabSettled(): Promise<void> {
  await screen.findByRole('heading', { name: 'Install an update' })
  await act(async () => {})
}
const SETTINGS = 'Settings > Updates'

describe('Settings → Updates — one notice at a time, by rank (T7.9 part C; places.json)', () => {
  interface PlacesGolden {
    mayShow: { rows: Array<{ place: string; shows: string[]; never: string[] }> }
    cases: Array<{
      id: string
      standing: NoticeStanding
      shows: Record<string, string | null>
      afterTheOutcomeIsClosed?: Record<string, string | null>
      afterUpdatedIsClosed?: Record<string, string | null>
    }>
  }
  const PLACES = goldenOf<PlacesGolden>('notices', 'places.json')
  const row = PLACES.mayShow.rows.find((r) => r.place === 'Settings > Updates, the notice slot')!
  // Code 29's claim and a ✕ that closes a notice for the run live as long as their modules: each row of this block
  // stands on its own versions and its own claim.
  afterEach(() => takeUnheldOutcome())

  it.each(row.shows)('mayShow, the slot shows %s, standing alone', async (item) => {
    const [standing, code] = MAY_SHOW_STANDING[item]!
    renderTab(standingStatus(standing))
    await tabSettled()
    expect(slotCodes()).toEqual([code])
  })

  it.each(row.never)('mayShow, the slot never shows %s (it stands with the import)', async (item) => {
    const [standing] = MAY_SHOW_STANDING[item]!
    renderTab(standingStatus(standing))
    await tabSettled()
    expect(slotCodes()).toEqual([])
  })

  it.each(PLACES.cases.filter((c) => SETTINGS in c.shows).map((c) => [c.id, c] as const))('%s', async (_id, golden) => {
    vi.resetModules()
    const { SettingsScreen: FreshSettings } = await import('../../src/renderer/screens/SettingsScreen')
    const user = userEvent.setup()
    stubApi({
      ...afterUpdateQuiet(),
      updatesStatus: vi.fn(async () => standingStatus(golden.standing)),
      updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
    })
    render(<FreshSettings tab="updates" />)
    await tabSettled()
    expect(slotCodes()).toEqual(golden.shows[SETTINGS] === null ? [] : [golden.shows[SETTINGS]])
    const after = golden.afterTheOutcomeIsClosed ?? golden.afterUpdatedIsClosed
    if (after === undefined || !(SETTINGS in after)) return
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    expect(slotCodes()).toEqual(after[SETTINGS] === null ? [] : [after[SETTINGS]])
  })

  it('the slot reports `shown` once for the notice it shows, and `closed` for an outcome’s ✕; the reminder behind it is reported shown', async () => {
    vi.resetModules()
    const { SettingsScreen: FreshSettings } = await import('../../src/renderer/screens/SettingsScreen')
    const user = userEvent.setup()
    const notice = vi.fn<PreloadApi['updatesNotice']>(() => new Promise(() => {}))
    stubApi({ ...afterUpdateQuiet(), updatesStatus: vi.fn(async () => standingStatus({ outcome: 'UPD-FALLBACK', reminder: 'UPD-AGE-REMINDER' })), updatesNotice: notice })
    render(<FreshSettings tab="updates" />)
    await tabSettled()
    await waitFor(() => expect(notice.mock.calls).toEqual([[{ event: 'shown', code: 'UPD-FALLBACK' }]]))
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    await waitFor(() =>
      expect(notice.mock.calls.slice(1)).toEqual([[{ event: 'closed', code: 'UPD-FALLBACK' }], [{ event: 'shown', code: 'UPD-AGE-REMINDER' }]])
    )
  })
})

describe('Settings → Updates — the outcome notices’ buttons (T7.9 part C; codes.json `buttons`)', () => {
  afterEach(() => takeUnheldOutcome())

  it('UPD-FALLBACK: “Try again” starts the import here, as the import button does; the run shows in the import place', async () => {
    const answer = deferred<ImportFileAnswer>()
    const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => answer.promise)
    const user = renderTab(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK', '0.2.7') }) }), {
      updatesImportFile: importFile
    })
    await tabSettled()
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Try again' }))
    expect(importFile).toHaveBeenCalledTimes(1)
    expect(importButton()).toHaveAttribute('aria-disabled', 'true')
    // A second press while the call goes starts nothing.
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Try again' }))
    expect(importFile).toHaveBeenCalledTimes(1)
    answer.resolve({ kind: 'cancelled' })
    await waitFor(() => expect(importButton()).not.toHaveAttribute('aria-disabled'))
  })

  // T7.9 part C fix round 1 (disposition U-1; lens A F3 and its PROBE-A W3; lens B B-2 state 3): "Try again" starts an
  // import only where the import button stands and takes a press (`importOffered`). With a line in the button's place it
  // starts nothing (the line says why) and carries the button's held marks.
  it.each<[string, Parameters<typeof preparedDrive>[0]]>([
    ['the policy line UPD-POLICY-MANAGED', { policy: { install: 'managed', maxVersion: null, file: 'read' } }],
    ['the drive check’s text', { sweeping: true }]
  ])('UPD-FALLBACK: with %s in the import button’s place, “Try again” is held and starts nothing', async (_title, over) => {
    const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => new Promise<ImportFileAnswer>(() => {}))
    const user = renderTab(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK', '0.2.3'), ...over }) }), {
      updatesImportFile: importFile
    })
    await tabSettled()
    expect(screen.queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
    const tryAgain = within(slotNotice()!).getByRole('button', { name: 'Try again' })
    expect(tryAgain).toHaveAttribute('aria-disabled', 'true')
    expect(tryAgain).toHaveClass('update-held')
    await user.click(tryAgain)
    await act(async () => {})
    expect(importFile).not.toHaveBeenCalled()
  })

  // Lens B T-7 (B-2 state 4): the slot's guard under the old-file question. A second "Try again" while the import's call
  // goes is stopped by the call itself (`begin()`), so the row above does not hold the guard; under the question no call
  // goes, and only the guard keeps the question (its token) from being dropped by a new file window.
  it('UPD-FALLBACK under the old-file question: “Try again” is held, starts nothing, and the question stays', async () => {
    const importFile = vi.fn<PreloadApi['updatesImportFile']>().mockResolvedValueOnce(OLD_FILE_QUESTION).mockImplementation(() => new Promise<ImportFileAnswer>(() => {}))
    const user = renderTab(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK', '0.2.4') }) }), {
      updatesImportFile: importFile
    })
    await tabSettled()
    await user.click(importButton())
    expect(await screen.findByText(OLD_FILE_QUESTION_TEXT)).toBeVisible()
    const tryAgain = within(slotNotice()!).getByRole('button', { name: 'Try again' })
    expect(tryAgain).toHaveAttribute('aria-disabled', 'true')
    await user.click(tryAgain)
    await act(async () => {})
    expect(importFile).toHaveBeenCalledTimes(1)
    expect(screen.getByText(OLD_FILE_QUESTION_TEXT)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Use this file anyway' })).toBeEnabled()
  })

  // codes.json `buttons`, UPD-HELPER-BLOCKED `where`: beside a prepared update's card (Settings → Updates) it does not
  // stand: the offer stands in the card.
  it('UPD-HELPER-BLOCKED with `retry`: no “Try again on this computer” here; the card’s “Restart and update” stands', async () => {
    renderTab(updatesStatus({ drive: readyDrive('0.2.0', { outcome: outcomeOf('UPD-HELPER-BLOCKED', '0.2.0', true) }) }))
    await tabSettled()
    expect(slotCodes()).toEqual(['UPD-HELPER-BLOCKED'])
    expect(screen.queryByRole('button', { name: 'Try again on this computer' })).not.toBeInTheDocument()
    expect(within(await findCard()).getByRole('button', { name: RESTART })).toBeVisible()
  })
})

describe('Settings → Updates — “Continue the update” beside the line UPD-IN-PROGRESS (T7.9 part C; offers.json)', () => {
  afterEach(() => takeUnheldOutcome())

  const IN_PROGRESS = updatesStatus({ drive: preparedDrive({ inProgress: true, offer: { kind: 'continue', version: null, mode: 'forward', to: null } }) })
  const CONTINUE = 'Continue the update'

  it('of-import-in-progress: an import refused UPD-IN-PROGRESS: the line UPD-IN-PROGRESS with the golden’s one button; no second frame', async () => {
    interface OffersGolden {
      importWhileInProgress: { cases: Array<{ id: string; expect: { code: string; window: { code: string; buttons: MessageKey[] } } }> }
      places: { rows: Array<{ place: string; continue: string; inTheNoticeSlot: boolean }> }
    }
    const golden = goldenOf<OffersGolden>('offers', 'offers.json').importWhileInProgress.cases.find((c) => c.id === 'of-import-in-progress')!
    let current = CALM
    const user = renderTab(() => current, {
      updatesImportFile: vi.fn(async (): Promise<ImportFileAnswer> => {
        current = IN_PROGRESS
        return { kind: 'refused', refusal: { code: 'UPD-IN-PROGRESS', params: {} } }
      })
    })
    await user.click(await screen.findByRole('button', { name: IMPORT }))
    const section = installSection()
    const line = await within(section).findByText(`Reference: ${golden.expect.window.code}`)
    const frame = line.closest('.banner') as HTMLElement
    expect(within(section).getAllByText(`Reference: ${golden.expect.window.code}`)).toHaveLength(1)
    expect(within(frame).getAllByRole('button').filter((b) => b.closest('details') === null && b.getAttribute('aria-label') === null).map((b) => b.textContent)).toEqual(
      golden.expect.window.buttons.map((key) => t('en', key))
    )
    expect(slotCodes()).toEqual([])
  })

  it('a press sends `continue`; the button is marked disabled while the call goes, with the focus', async () => {
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => new Promise<HandoffAnswer>(() => {}))
    const user = renderTab(IN_PROGRESS, { updatesHandoff: handoff })
    await tabSettled()
    const button = await within(installSection()).findByRole('button', { name: CONTINUE })
    await user.click(button)
    expect(handoff.mock.calls).toEqual([[{ action: 'continue' }]])
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(document.activeElement).toBe(button)
  })

  it('a `confirm` opens the restart dialog whose confirm repeats “Continue the update”, and sends the token', async () => {
    const handoff = vi
      .fn<PreloadApi['updatesHandoff']>()
      .mockResolvedValueOnce({ kind: 'confirm', token: 'token-9', version: null, mac: false })
      .mockReturnValueOnce(new Promise<HandoffAnswer>(() => {}))
    const user = renderTab(IN_PROGRESS, { updatesHandoff: handoff })
    await tabSettled()
    await user.click(await within(installSection()).findByRole('button', { name: CONTINUE }))
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual([NOT_NOW, CONTINUE])
    await user.click(within(dialog).getByRole('button', { name: CONTINUE }))
    expect(handoff.mock.calls[1]).toEqual([{ action: 'confirm', confirmToken: 'token-9' }])
  })

  // F6's rule (T7.1 part C fix round 1) for `continue` (blast-radius D41): a late `confirm` of "Continue the update"
  // names no version, and is compared with the `continue` offer: it opens the dialog while main still offers `continue`.
  it.each<[string, UpdatesStatus, boolean]>([
    ['main still offers `continue`: the dialog opens once at the next import place', IN_PROGRESS, true],
    ['the offer is gone: dropped, no dialog', updatesStatus({ drive: preparedDrive() }), false]
  ])('a late `confirm` of “Continue the update”, %s', async (_title, after, opens) => {
    const main = { status: IN_PROGRESS, reads: 0 }
    const answer = deferred<HandoffAnswer>()
    const read = (): UpdatesStatus => {
      main.reads += 1
      return main.status
    }
    const user = renderTab(read, { updatesHandoff: vi.fn(() => answer.promise) })
    await tabSettled()
    await user.click(await within(installSection()).findByRole('button', { name: CONTINUE }))
    main.status = updatesStatus({ drive: IN_PROGRESS.drive, handoff: { state: 'checking', done: 0, total: 0 } })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300))
    })
    cleanup()
    main.status = after
    const before = main.reads
    answer.resolve({ kind: 'confirm', token: 'token-9', version: null, mac: false })
    await waitFor(() => expect(main.reads).toBeGreaterThan(before))
    await act(async () => {})

    const redeem = vi.fn(async (): Promise<HandoffAnswer> => ({ kind: 'aborted' }))
    renderTab(read, { updatesHandoff: redeem })
    // The dialog, when it opens, hides the page behind it: wait for the tab's own import place to have read first.
    await waitFor(() => expect(document.querySelector('.update-import-place')).not.toBeNull())
    await act(async () => {})
    if (!opens) {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(redeem).not.toHaveBeenCalled()
      return
    }
    const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
    expect(within(dialog).getByRole('button', { name: CONTINUE })).toBeVisible()
  })
})

// S-9 (the update walk's K2; the owner's ruling 2026-12-13, "Show Continue there"; record §5.7 "Where the offers show",
// §8's policy section: once `updates/applying/` exists the policy no longer stops it): while main offers `continue`,
// "Continue the update" stands beside whatever line stands in the import button's place, also a line the import's order
// puts before UPD-IN-PROGRESS, and that line still shows. Main's `continue` call reads no key and no policy (record §5.4
// "Order before the lock"), so the button stands beside those lines; main offers no `continue` while UPD-NOT-A-DRIVE or
// the `not-real` UPD-CANT-WRITE-DRIVE stands.
describe('Settings → Updates — “Continue the update” beside a line before UPD-IN-PROGRESS (S-9, the update walk’s K2)', () => {
  afterEach(() => takeUnheldOutcome())

  const CONTINUE = 'Continue the update'
  const MANAGED = { install: 'managed', maxVersion: null, file: 'read' } as const
  const INVALID = { install: 'invalid', maxVersion: null, file: 'read' } as const
  const CONTINUE_OFFER = { kind: 'continue', version: null, mode: 'forward', to: null } as const

  it.each<[string, UpdatesStatus, string]>([
    [
      'allow_user_install false: the policy line UPD-POLICY-MANAGED',
      updatesStatus({ drive: preparedDrive({ policy: MANAGED, inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-POLICY-MANAGED'
    ],
    [
      'an invalid updates value: the policy line UPD-POLICY-INVALID',
      updatesStatus({ drive: preparedDrive({ policy: INVALID, inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-POLICY-INVALID'
    ],
    [
      'a build without keys: UPD-NOT-AVAILABLE',
      updatesStatus({ available: false, drive: preparedDrive({ inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-NOT-AVAILABLE'
    ]
  ])('%s, `applying/` there and `continue` offered: the line with the one “Continue the update” beside it; a press sends `continue`', async (_title, status, code) => {
    const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => new Promise<HandoffAnswer>(() => {}))
    const user = renderTab(status, { updatesHandoff: handoff })
    await tabSettled()
    const section = installSection()
    expect(within(section).getAllByText(/^Reference: /).map((line) => line.textContent)).toEqual([`Reference: ${code}`])
    const line = within(section).getByText(`Reference: ${code}`).closest('.banner') as HTMLElement
    const button = within(line).getByRole('button', { name: CONTINUE })
    expect(screen.getAllByRole('button', { name: CONTINUE })).toEqual([button])
    expect(slotCodes()).toEqual([])
    await user.click(button)
    expect(handoff.mock.calls).toEqual([[{ action: 'continue' }]])
  })

  it('allow_user_install false, `applying/` there, main offers no `continue` (its cap reached): the policy line alone, no button', async () => {
    renderTab(updatesStatus({ drive: preparedDrive({ policy: MANAGED, inProgress: true, offer: null }) }))
    await tabSettled()
    expect(within(installSection()).getByText('Reference: UPD-POLICY-MANAGED')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: CONTINUE })).not.toBeInTheDocument()
  })

  // S-9's follow-up (owner 2026-12-13; record §5.7 "Where the offers show"): beside a line other than UPD-IN-PROGRESS,
  // whose own help names the button, the button would read as a contradiction of its line, so one approved sentence
  // stands in the line's frame before it, with no live role. Beside UPD-IN-PROGRESS, and where no button stands, none.
  const STILL_FINISH = 'An update was already started on this drive. You can still finish it.'
  it.each<[string, UpdatesStatus, string, boolean, boolean]>([
    [
      'beside UPD-POLICY-MANAGED: shown',
      updatesStatus({ drive: preparedDrive({ policy: MANAGED, inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-POLICY-MANAGED',
      true,
      true
    ],
    [
      'beside UPD-POLICY-INVALID: shown',
      updatesStatus({ drive: preparedDrive({ policy: INVALID, inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-POLICY-INVALID',
      true,
      true
    ],
    [
      'beside UPD-NOT-AVAILABLE (no keys): shown',
      updatesStatus({ available: false, drive: preparedDrive({ inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-NOT-AVAILABLE',
      true,
      true
    ],
    [
      'beside UPD-IN-PROGRESS, whose help names the button: absent',
      updatesStatus({ drive: preparedDrive({ inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-IN-PROGRESS',
      true,
      false
    ],
    [
      'beside UPD-POLICY-MANAGED with no `continue` offered (no button): absent',
      updatesStatus({ drive: preparedDrive({ policy: MANAGED, inProgress: true, offer: null }) }),
      'UPD-POLICY-MANAGED',
      false,
      false
    ]
  ])('the sentence before “Continue the update” (S-9’s follow-up), %s', async (_title, status, code, withButton, shown) => {
    renderTab(status)
    await tabSettled()
    const line = within(installSection()).getByText(`Reference: ${code}`).closest('.banner') as HTMLElement
    const button = within(line).queryByRole('button', { name: CONTINUE })
    expect(button !== null).toBe(withButton)
    if (!shown) {
      expect(screen.queryByText(STILL_FINISH)).not.toBeInTheDocument()
      return
    }
    const sentence = within(line).getByText(STILL_FINISH)
    expect(screen.getAllByText(STILL_FINISH)).toEqual([sentence])
    expect(sentence.compareDocumentPosition(button!) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(sentence.closest('[role="status"], [role="alert"], [role="log"], [aria-live]')).toBeNull()
  })

  // T7.8 A8 (owner 2026-12-14 "Reuse Continue's help"; record §5.7 "Where the offers show"): in that frame, "What you can
  // do" holds Continue's help, not the line's own, which tells the person to ask their administrator or to get another
  // copy while the button beside it finishes the update. Where no button stands, the line keeps its own help.
  it.each<[string, UpdatesStatus, string, MessageKey, MessageKey]>([
    [
      'beside UPD-POLICY-MANAGED',
      updatesStatus({ drive: preparedDrive({ policy: MANAGED, inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-POLICY-MANAGED',
      'updates.offer.continue.help',
      'updates.policy.managed.help'
    ],
    [
      'beside UPD-POLICY-INVALID',
      updatesStatus({ drive: preparedDrive({ policy: INVALID, inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-POLICY-INVALID',
      'updates.offer.continue.help',
      'updates.policy.invalid.help'
    ],
    [
      'beside UPD-NOT-AVAILABLE (no keys)',
      updatesStatus({ available: false, drive: preparedDrive({ inProgress: true, offer: CONTINUE_OFFER }) }),
      'UPD-NOT-AVAILABLE',
      'updates.offer.continue.help',
      'updates.import.notAvailable.help'
    ],
    [
      'UPD-POLICY-MANAGED with no `continue` offered (no button): its own help',
      updatesStatus({ drive: preparedDrive({ policy: MANAGED, inProgress: true, offer: null }) }),
      'UPD-POLICY-MANAGED',
      'updates.policy.managed.help',
      'updates.offer.continue.help'
    ]
  ])('“What you can do” in the line’s frame (T7.8 A8), %s', async (_title, status, code, shownKey, absentKey) => {
    renderTab(status)
    await tabSettled()
    const line = within(installSection()).getByText(`Reference: ${code}`).closest('.banner') as HTMLElement
    const help = within(line).getByText(en(shownKey))
    expect(partOf(help).querySelector('summary')?.textContent).toBe('What you can do')
    expect(within(line).queryByText(en(absentKey))).not.toBeInTheDocument()
    expect(within(line).getByText(`Reference: ${code}`)).toBeInTheDocument()
  })

  // Owner 2026-12-29 (record §5.7 "The start file on Linux"): Continue's help names the start file, the line's own not.
  it.each<[string, UpdatesStatus, MessageKey, boolean]>([
    [
      'Continue’s help in the line’s frame: the paragraph under it',
      updatesStatus({ drive: preparedDrive({ policy: MANAGED, inProgress: true, offer: CONTINUE_OFFER }) }),
      'updates.offer.continue.help',
      true
    ],
    [
      'no `continue` offered, the line’s own help: none',
      updatesStatus({ drive: preparedDrive({ policy: MANAGED, inProgress: true, offer: null }) }),
      'updates.policy.managed.help',
      false
    ]
  ])('on Linux, beside UPD-POLICY-MANAGED, %s', async (_title, status, helpKey, shown) => {
    renderTab(status, { platform: 'linux' })
    await tabSettled()
    const line = within(installSection()).getByText('Reference: UPD-POLICY-MANAGED').closest('.banner') as HTMLElement
    expect(Array.from(partOf(within(line).getByText(en(helpKey))).querySelectorAll('p'), (p) => p.textContent)).toEqual([
      en(helpKey),
      ...(shown ? [en('updates.notice.linuxStartFile')] : []),
      en('updates.notice.moreHelp', { releasesAddress: RELEASES_ADDRESS })
    ])
  })
})

describe('Settings → Updates — “Last update attempt” (T7.9 part C; codes.json `lastAttempt`)', () => {
  interface LastAttemptGolden {
    lastAttempt: { label: MessageKey; none: MessageKey; unknown: { key: MessageKey }; byCode: Record<string, MessageKey> }
  }
  const LAST = goldenOf<LastAttemptGolden>('notices', 'codes.json').lastAttempt
  /** The line under the card "This version": its label and its text. */
  const lastLine = (): { label: string; text: string; el: HTMLElement } => {
    const el = document.querySelector<HTMLElement>('.update-last-attempt')!
    return { label: el.querySelector('dt')?.textContent ?? '', text: el.querySelector('dd')?.textContent ?? '', el }
  }

  it.each([
    ...Object.entries(LAST.byCode).map(([code, key]) => [code, { code, version: '0.2.0', mode: 'forward', to: null }, t('en', key, { version: '0.2.0' })] as const),
    ['a code this version does not know', { code: 'a-later-code', version: '0.2.0', mode: 'forward', to: null }, t('en', LAST.unknown.key, { version: '0.2.0', code: 'a-later-code' })] as const,
    ['none', null, t('en', LAST.none)] as const
  ])('%s: the line’s text, under the card “This version”; no live role, no copy button', async (_title, lastAttempt, text) => {
    renderTab(updatesStatus({ drive: preparedDrive({ lastAttempt }) }))
    await tabSettled()
    const line = lastLine()
    expect(line.label).toBe(t('en', LAST.label))
    expect(line.text).toBe(text)
    const card = screen.getByRole('heading', { name: 'This version' }).closest('section') as HTMLElement
    expect(card.compareDocumentPosition(line.el) & FOLLOWS).toBeTruthy()
    expect(line.el.closest('section')).toBeNull()
    // No live role on the line itself or inside it.
    expect([line.el.getAttribute('role'), line.el.getAttribute('aria-live')]).toEqual([null, null])
    expect(liveRolesIn(line.el)).toEqual([])
    expect(within(line.el).queryByRole('button')).not.toBeInTheDocument()
  })

  it('the line stays when the outcome notice is closed', async () => {
    const user = renderTab(updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-BLOCKED', '0.2.8'), lastAttempt: { code: 'blocked', version: '0.2.8', mode: 'forward', to: null } }) }))
    await tabSettled()
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    expect(lastLine().text).toBe('A computer’s security settings stopped version 0.2.8 from starting.')
  })
})

describe('Settings → Updates — Home’s “Try again” request (T7.9 part C; rulings Q13)', () => {
  it('a pending request starts the import once the tab has read, and is taken once', async () => {
    const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => new Promise<ImportFileAnswer>(() => {}))
    stubApi({ ...afterUpdateQuiet(), updatesStatus: vi.fn(async () => CALM), updatesImportFile: importFile })
    let pending = true
    const take = vi.fn(() => {
      const was = pending
      pending = false
      return was
    })
    const request = { get pending() { return pending }, take }
    const { rerender } = render(
      <UpdatesImportRequestContext.Provider value={request}>
        <SettingsScreen tab="updates" />
      </UpdatesImportRequestContext.Provider>
    )
    await waitFor(() => expect(importFile).toHaveBeenCalledTimes(1))
    rerender(
      <UpdatesImportRequestContext.Provider value={{ ...request, pending: true }}>
        <SettingsScreen tab="updates" />
      </UpdatesImportRequestContext.Provider>
    )
    await act(async () => {})
    expect(take).toHaveBeenCalledTimes(1)
    expect(importFile).toHaveBeenCalledTimes(1)
  })

  it('no request: the tab starts nothing', async () => {
    stubApi({ ...afterUpdateQuiet(), updatesStatus: vi.fn(async () => CALM) })
    render(<SettingsScreen tab="updates" />)
    await tabSettled()
    await act(async () => {})
    // The tab stubs no import channel: a call would fail the row (tests/setup.ts, #832).
  })

  // T7.9 part C fix round 1 (disposition U-1; lens B T-6; verify-1's R2): the tab takes the request once its first status
  // read has answered (not at its mount), and drops it when the import is not offered then: a hold the status carries
  // (a run main reports), or the drive check's text in the button's place. It does not wait for the check to end:
  // nothing starts unasked.
  it.each<[string, UpdatesStatus, UpdatesStatus]>([
    ['main reports a run', COPYING, COPYING],
    ['the drive check runs (and then ends)', updatesStatus({ drive: preparedDrive({ sweeping: true }) }), CALM]
  ])('a pending request while %s: taken once the tab has read, and dropped', async (_title, first, later) => {
    const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => new Promise<ImportFileAnswer>(() => {}))
    const firstRead = deferred<UpdatesStatus>()
    let current = first
    const reads = vi.fn<() => Promise<UpdatesStatus>>().mockReturnValueOnce(firstRead.promise).mockImplementation(async () => current)
    stubApi({ ...afterUpdateQuiet(), updatesStatus: reads, updatesImportFile: importFile })
    let pending = true
    const take = vi.fn(() => {
      const was = pending
      pending = false
      return was
    })
    const request = { get pending() { return pending }, take }
    render(
      <UpdatesImportRequestContext.Provider value={request}>
        <SettingsScreen tab="updates" />
      </UpdatesImportRequestContext.Provider>
    )
    await act(async () => {})
    // The first read has not answered: the request waits for it.
    expect(reads).toHaveBeenCalledTimes(1)
    expect(take).not.toHaveBeenCalled()
    firstRead.resolve(first)
    await tabSettled()
    await waitFor(() => expect(take).toHaveBeenCalledTimes(1))
    current = later
    const before = reads.mock.calls.length
    await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(before))
    await act(async () => {})
    expect(take).toHaveBeenCalledTimes(1)
    expect(importFile).not.toHaveBeenCalled()
  })

  // T7.8 A3 (record §3.7 "Where the focus goes"): the request arrives with the focus where a press of the import button
  // leaves it, on that button, before the file window opens, so a window closed with no file leaves the person on it.
  // Where a line stands in the button's place, the place takes it. _Was:_ the focus stayed on the page.
  it.each<[string, UpdatesStatus, boolean]>([
    ['the import offered', CALM, true],
    ['a line in the button’s place (allow_user_install false)', updatesStatus({ drive: preparedDrive({ policy: { install: 'managed', maxVersion: null, file: 'read' } }) }), false]
  ])('a pending request, %s: the import button, or its place, has the focus before the file window opens (T7.8 A3)', async (_title, status, opens) => {
    const answer = deferred<ImportFileAnswer>()
    const focusedAtCall: Array<Element | null> = []
    const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => {
      focusedAtCall.push(document.activeElement)
      return answer.promise
    })
    stubApi({ ...afterUpdateQuiet(), updatesStatus: vi.fn(async () => status), updatesImportFile: importFile })
    let pending = true
    const take = vi.fn(() => {
      const was = pending
      pending = false
      return was
    })
    render(
      <UpdatesImportRequestContext.Provider value={{ get pending() { return pending }, take }}>
        <SettingsScreen tab="updates" />
      </UpdatesImportRequestContext.Provider>
    )
    await tabSettled()
    await waitFor(() => expect(take).toHaveBeenCalledTimes(1))
    if (!opens) {
      await act(async () => {})
      expect(importFile).not.toHaveBeenCalled()
      expect(screen.queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
      expect(document.activeElement).toBe(installSection().querySelector('.update-import-place'))
      return
    }
    await waitFor(() => expect(importFile).toHaveBeenCalledTimes(1))
    const button = importButton()
    expect(focusedAtCall).toEqual([button])
    answer.resolve({ kind: 'closed' })
    await act(async () => {})
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
    expect(document.activeElement).toBe(button)
  })
})

describe('Settings → Updates — “Updated to version” (T7.5a part B; confirm/cases.json `window`)', () => {
  interface ConfirmGolden {
    cases: Array<{ id: string; expect?: { status?: { updated?: { version: string } | null }; window?: { code: string } | null } }>
  }
  const CASES = goldenOf<ConfirmGolden>('confirm', 'cases.json').cases.filter((c) => c.expect !== undefined && 'window' in c.expect)

  it.each(CASES.map((c) => [c.id, c] as const))('%s: the slot as the case’s `window` says', async (_id, golden) => {
    vi.resetModules()
    const { SettingsScreen: FreshSettings } = await import('../../src/renderer/screens/SettingsScreen')
    const updated = golden.expect!.status?.updated ?? null
    stubApi({
      ...afterUpdateQuiet(),
      updatesStatus: vi.fn(async () => updatesStatus({ drive: preparedDrive({ updated: updated === null ? null : { version: updated.version, summary: null } }) })),
      updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
    })
    render(<FreshSettings tab="updates" />)
    await tabSettled()
    expect(slotCodes()).toEqual(golden.expect!.window === null ? [] : [golden.expect!.window!.code])
  })

  // T7.8 A10 (record §5.7 "`UPD-UPDATED`"): the notice's "About this update" is an h2 here as on Home, a level under
  // the screen's h1 "Settings", beside the tab's own h2 sections; _was:_ an h3 with no h2 above it in the slot.
  it('with a summary: “About this update” is an h2 under the screen’s h1 (T7.8 A10)', async () => {
    renderTab(updatesStatus({ drive: preparedDrive({ updated: { version: '0.2.0', summary: { en: 'What is new.' } } }) }))
    await tabSettled()
    expect(slotCodes()).toEqual(['UPD-UPDATED'])
    const title = within(slotNotice()!).getByRole('heading', { name: 'About this update' })
    expect(title.tagName).toBe('H2')
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Settings'])
  })
})

// T7.9 part C (older-than-drive.json `otd-later-unlocked-workspace`; record §5.7 "The older-than-drive notice"): a "yes"
// found later in a run, the workspace unlocked, shows in the tab's slot in the offer rank, its heading takes the focus, and
// "Quit HilbertRaum" asks main for its normal quit, never the page's own close. The workspace stays as it is: the tab
// locks nothing (the golden's `workspaceStays`).
describe('Settings → Updates — the older-than-drive notice in an unlocked workspace (T7.9 part C)', () => {
  interface OlderGolden {
    laterInARun: { cases: Array<{ id: string; host?: { workspace: string }; expect: { workspaceStays?: string; window?: { places?: string[]; slot?: string; code: string } } }> }
  }
  const CASE = goldenOf<OlderGolden>('offers', 'older-than-drive.json').laterInARun.cases.find((c) => c.id === 'otd-later-unlocked-workspace')!

  it('otd-later-unlocked-workspace: the slot shows it, its heading takes the focus; “Quit HilbertRaum” calls main’s quit, never window.close()', async () => {
    expect(CASE.host?.workspace).toBe('unlocked')
    expect(CASE.expect.workspaceStays).toBe('unlocked')
    expect(CASE.expect.window?.places).toContain(SETTINGS)
    const quitApp = vi.fn<PreloadApi['quitApp']>(async () => undefined)
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    const user = renderTab(standingStatus({ olderThanDrive: 'UPD-OLDER-THAN-DRIVE' }), { quitApp })
    await tabSettled()
    expect(slotCodes()).toEqual([CASE.expect.window!.code])
    const heading = within(slotNotice()!).getByRole('heading', { name: 'This drive has a newer version of HilbertRaum' })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Quit HilbertRaum' }))
    expect(quitApp).toHaveBeenCalledTimes(1)
    expect(quitApp.mock.calls[0]).toEqual([])
    expect(close).not.toHaveBeenCalled()
    close.mockRestore()
  })
})

// App-update T8.3 (docs/app-updates.md §6.9 "The re-verification (2a)": the notice slot of Home and of Settings → Updates
// only, "ranked inside the outcome rank right after the sweep's UPD-FILE-DAMAGED-ON-DRIVE"; §5.7 "One notice at a time"
// (P8); notices/codes-p8.json `appDamaged`, `ranks`): UPD-APP-DAMAGED in Settings → Updates, and its rank. Each row is a
// new start of the renderer: a ✕ that closed a notice for the run lives as long as its module.
describe('Settings → Updates — UPD-APP-DAMAGED and its rank (T8.3; codes-p8.json `appDamaged`, `ranks`)', () => {
  interface P8Golden {
    appDamaged: { places: string[] }
    ranks: { failure: string[]; outcomeInThisOrder: string[][] }
  }
  const P8 = goldenOf<P8Golden>('notices', 'codes-p8.json')
  afterEach(() => takeUnheldOutcome())

  async function freshTab(standing: NoticeStanding): Promise<{ user: UserEvent; notice: ReturnType<typeof vi.fn<PreloadApi['updatesNotice']>> }> {
    vi.resetModules()
    const { SettingsScreen: FreshSettings } = await import('../../src/renderer/screens/SettingsScreen')
    const user = userEvent.setup()
    const notice = vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
    stubApi({ ...afterUpdateQuiet(), updatesStatus: vi.fn(async () => standingStatus(standing)), updatesNotice: notice })
    render(<FreshSettings tab="updates" />)
    await tabSettled()
    return { user, notice }
  }

  it('stands in the slot, naming the damaged system; `shown` once, its ✕ reports `closed`', async () => {
    expect(P8.appDamaged.places).toContain(SETTINGS)
    const { user, notice } = await freshTab({ appDamaged: ['linux'] })
    expect(slotCodes()).toEqual(['UPD-APP-DAMAGED'])
    expect(within(slotNotice()!).getByText('HilbertRaum for Linux on this drive is damaged or incomplete.')).toBeVisible()
    await waitFor(() => expect(notice.mock.calls).toEqual([[{ event: 'shown', code: 'UPD-APP-DAMAGED' }]]))
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    expect(slotCodes()).toEqual([])
    await waitFor(() => expect(notice.mock.calls.slice(1)).toEqual([[{ event: 'closed', code: 'UPD-APP-DAMAGED' }]]))
  })

  it('the golden\u{2019}s rank: a failure, then the sweep\u{2019}s notice, then UPD-APP-DAMAGED, then UPD-UPDATED and the outcomes', () => {
    expect(P8.ranks.failure).toContain('UPD-HELPER-BLOCKED')
    expect(P8.ranks.outcomeInThisOrder.slice(0, 3).map((rank) => rank[0])).toEqual([
      'UPD-FILE-DAMAGED-ON-DRIVE',
      'UPD-APP-DAMAGED',
      'UPD-UPDATED (Settings > Updates only)'
    ])
    expect(P8.ranks.outcomeInThisOrder[3]).toContain('UPD-FALLBACK')
  })

  it.each<[string, NoticeStanding, string, string]>([
    ['a failure outcome stands before it', { appDamaged: ['win32'], outcome: 'UPD-HELPER-BLOCKED' }, 'UPD-HELPER-BLOCKED', 'UPD-APP-DAMAGED'],
    ['the sweep\u{2019}s notice stands before it', { appDamaged: ['win32'], sweep: 'UPD-FILE-DAMAGED-ON-DRIVE' }, 'UPD-FILE-DAMAGED-ON-DRIVE', 'UPD-APP-DAMAGED'],
    ['it stands before UPD-UPDATED', { appDamaged: ['win32'], updated: 'UPD-UPDATED' }, 'UPD-APP-DAMAGED', 'UPD-UPDATED'],
    ['it stands before an outcome of last-result.txt', { appDamaged: ['win32'], outcome: 'UPD-FALLBACK' }, 'UPD-APP-DAMAGED', 'UPD-FALLBACK']
  ])('rank: %s; its ✕ shows the next', async (_title, standing, first, next) => {
    const { user } = await freshTab(standing)
    expect(slotCodes()).toEqual([first])
    await user.click(within(slotNotice()!).getByRole('button', { name: 'Dismiss' }))
    expect(slotCodes()).toEqual([next])
  })
})

// #1092 item 2: a hint that only stood near its button was never said with it, so a screen reader said "Cancel" and not
// what it cancels. Each button is described by the text beside it (`aria-describedby`), as the offers' buttons are.
describe('Settings → Updates — each button is described by the text beside it (#1092)', () => {
  const QUESTION = { updatesImportFile: vi.fn(async () => OLD_FILE_QUESTION) }
  const CONTINUE_STANDS = { inProgress: true, offer: { kind: 'continue', version: null, mode: 'forward', to: null } } as const
  it.each<[button: string, described: string, status: UpdatesStatus, over?: Partial<PreloadApi>]>([
    [IMPORT, HINT, CALM],
    [
      'Don’t install this update',
      'This removes the prepared update from this drive. Your update file isn’t changed.',
      updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) })
    ],
    ['Use this file anyway', OLD_FILE_QUESTION_TEXT, CALM, QUESTION],
    ['Cancel', OLD_FILE_QUESTION_TEXT, CALM, QUESTION],
    ['Hide for 6 months', AGE_TEXT, updatesStatus({ buildDate: '2026-01-15T08:00:00Z', drive: preparedDrive() })],
    [
      'Try again',
      'Version 0.2.7 of HilbertRaum didn’t start properly, so HilbertRaum is back on version 0.0.0-test. Your workspace is unchanged.',
      updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK', '0.2.7') }) })
    ],
    [
      'Continue the update',
      'An update of this drive was started and isn’t finished yet. It has to be finished first.',
      updatesStatus({ drive: preparedDrive(CONTINUE_STANDS) })
    ],
    // Beside a line that says updates can't be installed here: by the sentence that says this one still can.
    [
      'Continue the update',
      'An update was already started on this drive. You can still finish it.',
      updatesStatus({ drive: preparedDrive({ ...CONTINUE_STANDS, policy: { install: 'managed', maxVersion: null, file: 'read' } }) })
    ]
  ])('“%s”: %s', async (button, described, status, over) => {
    const user = renderTab(status, over)
    if (over === QUESTION) await user.click(await screen.findByRole('button', { name: IMPORT }))
    expect(await screen.findByRole('button', { name: button })).toHaveAccessibleDescription(described)
  })
})
