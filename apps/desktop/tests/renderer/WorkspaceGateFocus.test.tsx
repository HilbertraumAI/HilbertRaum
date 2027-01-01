// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, type Mock } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { WorkspaceGate } from '../../src/renderer/screens/WorkspaceGate'
import type { WorkspaceStateInfo, WorkspaceActionResult, ModelInfo } from '../../src/shared/types'
import { t } from '../../src/shared/i18n'
import { LOCKED_ENCRYPTED_WORKSPACE, UNLOCKED_ENCRYPTED_WORKSPACE, gateReadStubs } from '../helpers/app-shell'
import { assertNoUnexpectedApiCalls, errorRegion, stubApi } from '../helpers/renderer'

// F20 (audit full-audit-2026-06-29 postmerge): the CREATE flow swaps the whole card per
// `phase` (welcome → password → finishing → starter). A keyboard / screen-reader user who
// advances a step must land ON the new step's primary control, not have focus reset to
// <body> (WCAG 2.4.3 Focus Order / 3.2.2). The welcome CTA keeps its mount-time autoFocus;
// every later transition is driven by a `useEffect(..., [phase])`. The most security-
// sensitive transition is welcome → password (the password-creation field); the `finishing`
// step had NO focus target at all before the fix.

const UNINITIALIZED: WorkspaceStateInfo = {
  state: 'uninitialized',
  mode: null,
  plaintextAllowed: false,
  encryptionRequired: true
}

const okCreate = (): Mock =>
  vi.fn(async (): Promise<WorkspaceActionResult> => ({ ok: true, state: UNLOCKED_ENCRYPTED_WORKSPACE }))

/** Advance create: welcome → password → submit a valid password (lands on finishing). */
async function submitValidPassword(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: /get started/i }))
  await user.type(await screen.findByPlaceholderText('Password'), 'longenough')
  await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
  await user.click(screen.getByRole('button', { name: /create workspace/i }))
}

// #832: a window.api call no row stubbed fails that row (cleanup first, so one failure cannot cascade).
afterEach(() => {
  try {
    cleanup()
  } finally {
    assertNoUnexpectedApiCalls()
  }
})

describe('WorkspaceGate — F20 phase-change focus management (WCAG 2.4.3)', () => {
  it('moves focus to the password field on welcome → password', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /get started/i }))
    const pw = await screen.findByPlaceholderText('Password')
    await waitFor(() => expect(document.activeElement).toBe(pw))
  })

  it('moves focus to the Skip control on password → finishing (it had none before)', async () => {
    const user = userEvent.setup()
    // listModels parks → the gate stays on the 'finishing' step so focus is observable. After a successful create the
    // gate subscribes to first-run verify progress (the preload returns an unsubscribe), as in the next row.
    const listModels = vi.fn(() => new Promise<ModelInfo[]>(() => {}))
    stubApi({ ...gateReadStubs(), createWorkspace: okCreate(), listModels, onModelVerifyProgress: vi.fn(() => () => {}) })
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)

    await submitValidPassword(user)
    const skip = await screen.findByRole('button', { name: /skip/i })
    await waitFor(() => expect(document.activeElement).toBe(skip))
  })

  it('moves focus to the primary action on finishing → starter (no model installed)', async () => {
    const user = userEvent.setup()
    stubApi({
      ...gateReadStubs(),
      createWorkspace: okCreate(),
      listModels: vi.fn(async (): Promise<ModelInfo[]> => []),
      onModelVerifyProgress: vi.fn(() => () => {})
    })
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)

    await submitValidPassword(user)
    const choose = await screen.findByRole('button', { name: /choose your ai model/i })
    await waitFor(() => expect(document.activeElement).toBe(choose))
  })
})

// App-update T6.12 (orchestrator's ruling Q8): the macOS cache-copy notice's main button quits the app, so focus never
// lands on it by itself, and an Enter press closes nothing; "Use a workspace on this computer instead" hands the focus to
// the next card's own target. T6.9b F1a (lens 3 m7): the notice is the whole screen and no live region says it, so the
// card's heading takes the focus at mount (a heading, `tabIndex={-1}`: Enter on it does nothing) and a screen reader
// starts reading there. _Was:_ nothing took the focus at mount (the row asserted `<body>`).
describe('WorkspaceGate — the macOS cache-copy notice: its heading takes the focus, no button does (app-update T6.12)', () => {
  it('the heading takes the focus at mount, Enter quits nothing, and the unlock card’s field takes the focus after the choice', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    try {
      render(<WorkspaceGate state={{ ...LOCKED_ENCRYPTED_WORKSPACE, macCacheCopy: true }} onUnlocked={vi.fn()} />)
      const quit = screen.getByRole('button', { name: 'Quit HilbertRaum' })
      const heading = screen.getByRole('heading', { level: 1, name: 'Start HilbertRaum on the drive' })
      expect(heading).toHaveAttribute('tabindex', '-1')
      await waitFor(() => expect(document.activeElement).toBe(heading))
      await user.keyboard('{Enter}')
      expect(close).not.toHaveBeenCalled()
      expect(document.activeElement).not.toBe(quit)
      expect(document.activeElement).toBe(heading)

      await user.click(screen.getByRole('button', { name: 'Use a workspace on this computer instead' }))
      const pw = await screen.findByPlaceholderText('Password')
      await waitFor(() => expect(document.activeElement).toBe(pw))
      expect(close).not.toHaveBeenCalled()
    } finally {
      close.mockRestore()
    }
  })
})

// App-update T7.9 part B (record "The older-than-drive notice"; T6.12 ruling Q8): the macOS notice's twin. The notice's
// one button quits the app, so focus never lands on it by itself and an Enter press closes nothing; its heading takes the
// focus at mount (`tabIndex={-1}`), where a screen reader starts reading.
describe('WorkspaceGate — the older-than-drive notice: its heading takes the focus, no button does (app-update T7.9 part B)', () => {
  it('the heading takes the focus at mount, and Enter quits nothing', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    try {
      render(
        <WorkspaceGate
          state={{ ...LOCKED_ENCRYPTED_WORKSPACE, appVersion: '1.0.0', olderThanDrive: { version: '1.2.0' } }}
          onUnlocked={vi.fn()}
        />
      )
      const quit = screen.getByRole('button', { name: 'Quit HilbertRaum' })
      const heading = screen.getByRole('heading', { level: 1, name: 'This drive has a newer version of HilbertRaum' })
      expect(heading).toHaveAttribute('tabindex', '-1')
      await waitFor(() => expect(document.activeElement).toBe(heading))
      await user.keyboard('{Enter}')
      expect(close).not.toHaveBeenCalled()
      expect(document.activeElement).not.toBe(quit)
      expect(document.activeElement).toBe(heading)
    } finally {
      close.mockRestore()
    }
  })

  // Fix round 1 (B-6): the notice that comes in place of the unlock card after an unlock answered `older_than_drive`
  // (the gate reads main's state again and its parent hands it back) takes the focus the same way: the password field
  // held it when the unlock was sent, and the field is gone.
  it('after an unlock answered `older_than_drive`: the heading takes the focus, and Enter quits nothing', async () => {
    const user = userEvent.setup()
    const locked: WorkspaceStateInfo = { ...LOCKED_ENCRYPTED_WORKSPACE, appVersion: '1.0.0' }
    const getWorkspaceState = vi.fn(async (): Promise<WorkspaceStateInfo> => ({ ...locked, olderThanDrive: { version: '1.2.0' } }))
    const unlockWorkspace = vi.fn(
      async (): Promise<WorkspaceActionResult> => ({ ok: false, reason: 'older_than_drive', message: 'main’s text' } as WorkspaceActionResult)
    )
    stubApi({ ...gateReadStubs(), unlockWorkspace, getWorkspaceState })
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    function Parent(): JSX.Element {
      const [state, setState] = useState<WorkspaceStateInfo>(locked)
      return <WorkspaceGate state={state} onUnlocked={vi.fn()} onStateChange={setState} />
    }
    try {
      render(<Parent />)
      await user.type(screen.getByPlaceholderText('Password'), 'longenough')
      await user.keyboard('{Enter}')
      const heading = await screen.findByRole('heading', { level: 1, name: 'This drive has a newer version of HilbertRaum' })
      await waitFor(() => expect(document.activeElement).toBe(heading))
      await user.keyboard('{Enter}')
      expect(close).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(heading)
      expect(unlockWorkspace).toHaveBeenCalledTimes(1)
      expect(getWorkspaceState).toHaveBeenCalledTimes(1)
    } finally {
      close.mockRestore()
    }
  })
})

// SH-12 + SH-2 (frontend audit 2026-08-09, #145): a WRONG password empties the field and
// disables the submit button focus was sitting on — the retry path must steer focus back to
// the field, and the error must live in an ALWAYS-mounted assertive region so the FIRST failure
// is announced (a freshly inserted role="alert" element is missed by many screen readers).
// A failed CREATE is the same keyboard dead end on the password step (#860 R2).
describe('WorkspaceGate — failed unlock or create: focus + announcement (SH-2/SH-12)', () => {
  it.each([
    ['unlock', 'wrong_password', 'main.workspace.wrongPassword'],
    ['create', 'error', 'main.workspace.createFailed']
  ] as const)(
    're-focuses the password field after a failed %s (SH-12), the error in the always-mounted region (SH-2)',
    async (call, reason, shown) => {
      const user = userEvent.setup()
      const answer = vi.fn(async (): Promise<WorkspaceActionResult> => ({ ok: false, reason, message: 'It failed.' }))
      stubApi({ ...gateReadStubs(), ...(call === 'unlock' ? { unlockWorkspace: answer } : { createWorkspace: answer }) })
      render(<WorkspaceGate state={call === 'unlock' ? LOCKED_ENCRYPTED_WORKSPACE : UNINITIALIZED} onUnlocked={vi.fn()} />)
      if (call === 'create') await user.click(screen.getByRole('button', { name: /get started/i }))

      const pw = await screen.findByPlaceholderText('Password')
      // The region is there, empty, BEFORE any failure: that makes the first message a text swap inside a live
      // region (announced) instead of a freshly inserted, pre-filled alert (missed by many screen readers). It has no
      // role="alert" while it is empty: Chromium raises an alert event for every such element that comes into the page,
      // so each start and each lock raised one with no words (#1093).
      const region = errorRegion()
      expect(region).toBeEmptyDOMElement()
      expect(screen.queryByRole('alert')).toBeNull()
      if (call === 'unlock') {
        await user.type(pw, 'nope')
        await user.click(screen.getByRole('button', { name: /unlock/i }))
      } else {
        await user.type(pw, 'longenough')
        await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
        await user.click(screen.getByRole('button', { name: /create workspace/i }))
      }

      // The field emptied, the error shows in that same region, and focus is back ON the field for the retry
      // (pre-fix it stayed on the now-disabled submit button — a keyboard dead end).
      // The gate shows its own copy for the reason, not main's `message` (UI-languages owner call D-17 (a)).
      await screen.findByText(t('en', shown))
      expect(errorRegion()).toBe(region)
      expect(region).toHaveTextContent(t('en', shown))
      expect((pw as HTMLInputElement).value).toBe('')
      await waitFor(() => expect(document.activeElement).toBe(pw))
    }
  )

  // #1093, the other half: a region that comes into the page already holding its message raises no event without the role
  // (measured). On the gate only the create form can: refused, "Back", and forward again.
  it('a refusal that still stands when the create form comes back is an alert (#1093)', async () => {
    const user = userEvent.setup()
    stubApi({
      ...gateReadStubs(),
      createWorkspace: vi.fn(async (): Promise<WorkspaceActionResult> => ({ ok: false, reason: 'error', message: 'It failed.' }))
    })
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /get started/i }))
    await user.type(await screen.findByPlaceholderText('Password'), 'longenough')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
    await user.click(screen.getByRole('button', { name: /create workspace/i }))
    await screen.findByText(t('en', 'main.workspace.createFailed'))

    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('button', { name: /get started/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(t('en', 'main.workspace.createFailed'))
    expect(screen.getByRole('alert')).toBe(errorRegion())
  })
})
