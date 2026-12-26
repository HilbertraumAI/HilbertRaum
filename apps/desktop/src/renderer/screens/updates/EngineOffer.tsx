import { useEffect, useId, useRef, useState } from 'react'
import type { EngineDownloadJob, EngineDownloadPreview, EngineFileEnd, EngineFileRefusal, EngineStatus } from '@shared/types'
import type { MessageKey, UiLanguage } from '@shared/i18n'
import type { RuntimeFamily } from '@shared/runtime-sources'
import { engineOfferStands, offeredEngineFamilies } from '@shared/engine-offer'
import { fmt1, unitJoin } from '@shared/format'
import { Button, Progress } from '../../components'
import { EngineConfirmDialog } from '../../components/EngineConfirmDialog'
import type { Translator } from '../../components/translator'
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
// #782's stop); the file way (T8.5b) shares the consent and the job's poll, and main's `engine:installFromFiles` opens
// the file window; its refusals and its job's end come back as closed words, whose texts the window picks.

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

// ---- The file way's texts (T8.5b; §6.5 "Refusals and failures, and who picks their texts"): main answers a closed word
// and its values, the window picks the text, and a job's own message never shows. A word true for both ways keeps the
// download way's text, as built; the others have file-way texts, never a key that speaks of a download.

const REFUSAL_LINES: Record<EngineFileRefusal, MessageKey> = {
  locked: 'updates.engine.file.locked',
  alreadyRunning: 'updates.engine.file.alreadyRunning',
  updateBusy: 'main.engine.updateBusy',
  notOffered: 'updates.engine.file.notOffered',
  noSources: 'main.engine.noSources',
  noHostBuild: 'main.engine.noHostBuild',
  placeholderHash: 'updates.engine.file.placeholderHash'
}

const END_LINES: Partial<Record<EngineFileEnd['reason'], MessageKey>> = {
  copy: 'updates.engine.file.copy',
  incomplete: 'updates.engine.file.incomplete',
  install: 'updates.engine.file.install',
  filesInUse: 'main.engine.filesInUse',
  fileMissing: 'updates.engine.file.fileMissing',
  internal: 'updates.engine.file.internal'
}

/**
 * #1118: the texts of an engine job that name the AI engine, and the same texts for the voice engine. A job that installs
 * the voice engine alone reads the second; a job with the chat engine (alone, or both engines) the first. All are the
 * file way's but `updates.engine.installing`, which a download shows too.
 */
const VOICE_LINES: Partial<Record<MessageKey, MessageKey>> = {
  'updates.engine.installing': 'updates.engine.voice.installing',
  'updates.engine.file.copying': 'updates.engine.voice.copying',
  'updates.engine.file.wrongFile.text': 'updates.engine.file.voice.wrongFile.text',
  'updates.engine.file.wrongFile.textMany': 'updates.engine.file.voice.wrongFile.textMany',
  'updates.engine.file.wrongFile.help': 'updates.engine.file.voice.wrongFile.help',
  'updates.engine.file.missing': 'updates.engine.file.voice.missing',
  'updates.engine.file.missing.help': 'updates.engine.file.voice.missing.help',
  'updates.engine.file.ignored': 'updates.engine.file.voice.ignored',
  'updates.engine.file.locked': 'updates.engine.file.voice.locked',
  'updates.engine.file.alreadyRunning': 'updates.engine.file.voice.alreadyRunning',
  'main.engine.updateBusy': 'updates.engine.file.voice.busy',
  'updates.engine.file.notOffered': 'updates.engine.file.voice.notOffered',
  'updates.engine.file.placeholderHash': 'updates.engine.file.voice.placeholderHash',
  'updates.engine.file.incomplete': 'updates.engine.file.voice.incomplete',
  'updates.engine.file.fileMissing': 'updates.engine.file.voice.fileMissing',
  'updates.engine.file.install': 'updates.engine.file.voice.install',
  'updates.engine.file.internal': 'updates.engine.file.voice.internal'
}

/**
 * The text `key` for a job (or a request) of `families`: the voice engine's own when it installs that engine alone. A job
 * that names no families keeps the AI engine's.
 */
export function engineLineKey(key: MessageKey, families: readonly string[] = []): MessageKey {
  const voiceAlone = families.includes('whisper_cpp') && !families.includes('llama_cpp')
  return voiceAlone ? (VOICE_LINES[key] ?? key) : key
}

/** The label of a running engine job's Cancel (#1118): an install from files downloads nothing. */
export function engineJobCancelKey(job: EngineDownloadJob): MessageKey {
  return job.way === 'file' ? 'updates.engine.file.cancel' : 'models.download.cancel'
}

/** File names as one list in the interface language ("a, b, c"). */
function namesList(names: readonly string[], lang: UiLanguage): string {
  return new Intl.ListFormat(lang, { style: 'long', type: 'unit' }).format(names)
}

/**
 * `main.engine.notEnoughSpace`'s two figures, by the rule main's engine job writes them with (`runtime-download.ts`
 * `spaceFigures`, the model downloader's #768): both in the unit the size needs, one decimal, free space rounded down to
 * the tenth, the size shown otherwise unless that prints the same tenth, and then rounded up.
 */
function spaceFigures(space: NonNullable<EngineFileEnd['space']>, lang: UiLanguage): { needed: string; free: string } {
  const { neededBytes, freeBytes } = space
  const [unit, label]: [number, string] = neededBytes >= 1e9 ? [1e9, 'GB'] : neededBytes >= 1e6 ? [1e6, 'MB'] : [1e3, 'KB']
  const shown = (bytes: number): string => `${fmt1(bytes / unit, lang)}${unitJoin(lang)}${label}`
  const tenth = unit / 10
  const free = shown(Math.floor(freeBytes / tenth) * tenth)
  let needed = shown(neededBytes)
  if (needed === free) needed = shown(Math.ceil(neededBytes / tenth) * tenth)
  return { needed, free }
}

/** The line a refusal of the file way shows, before a job exists: `families` are the ones it was asked to install. */
export function engineFileRefusalLine(word: EngineFileRefusal, families: readonly string[], t: Translator): string {
  return t(engineLineKey(REFUSAL_LINES[word] ?? 'updates.engine.file.internal', families))
}

/** `ignored`'s line, named under the done line or under `updates.engine.file.missing`. */
function ignoredLine(job: EngineDownloadJob, t: Translator, lang: UiLanguage): string[] {
  const ignored = job.ignored ?? []
  return ignored.length > 0 ? [t(engineLineKey('updates.engine.file.ignored', job.families), { files: namesList(ignored, lang) })] : []
}

/**
 * The lines an ended job of the offer shows above the two buttons again (a failure), in order: the file way's by its end
 * word and values; the download way's own message, as built. A cancel, a success and a running job show none here.
 */
export function engineJobEndLines(job: EngineDownloadJob, t: Translator, lang: UiLanguage): string[] {
  if (job.way !== 'file') return job.status === 'failed' && job.error ? [job.error] : []
  const end = job.fileEnd
  if (end === undefined || end.reason === 'cancelled' || job.status === 'done') return []
  // #1118: each text by the engine the job installs.
  const line = (key: MessageKey, params?: Record<string, string>): string => t(engineLineKey(key, job.families), params)
  const missing = (names: readonly string[]): string[] =>
    names.length > 0 ? [line('updates.engine.file.missing', { files: namesList(names, lang) }), ...ignoredLine(job, t, lang)] : []
  switch (end.reason) {
    case 'wrongFiles': {
      const files = end.files ?? []
      const text =
        files.length === 1
          ? line('updates.engine.file.wrongFile.text', { file: files[0]! })
          : line('updates.engine.file.wrongFile.textMany', { files: namesList(files, lang) })
      return [text, line('updates.engine.file.wrongFile.help'), ...missing(end.missing ?? [])]
    }
    case 'missing':
      return [...missing(end.missing ?? []), line('updates.engine.file.missing.help')]
    case 'noSpace':
      return [end.space ? line('main.engine.notEnoughSpace', spaceFigures(end.space, lang)) : line('updates.engine.file.internal')]
    case 'notReplaced':
      return [line(end.why === 'locked' ? 'updates.engine.file.locked' : 'main.engine.updateBusy')]
    default:
      return [line(END_LINES[end.reason] ?? 'updates.engine.file.internal')]
  }
}

/** The lines a job of the offer that succeeded says at once: the done line by parts, and the file way's `ignored` under it. */
export function engineJobDoneLines(job: EngineDownloadJob, t: Translator, lang: UiLanguage): string[] {
  return [t(engineOfferDoneKey(job.families ?? [])), ...(job.way === 'file' ? ignoredLine(job, t, lang) : [])]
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
  /** T8.5b: the file way refused before a job existed, by its word and the families asked for (the window's text). */
  readonly refusal: { readonly word: EngineFileRefusal; readonly families: readonly RuntimeFamily[] } | null
  /** The consent a way's button opened (the existing #843 dialog, T8.5b: for either way), or null. */
  readonly consent: {
    readonly preview: EngineDownloadPreview
    readonly families: readonly RuntimeFamily[]
    readonly way: 'download' | 'file'
  } | null
  askDownload(): void
  /** T8.5b: "Install AI engine from a file…": the consent, then main's file window. */
  askFromFile(): void
  /** The consent's confirm: its way's job. */
  confirm(): void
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
  const [refusal, setRefusal] = useState<EngineOffer['refusal']>(null)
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

  /** The consent of `way`: main's plan of the families offered (the same request either way). */
  const ask = (way: 'download' | 'file'): void => {
    setError(null)
    setRefusal(null)
    const families = offered as RuntimeFamily[]
    void Promise.resolve()
      .then(() => window.api.getEnginePlan({ families, update: true }))
      .then(
        (preview) => {
          if (mounted.current) setConsent({ preview, families, way })
        },
        (e: unknown) => {
          if (mounted.current) setError(friendlyIpcError(e))
        }
      )
  }

  const confirm = (): void => {
    const asked = consent
    setConsent(null)
    if (asked === null) return
    setError(null)
    setRefusal(null)
    const failed = (e: unknown): void => {
      if (mounted.current) setError(friendlyIpcError(e))
    }
    if (asked.way === 'download') {
      void Promise.resolve()
        .then(() => window.api.downloadEngine({ families: [...asked.families], update: true }))
        .then((started) => publish(started), failed)
      return
    }
    // T8.5b: main opens the file window; a window closed with no file changes nothing and shows nothing.
    void Promise.resolve()
      .then(() => window.api.installEngineFromFiles({ families: [...asked.families] }))
      .then((answer) => {
        if (answer.answer === 'started') publish(answer.job)
        else if (answer.answer === 'refused' && mounted.current) setRefusal({ word: answer.word, families: asked.families })
      }, failed)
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
    refusal,
    consent,
    askDownload: () => ask('download'),
    askFromFile: () => ask('file'),
    confirm,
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
        {installingLine && <p>{t(engineLineKey('updates.engine.installing', j.families))}</p>}
        <Progress
          label={
            j.status === 'extracting'
              ? t('models.engine.extracting')
              : j.status === 'verifying'
                ? t('models.engine.verifying')
                : j.way === 'file'
                  ? // T8.5b: the file way copies (the bytes copied of the bytes to copy), then unpacks as built.
                    t(engineLineKey('updates.engine.file.copying', j.families), { pct: pct ?? 0 })
                  : pct != null
                    ? t('models.engine.progress', { pct })
                    : t('models.engine.downloadingNoTotal')
          }
          value={pct != null && j.status === 'downloading' ? j.receivedBytes : undefined}
          max={pct != null && j.status === 'downloading' ? (j.totalBytes ?? undefined) : undefined}
        />
        <Button size="sm" onClick={offer.cancelJob}>
          {t(engineJobCancelKey(j))}
        </Button>
      </>
    )
  } else {
    // The newest first: a start refused after a failed job names the refusal. T8.5b: the file way's words by the
    // window's texts, never a job's own message.
    const lines =
      offer.error !== null
        ? [offer.error]
        : offer.refusal !== null
          ? [engineFileRefusalLine(offer.refusal.word, offer.refusal.families, t)]
          : j !== null
            ? engineJobEndLines(j, t, lang)
            : []
    controls = (
      <>
        {lines.map((line, i) => (
          <p key={i} className="hint mt-0">
            {line}
          </p>
        ))}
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
        {/* The file way (§6.5 "The file way: the window and the files", T8.5b): no network, so neither the switch nor
            the policy disables it, and no gate line stands under it. */}
        <Button size="sm" onClick={offer.askFromFile}>
          {t('updates.engine.fromFile')}
        </Button>
      </>
    )
  }
  const consent = offer.consent
  const fileWay = consent?.way === 'file'
  return (
    <div className="engine-install">
      {controls}
      {consent !== null && (
        <EngineConfirmDialog
          open
          preview={consent.preview}
          title={t(engineOfferTitleKey(consent.families))}
          // Its confirm repeats the way's button (§6.5 "The consent").
          confirmLabel={t(fileWay ? 'updates.engine.fromFile' : 'updates.engine.download')}
          downloadsEnabled={fileWay || gate.downloadsEnabled}
          blockedReason={fileWay ? null : gate.blockedReason}
          onConfirm={offer.confirm}
          onCancel={offer.closeConsent}
          lang={lang}
          t={t}
          offerWay={consent.way}
        />
      )}
    </div>
  )
}
