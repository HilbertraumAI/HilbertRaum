import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { appendFileSync, closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

// App-update T8.5b (record docs/app-updates.md §6.5 "The file way: the window and the files", "The file way, the internet
// switch and the policy", "Refusals and failures, and who picks their texts", "The audit events"; "The consent"'s main
// half; §8.6): "Install AI engine from a file" through the REAL engine handlers (`engine:installFromFiles`, `engine:plan`,
// `engine:getJob`, `engine:cancel`) against T8.0h's goldens engine-offer/file-way.json and consent.json, read by id,
// never copied. The drive, the app's own yaml and the archives are made from engine-pins/world.json at test time
// (tests/helpers/engine-world.ts). The window's half of both goldens (the texts by word, the buttons, the consent's
// lines) is tests/renderer/EngineFileWay.test.tsx's.
//
// The harness's own: the system's file window is the electron mock's `dialog.showOpenDialog`, answering the case's
// `window.returns` (files written under `<root>/picked/`); the chosen files' reads and the copies' writes go through
// the file way's `EngineFileFs` (`registerEngineIpc`'s `fileFs`), recorded and failing where a case's `faults` and
// `during` say; F-31's calls through `EnginePinFs` as T8.5a's harness does; nothing is fetched (a fetch is a failure of
// the row: the file way uses no network). The drive's yaml and notices refresh (T8.4, §6.5 "The yaml and the notices")
// is handed in as main/index.ts composes it for a packaged build, its line read from the drive's `updates/update.log`
// (`linesOf`). Values other tasks own are left to them: `window`, `before` and an audit `label` (the window's suite;
// the label: DiagnosticsActivity.test.tsx).

type Json = Record<string, unknown>

const spies = vi.hoisted(() => ({
  handlers: new Map<string, unknown>(),
  dialog: { calls: [] as unknown[][], answer: null as null | (() => Promise<{ canceled: boolean; filePaths: string[] }>) },
  free: { value: null as number | null }
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => spies.handlers.set(channel, fn),
    removeHandler: (channel: string) => spies.handlers.delete(channel)
  },
  dialog: {
    showOpenDialog: async (...args: unknown[]) => {
      spies.dialog.calls.push(args)
      return spies.dialog.answer ? spies.dialog.answer() : { canceled: true, filePaths: [] }
    }
  },
  BrowserWindow: { getFocusedWindow: () => null },
  app: { getVersion: () => '0.0.0-test', isPackaged: false, getPath: () => '' }
}))
// install.json in07's free space (`host.free`), as T8.5a's harness gives it.
vi.mock('../../src/main/services/disk-space', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../src/main/services/disk-space')>()
  return { ...orig, freeBytes: async (path: string) => spies.free.value ?? (await orig.freeBytes(path)) }
})

import { IPC } from '../../src/shared/ipc'
import type { AppContext } from '../../src/main/services/context'
import type { FetchFn } from '../../src/main/services/assets'
import { registerEngineIpc } from '../../src/main/ipc/registerEngineIpc'
import { setEngineOfferRunningVersion } from '../../src/main/services/engine-offer'
import { NODE_ENGINE_FILE_FS, type EngineFileFs, type EngineFileHandle } from '../../src/main/services/engine-files'
import {
  cleanUpEngineStages,
  clearEngineInstallInterrupted,
  enginePruneStep,
  NODE_ENGINE_PIN_FS,
  setEnginePinBundle,
  type EnginePinFs
} from '../../src/main/services/engine-pins'
import { tMain } from '../../src/main/services/i18n'
import { log } from '../../src/main/services/logging'
import { EngineDownloadManager, makeTarExtractor, recoverEngineSwaps } from '../../src/main/services/runtime-download'
import { engineProblemFor, reportEngineProblem, resetEngineProblemsForTest } from '../../src/main/services/runtime/engine-load'
import { updateSettings } from '../../src/main/services/settings'
import { readKeptEnvelope } from '../../src/main/services/updates/kept-envelope'
import { createPostUpdateHook } from '../../src/main/services/updates/post-update'
import { driveDefinitionsStep } from '../../src/main/services/updates/drive-definitions'
import { NODE_RECONCILE_FS } from '../../src/main/services/updates/reconcile'
import { validateRuntimeSources } from '../../src/shared/runtime-sources'
import type { EngineDownloadJob, EngineDownloadPreview, EngineFilesAnswer, EngineProblem } from '../../src/shared/types'
import {
  ARCH_OK,
  ARCHIVES,
  KEYS,
  OS,
  REPO_YAML,
  WORLD,
  applySet,
  archiveName,
  at,
  checkAfter,
  dropDrive,
  fill,
  golden,
  makeDrive,
  onHost,
  sameLength,
  snapshot,
  type Drive
} from '../helpers/engine-world'
import { hangBudgetMs, testBudgetMs, until } from '../helpers/hang-budget'
import { invoke, type IpcHandlers } from '../helpers/ipc'
import { closePerformanceFixture, ctxWith, seededDb } from '../helpers/performance-fixture'
import { workspaceStandIn } from '../helpers/workspace-stand-in'

const handlers = spies.handlers as IpcHandlers

// ---- the goldens

interface Chosen {
  archive?: string
  sizeOf?: string
  otherBytes?: boolean
  text?: string
  as: string
  onlyOn?: string[]
}
interface Fault {
  op: string
  path: string
  code: string
  syscall: string
  every?: boolean
}
type Named = string | { name: string; onlyOn?: string[] }
interface FwExpect {
  answer?: 'started' | 'cancelled' | 'refused'
  word?: string
  fileWindow?: string
  jobEnd?: { result: 'done' | 'failed'; reason?: string; files?: string[]; missing?: Named[]; why?: string }
  ignored?: string[]
  progress?: string
  after?: { paths?: Record<string, unknown>; rest?: string }
  audit?: Json[]
  neverLogged?: string[]
  while?: Array<{ at: string; path: string; is: string }>
  never?: string[]
  linesOf?: Record<string, string[]>
}
interface FwCase {
  id: string
  host: { os: string[]; running: string; workspace?: string; free?: string; internet?: string; policy?: Json }
  drive: { base: string; set?: Record<string, Json | null> }
  yamlChange?: Record<string, Json>
  event: {
    call?: { channel: string; arg: unknown }
    window: string | { returns: Chosen[] }
    given?: string
    during?: { after: string; append?: { path: string; bytes: number }; click?: string; lock?: boolean; set?: string }
    faults?: Fault[]
  }
  expect: FwExpect
}
interface CsCase {
  id: string
  host: { os: string[]; running: string }
  drive: { base: string; set?: Record<string, Json | null> }
  event: { start: boolean; click: string }
  expect: { dialog: { kind?: string; items?: Array<{ family: string; archives: Array<string | { key: string; onlyOn: string[] }> }>; keys?: string[]; notKeys?: string[] } }
}

const FILE_WAY = golden<{ window: { title: string; properties: string[]; filters: Array<{ name: string; extensions: string[] }> }; cases: FwCase[] }>(
  'engine-offer/file-way.json'
)
const CONSENT = golden<{ cases: CsCase[] }>('engine-offer/consent.json')
const fw = (id: string): FwCase => FILE_WAY.cases.find((c) => c.id === id)!
const DEFAULT_ARG = { families: ['llama_cpp', 'whisper_cpp'] }

/** `{name:<archive key>}` -> the archive's name; anything else as written. */
const nameOf = (raw: string): string => {
  const m = /^\{name:(.+)\}$/.exec(fill(raw))
  return m ? archiveName(m[1]!) : raw
}
const namesOf = (list: readonly Named[]): string[] =>
  list.filter((n) => onHost(n)).map((n) => nameOf(typeof n === 'string' ? n : n.name))

// ---- one run

interface Run {
  d: Drive
  ctx: AppContext
  mgr: EngineDownloadManager
  /** The app's log, every line and its fields. */
  appLog: string[]
  audit: Array<{ type: string; message: string; meta: Json }>
  fetched: string[]
  /** What the file way did with its files: `open <path>`, `read <path>`, `create <path>`, `rename <a> <b>`, `remove <path>`. */
  fileActs: string[]
  /** The case's `while` checks, by `at`: whether the path stood then. */
  whileSeen: Map<string, boolean>
  /** A job seen during its copy (`engine:getJob`). */
  copying: EngineDownloadJob | null
  unlocked: boolean
  busy: boolean
  stopNotices: number
}

const errnoOf = (f: Pick<Fault, 'code' | 'syscall'>): Error =>
  Object.assign(new Error(`${f.code}: ${f.syscall} (a fault the harness made)`), { code: f.code, syscall: f.syscall })

/** The chosen files' bytes (schema.md `window.returns`). */
function pickBytes(p: Chosen): Buffer {
  if (p.archive !== undefined) return ARCHIVES.get(fill(p.archive))!
  if (p.sizeOf !== undefined) return Buffer.alloc(ARCHIVES.get(fill(p.sizeOf))!.length, 0x5a) // another file of that size
  if (p.text !== undefined) return Buffer.from(p.text, 'utf8')
  throw new Error(`a pick this harness does not build: ${JSON.stringify(p)}`)
}

/** The start (schema.md `start`, as T8.5a's harness runs it): the start's cleanup beside `recoverEngineSwaps`, then the hook. */
async function startApp(d: Drive): Promise<void> {
  clearEngineInstallInterrupted()
  setEnginePinBundle(d.bundle)
  recoverEngineSwaps(d.root, d.bundle, { log: () => undefined, warn: () => undefined })
  await cleanUpEngineStages({ rootPath: d.root, bundledDir: d.bundle, platform: OS, fs: NODE_ENGINE_PIN_FS })
  const hook = createPostUpdateHook({
    packaged: true,
    resourcesPath: d.resources,
    bundledManifestsDir: null,
    fs: NODE_RECONCILE_FS,
    steps: { prune: enginePruneStep({ bundledDir: d.bundle, fs: NODE_ENGINE_PIN_FS, stagingFs: NODE_RECONCILE_FS, readKept: readKeptEnvelope, jobRuns: () => false }) }
  })
  await hook.run({ root: d.root, updatesDir: join(d.root, 'updates'), platform: OS, system: OS, runningVersion: d.running, keys: KEYS, envelopes: new Map(), log: () => undefined })
}

interface FileHooks {
  /** After a chosen file's size was read from its handle. */
  afterSize?: (path: string) => void
  /** Before the first byte is written to a copy. */
  firstWrite?: (path: string) => void | Promise<void>
  /** Before each write to a copy (a row's fault). */
  write?: (path: string) => void
  /** Before a copy is opened again for its hash. */
  hashOpen?: (path: string) => void
  /** After an accepted copy's rename. */
  renamed?: (to: string) => void
  /** A rename's own outcome (a row's fault). */
  rename?: (from: string, to: string) => void
}

/** The file way's file system, recorded and failing where the case says. */
function fileFsFor(r: Run, faults: readonly Fault[], hooks: FileHooks): EngineFileFs {
  const base = NODE_ENGINE_FILE_FS
  const fault = (op: string, path: string): Fault | undefined => faults.find((f) => f.op === op && at(r.d.root, f.path) === path)
  let wrote = false
  const wrap = (path: string, h: EngineFileHandle, own: boolean): EngineFileHandle => ({
    size: async () => {
      const size = await h.size()
      if (!own) hooks.afterSize?.(path)
      return size
    },
    read: async (buffer, length) => {
      const f = fault('read', path)
      if (f) throw errnoOf(f)
      r.fileActs.push(`read ${path}`)
      return h.read(buffer, length)
    },
    write: async (buffer, length) => {
      if (!wrote) {
        wrote = true
        await hooks.firstWrite?.(path)
      }
      hooks.write?.(path)
      return h.write(buffer, length)
    },
    sync: () => h.sync(),
    close: () => h.close()
  })
  return {
    openRead: async (path) => {
      if (basename(path).startsWith('incoming-')) hooks.hashOpen?.(path)
      r.fileActs.push(`open ${path}`)
      return wrap(path, await base.openRead(path), basename(path).startsWith('incoming-'))
    },
    create: async (path) => {
      r.fileActs.push(`create ${path}`)
      return wrap(path, await base.create(path), true)
    },
    rename: async (from, to) => {
      hooks.rename?.(from, to)
      await base.rename(from, to)
      r.fileActs.push(`rename ${from} ${to}`)
      hooks.renamed?.(to)
    },
    remove: async (path) => {
      r.fileActs.push(`remove ${path}`)
      await base.remove(path)
    }
  }
}

/** F-31's calls (as T8.5a's harness), failing where the case's `faults` say. */
function pinFsFor(r: Run, faults: readonly Fault[]): EnginePinFs {
  const base = NODE_ENGINE_PIN_FS
  return {
    ...base,
    rename: async (a, b) => {
      const f = faults.find((x) => x.op === 'rename' && at(r.d.root, x.path) === a)
      if (f) throw errnoOf(f)
      await base.rename(a, b)
    }
  }
}

/** A fetch that never answers until it is aborted (another engine job's download), recorded. */
function hangingFetch(r: Run): FetchFn {
  return ((url: string | URL | Request, init?: { signal?: AbortSignal }) => {
    r.fetched.push(String(url))
    return new Promise((_resolve, reject) => {
      const signal = init?.signal
      const stop = (): void => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      if (signal?.aborted) stop()
      else signal?.addEventListener('abort', stop, { once: true })
    })
  }) as unknown as FetchFn
}

/** A fetch that serves the world's archives from memory (the download way's rows). */
function worldFetch(r: Run): FetchFn {
  const byUrl = new Map(Object.entries(WORLD.archives.entries).map(([key, a]) => [a.url, key]))
  return (async (url: string | URL | Request) => {
    r.fetched.push(String(url))
    const key = byUrl.get(String(url))
    if (key === undefined) return new Response('', { status: 404 })
    const bytes = new Uint8Array(ARCHIVES.get(key)!)
    return new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } })
  }) as unknown as FetchFn
}

interface Setup {
  faults?: readonly Fault[]
  hooks?: (r: Run) => FileHooks
  fetch?: (r: Run) => FetchFn
}

/** The app on the case's drive: the start, the engine IPC over a context whose lock, answer and audit the case drives. */
async function open(d: Drive, setup: Setup = {}): Promise<Run> {
  const db = seededDb(d.root)
  const r = { d, appLog: [], audit: [], fetched: [], fileActs: [], whileSeen: new Map(), copying: null, unlocked: true, busy: false, stopNotices: 0 } as unknown as Run
  const runtime = {
    ...(ctxWith(d.root, db) as unknown as { runtime: Json }).runtime,
    isGenerating: () => r.busy,
    stop: async () => undefined,
    // T8.8 E13: no model loaded, as the switch's "still running" test reads it (an entry at the pin, after its pause).
    activeModelId: () => null
  }
  r.ctx = ctxWith(d.root, db, {
    workspace: workspaceStandIn({ unlocked: () => r.unlocked }),
    bundledManifestsDir: d.bundle,
    runtime,
    embedder: {},
    audit: (type: string, message: string, meta: Json) => r.audit.push({ type, message, meta })
  })
  for (const level of ['info', 'warn', 'error'] as const) {
    vi.spyOn(log, level).mockImplementation((m: string, meta?: unknown) => {
      r.appLog.push(`${m} ${JSON.stringify(meta ?? null)}`)
    })
  }
  r.mgr = new EngineDownloadManager({
    fetchImpl: (setup.fetch ?? hangingFetch)(r),
    pinFs: pinFsFor(r, setup.faults ?? []),
    extractImpl: makeTarExtractor(),
    log: (m, meta) => log.info(m, meta)
  })
  setEngineOfferRunningVersion(d.running)
  registerEngineIpc(r.ctx, r.mgr, {
    fileFs: fileFsFor(r, setup.faults ?? [], setup.hooks?.(r) ?? {}),
    // §6.5 "The yaml and the notices" (T8.4), as main/index.ts composes it in a packaged build: this drive and the app's
    // bundle; the line through the step's own appender (update-log.ts's) into the drive's update.log.
    driveDefinitions: driveDefinitionsStep({
      packaged: true,
      paths: { rootPath: d.root, isPreparedDrive: true },
      platform: OS,
      resourcesPath: d.resources,
      bundledManifestsDir: d.bundle
    })
  })
  return r
}

/** The drive's `updates/update.log` lines of `event`, without their time field. */
function updateLogLines(d: Drive, event: string): string[] {
  const file = join(d.root, 'updates', 'update.log')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.split(' ')[2] === event)
    .map((line) => line.replace(/\s+t=\S+\s*$/, ''))
}

/** The job's end as `engine:getJob` answers it once the manager is free. */
async function settled(r: Run, jobId: string, label: string): Promise<EngineDownloadJob> {
  await until(() => r.mgr.activeJob() === null, `${label}: the job ended`, 30_000)
  return (await invoke(handlers, IPC.getEngineJob, jobId)).result as EngineDownloadJob
}

const dropped: Drive[] = []
afterEach(async () => {
  spies.dialog.calls.length = 0
  spies.dialog.answer = null
  spies.free.value = null
  vi.restoreAllMocks()
  await closePerformanceFixture()
  for (const d of dropped.splice(0)) dropDrive(d)
})

/** A drive for `c`: its base and set, the picked files under `<root>/picked/`, the host's policy; returns it and its files. */
function driveFor(c: Pick<FwCase, 'drive' | 'host' | 'yamlChange' | 'event'>): { d: Drive; chosen: string[] } {
  const d = makeDrive(c.drive, c.host.running, c.yamlChange)
  dropped.push(d)
  const chosen: string[] = []
  if (typeof c.event.window === 'object') {
    for (const p of c.event.window.returns.filter(onHost)) {
      const path = at(d.root, p.as)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, pickBytes(p))
      chosen.push(path)
    }
  }
  if (c.host.policy) {
    mkdirSync(join(d.root, 'config'), { recursive: true })
    writeFileSync(join(d.root, 'config', 'policy.json'), JSON.stringify({ network: c.host.policy }))
  }
  return { d, chosen }
}

/** #1118: the app's log calls no install from a file a download, from its start to its end (`<os>@<P>.download` is a folder's name). */
function expectNoDownloadLogged(label: string, r: Run): void {
  expect(r.appLog.some((line) => line.startsWith('Engine install from a file started')), `${label}: its start in the app's log`).toBe(true)
  expect(r.appLog.filter((line) => /(?<!\.)download/i.test(line)), `${label}: called a download in the app's log`).toEqual([])
}

async function runFileCase(c: FwCase): Promise<void> {
  const restore = /at one length/.test(c.event.given ?? '') ? sameLength('llama_cpp:{rt}:b13000:cpu', 'whisper_cpp:{rt}:v1.8.7') : (): void => undefined
  try {
    resetEngineProblemsForTest()
    const { d, chosen } = driveFor(c)
    const before = snapshot(d.root)
    const e = c.expect
    const during = c.event.during
    const whileAt = (match: RegExp): { path: string } | undefined => {
      const w = e.while?.find((x) => match.test(x.at))
      return w ? { path: at(d.root, fill(w.path).replace(/\{name:([^}]+)\}/g, (_m, key: string) => archiveName(key))) } : undefined
    }
    const r = await open(d, {
      faults: c.event.faults ?? [],
      hooks: (run) => ({
        afterSize: (path) => {
          if (during?.append && path === at(d.root, during.append.path)) appendFileSync(path, Buffer.alloc(during.append.bytes, 0x21))
        },
        firstWrite: async () => {
          const id = run.mgr.activeJob()
          if (id !== null) run.copying = (await invoke(handlers, IPC.getEngineJob, id)).result as EngineDownloadJob
          if (during?.click === "the job's Cancel" && id !== null) await invoke(handlers, IPC.cancelEngineDownload, id)
          if (during?.lock) run.unlocked = false
          if (during?.set && /internet switch turned off/.test(during.set)) run.ctx.installsNetworkSwitched!(false, () => run.stopNotices++)
        },
        hashOpen: () => {
          const w = whileAt(/before its hash/)
          if (w && !run.whileSeen.has('hash')) run.whileSeen.set('hash', existsSync(w.path))
        },
        renamed: () => {
          const w = whileAt(/accepted/)
          if (w && !run.whileSeen.has('accepted')) run.whileSeen.set('accepted', existsSync(w.path))
        }
      })
    })
    await startApp(d)
    // fw19: the free space #986's check reads after the set is whole (in07's, as T8.5a's harness gives it).
    if (c.host.free !== undefined) spies.free.value = 1
    if (c.host.workspace === 'locked') r.unlocked = false
    if (c.host.internet === 'off') updateSettings(r.ctx.db, { allowNetwork: false })
    if (/an answer runs/.test(c.event.given ?? '')) r.busy = true
    if (/`updates\/applying\/` is made/.test(c.event.given ?? '')) mkdirSync(join(d.root, 'updates', 'applying'), { recursive: true })
    if (/unconfirmed\.txt/.test(c.event.given ?? '')) {
      rmSync(at(d.root, 'updates/confirmed/1.1.0_{os}'), { force: true })
      writeFileSync(join(d.root, 'updates', 'unconfirmed.txt'), '1.1.0 271828182845\n')
    }
    let other: string | null = null
    if (/an engine job runs/.test(c.event.given ?? '')) {
      other = (await r.mgr.start({ rootPath: d.root, manifestsDir: d.bundle, gates: { policyAllows: true, settingAllows: true }, families: ['whisper_cpp'], update: true })).jobId
      await until(() => r.fetched.length > 0, `${c.id}: the other job downloads`)
    }
    // fw20, fw21: the same drive refuses the download way (the gate the file way must not read is closed).
    if (c.host.internet === 'off' || c.host.policy) {
      await expect(invoke(handlers, IPC.downloadEngine, { families: ['llama_cpp'], update: true }), `${c.id}: the download way is refused`).rejects.toThrow()
    }
    spies.dialog.answer = async () => (c.event.window === 'closed with no file' ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: chosen })
    const answer = (await invoke(handlers, IPC.installEngineFromFiles, c.event.call?.arg ?? DEFAULT_ARG)).result as EngineFilesAnswer
    const auditAtAnswer = [...r.audit]

    if (e.answer !== undefined) expect(answer.answer, `${c.id}: the answer`).toBe(e.answer)
    if (e.word !== undefined) expect(answer.answer === 'refused' ? answer.word : null, `${c.id}: the word`).toBe(e.word)
    if (e.fileWindow === 'not opened') expect(spies.dialog.calls, `${c.id}: the file window`).toEqual([])
    if (answer.answer !== 'refused') {
      // 6.5 "the window and the files": the window's title, properties and two filters, by key.
      expect(spies.dialog.calls.length, `${c.id}: one file window`).toBe(1)
      expect(spies.dialog.calls[0]!.at(-1), `${c.id}: the file window's options`).toEqual({
        title: tMain(FILE_WAY.window.title as 'main.dialog.importEngine'),
        properties: FILE_WAY.window.properties,
        filters: FILE_WAY.window.filters.map((f) => ({ name: tMain(f.name as 'main.dialog.filterAll'), extensions: f.extensions }))
      })
    }
    let job: EngineDownloadJob | null = null
    if (answer.answer === 'started') {
      job = await settled(r, answer.job.jobId, c.id)
      expect(job.way, `${c.id}: a job of the file way`).toBe('file')
    }
    if (other !== null) {
      expect(auditAtAnswer.filter((a) => a.meta.jobId !== other), `${c.id}: nothing recorded for the refusal`).toEqual([])
      r.mgr.cancel(other)
      await until(() => r.mgr.activeJob() === null, `${c.id}: the other job stopped`)
    }

    if (e.jobEnd !== undefined) {
      expect(answer.answer === 'refused' ? `refused ${answer.word}` : answer.answer, `${c.id}: a job started`).toBe('started')
      expect(job!.status === 'done' ? 'done' : 'failed', `${c.id}: the job's result`).toBe(e.jobEnd.result)
      if (e.jobEnd.result === 'done') expect(job!.fileEnd, `${c.id}: no end word on a done job`).toBeUndefined()
      if (e.jobEnd.reason !== undefined) expect(job!.fileEnd?.reason, `${c.id}: the job's reason`).toBe(e.jobEnd.reason)
      if (e.jobEnd.files !== undefined) expect(job!.fileEnd?.files, `${c.id}: files`).toEqual(e.jobEnd.files)
      if (e.jobEnd.missing !== undefined) expect(job!.fileEnd?.missing, `${c.id}: missing`).toEqual(namesOf(e.jobEnd.missing))
      if (e.jobEnd.why !== undefined) expect(job!.fileEnd?.why, `${c.id}: why`).toBe(e.jobEnd.why)
    }
    if (e.ignored !== undefined) expect(job?.ignored ?? [], `${c.id}: ignored`).toEqual(e.ignored)
    if (e.progress !== undefined) {
      // The progress counts the bytes copied of the bytes to copy (its key and `{pct}` are the window's).
      expect(r.copying?.way, `${c.id}: the copying job`).toBe('file')
      expect(r.copying?.status, `${c.id}: the copying job's phase`).toBe('downloading')
      expect(r.copying?.totalBytes, `${c.id}: the bytes to copy`).toBeGreaterThan(0)
    }
    for (const w of e.while ?? []) {
      const key = /before its hash/.test(w.at) ? 'hash' : 'accepted'
      expect(r.whileSeen.get(key), `${c.id}: ${w.at}: ${w.path}`).toBe(w.is === 'present')
    }
    for (const p of e.never ?? []) expect(r.fileActs.filter((a) => a === `create ${at(d.root, p)}`), `${c.id}: never ${p}`).toEqual([])
    if (e.after) checkAfter(c.id, d, e.after, before)
    for (const [event, lines] of Object.entries(e.linesOf ?? {})) expect(updateLogLines(d, event), `${c.id}: the ${event} lines`).toEqual(lines.map(fill))
    if (e.audit !== undefined) {
      // The file way's own events: the other engine job of a case (fw12) records its own end.
      const own = r.audit.filter((a) => other === null || a.meta.jobId !== other)
      expect(own.map((a) => a.type), `${c.id}: the audit events`).toEqual(e.audit.map((a) => a.type))
      e.audit.forEach((want, i) => {
        const got = own[i]!
        if (typeof want.messageStarts === 'string') expect(got.message.startsWith(want.messageStarts), `${c.id}: audit ${i} message`).toBe(true)
        for (const key of ['families', 'source', 'trigger', 'target', 'kind', 'reason'] as const) {
          if (want[key] !== undefined) expect(got.meta[key], `${c.id}: audit ${i} ${key}`).toEqual(want[key])
        }
      })
    }
    for (const name of e.neverLogged ?? []) {
      const updateLog = join(d.root, 'updates', 'update.log')
      expect(r.appLog.filter((line) => line.includes(name)), `${c.id}: ${name} in the app's log`).toEqual([])
      expect(r.audit.filter((a) => JSON.stringify(a).includes(name)), `${c.id}: ${name} in an audit event`).toEqual([])
      if (existsSync(updateLog)) expect(readFileSync(updateLog, 'utf8').includes(name), `${c.id}: ${name} in update.log`).toBe(false)
    }
    // The file way uses no network (6.5 "The file way, the internet switch and the policy"), and #782's stop is not its.
    expect(r.fetched.filter(() => other === null), `${c.id}: nothing fetched`).toEqual([])
    expect(r.stopNotices, `${c.id}: no stop notice`).toBe(0)
    if (answer.answer === 'started') expectNoDownloadLogged(c.id, r)
  } finally {
    restore()
  }
}

const runsHere = (os: readonly string[]): boolean => os.includes(OS)

describe.skipIf(!ARCH_OK)('§6.5 golden: "Install AI engine from a file" (engine-offer/file-way.json)', () => {
  it.for(FILE_WAY.cases.map((c) => [c.id, c] as const))('%s', { timeout: testBudgetMs(60_000) }, async ([, c], ctx) => {
    if (!runsHere(c.host.os)) return ctx.skip()
    await runFileCase(c)
  })
})

// ---- the consent's main half (consent.json): what `engine:plan` answers the dialog with, per way.

describe.skipIf(!ARCH_OK)('§6.5 golden: the consent\u{2019}s plan (engine-offer/consent.json; main half)', () => {
  it.for(CONSENT.cases.map((c) => [c.id, c] as const))('%s', { timeout: testBudgetMs(40_000) }, async ([, c], ctx) => {
    if (!runsHere(c.host.os)) return ctx.skip()
    const d = makeDrive(c.drive, c.host.running)
    dropped.push(d)
    await open(d)
    await startApp(d)
    const preview = (await invoke(handlers, IPC.getEnginePlan, { families: ['llama_cpp', 'whisper_cpp'], update: true })).result as EngineDownloadPreview
    const want = c.expect.dialog
    if (want.kind !== undefined) expect(preview.kind).toBe(want.kind)
    if (want.items !== undefined) {
      const urlOf = (key: string): string => WORLD.archives.entries[fill(key)]!.url
      expect(preview.items.map((i) => [i.family, i.url])).toEqual(
        want.items.flatMap((item) => item.archives.filter(onHost).map((a) => [item.family, urlOf(typeof a === 'string' ? a : a.key)]))
      )
    }
    // `perSystem` stands exactly when main says the root holds an app of this system and of another.
    const perSystem = want.keys?.includes('updates.engine.confirm.perSystem') ? true : want.notKeys?.includes('updates.engine.confirm.perSystem') ? false : undefined
    if (perSystem !== undefined) expect(preview.otherSystems === true, 'otherSystems').toBe(perSystem)
  })
})

// ---- the rows the goldens do not reach

describe.skipIf(!ARCH_OK)('§6.5: the file way\u{2019}s rows file-way.json does not reach', () => {
  const FW01 = fw('fw01-the-set-whole')

  // 6.5 "the window and the files": "A release rule, pinned by a T8.5b test row: every engine build of the bundled yaml
  // carries a positive integer `size_bytes`" (the file way matches by it). Its equality with the archive's length is
  // the per-pin-bump rule's (§6.8) and T8.5a's row on the real archives.
  it('the release rule: every engine build of the repo\u{2019}s yaml carries a positive integer size_bytes', () => {
    expect(validateRuntimeSources(REPO_YAML).ok).toBe(true)
    const families = Object.entries(REPO_YAML).filter(([, block]) => Array.isArray((block as { builds?: unknown }).builds))
    expect(families.length).toBeGreaterThan(0)
    for (const [family, block] of families) {
      const builds = (block as { builds: Json[] }).builds
      expect(builds.length, family).toBeGreaterThan(0)
      for (const b of builds) expect(Number.isInteger(b.size_bytes) && (b.size_bytes as number) > 0, `${family} ${String(b.url)}`).toBe(true)
    }
  })

  // 6.5 "Refusals and failures": set (1) in the record's order, each refused before the file window. Each row holds two
  // refusals at once; the first of the list is the answer.
  it.each([
    ['locked before alreadyRunning', 'locked', { locked: true, otherJob: true }],
    ['alreadyRunning before notOffered', 'alreadyRunning', { otherJob: true, applying: true }],
    ['updateBusy before notOffered (no app in updates/previous/, a release-1 family busy)', 'updateBusy', { noPrevious: true, busy: true }],
    ['notOffered before placeholderHash', 'notOffered', { applying: true, placeholder: true }]
  ] as const)('the order: %s', async (_label, word, given) => {
    const c: FwCase = {
      ...FW01,
      drive: 'noPrevious' in given ? { base: FW01.drive.base, set: { 'updates/previous': null } } : FW01.drive,
      yamlChange: 'placeholder' in given ? { llama_cpp: { build: 'llama_cpp:{rt}:b13000', sha256: 'a placeholder' } } : undefined
    }
    const { d, chosen } = driveFor(c)
    const r = await open(d)
    await startApp(d)
    if ('locked' in given) r.unlocked = false
    if ('busy' in given) r.busy = true
    if ('applying' in given) mkdirSync(join(d.root, 'updates', 'applying'), { recursive: true })
    let other: string | null = null
    if ('otherJob' in given) {
      other = (await r.mgr.start({ rootPath: d.root, manifestsDir: d.bundle, gates: { policyAllows: true, settingAllows: true }, families: ['whisper_cpp'], update: true })).jobId
    }
    spies.dialog.answer = async () => ({ canceled: false, filePaths: chosen })
    const answer = (await invoke(handlers, IPC.installEngineFromFiles, DEFAULT_ARG)).result as EngineFilesAnswer
    expect(answer).toEqual({ answer: 'refused', word })
    expect(spies.dialog.calls, 'refused before the file window').toEqual([])
    expect(r.audit.filter((a) => a.meta.jobId !== other), 'nothing recorded').toEqual([])
    if (other !== null) {
      r.mgr.cancel(other)
      await until(() => r.mgr.activeJob() === null, 'the other job stopped')
    }
  }, testBudgetMs(40_000))

  // 6.5: "Main tests the offer again at the job's start": a refusal that lands while the file window is open.
  it('the offer tested again after the window: `updates/applying/` made while it is open refuses notOffered, nothing copied', async () => {
    const { d, chosen } = driveFor(FW01)
    const before = snapshot(d.root)
    const r = await open(d)
    await startApp(d)
    spies.dialog.answer = async () => {
      mkdirSync(join(d.root, 'updates', 'applying'), { recursive: true })
      return { canceled: false, filePaths: chosen }
    }
    const answer = (await invoke(handlers, IPC.installEngineFromFiles, DEFAULT_ARG)).result as EngineFilesAnswer
    expect(answer).toEqual({ answer: 'refused', word: 'notOffered' })
    expect(r.fileActs, 'no file opened').toEqual([])
    expect(r.audit).toEqual([])
    checkAfter('applying while open', d, { paths: { picked: 'unchanged' }, rest: 'runtime' }, before)
  }, testBudgetMs(40_000))

  it.each([
    ['a family the offer does not name', { families: ['kiwix_tools'] }],
    ['no family', { families: [] }],
    ['a list that is not one', { families: 'llama_cpp' }],
    ['no argument', undefined]
  ] as const)('the argument is the consent\u{2019}s families: %s is refused notOffered before the window', async (_label, arg) => {
    const { d } = driveFor(FW01)
    await open(d)
    await startApp(d)
    const answer = (await invoke(handlers, IPC.installEngineFromFiles, arg)).result as EngineFilesAnswer
    expect(answer).toEqual({ answer: 'refused', word: 'notOffered' })
    expect(spies.dialog.calls).toEqual([])
  }, testBudgetMs(40_000))

  // T8.8 E13 (C29; r5 M1, r5 m2 (a)): a family whose only problem is its pin folder's damage (lk08's drive: the pin folder
  // lost its program, the lookup runs `{rt}/`) is not refused the file way: its notice offers it beside the download, and
  // an offline drive repairs the new engine with it. Any other problem of the family still refuses it (`notOffered`, the
  // offer's exclusion as built), before the window.
  const LK08 = golden<{ cases: Array<{ id: string; drive: FwCase['drive'] }> }>('engine-pins/lookup.json').cases.find((c) => c.id === 'lk08-pin-folder-lost-a-file')!
  const LLAMA_PICKS = (FW01.event.window as { returns: Chosen[] }).returns.filter((p) => p.archive?.startsWith('llama_cpp:') === true)
  /** `body` with no verdict before it and none left after it (the store is the process's). */
  const freshVerdicts = async (body: () => Promise<void>): Promise<void> => {
    resetEngineProblemsForTest()
    try {
      await body()
    } finally {
      resetEngineProblemsForTest()
    }
  }

  it('a family whose only problem is its pin folder\u{2019}s damage: installed from files, not refused (T8.8 E13)', async () => {
    await freshVerdicts(async () => {
      const { d, chosen } = driveFor({ ...FW01, drive: LK08.drive, event: { ...FW01.event, window: { returns: LLAMA_PICKS } } })
      const before = snapshot(d.root)
      const r = await open(d)
      await startApp(d)
      const seen: { problem: EngineProblem | null } = { problem: null }
      spies.dialog.answer = async () => {
        seen.problem = engineProblemFor('llama_cpp')
        return { canceled: false, filePaths: chosen }
      }
      const answer = (await invoke(handlers, IPC.installEngineFromFiles, { families: ['llama_cpp'] })).result as EngineFilesAnswer
      expect(answer.answer, 'the file way not refused').toBe('started')
      expect(seen.problem, 'the pin folder\u{2019}s verdict stood when the window opened').toMatchObject({ reason: 'files-damaged', pinFolder: true })
      const job = await settled(r, (answer as { job: EngineDownloadJob }).job.jobId, 'the pin folder repaired from files')
      expect(job.status, `the job\u{2019}s end: ${JSON.stringify(job.fileEnd ?? null)}`).toBe('done')
      checkAfter('the pin folder repaired from files', d, {
        paths: {
          'runtime/llama.cpp/{rt}@b13000': { installed: 'llama-{rt}-b13000' },
          'runtime/llama.cpp/{rt}@b13000/cpu': { installed: 'llama-{rt}-cpu-b13000', onlyOn: ['win32', 'linux'] },
          'runtime/llama.cpp/{rt}@b13000.new': 'absent',
          'runtime/llama.cpp/{rt}@b13000.download': 'absent',
          'runtime/llama.cpp/{rt}': 'unchanged',
          picked: 'unchanged'
        },
        rest: 'runtime'
      }, before)
      expect(engineProblemFor('llama_cpp'), 'the new copy drops the verdict').toBeNull()
    })
  }, testBudgetMs(60_000))

  it('the same family holding another problem: the file way is refused notOffered, before the window (T8.8 E13)', async () => {
    await freshVerdicts(async () => {
      const { d } = driveFor({ ...FW01, drive: LK08.drive, event: { ...FW01.event, window: { returns: LLAMA_PICKS } } })
      await open(d)
      await startApp(d)
      const os = OS === 'win32' ? 'win' : OS === 'darwin' ? 'mac' : 'linux'
      reportEngineProblem({ family: 'llama_cpp', reason: 'library-missing', os, name: 'libgomp.so.1', exit: 'exit code 127' }, at(d.root, 'runtime/llama.cpp/{rt}/llama-server{exe}'))
      const answer = (await invoke(handlers, IPC.installEngineFromFiles, { families: ['llama_cpp'] })).result as EngineFilesAnswer
      expect(answer).toEqual({ answer: 'refused', word: 'notOffered' })
      expect(spies.dialog.calls, 'refused before the window').toEqual([])
    })
  }, testBudgetMs(40_000))

  /** fw01's set with one change through the file system (and `set` on its drive, `given` after the start); the job's end. */
  async function fw01With(
    hooks: (r: Run, d: Drive) => FileHooks,
    set?: Record<string, Json | null>,
    given?: (r: Run) => void
  ): Promise<{ r: Run; d: Drive; job: EngineDownloadJob; before: Map<string, string> }> {
    const { d, chosen } = driveFor(set ? { ...FW01, drive: { base: FW01.drive.base, set } } : FW01)
    const before = snapshot(d.root)
    const r = await open(d, { hooks: (run) => hooks(run, d) })
    await startApp(d)
    given?.(r)
    spies.dialog.answer = async () => ({ canceled: false, filePaths: chosen })
    const answer = (await invoke(handlers, IPC.installEngineFromFiles, DEFAULT_ARG)).result as EngineFilesAnswer
    expect(answer.answer).toBe('started')
    const job = await settled(r, (answer as { job: EngineDownloadJob }).job.jobId, 'fw01 with a change')
    return { r, d, job, before }
  }
  const nothingInstalled = (label: string, d: Drive, before: Map<string, string>): void =>
    checkAfter(label, d, {
      paths: { 'runtime/llama.cpp/{rt}@b13000': 'absent', 'runtime/whisper.cpp/{rt}@v1.8.7': 'absent', 'runtime/llama.cpp/{rt}@b13000.download': 'absent', 'runtime/whisper.cpp/{rt}@v1.8.7.download': 'absent', picked: 'unchanged' },
      rest: 'runtime'
    }, before)

  it('a source that ends before its size is a wrong file (the copy reads size_bytes bytes, no fewer)', async () => {
    const { d, job, before } = await fw01With((_r, drive) => ({
      afterSize: (path) => {
        if (path === at(drive.root, 'picked/whisper_cpp.bin')) truncateSync(path, 1)
      }
    }))
    expect(job.fileEnd).toEqual({ reason: 'wrongFiles', files: ['whisper_cpp.bin'], missing: [archiveName('whisper_cpp:{rt}:v1.8.7')] })
    checkAfter('shrunk', d, { paths: { 'runtime/whisper.cpp/{rt}@v1.8.7': 'absent', 'runtime/llama.cpp/{rt}@b13000': 'absent' }, rest: 'runtime' }, before)
  }, testBudgetMs(60_000))

  it('fileMissing: a copy gone before its check ends the job `fileMissing`, nothing installed', async () => {
    const { d, job, before } = await fw01With(() => ({
      hashOpen: (path) => rmSync(path, { force: true })
    }))
    expect(job.fileEnd).toEqual({ reason: 'fileMissing' })
    nothingInstalled('fileMissing', d, before)
  }, testBudgetMs(60_000))

  it('install: an accepted copy whose rename is refused (not space, not a held file) ends the job `install`', async () => {
    const { d, job, before } = await fw01With(() => ({
      rename: () => {
        // EROFS: refused on every system, and not a held file's code (EPERM, EACCES, EBUSY are one on Windows).
        throw errnoOf({ code: 'EROFS', syscall: 'rename' })
      }
    }))
    expect(job.fileEnd).toEqual({ reason: 'install' })
    nothingInstalled('install', d, before)
  }, testBudgetMs(60_000))

  // #1118: an unpack that fails has release 1's sentence, which speaks of a download, as the job's own message.
  it('incomplete: an accepted archive that unpacks without its programs ends the job `incomplete`, nothing installed', async () => {
    const { r, d, job, before } = await fw01With(() => ({
      renamed: (to) => {
        if (basename(to) === archiveName('llama_cpp:{rt}:b13000')) writeFileSync(to, ARCHIVES.get(fill('whisper_cpp:{rt}:v1.8.7'))!)
      }
    }))
    expect(job.fileEnd).toEqual({ reason: 'incomplete' })
    nothingInstalled('incomplete', d, before)
    expectNoDownloadLogged('incomplete', r)
  }, testBudgetMs(60_000))

  // 6.5: `copy` is "a copy that fails for any reason but space"; the drive full during a copy ends the job `noSpace`
  // with the two figures of `main.engine.notEnoughSpace` (the bytes left to copy, the bytes free).
  it('noSpace: the drive full during a copy ends the job `noSpace` with its figures, nothing installed', async () => {
    const { d, job, before } = await fw01With(() => ({
      write: () => {
        spies.free.value = 7
        throw errnoOf({ code: 'ENOSPC', syscall: 'write' })
      }
    }))
    expect(job.fileEnd?.reason).toBe('noSpace')
    expect(job.fileEnd?.space?.freeBytes).toBe(7)
    expect(job.fileEnd?.space?.neededBytes).toBeGreaterThan(0)
    nothingInstalled('noSpace', d, before)
  }, testBudgetMs(60_000))

  // 6.5 set (2): `notReplaced` with `why` `busy` or `locked` (§6.6 "The switch" (a): only where an entry stands at
  // `<os>@<P>`). The entry here is a folder with no marker (a delete cut short, which shows nothing, so the offer
  // stands); fw25's own drive is the question Q-2 of the report.
  const AN_ENTRY = { 'runtime/llama.cpp/{rt}@b13000': { dir: true } }
  it('notReplaced busy: an answer running when the switch finds an entry at the pin; the stage removed', async () => {
    const { job } = await fw01With(() => ({}), AN_ENTRY, (r) => (r.busy = true))
    expect(job.fileEnd).toEqual({ reason: 'notReplaced', why: 'busy' })
  }, testBudgetMs(60_000))
  it('notReplaced locked: the workspace locked once the set is whole, an entry at the pin', async () => {
    const { job } = await fw01With(
      (r) => ({
        renamed: (to) => {
          if (basename(to) === archiveName('llama_cpp:{rt}:b13000')) r.unlocked = false
        }
      }),
      AN_ENTRY
    )
    expect(job.fileEnd).toEqual({ reason: 'notReplaced', why: 'locked' })
  }, testBudgetMs(60_000))

  // S5 (T8.0h ruling): the duplicate of an accepted archive is opened for its size and never read.
  it('S5: a duplicate of an accepted archive is opened for its size only, never read', async () => {
    const c = fw('fw07-a-duplicate-is-ignored-unread')
    const { d, chosen } = driveFor(c)
    const r = await open(d)
    await startApp(d)
    spies.dialog.answer = async () => ({ canceled: false, filePaths: chosen })
    const answer = (await invoke(handlers, IPC.installEngineFromFiles, DEFAULT_ARG)).result as { job: EngineDownloadJob }
    const job = await settled(r, answer.job.jobId, 'S5')
    expect(job.status).toBe('done')
    const again = at(d.root, 'picked/llama-again.bin')
    expect(r.fileActs.filter((a) => a.endsWith(again))).toEqual([`open ${again}`])
  }, testBudgetMs(60_000))

  // 6.5 "The audit events": a job in pin-folder mode carries `target: 'pinFolder'` whichever way runs it; release 1's own
  // install into `<os>/` does not (as built).
  it.each([
    ['in pin-folder mode', FW01.drive, 'pinFolder'],
    ['in release 1\u{2019}s own folder (no app in updates/previous/)', { base: FW01.drive.base, set: { 'updates/previous': null } }, undefined]
  ] as const)('the download way %s: its audit events and their target', async (_label, drive, target) => {
    const d = makeDrive(drive, FW01.host.running)
    dropped.push(d)
    const r = await open(d, { fetch: worldFetch })
    await startApp(d)
    updateSettings(r.ctx.db, { allowNetwork: true })
    const started = (await invoke(handlers, IPC.downloadEngine, { families: ['whisper_cpp'], update: true })).result as EngineDownloadJob
    const job = await settled(r, started.jobId, 'download way')
    expect(job.status).toBe('done')
    expect(r.audit.map((a) => [a.type, a.meta.trigger, a.meta.target, a.meta.source])).toEqual([
      ['engine_install_started', 'user', target, undefined],
      ['engine_install_finished', 'user', target, undefined]
    ])
  }, testBudgetMs(60_000))

  it('#782: the internet switch turned off during the copy gives no stop notice and the job carries on (fw22) \u{2014} and a download job is stopped by it', async () => {
    const { d } = driveFor(FW01)
    const r = await open(d)
    await startApp(d)
    const other = (await r.mgr.start({ rootPath: d.root, manifestsDir: d.bundle, gates: { policyAllows: true, settingAllows: true }, families: ['whisper_cpp'], update: true })).jobId
    await until(() => r.fetched.length > 0, 'the download job fetches')
    r.ctx.installsNetworkSwitched!(false, () => r.stopNotices++)
    await until(() => r.mgr.activeJob() === null, 'the download job stopped')
    expect(r.mgr.get(other).status, 'the control: a download is stopped').toBe('cancelled')
    expect(r.stopNotices).toBe(1)
  }, testBudgetMs(40_000))

  // T8.8 E9 (r5): the lock drops the names of the user's files a file job lists (its wrong files and its ignored
  // ones); `engine:getJob` after the lock serves none of them. fw03's wrong file, with a note that fits nothing beside
  // it; the lock is the teardown's call (`forgetEngineFileNames`; that the lock makes it is workspace-ipc.test.ts's).
  /** fw03's files and a note that fits nothing, last. */
  const fw03WithANote = (): { d: Drive; chosen: string[] } => {
    const FW03 = fw('fw03-a-wrong-file')
    const returns: Chosen[] = [...(FW03.event.window as { returns: Chosen[] }).returns, { text: 'a note', as: 'picked/notes.txt' }]
    return driveFor({ ...FW03, event: { ...FW03.event, window: { returns } } })
  }
  it('after the lock, `engine:getJob` serves no name of the user\u{2019}s files (T8.8 E9)', async () => {
    const { d, chosen } = fw03WithANote()
    const r = await open(d)
    await startApp(d)
    spies.dialog.answer = async () => ({ canceled: false, filePaths: chosen })
    const answer = (await invoke(handlers, IPC.installEngineFromFiles, DEFAULT_ARG)).result as { job: EngineDownloadJob }
    const job = await settled(r, answer.job.jobId, 'fw03 with a note')
    expect(job.fileEnd?.files, 'listed before the lock').toEqual(['fake.zip'])
    expect(job.ignored, 'listed before the lock').toEqual(['notes.txt'])
    r.unlocked = false
    r.ctx.forgetEngineFileNames?.()
    const after = (await invoke(handlers, IPC.getEngineJob, answer.job.jobId)).result as EngineDownloadJob
    expect(after.fileEnd).toMatchObject({ reason: 'wrongFiles', files: [] })
    expect(after.ignored).toEqual([])
  }, testBudgetMs(60_000))
  // …and a lock that lands while the fill reads a chosen file's size: that file is not listed after it either.
  it('a lock while a chosen file\u{2019}s size is read: that file\u{2019}s name is not listed after it (T8.8 E9)', async () => {
    const { d, chosen } = fw03WithANote()
    const r = await open(d, {
      hooks: (run) => ({
        afterSize: (path) => {
          if (basename(path) !== 'notes.txt') return
          run.unlocked = false
          run.ctx.forgetEngineFileNames?.()
        }
      })
    })
    await startApp(d)
    spies.dialog.answer = async () => ({ canceled: false, filePaths: chosen })
    const answer = (await invoke(handlers, IPC.installEngineFromFiles, DEFAULT_ARG)).result as { job: EngineDownloadJob }
    const job = await settled(r, answer.job.jobId, 'fw03 with a note, a lock at its size')
    expect(job.fileEnd).toMatchObject({ reason: 'wrongFiles', files: [] })
    expect(job.ignored).toEqual([])
  }, testBudgetMs(60_000))

  // T8.8 E6: a named pipe among the chosen files is opened without blocking and, its opened handle showing no regular
  // file, ignored unread; the set's archives still install. Before T8.8 its open waited for a writer that never came and
  // the job never ended. POSIX only (`mkfifo`; Windows keeps no named pipe in a folder). r5 n3 stays the record's limit.
  it.skipIf(process.platform === 'win32')('a named pipe among the chosen files is ignored unread; the job ends (T8.8 E6)', async () => {
    const { d, chosen } = driveFor(FW01)
    const pipe = join(d.root, 'picked', 'a-pipe')
    execFileSync('mkfifo', [pipe], { timeout: hangBudgetMs(5000) })
    const r = await open(d)
    await startApp(d)
    spies.dialog.answer = async () => ({ canceled: false, filePaths: [pipe, ...chosen] })
    try {
      const answer = (await invoke(handlers, IPC.installEngineFromFiles, DEFAULT_ARG)).result as { job: EngineDownloadJob }
      const job = await settled(r, answer.job.jobId, 'a named pipe among the chosen files')
      expect(job.status).toBe('done')
      expect(job.ignored).toEqual(['a-pipe'])
      expect(r.fileActs.filter((a) => a.endsWith(pipe)), 'opened, never read').toEqual([`open ${pipe}`])
    } finally {
      // A reader still waiting in its open (the code before T8.8) is let go: a writer opens the pipe and closes it.
      try {
        closeSync(openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK))
      } catch {
        // no reader waits
      }
    }
  }, testBudgetMs(60_000))
})
