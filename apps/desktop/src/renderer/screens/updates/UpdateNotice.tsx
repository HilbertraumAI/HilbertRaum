import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Banner, Button, type BannerTone } from '../../components'
import { useT } from '../../i18n'
import { RELEASES_ADDRESS, UPDATE_ADDRESS } from '@shared/update-address'
import type { UpdateNoticeCode, UpdateOutcome, UpdatesStatus } from '@shared/updates/import-types'
import type { UpdateSystem } from '@shared/updates/types'
import { isSupportReferenceCode } from '@shared/updates/support-reference'
import { HELD_BY_SLOT, ImportControl, importHeld, importOffered, type SlotLink, type UpdateImport } from './ImportControl'
import { OfferButton, continueLabel, continueOffer, readyOfferVersion } from './ReadyOffer'
import { StatusRegion, type Said } from './StatusRegion'
import { HELD_BUTTON_CLASS, SupportCopy, isKit, useSupportCopyPending } from './SupportCopy'
import {
  appDamagedMessage,
  continueOfferMessage,
  damagedOnDriveMessage,
  outcomeMessage,
  policyUnreadableMessage,
  readyOfferMessage,
  refusalMessage,
  reminderMessage,
  updatedMessage,
  updatedSummary,
  type UpdateMessage
} from './update-messages'
import { claimDamagedNotice, damagedNoticeOpen, hideReminder, localToday, readReminder } from './update-reminders'

// The frame of every update notice (app-update T6.4b; copy deck §3.3; docs/app-updates.md §3.7, §5.8), on Home, in
// Settings → Updates and on the unlock screen: the text, "What you can do" with the help and the "More help" line,
// "Details for support" with "Copy update details for support" (T6.10a) and the reference line, and the way it closes.
// A refusal shows its help open, so the address it names is on screen without a click; every other notice shows it
// closed. A reminder closes with "Hide for 6 months", another notice with the ✕ of `common.dismiss`, and a line in the
// import button's place not at all: it stays while its cause holds.
//
// T6.9b F1a (T6.8's A1 and A4; review-4 D-1 points 3 and 5): a notice is no live region of its own (its banner gets
// `role={null}`): one inserted already holding its text is not announced (#436), and opening one of its parts re-read
// the whole notice. What a place says goes into the place's own region: the import control's (`ImportControl.tsx`), and
// the notice slot's below, which says the next notice when one is closed.
//
// T7.9 part C (record §5.7 "The outcome notices' buttons", R-6): the frame has a place for a notice's own buttons
// (`actions`, after its two parts), and a heading for the older-than-drive notice, whose heading takes the focus. The two
// parts are one piece (`NoticeParts`), which the offers use too (blast-radius D40).

/** How a notice closes: none (a line in the button's place, the old-file question), or one of the two buttons. */
export type NoticeDismiss =
  | { readonly kind: 'reminder'; readonly onDismiss: () => void }
  | { readonly kind: 'notice'; readonly onDismiss: () => void }

export interface UpdateNoticeProps {
  readonly message: UpdateMessage
  /** Open on a refusal (an import's answer, a line in the button's place); closed on every other notice. */
  readonly helpOpen: boolean
  readonly tone?: BannerTone
  readonly dismiss?: NoticeDismiss
  /** Lines under the text, before "What you can do" (the old-file question's version line). */
  readonly children?: ReactNode
  /** On a Kit (`drive.supportEnd.state === 'month'`, record §8.3) the support contact line stands beside the copy
   *  button. */
  readonly kit?: boolean
  /** A heading above the text (the older-than-drive notice's title, T7.9 part C). */
  readonly heading?: ReactNode
  /** The notice's own buttons, in the frame's place for them, after its two parts (T7.9 part C; R-6). */
  readonly actions?: ReactNode
  /** The id of the notice's text, which the buttons that act on it are described by (T7.8 A6, as `ReadyOffer`'s; #1092). */
  readonly textId?: string
}

/**
 * "What you can do" and "Details for support" (T6.4b; T6.10a): the help with the "More help" line, and the copy button
 * (only for a code of SUPPORT_REFERENCE_CODES, so never on the offers, `UPD-UPDATED` or the macOS notice) above the
 * reference line. No notice stands inside a live region (T6.9b F1a), so the copy button's line is a status region of its
 * own everywhere. One piece for every notice and for the offers (T7.9 part C, blast-radius D40).
 */
export function NoticeParts({ message, helpOpen, kit }: { message: UpdateMessage; helpOpen: boolean; kit: boolean }): JSX.Element {
  const { t } = useT()
  return (
    <>
      {/* T6.9b F1a (lens 1 m-4, lens 2 m-2): the two parts and the copy line are keyed by the notice's code, so the next
          notice in the same place starts with its parts as the record sets them and no copy line of the one before. */}
      <details key={`${message.code}:help`} className="tech-details" open={helpOpen}>
        <summary>{t('updates.notice.help')}</summary>
        <div className="tech-details-body">
          <p>{message.help}</p>
          {message.startFile !== undefined && <p>{message.startFile}</p>}
          <p>{t('updates.notice.moreHelp', { address: UPDATE_ADDRESS, releasesAddress: RELEASES_ADDRESS })}</p>
        </div>
      </details>
      <details key={`${message.code}:details`} className="tech-details">
        <summary>{t('updates.notice.details')}</summary>
        <div className="tech-details-body">
          {isSupportReferenceCode(message.code) && <SupportCopy key={message.code} reference={message.code} kit={kit} />}
          <p className="hint">{t('updates.notice.reference', { code: message.code })}</p>
        </div>
      </details>
    </>
  )
}

export function UpdateNotice({
  message,
  helpOpen,
  tone = 'info',
  dismiss,
  children,
  kit = false,
  heading,
  actions,
  textId
}: UpdateNoticeProps): JSX.Element {
  const { t } = useT()
  return (
    <Banner
      tone={tone}
      t={t}
      // No live role of its own, wherever it stands (T6.9b F1a, D-1 point 3): the place's region says what is news.
      role={null}
      onDismiss={dismiss?.kind === 'notice' ? dismiss.onDismiss : undefined}
      action={
        dismiss?.kind === 'reminder' ? (
          <Button size="sm" aria-describedby={textId} onClick={dismiss.onDismiss}>
            {t('updates.reminder.dismiss')}
          </Button>
        ) : undefined
      }
    >
      {heading}
      {/* A refused "Go back" press's lead line, above the text (T7.5b part B; record §6.10 "The refusals' texts"). */}
      {message.lead !== undefined && <p>{message.lead}</p>}
      <p id={textId}>{message.text}</p>
      {message.detail !== null && <p>{message.detail}</p>}
      {children}
      {/* The banner itself is not keyed: it stays the same element. */}
      <NoticeParts message={message} helpOpen={helpOpen} kit={kit} />
      {actions != null && <div className="actions">{actions}</div>}
    </Banner>
  )
}

// ---- The notice slot -------------------------------------------------------------------------------------------------

/**
 * The places with a notice slot (record §5.7 "One notice at a time", "The unlock card"): Home, Settings → Updates, the
 * unlock screen's sheet (`gate`, PR-6b's: the sweep's notice only) and the unlock card's one notice place (`card`, T7.9
 * part C: the outcomes and the offers only).
 */
export type SlotPlace = 'home' | 'settings' | 'gate' | 'card'

/** The failure rank (record §5.7 "One notice at a time"; codes.json `ranks`): a hand-off or apply failure; a reverse
 *  apply's three (codes-p8.json `ranks.failure`, T7.5b part B). */
const FAILURE_CODES: ReadonlySet<UpdateOutcome['code']> = new Set([
  'UPD-HELPER-BLOCKED',
  'UPD-IO-ERROR',
  'UPD-TIMEOUT',
  'UPD-GO-BACK-BLOCKED',
  'UPD-GO-BACK-IO-ERROR',
  'UPD-GO-BACK-TIMEOUT'
])

/**
 * The outcomes and "Updated to version" closed in this process (record §5.7 "The notice channel": `outcome` is null for
 * the rest of the process once a `closed` of it counted; "`UPD-UPDATED`": until its ✕ reports `closed`): a ✕ closes the
 * notice for the window's life, whatever main answers, so it never comes back at a later mount in this run.
 */
const closedInRun = new Set<string>()
const runKey = (code: string, version: string): string => `${code} ${version}`

/** Whether "Updated to version" `version` was closed in this run, in Settings → Updates or on the "After the update"
 *  card (T8.10: the card's x closes Settings' notice with it, and Settings' ✕ the card's part (1)). */
export function updatedClosedInRun(version: string): boolean {
  return closedInRun.has(runKey('UPD-UPDATED', version))
}

/** The "After the update" card's x while its part (1) shows (T8.10; record §6.9): closed for the run, and `closed`
 *  reported for `UPD-UPDATED` as the slot's ✕ reports it. */
export function closeUpdatedForRun(version: string): void {
  closedInRun.add(runKey('UPD-UPDATED', version))
  reportNotice('closed', 'UPD-UPDATED')
}

/** Tells main a notice was shown or closed (record §5.7 "The notice channel"). Never awaited: the window never waits for
 *  the answer (N-9), and a call that fails or a bridge without the channel changes nothing. The "After the update"
 *  card reports its part (1) through it too (T8.10). */
export function reportNotice(event: 'shown' | 'closed', code: string): void {
  try {
    // Every code a slot shows is of the channel's closed list (record §5.7 "The notice channel").
    void window.api.updatesNotice?.({ event, code: code as UpdateNoticeCode })?.catch(() => undefined)
  } catch {
    // A bridge that throws: nothing to report.
  }
}

/** What the slot shows: one notice, chosen in the order of "One notice at a time" among those its place may show. */
type Choice =
  | { readonly kind: 'damaged' }
  | { readonly kind: 'appDamaged'; readonly systems: readonly UpdateSystem[] }
  | { readonly kind: 'outcome'; readonly outcome: UpdateOutcome }
  | { readonly kind: 'updated' }
  | { readonly kind: 'continue' }
  | { readonly kind: 'ready'; readonly version: string }
  | { readonly kind: 'older'; readonly version: string }
  | { readonly kind: 'policy' }
  | { readonly kind: 'reminder' }

export interface UpdateNoticeSlotProps {
  /**
   * Home shows the reminders and, once per start, code 29; Settings → Updates also code 33 (record §5.7). The unlock
   * screen's sheet (`gate`, T6.5) shows code 29 only, claimed like Home's once per start when the sheet renders it. T7.9
   * part C: Home and Settings → Updates show the outcomes, "Updated to version" and the older-than-drive notice too, and
   * Home the offers; the unlock card (`card`) the outcomes and the offers only (places.json `mayShow`). T8.3: Home and
   * Settings → Updates also show `UPD-APP-DAMAGED` (codes-p8.json `appDamaged`). T8.10: Home's slot no longer shows
   * "Updated to version", the "After the update" card's part (1) (codes-p8.json `ranks.homeSlotNeverChooses`).
   */
  readonly place: SlotPlace
  /** The last `updates:status` answer; null while unread or after a read that failed (then no notice). */
  readonly status: UpdatesStatus | null
  /** The place's import state, for the calls of the offers and of "Try again on this computer" (Home, the unlock card):
   *  their checks, answers and restart dialog show in the slot, where the button was pressed (record §5.7). In every
   *  place it gives "Try again" the import button's held marks where the import is not offered (T7.9 part C fix round
   *  1, U-1). */
  readonly updates?: UpdateImport
  /** `UPD-FALLBACK`'s "Try again" (record §5.7 "The outcome notices' buttons", rulings Q13): starts an import in the
   *  place's import, opening that place first from Home and the unlock card. */
  readonly onTryAgain?: () => void
  /** False while another place of the same state stands in front (the unlock card under the open sheet): the slot's
   *  hand-off box is then not shown, so a call's answer shows once (T7.9 part C fix round 1, U-5: the failure banner's
   *  import no longer counts; the slot's link tells it when the box holds the hand-off). */
  readonly front?: boolean
  /** What the slot shows, written for the import place below it on the same screen (rulings Q15). */
  readonly link?: SlotLink
  /** Home (T8.10; record §6.9): what the slot tells the "After the update" card below it. */
  readonly afterLink?: AfterLink
}

/** Home (T8.10; record §6.9): whether the slot shows a failure, an outcome or `UPD-APP-DAMAGED`, in which case the "After
 *  the update" card below it hides its part (1). */
export interface AfterLink {
  /** Written while the slot renders, so the card, which renders after it in the same pass, never shows part (1) beside
   *  such a notice, not for one commit either, and never reports it `shown` (as the import place's link, rulings Q15). */
  hidesUpdated: boolean
  /** Called after a commit in which the value turned, so the card's place renders again when the slot turned on its own
   *  (an outcome's ✕ brings part (1) back). */
  readonly turned: (hides: boolean) => void
}

/** What can take the focus inside the slot, in reading order: a notice's first control is its first part's summary. */
const FOCUSABLE = 'summary, a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * One update notice at a time (record §5.7, per place): a failure (`UPD-HELPER-BLOCKED`, `UPD-IO-ERROR`,
 * `UPD-TIMEOUT`); the outcome rank: code 29 (the sweep's notice; on Home and on the unlock screen's sheet once per start,
 * wherever it renders first), then "Updated to version", then an outcome of `last-result.txt`; an offer ("Continue the
 * update", "Restart and update", on Home and the unlock card; the older-than-drive notice on Home and in Settings →
 * Updates); code 33 (Settings → Updates only); a reminder (record §8.4). Closing one shows the next. The answer to an
 * import is not part of this order: it shows with the import.
 *
 * T6.9b F1a (review-4 D-1 point 5, D-2 point 3; T6.8's A2, lens 1 m-6): from its first notice on, the slot stands as an
 * element of its own, with its own polite region, empty at rest: nothing is said at mount (a notice that stands when the
 * screen opens is page content). When a notice is closed (its ✕, "Hide for 6 months") and another takes its place, the
 * region says the new notice's text, and the focus goes to the new notice's first control; when none is left, to the
 * slot itself (`tabIndex={-1}`), so the place in the page is kept.
 *
 * T6.9b F1b (lens 1 m-3): the once-per-start claim of code 29 is decided before the browser paints: a render that may
 * take it shows code 29 already (the claim is still open), and a layout effect takes it in the same commit, so the
 * notice behind code 29 is never put into the page first. A notice that takes another's place, or comes into an empty
 * slot, by a newer status (Home's next read while the drive check runs, lens 1 m-5) is news too: the region says it,
 * and the focus stays where it is. What stands at the first status answer is said by nothing.
 *
 * T7.9 part C (record §5.7 "When a shown notice is logged"): each code the slot shows is reported `shown` once per mount
 * of the slot, after the commit that put its text into the page, never awaited; an outcome's and "Updated to version"'s
 * ✕ reports `closed`, and the notice stays closed for the window's life whatever main answers. The older-than-drive
 * notice's heading takes the focus when it shows (no button does, so Enter quits nothing).
 */
export function UpdateNoticeSlot({
  place,
  status,
  updates,
  onTryAgain,
  front = true,
  link,
  afterLink
}: UpdateNoticeSlotProps): JSX.Element | null {
  const i18n = useT()
  const { t, lang } = i18n
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  // Bumped by "Hide for 6 months", so the reminder is read again from the stored dismissals.
  const [hides, setHides] = useState(0)
  const [damagedClaimed, setDamagedClaimed] = useState(false)
  const [said, setSaid] = useState<Said | null>(null)
  const [standing, setStanding] = useState(false)
  // Set by a close: the render after it says the next notice and moves the focus.
  const turned = useRef(false)
  // The code shown at the last status answer; undefined before the first answer.
  const lastCode = useRef<string | null | undefined>(undefined)
  const slotRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // The codes this mount of the slot has reported `shown` (record §5.7: at most once per mount of a place).
  const reported = useRef(new Set<string>())
  // A hand-off call pressed in this slot (record §5.7 "Where the offers show": its checks and answer show where the
  // button was pressed). The unlock card shares the gate's one import state with the sheet: a call pressed in the sheet
  // never shows here, so the press is forgotten whenever another place stands in front. A render-time update (React
  // renders again at once, before the commit), so it never outlives a render out of front, however brief the change;
  // a press out of front is not taken (T7.9 part C fix round 1, U-5).
  const [pressedHere, setPressedHere] = useState(false)
  if (!front && pressedHere) setPressedHere(false)
  const pressed = (): void => {
    if (front) setPressedHere(true)
  }
  // "Copy update details for support" of this window not answered yet: "Try again" is `disabled`, as the import button.
  const copyPending = useSupportCopyPending()
  // The notice's text, which the slot's own buttons are described by, as `ReadyOffer`'s is (T7.8 A6; rulings Q18; #1092).
  const textId = useId()

  const drive = status?.drive.kind === 'prepared' ? status.drive : null
  const damaged = drive?.notice != null
  const damagedShows =
    damaged && place !== 'card' && (place === 'settings' || damagedClaimed || damagedNoticeOpen())

  const reminder = useMemo(
    () => (status === null || place === 'gate' || place === 'card' ? null : readReminder(status)),
    [status, hides, place]
  )

  const close = (code: string) => (): void => {
    turned.current = true
    setClosed((prev) => new Set(prev).add(code))
  }
  /** An outcome's or "Updated to version"'s ✕: closed for the run, and `closed` reported (never awaited). */
  const closeForRun = (code: string, version: string) => (): void => {
    closedInRun.add(runKey(code, version))
    reportNotice('closed', code)
    close(runKey(code, version))()
  }
  const kit = isKit(status)

  // ---- The choice, in the order of "One notice at a time", among what this place may show ----
  let choice: Choice | null = null
  if (status !== null && drive !== null) {
    const outcome = drive.outcome
    const outcomeOpen = outcome !== null && place !== 'gate' && !closedInRun.has(runKey(outcome.code, outcome.version))
    const updated = drive.updated
    const offer = drive.offer
    const readyVersion = readyOfferVersion(status)
    const offersHere = place === 'home' || place === 'card'
    if (outcomeOpen && FAILURE_CODES.has(outcome.code)) choice = { kind: 'outcome', outcome }
    else if (damagedShows && !closed.has('UPD-FILE-DAMAGED-ON-DRIVE')) choice = { kind: 'damaged' }
    else if (
      // T8.3 (record §6.9 "The re-verification (2a)"): Home and Settings → Updates only, never the unlock card or the
      // sheet; right after the sweep's notice in the outcome rank.
      drive.appDamaged !== null &&
      (place === 'home' || place === 'settings') &&
      !closedInRun.has(runKey('UPD-APP-DAMAGED', status.runningVersion))
    ) {
      choice = { kind: 'appDamaged', systems: drive.appDamaged.systems }
    } else if (
      // T8.10 (record §5.7 "One notice at a time" (P8), §6.9): Settings → Updates only; on Home "Updated to version" is
      // the "After the update" card's part (1), so the line never stands twice.
      updated !== null &&
      place === 'settings' &&
      !updatedClosedInRun(updated.version)
    ) {
      choice = { kind: 'updated' }
    } else if (outcomeOpen) choice = { kind: 'outcome', outcome }
    else if (offersHere && offer?.kind === 'continue') choice = { kind: 'continue' }
    else if (offersHere && readyVersion !== null) choice = { kind: 'ready', version: readyVersion }
    else if ((place === 'home' || place === 'settings') && drive.olderThanDrive !== null) {
      choice = { kind: 'older', version: drive.olderThanDrive.version }
    } else if (place === 'settings' && drive.policy.file === 'unreadable' && !closed.has('UPD-POLICY-UNREADABLE')) {
      choice = { kind: 'policy' }
    } else if (reminder !== null) choice = { kind: 'reminder' }
  } else if (status !== null && reminder !== null) {
    // No prepared drive: only a reminder may show (record §8.4).
    choice = { kind: 'reminder' }
  }

  // A refusal of the slot's own hand-off call (an offer's, "Try again on this computer"'s) stands in the slot's place
  // while it shows: one notice at a time (record §5.7), the notice behind it back after its ✕.
  const boxRefusal = updates !== undefined && front && pressedHere && updates.outcome?.kind === 'handoffRefused'
  if (boxRefusal) choice = null

  // Home and the unlock screen's sheet claim code 29 (Settings → Updates shows it while the status carries it), only in
  // a render whose notice is code 29 (T7.9 part C fix round 1, U-6): a notice above it in the order leaves the claim
  // open, so code 29 shows once that notice is closed. The unlock card never shows it: it stays in the sheet's slot
  // (record §5.7 "The unlock card").
  const claims = (place === 'home' || place === 'gate') && choice?.kind === 'damaged'
  useLayoutEffect(() => {
    if (claims && !damagedClaimed && claimDamagedNotice()) setDamagedClaimed(true)
  }, [claims, damagedClaimed])

  const offerHeld = updates !== undefined && importHeld(updates)
  // `UPD-FALLBACK`'s "Try again" follows the import button's rule (T7.9 part C fix round 1, U-1): `disabled` while a
  // copy call of this window is pending, and, in Settings → Updates only, the button's held marks where the import is
  // not offered: there a press then does nothing. On Home (it opens Settings → Updates) and on the unlock card (it opens
  // the sheet) a press always acts, so it carries no held marks (the orchestrator's ruling on fix round 1's reading).
  const tryAgainMarked = place === 'settings' && updates !== undefined && !copyPending && !importOffered(updates, i18n)
  let shown: UpdateNoticeProps | null = null
  if (status !== null && choice !== null) {
    switch (choice.kind) {
      case 'damaged':
        shown = {
          message: damagedOnDriveMessage(i18n),
          helpOpen: false,
          tone: 'warning',
          dismiss: { kind: 'notice', onDismiss: close('UPD-FILE-DAMAGED-ON-DRIVE') },
          kit
        }
        break
      case 'appDamaged':
        shown = {
          // `.help` while "Go back" is offered (its version, T7.5b part B), else `.helpNoGoBack` (codes-p8.json
          // `appDamaged`). _Was:_ null, `.helpNoGoBack` always, until "Go back" was built.
          message: appDamagedMessage(choice.systems, drive?.goBack ?? null, status.runningVersion, i18n),
          helpOpen: false,
          tone: 'warning',
          dismiss: { kind: 'notice', onDismiss: closeForRun('UPD-APP-DAMAGED', status.runningVersion) },
          kit
        }
        break
      case 'outcome': {
        const { outcome } = choice
        const offer = drive?.offer ?? null
        // "Try again on this computer" (R-13): while `params.retry` holds, on Home and on the unlock card only, where the
        // offer does not stand beside it; it makes the offer's own call, as `offer.kind` says.
        const retry =
          outcome.code === 'UPD-HELPER-BLOCKED' &&
          outcome.params.retry &&
          (place === 'home' || place === 'card') &&
          updates !== undefined &&
          offer !== null
        // T7.5b part B (record §5.7 "The outcome notices' buttons"; codes-p8.json `goBackOutcomes`): UPD-GO-BACK-BLOCKED's
        // "Try again on this computer" while `params.retry` holds and "Go back" is offered, on Home and on the unlock card
        // only, where "Go back" does not stand; it makes the `back` call.
        const goBackRetry =
          outcome.code === 'UPD-GO-BACK-BLOCKED' &&
          outcome.params.retry &&
          (place === 'home' || place === 'card') &&
          updates !== undefined &&
          drive?.goBack != null
        shown = {
          message: outcomeMessage(outcome, status.runningVersion, i18n),
          helpOpen: false,
          tone: 'warning',
          dismiss: { kind: 'notice', onDismiss: closeForRun(outcome.code, outcome.version) },
          kit,
          actions:
            retry && updates !== undefined && offer !== null ? (
              <OfferButton
                updates={updates}
                offer={offer.kind === 'ready' ? { kind: 'ready', version: offer.version } : { kind: 'continue' }}
                label={t('updates.outcome.helperBlocked.retry')}
                held={offerHeld}
                describedBy={textId}
                onPress={pressed}
              />
            ) : goBackRetry && updates !== undefined ? (
              <OfferButton
                updates={updates}
                offer={{ kind: 'back' }}
                label={t('updates.outcome.helperBlocked.retry')}
                held={offerHeld}
                describedBy={textId}
                onPress={pressed}
              />
            ) : outcome.code === 'UPD-FALLBACK' && onTryAgain !== undefined ? (
              <Button
                aria-describedby={textId}
                onClick={onTryAgain}
                disabled={copyPending}
                aria-disabled={tryAgainMarked ? true : undefined}
                className={tryAgainMarked ? HELD_BUTTON_CLASS : undefined}
              >
                {t('updates.outcome.fallback.retry')}
              </Button>
            ) : undefined
        }
        break
      }
      case 'updated': {
        const updated = drive!.updated!
        const summary = updatedSummary(updated, lang)
        shown = {
          message: updatedMessage(updated, i18n),
          helpOpen: false,
          tone: 'success',
          dismiss: { kind: 'notice', onDismiss: closeForRun('UPD-UPDATED', updated.version) },
          kit,
          children:
            summary !== null ? (
              <>
                {/* T7.8 A10: an h2, under the page's h1 on Home and in Settings (the notice has no heading above it);
                    _was:_ an h3, the prepared update's card's level, with no h2 above it here. */}
                <h2 className="staged-summary-title">{t('updates.staged.summaryTitle')}</h2>
                <p>{summary}</p>
              </>
            ) : undefined
        }
        break
      }
      case 'continue':
        shown = {
          // A "Go back" left unfinished (`mode` `back`): the go-back text and "Continue going back" (T7.5b part B).
          message: continueOfferMessage(i18n, continueOffer(status)),
          helpOpen: false,
          kit,
          actions:
            updates !== undefined ? (
              <OfferButton
                updates={updates}
                offer={{ kind: 'continue' }}
                label={continueLabel(continueOffer(status), i18n)}
                held={offerHeld}
                describedBy={textId}
                onPress={pressed}
              />
            ) : undefined
        }
        break
      case 'ready':
        shown = {
          message: readyOfferMessage(choice.version, 'noDiscard', i18n),
          helpOpen: false,
          kit,
          actions:
            updates !== undefined ? (
              <OfferButton
                updates={updates}
                offer={{ kind: 'ready', version: choice.version }}
                label={t('updates.offer.ready.button')}
                held={offerHeld}
                describedBy={textId}
                onPress={pressed}
              />
            ) : undefined
        }
        break
      case 'older':
        shown = {
          message: refusalMessage(
            { code: 'UPD-OLDER-THAN-DRIVE', params: { version: choice.version, runningVersion: status.runningVersion } },
            i18n
          ),
          helpOpen: true,
          tone: 'warning',
          kit,
          heading: (
            <h2 ref={headingRef} tabIndex={-1} className="update-notice-title">
              {t('updates.offer.olderThanDrive.title')}
            </h2>
          ),
          // In an unlocked workspace's slot, "Quit HilbertRaum" asks main for the app's normal quit (T7.9 part B review
          // S-1): a page's own `window.close()` passes no close guard (record §3.6 "Quit HilbertRaum").
          actions: <Button onClick={() => askQuit()}>{t('updates.import.macCacheCopy.quit')}</Button>
        }
        break
      case 'policy':
        shown = {
          message: policyUnreadableMessage(i18n),
          helpOpen: false,
          tone: 'warning',
          dismiss: { kind: 'notice', onDismiss: close('UPD-POLICY-UNREADABLE') },
          kit
        }
        break
      case 'reminder': {
        const due = reminder!
        shown = {
          message: reminderMessage(due.notice, due.today, status.runningVersion, i18n),
          helpOpen: false,
          dismiss: {
            kind: 'reminder',
            onDismiss: () => {
              turned.current = true
              // The local date of the click, not of the render that showed the reminder (T6.9b F1b, lens 1 m-2; record
              // §8.4).
              hideReminder(due.notice.code, localToday())
              setHides((n) => n + 1)
            }
          },
          kit
        }
        break
      }
    }
  }

  // The hand-off box (T7.9 part C): the checks, answers and restart dialog of the slot's own calls.
  const box = updates !== undefined && front && pressedHere && (place === 'home' || place === 'card')

  // The slot stands from its first notice on (a render-time update: React renders again at once).
  if ((shown !== null || boxRefusal) && !standing) setStanding(true)
  const text = shown?.message.text ?? null
  const code = shown?.message.code ?? null
  // What this slot shows, for the import place below it, written before that place renders (rulings Q15), and again
  // after the commit, when the elements stand. Settings → Updates only: the unlock card's link tells the failure banner
  // whether the card's box holds the hand-off and nothing more (fix round 1, U-5), so the banner never closes an answer
  // the open sheet shows. What takes the focus: the older-than-drive notice's heading; the slot itself for an outcome
  // whose notice has no heading and whose answer the import place leaves to the slot (fix round 1, U-4).
  const linksCode = place === 'settings'
  const focusTarget = (): HTMLElement | null =>
    !linksCode
      ? null
      : choice?.kind === 'older'
        ? headingRef.current
        : choice?.kind === 'outcome' && HELD_BY_SLOT.has(choice.outcome.code)
          ? slotRef.current
          : null
  if (link !== undefined) {
    link.code = linksCode ? code : null
    link.focus = focusTarget()
    link.box = box
  }
  useLayoutEffect(() => {
    if (link !== undefined) link.focus = focusTarget()
    const before = lastCode.current
    if (status !== null) lastCode.current = code
    if (turned.current) {
      turned.current = false
      setSaid(text === null ? null : { lines: [text] })
      const slot = slotRef.current
      if (slot === null) return
      ;(slot.querySelector<HTMLElement>(FOCUSABLE) ?? slot).focus()
      return
    }
    // A newer status brought another notice (T6.9b F1b): said; the first status answer's notice is page content.
    if (before === undefined || status === null || code === before) return
    setSaid(text === null ? null : { lines: [text] })
  })

  // T7.8 A1, A2 (record §3.7 "What a screen reader hears, and where the focus goes"): the refusal of the slot's own
  // hand-off call takes the notice's place, so the pressed button ("Restart and update", "Continue the update", "Try
  // again on this computer") leaves the page; the focus goes to the refusal's first control. Its ✕ brings the notice
  // back; the focus goes to that notice's first control. Both by the slot's FOCUSABLE rule, else to the slot itself, and
  // only while the focus is in the slot or has fallen to the page; the box's own place never takes it (its ✕ hands it
  // here). _Was:_ the focus fell to the page at the refusal, and the ✕ gave it to the box's unnamed place.
  const boxRefusalWas = useRef(false)
  useLayoutEffect(() => {
    const turnedNow = boxRefusal !== boxRefusalWas.current
    boxRefusalWas.current = boxRefusal
    const slot = slotRef.current
    if (!turnedNow || !front || slot === null) return
    const active = document.activeElement
    if (active !== null && active !== document.body && active.isConnected && !slot.contains(active)) return
    ;(slot.querySelector<HTMLElement>(FOCUSABLE) ?? slot).focus()
  })

  // T8.10 (record §6.9): part (1) of the card below is hidden while this slot shows a failure, an outcome or
  // `UPD-APP-DAMAGED`; the sweep's `UPD-FILE-DAMAGED-ON-DRIVE` is an outcome there (§5.7: it "ranks with the outcomes",
  // first in that rank; T8.10 rulings-1 Q1). Written before the card renders in the same pass, so part (1) never stands
  // beside one, not for one commit either (a layout effect alone would let the card's effects report it `shown`
  // first); the turn then renders the card's place again, for a slot that turned on its own.
  const hidesUpdated =
    shown !== null && (choice?.kind === 'outcome' || choice?.kind === 'damaged' || choice?.kind === 'appDamaged')
  if (afterLink !== undefined) afterLink.hidesUpdated = hidesUpdated
  useLayoutEffect(() => {
    afterLink?.turned(hidesUpdated)
  }, [afterLink, hidesUpdated])

  // `shown`, once per mount for each code, after the commit that put its text into the page; never awaited (N-9).
  useEffect(() => {
    if (code === null || reported.current.has(code)) return
    reported.current.add(code)
    reportNotice('shown', code)
  }, [code])

  // The older-than-drive notice's heading takes the focus when it shows (record §5.7 "The older-than-drive notice").
  const olderShows = choice?.kind === 'older'
  useEffect(() => {
    if (olderShows) headingRef.current?.focus()
  }, [olderShows])

  if (shown === null && !standing) return null
  return (
    <div ref={slotRef} className="update-notice-slot" tabIndex={-1}>
      <StatusRegion said={said} />
      {shown !== null && <UpdateNotice {...shown} textId={textId} />}
      {box && updates !== undefined && (
        <ImportControl updates={updates} intro={null} keepWorking={false} handoffOnly front={front} />
      )}
    </div>
  )
}

/** "Quit HilbertRaum" in an unlocked workspace's slot: main's normal quit through the one channel registered only on the
 *  unlocked surface (T7.9 part B review S-1). Never awaited; a bridge without it changes nothing. */
function askQuit(): void {
  try {
    void window.api.quitApp?.()?.catch(() => undefined)
  } catch {
    // A bridge that throws: nothing happens, as a press of a button that is gone.
  }
}
