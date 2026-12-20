import { useEffect, useId, useRef, useState } from 'react'
import type { EngineDownloadJob, EngineDownloadPreview, EngineStatus } from '@shared/types'
import type { MessageKey } from '@shared/i18n'
import type { RuntimeFamily } from '@shared/runtime-sources'
import { engineOfferStands, offeredEngineFamilies } from '@shared/engine-offer'
import { Button, Progress } from '../../components'
import { EngineConfirmDialog } from '../../components/EngineConfirmDialog'
import { useT } from '../../i18n'
import { friendlyIpcError } from '../../lib/errors'

// The engine offer after an update (app-update T8.5a part B; docs/app-updates.md §6.5 "Where it shows; one card, one
// primary", "The card's part (2): before, during, after", "When the offer stands", "A cut-off install"). One offer, two
// places that never stand on one screen together: the "After the update" card's part (2) (`AfterUpdateCard.tsx`, on
// Home and on the AI Model screen) and, on the AI Model screen when the card does not show it, the screen's engine
// notice in its after-update form (`ModelsScreen.tsx`). Both read the offer through `useEngineOffer` and draw its
// controls with `EngineOfferControls`, so they can never present different facts.
//
// The offer is worked out live (§6.5 "When the offer stands"): the engine status (`engine:status`, read at each mount of
// a place that may show it and again after every job of the offer) carries `afterUpdate` and `interrupted`; the families
// come from the shared rule (`shared/engine-offer.ts`), without a family holding an engine problem (whose notice shows
// its reinstall instead, §6.6 "The lookup"). The download way is #516's update job as built (the consent, the gates,
// #782's stop); the file way's button stands beside it (T8.5b builds its consent and its channel).

const LIVE: ReadonlySet<EngineDownloadJob['status']> = new Set(['queued', 'downloading', 'verifying', 'extracting'])

/** A job that still runs (it may be cancelled; its progress line stands). */
export function engineJobLive(job: EngineDownloadJob | null): boolean {
  return job !== null && LIVE.has(job.status)
}

/** How often a running job of the offer is read again (as the AI Model screen's engine poll). */
const OFFER_JOB_POLL_MS = 1000

// The offer's job, kept for this window (a job outlives the place that started it, as `ModelsScreen`'s
// `rememberedEngineJob`): one copy and one poll for every place that shows the offer.
let offerJob: EngineDownloadJob | null = null
const watchers = new Set<(job: EngineDownloadJob | null) => void>()
let poll: ReturnType<typeof setInterval> | null = null

function publish(job: EngineDownloadJob | null): void {
  offerJob = job
  for (const watch of [...watchers]) watch(job)
  schedule()
}

/** The poll runs while the offer's job runs and a place shows it. */
function schedule(): void {
  const wanted = engineJobLive(offerJob) && watchers.size > 0
  if (wanted && poll === null) {
    poll = setInterval(() => {
      const current = offerJob
      if (current === null || !engineJobLive(current)) return
      void Promise.resolve()
        .then(() => window.api.getEngineJob(current.jobId))
        .then(
          (next) => {
            // An answer for a job that is no longer the offer's never overwrites the newer one.
            if (offerJob?.jobId === current.jobId && next?.jobId === current.jobId) publish(next)
          },
          () => undefined
        )
    }, OFFER_JOB_POLL_MS)
  } else if (!wanted && poll !== null) {
    clearInterval(poll)
    poll = null
  }
}

/** The title by parts (§6.5 "Where it shows"): the chat engine, the voice engine, or both. */
export function engineOfferTitleKey(families: readonly string[]): MessageKey {
  const chat = families.includes('llama_cpp')
  const voice = families.includes('whisper_cpp')
  return chat && voice ? 'models.engineUpdate.bothTitle' : chat ? 'models.engineUpdate.title' : 'models.engineUpdate.voiceTitle'
}

/** The done line by parts (§6.5 "The card's part (2)": `models.engineUpdate.done`, `.voiceDone`, `.bothDone`). */
export function engineOfferDoneKey(families: readonly string[]): MessageKey {
  const chat = families.includes('llama_cpp')
  const voice = families.includes('whisper_cpp')
  return chat && voice ? 'models.engineUpdate.bothDone' : voice ? 'models.engineUpdate.voiceDone' : 'models.engineUpdate.done'
}

export interface EngineOffer {
  /** Whether the place knows the offer: the status and the engine problems have answered (or failed) since it became
   *  active. Before that nothing is offered. */
  readonly settled: boolean
  /** The families the offer names now, in the status's order ([] while unread). */
  readonly offered: readonly string[]
  /** §6.5 "When the offer stands": `afterUpdate` and at least one family offered. */
  readonly stands: boolean
  /** A cut-off install was removed at this start (§6.5 "A cut-off install"). */
  readonly interrupted: boolean
  /** The offer's job of this window: running, or the last one that ended. */
  readonly job: EngineDownloadJob | null
  readonly live: boolean
  /** A start refused before a job existed (the gates, another engine job), as main words it. */
  readonly error: string | null
  /** The consent the download button opened (the existing #843 dialog), or null. */
  readonly consent: { readonly preview: EngineDownloadPreview; readonly families: readonly RuntimeFamily[] } | null
  askDownload(): void
  confirmDownload(): void
  closeConsent(): void
  cancelJob(): void
}

/**
 * The offer for one place. `active`: the place may show it now (the card: its facts are read and not dismissed; the
 * AI Model screen: its own status read says `afterUpdate`); only then are the status and the engine problems read, so a
 * place that cannot show it reads nothing. `onEnded` runs once when a job of the offer this place showed ends.
 */
export function useEngineOffer(active: boolean, onEnded?: (job: EngineDownloadJob) => void): EngineOffer {
  // undefined: not answered yet; null: the read failed (nothing is offered on a guess).
  const [status, setStatus] = useState<EngineStatus | null | undefined>(undefined)
  const [problems, setProblems] = useState<readonly string[] | null>(null)
  const [job, setJob] = useState<EngineDownloadJob | null>(offerJob)
  const [error, setError] = useState<string | null>(null)
  const [consent, setConsent] = useState<EngineOffer['consent']>(null)
  const mounted = useRef(true)
  const activeRef = useRef(active)
  activeRef.current = active
  const onEndedRef = useRef(onEnded)
  onEndedRef.current = onEnded

  const readStatus = (): void => {
    void Promise.resolve()
      .then(() => window.api.getEngineStatus())
      .then(
        (answer) => {
          if (mounted.current) setStatus(answer ?? null)
        },
        () => {
          if (mounted.current) setStatus(null)
        }
      )
  }

  useEffect(() => {
    mounted.current = true
    const watch = (next: EngineDownloadJob | null): void => {
      if (mounted.current) setJob(next)
    }
    watchers.add(watch)
    setJob(offerJob)
    schedule()
    return () => {
      mounted.current = false
      watchers.delete(watch)
      schedule()
    }
  }, [])

  // The status at each mount of a place that may show the offer, and the engine problems, kept live.
  useEffect(() => {
    if (!active) return
    let on = true
    const readProblems = (): void => {
      void Promise.resolve()
        .then(() => window.api.getAppStatus())
        .then(
          (s) => {
            if (on) setProblems((s?.engineProblems ?? []).map((p) => p.family))
          },
          () => {
            if (on) setProblems([]) // unknown: main still refuses what it must
          }
        )
    }
    readStatus()
    readProblems()
    const off = window.api.onEngineProblemsChanged(readProblems)
    return () => {
      on = false
      off()
    }
  }, [active])

  // A job of the offer that ends: the status is read again (the offer leaves after a success), then the place is told.
  const before = useRef<EngineDownloadJob | null>(job)
  useEffect(() => {
    const prev = before.current
    before.current = job
    if (prev === null || job === null || prev.jobId !== job.jobId || !engineJobLive(prev) || engineJobLive(job)) return
    if (activeRef.current) {
      // After a success nothing is offered until the new status answers (the two buttons never show again for a
      // moment); after a failure or a cancel the offer stands as it was meanwhile (the part never leaves for a moment).
      if (job.status === 'done') setStatus(undefined)
      readStatus()
    }
    onEndedRef.current?.(job)
  }, [job])

  // Nothing is offered until both reads answered (no offer shown and then taken back for a problem read later).
  const known = status != null && problems !== null ? status : null
  const offered = known !== null ? offeredEngineFamilies(known, problems!) : []
  const stands = known !== null && engineOfferStands(known, problems!)

  const askDownload = (): void => {
    setError(null)
    const families = offered as RuntimeFamily[]
    void Promise.resolve()
      .then(() => window.api.getEnginePlan({ families, update: true }))
      .then(
        (preview) => {
          if (mounted.current) setConsent({ preview, families })
        },
        (e: unknown) => {
          if (mounted.current) setError(friendlyIpcError(e))
        }
      )
  }

  const confirmDownload = (): void => {
    const asked = consent
    setConsent(null)
    if (asked === null) return
    setError(null)
    void Promise.resolve()
      .then(() => window.api.downloadEngine({ families: [...asked.families], update: true }))
      .then(
        (started) => publish(started),
        (e: unknown) => {
          if (mounted.current) setError(friendlyIpcError(e))
        }
      )
  }

  const cancelJob = (): void => {
    const current = job
    if (current === null) return
    void Promise.resolve()
      .then(() => window.api.cancelEngineDownload(current.jobId))
      .then(
        (next) => publish(next),
        (e: unknown) => {
          if (mounted.current) setError(friendlyIpcError(e))
        }
      )
  }

  return {
    settled: active && status !== undefined && problems !== null,
    offered,
    stands,
    interrupted: known !== null && known.interrupted === true,
    job,
    live: engineJobLive(job),
    error,
    consent,
    askDownload,
    confirmDownload,
    closeConsent: () => setConsent(null),
    cancelJob
  }
}

export interface EngineOfferControlsProps {
  readonly offer: EngineOffer
  /** The download gate (`computeDownloadGate`): the download button's state and the line under it. */
  readonly gate: { readonly downloadsEnabled: boolean; readonly blockedReason: string | null }
  /** The card's part (2) names the running install (`updates.engine.installing`); the AI Model notice keeps its line. */
  readonly installingLine: boolean
}

/**
 * The offer's controls (§6.5): before the consent and after a job that did not succeed, its message (a failure) and
 * the two buttons, both secondary (`primary: false`), the download gate's line under the download button only (the file
 * way uses no network, so its button stays enabled; "The file way, the internet switch and the policy"); while a job
 * runs, in their place, `updates.engine.installing` (the card) above the existing progress line with its Cancel.
 */
export function EngineOfferControls({ offer, gate, installingLine }: EngineOfferControlsProps): JSX.Element {
  const { t, lang } = useT()
  const gateLineId = useId()
  const j = offer.job
  let controls: JSX.Element
  if (offer.live && j !== null) {
    const pct = j.totalBytes && j.totalBytes > 0 ? Math.min(100, Math.round((j.receivedBytes / j.totalBytes) * 100)) : null
    controls = (
      <>
        {installingLine && <p>{t('updates.engine.installing')}</p>}
        <Progress
          label={
            j.status === 'extracting'
              ? t('models.engine.extracting')
              : j.status === 'verifying'
                ? t('models.engine.verifying')
                : pct != null
                  ? t('models.engine.progress', { pct })
                  : t('models.engine.downloadingNoTotal')
          }
          value={pct != null && j.status === 'downloading' ? j.receivedBytes : undefined}
          max={pct != null && j.status === 'downloading' ? (j.totalBytes ?? undefined) : undefined}
        />
        <Button size="sm" onClick={offer.cancelJob}>
          {t('models.download.cancel')}
        </Button>
      </>
    )
  } else {
    // The newest first: a start refused after a failed job names the refusal.
    const failed = offer.error ?? (j?.status === 'failed' ? j.error : null)
    controls = (
      <>
        {failed && <p className="hint mt-0">{failed}</p>}
        <Button
          size="sm"
          disabled={!gate.downloadsEnabled}
          aria-describedby={gate.blockedReason ? gateLineId : undefined}
          onClick={offer.askDownload}
        >
          {t('updates.engine.download')}
        </Button>
        {gate.blockedReason && (
          <p id={gateLineId} className="hint mb-0">
            {gate.blockedReason}
          </p>
        )}
        {/* The file way (§6.5 "The file way: the window and the files"): its consent and channel are T8.5b's. */}
        <Button size="sm">{t('updates.engine.fromFile')}</Button>
      </>
    )
  }
  return (
    <div className="engine-install">
      {controls}
      {offer.consent !== null && (
        <EngineConfirmDialog
          open
          preview={offer.consent.preview}
          title={t(engineOfferTitleKey(offer.consent.families))}
          confirmLabel={t('updates.engine.download')}
          downloadsEnabled={gate.downloadsEnabled}
          blockedReason={gate.blockedReason}
          onConfirm={offer.confirmDownload}
          onCancel={offer.closeConsent}
          lang={lang}
          t={t}
        />
      )}
    </div>
  )
}
