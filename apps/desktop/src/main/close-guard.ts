import type { BrowserWindow, Dialog, MessageBoxOptions } from 'electron'
import { EVENTS, IPC } from '../shared/ipc'
import type { MessageKey, MessageParams } from '../shared/i18n'
import type { DocTaskStatus, SaveBeforeCloseResult } from '../shared/types'
import type { HandoffGoOn, HandoffQuestionAbout, HandoffQuestions, HandoffTasksAnswer } from './services/updates/service'

// #888: closing or quitting the app saves the window's pending edits first. The review screen
// saves a decision or a note 600 ms after the last edit, and an edit whose save failed waits on
// screen for Try again (#837); a window close used to drop both without a word. Now the FIRST
// `close` of the main window is prevented, the window is asked to save (`app:saveBeforeClose` →
// `app:saveBeforeCloseDone`), and the window closes exactly once when it has answered or the
// bound has passed. A change that could not be saved asks first (owner call G-2): Try again (the
// default), Keep open (Esc) or Close anyway.
//
// #935 (owner call G-1, (c)-P0): before that save, a close that will quit (Windows and Linux,
// where the window's last close ends the app, #910) and that no quit started asks first while an
// OCR run or a document translation is running or waiting: they keep nothing when stopped. Keep
// open (the default and Esc) leaves everything as it was; Close anyway goes on to the save. No
// question on the macOS red button (the app and its tasks go on), on a close a quit started (Ctrl+Q,
// ⌘Q, Dock Quit: explicit quit commands, which stop the tasks at once), on Lock now or on a session
// end. On the X path the OCR window lives until the main window's `closed` (measured, follow-ups
// wave 4 research B §0), so a Keep open loses nothing. A quit asked while the question is up (Ctrl+Q
// on Linux, ⌘Q on macOS) closes it and counts as Close anyway (review SF-1): explicit quits never ask.
// A POSIX signal (Linux, macOS) never reaches the question: it locks the workspace and ends the app at once
// (#964, #977).
//
// #936: once the guard commits to a close that quits (after that question, or at once with
// nothing to ask), it holds the document-task queue (`holdWork`): a quit the guard holds closes
// the OCR window while the window saves, and the queue would otherwise start its next task into
// that gap, only for `will-quit` to cancel it. Keep open in either dialog releases it
// (`releaseWork`). `holdQueueOnQuit` holds it at every un-prevented `before-quit` too.
//
// Every quit closes the window before `will-quit` (File → Exit, Ctrl+Q, Cmd+Q, Dock Quit), and an X
// quits only after the window has closed (on Windows and Linux the main window's `closed` starts the
// quit, `lifecycle.onMainWindowClosed`, #910). `will-quit` is where the lock starts
// (`performShutdown` → `beginLock`), so a save this guard waits for always lands before the lock.
// A close that came from a quit (`before-quit` fired first) quits again after the save: the
// prevented close cancelled that quit, and on macOS the app would otherwise stay open with no
// window. The Windows `session-end`, macOS `powerMonitor 'shutdown'`, POSIX signal (Linux and
// macOS, #964, #977), Linux `quit` (#964) and `uncaughtException` paths stay synchronous
// (`shutdown.ts`): the process ends, nothing can wait there.
//
// App-update T7.1 part B (docs/app-updates.md §5.4 "`busy` and the token", "Order before the lock"; §5.8
// UPD-RESTART-TASK-RUNNING, UPD-RESTART-UNSAVED): "Restart and update" asks the same two questions before it mints its
// `confirm` token, through this guard's own closures with the update's labels (`askTasksBeforeUpdate`,
// `saveBeforeUpdate`, handed to the update service by `handoffQuestionsFor`): "Let it finish first" and "Cancel the
// update" abort, and so does anything that keeps main from asking (a lock that begins meanwhile, a quit asked during the
// question, a dialog that fails). The update's question holds no queue. The quit a redeemed `confirm` starts runs through
// the guard as a quit-started close (`quitForUpdate`, started by `guardFirstQuit`): no question of its own, the queue
// held, the close's own save; its Keep open calls the hand-off off (rulings Q8).
//
// Electron-free like `createAppLifecycleHandlers` (`index.ts` cannot be imported under vitest):
// the window, `ipcMain`, the dialog and the copy are injected, and `tests/unit/close-guard.test.ts`
// drives all three factories with fakes.

/**
 * How long main waits for the window's answer. Longer than the window's own bounds (the review
 * store's `REVIEW_LOCK_FLUSH_BOUND_MS`, 6 s, inside the bridge's `BEFORE_CLOSE_SAVE_BOUND_MS`,
 * 6.5 s), so a write that hangs is answered by the window itself ("unsaved") before main gives up,
 * with more than a second to spare for a minimized window whose timers are throttled (review round
 * 2). Main gives up only on a window that does not answer at all (hung JavaScript), and then closes,
 * because it cannot know what is unsaved.
 */
export const CLOSE_SAVE_BOUND_MS = 8_000

/** The user's answer to "Some review changes could not be saved." */
export type UnsavedCloseChoice = 'retry' | 'keep' | 'close'

/** #935: what a quitting close would stop — an OCR run, a document translation, or more than one such task. */
export type StoppingWork = 'ocr' | 'translation' | 'several'

/** The user's answer to "A document task is not finished yet." */
export type StopWorkChoice = 'keep' | 'close'

/** Whose labels a dialog shows: the close's own, or the update's (app-update T7.1 part B: "Restart and update"). The
 *  buttons keep their places and their answers: the update's "Let it finish first" and "Cancel the update" stand where
 *  Keep open stands, its "Update anyway" where Close anyway stands. T7.5b part B (record §6.10 "The order"; T8.C's deck
 *  §3.2): "Go back"'s (`{ goBackTo }`), the update's places and answers, its texts naming the version it goes back to and
 *  "Go back anyway" in "Update anyway"'s place. */
export type DialogLabels = 'close' | 'update' | HandoffQuestionAbout

/** The word set of a label set: "Go back"'s for a `{ goBackTo }`. */
type WordSet = 'close' | 'update' | 'goBack'
const wordSetOf = (labels: DialogLabels): WordSet => (typeof labels === 'string' ? labels : 'goBack')
/** The texts' placeholders: "Go back"'s name the version it goes back to. */
const paramsOf = (labels: DialogLabels): MessageParams | undefined =>
  typeof labels === 'string' ? undefined : { version: labels.goBackTo }

/** A belt: `listActiveDocTasks()` already lists only running and queued tasks (review N-1). */
const NOT_ACTIVE: ReadonlySet<DocTaskStatus['state']> = new Set(['done', 'failed', 'cancelled'])

/**
 * #935: the tasks a quit would stop that the close asks about, from `listActiveDocTasks()`: the OCR runs and document
 * translations that are running or waiting. They are user-started, run for minutes and keep nothing when stopped. A deep
 * index, an extract pass, a summary, a comparison or a categorization is not asked about (a deep index often starts by
 * itself after an import, and it resumes from its cache). The update names them by id (part B).
 */
export function stoppingTasksFrom(tasks: readonly DocTaskStatus[]): DocTaskStatus[] {
  return tasks.filter((task) => (task.kind === 'ocr' || task.kind === 'translation') && !NOT_ACTIVE.has(task.state))
}

/** #935: what those tasks are, for the question's text (`stoppingTasksFrom`). Null when there is nothing to ask. */
export function stoppingWorkFrom(tasks: readonly DocTaskStatus[]): StoppingWork | null {
  const asked = stoppingTasksFrom(tasks)
  if (asked.length === 0) return null
  if (asked.length > 1) return 'several'
  return asked[0]!.kind === 'ocr' ? 'ocr' : 'translation'
}

/** The subset of Electron's window `close` event the guard uses. */
export interface CloseEventLike {
  preventDefault(): void
}

/** Content-free log lines only: the kind of outcome, never what was being saved. */
export interface CloseGuardLog {
  info(message: string, meta?: unknown): void
  warn(message: string, meta?: unknown): void
}

export interface CloseGuardDeps {
  /** Ask the window to save; its answer, or null when it gave none (bound, crash, still loading). */
  askWindowToSave(): Promise<SaveBeforeCloseResult | null>
  /** The native "could not be saved" dialog (`createUnsavedCloseConfirm`): the close asks with its own labels (no
   *  argument), the update's save with `'update'` (part B). */
  confirmUnsaved(labels?: DialogLabels): Promise<UnsavedCloseChoice>
  /** `win.close()`: Electron emits `close` again, and the guard lets that one through. */
  closeWindow(): void
  /** `app.quit()`. */
  quit(): void
  /** Read and clear the app-level "a quit was asked" flag (`before-quit`). */
  consumeQuitRequest(): boolean
  /** `lifecycle.isShuttingDown()`: a quit teardown or a session-end lock has begun. */
  isShuttingDown(): boolean
  log: CloseGuardLog
  // The #935/#936 deps below are optional with "no work" defaults here; `createMainWindowCloseGuard` requires them.
  /**
   * #935: this window's close ends the app (Windows and Linux, #910: `platform !== 'darwin'`). Default false: no
   * question and no hold for a plain close (the macOS red button leaves the app and its tasks running).
   */
  closeQuits?: boolean
  /** #935: the document work a quit would stop right now (`stoppingWorkFrom`), or null. Default: none. */
  stoppingWork?(): StoppingWork | null
  /**
   * #935: the native "A document task is not finished yet." dialog (`createStopWorkConfirm`). `signal` closes it (review
   * SF-1: a quit asked while it is up); the guard then reads the answer as Close anyway, whatever the dialog says (the
   * update's question, `labels` `'update'`, as aborted).
   */
  confirmStopWork?(work: StoppingWork, signal: AbortSignal, labels?: DialogLabels): Promise<StopWorkChoice>
  /** Part B: the document tasks running or waiting now (`listActiveDocTasks()`), which the update's question names by
   *  id. Default: none. */
  activeTasks?(): readonly DocTaskStatus[]
  /**
   * #935 review SF-1: call `listener` on every quit asked from now on (`before-quit`), and at once when one is already
   * pending; returns the unsubscribe. `QuitRequests.onRequest`. Default: no quit is ever seen.
   */
  onQuitRequest?(listener: () => void): () => void
  /** #936: start no new document task: a close that quits is under way (`DocTaskManager.holdQueueForQuit`). */
  holdWork?(): void
  /** #936: the quit was called off: the document-task queue goes on (`DocTaskManager.releaseQueueHold`). */
  releaseWork?(): void
}

export interface CloseGuard {
  /** The main window's `close` listener. */
  onClose(event: CloseEventLike): void
  /**
   * #910 (macOS): did this guard let the window's close go through as part of a quit (⌘Q, Dock Quit: a quit asked
   * before or during the save, which the guard then re-ran)? Read at the window's `closed`; false for a plain close.
   */
  closedForQuit(): boolean
  /**
   * App-update T7.1 part B: #935's question as "Restart and update" asks it (record §5.4 "Order before the lock"): on
   * every system (the update ends the app), only while an OCR run or a document translation runs or waits, with the
   * update's labels. "Update anyway": go on, naming the tasks it would stop (their ids); nothing to ask: go on, naming
   * none. "Let it finish first", a quit asked meanwhile (review SF-1), a lock that begins meanwhile, or a question that
   * cannot be asked (the task list or the dialog fails): aborted. The document-task queue is never held. T7.5b part B:
   * told what it is about (`about`, a `back` call), it asks with "Go back"'s labels.
   */
  askTasksBeforeUpdate(about?: HandoffQuestionAbout): Promise<HandoffTasksAnswer>
  /**
   * Part B: #888's save as "Restart and update" asks it: the window is asked to save as a close asks it; nothing unsaved,
   * or no answer from the window, goes on with no dialog; a change it could not save asks with the update's labels (Try
   * again saves again, "Cancel the update" aborts, "Update anyway" goes on). A lock that begins meanwhile, or a dialog
   * that fails, aborts. T7.5b part B: told what it is about (`about`), its dialog has "Go back"'s labels.
   */
  saveBeforeUpdate(about?: HandoffQuestionAbout): Promise<HandoffGoOn>
  /**
   * Part B (rulings Q8; record §5.4 "The quit after `confirm` asks no question of its own; its close saves as every
   * close does (#888)"): the quit a redeemed `confirm` starts, run through this guard as a quit-started close
   * (`app.quit()`: no #935 question, the queue held, the close's own save). Keep open cancels that quit: `calledOff` is
   * called once, and the queue is released as for every kept quit. A close that goes through goes on to `will-quit`.
   */
  quitForUpdate(calledOff: () => void): void
}

/** Resolves in a later macrotask (after the current event and every microtask it queued). */
const nextTask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

/**
 * One guard per window (a macOS `activate` window gets a fresh one). `open` → the first close is
 * prevented and the save starts (`saving`); any close during it is prevented and ignored, so a
 * second X click or a quit asked meanwhile closes nothing twice; the guard's own close
 * (`closing`) goes through. Keep open returns to `open`, so the next close asks again.
 *
 * #935/#936: for a close that will quit and that no quit started, the running-task question
 * (when there is one) comes first, then the queue hold, then the save. Keep open on the task
 * question skips the save and the hold; Keep open on the unsaved question releases the hold.
 */
export function createCloseGuard(deps: CloseGuardDeps): CloseGuard {
  let phase: 'open' | 'saving' | 'closing' = 'open'
  /** The close the guard let through was for a quit (`closedForQuit`). */
  let closingForQuit = false
  const closeQuits = deps.closeQuits === true
  /** The answer, or null for a request that throws or rejects (review round 2). */
  const askSafely = (): Promise<SaveBeforeCloseResult | null> => {
    try {
      return deps.askWindowToSave().catch(() => null)
    } catch {
      return Promise.resolve(null)
    }
  }
  /** Part B: the update's quit is under way (`quitForUpdate`): what its Keep open calls, once. */
  let updateQuitOff: (() => void) | null = null
  /**
   * #935: the user's answer, or why there is none: `quit` for a quit asked while the question was up (or already
   * pending: then nothing is asked), `failed` for a question that throws or rejects. A guard with no dialog maker, or
   * one that answers nothing, closes for the close and keeps for the update (part B: main cannot ask, so the update does
   * not go on; record §5.4 "What else aborts"). Review SF-1: an explicit quit never asks (owner call G-1), so a quit
   * asked while the question is up (Ctrl+Q on Linux, ⌘Q on macOS) closes the dialog: that quit has already closed the
   * OCR window, and swallowing it would leave the quit waiting on someone to answer. (A POSIX signal, on Linux or macOS,
   * never gets here: it locks the workspace and ends the app at once, #964, #977.)
   */
  const askStop = async (work: StoppingWork, labels: DialogLabels): Promise<StopWorkChoice | 'quit' | 'failed'> => {
    const quitAsked = new AbortController()
    let unsubscribe: () => void = () => undefined
    try {
      unsubscribe = deps.onQuitRequest?.(() => quitAsked.abort()) ?? unsubscribe
      const answer = quitAsked.signal.aborted
        ? 'close' // a quit was already pending: nothing to ask
        : ((await deps.confirmStopWork?.(work, quitAsked.signal, labels)) ?? (labels !== 'close' ? 'keep' : 'close'))
      return quitAsked.signal.aborted ? 'quit' : answer
    } catch (err) {
      deps.log.warn(labels !== 'close' ? 'update: the running-task question failed; not updating' : 'close: the running-task question failed; closing', {
        error: String(err)
      })
      return 'failed'
    } finally {
      unsubscribe()
    }
  }
  /** #935 for the close: a quit asked meanwhile counts as Close anyway, and a question that fails closes (as #888's
   *  dialog does); the save still runs. */
  const askStopSafely = async (work: StoppingWork): Promise<StopWorkChoice> => {
    const answer = await askStop(work, 'close')
    if (answer === 'quit') {
      deps.log.info('close: a quit was asked during the running-task question; closing')
      return 'close'
    }
    return answer === 'failed' ? 'close' : answer
  }
  /** Part B: a Keep open cancelled the update's quit: the hand-off is called off, once. */
  const callUpdateQuitOff = (): void => {
    const off = updateQuitOff
    updateQuitOff = null
    if (off === null) return
    try {
      off()
    } catch (err) {
      deps.log.warn('close: calling the update off failed', { error: String(err) })
    }
  }
  /** #935: the work this close would stop and that it asks about; never for a close a quit started. */
  const workToAskAbout = (fromQuit: boolean): StoppingWork | null => {
    if (fromQuit || !closeQuits) return null
    try {
      return deps.stoppingWork?.() ?? null
    } catch (err) {
      deps.log.warn('close: could not read the running document tasks; not asking', { error: String(err) })
      return null
    }
  }
  /** #936: a hook that throws must not cost the save. */
  const queueHook = (hook: (() => void) | undefined, what: string): void => {
    try {
      hook?.()
    } catch (err) {
      deps.log.warn(`close: could not ${what} the document-task queue`, { error: String(err) })
    }
  }
  /** The #888 save: ask the window, and ask the user about a change it could not save. Keep open or close. */
  const saveBeforeClosing = async (): Promise<'close' | 'keep'> => {
    for (;;) {
      const answer = await askSafely()
      // Every outcome (the dialog, the close, a quit) waits for a later task (code review round
      // 3). An answer can be there at once (a window gone, crashed or still loading, a request
      // that throws), and Electron drains the microtask queue before it reads this `close`
      // event's preventDefault: a close started in a microtask would run inside that event.
      await nextTask()
      if (answer === null) {
        deps.log.warn('close: the window gave no answer to the save request; closing')
        return 'close'
      }
      if (!answer.unsaved) return 'close'
      // A lock that began meanwhile (a session end, review round 2) refused the write: Try
      // again cannot succeed, and the system is shutting down. Close without asking.
      if (deps.isShuttingDown()) {
        deps.log.info('close: a lock began during the save; closing without asking')
        return 'close'
      }
      const asked = await deps.confirmUnsaved()
      deps.log.info('close: a change could not be saved', { choice: asked })
      if (deps.isShuttingDown()) return 'close' // the lock began while the dialog was up: close
      if (asked !== 'retry') return asked
    }
  }
  /**
   * Part B: #935's question for the update (`CloseGuard.askTasksBeforeUpdate`). A lock "begins" when the lock flag turns
   * true during the call: a session-end lock the app survived (the flag already true, its unlock screen) is none.
   */
  const askTasksBeforeUpdate = async (about?: HandoffQuestionAbout): Promise<HandoffTasksAnswer> => {
    const lockBefore = deps.isShuttingDown()
    let tasks: DocTaskStatus[]
    try {
      tasks = stoppingTasksFrom(deps.activeTasks?.() ?? [])
    } catch (err) {
      deps.log.warn('update: could not read the running document tasks; not updating', { error: String(err) })
      return UPDATE_ABORTED
    }
    const work = stoppingWorkFrom(tasks)
    if (work === null) return NOTHING_NAMED
    const asked = await askStop(work, about ?? 'update')
    deps.log.info('update: document work would stop', { work, choice: asked })
    if (!lockBefore && deps.isShuttingDown()) {
      deps.log.info('update: a lock began during the running-task question; not updating')
      return UPDATE_ABORTED
    }
    if (asked === 'quit') deps.log.info('update: a quit was asked during the running-task question; not updating')
    return asked === 'close' ? { kind: 'go-on', agreed: tasks.map((task) => task.jobId) } : UPDATE_ABORTED
  }
  /** Part B: #888's save for the update (`CloseGuard.saveBeforeUpdate`), the close's request and dialog. */
  const saveBeforeUpdate = async (about?: HandoffQuestionAbout): Promise<HandoffGoOn> => {
    const lockBefore = deps.isShuttingDown()
    const lockBegan = (): boolean => !lockBefore && deps.isShuttingDown()
    for (;;) {
      const answer = await askSafely()
      if (lockBegan()) {
        deps.log.info('update: a lock began during the save; not updating')
        return 'aborted'
      }
      if (answer === null) {
        deps.log.warn('update: the window gave no answer to the save request; going on')
        return 'go-on'
      }
      if (!answer.unsaved) return 'go-on'
      const asked = await deps.confirmUnsaved(about ?? 'update')
      deps.log.info('update: a change could not be saved', { choice: asked })
      if (lockBegan()) {
        deps.log.info('update: a lock began while the unsaved-changes question was up; not updating')
        return 'aborted'
      }
      if (asked === 'keep') return 'aborted'
      if (asked === 'close') return 'go-on'
      if (asked !== 'retry') {
        deps.log.warn('update: the unsaved-changes question gave no known answer; not updating', { choice: String(asked) })
        return 'aborted'
      }
    }
  }
  return {
    onClose(event: CloseEventLike): void {
      // Our own close, or a lock already ran (session end, a quit teardown): nothing to wait for.
      if (phase === 'closing' || deps.isShuttingDown()) return
      event.preventDefault()
      if (phase === 'saving') return // a second click (or a quit) while saving: the save decides
      phase = 'saving'
      // A quit that reached this close is cancelled by the preventDefault above: remember it.
      let fromQuit = deps.consumeQuitRequest()
      void (async () => {
        let choice: 'close' | 'keep' = 'close'
        /** #936: this close took the queue hold. */
        let holding = false
        try {
          // #935: ask before stopping an OCR run or a document translation. Like every outcome, the
          // dialog waits for a later task: it must never open inside this `close` event.
          const work = workToAskAbout(fromQuit)
          let save = true
          if (work !== null) {
            await nextTask()
            const asked = await askStopSafely(work)
            deps.log.info('close: document work would stop', { work, choice: asked })
            if (deps.isShuttingDown()) {
              // A lock began while the dialog was up (a session end): close without the save, as the
              // unsaved dialog's rule does.
              deps.log.info('close: a lock began during the running-task question; closing')
              save = false
            } else if (asked === 'keep') {
              choice = 'keep'
            }
          }
          if (choice === 'close') {
            // #936: committed to a close that quits: nothing new starts in the queue from here on. With
            // nothing to ask this runs inside the `close` event, deliberately: on a quit the OCR window's
            // `destroyed` comes 3-6 ms later (research B §#936.4), and the hold must come first.
            if (fromQuit || closeQuits) {
              queueHook(deps.holdWork, 'hold')
              holding = true
            }
            if (save) choice = await saveBeforeClosing()
          }
        } catch (err) {
          // Never leave the guard in `saving`: the window could not be closed at all any more.
          deps.log.warn('close: the save before closing failed; closing', { error: String(err) })
        }
        fromQuit = deps.consumeQuitRequest() || fromQuit // a quit asked while saving
        if (choice === 'keep') {
          phase = 'open' // the window stays, and so does the quit's cancellation
          // #936: the quit is off (this close's own, or one asked meanwhile): the queue goes on.
          if (holding || fromQuit) queueHook(deps.releaseWork, 'release')
          // Part B (rulings Q8): that quit was the update's: the hand-off is called off.
          callUpdateQuitOff()
          return
        }
        phase = 'closing'
        closingForQuit = fromQuit
        try {
          if (fromQuit) deps.quit()
          else deps.closeWindow()
        } catch (err) {
          deps.log.warn('close: closing the window failed', { error: String(err) })
        }
      })()
    },
    closedForQuit: () => closingForQuit,
    askTasksBeforeUpdate,
    saveBeforeUpdate,
    quitForUpdate(calledOff: () => void): void {
      updateQuitOff = calledOff
      try {
        deps.quit()
      } catch (err) {
        updateQuitOff = null // no quit began: nothing for a Keep open to call off
        throw err
      }
    }
  }
}

/** #935's answers for the update: nothing to ask (nothing named), and aborted. */
const NOTHING_NAMED: HandoffTasksAnswer = Object.freeze({ kind: 'go-on', agreed: Object.freeze([]) })
const UPDATE_ABORTED: HandoffTasksAnswer = Object.freeze({ kind: 'aborted' })

/** The `ipcMain` surface the save request uses (the reply is a one-way `send`, like `perf:mark`). */
export interface SaveReplyIpc {
  on(channel: string, listener: (event: { sender: unknown }, payload: unknown) => void): unknown
  removeListener(channel: string, listener: (event: { sender: unknown }, payload: unknown) => void): unknown
}

/** The main window's `webContents` surface the save request uses. */
export interface SaveRequestWebContents {
  send(channel: string, ...args: unknown[]): void
  isDestroyed(): boolean
  isCrashed(): boolean
  isLoading(): boolean
  on(event: 'render-process-gone', listener: () => void): unknown
  removeListener(event: 'render-process-gone', listener: () => void): unknown
}

export interface WindowSaveRequestDeps {
  ipc: SaveReplyIpc
  webContents: SaveRequestWebContents
  /** Defaults to `CLOSE_SAVE_BOUND_MS`. */
  boundMs?: number
}

/**
 * `askWindowToSave` for one window. Each ask sends a fresh request id and accepts exactly one
 * reply: from THIS window's `webContents` (the rasterizer's identity check, `ocr/rasterizer.ts`)
 * carrying that id (an answer to an earlier ask that came after its bound is not this answer).
 * The channel is not behind `guardedHandle`: it is a one-way `send`, and it must answer while
 * the workspace is locked too (there is nothing to save then). Null at once for a window that is
 * gone, crashed or still loading (nothing could be edited yet, and nobody would answer), when the
 * renderer process goes away mid-ask, and at the bound. Every exit removes both listeners.
 * A reply that does not say `unsaved: false` counts as unsaved: the user is asked, never skipped.
 */
export function createWindowSaveRequest(deps: WindowSaveRequestDeps): () => Promise<SaveBeforeCloseResult | null> {
  const wc = deps.webContents
  let lastRequestId = 0
  return () =>
    new Promise<SaveBeforeCloseResult | null>((resolve) => {
      // `isLoading()` fails open on purpose: the renderer has no subframes, so it is true only during
      // the first load or a reload (measured on Electron 43.8.6: until `did-stop-loading`, about 1 ms
      // after `loadURL()` resolves), when the page holds nothing unsaved and nobody would answer.
      if (wc.isDestroyed() || wc.isCrashed() || wc.isLoading()) {
        resolve(null)
        return
      }
      const requestId = ++lastRequestId
      let timer: ReturnType<typeof setTimeout> | null = null
      const settle = (answer: SaveBeforeCloseResult | null): void => {
        if (timer !== null) clearTimeout(timer)
        timer = null
        deps.ipc.removeListener(IPC.saveBeforeCloseDone, onReply)
        try {
          wc.removeListener('render-process-gone', onGone)
        } catch {
          /* a destroyed webContents: nothing left to listen to */
        }
        resolve(answer)
      }
      const onReply = (event: { sender: unknown }, payload: unknown): void => {
        if (event?.sender !== wc) return
        const reply = payload as { requestId?: unknown; unsaved?: unknown } | null | undefined
        if (reply?.requestId !== requestId) return
        settle({ unsaved: reply.unsaved !== false })
      }
      const onGone = (): void => settle(null)
      deps.ipc.on(IPC.saveBeforeCloseDone, onReply)
      wc.on('render-process-gone', onGone)
      timer = setTimeout(() => settle(null), deps.boundMs ?? CLOSE_SAVE_BOUND_MS)
      try {
        wc.send(EVENTS.saveBeforeClose, requestId)
      } catch {
        settle(null)
      }
    })
}

/** The main window's surface the dialog uses. */
export type ConfirmWindow = Pick<BrowserWindow, 'isDestroyed' | 'isMinimized' | 'restore' | 'show' | 'focus'>

/** What both close dialogs use: the unsaved question and the running-task question (#935). */
export interface UnsavedCloseConfirmDeps {
  dialog: Pick<Dialog, 'showMessageBox'>
  window: ConfirmWindow
  /** Main-side copy (`tMain`), in the user's interface language. */
  t: (key: MessageKey, params?: MessageParams) => string
  log: CloseGuardLog
}

/** Button order in the dialog: the index is the dialog's `response`. */
const TRY_AGAIN = 0
const KEEP_OPEN = 1
const CLOSE_ANYWAY = 2

/**
 * Both close dialogs: modal to the window (the `external-open.ts` precedent), after a minimized
 * window is restored and brought to the front, so a close from the taskbar never waits on a dialog
 * the user cannot see. The dialog's `response`.
 */
async function askModal(deps: UnsavedCloseConfirmDeps, options: MessageBoxOptions): Promise<number> {
  const win = deps.window
  const live = !win.isDestroyed()
  if (live) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  const { response } = live
    ? await deps.dialog.showMessageBox(win as BrowserWindow, options)
    : await deps.dialog.showMessageBox(options)
  return response
}

/** What a dialog says beyond its title and message, by label set: the detail's texts (one paragraph each, a blank line
 *  between: the deck's layout for the update) and its Keep open and Close anyway buttons. */
interface DialogWords {
  readonly detail: readonly MessageKey[]
  readonly keep: MessageKey
  readonly go: MessageKey
}

/** The unsaved question's words (part B: the update's are record §5.8 UPD-RESTART-UNSAVED's). */
const UNSAVED_WORDS: Readonly<Record<WordSet, DialogWords>> = {
  close: { detail: ['main.dialog.unsavedReview.detail'], keep: 'main.dialog.unsavedReview.keepOpen', go: 'main.dialog.unsavedReview.closeAnyway' },
  update: { detail: ['updates.restart.unsaved.text', 'updates.restart.unsaved.help'], keep: 'updates.restart.unsaved.cancel', go: 'updates.restart.unsaved.proceed' },
  // T7.5b part B (T8.C's deck §3.2): P7's "Not now" stays; "Go back anyway" in "Update anyway"'s place.
  goBack: { detail: ['updates.goBack.unsaved.text', 'updates.goBack.unsaved.help'], keep: 'updates.restart.unsaved.cancel', go: 'updates.goBack.proceed' }
}

const detailOf = (deps: UnsavedCloseConfirmDeps, keys: readonly MessageKey[], params?: MessageParams): string =>
  keys.map((key) => deps.t(key, params)).join('\n\n')

/**
 * The native "Some review changes could not be saved." dialog (`askModal`): Try again is the
 * default (Enter), Keep open is the Esc button (`cancelId`, also what closing the dialog answers),
 * Close anyway is never the default; plain buttons (`noLink`). A dialog that fails closes, as a
 * window that gives no answer does: main cannot ask, so it falls back to the close.
 * Part B: with the update's labels (`'update'`), the same title, message, Try again and places, the update's text and
 * help, "Cancel the update" and "Update anyway"; a dialog that fails then keeps everything (the update does not go on).
 */
export function createUnsavedCloseConfirm(deps: UnsavedCloseConfirmDeps): (labels?: DialogLabels) => Promise<UnsavedCloseChoice> {
  return async (labels = 'close') => {
    const words = UNSAVED_WORDS[wordSetOf(labels)]
    try {
      const response = await askModal(deps, {
        type: 'warning',
        title: deps.t('main.dialog.unsavedReview.title'),
        message: deps.t('main.dialog.unsavedReview.message'),
        detail: detailOf(deps, words.detail, paramsOf(labels)),
        buttons: [deps.t('main.dialog.unsavedReview.tryAgain'), deps.t(words.keep), deps.t(words.go)],
        defaultId: TRY_AGAIN,
        cancelId: KEEP_OPEN,
        noLink: true
      })
      if (response === TRY_AGAIN) return 'retry'
      if (response === CLOSE_ANYWAY) return 'close'
      return 'keep'
    } catch (err) {
      if (labels !== 'close') {
        deps.log.warn('update: the unsaved-changes dialog failed; not updating', { error: String(err) })
        return 'keep'
      }
      deps.log.warn('close: the unsaved-changes dialog failed; closing', { error: String(err) })
      return 'close'
    }
  }
}

/** The running-task dialog's buttons, in order: the index is the dialog's `response`. */
const STOP_KEEP_OPEN = 0
const STOP_CLOSE_ANYWAY = 1

/** #935: what the dialog says each kind of work loses, and its buttons, by label set (part B: the update's are record
 *  §5.8 UPD-RESTART-TASK-RUNNING's: the text for the work, then the help). */
const STOP_WORK_WORDS: Readonly<Record<WordSet, Readonly<Record<StoppingWork, DialogWords>>>> = {
  close: {
    ocr: { detail: ['main.dialog.taskRunning.detailOcr'], keep: 'main.dialog.taskRunning.keepOpen', go: 'main.dialog.taskRunning.closeAnyway' },
    translation: { detail: ['main.dialog.taskRunning.detailTranslation'], keep: 'main.dialog.taskRunning.keepOpen', go: 'main.dialog.taskRunning.closeAnyway' },
    several: { detail: ['main.dialog.taskRunning.detailSeveral'], keep: 'main.dialog.taskRunning.keepOpen', go: 'main.dialog.taskRunning.closeAnyway' }
  },
  update: {
    ocr: { detail: ['updates.restart.taskRunning.text.ocr', 'updates.restart.taskRunning.help'], keep: 'updates.restart.taskRunning.wait', go: 'updates.restart.taskRunning.proceed' },
    translation: { detail: ['updates.restart.taskRunning.text.translation', 'updates.restart.taskRunning.help'], keep: 'updates.restart.taskRunning.wait', go: 'updates.restart.taskRunning.proceed' },
    several: { detail: ['updates.restart.taskRunning.text.several', 'updates.restart.taskRunning.help'], keep: 'updates.restart.taskRunning.wait', go: 'updates.restart.taskRunning.proceed' }
  },
  // T7.5b part B (T8.C's deck §3.2): P7's "Let it finish first" stays; "Go back anyway" in "Update anyway"'s place.
  goBack: {
    ocr: { detail: ['updates.goBack.taskRunning.text.ocr', 'updates.goBack.taskRunning.help'], keep: 'updates.restart.taskRunning.wait', go: 'updates.goBack.proceed' },
    translation: { detail: ['updates.goBack.taskRunning.text.translation', 'updates.goBack.taskRunning.help'], keep: 'updates.restart.taskRunning.wait', go: 'updates.goBack.proceed' },
    several: { detail: ['updates.goBack.taskRunning.text.several', 'updates.goBack.taskRunning.help'], keep: 'updates.restart.taskRunning.wait', go: 'updates.goBack.proceed' }
  }
}

/**
 * #935: the native "A document task is not finished yet." dialog (`askModal`, the unsaved
 * dialog's posture): Keep open is the default (Enter) and the Esc button (`cancelId`, also what
 * closing the dialog answers), Close anyway is never the default; plain buttons (`noLink`); the
 * detail says what the work loses, with no count (no plural forms). A dialog that fails closes
 * (#888's rule: main cannot ask, so it falls back to the close).
 * Part B: with the update's labels (`'update'`), the same title, message and places, the update's text and help, "Let it
 * finish first" and "Update anyway"; a dialog that fails then keeps everything (the update does not go on).
 */
export function createStopWorkConfirm(
  deps: UnsavedCloseConfirmDeps
): (work: StoppingWork, signal?: AbortSignal, labels?: DialogLabels) => Promise<StopWorkChoice> {
  return async (work, signal, labels = 'close') => {
    const words = STOP_WORK_WORDS[wordSetOf(labels)][work]
    try {
      const response = await askModal(deps, {
        type: 'warning',
        title: deps.t('main.dialog.taskRunning.title'),
        message: deps.t('main.dialog.taskRunning.message'),
        detail: detailOf(deps, words.detail, paramsOf(labels)),
        buttons: [deps.t(words.keep), deps.t(words.go)],
        defaultId: STOP_KEEP_OPEN,
        cancelId: STOP_KEEP_OPEN,
        noLink: true,
        // Review SF-1: the guard closes it when a quit is asked (Electron answers it as cancelled: `cancelId`).
        ...(signal ? { signal } : {})
      })
      return response === STOP_CLOSE_ANYWAY ? 'close' : 'keep'
    } catch (err) {
      if (labels !== 'close') {
        deps.log.warn('update: the running-task dialog failed; not updating', { error: String(err) })
        return 'keep'
      }
      deps.log.warn('close: the running-task dialog failed; closing', { error: String(err) })
      return 'close'
    }
  }
}

/** The app-level "a quit was asked" flag the guards read (`app.on('before-quit')`). */
export interface QuitRequests {
  /** Was a quit asked since the last read? Reading clears it. */
  consume(): boolean
  /**
   * #935 review SF-1: call `listener` on every quit asked from now on, and at once when one is pending (asked and not
   * read yet). Reading nothing, clearing nothing. Returns the unsubscribe.
   */
  onRequest(listener: () => void): () => void
}

/**
 * Records every quit (File → Exit, Ctrl+Q, Cmd+Q, Dock Quit), and tells `onRequest` listeners (the
 * running-task question, review SF-1): each fires `before-quit` before it
 * closes the windows. The quit an X starts on Windows and Linux (#910) fires it only after the main
 * window has closed, so no guard reads it. One per app (`index.ts`, module scope); every main
 * window's guard reads it. The print harness has its own `before-quit` hook (`print-pdf.ts`).
 */
export function trackQuitRequests(app: { on(event: 'before-quit', listener: () => void): unknown }): QuitRequests {
  let asked = false
  const listeners = new Set<() => void>()
  app.on('before-quit', () => {
    asked = true
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        /* a listener that throws must not stop the others, nor the quit */
      }
    }
  })
  return {
    consume: () => {
      const was = asked
      asked = false
      return was
    },
    onRequest: (listener) => {
      listeners.add(listener)
      if (asked) listener()
      return () => void listeners.delete(listener)
    }
  }
}

/** The `before-quit` event's surface `holdQueueOnQuit` reads (Electron sets `defaultPrevented`). */
export interface BeforeQuitEventLike {
  readonly defaultPrevented?: boolean
}

/**
 * #936, the belt: every `before-quit` nobody prevented holds the document-task queue, so a quit no
 * guard holds (macOS ⌘Q with no window) or one asked while a guard is already saving (the red
 * button, then ⌘Q) starts no new task either. One-way: only a guard's Keep open and a successful unlock
 * release the hold (the places a begun quit is called off), and `will-quit` cancels every task anyway. Nothing
 * prevents `before-quit` today; a quit that is prevented never begins, so it holds nothing.
 */
export function holdQueueOnQuit(
  app: { on(event: 'before-quit', listener: (event: BeforeQuitEventLike) => void): unknown },
  holdWork: () => void
): void {
  app.on('before-quit', (event) => {
    if (event?.defaultPrevented !== true) holdWork()
  })
}

/** The main window's surface the composed guard uses. */
export type MainCloseWindow = ConfirmWindow & { close(): void; webContents: SaveRequestWebContents }

export interface MainWindowCloseGuardDeps {
  window: MainCloseWindow
  app: { quit(): void }
  ipc: SaveReplyIpc
  dialog: Pick<Dialog, 'showMessageBox'>
  t: (key: MessageKey, params?: MessageParams) => string
  quitRequests: QuitRequests
  /** `lifecycle.isShuttingDown()`. */
  isShuttingDown(): boolean
  /** `process.platform`: on every platform but macOS the window's close ends the app (#910, #935). */
  platform: string
  /** #935: `DocTaskManager.listActiveDocTasks()` (none while the backend is not up). */
  listActiveDocTasks(): readonly DocTaskStatus[]
  /** #936: `DocTaskManager.holdQueueForQuit()`. */
  holdWork(): void
  /** #936: `DocTaskManager.releaseQueueHold()`. */
  releaseWork(): void
  log: CloseGuardLog
}

/**
 * The guard `index.ts` gives every main window: the save request over `ipcMain` and the window's
 * own `webContents`, both dialogs modal to it, `win.close()` for an X, `app.quit()` again for a close
 * a quit started, the app-level quit flag, the lifecycle's lock flag, and the document-task queue
 * (#935, #936). Composed here, not in `index.ts`, so the wiring itself is driven by a test (review
 * round 2, S4).
 */
export function createMainWindowCloseGuard(deps: MainWindowCloseGuardDeps): CloseGuard {
  const win = deps.window
  const dialogDeps: UnsavedCloseConfirmDeps = { dialog: deps.dialog, window: win, t: deps.t, log: deps.log }
  return createCloseGuard({
    askWindowToSave: createWindowSaveRequest({ ipc: deps.ipc, webContents: win.webContents }),
    confirmUnsaved: createUnsavedCloseConfirm(dialogDeps),
    closeWindow: () => {
      if (!win.isDestroyed()) win.close()
    },
    quit: () => deps.app.quit(),
    consumeQuitRequest: () => deps.quitRequests.consume(),
    onQuitRequest: (listener) => deps.quitRequests.onRequest(listener),
    isShuttingDown: () => deps.isShuttingDown(),
    closeQuits: deps.platform !== 'darwin',
    stoppingWork: () => stoppingWorkFrom(deps.listActiveDocTasks()),
    confirmStopWork: createStopWorkConfirm(dialogDeps),
    activeTasks: () => deps.listActiveDocTasks(),
    holdWork: () => deps.holdWork(),
    releaseWork: () => deps.releaseWork(),
    log: deps.log
  })
}

/** What `handoffQuestionsFor` is handed (index.ts). */
export interface HandoffQuestionsDeps {
  /** The current main window's guard, found at each call: null when no window is open or its guard is not found. */
  guard(): CloseGuard | null
  /** `DocTaskManager.listActiveDocTasks()` (none while the backend is not up), for the re-test at `confirm`. */
  listActiveDocTasks(): readonly DocTaskStatus[]
  log: CloseGuardLog
}

/**
 * App-update T7.1 part B (record §5.4 "`busy` and the token", "Order before the lock"; rulings Q2): the questions the
 * update service asks before it mints a `confirm` token, each through the current main window's guard (found at the
 * call): #935's question and #888's save with the update's labels. No window to ask: aborted, with an app.log line (the
 * orchestrator's ruling; an abort writes nothing). The re-test at `confirm` counts a text recognition or a translation
 * running or waiting now that the call's question did not name: the tasks the user agreed to stop ("Update anyway") run
 * on until the quit's teardown stops them (the owner's answer of 2026-12-12); with no question asked, any counts.
 */
export function handoffQuestionsFor(deps: HandoffQuestionsDeps): HandoffQuestions {
  return {
    // T7.5b part B: what a question is about (a `back` call's) is handed on; none, none.
    askTasks: async (about) => {
      const guard = deps.guard()
      if (guard !== null) return about === undefined ? guard.askTasksBeforeUpdate() : guard.askTasksBeforeUpdate(about)
      deps.log.warn('update: no window to ask about the running document tasks; not updating')
      return UPDATE_ABORTED
    },
    saveChanges: async (about) => {
      const guard = deps.guard()
      if (guard !== null) return about === undefined ? guard.saveBeforeUpdate() : guard.saveBeforeUpdate(about)
      deps.log.warn('update: no window to ask to save its changes; not updating')
      return 'aborted'
    },
    tasksRunning: (agreed) => {
      const named = new Set(agreed)
      return stoppingTasksFrom(deps.listActiveDocTasks()).some((task) => !named.has(task.jobId))
    }
  }
}

/**
 * App-update T7.1 part B (rulings Q8; record §5.4: "The quit after `confirm` asks no question of its own; its close saves
 * as every close does (#888)"): how the quit a redeemed `confirm` hands the lifecycle starts (shutdown.ts's
 * `handoffQuitFor`): the current main window's close, through its guard, as a quit-started close (`quitForUpdate`), whose
 * Keep open calls the held hand-off off (both holds: the lifecycle's and the service's); no window open: the app's quit
 * at once. A close that goes through goes on to `will-quit`, where the hand-off runs after the lock.
 */
export function guardFirstQuit(deps: { guard(): CloseGuard | null; quit(): void }): (held: { calledOff(): void }) => void {
  return (held) => {
    const guard = deps.guard()
    if (guard === null) deps.quit()
    else guard.quitForUpdate(() => held.calledOff())
  }
}
