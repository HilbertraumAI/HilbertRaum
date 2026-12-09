import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Progress } from '../../components'
import { useT } from '../../i18n'
import type {
  DiscardStagedAnswer,
  ImportFileAnswer,
  ImportFileArgument,
  ImportWarning,
  UpdatesStatus
} from '@shared/updates/import-types'
import { HELD_BUTTON_CLASS, isKit, useSupportCopyPending } from './SupportCopy'
import { StatusRegion, type Said } from './StatusRegion'
import { UpdateNotice } from './UpdateNotice'
import { buttonPlace, formatDay, oldFileMessage, refusalMessage, warningMessage, type UpdateMessage } from './update-messages'
import {
  followStatus,
  keepUnheldOutcome,
  onUnheldOutcome,
  rememberStagedFacts,
  stagedFactsFor,
  takeUnheldOutcome,
  type ImportOutcome as Outcome
} from './staged-facts'

// The import of an update file and the prepared update (app-update T6.4b; copy deck §3.1, §3.4; docs/app-updates.md
// §3.5, §3.7): the import button, or the one line that stands in its place; a run's state with its progress and Cancel;
// the run's answer; the old-file question with its token; the card of the prepared update with "Don't install this
// update". Settings → Updates uses it, and the lock gate (T6.5).
//
// main owns the run: it goes on when this screen unmounts (a lock unmounts every screen, A14), so every mount reads
// `updates:status` and shows a running run with its Cancel, never a fresh button. While a run, a call of this window or
// the drive check goes, the status is asked again at most every 250 ms (record §3.5 "Progress"). Every rejection of an
// update channel, whatever its text, shows the generic failure and never the error's message: on the start-failure card
// the channels may be missing altogether (record §3.5 "The service and its start").
//
// What a screen reader hears and where the focus goes (T6.9b F1a; T6.8's A1 to A4, review-4 D-1 and D-2, rulings G2 to
// G5): each place has one polite region of its own (`StatusRegion`), empty at rest, and every state and answer of the
// import is said there as a change, in approved texts only; the visible lines and notices carry no live role. The
// import button stays on screen while a run or the old-file question stands, marked disabled (`aria-disabled`, presses
// ignored), so it keeps the focus through the file window and the run (the same button, never a fresh one, ruling G4); a
// control that leaves by its own press hands the focus to it. On the unlock screen (T6.5) one state serves two places:
// the failure banner and the sheet behind the footer link. In the banner the control stands in the banner's box after
// its alert region, never inside it (ruling G2), and offers no primary button (the unlock is the card's one primary).
//
// T6.9b F1b (docs/app-updates.md §3.7, the rows "What a screen reader hears …" and "What an import place keeps across
// screens"): a run's passing states are said only once they have stood PASSING_STATE_MS (F1a's W-1); an answer that
// comes back after its screen is gone is kept for this window (`staged-facts.ts`) and shown by the next import place
// (lens 4 M-4); a discard keeps an open old-file question (m-5); a status read that answers clears a failure a read
// raised (m-4); and the place stands as an element of its own, which takes the focus where no import button stands.
//
// While a "Copy update details for support" call of this window has not answered (T6.10a, `SupportCopy.tsx`), main
// answers an import or a discard `busy`: the import button, the old-file question's "Use this file anyway" and "Don't
// install this update" are disabled, and the drive check's text says why, once, beside the first of them on screen
// (record §3.5 "A second `importFile` while one runs", §3.7; T6.5 rulings Q7).

/** At most four status reads a second while something goes (record §3.5 "Progress"). */
export const UPDATE_STATUS_POLL_MS = 250

/** A passing state of a run (checking, choosing, copying, finishing, stopping) is said in the place's region only once it
 *  has stood this long, and not at all when a newer state comes first; a result is said at once (T6.9b F1b, F1a's W-1:
 *  "Checking…" stood about 240 ms before the file window, and both events then read "Choose…"). */
export const PASSING_STATE_MS = 300

/** The import's state for one screen: what Settings → Updates renders from, and on the unlock screen the failure
 *  banner and the sheet both. */
export interface UpdateImport {
  /** The last status answer; null until the first read answered, or when every read failed. */
  readonly status: UpdatesStatus | null
  /** True once the first status read answered or failed. */
  readonly loaded: boolean
  /** True after an update channel rejected (the generic failure shows); the next action clears it, and a status read
   *  that answers clears a failure that a status read raised (T6.9b F1b, lens 4 m-4). */
  readonly failed: boolean
  /** The call of this window that has not answered yet. */
  readonly calling: 'import' | 'discard' | null
  /** True from a Cancel answered `stopping` until the run ends. */
  readonly stopping: boolean
  readonly outcome: Outcome | null
  /** Counts the presses of "Don't install this update": each hands the focus to the import button of the place in front
   *  (T6.9b F1a, D-2 point 3), since the pressed button is disabled at once and its card then leaves. */
  readonly discards: number
  /** Counts the discards that removed the prepared update while the old-file question stayed open (T6.9b F1b, lens 4
   *  m-5): the question keeps the place, so the place's region says the removal. */
  readonly removedBesideQuestion: number
  /** An import place drew this outcome (T6.9b F3, re-check m-3): a late answer drawn is not given back at the unmount. */
  readonly drawn: (outcome: Outcome) => void
  readonly startImport: (arg?: ImportFileArgument) => void
  readonly answerOldFile: (useIt: boolean) => void
  readonly cancel: () => void
  readonly discard: (version: string) => void
  readonly closeOutcome: () => void
}

/** True while main runs an import. */
const runGoing = (status: UpdatesStatus): boolean => status.import.state !== 'idle'

/**
 * The import's state for one screen. `enabled` false reads nothing and polls nothing: the start-failure card offers the
 * import for the cause `other` only, and a card for another cause calls no update channel (T6.5, B5).
 */
export function useUpdateImport(enabled = true): UpdateImport {
  const [status, setStatus] = useState<UpdatesStatus | null>(null)
  const [loaded, setLoaded] = useState(false)
  // A failure a status read raised, and one a call raised (T6.9b F1b, lens 4 m-4): a read that answers clears the first
  // only, so the generic failure never stands beside a healthy run, and a call's failure stays until the next action.
  const [readFailed, setReadFailed] = useState(false)
  const [callFailed, setCallFailed] = useState(false)
  const failed = readFailed || callFailed
  // Mirrors `readFailed` for the reads, so a read that answers clears it only when one stands (no update otherwise).
  const readFailedNow = useRef(false)
  const [calling, setCalling] = useState<'import' | 'discard' | null>(null)
  const [stopping, setStopping] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [discards, setDiscards] = useState(0)
  const [removedBesideQuestion, setRemovedBesideQuestion] = useState(0)
  // Every status answer, failed or not, bumps it, so the next poll is scheduled after the last read.
  const [reads, setReads] = useState(0)
  const mounted = useRef(true)
  const callingRef = useRef<'import' | 'discard' | null>(null)
  const stoppingRef = useRef(false)
  // The outcome on screen, for a discard's answer that comes after the render that made the call.
  const shown = useRef<Outcome | null>(outcome)
  shown.current = outcome
  // A late answer this state took that no import place has drawn yet (T6.9b F3, the re-check's m-3): on the unlock
  // screen the gate's one state stands while no place may show it (the sheet closed, no failure banner with the import).
  const undrawn = useRef<Outcome | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function read(): Promise<UpdatesStatus | null> {
    let answer: UpdatesStatus | null = null
    try {
      answer = await window.api.updatesStatus()
      followStatus(answer)
    } catch {
      if (mounted.current) {
        readFailedNow.current = true
        setReadFailed(true)
      }
    }
    if (mounted.current) {
      if (answer !== null) {
        setStatus(answer)
        if (readFailedNow.current) {
          readFailedNow.current = false
          setReadFailed(false)
        }
        if (!runGoing(answer) && callingRef.current === null) {
          // A run that ended without a call of this window (one started elsewhere): its Cancel is over.
          stoppingRef.current = false
          setStopping(false)
          // An answer whose screen was gone (T6.9b F1b, lens 4 M-4): this place shows it, in the same render as the
          // status at a mount (page content: nothing is said), or as news to a place that stands.
          const late = takeUnheldOutcome()
          if (late !== null) {
            undrawn.current = late
            setOutcome(late)
          }
        }
      }
      setLoaded(true)
      setReads((n) => n + 1)
    }
    return answer
  }

  useEffect(() => {
    if (!enabled) return
    void read()
    // The first read only; the poll below takes over while something goes. An answer kept for a later screen while this
    // one stands (its run had ended here before its answer came) brings one more read, which takes it.
    return onUnheldOutcome(() => void read())
  }, [enabled])

  // A late answer that no place drew goes back to this window's keeping when this state goes (the gate's at the unlock),
  // so the next import place shows it (T6.9b F3, re-check m-3). Declared after the subscription above, so at the unmount
  // this state has stopped listening before it gives the answer back.
  useEffect(
    () => () => {
      if (undrawn.current !== null) keepUnheldOutcome(undrawn.current)
    },
    []
  )

  const polling =
    calling !== null ||
    (status !== null && (runGoing(status) || (status.drive.kind === 'prepared' && status.drive.sweeping)))
  useEffect(() => {
    if (!polling) return
    const timer = setTimeout(() => void read(), UPDATE_STATUS_POLL_MS)
    return () => clearTimeout(timer)
  }, [polling, reads])

  /** The call is this window's: its answer comes back here, whatever the screen shows meanwhile. A discard keeps an open
   *  old-file question (T6.9b F1b, lens 4 m-5): its token stays live in main, which a discard does not spend. */
  function begin(kind: 'import' | 'discard'): boolean {
    if (callingRef.current !== null) return false
    callingRef.current = kind
    // A new call of this state comes after the late answer it may hold: that answer is not given back any more.
    undrawn.current = null
    setCalling(kind)
    setOutcome((current) => (kind === 'discard' && current?.kind === 'confirm' ? current : null))
    setCallFailed(false)
    readFailedNow.current = false
    setReadFailed(false)
    return true
  }

  /** An answer that came back after this screen was gone: kept for the next import place (T6.9b F1b, lens 4 M-4). A
   *  prepared update is not kept: its card shows it from the status. */
  function keepIfGone(late: Outcome | null): boolean {
    if (mounted.current) return false
    if (late !== null && late.kind !== 'staged') keepUnheldOutcome(late)
    return true
  }

  async function startImport(arg?: ImportFileArgument): Promise<void> {
    if (!begin('import')) return
    stoppingRef.current = false
    setStopping(false)
    let answer: ImportFileAnswer | null = null
    try {
      // No argument opens the file window; only `{ confirmToken }` redeems a question (record §3.5).
      answer = await (arg === undefined ? window.api.updatesImportFile() : window.api.updatesImportFile(arg))
    } catch {
      if (mounted.current) setCallFailed(true)
    }
    // Kept even when this screen is gone: the prepared update's card reads them wherever it shows next.
    if (answer?.kind === 'staged') rememberStagedFacts(answer.update, answer.notices)
    const wasStopping = stoppingRef.current
    callingRef.current = null
    stoppingRef.current = false
    const after = await read()
    const next = answer === null ? null : importOutcome(answer, wasStopping, after)
    if (keepIfGone(next)) return
    setCalling(null)
    setStopping(false)
    if (answer !== null) setOutcome(next)
  }

  async function discard(version: string): Promise<void> {
    if (!begin('discard')) return
    let answer: DiscardStagedAnswer | null = null
    try {
      answer = await window.api.updatesDiscardStaged({ version })
    } catch {
      if (mounted.current) setCallFailed(true)
    }
    callingRef.current = null
    const after = await read()
    const next = answer === null ? null : discardOutcome(answer, after)
    if (keepIfGone(next)) return
    setCalling(null)
    if (answer === null) return
    // An open old-file question stays (lens 4 m-5); only a refusal of the discard takes its place. A removal beside it
    // is said in the place's region, since the question keeps the place on screen.
    if (shown.current?.kind === 'confirm' && next?.kind !== 'refused') {
      if (next?.kind === 'line' && next.key === 'updates.staged.discarded') setRemovedBesideQuestion((n) => n + 1)
      return
    }
    setOutcome(next)
  }

  async function cancel(): Promise<void> {
    try {
      const answer = await window.api.updatesCancel()
      if (answer.kind === 'stopping') {
        stoppingRef.current = true
        if (mounted.current) setStopping(true)
      }
    } catch {
      if (mounted.current) setCallFailed(true)
    }
  }

  function answerOldFile(useIt: boolean): void {
    if (outcome?.kind !== 'confirm') return
    if (useIt) {
      void startImport({ confirmToken: outcome.token })
      return
    }
    // The question's Cancel spends its token in main (record §3.5 `updates:cancel`: in every case).
    setOutcome(null)
    void cancel()
  }

  return {
    status,
    loaded,
    failed,
    calling,
    stopping,
    outcome,
    discards,
    removedBesideQuestion,
    drawn: (drawnOutcome) => {
      if (undrawn.current === drawnOutcome) undrawn.current = null
    },
    startImport: (arg) => void startImport(arg),
    answerOldFile,
    cancel: () => void cancel(),
    discard: (version) => {
      setDiscards((n) => n + 1)
      void discard(version)
    },
    closeOutcome: () => setOutcome(null)
  }
}

/** True when the status shows a run, so a `busy` answer needs no words of its own (copy deck, `updates.run.busy`). */
const runOnScreen = (after: UpdatesStatus | null): boolean => after !== null && runGoing(after)

function importOutcome(answer: ImportFileAnswer, wasStopping: boolean, after: UpdatesStatus | null): Outcome | null {
  switch (answer.kind) {
    case 'staged':
      return { kind: 'staged', version: answer.update.version }
    case 'closed':
      return null
    case 'confirm':
      // After a Cancel answered `stopping`, the run's question is dropped: its token is already spent, so the answer
      // would only meet `expired` (record §3.5 `updates:cancel`). The run was cancelled.
      return wasStopping
        ? { kind: 'line', key: 'updates.run.cancelled' }
        : { kind: 'confirm', token: answer.token, update: answer.update, notice: answer.notice, notices: answer.notices }
    case 'refused':
      return { kind: 'refused', refusal: answer.refusal }
    case 'cancelled':
      return { kind: 'line', key: 'updates.run.cancelled' }
    case 'busy':
      return runOnScreen(after) ? null : { kind: 'line', key: 'updates.run.busy' }
    case 'expired':
      return { kind: 'line', key: 'updates.run.expired' }
  }
}

function discardOutcome(answer: DiscardStagedAnswer, after: UpdatesStatus | null): Outcome | null {
  switch (answer.kind) {
    case 'discarded':
    case 'not-staged':
      return { kind: 'line', key: 'updates.staged.discarded' }
    case 'busy':
      return runOnScreen(after) ? null : { kind: 'line', key: 'updates.run.busy' }
    case 'refused':
      return { kind: 'refused', refusal: answer.refusal }
  }
}

/** A notice the user may close with its ✕ (a warning): closed for as long as this element lives. */
function ClosableNotice({ message, kit }: { message: UpdateMessage; kit: boolean }): JSX.Element | null {
  const [closed, setClosed] = useState(false)
  if (closed) return null
  return (
    <UpdateNotice
      message={message}
      helpOpen={false}
      tone="warning"
      dismiss={{ kind: 'notice', onDismiss: () => setClosed(true) }}
      kit={kit}
    />
  )
}

/** The two warnings on an accepted file (codes 14 and 15), help closed. */
function Warnings({ notices, kit }: { notices: readonly ImportWarning[]; kit: boolean }): JSX.Element {
  const i18n = useT()
  return (
    <>
      {notices.map((warning) => (
        <ClosableNotice key={warning.code} message={warningMessage(warning, i18n)} kit={kit} />
      ))}
    </>
  )
}

/** A plain line of the control (a state, an end without a code). It carries no live role: the place's region says it
 *  (T6.9b F1a, D-1 point 3). */
function Line({ text }: { text: string }): JSX.Element {
  return <p className="hint">{text}</p>
}

export interface ImportControlProps {
  readonly updates: UpdateImport
  /** The line above the button, only together with it: `updates.install.hint` in Settings, `gate.updates.intro` on the
   *  unlock card's sheet; null for none (the failure banner, the create form's sheet: record §3.7). */
  readonly intro: string | null
  /** "You can keep working while this runs.": in Settings only, not on the unlock screen (copy deck, UX-10). */
  readonly keepWorking: boolean
  /** In a failure banner (T6.5, B3): no primary button (the unlock, or the create, is the card's one primary). The
   *  control stands in the banner's box after its alert region, never inside it (T6.9b F1a, ruling G2). */
  readonly inBanner?: boolean
  /** No prepared update's card stands beside this control (the failure banners, T6.9b F1a, L4 m-1): after a `staged`
   *  answer the card's two lines show as one plain line under the button. */
  readonly stagedLine?: boolean
  /** False while another import control of the same state stands in front of this one (the unlock screen's sheet over
   *  the failure banner): this one then shows no drive check's text (the text shows once per screen, beside the first
   *  import control on screen: T6.5 rulings Q7, T6.10a), says nothing in its region and takes no focus a discard hands
   *  back (T6.9b F1a), so each is shown, said and focused once. */
  readonly front?: boolean
}

/** The import button, or the line in its place, a run, or the last answer (record §3.7's order of places). */
export function ImportControl({
  updates,
  intro,
  keepWorking,
  inBanner = false,
  stagedLine = false,
  front = true
}: ImportControlProps): JSX.Element {
  const i18n = useT()
  const { t } = i18n
  const copyPending = useSupportCopyPending()
  const { status, failed, calling, stopping, outcome } = updates
  const kit = isKit(status)
  const importRef = useRef<HTMLButtonElement>(null)

  // A run on screen: this window's call (until main reports its state) or one main reports, wherever it started.
  const run = status !== null && (stopping || calling === 'import' || runGoing(status)) ? status.import : null
  const place = status === null ? null : buttonPlace(status, i18n)
  // The import button stands wherever no line stands in its place: calm, through a run, under the old-file question.
  const offered = status !== null && place === null
  // While a run, the question or a call of this window stands, the button takes no press and keeps the focus (G4).
  const held = run !== null || outcome?.kind === 'confirm' || calling !== null
  // The answer of the last call shows only when no run is on screen and no line stands in the button's place.
  const answer = run === null && offered ? outcome : null

  // ---- What the place's region says (T6.9b F1a, D-1 points 1 and 2; ruling G5) ----------------------------------------
  // `mark` names what stands on screen; a change of it is news, said in approved texts: a run's state (the copying once,
  // when it starts), an answer's line, a refusal's or the question's own text, and "prepared" in the card's two lines.
  let mark: unknown = 'unread'
  let lines: readonly string[] = []
  // This window's call that main does not report: at the press it is the checking state; between the end of a run main
  // reported and the call's answer (a status read can come first) it is nothing new.
  let unreported = false
  if (run !== null) {
    if (stopping) [mark, lines] = ['stopping', [t('updates.run.stopping')]]
    else if (run.state === 'committing') [mark, lines] = ['committing', [t('updates.run.committing')]]
    else if (run.state === 'copying') [mark, lines] = ['copying', [t('updates.run.copying', { pct: percent(run) })]]
    else if (run.state === 'choosing') [mark, lines] = ['choosing', [t('updates.run.choosing')]]
    else [mark, lines, unreported] = ['checking', [t('updates.run.checking')], run.state === 'idle']
  } else if (place !== null) mark = place.kind === 'sweeping' ? 'sweeping' : place.message.code
  else if (answer !== null) [mark, lines] = [answer, answerLines(answer, i18n)]
  else if (status !== null) mark = 'calm'

  const [said, setSaid] = useState<Said | null>(null)
  const seen = useRef<{
    readonly mark: unknown
    readonly failed: boolean
    readonly loaded: boolean
    readonly removed: number
  } | null>(null)
  // A passing state of the run waiting to be said (T6.9b F1b, F1a's W-1): said once it has stood PASSING_STATE_MS,
  // dropped when a newer state or a result comes first, when another place stands in front, or when this one goes.
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (waiting.current !== null) clearTimeout(waiting.current)
    },
    []
  )
  useEffect(() => {
    const before = seen.current
    seen.current = { mark, failed, loaded: updates.loaded, removed: updates.removedBesideQuestion }
    // Nothing is said at mount, nor at the first status answer: what stands then is the page itself.
    if (before === null || !before.loaded) return
    const ended = unreported && (before.mark === 'choosing' || before.mark === 'copying' || before.mark === 'committing')
    const moved = mark !== before.mark && !ended
    const news = moved ? [...lines] : []
    // A removal beside the old-file question, which keeps the place on screen (T6.9b F1b, lens 4 m-5).
    const removed = !moved && updates.removedBesideQuestion !== before.removed
    if (removed) news.push(t('updates.staged.discarded'))
    const failedNow = failed && !before.failed
    if (failedNow) news.push(t('updates.run.failed'))
    // A failure that has cleared (a read that answers after a failed one, or the next action) takes its words out of the
    // region at once, so they never stand beside a healthy run (T6.9b F3, re-check m-2).
    if (before.failed && !failed) {
      const failedText = t('updates.run.failed')
      setSaid((now) => (now !== null && now.lines.includes(failedText) ? null : now))
    }
    if ((moved || news.length > 0 || !front) && waiting.current !== null) {
      clearTimeout(waiting.current)
      waiting.current = null
    }
    if (!front) {
      if (moved || news.length > 0) setSaid(null)
      return
    }
    if (news.length > 0) {
      const next: Said = { lines: news }
      // A run's state passes; an answer, a removal and a failure are results, said at once.
      if (run !== null && !failedNow) {
        waiting.current = setTimeout(() => {
          waiting.current = null
          setSaid(next)
        }, PASSING_STATE_MS)
      } else setSaid(next)
    }
    // A state with nothing to say empties the region, so no stale words stay in it; a failure stays said while it shows.
    else if (moved && !failed) setSaid(null)
  })

  // A late answer drawn here is not given back when the import state goes (T6.9b F3, re-check m-3).
  useEffect(() => {
    if (answer !== null) updates.drawn(answer)
  }, [answer])

  // ---- Where the focus goes (T6.9b F1a, D-2 point 3) -----------------------------------------------------------------
  // The place itself stands as an element of its own (`tabIndex={-1}`), for a control that leaves by its own press
  // where no import button stands: "Don't install this update" beside a line in the button's place (T6.9b F1b, F1a's
  // ruling (c)), and where the import button is `disabled` while a copy call of this window has not answered, since a
  // disabled button takes no focus (T6.9b F3, re-check m-1).
  const placeRef = useRef<HTMLDivElement>(null)
  /** The focus goes to the import button, or to the place when none stands there or the button is `disabled`, before a
   *  control leaves by its own press. */
  const focusImport = (): void => {
    const button = importRef.current
    ;(button !== null && !button.disabled ? button : placeRef.current)?.focus()
  }
  // The run's Cancel, when it leaves the page while it has the focus (at a stop, at the run's end): the import button
  // takes it. A stable callback ref sees the Cancel go while it is still in the page, before React removes it.
  const cancelNode = useRef<HTMLButtonElement | null>(null)
  const cancelLeft = useRef(false)
  const cancelRef = useCallback((node: HTMLButtonElement | null) => {
    if (node === null && cancelNode.current !== null && document.activeElement === cancelNode.current) {
      cancelLeft.current = true
    }
    cancelNode.current = node
  }, [])
  // "Don't install this update" (its card is beside this control): the focus goes to this place's import button.
  const discards = useRef(updates.discards)
  useLayoutEffect(() => {
    const discarded = updates.discards !== discards.current
    discards.current = updates.discards
    if (cancelLeft.current || (discarded && front)) focusImport()
    cancelLeft.current = false
  })

  const failedLine = failed ? <Line text={t('updates.run.failed')} /> : null
  // Beside the import button or "Use this file anyway" while a copy call of this window has not answered (T6.10a).
  const pendingLine =
    copyPending && front && run === null && offered ? <Line text={t('updates.drive.sweeping')} /> : null
  // One primary per view: on the unlock screen the card's primary is the unlock (or the create); under the old-file
  // question its primary is "Use this file anyway".
  const answerVariant = inBanner ? 'secondary' : 'primary'
  const importVariant = inBanner || answer?.kind === 'confirm' ? 'secondary' : 'primary'
  const marked = held && !copyPending

  // One layout for every state, each part in a fixed place, so the import button and the run's Cancel stay the same
  // elements (and keep the focus) while the state moves on.
  return (
    <div ref={placeRef} className="update-import-place" tabIndex={-1}>
      <StatusRegion said={said} />
      {offered && intro !== null && <p className="hint">{intro}</p>}
      {offered && (
        <div className="actions">
          <Button
            ref={importRef}
            variant={importVariant}
            onClick={() => {
              if (!held) updates.startImport()
            }}
            disabled={copyPending}
            aria-disabled={marked ? true : undefined}
            className={marked ? HELD_BUTTON_CLASS : undefined}
          >
            {t('updates.import.button')}
          </Button>
        </div>
      )}
      {run === null && place !== null
        ? place.kind === 'sweeping'
          ? front && <Line text={t('updates.drive.sweeping')} />
          : <UpdateNotice message={place.message} helpOpen tone="warning" kit={kit} />
        : null}
      {run !== null &&
        (stopping ? (
          <Line text={t('updates.run.stopping')} />
        ) : run.state === 'committing' ? (
          <Line text={t('updates.run.committing')} />
        ) : run.state === 'copying' ? (
          <Progress label={t('updates.run.copying', { pct: percent(run) })} value={run.done} max={run.total} />
        ) : (
          <Line text={t(run.state === 'choosing' ? 'updates.run.choosing' : 'updates.run.checking')} />
        ))}
      {run !== null && !stopping && run.state === 'copying' && keepWorking && (
        <p className="hint">{t('updates.run.keepWorking')}</p>
      )}
      {run !== null && !stopping && (run.state === 'copying' || run.state === 'committing') && (
        <Warnings notices={run.notices} kit={kit} />
      )}
      {run !== null && !stopping && run.state !== 'committing' && (
        <div className="actions">
          <Button ref={cancelRef} onClick={updates.cancel}>
            {t('common.cancel')}
          </Button>
        </div>
      )}
      {answer?.kind === 'confirm' && (
        <>
          <UpdateNotice message={oldFileMessage(answer.notice, i18n)} helpOpen={false} tone="warning" kit={kit}>
            <p>{t('updates.staged.version', { version: answer.update.version })}</p>
          </UpdateNotice>
          <Warnings notices={answer.notices} kit={kit} />
          <div className="actions">
            <Button
              variant={answerVariant}
              onClick={() => {
                focusImport()
                updates.answerOldFile(true)
              }}
              // While a call of this window goes (a discard under the question, T6.9b F3 re-check n-3) or a copy call
              // has not answered, main would answer it `busy`.
              disabled={copyPending || calling !== null}
            >
              {t('updates.import.oldFile.confirm')}
            </Button>
            <Button
              onClick={() => {
                focusImport()
                updates.answerOldFile(false)
              }}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </>
      )}
      {pendingLine}
      {failedLine}
      {answer?.kind === 'refused' && (
        <UpdateNotice
          message={refusalMessage(answer.refusal, i18n)}
          helpOpen
          tone="warning"
          dismiss={{
            kind: 'notice',
            onDismiss: () => {
              focusImport()
              updates.closeOutcome()
            }
          }}
          kit={kit}
        />
      )}
      {answer?.kind === 'line' && <Line text={t(answer.key)} />}
      {answer?.kind === 'staged' && stagedLine && (
        <p className="hint">
          <strong>{t('updates.staged.title')}</strong> {t('updates.staged.version', { version: answer.version })}
        </p>
      )}
    </div>
  )
}

/** A copying run's percent, as its line shows it. */
function percent(run: Extract<UpdatesStatus['import'], { state: 'copying' }>): number {
  return run.total > 0 ? Math.min(100, Math.floor((run.done / run.total) * 100)) : 0
}

/** What the region says for an answer: its line, a refusal's or the question's own text, or the card's two lines. */
function answerLines(answer: Outcome, i18n: ReturnType<typeof useT>): readonly string[] {
  const { t } = i18n
  switch (answer.kind) {
    case 'line':
      return [t(answer.key)]
    case 'refused':
      return [refusalMessage(answer.refusal, i18n).text]
    case 'confirm':
      return [oldFileMessage(answer.notice, i18n).text]
    case 'staged':
      return [t('updates.staged.title'), t('updates.staged.version', { version: answer.version })]
  }
}

/**
 * The prepared update's card (copy deck §3.1 "Prepared update"): its version; its date, summary and warnings when this
 * window imported it (rulings Q4); "Don't install this update". It never says the update will install or is verified:
 * the check that decides runs after PR-7b's "Restart and update" and can refuse.
 */
export function StagedUpdateCard({ updates }: { updates: UpdateImport }): JSX.Element | null {
  const i18n = useT()
  const { t, lang } = i18n
  const copyPending = useSupportCopyPending()
  const status = updates.status
  if (status === null) return null
  const drive = status.drive
  if (drive.kind !== 'prepared' || drive.staged === null) return null
  const version = drive.staged.version
  const facts = stagedFactsFor(version)
  const busy = updates.calling !== null || runGoing(status) || drive.sweeping || copyPending
  const kit = isKit(status)
  // While a copy call of this window has not answered (T6.10a), the drive check's text stands here only when the import
  // control above, which every place renders first, shows it nowhere: none of its own controls is on screen.
  const pendingHere = copyPending && !drive.inProgress && !sweepingTextAbove(updates, status, i18n)
  return (
    <section className="card">
      <h2>{t('updates.staged.title')}</h2>
      <p>{t('updates.staged.version', { version })}</p>
      {facts?.issued != null && <p className="hint">{t('updates.staged.issued', { date: formatDay(facts.issued, lang) })}</p>}
      {facts?.summary != null && (
        <>
          {/* T6.9b F1a (T6.8's A10): a size at or below the card title's 15 px, as every other h3 of the app has. */}
          <h3 className="staged-summary-title">{t('updates.staged.summaryTitle')}</h3>
          <p>{facts.summary}</p>
        </>
      )}
      {facts !== null && <Warnings notices={facts.notices} kit={kit} />}
      {/* PR-7b (T7.1): UPD-READY's text and "Restart and update" go here. Empty on purpose in PR-6b. */}
      {/* PR-7b (T7.9): the outcome of the last update goes here. Empty on purpose in PR-6b. */}
      {!drive.inProgress && (
        <div className="actions">
          <Button onClick={() => updates.discard(version)} disabled={busy}>
            {t('updates.staged.discard')}
          </Button>
          <span className="hint">{t('updates.staged.discardHint')}</span>
        </div>
      )}
      {pendingHere && <Line text={t('updates.drive.sweeping')} />}
    </section>
  )
}

/**
 * Whether the import control rendered above the card, from the same state, shows the drive check's text itself: in
 * the button's place while the drive check runs, or beside its import button or the old-file answer (no run on screen
 * and no line in the button's place). The text shows once, beside the first import control in reading order (T6.5
 * rulings Q7; record §3.7).
 */
function sweepingTextAbove(updates: UpdateImport, status: UpdatesStatus, i18n: ReturnType<typeof useT>): boolean {
  if (updates.stopping || updates.calling === 'import' || runGoing(status)) return false
  const place = buttonPlace(status, i18n)
  return place === null || place.kind === 'sweeping'
}
