import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, Progress } from '../../components'
import { useT } from '../../i18n'
import type {
  DiscardStagedAnswer,
  HandoffAnswer,
  HandoffArgument,
  HandoffRunStatus,
  ImportFileAnswer,
  ImportFileArgument,
  ImportWarning,
  UpdatesStatus
} from '@shared/updates/import-types'
import { OfferButton, ReadyOffer, continueLabel, continueOffer, goBackVersion, readyOfferVersion } from './ReadyOffer'
import { RestartDialog, shownInPage, type RestartQuestion } from './RestartDialog'
import { HELD_BUTTON_CLASS, isKit, useSupportCopyPending, useSupportCopyWaited } from './SupportCopy'
import { StatusRegion, type Said } from './StatusRegion'
import { UpdateNotice } from './UpdateNotice'
import {
  buttonPlace,
  formatDay,
  handoffRefusalMessage,
  oldFileMessage,
  refusalMessage,
  warningMessage,
  withStartFileNote,
  type Translate,
  type UpdateMessage
} from './update-messages'
import {
  followStatus,
  keepUnheldOutcome,
  markHandoffStopping,
  onUnheldOutcome,
  rememberStagedFacts,
  stagedFactsFor,
  takeHandoffStopping,
  takeUnheldOutcome,
  type GoBackPress,
  type ImportOutcome as Outcome,
  type OfferLabel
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
// install this update" are disabled, and once the call has waited 300 ms the drive check's text says why, once, beside
// the first of them on screen (record §3.5 "A second `importFile` while one runs", §3.7; T6.5 rulings Q7).
//
// "Restart and update" (app-update T7.1 part C; docs/app-updates.md §5.4 "PR-7b's hand-off values", §5.7 "Where the
// offers show", §3.7): the offer (`ReadyOffer.tsx`) stands in the prepared update's card, and on the start-failure card
// under this control's plain line (`offer`). Its hand-off call is this state's, as an import is: the call's checks with
// their progress and Cancel (`status.handoff`; "Checking whether…" at the press, before main reports them), its answer
// and the restart dialog (`RestartDialog.tsx`) show in this place, "in the same box as an import's answer", and the
// region says them by the same rules. A hand-off's answer shows below a line in the import button's place too, where an
// import's answer never stands (rulings Q12). The offer follows the import button's rule (rulings Q13): marked disabled
// while a run, a question, a call of this window or a hand-off stands.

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
  /** The call of this window that has not answered yet: an import, a discard, a hand-off call (T7.1 part C), or the
   *  restart dialog's answer (`redeem`: `confirm` or `abort` with the answer's token). */
  readonly calling: Calling | null
  /** True from a Cancel answered `stopping` until the run ends. */
  readonly stopping: boolean
  readonly outcome: Outcome | null
  /** Counts the presses of "Don't install this update": each hands the focus to the import button of the place in front
   *  (T6.9b F1a, D-2 point 3), since the pressed button is disabled at once and its card then leaves. */
  readonly discards: number
  /** Counts the discards that removed the prepared update while the old-file question stayed open (T6.9b F1b, lens 4
   *  m-5): the question keeps the place, so the place's region says the removal. */
  readonly removedBesideQuestion: number
  /** Counts the times the prepared update's card, or an offer, left the page with the focus on a control inside it while
   *  the screen stayed (kind 1 removed the prepared update; T7.1 part C and its fix round 1, F4, `useLeaveWatch`): each
   *  hands the focus to the import button of the place in front (record §3.7). */
  readonly offerLeaves: number
  /** An import place drew this outcome (T6.9b F3, re-check m-3): a late answer drawn is not given back at the unmount. */
  readonly drawn: (outcome: Outcome) => void
  readonly startImport: (arg?: ImportFileArgument) => void
  readonly answerOldFile: (useIt: boolean) => void
  readonly cancel: () => void
  readonly discard: (version: string) => void
  readonly closeOutcome: () => void
  /** "Restart and update": the hand-off call `{ action: 'restart', version }` (record §5.4, T7.1 part C). */
  readonly restart: (version: string) => void
  /** "Continue the update": the hand-off call `{ action: 'continue' }` (record §5.4, T7.9 part C); "Continue going back"
   *  while the offer's `mode` is `back` (T7.5b part B). */
  readonly continueUpdate: () => void
  /** "Go back to version {n}": the hand-off call `{ action: 'back' }` (record §6.10 "The channel", T7.5b part B). */
  readonly goBack: () => void
  /** The "Go back" press whose call (or whose dialog's answer) has not answered yet, else null (T7.5b part B): its
   *  checks read `updates.goBack.checking`. */
  readonly pressing: GoBackPress | null
  /** The restart dialog's answer: `confirm` (true) or `abort` (false) with the answer's token, never `updates:cancel`. */
  readonly answerRestart: (go: boolean) => void
  /** Called when the prepared update's card, or an offer, leaves the page with the focus inside it while the screen
   *  stays; one function for the state's life. */
  readonly noteOfferLeft: () => void
  /** The "Restart and update" buttons in the page (`ReadyOffer` adds and removes its own), for the focus after the
   *  restart dialog (fix round 1, F3); one set for the state's life. */
  readonly offerButtons: Set<HTMLButtonElement>
  /** Reads the status again now (the unlock screen's sheet as it opens; T8.8a fix round 1, K1); nothing while disabled. */
  readonly readAgain: () => void
}

/** The calls of this window (`UpdateImport.calling`). */
type Calling = 'import' | 'discard' | 'handoff' | 'redeem'

/** True while main runs an import. */
const runGoing = (status: UpdatesStatus): boolean => status.import.state !== 'idle'

/** The hand-off's checks at the press, until main reports their state: "Checking whether…" (token.json `progress`). */
const AT_PRESS: HandoffRunStatus = { state: 'checking', done: 0, total: 0 }

/** The hand-off's state on screen: main's, or this window's call before main reports it (`AT_PRESS`); null when none. */
function handoffShown(updates: Pick<UpdateImport, 'calling'>, status: UpdatesStatus): HandoffRunStatus {
  return status.handoff ?? (updates.calling === 'handoff' ? AT_PRESS : null)
}

/** An import run on screen: this window's call (until main reports its state) or one main reports, wherever it started;
 *  a Cancel's "Stopping…" stays with it, except while it belongs to a hand-off on screen. */
function runOnScreenNow(updates: Pick<UpdateImport, 'calling' | 'stopping'>, status: UpdatesStatus): boolean {
  return (updates.stopping && handoffShown(updates, status) === null) || updates.calling === 'import' || runGoing(status)
}

/**
 * The import button's rule (record §3.7), which "Restart and update" follows (T7.1 part C, rulings Q13): it takes no
 * press and keeps the focus while a run, the old-file question, a call of this window, the restart dialog's question or a
 * hand-off main reports stands.
 */
export function importHeld(updates: UpdateImport): boolean {
  const { status, outcome } = updates
  return (
    updates.calling !== null ||
    outcome?.kind === 'confirm' ||
    outcome?.kind === 'restart' ||
    (status !== null && (runOnScreenNow(updates, status) || status.handoff !== null))
  )
}

/**
 * True exactly when the import button stands and takes a press (T7.9 part C fix round 1, U-1): a status, nothing in the
 * button's place (the drive check's text included) and nothing that holds it. The import button and every "Try again"
 * (the Settings slot's, the unlock card's, the tab's taking of Home's request) start an import only then, so they never
 * part.
 */
export function importOffered(updates: UpdateImport, i18n: Translate): boolean {
  const { status } = updates
  return status !== null && buttonPlace(status, i18n) === null && !importHeld(updates)
}

/** The hand-off's answers, which show where an import's answer shows, and below a line in its place (rulings Q12). */
const isHandoffOutcome = (outcome: Outcome): boolean =>
  outcome.kind === 'handoffRefused' || outcome.kind === 'handoffLine' || outcome.kind === 'restart'

/**
 * Whether a late `confirm` still has its offer (T7.1 part C, rulings Q8; T7.9 part C, blast-radius D41): a "Restart and
 * update" answer while main offers `ready` for its version, a "Continue the update" answer while main offers `continue`
 * for the same version (both may be null: main answers so for `continue`). F6's rule stays: a `ready` answer that names
 * no version never matches.
 */
function offerStands(late: Extract<Outcome, { kind: 'restart' }>, answer: UpdatesStatus): boolean {
  // T7.5b part B: a "Go back" answer while main offers "Go back" to the version it names.
  if (late.goBack?.kind === 'back') return late.version !== null && goBackVersion(answer) === late.version
  if (late.label === 'updates.offer.continue.button') {
    const offer = continueOffer(answer)
    return offer !== null && offer.version === late.version
  }
  return late.version !== null && readyOfferVersion(answer) === late.version
}

/** Which place a state serves: an import place (`import`), or Home's notice slot (`notice`, T7.9 part C), which has no
 *  import and so never takes an import's late answer. Home's slot reads at its mount; then every 250 ms while the status
 *  it last read shows the drive check, a run or a hand-off, and while its own call goes; a read that fails ends the
 *  repeated reads (blast-radius D35, as T7.9 part C fix round 1 U-3 rules it). */
export type UpdateImportPlace = 'import' | 'notice'

/**
 * The import's state for one screen. `enabled` false reads nothing and polls nothing: the start-failure card offers the
 * import for the cause `other` only, and a card for another cause calls no update channel (T6.5, B5).
 */
export function useUpdateImport(enabled = true, servedPlace: UpdateImportPlace = 'import'): UpdateImport {
  const [status, setStatus] = useState<UpdatesStatus | null>(null)
  const [loaded, setLoaded] = useState(false)
  // A failure a status read raised, and one a call raised (T6.9b F1b, lens 4 m-4): a read that answers clears the first
  // only, so the generic failure never stands beside a healthy run, and a call's failure stays until the next action.
  const [readFailed, setReadFailed] = useState(false)
  const [callFailed, setCallFailed] = useState(false)
  const failed = readFailed || callFailed
  // Mirrors `readFailed` for the reads, so a read that answers clears it only when one stands (no update otherwise).
  const readFailedNow = useRef(false)
  const [calling, setCalling] = useState<Calling | null>(null)
  // The "Go back" press of the hand-off call or the dialog's answer that goes (T7.5b part B).
  const [pressing, setPressing] = useState<GoBackPress | null>(null)
  const [stopping, setStopping] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [discards, setDiscards] = useState(0)
  const [removedBesideQuestion, setRemovedBesideQuestion] = useState(0)
  const [offerLeaves, setOfferLeaves] = useState(0)
  const noteOfferLeft = useCallback(() => setOfferLeaves((n) => n + 1), [])
  const [offerButtons] = useState(() => new Set<HTMLButtonElement>())
  // Every status answer, failed or not, bumps it, so the next poll is scheduled after the last read.
  const [reads, setReads] = useState(0)
  const mounted = useRef(true)
  const callingRef = useRef<Calling | null>(null)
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
        if (!runGoing(answer) && answer.handoff === null && callingRef.current === null) {
          // A run or a hand-off that ended without a call of this window (one started elsewhere): its Cancel is over.
          stoppingRef.current = false
          setStopping(false)
          // An answer whose screen was gone (T6.9b F1b, lens 4 M-4): this place shows it, in the same render as the
          // status at a mount (page content: nothing is said), or as news to a place that stands. A late `confirm` opens
          // the restart dialog only while main still offers its version; else it is dropped, with no dialog and no call
          // (T7.1 part C, rulings Q8). A `confirm` that names no version is dropped too unless it answers "Continue the
          // update": "no offer" is never its match (fix round 1, F6), and a `continue` answer is compared with the
          // `continue` offer (T7.9 part C, `offerStands`). Home's slot (`notice`) is no import place: it takes none.
          const late = servedPlace === 'import' ? takeUnheldOutcome() : null
          if (late !== null && (late.kind !== 'restart' || offerStands(late, answer))) {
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
    // one stands (its run had ended here before its answer came) brings one more read, which takes it; Home's slot takes
    // none, so it reads nothing for one. Main's payload-free `models:afterUpdateChanged` (sent once the post-update
    // hook's per-drive part has ended) brings one more read in every place: "Go back"'s offer and `UPD-APP-DAMAGED`
    // follow that part, and nothing polls while nothing goes (T8.8a fix round 1, K1, reviews r3 F1/F3, r4 m4).
    const offChanged = window.api.onAfterUpdateChanged(() => void read())
    const offUnheld = servedPlace === 'import' ? onUnheldOutcome(() => void read()) : undefined
    return () => {
      offChanged()
      offUnheld?.()
    }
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

  const sweeping = status !== null && status.drive.kind === 'prepared' && status.drive.sweeping
  // What goes on main's side, whoever started it: the drive check, a run, a hand-off. Every place reads while the status
  // it last read shows one, so a button it holds comes free when that ends (T7.9 part C fix round 1, U-3). Home's slot
  // (`notice`): a read that fails ends these reads, as Home's own reads did during the drive check (T6.9b); the reads of
  // its own call stay.
  const going = status !== null && (sweeping || runGoing(status) || status.handoff !== null)
  const polling = calling !== null || (going && (servedPlace === 'import' || !readFailed))
  useEffect(() => {
    if (!polling) return
    const timer = setTimeout(() => void read(), UPDATE_STATUS_POLL_MS)
    return () => clearTimeout(timer)
  }, [polling, reads])

  /** The call is this window's: its answer comes back here, whatever the screen shows meanwhile. A discard keeps an open
   *  old-file question (T6.9b F1b, lens 4 m-5): its token stays live in main, which a discard does not spend. */
  function begin(kind: Calling): boolean {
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
    // A hand-off on screen at the press (this window's call, or one main reports to a screen opened again): its
    // "Cancelled." is the window's to show, wherever the call's answer comes back (fix round 1, F1).
    const handoffOnScreen = status !== null && handoffShown({ calling }, status) !== null
    try {
      const answer = await window.api.updatesCancel()
      if (answer.kind === 'stopping') {
        stoppingRef.current = true
        if (handoffOnScreen) markHandoffStopping()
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

  /** "Restart and update" (T7.1 part C; record §5.4): one hand-off call; its checks show from `status.handoff`, its
   *  Cancel is the run's (`updates:cancel`), and its answer comes back here, whatever the screen shows meanwhile. */
  async function handoffCall(argument: HandoffArgument, label: OfferLabel, goBack: GoBackPress | null = null): Promise<void> {
    if (!begin('handoff')) return
    setPressing(goBack)
    stoppingRef.current = false
    setStopping(false)
    // A mark an earlier Cancel left (one whose hand-off answered otherwise) belongs to no call of this one.
    takeHandoffStopping()
    let answer: HandoffAnswer | null = null
    try {
      answer = await window.api.updatesHandoff(argument)
    } catch {
      // A rejection (on the start-failure card the channel may be missing, B7's twin) shows the window's own line,
      // `updates.restart.failed` (token.json `token.window.noAnswer`), never the error's message.
    }
    // This window's Cancel, pressed on this screen or on one opened since this one went (fix round 1, F1).
    const wasStopping = takeHandoffStopping() || stoppingRef.current
    callingRef.current = null
    stoppingRef.current = false
    const after = await read()
    const next = handoffOutcome(answer, wasStopping, after, label, goBack)
    if (keepIfGone(next)) return
    setCalling(null)
    setPressing(null)
    setStopping(false)
    // The answer of this state's own call, set while the state stands, is given back at the unmount until a place draws
    // it (fix round 1, F2; record §5.7): on the unlock screen no place may show it (the sheet closed, no failure banner
    // with the import). The import's own answers stay as PR-6b built them (CF-87).
    if (next !== null) undrawn.current = next
    setOutcome(next)
  }

  /** The restart dialog's answer (record §5.4 "The restart dialog"): `confirm` or `abort` with the answer's token. */
  async function answerRestart(go: boolean): Promise<void> {
    const question = shown.current
    if (question?.kind !== 'restart') return
    if (!begin('redeem')) return
    const goBack = question.goBack ?? null
    setPressing(goBack)
    let answer: HandoffAnswer | null = null
    try {
      answer = await window.api.updatesHandoff({ action: go ? 'confirm' : 'abort', confirmToken: question.token })
    } catch {
      // As a rejected hand-off call: `updates.restart.failed` (a "Go back" press's `updates.goBack.failed`), never the
      // error's message.
    }
    callingRef.current = null
    const after = await read()
    const next = handoffOutcome(answer, false, after, question.label, goBack)
    if (keepIfGone(next)) return
    setCalling(null)
    setPressing(null)
    // Given back at the unmount until a place draws it, as `restart`'s answer (fix round 1, F2).
    if (next !== null) undrawn.current = next
    setOutcome(next)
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
    offerLeaves,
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
    closeOutcome: () => setOutcome(null),
    restart: (version) => void handoffCall({ action: 'restart', version }, 'updates.offer.ready.button'),
    continueUpdate: () => {
      // T7.5b part B: the same `continue` call; a "Go back" left unfinished reads the go-back texts (`mode` `back`).
      const offer = continueOffer(status)
      const goBack: GoBackPress | null = offer?.mode === 'back' ? { kind: 'continue', to: offer.to } : null
      void handoffCall({ action: 'continue' }, 'updates.offer.continue.button', goBack)
    },
    goBack: () => void handoffCall({ action: 'back' }, 'updates.goBack.button', { kind: 'back', to: goBackVersion(status) }),
    pressing,
    answerRestart: (go) => void answerRestart(go),
    noteOfferLeft,
    offerButtons,
    readAgain: () => {
      if (enabled) void read()
    }
  }
}

/** True when the status shows a run, so a `busy` answer needs no words of its own (copy deck, `updates.run.busy`). */
const runOnScreen = (after: UpdatesStatus | null): boolean => after !== null && runGoing(after)

/**
 * A hand-off answer as this place shows it (T7.1 part C; record §5.4 "Its answers"; token.json `token.window`):
 * `none` and `quitting` show nothing; `busy` its line unless the status shows a run or a hand-off; `aborted` "Cancelled."
 * only after this window's Cancel answered `stopping` (rulings Q5), else nothing (the restart dialog's "Not now", main's
 * question answered so); `expired` its line; a refusal its notice (`UPD-OLDER-THAN-DRIVE` too since T7.9 part B);
 * `confirm` the restart dialog. A call that rejected or answered nothing of the list shows `updates.restart.failed`.
 * T7.5b part B (record §6.10 "The channel"; answers.json `pressTexts`): a "Go back" press (`goBack`) reads
 * `updates.goBack.busy`, `.expired` and `.failed` in place of those three, and its refusal and dialog carry the press.
 */
function handoffOutcome(
  answer: HandoffAnswer | null,
  wasStopping: boolean,
  after: UpdatesStatus | null,
  label: OfferLabel,
  goBack: GoBackPress | null = null
): Outcome | null {
  const noAnswer: Outcome = { kind: 'handoffLine', key: goBack !== null ? 'updates.goBack.failed' : 'updates.restart.failed' }
  // A call that resolves with nothing (a stub, a channel that answers so) is no answer of the list.
  if (typeof answer !== 'object' || answer === null) return noAnswer
  const press = goBack !== null ? { goBack } : {}
  switch (answer.kind) {
    case 'none':
    case 'quitting':
      return null
    case 'busy':
      return runOnScreen(after) || (after !== null && after.handoff !== null)
        ? null
        : { kind: 'handoffLine', key: goBack !== null ? 'updates.goBack.busy' : 'updates.run.busy' }
    case 'aborted':
      return wasStopping ? { kind: 'handoffLine', key: 'updates.run.cancelled' } : null
    case 'expired':
      return { kind: 'handoffLine', key: goBack !== null ? 'updates.goBack.expired' : 'updates.restart.expired' }
    case 'refused':
      // UPD-OLDER-THAN-DRIVE too (T7.9 part B; fix round 1's F5 turned back): its notice text, as every refusal's.
      return { kind: 'handoffRefused', refusal: answer.refusal, recheck: answer.recheck === true, ...press }
    case 'confirm':
      return { kind: 'restart', token: answer.token, version: answer.version, mac: answer.mac === true, label, ...press }
    default:
      return noAnswer
  }
}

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
  /** "Restart and update" under this control, while main offers it (T7.1 part C): on the start-failure card, which has
   *  no prepared update's card (offers.json `places` row 2), with the help that names Settings. */
  readonly offer?: boolean
  /**
   * The hand-off's parts only (T7.9 part C; record §5.7 "Where the offers show": the hand-off's answer shows where the
   * button was pressed): its checks with their Cancel, its answers and the restart dialog, under an offer or the
   * `UPD-HELPER-BLOCKED` notice's button in a notice slot (Home, the unlock card). No import button, no line in its place,
   * no run and no import answer: that place has no import.
   */
  readonly handoffOnly?: boolean
  /** The notice slot above this control on the same screen (Settings → Updates, T7.9 part C, rulings Q15). */
  readonly slot?: SlotLink
  /** Where this control writes how it gives the focus to its import button by its rule (else the place), for Settings →
   *  Updates to call when it takes Home's "Try again" request, before the file window opens (T7.8 A3). */
  readonly focusHandle?: ImportFocusHandle
}

/** How an import place gives the focus to its import button, else to itself (`focusImport`); null until it renders. */
export interface ImportFocusHandle {
  focus: (() => void) | null
}

/**
 * What the notice slot of a screen shows, for the import place below it (T7.9 part C, rulings Q15): the slot writes the
 * code it shows and what takes the focus when it renders, before the import place renders in the same pass. An answer
 * refused with a code of `HELD_BY_SLOT` while the slot shows that code draws no second frame: the slot's `focus` takes
 * the focus. T7.9 part C fix round 1 (U-5): the unlock card's slot links the failure banner's import place for `box`
 * only (it writes no code there); while the slot's hand-off box shows a press made in the slot, that place draws none
 * of the hand-off's checks and answers.
 */
export interface SlotLink {
  code: string | null
  /** What takes the focus when this place leaves an answer to the slot: the older-than-drive notice's heading; the slot
   *  itself for `UPD-SYNCED-FOLDER` and `UPD-HELPER-BLOCKED`, whose notices have no heading (fix round 1, U-4); else
   *  null. _Was:_ `heading`, the older-than-drive notice's only. */
  focus: HTMLElement | null
  /** True while the slot's hand-off box shows the state's hand-off (a press made in the slot, in front). */
  box: boolean
}

/** The codes whose answer the slot's notice stands for (rulings Q15; T7.9 part C fix round 1, U-4: the two outcome
 *  codes an import or a hand-off can be refused with too). */
export const HELD_BY_SLOT: ReadonlySet<string> = new Set<string>([
  'UPD-OLDER-THAN-DRIVE',
  'UPD-SYNCED-FOLDER',
  'UPD-HELPER-BLOCKED'
])

/** True when the answer is a refusal of a code the slot above shows (rulings Q15). */
function heldBySlot(answer: Outcome | null, slot: SlotLink | undefined): boolean {
  if (answer === null || slot === undefined || slot.code === null || !HELD_BY_SLOT.has(slot.code)) return false
  return (answer.kind === 'refused' || answer.kind === 'handoffRefused') && answer.refusal.code === slot.code
}

/** The import button, or the line in its place, a run, or the last answer (record §3.7's order of places). */
export function ImportControl({
  updates,
  intro,
  keepWorking,
  inBanner = false,
  stagedLine = false,
  front = true,
  offer = false,
  handoffOnly = false,
  slot,
  focusHandle
}: ImportControlProps): JSX.Element {
  const i18n = useT()
  const { t } = i18n
  const copyPending = useSupportCopyPending()
  const copyWaited = useSupportCopyWaited()
  const { status, calling, stopping, outcome } = updates
  // The generic failure names the import ("Installing an update from a file isn't possible right now."): a notice slot's
  // hand-off box, which has no import, shows none (a hand-off call's own failure is its line `updates.restart.failed`).
  const failed = updates.failed && !handoffOnly
  const kit = isKit(status)
  const importRef = useRef<HTMLButtonElement>(null)
  // #1092 item 2: what the place's buttons are described by: the line above the import button, the old-file question's
  // text, and beside "Continue the update" the text it stands with.
  const introId = useId()
  const questionId = useId()
  const lineId = useId()
  const stillFinishId = useId()

  // A run on screen: this window's call (until main reports its state) or one main reports, wherever it started. A
  // notice slot's hand-off box shows none (it has no import).
  const run = !handoffOnly && status !== null && runOnScreenNow(updates, status) ? status.import : null
  // A hand-off's checks or main's question (T7.1 part C), when no run is on screen.
  const handoffNow = status !== null && run === null ? handoffShown(updates, status) : null
  // The notice slot linked to this place shows the hand-off in its own box (a press made there, the unlock card's, T7.9
  // part C fix round 1, U-5): this place draws none of its checks and answers, and keeps its own line.
  const slotBox = slot?.box === true
  const handoff = slotBox ? null : handoffNow
  const place = status === null || handoffOnly ? null : buttonPlace(status, i18n)
  // The import button stands wherever no line stands in its place: calm, through a run, under the old-file question.
  const offered = !handoffOnly && status !== null && place === null
  // While a run, a question, a call of this window or a hand-off stands, the button takes no press and keeps the focus
  // (G4); "Restart and update" follows the same rule (rulings Q13).
  const held = importHeld(updates)
  // The answer of the last call shows only when no run and no hand-off is on screen, and, for an import's answer, no
  // line stands in the button's place; a hand-off's answer shows below that line (rulings Q12), unless the linked slot's
  // box shows it (U-5). A refusal the notice slot above already shows draws no second frame (T7.9 part C, rulings Q15).
  const shownAnswer =
    run === null && handoffNow === null && outcome !== null && (isHandoffOutcome(outcome) ? !slotBox : offered)
      ? outcome
      : null
  const slotHolds = heldBySlot(shownAnswer, slot)
  const answer = slotHolds ? null : shownAnswer
  const handoffMessage =
    answer?.kind === 'handoffRefused'
      ? handoffRefusalMessage(answer.refusal, answer.recheck, i18n, answer.goBack ?? null, status)
      : null
  const offerVersion = offer ? readyOfferVersion(status) : null
  // "Continue the update" beside the line in the import button's place, whichever it is, while main offers `continue`
  // (T7.9 part C; record §5.7 "Where the offers show"; offers.json `places`, `importWhileInProgress`): in Settings →
  // Updates, the unlock screen's sheet (the create form's too) and the start-failure card. While main offers it
  // (`updates/applying/` exists) that line is `UPD-IN-PROGRESS`, or one the import's order puts before it under which
  // main does not refuse the call (`continue` reads no key and no policy, record §5.4 "Order before the lock"):
  // `UPD-NOT-AVAILABLE`, `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID`, which still shows; main offers none while
  // `UPD-NOT-A-DRIVE` or the `not-real` `UPD-CANT-WRITE-DRIVE` stands (S-9, the update walk's K2, owner 2026-12-13;
  // _Was:_ beside `UPD-IN-PROGRESS` only, so a policy line hid the offer there). The password card's failure banner shows
  // none: the card's notice place holds the offer there, so the card never shows it twice.
  const continueHere = place?.kind === 'notice' && (!inBanner || offer) && continueOffer(status) !== null
  // Beside a line other than `UPD-IN-PROGRESS` (whose own help names the button), the button would read as a
  // contradiction of its line ("...so updates can't be installed here."): one approved sentence stands in the line's
  // frame, under its text and before the button, `updates.offer.continue.stillFinish` (S-9, owner 2026-12-13; record
  // §5.7 "Where the offers show"). Like the line it has no live role, and the place's region never says it: the line in
  // the button's place is none of the texts the region says (record §3.7 "What a screen reader hears, and where the
  // focus goes"), so the sentence beside it is none either.
  const stillFinish = continueHere && place?.kind === 'notice' && place.message.code !== 'UPD-IN-PROGRESS'
  // T7.8 A8 (owner 2026-12-14, "Reuse Continue's help"): in that frame "What you can do" holds Continue's own help,
  // `updates.offer.continue.help`, in place of the line's (`updates.policy.managed.help`'s "ask your IT administrator"
  // contradicted the button beside it); no new text. _Was:_ the line's own help there too.
  // T7.5b part B (record §5.7 "Where the offers show"): for a "Go back" left unfinished (`mode` `back`) the sentence is
  // `updates.goBack.continue.stillFinish` and the help "Continue going back"'s own, `updates.goBack.continue.help`.
  const continuing = continueHere ? continueOffer(status) : null
  const continuingBack = continuing?.mode === 'back'
  const lineMessage =
    place?.kind === 'notice' && stillFinish
      ? withStartFileNote(
          { ...place.message, help: t(continuingBack ? 'updates.goBack.continue.help' : 'updates.offer.continue.help') },
          i18n
        )
      : null

  // ---- What the place's region says (T6.9b F1a, D-1 points 1 and 2; ruling G5) ----------------------------------------
  // `mark` names what stands on screen; a change of it is news, said in approved texts: a run's state (the copying once,
  // when it starts), an answer's line, a refusal's or the question's own text, and "prepared" in the card's two lines.
  let mark: unknown = 'unread'
  let lines: readonly string[] = []
  // The hand-off's "Checking whether…": a "Go back" press's own, `updates.goBack.checking` (T7.5b part B; record §6.10
  // "The channel"), while this window's press goes; a hand-off main reports to a screen opened since reads P7's.
  const checkingText = t(updates.pressing !== null ? 'updates.goBack.checking' : 'updates.run.checking')
  // This window's call that main does not report: at the press it is the checking state; between the end of a run main
  // reported and the call's answer (a status read can come first) it is nothing new.
  let unreported = false
  if (run !== null) {
    if (stopping) [mark, lines] = ['stopping', [t('updates.run.stopping')]]
    else if (run.state === 'committing') [mark, lines] = ['committing', [t('updates.run.committing')]]
    else if (run.state === 'copying') [mark, lines] = ['copying', [t('updates.run.copying', { pct: percent(run) })]]
    else if (run.state === 'choosing') [mark, lines] = ['choosing', [t('updates.run.choosing')]]
    else [mark, lines, unreported] = ['checking', [t('updates.run.checking')], run.state === 'idle']
  } else if (handoff !== null) {
    // The hand-off's checks (T7.1 part C; token.json `progress`): "Checking whether…" before the re-hash has read a
    // file (at the press, before main reports them, it is this window's call), then the re-hash's percent, said once
    // when it starts; main's question says nothing (main asks it in a dialog of its own).
    if (stopping) [mark, lines] = ['stopping', [t('updates.run.stopping')]]
    else if (handoff.state === 'asking') mark = 'handoff-asking'
    else if (handoff.done === 0 || handoff.total === 0) {
      ;[mark, lines, unreported] = ['handoff-checking', [checkingText], status?.handoff === null]
    } else [mark, lines] = ['handoff-rehash', [t('updates.restart.checking', { pct: handoffPercent(handoff) })]]
  } else if (calling === 'redeem') mark = 'redeem'
  // An answer before the line in the button's place: an import's answer stands only where no line stands, a hand-off's
  // below it (rulings Q12), and it is said.
  else if (answer !== null) [mark, lines] = [answer, answerLines(answer, i18n, status)]
  else if (place !== null) mark = place.kind === 'sweeping' ? 'sweeping' : place.message.code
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
    // This window's call that main no longer reports, after a state main reported: nothing new (an import's run, or a
    // hand-off's re-hash or main's question, T7.1 part C).
    const ended =
      unreported &&
      (before.mark === 'choosing' ||
        before.mark === 'copying' ||
        before.mark === 'committing' ||
        before.mark === 'handoff-rehash' ||
        before.mark === 'handoff-asking')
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
      // A run's or a hand-off's state passes; an answer, a removal and a failure are results, said at once.
      if ((run !== null || handoff !== null) && !failedNow) {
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

  // Rulings Q15 (T7.9 part C): a refusal the notice slot above already shows is drawn by that notice: it is not given
  // back, it is closed, and the slot's heading takes the focus (record §5.7 "The older-than-drive notice": its heading
  // takes the focus when it shows), from the place in front only; for `UPD-SYNCED-FOLDER` and `UPD-HELPER-BLOCKED`,
  // whose notices have no heading, the slot itself does (fix round 1, U-4). Nothing is said: the region's mark never
  // names it.
  useEffect(() => {
    if (!slotHolds || shownAnswer === null) return
    updates.drawn(shownAnswer)
    updates.closeOutcome()
    if (front) slot?.focus?.focus()
  }, [slotHolds, shownAnswer])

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
  // Written at each render, as the slot writes its link (T7.8 A3): the refs it reads are this control's own.
  if (focusHandle !== undefined) focusHandle.focus = focusImport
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
  // "Don't install this update" (its card is beside this control): the focus goes to this place's import button. So
  // does it when the prepared update's card, or an offer, leaves with the focus on a control inside it while the screen
  // stays (T7.1 part C and its fix round 1, F4: kind 1 removed the prepared update; `useLeaveWatch`). A discard moves the
  // focus at its press, so the card it removes leaves without it: one move, never two. The start-failure card's offer
  // (`offer`) is watched here, the card's in `StagedUpdateCard`.
  const offerRootRef = useLeaveWatch<HTMLDivElement>(offerVersion !== null, updates.noteOfferLeft)
  const discards = useRef(updates.discards)
  const offerLeaves = useRef(updates.offerLeaves)
  useLayoutEffect(() => {
    const discarded = updates.discards !== discards.current
    const offerLeft = updates.offerLeaves !== offerLeaves.current
    discards.current = updates.discards
    offerLeaves.current = updates.offerLeaves
    if (cancelLeft.current || ((discarded || offerLeft) && front)) focusImport()
    cancelLeft.current = false
  })
  // T7.8 A5: a hand-off's refusal drawn in this place stands above the prepared update's card (Settings → Updates, the
  // unlock screen's sheet) and pushes it down; the offer button that keeps the focus there is scrolled back into view,
  // as little as it takes. _Was:_ it could end up below the window, the focus out of sight.
  const refusalDrawn = handoffMessage !== null
  useLayoutEffect(() => {
    if (!refusalDrawn || !front) return
    const active = document.activeElement
    if (active instanceof HTMLButtonElement && updates.offerButtons.has(active)) active.scrollIntoView({ block: 'nearest' })
  }, [refusalDrawn])
  /** Where the focus goes when the restart dialog closes and the element it came from is gone or hidden (fix round 1,
   *  F3; record §3.7): to the place, that is its offer while one stands in the page (not hidden behind an open sheet and
   *  not `disabled`), else the import button by its rule, else the place itself. */
  const focusPlace = (): void => {
    const offer = [...updates.offerButtons].find((node) => shownInPage(node) && !node.disabled)
    if (offer !== undefined) offer.focus()
    else focusImport()
  }

  const failedLine = failed ? <Line text={t('updates.run.failed')} /> : null
  // Beside the import button or "Use this file anyway" once a copy call of this window has waited (T6.10a; #1092).
  const pendingLine =
    copyWaited && front && run === null && offered ? <Line text={t('updates.drive.sweeping')} /> : null
  // "Restart and update" under this control (`offer`): the drive check's text under it once a copy call has waited,
  // where no control above shows that text (a line in the import button's place, T7.1 part C).
  const offerPendingLine =
    status !== null &&
    copyWaited &&
    front &&
    status.drive.kind === 'prepared' &&
    !status.drive.inProgress &&
    !sweepingTextAbove(updates, status, i18n)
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
      {offered && intro !== null && (
        <p id={introId} className="hint">
          {intro}
        </p>
      )}
      {offered && (
        <div className="actions">
          <Button
            ref={importRef}
            variant={importVariant}
            aria-describedby={intro !== null ? introId : undefined}
            onClick={() => {
              if (importOffered(updates, i18n)) updates.startImport()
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
          : (
              <UpdateNotice
                message={lineMessage ?? place.message}
                helpOpen
                tone="warning"
                kit={kit}
                textId={lineId}
                actions={
                  // "Continue the update" beside the line in the button's place, in the frame's place for its buttons.
                  continueHere ? (
                    <OfferButton
                      updates={updates}
                      offer={{ kind: 'continue' }}
                      // "Continue going back to version {n}" for a "Go back" left unfinished (T7.5b part B).
                      label={continueLabel(continuing, i18n)}
                      held={held}
                      // Beside a line that says updates can't be installed, by the sentence that says this one can.
                      describedBy={stillFinish ? stillFinishId : lineId}
                    />
                  ) : undefined
                }
              >
                {/* S-9's follow-up: the sentence under the line's text, before the button (`stillFinish`). */}
                {stillFinish && (
                  <p id={stillFinishId}>{t(continuingBack ? 'updates.goBack.continue.stillFinish' : 'updates.offer.continue.stillFinish')}</p>
                )}
              </UpdateNotice>
            )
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
      {/* The hand-off's checks and their Cancel (T7.1 part C; record §5.4 "Progress and cancel"): no line and no Cancel
          while main's question is up; the Cancel is the run's (`updates:cancel`), never the hand-off channel. */}
      {handoff !== null &&
        (stopping ? (
          <Line text={t('updates.run.stopping')} />
        ) : handoff.state === 'asking' ? null : handoff.done === 0 || handoff.total === 0 ? (
          <Line text={checkingText} />
        ) : (
          <Progress
            label={t('updates.restart.checking', { pct: handoffPercent(handoff) })}
            value={handoff.done}
            max={handoff.total}
          />
        ))}
      {handoff !== null && !stopping && handoff.state === 'checking' && (
        <div className="actions">
          <Button ref={cancelRef} onClick={updates.cancel}>
            {t('common.cancel')}
          </Button>
        </div>
      )}
      {answer?.kind === 'confirm' && (
        <>
          <UpdateNotice message={oldFileMessage(answer.notice, i18n)} helpOpen={false} tone="warning" kit={kit} textId={questionId}>
            <p>{t('updates.staged.version', { version: answer.update.version })}</p>
          </UpdateNotice>
          <Warnings notices={answer.notices} kit={kit} />
          <div className="actions">
            <Button
              variant={answerVariant}
              aria-describedby={questionId}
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
              aria-describedby={questionId}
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
      {handoffMessage !== null && (
        <UpdateNotice
          message={handoffMessage}
          helpOpen
          tone="warning"
          dismiss={{
            kind: 'notice',
            onDismiss: () => {
              // A notice slot's box has no import button: its slot gives the focus to the notice that comes back (T7.8
              // A2). _Was:_ `focusImport()` there too, which gave it to the box's unnamed place.
              if (!handoffOnly) focusImport()
              updates.closeOutcome()
            }
          }}
          kit={kit}
        />
      )}
      {answer?.kind === 'line' && <Line text={t(answer.key)} />}
      {answer?.kind === 'handoffLine' && <Line text={t(answer.key)} />}
      {answer?.kind === 'staged' && stagedLine && (
        <p className="hint">
          <strong>{t('updates.staged.title')}</strong> {t('updates.staged.version', { version: answer.version })}
        </p>
      )}
      {offerVersion !== null && (
        <ReadyOffer
          updates={updates}
          version={offerVersion}
          help="noDiscard"
          held={held}
          pendingLine={offerPendingLine}
          rootRef={offerRootRef}
        />
      )}
      {/* T7.5b part B (record §6.10 "Where, at P8"): "Go back to version {n}" on the start-failure card, after "Restart
          and update", while main offers it. */}
      {offer && !handoffOnly && <GoBackCard updates={updates} framed={false} />}
      {/* The restart dialog after the answer `confirm` (T7.1 part C), from the place in front only. Always mounted, so
          the focus goes back to where it was when it closes, or to this place when that element is gone or hidden. */}
      <RestartDialog
        question={front && answer?.kind === 'restart' ? restartQuestion(answer, status) : null}
        onAnswer={updates.answerRestart}
        focusPlace={focusPlace}
      />
    </div>
  )
}

/**
 * The dialog's question for the answer `confirm` (T7.1 part C): the restart dialog, or for a "Go back" press its dialog
 * (T7.5b part B): `back` names the `confirm` answer's version `<t>` (record §6.10 "The order"), else the press's; a
 * `back` answer that names neither keeps the restart dialog's words, the one dialog that names no version.
 */
function restartQuestion(answer: Extract<Outcome, { kind: 'restart' }>, status: UpdatesStatus | null): RestartQuestion {
  const question = { mac: answer.mac, label: answer.label }
  const press = answer.goBack
  if (press === undefined) return question
  if (press.kind === 'continue') return { ...question, goBack: { kind: 'continue', to: press.to } }
  const version = answer.version ?? press.to
  if (version === null || status === null) return question
  return { ...question, goBack: { kind: 'back', version, runningVersion: status.runningVersion } }
}

/**
 * "Go back to version {n}" (app-update T7.5b part B; record §6.10 "Where, at P8"; T8.C's deck §3.2; go-back/offered.json
 * `places`, `keys`): while main offers it (`drive.goBack`), the card "Previous version" with its text naming both
 * versions and its button, described by that text (T7.8 A6's rule for an offer's button), never the view's primary. In
 * Settings → Updates and the unlock screen's sheet as a card of its own after the prepared update's (`framed`); on the
 * start-failure card inside the import's place. Its call is the place's import state's (`updates.goBack`), so its
 * checks, answer and dialog show in that place, by the import button's rule (`importHeld`); it is watched as an offer is
 * when it leaves the page with the focus inside it (fix round 1, F4).
 */
export function GoBackCard({ updates, framed = true }: { updates: UpdateImport; framed?: boolean }): JSX.Element | null {
  const { t } = useT()
  const textId = useId()
  const status = updates.status
  const version = goBackVersion(status)
  const rootRef = useLeaveWatch<HTMLElement>(version !== null, updates.noteOfferLeft)
  if (status === null || version === null) return null
  const body = (
    <>
      <h2>{t('updates.goBack.title')}</h2>
      <p id={textId}>{t('updates.goBack.text', { version, runningVersion: status.runningVersion })}</p>
      <div className="actions">
        <OfferButton
          updates={updates}
          offer={{ kind: 'back' }}
          label={t('updates.goBack.button', { version })}
          held={importHeld(updates)}
          describedBy={textId}
        />
      </div>
    </>
  )
  return framed ? (
    <section ref={rootRef} className="card">
      {body}
    </section>
  ) : (
    <div ref={rootRef}>{body}</div>
  )
}

/**
 * A callback ref for a part of the import that can leave while its screen stays: the prepared update's card, and the
 * offer in it or on the start-failure card (fix round 1, F4; record §3.7). When the part goes with the focus on a control
 * inside it, and the render that removes it no longer shows it, `onLeave` is told, and the import place in front gives
 * the focus to its import button. A part that goes with its whole screen (a lock, the unlock screen's sheet closed) has
 * no such render: the screen's own focus rule follows (the sheet's gives the focus back to its link). React detaches the
 * ref while the part is still in the page, so the focus is still inside it then.
 */
function useLeaveWatch<T extends HTMLElement>(shown: boolean, onLeave: () => void): (node: T | null) => void {
  const shownNow = useRef(shown)
  shownNow.current = shown
  const part = useRef<T | null>(null)
  return useCallback(
    (node: T | null) => {
      if (node === null && !shownNow.current && part.current?.contains(document.activeElement) === true) onLeave()
      part.current = node
    },
    [onLeave]
  )
}

/** A copying run's percent, as its line shows it. */
function percent(run: Extract<UpdatesStatus['import'], { state: 'copying' }>): number {
  return run.total > 0 ? Math.min(100, Math.floor((run.done / run.total) * 100)) : 0
}

/** The re-hash's whole percent of `done` in `total` (token.json `progress`), from whole numbers of bytes. */
function handoffPercent(handoff: Extract<HandoffRunStatus, { state: 'checking' }>): number {
  return handoff.total > 0 ? Math.min(100, Math.floor((handoff.done * 100) / handoff.total)) : 0
}

/** What the region says for an answer: its line, a refusal's or the question's own text, or the card's two lines. */
function answerLines(answer: Outcome, i18n: ReturnType<typeof useT>, status: UpdatesStatus | null): readonly string[] {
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
    // The hand-off's (T7.1 part C): a refusal's text, kind 2's lead line and then its verdict's text, each a line of its
    // own (ruling G5); the restart dialog speaks for itself. A refused "Go back" press's lead line first (T7.5b part B).
    case 'handoffRefused': {
      const message = handoffRefusalMessage(answer.refusal, answer.recheck, i18n, answer.goBack ?? null, status)
      const lead = message.lead !== undefined ? [message.lead] : []
      return answer.recheck && message.detail !== null ? [...lead, message.text, message.detail] : [...lead, message.text]
    }
    case 'handoffLine':
      return [t(answer.key)]
    case 'restart':
      return []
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
  const copyWaited = useSupportCopyWaited()
  const discardHintId = useId()
  // The card, and its offer, each when it leaves with the focus on a control inside it ("What you can do", "Don't install
  // this update", which keeps the focus while it is disabled) while the screen stays: kind 1 removed the prepared update,
  // or main no longer offers it (fix round 1, F4).
  const shownDrive = updates.status?.drive
  const shownStaged = shownDrive?.kind === 'prepared' ? shownDrive.staged : null
  const cardRef = useLeaveWatch<HTMLElement>(shownStaged !== null, updates.noteOfferLeft)
  const offerRef = useLeaveWatch<HTMLDivElement>(
    shownStaged !== null && readyOfferVersion(updates.status) === shownStaged.version,
    updates.noteOfferLeft
  )
  const status = updates.status
  if (status === null) return null
  const drive = status.drive
  if (drive.kind !== 'prepared' || drive.staged === null) return null
  const version = drive.staged.version
  const facts = stagedFactsFor(version)
  // Main would answer a discard `busy` while a hand-off goes (token.json `busy`, T7.1 part C).
  const busy = updates.calling !== null || runGoing(status) || status.handoff !== null || drive.sweeping || copyPending
  const kit = isKit(status)
  // Once a copy call of this window has waited (T6.10a; #1092), the drive check's text stands here only when the import
  // control above, which every place renders first, shows it nowhere: none of its own controls is on screen.
  const pendingHere = copyWaited && !drive.inProgress && !sweepingTextAbove(updates, status, i18n)
  return (
    <section ref={cardRef} className="card">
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
      {/* T7.1 part C: UPD-READY's text and "Restart and update", while main offers it for this version (offers.json
          `places` row 1), beside "Don't install this update", so the card's help names it. */}
      {readyOfferVersion(status) === version && (
        <ReadyOffer
          updates={updates}
          version={version}
          help="help"
          held={importHeld(updates)}
          pendingLine={false}
          rootRef={offerRef}
        />
      )}
      {/* The outcome of the last update shows in the screen's notice slot by its rank, never in this card (T7.9 part C;
          record §5.7 "One notice at a time"), and "Last update attempt" under the card "This version" (UpdatesTab). */}
      {!drive.inProgress && (
        <div className="actions">
          <Button aria-describedby={discardHintId} onClick={() => updates.discard(version)} disabled={busy}>
            {t('updates.staged.discard')}
          </Button>
          <span id={discardHintId} className="hint">
            {t('updates.staged.discardHint')}
          </span>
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
  if (runOnScreenNow(updates, status)) return false
  const place = buttonPlace(status, i18n)
  return place === null || place.kind === 'sweeping'
}
