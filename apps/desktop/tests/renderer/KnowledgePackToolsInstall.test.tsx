// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest'
import { act, render, screen, cleanup, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PacksPanel } from '../../src/renderer/screens/documents/PacksPanel'
import { ModelsScreen } from '../../src/renderer/screens/ModelsScreen'
import { I18nProvider } from '../../src/renderer/i18n'
import { KnowledgePackToolsDialog, ToastProvider } from '../../src/renderer/components'
import { t as tr } from '../../src/shared/i18n'
import type { EngineDownloadJob, EngineOptionalFamily, EngineStatus, PolicyStatus } from '../../src/shared/types'
import { stubApi, assertNoUnexpectedApiCalls } from '../helpers/renderer'
import type { PreloadApi } from '../../src/preload'
import { stubModelsApi } from '../helpers/model-fixtures'
import { makePolicyStatus } from '../helpers/status'
import { hangBudgetMs } from '../helpers/hang-budget'
import { deferred } from '../helpers/deferred'

// The Knowledge-packs panel's install action for the optional kiwix-tools family (#339 P8-2):
// the consent dialog's facts, the download gate, and a done or a failed install job.

/** #339 P8-2: a `kiwix_tools` `EngineOptionalFamily` fixture — the pinned facts the consent
 *  dialog states. `sizeBytes: 18301924` is the exact figure the dialog's Size row must round
 *  to "18 MB" (18301924 / 1e6 ≈ 18.30, decimal like every disk size, #768). */
function engineOptionalFamily(over: Partial<EngineOptionalFamily> = {}): EngineOptionalFamily {
  return {
    family: 'kiwix_tools',
    version: '3.8.1',
    sizeBytes: 18301924,
    url: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_win-i686-3.8.1.zip',
    license: 'GPL-3.0-or-later',
    installed: false,
    ...over
  }
}

/** An `EngineStatus` naming `kiwix_tools` as missing-but-fetchable, everything else installed. */
function engineStatusWithMissingTools(over: Partial<EngineStatus> = {}): EngineStatus {
  return {
    installed: true,
    available: true,
    version: '1.0.0',
    backend: 'cpu',
    missingFamilies: [],
    missingOptionalFamilies: ['kiwix_tools'],
    optionalFamilies: [engineOptionalFamily()],
    ...over
  }
}

/** A `PolicyStatus` that allows downloads outright (the SAME shape ModelsScreen's own tests use). */
function allowedPolicy(): PolicyStatus {
  return makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: true })
}

afterEach(() => {
  cleanup()
  assertNoUnexpectedApiCalls()
})

/** The packs panel subscribes to pack changes at mount (#832); a row that emits supplies its own. `over` spreads last. */
function packToolsStubs(over: Partial<PreloadApi>): Partial<PreloadApi> {
  return { onKnowledgePacksChanged: vi.fn<PreloadApi['onKnowledgePacksChanged']>(() => () => {}), ...over }
}

/** The panel's Install button once the tools' details are read (disabled until then, #1105). */
async function readyInstallButton(): Promise<HTMLElement> {
  const button = await screen.findByRole('button', { name: 'Install the knowledge-pack tools…' })
  await waitFor(() => expect(button).toBeEnabled())
  return button
}

// Keep this order: the hook's job is module state (per file under pool: 'forks'); a failed job hides Install.
describe('PacksPanel — knowledge-pack tools install (#339 P8-2)', () => {
  // #339 P8-2 (the owner's ruling, 2026-09-06): the tools-missing notice's own install action —
  // the SAME consent dialog shape as a model download, stating facts from `EngineOptionalFamily`
  // (never from copy), confirming calls `downloadEngine({ families: ['kiwix_tools'] })`, and a
  // completed job toasts + refetches (`refresh()` directly, ahead of the `packs:changed` broadcast).
  it('#339 P8-2: the tools-missing notice offers an Install action; the consent dialog states the pinned facts and confirming installs, then a done job toasts and refetches', async () => {
    const user = userEvent.setup()
    let toolsInstalled = false
    const downloadEngine = vi.fn(
      async (): Promise<EngineDownloadJob> => ({
        jobId: 'k1',
        status: 'downloading',
        receivedBytes: 0,
        totalBytes: 100,
        unverified: false,
        binaryPath: null,
        error: null
      })
    )
    let pollCount = 0
    const getEngineJob = vi.fn(async (): Promise<EngineDownloadJob> => {
      pollCount++
      return pollCount === 1
        ? {
            jobId: 'k1',
            status: 'downloading',
            receivedBytes: 50,
            totalBytes: 100,
            unverified: false,
            binaryPath: null,
            error: null
          }
        : {
            jobId: 'k1',
            status: 'done',
            receivedBytes: 100,
            totalBytes: 100,
            unverified: false,
            binaryPath: '/drive/runtime/kiwix-tools/kiwix-manage',
            error: null
          }
    })
    stubApi(packToolsStubs({
      getKnowledgePackStatus: vi.fn(async () => ({ toolsInstalled, refreshing: false, revision: 0 })),
      listKnowledgePacks: vi.fn(async () => []),
      getEngineStatus: vi.fn(async () => engineStatusWithMissingTools()),
      getPolicy: vi.fn(async () => allowedPolicy()),
      downloadEngine,
      getEngineJob
    }))
    render(
      <I18nProvider>
        <ToastProvider>
          <PacksPanel />
        </ToastProvider>
      </I18nProvider>
    )
    expect(await screen.findByText(/kiwix-tools binaries are not installed/)).toBeInTheDocument()
    await user.click(await readyInstallButton())
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Install the knowledge-pack tools?')).toBeInTheDocument()

    // Size / License / From — every fact comes from the fixture's `EngineOptionalFamily`.
    expect(within(dialog).getByText('18 MB')).toBeInTheDocument()
    const licenseDt = within(dialog).getByText('License')
    expect(licenseDt.nextElementSibling?.textContent).toContain('GPL-3.0-or-later')
    const licenseLink = within(dialog).getByRole('link', { name: tr('en', 'models.confirm.readLicense') })
    expect(licenseLink).toHaveAttribute('href', 'https://www.gnu.org/licenses/gpl-3.0.html')
    expect(within(dialog).getByText('www.gnu.org')).toBeInTheDocument()
    const fromDt = within(dialog).getByText('From')
    expect(fromDt.nextElementSibling?.textContent).toContain('download.kiwix.org')

    const confirmBtn = within(dialog).getByRole('button', { name: 'Start download' })
    expect(confirmBtn).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox'))
    expect(confirmBtn).toBeEnabled()
    await user.click(confirmBtn)
    expect(downloadEngine).toHaveBeenCalledWith({ families: ['kiwix_tools'] })

    expect(
      await screen.findByText(tr('en', 'packs.tools.progress', { pct: 50 }), undefined, { timeout: hangBudgetMs(5_000) })
    ).toBeInTheDocument()
    toolsInstalled = true
    expect(
      await screen.findByText('Knowledge-pack tools installed', undefined, { timeout: hangBudgetMs(5_000) })
    ).toBeInTheDocument()
    // The refetch on `done`: the tools-missing notice goes without waiting for a packs:changed broadcast.
    await waitFor(() => expect(screen.queryByText(/kiwix-tools binaries are not installed/)).toBeNull())
  })

  // The two gate-off cases share the SAME copy ModelsScreen's own download gate uses
  // (`lib/downloadGate.ts`) — a policy denial and a Settings toggle off never diverge.
  it.each([
    [
      'the drive policy denies downloads',
      makePolicyStatus({ network: { allowModelDownloads: false }, allowNetworkSetting: true }),
      'models.downloads.blockedByPolicy'
    ],
    [
      'the Settings toggle is off',
      makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: false }),
      'models.downloads.enableInSettings'
    ]
  ] as const)(
    '#1105: the gate off (%s) disables Install, with the same reason text as ModelsScreen beside it',
    async (_label, policy, reasonKey) => {
      stubApi(packToolsStubs({
        getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
        listKnowledgePacks: async () => [],
        getEngineStatus: async () => engineStatusWithMissingTools(),
        getPolicy: async () => policy
      }))
      render(
        <I18nProvider>
          <PacksPanel />
        </I18nProvider>
      )
      const button = await screen.findByRole('button', { name: 'Install the knowledge-pack tools…' })
      expect(button).toBeDisabled() // before the policy is read too
      expect(await screen.findByText(tr('en', reasonKey))).toBeInTheDocument()
      // Not in the live region: nothing was pressed, and it would be read out at every opening (#1137).
      const card = screen.getByText(tr('en', 'packs.setup.title')).parentElement!
      expect(within(card).getByRole('status')).toBeEmptyDOMElement()
      expect(button).toBeDisabled()
      expect(button).toHaveAccessibleDescription(tr('en', reasonKey))
    }
  )

  // The dialog's own second guard: no button opens it while the gate is closed, so it is rendered alone.
  it('#339 P8-2: the dialog with the gate off disables the acknowledgement box and the confirm, and states the reason', async () => {
    render(
      <KnowledgePackToolsDialog
        open
        family={engineOptionalFamily()}
        downloadsEnabled={false}
        blockedReason={tr('en', 'models.downloads.blockedByPolicy')}
        onConfirm={() => {}}
        onCancel={() => {}}
        lang="en"
      />
    )
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('checkbox')).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Start download' })).toBeDisabled()
    expect(within(dialog).getByText(tr('en', 'models.downloads.blockedByPolicy'))).toBeInTheDocument()
  })

  it('#1137: when the tools’ details cannot be read, the error is announced beside Install, which reads them again and then opens the dialog; no policy is blamed (#1105)', async () => {
    const user = userEvent.setup()
    const reads = [deferred<EngineStatus>(), deferred<EngineStatus>(), deferred<EngineStatus>()]
    const getEngineStatus = vi.fn<PreloadApi['getEngineStatus']>()
    for (const read of reads) getEngineStatus.mockReturnValueOnce(read.promise)
    const refused = new Error("Error invoking remote method 'engine:status': Error: The drive did not answer.")
    stubApi(packToolsStubs({
      getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
      listKnowledgePacks: async () => [],
      getEngineStatus,
      getPolicy: async () => allowedPolicy()
    }))
    render(
      <I18nProvider>
        <PacksPanel />
      </I18nProvider>
    )
    // The live region stands, empty, before the error: a region inserted with its text is missed (#151 D-5).
    const card = (await screen.findByText(tr('en', 'packs.setup.title'))).parentElement!
    const region = within(card).getByRole('status')
    expect(region).toBeEmptyDOMElement()
    const install = screen.getByRole('button', { name: 'Install the knowledge-pack tools…' })
    expect(install).toBeDisabled()
    reads[0].reject(refused)
    expect(await within(region).findByText('The drive did not answer.')).toBeInTheDocument()
    expect(screen.queryByText(tr('en', 'models.downloads.blockedByPolicy'))).toBeNull()
    expect(screen.queryByText(tr('en', 'models.downloads.policyUnread'))).toBeNull() // the error says it already

    // The press reads again, a second one meanwhile does not. The line goes, so that the same error is announced
    // again, and the button stays enabled: disabling it would drop the keyboard focus.
    expect(install).toBeEnabled()
    await user.click(install)
    await user.click(install)
    expect(getEngineStatus).toHaveBeenCalledTimes(2)
    expect(region).toBeEmptyDOMElement()
    expect(install).toHaveFocus()
    expect(install).toBeEnabled()
    reads[1].reject(refused)
    expect(await within(region).findByText('The drive did not answer.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(install)
    reads[2].resolve(engineStatusWithMissingTools())
    expect(within(await screen.findByRole('dialog')).getByText('Install the knowledge-pack tools?')).toBeInTheDocument()
    expect(screen.queryByText('The drive did not answer.')).toBeNull()
  })

  it('#1137: a press that finds downloads blocked says the reason in the live region, once, with no dialog', async () => {
    const user = userEvent.setup()
    const reason = tr('en', 'models.downloads.enableInSettings')
    stubApi(packToolsStubs({
      getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
      listKnowledgePacks: async () => [],
      getEngineStatus: vi.fn(async () => engineStatusWithMissingTools())
        .mockRejectedValueOnce(new Error("Error invoking remote method 'engine:status': Error: The drive did not answer.")),
      getPolicy: async () => makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: false })
    }))
    render(<PacksPanel />)
    const card = (await screen.findByText(tr('en', 'packs.setup.title'))).parentElement!
    const region = within(card).getByRole('status')
    await within(region).findByText('The drive did not answer.')
    await user.click(screen.getByRole('button', { name: 'Install the knowledge-pack tools…' }))
    expect(await within(region).findByText(reason)).toBeInTheDocument()
    expect(within(card).getAllByText(reason)).toHaveLength(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  // Until the read answers, Install stands disabled as ever. The switch is off, so that a reason is there to leave out.
  it('#1137: without a build of the tools for this computer the card offers no Install, and no reason for a button that is not there', async () => {
    const status = deferred<EngineStatus>()
    stubApi(packToolsStubs({
      getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
      listKnowledgePacks: async () => [],
      getEngineStatus: () => status.promise,
      getPolicy: async () => makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: false })
    }))
    render(<PacksPanel />)
    expect(await screen.findByRole('button', { name: 'Install the knowledge-pack tools…' })).toBeDisabled()
    status.resolve(engineStatusWithMissingTools({ missingOptionalFamilies: [], optionalFamilies: [] }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Install the knowledge-pack tools…' })).toBeNull())
    expect(screen.queryByText(tr('en', 'models.downloads.enableInSettings'))).toBeNull()
    expect(screen.getByText(tr('en', 'packs.toolsMissing'))).toBeInTheDocument()
  })

  // A build there is, but nothing the dialog could state: the tools have just arrived, and the panel does not know it yet.
  it('#1105: Install stays, disabled, when the status says the tools are installed', async () => {
    const getEngineStatus = vi.fn(async () =>
      engineStatusWithMissingTools({ missingOptionalFamilies: [], optionalFamilies: [engineOptionalFamily({ installed: true })] })
    )
    stubApi(packToolsStubs({
      getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
      listKnowledgePacks: async () => [],
      getEngineStatus,
      getPolicy: async () => allowedPolicy()
    }))
    render(<PacksPanel />)
    await screen.findByText(tr('en', 'packs.setup.title'))
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalled())
    await act(async () => {}) // the answered read has landed
    expect(screen.getByRole('button', { name: 'Install the knowledge-pack tools…' })).toBeDisabled()
  })

  // #894: the dialog's link is a fixed GNU URL offered only for the licence it knows; any other licence name
  // states the name and links nowhere (the gate that stays in the dialog when the https parse is shared).
  it('#894: a licence the dialog does not know is stated as text with no link', async () => {
    const user = userEvent.setup()
    stubApi(packToolsStubs({
      getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
      listKnowledgePacks: async () => [],
      getEngineStatus: async () =>
        engineStatusWithMissingTools({ optionalFamilies: [engineOptionalFamily({ license: 'MIT' })] }),
      getPolicy: async () => allowedPolicy()
    }))
    render(
      <I18nProvider>
        <PacksPanel />
      </I18nProvider>
    )
    await user.click(await readyInstallButton())
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('License').nextElementSibling?.textContent).toBe('MIT')
    expect(within(dialog).queryByRole('link')).toBeNull()
  })

  it('#339 P8-2: a failed install shows the error and Try again, which is disabled with the reason on both screens once the switch is off (#1105)', async () => {
    const user = userEvent.setup()
    const downloadEngine = vi.fn(
      async (): Promise<EngineDownloadJob> => ({
        jobId: 'kf',
        status: 'downloading',
        receivedBytes: 0,
        totalBytes: 100,
        unverified: false,
        binaryPath: null,
        error: null
      })
    )
    const getEngineJob = vi.fn(
      async (): Promise<EngineDownloadJob> => ({
        jobId: 'kf',
        status: 'failed',
        receivedBytes: 0,
        totalBytes: 100,
        unverified: false,
        binaryPath: null,
        error: 'kiwix-tools archive checksum mismatch'
      })
    )
    stubApi(packToolsStubs({
      getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
      listKnowledgePacks: async () => [],
      getEngineStatus: async () => engineStatusWithMissingTools(),
      getPolicy: async () => allowedPolicy(),
      downloadEngine,
      getEngineJob
    }))
    render(
      <I18nProvider>
        <PacksPanel />
      </I18nProvider>
    )
    await user.click(await readyInstallButton())
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Start download' }))
    expect(
      await screen.findByText('Installing the knowledge-pack tools failed.', undefined, { timeout: hangBudgetMs(5_000) })
    ).toBeInTheDocument()
    expect(screen.getByText('kiwix-tools archive checksum mismatch')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()

    // The internet switch goes off in Settings; both screens still remember the failed job.
    const switchOff = makePolicyStatus({ network: { allowModelDownloads: true }, allowNetworkSetting: false })
    const reason = tr('en', 'models.downloads.enableInSettings')
    cleanup()
    stubApi(packToolsStubs({
      getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
      listKnowledgePacks: async () => [],
      getEngineStatus: async () => engineStatusWithMissingTools(),
      getPolicy: async () => switchOff
    }))
    render(<PacksPanel />)
    expect(await screen.findByText(reason)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled()

    cleanup()
    stubModelsApi({ getEngineStatus: async () => engineStatusWithMissingTools(), getPolicy: async () => switchOff })
    render(<ModelsScreen />)
    // Scoped to the row: other downloads on the screen state the same reason.
    const row = (await screen.findByText('Knowledge-pack tools: not installed')).parentElement!
    expect(await within(row).findByText(reason)).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Try again' })).toBeDisabled()
  })

  // Runs after the failed install above, whose remembered job offers Try again (Install when this test runs alone).
  it('#1137: a refused Cancel is said on both screens while the install runs on, and goes once the job has ended (#1105)', async () => {
    const user = userEvent.setup()
    const toolsJob = (over: Partial<EngineDownloadJob> = {}): EngineDownloadJob => ({
      jobId: 'kc',
      status: 'downloading',
      receivedBytes: 50,
      totalBytes: 100,
      unverified: false,
      binaryPath: null,
      error: null,
      ...over
    })
    let ended = false
    const cancelEngineDownload = vi.fn(async (): Promise<EngineDownloadJob> => {
      throw new Error("Error invoking remote method 'engine:cancel': Error: The download could not be stopped.")
    })
    const engineStubs: Partial<PreloadApi> = {
      getEngineStatus: async () => engineStatusWithMissingTools(),
      getPolicy: async () => allowedPolicy(),
      downloadEngine: async () => toolsJob(),
      getEngineJob: async () => (ended ? toolsJob({ status: 'failed', error: 'The connection was lost.' }) : toolsJob()),
      cancelEngineDownload
    }
    // The refusal comes into the live region that already stands, and the install it could not stop still shows.
    const cancelIsRefused = async (surface: HTMLElement): Promise<void> => {
      const region = within(surface).getByRole('status')
      expect(region).toBeEmptyDOMElement()
      await user.click(within(surface).getByRole('button', { name: tr('en', 'models.download.cancel') }))
      expect(await within(region).findByText('The download could not be stopped.')).toBeInTheDocument()
      expect(within(surface).getByRole('button', { name: tr('en', 'models.download.cancel') })).toBeInTheDocument()
    }
    stubApi(packToolsStubs({
      getKnowledgePackStatus: async () => ({ toolsInstalled: false, refreshing: false, revision: 0 }),
      listKnowledgePacks: async () => [],
      ...engineStubs
    }))
    render(<PacksPanel />)
    const install = await screen.findByRole('button', { name: /^(Install the knowledge-pack tools…|Try again)$/ })
    await waitFor(() => expect(install).toBeEnabled())
    await user.click(install)
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Start download' }))
    await screen.findByRole('button', { name: tr('en', 'models.download.cancel') })
    await cancelIsRefused(screen.getByText(tr('en', 'packs.setup.title')).parentElement!)

    cleanup()
    stubModelsApi(engineStubs)
    render(<ModelsScreen />)
    await cancelIsRefused((await screen.findByText('Knowledge-pack tools: not installed')).parentElement!)

    expect(cancelEngineDownload.mock.calls).toEqual([['kc'], ['kc']])
    ended = true // the refused job goes on, and fails by itself
    expect(
      await screen.findByText('The connection was lost.', undefined, { timeout: hangBudgetMs(5_000) })
    ).toBeInTheDocument()
    expect(screen.queryByText('The download could not be stopped.')).toBeNull()
  })
})
