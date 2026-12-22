// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// App-update T8.5b, the window's half (record docs/app-updates.md §6.5 "The consent (OV3; review findings 3, 7)", "The
// file way: the window and the files", "The file way, the internet switch and the policy", "Refusals and failures, and
// who picks their texts"): what the "After the update" card's part (2) shows and says for the file way, against T8.0h's
// goldens engine-offer/file-way.json (each case's `window`, `before`, the `texts` map) and consent.json (the consent's
// lines per way), read by id, never copied. Main's half of both is engine-file-way-golden.test.ts's: here main's answers
// (the answer, the word, the job's end and its values) are the golden's own, given to the window; the consent's plan
// is the REAL `engine:plan` reading of a world drive (tests/helpers/engine-world.ts), so `perSystem` follows the drive's
// apps, never the case's expectation. A golden names keys, never a text: the texts are the `en` catalog's.

vi.mock('electron', () => ({
  ipcMain: { handle: () => undefined, removeHandler: () => undefined },
  app: { getVersion: () => '0.0.0-test', isPackaged: false, getPath: () => '' }
}))

import type { PreloadApi } from '../../src/preload'
import { t, type MessageKey } from '../../src/shared/i18n'
import type { EngineDownloadJob, EngineDownloadPreview, EngineFileEnd, EngineFilesAnswer, EngineStatus, PolicyStatus } from '../../src/shared/types'
import { engineRootHoldsOtherSystems, readEngineStatus } from '../../src/main/services/engine-offer'
import { previewEngineDownload } from '../../src/main/services/runtime-download'
import { ARCH_OK, archiveName, dropDrive, fill, golden, makeDrive, onHost, OS, type Drive } from '../helpers/engine-world'
import { stubHomeApi } from '../helpers/home-screen'
import { downloadsAllowedPolicy } from '../helpers/model-fixtures'
import { makePolicyStatus, preparedDrive, updatesStatus } from '../helpers/status'

type Json = Record<string, unknown>
type Named = string | { name: string; onlyOn?: string[] }
interface Line {
  key: MessageKey
  params?: Record<string, unknown>
}
interface FwCase {
  id: string
  host: { os: string[]; internet?: string; policy?: Json }
  event: { window: string | Json }
  expect: {
    answer?: 'started' | 'cancelled' | 'refused'
    word?: string
    jobEnd?: { result: 'done' | 'failed'; reason?: string; files?: string[]; missing?: Named[]; why?: string }
    ignored?: string[]
    window?: {
      shows?: string
      message?: Line[]
      messageFirst?: Line
      notKeys?: MessageKey[]
      done?: MessageKey
      under?: 'none' | { key: MessageKey; names: string[] }
      buttons?: Array<{ key: MessageKey; primary: boolean }>
    }
    before?: { buttons: Array<{ key: MessageKey; gateLine: MessageKey | 'none'; enabled?: boolean }>; consentConfirm?: { key: MessageKey; enabled: boolean } }
  }
}
interface CsCase {
  id: string
  host: { os: string[]; running: string }
  drive: { base: string; set?: Record<string, Json | null> }
  event: { click: MessageKey }
  expect: { dialog: { title?: MessageKey; keys?: MessageKey[]; keysOrder?: Array<[MessageKey, MessageKey]>; notKeys?: MessageKey[]; confirm?: MessageKey } }
}

const FILE_WAY = golden<{ texts: { refused: Record<string, string>; jobEnd: Record<string, string | string[]>; neverShown: MessageKey[] }; cases: FwCase[] }>(
  'engine-offer/file-way.json'
)
const CONSENT = golden<{ cases: CsCase[] }>('engine-offer/consent.json')

const en = (key: MessageKey, params?: Record<string, string>): string => t('en', key, params)
/** `{name:<archive key>}` -> the archive's name. */
const nameOf = (raw: string): string => {
  const m = /^\{name:(.+)\}$/.exec(fill(raw))
  return m ? archiveName(m[1]!) : raw
}
const namesOf = (list: readonly Named[]): string[] => list.filter((n) => onHost(n)).map((n) => nameOf(typeof n === 'string' ? n : n.name))

const FAMILIES = ['llama_cpp', 'whisper_cpp'] as const
const RUNNING = '1.1.0'

/** `families` offered (older than the version's own); the other engine is up to date. */
function offeredStatus(families: readonly string[]): EngineStatus {
  return {
    installed: true,
    available: true,
    version: 'b12110',
    backend: 'cpu',
    missingFamilies: [],
    engineVersions: FAMILIES.map((family) => ({
      family,
      optional: false,
      installed: families.includes(family) ? 'b12110' : 'b13000',
      installedBackend: 'cpu',
      pinned: 'b13000',
      pinnedBackend: 'cpu',
      relation: families.includes(family) ? ('older' as const) : ('current' as const)
    })),
    afterUpdate: true,
    interrupted: false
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

/** A job of the file way: running (copying) or ended with main's end word and values. */
function fileJob(
  status: EngineDownloadJob['status'],
  fileEnd?: EngineFileEnd,
  ignored?: string[],
  families: readonly string[] = FAMILIES
): EngineDownloadJob {
  return {
    jobId: 'file-job-1',
    status,
    receivedBytes: 10,
    totalBytes: 100,
    unverified: false,
    binaryPath: null,
    // The job's own message is never what the window shows for this way.
    error: status === 'failed' ? 'A JOB MESSAGE THE WINDOW NEVER SHOWS' : null,
    families: [...families],
    update: true,
    way: 'file',
    ...(fileEnd ? { fileEnd } : {}),
    ...(ignored ? { ignored } : {})
  }
}

type Gate = 'allowed' | 'switch' | 'policy'
const GATE: Record<Gate, () => PolicyStatus> = {
  allowed: () => downloadsAllowedPolicy(),
  policy: () => makePolicyStatus(),
  switch: () => makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: false })
}

interface Page {
  api: Partial<PreloadApi>
  /** What main's job read answers next. */
  setJob: (job: EngineDownloadJob) => void
}

/** A new start of the renderer on Home with the card's part (2) standing (both families offered, or `families`). */
async function page(gate: Gate, over: Partial<PreloadApi> = {}, families: readonly string[] = FAMILIES): Promise<Page> {
  vi.resetModules()
  const { I18nProvider } = await import('../../src/renderer/i18n')
  const { HomeScreen } = await import('../../src/renderer/screens/HomeScreen')
  let next: EngineDownloadJob = fileJob('downloading', undefined, undefined, families)
  const api: Partial<PreloadApi> = {
    updatesStatus: vi.fn(async () => updatesStatus({ runningVersion: RUNNING, drive: preparedDrive({ updated: null }) })),
    updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
    afterUpdate: vi.fn(async () => ({ version: RUNNING, newModels: [], changes: [] })),
    onAfterUpdateChanged: vi.fn(() => () => {}),
    getPolicy: vi.fn(async () => GATE[gate]()),
    getEngineStatus: vi.fn(async () => offeredStatus(families)),
    getEnginePlan: vi.fn(async (request) => previewOf(request?.families ?? [])),
    downloadEngine: vi.fn(async () => fileJob('downloading')),
    installEngineFromFiles: vi.fn(
      async (): Promise<EngineFilesAnswer> => ({ answer: 'started', job: fileJob('downloading', undefined, undefined, families) })
    ),
    getEngineJob: vi.fn(async () => next),
    cancelEngineDownload: vi.fn(async () => fileJob('cancelled', { reason: 'cancelled' }, undefined, families)),
    ...over
  }
  stubHomeApi(api)
  render(
    <I18nProvider>
      <HomeScreen onNavigate={vi.fn()} />
    </I18nProvider>
  )
  await waitFor(() => expect(partTwo()).not.toBeNull())
  await settle()
  return { api, setJob: (job) => (next = job) }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => {})
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

const card = (): HTMLElement | null => document.querySelector<HTMLElement>('.after-update-card > .banner')
const region = (): HTMLElement => document.querySelector<HTMLElement>('.after-update-card [role="status"].sr-only')!
const said = (): string[] => [...region().querySelectorAll('p')].map((p) => p.textContent ?? '')
function partTwo(): HTMLElement | null {
  const shown = card()
  return shown === null ? null : (within(shown).queryByText(en('updates.engine.text'))?.closest('section') ?? null)
}
const button = (scope: HTMLElement, key: MessageKey): HTMLElement => within(scope).getByRole('button', { name: en(key) })
/** The running job's Cancel, by the file way's own label (#1118): null once the job has ended. */
const cancelButton = (): HTMLElement | null =>
  within(partTwo() ?? document.body).queryByRole('button', { name: en('updates.engine.file.cancel') })

/** The file way through the window: the part's button, the consent, its confirm (the way's own button). */
async function fromFile(): Promise<void> {
  const user = userEvent.setup()
  await user.click(button(partTwo()!, 'updates.engine.fromFile'))
  const dialog = await screen.findByRole('dialog')
  await user.click(button(dialog, 'updates.engine.fromFile'))
  await settle()
}

/**
 * A line's text as a pattern: `{files}` a list naming each of `names` in order (its form is the window's: "the `files`
 * placeholder text form" is not asserted); another placeholder its given value, or any text when the case gives none.
 */
function linePattern(line: Line, names: readonly string[]): RegExp {
  const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let source = ''
  for (const part of en(line.key).split(/(\{[a-z]+\})/)) {
    if (part === '{files}') source += names.length > 0 ? `.*${names.map(esc).join('.*')}.*` : '.+'
    else if (/^\{[a-z]+\}$/.test(part)) {
      const value = line.params?.[part.slice(1, -1)]
      source += value !== undefined ? esc(String(value)) : '.+'
    } else source += esc(part)
  }
  return new RegExp(`^${source}$`, 's')
}

/** The case's message lines, each with the names its `{files}` must hold. */
function expectedLines(c: FwCase): Array<{ line: Line; names: string[] }> {
  const lines = c.expect.window?.message ?? (c.expect.window?.messageFirst ? [c.expect.window.messageFirst] : [])
  return lines.map((line) => {
    const files = line.params?.files
    const names = Array.isArray(files) ? namesOf(files as Named[]) : files !== undefined ? namesOf(c.expect.jobEnd?.missing ?? []) : []
    return { line, names }
  })
}

/** The part's lines above its buttons (the message the window picked), in order. */
function messageLines(): string[] {
  const section = partTwo()!
  const first = within(section).getAllByRole('button')[0]!
  return [...section.querySelectorAll('p')]
    .filter((p) => p.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)
    .map((p) => p.textContent ?? '')
    .filter((text) => text !== en('updates.engine.text') && text !== en('updates.engine.how'))
}

/** Main's end of the case's job, as `engine:getJob` answers it (main's half proves these values). */
function endedJob(c: FwCase): EngineDownloadJob {
  const end = c.expect.jobEnd!
  if (end.result === 'done') return { ...fileJob('done', undefined, c.expect.ignored ?? []), binaryPath: 'x' }
  const fileEnd: EngineFileEnd = {
    reason: end.reason as EngineFileEnd['reason'],
    ...(end.files ? { files: end.files } : {}),
    ...(end.missing ? { missing: namesOf(end.missing) } : end.reason === 'missing' || end.reason === 'wrongFiles' ? { missing: [] } : {}),
    ...(end.why ? { why: end.why as 'busy' } : {}),
    // `noSpace` carries its two figures' bytes (main's half: engine-file-way-golden.test.ts's noSpace row).
    ...(end.reason === 'noSpace' ? { space: { neededBytes: 2_000_000, freeBytes: 1_000_000 } } : {})
  }
  return fileJob(end.reason === 'cancelled' ? 'cancelled' : 'failed', fileEnd)
}

const WINDOW_CASES = FILE_WAY.cases.filter((c) => c.expect.window !== undefined || c.expect.before !== undefined)

describe('§6.5 golden: the file way in the window (engine-offer/file-way.json `window`, `before`)', () => {
  it.each(WINDOW_CASES.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    const gate: Gate = c.host.internet === 'off' ? 'switch' : c.host.policy ? 'policy' : 'allowed'
    const answer: EngineFilesAnswer =
      c.expect.answer === 'refused'
        ? { answer: 'refused', word: c.expect.word as 'locked' }
        : c.event.window === 'closed with no file'
          ? { answer: 'cancelled' }
          : { answer: 'started', job: fileJob('downloading') }
    const p = await page(gate, { installEngineFromFiles: vi.fn(async () => answer) })
    const w = c.expect.window ?? {}
    if (c.expect.before) {
      const section = partTwo()!
      await waitFor(() => {
        for (const b of c.expect.before!.buttons) {
          const el = button(section, b.key)
          if (b.enabled !== undefined) expect(el.hasAttribute('disabled'), `${b.key} enabled`).toBe(!b.enabled)
          const under = el.nextElementSibling
          if (b.gateLine === 'none') expect(under === null || !under.classList.contains('hint'), `${b.key}: no line under it`).toBe(true)
          else expect(under?.textContent, `${b.key}: the line under it`).toBe(en(b.gateLine))
        }
      })
      if (c.expect.before.consentConfirm) {
        await userEvent.setup().click(button(section, 'updates.engine.fromFile'))
        const dialog = await screen.findByRole('dialog')
        expect(button(dialog, c.expect.before.consentConfirm.key).hasAttribute('disabled')).toBe(!c.expect.before.consentConfirm.enabled)
        await userEvent.setup().click(button(dialog, 'common.cancel'))
        await settle()
      }
    }
    if (c.expect.jobEnd) p.setJob(endedJob(c))
    await fromFile()
    expect(p.api.installEngineFromFiles).toHaveBeenCalledWith({ families: [...FAMILIES] })
    if (c.expect.jobEnd) await waitFor(() => expect(cancelButton()).toBeNull())
    await settle()
    // The job's own message never shows (the window picks the text from the word).
    expect(screen.queryByText('A JOB MESSAGE THE WINDOW NEVER SHOWS')).toBeNull()
    const want = expectedLines(c)
    if (want.length > 0) {
      const got = messageLines()
      if (w.message) expect(got.length, `${c.id}: the message lines`).toBe(want.length)
      want.forEach(({ line, names }, i) => expect(got[i], `${c.id}: line ${i} (${line.key})`).toMatch(linePattern(line, names)))
      // A result is said at once (§11.26), its lines as the part shows them.
      await waitFor(() => expect(said().slice(0, want.length)).toEqual(got.slice(0, want.length)))
    }
    for (const key of w.notKeys ?? []) expect(messageLines().some((text) => linePattern({ key }, []).test(text)), key).toBe(false)
    for (const b of w.buttons ?? []) expect(button(partTwo()!, b.key).classList.contains('primary'), b.key).toBe(b.primary)
    if (w.shows === 'nothing' || w.shows === 'nothing for the job') {
      expect(messageLines(), `${c.id}: nothing shown`).toEqual([])
      await settle()
      // A job that ran its 300 ms was said running (W-1); its end says nothing. No job: nothing is said at all.
      const running = w.shows === 'nothing for the job' ? [en('updates.engine.installing')] : []
      expect(said().filter((line) => !running.includes(line)), `${c.id}: nothing said`).toEqual([])
    }
    if (w.done !== undefined) {
      await waitFor(() => expect(said()[0]).toBe(en(w.done!)))
      if (w.under === 'none') expect(said(), `${c.id}: nothing under the done line`).toEqual([en(w.done)])
      else if (w.under !== undefined) {
        expect(said().length).toBe(2)
        expect(said()[1]).toMatch(linePattern({ key: w.under.key }, w.under.names))
      }
    }
  })
})

describe('§6.5 golden: who picks the texts (engine-offer/file-way.json `texts`)', () => {
  const IS_KEY = /^[a-z][A-Za-z]*(\.[A-Za-z]+)+$/
  /** The lines the window shows for a word: a refusal before a job, or a job's end. */
  async function linesFor(word: string, kind: 'refused' | 'jobEnd', families: readonly string[] = FAMILIES): Promise<string[]> {
    const [reason, why] = word.split(' ')
    const over: Partial<PreloadApi> =
      kind === 'refused' ? { installEngineFromFiles: vi.fn(async () => ({ answer: 'refused' as const, word: reason as 'locked' })) } : {}
    const p = await page('allowed', over, families)
    if (kind === 'jobEnd') {
      const end: EngineFileEnd = { reason: reason as EngineFileEnd['reason'], ...(why ? { why: why as 'busy' } : {}), ...(reason === 'noSpace' ? { space: { neededBytes: 2_000_000, freeBytes: 1_000_000 } } : {}) }
      p.setJob(fileJob(reason === 'cancelled' ? 'cancelled' : 'failed', end, undefined, families))
    }
    await fromFile()
    await waitFor(() => expect(cancelButton()).toBeNull())
    await settle()
    const lines = messageLines()
    // A result is said at once, in the words the part shows.
    if (lines.length > 0) await waitFor(() => expect(said()).toEqual(lines))
    cleanup()
    return lines
  }
  const AS_BUILT: Record<string, MessageKey> = { noSources: 'main.engine.noSources', noHostBuild: 'main.engine.noHostBuild' }
  const rows = [
    ...Object.entries(FILE_WAY.texts.refused).map(([word, key]) => ['refused', word, key] as const),
    ...Object.entries(FILE_WAY.texts.jobEnd)
      .filter(([word]) => word !== 'wrongFiles' && word !== 'missing') // their values: the cases above
      .map(([word, key]) => ['jobEnd', word, key] as const)
  ]
  it.each(rows)('%s %s', async (kind, word, key) => {
    const lines = await linesFor(word, kind)
    for (const never of FILE_WAY.texts.neverShown) expect(lines.some((l) => linePattern({ key: never }, []).test(l)), never).toBe(false)
    if (key === 'nothing') return void expect(lines).toEqual([])
    const want: MessageKey = (IS_KEY.test(key as string) ? key : AS_BUILT[word]) as MessageKey
    expect(want, `${word}: a key`).toBeDefined()
    expect(lines.length, `${word}: one line`).toBe(1)
    expect(lines[0]).toMatch(linePattern({ key: want }, []))
  })
  it.each(['missing', 'wrongFiles'] as const)('%s: the window lists `ignored` under `updates.engine.file.missing` when the job holds any', async (reason) => {
    const p = await page('allowed')
    p.setJob({ ...fileJob('failed', { reason, missing: ['a.zip'], ...(reason === 'wrongFiles' ? { files: ['w.zip'] } : {}) }), ignored: ['notes.txt'] })
    await fromFile()
    await waitFor(() => expect(cancelButton()).toBeNull())
    await settle()
    const lines = messageLines()
    const missingAt = lines.findIndex((l) => linePattern({ key: 'updates.engine.file.missing' }, ['a.zip']).test(l))
    expect(missingAt).toBeGreaterThanOrEqual(0)
    expect(lines.slice(missingAt + 1).some((l) => linePattern({ key: 'updates.engine.file.ignored' }, ['notes.txt']).test(l))).toBe(true)
  })

  // #1118: the golden's jobs install both engines, and keep the texts above. A job of the voice engine alone is told
  // about the voice engine. Left out here: the words whose text names no engine (`copy`, `noSpace`, `filesInUse`,
  // `noSources`), and `noHostBuild`, which the record holds to be unreachable.
  const VOICE = ['whisper_cpp'] as const
  it.each([
    ['refused', 'locked', 'updates.engine.file.voice.locked'],
    ['refused', 'alreadyRunning', 'updates.engine.file.voice.alreadyRunning'],
    ['refused', 'updateBusy', 'updates.engine.file.voice.busy'],
    ['refused', 'notOffered', 'updates.engine.file.voice.notOffered'],
    ['refused', 'placeholderHash', 'updates.engine.file.voice.placeholderHash'],
    ['jobEnd', 'incomplete', 'updates.engine.file.voice.incomplete'],
    ['jobEnd', 'install', 'updates.engine.file.voice.install'],
    ['jobEnd', 'fileMissing', 'updates.engine.file.voice.fileMissing'],
    ['jobEnd', 'internal', 'updates.engine.file.voice.internal'],
    ['jobEnd', 'notReplaced busy', 'updates.engine.file.voice.busy'],
    ['jobEnd', 'notReplaced locked', 'updates.engine.file.voice.locked']
  ] as const)('the voice engine alone, %s %s: %s (#1118)', async (kind, word, key) => {
    expect(await linesFor(word, kind, VOICE)).toEqual([en(key)])
  })
  it.each<[string, EngineFileEnd, string[], Array<{ line: Line; names: string[] }>]>([
    [
      'one wrong file, one missing, one not used',
      { reason: 'wrongFiles', files: ['w.zip'], missing: ['a.zip'] },
      ['notes.txt'],
      [
        { line: { key: 'updates.engine.file.voice.wrongFile.text', params: { file: 'w.zip' } }, names: [] },
        { line: { key: 'updates.engine.file.voice.wrongFile.help' }, names: [] },
        { line: { key: 'updates.engine.file.voice.missing' }, names: ['a.zip'] },
        { line: { key: 'updates.engine.file.voice.ignored' }, names: ['notes.txt'] }
      ]
    ],
    [
      'several wrong files',
      { reason: 'wrongFiles', files: ['v.zip', 'w.zip'], missing: [] },
      [],
      [
        { line: { key: 'updates.engine.file.voice.wrongFile.textMany' }, names: ['v.zip', 'w.zip'] },
        { line: { key: 'updates.engine.file.voice.wrongFile.help' }, names: [] }
      ]
    ],
    [
      'a file missing',
      { reason: 'missing', missing: ['a.zip'] },
      [],
      [
        { line: { key: 'updates.engine.file.voice.missing' }, names: ['a.zip'] },
        { line: { key: 'updates.engine.file.voice.missing.help' }, names: [] }
      ]
    ]
  ])('the voice engine alone, %s: its own lines, and said (#1118)', async (_label, end, ignored, want) => {
    const p = await page('allowed', {}, VOICE)
    p.setJob(fileJob('failed', end, ignored, VOICE))
    await fromFile()
    await waitFor(() => expect(cancelButton()).toBeNull())
    await settle()
    const lines = messageLines()
    expect(lines.length).toBe(want.length)
    want.forEach(({ line, names }, i) => expect(lines[i], line.key).toMatch(linePattern(line, names)))
    await waitFor(() => expect(said()).toEqual(lines))
  })
  it('the voice engine alone, while its files are copied: the copying line names it (#1118)', async () => {
    await page('allowed', {}, VOICE)
    await fromFile()
    expect(within(partTwo()!).getByText(en('updates.engine.voice.copying', { pct: '10' }))).toBeInTheDocument()
  })
  it('a failed job that names no families keeps the AI engine\u{2019}s text (#1118)', async () => {
    const p = await page('allowed')
    p.setJob({ ...fileJob('failed', { reason: 'incomplete' }), families: undefined })
    await fromFile()
    await waitFor(() => expect(cancelButton()).toBeNull())
    await settle()
    expect(messageLines()).toEqual([en('updates.engine.file.incomplete')])
  })
})

// ---- consent.json: the consent's lines per way, from the REAL plan of the case's drive

describe.skipIf(!ARCH_OK)('§6.5 golden: the consent (engine-offer/consent.json; the window\u{2019}s half)', () => {
  const drives: Drive[] = []
  afterEach(() => {
    for (const d of drives.splice(0)) dropDrive(d)
  })
  it.for(CONSENT.cases.map((c) => [c.id, c] as const))('%s', async ([, c], ctx) => {
    if (!c.host.os.includes(OS)) return ctx.skip()
    const d = makeDrive(c.drive, c.host.running)
    drives.push(d)
    const status = await readEngineStatus({ rootPath: d.root, manifestsDir: d.bundle, runningVersion: c.host.running })
    await page('allowed', {
      getEngineStatus: vi.fn(async () => status),
      getEnginePlan: vi.fn(async (request) => ({
        ...previewEngineDownload({ rootPath: d.root, manifestsDir: d.bundle, families: request?.families as ['llama_cpp'], update: true }),
        otherSystems: engineRootHoldsOtherSystems(d.root)
      }))
    })
    await userEvent.setup().click(button(partTwo()!, c.event.click))
    const dialog = await screen.findByRole('dialog')
    const want = c.expect.dialog
    const lineOf = (key: MessageKey): HTMLElement | null => within(dialog).queryByText(en(key))
    if (want.title !== undefined) expect(within(dialog).getByRole('heading', { name: en(want.title) })).toBeInTheDocument()
    for (const key of want.keys ?? []) expect(lineOf(key), key).not.toBeNull()
    for (const key of want.notKeys ?? []) {
      // `goBackEnds` has no key in the catalog (the deck holds none): it can never show.
      const text = (t as (lang: 'en', key: string) => string)('en', key)
      if (text !== key) expect(lineOf(key), key).toBeNull()
    }
    for (const [above, below] of want.keysOrder ?? []) {
      expect(lineOf(above)!.compareDocumentPosition(lineOf(below)!) & Node.DOCUMENT_POSITION_FOLLOWING, `${above} above ${below}`).toBeTruthy()
    }
    if (want.confirm !== undefined) expect(button(dialog, want.confirm)).toBeInTheDocument()
  })
})
