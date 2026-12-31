// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, type Mock } from 'vitest'
import { useState } from 'react'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkspaceGate } from '../../src/renderer/screens/WorkspaceGate'
import type { PlaceQuestion, SetUpDriveResult, WorkspaceStateInfo } from '../../src/shared/types'
import { LOCKED_ENCRYPTED_WORKSPACE, gateReadStubs } from '../helpers/app-shell'
import { deferred } from '../helpers/deferred'
import { renderInLanguage } from '../helpers/render-language'
import { assertNoUnexpectedApiCalls, stubApi } from '../helpers/renderer'

// #1146: the question at the first start, as the gate shows it. The two mistakes it must not invite: an answer given by
// accident (Enter on arrival, a second press) and a description read as the other answer's. And every end of a press must
// be on the screen: set up, refused with a reason, or something else in the folder now. When main asks, and what the drive
// answer does: place-question.test.ts, prepare-drive-here.test.ts.

const ASK: Extract<PlaceQuestion, { kind: 'ask' }> = {
  kind: 'ask',
  folder: 'E:\\',
  system: 'Windows',
  holdsWorkspace: false,
  drive: { offered: true }
}
const at = (placeQuestion?: PlaceQuestion): WorkspaceStateInfo => ({
  state: 'uninitialized',
  mode: null,
  plaintextAllowed: false,
  encryptionRequired: true,
  ...(placeQuestion === undefined ? {} : { placeQuestion })
})

const TITLE = 'Where should HilbertRaum keep your data?'
const DRIVE = 'Next to the app, on this drive'
const COMPUTER = 'In my user account on this computer'

/** The gate as the app holds it: a state main answers takes the place of the one before. */
function Gate({ start }: { start: WorkspaceStateInfo }): JSX.Element {
  const [state, setState] = useState(start)
  return <WorkspaceGate state={state} onUnlocked={vi.fn()} onStateChange={setState} />
}

/** Shows the question; the drive answer gets `answers` in turn. */
function show(question: PlaceQuestion, ...answers: Array<SetUpDriveResult | Promise<SetUpDriveResult>>): { setUpDrive: Mock; copy: Mock } {
  const setUpDrive = vi.fn(async () => {
    if (answers.length === 0) throw new Error('No handler registered')
    return answers.shift()!
  })
  const copy = vi.fn(async () => true)
  stubApi({ ...gateReadStubs(), setUpDrive, copyToClipboard: copy })
  render(<Gate start={at(question)} />)
  return { setUpDrive, copy }
}

const heading = (): HTMLElement => screen.getByRole('heading', { level: 1, name: TITLE })
const button = (name: string): HTMLElement => screen.getByRole('button', { name })

// #832: a window.api call no row stubbed fails that row (cleanup first, so one failure cannot cascade).
afterEach(() => {
  try {
    cleanup()
  } finally {
    assertNoUnexpectedApiCalls()
  }
})

describe('the question where to keep the data (#1146)', () => {
  it('stands in place of the welcome step, each answer with a description of its own, and Enter on arrival gives none', async () => {
    const { setUpDrive } = show(ASK)
    await waitFor(() => expect(document.activeElement).toBe(heading()))
    await userEvent.setup().keyboard('{Enter}')
    expect(setUpDrive).not.toHaveBeenCalled()
    expect(heading()).toBeInTheDocument()
    expect(screen.queryByText(/welcome/i)).not.toBeInTheDocument()

    // Who hears only the buttons hears with each that the choice stays.
    expect(button(DRIVE)).toHaveAccessibleDescription(/^In E:\\\. HilbertRaum creates .* other Windows computers\. You can’t switch later/)
    expect(button(COMPUTER)).toHaveAccessibleDescription(/^The drive then holds only the app\. .* You can’t switch later/)
    // Neither is suggested by its look.
    expect(document.querySelectorAll('.btn.primary')).toHaveLength(0)
  })

  it('the computer answer goes on to the password without a call, and Back leads to the question again', async () => {
    const user = userEvent.setup()
    const { setUpDrive } = show(ASK)
    await user.click(button(COMPUTER))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText('Password')))
    await user.click(button('Back'))
    await waitFor(() => expect(document.activeElement).toBe(heading()))
    expect(setUpDrive).not.toHaveBeenCalled()
  })

  it('the drive answer: one call however often it is pressed, then “quit and start again” with one button', async () => {
    const user = userEvent.setup()
    const answer = deferred<SetUpDriveResult>()
    const { setUpDrive } = show(ASK, answer.promise)
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    try {
      await user.click(button(DRIVE))
      await user.click(button(DRIVE))
      expect(setUpDrive).toHaveBeenCalledTimes(1)
      expect(setUpDrive).toHaveBeenCalledWith()
      expect(screen.getByRole('status')).toHaveTextContent('Setting up the drive…')
      expect(button(COMPUTER)).toBeDisabled()
      expect(document.activeElement).toBe(button(DRIVE))

      const region = screen.getByRole('status')
      answer.resolve({ ok: true, state: at({ kind: 'done' }) })
      await waitFor(() => expect(region).toHaveTextContent('The drive is set up. Quit HilbertRaum and start it again the same way.'))
      expect(region).toBeInTheDocument() // the region that was there: a new one would not be announced (#436)
      expect(document.activeElement).toBe(heading())
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Quit HilbertRaum'])
      await user.keyboard('{Enter}')
      expect(close).not.toHaveBeenCalled()
      await user.click(button('Quit HilbertRaum'))
      expect(close).toHaveBeenCalledTimes(1)
    } finally {
      close.mockRestore()
    }
  })

  it.each<['not_writable' | 'other', RegExp]>([
    ['not_writable', /^HilbertRaum can’t write to E:\\, so it can’t keep your data there\./],
    ['other', /^The drive could not be set up\. Try again, or choose this computer\.$/]
  ])('a failed drive answer (%s) is said, both answers stay open, and its details can be copied', async (reason, text) => {
    const user = userEvent.setup()
    const details = 'HilbertRaum 0.2.0: the drive could not be set up\nstep: probe\ncode: EIO'
    const { copy } = show(ASK, { ok: false, reason, details }, { ok: true, state: at({ kind: 'done' }) })
    await user.click(button(DRIVE))
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(document.activeElement).toBe(button(DRIVE))
    expect(button(COMPUTER)).toBeEnabled()
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('')

    await user.click(button('Copy details for support'))
    expect(copy).toHaveBeenCalledWith(details)
    expect(await screen.findByText('Copied to clipboard')).toBeInTheDocument()

    await user.click(button(DRIVE))
    expect(await screen.findByText(/^The drive is set up\./)).toBeInTheDocument()
    expect(screen.queryByText(text)).not.toBeInTheDocument()
  })

  it('a call main never answered reads as failed, with nothing to copy', async () => {
    show(ASK)
    await userEvent.setup().click(button(DRIVE))
    expect(await screen.findByText(/^The drive could not be set up\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy details for support' })).not.toBeInTheDocument()
  })

  it('a workspace that is already in the folder is named before the choice', () => {
    show({ ...ASK, holdsWorkspace: true })
    expect(button(DRIVE)).toHaveAccessibleDescription(/This folder already holds a HilbertRaum workspace\./)
  })

  it('a drive answer that can’t be given has a sentence in its place, and the computer answer stays', () => {
    show({ ...ASK, drive: { offered: false, because: 'folder', appFileName: 'HilbertRaum-0.2.0-portable.exe' } })
    expect(screen.getByText(/into a new, empty folder on the drive, under the name HilbertRaum-0\.2\.0-portable\.exe, and start it there\.$/)).toBeInTheDocument()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([COMPUTER])
  })

  it('too little free space is told in the language’s own figures', () => {
    stubApi(gateReadStubs())
    const space: PlaceQuestion = { ...ASK, drive: { offered: false, because: 'space', freeBytes: 1_460_000_000, neededBytes: 2_000_000_000 } }
    renderInLanguage(<Gate start={at(space)} />, 'de')
    expect(screen.getByText(/1,5\sGB sind frei, HilbertRaum braucht mindestens 2,0\sGB\.$/)).toBeInTheDocument()
  })

  describe('something else is in the folder by the time of the press', () => {
    it('the card says what is in the way now', async () => {
      const off: PlaceQuestion = { ...ASK, drive: { offered: false, because: 'folder', appFileName: 'HilbertRaum-0.2.0-portable.exe' } }
      show(ASK, { ok: false, reason: 'changed', state: at(off) })
      await userEvent.setup().click(button(DRIVE))
      expect(await screen.findByText(/^To keep your data on this drive, put the app file into a new, empty folder/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: DRIVE })).not.toBeInTheDocument()
    })

    it('a workspace on the computer after all: the unlock screen', async () => {
      show(ASK, { ok: false, reason: 'changed', state: LOCKED_ENCRYPTED_WORKSPACE })
      await userEvent.setup().click(button(DRIVE))
      expect(await screen.findByRole('button', { name: 'Unlock' })).toBeInTheDocument()
    })

    // The question itself can be gone (a synced folder now, no answer in time): the welcome step would mean the computer.
    it.each<[string, PlaceQuestion | undefined]>([
      ['nothing is asked any more', undefined],
      ['the same question again', ASK]
    ])('with no reason to show (%s) the press failed, and the card stays', async (_name, question) => {
      show(ASK, { ok: false, reason: 'changed', state: at(question) })
      await userEvent.setup().click(button(DRIVE))
      expect(await screen.findByText(/^The drive could not be set up\./)).toBeInTheDocument()
      expect(button(DRIVE)).toBeEnabled()
    })
  })
})
