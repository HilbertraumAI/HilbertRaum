import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Button, EmptyState, ErrorBanner, FileDropZone, Icon, useToast } from '../components'
import { AssistantMarkdown, StreamAnnouncer } from '../chat'
import {
  acknowledgeError,
  adoptActiveJob,
  getTranslateSession,
  initialTranslateChoice,
  stopActive,
  subscribeTranslateSession,
  translate as runTranslate
} from '../lib/translateSession'
import {
  adoptActiveFileTranslation,
  cancelFileTranslation,
  getFileTranslate,
  resetFileTranslation,
  subscribeFileTranslate,
  translateDroppedFiles,
  translatePickedFile,
  type FileTranslateErrorCode
} from '../lib/fileTranslateSession'
import { classifyServerCopy, localizeServerCopy } from '../lib/displayMap'
import { useT } from '../i18n'
import type { MessageKey } from '@shared/i18n'
import { translationRanOnProcessor } from '@shared/runtime-status'
import {
  TRANSLATION_LANGUAGE_CODES,
  TRANSLATION_NATIVE_NAMES,
  type TranslateErrorCode,
  type TranslationDeviceStatus,
  type TranslationSourceLang,
  type TranslationTargetLang
} from '@shared/types'

// Translate screen (TranslateGemma wave, plan §2 D6/D7). Type text OR drop/choose a document, pick
// source + target languages, and get a local TranslateGemma translation into ONE output panel with
// ONE busy state. Everything stays local; the live text is transient (nothing persisted).
//
// Two paths, reconciled here:
//  - TEXT (TG-4): a streamed live translation on the `translateSession` module store — survives
//    navigation, per-token render, no numeric progress.
//  - DOCUMENT (TG-5, plan §2 D7): a dropped/picked file rides the EXISTING translation doc-task via
//    the `fileTranslateSession` store (import as Temporary → doc-task → materialized Markdown), with
//    coarse window-count progress and Export / "Show in Documents" actions.
//
// The two are one-at-a-time (D9 lane): the SCREEN's single `busy` disables BOTH triggers while
// either runs, and each path resets the other on start, so at most one session is non-idle. Panel
// OWNERSHIP therefore reduces to "file if the file session is non-idle, else text" — remount-safe
// (no component-local flag) because the module stores hold the state.

// A UI-only "same language" guard joins the backend error codes the banner can show.
type ClientTranslateError = TranslateErrorCode | 'sameLang'

// Codes → friendly banner copy. `noModel` normally shows the availability EmptyState instead (this
// is the rare mid-session-uninstall backstop); `cancelled` is a user action, never a banner.
const ERR_KEY: Partial<Record<ClientTranslateError, MessageKey>> = {
  noModel: 'translate.err.noModel',
  badRequest: 'translate.err.badRequest',
  busy: 'translate.err.busy',
  docTaskBusy: 'translate.err.docTaskBusy',
  runtimeFailed: 'translate.err.runtimeFailed',
  startFailed: 'translate.err.startFailed',
  // #530: the OS refused to start the engine program — not a memory problem.
  engineCannotRun: 'translate.err.engineCannotRun',
  // #913: a check found the model's file damaged — download it again, not a memory problem either.
  modelDamaged: 'translate.err.modelDamaged',
  // #1012: an engine file could not be read just now — try again in a minute (the engines' own notice).
  filesUnreadable: 'main.engine.filesUnreadable',
  // #1102: the same for the model's own file (the chat model's sentence).
  modelFileHeld: 'main.models.fileHeld',
  empty: 'translate.err.empty',
  sameLang: 'translate.err.sameLang',
  tooLong: 'translate.err.tooLong'
}

// File-path error CODES → friendly copy (a backend-provided friendly MESSAGE shows verbatim instead).
const FILE_ERR_KEY: Record<FileTranslateErrorCode, MessageKey> = {
  multiDrop: 'translate.file.err.multiDrop',
  noPath: 'translate.file.err.noPath',
  unsupported: 'translate.file.err.unsupported',
  scanned: 'translate.file.err.scanned',
  importFailed: 'translate.file.err.importFailed',
  docTaskBusy: 'translate.err.docTaskBusy',
  runtimeFailed: 'translate.file.err.runtimeFailed'
}

/** "3" / "3–4" / "3–4, 7" — the {pages} value for the #58 gap warning (en-dash, like the
 *  in-document range notice). */
function formatPageRanges(ranges: Array<{ from: number; to: number }>): string {
  return ranges.map((r) => (r.from === r.to ? String(r.from) : `${r.from}–${r.to}`)).join(', ')
}

/** Total missing pages across the ranges — drives the one/other plural of the gap warning. */
function countMissingPages(ranges: Array<{ from: number; to: number }>): number {
  return ranges.reduce((sum, r) => sum + (r.to - r.from + 1), 0)
}

export function TranslateScreen({
  onNavigate
}: {
  onNavigate: (target: string) => void
}): JSX.Element {
  const { t, tCount, lang } = useT()
  const showToast = useToast()
  // null while the first availability read is in flight (a calm placeholder, never a spinner).
  const [available, setAvailable] = useState<boolean | null>(null)
  // The sidecar's last cold-start device outcome (issue #42 reopen) — null before its first
  // start this session. Drives the muted #36-style device hint below the language bar.
  const [device, setDevice] = useState<TranslationDeviceStatus | null>(null)
  const [input, setInput] = useState('')
  // Source+target start from the session's last choice, else the UI-language default — the one rule
  // the Documents translate modal opens on too (DOC-7).
  const [choice, setChoice] = useState(() => initialTranslateChoice(lang))
  const [screenError, setScreenError] = useState<ClientTranslateError | null>(null)

  // The active TEXT translation (streamed output) lives in the module store so it survives
  // navigating away and back (it keeps streaming there).
  const { output, state, error, translating } = useSyncExternalStore(
    subscribeTranslateSession,
    getTranslateSession
  )
  // The active DOCUMENT translation (import → doc-task → materialized Markdown) lives in its own
  // module store, likewise navigation-surviving.
  const fileTx = useSyncExternalStore(subscribeFileTranslate, getFileTranslate)

  // The file session owns the panel whenever it is non-idle; otherwise the text session does.
  const fileActive = fileTx.state !== 'idle'
  // ONE busy state across both paths (drives the Stop button + disables BOTH triggers).
  const busy = translating || fileTx.busy

  const checkStatus = useCallback(async (): Promise<void> => {
    try {
      const st = await window.api?.getAppStatus?.()
      if (st) {
        setAvailable(st.translationAvailable)
        // Issue #42 reopen: the device hint. `?? null` keeps a partial bridge (older status
        // shape without the field) rendering no hint rather than crashing.
        setDevice(st.translationDevice ?? null)
      }
    } catch {
      // No status (partial bridge) → calm unavailable, never a crash.
      setAvailable(false)
    }
  }, [])

  // Availability on mount; re-check on focus (the model may have been installed on the AI Model
  // screen and the user navigated back). Issue #40: a completed in-app download now RE-RUNS the
  // translation selector in main (`AppContext.onModelInstalled`), so the mount/focus re-read here
  // is what makes a mid-session install show up without a restart — and it keeps the flag honest
  // across a lock/unlock.
  useEffect(() => {
    void checkStatus()
    const onFocus = (): void => void checkStatus()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [checkStatus])

  // Remount recovery after a full renderer reload: re-adopt a still-running job from main — the
  // TEXT view job AND (FA-3 / F-3) the DOCUMENT translation doc-task, which previously came back
  // idle (no progress/Stop/result) while the task ran on invisibly. Each is a no-op when the store
  // already holds one (navigate-away kept it alive) or nothing of its kind is running; the D9 lane
  // means at most one is ever live, and the file adopt yields to a live text job, so they can't
  // both claim the panel.
  useEffect(() => {
    void adoptActiveJob()
    void adoptActiveFileTranslation()
  }, [])

  // NB: there is deliberately NO lock-purge effect here. Workspace lock unmounts this screen (the
  // shell swaps to WorkspaceGate) the moment it happens, so a screen effect could never observe it
  // — the purge of the module stores runs at the real seam, App.lockNow → purgeSessionStores (TA-2).

  const sameLang = choice.sourceLang === choice.targetLang

  // Issue #42 reopen: keep the device hint live around a run. The sidecar cold-starts INSIDE a
  // translate (its outcome exists only once the model has loaded, seconds-to-a-minute in), so the
  // mount/focus reads above can't see it — poll gently while busy, and read once more when the
  // run settles (that read also reflects a mid-run CPU fallback). 4 s is a cheap local IPC and
  // far under any cold start + first window.
  useEffect(() => {
    if (!busy) {
      void checkStatus()
      return
    }
    const id = setInterval(() => void checkStatus(), 4000)
    return () => clearInterval(id)
  }, [busy, checkStatus])

  // The #36-style muted device line: posture + the parsed offload split of the LAST cold start.
  // The partial-offload form is the point of the feature — under GPU auto-offload a large resident
  // chat model can leave the translator a sliver of VRAM, which decodes at ~processor speed and
  // would otherwise be indistinguishable from "GPU translation not working". #161 (FE-4): the
  // remedy for the starved outcomes rides `remedy` and renders as VISIBLE text — a `title` tooltip
  // on a non-focusable <p> is unreachable by keyboard, touch, and most screen readers, which
  // defeated the entire point of the #42 reopen. #42 (owner decision 2026-09-08) then split the
  // two lines by JOB: the fact line names the CAUSE ("the graphics memory was mostly taken,
  // usually by the chat model"), `remedy` is the ACTION only. Nothing here changed — both lines
  // are the same two keys as before; only what each says did.
  const deviceHint = ((): { text: string; title: string; remedy?: string } | null => {
    if (!device) return null
    // #671: a GPU-posture start whose own load log put no buffer on a graphics device ran on the
    // processor — its split is no evidence (a PC with no usable card prints `49/49 layers` too).
    if (translationRanOnProcessor(device)) {
      // #473: the headroom gate chose the processor — name why, as the starved forms below do.
      // Only "beside the chat model" has an action; the other two resolve on their own or not at all.
      if (device.cpuCause === 'beside-chat') {
        return {
          text: t('translate.device.cpuBesideChat'),
          title: t('translate.device.gpuNoneTitle'),
          remedy: t('translate.device.gpuNoneTitle')
        }
      }
      if (device.cpuCause === 'chat-starting') {
        return { text: t('translate.device.cpuChatStarting'), title: t('translate.device.title') }
      }
      if (device.cpuCause === 'too-large') {
        return { text: t('translate.device.cpuTooLarge'), title: t('translate.device.title') }
      }
      return { text: t('translate.device.cpu'), title: t('translate.device.title') }
    }
    if (device.gpuLayers != null && device.totalLayers != null) {
      // Fully starved (0 layers fit): "runs only partly on the graphics card (0/49 layers)"
      // contradicted itself — say processor plainly (full-audit 2026-07-11 CODE-23).
      if (device.gpuLayers === 0) {
        return {
          text: t('translate.device.gpuNone', { total: device.totalLayers }),
          title: t('translate.device.gpuNoneTitle'),
          remedy: t('translate.device.gpuNoneTitle')
        }
      }
      const partial = device.gpuLayers < device.totalLayers
      const params = { done: device.gpuLayers, total: device.totalLayers }
      return {
        text: t(partial ? 'translate.device.gpuPartial' : 'translate.device.gpu', params),
        title: t(partial ? 'translate.device.partialTitle' : 'translate.device.title'),
        ...(partial ? { remedy: t('translate.device.partialTitle') } : {})
      }
    }
    // GPU posture but the server printed no offload line — say GPU without inventing a split.
    return { text: t('translate.device.gpuUnknown'), title: t('translate.device.title') }
  })()

  function onTranslate(): void {
    setScreenError(null)
    if (sameLang) {
      setScreenError('sameLang')
      return
    }
    // Starting a text translation takes the panel from any lingering file result.
    resetFileTranslation()
    void runTranslate({
      sourceLang: choice.sourceLang,
      targetLang: choice.targetLang,
      text: input
    }).then((outcome) => {
      // A second translate while one is in flight is busy-rejected. The trigger is already disabled
      // while busy, but surface the friendly banner if a click still reaches here so the action is
      // never silently swallowed. #162 (FE-3): a FOREIGN doc task holding the lane now reports its
      // own outcome, so the banner says "a document task is running" instead of falsely claiming
      // "a translation is already running".
      if (outcome === 'busy') setScreenError('busy')
      else if (outcome === 'docTaskBusy') setScreenError('docTaskBusy')
    })
  }

  function onDropFiles(files: File[]): void {
    setScreenError(null)
    // #162 (FE-2): the same-language guard the TEXT path always had, mirrored BEFORE the import —
    // without it a de→de drop imported the whole file (minutes for a big PDF, plus an orphan
    // Temporary document) only to be rejected by the backend's late language-pair validation.
    if (sameLang) {
      setScreenError('sameLang')
      return
    }
    // The store clears any lingering text result only when the file translation actually STARTS
    // (past its reject guards), so a rejected drop keeps the text result behind the error banner.
    void translateDroppedFiles(files, choice)
  }

  function onChooseFile(): void {
    setScreenError(null)
    if (sameLang) {
      // #162 (FE-2) — see onDropFiles.
      setScreenError('sameLang')
      return
    }
    void translatePickedFile(choice)
  }

  function onStop(): void {
    if (translating) stopActive()
    else if (fileTx.busy) cancelFileTranslation()
  }

  function onSwap(): void {
    // Swap the two language selects (the common translate affordance). The output stays until the
    // next Translate — swapping is a setup step, not a re-run.
    setChoice((c) => ({ sourceLang: c.targetLang, targetLang: c.sourceLang }))
    setScreenError(null)
  }

  function onCopy(textToCopy: string): void {
    // Copy via MAIN (preload → clipboard:write), not navigator.clipboard — the latter is denied in
    // the packaged renderer. Mirrors ImagesScreen.onCopy / ChatScreen.onCopyMessage.
    void window.api
      ?.copyToClipboard?.(textToCopy)
      ?.then?.((ok) => {
        if (ok) showToast(t('translate.copied'))
      })
      ?.catch?.(() => {
        // A failed clipboard write is not worth a banner (L7 — match onExport's swallow); the text
        // stays in the panel so the user can retry. An unhandled rejection here would be noise.
      })
  }

  async function onExport(): Promise<void> {
    if (!fileTx.resultDocumentId) return
    try {
      const path = await window.api?.exportDocument?.(fileTx.resultDocumentId)
      if (path) showToast(t('translate.file.exported'))
    } catch {
      // A cancelled/failed export is not an error worth a banner — the document stays in Documents.
    }
  }

  function renderFileProgress(): JSX.Element {
    if (fileTx.state === 'importing') {
      return <p className="hint">{t('translate.file.importing')}</p>
    }
    // #165 (P-3): distinct phase labels for the two blind spots around the window count.
    // Before planning completes (stepsTotal 0 — the source re-extraction: decrypt + full parse,
    // minutes for a big encrypted PDF) the label used to sit on a generic "Translating…";
    // after the last window (done === total) the final materialize re-embeds the whole
    // translated document, also minutes, while the count froze at (N/N). Both phases are
    // bounded but cancel is not observed inside them — an honest label is what keeps a
    // pending Stop from reading as a hang.
    if (fileTx.windowsTotal === 0) {
      return <p className="hint">{t('translate.file.preparing')}</p>
    }
    if (fileTx.windowsDone >= fileTx.windowsTotal) {
      return <p className="hint">{t('translate.file.saving')}</p>
    }
    return (
      <p className="hint">
        {t('translate.file.progress', { done: fileTx.windowsDone, total: fileTx.windowsTotal })}
      </p>
    )
  }

  function renderOutputPane(): JSX.Element {
    if (fileActive) {
      // ---- DOCUMENT path (TG-5) ----
      const done = fileTx.state === 'done'
      return (
        <div className="translate-pane">
          <div className="translate-output" aria-label={t('translate.output.label')}>
            {done ? (
              <AssistantMarkdown text={fileTx.output} />
            ) : fileTx.state === 'importing' || fileTx.state === 'translating' ? (
              renderFileProgress()
            ) : (
              // failed / cancelled: the banner carries the reason; keep the panel calm.
              <p className="hint">{t('translate.output.empty')}</p>
            )}
          </div>
          {done && fileTx.truncated && <p className="hint">{t('translate.file.truncated')}</p>}
          {/* Issue #58: honest completeness — pages with no readable text / model-failed parts.
              Both are ALSO marked inline in the generated document; this is the at-a-glance UI. */}
          {done && fileTx.gaps && fileTx.gaps.missingPageRanges.length > 0 && (
            <p className="hint warn">
              {tCount('translate.file.gapPages', countMissingPages(fileTx.gaps.missingPageRanges), {
                pages: formatPageRanges(fileTx.gaps.missingPageRanges)
              })}
            </p>
          )}
          {done && fileTx.gaps && fileTx.gaps.failedWindows > 0 && (
            <p className="hint warn">
              {tCount('translate.file.failedParts', fileTx.gaps.failedWindows)}
            </p>
          )}
          <div className="actions">
            {(fileTx.state === 'importing' || fileTx.state === 'translating') && (
              <Button onClick={onStop}>{t('translate.stop')}</Button>
            )}
            {done && (
              <>
                <Button size="sm" variant="primary" onClick={() => void onExport()}>
                  {t('translate.file.export')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onNavigate('documents')}>
                  {t('translate.file.show')}
                </Button>
                {/* #162 (FE-8): for a TRUNCATED result the panel holds only the bounded first
                    page — a Copy would silently paste one page of a 50-page translation, so it
                    is hidden and Export / "Show in Documents" are the whole-document paths. */}
                {!fileTx.truncated && (
                  <Button size="sm" variant="ghost" onClick={() => onCopy(fileTx.output)}>
                    {t('translate.copy')}
                  </Button>
                )}
              </>
            )}
            {(done || fileTx.state === 'failed' || fileTx.state === 'cancelled') && (
              <Button size="sm" variant="ghost" onClick={resetFileTranslation}>
                {t('translate.file.reset')}
              </Button>
            )}
          </div>
        </div>
      )
    }

    // ---- TEXT path (TG-4) ----
    return (
      <div className="translate-pane">
        <div className="translate-output" aria-label={t('translate.output.label')}>
          {output === '' && !translating ? (
            <p className="hint">{t('translate.output.empty')}</p>
          ) : state === 'done' ? (
            <AssistantMarkdown text={output} />
          ) : (
            // Plain-text live buffer while streaming (Markdown is only parsed once complete, so
            // half-written syntax never flickers) — the ChatScreen live-render precedent.
            // DIVERGENCE NOTE: chat has since revised that precedent to streaming Markdown via
            // Streamdown (architecture.md §FE-1 revisited); this site deliberately keeps the
            // plain-text-while-streaming pattern until it gets the same treatment.
            <div className="translate-output-live">{output}</div>
          )}
        </div>
        {/* a11y: a separate visually-hidden, sentence-throttled live region for AT (§ChatScreen). */}
        <StreamAnnouncer text={output} />
        <div className="actions">
          {output !== '' && !translating && (
            <Button size="sm" variant="ghost" onClick={() => onCopy(output)}>
              {t('translate.copy')}
            </Button>
          )}
          {translating && <p className="hint">{t('translate.working')}</p>}
        </div>
      </div>
    )
  }

  function renderBody(): JSX.Element | null {
    if (available === null) {
      return <p className="hint">{t('translate.starting')}</p>
    }
    if (!available) {
      // The O2 install path: a friendly, actionable refusal with a deep link to the AI Model
      // screen (the ChatScreen / VisionUnavailable no-model precedent), on the translation
      // model itself (#539).
      return (
        <EmptyState
          title={t('translate.avail.noModel')}
          line={t('translate.avail.hint')}
          action={
            <Button variant="primary" onClick={() => onNavigate('models:translation')}>
              {t('translate.avail.cta')}
            </Button>
          }
        />
      )
    }
    return (
      <div className="translate-workspace">
        {/* Language bar: source select · swap · target select (native-name labels, untranslated
            by design — the Settings language-picker precedent). */}
        <div className="translate-langbar">
          <label>
            {t('translate.from')}{' '}
            <select
              className="select"
              aria-label={t('translate.from')}
              value={choice.sourceLang}
              onChange={(e) =>
                setChoice((c) => ({ ...c, sourceLang: e.target.value as TranslationSourceLang }))
              }
            >
              {TRANSLATION_LANGUAGE_CODES.map((code) => (
                <option key={code} value={code}>
                  {TRANSLATION_NATIVE_NAMES[code]}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="ghost"
            size="sm"
            className="translate-swap"
            aria-label={t('translate.swap')}
            title={t('translate.swap')}
            onClick={onSwap}
          >
            <Icon name="refresh" />
          </Button>
          <label>
            {t('translate.to')}{' '}
            <select
              className="select"
              aria-label={t('translate.to')}
              value={choice.targetLang}
              onChange={(e) =>
                setChoice((c) => ({ ...c, targetLang: e.target.value as TranslationTargetLang }))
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

        {/* Issue #42 reopen: the muted device line (the chat #36 analogue). Appears once the
            sidecar has cold-started this session. #161 (FE-4): for the starved outcomes the
            cause/remedy is VISIBLE text below the fact line — the tooltip stays as a bonus for
            pointer users but is no longer the only carrier. */}
        {deviceHint && (
          <>
            <p className="hint translate-device-hint" title={deviceHint.title}>
              {deviceHint.text}
            </p>
            {deviceHint.remedy && (
              <p className="hint translate-device-remedy">{deviceHint.remedy}</p>
            )}
          </>
        )}

        {sameLang && <p className="hint">{t('translate.err.sameLang')}</p>}

        <div className="translate-panes">
          <div className="translate-pane">
            <textarea
              className="translate-input"
              aria-label={t('translate.input.label')}
              placeholder={t('translate.input.placeholder')}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <div className="actions">
              <Button
                variant="primary"
                disabled={busy || input.trim() === '' || sameLang}
                onClick={onTranslate}
              >
                {t('translate.action')}
              </Button>
              {translating && <Button onClick={onStop}>{t('translate.stop')}</Button>}
            </div>
            {/* Document drag-and-drop / choose (TG-5). Disabled (with the text triggers) while any
                translation runs, keeping ONE busy state — and (#162 FE-2) while the language pair
                is same-language, mirroring the text path's disabled Translate button (the visible
                sameLang hint above explains why). The current file name shows as a caption. */}
            <FileDropZone
              block="translate-dropzone"
              title={t('translate.drop.title')}
              chooseLabel={t('translate.drop.choose')}
              types={t('translate.drop.types')}
              chooseVariant="ghost"
              chooseSize="sm"
              onDropFiles={onDropFiles}
              onChoose={onChooseFile}
              busy={busy || sameLang}
            />
            {fileTx.fileName && (
              <p className="hint translate-file-name">{fileTx.fileName}</p>
            )}
          </div>

          {renderOutputPane()}
        </div>
      </div>
    )
  }

  // Banner reconciliation (priority: client guard → text-job failure → file-path failure). At most
  // one path is non-idle at a time, so these never collide in practice; the priority is a tie-break.
  let bannerText: string | null = null
  // #807: a failed source document's own words, under the lead `bannerText` then holds.
  let bannerDetail: string | null = null
  let dismissBanner: () => void = () => {}
  // #570 parity: a scanned PDF is fixed in Documents (Make searchable), so its banner links there.
  let bannerToDocuments = false
  if (screenError) {
    bannerText = t(ERR_KEY[screenError] ?? 'translate.err.runtimeFailed')
    dismissBanner = () => setScreenError(null)
  } else if (state === 'failed' && error) {
    bannerText = t(ERR_KEY[error] ?? 'translate.err.runtimeFailed')
    // Clear the store's terminal failed state too, so the banner doesn't reappear on remount (the
    // failed state is persistent; a component-local dismiss flag would reset).
    dismissBanner = () => acknowledgeError()
  } else if (fileTx.state === 'failed') {
    if (fileTx.documentError != null) {
      // FE-3 / #807: the source document's stored error, read as DocRow reads it on the Documents screen: a message the
      // display map knows reads alone, translated; any other (a parser's own words, "Invalid PDF structure.") is the
      // detail under the same translated lead, so the banner and the row say the same about the same file.
      const copy = classifyServerCopy(t, fileTx.documentError)
      bannerText = copy.recognized ? copy.text : t('docs.failed.lead')
      bannerDetail = copy.recognized ? null : copy.text
    } else {
      // A doc-task's or an IPC call's message: run through the DR-7 map like DocumentsScreen does for the same family
      // (full-audit 2026-07-11 CODE-42). Unknown strings pass through unchanged.
      bannerText =
        fileTx.errorMessage != null
          ? localizeServerCopy(t, fileTx.errorMessage)
          : t(fileTx.error ? FILE_ERR_KEY[fileTx.error] : 'translate.file.err.runtimeFailed')
    }
    dismissBanner = () => resetFileTranslation()
    bannerToDocuments = fileTx.error === 'scanned'
  }

  return (
    <div className="screen translate-screen">
      <h1>{t('translate.title')}</h1>
      <p className="lead">{t('translate.lead')}</p>
      {/* #161 (FE-1): the always-mounted ErrorBanner region (M-U1 / the #145 SH-2 idiom) — a
          conditionally-inserted role="alert" that already contains text is missed by many
          screen readers, so ALL translate errors (runtimeFailed/startFailed/doc-task failures)
          now announce reliably; the visible Banner mounts inside the stable region. */}
      <ErrorBanner message={bannerText} onDismiss={bannerText ? dismissBanner : undefined} t={t}>
        {bannerDetail != null && <p>{bannerDetail}</p>}
        {bannerToDocuments && (
          <div className="actions">
            <Button size="sm" onClick={() => onNavigate('documents')}>
              {t('translate.file.err.scannedAction')}
            </Button>
          </div>
        )}
      </ErrorBanner>
      {/* #161 (FE-5): the document path has no StreamAnnouncer (nothing streams), so after
          minutes of silence the finished Markdown appeared unannounced. A polite region
          announces the terminal swap; failures already announce via the ErrorBanner above. */}
      <div className="sr-only" role="status" aria-live="polite">
        {fileActive && fileTx.state === 'done' ? t('translate.file.doneAnnounce') : ''}
      </div>
      {renderBody()}
    </div>
  )
}
