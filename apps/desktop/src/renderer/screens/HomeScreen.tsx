import { useEffect, useState } from 'react'
import { Badge, Banner, Button, Icon, type IconName } from '../components'
import { RUNTIME_POLL_MS } from '../lib/polling'
import { localizeServerCopy } from '../lib/displayMap'
import { useEngineProblems } from '../lib/useEngineProblems'
import { useT } from '../i18n'
import type {
  AppStatus,
  DocumentInfo,
  KnowledgePack,
  MovedDriveNotice,
  PreflightResult,
  RuntimeStatus
} from '@shared/types'
import { AfterUpdateCard } from './updates/AfterUpdateCard'
import { useUpdateImport } from './updates/ImportControl'
import { UpdateNoticeSlot, type AfterLink } from './updates/UpdateNotice'

interface Props {
  onNavigate: (screen: string) => void
  /** `UPD-FALLBACK`'s "Try again" (app-update T7.9 part C, rulings Q13): App opens Settings → Updates by the navigation
   *  target `updates` and hands that tab one request to start the import. */
  onTryImport?: () => void
}

// Home as a readiness hub (guidelines §2): answers "is everything ready?"
// at a glance — workspace state, model running?, document count — with ONE primary
// action ("Start chatting") and quiet preflight warnings. Reuses existing IPC only
// (getAppStatus / getRuntimeStatus / listDocuments / runPreflight).

/**
 * PF-7a (full-audit 2026-07-10): the runtime fields this screen actually consumes — an
 * unchanged poll keeps the PREVIOUS state object so React bails out of the re-render
 * instead of re-rendering the whole screen every 2.5 s on a fresh-but-identical object.
 */
function sameRuntime(a: RuntimeStatus | null, b: RuntimeStatus | null): boolean {
  // `backend` too (#530): the model row tells the demo runtime apart from a real one.
  return a != null && b != null && a.running === b.running && a.modelId === b.modelId && a.backend === b.backend
}

export function HomeScreen({ onNavigate, onTryImport }: Props): JSX.Element {
  const { t, tCount, lang } = useT()
  const [status, setStatus] = useState<AppStatus | null>(null)
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null)
  const [docs, setDocs] = useState<DocumentInfo[] | null>(null)
  // §11.16: the knowledge packs for the fourth readiness row. Null = not known (still loading,
  // or a failed read) — the row simply does not render.
  const [packs, setPacks] = useState<KnowledgePack[] | null>(null)
  const [preflight, setPreflight] = useState<PreflightResult | null>(null)
  /** §5 item 22 (a): what the moved-drive check did this session, or null when nothing to say. */
  const [moved, setMoved] = useState<MovedDriveNotice | null>(null)
  // The update notice's status (app-update T6.4b): a read that fails means no notice, and Home as it was. T7.9 part C:
  // the state of Home's own hand-off calls too (the offers' buttons and "Try again on this computer" in its slot, record
  // §5.7 "Where the offers show"). Home reads at its mount; then every 250 ms (UPDATE_STATUS_POLL_MS) while the status it
  // last read shows the drive check, a run or a hand-off, and while its own call goes; a read that fails ends the
  // repeated reads and keeps what Home shows (blast-radius D35, as fix round 1 U-3 rules it). So a code 29 the check
  // finds after Home opened shows here, where the user is (T6.9b F1b, lens 1 m-5; record §3.5 "The sweep's notice,
  // once"), and an offer a run or a hand-off holds comes free when it ends, whoever started it. It never takes an
  // answer kept for an import place (`notice`), and adds no read for `updated` (Q11).
  const updates = useUpdateImport(true, 'notice')
  const updatesStatus = updates.status
  // T8.10: the slot's word to the card below it, whether it shows a failure, an outcome or UPD-APP-DAMAGED, so the
  // card's part (1) waits (record §6.9); `slotTurned` only renders Home again when the slot turned on its own.
  const [, slotTurned] = useState(false)
  const [afterLink] = useState<AfterLink>(() => ({ hidesUpdated: false, turned: slotTurned }))
  // #530: the chat engine is on the drive but the OS refused to start it — the top unmet
  // prerequisite, above the model itself (live: the startup check may land after this mounts).
  const chatEngineProblem = useEngineProblems()?.find((p) => p.family === 'llama_cpp') ?? null

  useEffect(() => {
    let active = true
    window.api
      ?.getAppStatus()
      .then((s) => active && setStatus(s))
      .catch(() => active && setStatus(null))
    window.api
      ?.listDocuments()
      .then((d) => active && setDocs(d ?? []))
      .catch(() => active && setDocs([]))
    // §11.16: best-effort like the reads above — "could not ask" reads the same as "nothing to
    // say": no row.
    window.api
      ?.listKnowledgePacks()
      .then((p) => active && setPacks(p))
      .catch(() => active && setPacks(null))
    // Friendly, non-blocking launch preflight (drive writable / space / speed).
    window.api
      ?.runPreflight()
      .then((p) => active && setPreflight(p))
      .catch(() => active && setPreflight(null))
    return () => {
      active = false
    }
  }, [])

  // The moved-drive notice (§5 item 22 (a), owner decision 2026-09-08). One-shot on mount like
  // the reads above — and then re-read on `performance:changed`, the SAME push the Performance
  // screen listens to, because the state this reports genuinely changes under an open Home: the
  // background measurement it announces finishes (or is skipped), and the check the notice points
  // at clears it. A read failure leaves the notice absent, never a half-message.
  useEffect(() => {
    let active = true
    // The honest reading of "I could not ask" is the same as that of "nothing to report": no notice.
    const read = (): void => {
      window.api
        ?.getMovedDriveNotice()
        .then((n) => active && setMoved(n))
        .catch(() => active && setMoved(null))
    }
    read()
    const off = window.api?.onPerformanceChanged(read)
    return () => {
      active = false
      off?.()
    }
  }, [])

  // The selected model auto-starts in the background at launch — poll so the model
  // row flips to "running" without a manual refresh (same cadence as ChatScreen).
  // PF-7a (full-audit 2026-07-10): the poll used to run forever and set a fresh object per
  // tick. Now (1) an unchanged tick keeps the previous object (`sameRuntime`) so nothing
  // re-renders, and (2) once the model is running the interval stops — the ChatScreen
  // pattern (it polls only while NOT running) — with a window-focus re-check so a model
  // stopped/crashed while the user was away still flips the row.
  const running = runtime?.running === true
  useEffect(() => {
    let active = true
    const check = (): void => {
      window.api
        ?.getRuntimeStatus()
        .then((r) => active && setRuntime((prev) => (sameRuntime(prev, r) ? prev : r)))
        .catch(() => active && setRuntime(null))
    }
    check()
    const onFocus = (): void => check()
    window.addEventListener('focus', onFocus)
    const timer = running ? null : setInterval(check, RUNTIME_POLL_MS)
    return () => {
      active = false
      window.removeEventListener('focus', onFocus)
      if (timer) clearInterval(timer)
    }
  }, [running])

  const preflightNotes = preflight
    ? [...preflight.problems, ...(preflight.slowDriveWarning ? [preflight.slowDriveWarning] : [])]
    : []

  // §5 item 22 (a). The three states say three DIFFERENT things, and the difference between the
  // first two is the point of the notice: a restore re-measured NOTHING (the figures are dated),
  // while a new computer has a measurement already under way. Only the two that need one get the
  // action — offering "Check this computer" while a check is running would ask for a second.
  // The action NAVIGATES to Performance, where the check lives: every Home button navigates
  // ("Choose a model" opens AI Model rather than choosing one), and since item 22 (b) Performance
  // is the one place the check is started from.
  const movedNote = ((): { text: string; action: boolean } | null => {
    if (!moved) return null
    if (moved.kind === 'restored') {
      const d = new Date(moved.ranAt)
      return {
        text: Number.isNaN(d.getTime())
          ? t('home.moved.restoredUndated')
          : t('home.moved.restored', { when: d.toLocaleDateString(lang) }),
        action: true
      }
    }
    return moved.kind === 'measuring'
      ? { text: t('home.moved.measuring'), action: false }
      : { text: t('home.moved.owed'), action: true }
  })()

  const modelRunning = running
  const indexedCount = docs?.filter((d) => d.status === 'indexed').length ?? null
  // W-70 (owner 2026-11-25: reuse "Choose a model"): an active model this version cannot list is never started (the
  // unlock's notice says why), so it reads as no model selected: "Getting ready…" / "Starting" would wait for ever.
  const selectedModelId = status?.activeModelUnavailable === true ? null : (status?.activeModelId ?? null)

  // The hero CTA is adaptive (D-UI3): it leads with the action that unblocks the user.
  // `needsModel` is the SAME signal the model row's warning badge renders from (no model
  // running AND none selected) — so the loud primary becomes "Choose a model" instead of
  // a "Start chatting" that dead-ends at the no-model empty state. Guarded on a loaded
  // status so we don't flash "Choose a model" before we know there isn't one.
  const needsModel = status != null && !modelRunning && !selectedModelId
  // #530: the engine can't run here, so whatever "runs" is the demo runtime — the loud primary
  // leads to the AI Model screen, where the engine banner says what to install (D-UI3: the action
  // that unblocks the user leads; chatting stays a secondary, never hard-disabled).
  // A real runtime answering (a Windows Kit's `cpu/` build beside a damaged main folder) means chat
  // works — the "replies are simulated" row would be false then; the AI Model banner still names
  // the problem for the other features.
  const realRuntime = running && runtime?.backend != null && runtime.backend !== 'mock'
  const needsEngine = chatEngineProblem != null && !realRuntime
  // #530: a running DEMO runtime is not "ready" — the row says demo mode, the headline does not
  // claim more than that. (Rendered only from a real status read, never assumed.)
  const demoRunning = modelRunning && runtime?.backend === 'mock'

  const headline = needsEngine
    ? t('home.headline.almost')
    : modelRunning
      ? demoRunning
        ? t('home.headline.almost')
        : t('home.headline.ready')
      : selectedModelId
        ? t('home.headline.starting')
        : t('home.headline.almost')

  // ---- Readiness rows ----------------------------------------------------------

  const workspaceRow: ReadinessRowProps = {
    icon: 'lock',
    label: t('home.workspace.label'),
    value:
      status == null
        ? t('home.checking')
        : status.workspaceMode === 'encrypted'
          ? t('home.workspace.encrypted')
          : t('home.workspace.plaintext'),
    badge:
      status == null ? null : status.workspaceMode === 'encrypted' ? (
        <Badge tone="success" icon="✓">
          {t('home.workspace.badgeProtected')}
        </Badge>
      ) : (
        <Badge tone="neutral" icon="○">
          {t('home.workspace.badgeDeveloper')}
        </Badge>
      )
  }

  const modelRow: ReadinessRowProps = needsEngine
    ? {
        icon: 'brain',
        label: t('home.model.label'),
        value: t('home.model.engineCannotRun'),
        badge: (
          <Badge tone="warning" icon="⚠">
            {t('home.model.badgeEngine')}
          </Badge>
        ),
        action: (
          <Button size="sm" onClick={() => onNavigate('models')}>
            {t('home.model.open')}
          </Button>
        )
      }
    : demoRunning
      ? {
          icon: 'brain',
          label: t('home.model.label'),
          value: t('home.model.demo', { model: runtime?.modelId ?? t('home.model.fallbackName') }),
          badge: (
            <Badge tone="neutral" icon="○">
              {t('home.model.badgeDemo')}
            </Badge>
          ),
          action: (
            <Button size="sm" onClick={() => onNavigate('models')}>
              {t('home.model.open')}
            </Button>
          )
        }
      : modelRunning
    ? {
        icon: 'brain',
        label: t('home.model.label'),
        value: t('home.model.running', {
          model: runtime?.modelId ?? t('home.model.fallbackName')
        }),
        badge: (
          <Badge tone="success" icon="▶">
            {t('home.model.badgeRunning')}
          </Badge>
        )
      }
    : selectedModelId
      ? {
          icon: 'brain',
          label: t('home.model.label'),
          value: t('home.model.selected', { model: selectedModelId }),
          badge: (
            <Badge tone="neutral" icon="○">
              {t('home.model.badgeStarting')}
            </Badge>
          ),
          action: (
            <Button size="sm" onClick={() => onNavigate('models')}>
              {t('home.model.open')}
            </Button>
          )
        }
      : {
          icon: 'brain',
          label: t('home.model.label'),
          value: t('home.model.none'),
          badge: (
            <Badge tone="warning" icon="⚠">
              {t('home.model.badgeNeedsModel')}
            </Badge>
          ),
          action: (
            <Button size="sm" onClick={() => onNavigate('models')}>
              {t('home.model.choose')}
            </Button>
          )
        }

  const docsRow: ReadinessRowProps = {
    icon: 'file',
    label: t('home.docs.label'),
    value:
      indexedCount == null
        ? t('home.checking')
        : indexedCount === 0
          ? t('home.docs.none')
          : tCount('home.docsReady', indexedCount),
    badge:
      indexedCount == null ? null : indexedCount > 0 ? (
        <Badge tone="success" icon="✓">
          {t('home.docs.badgeReady')}
        </Badge>
      ) : (
        <Badge tone="neutral" icon="○">
          {t('home.docs.badgeNone')}
        </Badge>
      ),
    action:
      indexedCount === 0 ? (
        <Button size="sm" onClick={() => onNavigate('documents')}>
          {t('home.docs.add')}
        </Button>
      ) : undefined
  }

  // §11.16: the knowledge packs as a fourth readiness row — the offline Wikipedia is a source
  // like the documents, so Home says whether one is ready and offers the way in when none is.
  // Three states: no pack registered (add), packs registered but none usable (open the panel),
  // at least one ready. Hidden entirely while the packs are unknown. "Ready" is the panel's
  // "Ask this pack" eligibility as far as a list row can know it — present, enabled, and not a
  // confirmed no-full-text-index archive (a collision loser is a `packs:status` fact Home does
  // not fetch) — so Home never counts a pack the panel itself refuses to ask. The none-ready
  // copy says "ready", not "enabled": an enabled pack whose file is missing lands here too.
  const packsRow: ReadinessRowProps | null = (() => {
    if (packs == null) return null
    const ready = packs.filter((p) => p.available && p.enabled && p.searchable !== 'no').length
    if (packs.length === 0) {
      return {
        icon: 'book',
        label: t('home.packs.label'),
        value: t('home.packs.none'),
        badge: (
          <Badge tone="neutral" icon="○">
            {t('home.docs.badgeNone')}
          </Badge>
        ),
        action: (
          <Button size="sm" onClick={() => onNavigate('documents:packs')}>
            {t('home.packs.add')}
          </Button>
        )
      }
    }
    if (ready === 0) {
      return {
        icon: 'book',
        label: t('home.packs.label'),
        value: t('home.packs.noneReady'),
        badge: (
          <Badge tone="neutral" icon="○">
            {t('home.packs.badgeNoneReady')}
          </Badge>
        ),
        action: (
          <Button size="sm" onClick={() => onNavigate('documents:packs')}>
            {t('home.packs.open')}
          </Button>
        )
      }
    }
    return {
      icon: 'book',
      label: t('home.packs.label'),
      value: tCount('home.packsReady', ready),
      badge: (
        <Badge tone="success" icon="✓">
          {t('home.docs.badgeReady')}
        </Badge>
      )
    }
  })()

  return (
    <div className="screen">
      <h1>{headline}</h1>
      <p className="lead">{t('home.lead')}</p>

      {preflightNotes.length > 0 && (
        <Banner tone="warning">
          {/* Preflight problems arrive already localized (tMain); the slow-drive note
              is canonical English shared with persisted benchmark warnings, so it is
              display-mapped here (D-L4 — identity for localized/unknown strings). */}
          {preflightNotes.map((note, i) => (
            <p key={i}>{localizeServerCopy(t, note)}</p>
          ))}
          {/* The "docs" folder name is a literal embedded in the localized sentence via a
              {folder} placeholder (audit L9) — splitting on it lets us bold the name without
              hardcoding English word order around a raw <strong>docs</strong>. With the data on the
              computer there is no such folder, so that form of the text has no placeholder (#1146). */}
          <p>
            {(() => {
              const [before, after] = t('home.preflight.continue').split('{folder}')
              return after === undefined ? (
                before
              ) : (
                <>
                  {before}
                  <strong>docs</strong>
                  {after}
                </>
              )
            })()}
          </p>
        </Banner>
      )}

      {/* The moved-drive notice (§5 item 22 (a)). Informational, not a warning: nothing is
          wrong — the drive simply changed computers, and the user is told which of the two
          things the silent check did. `runPreflight`'s banner above is the precedent for a
          friendly, non-blocking note on Home. */}
      {movedNote && (
        <Banner
          tone="info"
          action={
            movedNote.action ? (
              <Button size="sm" onClick={() => onNavigate('performance')}>
                {t('perf.check')}
              </Button>
            ) : undefined
          }
        >
          <p>{movedNote.text}</p>
        </Banner>
      )}

      {/* One update notice at a time (app-update T6.4b; copy deck §3.3; record §5.7): the reminders and, once per
          start, the sweep's notice; since T7.9 part C the outcomes, the offers and the older-than-drive notice, by rank.
          A status read that failed shows none. T8.10: "Updated to version" is the "After the update" card's part (1),
          directly below the slot (record §6.9), which waits while the slot shows a failure, an outcome or
          UPD-APP-DAMAGED. */}
      <UpdateNoticeSlot
        place="home"
        status={updatesStatus}
        updates={updates}
        onTryAgain={onTryImport}
        afterLink={afterLink}
      />
      <AfterUpdateCard place="home" status={updatesStatus} slot={afterLink} onNavigate={onNavigate} />

      <div className="card readiness-card">
        <ReadinessRow {...workspaceRow} />
        <ReadinessRow {...modelRow} />
        <ReadinessRow {...docsRow} />
        {packsRow && <ReadinessRow {...packsRow} />}
      </div>

      {/* One loud primary at a time (§6). When a model is needed, the unblocking action
          ("Choose a model") leads and chatting demotes to secondary (still clickable —
          the mock/demo runtime may allow it; never hard-disabled). Otherwise "Start
          chatting" leads, as before. The model row keeps its own inline "Choose a model"
          (a small Secondary), so the remediation isn't duplicated as a second loud button. */}
      <div className="actions">
        {needsEngine ? (
          <>
            <Button variant="primary" onClick={() => onNavigate('models')}>
              {t('home.model.open')}
            </Button>
            <Button onClick={() => onNavigate('chat')}>{t('home.actions.startChat')}</Button>
          </>
        ) : needsModel ? (
          <>
            <Button variant="primary" onClick={() => onNavigate('models')}>
              {t('home.model.choose')}
            </Button>
            <Button onClick={() => onNavigate('chat')}>{t('home.actions.startChat')}</Button>
            {indexedCount !== 0 && (
              <Button onClick={() => onNavigate('ask-documents')}>
                {t('home.actions.askDocs')}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="primary" onClick={() => onNavigate('chat')}>
              {t('home.actions.startChat')}
            </Button>
            {indexedCount !== 0 && (
              <Button onClick={() => onNavigate('ask-documents')}>
                {t('home.actions.askDocs')}
              </Button>
            )}
            {indexedCount !== 0 && (
              <Button onClick={() => onNavigate('documents')}>{t('home.docs.add')}</Button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

interface ReadinessRowProps {
  icon: IconName
  label: string
  value: string
  badge?: JSX.Element | null
  action?: JSX.Element
}

function ReadinessRow({ icon, label, value, badge, action }: ReadinessRowProps): JSX.Element {
  return (
    <div className="readiness-row">
      <Icon name={icon} className="readiness-icon" />
      <div className="readiness-text">
        <div className="readiness-label">{label}</div>
        <div className="readiness-value">{value}</div>
      </div>
      {badge}
      {action != null && <div className="readiness-action">{action}</div>}
    </div>
  )
}
