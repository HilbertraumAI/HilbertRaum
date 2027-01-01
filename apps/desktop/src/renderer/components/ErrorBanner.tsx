import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Banner } from './Banner'
import { englishTranslator, type Translator } from './translator'

// ErrorBanner (audit M-U1): assistive tech announces a `role="alert"` reliably only when
// text changes INSIDE an already-present region — inserting a fresh alert element that
// already contains text (the `{error && <Banner role="alert">…</Banner>}` pattern) is
// missed by many screen readers. So the live container is ALWAYS mounted; the visible
// Banner mounts/unmounts inside it, and the message text swaps within the live region.
// Mirrors the always-mounted Toast host live region.
//
// #1093: the container is `aria-live="assertive" aria-atomic="true"`, what role="alert" stands for,
// and has the role itself only where its first message comes together with it or right after it. Chromium
// raises an alert event for every role="alert" element that comes into the page, an empty one too, so each
// screen load raised an empty alert (the AI Model screen more than twenty). Measured on Windows (UI
// Automation and MSAA events, no screen reader):
//   - a text that comes into a region that has stood in the page, or changes in it, raises the same two
//     events with and without the role; without it UI Automation calls the region a group, not an alert;
//   - a region that comes into the page already holding its text raises both events with the role and
//     none without it. A text that comes before Chromium's accessibility tree has the region is often as
//     silent: a screen whose first read is refused at once (the silent ones came within 10 ms of the
//     region). With the role set together with the text, both events come, once each.
// A page can't ask whether the tree has the region, and two frames are too few (measured). So the region
// counts as standing STANDS_AFTER_MS after it was drawn: the clock starts only then, and a page too busy to
// draw can't use it up. Standing too late costs nothing (still one event of each kind), too early is
// silence. A first text in a standing region brings no role: it would be a new alert to Chromium. While the
// page itself loads, the tree takes longer: the card that says HilbertRaum could not start has the role
// from its mount (WorkspaceGate).
//
// ⚠ role="status" IS A LIVE REGION (implicit aria-live="polite"), not merely a quieter label.
// The first cut of this component nested <Banner role="status"> inside the wrapper, reasoning
// that the wrapper should own the single ALERT role — which is true, and beside the point: the
// nested status then became the nearest live-region ancestor of the message and was inserted
// already containing it, reintroducing M-U1 one level down. Narrator (2026-09-09, #436) heard
// NOTHING from it. aria-live="off" on the inner element does not rescue it either; the ROLE has
// to go. So nothing inside .error-banner-region may carry a live-region role — pinned by
// A11yAnnounce.test.tsx "no live-region role nests inside the wrapper".

export interface ErrorBannerProps {
  /** Error text to announce + show. `null`/`''` renders an empty (but mounted) region. */
  message: string | null | undefined
  /** Extra content rendered after the message inside the Banner (e.g. an action Button). */
  children?: ReactNode
  /** When set, renders the Banner's ✕ dismiss button. */
  onDismiss?: () => void
  /** Bound translate fn for the dismiss label (i18n record §5 ⑤); English default. */
  t?: Translator
}

const STANDS_AFTER_MS = 250

/**
 * The region alone, for a caller that fills it itself (the AI Model screen's download panel).
 * `filled`: it holds a message now. Nothing inside may carry a live-region role (see above).
 */
export function ErrorRegion({ filled, children }: { filled: boolean; children: ReactNode }): JSX.Element {
  const [isAlert, setIsAlert] = useState(filled)
  const stands = useRef(false)
  if (filled && !isAlert && !stands.current) setIsAlert(true)
  useEffect(() => {
    // The second frame starts when the first, the region's own, has been drawn. Nothing to undo: it sets a ref only.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          stands.current = true
        }, STANDS_AFTER_MS)
      )
    )
  }, [])
  return (
    <div
      className="error-banner-region"
      role={isAlert ? 'alert' : undefined}
      aria-live="assertive"
      aria-atomic="true"
    >
      {children}
    </div>
  )
}

/**
 * An always-mounted assertive live region for error messages. Use in place of the
 * `{error && <Banner tone="error">…</Banner>}` idiom so the message is announced even
 * the first time `message` becomes truthy.
 */
export function ErrorBanner({
  message,
  children,
  onDismiss,
  t = englishTranslator
}: ErrorBannerProps): JSX.Element {
  const show = message != null && message !== ''
  return (
    // The outer wrapper keeps a stable element in the tree across mounts, so what AT hears
    // is the text swapping inside a region that was already there.
    <ErrorRegion filled={show}>
      {show && (
        // Inner Banner carries NO role: the wrapper above is the one and only live region in
        // this subtree, so the message reads as a text change inside it (#436).
        <Banner tone="error" role={null} onDismiss={onDismiss} t={t}>
          {message}
          {children}
        </Banner>
      )}
    </ErrorRegion>
  )
}
