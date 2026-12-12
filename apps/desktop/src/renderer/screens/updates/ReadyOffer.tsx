import { useCallback, useId, useRef } from 'react'
import { Button } from '../../components'
import { useT } from '../../i18n'
import { RELEASES_ADDRESS, UPDATE_ADDRESS } from '@shared/update-address'
import type { UpdatesStatus } from '@shared/updates/import-types'
import type { UpdateImport } from './ImportControl'
import { HELD_BUTTON_CLASS, useSupportCopyPending } from './SupportCopy'

// "Restart and update" (app-update T7.1 part C; copy deck §3.1 UPD-READY; docs/app-updates.md §5.7 `offer`, "Where the
// offers show"; the golden offers/offers.json `offers.ready`, `places`): the offer's text, "What you can do" with the
// place's help and the "More help" line, "Details for support" with the reference line alone (the offers carry no copy
// button), and the button, which makes the hand-off call `{ action: 'restart', version }` (`useUpdateImport().restart`).
// It stands with the import, never in a notice slot: in the prepared update's card (Settings → Updates, the unlock
// screen's sheet), and on the start-failure card under the import's plain line (`ImportControl`'s `offer`). No frame of
// its own and no live role: the import place's region says the call's states and its answer, which show in that place.
//
// The two `<details>` parts are written here as UpdateNotice writes them (rulings Q16: UpdateNotice is not changed); T7.9,
// which adds "Continue the update", may fold them into one shared part.

/**
 * The version "Restart and update" is offered for: main's offer `ready` (§5.7 `offer`), for the update staged on the
 * drive; null when none is offered. The window reads main's offer and never decides the rule itself.
 */
export function readyOfferVersion(status: UpdatesStatus | null): string | null {
  const drive = status?.drive
  if (drive === undefined || drive.kind !== 'prepared' || drive.offer === null || drive.offer.kind !== 'ready') return null
  return drive.staged !== null && drive.staged.version === drive.offer.version ? drive.offer.version : null
}

export interface ReadyOfferProps {
  readonly updates: UpdateImport
  readonly version: string
  /** `updates.offer.ready.help` where "Don't install this update" stands beside the offer (the prepared update's card);
   *  `updates.offer.ready.helpNoDiscard` where it does not (the start-failure card). */
  readonly help: 'help' | 'noDiscard'
  /** The button takes no press and keeps the focus (`aria-disabled`, record §3.7): a run, the old-file question, a call
   *  of this window, the restart dialog's question or a hand-off main reports stands. */
  readonly held: boolean
  /** The drive check's text under the button while a copy call of this window has not answered, where no control above
   *  it shows that text (the start-failure card with a line in the import button's place). */
  readonly pendingLine: boolean
  /** A callback ref for the offer's own element, which watches it leave the page (the start-failure card's offer, fix
   *  round 1, F4); none in the prepared update's card, which watches itself. */
  readonly rootRef?: (node: HTMLDivElement | null) => void
}

export function ReadyOffer({ updates, version, help, held, pendingLine, rootRef }: ReadyOfferProps): JSX.Element {
  const { t } = useT()
  // While a "Copy update details for support" call of this window has not answered, main answers a hand-off `busy`.
  const copyPending = useSupportCopyPending()
  const textId = useId()
  // The button, for the focus after the restart dialog when the element the dialog came from is gone (fix round 1, F3).
  const { offerButtons } = updates
  const button = useRef<HTMLButtonElement | null>(null)
  const buttonRef = useCallback(
    (next: HTMLButtonElement | null) => {
      if (button.current !== null) offerButtons.delete(button.current)
      if (next !== null) offerButtons.add(next)
      button.current = next
    },
    [offerButtons]
  )
  const marked = held && !copyPending
  return (
    <div ref={rootRef}>
      <p id={textId}>{t('updates.offer.ready.text', { version })}</p>
      <details className="tech-details">
        <summary>{t('updates.notice.help')}</summary>
        <div className="tech-details-body">
          <p>{t(help === 'help' ? 'updates.offer.ready.help' : 'updates.offer.ready.helpNoDiscard')}</p>
          <p>{t('updates.notice.moreHelp', { address: UPDATE_ADDRESS, releasesAddress: RELEASES_ADDRESS })}</p>
        </div>
      </details>
      <details className="tech-details">
        <summary>{t('updates.notice.details')}</summary>
        <div className="tech-details-body">
          <p className="hint">{t('updates.notice.reference', { code: 'UPD-READY' })}</p>
        </div>
      </details>
      <div className="actions">
        {/* One primary per view (rulings Q11): the import, or the unlock, is the view's primary. Described by the
            offer's text (rulings Q18). */}
        <Button
          ref={buttonRef}
          aria-describedby={textId}
          onClick={() => {
            if (!held) updates.restart(version)
          }}
          disabled={copyPending}
          aria-disabled={marked ? true : undefined}
          className={marked ? HELD_BUTTON_CLASS : undefined}
        >
          {t('updates.offer.ready.button')}
        </Button>
      </div>
      {pendingLine && <p className="hint">{t('updates.drive.sweeping')}</p>}
    </div>
  )
}
