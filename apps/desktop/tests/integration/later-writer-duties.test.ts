import { beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join, relative } from 'node:path'
import * as ts from 'typescript'

// docs/app-updates.md §7.7: what every later app version must respect in the workspace database, because the user can
// "Go back" to release 1. Two kinds of row. Some feed release 1 what a later version must not write and show what
// release 1 does with it: the reason of the duty. The others turn red here when such a value enters this app: a new
// value of a closed set, a time in another form. The evidence columns' unknown values are in evidence-reviews.test.ts.

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showOpenDialog: async () => ({ canceled: true }), showSaveDialog: async () => ({ canceled: true }) },
  app: { getVersion: () => '0.0.0-test' }
}))

import { registerDocsIpc } from '../../src/main/ipc/registerDocsIpc'
import { recordEvent } from '../../src/main/services/audit'
import { appendMessage, createConversation, getConversation, listMessages } from '../../src/main/services/chat'
import {
  addToCollection,
  createCollection,
  deleteCollection,
  fileFromPendingDestination,
  getBuiltinCollection,
  linkConversationDocument,
  listCollections,
  projectOnlyDocumentIds,
  setCollectionArchived,
  setDocumentsLifecycle
} from '../../src/main/services/collections'
import type { AppContext } from '../../src/main/services/context'
import { openDatabase, type Db } from '../../src/main/services/db'
import { VectorIndex } from '../../src/main/services/embeddings'
import { createMockEmbedder } from '../../src/main/services/embeddings/mock'
import { getEvidenceReview, markEvidenceReviewReady } from '../../src/main/services/evidence-reviews'
import { getDocument, listDocuments, listDocumentsByIds, reindexDocument } from '../../src/main/services/ingestion'
import { getOrCreateToken } from '../../src/main/services/local-api/token'
import { ragSettingsFrom, retrieve } from '../../src/main/services/rag'
import { keywordSearchChunks } from '../../src/main/services/rag/hybrid'
import { seedSettings } from '../../src/main/services/settings'
import { runInvoiceExtraction } from '../../src/main/services/skills/invoice-run'
import { markSkillUnavailable, reconcileSkills } from '../../src/main/services/skills/registry'
import { runBankExtraction, runCategorization } from '../../src/main/services/skills/run'
import { documentsInScope, scopeSectionTotals } from '../../src/main/services/skills/scope-documents'
import { saveResultTable } from '../../src/main/services/tables/store'
import { addImageTurn, createImageSession, imagesDir } from '../../src/main/services/vision/history'
import { reconcile, registerPack, removePack, type PackDeps } from '../../src/main/services/zim/packs'
import { isRetryableFailure } from '../../src/renderer/screens/documents/format'
import { IPC } from '../../src/shared/ipc'
import { DEFAULT_SETTINGS, type DocumentInfo } from '../../src/shared/types'
import { docTaskManager, docTaskRuntime, docTaskWorld, importText, waitTerminal, type DocTaskWorld } from '../helpers/doctask-fixtures'
import { seedAssistantAnswer, seedReviewChain } from '../helpers/evidence-fixtures'
import { ANY_SENDER, invoke, type IpcHandlers } from '../helpers/ipc'
import { DESKTOP_ROOT, filesUnder } from '../helpers/repo-files'
import { makeSkillDirs, writeSkillPackage } from '../helpers/skill-fixtures'
import { workspaceStandIn } from '../helpers/workspace-stand-in'
import { packUuid, writeZimFixture } from '../helpers/zim-header'
import { manageAddFromHeader } from '../helpers/zim-library'

const DUTY = 'docs/app-updates.md §7.7 (duties of every later writer)'
const QUESTION = 'notice period of the lease'
const TEXT = 'The notice period of the lease is three months.'
const embedder = createMockEmbedder()

/** The whole stored row, to show that reading it wrote nothing. */
function rowOf(db: Db, table: string, id: string): unknown {
  return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)
}

/** The documents an answer in `collectionId` quotes: retrieval as a chat asks it, vector and keyword arm. */
async function quoted(db: Db, collectionId: string): Promise<string[]> {
  const found = await retrieve(db, embedder, QUESTION, ragSettingsFrom(DEFAULT_SETTINGS), { collectionIds: [collectionId] })
  return found.chunks.map((c) => c.documentId)
}

/** How many sections each of the two arms finds over the whole library: `quoted` fuses them, so one would hide a filter in the other. */
async function foundPerArm(db: Db): Promise<{ vector: number; keyword: number }> {
  const only = { embeddingModelId: embedder.id }
  return {
    vector: (await new VectorIndex(db, embedder, only).searchText(QUESTION, 5)).length,
    keyword: keywordSearchChunks(db, QUESTION, 5, only).length
  }
}

/** A document imported through the real pipeline and filed in one project: its status and lifecycle are the caller's. */
async function projectDocument(label: string): Promise<{ w: DocTaskWorld; id: string; projectId: string }> {
  const w = docTaskWorld(label)
  const id = await importText(w, TEXT, { deps: { embedder } })
  const projectId = createCollection(w.db, 'Lease').id
  addToCollection(w.db, [id], projectId)
  return { w, id, projectId }
}

/** The documents list as the screen asks for it: the handler's resets of work in progress run first. */
async function documentsList(w: DocTaskWorld): Promise<DocumentInfo[]> {
  const handlers = ipcState.handlers as unknown as IpcHandlers
  registerDocsIpc({
    trustedSenders: ANY_SENDER,
    paths: { rootPath: w.root, workspacePath: join(w.root, 'workspace'), configPath: join(w.root, 'config') },
    db: w.db,
    workspace: workspaceStandIn(),
    embedder,
    audit: () => {}
  } as unknown as AppContext)
  return (await invoke(handlers, IPC.listDocuments)).result as DocumentInfo[]
}

/** The file's database closed and opened again, as at release 1's next start. */
function reopened(w: DocTaskWorld): Db {
  w.db.close()
  return openDatabase(join(w.root, 'test.sqlite'))
}

beforeEach(() => {
  ipcState.handlers.clear()
})

describe('documents.status: a value release 1 does not know, and a stored `deleted`', () => {
  it('an unknown stored status reads as failed with "Try again", is out of the scopes, is still quoted, and stays in the row', async () => {
    const { w, id, projectId } = await projectDocument('duty-status')
    const { db } = w
    const scope = { collectionIds: [projectId] }
    expect(documentsInScope(db, scope, { requireChunks: true }).map((d) => d.id)).toEqual([id])
    db.prepare("UPDATE documents SET status = 'binned' WHERE id = ?").run(id)
    const stored = rowOf(db, 'documents', id)

    const [listed] = await documentsList(w)
    expect([listed?.id, listed?.status]).toEqual([id, 'failed'])
    expect(isRetryableFailure(listed?.errorMessage)).toBe(true) // the "Try again" of a failed row
    expect(getDocument(db, id)?.status).toBe('failed')
    expect(documentsInScope(db, scope, { requireChunks: false })).toEqual([])
    expect(scopeSectionTotals(db, scope).sections).toBe(0)
    // Search has no filter on the status (a failed re-index keeps its old sections, #736): only `archived` keeps out.
    expect(await quoted(db, projectId)).toEqual([id])
    expect(await foundPerArm(db)).toEqual({ vector: 1, keyword: 1 })

    expect(rowOf(db, 'documents', id)).toEqual(stored)
    expect(rowOf(reopened(w), 'documents', id)).toEqual(stored)
  })

  it('a stored `deleted` row is in no list and no scope, is still quoted, and keeps its row, sections and stored copy', async () => {
    const { w, id, projectId } = await projectDocument('duty-deleted')
    const { db } = w
    db.prepare("UPDATE documents SET status = 'deleted' WHERE id = ?").run(id)
    const stored = rowOf(db, 'documents', id) as { stored_name: string }
    const sections = db.prepare('SELECT * FROM chunks WHERE document_id = ?').all(id)
    expect(sections).not.toEqual([])

    expect(await documentsList(w)).toEqual([])
    expect(listDocumentsByIds(db, embedder.id, [id])).toEqual([])
    expect(documentsInScope(db, { collectionIds: [projectId] }, { requireChunks: false })).toEqual([])
    expect(await quoted(db, projectId)).toEqual([id])
    expect(await foundPerArm(db)).toEqual({ vector: 1, keyword: 1 })
    // No list offers the document, so its own delete is out of reach; "Delete project with its documents" deletes what this names.
    expect(projectOnlyDocumentIds(db, projectId)).toEqual([id])

    const again = reopened(w)
    expect(rowOf(again, 'documents', id)).toEqual(stored)
    expect(again.prepare('SELECT * FROM chunks WHERE document_id = ?').all(id)).toEqual(sections)
    expect(existsSync(join(w.storeDir, stored.stored_name))).toBe(true)
  })
})

describe('columns release 1 reads as a closed set', () => {
  it('an unknown documents.lifecycle reads as permanent and is quoted; `archived` is the one value that keeps a document out of answers', async () => {
    const { w, id, projectId } = await projectDocument('duty-lifecycle')
    const { db } = w
    expect(await quoted(db, projectId)).toEqual([id])
    db.prepare("UPDATE documents SET lifecycle = 'binned' WHERE id = ?").run(id)
    const stored = rowOf(db, 'documents', id)

    expect(listDocuments(db).map((d) => [d.id, d.lifecycle])).toEqual([[id, 'permanent']])
    expect(await quoted(db, projectId)).toEqual([id])
    expect(rowOf(db, 'documents', id)).toEqual(stored)

    setDocumentsLifecycle(db, [id], 'archived')
    expect(await quoted(db, projectId)).toEqual([])
  })

  // Each case: a real row, the column, what release 1 reads for a value it does not know.
  const conversation = (db: Db): string => createConversation(db, { title: 'Lease' }).id
  const message = (db: Db): string =>
    appendMessage(db, { conversationId: conversation(db), role: 'assistant', content: 'Three months.', truncated: true }).id
  const messageRead = (db: Db, id: string) => {
    const { conversation_id } = db.prepare('SELECT conversation_id FROM messages WHERE id = ?').get(id) as { conversation_id: string }
    return listMessages(db, conversation_id)[0]
  }
  const collection = (db: Db): string => createCollection(db, 'Lease').id
  const document = (db: Db): string => {
    const at = new Date().toISOString()
    db.prepare("INSERT INTO documents (id, title, status, created_at, updated_at) VALUES ('d', 'lease.txt', 'indexed', ?, ?)").run(at, at)
    return 'd'
  }
  it.each<[string, string, (db: Db) => string, (db: Db, id: string) => unknown, unknown]>([
    ['conversations', 'mode', conversation, (db, id) => getConversation(db, id)?.mode, 'chat'],
    ['messages', 'role', message, (db, id) => messageRead(db, id)?.role, 'system'],
    ['messages', 'truncated_cause', message, (db, id) => messageRead(db, id)?.truncatedCause, 'context'],
    ['documents', 'tree_status', document, (db, id) => getDocument(db, id)?.treeStatus, undefined],
    ['documents', 'extract_status', document, (db, id) => getDocument(db, id)?.extractStatus, undefined],
    // Passed on as stored: whether it can be deleted is the row's `builtin`, below.
    ['collections', 'type', collection, (db, id) => listCollections(db).find((c) => c.id === id)?.type, 'later-value']
  ])('%s.%s: an unknown stored value reads as release 1 has it, and reading leaves it in the row', (table, column, seed, read, expected) => {
    const { db } = docTaskWorld('duty-closed')
    const id = seed(db)
    db.prepare(`UPDATE ${table} SET ${column} = 'later-value' WHERE id = ?`).run(id)
    const stored = rowOf(db, table, id)

    expect(read(db, id)).toBe(expected)
    expect(rowOf(db, table, id)).toEqual(stored)
  })

  it('collections.type: a type release 1 does not know neither protects a collection from a delete nor opens a built-in one to it', () => {
    const { db } = docTaskWorld('duty-coltype')
    const own = createCollection(db, 'Lease').id
    const library = getBuiltinCollection(db, 'library')!.id
    db.prepare("UPDATE collections SET type = 'later-value' WHERE id IN (?, ?)").run(own, library)

    deleteCollection(db, own)
    expect(() => deleteCollection(db, library)).toThrow('Built-in collections cannot be deleted')
    expect(listCollections(db).map((c) => c.id)).not.toContain(own)
    expect(listCollections(db).map((c) => c.id)).toContain(library)
  })

  it('evidence_reviews.status: "Mark ready" stores `ready` over a status release 1 does not know', () => {
    const { db } = docTaskWorld('duty-review')
    const { messageId } = seedAssistantAnswer(db, { content: 'The notice period is three months. [S1]' })
    const { reviewId } = seedReviewChain(db, messageId)
    db.prepare("UPDATE evidence_reviews SET status = 'later-value' WHERE id = ?").run(reviewId)
    expect(getEvidenceReview(db, reviewId)?.status).toBe('draft')

    expect(markEvidenceReviewReady(db, reviewId)?.becameReady).toBe(true)
    expect(rowOf(db, 'evidence_reviews', reviewId)).toMatchObject({ status: 'ready' })
  })

  it('documents.tree_status and extract_status: a re-index sets an unknown value to `stale` and leaves a NULL', async () => {
    const w = docTaskWorld('duty-reindex')
    const { db } = w
    for (const [tree, extract] of [['later-value', null], [null, 'later-value']]) {
      const id = await importText(w, TEXT, { name: `${tree ?? extract}-${tree === null}.txt` })
      db.prepare('UPDATE documents SET tree_status = ?, extract_status = ? WHERE id = ?').run(tree, extract, id)

      expect((await reindexDocument(db, w.storeDir, id)).status).toBe('indexed')

      expect(rowOf(db, 'documents', id)).toMatchObject({ tree_status: tree && 'stale', extract_status: extract && 'stale' })
    }
  })
})

describe('the values this app itself can write', () => {
  /** The string values of `export type <name> = 'a' | 'b' …` in src/shared/types.ts, from its syntax tree. */
  function unionValues(name: string): string[] {
    const file = join(DESKTOP_ROOT, 'src', 'shared', 'types.ts')
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    const alias = source.statements.find((s): s is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(s) && s.name.text === name)
    if (!alias) throw new Error(`src/shared/types.ts has no type ${name}: point this row at the column's type`)
    const members = ts.isUnionTypeNode(alias.type) ? [...alias.type.types] : [alias.type]
    return members.map((m) => (ts.isLiteralTypeNode(m) && ts.isStringLiteral(m.literal) ? m.literal.text : m.getText(source)))
  }

  it.each<[string, string, string[]]>([
    ['documents.status', 'IngestionStatus', ['queued', 'extracting', 'chunking', 'embedding', 'indexed', 'failed', 'deleted']],
    ['documents.lifecycle', 'DocumentLifecycle', ['permanent', 'temporary', 'archived']],
    ['documents.tree_status', 'TreeBuildStatus', ['pending', 'building', 'ready', 'stale', 'failed']],
    ['documents.extract_status', 'ExtractStatus', ['pending', 'extracting', 'ready', 'stale', 'failed']],
    ['messages.truncated_cause', 'TruncationCause', ['context', 'cap', 'repeat']],
    ['evidence_reviews.status', 'EvidenceReviewStatus', ['draft', 'ready']],
    [
      'evidence_review_items.decision',
      'ReviewDecision',
      ['supported', 'partly_supported', 'not_supported', 'follow_up', 'not_reviewed', 'not_applicable']
    ],
    [
      'evidence_review_items.block_kind',
      'AnswerBlockKind',
      ['paragraph', 'list_item', 'heading', 'fence', 'table', 'blockquote']
    ]
  ])("%s: the type %s holds release 1's values and no other", (column, name, release1) => {
    expect(
      unionValues(name).filter((v) => !release1.includes(v)),
      `${column} is a column release 1 reads as a closed set: it takes any other value for its default. Keep a new ` +
        `state, kind or cause in a column of its own. See ${DUTY}.`
    ).toEqual([])
  })
})

describe("times in release 1's columns", () => {
  /** SQLite's own clock in SQL text: its answers (`2026-11-25 10:00:00`) sort before every `toISOString()` of that day. */
  const SQLITE_CLOCK =
    /\bCURRENT_(?:TIMESTAMP|DATE|TIME)\b|\b(?:date|time|datetime|strftime|julianday|unixepoch)\s*\((?:\s*\)|[^)]*'now')/i

  /** `file:line` of every string or template literal in `text` that asks SQLite for the time. Comments do not count. */
  function sqliteClockUses(name: string, text: string): string[] {
    if (!SQLITE_CLOCK.test(text)) return []
    const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true)
    const uses: string[] = []
    const visit = (n: ts.Node): void => {
      if ((ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && SQLITE_CLOCK.test(n.text)) {
        uses.push(`${name}:${source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1}`)
      }
      ts.forEachChild(n, visit)
    }
    visit(source)
    return uses
  }

  it("no SQL of the app takes the time from SQLite's own clock", () => {
    // The scan sees what it looks for, in a default and in a statement with a value put in; a comment and a stored time are not it.
    const planted = [
      '// CURRENT_TIMESTAMP',
      'const a = `CREATE TABLE t (created_at TEXT DEFAULT CURRENT_TIMESTAMP)`',
      "const b = `UPDATE ${a} SET updated_at = datetime('now')`",
      "const c = 'SELECT strftime(\\'%Y\\', created_at) FROM t'"
    ]
    expect(sqliteClockUses('planted.ts', planted.join('\n'))).toEqual(['planted.ts:2', 'planted.ts:3'])

    const root = join(DESKTOP_ROOT, 'src', 'main')
    const uses = filesUnder(root, /\.ts$/).flatMap((f) => sqliteClockUses(relative(root, f), readFileSync(f, 'utf8')))
    expect(uses, `Write new Date().toISOString() instead: release 1 orders and compares stored times as text. See ${DUTY}.`).toEqual([])
  })

  it('every `…_at` column of a workspace the app itself filled holds toISOString() text', async () => {
    const w = docTaskWorld('duty-times')
    const { db } = w
    const audit = (): void => {}
    seedSettings(db)
    getOrCreateToken(db)
    recordEvent(db, 'workspace_unlocked', 'Workspace unlocked')

    // Documents: import, filing, a project put away, the summary tree and the extract pass.
    const id = await importText(w, TEXT, { deps: { embedder } })
    fileFromPendingDestination(db, id)
    setCollectionArchived(db, createCollection(db, 'Lease').id, true)
    const tasks = docTaskManager(w, {
      getRuntime: () => docTaskRuntime({ tokens: 'whole', reply: () => JSON.stringify([{ type: 'party', value: 'ACME' }]) })
    })
    for (const kind of ['tree', 'extract'] as const) {
      expect((await waitTerminal(tasks, tasks.startDocTask({ kind, documentIds: [id] }).jobId)).state).toBe('done')
    }

    // A chat with an attached document, a result table and a finished review.
    const { conversationId, messageId } = seedAssistantAnswer(db, { content: 'Three months. [S1]' })
    linkConversationDocument(db, conversationId, id)
    saveResultTable(db, { messageId, conversationId, table: { columns: [{ key: 'a', label: 'a' }], rows: [{ a: '1' }] } })
    markEvidenceReviewReady(db, seedReviewChain(db, messageId).reviewId)

    // The skills: one of the app's whose folder is gone, a statement with its categories, an invoice.
    const dirs = makeSkillDirs('duty-times-skills')
    writeSkillPackage(dirs.appSkillsDir, { id: 'lease-check' })
    reconcileSkills(db, dirs)
    markSkillUnavailable(db, 'app:lease-check')
    const statement = 'Statement EUR\n2026-01-02 Grocery -45,90 1.954,10\n2026-01-03 Salary 2.500,00 4.454,10'
    const bank = { skillInstallId: 'app:bank-statement', documentId: id }
    const segments = (text: string) => ({ audit, readDocumentSegments: async () => [{ text, page: 1, index: 0 }] })
    expect((await runBankExtraction(db, bank, segments(statement))).ok).toBe(true)
    expect((await runCategorization(db, bank, segments(statement))).ok).toBe(true)
    const invoice = [
      'Invoice',
      'Vendor: ACME Supplies GmbH',
      'Invoice Number: INV-2026-0042',
      'Invoice Date: 2026-03-15',
      'Currency EUR',
      '',
      'Widget A               2     12,50        25,00',
      '',
      'Net Total              25,00',
      'VAT 20%                5,00',
      'Gross Total            30,00'
    ].join('\n')
    expect((await runInvoiceExtraction(db, { ...bank, skillInstallId: 'app:invoice' }, segments(invoice))).ok).toBe(true)

    // Images, and two knowledge packs: one whose file is gone, one the user removed.
    const images = imagesDir(join(w.root, 'workspace'))
    const session = await createImageSession(db, images, { imageBytes: new Uint8Array([1]), mimeType: 'image/png', name: 'a.png' }, null)
    addImageTurn(db, session, 'What is it?', 'A lease.')
    const zimDir = join(w.root, 'zim')
    mkdirSync(zimDir)
    const packs: PackDeps = { zimDir, manageAdd: manageAddFromHeader() }
    removePack(db, (await registerPack(db, packs, writeZimFixture(join(w.root, 'removed.zim'), packUuid('b', 'removed')))).id)
    const gone = writeZimFixture(join(w.root, 'gone.zim'), packUuid('a', 'gone'))
    await registerPack(db, packs, gone)
    unlinkSync(gone)
    await reconcile(db, packs)

    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) => t.name)
    const columns = tables.flatMap((table) =>
      (db.prepare(`SELECT name FROM pragma_table_info(?) WHERE name LIKE '%\\_at' ESCAPE '\\'`).all(table) as Array<{ name: string }>).map(
        (c) => ({ table, column: c.name, key: `${table}.${c.name}` })
      )
    )
    const values = columns.map(({ table, column, key }) => {
      const rows = db.prepare(`SELECT ${column} AS at FROM ${table} WHERE ${column} IS NOT NULL`).all() as Array<{ at: unknown }>
      return { key, at: rows.map((r) => r.at) }
    })

    const isoText = (at: unknown): boolean => typeof at === 'string' && !Number.isNaN(Date.parse(at)) && new Date(at).toISOString() === at
    expect(
      values.flatMap(({ key, at }) => at.filter((v) => !isoText(v)).map((v) => `${key} = ${String(v)}`)),
      `Release 1 orders and compares stored times as text. See ${DUTY}.`
    ).toEqual([])
    // The two columns no code of the app writes.
    expect(
      values.flatMap((v) => (v.at.length === 0 ? [v.key] : [])).sort(),
      'A time column this row does not fill, so it checks nothing there: fill it above (a new column too), or name it here if no code writes it.'
    ).toEqual(['bank_corrections.created_at', 'documents.expires_at'])
  })
})
