import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Banner, Button } from '../../components'
import { useT } from '../../i18n'
import { inNameOrder } from '../../lib/collation'
import { computeDownloadGate } from '../../lib/downloadGate'
import { fmtDiskGb, fmtDiskSize } from '@shared/format'
import type { AfterUpdateChange, AfterUpdateInfo, EngineDownloadJob, PolicyStatus } from '@shared/types'
import type { UpdatesStatus } from '@shared/updates/import-types'
import {
  EngineOfferControls,
  engineFileRefusalLine,
  engineJobDoneLines,
  engineJobEndLines,
  engineLineKey,
  useEngineOffer
} from './EngineOffer'
import { PASSING_STATE_MS } from './ImportControl'
import { StatusRegion, type Said } from './StatusRegion'
import { isKit } from './SupportCopy'
import { closeUpdatedForRun, NoticeParts, reportNotice, updatedClosedInRun, type AfterLink } from './UpdateNotice'
import { updatedMessage, updatedSummary } from './update-messages'

// The "After the update" card (app-update T8.10, F-32; docs/app-updates.md §6.9 "The \"After the update\" card", "W-32's
// lines"; §6.4 "The part", "When it shows, and how long", "Where its state is kept", "What clears it"; T8.C's deck 3.1):
// P7's notice "Updated to version" grown into one card, on Home directly below the notice slot and at the top of the
// AI Model screen. Its parts, in this order:
//   (1) "Updated to version" with "About this update" and the summary, its "What you can do" and its "Details for
//       support" (`Reference: UPD-UPDATED` alone), under `UPD-UPDATED`'s frozen rule: while `drive.updated` stands, so
//       only in the run that newly confirmed, until an x reports `closed` (here or in Settings → Updates); on Home not
//       while the slot above shows a failure, an outcome or `UPD-APP-DAMAGED`;
//   (2) the engine part (T8.5a; §6.5 "Where it shows; one card, one primary", "The card's part (2): before, during,
//       after"), while the engine offer stands (`EngineOffer.tsx`): no heading of its own, `updates.engine.text` and
//       `.how`, after a cut-off install `.interrupted`, then the two buttons; while its job runs `.installing` above the
//       progress line in their place (said once it has stood PASSING_STATE_MS); a failure's message above the buttons
//       again, said at once; a success's done line said at once, and the part leaves with the offer. On the AI Model
//       screen the screen's engine notice is not drawn while this part shows (`onEngineOfferShown`);
//   (3) the new models, each `{name} ({size})` sorted by name in the UI language, then how to get them, then the
//       download gate's line when downloads are blocked;
//   (4) "Changes to your models": the models to download again (then the hint once), the withdrawn ones, the shadowed
//       definitions, each group sorted by what it shows.
// Parts (2) to (4) come from `models:afterUpdate` (read at mount and again at each `models:afterUpdateChanged`) and show
// while this computer has not dismissed the card for the running version. The x closes the whole card: part (1)'s
// `closed`, and the dismissal stored only when the facts were read (O-1). On Home, "Go to AI Model" when (2) to (4)
// show: Browse models when (3) shows. One notice frame (no live role of its own), the card's own region says the parts
// that come after it stands.

/** This computer's dismissal (§6.4 "Where its state is kept"): `JSON.stringify({ version })` of the running version. */
const AFTER_UPDATE_DISMISSED_KEY = 'hilbertraum.updates.afterUpdateDismissed'

/** The window's one clear of a stored dismissal (§6.4 "What clears it"): done at its first read of `drive.updated`. */
let dismissalClearDone = false
/** A dismissal whose write failed hides the card for this window only (§6.4). */
let hiddenInWindow = false

/** The version a stored dismissal names, or null: none, or a value that does not read as a plain object whose
 *  `version` is a string (§6.4: such a value counts as no dismissal). */
function storedDismissal(): string | null {
  try {
    const raw = window.localStorage.getItem(AFTER_UPDATE_DISMISSED_KEY)
    if (raw === null) return null
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const version = (value as { version?: unknown }).version
    return typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

export interface AfterUpdateCardProps {
  /** Home (below the notice slot, with "Go to AI Model") or the AI Model screen (at its top). */
  readonly place: 'home' | 'models'
  /** Home's `updates:status` answer (its import place reads it); the AI Model screen's card reads its own. */
  readonly status?: UpdatesStatus | null
  /** Home: the slot above, which tells whether it shows a failure, an outcome or `UPD-APP-DAMAGED` (then part (1)
   *  waits); read while this card renders, after the slot rendered in the same pass. */
  readonly slot?: AfterLink
  /** Home's navigation, for "Go to AI Model". */
  readonly onNavigate?: (target: string) => void
  /** The AI Model screen: whether part (2) shows, once the card knows (its facts read, and the offer when they stand),
   *  so the screen's engine notice is never drawn beside it (§6.5 "Never both on one screen"). */
  readonly onEngineOfferShown?: (shown: boolean) => void
}

export function AfterUpdateCard({ place, status: given, slot, onNavigate, onEngineOfferShown }: AfterUpdateCardProps): JSX.Element | null {
  const i18n = useT()
  const { t, tCount, lang } = i18n
  const readsOwnStatus = place === 'models'
  const [ownStatus, setOwnStatus] = useState<UpdatesStatus | null>(null)
  const status = readsOwnStatus ? ownStatus : (given ?? null)
  // undefined until the first answer; null: no facts of the running version.
  const [facts, setFacts] = useState<AfterUpdateInfo | null | undefined>(undefined)
  const [policy, setPolicy] = useState<PolicyStatus | null | undefined>(undefined)
  // Bumped when a dismissal is written or cleared, so the stored value is read again.
  const [, setWrites] = useState(0)
  const [said, setSaid] = useState<Said | null>(null)
  const [standing, setStanding] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const live = useRef(true)
  // Set by the read an event asked for: the render after its answer says the parts it brought.
  const fromEvent = useRef(false)
  const partsBefore = useRef<readonly string[]>([])
  const turned = useRef(false)
  const policyAsked = useRef(false)

  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  // The AI Model screen's status read, once per mount (Home hands in its own).
  useEffect(() => {
    if (!readsOwnStatus) return
    void Promise.resolve()
      .then(() => window.api.updatesStatus())
      .then(
        (answer) => {
          if (live.current) setOwnStatus(answer)
        },
        () => undefined // a read that failed: no part (1)
      )
  }, [readsOwnStatus])

  // The facts at mount, and again at each `models:afterUpdateChanged` (§6.9: "the card reads the channel again").
  useEffect(() => {
    const read = (event: boolean): void => {
      void Promise.resolve()
        .then(() => window.api.afterUpdate())
        .then(
          (answer) => {
            if (!live.current) return
            fromEvent.current = event
            setFacts(answer ?? null)
          },
          () => {
            if (live.current) setFacts((before) => before ?? null) // a read that failed keeps what stands
          }
        )
    }
    read(false)
    const off = window.api.onAfterUpdateChanged(() => read(true))
    return () => off()
  }, [])

  const drive = status?.drive.kind === 'prepared' ? status.drive : null
  const updated = drive?.updated ?? null

  // §6.4 "What clears it": once per window, at the first read of a `drive.updated` (the same version updated again,
  // after a "Go back"), a stored dismissal of that version is removed. Before the browser paints.
  useLayoutEffect(() => {
    if (updated === null || dismissalClearDone) return
    dismissalClearDone = true
    if (storedDismissal() !== updated.version) return
    try {
      window.localStorage.removeItem(AFTER_UPDATE_DISMISSED_KEY)
    } catch {
      /* a store that cannot be written keeps its value */
    }
    setWrites((n) => n + 1)
  }, [updated])

  const part1 = updated !== null && !updatedClosedInRun(updated.version) && slot?.hidesUpdated !== true
  // The facts parts (2) to (4) show from: read, of the running version, and not dismissed on this computer.
  const kept = facts != null && storedDismissal() !== facts.version ? facts : null
  const ofKind = (kind: AfterUpdateChange['kind']): AfterUpdateChange[] =>
    inNameOrder((kept?.changes ?? []).filter((c) => c.kind === kind), lang)
  const newModels = inNameOrder(kept?.newModels ?? [], lang)
  const repointed = ofKind('repointed')
  const withdrawn = ofKind('withdrawn')
  const shadowed = ofKind('shadowed')
  // Part (2), the engine offer (T8.5a): read only while the facts stand, as parts (3) and (4) are.
  const part2ShownRef = useRef(false)
  const installingWait = useRef<ReturnType<typeof setTimeout> | null>(null)
  const jobEnded = (job: EngineDownloadJob): void => {
    if (installingWait.current !== null) {
      clearTimeout(installingWait.current)
      installingWait.current = null
    }
    if (!part2ShownRef.current) return
    // A result is said at once (§11.26): the done line by parts (T8.5b: the file way's `ignored` under it), or the
    // failure's lines as the part shows them; a cancel says nothing.
    const lines = job.status === 'done' ? engineJobDoneLines(job, t, lang) : engineJobEndLines(job, t, lang)
    if (lines.length > 0) setSaid({ lines })
  }
  const offer = useEngineOffer(kept !== null, jobEnded)
  const part2 = kept !== null && (offer.stands || offer.live)
  const part3 = newModels.length > 0
  const part4 = repointed.length + withdrawn.length + shadowed.length > 0
  const shows = !hiddenInWindow && (part1 || part2 || part3 || part4)
  const part1Shown = shows && part1
  const part2Shown = shows && part2
  const part3Shown = shows && part3
  const part4Shown = shows && part4
  part2ShownRef.current = part2Shown
  if (shows && !standing) setStanding(true)

  // A job of the offer that starts while the card stands: `updates.engine.installing` is said once it has stood
  // PASSING_STATE_MS (W-1), never when the job ends first. A job already running at mount is the page itself.
  const seenJob = useRef<string | null | undefined>(undefined)
  const liveJobId = offer.live && offer.job !== null ? offer.job.jobId : null
  useEffect(() => {
    if (seenJob.current === undefined) {
      seenJob.current = liveJobId
      return
    }
    if (liveJobId === null || liveJobId === seenJob.current) return
    seenJob.current = liveJobId
    if (!part2ShownRef.current) return
    const installing = t(engineLineKey('updates.engine.installing', offer.job?.families))
    installingWait.current = setTimeout(() => {
      installingWait.current = null
      setSaid({ lines: [installing] })
    }, PASSING_STATE_MS)
  }, [liveJobId])
  useEffect(
    () => () => {
      if (installingWait.current !== null) clearTimeout(installingWait.current)
    },
    []
  )
  // A start refused before a job existed is a result: said at once (T8.5b: the file way's refusal by its word).
  useEffect(() => {
    if (offer.error !== null && part2ShownRef.current) setSaid({ lines: [offer.error] })
  }, [offer.error])
  useEffect(() => {
    if (offer.refusal !== null && part2ShownRef.current) {
      setSaid({ lines: [engineFileRefusalLine(offer.refusal.word, offer.refusal.families, t)] })
    }
  }, [offer.refusal])

  // The AI Model screen draws its engine notice only once the card says part (2) is not here (§6.5 "Never both").
  const offerKnown = facts !== undefined && (kept === null || offer.settled)
  useLayoutEffect(() => {
    if (offerKnown) onEngineOfferShown?.(part2Shown)
  }, [offerKnown, part2Shown])

  // Part (2)'s download button and part (3)'s gate line read the drive's policy, once per mount, when one first shows.
  useEffect(() => {
    if (!(part2Shown || part3Shown) || policyAsked.current) return
    policyAsked.current = true
    void Promise.resolve()
      .then(() => window.api.getPolicy())
      .then(
        (answer) => {
          if (live.current) setPolicy(answer)
        },
        () => {
          if (live.current) setPolicy(null)
        }
      )
  }, [part2Shown, part3Shown])

  // `shown` for UPD-UPDATED once per mount, after the commit that put part (1) into the page (§5.7).
  const reportedShown = useRef(false)
  useEffect(() => {
    if (!part1Shown || reportedShown.current) return
    reportedShown.current = true
    reportNotice('shown', 'UPD-UPDATED')
  }, [part1Shown])

  // §6.9: "What you can do" is `helpWithNews` when the card names something to download or install: part (2), part (3)
  // or a `repointed` line of part (4).
  const message = updated !== null ? updatedMessage(updated, i18n, part2Shown || part3Shown || repointed.length > 0) : null
  const summary = updated !== null ? updatedSummary(updated, lang) : null
  const newModelsTitle = tCount('updates.after.newModels.title', newModels.length, { count: newModels.length })
  // Each part by its first line (part (2) has no heading of its own: its first sentence).
  const titles: Array<readonly [string, boolean]> = [
    [message?.text ?? '', part1Shown],
    [t('updates.engine.text'), part2Shown],
    [newModelsTitle, part3Shown],
    [t('updates.after.models.title'), part4Shown]
  ]
  const shownTitles = titles.filter(([, on]) => on).map(([title]) => title)

  useLayoutEffect(() => {
    const before = partsBefore.current
    partsBefore.current = shownTitles
    if (turned.current) {
      // After the x the card has gone: its place keeps the focus, as the notice slot's does (§3.7).
      turned.current = false
      wrapperRef.current?.focus()
    }
    if (!fromEvent.current) return
    fromEvent.current = false
    const fresh = shownTitles.filter((title) => !before.includes(title))
    if (fresh.length > 0) setSaid({ lines: fresh })
  })

  const dismiss = (): void => {
    if (part1Shown && updated !== null) closeUpdatedForRun(updated.version)
    if (facts != null) {
      try {
        window.localStorage.setItem(AFTER_UPDATE_DISMISSED_KEY, JSON.stringify({ version: facts.version }))
      } catch {
        hiddenInWindow = true
      }
    }
    turned.current = true
    setWrites((n) => n + 1)
  }

  const gateLine = part3Shown && policy !== undefined ? computeDownloadGate(policy, t).blockedReason : null
  // Part (2)'s download button: disabled with no line until the policy is read.
  const engineGate = policy !== undefined ? computeDownloadGate(policy, t) : { downloadsEnabled: false, blockedReason: null }
  const go = (): void => onNavigate?.(part3Shown ? 'models:browse' : 'models')

  if (!shows && !standing) return null
  return (
    <div ref={wrapperRef} className="after-update-card" tabIndex={-1}>
      <StatusRegion said={said} />
      {shows && (
        <Banner tone={part1Shown ? 'success' : 'info'} t={t} role={null} onDismiss={dismiss}>
          {part1Shown && message !== null && (
            <>
              <p>{message.text}</p>
              {summary !== null && (
                <>
                  <h2 className="staged-summary-title">{t('updates.staged.summaryTitle')}</h2>
                  <p>{summary}</p>
                </>
              )}
              <NoticeParts message={message} helpOpen={false} kit={isKit(status)} />
            </>
          )}
          {/* Part (2), the engine part (T8.5a): it opens with its first sentence, no heading of its own. */}
          {part2Shown && (
            <section className="after-update-part">
              <p>{t('updates.engine.text')}</p>
              <p>{t('updates.engine.how')}</p>
              {/* §6.5 "A cut-off install": above the two buttons, until an engine job starts. */}
              {offer.interrupted && !offer.live && <p>{t('updates.engine.interrupted')}</p>}
              <EngineOfferControls offer={offer} gate={engineGate} installingLine />
            </section>
          )}
          {part3Shown && (
            <section className="after-update-part">
              <h2>{newModelsTitle}</h2>
              <ul>
                {newModels.map((m) => (
                  <li key={m.id}>{t('updates.after.newModels.item', { name: m.name, size: fmtDiskGb(m.sizeBytes, lang) })}</li>
                ))}
              </ul>
              <p>{t('updates.after.newModels.how')}</p>
              <p>{t('updates.after.newModels.needsInternet')}</p>
              {gateLine !== null && <p>{gateLine}</p>}
            </section>
          )}
          {part4Shown && (
            <section className="after-update-part">
              <h2>{t('updates.after.models.title')}</h2>
              {repointed.length > 0 && (
                <>
                  <ul>
                    {repointed.map((c) => (
                      <li key={c.id}>
                        {c.sizeBytes !== null && c.sizeBytes > 0
                          ? t('updates.after.models.redownload', { name: c.name, size: fmtDiskSize(c.sizeBytes, lang) })
                          : t('updates.after.models.redownloadNoSize', { name: c.name })}
                      </li>
                    ))}
                  </ul>
                  <p>{t('updates.after.models.redownloadHint')}</p>
                </>
              )}
              {withdrawn.length > 0 && (
                <ul>
                  {withdrawn.map((c) => (
                    <li key={c.id}>{t('updates.after.models.withdrawn', { name: c.name })}</li>
                  ))}
                </ul>
              )}
              {shadowed.length > 0 && (
                <ul>
                  {shadowed.map((c) => (
                    <li key={c.id}>{t('updates.after.models.shadowed', { id: c.id })}</li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {place === 'home' && onNavigate !== undefined && (part2Shown || part3Shown || part4Shown) && (
            <div className="actions">
              <Button onClick={go}>{t('app.noticeGoToModels')}</Button>
            </div>
          )}
        </Banner>
      )}
    </div>
  )
}
