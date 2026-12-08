import { useEffect, useRef, useState } from 'react'
import { Button, Progress } from '../../components'
import { useT } from '../../i18n'
import type {
  DiscardStagedAnswer,
  ImportFileAnswer,
  ImportFileArgument,
  ImportRefusal,
  ImportUpdateFacts,
  ImportWarning,
  OldFileNotice,
  UpdatesStatus
} from '@shared/updates/import-types'
import { UpdateNotice } from './UpdateNotice'
import { buttonPlace, formatDay, oldFileMessage, refusalMessage, warningMessage, type UpdateMessage } from './update-messages'
import { followStatus, rememberStagedFacts, stagedFactsFor } from './staged-facts'

// The import of an update file and the prepared update (app-update T6.4b; copy deck §3.1, §3.4; docs/app-updates.md
// §3.5, §3.7): the import button, or the one line that stands in its place; a run's state with its progress and Cancel;
// the run's answer; the old-file question with its token; the card of the prepared update with "Don't install this
// update". Settings → Updates uses it, and the unlock screen's sheet (T6.5).
//
// main owns the run: it goes on when this screen unmounts (a lock unmounts every screen, A14), so every mount reads
// `updates:status` and shows a running run with its Cancel, never a fresh button. While a run, a call of this window or
// the drive check goes, the status is asked again at most every 250 ms (record §3.5 "Progress"). Every rejection of an
// update channel, whatever its text, shows the generic failure and never the error's message: on the start-failure card
// the channels may be missing altogether (record §3.5 "The service and its start").

/** At most four status reads a second while something goes (record §3.5 "Progress"). */
export const UPDATE_STATUS_POLL_MS = 250

/** What the last call of this window answered, as the control shows it until the next one. */
type Outcome =
  | { readonly kind: 'refused'; readonly refusal: ImportRefusal }
  | {
      readonly kind: 'confirm'
      readonly token: string
      readonly update: ImportUpdateFacts
      readonly notice: OldFileNotice
      readonly notices: readonly ImportWarning[]
    }
  | {
      readonly kind: 'line'
      readonly key: 'updates.run.cancelled' | 'updates.run.busy' | 'updates.run.expired' | 'updates.staged.discarded'
    }

/** The import's state for one screen: what Settings → Updates and the unlock screen's sheet render from. */
export interface UpdateImport {
  /** The last status answer; null until the first read answered, or when every read failed. */
  readonly status: UpdatesStatus | null
  /** True once the first status read answered or failed. */
  readonly loaded: boolean
  /** True after an update channel rejected (the generic failure shows); the next action clears it. */
  readonly failed: boolean
  /** The call of this window that has not answered yet. */
  readonly calling: 'import' | 'discard' | null
  /** True from a Cancel answered `stopping` until the run ends. */
  readonly stopping: boolean
  readonly outcome: Outcome | null
  readonly startImport: (arg?: ImportFileArgument) => void
  readonly answerOldFile: (useIt: boolean) => void
  readonly cancel: () => void
  readonly discard: (version: string) => void
  readonly closeOutcome: () => void
}

/** True while main runs an import. */
const runGoing = (status: UpdatesStatus): boolean => status.import.state !== 'idle'

export function useUpdateImport(): UpdateImport {
  const [status, setStatus] = useState<UpdatesStatus | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [calling, setCalling] = useState<'import' | 'discard' | null>(null)
  const [stopping, setStopping] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  // Every status answer, failed or not, bumps it, so the next poll is scheduled after the last read.
  const [reads, setReads] = useState(0)
  const mounted = useRef(true)
  const callingRef = useRef<'import' | 'discard' | null>(null)
  const stoppingRef = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function read(): Promise<UpdatesStatus | null> {
    let answer: UpdatesStatus | null = null
    try {
      answer = await window.api.updatesStatus()
      followStatus(answer)
    } catch {
      if (mounted.current) setFailed(true)
    }
    if (mounted.current) {
      if (answer !== null) {
        setStatus(answer)
        // A run that ended without a call of this window (one started elsewhere): its Cancel is over.
        if (!runGoing(answer) && callingRef.current === null) {
          stoppingRef.current = false
          setStopping(false)
        }
      }
      setLoaded(true)
      setReads((n) => n + 1)
    }
    return answer
  }

  useEffect(() => {
    void read()
    // The first read only; the poll below takes over while something goes.
  }, [])

  const polling =
    calling !== null ||
    (status !== null && (runGoing(status) || (status.drive.kind === 'prepared' && status.drive.sweeping)))
  useEffect(() => {
    if (!polling) return
    const timer = setTimeout(() => void read(), UPDATE_STATUS_POLL_MS)
    return () => clearTimeout(timer)
  }, [polling, reads])

  /** The call is this window's: its answer comes back here, whatever the screen shows meanwhile. */
  function begin(kind: 'import' | 'discard'): boolean {
    if (callingRef.current !== null) return false
    callingRef.current = kind
    setCalling(kind)
    setOutcome(null)
    setFailed(false)
    return true
  }

  async function startImport(arg?: ImportFileArgument): Promise<void> {
    if (!begin('import')) return
    stoppingRef.current = false
    setStopping(false)
    let answer: ImportFileAnswer | null = null
    try {
      // No argument opens the file window; only `{ confirmToken }` redeems a question (record §3.5).
      answer = await (arg === undefined ? window.api.updatesImportFile() : window.api.updatesImportFile(arg))
    } catch {
      if (mounted.current) setFailed(true)
    }
    // Kept even when this screen is gone: the prepared update's card reads them wherever it shows next.
    if (answer?.kind === 'staged') rememberStagedFacts(answer.update, answer.notices)
    const wasStopping = stoppingRef.current
    callingRef.current = null
    stoppingRef.current = false
    const after = await read()
    if (!mounted.current) return
    setCalling(null)
    setStopping(false)
    if (answer !== null) setOutcome(importOutcome(answer, wasStopping, after))
  }

  async function discard(version: string): Promise<void> {
    if (!begin('discard')) return
    let answer: DiscardStagedAnswer | null = null
    try {
      answer = await window.api.updatesDiscardStaged({ version })
    } catch {
      if (mounted.current) setFailed(true)
    }
    callingRef.current = null
    const after = await read()
    if (!mounted.current) return
    setCalling(null)
    if (answer !== null) setOutcome(discardOutcome(answer, after))
  }

  async function cancel(): Promise<void> {
    try {
      const answer = await window.api.updatesCancel()
      if (answer.kind === 'stopping') {
        stoppingRef.current = true
        if (mounted.current) setStopping(true)
      }
    } catch {
      if (mounted.current) setFailed(true)
    }
  }

  function answerOldFile(useIt: boolean): void {
    if (outcome?.kind !== 'confirm') return
    if (useIt) {
      void startImport({ confirmToken: outcome.token })
      return
    }
    // The question's Cancel spends its token in main (record §3.5 `updates:cancel`: in every case).
    setOutcome(null)
    void cancel()
  }

  return {
    status,
    loaded,
    failed,
    calling,
    stopping,
    outcome,
    startImport: (arg) => void startImport(arg),
    answerOldFile,
    cancel: () => void cancel(),
    discard: (version) => void discard(version),
    closeOutcome: () => setOutcome(null)
  }
}

/** True when the status shows a run, so a `busy` answer needs no words of its own (copy deck, `updates.run.busy`). */
const runOnScreen = (after: UpdatesStatus | null): boolean => after !== null && runGoing(after)

function importOutcome(answer: ImportFileAnswer, wasStopping: boolean, after: UpdatesStatus | null): Outcome | null {
  switch (answer.kind) {
    case 'staged':
    case 'closed':
      return null
    case 'confirm':
      // After a Cancel answered `stopping`, the run's question is dropped: its token is already spent, so the answer
      // would only meet `expired` (record §3.5 `updates:cancel`). The run was cancelled.
      return wasStopping
        ? { kind: 'line', key: 'updates.run.cancelled' }
        : { kind: 'confirm', token: answer.token, update: answer.update, notice: answer.notice, notices: answer.notices }
    case 'refused':
      return { kind: 'refused', refusal: answer.refusal }
    case 'cancelled':
      return { kind: 'line', key: 'updates.run.cancelled' }
    case 'busy':
      return runOnScreen(after) ? null : { kind: 'line', key: 'updates.run.busy' }
    case 'expired':
      return { kind: 'line', key: 'updates.run.expired' }
  }
}

function discardOutcome(answer: DiscardStagedAnswer, after: UpdatesStatus | null): Outcome | null {
  switch (answer.kind) {
    case 'discarded':
    case 'not-staged':
      return { kind: 'line', key: 'updates.staged.discarded' }
    case 'busy':
      return runOnScreen(after) ? null : { kind: 'line', key: 'updates.run.busy' }
    case 'refused':
      return { kind: 'refused', refusal: answer.refusal }
  }
}

/** A notice the user may close with its ✕ (a warning): closed for as long as this element lives. */
function ClosableNotice({ message }: { message: UpdateMessage }): JSX.Element | null {
  const [closed, setClosed] = useState(false)
  if (closed) return null
  return (
    <UpdateNotice message={message} helpOpen={false} tone="warning" dismiss={{ kind: 'notice', onDismiss: () => setClosed(true) }} />
  )
}

/** The two warnings on an accepted file (codes 14 and 15), help closed. */
function Warnings({ notices }: { notices: readonly ImportWarning[] }): JSX.Element {
  const i18n = useT()
  return (
    <>
      {notices.map((warning) => (
        <ClosableNotice key={warning.code} message={warningMessage(warning, i18n)} />
      ))}
    </>
  )
}

/** A plain line of the control (a state, an end without a code), announced politely. */
function Line({ text }: { text: string }): JSX.Element {
  return (
    <p className="hint" role="status">
      {text}
    </p>
  )
}

export interface ImportControlProps {
  readonly updates: UpdateImport
  /** The line above the button, only together with it: `updates.install.hint` here, `gate.updates.intro` on the sheet. */
  readonly intro: string
  /** "You can keep working while this runs.": in Settings only, not on the unlock screen (copy deck, UX-10). */
  readonly keepWorking: boolean
}

/** The import button, or the line in its place, a run, or the last answer (record §3.7's order of places). */
export function ImportControl({ updates, intro, keepWorking }: ImportControlProps): JSX.Element | null {
  const i18n = useT()
  const { t } = i18n
  const { status, failed, calling, stopping, outcome } = updates
  const failedLine = failed ? <Line text={t('updates.run.failed')} /> : null

  if (status === null) return failedLine

  // A run on screen: this window's call (until main reports its state) or one main reports, wherever it started.
  if (stopping || calling === 'import' || runGoing(status)) {
    const run = status.import
    const cancelButton = <Button onClick={updates.cancel}>{t('common.cancel')}</Button>
    let view: JSX.Element
    if (stopping) view = <Line text={t('updates.run.stopping')} />
    else if (run.state === 'committing') {
      view = (
        <>
          <Line text={t('updates.run.committing')} />
          <Warnings notices={run.notices} />
        </>
      )
    } else if (run.state === 'copying') {
      const pct = run.total > 0 ? Math.min(100, Math.floor((run.done / run.total) * 100)) : 0
      view = (
        <>
          <Progress label={t('updates.run.copying', { pct })} value={run.done} max={run.total} />
          {keepWorking && <p className="hint">{t('updates.run.keepWorking')}</p>}
          <Warnings notices={run.notices} />
          <div className="actions">{cancelButton}</div>
        </>
      )
    } else {
      view = (
        <>
          <Line text={t(run.state === 'choosing' ? 'updates.run.choosing' : 'updates.run.checking')} />
          <div className="actions">{cancelButton}</div>
        </>
      )
    }
    return (
      <>
        {view}
        {failedLine}
      </>
    )
  }

  const place = buttonPlace(status, i18n)
  if (place !== null) {
    return (
      <>
        {place.kind === 'sweeping' ? (
          <Line text={t('updates.drive.sweeping')} />
        ) : (
          <UpdateNotice message={place.message} helpOpen tone="warning" />
        )}
        {failedLine}
      </>
    )
  }

  if (outcome?.kind === 'confirm') {
    return (
      <>
        <UpdateNotice message={oldFileMessage(outcome.notice, i18n)} helpOpen={false} tone="warning">
          <p>{t('updates.staged.version', { version: outcome.update.version })}</p>
        </UpdateNotice>
        <Warnings notices={outcome.notices} />
        <div className="actions">
          <Button variant="primary" onClick={() => updates.answerOldFile(true)}>
            {t('updates.import.oldFile.confirm')}
          </Button>
          <Button onClick={() => updates.answerOldFile(false)}>{t('common.cancel')}</Button>
        </div>
        {failedLine}
      </>
    )
  }

  return (
    <>
      <p className="hint">{intro}</p>
      <div className="actions">
        <Button variant="primary" onClick={() => updates.startImport()} disabled={calling !== null}>
          {t('updates.import.button')}
        </Button>
      </div>
      {failedLine}
      {outcome?.kind === 'refused' && (
        <UpdateNotice
          message={refusalMessage(outcome.refusal, i18n)}
          helpOpen
          tone="warning"
          dismiss={{ kind: 'notice', onDismiss: updates.closeOutcome }}
        />
      )}
      {outcome?.kind === 'line' && <Line text={t(outcome.key)} />}
    </>
  )
}

/**
 * The prepared update's card (copy deck §3.1 "Prepared update"): its version; its date, summary and warnings when this
 * window imported it (rulings Q4); "Don't install this update". It never says the update will install or is verified:
 * the check that decides runs after PR-7b's "Restart and update" and can refuse.
 */
export function StagedUpdateCard({ updates }: { updates: UpdateImport }): JSX.Element | null {
  const i18n = useT()
  const { t, lang } = i18n
  const status = updates.status
  if (status === null) return null
  const drive = status.drive
  if (drive.kind !== 'prepared' || drive.staged === null) return null
  const version = drive.staged.version
  const facts = stagedFactsFor(version)
  const busy = updates.calling !== null || runGoing(status) || drive.sweeping
  return (
    <section className="card">
      <h2>{t('updates.staged.title')}</h2>
      <p>{t('updates.staged.version', { version })}</p>
      {facts?.issued != null && <p className="hint">{t('updates.staged.issued', { date: formatDay(facts.issued, lang) })}</p>}
      {facts?.summary != null && (
        <>
          <h3>{t('updates.staged.summaryTitle')}</h3>
          <p>{facts.summary}</p>
        </>
      )}
      {facts !== null && <Warnings notices={facts.notices} />}
      {/* PR-7b (T7.1): UPD-READY's text and "Restart and update" go here. Empty on purpose in PR-6b. */}
      {/* PR-7b (T7.9): the outcome of the last update goes here. Empty on purpose in PR-6b. */}
      {!drive.inProgress && (
        <div className="actions">
          <Button onClick={() => updates.discard(version)} disabled={busy}>
            {t('updates.staged.discard')}
          </Button>
          <span className="hint">{t('updates.staged.discardHint')}</span>
        </div>
      )}
    </section>
  )
}
