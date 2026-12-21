import { vi } from 'vitest'
import type { PreloadApi } from '../../src/preload'
import { DEFAULT_SETTINGS, type WorkspaceStateInfo } from '../../src/shared/types'
import type { UpdatesStatus } from '../../src/shared/updates/import-types'
import { STOPPED_RUNTIME, appStatus, makePolicyStatus, preflightResult, updatesStatus } from './status'

// Bridge stubs for the suites that render Home or the whole App, calm by default. Imports no renderer
// module, so a suite that mocks a screen, or proves one loads lazily, can use it. Home's and Models'
// own reads carry no tolerance for a missing channel, because the preload ships inside the app:
// `stubApi` answers an unmocked channel with `undefined`, so the `.then` after it throws.

/** The dev workspace a plain App render unlocks into. */
export const UNLOCKED_DEV_WORKSPACE: WorkspaceStateInfo = {
  state: 'unlocked',
  mode: 'plaintext_dev',
  plaintextAllowed: true,
  encryptionRequired: false
}

/** An encrypted workspace behind the lock gate (no row mutates it; spread it to add a `lockNotice`). */
export const LOCKED_ENCRYPTED_WORKSPACE: WorkspaceStateInfo = {
  state: 'locked',
  mode: 'encrypted',
  plaintextAllowed: false,
  encryptionRequired: true
}

/** The same encrypted workspace, unlocked. */
export const UNLOCKED_ENCRYPTED_WORKSPACE: WorkspaceStateInfo = { ...LOCKED_ENCRYPTED_WORKSPACE, state: 'unlocked' }

/** What Home reads at mount: no documents, no packs, a healthy drive, nothing moved, no model running, no update notice. */
export function homeReadStubs(): Partial<PreloadApi> {
  return {
    getAppStatus: vi.fn(async () => appStatus()),
    getRuntimeStatus: vi.fn(async () => STOPPED_RUNTIME),
    listDocuments: vi.fn(async () => []),
    listKnowledgePacks: vi.fn(async () => []),
    runPreflight: vi.fn(async () => preflightResult()),
    getMovedDriveNotice: vi.fn(async () => null),
    updatesStatus: vi.fn(async () => updatesStatus()),
    // App-update T7.9 part C (record §5.7 "When a shown notice is logged"): Home's slot reports a notice it shows.
    updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
    // App-update T8.10: the "After the update" card below the slot reads its facts and listens for their change; calm.
    afterUpdate: vi.fn(async () => null),
    onAfterUpdateChanged: vi.fn(() => () => {}),
    // App-update T8.5a: while its facts stand, the card reads the engine status for its part (2), the engine offer;
    // calm: every engine in place, no offer (no `afterUpdate`).
    getEngineStatus: vi.fn(async () => ({ installed: true, available: true, version: null, backend: null, missingFamilies: [] })),
    onPerformanceChanged: vi.fn(() => () => {}),
    onEngineProblemsChanged: vi.fn(() => () => {})
  }
}

/**
 * What the lock gate reads at mount (app-update T6.5; blast-radius B4, rulings Q5): the update status, never answered,
 * so a gate row about something else meets no update line and no render after its last assertion (an answer landing
 * after a synchronous row is a state update outside `act`). The start-failure card reads it for the cause `other` only.
 * The rows about the import stub a status of their own.
 */
export function gateReadStubs(): Partial<PreloadApi> {
  // App-update T7.9 part B (#960's rule): the gate reports a notice it shows (`updates:notice`); the default takes it.
  // T8.8a fix round 1, K1: the gate's status read listens for `models:afterUpdateChanged` too.
  return {
    updatesStatus: vi.fn(() => new Promise<UpdatesStatus>(() => {})),
    updatesNotice: vi.fn<PreloadApi['updatesNotice']>(async () => ({ kind: 'noted' })),
    onAfterUpdateChanged: vi.fn(() => () => {})
  }
}

/** The App shell's boot reads plus Home's, for `stubApi`: an unlocked dev workspace, offline, default settings. */
export function appShellStubs(over: Partial<PreloadApi> = {}): Partial<PreloadApi> {
  return {
    ...homeReadStubs(),
    getWorkspaceState: vi.fn(async () => UNLOCKED_DEV_WORKSPACE),
    getPolicy: vi.fn(async () => makePolicyStatus({ policyFilePresent: false, driveFilePresent: false })),
    getSettings: vi.fn(async () => DEFAULT_SETTINGS),
    onRuntimeNotice: vi.fn(() => () => {}),
    // App's gate effect marks `gate_visible` on every mount (perf trace); a row that asserts the mark supplies its own spy.
    perfMark: vi.fn(),
    ...over
  }
}
