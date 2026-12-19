import { describe, it, expect, vi, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BaseWindow, Dialog, MessageBoxOptions, MessageBoxReturnValue } from 'electron'
import {
  CLOSE_SAVE_BOUND_MS,
  createCloseGuard,
  createMainWindowCloseGuard,
  createStopWorkConfirm,
  createUnsavedCloseConfirm,
  createWindowSaveRequest,
  guardFirstQuit,
  handoffQuestionsFor,
  holdQueueOnQuit,
  stoppingWorkFrom,
  trackQuitRequests,
  type CloseGuard,
  type CloseGuardDeps,
  type ConfirmWindow,
  type StopWorkChoice,
  type StoppingWork,
  type UnsavedCloseChoice
} from '../../src/main/close-guard'
import { createAppLifecycleHandlers } from '../../src/main/shutdown'
import { REVIEW_LOCK_FLUSH_BOUND_MS } from '../../src/renderer/lib/reviewSession'
import { BEFORE_CLOSE_SAVE_BOUND_MS } from '../../src/renderer/lib/beforeClose'
import { EVENTS, IPC } from '../../src/shared/ipc'
import { t, UI_LANGUAGE_CODES, type MessageKey, type MessageParams, type UiLanguage } from '../../src/shared/i18n'
import type { DocTaskKind, DocTaskState, DocTaskStatus, SaveBeforeCloseResult } from '../../src/shared/types'
import { deferred, type Deferred } from '../helpers/deferred'

// #888: closing or quitting the app saves the window's pending edits first. Before this, the main
// window had no `close` handler and the renderer no unload hook: an X, File → Exit or Cmd+Q dropped
// a review edit inside its 600 ms pause, and one whose save had failed, without a word. The guard is
// electron-free (`index.ts` cannot be imported under vitest); its window, `ipcMain` and dialog are
// fakes here. The event order these fakes model (a prevented close cancels a quit; `win.close()`
// emits `close` again) was measured on Electron 43.8.6 (follow-ups wave 2, research A §3.2).

const quiet = { info: () => undefined, warn: () => undefined }

/** One macrotask turn (real timers): every promise reaction queued before it has run. */
const nextTask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
/** Lets the guard run to its next wait: its reactions, then the task it defers its close to. */
const settle = async (): Promise<void> => {
  await nextTask()
  await nextTask()
}
/** Runs every queued promise reaction (and the ones they queue), without letting a macrotask run. */
async function drainMicrotasks(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}

afterEach(() => {
  vi.useRealTimers()
})

interface GuardHarnessOptions {
  /** `before-quit` fired before the first close (File → Exit, Cmd+Q). */
  quitFirst?: boolean
  /** A lock has begun (a quit teardown or a session end). */
  shuttingDown?: boolean
  /** The real request instead of a hand-settled answer. */
  ask?: () => Promise<SaveBeforeCloseResult | null>
  /** The save request throws instead of answering (a bug, a destroyed window). */
  askThrows?: boolean
  /**
   * #935/#936: wire the running-task question and the queue hold, each recorded as a step ('stop-dialog', 'hold',
   * 'release'). Absent: the #888 guard exactly as before (the rows above pass none of these deps).
   */
  work?: {
    /** Windows and Linux: this close ends the app. */
    closeQuits: boolean
    /** What `stoppingWork()` answers. */
    stopping: StoppingWork | null
    /** A dep that throws: the question, the task list or the hold. */
    throws?: 'question' | 'taskList' | 'hold'
    /**
     * Review SF-1: a dialog its abort signal does not close (by default it answers as Electron's does: cancelled, i.e.
     * `cancelId`, Keep open); the test answers it itself.
     */
    ignoresAbort?: boolean
  }
}

/**
 * One guard over fakes that record each step. `close()` is one `close` event as Electron emits it;
 * the guard's `closeWindow` and `quit` each make Electron emit `close` again (measured), which the
 * fakes model by calling `close()`.
 */
function guardHarness(opts: GuardHarnessOptions = {}) {
  const steps: string[] = []
  const asks: Array<Deferred<SaveBeforeCloseResult | null>> = []
  const dialogs: Array<Deferred<UnsavedCloseChoice>> = []
  const stopDialogs: Array<Deferred<StopWorkChoice>> = []
  const asked: StoppingWork[] = []
  let quitRequested = opts.quitFirst === true
  /** Review SF-1: who listens for a quit (`onQuitRequest`), and each abort the question saw. */
  const quitListeners = new Set<() => void>()
  let shuttingDown = opts.shuttingDown === true
  const work = opts.work
  const workDeps = work
    ? {
        closeQuits: work.closeQuits,
        stoppingWork: () => {
          if (work.throws === 'taskList') throw new Error('the task list is gone')
          return work.stopping
        },
        confirmStopWork: (what: StoppingWork, signal: AbortSignal) => {
          steps.push('stop-dialog')
          asked.push(what)
          if (work.throws === 'question') return Promise.reject(new Error('dialog failed'))
          const choice = deferred<StopWorkChoice>()
          stopDialogs.push(choice)
          signal.addEventListener('abort', () => {
            steps.push('stop-dialog:aborted')
            if (!work.ignoresAbort) choice.resolve('keep') // Electron: "as if it was cancelled by the user"
          })
          return choice.promise
        },
        onQuitRequest: (listener: () => void) => {
          quitListeners.add(listener)
          if (quitRequested) listener()
          return () => void quitListeners.delete(listener)
        },
        holdWork: () => {
          steps.push('hold')
          if (work.throws === 'hold') throw new Error('the queue is gone')
        },
        releaseWork: () => void steps.push('release')
      }
    : {}
  const guard = createCloseGuard({
    ...workDeps,
    askWindowToSave: () => {
      steps.push('ask')
      if (opts.askThrows) throw new Error('the window is gone')
      if (opts.ask) return opts.ask()
      const answer = deferred<SaveBeforeCloseResult | null>()
      asks.push(answer)
      return answer.promise
    },
    confirmUnsaved: () => {
      steps.push('dialog')
      const choice = deferred<UnsavedCloseChoice>()
      dialogs.push(choice)
      return choice.promise
    },
    closeWindow: () => {
      steps.push('closeWindow')
      close()
    },
    quit: () => {
      steps.push('quit')
      close()
    },
    consumeQuitRequest: () => {
      const asked = quitRequested
      quitRequested = false
      return asked
    },
    isShuttingDown: () => shuttingDown,
    log: quiet
  })
  function close(): boolean {
    let held = false
    guard.onClose({ preventDefault: () => (held = true) })
    steps.push(held ? 'close:held' : 'close:through')
    return held
  }
  return {
    steps,
    asks,
    dialogs,
    stopDialogs,
    /** The work each running-task question was asked about. */
    asked,
    close,
    /** `before-quit`: the app-level flag, and every `onQuitRequest` listener (review SF-1). */
    requestQuit: () => {
      quitRequested = true
      for (const listener of [...quitListeners]) listener()
    },
    /** A session end locked the workspace (macOS `powerMonitor 'shutdown'`). */
    beginLock: () => (shuttingDown = true)
  }
}

describe('close guard — the window saves before it closes (#888)', () => {
  it('holds the first close, asks the window once, and a saved answer closes it exactly once', async () => {
    const h = guardHarness()
    expect(h.close()).toBe(true)
    expect(h.steps).toEqual(['ask', 'close:held'])
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    // The close the guard itself starts goes through (it is not held, nothing is asked again).
    expect(h.steps).toEqual(['ask', 'close:held', 'closeWindow', 'close:through'])
  })

  it('a second close while the window is saving is held and ignored: one ask, one close', async () => {
    const h = guardHarness()
    h.close()
    expect(h.close()).toBe(true) // the user clicks X again
    expect(h.steps).toEqual(['ask', 'close:held', 'close:held'])
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps).toEqual(['ask', 'close:held', 'close:held', 'closeWindow', 'close:through'])
  })

  it('a close that came from a quit quits again after the save, and never only closes the window', async () => {
    const h = guardHarness({ quitFirst: true })
    h.close()
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    // The held close cancelled that quit: closing the window alone would leave macOS running windowless.
    expect(h.steps).toEqual(['ask', 'close:held', 'quit', 'close:through'])
  })

  it('a quit asked while the window is saving (Cmd+Q after the X) quits at the end', async () => {
    const h = guardHarness()
    h.close()
    h.requestQuit() // before-quit…
    h.close() // …then Electron closes the windows
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps).toEqual(['ask', 'close:held', 'close:held', 'quit', 'close:through'])
  })

  it('once a lock has begun (a quit teardown, a session end), a close is not held and nothing is asked', () => {
    const h = guardHarness({ shuttingDown: true })
    expect(h.close()).toBe(false)
    expect(h.steps).toEqual(['close:through'])
  })

  // Code review round 3 (item 2): Electron drains the microtask queue before it reads the `close` event's
  // preventDefault, so a close the guard starts in a microtask still runs inside that event (a re-entrant
  // `win.close()`). Every outcome, the fast ones included, waits for a later task.
  it.each<[string, GuardHarnessOptions]>([
    ['the save request throws', { askThrows: true }],
    ['the window answers null at once (gone, crashed, loading)', { ask: () => Promise.resolve(null) }],
    ['the window answers saved at once', { ask: () => Promise.resolve({ unsaved: false }) }]
  ])('when %s, the window is closed in a later task, never inside the close event', async (_what, opts) => {
    const h = guardHarness(opts)
    h.close()
    await drainMicrotasks()
    expect(h.steps).toEqual(['ask', 'close:held'])
    await nextTask()
    expect(h.steps).toEqual(['ask', 'close:held', 'closeWindow', 'close:through'])
  })

  describe('a change that could not be saved asks first (owner call G-2)', () => {
    it('Keep open keeps the window, and the next close asks the window again', async () => {
      const h = guardHarness()
      h.close()
      h.asks[0]!.resolve({ unsaved: true })
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog'])
      h.dialogs[0]!.resolve('keep')
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog'])
      h.close()
      h.asks[1]!.resolve({ unsaved: false })
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog', 'ask', 'close:held', 'closeWindow', 'close:through'])
    })

    it('Close anyway closes the window exactly once', async () => {
      const h = guardHarness()
      h.close()
      h.asks[0]!.resolve({ unsaved: true })
      await settle()
      h.dialogs[0]!.resolve('close')
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog', 'closeWindow', 'close:through'])
    })

    it('Try again asks the window again, asks the user again while it still fails, and closes once it is saved', async () => {
      const h = guardHarness()
      h.close()
      h.asks[0]!.resolve({ unsaved: true })
      await settle()
      h.dialogs[0]!.resolve('retry')
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog', 'ask'])
      h.asks[1]!.resolve({ unsaved: true }) // the drive is still full
      await settle()
      h.dialogs[1]!.resolve('retry')
      await settle()
      h.asks[2]!.resolve({ unsaved: false }) // space freed meanwhile
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog', 'ask', 'dialog', 'ask', 'closeWindow', 'close:through'])
    })

    it('Keep open after a quit cancels the quit too: a later X closes the window and does not quit', async () => {
      const h = guardHarness({ quitFirst: true })
      h.close()
      h.asks[0]!.resolve({ unsaved: true })
      await settle()
      h.dialogs[0]!.resolve('keep')
      await settle()
      h.close()
      h.asks[1]!.resolve({ unsaved: false })
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog', 'ask', 'close:held', 'closeWindow', 'close:through'])
    })
  })

  it('main waits longer than the window’s own save bound, so a hung write is answered by the window first', () => {
    expect(CLOSE_SAVE_BOUND_MS).toBeGreaterThan(REVIEW_LOCK_FLUSH_BOUND_MS)
  })

  // Review round 2 (N3): a minimized window's timers can fire about a second late (background throttling), so the
  // window's bridge answers well before main gives up, and after the review store has answered itself.
  it('the bounds nest: the review store, then the window’s bridge, then main, with more than a second to spare', () => {
    expect(BEFORE_CLOSE_SAVE_BOUND_MS).toBeGreaterThan(REVIEW_LOCK_FLUSH_BOUND_MS)
    expect(CLOSE_SAVE_BOUND_MS - BEFORE_CLOSE_SAVE_BOUND_MS).toBeGreaterThan(1_000)
  })

  // Review round 2 (S2): a session end can lock the workspace while the save is out (macOS `powerMonitor 'shutdown'`
  // after the quit's close, #226). The write is then refused and the window answers unsaved; Try again can never
  // succeed, so the guard closes without asking.
  describe('a lock that began meanwhile closes without asking', () => {
    it('during the save: no dialog, the window closes once', async () => {
      const h = guardHarness()
      h.close()
      h.beginLock()
      h.asks[0]!.resolve({ unsaved: true })
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'closeWindow', 'close:through'])
    })

    it('during Try again’s save: no second dialog, the window closes once', async () => {
      const h = guardHarness()
      h.close()
      h.asks[0]!.resolve({ unsaved: true })
      await settle()
      h.dialogs[0]!.resolve('retry')
      await settle()
      h.beginLock()
      h.asks[1]!.resolve({ unsaved: true })
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog', 'ask', 'closeWindow', 'close:through'])
    })

    it('while the dialog is up: even Keep open closes the window once', async () => {
      const h = guardHarness()
      h.close()
      h.asks[0]!.resolve({ unsaved: true })
      await settle()
      h.beginLock()
      h.dialogs[0]!.resolve('keep')
      await settle()
      expect(h.steps).toEqual(['ask', 'close:held', 'dialog', 'closeWindow', 'close:through'])
    })
  })

  // Review round 2 (S3): the guard's own catch. Without it a throw would leave the guard saving for good, and every
  // later close would be held and ignored: a window that can never be closed.
  it.each<[string]>([['the save request throws'], ['the dialog fails']])(
    'when %s, the window still closes exactly once',
    async (what) => {
      const h = guardHarness({ askThrows: what === 'the save request throws' })
      h.close()
      h.asks[0]?.resolve({ unsaved: true })
      await settle()
      h.dialogs[0]?.reject(new Error('dialog failed'))
      await settle()
      expect(h.steps.filter((s) => s === 'closeWindow')).toHaveLength(1)
      expect(h.steps.at(-1)).toBe('close:through')
    }
  )

  it('a window that never answers is closed once at the bound, and not before', async () => {
    vi.useFakeTimers()
    const w = fakeWindow()
    const h = guardHarness({ ask: createWindowSaveRequest({ ipc: w.ipc, webContents: w.webContents }) })
    h.close()
    expect(w.webContents.sent).toEqual([[EVENTS.saveBeforeClose, 1]])
    await vi.advanceTimersByTimeAsync(CLOSE_SAVE_BOUND_MS - 1)
    expect(h.steps).toEqual(['ask', 'close:held'])
    await vi.advanceTimersByTimeAsync(1)
    await drainMicrotasks() // the guard reaches its wait for a later task (code review round 3)…
    await vi.runOnlyPendingTimersAsync() // …and closes in it (a zero-millisecond advance does not run that task)
    expect(h.steps).toEqual(['ask', 'close:held', 'closeWindow', 'close:through'])
    expect(w.ipc.listenerCount(IPC.saveBeforeCloseDone)).toBe(0)
  })
})

/** A task as `listActiveDocTasks()` returns it. */
function task(kind: DocTaskKind, state: DocTaskState = 'running'): DocTaskStatus {
  return { jobId: `${kind}-${state}`, kind, documentIds: ['doc'], state, progress: { stepsDone: 0, stepsTotal: 0 } }
}

describe('close guard — what a quitting close asks about (#935)', () => {
  it.each<[string, StoppingWork | null, DocTaskStatus[]]>([
    ['nothing', null, []],
    ['an OCR run', 'ocr', [task('ocr')]],
    ['a waiting OCR run', 'ocr', [task('summary'), task('ocr', 'queued')]],
    ['a waiting document translation', 'translation', [task('tree'), task('translation', 'queued')]],
    ['an OCR run and a translation', 'several', [task('ocr'), task('translation', 'queued')]],
    ['two OCR runs', 'several', [task('ocr'), task('ocr', 'queued')]],
    [
      'a deep index, an extract pass, a summary, a comparison and a categorization',
      null,
      [task('tree'), task('extract', 'queued'), task('summary', 'queued'), task('compare', 'queued'), task('categorize', 'queued')]
    ],
    ['finished, failed and cancelled ones', null, [task('ocr', 'done'), task('translation', 'failed'), task('ocr', 'cancelled')]]
  ])('%s → %s', (_what, work, tasks) => {
    expect(stoppingWorkFrom(tasks)).toBe(work)
  })
})

describe('close guard — a close that would stop a document task asks first (#935, #936)', () => {
  const windows = { closeQuits: true, stopping: 'ocr' } as const

  it('with no task to ask about, a close that quits holds the queue and saves as before', async () => {
    const h = guardHarness({ work: { closeQuits: true, stopping: null } })
    h.close()
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps).toEqual(['hold', 'ask', 'close:held', 'closeWindow', 'close:through'])
  })

  it('Keep open: nothing is saved, held or closed, and the next close asks again', async () => {
    const h = guardHarness({ work: windows })
    expect(h.close()).toBe(true)
    // The question waits for a later task: it never opens inside the `close` event (code review round 3).
    expect(h.steps).toEqual(['close:held'])
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog'])
    expect(h.asked).toEqual(['ocr'])
    h.stopDialogs[0]!.resolve('keep')
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog'])
    h.close()
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog', 'close:held', 'stop-dialog'])
  })

  it('Close anyway: then the queue hold, the save and the close, exactly once', async () => {
    const h = guardHarness({ work: windows })
    h.close()
    await settle()
    h.stopDialogs[0]!.resolve('close')
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog', 'hold', 'ask'])
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog', 'hold', 'ask', 'closeWindow', 'close:through'])
  })

  it('a second close while the question is up is held and ignored: one question', async () => {
    const h = guardHarness({ work: windows })
    h.close()
    await settle()
    expect(h.close()).toBe(true)
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog', 'close:held'])
    expect(h.stopDialogs).toHaveLength(1)
  })

  it('on macOS the red button asks nothing and holds nothing: the app and its tasks go on (#910)', async () => {
    const h = guardHarness({ work: { closeQuits: false, stopping: 'ocr' } })
    h.close()
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps).toEqual(['ask', 'close:held', 'closeWindow', 'close:through'])
  })

  // An explicit quit command (Ctrl+Q on Linux, ⌘Q or Dock Quit on macOS) stops the tasks without asking (G-1 (c)-P0),
  // and its close holds the queue: the quit already closed the OCR window, and nothing may start while it saves.
  it.each<[string, boolean]>([
    ['Windows or Linux', true],
    ['macOS', false]
  ])('a close a quit started asks nothing but holds the queue before the save (%s)', async (_os, closeQuits) => {
    const h = guardHarness({ quitFirst: true, work: { closeQuits, stopping: 'ocr' } })
    h.close()
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps).toEqual(['hold', 'ask', 'close:held', 'quit', 'close:through'])
  })

  it('Close anyway, then Keep open on the unsaved question: the hold is released once and the window stays', async () => {
    const h = guardHarness({ work: windows })
    h.close()
    await settle()
    h.stopDialogs[0]!.resolve('close')
    await settle()
    h.asks[0]!.resolve({ unsaved: true })
    await settle()
    h.dialogs[0]!.resolve('keep')
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog', 'hold', 'ask', 'dialog', 'release'])
  })

  it.each<[string, UnsavedCloseChoice, string[]]>([
    ['Keep open releases the hold: the quit is off', 'keep', ['hold', 'ask', 'close:held', 'dialog', 'release']],
    ['Close anyway never releases it', 'close', ['hold', 'ask', 'close:held', 'dialog', 'quit', 'close:through']]
  ])('a close a quit started, with a change it could not save: %s', async (_what, choice, steps) => {
    const h = guardHarness({ quitFirst: true, work: { closeQuits: false, stopping: null } })
    h.close()
    h.asks[0]!.resolve({ unsaved: true })
    await settle()
    h.dialogs[0]!.resolve(choice)
    await settle()
    expect(h.steps).toEqual(steps)
  })

  // Review SF-1: an explicit quit never asks (G-1). One asked while the question is up (Ctrl+Q or a SIGTERM on Linux)
  // closes the dialog and counts as Close anyway: the hold, the save, then the quit again (its own close was held).
  it('a quit asked while the question is up closes it: Close anyway, then the hold, the save and the quit', async () => {
    const h = guardHarness({ work: windows })
    h.close()
    await settle()
    h.requestQuit() // before-quit…
    h.close() // …then the quit's close, held and ignored
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog', 'stop-dialog:aborted', 'close:held', 'hold', 'ask'])
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps.slice(-2)).toEqual(['quit', 'close:through'])
    expect(h.steps).not.toContain('release')
  })

  // Review SF-3: a dialog the abort does not close (a platform where the signal does nothing): whatever the user then
  // picks, the quit already happened, so the close goes on and quits.
  it.each<[StopWorkChoice]>([['close'], ['keep']])(
    'a quit asked while the question is up, the dialog answered %s afterwards: the close still goes on and quits',
    async (late) => {
      const h = guardHarness({ work: { ...windows, ignoresAbort: true } })
      h.close()
      await settle()
      h.requestQuit()
      h.close()
      h.stopDialogs[0]!.resolve(late)
      await settle()
      h.asks[0]!.resolve({ unsaved: false })
      await settle()
      expect(h.steps).toEqual(['close:held', 'stop-dialog', 'stop-dialog:aborted', 'close:held', 'hold', 'ask', 'quit', 'close:through'])
    }
  )

  it('Keep open answered before any quit: a later quit is not asked about and quits after the save', async () => {
    const h = guardHarness({ work: windows })
    h.close()
    await settle()
    h.stopDialogs[0]!.resolve('keep')
    await settle()
    h.requestQuit() // the question is gone: nothing listens any more
    h.close()
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog', 'hold', 'ask', 'close:held', 'quit', 'close:through'])
  })

  it('a quit already pending when the question would open: nothing is asked', async () => {
    const h = guardHarness({ work: windows })
    h.close()
    h.requestQuit() // before the question's later task
    h.close()
    await settle()
    expect(h.steps).toEqual(['close:held', 'close:held', 'hold', 'ask'])
    expect(h.stopDialogs).toHaveLength(0)
  })

  // Review SF-3: macOS red button, then ⌘Q during the save, then Keep open on the unsaved question: the guard held
  // nothing (a plain close), the belt did; Keep open calls that quit off, so the queue is released.
  it('macOS: the red button, ⌘Q during the save, Keep open on the unsaved question: the belt’s hold is released', async () => {
    const h = guardHarness({ work: { closeQuits: false, stopping: 'ocr' } })
    h.close()
    h.requestQuit()
    h.close()
    h.asks[0]!.resolve({ unsaved: true })
    await settle()
    h.dialogs[0]!.resolve('keep')
    await settle()
    expect(h.steps).toEqual(['ask', 'close:held', 'close:held', 'dialog', 'release'])
  })

  it.each<[string, StopWorkChoice]>([
    ['Keep open', 'keep'],
    ['Close anyway', 'close']
  ])('a lock that began while the question was up closes without the save (%s)', async (_answer, answer) => {
    const h = guardHarness({ work: windows })
    h.close()
    await settle()
    h.beginLock() // a session end
    h.stopDialogs[0]!.resolve(answer)
    await settle()
    expect(h.steps).toEqual(['close:held', 'stop-dialog', 'hold', 'closeWindow', 'close:through'])
  })

  // As #888's dialog: main cannot ask, so it closes; and a dep that fails never costs the review save.
  it.each<[string, 'question' | 'taskList' | 'hold', string[]]>([
    ['the question fails', 'question', ['close:held', 'stop-dialog', 'hold', 'ask']],
    ['the task list cannot be read (nothing is asked)', 'taskList', ['hold', 'ask', 'close:held']],
    ['the queue hold throws (nothing to ask about)', 'hold', ['hold', 'ask', 'close:held']]
  ])('when %s, the window is still saved and closed once', async (_what, throws, before) => {
    const h = guardHarness({ work: { closeQuits: true, stopping: throws === 'hold' ? null : 'ocr', throws } })
    h.close()
    await settle()
    expect(h.steps).toEqual(before)
    h.asks[0]!.resolve({ unsaved: false })
    await settle()
    expect(h.steps).toEqual([...before, 'closeWindow', 'close:through'])
  })
})

// Review SF-1: what the running-task question listens to.
describe('close guard — the app-level quit flag tells its listeners (#935 review SF-1)', () => {
  it('a listener hears every quit, and at once one still pending; reading the flag stays the guard’s, and an unsubscribed one hears nothing', () => {
    const app = new EventEmitter()
    const requests = trackQuitRequests(app)
    const heard: string[] = []
    const stop = requests.onRequest(() => heard.push('first'))
    app.emit('before-quit')
    expect(heard).toEqual(['first'])
    requests.onRequest(() => heard.push('late')) // the quit is still pending (nobody read it)
    expect(heard).toEqual(['first', 'late'])
    stop()
    expect(requests.consume()).toBe(true) // listening never read the flag
    app.emit('before-quit')
    expect(heard).toEqual(['first', 'late', 'late'])
  })
})

describe('close guard — every quit holds the document-task queue (#936)', () => {
  it.each<[string, number, unknown]>([
    ['a quit nobody prevented', 1, { defaultPrevented: false }],
    ['a quit a listener prevented (it never begins)', 0, { defaultPrevented: true }],
    ['an event with no flag', 1, {}]
  ])('%s: holds %i time(s)', (_what, holds, event) => {
    const app = new EventEmitter()
    let held = 0
    holdQueueOnQuit(app, () => void held++)
    app.emit('before-quit', event)
    expect(held).toBe(holds)
  })
})

interface FakeWindowState {
  destroyed?: boolean
  crashed?: boolean
  loading?: boolean
}

/** `ipcMain` and the main window's `webContents` as EventEmitters; `reply` is a preload's answer arriving. */
function fakeWindow(state: FakeWindowState = {}) {
  const ipc = new EventEmitter()
  const sent: unknown[][] = []
  const webContents = Object.assign(new EventEmitter(), {
    sent,
    send: (channel: string, ...args: unknown[]) => void sent.push([channel, ...args]),
    isDestroyed: () => state.destroyed === true,
    isCrashed: () => state.crashed === true,
    isLoading: () => state.loading === true
  })
  const reply = (payload: unknown, sender: unknown = webContents): void => {
    ipc.emit(IPC.saveBeforeCloseDone, { sender }, payload)
  }
  const listeners = (): number =>
    ipc.listenerCount(IPC.saveBeforeCloseDone) + webContents.listenerCount('render-process-gone')
  return { ipc, webContents, reply, listeners }
}

describe('close guard — the save request to the window (#888)', () => {
  it('takes only this window’s answer to this request: another sender and an earlier request are ignored', async () => {
    vi.useFakeTimers()
    const w = fakeWindow()
    const ask = createWindowSaveRequest({ ipc: w.ipc, webContents: w.webContents })
    const first = ask()
    await vi.advanceTimersByTimeAsync(CLOSE_SAVE_BOUND_MS) // the window gave no answer in time
    expect(await first).toBeNull()

    let answer: SaveBeforeCloseResult | null | undefined
    void ask().then((a) => (answer = a))
    expect(w.webContents.sent).toEqual([
      [EVENTS.saveBeforeClose, 1],
      [EVENTS.saveBeforeClose, 2]
    ])
    w.reply({ requestId: 2, unsaved: false }, new EventEmitter()) // another window
    w.reply({ requestId: 1, unsaved: false }) // the late answer to the first request
    await vi.advanceTimersByTimeAsync(0)
    expect(answer).toBeUndefined()
    w.reply({ requestId: 2, unsaved: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(answer).toEqual({ unsaved: true })
    expect(w.listeners()).toBe(0)
  })

  it.each<[string, boolean, unknown]>([
    ['unsaved: false', false, { unsaved: false }],
    ['unsaved: true', true, { unsaved: true }],
    ['no unsaved field', true, {}],
    ['a string', true, { unsaved: 'false' }]
  ])('an answer with %s reads as unsaved = %s (only an explicit false skips the question)', async (_what, unsaved, fields) => {
    const w = fakeWindow()
    const answer = createWindowSaveRequest({ ipc: w.ipc, webContents: w.webContents })()
    w.reply({ requestId: 1, ...(fields as object) })
    expect(await answer).toEqual({ unsaved })
  })

  it('answers null at once when the renderer process goes away mid-request, and removes both listeners', async () => {
    const w = fakeWindow()
    const answer = createWindowSaveRequest({ ipc: w.ipc, webContents: w.webContents })()
    expect(w.listeners()).toBe(2)
    w.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(await answer).toBeNull()
    expect(w.listeners()).toBe(0)
  })

  it.each<[string, FakeWindowState]>([
    ['gone', { destroyed: true }],
    ['crashed', { crashed: true }],
    ['still loading', { loading: true }]
  ])('a window that is %s is not asked: null at once', async (_what, state) => {
    const w = fakeWindow(state)
    expect(await createWindowSaveRequest({ ipc: w.ipc, webContents: w.webContents })()).toBeNull()
    expect(w.webContents.sent).toEqual([])
    expect(w.listeners()).toBe(0)
  })
})

describe('close guard — the "could not be saved" dialog (#888, owner call G-2)', () => {
  function dialogHarness(opts: { response?: number; reject?: boolean; minimized?: boolean } = {}) {
    const steps: string[] = []
    const shown: Array<{ parent: BaseWindow | null; options: MessageBoxOptions }> = []
    const window: ConfirmWindow = {
      isDestroyed: () => false,
      isMinimized: () => opts.minimized === true,
      restore: () => void steps.push('restore'),
      show: () => void steps.push('show'),
      focus: () => void steps.push('focus')
    }
    const dialog: Pick<Dialog, 'showMessageBox'> = {
      async showMessageBox(a: BaseWindow | MessageBoxOptions, b?: MessageBoxOptions): Promise<MessageBoxReturnValue> {
        steps.push('dialog')
        shown.push(b ? { parent: a as BaseWindow, options: b } : { parent: null, options: a as MessageBoxOptions })
        if (opts.reject) throw new Error('dialog failed')
        return { response: opts.response ?? 1, checkboxChecked: false }
      }
    }
    const deps = { dialog, window, t: (key: MessageKey) => t('de', key), log: quiet }
    const confirm = createUnsavedCloseConfirm(deps)
    /** #935: the running-task question over the same window and dialog (built per call: the #888 rows never use it). */
    const confirmStop = (work: StoppingWork, signal?: AbortSignal): Promise<StopWorkChoice> =>
      createStopWorkConfirm(deps)(work, signal)
    return { confirm, confirmStop, steps, shown, window }
  }

  it('Try again is the default, Keep open answers Esc, Close anyway is never the default; modal, in the user’s language', async () => {
    const h = dialogHarness()
    await h.confirm()
    expect(h.shown).toHaveLength(1)
    expect(h.shown[0]!.parent).toBe(h.window)
    expect(h.shown[0]!.options).toMatchObject({
      title: t('de', 'main.dialog.unsavedReview.title'),
      message: t('de', 'main.dialog.unsavedReview.message'),
      detail: t('de', 'main.dialog.unsavedReview.detail'),
      buttons: [
        t('de', 'main.dialog.unsavedReview.tryAgain'),
        t('de', 'main.dialog.unsavedReview.keepOpen'),
        t('de', 'main.dialog.unsavedReview.closeAnyway')
      ],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
  })

  it.each<[number, UnsavedCloseChoice]>([
    [0, 'retry'],
    [1, 'keep'],
    [2, 'close']
  ])('button %i answers %s', async (response, choice) => {
    expect(await dialogHarness({ response }).confirm()).toBe(choice)
  })

  it('restores a minimized window and brings it to the front before it asks', async () => {
    const h = dialogHarness({ minimized: true })
    await h.confirm()
    expect(h.steps).toEqual(['restore', 'show', 'focus', 'dialog'])
  })

  it('a dialog that fails closes the window rather than leaving it impossible to close', async () => {
    expect(await dialogHarness({ reject: true }).confirm()).toBe('close')
  })

  describe('the "A document task is not finished yet." question (#935)', () => {
    it.each<[StoppingWork, MessageKey]>([
      ['ocr', 'main.dialog.taskRunning.detailOcr'],
      ['translation', 'main.dialog.taskRunning.detailTranslation'],
      ['several', 'main.dialog.taskRunning.detailSeveral']
    ])('%s: Keep open is the default and answers Esc, Close anyway never is; modal, in the user’s language', async (work, detail) => {
      const h = dialogHarness({ response: 0 })
      await h.confirmStop(work)
      expect(h.shown).toHaveLength(1)
      expect(h.shown[0]!.parent).toBe(h.window)
      expect(h.shown[0]!.options).toEqual({
        type: 'warning',
        title: t('de', 'main.dialog.taskRunning.title'),
        message: t('de', 'main.dialog.taskRunning.message'),
        detail: t('de', detail),
        buttons: [t('de', 'main.dialog.taskRunning.keepOpen'), t('de', 'main.dialog.taskRunning.closeAnyway')],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
    })

    // The two close questions read alike: the same Keep open and Close anyway in every language.
    it.each(UI_LANGUAGE_CODES)('%s: its buttons are the unsaved question’s Keep open and Close anyway', (lang) => {
      expect(t(lang, 'main.dialog.taskRunning.keepOpen')).toBe(t(lang, 'main.dialog.unsavedReview.keepOpen'))
      expect(t(lang, 'main.dialog.taskRunning.closeAnyway')).toBe(t(lang, 'main.dialog.unsavedReview.closeAnyway'))
    })

    it.each<[number, StopWorkChoice]>([
      [0, 'keep'],
      [1, 'close']
    ])('button %i answers %s', async (response, choice) => {
      expect(await dialogHarness({ response }).confirmStop('ocr')).toBe(choice)
    })

    it('restores a minimized window and brings it to the front before it asks', async () => {
      const h = dialogHarness({ minimized: true, response: 0 })
      await h.confirmStop('translation')
      expect(h.steps).toEqual(['restore', 'show', 'focus', 'dialog'])
    })

    it('a dialog that fails closes (main cannot ask)', async () => {
      expect(await dialogHarness({ reject: true }).confirmStop('ocr')).toBe('close')
    })

    // Review SF-1: the guard closes the dialog through its signal when a quit is asked.
    it('hands the dialog the signal that closes it', async () => {
      const h = dialogHarness({ response: 0 })
      const quit = new AbortController()
      await h.confirmStop('ocr', quit.signal)
      expect(h.shown[0]!.options.signal).toBe(quit.signal)
    })
  })
})

describe('close guard — the main window wiring (#888)', () => {
  // Review round 2 (S4): what `index.ts` hands every main window, driven through the same composition it calls
  // (`createMainWindowCloseGuard` over the app-level `trackQuitRequests(app)`). Fakes stand for `app`, the window
  // and `ipcMain`; `app.quit()` fires `before-quit` and then closes the window, as Electron does.
  function wiring(
    dialogResponses: number[] = [],
    /**
     * #935/#936: the platform and the doc-task manager's active tasks (default: Windows, none). `dialogWaitsForAbort`:
     * the running-task dialog stays up until its signal fires, then answers as Electron does (`cancelId`).
     */
    more: { platform?: string; tasks?: DocTaskStatus[]; dialogWaitsForAbort?: boolean } = {}
  ) {
    const steps: string[] = []
    /** #936: the manager's queue calls, in order. */
    const queue: string[] = []
    /** The title (a key: `t` is the identity) and detail of every dialog shown. */
    const shown: Array<{ title?: string; detail?: string }> = []
    const w = fakeWindow()
    const app = Object.assign(new EventEmitter(), {
      quit: () => {
        steps.push('app.quit')
        app.emit('before-quit')
        close()
      }
    })
    const window = {
      webContents: w.webContents,
      isDestroyed: () => false,
      isMinimized: () => false,
      restore: () => undefined,
      show: () => undefined,
      focus: () => undefined,
      close: () => {
        steps.push('win.close')
        close()
      }
    }
    const dialog: Pick<Dialog, 'showMessageBox'> = {
      async showMessageBox(a: BaseWindow | MessageBoxOptions, b?: MessageBoxOptions): Promise<MessageBoxReturnValue> {
        const options = b ?? (a as MessageBoxOptions)
        shown.push({ title: options.title, detail: options.detail })
        const signal = options.signal
        if (more.dialogWaitsForAbort && signal) {
          await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
          steps.push('dialog:aborted')
          return { response: options.cancelId ?? 0, checkboxChecked: false }
        }
        return { response: dialogResponses.shift() ?? 1, checkboxChecked: false }
      }
    }
    const quitRequests = trackQuitRequests(app)
    const guard = createMainWindowCloseGuard({
      window,
      app,
      ipc: w.ipc,
      dialog,
      t: (key) => key,
      quitRequests,
      isShuttingDown: () => false,
      platform: more.platform ?? 'win32',
      listActiveDocTasks: () => more.tasks ?? [],
      holdWork: () => void queue.push('hold'),
      releaseWork: () => void queue.push('release'),
      log: quiet
    })
    function close(): void {
      let held = false
      guard.onClose({ preventDefault: () => (held = true) })
      steps.push(held ? 'close:held' : 'close:through')
    }
    /** The window answers request `requestId`. */
    const answer = (requestId: number, unsaved: boolean): void => w.reply({ requestId, unsaved })
    return { steps, queue, shown, app, close, answer, quitRequests, guard }
  }

  // #935/#936: the composition over the manager's own task list, the platform and the queue calls (`index.ts` passes
  // `ctx.docTasks`' methods).
  it('an X on Windows with a document translation waiting asks first; Keep open keeps all, Close anyway holds, saves, closes', async () => {
    const h = wiring([0, 1], { tasks: [task('summary'), task('translation', 'queued')] }) // Keep open, then Close anyway
    h.close()
    await settle()
    expect(h.shown).toEqual([{ title: 'main.dialog.taskRunning.title', detail: 'main.dialog.taskRunning.detailTranslation' }])
    expect(h.steps).toEqual(['close:held'])
    expect(h.queue).toEqual([])
    h.close()
    await settle()
    expect(h.shown).toHaveLength(2)
    h.answer(1, false) // the save after Close anyway: the first request this window got
    await settle()
    expect(h.steps).toEqual(['close:held', 'close:held', 'win.close', 'close:through'])
    expect(h.queue).toEqual(['hold'])
  })

  it.each<[string, string, DocTaskStatus[]]>([
    ['on macOS (the red button) with an OCR run', 'darwin', [task('ocr')]],
    ['on Windows with only a deep index running', 'win32', [task('tree'), task('extract', 'queued')]]
  ])('an X %s asks nothing and saves at once', async (_what, platform, tasks) => {
    const h = wiring([], { platform, tasks })
    h.close()
    h.answer(1, false)
    await settle()
    expect(h.shown).toEqual([])
    expect(h.steps).toEqual(['close:held', 'win.close', 'close:through'])
    expect(h.queue).toEqual(platform === 'darwin' ? [] : ['hold'])
  })

  // Review SF-1 through the composition: `trackQuitRequests`' listener, the signal `createStopWorkConfirm` hands the
  // dialog, and Electron's answer to an aborted box (`cancelId`, Keep open) read as Close anyway.
  it('a quit asked while the running-task question is up closes the dialog; the window saves and the app quits', async () => {
    const h = wiring([], { tasks: [task('ocr')], dialogWaitsForAbort: true })
    h.close()
    await settle()
    expect(h.shown).toHaveLength(1)
    h.app.emit('before-quit') // Ctrl+Q or a SIGTERM on Linux…
    h.close() // …and the quit's close, held and ignored
    await settle()
    h.answer(1, false)
    await settle()
    expect(h.steps).toEqual(['close:held', 'close:held', 'dialog:aborted', 'app.quit', 'close:through'])
    expect(h.queue).toEqual(['hold'])
  })

  it('a quit with a change it could not save, then Keep open: the queue the quit held goes on', async () => {
    const h = wiring([1], { tasks: [task('ocr')] }) // Keep open on the unsaved question
    h.app.emit('before-quit')
    h.close()
    h.answer(1, true)
    await settle()
    expect(h.shown).toEqual([{ title: 'main.dialog.unsavedReview.title', detail: 'main.dialog.unsavedReview.detail' }])
    expect(h.queue).toEqual(['hold', 'release'])
  })

  it('a quit (File → Exit, Cmd+Q) that reached the close quits again through app.quit after the save', async () => {
    const h = wiring()
    h.app.emit('before-quit')
    h.close()
    h.answer(1, false)
    await settle()
    expect(h.steps).toEqual(['close:held', 'app.quit', 'close:through'])
  })

  it('an X closes the window after the save and does not quit', async () => {
    const h = wiring()
    h.close()
    h.answer(1, false)
    await settle()
    expect(h.steps).toEqual(['close:held', 'win.close', 'close:through'])
  })

  it('Keep open after a quit clears that quit: the next X closes the window and does not quit', async () => {
    const h = wiring([1]) // Keep open
    h.app.emit('before-quit')
    h.close()
    h.answer(1, true)
    await settle()
    h.close()
    h.answer(2, false)
    await settle()
    expect(h.steps).toEqual(['close:held', 'close:held', 'win.close', 'close:through'])
  })

  // #910 review N-9 (macOS): the app stays open after the red button but not after ⌘Q or Dock Quit, and a Dock click
  // between the window's `closed` and that quit's `will-quit` must open nothing. What tells the two apart at `closed`
  // is the guard's own answer for this close (code review: not the app-level quit flag, which only a consume clears).
  it.each<[string, boolean, number[], (h: ReturnType<typeof wiring>) => Promise<void>]>([
    ['a quit the guard let go on', true, [], async (h) => {
      h.app.emit('before-quit')
      h.close()
      h.answer(1, false)
      await settle()
    }],
    ['an X', false, [], async (h) => {
      h.close()
      h.answer(1, false)
      await settle()
    }],
    ['an X after a quit was kept open', false, [1], async (h) => {
      h.app.emit('before-quit')
      h.close()
      h.answer(1, true)
      await settle()
      h.close()
      h.answer(2, false)
      await settle()
    }]
  ])('once the window closed through %s, its guard closed it for a quit: %s', async (_what, forQuit, dialog, run) => {
    const h = wiring(dialog)
    await run(h)
    expect(h.steps.at(-1)).toBe('close:through')
    expect(h.guard.closedForQuit()).toBe(forQuit)
  })

  // #910 code review: a `before-quit` that this window's guard never saw leaves the app-level flag set (only a guard's
  // consume clears it). Read at `closed`, as round 2 did, it made a later red-button close block every Dock click.
  it('a plain close with a stale app-level quit flag: on macOS a Dock click still opens the window (#910 code review)', async () => {
    const h = wiring()
    const order: string[] = []
    const lifecycle = createAppLifecycleHandlers({
      performShutdown: async () => undefined,
      emergencyLock: () => undefined,
      exit: () => undefined,
      createWindow: () => order.push('createWindow'),
      mainWindowCount: () => 0, // the window is gone
      platform: 'darwin',
      quit: () => order.push('quit'),
      killSidecarChildren: () => undefined,
      log: { ...quiet, error: () => undefined }
    })
    h.close() // the red button
    h.answer(1, false)
    await settle()
    h.app.emit('before-quit') // a quit request no close of this window saw: the flag stays set
    lifecycle.onMainWindowClosed(h.guard.closedForQuit()) // the window's `closed`, as index.ts wires it
    lifecycle.onActivate() // a Dock click
    expect(order).toEqual(['createWindow'])
    expect(h.quitRequests.consume()).toBe(true) // the scenario: the stale flag really was set
  })

  it('index.ts gives every main window that guard and a `closed` reset, over one app-level quit flag', () => {
    // Source-text pin (the shutdown.test.ts idiom) — index.ts cannot be imported under vitest.
    const src = readFileSync(join(__dirname, '../../src/main/index.ts'), 'utf8')
    expect(src).toContain('const quitRequests = trackQuitRequests(app)')
    // #935/#936: the platform, the manager's task list and its queue hold, read live off `ctx` (null until the backend
    // is up, so no work then).
    expect(src).toMatch(
      /const closeGuard = createMainWindowCloseGuard\(\{\s*window: win,\s*app,\s*ipc: ipcMain,\s*dialog,\s*t: tMain,\s*quitRequests,\s*isShuttingDown: \(\) => lifecycle\.isShuttingDown\(\),\s*platform: process\.platform,\s*listActiveDocTasks: \(\) => ctx\?\.docTasks\?\.listActiveDocTasks\(\) \?\? \[\],\s*holdWork: \(\) => ctx\?\.docTasks\?\.holdQueueForQuit\(\),\s*releaseWork: \(\) => ctx\?\.docTasks\?\.releaseQueueHold\(\),\s*log\s*\}\)/
    )
    // #936: the belt — every un-prevented quit holds the queue, once per app.
    expect(src).toContain('holdQueueOnQuit(app, () => ctx?.docTasks?.holdQueueForQuit())')
    expect(src).toContain("win.on('close', closeGuard.onClose)")
    // S-5: a closed window's sender id is dropped and `mainWindow` stops pointing at it.
    expect(src).toMatch(/win\.on\('closed', \(\) => \{\s*trustedSenders\.delete\(senderId\)\s*if \(mainWindow === win\) mainWindow = null/)
    // #910 code review: the lifecycle hears this guard's own answer for the close.
    expect(src).toContain('lifecycle.onMainWindowClosed(closeGuard.closedForQuit())')
  })
})

// App-update T7.1 part B (docs/app-updates.md §5.4 "`busy` and the token": "Main's questions at `confirm`", the quit after
// `confirm`; "Order before the lock"; §5.8 UPD-RESTART-TASK-RUNNING, UPD-RESTART-UNSAVED): #935's question and #888's save
// as "Restart and update" asks them, through the guard's own closures with the update's labels, and the quit a redeemed
// `confirm` starts, run through the guard as a quit-started close. Driven through index.ts's composition
// (`createMainWindowCloseGuard`, `handoffQuestionsFor`, `guardFirstQuit`) over fakes of the app, the window, `ipcMain` and
// the dialog, as the wiring rows above; the update service's side of the answers is updates-handoff.test.ts's.
describe('close guard — the update\u{2019}s questions and the quit after confirm (app-update T7.1 part B)', () => {
  const STOP_TEXT: Readonly<Record<StoppingWork, MessageKey>> = {
    ocr: 'updates.restart.taskRunning.text.ocr',
    translation: 'updates.restart.taskRunning.text.translation',
    several: 'updates.restart.taskRunning.text.several'
  }
  /** The update's #935 dialog in `lang` (record §5.8 UPD-RESTART-TASK-RUNNING; the deck's layout: the text, a blank line,
   *  the help, in one detail). */
  const updateStopOptions = (lang: UiLanguage, work: StoppingWork): MessageBoxOptions => ({
    type: 'warning',
    title: t(lang, 'main.dialog.taskRunning.title'),
    message: t(lang, 'main.dialog.taskRunning.message'),
    detail: `${t(lang, STOP_TEXT[work])}\n\n${t(lang, 'updates.restart.taskRunning.help')}`,
    buttons: [t(lang, 'updates.restart.taskRunning.wait'), t(lang, 'updates.restart.taskRunning.proceed')],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  /** The update's #888 dialog in `lang` (UPD-RESTART-UNSAVED). */
  const updateUnsavedOptions = (lang: UiLanguage): MessageBoxOptions => ({
    type: 'warning',
    title: t(lang, 'main.dialog.unsavedReview.title'),
    message: t(lang, 'main.dialog.unsavedReview.message'),
    detail: `${t(lang, 'updates.restart.unsaved.text')}\n\n${t(lang, 'updates.restart.unsaved.help')}`,
    buttons: [t(lang, 'main.dialog.unsavedReview.tryAgain'), t(lang, 'updates.restart.unsaved.cancel'), t(lang, 'updates.restart.unsaved.proceed')],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  })
  /** The close's own #888 dialog in `lang` (the quit after `confirm` saves with it). */
  const closeUnsavedOptions = (lang: UiLanguage): MessageBoxOptions => ({
    type: 'warning',
    title: t(lang, 'main.dialog.unsavedReview.title'),
    message: t(lang, 'main.dialog.unsavedReview.message'),
    detail: t(lang, 'main.dialog.unsavedReview.detail'),
    buttons: [t(lang, 'main.dialog.unsavedReview.tryAgain'), t(lang, 'main.dialog.unsavedReview.keepOpen'), t(lang, 'main.dialog.unsavedReview.closeAnyway')],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  })

  /** Both dialog factories over one window, in the language `lang.value` holds at each call. */
  function dialogs(opts: { lang?: { value: UiLanguage }; response?: number; reject?: boolean } = {}) {
    const lang = opts.lang ?? { value: 'en' as UiLanguage }
    const shown: Array<{ parent: BaseWindow | null; options: MessageBoxOptions }> = []
    const window: ConfirmWindow = { isDestroyed: () => false, isMinimized: () => false, restore: () => undefined, show: () => undefined, focus: () => undefined }
    const dialog: Pick<Dialog, 'showMessageBox'> = {
      async showMessageBox(a: BaseWindow | MessageBoxOptions, b?: MessageBoxOptions): Promise<MessageBoxReturnValue> {
        shown.push(b ? { parent: a as BaseWindow, options: b } : { parent: null, options: a as MessageBoxOptions })
        if (opts.reject) throw new Error('dialog failed')
        return { response: opts.response ?? 0, checkboxChecked: false }
      }
    }
    // T7.5b part B: the parameters too ("Go back"'s texts name the version to go back to).
    const deps = { dialog, window, t: (key: MessageKey, params?: MessageParams) => t(lang.value, key, params), log: quiet }
    return { stop: createStopWorkConfirm(deps), unsaved: createUnsavedCloseConfirm(deps), shown, window, lang }
  }

  interface UpdateHarnessOptions {
    platform?: string
    tasks?: DocTaskStatus[]
    /** The manager's task list throws. */
    tasksThrow?: boolean
    /** The dialog's answers, in order; once spent, a dialog waits for `respond` (or its signal: then `cancelId`). */
    responses?: number[]
    dialogFails?: boolean
    window?: FakeWindowState
  }
  /** One main window's guard as index.ts makes it (`createMainWindowCloseGuard`), in English, with a lock flag the row
   *  sets; `app.quit()` fires `before-quit` and then closes the window, as Electron does. */
  function updateHarness(more: UpdateHarnessOptions = {}) {
    const steps: string[] = []
    const queue: string[] = []
    const shown: MessageBoxOptions[] = []
    const logged: string[] = []
    const waiting: Array<(response: number) => void> = []
    let shuttingDown = false
    const w = fakeWindow(more.window)
    const app = Object.assign(new EventEmitter(), {
      quit: () => {
        steps.push('app.quit')
        app.emit('before-quit')
        close()
      }
    })
    const window = {
      webContents: w.webContents,
      isDestroyed: () => false,
      isMinimized: () => false,
      restore: () => undefined,
      show: () => undefined,
      focus: () => undefined,
      close: () => {
        steps.push('win.close')
        close()
      }
    }
    const dialog: Pick<Dialog, 'showMessageBox'> = {
      async showMessageBox(a: BaseWindow | MessageBoxOptions, b?: MessageBoxOptions): Promise<MessageBoxReturnValue> {
        const options = b ?? (a as MessageBoxOptions)
        shown.push(options)
        steps.push('dialog')
        if (more.dialogFails) throw new Error('dialog failed')
        const next = more.responses?.shift()
        if (next !== undefined) return { response: next, checkboxChecked: false }
        const response = await new Promise<number>((resolve) => {
          waiting.push(resolve)
          options.signal?.addEventListener('abort', () => {
            steps.push('dialog:aborted')
            resolve(options.cancelId ?? 0)
          })
        })
        return { response, checkboxChecked: false }
      }
    }
    const log = { info: (message: string) => void logged.push(message), warn: (message: string) => void logged.push(message) }
    const guard = createMainWindowCloseGuard({
      window,
      app,
      ipc: w.ipc,
      dialog,
      t: (key, params) => t('en', key, params),
      quitRequests: trackQuitRequests(app),
      isShuttingDown: () => shuttingDown,
      platform: more.platform ?? 'win32',
      listActiveDocTasks: () => {
        if (more.tasksThrow) throw new Error('the task list is gone')
        return more.tasks ?? []
      },
      holdWork: () => void queue.push('hold'),
      releaseWork: () => void queue.push('release'),
      log
    })
    function close(): void {
      let held = false
      guard.onClose({ preventDefault: () => (held = true) })
      steps.push(held ? 'close:held' : 'close:through')
    }
    return {
      steps,
      queue,
      shown,
      logged,
      app,
      guard,
      close,
      /** The window answers its save request `requestId`. */
      answer: (requestId: number, unsaved: boolean): void => w.reply({ requestId, unsaved }),
      /** The ids of the save requests the window got, in order. */
      requests: (): unknown[] => w.webContents.sent.map(([, id]) => id),
      /** Answers the oldest dialog that waits. */
      respond: (response: number): void => waiting.shift()!(response),
      /** A session end locks the workspace (`lifecycle.isShuttingDown()` turns true). */
      lockBegins: (): void => void (shuttingDown = true)
    }
  }

  /** A guard over createCloseGuard's own deps (the row hands its own makers, as the close rows do): the window saves
   *  everything, the unsaved dialog keeps; each save request, dialog, close and quit recorded as a step. */
  function bareGuard(more: Partial<CloseGuardDeps> = {}) {
    const steps: string[] = []
    const logged: string[] = []
    const guard = createCloseGuard({
      askWindowToSave: async () => (steps.push('ask'), { unsaved: false }),
      confirmUnsaved: async () => (steps.push('dialog'), 'keep'),
      closeWindow: () => void steps.push('closeWindow'),
      quit: () => void steps.push('quit'),
      consumeQuitRequest: () => false,
      isShuttingDown: () => false,
      log: { info: (message) => void logged.push(message), warn: (message) => void logged.push(message) },
      ...more
    })
    return { guard, steps, logged }
  }

  describe('the update\u{2019}s labels (the deck\u{2019}s UPD-RESTART-TASK-RUNNING and UPD-RESTART-UNSAVED)', () => {
    it.each<[UiLanguage, StoppingWork]>([
      ['en', 'ocr'],
      ['en', 'translation'],
      ['en', 'several'],
      ['de', 'ocr'],
      ['de', 'translation'],
      ['de', 'several']
    ])('%s, %s: #935 keeps the close\u{2019}s title and message; the update\u{2019}s text, a blank line and its help; Let it finish first in Keep open\u{2019}s place (the default and Esc), Update anyway in Close anyway\u{2019}s; modal', async (lang, work) => {
      const d = dialogs({ lang: { value: lang } })
      await d.stop(work, undefined, 'update')
      expect(d.shown).toHaveLength(1)
      expect(d.shown[0]!.parent).toBe(d.window)
      expect(d.shown[0]!.options).toEqual(updateStopOptions(lang, work))
    })

    it.each<UiLanguage>(['en', 'de'])('%s: #888 keeps the close\u{2019}s title and message; the update\u{2019}s text, a blank line and its help; Try again (the default), Cancel the update in Keep open\u{2019}s place (Esc), Update anyway in Close anyway\u{2019}s; modal', async (lang) => {
      const d = dialogs({ lang: { value: lang } })
      await d.unsaved('update')
      expect(d.shown).toHaveLength(1)
      expect(d.shown[0]!.parent).toBe(d.window)
      expect(d.shown[0]!.options).toEqual(updateUnsavedOptions(lang))
    })

    // The labels differ from the close's in the deck's two languages, so a label of one set in the other's dialog shows.
    it.each<UiLanguage>(['en', 'de'])('%s: the update\u{2019}s buttons and texts are not the close\u{2019}s', (lang) => {
      expect(updateStopOptions(lang, 'ocr').buttons).not.toEqual([t(lang, 'main.dialog.taskRunning.keepOpen'), t(lang, 'main.dialog.taskRunning.closeAnyway')])
      expect(updateStopOptions(lang, 'ocr').detail).not.toBe(t(lang, 'main.dialog.taskRunning.detailOcr'))
      expect(updateUnsavedOptions(lang).buttons).not.toEqual(closeUnsavedOptions(lang).buttons)
      expect(updateUnsavedOptions(lang).detail).not.toBe(closeUnsavedOptions(lang).detail)
    })

    it('the language is main\u{2019}s at the call, not at the dialog\u{2019}s making (tMain)', async () => {
      const d = dialogs()
      d.lang.value = 'de'
      await d.stop('translation', undefined, 'update')
      await d.unsaved('update')
      expect(d.shown.map((s) => s.options)).toEqual([updateStopOptions('de', 'translation'), updateUnsavedOptions('de')])
    })

    it.each<[number, StopWorkChoice]>([
      [0, 'keep'],
      [1, 'close']
    ])('#935: button %i answers %s', async (response, choice) => {
      expect(await dialogs({ response }).stop('ocr', undefined, 'update')).toBe(choice)
    })

    it.each<[number, UnsavedCloseChoice]>([
      [0, 'retry'],
      [1, 'keep'],
      [2, 'close']
    ])('#888: button %i answers %s', async (response, choice) => {
      expect(await dialogs({ response }).unsaved('update')).toBe(choice)
    })

    // A dialog that fails: main cannot ask, so the update does not go on (an abort writes nothing: record "Order"), while
    // the close still falls back to the close (#888's rule, unchanged).
    it('a dialog that fails keeps everything for the update, and still closes for a close', async () => {
      const d = dialogs({ reject: true })
      expect(await d.stop('ocr', undefined, 'update')).toBe('keep')
      expect(await d.unsaved('update')).toBe('keep')
      expect(await d.stop('ocr')).toBe('close')
      expect(await d.unsaved()).toBe('close')
    })
  })

  // App-update T7.5b part B (record §6.10 "The order": #935's question and #888's save before the "Go back" dialog, each
  // only when it applies; T8.C's deck §3.2 "The two questions before HilbertRaum closes": "the same two "Restart and
  // update" asks; they are the app's own existing dialogs, with their existing titles"): with "Go back"'s labels, the
  // text names the version to go back to; "Let it finish first" and P7's "Not now" stay; "Go back anyway" in "Update
  // anyway"'s place.
  describe('"Go back"\u{2019}s labels (T7.5b part B; the deck\u{2019}s two questions)', () => {
    const ABOUT = { goBackTo: '1.0.0' } as const
    const GO_BACK_STOP_TEXT: Readonly<Record<StoppingWork, MessageKey>> = {
      ocr: 'updates.goBack.taskRunning.text.ocr',
      translation: 'updates.goBack.taskRunning.text.translation',
      several: 'updates.goBack.taskRunning.text.several'
    }
    const goBackStopOptions = (lang: UiLanguage, work: StoppingWork): MessageBoxOptions => ({
      ...updateStopOptions(lang, work),
      detail: `${t(lang, GO_BACK_STOP_TEXT[work], { version: '1.0.0' })}\n\n${t(lang, 'updates.goBack.taskRunning.help')}`,
      buttons: [t(lang, 'updates.restart.taskRunning.wait'), t(lang, 'updates.goBack.proceed')]
    })
    const goBackUnsavedOptions = (lang: UiLanguage): MessageBoxOptions => ({
      ...updateUnsavedOptions(lang),
      detail: `${t(lang, 'updates.goBack.unsaved.text', { version: '1.0.0' })}\n\n${t(lang, 'updates.goBack.unsaved.help')}`,
      buttons: [t(lang, 'main.dialog.unsavedReview.tryAgain'), t(lang, 'updates.restart.unsaved.cancel'), t(lang, 'updates.goBack.proceed')]
    })

    it.each<[UiLanguage, StoppingWork]>([
      ['en', 'ocr'],
      ['en', 'translation'],
      ['en', 'several'],
      ['de', 'ocr'],
      ['de', 'translation'],
      ['de', 'several']
    ])('%s, %s: #935 with the close\u{2019}s title and message, the go-back text naming the version and its help; Let it finish first (the default and Esc), Go back anyway', async (lang, work) => {
      const d = dialogs({ lang: { value: lang } })
      await d.stop(work, undefined, ABOUT)
      expect(d.shown.map((s) => s.options)).toEqual([goBackStopOptions(lang, work)])
      expect(goBackStopOptions(lang, work).detail).toContain('1.0.0')
      expect(goBackStopOptions(lang, work).detail).not.toBe(updateStopOptions(lang, work).detail)
      expect(goBackStopOptions(lang, work).buttons).not.toEqual(updateStopOptions(lang, work).buttons)
    })

    it.each<UiLanguage>(['en', 'de'])('%s: #888 with the go-back text naming the version and its help; Try again (the default), Not now (Esc), Go back anyway', async (lang) => {
      const d = dialogs({ lang: { value: lang } })
      await d.unsaved(ABOUT)
      expect(d.shown.map((s) => s.options)).toEqual([goBackUnsavedOptions(lang)])
      expect(goBackUnsavedOptions(lang).detail).toContain('1.0.0')
      expect(goBackUnsavedOptions(lang).buttons).not.toEqual(updateUnsavedOptions(lang).buttons)
    })

    it.each<[number, StopWorkChoice, UnsavedCloseChoice]>([
      [0, 'keep', 'retry'],
      [1, 'close', 'keep'],
      [2, 'close', 'close']
    ])('button %i answers as the update\u{2019}s does', async (response, stop, unsaved) => {
      if (response < 2) expect(await dialogs({ response }).stop('ocr', undefined, ABOUT)).toBe(stop)
      expect(await dialogs({ response }).unsaved(ABOUT)).toBe(unsaved)
    })

    it('a dialog that fails keeps everything, as the update\u{2019}s', async () => {
      const d = dialogs({ reject: true })
      expect(await d.stop('ocr', undefined, ABOUT)).toBe('keep')
      expect(await d.unsaved(ABOUT)).toBe('keep')
    })

    it('the guard asks with "Go back"\u{2019}s labels when it is told what the question is about, the update\u{2019}s otherwise', async () => {
      const h = updateHarness({ tasks: [task('ocr')], responses: [1, 1, 2] })
      expect(await h.guard.askTasksBeforeUpdate(ABOUT)).toEqual({ kind: 'go-on', agreed: ['ocr-running'] })
      expect(await h.guard.askTasksBeforeUpdate()).toEqual({ kind: 'go-on', agreed: ['ocr-running'] })
      const saved = h.guard.saveBeforeUpdate(ABOUT)
      h.answer(1, true)
      expect(await saved).toBe('go-on')
      // The guard's running-task question carries its quit signal (review SF-1), as the update's rows below show it.
      expect(h.shown).toEqual([
        { ...goBackStopOptions('en', 'ocr'), signal: expect.any(AbortSignal) },
        { ...updateStopOptions('en', 'ocr'), signal: expect.any(AbortSignal) },
        goBackUnsavedOptions('en')
      ])
    })

    it('handoffQuestionsFor hands what a question is about to the current window\u{2019}s guard, and nothing when it is told nothing', async () => {
      const told: unknown[][] = []
      const guard = {
        askTasksBeforeUpdate: async (...args: unknown[]) => (told.push(['tasks', ...args]), { kind: 'go-on', agreed: [] }),
        saveBeforeUpdate: async (...args: unknown[]) => (told.push(['save', ...args]), 'go-on')
      } as unknown as CloseGuard
      const questions = handoffQuestionsFor({ guard: () => guard, listActiveDocTasks: () => [], log: quiet })
      await questions.askTasks(ABOUT)
      await questions.saveChanges(ABOUT)
      await questions.askTasks()
      await questions.saveChanges()
      expect(told).toEqual([['tasks', ABOUT], ['save', ABOUT], ['tasks'], ['save']])
    })
  })

  describe('#935 for the update (askTasksBeforeUpdate)', () => {
    it.each<[string, DocTaskStatus[]]>([
      ['nothing runs', []],
      ['only a deep index, an extract pass and a summary run or wait', [task('tree'), task('extract', 'queued'), task('summary')]],
      ['only finished, failed and cancelled ones are listed', [task('ocr', 'done'), task('translation', 'failed'), task('ocr', 'cancelled')]]
    ])('when %s: go on at once, nothing asked, nothing named, the queue untouched', async (_what, tasks) => {
      const h = updateHarness({ tasks })
      expect(await h.guard.askTasksBeforeUpdate()).toEqual({ kind: 'go-on', agreed: [] })
      expect(h.shown).toEqual([])
      expect(h.queue).toEqual([])
      expect(h.steps).toEqual([])
    })

    // The update ends the app on every system (the macOS red button's exemption is the close's alone).
    it.each<[string, string]>([
      ['Windows', 'win32'],
      ['macOS', 'darwin'],
      ['Linux', 'linux']
    ])('on %s, an OCR run and a waiting translation: asked with the update\u{2019}s labels; Let it finish first aborts; the queue untouched', async (_os, platform) => {
      const h = updateHarness({ platform, tasks: [task('tree'), task('ocr'), task('translation', 'queued')], responses: [0] })
      expect(await h.guard.askTasksBeforeUpdate()).toEqual({ kind: 'aborted' })
      expect(h.shown).toEqual([{ ...updateStopOptions('en', 'several'), signal: expect.any(AbortSignal) }])
      expect(h.queue).toEqual([])
      expect(h.steps).toEqual(['dialog'])
    })

    it('one text recognition: its own text; Update anyway goes on, naming that task, and the queue stays untouched after it too', async () => {
      const h = updateHarness({ tasks: [task('summary'), task('ocr', 'queued')], responses: [1] })
      expect(await h.guard.askTasksBeforeUpdate()).toEqual({ kind: 'go-on', agreed: ['ocr-queued'] })
      expect(h.shown).toEqual([{ ...updateStopOptions('en', 'ocr'), signal: expect.any(AbortSignal) }])
      expect(h.queue).toEqual([])
    })

    it('Update anyway names every text recognition and translation it would stop, not the deep index', async () => {
      const h = updateHarness({ tasks: [task('tree'), task('ocr'), task('translation', 'queued')], responses: [1] })
      expect(await h.guard.askTasksBeforeUpdate()).toEqual({ kind: 'go-on', agreed: ['ocr-running', 'translation-queued'] })
    })

    it('a lock that begins while the question stands aborts, whatever the answer', async () => {
      const h = updateHarness({ tasks: [task('translation')] })
      const asked = h.guard.askTasksBeforeUpdate()
      await settle()
      expect(h.shown).toHaveLength(1)
      h.lockBegins()
      h.respond(1) // Update anyway
      expect(await asked).toEqual({ kind: 'aborted' })
      expect(h.queue).toEqual([])
    })

    // Review SF-1's signal: an explicit quit never waits on a question; the update then does not go on.
    it('a quit asked while the question stands closes it and aborts', async () => {
      const h = updateHarness({ tasks: [task('ocr')] })
      const asked = h.guard.askTasksBeforeUpdate()
      await settle()
      h.app.emit('before-quit')
      expect(await asked).toEqual({ kind: 'aborted' })
      expect(h.steps).toEqual(['dialog', 'dialog:aborted'])
    })

    it.each<[string, UpdateHarnessOptions]>([
      ['the task list cannot be read', { tasks: [task('ocr')], tasksThrow: true }],
      ['the dialog fails', { tasks: [task('ocr')], dialogFails: true }]
    ])('%s: aborted (main cannot ask)', async (_what, options) => {
      const h = updateHarness(options)
      expect(await h.guard.askTasksBeforeUpdate()).toEqual({ kind: 'aborted' })
      expect(h.queue).toEqual([])
    })

    // Record §5.4 "Order before the lock", "What else aborts": a quit already pending when the question would open. The
    // close reads the same state as Close anyway (its rows above); the update does not go on.
    it('a quit already asked (no close has read it yet): aborted, no dialog shown, its line', async () => {
      const h = updateHarness({ tasks: [task('ocr')] })
      h.app.emit('before-quit')
      expect(await h.guard.askTasksBeforeUpdate()).toEqual({ kind: 'aborted' })
      expect(h.shown).toEqual([])
      expect(h.logged).toContain('update: a quit was asked during the running-task question; not updating')
    })

    // Record §5.4 "`busy` and the token": the tasks agreed to are those running or waiting when the question was put; one
    // queued while it stood is not among them, so the re-test at confirm counts it.
    it('Update anyway names the tasks listed when the question was put: a translation queued while it stood is not named, and the re-test counts it', async () => {
      const tasks = [task('ocr')]
      const h = updateHarness({ tasks })
      const asked = h.guard.askTasksBeforeUpdate()
      await settle()
      expect(h.shown).toHaveLength(1)
      tasks.push(task('translation', 'queued'))
      h.respond(1) // Update anyway
      const answer = await asked
      expect(answer).toEqual({ kind: 'go-on', agreed: ['ocr-running'] })
      const questions = handoffQuestionsFor({ guard: () => h.guard, listActiveDocTasks: () => tasks, log: quiet })
      expect(questions.tasksRunning(answer.kind === 'go-on' ? answer.agreed : [])).toBe(true)
    })

    // The twin of #888's row below: a session-end lock the app survived (the flag already set at the call) is no lock
    // that begins.
    it('after a session-end lock the app survived (the flag already set at the call): asked as usual; Update anyway goes on, naming the task', async () => {
      const h = updateHarness({ tasks: [task('ocr')], responses: [1] })
      h.lockBegins()
      expect(await h.guard.askTasksBeforeUpdate()).toEqual({ kind: 'go-on', agreed: ['ocr-running'] })
      expect(h.shown).toHaveLength(1)
    })
  })

  describe('#888 for the update (saveBeforeUpdate)', () => {
    it('the window saved everything: go on, one save asked, no dialog, the queue untouched', async () => {
      const h = updateHarness()
      const saved = h.guard.saveBeforeUpdate()
      expect(h.requests()).toEqual([1])
      h.answer(1, false)
      expect(await saved).toBe('go-on')
      expect(h.shown).toEqual([])
      expect(h.queue).toEqual([])
      expect(h.steps).toEqual([])
    })

    it.each<[string, FakeWindowState]>([
      ['gone', { destroyed: true }],
      ['crashed', { crashed: true }],
      ['still loading', { loading: true }]
    ])('a window that is %s gives no answer: go on, as the close reads it, with no dialog', async (_what, state) => {
      const h = updateHarness({ window: state })
      expect(await h.guard.saveBeforeUpdate()).toBe('go-on')
      expect(h.shown).toEqual([])
    })

    it('a window that does not answer within the bound: go on, no dialog', async () => {
      vi.useFakeTimers()
      const h = updateHarness()
      const saved = h.guard.saveBeforeUpdate()
      await vi.advanceTimersByTimeAsync(CLOSE_SAVE_BOUND_MS)
      expect(await saved).toBe('go-on')
      expect(h.shown).toEqual([])
    })

    it.each<[string, number, 'go-on' | 'aborted']>([
      ['Cancel the update', 1, 'aborted'],
      ['Update anyway', 2, 'go-on']
    ])('a change the window could not save asks with the update\u{2019}s labels; %s: %s', async (_button, response, want) => {
      const h = updateHarness({ responses: [response] })
      const saved = h.guard.saveBeforeUpdate()
      h.answer(1, true)
      expect(await saved).toBe(want)
      expect(h.shown).toEqual([updateUnsavedOptions('en')])
      expect(h.requests()).toEqual([1])
      expect(h.queue).toEqual([])
      expect(h.steps).toEqual(['dialog'])
    })

    it('Try again asks the window to save again; once it saved, go on', async () => {
      const h = updateHarness({ responses: [0] })
      const saved = h.guard.saveBeforeUpdate()
      h.answer(1, true)
      await settle()
      expect(h.requests()).toEqual([1, 2])
      h.answer(2, false)
      expect(await saved).toBe('go-on')
      expect(h.shown).toHaveLength(1)
    })

    it('a lock that begins while the save runs aborts, even when the window then says it saved', async () => {
      const h = updateHarness()
      const saved = h.guard.saveBeforeUpdate()
      h.lockBegins()
      h.answer(1, false)
      expect(await saved).toBe('aborted')
      expect(h.shown).toEqual([])
    })

    it('a lock that begins while the dialog stands aborts, whatever the answer', async () => {
      const h = updateHarness()
      const saved = h.guard.saveBeforeUpdate()
      h.answer(1, true)
      await settle()
      expect(h.shown).toHaveLength(1)
      h.lockBegins()
      h.respond(2) // Update anyway
      expect(await saved).toBe('aborted')
    })

    // The orchestrator's reading of "a lock that begins": a session-end lock the app survived (its unlock screen) is no
    // lock that begins during the call; the window answers its save request there too (nothing to save).
    it('after a session-end lock the app survived (the flag already set at the call): the save is asked as usual', async () => {
      const h = updateHarness()
      h.lockBegins()
      const saved = h.guard.saveBeforeUpdate()
      h.answer(1, false)
      expect(await saved).toBe('go-on')
    })

    it('a dialog that fails: aborted (main cannot ask)', async () => {
      const h = updateHarness({ dialogFails: true })
      const saved = h.guard.saveBeforeUpdate()
      h.answer(1, true)
      expect(await saved).toBe('aborted')
    })

    // Only Try again saves again: any other answer that is neither Cancel the update nor Update anyway aborts. Bounded
    // without a timeout: the window answers its first save only, so a guard that asked again would park on the second
    // request, not spin, and the count after two turns shows it.
    it('a dialog answer it does not know: aborted, with its line, the save asked once', async () => {
      let asks = 0
      const { guard, logged } = bareGuard({
        askWindowToSave: () => (++asks === 1 ? Promise.resolve({ unsaved: true }) : new Promise<never>(() => undefined)),
        confirmUnsaved: async () => 'maybe' as unknown as UnsavedCloseChoice
      })
      const saved = guard.saveBeforeUpdate()
      await settle()
      expect(asks).toBe(1)
      expect(await saved).toBe('aborted')
      expect(logged).toContain('update: the unsaved-changes question gave no known answer; not updating')
    })
  })

  describe('the quit after confirm (quitForUpdate, guardFirstQuit)', () => {
    it('a quit-started close: no #935 question though an OCR run goes, the queue held, the close\u{2019}s save; saved, it quits on and calls nothing off', async () => {
      const h = updateHarness({ tasks: [task('ocr')] })
      const calledOff = vi.fn()
      h.guard.quitForUpdate(calledOff)
      h.answer(1, false)
      await settle()
      expect(h.steps).toEqual(['app.quit', 'close:held', 'app.quit', 'close:through'])
      expect(h.shown).toEqual([])
      expect(h.queue).toEqual(['hold'])
      expect(calledOff).not.toHaveBeenCalled()
      expect(h.guard.closedForQuit()).toBe(true)
    })

    it('a change it could not save asks with the close\u{2019}s own labels; Keep open keeps the window, releases the queue and calls the hand-off off once', async () => {
      const h = updateHarness({ tasks: [task('ocr')], responses: [1] })
      const calledOff = vi.fn()
      h.guard.quitForUpdate(calledOff)
      h.answer(1, true)
      await settle()
      expect(h.shown).toEqual([closeUnsavedOptions('en')])
      expect(h.steps).toEqual(['app.quit', 'close:held', 'dialog'])
      expect(h.queue).toEqual(['hold', 'release'])
      expect(calledOff).toHaveBeenCalledTimes(1)
    })

    it('after that Keep open, a later quit kept open again calls nothing more off, and one that goes through quits', async () => {
      const h = updateHarness({ responses: [1, 1] })
      const calledOff = vi.fn()
      h.guard.quitForUpdate(calledOff)
      h.answer(1, true)
      await settle()
      expect(calledOff).toHaveBeenCalledTimes(1)
      h.app.quit() // Ctrl+Q, a change it could not save, Keep open
      h.answer(2, true)
      await settle()
      expect(calledOff).toHaveBeenCalledTimes(1)
      h.app.quit() // Ctrl+Q, saved
      h.answer(3, false)
      await settle()
      expect(calledOff).toHaveBeenCalledTimes(1)
      expect(h.steps.slice(-2)).toEqual(['app.quit', 'close:through'])
    })

    it('a second quit while its save runs closes nothing twice: the save decides, and the quit goes on once', async () => {
      const h = updateHarness()
      const calledOff = vi.fn()
      h.guard.quitForUpdate(calledOff)
      h.app.quit() // Ctrl+Q while the window saves
      h.answer(1, false)
      await settle()
      expect(h.steps).toEqual(['app.quit', 'close:held', 'app.quit', 'close:held', 'app.quit', 'close:through'])
      expect(h.requests()).toEqual([1])
      expect(calledOff).not.toHaveBeenCalled()
    })

    it('guardFirstQuit: with the current window\u{2019}s guard, its quit (the app\u{2019}s quit unused); its Keep open calls the held hand-off off once', async () => {
      const h = updateHarness({ responses: [1] })
      const quit = vi.fn()
      const held = { calledOff: vi.fn() }
      guardFirstQuit({ guard: () => h.guard, quit })(held)
      expect(h.steps).toEqual(['app.quit', 'close:held'])
      h.answer(1, true)
      await settle()
      expect(held.calledOff).toHaveBeenCalledTimes(1)
      expect(quit).not.toHaveBeenCalled()
    })

    it('guardFirstQuit: no window open: straight to the app\u{2019}s quit, nothing called off', () => {
      const quit = vi.fn()
      const held = { calledOff: vi.fn() }
      guardFirstQuit({ guard: () => null, quit })(held)
      expect(quit).toHaveBeenCalledTimes(1)
      expect(held.calledOff).not.toHaveBeenCalled()
    })

    // A2's handoffQuitFor drops the lifecycle's hold when the start throws, and the `confirm` rejects: no quit began, so
    // a later Keep open (a plain quit's) has nothing of the update's to call off.
    it('a quit that cannot start throws on, and a later quit\u{2019}s Keep open calls nothing off', async () => {
      const h = updateHarness({ responses: [1] })
      const quit = h.app.quit
      h.app.quit = () => {
        throw new Error('the quit cannot start')
      }
      const calledOff = vi.fn()
      expect(() => h.guard.quitForUpdate(calledOff)).toThrow('the quit cannot start')
      h.app.quit = quit
      h.app.quit() // Ctrl+Q, a change it could not save, Keep open
      h.answer(1, true)
      await settle()
      expect(h.queue).toEqual(['hold', 'release'])
      expect(calledOff).not.toHaveBeenCalled()
    })

    // Record §5.4 "`busy` and the token": a quit that meets a close or a quit already saving joins it, and that save
    // decides; its Keep open cancels the update's quit too (lens B minor 2, three orders).
    it('Windows: the X already saving when the update\u{2019}s quit starts; a change it could not save, Keep open: the hand-off called off once, the queue released', async () => {
      const h = updateHarness({ responses: [1] })
      h.close() // the X: nothing to ask, the queue held (this close quits), the save at once
      const calledOff = vi.fn()
      h.guard.quitForUpdate(calledOff)
      h.answer(1, true)
      await settle()
      expect(h.steps).toEqual(['close:held', 'app.quit', 'close:held', 'dialog'])
      expect(h.requests()).toEqual([1])
      expect(h.shown).toEqual([closeUnsavedOptions('en')])
      expect(h.queue).toEqual(['hold', 'release'])
      expect(calledOff).toHaveBeenCalledTimes(1)
    })

    it('macOS: the red button already saving when the update\u{2019}s quit starts; saved: the app quits (not the window\u{2019}s close), closed for the quit, nothing called off', async () => {
      const h = updateHarness({ platform: 'darwin' })
      h.close() // the red button: this close does not quit; the save at once
      const calledOff = vi.fn()
      h.guard.quitForUpdate(calledOff)
      h.answer(1, false)
      await settle()
      expect(h.steps).toEqual(['close:held', 'app.quit', 'close:held', 'app.quit', 'close:through'])
      expect(h.requests()).toEqual([1])
      expect(h.guard.closedForQuit()).toBe(true)
      expect(calledOff).not.toHaveBeenCalled()
    })

    it('the close\u{2019}s own #935 question up when the update\u{2019}s quit starts: it closes as Close anyway, the close saves and quits on, nothing called off', async () => {
      const h = updateHarness({ tasks: [task('ocr')] })
      h.close() // the X with a text recognition running: the close's own question
      await settle()
      expect(h.shown.map((options) => options.buttons)).toEqual([[t('en', 'main.dialog.taskRunning.keepOpen'), t('en', 'main.dialog.taskRunning.closeAnyway')]])
      const calledOff = vi.fn()
      h.guard.quitForUpdate(calledOff)
      await settle()
      expect(h.requests()).toEqual([1])
      h.answer(1, false)
      await settle()
      expect(h.steps).toEqual(['close:held', 'dialog', 'app.quit', 'dialog:aborted', 'close:held', 'app.quit', 'close:through'])
      expect(h.queue).toEqual(['hold'])
      expect(h.guard.closedForQuit()).toBe(true)
      expect(calledOff).not.toHaveBeenCalled()
    })

    // Record §5.4: after a lock already ran (a session-end lock the app survived) the close passes with no save.
    it('after a lock already ran: the window\u{2019}s close passes with no save asked, nothing called off', () => {
      const h = updateHarness()
      h.lockBegins()
      const calledOff = vi.fn()
      h.guard.quitForUpdate(calledOff)
      expect(h.steps).toEqual(['app.quit', 'close:through'])
      expect(h.requests()).toEqual([])
      expect(calledOff).not.toHaveBeenCalled()
    })
  })

  // Record §5.4 "What else aborts": a dialog that cannot be made. createMainWindowCloseGuard always hands its maker; a
  // guard made without one, or with one that answers nothing, cannot ask, so the update does not go on, while the close
  // still falls back to closing (blast row B1, pinned here).
  it.each<[string, Partial<CloseGuardDeps>]>([
    ['no #935 dialog maker', {}],
    ['a #935 dialog maker that answers nothing', { confirmStopWork: async () => undefined as unknown as StopWorkChoice }]
  ])('#935 for the update with %s: aborted, nothing named, no save asked', async (_what, more) => {
    const { guard, steps } = bareGuard({ activeTasks: () => [task('ocr')], ...more })
    expect(await guard.askTasksBeforeUpdate()).toEqual({ kind: 'aborted' })
    expect(steps).toEqual([])
  })

  it('the close with no #935 dialog maker closes, as before: the save, then the close', async () => {
    const { guard, steps } = bareGuard({ closeQuits: true, stoppingWork: () => 'ocr' })
    let held = false
    guard.onClose({ preventDefault: () => (held = true) })
    expect(held).toBe(true)
    await settle()
    expect(steps).toEqual(['ask', 'closeWindow'])
  })

  // createMainWindowCloseGuard's dialog never throws (it catches, above); the guard's own reading of a question that
  // throws or rejects, with its own deps as the close rows drive it (the close's reading, Close anyway, is theirs).
  it('#935 for the update: a question that throws or rejects aborts, with its line', async () => {
    const logged: string[] = []
    const guard = createCloseGuard({
      askWindowToSave: async () => ({ unsaved: false }),
      confirmUnsaved: async () => 'keep',
      closeWindow: () => undefined,
      quit: () => undefined,
      consumeQuitRequest: () => false,
      isShuttingDown: () => false,
      activeTasks: () => [task('ocr')],
      confirmStopWork: () => Promise.reject(new Error('dialog failed')),
      log: { info: () => undefined, warn: (message) => void logged.push(message) }
    })
    expect(await guard.askTasksBeforeUpdate()).toEqual({ kind: 'aborted' })
    expect(logged).toEqual(['update: the running-task question failed; not updating'])
  })

  describe('the questions the update service is handed (handoffQuestionsFor)', () => {
    it('no window to ask (none open, or its guard not found): both abort, each with an app.log line, and nothing is shown', async () => {
      const logged: string[] = []
      const questions = handoffQuestionsFor({ guard: () => null, listActiveDocTasks: () => [task('ocr')], log: { info: () => undefined, warn: (message) => void logged.push(message) } })
      expect(await questions.askTasks()).toEqual({ kind: 'aborted' })
      expect(await questions.saveChanges()).toBe('aborted')
      expect(logged).toHaveLength(2)
    })

    it('they ask through the current window\u{2019}s guard, found at each call', async () => {
      const first = updateHarness({ tasks: [task('ocr')], responses: [0] })
      const second = updateHarness({ tasks: [task('ocr')], responses: [1] })
      let current: CloseGuard | null = first.guard
      const questions = handoffQuestionsFor({ guard: () => current, listActiveDocTasks: () => [], log: quiet })
      expect(await questions.askTasks()).toEqual({ kind: 'aborted' })
      current = second.guard
      expect(await questions.askTasks()).toEqual({ kind: 'go-on', agreed: ['ocr-running'] })
      const saved = questions.saveChanges()
      second.answer(1, false)
      expect(await saved).toBe('go-on')
      expect([first.shown.length, second.shown.length, first.requests().length, second.requests().length]).toEqual([1, 1, 0, 1])
    })

    // Record §5.4 "Main's questions at `confirm`" (owner 2026-12-12): the tasks the call's question named and the user
    // agreed to stop do not count; one started or queued since does; with no question asked, any does.
    it.each<[string, DocTaskStatus[], string[], boolean]>([
      ['nothing runs', [], [], false],
      ['only a deep index and a summary run', [task('tree'), task('summary')], [], false],
      ['no question was asked, and a text recognition runs now', [task('ocr')], [], true],
      ['no question was asked, and a translation waits now', [task('translation', 'queued')], [], true],
      ['the task the question named runs on', [task('ocr')], ['ocr-running'], false],
      ['the tasks it named run on, and a deep index started since', [task('ocr'), task('translation', 'queued'), task('tree')], ['ocr-running', 'translation-queued'], false],
      ['a translation was queued since the question named a text recognition', [task('ocr'), task('translation', 'queued')], ['ocr-running'], true]
    ])('the re-test at confirm: %s: %s', (_what, tasks, agreed, running) => {
      const questions = handoffQuestionsFor({ guard: () => null, listActiveDocTasks: () => tasks, log: quiet })
      expect(questions.tasksRunning(agreed)).toBe(running)
    })
  })

  it('index.ts keeps each main window\u{2019}s guard and finds the current window\u{2019}s at the call', () => {
    // Source-text pin (index.ts cannot be imported under vitest): the guard made in createWindow is kept for its window,
    // and the update's questions and quit read `mainWindow` when they are called, not when they are made.
    const src = readFileSync(join(__dirname, '../../src/main/index.ts'), 'utf8')
    expect(src).toMatch(/const closeGuard = createMainWindowCloseGuard\(\{[^}]*\}\)\n\s*closeGuards\.set\(win, closeGuard\)\n/)
    expect(src).toContain('const currentCloseGuard = (): CloseGuard | null => (mainWindow === null ? null : (closeGuards.get(mainWindow) ?? null))')
  })
})
