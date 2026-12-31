import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Badge, Banner, Button, Chip, ConfirmDialog, EmptyState, ErrorBanner, Icon, Modal, OcrInstallControl, OcrInstallDialog, Progress, SegmentedControl, Spinner, ocrInstallOutcomeText, useToast, type BadgeTone } from '../components'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import type {
  Collection,
  CoverageTier,
  DocTaskKind,
  DocumentCoverage,
  DocumentInfo,
  DocumentLifecycle,
  DocumentOcrInfo,
  DocumentPreview,
  DocumentSummary,
  IngestionStatus,
  OcrState,
  TranslationSourceLang,
  TranslationTargetLang
} from '@shared/types'
import {
  generatedStaleness,
  matchesSmartView,
  provenanceView,
  TRANSLATION_LANGUAGE_CODES,
  TRANSLATION_NATIVE_NAMES
} from '@shared/types'
import {
  acknowledgeDocTask,
  cancelActiveDocTask,
  getActiveDocTask,
  isDocTaskTerminal,
  startTask,
  subscribeDocTask,
  type ActiveDocTask
} from '../lib/doctasks'
import { friendlyIpcError, runAndSurface } from '../lib/errors'
import { initialTranslateChoice, setLastTranslateChoice } from '../lib/translateSession'
import { localizeServerCopy, unsupportedTypeExt } from '../lib/displayMap'
import { inNameOrder } from '../lib/collation'
import { useEventCallback } from '../lib/useEventCallback'
import { foldCase } from '@shared/text-fold'
import { useOcrInstall } from '../lib/useOcrInstall'
import { useT, type I18n } from '../i18n'
import { en, type MessageKey, type UiLanguage } from '@shared/i18n'
// DX-3 split (full-audit-2026-06-29 follow-up Phase 8): the per-row component, the section rail,
// the preview modal, and the pure formatters now live in sibling `./documents/*` files —
// relocation only, behavior unchanged.
import { DocRow } from './documents/DocRow'
import { SectionRail } from './documents/SectionRail'
import { PacksPanel } from './documents/PacksPanel'
import { PreviewModal } from './documents/PreviewModal'
import { isPhotoDocument } from './documents/ocrNotes'
import {
  ACTIVE_STATUSES,
  DOC_ROW_ESTIMATED_HEIGHT,
  DOC_ROW_OVERSCAN,
  formatSize,
  isRetryableFailure,
  provenanceLine
} from './documents/format'
import { ocrRemedyKind } from '../lib/ocrRemedy'
import {
  RAIL_COLLAPSED_KEY,
  type DocSection,
  type DocumentsMode,
  type RailCounts
} from './documents/types'

// F-31 (audit 2026-07-16): during a bulk import (or a re-index-all) files settle on almost every 400 ms
// poll tick, and the completion-triggered `refresh()` re-runs the registered PF-5 whole-library
// `listDocuments` load-all + collection re-derive up to ~2.5×/s for the import's whole lifetime — exactly
// during the sessions that grow a library toward the PF-5 threshold. This coalesces the transition-
// triggered refreshes to at most one per REFRESH_THROTTLE_MS: the LEADING edge fires so the list stays
// responsive on the first completion, further transitions inside the window are folded into ONE trailing
// refresh, and the terminal `job.done` refresh always runs immediately so the final state is never
// stale. The throttle piggybacks on the existing poll ticks (no nested timer), so it stays deterministic
// under fake timers and composes cleanly with the DR-2 refreshSeq choke point.
const REFRESH_THROTTLE_MS = 1500
/** How often the OCR verdict is re-read while a packaged build's startup probe is pending (#232). */
const OCR_PROBE_RECHECK_MS = 1500

/** A trailing-edge throttle over completion-triggered refreshes (F-31). One coalescer per live job. */
function makeRefreshCoalescer(
  refresh: () => Promise<void>
): (transitioned: boolean, done: boolean) => Promise<void> {
  let lastRefreshAt = -Infinity
  let pending = false
  return async (transitioned, done) => {
    if (transitioned) pending = true
    if (done) {
      // Terminal refresh: always immediate + authoritative (also flushes any pending coalesced state).
      pending = false
      lastRefreshAt = Date.now()
      await refresh()
      return
    }
    if (pending && Date.now() - lastRefreshAt >= REFRESH_THROTTLE_MS) {
      pending = false
      lastRefreshAt = Date.now()
      await refresh()
    }
  }
}

// Documents screen (spec §7.7). Import files or a folder via the OS picker
// (opened in the main process), watch each file move through the ingestion statuses, and
// delete / re-index documents. Import runs async in the backend; this screen polls
// getImportJob + listDocuments while a job is in flight (async-with-polling).

/**
 * Total picked audio bytes above which the import asks first: the
 * recording is copied onto the drive (encrypted on encrypted workspaces) AND fully
 * transcribed on the CPU — real space + real minutes the user should consciously accept.
 */
const LARGE_AUDIO_CONFIRM_BYTES = 50 * 1024 * 1024

// FE-6: how many preview segments to fetch per page (first page + each "Show more").
const PREVIEW_PAGE_SIZE = 50

interface Props {
  /** "Ask these documents" (spec §10.4): open Chat scoped to the selection. */
  onAskSelected?: (documentIds: string[]) => void
  /**
   * "Ask this pack" (§11.16): open Chat in documents mode answering from ONE knowledge pack
   * alone (the pack ticked, the document corpus off). Absent ⇒ the packs panel hides the action.
   */
  onAskPack?: (packId: string) => void
  /** Deep links out of this screen (TG-3: the translate model-missing state → 'models:translation'). */
  onNavigate?: (target: string) => void
  /**
   * Which mode to open in (§11.16): the user's own files (default) or the knowledge-pack panel —
   * App resolves `'documents:packs'` deep links (Home's "Add packs", the chat picker's
   * "Add packs…") to `'packs'`. The header's segmented switch moves between them afterwards.
   */
  initialMode?: DocumentsMode
  /**
   * #573: set only when the user came here from a chat's "Go to Documents" (a failed attachment
   * to make searchable) — renders "‹ Back to chat", which reopens that conversation. App's
   * one-shot slot: any other way here leaves it unset.
   */
  onBackToConversation?: () => void
}

// DOC-7 (#150): the row-translate modal's remembered language pair now lives in the SHARED
// session store (initialTranslateChoice / setLastTranslateChoice) — this module kept its own
// disconnected copy while the Translate screen + file path shared the store, each comment citing
// the other as precedent. One memory: translating a document here seeds the Translate screen and
// vice versa.

/**
 * Whether a document belongs in the current (non-project) section (plan §12.1). Pure (off the
 * already-listed fields) so the `visibleDocs` useMemo can call it without a per-render closure;
 * the Phase-E smart views route through the shared `matchesSmartView` predicate to keep the rail
 * in lockstep with the `docs:list` filter. 'all'/'recent'/'project' are handled by the caller.
 */
function inSection(d: DocumentInfo, section: DocSection): boolean {
  const lifecycle = d.lifecycle ?? 'permanent'
  switch (section.kind) {
    case 'temporary':
      return lifecycle === 'temporary' || (d.collections ?? []).some((c) => c.type === 'temporary')
    case 'library':
      return (d.collections ?? []).some((c) => c.type === 'library')
    case 'generated':
    case 'archived':
    case 'unfiled':
      return matchesSmartView(d, section.kind)
    case 'attention':
      // §11.16: the one diagnostic view — failed imports + stale embeddings, the two states
      // the toolbar's "Retry all" / "Re-index all" actually fix.
      return matchesSmartView(d, 'failed') || matchesSmartView(d, 'needsReindex')
    default:
      return true
  }
}

/** Whether a document needs the user's attention (the rail's "Needs attention" count, §11.16). */
function needsAttention(d: DocumentInfo): boolean {
  return matchesSmartView(d, 'failed') || matchesSmartView(d, 'needsReindex')
}

export function DocumentsScreen({
  onAskSelected,
  onAskPack,
  onNavigate,
  initialMode,
  onBackToConversation
}: Props = {}): JSX.Element {
  const { t, tCount, lang } = useT()
  const showToast = useToast()
  const [docs, setDocs] = useState<DocumentInfo[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<DocumentPreview | null>(null)
  // DR-4: the id of the row whose preview is currently opening — NOT a screen-global boolean. A
  // per-row `previewLoadingId === d.id` (below) means only the clicked row reads "Opening…" /
  // disables, and — crucially for the memo — the OTHER rows receive a stable `false`, so opening a
  // preview no longer busts every visible DocRow's `React.memo` (a shared boolean flipped them all).
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null)
  // Destructive delete goes through a ConfirmDialog (guidelines §6), not browser confirm.
  const [confirmDelete, setConfirmDelete] = useState<DocumentInfo | null>(null)
  // #90: the export-original target — the encryption-boundary warning ConfirmDialog opens
  // BEFORE the native save dialog (the review-export §24.3 posture); null = closed.
  const [confirmExportOriginal, setConfirmExportOriginal] = useState<DocumentInfo | null>(null)
  // Large-audio import confirmation: pending paths + their preflight.
  const [confirmAudio, setConfirmAudio] = useState<{
    paths: string[]
    /** D1 picker capability token to carry through the confirm dialog into the actual import. */
    token: string
    audioFileCount: number
    audioBytes: number
  } | null>(null)
  // #274: whether the "folder too large to scan completely" notice already showed for the import
  // in flight (the preflight walk and the import's own walk are cut the same way — one notice).
  const walkCutNoticedRef = useRef(false)
  // "Translate" language choice: the row button opens this small modal. The source+target
  // pair starts from the session's last choice (else a UI-language-aware default) — TG-3
  // widened the closed de/en pair to the curated 10-language set.
  const [translateDoc, setTranslateDoc] = useState<DocumentInfo | null>(null)
  const [translateChoice, setTranslateChoice] = useState(() => initialTranslateChoice(lang))
  // Translation availability (availability-driven, no settings key): the TranslateGemma
  // sidecar resolves at app startup, so this gates "Translate" the way `ocrAvailable`
  // gates OCR — read once with it below.
  const [translationAvailable, setTranslationAvailable] = useState(false)
  // OCR availability (availability-driven, no settings key): gates "Make searchable
  // (OCR)" and the photo-import mention. Read on mount, re-read while a packaged build's startup
  // probe is still 'probing' (#232), on window focus, and when an in-app OCR install finishes —
  // the install activates the engine mid-session (#410), so the offer can appear without a
  // restart or a navigation.
  const [ocrAvailable, setOcrAvailable] = useState(false)
  // Why it is off (#232): 'missing' (no files) vs 'unavailable' (files present, recognizer cannot
  // run in this build → the banner below + a scan-row copy that does not claim the files are missing).
  const [ocrState, setOcrState] = useState<OcrState>('missing')
  // "Ask these documents" selection (indexed documents only).
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  // Document-organization (plan §12): the section rail selection + the collections list.
  const [collections, setCollections] = useState<Collection[]>([])
  const [section, setSection] = useState<DocSection>({ kind: 'all' })
  // §11.16: the screen's mode — the user's own files, or the knowledge-pack panel. Session
  // state only (a deep link seeds it; the header switch moves it); never persisted.
  const [mode, setMode] = useState<DocumentsMode>(initialMode ?? 'documents')
  // §11.16: the toolbar's name filter — a query-time narrowing of the visible section.
  const [filter, setFilter] = useState('')
  // Sub-nav (section rail) collapse, remembered across sessions (localStorage — a UI
  // preference, NOT user data, so it may live outside the encrypted workspace). Mirrors the
  // chat ConversationList collapse pattern (§11.6). Collapsed ⇒ the list takes the full width.
  const [railCollapsed, setRailCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(RAIL_COLLAPSED_KEY) === '1'
    } catch {
      return false
    }
  })
  // Project management dialogs.
  const [projectModal, setProjectModal] = useState<{ mode: 'create' | 'rename'; id?: string; name: string } | null>(null)
  const [deleteProject, setDeleteProject] = useState<Collection | null>(null)
  // The per-row / bulk "add to project" picker target (documentIds being filed).
  const [addToProjectFor, setAddToProjectFor] = useState<string[] | null>(null)
  // M-U6: re-index-all is multi-minute CPU work — gate it behind a ConfirmDialog and
  // show a determinate Progress bar ("Re-indexing 3 of 12…") instead of a button spinner.
  // The pending target carries WHICH set is being re-indexed (stale embeddings vs failed
  // imports) so the confirm copy and snapshot match the button that opened it; null = closed.
  const [confirmReindexAll, setConfirmReindexAll] = useState<{
    kind: 'stale' | 'failed'
    docs: DocumentInfo[]
  } | null>(null)
  const [reindexProgress, setReindexProgress] = useState<{ done: number; total: number } | null>(
    null
  )
  // Bulk delete from the selection toolbar (§11.6) — behind a ConfirmDialog like single delete.
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)
  // One controlled per-row "⋯" menu so right-click opens the same overflow (mirrors the
  // chat ConversationList pattern). Holds the open row id, or null.
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // Separate interval for the bulk re-index poll so it never clobbers the import poll above.
  const reindexPollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // Mounted flag (audit FE-4): the import poll's in-flight `getImportJob`/`refresh` can resolve
  // AFTER the interval is cleared on unmount; clearing the interval doesn't abort that tick's
  // promise, so guard every setState behind this flag.
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  // DR-2: a monotonic request counter for `refresh`. Multiple `refresh()` calls can be in flight
  // at once (a >400 ms poll tick straddling a manual Refresh, `run()`'s post-op refresh, the
  // done-task effect). Each call stamps `seq` and only the LATEST stamp is allowed to commit, so
  // an older `listDocuments` snapshot can never clobber a newer one (and stick once the poll
  // interval has cleared). This is the single choke point covering every caller.
  const refreshSeq = useRef(0)
  // The single active document task — module-level store so a running summary's
  // busy/progress state survives navigating away and back.
  const activeTask = useSyncExternalStore(subscribeDocTask, getActiveDocTask)

  const refreshCollections = useCallback(async (): Promise<void> => {
    // full-audit 2026-07-11 CODE-38: ride the SAME DR-2 seq as `refresh` (its only caller, which
    // stamps a fresh seq just before invoking this) — two overlapping refreshes each fire a
    // listCollections, and the STALE one resolving last used to clobber the newer snapshot.
    const seq = refreshSeq.current
    try {
      const next = (await window.api.listCollections?.()) ?? []
      if (!mountedRef.current || seq !== refreshSeq.current) return
      setCollections(next)
    } catch {
      // CODE-38: keep the PRIOR list — one transient failure used to `setCollections([])`, which
      // emptied the Projects rail (and re-bucketed every row) until the next successful refresh.
    }
  }, [])

  const refresh = useCallback(async (): Promise<void> => {
    const seq = ++refreshSeq.current
    const next = await window.api.listDocuments()
    if (!mountedRef.current) return // unmounted while the list was loading (FE-4)
    // DR-2: a newer refresh has been issued since this one started — drop this stale snapshot so
    // it can't clobber the authoritative one. Gated BEFORE both setDocs and the selected-prune so
    // they always act on the same (latest) list.
    if (seq !== refreshSeq.current) return
    setDocs(next)
    void refreshCollections()
    // Drop selected ids that no longer exist or are no longer indexed.
    setSelected((prev) => {
      const valid = new Set(next.filter((d) => d.status === 'indexed').map((d) => d.id))
      const kept = [...prev].filter((id) => valid.has(id))
      return kept.length === prev.size ? prev : new Set(kept)
    })
  }, [refreshCollections])

  // The OCR + translation verdicts. A packaged build's OCR verdict is 'probing' for the first
  // seconds after launch (and right after an in-app install activates the engine, #410); re-read
  // the status while it is pending so a read in that window does not pin "no OCR" (#232).
  const statusRecheckRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const readStatus = useEventCallback(async (): Promise<void> => {
    try {
      const status = await window.api.getAppStatus()
      if (!mountedRef.current) return
      const state = status.ocrState ?? (status.ocrAvailable ? 'available' : 'missing')
      setOcrAvailable(status.ocrAvailable)
      setOcrState(state)
      setTranslationAvailable(status.translationAvailable)
      if (statusRecheckRef.current) clearTimeout(statusRecheckRef.current)
      statusRecheckRef.current =
        state === 'probing' ? setTimeout(() => readStatus(), OCR_PROBE_RECHECK_MS) : null
    } catch {
      // No status (partial test bridge) → keep the safe defaults: no OCR offer, no
      // Translate (the install hint shows instead).
    }
  })

  useEffect(() => {
    refresh().catch((e) => setError(friendlyIpcError(e)))
    readStatus()
    return () => {
      if (statusRecheckRef.current) clearTimeout(statusRecheckRef.current)
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [refresh, readStatus])

  // #410: re-read on window focus (the ChatScreen dictation pattern) — OCR files can become
  // usable while the user is elsewhere (an install started on the AI Model screen).
  useEffect(() => {
    const onFocus = (): void => readStatus()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [readStatus])

  // #410: the in-app OCR files install, offered on a failed scan/photo row while the files are
  // missing. Lazy — the hook fetches its status/policy only once such a row is on screen. A
  // finished job re-reads the app status (an activated engine flips the scan rows to "Make
  // searchable"); a completed one also toasts its outcome. Read as well while the recognizer cannot
  // start: a damaged language file of the app's own is one reason, and the download replaces it (#1137).
  // Memoized on the list (PF-5: a large library re-renders on every 400 ms import tick).
  const hasOcrRemedyRow = useMemo(() => (docs ?? []).some((d) => ocrRemedyKind(d) != null), [docs])
  const needsOcrInstall = ocrState === 'missing' && hasOcrRemedyRow
  const [ocrDialogOpen, setOcrDialogOpen] = useState(false)
  const ocrInstall = useOcrInstall(needsOcrInstall || ocrState === 'unavailable', (job) => {
    readStatus()
    if (job.status === 'done' && job.outcome && mountedRef.current) {
      showToast(ocrInstallOutcomeText(job.outcome, t))
    }
  })
  const openOcrDialog = useCallback(() => setOcrDialogOpen(true), [])
  // Never with whole language files (a download would not help), and not for the orientation file alone. An install that
  // needs a restart keeps its line: the toast that said so goes.
  const offerOcrRepair =
    ocrState === 'unavailable' &&
    (ocrInstall.live ||
      ocrInstall.job?.outcome === 'restartRequired' ||
      (ocrInstall.status?.languages.some((l) => l.role === 'language' && !l.installed) ?? false))

  // Poll the import job until ingestion settles (FE-7). The 400 ms tick reads ONLY the small
  // `getImportJob` status; the full `listDocuments` + collections refresh (which re-derives the whole
  // screen) runs on a file-completion transition — i.e. the job's completed/failed count changes — but
  // COALESCED to at most one per REFRESH_THROTTLE_MS (F-31): the first completion refreshes immediately
  // (leading edge), a burst of rapid completions folds into one trailing refresh, and the terminal
  // completion refreshes immediately. This is the ModelsScreen download-poll pattern (refresh on a
  // status transition, not every poll) with a throttle so a rapid small-file import can't re-derive the
  // whole library ~2.5×/s.
  const watchJob = useCallback(
    (jobId: string): void => {
      if (pollRef.current) clearInterval(pollRef.current)
      let lastSettled = -1
      // DOC-6 (#150): reentrancy latch — the 400 ms interval wraps an async body, so a slow
      // tick (throttled refresh awaiting listDocuments) would otherwise overlap the next one
      // and both could observe `job.done` (double completion handling). Same latch as
      // fileTranslateSession's TA-3/H4.
      let ticking = false
      const coalesceRefresh = makeRefreshCoalescer(refresh)
      pollRef.current = setInterval(async () => {
        if (ticking) return
        ticking = true
        try {
          const job = await window.api.getImportJob(jobId)
          // The interval may have been cleared (unmount) while this tick was awaiting — drop
          // the late result instead of setState-ing on an unmounted component (audit FE-4).
          if (!mountedRef.current) return
          const settled = job.completed + job.failed
          const transitioned = settled !== lastSettled
          lastSettled = settled
          // F-31: coalesced completion refresh (leading + trailing throttle); done stays immediate.
          await coalesceRefresh(transitioned, job.done)
          if (job.done) {
            if (pollRef.current) clearInterval(pollRef.current)
            pollRef.current = null
            if (mountedRef.current) {
              setBusy(null)
              // #274: a walk cut by its budget imported a subset — tell the user once (the
              // preflight notice, when it ran, already did; a job adopted after a reload has none).
              if (job.exhausted && !walkCutNoticedRef.current) {
                walkCutNoticedRef.current = true
                showToast(tCount('docs.import.walkCut', job.total))
              }
            }
          }
        } catch (e) {
          if (pollRef.current) clearInterval(pollRef.current)
          pollRef.current = null
          if (!mountedRef.current) return
          setBusy(null)
          setError(friendlyIpcError(e))
        } finally {
          ticking = false
        }
      }, 400)
    },
    [refresh, showToast, tCount]
  )

  // Poll the MAIN-owned bulk re-index job until it settles. Mirrors `watchJob`: a 400 ms tick reads
  // the small `getReindexAllJob` status, refreshes the full list on a count transition + at the end,
  // and drives the determinate progress bar. Because the job lives in main, this re-attaches cleanly
  // after navigating away and back (the mount effect below restarts it) — the bar no longer vanishes.
  const watchReindex = useCallback((): void => {
    if (reindexPollRef.current) clearInterval(reindexPollRef.current)
    let lastSettled = -1
    // DOC-6 (#150): reentrancy latch — without it a slow tick overlaps the next and both can
    // observe `job.done`, double-firing the completion toast below.
    let ticking = false
    const coalesceRefresh = makeRefreshCoalescer(refresh)
    reindexPollRef.current = setInterval(async () => {
      if (ticking) return
      ticking = true
      try {
        const job = await window.api.getReindexAllJob?.()
        if (!mountedRef.current) return
        if (!job) {
          // No job (cleared/expired) — stop and reset the UI.
          if (reindexPollRef.current) clearInterval(reindexPollRef.current)
          reindexPollRef.current = null
          setBusy(null)
          setReindexProgress(null)
          return
        }
        setReindexProgress({ done: job.completed + job.failed, total: job.total })
        const settled = job.completed + job.failed
        const transitioned = settled !== lastSettled
        lastSettled = settled
        // F-31: coalesced completion refresh (leading + trailing throttle); done stays immediate.
        await coalesceRefresh(transitioned, job.done)
        if (job.done) {
          if (reindexPollRef.current) clearInterval(reindexPollRef.current)
          reindexPollRef.current = null
          if (mountedRef.current) {
            setBusy(null)
            setReindexProgress(null)
            // Cancelled ends the same way as completed (bar clears, list refreshed) — a toast tells
            // the user it STOPPED early rather than finished, with what got through. A completed
            // batch gets a summary toast too (PR review): the loop continues past per-document
            // failures (locked/deleted/crashed docs), so without a summary a partial outcome
            // looked identical to a full success until you noticed the "Needs attention" list.
            if (job.cancelled) {
              showToast(t('docs.reindexAllCancelled', { done: job.completed, total: job.total }))
            } else if (job.failed > 0) {
              showToast(
                t('docs.reindexAllPartial', {
                  done: job.completed,
                  total: job.total,
                  failed: job.failed
                })
              )
            } else if (job.total > 0) {
              // tCount — "Re-indexed 1 documents." (full-audit 2026-07-11 CODE-8).
              showToast(tCount('docs.reindexAllDone', job.completed))
            }
          }
        }
      } catch (e) {
        if (reindexPollRef.current) clearInterval(reindexPollRef.current)
        reindexPollRef.current = null
        if (!mountedRef.current) return
        setBusy(null)
        setReindexProgress(null)
        setError(friendlyIpcError(e))
      } finally {
        ticking = false
      }
    }, 400)
  }, [refresh, showToast, t, tCount])

  // Recover a bulk re-index already running in main when the screen (re)mounts: this is what keeps
  // the progress bar alive across navigation. Also clears the poll on unmount.
  useEffect(() => {
    void (async () => {
      try {
        const job = await window.api.getReindexAllJob?.()
        if (job && !job.done && mountedRef.current) {
          setBusy('reindex-all')
          setReindexProgress({ done: job.completed + job.failed, total: job.total })
          watchReindex()
        }
      } catch {
        // No bridge / locked — nothing to recover.
      }
    })()
    return () => {
      if (reindexPollRef.current) clearInterval(reindexPollRef.current)
    }
  }, [watchReindex])

  // DOC-1 (#141): recover an IMPORT already running in main the same way. Without this, navigating
  // away tore down the only poll: rows froze at "Preparing…" until a manual refresh, and `busy`
  // reset to null so both Import buttons re-enabled mid-import (against the DR-5 gating intent).
  useEffect(() => {
    void (async () => {
      try {
        const job = await window.api.getActiveImportJob?.()
        if (job && !job.done && mountedRef.current) {
          setBusy('import')
          watchJob(job.jobId)
        }
      } catch {
        // No bridge / locked — nothing to recover.
      }
    })()
    // No cleanup here: the mount effect above already clears pollRef on unmount.
  }, [watchJob])

  // `token` (D1) is the picker capability from `pickDocuments`; main imports exactly what was
  // picked and ignores the `paths` we pass (kept only so an old test/caller still type-checks).
  async function startImport(paths: string[], token: string): Promise<void> {
    try {
      setBusy('import')
      const job = await window.api.importDocuments(paths, { pickerToken: token })
      await refresh()
      if (job.documentIds.length === 0) {
        setBusy(null)
        // #274: a walk cut before it reached a single supported file is still a cut walk, not an
        // unsupported selection — say so (once) beside the empty-import error.
        if (job.exhausted && !walkCutNoticedRef.current) {
          walkCutNoticedRef.current = true
          showToast(tCount('docs.import.walkCut', 0))
        }
        setError(t('docs.error.noSupported'))
        return
      }
      watchJob(job.jobId)
    } catch (e) {
      setBusy(null)
      setError(friendlyIpcError(e))
    }
  }

  async function onImport(mode: 'files' | 'folder'): Promise<void> {
    setError(null)
    try {
      const { token, paths } = await window.api.pickDocuments(mode)
      if (paths.length === 0) return
      // Size-aware audio gate: large recordings cost drive space
      // (the workspace copy) and real transcription time — ask first.
      // The token lets main count its own vetted paths (no drop cap on a picker selection, #240).
      const pre = await window.api.importPreflight(paths, token)
      // #274: a walk cut by its budget counted a subset — say so before the import starts, so a
      // partial import never looks complete. The count is what the walk reached, a lower bound.
      walkCutNoticedRef.current = false
      if (pre.exhausted) {
        walkCutNoticedRef.current = true
        showToast(tCount('docs.import.walkCut', pre.fileCount))
      }
      if (pre.audioBytes >= LARGE_AUDIO_CONFIRM_BYTES) {
        setConfirmAudio({ paths, token, audioFileCount: pre.audioFileCount, audioBytes: pre.audioBytes })
        return
      }
      await startImport(paths, token)
    } catch (e) {
      setBusy(null)
      setError(friendlyIpcError(e))
    }
  }

  // The two blocking single-document actions (re-index, delete). #194: this helper used to take a
  // bare busy key and, on success, refresh and return SILENTLY — so a re-index of an
  // already-healthy document redrew an identical list and "it worked" and "nothing happened" were
  // the same event (measured on the relocated drive in the #190 continuity check; the re-index had
  // in fact succeeded). It now takes the document itself, which is what all three feedback
  // channels need:
  //  · success  → a toast naming the document, mirroring the bulk twin's `docs.reindexAllDone`;
  //  · progress → `busy` is `${kind}-${d.id}`, which `renderRow` narrows to a per-row spinner
  //               instead of the screen-global disable being the only signal;
  //  · failure  → the banner is PREFIXED with the title. That is #188's D-3 verbatim ("the failure
  //               arrived after the click, on a screen-level banner that did not say which document
  //               it was about") — fixed there for export-original only, swept onto its neighbours
  //               here (architecture.md "Portable stored copies" §10).
  // Delete gets the same treatment on purpose even though its success is self-evidencing (the row
  // disappears): one helper, one shape, no special case to keep in step.
  async function run(kind: 'reindex' | 'delete', d: DocumentInfo, fn: () => Promise<unknown>): Promise<void> {
    setBusy(`${kind}-${d.id}`)
    setError(null)
    try {
      await fn()
      await refresh()
      // Guarded like every other post-await effect on this screen: the toast host is APP-level, so
      // an unguarded toast would surface on whatever screen the user navigated to instead.
      if (mountedRef.current) {
        showToast(t(kind === 'reindex' ? 'docs.reindexDone' : 'docs.deleteDone', { title: d.title }))
      }
    } catch (e) {
      setError(t('common.labelValue', { label: d.title, value: friendlyIpcError(e) }))
    } finally {
      setBusy(null)
    }
  }

  // full-audit 2026-07-11 CODE-32: the DR-2 request-seq for PREVIEW INSTALLS. Two clicked
  // previews (or a click racing a done-task auto-open) can be in flight at once, and the
  // LAST-RESOLVED used to win — the modal could show the wrong document under the right title
  // row. Only the latest stamp may commit `setPreview`; the done-task auto-open below stamps the
  // same counter so every preview install is totally ordered.
  const previewSeq = useRef(0)

  // Read-only in-app preview: the extracted text, never the raw file in an external
  // viewer (in encrypted workspaces the stored copy must stay encrypted on disk).
  async function onPreview(d: DocumentInfo): Promise<void> {
    const seq = ++previewSeq.current // CODE-32
    setError(null)
    setPreviewLoadingId(d.id)
    try {
      // FE-6: this is the BOUNDED first page (+ cursor), not the whole document.
      const next = await window.api.previewDocument(d.id)
      if (seq === previewSeq.current) setPreview(next)
    } catch (e) {
      if (seq === previewSeq.current) setError(friendlyIpcError(e))
    } finally {
      // CODE-32: functional clear — only OUR row's loading flag. A flat `setPreviewLoadingId(null)`
      // from the slower request used to wipe the newer click's "Opening…" state mid-flight.
      setPreviewLoadingId((cur) => (cur === d.id ? null : cur))
    }
  }

  // FE-6: append the next preview page (the modal's "Show more"). Reads the cursor off the
  // current `preview` and merges the new slice onto the accumulated segments. A guarded no-op
  // once `nextOffset` is null (last page). Tolerant of a partial test bridge missing the method.
  // full-audit 2026-07-11 CODE-35: a failure now PROPAGATES to PreviewModal's own loadMore, which
  // shows it INSIDE the dialog — the screen banner here sat UNDER the modal overlay, so the
  // "Show more" button just looked dead.
  async function onPreviewLoadMore(): Promise<void> {
    if (!preview || preview.nextOffset == null || !window.api.previewDocumentPage) return
    const next = await window.api.previewDocumentPage(
      preview.id,
      preview.nextOffset,
      PREVIEW_PAGE_SIZE
    )
    setPreview((cur) =>
      cur && cur.id === next.id
        ? { ...next, segments: [...cur.segments, ...next.segments] }
        : // DR-1: the modal was closed (Esc) or a done-task auto-opened a DIFFERENT document
          // while this page was in flight — DROP the late page (return `cur`) instead of
          // installing it, which would resurrect the closed modal or clobber the other doc.
          cur
    )
  }

  // When the active task finishes: refresh the list, then show the outcome — a done
  // summary auto-opens the preview with the fresh summary (the one-click promise); a
  // done comparison opens the NEW report document (its provenance line names both
  // sources); a done translation reveals the new document in the refreshed list.
  // Failures show the friendly copy; then clear the store entry.
  useEffect(() => {
    if (!activeTask || !isDocTaskTerminal(activeTask.status)) return
    const status = activeTask.status
    const kind = activeTask.kind
    const openId =
      kind === 'summary' || kind === 'ocr'
        ? activeTask.documentIds[0]
        : kind === 'compare'
          ? status?.resultRef?.documentId
          : null
    acknowledgeDocTask()
    // full-audit 2026-07-11 CODE-39: both of these completions were swallowed (`.catch(() =>
    // undefined)`) — a finished task whose list refresh or result auto-open then failed lost its
    // outcome silently, with no retry path. Route the failures to the screen banner.
    void refresh().catch((e) => {
      if (mountedRef.current) setError(friendlyIpcError(e))
    })
    if (status?.state === 'done' && openId) {
      const seq = ++previewSeq.current // CODE-32: the auto-open participates in the preview order
      void window.api
        .previewDocument(openId)
        .then((p) => {
          if (mountedRef.current && seq === previewSeq.current) setPreview(p)
        })
        .catch((e) => {
          if (mountedRef.current) setError(friendlyIpcError(e))
        })
    } else if (status?.state === 'failed' && status.error) {
      // DR-7: a failed summary/translation/OCR task's `status.error` is persist-canonical English
      // — run it through the same display map DocRow / the chat banner use, or the de-AT UI shows
      // a raw English constant.
      setError(localizeServerCopy(t, status.error))
    }
  }, [activeTask, refresh, t])

  async function onSummarize(d: DocumentInfo): Promise<void> {
    setError(null)
    setPreview(null)
    try {
      await startTask('summary', d.id)
    } catch (e) {
      setError(friendlyIpcError(e))
    }
  }

  // Re-summarize at a chosen coverage tier (whole-document-analysis §4.5). Tier 1 = 0 model
  // calls (root verbatim); Tier 2/3 reduce precomputed material. The done-task effect
  // re-opens the preview with the fresh summary + coverage.
  async function onSummarizeTier(d: DocumentInfo, tier: CoverageTier): Promise<void> {
    setError(null)
    setPreview(null)
    try {
      await startTask('summary', d.id, { tier })
    } catch (e) {
      setError(friendlyIpcError(e))
    }
  }

  // Build a whole-document deep index (whole-document-analysis §5.2). C4 gate: a legacy
  // (not fully-chunked) document must be re-indexed first so "100%" can never be claimed over
  // a silently-truncated set — the row offers "Re-index for deep index" instead of a dead button.
  // #38: "deep index" is ONE user concept covering TWO yielding passes — the summary tree AND
  // the structured-extract scan (what "list every / categorize all" answers aggregate over).
  // A fresh build starts the tree with `withExtract` (the backend chains the extract on
  // success); a doc whose tree is already ready but whose extract is missing (e.g. auto-built
  // at import, or deep-indexed before the extract pass was reachable) starts just the extract.
  async function onBuildDeepIndex(d: DocumentInfo): Promise<void> {
    setError(null)
    try {
      if (d.fullyChunked === false) {
        await run('reindex', d, () => window.api.reindexDocument(d.id))
      } else if (d.treeStatus === 'ready') {
        await startTask('extract', d.id)
      } else {
        await startTask('tree', d.id, { withExtract: true })
      }
    } catch (e) {
      setError(friendlyIpcError(e))
    }
  }

  // "Make searchable (OCR)": explicit, never automatic — reading a
  // scanned PDF page by page takes real time on the CPU.
  async function onMakeSearchable(d: DocumentInfo): Promise<void> {
    setError(null)
    setPreview(null)
    try {
      await startTask('ocr', d.id)
    } catch (e) {
      setError(friendlyIpcError(e))
    }
  }

  async function onTranslate(
    d: DocumentInfo,
    sourceLang: TranslationSourceLang,
    targetLang: TranslationTargetLang
  ): Promise<void> {
    setTranslateDoc(null)
    setError(null)
    setPreview(null)
    setLastTranslateChoice(sourceLang, targetLang) // DOC-7: the shared session-store memory
    try {
      await startTask('translation', d.id, { sourceLang, targetLang })
    } catch (e) {
      setError(friendlyIpcError(e))
    }
  }

  // Compare the two selected documents: A = first selected, B = second.
  async function onCompare(): Promise<void> {
    const ids = [...selected]
    if (ids.length !== 2) return
    setError(null)
    setPreview(null)
    try {
      await startTask('compare', ids)
      setSelected(new Set())
    } catch (e) {
      setError(friendlyIpcError(e))
    }
  }

  // Save a document's stored text (e.g. a translation) to a user-chosen file.
  async function onExport(d: DocumentInfo): Promise<void> {
    setError(null)
    try {
      await window.api.exportDocument(d.id)
    } catch (e) {
      setError(friendlyIpcError(e))
    }
  }

  // #90: save an IMPORTED document's stored ORIGINAL bytes (any format) to a user-chosen
  // file. Reached only through the confirmExportOriginal warning dialog below.
  async function onExportOriginal(d: DocumentInfo): Promise<void> {
    setError(null)
    try {
      await window.api.exportDocumentOriginal(d.id)
    } catch (e) {
      // #188: name the document. This is a screen-level banner and the list can be long, so a
      // bare "the file is no longer present" left the user guessing WHICH one failed. The
      // common cause (a stale stored path on a relocated drive) is fixed in the resolver and
      // the menu now disables the entry outright when the copy is genuinely gone, so what
      // reaches here is the race — the copy vanished between the list refresh and the click.
      setError(t('common.labelValue', { label: d.title, value: friendlyIpcError(e) }))
    }
  }

  // Derived collections (plan §12) — memoized so the render body (re-run on every 400 ms import
  // poll + every unrelated state change: menu/hover/modal) doesn't re-filter the whole list each
  // time (FE-2). Keyed only on the inputs each derivation actually reads.
  const anyActive = useMemo(() => docs?.some((d) => ACTIVE_STATUSES.has(d.status)) ?? false, [docs])
  const staleDocs = useMemo(() => docs?.filter((d) => d.staleEmbeddings) ?? [], [docs])
  // The 'failed' smart view (status === 'failed'): drives the "Retry all" action shown on that tab —
  // only for the rows a retry can fix (#572): a detected scan, an unsupported type or a file too
  // large fails the same way again, exactly like their rows' missing "Try again".
  const failedDocs = useMemo(
    () => docs?.filter((d) => d.status === 'failed' && isRetryableFailure(d.errorMessage)) ?? [],
    [docs]
  )
  const empty = docs != null && docs.length === 0

  // ---- Document-organization: section rail filtering + collection/project actions ----
  const { activeProjects, archivedProjects, libraryCollection, temporaryCollection } = useMemo(() => {
    const projects = inNameOrder(
      collections.filter((c) => c.type === 'project'),
      lang
    )
    return {
      activeProjects: projects.filter((c) => c.archivedAt == null),
      archivedProjects: projects.filter((c) => c.archivedAt != null),
      libraryCollection: collections.find((c) => c.type === 'library') ?? null,
      temporaryCollection: collections.find((c) => c.type === 'temporary') ?? null
    }
  }, [collections, lang])

  // Source lookup for the generated-staleness derivation (plan §15.3) — pure, off the
  // already-listed fields; no extra read, no hot-path write.
  const sourcesById = useMemo(() => new Map((docs ?? []).map((d) => [d.id, d])), [docs])

  // FE-8 (perf audit 2026-06-18): resolve the previewed document ONCE (Map lookup) instead of six
  // linear `docs.find(x => x.id === preview.id)` scans across the PreviewModal props below.
  const previewDoc = useMemo(
    () => (preview ? (sourcesById.get(preview.id) ?? null) : null),
    [preview, sourcesById]
  )

  // The section-filtered, optionally-reordered list — recomputed only when the docs or the
  // selected section change (FE-2). "Recently added" is an ordering, not a membership predicate
  // (plan §7.6 — no new column).
  const visibleDocs: DocumentInfo[] = useMemo(() => {
    if (docs == null) return []
    const sectioned =
      section.kind === 'project'
        ? docs.filter((d) => (d.collections ?? []).some((c) => c.id === section.id))
        : docs.filter((d) => inSection(d, section))
    // §11.16: the name filter narrows the section (a case-insensitive substring of the title),
    // folded with the shared `foldCase`, never the runtime's default locale (under a Turkish one
    // "Invoice" lowers to "ınvoice", so "inv" would find nothing).
    const query = foldCase(filter.trim())
    const narrowed = query ? sectioned.filter((d) => foldCase(d.title).includes(query)) : sectioned
    return section.kind === 'recent'
      ? [...narrowed].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      : narrowed
  }, [docs, section, filter])

  // #214: the header "select all" checkbox — only `indexed` documents ever get a per-row
  // checkbox (see `showCheckbox && d.status === 'indexed'` below), so "all" here means "every
  // indexed document in the current section/filter view", matching what the per-row checkboxes
  // actually offer.
  const selectableVisibleIds = useMemo(
    () => visibleDocs.filter((d) => d.status === 'indexed').map((d) => d.id),
    [visibleDocs]
  )
  const allVisibleSelected =
    selectableVisibleIds.length > 0 && selectableVisibleIds.every((id) => selected.has(id))
  const someVisibleSelected =
    !allVisibleSelected && selectableVisibleIds.some((id) => selected.has(id))

  // PERF-2 (= PERF-5 Part B; full-audit-2026-06-29 follow-up, Phase 4) — window the documents list
  // so the live DOM (and the per-row Radix `DropdownMenu.Root` state machines) stop growing linearly
  // with library size. The screen scrolls as a whole inside the app's `.content` container (NOT an
  // inner pane), so we virtualize AGAINST that existing scroll element with a `scrollMargin` for the
  // header/hints above the list — additive, the full-screen scroll behavior is unchanged.
  //
  // GATING: windowing only engages once a real, laid-out scroll viewport is resolved
  // (`clientHeight > 0`). With no `.content` ancestor or a zero-height viewport — a unit test
  // rendering the screen standalone under jsdom, or first paint before layout — there is nothing to
  // virtualize, so we fall back to rendering every row (byte-identical to the pre-PERF-2 list). This
  // keeps the existing DocumentsScreen test corpus on the un-windowed path and is a truthful guard,
  // not a test-env sniff (a 0px viewport genuinely can't be windowed). KNOWN TRADEOFF: find-in-page
  // (Ctrl+F) can't match a row that isn't currently rendered — acceptable for a name-scannable
  // library list (documented in docs/known-limitations.md).
  const docListRef = useRef<HTMLDivElement | null>(null)
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null)
  const [scrollMargin, setScrollMargin] = useState(0)

  // Resolve the screen scroll container once mounted.
  useLayoutEffect(() => {
    setScrollEl((docListRef.current?.closest('.content') as HTMLElement | null) ?? null)
  }, [])

  // Keep the list's start offset within the scroll container current (content above it — hints,
  // banners — can change height on section switch / doc-count change / window resize).
  useLayoutEffect(() => {
    const list = docListRef.current
    if (!list || !scrollEl) return
    const recompute = (): void => {
      const m =
        list.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop
      setScrollMargin((prev) => (Math.abs(prev - m) > 0.5 ? Math.max(0, m) : prev))
    }
    recompute()
    const ro = new ResizeObserver(recompute)
    ro.observe(scrollEl)
    ro.observe(list)
    window.addEventListener('resize', recompute)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', recompute)
    }
  }, [scrollEl, visibleDocs.length, section])

  const rowVirtualizer = useVirtualizer({
    count: visibleDocs.length,
    getScrollElement: () => scrollEl,
    estimateSize: () => DOC_ROW_ESTIMATED_HEIGHT,
    overscan: DOC_ROW_OVERSCAN,
    scrollMargin,
    // Stable identity per document so a list reorder/filter doesn't desync measured heights.
    getItemKey: (index) => visibleDocs[index]?.id ?? index
  })
  const windowed = scrollEl != null && scrollEl.clientHeight > 0
  const virtualRows = rowVirtualizer.getVirtualItems()

  // Rail counts (§11.16) — one bucketing pass over docs instead of one `docs.filter` per rail
  // entry (FE-2). Every entry shows its count; an empty location / a zero attention count hides
  // the entry (the rail shows what the user has).
  const railCounts = useMemo((): RailCounts => {
    const counts: RailCounts = {
      all: docs?.length ?? 0,
      attention: 0,
      unfiled: 0,
      library: 0,
      temporary: 0,
      generated: 0,
      archived: 0,
      projects: {}
    }
    for (const d of docs ?? []) {
      if (needsAttention(d)) counts.attention++
      if (matchesSmartView(d, 'unfiled')) counts.unfiled++
      if (inSection(d, { kind: 'library' })) counts.library++
      if (inSection(d, { kind: 'temporary' })) counts.temporary++
      if (matchesSmartView(d, 'generated')) counts.generated++
      if (matchesSmartView(d, 'archived')) counts.archived++
      for (const c of d.collections ?? []) {
        if (c.type === 'project') counts.projects[c.id] = (counts.projects[c.id] ?? 0) + 1
      }
    }
    return counts
  }, [docs])

  async function runOrg(key: string, fn: () => Promise<unknown>): Promise<void> {
    setBusy(key)
    setError(null)
    try {
      await fn()
      await refresh()
    } catch (e) {
      setError(friendlyIpcError(e))
    } finally {
      setBusy(null)
    }
  }

  async function onSaveProject(): Promise<void> {
    const m = projectModal
    if (!m) return
    const name = m.name.trim()
    if (!name) return
    setProjectModal(null)
    await runOrg('project', async () => {
      if (m.mode === 'create') {
        const created = await window.api.createCollection(name)
        setSection({ kind: 'project', id: created.id })
      } else if (m.id) {
        await window.api.renameCollection(m.id, name)
      }
    })
  }

  async function onArchiveProject(p: Collection): Promise<void> {
    await runOrg('project', () => window.api.setCollectionArchived(p.id, p.archivedAt == null))
  }

  async function onDeleteProject(mode: 'membershipOnly' | 'withDocuments'): Promise<void> {
    const p = deleteProject
    setDeleteProject(null)
    if (!p) return
    await runOrg('project', async () => {
      await window.api.deleteCollection(p.id, mode)
      if (section.kind === 'project' && section.id === p.id) setSection({ kind: 'all' })
    })
  }

  async function onAddToProject(collectionId: string): Promise<void> {
    const ids = addToProjectFor
    setAddToProjectFor(null)
    if (!ids || ids.length === 0) return
    // Moving a Temporary doc into a project makes it durable (plan §14.1): add the project,
    // set it permanent, and drop Temporary membership. Non-temporary docs are unaffected —
    // the lifecycle/membership ops are scoped to the ids that are actually temporary.
    const tempIds = ids.filter((id) => docs?.find((d) => d.id === id)?.lifecycle === 'temporary')
    await runOrg('org', async () => {
      await window.api.addToCollection(ids, collectionId)
      if (tempIds.length > 0) {
        await window.api.setDocumentLifecycle(tempIds, 'permanent')
        if (temporaryCollection) {
          await window.api.removeFromCollection(tempIds, temporaryCollection.id)
        }
      }
    })
  }

  async function onRemoveFromCollection(documentId: string, collectionId: string): Promise<void> {
    await runOrg('org', () => window.api.removeFromCollection([documentId], collectionId))
  }

  async function onKeepInLibrary(documentId: string): Promise<void> {
    if (!libraryCollection) return
    await runOrg('org', async () => {
      await window.api.addToCollection([documentId], libraryCollection.id)
      await window.api.setDocumentLifecycle([documentId], 'permanent')
      if (temporaryCollection) await window.api.removeFromCollection([documentId], temporaryCollection.id)
    })
  }

  async function onSetLifecycle(documentId: string, lifecycle: DocumentLifecycle): Promise<void> {
    await runOrg('org', () => window.api.setDocumentLifecycle([documentId], lifecycle))
  }

  // Bulk delete the current selection (selection toolbar, §11.6): delete each one at a time
  // (same per-document IPC as the row), then clear the selection and refresh once.
  async function onBulkDelete(): Promise<void> {
    const ids = [...selected]
    if (ids.length === 0) return
    setBusy('bulk-delete')
    setError(null)
    try {
      for (const id of ids) await window.api.deleteDocument(id)
      setSelected(new Set())
    } catch (e) {
      setError(friendlyIpcError(e))
    } finally {
      setBusy(null)
      await refresh().catch(() => undefined)
    }
  }

  // Collapse/expand the sub-nav and remember it across sessions (best-effort persist).
  function setRailCollapsedPersistent(collapsed: boolean): void {
    setRailCollapsed(collapsed)
    try {
      window.localStorage.setItem(RAIL_COLLAPSED_KEY, collapsed ? '1' : '0')
    } catch {
      // Remembering the preference is best-effort.
    }
  }

  function toggleSelected(id: string): void {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // #214: header select-all — a plain two-state toggle, like a table's own "select all" checkbox:
  // unchecked/indeterminate → select every currently visible (section + filter) indexed document;
  // checked (all visible already selected) → clear the WHOLE selection, not just the visible ids,
  // so a second click always empties the selection toolbar.
  function toggleSelectAll(): void {
    if (allVisibleSelected) {
      setSelected(new Set())
      return
    }
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of selectableVisibleIds) next.add(id)
      return next
    })
  }

  // Re-index a set of documents — the loop runs in MAIN (startReindexAll) so its determinate
  // progress survives navigating away from this screen; here we just start it and poll via
  // watchReindex. Confirmed first (M-U6) because it is multi-minute CPU work. Used by both
  // "Re-index all" (stale embeddings) and the failed-tab "Retry all".
  function onReindexAll(targets: DocumentInfo[]): void {
    setBusy('reindex-all')
    setError(null)
    setReindexProgress({ done: 0, total: targets.length })
    void (async () => {
      try {
        // Main owns the loop now (it survives navigation); we just kick it off and poll.
        await window.api.startReindexAll(targets.map((d) => d.id))
        watchReindex()
      } catch (e) {
        setBusy(null)
        setReindexProgress(null)
        setError(friendlyIpcError(e))
      }
    })()
  }

  // Stable row-handler identities for the memoized DocRow (perf audit PERF-5). The latest-ref
  // wrappers keep each handler's identity constant across the 400 ms task-progress ticks (which
  // re-run this body via the `activeTask` store) and unrelated state changes, so a row's React.memo
  // holds unless ITS OWN props change. useState setters (setMenuOpenId/setTranslateDoc/
  // setAddToProjectFor/setProjectModal/setConfirmDelete) are already stable, so they pass
  // through directly. The impl functions above are hoisted, so referencing them here is fine.
  const handleToggleSelected = useEventCallback(toggleSelected)
  const handlePreview = useEventCallback(onPreview)
  const handleRun = useEventCallback(run)
  const handleSummarize = useEventCallback(onSummarize)
  const handleMakeSearchable = useEventCallback(onMakeSearchable)
  const handleBuildDeepIndex = useEventCallback(onBuildDeepIndex)
  const handleExport = useEventCallback(onExport)
  const handleKeepInLibrary = useEventCallback(onKeepInLibrary)
  const handleSetLifecycle = useEventCallback(onSetLifecycle)
  const handleRemoveFromCollection = useEventCallback(onRemoveFromCollection)
  // The translate model-missing deep link (TG-3): the DocRow install item → the AI Model screen,
  // on the translation model (#539).
  const handleOpenModels = useEventCallback(() => onNavigate?.('models:translation'))
  // full-audit 2026-07-11 CODE-29: the row's Cancel used to call cancelActiveDocTask()
  // fire-and-forget from inside DocRow — a rejected cancel (workspace locked, backend gone)
  // left the row spinning with an unhandled rejection and zero feedback. Routed through the
  // screen so the failure lands on the shared error banner; useEventCallback keeps the
  // identity stable for the row memo (PERF-5).
  const handleCancelTask = useEventCallback(() =>
    runAndSurface(cancelActiveDocTask, (m) => mountedRef.current && setError(m))
  )
  // full-audit 2026-07-11 F2 rider (CODE-6 follow-up): dismiss a STATE-UNKNOWN task (the doctasks
  // store gave up polling after repeated IPC errors). The done-task effect above keys on a
  // TERMINAL status, so without this the row's busy/Cancel pair persisted until reload/lock;
  // `acknowledgeDocTask` accepts the state-unknown case (the SkillRunBar dismissal semantics).
  const handleDismissTask = useEventCallback(() => acknowledgeDocTask())

  // One row's <DocRow> — shared by the windowed and the un-windowed (fallback) list paths (PERF-2),
  // so the props wiring stays in exactly one place. The data SOURCE is unchanged from the former
  // inline `visibleDocs.map`; only its call site moved.
  const renderRow = (d: DocumentInfo): JSX.Element => {
    // Derive the per-row task in the PARENT (perf audit PERF-5): the activeTask module store
    // changes on EVERY 400 ms progress tick, so passing it whole would re-render every row each
    // tick. `rowTask` is the active task narrowed to THIS row (so it shows the busy/cancel pair)
    // or `null` — and `null` is Object.is-stable across ticks, so the ~all rows with no active
    // task keep their memo while only the one targeted row re-renders.
    const rowTask =
      activeTask != null &&
      activeTask.documentIds.includes(d.id) &&
      !isDocTaskTerminal(activeTask.status)
        ? activeTask
        : null
    // #194 gap 2: the same narrowing for the blocking single-document actions. `busy` is one
    // screen-global scalar (DR-5 — it serializes them deliberately), so before this the ONLY
    // signal was `disabled={busy !== null}` on every row's buttons: no spinner, no label change,
    // and re-embedding is not instant, so a long re-index read as a frozen UI. Narrowed here for
    // the same PERF-5 reason as `rowTask`: `null` for every row but the one actually working.
    const rowBusy: 'reindex' | 'delete' | null =
      busy === `reindex-${d.id}` ? 'reindex' : busy === `delete-${d.id}` ? 'delete' : null
    return (
      <DocRow
        key={d.id}
        d={d}
        // Per-row BOOLEANS, never the whole Set/string (PERF-5): an unrelated row's selection
        // or menu change can't bust this row's memo.
        selected={selected.has(d.id)}
        menuOpen={menuOpenId === d.id}
        rowTask={rowTask}
        // `activeTask !== null` is a stable boolean across progress ticks (the menu items only
        // care whether ANY task runs, to disable themselves) — not the changing store object.
        anyTaskActive={activeTask !== null}
        t={t}
        tCount={tCount}
        lang={lang}
        sourcesById={sourcesById}
        ocrAvailable={ocrAvailable}
        ocrState={ocrState}
        // #410 (PERF-5): the install object only for a row that needs the files — null for all
        // the others, so an install tick re-renders the few rows showing it, never the list.
        ocrInstall={needsOcrInstall && ocrRemedyKind(d) != null ? ocrInstall : null}
        onDownloadOcr={openOcrDialog}
        translationAvailable={translationAvailable}
        busy={busy}
        rowBusy={rowBusy}
        // DR-4: per-row — a stable `false` for every row except the one actually opening.
        previewLoading={previewLoadingId === d.id}
        showCheckbox={Boolean(onAskSelected)}
        isProjectSection={section.kind === 'project'}
        projectSectionId={section.kind === 'project' ? section.id : null}
        hasActiveProjects={activeProjects.length > 0}
        onToggleSelected={handleToggleSelected}
        setMenuOpenId={setMenuOpenId}
        onCancelTask={handleCancelTask}
        onDismissTask={handleDismissTask}
        onPreview={handlePreview}
        run={handleRun}
        onSummarize={handleSummarize}
        setTranslateDoc={setTranslateDoc}
        onOpenModels={handleOpenModels}
        onMakeSearchable={handleMakeSearchable}
        onBuildDeepIndex={handleBuildDeepIndex}
        onExport={handleExport}
        setConfirmExportOriginal={setConfirmExportOriginal}
        setAddToProjectFor={setAddToProjectFor}
        setProjectModal={setProjectModal}
        onKeepInLibrary={handleKeepInLibrary}
        onSetLifecycle={handleSetLifecycle}
        onRemoveFromCollection={handleRemoveFromCollection}
        setConfirmDelete={setConfirmDelete}
      />
    )
  }

  return (
    <div className="screen docs-screen">
      {onBackToConversation && (
        <Button size="sm" variant="ghost" className="docs-back" onClick={onBackToConversation}>
          ‹ {t('docs.backToChat')}
        </Button>
      )}
      {/* Head (§11.16): the title and the mode switch — "My documents | Knowledge packs", the
          Chat header's segmented-control pattern. A pack is not a document: the packs mode
          renders the management panel with no rail and no document affordances. */}
      <div className="docs-head">
        <h1>{t('docs.title')}</h1>
        <SegmentedControl<DocumentsMode>
          ariaLabel={t('docs.mode.aria')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'documents', label: t('docs.mode.documents') },
            { value: 'packs', label: t('docs.mode.packs') }
          ]}
        />
      </div>
      {/* The lead paragraph teaches; once documents exist the title and toolbar are enough. */}
      {mode === 'documents' && empty && <p className="lead">{t('docs.lead')}</p>}

      {mode === 'packs' ? (
        <PacksPanel onAskPack={onAskPack} />
      ) : (
      <div className={`docs-layout ${railCollapsed ? 'rail-collapsed' : ''}`}>
        {!railCollapsed && (
          <SectionRail
            section={section}
            onSelect={setSection}
            activeProjects={activeProjects}
            archivedProjects={archivedProjects}
            counts={railCounts}
            busy={busy !== null}
            onCollapse={() => setRailCollapsedPersistent(true)}
            onNewProject={() => setProjectModal({ mode: 'create', name: '' })}
            onRenameProject={(p) => setProjectModal({ mode: 'rename', id: p.id, name: p.name })}
            onArchiveProject={(p) => void onArchiveProject(p)}
            onDeleteProject={(p) => setDeleteProject(p)}
            t={t}
          />
        )}
        <div className="docs-main">
      {/* When the sub-nav is collapsed, a quiet "»" handle re-opens it (mirrors the chat
          ConversationList collapse pattern, §11.6); the list takes the full width meanwhile. */}
      {railCollapsed && (
        <button
          type="button"
          className="docs-rail-show"
          aria-label={t('docs.rail.show')}
          title={t('docs.rail.show')}
          onClick={() => setRailCollapsedPersistent(false)}
        >
          »
        </button>
      )}

      <>

      {/* Toolbar (§11.16): the name filter on the left; on the right the quiet Refresh icon,
          the bulk fixes when they apply, Import folder (Secondary) and Import files (Primary)
          — one primary, at the end of the row. Multi-document operations live in the selection
          toolbar below, not here. When the list is empty the EmptyState carries the primary. */}
      {!empty && (
        <div className="docs-toolbar">
          {/* #214: header select-all, beside the per-row checkboxes it mirrors — only rendered
              when a caller wired the "ask selected documents" action in the first place (the
              same gate the per-row checkboxes use), and only once there is at least one
              currently-visible indexed document to select. Wrapped together with the filter
              (rather than a third `docs-toolbar` flex child) so the toolbar's existing
              filter-left / actions-right `space-between` layout is unaffected. */}
          <div className="docs-select-all-and-filter">
            {Boolean(onAskSelected) && selectableVisibleIds.length > 0 && (
              <input
                type="checkbox"
                className="docs-select-all"
                checked={allVisibleSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someVisibleSelected
                }}
                aria-label={t('docs.selectAllAria')}
                title={t('docs.selectAllTitle')}
                onChange={toggleSelectAll}
              />
            )}
          <div className="docs-filter">
            <Icon name="search" size={16} className="docs-filter-icon" />
            <input
              type="search"
              className="text-input docs-filter-input"
              value={filter}
              aria-label={t('docs.filter.aria')}
              placeholder={t('docs.filter.placeholder')}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          </div>
          <div className="actions docs-toolbar-actions">
          <button
            type="button"
            className="icon-btn"
            disabled={busy !== null}
            aria-label={t('docs.refresh')}
            title={t('docs.refresh')}
            // DR-3: `refresh` lets a `listDocuments` rejection propagate; every OTHER call site
            // catches it. Without this the toolbar click is an unhandled rejection with no banner.
            onClick={() => {
              void refresh().catch((e) => setError(friendlyIpcError(e)))
            }}
          >
            <Icon name="refresh" size={18} />
          </button>
          {staleDocs.length > 1 && (
            <Button
              size="sm"
              disabled={busy !== null || anyActive}
              title={t('docs.reindexAllTitle')}
              onClick={() => setConfirmReindexAll({ kind: 'stale', docs: staleDocs })}
            >
              {busy === 'reindex-all'
                ? t('docs.reindexBusy')
                : t('docs.reindexAll', { count: staleDocs.length })}
            </Button>
          )}
          {/* Retry every failed import in one go, shown only in the "Needs attention" view. Each
              row still has its own re-index, but on a view full of failures one click beats N. */}
          {section.kind === 'attention' && failedDocs.length > 1 && (
            <Button
              size="sm"
              disabled={busy !== null || anyActive}
              title={t('docs.retryAllFailedTitle')}
              onClick={() => setConfirmReindexAll({ kind: 'failed', docs: failedDocs })}
            >
              {busy === 'reindex-all'
                ? t('docs.reindexBusy')
                : t('docs.retryAllFailed', { count: failedDocs.length })}
            </Button>
          )}
          <Button disabled={busy !== null} onClick={() => void onImport('folder')}>
            {t('docs.import.folder')}
          </Button>
          {/* DR-5: gate Import on ANY busy op (`busy !== null`), not just `'import'` — a bulk
              re-index (`busy === 'reindex-all'`) shares the single `busy` scalar, so an import
              started during it would fight state. Main-side job exclusivity is the real backstop;
              this is the honest affordance. The LABEL still keys on `'import'` so only an actual
              import shows "Importing…". */}
          <Button variant="primary" disabled={busy !== null} onClick={() => void onImport('files')}>
            {busy === 'import' ? t('docs.import.busy') : t('docs.import.files')}
          </Button>
          </div>
        </div>
      )}

      {/* Selection toolbar (Task 6): a single non-stacking sticky bar for the multi-document
          operations — keeps them out of every row so the per-row set stays minimal. */}
      {selected.size > 0 && (
        <div className="docs-selbar" role="group" aria-label={t('docs.selectionAria')}>
          <span className="docs-selbar-count">{tCount('docs.bulk.selected', selected.size)}</span>
          {onAskSelected && (
            <Button
              size="sm"
              variant="primary"
              disabled={busy !== null}
              title={t('docs.askSelectedTitle')}
              onClick={() => onAskSelected([...selected])}
            >
              {t('docs.askSelected', { count: selected.size })}
            </Button>
          )}
          {/* Compare is present whenever there is a selection, but enabled ONLY at exactly two. */}
          <Button
            size="sm"
            disabled={busy !== null || activeTask !== null || selected.size !== 2}
            title={t('docs.compareBtnTitle')}
            onClick={() => void onCompare()}
          >
            {t('docs.compareBtn')}
          </Button>
          {activeProjects.length > 0 && (
            <Button size="sm" disabled={busy !== null} onClick={() => setAddToProjectFor([...selected])}>
              {t('docs.action.moveToProject')}
            </Button>
          )}
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() => void runOrg('org', () => window.api.setDocumentLifecycle([...selected], 'temporary'))}
          >
            {t('docs.action.markTemporary')}
          </Button>
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() => void runOrg('org', () => window.api.setDocumentLifecycle([...selected], 'archived'))}
          >
            {t('docs.action.archive')}
          </Button>
          <Button
            size="sm"
            className="danger"
            disabled={busy !== null}
            onClick={() => setConfirmBulkDelete(true)}
          >
            {t('docs.bulk.delete')}
          </Button>
        </div>
      )}

      {reindexProgress && (
        <div className="docs-reindex-progress">
          <Progress
            label={t('docs.reindexAllProgress', {
              done: reindexProgress.done,
              total: reindexProgress.total
            })}
            value={reindexProgress.done}
            max={reindexProgress.total}
          />
          {/* Stop the in-flight bulk re-index. The current document finishes; the rest are skipped
              (main aborts at the next iteration boundary). The poll then clears this bar + toasts.
              CODE-29: surfaced — a rejected cancel used to leave the bar running silently. */}
          <Button
            size="sm"
            onClick={() =>
              void runAndSurface(
                () => window.api.cancelReindexAll?.(),
                (m) => mountedRef.current && setError(m)
              )
            }
          >
            {t('docs.reindexAllCancel')}
          </Button>
        </div>
      )}

      <p className="hint" style={{ marginTop: 10 }}>
        {t('docs.supported.base')}
        {ocrAvailable && t('docs.supported.ocrExtra')}
        .{' '}
        {anyActive && t('docs.preparing')}
      </p>

      {/* Always-mounted alert region (audit M-U1) — announced on first appearance. */}
      <ErrorBanner message={error} t={t} />
      {/* The OCR files are on the drive but the recognizer could not start — say so here instead of
          offering OCR that would fail (#232), with the download if one of its files is damaged (#1137). */}
      {ocrState === 'unavailable' && <Banner tone="warning">{t('docs.ocr.unavailableBanner')}</Banner>}
      {offerOcrRepair && <OcrInstallControl install={ocrInstall} onRequestInstall={openOcrDialog} t={t} />}

      {/* DR-8: first-mount loading state. With `docs === null` (the initial `listDocuments` still
          in flight) `empty` is false and the list area was simply blank — on a large/slow encrypted
          workspace the screen looked broken. A `role="status"` spinner announces the wait; it is
          gone the moment `docs` resolves (to a list) or `error` is set (the banner above shows). */}
      {docs == null && error == null && (
        <div role="status" className="docs-loading">
          <Spinner /> {t('docs.loading')}
        </div>
      )}

      {empty && (
        <EmptyState
          title={t('docs.empty.title')}
          line={
            <>
              {t('docs.empty.line')}
              {/* §11.16: the other kind of source this screen manages, one quiet line. */}
              <br />
              {t('docs.empty.packsLine')}
            </>
          }
          action={
            <>
              <Button variant="primary" disabled={busy !== null} onClick={() => void onImport('files')}>
                {busy === 'import' ? t('docs.import.busy') : t('docs.import.files')}
              </Button>
              <Button disabled={busy !== null} onClick={() => void onImport('folder')}>
                {t('docs.import.folder')}
              </Button>
              <Button variant="ghost" onClick={() => setMode('packs')}>
                {t('docs.empty.packsAction')}
              </Button>
            </>
          }
        />
      )}

      {docs != null && docs.length > 0 && visibleDocs.length === 0 && (
        <p className="hint">
          {filter.trim() ? t('docs.filter.noMatch', { query: filter.trim() }) : t('docs.empty.section')}
        </p>
      )}

      {/* Reading column (§11.6 refinement): the list is capped to a ~1000px max-width, left-
          aligned with the screen's content gutter (NOT centred), so long filenames get room and
          the right-aligned Preview/⋯ column never drifts to a far edge on wide displays.
          PERF-2: when a real scroll viewport is resolved the list is WINDOWED (only the rows in/
          near the viewport mount); otherwise every row renders (the pre-PERF-2 path). */}
      <div className="doc-list" ref={docListRef}>
      {windowed ? (
        // Canonical `@tanstack/react-virtual` "scroll container with content above" layout: an
        // outer spacer of the full virtual height, and an inner stack translated to the first
        // visible row (offset by `scrollMargin`). Each row is wrapped in a measured element so a
        // variable-height row (banner / wrapping chips) corrects the estimate.
        <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${(virtualRows[0]?.start ?? 0) - rowVirtualizer.options.scrollMargin}px)`
            }}
          >
            {virtualRows.map((vi) => (
              <div key={vi.key} data-index={vi.index} ref={rowVirtualizer.measureElement}>
                {renderRow(visibleDocs[vi.index])}
              </div>
            ))}
          </div>
        </div>
      ) : (
        visibleDocs.map((d) => renderRow(d))
      )}
      </div>{/* /doc-list */}
      </>
        </div>
      </div>
      )}{/* /docs-layout */}

      {/* Create / rename a project (plan §12.3). */}
      {projectModal && (
        <Modal
          open
          title={t(projectModal.mode === 'create' ? 'docs.project.createTitle' : 'docs.project.renameTitle')}
          ariaLabel={t(projectModal.mode === 'create' ? 'docs.project.createTitle' : 'docs.project.renameTitle')}
          onClose={() => setProjectModal(null)}
          t={t}
        >
          <input
            type="text"
            className="text-input"
            autoFocus
            value={projectModal.name}
            aria-label={t('docs.project.nameAria')}
            placeholder={t('docs.project.namePlaceholder')}
            onChange={(e) => setProjectModal({ ...projectModal, name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void onSaveProject()
            }}
          />
          <div className="actions" style={{ marginTop: 12 }}>
            <Button variant="primary" disabled={!projectModal.name.trim()} onClick={() => void onSaveProject()}>
              {t(projectModal.mode === 'create' ? 'docs.project.create' : 'docs.project.rename')}
            </Button>
            <Button onClick={() => setProjectModal(null)}>{t('docs.cancel')}</Button>
          </div>
        </Modal>
      )}

      {/* Delete a project — two modes (plan §12.3/C2). */}
      {deleteProject && (
        <Modal
          open
          title={t('docs.project.deleteTitle')}
          ariaLabel={t('docs.project.deleteTitle')}
          onClose={() => setDeleteProject(null)}
          t={t}
        >
          <p className="hint" style={{ marginTop: 0 }}>{t('docs.project.deleteBody')}</p>
          <div className="actions" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <Button onClick={() => void onDeleteProject('membershipOnly')}>
              {t('docs.project.deleteKeep')}
            </Button>
            <p className="hint" style={{ margin: '0 0 6px' }}>{t('docs.project.deleteKeepHint')}</p>
            <Button onClick={() => void onDeleteProject('withDocuments')}>
              {t('docs.project.deleteWith')}
            </Button>
            <p className="hint" style={{ margin: '0 0 6px' }}>{t('docs.project.deleteWithHint')}</p>
            <Button onClick={() => setDeleteProject(null)}>{t('docs.cancel')}</Button>
          </div>
        </Modal>
      )}

      {/* Add the chosen documents to a project (plan §12.3). */}
      {addToProjectFor && (
        <Modal
          open
          title={t('docs.action.chooseProject')}
          ariaLabel={t('docs.action.chooseProject')}
          onClose={() => setAddToProjectFor(null)}
          t={t}
        >
          <div className="actions" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
            {activeProjects.map((p) => (
              <Button key={p.id} onClick={() => void onAddToProject(p.id)}>
                {p.name}
              </Button>
            ))}
            <Button variant="ghost" onClick={() => setAddToProjectFor(null)}>{t('docs.cancel')}</Button>
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={confirmAudio != null}
        title={t('docs.audioConfirm.title')}
        confirmLabel={t('docs.audioConfirm.confirm')}
        t={t}
        onConfirm={() => {
          const pending = confirmAudio
          setConfirmAudio(null)
          if (pending) void startImport(pending.paths, pending.token)
        }}
        onCancel={() => setConfirmAudio(null)}
      >
        <p className="hint">
          {confirmAudio && (
            <>
              {tCount('docs.audioConfirm.contains', confirmAudio.audioFileCount, {
                size: formatSize(confirmAudio.audioBytes, lang)
              })}{' '}
            </>
          )}
          {t('docs.audioConfirm.body')}
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmDelete != null}
        title={t('docs.deleteConfirm.title', { title: confirmDelete?.title ?? '' })}
        confirmLabel={t('docs.delete')}
        t={t}
        onConfirm={() => {
          const d = confirmDelete
          setConfirmDelete(null)
          if (d) void run('delete', d, () => window.api.deleteDocument(d.id))
        }}
        onCancel={() => setConfirmDelete(null)}
      >
        <p className="hint">{t('docs.deleteConfirm.body')}</p>
      </ConfirmDialog>

      {/* #90: the encryption-boundary warning gates the original-file export — shown BEFORE
          the native save dialog on every platform (the review-export §24.3 posture; the same
          copy also rides the dialog `message` on macOS). */}
      <ConfirmDialog
        open={confirmExportOriginal != null}
        title={t('docs.exportOriginalConfirm.title')}
        confirmLabel={t('docs.exportOriginal')}
        t={t}
        onConfirm={() => {
          const d = confirmExportOriginal
          setConfirmExportOriginal(null)
          if (d) void onExportOriginal(d)
        }}
        onCancel={() => setConfirmExportOriginal(null)}
      >
        <p className="hint">{t('docs.exportOriginal.warning')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmBulkDelete}
        title={tCount('docs.bulk.deleteConfirm.title', selected.size)}
        confirmLabel={t('docs.bulk.delete')}
        t={t}
        onConfirm={() => {
          setConfirmBulkDelete(false)
          void onBulkDelete()
        }}
        onCancel={() => setConfirmBulkDelete(false)}
      >
        <p className="hint">{t('docs.bulk.deleteConfirm.body')}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmReindexAll !== null}
        title={
          // tCount — "Retry 1 failed documents?" was the common single-failure case (CODE-8).
          confirmReindexAll?.kind === 'failed'
            ? tCount('docs.retryAllConfirm.title', confirmReindexAll.docs.length)
            : tCount('docs.reindexAllConfirm.title', confirmReindexAll?.docs.length ?? 0)
        }
        confirmLabel={
          confirmReindexAll?.kind === 'failed'
            ? t('docs.retryAllConfirm.confirm')
            : t('docs.reindexAllConfirm.confirm')
        }
        t={t}
        onConfirm={() => {
          const target = confirmReindexAll?.docs ?? []
          setConfirmReindexAll(null)
          void onReindexAll(target)
        }}
        onCancel={() => setConfirmReindexAll(null)}
      >
        <p className="hint">
          {confirmReindexAll?.kind === 'failed'
            ? t('docs.retryAllConfirm.body')
            : t('docs.reindexAllConfirm.body')}
        </p>
      </ConfirmDialog>

      {ocrInstall.status && (
        <OcrInstallDialog
          open={ocrDialogOpen}
          status={ocrInstall.status}
          downloadsEnabled={ocrInstall.downloadsEnabled}
          blockedReason={ocrInstall.blockedReason}
          onConfirm={() => {
            setOcrDialogOpen(false)
            void ocrInstall.start()
          }}
          onCancel={() => setOcrDialogOpen(false)}
          lang={lang}
          t={t}
        />
      )}

      {translateDoc && (
        <Modal
          open
          title={t('docs.translateModal.title', { title: translateDoc.title })}
          ariaLabel={t('docs.translateModal.aria', { title: translateDoc.title })}
          onClose={() => setTranslateDoc(null)}
          t={t}
        >
          <p className="hint" style={{ marginTop: 0 }}>
            {t('docs.translateModal.hint')}
          </p>
          {/* Source + target selects (TG-3, plan D5): native-name labels, untranslated by
              design (the Settings language-picker precedent). TranslateGemma needs an
              explicit source — there is no auto-detect. */}
          <div className="actions" style={{ alignItems: 'center' }}>
            <label>
              {t('docs.translateModal.from')}{' '}
              <select
                className="select"
                aria-label={t('docs.translateModal.from')}
                value={translateChoice.sourceLang}
                onChange={(e) =>
                  setTranslateChoice((c) => ({
                    ...c,
                    sourceLang: e.target.value as TranslationSourceLang
                  }))
                }
              >
                {TRANSLATION_LANGUAGE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {TRANSLATION_NATIVE_NAMES[code]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('docs.translateModal.to')}{' '}
              <select
                className="select"
                aria-label={t('docs.translateModal.to')}
                value={translateChoice.targetLang}
                onChange={(e) =>
                  setTranslateChoice((c) => ({
                    ...c,
                    targetLang: e.target.value as TranslationTargetLang
                  }))
                }
              >
                {TRANSLATION_LANGUAGE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {TRANSLATION_NATIVE_NAMES[code]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {translateChoice.sourceLang === translateChoice.targetLang && (
            <p className="hint">{t('docs.translateModal.sameLang')}</p>
          )}
          <div className="actions">
            <Button
              variant="primary"
              disabled={translateChoice.sourceLang === translateChoice.targetLang}
              onClick={() =>
                void onTranslate(
                  translateDoc,
                  translateChoice.sourceLang,
                  translateChoice.targetLang
                )
              }
            >
              {t('docs.translateModal.start')}
            </Button>
            <Button onClick={() => setTranslateDoc(null)}>{t('docs.cancel')}</Button>
          </div>
        </Modal>
      )}

      {preview && (
        <PreviewModal
          preview={preview}
          ocr={previewDoc?.ocr ?? null}
          documentPages={previewDoc?.scannedPages?.pageCount}
          summary={previewDoc?.summary ?? null}
          treeReady={previewDoc?.treeStatus === 'ready'}
          originLine={previewDoc ? provenanceLine(previewDoc, sourcesById, t) : null}
          regenerateDisabled={busy !== null || activeTask !== null}
          onLoadMore={onPreviewLoadMore}
          onRegenerate={() => {
            setPreview(null)
            if (previewDoc) void onSummarize(previewDoc)
          }}
          onSelectTier={(tier) => {
            setPreview(null)
            if (previewDoc) void onSummarizeTier(previewDoc, tier)
          }}
          onReadAgain={
            previewDoc?.ocr && ocrAvailable && activeTask === null && busy === null
              ? () => {
                  setPreview(null)
                  // #574: a photo is read again by a re-index; a scan by the OCR task.
                  void (isPhotoDocument(previewDoc.mimeType)
                    ? run('reindex', previewDoc, () => window.api.reindexDocument(previewDoc.id))
                    : onMakeSearchable(previewDoc))
                }
              : undefined
          }
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  )
}
