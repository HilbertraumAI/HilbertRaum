import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stringify } from 'yaml'

// The two seams the chat recommendation leaves the main process through — the benchmark
// (`runAndPersistBenchmark` → `BenchmarkResult.recommendedModelId` / `.gpu` / `.gpuVramMb`)
// and the Models screen (the REAL `listModels` IPC handler → the ★ pick) — plus the Performance
// snapshot, all fed by ONE budget-device decision (`nextStartMemory`, PR #308 audit decisions 6
// and 9; benchmark.md "Performance screen"). Everything here is deterministic: electron is
// mocked, RAM is pinned to 32 GiB, the platform to win32/x64 (the CI matrix runs ubuntu and
// windows; a darwin/arm64 host would read as unified), the GPU probe is a fake, and the drive
// root carries a fake `llama-server` so `probeAndPersistGpu` resolves a binary.
//
// The audit's mutation guards M3/M4 (P1 log): removing the memory inputs from the `listModels`
// handler, or the class from `probeAndPersistGpu`'s summary, must turn this file red — the
// divergent explicit pair is 8 GiB card → the 4B versus no card → the RAM 32 pick, the 27B Q5.

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  app: { getVersion: () => '0.0.0-test' }
}))
vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  totalmem: () => 32 * 1024 ** 3
}))

import { buildPerformanceSnapshot, runAndPersistBenchmark, tryGpuAgain } from '../../src/main/ipc/registerBenchmarkIpc'
import { registerEngineIpc } from '../../src/main/ipc/registerEngineIpc'
import { pickerMemoryFor, registerModelIpc } from '../../src/main/ipc/registerModelIpc'
import { writeRuntimeMarker } from '../../src/main/services/assets'
import { EngineDownloadManager, hostRuntimeArch, hostRuntimeOs, type ExtractFn } from '../../src/main/services/runtime-download'
import { discoverManifests, weightsMib } from '../../src/main/services/models'
import { ModelOccupancy } from '../../src/main/services/runtime/occupancy'
import { llamaServerBinaryName, llamaServerDir } from '../../src/main/services/runtime/sidecar'
import { getSettings, updateSettings } from '../../src/main/services/settings'
import { IPC } from '../../src/shared/ipc'
import type { AppContext } from '../../src/main/services/context'
import type { ModelRuntime } from '../../src/main/services/runtime'
import type { AppSettings, EngineDownloadJob, GpuDevice, ModelInfo, SpeedSampleIdentity } from '../../src/shared/types'
import { bodyFetch } from '../helpers/download-fixtures'
import { hangBudgetMs, within } from '../helpers/hang-budget'
import { invoke, type IpcHandlers } from '../helpers/ipc'
import {
  CATALOG_MANIFESTS,
  closePerformanceFixture,
  ctxWith,
  fakeGpuProbe,
  firstBenchmarkNow,
  freshRoot,
  hereKey,
  hereResult,
  performanceChangedSpy,
  pinPlatform,
  seededDb,
  stoppedStatus,
  stubChatRuntime,
  withLlamaBinary
} from '../helpers/performance-fixture'
import { bundleOnly } from '../helpers/manifest-sources'

const handlers = ipcState.handlers as unknown as IpcHandlers

// The committed catalog's answers at RAM 32 (benchmark.md table; audit §7 item 2): the RAM pick
// is the 27B Q5. On the free-memory basis (P3, decisions 10/11) an 8 GiB card whose FREE figure
// is under the 9B's threshold does not hold it, so the card pick is the next card-ranked model
// that fits, the E4B (§6.8) — still divergent from the RAM pick, which is what the mutation guards need.
// The threshold itself is pinned in `committed-catalog.test.ts`, not here; it moved 8,014 → 7,912
// (#319, `-np 1`) → 7,830 (#321) → 7,285 (§5 item 22 (e)) → 6,943 (§6.8, the measured projection).
// CARD8 is an 8 GiB card with ≈ 1.3 GB in use, chosen with real HEADROOM under the threshold
// rather than just below whichever value is current — it has been re-pinned twice already this
// wave. The PAIR is the point: CARD8 below the threshold, CARD8_ROOMY above it.
const RAM_PICK = 'gemma4-26b-a4b-it-qat-q4' // no usable card at 32 GB: the processor path (model-benchmarks.md §6.7)
const CARD8_PICK = 'gemma4-e4b-it-qat-q4'
const CARD8_ROOMY_PICK = 'qwen3.5-9b-ud-q4kxl'
// The 3 tok/s step from the E4B at this budget: the target its `step_down_to` names (§6.8).
const CARD8_STEP = 'gemma4-e2b-it-qat-q4'
// The hybrid fixture's discrete card (RTX 5060, 7,573 MiB free) clears the 9B's threshold since
// §5 item 22 (e) took host-mapped weights out of the estimate's base — it was the 4B before. These
// cases are about WHICH DEVICE the seams choose, not which model, so the model follows the card.
const RTX5060_PICK = CARD8_ROOMY_PICK

const CARD8: GpuDevice = { id: 'Vulkan0', name: 'NVIDIA GeForce RTX 3070', totalMb: 8192, freeMb: 6800 }
// The same card with 8,100 MiB free: holds the 9B — the witness that the seams feed the FREE
// figure (by total − 1,024 it would read 7,168 and give the 4B).
const CARD8_ROOMY: GpuDevice = { ...CARD8, freeMb: 8100 }
// N8 / decision 3, as amended by #321 (2026-09-07): the 6 GB laptop class reports under 6,144 MiB
// on Vulkan (RTX 4050 Laptop, audit D1) — which is exactly why the gate came down to 5,120, so this
// card now DOES reach the card path. An RTX 2060 reports 6,144 and always did. The 4 GB GTX 1650 is
// the sub-gate case that remains.
const RTX4050_LAPTOP: GpuDevice = { id: 'Vulkan0', name: 'NVIDIA GeForce RTX 4050 Laptop GPU', totalMb: 5921, freeMb: 5153 }
const RTX2060: GpuDevice = { id: 'Vulkan0', name: 'NVIDIA GeForce RTX 2060', totalMb: 6144, freeMb: 5136 }
const GTX1650: GpuDevice = { id: 'Vulkan0', name: 'NVIDIA GeForce GTX 1650', totalMb: 4096, freeMb: 3900 }
// A hybrid laptop as the pinned b9849 Vulkan build lists it (audit R6): the iGPU first.
const ARL: GpuDevice = { id: 'Vulkan0', name: 'Intel(R) Graphics (ARL)', totalMb: 11577, freeMb: 8251 }
const RTX5060: GpuDevice = { id: 'Vulkan1', name: 'NVIDIA GeForce RTX 5060', totalMb: 8151, freeMb: 7573 }
const FOREIGN_KEY = 'linux|x64|Some Other CPU|32|64'

// Pinned explicitly, not inherited from the host: the class decision reads process.platform /
// process.arch, and the fake binary below is named for the same pinned platform.
pinPlatform('win32', 'x64')
beforeEach(() => {
  ipcState.handlers.clear()
})
afterEach(closePerformanceFixture)

interface Fixture {
  ctx: AppContext
  probe: ReturnType<typeof fakeGpuProbe>['calls']
}

/** A drive root with a fake llama-server, a seeded DB, a fake session probe, and a minimal context. */
function fixture(opts: {
  probeReturns: GpuDevice[] | (() => Promise<GpuDevice[]>)
  persisted?: GpuDevice[] | null
  settings?: Partial<AppSettings>
  active?: ModelRuntime
}): Fixture {
  const root = freshRoot()
  withLlamaBinary(root)
  const db = seededDb(root)
  if (opts.persisted) updateSettings(db, { gpuProbe: { devices: opts.persisted, probedAt: '2026-08-20T00:00:00Z' } })
  if (opts.settings) updateSettings(db, opts.settings)
  const probeGpu = fakeGpuProbe(opts.probeReturns)
  const running = opts.active ?? null
  const ctx = ctxWith(root, db, {
    paths: { rootPath: root, workspacePath: join(root, 'workspace'), configPath: join(root, 'no-such-config') },
    manifestSources: bundleOnly(CATALOG_MANIFESTS),
    probeGpu,
    runtime: { occupancy: new ModelOccupancy(), active: () => running, activeModelId: () => null, status: stoppedStatus },
    isDev: false
  })
  return { ctx, probe: probeGpu.calls }
}

/** The Models screen's ★ through the REAL `listModels` handler (registered via the electron mock). */
async function liveStar(ctx: AppContext): Promise<string | undefined> {
  ipcState.handlers.clear()
  registerModelIpc(ctx)
  const { result } = await invoke(handlers, IPC.listModels)
  return (result as ModelInfo[]).find((m) => m.role === 'chat' && m.recommended)?.id
}

describe('picker seams: the budget device decides on both consumers (decision 9)', () => {
  it('8 GiB card → the 4B on the benchmark AND the Models ★; no card → the RAM pick on both', async () => {
    const withCard = fixture({ probeReturns: [CARD8] })
    const bench = await runAndPersistBenchmark(withCard.ctx)
    expect(bench.recommendedModelId).toBe(CARD8_PICK)
    expect(bench.gpu).toBe(CARD8.name)
    expect(bench.gpuVramMb).toBe(8192)
    expect(getSettings(withCard.ctx.db).gpuProbe?.devices).toEqual([CARD8])
    expect(await liveStar(withCard.ctx)).toBe(CARD8_PICK)
    // The budget is the probe's FREE figure (decision 10), raw MiB — not the total the tile shows.
    expect(pickerMemoryFor(getSettings(withCard.ctx.db))).toMatchObject({ memoryClass: 'discrete', graphicsBudgetMb: CARD8.freeMb })

    const noCard = fixture({ probeReturns: [] })
    const benchNoCard = await runAndPersistBenchmark(noCard.ctx)
    expect(benchNoCard.recommendedModelId).toBe(RAM_PICK)
    expect(benchNoCard.gpu).toBeNull()
    expect(benchNoCard.gpuVramMb).toBeNull()
    expect(await liveStar(noCard.ctx)).toBe(RAM_PICK)
    expect(pickerMemoryFor(getSettings(noCard.ctx.db))).toMatchObject({ memoryClass: 'cpu', graphicsBudgetMb: null })
  })

  it('the FREE figure decides on both seams: the same 8 GiB card with 8,100 MiB free holds the 9B', async () => {
    const { ctx } = fixture({ probeReturns: [CARD8_ROOMY] })
    const bench = await runAndPersistBenchmark(ctx)
    expect(bench.recommendedModelId).toBe(CARD8_ROOMY_PICK)
    expect(bench.gpuVramMb).toBe(8192) // the tile still shows the total
    expect(await liveStar(ctx)).toBe(CARD8_ROOMY_PICK)
    expect(pickerMemoryFor(getSettings(ctx.db))).toMatchObject({ memoryClass: 'discrete', graphicsBudgetMb: 8100 })
  })

  it('N8 gate boundary (#321): 5,921 MiB (RTX 4050 Laptop) NOW reaches the card path; 4,096 (GTX 1650) stays a RAM machine', async () => {
    // The change this issue was opened for. At the old 6,144 gate this laptop was classed `cpu`
    // and got the RAM pick — the 27B Q5 at 32 GB RAM — which its 6 GB card cannot hold; #318 leg 4
    // measured what that costs on the sibling RTX 3060 Laptop (the 9B at 18/33 layers, 5.2 tok/s).
    // At 5,120 it reaches rule C and stars the 4B, which fully offloads at card speed.
    const laptop = fixture({ probeReturns: [RTX4050_LAPTOP] })
    const benchLaptop = await runAndPersistBenchmark(laptop.ctx)
    expect(pickerMemoryFor(getSettings(laptop.ctx.db))).toMatchObject({ memoryClass: 'discrete', graphicsBudgetMb: 5153 })
    expect(benchLaptop.recommendedModelId).toBe(CARD8_PICK) // the E4B: 4,482 MiB fits 5,153
    expect(benchLaptop.gpu).toBe(RTX4050_LAPTOP.name)
    expect(benchLaptop.gpuVramMb).toBe(5921)
    expect(await liveStar(laptop.ctx)).toBe(CARD8_PICK)

    // A 4 GB card is still under the gate: no budget device, the RAM pick, no graphics figure.
    // GTX1650's `freeMb: 3900` is a FIXTURE, not a reading — no 4 GB card has ever been probed,
    // and every card that has idles ~768 MiB down, which puts a real one nearer 3,328 (#413).
    // At 3,328 the E2B (2,271) is the only ranked model that fits and the 4B (3,838) is not, which
    // is the N8 argument for the gate. What decides THIS case is the gate itself, not the fit.
    const small = fixture({ probeReturns: [GTX1650] })
    const benchSmall = await runAndPersistBenchmark(small.ctx)
    expect(pickerMemoryFor(getSettings(small.ctx.db))).toMatchObject({ memoryClass: 'cpu', graphicsBudgetMb: null })
    expect(benchSmall.recommendedModelId).toBe(RAM_PICK)
    expect(benchSmall.gpu).toBeNull()
    expect(await liveStar(small.ctx)).toBe(RAM_PICK)

    const desktop = fixture({ probeReturns: [RTX2060] })
    const benchDesktop = await runAndPersistBenchmark(desktop.ctx)
    expect(pickerMemoryFor(getSettings(desktop.ctx.db))).toMatchObject({ memoryClass: 'discrete', graphicsBudgetMb: 5136 })
    expect(benchDesktop.recommendedModelId).toBe(CARD8_PICK) // the E4B: 4,482 MiB fits 5,136
    expect(benchDesktop.gpu).toBe(RTX2060.name)
    expect(benchDesktop.gpuVramMb).toBe(6144)
    expect(await liveStar(desktop.ctx)).toBe(CARD8_PICK)
  })

  it('a hybrid laptop gives the same pick in either device order, and every surface names the RTX', async () => {
    for (const devices of [[ARL, RTX5060], [RTX5060, ARL]]) {
      const { ctx } = fixture({ probeReturns: devices })
      const bench = await runAndPersistBenchmark(ctx)
      expect(bench.recommendedModelId).toBe(RTX5060_PICK)
      expect(bench.gpu).toBe(RTX5060.name)
      expect(bench.gpuVramMb).toBe(8151)
      expect(await liveStar(ctx)).toBe(RTX5060_PICK)
      const snap = buildPerformanceSnapshot(ctx)
      expect(snap.currentGpu).toEqual({ name: RTX5060.name, totalMb: 8151, useful: true })
      expect(snap.graphicsDevice).toEqual({ name: RTX5060.name, totalMb: 8151, useful: true })
      expect(snap.placement.memoryClass).toBe('discrete')
      expect(snap.placement.vramMb).toBe(8151)
    }
  })

  it('an integrated-only laptop is a RAM machine: cpu class, RAM pick, no graphics tile input', async () => {
    const { ctx } = fixture({ probeReturns: [ARL] })
    const bench = await runAndPersistBenchmark(ctx)
    expect(bench.recommendedModelId).toBe(RAM_PICK)
    expect(bench.gpu).toBeNull()
    expect(bench.gpuVramMb).toBeNull()
    expect(await liveStar(ctx)).toBe(RAM_PICK)
    const snap = buildPerformanceSnapshot(ctx)
    expect(snap.placement.memoryClass).toBe('cpu')
    expect(snap.placement.vramMb).toBeNull()
    expect(snap.currentGpu).toBeNull()
    // The tile still NAMES the integrated device, rated not usable (owner decision 2026-09-07).
    expect(snap.graphicsDevice).toMatchObject({ name: ARL.name, useful: false })
    // The shared-memory figure never becomes a "card" for the Performance result either.
    expect(snap.current?.gpuVramMb).toBeNull()
  })
})

describe('picker seams: the next start honours the GPU flags (decision 6)', () => {
  it.each([
    ['gpuMode: off', { gpuMode: 'off' as const }],
    ['gpuAutoDisabled: true', { gpuAutoDisabled: true }]
  ])('%s with an 8 GiB card → the RAM pick on both seams and a cpu-class next start', async (_label, flags) => {
    const { ctx } = fixture({ probeReturns: [CARD8], persisted: [CARD8], settings: flags })
    const bench = await runAndPersistBenchmark(ctx)
    expect(bench.recommendedModelId).toBe(RAM_PICK)
    // The card stays KNOWN (the probe still persists it for Diagnostics / "Try GPU again")…
    expect(getSettings(ctx.db).gpuProbe?.devices).toEqual([CARD8])
    // …but the next start has no budget device, so the result names none.
    expect(bench.gpu).toBeNull()
    expect(bench.gpuVramMb).toBeNull()
    expect(await liveStar(ctx)).toBe(RAM_PICK)
    const snap = buildPerformanceSnapshot(ctx)
    expect(snap.placement.memoryClass).toBe('cpu')
    expect(snap.placement.vramMb).toBeNull()
    expect(snap.currentGpu).toBeNull()
    expect(pickerMemoryFor(getSettings(ctx.db))).toMatchObject({ memoryClass: 'cpu', graphicsBudgetMb: null })
  })

  it('"Try GPU again" moves the ★ and the class from the RAM pick to the card', async () => {
    const { ctx } = fixture({ probeReturns: [CARD8], persisted: [], settings: { gpuAutoDisabled: true } })
    expect(await liveStar(ctx)).toBe(RAM_PICK)
    const settings = await tryGpuAgain(ctx)
    expect(settings.gpuAutoDisabled).toBe(false)
    expect(settings.gpuProbe?.devices).toEqual([CARD8])
    expect(await liveStar(ctx)).toBe(CARD8_PICK)
    expect(buildPerformanceSnapshot(ctx).placement.memoryClass).toBe('discrete')
  })
})

describe('picker seams: a probe that cannot run or that threw persists an EMPTY probe (P2a, decision 6; audit A5/A5b/A5c)', () => {
  // The audit's stale-card fixture: a drive that left a machine with an 8 GiB RTX 3070 and a
  // pre-PR saved Q5 result, now on a computer where the probe cannot say anything.
  const STALE_AT = '2026-08-20T00:00:00Z'
  function staleCard(opts: { binary: boolean; probe?: () => Promise<GpuDevice[]> }): Fixture {
    const f = fixture({ probeReturns: opts.probe ?? [], persisted: [CARD8] })
    updateSettings(f.ctx.db, {
      lastBenchmark: hereResult({
        gpu: CARD8.name,
        gpuVramMb: CARD8.totalMb,
        driveWriteMbps: null,
        tokensPerSecond: null,
        measuredModelId: null,
        profile: 'PRO',
        recommendedModelId: RAM_PICK,
        ranAt: STALE_AT
      })
    })
    if (!opts.binary) rmSync(llamaServerDir(f.ctx.paths.rootPath), { recursive: true, force: true })
    return f
  }

  async function expectEmptyProbeAndRamPickOnBothSeams(f: Fixture): Promise<void> {
    // The badge would have said the 4B from the stale card before the run…
    expect(await liveStar(f.ctx)).toBe(CARD8_PICK)
    const bench = await runAndPersistBenchmark(f.ctx)
    const probe = getSettings(f.ctx.db).gpuProbe
    // …the run replaces the stale card with THIS session's (empty) probe, freshly stamped…
    expect(probe?.devices).toEqual([])
    expect(probe?.probedAt).not.toBe(STALE_AT)
    expect(Date.parse(probe?.probedAt ?? '')).toBeGreaterThan(Date.parse(STALE_AT))
    // …so the benchmark and the Models ★ agree on the RAM pick, and no surface names a card.
    expect(bench.recommendedModelId).toBe(RAM_PICK)
    expect(bench.gpu).toBeNull()
    expect(bench.gpuVramMb).toBeNull()
    expect(await liveStar(f.ctx)).toBe(RAM_PICK)
    const snap = buildPerformanceSnapshot(f.ctx)
    expect(snap.currentGpu).toBeNull()
    expect(snap.placement.memoryClass).toBe('cpu')
    expect(snap.current?.gpuVramMb).toBeNull()
  }

  it('no binary → the probe never runs, yet `gpuProbe` becomes { devices: [], probedAt } (A5)', async () => {
    const f = staleCard({ binary: false })
    await expectEmptyProbeAndRamPickOnBothSeams(f)
    expect(f.probe).not.toHaveBeenCalled()
  })

  it('the probe throws → the same empty probe is persisted and the run still completes (A5b)', async () => {
    const f = staleCard({
      binary: true,
      probe: async () => {
        throw new Error('probe exploded')
      }
    })
    await expectEmptyProbeAndRamPickOnBothSeams(f)
    expect(f.probe).toHaveBeenCalledTimes(1)
  })

  it('the probe returns [] → the same empty probe (the control, A5c: this path was already right)', async () => {
    const f = staleCard({ binary: true })
    await expectEmptyProbeAndRamPickOnBothSeams(f)
    expect(f.probe).toHaveBeenCalledTimes(1)
  })

  it('a successful probe still persists its devices (unchanged path)', async () => {
    const f = staleCard({ binary: true, probe: async () => [ARL, RTX5060] })
    const bench = await runAndPersistBenchmark(f.ctx)
    expect(getSettings(f.ctx.db).gpuProbe?.devices).toEqual([ARL, RTX5060])
    expect(getSettings(f.ctx.db).gpuProbe?.probedAt).not.toBe(STALE_AT)
    expect(bench.recommendedModelId).toBe(RTX5060_PICK)
    expect(bench.gpu).toBe(RTX5060.name)
  })

  it('the session refresh (prepare + schedule) clears a stale card the same way when the binary is gone', async () => {
    const f = staleCard({ binary: false })
    await expect(firstBenchmarkNow(f.ctx)).resolves.toBe('not-needed')
    await vi.waitFor(() => expect(getSettings(f.ctx.db).gpuProbe?.devices).toEqual([]), { timeout: hangBudgetMs(5000) })
    expect(getSettings(f.ctx.db).gpuProbe?.probedAt).not.toBe(STALE_AT)
    // Same machine, already benchmarked: nothing owed, so the saved result stands (A4 unchanged)…
    expect(getSettings(f.ctx.db).lastBenchmark?.ranAt).toBe(STALE_AT)
    // …and the badge now reads the RAM pick, in step with the saved result.
    expect(await liveStar(f.ctx)).toBe(RAM_PICK)
  })

  it('the empty-probe write itself failing (thrown path, store refuses) never escapes: the run still completes', async () => {
    const f = staleCard({
      binary: true,
      probe: async () => {
        throw new Error('probe exploded')
      }
    })
    // P2a: the real store refuses `gpuProbe` writes only (settings.ts's upsert hits this trigger).
    f.ctx.db.exec("CREATE TRIGGER refuse_probe BEFORE INSERT ON settings WHEN NEW.key = 'gpuProbe' BEGIN SELECT RAISE(ABORT, 'refused'); END")
    // Both the probe AND the catch branch's own persistence write throw; the benchmark must
    // still return (the helper's contract: never throws), with the in-memory empty device list.
    const bench = await runAndPersistBenchmark(f.ctx)
    expect(bench.recommendedModelId).toBe(RAM_PICK)
    expect(bench.gpu).toBeNull()
    // The refused write means the stale card is still on disk — the residual this test pins:
    // the store's refusal, not the probe, is what keeps it (a locked workspace re-probes on unlock).
    expect(getSettings(f.ctx.db).gpuProbe?.devices).toEqual([CARD8])
  })
})

describe('picker seams: the Performance snapshot carries the LIVE recommendation (P4, decision 8; audit A4/R4)', () => {
  const STALE_AT = '2026-08-20T00:00:00Z'
  /** A pre-PR saved result for THIS machine (no speed sample, the RAM pick) on top of a fixture. */
  function withSavedRamPick(f: Fixture): Fixture {
    updateSettings(f.ctx.db, {
      lastBenchmark: hereResult({
        driveWriteMbps: null,
        tokensPerSecond: null,
        measuredModelId: null,
        profile: 'PRO',
        recommendedModelId: RAM_PICK,
        ranAt: STALE_AT
      })
    })
    return f
  }

  it('same-machine saved Q5 result + a fresh 8 GiB probe, no re-run: the live pick is the 4B, the saved field stays Q5 (A4 inverted)', async () => {
    // The drive stayed on this computer; a card was added (or the probe is simply fresh). The
    // session refresh re-probes but never re-benchmarks a same-machine result — before P4 the
    // Performance screen kept saying Q5 while the Models ★ already said the card pick.
    const f = withSavedRamPick(fixture({ probeReturns: [CARD8], persisted: [] }))
    await expect(firstBenchmarkNow(f.ctx)).resolves.toBe('not-needed')
    await vi.waitFor(() => expect(getSettings(f.ctx.db).gpuProbe?.devices).toEqual([CARD8]), { timeout: hangBudgetMs(5000) })
    expect(getSettings(f.ctx.db).lastBenchmark?.ranAt).toBe(STALE_AT)
    expect(f.probe).toHaveBeenCalledTimes(1)

    const snap = buildPerformanceSnapshot(f.ctx)
    // LIVE: the RTX 3070 fixture `{ 8192, freeMb 6900 }` → budget 6,900 MiB < the 9B's 7,285 → the 4B.
    expect(snap.recommendation).toEqual({ modelId: CARD8_PICK, basis: 'discrete' })
    // HISTORICAL: what the check said at the time, untouched, with its old stamp.
    expect(snap.current?.recommendedModelId).toBe(RAM_PICK)
    expect(snap.current?.ranAt).toBe(STALE_AT)
    expect(snap.currentMachine).toBe(true)
    // …and the Models ★ says the same as the live field.
    expect(await liveStar(f.ctx)).toBe(CARD8_PICK)
  })

  it.each<[string, string, Parameters<typeof fixture>[0], 'discrete' | 'cpu', GpuDevice | null, boolean]>([
    ['an 8 GiB probe', CARD8_PICK, { probeReturns: [], persisted: [CARD8] }, 'discrete', CARD8, true],
    ['no probe', RAM_PICK, { probeReturns: [], persisted: [] }, 'cpu', null, true],
    ['GPU off with a card present', RAM_PICK, { probeReturns: [], persisted: [CARD8], settings: { gpuMode: 'off' } }, 'cpu', null, true],
    // The drive moved: another computer's card supplies nothing to the ★ either (G3).
    ['a card stamped for another computer', RAM_PICK, { probeReturns: [], settings: { gpuProbe: { devices: [CARD8], probedAt: STALE_AT, machineKey: FOREIGN_KEY } } }, 'cpu', null, true],
    // No saved result at all: the persisted probe alone drives both surfaces.
    ['a hybrid laptop, Intel first', RTX5060_PICK, { probeReturns: [], persisted: [ARL, RTX5060] }, 'discrete', RTX5060, false]
  ])('both surfaces agree with %s: the listModels ★ === snapshot.recommendation.modelId (%s)', async (_label, expected, opts, basis, card, saved) => {
    const f = saved ? withSavedRamPick(fixture(opts)) : fixture(opts)
    const snap = buildPerformanceSnapshot(f.ctx)
    expect(snap.recommendation?.modelId).toBe(expected)
    expect(snap.recommendation?.basis).toBe(basis)
    expect(await liveStar(f.ctx)).toBe(snap.recommendation?.modelId)
    // The basis is the class the picker was given, the same class the placement row reports.
    expect(snap.recommendation?.basis).toBe(pickerMemoryFor(getSettings(f.ctx.db)).memoryClass)
    expect(snap.recommendation?.basis).toBe(snap.placement.memoryClass)
    // The device both surfaces went by: the card, never the Intel listed first.
    expect(snap.currentGpu?.name ?? null).toBe(card?.name ?? null)
    expect(snap.placement.vramMb).toBe(card?.totalMb ?? null)
  })

  it('the "Your model" row on a card uses the picker\'s fit: Gemma 12B on the 8 GiB card is partial (estimated), the tile keeps the total', () => {
    const g12 = 'gemma4-12b-it-qat-q4'
    const f = fixture({ probeReturns: [], persisted: [CARD8], settings: { activeModelId: g12 } })
    const snap = buildPerformanceSnapshot(f.ctx)
    const m = discoverManifests(CATALOG_MANIFESTS).manifests.map((x) => x.manifest).find((x) => x.id === g12)
    expect(m).toBeDefined()
    // The card's need (10,254 MiB with its 2.4 GiB cache) is over the card's budget: not "gpu".
    expect(snap.placement.verdict).toMatchObject({ kind: 'partial', estimated: true, budgetMb: 8192, needMb: Math.round(weightsMib(m!)) })
    // Display stays one-decimal GiB; the verdict got the unrounded weights.
    expect(snap.placement.model?.sizeOnDiskGb).toBe(6.5)
    expect(snap.placement.vramMb).toBe(8192)
  })
})

// Issue #323 — a benchmark run BEFORE the runtime is installed persists the empty stamped probe
// (decision 6: honest "no card"), and that answer used to stay frozen until a manual re-check.
// Installing the runtime now re-runs the once-per-session probe refresh (the same
// `probeAndPersistGpu` path `prepareFirstBenchmark` / "Try GPU again" use) without re-running
// the benchmark, and leaves an already-eligible probe that lists a device alone. Exercised at
// the REAL seam: the `engine:download` handler with an injected manager whose fake fetch /
// extract drop the binary onto the drive.
describe('picker seams: the runtime installed after a benchmark refreshes the GPU probe (#323)', () => {
  const ARCHIVE = 'llama-server-release-archive-bytes'
  const ARCHIVE_SHA = createHash('sha256').update(ARCHIVE).digest('hex')
  /** Drops the family-correct binary (the platform is pinned to win32 by `pinPlatform`). */
  const dropBinary: ExtractFn = async (_archive, destDir) => {
    const name = destDir.includes('whisper.cpp') ? 'whisper-cli.exe' : llamaServerBinaryName()
    writeFileSync(join(destDir, name), 'binary')
  }

  /** A copy of the catalog plus a `runtime-sources.yaml` pinned to the fake archive. */
  function engineManifests(families: Array<'llama_cpp' | 'whisper_cpp'> = ['llama_cpp'], sha = ARCHIVE_SHA): string {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-picker-seams-manifests-'))
    cpSync(CATALOG_MANIFESTS, dir, { recursive: true })
    const sources: Record<string, unknown> = {}
    for (const family of families) {
      sources[family] = {
        version: 'btest',
        builds: [
          {
            os: hostRuntimeOs(),
            arch: hostRuntimeArch(),
            backend: 'cpu',
            url: `https://example.test/${family}.zip`,
            sha256: sha,
            extract_to: `runtime/${family === 'whisper_cpp' ? 'whisper.cpp' : 'llama.cpp'}/${hostRuntimeOs()}`
          }
        ]
      }
    }
    writeFileSync(join(dir, 'runtime-sources.yaml'), stringify(sources))
    return dir
  }

  /** Register the engine IPC over the fixture, start the install through the handler, wait for it to settle. */
  async function installRuntime(
    f: Fixture,
    manifests: string,
    extract: ExtractFn = dropBinary,
    request?: { families: string[] }
  ): Promise<EngineDownloadJob> {
    const ctx = f.ctx as unknown as { manifestSources: AppContext['manifestSources']; bundledManifestsDir: string }
    ctx.manifestSources = bundleOnly(manifests) // F-28: the copy is the bundle, no drive overlay
    ctx.bundledManifestsDir = manifests // the engine pins are the app's own copy (#842)
    ipcState.handlers.clear()
    const manager = new EngineDownloadManager({ fetchImpl: bodyFetch(ARCHIVE), extractImpl: extract })
    // Fires once the job has settled, after any `onInstalled` listener ran.
    const settled = new Promise<EngineDownloadJob>((resolve) => manager.onSettled(resolve))
    registerEngineIpc(f.ctx, manager)
    await invoke(handlers, IPC.downloadEngine, ...(request ? [request] : []))
    return within(settled, 'the engine job settled')
  }

  /** A fresh install: no binary on the drive, a benchmark already run → the empty stamped probe. */
  async function freshInstall(): Promise<{ f: Fixture; ranAt: string; probedAt: string }> {
    const f = fixture({ probeReturns: [CARD8] })
    rmSync(llamaServerDir(f.ctx.paths.rootPath), { recursive: true, force: true })
    const bench = await runAndPersistBenchmark(f.ctx)
    expect(bench.recommendedModelId).toBe(RAM_PICK)
    expect(f.probe).not.toHaveBeenCalled()
    const empty = getSettings(f.ctx.db).gpuProbe
    expect(empty?.devices).toEqual([])
    expect(empty?.machineKey).toBe(hereKey())
    expect(await liveStar(f.ctx)).toBe(RAM_PICK)
    return { f, ranAt: bench.ranAt, probedAt: empty?.probedAt ?? '' }
  }

  it('installing the runtime re-probes and persists this machine’s card, pushes, and moves the ★ — without re-running the check', async () => {
    const { f, ranAt, probedAt } = await freshInstall()
    const pushes = performanceChangedSpy()
    const job = await installRuntime(f, engineManifests())
    expect(job.status).toBe('done')
    // The premise of the "refreshes nothing" rows below: the refresh reaches the probe before the
    // job settles. A refresh that moves later fails here, not silently there.
    expect(f.probe).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(getSettings(f.ctx.db).gpuProbe?.devices).toEqual([CARD8]), { timeout: hangBudgetMs(5000) })
    const probe = getSettings(f.ctx.db).gpuProbe
    expect(probe?.machineKey).toBe(hereKey())
    expect(Date.parse(probe?.probedAt ?? '')).toBeGreaterThanOrEqual(Date.parse(probedAt))
    expect(f.probe).toHaveBeenCalledTimes(1)
    expect(f.ctx.probeGpu?.invalidate).toHaveBeenCalledTimes(1)
    expect(pushes).toHaveBeenCalled()
    // The benchmark itself is NOT re-run: the saved result stands, only the probe moved.
    expect(getSettings(f.ctx.db).lastBenchmark?.ranAt).toBe(ranAt)
    expect(await liveStar(f.ctx)).toBe(CARD8_PICK)
    const snap = buildPerformanceSnapshot(f.ctx)
    expect(snap.recommendation?.modelId).toBe(CARD8_PICK)
    expect(snap.currentGpu?.name).toBe(CARD8.name)
    expect(snap.current?.ranAt).toBe(ranAt)
  })

  it.each([
    ['unstamped (legacy, eligible under G3)', undefined],
    ['stamped for this machine', 'here']
  ])('a machine that had a binary all along keeps its eligible probe untouched by a re-install — %s', async (_how, stamp) => {
    const f = fixture({ probeReturns: [ARL, RTX5060], persisted: [CARD8] })
    if (stamp) updateSettings(f.ctx.db, { gpuProbe: { devices: [CARD8], probedAt: '2026-08-20T00:00:00Z', machineKey: hereKey() } })
    const before = getSettings(f.ctx.db).gpuProbe
    const pushes = performanceChangedSpy()
    // The fixture's marker-less binary makes an explicit chat-engine install proceed (not "already
    // current"). Explicit since #516: the argument-less install fetches MISSING engines only.
    const job = await installRuntime(f, engineManifests(), dropBinary, { families: ['llama_cpp'] })
    expect(job.status).toBe('done')
    // The install listener runs the refresh up to `ctx.probeGpu` before the job settles (pinned by
    // the row above): a refresh that was going to run has already called the probe here.
    expect(f.probe).not.toHaveBeenCalled()
    expect(f.ctx.probeGpu?.invalidate).not.toHaveBeenCalled()
    expect(getSettings(f.ctx.db).gpuProbe).toEqual(before)
    expect(pushes).not.toHaveBeenCalled()
  })

  it('a voice-engine-only install changes no llama binary and refreshes nothing', async () => {
    // The chat engine is present AND current (binary + marker), so of the two families only
    // whisper installs; the empty stamped probe is this machine's honest earlier answer.
    const f = fixture({ probeReturns: [CARD8] })
    const empty = { devices: [], probedAt: '2026-08-20T00:00:00Z', machineKey: hereKey() }
    updateSettings(f.ctx.db, { gpuProbe: empty })
    writeRuntimeMarker(llamaServerDir(f.ctx.paths.rootPath), { version: 'btest', backend: 'cpu', os: hostRuntimeOs(), arch: hostRuntimeArch() })
    const job = await installRuntime(f, engineManifests(['llama_cpp', 'whisper_cpp']))
    expect(job.status).toBe('done')
    expect(job.binaryPath).toContain('whisper')
    expect(f.probe).not.toHaveBeenCalled()
    expect(getSettings(f.ctx.db).gpuProbe).toEqual(empty)
  })

  it('a failed install (checksum mismatch) refreshes nothing', async () => {
    const { f, probedAt } = await freshInstall()
    const job = await installRuntime(f, engineManifests(['llama_cpp'], createHash('sha256').update('some other archive').digest('hex')))
    expect(job.status).toBe('failed')
    expect(f.probe).not.toHaveBeenCalled()
    expect(getSettings(f.ctx.db).gpuProbe).toEqual({ devices: [], probedAt, machineKey: hereKey() })
  })

  it('a workspace locked while the install ran admits no refresh: nothing probed, nothing written', async () => {
    const { f, probedAt } = await freshInstall()
    const lockThenExtract: ExtractFn = async (archive, destDir) => {
      // The install started unlocked (the gate passed); the workspace locks before it completes.
      ;(f.ctx.workspace as { isUnlocked: () => boolean }).isUnlocked = () => false
      await dropBinary(archive, destDir, new AbortController().signal)
    }
    const job = await installRuntime(f, engineManifests(), lockThenExtract)
    expect(job.status).toBe('done')
    expect(f.probe).not.toHaveBeenCalled()
    expect(getSettings(f.ctx.db).gpuProbe).toEqual({ devices: [], probedAt, machineKey: hereKey() })
  })
})

// Issue #322 — the persisted speed sample carries the identity it was measured under
// (`BenchmarkResult.speedIdentity`: the next-start memory class, the budget device, the launched
// context, the backend), and `speedSignalFor` hands the picker the sample only when the NEXT start
// runs on a path no faster than the one it was measured on: the same card, or the processor after
// a card measurement (the crawl is an upper bound on the slower path); never a card start after a
// processor measurement, a different card, or the mock runtime. The context is recorded, not
// matched. A legacy sample without the field keeps steering as before. §6.5 amendment, owner-
// confirmed 2026-09-06.
describe('picker seams: the speed sample carries the identity it was measured under (#322)', () => {
  const STALE_AT = '2026-08-20T00:00:00Z'
  const ON_CARD8 = { memoryClass: 'discrete' as const, deviceName: CARD8.name, contextTokens: 8192, backend: 'gpu' as const }
  const Q4 = 'qwen3.8-27b-ud-q4km'
  /** Unified memory at 32 GB keeps the RAM pick; its one-band step is Q4. */
  const UNIFIED_PICK = 'qwen3.8-27b-ud-q5km'
  /** The processor pick (26B-A4B) after a crawl on the E4B, which lies on its chain (26B-A4B → 9B → E4B → E2B): the E4B's own target (§6.7). */
  const PROCESSOR_STEP = 'gemma4-e2b-it-qat-q4'

  /** A fake ACTIVE chat runtime on the card: streams a few chunks so the speed leg reads something. */
  function runtimeOnCard(modelId: string): ModelRuntime {
    return { ...stubChatRuntime({ modelId, chunks: ['one', 'two', 'three', 'four'] }), backend: 'gpu', contextWindow: () => 8192 }
  }

  /** A saved 3 tok/s crawl on the 4B (the card pick), measured on the 8 GiB card — or a LEGACY one without identity. */
  function savedCrawl(f: Fixture, opts: { legacy?: boolean; identity?: SpeedSampleIdentity } = {}): Fixture {
    const identity = opts.legacy ? {} : { speedIdentity: opts.identity ?? ON_CARD8 }
    updateSettings(f.ctx.db, {
      lastBenchmark: hereResult({
        gpu: CARD8.name,
        gpuVramMb: CARD8.totalMb,
        driveWriteMbps: null,
        tokensPerSecond: 3,
        measuredModelId: CARD8_PICK,
        ...identity,
        profile: 'PRO',
        recommendedModelId: CARD8_PICK,
        ranAt: STALE_AT
      })
    })
    return f
  }

  /** The ★ through the real handler, asserting the snapshot's live recommendation agrees. */
  async function both(f: Fixture): Promise<string | undefined> {
    const star = await liveStar(f.ctx)
    expect(buildPerformanceSnapshot(f.ctx).recommendation?.modelId).toBe(star)
    return star
  }

  it('the benchmark records the class, the budget device, the launched context and the backend the sample was measured under', async () => {
    // ONE runtime object, handed out on every call — `RuntimeManager.active()` returns
    // `this.current`, a single instance per committed start, and since #393 the speed leg's busy
    // predicate compares the runtime it captured against what the manager holds now.
    const running = runtimeOnCard(CARD8_PICK)
    const f = fixture({ probeReturns: [CARD8], active: running })
    const bench = await runAndPersistBenchmark(f.ctx)
    expect(bench.tokensPerSecond).not.toBeNull()
    expect(bench.measuredModelId).toBe(CARD8_PICK)
    expect(bench.speedIdentity).toEqual(ON_CARD8)
    // Persisted through the write gate and read back through the read gate intact.
    expect(getSettings(f.ctx.db).lastBenchmark?.speedIdentity).toEqual(ON_CARD8)
  })

  it('with no runtime up nothing is measured and the identity is null, like the basis', async () => {
    const f = fixture({ probeReturns: [CARD8] })
    const bench = await runAndPersistBenchmark(f.ctx)
    expect(bench.tokensPerSecond).toBeNull()
    expect(bench.speedBasis).toBeNull()
    expect(bench.speedIdentity).toBeNull()
  })

  it('same class and same card as the next start: the crawl still steps the pick, exactly as a legacy sample does', async () => {
    const stepped = await both(savedCrawl(fixture({ probeReturns: [], persisted: [CARD8] })))
    const legacy = await both(savedCrawl(fixture({ probeReturns: [], persisted: [CARD8] }), { legacy: true }))
    expect(stepped).toBe(CARD8_STEP)
    expect(legacy).toBe(CARD8_STEP)
    // The control: no sample, no step.
    const unsignalled = buildPerformanceSnapshot(fixture({ probeReturns: [], persisted: [CARD8] }).ctx)
    expect(unsignalled.recommendation?.modelId).toBe(CARD8_PICK)
  })

  it.each<[string, Partial<AppSettings>]>([
    ['the GPU switched off since', { gpuMode: 'off' }],
    ['auto-disabled after a crash', { gpuAutoDisabled: true }]
  ])('%s: a crawl measured on the card is an upper bound for the processor start — the RAM pick still steps down', async (_label, settings) => {
    // Dropping the sample here would move the pick UP (to the processor pick, the 26B-A4B) on the
    // slowest path the machine has, for a model that crawled at 3 tok/s even on the card.
    const f = savedCrawl(fixture({ probeReturns: [], persisted: [CARD8], settings }))
    expect(await both(f)).toBe(PROCESSOR_STEP)
  })

  it('a crawl measured on the processor rung (the ladder fell to CPU under a card class) says nothing about the card: the card pick, not the step', async () => {
    const f = savedCrawl(fixture({ probeReturns: [], persisted: [CARD8] }), { identity: { ...ON_CARD8, backend: 'cpu' } })
    expect(await both(f)).toBe(CARD8_PICK)
  })

  it('the next start is read with THIS machine’s key: a card stamped here is the card, so a processor crawl stays out of it', async () => {
    // The row above can't tell: its probe is unstamped, eligible under any key. Read with another
    // machine's key this one has no card, the next start is the processor, and the crawl would count.
    const stamped = { devices: [CARD8], probedAt: STALE_AT, machineKey: hereKey() }
    const f = savedCrawl(fixture({ probeReturns: [], settings: { gpuProbe: stamped } }), { identity: { ...ON_CARD8, backend: 'cpu' } })
    expect(await both(f)).toBe(CARD8_PICK)
  })

  it('a crawl measured on the processor with no card counts for a processor start, and for nothing faster', async () => {
    const onCpu = { memoryClass: 'cpu' as const, deviceName: null, contextTokens: 8192, backend: 'cpu' as const }
    // No card now either: the processor is not faster than the processor → the processor pick steps.
    expect(await both(savedCrawl(fixture({ probeReturns: [], persisted: [] }), { identity: onCpu }))).toBe(PROCESSOR_STEP)
    // A card was added since: the processor crawl is no evidence about it → the card pick.
    expect(await both(savedCrawl(fixture({ probeReturns: [], persisted: [CARD8] }), { identity: onCpu }))).toBe(CARD8_PICK)
  })

  it('a sample from the mock runtime never counts', async () => {
    const f = savedCrawl(fixture({ probeReturns: [], persisted: [CARD8] }), { identity: { ...ON_CARD8, backend: 'mock' } })
    expect(await both(f)).toBe(CARD8_PICK)
  })

  it('a legacy sample without identity keeps steering as before (GPU off: the RAM pick still steps down)', async () => {
    const f = savedCrawl(fixture({ probeReturns: [], persisted: [CARD8], settings: { gpuMode: 'off' } }), { legacy: true })
    expect(await both(f)).toBe(PROCESSOR_STEP)
  })

  it('a different card of the same size: no signal — the card pick, not the step', async () => {
    const swapped: GpuDevice = { ...CARD8, name: 'NVIDIA GeForce RTX 4060' }
    const f = savedCrawl(fixture({ probeReturns: [], persisted: [swapped] }))
    expect(await both(f)).toBe(CARD8_PICK)
  })

  it('a different context size in Settings: still a signal (the context is recorded, not matched)', async () => {
    const f = savedCrawl(fixture({ probeReturns: [], persisted: [CARD8], settings: { contextTokensOverride: 32_768 } }))
    expect(await both(f)).toBe(CARD8_STEP)
  })

  // #746: the class stays `unified` under the GPU flags, so "next on the card" has to read them.
  describe('on Apple Silicon', () => {
    pinPlatform('darwin', 'arm64')
    const M2: GpuDevice = { id: 'Metal0', name: 'Apple M2 Pro', totalMb: 21_845, freeMb: 20_000 }
    const ON_PROCESSOR = { memoryClass: 'unified' as const, deviceName: null, contextTokens: 8192, backend: 'cpu' as const }

    it('GPU on: a processor crawl says nothing about Metal (the control)', async () => {
      const f = savedCrawl(fixture({ probeReturns: [], persisted: [M2] }), { identity: ON_PROCESSOR })
      expect(await both(f)).toBe(UNIFIED_PICK)
    })

    it.each<[string, Partial<AppSettings>]>([
      ['the GPU switched off', { gpuMode: 'off' }],
      ['auto-disabled after a crash', { gpuAutoDisabled: true }]
    ])('%s: the next start runs on the processor too, so the same crawl counts and the pick steps down', async (_label, settings) => {
      const f = savedCrawl(fixture({ probeReturns: [], persisted: [M2], settings }), { identity: ON_PROCESSOR })
      expect(await both(f)).toBe(Q4)
    })
  })
})
