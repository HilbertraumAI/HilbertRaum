import {
  inFlightStreams as realInFlightStreams,
  streamSettled as realStreamSettled,
  awaitInFlightStreamsSettled
} from './ipc/inflight'
import { endedEarlyAbortReason } from './services/chat/ended-early'
import { failureForLog } from './services/failure-for-log'
import { detachVaultKey as realDetachVaultKey, log as realLog } from './services/logging'
import { killRegisteredSidecarChildren } from './services/runtime/sidecar'
import type { AppContext } from './services/context'
import type { HandoffControl, LockOutcome } from './services/updates/handoff-spawn'
import type { ShutdownLockOutcome } from './services/workspace-vault'
import type { WorkspaceStateName } from '../shared/types'

// Graceful QUIT teardown (Electron `will-quit`), extracted from `main/index.ts` so its ORDERING is
// unit-testable with a fake ctx (the real `main/index.ts` registers app handlers at import time and
// cannot be imported under jsdom). The will-quit handler is the only caller. The SYNCHRONOUS
// best-effort lock the crash path and the OS session-end handler share (`emergencyLock`, #248)
// lives here too, for the same reason.
//
// #956: every failure line here logs `failureForLog(err)`, as the workspace lock does: a file error
// its code and bare system call only (its message names the drive's paths), anything else its message.

/** Injection seams so a unit test can drive `performShutdown` without the real singletons. */
export interface ShutdownDeps {
  /** In-flight chat/RAG stream cancellers (REL-4). Defaults to the real shared registry. */
  inFlightStreams?: Map<string, AbortController>
  /** Per-stream "settled" promises (R1). Defaults to the real shared registry. */
  streamSettled?: Map<string, Promise<void>>
  /** Flush the encrypted diagnostics log before `lock()` zeroes the vault key. */
  detachVaultKey?: () => void
  /** Logger (`error`, plus `info` for the two quit-progress lines. (#238) `warn` is OPTIONAL —
   *  only the #301 ZIM "cleanup NOT confirmed" line uses it, and it falls back to `info`. */
  log?: Pick<typeof realLog, 'error' | 'info'> & Partial<Pick<typeof realLog, 'warn'>>
  /**
   * App-update T7.1 part A2 (docs/app-updates.md §5.4 "Who hands off"): told the lock's typed result once, as the last
   * act: `clean`, `working_copy_lost` or `failed` (the promise stays `Promise<void>`; its callers type it so).
   */
  outcome?: (outcome: LockOutcome) => void
}

/**
 * Overall bound on the AWAITED MIDDLE of `performShutdown` (#238, #230;
 * owner decision 13 unanswered → this default, #230): the local-API stop, the sidecar stops, the
 * stream settle, the doc-task + skill-run settle and the plaintext-operation settle (#237) are raced as ONE
 * section against this deadline. The per-step bounds sum to 25.5 s (local API ≤ 0.5 s; sidecars
 * ≤ 10 s — the transcriber's suspend timeout; streams 5 s; doc tasks and skill runs 5 s, settled
 * side by side (#606); plaintext operations 5 s), so 30 s only ever fires on a step that is not
 * honouring its own bound. When it fires,
 * the teardown logs, ABANDONS the parked promises and
 * goes straight on to the log flush + the vault lock — the lock is never inside the race (a
 * deadline that abandoned the lock would reproduce the hard-kill outcome it exists to prevent).
 * Whatever a parked sidecar stop left behind is reaped synchronously right before `app.exit`
 * (`killRegisteredSidecarChildren`, the CODE-11 crash-path reaper, now also run by the quit
 * handler's finally — see `createAppLifecycleHandlers`).
 */
export const SHUTDOWN_OVERALL_DEADLINE_MS = 30_000

/**
 * Stop the sidecars and AWAIT their exit so no orphaned `llama-server` survives, then re-encrypt +
 * shred the plaintext working DB (encrypted vault only). `runtime.stop()` waits a couple of seconds
 * for the child to die, so this MUST be awaited — a fire-and-forget would let Electron tear down
 * mid-kill and orphan the children.
 *
 * Ordering (REL-4, full-audit-2026-06-29 follow-up): abort the in-flight deep-index build AND the
 * in-flight chat/RAG streams BEFORE `runtime.stop()`, mirroring the workspace-LOCK path
 * (`registerWorkspaceIpc.lockWorkspace`). A `controller.abort()` makes the generation loop unwind as
 * an ABORT, so `generateAssistantMessage` persists the partial reply (synchronously, via
 * `appendMessage`) while `ctx.db` is still open — `lock()` runs last. Killing the sidecar first
 * (the previous quit ordering: `runtime.stop()` with no prior abort) instead throws a NON-abort
 * stream error, and the partial is dropped rather than persisted-as-partial.
 *
 * R1 (full-audit-2026-06-30, Phase C) SUPERSEDES the original "the partial persists during the
 * awaited `runtime.stop()` window" reliance: that was a RACE (for an already-exited/mock sidecar
 * `runtime.stop()` can resolve before the abort-unwind reaches `appendMessage`). The teardown now
 * explicitly awaits each stream's SETTLE (`awaitInFlightStreamsSettled`) after the sidecar stop and
 * before `lock()`, so persist-before-close is the ORDERING, not a race — mirroring `lockWorkspace`.
 */
export async function performShutdown(ctx: AppContext | null, deps: ShutdownDeps = {}): Promise<void> {
  const inFlightStreams = deps.inFlightStreams ?? realInFlightStreams
  const streamSettled = deps.streamSettled ?? realStreamSettled
  const detachVaultKey = deps.detachVaultKey ?? realDetachVaultKey
  const log = deps.log ?? realLog

  // AUD-02 — arm the WORKSPACE lock latch FIRST, and in its OWN best-effort try (two latches
  // sharing one `catch` would make whichever runs second silently optional). The teardown below
  // spends up to ~25.5 s in awaited windows (the local-API stop ≤ 0.5 s, the sidecar stops ≤ 10 s,
  // the stream settle ≤ 5 s, the doc-task + skill-run settle ≤ 5 s, the plaintext-operation settle ≤ 5 s — bounded as a whole by
  // `SHUTDOWN_OVERALL_DEADLINE_MS`) during which the DB is still OPEN, so `isUnlocked()` is still true and every
  // content-surface guard still admits. Most sidecars are safe here because QUIT uses the
  // permanently-latching `stop()` where lock uses the non-latching `suspend()` — a translate or
  // embed admitted now fails at `ensureStarted` instead of respawning. Two are not:
  //   • VISION rebuilds its runtime per analyze and clears its `tearingDown` flag in `stop()`'s
  //     own `finally`, so once `vision.stop()` resolves inside the `allSettled` below an admitted
  //     `imageAnalyze` builds a FRESH ~4.6 GB llama-server, which then ORPHANS at `app.exit(0)`
  //     (loopback port + GBs of RAM held, Windows especially).
  //   • An admitted IMPORT decrypts a document to a plaintext transient; `app.exit(0)` landing
  //     between that write and the `finally` that shreds it strands plaintext on the drive until
  //     the next launch's crash sweep.
  // Nothing on this path clears the latch and the process exits, so arming it is terminal by
  // construction — exactly what quit wants.
  try {
    ctx?.workspace.beginLock()
  } catch {
    /* best-effort */
  }
  // App-update T7.1 part A2 (docs/app-updates.md §5.4 "The typed lock result with no workspace to lock"): whether a
  // workspace is open, read once the latch is set and before the lock (unlock and create are synchronous, so none can
  // be half-way here). None open (the failure state's null context, the unlock or create screen) answers `clean`.
  const open = workspaceOpen(ctx)
  // CODE-3 (full-audit 2026-07-11): arm the runtime manager's PERMANENT shutdown latch before
  // anything else runtime-related. `maybeAutoStartActiveModel` hashes a multi-GB weight before it
  // ever touches the manager; if that hash completes during this teardown's awaited windows, the
  // background start would otherwise enqueue AFTER the `runtime.stop()` below — and `app.exit(0)`
  // then kills the parent mid-start, orphaning the child (loopback port + GBs of RAM, Windows
  // especially). With the latch armed, `start()` rejects without invoking the factory. Latch-only
  // and synchronous — the awaited stop stays in the sidecar block below (REL-4 ordering intact).
  try {
    ctx?.runtime.shutdown()
  } catch {
    /* best-effort */
  }
  // Abort an in-flight deep-index build before stopping the sidecars (plan §4.1 M9): it is not in
  // inFlightStreams, so nothing else would stop it, and it would keep using the runtime as it is torn
  // down. Leaves the tree resumable (reconcileStuckTrees on relaunch).
  try {
    ctx?.docTasks?.abortActiveBuild()
    // H1 (TA-1): a running translation doc-task must be cancelled — and the whole queue flushed —
    // BEFORE the sidecars stop, mirroring the lock path. Left uncancelled on quit, `translator.stop()`
    // kills its in-flight window, retries fail fast against the `stopped` latch, and a task with an
    // already-succeeded window proceeds to `materializeDocument` DURING teardown — writing a
    // half-translated plaintext transient that races the DB close (plaintext on the drive until the
    // next-launch sweep if a hard exit lands between the write and the `finally` shred). The abort-unwind
    // is awaited below (while ctx.db is still open) so it settles before `lock()`.
    ctx?.docTasks?.cancelAllDocTasks?.()
    // Abort an in-flight Translate-view job (TG-4) too, before the sidecar stop below — its next
    // window would otherwise call translate() and race a lazy respawn of the server being killed.
    void ctx?.translateJobs?.stop()
  } catch {
    /* best-effort */
  }
  // #606: every skill run too, before the sidecars stop — the lock path's rule. Left running, a
  // redaction whose model request died with the sidecar fell back to the rule-based floor and opened
  // its save dialog during the teardown. Its settle is awaited beside the doc task's, below. Its OWN
  // try, like each registry here.
  try {
    ctx?.skillRuns?.cancelAll()
  } catch {
    /* best-effort */
  }
  // #606: and the benchmark's speed leg, which streams on the same model (nothing is persisted).
  try {
    ctx?.cancelBenchmark?.()
  } catch {
    /* best-effort */
  }
  // #237: abort every plaintext operation in flight (a preview, re-index, import prepare,
  // dictation or export holding a `.parse*` transient) now, so it has the whole teardown to
  // unwind; its settle is awaited inside the deadline section below and its transients are
  // swept right before the lock.
  try {
    ctx?.plaintextOps?.abortAll()
  } catch {
    /* best-effort */
  }
  // #301 (H4): and every knowledge-pack operation — an ask's arm, an article read, a parked
  // native-picker wait, a running reconciliation. Its OWN try (two registries sharing one catch
  // would make the second silently optional). On quit `ctx.zim.stop()` below is terminal, so a
  // cancelled operation can never come back; the settle and the transient cleanup follow inside
  // the deadline section.
  try {
    ctx?.zimOps?.abortAll()
  } catch {
    /* best-effort */
  }
  // REL-4: abort in-flight chat/RAG streams so each partial reply persists (see the ordering note
  // above). Best-effort per controller — a misbehaving canceller must not block the rest of teardown.
  // #612: with the lock's own reason — quit locks the workspace too — so the partial is saved marked
  // "Reply stopped" and reads that way after the next unlock (the lock path's rules, same cause).
  try {
    const quitReason = endedEarlyAbortReason('lock')
    for (const controller of inFlightStreams.values()) {
      if (!controller.signal.aborted) controller.abort(quitReason)
    }
  } catch (err) {
    log.error('Error aborting in-flight streams on quit', failureForLog(err))
  }
  // #238 / #230: the five awaited steps below are bounded as a WHOLE by
  // `SHUTDOWN_OVERALL_DEADLINE_MS` (see the constant). The log flush and the lock stay OUTSIDE.
  await withOverallDeadline(async () => {
    // The local API dies BEFORE the sidecars (local-api wave): stop() aborts active + queued
    // external streams and closes every socket, so no outside caller holds the model while
    // the children below are killed. In-process (no orphan class) — but awaited so its
    // sockets are deterministically gone before the vault work.
    try {
      await (ctx?.localApi?.stop() ?? Promise.resolve())
    } catch (err) {
      log.error('Error stopping the local API on quit', failureForLog(err))
    }
    try {
      await Promise.allSettled([
        ctx?.runtime.stop() ?? Promise.resolve(),
        ctx?.embedder.stop?.() ?? Promise.resolve(),
        ctx?.reranker?.stop?.() ?? Promise.resolve(),
        ctx?.transcriber?.stop?.() ?? Promise.resolve(),
        ctx?.ocrEngine?.stop() ?? Promise.resolve(),
        // The vision sidecar is a 4th co-resident llama-server (PROD-1) — kill it too so no
        // child orphans on quit.
        ctx?.vision?.stop() ?? Promise.resolve(),
        // The TranslateGemma sidecar (TG wave) is a 5th co-resident llama-server — permanent stop()
        // so its child + its KV cache of recent source/translation text never orphan on quit.
        ctx?.translator?.stop?.() ?? Promise.resolve(),
        // The kiwix-serve sidecar (ZIM wave): stop + remove its generated temp library.xml.
        ctx?.zim?.stop() ?? Promise.resolve()
      ])
    } catch (err) {
      log.error('Error stopping sidecars on quit', failureForLog(err))
    }
    // R1 (full-audit-2026-06-30, Phase C): deterministically await each aborted stream's SETTLE
    // (its partial-reply persistence) before lock() closes the DB — the same guarantee the lock
    // path now makes. The aborts above unwind each generation as an ABORT so the partial persists
    // via `appendMessage` while `ctx.db` is open, but that runs in the stream's OWN promise this
    // teardown never awaited; the REL-4 ordering only ensured the abort fired FIRST, still racing
    // `runtime.stop()` vs the abort-unwind. Awaiting the settle makes persist-before-close the
    // ordering. After the sidecar stop so a generation ignoring its signal is unwound by the dead
    // sidecar (no quit stall). Best-effort (`allSettled`).
    await awaitInFlightStreamsSettled(streamSettled)
    // H1 (TA-1): await the cancelled doc-task's abort-unwind before lock() closes the DB. The
    // translation handler persists/shreds its `.parse` transient synchronously during the unwind
    // while ctx.db is open; awaiting the settle here makes cleanup-before-close the ORDERING, not a
    // race. Bounded (~5 s) so a wedged handler can never hang quit. Mirrors the stream-settle above.
    // #606: the cancelled skill runs settle in the same window and bound, so each records its
    // cancel while ctx.db is open (a categorize run ends when its doc task does).
    await Promise.all([awaitActiveDocTaskSettled(ctx, log), awaitSkillRunsSettled(ctx, log)])
    // #237: then the plaintext operations aborted above — same bound. A parser that cannot cancel
    // (pdfjs, mammoth) outlives it; the sweep below (outside this section, so a deadline that
    // abandons this settle still reaches it) shreds its transient before the lock.
    await awaitPlaintextOpsSettled(ctx, log)
    // #301 (H4/M4): the knowledge-pack operations aborted above — same bound — then shred what
    // an operation that could not cancel still tracks and run the dedicated `zim-transient/`
    // cleanup. `ctx.zim.stop()` in the sidecar block already ran the same (idempotent) cleanup,
    // so a deadline that abandons this section still leaves the directory handled.
    await settleAndCleanZimTransients(ctx, log)
  }, log)
  sweepPlaintextOps(ctx, log)
  // #238: by now no window is left (every quit closes the windows before `will-quit`; on
  // Windows/Linux the main window's last close starts the quit, #910), so this line is the only
  // visible state of a quit that is locking — and it lands in the encrypted log because it
  // precedes the flush below.
  log.info('quit: locking workspace')
  // Flush the encrypted diagnostics log to disk while the vault key is still live (lock() zeroes it).
  // No-op for plaintext_dev (that log is appended in real time).
  detachVaultKey()
  // Lock (re-encrypt + shred) the encrypted vault's working DB; for plaintext_dev — where
  // lock() is a no-op — checkpoint + close so no -wal/-shm sidecars remain on the drive at
  // rest (issue #51: at-rest WAL sidecars on a non-journaling exFAT stick read as "the last
  // session never closed cleanly" and worsen hard-unplug outcomes).
  // T7.1 part A2: the lock's typed result, this call's own (never a `lockNotice` read afterwards). A lock that throws
  // tells nothing, so its result is `failed`.
  let answer: ShutdownLockOutcome | null = null
  try {
    ctx?.workspace.shutdown({ outcome: (outcome) => void (answer = outcome) })
  } catch (err) {
    log.error('Failed to lock workspace on quit', failureForLog(err))
  }
  deps.outcome?.(!open ? 'clean' : lockOutcomeOf(answer))
}

/** T7.1 part A2: a workspace is open (an unlocked one, the `plaintext_dev` one included). A read that throws counts as
 *  open: then only the lock's own answer can say `clean`. */
function workspaceOpen(ctx: AppContext | null): boolean {
  if (ctx === null) return false
  try {
    return ctx.workspace.isUnlocked()
  } catch {
    return true
  }
}

/** The lock's own answer as the hand-off reads it: anything but the two a lock that ran gives is `failed`. */
function lockOutcomeOf(answer: unknown): LockOutcome {
  return answer === 'clean' || answer === 'working_copy_lost' ? answer : 'failed'
}

/**
 * Race `section` against `SHUTDOWN_OVERALL_DEADLINE_MS` (#238 / #230). On the deadline the
 * section's promise is abandoned (its rejection, if any, is swallowed so it can never surface as
 * an unhandled rejection later) and the caller proceeds; on completion the timer is cleared so a
 * finished teardown never holds a live handle. The timer is unref'd for the same reason.
 */
async function withOverallDeadline(
  section: () => Promise<void>,
  log: Pick<typeof realLog, 'error'>
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      log.error(
        'quit: overall teardown deadline reached — abandoning the parked stops and locking the workspace now',
        { deadlineMs: SHUTDOWN_OVERALL_DEADLINE_MS }
      )
      resolve()
    }, SHUTDOWN_OVERALL_DEADLINE_MS)
    timer.unref()
  })
  // The section cannot reject today (every step is try/caught or `allSettled`); the catch makes
  // that structural, so neither a pre-deadline rejection nor an abandoned one can skip the lock.
  const raced = section().catch((err) => log.error('quit: teardown section failed', failureForLog(err)))
  try {
    await Promise.race([raced, deadline])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// ---- The synchronous best-effort lock (crash path + OS session end) -------------------

/** Injection seams for `emergencyLock` (defaults are the real singletons). */
export interface EmergencyLockDeps {
  /** Flush the encrypted diagnostics log before `lock()` zeroes the vault key. */
  detachVaultKey?: () => void
  /** `killRegisteredSidecarChildren` — the synchronous, throw-safe-per-PID reaper. */
  killSidecarChildren?: () => void
  log?: Pick<typeof realLog, 'error' | 'info'>
  /** The clock the lock's start, its duration and a budget's deadline are on (#982); `performance.now`. */
  now?: () => number
}

/** What a caller may ask of `emergencyLock` (#982). */
export interface EmergencyLockOptions {
  /**
   * The lock's time budget in milliseconds, counted from its own start: the overwrite of the plaintext working file
   * stops once it would run past it, and the file is unlinked (`shredFileWithin`). Only the Linux `quit` leg passes one
   * (`QUIT_LOCK_BUDGET_MS`); every other lock overwrites the whole file.
   */
  budgetMs?: number
}

/**
 * #982 (G-12 option a2): the Linux `quit` leg's lock budget. That leg runs inside Electron's fixed session-loss
 * watchdog: measured on WSL Electron 43.8.6 (follow-ups wave 7, 16 runs), a lock of 9.95 s still exited 0 and one of
 * 10.05 s crashed with status 133 ("Failed to shutdown."), with the `quit` handler starting 2–11 ms after the session
 * loss and Electron's exit taking 31–101 ms after the handler. 8.5 s leaves about 1.3 s for an overwrite chunk that ran
 * longer than its estimate (a flash stall), the unlink, the duration line, the reap and the exit.
 */
export const QUIT_LOCK_BUDGET_MS = 8_500

/**
 * Lock the workspace NOW, synchronously and best-effort, for a process that is about to die
 * without `will-quit`: the `uncaughtException` crash path (`main/index.ts`), an OS session
 * end (#248 — Windows `session-end`, macOS `powerMonitor` `shutdown`), a termination signal on
 * Linux and macOS (#964, #977) and, on Linux, a lost session's `quit` (#964). NOT the awaited
 * `performShutdown` teardown: nothing here can be awaited, because whoever called this exits
 * or is killed as soon as it returns. In order: arm the workspace lock latch (so no content
 * surface admits new work between here and the kill), fire-and-forget the local API's stop
 * (in-process, no orphan class — only so live external sockets abort instead of dangling until
 * the OS reaps them), abort the plaintext and knowledge-pack operations and shred the transients
 * they registered (#964 security round), flush the encrypted log while the vault key is live, then
 * `workspace.shutdown()` = `lock()` (re-encrypt + shred the plaintext working DB; for
 * `plaintext_dev` a checkpoint + close so no `-wal`/`-shm` outlive the process, #51). Then reap
 * every registered sidecar child: on Windows the children survive the parent, so without this
 * a `llama-server` holding GBs of RAM and a loopback port outlives the session (the data-safety
 * half first, the hygiene half in its OWN try so a lock throw cannot skip it). A failed lock is
 * logged and left to the next launch's recovery (`workspace.shutdown()` closes the re-opened
 * handle so the working file rests bare and newer than `.enc` — the salvage signature `init()`
 * rolls forward instead of shredding). Its duration is logged after the lock, content-free. With
 * `options.budgetMs` (#982, the Linux `quit` leg only) the budget becomes an absolute deadline from this lock's
 * start, and the overwrite of the working file stops at it (`shredCut` in the duration line).
 */
export function emergencyLock(
  ctx: AppContext | null,
  deps: EmergencyLockDeps = {},
  options: EmergencyLockOptions = {}
): LockOutcome {
  const detachVaultKey = deps.detachVaultKey ?? realDetachVaultKey
  const killSidecarChildren = deps.killSidecarChildren ?? killRegisteredSidecarChildren
  const log = deps.log ?? realLog
  const now = deps.now ?? (() => performance.now())
  const startedAt = now()
  try {
    ctx?.workspace.beginLock()
  } catch {
    /* best-effort */
  }
  try {
    void ctx?.localApi?.stop().catch(() => {})
  } catch {
    /* best-effort */
  }
  // #964 security round (F2): abort every plaintext and knowledge-pack operation in flight and shred the transients
  // they registered (a preview, import, re-index, dictation, export or OCR task's decrypted `.parse*` copy; a pack
  // operation's `library.<n>.xml`), as Lock now and the quit teardown do (#237, #301). Nothing here can await their
  // settle, so a parser that cannot cancel has its file shredded under it: the lock's own rule at its bound. All
  // four calls are synchronous and never throw; each has its own try all the same, as in the lock path. The pack
  // service's `zim-transient/` cleanup is left to the next session start: kiwix-serve still runs until the reap.
  let swept = 0
  try {
    ctx?.plaintextOps?.abortAll()
  } catch {
    /* best-effort */
  }
  try {
    ctx?.zimOps?.abortAll()
  } catch {
    /* best-effort */
  }
  try {
    swept += ctx?.plaintextOps?.sweepRegistered() ?? 0
  } catch {
    /* best-effort */
  }
  try {
    swept += ctx?.zimOps?.sweepRegistered() ?? 0
  } catch {
    /* best-effort */
  }
  try {
    // Before the flush, so it lands in the encrypted log; a count only.
    if (swept > 0) log.info('emergency lock: swept registered transients', { swept })
  } catch {
    /* a log line must never stop the lock */
  }
  let lockFailed = false
  // T7.1 part A2: whether a workspace is open, read after the latch and before the lock, and the lock's own answer.
  const open = workspaceOpen(ctx)
  let answer: ShutdownLockOutcome | null = null
  // #982: the budget as an absolute deadline on this lock's own clock; the lock reports a cut overwrite back.
  let shredCut = false
  const budget =
    options.budgetMs === undefined
      ? undefined
      : { deadline: startedAt + options.budgetMs, now, onShredCut: () => void (shredCut = true) }
  try {
    detachVaultKey()
    ctx?.workspace.shutdown({ budget, outcome: (outcome) => void (answer = outcome) })
  } catch (err) {
    lockFailed = true
    log.error('emergency lock failed — the next launch recovers the working copy', failureForLog(err))
  }
  // #964 security round (F1): how long the lock took, against the 10 s Electron allows a lost session's `quit`. The
  // key is gone by now, so this line reaches the console and a `plaintext_dev` log, not the encrypted one; the
  // lock's phases are in the perf log (`vault_lock_done`) when HILBERTRAUM_PERF_LOG=1. Content-free. #982: `shredCut`
  // says the budget stopped the overwrite of the working file before its end (the file was unlinked all the same).
  try {
    log.info('emergency lock: finished', { durationMs: Math.round(now() - startedAt), lockFailed, shredCut })
  } catch {
    /* best-effort */
  }
  // #1002 (S-5): the chat runtime is told first, through its own (non-latching) stop, so the reap below is an expected
  // exit for it. Untold, its server dies "on its own", and in a process that lives on (a session end the app outlived)
  // the crash handling ran: a false compatibility-mode notice and audit events, the speed-up latched off for the
  // session, and a dead runtime the next unlock's auto-start took for a running one. The stop marks the server as
  // stopping in its first microtasks, before the reaped child's exit event can be delivered, and drops the runtime.
  try {
    void ctx?.runtime?.stop().catch(() => {})
  } catch {
    /* best-effort */
  }
  try {
    killSidecarChildren()
  } catch {
    /* best-effort */
  }
  // T7.1 part A2 (rulings Q4): the typed result a hand-off from a session-end lock the app survived reads. A workspace
  // still locked (the unlock screen) is `clean` with nothing locked again; one unlocked since is what this lock gave.
  if (!open) return 'clean'
  return lockOutcomeOf(answer)
}

// ---- The Electron app-lifecycle handlers (#238) -------------------

/** The subset of Electron's `will-quit` event the handler uses (kept electron-free for tests). */
export interface WillQuitEventLike {
  preventDefault(): void
}

/**
 * The subset of Electron's `WindowSessionEndEvent` (Windows `session-end`) the handler reads;
 * the macOS `powerMonitor` `shutdown` listener is typed without an event.
 */
export interface SessionEndEventLike {
  reasons?: ReadonlyArray<string>
}

/** The Electron surface the handlers touch — injected so `tests/unit/shutdown.test.ts` drives them. */
export interface AppLifecycleDeps {
  /** The graceful teardown; the real caller binds `performShutdown(ctx, { outcome })`. Never expected to reject. T7.1
   *  part A2: it tells `outcome` the lock's typed result, which an armed hand-off reads (none told hands nothing off). */
  performShutdown: (outcome?: (outcome: LockOutcome) => void) => Promise<void>
  /**
   * The synchronous best-effort lock for a process that is about to be killed without a quit
   * (#248); the real caller binds `emergencyLock(ctx, {}, options)`. Never expected to throw. #982: only the Linux
   * `quit` leg passes `{ budgetMs: QUIT_LOCK_BUDGET_MS }`. T7.1 part A2: its typed result is what a hand-off from a
   * session-end lock the app survived reads (rulings Q4).
   */
  emergencyLock: (options?: EmergencyLockOptions) => LockOutcome | void
  /** `app.exit` — the ONLY way the process leaves once a quit has begun. */
  exit: (code: number) => void
  /** `createWindow` (a macOS Dock click fires `activate` with no window open). */
  createWindow: () => void
  /**
   * How many MAIN windows are open: 0 or 1 (`mainWindow === null ? 0 : 1`), never
   * `BrowserWindow.getAllWindows().length` (#910). The hidden helper windows (the OCR rasterizer,
   * the evidence-pack print window) are windows too, and counting them kept a macOS Dock click
   * from bringing the window back while an OCR run went on.
   */
  mainWindowCount: () => number
  /** `process.platform`: macOS keeps the app open with no window, Windows and Linux quit. */
  platform: NodeJS.Platform
  /** `app.quit()`: the quit the main window's last close starts on Windows and Linux (#910). */
  quit: () => void
  /**
   * `killRegisteredSidecarChildren` — reaps, synchronously and right before `exit`, whatever a
   * deadline-abandoned sidecar stop left behind (the CODE-11 crash-path reaper, reused). A no-op
   * after a teardown that completed: every stopped child unregistered itself on exit.
   */
  killSidecarChildren: () => void
  log: Pick<typeof realLog, 'error' | 'info'>
  /**
   * #1002: the workspace reads `locked` (an encrypted vault waiting for its password). Only then does a Dock click
   * after a session-end lock open a window: a `plaintext_dev` workspace whose database the lock closed reads
   * `uninitialized`, and the window would offer onboarding, whose create builds a vault beside the plaintext data.
   * Absent (or throwing): not locked, so no window, as before #1002.
   */
  workspaceLocked?: () => boolean
  /**
   * App-update T6.12 (F-21, W-58; docs/app-updates.md §3.6 "Quit HilbertRaum"): whether this start is a macOS copy
   * run from the start file's cache folder with no drive root, and the workspace state at this close (`null` before a
   * context exists). Read at each main-window close on macOS: with the fact, a close while the state is not `unlocked`
   * quits, as on Windows and Linux; nothing is unlocked and no run can go. Absent (or throwing): the Mac convention.
   */
  macCacheCopyClose?: () => { macCacheCopy: boolean; state: WorkspaceStateName | null }
  /**
   * App-update T7.9 part B (docs/app-updates.md §5.7 "The older-than-drive notice"; rulings Q6): whether the update
   * service keeps an older-than-drive "yes" (the third start mode, or a later "yes"), and the workspace state at this
   * close (`null` before a context exists: the third mode has none). Read at each main-window close on macOS: with a
   * kept "yes", a close while the state is not `unlocked` quits, as the cache copy's does. Absent (or throwing): the Mac
   * convention.
   */
  olderThanDriveClose?: () => { olderThanDrive: boolean; state: WorkspaceStateName | null }
}

/**
 * App-update T7.1 part A2: a hand-off a redeemed `confirm` armed, as the quit's lifecycle holds it (the update service's
 * `ArmedHandoff`). `afterLock` runs once the quit's lock answered and resolves when the app may exit; `calledOff` ends it
 * before the lock (rulings Q8).
 */
export interface LifecycleHandoff {
  afterLock(outcome: LockOutcome, control: HandoffControl): Promise<void>
  calledOff(): void
}

export interface AppLifecycleHandlers {
  onWillQuit: (event: WillQuitEventLike) => void
  /**
   * App-update T7.1 part A2: the quit a redeemed `confirm` starts hands its hand-off here first, so its `will-quit` hands
   * off after a `clean` lock (record §5.4 "Who hands off"). Answers the hand-off as held here: its `calledOff` drops this
   * closure's hold and the service's armed state (rulings Q8), so a later plain quit hands nothing off.
   */
  armHandoff: (handoff: LifecycleHandoff) => LifecycleHandoff
  /** T7.1 part A2: drops this closure's hold on `handoff` alone (a quit that could not start; the service drops its own). */
  dropHandoff: (handoff: LifecycleHandoff) => void
  /**
   * #1002: Electron's `before-quit`, the first event of every quit (⌘Q, the menu, the Dock, the system's own quit at a
   * shutdown). Records only that a quit began after a session-end lock that left the app running; from then on a Dock
   * click opens no window and an unlock resets nothing, so a quit already under way is never handed a fresh window or
   * a close guard that holds. Any other quit leaves no trace here (a quit the guard's Keep open cancels stays harmless).
   */
  onBeforeQuit: () => void
  /**
   * A Dock click (`activate`), and a second launch with no main window (`index.ts` routes `second-instance` here). No
   * window opens once a quit has begun (#238, #910). #1002: except after a session-end lock that left the app running
   * (a shutdown another app cancelled, by Electron's source not expected to happen): then the window opens, onto the
   * unlock screen, unless the system's quit began since (`onBeforeQuit`).
   */
  onActivate: () => void
  /**
   * #1002: the user unlocked the workspace again (the unlock IPC, on success only). After a session-end lock that left
   * the app running, and only if no quit began since, the closure returns to a normal session: the close guard saves
   * again, ⌘Q runs the quit teardown, a later session end locks as the first one did. In every other state it does
   * nothing: a running quit teardown, a lock whose exit is under way (a signal's, Electron's `quit`), or no session-end
   * lock at all.
   */
  onWorkspaceUnlocked: () => void
  /**
   * The main window is gone (its `closed` event, after the close guard let the close through,
   * #888). On Windows and Linux that quits the app (#910): Electron's own quit
   * (`window-all-closed`) waits for EVERY window, and a hidden helper window (an OCR run, a PDF
   * export's print) kept the app running with no window and the workspace unlocked, then quit
   * synchronously when the helper went — which cancelled the OCR run it had just finished. The
   * quit closes the helpers and goes through `before-quit` → `will-quit` like any other quit
   * (measured on Electron 43.8.6). On macOS the app stays open with no window (the platform
   * convention); a Dock click brings the window back (`onActivate`, `mainWindowCount`), except while
   * a quit that closed the window is still closing the helper windows. `closedForQuit` is the close
   * guard's own answer for this close (`CloseGuard.closedForQuit()`): it let the close go through as
   * part of a quit (⌘Q, Dock Quit), after the save.
   */
  onMainWindowClosed: (closedForQuit: boolean) => void
  /**
   * The OS is ending the session (#248): Windows `session-end` on the main window (a shutdown,
   * restart or log-off — cannot be prevented; the process is killed once the handler returns),
   * or macOS `powerMonitor` `shutdown` (unverified on a Mac — #226). Runs `emergencyLock` once. It does not exit: the
   * OS ends the process, or, after a shutdown another app cancelled (macOS), a later quit or signal does. A later
   * session end, quit or signal locks again first (#977): the user may have unlocked since. #1002: in that state a Dock
   * click opens the window onto the unlock screen (`onActivate`), and an unlock returns the closure to a normal session
   * (`onWorkspaceUnlocked`), unless the system's quit began since (`onBeforeQuit`).
   */
  onSessionEnd: (event?: SessionEndEventLike) => void
  /**
   * #964 (Linux), #977 (macOS): a POSIX termination signal (SIGTERM from `kill`, `systemctl stop`, `launchctl stop`
   * or a forced restart, SIGINT from Ctrl+C in a terminal, SIGHUP when the terminal closes). Electron's own handler
   * turned it into an ordinary quit with one shot: the close guard's question or a failed save held it, and a second
   * signal then killed the app with the workspace unlocked (measured on Electron 43.8.6 Linux: exit 143, no handler
   * run; the same handler is installed on macOS, read from Electron's source). Runs `emergencyLock` once, as a
   * session end does, then `exit(0)`. A signal during a running quit teardown defers to it (the teardown owns the
   * lock and exits from its own finally). After a lock whose exit is under way (a signal's, a quit's, or Electron's
   * `quit`) a signal does nothing. After a session-end lock that left the app running (a shutdown another app
   * cancelled, and the user may have unlocked again since), it runs `emergencyLock` again, which has nothing to do on
   * a workspace still locked, and exits once (#977; `docs/security-model.md` "OS session end locks the workspace").
   */
  onTerminationSignal: (signal: NodeJS.Signals) => void
  /**
   * #964, Linux: Electron's `quit`, the last event before the process ends. A lost session (the display or the D-Bus
   * session bus gone, which is how a log-out usually arrives) ends the app with no `before-quit` and no `will-quit`,
   * only `quit` (measured on Electron 43.8.6 Linux). Runs `emergencyLock` unless a lock already ran: the quit
   * teardown's (whose own `exit` emits this event) or a signal's. Never exits: Electron is already exiting.
   * The crash path's `process.exit(1)` emits `quit` too (measured), after its own `emergencyLock`, which this
   * closure does not see: the second run finds the workspace locked and only repeats the reap.
   * #982: this lock runs inside Electron's fixed 10 s session-loss watchdog, so it is the one that passes a budget
   * (`QUIT_LOCK_BUDGET_MS`): the overwrite of the working file stops at it, and the lock ends encrypted instead of
   * crashing mid-lock on a large workspace or a slow drive.
   */
  onQuitEvent: () => void
  /** True from the first `will-quit`, session end, signal or `quit` lock on (the close guard reads it); #1002: false
   *  again after an unlock that followed a session-end lock which left the app running (`onWorkspaceUnlocked`). */
  isShuttingDown: () => boolean
}

/**
 * ONE factory over ONE `isShuttingDown` closure (#238).
 * Before this, `main/index.ts` held the flag inline: the `will-quit` re-entry branch returned
 * WITHOUT `preventDefault()` — its comment assumed "cleanup already ran", but the flag is set
 * BEFORE `performShutdown` starts, so a second quit while the teardown was still awaiting a
 * sidecar stop (a wedged cold start held it up to 180 s — #244) let Electron's default quit
 * proceed with the working DB still plaintext on the drive: the next launch found a live WAL,
 * declined to preserve it and shredded it — every change since the last lock lost. On macOS a
 * second ⌘Q while the app sits windowless in the Dock reaches exactly that branch. And a Dock
 * click (`activate`) during the parked teardown opened a fresh window against a workspace whose
 * runtime latch and lock latch were already armed.
 *
 * The handlers must share the closure: a per-handler copy of the flag would freeze the
 * activate guard at `false` in production while a test constructing it with `true` still passed.
 * `main/index.ts` cannot be imported under vitest (it takes the single-instance lock and may call
 * `app.exit` at module scope), so everything Electron is injected via `AppLifecycleDeps`.
 *
 * #248 — the OS session-end handler shares it too, so a session end and a quit can never lock
 * twice, whichever arrives first: a session end during a running quit teardown defers to it
 * (that teardown owns the lock and exits from its own finally — on Windows this ordering cannot
 * even occur, `session-end` is a window event and the quit closed every window before
 * `will-quit`); a `will-quit` AFTER the session-end lock exits at once instead of starting the
 * teardown — after the same synchronous lock again, which has nothing to do unless the user unlocked
 * after a cancelled shutdown (#977), and a prevented quit that never exited would make macOS report
 * the app as cancelling the shutdown.
 *
 * #964 — the Linux legs share it as well, and since #977 the signal leg runs on macOS too: a termination
 * signal takes the session-end lock and exits (`onTerminationSignal`), and Electron's `quit`, the one
 * event a lost session still emits on Linux, locks if no lock has run (`onQuitEvent`). Either way there
 * is one lock: a signal during a running teardown defers to it, repeat signals do nothing, and `quit`
 * after the teardown's or a signal's lock does nothing. A `quit` DURING a running teardown is a session
 * lost mid-quit: Electron ends the process as the event returns, so the teardown never reaches its lock,
 * and `onQuitEvent` locks at once. #977: a session-end lock does not end the process, so a session end,
 * quit or signal after it (a shutdown another app cancelled, then a second shutdown, ⌘Q or `kill`) must
 * still lock (the user may have unlocked again) and, for a quit or signal, exit; `appEnding` tells that
 * case from a lock whose exit is already under way (`docs/security-model.md` "OS session end locks the
 * workspace").
 *
 * #1002 — and that survived state is not a dead end: a Dock click opens the window onto the unlock screen, and the
 * user's successful unlock clears `shuttingDown`, `sessionEndLocked` and `lockRan`, so the session after it is an
 * ordinary one (the close guard saves, ⌘Q runs the teardown). Both are gated on "no `before-quit` since the
 * session-end lock" (`quitBegunAfterSessionEnd`): by Electron's source a shutdown that proceeds fires `before-quit` in
 * the same Apple Event as the lock, so no window and no reset can reach the quit that follows. Neither acts on Windows
 * (the process ends with `session-end`) or Linux (its signal and `quit` locks set `appEnding` at once).
 */
/**
 * The line a lock handler writes right before `emergencyLock`, in its own guard (#964 security round, F4): the
 * handler has already marked the lock as run, so a logger that threw there would leave the workspace unlocked with
 * every later signal and `quit` doing nothing. The real sinks swallow their errors; this makes it structural.
 */
function logBeforeLock(line: () => void): void {
  try {
    line()
  } catch {
    /* a log line must never stop the lock */
  }
}

export function createAppLifecycleHandlers(deps: AppLifecycleDeps): AppLifecycleHandlers {
  let shuttingDown = false
  /** The session-end lock ran (nothing awaits; a later `will-quit` has nothing left to do). */
  let sessionEndLocked = false
  /**
   * #964: a lock has run, and nothing clears this: the quit teardown finished (its lock ran, or failed and was
   * logged), or the session-end, signal or `quit` lock ran. Unlike `sessionEndLocked`, which a later `will-quit`
   * clears on its way to the exit, so the `quit` that exit emits still finds it set.
   */
  let lockRan = false
  /**
   * #977: the process is known to be ending: a signal's or a session-end `will-quit`'s own exit, the quit teardown's
   * exit, or Electron's `quit`. A session-end lock alone does not end it (the OS does, and a shutdown another app
   * cancels leaves the app running, perhaps unlocked again), so a later session end, quit or signal still has to lock
   * (`lockAgain`), and a signal still has to end the app: our listener replaced the signal's default action.
   */
  let appEnding = false
  /** Reap the registered sidecar children right before an exit, best-effort. */
  const reap = (): void => {
    try {
      deps.killSidecarChildren()
    } catch {
      /* best-effort */
    }
  }
  /**
   * #977: an end event after a session-end lock that did not end the app (a second session end, a quit or a signal)
   * locks again first: on macOS a shutdown another app cancels leaves the app running, and the user may have unlocked
   * since. The closure cannot see the workspace (no dep reads its state), so this always runs `emergencyLock`. On a
   * workspace still locked (the usual case: the system's own quit right after the `powerMonitor` lock) that is safe
   * and bounded: every step is synchronous, `lock()` and `shutdown()` find no open database and do nothing, the log
   * flush has no key and writes no file, the operation registries are empty, and what is left is the lock latch, the
   * local API's stop, one log line and the reap of any child started since.
   */
  const lockAgain = (line: () => void, failed: string): LockOutcome => {
    try {
      // Logged BEFORE the lock so the line lands in the encrypted log when the workspace was unlocked again.
      logBeforeLock(line)
      // T7.1 part A2 (rulings Q4): its typed result, for a hand-off from the state a session-end lock left.
      return lockOutcomeOf(deps.emergencyLock())
    } catch (err) {
      deps.log.error(failed, failureForLog(err))
      return 'failed'
    }
  }
  /** App-update T7.1 part A2: the hand-off a redeemed `confirm` armed (`armHandoff`), until it is called off or a
   *  `will-quit` takes it after its lock. */
  let armed: LifecycleHandoff | null = null
  /** A `will-quit` runs its teardown or its hand-off: a signal or a session end now asks the hand-off to end (Q11). */
  let quitRunning = false
  /** Such an end was asked: the hand-off spawns nothing (`applying/` absent or complete). */
  let endAsked = false
  /** The hand-off's spawn succeeded: an end asked from now on exits at once and nothing more is written. */
  let pastSpawn = false
  /** The hand-off's `exit` ran: one exit, whichever leg comes first. */
  let exited = false
  const exitOnce = (): void => {
    if (exited) return
    exited = true
    deps.exit(0)
  }
  const control: HandoffControl = {
    endAsked: () => endAsked,
    // T7.1 A2 review B-3: an end asked while the spawn waited for its `spawn` event exits the app as the spawn succeeds
    // (record §5.4 "Who hands off": "after the spawn ... it ends at once").
    spawned: () => {
      pastSpawn = true
      if (endAsked) exitOnce()
    },
    exited: () => exited
  }
  /** T7.1 part A2 (record §5.4 "Order", "End of the app"): the hand-off after the lock, then `app.exit(0)` once; never
   *  a graceful quit. A second `will-quit` meanwhile is ignored (it finds `shuttingDown`). The exit is in a `finally`
   *  (T7.1 A2 review B-4): a log line that throws for a hand-off that rejected still ends the app, and leaves no
   *  unhandled rejection. */
  const handOffThenExit = (handoff: LifecycleHandoff, outcome: LockOutcome): void => {
    void (async () => {
      try {
        await handoff.afterLock(outcome, control)
      } catch (err) {
        deps.log.error('quit: the hand-off failed', failureForLog(err))
      } finally {
        exitOnce()
      }
    })().catch(() => undefined)
  }
  /**
   * T7.1 A2 review B-1 (record §5.4 "Who hands off", owner 2026-12-12 "Call it off"): a session-end, signal or `quit`
   * lock of this closure's own (never the quit teardown's) that runs while a hand-off is armed calls it off first: both
   * holds dropped, and the service writes its one `handoff-aborted` line before the lock; nothing is written under
   * `updates/applying/` and the update stays staged. A call-off that throws never keeps the lock from running.
   */
  const callOffArmed = (): void => {
    const handoff = armed
    if (handoff === null) return
    armed = null
    try {
      handoff.calledOff()
    } catch (err) {
      try {
        deps.log.error('quit: the armed hand-off could not be called off', failureForLog(err))
      } catch {
        /* the lock runs regardless */
      }
    }
  }
  /** T7.1 part A2 (rulings Q11): a signal or a session end while a `will-quit` runs asks its hand-off to end; after the
   *  spawn the app exits at once (true: nothing more to do here). */
  const endDuringQuit = (): boolean => {
    if (!quitRunning) return false
    endAsked = true
    if (!pastSpawn) return false
    exitOnce()
    return true
  }
  /**
   * #910: the main window's last close started the quit (Windows, Linux), or closed through one (macOS ⌘Q or
   * Dock Quit). Until its `will-quit` the quit is still closing the helper windows (a few ms, measured; longer
   * during a print), and a second launch or a Dock click then must not open a window into it.
   */
  let quitAfterLastClose = false
  /**
   * #1002: a quit began (`before-quit`) after a session-end lock that left the app running. By Electron's source the
   * system's quit follows the macOS `powerMonitor` lock inside the same Apple Event, so in a shutdown that proceeds this
   * is set before any Dock click or unlock can be dispatched; from then on neither opens a window nor resets the
   * closure into that quit. Nothing clears it: that quit ends at its `will-quit`, which exits.
   */
  let quitBegunAfterSessionEnd = false
  /** #1002: the session-end lock ran, and no exit is under way (the OS ends the process, or, after a shutdown another
   *  app cancelled, the app runs on locked). */
  const sessionEndSurvived = (): boolean => sessionEndLocked && !appEnding
  /** #1002: an encrypted workspace waits for its password (`AppLifecycleDeps.workspaceLocked`); false on any doubt. */
  const workspaceLocked = (): boolean => {
    try {
      return deps.workspaceLocked?.() === true
    } catch {
      return false
    }
  }
  /** App-update T6.12: a macOS cache-copy start whose workspace is not unlocked at this close
   *  (`AppLifecycleDeps.macCacheCopyClose`); false on any doubt. */
  const macCacheCopyQuits = (): boolean => {
    try {
      const facts = deps.macCacheCopyClose?.()
      return facts?.macCacheCopy === true && facts.state !== 'unlocked'
    } catch {
      return false
    }
  }
  /** App-update T7.9 part B: a run that keeps an older-than-drive "yes" and whose workspace is not unlocked at this close
   *  (`AppLifecycleDeps.olderThanDriveClose`); false on any doubt. */
  const olderThanDriveQuits = (): boolean => {
    try {
      const facts = deps.olderThanDriveClose?.()
      return facts?.olderThanDrive === true && facts.state !== 'unlocked'
    } catch {
      return false
    }
  }
  return {
    onWillQuit: (event) => {
      // #238: EVERY will-quit is prevented — the first one starts the teardown, any later one
      // arrives while it is still running (the DB is plaintext until `performShutdown` locks
      // it). The teardown's own finally is the only exit; `app.exit` re-emits nothing.
      event.preventDefault()
      if (shuttingDown) {
        if (sessionEndLocked && !appEnding) {
          sessionEndLocked = false // exit once; `app.exit` returns nothing to re-enter with
          appEnding = true
          // #977: lock and reap again right before the exit (`lockAgain`). On a normal macOS shutdown this is the
          // system's quit right after the `powerMonitor` lock, with nothing left to lock; after a shutdown another app
          // cancelled it is a later ⌘Q, perhaps after a fresh unlock. A background model auto-start could also have
          // spawned a child since (`emergencyLock` arms the workspace latch, not the runtime latch). After a lock whose
          // exit is already under way (a signal's, Electron's `quit`), nothing: one exit.
          quitRunning = true
          const outcome = lockAgain(
            () => deps.log.info('quit: after a session-end lock — locking workspace again'),
            'quit: lock failed'
          )
          // T7.1 part A2 (rulings Q4): an armed hand-off runs from here, with no teardown of its own: this lock (none
          // when the workspace is still locked, `clean`) and its reap were it.
          const handoff = armed
          armed = null
          if (handoff === null) exitOnce()
          else handOffThenExit(handoff, outcome)
        }
        return
      }
      shuttingDown = true
      quitRunning = true
      let outcome: LockOutcome = 'failed'
      void deps
        .performShutdown((answer) => void (outcome = lockOutcomeOf(answer)))
        .catch((err) => deps.log.error('quit: teardown failed', failureForLog(err)))
        .finally(() => {
          lockRan = true
          appEnding = true
          reap()
          // T7.1 part A2 (record §5.4 "Who hands off"): an armed hand-off runs between the lock and the exit; `lockRan`
          // is set first, so the Linux `quit` its exit emits locks nothing again.
          const handoff = armed
          armed = null
          if (handoff === null) exitOnce()
          else handOffThenExit(handoff, outcome)
        })
    },
    armHandoff: (handoff) => {
      armed = handoff
      return {
        afterLock: (outcome, given) => handoff.afterLock(outcome, given),
        calledOff: () => {
          if (armed === handoff) armed = null
          handoff.calledOff()
        }
      }
    },
    dropHandoff: (handoff) => {
      if (armed === handoff) armed = null
    },
    onBeforeQuit: () => {
      // #1002: scoped to the session-end state, so a quit the close guard's Keep open cancels leaves no flag behind (in
      // that state the guard holds no close: `isShuttingDown()` is true, and the quit runs on to its `will-quit`).
      if (sessionEndSurvived()) quitBegunAfterSessionEnd = true
    },
    onActivate: () => {
      // #238: no fresh window once a quit has begun (#910: also the quit the last close started; #1002: also the
      // system's quit after a session-end lock).
      if (quitAfterLastClose || quitBegunAfterSessionEnd) return
      // #1002: a session-end lock that left the app running is no quit: the window opens onto the unlock screen, and
      // only onto that (a `plaintext_dev` workspace reads `uninitialized` once its database closed: no window).
      if (shuttingDown && !(sessionEndSurvived() && workspaceLocked())) return
      // #910: main windows only — a hidden helper window is not a window the user can use.
      if (deps.mainWindowCount() === 0) deps.createWindow()
    },
    onWorkspaceUnlocked: () => {
      // #1002: only after a session-end lock that left the app running, with no quit begun since. A running quit
      // teardown (`lockRan` false, `sessionEndLocked` false), a lock whose exit is under way (`appEnding`) and a normal
      // session (`sessionEndLocked` false) are left as they are.
      if (!sessionEndSurvived() || quitBegunAfterSessionEnd) return
      shuttingDown = false
      sessionEndLocked = false
      lockRan = false
      try {
        deps.log.info('session-end: the workspace was unlocked again — the app runs on as after a start')
      } catch {
        /* a log line must never fail the unlock that called this */
      }
    },
    onMainWindowClosed: (closedForQuit) => {
      // #910: Windows and Linux quit when the main window closes, whatever helper windows are
      // left; the quit closes them. During a quit that is already running the call adds nothing
      // (Electron ignores a nested `app.quit()`: one `before-quit`, one `will-quit`, measured).
      if (deps.platform === 'darwin') {
        // macOS stays open after the red button. A window its guard closed for a quit is not coming back: that
        // quit runs to `will-quit`. (The guard's answer for this close, never the app-level quit flag, which
        // only a guard's consume() clears: a stale one would block every later Dock click.)
        if (closedForQuit) quitAfterLastClose = true
        // App-update T6.12: a cache-copy start quits on the close while no workspace is unlocked (the state at this
        // close, not the run's history), as Windows and Linux do. T7.9 part B: so does a run that keeps an
        // older-than-drive "yes" (rulings Q6).
        else if (macCacheCopyQuits() || olderThanDriveQuits()) {
          quitAfterLastClose = true
          deps.quit()
        }
        return
      }
      quitAfterLastClose = true
      deps.quit()
    },
    onSessionEnd: (event) => {
      // #248: never beside a running quit teardown (see the factory comment). #977: a second session end after a
      // session-end lock that left the app running (a shutdown another app cancelled) locks again, since the user may
      // have unlocked since; after a lock whose exit is under way, nothing.
      if (shuttingDown) {
        if (endDuringQuit()) return
        if (!lockRan) {
          deps.log.info('session-end: a quit teardown is already running — it owns the lock')
        } else if (!appEnding) {
          callOffArmed()
          lockAgain(
            () =>
              deps.log.info('session-end: after a session-end lock — locking workspace again', {
                reasons: event?.reasons ?? []
              }),
            'session-end: lock failed'
          )
        }
        return
      }
      shuttingDown = true
      sessionEndLocked = true
      lockRan = true
      callOffArmed()
      try {
        // Logged BEFORE the lock so the line lands in the encrypted log (the lock flushes it).
        logBeforeLock(() => deps.log.info('session-end: locking workspace', { reasons: event?.reasons ?? [] }))
        deps.emergencyLock()
      } catch (err) {
        deps.log.error('session-end: lock failed', failureForLog(err))
      }
    },
    onTerminationSignal: (signal) => {
      // #964: once only (see the factory comment). A running quit teardown owns the lock and exits from its own
      // finally, bounded by SHUTDOWN_OVERALL_DEADLINE_MS; after a lock whose exit is under way (a signal's, a
      // quit's, or the `quit` leg's, while Electron exits) nothing is left to do. The listener itself stays
      // registered (`index.ts`): without it the next signal would kill the app at once.
      if (shuttingDown) {
        if (endDuringQuit()) return
        if (lockRan && !appEnding) {
          // #977: a session-end lock left the app running (a shutdown another app cancelled), and the user may have
          // unlocked again since. Lock again (`lockAgain`; it also reaps a child started since), then end the app as
          // the signal asked, once.
          appEnding = true
          callOffArmed()
          lockAgain(
            () => deps.log.info('signal: after a session-end lock — locking workspace again', { signal }),
            'signal: lock failed'
          )
          deps.exit(0)
        } else if (!lockRan) {
          deps.log.info('signal: a quit teardown is already running — it owns the lock', { signal })
        }
        return
      }
      shuttingDown = true
      sessionEndLocked = true
      lockRan = true
      callOffArmed()
      try {
        // Logged BEFORE the lock so the line lands in the encrypted log (the lock flushes it).
        logBeforeLock(() => deps.log.info('signal: locking workspace', { signal }))
        deps.emergencyLock()
      } catch (err) {
        deps.log.error('signal: lock failed', failureForLog(err))
      }
      // The listener replaced Electron's handler (which started a quit) and the default action (which ends the
      // process): without this exit the app would run on with its workspace locked.
      appEnding = true
      deps.exit(0)
    },
    onQuitEvent: () => {
      // #964: a lost session emits only `quit`, so this is the first the app hears of it. After a signal's lock, or
      // after a quit teardown that finished (its own `exit` emits `quit` too), nothing is left to do. During a
      // teardown that has not finished, the session was lost mid-quit: Electron ends the process as this returns,
      // so the teardown never reaches its lock, and the lock runs here. Either way the process is ending.
      appEnding = true
      if (quitRunning) endAsked = true // T7.1 part A2: a hand-off not yet spawned spawns nothing
      if (lockRan) return
      const midTeardown = shuttingDown
      shuttingDown = true
      sessionEndLocked = true
      lockRan = true
      callOffArmed()
      try {
        // Logged BEFORE the lock so the line lands in the encrypted log (the lock flushes it).
        logBeforeLock(() =>
          deps.log.info('quit: the session ended before the workspace locked — locking workspace', { midTeardown })
        )
        // #982: the one leg under Electron's 10 s watchdog, so the one lock with a budget.
        deps.emergencyLock({ budgetMs: QUIT_LOCK_BUDGET_MS })
      } catch (err) {
        deps.log.error('quit: lock failed', failureForLog(err))
      }
    },
    isShuttingDown: () => shuttingDown
  }
}

/**
 * App-update T7.1 part A2 (docs/app-updates.md §5.4 "The hand-off channel"; rulings Q2): the quit the update service is
 * handed, made where the quit lives (index.ts) and set on the service right after it is built (backend-start.ts's
 * oneUpdateService). It resolves the lifecycle at call time (made later), hands it the armed hand-off, then starts the
 * quit through `startQuit`, which gets the hand-off as the lifecycle holds it (its `calledOff` drops both holds). A start
 * that throws drops the lifecycle's hold and throws on: the service then drops its own and the `confirm` rejects.
 */
export function handoffQuitFor(
  lifecycle: () => Pick<AppLifecycleHandlers, 'armHandoff' | 'dropHandoff'>,
  startQuit: (held: LifecycleHandoff) => void
): (armed: LifecycleHandoff) => void {
  return (armed) => {
    const handlers = lifecycle()
    const held = handlers.armHandoff(armed)
    try {
      startQuit(held)
    } catch (err) {
      handlers.dropHandoff(armed)
      throw err
    }
  }
}

/** Upper bound on how long quit/lock waits for a cancelled doc-task to unwind (H1/TA-1). */
const SHUTDOWN_TASK_SETTLE_TIMEOUT_MS = 5_000

/**
 * Await the currently-running doc-task's abort-unwind, bounded by a timeout so a wedged handler
 * cannot hang quit (H1/TA-1). The manager persists/shreds its transient synchronously during the
 * unwind while `ctx.db` is open, so this must run before `lock()`. Best-effort — never throws.
 */
async function awaitActiveDocTaskSettled(
  ctx: AppContext | null,
  log: Pick<typeof realLog, 'error'>
): Promise<void> {
  let settle: Promise<void> | undefined
  try {
    settle = ctx?.docTasks?.awaitActiveTaskSettled?.()
  } catch (err) {
    log.error('Error awaiting doc-task settle on quit', failureForLog(err))
    return
  }
  if (!settle) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SHUTDOWN_TASK_SETTLE_TIMEOUT_MS)
    timer.unref()
  })
  try {
    await Promise.race([settle.catch(() => undefined), timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Await the cancelled skill runs within `SHUTDOWN_TASK_SETTLE_TIMEOUT_MS` (#606). A run parked in
 * a save dialog that was already open does not settle; quit proceeds at the bound. Never throws.
 */
async function awaitSkillRunsSettled(
  ctx: AppContext | null,
  log: Pick<typeof realLog, 'error' | 'info'>
): Promise<void> {
  try {
    const settled = await (ctx?.skillRuns?.awaitSettled(SHUTDOWN_TASK_SETTLE_TIMEOUT_MS) ?? true)
    if (!settled) log.info('quit: a skill run was still running at the settle bound')
  } catch (err) {
    log.error('Error settling skill runs on quit', failureForLog(err))
  }
}

/**
 * Await the aborted plaintext operations (preview / re-index / import prepare / dictation /
 * export) within `SHUTDOWN_TASK_SETTLE_TIMEOUT_MS` (#237). Best-effort — never throws.
 */
async function awaitPlaintextOpsSettled(
  ctx: AppContext | null,
  log: Pick<typeof realLog, 'error' | 'info'>
): Promise<void> {
  const ops = ctx?.plaintextOps
  if (!ops) return
  try {
    const settled = await ops.awaitSettled(SHUTDOWN_TASK_SETTLE_TIMEOUT_MS)
    if (!settled) log.info('quit: plaintext operations still running at the settle bound', { live: ops.size() })
  } catch (err) {
    log.error('Error settling plaintext operations on quit', failureForLog(err))
  }
}

/**
 * Await the aborted knowledge-pack operations within `SHUTDOWN_TASK_SETTLE_TIMEOUT_MS`, shred
 * whatever `library.<n>.xml` / `meta-<n>/library.xml` they still track, then run the dedicated
 * `zim-transient/` cleanup (#301, findings H4/M4). Best-effort — quit never fails over a pack.
 * The report says "NOT confirmed" (counts only: no pack title, no path) whenever anything was
 * left behind, e.g. the file of a child that could not be confirmed dead.
 */
async function settleAndCleanZimTransients(
  ctx: AppContext | null,
  log: Pick<typeof realLog, 'error' | 'info'> & Partial<Pick<typeof realLog, 'warn'>>
): Promise<void> {
  const ops = ctx?.zimOps
  const zim = ctx?.zim
  if (!ops && !zim) return
  const warn = log.warn ?? log.info
  try {
    if (ops) {
      const settled = await ops.awaitSettled(SHUTDOWN_TASK_SETTLE_TIMEOUT_MS)
      if (!settled) {
        log.info('quit: knowledge-pack operations still running at the settle bound', { live: ops.size() })
      }
      const swept = ops.sweepRegistered()
      if (swept > 0) log.info('quit: swept registered knowledge-pack transients', { swept })
    }
    const report = zim?.cleanupTransients('quit')
    if (!report) return
    if (report.confirmed) log.info('quit: ZIM transients cleaned')
    else
      warn('quit: ZIM cleanup NOT confirmed', {
        kept: report.kept,
        unknownEntries: report.unknownEntries,
        unsettledOps: report.unsettledOps,
        unconfirmedChildren: report.unconfirmedChildren
      })
  } catch (err) {
    log.error('Error settling knowledge-pack operations on quit', failureForLog(err))
  }
}

/** Shred every still-registered `.parse*` transient (only registered paths — never a stored copy). */
function sweepPlaintextOps(ctx: AppContext | null, log: Pick<typeof realLog, 'error' | 'info'>): void {
  try {
    const swept = ctx?.plaintextOps?.sweepRegistered() ?? 0
    if (swept > 0) log.info('quit: swept registered plaintext transients', { swept })
  } catch (err) {
    log.error('Error sweeping plaintext transients on quit', failureForLog(err))
  }
}
