import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Banner, Button, ErrorBanner, useToast } from '../../components'
import { withEnglishCopy, type LanguageBinding } from '../../components/translator'
import { useT, type I18n } from '../../i18n'
import { keepTogether, tNodes } from '../../i18nNodes'
import { localizeServerCopy } from '../../lib/displayMap'
import { runAndSurface } from '../../lib/errors'
import { fmt1, unitJoin } from '@shared/format'
import { formatSize } from '../documents/format'
import type { MessageKey, UiLanguage } from '@shared/i18n'
import { engineProblemDiagKey, engineProblemTechnicalDetail } from '@shared/engine-problem'
import type {
  AppSettings,
  AppStatus,
  AuditEvent,
  AuditEventType,
  BenchmarkResult,
  DataPlaceInfo,
  DriveStatus,
  EngineProblem,
  EngineVersionInfo,
  EngineVersionRelation,
  LocalApiStatus,
  PerformanceSnapshot,
  RuntimeInstallInfo,
  RuntimeStatus
} from '@shared/types'
import type { UpdatesStatus } from '@shared/updates/import-types'

// "Diagnostics (advanced)" tab of the Settings screen. The home of every technical
// detail: the Activity panel, the log tail, the Acceleration line + "Try GPU again",
// and the hardware benchmark. Visually quieter than a destination screen — it is a
// support surface, not an everyday one (guidelines §2).

/** How many activity entries each page load fetches. */
const ACTIVITY_PAGE_SIZE = 50

/** Friendly labels for the Activity panel's entries + type filter (spec §11.4 tone).
 *  Label values are MessageKeys resolved at render (i18n record §5). */
const AUDIT_TYPE_LABELS: Record<AuditEventType, MessageKey> = {
  runtime_started: 'diag.audit.runtime_started',
  runtime_stopped: 'diag.audit.runtime_stopped',
  runtime_crashed: 'diag.audit.runtime_crashed',
  runtime_fallback: 'diag.audit.runtime_fallback',
  model_selected: 'diag.audit.model_selected',
  model_verified: 'diag.audit.model_verified',
  model_download_started: 'diag.audit.model_download_started',
  model_download_verified: 'diag.audit.model_download_verified',
  model_download_failed: 'diag.audit.model_download_failed',
  engine_install_started: 'diag.audit.engine_install_started',
  engine_install_finished: 'diag.audit.engine_install_finished',
  engine_install_failed: 'diag.audit.engine_install_failed',
  engine_install_file_started: 'diag.audit.engine_install_file_started',
  ocr_install_started: 'diag.audit.ocr_install_started',
  ocr_install_finished: 'diag.audit.ocr_install_finished',
  ocr_install_failed: 'diag.audit.ocr_install_failed',
  document_imported: 'diag.audit.document_imported',
  document_reindexed: 'diag.audit.document_reindexed',
  document_deleted: 'diag.audit.document_deleted',
  document_task_completed: 'diag.audit.document_task_completed',
  document_task_failed: 'diag.audit.document_task_failed',
  document_exported: 'diag.audit.document_exported',
  summary_exported: 'diag.audit.summary_exported',
  conversation_deleted: 'diag.audit.conversation_deleted',
  conversation_exported: 'diag.audit.conversation_exported',
  message_table_exported: 'diag.audit.message_table_exported',
  code_block_exported: 'diag.audit.code_block_exported',
  workspace_created: 'diag.audit.workspace_created',
  workspace_unlocked: 'diag.audit.workspace_unlocked',
  workspace_locked: 'diag.audit.workspace_locked',
  workspace_unlock_failed: 'diag.audit.workspace_unlock_failed',
  workspace_lock_failed: 'diag.audit.workspace_lock_failed',
  workspace_password_changed: 'diag.audit.workspace_password_changed',
  workspace_working_copy_lost: 'diag.audit.workspace_working_copy_lost',
  settings_changed: 'diag.audit.settings_changed',
  local_api_toggled: 'diag.audit.local_api_toggled',
  policy_warning: 'diag.audit.policy_warning',
  offline_guard_violation: 'diag.audit.offline_guard_violation',
  collection_created: 'diag.audit.collection_created',
  collection_renamed: 'diag.audit.collection_renamed',
  collection_archived: 'diag.audit.collection_archived',
  collection_deleted: 'diag.audit.collection_deleted',
  documents_added_to_collection: 'diag.audit.documents_added_to_collection',
  documents_removed_from_collection: 'diag.audit.documents_removed_from_collection',
  document_lifecycle_changed: 'diag.audit.document_lifecycle_changed',
  skill_imported: 'diag.audit.skill_imported',
  skill_deleted: 'diag.audit.skill_deleted',
  skill_enabled: 'diag.audit.skill_enabled',
  skill_disabled: 'diag.audit.skill_disabled',
  skill_run_started: 'diag.audit.skill_run_started',
  skill_run_done: 'diag.audit.skill_run_done',
  skill_run_failed: 'diag.audit.skill_run_failed',
  // Evidence Pack / Review Mode (EP-1 Phase 0): labels land with the type literals because
  // this record is exhaustive; no event of these types exists until the Phase-1 IPC emits one.
  evidence_review_created: 'diag.audit.evidence_review_created',
  evidence_review_ready: 'diag.audit.evidence_review_ready',
  evidence_review_deleted: 'diag.audit.evidence_review_deleted',
  evidence_pack_exported: 'diag.audit.evidence_pack_exported',
  knowledge_pack_added: 'diag.audit.knowledge_pack_added',
  knowledge_pack_removed: 'diag.audit.knowledge_pack_removed',
  knowledge_pack_article_saved: 'diag.audit.knowledge_pack_article_saved',
  // App update (W-18; T6.10b): an import that prepared an update while the workspace was unlocked.
  update_staged: 'diag.audit.update_staged',
  // App update (W-18; T7.5a part A2): the start confirmation newly confirmed an update on the drive.
  update_applied: 'diag.audit.update_applied',
  // App update (W-18; T7.9 part A): an update did not start, and the previous version was used again.
  update_rolled_back: 'diag.audit.update_rolled_back'
}

function auditLabel(type: AuditEventType, t: I18n['t']): string {
  const key = AUDIT_TYPE_LABELS[type]
  return key != null ? t(key) : type
}

/**
 * The "Acceleration" line (architecture.md GPU record §8): the live backend when a
 * model is running, else what this machine's ELIGIBLE probe says it offers. Friendly
 * tone — CPU is presented as normal, never degraded.
 *
 * ONE ELIGIBLE GPU SOURCE (issue #327). The device comes from the snapshot's `currentGpu`
 * (`performance:get`) — the BUDGET device main selects from `eligibleGpuProbe(probe, hereKey)`
 * (`nextStartMemoryFor`: the largest usable card), so "available" here means a card the next
 * start can actually use; a card under the gate is named by the Performance tile
 * (`graphicsDevice`, owner decision 2026-09-07), not announced as acceleration here. On a hybrid
 * [iGPU, dGPU] box that is the dGPU, where `devices[0]` named the iGPU (PR #303 audit M8.2 / P5
 * residual). It used to read `settings.gpuProbe.devices` RAW, which skipped the machine-stamp
 * check: a probe recorded on ANOTHER computer (the drive moved, settings restored) had this
 * line announcing "graphics acceleration available: <card>" while the Performance screen
 * correctly said the machine has none. The renderer has no `hereKey` of its own, so the
 * eligible device is taken main-side rather than re-derived here.
 *
 * Null `currentGpu` — no eligible probe, no device in it, or the read failed — is the CPU
 * wording: naming no card is the honest answer, and it is what the machine will actually do.
 * It is a LABEL either way: nothing about which devices the runtime may use changes, and the
 * probe's full device list is still unfiltered everywhere it is enumerated.
 */
function accelerationLabel(
  runtime: RuntimeStatus | null,
  currentGpu: PerformanceSnapshot['currentGpu'],
  { t }: LanguageBinding
): string {
  if (runtime?.running && runtime.backend) {
    if (runtime.backend === 'gpu')
      return t('diag.accel.gpu', { name: runtime.gpuName ?? t('diag.accel.gpuFallbackName') })
    if (runtime.backend === 'mock') return t('diag.accel.mock')
    return t('diag.accel.cpu')
  }
  if (currentGpu) return t('diag.accel.gpuAvailable', { name: currentGpu.name })
  return t('diag.accel.cpu')
}

// fmt1 (one-decimal locale number) is shared with the Chat starting panel — shared/format.

/** Locale-aware plain number (throughput: MB/s, tokens/s) — keeps the measured value
 *  as-is but routes the decimal separator + grouping through the UI language (M-U5,
 *  German "1.234,5"). */
function fmtNum(n: number, lang: UiLanguage): string {
  return n.toLocaleString(lang)
}

/** The one-line runtime status, shared by the card row and the copy report so they can
 *  never drift. */
function runtimeStatusLine(runtime: RuntimeStatus | null, { t }: LanguageBinding): string {
  if (!runtime) return t('diag.app.unknown')
  if (!runtime.running) return t('diag.app.stopped')
  return t('diag.app.runtimeRunning', {
    model: runtime.modelId ?? t('diag.app.unknownModel'),
    onPort: runtime.port != null ? t('diag.app.onPort', { port: runtime.port }) : '',
    health: runtime.healthy ? t('diag.app.healthy') : t('diag.app.unhealthy')
  })
}

/** W-16: the app version the drive's builder recorded, shared by the card row and the copy report. The version
 *  as written (a technical value, never translated); "not recorded" when the drive has none, an older status
 *  object without the field included; "unknown" when the drive status could not be read, which says no fact. */
function driveVersionLine(drive: DriveStatus | null, { t }: LanguageBinding): string {
  if (!drive) return t('diag.app.unknown')
  return drive.driveAppVersion ?? t('diag.app.driveVersionNone')
}

/** W-16 (app-update T6.10b; docs/app-updates.md §8.3): the update prepared on the drive, from `updates:status`, shared
 *  by the card row and the copy report as `driveVersionLine` is. The staged version as written (a technical value, never
 *  translated) when the status names one; "unknown" while the drive check still runs and names none yet (`staged` is
 *  null until its reads have ended, record §3.5: the drive may hold one the check has not read), and when the update
 *  status could not be read, which says no fact; "none" when the status names no prepared update otherwise (the root is
 *  no prepared drive, or its `staged` is null). §3.5's `staged` is null in a few more states in which the drive may still
 *  hold one (a sweep that threw, a commit that ended refused, `updates/applying/` present): this row says "none" there,
 *  while "Copy update details for support" says `Staged update: not checked` (a limit; PR-6b exit review L-1). */
function stagedUpdateLine(updates: UpdatesStatus | null, { t }: LanguageBinding): string {
  if (!updates) return t('diag.app.unknown')
  const drive = updates.drive
  if (drive.kind !== 'prepared') return t('diag.app.stagedUpdateNone')
  if (drive.staged) return drive.staged.version
  // CF-71 (record §5.7 "'Last update attempt'"): while an update is half applied (`updates/applying/` stands), "update in
  // progress" in place of "none", on the card and in the report.
  if (drive.inProgress) return t('diag.app.stagedUpdateInProgress')
  return drive.sweeping ? t('diag.app.unknown') : t('diag.app.stagedUpdateNone')
}

/** T7.9 part C (record §5.7 "'Last update attempt'", #812): the row "Last update attempt" right under "Prepared update".
 *  In the copy report `<code> <version>` of `status.drive.lastAttempt`, or `none`, technical words never translated, in
 *  the English half too; on the card the same code and version, and the catalog's "None" for none. "unknown" when the
 *  update status could not be read, which says no fact. */
function lastUpdateLine(updates: UpdatesStatus | null, { t }: LanguageBinding, report: boolean): string {
  if (!updates) return t('diag.app.unknown')
  const last = updates.drive.kind === 'prepared' ? updates.drive.lastAttempt : null
  if (last !== null) return `${last.code} ${last.version}`
  return report ? 'none' : t('updates.lastAttempt.none')
}

/** CF-11, CF-29 (record §8.3; the copy deck's code 33): the "policy file unreadable" line under the "Prepared update"
 *  row, shared by the card and the copy report: code 33's text alone, only when `updates:status` says the prepared
 *  drive's policy file does not read (`drive.policy.file`, never `PolicyStatus.policyFilePresent`); null otherwise, a
 *  failed read included. */
function policyUnreadableLine(updates: UpdatesStatus | null, { t }: LanguageBinding): string | null {
  const drive = updates?.drive
  return drive?.kind === 'prepared' && drive.policy.file === 'unreadable' ? t('updates.policy.unreadable.text') : null
}

/** The one-line local-API status, shared by the card row and the copy report. Counts
 *  only — the endpoint records nothing about who called or what was asked (D1). */
function localApiStatusLine(api: LocalApiStatus | null | undefined, { t }: LanguageBinding): string {
  if (api == null) return t('diag.localApi.off')
  if (api.lastError === 'port_in_use') return t('diag.localApi.portInUse')
  if (api.lastError === 'start_failed') return t('diag.localApi.startFailed')
  if (!api.running) return t('diag.localApi.off')
  return t('diag.localApi.running', {
    port: String(api.port ?? '?'),
    served: String(api.requestsServed),
    rejected: String(api.rejectedCount)
  })
}

/** #530: one Diagnostics line for an engine the OS refused — the reason in words, then the
 *  technical values untranslated (§7: the library name and the exit code live here only). */
function engineProblemLine(problem: EngineProblem, { t }: LanguageBinding): string {
  const detail = engineProblemTechnicalDetail(problem)
  const line = t('diag.engine.cannotRun', { reason: t(engineProblemDiagKey(problem)) })
  return detail ? `${line} (${detail})` : line
}

/** Technical engine names for Diagnostics (untranslated, like the runtime-build row). */
const ENGINE_TECH_NAME: Readonly<Record<string, string>> = {
  llama_cpp: 'llama.cpp',
  whisper_cpp: 'whisper.cpp',
  kiwix_tools: 'kiwix-tools'
}

/**
 * #516: one phrase per engine (or `cpu/` fallback) on the drive that is not this app's pinned
 * build — older, newer or unrecorded. Empty when everything matches, so the row is hidden then.
 */
function engineVersionLines(versions: readonly EngineVersionInfo[] | undefined, { t }: LanguageBinding): string[] {
  const phrase = (engine: string, relation: EngineVersionRelation, installed: string | null, pinned: string): string | null => {
    if (relation === 'current') return null
    if (relation === 'unknown' || installed === null) return t('diag.engineVersion.unknown', { engine, pinned })
    return t(relation === 'newer' ? 'diag.engineVersion.newer' : 'diag.engineVersion.older', { engine, installed, pinned })
  }
  const lines: string[] = []
  for (const v of versions ?? []) {
    const engine = ENGINE_TECH_NAME[v.family] ?? v.family
    const main = phrase(engine, v.relation, v.installed, v.pinned)
    if (main) lines.push(main)
    if (v.cpuNet) {
      const net = phrase(t('diag.engineVersion.cpuNet', { engine }), v.cpuNet.relation, v.cpuNet.installed, v.cpuNet.pinned)
      if (net) lines.push(net)
    }
  }
  return lines
}

/** #530: the label of an engine's Diagnostics line. */
function engineProblemLabel(problem: EngineProblem, { t }: LanguageBinding): string {
  return t(problem.family === 'whisper_cpp' ? 'diag.app.voiceEngine' : 'diag.app.engine')
}

/** Plain-text rendering of the "App & runtime" card for the Copy button — the same labels
 *  + values shown on screen, so a user can paste the lot into a support message. Built from one
 *  language binding, so `withEnglishCopy` can build it a second time in English (#812). */
function buildAppRuntimeReport(
  app: AppStatus | null,
  drive: DriveStatus | null,
  updates: UpdatesStatus | null,
  runtime: RuntimeStatus | null,
  currentGpu: PerformanceSnapshot['currentGpu'],
  install: RuntimeInstallInfo | null,
  tr: LanguageBinding,
  versions?: readonly EngineVersionInfo[]
): string {
  const { t } = tr
  const versionLines = engineVersionLines(versions, tr)
  const policyLine = policyUnreadableLine(updates, tr)
  return [
    t('diag.app.title'),
    `${t('diag.app.version')}: ${app ? `${app.appName} ${app.appVersion}` : t('diag.app.unknown')}`,
    `${t('diag.app.driveVersion')}: ${driveVersionLine(drive, tr)}`,
    `${t('diag.app.stagedUpdate')}: ${stagedUpdateLine(updates, tr)}`,
    ...(policyLine !== null ? [policyLine] : []),
    // After the "Prepared update" row and its code-33 line, as on the card.
    `${t('diag.app.lastUpdate')}: ${lastUpdateLine(updates, tr, true)}`,
    `${t('diag.app.selectedModel')}: ${app?.activeModelId ?? t('diag.app.noneSelected')}`,
    `${t('diag.app.profile')}: ${app?.hardwareProfile ?? t('diag.app.unknown')}`,
    `${t('diag.app.runtime')}: ${runtimeStatusLine(runtime, tr)}`,
    `${t('diag.app.acceleration')}: ${accelerationLabel(runtime, currentGpu, tr)}`,
    ...(app?.engineProblems ?? []).map((p) => `${engineProblemLabel(p, tr)}: ${engineProblemLine(p, tr)}`),
    `${t('diag.localApi.label')}: ${localApiStatusLine(app?.localApi, tr)}`,
    `${t('diag.app.runtimeBuild')}: ${
      install ? `llama.cpp ${install.version} (${install.backend})` : t('diag.app.noInstallMarker')
    }`,
    ...(versionLines.length > 0 ? [`${t('diag.app.engineVersions')}: ${versionLines.join('; ')}`] : [])
  ].join('\n')
}

/**
 * The "Decode speed" value, naming the model the probe actually streamed through (issue #52:
 * the number is measured on the CURRENTLY LOADED model, not the recommended one the card lists
 * above — without the name, the layout invites the wrong reading). Shared by the card row and
 * the Copy text so the two can never disagree. Results persisted before the field existed
 * have no measuredModelId and render without the model name, exactly as before.
 *
 * #291: a figure from the runtime's own decode timings shows the token count it covers; the
 * chunk-count fallback — and every result persisted before `speedBasis` existed, which were all
 * chunk-based — is marked approximate (it counts SSE chunks over wall time including prefill).
 */
function tokensPerSecondValue(bench: BenchmarkResult, { t, lang }: LanguageBinding): string {
  if (bench.tokensPerSecond == null) return t('diag.bench.tokensNotMeasured')
  const basis = bench.speedBasis
  const exact = basis?.basis === 'timings'
  const value = exact ? fmtNum(bench.tokensPerSecond, lang) : `≈ ${fmtNum(bench.tokensPerSecond, lang)}`
  const notes: string[] = []
  if (exact) notes.push(t('diag.bench.tokensOver', { tokens: fmtNum(basis.tokens, lang) }))
  else notes.push(t('diag.bench.tokensApprox'))
  if (bench.measuredModelId) notes.push(t('diag.bench.tokensModel', { model: bench.measuredModelId }))
  return `${value} (${notes.join('; ')})`
}

/**
 * The honest "Measured read speed" value (issue #108): the latest real multi-GB
 * sequential read observed during normal use — a model load, or a full file check.
 * Replaces the retired page-cache "(cached)" read figure (F-35), which was ~100×
 * inflated on slow media and carried no information. Shared by the card row and the
 * Copy text so the two can never disagree. Results persisted before the field existed
 * (and fresh installs with no load window yet) render the "not measured" state. Only the space
 * before "MB/s" differs: the card passes the language's `unitJoin`, the Copy text a plain space,
 * so a pasted report stays searchable (#804).
 */
function effectiveReadValue(bench: BenchmarkResult, { t, lang }: LanguageBinding, join: string): string {
  const sample = bench.effectiveRead
  if (!sample) return t('diag.bench.effectiveReadNone')
  const value = `${fmtNum(sample.mbps, lang)}${join}MB/s`
  const gb = fmt1(sample.bytes / 1e9, lang)
  // The sample's own date, not the card's "Last run": `effectiveRead` is updated in
  // place between benchmark runs, so the row must carry its own freshness.
  const when = new Date(sample.at).toLocaleDateString(lang)
  return sample.source === 'model_load'
    ? `${value} (${t('diag.bench.effectiveReadLoad', { gb, when })})`
    : `${value} (${t('diag.bench.effectiveReadHash', { gb, when })})`
}

/**
 * The "Last run" stamp. A record whose own date is unknown carries `ranAt: ''` (the
 * `UNKNOWN_RAN_AT` sentinel the PR #303 audit H1 validators use rather than inventing a "now"
 * for a legacy profile-only blob), and `new Date('')` prints "Invalid Date" — say "unknown".
 */
function lastRunValue(bench: BenchmarkResult, { t, lang }: LanguageBinding): string {
  const ran = new Date(bench.ranAt)
  return Number.isNaN(ran.getTime()) ? t('diag.app.unknown') : ran.toLocaleString(lang)
}

/**
 * Plain-text rendering of the "Hardware benchmark" card for the Copy button — the SUPPORT
 * ARTIFACT: the raw measurement, nothing interpreted.
 *
 * The report MIRRORS the card exactly (§5 item 22 (b), owner decision 2026-09-08), which is why
 * the two rows the card dropped are not kept here "because people paste this into bug reports":
 *   - "Recommended model" is the check's HISTORICAL pick. A stale pick in a pasted report is worse
 *     than an absent one — a reader takes it for what the app recommends now, which is the exact
 *     live-vs-history confusion the PR #303 audit identified. The LIVE pick is in the Performance
 *     screen's own Copy report, which already heads itself "This computer" / "Another computer".
 *   - "Assigned profile" is not lost from this tab at all: the App & runtime card and its Copy
 *     report carry `hardwareProfile`, and THAT one is live rather than recorded.
 * Keeping rows in the report that the card no longer shows would also break this file's standing
 * invariant — card row and Copy text render from the same helpers "so the two can never disagree".
 * Built from one language binding, so `withEnglishCopy` can build it a second time in English (#812).
 */
function buildBenchmarkReport(bench: BenchmarkResult, tr: LanguageBinding): string {
  const { t, tCount, lang } = tr
  const lines = [
    t('diag.bench.title'),
    `${t('diag.bench.ram')}: ${bench.ramGb > 0 ? `${fmt1(bench.ramGb, lang)} GB` : t('diag.app.unknown')}`,
    `${t('diag.bench.cpu')}: ${(bench.cpuModel || t('diag.app.unknown')) + (bench.cpuCores > 0 ? tCount('diag.bench.cores', bench.cpuCores) : '')}`,
    `${t('diag.bench.osArch')}: ${bench.os || t('diag.app.unknown')} (${bench.arch || t('diag.app.unknown')})`,
    `${t('diag.bench.gpu')}: ${bench.gpu ?? t('diag.bench.notDetected')}`,
    `${t('diag.bench.effectiveRead')}: ${effectiveReadValue(bench, tr, ' ')}`,
    `${t('diag.bench.driveWrite')}: ${bench.driveWriteMbps != null ? `${fmtNum(bench.driveWriteMbps, lang)} MB/s` : t('diag.bench.notMeasured')}`,
    `${t('diag.bench.tokens')}: ${tokensPerSecondValue(bench, tr)}`,
    `${t('diag.bench.lastRun')}: ${lastRunValue(bench, tr)}`
  ]
  // Warnings are persisted canonical English — localize the known set at render (D-L4).
  for (const w of bench.warnings) lines.push(`- ${localizeServerCopy(t, w)}`)
  return lines.join('\n')
}

/** #1146: the value of "Drive set up for HilbertRaum"; a "no" says where the data is instead, once main has told it. */
function preparedKey(prepared: boolean, dataPlace: DataPlaceInfo | null): MessageKey {
  if (prepared) return 'diag.paths.yes'
  if (dataPlace === null) return 'diag.paths.no'
  return dataPlace.place === 'computer' ? 'diag.paths.noFallback' : 'diag.paths.noStartFolder'
}

export function DiagnosticsTab(): JSX.Element {
  const i18n = useT()
  const { t, tCount, lang, dataPlace } = i18n
  const [drive, setDrive] = useState<DriveStatus | null>(null)
  // App-update T6.10b (W-16, CF-11; rulings Q3): the update status, for the "Prepared update" row and the policy line.
  const [updates, setUpdates] = useState<UpdatesStatus | null>(null)
  const policyLine = policyUnreadableLine(updates, i18n)
  const [bench, setBench] = useState<BenchmarkResult | null>(null)
  const [app, setApp] = useState<AppStatus | null>(null)
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  /** The Acceleration line's device: the snapshot's machine-ELIGIBLE one, never the raw
   *  `settings.gpuProbe` (#327 — see `accelerationLabel`). Null until the read lands, and null
   *  again if it fails, which reads as the CPU wording. */
  const [currentGpu, setCurrentGpu] = useState<PerformanceSnapshot['currentGpu']>(null)
  const [install, setInstall] = useState<RuntimeInstallInfo | null>(null)
  // #516: the drive's engines against this app's pin (the "Engine versions" row).
  const [engineVersions, setEngineVersions] = useState<EngineVersionInfo[] | undefined>(undefined)
  const versionLines = engineVersionLines(engineVersions, i18n)
  const [logTail, setLogTail] = useState<string[] | null>(null)
  const [showLogs, setShowLogs] = useState(false)
  // full-audit 2026-07-11 CODE-27: "Try GPU again" was the one handler in this file without
  // a try/catch + mounted guard — a rejected re-probe was an unhandled rejection with zero
  // feedback. Its failure gets its own banner next to the button. Since §5 item 22 (b)
  // (2026-09-08) it is the ONLY action in this tab that can fail, so this is the only
  // `error`-style state left — the benchmark's went with the benchmark's button.
  const [gpuRetryError, setGpuRetryError] = useState<string | null>(null)
  // Activity panel: loaded on demand, paged via the beforeId cursor.
  const [showActivity, setShowActivity] = useState(false)
  const [events, setEvents] = useState<AuditEvent[] | null>(null)
  const [moreAvailable, setMoreAvailable] = useState(false)
  const [typeFilter, setTypeFilter] = useState<string>('all')
  // "Saved" confirmations are transient toasts (guidelines §6).
  const toast = useToast()
  // The refreshers below run on mount AND from buttons, so a single component-level mounted
  // flag (checked before each setState) is cleaner than per-effect `active` guards here and
  // prevents a setState after unmount when a late IPC reply resolves (audit FE-4).
  const mountedRef = useRef(true)
  // SH-7 (#149): "Show earlier" in-flight guard (see loadMoreActivity).
  const loadingMoreRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const refreshStatus = useCallback(async (): Promise<void> => {
    window.api?.getAppStatus().then((s) => mountedRef.current && setApp(s)).catch(() => mountedRef.current && setApp(null))
    window.api?.getRuntimeStatus().then((s) => mountedRef.current && setRuntime(s)).catch(() => mountedRef.current && setRuntime(null))
    window.api?.getSettings().then((s) => mountedRef.current && setSettings(s)).catch(() => mountedRef.current && setSettings(null))
    // #327: the Acceleration line's device comes from the snapshot's ELIGIBLE probe, computed
    // main-side against THIS machine's key — the raw `settings.gpuProbe` read above is for the
    // compatibility-mode notice and the toggle only. BEST-EFFORT: a rejected read (or a bridge
    // that has no such method) leaves `currentGpu` null and the line on the CPU wording rather
    // than failing the card, so the await is wrapped instead of chained off a bare promise.
    void (async () => {
      try {
        const perf = await window.api?.getPerformance()
        if (mountedRef.current) setCurrentGpu(perf?.currentGpu ?? null)
      } catch {
        if (mountedRef.current) setCurrentGpu(null)
      }
    })()
  }, [])

  const refreshLogs = useCallback(async (): Promise<void> => {
    window.api?.getLogTail().then((l) => mountedRef.current && setLogTail(l)).catch(() => mountedRef.current && setLogTail([]))
  }, [])

  const loadActivity = useCallback(async (): Promise<void> => {
    try {
      const page = (await window.api?.getAuditEvents(ACTIVITY_PAGE_SIZE)) ?? []
      if (!mountedRef.current) return // late reply after unmount (FE-4)
      setEvents(page)
      setMoreAvailable(page.length === ACTIVITY_PAGE_SIZE)
    } catch {
      if (!mountedRef.current) return
      setEvents([])
      setMoreAvailable(false)
    }
  }, [])

  const loadMoreActivity = useCallback(async (): Promise<void> => {
    const last = events?.[events.length - 1]
    if (!last) return
    // SH-7 (#149): in-flight guard — a double-click reused the same cursor and appended the
    // same 50 rows twice (duplicate key={ev.id} warnings + a visually doubled page).
    if (loadingMoreRef.current) return
    loadingMoreRef.current = true
    try {
      const page = (await window.api?.getAuditEvents(ACTIVITY_PAGE_SIZE, last.id)) ?? []
      if (!mountedRef.current) return // late reply after unmount (FE-4)
      setEvents((prev) => [...(prev ?? []), ...page])
      setMoreAvailable(page.length === ACTIVITY_PAGE_SIZE)
    } catch {
      if (!mountedRef.current) return
      setMoreAvailable(false)
    } finally {
      loadingMoreRef.current = false
    }
  }, [events])

  async function exportActivity(): Promise<void> {
    try {
      const path = await window.api.exportAuditLog()
      if (path) toast(t('diag.activity.savedTo', { path }))
    } catch {
      // Export is cancellable from the OS dialog; a failure simply shows no toast.
    }
  }

  /** Copy a plain-text report to the clipboard, confirming with a transient toast — so a
   *  user can hand technical details to support without retyping (guidelines §6). Uses
   *  Electron's native clipboard (window.api.copyToClipboard), not navigator.clipboard,
   *  which is unreliable in the packaged renderer. */
  const copyReport = useCallback(
    (text: string): void => {
      void window.api
        ?.copyToClipboard(text)
        .then((ok) => toast(ok ? t('diag.copied') : t('diag.copyFailed')))
        .catch(() => toast(t('diag.copyFailed')))
    },
    [toast, t]
  )

  // Copy the logs from a FRESH tail read (the panel may be collapsed / stale), not just
  // whatever is currently rendered.
  async function copyLogs(): Promise<void> {
    try {
      const lines = (await window.api?.getLogTail()) ?? []
      setLogTail(lines)
      const ok = await window.api?.copyToClipboard(lines.join('\n'))
      toast(ok ? t('diag.copied') : t('diag.copyFailed'))
    } catch {
      toast(t('diag.copyFailed'))
    }
  }

  // Save the WHOLE log to a user-chosen file (plaintext, via the main-process dialog) so it
  // can be shared with support. The on-disk log stays encrypted; this is a deliberate copy.
  async function saveLogs(): Promise<void> {
    try {
      const path = await window.api.exportLog()
      if (path) toast(t('diag.logs.savedTo', { path }))
    } catch {
      // Cancellable from the OS dialog; a failure simply shows no toast.
    }
  }

  useEffect(() => {
    // Late IPC replies are dropped after unmount via the shared mountedRef (audit FE-4).
    window.api?.getDriveStatus().then((d) => mountedRef.current && setDrive(d)).catch(() => mountedRef.current && setDrive(null))
    // T6.10b: a read that fails leaves the row on "unknown" and no policy line; its message is never shown.
    window.api?.updatesStatus().then((u) => mountedRef.current && setUpdates(u)).catch(() => mountedRef.current && setUpdates(null))
    window.api?.getRuntimeInstall().then((i) => mountedRef.current && setInstall(i)).catch(() => mountedRef.current && setInstall(null))
    Promise.resolve(window.api?.getEngineStatus?.())
      .then((e) => mountedRef.current && setEngineVersions(e?.engineVersions))
      .catch(() => undefined)
    // Show the last benchmark, if one has been run before, so the profile persists across launches.
    window.api
      ?.getSettings()
      .then((s) => mountedRef.current && setBench(s.lastBenchmark))
      .catch(() => mountedRef.current && setBench(null))
    void refreshStatus()
  }, [refreshStatus])

  // #530: an engine verdict that lands (or heals) while this tab is open re-reads the card.
  useEffect(() => window.api?.onEngineProblemsChanged?.(() => void refreshStatus()), [refreshStatus])

  // "Try GPU again" (architecture.md GPU record §8): clears the automatic compatibility-mode flag
  // (e.g. after a graphics-driver update) WITHOUT touching the Settings toggle. The
  // dedicated IPC also invalidates the session probe cache + re-probes — a plain
  // settings write would keep a stale "no GPU" probe for the whole session.
  // CODE-27: awaited + surfaced (the shared runAndSurface class fix) and mountedRef-guarded
  // like every sibling handler (audit FE-4) — a late reply/rejection after leaving the tab
  // must neither setState nor vanish silently.
  async function tryGpuAgain(): Promise<void> {
    setGpuRetryError(null)
    await runAndSurface(
      async () => {
        const next = await window.api.tryGpuAgain()
        if (mountedRef.current) setSettings(next)
        // #327 follow-through (P10 re-review): the Acceleration line reads the snapshot's
        // eligible device, not the returned settings, so re-read it — a successful retry that
        // finds a card must name it at once, not after the next Refresh or remount.
        void refreshStatus()
      },
      (message) => {
        if (mountedRef.current) setGpuRetryError(message)
      }
    )
  }

  return (
    <>
      <p className="hint">{t('diag.localOnly')}</p>

      <div className="card">
        <h2>{t('diag.app.title')}</h2>
        <dl className="kv">
          <dt>{t('diag.app.version')}</dt>
          <dd>{app ? `${app.appName} ${app.appVersion}` : t('diag.app.unknown')}</dd>
          <dt>{t('diag.app.driveVersion')}</dt>
          <dd>{driveVersionLine(drive, i18n)}</dd>
          <dt>{t('diag.app.stagedUpdate')}</dt>
          <dd>{stagedUpdateLine(updates, i18n)}</dd>
          {/* Code 33's line under that row, in the value column whatever the grid's column count (the narrow layout
              has one). */}
          {policyLine !== null && <dd style={{ gridColumn: '-2 / -1' }}>{policyLine}</dd>}
          <dt>{t('diag.app.lastUpdate')}</dt>
          <dd>{lastUpdateLine(updates, i18n, false)}</dd>
          <dt>{t('diag.app.selectedModel')}</dt>
          <dd>{app?.activeModelId ?? t('diag.app.noneSelected')}</dd>
          <dt>{t('diag.app.profile')}</dt>
          <dd>{app?.hardwareProfile ?? t('diag.app.unknown')}</dd>
          <dt>{t('diag.app.runtime')}</dt>
          <dd>{runtimeStatusLine(runtime, i18n)}</dd>
          <dt>{t('diag.app.acceleration')}</dt>
          <dd>{accelerationLabel(runtime, currentGpu, i18n)}</dd>
          {(app?.engineProblems ?? []).map((p) => (
            <Fragment key={p.family}>
              <dt>{engineProblemLabel(p, i18n)}</dt>
              <dd>{engineProblemLine(p, i18n)}</dd>
            </Fragment>
          ))}
          <dt>{t('diag.localApi.label')}</dt>
          <dd>{localApiStatusLine(app?.localApi, i18n)}</dd>
          <dt>{t('diag.app.runtimeBuild')}</dt>
          <dd>
            {install
              ? `llama.cpp ${install.version} (${install.backend})`
              : t('diag.app.noInstallMarker')}
          </dd>
          {versionLines.length > 0 && (
            <>
              <dt>{t('diag.app.engineVersions')}</dt>
              <dd>{versionLines.join('; ')}</dd>
            </>
          )}
        </dl>
        {settings?.gpuAutoDisabled && (
          <Banner
            tone="info"
            action={
              settings.gpuMode === 'auto' ? (
                <Button size="sm" onClick={() => void tryGpuAgain()}>
                  {t('diag.gpu.tryAgain')}
                </Button>
              ) : undefined
            }
          >
            {t('diag.gpu.compat')}{' '}
            {settings.gpuMode === 'auto' ? t('diag.gpu.tryHint') : t('diag.gpu.offHint')}
          </Banner>
        )}
        {/* CODE-27: the re-probe's failure, in context under the button that triggered it.
            SH-2 (#145): always-mounted so the FIRST failure is announced. */}
        <ErrorBanner
          message={gpuRetryError ? t('diag.gpu.tryFailed', { error: gpuRetryError }) : null}
          t={t}
        />
        <div className="actions">
          <Button size="sm" onClick={() => void refreshStatus()}>
            {t('diag.refresh')}
          </Button>
          <Button
            size="sm"
            title={t('diag.copyTitle')}
            onClick={() =>
              copyReport(
                withEnglishCopy(i18n, (tr) =>
                  buildAppRuntimeReport(app, drive, updates, runtime, currentGpu, install, tr, engineVersions)
                )
              )
            }
          >
            {t('diag.copy')}
          </Button>
        </div>
      </div>

      {/* The benchmark card is a SUPPORT ARTIFACT (§5 item 22 (b), owner decision 2026-09-08):
          the raw measurement rows plus Copy, and nothing else. The Performance screen owns both
          the answer and the action — "Check this computer" / "Check again" call the very
          `runBenchmark()` this card used to duplicate — and it answers in plain words what the
          two interpretive rows here answered worse: the assigned profile, and a "Recommended
          model" that was the check's HISTORICAL pick (a live-vs-history confusion source the
          PR #303 audit named). No `ErrorBanner` either: SH-2 (#145) exists so the FIRST failure
          of an ACTION is announced, and with the action gone this one could never fill — the
          property lives on for "Try GPU again" below and for Performance's own action. */}
      <div className="card">
        <h2>{t('diag.bench.title')}</h2>
        <p className="hint">{t('diag.bench.hint')}</p>
        {!bench ? (
          // Without a check the card would otherwise be a heading over nothing — say where the
          // check lives. A text pointer, not a button: no Settings tab navigates today, and
          // Diagnostics is deliberately quieter than a destination screen.
          <p className="hint">{t('diag.bench.empty')}</p>
        ) : (
          <>
            <div className="actions">
              <Button
                size="sm"
                title={t('diag.copyTitle')}
                onClick={() => copyReport(withEnglishCopy(i18n, (tr) => buildBenchmarkReport(bench, tr)))}
              >
                {t('diag.copy')}
              </Button>
            </div>
            {/* Match the 8px gap the .actions row has above it, so the results don't
                crowd the buttons. */}
            <dl className="kv mt-2">
              <dt>{t('diag.bench.ram')}</dt>
              <dd>{bench.ramGb > 0 ? `${fmt1(bench.ramGb, lang)}${unitJoin(lang)}GB` : t('diag.app.unknown')}</dd>
              <dt>{t('diag.bench.cpu')}</dt>
              <dd>
                {bench.cpuModel || t('diag.app.unknown')}
                {bench.cpuCores > 0 ? keepTogether(tCount('diag.bench.cores', bench.cpuCores)) : ''}
              </dd>
              <dt>{t('diag.bench.osArch')}</dt>
              <dd>
                {bench.os || t('diag.app.unknown')} ({bench.arch || t('diag.app.unknown')})
              </dd>
              <dt>{t('diag.bench.gpu')}</dt>
              <dd>{bench.gpu ?? t('diag.bench.notDetected')}</dd>
              <dt>{t('diag.bench.effectiveRead')}</dt>
              <dd>{effectiveReadValue(bench, i18n, unitJoin(lang))}</dd>
              <dt>{t('diag.bench.driveWrite')}</dt>
              <dd>
                {bench.driveWriteMbps != null
                  ? `${fmtNum(bench.driveWriteMbps, lang)}${unitJoin(lang)}MB/s`
                  : t('diag.bench.notMeasured')}
              </dd>
              <dt>{t('diag.bench.tokens')}</dt>
              <dd>{tokensPerSecondValue(bench, i18n)}</dd>
              <dt>{t('diag.bench.lastRun')}</dt>
              <dd>{lastRunValue(bench, i18n)}</dd>
            </dl>

            {bench.warnings.length > 0 && (
              <ul className="benchmark-warnings">
                {/* Warnings are persisted canonical English inside lastBenchmark —
                    the D-L4 display map translates the known set at render. */}
                {bench.warnings.map((w, i) => (
                  <li key={i} className="hint">
                    {localizeServerCopy(t, w)}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="card">
        <h2>{t('diag.system.title')}</h2>
        {drive ? (
          <dl className="kv">
            <dt>{t('diag.system.osPlatform')}</dt>
            <dd>{drive.platform} ({drive.arch})</dd>
            <dt>{t('diag.system.freeSpace')}</dt>
            <dd>
              {drive.freeBytes != null
                ? `${fmt1(drive.freeBytes / 1e9, lang)}${unitJoin(lang)}GB`
                : t('diag.app.unknown')}
            </dd>
            {/* #122: the images/ history footprint — runaway growth here threatens the lock
                path's re-encrypt free-space need, so it must be visible where storage is. */}
            <dt>{t('diag.system.imagesSize')}</dt>
            <dd>
              {drive.imagesBytes != null ? formatSize(drive.imagesBytes, lang) : t('diag.app.unknown')}
            </dd>
          </dl>
        ) : (
          <p className="hint">{t('diag.system.loadFailed')}</p>
        )}
      </div>

      <div className="card">
        <h2>{t('diag.paths.title')}</h2>
        {drive ? (
          <dl className="kv">
            <dt>{t('privacy.data.driveRoot')}</dt>
            <dd>{drive.rootPath}</dd>
            <dt>{t('privacy.data.workspace')}</dt>
            <dd>{drive.workspacePath}</dd>
            <dt>{t('privacy.data.models')}</dt>
            <dd>{drive.modelsPath}</dd>
            <dt>{t('privacy.data.logs')}</dt>
            <dd>{drive.logsPath}</dd>
            {/* #1146: main names it only with the data on the computer: on a drive the app file is on that drive. */}
            {dataPlace?.startedFrom !== undefined && (
              <>
                <dt>{t('diag.paths.startedFrom')}</dt>
                <dd>{dataPlace.startedFrom}</dd>
              </>
            )}
            <dt>{t('diag.paths.prepared')}</dt>
            <dd>{t(preparedKey(drive.isPreparedDrive, dataPlace))}</dd>
            <dt>{t('diag.paths.writable')}</dt>
            <dd>{drive.writable ? t('diag.paths.yes') : t('diag.paths.no')}</dd>
          </dl>
        ) : (
          <p className="hint">{t('diag.paths.loadFailed')}</p>
        )}
      </div>

      <div className="card">
        <h2>{t('diag.activity.title')}</h2>
        <p className="hint">{t('diag.activity.hint')}</p>
        <div className="actions">
          <Button
            size="sm"
            onClick={() => {
              setShowActivity((v) => !v)
              if (!showActivity) void loadActivity()
            }}
          >
            {showActivity ? t('diag.activity.hide') : t('diag.activity.show')}
          </Button>
          {showActivity && (
            <>
              <Button size="sm" onClick={() => void loadActivity()}>
                {t('diag.refresh')}
              </Button>
              <Button size="sm" onClick={() => void exportActivity()}>
                {t('diag.activity.export')}
              </Button>
            </>
          )}
        </div>
        {showActivity && (
          <>
            {events != null && events.length > 0 && (
              <label className="hint hint-block mt-2">
                {t('diag.activity.filterShow')}{' '}
                <select
                  className="select"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                >
                  <option value="all">{t('diag.activity.filterAll')}</option>
                  {[...new Set(events.map((ev) => ev.type))].map((type) => (
                    <option key={type} value={type}>
                      {auditLabel(type, t)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {events == null ? (
              <p className="hint">{t('diag.activity.loading')}</p>
            ) : events.length === 0 ? (
              <p className="hint">{t('diag.activity.empty')}</p>
            ) : (
              <ul className="activity-list">
                {events
                  .filter((ev) => typeFilter === 'all' || ev.type === typeFilter)
                  .map((ev) => (
                    <li key={ev.id} className="hint">
                      <span className="activity-time">
                        {new Date(ev.createdAt).toLocaleString(lang)}
                      </span>{' '}
                      —{' '}
                      {tNodes(t, 'common.labelValue', {
                        label: <strong>{auditLabel(ev.type, t)}</strong>,
                        value: ev.message
                      })}
                    </li>
                  ))}
              </ul>
            )}
            {moreAvailable && (
              <Button size="sm" onClick={() => void loadMoreActivity()}>
                {t('diag.activity.earlier')}
              </Button>
            )}
          </>
        )}
      </div>

      <div className="card">
        <h2>{t('diag.logs.title')}</h2>
        <p className="hint">
          {t('diag.logs.hintBefore')}
          <code>logs/app.log</code>
          {t('diag.logs.hintAfter')}
        </p>
        <div className="actions">
          <Button
            size="sm"
            onClick={() => {
              setShowLogs((v) => !v)
              if (!showLogs) void refreshLogs()
            }}
          >
            {showLogs ? t('diag.logs.hide') : t('diag.logs.show')}
          </Button>
          {showLogs && (
            <Button size="sm" onClick={() => void refreshLogs()}>
              {t('diag.refresh')}
            </Button>
          )}
          <Button size="sm" title={t('diag.copyTitle')} onClick={() => void copyLogs()}>
            {t('diag.copy')}
          </Button>
          <Button size="sm" onClick={() => void saveLogs()}>
            {t('diag.logs.save')}
          </Button>
        </div>
        {showLogs && (
          <pre className="log-tail">
            {logTail == null
              ? t('diag.activity.loading')
              : logTail.length === 0
                ? t('diag.logs.empty')
                : logTail.join('\n')}
          </pre>
        )}
      </div>
    </>
  )
}
