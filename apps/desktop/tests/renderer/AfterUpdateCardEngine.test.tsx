// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PreloadApi } from '../../src/preload'
import { t, type MessageKey } from '../../src/shared/i18n'
import type { AfterUpdateInfo, EngineDownloadJob, EngineDownloadPreview, EngineStatus, PolicyStatus } from '../../src/shared/types'
import { stubHomeApi } from '../helpers/home-screen'
import { downloadsAllowedPolicy, stubModelsApi } from '../helpers/model-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { makePolicyStatus, preparedDrive, updatesStatus } from '../helpers/status'

// The engine offer after an update in the window (app-update T8.5a part B; docs/app-updates.md §6.5 "Where it shows; one
// card, one primary", "The card's part (2): before, during, after", "A cut-off install", "The file way, the internet
// switch and the policy", "When the offer stands"; §6.9 "The 'After the update' card"): the card's part (2) on Home and
// on the AI Model screen, and the AI Model screen's engine notice in its after-update form when the card does not show
// it. The golden after-update/card-engine.json is read by id, never copied; each case is a new start of the renderer
// (its modules loaded again, as AfterUpdateCard.test.tsx's `start`). A golden names keys, never a text: the texts here
// are the `en` catalog's for those keys. The download way is #516's update job as built; its job is driven through the
// window (the button, the consent, main's job answers).

type Place = 'Home' | 'AI Model'
type JobGiven =
  | 'none'
  | { way: 'download' | 'file'; phase?: string; ended?: 'failed' | 'done'; reason?: string; families?: string[] }
interface EngineGiven {
  afterUpdate: boolean
  offered: string[]
  interrupted: boolean
  job: JobGiven
}
interface PartOne {
  part: 1
  keys: MessageKey[]
  reference: string
  copyButton: boolean
  help: MessageKey
}
interface PartTwo {
  part: 2
  title: null
  keys: MessageKey[]
  buttons: Array<{ key: MessageKey; primary: boolean }>
  then?: string[]
  thenBefore?: 'buttons'
  statusRegion?: MessageKey
}
interface EngineCase {
  id: string
  stored: string | null
  slot: string
  gate: 'allowed' | 'policy' | 'switch'
  updated: boolean
  afterUpdate: AfterUpdateInfo
  engine: EngineGiven
  place: Place
  expect: {
    shows?: boolean
    parts?: Array<PartOne | PartTwo>
    partsOrder?: number[]
    buttons?: Array<{ key: MessageKey; primary?: boolean; opens?: string }>
    engineNotice?: 'not drawn' | { form: string; title: MessageKey; keys: MessageKey[]; buttons: Array<{ key: MessageKey; primary: boolean }> }
    statusRegion?: MessageKey
    part2Buttons?: Array<{ key: MessageKey; under: MessageKey | 'none'; enabled?: boolean }>
  }
}

const GOLDEN = JSON.parse(
  readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'after-update', 'card-engine.json'), 'utf8')
) as { cases: EngineCase[] }
const CARD = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'after-update', 'card.json'), 'utf8')) as {
  storage: { key: string }
}
const byId = (id: string): EngineCase => GOLDEN.cases.find((c) => c.id === id)!
const KEY = CARD.storage.key

const RUNNING = '1.1.0'
const SUMMARY = 'What is new in this version.'
const OPENS: Record<string, string> = {
  "the AI Model screen's Browse models": 'models:browse',
  'the AI Model screen': 'models'
}
const GATE: Record<EngineCase['gate'], () => PolicyStatus> = {
  allowed: () => downloadsAllowedPolicy(),
  policy: () => makePolicyStatus(),
  switch: () => makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: false })
}
const FAMILIES = ['llama_cpp', 'whisper_cpp'] as const

/** The engine status main answers for `engine` (schema `how.engine`): each offered family `older`, the others `current`. */
function statusOf(engine: Pick<EngineGiven, 'afterUpdate' | 'offered' | 'interrupted'>): EngineStatus {
  return {
    installed: true,
    available: true,
    version: 'b13000',
    backend: 'cpu',
    missingFamilies: [],
    engineVersions: FAMILIES.map((family) => ({
      family,
      optional: false,
      installed: engine.offered.includes(family) ? 'b12110' : 'b13000',
      installedBackend: 'cpu',
      pinned: 'b13000',
      pinnedBackend: 'cpu',
      relation: engine.offered.includes(family) ? ('older' as const) : ('current' as const)
    })),
    afterUpdate: engine.afterUpdate,
    interrupted: engine.interrupted
  }
}

function previewOf(families: readonly string[]): EngineDownloadPreview {
  return {
    kind: 'update',
    items: families.map((family) => ({
      family,
      version: 'b13000',
      installed: 'b12110',
      backend: 'cpu',
      os: 'win',
      arch: 'x64',
      safetyNet: false,
      url: `https://example.invalid/${family}.zip`,
      sizeBytes: 1000,
      license: 'MIT',
      bundledLicense: null,
      licenseUrl: null
    })),
    totalBytes: families.length * 1000
  }
}

function jobOf(status: EngineDownloadJob['status'], families: readonly string[], error: string | null = null): EngineDownloadJob {
  return { jobId: 'job-1', status, receivedBytes: 0, totalBytes: null, unverified: false, binaryPath: null, error, families: [...families], update: true }
}

/** A job of the file way (T8.5b): its copy under way, or its end with main's word (`fileEnd`), never its own message. */
function fileJobOf(given: Extract<JobGiven, object>, families: readonly string[]): EngineDownloadJob {
  const job = { ...jobOf('downloading', families), way: 'file' as const, receivedBytes: 10, totalBytes: 100 }
  if (given.ended === 'done') return { ...job, status: 'done' }
  if (given.ended === 'failed') return { ...job, status: 'failed', error: 'never shown', fileEnd: { reason: given.reason as 'missing', missing: ['llama.zip'] } }
  return job
}

interface Started {
  onNavigate: ReturnType<typeof vi.fn<(target: string) => void>>
  api: Partial<PreloadApi>
  /** What main's job read answers next (the job after the start); its end also turns the status into the case's. */
  setJob: (job: EngineDownloadJob) => void
}

/** A new start of the renderer at the case's place. `before`: the status before a job of the case (its families offered). */
async function start(c: EngineCase, over: Partial<PreloadApi> = {}): Promise<Started> {
  vi.resetModules()
  const { I18nProvider } = await import('../../src/renderer/i18n')
  const { HomeScreen } = await import('../../src/renderer/screens/HomeScreen')
  const { ModelsScreen } = await import('../../src/renderer/screens/ModelsScreen')
  if (c.stored !== null) window.localStorage.setItem(KEY, c.stored)
  const given = c.engine.job
  const families = typeof given === 'object' ? (given.families ?? c.engine.offered) : c.engine.offered
  const before = typeof given === 'object' ? { ...c.engine, offered: [...new Set([...families, ...c.engine.offered])] } : c.engine
  let engine = statusOf(before)
  let next: EngineDownloadJob = jobOf('downloading', families)
  const onNavigate = vi.fn<(target: string) => void>()
  const api: Partial<PreloadApi> = {
    updatesStatus: vi.fn(async () =>
      updatesStatus({
        runningVersion: RUNNING,
        drive: preparedDrive({ updated: c.updated ? { version: RUNNING, summary: { en: SUMMARY } } : null })
      })
    ),
    updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
    afterUpdate: vi.fn(async () => c.afterUpdate),
    onAfterUpdateChanged: vi.fn(() => () => {}),
    getPolicy: vi.fn(async () => GATE[c.gate]()),
    getEngineStatus: vi.fn(async () => engine),
    getEnginePlan: vi.fn(async (request) => previewOf(request?.families ?? [])),
    downloadEngine: vi.fn(async () => jobOf('downloading', families)),
    installEngineFromFiles: vi.fn(async () => ({ answer: 'started' as const, job: { ...jobOf('downloading', families), way: 'file' as const } })),
    getEngineJob: vi.fn(async () => {
      // The job's end: main's status read after it is the case's own (the offer as it stands then).
      if (!['queued', 'downloading', 'verifying', 'extracting'].includes(next.status)) engine = statusOf(c.engine)
      return next
    }),
    cancelEngineDownload: vi.fn(async () => jobOf('cancelled', families)),
    ...over
  }
  if (c.place === 'Home') stubHomeApi(api)
  else stubModelsApi(api)
  render(
    <I18nProvider>{c.place === 'Home' ? <HomeScreen onNavigate={onNavigate} /> : <ModelsScreen onNavigate={onNavigate} />}</I18nProvider>
  )
  await waitFor(() => expect(window.api.afterUpdate).toHaveBeenCalled())
  await settle()
  return { onNavigate, api, setJob: (job) => (next = job) }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => {})
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

const wrapper = (): HTMLElement | null => document.querySelector<HTMLElement>('.after-update-card')
const card = (): HTMLElement | null => document.querySelector<HTMLElement>('.after-update-card > .banner')
const region = (): HTMLElement => wrapper()!.querySelector<HTMLElement>('[role="status"].sr-only')!
const en = (key: MessageKey, params?: Record<string, string>): string => t('en', key, params)
/** A key's `en` text; one with a placeholder (`{pct}`, `{files}`) as a pattern, any value in its place (not asserted). */
const enText = (key: MessageKey): string | RegExp => {
  const text = en(key)
  if (!/\{[a-z]+\}/.test(text)) return text
  const source = text
    .split(/(\{[a-z]+\})/)
    .map((part) => (/^\{[a-z]+\}$/.test(part) ? '.+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('')
  return new RegExp(`^${source}$`)
}
/** The running job's Cancel (its progress line stands) in `scope`, by the job's way (#1118: its own label), or null. */
const cancelIn = (scope: HTMLElement | null, way: 'download' | 'file'): HTMLElement | null =>
  scope === null
    ? null
    : within(scope).queryByRole('button', { name: en(way === 'file' ? 'updates.engine.file.cancel' : 'models.download.cancel') })

/** Part (2): the section that opens with `updates.engine.text` (no heading of its own). */
function partTwo(): HTMLElement | null {
  const shown = card()
  return shown === null ? null : (within(shown).queryByText(en('updates.engine.text'))?.closest('section') ?? null)
}

/** One line each part alone shows: which parts stand, in their order. */
const MARKER: Record<number, () => string> = {
  1: () => en('updates.outcome.updated.text', { version: RUNNING }),
  2: () => en('updates.engine.text'),
  3: () => en('updates.after.newModels.how'),
  4: () => en('updates.after.models.title')
}
function partsShown(): number[] {
  const shown = card()
  if (shown === null) return []
  return Object.entries(MARKER)
    .map(([part, text]) => [Number(part), within(shown).queryByText(text())] as const)
    .filter((entry): entry is readonly [number, HTMLElement] => entry[1] !== null)
    .sort(([, a], [, b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    .map(([part]) => part)
}

function expectInOrder(elements: HTMLElement[]): void {
  for (let i = 1; i < elements.length; i++) {
    expect(elements[i - 1]!.compareDocumentPosition(elements[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, `line ${i}`).toBeTruthy()
  }
}

/** Part (2)'s own lines: a key a part holds shows, the others of these never. */
const PART_TWO_LINES: MessageKey[] = ['updates.engine.text', 'updates.engine.how', 'updates.engine.interrupted', 'updates.engine.installing']
const WAYS: MessageKey[] = ['updates.engine.download', 'updates.engine.fromFile']
/** The golden's words for the download's progress line as built (`engineJobControls`'s labels). */
const AS_BUILT: Record<string, () => string> = {
  'the existing download line, as built': () => en('models.engine.downloadingNoTotal')
}

const isPrimary = (button: HTMLElement): boolean => button.classList.contains('primary')

function expectPartTwo(part: PartTwo): void {
  const section = partTwo()!
  expect(section, 'part (2)').not.toBeNull()
  // No heading of its own (T8.0g, c57dbdcc): it opens with its first sentence.
  expect(within(section).queryByRole('heading')).toBeNull()
  const then = (part.then ?? []).map((line) => (AS_BUILT[line] ? AS_BUILT[line]!() : enText(line as MessageKey)))
  const lines = [...part.keys.map((key) => within(section).getByText(en(key))), ...then.map((text) => within(section).getByText(text))]
  expectInOrder(lines)
  for (const key of PART_TWO_LINES.filter((k) => !part.keys.includes(k) && !(part.then ?? []).includes(k))) {
    expect(within(section).queryByText(en(key)), key).toBeNull()
  }
  for (const key of WAYS.filter((k) => !part.buttons.some((b) => b.key === k))) {
    expect(within(section).queryByRole('button', { name: en(key) }), key).toBeNull()
  }
  for (const b of part.buttons) {
    const button = within(section).getByRole('button', { name: en(b.key) })
    expect(isPrimary(button), b.key).toBe(b.primary)
    expect(lines[lines.length - 1]!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING, `${b.key} after the lines`).toBeTruthy()
  }
}

function expectPartOne(part: PartOne): void {
  const shown = card()!
  expect(within(shown).getByText(en(part.keys[0]!, { version: RUNNING }))).toBeInTheDocument()
  expect(within(shown).getByRole('heading', { name: en(part.keys[1]!) })).toBeInTheDocument()
  expect(within(shown).getByText(en(part.help, { version: RUNNING }))).toBeInTheDocument()
  for (const other of (['updates.outcome.updated.help', 'updates.outcome.updated.helpWithNews'] as const).filter((k) => k !== part.help)) {
    expect(within(shown).queryByText(en(other, { version: RUNNING })), other).toBeNull()
  }
  expect(within(shown).getByText(en('updates.notice.reference', { code: part.reference }))).toBeInTheDocument()
  expect(within(shown).queryByRole('button', { name: en('updates.support.copy') }) !== null).toBe(part.copyButton)
}

const TITLES: MessageKey[] = ['models.engineUpdate.title', 'models.engineUpdate.voiceTitle', 'models.engineUpdate.bothTitle']

/** The AI Model screen's engine notice (#516's banner), outside the card. */
function engineNotice(): HTMLElement | null {
  for (const key of TITLES) {
    const found = screen.queryAllByText(en(key)).find((el) => !wrapper()?.contains(el) && el.closest('[role="dialog"]') === null)
    if (found !== undefined) return found.closest<HTMLElement>('.banner')
  }
  return null
}

async function expectCase(c: EngineCase, s: Started): Promise<void> {
  const e = c.expect
  if (e.shows === false) expect(card()).toBeNull()
  else if (e.shows === true) expect(card()).not.toBeNull()
  if (e.parts !== undefined) {
    expect(partsShown()).toEqual(e.parts.map((p) => p.part))
    for (const part of e.parts) {
      if (part.part === 1) expectPartOne(part)
      else expectPartTwo(part)
    }
    if (!e.parts.some((p) => p.part === 2)) expect(partTwo(), 'no part (2)').toBeNull()
  }
  if (e.partsOrder !== undefined) expect(partsShown()).toEqual(e.partsOrder)
  // One primary per view: the offer adds no filled primary (§6.5 "Where it shows").
  if (card() !== null) expect(card()!.querySelectorAll('.btn.primary')).toHaveLength(0)
  if (e.buttons !== undefined) {
    const section = partTwo()
    const own = within(card()!)
      .getAllByRole('button')
      .filter((b) => section === null || !section.contains(b))
    expect(own.map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '').sort()).toEqual(e.buttons.map((b) => en(b.key)).sort())
    for (const b of e.buttons.filter((x) => x.primary !== undefined)) {
      expect(isPrimary(within(card()!).getByRole('button', { name: en(b.key) })), b.key).toBe(b.primary)
    }
    const go = e.buttons.find((b) => b.opens !== undefined)
    if (go !== undefined) {
      await userEvent.setup().click(within(card()!).getByRole('button', { name: en(go.key) }))
      expect(s.onNavigate.mock.calls).toEqual([[OPENS[go.opens!]]])
    }
  }
  if (e.part2Buttons !== undefined) {
    const section = partTwo()!
    // The gate is read once part (2) shows (the policy's answer).
    await waitFor(() => {
      for (const b of e.part2Buttons!) {
        const button = within(section).getByRole('button', { name: en(b.key) })
        if (b.enabled !== undefined) expect(button.hasAttribute('disabled'), `${b.key} enabled`).toBe(!b.enabled)
        const under = button.nextElementSibling
        if (b.under === 'none') expect(under === null || !under.classList.contains('hint'), `${b.key}: no line under it`).toBe(true)
        else {
          expect(under?.textContent, `${b.key}: the line under it`).toBe(en(b.under))
          // Under that button only: the gate's line stands once in the part.
          expect(within(section).getAllByText(en(b.under))).toHaveLength(1)
        }
      }
    })
  }
  if (e.engineNotice === 'not drawn') {
    expect(engineNotice(), 'the AI Model notice').toBeNull()
    // Never both: the offer's sentences stand once, in the card.
    expect(screen.getAllByText(en('updates.engine.how'))).toHaveLength(1)
  } else if (e.engineNotice !== undefined) {
    const notice = engineNotice()!
    expect(notice, 'the AI Model notice').not.toBeNull()
    expect(within(notice).getByText(en(e.engineNotice.title))).toBeInTheDocument()
    expectInOrder([within(notice).getByText(en(e.engineNotice.title)), ...e.engineNotice.keys.map((key) => within(notice).getByText(en(key)))])
    for (const b of e.engineNotice.buttons) expect(isPrimary(within(notice).getByRole('button', { name: en(b.key) })), b.key).toBe(b.primary)
    // §6.5: `updates.engine.how` in place of `models.engineUpdate.explain`, the two buttons in place of `.update`.
    expect(within(notice).queryByText(en('models.engineUpdate.explain'))).toBeNull()
    expect(within(notice).queryByRole('button', { name: en('models.engineUpdate.update') })).toBeNull()
    expect(notice.querySelectorAll('.btn.primary')).toHaveLength(0)
  }
  const said = e.statusRegion ?? e.parts?.find((p): p is PartTwo => p.part === 2)?.statusRegion
  if (said !== undefined) await waitFor(() => expect(region()).toHaveTextContent(en(said)))
}

/** One way through the window: the part's (or the notice's) button, the consent, its confirm (the way's own button). */
async function startWay(scope: HTMLElement, way: MessageKey = 'updates.engine.download'): Promise<void> {
  const user = userEvent.setup()
  await user.click(within(scope).getByRole('button', { name: en(way) }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: en(way) }))
  await settle()
}
const download = (scope: HTMLElement): Promise<void> => startWay(scope)

describe('the engine offer in the window (T8.5a part B; after-update/card-engine.json)', () => {
  it.each(GOLDEN.cases.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    const s = await start(c)
    const job = c.engine.job
    if (typeof job === 'object') {
      // A job of the case: started from part (2) (the card stands on every such case), as the user does, by the case's
      // way (T8.5b: the file way's job from "Install from a file…", its consent and `engine:installFromFiles`).
      const families = job.families ?? c.engine.offered
      if (job.way === 'file') s.setJob(fileJobOf(job, families))
      else if (job.ended === 'done') s.setJob(jobOf('done', families))
      await startWay(partTwo()!, job.way === 'file' ? 'updates.engine.fromFile' : 'updates.engine.download')
      await waitFor(() => expect(cancelIn(wrapper(), job.way)).not.toBeNull())
      if (job.ended !== undefined) {
        await waitFor(() => expect(cancelIn(wrapper(), job.way)).toBeNull())
        await settle()
      }
    }
    await expectCase(c, s)
  })
})

// ---- rows the golden does not reach (the download way, and W-1 for either way since T8.5b; §6.5 "The card's part (2)",
// design-guidelines §11.26 W-1)

describe('the engine offer: the rows card-engine.json does not reach', () => {
  /** Every text the card's region has held, in order (a MutationObserver on it). */
  function heard(): { texts: string[]; stop: () => void } {
    const texts: string[] = []
    const observer = new MutationObserver(() => {
      const text = region().textContent ?? ''
      if (text !== '' && texts[texts.length - 1] !== text) texts.push(text)
    })
    observer.observe(region(), { childList: true, subtree: true, characterData: true })
    return { texts, stop: () => observer.disconnect() }
  }

  // W-1 on vitest's clock (as UpdatesTab.test.tsx's W-1 row): from the consent's confirm on, the job's poll, the card's
  // wait and the region's two animation frames all run on it. The times are written out (the record's 300 ms), so the
  // value is held by these rows, not taken from the code.
  const advanceAtOnce = (ms: number): Promise<void> =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  /** The clock on in steps of 10 ms, each in its own `act`, so the card draws after each step as a window would. */
  async function advance(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= 10) await advanceAtOnce(Math.min(10, left))
  }
  /**
   * ce07's offer up to its consent by `way`'s button (real time), then the fake clock; the confirm button. T8.5b: the file
   * way's job is the one `engine:installFromFiles` answers, and its Cancel answers the file job's `cancelled` end.
   * `offered`: other families than ce07's (both).
   */
  async function toConfirm(way: MessageKey, offered?: string[]): Promise<HTMLElement> {
    const ce07 = byId('ce07-during-the-download')
    const c: EngineCase = offered === undefined ? ce07 : { ...ce07, engine: { ...ce07.engine, offered } }
    const cancelled: EngineDownloadJob = { ...jobOf('cancelled', c.engine.offered), way: 'file', fileEnd: { reason: 'cancelled' } }
    await start(c, way === 'updates.engine.fromFile' ? { cancelEngineDownload: vi.fn(async () => cancelled) } : {})
    await userEvent.setup().click(within(partTwo()!).getByRole('button', { name: en(way) }))
    const dialog = await screen.findByRole('dialog')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'] })
    return within(dialog).getByRole('button', { name: en(way) })
  }

  // The gate's fourth answer: ce12 with a policy whose read fails. The file way stays open, as in ce12.
  it('a policy that cannot be read: the download button says that downloads could not be checked, and blames no policy', async () => {
    const ce12 = byId('ce12-policy-blocks-downloads')
    const s = await start(ce12, {
      getPolicy: vi.fn(async (): Promise<PolicyStatus> => {
        throw new Error('The drive did not answer.')
      })
    })
    const part2Buttons = ce12.expect.part2Buttons!.map((b) =>
      b.under === 'none' ? b : { ...b, enabled: false, under: 'models.downloads.policyUnread' as const }
    )
    await expectCase({ ...ce12, expect: { ...ce12.expect, part2Buttons } }, s)
    expect(within(partTwo()!).queryByText(en('models.downloads.blockedByPolicy'))).toBeNull()
  })

  it.each(WAYS)('W-1 (%s): `updates.engine.installing` shows at the confirm and is said once it has stood 300 ms (at 299 ms nothing is said)', async (way) => {
    const confirm = await toConfirm(way)
    const ear = heard()
    fireEvent.click(confirm)
    await settle()
    expect(within(partTwo()!).getByText(en('updates.engine.installing'))).toBeInTheDocument()
    // In 10 ms steps, the card drawn after each: words set any sooner would be in the region by 299 ms.
    await advance(299)
    expect(ear.texts).toEqual([])
    await advanceAtOnce(1)
    await advance(40)
    ear.stop()
    expect(ear.texts).toEqual([en('updates.engine.installing')])
  })

  it.each(WAYS)('the voice engine alone (%s): the installing line names it, shown and said (#1118)', async (way) => {
    const confirm = await toConfirm(way, ['whisper_cpp'])
    const ear = heard()
    fireEvent.click(confirm)
    await settle()
    expect(within(partTwo()!).getByText(en('updates.engine.voice.installing'))).toBeInTheDocument()
    await advance(340)
    ear.stop()
    expect(ear.texts).toEqual([en('updates.engine.voice.installing')])
  })

  it.each(WAYS)('W-1 (%s): a job that ends before it has stood 300 ms (its Cancel at 200 ms) is never said, and the two buttons stand again', async (way) => {
    const confirm = await toConfirm(way)
    const ear = heard()
    fireEvent.click(confirm)
    await settle()
    await advance(200)
    fireEvent.click(cancelIn(partTwo(), way === 'updates.engine.fromFile' ? 'file' : 'download')!)
    await settle()
    expect(vi.mocked(window.api.cancelEngineDownload).mock.calls).toEqual([['job-1']])
    await advance(1000)
    ear.stop()
    expect(ear.texts).toEqual([])
    for (const key of WAYS) expect(within(partTwo()!).getByRole('button', { name: en(key) })).toBeInTheDocument()
  })

  it('a download that fails: its message above the two buttons again, said at once', async () => {
    const c = byId('ce01-newly-confirmed-home')
    const s = await start(c)
    const message = 'The engine download failed. Check the connection and try again.'
    s.setJob(jobOf('failed', c.engine.offered, message))
    await download(partTwo()!)
    await waitFor(() => expect(region()).toHaveTextContent(message))
    await settle()
    const section = partTwo()!
    expectInOrder([
      within(section).getByText(en('updates.engine.how')),
      within(section).getByText(message),
      within(section).getByRole('button', { name: en('updates.engine.download') }),
      within(section).getByRole('button', { name: en('updates.engine.fromFile') })
    ])
    expect(within(section).queryByText(en('updates.engine.installing'))).toBeNull()
  })

  it('a cut-off install: `updates.engine.interrupted` stands above the two buttons until an engine job starts', async () => {
    const c = byId('ce05-after-a-cut-off-install')
    await start(c)
    expect(within(partTwo()!).getByText(en('updates.engine.interrupted'))).toBeInTheDocument()
    await download(partTwo()!)
    await waitFor(() => expect(within(partTwo()!).getByText(en('updates.engine.installing'))).toBeInTheDocument())
    expect(within(partTwo()!).queryByText(en('updates.engine.interrupted'))).toBeNull()
  })

  it('the AI Model place without the card: the card dismissed there, the screen\u{2019}s notice takes the after-update form', async () => {
    const c = byId('ce02-ai-model-screen')
    await start(c)
    expect(engineNotice()).toBeNull()
    await userEvent.setup().click(within(card()!).getByRole('button', { name: en('common.dismiss') }))
    await settle()
    expect(partTwo()).toBeNull()
    const notice = engineNotice()!
    expect(notice).not.toBeNull()
    expect(within(notice).getByText(en('models.engineUpdate.bothTitle'))).toBeInTheDocument()
    expect(within(notice).getByText(en('updates.engine.how'))).toBeInTheDocument()
    for (const key of WAYS) expect(isPrimary(within(notice).getByRole('button', { name: en(key) }))).toBe(false)
    expect(screen.getAllByText(en('updates.engine.how'))).toHaveLength(1)
  })
})

// ---- T8.8 E11 (r5 n1): engine-offer/offer.json's `window.aiModel`, read by id for every case that has one (of12 holds
// only an expectation by system), on the AI Model screen where the card does not show (ce03's givens: the card
// dismissed). The status main answers is the case's `status`; a case in the `asBuilt` form has its families older, so
// #516's notice as built stands. of13 (a cut-off install) is the one whose keys hold `updates.engine.interrupted`.

interface OfferCase {
  id: string
  /** Absent on of12, which holds an expectation by system (`expectByOs`). */
  expect?: {
    status?: { afterUpdate: boolean; interrupted?: boolean; offered?: string[] }
    window?: {
      aiModel?: {
        form?: 'afterUpdate' | 'asBuilt'
        title?: MessageKey
        keys?: MessageKey[]
        buttons?: Array<{ key: MessageKey; primary: boolean }>
        notKeys: MessageKey[]
      }
    }
  }
}
const OFFER = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'engine-offer', 'offer.json'), 'utf8')) as {
  cases: OfferCase[]
}

describe('the AI Model screen\u{2019}s engine notice by engine-offer/offer.json (T8.8 E11)', () => {
  const withNotice = OFFER.cases.filter((c) => c.expect?.window?.aiModel !== undefined)

  it.each(withNotice.map((c) => [c.id, c] as const))('%s', async (_id, oc) => {
    const aiModel = oc.expect!.window!.aiModel!
    const status = oc.expect!.status!
    const offered = status.offered ?? (aiModel.form === 'asBuilt' ? [...FAMILIES] : [])
    const base = byId('ce03-dismissed-the-notice-takes-over')
    await start({
      ...base,
      id: oc.id,
      engine: { afterUpdate: status.afterUpdate, offered, interrupted: status.interrupted ?? false, job: 'none' },
      expect: {}
    })
    expect(card(), 'the card does not show here').toBeNull()
    const absent = (scope: HTMLElement, key: MessageKey): void => {
      expect(within(scope).queryByText(en(key)), key).toBeNull()
      expect(within(scope).queryByRole('button', { name: en(key) }), key).toBeNull()
    }
    const notice = engineNotice()
    if (aiModel.form === 'afterUpdate') {
      expect(notice, 'the notice in its after-update form').not.toBeNull()
      const title = within(notice!).getByText(en(aiModel.title!))
      expectInOrder([title, ...aiModel.keys!.map((key) => within(notice!).getByText(en(key)))])
      for (const b of aiModel.buttons!) expect(isPrimary(within(notice!).getByRole('button', { name: en(b.key) })), b.key).toBe(b.primary)
      for (const key of aiModel.notKeys) absent(notice!, key)
      for (const key of PART_TWO_LINES.filter((k) => k !== 'updates.engine.text' && !aiModel.keys!.includes(k))) absent(notice!, key)
    } else {
      if (aiModel.form === 'asBuilt') expect(notice, '#516\u{2019}s notice as built').not.toBeNull()
      for (const key of aiModel.notKeys) absent(document.body, key)
    }
  })

  // §6.5 "A cut-off install": the line stands until an engine job starts, there as in the card's part (2) (the row above
  // "a cut-off install: ..." is the card's).
  it('of13: `updates.engine.interrupted` leaves the notice once a job started from it runs', async () => {
    const base = byId('ce03-dismissed-the-notice-takes-over')
    await start({ ...base, engine: { ...base.engine, interrupted: true }, expect: {} })
    expect(within(engineNotice()!).getByText(en('updates.engine.interrupted'))).toBeInTheDocument()
    await download(engineNotice()!)
    await waitFor(() => expect(cancelIn(engineNotice(), 'download')).not.toBeNull())
    expect(within(engineNotice()!).queryByText(en('updates.engine.interrupted'))).toBeNull()
  })
})
