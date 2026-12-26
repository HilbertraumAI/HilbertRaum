// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettingsScreen } from '../../src/renderer/screens/SettingsScreen'
import { ToastProvider } from '../../src/renderer/components'
import { DEFAULT_SETTINGS, type BenchmarkResult, type DriveStatus, type RuntimeStatus } from '../../src/shared/types'
import type { UpdatePolicyStatus, UpdatesStatus } from '../../src/shared/updates/import-types'
import { normalizeBenchmarkResult } from '../../src/shared/benchmark-schema'
import { t, tCount, UI_LANGUAGE_CODES, type MessageKey, type UiLanguage } from '../../src/shared/i18n'
import { fmt1 } from '../../src/shared/format'
import { renderInLanguage } from '../helpers/render-language'
import { stubApi, assertNoUnexpectedApiCalls } from '../helpers/renderer'
import { diagnosticsEngineStubs } from '../helpers/settings-diagnostics'
import { appStatus, driveStatus, performanceSnapshot, preparedDrive, updatesStatus } from '../helpers/status'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// Diagnostics copy/save: the per-card "Copy" buttons (App & runtime, Hardware benchmark,
// Logs) hand technical details to support without retyping, and "Save to file…" writes the
// full log as plaintext to a user-chosen location (the on-disk log stays encrypted).

const runtimeStatus: RuntimeStatus = {
  running: false,
  modelId: null,
  port: null,
  healthy: false,
  message: 'Stopped'
}

const benchmark: BenchmarkResult = {
  profile: 'BALANCED',
  recommendedModelId: 'qwen3-4b',
  ramGb: 16,
  cpuModel: 'Test CPU',
  cpuCores: 8,
  os: 'win32',
  arch: 'x64',
  gpu: null,
  driveReadMbps: 120,
  driveWriteMbps: 90,
  tokensPerSecond: 30,
  // Issue #52: the loaded model at measure time — deliberately DIFFERENT from
  // recommendedModelId above, since disambiguating the two is the point of the label.
  measuredModelId: 'mock-chat-8b',
  // #291: measured from the runtime's own decode timings over the 64-token probe window.
  speedBasis: { basis: 'timings', tokens: 64 },
  // #108: the honest read figure from a real load window (6.0 GB in 85.2 s ≈ 70.4 MB/s
  // — the USB-stick class the field exists to expose).
  effectiveRead: {
    mbps: 70.4,
    bytes: 6_000_000_000,
    ms: 85_200,
    source: 'model_load',
    modelId: 'mock-chat-8b',
    at: '2026-06-15T11:58:00' // a local time: the copy prints its date, and a UTC instant is another day somewhere
  },
  ranAt: '2026-06-15T12:00:00Z',
  warnings: []
}

const NBSP = String.fromCharCode(0xa0)

/** The fixture's code-built sizes as `lang` writes them, with `join` between figure and unit (#804). */
function sizesOf(lang: UiLanguage, join: string): { ram: string; read: string; write: string } {
  const when = new Date(benchmark.effectiveRead!.at).toLocaleDateString(lang)
  return {
    ram: `${fmt1(16, lang)}${join}GB`,
    read: `${(70.4).toLocaleString(lang)}${join}MB/s (${t(lang, 'diag.bench.effectiveReadLoad', { gb: fmt1(6, lang), when })})`,
    write: `${(90).toLocaleString(lang)}${join}MB/s`
  }
}

// Capture what the renderer hands to Electron's native clipboard bridge
// (window.api.copyToClipboard) — we no longer use navigator.clipboard.
let lastCopied: string | null = null

function stubDiagnostics(
  overrides: Record<string, ReturnType<typeof vi.fn>> = {},
  bench: BenchmarkResult = benchmark
): void {
  lastCopied = null
  stubApi(diagnosticsEngineStubs({
    getAppStatus: vi.fn(async () =>
      appStatus({ appVersion: '0.1.20', activeModelId: 'qwen3-4b', hardwareProfile: 'BALANCED' })
    ),
    getDriveStatus: vi.fn(async () => driveStatus()),
    getRuntimeStatus: vi.fn(async () => runtimeStatus),
    getRuntimeInstall: vi.fn(async () => null),
    getSettings: vi.fn(async () => ({ ...DEFAULT_SETTINGS, lastBenchmark: bench })),
    // #327: the Acceleration line (on screen and in the App & runtime report) takes its device
    // from the snapshot's eligible probe, not from `settings.gpuProbe` — this box has none.
    getPerformance: vi.fn(async () => performanceSnapshot()),
    copyToClipboard: vi.fn(async (text: string) => {
      lastCopied = text
      return true
    }),
    ...overrides
  }))
}

/** The tab under its ToastProvider; `lang` goes through `renderInLanguage` (English when omitted). */
function renderDiagnostics(lang?: UiLanguage) {
  const ui = (
    <ToastProvider>
      <SettingsScreen tab="diagnostics" />
    </ToastProvider>
  )
  return lang ? renderInLanguage(ui, lang) : render(ui)
}

/** The `<dt>` labels of the card headed `card`, in order. */
function labelsOn(card: string): string[] {
  const box = screen.getByRole('heading', { name: card }).closest('.card')
  return Array.from(box?.querySelectorAll('dt') ?? []).map((el) => el.textContent ?? '')
}

/** The `<dd>` text under `label` on the card headed `card` (labels repeat across cards). */
function valueOn(card: string, label: string): string | null | undefined {
  const box = screen.getByRole('heading', { name: card }).closest('.card')
  const dt = Array.from(box?.querySelectorAll('dt') ?? []).find((el) => el.textContent === label)
  return dt?.nextElementSibling?.textContent
}

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  assertNoUnexpectedApiCalls()
})

describe('Settings → Diagnostics (advanced) — the local API row', () => {
  it('reports the live counters, and shows the same line in the copy report', async () => {
    const user = userEvent.setup()
    stubDiagnostics({
      getAppStatus: vi.fn(async () =>
        appStatus({
          appVersion: '0.1.20',
          localApi: {
            running: true,
            port: 4980,
            tokenRequired: true,
            requestsServed: 7,
            rejectedCount: 2,
            lastError: null,
            externalActive: false,
            lastPreemptedAt: null
          }
        })
      )
    })
    renderDiagnostics()
    const line = 'On · port 4980 · 7 answered, 2 refused'
    expect(await screen.findByText(line)).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    expect(lastCopied).toContain(line)
  })

  it('an endpoint that was switched off after a bind failure reads "Off", not "port in use"', async () => {
    // The server clears `lastError` on a deliberate stop, so a stale failure can never
    // outlive the feature being turned off (review 2026-08-18) — this is the surface that
    // would otherwise keep repeating it, in the row AND in a support paste.
    stubDiagnostics({
      getAppStatus: vi.fn(async () =>
        appStatus({
          localApi: {
            running: false,
            port: null,
            tokenRequired: true,
            requestsServed: 0,
            rejectedCount: 0,
            lastError: null,
            externalActive: false,
            lastPreemptedAt: null
          }
        })
      )
    })
    renderDiagnostics()
    expect(await screen.findByText('Off')).toBeInTheDocument()
    expect(screen.queryByText(/port number is already in use/)).not.toBeInTheDocument()
  })

  it('still names a bind failure while it is the live state', async () => {
    stubDiagnostics({
      getAppStatus: vi.fn(async () =>
        appStatus({
          localApi: {
            running: false,
            port: null,
            tokenRequired: true,
            requestsServed: 0,
            rejectedCount: 0,
            lastError: 'port_in_use',
            externalActive: false,
            lastPreemptedAt: null
          }
        })
      )
    })
    renderDiagnostics()
    expect(await screen.findByText('Off — the port number is already in use')).toBeInTheDocument()
  })
})

describe('Settings → Diagnostics (advanced) — copy & save logs', () => {
  it('copies the App & runtime details to the clipboard', async () => {
    const user = userEvent.setup()
    stubDiagnostics()
    renderDiagnostics()

    // App card is first; its Copy button is the first one in DOM order.
    await screen.findByText('HilbertRaum 0.1.20')
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[0])

    expect(await screen.findByText('Copied to clipboard')).toBeInTheDocument()
    expect(lastCopied).toContain('App & runtime')
    expect(lastCopied).toContain('HilbertRaum 0.1.20')
    expect(lastCopied).toContain('BALANCED')
  })

  it('copies the hardware benchmark details to the clipboard', async () => {
    const user = userEvent.setup()
    stubDiagnostics()
    renderDiagnostics()

    // Benchmark Copy renders only once the last benchmark has loaded.
    await screen.findByText('Test CPU', { exact: false })
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[1])

    expect(lastCopied).toContain('Hardware benchmark')
    expect(lastCopied).toContain('Test CPU')
    // #108 (F-35 resolution): the page-cache-inflated "Drive read (cached)" figure is retired
    // from display — the report carries the honest measured read speed instead, and the raw
    // driveReadMbps value (120 in this fixture) must appear NOWHERE in the copied text.
    expect(lastCopied).toContain(
      'Measured read speed: 70.4 MB/s (from a model load on 6/15/2026, 6.0 GB read)'
    )
    expect(lastCopied).not.toContain('Drive read (cached)')
    expect(lastCopied).not.toContain('120 MB/s')
    // Issue #52: the tok/s line names the model that produced the number (the loaded one,
    // not the recommended one) in the card AND the copied report.
    // #291: the label says decode speed, the value names its token window.
    expect(lastCopied).toContain(
      'Decode speed (tokens / sec): 30 (over 64 tokens; measured with the loaded model mock-chat-8b)'
    )
    expect(lastCopied).not.toContain('approximate')
  })

  // UI-languages owner call D-11 (a): the core count picks its plural form here, not in the
  // catalog alone; until the UI languages wave one core read "(1 cores)".
  // #805 S3 (open-issues wave owner round W5-4): in the card the count sits in one `.nowrap` span
  // after the space, so "(1 core)" never breaks inside; the text reads exactly as before, and the
  // copy stays plain text.
  it('names a single core in the singular, in the card (kept on one line) and the copy', async () => {
    const user = userEvent.setup()
    stubDiagnostics({}, { ...benchmark, cpuCores: 1 })
    renderDiagnostics()
    const line = await screen.findByText((_, el) => el?.textContent === 'Test CPU (1 core)')
    const kept = within(line).getByText('(1 core)')
    expect(kept).toHaveClass('nowrap')
    expect(kept.textContent).toBe('(1 core)') // the space before it stays outside: a break may fall there
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[1])
    expect(lastCopied).toContain('CPU: Test CPU (1 core)')
  })

  it('marks a chunk-count fallback reading approximate in the card and the copy (#291)', async () => {
    const user = userEvent.setup()
    stubDiagnostics({}, { ...benchmark, speedBasis: { basis: 'chunks', tokens: 41 } })
    renderDiagnostics()
    await screen.findByText('Test CPU', { exact: false })
    expect(screen.getByText(/≈ 30 \(approximate — counted chunks, not runtime timings; measured with the loaded model mock-chat-8b\)/)).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[1])
    expect(lastCopied).toContain(
      'Decode speed (tokens / sec): ≈ 30 (approximate — counted chunks, not runtime timings; measured with the loaded model mock-chat-8b)'
    )
  })

  it('renders a result persisted before speedBasis existed as approximate (#291 — they were all chunk-based)', async () => {
    const legacy = { ...benchmark }
    delete (legacy as Partial<BenchmarkResult>).speedBasis
    stubDiagnostics({}, legacy)
    renderDiagnostics()
    await screen.findByText('Test CPU', { exact: false })
    expect(screen.getByText(/≈ 30 \(approximate/)).toBeInTheDocument()
    expect(screen.queryByText(/over 64 tokens/)).not.toBeInTheDocument()
  })

  it('renders "not measured yet" for a result persisted before the effective-read field existed', async () => {
    const user = userEvent.setup()
    const legacy = { ...benchmark }
    delete (legacy as Partial<BenchmarkResult>).effectiveRead
    stubDiagnostics({}, legacy)
    renderDiagnostics()

    await screen.findByText('Test CPU', { exact: false })
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[1])
    expect(lastCopied).toContain(
      'Measured read speed: not measured yet — starting a model measures it'
    )
  })

  it('renders the tok/s row without a model name for a result persisted before issue #52', async () => {
    const legacy = { ...benchmark }
    delete (legacy as Partial<BenchmarkResult>).measuredModelId
    stubDiagnostics({}, legacy)
    renderDiagnostics()

    // The card row shows the number without a model name, exactly as before the field existed
    // (the #291 token-window note still renders — the fixture carries a timings basis).
    await screen.findByText('Test CPU', { exact: false })
    expect(screen.getByText('30 (over 64 tokens)')).toBeInTheDocument()
    expect(screen.queryByText(/measured with the loaded model/)).not.toBeInTheDocument()
  })

  // PR #303 audit H1: `getSettings` validates `lastBenchmark` now, and the legacy `{ profile }`
  // blob normalizes to a record with an UNKNOWN identity and an UNKNOWN date (`ranAt: ''`,
  // never a fabricated "now"). This is the shape the tab is actually handed for such a
  // workspace — it must render it, and say "unknown" rather than print "Invalid Date".
  it('renders the normalized legacy result (unknown RAM, unknown date) without throwing', async () => {
    const user = userEvent.setup()
    const legacy = normalizeBenchmarkResult({ profile: 'BALANCED' })!
    expect(legacy.ranAt).toBe('')
    stubDiagnostics({}, legacy)
    renderDiagnostics()

    expect(await screen.findByText('Hardware benchmark')).toBeInTheDocument()
    // §5 item 22 (b): the benchmark card no longer carries the profile or the recommended-model
    // row, so "BALANCED" is now the App-&-runtime row's alone and "No matching model" is gone
    // from this tab entirely. The point of the case is unchanged — the normalized legacy blob
    // must render without throwing and must say "unknown" rather than print "Invalid Date".
    expect(screen.getAllByText('BALANCED')).toHaveLength(1)
    expect(screen.queryByText('No matching model')).not.toBeInTheDocument()
    // RAM, CPU and OS already said "unknown"; the date now does too.
    expect(screen.getAllByText('unknown').length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByText(/Invalid Date/)).not.toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Copy' })[1])
    expect(lastCopied).toContain('Last run: unknown')
    expect(lastCopied).not.toContain('Invalid Date')
  })

  // §5 item 22 (b), owner decision 2026-09-08: the Diagnostics benchmark card is a SUPPORT
  // ARTIFACT — the raw measurement plus Copy. The action and the two interpretive rows moved to
  // the Performance screen, which owns both the answer and the same `runBenchmark()` call.
  describe('the benchmark card is the raw measurement only (§5 item 22 (b))', () => {
    it('drops the run action and its error banner — Performance owns the check', async () => {
      stubDiagnostics()
      renderDiagnostics()
      await screen.findByText('Test CPU', { exact: false })
      for (const name of [/run benchmark/i, /re-run benchmark/i, /running/i]) {
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
      }
      // The card keeps its Copy — it is the support artifact, and the report is why it exists.
      expect(screen.getAllByRole('button', { name: 'Copy' }).length).toBeGreaterThanOrEqual(2)
    })

    it('drops the interpretive rows from the card AND the copy report, keeping every raw row', async () => {
      const user = userEvent.setup()
      stubDiagnostics()
      renderDiagnostics()
      await screen.findByText('Test CPU', { exact: false })

      // Gone from the card: the assigned profile (the App & runtime card carries the LIVE one)
      // and the recommended model (the check's HISTORICAL pick — the live-vs-history confusion
      // the PR #303 audit named; the live pick is on the Performance screen).
      // (The App & runtime card's own "Selected model" row still names qwen3-4b — that one is
      // the LIVE selection, not the check's historical recommendation.)
      expect(screen.queryByText('Recommended model')).not.toBeInTheDocument()
      // "Assigned profile" is the benchmark card's label; "Hardware profile" is the App &
      // runtime one, which stays.
      expect(screen.queryByText('Assigned profile')).not.toBeInTheDocument()
      expect(screen.getByText('Hardware profile')).toBeInTheDocument()

      // Every RAW measurement row stays.
      // getAllByText: a few of these labels also appear on the System card below.
      for (const label of ['RAM', 'CPU', 'OS / arch', 'GPU', 'Measured read speed', 'Drive write', 'Decode speed (tokens / sec)', 'Last run']) {
        expect(screen.getAllByText(label).length, label).toBeGreaterThanOrEqual(1)
      }

      // The report MIRRORS the card: the two rows are not kept "for bug reports" either.
      await user.click(screen.getAllByRole('button', { name: 'Copy' })[1])
      expect(lastCopied).toContain('Hardware benchmark')
      expect(lastCopied).toContain('Test CPU')
      expect(lastCopied).not.toContain('Recommended model')
      expect(lastCopied).not.toContain('Assigned profile')
      // …and the App & runtime report still carries the LIVE profile, so nothing support needs
      // was actually lost from this tab.
      await user.click(screen.getAllByRole('button', { name: 'Copy' })[0])
      expect(lastCopied).toContain('Hardware profile: BALANCED')
    })

    it('with no check ever run, points at Performance instead of showing an empty card', async () => {
      stubDiagnostics({ getSettings: vi.fn(async () => ({ ...DEFAULT_SETTINGS, lastBenchmark: null })) })
      renderDiagnostics()
      expect(await screen.findByText('Hardware benchmark')).toBeInTheDocument()
      expect(
        screen.getByText('No check has run on this computer yet. Open the Performance screen to run one.')
      ).toBeInTheDocument()
      // No Copy for a report that would have nothing in it (App & runtime + Logs still have theirs).
      expect(screen.queryByText('Last run')).not.toBeInTheDocument()
    })
  })

  it('copies the logs from a fresh tail read', async () => {
    const user = userEvent.setup()
    const getLogTail = vi.fn(async () => ['2026-06-15 [INFO] started', '2026-06-15 [WARN] hmm'])
    stubDiagnostics({ getLogTail })
    renderDiagnostics()

    // Logs Copy is the last Copy button (App, Benchmark, Logs).
    const copyButtons = await screen.findAllByRole('button', { name: 'Copy' })
    await user.click(copyButtons[copyButtons.length - 1])

    // Copy is async (tail read → clipboard write in MAIN); wait for the confirmation toast.
    expect(await screen.findByText('Copied to clipboard')).toBeInTheDocument()
    expect(getLogTail).toHaveBeenCalled()
    expect(lastCopied).toContain('[WARN] hmm')
  })

  it('saves the full log to a user-chosen file and confirms with a toast', async () => {
    const user = userEvent.setup()
    const exportLog = vi.fn(async () => 'D:\\exports\\hilbertraum-logs.txt')
    stubDiagnostics({ exportLog })
    renderDiagnostics()

    await user.click(await screen.findByRole('button', { name: /save to file/i }))
    expect(exportLog).toHaveBeenCalled()
    expect(
      await screen.findByText(/Logs saved to D:\\exports\\hilbertraum-logs\.txt/)
    ).toBeInTheDocument()
  })
})

// W-16 (app-update plan; copy deck C10/C11): the App & runtime card names the app version the drive's builder
// recorded (`config/drive-release.json`, read in main into `DriveStatus.driveAppVersion`) in a row right under the
// running app's version, and its Copy report carries the same line, so support sees when the two disagree. The row
// is always shown: "not recorded" when the drive has no readable record (a fact about the drive), "unknown" when
// the drive could not be asked at all.
describe('Settings → Diagnostics (advanced) — the version recorded on the drive (W-16)', () => {
  const LABEL = 'Version recorded on the drive'
  const recorded = (driveAppVersion: string | null) =>
    vi.fn(async () => driveStatus({ isPreparedDrive: true, driveAppVersion }))

  it('shows the recorded version in a row right under the app version', async () => {
    stubDiagnostics({ getDriveStatus: recorded('1.2.3') })
    renderDiagnostics()
    await waitFor(() => expect(valueOn('App & runtime', LABEL)).toBe('1.2.3'))
    const labels = labelsOn('App & runtime')
    expect(labels[labels.indexOf('App version') + 1]).toBe(LABEL)
  })

  it('copies the recorded version on the line right after the app version', async () => {
    const user = userEvent.setup()
    stubDiagnostics({ getDriveStatus: recorded('1.2.3') })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(valueOn('App & runtime', LABEL)).toBe('1.2.3'))
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    const lines = (lastCopied ?? '').split('\n')
    const at = lines.indexOf('App version: HilbertRaum 0.1.20')
    expect(at).toBeGreaterThan(0)
    expect(lines[at + 1]).toBe(`${LABEL}: 1.2.3`)
  })

  it.each([
    { name: 'a drive without a readable record', read: () => recorded(null), want: 'not recorded' },
    {
      name: 'a status without the field (an older object)',
      read: () =>
        vi.fn(async () => {
          const older: Partial<DriveStatus> = { ...driveStatus({ isPreparedDrive: true }) }
          delete older.driveAppVersion
          return older
        }),
      want: 'not recorded'
    },
    {
      name: 'a drive status read that failed',
      read: () =>
        vi.fn(async () => {
          throw new Error('no drive')
        }),
      want: 'unknown'
    }
  ])('$name: the card and the report say "$want"', async ({ read, want }) => {
    const user = userEvent.setup()
    const getDriveStatus = read()
    stubDiagnostics({ getDriveStatus })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(getDriveStatus).toHaveBeenCalled())
    await waitFor(() => expect(valueOn('App & runtime', LABEL)).toBe(want))
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    expect((lastCopied ?? '').split('\n')).toContain(`${LABEL}: ${want}`)
  })
})

// App-update T6.10b (W-16, CF-11, CF-29, R-9; docs/app-updates.md §8.3; copy deck §3.8 and code 33): the App & runtime
// card and its Copy report name the update prepared on the drive, read from `updates:status` (rulings Q3, route A), in a
// row right under "Version recorded on the drive" and on the line right after it: the staged version as written (a
// technical value), "none" on a prepared drive with nothing staged and on a root that is no prepared drive, "unknown"
// when the read failed (its message never shown). On a prepared drive whose policy file does not read
// (`drive.policy.file`, never `PolicyStatus.policyFilePresent`, CF-29), code 33's text alone is a line under that row,
// on the card and in the report; no help, no link, no button.
describe('Settings → Diagnostics (advanced) — the prepared update and the policy file (T6.10b)', () => {
  const STAGED: MessageKey = 'diag.app.stagedUpdate'
  const en = (key: MessageKey): string => t('en', key)
  /** A rejected read's message (with a path in it): it must show nowhere. */
  const REJECTED = 'updates status refused at C:\\Users\\someone\\HilbertRaum'
  const answers = (status: UpdatesStatus) => vi.fn(async () => status)
  const rejects = () =>
    vi.fn(async (): Promise<UpdatesStatus> => {
      throw new Error(REJECTED)
    })
  const withPolicy = (file: UpdatePolicyStatus['file'], staged: { version: string } | null = null): UpdatesStatus =>
    updatesStatus({ drive: preparedDrive({ staged, policy: { install: 'allowed', maxVersion: null, file } }) })

  /** The App & runtime card, and the `<dd>` of its "Prepared update" row. */
  function stagedRow(lang: UiLanguage = 'en'): { card: HTMLElement; value: Element | null } {
    const card = screen.getByRole('heading', { name: t(lang, 'diag.app.title') }).closest('.card') as HTMLElement
    const dt = Array.from(card.querySelectorAll('dt')).find((el) => el.textContent === t(lang, STAGED))
    return { card, value: dt?.nextElementSibling ?? null }
  }

  it.each([
    {
      name: 'a prepared drive with an update staged',
      read: () => answers(withPolicy('read', { version: '1.2.0-rc.1' })),
      want: () => '1.2.0-rc.1'
    },
    { name: 'a prepared drive with nothing staged', read: () => answers(withPolicy('read')), want: () => en('diag.app.stagedUpdateNone') },
    { name: 'a root that is no prepared drive', read: () => answers(updatesStatus()), want: () => en('diag.app.stagedUpdateNone') },
    { name: 'an update status read that failed', read: rejects, want: () => en('diag.app.unknown') }
  ])('$name: the row right under the drive version, and the same line right after it in the report', async ({ read, want }) => {
    const user = userEvent.setup()
    const updatesRead = read()
    stubDiagnostics({ updatesStatus: updatesRead })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(updatesRead).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(stagedRow().value?.textContent).toBe(want()))
    const labels = labelsOn('App & runtime')
    expect(labels[labels.indexOf(en('diag.app.driveVersion')) + 1]).toBe(en(STAGED))
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    const lines = (lastCopied ?? '').split('\n')
    const at = lines.findIndex((line) => line.startsWith(`${en('diag.app.driveVersion')}: `))
    expect(at).toBeGreaterThan(0)
    expect(lines[at + 1]).toBe(`${en(STAGED)}: ${want()}`)
    // None of these drives has an unreadable policy file, and a failed read says no fact: no policy line anywhere ...
    expect(screen.queryByText(en('updates.policy.unreadable.text'))).not.toBeInTheDocument()
    expect(lines).not.toContain(en('updates.policy.unreadable.text'))
    // ... and a rejected read's message is never shown or copied.
    expect(document.body.textContent).not.toContain(REJECTED)
    expect(lastCopied).not.toContain(REJECTED)
  })

  it.each([
    { file: 'unreadable', shown: true },
    { file: 'read', shown: false },
    { file: 'none', shown: false }
  ] as const)('a prepared drive whose policy file is $file: code 33\u{2019}s line under the row and in the report: $shown', async ({ file, shown }) => {
    const user = userEvent.setup()
    stubDiagnostics({ updatesStatus: answers(withPolicy(file)) })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(stagedRow().value?.textContent).toBe(en('diag.app.stagedUpdateNone')))
    const text = en('updates.policy.unreadable.text')
    const { card, value } = stagedRow()
    // Directly under the "Prepared update" row, before the next label; nowhere else.
    expect(value?.nextElementSibling?.tagName).toBe(shown ? 'DD' : 'DT')
    if (shown) expect(value?.nextElementSibling?.textContent).toBe(text)
    expect(screen.queryAllByText(text)).toHaveLength(shown ? 1 : 0)
    // The text alone: no help text, no link, no button of its own (the card keeps its two).
    expect(screen.queryByText(en('updates.policy.unreadable.help'))).not.toBeInTheDocument()
    expect(within(card).queryByRole('link')).not.toBeInTheDocument()
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual([en('diag.refresh'), en('diag.copy')])
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    const lines = (lastCopied ?? '').split('\n')
    const at = lines.indexOf(`${en(STAGED)}: ${en('diag.app.stagedUpdateNone')}`)
    expect(at).toBeGreaterThan(0)
    expect(lines[at + 1] === text).toBe(shown)
    expect(lines.filter((line) => line === text)).toHaveLength(shown ? 1 : 0)
  })

  // PR-6b exit review L-1 (record §3.5 `updates:status`: `staged` is null until the drive check's reads have ended): while
  // the drive check still runs and the status names no staged version, the drive may hold a prepared update that the
  // check has not read yet, so the row says "unknown", never "none"; a version the status names is shown, the check
  // running or not. Diagnostics reads the status once, when it opens. One row for the card, one for the report. The row
  // reads "unknown" before any answer too, so each row waits for code 33's line (this drive's policy file does not read),
  // which only the answered status brings, before it reads the row.
  const CHECKING = [
    { name: 'no staged version named yet', staged: null, want: () => en('diag.app.unknown') },
    { name: 'a staged version named', staged: { version: '1.2.0-rc.1' }, want: () => '1.2.0-rc.1' }
  ]
  const checkingDrive = (staged: { version: string } | null): UpdatesStatus =>
    updatesStatus({
      drive: preparedDrive({ staged, sweeping: true, policy: { install: 'allowed', maxVersion: null, file: 'unreadable' } })
    })

  it.each(CHECKING)('while the drive check runs, $name: the card row', async ({ staged, want }) => {
    stubDiagnostics({ updatesStatus: answers(checkingDrive(staged)) })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await screen.findByText(en('updates.policy.unreadable.text'))
    expect(stagedRow().value?.textContent).toBe(want())
  })

  it.each(CHECKING)('while the drive check runs, $name: the Copy report’s line', async ({ staged, want }) => {
    const user = userEvent.setup()
    stubDiagnostics({ updatesStatus: answers(checkingDrive(staged)) })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await screen.findByText(en('updates.policy.unreadable.text'))
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    const lines = (lastCopied ?? '').split('\n')
    const at = lines.findIndex((line) => line.startsWith(`${en('diag.app.driveVersion')}: `))
    expect(at).toBeGreaterThan(0)
    expect(lines.slice(at + 1, at + 3)).toEqual([`${en(STAGED)}: ${want()}`, en('updates.policy.unreadable.text')])
  })

  it('in another language: the version untouched and code 33\u{2019}s line, in the report and again in its English copy (#812)', async () => {
    const lang = 'fr'
    stubDiagnostics({ updatesStatus: answers(withPolicy('unreadable', { version: '1.2.0-rc.1' })) })
    renderDiagnostics(lang)
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(stagedRow(lang).value?.textContent).toBe('1.2.0-rc.1'))
    expect(stagedRow(lang).value?.nextElementSibling?.textContent).toBe(t(lang, 'updates.policy.unreadable.text'))
    await userEvent.click(screen.getAllByRole('button', { name: t(lang, 'diag.copy') })[0])
    await waitFor(() => expect(lastCopied).not.toBeNull())
    const [local, english, ...rest] = (lastCopied ?? '').split('\n--- English ---\n')
    expect(rest).toEqual([])
    for (const [code, half] of [
      [lang, local],
      ['en', english]
    ] as const) {
      const lines = (half ?? '').split('\n')
      const at = lines.indexOf(`${t(code, 'diag.app.driveVersion')}: ${t(code, 'diag.app.driveVersionNone')}`)
      expect(at, code).toBeGreaterThan(0)
      expect(lines.slice(at + 1, at + 3), code).toEqual([`${t(code, STAGED)}: 1.2.0-rc.1`, t(code, 'updates.policy.unreadable.text')])
    }
  })
})

// App-update T7.9 part C (record §5.7 "'Last update attempt'"; codes.json `lastAttempt.diagnostics`; CF-71; #812): the
// card row "Last update attempt" under "Prepared update" (after code 33's line when it stands), and the report line
// `Last update attempt: <code> <version>`, or `none`, technical words never translated, in the English half too. While an
// update is half applied (`inProgress`) and nothing is staged, "Prepared update" reads "update in progress" in place of
// "none".
describe('Settings → Diagnostics (advanced) — “Last update attempt” and an update in progress (T7.9 part C)', () => {
  interface DiagnosticsGolden {
    none: MessageKey
    diagnostics: { rowKey: MessageKey; reportLine: string[]; inProgressKey: MessageKey; inProgressReportLine: string }
  }
  const GOLDEN = (
    JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'notices', 'codes.json'), 'utf8')) as {
      lastAttempt: DiagnosticsGolden
    }
  ).lastAttempt
  const ROW = GOLDEN.diagnostics.rowKey
  const STAGED: MessageKey = 'diag.app.stagedUpdate'
  const answers = (status: UpdatesStatus) => vi.fn(async () => status)
  /** The `<dd>` of a row of the App & runtime card, by its label. */
  function rowValue(label: string, lang: UiLanguage = 'en'): Element | null {
    const card = screen.getByRole('heading', { name: t(lang, 'diag.app.title') }).closest('.card') as HTMLElement
    return Array.from(card.querySelectorAll('dt')).find((el) => el.textContent === label)?.nextElementSibling ?? null
  }
  /** The App & runtime report's lines, as its Copy hands them over. */
  async function reportLines(lang: UiLanguage = 'en'): Promise<string[]> {
    await userEvent.click(screen.getAllByRole('button', { name: t(lang, 'diag.copy') })[0])
    await waitFor(() => expect(lastCopied).not.toBeNull())
    return (lastCopied ?? '').split('\n')
  }

  it.each([
    {
      name: 'a last attempt',
      lastAttempt: { code: 'blocked', version: '0.2.0', mode: 'forward' as const, to: null },
      card: 'blocked 0.2.0',
      report: 'Last update attempt: blocked 0.2.0'
    },
    {
      name: 'a code this version does not know',
      lastAttempt: { code: 'a-later-code', version: '0.3.0', mode: 'forward' as const, to: null },
      card: 'a-later-code 0.3.0',
      report: 'Last update attempt: a-later-code 0.3.0'
    },
    { name: 'none', lastAttempt: null, card: t('en', 'updates.lastAttempt.none'), report: 'Last update attempt: none' }
  ])('$name: the row right under “Prepared update”, and its report line right after that line', async ({ lastAttempt, card, report }) => {
    // The report line's two forms are the golden's.
    expect(GOLDEN.diagnostics.reportLine).toContain(lastAttempt === null ? report : 'Last update attempt: <code> <version>')
    expect(GOLDEN.none).toBe('updates.lastAttempt.none')
    stubDiagnostics({ updatesStatus: answers(updatesStatus({ drive: preparedDrive({ lastAttempt }) })) })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(rowValue(t('en', ROW))?.textContent).toBe(card))
    const labels = labelsOn('App & runtime')
    expect(labels[labels.indexOf(t('en', STAGED)) + 1]).toBe(t('en', ROW))
    const lines = await reportLines()
    const at = lines.indexOf(`${t('en', STAGED)}: ${t('en', 'diag.app.stagedUpdateNone')}`)
    expect(at).toBeGreaterThan(0)
    expect(lines[at + 1]).toBe(report)
  })

  it('a drive whose policy file does not read: the row after code 33’s line, on the card and in the report', async () => {
    stubDiagnostics({
      updatesStatus: answers(
        updatesStatus({
          drive: preparedDrive({
            lastAttempt: { code: 'applied', version: '0.2.0', mode: 'forward', to: null },
            policy: { install: 'allowed', maxVersion: null, file: 'unreadable' }
          })
        })
      )
    })
    renderDiagnostics()
    const policy = await screen.findByText(t('en', 'updates.policy.unreadable.text'))
    expect(policy.nextElementSibling?.textContent).toBe(t('en', ROW))
    const lines = await reportLines()
    const at = lines.indexOf(t('en', 'updates.policy.unreadable.text'))
    expect(at).toBeGreaterThan(0)
    expect(lines[at + 1]).toBe('Last update attempt: applied 0.2.0')
  })

  it('an update status read that failed: “unknown” on the card and in the report', async () => {
    stubDiagnostics({
      updatesStatus: vi.fn(async (): Promise<UpdatesStatus> => {
        throw new Error('no status')
      })
    })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(rowValue(t('en', STAGED))?.textContent).toBe(t('en', 'diag.app.unknown')))
    expect(rowValue(t('en', ROW))?.textContent).toBe(t('en', 'diag.app.unknown'))
    expect(await reportLines()).toContain(`${t('en', ROW)}: ${t('en', 'diag.app.unknown')}`)
  })

  it.each([
    { name: 'nothing staged', staged: null, want: (): string => t('en', GOLDEN.diagnostics.inProgressKey) },
    { name: 'an update staged', staged: { version: '0.2.0' }, want: (): string => '0.2.0' }
  ])('CF-71: an update in progress, $name: “Prepared update” on the card and in the report', async ({ staged, want }) => {
    stubDiagnostics({ updatesStatus: answers(updatesStatus({ drive: preparedDrive({ inProgress: true, staged }) })) })
    renderDiagnostics()
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(rowValue(t('en', STAGED))?.textContent).toBe(want()))
    const lines = await reportLines()
    expect(lines).toContain(`${t('en', STAGED)}: ${want()}`)
    expect(lines.includes(GOLDEN.diagnostics.inProgressReportLine)).toBe(staged === null)
  })

  it('#812: in another language, both lines in the language, and the same lines in the English half', async () => {
    const lang = 'fr'
    stubDiagnostics({
      updatesStatus: answers(updatesStatus({ drive: preparedDrive({ inProgress: true, lastAttempt: { code: 'timeout', version: '0.2.0', mode: 'forward', to: null } }) }))
    })
    renderDiagnostics(lang)
    await screen.findByText('HilbertRaum 0.1.20')
    await waitFor(() => expect(rowValue(t(lang, ROW), lang)?.textContent).toBe('timeout 0.2.0'))
    expect(rowValue(t(lang, STAGED), lang)?.textContent).toBe(t(lang, GOLDEN.diagnostics.inProgressKey))
    const [local, english, ...rest] = (await reportLines(lang)).join('\n').split('\n--- English ---\n')
    expect(rest).toEqual([])
    for (const [code, half] of [
      [lang, local],
      ['en', english]
    ] as const) {
      const lines = (half ?? '').split('\n')
      const at = lines.indexOf(`${t(code, STAGED)}: ${t(code, GOLDEN.diagnostics.inProgressKey)}`)
      expect(at, code).toBeGreaterThan(0)
      expect(lines[at + 1], code).toBe(`${t(code, ROW)}: timeout 0.2.0`)
    }
    expect(english.split('\n')).toContain(GOLDEN.diagnostics.inProgressReportLine)
    expect(english.split('\n')).toContain('Last update attempt: timeout 0.2.0')
  })
})

// #804: on screen the tab's code-built sizes join figure and unit the way the language's catalog does
// (U+00A0 outside English and German, so a size cannot wrap between "16,0" and "GB"); the copied report
// keeps a plain space (the #812 rows below). Compared by code point: the default normalizer folds U+00A0
// into a plain space.
describe('Settings → Diagnostics (advanced) — the space between a figure and its unit (#804)', () => {
  it.each([
    ['uk', NBSP],
    ['en', ' ']
  ] as const)('in %s: the benchmark and System cards join each size with the catalog’s space', async (lang, join) => {
    stubDiagnostics()
    renderDiagnostics(lang)
    await screen.findByText('Test CPU', { exact: false })
    await screen.findByText(t(lang, 'diag.system.freeSpace'))
    const want = sizesOf(lang, join)
    const bench = t(lang, 'diag.bench.title')
    expect(valueOn(bench, t(lang, 'diag.bench.ram'))).toBe(want.ram)
    expect(valueOn(bench, t(lang, 'diag.bench.effectiveRead'))).toBe(want.read)
    expect(valueOn(bench, t(lang, 'diag.bench.driveWrite'))).toBe(want.write)
    expect(valueOn(t(lang, 'diag.system.title'), t(lang, 'diag.system.freeSpace'))).toBe(`${fmt1(10, lang)}${join}GB`)
  })
})

// #812 (open-issues wave owner call G-7): the maintainers read English and German. In any other
// interface language each report's Copy pastes the report, one divider line naming English, then
// the same report built in English, so a support request stays readable. The English half is
// compared with what an English interface copies from the same data, never with typed text.
describe('Settings → Diagnostics (advanced) — an English copy for support (#812)', () => {
  const DIVIDER = '--- English ---'
  const OTHER_LANGUAGES = UI_LANGUAGE_CODES.filter((code) => code !== 'en' && code !== 'de')
  const REPORTS: ReadonlyArray<{ name: string; button: number; title: MessageKey; lines: (lang: UiLanguage) => string[] }> = [
    {
      name: 'App & runtime',
      button: 0,
      title: 'diag.app.title',
      lines: (lang) => [
        `${t(lang, 'diag.app.version')}: HilbertRaum 0.1.20`,
        // W-16: the stub's drive has no record (`driveStatus()`'s null).
        `${t(lang, 'diag.app.driveVersion')}: ${t(lang, 'diag.app.driveVersionNone')}`,
        // T6.10b (W-16): the stub's update status is the calm one (`updatesStatus()`, no prepared drive).
        `${t(lang, 'diag.app.stagedUpdate')}: ${t(lang, 'diag.app.stagedUpdateNone')}`,
        `${t(lang, 'diag.app.runtime')}: ${t(lang, 'diag.app.stopped')}`
      ]
    },
    {
      name: 'Hardware benchmark',
      button: 1,
      title: 'diag.bench.title',
      // #804: the code-built sizes keep a plain space in every language's copy, so a pasted report
      // stays searchable (the card's U+00A0 is the describe above). The English half equals the
      // English copy, whose own row below holds these lines, so this covers both halves.
      lines: (lang) => {
        const plain = sizesOf(lang, ' ')
        return [
          `${t(lang, 'diag.bench.ram')}: ${plain.ram}`,
          `${t(lang, 'diag.bench.cpu')}: Test CPU${tCount(lang, 'diag.bench.cores', 8)}`,
          `${t(lang, 'diag.bench.effectiveRead')}: ${plain.read}`,
          `${t(lang, 'diag.bench.driveWrite')}: ${plain.write}`,
          `${t(lang, 'diag.bench.lastRun')}: ${new Date(benchmark.ranAt).toLocaleString(lang)}`
        ]
      }
    }
  ]

  /** What one card's Copy hands the clipboard bridge with the interface in `lang`; unmounts after. */
  async function copiedIn(lang: UiLanguage, button: number): Promise<string> {
    stubDiagnostics()
    renderDiagnostics(lang)
    // Both cards have loaded: the version and the CPU name are system values, alike in every language.
    await screen.findByText('HilbertRaum 0.1.20')
    await screen.findByText('Test CPU', { exact: false })
    await userEvent.click(screen.getAllByRole('button', { name: t(lang, 'diag.copy') })[button])
    await waitFor(() => expect(lastCopied).not.toBeNull())
    const text = lastCopied ?? ''
    cleanup()
    window.localStorage.clear()
    return text
  }

  describe.each(REPORTS)('the $name report', ({ button, title, lines }) => {
    it.each(OTHER_LANGUAGES)('in %s: the report, a line naming English, then the English report', async (lang) => {
      const english = await copiedIn('en', button)
      const [local, englishHalf, ...rest] = (await copiedIn(lang, button)).split(`\n${DIVIDER}\n`)
      expect(rest).toEqual([])
      expect(englishHalf).toBe(english)
      // The first half is the interface-language report: its own title and wording, as many lines
      // as the English one, the system values untouched.
      const localLines = local.split('\n')
      expect(localLines[0]).toBe(t(lang, title))
      expect(localLines).toHaveLength(english.split('\n').length)
      for (const line of lines(lang)) expect(localLines).toContain(line)
    })

    it.each(['en', 'de'] as const)('in %s: the report alone, as before', async (lang) => {
      const text = await copiedIn(lang, button)
      expect(text).not.toMatch(/^--- .+ ---$/m)
      expect(text.split('\n')[0]).toBe(t(lang, title))
      for (const line of lines(lang)) expect(text.split('\n')).toContain(line)
    })
  })
})
