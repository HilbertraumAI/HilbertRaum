import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, ErrorBanner } from '../components'
import { useT } from '../i18n'
import { fmtDiskGb, fmtDiskSize } from '@shared/format'
import type { PlaceQuestion, SetUpDriveResult, WorkspaceStateInfo } from '@shared/types'
import { HELD_BUTTON_CLASS } from './updates/SupportCopy'

// #1146: the question at the first start, where HilbertRaum keeps the data, in place of the first run's welcome step.
// Design record: docs/drive-layout.md "A drive the app sets up itself". Main decides whether it comes up and what the
// drive answer may do (`place-question.ts`); this card words it and passes the answer on.
//
// Two answers, each a description with its button below it, set apart by a hairline: "The drive then holds only the app"
// belongs to the second button and must not read as the result of the first. Neither is preset or primary, and the heading
// takes the focus, so an Enter press starts nothing. Where the drive answer can't be given, one sentence stands in its
// place. The app does not start itself again: once the drive is set up, the card says so and has one button, which quits.

interface Props {
  question: PlaceQuestion
  /** The gate's brand lockup. */
  brand: ReactNode
  /** The computer answer: the first run goes on, on this computer. Nothing is written for it. */
  onComputer: () => void
  /** Main's state after the drive answer. */
  onStateChange?: (next: WorkspaceStateInfo) => void
}

/** What went wrong, and what "Copy details for support" copies (null: main had nothing to say about it). */
interface Failure {
  text: string
  details: string | null
}

export function PlaceQuestionCard({ question, brand, onComputer, onStateChange }: Props): JSX.Element {
  const { t, lang } = useT()
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  const done = question.kind === 'done'

  // The whole screen is new, and again when the answer has taken its place: the heading takes the focus, not a button.
  useEffect(() => {
    heading.current?.focus()
  }, [done])

  async function setUpDrive(folder: string): Promise<void> {
    if (working) return
    setWorking(true)
    setFailure(null)
    setCopied(null)
    let result: SetUpDriveResult | null = null
    try {
      result = await window.api.setUpDrive()
    } catch {
      // The generic text below.
    }
    setWorking(false)
    if (result !== null && 'state' in result && (result.ok || explains(result.state))) {
      onStateChange?.(result.state)
      return
    }
    setFailure({
      text:
        result !== null && !result.ok && result.reason === 'not_writable'
          ? t('gate.place.error.notWritable', { folder })
          : t('gate.place.error.other'),
      details: result !== null && 'details' in result ? result.details : null
    })
  }

  // As on the start-failure card (#1024 CR-5): each press empties the line and fills it two frames later, so the same
  // answer said again is heard again.
  async function copyDetails(details: string): Promise<void> {
    setCopied(null)
    const ok = await window.api.copyToClipboard(details).catch(() => false)
    requestAnimationFrame(() => requestAnimationFrame(() => setCopied(t(ok ? 'diag.copied' : 'diag.copyFailed'))))
  }

  /** The drive answer: its description and its button, or the sentence that stands in place of both. */
  function driveAnswer(asked: Extract<PlaceQuestion, { kind: 'ask' }>): JSX.Element {
    const { folder, system, drive } = asked
    if (!drive.offered) {
      return (
        <p className="hint">
          {drive.because === 'folder'
            ? t('gate.place.drive.off', { name: drive.appFileName })
            : t('gate.place.drive.tooSmall', {
                free: fmtDiskSize(drive.freeBytes, lang),
                needed: fmtDiskGb(drive.neededBytes, lang)
              })}
        </p>
      )
    }
    return (
      <>
        <p className="hint" id={`${id}-drive`}>
          {asked.holdsWorkspace
            ? t('gate.place.drive.detailHoldsWorkspace', { folder })
            : t('gate.place.drive.detail', { folder, system })}
        </p>
        {/* Marked disabled while it works, so the pressed button keeps the focus (`SupportCopy.tsx`). */}
        <Button
          aria-describedby={`${id}-drive ${id}-later`}
          aria-disabled={working ? true : undefined}
          className={working ? HELD_BUTTON_CLASS : undefined}
          onClick={() => void setUpDrive(folder)}
        >
          {t('gate.place.drive.label')}
        </Button>
      </>
    )
  }

  const details = failure?.details ?? null
  return (
    <div className="gate-shell">
      <div className="gate-card card">
        {brand}
        <h1 ref={heading} tabIndex={-1}>
          {t('gate.place.title')}
        </h1>
        {!done && <p className="hint">{t('gate.place.intro')}</p>}
        {!done && <div className="gate-place-answer">{driveAnswer(question)}</div>}
        {/* Both regions stay in the page from the question to its end, so what comes into them is announced (#436). */}
        <p className="hint" role="status" key="status">
          {done ? t('gate.place.done.text') : working ? t('gate.place.working') : ''}
        </p>
        <ErrorBanner key="error" message={failure?.text} />
        {!done && details !== null && (
          <div className="gate-start-failed-actions">
            <Button onClick={() => void copyDetails(details)}>{t('gate.startFailed.copyDetails')}</Button>
            <p className="hint" role="status">
              {copied ?? ''}
            </p>
          </div>
        )}
        {done ? (
          <Button variant="primary" onClick={() => window.close()}>
            {t('gate.place.done.quit')}
          </Button>
        ) : (
          <>
            <div className="gate-place-answer">
              <p className="hint" id={`${id}-computer`}>
                {t('gate.place.computer.detail')}
              </p>
              <Button aria-describedby={`${id}-computer ${id}-later`} disabled={working} onClick={onComputer}>
                {t('gate.place.computer.label')}
              </Button>
            </div>
            <p className="hint gate-place-later" id={`${id}-later`}>
              {t('gate.place.later')}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

/** Whether `state` shows why the press did nothing: another screen, the drive set up, or the reason the answer is off. */
function explains({ state, placeQuestion }: WorkspaceStateInfo): boolean {
  if (state !== 'uninitialized' || placeQuestion?.kind === 'done') return true
  return placeQuestion !== undefined && !placeQuestion.drive.offered
}
