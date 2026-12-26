import { describe, it, expect, vi } from 'vitest'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  performShutdown,
  createAppLifecycleHandlers,
  emergencyLock,
  handoffQuitFor,
  QUIT_LOCK_BUDGET_MS,
  SHUTDOWN_OVERALL_DEADLINE_MS,
  type AppLifecycleHandlers,
  type LifecycleHandoff
} from '../../src/main/shutdown'
import type { AppContext } from '../../src/main/services/context'
import type { LockOutcome } from '../../src/main/services/updates/handoff-spawn'
import type { WorkspaceStateName } from '../../src/shared/types'
import { WorkspaceController, encryptFile, workspaceAdmitsWork, type LockOptions } from '../../src/main/services/workspace-vault'
import { endedEarlyCause } from '../../src/main/services/chat/ended-early'
import { createPlaintextOps } from '../../src/main/services/ingestion/plaintext-ops'
import { tempRoot } from '../helpers/db-fixtures'
import { until } from '../helpers/hang-budget'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { ENCRYPTION_REQUIRED, freshVaultPaths, lockedVault, unlockedController, type FreshVaultPaths } from '../helpers/vault-fixtures'
import { workspaceStandIn } from '../helpers/workspace-stand-in'

// REL-4 (full-audit-2026-06-29 follow-up): the QUIT teardown must abort in-flight chat/RAG streams
// BEFORE runtime.stop() — like the workspace-LOCK path — so a partial reply unwinds as an ABORT and
// persists (generateAssistantMessage), instead of the sidecar being killed mid-stream (a non-abort
// error that loses the partial). performShutdown was extracted from main/index.ts to make this
// ordering unit-testable with a fake ctx. The whole sequence: abort build + abort streams → stop
// sidecars → detach log → lock.

/** A logger the ordering tests do not care about (`error` + `info` — the quit path logs both). */
const quietLog = { error: () => undefined, info: () => undefined }

/** A fake AbortController that records when it is aborted, so the test can assert ordering. */
function recordingController(order: string[], label: string): AbortController {
  const ctl = {
    signal: { aborted: false } as unknown as AbortSignal,
    abort: () => {
      ;(ctl.signal as { aborted: boolean }).aborted = true
      order.push(label)
    }
  }
  return ctl as unknown as AbortController
}

function fakeCtx(order: string[]): AppContext {
  const stop = (label: string) => async () => {
    order.push(label)
  }
  return {
    docTasks: {
      abortActiveBuild: () => order.push('abort-build'),
      // TA-1 (H1): quit flushes the whole doc-task pipeline (running + queued) before the
      // sidecars stop, and awaits the running task's abort-unwind settle before lock().
      cancelAllDocTasks: () => order.push('cancel-tasks'),
      awaitActiveTaskSettled: async () => {
        order.push('task-settle')
      }
    },
    // TG-4: the Translate-view job service is aborted on quit too (before the sidecar stop below),
    // so its next window can't respawn the server being killed.
    translateJobs: { stop: stop('translateJobs.stop') },
    // #606: every skill run and the benchmark's speed leg are cancelled before the model stops, and
    // the runs' settle is awaited before lock().
    skillRuns: {
      cancelAll: () => order.push('skill-runs.cancel'),
      cancelModelRuns: () => order.push('skill-runs.cancel-model'),
      awaitSettled: async () => {
        order.push('skill-runs.settle')
        return true
      }
    },
    cancelBenchmark: () => order.push('benchmark.cancel'),
    // CODE-3 (full-audit 2026-07-11): the manager's permanent shutdown latch is armed FIRST,
    // before anything else runtime-related, so a background auto-start whose weight hash
    // completes during this teardown can never enqueue a fresh start after the stop.
    runtime: { shutdown: () => order.push('runtime.latch'), stop: stop('runtime.stop') },
    embedder: { stop: stop('embedder.stop') },
    reranker: { stop: stop('reranker.stop') },
    transcriber: { stop: stop('transcriber.stop') },
    ocrEngine: { stop: stop('ocr.stop') },
    vision: { stop: stop('vision.stop') },
    translator: { stop: stop('translator.stop') },
    // Local-api wave: the endpoint's stop() (aborts external streams, closes sockets)
    // runs BEFORE the sidecar stops, so no outside caller holds the model mid-teardown.
    localApi: { stop: stop('localApi.stop') },
    // #237: the plaintext-operation registry (preview / re-index / import / dictation / export)
    // is aborted with the other aborts, settled after the doc-task settle, swept before lock.
    plaintextOps: {
      abortAll: () => order.push('plaintext.abort'),
      awaitSettled: async () => {
        order.push('plaintext.settle')
        return true
      },
      sweepRegistered: () => {
        order.push('plaintext.sweep')
        return 0
      },
      size: () => 0
    },
    // Issue #51: quit calls workspace.shutdown() (lock + plaintext checkpoint/close). The
    // ordering event keeps its historical 'lock' label — every assertion below pins it. The stand-in
    // carries the real controller's AUD-02 latch (`beginLock`); a stand-in without it would throw
    // into the best-effort catch on every row. Quit's arm is lock-admission-race.test.ts's.
    workspace: workspaceStandIn({}, { shutdown: () => order.push('lock') })
  } as unknown as AppContext
}

describe('performShutdown ordering (REL-4)', () => {
  it('aborts in-flight streams BEFORE stopping the runtime, then detaches the log, then locks', async () => {
    const order: string[] = []
    const controller = recordingController(order, 'abort-stream')
    const streams = new Map<string, AbortController>([['c1', controller]])

    await performShutdown(fakeCtx(order), {
      inFlightStreams: streams,
      detachVaultKey: () => order.push('detach'),
      log: quietLog
    })

    // The stream WAS aborted (reds if the REL-4 abort loop is removed).
    expect(controller.signal.aborted).toBe(true)
    expect(order).toContain('abort-stream')

    const i = (label: string): number => order.indexOf(label)
    // CODE-3 (full-audit 2026-07-11): the runtime manager's permanent shutdown latch is the
    // FIRST thing the teardown does — armed before the aborts and before every sidecar stop,
    // so a racing auto-start (its multi-GB hash just completed) finds start() latched no
    // matter where in this sequence it lands.
    expect(i('runtime.latch')).toBe(0)
    expect(i('runtime.latch')).toBeLessThan(i('abort-build'))
    expect(i('runtime.latch')).toBeLessThan(i('runtime.stop'))
    // Streams aborted before EVERY sidecar stop — so the partial persists (DB still open) before
    // the sidecar dies.
    expect(i('abort-stream')).toBeGreaterThanOrEqual(0)
    expect(i('abort-stream')).toBeLessThan(i('runtime.stop'))
    expect(i('abort-build')).toBeLessThan(i('runtime.stop'))
    // TG-4: the Translate-view job is aborted BEFORE the translator sidecar is stopped, so a queued
    // next window can't lazily respawn the server being killed.
    expect(i('translateJobs.stop')).toBeGreaterThanOrEqual(0)
    expect(i('translateJobs.stop')).toBeLessThan(i('translator.stop'))
    // TA-1 (H1): the doc-task pipeline is flushed BEFORE the translator (and every) sidecar stops,
    // so a running/queued translation can't materialize a half-translated transient during teardown.
    expect(i('cancel-tasks')).toBeGreaterThanOrEqual(0)
    expect(i('cancel-tasks')).toBeLessThan(i('translator.stop'))
    // Local-api wave: the endpoint dies BEFORE the runtime sidecar, so no external caller
    // can reach (or hold a stream on) the model while the children are killed.
    expect(i('localApi.stop')).toBeGreaterThanOrEqual(0)
    expect(i('localApi.stop')).toBeLessThan(i('runtime.stop'))
    // …and its abort-unwind SETTLE is awaited after the sidecar stop, before the vault re-encrypts.
    expect(i('task-settle')).toBeGreaterThan(i('runtime.stop'))
    expect(i('task-settle')).toBeLessThan(i('lock'))
    // #606: every skill run (whatever its tool — never only the model's) and the benchmark's speed
    // leg end as cancels BEFORE the model stops: left running, a redaction whose request died with the
    // sidecar fell back to the rule-based floor and opened its save dialog. The runs' settle follows
    // the sidecar stop, before the vault re-encrypts.
    expect(i('skill-runs.cancel')).toBeGreaterThanOrEqual(0)
    expect(i('skill-runs.cancel')).toBeLessThan(i('runtime.stop'))
    expect(order).not.toContain('skill-runs.cancel-model')
    expect(i('benchmark.cancel')).toBeGreaterThanOrEqual(0)
    expect(i('benchmark.cancel')).toBeLessThan(i('runtime.stop'))
    expect(i('skill-runs.settle')).toBeGreaterThan(i('runtime.stop'))
    expect(i('skill-runs.settle')).toBeLessThan(i('lock'))
    // Sidecars stopped before the log detaches and the vault re-encrypts; lock() is last of all.
    expect(i('runtime.stop')).toBeLessThan(i('detach'))
    expect(i('detach')).toBeLessThan(i('lock'))
    expect(i('lock')).toBe(order.length - 1)
  })

  it('skips an already-aborted controller and still completes the teardown', async () => {
    const order: string[] = []
    const already = recordingController(order, 'should-not-fire')
    ;(already.signal as { aborted: boolean }).aborted = true // already aborted (e.g. user Stop)

    await performShutdown(fakeCtx(order), {
      inFlightStreams: new Map([['c1', already]]),
      detachVaultKey: () => order.push('detach'),
      log: quietLog
    })

    expect(order).not.toContain('should-not-fire') // not re-aborted
    expect(order).toContain('runtime.stop')
    expect(order[order.length - 1]).toBe('lock') // teardown still ran to completion
  })

  // #612: quit locks the workspace too, so it ends an answer with the lock's cause — the partial is
  // then saved marked and reads "Reply stopped" after the next unlock. The persist side, end to end:
  // the lock-handler test in workspace-ipc.test.ts. A real controller, for the reason it carries.
  it('aborts in-flight streams with the lock cause, so a cut answer is saved marked (#612)', async () => {
    const running = new AbortController()

    await performShutdown(fakeCtx([]), {
      inFlightStreams: new Map([['c1', running]]),
      detachVaultKey: () => undefined,
      log: quietLog
    })

    expect(endedEarlyCause(running.signal)).toBe('lock')
  })

  it('is a safe no-op-ish call with a null ctx (crash/early-quit path)', async () => {
    const order: string[] = []
    await expect(
      performShutdown(null, {
        inFlightStreams: new Map(),
        detachVaultKey: () => order.push('detach'),
        log: quietLog
      })
    ).resolves.toBeUndefined()
    expect(order).toEqual(['detach']) // only the always-runs detach fired; no ctx calls threw
  })

  // R1 (full-audit-2026-06-30, Phase C): aborting a stream is not enough — the partial reply
  // persists in the stream's OWN promise (the abort-unwind → appendMessage), which the teardown
  // never awaited. The quit path now AWAITS each in-flight stream's SETTLE (after the sidecar stop,
  // before detach/lock), so the partial persists deterministically while the DB is still open.
  it('AWAITS each in-flight stream settle before locking (R1)', async () => {
    const order: string[] = []
    const controller = recordingController(order, 'abort-stream')
    let persist!: () => void
    const settled = new Map<string, Promise<void>>([
      [
        'c1',
        new Promise<void>((r) => {
          persist = () => {
            order.push('persist')
            r()
          }
        })
      ]
    ])

    const p = performShutdown(fakeCtx(order), {
      inFlightStreams: new Map([['c1', controller]]),
      streamSettled: settled,
      detachVaultKey: () => order.push('detach'),
      log: quietLog
    })

    const tick = (): Promise<void> => new Promise((r) => setImmediate(r))
    await until(() => order.includes('runtime.stop'), 'the runtime stop')
    await tick()
    await tick()
    // The sidecars were stopped, but lock() has NOT run — the teardown is blocked on the settle.
    expect(order).toContain('runtime.stop')
    expect(order).not.toContain('persist')
    expect(order).not.toContain('lock')

    persist() // the aborted partial finished persisting → settle resolves
    await p

    // The partial persisted BEFORE the vault re-encrypted; lock() is last of all.
    expect(order.indexOf('persist')).toBeGreaterThan(order.indexOf('runtime.stop'))
    expect(order.indexOf('persist')).toBeLessThan(order.indexOf('lock'))
    expect(order[order.length - 1]).toBe('lock')
  })

  // H1 (TA-1): the flushed doc-task's abort-unwind (which materializes/shreds its transient
  // synchronously while the DB is open) must SETTLE before lock() closes the DB. The quit path
  // awaits `ctx.docTasks.awaitActiveTaskSettled()` (bounded) after the sidecar stop, before lock.
  // #606: the same for the cancelled skill runs, which record their cancel in `skill_runs`.
  type SettleCtx = {
    docTasks: { awaitActiveTaskSettled: () => Promise<void> }
    skillRuns: { awaitSettled: () => Promise<boolean> }
  }
  it.each([
    ['doc-task (H1)', (ctx: SettleCtx, settle: () => Promise<void>) => (ctx.docTasks.awaitActiveTaskSettled = settle)],
    ['skill-run (#606)', (ctx: SettleCtx, settle: () => Promise<void>) => (ctx.skillRuns.awaitSettled = () => settle().then(() => true))]
  ])('AWAITS the cancelled %s settle before locking', async (_lane, install) => {
    const order: string[] = []
    let unwind!: () => void
    const ctx = fakeCtx(order) as unknown as SettleCtx
    // Override the resolved-immediately settle with one the test controls.
    install(ctx, () =>
      new Promise<void>((r) => {
        unwind = () => {
          order.push('unwound')
          r()
        }
      })
    )

    const p = performShutdown(ctx as unknown as AppContext, {
      inFlightStreams: new Map(),
      detachVaultKey: () => order.push('detach'),
      log: quietLog
    })

    const tick = (): Promise<void> => new Promise((r) => setImmediate(r))
    await until(() => order.includes('runtime.stop'), 'the runtime stop')
    await tick()
    await tick()
    // The sidecars stopped, but lock() has NOT run — the teardown is blocked on the settle.
    expect(order).toContain('runtime.stop')
    expect(order).not.toContain('unwound')
    expect(order).not.toContain('lock')

    unwind() // the aborted task / run finished unwinding (its DB writes) → settle resolves
    await p

    // The abort-unwind finished BEFORE the vault re-encrypted; lock() is last of all.
    expect(order.indexOf('unwound')).toBeGreaterThan(order.indexOf('runtime.stop'))
    expect(order.indexOf('unwound')).toBeLessThan(order.indexOf('lock'))
    expect(order[order.length - 1]).toBe('lock')
  })

  // #237: a preview / re-index / import-prepare / dictation / export in flight is aborted with
  // the other aborts (before any sidecar stop), its settle awaited after the doc-task settle, and
  // its still-registered transients shredded before the log flush + lock.
  it('aborts, settles and sweeps the plaintext operations — abort before the sidecars, sweep before lock (#237)', async () => {
    const order: string[] = []
    await performShutdown(fakeCtx(order), {
      inFlightStreams: new Map(),
      detachVaultKey: () => order.push('detach'),
      log: quietLog
    })
    const i = (label: string): number => order.indexOf(label)
    expect(i('plaintext.abort')).toBeGreaterThanOrEqual(0)
    expect(i('plaintext.abort')).toBeLessThan(i('runtime.stop'))
    expect(i('plaintext.settle')).toBeGreaterThan(i('task-settle'))
    expect(i('plaintext.sweep')).toBeGreaterThan(i('plaintext.settle'))
    expect(i('plaintext.sweep')).toBeLessThan(i('detach'))
    expect(i('lock')).toBe(order.length - 1)
  })
})

// ---- #238 / #230 — the quit handler itself ------------------
//
// B1 (the review's `o1-double-quit` reproduction, ported and INVERTED): `isShuttingDown` is set
// before `performShutdown` starts, and the re-entry branch of the `will-quit` handler returned
// WITHOUT `event.preventDefault()`, so a second quit while the teardown was parked (a wedged
// sidecar stop — the 180 s health window (#244)) let Electron's default quit proceed with the working DB still
// plaintext on the drive. The one parked point is `embedder.stop()`.
//
// Does not prove: that Electron re-emits `will-quit` after a prevented one (documentation-derived;
// on macOS the default Quit role re-runs before-quit → will-quit for a second ⌘Q).

/** A fake ctx whose every member resolves immediately EXCEPT `embedder.stop`, which parks. */
function parkedCtx(order: string[]): { ctx: AppContext; release: () => void } {
  let release: () => void = () => undefined
  const ctx = fakeCtx(order) as unknown as { embedder: { stop: () => Promise<void> } }
  ctx.embedder.stop = () => {
    order.push('embedder.stop(parked)')
    return new Promise<void>((r) => {
      release = r
    })
  }
  return { ctx: ctx as unknown as AppContext, release: () => release() }
}

/** The `{preventDefault, defaultPrevented}` subset of Electron's `will-quit` event. */
function quitEvent(): { preventDefault: () => void; defaultPrevented: boolean } {
  const ev = {
    defaultPrevented: false,
    preventDefault: () => {
      ev.defaultPrevented = true
    }
  }
  return ev
}

/** Let the parked teardown run up to its park point (the paper's 30-iteration drain). */
async function drain(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r))
}


describe('will-quit re-entry during a parked teardown (#238, B1 inverted)', () => {
  /** The real `will-quit` handler over the real `performShutdown`, parked on `embedder.stop()`. */
  function harness() {
    const order: string[] = []
    const exits: number[] = []
    const { ctx, release } = parkedCtx(order)
    const handlers = createAppLifecycleHandlers({
      performShutdown: () =>
        performShutdown(ctx, {
          inFlightStreams: new Map(),
          detachVaultKey: () => order.push('detach'),
          log: quietLog
        }),
      emergencyLock: () => void order.push('emergency-lock'),
      exit: (code) => {
        order.push('exit')
        exits.push(code)
      },
      createWindow: () => order.push('createWindow'),
      mainWindowCount: () => 0,
      platform: 'darwin',
      quit: () => order.push('quit'),
      killSidecarChildren: () => order.push('reap'),
      log: quietLog
    })
    return { order, exits, release, handlers }
  }

  it('prevents the SECOND will-quit too; the lock runs exactly once, after release, then exit', async () => {
    const { order, exits, release, handlers } = harness()

    const first = quitEvent()
    handlers.onWillQuit(first)
    await drain()
    expect(first.defaultPrevented).toBe(true)
    expect(order).toContain('embedder.stop(parked)') // the teardown is parked mid-sidecar-stop
    expect(order).not.toContain('lock') // …so the working DB is still plaintext
    expect(exits).toEqual([])

    const second = quitEvent()
    handlers.onWillQuit(second)
    await drain()
    // INVERTED B1: the re-entry must be prevented as well — nothing but the teardown's own
    // completion may release the quit while the vault is unlocked.
    expect(second.defaultPrevented).toBe(true)
    expect(order).not.toContain('lock')
    expect(exits).toEqual([])

    release()
    await drain()
    expect(order.filter((l) => l === 'lock')).toHaveLength(1)
    // lock → (reap whatever a deadline-abandoned stop left) → exit, exactly once, from the finally.
    expect(order.slice(-3)).toEqual(['lock', 'reap', 'exit'])
    expect(exits).toEqual([0])
  })

  it('reaches the re-entry branch while the vault is still UNLOCKED and prevents there too (fresh closure)', async () => {
    const { order, exits, handlers } = harness()
    handlers.onWillQuit(quitEvent())
    await drain()
    expect(handlers.isShuttingDown()).toBe(true)
    expect(order).not.toContain('lock') // the re-entry below happens with the DB open
    const reentry = quitEvent()
    handlers.onWillQuit(reentry)
    expect(reentry.defaultPrevented).toBe(true)
    expect(exits).toEqual([]) // never released by the re-entry
  })
})

describe('activate during a parked teardown (#238)', () => {
  it('does not create a window once a quit began (Dock click while the teardown is parked)', async () => {
    let windows = 0
    let created = 0
    const handlers = createAppLifecycleHandlers({
      performShutdown: () => new Promise<void>(() => {}), // parked forever
      emergencyLock: () => undefined,
      exit: () => undefined,
      createWindow: () => {
        created++
        windows++
      },
      mainWindowCount: () => windows,
      platform: 'darwin',
      quit: () => undefined,
      killSidecarChildren: () => undefined,
      log: quietLog
    })
    handlers.onActivate()
    expect(created).toBe(1) // a normal Dock click with no window creates one
    // The user closed the window; the app stays in the Dock (macOS). A hidden OCR or print window may still be open:
    // only the main window counts (#910; index.ts binds `mainWindowCount` to `mainWindow`, pinned below).
    windows = 0
    handlers.onWillQuit(quitEvent())
    expect(handlers.isShuttingDown()).toBe(true)
    handlers.onActivate()
    expect(created).toBe(1) // no fresh window against a workspace whose lock latch is armed
  })
})

// #910: Electron quits on its own (`window-all-closed`) only once EVERY window is gone, and the OCR rasterizer and
// the PDF print window are hidden windows. An X during an OCR run left the app running with no window and the
// workspace unlocked, then quit synchronously when the run's window went, which cancelled the run it had just
// finished. The main window's own `closed` now quits on Windows and Linux; the quit closes the helpers (real
// Electron: close-guard-electron-smoke.test.ts, the `helper` scenario).
describe('the main window’s last close quits on Windows and Linux (#910)', () => {
  it.each<[NodeJS.Platform, boolean, string[]]>([
    ['win32', false, ['quit']],
    ['linux', false, ['quit']],
    ['darwin', false, ['createWindow']],
    ['darwin', true, []]
  ])(
    'the main window closed on %s (its guard closed it for a quit: %s), then a Dock click or a second launch: %j',
    (platform, closedForQuit, expected) => {
      const order: string[] = []
      const handlers = createAppLifecycleHandlers({
        performShutdown: async () => undefined,
        emergencyLock: () => undefined,
        exit: () => undefined,
        createWindow: () => order.push('createWindow'),
        mainWindowCount: () => 0, // a hidden OCR or print window may be open: it does not count
        platform,
        quit: () => order.push('quit'),
        killSidecarChildren: () => undefined,
        log: quietLog
      })
      handlers.onMainWindowClosed(closedForQuit)
      // Windows and Linux: the close quits, and a second launch while that quit still closes the helper windows
      // (before its `will-quit`) opens nothing into it. macOS keeps the app open with no window after the red
      // button, and the Dock click (or a second launch, which index.ts sends the same way) brings the window back;
      // after ⌘Q or Dock Quit the guard closed the window for the quit, which runs on to `will-quit`, so nothing
      // opens into it (review N-9; the guard's own answer for this close, code review).
      handlers.onActivate()
      expect(order).toEqual(expected)
    }
  )

  it('index.ts wires it: the closed handler quits, activate counts the main window only, a second launch falls back to activate', () => {
    // Source-text pin (the idiom above): index.ts cannot be imported under vitest.
    const src = readFileSync(join(__dirname, '../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(
      /win\.on\('closed', \(\) => \{\n\s*trustedSenders\.delete\(senderId\)\n\s*if \(mainWindow === win\) mainWindow = null\n\s*lifecycle\.onMainWindowClosed\(closeGuard\.closedForQuit\(\)\)\n\s*\}\)/
    )
    expect(src).toContain('mainWindowCount: () => (mainWindow === null ? 0 : 1),')
    expect(src).toContain('platform: process.platform,')
    expect(src).toContain('quit: () => app.quit(),')
    // A hidden helper window must never count as the window a Dock click or a second launch brings back.
    expect(src).not.toMatch(/getAllWindows\(\)\.length/)
    // With no main window (macOS after the red button, or a quit teardown), a second launch takes the Dock
    // click's path, which opens no window once a quit has begun. (`app.isReady()` is a belt: Electron emits the
    // event only after `ready`.)
    expect(src).toMatch(
      /app\.on\('second-instance', \(\) => \{\n\s*if \(mainWindow\) \{[^}]*\} else if \(app\.isReady\(\)\) \{\n(?:\s*\/\/[^\n]*\n)*\s*lifecycle\.onActivate\(\)\n\s*\}\n\s*\}\)/
    )
  })
})

// App-update T6.12 (F-21; docs/app-updates.md §3.6 "Quit HilbertRaum"): on a Mac start of the copy the start file keeps
// in the cache, with no drive root, the notice's "Quit HilbertRaum" closes the window, and main quits when the main
// window closes while the workspace state is not `unlocked` (the red button too). The facts are read at the close
// (index.ts hands them in; repo-hygiene.test.ts holds the line): the start's fact and the state's name, null with no
// context (a start that failed). Once unlocked, a close is any Mac close; and Windows and Linux quit as before (#910).
describe('a Mac start of the cached copy with no drive quits when its window closes before an unlock (app-update T6.12)', () => {
  type Facts = { macCacheCopy: boolean; state: WorkspaceStateName | null }
  function closeHarness(platform: NodeJS.Platform, facts: () => Facts) {
    const order: string[] = []
    const handlers = createAppLifecycleHandlers({
      performShutdown: async () => undefined,
      emergencyLock: () => undefined,
      exit: () => undefined,
      createWindow: () => order.push('createWindow'),
      mainWindowCount: () => 0,
      platform,
      // A Dock click that arrives inside the quit (before its `will-quit`) must find the quit begun.
      quit: () => {
        order.push('quit')
        handlers.onActivate()
      },
      killSidecarChildren: () => undefined,
      log: quietLog,
      macCacheCopyClose: facts
    })
    return { order, handlers }
  }

  it.each<[NodeJS.Platform, boolean, Facts['state'], string[]]>([
    ['darwin', true, 'locked', ['quit']],
    ['darwin', true, 'uninitialized', ['quit']],
    // The rule's type admits every state name, so this row stays; but main never reads `start_failed` at the close: the
    // workspace controller never answers it (docs/data-contracts.md), and in a failed start main reads `null` (no
    // context) or, after a late throw, the controller's own state. The outcome is the same: the close quits (T6.9b lens 3
    // m6 (c); docs/app-updates.md §3.6 "Quit HilbertRaum").
    ['darwin', true, 'start_failed', ['quit']],
    ['darwin', true, null, ['quit']],
    ['darwin', true, 'unlocked', ['createWindow']],
    ['darwin', false, 'locked', ['createWindow']],
    ['darwin', false, null, ['createWindow']],
    ['win32', true, 'locked', ['quit']],
    ['win32', false, 'unlocked', ['quit']],
    ['linux', true, 'unlocked', ['quit']],
    ['linux', false, null, ['quit']]
  ])('on %s, the fact %s, the state %s at the close: %j, then a Dock click', (platform, macCacheCopy, state, expected) => {
    const { order, handlers } = closeHarness(platform, () => ({ macCacheCopy, state }))
    handlers.onMainWindowClosed(false)
    handlers.onActivate()
    expect(order).toEqual(expected)
  })

  it('the rule reads the state at each close, not the run’s history: unlocked keeps the app, a close after a lock quits', () => {
    let state: Facts['state'] = 'unlocked'
    const { order, handlers } = closeHarness('darwin', () => ({ macCacheCopy: true, state }))
    handlers.onMainWindowClosed(false)
    handlers.onActivate() // the window comes back
    state = 'locked' // Lock now, then the red button
    handlers.onMainWindowClosed(false)
    handlers.onActivate()
    expect(order).toEqual(['createWindow', 'quit'])
  })

  it('a close a quit already made (⌘Q, Dock Quit) quits nothing more, and a Dock click opens nothing into that quit', () => {
    const { order, handlers } = closeHarness('darwin', () => ({ macCacheCopy: true, state: 'locked' }))
    handlers.onMainWindowClosed(true)
    handlers.onActivate()
    expect(order).toEqual([])
  })

  // The dependency left out is the #910 rows' harness above (`darwin`, not closed for a quit: the window comes back).
  it('a dependency that throws keeps the Mac app open as before', () => {
    const { order, handlers } = closeHarness('darwin', () => {
      throw new Error('the workspace state could not be read')
    })
    handlers.onMainWindowClosed(false)
    handlers.onActivate()
    expect(order).toEqual(['createWindow'])
  })
})

// App-update T7.9 part B (docs/app-updates.md §5.7 "The older-than-drive notice": "Quit: in place of the unlock screen,
// window.close(), and main quits when the main window closes while the workspace state is not `unlocked`"; rulings Q6):
// the cache copy's rule, twinned for a kept older-than-drive "yes" (the third start mode, or a later "yes"). The facts are
// read at the close (index.ts hands them in: backend-start-wiring.test.ts holds the line): whether the update service
// keeps a "yes", and the state's name, null with no context (the third mode has none). In an unlocked workspace the
// notice's Quit is a normal quit (the close guard asks and saves first: part C's slot), so a close there is any Mac close.
describe('a Mac run that answers older than the drive quits when its window closes while not unlocked (app-update T7.9 part B)', () => {
  type Facts = { olderThanDrive: boolean; state: WorkspaceStateName | null }
  function closeHarness(platform: NodeJS.Platform, facts: () => Facts) {
    const order: string[] = []
    const handlers = createAppLifecycleHandlers({
      performShutdown: async () => undefined,
      emergencyLock: () => undefined,
      exit: () => undefined,
      createWindow: () => order.push('createWindow'),
      mainWindowCount: () => 0,
      platform,
      quit: () => {
        order.push('quit')
        handlers.onActivate()
      },
      killSidecarChildren: () => undefined,
      log: quietLog,
      macCacheCopyClose: () => ({ macCacheCopy: false, state: facts().state }),
      olderThanDriveClose: facts
    })
    return { order, handlers }
  }

  it.each<[NodeJS.Platform, boolean, Facts['state'], string[]]>([
    ['darwin', true, null, ['quit']],
    ['darwin', true, 'locked', ['quit']],
    ['darwin', true, 'uninitialized', ['quit']],
    ['darwin', true, 'unlocked', ['createWindow']],
    ['darwin', false, null, ['createWindow']],
    ['darwin', false, 'locked', ['createWindow']],
    ['win32', true, 'locked', ['quit']],
    ['linux', false, 'unlocked', ['quit']]
  ])('on %s, a kept yes %s, the state %s at the close: %j, then a Dock click', (platform, olderThanDrive, state, expected) => {
    const { order, handlers } = closeHarness(platform, () => ({ olderThanDrive, state }))
    handlers.onMainWindowClosed(false)
    handlers.onActivate()
    expect(order).toEqual(expected)
  })

  it('a later yes counts from the close after it: a close before it keeps the app, a close after it quits', () => {
    let olderThanDrive = false
    const { order, handlers } = closeHarness('darwin', () => ({ olderThanDrive, state: 'locked' }))
    handlers.onMainWindowClosed(false)
    handlers.onActivate() // the window comes back
    olderThanDrive = true // a `second-instance` check kept a "yes"
    handlers.onMainWindowClosed(false)
    handlers.onActivate()
    expect(order).toEqual(['createWindow', 'quit'])
  })

  it('a dependency that throws keeps the Mac app open as before', () => {
    const { order, handlers } = closeHarness('darwin', () => {
      throw new Error('the kept answer could not be read')
    })
    handlers.onMainWindowClosed(false)
    handlers.onActivate()
    expect(order).toEqual(['createWindow'])
  })
})

// #248: an OS session end (Windows `session-end` on the main window; macOS `powerMonitor`
// `shutdown`, unverified on a Mac — #226) never passes through `will-quit`, so before this
// handler the process was killed with the working DB still plaintext on the drive and the next
// launch shredded the session delta. The handler runs the crash path's synchronous best-effort
// lock (`emergencyLock`) exactly once, shares the quit closure so a session end and a quit can
// never lock twice, and lets a `will-quit` that follows the lock exit at once (a prevented quit
// that never exits would make macOS report the app as cancelling the shutdown).
describe('OS session end (#248) — a best-effort synchronous lock, exactly once', () => {
  /** The real session-end lock and the real (parkable) quit teardown over ONE fake ctx. */
  function sessionHarness(platform: NodeJS.Platform = 'win32') {
    const order: string[] = []
    const exits: number[] = []
    let windows = 1
    const { ctx, release } = parkedCtx(order)
    const handlers = createAppLifecycleHandlers({
      performShutdown: () =>
        performShutdown(ctx, {
          inFlightStreams: new Map(),
          detachVaultKey: () => order.push('detach'),
          log: quietLog
        }),
      emergencyLock: () =>
        emergencyLock(ctx, {
          detachVaultKey: () => order.push('detach'),
          killSidecarChildren: () => order.push('reap'),
          log: quietLog
        }),
      exit: (code) => {
        order.push('exit')
        exits.push(code)
      },
      createWindow: () => {
        order.push('createWindow')
        windows++
      },
      mainWindowCount: () => windows,
      platform,
      quit: () => order.push('quit'),
      killSidecarChildren: () => order.push('reap'),
      log: quietLog
    })
    return { order, exits, release, handlers, setWindows: (n: number) => void (windows = n) }
  }
  type SessionHarness = ReturnType<typeof sessionHarness>

  /**
   * #977: the real legs over the real `emergencyLock`, on a workspace that can be unlocked again (the stand-in's
   * states), so a row sees whether a lock had anything to do: its `shutdown` records `lock` or `lock(already locked)`.
   */
  function relockHarness() {
    const order: string[] = []
    const exits: number[] = []
    const infos: string[] = []
    const workspace = workspaceStandIn()
    const close = workspace.shutdown
    workspace.shutdown = () => {
      order.push(workspace.isUnlocked() ? 'lock' : 'lock(already locked)')
      close()
    }
    const ctx = { workspace } as unknown as AppContext
    const handlers = createAppLifecycleHandlers({
      performShutdown: async () => undefined,
      emergencyLock: () =>
        emergencyLock(ctx, { detachVaultKey: () => undefined, killSidecarChildren: () => order.push('reap'), log: quietLog }),
      exit: (code) => {
        order.push('exit')
        exits.push(code)
      },
      createWindow: () => undefined,
      mainWindowCount: () => 1,
      platform: 'darwin',
      quit: () => undefined,
      killSidecarChildren: () => order.push('reap'),
      log: { error: () => undefined, info: (message: string) => void infos.push(message) }
    })
    return { order, exits, infos, workspace, handlers }
  }

  it('locks the unlocked workspace SYNCHRONOUSLY on session end — flush, lock, reap — exactly once', () => {
    const { order, exits, handlers } = sessionHarness()
    handlers.onSessionEnd({ reasons: ['shutdown'] })
    // No await: the OS kills the process as soon as the handler returns, so everything that
    // matters happened by now. The local-API stop is fire-and-forget (in-process, no orphan).
    // #964 security round: the plaintext operations are aborted and their transients shredded before the lock.
    // #1002 (S-5): the chat runtime is stopped through its own stop right before the reap, so its reaped server is no
    // crash in a process that lives on.
    expect(order).toEqual(['localApi.stop', 'plaintext.abort', 'plaintext.sweep', 'detach', 'lock', 'runtime.stop', 'reap'])
    expect(handlers.isShuttingDown()).toBe(true)
    expect(exits).toEqual([]) // the lock does not exit by itself — the OS ends the process
  })

  // #977: a later emission runs the lock again (it cannot tell a duplicate from a second shutdown after a cancelled
  // one, when the user may have unlocked); on a workspace still locked it has nothing to lock, and it never exits.
  it('a second emission locks nothing twice: on a workspace still locked its lock has nothing to do', () => {
    const { order, exits, handlers } = relockHarness()
    handlers.onSessionEnd({ reasons: ['logoff'] })
    handlers.onSessionEnd({ reasons: ['logoff'] })
    handlers.onSessionEnd() // the macOS leg carries no event
    expect(order.filter((l) => l === 'lock')).toHaveLength(1)
    expect(order.filter((l) => l === 'lock(already locked)')).toHaveLength(2)
    expect(exits).toEqual([])
  })

  // #964: the signal and `quit` locks too. On Linux Electron skips `will-quit` after either (`app.exit`, a lost
  // session; measured), so this guards the closure, not a measured order: were Electron ever to run its own quit after
  // our lock, the quit would still end at once instead of starting the teardown.
  // After a session-end lock the will-quit exits once, after the same synchronous lock again (#977: nothing to do on a
  // workspace still locked; this stand-in records every call, `relockHarness` shows the difference). After a signal's
  // or `quit`'s lock the exit is already under way: no second lock and no second exit.
  it.each<[string, NodeJS.Platform, (h: SessionHarness) => void, number, number[], string[]]>([
    ['the session-end lock', 'win32', (h) => h.handlers.onSessionEnd(), 2, [0], ['lock', 'runtime.stop', 'reap', 'exit']],
    ['a signal lock', 'linux', (h) => h.handlers.onTerminationSignal('SIGTERM'), 1, [0], ['lock', 'runtime.stop', 'reap', 'exit']],
    ['a lost session’s quit lock', 'linux', (h) => h.handlers.onQuitEvent(), 1, [], ['lock', 'runtime.stop', 'reap']]
  ])('a will-quit AFTER %s starts no teardown and ends with one exit at most', async (_source, platform, lock, locks, expectedExits, tail) => {
    const h = sessionHarness(platform)
    const { order, exits, handlers } = h
    lock(h)
    const ev = quitEvent()
    handlers.onWillQuit(ev)
    await drain()
    expect(ev.defaultPrevented).toBe(true)
    expect(order).not.toContain('embedder.stop(parked)') // the awaited teardown never started
    expect(order.filter((l) => l === 'lock')).toHaveLength(locks)
    expect(exits).toEqual(expectedExits)
    expect(order.slice(-tail.length)).toEqual(tail) // a session end: locked and reaped again right before the exit
    // …and a will-quit re-entry after that is inert too.
    handlers.onWillQuit(quitEvent())
    expect(exits).toEqual(expectedExits)
  })

  it('a session end DURING a parked quit teardown defers to it — the teardown owns the one lock', async () => {
    const { order, exits, release, handlers } = sessionHarness()
    handlers.onWillQuit(quitEvent())
    await drain()
    expect(order).toContain('embedder.stop(parked)')
    expect(order).not.toContain('lock')
    handlers.onSessionEnd({ reasons: ['shutdown'] })
    expect(order).not.toContain('lock') // not a second, competing lock mid-teardown
    release()
    await drain()
    expect(order.filter((l) => l === 'lock')).toHaveLength(1)
    expect(order.slice(-3)).toEqual(['lock', 'reap', 'exit']) // the exit path still reaps
    expect(exits).toEqual([0])
  })

  it('emergencyLock is throw-safe: a lock that throws still reaps the sidecar children', () => {
    const order: string[] = []
    const ctx = {
      localApi: { stop: async () => Promise.reject(new Error('already stopped')) },
      workspace: workspaceStandIn(
        {},
        {
          shutdown: () => {
            order.push('lock(throws)')
            throw new Error('ENOSPC')
          }
        }
      )
    } as unknown as AppContext
    const errors: string[] = []
    emergencyLock(ctx, {
      detachVaultKey: () => order.push('detach'),
      killSidecarChildren: () => order.push('reap'),
      log: { error: (msg: string) => void errors.push(msg), info: () => undefined }
    })
    expect(order).toEqual(['detach', 'lock(throws)', 'reap'])
    expect(errors.length).toBeGreaterThanOrEqual(1)
    // A null ctx (a crash before initBackend) is safe too.
    expect(() =>
      emergencyLock(null, { detachVaultKey: () => undefined, killSidecarChildren: () => undefined, log: quietLog })
    ).not.toThrow()
  })

  // AUD-02 on the session-end / crash path: emergencyLock arms the lock latch before anything else, so work that arrives
  // after it is refused even when the lock itself failed (a full drive) and the workspace is still open. Nothing on this
  // path clears the latch: the process ends.
  it('emergencyLock arms the lock latch first, so a job arriving after a failed lock is still refused', () => {
    const order: string[] = []
    let locking = false
    // Open (the failed lock below leaves it so); the latch reads the row's own `locking`.
    const workspace = workspaceStandIn(
      { locking: () => locking },
      {
        beginLock: () => {
          order.push('beginLock')
          locking = true
        },
        shutdown: () => {
          order.push('lock(throws)')
          throw new Error('ENOSPC')
        }
      }
    )
    const ctx = { localApi: { stop: async () => void order.push('localApi.stop') }, workspace } as unknown as AppContext
    expect(workspaceAdmitsWork(workspace)).toBe(true)

    emergencyLock(ctx, {
      detachVaultKey: () => order.push('detach'),
      killSidecarChildren: () => order.push('reap'),
      log: quietLog
    })
    expect(order).toEqual(['beginLock', 'localApi.stop', 'detach', 'lock(throws)', 'reap'])
    expect(workspaceAdmitsWork(workspace)).toBe(false) // a late doc task, import or analyze: refused
  })

  // #964 security round (F2): a signal, a session end or a crash never runs the quit teardown, which aborts the
  // operations in flight and shreds the decrypted transients they registered (#237, #301). Before, a preview or an
  // import cut by `kill` left its `.parse*` copy on the drive until the next start. The real registry, a real file.
  it.each(['plaintextOps', 'zimOps'] as const)(
    'emergencyLock aborts the %s in flight and shreds their registered transients before the lock',
    (registry) => {
      const transient = join(tempRoot('shutdown-transient'), 'document.parse.md')
      writeFileSync(transient, 'decrypted text')
      const ops = createPlaintextOps()
      const op = ops.register(registry === 'zimOps' ? 'zim-ask' : 'preview')
      op.track(transient)
      let presentAtLock: boolean | null = null
      const ctx = {
        [registry]: ops,
        workspace: workspaceStandIn({}, { shutdown: () => void (presentAtLock = existsSync(transient)) })
      } as unknown as AppContext
      emergencyLock(ctx, { detachVaultKey: () => undefined, killSidecarChildren: () => undefined, log: quietLog })
      expect(op.signal.aborted).toBe(true)
      expect(presentAtLock).toBe(false) // gone before the vault lock ran
      expect(existsSync(transient)).toBe(false)
    }
  )

  // #964 security round (F1): a lost session's `quit` gives the lock about 10 s before Electron crashes the process, so
  // the lock's duration is logged after it, content-free, whichever way it ended. #982: with `shredCut` (changed on
  // purpose: false here, where no budget was given; the budget row below sets it).
  it.each([false, true])('emergencyLock logs its duration after the lock (lock fails: %s)', (fails) => {
    const order: Array<string | [string, unknown]> = []
    const ctx = {
      workspace: workspaceStandIn(
        {},
        {
          shutdown: () => {
            order.push('lock')
            if (fails) throw new Error('ENOSPC')
          }
        }
      )
    } as unknown as AppContext
    emergencyLock(ctx, {
      detachVaultKey: () => undefined,
      killSidecarChildren: () => void order.push('reap'),
      log: { error: () => undefined, info: (message: string, meta?: unknown) => void order.push([message, meta]) }
    })
    expect(order).toEqual([
      'lock',
      [expect.any(String), { durationMs: expect.any(Number), lockFailed: fails, shredCut: false }],
      'reap'
    ])
  })

  // #982 (G-12 option a2): a budget becomes an absolute deadline counted from this lock's own start, on its own clock
  // (the steps before the lock count against it), and a cut overwrite is reported in the duration line. Without a
  // budget the lock gets no deadline: the whole working file is overwritten, as before.
  it('emergencyLock turns a budget into a deadline from its own start and reports a cut overwrite (#982)', () => {
    let t = 1_000
    const received: Array<LockOptions | undefined> = []
    const lines: unknown[] = []
    const ctx = {
      workspace: workspaceStandIn(
        {},
        {
          shutdown: (opts) => {
            received.push(opts)
            t += 9_000 // a lock that ran past its deadline
            opts?.budget?.onShredCut?.()
          }
        }
      )
    } as unknown as AppContext
    const deps = {
      now: () => t,
      detachVaultKey: () => undefined,
      killSidecarChildren: () => undefined,
      log: { error: () => undefined, info: (_message: string, meta?: unknown) => void lines.push(meta) }
    }
    emergencyLock(ctx, deps, { budgetMs: 8_500 })
    expect(received[0]?.budget?.deadline).toBe(9_500)
    expect(received[0]?.budget?.now()).toBe(10_000) // the lock's own clock
    expect(lines).toEqual([{ durationMs: 9_000, lockFailed: false, shredCut: true }])
    emergencyLock(ctx, deps)
    expect(received[1]?.budget).toBeUndefined()
    expect(lines[1]).toEqual({ durationMs: 9_000, lockFailed: false, shredCut: false })
  })

  // #964: on Linux, Electron turns SIGTERM, SIGINT and SIGHUP into an ordinary quit with one shot (the close guard's
  // question or a failed save held it, and a second signal killed the app unlocked: exit 143, measured on Electron
  // 43.8.6 Linux), and a lost session (a log-out) ends the app with only `quit`, so nothing locked. The signal leg
  // locks at once and exits; the `quit` leg locks if nothing has. Both share the quit closure, so there is one lock
  // whatever the order.
  describe('#964 Linux: a termination signal or a lost session locks the workspace, exactly once', () => {
    it('a signal locks the workspace SYNCHRONOUSLY — flush, lock, reap — then exits 0', () => {
      const { order, exits, handlers } = sessionHarness('linux')
      handlers.onTerminationSignal('SIGTERM')
      // No await: the listener replaced the default action, so this exit is the only way the process ends.
      expect(order).toEqual(['localApi.stop', 'plaintext.abort', 'plaintext.sweep', 'detach', 'lock', 'runtime.stop', 'reap', 'exit'])
      expect(exits).toEqual([0])
      expect(handlers.isShuttingDown()).toBe(true)
    })

    it('repeat signals do nothing: one lock, one exit', () => {
      const { order, exits, handlers } = sessionHarness('linux')
      handlers.onTerminationSignal('SIGTERM')
      handlers.onTerminationSignal('SIGTERM') // Electron's default: this one killed the app
      handlers.onTerminationSignal('SIGINT')
      handlers.onTerminationSignal('SIGHUP')
      expect(order.filter((l) => l === 'lock')).toHaveLength(1)
      expect(exits).toEqual([0])
    })

    it('a signal DURING a parked quit teardown defers to it: no lock and no exit until the teardown locks, reaps and exits', async () => {
      const { order, exits, release, handlers } = sessionHarness('linux')
      handlers.onWillQuit(quitEvent())
      await drain()
      expect(order).toContain('embedder.stop(parked)')
      handlers.onTerminationSignal('SIGTERM')
      handlers.onTerminationSignal('SIGTERM')
      expect(order).not.toContain('lock') // not a second, competing lock mid-teardown
      expect(exits).toEqual([]) // and no exit that would cut the teardown short before its lock
      release()
      await drain()
      expect(order.filter((l) => l === 'lock')).toHaveLength(1)
      expect(order.slice(-3)).toEqual(['lock', 'reap', 'exit'])
      expect(exits).toEqual([0])
    })

    it('a signal whose lock throws still exits 0, and the failure line names no path', () => {
      const tmp = join('C:', 'Users', 'someone', 'HilbertRaum', 'workspace', 'hilbertraum.sqlite.enc.tmp')
      const errors: Array<[string, unknown]> = []
      const exits: number[] = []
      const handlers = createAppLifecycleHandlers({
        performShutdown: async () => undefined,
        emergencyLock: () => {
          throw Object.assign(new Error(`ENOSPC: no space left on device, write '${tmp}'`), { code: 'ENOSPC', syscall: 'write' })
        },
        exit: (code) => void exits.push(code),
        createWindow: () => undefined,
        mainWindowCount: () => 1,
        platform: 'linux',
        quit: () => undefined,
        killSidecarChildren: () => undefined,
        log: { error: (message: string, meta?: unknown) => void errors.push([message, meta]), info: () => undefined }
      })
      handlers.onTerminationSignal('SIGTERM')
      expect(exits).toEqual([0]) // a failed lock must not leave the app running after the signal
      expect(errors).toHaveLength(1) // #956's rule: the file error by its code and bare system call
      expect(errors[0][1]).toEqual({ error: 'Error', code: 'ENOSPC', syscall: 'write' })
      expect(JSON.stringify(errors)).not.toContain('hilbertraum.sqlite')
    })

    // #964 security round (F4): each lock leg marks the lock as run before its log line. A logger that threw there left
    // the workspace unlocked, and every later signal and `quit` then did nothing (the review's probes P3, P4).
    it.each<[string, (h: ReturnType<typeof createAppLifecycleHandlers>) => void, number[]]>([
      ['a signal', (h) => h.onTerminationSignal('SIGTERM'), [0]],
      ['a lost session’s quit', (h) => h.onQuitEvent(), []],
      ['a session end', (h) => h.onSessionEnd(), []]
    ])('%s still locks, once, when the log line before the lock throws', (_leg, run, expectedExits) => {
      let locks = 0
      const exits: number[] = []
      const handlers = createAppLifecycleHandlers({
        performShutdown: async () => undefined,
        emergencyLock: () => void locks++,
        exit: (code) => void exits.push(code),
        createWindow: () => undefined,
        mainWindowCount: () => 1,
        platform: 'linux',
        quit: () => undefined,
        killSidecarChildren: () => undefined,
        log: {
          error: () => undefined,
          info: () => {
            throw new Error('log sink failed')
          }
        }
      })
      expect(() => run(handlers)).not.toThrow()
      expect(locks).toBe(1)
      expect(exits).toEqual(expectedExits) // the signal leg still ends the app
      handlers.onQuitEvent()
      handlers.onTerminationSignal('SIGTERM')
      expect(locks).toBe(1)
    })

    // #982 (G-12 option a2): the lost session's `quit` is the one lock that runs inside Electron's fixed 10 s watchdog
    // (a longer lock crashes with status 133 and leaves the working file in plaintext), so it is the one lock with a
    // budget. Every other leg has no measured bound and keeps the full overwrite.
    it('the lost session’s quit locks under the watchdog budget; the signal, session-end, lock-again and will-quit locks get none (#982)', () => {
      const calls: Array<[string, unknown[]]> = []
      let leg = ''
      const handlersOn = (platform: NodeJS.Platform) =>
        createAppLifecycleHandlers({
          performShutdown: async () => undefined,
          emergencyLock: (...args: unknown[]) => void calls.push([leg, args]),
          exit: () => undefined,
          createWindow: () => undefined,
          mainWindowCount: () => 1,
          platform,
          quit: () => undefined,
          killSidecarChildren: () => undefined,
          log: quietLog
        })
      const run = (name: string, act: () => void): void => {
        leg = name
        act()
      }
      const linux = handlersOn('linux')
      run('quit', () => linux.onQuitEvent())
      const signalled = handlersOn('linux')
      run('signal', () => signalled.onTerminationSignal('SIGTERM'))
      const mac = handlersOn('darwin')
      run('session end', () => mac.onSessionEnd())
      run('a second session end', () => mac.onSessionEnd())
      run('a signal after a session end', () => mac.onTerminationSignal('SIGTERM'))
      const macQuit = handlersOn('darwin')
      run('session end', () => macQuit.onSessionEnd())
      run('a will-quit after a session end', () => macQuit.onWillQuit(quitEvent()))
      expect(calls).toEqual([
        ['quit', [{ budgetMs: QUIT_LOCK_BUDGET_MS }]],
        ['signal', []],
        ['session end', []],
        ['a second session end', []],
        ['a signal after a session end', []],
        ['session end', []],
        ['a will-quit after a session end', []]
      ])
    })

    // A lost session reaches the app as `quit` only. Whatever came before, the workspace ends locked exactly once.
    // "During a parked quit teardown" is a log-out right after Ctrl+Q: Electron ends the process as `quit` returns,
    // so the teardown never reaches its own lock (which is why the row never releases it).
    it.each<[string, (h: SessionHarness) => Promise<void> | void, number[]]>([
      ['nothing (a log-out with the app open)', () => undefined, []],
      ['a finished quit teardown (its exit emits quit)', async (h) => {
        h.handlers.onWillQuit(quitEvent())
        await drain()
        h.release()
        await drain()
      }, [0]],
      ['a signal lock', (h) => h.handlers.onTerminationSignal('SIGTERM'), [0]],
      ['a quit teardown still parked (a log-out right after Ctrl+Q)', async (h) => {
        h.handlers.onWillQuit(quitEvent())
        await drain()
      }, []]
    ])('quit after %s: the workspace is locked exactly once, and quit itself never exits', async (_before, before, expectedExits) => {
      const h = sessionHarness('linux')
      await before(h)
      h.handlers.onQuitEvent()
      expect(h.order.filter((l) => l === 'lock')).toHaveLength(1)
      expect(h.exits).toEqual(expectedExits) // Electron is already exiting: quit adds no exit of its own
      h.handlers.onQuitEvent() // a second quit is inert too
      expect(h.order.filter((l) => l === 'lock')).toHaveLength(1)
    })
  })

  // #977: a session-end lock does not end the process. On macOS a shutdown that another app cancels leaves the app
  // running, locked, and the user may unlock again. Every later end event locks again before it ends anything: a
  // second shutdown (no exit: the OS ends the process), ⌘Q (`will-quit`) and a signal (our listener replaced the
  // default action, so before #977's fix a `kill` then did nothing and only SIGKILL could stop the app).
  describe('#977: a session end, quit or signal after a session-end lock that left the app running', () => {
    // The user unlocks again in the app that the cancelled shutdown left running: no exit may leave that session's
    // working copy plaintext on the drive.
    it('a fresh unlock after the session-end lock: the signal locks again, then exits once', () => {
      const { order, exits, workspace, handlers } = relockHarness()
      handlers.onSessionEnd({ reasons: ['shutdown'] }) // powerMonitor; the shutdown is then cancelled: no will-quit
      expect(workspace.isUnlocked()).toBe(false)
      workspace.completeUnlock()
      handlers.onTerminationSignal('SIGTERM')
      expect(workspace.isUnlocked()).toBe(false)
      expect(order).toEqual(['lock', 'reap', 'lock', 'reap', 'exit'])
      expect(exits).toEqual([0])
      handlers.onTerminationSignal('SIGTERM')
      handlers.onTerminationSignal('SIGINT')
      expect(exits).toEqual([0])
    })

    // ⌘Q in that app reaches `will-quit`'s session-end branch, which exited without a lock too (as on master).
    it('a fresh unlock after the session-end lock: a will-quit (⌘Q) locks again, then exits once', () => {
      const { order, exits, workspace, handlers } = relockHarness()
      handlers.onSessionEnd({ reasons: ['shutdown'] })
      workspace.completeUnlock()
      const ev = quitEvent()
      handlers.onWillQuit(ev)
      expect(ev.defaultPrevented).toBe(true)
      expect(workspace.isUnlocked()).toBe(false)
      expect(order).toEqual(['lock', 'reap', 'lock', 'reap', 'exit'])
      expect(exits).toEqual([0])
      handlers.onWillQuit(quitEvent()) // a re-entry adds nothing
      handlers.onTerminationSignal('SIGTERM') // nor a signal after that exit
      expect(exits).toEqual([0])
    })

    // A second shutdown after the cancelled one returned at once on master, so the re-unlocked session went down
    // plaintext, and it logged "a quit teardown is already running", which no teardown was.
    it('a fresh unlock after the session-end lock: a second session end locks again, without exiting', () => {
      const { order, exits, infos, workspace, handlers } = relockHarness()
      handlers.onSessionEnd({ reasons: ['shutdown'] })
      workspace.completeUnlock()
      handlers.onSessionEnd({ reasons: ['shutdown'] })
      expect(workspace.isUnlocked()).toBe(false)
      expect(order).toEqual(['lock', 'reap', 'lock', 'reap'])
      expect(exits).toEqual([]) // the OS ends the process, as after the first
      expect(infos.join('\n')).not.toContain('quit teardown')
    })

    it('still locked: the signal finds nothing to lock, reaps and exits once; later signals do nothing', () => {
      const { order, exits, handlers } = relockHarness()
      handlers.onSessionEnd({ reasons: ['shutdown'] })
      expect(exits).toEqual([])
      handlers.onTerminationSignal('SIGTERM')
      // A child started since the session-end lock (a background model start) is reaped before the exit.
      expect(order).toEqual(['lock', 'reap', 'lock(already locked)', 'reap', 'exit'])
      expect(exits).toEqual([0])
      handlers.onTerminationSignal('SIGTERM')
      handlers.onTerminationSignal('SIGINT')
      expect(exits).toEqual([0])
    })

    // The other locks are followed by an exit already under way: there a signal adds nothing (one exit at most).
    it.each<[string, (h: SessionHarness) => Promise<void> | void, number[]]>([
      ['a finished quit teardown', async (h) => {
        h.handlers.onWillQuit(quitEvent())
        await drain()
        h.release()
        await drain()
      }, [0]],
      ['a session-end lock and the will-quit exit after it', (h) => {
        h.handlers.onSessionEnd()
        h.handlers.onWillQuit(quitEvent())
      }, [0]],
      ['a lost session’s quit lock', (h) => h.handlers.onQuitEvent(), []]
    ])('a signal after %s adds no exit and no lock', async (_before, before, expectedExits) => {
      const h = sessionHarness('linux')
      await before(h)
      expect(h.exits).toEqual(expectedExits)
      const locks = () => h.order.filter((l) => l === 'lock').length
      const locksBefore = locks()
      h.handlers.onTerminationSignal('SIGTERM')
      h.handlers.onTerminationSignal('SIGHUP')
      expect(h.exits).toEqual(expectedExits)
      expect(locks()).toBe(locksBefore)
    })
  })

  // #1002: by Electron's source a macOS shutdown locks AND quits the app (the system's quit follows the `powerMonitor`
  // lock inside the same Apple Event), so this state is not expected; these rows model it all the same, as #977's do (a
  // notification with no `terminate:` after it; Mac walks W1–W5 owed). Before, it was a dead end: a Dock click opened no
  // window, a window left open kept the unlocked shell with every call failing, and nothing cleared `shuttingDown`.
  // Design R: a Dock click opens the window onto the unlock screen, and the user's unlock returns the closure to a
  // normal session, both only while no quit began since (`before-quit`), so a shutdown that proceeds is never handed a
  // new window or a close guard that holds.
  describe('#1002: after a session-end lock that left the app running (macOS: a shutdown another app cancelled)', () => {
    /** The real quit teardown (parked on a sidecar stop until released) and the real emergency lock, over one workspace
     *  that can be unlocked again (its `shutdown` records whether it had anything to lock), on darwin. The workspace
     *  reads `locked` whenever it is not open (an encrypted vault), unless `plaintext`: a `plaintext_dev` workspace
     *  whose database the lock closed reads `uninitialized`. */
    function survivedHarness(o: { plaintext?: boolean } = {}) {
      const order: string[] = []
      const exits: number[] = []
      const infos: string[] = []
      let windows = 1
      const { ctx, release } = parkedCtx(order)
      const workspace = workspaceStandIn()
      const close = workspace.shutdown
      workspace.shutdown = () => {
        order.push(workspace.isUnlocked() ? 'lock' : 'lock(already locked)')
        close()
      }
      Object.assign(ctx, { workspace })
      const handlers = createAppLifecycleHandlers({
        performShutdown: () =>
          performShutdown(ctx, { inFlightStreams: new Map(), detachVaultKey: () => order.push('detach'), log: quietLog }),
        emergencyLock: () =>
          emergencyLock(ctx, { detachVaultKey: () => order.push('detach'), killSidecarChildren: () => order.push('reap'), log: quietLog }),
        exit: (code) => {
          order.push('exit')
          exits.push(code)
        },
        createWindow: () => {
          order.push('createWindow')
          windows++
        },
        mainWindowCount: () => windows,
        platform: 'darwin',
        quit: () => order.push('quit'),
        killSidecarChildren: () => order.push('reap'),
        log: { error: () => undefined, info: (message: string) => void infos.push(message) },
        workspaceLocked: () => !o.plaintext && !workspace.isUnlocked()
      })
      return { order, exits, infos, workspace, handlers, release, setWindows: (n: number) => void (windows = n) }
    }
    type SurvivedHarness = ReturnType<typeof survivedHarness>
    /** The user unlocks again in the app the cancelled shutdown left running: the unlock IPC calls the hook on success. */
    const unlockAgain = (h: SurvivedHarness): void => {
      h.workspace.completeUnlock()
      h.handlers.onWorkspaceUnlocked()
    }
    const resetLines = (h: SurvivedHarness): string[] => h.infos.filter((l) => l.includes('unlocked again'))

    it('a Dock click with no main window opens one (the unlock screen); the closure stays in its ending state', () => {
      const h = survivedHarness()
      h.handlers.onSessionEnd()
      h.setWindows(0) // the red button closed the window: its guard holds nothing once a lock has begun
      h.handlers.onActivate() // index.ts sends a second launch with no main window here too (the pin above)
      expect(h.order.filter((l) => l === 'createWindow')).toHaveLength(1)
      // The workspace is still locked, so the window shows the unlock screen, and the closure is still ending: a quit
      // from here still locks again and exits at once (#977).
      expect(h.workspace.isUnlocked()).toBe(false)
      expect(h.handlers.isShuttingDown()).toBe(true)
      h.handlers.onActivate() // a window is open now: nothing more
      expect(h.order.filter((l) => l === 'createWindow')).toHaveLength(1)
    })

    // A `plaintext_dev` workspace has no unlock screen: a window would show onboarding, whose create builds a vault
    // beside the plaintext data. So no window there, as before #1002.
    it('a plaintext_dev workspace (it reads uninitialized once its database closed) gets no window from a Dock click', () => {
      const h = survivedHarness({ plaintext: true })
      h.handlers.onSessionEnd()
      h.setWindows(0)
      h.handlers.onActivate()
      expect(h.order).not.toContain('createWindow')
    })

    // Changed verdict (#1002): before, no window opened after a session-end lock at all (the row "no fresh window after
    // a session-end lock"). Now the line is the system's quit: once its `before-quit` came, nothing opens into it.
    it('after the system’s quit began (before-quit), a Dock click opens nothing, and the will-quit still locks again and exits once', () => {
      const h = survivedHarness()
      h.handlers.onSessionEnd()
      h.handlers.onBeforeQuit() // the system's quit right after the lock, in the same Apple Event by Electron's source
      h.setWindows(0) // that quit closed the window
      h.handlers.onActivate()
      expect(h.order).not.toContain('createWindow')
      const ev = quitEvent()
      h.handlers.onWillQuit(ev)
      expect(ev.defaultPrevented).toBe(true)
      expect(h.order).not.toContain('embedder.stop(parked)') // no teardown
      expect(h.order.slice(-4)).toEqual(['lock(already locked)', 'runtime.stop', 'reap', 'exit'])
      expect(h.exits).toEqual([0])
    })

    it('the user unlocks again: isShuttingDown() is false and ⌘Q runs the normal teardown, which locks and exits from its finally', async () => {
      const h = survivedHarness()
      h.handlers.onSessionEnd()
      h.setWindows(0)
      h.handlers.onActivate()
      unlockAgain(h)
      expect(h.handlers.isShuttingDown()).toBe(false) // the close guard asks the window to save again
      expect(resetLines(h)).toHaveLength(1)
      h.handlers.onBeforeQuit()
      const ev = quitEvent()
      h.handlers.onWillQuit(ev)
      await drain()
      expect(ev.defaultPrevented).toBe(true)
      expect(h.order).toContain('embedder.stop(parked)') // the teardown runs (parked on a sidecar stop)
      expect(h.exits).toEqual([])
      h.release()
      await drain()
      expect(h.workspace.isUnlocked()).toBe(false)
      expect(h.order.slice(-3)).toEqual(['lock', 'reap', 'exit'])
      expect(h.exits).toEqual([0])
    })

    // #238: the reset must leave the closure exactly as a start does. A `sessionEndLocked` left set sends the second
    // will-quit down the session-end branch (lock again, exit mid-teardown); a `lockRan` left set makes a signal lock
    // beside the running teardown and exit before its lock.
    it('after that reset a second will-quit or a signal during the parked teardown defers to it (#238, #977)', async () => {
      const h = survivedHarness()
      h.handlers.onSessionEnd()
      unlockAgain(h)
      const since = h.order.length
      const locks = (): number => h.order.slice(since).filter((l) => l === 'lock').length
      h.handlers.onWillQuit(quitEvent())
      await drain()
      const second = quitEvent()
      h.handlers.onWillQuit(second)
      h.handlers.onTerminationSignal('SIGTERM')
      expect(second.defaultPrevented).toBe(true)
      expect(h.exits).toEqual([])
      expect(locks()).toBe(0) // the re-unlocked session is the teardown's to lock
      h.release()
      await drain()
      expect(locks()).toBe(1)
      expect(h.exits).toEqual([0])
    })

    it('after that reset a second session end locks with the first-time line', () => {
      const h = survivedHarness()
      h.handlers.onSessionEnd()
      unlockAgain(h)
      h.handlers.onSessionEnd()
      expect(h.workspace.isUnlocked()).toBe(false)
      expect(h.order.filter((l) => l === 'lock')).toHaveLength(2) // the first session's, then the re-unlocked one's
      expect(h.infos.filter((l) => l === 'session-end: locking workspace')).toHaveLength(2)
      expect(h.infos.join('\n')).not.toContain('locking workspace again')
    })

    // The reset acts only in the survived state. A quit under way keeps its one lock and its one exit; a normal session
    // has nothing to reset (and logs nothing).
    it.each<[string, (h: SurvivedHarness) => Promise<void> | void, boolean]>([
      ['a quit began since the session-end lock', (h) => {
        h.handlers.onSessionEnd()
        h.handlers.onBeforeQuit()
      }, true],
      ['the lock was a signal’s (its exit is under way)', (h) => h.handlers.onTerminationSignal('SIGTERM'), true],
      ['a quit teardown is running', async (h) => {
        h.handlers.onWillQuit(quitEvent())
        await drain()
      }, true],
      ['no session-end lock ran (a normal session)', () => undefined, false]
    ])('no reset when %s: an unlock leaves the closure as it was', async (_state, before, shuttingDown) => {
      const h = survivedHarness()
      await before(h)
      unlockAgain(h)
      expect(h.handlers.isShuttingDown()).toBe(shuttingDown)
      expect(resetLines(h)).toEqual([])
    })

    // A normal quit that the close guard's Keep open cancelled ends in no `will-quit`: its `before-quit` must leave
    // nothing that would later block the Dock click after a session end.
    it('a quit kept open before the session end leaves no trace: the Dock click after the session-end lock still opens the window', () => {
      const h = survivedHarness()
      h.handlers.onBeforeQuit() // ⌘Q, then Keep open in the guard's dialog
      h.handlers.onSessionEnd()
      h.setWindows(0)
      h.handlers.onActivate()
      expect(h.order.filter((l) => l === 'createWindow')).toHaveLength(1)
    })
  })

  it('index.ts wires #1002: before-quit at module scope, once, after the closure exists, and the unlock hook to the closure', () => {
    // Source-text pin, as the rows around it: index.ts cannot be imported under vitest.
    const indexSrc = readFileSync(join(__dirname, '../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    const beforeQuit = "\napp.on('before-quit', lifecycle.onBeforeQuit)\n"
    expect(indexSrc.split('lifecycle.onBeforeQuit').length - 1, 'one before-quit listener').toBe(1)
    expect(indexSrc.indexOf(beforeQuit), 'at module scope').toBeGreaterThan(
      indexSrc.indexOf('const lifecycle = createAppLifecycleHandlers(')
    )
    // The unlock hook in the one registration's hooks object, beside its other hooks (`appVersion`: repo-hygiene's T2.6 row):
    // the closure first, then the update service's hand-over (T7.5a part A2; its guard and try: backend-start-wiring.test.ts).
    expect(indexSrc).toMatch(/registerWorkspaceIpc\(ctx, \{[^}]*\bonUnlocked: \(\) => \{\n\s*lifecycle\.onWorkspaceUnlocked\(\)\n[^\n}]*\bhandOverUpdateAuditAtUnlock\(\)\n\s*\},[^}]*\}\)/)
    // The Dock click's window only onto an encrypted workspace's unlock screen.
    expect(indexSrc).toContain("workspaceLocked: () => ctx?.workspace.getState().state === 'locked'")
    expect(indexSrc.split('registerWorkspaceIpc(').length - 1, 'one registration').toBe(1)
  })

  it('index.ts wires the handler: session-end on the main window (win32), the POSIX signals (linux, darwin), the Linux quit and the darwin powerMonitor shutdown early inside whenReady, the crash path', () => {
    // Source-text pin (idiom: window-security.test.ts) — index.ts cannot be imported under vitest.
    const indexSrc = readFileSync(join(__dirname, '../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    expect(indexSrc).toContain("on('session-end', lifecycle.onSessionEnd)")
    // The crash path itself (not the lifecycle deps binding) calls the lock before exit(1).
    expect(indexSrc).toMatch(/process\.on\('uncaughtException'[\s\S]*?\bemergencyLock\(ctx\)[\s\S]*?process\.exit\(1\)/)
    // #964 (Linux), #977 (macOS): the signal, quit and powerMonitor legs, inside the `app.whenReady` callback (it ends
    // at the first top-level `})`). The contract is the registration ORDER, which no test can run: Electron installs
    // its own handlers for these signals after the main script has run, so a listener registered at module scope is
    // replaced and never fires (measured on Electron 43.8.6 Linux; the same POSIX code path on macOS, read from
    // Electron's source), and only a real Electron would show it.
    const readyAt = indexSrc.indexOf('app.whenReady().then(() => {')
    const readyEnd = indexSrc.indexOf('\n})\n', readyAt)
    expect(readyAt).toBeGreaterThan(0)
    const ready = indexSrc.slice(readyAt, readyEnd)
    // The whole block, exactly: a narrower gate nested inside the loop (darwin dropped again) must not pass.
    const posixBlock =
      "\n  if (process.platform === 'linux' || process.platform === 'darwin') {\n" +
      "    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {\n" +
      '      process.on(signal, () => lifecycle.onTerminationSignal(signal))\n' +
      '    }\n' +
      '  }\n'
    const posixAt = ready.indexOf(posixBlock)
    expect(posixAt, 'the signal legs are gated to Linux and macOS, inside whenReady').toBeGreaterThan(0)
    expect(indexSrc.split('lifecycle.onTerminationSignal(').length - 1, 'one signal listener').toBe(1)
    // The lost-session `quit` leg stays Linux-only, and the macOS session end stays a powerMonitor event; each line
    // once in the whole file, so neither can also sit elsewhere under another gate.
    const quitLeg = "\n  if (process.platform === 'linux') app.on('quit', () => lifecycle.onQuitEvent())\n"
    const powerLeg = "\n  if (process.platform === 'darwin') powerMonitor.on('shutdown', () => lifecycle.onSessionEnd())\n"
    for (const leg of [quitLeg, powerLeg]) {
      expect(ready.indexOf(leg), leg.trim()).toBeGreaterThan(0)
      expect(indexSrc.split(leg.trim()).length - 1, leg.trim()).toBe(1)
    }
    expect(indexSrc.split("app.on('quit'").length - 1, 'one quit listener').toBe(1)
    expect(indexSrc.split('powerMonitor.on(').length - 1, 'one powerMonitor listener').toBe(1)
    // #964 security round (F3), and for the macOS legs since #977: first in the callback after the second-instance
    // return, before the code that can throw (the locale and i18n set-up, the back end, the protocol, the menu, the
    // window): a throw there would otherwise skip the registration silently.
    for (const [name, at] of [['signals', posixAt], ['quit', ready.indexOf(quitLeg)], ['powerMonitor', ready.indexOf(powerLeg)]] as const) {
      expect(at, `${name} after the second-instance return`).toBeGreaterThan(ready.indexOf('if (!isPrimaryInstance) return'))
      for (const later of [
        '\n  initMainI18n(app.getLocale())\n',
        // #1024: the back end starts through the runner that serves its failure state (backend-start-wiring.test.ts).
        'runBackendStart(initBackend,',
        'installAppProtocol(',
        'Menu.setApplicationMenu(',
        // #1024 review M-2: the window now starts inside `runWindowStart`'s callback (indented one level deeper).
        'createWindow()'
      ]) {
        expect(ready.indexOf(later), later).toBeGreaterThan(0)
        expect(at, `${name} before ${later.trim()}`).toBeLessThan(ready.indexOf(later))
      }
    }
    // Nowhere else (module scope would be dead code), and never removed: without a listener a signal takes its
    // default action, which kills the app with the workspace unlocked.
    const outside = indexSrc.slice(0, readyAt) + indexSrc.slice(readyEnd)
    expect(outside).not.toMatch(/onTerminationSignal|onQuitEvent|process\.on\('SIG/)
    expect(indexSrc).not.toMatch(/process\.(once|off|removeListener|removeAllListeners)\(/)
  })
})

describe('overall teardown deadline (#238 / #230)', () => {
  it('bounds the awaited middle at SHUTDOWN_OVERALL_DEADLINE_MS and still locks AFTER it', async () => {
    // §1.4: a REAL timer captured before the fake clock bounds the await below — never count
    // event-loop turns as a time budget.
    const realSetTimeout = setTimeout
    const realClearTimeout = clearTimeout
    vi.useFakeTimers()
    try {
      const order: string[] = []
      const { ctx } = parkedCtx(order) // never released: the parked stop is abandoned
      const p = performShutdown(ctx, {
        inFlightStreams: new Map(),
        detachVaultKey: () => order.push('detach'),
        log: { error: (m) => order.push(`log:${m}`), info: (m) => order.push(`log:${m}`) }
      })
      let resolved = false
      void p.then(() => {
        resolved = true
      })

      await vi.advanceTimersByTimeAsync(SHUTDOWN_OVERALL_DEADLINE_MS - 1)
      expect(order).toContain('embedder.stop(parked)')
      expect(order).not.toContain('lock') // one ms short of the deadline: still waiting
      expect(resolved).toBe(false)

      await vi.advanceTimersByTimeAsync(1)
      let bound: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          p,
          new Promise<never>((_, reject) => {
            bound = realSetTimeout(() => reject(new Error('the lock did not run after the deadline')), 2_000)
          })
        ])
      } finally {
        if (bound) realClearTimeout(bound)
      }
      // The lock and the log flush sit OUTSIDE the raced section: they ran after the deadline
      // fired, although the parked stop never resolved. (A fix that raced the whole tail would
      // resolve on time while abandoning the lock — this ordering is what catches it.)
      const deadlineLog = order.findIndex((l) => l.startsWith('log:') && /deadline/i.test(l))
      expect(deadlineLog).toBeGreaterThan(order.indexOf('embedder.stop(parked)'))
      expect(order.indexOf('detach')).toBeGreaterThan(deadlineLog)
      expect(order[order.length - 1]).toBe('lock')
      expect(order.filter((l) => l === 'lock')).toHaveLength(1)
      expect(order.some((l) => /locking workspace/i.test(l))).toBe(true) // the "quit: locking" line
    } finally {
      vi.useRealTimers()
    }
  })

  // #237: the plaintext-operation settle sits INSIDE the raced section (the deadline can abandon
  // it) but the sweep sits OUTSIDE, beside the lock — so a settle that never resolves still ends
  // with the registered transients shredded before the vault re-encrypts.
  it('sweeps the plaintext operations after a deadline abandoned their settle, before the lock', async () => {
    const realSetTimeout = setTimeout
    const realClearTimeout = clearTimeout
    vi.useFakeTimers()
    try {
      const order: string[] = []
      const ctx = fakeCtx(order) as unknown as {
        plaintextOps: { awaitSettled: () => Promise<boolean> }
      }
      ctx.plaintextOps.awaitSettled = () => {
        order.push('plaintext.settle(parked)')
        return new Promise<boolean>(() => {}) // never resolves — abandoned by the deadline
      }
      const p = performShutdown(ctx as unknown as AppContext, {
        inFlightStreams: new Map(),
        detachVaultKey: () => order.push('detach'),
        log: quietLog
      })
      await vi.advanceTimersByTimeAsync(SHUTDOWN_OVERALL_DEADLINE_MS)
      let bound: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          p,
          new Promise<never>((_, reject) => {
            bound = realSetTimeout(() => reject(new Error('the lock did not run after the deadline')), 2_000)
          })
        ])
      } finally {
        if (bound) realClearTimeout(bound)
      }
      const i = (label: string): number => order.indexOf(label)
      expect(i('plaintext.settle(parked)')).toBeGreaterThan(i('task-settle'))
      expect(i('plaintext.sweep')).toBeGreaterThan(i('plaintext.settle(parked)'))
      expect(i('plaintext.sweep')).toBeLessThan(i('detach'))
      expect(order[order.length - 1]).toBe('lock')
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves no deadline timer pending after a teardown that completes on its own', async () => {
    vi.useFakeTimers()
    try {
      const order: string[] = []
      await performShutdown(fakeCtx(order), {
        inFlightStreams: new Map(),
        detachVaultKey: () => order.push('detach'),
        log: quietLog
      })
      expect(order[order.length - 1]).toBe('lock')
      expect(vi.getTimerCount()).toBe(0) // the deadline timer was cleared, not left to fire
    } finally {
      vi.useRealTimers()
    }
  })
})

// #956: the quit teardown's failure lines follow the workspace lock's rule (`failureForLog`, whose rule is
// failure-for-log.test.ts's): a file error logs its code and bare system call, never its message, which names the
// drive's paths and lands in the log Diagnostics hands out. The two arms a failed lock reaches: the lock at quit and the
// synchronous emergency lock (a session end, a crash). Review R F-5: through a REAL controller whose re-encrypt meets a
// full drive, so the arm gets what the controller throws, a `VaultLockError` that carries the cause's code in its
// content-free `failure` (a stand-in throwing the raw file error left that branch of `failureForLog` unpinned here).
describe('a quit failure line names no path (#956)', () => {
  type QuitLog = { error: (message: string, meta?: unknown) => void; info: (message: string, meta?: unknown) => void }

  /** An unlocked controller over a real vault whose every re-encrypt fails as a full drive does, naming the temp. */
  function fullDriveWorkspace(): { root: string; workspace: WorkspaceController } {
    const vp = lockedVault('shutdown-956', 'pw')
    const fullDrive = (_src: string, dest: string): void => {
      throw Object.assign(new Error(`ENOSPC: no space left on device, write '${dest}.tmp'`), {
        code: 'ENOSPC',
        syscall: 'write',
        path: `${dest}.tmp`
      })
    }
    const workspace = new WorkspaceController(vp, ENCRYPTION_REQUIRED, false, fullDrive)
    workspace.init()
    workspace.unlock('pw')
    return { root: vp.root, workspace }
  }

  it.each<[string, (ctx: AppContext, log: QuitLog) => unknown]>([
    ['the lock at quit', (ctx, log) => performShutdown(ctx, { inFlightStreams: new Map(), detachVaultKey: () => {}, log })],
    ['the emergency lock', (ctx, log) => emergencyLock(ctx, { detachVaultKey: () => {}, killSidecarChildren: () => {}, log })]
  ])('%s logs a failed lock by its cause’s code, not its path', async (_arm, run) => {
    const { root, workspace } = fullDriveWorkspace()
    const ctx = { ...fakeCtx([]), workspace } as unknown as AppContext
    const lines: Array<[string, unknown]> = []
    const errors: Array<[string, unknown]> = []
    await run(ctx, {
      error: (message: string, meta?: unknown) => {
        errors.push([message, meta])
        lines.push([message, meta])
      },
      info: (message: string, meta?: unknown) => void lines.push([message, meta])
    })
    const lock = errors.filter(([message]) => /lock/i.test(message))
    expect(lock).toHaveLength(1)
    expect(lock[0][1]).toMatchObject({ error: 'VaultLockError', code: 'ENOSPC', syscall: 'write' })
    const text = JSON.stringify(lines)
    expect(text).not.toContain('hilbertraum.sqlite')
    expect(text).not.toContain(basename(root))
  })
})

// App-update T7.1 part A2 (docs/app-updates.md §5.4 "Who hands off", "The typed lock result with no workspace to lock";
// rulings Q3, Q4): the quit's lock answers a typed result, `clean`, `working_copy_lost` or `failed`, which a hand-off
// armed by a redeemed `confirm` reads after it (what follows each is updates-after-lock.test.ts's, on the lifecycle, and
// updates-handoff.test.ts's, on the service). The result is this call's own (the controller tells it through
// `shutdown({ outcome })`, never a `lockNotice` read afterwards), and "a workspace is open" is read once the lock latch is
// set and before the lock: none open answers `clean`. The real controller's rows are
// tests/fixtures/updates/handoff/after-lock.json `lock`, its lock side (the workspace, `lockResult`, `lockRuns`,
// `teardownRuns`); the same cases' service side (`handsOff`, the log) is updates-handoff.test.ts's.
describe('the quit lock\u{2019}s typed result (app-update T7.1 part A2)', () => {
  type Answer = 'clean' | 'working_copy_lost' | 'throws' | 'silent'
  type Open = boolean | 'throws'

  /** fakeCtx with a workspace whose lock answers `answer` (`silent`: a lock that tells nothing) and whose open read
   *  answers `open`; the latch, the read and the lock are recorded. */
  function answeringCtx(order: string[], answer: Answer, open: Open = true): AppContext {
    const workspace = workspaceStandIn(
      {},
      {
        beginLock: () => void order.push('latch'),
        isUnlocked: () => {
          order.push('open?')
          if (open === 'throws') throw new Error('the read failed')
          return open
        },
        shutdown: (opts) => {
          order.push('lock')
          if (answer === 'throws') throw new Error('the lock failed')
          if (answer !== 'silent') opts?.outcome?.(answer)
        }
      }
    )
    return { ...fakeCtx(order), workspace } as unknown as AppContext
  }

  /** The quit teardown, telling its result through `outcome` (each told result recorded in `order` too). */
  async function quitLock(ctx: AppContext | null, order: string[]): Promise<LockOutcome[]> {
    const told: LockOutcome[] = []
    await performShutdown(ctx, {
      inFlightStreams: new Map(),
      detachVaultKey: () => order.push('detach'),
      log: quietLog,
      outcome: (outcome) => {
        order.push(`told ${outcome}`)
        told.push(outcome)
      }
    })
    return told
  }

  const ARMS: Array<[string, (ctx: AppContext | null, order: string[]) => Promise<LockOutcome[]>]> = [
    ['the quit teardown', quitLock],
    [
      'the emergency lock',
      async (ctx, order) => [
        emergencyLock(ctx, { detachVaultKey: () => order.push('detach'), killSidecarChildren: () => order.push('reap'), log: quietLog })
      ]
    ]
  ]
  /** [what, the result, the lock's answer, the open read's answer] */
  const ROWS: Array<[string, LockOutcome, Answer, Open]> = [
    ['an open workspace whose lock ran', 'clean', 'clean', true],
    ['an open workspace whose lock finished at the last good .enc (#855)', 'working_copy_lost', 'working_copy_lost', true],
    ['an open workspace whose lock threw', 'failed', 'throws', true],
    ['an open workspace whose lock told nothing', 'failed', 'silent', true],
    ['no workspace open (the unlock or create screen), whatever its lock tells', 'clean', 'working_copy_lost', false],
    ['an open read that throws (open: the lock decides)', 'working_copy_lost', 'working_copy_lost', 'throws']
  ]

  describe.each(ARMS)('%s', (_arm, run) => {
    it.each(ROWS)('%s: `%s`', async (_what, want, answer, open) => {
      const order: string[] = []
      expect(await run(answeringCtx(order, answer, open), order)).toEqual([want])
      expect(order.filter((l) => l === 'lock')).toEqual(['lock']) // the lock is called in every case
    })

    it('a null context (the failure state): `clean`', async () => {
      expect(await run(null, [])).toEqual(['clean'])
    })

    it('reads whether a workspace is open once, after the lock latch is set and before the lock', async () => {
      const order: string[] = []
      await run(answeringCtx(order, 'clean'), order)
      expect(order.filter((l) => l === 'open?')).toEqual(['open?'])
      expect(order.indexOf('latch')).toBeGreaterThanOrEqual(0)
      expect(order.indexOf('latch')).toBeLessThan(order.indexOf('open?'))
      expect(order.indexOf('open?')).toBeLessThan(order.indexOf('lock'))
    })
  })

  it.each<Answer>(['working_copy_lost', 'throws', 'silent'])(
    'the quit teardown tells its result once, as its last step, and runs the same whole teardown whatever the lock answers (%s)',
    async (answer) => {
      const clean: string[] = []
      await quitLock(answeringCtx(clean, 'clean'), clean)
      const order: string[] = []
      await quitLock(answeringCtx(order, answer), order)
      expect(order.filter((l) => l.startsWith('told '))).toHaveLength(1)
      expect(order.at(-1)).toMatch(/^told /)
      expect(order.at(-2)).toBe('lock')
      expect(order.slice(0, -1)).toEqual(clean.slice(0, -1))
      expect(clean.slice(0, -1)).toEqual(expect.arrayContaining(['runtime.latch', 'runtime.stop', 'embedder.stop', 'detach']))
    }
  )

  // ---- after-lock.json `lock`, the lock side, over a real controller ----

  interface LockCase {
    id: string
    host: { workspace: 'unlocked' | 'locked' | 'create' | 'start-failed' }
    given?: string
    lockResult: LockOutcome
    lockRuns?: boolean
    teardownRuns?: boolean
  }
  const LOCK_CASES = (
    JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'handoff', 'after-lock.json'), 'utf8')) as {
      lock: { cases: LockCase[] }
    }
  ).lock.cases
  /** The golden's workspace words as the controller's state (`start-failed`: the failure state's null context). */
  const STATE: Record<LockCase['host']['workspace'], WorkspaceStateName | null> = {
    unlocked: 'unlocked',
    locked: 'locked',
    create: 'uninitialized',
    'start-failed': null
  }
  const PW = 'pw'
  /** An encrypt that fails as a full drive does from its `from`-th call on (1: every call). */
  const fullDriveFrom = (from: number): typeof encryptFile => {
    let calls = 0
    return (src, dest, key) => {
      if (++calls < from) return encryptFile(src, dest, key)
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC', syscall: 'write' })
    }
  }
  const openController = (vp: FreshVaultPaths, encrypt: typeof encryptFile = encryptFile): WorkspaceController => {
    const ctl = new WorkspaceController(vp, ENCRYPTION_REQUIRED, false, encrypt)
    ctl.init()
    ctl.unlock(PW)
    return ctl
  }
  /** Each case's workspace at the quit, by id; the session-end case runs through the lifecycle, below. */
  const HOSTS: Record<string, () => { vp: FreshVaultPaths | null; workspace: WorkspaceController | null }> = {
    'lock-clean': () => {
      const vp = lockedVault('shutdown-a2', PW)
      return { vp, workspace: unlockedController(vp, PW) }
    },
    'lock-working-copy-lost': () => {
      // #855's "removed": the handle closed first (Windows refuses the unlink of an open file), then the file gone.
      const vp = lockedVault('shutdown-a2', PW)
      const workspace = unlockedController(vp, PW)
      workspace.requireDb().close()
      rmSync(vp.dbPath)
      return { vp, workspace }
    },
    'lock-failed': () => {
      const vp = lockedVault('shutdown-a2', PW)
      return { vp, workspace: openController(vp, fullDriveFrom(1)) }
    },
    'lock-none-on-the-unlock-screen': () => {
      const vp = lockedVault('shutdown-a2', PW)
      const workspace = new WorkspaceController(vp, ENCRYPTION_REQUIRED, false)
      workspace.init()
      return { vp, workspace }
    },
    'lock-none-on-the-create-screen': () => {
      const vp = freshVaultPaths('shutdown-a2')
      const workspace = new WorkspaceController(vp, ENCRYPTION_REQUIRED, false)
      workspace.init()
      return { vp, workspace }
    },
    'lock-none-on-the-start-failure-card': () => ({ vp: null, workspace: null })
  }
  const SESSION_END_CASE = 'lock-none-after-a-session-end-lock'
  const lockCase = (id: string): LockCase => LOCK_CASES.find((c) => c.id === id)!

  it('every after-lock.json `lock` case has its workspace here', () => {
    expect(LOCK_CASES.map((c) => c.id).sort()).toEqual([...Object.keys(HOSTS), SESSION_END_CASE].sort())
  })

  it.each(Object.keys(HOSTS))('%s: the quit teardown\u{2019}s lock answers the case\u{2019}s result, and the teardown runs', async (id) => {
    const c = lockCase(id)
    const { vp, workspace } = HOSTS[id]!()
    expect(workspace?.getState().state ?? null).toBe(STATE[c.host.workspace])
    const encBefore = vp !== null && existsSync(vp.encPath) ? readFileSync(vp.encPath) : null
    const order: string[] = []
    const ctx = workspace === null ? null : ({ ...fakeCtx(order), workspace } as unknown as AppContext)
    expect(await quitLock(ctx, order)).toEqual([c.lockResult])
    if (c.lockRuns === false) {
      // No lock: the drive holds what it held (an `.enc` byte for byte, or none), and no working file appeared.
      if (vp !== null) {
        const encNow = existsSync(vp.encPath) ? readFileSync(vp.encPath) : null
        expect(encNow === null || encBefore === null ? encNow === encBefore : encNow.equals(encBefore)).toBe(true)
        expect(existsSync(vp.dbPath)).toBe(false)
      }
    } else {
      expect(workspace?.isUnlocked()).toBe(false) // the lock ran and closed the workspace
    }
    // `teardownRuns` (the golden's "the teardown runs in every case"): the log flush, and every sidecar stop with a context.
    if (c.teardownRuns !== false) {
      expect(order).toContain('detach')
      if (ctx !== null) expect(order).toEqual(expect.arrayContaining(['runtime.latch', 'runtime.stop', 'embedder.stop']))
    }
  })

  /** The real legs over one real controller (darwin: a shutdown another app cancels leaves the app running), with the
   *  emergency lock recorded and an armed hand-off that records the result it is handed. */
  function sessionEndLifecycle(workspace: WorkspaceController) {
    const order: string[] = []
    const exits: number[] = []
    const told: LockOutcome[] = []
    const ctx = { ...fakeCtx(order), workspace } as unknown as AppContext
    const handlers = createAppLifecycleHandlers({
      performShutdown: (outcome) =>
        performShutdown(ctx, { inFlightStreams: new Map(), detachVaultKey: () => order.push('detach'), log: quietLog, outcome }),
      emergencyLock: () => {
        order.push('emergency-lock')
        return emergencyLock(ctx, { detachVaultKey: () => order.push('detach'), killSidecarChildren: () => order.push('reap'), log: quietLog })
      },
      exit: (code) => {
        order.push('exit')
        exits.push(code)
      },
      createWindow: () => undefined,
      mainWindowCount: () => 1,
      platform: 'darwin',
      quit: () => undefined,
      killSidecarChildren: () => order.push('reap'),
      log: quietLog
    })
    /** The `confirm` arms the hand-off, its quit begins and reaches `will-quit`; resolves at the exit. */
    const quit = async (): Promise<string[]> => {
      handlers.armHandoff({
        afterLock: async (outcome) => {
          order.push(`hand-off ${outcome}`)
          told.push(outcome)
        },
        calledOff: () => void order.push('called off')
      })
      const since = order.length
      handlers.onBeforeQuit()
      handlers.onWillQuit(quitEvent())
      await until(() => exits.length > 0, 'the exit')
      return order.slice(since)
    }
    return { order, exits, told, handlers, quit }
  }

  it(`${SESSION_END_CASE}: no lock again and no teardown of its own beyond lockAgain\u{2019}s reap; the hand-off gets \`clean\`, then one exit`, async () => {
    const c = lockCase(SESSION_END_CASE)
    const vp = lockedVault('shutdown-a2', PW)
    const workspace = unlockedController(vp, PW)
    const q = sessionEndLifecycle(workspace)
    q.handlers.onSessionEnd()
    expect(workspace.getState().state).toBe(STATE[c.host.workspace]) // the unlock screen the survived app shows
    const enc = readFileSync(vp.encPath)
    const after = await q.quit()
    expect(q.told).toEqual([c.lockResult])
    // `lockRuns: false`: the `.enc` the session-end lock wrote is the one at rest, and no working file appeared.
    expect(readFileSync(vp.encPath).equals(enc)).toBe(true)
    expect(existsSync(vp.dbPath)).toBe(false)
    // `teardownRuns` (rulings Q4): the branch's teardown is lockAgain and its reap; no performShutdown (its first step,
    // the runtime latch, never ran).
    expect(after).not.toContain('runtime.latch')
    expect(after.filter((l) => l === 'emergency-lock')).toEqual(['emergency-lock'])
    expect(after.indexOf('reap')).toBeGreaterThan(after.indexOf('emergency-lock'))
    expect(after.indexOf('reap')).toBeLessThan(after.indexOf('hand-off clean'))
    expect(after.at(-1)).toBe('exit')
    expect(q.exits).toEqual([0])
  })

  // Rulings Q4's general rule: a workspace open again at that will-quit (one the closure was not reset for) is locked by
  // lockAgain, and the lock that ran decides.
  it.each<[string, LockOutcome]>([
    ['its lock runs', 'clean'],
    ['its lock meets a full drive', 'failed']
  ])('after a session-end lock, a workspace unlocked again since: %s, and the hand-off gets `%s`', async (_what, want) => {
    const vp = lockedVault('shutdown-a2', PW)
    // The first encrypt is the session-end lock's; a full drive fails the second, the will-quit's.
    const workspace = openController(vp, want === 'failed' ? fullDriveFrom(2) : encryptFile)
    const q = sessionEndLifecycle(workspace)
    q.handlers.onSessionEnd()
    expect(workspace.getState().state).toBe('locked')
    workspace.unlock(PW)
    const enc = readFileSync(vp.encPath)
    const after = await q.quit()
    expect(q.told).toEqual([want])
    expect(after.filter((l) => l === 'emergency-lock')).toEqual(['emergency-lock'])
    expect(after).not.toContain('runtime.latch')
    expect(workspace.isUnlocked()).toBe(false)
    // A lock that ran wrote a new `.enc`; one that failed left the old one and the working file beside it.
    expect(readFileSync(vp.encPath).equals(enc)).toBe(want === 'failed')
    expect(existsSync(vp.dbPath)).toBe(want === 'failed')
    expect(q.exits).toEqual([0])
  })

  it.each<[string, LockOutcome, () => LockOutcome | void]>([
    ['clean', 'clean', () => 'clean'],
    ['working_copy_lost', 'working_copy_lost', () => 'working_copy_lost'],
    ['failed', 'failed', () => 'failed'],
    [
      'a throw',
      'failed',
      () => {
        throw new Error('the lock threw')
      }
    ],
    ['no result', 'failed', () => undefined]
  ])('after a session-end lock, the will-quit hands off lockAgain\u{2019}s result: %s gives `%s`', async (_what, want, second) => {
    let locks = 0
    const told: LockOutcome[] = []
    const exits: number[] = []
    const handlers = createAppLifecycleHandlers({
      performShutdown: async () => undefined,
      emergencyLock: () => (++locks === 1 ? 'clean' : second()),
      exit: (code) => void exits.push(code),
      createWindow: () => undefined,
      mainWindowCount: () => 1,
      platform: 'darwin',
      quit: () => undefined,
      killSidecarChildren: () => undefined,
      log: quietLog
    })
    handlers.onSessionEnd()
    handlers.armHandoff({ afterLock: async (outcome) => void told.push(outcome), calledOff: () => undefined })
    handlers.onWillQuit(quitEvent())
    await until(() => exits.length > 0, 'the exit')
    expect(locks).toBe(2)
    expect(told).toEqual([want])
    expect(exits).toEqual([0])
  })
})

// App-update T7.1 part A2 (docs/app-updates.md §5.4 "The hand-off channel"; rulings Q2, Q8): the quit the update service
// is handed (index.ts makes it with handoffQuitFor; the service holds it from its build, backend-start-failure.test.ts),
// and the lifecycle's hold of the armed hand-off: what a `will-quit` hands off, until a "quit called off" drops it.
describe('the hand-off\u{2019}s quit and the lifecycle\u{2019}s hold (app-update T7.1 part A2)', () => {
  function lifecycle() {
    const calls: string[] = []
    const exits: number[] = []
    const handlers = createAppLifecycleHandlers({
      performShutdown: async (outcome) => {
        calls.push('teardown')
        outcome?.('clean')
      },
      emergencyLock: () => 'clean',
      exit: (code) => {
        calls.push('exit')
        exits.push(code)
      },
      createWindow: () => undefined,
      mainWindowCount: () => 1,
      platform: 'win32',
      quit: () => undefined,
      killSidecarChildren: () => undefined,
      log: quietLog
    })
    /** A `will-quit`, resolved at its exit. */
    const willQuit = async (): Promise<void> => {
      handlers.onWillQuit(quitEvent())
      await until(() => exits.length > 0, 'the exit')
    }
    return { calls, exits, handlers, willQuit }
  }
  const handoffOf = (calls: string[], name = 'hand-off'): LifecycleHandoff => ({
    afterLock: async (outcome) => void calls.push(`${name} ${outcome}`),
    calledOff: () => void calls.push(`${name} called off`)
  })

  it('resolves the lifecycle when it is called, hands it the hand-off, then starts the quit: the will-quit hands it off after its lock', async () => {
    let made: AppLifecycleHandlers | null = null
    const started: LifecycleHandoff[] = []
    const h = lifecycle()
    const quit = handoffQuitFor(
      () => made!,
      (held) => {
        h.calls.push('start')
        started.push(held)
      }
    )
    made = h.handlers // made after the quit, as index.ts makes the lifecycle after the backend
    quit(handoffOf(h.calls))
    expect(started).toHaveLength(1)
    await h.willQuit()
    expect(h.calls).toEqual(['start', 'teardown', 'hand-off clean', 'exit'])
    expect(h.exits).toEqual([0])
  })

  it('the hold the quit starts with: its calledOff drops the lifecycle\u{2019}s hold and calls the service\u{2019}s once; a later quit hands nothing off (row B3)', async () => {
    const h = lifecycle()
    const started: LifecycleHandoff[] = []
    handoffQuitFor(() => h.handlers, (held) => void started.push(held))(handoffOf(h.calls))
    started[0]!.calledOff()
    await h.willQuit()
    expect(h.calls).toEqual(['hand-off called off', 'teardown', 'exit'])
  })

  it('a start that throws drops the hold and throws on: a later quit hands nothing off', async () => {
    const h = lifecycle()
    const quit = handoffQuitFor(
      () => h.handlers,
      () => {
        throw new Error('no quit')
      }
    )
    expect(() => quit(handoffOf(h.calls))).toThrow('no quit')
    await h.willQuit()
    expect(h.calls).toEqual(['teardown', 'exit'])
  })

  it('a hold called off after a newer hand-off was armed leaves the newer one armed', async () => {
    const h = lifecycle()
    const first = h.handlers.armHandoff(handoffOf(h.calls, 'first'))
    h.handlers.armHandoff(handoffOf(h.calls, 'second'))
    first.calledOff()
    await h.willQuit()
    expect(h.calls).toEqual(['first called off', 'teardown', 'second clean', 'exit'])
  })

  // Fix round 1 (lens B B-4, probe 4): the hand-off's exit in a `finally`: a hand-off that rejects while the log line for
  // it throws too still ends in one exit (and leaves no unhandled rejection behind).
  it('a hand-off that rejects while its log line throws: one exit all the same', async () => {
    const calls: string[] = []
    const exits: number[] = []
    const handlers = createAppLifecycleHandlers({
      performShutdown: async (outcome) => {
        calls.push('teardown')
        outcome?.('clean')
      },
      emergencyLock: () => 'clean',
      exit: (code) => {
        calls.push('exit')
        exits.push(code)
      },
      createWindow: () => undefined,
      mainWindowCount: () => 1,
      platform: 'win32',
      quit: () => undefined,
      killSidecarChildren: () => undefined,
      log: {
        info: () => undefined,
        error: () => {
          calls.push('log.error threw')
          throw new Error('injected: the log line failed')
        }
      }
    })
    handlers.armHandoff({
      afterLock: async () => {
        calls.push('hand-off rejected')
        throw new Error('injected: the hand-off failed')
      },
      calledOff: () => undefined
    })
    handlers.onWillQuit(quitEvent())
    await until(() => exits.length > 0, 'the exit')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(calls).toEqual(['teardown', 'hand-off rejected', 'log.error threw', 'exit'])
    expect(exits).toEqual([0])
  })

  // Fix round 1 (lens B B-1): a session end while a hand-off is armed calls it off first; a call-off that throws is
  // logged and never keeps the lock from running, and the hold is dropped all the same.
  it('a session end while armed whose call-off throws: the throw logged, then the lock; a later will-quit hands nothing off', async () => {
    const calls: string[] = []
    const exits: number[] = []
    const handlers = createAppLifecycleHandlers({
      performShutdown: async (outcome) => {
        calls.push('teardown')
        outcome?.('clean')
      },
      emergencyLock: () => {
        calls.push('lock')
        return 'clean'
      },
      exit: (code) => {
        calls.push('exit')
        exits.push(code)
      },
      createWindow: () => undefined,
      mainWindowCount: () => 1,
      platform: 'win32',
      quit: () => undefined,
      killSidecarChildren: () => undefined,
      log: { info: () => undefined, error: (message: string) => void calls.push(`log.error ${message}`) }
    })
    handlers.armHandoff({
      afterLock: async () => void calls.push('handed off'),
      calledOff: () => {
        calls.push('called off (throws)')
        throw new Error('injected: the call-off failed')
      }
    })
    handlers.onSessionEnd({ reasons: ['shutdown'] })
    expect(calls).toEqual(['called off (throws)', 'log.error quit: the armed hand-off could not be called off', 'lock'])
    handlers.onWillQuit(quitEvent())
    await until(() => exits.length > 0, 'the exit')
    expect(calls).not.toContain('handed off')
    expect(calls.filter((c) => c.startsWith('called off'))).toHaveLength(1)
    expect(exits).toEqual([0])
  })
})
