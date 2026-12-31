// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PreloadApi } from '../../src/preload'
import { t, type MessageKey } from '../../src/shared/i18n'
import type { AfterUpdateInfo, PolicyStatus } from '../../src/shared/types'
import type { UpdatesStatus } from '../../src/shared/updates/import-types'
import { stubHomeApi } from '../helpers/home-screen'
import { downloadsAllowedPolicy, stubModelsApi } from '../helpers/model-fixtures'
import { stubApi } from '../helpers/renderer'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { makePolicyStatus, outcomeOf, preparedDrive, updatesStatus } from '../helpers/status'

// The "After the update" card (app-update T8.10; F-32; docs/app-updates.md §6.4 "The part", "When it shows, and how
// long", "Where its state is kept", "What clears it"; §6.9 "The \"After the update\" card", "W-32's lines"; §5.7 "One
// notice at a time" (P8)), on Home directly below the notice slot and at the top of the AI Model screen. The golden
// after-update/card.json is read by id, never copied: each case is a new start of the renderer (its modules loaded
// again, as HomeUpdateNotice.test.tsx's `homeStart`), since a closed "Updated to version", the once-per-window clear of
// a dismissal and a failed write's hiding live as long as their modules. A golden names keys, never a text: the texts
// here are the `en` catalog's for those keys.

interface CardPart {
  part: 1 | 3 | 4
  keys?: MessageKey[]
  reference?: string
  copyButton?: boolean
  help?: MessageKey
  title?: MessageKey
  items?: Array<{ key: MessageKey; name: string; sizeBytes: number }>
  then?: MessageKey[]
  lines?: Array<{ key: MessageKey; name?: string; id?: string; sizeBytes?: number }>
}
interface CardCase {
  id: string
  updated: boolean
  afterUpdate: AfterUpdateInfo | null
  stored: string | string[] | null
  slot: string | string[]
  gate: 'allowed' | 'policy' | 'switch'
  place: Place
  event?: string
  expect: {
    shows?: boolean
    parts?: CardPart[]
    partsInOrder?: number[]
    part3Then?: MessageKey[]
    buttons?: Array<{ key: MessageKey; opens?: string }>
    afterX?: {
      noticeCall?: { event: string; code: string }
      stored?: string | null
      partOneHiddenForThisRun?: boolean
      hiddenOn?: Place[]
      hiddenForThisWindow?: boolean
    }
    storedAfter?: string | null
    card?: boolean
    slotShows?: string
  }
}
interface CardGolden {
  storage: { key: string }
  cases: CardCase[]
}
type Place = 'Home' | 'AI Model' | 'Settings > Updates'

const CARD = JSON.parse(
  readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'after-update', 'card.json'), 'utf8')
) as CardGolden
const byId = (id: string): CardCase => CARD.cases.find((c) => c.id === id)!
const KEY = CARD.storage.key

/** card.json: "Running version 1.1.0"; `updated` names it. */
const RUNNING = '1.1.0'
/** `drive.updated`'s summary, so part (1)'s "About this update" stands (its keys name `updates.staged.summaryTitle`). */
const SUMMARY = 'What is new in this version.'

/** What each `opens` of card.json's buttons asks App to open (`resolveNavTarget`, navigation.ts). */
const OPENS: Record<string, string> = {
  "the AI Model screen's Browse models": 'models:browse',
  'the AI Model screen': 'models'
}

/** schema.md `gate`: computeDownloadGate's three states, as `getPolicy` answers them. */
const GATE: Record<CardCase['gate'], () => PolicyStatus> = {
  allowed: () => downloadsAllowedPolicy(),
  policy: () => makePolicyStatus(),
  switch: () => makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: false })
}

/** schema.md `slot`: what stands for the place's notice slot to show, beside `updated`. */
function slotDrive(slot: string): Partial<Parameters<typeof preparedDrive>[0]> {
  if (slot === 'none') return {}
  // A failure or an outcome of last-result.txt names a version other than the running one.
  if (slot === 'UPD-IO-ERROR' || slot === 'UPD-FALLBACK') return { outcome: outcomeOf(slot, '1.2.0') }
  if (slot === 'UPD-APP-DAMAGED') return { appDamaged: { systems: ['win32'] } }
  // Not a card.json slot: the sweep's notice (code 29), first in the outcome rank (§5.7 :2737; rulings-1 Q1).
  if (slot === 'UPD-FILE-DAMAGED-ON-DRIVE') return { notice: { code: slot, params: {} } }
  throw new Error(`no slot ${slot}`)
}

const asList = <T,>(value: T | T[]): T[] => (Array.isArray(value) ? value : [value])

interface Inputs {
  status: UpdatesStatus
  facts: () => AfterUpdateInfo | null
  /** What `getPolicy` answers; an error: its read fails. */
  policy: PolicyStatus | Error
  stored: string | null
}

function inputsOf(c: CardCase, stored: string | null = asList(c.stored)[0] ?? null, slot = asList(c.slot)[0]!): Inputs {
  return {
    status: updatesStatus({
      runningVersion: RUNNING,
      drive: preparedDrive({ updated: c.updated ? { version: RUNNING, summary: { en: SUMMARY } } : null, ...slotDrive(slot) })
    }),
    facts: () => c.afterUpdate,
    policy: GATE[c.gate](),
    stored
  }
}

interface Started {
  notice: Mock<PreloadApi['updatesNotice']>
  onNavigate: Mock<(target: string) => void>
  /** Main's payload-free `models:afterUpdateChanged`. */
  fireChanged: () => Promise<void>
  /** The place rendered again in the same start (another screen, then back). */
  mount: (where: Place) => Promise<void>
}

/** A new start of the renderer, `place` over `inputs`. */
async function start(place: Place, inputs: Inputs): Promise<Started> {
  vi.resetModules()
  const { I18nProvider } = await import('../../src/renderer/i18n')
  const { HomeScreen } = await import('../../src/renderer/screens/HomeScreen')
  const { ModelsScreen } = await import('../../src/renderer/screens/ModelsScreen')
  const { SettingsScreen } = await import('../../src/renderer/screens/SettingsScreen')
  if (inputs.stored !== null) window.localStorage.setItem(KEY, inputs.stored)
  const notice = vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' }))
  const onNavigate = vi.fn<(target: string) => void>()
  // T8.8a fix round 1, K1 (a recorded setup change): the place's update status read listens too (Home's slot, Settings →
  // Updates), so every listener is kept and the event reaches each. _Was:_ one listener, the last one subscribed, and
  // Settings → Updates' stubs without the event.
  const listeners = new Set<() => void>()
  const reads: Partial<PreloadApi> = {
    updatesStatus: vi.fn(async () => inputs.status),
    updatesNotice: notice,
    afterUpdate: vi.fn(async () => inputs.facts()),
    onAfterUpdateChanged: vi.fn((cb: () => void) => {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    }),
    getPolicy: vi.fn(async () => {
      if (inputs.policy instanceof Error) throw inputs.policy
      return inputs.policy
    })
  }
  const mount = async (where: Place): Promise<void> => {
    if (where === 'Home') stubHomeApi(reads)
    else if (where === 'AI Model') stubModelsApi(reads)
    else stubApi({ updatesStatus: reads.updatesStatus, updatesNotice: notice, onAfterUpdateChanged: reads.onAfterUpdateChanged })
    render(
      <I18nProvider>
        {where === 'Home' ? (
          <HomeScreen onNavigate={onNavigate} />
        ) : where === 'AI Model' ? (
          <ModelsScreen onNavigate={onNavigate} />
        ) : (
          <SettingsScreen tab="updates" />
        )}
      </I18nProvider>
    )
    await waitFor(() => expect(window.api.updatesStatus).toHaveBeenCalled())
    if (where !== 'Settings > Updates') await waitFor(() => expect(window.api.afterUpdate).toHaveBeenCalled())
    await settle()
  }
  await mount(place)
  return {
    notice,
    onNavigate,
    fireChanged: async () => {
      await act(async () => {
        for (const listener of [...listeners]) listener()
      })
      await settle()
    },
    mount
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => {})
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

/** The card's wrapper (it stays in its place once the card has shown) and the card itself. */
const wrapper = (): HTMLElement | null => document.querySelector<HTMLElement>('.after-update-card')
const card = (): HTMLElement | null => document.querySelector<HTMLElement>('.after-update-card > .banner')

/** The codes the place's notice slot shows, read from its reference line (HomeUpdateNotice.test.tsx's `slotCodes`). */
const slotCodes = (): string[] =>
  Array.from(document.querySelectorAll('.update-notice-slot > .banner'), (banner) => {
    const line = Array.from(banner.querySelectorAll('p'), (p) => p.textContent ?? '').find((text) => text.startsWith('Reference: '))
    return line === undefined ? '?' : line.slice('Reference: '.length)
  })

/** One line of each part that only that part shows: which parts stand, in their order. */
const MARKER: Record<number, string> = {
  1: t('en', 'updates.outcome.updated.text', { version: RUNNING }),
  3: t('en', 'updates.after.newModels.how'),
  4: t('en', 'updates.after.models.title')
}
function partsShown(): number[] {
  const shown = card()
  if (shown === null) return []
  return Object.entries(MARKER)
    .map(([part, text]) => [Number(part), within(shown).queryByText(text)] as const)
    .filter((entry): entry is readonly [number, HTMLElement] => entry[1] !== null)
    .sort(([, a], [, b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    .map(([part]) => part)
}

function expectInOrder(elements: HTMLElement[]): void {
  for (let i = 1; i < elements.length; i++) {
    expect(elements[i - 1]!.compareDocumentPosition(elements[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, `line ${i}`).toBeTruthy()
  }
}

const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A line of `key` with its `{size}` left open: card.json leaves the size's text unasserted (`notAsserted`). */
function sized(key: MessageKey, params: Record<string, string>): RegExp {
  const [before, after] = t('en', key, { ...params, size: '@@SIZE@@' }).split('@@SIZE@@')
  return new RegExp(`^${escapeRe(before!)}(.+)${escapeRe(after!)}$`)
}

const COPY = t('en', 'updates.support.copy')
const HELPS: MessageKey[] = ['updates.outcome.updated.help', 'updates.outcome.updated.helpWithNews']

function expectPart(shown: HTMLElement, part: CardPart): void {
  const one = (text: string | RegExp): HTMLElement => within(shown).getByText(text)
  if (part.part === 1) {
    const [textKey, summaryKey] = part.keys!
    const title = within(shown).getByRole('heading', { name: t('en', summaryKey!) })
    expectInOrder([one(t('en', textKey!, { version: RUNNING })), title, one(SUMMARY)])
    expect(title.tagName).toBe('H2')
    // "What you can do": the case's help, never the other one.
    expect(one(t('en', part.help!, { version: RUNNING }))).toBeInTheDocument()
    for (const other of HELPS.filter((key) => key !== part.help)) {
      expect(within(shown).queryByText(t('en', other, { version: RUNNING }))).toBeNull()
    }
    expect(one(t('en', 'updates.notice.reference', { code: part.reference! }))).toBeInTheDocument()
    expect(within(shown).queryByRole('button', { name: COPY }) !== null).toBe(part.copyButton)
    return
  }
  if (part.part === 3) {
    const count = part.items!.length
    const title = within(shown).getByRole('heading', { name: t('en', part.title!, { count: String(count) }) })
    const items = part.items!.map((item) => one(sized(item.key, { name: item.name })))
    expectInOrder([title, ...items, ...part.then!.map((key) => one(t('en', key)))])
    return
  }
  const title = within(shown).getByRole('heading', { name: t('en', part.title!) })
  const lines = part.lines!.map((line) =>
    line.key === 'updates.after.models.redownload'
      ? one(sized(line.key, { name: line.name! }))
      : one(t('en', line.key, { ...(line.name !== undefined ? { name: line.name } : {}), ...(line.id !== undefined ? { id: line.id } : {}) }))
  )
  expectInOrder([title, ...lines])
}

/** The case's `expect`, at the place it names (or `where`). */
async function expectCase(c: CardCase, s: Started, slot: string): Promise<void> {
  const e = c.expect
  if (e.shows === false) {
    expect(card()).toBeNull()
    return
  }
  const shown = card()!
  expect(shown).not.toBeNull()
  // No live role of its own (§3.7, as every update notice): the card's region says what is news.
  expect(shown).not.toHaveAttribute('role')
  if (e.parts !== undefined) {
    expect(partsShown()).toEqual(e.parts.map((p) => p.part))
    for (const part of e.parts) expectPart(shown, part)
  }
  if (e.partsInOrder !== undefined) expect(partsShown()).toEqual(e.partsInOrder)
  if (e.part3Then !== undefined) {
    expectInOrder(e.part3Then.map((key) => within(shown).getByText(t('en', key))))
  } else if (partsShown().includes(3)) {
    // Downloads allowed: no gate line.
    for (const key of ['models.downloads.blockedByPolicy', 'models.downloads.enableInSettings'] as const) {
      expect(within(shown).queryByText(t('en', key))).toBeNull()
    }
  }
  if (e.storedAfter !== undefined) expect(window.localStorage.getItem(KEY)).toBe(e.storedAfter)
  // `shown` for UPD-UPDATED once per mount while part (1) stands (§5.7 "When a shown notice is logged"); none else.
  const updatedCalls = s.notice.mock.calls.filter(([call]) => call?.code === 'UPD-UPDATED').map(([call]) => call?.event)
  expect(updatedCalls).toEqual(partsShown().includes(1) ? ['shown'] : [])
  if (c.place === 'Home') {
    // Home's slot never chooses UPD-UPDATED (codes-p8.json `ranks.homeSlotNeverChooses`): the line never stands twice.
    expect(slotCodes()).toEqual(slot === 'none' ? [] : [slot])
    if (slot !== 'none') expect(document.querySelector('.update-notice-slot')!.nextElementSibling).toBe(wrapper())
  }
  if (c.place === 'AI Model') {
    // At the top of the screen: under its heading, before the screen's first control and its engine banners.
    const h1 = screen.getByRole('heading', { level: 1 })
    expectInOrder([h1, shown, screen.getByRole('button', { name: t('en', 'models.verifyAll') })])
  }
  if (e.buttons !== undefined) {
    const names = within(shown)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
    expect(names.sort()).toEqual(e.buttons.map((b) => t('en', b.key)).sort())
    const go = e.buttons.find((b) => b.opens !== undefined)
    if (go !== undefined) {
      await userEvent.setup().click(within(shown).getByRole('button', { name: t('en', go.key) }))
      expect(s.onNavigate.mock.calls).toEqual([[OPENS[go.opens!]]])
    }
  }
}

describe('the "After the update" card (T8.10; after-update/card.json)', () => {
  // The cases with an x (`event`) have rows of their own below.
  const SHOWN = CARD.cases.filter((c) => c.expect.shows !== undefined && c.event === undefined)
  it.each(SHOWN.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    for (const stored of asList(c.stored)) {
      for (const slot of asList(c.slot)) {
        const s = await start(c.place, inputsOf(c, stored, slot))
        await expectCase(c, s, slot)
        cleanup()
        window.localStorage.clear()
      }
    }
  })

  it('cd10-x-before-the-facts: the x reports `closed`, hides part (1) for the run and stores nothing; the event then brings the facts, and the region says the parts that came', async () => {
    const c = byId('cd10-x-before-the-facts')
    const later = byId('cd11-x-with-the-facts').afterUpdate
    let facts: AfterUpdateInfo | null = c.afterUpdate
    const s = await start(c.place, { ...inputsOf(c), facts: () => facts })
    await expectCase(c, s, 'none')
    await userEvent.setup().click(within(card()!).getByRole('button', { name: t('en', 'common.dismiss') }))
    expect(s.notice).toHaveBeenLastCalledWith(c.expect.afterX!.noticeCall)
    expect(window.localStorage.getItem(KEY)).toBe(c.expect.afterX!.stored)
    expect(partsShown()).toEqual([])
    expect(document.activeElement).toBe(wrapper())

    facts = later
    await s.fireChanged()
    expect(partsShown()).toEqual([3, 4])
    const region = wrapper()!.querySelector('[role="status"].sr-only') as HTMLElement
    await waitFor(() => expect(region).toHaveTextContent(t('en', 'updates.after.models.title')))
    expect(region).toHaveTextContent(t('en', 'updates.after.newModels.title.other', { count: String(later!.newModels.length) }))

    // Part (1) stays hidden for this run at the next mount.
    cleanup()
    await s.mount('Home')
    expect(partsShown()).toEqual([3, 4])
  })

  it('cd11-x-with-the-facts: the x reports `closed` for UPD-UPDATED, stores the dismissal and hides the card on Home and on the AI Model screen', async () => {
    const c = byId('cd11-x-with-the-facts')
    const s = await start(c.place, inputsOf(c))
    expect(partsShown()).toEqual([1, 3, 4])
    await userEvent.setup().click(within(card()!).getByRole('button', { name: t('en', 'common.dismiss') }))
    expect(s.notice).toHaveBeenLastCalledWith(c.expect.afterX!.noticeCall)
    expect(window.localStorage.getItem(KEY)).toBe(c.expect.afterX!.stored)
    expect(card()).toBeNull()
    // The card's place keeps the focus (as the slot's, §3.7).
    expect(document.activeElement).toBe(wrapper())
    for (const place of c.expect.afterX!.hiddenOn!) {
      cleanup()
      await s.mount(place)
      expect(card(), place).toBeNull()
    }
  })

  it('cd12-x-write-fails: a write that throws hides the card for this window only', async () => {
    const c = byId('cd12-x-write-fails')
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === KEY) throw new Error('quota')
      setItem.call(this, key, value)
    })
    const s = await start(c.place, inputsOf(c))
    expect(partsShown()).toEqual([3, 4])
    await userEvent.setup().click(within(card()!).getByRole('button', { name: t('en', 'common.dismiss') }))
    expect(card()).toBeNull()
    expect(window.localStorage.getItem(KEY)).toBe(c.expect.afterX!.stored)
    cleanup()
    await s.mount('Home')
    expect(card()).toBeNull()

    // The next window: the card again.
    cleanup()
    await start(c.place, inputsOf(c))
    expect(partsShown()).toEqual([3, 4])
  })

  it('cd19-settings: Settings → Updates keeps P7’s UPD-UPDATED notice in its slot, and no card', async () => {
    const c = byId('cd19-settings')
    await start(c.place, inputsOf(c))
    expect(slotCodes()).toEqual([c.expect.slotShows])
    expect(wrapper() !== null).toBe(c.expect.card)
  })

  // §6.4 "What clears it": once per window, at the first `drive.updated` read; an x after that stands for the run.
  it('cd07’s clear happens once per window: a dismissal stored after it stands at the next mount of the run', async () => {
    const c = byId('cd07-cleared-by-the-confirming-run')
    const s = await start(c.place, inputsOf(c))
    expect(window.localStorage.getItem(KEY)).toBeNull()
    await userEvent.setup().click(within(card()!).getByRole('button', { name: t('en', 'common.dismiss') }))
    expect(window.localStorage.getItem(KEY)).toBe(JSON.stringify({ version: RUNNING }))
    cleanup()
    await s.mount('AI Model')
    expect(card()).toBeNull()
    expect(window.localStorage.getItem(KEY)).toBe(JSON.stringify({ version: RUNNING }))
  })

  // The gate's fourth answer, which no case of card.json has: the policy's read failed, so no policy may be blamed.
  it('cd14 with a policy that cannot be read: part (3) says that downloads could not be checked', async () => {
    const c = byId('cd14-downloads-blocked-by-policy')
    await start(c.place, { ...inputsOf(c), policy: new Error('The drive did not answer.') })
    const shown = card()!
    expect(within(shown).getByText(t('en', 'models.downloads.policyUnread'))).toBeInTheDocument()
    expect(within(shown).queryByText(t('en', 'models.downloads.blockedByPolicy'))).toBeNull()
  })

  // §6.4 "The part": part (3)'s sizes "shown as the AI Model screen shows sizes (decimal)" (fmtDiskGb, as the screen's
  // model cards); part (4)'s "must be downloaded again" line in the unit that fits (fmtDiskSize; T8.8a fix round 1, K6).
  // Literal expected strings, never the formatter's own answer (T8.8a fix round 1, K6, a recorded changed assertion).
  // _Was:_ "cd01's sizes read as the AI Model screen shows sizes", every line compared with `fmtDiskGb(sizeBytes, 'en')`.
  it('cd01’s sizes: part (3)’s in GB as the AI Model screen shows sizes, part (4)’s in the unit that fits (K6)', async () => {
    const c = byId('cd01-newly-confirmed-with-news-home')
    const SHOWN: Record<string, string> = { 'Golden g32-new': '0.0 GB', 'Golden g32-vis': '0.0 GB', 'Golden g32-rep': '300 B', 'Golden g32-rep2': '400 B' }
    await start(c.place, inputsOf(c))
    const shown = card()!
    const seen: string[] = []
    for (const part of c.expect.parts!) {
      const sizedLines = [...(part.items ?? []), ...(part.lines ?? []).filter((l) => l.sizeBytes !== undefined)]
      for (const line of sizedLines) {
        const text = within(shown).getByText(sized(line.key, { name: line.name! })).textContent!
        expect(sized(line.key, { name: line.name! }).exec(text)![1], line.name).toBe(SHOWN[line.name!])
        seen.push(line.name!)
      }
    }
    expect(seen.sort()).toEqual(Object.keys(SHOWN).sort())
  })

  // T8.8a fix round 1, K6 (review r2 m1; record §6.4 "The part", F-32): a model's download of 885,098 bytes reads
  // "885.1 KB", never "0.0 GB"; one of 49,999,999 bytes "50.0 MB". German writes the decimal comma.
  it.each([
    ['en', 885_098, '885.1 KB'],
    ['en', 49_999_999, '50.0 MB'],
    ['de', 885_098, '885,1 KB'],
    ['de', 49_999_999, '50,0 MB']
  ] as const)('in %s, the "must be downloaded again" line of %i bytes names "%s" (K6)', async (lang, sizeBytes, size) => {
    const c = byId('cd01-newly-confirmed-with-news-home')
    const facts: AfterUpdateInfo = { ...c.afterUpdate!, changes: [{ kind: 'repointed', id: 'g32-rep', name: 'Golden g32-rep', sizeBytes }] }
    window.localStorage.setItem('hilbertraum.uiLanguage', lang)
    await start(c.place, { ...inputsOf(c), facts: () => facts })
    expect(within(card()!).getByText(t(lang, 'updates.after.models.redownload', { name: 'Golden g32-rep', size }))).toBeVisible()
  })

  // §5.7 :2737: the sweep's `UPD-FILE-DAMAGED-ON-DRIVE` "ranks with the outcomes", first in that rank, above
  // `UPD-UPDATED`; §6.9 hides part (1) where the slot shows "a failure, an outcome or `UPD-APP-DAMAGED`" (rulings-1 Q1).
  // cd13's facts beside it; the notice's ✕ then brings part (1), reported `shown` once.
  it('cd13 with the slot showing UPD-FILE-DAMAGED-ON-DRIVE: part (1) waits behind it, and shows after its ✕', async () => {
    const c = byId('cd13-slot-shows-a-failure')
    const slot = 'UPD-FILE-DAMAGED-ON-DRIVE'
    const s = await start(c.place, inputsOf(c, null, slot))
    await expectCase(c, s, slot)
    const slotBanner = document.querySelector<HTMLElement>('.update-notice-slot > .banner')!
    await userEvent.setup().click(within(slotBanner).getByRole('button', { name: t('en', 'common.dismiss') }))
    await settle()
    expect(slotCodes()).not.toContain(slot)
    expect(partsShown()).toEqual([1, ...c.expect.partsInOrder!])
    expect(s.notice.mock.calls.filter(([call]) => call?.code === 'UPD-UPDATED').map(([call]) => call?.event)).toEqual(['shown'])
  })

  // §6.9 (G-18): part (1)'s "What you can do" is `.helpWithNews` when the card names something to download or install,
  // "part (2), part (3) or a `repointed` line of part (4)"; card.json has no case with part (4) alone. cd01's facts with
  // only its repointed changes, then with only its other changes.
  it('cd01’s part (4) alone: a repointed line brings helpWithNews, a withdrawn or shadowed line the plain help', async () => {
    const c = byId('cd01-newly-confirmed-with-news-home')
    const changes = c.afterUpdate!.changes
    const help = (key: MessageKey): HTMLElement | null => within(card()!).queryByText(t('en', key, { version: RUNNING }))
    for (const [kept, expected] of [
      [changes.filter((change) => change.kind === 'repointed'), 'updates.outcome.updated.helpWithNews'],
      [changes.filter((change) => change.kind !== 'repointed'), 'updates.outcome.updated.help']
    ] as const) {
      expect(kept.length).toBeGreaterThan(0)
      await start(c.place, { ...inputsOf(c), facts: () => ({ version: RUNNING, newModels: [], changes: kept }) })
      expect(partsShown()).toEqual([1, 4])
      expect(help(expected)).toBeInTheDocument()
      for (const other of HELPS.filter((key) => key !== expected)) expect(help(other)).toBeNull()
      cleanup()
      window.localStorage.clear()
    }
  })
})
