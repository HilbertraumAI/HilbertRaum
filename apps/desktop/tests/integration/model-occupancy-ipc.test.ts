import { describe, it, expect, vi, beforeEach } from 'vitest'
import { join } from 'node:path'

// Issues #185/#186 at the IPC entry points — the two handlers the issues actually name:
// `runBenchmark` (which had no re-entrancy or busy guard at all) and `startSkillRun` (which
// consulted neither `inFlightStreams` nor the doc-task registry). The registry itself, the
// composed predicate, and the chat/doc-task seams are pinned in `model-occupancy.test.ts`.
// #606: the same two lanes when the model is taken away under them — a stop or switch of the chat
// model cancels the skill runs streaming on it, and a lock or quit cancels the benchmark's speed leg.

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
// The save dialog: its `gate` HOLDS it — and with it a confirmed skill run — open, so the occupancy span can be
// observed while the run is genuinely in flight; `calls` counts the dialogs (#606: a cancelled run must never reach one).
const saveDialog = await vi.hoisted(async () => (await import('../helpers/save-dialog')).saveDialogFake())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    showSaveDialog: saveDialog.showSaveDialog
  },
  app: { getVersion: () => '0.0.0-test' }
}))

import { existsSync } from 'node:fs'
import { registerSkillsIpc } from '../../src/main/ipc/registerSkillsIpc'
import { cancelRunningBenchmark, runAndPersistBenchmark } from '../../src/main/ipc/registerBenchmarkIpc'
import { inFlightStreams } from '../../src/main/ipc/inflight'
import { endWorkOnModelStop } from '../../src/main/ipc/model-stop'
import { RuntimeManager, type RuntimeFactory } from '../../src/main/services/runtime'
import type { ModelRuntime } from '../../src/main/services/runtime'
import { openDatabase, type Db } from '../../src/main/services/db'
import { seedSettings, getSettings } from '../../src/main/services/settings'
import { appendMessage, createConversation } from '../../src/main/services/chat'
import { IPC } from '../../src/shared/ipc'
import { t } from '../../src/shared/i18n'
import { getToolDescriptor } from '../../src/shared/skill-tools'
import type { AppContext } from '../../src/main/services/context'
import type { SkillRunState, StartSkillRunResult } from '../../src/shared/types'
import { invoke, type IpcHandlers } from '../helpers/ipc'
import { tempRoot } from '../helpers/db-fixtures'
import { seedStoredTextDoc } from '../helpers/doc-fixtures'
import { writeSkillPackage } from '../helpers/skill-fixtures'
import { stubChatRuntime } from '../helpers/chat-runtime-stub'
import { killableRuntime } from '../helpers/killable-runtime'
import { makeSkillsWorld, makeSkillsIpcContext } from '../helpers/skills-world'
import { until, untilValue } from '../helpers/hang-budget'
import { workspaceStandIn } from '../helpers/workspace-stand-in'
import { NO_MANIFEST_SOURCES } from '../helpers/manifest-sources'

const handlers = ipcState.handlers as unknown as IpcHandlers

const tempDir = (): string => tempRoot('occ-ipc')

/** A locate pass's empty reply, finished normally: `'length'` would read as a cut-off window. */
const chatRuntime = (): ModelRuntime => stubChatRuntime({ modelId: 'm', chunks: ['[]'], finish: 'stop' })

async function startedManager(factory: RuntimeFactory = () => chatRuntime()): Promise<RuntimeManager> {
  const mgr = new RuntimeManager(factory)
  await mgr.start({ modelId: 'm', modelPath: '/m.gguf', contextTokens: 2048 })
  return mgr
}

function writeSkill(appSkillsDir: string, id: string, tools: string[]): void {
  writeSkillPackage(appSkillsDir, {
    id,
    title: id,
    description: 'A test skill.',
    kind: 'tool',
    allowedTools: tools,
    body: 'Body.'
  })
}

const seedDoc = (db: Db, text: string): string => seedStoredTextDoc(db, text, { label: 'occ-ipc' })

interface Harness {
  db: Db
  ctx: AppContext
  runtime: RuntimeManager
  conversationId: string
  skillInstallId: string
}

/** A skills-IPC harness with a REAL, started RuntimeManager — so the #186 guard is live. */
async function makeHarness(
  skillId: string,
  tools: string[],
  docText: string,
  opts: { docTasksActive?: boolean; runtimeFactory?: RuntimeFactory } = {}
): Promise<Harness> {
  const w = makeSkillsWorld('occ-ipc', { seedApp: (d) => writeSkill(d, skillId, tools) })
  const db = w.db
  const runtime = await startedManager(opts.runtimeFactory)
  const ctx = makeSkillsIpcContext(w, {
    extra: {
      paths: { workspacePath: w.root, rootPath: w.root },
      runtime,
      docTasks: opts.docTasksActive ? { hasActiveTask: () => true } : undefined,
      manifestSources: NO_MANIFEST_SOURCES
    }
  })
  registerSkillsIpc(ctx)
  const docId = seedDoc(db, docText)
  const conv = createConversation(db, {
    mode: 'documents',
    scope: { collectionIds: [], documentIds: [docId] }
  })
  return { db, ctx, runtime, conversationId: conv.id, skillInstallId: `app:${skillId}` }
}

async function startRun(
  h: Harness,
  toolName: string,
  confirmed?: boolean
): Promise<StartSkillRunResult> {
  const { result } = await invoke(handlers, IPC.startSkillRun, {
    skillInstallId: h.skillInstallId,
    toolName,
    conversationId: h.conversationId,
    confirmed
  })
  return result as StartSkillRunResult
}

/** Narrow the started-run union and hand back its handle. */
function startedHandle(start: StartSkillRunResult): string {
  if (!start.started) throw new Error(`expected the run to start: ${JSON.stringify(start)}`)
  return start.run.runHandle
}

/** The refusal message of a NOT-started result (the union's other arm). */
function refusal(start: StartSkillRunResult): string | undefined {
  if (start.started) throw new Error('expected the run to be refused')
  return 'error' in start ? start.error : undefined
}

async function pollUntilTerminal(runHandle: string): Promise<SkillRunState> {
  return untilValue(async () => {
    const state = (await invoke(handlers, IPC.getSkillRun, runHandle)).result as SkillRunState | null
    return state && state.state !== 'running' ? state : undefined
  }, `skill run ${runHandle} reaching a terminal state`)
}

beforeEach(() => {
  ipcState.handlers.clear()
  saveDialog.reset()
  inFlightStreams.clear()
})

// ---- #186: a skill run and a chat stream can no longer generate concurrently ----

describe('startSkillRun — the model-lane guard (#186)', () => {
  const DOC = 'Contact leak.source@example.com about the invoice.'

  it('refuses a direct-lane run while a chat answer is streaming', async () => {
    const h = await makeHarness('redaction', ['redact_document'], DOC)
    inFlightStreams.set('c1', new AbortController())

    const start = await startRun(h, 'redact_document', true)
    expect(start.started).toBe(false)
    expect(refusal(start)).toBe(t('en', 'main.busy.chat'))
    // Nothing was taken, so a refusal cannot leave the model looking permanently busy.
    expect(h.runtime.occupancy.isBusy()).toBe(false)
  })

  it('refuses a direct-lane run while a document task is queued or running', async () => {
    const h = await makeHarness('redaction', ['redact_document'], DOC, { docTasksActive: true })
    const start = await startRun(h, 'redact_document', true)
    expect(start.started).toBe(false)
    expect(refusal(start)).toBe(t('en', 'main.busy.docTask'))
  })

  it('refuses a direct-lane run while the benchmark is measuring', async () => {
    const h = await makeHarness('redaction', ['redact_document'], DOC)
    const release = h.runtime.occupancy.begin('benchmark')
    const start = await startRun(h, 'redact_document', true)
    expect(start.started).toBe(false)
    expect(refusal(start)).toBe(t('en', 'main.busy.benchmark'))
    release()
  })

  it('holds a skill-run span for the life of the run, and releases it on every exit', async () => {
    const h = await makeHarness('redaction', ['redact_document'], DOC)
    // Hold the save dialog open: the run parks at its last await, so the span can be checked THERE.
    let openDialog!: () => void
    saveDialog.gate = new Promise<void>((resolve) => {
      openDialog = resolve
    })

    const start = await startRun(h, 'redact_document', true)
    try {
      expect(start.started).toBe(true)
      // The span is taken synchronously in the start handler, so it is already held here.
      expect(h.runtime.occupancy.held('skill-run')).toBe(true)
      // The run's last await: parked in the save dialog, its model work done. The span is still held THERE.
      await until(() => saveDialog.calls.length === 1, 'the run reaching its save dialog')
      expect(h.runtime.occupancy.held('skill-run')).toBe(true)
      // …and while it is held, a second run is refused with the skill-run copy.
      const second = await startRun(h, 'redact_document', true)
      expect(second.started).toBe(false)
      expect(refusal(second)).toBe(t('en', 'main.busy.skillRun'))
    } finally {
      // A failed wait or assertion above must not leave the gated dialog parked for ever.
      openDialog()
    }
    await pollUntilTerminal(startedHandle(start))
    // Released in the runner's own `finally` — a cancelled dialog is a terminal path too.
    expect(h.runtime.occupancy.held('skill-run')).toBe(false)
    expect(h.runtime.isExternallyBusy()).toBe(false)
  })

  it('takes NO span for a deterministic tool — those never reach the model', async () => {
    const h = await makeHarness('bank', ['extract_transactions'], 'EUR\n2026-01-02 Grocery -45,90')
    const start = await startRun(h, 'extract_transactions')
    expect(start.started).toBe(true)
    expect(h.runtime.occupancy.held('skill-run')).toBe(false)
    await pollUntilTerminal(startedHandle(start))
    expect(h.runtime.occupancy.isBusy()).toBe(false)
  })

  it('takes NO span for the doctask-lane categorizer — a span there would deadlock its own task', async () => {
    // D26: `categorize_transactions` enqueues a doc task and the model call happens INSIDE it.
    // A `skill-run` span here would make `startDocTask` refuse the very task the run awaits.
    const h = await makeHarness(
      'bank',
      ['extract_transactions', 'categorize_transactions'],
      'EUR\n2026-01-02 Grocery -45,90'
    )
    await pollUntilTerminal(startedHandle(await startRun(h, 'extract_transactions')))

    expect(getToolDescriptor('categorize_transactions')?.modelLane).toBe('doctask') // declared, so no span
    const start = await startRun(h, 'categorize_transactions')
    expect(start.started).toBe(true)
    expect(h.runtime.occupancy.held('skill-run')).toBe(false)
    await pollUntilTerminal(startedHandle(start))
  })

  it('takes no span when no runtime is active — there is nothing to exclude', async () => {
    const h = await makeHarness('redaction', ['redact_document'], DOC)
    await h.runtime.stop()
    const start = await startRun(h, 'redact_document', true)
    // The redaction still runs (it degrades to its deterministic floor, D78), just unguarded.
    expect(start.started).toBe(true)
    expect(h.runtime.occupancy.held('skill-run')).toBe(false)
    await pollUntilTerminal(startedHandle(start))
  })
})

// ---- #185: the benchmark's re-entrancy and busy guard ---------------------------

describe('runAndPersistBenchmark — the re-entrancy and busy guard (#185)', () => {
  async function benchCtx(factory?: RuntimeFactory): Promise<{ ctx: AppContext; runtime: RuntimeManager; db: Db }> {
    const root = tempDir()
    const db = openDatabase(join(root, 'test.sqlite'))
    seedSettings(db)
    const runtime = await startedManager(factory)
    const ctx = {
      db,
      paths: { workspacePath: root, rootPath: root },
      workspace: workspaceStandIn(),
      isDev: false,
      runtime,
      manifestSources: NO_MANIFEST_SOURCES,
      docTasks: undefined
    } as unknown as AppContext
    return { ctx, runtime, db }
  }

  it('refuses a SECOND concurrent run — the re-entrancy guard', async () => {
    const { ctx, runtime } = await benchCtx()
    const first = runAndPersistBenchmark(ctx)
    // The span is taken synchronously, before the first await, so the second caller cannot
    // race into "idle" — this is the two-Diagnostics-clicks case from the issue.
    expect(runtime.occupancy.held('benchmark')).toBe(true)
    await expect(runAndPersistBenchmark(ctx)).rejects.toThrow(t('en', 'main.busy.benchmark'))

    await first
    expect(runtime.occupancy.held('benchmark')).toBe(false)
    // …and a run after the first finished is admitted normally.
    await expect(runAndPersistBenchmark(ctx)).resolves.toBeTruthy()
  })

  it('refuses to start while a chat answer is streaming', async () => {
    const { ctx } = await benchCtx()
    inFlightStreams.set('c1', new AbortController())
    await expect(runAndPersistBenchmark(ctx)).rejects.toThrow(t('en', 'main.busy.chat'))
  })

  it('refuses to start while a skill run holds the model', async () => {
    const { ctx, runtime } = await benchCtx()
    const release = runtime.occupancy.begin('skill-run')
    await expect(runAndPersistBenchmark(ctx)).rejects.toThrow(t('en', 'main.busy.skillRun'))
    release()
  })

  it('releases its span when the run throws, so one failure cannot wedge every lane', async () => {
    const { ctx, runtime } = await benchCtx()
    // `ctx.db` is the persistence step's only reach; make it throw AFTER the span is taken.
    Object.defineProperty(ctx, 'db', {
      get() {
        throw new Error('workspace locked mid-benchmark')
      }
    })
    await expect(runAndPersistBenchmark(ctx)).rejects.toThrow(/locked mid-benchmark/)
    expect(runtime.occupancy.held('benchmark')).toBe(false)
    expect(runtime.isExternallyBusy()).toBe(false)
  })

  it('persists a normal result and holds nothing afterwards', async () => {
    const { ctx, runtime, db } = await benchCtx()
    const result = await runAndPersistBenchmark(ctx)
    expect(getSettings(db).lastBenchmark?.ranAt).toBe(result.ranAt)
    expect(runtime.occupancy.isBusy()).toBe(false)
  })

  // #606: lock and quit stopped the model under the speed leg, which then died on the killed socket.
  // They now cancel the run first (`ctx.cancelBenchmark` → `cancelRunningBenchmark`). Here the
  // workspace still admits work, so only the cancel itself can keep the result from persisting.
  it('a lock or quit cancels the speed leg: its request is aborted and nothing is persisted (#606)', async () => {
    let markParked!: () => void
    const parked = new Promise<void>((r) => (markParked = r))
    const signals: AbortSignal[] = []
    const { ctx, runtime, db } = await benchCtx((opts) =>
      killableRuntime({ modelId: opts.modelId, onParked: markParked, signals })
    )
    const run = runAndPersistBenchmark(ctx)
    run.catch(() => undefined)
    await parked // the speed leg's request is in flight

    cancelRunningBenchmark(ctx)
    await expect(run).rejects.toThrow(t('en', 'main.benchmark.lockedDuringRun'))
    expect(signals).toHaveLength(1)
    expect(signals[0].aborted).toBe(true) // ended as a cancel, before any sidecar stop
    expect(getSettings(db).lastBenchmark).toBeNull()
    expect(runtime.occupancy.isBusy()).toBe(false)
  })
})

// ---- #606: a stop or switch of the model cancels the skill runs streaming on it ----------------

describe('a stop or switch of the chat model mid-run (#606)', () => {
  const DOC = 'Anna Berger lives at Lindenweg 4 in Freiburg.'

  // Before #606 the run's own signal was untouched, so the killed request took the failure path: the
  // redaction fell back to the rule-based floor, dropped what the model had found and opened the save
  // dialog (it then saved — 'done', 'cleanFloor'); the edit ended 'failed', 'editFailed'. Seen in the
  // real app for the redaction (2026-10-06). Driven through `startSkillRun`, the real manager and the
  // production hook body, so the run's model flag comes from the handler, not from this test.
  it.each([
    ['redaction', 'stop', 'redact_document'],
    ['redaction', 'switch', 'redact_document'],
    ['document-edit', 'stop', 'apply_document_edits']
  ] as const)('%s: a model %s during the locate pass ends the run cancelled, with no save dialog', async (skillId, how, tool) => {
    let markParked!: () => void
    const parked = new Promise<void>((r) => (markParked = r))
    const h = await makeHarness(skillId, [tool], DOC, {
      runtimeFactory: (opts) => killableRuntime({ modelId: opts.modelId, onParked: markParked })
    })
    h.runtime.setModelStopHook((kind) => endWorkOnModelStop(h.ctx, kind)) // the `main/index.ts` wiring
    if (tool === 'apply_document_edits') {
      appendMessage(h.db, { conversationId: h.conversationId, role: 'user', content: 'Change Anna to Bea.' })
    }
    const out = join(tempDir(), 'copy.txt')
    saveDialog.result = { canceled: false, filePath: out }

    const handle = startedHandle(await startRun(h, tool, true))
    await parked // the locate pass's model request is in flight
    if (how === 'stop') await h.runtime.stop()
    else await h.runtime.start({ modelId: 'm2', modelPath: '/m2.gguf', contextTokens: 2048 })

    const final = await pollUntilTerminal(handle)
    expect(final.state).toBe('cancelled') // "Stopped. Nothing was saved."
    expect(saveDialog.calls).toHaveLength(0)
    expect(existsSync(out)).toBe(false)
  })
})

// ---- #620: a model-backed run asked for while a model is starting ------------------------------

describe('startSkillRun while a model is starting (#620)', () => {
  // Before #620 the run started with no runtime: the redaction ran rule-based only and said "no model
  // running" (its save dialog opened), the edit failed "Start a model first". Chat and document tasks
  // already said "is starting" (#599), and #620's failure copy sends the user to run the redaction again
  // while the crash restart is loading the model.
  it.each([
    ['redaction', 'redact_document'],
    ['document-edit', 'apply_document_edits']
  ] as const)('%s: %s is refused with the "is starting" copy, and runs once the model is up', async (skillId, tool) => {
    let loaded!: () => void
    const loading = new Promise<void>((r) => (loaded = r))
    const h = await makeHarness(skillId, [tool], 'Anna Berger lives at Lindenweg 4 in Freiburg.', {
      runtimeFactory: (opts) => ({ ...chatRuntime(), start: () => (opts.modelId === 'm2' ? loading : Promise.resolve()) })
    })
    await h.runtime.stop()
    const starting = h.runtime.start({ modelId: 'm2', modelPath: '/m2.gguf', contextTokens: 2048 })

    expect(refusal(await startRun(h, tool, true))).toBe(t('en', 'main.modelStarting'))
    expect(saveDialog.calls).toHaveLength(0)

    loaded()
    await starting
    await pollUntilTerminal(startedHandle(await startRun(h, tool, true)))
  })
})
