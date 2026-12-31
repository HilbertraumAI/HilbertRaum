import { useEffect, useRef, useState } from 'react'
import type { EngineDownloadJob, EngineOptionalFamily, EngineStatus, PolicyStatus } from '@shared/types'
import { friendlyIpcError } from './errors'
import { computeDownloadGate } from './downloadGate'
import { useT } from '../i18n'

// Shared by the Knowledge-packs panel notice AND the Models screen's quiet row (#339 P8-2, the
// owner's ruling): both entry points install the SAME optional family (`kiwix_tools`) through
// the SAME confirm dialog (`KnowledgePackToolsDialog.tsx`), so this hook carries the one
// poll/cancel/remembered-job pattern instead of two copies that could drift — it mirrors
// ModelsScreen's own engine-job handling (`ModelsScreen.tsx` ~340-372 poll, ~905-985 banner).

const JOB_LIVE: ReadonlySet<EngineDownloadJob['status']> = new Set([
  'queued',
  'downloading',
  'verifying',
  'extracting'
])

// Module-scoped (like ModelsScreen's `rememberedEngineJob`): a remount during a LIVE install —
// leaving and re-entering the Documents screen, or the Models screen — keeps showing progress
// instead of losing the job.
let rememberedJob: EngineDownloadJob | null = null

export interface KnowledgePackToolsInstall {
  /** The `kiwix_tools` entry of `optionalFamilies` — null while loading, absent, or installed. */
  family: EngineOptionalFamily | null
  /** The status is read and lists no build of the tools for this computer: there is no install to offer (#1137). */
  noBuild: boolean
  downloadsEnabled: boolean
  /** Why downloads are blocked, or null when they are allowed, the policy is not read (#1105) or there is `noBuild`. */
  blockedReason: string | null
  /** `blockedReason` answers a press: it belongs in the live region, or a screen reader hears nothing (#1137). */
  reasonAnnounced: boolean
  job: EngineDownloadJob | null
  /** `job` is in a live (queued/downloading/verifying/extracting) state. */
  live: boolean
  /** The details could not be read, or a start or cancel was refused, as friendly copy. */
  error: string | null
  /** Install (or "Try again") can be pressed: the dialog can open, or a failed read can be repeated (#1137). */
  canRequest: boolean
  /** Its press: reads the details again if that failed. True when the consent dialog can open. */
  request: () => Promise<boolean>
  start: () => Promise<void>
  cancel: () => Promise<void>
}

/**
 * `active` gates the lazy `getEngineStatus`/`getPolicy` fetch: the caller passes `false` while
 * the affordance need not exist yet — PacksPanel: `toolsInstalled` is true; ModelsScreen: the
 * family isn't in `missingOptionalFamilies` — so the existing PacksPanel tests (which stub only
 * `getKnowledgePackStatus`/`listKnowledgePacks`) keep passing untouched, and `assertNoUnexpected
 * ApiCalls()` stays meaningful. The fetch runs once per `active` transition to true, not on
 * every render, and again on each `request` after it failed (#1137). `onDone` fires exactly
 * once, on the `done` transition only (never `failed` / `cancelled`) — the caller re-derives its
 * own install state from its own refresh instead of this hook guessing at it.
 */
export function useKnowledgePackToolsInstall(
  active: boolean,
  onDone: () => void
): KnowledgePackToolsInstall {
  const { t } = useT()
  const [family, setFamily] = useState<EngineOptionalFamily | null>(null)
  const [noBuild, setNoBuild] = useState(false)
  const [policy, setPolicy] = useState<PolicyStatus | null>(null)
  const [job, setJob] = useState<EngineDownloadJob | null>(rememberedJob)
  // Two errors: a job's end drops a refused start or cancel, never the read failure, which Install is there to repeat.
  const [readError, setReadError] = useState<string | null>(null)
  const [rereading, setRereading] = useState(false)
  const rereadingRef = useRef(false)
  const [reread, setReread] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const jobRef = useRef<EngineDownloadJob | null>(rememberedJob)
  const mountedRef = useRef(true)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const fetchedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Lazy load: only once `active` and only once per mount (a re-render while active stays true
  // must not re-fetch).
  useEffect(() => {
    if (!active || fetchedRef.current) return
    fetchedRef.current = true
    void readDetails()
  }, [active])

  /** Read the tools' details and the policy. True when the consent dialog can open with them. */
  async function readDetails(): Promise<boolean> {
    try {
      const [engine, p]: [EngineStatus | undefined, PolicyStatus | undefined] = await Promise.all([
        window.api.getEngineStatus(),
        window.api.getPolicy()
      ])
      if (!mountedRef.current) return false
      // `?.` tolerates an older/partial preload (or a test stub that never supplied these) —
      // same defensive shape as ModelsScreen's own `getEngineStatus?.()` degrade.
      const missing = engine?.optionalFamilies?.find((f) => f.family === 'kiwix_tools' && !f.installed) ?? null
      setFamily(missing)
      // The list names every optional tool with a build here, installed or not; a status without the list says nothing.
      setNoBuild(engine?.optionalFamilies?.some((f) => f.family === 'kiwix_tools') === false)
      setPolicy(p ?? null)
      setReadError(null)
      return missing != null && computeDownloadGate(p ?? null, t).downloadsEnabled
    } catch (e) {
      if (mountedRef.current) setReadError(friendlyIpcError(e))
      return false
    }
  }

  /**
   * Install / "Try again" was pressed. After a failed read the details are read again (#1137): its error goes
   * meanwhile, so that the same one is announced again, but the button stays enabled and keeps the focus.
   */
  async function request(): Promise<boolean> {
    if (rereadingRef.current) return false // pressed twice: the first read answers both
    if (readError == null) return true
    rereadingRef.current = true
    setRereading(true)
    setReread(true)
    const ready = await readDetails()
    rereadingRef.current = false
    if (mountedRef.current) setRereading(false)
    return ready
  }

  // Poll the live install job (same async-with-polling shape as ModelsScreen's engine poll).
  useEffect(() => {
    jobRef.current = job
    rememberedJob = job
    if (!job || !JOB_LIVE.has(job.status)) return
    const timer = setInterval(() => {
      window.api
        .getEngineJob(job.jobId)
        .then((next) => {
          if (!mountedRef.current) return
          // A response for a job that is no longer current (a new install accepted meanwhile)
          // must never overwrite the newer job (mirrors ModelsScreen's F2/B1 guard).
          if (jobRef.current?.jobId !== job.jobId || next.jobId !== job.jobId) return
          showJob(next)
          // Fire exactly once, on the live → 'done' transition (never 'failed' / 'cancelled',
          // and never again once polling has already stopped — 'done' drops out of JOB_LIVE so
          // the interval above is not rescheduled on the next effect run).
          if (next.status === 'done' && JOB_LIVE.has(jobRef.current?.status ?? 'done')) {
            onDoneRef.current()
          }
        })
        .catch(() => undefined)
    }, 1000)
    return () => clearInterval(timer)
  }, [job?.jobId, job?.status])

  /** The job's next state. Its end also drops the refusal of a Cancel pressed while it ran (#1105). */
  function showJob(next: EngineDownloadJob): void {
    setJob(next)
    if (!JOB_LIVE.has(next.status)) setError(null)
  }

  async function start(): Promise<void> {
    setError(null)
    try {
      const started = await window.api.downloadEngine({ families: ['kiwix_tools'] })
      rememberedJob = started
      if (mountedRef.current) setJob(started)
    } catch (e) {
      if (mountedRef.current) setError(friendlyIpcError(e))
    }
  }

  async function cancel(): Promise<void> {
    if (!job) return
    setError(null) // a second refusal is announced again (#1137)
    try {
      const next = await window.api.cancelEngineDownload(job.jobId)
      rememberedJob = next
      if (mountedRef.current) showJob(next)
    } catch (e) {
      if (mountedRef.current) setError(friendlyIpcError(e))
    }
  }

  const gate = computeDownloadGate(policy, t)
  const live = job != null && JOB_LIVE.has(job.status)
  return {
    family,
    noBuild,
    downloadsEnabled: gate.downloadsEnabled,
    // Shown beside the button from the first render on: a policy not read yet, or whose read failed
    // (`error` says so), must not be stated as "disabled by this drive's policy" (#1105).
    blockedReason: policy && !noBuild ? gate.blockedReason : null,
    reasonAnnounced: reread,
    job,
    live,
    // The read failure is about the Install button: while an install runs, only a refused Cancel has something to say (#1137).
    error: error ?? (live || rereading ? null : readError),
    canRequest: readError != null || (gate.downloadsEnabled && family != null),
    request,
    start,
    cancel
  }
}
