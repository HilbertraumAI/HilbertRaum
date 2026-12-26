import type {
  HandoffRefusal,
  ImportRefusal,
  ImportUpdateFacts,
  ImportWarning,
  OldFileNotice,
  UpdatesStatus
} from '@shared/updates/import-types'

// What this window keeps of its imports, in memory only (no storage of any kind): the facts of the prepared update
// below, and the last answer that no screen held (the end of this file).
//
// What this window knows of the prepared update beyond its version (app-update T6.4b; blast-radius rulings Q4): the
// `issued` text, the summary and the two warnings exist only in this window's own `updates:importFile` answer and in the
// `copying` and `committing` status of its run; `status.drive.staged` carries the version alone. Settings → Updates
// and the unlock screen's sheet read the facts here, keyed by that version. Memory only, no storage of any kind: a
// reload or a new start loses them, which is the copy deck's "prepared in an earlier session" (the card then shows the
// version alone).

/** The facts of one prepared update, as its import answered them. */
export interface StagedFacts {
  readonly version: string
  readonly issued: string | null
  readonly summary: string | null
  readonly notices: readonly ImportWarning[]
}

let facts: StagedFacts | null = null

/** Keeps the facts of an import's answer or of its run (`copying`, `committing`). */
export function rememberStagedFacts(update: ImportUpdateFacts, notices: readonly ImportWarning[]): void {
  facts = { version: update.version, issued: update.issued, summary: update.summary, notices: [...notices] }
}

/** The facts kept for `version`, or null (none kept, or kept for another version). */
export function stagedFactsFor(version: string): StagedFacts | null {
  return facts !== null && facts.version === version ? facts : null
}

/**
 * Follows every `updates:status` answer: a run that copies or commits brings its facts; with no run, a drive that holds
 * no prepared update, or one of another version, ends what was kept (rulings Q4).
 */
export function followStatus(status: UpdatesStatus): void {
  const run = status.import
  if (run.state === 'copying' || run.state === 'committing') {
    rememberStagedFacts(run.update, run.notices)
    return
  }
  if (run.state !== 'idle' || facts === null) return
  const staged = status.drive.kind === 'prepared' ? status.drive.staged : null
  if (staged === null || staged.version !== facts.version) facts = null
}

/** What the last call of this window answered, as an import place shows it until the next one (`ImportControl.tsx`). */
export type ImportOutcome =
  | { readonly kind: 'refused'; readonly refusal: ImportRefusal }
  | {
      readonly kind: 'confirm'
      readonly token: string
      readonly update: ImportUpdateFacts
      readonly notice: OldFileNotice
      readonly notices: readonly ImportWarning[]
    }
  | {
      readonly kind: 'line'
      readonly key: 'updates.run.cancelled' | 'updates.run.busy' | 'updates.run.expired' | 'updates.staged.discarded'
    }
  /** The update this window's import prepared (T6.9b F1a: said, and shown in a failure banner, L4 m-1). */
  | { readonly kind: 'staged'; readonly version: string }
  // The hand-off's answers (P7, T7.1 part C; docs/app-updates.md §5.4 "Its answers", §3.7): they show in the import
  // place, as the import's do.
  /** A refusal (`recheck`: kind 2, shown under the lead line `updates.restart.recheckLead`; `goBack`: the "Go back"
   *  press it answers, T7.5b part B, shown with its own texts or under `updates.goBack.refusedLead`). */
  | { readonly kind: 'handoffRefused'; readonly refusal: HandoffRefusal; readonly recheck: boolean; readonly goBack?: GoBackPress }
  /** An end without a code: `busy` with nothing on screen, `aborted` after this window's Cancel answered `stopping`,
   *  `expired`, and the generic failure of a call the channel rejected or answered with no answer of the list; a "Go
   *  back" press's own `busy`, `expired` and failure (T7.5b part B; record §6.10 "The channel"). */
  | {
      readonly kind: 'handoffLine'
      readonly key:
        | 'updates.run.busy'
        | 'updates.run.cancelled'
        | 'updates.restart.expired'
        | 'updates.restart.failed'
        | 'updates.goBack.busy'
        | 'updates.goBack.expired'
        | 'updates.goBack.failed'
    }
  /** `confirm`: the restart dialog's question, with its token, `mac`, and the label of the button pressed (rulings Q3):
   *  "Restart and update" or, since T7.9 part C, "Continue the update" (after the `UPD-HELPER-BLOCKED` notice's "Try again
   *  on this computer", the label of the offer whose call it makes: record §5.4 "The restart dialog"). T7.5b part B: the
   *  "Go back" dialog for a `back` press, the "Continue going back" dialog for a `continue` one (`goBack`). */
  | {
      readonly kind: 'restart'
      readonly token: string
      readonly version: string | null
      readonly mac: boolean
      readonly label: OfferLabel
      readonly goBack?: GoBackPress
    }

/** The label of an offer's own button (record §5.7 `offer`: it always reads so); "Go back to version {n}" (T7.5b). */
export type OfferLabel = 'updates.offer.ready.button' | 'updates.offer.continue.button' | 'updates.goBack.button'

/**
 * A "Go back" press (T7.5b part B; record §6.10 "The channel"): the `back` call, or the `continue` call of a "Go back"
 * left unfinished (`offer.mode` `back`), with the version it goes back to as the press saw it (`drive.goBack`'s, or the
 * offer's `to`; null when none was read). Its states, answers and dialog read the go-back texts.
 */
export interface GoBackPress {
  readonly kind: 'back' | 'continue'
  readonly to: string | null
}

// This window's last answer that no screen held (T6.9b F1b, lens 4 M-4; docs/app-updates.md §3.7): main's run goes on
// when the screen that called unmounts (a tab left, as "You can keep working while this runs." invites, or a lock), so
// its answer can come back to a screen that is gone. It is kept here until an import place of this window takes it:
// the next one whose status read shows no run, or one that stands already, which is told when it is kept. Taking it
// empties it, so one answer shows once. A prepared update is not kept: its card shows it from the status, with the
// facts above, as before.

let unheld: ImportOutcome | null = null
const unheldListeners = new Set<() => void>()

/** Keeps an answer whose screen is gone, and tells the import places that stand. */
export function keepUnheldOutcome(outcome: ImportOutcome): void {
  unheld = outcome
  for (const listener of [...unheldListeners]) listener()
}

/** The answer kept for a later screen, or null; taking it empties it. */
export function takeUnheldOutcome(): ImportOutcome | null {
  const outcome = unheld
  unheld = null
  return outcome
}

/** Calls `listener` whenever an answer is kept; returns the way to stop. */
export function onUnheldOutcome(listener: () => void): () => void {
  unheldListeners.add(listener)
  return () => {
    unheldListeners.delete(listener)
  }
}

// This window's Cancel of the hand-off that goes (T7.1 part C, fix round 1, F1; docs/app-updates.md §3.7, rulings Q5):
// the hand-off's answer `aborted` shows "Cancelled." only after a Cancel of this window that answered `stopping`, on
// whichever screen of the window it was pressed. The screen that made the call may be gone by then (a tab left and opened
// again), so the mark is the window's, beside the kept answer. One mark serves: main answers a second hand-off `busy`.

let handoffStopping = false

/** Marks that a Cancel of this window answered `stopping` while a hand-off stood on screen. */
export function markHandoffStopping(): void {
  handoffStopping = true
}

/** Whether such a Cancel came since the last take; taking it clears it (the hand-off call does, as it starts and ends). */
export function takeHandoffStopping(): boolean {
  const was = handoffStopping
  handoffStopping = false
  return was
}
