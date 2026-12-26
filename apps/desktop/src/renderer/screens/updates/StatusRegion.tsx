import { useEffect, useState } from 'react'

// The polite region of an update place (app-update T6.9b F1a; T6.8's A1, review-4 D-1; docs/app-updates.md §3.7): one
// standing `role="status"` element, visually hidden, mounted with its place and empty at rest. A region that is put into
// the page already holding its text is not announced (#436, #1024, M-U1; T6.8 measured 28 of 28 such insertions silent),
// so each thing said arrives as a change inside this one: the region is emptied in the same render that brings the new
// words, and the words are set two animation frames later, so the empty region is painted in between and the same words
// said again are heard again (the start-failure card's pattern, `WorkspaceGate.tsx`). Its words are approved texts only,
// each line its own element (the prepared update's two lines are never joined into a new sentence, ruling G5).

/** One thing a place says: its lines, in order. A new object is a new announcement, even with the same lines. */
export interface Said {
  readonly lines: readonly string[]
}

/** The region. `said` null empties it (a removal is not announced). */
export function StatusRegion({ said }: { said: Said | null }): JSX.Element {
  const [shown, setShown] = useState<Said | null>(null)
  const [heard, setHeard] = useState<Said | null>(said)
  // A new announcement empties the region in this very render, before its words are set.
  if (said !== heard) {
    setHeard(said)
    setShown(null)
  }
  useEffect(() => {
    if (said === null) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setShown(said))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [said])
  return (
    <div role="status" className="sr-only">
      {shown?.lines.map((line, index) => <p key={index}>{line}</p>)}
    </div>
  )
}
