import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Document-organization Phase B: the collections / membership / lifecycle / scope IPC
// surface and the resolveScope-in-IPC wiring (filename auto-scope WITHIN the resolved
// scope, skipped on a deliberate hand-pick — N2). CI stays zero-network / zero-model
// (scripted runtime + mock embedder behind the IngestionDeps seam).

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: {},
  app: { getVersion: () => '0.0.0-test' }
}))

import { registerChatIpc } from '../../src/main/ipc/registerChatIpc'
import { registerDocsIpc } from '../../src/main/ipc/registerDocsIpc'
import { registerCollectionsIpc } from '../../src/main/ipc/registerCollectionsIpc'
import { registerRagIpc } from '../../src/main/ipc/registerRagIpc'
import { IPC, STREAM } from '../../src/shared/ipc'
import { t } from '../../src/shared/i18n'
import { openDatabase, type Db } from '../../src/main/services/db'
import { getBuiltinCollection, resolveScope } from '../../src/main/services/collections'
import { seedSettings } from '../../src/main/services/settings'
import { createMockEmbedder } from '../../src/main/services/embeddings/mock'
import { createPendingModelSwitchCounter } from '../../src/main/services/rag/device-posture'
import type { AppContext } from '../../src/main/services/context'
import type { Collection, Conversation, DocumentInfo, ImportJob, ImportJobStatus, Message } from '../../src/shared/types'
import { runningManager } from '../helpers/chat-runtime-stub'
import { ANY_SENDER, invoke, invokeWithEvent, makeEvent, type IpcHandlers } from '../helpers/ipc'
import { inFlightStreams } from '../../src/main/ipc/inflight'
import { hangBudgetMs } from '../helpers/hang-budget'
import { tempRoot } from '../helpers/db-fixtures'
import { scriptedRuntime } from '../helpers/scripted-runtime'
import { workspaceStandIn } from '../helpers/workspace-stand-in'
import { NO_MANIFEST_SOURCES } from '../helpers/manifest-sources'

const handlers = ipcState.handlers as unknown as IpcHandlers

interface Harness {
  ctx: AppContext
  db: Db
  rootPath: string
}

function makeHarness(): Harness {
  const rootPath = tempRoot('collipc')
  const workspacePath = join(rootPath, 'workspace')
  mkdirSync(workspacePath, { recursive: true })
  const db = openDatabase(join(workspacePath, 'test.sqlite'))
  seedSettings(db)
  const runtime = scriptedRuntime('Model answer.')
  const ctx = {
    trustedSenders: ANY_SENDER,
    paths: { rootPath, workspacePath },
    db,
    workspace: workspaceStandIn(),
    runtime: runningManager(runtime),
    embedder: createMockEmbedder(),
    reranker: null,
    docTasks: {
      isDocumentBusy: () => false,
      hasActiveTask: () => false,
      isYieldingBuildActive: () => false,
      acquireChatSlot: async () => () => {}
    },
    audit: () => {},
    // The ask's reranker posture reads the model list (F-28): none here, so the processor.
    manifestSources: NO_MANIFEST_SOURCES,
    // #477: pendingModelSwitches is required — the ask path's occupancy snapshot reads it
    // unconditionally now (no more `??` fallback).
    pendingModelSwitches: createPendingModelSwitchCounter()
  } as unknown as AppContext
  return { ctx, db, rootPath }
}

/** STREAM.scope titles the rag handler streamed via `event.sender.send`, if any. */
function scopeTitles(event: ReturnType<typeof makeEvent>, conversationId: string): string[] {
  for (const call of event.sender.send.mock.calls) {
    const [channel, payload] = call as [string, { titles?: string[] }]
    if (channel === STREAM.scope(conversationId)) return payload.titles ?? []
  }
  return []
}

async function importIndexed(ctx: AppContext, filePath: string): Promise<string> {
  const { result } = await invoke(handlers, IPC.importDocuments, [filePath])
  const job = result as ImportJob
  const start = Date.now()
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { result: s } = await invoke(handlers, IPC.getImportJob, job.jobId)
    if ((s as ImportJobStatus).done) break
    if (Date.now() - start > hangBudgetMs(5000)) throw new Error('import timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
  return job.documentIds[0]
}

beforeEach(() => {
  ipcState.handlers.clear()
  inFlightStreams.clear()
})

describe('collections IPC — CRUD', () => {
  it('creates, lists, renames, archives, and deletes a project (built-ins are seeded)', async () => {
    const h = makeHarness()
    registerCollectionsIpc(h.ctx)

    const { result: list0 } = await invoke(handlers, IPC.listCollections)
    expect((list0 as Collection[]).map((c) => c.type).sort()).toEqual(['library', 'temporary'])

    const { result: createdRaw } = await invoke(handlers, IPC.createCollection, 'Tax 2025')
    const created = createdRaw as Collection
    expect(created).toMatchObject({ name: 'Tax 2025', type: 'project', builtin: false })

    const { result: renamed } = await invoke(handlers, IPC.renameCollection, created.id, 'Tax 2026')
    expect((renamed as Collection).name).toBe('Tax 2026')

    const { result: archived } = await invoke(handlers, IPC.setCollectionArchived, created.id, true)
    expect((archived as Collection).archivedAt).not.toBeNull()

    await invoke(handlers, IPC.deleteCollection, created.id, 'membershipOnly')
    const { result: list1 } = await invoke(handlers, IPC.listCollections)
    expect((list1 as Collection[]).some((c) => c.id === created.id)).toBe(false)
  })

  it('refuses to delete a built-in collection', async () => {
    const h = makeHarness()
    registerCollectionsIpc(h.ctx)
    const library = getBuiltinCollection(h.db, 'library')!
    await expect(invoke(handlers, IPC.deleteCollection, library.id, 'membershipOnly')).rejects.toThrow(
      t('en', 'main.collections.builtinUndeletable') // the IPC's own copy, not the service's 'Built-in collections cannot be deleted'
    )
  })
})

describe('docs membership + lifecycle IPC', () => {
  it('adds/removes membership and flips lifecycle; listDocuments reflects both', async () => {
    const h = makeHarness()
    registerDocsIpc(h.ctx)
    registerCollectionsIpc(h.ctx)
    const docPath = join(h.rootPath, 'note.txt')
    writeFileSync(docPath, 'the quarterly figures are strong\n', 'utf8')
    const docId = await importIndexed(h.ctx, docPath)

    // Import default-files into Library (plan §11.2).
    const { result: docsA } = await invoke(handlers, IPC.listDocuments)
    const a = (docsA as DocumentInfo[]).find((d) => d.id === docId)!
    expect(a.collections?.some((c) => c.type === 'library')).toBe(true)
    expect(a.lifecycle).toBe('permanent')

    const { result: projRaw } = await invoke(handlers, IPC.createCollection, 'Project X')
    const proj = projRaw as Collection
    await invoke(handlers, IPC.addToCollection, [docId], proj.id)
    await invoke(handlers, IPC.setDocumentLifecycle, [docId], 'temporary')

    const { result: docsB } = await invoke(handlers, IPC.listDocuments)
    const b = (docsB as DocumentInfo[]).find((d) => d.id === docId)!
    expect(b.collections?.some((c) => c.id === proj.id)).toBe(true)
    expect(b.lifecycle).toBe('temporary')

    // A collection-filtered listing returns only that project's members.
    const { result: scoped } = await invoke(handlers, IPC.listDocuments, { collectionId: proj.id })
    expect((scoped as DocumentInfo[]).map((d) => d.id)).toEqual([docId])

    await invoke(handlers, IPC.removeFromCollection, [docId], proj.id)
    const { result: docsC } = await invoke(handlers, IPC.listDocuments)
    expect((docsC as DocumentInfo[]).find((d) => d.id === docId)!.collections?.some((c) => c.id === proj.id)).toBe(false)
  })

  it('delete-project "withDocuments" never deletes a Library member (C2)', async () => {
    const h = makeHarness()
    registerDocsIpc(h.ctx)
    registerCollectionsIpc(h.ctx)
    const library = getBuiltinCollection(h.db, 'library')!
    const { result: projRaw } = await invoke(handlers, IPC.createCollection, 'Lawsuit')
    const proj = projRaw as Collection

    // A: in Library AND the project (Library knowledge — must survive).
    const aPath = join(h.rootPath, 'library-doc.txt')
    writeFileSync(aPath, 'company policy\n', 'utf8')
    const aId = await importIndexed(h.ctx, aPath) // files into Library
    await invoke(handlers, IPC.addToCollection, [aId], proj.id)
    // B: project-only (imported into Library by default, then dropped from Library).
    const bPath = join(h.rootPath, 'project-only.txt')
    writeFileSync(bPath, 'case-specific note\n', 'utf8')
    const bId = await importIndexed(h.ctx, bPath)
    await invoke(handlers, IPC.addToCollection, [bId], proj.id)
    await invoke(handlers, IPC.removeFromCollection, [bId], library.id)

    await invoke(handlers, IPC.deleteCollection, proj.id, 'withDocuments')

    const { result: docs } = await invoke(handlers, IPC.listDocuments)
    const ids = (docs as DocumentInfo[]).map((d) => d.id)
    expect(ids).toContain(aId) // the Library member is spared
    expect(ids).not.toContain(bId) // the genuinely project-only doc is deleted
  })
})

describe('chat:setScope persistence', () => {
  it('round-trips a composite DocumentScope and survives a DB reopen', async () => {
    const h = makeHarness()
    registerChatIpc(h.ctx)
    const library = getBuiltinCollection(h.db, 'library')!
    const { result: convRaw } = await invoke(handlers, IPC.createConversation, { mode: 'documents' })
    const conv = convRaw as Conversation
    const scope = { collectionIds: [library.id], documentIds: ['contractA'] }
    await invoke(handlers, IPC.setConversationScope, conv.id, scope)

    // Reopen the DB file (simulating an app restart) and resolve the stored scope.
    const dbPath = join(h.rootPath, 'workspace', 'test.sqlite')
    h.db.close()
    const reopened = openDatabase(dbPath)
    const resolved = resolveScope(reopened, conv.id)
    expect(resolved.collectionIds).toEqual([library.id])
    expect(resolved.documentIds).toEqual(['contractA'])
    expect(resolved.hasExplicitDocSelection).toBe(true)
  })
})

describe('resolveScope-in-IPC: filename auto-scope within the resolved scope', () => {
  it('narrows to a named file within scope, and skips on a deliberate hand-pick (N2)', async () => {
    const h = makeHarness()
    registerDocsIpc(h.ctx)
    registerChatIpc(h.ctx)
    registerCollectionsIpc(h.ctx)
    registerRagIpc(h.ctx)

    const aPath = join(h.rootPath, 'contractA.txt')
    writeFileSync(aPath, 'the contract sets the delivery date to June\n', 'utf8')
    const aId = await importIndexed(h.ctx, aPath)
    const bPath = join(h.rootPath, 'manual.txt')
    writeFileSync(bPath, 'the manual sets the delivery date for the setup steps\n', 'utf8')
    await importIndexed(h.ctx, bPath)

    // Precondition: unscoped (Library chat, no file named) the question's words reach BOTH documents.
    const { result: wideConv } = await invoke(handlers, IPC.createConversation, { mode: 'documents' })
    const { result: wide } = await invoke(handlers, IPC.askDocuments, (wideConv as Conversation).id, 'what delivery date is set?')
    expect(((wide as Message).citations ?? []).map((c) => c.sourceTitle)).toEqual(
      expect.arrayContaining(['contractA.txt', 'manual.txt'])
    )

    // Default (Library) scope, no hand-pick: naming contractA narrows retrieval to it and emits the notice.
    const { result: convRaw } = await invoke(handlers, IPC.createConversation, { mode: 'documents' })
    const conv = convRaw as Conversation
    const e1 = makeEvent()
    const narrowed = (await invokeWithEvent(
      handlers, IPC.askDocuments, e1, conv.id, 'what delivery date does contractA set?'
    )) as Message
    expect(scopeTitles(e1, conv.id)).toContain('contractA.txt')
    const cited = (narrowed.citations ?? []).map((c) => c.sourceTitle)
    expect(cited.length).toBeGreaterThan(0)
    expect(new Set(cited)).toEqual(new Set(['contractA.txt']))

    // A deliberate hand-pick (scope.documentIds) skips filename auto-scope (N2): no notice.
    const { result: conv2Raw } = await invoke(handlers, IPC.createConversation, {
      mode: 'documents',
      scope: { collectionIds: [], documentIds: [aId] }
    })
    const conv2 = conv2Raw as Conversation
    const e2 = makeEvent()
    await invokeWithEvent(handlers, IPC.askDocuments, e2, conv2.id, 'what does contractA say?')
    expect(scopeTitles(e2, conv2.id)).toHaveLength(0)
  })
})

// U3 (audit ux-6): the routed-run relay pins `askDocuments` to the run's document via the 5th arg, so
// a Summarize/Categorize answer can't scatter across a multi-document scope. Untrusted — an
// out-of-scope id is ignored (the ordinary scope stands).
describe('askDocuments — U3 routed-run scope pin (audit ux-6)', () => {
  it('narrows retrieval to the pinned in-scope document; ignores an out-of-scope id', async () => {
    const h = makeHarness()
    registerDocsIpc(h.ctx)
    registerChatIpc(h.ctx)
    registerCollectionsIpc(h.ctx)
    registerRagIpc(h.ctx)

    // Two documents with the SAME text, so retrieval alone can't explain a single-source answer —
    // only the scope pin can. Both land in the Library (the whole-corpus default scope).
    const body = 'the account balance summary shows a closing figure of 100\n'
    const aPath = join(h.rootPath, 'statement.txt')
    writeFileSync(aPath, body, 'utf8')
    const aId = await importIndexed(h.ctx, aPath)
    const bPath = join(h.rootPath, 'invoice.txt')
    writeFileSync(bPath, body, 'utf8')
    const bId = await importIndexed(h.ctx, bPath)

    const { result: convRaw } = await invoke(handlers, IPC.createConversation, { mode: 'documents' })
    const conv = convRaw as Conversation
    const question = 'what is the balance summary?'

    // Pinned to A → every citation is from statement.txt only.
    const { result: pinA } = await invoke(handlers, IPC.askDocuments, conv.id, question, null, false, aId)
    const citesA = (pinA as Message).citations ?? []
    expect(citesA.length).toBeGreaterThan(0)
    expect(citesA.every((c) => c.sourceTitle === 'statement.txt')).toBe(true)

    // Pinned to B → every citation is from invoice.txt only. Same question, different pin ⇒ it is the
    // PIN steering the source, not retrieval luck.
    const { result: pinB } = await invoke(handlers, IPC.askDocuments, conv.id, question, null, false, bId)
    const citesB = (pinB as Message).citations ?? []
    expect(citesB.length).toBeGreaterThan(0)
    expect(citesB.every((c) => c.sourceTitle === 'invoice.txt')).toBe(true)

    // An out-of-scope / bogus id is IGNORED: the pin never narrows to a non-member, so real citations
    // remain (the ordinary whole-Library scope stood).
    const { result: pinBogus } = await invoke(handlers, IPC.askDocuments, conv.id, question, null, false, 'no-such-doc')
    const citesBogus = (pinBogus as Message).citations ?? []
    expect(citesBogus.length).toBeGreaterThan(0)
    expect(citesBogus.every((c) => c.sourceTitle === 'statement.txt' || c.sourceTitle === 'invoice.txt')).toBe(true)
  })
})
