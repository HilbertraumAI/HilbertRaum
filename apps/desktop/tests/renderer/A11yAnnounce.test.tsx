// @vitest-environment jsdom
import { useState } from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { ErrorBanner } from '../../src/renderer/components'
import { errorRegion } from '../helpers/renderer'

// Error announcement gap (audit M-U1): the error Banner mounted role="alert" only when
// the error appeared, so assistive tech — which announces an alert reliably only when
// text changes inside an already-present region — missed it. ErrorBanner keeps the
// assertive region mounted at all times and swaps its text.

afterEach(cleanup)

describe('ErrorBanner persistent alert region (M-U1)', () => {
  // #1093: Chromium raises an alert event for every role="alert" element that comes into the page, an empty one too, so
  // each screen load raised an empty alert. The region says what the role stands for (assertive, atomic) without it.
  it('keeps the region mounted even with no error, assertive and atomic, and no role="alert" (#1093)', () => {
    render(<ErrorBanner message={null} />)
    const region = errorRegion()
    // No visible banner / message inside it yet.
    expect(region).toBeEmptyDOMElement()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(region).toHaveAttribute('aria-atomic', 'true')
  })

  // Chromium's accessibility tree takes a new region in a moment after the page has it. A text that comes before that is
  // part of the region's arrival: like a region mounted with its text, it raises no event without the role (#1093). A text
  // in a region that has stood raises its events without the role; with it the text would be a fresh alert.
  describe('the text comes into the SAME region', () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it.each([
      ['which is an alert from then on while it is still new in the page', 0, true],
      ['which is no alert once it has stood in the page', 1000, false]
    ])('%s', (_what, stood, alert) => {
      function Harness(): JSX.Element {
        const [msg, setMsg] = useState<string | null>(null)
        return (
          <>
            <button onClick={() => setMsg((was) => (was === null ? 'Import failed' : null))}>fail</button>
            <ErrorBanner message={msg} />
          </>
        )
      }
      render(<Harness />)
      const region = errorRegion()
      expect(region).toBeEmptyDOMElement()
      vi.advanceTimersByTime(stood)

      for (const text of ['Import failed', '', 'Import failed']) {
        fireEvent.click(screen.getByRole('button', { name: 'fail' }))
        expect(errorRegion()).toBe(region)
        expect(region).toHaveTextContent(text)
        expect(screen.queryAllByRole('alert')).toEqual(alert ? [region] : [])
        vi.advanceTimersByTime(1000)
      }
    })

    // The quarter of a second counts from the drawing: a page too busy to draw must not use it up. Only the timer is a
    // stand-in here, so no frame can come before the text does.
    it('which is an alert while the page has not drawn the region, however long that takes', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { rerender } = render(<ErrorBanner message={null} />)
      const region = errorRegion()
      vi.advanceTimersByTime(10_000)
      rerender(<ErrorBanner message="Import failed" />)
      expect(screen.getByRole('alert')).toBe(region)
    })
  })

  // #436: the wrapper was defeated by what was nested in it. role="status" on the inner Banner
  // is a live region of its own (implicit aria-live="polite"), so it became the nearest live-region
  // ancestor of the message AND arrived already containing it — M-U1 again, one level down.
  // Narrator confirmed the silence by ear. Nothing inside the wrapper may carry a live-region role.
  it('nests no live-region role inside the wrapper', () => {
    render(<ErrorBanner message="Import failed" onDismiss={() => {}} />)
    const region = errorRegion()
    const nested = Array.from(region.querySelectorAll('[role], [aria-live]'))
    expect(nested.map((el) => el.getAttribute('role') ?? el.getAttribute('aria-live'))).toEqual([])
    // The visible Banner is still there — it just announces through the wrapper, not itself.
    expect(region.querySelector('.banner')).not.toBeNull()
    expect(region.querySelector('.banner')?.hasAttribute('role')).toBe(false)
  })

  // aria-live="off" on the inner node does NOT rescue it (variant B in #436 was silent too), so
  // the guard is about the ROLE being absent, not about muting it.
  it('the wrapper itself is the only live region, and it stays assertive', () => {
    render(<ErrorBanner message="Import failed" />)
    expect(errorRegion()).toHaveTextContent('Import failed')
    expect(screen.queryAllByRole('alert')).toHaveLength(1)
    expect(screen.queryAllByRole('status')).toHaveLength(0)
  })

  // A region that comes into the page already holding its message (the chat's layout comes back with an error in it) is
  // no text change in a mounted region: without the role Windows gets no event for it at all (measured, #1093).
  it('is an alert when it is mounted already holding its message, and keeps the role as the text goes and comes', () => {
    const { rerender } = render(<ErrorBanner message="Import failed" />)
    const region = errorRegion()
    expect(screen.getByRole('alert')).toBe(region)
    expect(region).toHaveTextContent('Import failed')
    // The role set again together with a text would be a second alert to Chromium.
    rerender(<ErrorBanner message={null} />)
    expect(screen.getByRole('alert')).toBe(region)
    expect(region).toBeEmptyDOMElement()
  })

  it('calls onDismiss from the inner Banner dismiss button', () => {
    const onDismiss = vi.fn()
    render(<ErrorBanner message="Something broke" onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
