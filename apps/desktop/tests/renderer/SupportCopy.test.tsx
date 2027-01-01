// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PreloadApi } from '../../src/preload'
import { SettingsScreen } from '../../src/renderer/screens/SettingsScreen'
import { WorkspaceGate } from '../../src/renderer/screens/WorkspaceGate'
import { SupportCopy, __resetSupportCopyForTests } from '../../src/renderer/screens/updates/SupportCopy'
import type { SupportDetailsAnswer } from '../../src/shared/updates/import-types'
import { LOCKED_ENCRYPTED_WORKSPACE } from '../helpers/app-shell'
import { deferred } from '../helpers/deferred'
import { renderHome, stubHomeApi } from '../helpers/home-screen'
import { stubApi } from '../helpers/renderer'
import { preparedDrive, updatesStatus } from '../helpers/status'
import { copyCallWaited } from '../helpers/support-copy'

// "Copy update details for support" (app-update T6.10a; W-16, F-14; docs/app-updates.md §3.5 `updates:supportDetails`
// and "A second `importFile` while one runs", §3.7, §8.3; sheet R7, Q7, Q9, Q15): the copy steps of the start-failure
// card's "Copy details for support" (empty the line, call, write with `copyToClipboard`, two frames, then "Copied" or
// "Could not copy"), the live region mounted with the button, the contact line on a Kit, and the pending call of this
// window, which outlives the screen that made it. The texts are the approved deck's (T6.13), written out here; the
// block is a stand-in: the renderer copies main's text as it is and reads nothing in it.

/** Noon UTC on 8 December 2026: the same local date wherever CI runs (UTC-11 to UTC+11). */
const NOW = '2026-12-08T12:00:00Z'
/** A build day 10 whole months before NOW: the age reminder (code 30) shows on Home and in Settings → Updates. */
const BUILD_DATE = '2026-01-15T08:00:00Z'

const COPY = 'Copy update details for support'
const CONTACT = 'Paste them into a message to support: support@hilbertraum.ai'
const COPIED = 'Copied to clipboard'
const COPY_FAILED = 'Could not copy to the clipboard'
const IMPORT = 'Install update from a file…'
const SWEEPING =
  'HilbertRaum is checking the update files on this drive. Until that is finished, an update can’t be installed or removed.'
const BLOCK = 'HilbertRaum support details\nReference: UPD-NOT-GENUINE\nApp version: 0.0.0-test\n'
const DETAILS: SupportDetailsAnswer = { kind: 'details', text: BLOCK }
const NOT_A_DRIVE_TEXT =
  'This copy of HilbertRaum isn’t running from a drive that was set up for HilbertRaum, so it can’t install update files.'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
})

afterEach(() => {
  cleanup()
  __resetSupportCopyForTests()
  vi.useRealTimers()
  window.localStorage.clear()
})

// T8.8a fix round 1, K1 (a recorded setup change): a row that renders a place that reads the update status (Settings →
// Updates, the unlock gate) stubs `onAfterUpdateChanged`, which that read listens on; the stub never fires it.

/** The bridge for the button alone: the channel's answer and the clipboard's. */
function stubCopy(
  answer: () => Promise<unknown>,
  write: (text: string) => Promise<boolean> = async () => true
): { details: ReturnType<typeof vi.fn>; copyToClipboard: ReturnType<typeof vi.fn> } {
  const details = vi.fn(answer)
  const copyToClipboard = vi.fn(write)
  stubApi({
    updatesSupportDetails: details as unknown as PreloadApi['updatesSupportDetails'],
    copyToClipboard
  })
  return { details, copyToClipboard }
}

/** Past the two animation frames a result waits before its line shows it. */
const nextFrames = (): Promise<void> =>
  act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done))
  })

describe('SupportCopy — the copy steps (sheet R7; record §3.5 `updates:supportDetails`, "The clipboard")', () => {
  // Only `{ kind: 'details', text: <string> }` whose write answers true is a copy; a rejection, a null, any other answer
  // and a write that answers false (or rejects) all say the copy failed, and only a block is ever written.
  it.each<[string, () => Promise<unknown>, (text: string) => Promise<boolean>, string, boolean]>([
    ['the copy lands', async () => DETAILS, async () => true, COPIED, true],
    ['the clipboard refuses the write (false)', async () => DETAILS, async () => false, COPY_FAILED, true],
    [
      'the clipboard write rejects',
      async () => DETAILS,
      async () => {
        throw new Error('clipboard gone')
      },
      COPY_FAILED,
      true
    ],
    [
      'the call rejects (a missing handler)',
      async () => {
        throw new Error("No handler registered for 'updates:supportDetails'")
      },
      async () => true,
      COPY_FAILED,
      false
    ],
    ['the call answers null (the preview build’s default)', async () => null, async () => true, COPY_FAILED, false],
    ['the call answers another kind', async () => ({ kind: 'busy', text: BLOCK }), async () => true, COPY_FAILED, false],
    ['the answer’s text is no string', async () => ({ kind: 'details', text: 42 }), async () => true, COPY_FAILED, false],
    ['the call answers a bare string', async () => BLOCK, async () => true, COPY_FAILED, false]
  ])('%s', async (_title, answer, write, said, written) => {
    const user = userEvent.setup()
    const { details, copyToClipboard } = stubCopy(answer, write)
    render(<SupportCopy reference="UPD-NOT-GENUINE" kit={false} />)
    await user.click(screen.getByRole('button', { name: COPY }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(said))
    expect(details.mock.calls).toEqual([[{ reference: 'UPD-NOT-GENUINE' }]])
    if (written) expect(copyToClipboard.mock.calls).toEqual([[BLOCK]])
    else expect(copyToClipboard).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('No handler registered')
  })

  // The feet of Settings → Updates and of the gate's sheet pass no reference: the call carries no argument at all.
  it('with no reference the call carries no argument', async () => {
    const user = userEvent.setup()
    const { details } = stubCopy(async () => DETAILS)
    render(<SupportCopy reference={null} kit={false} />)
    await user.click(screen.getByRole('button', { name: COPY }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(COPIED))
    expect(details.mock.calls).toEqual([[]])
  })

  // C8: the channel reads the drive; a mount reads nothing (every <App /> suite would meet an unmocked call otherwise).
  it('a mount calls nothing: the channel is called on a press only', async () => {
    const { details, copyToClipboard } = stubCopy(async () => DETAILS)
    render(<SupportCopy reference="UPD-AGE-REMINDER" kit />)
    await act(async () => {})
    expect(details).not.toHaveBeenCalled()
    expect(copyToClipboard).not.toHaveBeenCalled()
  })

  // Q9 and #1024 CR-5: the region is there, empty, before its first text, so the text arrives as a change inside a region
  // that was already mounted; each press empties it first, so the same text said again is heard again.
  it('the live region is mounted with the button, empty; a second press empties it before it speaks again', async () => {
    const user = userEvent.setup()
    let held = deferred<SupportDetailsAnswer>()
    stubCopy(() => held.promise)
    render(<SupportCopy reference={null} kit={false} />)
    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()

    await user.click(screen.getByRole('button', { name: COPY }))
    held.resolve(DETAILS)
    await waitFor(() => expect(region).toHaveTextContent(COPIED))

    held = deferred<SupportDetailsAnswer>()
    await user.click(screen.getByRole('button', { name: COPY }))
    expect(region).toBeEmptyDOMElement()
    held.resolve(DETAILS)
    await waitFor(() => expect(region).toHaveTextContent(COPIED))
    expect(screen.getByRole('status')).toBe(region)
  })

  // Q9 (#436, M-U1): a live region nested in another is silenced, so the line is never put inside one. T6.9b F1b (F1a's
  // STOP 3; ruling G2; record §3.7 "The notices that carry 'Copy details for support'"): no update place puts the button
  // inside a live region any more (a failure banner's notice stands in the banner's box, after its alert region), so
  // the line is a status region of its own in every place that shows the button. (Was: "inside a failure banner its
  // line has no role and no aria-live; the banner holds the result", through an `inBanner` prop no screen sets since F1a.)
  it.each<[string, () => Promise<void>]>([
    [
      'Settings → Updates (a line in the import button’s place, and the foot)',
      async () => {
        stubApi({
          updatesStatus: vi.fn(async () =>
            updatesStatus({ drive: preparedDrive({ policy: { install: 'managed', maxVersion: null, file: 'read' } }) })
          ),
          onAfterUpdateChanged: vi.fn(() => () => {})
        })
        render(<SettingsScreen tab="updates" />)
        await screen.findByText('Updates for this drive are managed by your organization.')
      }
    ],
    [
      'Home (a reminder)',
      async () => {
        stubHomeApi({ updatesStatus: vi.fn(async () => updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive() })) })
        renderHome()
        await screen.findByRole('button', { name: COPY })
      }
    ],
    [
      'the unlock card’s failure banner, and its sheet',
      async () => {
        const user = userEvent.setup()
        stubApi({
          updatesStatus: vi.fn(async () => updatesStatus()),
          onAfterUpdateChanged: vi.fn(() => () => {}),
          unlockWorkspace: vi.fn(async () => ({ ok: false as const, reason: 'workspace_newer' as const, message: 'main’s text' }))
        })
        render(<WorkspaceGate state={{ ...LOCKED_ENCRYPTED_WORKSPACE, appVersion: '9.8.7' }} onUnlocked={vi.fn()} />)
        await user.type(screen.getByPlaceholderText('Password'), 'nope')
        await user.click(screen.getByRole('button', { name: /^unlock$/i }))
        await screen.findAllByText(NOT_A_DRIVE_TEXT)
        await user.click(screen.getByRole('button', { name: 'Updates and help…' }))
        await screen.findByRole('dialog', { name: 'Updates and help' })
      }
    ],
    [
      'the start-failure card’s banner',
      async () => {
        stubApi({ updatesStatus: vi.fn(async () => updatesStatus()), onAfterUpdateChanged: vi.fn(() => () => {}) })
        render(
          <WorkspaceGate
            state={{ state: 'start_failed', mode: null, plaintextAllowed: false, encryptionRequired: true, startFailure: { cause: 'other', code: null } }}
            onUnlocked={vi.fn()}
          />
        )
        await screen.findByText(NOT_A_DRIVE_TEXT)
      }
    ]
  ])('%s: the line beside each copy button is a status region of its own, inside no other live region', async (_place, reach) => {
    await reach()
    const buttons = screen.getAllByRole('button', { name: COPY, hidden: true })
    expect(buttons.length).toBeGreaterThan(0)
    for (const button of buttons) {
      const line = button.parentElement?.querySelector('span.hint') ?? null
      expect(line).toHaveAttribute('role', 'status')
      expect(line?.parentElement?.closest('[role="alert"], [role="status"], [aria-live]') ?? null).toBeNull()
    }
  })

  // Record §8.3, the owner's answer F: the contact line stands beside the button on a Kit only, and the button is described
  // by it (#1092 item 2), never by the paragraph that says what the details hold: too long for each time it has the focus.
  it.each([
    ['on a Kit', true],
    ['elsewhere', false]
  ])('the support contact line: %s', (_where, kit) => {
    stubCopy(async () => DETAILS)
    render(
      <SupportCopy reference={null} kit={kit}>
        <p>What the details hold.</p>
      </SupportCopy>
    )
    expect(screen.queryByText(CONTACT) !== null).toBe(kit)
    expect(screen.getByRole('button', { name: COPY })).toHaveAccessibleDescription(kit ? CONTACT : '')
  })
})

describe('SupportCopy — the pending call of this window (record §3.5 `busy` row; sheet Q7)', () => {
  it('while the call has not answered, every copy button is disabled, and a press on another starts nothing', async () => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const { details, copyToClipboard } = stubCopy(() => held.promise)
    render(
      <>
        <SupportCopy reference="UPD-OLD-FILE" kit={false} />
        <SupportCopy reference={null} kit={false} />
      </>
    )
    const [first, second] = screen.getAllByRole('button', { name: COPY })
    await user.click(first!)
    // T6.9b F1a (ruling G3): the pressed button is marked disabled (it keeps the focus); every other one is disabled.
    expect(first).toHaveAttribute('aria-disabled', 'true')
    expect(second).toBeDisabled()
    await user.click(second!)
    expect(details).toHaveBeenCalledTimes(1)

    held.resolve(DETAILS)
    await waitFor(() => expect(first).not.toHaveAttribute('aria-disabled'))
    expect(second).toBeEnabled()
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledTimes(1))
  })

  // T6.9b F1b (lens 2 m-5; record §3.5's `busy` row: the pending state is "raised when a call starts and lowered when it
  // answers, whatever it answers"): a call that rejects (the failure state's missing handler) lowers it too, or one
  // rejection would leave every copy, import and discard control of the window disabled until the app starts again.
  it('a call that rejects lowers the pending state: the pressed button takes a press again, and every control is enabled', async () => {
    const user = userEvent.setup()
    const details = vi.fn(async () => {
      throw new Error("No handler registered for 'updates:supportDetails'")
    })
    stubApi({
      updatesStatus: vi.fn(async () => updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive({ staged: { version: '0.4.0' } }) })),
      updatesSupportDetails: details as unknown as PreloadApi['updatesSupportDetails'],
      copyToClipboard: vi.fn(async () => true),
      // App-update T7.9 part C (record §5.7 "When a shown notice is logged"): the slot reports the reminder it shows.
      updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
      onAfterUpdateChanged: vi.fn(() => () => {})
    })
    render(<SettingsScreen tab="updates" />)
    const importButton = await screen.findByRole('button', { name: IMPORT })
    const foot = screen.getAllByRole('button', { name: COPY }).at(-1)!
    await user.click(foot)
    await waitFor(() => expect(within(foot.parentElement!).getByRole('status')).toHaveTextContent(COPY_FAILED))

    const controls = [importButton, screen.getByRole('button', { name: 'Don’t install this update' }), ...screen.getAllByRole('button', { name: COPY })]
    expect(controls).toHaveLength(4) // the import, the discard, the reminder's copy button and the foot's
    for (const control of controls) {
      expect(control).toBeEnabled()
      expect(control).not.toHaveAttribute('aria-disabled')
    }
    await user.click(foot)
    await waitFor(() => expect(details).toHaveBeenCalledTimes(2))
  })

  // T6.9b F1a (ruling G3; T6.8's A2: Chromium drops the focus of a button that becomes `disabled`, so after every copy
  // the focus fell to the page): the pressed button is marked disabled instead, keeps the focus through the call and
  // after it, and a second press on it, by click or by key, starts nothing.
  it('the pressed button keeps the focus, marked disabled, and a press on it while the call goes starts nothing', async () => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const { details, copyToClipboard } = stubCopy(() => held.promise)
    render(<SupportCopy reference="UPD-OLD-FILE" kit={false} />)
    const button = screen.getByRole('button', { name: COPY })
    await user.click(button)
    expect(document.activeElement).toBe(button)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    await user.click(button)
    await user.keyboard('{Enter}')
    expect(details).toHaveBeenCalledTimes(1)

    held.resolve(DETAILS)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(COPIED))
    expect(button).not.toHaveAttribute('aria-disabled')
    expect(document.activeElement).toBe(button)
    expect(copyToClipboard).toHaveBeenCalledTimes(1)
  })

  // The store is the window's, not the screen's: a button mounted while a call of this window is pending is disabled
  // from its first render, and enabled once that call answers.
  it('the pending state survives an unmount: a button mounted meanwhile is disabled from its first render', async () => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const { copyToClipboard } = stubCopy(() => held.promise)
    const { unmount } = render(<SupportCopy reference="UPD-NOT-GENUINE" kit={false} />)
    await user.click(screen.getByRole('button', { name: COPY }))
    unmount()

    render(<SupportCopy reference={null} kit={false} />)
    const later = screen.getByRole('button', { name: COPY })
    expect(later).toBeDisabled()

    held.resolve(DETAILS)
    await waitFor(() => expect(later).toBeEnabled())
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith(BLOCK))
    // The answer's line belongs to the message of the press, whose button is gone; this button is another one's (#1093).
    await nextFrames()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  // #1093 item 3: a call goes on when its screen leaves, and the clipboard is written all the same. Someone who is back at
  // the same button by then sees it come free, so its line says what happened; the clipboard's own answer comes late too
  // (Electron answers it with a promise since 44). A result nobody was there for is never said later: by then the
  // clipboard can hold something else.
  it.each([
    ['the copy lands', true, COPIED],
    ['the clipboard refuses it', false, COPY_FAILED]
  ])('back at the same button before the answer: its line says it (%s)', async (_title, lands, said) => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const written = deferred<boolean>()
    const { copyToClipboard } = stubCopy(() => held.promise, () => written.promise)
    const { unmount } = render(<SupportCopy reference={null} kit={false} />)
    await user.click(screen.getByRole('button', { name: COPY }))
    unmount()

    render(<SupportCopy reference={null} kit={false} />)
    held.resolve(DETAILS)
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    written.resolve(lands)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(said))
  })

  it('back at the same button after the answer: nothing is said, and a new press is', async () => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const written = deferred<boolean>()
    const { copyToClipboard } = stubCopy(() => held.promise, () => written.promise)
    const { unmount } = render(<SupportCopy reference={null} kit={false} />)
    await user.click(screen.getByRole('button', { name: COPY }))
    unmount()
    held.resolve(DETAILS)
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledTimes(1))
    await act(async () => written.resolve(true))

    render(<SupportCopy reference={null} kit={false} />)
    await nextFrames()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    await user.click(screen.getByRole('button', { name: COPY }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(COPIED))
  })

  // #1093 item 3, two buttons of one message: the line in the import button's place stands in the unlock card's failure
  // banner and in the sheet over it, each with its copy button in "Details for support". The result goes to the one the
  // user can see: the banner's stands first in the page, but behind the sheet, where nothing is seen or said.
  it.each([
    ['its details opened again', true],
    ['its details left closed', false]
  ])('pressed in the unlock screen’s sheet, the sheet closed and opened again before the answer, %s', async (_title, opened) => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const copyToClipboard = vi.fn(async () => true)
    stubApi({
      updatesStatus: vi.fn(async () => updatesStatus()),
      unlockWorkspace: vi.fn(async () => ({ ok: false as const, reason: 'workspace_newer' as const, message: 'main' })),
      updatesSupportDetails: vi.fn(() => held.promise),
      copyToClipboard,
      onAfterUpdateChanged: vi.fn(() => () => {})
    })
    render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
    await user.type(screen.getByPlaceholderText('Password'), 'nope')
    await user.click(screen.getByRole('button', { name: /^unlock$/i }))
    const behind = (await screen.findByText(NOT_A_DRIVE_TEXT)).closest('.banner') as HTMLElement
    const openSheet = async (): Promise<HTMLElement> => {
      await user.click(screen.getByRole('button', { name: 'Updates and help…' }))
      const sheet = await screen.findByRole('dialog', { name: 'Updates and help' })
      return (await within(sheet).findByText(NOT_A_DRIVE_TEXT)).closest('.banner') as HTMLElement
    }
    const line = (notice: HTMLElement): Element => notice.querySelector('.tech-details .actions [role="status"]')!

    await user.click(within(await openSheet()).getByText('Details for support'))
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: COPY })[0]!)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const again = await openSheet()
    if (opened) await user.click(within(again).getByText('Details for support'))
    held.resolve(DETAILS)
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledTimes(1))
    await nextFrames()
    expect(line(again).textContent).toBe(opened ? COPIED : '')
    expect(line(behind).textContent).toBe('')
  })

  // Q7's two moves: Home → Settings (a lock or the nav unmounts Home), and the gate → Home (the unlock unmounts the gate).
  it('Home → Settings: Settings’ import button is disabled from its first render, with the checking text beside it', async () => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const details = vi.fn(() => held.promise)
    stubHomeApi({
      updatesStatus: vi.fn(async () => updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive() })),
      updatesSupportDetails: details,
      copyToClipboard: vi.fn(async () => true)
    })
    renderHome()
    await user.click(await screen.findByRole('button', { name: COPY }))
    expect(details).toHaveBeenCalledWith({ reference: 'UPD-AGE-REMINDER' })
    await copyCallWaited()
    cleanup()

    render(<SettingsScreen tab="updates" />)
    const button = await screen.findByRole('button', { name: IMPORT })
    expect(button).toBeDisabled()
    expect(screen.getAllByText(SWEEPING)).toHaveLength(1)

    held.resolve(DETAILS)
    await waitFor(() => expect(button).toBeEnabled())
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
  })

  it('the gate → Home: Home’s lone copy button is disabled, with no checking text anywhere', async () => {
    const user = userEvent.setup()
    const held = deferred<SupportDetailsAnswer>()
    const details = vi.fn(() => held.promise)
    const status = updatesStatus({ buildDate: BUILD_DATE, drive: preparedDrive() })
    stubHomeApi({ updatesStatus: vi.fn(async () => status), updatesSupportDetails: details, copyToClipboard: vi.fn(async () => true) })
    render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Updates and help…' }))
    const sheet = await screen.findByRole('dialog', { name: 'Updates and help' })
    await within(sheet).findByRole('button', { name: IMPORT })
    await user.click(within(sheet).getByRole('button', { name: COPY }))
    expect(details.mock.calls).toEqual([[]])
    await copyCallWaited()
    cleanup()

    stubHomeApi({ updatesStatus: vi.fn(async () => status), copyToClipboard: vi.fn(async () => true) })
    renderHome()
    const lone = await screen.findByRole('button', { name: COPY })
    expect(lone).toBeDisabled()
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()

    held.resolve(DETAILS)
    await waitFor(() => expect(lone).toBeEnabled())
    expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
  })
})
