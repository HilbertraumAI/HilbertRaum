import type {
  AppStatus,
  DriveStatus,
  LocalApiStatus,
  ModelsPolicy,
  NetworkPolicy,
  PerformanceSnapshot,
  PolicyStatus,
  PreflightResult,
  PrivacyPolicy,
  RuntimeStatus,
  WorkspacePolicy
} from '../../src/shared/types'
import type { UpdatesDriveStatus, UpdatesStatus } from '../../src/shared/updates/import-types'

// T-2 (frontend audit 2026-08-09, #147): shared TYPED fixtures for the status shapes the
// renderer suites used to stub as partial `{} as never` bags — a field rename now reddens
// typecheck here once instead of drifting silently in a dozen files. Override per test.

/** A complete AppStatus with calm defaults; override the fields a test cares about. */
export function appStatus(over: Partial<AppStatus> = {}): AppStatus {
  return {
    appName: 'HilbertRaum',
    appVersion: '0.0.0-test',
    offlineMode: true,
    networkAllowed: false,
    activeModelId: null,
    hardwareProfile: 'UNKNOWN',
    workspaceMode: 'plaintext_dev',
    workspaceReady: true,
    machineRamGb: 32,
    dictationAvailable: false,
    ocrAvailable: false,
    translationAvailable: false,
    ...over
  } as AppStatus
}

/**
 * A running, healthy chat runtime on model `m1`: the `runningStatus` / `status(over)` literal the
 * renderer suites each declared (chat-ui campaign: 35 suites carry a local RuntimeStatus literal or
 * factory, most of them this exact shape), plus `warmedUp: true`: the runtime has already answered
 * once, so the #39 warm-up hint never shows. The other optional fields stay ABSENT (`backend`,
 * `supportsThinkingMode`, `starting`, …). A row about a runtime that cannot report warm-up state
 * passes `{ warmedUp: undefined }` and says so; a first-generation row passes `{ warmedUp: false }`.
 * A stopped or starting runtime is `runtimeStatus({ running: false, modelId: null, … })`.
 */
export function runtimeStatus(over: Partial<RuntimeStatus> = {}): RuntimeStatus {
  return { running: true, modelId: 'm1', port: 1234, healthy: true, message: 'ok', warmedUp: true, ...over }
}

/**
 * A running local API endpoint (`AppStatus.localApi`) on the default port 4980 with the key required, which has served
 * and refused nothing, is idle and was never pre-empted. A status literal only: nothing binds the port. Override per
 * test; a row that forwards the status and wants the counters to show passes non-zero `requestsServed` /
 * `rejectedCount`.
 */
export function localApiStatus(over: Partial<LocalApiStatus> = {}): LocalApiStatus {
  return {
    running: true,
    port: 4980,
    tokenRequired: true,
    requestsServed: 0,
    rejectedCount: 0,
    lastError: null,
    externalActive: false,
    lastPreemptedAt: null,
    ...over
  }
}

/** A healthy drive's launch preflight; override per test (`problems`, `slowDriveWarning`). */
export function preflightResult(over: Partial<PreflightResult> = {}): PreflightResult {
  return { rootPath: 'X:/drive', writable: true, freeBytes: null, slowDriveWarning: null, problems: [], ...over }
}

/** Nothing is running and nothing is starting; `warmedUp` stays absent. */
export const STOPPED_RUNTIME: RuntimeStatus = {
  running: false,
  modelId: null,
  startingModelId: null,
  port: null,
  healthy: false,
  message: 'Stopped'
}

/** A complete DriveStatus for a plain dev checkout; override per test. */
export function driveStatus(over: Partial<DriveStatus> = {}): DriveStatus {
  return {
    rootPath: 'X:/drive',
    workspacePath: 'X:/drive/workspace',
    modelsPath: 'X:/drive/models',
    logsPath: 'X:/drive/logs',
    isPreparedDrive: false,
    writable: true,
    freeBytes: 10_000_000_000,
    imagesBytes: 0,
    driveAppVersion: null,
    platform: 'win32',
    arch: 'x64',
    ...over
  } as DriveStatus
}

/**
 * A complete `PerformanceSnapshot` for a machine that has never been checked — nothing
 * measured, nothing observed, no eligible graphics device. Sibling of the two above.
 *
 * Its reason to exist outside the Performance screen's own richer builder: since #327 the
 * Diagnostics "Acceleration" line reads its device from `currentGpu` here, not from
 * `settings.gpuProbe`, so every suite that renders the Diagnostics tab needs a typed
 * `performance:get` reply. Override `currentGpu` to name a card.
 */
export function performanceSnapshot(over: Partial<PerformanceSnapshot> = {}): PerformanceSnapshot {
  return {
    current: null,
    recommendation: null,
    currentMachine: true,
    otherMachines: [],
    currentGpu: null,
    graphicsDevice: null,
    running: false,
    placement: {
      memoryClass: 'cpu',
      ramMb: null,
      vramMb: null,
      model: null,
      recommendedContextTokens: null,
      observed: null,
      observedMismatch: null,
      verdict: {
        kind: 'unknown',
        needMb: null,
        estimated: true,
        budgetMb: null,
        freeAtStartMb: null,
        workingMb: null,
        spillMb: null,
        gpuLayers: null,
        totalLayers: null
      },
      models: [],
      totals: { ramAllMb: null, bothOnCard: false, chatAndTranslationOnCard: false }
    },
    observed: { lastAnswer: null, lastModelLoad: null, lastChecksum: null },
    ...over
  }
}

/**
 * A complete `PolicyStatus` with the derived network flags computed the way
 * `resolveNetwork`/`buildPolicyStatus` compute them — so a fixture can state the two
 * facts that matter (what the policy allows, what the user toggled) instead of hand-
 * spelling four flags that can silently contradict each other. Sibling of `appStatus`
 * and `driveStatus` above; the `makePolicyStatus` name is the one the P2 review item
 * used. Override any derived flag explicitly to test an impossible/legacy combination.
 */
export function makePolicyStatus(over: PolicyStatusOverrides = {}): PolicyStatus {
  const network: NetworkPolicy = {
    allowModelDownloads: false,
    allowUpdateChecks: false,
    allowTelemetry: false,
    allowLocalApi: true,
    ...over.network
  }
  const policy: PrivacyPolicy = {
    network,
    workspace: { encryptionRequired: false, allowPlaintextDevMode: true, ...over.workspace },
    models: {
      allowUnverifiedModels: true,
      requireManifest: true,
      requireSha256Match: false,
      ...over.models
    }
  }
  const allowNetworkSetting = over.allowNetworkSetting ?? false
  const networkAllowedByPolicy =
    over.networkAllowedByPolicy ?? (network.allowModelDownloads || network.allowUpdateChecks)
  const networkAllowed = over.networkAllowed ?? (networkAllowedByPolicy && allowNetworkSetting)
  return {
    policy,
    policyFilePresent: over.policyFilePresent ?? true,
    driveFilePresent: over.driveFilePresent ?? true,
    allowNetworkSetting,
    networkAllowedByPolicy,
    networkAllowed,
    offlineMode: over.offlineMode ?? !networkAllowed,
    telemetryAllowed: false
  }
}

/**
 * A complete `updates:status` answer (app-update T6.4b; docs/app-updates.md §3.5), calm by default: no run, no build
 * date (so no reminder), a root that is no prepared drive, a build that embeds keys. Every screen that mounts Home reads
 * it (`homeReadStubs`), so today's Home rows stand with no update notice. Override per test; a prepared drive is
 * `preparedDrive(over)`.
 */
export function updatesStatus(over: Partial<UpdatesStatus> = {}): UpdatesStatus {
  return {
    runningVersion: '0.0.0-test',
    available: true,
    import: { state: 'idle' },
    buildDate: null,
    drive: { kind: 'none' },
    handoff: null,
    ...over
  }
}

/** The drive part of a prepared drive with nothing to say: a real `updates/`, the policy allows updates and its file
 *  reads, nothing in progress or staged, no notice, the sweep over, no support month, no offer, no update confirmed in
 *  this process (T7.5a part A2's `updated`), no outcome notice and no last attempt (T7.9 part A's `outcome` and
 *  `lastAttempt`), and a run that is not older than the drive (`olderThanDrive`, null until T7.9 part B). */
export function preparedDrive(
  over: Partial<Extract<UpdatesDriveStatus, { kind: 'prepared' }>> = {}
): Extract<UpdatesDriveStatus, { kind: 'prepared' }> {
  return {
    kind: 'prepared',
    updatesFolder: 'real',
    policy: { install: 'allowed', maxVersion: null, file: 'read' },
    inProgress: false,
    staged: null,
    notice: null,
    sweeping: false,
    supportEnd: { state: 'absent' },
    offer: null,
    updated: null,
    outcome: null,
    lastAttempt: null,
    olderThanDrive: null,
    ...over
  }
}

/** A prepared drive that offers "Restart and update" (app-update T7.1 part C; docs/app-updates.md §5.7 `offer`): `version`
 *  staged and the offer `ready` for it; override the rest as `preparedDrive`'s. */
export function readyDrive(
  version: string,
  over: Partial<Extract<UpdatesDriveStatus, { kind: 'prepared' }>> = {}
): Extract<UpdatesDriveStatus, { kind: 'prepared' }> {
  return preparedDrive({ staged: { version }, offer: { kind: 'ready', version }, ...over })
}

export interface PolicyStatusOverrides {
  network?: Partial<NetworkPolicy>
  workspace?: Partial<WorkspacePolicy>
  models?: Partial<ModelsPolicy>
  allowNetworkSetting?: boolean
  policyFilePresent?: boolean
  driveFilePresent?: boolean
  /** Escape hatches for combinations the derivation would not produce. */
  networkAllowedByPolicy?: boolean
  networkAllowed?: boolean
  offlineMode?: boolean
}
