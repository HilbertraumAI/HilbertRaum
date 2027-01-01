// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { App } from '../../src/renderer/App'
import { ToastProvider } from '../../src/renderer/components'
import { currentDataPlace } from '../../src/renderer/i18n'
import { HomeScreen } from '../../src/renderer/screens/HomeScreen'
import { PerformanceScreen } from '../../src/renderer/screens/PerformanceScreen'
import { DiagnosticsTab } from '../../src/renderer/screens/settings/DiagnosticsTab'
import { PrivacyTab } from '../../src/renderer/screens/settings/PrivacyTab'
import { WorkspaceGate } from '../../src/renderer/screens/WorkspaceGate'
import { t, type UiLanguage } from '../../src/shared/i18n'
import type { PreloadApi } from '../../src/preload'
import { DEFAULT_SETTINGS, type DataPlaceInfo, type WorkspaceStateInfo } from '../../src/shared/types'
import { LOCKED_ENCRYPTED_WORKSPACE, UNLOCKED_ENCRYPTED_WORKSPACE, appShellStubs, gateReadStubs } from '../helpers/app-shell'
import { stubHomeApi } from '../helpers/home-screen'
import { checkedSnapshot, copiedReport, installPerformance, laptopResult, office, placement } from '../helpers/performance-screen'
import { renderAtPlace, renderInLanguage } from '../helpers/render-language'
import { assertNoUnexpectedApiCalls, stubApi } from '../helpers/renderer'
import { diagnosticsEngineStubs } from '../helpers/settings-diagnostics'
import { STOPPED_RUNTIME, appStatus, driveStatus, makePolicyStatus, performanceSnapshot, preflightResult } from '../helpers/status'

// #1146: what the screens say about the place of the data. Which text has a computer form, and that a drive's texts stay
// as they are, is i18n.test.ts and i18n-place-census.test.ts; what main knows is data-place.test.ts. Here: the sentences a
// screen shows or leaves out by what main told. The rule under test: a sentence shows only on a fact that is known.

const ON_COMPUTER: DataPlaceInfo = { place: 'computer', startedFrom: 'E:\\Apps' }
const FROM_OTHER_DRIVE: DataPlaceInfo = { ...ON_COMPUTER, startedFromOtherDrive: true }
const ON_DRIVE: DataPlaceInfo = { place: 'drive' }

const FIRST_RUN: WorkspaceStateInfo = { state: 'uninitialized', mode: null, plaintextAllowed: false, encryptionRequired: true }

afterEach(() => {
  try {
    cleanup()
    assertNoUnexpectedApiCalls()
  } finally {
    window.localStorage.clear()
  }
})

const shown = (key: Parameters<typeof t>[1]): HTMLElement | null => screen.queryByText(t('en', key), { exact: false })

describe('the lock screen and the first run', () => {
  const gate = (state: WorkspaceStateInfo): ReactElement => <WorkspaceGate state={state} onUnlocked={() => {}} />

  it.each<[string, DataPlaceInfo, boolean]>([
    ['on another drive', FROM_OTHER_DRIVE, true],
    ['on the same drive', { ...ON_COMPUTER, startedFromOtherDrive: false }, false],
    ['not known', ON_COMPUTER, false]
  ])('with the data on the computer, the drive the app came from is named only when it surely is another: %s', async (_what, info, named) => {
    stubApi(gateReadStubs())
    renderAtPlace(gate(LOCKED_ENCRYPTED_WORKSPACE), info)
    expect(await screen.findByText('Enter your password to open the workspace on this computer. Everything stays on this computer.')).toBeInTheDocument()
    expect(shown('gate.place.onComputer') !== null).toBe(named)
    cleanup()

    stubApi(gateReadStubs())
    renderAtPlace(gate(FIRST_RUN), info)
    expect(shown('gate.place.onComputerNew')).toBeNull()
    await userEvent.setup().click(await screen.findByRole('button', { name: /get started/i }))
    expect(shown('gate.place.onComputerNew') !== null).toBe(named)
    expect(shown('gate.place.onComputer')).toBeNull()
  })

  it('on a prepared drive, a workspace on this computer is named on the first screen: the lock screen, or the welcome step', async () => {
    const info: DataPlaceInfo = { place: 'drive', computerHoldsWorkspace: true }
    stubApi(gateReadStubs())
    renderAtPlace(gate(LOCKED_ENCRYPTED_WORKSPACE), info)
    expect(await screen.findByText(t('en', 'gate.place.computerAlso'))).toBeInTheDocument()
    cleanup()

    stubApi(gateReadStubs())
    renderAtPlace(gate(FIRST_RUN), info)
    expect(await screen.findByText(t('en', 'gate.place.computerAlso'))).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: /get started/i }))
    await screen.findByRole('heading', { name: /create your password/i })
    expect(shown('gate.place.computerAlso')).toBeNull()
  })

  // The other half of "nothing changes on a drive" (the texts themselves: i18n.test.ts): no line is added either.
  it.each<[string, DataPlaceInfo]>([
    ['this computer holds none', { place: 'drive', computerHoldsWorkspace: false }],
    ['not known', ON_DRIVE]
  ])('on a drive the gate shows what it showed before main told it anything: %s', async (_what, info) => {
    for (const state of [LOCKED_ENCRYPTED_WORKSPACE, FIRST_RUN]) {
      stubApi(gateReadStubs())
      const before = renderInLanguage(gate(state), 'en').container.innerHTML
      cleanup()
      stubApi(gateReadStubs())
      const told = renderAtPlace(gate(state), info)
      await screen.findByRole('heading', { level: 1 })
      // Radix and React number their ids per render; everything else must be the same.
      const plain = (html: string): string => html.replace(/(«|:|radix-)[\w-]+(»|:)/g, 'id')
      expect(plain(told.container.innerHTML)).toBe(plain(before))
      cleanup()
    }
  })
})

describe('Settings → Privacy, "Where your data lives"', () => {
  async function card(info: DataPlaceInfo | null): Promise<HTMLElement> {
    stubApi({
      getPolicy: vi.fn(async () => makePolicyStatus()),
      getDriveStatus: vi.fn(async () => driveStatus()),
      getSettings: vi.fn(async () => DEFAULT_SETTINGS),
      getAppStatus: vi.fn(async () => appStatus())
    })
    if (info === null) renderInLanguage(<PrivacyTab />, 'en')
    else renderAtPlace(<PrivacyTab />, info)
    await screen.findByText('X:/drive/workspace')
    return screen.getByRole('heading', { name: t('en', 'privacy.data.title') }).closest('.card') as HTMLElement
  }
  const lines = (el: HTMLElement): Array<string | null> => [...el.querySelectorAll('p')].map((p) => p.textContent)
  const hint = t('en', 'privacy.data.hint')

  it.each<[string, DataPlaceInfo | null, string[], string]>([
    ['on a drive', { place: 'drive', computerHoldsWorkspace: false }, [t('en', 'privacy.data.place.drive'), hint, t('en', 'privacy.data.settingsFolder')], 'Drive root'],
    // The folder in the user's account would not hold "no chats and no documents" then.
    ['on a drive, with a workspace on this computer too', { place: 'drive', computerHoldsWorkspace: true }, [t('en', 'privacy.data.place.drive'), hint], 'Drive root'],
    ['on a drive, not known whether this computer holds one', ON_DRIVE, [t('en', 'privacy.data.place.drive'), hint], 'Drive root'],
    ['on the computer', ON_COMPUTER, [t('en', 'privacy.data.place.computer'), hint], 'Data folder'],
    ['on the computer, started from another drive', FROM_OTHER_DRIVE, [t('en', 'privacy.data.place.computerOtherDrive'), hint], 'Data folder'],
    ['before main has told it', null, [hint], 'Drive root']
  ])('%s', async (_what, info, expected, rootLabel) => {
    const el = await card(info)
    expect(lines(el)).toEqual(expected)
    expect(el.querySelector('dt')).toHaveTextContent(rootLabel)
  })
})

/** The Diagnostics tab, and the calls it makes; `over` replaces an answer. */
function diagnostics(over: Partial<PreloadApi> = {}): ReactElement {
  stubApi(
    diagnosticsEngineStubs({
      getDriveStatus: vi.fn(async () => driveStatus()),
      getRuntimeInstall: vi.fn(async () => null),
      getSettings: vi.fn(async () => DEFAULT_SETTINGS),
      getAppStatus: vi.fn(async () => appStatus()),
      getRuntimeStatus: vi.fn(async () => STOPPED_RUNTIME),
      getPerformance: vi.fn(async () => performanceSnapshot()),
      ...over
    })
  )
  return (
    <ToastProvider>
      <DiagnosticsTab />
    </ToastProvider>
  )
}

describe('Settings → Diagnostics, "Paths"', () => {
  async function rows(info: DataPlaceInfo | null, isPreparedDrive: boolean): Promise<Record<string, string>> {
    const tab = diagnostics({ getDriveStatus: vi.fn(async () => driveStatus({ isPreparedDrive })) })
    if (info === null) renderInLanguage(tab, 'en')
    else renderAtPlace(tab, info)
    await screen.findByText('X:/drive')
    const el = screen.getByRole('heading', { name: 'Paths' }).closest('.card') as HTMLElement
    return Object.fromEntries([...el.querySelectorAll('dt')].map((dt) => [dt.textContent!, dt.nextElementSibling!.textContent!]))
  }

  it.each<[string, DataPlaceInfo | null, boolean, string, string | undefined]>([
    ['a prepared drive', ON_DRIVE, true, 'Yes', undefined],
    ['the computer', FROM_OTHER_DRIVE, false, 'No. Your data is in this computer’s app-data folder.', 'E:\\Apps'],
    ['the computer, started from a place that is not known', { place: 'computer' }, false, 'No. Your data is in this computer’s app-data folder.', undefined],
    ['a folder a start file named', ON_DRIVE, false, 'No. Your data is in the folder that holds the start file.', undefined],
    ['not told', null, false, 'No', undefined]
  ])('the data is on: %s', async (_what, info, prepared, value, startedFrom) => {
    const found = await rows(info, prepared)
    expect(found['Drive set up for HilbertRaum']).toBe(value)
    expect(found['App started from']).toBe(startedFrom)
  })
})

describe('Home, the line below a preflight problem', () => {
  const home = async (info: DataPlaceInfo, line = /You can still continue/, lang: UiLanguage = 'en'): Promise<HTMLElement> => {
    stubHomeApi({ runPreflight: vi.fn(async () => preflightResult({ problems: ['A problem.'] })) })
    renderAtPlace(<HomeScreen onNavigate={vi.fn()} />, info, lang)
    await screen.findByText('A problem.')
    return screen.getByText(line)
  }

  it('names the drive’s docs folder on a drive only: the app-data folder has none', async () => {
    const onDrive = await home(ON_DRIVE)
    expect(onDrive).toHaveTextContent('see the troubleshooting guide in the drive’s docs folder.')
    expect(within(onDrive).getByText('docs').tagName).toBe('STRONG')
    cleanup()
    const onComputer = await home(ON_COMPUTER)
    expect(onComputer).toHaveTextContent('see the troubleshooting guide in the HilbertRaum documentation.')
    expect(onComputer.querySelector('strong')).toBeNull()
  })

  // A text shown without one of its values falls back to English, so English alone cannot tell.
  it('stays in the chosen language on a drive, with the folder’s name in bold', async () => {
    const onDrive = await home(ON_DRIVE, /Du kannst trotzdem fortfahren/, 'de')
    expect(onDrive).toHaveTextContent('findest du die Anleitung zur Fehlerbehebung im Ordner docs auf dem Laufwerk.')
    expect(within(onDrive).getByText('docs').tagName).toBe('STRONG')
  })
})

describe('Performance, what is about a drive that is used on several computers', () => {
  // The model has not run here yet (the note's case), and a check of another computer is on record (the card's case).
  const snapshot = checkedSnapshot({
    otherMachines: [office],
    placement: placement({
      observed: null,
      verdict: { kind: 'unknown', needMb: null, estimated: true, budgetMb: 24_822, freeAtStartMb: null, workingMb: null, spillMb: null, gpuLayers: null, totalLayers: null }
    })
  })

  it.each<[string, DataPlaceInfo, boolean]>([
    ['on a drive it is there', ON_DRIVE, true],
    ['on the computer it is not', ON_COMPUTER, false]
  ])('%s', async (_what, info, there) => {
    installPerformance(snapshot)
    renderAtPlace(
      <ToastProvider>
        <PerformanceScreen onNavigate={vi.fn()} />
      </ToastProvider>,
      info
    )
    // The estimate the note stands under is shown in both places.
    await screen.findByText(t('en', 'perf.model.unknown'))
    expect(shown('perf.model.perDrive') !== null).toBe(there)
    expect(shown('perf.others.title') !== null).toBe(there)
    expect(screen.queryByText(office.cpuModel, { exact: false }) !== null).toBe(there)
  })
})

// #812: in a language support does not read, the copied report holds the report a second time in English. The check's
// warnings are stored in English with the drive's words, so both halves have to put them right.
describe('a report copied in French with the data on the computer: its English half', () => {
  const bench = laptopResult({ warnings: [t('en', 'main.benchmark.warnSlowRead', { mbps: 42 }), t('en', 'main.benchmark.warnSlowDrive')] })

  it.each<[string, () => Promise<string>]>([
    [
      'Performance',
      async () => {
        installPerformance(checkedSnapshot({ current: bench }))
        const screenUi = (
          <ToastProvider>
            <PerformanceScreen onNavigate={vi.fn()} />
          </ToastProvider>
        )
        renderAtPlace(screenUi, ON_COMPUTER, 'fr')
        return copiedReport(t('fr', 'perf.copy'))
      }
    ],
    [
      'Diagnostics, the hardware check',
      async () => {
        const copied = vi.fn<PreloadApi['copyToClipboard']>(async () => true)
        renderAtPlace(diagnostics({ getSettings: vi.fn(async () => ({ ...DEFAULT_SETTINGS, lastBenchmark: bench })), copyToClipboard: copied }), ON_COMPUTER, 'fr')
        const card = (await screen.findByText(bench.cpuModel, { exact: false })).closest<HTMLElement>('.card')!
        await userEvent.click(within(card).getByRole('button', { name: t('fr', 'diag.copy') }))
        await waitFor(() => expect(copied).toHaveBeenCalledTimes(1))
        return copied.mock.calls[0][0]
      }
    ]
  ])('%s', async (_what, copy) => {
    const [, english] = (await copy()).split('\n--- English ---\n')
    expect(english.split('\n').filter((line) => line.startsWith('- '))).toEqual([
      `- ${t('en', 'main.benchmark.warnSlowRead', { mbps: 42 }, 'computer')}`,
      `- ${t('en', 'main.benchmark.warnSlowDrive', undefined, 'computer')}`
    ])
  })
})

describe('App takes the place over from main’s first answer', () => {
  const start = (state: WorkspaceStateInfo): void => {
    stubApi(appShellStubs({ ...gateReadStubs(), getWorkspaceState: vi.fn(async () => state) }))
    renderInLanguage(<App />, 'en')
  }

  it('the gate names the computer, and the place is kept for the error screen outside the provider', async () => {
    start({ ...LOCKED_ENCRYPTED_WORKSPACE, dataPlace: FROM_OTHER_DRIVE })
    expect(await screen.findByText(t('en', 'gate.place.onComputer'))).toBeInTheDocument()
    expect(currentDataPlace()).toBe('computer')
  })

  it('so does the offline status in the sidebar of an open workspace', async () => {
    start({ ...UNLOCKED_ENCRYPTED_WORKSPACE, dataPlace: ON_COMPUTER })
    const status = await screen.findByRole('button', { name: 'Offline' })
    await userEvent.setup().hover(status)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Everything stays on this computer. No internet connection is used.')
  })

  it('a start that failed names the computer in the cause and in the help line', async () => {
    start({
      state: 'start_failed',
      mode: null,
      plaintextAllowed: false,
      encryptionRequired: true,
      startFailure: { cause: 'drive_full', code: 'ENOSPC' },
      dataPlace: { place: 'computer' }
    })
    expect(await screen.findByText(t('en', 'gate.startFailed.full', undefined, 'computer'))).toBeInTheDocument()
    expect(screen.getByText(t('en', 'gate.startFailed.help', undefined, 'computer'), { exact: false })).toBeInTheDocument()
  })
})
