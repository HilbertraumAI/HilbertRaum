import * as RadixDialog from '@radix-ui/react-dialog'
import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from './Button'
import { englishTranslator, type Translator } from './translator'

// Modal dialogs (guidelines §6) on Radix Dialog (focus trap, Esc-close, and
// focus-return are easy to get wrong by hand). --shadow-3 + --radius-lg via CSS;
// max ~480px for confirms, 640px for content, `wide` (760px) for reading surfaces.
// Both components are CONTROLLED (open + close callback).

/**
 * Focus return for CONTROLLED dialogs: Radix's default close-focus targets its
 * Dialog.Trigger, which controlled dialogs don't render — without this, focus would
 * fall to <body> on close. Captures the focused element when `open` flips true and
 * restores it via onCloseAutoFocus — or hands it to `returnFocus` when one is given.
 */
function useReturnFocus(
  open: boolean,
  returnFocus?: (cameFrom: HTMLElement | null) => void
): (event: Event) => void {
  const returnTo = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) {
      returnTo.current = document.activeElement
    }
  }, [open])
  return useCallback(
    (event: Event) => {
      event.preventDefault()
      if (returnFocus === undefined) returnTo.current?.focus()
      else returnFocus(returnTo.current)
      returnTo.current = null
    },
    [returnFocus]
  )
}

export interface ModalProps {
  open: boolean
  onClose: () => void
  /** Shown in the modal header next to the Close button. */
  title: ReactNode
  /** Accessible name when the visible title alone isn't descriptive enough. */
  ariaLabel?: string
  /**
   * Id of an element inside `children` that describes the dialog (#301 P6, plan §9.23 (b)1) —
   * e.g. the article viewer's "From <archive> – offline copy" attribution. Omitted (the
   * default) keeps `aria-describedby={undefined}`, which is what every other consumer wants
   * and what silences Radix's missing-description warning. ConfirmDialog does the same for
   * its body (audit L12); this is the general-content twin.
   */
  describedBy?: string
  width?: 'content' | 'wide'
  children: ReactNode
  /** Bound translate fn for the built-in Close label (i18n record §5 ⑤); English default. */
  t?: Translator
}

/** General content dialog with a header Close button (preview, forms). */
export function Modal({
  open,
  onClose,
  title,
  ariaLabel,
  describedBy,
  width = 'content',
  children,
  t = englishTranslator
}: ModalProps): JSX.Element {
  const onCloseAutoFocus = useReturnFocus(open)
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="dialog-overlay" />
        <RadixDialog.Content
          className={`dialog ${width === 'wide' ? 'dialog-wide' : ''}`}
          aria-label={ariaLabel}
          aria-describedby={describedBy}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <div className="modal-head">
            <RadixDialog.Title className="modal-title">{title}</RadixDialog.Title>
            <RadixDialog.Close asChild>
              <Button size="sm">{t('common.close')}</Button>
            </RadixDialog.Close>
          </div>
          {/* The body is the scroll region (.modal-body: flex:1 + min-height:0 + overflow-y)
              so a tall content dialog — e.g. a skill's expanded "Technical details" — scrolls
              inside the dialog's max-height instead of overflowing past it with no scrollbar. */}
          <div className="modal-body">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}

export interface ConfirmDialogProps {
  open: boolean
  title: string
  /** Body content — a sentence describing what will happen. */
  children?: ReactNode
  confirmLabel: string
  cancelLabel?: string
  /** Disables the confirm button (e.g. a required acknowledgement not yet given). */
  confirmDisabled?: boolean
  onConfirm: () => void
  /** Called on the explicit Cancel button (and, unless `onDismiss` is set, Esc/overlay too). */
  onCancel: () => void
  /**
   * CH-13 (#148): called on Esc / overlay dismissal INSTEAD of `onCancel` when provided —
   * for dialogs whose cancel button carries decision semantics (a dismissal is not a
   * decision). Defaults to `onCancel`, so existing consumers are unchanged.
   */
  onDismiss?: () => void
  /** Bound translate fn for the built-in Cancel label (i18n record §5 ⑤); English default. */
  t?: Translator
  /**
   * The dialog's role (app-update T7.1 part C, rulings Q15): `alertdialog` for a question
   * that interrupts (the restart dialog, docs/app-updates.md §5.4). Omitted (the default)
   * keeps Radix's own `dialog`, as every other consumer has it.
   */
  role?: 'dialog' | 'alertdialog'
  /**
   * Id of the one element inside `children` that describes the dialog, where the whole body
   * would say too much (the restart dialog: its text, not its help). Omitted (the default)
   * keeps the whole body as the description (audit L12).
   */
  describedBy?: string
  /**
   * Where the focus goes when the dialog closes, given the element it came from (null when none had the focus): for a
   * dialog whose element may be gone or hidden by then (app-update T7.1 part C fix round 1, F3: the restart dialog,
   * which can open with the unlock screen's sheet). Omitted (the default), the focus goes back to that element, as for
   * every other consumer.
   */
  returnFocus?: (cameFrom: HTMLElement | null) => void
}

/**
 * Confirmation dialog: primary button on the RIGHT (guidelines §1.6/§6), Esc cancels,
 * focus is trapped while open and returns to the trigger on close.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  confirmDisabled,
  onConfirm,
  onCancel,
  onDismiss,
  t = englishTranslator,
  role,
  describedBy,
  returnFocus
}: ConfirmDialogProps): JSX.Element {
  const onCloseAutoFocus = useReturnFocus(open, returnFocus)
  // Associate the body via aria-describedby (audit L12): without it a screen reader
  // announces only the title, not the "this permanently deletes…" sentence. When there is
  // no body we keep aria-describedby undefined (the prior value silenced Radix's warning).
  const bodyId = useId()
  const hasBody = children != null
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && (onDismiss ?? onCancel)()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="dialog-overlay" />
        <RadixDialog.Content
          className="dialog dialog-confirm"
          // Radix spreads these after its own `role="dialog"`: passed only when given, so
          // the default stays Radix's.
          {...(role === undefined ? {} : { role })}
          aria-describedby={describedBy ?? (hasBody ? bodyId : undefined)}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <RadixDialog.Title className="modal-title">{title}</RadixDialog.Title>
          {hasBody && (
            <div className="modal-body" id={bodyId}>
              {children}
            </div>
          )}
          <div className="modal-actions">
            <Button onClick={onCancel}>{cancelLabel ?? t('common.cancel')}</Button>
            <Button variant="primary" disabled={confirmDisabled} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
