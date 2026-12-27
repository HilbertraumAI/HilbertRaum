import { describe, it, expect } from 'vitest'
import { EventEmitter } from 'node:events'
import { writeFileSync } from 'node:fs'
import {
  createSelectingRuntimeFactory,
  createGpuCrashAutoFallback,
  createCpuCrashAutoRestart,
  modelLoadLatchReason,
  type GpuLadderDeps
} from '../../src/main/services/runtime/factory'
import { createLlamaRuntime } from '../../src/main/services/runtime/llama'
import type { ChildProcessLike } from '../../src/main/services/runtime/sidecar'
import { RuntimeManager, type RuntimeStartOptions } from '../../src/main/services/runtime'
import { emergencyLock } from '../../src/main/shutdown'
import type { AppContext } from '../../src/main/services/context'
import { workspaceStandIn } from '../helpers/workspace-stand-in'
import type { EngineProblem, GpuDevice } from '../../src/shared/types'
import { initBinaryVerification, verifyBinaryBeforeSpawn } from '../../src/main/services/binary-verifier'
import { checkProgramLoads } from '../../src/main/services/engine-health'
import { engineInstalled, engineProblemFor, resetEngineProblemsForTest } from '../../src/main/services/runtime/engine-load'
import { engineProblemCopy, engineProblemOffersReinstall } from '../../src/shared/engine-problem'
import { binaryWithMarker, restoreEngineLibrary, takeEngineLibrary, verifierInert } from '../helpers/binary-fixtures'
import { t } from '../../src/shared/i18n'
import { sseBody } from '../helpers/fake-sidecar'
import { hangBudgetMs } from '../helpers/hang-budget'

// DX-5 (full-audit-2026-06-29 follow-up, Phase 7): pin the SPAWN-'exit' → onUnexpectedExit → GPU
// crash auto-fallback WIRING end-to-end.
//
// This file is the ONLY home of the crash ROUTING: the ladder's per-rung `onUnexpectedExit` is
// reached through a REAL `LlamaServer` child 'exit' — no stub hand-invokes it (the unit test that
// did was retired by the 2026-10 runtime-ladder test campaign). The GPU half (`backend === 'gpu'` →
// §5.3 `onGpuCrash`) is the DX-5 test; the CPU half (a CPU-mode crash never reaches the GPU
// fallback — its `onGpuCrash` THROWS) is the #599 test. A regression that dropped
// `child.once('exit', … onUnexpectedExit())` in sidecar.ts (or its `ready && !stopping` gate) reds
// both.
//
// This drives the REAL `createLlamaRuntime` → `LlamaServer` (only the spawn / fetch / port seams
// injected, the e5/reranker/vision gated-child style), starts it to healthy on a probe that reports
// a GPU (so backend === 'gpu'), then emits a REAL 'exit' on the spawned child and asserts the GPU
// crash auto-fallback fired (persisted failure + compatibility notice + the single CPU restart).
//
// TEETH-CHECK (recorded in architecture.md "Test-enforcement seams", Phase-7 subsection): neuter
// the wiring in sidecar.ts — drop the `this.opts.onUnexpectedExit?.({…})` call inside the
// `child.once('exit', …)` handler (or its `ready && !stopping` gate) → no crash reaches the ladder
// → `restarts`/`persisted` stay empty → this test reds.

const opts: RuntimeStartOptions = { modelId: 'm', modelPath: '/w.gguf', contextTokens: 2048 }
const RTX: GpuDevice = { id: 'Vulkan0', name: 'NVIDIA GeForce RTX 3080 Ti', totalMb: 12300, freeMb: 11511 }

/** A controllable sidecar child: becomes healthy via the injected fetch, then we emit 'exit'/stderr
 *  by hand. Real `ChildProcess` 'exit'/'error'/stderr semantics — nothing about the wiring is faked. */
class FakeServerChild extends EventEmitter implements ChildProcessLike {
  pid = 4242
  killed = false
  /** Piped stderr the LlamaServer drains into its tail (emit 'data' to populate the crash tail). */
  readonly stderr = new EventEmitter()
  kill(): boolean {
    this.killed = true
    return true
  }
  unref(): void {}
}

function fakeSpawn() {
  const children: FakeServerChild[] = []
  const spawn = (): ChildProcessLike => {
    const child = new FakeServerChild()
    children.push(child)
    return child
  }
  return { spawn, children }
}

/** /health → ok; /v1/chat/completions serves the #109 warm-up generation the ladder now runs
 *  inside start() (one tiny SSE reply, instantly done); nothing else is reached before the crash. */
const healthOkFetch = (async (url: string | URL) => {
  if (String(url).endsWith('/health')) return { ok: true, status: 200 } as Response
  if (String(url).endsWith('/v1/chat/completions')) {
    const body = sseBody('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n')
    return { ok: true, status: 200, body } as unknown as Response
  }
  throw new Error(`unexpected url ${String(url)}`)
}) as typeof fetch

/** The REAL ladder, whose makeLlama builds the REAL LlamaRuntime with only the spawn/fetch/port
 *  seams injected — so the real `LlamaServer.doStart` 'exit' wiring runs without a binary. */
function realLadder(spawn: () => ChildProcessLike, fetchImpl: typeof fetch, gpu: GpuLadderDeps) {
  return createSelectingRuntimeFactory({
    rootPath: '/root',
    resolveBin: () => '/bin/llama-server',
    modelExists: () => true,
    makeLlama: (o, binPath, rung) =>
      createLlamaRuntime(o, {
        binPath,
        extraArgs: rung?.extraArgs,
        onUnexpectedExit: rung?.onUnexpectedExit,
        spawn,
        fetchImpl,
        findPort: async () => 50_000,
        healthIntervalMs: 1
      }),
    gpu
  })
}

describe('GPU crash auto-fallback is wired to the real sidecar exit event (DX-5)', () => {
  it('a healthy GPU child that emits a real "exit" triggers persist + notify + one CPU restart', async () => {
    const { spawn, children } = fakeSpawn()
    const restarts: RuntimeStartOptions[] = []
    const persisted: string[] = []
    const notices: string[] = []

    // The §5.3 mid-session crash handler — the genuine recovery, not a stub.
    const onGpuCrash = createGpuCrashAutoFallback({
      restart: async (o) => {
        restarts.push(o)
      },
      persistFailure: (reason) => persisted.push(reason),
      notify: (m) => notices.push(m)
    })

    // The REAL ladder over the REAL LlamaRuntime (realLadder above).
    const factory = realLadder(spawn, healthOkFetch, {
      getGpuMode: () => 'auto',
      probeDevices: async () => [RTX], // rung-1 lands on backend 'gpu'
      onGpuCrash
    })

    const runtime = factory(opts)
    await runtime.start()
    expect(runtime.backend).toBe('gpu') // the crash route is armed only for a GPU landing
    expect(children).toHaveLength(1)

    // A mid-session crash: stderr tail, then a REAL 'exit' (SIGABRT-like code 134). This is the
    // event the wiring must carry to onUnexpectedExit → the ladder → onGpuCrash.
    children[0].stderr.emit('data', 'vk error: device lost')
    children[0].emit('exit', 134, null)
    await Promise.resolve() // flush the auto-fallback's microtask

    expect(restarts).toHaveLength(1) // recovery fired ONCE
    expect(restarts[0].modelId).toBe('m') // …restarting the SAME model (now at the CPU rung)
    expect(persisted).toHaveLength(1)
    expect(persisted[0]).toContain('code 134') // the real exit code flowed through the wiring
    expect(persisted[0]).toContain('vk error: device lost') // …and the captured stderr tail
    expect(notices).toEqual([t('en', 'main.runtime.compatibilityMode')]) // friendly §11.4 copy

    await runtime.stop()
  })
})

// #599: a CPU-mode crash (or an OS kill) used to be dropped by the ladder — every surface kept saying
// "running" and each later turn failed on the dead port. Same real exit wiring; the owner's policy:
// one restart per model per session, then the model is left stopped, each with a notice.
describe('a CPU-mode crash restarts the model once per session, then stops it (#599)', () => {
  it('the first crash of a model restarts it; its second stops it; another model gets its own restart', async () => {
    const { spawn, children } = fakeSpawn()
    const restarts: string[] = []
    const stops: string[] = []
    const notices: string[] = []
    const onCpuCrash = createCpuCrashAutoRestart({
      restart: async (o) => {
        restarts.push(o.modelId)
      },
      stop: async (o) => {
        stops.push(o.modelId)
      },
      notify: (m) => notices.push(m)
    })
    const onGpuCrash = (): void => {
      throw new Error('a CPU-mode crash must never reach the GPU fallback')
    }
    const factory = realLadder(spawn, healthOkFetch, {
      getGpuMode: () => 'auto',
      probeDevices: async () => [],
      onGpuCrash,
      onCpuCrash
    })
    const crash = async (modelId: string): Promise<void> => {
      const runtime = factory({ ...opts, modelId })
      await runtime.start()
      expect(runtime.backend).toBe('cpu')
      children[children.length - 1].emit('exit', null, 'SIGKILL')
      await Promise.resolve()
      await runtime.stop()
    }

    await crash('m')
    expect({ restarts, stops }).toEqual({ restarts: ['m'], stops: [] })
    expect(notices).toEqual([t('en', 'main.runtime.crashRestarting')])

    await crash('m') // the restarted model crashes again
    expect({ restarts, stops }).toEqual({ restarts: ['m'], stops: ['m'] })
    expect(notices[1]).toBe(t('en', 'main.runtime.crashStopped'))

    await crash('other')
    expect(restarts).toEqual(['m', 'other'])
  })
})

describe('the CPU crash handler counts one crash once, and never during a lock (#599)', () => {
  function wired(opts2: { admits?: () => boolean; probe?: () => Promise<GpuDevice[] | null> } = {}) {
    const { spawn, children } = fakeSpawn()
    const calls: string[] = []
    const health = { answered: false }
    const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
      const res = await healthOkFetch(url, init)
      if (String(url).endsWith('/health')) health.answered = true
      return res
    }) as typeof fetch
    const onCpuCrash = createCpuCrashAutoRestart({
      restart: async (o) => {
        calls.push(`restart ${o.modelId}`)
      },
      stop: async (o) => {
        calls.push(`stop ${o.modelId}`)
      },
      admitsWork: opts2.admits,
      notify: (m) => calls.push(m === t('en', 'main.runtime.crashRestarting') ? 'notice restarting' : 'notice stopped')
    })
    const factory = realLadder(spawn, fetchImpl, {
      getGpuMode: () => 'auto',
      probeDevices: opts2.probe ?? (async () => []),
      onCpuCrash
    })
    return { factory, children, calls, health }
  }

  it("a sidecar that reports one exit twice ('error', then 'exit') restarts once", async () => {
    const { factory, children, calls } = wired()
    const runtime = factory(opts)
    await runtime.start()
    children[0].emit('error', new Error('read EPIPE'))
    children[0].emit('exit', null, 'SIGKILL')
    await Promise.resolve()
    expect(calls).toEqual(['notice restarting', 'restart m'])
    await runtime.stop()
  })

  it('a crash during a lock neither restarts nor spends the restart', async () => {
    let admits = false
    const { factory, children, calls } = wired({ admits: () => admits })
    for (const _ of [0, 1]) {
      const runtime = factory(opts)
      await runtime.start()
      children[children.length - 1].emit('exit', 1, null)
      await Promise.resolve()
      await runtime.stop()
      admits = true // unlocked again before the next crash
    }
    expect(calls).toEqual(['notice restarting', 'restart m']) // the first crash the user sees restarts
  })

  it('an exit before the GPU probe labels the backend is not a CPU-mode crash', async () => {
    let resolveProbe!: (d: GpuDevice[]) => void
    const probeGate = new Promise<GpuDevice[]>((r) => (resolveProbe = r))
    const { factory, children, calls, health } = wired({ probe: () => probeGate })
    const runtime = factory(opts)
    const starting = runtime.start().catch(() => undefined)
    // Healthy (its /health answered), so its exit is reported; the ladder now waits on the probe.
    const end = Date.now() + hangBudgetMs(5_000)
    while (!health.answered && Date.now() < end) await new Promise((r) => setImmediate(r))
    expect(health.answered).toBe(true)
    for (let i = 0; i < 10; i++) await Promise.resolve()
    children[0].emit('exit', 134, null) // a rung-1 (GPU) server dying before its label settled
    await Promise.resolve()
    expect(calls).toEqual([])
    resolveProbe([RTX])
    await starting
    await runtime.stop()
  })
})

// #1002 (S-5): the emergency lock reaps every registered sidecar with SIGKILL. In a process that lives on (a macOS
// shutdown another app cancelled), a chat runtime nobody told took its reaped server for a crash: on the GPU the §5.3
// fallback (a false compatibility-mode notice and audit events), on the processor the #599 route; and the dead runtime
// stayed active, so the next unlock's auto-start ("something is already running") kept it. The lock now stops the
// runtime through its own stop before the reap: the reap is an expected exit, and no model is active afterwards.
describe('an emergency lock stops the chat runtime before its reap (#1002)', () => {
  it.each([
    ['GPU', [RTX]],
    ['CPU', []]
  ] as const)('a reaped %s chat server is no crash, and no model is active after the lock', async (_backend, devices) => {
    const { spawn, children } = fakeSpawn()
    const crashes: string[] = []
    const manager = new RuntimeManager(
      realLadder(spawn, healthOkFetch, {
        getGpuMode: () => 'auto',
        probeDevices: async () => [...devices],
        onGpuCrash: () => void crashes.push('gpu'),
        onCpuCrash: () => void crashes.push('cpu')
      })
    )
    await manager.start(opts)
    expect(manager.activeModelId()).toBe('m')
    const ctx = { runtime: manager, workspace: workspaceStandIn() } as unknown as AppContext
    // The reap's SIGKILL; the child's exit event comes from the OS in a later turn of the event loop.
    await new Promise<void>((reaped) =>
      emergencyLock(ctx, {
        detachVaultKey: () => undefined,
        killSidecarChildren: () =>
          setImmediate(() => {
            children[0].emit('exit', null, 'SIGKILL')
            reaped()
          }),
        log: { error: () => undefined, info: () => undefined }
      })
    )
    await Promise.resolve()
    expect(crashes).toEqual([])
    expect(manager.activeModelId()).toBeNull()
  })
})

// #1012 code review round 6: a library whose bytes differ from its marker (a copy cut short, bit-rot) is
// refused on EVERY rung of the walk — the rungs share one engine copy, and the verdict is cached. Before,
// each rung threw the plain integrity error, the GPU rung and the CPU control matched (`integrity`), and
// the ladder blamed the MODEL and latched it for the session. Now each rung is an engine refusal: the
// engine is named (the "Install again" verdict), neither the GPU nor the model. The REAL LlamaServer runs
// the REAL verifier on a real copy; only the spawn / fetch / port seams are injected.
describe('#1012 — a walk whose engine copy has a changed library blames neither the model nor the GPU', () => {
  it('every rung refused as damaged engine files: the engine is named, no GPU failure, no model latch', async () => {
    initBinaryVerification(false) // as packaged: the real pre-spawn verifier runs
    try {
      const bin = await binaryWithMarker('llama-server.exe', 'library-changed')
      const { spawn, children } = fakeSpawn()
      const gpuFailures: string[] = []
      const modelFailures: string[] = []
      const engineProblems: EngineProblem[] = []
      const factory = createSelectingRuntimeFactory({
        rootPath: '/root',
        resolveBin: () => bin,
        modelExists: () => true,
        makeLlama: (o, binPath, rung) =>
          createLlamaRuntime(o, {
            binPath,
            extraArgs: rung?.extraArgs,
            onUnexpectedExit: rung?.onUnexpectedExit,
            spawn,
            fetchImpl: healthOkFetch,
            findPort: async () => 50_000,
            healthIntervalMs: 1
          }),
        onModelLoadFailure: (_o, reason) => modelFailures.push(reason),
        onEngineCannotRun: (_o, problem) => engineProblems.push(problem),
        gpu: {
          getGpuMode: () => 'auto',
          probeDevices: async () => [RTX],
          resolveCpuBin: () => null,
          onGpuFailure: (reason) => gpuFailures.push(reason)
        }
      })
      const runtime = factory(opts)
      await runtime.start()
      expect(children).toHaveLength(0) // no rung spawned the changed copy
      expect(runtime.backend).toBe('mock')
      expect(engineProblems).toEqual([expect.objectContaining({ family: 'llama_cpp', reason: 'files-damaged' })])
      expect(modelFailures).toEqual([])
      expect(gpuFailures).toEqual([])
      expect(modelLoadLatchReason('m')).toBeNull()
    } finally {
      verifierInert()
      resetEngineProblemsForTest()
    }
  })
})

// #1102: another program holds one of the engine's libraries when a model starts, after the session's check said `ok`.
// The loader ends every rung with 0xC0000043, which read as "the GPU rung and its CPU control died alike": the MODEL was
// blamed and latched for the session. The REAL LlamaServer over a real copy, as above; the second start is the next
// "Use this model" in the same session, with the file free again.
describe('#1102 — an engine library held by another program blames neither the model nor the GPU', () => {
  it('the files-unreadable notice and no latch; once the file is free the same session starts the model', async () => {
    initBinaryVerification(false)
    try {
      const bin = await binaryWithMarker('llama-server.exe', 'ok')
      let held = true
      let spawns = 0
      const spawn = (): ChildProcessLike => {
        spawns++
        const child = new FakeServerChild()
        if (held) {
          queueMicrotask(() => {
            child.emit('exit', 0xc0000043, null)
            child.emit('close', 0xc0000043, null)
          })
        }
        return child
      }
      const fetchImpl = (async (url: string | URL) =>
        held ? ({ ok: false, status: 503 } as Response) : healthOkFetch(url)) as typeof fetch
      const told: string[] = []
      const factory = createSelectingRuntimeFactory({
        rootPath: '/root',
        resolveBin: () => bin,
        modelExists: () => true,
        makeLlama: (o, binPath, rung) =>
          createLlamaRuntime(o, {
            binPath,
            extraArgs: rung?.extraArgs,
            onUnexpectedExit: rung?.onUnexpectedExit,
            spawn,
            fetchImpl,
            findPort: async () => 50_000,
            healthIntervalMs: 1
          }),
        onModelLoadFailure: () => told.push('model'),
        onEngineCannotRun: () => told.push('engine'),
        onEngineFilesUnreadable: () => told.push('files unreadable'),
        gpu: {
          getGpuMode: () => 'auto',
          probeDevices: async () => [RTX],
          resolveCpuBin: () => null,
          onGpuFailure: () => told.push('gpu')
        }
      })
      const first = factory(opts)
      await first.start()
      expect(first.backend).toBe('mock')
      expect(told).toEqual(['files unreadable'])
      expect(modelLoadLatchReason('m')).toBeNull()

      held = false
      const spawnsWhileHeld = spawns
      const second = factory(opts)
      await second.start()
      expect(second.backend).toBe('gpu')
      expect(spawns).toBe(spawnsWhileHeld + 1)
      expect(told).toEqual(['files unreadable'])
    } finally {
      verifierInert()
      resetEngineProblemsForTest()
    }
  })
})

// #1026: the check before the start keeps its `ok` for the session, and after an engine install it runs at once. When a
// security program takes a library of that fresh copy later, the loader refuses the program, which reads as the refusal of
// a WHOLE fresh copy: on Windows the Visual C++ sentence, and no reinstall until the app restarts. A refusal over the
// engine's own files now drops the kept `ok`, so the same start's next rung reads the copy again. The REAL LlamaServer
// over the REAL verifier, as above. The refusal is glibc's line, which the classifier reads on every system: Windows'
// 0xC0000135 would need the Visual C++ runtime on the machine that runs this.
describe('#1026 — an engine library taken after the session’s check', () => {
  const LIBRARY_GONE = {
    exit: 127,
    stderr: 'llama-server: error while loading shared libraries: libggml-base.so: cannot open shared object file: No such file or directory\n'
  }
  function ladderOver(bin: string, refuses: () => boolean, refusal: { exit: number; stderr: string } = LIBRARY_GONE) {
    let spawns = 0
    const spawn = (): ChildProcessLike => {
      spawns++
      const child = new FakeServerChild()
      if (refuses()) {
        queueMicrotask(() => {
          child.stderr.emit('data', refusal.stderr)
          child.emit('exit', refusal.exit, null)
          child.emit('close', refusal.exit, null)
        })
      }
      return child
    }
    const factory = createSelectingRuntimeFactory({
      rootPath: '/root',
      resolveBin: () => bin,
      modelExists: () => true,
      makeLlama: (o, binPath, rung) =>
        createLlamaRuntime(o, {
          binPath,
          extraArgs: rung?.extraArgs,
          onUnexpectedExit: rung?.onUnexpectedExit,
          spawn,
          fetchImpl: (async (url: string | URL) => (refuses() ? ({ ok: false, status: 503 } as Response) : healthOkFetch(url))) as typeof fetch,
          findPort: async () => 50_000,
          healthIntervalMs: 1
        }),
      gpu: { getGpuMode: () => 'auto', probeDevices: async () => [RTX], resolveCpuBin: () => null }
    })
    return { factory, spawn, spawns: () => spawns }
  }

  it('the same start says a file is missing and offers the reinstall, and so does "Check again"', async () => {
    initBinaryVerification(false)
    try {
      const bin = await binaryWithMarker('llama-server.exe', 'missing')
      restoreEngineLibrary(bin) // the whole copy, as the install left it
      engineInstalled('llama_cpp', [bin])
      expect(await verifyBinaryBeforeSpawn(bin)).toBe('ok')

      takeEngineLibrary(bin)
      const { factory, spawn, spawns } = ladderOver(bin, () => true)
      const runtime = factory(opts)
      await runtime.start()
      const shown = (): unknown => {
        const problem = engineProblemFor('llama_cpp')
        return problem && { text: engineProblemCopy(problem, { reinstall: true }).key, reinstall: engineProblemOffersReinstall(problem) }
      }
      expect(shown()).toEqual({ text: 'models.engineProblem.filesMissingAfterInstall', reinstall: true })
      expect(spawns()).toBe(1) // the next rung read the copy again and did not start it

      expect(await checkProgramLoads('llama_cpp', bin, ['--version'], { spawn })).toBe('refused')
      expect(shown()).toEqual({ text: 'models.engineProblem.filesMissingAfterInstall', reinstall: true })
      expect(spawns()).toBe(1)
    } finally {
      verifierInert()
      resetEngineProblemsForTest()
    }
  })

  it('an engine that starts is not read again: the next start goes by the session’s first check', async () => {
    initBinaryVerification(false)
    try {
      const bin = await binaryWithMarker('llama-server.exe', 'ok')
      const { factory, spawns } = ladderOver(bin, () => false)
      const first = factory(opts)
      await first.start()
      writeFileSync(bin, 'other bytes') // a second hash of the copy would refuse it
      const second = factory(opts)
      await second.start()
      expect(second.backend).toBe('gpu')
      expect(spawns()).toBe(2)
    } finally {
      verifierInert()
      resetEngineProblemsForTest()
    }
  })

  // The two limits of the drop: only a refusal over the engine's own files, and only when the program was started.
  it('a refusal that is not over the engine’s files (Windows security) keeps the ok: the next start is not a new check', async () => {
    initBinaryVerification(false)
    try {
      const bin = await binaryWithMarker('llama-server.exe', 'ok')
      const { factory, spawns } = ladderOver(bin, () => true, { exit: 0xc0000022, stderr: '' })
      await factory(opts).start()
      expect(engineProblemFor('llama_cpp')).toMatchObject({ reason: 'blocked' })
      expect(spawns()).toBe(2) // both rungs
      writeFileSync(bin, 'other bytes') // a second hash of the copy would refuse it before the start
      await factory(opts).start()
      expect(engineProblemFor('llama_cpp')).toMatchObject({ reason: 'blocked' })
      expect(spawns()).toBe(4)
    } finally {
      verifierInert()
      resetEngineProblemsForTest()
    }
  })

  it('a changed file the check itself refused stays refused for the session, also once it is put back', async () => {
    initBinaryVerification(false)
    try {
      const bin = await binaryWithMarker('llama-server.exe', 'library-changed')
      const { factory, spawns } = ladderOver(bin, () => false)
      await factory(opts).start()
      restoreEngineLibrary(bin)
      const second = factory(opts)
      await second.start()
      expect(second.backend).toBe('mock')
      expect(engineProblemFor('llama_cpp')).toMatchObject({ reason: 'files-damaged', exit: 'not started' })
      expect(spawns()).toBe(0)
    } finally {
      verifierInert()
      resetEngineProblemsForTest()
    }
  })
})
