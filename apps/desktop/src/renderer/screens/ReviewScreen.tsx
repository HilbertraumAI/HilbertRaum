import { memo, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import type { EvidenceReviewDetail, EvidenceReviewItem } from '@shared/types'
import { AssistantMarkdown } from '../chat/AssistantMarkdownLazy'
import { ArticleModal, type ArticleTarget } from '../chat/ArticleModal'
import { Button, ConfirmDialog, ErrorRegion, Modal, useToast } from '../components'
import { formatCitationLabel, localizeServerCopy } from '../lib/displayMap'
import { useEventCallback } from '../lib/useEventCallback'
import {
  acknowledgeReviewFreshness,
  addReviewSelection,
  bulkClearDecisions,
  bulkMarkHeadingsNotApplicable,
  bulkMarkUndecidedFollowUp,
  deleteReviewSelection,
  discardAndSwitch,
  editReviewHead,
  editReviewItem,
  flushReviewSession,
  getReviewSessionSnapshot,
  hasEditsAfterFailedSave,
  linkEvidence,
  markReviewReady,
  openReviewSession,
  reopenReview,
  retryBlockedSwitch,
  retryReviewSave,
  subscribeReviewSession,
  unlinkEvidence,
  type ReviewHandoffTarget
} from '../lib/reviewSession'
import { DecisionControl } from '../review/DecisionControl'
import { EvidencePane, evidencePaneMode, type EvidencePaneMode } from '../review/EvidencePane'
import { ReviewSummaryView } from '../review/ReviewSummaryView'
import { SourceContextModal } from '../review/SourceContextModal'
import { useT, type I18n } from '../i18n'

// The evidence-review workspace (EP-1 plan §7.3, spec §10/§11): a dedicated full-window
// screen — NOT in the nav rail, reachable only through App's handoff slot — where a user
// reviews one persisted answer against its FROZEN source snapshots. Everything renders
// from `EvidenceReviewDetail` (the snapshot), never the live message; opening and
// operating the screen performs ZERO model-runtime and ZERO network activity (spec
// FR-2/FR-12) — every call on this surface is local: the `evidence:*` SQLite round trips,
// the offline article read (`packs:getArticle`, "Open article") and the clipboard copy of
// a recorded hash.
//
// Layout (spec §11.1): two panes — answer (immutable snapshot text via AssistantMarkdown,
// item boundaries, decision chips, notes) and evidence (source cards + honesty captions).
// On narrow windows the evidence pane becomes a Modal drawer opened from the selected
// item (`Modal width='wide'`; focus-return is Radix's built-in `useReturnFocus`).
// The rail's app-wide Local/Offline indicator already shows on this screen — §11.2's
// header indicator is deliberately NOT duplicated (design-guidelines §12.1 #2: ONE
// ambient privacy signal, no per-screen copies).

/** The evidence pane collapses to a drawer below this width (spec §11.1). */
const NARROW_QUERY = '(max-width: 980px)'

function subscribeNarrow(onChange: () => void): () => void {
  const mq = window.matchMedia?.(NARROW_QUERY)
  if (!mq) return () => {}
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

function readNarrow(): boolean {
  return window.matchMedia?.(NARROW_QUERY)?.matches ?? false
}

export function ReviewScreen({
  handoff,
  onNavigate,
  onBackToConversation
}: {
  handoff: ReviewHandoffTarget
  onNavigate: (target: string) => void
  /**
   * P5 (plan §10): "Back to chat" returns to the ORIGINATING conversation — the review row
   * carries its conversationId. Optional: absent (or no detail loaded, e.g. the not-found
   * state) falls back to plain chat navigation.
   */
  onBackToConversation?: (conversationId: string) => void
}): JSX.Element {
  const { t, tCount, lang } = useT()
  const session = useSyncExternalStore(subscribeReviewSession, getReviewSessionSnapshot)
  const narrow = useSyncExternalStore(subscribeNarrow, readNarrow)
  const showToast = useToast()
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [questionOpen, setQuestionOpen] = useState(false)
  const [renameDraft, setRenameDraft] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  /** P4 (D-5): the snapshot key whose source-in-context modal is open; null = closed. */
  const [contextKey, setContextKey] = useState<string | null>(null)
  /**
   * #301 P6 (plan §9.23 (c)2): the archive article the reviewer asked to read; null = closed.
   * Built from the FROZEN snapshot's own locator — the review never consults the live registry,
   * so a renamed pack still opens (`packs:getArticle` resolves by archive UUID) and a deleted or
   * unplugged one yields the viewer's honest unavailable state.
   */
  const [articleTarget, setArticleTarget] = useState<ArticleTarget | null>(null)
  const questionId = useId()

  useEffect(() => {
    void openReviewSession(handoff)
  }, [handoff])

  // AUD-10: leaving narrow mode closes the drawer for good. The drawer only RENDERS while
  // `narrow && drawerOpen`, so widening the window merely hides it — `drawerOpen` stays
  // true, and the next narrowing (a Windows snap is enough) re-opens a modal the user never
  // asked for, trapping focus inside it. Reset the flag when the layout leaves narrow mode.
  useEffect(() => {
    if (!narrow) setDrawerOpen(false)
  }, [narrow])

  // Flush on screen exit (plan §7.5): unmount here = in-app navigation while the vault is
  // still unlocked. The LOCK path flushes earlier — App.lockNow awaits the flush BEFORE
  // `lockWorkspace()` and then purges the store (lockPurge.ts).
  useEffect(() => {
    return () => {
      void flushReviewSession()
    }
  }, [])

  const detail = session.detail
  const selectedItem = detail?.items.find((i) => i.id === selectedItemId) ?? null

  // DOC-2 (frontend audit 2026-08-09, #142): stable-identity row handlers so the memoized
  // ReviewItemRow below isn't busted by fresh closures on every keystroke (the DocRow recipe).
  const onSelectItem = useEventCallback((id: string) => setSelectedItemId(id))
  const onOpenDrawerFor = useEventCallback((id: string) => {
    setSelectedItemId(id)
    setDrawerOpen(true)
  })

  // P5: back returns to the conversation this review came from (the named P2 UX debt) —
  // the fallback (no wiring, or nothing loaded) stays the P2 letter, chat home.
  function handleBack(): void {
    const conversationId = detail?.conversationId
    if (conversationId && onBackToConversation) onBackToConversation(conversationId)
    else onNavigate('chat')
  }

  async function handleMarkReady(): Promise<void> {
    setActionBusy(true)
    try {
      const result = await markReviewReady()
      if (result.outcome === 'ready') showToast(t('review.toast.ready'))
      // 'ineligible' needs no banner: main's authoritative gate landed in the detail and
      // the summary's "N of M decided" hint says why (never rendered as a failure).
    } finally {
      setActionBusy(false)
    }
  }

  async function handleReopen(): Promise<void> {
    setActionBusy(true)
    try {
      await reopenReview()
    } finally {
      setActionBusy(false)
    }
  }

  function commitRename(): void {
    if (renameDraft != null) {
      const next = renameDraft.trim()
      // The service ignores empty renames (a review is never unnamed) — mirror it here.
      if (next.length > 0 && next !== detail?.title) editReviewHead({ title: next })
    }
    setRenameDraft(null)
  }

  // Before the open effect has produced either a detail or an error (first frame, and
  // while the load runs) the screen is loading — never a flash of "not found".
  if (session.loading || (!detail && !session.openError)) {
    return (
      <div className="screen review-screen" aria-busy="true">
        <p className="hint">{t('review.loading')}</p>
      </div>
    )
  }

  if (session.openError || !detail) {
    const blocked = session.openError?.kind === 'unsaved' ? session.openError : null
    return (
      <div className="screen review-screen">
        <div className="card">
          {blocked ? (
            <BlockedSwitchCard
              title={localizeServerCopy(t, blocked.title)}
              error={
                session.saveState === 'error'
                  ? session.saveError != null
                    ? localizeServerCopy(t, session.saveError)
                    : t('review.autosave.error')
                  : null
              }
              resolved={session.saveState === 'saved' && sameTarget(blocked.target, handoff)}
              onBack={() => onNavigate('chat')}
              t={t}
            />
          ) : (
            <>
              {session.openError?.kind === 'failed' ? (
                // #807: what happened in the interface language, then the failed call's own message (a locked
                // workspace, a read error, SQLite's words) as the detail.
                <>
                  <p className="hint">{t('review.openFailed')}</p>
                  <p className="hint">{localizeServerCopy(t, session.openError.message)}</p>
                </>
              ) : (
                <p className="hint">{t('review.notFound')}</p>
              )}
              <Button onClick={() => onNavigate('chat')}>‹ {t('review.back')}</Button>
            </>
          )}
        </div>
      </div>
    )
  }

  const paneMode = evidencePaneMode(detail.coverageSnapshot)
  const followUps = detail.items.filter((i) => i.decision === 'follow_up').length
  // Ready = read-only for ITEM-LEVEL editing (FIX-1, spec §18.4): decisions, notes, links
  // and bulk actions disable (main refuses their writes too); head edits (rename, reviewer
  // label, general note) and the summary's Reopen stay live. Also while Mark ready's call is
  // with main (#889 G-4, `finishing`): the store refuses item edits then, and the screen shows
  // it. The "Marked ready" hint below waits for the real status. Only READY hides the selection
  // composer and the Bulk actions row; during the call they stay mounted, disabled (review
  // round 3), so an open composer keeps its range and nothing moves when main says "not yet".
  const ready = detail.status === 'ready'
  const readOnly = ready || session.finishing
  // P4: the freshness UI renders EXCLUSIVELY from the store's refresh result (write-path
  // returns carry a constant-false overlay and must never hide a real warning).
  const freshness = session.freshness

  const evidencePane = (
    <EvidencePane
      sources={detail.sources}
      coverage={detail.coverageSnapshot}
      selectedItem={selectedItem}
      selectedItemNumber={
        selectedItem ? detail.items.findIndex((i) => i.id === selectedItem.id) + 1 : null
      }
      readOnly={readOnly}
      freshness={freshness}
      onLink={(itemId, key) => void linkEvidence(itemId, key, null)}
      onUnlink={(itemId, key) => void unlinkEvidence(itemId, key)}
      onSetRelation={(itemId, key, relation) => void linkEvidence(itemId, key, relation)}
      onOpenContext={(key) => setContextKey(key)}
      onOpenArticle={(s) =>
        setArticleTarget(
          s.packId && s.articlePath
            ? { packId: s.packId, articlePath: s.articlePath, archiveTitle: s.archiveTitle }
            : null
        )
      }
      t={t}
      tCount={tCount}
    />
  )

  return (
    <div className="screen review-screen">
      <div className="review-head">
        <Button size="sm" variant="ghost" className="review-back" onClick={handleBack}>
          ‹ {t('review.back')}
        </Button>
        {renameDraft == null ? (
          <>
            {/* The default title is persist-canonical English ('Evidence review') — the
                display map localizes it; a user-set title passes through verbatim. */}
            <h1 className="review-title">{localizeServerCopy(t, detail.title)}</h1>
            <Button size="sm" variant="ghost" onClick={() => setRenameDraft(detail.title)}>
              {t('review.rename')}
            </Button>
          </>
        ) : (
          <>
            {/* Renaming edits the RAW stored title (canonical, not the localized display)
                so a kept default stays canonical across languages. */}
            <input
              className="review-rename-input"
              aria-label={t('review.rename.label')}
              value={renameDraft}
              autoFocus
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename()
                if (e.key === 'Escape') setRenameDraft(null)
              }}
            />
            <Button size="sm" onClick={commitRename}>
              {t('review.rename.save')}
            </Button>
          </>
        )}
        <span className="review-status-chip">
          <span aria-hidden="true">{detail.status === 'ready' ? '✓' : '○'}</span>{' '}
          {t(detail.status === 'ready' ? 'review.status.ready' : 'review.status.draft')}
        </span>
        {/* P4 (spec §18.4): Outdated is an ADDITIONAL chip — the Draft/Ready fact stays
            visible (outdated never erases completion). Text + glyph, never color-only. */}
        {freshness?.outdated && (
          <span className="review-status-chip review-outdated-chip">
            <span aria-hidden="true">⚠</span> {t('review.status.outdated')}
          </span>
        )}
        {/* FIX-1: the quiet "why is everything disabled" line next to the chip. */}
        {detail.status === 'ready' && (
          <span className="hint review-readonly-hint">{t('review.readonlyHint')}</span>
        )}
        <SaveStateLine state={session.saveState} error={session.saveError} t={t} />
      </div>

      {/* P4 Outdated banner (spec §15.5/§21.3): names the drift, keeps the §21.3 options
          visible, and carries the acknowledge action. It never blocks reading or editing —
          only export waits for the acknowledge (§28.6). It appears async after the freshness
          check lands, so the role=status REGION is mounted empty with the review and only the
          banner inside it appears (#837, design-guidelines §6 M-U1: a region that first appears
          already holding its text is missed by some screen readers); nothing inside it carries
          a live role. The fact list includes NEWLY-missing sources
          (fix round FIX-5): a new deletion lapses a prior acknowledge by adding a drift
          fact, so the re-demand must NAME that fact — even though deletion alone never
          opens this banner (it does not flip outdated). Creation-missing sources are not
          drift and stay off the list (their badge lives on the card). */}
      <div className="review-outdated-region" role="status">
      {freshness?.outdated && (
        <div className="review-outdated-banner">
          <p className="review-outdated-title">
            <span aria-hidden="true">⚠</span> <strong>{t('review.outdated.title')}</strong>
          </p>
          <ul className="review-outdated-facts">
            {freshness.answerState === 'changed' && <li>{t('review.outdated.answerChanged')}</li>}
            {freshness.coverageState === 'changed' && (
              <li>{t('review.outdated.coverageChanged')}</li>
            )}
            {(freshness.sources ?? []).filter((s) => s.state === 'changed').length > 0 && (
              <li>
                {tCount(
                  'review.outdated.sourcesChanged',
                  (freshness.sources ?? []).filter((s) => s.state === 'changed').length
                )}
              </li>
            )}
            {countMissingNow(freshness, detail) > 0 && (
              <li>{tCount('review.summary.sourcesMissingNow', countMissingNow(freshness, detail))}</li>
            )}
          </ul>
          <p className="hint">{t('review.outdated.keepNote')}</p>
          {freshness.acknowledgedAt ? (
            <p className="hint review-outdated-acked">
              <span aria-hidden="true">✓</span>{' '}
              {t('review.outdated.acknowledgedAt', {
                date: formatFreshnessDate(freshness.acknowledgedAt, lang)
              })}
            </p>
          ) : (
            <Button size="sm" onClick={() => void acknowledgeReviewFreshness()}>
              {t('review.outdated.acknowledge')}
            </Button>
          )}
        </div>
      )}
      </div>

      <div className={narrow ? 'review-panes narrow' : 'review-panes'}>
        <div className="review-answer-pane" role="region" aria-label={t('review.answerPane.aria')}>
          {detail.questionSnapshot !== '' && (
            <div className="review-question">
              <button
                type="button"
                className="sources-toggle"
                id={`${questionId}-toggle`}
                aria-expanded={questionOpen}
                aria-controls={`${questionId}-region`}
                onClick={() => setQuestionOpen((v) => !v)}
              >
                <span aria-hidden="true">{questionOpen ? '▾' : '▸'}</span>{' '}
                {t('review.question.toggle')}
              </button>
              {questionOpen && (
                <div
                  className="review-question-text"
                  id={`${questionId}-region`}
                  role="region"
                  aria-labelledby={`${questionId}-toggle`}
                >
                  {detail.questionSnapshot}
                </div>
              )}
            </div>
          )}

          {/* Bulk actions hide entirely while ready (FIX-1) — every one of them is an
              item-level write the main side now refuses — and are disabled while Mark ready's
              call is with main. */}
          {!ready && (
          <div className="review-bulk-row">
            {/* Conservative bulk actions ONLY (spec §14.4) — there is deliberately no
                "mark all supported" anywhere on this screen (tested). Disabled, not hidden, while
                an edit a failed write left unsaved is waiting (#837 — the store's own refusal
                condition, `hasEditsAfterFailedSave`); the visible error line with its Try again
                is the explanation. Other errors leave nothing queued and block nothing.
                Read from the store's module state, not the snapshot: the snapshot changes
                whenever this answer can turn from false to true (a failed write sets
                saveState 'error' as it re-queues), and a stale true while a retry writes only
                keeps the trigger disabled until that write settles and notifies. Also disabled
                while a sweep runs (`bulkRunning`, review round 4): one sweep at a time. */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger
                asChild
                disabled={readOnly || session.bulkRunning || hasEditsAfterFailedSave()}
              >
                <Button size="sm">{t('review.bulk.menu')} ▾</Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="menu" align="start" sideOffset={4}>
                  <DropdownMenu.Item
                    className="menu-item"
                    onSelect={() => void bulkMarkHeadingsNotApplicable()}
                  >
                    {t('review.bulk.headingsNa')}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    className="menu-item"
                    onSelect={() => void bulkMarkUndecidedFollowUp()}
                  >
                    {t('review.bulk.followUp')}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item className="menu-item" onSelect={() => setConfirmClear(true)}>
                    {t('review.bulk.clear')}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
          )}

          <ol className="review-items">
            {/* DOC-2 (#142): rows are memoized — `applyItemLocally` preserves the identity of
                untouched items and `sources` rides the same detail spread, so a note keystroke
                re-renders ONLY its own row instead of every row (+ its snapshot localization). */}
            {detail.items.map((item, index) => (
              <ReviewItemRow
                key={item.id}
                item={item}
                index={index}
                sources={detail.sources}
                paneMode={paneMode}
                selected={selectedItemId === item.id}
                onSelect={onSelectItem}
                narrow={narrow}
                ready={ready}
                readOnly={readOnly}
                onOpenDrawer={onOpenDrawerFor}
                t={t}
              />
            ))}
          </ol>
        </div>

        {!narrow && <aside className="review-evidence-pane">{evidencePane}</aside>}
      </div>

      <footer className="review-foot">
        <span className="review-progress">
          {t('review.progress', {
            decided: detail.gate.decidedTotal,
            required: detail.gate.requiredTotal
          })}
        </span>
        {followUps > 0 && (
          <span className="hint">{tCount('review.progress.followUps', followUps)}</span>
        )}
        {detail.generationSnapshot?.answerTruncated === true && (
          <span className="hint review-truncated">
            <span aria-hidden="true">⚠</span> {t('review.summary.truncated')}
          </span>
        )}
        {detail.generationSnapshot?.answerEndedEarly != null && (
          <span className="hint review-truncated">
            <span aria-hidden="true">⚠</span>{' '}
            {t(`review.summary.stopped.${detail.generationSnapshot.answerEndedEarly}`)}
          </span>
        )}
        <span className="review-foot-spacer" />
        <Button variant="primary" onClick={() => setSummaryOpen(true)}>
          {t('review.footer.summary')}
        </Button>
      </footer>

      {/* Narrow-window evidence drawer (spec §11.1): the existing Modal is the drawer —
          focus trap + Esc + focus-return to the opening "View evidence" button come from
          Radix (Dialog.tsx useReturnFocus). */}
      <Modal
        open={narrow && drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={t('review.evidence.title')}
        width="wide"
        t={t}
      >
        {evidencePane}
      </Modal>

      <Modal
        open={summaryOpen}
        onClose={() => setSummaryOpen(false)}
        title={t('review.footer.summary')}
        width="wide"
        t={t}
      >
        <ReviewSummaryView
          detail={detail}
          freshness={freshness}
          onEditHead={editReviewHead}
          onMarkReady={() => void handleMarkReady()}
          onReopen={() => void handleReopen()}
          onAcknowledge={() => void acknowledgeReviewFreshness()}
          busy={actionBusy}
          t={t}
          tCount={tCount}
          lang={lang}
        />
      </Modal>

      {/* P4 (D-5): source-in-context — main-side resolution from the review's own
          snapshot; the modal fetches on open and highlights the persisted excerpt. */}
      <SourceContextModal
        open={contextKey != null}
        reviewId={detail.id}
        sourceKey={contextKey}
        onClose={() => setContextKey(null)}
        t={t}
      />

      {/* #301 P6 (plan §9.23 (c)2): the SAME offline article viewer the chat uses, mounted
          beside the source-in-context modal. It reads through `packs:getArticle` with the
          frozen snapshot's pack id + article path; a removed / disabled / unplugged pack
          resolves to null and the viewer says so — the review itself never changes. No save
          action here (#340 Tier-2): a review is a read-only surface whose bridge is evidence-only;
          saving an article to the documents is the chat viewer's job. */}
      <ArticleModal target={articleTarget} onClose={() => setArticleTarget(null)} canSave={false} />

      <ConfirmDialog
        open={confirmClear}
        title={t('review.bulk.clearConfirmTitle')}
        confirmLabel={t('review.bulk.clearConfirm')}
        t={t}
        onConfirm={() => {
          void bulkClearDecisions()
          setConfirmClear(false)
        }}
        onCancel={() => setConfirmClear(false)}
      >
        <p>{t('review.bulk.clearConfirmBody')}</p>
      </ConfirmDialog>
    </div>
  )
}

/**
 * #837: the card shown in place of a review whose switch was refused — the review the store
 * still holds has edits a failed write left unsaved. Names it and offers the three ways on:
 * Try again (the switch goes ahead once they are saved), Discard changes and open (the user's
 * explicit choice to drop them), Back. design-guidelines §11.12.
 *
 * Focus (design-guidelines §6, WCAG 2.4.3; the WorkspaceGate step / PerformanceScreen restore
 * precedent): the click that led here left with the chat, and the card can replace the review
 * seconds later, so Try again takes focus when the card appears — the sentence is its
 * description, so a screen reader reads both — and again when a retry that failed ends (a
 * browser moves focus off a button while it is disabled). Both actions are disabled while one
 * runs: a retry can wait out a busy database for seconds; Back stays live.
 *
 * Review round 2: the card shows the save error (`error`: the text of the review's own error
 * line), so a Try again that fails again is visibly and audibly a failure — it is part of Try
 * again's description. And the card never outlives its cause: when a later save succeeds
 * while it shows (`resolved`: the old screen's exit flush, a timer; only for the switch this
 * screen was opened for), nothing is left unsaved, so the card goes ahead with that switch.
 */
function BlockedSwitchCard({
  title,
  error,
  resolved,
  onBack,
  t
}: {
  title: string
  error: string | null
  resolved: boolean
  onBack: () => void
  t: I18n['t']
}): JSX.Element {
  const bodyId = useId()
  const errorId = useId()
  const retryRef = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!busy) retryRef.current?.focus()
  }, [busy])
  useEffect(() => {
    if (resolved && !busy) void run(retryBlockedSwitch)
  }, [resolved, busy])

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p id={bodyId}>{t('review.unsaved.body', { title })}</p>
      {error != null && (
        <p className="hint error" id={errorId}>
          {error}
        </p>
      )}
      <div className="actions">
        <Button
          ref={retryRef}
          variant="primary"
          disabled={busy}
          aria-describedby={error != null ? `${bodyId} ${errorId}` : bodyId}
          onClick={() => void run(retryBlockedSwitch)}
        >
          {t('review.autosave.retry')}
        </Button>
        <Button disabled={busy} onClick={() => void run(discardAndSwitch)}>
          {t('review.unsaved.discard')}
        </Button>
        <Button variant="ghost" onClick={onBack}>
          ‹ {t('review.back')}
        </Button>
      </div>
    </>
  )
}

/** Do two handoff targets name the same review request? */
function sameTarget(a: ReviewHandoffTarget, b: ReviewHandoffTarget): boolean {
  if ('reviewId' in a) return 'reviewId' in b && a.reviewId === b.reviewId
  return 'messageId' in b && a.messageId === b.messageId
}

/** NEWLY-missing sources in a freshness verdict: state 'missing' minus the ones already
 *  missing at creation (the same rule the summary + pack use — creation-missing is a
 *  recorded fact, not drift). */
function countMissingNow(
  freshness: { sources?: { key: string; state: string }[] },
  detail: EvidenceReviewDetail
): number {
  const missingAtCreation = new Set(
    detail.sources.filter((s) => s.availabilityAtCreation === 'missing').map((s) => s.key)
  )
  return (freshness.sources ?? []).filter(
    (s) => s.state === 'missing' && !missingAtCreation.has(s.key)
  ).length
}

/** Locale-aware acknowledge stamp (the ReviewSummaryView `formatWhen` idiom); raw string
 *  when unparseable — never an invented date. */
function formatFreshnessDate(iso: string, lang: I18n['lang']): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(lang, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
}

/**
 * Quiet auto-save status (guidelines §6 — labelled text, no bare spinner). Both live regions
 * are mounted EMPTY with the review and only their text changes (#837, the M-U1 rule): this
 * line used to be inserted already filled on the first edit, and to swap a status for an
 * alert on a failure, which some screen readers miss. "Saving… / Saved" is polite; a failure
 * is assertive and carries its Try again. Its region is ErrorBanner's, an alert only when the
 * review comes back with the failure in it: an empty role="alert" raised an empty alert each
 * time a review opened (#1093, #1137). Nothing inside either region carries a live role.
 */
function SaveStateLine({
  state,
  error,
  t
}: {
  state: 'idle' | 'pending' | 'saved' | 'error'
  error: string | null
  t: I18n['t']
}): JSX.Element {
  // #837 (review round 6): Try again is disabled while its retry runs, so a double click
  // cannot start a second retry over the first one's write (the store waits it out as well).
  const [retrying, setRetrying] = useState(false)
  async function retry(): Promise<void> {
    setRetrying(true)
    try {
      await retryReviewSave()
    } finally {
      setRetrying(false)
    }
  }
  return (
    <div className="review-save-state">
      <span role="status">
        {state === 'pending'
          ? t('review.autosave.saving')
          : state === 'saved'
            ? t('review.autosave.saved')
            : ''}
      </span>
      <ErrorRegion filled={state === 'error'}>
        {state === 'error' && (
          <span className="review-save-error">
            {/* #807: always the lead (what it means: not saved yet), then the failed call's own message, whose
                words (SQLite's "database is locked") don't say that, in any language. */}
            {t('review.autosave.error')}{' '}
            {error != null && <>{localizeServerCopy(t, error)} </>}
            {/* FIX-2d: retry re-flushes pending edits; with nothing pending (stale handle)
                it reconciles with the DB instead of no-oping forever. */}
            <button
              type="button"
              className="msg-action"
              disabled={retrying}
              onClick={() => void retry()}
            >
              {t('review.autosave.retry')}
            </button>
          </span>
        )}
      </ErrorRegion>
    </div>
  )
}

/**
 * One review item (spec §12): the frozen block text, its evidence-marker honesty note,
 * linked-evidence chips, the 6-value decision radio group, and the note field. Focusing
 * ANY control inside selects the item (keyboard parity with click — spec §28.10).
 *
 * DOC-2 (#142): memoized — the Review screen deliberately handles LONG answers, and every
 * note/label keystroke rebuilds `detail.items` (identity preserved for untouched items) —
 * without the memo each keystroke re-rendered every row and re-ran `localizeServerCopy`
 * over every immutable snapshot (the PERF-5/PF-7c class fixed for DocRow/TurnRow). Handlers
 * arrive as stable id-taking callbacks; `sources` rides the detail spread unchanged.
 */
const ReviewItemRow = memo(function ReviewItemRow({
  item,
  index,
  sources,
  paneMode,
  selected,
  onSelect,
  narrow,
  ready,
  readOnly,
  onOpenDrawer,
  t
}: {
  item: EvidenceReviewItem
  index: number
  sources: EvidenceReviewDetail['sources']
  paneMode: EvidencePaneMode
  selected: boolean
  onSelect: (itemId: string) => void
  narrow: boolean
  /** Ready review (FIX-1): the selection composer is hidden until reopened. */
  ready: boolean
  /** Ready, or Mark ready's call is with main (G-4): decision/note/unlink/selection controls disable. */
  readOnly: boolean
  onOpenDrawer: (itemId: string) => void
  t: I18n['t']
}): JSX.Element {
  const isSelection = item.kind === 'selection'
  // DOC-2: the snapshot never changes — localize it once per (t, snapshot), not per keystroke
  // in this row (the memo already spares the OTHER rows).
  const localizedSnapshot = useMemo(
    () => (isSelection ? '' : localizeServerCopy(t, item.textSnapshot)),
    [isSelection, t, item.textSnapshot]
  )
  const isHeading = !isSelection && item.blockKind === 'heading'
  // Honesty note (spec §10.3/§13.2/§13.3): whole-document items say DERIVED, never cited, and one
  // whose answer covers only the beginning says derived from sections (#1154);
  // an unmarked item in a citation-bearing answer says "no direct source marker" — which
  // must never be presented as "false". Headings stay quiet (they default Not applicable).
  // SELECTION items stay quiet too (P5): the "Reviewer text selection" tag frames them, and
  // the marker note keys are written for whole blocks — a carved slice may contain a marker
  // in its literal text, so "no direct source marker" could misstate it.
  const note =
    isHeading || isSelection
      ? null
      : paneMode === 'whole_doc'
        ? t('review.item.wholeDocDerived')
        : paneMode === 'beginning'
          ? t('review.item.sectionsDerived')
          : item.links.some((l) => l.origin === 'answer_marker')
            ? null
            : t('review.item.noMarker')
  return (
    <li
      className={selected ? 'review-item selected' : 'review-item'}
      aria-label={t('review.item.aria', { n: index + 1 })}
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(item.id)}
      onFocusCapture={() => onSelect(item.id)}
    >
      {isSelection ? (
        /* P5 (spec §12.1): a reviewer selection is the EXACT stored slice of its parent
           block's snapshot — rendered as plain text (a mid-markdown cut is not valid
           markdown; the pack renders it as plain text too), tagged, and deletable.
           Deleting never touches the parent block (kept as its own full item). */
        <>
          <div className="review-selection-head">
            <span className="review-selection-tag">{t('review.item.selectionTag')}</span>
            <button
              type="button"
              className="msg-action"
              disabled={readOnly}
              aria-label={`${t('review.selection.remove')} — ${t('review.item.aria', { n: index + 1 })}`}
              onClick={() => void deleteReviewSelection(item.id)}
            >
              {t('review.selection.remove')}
            </button>
          </div>
          <blockquote className="review-selection-text">{item.textSnapshot}</blockquote>
        </>
      ) : (
        <div className="review-item-text md">
          {/* The FROZEN snapshot slice — markers localize at render (D68), text never edits. */}
          <AssistantMarkdown text={localizedSnapshot} />
        </div>
      )}
      {note && <p className="hint review-item-note">{note}</p>}
      {/* P5: carve a passage out of this block as its own review item. Hidden while READY
          (the P4 handoff rule: the ready-guard refuses selection creation) and for
          selection items (selections don't nest); disabled, still mounted, while Mark
          ready's call is with main (an open composer keeps its range). */}
      {!isSelection && !ready && (
        <SelectionComposer item={item} index={index} disabled={readOnly} t={t} />
      )}
      {item.links.length > 0 && (
        <div className="review-item-links">
          {item.links.map((link) => {
            const source = sources.find((s) => s.key === link.evidenceKey)
            const marker =
              source?.kind === 'direct_excerpt' && source.machineLabel
                ? `[${formatCitationLabel(t, source.machineLabel)}] `
                : ''
            const title = source?.documentTitle ?? link.evidenceKey
            return (
              <span key={link.evidenceKey} className="review-item-link">
                {marker}
                {title}
                <span className="review-link-origin">
                  {' · '}
                  {t(link.origin === 'answer_marker' ? 'review.link.cited' : 'review.link.reviewer')}
                </span>
                <button
                  type="button"
                  className="chip-remove"
                  aria-label={t('common.labelValue', { label: t('review.link.remove'), value: title })}
                  disabled={readOnly}
                  onClick={() => void unlinkEvidence(item.id, link.evidenceKey)}
                >
                  ✕
                </button>
              </span>
            )
          })}
        </div>
      )}
      <DecisionControl
        value={item.decision}
        onChange={(decision) => editReviewItem(item.id, { decision })}
        t={t}
        disabled={readOnly}
      />
      <label className="review-note-label">
        <span className="hint">{t('review.item.noteLabel')}</span>
        <textarea
          className="review-note-input"
          rows={2}
          placeholder={t('review.item.notePlaceholder')}
          value={item.reviewerNote ?? ''}
          disabled={readOnly}
          onChange={(e) =>
            editReviewItem(item.id, {
              reviewerNote: e.target.value === '' ? null : e.target.value
            })
          }
        />
      </label>
      {narrow && (
        <Button size="sm" onClick={() => onOpenDrawer(item.id)}>
          {t('review.item.viewEvidence')}
        </Button>
      )}
    </li>
  )
})

/**
 * P5 — carve a reviewer selection out of one block item (spec §12.1 "Review separately",
 * plan §10). Offset-mapping strategy: the persisted offsets are UTF-16 code units into the
 * block's `textSnapshot`, and main REFUSES misaligned boundaries rather than clamping — so
 * the selection surface must yield offsets into the SOURCE text exactly. Mapping a DOM
 * selection back through `AssistantMarkdown`'s rendered output cannot do that reliably:
 * the rendered DOM drops markdown syntax, localizes `[S1]`→`[Q1]` (D68), rewrites math to
 * KaTeX output, and reflows soft breaks — the rendered text is NOT the stored text. So the
 * surface IS the stored text: a read-only <textarea> whose value is the snapshot verbatim.
 * Its native `selectionStart`/`selectionEnd` ARE UTF-16 code-unit offsets into that value —
 * exact by construction, and keyboard-selectable for free (Shift+arrows — the non-drag path,
 * WCAG 2.5.7). The hint says honestly that this shows the ORIGINAL, unformatted text.
 */
function SelectionComposer({
  item,
  index,
  disabled,
  t
}: {
  item: EvidenceReviewItem
  index: number
  /** Mark ready's call is with main (G-4): opening and Add are disabled; range and open state are kept. */
  disabled: boolean
  t: I18n['t']
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [range, setRange] = useState<{ start: number; end: number } | null>(null)
  const [refused, setRefused] = useState(false)
  const [busy, setBusy] = useState(false)
  const hintId = useId()
  const showToast = useToast()

  function readRange(el: HTMLTextAreaElement): void {
    const start = el.selectionStart
    const end = el.selectionEnd
    setRange(start != null && end != null && end > start ? { start, end } : null)
  }

  async function handleAdd(): Promise<void> {
    if (!range || busy || disabled) return
    setBusy(true)
    setRefused(false)
    try {
      const outcome = await addReviewSelection(item.blockKey, range.start, range.end)
      if (outcome === 'added') {
        // The composer stays OPEN (more selections from the same block are common), so
        // focus never lands in a removed subtree; the toast is the polite announcement.
        setRange(null)
        showToast(t('review.selection.added'))
      } else if (outcome === 'refused') {
        // The friendly hint (plan §10) — a refusal is a retry nudge, never an error state.
        setRefused(true)
      }
      // 'failed' surfaces through the header SaveStateLine (store sets saveState 'error').
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <div className="review-selection-actions">
        <button type="button" className="msg-action" disabled={disabled} onClick={() => setOpen(true)}>
          {t('review.selection.start')}
        </button>
      </div>
    )
  }
  return (
    <div className="review-selection-composer">
      <p className="hint" id={hintId}>
        {t('review.selection.hint')}
      </p>
      <textarea
        className="review-select-surface"
        readOnly
        value={item.textSnapshot}
        rows={Math.min(10, Math.max(3, item.textSnapshot.split('\n').length))}
        aria-label={t('review.selection.surfaceAria', { n: index + 1 })}
        aria-describedby={hintId}
        onSelect={(e) => readRange(e.currentTarget)}
      />
      <div className="review-selection-actions">
        <Button size="sm" disabled={range == null || busy || disabled} onClick={() => void handleAdd()}>
          {t('review.selection.add')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setOpen(false)
            setRange(null)
            setRefused(false)
          }}
        >
          {t('review.selection.close')}
        </Button>
      </div>
      {/* Persistent live region (review FIX-5a): mounted EMPTY with the composer and
          filled on refusal — text changing inside an existing region announces reliably;
          a region that first appears WITH content is missed by some screen readers. */}
      <p className="hint review-selection-refused" role="status">
        {refused ? t('review.selection.refused') : ''}
      </p>
    </div>
  )
}
