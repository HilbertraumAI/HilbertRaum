// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render, screen, cleanup, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../../src/renderer/App'
import { SettingsScreen } from '../../src/renderer/screens/SettingsScreen'
import { resolveNavTarget } from '../../src/renderer/navigation'
import type { PreloadApi } from '../../src/preload'
import { DEFAULT_SETTINGS } from '../../src/shared/types'
import { t } from '../../src/shared/i18n'
import type { ImportFileAnswer } from '../../src/shared/updates/import-types'
import { appShellStubs } from '../helpers/app-shell'
import { chatScreenStubs } from '../helpers/chat-screen'
import { ENGINE_INSTALLED, modelsScreenStubs } from '../helpers/model-fixtures'
import { assertNoUnexpectedApiCalls, stubApi } from '../helpers/renderer'
import { appStatus, driveStatus, makePolicyStatus, outcomeOf, performanceSnapshot, preparedDrive, updatesStatus } from '../helpers/status'

// Information architecture (guidelines §2, rail rework 2026-09-05): three rail groups
// (Chat · Documents · Translate · Images ‖ AI Model · Performance ‖ Settings), Home behind
// the brand mark, Privacy/Skills/Diagnostics folded into Settings tabs, and the navigate()
// virtual targets, including every legacy alias older entry points still use.

// Every screen these rows open reads a stubbed bridge (#815): an unmocked call answers `undefined`,
// so the screen would run on its error path while the shell assertions still passed.
afterEach(() => {
  cleanup()
  assertNoUnexpectedApiCalls()
})

describe('resolveNavTarget — virtual targets + legacy aliases', () => {
  it('maps the eight real screens to themselves', () => {
    expect(resolveNavTarget('home')).toEqual({ screen: 'home' })
    expect(resolveNavTarget('documents')).toEqual({ screen: 'documents', documentsMode: 'documents' })
    // §11.16: the knowledge-pack panel is a MODE of Documents, reached by its own deep link.
    expect(resolveNavTarget('documents:packs')).toEqual({ screen: 'documents', documentsMode: 'packs' })
    // Translate is a primary destination between Documents and Images (TranslateGemma plan §2 D6).
    expect(resolveNavTarget('translate')).toEqual({ screen: 'translate' })
    expect(resolveNavTarget('images')).toEqual({ screen: 'images' })
    expect(resolveNavTarget('models')).toEqual({ screen: 'models' })
    // #527: the composer's dictation hint opens the AI Model screen on the speech model.
    expect(resolveNavTarget('models:voice')).toEqual({ screen: 'models', modelsFocus: 'voice' })
    // #539: the same landing for the vision and translation models (Images / Translate / Documents).
    expect(resolveNavTarget('models:images')).toEqual({ screen: 'models', modelsFocus: 'images' })
    expect(resolveNavTarget('models:translation')).toEqual({ screen: 'models', modelsFocus: 'translation' })
    // App-update T8.10 (record docs/app-updates.md §6.9, G-18): the "After the update" card's "Go to AI Model" opens Browse
    // models when it names new models.
    expect(resolveNavTarget('models:browse')).toEqual({ screen: 'models', modelsFocus: 'browse' })
    // Performance is a primary destination after AI Model (design-guidelines §2, 2026-09).
    expect(resolveNavTarget('performance')).toEqual({ screen: 'performance' })
    expect(resolveNavTarget('chat')).toEqual({ screen: 'chat', chatMode: 'chat' })
    expect(resolveNavTarget('settings')).toEqual({ screen: 'settings', settingsTab: 'general' })
  })

  it('routes the settings:* virtual targets to the right tab', () => {
    expect(resolveNavTarget('settings:privacy')).toEqual({ screen: 'settings', settingsTab: 'privacy' })
    expect(resolveNavTarget('settings:diagnostics')).toEqual({
      screen: 'settings',
      settingsTab: 'diagnostics'
    })
  })

  it('routes both Skills spellings to the Settings "Skills" tab (rail rework 2026-09-05)', () => {
    // Skills was a Settings tab, then a rail destination, and is a Settings tab again; the
    // entry points of both eras (the chat composer uses 'skills') land on the tab.
    expect(resolveNavTarget('settings:skills')).toEqual({ screen: 'settings', settingsTab: 'skills' })
    expect(resolveNavTarget('skills')).toEqual({ screen: 'settings', settingsTab: 'skills' })
  })

  it('routes `updates` to the Settings “Updates” tab (app-update T7.9 part C, rulings Q13: Home’s “Try again”)', () => {
    expect(resolveNavTarget('updates')).toEqual({ screen: 'settings', settingsTab: 'updates' })
  })

  it('keeps the legacy privacy/diagnostics targets working as aliases', () => {
    expect(resolveNavTarget('privacy')).toEqual(resolveNavTarget('settings:privacy'))
    expect(resolveNavTarget('diagnostics')).toEqual(resolveNavTarget('settings:diagnostics'))
  })

  it('opens the documents chat for ask-documents and falls back to home on junk', () => {
    expect(resolveNavTarget('ask-documents')).toEqual({ screen: 'chat', chatMode: 'documents' })
    expect(resolveNavTarget('no-such-screen')).toEqual({ screen: 'home' })
  })

  it("keeps 'review' OUT of plain navigation — reachable only via App's handoff slot (EP-1 §7.1)", () => {
    // The review screen is meaningless without a review/message id in the handoff slot, so
    // as a plain target it lands on home like any unknown target; App.openReview is the
    // one way in (and the nav rail carries NO review item — the IA test above pins the 9).
    expect(resolveNavTarget('review')).toEqual({ screen: 'home' })
  })
})

// ---- App shell -------------------------------------------------------------------

const stubAppShell = (over: Partial<PreloadApi> = {}): void =>
  stubApi({
    // The Chat destination (the brand-mark row visits it) mounts ChatScreen: its reads, under the
    // shell's calm defaults (no model running), which spread last.
    ...chatScreenStubs(),
    ...appShellStubs({
      ...modelsScreenStubs(),
      getAppStatus: vi.fn(async () => appStatus({ appName: 'x', appVersion: '0', machineRamGb: 16 })),
      // Settings tabs (visited via the offline badge):
      getDriveStatus: vi.fn(async () => driveStatus()),
      getRuntimeInstall: vi.fn(async () => null),
      getLogTail: vi.fn(async () => []),
      ...over
    })
  })

describe('App shell: three rail groups, Home behind the brand mark (rail rework 2026-09-05)', () => {
  it('renders exactly Chat · Documents · Translate · Images ‖ AI Model · Performance ‖ Settings, with no Home, Skills, Privacy or Diagnostics items', async () => {
    stubAppShell()
    render(<App />)
    const nav = await screen.findByRole('navigation')
    const items = within(nav)
      .getAllByRole('button')
      .filter((b) => b.className.includes('nav-item'))
    // Defensive: strip any soft hyphens (U+00AD) before comparing. The nav labels no longer carry
    // them (removed in bad4eaf); this .replace is a harmless no-op guard kept so a future
    // hyphenation-polish change can't silently break the IA assertion.
    // Icons are now aria-hidden line SVGs (no text content), so only the label remains.
    expect(items.map((b) => b.textContent?.replace(/­/g, ''))).toEqual([
      'Chat',
      'Documents',
      'Translate',
      'Images',
      'AI Model',
      'Performance',
      'Settings'
    ])
    expect(within(nav).queryByText(/privacy/i)).not.toBeInTheDocument()
    expect(within(nav).queryByText(/diagnostics/i)).not.toBeInTheDocument()
    expect(within(nav).queryByText(/skills/i)).not.toBeInTheDocument()
    // The three groups: work, machine, utility (the two lower lists carry the divider classes).
    const lists = nav.querySelectorAll('ul.nav-list')
    expect(lists).toHaveLength(3)
    expect(lists[1].className).toContain('nav-group')
    expect(lists[2].className).toContain('nav-bottom')
  })

  it('the brand mark is the Home control: lit on Home, unlit elsewhere, and it navigates home', async () => {
    stubAppShell()
    render(<App />)
    const nav = await screen.findByRole('navigation')
    const mark = within(nav).getByRole('button', { name: /HilbertRaum — Home/ })
    // The app opens on Home: the mark carries the current-page state and the lit fill.
    expect(mark).toHaveAttribute('aria-current', 'page')
    expect(mark.className).toContain('active')
    await userEvent.click(within(nav).getByRole('button', { name: 'Chat' }))
    await waitFor(() => expect(mark).not.toHaveAttribute('aria-current'))
    expect(mark.className).not.toContain('active')
    await userEvent.click(mark)
    await waitFor(() => expect(mark).toHaveAttribute('aria-current', 'page'))
  })

  it('renders exactly ONE app-wide privacy indicator, at the foot of the nav rail', async () => {
    // §12.1 #2: the single ambient signal moved from the chat-header to the rail foot, so
    // it shows on every screen with no per-screen duplication. The offline policy → the
    // short rail label "Offline".
    stubAppShell()
    render(<App />)
    const nav = await screen.findByRole('navigation')
    // Exactly one, and it lives inside the nav rail.
    expect(screen.getAllByRole('button', { name: 'Offline' })).toHaveLength(1)
    expect(within(nav).getByRole('button', { name: 'Offline' })).toBeInTheDocument()
  })

  it('shows the honest "Downloads on" label when the effective state allows downloads', async () => {
    // The indicator reflects PolicyStatus.offlineMode (the EFFECTIVE state): downloads
    // allowed → open padlock + "Downloads on". (A policy that forces downloads off keeps
    // offlineMode=true, so the stubAppShell offline case above reads "Offline" honestly.)
    stubAppShell({
      getPolicy: vi.fn(async () => makePolicyStatus({ policyFilePresent: false, driveFilePresent: false, offlineMode: false })),
      getAppStatus: vi.fn(async () =>
        appStatus({ appName: 'x', appVersion: '0', offlineMode: false, networkAllowed: true, machineRamGb: 16 })
      )
    })
    render(<App />)
    const nav = await screen.findByRole('navigation')
    await waitFor(() =>
      expect(within(nav).getByRole('button', { name: 'Downloads on' })).toBeInTheDocument()
    )
    expect(within(nav).queryByRole('button', { name: 'Offline' })).not.toBeInTheDocument()
  })

  it('states the local API on the rail, and self-corrects when it is switched off', async () => {
    // D1 — the indicator never pretends. Neither event that changes this state is visible
    // to a navigation-scoped read (the post-unlock start is fire-and-forget; the toggle
    // happens while the user stays on Settings), so App re-reads on focus + a slow interval.
    let running = true
    stubAppShell({
      getAppStatus: vi.fn(async () =>
        appStatus({
          machineRamGb: 16,
          localApi: {
            running,
            port: 4980,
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
    render(<App />)
    const nav = await screen.findByRole('navigation')
    await waitFor(() =>
      expect(within(nav).getByRole('button', { name: 'Offline · API on' })).toBeInTheDocument()
    )

    running = false
    window.dispatchEvent(new Event('focus'))
    await waitFor(() =>
      expect(within(nav).getByRole('button', { name: 'Offline' })).toBeInTheDocument()
    )
  })

  it('routes the rail-foot privacy indicator to Settings → Privacy & data', async () => {
    // Clicking the ambient indicator (guidelines §7) still opens Settings → Privacy & data
    // (the settings:privacy route is unchanged).
    const user = userEvent.setup()
    stubAppShell()
    render(<App />)
    const nav = await screen.findByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: 'Offline' }))

    // The Settings screen opens with the Privacy & data tab selected…
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Privacy & data' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    // …showing the absorbed Privacy content (the spec §18.1 offline statement).
    expect(await screen.findByText('● Offline Mode: ON')).toBeInTheDocument()
  })

  it('opens the AI Model screen from the nav', async () => {
    const user = userEvent.setup()
    stubAppShell()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /AI Model/ }))
    expect(await screen.findByRole('heading', { name: 'AI Model' })).toBeInTheDocument()
  })

  it('the rail brand lockup is a real Home button, not a dead click (issue #47)', async () => {
    // The logo heads a column of clickable siblings, so it follows the universal
    // "logo = go Home" convention: a button with an accessible name, aria-current
    // when Home is the current screen, and the same navigate() path as the Home item.
    const user = userEvent.setup()
    stubAppShell()
    render(<App />)
    const nav = await screen.findByRole('navigation')
    const brand = within(nav).getByRole('button', { name: 'HilbertRaum — Home' })
    // Home is the default screen → the logo is semantically current…
    expect(brand).toHaveAttribute('aria-current', 'page')
    // …but it is NOT one of the 8 labelled rail items (the IA count above stays authoritative).
    expect(brand.className).not.toContain('nav-item')

    await user.click(within(nav).getByRole('button', { name: /AI Model/ }))
    expect(await screen.findByRole('heading', { name: 'AI Model' })).toBeInTheDocument()
    expect(brand).not.toHaveAttribute('aria-current')

    await user.click(brand)
    // stubAppShell has no active model → Home renders the "Almost set up." headline.
    expect(await screen.findByRole('heading', { name: 'Almost set up.' })).toBeInTheDocument()
    expect(brand).toHaveAttribute('aria-current', 'page')
  })
})

// App-update T7.9 part C (docs/app-updates.md §5.7 "The outcome notices' buttons", rulings Q13): Home's "Try again" on
// `UPD-FALLBACK` opens Settings → Updates and starts the import there, once; App hands the tab one request, taken once,
// and a request the tab never took does not wait for a later visit.
describe('App: Home’s “Try again” on UPD-FALLBACK opens Settings → Updates and starts the import there once', () => {
  const FALLBACK = updatesStatus({ drive: preparedDrive({ outcome: outcomeOf('UPD-FALLBACK') }) })

  it('the Updates tab opens and the import starts once; visiting the tab again starts nothing', async () => {
    const user = userEvent.setup()
    const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => new Promise<ImportFileAnswer>(() => {}))
    stubAppShell({ updatesStatus: vi.fn(async () => FALLBACK), updatesImportFile: importFile })
    render(<App />)
    const slot = await waitFor(() => {
      const found = document.querySelector('.update-notice-slot .banner')
      expect(found?.textContent).toContain('UPD-FALLBACK')
      return found as HTMLElement
    })
    await user.click(within(slot).getByRole('button', { name: t('en', 'updates.outcome.fallback.retry') }))
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Updates' })).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(importFile).toHaveBeenCalledTimes(1))
    // Another tab and back, then another screen and back: the request was taken, nothing starts again.
    await user.click(screen.getByRole('radio', { name: 'General' }))
    await user.click(screen.getByRole('radio', { name: 'Updates' }))
    await screen.findByRole('heading', { name: 'This version' })
    const nav = screen.getByRole('navigation')
    await user.click(within(nav).getByRole('button', { name: /AI Model/ }))
    await screen.findByRole('heading', { name: 'AI Model' })
    await user.click(within(nav).getByRole('button', { name: 'Settings' }))
    await user.click(await screen.findByRole('radio', { name: 'Updates' }))
    await screen.findByRole('heading', { name: 'This version' })
    await act(async () => {})
    expect(importFile).toHaveBeenCalledTimes(1)
  })

  // T7.9 part C fix round 1 (disposition U-2; lens A F4 and its PROBE-A T; lens B B-3 and T-8): a request the tab never
  // took does not wait for a later visit. The tab takes it once its first status read has answered; held back here, the
  // user leaves the tab first: for another Settings tab (`onTabChange` clears it), or for another screen (`navigate()`
  // does). The read answers meanwhile, and the Updates tab opened again later starts nothing.
  it.each(['another Settings tab', 'another screen'])(
    'a request the tab never took: %s before its first status read answers, then the Updates tab again: no import',
    async (away) => {
      const user = userEvent.setup()
      const importFile = vi.fn<PreloadApi['updatesImportFile']>(() => new Promise<ImportFileAnswer>(() => {}))
      let slow = false
      const waiting: Array<() => void> = []
      const reads = vi.fn(async () => {
        if (slow) await new Promise<void>((resolve) => waiting.push(resolve))
        return FALLBACK
      })
      stubAppShell({ updatesStatus: reads, updatesImportFile: importFile })
      render(<App />)
      const slot = await waitFor(() => {
        const found = document.querySelector('.update-notice-slot .banner')
        expect(found?.textContent).toContain('UPD-FALLBACK')
        return found as HTMLElement
      })
      slow = true
      await user.click(within(slot).getByRole('button', { name: t('en', 'updates.outcome.fallback.retry') }))
      expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: 'Updates' })).toHaveAttribute('aria-checked', 'true')
      // The Updates tab waits for its first read.
      await waitFor(() => expect(waiting).toHaveLength(1))
      const nav = screen.getByRole('navigation')
      if (away === 'another Settings tab') {
        await user.click(screen.getByRole('radio', { name: 'General' }))
      } else {
        await user.click(within(nav).getByRole('button', { name: /AI Model/ }))
        await screen.findByRole('heading', { name: 'AI Model' })
      }
      slow = false
      for (const go of waiting.splice(0)) go()
      await act(async () => {})
      if (away === 'another screen') await user.click(within(nav).getByRole('button', { name: 'Settings' }))
      await user.click(await screen.findByRole('radio', { name: 'Updates' }))
      await screen.findByRole('heading', { name: 'This version' })
      await act(async () => {})
      await act(async () => {})
      expect(importFile).not.toHaveBeenCalled()
    }
  )
})

describe('SettingsScreen — tabs (Phase 26)', () => {
  function stubSettings(): void {
    stubApi({
      getSettings: vi.fn(async () => DEFAULT_SETTINGS),
      getPolicy: vi.fn(async () => makePolicyStatus({ policyFilePresent: false, driveFilePresent: false })),
      getDriveStatus: vi.fn(async () => driveStatus()),
      getAppStatus: vi.fn(async () => appStatus()),
      getRuntimeStatus: vi.fn(async () => ({
        running: false,
        modelId: null,
        port: null,
        healthy: false,
        message: 'Stopped'
      })),
      getRuntimeInstall: vi.fn(async () => null),
      // #327: the Acceleration line reads its device from the snapshot, not settings.gpuProbe.
      getPerformance: vi.fn(async () => performanceSnapshot()),
      getLogTail: vi.fn(async () => []),
      // The Diagnostics tab reads the engine's versions and re-reads its card when an engine
      // verdict lands: the engine in place, no verdict.
      getEngineStatus: vi.fn(async () => ENGINE_INSTALLED),
      onEngineProblemsChanged: vi.fn(() => () => {}),
      // The Updates tab reads the update status (app-update T6.4b): calm, so it shows no notice.
      updatesStatus: vi.fn(async () => updatesStatus()),
      // T8.8a fix round 1, K1 (a recorded setup change): that read listens for main's `models:afterUpdateChanged`;
      // this stub never fires it.
      onAfterUpdateChanged: vi.fn(() => () => {})
    })
  }

  it('opens on General and switches between the five tabs', async () => {
    const user = userEvent.setup()
    stubSettings()
    render(<SettingsScreen />)

    // The five tabs in their order: Updates (app-update T6.4b) stands before the advanced one.
    expect(
      within(screen.getByRole('radiogroup', { name: 'Settings sections' }))
        .getAllByRole('radio')
        .map((radio) => radio.textContent)
    ).toEqual(['General', 'Privacy & data', 'Skills', 'Updates', 'Diagnostics (advanced)'])

    // General is the default: the Appearance card is there.
    expect(screen.getByRole('radio', { name: 'General' })).toHaveAttribute('aria-checked', 'true')
    expect(await screen.findByText('Appearance')).toBeInTheDocument()

    // Privacy & data absorbs the former Privacy screen.
    await user.click(screen.getByRole('radio', { name: 'Privacy & data' }))
    expect(await screen.findByText('Where your data lives')).toBeInTheDocument()
    expect(screen.queryByText('Appearance')).not.toBeInTheDocument()

    // Diagnostics (advanced) absorbs the former Diagnostics screen.
    await user.click(screen.getByRole('radio', { name: 'Diagnostics (advanced)' }))
    expect(await screen.findByText(/local-only diagnostics/i)).toBeInTheDocument()
    expect(screen.getByText('Hardware benchmark')).toBeInTheDocument()
    expect(screen.queryByText('Where your data lives')).not.toBeInTheDocument()

    // Updates (app-update T6.4b): this version and how updates arrive.
    await user.click(screen.getByRole('radio', { name: 'Updates' }))
    expect(await screen.findByRole('heading', { name: 'This version' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'How you get updates' })).toBeInTheDocument()
    expect(screen.queryByText('Hardware benchmark')).not.toBeInTheDocument()
  })

  it('honors the controlled tab from App routing', async () => {
    stubSettings()
    render(<SettingsScreen tab="diagnostics" />)
    expect(screen.getByRole('radio', { name: 'Diagnostics (advanced)' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(await screen.findByText(/local-only diagnostics/i)).toBeInTheDocument()
  })
})
