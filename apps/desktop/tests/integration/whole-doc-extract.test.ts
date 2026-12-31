import { describe, it, expect, beforeEach } from 'vitest'
import type { Db } from '../../src/main/services/db'
import { getDocument, reconcileStuckExtracts, reindexDocument } from '../../src/main/services/ingestion'
import { TASK_DOCUMENT_NOT_READY_MESSAGE, type DocTaskManager } from '../../src/main/services/doctasks'
import {
  aggregateExtractions,
  extractDocument,
  SCAN_MARKER_TYPE
} from '../../src/main/services/analysis/extract'
import { buildListingAnswer, listingCoverage } from '../../src/main/services/analysis/listing-answer'
import { ModelSlotArbiter } from '../../src/main/services/analysis/model-slot-arbiter'
import { t, type MessageKey, type MessageParams } from '../../src/shared/i18n'
import { EXTRACT_RECORD_TYPES, type ExtractionListing, type RetrievalScope } from '../../src/shared/types'
import {
  docTaskManager,
  docTaskRuntime,
  docTaskWorld,
  importText,
  importWords,
  userPromptOf,
  waitTerminal,
  wordsText,
  type DocRuntime,
  type DocRuntimeCall,
  type DocRuntimeOptions,
  type DocTaskWorld
} from '../helpers/doctask-fixtures'

const tr = (key: MessageKey, params?: MessageParams): string => t('en', key, params)

// Whole-document-analysis Phase 3 (plan §4.2/§6/§7): the per-chunk structured-extract pass +
// the query-time SQL aggregation. Mock runtime — a deterministic JSON-array reply driven by
// `@@token@@` markers in the passage; no model, no network.

let w: DocTaskWorld
let db: Db
let storeDir: string

beforeEach(() => {
  w = docTaskWorld('wdx')
  ;({ db, storeDir } = w)
})

/** The extract pass's mock: a JSON array of {type:'party', value} per `@@token@@` in the passage; `@@BADJSON@@`
 *  replies unparseable (both attempts), exercising the unparsed-marker path (H7). */
function extractReply(call: DocRuntimeCall): string {
  const user = userPromptOf(call)
  const at = user.indexOf('Passage:\n')
  const passage = at >= 0 ? user.slice(at + 'Passage:\n'.length) : ''
  if (passage.includes('@@BADJSON@@')) return 'sorry — I have no structured output for you here'
  return JSON.stringify([...passage.matchAll(/@@(\w+)@@/g)].map((m) => ({ type: 'party', value: m[1] })))
}
const extractRuntime = (o: DocRuntimeOptions = {}): DocRuntime =>
  docTaskRuntime({ modelId: 'extract-model', tokens: 'whole', reply: extractReply, ...o })
const mgr = (rt: DocRuntime): DocTaskManager => docTaskManager(w, { getRuntime: () => rt })

const chunkCount = (id: string): number =>
  (db.prepare('SELECT COUNT(*) AS n FROM chunks WHERE document_id = ?').get(id) as { n: number }).n
const extractStatus = (id: string): string | null =>
  (db.prepare('SELECT extract_status FROM documents WHERE id = ?').get(id) as { extract_status: string | null })
    .extract_status
const recordRows = (id: string): number =>
  (db.prepare('SELECT COUNT(*) AS n FROM extraction_records WHERE document_id = ?').get(id) as { n: number }).n

// ---- The pass: O(n) calls, scan markers, unparsed accounting -----------------------------

describe('extract pass', () => {
  it('makes O(n) model calls (one per chunk) and marks every chunk scanned', async () => {
    const id = await importWords(w, 2000)
    const n = chunkCount(id)
    expect(n).toBeGreaterThan(1)
    const rt = extractRuntime()
    const m = mgr(rt)
    const { jobId } = m.startDocTask({ kind: 'extract', documentIds: [id] })
    const s = await waitTerminal(m, jobId)
    expect(s.state).toBe('done')
    expect(rt.calls.length).toBe(n) // exactly one generate per chunk
    expect(extractStatus(id)).toBe('ready')
    // Every chunk got exactly one __scan__ marker.
    const markers = (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM extraction_records WHERE document_id = ? AND record_type = ?`
        )
        .get(id, SCAN_MARKER_TYPE) as { n: number }
    ).n
    expect(markers).toBe(n)
  })

  it('C4: refuses a legacy (fully_chunked NULL) doc before any model call; a re-index lets it extract (#682)', async () => {
    // extractDocument has no marker check of its own, so the manager's C4 gate is all that keeps "every section
    // scanned" from being claimed over a silently truncated legacy chunk set.
    const id = await importWords(w, 1500)
    db.prepare('UPDATE documents SET fully_chunked = NULL WHERE id = ?').run(id)
    // Every earlier admission check passes (a runtime, one indexed doc with chunks), so the refusal is C4's.
    expect(getDocument(db, id)?.status).toBe('indexed')
    expect(chunkCount(id)).toBeGreaterThan(1)
    const rt = extractRuntime()
    const m = mgr(rt)
    expect(() => m.startDocTask({ kind: 'extract', documentIds: [id] })).toThrow(TASK_DOCUMENT_NOT_READY_MESSAGE)
    expect(rt.calls).toHaveLength(0)
    expect(extractStatus(id)).toBeNull()
    expect(recordRows(id)).toBe(0)

    // Re-index re-chunks fully (sets the marker); the same request then runs to the end.
    await reindexDocument(db, storeDir, id)
    expect((await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)).state).toBe('done')
    expect(extractStatus(id)).toBe('ready')
    expect(rt.calls).toHaveLength(chunkCount(id))
  })

  it('records an unparsed marker (never drops the chunk) when a reply is unparseable [H7]', async () => {
    const id = await importText(w, 'Intro text. @@BADJSON@@ trailing text.')
    const rt = extractRuntime()
    const m = mgr(rt)
    const { jobId } = m.startDocTask({ kind: 'extract', documentIds: [id] })
    expect((await waitTerminal(m, jobId)).state).toBe('done')
    // One retry then an unparsed marker → 2 calls for the one chunk.
    expect(rt.calls.length).toBe(2)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'party')
    expect(listing.scannedChunks).toBe(1)
    expect(listing.unparsedChunks).toBe(1)
  })

  it('a warm cache makes a re-run cost 0 model calls (resume/idempotent)', async () => {
    const id = await importWords(w, 1500)
    const rt = extractRuntime()
    const m = mgr(rt)
    await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    const firstCalls = rt.calls.length
    expect(firstCalls).toBeGreaterThan(0)
    // Second pass over the unchanged chunks: every chunk is cached via its __scan__ marker.
    await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(rt.calls.length).toBe(firstCalls) // no additional generate calls
    expect(extractStatus(id)).toBe('ready')
  })

  it('re-extract is idempotent per chunk — the __scan__ marker count never doubles [DATA-3]', async () => {
    const id = await importWords(w, 1500)
    const n = chunkCount(id)
    expect(n).toBeGreaterThan(1)
    const markerCount = (): number =>
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM extraction_records WHERE document_id = ? AND record_type = ?`
          )
          .get(id, SCAN_MARKER_TYPE) as { n: number }
      ).n

    // First pass: exactly one __scan__ marker per chunk.
    const m1 = mgr(extractRuntime())
    await waitTerminal(m1, m1.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(markerCount()).toBe(n)

    // Second pass over the unchanged document: every chunk is a cache hit (matching marker) → it is
    // SKIPPED, so no new markers are written. The audit's concern — markers doubling per generation.
    const m2 = mgr(extractRuntime())
    await waitTerminal(m2, m2.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(markerCount()).toBe(n) // still one per chunk, NOT 2n

    // Force the COMMIT path (not the cache skip): mutate one chunk's text so its content hash changes
    // → the next pass MISSES the cache and re-commits that chunk. commitChunk deletes the chunk's
    // prior rows before inserting, so its marker is REPLACED, never accumulated.
    const firstChunk = db
      .prepare('SELECT id FROM chunks WHERE document_id = ? ORDER BY chunk_index LIMIT 1')
      .get(id) as { id: string }
    db.prepare('UPDATE chunks SET text = ? WHERE id = ?').run(
      'Totally different chunk text for re-extraction.',
      firstChunk.id
    )
    const m3 = mgr(extractRuntime())
    await waitTerminal(m3, m3.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(markerCount()).toBe(n) // the re-commit replaced the chunk's marker — no doubling
  })

  it('escalates the retry token cap so a reasoning model that burns the first budget still extracts [#50]', async () => {
    // A reasoning model can spend the whole 384-token budget on reasoning_content: the
    // manager's generate discards reasoning deltas, so attempt 1 collapses to ''. The retry
    // must raise the cap — at temperature 0 an identical retry is byte-identical.
    const id = await importText(w, 'Payment of € 12,90 to @@acme@@ on 2026-01-01.')
    // All reasoning, no content at the small cap; room to answer at the escalated cap.
    const rt = extractRuntime({
      reply: (c) => ((c.options?.maxTokens ?? 0) <= 384 ? '' : '[{"type":"party","value":"acme"}]')
    })
    const m = mgr(rt)
    expect((await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)).state).toBe('done')
    expect(rt.calls.length).toBe(2)
    const budgets = rt.calls.map((c) => c.options?.maxTokens)
    expect(budgets[0]).toBe(384)
    expect(budgets[1]).toBeGreaterThan(384) // the escalated retry cap
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'party')
    expect(listing.unparsedChunks).toBe(0) // the chunk parsed on the escalated attempt
    expect(listing.items.map((i) => i.value)).toContain('acme')
  })

  it('sends the D55 responseSchema (grammar) on EVERY attempt, and the prompt still describes the JSON shape [STR-1 §5.1]', async () => {
    // The wire format is grammar-constrained (top-level array of {type, value}; the type enum
    // tracks EXTRACT_RECORD_TYPES so a type-set change cannot silently drift the schema). The
    // schema rides on the retry too — and the prompt keeps describing the shape, because
    // llama-server does NOT inject the schema into the prompt (llama.cpp grammars/README).
    const id = await importText(w, 'Intro text. @@BADJSON@@ trailing text.')
    const rt = extractRuntime()
    const m = mgr(rt)
    expect((await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)).state).toBe('done')
    expect(rt.calls.length).toBe(2) // unparseable → one retry (the mock ignores the schema, like MockRuntime)
    expect(rt.calls.map((c) => c.options)).toHaveLength(2)
    for (const o of rt.calls.map((c) => c.options)) {
      expect(o?.responseSchemaName).toBe('extraction_items')
      const schema = o?.responseSchema
      expect(schema?.type).toBe('array')
      expect(schema?.items?.type).toBe('object')
      expect(schema?.items?.required).toEqual(['type', 'value'])
      expect(schema?.items?.additionalProperties).toBe(false)
      expect(schema?.items?.properties?.type?.enum).toEqual([...EXTRACT_RECORD_TYPES])
      expect(schema?.items?.properties?.value?.minLength).toBe(1)
    }
    for (const p of rt.calls.map(userPromptOf)) {
      expect(p).toContain('Reply with ONLY a JSON array')
    }
  })

  it('still salvages a cap-truncated grammatical array on the final attempt — grammar cannot prevent a token-cap cut [#50]', async () => {
    // A grammar guarantees every EMITTED token fits the array shape; it cannot stop the token
    // cap from cutting the array mid-object. The #50 ladder therefore stays: attempt 1 fails
    // tolerant parse (no salvage), the escalated attempt salvages the complete leading items.
    const id = await importText(w, 'Payment to @@acme@@ and @@globex@@.')
    const truncated = '[{"type":"party","value":"acme"},{"type":"party","value":"glo'
    const rt = extractRuntime({ reply: () => truncated })
    const m = mgr(rt)
    expect((await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)).state).toBe('done')
    expect(rt.calls.length).toBe(2) // truncation is NOT salvaged on attempt 1 (partial-list guard)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'party')
    expect(listing.unparsedChunks).toBe(0) // ok marker — the salvage recovered the leading item
    expect(listing.items.map((i) => i.value)).toEqual(['acme'])
  })

  // F-01 (audit 2026-07-16): the scan cache was content-keyed ONLY — after a chat-model swap an
  // explicit re-run hit every old-model `ok` marker (0 calls) and flipped extract_status to
  // 'ready' without re-extracting, so listings permanently served the weakest model that ever
  // scanned the document. The markerExists lookup is now ALSO keyed by the current pass's
  // model_id (the sibling tree cache's M12 posture); commitChunk's delete-then-insert makes the
  // replacement clean. The hash itself stays model-free (analysis-extract-hash.test.ts pins it
  // byte-identical; persisted rows must stay addressable).
  it('a model swap invalidates the scan cache — an explicit re-run under a different model re-extracts (F-01)', async () => {
    const id = await importText(w, 'Payment to @@acme@@ and @@globex@@.')
    // Pass 1 under model A ('extract-model'): the chunk scans ok.
    const modelA = extractRuntime()
    const mA = mgr(modelA)
    await waitTerminal(mA, mA.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(modelA.calls.length).toBe(1)
    const modelIds = (): string[] =>
      (
        db
          .prepare('SELECT DISTINCT model_id AS m FROM extraction_records WHERE document_id = ?')
          .all(id) as unknown as Array<{ m: string }>
      ).map((r) => r.m)
    expect(modelIds()).toEqual(['extract-model'])

    // Pass 2 under model B: the old-model ok marker must be a cache MISS — the chunk is
    // re-extracted and its rows now carry model B (replaced, never mixed). A second runtime under a
    // different model id.
    const modelB = extractRuntime({ modelId: 'stronger-model' })
    const mB = mgr(modelB)
    await waitTerminal(mB, mB.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(modelB.calls.length).toBe(1) // generate ran again under the new model
    expect(modelIds()).toEqual(['stronger-model']) // rows replaced — no mixed-model set
    expect(extractStatus(id)).toBe('ready')
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'party')
    expect(listing.items.map((i) => i.value).sort()).toEqual(['acme', 'globex'])

    // Same-model re-run stays a warm cache — the #50 economy holds (0 further calls).
    const mB2 = mgr(modelB)
    await waitTerminal(mB2, mB2.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(modelB.calls.length).toBe(1)
  })

  it('an unparsed marker is NOT a cache hit — the next run retries the chunk [#50]', async () => {
    const id = await importText(w, 'Once-broken chunk. @@BADJSON@@')
    // Run 1: unparseable both attempts → unparsed marker (the poisoned state of #50).
    const bad = extractRuntime()
    const m1 = mgr(bad)
    await waitTerminal(m1, m1.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(aggregateExtractions(db, { documentIds: [id] }, 'party').unparsedChunks).toBe(1)

    // Run 2 (e.g. after switching to a better model): the unparsed chunk is RETRIED, not
    // skipped, and its marker is REPLACED by an ok scan with the extracted items.
    const good = extractRuntime({ reply: () => '[{"type":"party","value":"alice"}]' })
    const m2 = mgr(good)
    await waitTerminal(m2, m2.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(good.calls.length).toBe(1) // the unparsed chunk was a cache MISS
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'party')
    expect(listing.unparsedChunks).toBe(0) // marker replaced, never doubled
    expect(listing.scannedChunks).toBe(1)
    expect(listing.items.map((i) => i.value)).toContain('alice')

    // Run 3 over the now-ok chunk: back to a warm cache, 0 calls.
    const m3 = mgr(good)
    await waitTerminal(m3, m3.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
    expect(good.calls.length).toBe(1)
  })

  it('rolls back on an injected insert failure; the shared connection is not poisoned [H11]', async () => {
    const id = await importText(w, 'Body with @@alice@@ and @@bob@@.')
    let failOnce = true
    const wrapped = {
      prepare(sql: string) {
        const stmt = db.prepare(sql)
        if (failOnce && sql.includes('INSERT INTO extraction_records')) {
          return {
            run: () => {
              failOnce = false
              throw new Error('SQLITE_IOERR: injected extraction insert failure')
            }
          }
        }
        return stmt
      },
      exec: (sql: string) => db.exec(sql)
    } as unknown as Db

    await expect(
      extractDocument(id, {
        db: wrapped,
        modelId: 'm',
        signal: new AbortController().signal,
        arbiter: new ModelSlotArbiter(),
        jobId: 'job-x-h11',
        generate: async () => '[{"type":"party","value":"alice"}]'
      })
    ).rejects.toThrow(/injected extraction insert/)

    // The connection is usable: a fresh transaction starts cleanly (no dangling BEGIN).
    expect(() => {
      db.exec('BEGIN')
      db.exec('COMMIT')
    }).not.toThrow()
    // Left resumable: still 'extracting', not finalized to 'ready'.
    expect(extractStatus(id)).toBe('extracting')
    expect(reconcileStuckExtracts(db, new Date(Date.now() + 1000).toISOString())).toBe(1)
    expect(extractStatus(id)).toBe('pending')
  })
})

// ---- Aggregation: GROUP BY via buildScopeFilter, 0 model calls ---------------------------

describe('aggregateExtractions', () => {
  async function extractOf(id: string): Promise<void> {
    const m = mgr(extractRuntime())
    await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [id] }).jobId)
  }

  it('GROUPs by normalized_value with counts + provenance, matching a planted ground-truth', async () => {
    const id = await importText(w, 'Pay @@alice@@ then @@bob@@. Later @@alice@@ signs again.')
    await extractOf(id)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'party')
    const byValue = new Map(listing.items.map((i) => [i.value, i]))
    expect([...byValue.keys()].sort()).toEqual(['alice', 'bob'])
    expect(byValue.get('alice')!.count).toBe(2) // planted twice
    expect(byValue.get('bob')!.count).toBe(1)
    expect(byValue.get('alice')!.sourceChunkIds.length).toBeGreaterThan(0) // per-item provenance
    expect(listing.scannedChunks).toBe(1)
    expect(listing.unparsedChunks).toBe(0)
    expect(listing.fullyChunked).toBe(true)
  })

  it('excludes an archived in-scope document [M3]', async () => {
    const a = await importText(w, '@@alice@@ only in A.', { name: 'a.txt' })
    const b = await importText(w, '@@zach@@ only in B.', { name: 'b.txt' })
    const m = mgr(extractRuntime())
    await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [a] }).jobId)
    await waitTerminal(m, m.startDocTask({ kind: 'extract', documentIds: [b] }).jobId)
    db.prepare("UPDATE documents SET lifecycle = 'archived' WHERE id = ?").run(b)

    const scope: RetrievalScope = { documentIds: [a, b] } // includeArchived defaults false
    const listing = aggregateExtractions(db, scope, 'party')
    const values = listing.items.map((i) => i.value)
    expect(values).toContain('alice')
    expect(values).not.toContain('zach') // archived B excluded
  })

  it('the listing answer is honest — "sections scanned" + caveat, never bare "complete" [H7]', async () => {
    const id = await importText(w, 'Pay @@alice@@ then @@bob@@ once.')
    await extractOf(id)
    const answer = buildListingAnswer(db, aggregateExtractions(db, { documentIds: [id] }, 'party'), tr)
    expect(answer).toMatch(/sections scanned/)
    expect(answer).toMatch(/not guaranteed complete/)
    expect(answer).toMatch(/alice/)
    expect(answer).toMatch(/bob/)
  })

  it('a multi-doc scope with extraction on only ONE doc says "sections scanned", NOT "whole document" [RAG-1]', async () => {
    // Two indexed, fully-chunked documents, but extraction ran on only A. `fullyChunked` is
    // true (neither doc is missing the marker), yet only A's chunks carry a `__scan__` marker
    // → scannedChunks < totalChunks. The over-claim the H7 invariant forbids is "the whole
    // document"; the honest wording is "sections scanned: N".
    const a = await importText(w, 'Pay @@alice@@ and @@bob@@.', { name: 'a.txt' })
    const b = await importText(w, 'Some unrelated text with no tokens to extract.', { name: 'b.txt' })
    await extractOf(a) // NOT b

    const listing = aggregateExtractions(db, { documentIds: [a, b] }, 'party')
    expect(listing.items.length).toBeGreaterThan(0) // alice/bob, so we hit the coverage branch
    expect(listing.fullyChunked).toBe(true) // both docs are fully chunked (the chunking invariant)
    expect(listing.scannedChunks).toBeLessThan(listing.totalChunks) // but B was never scanned

    const answer = buildListingAnswer(db, listing, tr)
    expect(answer).not.toMatch(/whole document/) // RAG-1: no over-claim
    expect(answer).toMatch(/sections scanned/) // honest coverage wording

    // The single-document fully-extracted scope is unchanged: it DOES say "whole document".
    const soloAnswer = buildListingAnswer(db, aggregateExtractions(db, { documentIds: [a] }, 'party'), tr)
    expect(soloAnswer).toMatch(/whole document/)
  })

  // #1152: the answer stores what its first line says, and the label under it reads only that. "The whole document"
  // needs ONE document, all of it indexed, every section scanned and one readable at least: `whole` is the claim both
  // make. Two sections per document (600 words) unless a row says otherwise.
  const TWO_SECTIONS = 600
  /** The state a re-index over the section limit leaves behind (ingestion-limits.test.ts): the old sections and their
   *  extract rows stay, the document is failed and no longer whole. */
  const failReindex = (id: string): void => {
    db.prepare("UPDATE documents SET status = 'failed', fully_chunked = NULL WHERE id = ?").run(id)
  }
  it.each<{
    name: string
    /** Imports and extracts; returns the documents in scope. */
    seed: () => Promise<string[]>
    want: { chunksCovered: number; chunksTotal: number; unparsedChunks: number; fullyChunked: boolean }
    first: RegExp
  }>([
    {
      name: 'one document, every section read',
      seed: async () => {
        const id = await importText(w, `@@alice@@ ${wordsText(TWO_SECTIONS)}`)
        await extractOf(id)
        return [id]
      },
      want: { chunksCovered: 2, chunksTotal: 2, unparsedChunks: 0, fullyChunked: true },
      first: /^Searched the whole document — .*sections scanned: 2:$/
    },
    {
      name: 'nothing found',
      seed: async () => {
        const id = await importWords(w, TWO_SECTIONS)
        await extractOf(id)
        return [id]
      },
      want: { chunksCovered: 2, chunksTotal: 2, unparsedChunks: 0, fullyChunked: true },
      first: /^No parties found — sections scanned: 2\.$/
    },
    {
      name: 'a section that could not be read',
      seed: async () => {
        const id = await importText(w, `@@BADJSON@@ ${wordsText(TWO_SECTIONS)} @@bob@@`)
        await extractOf(id)
        return [id]
      },
      want: { chunksCovered: 2, chunksTotal: 2, unparsedChunks: 1, fullyChunked: true },
      first: /^Searched the whole document — .*sections scanned: 2 \(1 could not be read\):$/
    },
    {
      name: 'no section could be read',
      seed: async () => {
        const id = await importText(w, '@@BADJSON@@')
        await extractOf(id)
        return [id]
      },
      want: { chunksCovered: 1, chunksTotal: 1, unparsedChunks: 1, fullyChunked: false },
      first: /^No parties found — sections scanned: 1 \(1 could not be read\)\.$/
    },
    {
      name: 'a run cancelled after the first section',
      seed: async () => {
        const id = await importText(w, `@@alice@@ ${wordsText(TWO_SECTIONS)}`)
        const m = mgr(
          extractRuntime({
            reply: (call, index) => {
              if (index === 1) m.cancelDocTask(jobId)
              return extractReply(call)
            }
          })
        )
        const { jobId } = m.startDocTask({ kind: 'extract', documentIds: [id] })
        expect((await waitTerminal(m, jobId)).state).toBe('cancelled')
        return [id]
      },
      want: { chunksCovered: 1, chunksTotal: 2, unparsedChunks: 0, fullyChunked: false },
      first: /^Search result — .*sections scanned: 1:$/
    },
    {
      name: 'two documents, both read in full',
      seed: async () => {
        const a = await importText(w, 'Pay @@alice@@.', { name: 'a.txt' })
        const b = await importText(w, 'Pay @@bob@@.', { name: 'b.txt' })
        await extractOf(a)
        await extractOf(b)
        return [a, b]
      },
      want: { chunksCovered: 2, chunksTotal: 2, unparsedChunks: 0, fullyChunked: false },
      first: /^Search result — .*sections scanned: 2:$/
    },
    {
      name: 'a document whose last re-index failed',
      seed: async () => {
        const id = await importText(w, 'Pay @@alice@@.')
        await extractOf(id)
        failReindex(id)
        return [id]
      },
      want: { chunksCovered: 1, chunksTotal: 1, unparsedChunks: 0, fullyChunked: false },
      first: /^Search result — .*sections scanned: 1:$/
    }
  ])('what a list answer stores and says first agree: $name (#1152)', async ({ seed, want, first }) => {
    const listing = aggregateExtractions(db, { documentIds: await seed() }, 'party')
    expect(buildListingAnswer(db, listing, tr).split('\n')[0]).toMatch(first)
    expect(listingCoverage(listing)).toEqual({ mode: 'extract', ...want })
  })

  it('an unparsed section is surfaced in the listing answer, never silently dropped [H7]', async () => {
    const id = await importText(w, '@@BADJSON@@')
    await extractOf(id)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'party')
    expect(listing.unparsedChunks).toBe(1)
    const answer = buildListingAnswer(db, listing, tr)
    expect(answer).toMatch(/sections scanned/)
    expect(answer).toMatch(/could not be read/)
  })

  it('an EMPTY listing dominated by unreadable sections carries the retry hint (+ skill hint for amounts) [#50]', async () => {
    const id = await importText(w, '@@BADJSON@@')
    await extractOf(id)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'amount')
    expect(listing.items.length).toBe(0)
    expect(listing.unparsedChunks).toBe(1)
    const answer = buildListingAnswer(db, listing, tr)
    expect(answer).toMatch(/Build deep index/) // points at the retry (unparsed is retryable now)
    expect(answer).toMatch(/bank-statement skill/) // amounts → the exact-extraction skill
    // A non-amount kind gets the retry hint but no bank-statement pointer.
    const partyAnswer = buildListingAnswer(db, aggregateExtractions(db, { documentIds: [id] }, 'party'), tr)
    expect(partyAnswer).toMatch(/Build deep index/)
    expect(partyAnswer).not.toMatch(/bank-statement skill/)
  })

  it('an empty listing over READABLE sections stays a plain honest "none found" — no hint [#50]', async () => {
    const id = await importText(w, 'Plain text with nothing to extract and no tokens.')
    await extractOf(id)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'amount')
    expect(listing.items.length).toBe(0)
    expect(listing.unparsedChunks).toBe(0)
    const answer = buildListingAnswer(db, listing, tr)
    expect(answer).not.toMatch(/Build deep index/)
    expect(answer).not.toMatch(/bank-statement skill/)
  })

  // #806: the coverage line leading every listing answer reads right at 1 and at 2, in English and
  // German ("Found 1 dates … 1 sections scanned" before). The listing is built by hand so the found
  // and scanned counts and the whole-document branch are set exactly; no item names a source
  // section, so no chunk is read. Where a line holds both counts they differ (2 sections scanned
  // beside 1 found, 1 beside 2), so a swapped placeholder shows; the empty line holds only the
  // scanned count, which is the row's own.
  type ListingLine = 'coverageWhole' | 'coverageSections' | 'empty'
  const LISTING_LINES: Record<'en' | 'de', Record<ListingLine, (found: number, scanned: number) => string>> = {
    en: {
      coverageWhole: (n, s) => `Searched the whole document — dates found: ${n}; sections scanned: ${s}:`,
      coverageSections: (n, s) => `Search result — dates found: ${n}; sections scanned: ${s}:`,
      empty: (_n, s) => `No dates found — sections scanned: ${s}.`
    },
    de: {
      coverageWhole: (n, s) => `Das ganze Dokument durchsucht — gefundene Daten: ${n}; durchsuchte Abschnitte: ${s}:`,
      coverageSections: (n, s) => `Suchergebnis — gefundene Daten: ${n}; durchsuchte Abschnitte: ${s}:`,
      empty: (_n, s) => `Keine Daten gefunden — durchsuchte Abschnitte: ${s}.`
    }
  }
  it.each(
    (['en', 'de'] as const).flatMap((code) =>
      (['coverageWhole', 'coverageSections', 'empty'] as const).flatMap((line) =>
        [1, 2].map((n) => [code, line, n] as const)
      )
    )
  )('%s: the %s line at %i states the counts label-first (#806)', (code, line, n) => {
    const scanned = line === 'empty' ? n : 3 - n
    const listing: ExtractionListing = {
      recordType: 'date',
      items:
        line === 'empty'
          ? []
          : ['2026-01-15', '2026-02-01'].slice(0, n).map((value) => ({ value, count: 1, sourceChunkIds: [] })),
      scannedChunks: scanned,
      unparsedChunks: 0,
      totalChunks: scanned,
      documents: 1,
      fullyChunked: line !== 'coverageSections'
    }
    const answer = buildListingAnswer(db, listing, (k, p) => t(code, k, p))
    expect(answer.split('\n')[0]).toBe(LISTING_LINES[code][line](n, scanned))
  })

  // Issue #54 (owner decision 2026-07-17, option 1): an aggregation-shaped ask (categorize /
  // group by / sum per …) served by this engine gets a WRONG-SHAPED answer — a frequency list,
  // not the requested categories/sums. A non-empty listing must LEAD with the honest shape hint
  // (+ the bank-statement-skill pointer for `amount`); without the flag it stays byte-unchanged.
  it('#54: aggregationAsk LEADS a non-empty amount listing with the shape hint + skill pointer', async () => {
    // The scripted extract runtime only emits `party` records, so plant the amount row directly
    // (the extract pass supplies the scan markers; the row shape matches the pass's own inserts).
    const id = await importText(w, 'Pay 12,50 EUR and 99,00 EUR today, plus some filler prose.')
    await extractOf(id)
    const chunkId = (
      db.prepare('SELECT id FROM chunks WHERE document_id = ? LIMIT 1').get(id) as { id: string }
    ).id
    db.prepare(
      `INSERT INTO extraction_records (id, document_id, chunk_id, record_type, value_text, normalized_value, content_hash, created_at)
       VALUES ('54rec1', ?, ?, 'amount', '12,50 EUR', '12.50', 'hash-54', '2026-07-17T00:00:00.000Z')`
    ).run(id, chunkId)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'amount')
    expect(listing.items.length).toBeGreaterThan(0)
    const answer = buildListingAnswer(db, listing, tr, { aggregationAsk: true })
    expect(answer.startsWith(tr('analysis.listing.aggregationHint'))).toBe(true)
    expect(answer).toContain(tr('analysis.listing.aggregationHintAmountSkill'))
    // The hint leads the list — it never replaces it (items + caveat still present).
    expect(answer).toMatch(/12,50/)
    expect(answer).toMatch(/not guaranteed complete/)
    // Without the flag the answer is byte-unchanged (no hint).
    const plain = buildListingAnswer(db, listing, tr)
    expect(plain).not.toContain(tr('analysis.listing.aggregationHint'))
  })

  it('#54: a non-amount aggregation listing gets the generic hint WITHOUT the bank-skill pointer', async () => {
    const id = await importText(w, 'Pay @@alice@@ then @@bob@@ once.')
    await extractOf(id)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'party')
    expect(listing.items.length).toBeGreaterThan(0)
    const answer = buildListingAnswer(db, listing, tr, { aggregationAsk: true })
    expect(answer.startsWith(tr('analysis.listing.aggregationHint'))).toBe(true)
    expect(answer).not.toContain(tr('analysis.listing.aggregationHintAmountSkill'))
  })

  it('#54: the EMPTY branch keeps its own #50 hint pair — the aggregation hint never doubles it', async () => {
    const id = await importText(w, '@@BADJSON@@')
    await extractOf(id)
    const listing = aggregateExtractions(db, { documentIds: [id] }, 'amount')
    expect(listing.items.length).toBe(0)
    const answer = buildListingAnswer(db, listing, tr, { aggregationAsk: true })
    expect(answer).not.toContain(tr('analysis.listing.aggregationHint'))
    expect(answer).toMatch(/bank-statement skill/) // the #50 pointer, exactly once
  })

  it('re-index cascades away the old rows [H1] and marks the pass stale', async () => {
    const id = await importText(w, '@@alice@@ and @@bob@@.')
    await extractOf(id)
    expect(recordRows(id)).toBeGreaterThan(0)
    expect(extractStatus(id)).toBe('ready')

    await reindexDocument(db, storeDir, id)
    expect(recordRows(id)).toBe(0) // extraction rows cascaded via chunk_id ON DELETE CASCADE
    expect(extractStatus(id)).toBe('stale')
    expect(getDocument(db, id)?.status).toBe('indexed')
  })
})
