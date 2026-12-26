import { useCallback, useId, useRef } from 'react'
import { Button } from '../../components'
import { useT } from '../../i18n'
import type { UpdateOffer, UpdatesStatus } from '@shared/updates/import-types'
import type { UpdateImport } from './ImportControl'
import { HELD_BUTTON_CLASS, useSupportCopyPending } from './SupportCopy'
import { NoticeParts } from './UpdateNotice'
import { readyOfferMessage } from './update-messages'

// "Restart and update" (app-update T7.1 part C; copy deck §3.1 UPD-READY; docs/app-updates.md §5.7 `offer`, "Where the
// offers show"; the golden offers/offers.json `offers.ready`, `places`): the offer's text, "What you can do" with the
// place's help and the "More help" line, "Details for support" with the reference line alone (the offers carry no copy
// button), and the button, which makes the hand-off call `{ action: 'restart', version }` (`useUpdateImport().restart`).
// Where an import is offered it stands with the import: in the prepared update's card (Settings → Updates, the unlock
// screen's sheet), and on the start-failure card under the import's plain line (`ImportControl`'s `offer`). No frame of
// its own and no live role: the import place's region says the call's states and its answer, which show in that place.
// On Home and on the unlock card the offer is a notice of the slot instead (`UpdateNotice.tsx`, T7.9 part C).
//
// T7.9 part C (blast-radius D40): the two `<details>` parts are the notice frame's own (`NoticeParts`), no longer a copy,
// and the button is `OfferButton`, which "Continue the update" uses too (P7 copy deck §3.4).

/**
 * The version "Restart and update" is offered for: main's offer `ready` (§5.7 `offer`), for the update staged on the
 * drive; null when none is offered. The window reads main's offer and never decides the rule itself.
 */
export function readyOfferVersion(status: UpdatesStatus | null): string | null {
  const drive = status?.drive
  if (drive === undefined || drive.kind !== 'prepared' || drive.offer === null || drive.offer.kind !== 'ready') return null
  return drive.staged !== null && drive.staged.version === drive.offer.version ? drive.offer.version : null
}

/** Main's offer `continue` (§5.7 `offer`), or null: "Continue the update" stands while it holds (T7.9 part C). */
export function continueOffer(status: UpdatesStatus | null): Extract<UpdateOffer, { kind: 'continue' }> | null {
  const drive = status?.drive
  if (drive === undefined || drive.kind !== 'prepared' || drive.offer === null || drive.offer.kind !== 'continue') return null
  return drive.offer
}

/** The version "Go back to version {n}" is offered for (§5.7 `drive.goBack`, T7.5b part B), or null: main decides. */
export function goBackVersion(status: UpdatesStatus | null): string | null {
  const drive = status?.drive
  return drive === undefined || drive.kind !== 'prepared' ? null : (drive.goBack?.version ?? null)
}

/** "Continue the update"'s label, or, for a "Go back" left unfinished (`mode` `back`), "Continue going back to version
 *  {n}" (`to`; no version named when null): record §5.7 `offer` (P8 adds), T7.5b part B. */
export function continueLabel(offer: Extract<UpdateOffer, { kind: 'continue' }> | null, { t }: Pick<ReturnType<typeof useT>, 't'>): string {
  if (offer?.mode !== 'back') return t('updates.offer.continue.button')
  return offer.to !== null ? t('updates.goBack.continue.button', { version: offer.to }) : t('updates.goBack.continue.buttonNoVersion')
}

export interface OfferButtonProps {
  readonly updates: UpdateImport
  /** Which call the button makes: `restart` with the staged `version`, `continue` (record §5.4), or `back` (T7.5b part
   *  B: "Go back to version {n}", and `UPD-GO-BACK-BLOCKED`'s "Try again on this computer"). */
  readonly offer: { readonly kind: 'ready'; readonly version: string } | { readonly kind: 'continue' } | { readonly kind: 'back' }
  /** The label: the offer's own ("Restart and update", "Continue the update"), or the `UPD-HELPER-BLOCKED` notice's
   *  "Try again on this computer", which makes the offer's call (record §5.7 "The outcome notices' buttons"). */
  readonly label: string
  /** The button takes no press and keeps the focus (`aria-disabled`, record §3.7) while the import's rule holds it. */
  readonly held: boolean
  /** The text the button is described by (rulings Q18). */
  readonly describedBy?: string
  readonly variant?: 'primary' | 'secondary'
  /** Told of each press that makes a call: a notice slot shows the hand-off's parts only for a call pressed in it. */
  readonly onPress?: () => void
}

/**
 * An offer's button (T7.1 part C; T7.9 part C): one hand-off call per press, through the place's import state, so its
 * checks, its answer and the restart dialog show where it was pressed. It adds itself to the state's offer buttons, for
 * the focus after the restart dialog (fix round 1, F3). While a "Copy update details for support" call of this window has
 * not answered, main answers a hand-off `busy`: the button is disabled then.
 */
export function OfferButton({ updates, offer, label, held, describedBy, variant, onPress }: OfferButtonProps): JSX.Element {
  const copyPending = useSupportCopyPending()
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
  // T7.8 A9: while the restart dialog's answer is sent (`redeem`), the button the dialog gives the focus back to is not
  // marked disabled: it takes the focus as a button that can be pressed, and a press is ignored (`held`) until the call
  // has ended. _Was:_ marked (`aria-disabled`) then too, so the focus came back to a disabled button, freed a moment
  // later with no event.
  const marked = held && !copyPending && updates.calling !== 'redeem'
  return (
    <Button
      ref={buttonRef}
      variant={variant}
      aria-describedby={describedBy}
      onClick={() => {
        if (held) return
        onPress?.()
        if (offer.kind === 'ready') updates.restart(offer.version)
        else if (offer.kind === 'back') updates.goBack()
        else updates.continueUpdate()
      }}
      disabled={copyPending}
      aria-disabled={marked ? true : undefined}
      className={marked ? HELD_BUTTON_CLASS : undefined}
    >
      {label}
    </Button>
  )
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
  const i18n = useT()
  const { t } = i18n
  const textId = useId()
  const message = readyOfferMessage(version, help, i18n)
  return (
    <div ref={rootRef}>
      <p id={textId}>{message.text}</p>
      <NoticeParts message={message} helpOpen={false} kit={false} />
      <div className="actions">
        {/* One primary per view (rulings Q11): the import, or the unlock, is the view's primary. Described by the
            offer's text (rulings Q18). */}
        <OfferButton
          updates={updates}
          offer={{ kind: 'ready', version }}
          label={t('updates.offer.ready.button')}
          held={held}
          describedBy={textId}
        />
      </div>
      {pendingLine && <p className="hint">{t('updates.drive.sweeping')}</p>}
    </div>
  )
}
