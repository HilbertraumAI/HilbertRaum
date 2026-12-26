// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettingsScreen } from '../../src/renderer/screens/SettingsScreen'
import { ToastProvider } from '../../src/renderer/components'
import { DEFAULT_SETTINGS, type AuditEvent, type RuntimeStatus } from '../../src/shared/types'
import { t, UI_LANGUAGE_CODES } from '../../src/shared/i18n'
import { renderInLanguage } from '../helpers/render-language'
import { stubApi, assertNoUnexpectedApiCalls } from '../helpers/renderer'
import { diagnosticsEngineStubs } from '../helpers/settings-diagnostics'
import { appStatus, driveStatus, performanceSnapshot } from '../helpers/status'

// Phase 19: the "Activity" panel over the audit log — on-demand load, the client-side
// type filter, the load-more cursor, and the export action. Friendly §11.4 copy; the
// panel itself states the local-only guarantee. Since Phase 26 it lives on
// Settings → "Diagnostics (advanced)".

const runtimeStatus: RuntimeStatus = {
  running: false,
  modelId: null,
  port: null,
  healthy: false,
  message: 'Stopped'
}

function event(n: number, type: AuditEvent['type'], message: string): AuditEvent {
  return {
    id: `ev-${n}`,
    type,
    message,
    metadata: null,
    createdAt: new Date(Date.UTC(2026, 5, 10, 12, 0, 0, n)).toISOString()
  }
}

function stubDiagnostics(overrides: Record<string, ReturnType<typeof vi.fn>>): void {
  stubApi(diagnosticsEngineStubs({
    getAppStatus: vi.fn(async () => appStatus()),
    getDriveStatus: vi.fn(async () => driveStatus()),
    getRuntimeStatus: vi.fn(async () => runtimeStatus),
    getRuntimeInstall: vi.fn(async () => null),
    getSettings: vi.fn(async () => DEFAULT_SETTINGS),
    // #327: the Acceleration line reads its device from the snapshot, not settings.gpuProbe.
    getPerformance: vi.fn(async () => performanceSnapshot()),
    ...overrides
  }))
}

afterEach(() => {
  cleanup()
  assertNoUnexpectedApiCalls()
})

describe('Settings → Diagnostics (advanced) — Activity panel (Phase 19)', () => {
  it('loads activity on demand and filters by type', async () => {
    // S1 (full-audit-2026-06-30): the document_imported message is a fixed string —
    // the filename/title is CONTENT and is no longer interpolated into the message.
    const events = [
      event(2, 'document_imported', 'Document imported'),
      event(1, 'model_selected', 'Model selected: qwen3-4b')
    ]
    const getAuditEvents = vi.fn(async () => events)
    stubDiagnostics({ getAuditEvents })
    const { container } = render(<SettingsScreen tab="diagnostics" />)

    // Friendly local-only copy is always visible on the card.
    expect(screen.getByText(/never contains chat text or document contents/i)).toBeInTheDocument()
    expect(getAuditEvents).not.toHaveBeenCalled() // on demand, not on mount

    // Scope to the rendered ENTRY LIST: the fixed "Document imported" message (S1) now equals
    // both its humanized type label AND the type-filter dropdown <option>, so a whole-screen
    // text match is ambiguous — assert over the activity-list text instead.
    const activityText = (): string =>
      container.querySelector('.activity-list')?.textContent ?? ''
    await userEvent.click(screen.getByRole('button', { name: /show activity/i }))
    await waitFor(() => expect(activityText()).toMatch(/Document imported/))
    expect(activityText()).toMatch(/Model selected: qwen3-4b/)
    expect(getAuditEvents).toHaveBeenCalledWith(50)

    // The type filter narrows the list client-side.
    await userEvent.selectOptions(screen.getByRole('combobox'), 'model_selected')
    expect(activityText()).not.toMatch(/Document imported/)
    expect(activityText()).toMatch(/Model selected: qwen3-4b/)
  })

  it('shows a friendly empty state when nothing is recorded yet', async () => {
    stubDiagnostics({ getAuditEvents: vi.fn(async () => []) })
    render(<SettingsScreen tab="diagnostics" />)
    await userEvent.click(screen.getByRole('button', { name: /show activity/i }))
    expect(await screen.findByText(/Nothing recorded yet/i)).toBeInTheDocument()
  })

  it('loads earlier activity using the oldest loaded event as the cursor', async () => {
    // A full page (50) signals more may be available.
    const fullPage = Array.from({ length: 50 }, (_, i) =>
      event(100 - i, 'model_selected', `event ${100 - i}`)
    )
    const olderPage = [event(1, 'model_selected', 'the very first event')]
    const getAuditEvents = vi
      .fn()
      .mockResolvedValueOnce(fullPage)
      .mockResolvedValueOnce(olderPage)
    stubDiagnostics({ getAuditEvents })
    render(<SettingsScreen tab="diagnostics" />)

    await userEvent.click(screen.getByRole('button', { name: /show activity/i }))
    const more = await screen.findByRole('button', { name: /show earlier activity/i })
    await userEvent.click(more)

    await waitFor(() => expect(getAuditEvents).toHaveBeenCalledTimes(2))
    expect(getAuditEvents).toHaveBeenLastCalledWith(50, 'ev-51') // the oldest loaded id
    expect(await screen.findByText(/the very first event/)).toBeInTheDocument()
  })

  it('exports the log and confirms where it was saved (Phase 24: as a toast)', async () => {
    const exportAuditLog = vi.fn(async () => 'D:\\exports\\activity-log.json')
    stubDiagnostics({
      getAuditEvents: vi.fn(async () => [event(1, 'workspace_unlocked', 'Workspace unlocked')]),
      exportAuditLog
    })
    // The toast host lives in App.tsx; tests supply it via the provider.
    render(
      <ToastProvider>
        <SettingsScreen tab="diagnostics" />
      </ToastProvider>
    )

    await userEvent.click(screen.getByRole('button', { name: /show activity/i }))
    await userEvent.click(await screen.findByRole('button', { name: /export to file/i }))
    expect(exportAuditLog).toHaveBeenCalled()
    expect(
      await screen.findByText(/Activity log saved to D:\\exports\\activity-log\.json/)
    ).toBeInTheDocument()
  })

  // App-update T6.10b (W-18; docs/app-updates.md §8.6; copy deck §3.8): an import that prepared an update while the
  // workspace admitted work leaves an `update_staged` entry. The list and its type filter name it by its label in the
  // interface language ("Update prepared"), never by the raw type text, which is what an entry without a label shows.
  it.each(['en', 'de'] as const)('in %s: an update_staged entry and its filter option show their label', async (lang) => {
    stubDiagnostics({
      getAuditEvents: vi.fn(async () => [event(1, 'update_staged', 'An update was prepared on the drive')])
    })
    try {
      const { container } = renderInLanguage(<SettingsScreen tab="diagnostics" />, lang)
      await userEvent.click(await screen.findByRole('button', { name: t(lang, 'diag.activity.show') }))
      const label = t(lang, 'diag.audit.update_staged')
      await waitFor(() => expect(container.querySelector('.activity-list strong')?.textContent).toBe(label))
      expect(screen.getByRole('option', { name: label })).toHaveValue('update_staged')
      expect(container.querySelector('.activity-list')?.textContent).not.toContain('update_staged')
    } finally {
      window.localStorage.clear() // renderInLanguage's mirror outlives the row
    }
  })

  // App-update T7.5a part A2 (docs/app-updates.md §8.6 `update_applied`; T7.14's approved deck): the start that newly
  // confirmed an update leaves an `update_applied` entry, named by its label as `update_staged` is, never by its type.
  it.each(['en', 'de'] as const)('in %s: an update_applied entry and its filter option show their label', async (lang) => {
    stubDiagnostics({
      getAuditEvents: vi.fn(async () => [event(1, 'update_applied', 'An update was installed on the drive')])
    })
    try {
      const { container } = renderInLanguage(<SettingsScreen tab="diagnostics" />, lang)
      await userEvent.click(await screen.findByRole('button', { name: t(lang, 'diag.activity.show') }))
      const label = t(lang, 'diag.audit.update_applied')
      await waitFor(() => expect(container.querySelector('.activity-list strong')?.textContent).toBe(label))
      expect(screen.getByRole('option', { name: label })).toHaveValue('update_applied')
      expect(container.querySelector('.activity-list')?.textContent).not.toContain('update_applied')
    } finally {
      window.localStorage.clear() // renderInLanguage's mirror outlives the row
    }
  })

  it('the update_applied label is the deck\u{2019}s English and German text', () => {
    expect(t('en', 'diag.audit.update_applied')).toBe('Update installed')
    expect(t('de', 'diag.audit.update_applied')).toBe('Update installiert')
  })

  // App-update T7.9 part A (docs/app-updates.md §8.6 `update_rolled_back`; T7.14's approved deck): a closed fallback or
  // blocked notice leaves an `update_rolled_back` entry, named by its label as `update_applied` is, never by its type.
  it.each(['en', 'de'] as const)('in %s: an update_rolled_back entry and its filter option show their label', async (lang) => {
    stubDiagnostics({
      getAuditEvents: vi.fn(async () => [event(1, 'update_rolled_back', 'An update did not start, and the previous version was used again')])
    })
    try {
      const { container } = renderInLanguage(<SettingsScreen tab="diagnostics" />, lang)
      await userEvent.click(await screen.findByRole('button', { name: t(lang, 'diag.activity.show') }))
      const label = t(lang, 'diag.audit.update_rolled_back')
      await waitFor(() => expect(container.querySelector('.activity-list strong')?.textContent).toBe(label))
      expect(screen.getByRole('option', { name: label })).toHaveValue('update_rolled_back')
      expect(container.querySelector('.activity-list')?.textContent).not.toContain('update_rolled_back')
    } finally {
      window.localStorage.clear() // renderInLanguage's mirror outlives the row
    }
  })

  // App-update T8.5b (docs/app-updates.md §6.5 "The audit events", §8.6; T8.C's deck): the file way's start leaves an
  // `engine_install_file_started` entry, named by its label (the deck's English and German text), never by its type.
  it.each([
    ['en', 'Engine install from a file started'],
    ['de', 'Installation der Engine aus einer Datei gestartet']
  ] as const)('in %s: an engine_install_file_started entry and its filter option show their label', async (lang, deck) => {
    stubDiagnostics({
      getAuditEvents: vi.fn(async () => [event(1, 'engine_install_file_started', 'Engine install from a file started: llama_cpp')])
    })
    try {
      const { container } = renderInLanguage(<SettingsScreen tab="diagnostics" />, lang)
      await userEvent.click(await screen.findByRole('button', { name: t(lang, 'diag.activity.show') }))
      const label = t(lang, 'diag.audit.engine_install_file_started')
      expect(label).toBe(deck)
      await waitFor(() => expect(container.querySelector('.activity-list strong')?.textContent).toBe(label))
      expect(screen.getByRole('option', { name: label })).toHaveValue('engine_install_file_started')
      expect(container.querySelector('.activity-list')?.textContent).not.toContain('engine_install_file_started')
    } finally {
      window.localStorage.clear() // renderInLanguage's mirror outlives the row
    }
  })

  // English and German are the deck's exact text; the other eight hold a text of their own (the English placeholder
  // until a translation comes: CF-68, T7.9 rulings Q17), so only their frame is pinned.
  it('the update_rolled_back label is the deck\u{2019}s English and German text, and a text in every other language', () => {
    expect(t('en', 'diag.audit.update_rolled_back')).toBe('Previous version restored')
    expect(t('de', 'diag.audit.update_rolled_back')).toBe('Vorherige Version wiederhergestellt')
    for (const lang of UI_LANGUAGE_CODES.filter((code) => code !== 'en' && code !== 'de')) {
      const text = t(lang, 'diag.audit.update_rolled_back')
      expect(text.trim().length, lang).toBeGreaterThan(0)
      expect(text, lang).not.toBe('diag.audit.update_rolled_back')
    }
  })
})
