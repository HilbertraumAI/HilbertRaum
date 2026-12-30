import { describe, it, expect } from 'vitest'
import {
  buildEvidencePackModel,
  resolveEvidencePackOptions,
  EVIDENCE_PACK_SCHEMA_VERSION,
  PACK_DECISION_ORDER
} from '../../src/main/services/evidence-pack/pack-model'
import {
  EVIDENCE_PACK_OPTION_DEFAULTS,
  packLanguageFor,
  packLanguageLineKey,
  type EvidencePaneMode
} from '../../src/shared/evidence-review'
import { UI_LANGUAGES, uiLanguageInfo, type UiLanguageInfo } from '../../src/shared/i18n'
import type { CoverageInfo, EvidencePackLanguage } from '../../src/shared/types'
import { archiveSource, makeDetail, makeItem, packOptions } from '../helpers/evidenceReview'

// EP-1 plan §8.1 — the pure pack model: §16.2 option resolution at the untrusted boundary
// (defaults + tolerance), the nine-section §16.1 normalization from stored review data
// only, the honesty-mode REUSE pin (the pack's class per coverage mode, as literals —
// unknown-PRESENT modes stay WEAK; evidencePaneMode's own table is evidence-pane-mode.test.ts),
// and the malformed→"Unavailable" (null, never invented) degradations.

// This suite's own pack metadata (the nine-section row reads the 'pack-1' id back).
const META = { packId: 'pack-1', generatedAt: '2026-07-18T12:00:00.000Z', format: 'html' } as const

describe('resolveEvidencePackOptions (spec §16.2 boundary)', () => {
  it('applies the shared defaults — privacy-sensitive technical extras OFF', () => {
    expect(resolveEvidencePackOptions(undefined)).toEqual({
      language: 'en',
      includeReviewerNotes: true,
      includeSourceExcerpts: true,
      includeDocumentHashes: true,
      includeUnreviewedItems: true,
      includeTechnicalDetails: false
    })
    // The resolver's defaults ARE the shared constant (renderer panel parity).
    expect(resolveEvidencePackOptions({})).toEqual({ language: 'en', ...EVIDENCE_PACK_OPTION_DEFAULTS })
  })

  it('keeps only literally-boolean flags and drops unknown keys (never coerced)', () => {
    const resolved = resolveEvidencePackOptions({
      includeReviewerNotes: false,
      includeTechnicalDetails: true,
      includeSourceExcerpts: 'yes', // not boolean → default
      includeDocumentHashes: 1, // not boolean → default
      includeSourcePaths: true // unknown key → dropped, no path flag exists
    })
    expect(resolved.includeReviewerNotes).toBe(false)
    expect(resolved.includeTechnicalDetails).toBe(true)
    expect(resolved.includeSourceExcerpts).toBe(true)
    expect(resolved.includeDocumentHashes).toBe(true)
    expect(resolved.includeUnreviewedItems).toBe(true)
    expect('includeSourcePaths' in resolved).toBe(false)
  })

  it("resolves language to 'de' only on the literal, else 'en'", () => {
    expect(resolveEvidencePackOptions({ language: 'de' }).language).toBe('de')
    expect(resolveEvidencePackOptions({ language: 'fr' }).language).toBe('en')
    expect(resolveEvidencePackOptions({ language: 42 }).language).toBe('en')
    expect(resolveEvidencePackOptions([]).language).toBe('en')
  })
})

describe('pack language for a UI language (UI-languages owner call D-5 (b), i18n D-L11)', () => {
  it('an English or German UI writes its pack in its own language, with no line about it', () => {
    for (const code of ['en', 'de'] as const) {
      expect(packLanguageFor(uiLanguageInfo(code))).toBe(code)
      expect(packLanguageLineKey(uiLanguageInfo(code))).toBeNull()
    }
  })

  // Fixture entries, so each row states the flag it tests: every registered language other than
  // English and German has `evidencePack: false`, the 'fr' row's input. The 'de' row proves the
  // flag decides, not whether the code happens to be a pack language.
  it.each<Pick<UiLanguageInfo, 'code' | 'evidencePack'>>([
    { code: 'fr', evidencePack: false },
    { code: 'de', evidencePack: false }
  ])('a UI language without evidence packs ($code) exports English and says so', (info) => {
    expect(packLanguageFor(info)).toBe('en')
    expect(packLanguageLineKey(info)).toBe('review.export.packLanguage.en')
  })

  it('a prototype member is not a pack language at the export boundary', () => {
    expect(resolveEvidencePackOptions({ language: 'constructor' }).language).toBe('en')
  })
})

// Checked by `npm run typecheck` (tests/ is in the web project). The pack languages are
// exactly the registered languages whose `evidencePack` flag is set: a language that writes
// packs but is missing from `EvidencePackLanguage` would export English, and one listed
// there without the flag would reach the pack renderer without its `packExport.*` keys.
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Assert<T extends true> = T
type PackLanguageRows = [
  Assert<
    Equal<Extract<(typeof UI_LANGUAGES)[number], { evidencePack: true }>['code'], EvidencePackLanguage>
  >
]

describe('buildEvidencePackModel (spec §16.1 normalization)', () => {
  it('carries the nine-section facts from the stored detail only', () => {
    const detail = makeDetail({
      reviewerLabel: 'A. Reviewer',
      generalNote: 'overall fine',
      items: [
        makeItem({ id: 'i1', ordinal: 0, decision: 'supported', reviewerNote: 'checked p12', links: [{ evidenceKey: 's1', origin: 'answer_marker', relation: null }] }),
        makeItem({ id: 'i2', ordinal: 1, blockKey: 'b1-heading-x', blockKind: 'heading', decision: 'not_applicable', textSnapshot: '## Head' }),
        makeItem({ id: 'i3', ordinal: 2, blockKey: 'b2-paragraph-y', decision: 'follow_up', textSnapshot: 'Gamma' })
      ],
      exports: [
        {
          id: 'x1',
          reviewId: 'r1',
          format: 'html',
          schemaVersion: 1,
          fileName: 'earlier.html',
          fileSha256: 'ff'.repeat(32),
          options: null,
          createdAt: '2026-07-17T09:00:00.000Z'
        }
      ]
    })
    const model = buildEvidencePackModel(detail, packOptions(), META)
    expect(model.packId).toBe('pack-1')
    expect(model.schemaVersion).toBe(EVIDENCE_PACK_SCHEMA_VERSION)
    expect(model.format).toBe('html')
    expect(model.title).toBe('Evidence review')
    expect(model.status).toBe('draft')
    expect(model.question).toBe('What does the contract say?')
    expect(model.answer).toBe('Alpha [S1]\n\nBeta')
    expect(model.summary.reviewerLabel).toBe('A. Reviewer')
    expect(model.summary.generalNote).toBe('overall fine')
    expect(model.summary.lastExportedAt).toBe('2026-07-17T09:00:00.000Z')
    expect(model.summary.followUps).toBe(1)
    // Decision counts in the FIXED order, one entry per decision.
    expect(model.summary.decisionCounts.map((c) => c.decision)).toEqual([...PACK_DECISION_ORDER])
    expect(
      model.summary.decisionCounts.find((c) => c.decision === 'supported')?.count
    ).toBe(1)
    // Items in stored order; heading flagged; links resolve to 1-based register indexes.
    expect(model.items).toHaveLength(3)
    expect(model.items[1]!.heading).toBe(true)
    expect(model.items[0]!.links[0]).toMatchObject({
      sourceIndex: 1,
      label: 'contract.pdf',
      machineLabel: 'S1',
      origin: 'answer_marker'
    })
    expect(model.evidence[0]!.index).toBe(1)
    expect(model.evidence[0]!.documentSha256).toBe('ab'.repeat(32))
    expect(model.evidence[0]!.snippet).toBe('Either party may terminate…')
  })

  it('reuses the shared honesty mapping — unknown-PRESENT modes stay WEAK (whole-doc)', () => {
    // The pack's class per mode, as literals (the same classes the review pane shows).
    const cases: Array<[CoverageInfo | null, EvidencePaneMode]> = [
      [null, 'relevance'],
      [{ mode: 'relevance', chunksCovered: 1, chunksTotal: 2 }, 'relevance'],
      [{ mode: 'tree', chunksCovered: 5, chunksTotal: 5 }, 'whole_doc'],
      [{ mode: 'capped', chunksCovered: 3, chunksTotal: 9 }, 'whole_doc'],
      // #643: a capped whole read whose sections were supplied as labelled excerpts reads as relevance.
      [{ mode: 'capped', chunksCovered: 9, chunksTotal: 9, labelledExcerpts: true }, 'relevance'],
      [{ mode: 'extract', chunksCovered: 2, chunksTotal: 2 }, 'structured'],
      // A future/unknown mode a NEWER app version persisted (reachable: parseCoverage
      // accepts any string) — must stay WEAK.
      [{ mode: 'hologram-v9', chunksCovered: 1, chunksTotal: 1 } as unknown as CoverageInfo, 'whole_doc']
    ]
    for (const [coverage, expected] of cases) {
      const model = buildEvidencePackModel(makeDetail({ coverageSnapshot: coverage }), packOptions(), META)
      expect(model.honesty.paneMode, JSON.stringify(coverage)).toBe(expected)
    }
  })

  it.each<[string, CoverageInfo | null, { beginningOnly: boolean; unreadableSections: number }]>([
    ['a deep index read in part, counted whole', { mode: 'tree', treeStatus: 'ready', chunksCovered: 9, chunksTotal: 9, truncated: true }, { beginningOnly: true, unreadableSections: 0 }],
    ['a read cut to the first sections', { mode: 'capped', chunksCovered: 3, chunksTotal: 9, truncated: true, labelledExcerpts: true }, { beginningOnly: true, unreadableSections: 0 }],
    ['a deep index read whole', { mode: 'tree', treeStatus: 'ready', chunksCovered: 9, chunksTotal: 9, truncated: false }, { beginningOnly: false, unreadableSections: 0 }],
    ['a listing with unreadable sections', { mode: 'extract', chunksCovered: 40, chunksTotal: 40, unparsedChunks: 3 }, { beginningOnly: false, unreadableSections: 3 }],
    ['no coverage record', null, { beginningOnly: false, unreadableSections: 0 }]
  ])('takes from the stored coverage what the answer left out: %s (#1140)', (_what, coverageSnapshot, facts) => {
    const model = buildEvidencePackModel(makeDetail({ coverageSnapshot }), packOptions(), META)
    expect(model.honesty).toMatchObject(facts)
  })

  it('degrades absent metadata to null — never invented (spec §20.2/§25.5)', () => {
    const model = buildEvidencePackModel(
      makeDetail({
        questionSnapshot: '',
        coverageSnapshot: null,
        generationSnapshot: null,
        reviewerLabel: null,
        generalNote: null,
        completedAt: null,
        sources: [],
        items: [makeItem({ id: 'i1' })],
        exports: []
      }),
      packOptions(),
      META
    )
    expect(model.question).toBeNull()
    expect(model.generation).toBeNull()
    expect(model.honesty.answerModeRaw).toBeNull()
    expect(model.honesty.chunksCovered).toBeNull()
    expect(model.honesty.answerTruncated).toBeNull() // no record ≠ "not truncated"
    expect(model.summary.reviewerLabel).toBeNull()
    expect(model.summary.lastExportedAt).toBeNull()
    expect(model.evidence).toHaveLength(0)
  })

  it('ZIM wave (#294 review M11): honesty counts split — archiveSources vs unresolvedSources never double-count one source', () => {
    const archiveOnly = makeDetail({
      sources: [
        // identity 'unresolved' stated: the double-count guard only matters for an unresolved archive.
        archiveSource({
          key: 's1',
          machineLabel: 'S1',
          identity: 'unresolved',
          documentTitle: 'Treibhausgas',
          archiveTitle: 'Wikipedia (DE)',
          packId: 'pack-uuid-1',
          articlePath: 'A/Treibhausgas'
        })
      ]
    })
    const archiveModel = buildEvidencePackModel(archiveOnly, packOptions(), META)
    expect(archiveModel.honesty.archiveSources).toBe(1)
    expect(archiveModel.honesty.unresolvedSources).toBe(0)

    // A genuinely unresolved DOCUMENT source still counts as unresolved (unchanged behavior).
    const documentUnresolved = makeDetail({
      sources: [
        {
          key: 's1',
          machineLabel: 'S1',
          kind: 'direct_excerpt',
          identity: 'unresolved',
          documentId: null,
          documentTitle: 'ambiguous.pdf',
          documentSha256: null,
          mimeType: null,
          pageNumber: null,
          sectionLabel: null,
          snippet: null,
          sourceChunkId: null,
          availabilityAtCreation: null
        }
      ]
    })
    const documentModel = buildEvidencePackModel(documentUnresolved, packOptions(), META)
    expect(documentModel.honesty.unresolvedSources).toBe(1)
    expect(documentModel.honesty.archiveSources).toBe(0)
  })

  it('ZIM wave (#294 review M11): sourceKind defaults to "document" when the snapshot lacks it', () => {
    const model = buildEvidencePackModel(makeDetail(), packOptions(), META)
    expect(model.evidence[0]!.sourceKind).toBe('document')
    expect(model.evidence[0]!.archiveTitle).toBeNull()
    expect(model.evidence[0]!.packId).toBeNull()
    expect(model.evidence[0]!.articlePath).toBeNull()
  })

  it('counts unresolved vs missing sources DISTINCTLY (P0/P1 identity semantics)', () => {
    const detail = makeDetail({
      sources: [
        {
          key: 's1',
          machineLabel: 'S1',
          kind: 'direct_excerpt',
          identity: 'unresolved',
          documentId: null,
          documentTitle: 'ambiguous.pdf',
          documentSha256: null,
          mimeType: null,
          pageNumber: null,
          sectionLabel: null,
          snippet: null,
          sourceChunkId: null,
          availabilityAtCreation: null
        },
        {
          key: 's2',
          machineLabel: 'S2',
          kind: 'direct_excerpt',
          identity: 'resolved',
          documentId: 'gone',
          documentTitle: 'deleted.pdf',
          documentSha256: null,
          mimeType: null,
          pageNumber: null,
          sectionLabel: null,
          snippet: null,
          sourceChunkId: null,
          availabilityAtCreation: 'missing'
        }
      ]
    })
    const model = buildEvidencePackModel(detail, packOptions(), META)
    expect(model.honesty.unresolvedSources).toBe(1)
    expect(model.honesty.missingSources).toBe(1)
  })

  describe('option-flag matrix (spec §16.2 — privacy defaults honored)', () => {
    const detail = makeDetail({
      generalNote: 'general',
      items: [
        makeItem({ id: 'i1', ordinal: 0, decision: 'supported', reviewerNote: 'note-1' }),
        makeItem({ id: 'i2', ordinal: 1, decision: 'not_reviewed', reviewerNote: 'note-2', links: [{ evidenceKey: 's1', origin: 'reviewer', relation: 'contradicts' }] })
      ]
    })

    it('includeReviewerNotes: false nulls item notes AND the general note', () => {
      const model = buildEvidencePackModel(detail, packOptions({ includeReviewerNotes: false }), META)
      expect(model.items.every((i) => i.note === null)).toBe(true)
      expect(model.summary.generalNote).toBeNull()
    })

    it('includeSourceExcerpts: false nulls register snippets', () => {
      const model = buildEvidencePackModel(detail, packOptions({ includeSourceExcerpts: false }), META)
      expect(model.evidence.every((s) => s.snippet === null)).toBe(true)
    })

    it('includeDocumentHashes: false nulls register hashes', () => {
      const model = buildEvidencePackModel(detail, packOptions({ includeDocumentHashes: false }), META)
      expect(model.evidence.every((s) => s.documentSha256 === null)).toBe(true)
    })

    it('includeUnreviewedItems: false hides not_reviewed items but COUNTS them honestly and keeps their register relations', () => {
      const model = buildEvidencePackModel(detail, packOptions({ includeUnreviewedItems: false }), META)
      expect(model.items).toHaveLength(1)
      expect(model.items[0]!.decision).toBe('supported')
      expect(model.excludedItemCount).toBe(1)
      // The hidden item's reviewer relation still lands in the register — register facts
      // never depend on a display flag.
      expect(model.evidence[0]!.relations).toEqual(['contradicts'])
      // Summary counts stay over ALL items (the honest totals).
      expect(
        model.summary.decisionCounts.find((c) => c.decision === 'not_reviewed')?.count
      ).toBe(1)
    })

    it('defaults include everything except technical details', () => {
      const model = buildEvidencePackModel(detail, packOptions(), META)
      expect(model.options.includeTechnicalDetails).toBe(false)
      expect(model.items[0]!.note).toBe('note-1')
      expect(model.excludedItemCount).toBe(0)
    })
  })

  it('tolerates links whose key matches no source (label falls back, no index)', () => {
    const detail = makeDetail({
      items: [
        makeItem({ id: 'i1', links: [{ evidenceKey: 'ghost-key', origin: 'reviewer', relation: null }] })
      ]
    })
    const model = buildEvidencePackModel(detail, packOptions(), META)
    expect(model.items[0]!.links[0]).toMatchObject({ sourceIndex: null, label: 'ghost-key' })
  })
})
