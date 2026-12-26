import { waitForEngineSpawns } from './spawn-gate'
import { engineChildEnv } from './engine-env'
import { spawn as nodeSpawn } from 'node:child_process'
import type { GpuDevice } from '../../../shared/types'
import { isDamagedFilesVerdict, verifyBinaryBeforeSpawn, type BinaryVerifyResult } from '../binary-verifier'
import { log } from '../logging'
import {
  classifyLoadFailure,
  classifySpawnError,
  clearEngineProblemFor,
  describeExit,
  describeLoadFailure,
  noteEngineFileHeld,
  pathFreeSpawnError,
  reportEngineProblem,
  reportDamagedEngineFiles,
  type LoadFailure
} from './engine-load'
import { guardChildStdio, type ChildProcessLike, type SpawnFn } from './sidecar'

// GPU device probe (architecture.md GPU record §5.1). Spawns the drive's OWN
// `llama-server --list-devices` — an offline, no-model, sub-second subprocess that
// prints ggml's truth about which devices the backend will actually use — and parses
// the output. No new deps, no registry/wmic scraping, no sockets (the probe is a child
// process, NOT a network call; the no-network assertions are untouched).
//
// The probe can prove enumeration only, never stable inference — the start LADDER in
// factory.ts is the actual guarantee; this feeds the UI label, Diagnostics, and the
// conservative classifyProfile bump. Never throws. An exit 0 is an ANSWER — the parsed list, `[]`
// when it names no device ("this machine enumerates no device"). Everything that is not an answer
// resolves `null` (UNKNOWN), which is never cached and never persisted: the kill-timeout (the
// driver never answered, #380), a program the OS loader refused (recorded as the session's engine
// verdict, #530), and since #653 a crash (any other non-zero exit or signal) or a spawn that failed
// for another reason. Only a binary the integrity check refuses still reads `[]`.

/**
 * Kill the probe child after this long; a wedged driver must not stall startup.
 * Generous (10 s, not ~3 s) because a COLD Vulkan driver init under disk load can take
 * that long, and a false-empty probe mislabels a working GPU machine as CPU. Still
 * once per session, off the start's critical path, and a real wedge is still killed.
 *
 * #380: hitting this bound is NOT "no GPU" — the probe resolves `null` ("unknown"), the
 * cache drops the entry so the next caller re-probes, and nothing is persisted. On the
 * #330 round trip a `--list-devices` that normally takes 1.07 s took 7.7 s under the
 * concurrent weight upload; a slower drive would have crossed this bound and stamped a
 * card machine as "None".
 */
const DEFAULT_PROBE_TIMEOUT_MS = 10_000

/**
 * Parse `llama-server --list-devices` stdout. Pure (fixture-tested). Expected lines:
 *
 *   Available devices:
 *     Vulkan0: NVIDIA GeForce RTX 3080 Ti (12300 MiB, 11511 MiB free)
 *
 * Anything not matching the `<Id>: <name> (<total> MiB, <free> MiB free)` shape is
 * ignored, so headers, blank lines, and localized noise cannot break the parse.
 */
export function parseListDevices(stdout: string): GpuDevice[] {
  const devices: GpuDevice[] = []
  for (const raw of stdout.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+):\s+(.+?)\s*\((\d+)\s+MiB,\s+(\d+)\s+MiB free\)\s*$/.exec(raw)
    if (!m) continue
    devices.push({
      id: m[1],
      name: m[2],
      totalMb: Number(m[3]),
      freeMb: Number(m[4])
    })
  }
  return devices
}

// The usefulness rules — `looksIntegrated`, the `GPU_BUMP_MIN_VRAM_MB` gate (5 GiB since #321) and
// `gpuUsefulForProfile` (GPU record §8) — live in `shared/gpu-rules.ts` since the PR #303 audit
// (M8 / N3): the Performance screen must rate a device by the same definition the profile bump
// and the memory class use, and the renderer cannot import this module (it spawns).

export interface GpuProbeDeps {
  /** Injected spawn (the same `SpawnFn` seam the sidecar uses) — tests fake it. */
  spawn?: SpawnFn
  timeoutMs?: number
  /**
   * Re-hash the binary before the probe spawns it (vuln-scan B). Defaults to the shared
   * `verifyBinaryBeforeSpawn`. A copy that fails it is never executed for the probe, which NEVER
   * throws: a changed or missing file resolves `null` (no answer) and records the "engine files
   * damaged" verdict (#1012 code review round 6; a `mismatch` resolved `[]` before), and a file that
   * cannot be read just now resolves `null` with no verdict.
   */
  verify?: (binPath: string) => Promise<BinaryVerifyResult>
  /** #530: the OS the load-failure classifier reports (default `process.platform`). */
  platform?: NodeJS.Platform
  /** #530: the Windows System32 DLL check the classifier consults after a DLL-shaped exit code. */
  systemDllExists?: (dll: string) => boolean
}

/** #530: keep this much of the probe's stderr — enough for the loader's one-line refusal. */
const PROBE_STDERR_MAX = 4000

/**
 * Spawn `<binPath> --list-devices`, parse stdout, and resolve the device list. Bounded
 * by a kill-timeout; NEVER throws/rejects. An exit 0 is the machine's answer: the devices it
 * printed, or `[]` when it printed none (b11146 and b12110 write `(none)` under the header, b9849
 * the header alone), which reads as "no usable GPU". A failed pre-spawn integrity check resolved
 * `[]` too until #1012 (owner call 3, #653: the integrity paths kept `[]`). Since #1012 code review round
 * 6 it resolves `null` and records the engine-files verdict: with the whole copy hashed, a damaged library
 * (a copy cut short) reaches this branch, and `[]` was saved as "no graphics card". A transient read
 * failure (an antivirus lock while hashing) is the verifier's own `unreadable` (review R-2), `null` too.
 *
 * Every other outcome is not an answer and resolves `null` — UNKNOWN. Callers must not read
 * `null` as "no GPU": the session cache drops it (the next caller re-probes),
 * `probeAndPersistGpu` writes nothing (the stored probe stands) and the start ladder labels
 * the rung from this start's own load log instead. The cases:
 *  - the kill-timeout (#380): the driver never answered, under a weight upload say;
 *  - a program the OS loader REFUSED (#530: a missing system library, a system too old, a
 *    missing Windows runtime, a code-integrity block) — the engine never ran, and the refusal
 *    is recorded as the session's engine verdict (`engine-load.ts`);
 *  - #1012: a copy missing a file its install marker records — never spawned, and recorded as
 *    the same "engine files damaged" verdict; and a recorded file that could not be read just now
 *    (`unreadable`) — never spawned, nothing recorded;
 *  - #653: any other non-zero exit or signal (a Vulkan driver crashing during enumeration:
 *    Windows 0xC0000005, a Linux SIGSEGV) and a spawn that failed for any other reason (EMFILE,
 *    EAGAIN, ENOMEM, a POSIX ENOENT or EACCES). Before #653 these resolved `[]`, which was
 *    cached for the session and persisted as "no graphics card": the Performance tile read
 *    "None", the ★ pick and the memory class came from RAM, the #473 card gates switched off,
 *    and a card start was labelled cpu (so a GPU crash took the #599 path, not §5.3);
 *  - #790: an exit 0 whose stdout stream errored: what arrived may be cut short (not known to
 *    happen on a child that started; `guardChildStdio`).
 * Before #380 / #530 the first two were cached and persisted the same way.
 */
export async function probeGpuDevices(binPath: string, deps: GpuProbeDeps = {}): Promise<GpuDevice[] | null> {
  const spawn = deps.spawn ?? ((cmd, args, opts) => nodeSpawn(cmd, args, opts))
  const timeoutMs = deps.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS
  const verify = deps.verify ?? verifyBinaryBeforeSpawn

  // #516: an engine install replacing this folder holds spawns until its swap is over.
  await waitForEngineSpawns('llama_cpp')
  // Refuse a tampered binary. Never throws: a check that throws (only an injected one can) is no answer
  // (T3.12 fix round, R2 m-4: `[]` was kept for the session and saved as "no graphics card").
  let verification: BinaryVerifyResult
  try {
    verification = await verify(binPath)
  } catch {
    return null
  }
  // #1012: a file of the copy is gone (a quarantined `ggml-vulkan.dll` would have answered "no
  // devices" and been persisted as "no graphics card") or changed (code review round 6: `[]` was saved
  // as "no graphics card" the same way): no answer, and the engine-files verdict.
  if (isDamagedFilesVerdict(verification)) {
    reportDamagedEngineFiles('llama_cpp', binPath, deps.platform)
    return null
  }
  // #1012 review R-2: a file could not be read just now — no answer (never "no GPU" for the session).
  if (verification === 'unreadable') return null

  return new Promise<GpuDevice[] | null>((resolve) => {
    /** #653: the probe ran into something other than an answer or a refusal. Logs only; the caller resolves `null`. */
    const logNoAnswer = (detail: string, stderrTail = ''): void => {
      log.warn('The device probe gave no answer; read as unknown, not "no graphics card"', {
        detail,
        ...(stderrTail ? { stderr: stderrTail } : {})
      })
    }
    /** #530: the OS refused the program — log once (local, path included) and record the verdict. */
    const recordRefusal = (failure: LoadFailure, detail: string): void => {
      log.warn('The device probe could not start the AI engine — the operating system refused it', {
        problem: describeLoadFailure(failure),
        binPath,
        detail
      })
      reportEngineProblem({ family: 'llama_cpp', ...failure }, binPath)
    }
    let child: ChildProcessLike
    try {
      // REL-7: windowsHide so the once-per-session probe never flashes a console window on
      // Windows (matching the sidecar / tar / transcriber spawns). No-op off Windows.
      child = spawn(binPath, ['--list-devices'], {
        // #530: stderr piped (it was ignored) — the loader's refusal is only ever written there.
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        // #730: the host's llama.cpp variables and config files stay out; an inherited `--rpc`
        // would otherwise be registered, and listed, by this very probe.
        env: engineChildEnv(binPath)
      })
    } catch (err) {
      // #530: a Windows refusal by policy / security software is the engine verdict, not "no GPU".
      const refused = classifySpawnError(err, deps.platform)
      if (refused) {
        recordRefusal(refused, String(err))
        resolve(null)
        return
      }
      // #653: the probe never ran, so nothing was enumerated — not "no graphics card". #1102: a held program
      // file is the same `null`, and its kept check result is dropped.
      if (!noteEngineFileHeld(binPath, err)) logNoAnswer(pathFreeSpawnError(err))
      resolve(null)
      return
    }
    // #790: both piped streams can error on their own (a spawn that failed before its pipes were
    // open); the child's 'error' below owns that outcome. stdout IS the answer, so a probe whose
    // stdout failed has none: what arrived may be cut short, and an exit 0 would persist it.
    let stdoutFailed = false
    guardChildStdio(child, 'the device probe', (stream) => {
      if (stream === 'stdout') stdoutFailed = true
    })
    // REL-8: detach from the parent event loop so a wedged probe (cold/hung driver) can never
    // delay or block app quit — shutdown() doesn't track this child, and Electron must be able
    // to exit without waiting on it. The probe's own kill-timeout (below) still reaps it.
    child.unref?.()

    let stdout = ''
    let settled = false
    const finish = (devices: GpuDevice[] | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(devices)
    }
    const timer = setTimeout(() => {
      // #380: the driver never answered — UNKNOWN, not "no GPU". The child is still killed. Settled
      // first (#653), so whatever the kill makes the child report next is never read as an answer.
      finish(null)
      try {
        child.kill('SIGKILL')
      } catch {
        /* best-effort */
      }
    }, timeoutMs)

    child.stdout?.on('data', (chunk: unknown) => {
      stdout += String(chunk)
    })
    let stderr = ''
    // Drained either way (a piped-but-unread stream can fill and block the child).
    child.stderr?.on('data', (chunk: unknown) => {
      stderr = (stderr + String(chunk)).slice(-PROBE_STDERR_MAX)
    })
    child.once('error', (err: unknown) => {
      const refused = classifySpawnError(err, deps.platform)
      if (refused) {
        recordRefusal(refused, String(err))
        finish(null)
        return
      }
      // The kill-timeout already settled this probe (#380): what the killed child reports next is
      // the kill, not a second non-answer, and is not logged as one (#653).
      if (settled) return
      logNoAnswer(pathFreeSpawnError(err)) // #653, as the synchronous throw above
      finish(null)
    })
    // Resolve on 'close', not 'exit': 'exit' can fire while probe output is still
    // buffered in the pipe (Node delivers it afterwards), which would truncate the
    // parse into a false-empty device list. 'close' fires only after stdio drained.
    child.once('close', (code: unknown, signal: unknown) => {
      if (code === 0) {
        // #530: the program ran — a refusal recorded against THIS binary is stale. Even when it
        // exited just as the kill-timeout settled the probe: it still proves the program runs.
        clearEngineProblemFor('llama_cpp', binPath)
        if (stdoutFailed) {
          // #790: not an answer: unknown, as #653's other non-answers (logged unless already settled).
          if (!settled) logNoAnswer('its output could not be read')
          finish(null)
          return
        }
        finish(parseListDevices(stdout))
        return
      }
      const failure = classifyLoadFailure({
        exitCode: typeof code === 'number' ? code : null,
        signal: typeof signal === 'string' ? signal : null,
        stderr,
        platform: deps.platform,
        systemDllExists: deps.systemDllExists
      })
      if (failure) {
        // #530: the engine never ran — UNKNOWN, not "no device"; the refusal becomes the verdict.
        recordRefusal(failure, stderr.trim().slice(-1000))
        finish(null)
        return
      }
      if (settled) return // the kill-timeout's own SIGKILL, as above
      // #1102: another program holds one of its libraries: no answer, as for `unreadable` before the spawn.
      if (noteEngineFileHeld(binPath, code)) {
        finish(null)
        return
      }
      // #653: it ran and died before answering (a driver crash during enumeration, say). Not an
      // engine verdict — the server may well start a moment later — and not "no device" either.
      logNoAnswer(
        describeExit(typeof code === 'number' ? code : null, typeof signal === 'string' ? signal : null),
        stderr.trim().slice(-1000)
      )
      finish(null)
    })
  })
}

/** The session probe cache: callable like `probeGpuDevices`, plus invalidation. */
export interface CachedGpuProbe {
  (binPath: string): Promise<GpuDevice[] | null>
  /**
   * Drop every cached result so the next call re-probes. Wired to "Try GPU again":
   * a probe whose answer is stale or wrong (a driver that has since come up, a card
   * plugged in) must not survive the user explicitly asking for a retry.
   *
   * #380: a probe that TIMED OUT no longer needs this button — it resolves `null`
   * ("unknown") and drops itself from the cache the moment it settles, so the next
   * caller re-probes on its own (since #653 so does a probe that crashed or failed to
   * spawn). `invalidate()` remains the user's override for a cached ANSWER (`[]` or a
   * device list).
   */
  invalidate(): void
}

/**
 * Session-cached probe: at most one real `--list-devices` subprocess per binary per app
 * session (§5.1 "cached"), until `invalidate()`. The same cached fn feeds the start
 * ladder, Diagnostics, and the benchmark injection so they never disagree in-session.
 *
 * An ANSWER is cached (a device list, or `[]`); an UNKNOWN (`null`: the kill-timeout, a refusal,
 * a crash, a failed spawn) is NOT — the entry is dropped once it settles so the next caller
 * re-probes (#380, #530, #653). The
 * drop is identity-guarded, so it can never remove a NEWER entry filed for the same
 * binary in between.
 */
export function createCachedGpuProbe(deps: GpuProbeDeps = {}): CachedGpuProbe {
  const cache = new Map<string, Promise<GpuDevice[] | null>>()
  // R5 (full-audit-2026-06-30, Phase C): binaries whose probe child is still alive. A probe's
  // timeout `SIGKILL`s but does NOT await the reap, and the child is `unref`'d — so dropping an
  // in-flight entry and re-probing (rapid "Try GPU again" mashing during a slow/cold driver init)
  // would STACK a second short-lived child for the SAME binary, N clicks → N children. Fix:
  // `invalidate()` drops only SETTLED entries; while a probe is in flight a re-probe COALESCES onto
  // the existing promise (no second child), and the entry becomes invalidate-able once it settles.
  const inFlight = new Set<string>()
  const probe = (binPath: string): Promise<GpuDevice[] | null> => {
    let pending = cache.get(binPath)
    if (!pending) {
      const created = probeGpuDevices(binPath, deps)
      pending = created
      cache.set(binPath, created)
      inFlight.add(binPath)
      // probeGpuDevices never rejects (its contract), but `finally` is correct regardless.
      void created.finally(() => inFlight.delete(binPath))
      // #380: an UNKNOWN answer must not be the session's answer. Dropped only AFTER it
      // settles — R5's in-flight coalescing is untouched, so a re-probe during the wedge
      // still rides the one child — and only if this entry is still the cached one.
      void created.then((devices) => {
        if (devices === null && cache.get(binPath) === created) cache.delete(binPath)
      })
    }
    return pending
  }
  const invalidate = (): void => {
    for (const bin of [...cache.keys()]) {
      if (!inFlight.has(bin)) cache.delete(bin) // keep an in-flight probe; a re-probe coalesces onto it
    }
  }
  return Object.assign(probe, { invalidate })
}
