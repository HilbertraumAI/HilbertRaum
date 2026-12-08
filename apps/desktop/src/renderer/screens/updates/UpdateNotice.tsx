import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Banner, Button, type BannerTone } from '../../components'
import { useT } from '../../i18n'
import { RELEASES_ADDRESS, UPDATE_ADDRESS } from '@shared/update-address'
import type { UpdatesStatus } from '@shared/updates/import-types'
import { isSupportReferenceCode } from '@shared/updates/support-reference'
import { SupportCopy, isKit } from './SupportCopy'
import { damagedOnDriveMessage, policyUnreadableMessage, reminderMessage, type UpdateMessage } from './update-messages'
import { claimDamagedNotice, hideReminder, readReminder } from './update-reminders'

// The frame of every update notice (app-update T6.4b; copy deck §3.3; docs/app-updates.md §3.7, §5.8), on Home, in
// Settings → Updates and on the unlock screen: the text, "What you can do" with the help and the "More help" line,
// "Details for support" with "Copy update details for support" (T6.10a) and the reference line, and the way it closes.
// A refusal shows its help open, so the address it names is on screen without a click; every other notice shows it
// closed. A reminder closes with "Hide for 6 months", another notice with the ✕ of `common.dismiss`, and a line in the
// import button's place not at all: it stays while its cause holds.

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
  /** `null` inside an alert region that is already mounted (the unlock card's failure banner: #436); else the tone's. */
  readonly role?: null
  /** On a Kit (`drive.supportEnd.state === 'month'`, record §8.3) the support contact line stands beside the copy
   *  button. */
  readonly kit?: boolean
}

export function UpdateNotice({
  message,
  helpOpen,
  tone = 'info',
  dismiss,
  children,
  role,
  kit = false
}: UpdateNoticeProps): JSX.Element {
  const { t } = useT()
  return (
    <Banner
      tone={tone}
      t={t}
      role={role}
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
      <details className="tech-details" open={helpOpen}>
        <summary>{t('updates.notice.help')}</summary>
        <div className="tech-details-body">
          <p>{message.help}</p>
          <p>{t('updates.notice.moreHelp', { address: UPDATE_ADDRESS, releasesAddress: RELEASES_ADDRESS })}</p>
        </div>
      </details>
      <details className="tech-details">
        <summary>{t('updates.notice.details')}</summary>
        <div className="tech-details-body">
          {/* T6.10a (record §3.7 "The notices that carry 'Copy details for support'"): "Copy update details for
              support" with the notice's own code as its reference and, on a Kit, the contact line, above the reference
              line; only for a code of SUPPORT_REFERENCE_CODES, so never on the macOS notice (code 34). Inside an alert
              region (`role` null) its line carries no live role. */}
          {isSupportReferenceCode(message.code) && (
            <SupportCopy reference={message.code} kit={kit} inBanner={role === null} />
          )}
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

/**
 * One update notice at a time (record §5.7, per place): the first of code 29 (the sweep's notice; on Home and on the
 * unlock screen's sheet once per start, wherever it renders first), code 33 (Settings → Updates only) and a reminder (record §8.4). Closing one shows the next. The answer to an
 * import is not part of this order: it shows with the import.
 */
export function UpdateNoticeSlot({ place, status }: UpdateNoticeSlotProps): JSX.Element | null {
  const i18n = useT()
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  // Bumped by "Hide for 6 months", so the reminder is read again from the stored dismissals.
  const [hides, setHides] = useState(0)
  const [damagedClaimed, setDamagedClaimed] = useState(false)

  const drive = status?.drive.kind === 'prepared' ? status.drive : null
  const damaged = drive?.notice != null
  useEffect(() => {
    if (place !== 'settings' && damaged && !damagedClaimed && claimDamagedNotice()) setDamagedClaimed(true)
  }, [place, damaged, damagedClaimed])

  const reminder = useMemo(() => (status === null ? null : readReminder(status)), [status, hides])

  const close = (code: string) => (): void => setClosed((prev) => new Set(prev).add(code))
  const kit = isKit(status)

  if (status === null) return null
  if (damaged && (place === 'settings' || damagedClaimed) && !closed.has('UPD-FILE-DAMAGED-ON-DRIVE')) {
    return (
      <UpdateNotice
        message={damagedOnDriveMessage(i18n)}
        helpOpen={false}
        tone="warning"
        dismiss={{ kind: 'notice', onDismiss: close('UPD-FILE-DAMAGED-ON-DRIVE') }}
        kit={kit}
      />
    )
  }
  // The unlock screen's one notice in PR-6b is code 29 (record §5.7): no code 33, no reminder there.
  if (place === 'gate') return null
  if (place === 'settings' && drive?.policy.file === 'unreadable' && !closed.has('UPD-POLICY-UNREADABLE')) {
    return (
      <UpdateNotice
        message={policyUnreadableMessage(i18n)}
        helpOpen={false}
        tone="warning"
        dismiss={{ kind: 'notice', onDismiss: close('UPD-POLICY-UNREADABLE') }}
        kit={kit}
      />
    )
  }
  if (reminder !== null) {
    return (
      <UpdateNotice
        message={reminderMessage(reminder.notice, reminder.today, status.runningVersion, i18n)}
        helpOpen={false}
        dismiss={{
          kind: 'reminder',
          onDismiss: () => {
            hideReminder(reminder.notice.code, reminder.today)
            setHides((n) => n + 1)
          }
        }}
        kit={kit}
      />
    )
  }
  return null
}
