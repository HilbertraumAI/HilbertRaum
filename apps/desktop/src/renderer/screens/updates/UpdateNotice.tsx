import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Banner, Button, type BannerTone } from '../../components'
import { useT } from '../../i18n'
import { RELEASES_ADDRESS, UPDATE_ADDRESS } from '@shared/update-address'
import type { UpdatesStatus } from '@shared/updates/import-types'
import { isSupportReferenceCode } from '@shared/updates/support-reference'
import { StatusRegion, type Said } from './StatusRegion'
import { SupportCopy, isKit } from './SupportCopy'
import { damagedOnDriveMessage, policyUnreadableMessage, reminderMessage, type UpdateMessage } from './update-messages'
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
}

export function UpdateNotice({ message, helpOpen, tone = 'info', dismiss, children, kit = false }: UpdateNoticeProps): JSX.Element {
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
          <Button size="sm" onClick={dismiss.onDismiss}>
            {t('updates.reminder.dismiss')}
          </Button>
        ) : undefined
      }
    >
      <p>{message.text}</p>
      {message.detail !== null && <p>{message.detail}</p>}
      {children}
      {/* T6.9b F1a (lens 1 m-4, lens 2 m-2): the two parts and the copy line are keyed by the notice's code, so the next
          notice in the same place starts with its parts as the record sets them and no copy line of the one before.
          The banner itself is not keyed: it stays the same element. */}
      <details key={`${message.code}:help`} className="tech-details" open={helpOpen}>
        <summary>{t('updates.notice.help')}</summary>
        <div className="tech-details-body">
          <p>{message.help}</p>
          <p>{t('updates.notice.moreHelp', { address: UPDATE_ADDRESS, releasesAddress: RELEASES_ADDRESS })}</p>
        </div>
      </details>
      <details key={`${message.code}:details`} className="tech-details">
        <summary>{t('updates.notice.details')}</summary>
        <div className="tech-details-body">
          {/* T6.10a (record §3.7 "The notices that carry 'Copy details for support'"): "Copy update details for
              support" with the notice's own code as its reference and, on a Kit, the contact line, above the reference
              line; only for a code of SUPPORT_REFERENCE_CODES, so never on the macOS notice (code 34). No notice stands
              inside a live region (T6.9b F1a), so its line is a status region of its own everywhere. */}
          {isSupportReferenceCode(message.code) && <SupportCopy key={message.code} reference={message.code} kit={kit} />}
          <p className="hint">{t('updates.notice.reference', { code: message.code })}</p>
        </div>
      </details>
    </Banner>
  )
}

export interface UpdateNoticeSlotProps {
  /**
   * Home shows the reminders and, once per start, code 29; Settings → Updates also code 33 (record §5.7). The unlock
   * screen's sheet (`gate`, T6.5) shows code 29 only, claimed like Home's once per start when the sheet renders it.
   */
  readonly place: 'home' | 'settings' | 'gate'
  /** The last `updates:status` answer; null while unread or after a read that failed (then no notice). */
  readonly status: UpdatesStatus | null
}

/** What can take the focus inside the slot, in reading order: a notice's first control is its first part's summary. */
const FOCUSABLE = 'summary, a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * One update notice at a time (record §5.7, per place): the first of code 29 (the sweep's notice; on Home and on the
 * unlock screen's sheet once per start, wherever it renders first), code 33 (Settings → Updates only) and a reminder
 * (record §8.4). Closing one shows the next. The answer to an import is not part of this order: it shows with the import.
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
 */
export function UpdateNoticeSlot({ place, status }: UpdateNoticeSlotProps): JSX.Element | null {
  const i18n = useT()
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

  const drive = status?.drive.kind === 'prepared' ? status.drive : null
  const damaged = drive?.notice != null
  // Home and the unlock screen's sheet claim code 29 (Settings → Updates shows it while the status carries it).
  const claims = place !== 'settings' && damaged
  useLayoutEffect(() => {
    if (claims && !damagedClaimed && claimDamagedNotice()) setDamagedClaimed(true)
  }, [claims, damagedClaimed])
  const damagedShows = damaged && (place === 'settings' || damagedClaimed || damagedNoticeOpen())

  const reminder = useMemo(() => (status === null ? null : readReminder(status)), [status, hides])

  const close = (code: string) => (): void => {
    turned.current = true
    setClosed((prev) => new Set(prev).add(code))
  }
  const kit = isKit(status)

  let shown: UpdateNoticeProps | null = null
  if (status === null) {
    // No notice before the first answer, nor after a read that failed.
  } else if (damagedShows && !closed.has('UPD-FILE-DAMAGED-ON-DRIVE')) {
    shown = {
      message: damagedOnDriveMessage(i18n),
      helpOpen: false,
      tone: 'warning',
      dismiss: { kind: 'notice', onDismiss: close('UPD-FILE-DAMAGED-ON-DRIVE') },
      kit
    }
  } else if (place === 'gate') {
    // The unlock screen's one notice in PR-6b is code 29 (record §5.7): no code 33, no reminder there.
  } else if (place === 'settings' && drive?.policy.file === 'unreadable' && !closed.has('UPD-POLICY-UNREADABLE')) {
    shown = {
      message: policyUnreadableMessage(i18n),
      helpOpen: false,
      tone: 'warning',
      dismiss: { kind: 'notice', onDismiss: close('UPD-POLICY-UNREADABLE') },
      kit
    }
  } else if (reminder !== null) {
    shown = {
      message: reminderMessage(reminder.notice, reminder.today, status.runningVersion, i18n),
      helpOpen: false,
      dismiss: {
        kind: 'reminder',
        onDismiss: () => {
          turned.current = true
          // The local date of the click, not of the render that showed the reminder (T6.9b F1b, lens 1 m-2; record §8.4).
          hideReminder(reminder.notice.code, localToday())
          setHides((n) => n + 1)
        }
      },
      kit
    }
  }

  // The slot stands from its first notice on (a render-time update: React renders again at once).
  if (shown !== null && !standing) setStanding(true)
  const text = shown?.message.text ?? null
  const code = shown?.message.code ?? null
  useLayoutEffect(() => {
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

  if (shown === null && !standing) return null
  return (
    <div ref={slotRef} className="update-notice-slot" tabIndex={-1}>
      <StatusRegion said={said} />
      {shown !== null && <UpdateNotice {...shown} />}
    </div>
  )
}
