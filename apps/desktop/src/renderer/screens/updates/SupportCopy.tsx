import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { Button } from '../../components'
import { useT } from '../../i18n'
import { SUPPORT_CONTACT } from '@shared/update-address'
import type { UpdatesStatus } from '@shared/updates/import-types'
import type { SupportReferenceCode } from '@shared/updates/support-reference'

// "Copy update details for support" (app-update T6.10a; W-16, F-14; docs/app-updates.md §3.5 `updates:supportDetails`,
// §3.7 "The notices that carry 'Copy details for support'", §5.9, §8.3): the button, the line that says what the copy
// did, and on a Kit the support contact line. Main builds the block (`updates:supportDetails`); this module only asks
// for it, writes it with the existing `window.api.copyToClipboard` and says "Copied" or "Could not copy", in the steps
// of the start-failure card's "Copy details for support" (`WorkspaceGate.tsx`, #1024 CR-5). Nothing is called at mount.
//
// The pending call is this window's, not a screen's (record §3.5 "A second `importFile` while one runs"): while main
// builds a block its write test counts as an import, so an import or a discard would answer `busy`. Each window has its
// own renderer, so this module's state is exactly "this window": every copy button and every control that calls
// `updates:importFile` or `updates:discardStaged` reads it and is disabled while a call has not answered, on the screen
// that made the call and on any screen mounted meanwhile (Home → Settings, the gate → Home). The pressed button itself
// is marked disabled (`aria-disabled`) and takes no press, so it keeps the focus: Chromium drops the focus of a button
// that becomes `disabled` (T6.9b F1a, ruling G3; T6.8's A2).

let pending = false
const listeners = new Set<() => void>()
const tell = (): void => listeners.forEach((listener) => listener())

/** What a call waits before a screen says why its import is held (#1092 item 1): on a fast disk it answers within some 20 ms,
 *  so the text, shown at once, came and went as a flicker. */
const WAITED_MS = 300
let waited = false
let waiting: ReturnType<typeof setTimeout> | undefined

function setPending(next: boolean): void {
  if (pending === next) return
  pending = next
  waited = false
  clearTimeout(waiting)
  if (next)
    waiting = setTimeout(() => {
      waited = true
      tell()
    }, WAITED_MS)
  tell()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const isPending = (): boolean => pending
const hasWaited = (): boolean => waited

/** The copy buttons in the page, in the order they came: what each is for, its line, what shows a result there (#1093). */
interface CopyPlace {
  readonly reference: SupportReferenceCode | null
  readonly line: RefObject<HTMLSpanElement>
  say: (copied: boolean) => void
}
const inPage = new Set<CopyPlace>()

/** In the page and in sight: not behind an open sheet, not in a closed "Details for support". */
const inSight = ({ line }: CopyPlace): boolean => line.current?.closest('[aria-hidden="true"], details:not([open])') === null

/** True while a `updates:supportDetails` call of this window has not answered (record §3.5, §3.7). */
export function useSupportCopyPending(): boolean {
  return useSyncExternalStore(subscribe, isPending, isPending)
}

/** True once that call has waited `WAITED_MS`: from then on the drive check's text says why the import is held. */
export function useSupportCopyWaited(): boolean {
  return useSyncExternalStore(subscribe, hasWaited, hasWaited)
}

/**
 * Tests only: no call pending. The state outlives every screen on purpose, so a jsdom suite has no other way to start
 * from a known state (the precedent: `__resetModelsScreenMemoryForTests`). Production code never calls this.
 */
export function __resetSupportCopyForTests(): void {
  setPending(false)
}

/** The class of a button marked disabled that keeps the focus (`aria-disabled`, presses ignored; T6.9b F1a, rulings G3
 *  and G4): the pressed copy button, and the import button while a run or the old-file question stands (`styles.css`). */
export const HELD_BUTTON_CLASS = 'update-held'

/** A Kit: a prepared drive whose support end is a month, the contact line's rule (record §8.3, the announcement's). */
export function isKit(status: UpdatesStatus | null): boolean {
  return status?.drive.kind === 'prepared' && status.drive.supportEnd.state === 'month'
}

/** The block main answered, or null: for a rejection and for any answer but `{ kind: 'details', text: <string> }`. */
async function readDetails(reference: SupportReferenceCode | null): Promise<string | null> {
  setPending(true)
  try {
    const answer: unknown = await (reference === null
      ? window.api.updatesSupportDetails()
      : window.api.updatesSupportDetails({ reference }))
    if (typeof answer !== 'object' || answer === null) return null
    const { kind, text } = answer as { kind?: unknown; text?: unknown }
    return kind === 'details' && typeof text === 'string' ? text : null
  } catch {
    return null
  } finally {
    setPending(false)
  }
}

export interface SupportCopyProps {
  /** The code of the notice the button sits on (one of `SUPPORT_REFERENCE_CODES`), or null at the feet of Settings →
   *  Updates and of the unlock screen's sheet. */
  readonly reference: SupportReferenceCode | null
  /** On a Kit the support contact line stands beside the button (record §8.3, the owner's answer F). */
  readonly kit: boolean
  /** Lines between the button and the contact line (the feet's `updates.support.what`). */
  readonly children?: ReactNode
}

/** The button, its line, and on a Kit the contact line. The line is mounted with the button, so its text arrives as a
 *  change inside a region already there (M-U1, #436). It is a status region of its own in every place: no update place
 *  puts the button inside another live region (T6.9b F1a, ruling G2; F1b dropped the `inBanner` prop that once took the
 *  role away inside a failure banner's alert region). */
export function SupportCopy({ reference, kit, children }: SupportCopyProps): JSX.Element {
  const { t } = useT()
  const busy = useSupportCopyPending()
  const [line, setLine] = useState<string | null>(null)
  // This button's own call has not answered: it is the pressed one (ruling G3).
  const [pressed, setPressed] = useState(false)

  // #1024 CR-5: each press empties the line first and sets its text two animation frames later, so the empty region is
  // painted in between and the same text said again is heard again.
  function say(copied: boolean): void {
    const said = t(copied ? 'diag.copied' : 'diag.copyFailed')
    requestAnimationFrame(() => requestAnimationFrame(() => setLine(said)))
  }

  // #1093 item 3: a call goes on when its screen leaves. Its result shows on this button, or, when this one is gone or out
  // of sight, on a button in sight for the same message (the last that came), which may be another screen's. With none it
  // stays with this button, so it is dropped when that is gone: a line that waited would say "Copied" when the clipboard
  // may long hold something else, and a new press costs nothing.
  const lineRef = useRef<HTMLSpanElement>(null)
  const [here] = useState<CopyPlace>(() => ({ reference, line: lineRef, say }))
  here.say = say
  useEffect(() => {
    inPage.add(here)
    return () => {
      inPage.delete(here)
    }
  }, [here])

  async function copy(): Promise<void> {
    setPressed(true)
    setLine(null)
    let copied = false
    try {
      const text = await readDetails(reference).finally(() => setPressed(false))
      copied = text !== null && (await window.api.copyToClipboard(text)) === true
    } catch {
      copied = false
    }
    const places = [here, ...[...inPage].reverse()].filter((other) => other.reference === reference)
    ;(places.find(inSight) ?? here).say(copied)
  }

  // #1092 item 2: the button is described by the contact line. Not by what the details hold (`children`): that text is a
  // long paragraph, and a description is read out each time the button takes the focus.
  const contactId = useId()

  // While a call goes, the pressed button is marked disabled and keeps the focus; every other copy button is disabled.
  const held = busy && pressed
  return (
    <>
      <div className="actions">
        <Button
          size="sm"
          onClick={() => {
            if (!busy) void copy()
          }}
          disabled={busy && !pressed}
          aria-disabled={held ? true : undefined}
          aria-describedby={kit ? contactId : undefined}
          className={held ? HELD_BUTTON_CLASS : undefined}
        >
          {t('updates.support.copy')}
        </Button>
        <span ref={lineRef} className="hint" role="status">
          {line ?? ''}
        </span>
      </div>
      {children}
      {kit && (
        <p id={contactId} className="hint">
          {t('updates.support.contact', { contact: SUPPORT_CONTACT })}
        </p>
      )}
    </>
  )
}
