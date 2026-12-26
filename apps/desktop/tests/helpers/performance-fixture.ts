import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, vi, type Mock } from 'vitest'
import { detectSystem } from '../../src/main/services/benchmark'
import { setAnswerSpeedObserver } from '../../src/main/ipc/chat-stream'
import {
  prepareFirstBenchmark,
  scheduleFirstBenchmark,
  type FirstBenchmarkOutcome
} from '../../src/main/ipc/registerBenchmarkIpc'
import { openDatabase, type Db } from '../../src/main/services/db'
import { discoverManifests, manifestFiles } from '../../src/main/services/models'
import { machineKey, resetPerformanceForTests } from '../../src/main/services/performance'
import { recordModelLoadRead, resetEffectiveReadForTests, setEffectiveReadObserver } from '../../src/main/services/read-speed'
import { ModelOccupancy } from '../../src/main/services/runtime/occupancy'
import { resetModelPlacementForTests, setModelPlacementObserver } from '../../src/main/services/runtime/placement'
import { llamaServerBinaryName, llamaServerDir } from '../../src/main/services/runtime/sidecar'
import { seedSettings } from '../../src/main/services/settings'
import { setPerformanceChangedSink } from '../../src/main/ipc/performance-notify'
import { createPendingModelSwitchCounter } from '../../src/main/services/rag/device-posture'
import type { AppContext } from '../../src/main/services/context'
import type { CachedGpuProbe } from '../../src/main/services/runtime/gpu'
import { pickManifestForRole } from '../../src/shared/manifest'
import type { BenchmarkResult, GpuDevice, ResidentModelRow } from '../../src/shared/types'
import { benchmarkResult } from './benchmark-records'
import { START_READS, stoppedStatus } from './chat-runtime-stub'
import { CATALOG_MANIFESTS } from './gpu-fixtures'
import { ANY_SENDER } from './ipc'
import { rawManifest, writeManifest } from './manifest-fixtures'
import { NO_MANIFEST_SOURCES } from './manifest-sources'
import { workspaceStandIn } from './workspace-stand-in'

export { committingRuntime, START_READS, stoppedStatus, stubChatRuntime, type StubChatRuntime, type StubChatRuntimeOptions } from './chat-runtime-stub'
export { CARDS, CATALOG_MANIFESTS } from './gpu-fixtures'

// Shared fixture for the Performance-screen main-side tests (performance-ipc,
// performance-persistence, performance-notify, performance-gpu, performance-schema,
// first-benchmark-scheduler): a throwaway root + workspace dir, a seeded settings DB, a
// minimal AppContext, a `performance:changed` sink spy, and two typed BenchmarkResult
// builders — one for an arbitrary OTHER computer, one carrying THIS test host's machine
// fingerprint. Below those, the stand-ins the benchmark, picker and posture suites each kept
// a copy of: the speed leg's runtime, the GPU probe, the placeholder binary, the measured cards.
// This module loads main-process code, so a jsdom suite takes its records from `benchmark-records.ts`.
//
// TH2 (PR #303 audit remediation, P8): every root `freshRoot()` mints and every DB
// `seededDb()` opens is registered below so `closePerformanceFixture()` can close the DBs
// and remove the temp directories — before this, NEITHER ever happened, so every test using
// this fixture leaked its `hilbertraum-perf-ipc-*` root (and its open sqlite handle) for the
// life of the process. Call `closePerformanceFixture` from `afterEach` in every file that
// shares this fixture.

const createdRoots: string[] = []
const createdDbs: Db[] = []

export function freshRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'hilbertraum-perf-ipc-'))
  mkdirSync(join(root, 'workspace'), { recursive: true })
  createdRoots.push(root)
  return root
}

export function seededDb(root: string): Db {
  const db = openDatabase(join(root, 'test.sqlite'))
  seedSettings(db)
  createdDbs.push(db)
  return db
}

/**
 * TH2 teardown: reset every session latch and observer the sharing files touch, close
 * every DB `seededDb()` opened (a double close — e.g. a test whose own `WorkspaceController`
 * already closed it via `ctrl.lock()` — is swallowed), then remove every root `freshRoot()`
 * minted. `resetEffectiveReadForTests` / `resetModelPlacementForTests` already null their own
 * observers; `setEffectiveReadObserver` / `setModelPlacementObserver` are still called
 * explicitly here (belt and suspenders — this teardown must not silently stop covering them if
 * that internal detail ever changes), and `setAnswerSpeedObserver` has no reset of its own.
 *
 * The first-benchmark attempt memo and moved-drive latch are NOT reset: both are keyed on the DB
 * handle + the unlock epoch, so a test's new `seededDb()` is already a new session. A row that needs
 * a second session on ONE handle says so with an epoch bump (`workspaceStandIn().completeUnlock()`).
 *
 * Root removal closes DBs FIRST: on Windows a still-open sqlite file makes `rmSync` fail. If it
 * still fails (a close that is asynchronously settling), retry ONCE after a real macrotask
 * (never a bare microtask/turn count — CLAUDE.md's testing convention) and let a second failure
 * throw — that would be a genuine leak, not a timing artifact.
 */
export async function closePerformanceFixture(): Promise<void> {
  resetPerformanceForTests()
  resetEffectiveReadForTests()
  resetModelPlacementForTests()
  setPerformanceChangedSink(null)
  setEffectiveReadObserver(null)
  setModelPlacementObserver(null)
  setAnswerSpeedObserver(null)

  const dbs = createdDbs.splice(0, createdDbs.length)
  for (const db of dbs) {
    try {
      db.close()
    } catch {
      /* already closed by the test itself (e.g. a WorkspaceController's ctrl.lock()) */
    }
  }

  const roots = createdRoots.splice(0, createdRoots.length)
  for (const root of roots) {
    try {
      rmSync(root, { recursive: true, force: true })
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1))
      rmSync(root, { recursive: true, force: true })
    }
  }
}

export function ctxWith(root: string, db: Db, over: Record<string, unknown> = {}): AppContext {
  return {
    // configPath: the images status reads the drive policy (#913); none there means the dev defaults.
    paths: { rootPath: root, workspacePath: join(root, 'workspace'), configPath: join(root, 'config') },
    db,
    workspace: workspaceStandIn(),
    // The registrars go through `guardedHandle` (#252), which refuses a context without a
    // trusted-sender set; the permissive harness set keeps registration possible here.
    trustedSenders: { ...ANY_SENDER },
    // No binary on this root: the GPU probe resolves to "no devices" and never blocks.
    probeGpu: undefined,
    runtime: { occupancy: new ModelOccupancy(), active: () => null, status: stoppedStatus, ...START_READS },
    isDev: true,
    // #477: pendingModelSwitches is required — startModelRuntime's committed-switch branch
    // calls it unconditionally now (no more `?.`/`??` fallback). `over` can still replace it.
    pendingModelSwitches: createPendingModelSwitchCounter(),
    // App-update F-28 (T8.1): no manifest folder unless `over` names one, as an absent `manifestsDir` read before.
    manifestSources: NO_MANIFEST_SOURCES,
    ...over
  } as unknown as AppContext
}

/**
 * Install a spy as the `performance:changed` sink (replacing the window broadcast) and
 * return it. `probe`, when given, runs on every push and its return value is recorded as
 * that call's result — so a test can assert the ORDER of a push against the persist/release
 * it must follow. `closePerformanceFixture` clears the sink after each test.
 */
export function performanceChangedSpy<T = void>(probe?: () => T): ReturnType<typeof vi.fn<() => T>> {
  const spy = vi.fn<() => T>(() => (probe ? probe() : (undefined as T)))
  setPerformanceChangedSink(() => {
    spy()
  })
  return spy
}

/** A result from some OTHER computer (a fingerprint no test host carries). */
export { benchmarkResult as result } from './benchmark-records'

/** A result carrying THIS machine's fingerprint (whatever the test host is). */
export function hereResult(over: Partial<BenchmarkResult> = {}): BenchmarkResult {
  const sys = detectSystem()
  return benchmarkResult({
    os: sys.os,
    arch: sys.arch,
    cpuModel: sys.cpuModel,
    cpuCores: sys.cpuCores,
    ramGb: sys.ramGb,
    gpu: null,
    tokensPerSecond: 12,
    measuredModelId: 'qwen3.5-9b-ud-q4kxl',
    profile: 'LITE',
    recommendedModelId: 'qwen3.5-9b-ud-q4kxl',
    ranAt: '2026-08-20T10:00:00Z',
    ...over
  })
}

/** THIS host's `machineKey` (null when detection fails). */
export function hereKey(): string | null {
  return machineKey(detectSystem())
}

/**
 * 3 GB in 10 s: a 300 MB/s model-load sample (above the #110 gate), fed to `read-speed`'s observer.
 * The path matters since #392: a weight hashed anywhere in the session records no load sample at
 * all. It only records: a test
 * still resets through `closePerformanceFixture`, and a stored record is `effectiveReadSample`.
 */
export function loadSample(modelId: string, ms = 10_000, path = 'unused'): void {
  recordModelLoadRead(path, ms, modelId, 3_000_000_000)
}

/**
 * Pin `process.platform` and `process.arch` for the enclosing suite: registers `beforeAll` and
 * `afterAll`, which restores what the `beforeAll` found, so a pin inside a pinned describe hands
 * back the outer one. It does not pin RAM or
 * anything else `node:os` answers: that mock is hoisted, so it stays in the test file.
 */
export function pinPlatform(platform: NodeJS.Platform, arch: string): void {
  let platformDescriptor: PropertyDescriptor | undefined
  let archDescriptor: PropertyDescriptor | undefined
  beforeAll(() => {
    platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform')
    archDescriptor = Object.getOwnPropertyDescriptor(process, 'arch')
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    Object.defineProperty(process, 'arch', { value: arch, configurable: true })
  })
  afterAll(() => {
    if (platformDescriptor) Object.defineProperty(process, 'platform', platformDescriptor)
    if (archDescriptor) Object.defineProperty(process, 'arch', archDescriptor)
  })
}

/**
 * A placeholder `llama-server` under `root`, so `probeAndPersistGpu` resolves a binary. Named for the platform at the CALL (under `pinPlatform`, call it from a
 * test or hook, not at collection). It mints no root, and the file cannot run: the probe is
 * `fakeGpuProbe`'s.
 */
export function withLlamaBinary(root: string): void {
  const dir = llamaServerDir(root)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, llamaServerBinaryName()), 'fake-binary')
}

/** A non-chat role of the "Models on this computer" rows. */
export type CatalogRole = Exclude<ResidentModelRow['role'], 'chat'>

/**
 * #914: presence-only stand-ins under `root` (a few bytes per file) for the real catalog models the Performance rows
 * name: the chat model `chat` (a catalog id) and, for each role in `roles`, the app's pick for it
 * (`pickManifestForRole`, the rule the rows use). Every file of a model is written (`manifestFiles`: the weight, a
 * vision projector, a voice model's extra file), so its row reads `onDrive: true`; the rows check presence, never a
 * hash. An id or role with no catalog model throws, so a renamed catalog entry fails loudly instead of quietly
 * turning a row "not on this drive".
 */
export function withCatalogFiles(root: string, models: { chat?: string; roles?: readonly CatalogRole[] }): void {
  const manifests = discoverManifests(CATALOG_MANIFESTS).manifests.map((d) => d.manifest)
  const picks = (models.roles ?? []).map((role) => {
    const pick = pickManifestForRole(manifests, role)
    if (!pick) throw new Error(`withCatalogFiles: the catalog has no ${role} model`)
    return pick
  })
  if (models.chat != null) {
    const chat = manifests.find((m) => m.id === models.chat && m.role === 'chat')
    if (!chat) throw new Error(`withCatalogFiles: the catalog has no chat model ${models.chat}`)
    picks.push(chat)
  }
  for (const manifest of picks) {
    for (const file of manifestFiles(root, manifest)) {
      mkdirSync(dirname(file.path), { recursive: true })
      writeFileSync(file.path, 'stand-in')
    }
  }
}

type GpuProbeCall = (binPath: string) => Promise<GpuDevice[] | null>

/**
 * The session-cached probe seam: never spawns anything, and takes the devices, `null` (the probe's
 * UNKNOWN answer, #380) or a function for a parked or scripted answer. The probe IS its own mock, so both
 * `expect(probe).toHaveBeenCalledTimes(1)` and `expect(probe.calls)…` read the same record, and
 * `probe.calls.mockImplementation(…)` re-scripts it. `invalidate` only records: it drops no cached answer.
 */
export function fakeGpuProbe(
  impl: GpuDevice[] | null | (() => Promise<GpuDevice[] | null>)
): CachedGpuProbe & { calls: Mock<GpuProbeCall>; invalidate: Mock<() => void> } {
  const calls = vi.fn<GpuProbeCall>(typeof impl === 'function' ? impl : async () => impl)
  return Object.assign(calls, { calls, invalidate: vi.fn<() => void>() })
}

/**
 * The first benchmark with nothing to wait for: prepare, then schedule against a settled promise, so
 * the measurement runs at once. Resolves to the outcome; never rejects. A row about the wait calls the
 * two halves itself.
 */
export function firstBenchmarkNow(ctx: AppContext): Promise<FirstBenchmarkOutcome> {
  return scheduleFirstBenchmark(ctx, prepareFirstBenchmark(ctx), Promise.resolve())
}

/**
 * A chat-model manifest under `dir` (created if missing), named `<id>.yaml`. The defaults are
 * posture-writers' RAM-gate fixture (`huge-model`, 9999 GB RAM: no real machine passes). It writes
 * the manifest only: the weight file at `local_path`, which makes the model installed, stays the test's.
 */
export function writeChatManifest(dir: string, over: Record<string, unknown> = {}): void {
  const manifest = rawManifest({
    id: 'huge-model',
    display_name: 'Huge Model',
    size_on_disk_gb: 999,
    recommended_min_ram_gb: 9999, // no real machine passes
    recommended_ram_gb: 9999,
    local_path: 'models/chat/huge.gguf',
    recommended_profiles: ['PRO'],
    ...over
  })
  mkdirSync(dir, { recursive: true })
  writeManifest(dir, `${manifest.id}.yaml`, manifest)
}
