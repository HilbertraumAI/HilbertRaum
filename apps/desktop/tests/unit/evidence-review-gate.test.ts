import { describe, it, expect } from 'vitest'
import { parseGenerationSnapshot, parseSourceSnapshots } from '../../src/main/services/evidence-reviews'
import { deriveReadyGate, isReviewEligible } from '../../src/shared/evidence-review'
import type { AnswerBlockKind, CoverageInfo, ReviewDecision } from '../../src/shared/types'

// EP-1 Phase 0 (plan §5) — the D-7 ready-gate derivation matrix + the pure tolerant
// snapshot parsers + the shared spec §9.1 eligibility predicate (`isReviewEligible`).
// Storage-level behavior lives in tests/integration/evidence-reviews.test.ts.

function item(
  kind: 'block' | 'selection',
  decision: ReviewDecision,
  blockKind: AnswerBlockKind | null = null
): { kind: 'block' | 'selection'; blockKind: AnswerBlockKind | null; decision: ReviewDecision } {
  return { kind, blockKind, decision }
}

describe('deriveReadyGate (D-7: all non-heading answer blocks decided)', () => {
  it('an item-less review is vacuously eligible (nothing to review)', () => {
    expect(deriveReadyGate([])).toEqual({ eligible: true, requiredTotal: 0, decidedTotal: 0 })
  })

  it('an undecided paragraph block blocks readiness', () => {
    expect(deriveReadyGate([item('block', 'not_reviewed', 'paragraph')])).toEqual({
      eligible: false,
      requiredTotal: 1,
      decidedTotal: 0
    })
  })

  it.each<ReviewDecision>([
    'supported',
    'partly_supported',
    'not_supported',
    'follow_up',
    'not_applicable'
  ])('decision %s counts as decided (not_applicable included — D-7)', (decision) => {
    expect(deriveReadyGate([item('block', decision, 'paragraph')])).toEqual({
      eligible: true,
      requiredTotal: 1,
      decidedTotal: 1
    })
  })

  it('heading blocks are exempt — even an explicitly not_reviewed heading never gates', () => {
    expect(deriveReadyGate([item('block', 'not_reviewed', 'heading')])).toEqual({
      eligible: true,
      requiredTotal: 0,
      decidedTotal: 0
    })
  })

  it('an UNCLASSIFIED block (blockKind null) is required — corruption cannot exempt a block', () => {
    expect(deriveReadyGate([item('block', 'not_reviewed', null)])).toEqual({
      eligible: false,
      requiredTotal: 1,
      decidedTotal: 0
    })
  })

  it('selections never gate readiness (they are reviewer refinements, not answer blocks)', () => {
    expect(deriveReadyGate([item('selection', 'not_reviewed', 'paragraph')])).toEqual({
      eligible: true,
      requiredTotal: 0,
      decidedTotal: 0
    })
  })

  it('mixed review: eligible only once every required block is decided', () => {
    const items = [
      item('block', 'not_applicable', 'heading'), // exempt AND decided-by-default
      item('block', 'supported', 'paragraph'),
      item('block', 'not_reviewed', 'list_item'), // the one undecided required item
      item('block', 'follow_up', 'table'),
      item('selection', 'not_reviewed', 'paragraph') // never required
    ]
    expect(deriveReadyGate(items)).toEqual({ eligible: false, requiredTotal: 3, decidedTotal: 2 })
    items[2] = item('block', 'not_supported', 'list_item')
    expect(deriveReadyGate(items)).toEqual({ eligible: true, requiredTotal: 3, decidedTotal: 3 })
  })

  it('fence/blockquote blocks are required like paragraphs', () => {
    expect(
      deriveReadyGate([
        item('block', 'not_reviewed', 'fence'),
        item('block', 'not_reviewed', 'blockquote')
      ])
    ).toEqual({ eligible: false, requiredTotal: 2, decidedTotal: 0 })
  })
})

describe('parseSourceSnapshots (tolerant — malformed → safe defaults, never a throw)', () => {
  it('null / not-JSON / non-array / empty degrade to []', () => {
    expect(parseSourceSnapshots(null)).toEqual([])
    expect(parseSourceSnapshots('not json at all {')).toEqual([])
    expect(parseSourceSnapshots('{"key":"s1"}')).toEqual([])
    expect(parseSourceSnapshots('[]')).toEqual([])
  })

  it('keeps valid elements, drops the rest; unknown kind/identity coalesce to the WEAKEST claim', () => {
    const json = JSON.stringify([
      {
        key: 's1',
        documentTitle: 'contract.pdf',
        kind: 'direct_excerpt',
        identity: 'resolved',
        documentId: 'doc-1',
        documentSha256: 'abc',
        pageNumber: 3,
        snippet: 'Termination requires 30 days notice.',
        availabilityAtCreation: 'available'
      },
      42, // not an object
      { documentTitle: 'no key' }, // missing required key
      { key: 's2', documentTitle: 'weird.pdf', kind: 'super_citation', identity: 'yes', pageNumber: 'three' }
    ])
    const parsed = parseSourceSnapshots(json)
    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toMatchObject({
      key: 's1',
      kind: 'direct_excerpt',
      identity: 'resolved',
      documentId: 'doc-1',
      availabilityAtCreation: 'available',
      pageNumber: 3
    })
    // The repaired element claims NOTHING it cannot prove: provenance-strength kind,
    // unresolved identity, no availability, dropped mistyped page number.
    expect(parsed[1]).toMatchObject({
      key: 's2',
      kind: 'whole_document_provenance',
      identity: 'unresolved',
      availabilityAtCreation: null,
      pageNumber: null
    })
  })

  it('availability is never reported for an unresolved identity (it cannot be known)', () => {
    const parsed = parseSourceSnapshots(
      JSON.stringify([
        { key: 's1', documentTitle: 't', identity: 'unresolved', availabilityAtCreation: 'available' }
      ])
    )
    expect(parsed[0].availabilityAtCreation).toBeNull()
  })
})

describe('parseGenerationSnapshot (tolerant — absent = "Unavailable", never invented)', () => {
  it('null / not-JSON / array / primitive degrade to null', () => {
    expect(parseGenerationSnapshot(null)).toBeNull()
    expect(parseGenerationSnapshot('nope {')).toBeNull()
    expect(parseGenerationSnapshot('[1,2]')).toBeNull()
    expect(parseGenerationSnapshot('"just a string"')).toBeNull()
  })

  it('field-tolerant: mistyped fields drop to null, valid ones survive', () => {
    const parsed = parseGenerationSnapshot(
      JSON.stringify({
        generatedAt: '2026-07-18T00:00:00.000Z',
        modelId: 'qwen3-4b',
        modelDisplayName: 12,
        appVersion: '0.1.52',
        answerTruncated: 'yes',
        answerMode: 'relevance'
      })
    )
    expect(parsed).toEqual({
      generatedAt: '2026-07-18T00:00:00.000Z',
      modelId: 'qwen3-4b',
      modelDisplayName: null,
      skillId: null,
      skillDisplayName: null,
      appVersion: '0.1.52',
      answerTruncated: null,
      answerEndedEarly: null,
      answerMode: 'relevance'
    })
  })

  it('an unknown answerMode drops to null (never a guessed mode)', () => {
    expect(parseGenerationSnapshot(JSON.stringify({ answerMode: 'psychic' }))?.answerMode).toBeNull()
  })
})

describe('isReviewEligible (spec §9.1 — the shared entry-point rule)', () => {
  it('assistant + citations, or assistant + coverage', () => {
    const citations = [{ label: 'S1', sourceTitle: 'A.pdf' }]
    const coverage: CoverageInfo = { mode: 'tree', chunksCovered: 1, chunksTotal: 1 }
    expect(isReviewEligible({ role: 'assistant', citations })).toBe(true)
    expect(isReviewEligible({ role: 'assistant', coverage })).toBe(true)
    // Not eligible: user turns, answers without document grounding.
    expect(isReviewEligible({ role: 'user', citations })).toBe(false)
    expect(isReviewEligible({ role: 'assistant' })).toBe(false)
    expect(isReviewEligible({ role: 'assistant', citations: [] })).toBe(false)
  })

  // #1152: a list answer stores how much was read, for the label. It still has no sources to check, so it still gets
  // no review. A skill's answer over the whole document stores the same mode without the unread count.
  it('a list answer with its coverage is not eligible; another answer read by extraction is', () => {
    const read: CoverageInfo = { mode: 'extract', chunksCovered: 4, chunksTotal: 4, fullyChunked: true }
    expect(isReviewEligible({ role: 'assistant', coverage: { ...read, unparsedChunks: 0 } })).toBe(false)
    expect(isReviewEligible({ role: 'assistant', coverage: { ...read, unparsedChunks: 1, fullyChunked: false } })).toBe(false)
    expect(isReviewEligible({ role: 'assistant', coverage: read })).toBe(true)
  })

  // #976 (follow-ups wave 6, G-7): living in a documents conversation was the third leg and is gone. The rows a documents
  // chat writes with neither field (a small-talk reply, the fixed no-context reply, a routing answer, a refusal, the
  // deterministic listing) have nothing to review. The predicate no longer takes a conversation at all.
  it('an answer with neither citations nor coverage is not eligible, whatever else it carries', () => {
    for (const shape of [
      {},
      { citations: [] },
      { citations: undefined, coverage: undefined }
    ]) {
      expect(isReviewEligible({ role: 'assistant', ...shape }), JSON.stringify(shape)).toBe(false)
    }
    const archive = [{ label: 'S1', sourceTitle: 'Wikipedia', sourceKind: 'archive' as const, packId: 'p1', articlePath: 'A/Rent' }]
    expect(isReviewEligible({ role: 'assistant', citations: archive })).toBe(true)
  })
})
