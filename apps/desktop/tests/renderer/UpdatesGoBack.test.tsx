// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import type { PreloadApi } from '../../src/preload'
import { SettingsScreen } from '../../src/renderer/screens/SettingsScreen'
import { WorkspaceGate } from '../../src/renderer/screens/WorkspaceGate'
import { __resetSupportCopyForTests } from '../../src/renderer/screens/updates/SupportCopy'
import { takeUnheldOutcome } from '../../src/renderer/screens/updates/staged-facts'
import { t, type MessageKey, type MessageParams } from '../../src/shared/i18n'
import { UPDATE_ADDRESS } from '../../src/shared/update-address'
import type { HandoffAnswer, HandoffRefusal, UpdateLastAttempt, UpdateOffer, UpdateOutcome, UpdatesStatus } from '../../src/shared/updates/import-types'
import type { StartFailureCause, WorkspaceStateInfo } from '../../src/shared/types'
import { LOCKED_ENCRYPTED_WORKSPACE } from '../helpers/app-shell'
import { deferred } from '../helpers/deferred'
import { renderHome, stubHomeApi } from '../helpers/home-screen'
import { stubApi } from '../helpers/renderer'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { preparedDrive, updatesStatus } from '../helpers/status'

// "Go back to version {n}" on the screens (app-update T7.5b part B; docs/app-updates.md §6.10 "Where, at P8", "The
// channel", "The refusals' texts", "The order"; §5.7 "Where the offers show", "The outcome notices' buttons", "'Last
// update attempt'"; §5.8 "F-20 (P8 adds)"; T8.C's deck §3.2). The goldens are read as they stand: go-back/offered.json
// (`places`, `keys`), go-back/answers.json (`pressTexts`, each case's `window`), go-back/after-lock.json (gb03's
// `window`), offers/offers-p8.json (`matrix`'s windows, `press`), notices/outcome-p8.json (the `window`s) and
// notices/codes-p8.json (`goBackOutcomes`, `notDriveApp`, `ranks`, `lastAttempt`, `appDamaged`). The update channels are
// PR-6a's and P7's shapes, stubbed; main's side of each case is updates-go-back.test.ts's.

// Each update place has a visually hidden polite region (`StatusRegion.tsx`): text queries skip its copies.
configure({ defaultIgnore: 'script, style, .sr-only *' })

afterEach(() => {
  cleanup()
  __resetSupportCopyForTests()
  // A late answer kept by one row is no later row's.
  takeUnheldOutcome()
  window.localStorage.clear()
})

const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const golden = <T,>(...rel: string[]): T => JSON.parse(readFileSync(join(FIXTURES, ...rel), 'utf8')) as T

interface Window {
  readonly keys?: string[]
  readonly lead?: string | false
  readonly keysOf?: string
  readonly reference?: string
  readonly copyButton?: boolean
  readonly dialog?: string[]
  readonly box?: string[]
}
const OFFERED = golden<{ places: { why: string; at: string[]; never: string[] }; keys: { title: string; text: string; button: string } }>('go-back', 'offered.json')
const ANSWERS = golden<{
  pressTexts: Record<string, string>
  cases: Array<{ id: string; drive: { base: string }; expect?: { answer?: string; code?: string; window?: Window | 'nothing'; mac?: boolean; version?: string } }>
}>('go-back', 'answers.json')
const AFTER_LOCK = golden<{ cases: Array<{ id: string; expect: { answer?: string; code?: string; window?: Window } }> }>('go-back', 'after-lock.json')
interface MatrixWindow {
  readonly importPlaceLine: { readonly code: string; readonly keys: string[] }
  readonly button: { readonly key: string; readonly code?: null }
  readonly text: string
  readonly help?: string
  readonly dialog?: { readonly title: string; readonly code: null }
  readonly call?: { readonly action: string }
}
const OFFERS_P8 = golden<{
  matrix: Array<{ id: string; offer: UpdateOffer; window?: MatrixWindow }>
  press: { texts: string[]; cap: string[]; refusalLead: string; cases: string }
}>('offers', 'offers-p8.json')
const OUTCOME_P8 = golden<{ cases: Array<{ id: string; outcome: UpdateOutcome; window?: { keys: string[] } }> }>('notices', 'outcome-p8.json')
interface GoBackOutcomeEntry {
  readonly code: UpdateOutcome['code']
  readonly keys: { readonly text: string; readonly help: string }
  readonly buttons: Array<{ readonly key: string; readonly does: string; readonly notWhere: string }>
  readonly copyButton: boolean
  readonly rank: string
}
const CODES_P8 = golden<{
  goBackOutcomes: GoBackOutcomeEntry[]
  notDriveApp: { code: string; keys: { text: string; help: string }; copyButton: boolean; handoffRefusedCode: string }
  ranks: { failure: string[]; outcomeInThisOrder: string[][] }
  lastAttempt: { byCode: Record<string, string> }
  appDamaged: { keys: { help: string } }
}>('notices', 'codes-p8.json')

/** The running version and the version "Go back" goes back to, as the goldens' worlds have them. */
const RUNNING = '1.1.0'
const TO = '1.0.0'

/** The English text of a key a golden names (a golden's key is a string, not a typed key). */
const en = (key: string, params?: MessageParams): string => t('en', key as MessageKey, params)
/** The first word of a golden's text entry: its key (`pressTexts.failed` adds words after it). */
const keyOf = (entry: string): string => entry.split(' ')[0]!

/** A prepared drive on which "Go back to version 1.0.0" is offered (record §5.7 `drive.goBack`), running 1.1.0. */
const offered = (over: Parameters<typeof preparedDrive>[0] = {}): UpdatesStatus =>
  updatesStatus({ runningVersion: RUNNING, drive: preparedDrive({ goBack: { version: TO }, ...over }) })
/** The same drive with nothing offered. */
const notOffered = (): UpdatesStatus => updatesStatus({ runningVersion: RUNNING, drive: preparedDrive() })
/** A "Go back" left unfinished: `updates/applying/` with handoff.txt's `mode back` (offers-p8.json p8of01's offer). */
const continuingBack = (to: string | null, over: Parameters<typeof preparedDrive>[0] = {}): UpdatesStatus =>
  updatesStatus({
    runningVersion: RUNNING,
    drive: preparedDrive({ inProgress: true, offer: { kind: 'continue', version: RUNNING, mode: 'back', to }, ...over })
  })

// ---- The places ----------------------------------------------------------------------------------------------------

const UNINITIALIZED: WorkspaceStateInfo = { state: 'uninitialized', mode: null, plaintextAllowed: false, encryptionRequired: true }
const failedStart = (cause: StartFailureCause): WorkspaceStateInfo => ({
  state: 'start_failed',
  mode: null,
  plaintextAllowed: false,
  encryptionRequired: true,
  startFailure: { cause, code: null }
})

function stubUpdates(status: UpdatesStatus | (() => UpdatesStatus), over: Partial<PreloadApi> = {}): void {
  stubApi({
    updatesStatus: vi.fn(async () => (typeof status === 'function' ? status() : status)),
    updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
    // T8.8a fix round 1, K1 (a recorded setup change): every place's status read listens for main's event.
    onAfterUpdateChanged: vi.fn(() => () => undefined),
    ...over
  })
}

/** Settings → Updates, once its status read has drawn; the whole page is the place. */
async function settings(status: UpdatesStatus | (() => UpdatesStatus), over: Partial<PreloadApi> = {}): Promise<{ user: UserEvent; place: HTMLElement }> {
  const user = userEvent.setup()
  stubUpdates(status, over)
  render(<SettingsScreen tab="updates" />)
  await screen.findByRole('heading', { name: 'This version' })
  return { user, place: document.body }
}
/** The unlock screen's sheet, opened from the card's footer link (or the create screen's, `create`). */
async function sheet(status: UpdatesStatus | (() => UpdatesStatus), from: 'unlock' | 'create', over: Partial<PreloadApi> = {}): Promise<{ user: UserEvent; place: HTMLElement }> {
  const user = userEvent.setup()
  stubUpdates(status, over)
  render(<WorkspaceGate state={from === 'unlock' ? LOCKED_ENCRYPTED_WORKSPACE : UNINITIALIZED} onUnlocked={vi.fn()} />)
  if (from === 'create') {
    await user.click(screen.getByRole('button', { name: /get started/i }))
    await screen.findByRole('heading', { name: /create your password/i })
  }
  await user.click(screen.getByRole('button', { name: 'Updates and help…' }))
  const place = await screen.findByRole('dialog', { name: 'Updates and help' })
  await waitFor(() => expect(window.api.updatesStatus).toHaveBeenCalled())
  await act(async () => {})
  return { user, place }
}
/** The start-failure card for the cause `other`, the one that offers the import (T6.5, B5). */
async function startFailure(status: UpdatesStatus | (() => UpdatesStatus), over: Partial<PreloadApi> = {}): Promise<{ user: UserEvent; place: HTMLElement }> {
  const user = userEvent.setup()
  stubUpdates(status, over)
  render(<WorkspaceGate state={failedStart('other')} onUnlocked={vi.fn()} />)
  await waitFor(() => expect(window.api.updatesStatus).toHaveBeenCalled())
  await act(async () => {})
  await act(async () => {})
  return { user, place: document.querySelector<HTMLElement>('.gate-card')! }
}
/** Home, once its status read has drawn. */
async function home(status: UpdatesStatus, over: Partial<PreloadApi> = {}): Promise<{ user: UserEvent }> {
  const user = userEvent.setup()
  stubHomeApi({
    updatesStatus: vi.fn(async () => status),
    updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
    ...over
  })
  renderHome()
  await waitFor(() => expect(window.api.updatesStatus).toHaveBeenCalled())
  await act(async () => {})
  await act(async () => {})
  return { user }
}
/** The unlock card (its notice place), once the gate has read. */
async function unlockCard(status: UpdatesStatus, over: Partial<PreloadApi> = {}): Promise<{ user: UserEvent; card: HTMLElement }> {
  const user = userEvent.setup()
  stubUpdates(status, over)
  render(<WorkspaceGate state={LOCKED_ENCRYPTED_WORKSPACE} onUnlocked={vi.fn()} />)
  await waitFor(() => expect(window.api.updatesStatus).toHaveBeenCalled())
  await act(async () => {})
  await act(async () => {})
  return { user, card: screen.getByRole('heading', { name: 'Unlock your workspace' }).closest('form') as HTMLElement }
}

type Place = (status: UpdatesStatus | (() => UpdatesStatus), over?: Partial<PreloadApi>) => Promise<{ user: UserEvent; place: HTMLElement }>
/** offered.json `places.at`, each by its words: the screens that render it (the sheet from both of its cards). */
const AT: Record<string, ReadonlyArray<readonly [string, Place]>> = {
  'Settings > Updates (unlocked)': [['Settings → Updates', settings]],
  "the unlock screen's \"Updates and help...\" sheet, from the unlock card and from the create screen": [
    ['the sheet from the unlock card', (s, o) => sheet(s, 'unlock', o)],
    ['the sheet from the create screen', (s, o) => sheet(s, 'create', o)]
  ],
  'the start-failure card, where it offers the import': [['the start-failure card', startFailure]]
}
/** offered.json `places.never`: a screen that renders the place, or the words of one not built at P8. */
const NEVER: Record<string, (() => Promise<void>) | string> = {
  'the macOS cache-copy notice': async () => {
    stubUpdates(offered())
    render(<WorkspaceGate state={{ ...LOCKED_ENCRYPTED_WORKSPACE, macCacheCopy: true }} onUnlocked={vi.fn()} />)
    await act(async () => {})
    await act(async () => {})
  },
  'the older-than-drive notice': async () => {
    stubUpdates(offered())
    render(
      <WorkspaceGate
        state={{ state: 'locked', mode: null, plaintextAllowed: false, encryptionRequired: true, appVersion: RUNNING, olderThanDrive: { version: '1.2.0' } }}
        onUnlocked={vi.fn()}
      />
    )
    await act(async () => {})
    await act(async () => {})
  },
  'the migration-error screen (P10)': 'P10 builds that screen (record §6.10 "Where, at P8": it joins in P10); no screen of P8 renders it'
}
const ALL_AT = Object.entries(AT).flatMap(([words, places]) => places.map(([name, open]) => [words, name, open] as const))

/** The card "Previous version" inside `place`, or null. */
const goBackCard = (place: HTMLElement): HTMLElement | null =>
  within(place).queryByRole('heading', { name: en(OFFERED.keys.title) })?.parentElement ?? null
const goBackButton = (place: HTMLElement): HTMLElement => within(place).getByRole('button', { name: en(OFFERED.keys.button, { version: TO }) })

describe('"Go back to version {n}": where it stands (offered.json `places`, `keys`)', () => {
  it('the census: every place of the golden is a screen here, or the words of one P8 does not build', () => {
    expect(Object.keys(AT).sort()).toEqual([...OFFERED.places.at].sort())
    expect(Object.keys(NEVER).sort()).toEqual([...OFFERED.places.never].sort())
  })

  it.each(ALL_AT)('%s (%s): the card while main offers it: its heading, its text naming both versions, its button', async (_words, _name, open) => {
    const { place } = await open(offered())
    const card = await waitFor(() => {
      const found = goBackCard(place)
      expect(found).not.toBeNull()
      return found!
    })
    expect(within(card).getByText(en(OFFERED.keys.text, { version: TO, runningVersion: RUNNING }))).toBeVisible()
    const button = within(card).getByRole('button', { name: en(OFFERED.keys.button, { version: TO }) })
    // Described by its text (T7.8 A6's rule for an offer's button).
    expect(button.getAttribute('aria-describedby')).toBe(within(card).getByText(en(OFFERED.keys.text, { version: TO, runningVersion: RUNNING })).id)
  })

  it.each(ALL_AT)('%s (%s): hidden while main offers none (`drive.goBack` null)', async (_words, _name, open) => {
    const { place } = await open(notOffered())
    // The place has drawn once its import button stands (the start-failure card's banner draws its box two animation
    // frames after the mount): only then does the card's absence say anything.
    await waitFor(() => expect(within(place).getByRole('button', { name: en('updates.import.button') })).toBeVisible())
    expect(goBackCard(place)).toBeNull()
    expect(within(place).queryByRole('button', { name: /^Go back to version/ })).not.toBeInTheDocument()
  })

  // design-guidelines §6: one primary per view; the deck: "never the view's main button".
  it.each(ALL_AT)('%s (%s): its button is no primary, and the view keeps at most one', async (_words, _name, open) => {
    const { place } = await open(offered())
    const button = await waitFor(() => goBackButton(place))
    expect(button).not.toHaveClass('primary')
    expect(place.querySelectorAll('button.btn.primary').length).toBeLessThanOrEqual(1)
  })

  it.each(Object.entries(NEVER).filter((entry): entry is [string, () => Promise<void>] => typeof entry[1] === 'function'))('never on %s', async (_words, open) => {
    await open()
    expect(screen.queryByRole('heading', { name: en(OFFERED.keys.title) })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Go back to version/ })).not.toBeInTheDocument()
  })

  it('never on Home, which is no import place', async () => {
    await home(offered())
    expect(screen.queryByRole('heading', { name: en(OFFERED.keys.title) })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Go back to version/ })).not.toBeInTheDocument()
  })
})

// ---- The press -----------------------------------------------------------------------------------------------------

/** "Install an update": Settings' import place, where a press's states and answers show. */
const installSection = (): HTMLElement => screen.getByRole('heading', { name: 'Install an update' }).closest('section') as HTMLElement
/** The notices of a place that a press's answer drew: those with a ✕ (a line in the button's place has none). */
const answerFrames = (place: HTMLElement): HTMLElement[] =>
  Array.from(place.querySelectorAll<HTMLElement>('.banner')).filter((banner) => banner.querySelector(':scope > .banner-dismiss') !== null)
/** A frame's own paragraphs, in order: a lead line, the text, a second line, the lines under them. */
const framePs = (banner: HTMLElement): string[] => Array.from(banner.querySelectorAll(':scope > .banner-text > p'), (p) => p.textContent ?? '')
/** A frame's "What you can do" paragraph. */
const helpOf = (banner: HTMLElement): string => banner.querySelector('.tech-details .tech-details-body > p')?.textContent ?? ''
/** A frame's reference code. */
const referenceOf = (banner: HTMLElement): string | null => {
  const line = Array.from(banner.querySelectorAll('p'), (p) => p.textContent ?? '').find((text) => text.startsWith('Reference: '))
  return line === undefined ? null : line.slice('Reference: '.length)
}
const COPY = 'Copy update details for support'

/** The press's state the golden names, and how the channel answers to reach it (record §6.10 "The channel"). */
const PRESS: Record<string, { answers: Array<HandoffAnswer | 'rejects' | 'pending'>; confirm?: true }> = {
  checking: { answers: ['pending'] },
  busy: { answers: [{ kind: 'busy' }] },
  expired: { answers: [{ kind: 'confirm', token: 'tok-1', version: TO, mac: false }, { kind: 'expired' }], confirm: true },
  failed: { answers: ['rejects'] },
  none: { answers: [{ kind: 'none' }] }
}
const PRESS_TEXTS = Object.entries(ANSWERS.pressTexts).filter(([name]) => name !== 'why')

/** A hand-off channel that answers `answers` in order (the last again after them). */
function handoffAnswering(answers: Array<HandoffAnswer | 'rejects' | 'pending'>): ReturnType<typeof vi.fn<PreloadApi['updatesHandoff']>> {
  let i = 0
  return vi.fn<PreloadApi['updatesHandoff']>(async () => {
    const answer = answers[Math.min(i++, answers.length - 1)]!
    if (answer === 'pending') return deferred<HandoffAnswer>().promise
    if (answer === 'rejects') throw new Error("No handler registered for 'updates:handoff'")
    return answer
  })
}

/** Presses `name` in Settings over `status`, and, for `confirm`, the dialog's confirm; resolves once the answer drew. */
async function pressInSettings(status: UpdatesStatus, name: string, scenario: (typeof PRESS)[string]): Promise<ReturnType<typeof handoffAnswering>> {
  const handoff = handoffAnswering(scenario.answers)
  const { user } = await settings(status, { updatesHandoff: handoff })
  await user.click(await screen.findByRole('button', { name }))
  if (scenario.confirm === true) {
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getAllByRole('button').at(-1)!)
  }
  await act(async () => {})
  await act(async () => {})
  return handoff
}

describe('the press: each state but `none` with a go-back text, for "Go back" and for "Continue going back" (answers.json `pressTexts`; offers-p8.json `press.texts`)', () => {
  it('the census: every press text of the golden has its way to it here; offers-p8.json\u{2019}s press texts are the same four', () => {
    expect(PRESS_TEXTS.map(([name]) => name).sort()).toEqual(Object.keys(PRESS).sort())
    expect(OFFERS_P8.press.texts).toEqual(PRESS_TEXTS.filter(([name]) => name !== 'none').map(([, words]) => keyOf(words)))
  })

  const GO_BACK = en(OFFERED.keys.button, { version: TO })
  const CONTINUE_BACK = en('updates.goBack.continue.button', { version: TO })
  it.each(
    PRESS_TEXTS.flatMap(([name, words]) => [
      ['Go back', name, words, offered(), GO_BACK, { action: 'back' }],
      ['Continue going back', name, words, continuingBack(TO), CONTINUE_BACK, { action: 'continue' }]
    ] as const)
  )('%s, %s: %s', async (_button, name, words, status, label, call) => {
    const handoff = await pressInSettings(status, label, PRESS[name]!)
    expect(handoff.mock.calls[0]).toEqual([call])
    const place = installSection()
    const shown = PRESS_TEXTS.filter(([other]) => other !== 'none').map(([, w]) => en(keyOf(w)))
    if (name === 'none') {
      expect(words).toBe('nothing shown')
      for (const text of shown) expect(within(place).queryByText(text)).not.toBeInTheDocument()
      expect(answerFrames(place)).toEqual([])
    } else {
      await waitFor(() => expect(within(place).getByText(en(keyOf(words)))).toBeVisible())
      // The import's own texts for the same states never stand there.
      for (const forward of ['updates.run.checking', 'updates.run.busy', 'updates.restart.expired', 'updates.restart.failed']) {
        expect(within(place).queryByText(en(forward))).not.toBeInTheDocument()
      }
    }
  })

  it('a press on the start-failure card: its checks show there, with the go-back text', async () => {
    const { user, place } = await startFailure(offered(), { updatesHandoff: handoffAnswering(['pending']) })
    // The card's banner draws its box once its text has come (two animation frames after the mount).
    await user.click(await waitFor(() => goBackButton(place)))
    expect(await within(place).findByText(en(keyOf(ANSWERS.pressTexts.checking!)))).toBeVisible()
    expect(window.api.updatesHandoff).toHaveBeenCalledWith({ action: 'back' })
  })

  it('a press in the sheet: its answer shows in the sheet, with the go-back text', async () => {
    const { user, place } = await sheet(offered(), 'unlock', { updatesHandoff: handoffAnswering([{ kind: 'busy' }]) })
    await user.click(goBackButton(place))
    expect(await within(place).findByText(en(keyOf(ANSWERS.pressTexts.busy!)))).toBeVisible()
  })
})

// The 300 ms rule (record §3.7 "What a screen reader hears"; brief-common W-1): a state the press passes through is said
// in the place's region only once it has stood 300 ms; an answer that comes sooner is said at once, the state never.
describe('the press and the place\u{2019}s region: the 300 ms rule', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const regionIn = (container: HTMLElement): HTMLElement => {
    const regions = container.querySelectorAll<HTMLElement>('[role="status"].sr-only')
    expect(regions).toHaveLength(1)
    return regions[0]!
  }
  const saidIn = (region: HTMLElement): string[] => Array.from(region.children, (el) => el.textContent ?? '')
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
  const CHECKING = en(keyOf(ANSWERS.pressTexts.checking!))
  const BUSY = en(keyOf(ANSWERS.pressTexts.busy!))

  async function pressed(answer: Promise<HandoffAnswer>): Promise<HTMLElement> {
    stubUpdates(offered(), { updatesHandoff: vi.fn(() => answer) })
    render(<SettingsScreen tab="updates" />)
    await advance(0)
    await advance(0)
    const region = regionIn(installSection())
    fireEvent.click(goBackButton(document.body))
    await advanceAtOnce(0)
    expect(within(installSection()).getByText(CHECKING)).toBeVisible()
    return region
  }

  it('"Checking whether HilbertRaum can go back here…" is said once it has stood 300 ms (at 299 ms not yet); the answer at once', async () => {
    const answer = deferred<HandoffAnswer>()
    const region = await pressed(answer.promise)
    const { heard, stop } = listen(region)
    await advanceAtOnce(299)
    expect(saidIn(region)).toEqual([])
    await advanceAtOnce(1)
    await advance(40)
    expect(saidIn(region)).toEqual([CHECKING])
    answer.resolve({ kind: 'busy' })
    await advance(50)
    expect(saidIn(region)).toEqual([BUSY])
    stop()
    expect(heard).toEqual([[], [CHECKING], [], [BUSY]])
  })

  it('an answer that comes before 300 ms: the check is never said, the answer at once', async () => {
    const answer = deferred<HandoffAnswer>()
    const region = await pressed(answer.promise)
    const { heard, stop } = listen(region)
    await advanceAtOnce(200)
    answer.resolve({ kind: 'busy' })
    // The answer at once (by 50 ms), and still alone 650 ms later.
    await advance(50)
    expect(saidIn(region)).toEqual([BUSY])
    await advance(650)
    expect(saidIn(region)).toEqual([BUSY])
    stop()
    expect(heard).toEqual([[], [BUSY]])
  })

  // Ruling G5: a refusal's lines are said, each a line of its own; a refused "Go back" press's lead line first, as the
  // frame shows it (record §6.10 "The refusals' texts").
  it('a refused press: its lead line, then the approved text, said at once', async () => {
    const answer = deferred<HandoffAnswer>()
    const region = await pressed(answer.promise)
    answer.resolve({ kind: 'refused', refusal: { code: 'UPD-DRIVE-READ-ONLY', params: {} }, recheck: false })
    await advance(50)
    expect(saidIn(region)).toEqual([en('updates.goBack.refusedLead', { version: TO, runningVersion: RUNNING }), en('updates.drive.readOnly.text')])
  })
})

// ---- The refusals' texts (record §6.10 "The refusals' texts"; answers.json windows; after-lock.json gb03) -------------

/** The approved message a `keysOf` or a bare `reference` names, by its reference code: its text and help keys and the
 *  versions they name (deck §3.2 "Do the approved texts read right under a "Go back" press?"). */
const KEYS_OF: Record<string, { text: string; help: string; helpParams?: MessageParams }> = {
  'UPD-IN-PROGRESS': { text: 'updates.goBack.inProgress.text', help: 'updates.goBack.inProgress.help', helpParams: { version: TO } },
  'UPD-SYNCED-FOLDER': { text: 'updates.drive.syncedFolder.text', help: 'updates.drive.syncedFolder.help' },
  'UPD-DRIVE-READ-ONLY': { text: 'updates.drive.readOnly.text', help: 'updates.drive.readOnly.help' },
  'UPD-CANT-WRITE-DRIVE': { text: 'updates.import.cantWriteDrive.text', help: 'updates.import.cantWriteDrive.help' },
  'UPD-POLICY-MANAGED': { text: 'updates.policy.managed.text', help: 'updates.policy.managed.help' },
  'UPD-POLICY-INVALID': { text: 'updates.policy.invalid.text', help: 'updates.policy.invalid.help' }
}
const WINDOWED = ANSWERS.cases.filter((c): c is typeof c & { expect: { window: Window & { reference: string }; code: string } } => {
  const w = c.expect?.window
  return typeof w === 'object' && w !== null && w.reference !== undefined
})

/** Settings over a "Go back" offer whose press main refuses with `code`; `after`: the status after the answer. */
async function refused(code: string, after: UpdatesStatus, button = en(OFFERED.keys.button, { version: TO }), before = offered()): Promise<HTMLElement> {
  let current = before
  const handoff = vi.fn<PreloadApi['updatesHandoff']>(async () => {
    current = after
    // A golden's code is a string: the refusal is the one it names, with no parameters.
    return { kind: 'refused', refusal: { code, params: {} } as HandoffRefusal, recheck: false }
  })
  const { user } = await settings(() => current, { updatesHandoff: handoff })
  await user.click(await screen.findByRole('button', { name: button }))
  const frame = await waitFor(() => {
    const frames = answerFrames(installSection())
    expect(frames).toHaveLength(1)
    return frames[0]!
  })
  return frame
}

describe('a refused press: the lead line above the approved text, or the go-back texts of their own (answers.json windows)', () => {
  it('the census: every window of the golden names its keys, or its reference is one this file maps', () => {
    for (const c of WINDOWED) {
      const w = c.expect.window
      if (w.keys === undefined) expect(Object.hasOwn(KEYS_OF, w.reference), c.id).toBe(true)
      if (w.keysOf !== undefined && w.reference === 'UPD-IN-PROGRESS') expect(w.keysOf, c.id).toContain(KEYS_OF[w.reference]!.text)
    }
    expect(WINDOWED.length).toBeGreaterThan(0)
  })

  it.each(WINDOWED.map((c) => [c.id, c] as const))('%s', async (id, c) => {
    const w = c.expect.window
    // ga06's world is a "Go back" left unfinished: after the answer the status reads it (its offer's `mode` `back`).
    const after = c.drive.base === 'back-folder' ? continuingBack(TO) : offered()
    const frame = await refused(c.expect.code, after)
    const [textKey, helpKey, helpParams] =
      w.keys !== undefined ? [w.keys[0]!, w.keys[1]!, undefined] : [KEYS_OF[w.reference]!.text, KEYS_OF[w.reference]!.help, KEYS_OF[w.reference]!.helpParams]
    const text = en(textKey, { version: TO, runningVersion: RUNNING })
    const lead = w.lead === undefined || w.lead === false ? [] : [en(w.lead, { version: TO, runningVersion: RUNNING })]
    expect(framePs(frame), id).toEqual([...lead, text])
    expect(helpOf(frame), id).toBe(en(helpKey, helpParams))
    expect(referenceOf(frame), id).toBe(w.reference)
    if (w.copyButton !== undefined) expect(within(frame).queryByRole('button', { name: COPY }) !== null, id).toBe(w.copyButton)
  })

  it('codes-p8.json `notDriveApp`: the refusal UPD-NOT-DRIVE-APP of a `back` call shows its own keys under UPD-GO-BACK-NOT-DRIVE-APP, with the copy button', async () => {
    const n = CODES_P8.notDriveApp
    const frame = await refused(n.handoffRefusedCode, offered())
    expect(framePs(frame)).toEqual([en(n.keys.text, { version: TO })])
    expect(helpOf(frame)).toBe(en(n.keys.help))
    expect(referenceOf(frame)).toBe(n.code)
    expect(within(frame).queryByRole('button', { name: COPY }) !== null).toBe(n.copyButton)
  })

  it('a "Restart and update" refused the same way keeps P7\u{2019}s texts: no lead line, its own codes', async () => {
    const ready = updatesStatus({ runningVersion: RUNNING, drive: preparedDrive({ staged: { version: '1.2.0' }, offer: { kind: 'ready', version: '1.2.0' }, goBack: { version: TO } }) })
    const frame = await refused('UPD-DRIVE-READ-ONLY', ready, 'Restart and update', ready)
    expect(framePs(frame)).toEqual([en('updates.drive.readOnly.text')])
    expect(referenceOf(frame)).toBe('UPD-DRIVE-READ-ONLY')
  })

  // offers-p8.json `press`: a press on "Continue going back" shows the same texts; the cap of three
  // `updates.goBack.blocked.*` (gb03, whose main side is updates-go-back.test.ts's), a refusal the lead line.
  it('"Continue going back" at the cap of three (offers-p8.json `press.cap`; after-lock.json gb03): the blocked texts under UPD-GO-BACK-BLOCKED, no lead', async () => {
    expect(OFFERS_P8.press.cases).toBe('../go-back/after-lock.json gb03')
    const gb03 = AFTER_LOCK.cases.find((c) => c.id === 'gb03-continue-going-back-at-the-cap')!
    expect(gb03.expect.window!.keys).toEqual(OFFERS_P8.press.cap)
    const frame = await refused(gb03.expect.code!, continuingBack(TO), en('updates.goBack.continue.button', { version: TO }), continuingBack(TO))
    expect(framePs(frame)).toEqual([en(OFFERS_P8.press.cap[0]!, { version: TO })])
    expect(helpOf(frame)).toBe(en(OFFERS_P8.press.cap[1]!))
    expect(referenceOf(frame)).toBe(gb03.expect.window!.reference)
  })

  it('"Continue going back" refused by a check (offers-p8.json `press.refusalLead`): the lead line above the approved text', async () => {
    const frame = await refused('UPD-DRIVE-READ-ONLY', continuingBack(TO), en('updates.goBack.continue.button', { version: TO }), continuingBack(TO))
    expect(framePs(frame)).toEqual([en(OFFERS_P8.press.refusalLead, { version: TO, runningVersion: RUNNING }), en('updates.drive.readOnly.text')])
    expect(referenceOf(frame)).toBe('UPD-DRIVE-READ-ONLY')
  })
})

// ---- The dialog (answers.json ga17; record §6.10 "The order"; deck §3.2) ---------------------------------------------

describe('the "Go back" dialog (answers.json ga17)', () => {
  const ga17 = ANSWERS.cases.find((c) => c.id === 'ga17-dialog')!
  /** The dialog after a `confirm` with `mac`; the paragraphs in order. */
  async function dialogOf(
    mac: boolean,
    over: Partial<PreloadApi> = {}
  ): Promise<{ dialog: HTMLElement; user: UserEvent; handoff: ReturnType<typeof handoffAnswering> }> {
    const handoff = handoffAnswering([{ kind: 'confirm', token: 'tok-17', version: TO, mac }, { kind: 'quitting' }])
    const { user } = await settings(offered(), { updatesHandoff: handoff, ...over })
    await user.click(goBackButton(document.body))
    return { dialog: await screen.findByRole('alertdialog'), user, handoff }
  }
  const paragraphs = (dialog: HTMLElement): string[] => Array.from(dialog.querySelectorAll('.modal-body > p'), (p) => p.textContent ?? '')

  it('its title, then what happens, what is kept, what it costs, the Mac sentence (a drive with the Mac app), and P7\u{2019}s last paragraph; Not now and the label pressed; no reference line', async () => {
    const keys = (ga17.expect!.window as Window).dialog!
    expect(ga17.expect!.mac).toBe(true)
    const { dialog } = await dialogOf(true)
    const params = { version: ga17.expect!.version!, runningVersion: RUNNING }
    expect(within(dialog).getByRole('heading', { name: en(keys[0]!, params) })).toBeVisible()
    expect(dialog).toHaveAccessibleName(en(keys[0]!, params))
    expect(paragraphs(dialog)).toEqual([...keys.slice(1).map((key) => en(key, params)), en('updates.restart.dialog.help')])
    expect(dialog).toHaveAccessibleDescription(en(keys[1]!))
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual([en('updates.restart.dialog.notNow'), en(OFFERED.keys.button, params)])
    expect(dialog.textContent).not.toContain('Reference:')
    expect(within(dialog).getByRole('button', { name: en('updates.restart.dialog.notNow') })).toHaveFocus()
  })

  // Owner 2026-12-29 (docs/app-updates.md §5.7 "The start file on Linux").
  it('on Linux: the paragraph on the start file last, under the help that names it', async () => {
    const { dialog } = await dialogOf(true, { platform: 'linux' })
    expect(paragraphs(dialog).slice(-3)).toEqual([
      en('updates.goBack.dialog.mac'),
      en('updates.restart.dialog.help'),
      en('updates.notice.linuxStartFile')
    ])
  })

  it('no Mac app on the drive: no Mac sentence', async () => {
    const { dialog } = await dialogOf(false)
    expect(paragraphs(dialog)).not.toContain(en('updates.goBack.dialog.mac'))
    expect(paragraphs(dialog)).toHaveLength(4)
  })

  it('its confirm sends `confirm` with the token; Not now sends `abort`', async () => {
    const first = await dialogOf(false)
    await first.user.click(within(first.dialog).getByRole('button', { name: en(OFFERED.keys.button, { version: TO }) }))
    await waitFor(() => expect(first.handoff.mock.calls).toEqual([[{ action: 'back' }], [{ action: 'confirm', confirmToken: 'tok-17' }]]))
    cleanup()
    const second = await dialogOf(false)
    await second.user.click(within(second.dialog).getByRole('button', { name: en('updates.restart.dialog.notNow') }))
    await waitFor(() => expect(second.handoff.mock.calls).toEqual([[{ action: 'back' }], [{ action: 'abort', confirmToken: 'tok-17' }]]))
  })

  // Rulings Q8 (T7.1 part C) for a "Go back" press: a `confirm` that comes after the tab was left opens the "Go back"
  // dialog once at the next import place while main still offers "Go back" to the version it names; else it is dropped.
  it.each<[string, UpdatesStatus, boolean]>([
    ['main still offers it to that version: the dialog opens at the next import place', offered(), true],
    ['main offers it to another version: dropped, no dialog', updatesStatus({ runningVersion: RUNNING, drive: preparedDrive({ goBack: { version: '0.9.0' } }) }), false],
    ['the offer is gone: dropped, no dialog', notOffered(), false]
  ])('a late `confirm` of "Go back": %s', async (_title, after, opens) => {
    const main = { status: offered(), reads: 0 }
    const answer = deferred<HandoffAnswer>()
    const read = (): UpdatesStatus => {
      main.reads += 1
      return main.status
    }
    const { user } = await settings(read, { updatesHandoff: vi.fn(() => answer.promise) })
    await user.click(goBackButton(document.body))
    cleanup()
    main.status = after
    const before = main.reads
    answer.resolve({ kind: 'confirm', token: 'tok-late', version: TO, mac: false })
    await waitFor(() => expect(main.reads).toBeGreaterThan(before))
    await act(async () => {})

    const redeem = vi.fn(async (): Promise<HandoffAnswer> => ({ kind: 'aborted' }))
    stubUpdates(read, { updatesHandoff: redeem })
    render(<SettingsScreen tab="updates" />)
    // The dialog, when it opens, hides the page behind it: wait for the tab's own import place to have read first.
    await waitFor(() => expect(document.querySelector('.update-import-place')).not.toBeNull())
    await act(async () => {})
    if (!opens) {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(redeem).not.toHaveBeenCalled()
      return
    }
    const dialog = await screen.findByRole('alertdialog', { name: en('updates.goBack.dialog.title', { version: TO }) })
    await userEvent.setup().click(within(dialog).getByRole('button', { name: en('updates.restart.dialog.notNow') }))
    expect(redeem.mock.calls).toEqual([[{ action: 'abort', confirmToken: 'tok-late' }]])
  })
})

// ---- "Continue going back" (offers-p8.json `matrix` windows) ---------------------------------------------------------

describe('"Continue going back" (offers-p8.json `matrix` windows)', () => {
  const WINDOWS = OFFERS_P8.matrix.filter((c): c is typeof c & { window: MatrixWindow; offer: Extract<UpdateOffer, { kind: 'continue' }> } => c.window !== undefined)
  const statusOf = (offer: Extract<UpdateOffer, { kind: 'continue' }>): UpdatesStatus => continuingBack(offer.to)
  const toParams = (offer: Extract<UpdateOffer, { kind: 'continue' }>): MessageParams => (offer.to === null ? {} : { version: offer.to })

  it('the census: the windows are the go-back offers\u{2019}', () => {
    expect(WINDOWS.map((c) => c.offer.mode)).toEqual(WINDOWS.map(() => 'back'))
    expect(WINDOWS.length).toBeGreaterThan(0)
  })

  it.each(WINDOWS.map((c) => [c.id, c] as const))('%s: Settings → Updates: the line in the import button\u{2019}s place and the button beside it', async (_id, c) => {
    await settings(statusOf(c.offer))
    const line = Array.from(installSection().querySelectorAll<HTMLElement>('.banner')).find((b) => referenceOf(b) === c.window.importPlaceLine.code)!
    expect(line).toBeDefined()
    expect(framePs(line)).toEqual([en(c.window.importPlaceLine.keys[0]!)])
    expect(helpOf(line)).toBe(en(c.window.importPlaceLine.keys[1]!, toParams(c.offer)))
    expect(within(line).getByRole('button', { name: en(c.window.button.key, toParams(c.offer)) })).toBeVisible()
  })

  it.each(WINDOWS.map((c) => [c.id, c] as const))('%s: Home: the offer as a notice, its text, help and button', async (_id, c) => {
    await home(statusOf(c.offer))
    const notice = document.querySelector<HTMLElement>('.update-notice-slot > .banner')!
    expect(framePs(notice)).toEqual([en(c.window.text, toParams(c.offer))])
    expect(helpOf(notice)).toBe(en(c.window.help ?? 'updates.goBack.continue.help'))
    expect(within(notice).getByRole('button', { name: en(c.window.button.key, toParams(c.offer)) })).toBeVisible()
  })

  it.each(WINDOWS.filter((c) => c.window.call !== undefined).map((c) => [c.id, c] as const))('%s: its call, and its dialog with no code', async (_id, c) => {
    const handoff = handoffAnswering([{ kind: 'confirm', token: 'tok-c', version: RUNNING, mac: true }])
    const { user } = await settings(statusOf(c.offer), { updatesHandoff: handoff })
    const label = en(c.window.button.key, toParams(c.offer))
    await user.click(await screen.findByRole('button', { name: label }))
    expect(handoff.mock.calls[0]).toEqual([c.window.call])
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveAccessibleName(en(c.window.dialog!.title))
    expect(c.window.dialog!.code).toBeNull()
    expect(dialog.textContent).not.toContain('Reference:')
    // Deck §3.2: its body is the "Go back" dialog's first paragraph, the Mac sentence and P7's last paragraph; its confirm
    // the label pressed.
    expect(Array.from(dialog.querySelectorAll('.modal-body > p'), (p) => p.textContent)).toEqual([
      en('updates.goBack.dialog.text'),
      en('updates.goBack.dialog.mac'),
      en('updates.restart.dialog.help')
    ])
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual([en('updates.restart.dialog.notNow'), label])
  })

  it('beside a policy line, not UPD-IN-PROGRESS: the go-back form of "You can still finish it" and of Continue\u{2019}s help (S-9, A8)', async () => {
    await settings(continuingBack(TO, { policy: { install: 'managed', maxVersion: null, file: 'read' } }))
    const line = Array.from(installSection().querySelectorAll<HTMLElement>('.banner')).find((b) => referenceOf(b) === 'UPD-POLICY-MANAGED')!
    expect(framePs(line)).toEqual([en('updates.policy.managed.text'), en('updates.goBack.continue.stillFinish')])
    expect(helpOf(line)).toBe(en('updates.goBack.continue.help'))
    expect(within(line).getByRole('button', { name: en('updates.goBack.continue.button', { version: TO }) })).toBeVisible()
  })
})

// ---- The go-back outcome notices (codes-p8.json `goBackOutcomes`; outcome-p8.json windows) ---------------------------

/** An outcome of a reverse apply's line naming 1.1.0, `to` 1.0.0 (outcome-p8.json p8o01, p8o08, p8o10, p8o11). */
function goBackOutcome(code: UpdateOutcome['code'], to: string | null = TO, retry = false): UpdateOutcome {
  return (code === 'UPD-GO-BACK-BLOCKED' ? { code, version: RUNNING, params: { to, retry } } : { code, version: RUNNING, params: { to } }) as UpdateOutcome
}
/** A status whose outcome is `outcome`, with what main answers beside it: a TIMEOUT while the "Go back" is unfinished
 *  (its `continue` offer), else "Go back" offered. */
const withOutcome = (outcome: UpdateOutcome, over: Parameters<typeof preparedDrive>[0] = {}): UpdatesStatus =>
  outcome.code === 'UPD-GO-BACK-TIMEOUT' ? continuingBack(outcome.params.to, { outcome, ...over }) : offered({ outcome, ...over })
const slotNotice = (): HTMLElement => document.querySelector<HTMLElement>('.update-notice-slot > .banner')!
const buttonsOf = (banner: HTMLElement): string[] =>
  within(banner)
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
    .filter((name) => name !== COPY && name !== 'Dismiss')

describe('the go-back outcome notices (codes-p8.json `goBackOutcomes`)', () => {
  it.each(CODES_P8.goBackOutcomes.map((entry) => [entry.code, entry] as const))('%s on Home: its texts naming the versions, its reference and copy button, no button but its ✕ while `retry` is false', async (_code, entry) => {
    await home(withOutcome(goBackOutcome(entry.code)))
    const notice = slotNotice()
    expect(referenceOf(notice)).toBe(entry.code)
    expect(framePs(notice)).toEqual([en(entry.keys.text, { version: TO, runningVersion: RUNNING })])
    expect(helpOf(notice)).toBe(en(entry.keys.help, { version: TO }))
    expect(within(notice).queryByRole('button', { name: COPY }) !== null).toBe(entry.copyButton)
    expect(buttonsOf(notice)).toEqual([])
  })

  const BLOCKED = CODES_P8.goBackOutcomes.find((entry) => entry.code === 'UPD-GO-BACK-BLOCKED')!
  it('UPD-GO-BACK-BLOCKED with `retry` on Home: "Try again on this computer" makes the `back` call, and its checks show in the slot', async () => {
    expect(BLOCKED.buttons.map((b) => b.does)).toEqual(['the back call'])
    const { user } = await home(withOutcome(goBackOutcome('UPD-GO-BACK-BLOCKED', TO, true)), { updatesHandoff: handoffAnswering(['pending']) })
    const notice = slotNotice()
    expect(buttonsOf(notice)).toEqual([en(BLOCKED.buttons[0]!.key)])
    await user.click(within(notice).getByRole('button', { name: en(BLOCKED.buttons[0]!.key) }))
    expect(window.api.updatesHandoff).toHaveBeenCalledWith({ action: 'back' })
    expect(await within(document.querySelector<HTMLElement>('.update-notice-slot')!).findByText(en(keyOf(ANSWERS.pressTexts.checking!)))).toBeVisible()
  })

  it('UPD-GO-BACK-BLOCKED with `retry` on the unlock card: the button makes the `back` call', async () => {
    const { user, card } = await unlockCard(withOutcome(goBackOutcome('UPD-GO-BACK-BLOCKED', TO, true)), { updatesHandoff: handoffAnswering(['pending']) })
    const notice = card.querySelector<HTMLElement>('.update-notice-slot > .banner')!
    expect(referenceOf(notice)).toBe('UPD-GO-BACK-BLOCKED')
    await user.click(within(notice).getByRole('button', { name: en(BLOCKED.buttons[0]!.key) }))
    expect(window.api.updatesHandoff).toHaveBeenCalledWith({ action: 'back' })
  })

  // codes-p8.json `buttons[0].when`: "and "Go back" is offered now".
  it('UPD-GO-BACK-BLOCKED with `retry` on Home while main offers no "Go back": no button', async () => {
    await home(updatesStatus({ runningVersion: RUNNING, drive: preparedDrive({ outcome: goBackOutcome('UPD-GO-BACK-BLOCKED', TO, true) }) }))
    const notice = slotNotice()
    expect(referenceOf(notice)).toBe('UPD-GO-BACK-BLOCKED')
    expect(buttonsOf(notice)).toEqual([])
  })

  it('UPD-GO-BACK-BLOCKED with `retry` in Settings → Updates, where "Go back" stands: no button', async () => {
    await settings(withOutcome(goBackOutcome('UPD-GO-BACK-BLOCKED', TO, true)))
    const notice = slotNotice()
    expect(referenceOf(notice)).toBe('UPD-GO-BACK-BLOCKED')
    expect(buttonsOf(notice)).toEqual([])
    expect(goBackButton(document.body)).toBeVisible()
  })

  it.each(OUTCOME_P8.cases.filter((c) => c.window !== undefined).map((c) => [c.id, c] as const))('%s: the texts that name no target (outcome-p8.json `window`)', async (_id, c) => {
    await home(withOutcome(c.outcome))
    const notice = slotNotice()
    expect(referenceOf(notice)).toBe(c.outcome.code)
    expect(framePs(notice)).toEqual([en(c.window!.keys[0]!)])
    expect(helpOf(notice)).toBe(en(c.window!.keys[1]!))
  })

  // codes-p8.json `ranks`: the three go-back failures rank with the failures (above the sweep's notice, the first of the
  // outcome rank); UPD-GO-BACK-SYNCED with the outcomes (below it).
  const SWEEP = { notice: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} } } as const
  it.each(CODES_P8.goBackOutcomes.map((entry) => [entry.code, entry.rank] as const))('%s ranks as %s (Settings → Updates, with the sweep\u{2019}s notice standing)', async (code, rank) => {
    expect(CODES_P8.ranks.failure.includes(code)).toBe(rank === 'failure')
    if (rank !== 'failure') expect(CODES_P8.ranks.outcomeInThisOrder.flat()).toContain(code)
    await settings(withOutcome(goBackOutcome(code), SWEEP))
    expect(referenceOf(slotNotice())).toBe(rank === 'failure' ? code : 'UPD-FILE-DAMAGED-ON-DRIVE')
  })
})

// ---- "Last update attempt" (codes-p8.json `lastAttempt`) -------------------------------------------------------------

describe('"Last update attempt" of a reverse apply\u{2019}s line (codes-p8.json `lastAttempt`)', () => {
  const lineIn = (place: ParentNode): string => place.querySelector('.update-last-attempt dd')?.textContent ?? ''
  it.each(Object.entries(CODES_P8.lastAttempt.byCode))('%s, mode back: %s with the line\u{2019}s version, in Settings → Updates and in the sheet', async (code, key) => {
    const lastAttempt: UpdateLastAttempt = { code, version: RUNNING, mode: 'back', to: TO }
    const want = en(key, { version: TO, runningVersion: RUNNING })
    await settings(offered({ lastAttempt }))
    expect(lineIn(document)).toBe(want)
    cleanup()
    const { place } = await sheet(offered({ lastAttempt }), 'unlock')
    expect(lineIn(place)).toBe(want)
  })

  it('the same code of a forward line keeps P7\u{2019}s text', async () => {
    await settings(offered({ lastAttempt: { code: 'io-error', version: RUNNING, mode: 'forward', to: null } }))
    expect(lineIn(document)).toBe(en('updates.lastAttempt.ioError', { version: RUNNING }))
  })
})

// ---- UPD-APP-DAMAGED's help while "Go back" is offered (codes-p8.json `appDamaged`; record §6.9 (2a)) ------------------

describe('UPD-APP-DAMAGED: `.help` while "Go back" is offered, `.helpNoGoBack` otherwise', () => {
  const HELP = en('updates.outcome.appDamaged.help', { version: TO, runningVersion: RUNNING, address: UPDATE_ADDRESS })
  const HELP_NO = en('updates.outcome.appDamaged.helpNoGoBack')
  it.each([
    ['Home', true],
    ['Home', false],
    ['Settings → Updates', true],
    ['Settings → Updates', false]
  ] as const)('%s, offered %s', async (where, goBack) => {
    expect(CODES_P8.appDamaged.keys.help).toContain('updates.outcome.appDamaged.help while')
    const status = updatesStatus({
      runningVersion: RUNNING,
      drive: preparedDrive({ appDamaged: { systems: ['darwin'] }, goBack: goBack ? { version: TO } : null })
    })
    if (where === 'Home') await home(status)
    else await settings(status)
    const notice = slotNotice()
    expect(referenceOf(notice)).toBe('UPD-APP-DAMAGED')
    expect(helpOf(notice)).toBe(goBack ? HELP : HELP_NO)
  })
})
