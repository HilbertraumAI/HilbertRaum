// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi, afterEach, type Mock } from 'vitest'
import { useState } from 'react'
import { render, screen, cleanup, waitFor, act, getDefaultNormalizer, within, configure } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkspaceGate } from '../../src/renderer/screens/WorkspaceGate'
import { SettingsScreen } from '../../src/renderer/screens/SettingsScreen'
import { claimDamagedNotice } from '../../src/renderer/screens/updates/update-reminders'
import { __resetSupportCopyForTests } from '../../src/renderer/screens/updates/SupportCopy'
import { takeUnheldOutcome } from '../../src/renderer/screens/updates/staged-facts'
import { passwordStrength } from '../../src/renderer/components'
import { t, UI_LANGUAGE_CODES, type MessageKey, type UiLanguage } from '../../src/shared/i18n'
import { RELEASES_ADDRESS, UPDATE_ADDRESS } from '../../src/shared/update-address'
import type { HandoffAnswer, ImportFileAnswer, SupportDetailsAnswer, UpdatesStatus } from '../../src/shared/updates/import-types'
import {
  MIN_PASSWORD_LENGTH,
  type StartFailureCause,
  type WorkspaceStateInfo,
  type WorkspaceActionResult,
  type ModelInfo,
  type ModelVerifyProgress
} from '../../src/shared/types'
import { UNLOCK_FAILURE_KEYS } from '../../src/shared/workspace-failure-keys'
import { LOCKED_ENCRYPTED_WORKSPACE, UNLOCKED_ENCRYPTED_WORKSPACE, gateReadStubs } from '../helpers/app-shell'
import { deferred } from '../helpers/deferred'
import { catalogOf } from '../helpers/i18n-catalogs'
import { modelInfo } from '../helpers/model-fixtures'
import { renderInLanguage } from '../helpers/render-language'
import { assertNoUnexpectedApiCalls, errorRegion, stubApi } from '../helpers/renderer'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { MAY_SHOW_STANDING, preparedDrive, readyDrive, standingStatus, updatesStatus, type NoticeStanding } from '../helpers/status'
import { copyCallWaited } from '../helpers/support-copy'
import type { PreloadApi } from '../../src/preload'

// Renderer test (jsdom + RTL) for the pre-app gate. Phase 27 turned the CREATE path
// into the 3-step first run (welcome → password → optional starter step); this suite
// keeps everything the old one proved — the password floor + confirm match, create vs
// unlock, plaintext gating, the {ok:false} error mapping — and adds the step
// navigation, paste support (WCAG 3.3.8), the show-password toggle, the advisory
// strength meter, and the starter step's installed-model gate + landing targets.

const UNINITIALIZED: WorkspaceStateInfo = {
  state: 'uninitialized',
  mode: null,
  plaintextAllowed: false,
  encryptionRequired: true
}

/** The version main's state carries (app-update T2.6): any value but the package's own. */
const APP_VERSION = '9.8.7'

/** A minimal installed chat model for the starter-step gate. */
const chatModel = (state: ModelInfo['state']): ModelInfo => modelInfo({ id: 'qwen3-4b-instruct-q4', state, recommended: true })

const okCreate = (): Mock =>
  vi.fn(async (): Promise<WorkspaceActionResult> => ({ ok: true, state: UNLOCKED_ENCRYPTED_WORKSPACE }))

/** Stubs for a create that SUCCEEDS: the gate then subscribes to first-run verify progress (the preload returns an
 *  unsubscribe function) before it lists the models. */
function stubCreate(over: Partial<PreloadApi>): void {
  stubApi({ ...gateReadStubs(), onModelVerifyProgress: vi.fn(() => () => {}), ...over })
}

/** App-update T8.8a fix round 1, K1 (a recorded setup change): every place that reads the update status listens for
 *  main's `models:afterUpdateChanged`; a row that stubs the bridge itself adds this, which never fires it. */
const afterUpdateQuiet = (): Partial<PreloadApi> => ({ onAfterUpdateChanged: vi.fn(() => () => undefined) })

/** Walk from the welcome step to the password step. */
async function toPasswordStep(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: /get started/i }))
  await screen.findByRole('heading', { name: /create your password/i })
}

// App-update T6.9b F1a: each update place has a visually hidden polite region that repeats a line two animation frames
// after it shows (`StatusRegion.tsx`). The rows of this file find what is shown on screen, so text queries skip the
// region's copies (its lines are the children of a `.sr-only` element); the region's own rows read it directly. This
// file runs in a fork of its own (`isolate: true`), so the setting stays here.
configure({ defaultIgnore: 'script, style, .sr-only *' })

// #832: a window.api call no row stubbed fails that row (cleanup first, so one failure cannot cascade).
afterEach(() => {
  try {
    cleanup()
  } finally {
    assertNoUnexpectedApiCalls()
  }
})

describe('passwordStrength — advisory meter (hand-rolled, never a blocker)', () => {
  // Strength words are MessageKeys resolved at render (Phase 40); the English
  // catalog stays the assertion source of truth (D-L8).
  const label = (pw: string): string => {
    const key = passwordStrength(pw).labelKey
    return key == null ? '' : t('en', key)
  }
  it('scores by length with a variety bonus', () => {
    expect(passwordStrength('').score).toBe(0)
    expect(passwordStrength('').labelKey).toBeNull()
    expect(label('short')).toBe('Too short')
    expect(label('eightchr')).toBe('Weak') // ≥8 but short + one class
    expect(label('twelve chars')).toBe('Okay')
    expect(label('sixteen long pwd')).toBe('Strong')
    expect(label('C0rrect-horse-battery!')).toBe('Very strong')
  })

  // "Too short" must mean "under the floor main refuses", or the meter and the submit button
  // disagree the day the floor moves (a copy of the literal 8 did, until the UI languages wave's code review).
  it('calls a password too short exactly below the shared floor (MIN_PASSWORD_LENGTH)', () => {
    expect(label('a'.repeat(MIN_PASSWORD_LENGTH - 1))).toBe('Too short')
    expect(label('a'.repeat(MIN_PASSWORD_LENGTH))).not.toBe('Too short')
  })

  // The hint under a too-short password names the floor main enforces, in every catalog (#805 S4):
  // the catalog value carries `{min}` and no figure of its own, and passwordStrength hands it
  // MIN_PASSWORD_LENGTH. A copied figure would leave the hint naming a length main doesn't
  // enforce the day the floor moves; a dropped param would render "{min}".
  it.each(UI_LANGUAGE_CODES)('%s: the too-short hint names the shared floor (MIN_PASSWORD_LENGTH)', (code) => {
    const { hintKey, hintParams } = passwordStrength('a'.repeat(MIN_PASSWORD_LENGTH - 1))
    expect(hintKey).not.toBeNull()
    const value = catalogOf(code)[hintKey!]
    expect(value).toContain('{min}')
    expect(value).not.toMatch(/\d/)
    expect(t(code, hintKey!, hintParams)).toMatch(new RegExp(`(^|\\D)${MIN_PASSWORD_LENGTH}(\\D|$)`))
  })
})

describe('WorkspaceGate — create (3-step first run)', () => {
  it('starts on the welcome step with the trust framing and no password fields, then moves welcome → password and back', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('heading', { name: /welcome/i })).toBeInTheDocument()
    expect(screen.getByText(/everything stays on this drive/i)).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Password')).not.toBeInTheDocument()

    await toPasswordStep(user)
    expect(screen.getByPlaceholderText('Password')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /back/i }))
    expect(screen.getByRole('heading', { name: /welcome/i })).toBeInTheDocument()
  })

  // The length floor is the next row's (MIN_PASSWORD_LENGTH, never a copied 8).
  it('keeps Create disabled while confirm differs, and enables it on a match', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)

    const create = screen.getByRole('button', { name: /create workspace/i })
    expect(create).toBeDisabled()

    await user.type(screen.getByPlaceholderText('Password'), 'longenough')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'different')
    expect(create).toBeDisabled() // mismatch
    expect(screen.getByText(/don.?t match/i)).toBeInTheDocument()

    await user.clear(screen.getByPlaceholderText('Confirm password'))
    await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
    expect(create).toBeEnabled()
    expect(screen.queryByText(/don.?t match/i)).not.toBeInTheDocument()
  })

  // The floor is main's (`registerWorkspaceIpc` refuses under it), so main's too-short refusal
  // can never answer this gate; `workspace-ipc.test.ts`'s gate cross-check relies on that.
  it('enables Create exactly at the shared floor main enforces (MIN_PASSWORD_LENGTH)', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)

    const create = screen.getByRole('button', { name: /create workspace/i })
    const belowFloor = 'a'.repeat(MIN_PASSWORD_LENGTH - 1)
    await user.type(screen.getByPlaceholderText('Password'), belowFloor)
    await user.type(screen.getByPlaceholderText('Confirm password'), belowFloor)
    expect(create).toBeDisabled()

    await user.type(screen.getByPlaceholderText('Password'), 'a')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'a')
    expect(create).toBeEnabled()
  })

  it('shows the strength meter as a hint that never disables Create', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)

    // A weak-but-valid password: meter says "Weak", the button stays enabled. The visible
    // word is plain text now (not a live region — audit L13), so query it by text. The sr-only
    // announcer repeats the word once typing has paused for 600 ms (Components.test.tsx owns that
    // debounce), which can land while the confirm field is still being typed: look past it.
    await user.type(screen.getByPlaceholderText('Password'), 'aaaaaaaa')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'aaaaaaaa')
    expect(screen.getByText('Weak', { ignore: 'script, style, [role="status"]' })).toBeInTheDocument()
    expect(screen.getByText(/longer is stronger/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /create workspace/i })).toBeEnabled()
  })

  it('allows paste into the password fields (WCAG 3.3.8 — password managers work)', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)

    const pw = screen.getByPlaceholderText('Password')
    await user.click(pw)
    await user.paste('pasted-passphrase')
    expect(pw).toHaveValue('pasted-passphrase')

    const confirm = screen.getByPlaceholderText('Confirm password')
    await user.click(confirm)
    await user.paste('pasted-passphrase')
    expect(confirm).toHaveValue('pasted-passphrase')
    expect(screen.getByRole('button', { name: /create workspace/i })).toBeEnabled()
  })

  it('reveals both fields with the Show toggle and hides them again', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)

    const pw = screen.getByPlaceholderText('Password')
    const confirm = screen.getByPlaceholderText('Confirm password')
    expect(pw).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: /show password/i }))
    expect(pw).toHaveAttribute('type', 'text')
    expect(confirm).toHaveAttribute('type', 'text')

    await user.click(screen.getByRole('button', { name: /hide password/i }))
    expect(pw).toHaveAttribute('type', 'password')
    expect(confirm).toHaveAttribute('type', 'password')
  })

  it('creates the workspace and lands on Chat when a chat model is already installed', async () => {
    const user = userEvent.setup()
    const createWorkspace = okCreate()
    const listModels = vi.fn(async (): Promise<ModelInfo[]> => [chatModel('installed')])
    const onUnlocked = vi.fn()
    stubCreate({ createWorkspace, listModels })
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={onUnlocked} />)
    await toPasswordStep(user)

    await user.type(screen.getByPlaceholderText('Password'), 'longenough')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
    await user.click(screen.getByRole('button', { name: /create workspace/i }))

    expect(createWorkspace).toHaveBeenCalledWith('longenough', 'encrypted')
    // The step-3 check runs AFTER create succeeds (listModels needs an unlocked
    // workspace) and, with a model installed, skips the starter step entirely.
    await waitFor(() => expect(onUnlocked).toHaveBeenCalledWith(UNLOCKED_ENCRYPTED_WORKSPACE, 'chat'))
    expect(screen.queryByText(/no ai model is installed/i)).not.toBeInTheDocument()
  })

  // Every exit of the starter step is honest: it hands the open workspace to the shell exactly once, on its own
  // screen (Skip ends on the teaching Chat empty state). A model listed but not installed still counts as none, and so
  // does an installed embedder: every Kit ships E5, so "no chat model" usually reads like this list (#860 R4).
  it.each<[MessageKey, string]>([
    ['gate.starter.skip', 'chat'],
    ['gate.starter.addDocuments', 'documents'],
    ['gate.starter.chooseModel', 'models']
  ])('shows the starter step when no chat model is installed; %s lands on %s', async (exit, landOn) => {
    const user = userEvent.setup()
    const onUnlocked = vi.fn()
    const embedder = modelInfo({ id: 'multilingual-e5-small-q8', role: 'embeddings', state: 'installed' })
    stubCreate({
      createWorkspace: okCreate(),
      listModels: vi.fn(async (): Promise<ModelInfo[]> => [chatModel('missing'), embedder])
    })
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={onUnlocked} />)
    await toPasswordStep(user)

    await user.type(screen.getByPlaceholderText('Password'), 'longenough')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
    await user.click(screen.getByRole('button', { name: /create workspace/i }))

    // The starter step renders; downloads stay behind the existing gates (the step
    // only ROUTES — the AI Model screen keeps policy ∧ setting ∧ confirmation).
    await screen.findByText(/no ai model is installed on this drive yet/i)
    expect(onUnlocked).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: t('en', exit) }))
    expect(onUnlocked).toHaveBeenCalledTimes(1)
    expect(onUnlocked).toHaveBeenCalledWith(UNLOCKED_ENCRYPTED_WORKSPACE, landOn)
  })

  // FE-E (full-audit-2026-06-29-followup, Phase 8): a THROWN model-listing/verify failure
  // (distinct from an empty list) must not drop the user silently on Chat's generic "no
  // model" empty state — it routes to the Models screen so the failure is surfaced once,
  // while still never trapping them in the gate (the workspace is open).
  it('routes to Models (not silently to Chat) when the post-create model check throws', async () => {
    const user = userEvent.setup()
    const onUnlocked = vi.fn()
    stubCreate({
      createWorkspace: okCreate(),
      listModels: vi.fn(async (): Promise<ModelInfo[]> => {
        throw new Error('boom')
      })
    })
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={onUnlocked} />)
    await toPasswordStep(user)

    await user.type(screen.getByPlaceholderText('Password'), 'longenough')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
    await user.click(screen.getByRole('button', { name: /create workspace/i }))

    await waitFor(() => expect(onUnlocked).toHaveBeenCalledWith(UNLOCKED_ENCRYPTED_WORKSPACE, 'models'))
  })

  it('shows a determinate verification bar while first-run hashing runs, then unsubscribes', async () => {
    const user = userEvent.setup()
    let emit: ((p: ModelVerifyProgress) => void) | null = null
    const unsubscribe = vi.fn()
    let resolveList!: (m: ModelInfo[]) => void
    const listModels = vi.fn(() => new Promise<ModelInfo[]>((r) => (resolveList = r)))
    stubApi({
      ...gateReadStubs(),
      createWorkspace: okCreate(),
      listModels,
      onModelVerifyProgress: (cb) => {
        emit = cb
        return unsubscribe
      }
    })
    render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)
    await user.type(screen.getByPlaceholderText('Password'), 'longenough')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
    await user.click(screen.getByRole('button', { name: /create workspace/i }))

    // The gate subscribed before awaiting listModels; drive a mid-hash event.
    await waitFor(() => expect(emit).not.toBeNull())
    act(() =>
      emit!({
        runId: 'run-1',
        modelIndex: 1,
        modelCount: 2,
        modelId: 'a',
        displayName: 'Qwen3 4B',
        overallBytesHashed: 50,
        overallBytesTotal: 100,
        done: false
      })
    )

    // The bare spinner gives way to a determinate bar with the "N of M" label + percent.
    expect(await screen.findByText(/checking ai model 1 of 2: qwen3 4b — 50%/i)).toBeInTheDocument()
    const bar = screen.getByRole('progressbar')
    expect(bar).toHaveAttribute('value', '50')
    expect(bar).toHaveAttribute('max', '100')

    // Finishing the call tears down the subscription (no lingering listener).
    resolveList([])
    await waitFor(() => expect(unsubscribe).toHaveBeenCalled())
  })

  it('offers the plaintext toggle only when policy allows it', async () => {
    const user = userEvent.setup()
    stubApi(gateReadStubs())
    const { unmount } = render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)
    expect(screen.queryByText(/plaintext developer workspace/i)).not.toBeInTheDocument()
    unmount()

    render(<WorkspaceGate state={{ ...UNINITIALIZED, plaintextAllowed: true }} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)
    expect(screen.getByText(/plaintext developer workspace/i)).toBeInTheDocument()
  })

  it('creates a plaintext workspace with no password when toggled', async () => {
    const user = userEvent.setup()
    const createWorkspace = vi.fn(
      async (): Promise<WorkspaceActionResult> => ({
        ok: true,
        state: { ...UNLOCKED_ENCRYPTED_WORKSPACE, mode: 'plaintext_dev' }
      })
    )
    stubCreate({ createWorkspace, listModels: vi.fn(async (): Promise<ModelInfo[]> => []) })
    render(<WorkspaceGate state={{ ...UNINITIALIZED, plaintextAllowed: true }} onUnlocked={vi.fn()} />)
    await toPasswordStep(user)

    // The plaintext toggle is a Switch (binary setting, guidelines §6). Encrypted stays the default even where
    // policy allows plaintext (CLAUDE.md: no plaintext workspace unless explicitly chosen), and the choice is
    // called out while it stands.
    const toggle = screen.getByRole('switch')
    expect(toggle).not.toBeChecked()
    expect(screen.queryByText(t('en', 'gate.create.plaintextWarning'))).not.toBeInTheDocument()
    await user.click(toggle)
    expect(screen.getByText(t('en', 'gate.create.plaintextWarning'))).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /create workspace/i }))
    expect(createWorkspace).toHaveBeenCalledWith('', 'plaintext_dev')
  })
})

describe('WorkspaceGate — unlock (existing vault, single calm screen)', () => {
  it('unlocks with the entered password and stays a one-step screen', async () => {
    const user = userEvent.setup()
    const unlockWorkspace = vi.fn(
      async (): Promise<WorkspaceActionResult> => ({ ok: true, state: UNLOCKED_ENCRYPTED_WORKSPACE })
    )
    const onUnlocked = vi.fn()
    stubApi({ ...gateReadStubs(), unlockWorkspace })
    render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={onUnlocked} />)

    // No first-run steps on unlock: the password field is immediately there.
    expect(screen.getByRole('heading', { name: /unlock your workspace/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /get started/i })).not.toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Password'), 'my-passphrase')
    await user.click(screen.getByRole('button', { name: /^unlock$/i }))

    expect(unlockWorkspace).toHaveBeenCalledWith('my-passphrase')
    // A plain unlock passes no landing target — the shell keeps its screen.
    await waitFor(() => expect(onUnlocked).toHaveBeenCalledWith(UNLOCKED_ENCRYPTED_WORKSPACE))
  })
})

// #955 item 3: a create refused because a workspace is on the drive after all (its key file copied back while the
// create form was up). The form used to stay until a restart, and its copy said "Restart HilbertRaum". Main now reads
// `locked` (its unlock runs the start's steps over that vault), so the gate re-reads the state and hands it to its parent,
// which shows the unlock form. Walk round: the create step and the unlock screen are one card, so the alert region the
// create step mounted is the very element that receives the refusal; a region mounted by the switch got its text in the
// same frame in the real app, which many screen readers miss (#436, M-U1).
describe('WorkspaceGate — a create refused because a workspace is on the drive (#955 item 3)', () => {
  /** The gate in a parent that keeps its state as App does, on the create step with a valid password typed; main
   *  answers the create with `workspace_exists` and reads `locked` afterwards. */
  async function onRefusableCreate(user: ReturnType<typeof userEvent.setup>) {
    const createWorkspace = vi.fn(
      async (): Promise<WorkspaceActionResult> => ({ ok: false, reason: 'workspace_exists', message: 'main’s text' })
    )
    const getWorkspaceState = vi.fn(async (): Promise<WorkspaceStateInfo> => LOCKED_ENCRYPTED_WORKSPACE)
    const onUnlocked = vi.fn()
    stubApi({ ...gateReadStubs(), createWorkspace, getWorkspaceState })
    function Parent(): JSX.Element {
      const [state, setState] = useState<WorkspaceStateInfo>(UNINITIALIZED)
      return <WorkspaceGate state={state} onUnlocked={onUnlocked} onStateChange={setState} />
    }
    render(<Parent />)
    await toPasswordStep(user)
    await user.type(screen.getByPlaceholderText('Password'), 'longenough')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
    return { getWorkspaceState, onUnlocked }
  }

  it('re-reads the state and shows the unlock form, the refusal arriving in its alert region, focus on its field', async () => {
    const user = userEvent.setup()
    const { getWorkspaceState, onUnlocked } = await onRefusableCreate(user)
    // The create step's own region, in the document and empty before the refusal.
    const region = errorRegion()
    expect(region).toBeEmptyDOMElement()
    await user.click(screen.getByRole('button', { name: /create workspace/i }))

    expect(await screen.findByRole('heading', { name: /unlock your workspace/i })).toBeInTheDocument()
    // The same element after the switch, the refusal now inside it.
    expect(errorRegion()).toBe(region)
    expect(region).toHaveTextContent(t('en', 'main.workspace.exists'))
    expect(document.activeElement).toBe(screen.getByPlaceholderText('Password'))
    expect(getWorkspaceState).toHaveBeenCalledTimes(1)
    expect(onUnlocked).not.toHaveBeenCalled()
  })

  // Review R F-2: the card keeps its state across the switch. "Show password" turned on at the create step left the
  // unlock field unmasked, so the other workspace's password was typed in clear text.
  it('starts the unlock field masked although "Show password" was on at the create step', async () => {
    const user = userEvent.setup()
    await onRefusableCreate(user)
    await user.click(screen.getByRole('button', { name: /show password/i }))
    expect(screen.getByPlaceholderText('Password')).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: /create workspace/i }))

    expect(await screen.findByRole('heading', { name: /unlock your workspace/i })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Password')).toHaveAttribute('type', 'password')
  })
})

// Second UI-languages wave owner call G-6 (2026-11-13): CSS uppercases the edition line
// (`.gate-brand-edition`), and uppercasing follows the element's language, so under a Turkish UI
// Chromium would show "HİLBERTRAUM LİTE". jsdom renders no text-transform; the row asserts the
// language the brand text resolves to, which is what Chromium's uppercasing reads.
describe('WorkspaceGate — the edition name stays English in a Turkish UI', () => {
  afterEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('lang')
  })

  it('"HilbertRaum Lite" resolves to lang="en" under <html lang="tr">', () => {
    stubApi(gateReadStubs())
    renderInLanguage(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />, 'tr')
    expect(document.documentElement.lang).toBe('tr')
    expect(screen.getByText('HilbertRaum Lite').closest('[lang]')?.getAttribute('lang')).toBe('en')
  })
})

// UI-languages owner call D-17 (a): before unlock the gate renders in the localStorage mirror's
// language, while main emits its failure `message` in its own cached language (the OS locale
// until settings are readable). Every row renders the gate in German and lets main answer in
// English, so a gate that showed `message` for a mapped reason turns its row red. Every failure
// also leaves the user on the gate: nothing reaches the shell, and a failed create empties both
// password fields for the retry (SH-12; the unlock field's reset and focus are WorkspaceGateFocus's).
describe('WorkspaceGate — unlock/create failures render in the gate’s language (UI-languages owner call D-17 (a))', () => {
  type Failure = Extract<WorkspaceActionResult, { ok: false }>

  afterEach(() => window.localStorage.clear())

  /** Render the gate in German (or `opts.lang`), submit once, have main answer with `failure` (or the call reject with
   *  it), and expect `shown` on a gate that stayed up. The gate's state is main's locked or uninitialized one, with no
   *  app version, unless `opts.appVersion` gives one (app-update T2.6: main's state carries it). `opts.exact` compares
   *  the text as rendered, no-break spaces included (the default normalizer folds U+00A0 into a plain space). #955
   *  item 3: after a create's `workspace_exists` the gate re-reads main's state; here main still reads
   *  `uninitialized`, so the create form keeps the refusal (the switch to the unlock form when main reads `locked` is
   *  the next describe's). */
  async function failIn(
    call: 'unlock' | 'create',
    failure: Failure | Error,
    shown: string,
    opts: { lang?: UiLanguage; appVersion?: string; exact?: boolean } = {}
  ): Promise<void> {
    const lang = opts.lang ?? 'de'
    const version = opts.appVersion === undefined ? {} : { appVersion: opts.appVersion }
    const user = userEvent.setup()
    const answer = vi.fn(async (): Promise<WorkspaceActionResult> => {
      if (failure instanceof Error) throw failure
      return failure
    })
    const onUnlocked = vi.fn()
    const onStateChange = vi.fn()
    stubApi(
      call === 'unlock'
        ? { ...gateReadStubs(), unlockWorkspace: answer }
        : {
            ...gateReadStubs(),
            createWorkspace: answer,
            getWorkspaceState: vi.fn(async (): Promise<WorkspaceStateInfo> => ({ ...UNINITIALIZED, ...version }))
          }
    )
    renderInLanguage(
      <WorkspaceGate
        state={{ ...(call === 'unlock' ? LOCKED_ENCRYPTED_WORKSPACE : UNINITIALIZED), ...version }}
        onUnlocked={onUnlocked}
        onStateChange={onStateChange}
      />,
      lang
    )
    if (call === 'unlock') {
      await user.type(screen.getByPlaceholderText(t(lang, 'gate.passwordPlaceholder')), 'nope')
      await user.click(screen.getByRole('button', { name: t(lang, 'gate.unlock.submit') }))
    } else {
      // A valid encrypted password, as the gate always sends. Main's too-short refusal can't be the
      // answer to it, but a stubbed `refused` row still checks the copy the gate would show for one.
      await user.click(screen.getByRole('button', { name: t(lang, 'gate.welcome.start') }))
      const password = await screen.findByPlaceholderText(t(lang, 'gate.passwordPlaceholder'))
      await user.type(password, 'longenough')
      await user.type(screen.getByPlaceholderText(t(lang, 'gate.create.confirmPlaceholder')), 'longenough')
      await user.click(screen.getByRole('button', { name: t(lang, 'gate.create.submit') }))
      expect(answer).toHaveBeenCalledWith('longenough', 'encrypted')
    }
    const asRendered = opts.exact ? { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) } : undefined
    expect(await screen.findByText(shown, asRendered)).toBeInTheDocument()
    expect(onUnlocked).not.toHaveBeenCalled()
    expect(onStateChange).not.toHaveBeenCalled()
    if (call === 'create' && !(failure instanceof Error)) {
      expect(screen.getByPlaceholderText(t(lang, 'gate.passwordPlaceholder'))).toHaveValue('')
      expect(screen.getByPlaceholderText(t(lang, 'gate.create.confirmPlaceholder'))).toHaveValue('')
    }
  }

  // The lookup itself, the most common failure, and one row per table (`error` reads "couldn't open" to unlock and
  // "couldn't create" to create). Which key every other reason maps to is tied to main's real handlers, in every
  // language, by workspace-ipc.test.ts's cross-check ("main says what the gate shows"), the D-17 record's guard.
  // #807: the reasons that replaced create's free-text `refused` (the vault's English sentence, shown as it came), the
  // too-short refusal that `refused` now only is, with the floor in its text (A2), and the missing descriptor (C-S2).
  it.each([
    ['unlock', 'wrong_password', 'main.workspace.wrongPassword'],
    ['unlock', 'error', 'main.workspace.openFailed'],
    ['create', 'error', 'main.workspace.createFailed'],
    ['create', 'workspace_exists', 'main.workspace.exists'],
    ['create', 'plaintext_not_allowed', 'main.workspace.plaintextNotAllowed'],
    ['create', 'refused', 'main.workspace.passwordTooShort'],
    ['unlock', 'vault_descriptor_missing', 'main.workspace.descriptorMissing'],
    // Review V F-3: a create over an unreadable key file with no `.enc` shows the unlock's copy, on the create form.
    ['create', 'vault_descriptor_unreadable', 'main.workspace.descriptorUnreadable']
  ] as const)('%s %s shows %s in German although main said it in English', async (call, reason, key) => {
    const params = { min: MIN_PASSWORD_LENGTH }
    await failIn(call, { ok: false, reason, message: t('en', key, params) }, t('de', key, params))
  })

  // W-68 (T2.14): a schema this version can't parse shows C01 ("probably last used with a newer version … keep the files
  // as they are"), never the damaged copy and its backup advice, and never main's own text. C01's `{version}` and
  // `{address}` are filled from main's state and the update address (T2.6; the rows below pin them in two languages).
  it('unlock workspace_schema_unreadable shows the schema copy, never a backup (W-68)', async () => {
    const key = 'main.workspace.schemaUnreadable'
    const shown = t('de', key, { min: MIN_PASSWORD_LENGTH, version: APP_VERSION, address: UPDATE_ADDRESS })
    expect(shown).not.toBe(key) // the catalogs carry it
    expect(shown).not.toMatch(/backup/i)
    await failIn('unlock', { ok: false, reason: 'workspace_schema_unreadable', message: 'main said this' }, shown, {
      appVersion: APP_VERSION
    })
    expect(screen.queryByText(t('de', 'main.workspace.vaultDamaged'))).not.toBeInTheDocument()
    expect(errorRegion()).not.toHaveTextContent(/backup/i)
  })

  // App-update T2.6: X01 (`main.workspace.newer`, unlock and create) and C01 (`.schemaUnreadable`, unlock only) name
  // this version's number and the update address. The gate fills them from main's state (`appVersion`, there before
  // any unlock) and the shared constant, as main fills its own message (workspace-ipc.test.ts's cross-check). So the
  // text is the gate's language with nothing left unfilled, never the English that `t()` falls back to when a
  // parameter is missing (T2.14's S-1). German and French: French also puts a no-break space before the colon.
  it.each([
    ['unlock', 'workspace_newer', 'main.workspace.newer', 'de'],
    ['create', 'workspace_newer', 'main.workspace.newer', 'de'],
    ['unlock', 'workspace_schema_unreadable', 'main.workspace.schemaUnreadable', 'de'],
    ['unlock', 'workspace_newer', 'main.workspace.newer', 'fr'],
    ['create', 'workspace_newer', 'main.workspace.newer', 'fr'],
    ['unlock', 'workspace_schema_unreadable', 'main.workspace.schemaUnreadable', 'fr']
  ] as const)('%s %s shows %s in %s with this version and the update address filled in (T2.6)', async (call, reason, key, lang) => {
    const params = { min: MIN_PASSWORD_LENGTH, version: APP_VERSION, address: UPDATE_ADDRESS }
    const shown = t(lang, key, params)
    expect(shown).toContain(`${UPDATE_ADDRESS}/from/${APP_VERSION}`)
    expect(shown).not.toContain('{')
    expect(shown).not.toBe(t('en', key, params)) // the language's own text, not the English fallback
    await failIn(call, { ok: false, reason, message: t('en', key, params) }, shown, {
      lang,
      appVersion: APP_VERSION,
      exact: true
    })
  })

  it.each([
    // A reason neither table has. The tables are typecheck-complete, so only a cast gets here;
    // the gate still says what main said instead of showing an empty banner.
    ['unlock', 'not_in_the_tables' as string as Failure['reason'], 'Something new went wrong.'],
    // A reason naming an inherited member: a plain `keys[reason]` read finds a function there
    // (found in the UI languages wave's code review).
    ['unlock', 'toString' as string as Failure['reason'], 'Something else went wrong.']
  ] as const)('%s %s shows main’s own message', async (call, reason, message) => {
    await failIn(call, { ok: false, reason, message }, message)
  })

  // #860 R1: a call that REJECTS (an IPC or main-side fault, not an answer) has no reason to map; the gate still says
  // something, in its own language, instead of leaving the user on a silent gate.
  it.each(['unlock', 'create'] as const)('%s: a call that rejects shows the generic failure in German', async (call) => {
    await failIn(call, new Error('ipc broke'), t('de', 'gate.error.generic'))
  })
})

// #1024: a back-end start that threw. Main answers `getWorkspaceState` with `start_failed` and a cause plus the error's
// code (backend-start-failure.test.ts), and the gate says what happened and what helps, in its own language, with the
// code on a quiet line and "Copy details for support" for the session's log lines. Nothing can be unlocked or created.
describe('WorkspaceGate — a back-end start that failed (#1024)', () => {
  afterEach(() => window.localStorage.clear())

  const startFailed = (cause: string, code: string | null): WorkspaceStateInfo => ({
    state: 'start_failed',
    mode: null,
    plaintextAllowed: false,
    encryptionRequired: true,
    startFailure: { cause: cause as StartFailureCause, code }
  })

  /** The card's own status line, under its "Copy details for support". With the cause `other` the banner's import control
   *  stands in the card too, with a polite region of its own (app-update T6.9b F1a), so the line is read beside its button. */
  const cardStatus = (): HTMLElement =>
    within(screen.getByRole('button', { name: t('en', 'gate.startFailed.copyDetails') }).parentElement as HTMLElement).getByRole(
      'status'
    )

  it.each([
    ['drive_not_writable', 'EPERM', 'gate.startFailed.notWritable'],
    ['drive_full', 'ENOSPC', 'gate.startFailed.full'],
    ['other', 'EEXIST', 'gate.startFailed.other']
  ] as const)('%s (%s) says %s and offers no password field', async (cause, code, key) => {
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={startFailed(cause, code)} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('heading', { name: t('en', 'app.fatal.title') })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t('en', key)))
    expect(screen.getByText(t('en', 'gate.startFailed.help'))).toBeInTheDocument()
    expect(screen.getByText(t('en', 'gate.startFailed.code', { code }))).toBeInTheDocument()
    expect(screen.queryByPlaceholderText(t('en', 'gate.passwordPlaceholder'))).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('en', 'gate.unlock.submit') })).not.toBeInTheDocument()
  })

  // The cause comes over IPC: one the gate has no copy for, or one naming an inherited member, reads as "something
  // else" (an own-property read, as `failureText` does), and a failure with no code shows no code line.
  it.each(['toString', 'a_cause_from_a_newer_main'])('an unknown cause %s shows the general text and no code line', async (cause) => {
    stubApi(gateReadStubs())
    render(<WorkspaceGate state={startFailed(cause, null)} onUnlocked={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t('en', 'gate.startFailed.other')))
    const codeLine = t('en', 'gate.startFailed.code', { code: '\u0000' }).split('\u0000')[0].trim() // "Error code:"
    expect(screen.queryByText((text) => text.startsWith(codeLine))).not.toBeInTheDocument()
  })

  // #436 / M-U1: a region inserted already holding its text is missed by screen readers. Measured in the dev app, an
  // effect alone still put the region and its text in the same frame; the text now waits two animation frames. The
  // frames themselves are the real app's to show; this row holds that the first render leaves the region empty.
  // This card's region keeps role="alert" from its mount: measured without it, its text raised no event (#1093).
  it('mounts the alert region empty and puts the text in it afterwards', async () => {
    stubApi({})
    render(<WorkspaceGate state={startFailed('drive_full', 'ENOSPC')} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t('en', 'gate.startFailed.full')))
  })

  it('reads in the gate’s language: German', async () => {
    stubApi({})
    renderInLanguage(<WorkspaceGate state={startFailed('drive_full', 'ENOSPC')} onUnlocked={vi.fn()} />, 'de')
    expect(screen.getByRole('heading', { name: t('de', 'app.fatal.title') })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t('de', 'gate.startFailed.full')))
    expect(screen.getByText(t('de', 'gate.startFailed.code', { code: 'ENOSPC' }))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('de', 'gate.startFailed.copyDetails') })).toBeInTheDocument()
  })

  it.each([
    ['the copy lands', async (): Promise<boolean> => true, 'diag.copied'],
    ['the clipboard refuses it', async (): Promise<boolean> => false, 'diag.copyFailed'],
    [
      'the call fails',
      async (): Promise<boolean> => {
        throw new Error('ipc broke')
      },
      'diag.copyFailed'
    ]
  ] as const)('Copy details for support copies the session’s log lines: %s', async (_label, copy, statusKey) => {
    const user = userEvent.setup()
    const getLogTail = vi.fn(async () => ['first line', 'the failure line'])
    const copyToClipboard = vi.fn(copy)
    stubApi({ ...gateReadStubs(), getLogTail, copyToClipboard })
    render(<WorkspaceGate state={startFailed('other', null)} onUnlocked={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: t('en', 'gate.startFailed.copyDetails') }))
    await waitFor(() => expect(cardStatus()).toHaveTextContent(t('en', statusKey)))
    expect(copyToClipboard).toHaveBeenCalledWith('first line\nthe failure line')
  })

  // #1024 final round: with no log lines there is nothing for support, so "Copied" would be untrue: the clipboard is
  // left as it is and the status says the copy failed.
  it('Copy details with no log lines writes nothing and says the copy failed', async () => {
    const user = userEvent.setup()
    const copyToClipboard = vi.fn(async () => true)
    stubApi({ ...gateReadStubs(), getLogTail: vi.fn(async () => []), copyToClipboard })
    render(<WorkspaceGate state={startFailed('other', null)} onUnlocked={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: t('en', 'gate.startFailed.copyDetails') }))
    await waitFor(() => expect(cardStatus()).toHaveTextContent(t('en', 'diag.copyFailed')))
    expect(copyToClipboard).not.toHaveBeenCalled()
  })

  // #1024 CR-5: a live region announces a change; the same text set again is no change, so a second press (or a third)
  // was silent. Each press empties the status first and sets its text a frame later, so every press is heard.
  it('a second Copy details press empties the status first, then says it again', async () => {
    const user = userEvent.setup()
    stubApi({ ...gateReadStubs(), getLogTail: vi.fn(async () => ['the failure line']), copyToClipboard: vi.fn(async () => true) })
    render(<WorkspaceGate state={startFailed('other', null)} onUnlocked={vi.fn()} />)
    const copy = screen.getByRole('button', { name: t('en', 'gate.startFailed.copyDetails') })
    await user.click(copy)
    await waitFor(() => expect(cardStatus()).toHaveTextContent(t('en', 'diag.copied')))
    // Empty for two animation frames only, and a slow machine's press outlasts them: what the status holds is recorded.
    const status = cardStatus()
    const held: string[] = []
    const observer = new MutationObserver(() => held.push(status.textContent ?? ''))
    observer.observe(status, { childList: true, characterData: true, subtree: true })
    await user.click(copy)
    await waitFor(() => expect(held).toEqual(['', t('en', 'diag.copied')]))
    observer.disconnect()
  })
})

// App-update T6.5 (copy deck §3.2; docs/app-updates.md §3.4, §3.5, §3.7, §5.7; blast-radius B1–B10, rulings Q5–Q7): the
// import on the lock gate. A button inside the failure banner for the refusals an update can fix (on the create form
// too, CF-11); one quiet footer link, "Updates and help…", that opens a sheet with the import; the start-failure card's
// import for the cause `other`. One import state per screen, read once at mount; every rejection of an update channel
// is the generic failure. The texts are the approved deck's (T6.13), the update channels PR-6a's shapes, stubbed.
describe('WorkspaceGate — the update import (app-update T6.5)', () => {
  afterEach(() => window.localStorage.clear())

  const IMPORT = 'Install update from a file…'
  const LINK = 'Updates and help…'
  const TITLE = 'Updates and help'
  const INTRO = 'You can install an update here without unlocking your workspace.'
  const FAILED = 'Installing an update from a file isn’t possible right now. Start HilbertRaum again, then try once more.'
  const SWEEPING =
    'HilbertRaum is checking the update files on this drive. Until that is finished, an update can’t be installed or removed.'
  const CHECKING = 'Checking whether an update can be installed here…'
  const DAMAGED_TEXT =
    'The update that was prepared on this drive is damaged or incomplete, so it can’t be installed. Your workspace is unchanged.'
  const NOT_A_DRIVE_TEXT =
    'This copy of HilbertRaum isn’t running from a drive that was set up for HilbertRaum, so it can’t install update files.'
  const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING

  /** A prepared drive on which an update can be imported: the import button is offered. */
  const OFFERED = updatesStatus({ drive: preparedDrive() })

  type Failure = Extract<WorkspaceActionResult, { ok: false }>
  type User = ReturnType<typeof userEvent.setup>

  /** The bridge with the update status stubbed (a function is asked at every read); returns the status stub. */
  function stubGate(status: UpdatesStatus | (() => UpdatesStatus), over: Partial<PreloadApi> = {}): Mock {
    const reads = vi.fn(async () => (typeof status === 'function' ? status() : status))
    // App-update T7.9 part C (record §5.7 "When a shown notice is logged"): the card's place and the sheet's slot report a
    // notice they show; the default takes it. T8.8a fix round 1, K1 (a recorded setup change): the gate's status read
    // listens for `models:afterUpdateChanged`; the default never fires it.
    stubApi({
      updatesStatus: reads,
      updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
      onAfterUpdateChanged: vi.fn(() => () => undefined),
      ...over
    })
    return reads
  }

  /** The gate on `form` (the unlock card, or the create form's password card), refused once with `reason`; resolves
   *  once the failure banner holds the refusal. */
  async function refuse(
    user: User,
    form: 'unlock' | 'create',
    reason: Failure['reason'],
    status: UpdatesStatus,
    over: Partial<PreloadApi> = {}
  ): Promise<{ answer: Mock; reads: Mock }> {
    const answer = vi.fn(async (): Promise<WorkspaceActionResult> => ({ ok: false, reason, message: 'main’s text' }))
    const reads = stubGate(status, { ...(form === 'unlock' ? { unlockWorkspace: answer } : { createWorkspace: answer }), ...over })
    // Main's state carries this version's number, which the newer-workspace refusal names (app-update T2.6).
    const shown = { ...(form === 'unlock' ? LOCKED_ENCRYPTED_WORKSPACE : UNINITIALIZED), appVersion: APP_VERSION }
    render(<WorkspaceGate state={shown} onUnlocked={vi.fn()} />)
    if (form === 'create') {
      await toPasswordStep(user)
      await user.type(screen.getByPlaceholderText('Password'), 'longenough')
      await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
      await user.click(screen.getByRole('button', { name: /create workspace/i }))
    } else {
      await user.type(screen.getByPlaceholderText('Password'), 'nope')
      await user.click(screen.getByRole('button', { name: /^unlock$/i }))
    }
    await waitFor(() => expect(errorRegion()).not.toBeEmptyDOMElement())
    return { answer, reads }
  }

  /** Opens the sheet from the card's footer link. */
  async function openSheet(user: User): Promise<HTMLElement> {
    await user.click(screen.getByRole('button', { name: LINK }))
    return screen.findByRole('dialog', { name: TITLE })
  }

  async function closeSheet(user: User, sheet: HTMLElement): Promise<void> {
    await user.click(within(sheet).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  }

  const failedStart = (cause: string): WorkspaceStateInfo => ({
    state: 'start_failed',
    mode: null,
    plaintextAllowed: false,
    encryptionRequired: true,
    startFailure: { cause: cause as StartFailureCause, code: null }
  })

  /** A channel that rejects as Electron does when its handler is missing (record §3.5 "The service and its start"). */
  const noHandler = (channel: string): Mock =>
    vi.fn(async () => {
      throw new Error(`No handler registered for 'updates:${channel}'`)
    })

  /**
   * The failure banner's visible box, once it holds a failure (record §3.4 (i): "inside the failure banner" is the box,
   * ruling G2 of T6.9b). The alert region inside it holds the failure's text alone; the import control stands after the
   * region, inside the box (T6.9b F1a, review-4 D-1 point 4).
   */
  async function findBannerBox(): Promise<HTMLElement> {
    await waitFor(() => expect(errorRegion()).not.toBeEmptyDOMElement())
    const box = errorRegion().closest('.banner')
    expect(box).not.toBeNull()
    return box as HTMLElement
  }

  /** Every live role or attribute inside an element, as the B3 rows read them. A banner's region is `assertive` with and
   *  without `role="alert"`, which it also gets when a refusal comes right after the card (`ErrorBanner.tsx`, #1093). */
  const liveIn = (el: HTMLElement): Array<string | null> =>
    Array.from(el.querySelectorAll('[role], [aria-live]'), (n) => n.getAttribute('aria-live') ?? n.getAttribute('role'))

  describe('the button inside the failure banner (record §3.4 (i))', () => {
    // B2: the refusals an update can fix: a workspace from a newer version (the vault-format refusal answers
    // `workspace_newer` too), one that could not be opened, a schema this version can't read; and on the create form the
    // newer workspace (CF-11).
    it.each([
      ['unlock', 'workspace_newer'],
      ['unlock', 'vault_open_failed'],
      ['unlock', 'workspace_schema_unreadable'],
      ['create', 'workspace_newer']
    ] as const)('%s refused with %s: the banner holds the import button', async (form, reason) => {
      const user = userEvent.setup()
      await refuse(user, form, reason, OFFERED)
      // T6.9b F1a (ruling G2): in the banner's box, after its alert region, not inside it.
      const button = await within(await findBannerBox()).findByRole('button', { name: IMPORT })
      expect(button).toBeEnabled()
      expect(errorRegion()).not.toContainElement(button)
    })

    // B2: a refusal an update can't fix shows no import, a wrong password first among them.
    it.each([
      ['unlock', 'wrong_password'],
      ['unlock', 'vault_damaged'],
      ['create', 'error']
    ] as const)('%s refused with %s: no import button', async (form, reason) => {
      const user = userEvent.setup()
      const { reads } = await refuse(user, form, reason, OFFERED)
      await waitFor(() => expect(reads).toHaveBeenCalled())
      await act(async () => {})
      expect(screen.queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
    })

    // B1: the banner sits inside the password form. Its button is the import (`updates:importFile` with no argument: the
    // file window opens), never a submit of the form, even with a password typed again.
    it('the banner’s button starts the import and never submits the password form', async () => {
      const user = userEvent.setup()
      const importFile = vi.fn(() => new Promise<ImportFileAnswer>(() => {}))
      const { answer } = await refuse(user, 'unlock', 'workspace_newer', OFFERED, { updatesImportFile: importFile })
      const button = await within(await findBannerBox()).findByRole('button', { name: IMPORT })
      await user.type(screen.getByPlaceholderText('Password'), 'again')
      await user.click(button)
      expect(importFile).toHaveBeenCalledTimes(1)
      expect(importFile).toHaveBeenCalledWith()
      expect(answer).toHaveBeenCalledTimes(1) // the refused unlock only
    })

    // B3, M-U1 (#436): the banner stays the one alert region. T6.9b F1a (review-4 D-1 point 4, ruling G2; T6.8's A3: every
    // change of the import re-read the whole failure): the region holds the failure's text alone, and the button, or the
    // line in its place, stands after it inside the banner's box, outside the region. The box's other live elements are
    // the import's own polite region and, on a notice, the copy line ("Copy update details for support").
    it.each<[string, UpdatesStatus, string, Array<string | null>]>([
      ['the button', OFFERED, IMPORT, ['assertive', 'status']],
      ['the line in its place', updatesStatus(), NOT_A_DRIVE_TEXT, ['assertive', 'status', 'status']]
    ])('%s: one alert region holding the failure’s text alone, the import after it in the box', async (_title, status, shown, live) => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', status)
      const region = errorRegion()
      const box = await findBannerBox()
      const control = await within(box).findByText(shown)
      expect(errorRegion()).toBe(region)
      expect(region.childElementCount).toBe(0)
      expect(region).not.toContainElement(control)
      expect(region.compareDocumentPosition(control) & FOLLOWS).toBeTruthy()
      expect(liveIn(box)).toEqual(live)
    })

    // The banner is assertive: a copying run's percent inside it was read out at every status read (it sat in a part
    // marked `aria-live="off"`). T6.9b F1a: the percent stands outside the alert region, and that part is gone.
    it('a copying run in the banner keeps its percent out of the alert', async () => {
      const user = userEvent.setup()
      const copying = updatesStatus({
        drive: preparedDrive(),
        import: { state: 'copying', done: 1, total: 4, update: { version: '0.2.0', issued: null, summary: null }, notices: [] }
      })
      await refuse(user, 'unlock', 'workspace_newer', copying)
      const region = errorRegion()
      const box = await findBannerBox()
      const label = await within(box).findByText('Copying the update to this drive and checking it… 25%')
      expect(region).not.toContainElement(label)
      expect(region.childElementCount).toBe(0)
      expect(liveIn(box)).toEqual(['assertive', 'status'])
    })
  })

  describe('the footer link and its sheet (record §3.4 (ii))', () => {
    // W-4, Q6: one quiet link in the footer of the unlock card and of the create form's password card; never on the
    // welcome, finishing or starter steps, nor on the start-failure card.
    it.each<[string, 'shows' | 'never shows', (user: User) => Promise<void>]>([
      [
        'the unlock card',
        'shows',
        async () => {
          stubGate(OFFERED)
          render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
          await act(async () => {}) // the status read answers inside act
        }
      ],
      [
        'the create form’s password card',
        'shows',
        async (user) => {
          stubGate(OFFERED)
          render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
          await toPasswordStep(user)
        }
      ],
      [
        'the welcome step',
        'never shows',
        async () => {
          stubGate(OFFERED)
          render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
          await screen.findByRole('heading', { name: /welcome/i })
        }
      ],
      [
        'the finishing step',
        'never shows',
        async (user) => {
          stubGate(OFFERED, {
            createWorkspace: okCreate(),
            listModels: vi.fn(() => new Promise<ModelInfo[]>(() => {})),
            onModelVerifyProgress: vi.fn(() => () => {})
          })
          render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
          await toPasswordStep(user)
          await user.type(screen.getByPlaceholderText('Password'), 'longenough')
          await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
          await user.click(screen.getByRole('button', { name: /create workspace/i }))
          await screen.findByRole('heading', { name: t('en', 'gate.finishing.title') })
        }
      ],
      [
        'the starter step',
        'never shows',
        async (user) => {
          stubGate(OFFERED, {
            createWorkspace: okCreate(),
            listModels: vi.fn(async (): Promise<ModelInfo[]> => []),
            onModelVerifyProgress: vi.fn(() => () => {})
          })
          render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
          await toPasswordStep(user)
          await user.type(screen.getByPlaceholderText('Password'), 'longenough')
          await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
          await user.click(screen.getByRole('button', { name: /create workspace/i }))
          await screen.findByRole('heading', { name: t('en', 'gate.starter.title') })
        }
      ],
      [
        'the start-failure card',
        'never shows',
        async () => {
          stubGate(OFFERED)
          render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
          await within(await findBannerBox()).findByRole('button', { name: IMPORT })
        }
      ]
    ])('%s: the link %s', async (_place, shown, reach) => {
      const user = userEvent.setup()
      await reach(user)
      const link = screen.queryByRole('button', { name: LINK })
      if (shown === 'shows') expect(link).toBeVisible()
      else expect(link).not.toBeInTheDocument()
    })

    // Deck §3.2: the sheet holds, in this order, the intro, the import button and the prepared update with "Don't install
    // this update"; [ Close ] is the existing `common.close`.
    it('the sheet: the intro, then the import button, then the prepared update; Close closes it', async () => {
      const user = userEvent.setup()
      stubGate(updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) }))
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      const sheet = await openSheet(user)
      const intro = await within(sheet).findByText(INTRO)
      const button = within(sheet).getByRole('button', { name: IMPORT })
      const staged = within(sheet).getByRole('heading', { name: 'Prepared update' })
      expect(intro.compareDocumentPosition(button) & FOLLOWS).toBeTruthy()
      expect(button.compareDocumentPosition(staged) & FOLLOWS).toBeTruthy()
      expect(within(sheet).getByText('Version 0.2.0 of HilbertRaum')).toBeVisible()
      expect(within(sheet).getByRole('button', { name: 'Don’t install this update' })).toBeEnabled()
      await closeSheet(user, sheet)
    })

    // Record §3.7 (`:870`): the intro shows only together with the button, and never on the create form's sheet (no
    // workspace exists yet to stay locked): that sheet opens with the button.
    it.each<[string, 'unlock' | 'create', UpdatesStatus, boolean, boolean]>([
      ['the unlock card, the button offered', 'unlock', OFFERED, true, true],
      ['the unlock card, a line in the button’s place', 'unlock', updatesStatus(), false, false],
      ['the create form, the button offered', 'create', OFFERED, true, false]
    ])('%s: the intro only with the button, never on the create form', async (_title, form, status, button, intro) => {
      const user = userEvent.setup()
      stubGate(status)
      render(<WorkspaceGate state={form === 'unlock' ? LOCKED_ENCRYPTED_WORKSPACE : UNINITIALIZED} onUnlocked={vi.fn()} />)
      if (form === 'create') await toPasswordStep(user)
      const sheet = await openSheet(user)
      if (button) expect(await within(sheet).findByRole('button', { name: IMPORT })).toBeVisible()
      else expect(await within(sheet).findByText(NOT_A_DRIVE_TEXT)).toBeVisible()
      expect(within(sheet).queryByRole('button', { name: IMPORT }) !== null).toBe(button)
      expect(within(sheet).queryByText(INTRO) !== null).toBe(intro)
    })

    // Record §3.7: when no import can run here one line stands in the button's place, the first in the import's own
    // order, its help open, with its reference; no intro then. This tree's build embeds no key: UPD-NOT-AVAILABLE, a
    // drive cause behind it changing nothing. UPD-IN-PROGRESS shows its approved text and help (rulings-1 Q5), before the
    // drive check's text.
    it.each<[string, UpdatesStatus, string, string]>([
      [
        'UPD-NOT-AVAILABLE',
        updatesStatus({ available: false, drive: preparedDrive({ inProgress: true }) }),
        'This copy of HilbertRaum can’t install update files.',
        'To get a newer version, download it from where you got this copy, and use the new download in place of this one.'
      ],
      [
        'UPD-IN-PROGRESS',
        updatesStatus({ drive: preparedDrive({ inProgress: true, sweeping: true }) }),
        'An update of this drive was started and isn’t finished yet. It has to be finished first.',
        'Choose Continue the update. You can also quit HilbertRaum and double-click Start HilbertRaum on the drive: that ' +
          'continues the update too.'
      ]
    ])('%s stands in the sheet in the button’s place, its help open', async (code, status, text, help) => {
      const user = userEvent.setup()
      stubGate(status)
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      const sheet = await openSheet(user)
      expect(await within(sheet).findByText(text)).toBeVisible()
      expect(within(sheet).getByText(help)).toBeVisible()
      expect(within(sheet).getByText(`Reference: ${code}`)).toBeInTheDocument()
      expect(within(sheet).queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
      expect(within(sheet).queryByText(INTRO)).not.toBeInTheDocument()
      expect(within(sheet).queryByText(SWEEPING)).not.toBeInTheDocument()
    })

    // Record §3.5 "The sweep's notice, once", §3.7, §5.7: the unlock screen's one notice in PR-6b is code 29, first in
    // the sheet, its help closed, closed with Dismiss. It counts as shown when the sheet renders it (the claim Home
    // shares, T6.4b), never at the gate's mount: an unlock without the sheet still meets it on Home (AppLock.test.tsx's
    // <App /> row). The one row of this file whose status carries code 29: the claim lasts the module's life.
    it('code 29 shows first in the sheet, help closed, closed with Dismiss; the sheet’s render claims it', async () => {
      const user = userEvent.setup()
      const reads = stubGate(updatesStatus({ drive: preparedDrive({ notice: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} } }) }))
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      await waitFor(() => expect(reads).toHaveBeenCalled())
      await act(async () => {})
      expect(screen.queryByText(DAMAGED_TEXT)).not.toBeInTheDocument()

      const sheet = await openSheet(user)
      const notice = await within(sheet).findByText(DAMAGED_TEXT)
      expect(notice).toBeVisible()
      expect(within(sheet).getByText('What you can do')).toBeVisible()
      expect(within(sheet).getByText(/^If you no longer have the update file/)).not.toBeVisible()
      expect(within(sheet).getByText('Reference: UPD-FILE-DAMAGED-ON-DRIVE')).toBeInTheDocument()
      expect(notice.compareDocumentPosition(within(sheet).getByText(INTRO)) & FOLLOWS).toBeTruthy()
      // The sheet's render claimed it for this start, so Home shows it no more.
      expect(claimDamagedNotice()).toBe(false)

      await user.click(within(sheet).getByRole('button', { name: 'Dismiss' }))
      expect(within(sheet).queryByText(DAMAGED_TEXT)).not.toBeInTheDocument()
      expect(within(sheet).getByRole('button', { name: IMPORT })).toBeVisible()
    })

    // Record §5.7 (per place), §8.4: the unlock screen shows no reminder and no code 33, though this status gives both
    // in Settings → Updates (a build six years old, a policy file that does not read).
    it('the sheet shows no reminder and no policy-file notice', async () => {
      const user = userEvent.setup()
      stubGate(
        updatesStatus({
          buildDate: '2020-01-15T08:00:00Z',
          drive: preparedDrive({ policy: { install: 'allowed', maxVersion: null, file: 'unreadable' } })
        })
      )
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      const sheet = await openSheet(user)
      await within(sheet).findByRole('button', { name: IMPORT })
      expect(within(sheet).queryByText(/^Reference: UPD-/)).not.toBeInTheDocument()
    })
  })

  describe('one import state per screen', () => {
    // The gate reads the status at mount and hands one state to the banner and the sheet: the sheet reads nothing of its
    // own, and a run started in the banner shows in the sheet though main has not reported it yet, the opening's read
    // included. T8.8a fix round 1, K1 (the owner's rule; reviews r3 F1/F3): the gate's one state is read again when the
    // sheet opens. _Was:_ "opening the sheet reads nothing again", the reads counted 1 after the first opening.
    it('a run started in the banner shows in the sheet; the sheet reads nothing of its own', async () => {
      const user = userEvent.setup()
      const importFile = vi.fn(() => new Promise<ImportFileAnswer>(() => {}))
      const { reads } = await refuse(user, 'unlock', 'workspace_newer', OFFERED, { updatesImportFile: importFile })
      const banner = await findBannerBox()
      let sheet = await openSheet(user)
      expect(await within(sheet).findByRole('button', { name: IMPORT })).toBeVisible()
      await waitFor(() => expect(reads, 'the mount\u{2019}s read and the opening\u{2019}s').toHaveBeenCalledTimes(2))
      await closeSheet(user, sheet)

      await user.click(within(banner).getByRole('button', { name: IMPORT }))
      expect(await within(banner).findByText(CHECKING)).toBeInTheDocument()
      sheet = await openSheet(user)
      expect(await within(sheet).findByText(CHECKING)).toBeVisible()
      expect(within(sheet).getByRole('button', { name: 'Cancel' })).toBeVisible()
      // T6.9b F1a (ruling G4): the sheet's import button stands during the run, marked disabled.
      expect(within(sheet).getByRole('button', { name: IMPORT })).toHaveAttribute('aria-disabled', 'true')
      expect(importFile).toHaveBeenCalledTimes(1)
    })

    // Rulings Q7: the drive check's text shows once per screen, beside the first import control in reading order: the
    // banner's while the sheet is closed; the sheet's while it is open (the page behind it is out of the reading order).
    it('the drive check’s text shows once: in the banner, then in the open sheet only, then in the banner again', async () => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', updatesStatus({ drive: preparedDrive({ sweeping: true }) }))
      const banner = await findBannerBox()
      expect(await within(banner).findByText(SWEEPING)).toBeInTheDocument()
      expect(screen.getAllByText(SWEEPING)).toHaveLength(1)

      const sheet = await openSheet(user)
      expect(await within(sheet).findByText(SWEEPING)).toBeVisible()
      expect(screen.getAllByText(SWEEPING)).toHaveLength(1)

      await closeSheet(user, sheet)
      expect(within(banner).getByText(SWEEPING)).toBeInTheDocument()
      expect(screen.getAllByText(SWEEPING)).toHaveLength(1)
    })
  })

  describe('the start-failure card (record §3.4, W-82)', () => {
    // Q6: the import stands in the card's banner for the cause `other`, and for a cause the gate does not know, read as
    // `other` in every respect; the card's own "Copy details for support" stays as it is (B8).
    it.each(['other', 'a_cause_from_a_newer_main', 'toString'])('for %s the card’s banner holds the import', async (cause) => {
      stubGate(OFFERED)
      render(<WorkspaceGate state={failedStart(cause)} onUnlocked={vi.fn()} />)
      expect(await within(await findBannerBox()).findByRole('button', { name: IMPORT })).toBeEnabled()
      expect(screen.getByRole('button', { name: t('en', 'gate.startFailed.copyDetails') })).toBeInTheDocument()
    })

    // B5: only the cause `other` reads the update status; a card for a drive that can't be written or is full reads
    // nothing of it and offers no import.
    it.each(['drive_not_writable', 'drive_full'])('for %s the card reads no update status and offers no import', async (cause) => {
      const reads = stubGate(OFFERED)
      render(<WorkspaceGate state={failedStart(cause)} onUnlocked={vi.fn()} />)
      await waitFor(() => expect(screen.getByRole('alert')).not.toBeEmptyDOMElement())
      await act(async () => {})
      expect(reads).not.toHaveBeenCalled()
      expect(screen.queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
    })

    // B9: the failure state carries no app version; the address in UPD-NOT-A-DRIVE's help takes the running version
    // from the update status.
    it('the line in the button’s place names the running version from the update status', async () => {
      stubGate(updatesStatus({ runningVersion: '0.1.66' }))
      render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
      const region = await findBannerBox()
      expect(await within(region).findByText(NOT_A_DRIVE_TEXT)).toBeVisible()
      expect(
        within(region).getByText(
          'If you have such a drive, quit this copy and double-click Start HilbertRaum on the drive, then install the ' +
            'update there. Otherwise, download the new version from https://hilbertraum.ai/updates/from/0.1.66 and use ' +
            'it in place of this copy.'
        )
      ).toBeVisible()
    })

    // B7: when the failure state could not register the update channels, each rejects with Electron's "No handler
    // registered for 'updates:…'". Every rejection, whatever its text, is the generic failure, never the message.
    it.each<[string, Partial<PreloadApi>, boolean]>([
      ['no update channel answers (the status read is refused)', { updatesStatus: noHandler('status') }, false],
      ['the import channel is refused', { updatesStatus: vi.fn(async () => OFFERED), updatesImportFile: noHandler('importFile') }, true]
    ])('%s: the generic failure, never the message', async (_title, over, click) => {
      const user = userEvent.setup()
      stubApi({ ...afterUpdateQuiet(), ...over })
      render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
      const region = await findBannerBox()
      if (click) await user.click(await within(region).findByRole('button', { name: IMPORT }))
      expect(await within(region).findByText(FAILED)).toBeInTheDocument()
      expect(document.body.textContent).not.toContain('No handler registered')
    })
  })

  // App-update T6.10a (W-16; record §3.5 "A second `importFile` while one runs", §3.7, §8.3; sheet R1, R5, R6, Q7, Q9,
  // Q15): "Copy update details for support" at the sheet's foot (no reference), with what the details hold and on a Kit
  // the contact line; inside "Details for support" of a notice in the failure banner (its code as the reference, its line
  // with no live role: the banner announces it); the pending call shared by the banner and the sheet; and on the
  // start-failure card, beside the card's own "Copy details for support", each button copying its own text.
  describe('Copy update details for support (app-update T6.10a)', () => {
    afterEach(() => __resetSupportCopyForTests())

    const COPY = 'Copy update details for support'
    const WHAT =
      'The details are plain text in English: the reference of the message you copy them from, if any; the versions of ' +
      'HilbertRaum and of this computer’s system; the HilbertRaum versions on this drive and the state of its Start ' +
      'HilbertRaum files; the end of this drive’s support period and its policy for updates; whether an update is ' +
      'prepared or unfinished, and how the last update attempts ended; this drive’s free space and whether it can be ' +
      'written to; and the last lines of the update log (starts, unlock attempts and update steps, with their times). ' +
      'The log lines and the results come from files on this drive. What this version of HilbertRaum itself writes, ' +
      'there and in the rest of the details, contains no file paths, no user or computer name, and none of your ' +
      'documents, chats or passwords. Another program or a person may have written into those files too: HilbertRaum ' +
      'removes the user names and folders of this computer that it recognizes from their lines, as well as it can, but ' +
      'parts of a path, a file name or a name can remain.'
    const CONTACT = 'Paste them into a message to support: support@hilbertraum.ai'
    const COPIED = t('en', 'diag.copied')
    const BLOCK = 'HilbertRaum support details\nReference: none\n'
    const DETAILS: SupportDetailsAnswer = { kind: 'details', text: BLOCK }

    /** Every live role or attribute inside an element, as the B3 rows read them. */
    const liveInside = (el: HTMLElement): Array<string | null> =>
      Array.from(el.querySelectorAll('[role], [aria-live]'), (n) => n.getAttribute('aria-live') ?? n.getAttribute('role'))

    it.each([
      ['on a Kit', true],
      ['elsewhere', false]
    ])('the sheet’s foot, %s: the button with no reference after the import, what the details hold, the contact line on a Kit only', async (_where, kit) => {
      const user = userEvent.setup()
      const details = vi.fn(async () => DETAILS)
      const copyToClipboard = vi.fn(async () => true)
      stubGate(updatesStatus({ drive: preparedDrive(kit ? { supportEnd: { state: 'month', month: '2031-12' } } : {}) }), {
        updatesSupportDetails: details,
        copyToClipboard
      })
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      const sheet = await openSheet(user)
      const button = await within(sheet).findByRole('button', { name: IMPORT })
      const copy = within(sheet).getByRole('button', { name: COPY })
      const what = within(sheet).getByText(WHAT)
      expect(button.compareDocumentPosition(copy) & FOLLOWS).toBeTruthy()
      expect(copy.compareDocumentPosition(what) & FOLLOWS).toBeTruthy()
      expect(within(sheet).queryByText(CONTACT) !== null).toBe(kit)

      await user.click(copy)
      expect(details.mock.calls).toEqual([[]])
      expect(await within(sheet).findByText(COPIED)).toHaveAttribute('role', 'status')
      expect(copyToClipboard).toHaveBeenCalledWith(BLOCK)
      await closeSheet(user, sheet)
    })

    // Q9, B3 (#436): the line in the button's place inside the failure banner carries the button with its own code.
    // T6.9b F1a (ruling G2; T6.8's A3: the copy re-read the whole failure twice): the notice stands in the banner's box,
    // outside its alert region, so the press's result lands in the copy line's own status region, as everywhere else,
    // and the alert keeps the failure's text alone.
    it('a notice in the failure banner holds the button with its code; its result lands in its own status line, outside the alert', async () => {
      const user = userEvent.setup()
      const details = vi.fn(async () => DETAILS)
      await refuse(user, 'unlock', 'workspace_newer', updatesStatus(), {
        updatesSupportDetails: details,
        copyToClipboard: vi.fn(async () => true)
      })
      const region = errorRegion()
      const box = await findBannerBox()
      await within(box).findByText(NOT_A_DRIVE_TEXT)
      await user.click(within(box).getByRole('button', { name: COPY }))
      expect(details.mock.calls).toEqual([[{ reference: 'UPD-NOT-A-DRIVE' }]])
      expect(await within(box).findByText(COPIED)).toHaveAttribute('role', 'status')
      expect(liveInside(region)).toEqual([])
      expect(region).not.toHaveTextContent(COPIED)
      expect(errorRegion()).toBe(region)
    })

    // Q7 and rulings Q7 (T6.5): the banner and the sheet share the window's pending call; the drive check's text shows
    // once, beside the first import button in reading order (the sheet's while it is open, the banner's once it closes).
    it('while the call has not answered, the sheet’s import button is disabled with the text beside it; then the banner’s', async () => {
      const user = userEvent.setup()
      const held = deferred<SupportDetailsAnswer>()
      await refuse(user, 'unlock', 'workspace_newer', OFFERED, {
        updatesSupportDetails: vi.fn(() => held.promise),
        copyToClipboard: vi.fn(async () => true)
      })
      const banner = await findBannerBox()
      const bannerButton = await within(banner).findByRole('button', { name: IMPORT })
      const sheet = await openSheet(user)
      const sheetButton = await within(sheet).findByRole('button', { name: IMPORT })
      await user.click(within(sheet).getByRole('button', { name: COPY }))

      expect(sheetButton).toBeDisabled()
      expect(bannerButton).toBeDisabled()
      // T6.9b F1a (ruling G3): the pressed copy button keeps the focus, marked disabled.
      expect(within(sheet).getByRole('button', { name: COPY })).toHaveAttribute('aria-disabled', 'true')
      await copyCallWaited()
      expect(screen.getAllByText(SWEEPING)).toHaveLength(1)
      expect(sheetButton.compareDocumentPosition(within(sheet).getByText(SWEEPING)) & FOLLOWS).toBeTruthy()

      await closeSheet(user, sheet)
      expect(bannerButton).toBeDisabled()
      expect(within(banner).getByText(SWEEPING)).toBeInTheDocument()
      expect(screen.getAllByText(SWEEPING)).toHaveLength(1)
      // T6.9b F1a (ruling G2): the box holds its alert region and the import's own polite region, nothing else live.
      expect(liveInside(banner)).toEqual(['assertive', 'status'])

      held.resolve(DETAILS)
      await waitFor(() => expect(bannerButton).toBeEnabled())
      expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
    })

    // R6, B8: the card's own "Copy details for support" keeps copying the session's log lines into the card's one status
    // line; the update notice in its banner copies the block into the banner. Two buttons, two labels, two contents.
    it('the start-failure card: its own button copies the log lines, the banner’s notice the block', async () => {
      const user = userEvent.setup()
      const details = vi.fn(async () => DETAILS)
      const getLogTail = vi.fn(async () => ['first line', 'the failure line'])
      const copyToClipboard = vi.fn(async () => true)
      stubApi({ ...afterUpdateQuiet(), updatesStatus: vi.fn(async () => updatesStatus()), getLogTail, copyToClipboard, updatesSupportDetails: details })
      render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
      const region = await findBannerBox()
      await within(region).findByText(NOT_A_DRIVE_TEXT)
      const cardCopy = screen.getByRole('button', { name: t('en', 'gate.startFailed.copyDetails') })
      const cardStatus = within(cardCopy.parentElement as HTMLElement).getByRole('status')

      await user.click(cardCopy)
      await waitFor(() => expect(cardStatus).toHaveTextContent(COPIED))
      expect(copyToClipboard.mock.calls).toEqual([['first line\nthe failure line']])
      expect(details).not.toHaveBeenCalled()

      await user.click(within(region).getByRole('button', { name: COPY }))
      expect(details.mock.calls).toEqual([[{ reference: 'UPD-NOT-A-DRIVE' }]])
      expect(await within(region).findByText(COPIED)).toBeInTheDocument()
      expect(copyToClipboard.mock.calls).toEqual([['first line\nthe failure line'], [BLOCK]])
      expect(getLogTail).toHaveBeenCalledTimes(1)
      // T6.9b F1a: in reading order the import's own region (silent here), the notice's copy line and the card's line,
      // each copy said in its own line.
      expect(screen.getAllByRole('status').map((el) => el.textContent)).toEqual(['', COPIED, COPIED])
    })
  })

  // App-update T6.9b F1a (T6.8's A1, A2, A3; review-4 D-1, D-2, m-1; rulings G2, G4, G5): the banner's import control has
  // a polite region of its own, beside the alert region, never inside it: the failure is said once, by the alert, and the
  // import's states and answers by the region, in approved texts ("prepared" in the card's two lines). After a prepared
  // update the banner shows the card's two lines as one plain line under the button: on the start-failure card it is the
  // only place the update shows. While the sheet is open its own region speaks and the banner's says nothing.
  describe('what a screen reader hears from the banner, and where the focus goes (T6.9b F1a)', () => {
    const PREPARED = ['Prepared update', 'Version 0.2.0 of HilbertRaum']
    const FACTS = { version: '0.2.0', issued: null, summary: null }
    const NOT_GENUINE_TEXT =
      'This file’s signature is not valid, so HilbertRaum can’t confirm that it is a genuine HilbertRaum update. Nothing ' +
      'was installed. Your workspace is unchanged.'

    /** The one polite region of a place: the visually hidden status element inside `container`. */
    function regionIn(container: HTMLElement): HTMLElement {
      const regions = container.querySelectorAll<HTMLElement>('[role="status"].sr-only')
      expect(regions).toHaveLength(1)
      return regions[0]!
    }
    /** What a region says: one entry per element it holds (two for "prepared"). */
    const saidIn = (region: HTMLElement): string[] => Array.from(region.children, (el) => el.textContent ?? '')

    it.each<[string, (user: User, over: Partial<PreloadApi>) => Promise<void>]>([
      ['the unlock card', async (user, over) => void (await refuse(user, 'unlock', 'workspace_newer', OFFERED, over))],
      [
        'the start-failure card',
        async (_user, over) => {
          stubApi({ ...afterUpdateQuiet(), ...over })
          render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
          await act(async () => {}) // the status read answers inside act
        }
      ]
    ])('%s: the alert says the failure alone; the banner’s region says the run and “prepared”, which one plain line under the button shows', async (_card, reach) => {
      const user = userEvent.setup()
      let current = OFFERED
      const answer = deferred<ImportFileAnswer>()
      await reach(user, { updatesStatus: vi.fn(async () => current), updatesImportFile: vi.fn(() => answer.promise) })
      const box = await findBannerBox()
      const alert = errorRegion()
      const failure = alert.textContent
      const button = await within(box).findByRole('button', { name: IMPORT })
      const region = regionIn(box)
      expect(region).toBeEmptyDOMElement()

      await user.click(button)
      await waitFor(() => expect(saidIn(region)).toEqual([CHECKING]))
      current = updatesStatus({ drive: preparedDrive(), import: { state: 'copying', done: 1, total: 4, update: FACTS, notices: [] } })
      await waitFor(() => expect(saidIn(region)).toEqual(['Copying the update to this drive and checking it… 25%']))
      current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.2.0' } }) })
      answer.resolve({ kind: 'staged', update: FACTS, notices: [] })
      await waitFor(() => expect(saidIn(region)).toEqual(PREPARED))

      const line = within(box).getByText('Prepared update').closest('p') as HTMLElement
      expect(line).toHaveTextContent(/^Prepared update Version 0\.2\.0 of HilbertRaum$/)
      expect(line).not.toHaveAttribute('role')
      expect(button.compareDocumentPosition(line) & FOLLOWS).toBeTruthy()
      // The alert is the same element, still holding the failure's text alone; the button kept the focus.
      expect(errorRegion()).toBe(alert)
      expect(alert.childElementCount).toBe(0)
      expect(alert.textContent).toBe(failure)
      expect(document.activeElement).toBe(button)
    })

    it('while the sheet is open its own region speaks, and the banner’s says nothing, then or after', async () => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', OFFERED, {
        updatesImportFile: vi.fn(() => new Promise<ImportFileAnswer>(() => {}))
      })
      const bannerRegion = regionIn(await findBannerBox())
      const sheet = await openSheet(user)
      await user.click(await within(sheet).findByRole('button', { name: IMPORT }))
      await waitFor(() => expect(saidIn(regionIn(sheet))).toEqual([CHECKING]))
      expect(bannerRegion).toBeEmptyDOMElement()
      await closeSheet(user, sheet)
      // Three animation frames: a region speaks two frames after a change.
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      })
      expect(bannerRegion).toBeEmptyDOMElement()
    })

    it('a refusal in the banner: its region says the refusal, and the refusal’s ✕ hands the focus to the banner’s import button', async () => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', OFFERED, {
        updatesImportFile: vi.fn(async () => ({ kind: 'refused' as const, refusal: { code: 'UPD-NOT-GENUINE' as const, params: {} } }))
      })
      const box = await findBannerBox()
      const button = within(box).getByRole('button', { name: IMPORT })
      await user.click(button)
      const notice = (await within(box).findByText(NOT_GENUINE_TEXT)).closest('.banner') as HTMLElement
      await waitFor(() => expect(saidIn(regionIn(box))).toEqual([NOT_GENUINE_TEXT]))
      expect(errorRegion()).not.toContainElement(notice)

      await user.click(within(notice).getByRole('button', { name: 'Dismiss' }))
      expect(within(box).queryByText(NOT_GENUINE_TEXT)).not.toBeInTheDocument()
      expect(document.activeElement).toBe(button)
    })
  })

  // App-update T6.9b F1b (the disposition's F1b rows: lens 4 m-6 and m-7, lens 1 m-7 (6); record §3.4 (i), §3.7).
  describe('the banner’s import: a password sent again, the reasons that offer it, what it holds (T6.9b F1b)', () => {
    const FACTS = { version: '0.2.0', issued: null, summary: null }
    const CHOOSING = 'Choose the update file in the window that opened.'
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
    const IN_FUTURE_TEXT = 'This update file is dated May 3, 2027. According to this computer’s date, that is in the future.'

    // Lens 4 m-6: sending the password again cleared the failure and with it the banner's control, while its run went on
    // in main; a wrong password then offered none (record §3.4 (i)), so the run and its answer showed only in the sheet.
    // While the gate's import state holds a run or an answer, the control stays on the card: the same control, through
    // the submit and after the next failure.
    it('a password sent again while the banner’s run goes: the run and then its answer stay on the card', async () => {
      const user = userEvent.setup()
      let current = OFFERED
      const answer = deferred<ImportFileAnswer>()
      const unlock = vi
        .fn<PreloadApi['unlockWorkspace']>()
        .mockResolvedValueOnce({ ok: false, reason: 'workspace_newer', message: 'main’s text' })
        .mockResolvedValueOnce({ ok: false, reason: 'wrong_password', message: 'main’s text' })
      stubGate(() => current, { unlockWorkspace: unlock, updatesImportFile: vi.fn(() => answer.promise) })
      render(<WorkspaceGate state={{ ...LOCKED_ENCRYPTED_WORKSPACE, appVersion: APP_VERSION }} onUnlocked={vi.fn()} />)
      await user.type(screen.getByPlaceholderText('Password'), 'nope')
      await user.click(screen.getByRole('button', { name: /^unlock$/i }))
      const button = await within(await findBannerBox()).findByRole('button', { name: IMPORT })
      await user.click(button)
      current = updatesStatus({ drive: preparedDrive(), import: { state: 'choosing' } })
      expect(await screen.findByText(CHOOSING)).toBeVisible()

      await user.type(screen.getByPlaceholderText('Password'), 'again')
      await user.click(screen.getByRole('button', { name: /^unlock$/i }))
      await waitFor(() => expect(errorRegion()).toHaveTextContent(t('en', 'main.workspace.wrongPassword')))
      const box = await findBannerBox()
      expect(within(box).getByText(CHOOSING)).toBeVisible()
      expect(within(box).getByRole('button', { name: 'Cancel' })).toBeVisible()
      expect(within(box).getByRole('button', { name: IMPORT })).toBe(button)

      current = OFFERED
      answer.resolve({ kind: 'refused', refusal: { code: 'UPD-NOT-GENUINE', params: {} } })
      expect(await within(box).findByText(NOT_GENUINE_TEXT)).toBeVisible()
      expect(unlock).toHaveBeenCalledTimes(2)
    })

    // Lens 1 m-7 (6), record §3.4 (i): the banner offers the import for the failures an update can fix, and for no other
    // reason an unlock can fail with (the closed list: the keys of UNLOCK_FAILURE_KEYS, typed by every reason). T7.9 part B:
    // `older_than_drive` shows no banner at all (the gate reads the state again and shows the notice in place of the card;
    // its own rows in "the older-than-drive notice"), so it is the one key this row leaves out.
    const FIXABLE: readonly string[] = ['workspace_newer', 'vault_open_failed', 'workspace_schema_unreadable']
    it.each((Object.keys(UNLOCK_FAILURE_KEYS) as Array<Failure['reason']>).filter((reason) => reason !== 'older_than_drive'))(
      'unlock refused with %s: the banner offers the import only if an update can fix it',
      async (reason) => {
        const user = userEvent.setup()
        const { reads } = await refuse(user, 'unlock', reason, OFFERED)
        await waitFor(() => expect(reads).toHaveBeenCalled())
        await act(async () => {})
        expect(within(await findBannerBox()).queryByRole('button', { name: IMPORT }) !== null).toBe(FIXABLE.includes(reason))
      }
    )

    // Lens 4 m-7 (#436, record §3.7): a refused file, the old-file question and a warning in the banner's box carry no live
    // role of their own: the box's live elements are its alert region, the import's region and the notice's copy line.
    it.each<[string, ImportFileAnswer | null, UpdatesStatus, string]>([
      ['a refused file', { kind: 'refused', refusal: { code: 'UPD-NOT-GENUINE', params: {} } }, OFFERED, NOT_GENUINE_TEXT],
      ['the old-file question', OLD_FILE, OFFERED, OLD_FILE_TEXT],
      [
        'a warning while the update is copied',
        null,
        updatesStatus({
          drive: preparedDrive(),
          import: {
            state: 'copying',
            done: 1,
            total: 4,
            update: FACTS,
            notices: [{ code: 'UPD-ISSUED-IN-FUTURE', params: { issued: '2027-05-03T00:00:00Z' } }]
          }
        }),
        IN_FUTURE_TEXT
      ]
    ])('%s in the banner carries no live role of its own', async (_title, answer, during, text) => {
      const user = userEvent.setup()
      let current = OFFERED
      await refuse(user, 'unlock', 'workspace_newer', OFFERED, {
        updatesStatus: vi.fn(async () => current),
        updatesImportFile: vi.fn(() => (answer === null ? new Promise<ImportFileAnswer>(() => {}) : Promise.resolve(answer)))
      })
      const box = await findBannerBox()
      await user.click(within(box).getByRole('button', { name: IMPORT }))
      current = during
      expect(await within(box).findByText(text)).toBeVisible()
      expect(liveIn(box)).toEqual(['assertive', 'status', 'status'])
    })

    // Lens 4 m-7: one primary per view, and on the card it is the unlock: the banner's import button and the question's
    // "Use this file anyway" are the default (secondary) buttons there.
    it('the banner’s import button and the question’s “Use this file anyway” are secondary buttons', async () => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', OFFERED, { updatesImportFile: vi.fn(async () => OLD_FILE) })
      const box = await findBannerBox()
      const button = within(box).getByRole('button', { name: IMPORT })
      expect(button.className).toBe('btn')
      await user.click(button)
      const useIt = await within(box).findByRole('button', { name: 'Use this file anyway' })
      expect(useIt.className).toBe('btn')
      expect(button).not.toHaveClass('primary')
    })

    // Lens 4 m-7, copy deck UX-10: "You can keep working while this runs." is Settings' line; the unlock screen's sheet
    // never shows it.
    it('a copying run in the sheet shows no “You can keep working while this runs.”', async () => {
      const user = userEvent.setup()
      stubGate(updatesStatus({ drive: preparedDrive(), import: { state: 'copying', done: 1, total: 4, update: FACTS, notices: [] } }))
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      const sheet = await openSheet(user)
      expect(await within(sheet).findByText('Copying the update to this drive and checking it… 25%')).toBeVisible()
      expect(within(sheet).queryByText('You can keep working while this runs.')).not.toBeInTheDocument()
    })

    // Lens 4 (its "Also" line), rulings Q4: an update prepared from the banner shows the answer's facts on the sheet's
    // card too, not only the version the status carries. The run reports no `copying`, so the answer alone has them.
    it('an update prepared from the banner: the sheet’s card shows the answer’s date and summary', async () => {
      const user = userEvent.setup()
      let current = OFFERED
      await refuse(user, 'unlock', 'workspace_newer', OFFERED, {
        updatesStatus: vi.fn(async () => current),
        updatesImportFile: vi.fn(async () => {
          current = updatesStatus({ drive: preparedDrive({ staged: { version: '0.3.0' } }) })
          return {
            kind: 'staged' as const,
            update: { version: '0.3.0', issued: '2027-05-03T00:00:00Z', summary: 'Faster answers from long documents.' },
            notices: []
          }
        })
      })
      const box = await findBannerBox()
      await user.click(within(box).getByRole('button', { name: IMPORT }))
      expect(await within(box).findByText('Prepared update')).toBeVisible()
      const sheet = await openSheet(user)
      const card = (await within(sheet).findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
      expect(within(card).getByText('Date of this update: May 3, 2027')).toBeVisible()
      expect(within(card).getByText('Faster answers from long documents.')).toBeVisible()
    })
  })

  // App-update T7.1 part C (docs/app-updates.md §5.7 "Where the offers show", the gate's rows; §11.3 the start-failure
  // card's limit; offers/offers.json `places` rows 2, 3 and 6; rulings Q10, Q12): "Restart and update" in the prepared
  // update's card of the unlock screen's sheet (the create form's sheet too), on the start-failure card under the
  // import's plain line with the help that names Settings → Updates, never in the unlock or create card's banner; the
  // call's progress and answer where the button was pressed, said by the front place only.
  describe('“Restart and update” at the gate (T7.1 part C)', () => {
    afterEach(() => __resetSupportCopyForTests())

    const READY = updatesStatus({ drive: readyDrive('0.2.0') })
    const RESTART = 'Restart and update'
    const READY_TEXT = 'Version 0.2.0 of HilbertRaum is prepared on this drive. To install it, choose Restart and update.'
    const READY_HELP =
      'Before anything is installed, HilbertRaum checks the prepared update and tells you what happens next. If you ' +
      'don’t want this update, choose Don’t install this update: the prepared update is then removed from this drive, ' +
      'and your update file isn’t changed.'
    const READY_HELP_NO_DISCARD =
      'Before anything is installed, HilbertRaum checks the prepared update and tells you what happens next. If you ' +
      'don’t want this update, you can remove it in Settings → Updates (or, before you unlock, under Updates and help): ' +
      'choose Don’t install this update there.'
    const DISCARD = 'Don’t install this update'
    const RESTART_FAILED = 'The update can’t be started right now. Start HilbertRaum again, then try once more.'
    const NOT_DRIVE_APP_TEXT =
      'This copy of HilbertRaum isn’t the one that Start HilbertRaum on this drive opens, so it can’t install the update. ' +
      'Nothing was changed.'
    const rehash = (pct: number): string => `Checking the prepared update… ${pct}%`
    const CHECKS = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 500, total: 1000 } })

    function regionIn(container: HTMLElement): HTMLElement {
      const regions = container.querySelectorAll<HTMLElement>('[role="status"].sr-only')
      expect(regions).toHaveLength(1)
      return regions[0]!
    }
    const saidIn = (region: HTMLElement): string[] => Array.from(region.children, (el) => el.textContent ?? '')
    const threeFrames = (): Promise<void> =>
      act(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      })
    const startFailureCard = (): void => {
      render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
    }

    it('the unlock screen’s sheet: the prepared update’s card holds the offer, with the card’s help, beside “Don’t install this update”', async () => {
      const user = userEvent.setup()
      stubGate(READY)
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      await act(async () => {})
      const sheet = await openSheet(user)
      const card = (await within(sheet).findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
      expect(within(card).getByText(READY_TEXT)).toBeVisible()
      expect(within(card).getByText(READY_HELP).closest('details')).not.toHaveAttribute('open')
      expect(within(card).queryByText(READY_HELP_NO_DISCARD)).not.toBeInTheDocument()
      expect(within(card).getByText('Reference: UPD-READY')).toBeInTheDocument()
      expect(within(card).getByRole('button', { name: RESTART })).toHaveAccessibleDescription(READY_TEXT)
      expect(within(card).getByRole('button', { name: DISCARD })).toBeEnabled()
    })

    it('the start-failure card: “Restart and update” in the banner’s box after the import, the help that names Settings, the reference; no “Don’t install this update”', async () => {
      stubGate(READY)
      startFailureCard()
      const box = await findBannerBox()
      const restart = await within(box).findByRole('button', { name: RESTART })
      const importButton = within(box).getByRole('button', { name: IMPORT })
      expect(importButton.compareDocumentPosition(restart) & FOLLOWS).toBeTruthy()
      expect(within(box).getByText(READY_TEXT)).toBeVisible()
      expect(within(box).getByText(READY_HELP_NO_DISCARD).closest('details')).not.toHaveAttribute('open')
      expect(within(box).queryByText(READY_HELP)).not.toBeInTheDocument()
      expect(within(box).getByText('Reference: UPD-READY')).toBeInTheDocument()
      expect(restart).toHaveAccessibleDescription(READY_TEXT)
      expect(restart).not.toHaveClass('primary')
      expect(screen.getByRole('alert')).not.toContainElement(restart)
      expect(screen.queryByRole('button', { name: DISCARD })).not.toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Prepared update' })).not.toBeInTheDocument()
      // No live element of its own: the box keeps its alert region and the import's polite region.
      expect(liveIn(box)).toEqual(['assertive', 'status'])
    })

    it('the start-failure card: after this window’s import prepared an update, the offer stands under the plain line', async () => {
      const user = userEvent.setup()
      let current = OFFERED
      stubGate(() => current, {
        updatesImportFile: vi.fn(async (): Promise<ImportFileAnswer> => {
          current = READY
          return { kind: 'staged', update: { version: '0.2.0', issued: null, summary: null }, notices: [] }
        })
      })
      startFailureCard()
      const box = await findBannerBox()
      expect(within(box).queryByRole('button', { name: RESTART })).not.toBeInTheDocument()
      await user.click(await within(box).findByRole('button', { name: IMPORT }))
      const line = (await within(box).findByText('Prepared update')).closest('p') as HTMLElement
      const restart = await within(box).findByRole('button', { name: RESTART })
      expect(line.compareDocumentPosition(restart) & FOLLOWS).toBeTruthy()
      expect(screen.getAllByText(READY_TEXT)).toHaveLength(1)
    })

    it.each(['unlock', 'create'] as const)('the %s card’s banner holds the import and no offer; its sheet’s card holds the one offer', async (form) => {
      const user = userEvent.setup()
      await refuse(user, form, 'workspace_newer', READY)
      const box = await findBannerBox()
      expect(await within(box).findByRole('button', { name: IMPORT })).toBeEnabled()
      expect(within(box).queryByRole('button', { name: RESTART })).not.toBeInTheDocument()
      // T7.9 part C (record §5.7 "The unlock card", offers.json `places`): the unlock card's notice place holds the offer,
      // outside the banner; the create form has no such place. _Was:_ no READY_TEXT on the card, and one in the page
      // with the sheet open (T7.1 part C, when the card had no notice place).
      const card = errorRegion().closest('form') as HTMLElement
      expect(within(card).queryAllByText(READY_TEXT)).toHaveLength(form === 'unlock' ? 1 : 0)
      expect(within(box).queryByText(READY_TEXT)).not.toBeInTheDocument()
      const sheet = await openSheet(user)
      expect(await within(sheet).findByRole('button', { name: RESTART })).toBeVisible()
      expect(within(sheet).getAllByText(READY_TEXT)).toHaveLength(1)
    })

    it('a press on the start-failure card: the check and its answer stand in the banner’s box; kind 1 hands the focus to the import button', async () => {
      const user = userEvent.setup()
      let current = READY
      const answer = deferred<HandoffAnswer>()
      const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => answer.promise)
      stubGate(() => current, { updatesHandoff: handoff })
      startFailureCard()
      const box = await findBannerBox()
      await user.click(await within(box).findByRole('button', { name: RESTART }))
      expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }]])
      current = CHECKS
      expect(await within(box).findByText(rehash(50))).toBeVisible()
      expect(within(box).getByRole('button', { name: 'Cancel' })).toBeVisible()
      expect(screen.getByRole('alert')).not.toContainElement(within(box).getByText(rehash(50)))

      current = OFFERED
      answer.resolve({ kind: 'refused', refusal: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} }, recheck: false })
      expect(await within(box).findByText(DAMAGED_TEXT)).toBeVisible()
      await waitFor(() => expect(within(box).queryByRole('button', { name: RESTART })).not.toBeInTheDocument())
      expect(document.activeElement).toBe(within(box).getByRole('button', { name: IMPORT }))
    })

    it('the hand-off channel refused (no handler, B7’s twin): updates.restart.failed in the banner’s box, never the message', async () => {
      const user = userEvent.setup()
      stubGate(READY, { updatesHandoff: noHandler('handoff') })
      startFailureCard()
      const box = await findBannerBox()
      await user.click(await within(box).findByRole('button', { name: RESTART }))
      expect(await within(box).findByText(RESTART_FAILED)).toBeVisible()
      expect(within(box).queryByText(FAILED)).not.toBeInTheDocument()
      expect(document.body.textContent).not.toContain('No handler registered')
    })

    it('the start-failure card, a copy call pending, a line in the import button’s place: “Restart and update” is disabled, the drive check’s text shows once, after it', async () => {
      const user = userEvent.setup()
      const held = deferred<SupportDetailsAnswer>()
      stubGate(updatesStatus({ drive: readyDrive('0.2.0', { policy: { install: 'managed', maxVersion: null, file: 'read' } }) }), {
        updatesSupportDetails: vi.fn(() => held.promise),
        copyToClipboard: vi.fn(async () => true)
      })
      startFailureCard()
      const box = await findBannerBox()
      const restart = await within(box).findByRole('button', { name: RESTART })
      await user.click(within(box).getByRole('button', { name: 'Copy update details for support' }))
      expect(restart).toBeDisabled()
      await copyCallWaited()
      const texts = screen.getAllByText(SWEEPING)
      expect(texts).toHaveLength(1)
      expect(restart.compareDocumentPosition(texts[0]!) & FOLLOWS).toBeTruthy()

      held.resolve({ kind: 'details', text: 'HilbertRaum support details\n' })
      await waitFor(() => expect(restart).toBeEnabled())
      expect(screen.queryByText(SWEEPING)).not.toBeInTheDocument()
    })

    it('a press in the sheet: the sheet’s region says the check and its answer, and the banner’s control behind it says nothing', async () => {
      const user = userEvent.setup()
      let current = READY
      const answer = deferred<HandoffAnswer>()
      await refuse(user, 'unlock', 'workspace_newer', READY, {
        updatesStatus: vi.fn(async () => current),
        updatesHandoff: vi.fn(() => answer.promise)
      })
      const bannerRegion = regionIn(await findBannerBox())
      const sheet = await openSheet(user)
      await user.click(await within(sheet).findByRole('button', { name: RESTART }))
      current = CHECKS
      await waitFor(() => expect(saidIn(regionIn(sheet))).toEqual([rehash(50)]))
      expect(bannerRegion).toBeEmptyDOMElement()

      current = READY
      answer.resolve({ kind: 'refused', refusal: { code: 'UPD-NOT-DRIVE-APP', params: {} }, recheck: false })
      await waitFor(() => expect(saidIn(regionIn(sheet))).toEqual([NOT_DRIVE_APP_TEXT]))
      const sheetPlace = sheet.querySelector('.update-import-place') as HTMLElement
      expect(within(sheetPlace).getByText(NOT_DRIVE_APP_TEXT)).toBeVisible()
      await threeFrames()
      expect(bannerRegion).toBeEmptyDOMElement()
    })

    it('a password sent again while main reports a hand-off: the banner’s import stays on the card', async () => {
      const user = userEvent.setup()
      const unlock = vi
        .fn<PreloadApi['unlockWorkspace']>()
        .mockResolvedValueOnce({ ok: false, reason: 'workspace_newer', message: 'main’s text' })
        .mockResolvedValueOnce({ ok: false, reason: 'wrong_password', message: 'main’s text' })
      stubGate(CHECKS, { unlockWorkspace: unlock })
      render(<WorkspaceGate state={{ ...LOCKED_ENCRYPTED_WORKSPACE, appVersion: APP_VERSION }} onUnlocked={vi.fn()} />)
      await user.type(screen.getByPlaceholderText('Password'), 'nope')
      await user.click(screen.getByRole('button', { name: /^unlock$/i }))
      expect(await within(await findBannerBox()).findByText(rehash(50))).toBeVisible()

      await user.type(screen.getByPlaceholderText('Password'), 'again')
      await user.click(screen.getByRole('button', { name: /^unlock$/i }))
      await waitFor(() => expect(errorRegion()).toHaveTextContent(t('en', 'main.workspace.wrongPassword')))
      const box = await findBannerBox()
      expect(within(box).getByText(rehash(50))).toBeVisible()
      expect(within(box).getByRole('button', { name: IMPORT })).toHaveAttribute('aria-disabled', 'true')
      expect(unlock).toHaveBeenCalledTimes(2)
    })

    // T7.1 part C, fix round 1 (disposition-1.md; record §3.7 "Where the focus goes", §5.7 "Where the offers show"): lens
    // A's probe rows at the gate. R2: the restart dialog from the sheet with the banner's import behind it, and from the
    // start-failure card; F3: the focus after "Not now" when the dialog opened with the sheet; F2: the gate's own answer
    // that no place drew, given back at the unlock; F4: the start-failure card's offer leaving with the focus inside it;
    // F5: UPD-OLDER-THAN-DRIVE held nothing until T7.9 part B gave it its notice (the row says so).
    describe('the review’s rows at the gate (fix round 1)', () => {
      // A row that leaves an answer in this window's keeping would hand it to the next row's first read.
      afterEach(() => {
        takeUnheldOutcome()
      })

      const DIALOG_TITLE = 'Restart HilbertRaum now?'
      const NOT_NOW = 'Not now'
      const CONFIRM: HandoffAnswer = { kind: 'confirm', token: 'token-7', version: '0.2.0', mac: false }
      const KIND1: HandoffAnswer = { kind: 'refused', refusal: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} }, recheck: false }
      const pause = (ms: number): Promise<void> =>
        act(async () => {
          await new Promise((resolve) => setTimeout(resolve, ms))
        })
      const openDialogs = (): NodeListOf<Element> => document.querySelectorAll('[role="alertdialog"]')

      /** The unlock screen (no failure yet) over `status`; resolves once the gate has read it. */
      async function unlockScreen(status: () => UpdatesStatus, over: Partial<PreloadApi>): Promise<User> {
        const user = userEvent.setup()
        stubGate(status, over)
        render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
        await act(async () => {})
        return user
      }

      /** Presses the sheet's "Restart and update", lets main report the re-hash, and closes the sheet while the call checks. */
      async function pressInSheetAndClose(user: User, main: { status: UpdatesStatus }): Promise<void> {
        const sheet = await openSheet(user)
        await user.click(await within(sheet).findByRole('button', { name: RESTART }))
        main.status = CHECKS
        await within(sheet).findByText(rehash(50))
        await closeSheet(user, sheet)
        // Nothing of the check shows on the unlock card while the sheet is closed.
        expect(screen.queryByText(rehash(50))).not.toBeInTheDocument()
      }

      it('R2: the sheet, with the banner’s import behind it: one restart dialog, “Not now” has the focus; Escape sends abort, the sheet stays, the focus is back on the sheet’s offer', async () => {
        const user = userEvent.setup()
        const handoff = vi.fn<PreloadApi['updatesHandoff']>().mockResolvedValueOnce(CONFIRM).mockResolvedValueOnce({ kind: 'aborted' })
        const cancel = vi.fn(async () => ({ kind: 'idle' as const }))
        await refuse(user, 'unlock', 'workspace_newer', READY, { updatesHandoff: handoff, updatesCancel: cancel })
        expect(await within(await findBannerBox()).findByRole('button', { name: IMPORT })).toBeEnabled()
        const sheet = await openSheet(user)
        const offer = await within(sheet).findByRole('button', { name: RESTART })
        await user.click(offer)
        const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
        expect(openDialogs()).toHaveLength(1)
        await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: NOT_NOW })))

        await user.keyboard('{Escape}')
        await waitFor(() => expect(openDialogs()).toHaveLength(0))
        expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }], [{ action: 'abort', confirmToken: 'token-7' }]])
        expect(cancel).not.toHaveBeenCalled()
        // The sheet did not close with the dialog's Escape.
        expect(await screen.findByRole('dialog', { name: TITLE })).toBe(sheet)
        await waitFor(() => expect(document.activeElement).toBe(offer))
        await waitFor(() => expect(offer).not.toHaveAttribute('aria-disabled'))
      })

      it('R2: the start-failure card: the restart dialog comes; its confirm sends the token; “quitting” closes it and shows nothing; the focus is back on the offer', async () => {
        const user = userEvent.setup()
        const handoff = vi.fn<PreloadApi['updatesHandoff']>().mockResolvedValueOnce(CONFIRM).mockResolvedValueOnce({ kind: 'quitting' })
        stubGate(READY, { updatesHandoff: handoff })
        startFailureCard()
        const box = await findBannerBox()
        const offer = await within(box).findByRole('button', { name: RESTART })
        await user.click(offer)
        const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
        await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: NOT_NOW })))
        await user.click(within(dialog).getByRole('button', { name: RESTART }))
        await waitFor(() => expect(openDialogs()).toHaveLength(0))
        expect(handoff.mock.calls[1]).toEqual([{ action: 'confirm', confirmToken: 'token-7' }])
        await waitFor(() => expect(offer).not.toHaveAttribute('aria-disabled'))
        await threeFrames()
        expect(saidIn(regionIn(box))).toEqual([])
        expect(within(box).queryByText('Cancelled. Nothing was installed.')).not.toBeInTheDocument()
        expect(document.activeElement).toBe(offer)
      })

      it('F3: the sheet closed during the checks, `confirm` comes, the sheet opened again: the dialog opens with it, and after “Not now” the focus is on the sheet’s offer, not on the link behind the sheet', async () => {
        const answer = deferred<HandoffAnswer>()
        const handoff = vi.fn<PreloadApi['updatesHandoff']>().mockReturnValueOnce(answer.promise).mockResolvedValueOnce({ kind: 'aborted' })
        const main = { status: READY }
        const user = await unlockScreen(() => main.status, { updatesHandoff: handoff })
        await pressInSheetAndClose(user, main)
        main.status = READY
        answer.resolve(CONFIRM)
        await pause(300)
        expect(openDialogs()).toHaveLength(0)

        await user.click(screen.getByRole('button', { name: LINK }))
        const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
        await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: NOT_NOW })))
        await user.click(within(dialog).getByRole('button', { name: NOT_NOW }))
        await waitFor(() => expect(openDialogs()).toHaveLength(0))
        expect(handoff.mock.calls[1]).toEqual([{ action: 'abort', confirmToken: 'token-7' }])
        const sheet = await screen.findByRole('dialog', { name: TITLE })
        await waitFor(() => expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: RESTART })))
      })

      it('F2: the sheet closed during the checks, kind 1 comes while the gate stands, then the unlock: Settings → Updates shows the refusal, once', async () => {
        const answer = deferred<HandoffAnswer>()
        const main = { status: READY }
        const user = await unlockScreen(() => main.status, { updatesHandoff: vi.fn(() => answer.promise) })
        await pressInSheetAndClose(user, main)
        main.status = OFFERED // kind 1 removed the prepared update
        answer.resolve(KIND1)
        await pause(300)
        expect(screen.queryByText(DAMAGED_TEXT)).not.toBeInTheDocument()
        cleanup() // the unlock unmounts the gate

        render(<SettingsScreen tab="updates" />)
        expect(await screen.findByText(DAMAGED_TEXT)).toBeVisible()
        expect(screen.getAllByText(DAMAGED_TEXT)).toHaveLength(1)
        expect(screen.getByText('Reference: UPD-FILE-DAMAGED-ON-DRIVE')).toBeInTheDocument()
        expect(screen.queryByRole('heading', { name: 'Prepared update' })).not.toBeInTheDocument()
        cleanup()

        render(<SettingsScreen tab="updates" />)
        await screen.findByRole('button', { name: IMPORT })
        await act(async () => {})
        expect(screen.queryByText(DAMAGED_TEXT)).not.toBeInTheDocument()
      })

      it('F2’s contrast: the same walk with the unlock before the answer: Settings → Updates shows the refusal', async () => {
        const answer = deferred<HandoffAnswer>()
        const main = { status: READY }
        const user = await unlockScreen(() => main.status, { updatesHandoff: vi.fn(() => answer.promise) })
        await pressInSheetAndClose(user, main)
        cleanup() // the unlock unmounts the gate

        render(<SettingsScreen tab="updates" />)
        await screen.findByText(rehash(50))
        main.status = OFFERED
        answer.resolve(KIND1)
        expect(await screen.findByText(DAMAGED_TEXT)).toBeVisible()
        expect(screen.getAllByText(DAMAGED_TEXT)).toHaveLength(1)
      })

      it('F2, the restart dialog’s answer: `expired` comes after the sheet was closed, then the unlock: Settings → Updates shows its line, once', async () => {
        const EXPIRED = 'This confirmation is no longer valid, so nothing was changed. Start the update again.'
        const redeem = deferred<HandoffAnswer>()
        const handoff = vi.fn<PreloadApi['updatesHandoff']>().mockResolvedValueOnce(CONFIRM).mockReturnValueOnce(redeem.promise)
        const user = await unlockScreen(() => READY, { updatesHandoff: handoff })
        const sheet = await openSheet(user)
        await user.click(await within(sheet).findByRole('button', { name: RESTART }))
        const dialog = await screen.findByRole('alertdialog', { name: DIALOG_TITLE })
        await user.click(within(dialog).getByRole('button', { name: RESTART }))
        expect(handoff.mock.calls[1]).toEqual([{ action: 'confirm', confirmToken: 'token-7' }])
        await waitFor(() => expect(openDialogs()).toHaveLength(0))
        await closeSheet(user, sheet)
        redeem.resolve({ kind: 'expired' })
        await pause(300)
        expect(screen.queryByText(EXPIRED)).not.toBeInTheDocument()
        cleanup() // the unlock unmounts the gate

        render(<SettingsScreen tab="updates" />)
        expect(await screen.findByText(EXPIRED)).toBeVisible()
        expect(screen.getAllByText(EXPIRED)).toHaveLength(1)
        cleanup()

        render(<SettingsScreen tab="updates" />)
        await screen.findByRole('button', { name: IMPORT })
        await act(async () => {})
        expect(screen.queryByText(EXPIRED)).not.toBeInTheDocument()
      })

      it('F4: on the start-failure card, kind 1 removes the offer while its “What you can do” has the focus: the import button takes it', async () => {
        const user = userEvent.setup()
        const answer = deferred<HandoffAnswer>()
        let current = READY
        stubGate(() => current, { updatesHandoff: vi.fn(() => answer.promise) })
        startFailureCard()
        const box = await findBannerBox()
        await user.click(await within(box).findByRole('button', { name: RESTART }))
        const help = within(box).getByText(READY_HELP_NO_DISCARD).closest('details')!.querySelector('summary')!
        act(() => help.focus())
        expect(document.activeElement).toBe(help)

        current = OFFERED
        answer.resolve(KIND1)
        expect(await within(box).findByText(DAMAGED_TEXT)).toBeVisible()
        await waitFor(() => expect(within(box).queryByRole('button', { name: RESTART })).not.toBeInTheDocument())
        expect(document.activeElement).toBe(within(box).getByRole('button', { name: IMPORT }))
      })

      // F4's limit: a card that goes with its screen is no card that leaves while the screen stays. The sheet closed with
      // Escape gives the focus back to its link (Modal's rule); the banner's import behind it never takes it on the way.
      it.each<[string, (card: HTMLElement) => HTMLElement]>([
        ['“Restart and update”', (card) => within(card).getByRole('button', { name: RESTART })],
        ['the offer’s “What you can do”', (card) => within(card).getByText(READY_HELP).closest('details')!.querySelector('summary')!]
      ])('F4’s limit: the sheet closed with Escape while %s in its card has the focus: the focus goes back to the link, never through the banner’s import', async (_title, control) => {
        const user = userEvent.setup()
        await refuse(user, 'unlock', 'workspace_newer', READY)
        const bannerImport = await within(await findBannerBox()).findByRole('button', { name: IMPORT })
        let bannerFocused = 0
        bannerImport.addEventListener('focus', () => {
          bannerFocused += 1
        })
        const sheet = await openSheet(user)
        const card = (await within(sheet).findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
        const focused = control(card)
        act(() => focused.focus())
        expect(document.activeElement).toBe(focused)

        await user.keyboard('{Escape}')
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: LINK })))
        expect(bannerFocused).toBe(0)
      })

      // App-update T7.9 part B turns F5 back into a notice (rulings Q2; Q14, its parameters `{version}` and
      // `{runningVersion}`): the answer shows in the sheet's import place as every refusal does, and, held there, it keeps
      // the import on the card after a password sent again (T6.9b F1b). _Was:_ "UPD-OLDER-THAN-DRIVE answered in the sheet
      // holds nothing: nothing shows or is said; a password sent again and refused for a reason an update can’t fix leaves
      // no import on the card", with the parameters `{ version: '0.3.0' }` (fix round 1, F5). The status here carries no
      // `olderThanDrive`, so the gate reads no state again (the notice in place of the card is the next describe's).
      it('F5: UPD-OLDER-THAN-DRIVE answered in the sheet shows its notice there and is said; a password sent again and refused for a reason an update can’t fix keeps the import, which holds that answer, on the card', async () => {
        const user = userEvent.setup()
        const text =
          'This drive already has version 0.3.0 of HilbertRaum. This copy is the older version 0.0.0-test, so it ' +
          'shouldn’t be used with this drive.'
        const unlock = vi
          .fn<PreloadApi['unlockWorkspace']>()
          .mockResolvedValueOnce({ ok: false, reason: 'workspace_newer', message: 'main’s text' })
          .mockResolvedValueOnce({ ok: false, reason: 'wrong_password', message: 'main’s text' })
        const older: HandoffAnswer = {
          kind: 'refused',
          refusal: { code: 'UPD-OLDER-THAN-DRIVE', params: { version: '0.3.0', runningVersion: '0.0.0-test' } },
          recheck: false
        }
        stubGate(READY, { unlockWorkspace: unlock, updatesHandoff: vi.fn(async () => older) })
        render(<WorkspaceGate state={{ ...LOCKED_ENCRYPTED_WORKSPACE, appVersion: APP_VERSION }} onUnlocked={vi.fn()} />)
        await user.type(screen.getByPlaceholderText('Password'), 'nope')
        await user.click(screen.getByRole('button', { name: /^unlock$/i }))
        expect(await within(await findBannerBox()).findByRole('button', { name: IMPORT })).toBeEnabled()
        const sheet = await openSheet(user)
        const offer = await within(sheet).findByRole('button', { name: RESTART })
        await user.click(offer)
        await waitFor(() => expect(offer).not.toHaveAttribute('aria-disabled'))
        const sheetPlace = sheet.querySelector('.update-import-place') as HTMLElement
        expect(await within(sheetPlace).findByText(text)).toBeVisible()
        expect(within(sheetPlace).getByText('Reference: UPD-OLDER-THAN-DRIVE')).toBeInTheDocument()
        await waitFor(() => expect(saidIn(regionIn(sheet))).toEqual([text]))
        expect(within(sheetPlace).getByRole('button', { name: IMPORT })).not.toHaveAttribute('aria-disabled')
        await closeSheet(user, sheet)

        await user.type(screen.getByPlaceholderText('Password'), 'again')
        await user.click(screen.getByRole('button', { name: /^unlock$/i }))
        await waitFor(() => expect(errorRegion()).toHaveTextContent(t('en', 'main.workspace.wrongPassword')))
        await act(async () => {})
        expect(within(await findBannerBox()).getByRole('button', { name: IMPORT })).toBeInTheDocument()
        expect(unlock).toHaveBeenCalledTimes(2)
      })

      // T7.9 part B, fix round 1 (B-6): F5's main path, where the call's own status read carries the "yes" main kept at
      // the call. The gate reads main's state again and hands it up (the describe "the older-than-drive notice" below):
      // the notice stands in place of the card, the sheet goes with the card, and the notice's heading has the focus.
      it('B-6: a hand-off from the sheet refused UPD-OLDER-THAN-DRIVE, its status read carrying the yes: the notice in place of the card, the sheet gone, the heading focused', async () => {
        const user = userEvent.setup()
        const OLDER_TITLE = 'This drive has a newer version of HilbertRaum'
        const older = { version: '0.3.0' }
        const locked: WorkspaceStateInfo = { ...LOCKED_ENCRYPTED_WORKSPACE, appVersion: APP_VERSION }
        const main = { status: READY }
        const updatesHandoff = vi.fn(async (): Promise<HandoffAnswer> => {
          main.status = updatesStatus({ runningVersion: APP_VERSION, drive: readyDrive('0.2.0', { olderThanDrive: older }) })
          return { kind: 'refused', refusal: { code: 'UPD-OLDER-THAN-DRIVE', params: { version: '0.3.0', runningVersion: APP_VERSION } }, recheck: false }
        })
        const getWorkspaceState = vi.fn(async (): Promise<WorkspaceStateInfo> => ({ ...locked, olderThanDrive: older }))
        const updatesNotice = vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
        stubGate(() => main.status, { updatesHandoff, getWorkspaceState, updatesNotice })
        function Parent(): JSX.Element {
          const [state, setState] = useState<WorkspaceStateInfo>(locked)
          return <WorkspaceGate state={state} onUnlocked={vi.fn()} onStateChange={setState} />
        }
        render(<Parent />)
        await act(async () => {})
        const sheet = await openSheet(user)
        await user.click(await within(sheet).findByRole('button', { name: RESTART }))

        const heading = await screen.findByRole('heading', { level: 1, name: OLDER_TITLE })
        expect(updatesHandoff).toHaveBeenCalledTimes(1)
        expect(getWorkspaceState).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(screen.queryByPlaceholderText('Password')).not.toBeInTheDocument()
        await waitFor(() => expect(document.activeElement).toBe(heading))
      })
    })
  })

  // App-update T6.9b F3 (the re-check's m-3; lens 4 M-4's second case, "or the app locks itself during the run"; record
  // §3.7 "What an import place keeps across screens"): the lock unmounts Settings → Updates while main copies; the
  // answer comes back while the unlock screen stands, and the gate's one import state takes it, but draws it nowhere (the
  // sheet is never opened, and a password that is refused for a reason an update cannot fix offers no import). The user
  // unlocks. The answer goes back to this window's keeping when the gate goes, and the next import place shows it, once.
  describe('a late answer at the unlock screen (T6.9b F3)', () => {
    const COPYING = updatesStatus({
      drive: preparedDrive(),
      import: { state: 'copying', done: 1, total: 4, update: { version: '0.2.0', issued: null, summary: null }, notices: [] }
    })
    const NOT_GENUINE_TEXT =
      'This file’s signature is not valid, so HilbertRaum can’t confirm that it is a genuine HilbertRaum update. Nothing ' +
      'was installed. Your workspace is unchanged.'

    it('the answer the gate took but never drew shows in Settings → Updates after the unlock, once', async () => {
      const user = userEvent.setup()
      let current = OFFERED
      const answer = deferred<ImportFileAnswer>()
      const reads = vi.fn(async () => current)
      stubApi({ ...afterUpdateQuiet(), updatesStatus: reads, updatesImportFile: vi.fn(() => answer.promise) })
      render(<SettingsScreen tab="updates" />)
      await user.click(await screen.findByRole('button', { name: IMPORT }))
      current = COPYING
      expect(await screen.findByText('Copying the update to this drive and checking it… 25%')).toBeVisible()
      cleanup() // the lock unmounts every screen

      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      const atGate = reads.mock.calls.length
      await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(atGate)) // the gate's state sees the run
      // main ends the run; the gate's state reads that and stops reading (its run is over on this screen).
      const running = reads.mock.calls.length
      current = OFFERED
      await waitFor(() => expect(reads.mock.calls.length).toBeGreaterThan(running))
      await act(async () => {})
      const before = reads.mock.calls.length
      answer.resolve({ kind: 'refused', refusal: { code: 'UPD-NOT-GENUINE', params: {} } })
      // The gone screen reads once after its answer and keeps it; the gate's state, told, reads once more and takes it.
      await waitFor(() => expect(reads.mock.calls.length).toBe(before + 2))
      await act(async () => {})
      expect(screen.queryByText(NOT_GENUINE_TEXT)).not.toBeInTheDocument()
      cleanup() // the unlock unmounts the gate

      render(<SettingsScreen tab="updates" />)
      expect(await screen.findByText(NOT_GENUINE_TEXT)).toBeVisible()
      expect(screen.getByText('Reference: UPD-NOT-GENUINE')).toBeInTheDocument()
      cleanup()

      render(<SettingsScreen tab="updates" />)
      await screen.findByRole('button', { name: IMPORT })
      await act(async () => {})
      expect(screen.queryByText(NOT_GENUINE_TEXT)).not.toBeInTheDocument()
    })
  })

  // App-update T7.9 part C (record §5.7 "The unlock card", "Where the offers show", "The outcome notices' buttons",
  // "'Last update attempt'"; rulings Q7, Q8, Q9 (a), Q13): the unlock card's one notice place, above the password field,
  // shows the first of an outcome and an offer; never "Updated to version", a reminder, code 33 or the sweep's notice,
  // which stays in the sheet's slot; the create form has no such place. The goldens are read by id. Each row is a new
  // start of the renderer where a ✕ or code 29's claim could carry over (their modules hold them).
  describe('the unlock card’s notice place (T7.9 part C)', () => {
    // T7.9 part C fix round 1 (lens B T-10): these reset the statically imported modules, which the rows that render the
    // gate through `refuse` or `stubGate` use (a copy call left pending, an answer kept for the next import place). The
    // `unlockStart` rows load fresh modules after `vi.resetModules()`; for them the reset is a no-op, and harmless.
    afterEach(() => {
      __resetSupportCopyForTests()
      takeUnheldOutcome()
    })

    interface PlacesGolden {
      mayShow: { rows: Array<{ place: string; shows: string[]; never: string[] }> }
      cases: Array<{
        id: string
        standing: NoticeStanding
        shows: Record<string, string | null>
        afterTheOutcomeIsClosed?: Record<string, string | null>
      }>
      spoken: { liveRoleOnTheNotice: boolean; saidWhenThePlaceOpens: boolean }
    }
    const golden = <T,>(...rel: string[]): T =>
      JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', ...rel), 'utf8')) as T
    const PLACES = golden<PlacesGolden>('notices', 'places.json')
    const CARD = 'the unlock card'
    const SHEET_SLOT = 'the unlock screen’s sheet, its slot'
    const READY_TEXT = 'Version 0.2.0 of HilbertRaum is prepared on this drive. To install it, choose Restart and update.'
    const FALLBACK_TEXT =
      'Version 0.2.0 of HilbertRaum didn’t start properly, so HilbertRaum is back on version 0.0.0-test. Your workspace is unchanged.'
    const NOT_DRIVE_APP_TEXT =
      'This copy of HilbertRaum isn’t the one that Start HilbertRaum on this drive opens, so it can’t install the update. ' +
      'Nothing was changed.'

    /** The codes the notices of a slot inside `within` show, read from each notice's reference line. */
    const codesIn = (container: ParentNode): string[] =>
      Array.from(container.querySelectorAll('.update-notice-slot > .banner'), (banner) => {
        const line = Array.from(banner.querySelectorAll('p'), (p) => p.textContent ?? '').find((text) => text.startsWith('Reference: '))
        return line === undefined ? '?' : line.slice('Reference: '.length)
      })
    const card = (): HTMLElement => screen.getByRole('heading', { name: 'Unlock your workspace' }).closest('form') as HTMLElement
    const cardNotice = (): HTMLElement | null => card().querySelector<HTMLElement>('.update-notice-slot > .banner')

    /** A new start of the renderer, the unlock screen over `status`; resolves once the gate has read it. */
    async function unlockStart(status: UpdatesStatus | (() => UpdatesStatus), over: Partial<PreloadApi> = {}): Promise<User> {
      vi.resetModules()
      const { WorkspaceGate: FreshGate } = await import('../../src/renderer/screens/WorkspaceGate')
      const user = userEvent.setup()
      stubGate(status, over)
      render(<FreshGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      await waitFor(() => expect(window.api.updatesStatus).toHaveBeenCalled())
      await act(async () => {})
      await act(async () => {})
      return user
    }

    const row = PLACES.mayShow.rows.find((r) => r.place === CARD)!
    it.each(row.shows)('mayShow, the card shows %s, standing alone', async (item) => {
      const [standing, code] = MAY_SHOW_STANDING[item]!
      await unlockStart(standingStatus(standing))
      expect(codesIn(card())).toEqual([code])
    })

    it.each(row.never)('mayShow, the card never shows %s', async (item) => {
      const [standing] = MAY_SHOW_STANDING[item]!
      await unlockStart(standingStatus(standing))
      expect(codesIn(card())).toEqual([])
    })

    // App-update T8.3 (docs/app-updates.md §6.9 "The re-verification (2a)": "after the unlock (never on the unlock card,
    // whose row in §5.7 stays)"; notices/codes-p8.json `appDamaged.never`): UPD-APP-DAMAGED stands in no place of the
    // unlock screen, and the card's own notice is not held back by it.
    it('UPD-APP-DAMAGED is never on the unlock card nor in the sheet\u{2019}s slot (codes-p8.json `appDamaged.never`)', async () => {
      const P8 = golden<{ appDamaged: { places: string[]; never: string[] } }>('notices', 'codes-p8.json')
      expect(P8.appDamaged.never).toEqual([CARD])
      expect(P8.appDamaged.places).not.toContain(CARD)
      const user = await unlockStart(standingStatus({ appDamaged: ['win32', 'darwin'] }))
      expect(codesIn(card())).toEqual([])
      const sheet = await openSheet(user)
      await act(async () => {})
      expect(codesIn(sheet)).toEqual([])
      await closeSheet(user, sheet)
    })

    it('UPD-APP-DAMAGED beside an outcome: the card shows the outcome', async () => {
      await unlockStart(standingStatus({ appDamaged: ['win32'], outcome: 'UPD-FALLBACK' }))
      expect(codesIn(card())).toEqual(['UPD-FALLBACK'])
    })

    it('mayShow, the create form: no notice place, whatever stands', async () => {
      stubGate(standingStatus({ outcome: 'UPD-FALLBACK', offer: 'UPD-READY', updated: 'UPD-UPDATED', reminder: 'UPD-AGE-REMINDER' }))
      const user = userEvent.setup()
      render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
      await toPasswordStep(user)
      await act(async () => {})
      expect(document.querySelector('.update-notice-slot')).toBeNull()
    })

    it.each(
      PLACES.cases.filter((c) => CARD in c.shows && (c.shows[CARD] === null || c.shows[CARD]!.startsWith('UPD-'))).map((c) => [c.id, c] as const)
    )('%s', async (_id, golden) => {
      const user = await unlockStart(standingStatus(golden.standing))
      expect(codesIn(card())).toEqual(golden.shows[CARD] === null ? [] : [golden.shows[CARD]])
      if (SHEET_SLOT in golden.shows || "the unlock screen's sheet, its slot" in golden.shows) {
        const want = golden.shows[SHEET_SLOT] ?? golden.shows["the unlock screen's sheet, its slot"]
        const sheet = await openSheet(user)
        await waitFor(() => expect(codesIn(sheet)).toEqual(want === null ? [] : [want]))
        await closeSheet(user, sheet)
      }
      const after = golden.afterTheOutcomeIsClosed
      if (after === undefined || !(CARD in after)) return
      await user.click(within(cardNotice()!).getByRole('button', { name: 'Dismiss' }))
      expect(codesIn(card())).toEqual(after[CARD] === null ? [] : [after[CARD]])
    })

    // Rulings Q9 (a): the sheet's own slot shows no outcome and no offer (they stand on the card's place, the offer also
    // with the sheet's import); it keeps PR-6b's sweep notice.
    it('the sheet’s slot shows no outcome and no offer; the offer stands in the sheet’s prepared update’s card', async () => {
      const user = await unlockStart(standingStatus({ outcome: 'UPD-INCOMPLETE', offer: 'UPD-READY' }))
      expect(codesIn(card())).toEqual(['UPD-INCOMPLETE'])
      const sheet = await openSheet(user)
      expect(codesIn(sheet)).toEqual([])
      const prepared = (await within(sheet).findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
      expect(within(prepared).getByText(READY_TEXT)).toBeVisible()
    })

    it('spoken (places.json): no live role on the card’s notice, nothing said at mount; the offer behind a closed outcome is said', async () => {
      expect(PLACES.spoken).toMatchObject({ liveRoleOnTheNotice: false, saidWhenThePlaceOpens: false })
      const user = await unlockStart(standingStatus({ outcome: 'UPD-FALLBACK', offer: 'UPD-READY' }))
      const notice = cardNotice()!
      expect(notice).not.toHaveAttribute('role')
      // The copy button's own status line, inside "Details for support", is its result's region (T6.10a), not the notice's.
      expect(Array.from(notice.querySelectorAll('[role], [aria-live]')).filter((n) => n.closest('details') === null)).toEqual([])
      const region = card().querySelector('.update-notice-slot > [role="status"].sr-only') as HTMLElement
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      })
      expect(region).toBeEmptyDOMElement()
      await user.click(within(notice).getByRole('button', { name: 'Dismiss' }))
      await waitFor(() => expect(region).toHaveTextContent(READY_TEXT))
    })

    it('the card’s place stands above the password field, and reports `shown` (rulings Q8)', async () => {
      const notice = vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
      await unlockStart(standingStatus({ offer: 'UPD-READY' }), { updatesNotice: notice })
      const place = card().querySelector('.update-notice-slot') as HTMLElement
      expect(place.compareDocumentPosition(screen.getByPlaceholderText('Password')) & FOLLOWS).toBeTruthy()
      await waitFor(() => expect(notice.mock.calls).toEqual([[{ event: 'shown', code: 'UPD-READY' }]]))
    })

    it('UPD-FALLBACK’s “Try again” opens the sheet and starts the import there (rulings Q13)', async () => {
      const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => new Promise<ImportFileAnswer>(() => {}))
      const user = await unlockStart(standingStatus({ outcome: 'UPD-FALLBACK' }), { updatesImportFile: importFile })
      await user.click(within(cardNotice()!).getByRole('button', { name: 'Try again' }))
      const sheet = await screen.findByRole('dialog', { name: TITLE })
      expect(importFile).toHaveBeenCalledTimes(1)
      expect(await within(sheet).findByText(CHECKING)).toBeVisible()
    })

    it('UPD-HELPER-BLOCKED with `retry`: “Try again on this computer” makes the offer’s call; its answer shows in the card’s place', async () => {
      const handoff = vi.fn<PreloadApi['updatesHandoff']>(async () => ({ kind: 'refused', refusal: { code: 'UPD-NOT-DRIVE-APP', params: {} }, recheck: false }))
      const user = await unlockStart(
        updatesStatus({ drive: readyDrive('0.2.0', { outcome: { code: 'UPD-HELPER-BLOCKED', version: '0.2.0', params: { retry: true } } }) }),
        { updatesHandoff: handoff }
      )
      await user.click(within(cardNotice()!).getByRole('button', { name: 'Try again on this computer' }))
      expect(handoff.mock.calls).toEqual([[{ action: 'restart', version: '0.2.0' }]])
      const place = card().querySelector('.update-notice-slot') as HTMLElement
      expect(
        await within(place).findByText(
          'This copy of HilbertRaum isn’t the one that Start HilbertRaum on this drive opens, so it can’t install the update. ' +
            'Nothing was changed.'
        )
      ).toBeVisible()
      expect(place.querySelectorAll('.banner')).toHaveLength(1)
    })

    it('cf-first-system-confirms (confirm/cases.json `window.never`): “Updated to version” never on the unlock card', async () => {
      const confirm = golden<{ cases: Array<{ id: string; expect: { window?: { never?: string[] } | null } }> }>('confirm', 'cases.json')
      expect(confirm.cases.find((c) => c.id === 'cf-first-system-confirms')!.expect.window?.never).toContain(CARD)
      await unlockStart(standingStatus({ updated: 'UPD-UPDATED' }))
      expect(codesIn(card())).toEqual([])
      expect(screen.queryByText('HilbertRaum was updated to version 0.2.0.')).not.toBeInTheDocument()
    })

    it('“Last update attempt” in the sheet: a plain line, no live role, no copy button', async () => {
      const user = await unlockStart(updatesStatus({ drive: preparedDrive({ lastAttempt: { code: 'went-back', version: '0.2.0', mode: 'forward', to: null } }) }))
      const sheet = await openSheet(user)
      const line = sheet.querySelector('.update-last-attempt') as HTMLElement
      expect(line.querySelector('dt')?.textContent).toBe('Last update attempt')
      expect(line.querySelector('dd')?.textContent).toBe('HilbertRaum went back from version 0.2.0 to the previous version.')
      // No live role on the line itself or inside it.
      expect([line.getAttribute('role'), line.getAttribute('aria-live')]).toEqual([null, null])
      expect(liveIn(line)).toEqual([])
      expect(within(line).queryByRole('button')).not.toBeInTheDocument()
    })

    // offers.json `places`: "Continue the update" beside the line UPD-IN-PROGRESS in the sheet and on the start-failure
    // card; on the unlock card, in its notice place (never beside the banner's line, so the card shows it once).
    it.each<[string, () => Promise<HTMLElement>]>([
      [
        'the sheet',
        async () => {
          const user = await unlockStart(standingStatus({ offer: 'UPD-CONTINUE' }))
          return openSheet(user)
        }
      ],
      [
        'the start-failure card, cause other',
        async () => {
          stubGate(standingStatus({ offer: 'UPD-CONTINUE' }))
          render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
          return findBannerBox()
        }
      ]
    ])('“Continue the update” beside the line UPD-IN-PROGRESS: %s', async (_title, place) => {
      const container = await place()
      const line = (await within(container).findByText('Reference: UPD-IN-PROGRESS')).closest('.banner') as HTMLElement
      expect(within(line).getByRole('button', { name: 'Continue the update' })).toBeVisible()
      expect(within(container).getAllByRole('button', { name: 'Continue the update' })).toHaveLength(1)
    })

    it('the unlock card: “Continue the update” in the notice place, never beside the banner’s line UPD-IN-PROGRESS', async () => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', standingStatus({ offer: 'UPD-CONTINUE' }))
      const box = await findBannerBox()
      expect(await within(box).findByText('Reference: UPD-IN-PROGRESS')).toBeInTheDocument()
      expect(within(box).queryByRole('button', { name: 'Continue the update' })).not.toBeInTheDocument()
      expect(within(card()).getAllByRole('button', { name: 'Continue the update' })).toHaveLength(1)
      expect(codesIn(card())).toEqual(['UPD-CONTINUE'])
    })

    // S-9 (the update walk's K2; the owner's ruling 2026-12-13, "Show Continue there"; record §5.7 "Where the offers
    // show"): with `allow_user_install: false` and `updates/applying/` there, main offers `continue` (the call reads no
    // policy, §5.4 "Order before the lock"), and the import button's place holds the policy line UPD-POLICY-MANAGED,
    // which still shows. "Continue the update" stands beside that line in the sheets and on the start-failure card; on
    // the unlock card it stays in the card's notice place, never beside the banner's line, so the card shows it once.
    const MANAGED_CONTINUE = updatesStatus({
      drive: preparedDrive({
        policy: { install: 'managed', maxVersion: null, file: 'read' },
        inProgress: true,
        offer: { kind: 'continue', version: null, mode: 'forward', to: null }
      })
    })
    // S-9's follow-up (owner 2026-12-13; record §5.7 "Where the offers show"): beside a line other than UPD-IN-PROGRESS
    // (whose own help names the button) the button carries one approved sentence in the line's frame, before it.
    const STILL_FINISH = 'An update was already started on this drive. You can still finish it.'
    it.each<[string, (over: Partial<PreloadApi>) => Promise<[HTMLElement, User]>]>([
      [
        'the unlock screen’s sheet',
        async (over) => {
          const user = await unlockStart(MANAGED_CONTINUE, over)
          return [await openSheet(user), user]
        }
      ],
      [
        'the create form’s sheet',
        async (over) => {
          const user = userEvent.setup()
          stubGate(MANAGED_CONTINUE, over)
          render(<WorkspaceGate state={UNINITIALIZED} onUnlocked={vi.fn()} />)
          await toPasswordStep(user)
          return [await openSheet(user), user]
        }
      ],
      [
        'the start-failure card, cause other',
        async (over) => {
          const user = userEvent.setup()
          stubGate(MANAGED_CONTINUE, over)
          render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
          return [await findBannerBox(), user]
        }
      ]
    ])('allow_user_install false, `applying/` there, `continue` offered: “Continue the update” beside the policy line UPD-POLICY-MANAGED: %s; a press sends `continue`', async (_title, place) => {
      const handoff = vi.fn<PreloadApi['updatesHandoff']>(() => new Promise<HandoffAnswer>(() => {}))
      const [container, user] = await place({ updatesHandoff: handoff })
      const line = (await within(container).findByText('Reference: UPD-POLICY-MANAGED')).closest('.banner') as HTMLElement
      const button = within(line).getByRole('button', { name: 'Continue the update' })
      expect(within(container).getAllByRole('button', { name: 'Continue the update' })).toEqual([button])
      // S-9's follow-up: the sentence in the line's frame, once on screen, before the button.
      const sentence = within(line).getByText(STILL_FINISH)
      expect(screen.getAllByText(STILL_FINISH)).toEqual([sentence])
      expect(sentence.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
      await user.click(button)
      expect(handoff.mock.calls).toEqual([[{ action: 'continue' }]])
    })

    it('the unlock card under allow_user_install false: “Continue the update” in the notice place, never beside the banner’s policy line', async () => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', MANAGED_CONTINUE)
      const box = await findBannerBox()
      expect(await within(box).findByText('Reference: UPD-POLICY-MANAGED')).toBeInTheDocument()
      expect(within(box).queryByRole('button', { name: 'Continue the update' })).not.toBeInTheDocument()
      expect(within(card()).getAllByRole('button', { name: 'Continue the update' })).toHaveLength(1)
      expect(codesIn(card())).toEqual(['UPD-CONTINUE'])
      // S-9's follow-up: no button beside the banner's line, so no sentence; the notice place has the offer's own text.
      expect(screen.queryByText(STILL_FINISH)).not.toBeInTheDocument()
    })

    // S-9's follow-up: no sentence beside UPD-IN-PROGRESS, whose own help names the button, nor beside a policy line
    // with no button (main offers no `continue`): on the start-failure card, the place whose `offer` lets a banner show
    // the button.
    it.each<[string, UpdatesStatus, string, boolean]>([
      ['beside UPD-IN-PROGRESS with the button', standingStatus({ offer: 'UPD-CONTINUE' }), 'UPD-IN-PROGRESS', true],
      [
        'beside UPD-POLICY-MANAGED with no `continue` offered (no button)',
        updatesStatus({
          drive: preparedDrive({ policy: { install: 'managed', maxVersion: null, file: 'read' }, inProgress: true, offer: null })
        }),
        'UPD-POLICY-MANAGED',
        false
      ]
    ])('the start-failure card, cause other: no sentence before “Continue the update” %s', async (_title, status, code, withButton) => {
      stubGate(status)
      render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
      const box = await findBannerBox()
      const line = (await within(box).findByText(`Reference: ${code}`)).closest('.banner') as HTMLElement
      expect(within(line).queryByRole('button', { name: 'Continue the update' }) !== null).toBe(withButton)
      expect(screen.queryByText(STILL_FINISH)).not.toBeInTheDocument()
    })

    // T7.8 A4 (owner 2026-12-14 "New sentence"; record §5.7 "The unlock card"): while main offers "Continue the update"
    // (`updates/applying/` there), a workspace refused as newer is told with X01's twin, whose last sentence names that
    // button. X01's last sentence names the import button, which the unlock card does not show then (the banner holds
    // the line, the card's place the offer). With no `continue` offered, X01 stands.
    it.each<[string, MessageKey, 'unlock' | 'create', UpdatesStatus]>([
      ['unlock, `continue` offered', 'main.workspace.newerInProgress', 'unlock', standingStatus({ offer: 'UPD-CONTINUE' })],
      ['unlock, `continue` offered under allow_user_install false', 'main.workspace.newerInProgress', 'unlock', MANAGED_CONTINUE],
      ['create, `continue` offered', 'main.workspace.newerInProgress', 'create', standingStatus({ offer: 'UPD-CONTINUE' })],
      ['unlock, no `continue` offered', 'main.workspace.newer', 'unlock', OFFERED],
      ['create, no `continue` offered', 'main.workspace.newer', 'create', OFFERED]
    ])('%s: a workspace refused as newer shows %s (T7.8 A4)', async (_title, key, form, status) => {
      const user = userEvent.setup()
      await refuse(user, form, 'workspace_newer', status)
      expect(errorRegion().textContent).toBe(t('en', key, { version: APP_VERSION, address: UPDATE_ADDRESS }))
    })

    // The final review's F1 (owner 2026-12-27; record §5.7 "The unlock card"): X01 and C01 tell the user to choose "Install
    // update from a file…". While any line stands in that button's place, their twins without that sentence show; the line
    // says what helps in this copy. Each row checks the text, the line and that no button of that name is on the card.
    // Which line stands is `buttonPlace`'s, the same for every text: one row beside the first of its lines, one the last.
    const NEWER = 'workspace_newer'
    const SCHEMA = 'workspace_schema_unreadable'
    const NOT_AVAILABLE = updatesStatus({ available: false, drive: preparedDrive() })
    it.each<[code: string, form: 'unlock' | 'create', reason: Failure['reason'], key: MessageKey, status: UpdatesStatus]>([
      ['UPD-NOT-AVAILABLE', 'unlock', NEWER, 'main.workspace.newerNoImport', NOT_AVAILABLE],
      ['UPD-NOT-AVAILABLE', 'unlock', SCHEMA, 'main.workspace.schemaUnreadableNoImport', NOT_AVAILABLE],
      ['UPD-NOT-AVAILABLE', 'create', NEWER, 'main.workspace.newerNoImport', NOT_AVAILABLE],
      ['UPD-IN-PROGRESS', 'unlock', NEWER, 'main.workspace.newerNoImport', updatesStatus({ drive: preparedDrive({ inProgress: true }) })]
    ])('%s in the import button’s place, %s refused with %s: %s, which names no button (F1)', async (code, form, reason, key, status) => {
      const user = userEvent.setup()
      await refuse(user, form, reason, status)
      expect(await within(await findBannerBox()).findByText(`Reference: ${code}`)).toBeInTheDocument()
      expect(errorRegion().textContent).toBe(t('en', key))
      expect(errorRegion()).not.toHaveTextContent(IMPORT)
      expect(screen.queryByRole('button', { name: IMPORT })).not.toBeInTheDocument()
    })

    // The button stands, or comes when the drive check is over: X01 and C01 name it. While main offers "Continue the
    // update", C01 has no twin that names that button. And a "Go back" left unfinished is no way to the newer version, nor
    // is its button "Continue the update": X01's twin that names neither shows.
    const GOING_BACK = updatesStatus({
      drive: preparedDrive({ inProgress: true, offer: { kind: 'continue', version: '0.2.0', mode: 'back', to: '0.1.67' } })
    })
    it.each<[what: string, reason: Failure['reason'], key: MessageKey, status: UpdatesStatus, under: string]>([
      ['the button on the card', SCHEMA, 'main.workspace.schemaUnreadable', OFFERED, IMPORT],
      ['the drive check still running', NEWER, 'main.workspace.newer', updatesStatus({ drive: preparedDrive({ sweeping: true }) }), SWEEPING],
      ['“Continue the update” offered', SCHEMA, 'main.workspace.schemaUnreadableNoImport', standingStatus({ offer: 'UPD-CONTINUE' }), 'Reference: UPD-IN-PROGRESS'],
      ['a “Go back” left unfinished', NEWER, 'main.workspace.newerNoImport', GOING_BACK, 'Reference: UPD-IN-PROGRESS']
    ])('%s, unlock refused with %s: the text is %s (F1)', async (_what, reason, key, status, under) => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', reason, status)
      await within(await findBannerBox()).findByText(under)
      expect(errorRegion().textContent).toBe(t('en', key, { version: APP_VERSION, address: UPDATE_ADDRESS }))
    })

    // At a slow start the update status can answer after the refusal (record §4.5 "The start step"). The text follows it,
    // in the same alert region, so it never stays above a line that contradicts it.
    it('the update status answers after the refusal: the text no longer names the button that is not there (F1)', async () => {
      const user = userEvent.setup()
      const status = deferred<UpdatesStatus>()
      await refuse(user, 'unlock', NEWER, OFFERED, { updatesStatus: vi.fn(() => status.promise) })
      const alert = errorRegion()
      expect(alert).toHaveTextContent(IMPORT)
      status.resolve(NOT_AVAILABLE)
      await waitFor(() => expect(alert.textContent).toBe(t('en', 'main.workspace.newerNoImport')))
      expect(errorRegion()).toBe(alert)
    })

    // T7.8 A1, A2 (record §3.7 "Where the focus goes"; §5.7 "The unlock card"): a press in the card's place that is
    // refused draws the refusal in place of the notice; the focus moves to the refusal's first control, never to the page.
    // Its ✕ gives the focus to the notice that comes back, never to the box's unnamed place.
    it.each<[string, UpdatesStatus, string]>([
      ['Continue the update', standingStatus({ offer: 'UPD-CONTINUE' }), 'UPD-CONTINUE'],
      ['Restart and update', standingStatus({ offer: 'UPD-READY' }), 'UPD-READY']
    ])('the card’s “%s” refused: the refusal’s first control takes the focus; its ✕ gives it to the notice (T7.8 A1, A2)', async (label, status, code) => {
      const handoff = vi.fn<PreloadApi['updatesHandoff']>(async () => ({ kind: 'refused', refusal: { code: 'UPD-NOT-DRIVE-APP', params: {} }, recheck: false }))
      const user = await unlockStart(status, { updatesHandoff: handoff })
      const place = card().querySelector('.update-notice-slot') as HTMLElement
      await user.click(within(cardNotice()!).getByRole('button', { name: label }))
      const refusal = (await within(place).findByText(NOT_DRIVE_APP_TEXT)).closest('.banner') as HTMLElement
      expect(document.activeElement).toBe(within(refusal).getByText('What you can do'))
      let placeFocused = 0
      place.querySelector('.update-import-place')!.addEventListener('focus', () => (placeFocused += 1))
      await user.click(within(refusal).getByRole('button', { name: 'Dismiss' }))
      await waitFor(() => expect(codesIn(card())).toEqual([code]))
      expect(document.activeElement).toBe(within(cardNotice()!).getByText('What you can do'))
      expect(placeFocused).toBe(0)
    })

    // ---- T7.9 part C fix round 1 (impl\p7\T7.9\C\review\disposition.md) ----
    //
    // U-1 (lens A F1 to F3 and its PROBE-A B, B2, C; lens B B-2; verify-1's V-1): the card's "Try again" opens the sheet
    // and starts the import only where the import button stands and takes a press (`importOffered`); while a copy call of
    // this window goes it is `disabled`. A press always opens the sheet, so it carries no held marks where the import is
    // not offered (the orchestrator's ruling on fix round 1's reading: the marks go only where a press does nothing).

    /** The reference lines of every update frame inside `el`, in page order (lens A's `probeRefs`). */
    const refsIn = (el: ParentNode): string[] =>
      Array.from(el.querySelectorAll('p'), (p) => p.textContent ?? '')
        .filter((text) => text.startsWith('Reference: '))
        .map((text) => text.slice('Reference: '.length))

    it('UPD-FALLBACK’s “Try again” under the banner’s old-file question: no held marks; a press opens the sheet, starts nothing, and the question stays', async () => {
      const OLD_FILE: ImportFileAnswer = {
        kind: 'confirm',
        token: 'token-1',
        update: { version: '0.2.0', issued: '2025-01-02T00:00:00Z', summary: null },
        notice: { code: 'UPD-OLD-FILE', params: { issued: '2025-01-02T00:00:00Z' } },
        notices: []
      }
      const importFile = vi
        .fn<PreloadApi['updatesImportFile']>()
        .mockResolvedValueOnce(OLD_FILE)
        .mockImplementation(() => new Promise<ImportFileAnswer>(() => {}))
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', standingStatus({ outcome: 'UPD-FALLBACK' }), { updatesImportFile: importFile })
      const box = await findBannerBox()
      await user.click(await within(box).findByRole('button', { name: IMPORT }))
      expect(await within(box).findByRole('button', { name: 'Use this file anyway' })).toBeEnabled()
      const tryAgain = within(cardNotice()!).getByRole('button', { name: 'Try again' })
      expect(tryAgain).toBeEnabled()
      expect(tryAgain).not.toHaveAttribute('aria-disabled')
      expect(tryAgain).not.toHaveClass('update-held')
      await user.click(tryAgain)
      const sheet = await screen.findByRole('dialog', { name: TITLE })
      await act(async () => {})
      expect(importFile).toHaveBeenCalledTimes(1)
      expect(within(sheet).getByRole('button', { name: 'Use this file anyway' })).toBeEnabled()
    })

    it('UPD-FALLBACK’s “Try again” while main reports a run: no held marks; a press opens the sheet and starts nothing', async () => {
      const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => new Promise<ImportFileAnswer>(() => {}))
      const copying = updatesStatus({
        drive: preparedDrive({ outcome: { code: 'UPD-FALLBACK', version: '0.2.0', params: {} } }),
        import: { state: 'copying', done: 1, total: 4, update: { version: '0.3.0', issued: null, summary: null }, notices: [] }
      })
      const user = await unlockStart(copying, { updatesImportFile: importFile })
      const tryAgain = within(cardNotice()!).getByRole('button', { name: 'Try again' })
      expect(tryAgain).toBeEnabled()
      expect(tryAgain).not.toHaveAttribute('aria-disabled')
      expect(tryAgain).not.toHaveClass('update-held')
      await user.click(tryAgain)
      expect(await screen.findByRole('dialog', { name: TITLE })).toBeInTheDocument()
      await act(async () => {})
      expect(importFile).not.toHaveBeenCalled()
    })

    it('UPD-FALLBACK’s “Try again” while this window’s copy call has not answered: disabled; a press does nothing', async () => {
      const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => new Promise<ImportFileAnswer>(() => {}))
      const support = vi.fn<PreloadApi['updatesSupportDetails']>(() => new Promise<SupportDetailsAnswer>(() => {}))
      const user = await unlockStart(standingStatus({ outcome: 'UPD-FALLBACK' }), { updatesImportFile: importFile, updatesSupportDetails: support })
      const notice = cardNotice()!
      const tryAgain = within(notice).getByRole('button', { name: 'Try again' })
      expect(tryAgain).toBeEnabled()
      expect(tryAgain).not.toHaveAttribute('aria-disabled')
      await user.click(within(notice).getByRole('button', { name: 'Copy update details for support' }))
      await waitFor(() => expect(support).toHaveBeenCalled())
      expect(tryAgain).toBeDisabled()
      await user.click(tryAgain)
      await act(async () => {})
      expect(importFile).not.toHaveBeenCalled()
      expect(screen.queryByRole('dialog', { name: TITLE })).not.toBeInTheDocument()
    })

    // U-5 (lens A F6 and its PROBE-A D, F, F2; lens B B-4; verify-1's R5): the card's place shows the checks and the answer
    // of a press made there while the sheet is closed, its refusal in place of the notice; the banner's import never
    // draws them, and keeps its own line. With the sheet open the card's box stands back.
    it('a press in the card’s place with the banner’s import standing: the refusal stands in the card’s place, the banner keeps its own line and draws nothing of it', async () => {
      const user = userEvent.setup()
      const handoff = vi.fn<PreloadApi['updatesHandoff']>(async () => ({ kind: 'refused', refusal: { code: 'UPD-NOT-DRIVE-APP', params: {} }, recheck: false }))
      await refuse(user, 'unlock', 'workspace_newer', standingStatus({ offer: 'UPD-CONTINUE' }), { updatesHandoff: handoff })
      const box = await findBannerBox()
      await within(box).findByText('Reference: UPD-IN-PROGRESS')
      expect(refsIn(card())).toEqual(['UPD-CONTINUE', 'UPD-IN-PROGRESS'])
      await user.click(within(cardNotice()!).getByRole('button', { name: 'Continue the update' }))
      expect(handoff.mock.calls).toEqual([[{ action: 'continue' }]])
      const place = card().querySelector('.update-notice-slot') as HTMLElement
      expect(await within(place).findByText(NOT_DRIVE_APP_TEXT)).toBeVisible()
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      })
      // Two frames on the card: the refusal in the card's place (in place of its notice), the banner's own line.
      expect(refsIn(place)).toEqual(['UPD-NOT-DRIVE-APP'])
      expect(refsIn(box)).toEqual(['UPD-IN-PROGRESS'])
      expect(refsIn(card())).toEqual(['UPD-NOT-DRIVE-APP', 'UPD-IN-PROGRESS'])
      // The card's place says it; the banner's region says nothing of it.
      const said = (el: HTMLElement): string => Array.from(el.querySelectorAll('[role="status"].sr-only'), (r) => r.textContent ?? '').join('')
      expect(said(place)).toContain(NOT_DRIVE_APP_TEXT)
      expect(said(box)).toBe('')
    })

    it('the card’s notice stays under the open sheet, hidden with the card: one offer to hear, the sheet’s', async () => {
      const user = await unlockStart(standingStatus({ offer: 'UPD-READY' }))
      const form = card()
      const sheet = await openSheet(user)
      const prepared = (await within(sheet).findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
      expect(codesIn(form)).toEqual(['UPD-READY'])
      // The dialog hides what lies outside it; the form keeps its live region, so the hiding marks its children, the
      // notice place among them (lens A's PROBE-A F output: "the card’s slot under aria-hidden=true").
      expect((form.querySelector('.update-notice-slot') as HTMLElement).closest('[aria-hidden="true"]')).not.toBeNull()
      expect(screen.getAllByRole('button', { name: 'Restart and update' })).toEqual([within(prepared).getByRole('button', { name: 'Restart and update' })])
    })

    it('the banner holds the import and an outcome stands beside the offer: the card’s place shows the outcome, the card’s one frame', async () => {
      const user = userEvent.setup()
      await refuse(user, 'unlock', 'workspace_newer', standingStatus({ outcome: 'UPD-FALLBACK', offer: 'UPD-READY' }))
      const box = await findBannerBox()
      expect(await within(box).findByRole('button', { name: IMPORT })).toBeEnabled()
      expect(codesIn(card())).toEqual(['UPD-FALLBACK'])
      expect(refsIn(card())).toEqual(['UPD-FALLBACK'])
    })

    it('R5: a press in the card’s place, then the sheet opens: the card’s box stands back, and the sheet shows the call’s answer once', async () => {
      const answer = deferred<HandoffAnswer>()
      const user = await unlockStart(standingStatus({ offer: 'UPD-READY' }), { updatesHandoff: vi.fn(() => answer.promise) })
      const form = card()
      const place = form.querySelector('.update-notice-slot') as HTMLElement
      await user.click(within(cardNotice()!).getByRole('button', { name: 'Restart and update' }))
      expect(await within(place).findByText(CHECKING)).toBeVisible()
      const sheet = await openSheet(user)
      expect(place.querySelector('.update-import-place')).toBeNull()
      answer.resolve({ kind: 'refused', refusal: { code: 'UPD-NOT-DRIVE-APP', params: {} }, recheck: false })
      expect(await within(sheet).findByText(NOT_DRIVE_APP_TEXT)).toBeVisible()
      expect(screen.getAllByText(NOT_DRIVE_APP_TEXT)).toHaveLength(1)
      expect(place.querySelector('.update-import-place')).toBeNull()
      expect(codesIn(form)).toEqual(['UPD-READY'])
      // The press was forgotten when the sheet opened (U-5: it cannot stay set across a change): with the sheet closed
      // again, the card's place shows its notice and nothing of the call.
      await closeSheet(user, sheet)
      await act(async () => {})
      expect(place.querySelector('.update-import-place')).toBeNull()
      expect(within(form).queryByText(NOT_DRIVE_APP_TEXT)).not.toBeInTheDocument()
      expect(codesIn(form)).toEqual(['UPD-READY'])
    })

    // U-7 (lens A F9 `s3` and its PROBE-A G): the sheet's slot reports the notice it shows, once.
    it('the sheet’s slot reports `shown` for the sweep’s notice, once', async () => {
      const notice = vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
      const user = await unlockStart(standingStatus({ sweep: 'UPD-FILE-DAMAGED-ON-DRIVE' }), { updatesNotice: notice })
      const sheet = await openSheet(user)
      await waitFor(() => expect(codesIn(sheet)).toEqual(['UPD-FILE-DAMAGED-ON-DRIVE']))
      await waitFor(() => expect(notice.mock.calls).toEqual([[{ event: 'shown', code: 'UPD-FILE-DAMAGED-ON-DRIVE' }]]))
    })

    it('a press in the sheet never shows in the card’s place after the sheet closes (the card’s box holds its own calls only)', async () => {
      const answer = deferred<HandoffAnswer>()
      const main = { status: standingStatus({ offer: 'UPD-READY' }) }
      const user = await unlockStart(() => main.status, { updatesHandoff: vi.fn(() => answer.promise) })
      const sheet = await openSheet(user)
      const prepared = (await within(sheet).findByRole('heading', { name: 'Prepared update' })).closest('section') as HTMLElement
      await user.click(within(prepared).getByRole('button', { name: 'Restart and update' }))
      main.status = updatesStatus({ drive: readyDrive('0.2.0'), handoff: { state: 'checking', done: 500, total: 1000 } })
      await within(sheet).findByText('Checking the prepared update… 50%')
      await closeSheet(user, sheet)
      // T7.9 part C fix round 1 (lens B T-5): two of the gate's reads with the sheet closed. _Was:_ a fixed 300 ms sleep,
      // which under load saw fewer reads and passed for that reason.
      const reads = (): number => (window.api.updatesStatus as Mock).mock.calls.length
      const closedAt = reads()
      await waitFor(() => expect(reads()).toBeGreaterThanOrEqual(closedAt + 2))
      await act(async () => {})
      expect(within(card()).queryByText('Checking the prepared update… 50%')).not.toBeInTheDocument()
      expect(codesIn(card())).toEqual(['UPD-READY'])
      main.status = standingStatus({ offer: 'UPD-READY' })
      answer.resolve({ kind: 'aborted' })
    })
  })

  // T8.8a fix round 1, K1 (reviews r3 F1/F3, r4 m4; record 6.10 "Where, at P8"): main's offer of "Go back" can come after
  // the gate's first read, which polls nothing while nothing goes. The gate reads the status again when its sheet opens,
  // and at main's `models:afterUpdateChanged` (sent once the hook's per-drive part has ended), so the offer shows.
  describe('the status read again: at the sheet\u{2019}s opening and at `models:afterUpdateChanged` (K1)', () => {
    const GO_BACK = t('en', 'updates.goBack.button', { version: '1.0.0' })
    const NOT_YET = updatesStatus({ drive: preparedDrive() })
    const NOW = updatesStatus({ drive: preparedDrive({ goBack: { version: '1.0.0' } }) })

    it('an offer that came after the first read shows when the sheet opens', async () => {
      const user = userEvent.setup()
      const main = { status: NOT_YET }
      const reads = stubGate(() => main.status)
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      await waitFor(() => expect(reads).toHaveBeenCalled())
      await act(async () => {})
      main.status = NOW
      const sheet = await openSheet(user)
      expect(await within(sheet).findByRole('button', { name: GO_BACK })).toBeInTheDocument()
    })

    it('an offer that comes while the sheet is open shows at `models:afterUpdateChanged`', async () => {
      const user = userEvent.setup()
      const main = { status: NOT_YET }
      const listeners = new Set<() => void>()
      const onAfterUpdateChanged = vi.fn((listener: () => void) => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      })
      stubGate(() => main.status, { onAfterUpdateChanged })
      render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
      const sheet = await openSheet(user)
      await act(async () => {})
      expect(within(sheet).queryByRole('button', { name: GO_BACK })).not.toBeInTheDocument()
      main.status = NOW
      await act(async () => listeners.forEach((listener) => listener()))
      expect(await within(sheet).findByRole('button', { name: GO_BACK })).toBeInTheDocument()
    })
  })
})

// App-update T6.12 (F-21, W-58; docs/app-updates.md §3.6 "The macOS notice's values", §3.7; copy deck code 34): on a
// Mac start of the cached copy with no drive root, main's state carries `macCacheCopy: true` and the gate shows the
// notice in place of the unlock or the create screen, before either: the title as the card's heading, the text, "What
// you can do" open (it holds the action), "Details for support" with the reference line alone (no copy button), then
// "Quit HilbertRaum" (the window closes; main quits on such a start) and "Use a workspace on this computer instead"
// (closes the notice in this gate; the gate goes on to the card the state calls for). Nothing of the update import
// while it shows: no status read, no link, no sheet. The texts are the approved deck's (T6.13), written out here.
describe('WorkspaceGate — the macOS cache-copy notice (app-update T6.12)', () => {
  const TITLE = 'Start HilbertRaum on the drive'
  const TEXT =
    'This copy of HilbertRaum was started from this computer, not from your drive, so it can’t open the workspace on ' +
    'your drive. This happens, for example, when HilbertRaum is opened from the Dock instead of from the drive.'
  const HELP =
    'Quit HilbertRaum, then double-click Start HilbertRaum on the drive. If you choose a workspace on this computer ' +
    'instead, it is separate from the one on your drive, and nothing on the drive is changed.'
  const QUIT = 'Quit HilbertRaum'
  const USE_COMPUTER = 'Use a workspace on this computer instead'
  const REFERENCE = 'Reference: UPD-MAC-CACHE-COPY'

  const LOCKED_ON_MAC_CACHE: WorkspaceStateInfo = { ...LOCKED_ENCRYPTED_WORKSPACE, macCacheCopy: true }
  const NEW_ON_MAC_CACHE: WorkspaceStateInfo = { ...UNINITIALIZED, macCacheCopy: true }

  /** The bridge: the update status (counted; the notice must not read it) and the notice channel, which the notice
   *  reports `shown` on (T7.9 part C fix round 1, U-8; its own row below holds the calls). */
  function stubNotice(): Mock {
    const reads = vi.fn(async () => updatesStatus({ drive: preparedDrive() }))
    stubApi({ ...afterUpdateQuiet(), updatesStatus: reads, updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })) })
    return reads
  }

  // T7.9 part C fix round 1 (disposition U-8; lens A F10 and its PROBE-A M; record §5.7 "When a shown notice is logged":
  // "`UPD-MAC-CACHE-COPY` is reported like the others"; rulings Q8): `shown` once per mount, when the notice stands,
  // never awaited (the call here never answers), as the older-than-drive notice's.
  it('reports `shown` once per mount, never awaited; a state handed in again reports nothing more', async () => {
    const notice = vi.fn<PreloadApi['updatesNotice']>(() => new Promise<never>(() => {}))
    stubApi({ ...afterUpdateQuiet(), updatesStatus: vi.fn(async () => updatesStatus({ drive: preparedDrive() })), updatesNotice: notice })
    const { rerender, unmount } = render(<WorkspaceGate state={LOCKED_ON_MAC_CACHE} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('button', { name: QUIT })).toBeInTheDocument()
    await waitFor(() => expect(notice.mock.calls).toEqual([[{ event: 'shown', code: 'UPD-MAC-CACHE-COPY' }]]))
    rerender(<WorkspaceGate state={{ ...LOCKED_ON_MAC_CACHE }} onUnlocked={vi.fn()} />)
    await act(async () => {})
    expect(notice).toHaveBeenCalledTimes(1)
    unmount()
    render(<WorkspaceGate state={NEW_ON_MAC_CACHE} onUnlocked={vi.fn()} />)
    await waitFor(() => expect(notice).toHaveBeenCalledTimes(2))
    expect(notice.mock.calls[1]).toEqual([{ event: 'shown', code: 'UPD-MAC-CACHE-COPY' }])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each<[string, WorkspaceStateInfo]>([
    ['the unlock screen', LOCKED_ON_MAC_CACHE],
    ['the create screen', NEW_ON_MAC_CACHE]
  ])('stands in place of %s: the deck’s card, and nothing of the update import', async (_place, state) => {
    const reads = stubNotice()
    render(<WorkspaceGate state={state} onUnlocked={vi.fn()} />)

    expect(screen.getByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument()
    expect(screen.getByText(TEXT)).toBeVisible()
    // "What you can do" open, with the help and the more-help line.
    const help = screen.getByText(HELP)
    expect(help).toBeVisible()
    expect(help.closest('details')).toHaveAttribute('open')
    expect(within(help.closest('details')!).getByText('What you can do')).toBeInTheDocument()
    expect(
      screen.getByText(t('en', 'updates.notice.moreHelp', { address: UPDATE_ADDRESS, releasesAddress: RELEASES_ADDRESS }))
    ).toBeVisible()
    // "Details for support": the reference line and nothing else, no copy button.
    const support = screen.getByText('Details for support').closest('details')!
    expect(within(support).getByText(REFERENCE)).toBeInTheDocument()
    expect(support.textContent).toBe(`Details for support${REFERENCE}`)
    expect(support.querySelectorAll('button')).toHaveLength(0)
    // The two buttons, and no form of the screens it stands in for.
    expect(screen.getByRole('button', { name: QUIT })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: USE_COMPUTER })).toBeInTheDocument()
    // Their kinds and order (record §3.6 "What the gate shows"; the deck's sketch): "Quit HilbertRaum" the main button,
    // first; "Use a workspace on this computer instead" the secondary one, after it (T6.12 review m2).
    const quit = screen.getByRole('button', { name: QUIT })
    const useComputer = screen.getByRole('button', { name: USE_COMPUTER })
    expect(quit).toHaveClass('primary')
    expect(useComputer).not.toHaveClass('primary')
    expect(quit.compareDocumentPosition(useComputer) & Node.DOCUMENT_POSITION_FOLLOWING, 'Quit comes first').toBeTruthy()
    expect(screen.queryByPlaceholderText(t('en', 'gate.passwordPlaceholder'))).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('en', 'gate.welcome.start') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('en', 'gate.updates.link') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('en', 'updates.import.button') })).not.toBeInTheDocument()
    await act(async () => {})
    expect(reads).not.toHaveBeenCalled()
  })

  // T6.9b lens 3 m4: "the secondary one" (record §3.6 "What the gate shows") is the Button's default level, not a ghost
  // or a primary; and the notice carries no live role (T6.9b F1a, D-1 point 3: no update notice is a live region of its
  // own; on this card the heading takes the focus at mount instead, WorkspaceGateFocus.test.tsx).
  it('the second button is the default (secondary) button, and the notice carries no live role', () => {
    stubNotice()
    render(<WorkspaceGate state={LOCKED_ON_MAC_CACHE} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('button', { name: USE_COMPUTER }).className).toBe('btn')
    expect(screen.getByText(TEXT).closest('.banner')).not.toHaveAttribute('role')
    expect(document.querySelectorAll('[role="alert"], [role="status"], [aria-live]')).toHaveLength(0)
  })

  it('“Quit HilbertRaum” closes the window, once, and calls nothing of main’s', async () => {
    const user = userEvent.setup()
    const reads = stubNotice()
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    render(<WorkspaceGate state={LOCKED_ON_MAC_CACHE} onUnlocked={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: QUIT }))
    expect(close).toHaveBeenCalledTimes(1)
    await act(async () => {})
    expect(reads).not.toHaveBeenCalled()
  })

  it.each<[string, WorkspaceStateInfo, () => HTMLElement]>([
    ['the unlock screen', LOCKED_ON_MAC_CACHE, () => screen.getByRole('heading', { name: t('en', 'gate.unlock.title') })],
    ['the create flow’s welcome', NEW_ON_MAC_CACHE, () => screen.getByRole('button', { name: t('en', 'gate.welcome.start') })]
  ])('“Use a workspace on this computer instead” goes on to %s and reads the update status once', async (_card, state, card) => {
    const user = userEvent.setup()
    const reads = stubNotice()
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    render(<WorkspaceGate state={state} onUnlocked={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: USE_COMPUTER }))
    expect(card()).toBeInTheDocument()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(1))
    expect(close).not.toHaveBeenCalled()
  })

  // Closed for this run in the gate's own state (orchestrator's ruling Q3): the parent hands the gate main's state again
  // (#955's switch after a refused create; App's own reads), still with the field before any unlock, and the notice stays
  // closed while the gate stays mounted.
  it('a state handed in again with the field does not bring it back once closed', async () => {
    const user = userEvent.setup()
    stubNotice()
    const { rerender } = render(<WorkspaceGate state={NEW_ON_MAC_CACHE} onUnlocked={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: USE_COMPUTER }))
    rerender(<WorkspaceGate state={LOCKED_ON_MAC_CACHE} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('heading', { name: t('en', 'gate.unlock.title') })).toBeInTheDocument()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    await act(async () => {})
  })

  // The branch order (record §3.6: the notice never on the card "HilbertRaum could not start"): main puts the field on
  // no `start_failed` state; a gate that met one would still show the failure.
  it('a failed start shows the start-failure card, never the notice', async () => {
    stubApi(gateReadStubs())
    render(
      <WorkspaceGate
        state={{ ...UNINITIALIZED, state: 'start_failed', startFailure: { cause: 'drive_full', code: null }, macCacheCopy: true }}
        onUnlocked={vi.fn()}
      />
    )
    expect(screen.getByRole('heading', { name: t('en', 'app.fatal.title') })).toBeInTheDocument()
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t('en', 'gate.startFailed.full')))
  })
})

// App-update T7.9 part B (docs/app-updates.md §5.7 "Older than the drive", "The older-than-drive notice"; notices/
// places.json `pl-older-than-drive-on-the-unlock-screen`; the orchestrator's rulings Q7, Q14): when main's state carries
// `olderThanDrive` (the third start mode, or a "yes" main kept later in the run) the gate shows the notice in place of
// the unlock or the create screen, never a form beneath it: the title as the card's heading, the text, "What you can do"
// open, "Details for support" with "Copy update details for support" and the reference line, and one button, "Quit
// HilbertRaum" (the window closes; main quits on that close while nothing is unlocked). It reports `shown` once per
// mount. An unlock refused `older_than_drive`, or a status answer whose `olderThanDrive` is set, makes the gate read
// main's state again and hand it up (#955 item 3's path). The texts are the approved deck's (T7.14), written out here.
describe('WorkspaceGate — the older-than-drive notice (app-update T7.9 part B)', () => {
  const TITLE = 'This drive has a newer version of HilbertRaum'
  const textOf = (version: string, runningVersion: string): string =>
    `This drive already has version ${version} of HilbertRaum. This copy is the older version ${runningVersion}, so it ` +
    'shouldn’t be used with this drive.'
  const HELP = 'Quit HilbertRaum, then double-click Start HilbertRaum on the drive.'
  const QUIT = 'Quit HilbertRaum'
  const REFERENCE = 'Reference: UPD-OLDER-THAN-DRIVE'
  const OLDER = { version: '1.2.0' }
  /** The third start mode's state: `startFailedState`'s other values (record row "Older than the drive", Q3-Q5), with
   *  this process's `appVersion` (fix round 1, B-3: the notice's text stands at the first render). _Was:_ no
   *  `appVersion`. */
  const THIRD_MODE: WorkspaceStateInfo = { state: 'locked', mode: null, plaintextAllowed: false, encryptionRequired: true, appVersion: '1.0.0', olderThanDrive: OLDER }
  /** A normal start's states, with a "yes" main kept later in the run. */
  const LOCKED: WorkspaceStateInfo = { ...LOCKED_ENCRYPTED_WORKSPACE, appVersion: '1.0.0' }
  const LOCKED_LATER: WorkspaceStateInfo = { ...LOCKED, olderThanDrive: OLDER }
  const NEW_LATER: WorkspaceStateInfo = { ...UNINITIALIZED, appVersion: '1.0.0', olderThanDrive: OLDER }
  const OLDER_STATUS = (): UpdatesStatus => updatesStatus({ runningVersion: '1.0.0', drive: preparedDrive({ olderThanDrive: OLDER }) })
  const CALM_STATUS = (): UpdatesStatus => updatesStatus({ runningVersion: '1.0.0', drive: preparedDrive() })

  /** The bridge: the update status (counted) and the notice channel (counted), and whatever the row adds. */
  function stubOlder(over: Partial<PreloadApi> = {}, status = OLDER_STATUS): { reads: Mock; notice: Mock } {
    const reads = vi.fn(async () => status())
    const notice = vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
    stubApi({ ...afterUpdateQuiet(), updatesStatus: reads, updatesNotice: notice, ...over })
    return { reads, notice }
  }

  /** The gate in a parent that keeps its state as App does. */
  function Parent({ initial, onUnlocked }: { initial: WorkspaceStateInfo; onUnlocked: () => void }): JSX.Element {
    const [state, setState] = useState<WorkspaceStateInfo>(initial)
    return <WorkspaceGate state={state} onUnlocked={onUnlocked} onStateChange={setState} />
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each<[string, WorkspaceStateInfo]>([
    ['the third start mode’s state', THIRD_MODE],
    ['the unlock screen’s state with a later “yes”', LOCKED_LATER],
    ['the create screen’s state with a later “yes”', NEW_LATER]
  ])('pl-older-than-drive-on-the-unlock-screen (%s): the deck’s card in place of the whole card, its help open, the copy button and the reference, one button; no form, no link, no import', async (_state, state) => {
    stubOlder()
    render(<WorkspaceGate state={state} onUnlocked={vi.fn()} />)

    expect(screen.getByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument()
    // `{version}` the drive's, `{runningVersion}` the running one (the status's, or the state's `appVersion`).
    expect(await screen.findByText(textOf('1.2.0', '1.0.0'))).toBeVisible()
    const help = screen.getByText(HELP)
    expect(help.closest('details')).toHaveAttribute('open')
    expect(within(help.closest('details')!).getByText('What you can do')).toBeInTheDocument()
    // "Details for support": the copy button (a code of SUPPORT_REFERENCE_CODES) and the reference line.
    const support = screen.getByText('Details for support').closest('details')!
    expect(within(support).getByText(REFERENCE)).toBeInTheDocument()
    expect(within(support).getByRole('button', { name: t('en', 'updates.support.copy') })).toBeInTheDocument()
    // One button outside it: "Quit HilbertRaum", the main one; no second button, no form, no link, no import.
    const quit = screen.getByRole('button', { name: QUIT })
    expect(quit).toHaveClass('primary')
    expect([...document.querySelectorAll('button')].filter((button) => !support.contains(button))).toEqual([quit])
    expect(screen.queryByPlaceholderText(t('en', 'gate.passwordPlaceholder'))).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('en', 'gate.welcome.start') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('en', 'gate.updates.link') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('en', 'updates.import.button') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('en', 'updates.import.macCacheCopy.useComputer') })).not.toBeInTheDocument()
    // No live role of its own (T6.9b F1a, D-1 point 3): the heading takes the focus instead (WorkspaceGateFocus.test.tsx).
    expect(screen.getByText(textOf('1.2.0', '1.0.0')).closest('.banner')).not.toHaveAttribute('role')
  })

  // Fix round 1 (B-5): the text's running version comes from the status or from the state's `appVersion`, both this
  // process's version: with a status that never answers, the state's stands at the first render.
  it('a status that never answers, a state with `appVersion`: the text stands from the state at the first render', () => {
    stubOlder({ updatesStatus: vi.fn(() => new Promise<UpdatesStatus>(() => undefined)) })
    render(<WorkspaceGate state={THIRD_MODE} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument()
    expect(screen.getByText(textOf('1.2.0', '1.0.0'))).toBeVisible()
  })

  // A state with no `appVersion` (the field is optional; main sends it at every state since fix round 1's B-3). _Was:_
  // "in the third start mode (no `appVersion`) ...", over THIRD_MODE, which had none.
  it('a state with no `appVersion`: the text waits for the status’s running version; the heading and the button stand from the first render', async () => {
    const status = deferred<UpdatesStatus>()
    stubOlder({ updatesStatus: vi.fn(() => status.promise) })
    const noVersion: WorkspaceStateInfo = { state: 'locked', mode: null, plaintextAllowed: false, encryptionRequired: true, olderThanDrive: OLDER }
    render(<WorkspaceGate state={noVersion} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: QUIT })).toBeInTheDocument()
    expect(screen.queryByText(/This drive already has version/)).not.toBeInTheDocument()
    await act(async () => status.resolve(OLDER_STATUS()))
    expect(await screen.findByText(textOf('1.2.0', '1.0.0'))).toBeVisible()
  })

  it('“Quit HilbertRaum” closes the window, once, and makes no update call', async () => {
    const user = userEvent.setup()
    const { notice } = stubOlder()
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    render(<WorkspaceGate state={LOCKED_LATER} onUnlocked={vi.fn()} />)
    await screen.findByText(textOf('1.2.0', '1.0.0'))
    await user.click(screen.getByRole('button', { name: QUIT }))
    expect(close).toHaveBeenCalledTimes(1)
    await act(async () => {})
    // The one notice call is the `shown` report (the next row); the click adds none.
    expect(notice).toHaveBeenCalledTimes(1)
  })

  it('reports `shown` once per mount, whatever renders follow; a mount again reports it again; never waits for the answer', async () => {
    const answer = deferred<{ kind: 'noted' | 'ignored' }>()
    const notice = vi.fn<PreloadApi['updatesNotice']>(() => answer.promise)
    stubOlder({ updatesNotice: notice })
    const { rerender, unmount } = render(<WorkspaceGate state={LOCKED_LATER} onUnlocked={vi.fn()} />)
    // The card stands while the answer is unread.
    expect(await screen.findByText(textOf('1.2.0', '1.0.0'))).toBeVisible()
    await waitFor(() => expect(notice).toHaveBeenCalledTimes(1))
    expect(notice).toHaveBeenCalledWith({ event: 'shown', code: 'UPD-OLDER-THAN-DRIVE' })
    rerender(<WorkspaceGate state={{ ...LOCKED_LATER }} onUnlocked={vi.fn()} />)
    await act(async () => answer.resolve({ kind: 'noted' }))
    expect(notice).toHaveBeenCalledTimes(1)
    unmount()

    render(<WorkspaceGate state={LOCKED_LATER} onUnlocked={vi.fn()} />)
    await waitFor(() => expect(notice).toHaveBeenCalledTimes(2))
  })

  it('a `shown` report that fails changes nothing on the card', async () => {
    stubOlder({ updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => Promise.reject(new Error('no handler'))) })
    render(<WorkspaceGate state={THIRD_MODE} onUnlocked={vi.fn()} />)
    expect(await screen.findByText(textOf('1.2.0', '1.0.0'))).toBeVisible()
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument()
    expect(document.querySelector('[aria-live="assertive"]')).toBeNull()
  })

  // Rulings Q7: main's check before the attempt answers `{ ok: false, reason: 'older_than_drive' }` with a main text
  // the gate never shows; the gate reads the state again and shows the notice in place of the card (#955 item 3's path).
  it('an unlock answered `older_than_drive` reads main’s state again and hands it up: the notice stands in place of the card; main’s text never shows', async () => {
    const user = userEvent.setup()
    const unlockWorkspace = vi.fn(
      async (): Promise<WorkspaceActionResult> => ({ ok: false, reason: 'older_than_drive', message: 'main’s text' } as WorkspaceActionResult)
    )
    const getWorkspaceState = vi.fn(async (): Promise<WorkspaceStateInfo> => LOCKED_LATER)
    stubOlder({ unlockWorkspace, getWorkspaceState }, CALM_STATUS)
    const onUnlocked = vi.fn()
    render(<Parent initial={LOCKED} onUnlocked={onUnlocked} />)
    await user.type(screen.getByPlaceholderText('Password'), 'longenough')
    await user.click(screen.getByRole('button', { name: /^unlock$/i }))

    expect(await screen.findByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument()
    expect(await screen.findByText(textOf('1.2.0', '1.0.0'))).toBeVisible()
    expect(screen.queryByText('main’s text')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Password')).not.toBeInTheDocument()
    expect(getWorkspaceState).toHaveBeenCalledTimes(1)
    expect(onUnlocked).not.toHaveBeenCalled()
  })

  // Fix round 1 (S-3): main checks a create attempt as it checks an unlock attempt; the create form takes the answer as
  // the unlock card does.
  it('a create answered `older_than_drive` reads main’s state again and hands it up: the notice stands in place of the form; main’s text never shows', async () => {
    const user = userEvent.setup()
    const createWorkspace = vi.fn(
      async (): Promise<WorkspaceActionResult> => ({ ok: false, reason: 'older_than_drive', message: 'main’s text' } as WorkspaceActionResult)
    )
    const getWorkspaceState = vi.fn(async (): Promise<WorkspaceStateInfo> => NEW_LATER)
    stubOlder({ createWorkspace, getWorkspaceState }, CALM_STATUS)
    const onUnlocked = vi.fn()
    render(<Parent initial={{ ...UNINITIALIZED, appVersion: '1.0.0' }} onUnlocked={onUnlocked} />)
    await toPasswordStep(user)
    await user.type(screen.getByPlaceholderText('Password'), 'longenough')
    await user.type(screen.getByPlaceholderText('Confirm password'), 'longenough')
    await user.click(screen.getByRole('button', { name: /create workspace/i }))

    expect(await screen.findByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument()
    expect(await screen.findByText(textOf('1.2.0', '1.0.0'))).toBeVisible()
    expect(screen.queryByText('main’s text')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Password')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Confirm password')).not.toBeInTheDocument()
    expect(createWorkspace).toHaveBeenCalledTimes(1)
    expect(getWorkspaceState).toHaveBeenCalledTimes(1)
    expect(onUnlocked).not.toHaveBeenCalled()
  })

  // The record: no channel pushes a "yes" found at `second-instance` or `activate`; the gate learns it at its next call,
  // and a `status` answer whose `olderThanDrive` is set makes it read the state again.
  it('a status answer whose `olderThanDrive` is set, on a state without it, reads main’s state again once and shows the notice', async () => {
    const getWorkspaceState = vi.fn(async (): Promise<WorkspaceStateInfo> => LOCKED_LATER)
    stubOlder({ getWorkspaceState })
    render(<Parent initial={LOCKED} onUnlocked={vi.fn()} />)
    expect(await screen.findByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument()
    expect(await screen.findByText(textOf('1.2.0', '1.0.0'))).toBeVisible()
    await act(async () => {})
    expect(getWorkspaceState).toHaveBeenCalledTimes(1)
  })

  it('a status answer without `olderThanDrive` reads no state', async () => {
    const getWorkspaceState = vi.fn(async (): Promise<WorkspaceStateInfo> => LOCKED_LATER)
    const { reads } = stubOlder({ getWorkspaceState }, CALM_STATUS)
    render(<Parent initial={LOCKED} onUnlocked={vi.fn()} />)
    await waitFor(() => expect(reads).toHaveBeenCalled())
    await act(async () => {})
    expect(getWorkspaceState).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText('Password')).toBeInTheDocument()
  })

  it.each<[string, Partial<PreloadApi>, () => UpdatesStatus]>([
    [
      'an unlock answered `older_than_drive`',
      {
        unlockWorkspace: vi.fn(
          async (): Promise<WorkspaceActionResult> => ({ ok: false, reason: 'older_than_drive', message: 'main’s text' } as WorkspaceActionResult)
        )
      },
      CALM_STATUS
    ],
    ['a status answer whose `olderThanDrive` is set', {}, OLDER_STATUS]
  ])('after %s, a state read that fails shows `gate.error.generic` on the unlock card', async (_after, over, status) => {
    const user = userEvent.setup()
    stubOlder({ ...over, getWorkspaceState: vi.fn(async () => Promise.reject(new Error('no handler'))) }, status)
    render(<Parent initial={LOCKED} onUnlocked={vi.fn()} />)
    if (over.unlockWorkspace !== undefined) {
      await user.type(screen.getByPlaceholderText('Password'), 'longenough')
      await user.click(screen.getByRole('button', { name: /^unlock$/i }))
    }
    await waitFor(() => expect(errorRegion()).toHaveTextContent(t('en', 'gate.error.generic')))
    expect(screen.queryByRole('heading', { level: 1, name: TITLE })).not.toBeInTheDocument()
    expect(screen.queryByText('main’s text')).not.toBeInTheDocument()
  })

  // The branch order, as the macOS notice's: main puts the field on no `start_failed` state; a gate that met one would
  // still show the failure.
  it('a failed start shows the start-failure card, never the notice', async () => {
    stubApi(gateReadStubs())
    render(
      <WorkspaceGate
        state={{ ...UNINITIALIZED, state: 'start_failed', startFailure: { cause: 'drive_full', code: null }, olderThanDrive: OLDER }}
        onUnlocked={vi.fn()}
      />
    )
    expect(screen.getByRole('heading', { name: t('en', 'app.fatal.title') })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: TITLE })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t('en', 'gate.startFailed.full')))
  })
})
