import { useId } from 'react'
import { ConfirmDialog } from '../../components'
import { useT } from '../../i18n'
import type { MessageKey } from '@shared/i18n'
import { useSupportCopyPending } from './SupportCopy'
import { startFileNote } from './update-messages'

// The restart dialog, UPD-RESTART (app-update T7.1 part C; copy deck §3.1; docs/app-updates.md §5.4 "The restart
// dialog"; the golden handoff/token.json `dialog`): shown after the hand-off's answer `confirm`, by the import place in
// front of the place where the button was pressed. An alertdialog named by its title and described by its text alone;
// its help, on Linux the paragraph that says which file "Start HilbertRaum" is there (`startFileNote`), and the Mac
// sentence on a drive that carries the Mac app (`confirm`'s `mac`, on every system); no reference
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
  /** A "Go back" press's dialog in place of the restart dialog (T7.5b part B), else none. */
  readonly goBack?: GoBackQuestion
}

/**
 * The "Go back" dialog (T7.5b part B; record §6.10 "The order"; T8.C's deck §3.2; answers.json ga17): `back` asks "Go
 * back to version {n}?" with what happens, what is kept, what it costs (`{runningVersion}` the running one), the Mac
 * sentence on a drive with the Mac app, and the restart dialog's last paragraph; its confirm "Go back to version {n}",
 * `version` the `confirm` answer's `<t>`. `continue` of a "Go back" left unfinished asks "Continue going back now?"
 * with what happens, the Mac sentence and the last paragraph; its confirm the label pressed, "Continue going back to
 * version {n}" (`to` the offer's; no version named when null). Neither carries a code.
 */
export type GoBackQuestion =
  | { readonly kind: 'back'; readonly version: string; readonly runningVersion: string }
  | { readonly kind: 'continue'; readonly to: string | null }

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
  const startFile = startFileNote({ t })
  const goBack = question?.goBack
  const title =
    goBack === undefined
      ? t('updates.restart.dialog.title')
      : goBack.kind === 'back'
        ? t('updates.goBack.dialog.title', { version: goBack.version })
        : t('updates.goBack.continue.dialog.title')
  const confirmLabel =
    question === null
      ? ''
      : goBack === undefined
        ? t(question.label)
        : goBack.kind === 'back'
          ? t('updates.goBack.button', { version: goBack.version })
          : goBack.to !== null
            ? t('updates.goBack.continue.button', { version: goBack.to })
            : t('updates.goBack.continue.buttonNoVersion')
  return (
    <ConfirmDialog
      open={question !== null}
      role="alertdialog"
      describedBy={textId}
      title={title}
      confirmLabel={confirmLabel}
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
      {goBack === undefined ? (
        <>
          <p id={textId}>{t('updates.restart.dialog.text')}</p>
          <p>{t('updates.restart.dialog.help')}</p>
          {startFile !== undefined && <p>{startFile}</p>}
          {question?.mac === true && <p>{t('updates.restart.dialog.mac')}</p>}
        </>
      ) : (
        <>
          <p id={textId}>{t('updates.goBack.dialog.text')}</p>
          {goBack.kind === 'back' && <p>{t('updates.goBack.dialog.kept', { version: goBack.version })}</p>}
          {goBack.kind === 'back' && (
            <p>{t('updates.goBack.dialog.cost', { version: goBack.version, runningVersion: goBack.runningVersion })}</p>
          )}
          {question?.mac === true && <p>{t('updates.goBack.dialog.mac')}</p>}
          <p>{t('updates.restart.dialog.help')}</p>
          {startFile !== undefined && <p>{startFile}</p>}
        </>
      )}
    </ConfirmDialog>
  )
}
