import type { ReactNode } from 'react'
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
// and never has the role itself: Chromium raises an alert event for every role="alert" element that
// comes into the page, an empty one too, so each screen load raised an empty alert (the AI Model
// screen more than twenty). A text inside raises the same events either way (measured on Windows).
// Setting the role together with the text is no way out: that is a new alert to Chromium.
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
    <div className="error-banner-region" aria-live="assertive" aria-atomic="true">
      {show && (
        // Inner Banner carries NO role: the wrapper above is the one and only live region in
        // this subtree, so the message reads as a text change inside it (#436).
        <Banner tone="error" role={null} onDismiss={onDismiss} t={t}>
          {message}
          {children}
        </Banner>
      )}
    </div>
  )
}
