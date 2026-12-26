import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { log } from '../logging'
import { verifyBinaryBeforeSpawn } from '../binary-verifier'
import { engineLookup } from '../engine-pins'
import { KIWIX_MANAGE_BINARY_BASE, KIWIX_SERVE_BINARY_BASE } from '../assets'
import {
  errnoCode,
  registerSidecarChild,
  unregisterSidecarChild,
  type ChildProcessLike,
  type ResolveBinOptions,
  type SpawnFn
} from '../runtime/sidecar'
import { kiwixCommand, planKiwixManageAdd } from './argv'

// kiwix-tools binary discovery (knowledge packs). Third sidecar family after
// llama.cpp and whisper.cpp; the resolution rules are the transcriber's
// (transcriber/cli.ts): on-drive `runtime/kiwix-tools/<os>/`, dev-only env
// override, packaged builds resolve only from the drive (security audit M-5).
//
// Provisioning (#339 P8-1): `kiwix_tools` is a real, OPTIONAL family of runtime-sources.yaml
// and the in-app installer (`services/runtime-download.ts`) — an install writes the
// `.hilbertraum-runtime.json` marker with a hash for BOTH executables, so the pre-spawn
// verifier below answers `ok` / `mismatch` for each of them. A bundle placed by hand is still
// supported and has no marker: it resolves `skip-legacy` (one logged warning per binary per
// process) — the legacy-drive path that verdict is named for. (#1028: a marker that is there but
// damaged no longer reads as that; it is `marker-damaged`, refused like a missing file.) Absence stays a first-class
// state: every consumer reports "kiwix-tools not installed" instead of failing. The consent
// surface that requests the install is P8-2; the drive scripts follow in P8-3.

/** Platform-specific `kiwix-serve` executable name — derived from the installer's base name so
 *  the resolver, the installer and the sell gate can never spell it differently. */
export function kiwixServeBinaryName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? `${KIWIX_SERVE_BINARY_BASE}.exe` : KIWIX_SERVE_BINARY_BASE
}

/** Platform-specific `kiwix-manage` executable name (see `kiwixServeBinaryName`). */
export function kiwixManageBinaryName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? `${KIWIX_MANAGE_BINARY_BASE}.exe` : KIWIX_MANAGE_BINARY_BASE
}

/** Directory that holds the kiwix sidecar family, by the lookup (app-update F-31, record §6.6 "The lookup"; T8.5a), read
 *  anew at every call: the pin folder `runtime/kiwix-tools/<os>@<P>/` when complete, else `runtime/kiwix-tools/<os>/`. */
export function kiwixToolsDir(rootPath: string, platform: NodeJS.Platform = process.platform): string {
  return engineLookup(rootPath, 'kiwix_tools', { platform }).dir
}

/**
 * Resolve the `kiwix-serve` binary, or `null` when absent (mirrors
 * `resolveWhisperCliPath`). `HILBERTRAUM_KIWIX_BIN` points at an explicit binary in
 * DEV ONLY; a packaged build ignores it (it would spawn an arbitrary, unverified
 * binary — security audit M-5).
 */
export function resolveKiwixServePath(
  rootPath: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  opts: ResolveBinOptions = {}
): string | null {
  const override = env.HILBERTRAUM_KIWIX_BIN?.trim()
  if (override) {
    if (opts.isDev) return existsSync(override) ? override : null
    log.warn('Ignoring HILBERTRAUM_KIWIX_BIN in a packaged build (dev-only override)')
  }
  const candidate = join(kiwixToolsDir(rootPath, platform), kiwixServeBinaryName(platform))
  return existsSync(candidate) ? candidate : null
}

/**
 * Resolve `kiwix-manage` as a SIBLING of the resolved `kiwix-serve` binary — the two
 * always ship in one archive, and deriving it from the serve path keeps the dev
 * override working for both without a second env var.
 */
export function resolveKiwixManagePath(
  servePath: string | null,
  platform: NodeJS.Platform = process.platform
): string | null {
  if (!servePath) return null
  const candidate = join(dirname(servePath), kiwixManageBinaryName(platform))
  return existsSync(candidate) ? candidate : null
}

const MANAGE_TIMEOUT_MS = 30_000
const MANAGE_KILL_GRACE_MS = 1_000
const MANAGE_FORCE_KILL_WAIT_MS = 2_000

/** A launch failure's message: the errno code only — Node's spawn error names the binary path. */
const launchFailed = (err: unknown): string => {
  const code = errnoCode(err)
  return `kiwix-manage failed to launch${code ? ` (${code})` : ''}`
}

/** Resolves after `ms`, unref'd so a pending manager wait never keeps the process alive
 *  (matches the sidecar's own timers). */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms)
    ;(t as { unref?: () => void }).unref?.()
  })

/** Whether the child process is known to still exist (`'not-spawned'`: never spawned —
 *  the verifier/abort/sync-throw refusals; `'exited'`: reached a terminal `exit`/`error`
 *  state; `'uncertain'`: kill()/SIGKILL were sent but no terminal state was observed
 *  within the bound — the PID stays in the reaper registry, R-7). */
export type KiwixManageChildState = 'not-spawned' | 'exited' | 'uncertain'

/** Rejection shape for `kiwixManageAdd` (§9.15 item 8 / M9). `childState` tells a
 *  caller whether it is safe to clean up anything the child might still be writing to:
 *  only `'uncertain'` means "maybe still running". An `'uncertain'` error carries `settled`,
 *  the child's own terminal event: it resolves if the child's exit is observed later, and
 *  from then on what it was writing may be removed (#713). The message never carries the
 *  child's output or a path (#712): kiwix-manage prints the archive's path ("Cannot add ZIM
 *  <path> …") or the library's ("Cannot write the library <path>"), and a spawn error names the
 *  binary's. `nonAsciiArgv` (#787): on Windows, the argv the child got still carried a non-ASCII
 *  character because no ASCII spelling of the archive existed (`planKiwixManageAdd`) — what an
 *  `exit` most likely means then, since the pinned build mis-reads it; false otherwise. */
export class KiwixManageError extends Error {
  readonly kind: 'verify' | 'files' | 'filesUnreadable' | 'spawn' | 'exit' | 'timeout' | 'abort'
  readonly childState: KiwixManageChildState
  readonly settled: Promise<void> | null
  readonly nonAsciiArgv: boolean
  constructor(
    message: string,
    kind: KiwixManageError['kind'],
    childState: KiwixManageChildState,
    settled: Promise<void> | null = null,
    nonAsciiArgv = false
  ) {
    super(message)
    this.name = 'KiwixManageError'
    this.kind = kind
    this.childState = childState
    this.settled = settled
    this.nonAsciiArgv = nonAsciiArgv
  }
}

export interface KiwixManageOptions {
  /** Caller cancellation (e.g. a lock/quit teardown). Checked once right after the
   *  pre-spawn verifier (no spawn if already aborted) and for the life of the child. */
  signal?: AbortSignal
  /** Defensive ceiling on the whole invocation (default 30s — kiwix-manage reads only
   *  the ZIM header, so a healthy run finishes in well under this). */
  timeoutMs?: number
  /** Grace period after the polite `kill()` before escalating to `SIGKILL` (default 1s —
   *  kiwix-manage is a short-lived CLI, not a long-running server). */
  killGraceMs?: number
  /** How long to wait for a terminal state after `SIGKILL` before giving up and settling
   *  `'uncertain'` (default 2s). */
  forceKillWaitMs?: number
  /** Which platform's argv rules apply (#301 P5, finding L9): the native path separator, and on
   *  win32 the ASCII spelling of a non-ASCII archive path (#787, `planKiwixManageAdd`). Defaults
   *  to `process.platform`; tests pin both branches independently of the host. */
  platform?: NodeJS.Platform
}

/** One `log.warn` per process for a hashless install marker (R-1) — never per call, and
 *  never with a path (the sentinel rule). */
let warnedManageSkipLegacy = false

/**
 * Run one `kiwix-manage LIBRARY add ZIM` invocation. kiwix-manage reads only the ZIM
 * header (fast even for a 100 GB archive) and appends a `<book …>` element carrying
 * the archive's metadata to the library XML. The child starts in the library's folder and gets
 * the library by its bare name — and on Windows a non-ASCII archive path in an ASCII spelling,
 * where one exists (#787, `planKiwixManageAdd`).
 *
 * Order: pre-spawn integrity verification (a packaged-build tamper refuses with NO
 * spawn) → the caller's abort is rechecked → spawn → the PID is registered with the
 * crash-reap registry for as long as the child may be running. A timeout or a caller
 * abort escalates `kill()` → grace → `SIGKILL` → a bounded wait, and the promise
 * SETTLES ONLY AFTER the child reaches a terminal state or that bound expires — never
 * synchronously — so a caller can never delete something the child might still be
 * writing (e.g. the throwaway library.xml directory) while it races a SIGKILLed child.
 * `spawnFn` is the test seam.
 */
export async function kiwixManageAdd(
  managePath: string,
  libraryXmlPath: string,
  zimPath: string,
  spawnFn: SpawnFn,
  opts: KiwixManageOptions = {}
): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? MANAGE_TIMEOUT_MS
  const killGraceMs = opts.killGraceMs ?? MANAGE_KILL_GRACE_MS
  const forceKillWaitMs = opts.forceKillWaitMs ?? MANAGE_FORCE_KILL_WAIT_MS
  const signal = opts.signal

  // Re-hash kiwix-manage against its install marker BEFORE spawning it (vuln-scan B) —
  // the same pre-spawn gate every llama-server spawn already runs (sidecar.ts doStart). #1012:
  // a missing program or library refuses too (review R-1, R-6: the loader would look for a missing
  // library in the folder this child starts in), as does a file that cannot be read just now. Code review
  // round 7: it runs on `missing-other` (below), so it asks for every present file to be hashed; that
  // verdict is then kept for the session, so a library build no longer re-hashes the copy for each pack.
  const verdict = await verifyBinaryBeforeSpawn(managePath, { startsOnMissingOther: true })
  if (verdict === 'mismatch') {
    throw new KiwixManageError(
      'kiwix-manage failed pre-spawn integrity verification',
      'verify',
      'not-spawned'
    )
  }
  // (Code review round 3: its own kinds — a missing or locked file is no tamper. Round 5: a file that
  // cannot be read JUST NOW is a kind of its own, which the library build and the service never latch.)
  // #1028 (owner call 2026-11-23): an install marker that is there but cannot be read as one is refused like a
  // missing file. With the record gone nothing can say that no library is missing — the case review R-1 refuses.
  if (verdict === 'missing' || verdict === 'marker-damaged') {
    throw new KiwixManageError(
      'kiwix-manage was not started: a file of its install is missing, or its install record is damaged',
      'files',
      'not-spawned'
    )
  }
  if (verdict === 'unreadable') {
    throw new KiwixManageError(
      'kiwix-manage was not started: a file of its install could not be read just now',
      'filesUnreadable',
      'not-spawned'
    )
  }
  if (verdict === 'skip-legacy' && !warnedManageSkipLegacy) {
    warnedManageSkipLegacy = true
    log.warn('hashless install marker — kiwix-manage integrity not verified (R-1)')
  }
  // #1012 (owner call): only recorded files that are neither this program nor a library are gone (a
  // tool the app never runs) and none present differs — no repair exists for the knowledge-pack
  // tools, so kiwix-manage runs anyway.
  if (verdict === 'missing-other') {
    log.warn('kiwix-manage runs although files its install marker records are missing', { code: 'other-files-missing' })
  }
  // 'ok' / 'skip-dev' are silent — nothing to warn about.

  // A teardown may have begun while the verifier awaited — don't even spawn.
  if (signal?.aborted) {
    throw new KiwixManageError('kiwix-manage add aborted before spawn', 'abort', 'not-spawned')
  }

  // Native separators (kiwix-manage on Windows rejects forward-slash absolute paths, spike
  // 2026-08-22), the library by its bare name from its folder, and on Windows an ASCII spelling of
  // a non-ASCII archive path (#787). `platform` is injected (#301 P5, finding L9) so every branch
  // is pinned in tests independently of the host.
  const plan = planKiwixManageAdd(libraryXmlPath, zimPath, opts.platform ?? process.platform)
  // Every failure from here on reports whether the argv still carried a non-ASCII character.
  const fail = (
    message: string,
    kind: KiwixManageError['kind'],
    childState: KiwixManageChildState,
    settled: Promise<void> | null = null
  ): KiwixManageError => new KiwixManageError(message, kind, childState, settled, plan.nonAsciiArgv)

  let child: ChildProcessLike
  try {
    // stderr is not even piped: what kiwix-manage prints names a path (#712), and every caller
    // classifies a failure by `kind`, so nothing would read it. Without a pipe there is also no
    // stream for a failed spawn to error on (`KiwixServer` guards its stderr for that, #787).
    child = spawnFn(kiwixCommand(managePath), plan.args, {
      cwd: plan.cwd,
      stdio: ['ignore', 'ignore', 'ignore'],
      windowsHide: true
    })
  } catch (err) {
    throw fail(launchFailed(err), 'spawn', 'not-spawned')
  }

  // CODE-11/F-32: reachable by the crash-exit reap and the engine-installer's in-use
  // guard for as long as the child may be running. Unregistered ONLY by the terminal
  // handler below (exit/error) — never by the timeout/abort escalation directly, so an
  // `'uncertain'` outcome deliberately leaves the PID registered (R-7).
  registerSidecarChild(child.pid, 'kiwix_tools')

  return new Promise<void>((resolve, reject) => {
    let settled = false
    // Set once a timeout/abort begins the kill escalation: from that point the eventual
    // settlement is always a timeout/abort rejection (never the ordinary exit-code path),
    // matching the "settle-before-cleanup" rule — see `beginCancel` below.
    let cancelling = false
    let terminalReached = false
    let resolveTerminal: () => void = () => {}
    const terminalPromise = new Promise<void>((res) => {
      resolveTerminal = res
    })

    const cleanupTimers = (): void => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }

    const settle = (err?: Error): void => {
      if (settled) return
      settled = true
      cleanupTimers()
      if (err) reject(err)
      else resolve()
    }

    // Terminal handlers ALWAYS unregister the PID and resolve `terminalPromise` — even
    // after the promise has already settled via the cancel path (a late exit/error must
    // still free the reaper registry, and must change nothing else, per M9's contract).
    child.once('error', (err: unknown) => {
      terminalReached = true
      unregisterSidecarChild(child.pid)
      resolveTerminal()
      if (!cancelling) {
        settle(fail(launchFailed(err), 'spawn', 'exited'))
      }
    })
    child.once('exit', (code: unknown) => {
      terminalReached = true
      unregisterSidecarChild(child.pid)
      resolveTerminal()
      if (!cancelling) {
        if (code === 0) settle()
        else settle(fail(`kiwix-manage exited with code ${String(code)}`, 'exit', 'exited'))
      }
    })

    // Timeout or caller abort: kill() → race terminal vs killGraceMs → SIGKILL → race
    // terminal vs forceKillWaitMs → settle. The promise never settles here before that
    // race resolves, so the child is either confirmed terminal or the bound has expired.
    const beginCancel = (kind: 'timeout' | 'abort'): void => {
      if (cancelling || settled) return
      cancelling = true
      void (async () => {
        try {
          child.kill()
        } catch {
          /* best-effort */
        }
        await Promise.race([terminalPromise, delay(killGraceMs)])
        if (!terminalReached) {
          try {
            child.kill('SIGKILL')
          } catch {
            /* best-effort */
          }
          await Promise.race([terminalPromise, delay(forceKillWaitMs)])
        }
        const label = kind === 'timeout' ? `timed out after ${timeoutMs}ms` : 'aborted'
        if (terminalReached) {
          settle(fail(`kiwix-manage ${label}`, kind, 'exited'))
        } else {
          log.warn(`kiwix-manage child did not reach a terminal state after SIGKILL — PID ${String(child.pid)} left registered for the crash reaper (R-7)`)
          settle(fail(`kiwix-manage ${label} — cleanup not confirmed`, kind, 'uncertain', terminalPromise))
        }
      })()
    }

    const timer = setTimeout(() => beginCancel('timeout'), timeoutMs)
    ;(timer as { unref?: () => void }).unref?.()

    const onAbort = (): void => beginCancel('abort')
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
