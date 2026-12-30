import { describe, it, expect, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { initBinaryVerification } from '../../src/main/services/binary-verifier'
import { LlamaServer, type ChildProcessLike, type SpawnFn } from '../../src/main/services/runtime/sidecar'
import { probeGpuDevices } from '../../src/main/services/runtime/gpu'
import { createWhisperCliTranscriber } from '../../src/main/services/transcriber'
import { checkProgramLoads } from '../../src/main/services/engine-health'
import { KiwixServer } from '../../src/main/services/zim/serve'
import { kiwixManageAdd } from '../../src/main/services/zim/tools'
import { engineProblemFor, resetEngineProblemsForTest } from '../../src/main/services/runtime/engine-load'
import { engineProblemOffersReinstall } from '../../src/shared/engine-problem'
import { binaryWithMarker, verifierInert, type MarkerVerdict } from '../helpers/binary-fixtures'

// TEST-2 (full-audit-2026-06-29, Phase 3): the binary-verifier verdict/cache matrix is well unit-
// tested (binary-verifier.test.ts). A seam test that injects a fake verdict (`verify: () => 'mismatch'`)
// proves only "IF the verifier says mismatch the seam refuses", NOT that the seam is still WIRED to
// the REAL verifier: a regression that silently stopped calling `verifyBinaryBeforeSpawn` before a
// spawn would redden none of them — the supply-chain control (vuln-scan-2026-06-21 item B) could be
// fully correct and fully unwired.
//
// So this file drives the REAL `verifyBinaryBeforeSpawn` end-to-end at the spawn seams:
// `LlamaServer.start`, the GPU `--list-devices` probe, the `whisper-cli` spawn, the #530
// "Check again" engine check (`checkProgramLoads`), and the knowledge packs' `kiwix-serve` and
// `kiwix-manage` (#656). PACKAGED enforcement ON
// (`initBinaryVerification(false)`) + a real on-disk install marker whose recorded hash does NOT
// match the binary's bytes → each seam must REFUSE to spawn (no child created). They
// deliberately do NOT inject a seam's `verify` option — the wiring IS the point. The
// LlamaServer seam's positive controls run through the real verifier too: a matching marker (`ok`)
// and a legacy, hash-less marker (`skip-legacy`, security-model.md §3's non-breaking rollout). The
// injected-verdict copies in sidecar.test.ts (LlamaServer) and transcriber.test.ts (whisper-cli) were
// retired for these, and neither seam takes a verifier option any more; nor do the kiwix seams.
//
// TEETH: delete the `verifyBinaryBeforeSpawn`/`verify` call at a seam → the spawn proceeds (`calls` non-empty /
// the refusal vanishes) → the matching test reddens. The matching-marker positive control proves the
// refusal is genuinely the hash mismatch, not an always-refuse harness artefact.

afterEach(() => {
  verifierInert()
  resetEngineProblemsForTest()
})

// ---- LlamaServer.start seam (chat / embedder / reranker / vision all funnel here) -----

class FakeLlamaChild extends EventEmitter implements ChildProcessLike {
  pid = 4242
  killed = false
  kill(): boolean {
    this.killed = true
    queueMicrotask(() => this.emit('exit', 0, null))
    return true
  }
}
function recordingLlamaSpawn(): { spawn: SpawnFn; calls: string[][]; child: FakeLlamaChild } {
  const calls: string[][] = []
  const child = new FakeLlamaChild()
  const spawn: SpawnFn = (_command, args) => {
    calls.push(args)
    return child
  }
  return { spawn, calls, child }
}
const healthyFetch = (): typeof fetch =>
  (async () => ({ ok: true, status: 200, json: async () => ({ status: 'ok' }) }) as Response) as typeof fetch

/** A piped-stdout fake child for the GPU probe seam (mirrors gpu.test.ts's FakeProbeChild). */
class FakeProbeChild extends EventEmitter implements ChildProcessLike {
  pid = 7
  killed = false
  stdout = new EventEmitter()
  kill(): boolean {
    this.killed = true
    return true
  }
}

describe('TEST-2 — spawn seams refuse a hash-mismatched binary through the REAL verifier', () => {
  it('LlamaServer.start REFUSES a tampered binary (no child ever spawned)', async () => {
    initBinaryVerification(false) // packaged build → enforcement ON
    const bin = await binaryWithMarker('llama-server.exe', 'mismatch')
    const { spawn, calls } = recordingLlamaSpawn()
    const server = new LlamaServer({
      binPath: bin,
      modelPath: '/m.gguf',
      contextTokens: 2048,
      spawn,
      fetchImpl: healthyFetch(),
      findPort: async () => 51000,
      healthIntervalMs: 1
      // NB: LlamaServer has no verifier seam: it always calls the REAL verifyBinaryBeforeSpawn.
    })
    // #1012 code review round 6: a changed file is the engine's own files damaged — the typed error the
    // ladder walks on from (no GPU hold, no model blame) and the verdict the "Install again" offer reads.
    // (Before, the plain integrity error matched on every rung, and the ladder blamed the model.)
    await expect(server.start()).rejects.toMatchObject({
      name: 'EngineCannotRunError',
      problem: { family: 'llama_cpp', reason: 'files-damaged' }
    })
    expect(engineProblemFor('llama_cpp')).toMatchObject({ reason: 'files-damaged' })
    expect(calls).toHaveLength(0) // the real verifier blocked the spawn before any port/child
  })

  it.each<[string, MarkerVerdict]>([
    ['the marker records the true hash (ok)', 'ok'],
    // security-model.md §3 "non-breaking rollout": a packaged legacy drive still launches.
    ['no marker records a hash — a legacy drive (skip-legacy)', 'legacy']
  ])('LlamaServer.start PROCEEDS through the real verifier: %s (positive control)', async (_label, verdict) => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', verdict)
    const { spawn, calls } = recordingLlamaSpawn()
    const server = new LlamaServer({
      binPath: bin,
      modelPath: '/m.gguf',
      contextTokens: 2048,
      spawn,
      fetchImpl: healthyFetch(),
      findPort: async () => 51001,
      healthIntervalMs: 1
    })
    await server.start()
    expect(calls).toHaveLength(1) // the real verifier let the spawn through — so the refusal above is real
    await server.stop()
  })

  // ---- GPU --list-devices probe seam ------------------------------------------------

  it('the GPU probe REFUSES a tampered binary (no answer, never "no GPU"; no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'mismatch')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      // If (wrongly) spawned, settle fast so a neutered teeth-check terminates instead of hanging.
      queueMicrotask(() => child.emit('close', 0))
      return child
    }
    const devices = await probeGpuDevices(bin, { spawn, timeoutMs: 200 })
    // #1012 round 6: no answer (`[]` was saved as "no graphics card"), and the engine-files verdict.
    expect(devices).toBeNull()
    expect(engineProblemFor('llama_cpp')).toMatchObject({ reason: 'files-damaged' })
    expect(calls).toHaveLength(0) // …and the real verifier blocked the probe spawn entirely
  })

  // ---- #530 "Check again" engine check seam (engine-health.ts checkProgramLoads) ------------

  it('the engine check REFUSES to launch a tampered binary (refused: the verdict stands; no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'mismatch')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('close', 0, null)) // if (wrongly) spawned, settle fast
      return child
    }
    // NB: no `verify` → checkProgramLoads falls back to the REAL verifyBinaryBeforeSpawn, as
    // recheckEngines(ctx) calls it in production.
    // #1012 round 6: as a missing file — refused, the engine-files verdict recorded (was `unchecked`).
    expect(await checkProgramLoads('llama_cpp', bin, ['--version'], { spawn, timeoutMs: 200 })).toBe('refused')
    expect(engineProblemFor('llama_cpp')).toMatchObject({ reason: 'files-damaged' })
    expect(calls).toHaveLength(0)
  })

  // ---- whisper-cli spawn seam -------------------------------------------------------

  it('WhisperCliTranscriber.transcribe REFUSES a tampered whisper-cli (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('whisper-cli.exe', 'mismatch')
    const workDir = mkdtempSync(join(tmpdir(), 'hilbertraum-verify-spawn-work-'))
    let spawned = false
    const transcriber = createWhisperCliTranscriber({
      id: 'whisper-small-multilingual',
      binPath: bin,
      modelPath: '/m/ggml-small.bin',
      spawnImpl: (_cmd: string, _args: string[], _o: SpawnOptions): ChildProcess => {
        spawned = true
        const child = new EventEmitter() as unknown as ChildProcess
        // If (wrongly) spawned, settle fast so a neutered teeth-check fails by name instead of hanging.
        queueMicrotask(() => child.emit('close', 0, null))
        return child
      }
      // NB: WhisperCliTranscriber has no verifier seam: it always calls the REAL verifyBinaryBeforeSpawn.
    })
    // #1012 round 6: the voice engine's own files damaged — the typed error and the reinstall verdict.
    await expect(transcriber.transcribe('/audio/meeting.mp3', { workDir })).rejects.toMatchObject({
      name: 'EngineCannotRunError',
      problem: { family: 'whisper_cpp', reason: 'files-damaged' }
    })
    expect(engineProblemFor('whisper_cpp')).toMatchObject({ reason: 'files-damaged' })
    expect(spawned).toBe(false) // the real verifier blocked the whisper spawn
  })

  // ---- Knowledge packs: kiwix-serve and kiwix-manage (#656) ---------------------------

  it('KiwixServer.ensureStarted REFUSES a tampered kiwix-serve (no port, no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-serve.exe', 'mismatch')
    const { spawn, calls } = recordingLlamaSpawn()
    let ports = 0
    const server = new KiwixServer({
      binPath: bin,
      spawn,
      findPort: async () => {
        ports++
        return 51002
      },
      probe: async () => true,
      allocateGeneration: () => 1,
      healthIntervalMs: 1
      // NB: KiwixServer has no verifier seam: it always calls the REAL verifyBinaryBeforeSpawn.
    })
    await expect(server.ensureStarted({ libraryXmlPath: join(tmpdir(), 'library.1.xml') })).rejects.toThrow(
      /^kiwix-serve failed pre-spawn integrity verification$/
    )
    expect(calls).toHaveLength(0)
    expect(ports).toBe(0) // refused before a port was even taken
  })

  it('kiwixManageAdd REFUSES a tampered kiwix-manage (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-manage.exe', 'mismatch')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('exit', 0, null)) // if (wrongly) spawned, settle fast
      return child
    }
    // NB: kiwixManageAdd has no verifier seam: it always calls the REAL verifyBinaryBeforeSpawn.
    await expect(
      kiwixManageAdd(bin, join(tmpdir(), 'library.xml'), join(tmpdir(), 'pack.zim'), spawn, { timeoutMs: 200 })
    ).rejects.toMatchObject({ name: 'KiwixManageError', kind: 'verify', childState: 'not-spawned' })
    expect(calls).toHaveLength(0)
  })
})

// #1012 code review round 6: a LIBRARY whose bytes differ from the recorded ones (a copy cut short, bit-rot)
// is refused like a changed program — and offered for reinstall: on master the same damaged DLL reached
// the OS loader and got the files-damaged verdict; with the whole copy hashed it must not lose that offer.
describe('#1012 — a changed library through the REAL verifier', () => {
  it('LlamaServer.start refuses it with the engine-files verdict that offers "Install again" (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'library-changed')
    const { spawn, calls } = recordingLlamaSpawn()
    const server = new LlamaServer({
      binPath: bin,
      modelPath: '/m.gguf',
      contextTokens: 2048,
      spawn,
      fetchImpl: healthyFetch(),
      findPort: async () => 51006,
      healthIntervalMs: 1
    })
    await expect(server.start()).rejects.toMatchObject({ name: 'EngineCannotRunError' })
    const problem = engineProblemFor('llama_cpp')
    expect(problem).toMatchObject({ family: 'llama_cpp', reason: 'files-damaged' })
    expect(problem && engineProblemOffersReinstall(problem)).toBe(true)
    expect(calls).toHaveLength(0)
  })
})

// #1012: the marker records a file that is not on the disk (an antivirus quarantine, a copy cut short).
// That is no tamper: the two engines refuse the start and record the "engine files damaged" verdict the
// #532 "Install again" offer reads (a start that went ahead and ran would drop that verdict at once). The
// knowledge-pack tools have no such repair: they refuse a missing program or library like the engines
// (review R-1, R-6) and start when only another file is missing (owner call on #1012).
describe('#1012 — spawn seams and a copy missing a file its marker records, through the REAL verifier', () => {
  const engineFilesDamaged = { reason: 'files-damaged' }

  it('LlamaServer.start REFUSES it with the engine-files verdict (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'missing')
    const { spawn, calls } = recordingLlamaSpawn()
    const server = new LlamaServer({
      binPath: bin,
      modelPath: '/m.gguf',
      contextTokens: 2048,
      spawn,
      fetchImpl: healthyFetch(),
      findPort: async () => 51003,
      healthIntervalMs: 1
    })
    // The typed refusal the start ladder walks on from (next rung), blaming neither the GPU nor the model.
    await expect(server.start()).rejects.toMatchObject({
      name: 'EngineCannotRunError',
      problem: { family: 'llama_cpp', ...engineFilesDamaged }
    })
    expect(engineProblemFor('llama_cpp')).toMatchObject(engineFilesDamaged)
    expect(calls).toHaveLength(0)
  })

  it('the GPU probe answers unknown (null, never "no GPU") and records the verdict (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'missing')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('close', 0)) // if (wrongly) spawned, settle fast
      return child
    }
    expect(await probeGpuDevices(bin, { spawn, timeoutMs: 200 })).toBeNull()
    expect(engineProblemFor('llama_cpp')).toMatchObject(engineFilesDamaged)
    expect(calls).toHaveLength(0)
  })

  it('the engine check ("Check again") still finds it refused (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'missing')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('close', 0, null)) // if (wrongly) spawned, settle fast
      return child
    }
    expect(await checkProgramLoads('llama_cpp', bin, ['--version'], { spawn, timeoutMs: 200 })).toBe('refused')
    expect(engineProblemFor('llama_cpp')).toMatchObject(engineFilesDamaged)
    expect(calls).toHaveLength(0)
  })

  it('WhisperCliTranscriber.transcribe REFUSES it with the voice engine’s verdict (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('whisper-cli.exe', 'missing')
    const workDir = mkdtempSync(join(tmpdir(), 'hilbertraum-verify-spawn-work-'))
    let spawned = false
    const transcriber = createWhisperCliTranscriber({
      id: 'whisper-small-multilingual',
      binPath: bin,
      modelPath: '/m/ggml-small.bin',
      spawnImpl: (_cmd: string, _args: string[], _o: SpawnOptions): ChildProcess => {
        spawned = true
        const child = new EventEmitter() as unknown as ChildProcess
        queueMicrotask(() => child.emit('close', 0, null)) // if (wrongly) spawned, settle fast
        return child
      }
    })
    await expect(transcriber.transcribe('/audio/meeting.mp3', { workDir })).rejects.toMatchObject({
      name: 'EngineCannotRunError',
      problem: { family: 'whisper_cpp', ...engineFilesDamaged }
    })
    expect(engineProblemFor('whisper_cpp')).toMatchObject(engineFilesDamaged)
    expect(spawned).toBe(false)
  })

  // Review R-1: a missing LIBRARY is looked for elsewhere by the OS loader — the kiwix children start in
  // the knowledge-pack library's folder, where a planted copy would be found — so it stops kiwix too.
  it('KiwixServer.ensureStarted REFUSES a copy missing a recorded library (no port, no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-serve.exe', 'missing')
    const { spawn, calls } = recordingLlamaSpawn()
    let ports = 0
    const server = new KiwixServer({
      binPath: bin,
      spawn,
      findPort: async () => {
        ports++
        return 51004
      },
      probe: async () => true,
      allocateGeneration: () => 1,
      healthIntervalMs: 1
    })
    // Code review round 3: its own kind and message — a missing file is no tamper.
    await expect(server.ensureStarted({ libraryXmlPath: join(tmpdir(), 'library.1.xml') })).rejects.toMatchObject({
      name: 'KiwixServeStartError',
      kind: 'files',
      message: 'kiwix-serve was not started: a file of its install is missing, or its install record is damaged'
    })
    expect(calls).toHaveLength(0)
    expect(ports).toBe(0)
  })

  // Owner call on #1012: the knowledge-pack tools have no in-app repair, so a missing file the program
  // never loads (a tool the app never runs, such as `kiwix-search`) is logged and the program starts.
  it('kiwixManageAdd still runs kiwix-manage when only a program it never loads is missing', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-manage.exe', 'missing-other')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('exit', 0, null))
      return child
    }
    await expect(
      kiwixManageAdd(bin, join(tmpdir(), 'library.xml'), join(tmpdir(), 'pack.zim'), spawn, { timeoutMs: 200 })
    ).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
  })

  // Code review round 7: the engines are told `missing-other` with nothing hashed (they refuse it anyway).
  // The kiwix seams start on it, so they ask for the hash: a changed library must not hide behind an
  // unused file that is gone.
  it('KiwixServer.ensureStarted REFUSES a changed library even while an unused file is missing (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-serve.exe', 'missing-other-library-changed')
    const { spawn, calls } = recordingLlamaSpawn()
    const server = new KiwixServer({
      binPath: bin,
      spawn,
      findPort: async () => 51005,
      probe: async () => true,
      allocateGeneration: () => 1,
      healthIntervalMs: 1
    })
    await expect(server.ensureStarted({ libraryXmlPath: join(tmpdir(), 'library.1.xml') })).rejects.toThrow(
      /^kiwix-serve failed pre-spawn integrity verification$/
    )
    expect(calls).toHaveLength(0)
  })

  it('kiwixManageAdd REFUSES a changed library even while an unused file is missing (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-manage.exe', 'missing-other-library-changed')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('exit', 0, null)) // if (wrongly) spawned, settle fast
      return child
    }
    await expect(
      kiwixManageAdd(bin, join(tmpdir(), 'library.xml'), join(tmpdir(), 'pack.zim'), spawn, { timeoutMs: 200 })
    ).rejects.toMatchObject({ name: 'KiwixManageError', kind: 'verify', childState: 'not-spawned' })
    expect(calls).toHaveLength(0)
  })

  // Review R-6: the spawned program itself gone (quarantined) is refused before the spawn, as before #1012.
  it('kiwixManageAdd REFUSES when kiwix-manage itself is gone (not spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-manage.exe', 'program-gone')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('exit', 0, null)) // if (wrongly) spawned, settle fast
      return child
    }
    await expect(
      kiwixManageAdd(bin, join(tmpdir(), 'library.xml'), join(tmpdir(), 'pack.zim'), spawn, { timeoutMs: 200 })
    ).rejects.toMatchObject({ name: 'KiwixManageError', kind: 'files', childState: 'not-spawned' }) // no tamper
    expect(calls).toHaveLength(0)
  })
})

// #1012 review R-2: a recorded file that cannot be READ right now (an antivirus or indexer holding it, a
// denied read) is neither a tamper nor damage. The verifier answers `unreadable` (re-checked on the next
// attempt); no seam records a verdict, the probe gives no answer, and the start fails with a typed error
// the ladder does not count as evidence about the GPU. The read error is real: a folder sits at the
// library's recorded path, so the production `sha256File` read fails with EISDIR (not ENOENT), on every OS.
describe('#1012 — spawn seams and a recorded file that cannot be read, through the REAL verifier', () => {
  it('LlamaServer.start fails with the typed unreadable error: no verdict, no child spawned', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'unreadable')
    const { spawn, calls } = recordingLlamaSpawn()
    const server = new LlamaServer({
      binPath: bin,
      modelPath: '/m.gguf',
      contextTokens: 2048,
      spawn,
      fetchImpl: healthyFetch(),
      findPort: async () => 51005,
      healthIntervalMs: 1
    })
    await expect(server.start()).rejects.toMatchObject({ name: 'EngineFilesUnreadableError' })
    expect(engineProblemFor('llama_cpp')).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('the GPU probe gives no answer (null, never "no GPU" for the session): no verdict, no child spawned', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'unreadable')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('close', 0)) // if (wrongly) spawned, settle fast
      return child
    }
    expect(await probeGpuDevices(bin, { spawn, timeoutMs: 200 })).toBeNull()
    expect(engineProblemFor('llama_cpp')).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('WhisperCliTranscriber.transcribe fails with the typed unreadable error: no verdict, no child spawned', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('whisper-cli.exe', 'unreadable')
    const workDir = mkdtempSync(join(tmpdir(), 'hilbertraum-verify-spawn-work-'))
    let spawned = false
    const transcriber = createWhisperCliTranscriber({
      id: 'whisper-small-multilingual',
      binPath: bin,
      modelPath: '/m/ggml-small.bin',
      spawnImpl: (_cmd: string, _args: string[], _o: SpawnOptions): ChildProcess => {
        spawned = true
        const child = new EventEmitter() as unknown as ChildProcess
        queueMicrotask(() => child.emit('close', 0, null)) // if (wrongly) spawned, settle fast
        return child
      }
    })
    await expect(transcriber.transcribe('/audio/meeting.mp3', { workDir })).rejects.toMatchObject({
      name: 'EngineFilesUnreadableError'
    })
    expect(engineProblemFor('whisper_cpp')).toBeNull()
    expect(spawned).toBe(false)
  })
})

// #1102: another program (an antivirus scan, a backup) takes hold of an engine file after the session's check said `ok`.
// Windows then ends the start itself: exit 0xC0000043 when a library is held, the spawn error EBUSY (thrown by Node) when
// it is the program (both measured 2026-12-26). That is the `unreadable` of the rows above met a moment later, so each
// seam answers as it does there, and the kept `ok` is dropped. The last lines of each row prove the drop: the program's
// bytes change, and the next attempt refuses them instead of spawning on the old verdict.
describe('#1102 — spawn seams and an engine file held after its check, through the REAL verifier', () => {
  const LIBRARY_HELD = 0xc0000043
  const programHeld = (): Error => Object.assign(new Error('spawn EBUSY'), { code: 'EBUSY', syscall: 'spawn' })

  it.each(['library', 'program'])('LlamaServer.start, a held %s: the typed unreadable error, no verdict, the next start checks again', async (held) => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'ok')
    let spawns = 0
    const server = new LlamaServer({
      binPath: bin,
      modelPath: '/m.gguf',
      contextTokens: 2048,
      spawn: () => {
        spawns++
        if (held === 'program') throw programHeld()
        const child = new FakeLlamaChild()
        queueMicrotask(() => child.emit('exit', LIBRARY_HELD, null))
        return child
      },
      fetchImpl: (async () => ({ ok: false, status: 503 }) as Response) as typeof fetch,
      findPort: async () => 51006,
      healthIntervalMs: 1
    })
    await expect(server.start()).rejects.toMatchObject({ name: 'EngineFilesUnreadableError' })
    expect(engineProblemFor('llama_cpp')).toBeNull()
    writeFileSync(bin, 'other bytes')
    await expect(server.start()).rejects.toMatchObject({ name: 'EngineCannotRunError' })
    expect(spawns).toBe(1)
  })

  it.each(['library', 'program'])('the GPU probe, a held %s: no answer, no verdict, the next probe checks again', async (held) => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'ok')
    let spawns = 0
    const spawn: SpawnFn = () => {
      spawns++
      if (held === 'program') throw programHeld()
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('close', LIBRARY_HELD, null))
      return child
    }
    expect(await probeGpuDevices(bin, { spawn })).toBeNull()
    expect(engineProblemFor('llama_cpp')).toBeNull()
    writeFileSync(bin, 'other bytes')
    expect(await probeGpuDevices(bin, { spawn })).toBeNull()
    expect(spawns).toBe(1)
  })

  it.each(['library', 'program'])('the engine check ("Check again"), a held %s: unchecked, never "loads"; the next one checks again', async (held) => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'ok')
    let spawns = 0
    const spawn: SpawnFn = () => {
      spawns++
      if (held === 'program') throw programHeld()
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('close', LIBRARY_HELD, null))
      return child
    }
    expect(await checkProgramLoads('llama_cpp', bin, ['--version'], { spawn })).toBe('unchecked')
    expect(engineProblemFor('llama_cpp')).toBeNull()
    writeFileSync(bin, 'other bytes')
    expect(await checkProgramLoads('llama_cpp', bin, ['--version'], { spawn })).toBe('refused')
    expect(spawns).toBe(1)
  })

  it.each(['library', 'program'])('WhisperCliTranscriber.transcribe, a held %s: the typed unreadable error, no verdict, the next call checks again', async (held) => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('whisper-cli.exe', 'ok')
    const workDir = mkdtempSync(join(tmpdir(), 'hilbertraum-verify-spawn-work-'))
    let spawns = 0
    const transcriber = createWhisperCliTranscriber({
      id: 'whisper-small-multilingual',
      binPath: bin,
      modelPath: '/m/ggml-small.bin',
      spawnImpl: (_cmd: string, _args: string[], _o: SpawnOptions): ChildProcess => {
        spawns++
        if (held === 'program') throw programHeld()
        const child = new EventEmitter() as unknown as ChildProcess
        queueMicrotask(() => child.emit('close', LIBRARY_HELD, null))
        return child
      }
    })
    const transcribe = (): Promise<unknown> => transcriber.transcribe('/audio/meeting.mp3', { workDir })
    await expect(transcribe()).rejects.toMatchObject({ name: 'EngineFilesUnreadableError' })
    expect(engineProblemFor('whisper_cpp')).toBeNull()
    writeFileSync(bin, 'other bytes')
    await expect(transcribe()).rejects.toMatchObject({ name: 'EngineCannotRunError' })
    expect(spawns).toBe(1)
  })
})

// #1028: an install marker that is there but cut short (an interrupted copy) used to read as no marker at all — a
// hand-placed bundle, `skip-legacy` — and every seam started the program unchecked. The verifier now answers
// `marker-damaged`. The engines refuse it through the same `isDamagedFilesVerdict` as a missing file (the rows above
// hold the probe, whisper-cli and "Check again" to that helper), so one engine row stands for them; the knowledge-pack
// tools test each verdict by name, so each of their two seams has its own row (owner call 2026-11-23: refused like a
// missing program or library, with their `files` kind).
describe('#1028 — spawn seams and an install marker cut short, through the REAL verifier', () => {
  it('LlamaServer.start REFUSES it with the engine-files verdict that offers "Install again" (no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('llama-server.exe', 'marker-cut-short')
    const { spawn, calls } = recordingLlamaSpawn()
    const server = new LlamaServer({
      binPath: bin,
      modelPath: '/m.gguf',
      contextTokens: 2048,
      spawn,
      fetchImpl: healthyFetch(),
      findPort: async () => 51006,
      healthIntervalMs: 1
    })
    await expect(server.start()).rejects.toMatchObject({
      name: 'EngineCannotRunError',
      problem: { family: 'llama_cpp', reason: 'files-damaged', exit: 'not started' }
    })
    const problem = engineProblemFor('llama_cpp')
    expect(problem !== null && engineProblemOffersReinstall(problem)).toBe(true)
    expect(calls).toHaveLength(0)
  })

  it('KiwixServer.ensureStarted REFUSES it with its files kind (no port, no child spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-serve.exe', 'marker-cut-short')
    const { spawn, calls } = recordingLlamaSpawn()
    let ports = 0
    const server = new KiwixServer({
      binPath: bin,
      spawn,
      findPort: async () => {
        ports++
        return 51007
      },
      probe: async () => true,
      allocateGeneration: () => 1,
      healthIntervalMs: 1
    })
    await expect(server.ensureStarted({ libraryXmlPath: join(tmpdir(), 'library.1.xml') })).rejects.toMatchObject({
      name: 'KiwixServeStartError',
      kind: 'files',
      message: 'kiwix-serve was not started: a file of its install is missing, or its install record is damaged'
    })
    expect(calls).toHaveLength(0)
    expect(ports).toBe(0)
  })

  it('kiwixManageAdd REFUSES it with its files kind (not spawned)', async () => {
    initBinaryVerification(false)
    const bin = await binaryWithMarker('kiwix-manage.exe', 'marker-cut-short')
    const calls: string[][] = []
    const spawn: SpawnFn = (_command, args) => {
      calls.push(args)
      const child = new FakeProbeChild()
      queueMicrotask(() => child.emit('exit', 0, null)) // if (wrongly) spawned, settle fast
      return child
    }
    await expect(
      kiwixManageAdd(bin, join(tmpdir(), 'library.xml'), join(tmpdir(), 'pack.zim'), spawn, { timeoutMs: 200 })
    ).rejects.toMatchObject({
      name: 'KiwixManageError',
      kind: 'files',
      childState: 'not-spawned',
      message: 'kiwix-manage was not started: a file of its install is missing, or its install record is damaged'
    })
    expect(calls).toHaveLength(0)
  })
})
