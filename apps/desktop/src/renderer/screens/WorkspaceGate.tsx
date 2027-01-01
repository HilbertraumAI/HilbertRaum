import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Banner,
  BrandMark,
  Button,
  ErrorRegion,
  Modal,
  PasswordField,
  PasswordStrengthMeter,
  Progress,
  Spinner,
  Switch,
  passwordStrength
} from '../components'
import { useT } from '../i18n'
import type { MessageKey, MessageParams } from '@shared/i18n'
import type { UpdatesStatus } from '@shared/updates/import-types'
import {
  MIN_PASSWORD_LENGTH,
  type ModelVerifyProgress,
  type WorkspaceActionResult,
  type WorkspaceStateInfo
} from '@shared/types'
import {
  CREATE_FAILURE_KEYS,
  START_FAILURE_KEYS,
  UNLOCK_FAILURE_KEYS,
  startFailureKey,
  workspaceFailureParams,
  type WorkspaceFailureReason
} from '@shared/workspace-failure-keys'
import { PlaceQuestionCard } from './PlaceQuestionCard'
import {
  GoBackCard,
  ImportControl,
  StagedUpdateCard,
  importOffered,
  useUpdateImport,
  type SlotLink,
  type UpdateImport
} from './updates/ImportControl'
import { continueOffer } from './updates/ReadyOffer'
import { SupportCopy, isKit } from './updates/SupportCopy'
import { UpdateNotice, UpdateNoticeSlot } from './updates/UpdateNotice'
import { buttonPlace, lastAttemptText, macCacheCopyMessage, refusalMessage } from './updates/update-messages'

// The pre-app gate (spec §7.1 "show onboarding if first run" + unlock). Rendered before
// the normal sidebar whenever the workspace is `uninitialized` or `locked`.
//
// The CREATE path (guidelines §2) is a 3-step guided first run, full-window,
// no nav rail — (1) welcome + trust framing, (2) create the password (show-password
// toggle, honest strength hint that never blocks, paste/password managers work — WCAG
// 3.3.8), (3) an optional starter step that only appears when no AI model is installed
// on the drive. The UNLOCK path stays a single calm screen. #1146: where main asks where to keep the data, that
// question stands in place of step 1 (PlaceQuestionCard.tsx), and "Back" from step 2 leads to it again.
//
// Pre-unlock constraints: settings are unreadable (the gate follows the OS
// theme only, and resolves its LANGUAGE from the localStorage mirror — i18n record
// §3.2), and `listModels` needs an unlocked workspace — so the step-3 check runs
// AFTER create succeeds, before handing off to the shell. The password and derived key
// never leave the main process — this screen only sends the typed password.

interface Props {
  state: WorkspaceStateInfo
  /**
   * Called when the workspace is open. `landOn` is the screen the first-run flow ends
   * on ('chat' = the teaching empty state; step 3 may pick 'models'/'documents');
   * omitted on a plain unlock.
   */
  onUnlocked: (next: WorkspaceStateInfo, landOn?: string) => void
  /**
   * #955 item 3: main's state changed under the gate without anything opening: a create was refused as
   * `workspace_exists` (a workspace's key file put back while this create form was up) and main now reads `locked`.
   * The parent shows the gate for the new state, which switches it to its unlock form with the refusal in its banner,
   * so no restart is needed. Not `onUnlocked`: nothing is open, and the first run's landing must not run. Without it
   * the gate re-reads nothing and keeps the refusal on the create form.
   */
  onStateChange?: (next: WorkspaceStateInfo) => void
}

/** Which screen the create flow hands off to. */
type LandOn = 'chat' | 'models' | 'documents'

type CreatePhase = 'welcome' | 'password' | 'finishing' | 'starter'

type Failure = Extract<WorkspaceActionResult, { ok: false }>

// A failed unlock or create renders in the GATE's language (UI-languages owner call D-17 (a)):
// the copy for each `reason` comes from the tables in `shared/workspace-failure-keys.ts`, which
// say why and which test ties them to main's handlers.
function failureText(
  keys: Record<WorkspaceFailureReason, MessageKey | null>,
  failure: Failure,
  t: (key: MessageKey, params?: MessageParams) => string,
  appVersion: string | undefined
): string {
  // An own-property read: `reason` comes over IPC, and one naming an inherited member
  // (`toString`, `constructor`) would otherwise resolve to a function and garble the banner.
  const key = Object.hasOwn(keys, failure.reason) ? keys[failure.reason] : null
  // The parameters main fills its own message with: `{ min }` for create's too-short refusal (#807 A2), the floor main
  // refused with, and (app-update T2.6) this version's number from main's state and the update address for the
  // newer-workspace copy. Other keys ignore them.
  return key === null ? failure.message : t(key, workspaceFailureParams(appVersion))
}

/**
 * The text shown in place of a refusal's own when that one names "Install update from a file…" and the button is not on
 * the card: X01 (`main.workspace.newer`) and C01 (`main.workspace.schemaUnreadable`) do. Null: the refusal's own text.
 * - App-update T7.8 A4 (owner 2026-12-14, "New sentence"): a workspace refused as newer while an update started on this
 *   drive is still to be finished (main offers "Continue the update") names that button instead. Not for a "Go back" left
 *   unfinished: its button reads "Continue going back…", and it ends in an older version.
 * - Final review F1 (owner 2026-12-27): with any line in the button's place (`buttonPlace`: this copy can't install
 *   update files, it runs from no prepared drive, the policy, the updates folder, an unfinished update) the text names no
 *   button; the line under it says what helps in this copy.
 * A status not read yet (or whose first read failed) and the drive check keep the refusal's own text: the button may still
 * come. Asked at each render and never kept with the failure: at a slow start the status can arrive after the attempt.
 */
function textWithoutImport(
  reason: WorkspaceFailureReason | null,
  status: UpdatesStatus | null,
  i18n: ReturnType<typeof useT>
): MessageKey | null {
  if (status === null || (reason !== 'workspace_newer' && reason !== 'workspace_schema_unreadable')) return null
  if (reason === 'workspace_newer' && continueOffer(status)?.mode === 'forward') return 'main.workspace.newerInProgress'
  if (buttonPlace(status, i18n)?.kind !== 'notice') return null
  return reason === 'workspace_newer' ? 'main.workspace.newerNoImport' : 'main.workspace.schemaUnreadableNoImport'
}

/**
 * The refusals an update can fix (app-update T6.5, B2; record §3.4 (i)), on the unlock card and the create form alike
 * (CF-11): a workspace from a newer version (the vault-format refusal answers `workspace_newer` too), one this version
 * could not open, a schema it can't read. Their banner holds the import button, or the line in its place. A wrong
 * password, or any other refusal, offers none of its own; but a control that stood on the card when the password was
 * sent again, while the import held a run or an answer, stays in the next failure's banner until the next submit, also
 * once its run has ended and its answer was closed (T6.9b F1b, lens 4 m-6; the re-check's n-4), so such a banner may
 * hold a bare import button.
 */
const UPDATE_CAN_FIX: readonly WorkspaceFailureReason[] = ['workspace_newer', 'vault_open_failed', 'workspace_schema_unreadable']

/**
 * The failure banner of the gate's cards (SH-2, #145; #1024; app-update T6.5; T6.9b F1a, review-4 D-1 point 4, ruling
 * G2): `ErrorBanner`'s look and its always-mounted region (`ErrorRegion`), which holds the failure's text alone. The update
 * import stands after the region, inside the banner's box ("inside the failure banner", record §3.4 (i)), so a change of
 * the import is no change inside the region (T6.8's A3: each one re-read the whole failure) and the import says what is
 * news in its own polite region. The region is the same node before and after a failure arrives: one inserted already
 * holding its text is missed (#436, M-U1). Nothing inside it carries a live role either. _Was:_ `role="alert"` always,
 * so each start and each lock raised an alert with no words (#1093; what each form raises: `components/ErrorBanner.tsx`).
 */
function FailureBanner({
  message,
  failedCard = false,
  keep = false,
  children
}: {
  message: string | null
  /** The card itself is the failure (the start-failure card): its region has `role="alert"` from the start. Its text
   *  comes two frames after the card, and measured without the role Chromium raised no event for it (#1093). */
  failedCard?: boolean
  /** The import stays on the card with no failure shown (T6.9b F1b, lens 4 m-6): while a password sent again is being
   *  checked, the banner's run or answer is not taken off the card; the same control stands there, unbannered. */
  keep?: boolean
  children?: ReactNode
}): JSX.Element {
  const show = message !== null && message !== ''
  return (
    <div className={show ? 'banner banner-error' : undefined}>
      {show && (
        <span className="banner-icon" aria-hidden="true">
          ⚠
        </span>
      )}
      <div className={show ? 'banner-text' : undefined}>
        <ErrorRegion filled={failedCard || show}>{show ? message : null}</ErrorRegion>
        {(show || keep) && children}
      </div>
    </div>
  )
}

/** True while the gate's import state holds a run (this window's call, or one main reports), a hand-off main reports
 *  (T7.1 part C), or an answer on screen. */
function importHolds(updates: UpdateImport): boolean {
  return (
    updates.calling !== null ||
    updates.stopping ||
    updates.outcome !== null ||
    (updates.status !== null && (updates.status.import.state !== 'idle' || updates.status.handoff !== null))
  )
}

/**
 * The sheet behind the card's "Updates and help…" link (T6.5; copy deck §3.2; record §3.4 (ii), §3.7): the unlock
 * screen's one notice (code 29), the import with the intro on the unlock card only, the prepared update. It shares the
 * gate's one import state with the failure banner, so a run started in one shows in the other.
 */
function UpdatesSheet({
  open,
  onClose,
  updates,
  creating
}: {
  open: boolean
  onClose: () => void
  updates: UpdateImport
  creating: boolean
}): JSX.Element {
  const i18n = useT()
  const { t } = i18n
  return (
    <Modal open={open} onClose={onClose} title={t('gate.updates.title')} t={t}>
      <UpdateNoticeSlot place="gate" status={updates.status} />
      {/* The create form's sheet opens with the button: no workspace exists yet to stay locked (record §3.7). */}
      <ImportControl updates={updates} intro={creating ? null : t('gate.updates.intro')} keepWorking={false} />
      {/* T7.1 part C: "Restart and update" stands in the prepared update's card (offers.json `places` row 1). T7.9 part
          C: "Continue the update" stands beside the line in the import button's place, in the import control above
          (S-9: a policy line's too). */}
      <StagedUpdateCard updates={updates} />
      {/* T7.5b part B (record §6.10 "Where, at P8"): "Go back to version {n}" while main offers it, in the sheet from
          the unlock card and from the create screen alike. */}
      <GoBackCard updates={updates} />
      {/* T7.9 part C (record §5.7 "'Last update attempt'"): one plain line, no live role, no copy button. */}
      {updates.status?.drive.kind === 'prepared' && (
        <dl className="kv update-last-attempt">
          <dt>{t('updates.lastAttempt.label')}</dt>
          <dd>{lastAttemptText(updates.status.drive.lastAttempt, i18n)}</dd>
        </dl>
      )}
      {/* T6.10a (record §3.7): "Copy update details for support" with no reference, its line on what the details hold,
          and on a Kit the contact line, at the sheet's foot. */}
      <SupportCopy reference={null} kit={isKit(updates.status)}>
        <p className="hint">{t('updates.support.what')}</p>
      </SupportCopy>
    </Modal>
  )
}

/** The lock screen's banner for each `lockNotice` (#855, #875, #892): what the changes since the last lock were lost
 *  to, or (#911) that the start kept the only copy of the workspace because the encrypted file was missing. */
const LOCK_NOTICE_COPY: Record<NonNullable<WorkspaceStateInfo['lockNotice']>, MessageKey> = {
  working_copy_lost: 'gate.unlock.workingCopyLost',
  session_not_closed: 'gate.unlock.sessionNotClosed',
  session_not_closed_full: 'gate.unlock.sessionNotClosedFull',
  encrypted_file_missing: 'gate.unlock.encryptedFileMissing'
}

/** The banner key for the state's notice, or null. An own-property read, like {@link failureText}'s: the state comes
 *  over IPC. */
function lockNoticeKey(state: WorkspaceStateInfo): MessageKey | null {
  const notice = state.lockNotice
  return notice !== undefined && Object.hasOwn(LOCK_NOTICE_COPY, notice) ? LOCK_NOTICE_COPY[notice] : null
}

export function WorkspaceGate({ state, onUnlocked, onStateChange }: Props): JSX.Element {
  const creating = state.state === 'uninitialized'
  const [phase, setPhase] = useState<CreatePhase>('welcome')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  // Default to encrypted; only offer plaintext when policy + env allow it.
  const [mode, setMode] = useState<'encrypted' | 'plaintext_dev'>('encrypted')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The refusal's reason beside its text: the banner offers the update import for the reasons in UPDATE_CAN_FIX (T6.5).
  const [failedReason, setFailedReason] = useState<WorkspaceFailureReason | null>(null)
  // T6.9b F1b (lens 4 m-6; record §3.4 (i)): the banner's import stays on the card after the password is sent again
  // while the import state holds a run or an answer, whatever the next failure is: decided at each submit.
  const [importKept, setImportKept] = useState(false)
  // The sheet behind the card's "Updates and help…" link (T6.5).
  const [sheetOpen, setSheetOpen] = useState(false)
  // Set once create succeeds; the starter step hands it to the shell.
  const [createdState, setCreatedState] = useState<WorkspaceStateInfo | null>(null)
  // Live first-run checksum-verification progress (drives the determinate bar in the
  // 'finishing' step). Null until the first event lands — until then the bar is just the
  // calm "Setting things up…" hint.
  const [verifyProgress, setVerifyProgress] = useState<ModelVerifyProgress | null>(null)
  const finished = useRef(false)
  const i18n = useT()
  const { t, dataPlace } = i18n
  // App-update T6.12: "Use a workspace on this computer instead" closes the macOS notice for this run, in this gate's
  // memory only (the gate stays mounted until the first unlock, so a state handed in again does not bring it back). A
  // reload of the page before the first unlock mounts the gate again and shows the notice again (docs/app-updates.md
  // §3.6, the row "Use a workspace on this computer instead").
  const [macNoticeClosed, setMacNoticeClosed] = useState(false)

  // F20 (audit postmerge): the CREATE flow swaps the entire card per `phase`, so focus must
  // be steered to each new step's primary control — otherwise a keyboard / screen-reader user
  // who advances a step is dropped on <body> (worst on `password`, the most security-sensitive
  // step; and `finishing` had no focus target at all). WCAG 2.4.3 / 3.2.2. The welcome CTA
  // keeps its mount-time autoFocus (the initial step); these refs drive every later transition,
  // and — unlike `autoFocus` — re-fire when a step is re-entered (e.g. Back → forward again).
  const passwordInputRef = useRef<HTMLInputElement>(null)
  const finishingSkipRef = useRef<HTMLButtonElement>(null)
  const starterPrimaryRef = useRef<HTMLButtonElement>(null)
  // SH-12 (#145): the UNLOCK field's ref — after a wrong password, `setPassword('')` empties
  // the field and `!canSubmit` disables the submit button focus was sitting on, dead-ending
  // keyboard users (autoFocus fires only at mount). The retry path re-focuses the field.
  const unlockInputRef = useRef<HTMLInputElement>(null)
  // #1024: a back-end start that threw. The card's text goes into the always-mounted alert region two animation frames
  // AFTER the card has mounted, so the empty region is painted first and assistive tech hears the text as a change
  // inside a region that was already there (M-U1, #436); a region inserted already holding its text is missed. An
  // effect alone was not enough: measured in the dev app, the region and its text still landed in the same frame.
  const startFailed = state.state === 'start_failed'
  const startFailureText = startFailed ? t(startFailureKey(state.startFailure)) : null
  // App-update T6.5 (record §3.4, §3.5): one import state for the whole gate, read once at mount and shared by the
  // failure banner and the sheet. The start-failure card offers the import for the cause `other` only (a cause the gate
  // does not know reads as `other`); a card for another cause reads no update status (B5).
  const offersUpdates = !startFailed || startFailureKey(state.startFailure) === START_FAILURE_KEYS.other
  // App-update T6.12 (record §3.6 "What the gate shows"): the macOS notice, never on the start-failure card. While it
  // shows, nothing reads the update status; the screen after it reads it once.
  const macNotice = !startFailed && state.macCacheCopy === true && !macNoticeClosed
  const updates = useUpdateImport(offersUpdates && !macNotice)
  // T8.8a fix round 1, K1 (reviews r3 F1/F3, r4 m4): the sheet reads the status again as it opens, so an offer main made
  // after the gate's first read (nothing polls while nothing goes) shows in it.
  useEffect(() => {
    if (sheetOpen) updates.readAgain()
  }, [sheetOpen])
  // The unlock card's notice place, for the failure banner's import place (T7.9 part C fix round 1, U-5): while the
  // card's box shows a press made there, the banner draws none of that hand-off. The card writes no code into it (U-4's
  // one frame is Settings → Updates').
  const [cardLink] = useState<SlotLink>(() => ({ code: null, focus: null, box: false }))
  // App-update T7.9 part B (record §5.7 "The older-than-drive notice"; rulings Q14): main's state carries the newer
  // version the drive holds (the third start mode, or a "yes" main kept later in the run), and the notice stands in place
  // of the unlock or the create screen, never on the start-failure card. Its text waits for the running version: the
  // update status's, else the state's `appVersion` (the third mode's state carries it since fix round 1, B-3; _was:_ it
  // had none, so the text waited for the status there).
  const olderNotice = !startFailed && state.olderThanDrive !== undefined
  const olderRunning = updates.status?.runningVersion ?? state.appVersion ?? null
  const olderMessage =
    olderNotice && olderRunning !== null
      ? refusalMessage({ code: 'UPD-OLDER-THAN-DRIVE', params: { version: state.olderThanDrive!.version, runningVersion: olderRunning } }, i18n)
      : null
  // #1146: where the data is, said only without a doubt. With the data on the computer: that it is not on the drive the
  // app was started from. On a prepared drive: that this computer holds a workspace of its own too, which stays closed
  // (on the welcome step and on the lock screen, the first screen either way).
  const startedFromOtherDrive = dataPlace?.place === 'computer' && dataPlace.startedFromOtherDrive === true
  const computerAlso = dataPlace?.place === 'drive' && dataPlace.computerHoldsWorkspace === true && (
    <p className="hint">{t('gate.place.computerAlso')}</p>
  )
  // The password card's banner holds the import for a refusal an update can fix, and keeps it there after a password
  // sent again while the import holds a run or an answer (T6.9b F1b).
  const bannerImport = (failedReason !== null && UPDATE_CAN_FIX.includes(failedReason)) || importKept
  const withoutImport = textWithoutImport(failedReason, updates.status, i18n)
  const [startError, setStartError] = useState<string | null>(null)
  useEffect(() => {
    if (startFailureText === null) {
      setStartError(null)
      return
    }
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setStartError(startFailureText))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [startFailureText])
  // What "Copy details for support" did, for the status line under it (the gate has no toast host).
  const [copyStatus, setCopyStatus] = useState<string | null>(null)
  useEffect(() => {
    if (!creating) return // the UNLOCK path focuses its own field via autoFocus — don't disturb it.
    if (phase === 'password') passwordInputRef.current?.focus()
    else if (phase === 'finishing') finishingSkipRef.current?.focus()
    else if (phase === 'starter') starterPrimaryRef.current?.focus()
    // 'welcome' keeps its CTA autoFocus (initial step); the question in its place focuses its heading itself.
  }, [phase, creating])
  // App-update T6.9b F1a (lens 3 m7): the macOS notice is the whole screen and no live region says it, so its heading
  // takes the focus when it shows; a heading, so an Enter press quits nothing (ruling Q8).
  const macHeadingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (macNotice) macHeadingRef.current?.focus()
  }, [macNotice])
  // App-update T7.9 part B: the older-than-drive notice is the whole screen too; its heading takes the focus as the
  // macOS notice's does, so no button holds it and an Enter press quits nothing.
  const olderHeadingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (olderNotice) olderHeadingRef.current?.focus()
  }, [olderNotice])
  // The notice channel's `shown` (record §5.7 "When a shown notice is logged"), once per mount, when its text first
  // stands. The card never waits for the answer, and a call that fails changes nothing.
  const olderShown = useRef(false)
  useEffect(() => {
    if (olderMessage === null || olderShown.current) return
    olderShown.current = true
    try {
      void window.api.updatesNotice?.({ event: 'shown', code: 'UPD-OLDER-THAN-DRIVE' })?.catch(() => undefined)
    } catch {
      // A bridge without the channel, or one that throws: nothing to report.
    }
  }, [olderMessage])
  // The macOS notice reports `shown` the same way, once per mount of the gate, never awaited (T7.9 part C fix round 1,
  // U-8; record §5.7 "When a shown notice is logged", Q8): a state handed in again reports nothing more.
  const macShown = useRef(false)
  useEffect(() => {
    if (!macNotice || macShown.current) return
    macShown.current = true
    try {
      void window.api.updatesNotice?.({ event: 'shown', code: 'UPD-MAC-CACHE-COPY' })?.catch(() => undefined)
    } catch {
      // A bridge without the channel, or one that throws: nothing to report.
    }
  }, [macNotice])
  // No channel pushes a "yes" main found later in the run (`second-instance`, `activate`): a status answer that carries
  // one, on a state without it, reads main's state again and hands it up (#955 item 3's path), once per answer.
  const olderStatusRead = useRef<UpdatesStatus | null>(null)
  useEffect(() => {
    const status = updates.status
    if (status === null || olderStatusRead.current === status || state.olderThanDrive !== undefined || startFailed) return
    if (status.drive.kind !== 'prepared' || status.drive.olderThanDrive === null) return
    olderStatusRead.current = status
    // The read is this render's own (`readStateForOlder` is not a dependency): it runs once per answer.
    void readStateForOlder()
  }, [updates.status, state.olderThanDrive, startFailed])

  const usingPassword = !creating || mode === 'encrypted'
  // The strength meter is advisory; only the floor + match (and the main process's own
  // checks) gate submission.
  const canSubmit = creating
    ? mode === 'plaintext_dev'
      ? true
      : password.length >= MIN_PASSWORD_LENGTH && password === confirm
    : password.length > 0

  function finish(next: WorkspaceStateInfo, landOn: LandOn): void {
    if (finished.current) return
    finished.current = true
    onUnlocked(next, landOn)
  }

  // Step-3 gate: only show the starter step when NO chat model is installed on the
  // drive (commercial drives ship one preinstalled — they skip straight to Chat). The
  // first look at a multi-GB model file hashes it, which can take a while — the
  // "finishing" phase says so and stays skippable.
  async function completeCreate(next: WorkspaceStateInfo): Promise<void> {
    setCreatedState(next)
    setPhase('finishing')
    // Subscribe BEFORE the call so no early progress event is missed; the bar stays the
    // calm hint until (and unless) hashing actually starts.
    const unsubscribe = window.api.onModelVerifyProgress((p) =>
      setVerifyProgress((prev) => {
        if (prev && prev.runId !== p.runId) return prev // ignore a concurrent pass
        return p.done ? null : p
      })
    )
    try {
      // RT-3: lazy verification on the gate-into-chat path — hash only the active model on
      // a cold cache, not every multi-GB GGUF. The gate only needs to know a chat model is
      // present/usable; the start gate re-verifies the model it actually launches.
      const models = await window.api.listModels(true)
      const hasChatModel = models.some(
        (m) => m.role === 'chat' && (m.state === 'installed' || m.state === 'ready' || m.state === 'running')
      )
      if (finished.current) return
      if (hasChatModel) finish(next, 'chat')
      else setPhase('starter')
    } catch {
      // FE-E (full-audit-2026-06-29-followup, Phase 8): the workspace IS open, so we never
      // trap the user in the gate — but a genuine listModels/verify FAILURE (a throw, not an
      // empty list) used to drop them silently on Chat's generic "no model" empty state with
      // no explanation. Land them on the Models screen instead so the failure is surfaced
      // once where it's actionable. (An empty list — model genuinely absent — still routes to
      // the 'starter' step above; only a thrown error reaches here.)
      finish(next, 'models')
    } finally {
      unsubscribe()
    }
  }

  /**
   * #955 item 3: after a create refused as `workspace_exists`, re-read main's state. A workspace is on the drive after
   * all (main reads `locked`; its unlock runs the start's steps), so hand the state to the parent, which shows the
   * unlock form; the refusal goes with it, into the error region the two forms share (see the password card below).
   * False (the create form keeps the refusal) without a parent to tell, when the read fails, or when main still reads
   * another state.
   */
  async function switchedToUnlock(refusal: string): Promise<boolean> {
    if (!onStateChange) return false
    let next: WorkspaceStateInfo
    try {
      next = await window.api.getWorkspaceState()
    } catch {
      return false
    }
    if (next?.state !== 'locked') return false
    showFailure(refusal, 'workspace_exists')
    // Review R F-2: the card keeps its state across the switch, so "Show password" chosen on the create step would
    // leave the other workspace's password field unmasked; the unlock field starts masked, as on any unlock screen.
    setShowPassword(false)
    onStateChange(next)
    return true
  }

  /**
   * App-update T7.9 part B (rulings Q7): main kept an older-than-drive "yes" (an unlock or a create answered
   * `older_than_drive`, or a status answer carries it): read main's state again and hand it up, so the notice stands in
   * place of this card (#955 item 3's path). A read that fails shows the generic failure on the card; main's own text
   * never shows.
   */
  async function readStateForOlder(): Promise<void> {
    let next: WorkspaceStateInfo
    try {
      next = await window.api.getWorkspaceState()
    } catch {
      showFailure(t('gate.error.generic'), null)
      return
    }
    onStateChange?.(next)
  }

  /** The failure banner's text, and the refusal's reason beside it (null for none, or for a failure with no reason). */
  function showFailure(text: string | null, reason: WorkspaceFailureReason | null): void {
    setError(text)
    setFailedReason(reason)
  }

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (!canSubmit || busy) return
    setBusy(true)
    setImportKept(bannerImport && importHolds(updates))
    showFailure(null, null)
    try {
      if (creating) {
        const result = await window.api.createWorkspace(password, mode)
        if (result.ok) {
          await completeCreate(result.state)
        } else if (result.reason === 'older_than_drive') {
          // App-update T7.9 part B, fix round 1 (S-3): main checks a create attempt as it checks an unlock attempt; its
          // text is never shown, the notice is (read again).
          setPassword('')
          setConfirm('')
          await readStateForOlder()
        } else {
          const refusal = failureText(CREATE_FAILURE_KEYS, result, t, state.appVersion)
          setPassword('')
          setConfirm('')
          if (result.reason === 'workspace_exists' && (await switchedToUnlock(refusal))) return
          showFailure(refusal, result.reason)
          passwordInputRef.current?.focus() // SH-12: focus back to the field for the retry
        }
      } else {
        const result = await window.api.unlockWorkspace(password)
        if (result.ok) {
          onUnlocked(result.state)
        } else if (result.reason === 'older_than_drive') {
          // Rulings Q7: main answered before any attempt; its text is never shown, the notice is (read again).
          setPassword('')
          await readStateForOlder()
        } else {
          showFailure(failureText(UNLOCK_FAILURE_KEYS, result, t, state.appVersion), result.reason)
          setPassword('')
          // SH-12 (#145): without this, focus stays on the now-disabled submit button —
          // combined with a missed announcement the failure was entirely non-obvious to AT.
          unlockInputRef.current?.focus()
        }
      }
    } catch {
      showFailure(t('gate.error.generic'), null)
    } finally {
      setBusy(false)
    }
  }

  // Vertical brand lockup (guidelines §7): the sealed-room mark sits centered above the
  // edition word so "Lite" reads as part of the mark, not a loose label beside it. The mark
  // is theme-aware via CSS (gate-safe pre-unlock); the visible "HilbertRaum Lite" edition
  // line announces the brand, so the mark itself stays decorative. The edition line is English in
  // every UI language: CSS uppercases it, and uppercasing follows the language, so under
  // <html lang="tr"> it would read "HİLBERTRAUM LİTE" (second UI-languages wave owner call G-6, 2026-11-13).
  const brand = (
    <div className="gate-brand">
      <BrandMark size={36} />
      <span className="gate-brand-edition" lang="en">HilbertRaum Lite</span>
    </div>
  )

  // ---- #1024: the back end could not start ------------------------------------------
  //
  // Nothing can be unlocked or created in this run: no password field and no primary action (starting the app again is
  // the retry). The cause's text says what helps (a drive that can be written, free space), the code sits on a quiet
  // line (Diagnostics, where codes belong (guidelines §7), cannot be reached from here), and "Copy details for support"
  // copies the session's log lines, the one way they survive the quit of an encrypted workspace. For the cause `other`
  // (and a cause the gate does not know) the banner holds "Install update from a file…", or the line in its place (W-4,
  // app-update T6.5): a drive that can't be written or is full is not fixed by an update. No sheet and no link here.

  // #1024 CR-5: a live region announces a change, and the same text set again is none, so a second press was silent.
  // Each press empties the status first and sets its text two animation frames later, as the banner does: the empty
  // region is painted in between, and every press is heard.
  async function copyDetails(): Promise<void> {
    setCopyStatus(null)
    let status: string
    try {
      const lines = await window.api.getLogTail()
      // Final round: no lines, nothing for support: "Copied" would be untrue, so the clipboard is left as it is.
      const ok = lines.length > 0 && (await window.api.copyToClipboard(lines.join('\n')))
      status = t(ok ? 'diag.copied' : 'diag.copyFailed')
    } catch {
      status = t('diag.copyFailed')
    }
    requestAnimationFrame(() => requestAnimationFrame(() => setCopyStatus(status)))
  }

  if (startFailed) {
    const code = state.startFailure?.code ?? null
    return (
      <div className="gate-shell">
        <div className="gate-card card">
          {brand}
          <h1>{t('app.fatal.title')}</h1>
          {/* SH-2 (#145): always mounted; the text arrives after the mount (the effect above). The import stands after
              the alert region, inside the banner's box (T6.9b F1a); this card has no prepared update's card, so a
              prepared update shows as one plain line under the button (L4 m-1), and "Restart and update" under that
              line, with the help that names Settings (T7.1 part C; offers.json `places` row 2). */}
          <FailureBanner message={startError} failedCard>
            {offersUpdates && (
              <ImportControl updates={updates} intro={null} keepWorking={false} inBanner stagedLine offer />
            )}
          </FailureBanner>
          <p className="hint">{t('gate.startFailed.help')}</p>
          {code !== null && (
            <p className="hint">
              <code>{t('gate.startFailed.code', { code })}</code>
            </p>
          )}
          <div className="gate-start-failed-actions">
            <Button onClick={() => void copyDetails()}>{t('gate.startFailed.copyDetails')}</Button>
            {/* Always mounted, so its first message is announced too. */}
            <p className="hint" role="status">
              {copyStatus ?? ''}
            </p>
          </div>
        </div>
      </div>
    )
  }

  // ---- App-update T6.12: the macOS cache-copy notice (code 34) ----------------------
  //
  // A Mac copy started from the start file's cache folder with no drive root (F-21, W-58; record §3.6 "The macOS notice's
  // values"), in place of the unlock or the create screen, before either. Its help shows open and its "Details for
  // support" holds the reference line only (record §3.7). "Quit HilbertRaum" closes the window, and main quits on that
  // close while nothing is unlocked; "Use a workspace on this computer instead" closes the notice for this run and the
  // screen the state calls for follows. No update link, no sheet. No button takes the focus at mount, so an Enter press
  // quits nothing; the card's heading takes it (T6.9b F1a, lens 3 m7: the effect above), where a screen reader starts.
  if (macNotice) {
    return (
      <div className="gate-shell">
        <div className="gate-card card">
          {brand}
          <h1 ref={macHeadingRef} tabIndex={-1}>
            {t('updates.import.macCacheCopy.title')}
          </h1>
          <UpdateNotice message={macCacheCopyMessage(i18n)} helpOpen tone="warning" />
          <div className="gate-actions">
            <Button variant="primary" onClick={() => window.close()}>
              {t('updates.import.macCacheCopy.quit')}
            </Button>
            <Button onClick={() => setMacNoticeClosed(true)}>{t('updates.import.macCacheCopy.useComputer')}</Button>
          </div>
        </div>
      </div>
    )
  }

  // ---- App-update T7.9 part B: the older-than-drive notice (code 41) -----------------
  //
  // This copy is older than an app the drive holds (record §5.7 "Older than the drive", "The older-than-drive notice"):
  // in place of the unlock or the create screen, never beneath it. Its help shows open, and its "Details for support"
  // carries the copy button with its reference (record §3.7). One button, "Quit HilbertRaum", closes the window, and main
  // quits on that close while nothing is unlocked (shutdown.ts). No form, no link, no import. The heading takes the focus
  // (the effect above). The text waits for the running version (the third mode's first status answer).
  if (olderNotice) {
    return (
      <div className="gate-shell">
        <div className="gate-card card">
          {brand}
          <h1 ref={olderHeadingRef} tabIndex={-1}>
            {t('updates.offer.olderThanDrive.title')}
          </h1>
          {olderMessage !== null && (
            <UpdateNotice message={olderMessage} helpOpen tone="warning" kit={isKit(updates.status)} />
          )}
          <div className="gate-actions">
            <Button variant="primary" onClick={() => window.close()}>
              {t('updates.import.macCacheCopy.quit')}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  // ---- Create: the first run's welcome, finishing and starter steps ------------

  if (creating && phase === 'welcome' && state.placeQuestion !== undefined) {
    return (
      <PlaceQuestionCard
        question={state.placeQuestion}
        brand={brand}
        onComputer={() => setPhase('password')}
        onStateChange={onStateChange}
      />
    )
  }

  if (creating && phase === 'welcome') {
    return (
      <div className="gate-shell">
        <div className="gate-card card">
          {brand}
          <h1 className="gate-hero">{t('gate.welcome.title')}</h1>
          <p className="hint">{t('gate.welcome.intro')}</p>
          <p className="hint">
            <strong>{t('gate.welcome.stays')}</strong> {t('gate.welcome.staysRest')}
          </p>
          {computerAlso}
          <Button variant="primary" autoFocus onClick={() => setPhase('password')}>
            {t('gate.welcome.start')}
          </Button>
        </div>
      </div>
    )
  }

  if (creating && phase === 'finishing') {
    // Once weight hashing starts (a progress event with real work) the bare spinner gives
    // way to a determinate, byte-weighted bar with a "model N of M" label; before that —
    // and when everything is cached (no events) — the calm hint stays.
    const p = verifyProgress
    const pct =
      p && p.overallBytesTotal > 0
        ? Math.min(100, Math.round((p.overallBytesHashed / p.overallBytesTotal) * 100))
        : null
    return (
      <div className="gate-shell">
        <div className="gate-card card">
          {brand}
          <h1>{t('gate.finishing.title')}</h1>
          {p && pct != null && !p.done ? (
            <Progress
              label={t('gate.finishing.progress', {
                n: p.modelIndex,
                m: p.modelCount,
                name: p.displayName,
                pct
              })}
              value={p.overallBytesHashed}
              max={p.overallBytesTotal}
            />
          ) : (
            <p className="hint">
              <Spinner /> {t('gate.finishing.hint')}
            </p>
          )}
          <Button
            ref={finishingSkipRef}
            variant="ghost"
            onClick={() => createdState && finish(createdState, 'chat')}
          >
            {t('gate.finishing.skip')}
          </Button>
        </div>
      </div>
    )
  }

  if (creating && phase === 'starter') {
    return (
      <div className="gate-shell">
        <div className="gate-card card">
          {brand}
          <h1>{t('gate.starter.title')}</h1>
          <p className="hint">{t('gate.starter.noModel')}</p>
          <p className="hint">{t('gate.starter.optional')}</p>
          <div className="gate-actions">
            <Button variant="ghost" onClick={() => createdState && finish(createdState, 'chat')}>
              {t('gate.starter.skip')}
            </Button>
            <div className="gate-actions-main">
              <Button onClick={() => createdState && finish(createdState, 'documents')}>
                {t('gate.starter.addDocuments')}
              </Button>
              <Button
                ref={starterPrimaryRef}
                variant="primary"
                onClick={() => createdState && finish(createdState, 'models')}
              >
                {t('gate.starter.chooseModel')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ---- The password card: the create step (phase 'password') and the unlock screen --------
  //
  // One form for both (#955 item 3, walk round). A create refused because a workspace is on the drive after all
  // switches this card to the unlock screen, and the card keeps its always-mounted error region (SH-2) across the
  // switch, so the refusal arrives as a text change inside a region that was there before (#436, M-U1). A separate
  // unlock form, mounted by the switch, put in a region already holding the text: in the real app its insertion and its
  // text came in the same frame. Each child keeps its slot in both modes, so the DOM of each mode is what it was; the
  // fields are keyed by mode, so the unlock field mounts fresh and takes its `autoFocus` (a reused create field takes
  // none).
  const strength = passwordStrength(password)
  const noticeKey = creating ? null : lockNoticeKey(state)
  return (
    <div className="gate-shell">
      <form className="gate-card card" onSubmit={(e) => void submit(e)}>
        {brand}
        <h1>{creating ? t('gate.create.title') : t('gate.unlock.title')}</h1>
        <p className="hint">{creating ? t('gate.create.hint') : t('gate.unlock.hint')}</p>
        {startedFromOtherDrive && (
          <p className="hint">{creating ? t('gate.place.onComputerNew') : t('gate.place.onComputer')}</p>
        )}
        {!creating && computerAlso}

        {creating
          ? state.plaintextAllowed && (
              <Switch
                checked={mode === 'plaintext_dev'}
                onChange={(on) => setMode(on ? 'plaintext_dev' : 'encrypted')}
                label={t('gate.create.plaintextToggle')}
              />
            )
          : // #855: a lock finished at the last good snapshot because the working file was gone or
            // damaged. The state carries it until the next unlock: on what that lock returned, and
            // (#875) on getWorkspaceState() at the next start too, from the marker it left. #892: or
            // the start swept the session the app left when it ended without a lock, in words of
            // its own (and with the free-space advice when the drive was too full to lock).
            noticeKey !== null && <Banner tone="warning">{t(noticeKey)}</Banner>}

        {/* T7.9 part C (record §5.7 "The unlock card", rulings Q7): the card's one notice place, above the password field:
            the first of an outcome and an offer, with their buttons; the create form has no such place. A press made in
            it shows its checks and its answer there while the sheet is closed, its refusal in place of the notice; the
            failure banner's import draws none of it (`cardLink`) and keeps its own line. Its hand-off box stands back
            while the sheet is open, so a call's answer shows once (fix round 1, U-5). "Try again" (UPD-FALLBACK) opens
            the sheet, and starts the import there only where the import button takes a press (rulings Q13; U-1). */}
        {!creating && (
          <UpdateNoticeSlot
            place="card"
            status={updates.status}
            updates={updates}
            onTryAgain={() => {
              setSheetOpen(true)
              if (importOffered(updates, i18n)) updates.startImport()
            }}
            front={!sheetOpen}
            link={cardLink}
          />
        )}

        {creating ? (
          usingPassword && (
            <div className="gate-fields" key="create-fields">
              <PasswordField
                placeholder={t('gate.passwordPlaceholder')}
                value={password}
                inputRef={passwordInputRef}
                autoComplete="new-password"
                show={showPassword}
                onToggleShow={() => setShowPassword((v) => !v)}
                onChange={setPassword}
                t={t}
              />
              {password.length > 0 && <PasswordStrengthMeter strength={strength} t={t} />}
              {strength.hintKey && <p className="hint">{t(strength.hintKey, strength.hintParams)}</p>}
              <PasswordField
                placeholder={t('gate.create.confirmPlaceholder')}
                value={confirm}
                autoComplete="new-password"
                show={showPassword}
                onChange={setConfirm}
                t={t}
              />
              {confirm.length > 0 && confirm !== password && (
                <p className="hint warn">{t('password.mismatch')}</p>
              )}
            </div>
          )
        ) : (
          <div className="gate-fields" key="unlock-fields">
            <PasswordField
              placeholder={t('gate.passwordPlaceholder')}
              value={password}
              autoFocus
              inputRef={unlockInputRef}
              autoComplete="current-password"
              show={showPassword}
              onToggleShow={() => setShowPassword((v) => !v)}
              onChange={setPassword}
              t={t}
            />
          </div>
        )}

        {creating && mode === 'plaintext_dev' && (
          <Banner tone="warning">{t('gate.create.plaintextWarning')}</Banner>
        )}

        {/* SH-2 (#145): always-mounted so the FIRST failure is announced, and kept across the switch above. For a
            refusal an update can fix it holds the import (T6.5, record §3.4 (i)), after the alert region and inside the
            banner's box (T6.9b F1a, ruling G2), and its buttons are plain buttons, never a submit of this form (B1).
            While the sheet is open, the sheet's import is in front: the drive check's text stands there (rulings Q7),
            and only the sheet's region speaks (T6.9b F1a). After a password sent again it stays on the card while the
            import holds a run or an answer, the same control through the check and after the next failure (T6.9b F1b,
            lens 4 m-6). */}
        <FailureBanner message={withoutImport !== null ? t(withoutImport) : error} keep={importKept}>
          {bannerImport && (
            <ImportControl
              updates={updates}
              intro={null}
              keepWorking={false}
              inBanner
              stagedLine
              front={!sheetOpen}
              slot={creating ? undefined : cardLink}
            />
          )}
        </FailureBanner>

        {creating ? (
          <div className="gate-actions">
            <Button variant="ghost" disabled={busy} onClick={() => setPhase('welcome')}>
              {t('gate.create.back')}
            </Button>
            <Button type="submit" variant="primary" disabled={!canSubmit || busy}>
              {busy ? t('gate.create.submitBusy') : t('gate.create.submit')}
            </Button>
          </div>
        ) : (
          <Button type="submit" variant="primary" disabled={!canSubmit || busy}>
            {busy ? t('gate.unlock.submitBusy') : t('gate.unlock.submit')}
          </Button>
        )}

        {/* T6.5 (W-4, Q6): one quiet link in the footer of this card only, never on the create flow's other steps. */}
        <div className="gate-footer">
          <Button variant="ghost" size="sm" onClick={() => setSheetOpen(true)}>
            {t('gate.updates.link')}
          </Button>
        </div>
      </form>
      {/* Outside the form: nothing in the sheet takes part in the password form. */}
      <UpdatesSheet open={sheetOpen} onClose={() => setSheetOpen(false)} updates={updates} creating={creating} />
    </div>
  )
}
