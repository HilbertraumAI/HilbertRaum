import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

// Issue #80 (wave R80) — the suggestion-only cascade through the REAL askDocuments handler:
//   - deterministic offer (P1): an aggregation-shaped `amount` ask over extract data attaches the
//     bank-statement offer with ZERO model calls (deterministic provenance wins the dedupe — the
//     classifier is never consulted);
//   - classifier offer (P3, trigger a): a NON-amount aggregation ask runs exactly ONE
//     grammar-constrained classification (D55 schema pinned on the wire) and attaches the picked
//     skill as a 'classifier'-provenance offer — the answer CONTENT is byte-identical either way;
//   - silent degrade: a prose reply (the mock-runtime class) produces the byte-identical answer
//     with NO offer;
//   - trigger b: a low-confidence fallback classifies BEFORE the grounded answer streams and the
//     offer rides the persisted message; the step-5 fallthrough NEVER classifies (0 extra calls); when
//     retrieval then finds nothing (the fixed no-context reply) a fence-only offer is dropped and an engaging
//     one kept (#779);
//   - the offer gate: a disabled skill is out of the enum AND out of the deterministic offer.
// Faked transport (tests/helpers/ipc.ts); real temp DB + mock embedder underneath.

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  }
}))

import { IPC } from '../../src/shared/ipc'
import { openDatabase, type Db } from '../../src/main/services/db'
import { seedSettings, updateSettings } from '../../src/main/services/settings'
import { NO_DOCUMENT_CONTEXT_ANSWER, REINDEX_NEEDED_ANSWER } from '../../src/main/services/rag'
import { MockEmbedder } from '../../src/main/services/embeddings'
import { createMockEmbedder } from '../../src/main/services/embeddings/mock'
import { createConversation, listMessages } from '../../src/main/services/chat'
import { registerRagIpc } from '../../src/main/ipc/registerRagIpc'
import { inFlightStreams } from '../../src/main/ipc/inflight'
import { reconcileSkills, setSkillEnabled } from '../../src/main/services/skills/registry'
import { registerBuiltinSkillAnalysisHandlers } from '../../src/main/services/skills/analysis'
import { SCAN_MARKER_TYPE, aggregateExtractions } from '../../src/main/services/analysis/extract'
import { buildListingAnswer } from '../../src/main/services/analysis/listing-answer'
import { t, type MessageKey, type MessageParams } from '../../src/shared/i18n'
import type { AppContext } from '../../src/main/services/context'
import { createPendingModelSwitchCounter } from '../../src/main/services/rag/device-posture'
import type { ChatMessage, ModelRuntime, RuntimeChatOptions } from '../../src/main/services/runtime'
import type { Message } from '../../src/shared/types'
import { runningManager } from '../helpers/chat-runtime-stub'
import { seedEmbeddedDoc } from '../helpers/doc-fixtures'
import { ANY_SENDER, invoke, type IpcHandlers } from '../helpers/ipc'
import { workspaceStandIn } from '../helpers/workspace-stand-in'
import { NO_MANIFEST_SOURCES } from '../helpers/manifest-sources'

const handlers = ipcState.handlers as unknown as IpcHandlers
const tr = (key: MessageKey, params?: MessageParams): string => t('en', key, params)

/** Plant the extract-pass rows the coverage engine reads: one ok __scan__ marker per chunk plus
 *  typed records (the whole-doc-extract #54 planted-row precedent — the pass supplies this shape). */
function plantExtraction(db: Db, docId: string, records: Array<{ type: string; value: string; normalized: string }>): void {
  const chunkId = (
    db.prepare('SELECT id FROM chunks WHERE document_id = ? LIMIT 1').get(docId) as { id: string }
  ).id
  const now = '2026-08-09T00:00:00.000Z'
  db.prepare(
    `INSERT INTO extraction_records (id, document_id, chunk_id, record_type, value_text, normalized_value, content_hash, created_at)
     VALUES (?, ?, ?, ?, '', 'ok', 'hash-80', ?)`
  ).run(randomUUID(), docId, chunkId, SCAN_MARKER_TYPE, now)
  for (const r of records) {
    db.prepare(
      `INSERT INTO extraction_records (id, document_id, chunk_id, record_type, value_text, normalized_value, content_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'hash-80', ?)`
    ).run(randomUUID(), docId, chunkId, r.type, r.value, r.normalized, now)
  }
}

/** Install the two app tool-skills the offers point at (real reconcile — enabled by default). */
function installSkills(db: Db): { appSkillsDir: string; userSkillsDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'hilbertraum-r80-skills-'))
  const appSkillsDir = join(root, 'app-skills')
  const userSkillsDir = join(root, 'user-skills')
  const write = (id: string, title: string): void => {
    const dir = join(appSkillsDir, id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      ['---', `id: ${id}`, `title: ${title}`, `description: Test skill ${id}`, 'version: 1.0.0', '---', 'Body.'].join('\n'),
      'utf8'
    )
  }
  write('bank-statement', 'Bank Statement Analysis')
  write('invoice', 'Invoice Analysis')
  reconcileSkills(db, { appSkillsDir, userSkillsDir })
  return { appSkillsDir, userSkillsDir }
}

interface ScriptedRuntime extends ModelRuntime {
  calls: number
  options: Array<RuntimeChatOptions | undefined>
}

/** Per-call scripted replies (call 1 gets replies[0], …; past the end: a plain text answer). */
function scriptedRuntime(replies: string[]): ScriptedRuntime {
  const rt: ScriptedRuntime = {
    modelId: 'scripted',
    calls: 0,
    options: [],
    start: async () => {},
    stop: async () => {},
    health: async () => ({ healthy: true, message: 'ok', port: 1 }),
    async *chatStream(_messages: ChatMessage[], options?: RuntimeChatOptions) {
      const reply = replies[rt.calls] ?? 'A grounded answer.'
      rt.calls += 1
      rt.options.push(options)
      if (options?.signal?.aborted) return
      yield reply
    }
  }
  return rt
}

function makeCtx(
  db: Db,
  workspacePath: string,
  runtime: ModelRuntime,
  skillsDirs: { appSkillsDir: string; userSkillsDir: string }
): AppContext {
  return {
    trustedSenders: ANY_SENDER,
    paths: { rootPath: workspacePath, workspacePath },
    get db() {
      return db
    },
    workspace: workspaceStandIn(),
    runtime: runningManager(runtime),
    embedder: createMockEmbedder(),
    reranker: null,
    ocrEngine: undefined,
    skills: { ...skillsDirs, appVersion: '0.1.55' },
    // The ask's reranker posture reads the model list (F-28): none here, so the processor.
    manifestSources: NO_MANIFEST_SOURCES,
    // #477: pendingModelSwitches is required — the ask path's occupancy snapshot reads it
    // unconditionally now (no more `??` fallback).
    pendingModelSwitches: createPendingModelSwitchCounter()
  } as unknown as AppContext
}

function freshWorld(): { db: Db; workspacePath: string; skillsDirs: { appSkillsDir: string; userSkillsDir: string } } {
  const root = mkdtempSync(join(tmpdir(), 'hilbertraum-r80-'))
  const db = openDatabase(join(root, 'test.sqlite'))
  seedSettings(db)
  return { db, workspacePath: join(root, 'workspace'), skillsDirs: installSkills(db) }
}

beforeEach(() => {
  ipcState.handlers.clear()
  inFlightStreams.clear()
})

const AMOUNT_AGG_ASK = 'kategorisiere alle transaktionen und erstelle eine summe pro kategorie' // #54 verbatim
const PARTY_AGG_ASK = 'gruppiere die Parteien nach Vertrag'
const ORDINARY_ASK = 'what does the contract say about termination?'

/** #779: two scopes that hold a section yet give the low-confidence AMOUNT_AGG_ASK nothing to ground on, so the
 *  answer is a fixed reply with no model call. The section shares no word with the question (no keyword hit). */
const NO_CONTEXT_WORLDS = [
  {
    name: 'no section matches the question',
    // A similarity floor no vector hit reaches.
    seed: (db: Db): Promise<string> => {
      updateSettings(db, { ragMinSimilarity: 0.99 })
      return seedEmbeddedDoc(db, new MockEmbedder(), 'notes.pdf', ['Zahlung 12,50 EUR an Acme.'])
    },
    answer: NO_DOCUMENT_CONTEXT_ANSWER
  },
  {
    name: 'another embedder indexed the document',
    seed: (db: Db): Promise<string> =>
      seedEmbeddedDoc(db, new MockEmbedder(), 'notes.pdf', ['Zahlung 12,50 EUR an Acme.'], { modelId: 'old-embedder' }),
    answer: REINDEX_NEEDED_ANSWER
  }
]

async function ask(
  db: Db,
  workspacePath: string,
  runtime: ModelRuntime,
  skillsDirs: { appSkillsDir: string; userSkillsDir: string },
  question: string,
  docId: string
): Promise<Message> {
  const conv = createConversation(db, { mode: 'documents', scope: { collectionIds: [], documentIds: [docId] } })
  registerRagIpc(makeCtx(db, workspacePath, runtime, skillsDirs))
  const { result } = await invoke(handlers, IPC.askDocuments, conv.id, question)
  return result as Message
}

describe('askDocuments — the #80 offer cascade', () => {
  it('deterministic offer: an amount aggregation ask attaches the bank skill at ZERO model calls', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'statement.pdf', ['Zahlung 12,50 EUR an Acme.'])
    plantExtraction(db, docId, [{ type: 'amount', value: '12,50 EUR', normalized: '12.50' }])
    const rt = scriptedRuntime([])

    const msg = await ask(db, workspacePath, rt, skillsDirs, AMOUNT_AGG_ASK, docId)

    expect(rt.calls).toBe(0) // deterministic provenance wins — the classifier is never consulted
    expect(msg.skillOffer).toEqual({
      installId: 'app:bank-statement',
      title: 'Bank Statement Analysis',
      source: 'deterministic'
    })
    // The offer PERSISTS (survives a reload) and the content still leads with the #54 prose hint
    // (the degradation path stays intact underneath the actionable offer).
    const stored = listMessages(db, msg.conversationId).at(-1)
    expect(stored?.skillOffer).toEqual(msg.skillOffer)
    expect(msg.content).toContain(tr('analysis.listing.aggregationHint'))
  })

  it('classifier offer (trigger a): a party aggregation ask runs ONE constrained call and offers with classifier provenance', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'contract.pdf', ['Vertrag zwischen Acme und Globex.'])
    plantExtraction(db, docId, [{ type: 'party', value: 'Acme', normalized: 'acme' }])
    const rt = scriptedRuntime(['{"skill":"app:invoice"}'])

    const msg = await ask(db, workspacePath, rt, skillsDirs, PARTY_AGG_ASK, docId)

    expect(rt.calls).toBe(1)
    // The call-site's enum is the gated candidates + none (the call shape itself is owned by analysis-classify).
    expect(rt.options[0]?.responseSchema?.properties?.skill?.enum).toEqual(['app:bank-statement', 'app:invoice', 'none'])
    expect(msg.skillOffer).toEqual({ installId: 'app:invoice', title: 'Invoice Analysis', source: 'classifier' })
    // The classification result NEVER reaches answer content — the content is exactly the
    // deterministic listing this scope produces.
    const expected = buildListingAnswer(db, aggregateExtractions(db, { collectionIds: [], documentIds: [docId] }, 'party'), tr, {
      aggregationAsk: true
    })
    expect(msg.content).toBe(expected)
    expect(listMessages(db, msg.conversationId).at(-1)?.skillOffer).toEqual(msg.skillOffer)
  })

  it('silent degrade: a prose reply (the mock-runtime class) yields the byte-identical answer with NO offer', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'contract.pdf', ['Vertrag zwischen Acme und Globex.'])
    plantExtraction(db, docId, [{ type: 'party', value: 'Acme', normalized: 'acme' }])
    const rt = scriptedRuntime(['I am a mock runtime and this is prose, not JSON.'])

    const msg = await ask(db, workspacePath, rt, skillsDirs, PARTY_AGG_ASK, docId)

    expect(rt.calls).toBe(1) // the one bounded attempt — no retry
    expect(msg.skillOffer).toBeUndefined()
    const expected = buildListingAnswer(db, aggregateExtractions(db, { collectionIds: [], documentIds: [docId] }, 'party'), tr, {
      aggregationAsk: true
    })
    expect(msg.content).toBe(expected) // byte-identical to today — the degrade is invisible
  })

  it('trigger (b): a low-confidence fallback classifies before the grounded answer and persists the offer', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    // NO extract data → the aggregation ask falls back low-confidence to relevance (+ wholeDocHint,
    // #641: over more sections than one answer reads — `ragTopKFinal` keeps at most 6 of these 8).
    const sections = Array.from({ length: 8 }, (_, i) => `${AMOUNT_AGG_ASK} (Seite ${i + 1})`)
    const docId = await seedEmbeddedDoc(db, embedder, 'statement.pdf', sections)
    const rt = scriptedRuntime(['{"skill":"app:bank-statement"}', 'Here is a partial answer.'])

    const msg = await ask(db, workspacePath, rt, skillsDirs, AMOUNT_AGG_ASK, docId)
    expect(msg.coverage!.chunksCovered).toBeLessThan(msg.coverage!.chunksTotal)

    expect(rt.calls).toBe(2) // classification + the grounded generation, in that order
    expect(rt.options[0]?.responseSchemaName).toBe('skill_pointer')
    expect(rt.options[1]?.responseSchema).toBeUndefined() // the answer stream is unconstrained
    expect(msg.skillOffer).toEqual({
      installId: 'app:bank-statement',
      title: 'Bank Statement Analysis',
      source: 'classifier'
    })
    expect(msg.content).toContain(tr('analysis.wholeDocHint')) // the #37/#38 hint still leads
    expect(listMessages(db, msg.conversationId).at(-1)?.skillOffer).toEqual(msg.skillOffer)
  })

  // #779: trigger (b) classifies BEFORE retrieval, and retrieval can then find nothing: the answer is the fixed
  // no-context (or re-index) reply. Both skills are fence-only in this block (no handler is registered yet), and a
  // fence-only skill re-runs the same top-k search, so accepting it would bring back the same fixed reply: no offer.
  it.each(NO_CONTEXT_WORLDS)('trigger (b), $name: the fixed reply carries no fence-only offer (#779)', async ({ seed, answer }) => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const docId = await seed(db)
    const rt = scriptedRuntime(['{"skill":"app:bank-statement"}'])

    const msg = await ask(db, workspacePath, rt, skillsDirs, AMOUNT_AGG_ASK, docId)

    // The classification ran with the skill in its enum and picked it; the fixed reply made no model call.
    expect(rt.calls).toBe(1)
    expect(rt.options[0]?.responseSchema?.properties?.skill?.enum).toContain('app:bank-statement')
    expect(msg.content).toBe(answer)
    expect(msg.skillOffer).toBeUndefined()
    expect(listMessages(db, msg.conversationId).at(-1)?.skillOffer).toBeUndefined()
  })

  it('the step-5 fallthrough NEVER classifies: an ordinary question makes exactly one (unconstrained) call', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'contract.pdf', [ORDINARY_ASK])
    plantExtraction(db, docId, [{ type: 'party', value: 'Acme', normalized: 'acme' }]) // extract data present — still no trigger
    const rt = scriptedRuntime(['The termination clause allows 30 days notice.'])

    const msg = await ask(db, workspacePath, rt, skillsDirs, ORDINARY_ASK, docId)

    expect(rt.calls).toBe(1) // the grounded answer only — 0 classification calls by construction
    expect(rt.options[0]?.responseSchema).toBeUndefined()
    expect(msg.skillOffer).toBeUndefined()
  })

  it('the offer gate holds: a DISABLED bank skill is out of the deterministic offer AND out of the enum', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    setSkillEnabled(db, 'app:bank-statement', false)
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'statement.pdf', ['Zahlung 12,50 EUR an Acme.'])
    plantExtraction(db, docId, [{ type: 'amount', value: '12,50 EUR', normalized: '12.50' }])
    const rt = scriptedRuntime(['{"skill":"none"}'])

    const msg = await ask(db, workspacePath, rt, skillsDirs, AMOUNT_AGG_ASK, docId)

    // No deterministic offer (gated out) → the classifier ran instead, over an enum WITHOUT the
    // disabled skill — it structurally cannot be offered.
    expect(rt.calls).toBe(1)
    expect(rt.options[0]?.responseSchema?.properties?.skill?.enum).toEqual(['app:invoice', 'none'])
    expect(msg.skillOffer).toBeUndefined()
  })

  // #135 (audit TEST-1): the accept flow — the feature's core promise ("re-run via the EXISTING
  // regenerate path with the skill explicitly set") — through the REAL handler, main-side.
  it('#135: accepting the offer replaces the prior answer with a skill-stamped re-run (no new offer)', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'statement.pdf', ['Zahlung 12,50 EUR an Acme.'])
    plantExtraction(db, docId, [{ type: 'amount', value: '12,50 EUR', normalized: '12.50' }])
    // Call 1 (the accept's classifier — the deterministic ask re-triggers classification with bank
    // excluded as the turn's own skill): declines, so the re-answer carries no fresh offer here.
    const rt = scriptedRuntime(['{"skill":"none"}'])
    const conv = createConversation(db, { mode: 'documents', scope: { collectionIds: [], documentIds: [docId] } })
    registerRagIpc(makeCtx(db, workspacePath, rt, skillsDirs))

    // Turn 1: the deterministic offer is minted (zero model calls).
    const { result: first } = await invoke(handlers, IPC.askDocuments, conv.id, AMOUNT_AGG_ASK)
    const firstMsg = first as Message
    expect(firstMsg.skillOffer?.installId).toBe('app:bank-statement')
    expect(rt.calls).toBe(0)

    // The ACCEPT: regenerate with the offered skill explicitly set — the renderer's wire tuple.
    const { result: second } = await invoke(
      handlers,
      IPC.askDocuments,
      conv.id,
      '',
      'app:bank-statement',
      /* regenerate */ true
    )
    const msg = second as Message

    // The prior assistant row is REPLACED (deleted + re-answered), not duplicated.
    const history = listMessages(db, conv.id)
    expect(history.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(history.at(-1)?.id).toBe(msg.id)
    expect(history.some((m) => m.id === firstMsg.id)).toBe(false)
    // The re-run is stamped with the accepted skill (the provenance glyph is honest).
    expect(msg.skillId).toBe('app:bank-statement')
    // The bank skill is excluded from its own re-offer (self-exclusion) and the classifier declined:
    // no offer on the accepted turn — the affordance does not ping-pong back.
    expect(msg.skillOffer).toBeUndefined()
    expect(rt.calls).toBe(1) // exactly the one bounded classification on the accepted turn
  })

  // #132 (audit OFFER-1): an explicit id that no longer resolves REFUSES — never a silent skill-free
  // re-answer — and the refusal fires BEFORE the F2-deferred delete, so the prior answer survives.
  it('#132: accepting an offer for a since-disabled skill refuses and leaves the answer untouched', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'statement.pdf', ['Zahlung 12,50 EUR an Acme.'])
    plantExtraction(db, docId, [{ type: 'amount', value: '12,50 EUR', normalized: '12.50' }])
    const rt = scriptedRuntime([])
    const conv = createConversation(db, { mode: 'documents', scope: { collectionIds: [], documentIds: [docId] } })
    registerRagIpc(makeCtx(db, workspacePath, rt, skillsDirs))
    const { result: first } = await invoke(handlers, IPC.askDocuments, conv.id, AMOUNT_AGG_ASK)
    const firstMsg = first as Message
    expect(firstMsg.skillOffer?.installId).toBe('app:bank-statement')

    // The user disables the skill in Settings → Skills, then clicks the (stale) offer.
    setSkillEnabled(db, 'app:bank-statement', false)
    await expect(
      invoke(handlers, IPC.askDocuments, conv.id, '', 'app:bank-statement', /* regenerate */ true)
    ).rejects.toThrow(tr('main.chat.skillUnavailable'))

    // The prior answer (offer included) is untouched — the click destroyed nothing.
    const history = listMessages(db, conv.id)
    expect(history.at(-1)?.id).toBe(firstMsg.id)
    expect(history.at(-1)?.skillOffer?.installId).toBe('app:bank-statement')
    expect(inFlightStreams.has(conv.id)).toBe(false)
    expect(rt.calls).toBe(0) // and no classifier call was wasted on the refused turn
  })

  // #135 Low (audit): the classifier's SELF-exclusion — a fallback turn already shaped by a skill
  // must exclude that skill from the enum (previously untested; every prior test ran skill-less,
  // making the `c.installId !== skill?.installId` filter vacuous).
  it('the classifier enum excludes the skill that already shaped the turn', async () => {
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'contract.pdf', ['Vertrag zwischen Acme und Globex.'])
    plantExtraction(db, docId, [{ type: 'party', value: 'Acme', normalized: 'acme' }])
    const rt = scriptedRuntime(['{"skill":"none"}'])
    const conv = createConversation(db, { mode: 'documents', scope: { collectionIds: [], documentIds: [docId] } })
    registerRagIpc(makeCtx(db, workspacePath, rt, skillsDirs))

    // The turn is explicitly shaped by bank-statement (an instruction-kind skill in this world, so
    // the coverage-extract engine still serves the listing) — the classifier must not re-offer it.
    await invoke(handlers, IPC.askDocuments, conv.id, PARTY_AGG_ASK, 'app:bank-statement')

    expect(rt.calls).toBe(1)
    expect(rt.options[0]?.responseSchema?.properties?.skill?.enum).toEqual(['app:invoice', 'none'])
  })
})

// #133 (audit ROUTE-1): the mint-time ENGAGEMENT filter, with the REAL analysis handlers registered
// (module-global registry — this describe runs LAST in the file so the earlier instruction-skill
// worlds stay handler-free). The audit's traced scenario: a party-grouping ask draws a classifier
// offer for Invoice Analysis, whose `applies()`/`classMatches` miss the question — the accept then
// silently re-ran the same engine stamped `skillId: app:invoice` and re-classified with invoice
// excluded (offer ping-pong). The enum now structurally excludes a candidate whose engine would not
// engage this question+scope.
describe('askDocuments — the #133 engagement filter (real handlers)', () => {
  it('a candidate whose engine would not engage is OUT of the enum; an engaging one stays', async () => {
    registerBuiltinSkillAnalysisHandlers()
    const { db, workspacePath, skillsDirs } = freshWorld()
    const embedder = new MockEmbedder()
    const docId = await seedEmbeddedDoc(db, embedder, 'contract.pdf', ['Vertrag zwischen Acme und Globex.'])
    plantExtraction(db, docId, [{ type: 'party', value: 'Acme', normalized: 'acme' }])
    const rt = scriptedRuntime(['{"skill":"none"}'])

    await ask(db, workspacePath, rt, skillsDirs, PARTY_AGG_ASK, docId)

    expect(rt.calls).toBe(1)
    // Invoice: `routeMatch('invoice', …)` misses a party-grouping ask, no invoice extraction, no doc
    // signals ⇒ its engine would skip and the same answer would regenerate mis-stamped — EXCLUDED.
    // Bank: "gruppiere" is category-shaped ⇒ `intends()` holds (the W2 pre-pass handles any doc-count
    // miss honestly) — KEPT.
    expect(rt.options[0]?.responseSchema?.properties?.skill?.enum).toEqual(['app:bank-statement', 'none'])
  })

  // #779, the other half: the same no-context turn as the fence-only row above, but Bank Statement Analysis now has
  // its real engine, which reads the whole statement rather than top-k. Accepting it can answer what retrieval could
  // not, so the offer stays on the fixed reply.
  it('trigger (b), no section matches the question: a skill whose engine engages stays offered (#779)', async () => {
    registerBuiltinSkillAnalysisHandlers()
    const { db, workspacePath, skillsDirs } = freshWorld()
    const { seed, answer } = NO_CONTEXT_WORLDS[0]!
    const docId = await seed(db)
    const rt = scriptedRuntime(['{"skill":"app:bank-statement"}'])

    const msg = await ask(db, workspacePath, rt, skillsDirs, AMOUNT_AGG_ASK, docId)

    expect(rt.calls).toBe(1)
    expect(msg.content).toBe(answer)
    expect(msg.skillOffer).toEqual({ installId: 'app:bank-statement', title: 'Bank Statement Analysis', source: 'classifier' })
    expect(listMessages(db, msg.conversationId).at(-1)?.skillOffer).toEqual(msg.skillOffer)
  })
})
