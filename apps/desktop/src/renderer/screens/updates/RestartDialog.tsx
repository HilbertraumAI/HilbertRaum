import { useId } from 'react'
import { ConfirmDialog } from '../../components'
import { useT } from '../../i18n'
import type { MessageKey } from '@shared/i18n'
import { useSupportCopyPending } from './SupportCopy'

// The restart dialog, UPD-RESTART (app-update T7.1 part C; copy deck §3.1; docs/app-updates.md §5.4 "The restart
// dialog"; the golden handoff/token.json `dialog`): shown after the hand-off's answer `confirm`, by the import place in
// front of the place where the button was pressed. An alertdialog named by its title and described by its text alone;
// its help, and the Mac sentence on a drive that carries the Mac app (`confirm`'s `mac`, on every system); no reference
// line and no copy button. Its two buttons: "Not now", which takes the focus at open (it stands first) and answers
// Escape and a click outside (rulings Q14), and the confirm, which repeats the label of the button pressed. The answers
// are the import state's (`answerRestart`): `confirm` or `abort` with the token, never `updates:cancel`.
//
// When it closes, the focus goes back to the element it came from, or to the place (`focusPlace`) when that element is
// gone or hidden (fix round 1, F3; record §3.7): the dialog can open in the same step as the unlock screen's sheet, and
// then the element it came from is the link behind the sheet.

/** What the dialog asks about: the answer `confirm`'s `mac`, and the label of the button whose call it answers. */
export interface RestartQuestion {
  readonly mac: boolean
  readonly label: MessageKey
}

export interface RestartDialogProps {
  /** The question on screen; null keeps the dialog closed (it stays mounted, so the focus goes back where it was). */
  readonly question: RestartQuestion | null
  readonly onAnswer: (go: boolean) => void
  /** Gives the focus to the place the dialog belongs to: when it closes, the element it came from is gone or hidden. */
  readonly focusPlace: () => void
}

/** True for an element in the page and under no `aria-hidden` ancestor (an open modal sheet hides the page behind it). */
export function shownInPage(node: HTMLElement): boolean {
  return node.isConnected && node.closest('[aria-hidden="true"]') === null
}

export function RestartDialog({ question, onAnswer, focusPlace }: RestartDialogProps): JSX.Element {
  const { t } = useT()
  // The confirm makes a hand-off call, which main answers `busy` while a copy call of this window has not answered;
  // "Not now" only stops (reading 19).
  const copyPending = useSupportCopyPending()
  const textId = useId()
  return (
    <ConfirmDialog
      open={question !== null}
      role="alertdialog"
      describedBy={textId}
      title={t('updates.restart.dialog.title')}
      confirmLabel={question === null ? '' : t(question.label)}
      cancelLabel={t('updates.restart.dialog.notNow')}
      confirmDisabled={copyPending}
      onConfirm={() => onAnswer(true)}
      onCancel={() => onAnswer(false)}
      returnFocus={(cameFrom) => {
        if (cameFrom !== null && shownInPage(cameFrom)) cameFrom.focus()
        else focusPlace()
      }}
      t={t}
    >
      <p id={textId}>{t('updates.restart.dialog.text')}</p>
      <p>{t('updates.restart.dialog.help')}</p>
      {question?.mac === true && <p>{t('updates.restart.dialog.mac')}</p>}
    </ConfirmDialog>
  )
}
