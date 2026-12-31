import { describe, it, expect } from 'vitest'
import { buildEvidencePackModel } from '../../src/main/services/evidence-pack/pack-model'
import {
  escapeHtml,
  formatPackTimestamp,
  renderEvidencePackHtml
} from '../../src/main/services/evidence-pack/render-html'
import { t, tCount } from '../../src/shared/i18n'
import type {
  CoverageInfo,
  EndedEarly,
  EvidencePackLanguage,
  EvidencePackOptions,
  EvidenceReviewDetail,
  EvidenceSourceSnapshot
} from '../../src/shared/types'
import {
  archiveSource,
  makeDetail,
  makeFreshness,
  makeItem,
  PACK_META,
  packOptions
} from '../helpers/evidenceReview'

// EP-1 plan §8.2 — the pure HTML renderer: the new `escapeHtml` primitive, the spec §29.4
// injection suite (hostile markdown/HTML/script in answer, snippets, notes, titles →
// escaped in output), the §17.2 self-containment rules (zero scripts, zero remote refs,
// embedded styles), the D-1 print contract Phase 6 depends on (@page A4, break-inside,
// h1–h3 semantic hierarchy, system fonts, grayscale warnings), EN/DE localization frozen
// at generation, and byte determinism.

/** The pack metadata these rows render with (a fixed UUID-shaped id, 12:34 UTC, format 'html'). */
const META = PACK_META

function render(detail: EvidenceReviewDetail, over: Partial<EvidencePackOptions> = {}): string {
  return renderEvidencePackHtml(buildEvidencePackModel(detail, packOptions(over), META))
}

describe('escapeHtml (the widened xmlEscape primitive)', () => {
  it('escapes all five breakout characters', () => {
    expect(escapeHtml(`<script>alert("x&y'z")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&amp;y&#39;z&quot;)&lt;/script&gt;'
    )
    // …and ONLY those five: plain text, unicode included, passes untouched.
    expect(escapeHtml('Straße § 12 — geändert ✓')).toBe('Straße § 12 — geändert ✓')
  })
})

describe('formatPackTimestamp (deterministic, locale-independent)', () => {
  it('renders UTC YYYY-MM-DD HH:MM', () => {
    expect(formatPackTimestamp('2026-07-18T12:34:56.789Z')).toBe('2026-07-18 12:34 UTC')
    // Offset input normalizes to UTC — machine-independent.
    expect(formatPackTimestamp('2026-07-18T14:34:00.000+02:00')).toBe('2026-07-18 12:34 UTC')
  })

  it('passes unparseable input through verbatim (never invents a date)', () => {
    expect(formatPackTimestamp('not-a-date')).toBe('not-a-date')
    // Zoned, so the zone check passes and the NaN guard (render-html.ts:77) decides.
    expect(formatPackTimestamp('garbageZ')).toBe('garbageZ')
    expect(formatPackTimestamp('2026-13-45T99:99:00Z')).toBe('2026-13-45T99:99:00Z')
  })

  it('passes ZONE-LESS input through verbatim — host-local parsing would be TZ-dependent and stamping UTC would invent a zone (FIX-4)', () => {
    expect(formatPackTimestamp('2026-07-18T12:00:00')).toBe('2026-07-18T12:00:00')
    expect(formatPackTimestamp('2026-07-18T12:00:00.000')).toBe('2026-07-18T12:00:00.000')
    expect(formatPackTimestamp('2026-07-18')).toBe('2026-07-18')
    // Explicitly-zoned forms still format.
    expect(formatPackTimestamp('2026-07-18T12:00:00+00:00')).toBe('2026-07-18 12:00 UTC')
    expect(formatPackTimestamp('2026-07-18T12:00:00z')).toBe('2026-07-18 12:00 UTC')
  })
})

describe('injection suite (spec §29.4)', () => {
  const HOSTILE = `<script>fetch('http://evil.example')</script><img src=x onerror=alert(1)>"'&`

  it('escapes hostile content in answer, question, notes, titles, snippets, labels', () => {
    const detail = makeDetail({
      title: `${HOSTILE} title`,
      questionSnapshot: `${HOSTILE} question`,
      answerSnapshot: `${HOSTILE} answer [S1]`,
      generalNote: `${HOSTILE} note`,
      reviewerLabel: `${HOSTILE} label`,
      items: [
        makeItem({
          id: 'i1',
          textSnapshot: `${HOSTILE} item`,
          reviewerNote: `${HOSTILE} item-note`,
          decision: 'supported',
          links: [{ evidenceKey: `s1${HOSTILE}`, origin: 'answer_marker', relation: null }]
        })
      ],
      // FIX-6: a hostile RAW coverage mode (reachable — parseCoverage accepts any string)
      // flows into the technical section's answerModeRaw mono span.
      coverageSnapshot: {
        mode: HOSTILE,
        chunksCovered: 1,
        chunksTotal: 2
      } as unknown as import('../../src/shared/types').CoverageInfo,
      sources: [
        {
          // FIX-6: hostile strings through the technical-details surfaces too — key
          // (techSourceKeys), machineLabel, documentSha256 all render in mono spans.
          key: `s1${HOSTILE}`,
          machineLabel: `S1${HOSTILE}`,
          kind: 'direct_excerpt',
          identity: 'resolved',
          documentId: 'd1',
          documentTitle: `${HOSTILE} doc.pdf`,
          documentSha256: `${HOSTILE}${'ab'.repeat(16)}`,
          mimeType: `${HOSTILE}/pdf`,
          pageNumber: 3,
          sectionLabel: `${HOSTILE} §4`,
          snippet: `${HOSTILE} snippet`,
          sourceChunkId: null,
          availabilityAtCreation: 'available'
        },
        // A hostile ARCHIVE source: title, pack id and article path all render on the card.
        archiveSource({
          key: 's2',
          machineLabel: 'S2',
          documentTitle: `${HOSTILE} article`,
          archiveTitle: HOSTILE,
          packId: `${HOSTILE}-id`,
          articlePath: `Klimawandel – Übersicht/ß/${HOSTILE}`,
          sectionLabel: null,
          snippet: null
        })
      ],
      generationSnapshot: {
        generatedAt: '2026-07-18T09:00:00.000Z',
        modelId: `${HOSTILE}-model`,
        modelDisplayName: `${HOSTILE} Model`,
        skillId: null,
        skillDisplayName: `${HOSTILE} Skill`,
        appVersion: `${HOSTILE}-v1`,
        answerTruncated: false,
        answerMode: 'relevance'
      }
    })
    const html = render(detail, { includeTechnicalDetails: true })
    expect(html).not.toContain('<script')
    // No REAL tag can carry the handler — the escaped text may contain the substring.
    expect(html).not.toMatch(/<[a-z][^>]*onerror/i)
    expect(html).not.toContain('<img')
    // The payload IS present — escaped, not silently dropped.
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    // FIX-6: the structural remote-ref/self-containment sweep over the HOSTILE render
    // (not only the benign one): no real element, no attribute or CSS can reference out.
    expect(html).not.toMatch(/<(?:script|img|link|iframe|object|embed|form)\b/i)
    expect(html).not.toMatch(/<[a-z][^>]*\bon\w+\s*=/i)
    expect(html).not.toMatch(/(?:href|src)\s*=\s*["']?\s*(?:https?:|javascript:|data:)/i)
    expect(html).not.toMatch(/url\s*\(|@import|@font-face/i)
    expect(html.match(/<style>/g)).toHaveLength(1)
    // Every internal anchor stays index-derived even with a hostile source KEY.
    expect(html).not.toMatch(/href="(?!#)/)
    expect(html).toContain('id="src-1"')
    expect(html).toContain('href="#src-1"')
    // The archive locator is escaped, never dropped (non-ASCII intact).
    expect(html).toContain(`${escapeHtml(HOSTILE)}-id`)
    expect(html).toContain(`Klimawandel – Übersicht/ß/${escapeHtml(HOSTILE)}`)
    // The CSP meta survives the hostile render unchanged and unduplicated (#253).
    expect(html.match(/http-equiv="Content-Security-Policy"/g)).toHaveLength(1)
    expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`)
  })

  it('keeps hostile markdown inert (rendered as escaped plain text, never as markup)', () => {
    const detail = makeDetail({
      answerSnapshot: '[click](javascript:alert(1)) <iframe src="https://x"></iframe>'
    })
    const html = render(detail)
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('href="javascript:')
    expect(html).toContain('&lt;iframe')
  })
})

describe('self-containment (spec §17.2) + print contract (plan §4 D-1)', () => {
  const html = render(makeDetail())

  it('contains zero scripts and zero remote references', () => {
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/\bhttps?:\/\//i)
    expect(html).not.toMatch(/url\s*\(/i)
    expect(html).not.toMatch(/@import/i)
    expect(html).not.toMatch(/@font-face/i)
    expect(html).not.toMatch(/<link/i)
    expect(html).not.toMatch(/<img/i)
  })

  it('embeds exactly one stylesheet and declares utf-8', () => {
    expect(html.match(/<style>/g)).toHaveLength(1)
    expect(html).toContain('<meta charset="utf-8">')
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
  })

  // A pack opened in a browser outside the app gets the same self-containment the print
  // window enforces: the meta forbids every resource class except the embedded stylesheet,
  // so an escaping failure could never fetch or run anything (#253).
  it('carries a CSP meta that forbids every active resource, ahead of the stylesheet (#253)', () => {
    const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`
    expect(html).toContain(CSP)
    expect(html.match(/http-equiv="Content-Security-Policy"/g)).toHaveLength(1)
    expect(html.indexOf(CSP)).toBeLessThan(html.indexOf('<style>'))
    expect(html.indexOf(CSP)).toBeLessThan(html.indexOf('</head>'))
  })

  it('honors the D-1 print contract: @page A4, break-inside, system fonts', () => {
    expect(html).toContain('@page { size: A4;')
    expect(html).toContain('break-inside: avoid')
    expect(html).toContain('font-family: system-ui')
    expect(html).toContain('@media print')
  })

  it('keeps the h1–h3 hierarchy semantic (the Phase-6 bookmark tree)', () => {
    expect(html.match(/<h1>/g)).toHaveLength(1)
    // Eight section heads after the cover (§16.1 sections 2–9).
    expect(html.match(/<h2>/g)).toHaveLength(8)
    expect((html.match(/<h3>/g) ?? []).length).toBeGreaterThan(0)
    expect(html).not.toMatch(/<h[4-6]>/)
  })

  it('warning blocks are grayscale-readable (border + icon + text, never color-only)', () => {
    expect(html).toContain('class="warning"')
    expect(html).toContain('⚠')
  })
})

describe('localization frozen at generation (plan §8.2)', () => {
  it('renders the DE pack in German with [Q{n}] display markers, code spans literal', () => {
    const detail = makeDetail({
      answerSnapshot: 'Alpha [S1]\n\n`[S1] literal` und\n\n```\n[S1] fenced\n```'
    })
    const de = render(detail, { language: 'de' })
    expect(de).toContain('<html lang="de">')
    expect(de).toContain(t('de', 'packExport.section.qa'))
    expect(de).toContain(t('de', 'packExport.privacy'))
    // Prose marker localizes ([Q1]); code-span and fenced markers stay [S1].
    expect(de).toContain('Alpha [Q1]')
    expect(de).toContain('`[S1] literal`')
    expect(de).toContain('[S1] fenced')
    const en = render(detail)
    expect(en).toContain('<html lang="en">')
    expect(en).toContain('Alpha [S1]')
    expect(en).toContain(t('en', 'packExport.section.qa'))
  })
})

describe('option flags in the rendered pack (spec §16.2)', () => {
  const detail = makeDetail({
    generalNote: 'NOTE_GENERAL',
    items: [
      makeItem({ id: 'i1', ordinal: 0, decision: 'supported', reviewerNote: 'NOTE_ITEM' }),
      makeItem({ id: 'i2', ordinal: 1, decision: 'not_reviewed', textSnapshot: 'UNREVIEWED_TEXT' })
    ]
  })

  it('defaults: notes/excerpts/hashes/unreviewed present, technical absent', () => {
    const html = render(detail)
    expect(html).toContain('NOTE_GENERAL')
    expect(html).toContain('NOTE_ITEM')
    expect(html).toContain('UNREVIEWED_TEXT')
    expect(html).toContain('Either party may terminate…')
    expect(html).toContain('ab'.repeat(32))
    // The technical SECTION is absent (its label still appears in the option echo).
    expect(html).not.toContain(`<h3>${t('en', 'packExport.generation.technical')}</h3>`)
  })

  it('excluded notes/excerpts/hashes vanish with an honest notice; the option echo records the choice', () => {
    const html = render(detail, {
      includeReviewerNotes: false,
      includeSourceExcerpts: false,
      includeDocumentHashes: false,
      includeUnreviewedItems: false
    })
    expect(html).not.toContain('NOTE_GENERAL')
    expect(html).not.toContain('NOTE_ITEM')
    expect(html).not.toContain('UNREVIEWED_TEXT')
    expect(html).not.toContain('Either party may terminate…')
    expect(html).not.toContain('ab'.repeat(32))
    expect(html).toContain(t('en', 'packExport.excluded.notes'))
    expect(html).toContain(t('en', 'packExport.excluded.excerpts'))
    expect(html).toContain(t('en', 'packExport.sources.hashExcluded'))
    expect(html).toContain(
      t('en', 'packExport.items.unreviewedExcluded.one', { count: 1 })
    )
    // Integrity section echoes every flag honestly.
    expect(html).toContain(`${t('en', 'review.export.optNotes')}: ${t('en', 'packExport.integrity.optExcluded')}`)
    expect(html).toContain(`${t('en', 'review.export.optUnreviewed')}: ${t('en', 'packExport.integrity.optExcluded')}`)
  })

  it('technical details render only when opted in', () => {
    const html = render(detail, { includeTechnicalDetails: true })
    // The SECTION heading (the bare label is also the option echo's, so it cannot tell on its own).
    expect(html).toContain(`<h3>${t('en', 'packExport.generation.technical')}</h3>`)
    expect(html).toContain(t('en', 'packExport.generation.techMode'))
    expect(html).toContain('relevance')
  })

  it('item numbers come from the CARRIED ordinal — excluding unreviewed items leaves honest holes (FIX-7)', () => {
    const three = makeDetail({
      items: [
        makeItem({ id: 'i1', ordinal: 0, decision: 'supported', textSnapshot: 'First' }),
        makeItem({ id: 'i2', ordinal: 1, decision: 'not_reviewed', textSnapshot: 'Hidden' }),
        makeItem({ id: 'i3', ordinal: 2, decision: 'follow_up', textSnapshot: 'Third' })
      ]
    })
    const html = render(three, { includeUnreviewedItems: false })
    // Pack "Item 3" is STILL workspace item 3 — never renumbered over the hole.
    expect(html).toContain(t('en', 'packExport.item.number', { n: 1 }))
    expect(html).not.toContain(t('en', 'packExport.item.number', { n: 2 }))
    expect(html).toContain(t('en', 'packExport.item.number', { n: 3 }))
    expect(html).toContain(t('en', 'packExport.items.unreviewedExcluded.one', { count: 1 }))
  })
})

describe('ZIM wave (#294 review M11) — archive provenance survives the HTML renderer', () => {
  function archiveDetail(over: Partial<EvidenceSourceSnapshot> = {}): EvidenceReviewDetail {
    return makeDetail({
      sources: [
        archiveSource({
          key: 's1',
          machineLabel: 'S1',
          documentTitle: 'Klimawandel',
          sectionLabel: 'Übersicht',
          snippet: 'Auszug…',
          archiveTitle: 'Wikipedia (DE)',
          packId: 'pack-uuid-1',
          articlePath: 'A/Klimawandel',
          ...over
        })
      ]
    })
  }

  it('DE renders the archive strings localized', () => {
    const html = render(archiveDetail(), { language: 'de' })
    expect(html).toContain(t('de', 'packExport.evidence.archive'))
    expect(html).toContain(t('de', 'packExport.evidence.archiveIdentity'))
    expect(html).toContain(t('de', 'packExport.sources.typeArchive'))
    expect(html).toContain(t('de', 'packExport.sources.availabilityArchive'))
    // The §16.1.6 archive count, DE singular form.
    expect(html).toContain(t('de', 'review.summary.sourcesArchive.one', { count: 1 }))
  })

  it('a document-only detail renders no archive strings at all', () => {
    const html = render(makeDetail())
    expect(html).not.toContain(t('en', 'packExport.evidence.archive') + ':')
    expect(html).not.toContain(t('en', 'packExport.evidence.archiveIdentity'))
    expect(html).not.toContain(t('en', 'packExport.sources.typeArchive'))
    expect(html).not.toContain(t('en', 'packExport.sources.availabilityArchive'))
    // …and no archive count in either plural form (a `>= 0` guard would render "0 sources …").
    for (const count of [0, 1]) expect(html).not.toContain(tCount('en', 'review.summary.sourcesArchive', count))
  })

  it('#301 P6: with document hashes excluded an archive row keeps "Unavailable" in its SHA cell; only the document row says "Excluded by export options"', () => {
    const detail = makeDetail({
      sources: [makeDetail().sources[0]!, archiveSource({ key: 's2', machineLabel: 'S2', documentTitle: 'Klimawandel' })]
    })
    const html = renderEvidencePackHtml(
      buildEvidencePackModel(
        detail,
        packOptions({ includeDocumentHashes: false }),
        META,
        makeFreshness({
          sources: [
            { key: 's1', state: 'unchanged' },
            { key: 's2', state: 'unverifiable' }
          ]
        })
      )
    )
    expect(html).toContain(
      `<tr><td><a href="#src-2">Klimawandel</a></td><td>${t('en', 'packExport.sources.typeArchive')}</td><td>${t('en', 'review.summary.unavailable')}</td><td>${t('en', 'packExport.sources.availabilityArchive')}</td></tr>`
    )
    expect(html).toContain(
      `<tr><td><a href="#src-1">contract.pdf</a></td><td>application/pdf</td><td>${t('en', 'packExport.sources.hashExcluded')}</td><td>${t('en', 'packExport.sources.availabilityAvailable')}</td></tr>`
    )
  })
})

describe('honesty rendering', () => {
  it('absent generation metadata renders "Unavailable" — never invented', () => {
    const html = render(makeDetail({ generationSnapshot: null }))
    // Every generation cell, not just one of them: a single invented value would otherwise pass.
    const unavailable = t('en', 'review.summary.unavailable')
    for (const key of [
      'packExport.generation.model',
      'packExport.generation.modelId',
      'packExport.generation.generatedAt',
      'packExport.generation.appVersion'
    ] as const) {
      expect(html).toContain(`<dt>${t('en', key)}</dt><dd>${unavailable}</dd>`)
    }
  })

  it('no-truncation-record is stated as "no record", never as "complete"', () => {
    const html = render(makeDetail({ generationSnapshot: null }))
    expect(html).toContain(t('en', 'packExport.coverage.noTruncationRecord'))
    expect(html).not.toContain(t('en', 'review.summary.truncated'))
  })

  it.each<EndedEarly>(['model', 'user', 'lock'])(
    'an answer that ended early (%s) says so, naming the cause, instead of "no truncation recorded" (#600, #612)',
    (cause) => {
      const detail = makeDetail()
      detail.generationSnapshot!.answerEndedEarly = cause
      const html = render(detail)
      expect(html).toContain(t('en', `review.summary.stopped.${cause}`))
      expect(html).not.toContain(t('en', 'packExport.coverage.noTruncationRecord'))
    }
  )

  it('the truncation warning renders when honestly recorded', () => {
    const detail = makeDetail()
    detail.generationSnapshot!.answerTruncated = true
    const html = render(detail)
    expect(html).toContain(t('en', 'review.summary.truncated'))
  })

  it('an answer that was cut off and stopped names both, as the review summary does (#1140)', () => {
    const detail = makeDetail()
    detail.generationSnapshot!.answerTruncated = true
    detail.generationSnapshot!.answerEndedEarly = 'user'
    const html = render(detail)
    expect(html).toContain(t('en', 'review.summary.truncated'))
    expect(html).toContain(t('en', 'review.summary.stopped.user'))
    expect(html).not.toContain(t('en', 'packExport.coverage.noTruncationRecord'))
  })

  /** A source as the app stores it for an answer that was written from the sections of a whole document. */
  const provenance = (over: Partial<EvidenceSourceSnapshot> = {}): EvidenceSourceSnapshot => ({
    ...makeDetail().sources[0]!,
    machineLabel: null,
    kind: 'whole_document_provenance',
    ...over
  })

  // The app stores the counts of the whole document with an answer that was written from a part of it.
  it.each<[EvidencePackLanguage, string, CoverageInfo]>([
    ['en', 'from the deep index', { mode: 'tree', treeStatus: 'ready', chunksCovered: 9, chunksTotal: 9, treeLevels: 2, truncated: true }],
    ['de', 'from the deep index', { mode: 'tree', treeStatus: 'ready', chunksCovered: 9, chunksTotal: 9, treeLevels: 2, truncated: true }],
    ['en', 'from the deep index, which leaves out an empty section', { mode: 'tree', treeStatus: 'ready', chunksCovered: 8, chunksTotal: 9, treeLevels: 2, truncated: true }],
    ['en', 'read in parts', { mode: 'capped', chunksCovered: 9, chunksTotal: 9, truncated: true }]
  ])('%s: an answer that covers only the beginning says so and claims nothing about the whole document: %s (#1140)', (language, _what, coverageSnapshot) => {
    const { chunksCovered: covered, chunksTotal: total } = coverageSnapshot
    const html = render(makeDetail({ coverageSnapshot, sources: [provenance()] }), { language, includeTechnicalDetails: true })
    const warning = html.indexOf(`</span>${t(language, 'packExport.coverage.beginningOnly')}</div>`)
    const sections = html.indexOf(`<p>${t(language, 'packExport.coverage.modeBeginning')}</p>`)
    expect(warning).toBeGreaterThan(html.indexOf(t(language, 'packExport.section.coverage')))
    expect(sections).toBeGreaterThan(warning)
    expect(html).toContain(t(language, 'packExport.evidence.kindSection'))
    expect(html).not.toContain(t(language, 'packExport.coverage.modeWholeDoc'))
    expect(html).not.toContain(t(language, 'packExport.evidence.kindProvenance'))
    expect(html).not.toContain(t(language, 'packExport.coverage.inputStatement', { covered, total }))
    expect(html).not.toContain(`${covered} / ${total}`)
    // The counts are recorded, they are only not those of the answer: no "no record", no "Unavailable".
    expect(html).not.toContain(t(language, 'packExport.coverage.inputUnknown'))
    expect(html).not.toContain(t(language, 'packExport.generation.techCoverage'))
  })

  // One of two documents may have been read in full, so "the beginning of the document" would be untrue for a comparison.
  it.each<[string, Partial<EvidenceSourceSnapshot>[], 'one' | 'several']>([
    ['two sections of one document', [{ documentId: 'd1' }, { documentId: 'd1' }], 'one'],
    ['two versions with the same title, one deleted since', [{ documentId: 'd1' }, { documentId: 'd2', availabilityAtCreation: 'missing' }], 'several'],
    ['an old answer without document ids, one title', [{ documentId: null, identity: 'unresolved' }, { documentId: null, identity: 'unresolved' }], 'one'],
    ['an old answer without document ids, two titles', [{ documentId: null, identity: 'unresolved' }, { documentId: null, identity: 'unresolved', documentTitle: 'annex.pdf' }], 'several']
  ])('the warning speaks of the document, or of the documents when the register names more than one: %s (#1140)', (_what, sources, documents) => {
    const html = render(
      makeDetail({
        coverageSnapshot: { mode: 'capped', chunksCovered: 3, chunksTotal: 9, truncated: true },
        sources: sources.map((over, i) => provenance({ key: `s${i + 1}`, ...over }))
      })
    )
    const one = t('en', 'packExport.coverage.beginningOnly')
    const several = t('en', 'packExport.coverage.beginningOnlySeveral')
    expect(html).toContain(documents === 'one' ? one : several)
    expect(html).not.toContain(documents === 'one' ? several : one)
  })

  // Both documents fitted in part and were shown to the model as excerpts: what the pack says about those stays true.
  it('an answer written from the excerpts that fit gets the warning and keeps what the pack says about excerpts (#1140)', () => {
    const coverageSnapshot: CoverageInfo = { mode: 'capped', chunksCovered: 3, chunksTotal: 9, truncated: true, labelledExcerpts: true }
    const html = render(makeDetail({ coverageSnapshot }))
    expect(html).toContain(t('en', 'packExport.coverage.beginningOnly'))
    expect(html).toContain(t('en', 'packExport.coverage.modeRelevance'))
    expect(html).toContain(t('en', 'packExport.evidence.kindDirect'))
    expect(html).not.toContain(t('en', 'packExport.coverage.modeBeginning'))
    expect(html).not.toContain(t('en', 'packExport.evidence.kindSection'))
  })

  it.each<[string, CoverageInfo]>([
    ['the excerpts that fit', { mode: 'capped', chunksCovered: 3, chunksTotal: 9, truncated: true, labelledExcerpts: true }],
    ['the whole document', { mode: 'tree', treeStatus: 'ready', chunksCovered: 9, chunksTotal: 9, treeLevels: 2, truncated: false }]
  ])('states the section counts that are those of the answer: %s (#1140)', (_what, coverageSnapshot) => {
    const { chunksCovered: covered, chunksTotal: total } = coverageSnapshot
    const html = render(makeDetail({ coverageSnapshot }), { includeTechnicalDetails: true })
    expect(html).toContain(t('en', 'packExport.coverage.inputStatement', { covered, total }))
    expect(html).toContain(`<dt>${t('en', 'packExport.generation.techCoverage')}</dt><dd>${covered} / ${total}</dd>`)
  })

  it('always states that file paths are never included', () => {
    expect(render(makeDetail())).toContain(t('en', 'packExport.sources.pathNote'))
  })

  // #839 P1a: a selection is a slice the reviewer carved out of a block; without its tag it reads as a whole answer block.
  it('a reviewer selection is tagged as one; a block item is not', () => {
    const html = render(
      makeDetail({
        items: [
          makeItem({ id: 'i1', ordinal: 0 }),
          makeItem({ id: 'i2', ordinal: 1, kind: 'selection', startOffset: 0, endOffset: 5, textSnapshot: 'Alpha' })
        ]
      })
    )
    const tag = ` · ${t('en', 'packExport.item.selection')}</p>`
    expect(html.split(tag)).toHaveLength(2) // exactly one tagged item…
    expect(html).toContain(`${t('en', 'packExport.item.number', { n: 2 })}${tag}`) // …and it is the selection
  })

  // #839 P1b: an extract answer read structured records; captioning it as a whole-document read would overstate it.
  it('an extract answer captions its coverage and its sources as structured, never as a whole-document read', () => {
    const detail = makeDetail({ coverageSnapshot: { mode: 'extract', chunksCovered: 4, chunksTotal: 4 } })
    detail.sources[0]!.kind = 'structured_record'
    const html = render(detail)
    expect(html).toContain(t('en', 'packExport.coverage.modeStructured'))
    expect(html).not.toContain(t('en', 'packExport.coverage.modeWholeDoc'))
    expect(html).toContain(t('en', 'packExport.evidence.kindStructured'))
  })

  // #839 P1c: no question turn and no coverage counts are stated as unknown, never as an empty question or "0 of 0".
  it('no recorded question and no coverage counts are stated as "no record"', () => {
    const html = render(makeDetail({ questionSnapshot: '', coverageSnapshot: null })) // a legacy answer: no coverage record
    expect(html).toContain(t('en', 'packExport.qa.noQuestion'))
    expect(html).toContain(t('en', 'packExport.coverage.inputUnknown'))
  })

  // #839 P1d: open follow-ups are a warning on the summary, not only a decision inside the items.
  it('an item marked for follow-up raises the outstanding follow-ups warning', () => {
    const html = render(makeDetail({ items: [makeItem({ id: 'i1', ordinal: 0, decision: 'follow_up' })] }))
    expect(html).toContain(t('en', 'packExport.summary.followUps', { count: 1 }))
    expect(render(makeDetail())).not.toContain(t('en', 'packExport.summary.followUps', { count: 0 }))
  })

  it('a reviewer-made link reads "Reviewer linked" with its relation, never "Cited by the answer", and the register lists the relation (§4)', () => {
    const html = render(
      makeDetail({
        items: [
          makeItem({
            id: 'i1',
            ordinal: 0,
            decision: 'supported',
            links: [{ evidenceKey: 's1', origin: 'reviewer', relation: 'contradicts' }]
          })
        ]
      })
    )
    expect(html).toContain(
      `<li><a href="#src-1">[S1] contract.pdf</a> · ${t('en', 'review.link.reviewer')} · ${t('en', 'review.relation.contradicts')}</li>`
    )
    expect(html).toContain(`<p>${t('en', 'packExport.evidence.relations')}: ${t('en', 'review.relation.contradicts')}</p>`)
    expect(html).not.toContain(t('en', 'review.link.cited'))
  })
})

describe('P4 freshness in the pack (spec §16.1.7/§28.6 — INJECTED verdict, model stays pure)', () => {
  const outdatedFreshness = {
    reviewId: 'r1',
    outdated: true,
    answerState: 'unchanged' as const,
    coverageState: 'unchanged' as const,
    sources: [{ key: 's1', state: 'changed' as const }],
    acknowledgedAt: '2026-07-18T11:00:00.000Z'
  }

  it('WITHOUT a verdict: the P3 shape — not-re-verified note, creation-availability column, null currentState', () => {
    // One resolved-available, one unresolved and one resolved-but-missing-at-creation source: the three
    // at-creation cells of the register.
    const detail = makeDetail({
      sources: [
        makeDetail().sources[0]!,
        {
          key: 's2',
          machineLabel: null,
          kind: 'whole_document_provenance',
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
          key: 's3',
          machineLabel: null,
          kind: 'whole_document_provenance',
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
    expect(model.freshness).toBeNull()
    expect(model.evidence.map((s) => s.currentState)).toEqual([null, null, null])
    const html = renderEvidencePackHtml(model)
    expect(html).toContain(t('en', 'packExport.coverage.freshnessNote'))
    expect(html).not.toContain(t('en', 'packExport.coverage.freshnessChecked'))
    expect(html).toContain(t('en', 'packExport.sources.colAvailability'))
    expect(html).not.toContain(t('en', 'packExport.sources.colAvailabilityExport'))
    expect(html).toContain(`<td>${t('en', 'packExport.sources.availabilityAvailable')}</td></tr>`)
    expect(html).toContain(`<td>${t('en', 'packExport.sources.availabilityUnknown')}</td></tr>`)
    expect(html).toContain(`<td>${t('en', 'packExport.sources.availabilityMissing')}</td></tr>`)
  })

  it('WITH a verdict: at-export column + per-card state + conditionalized note', () => {
    const model = buildEvidencePackModel(makeDetail(), packOptions(), META, {
      reviewId: 'r1',
      outdated: false,
      answerState: 'unchanged',
      coverageState: 'unchanged',
      sources: [{ key: 's1', state: 'unchanged' }],
      acknowledgedAt: null
    })
    expect(model.freshness).toMatchObject({ outdated: false, sourcesChanged: 0 })
    expect(model.evidence[0]!.currentState).toBe('unchanged')
    const html = renderEvidencePackHtml(model)
    expect(html).toContain(t('en', 'packExport.coverage.freshnessChecked'))
    expect(html).not.toContain(t('en', 'packExport.coverage.freshnessNote'))
    expect(html).toContain(t('en', 'packExport.sources.colAvailabilityExport'))
    // Not outdated → no cover warning, no acknowledge line.
    expect(html).not.toContain(t('en', 'packExport.coverage.outdated'))
  })

  it('outdated + acknowledged: cover warning, mismatch record, acknowledge stamp, changed cell (spec §28.6)', () => {
    const model = buildEvidencePackModel(makeDetail(), packOptions(), META, outdatedFreshness)
    expect(model.outdated).toBe(true) // the verdict overrides the detail's constant-false
    const html = renderEvidencePackHtml(model)
    expect(html).toContain(t('en', 'packExport.coverage.outdated'))
    expect(html).toContain(t('en', 'packExport.coverage.sourcesChangedNow.one', { count: 1 }))
    expect(html).toContain(t('en', 'packExport.evidence.changedSince'))
    expect(html).toContain(t('en', 'packExport.sources.availabilityChanged'))
    expect(html).toContain(
      t('en', 'packExport.coverage.acknowledged', { date: '2026-07-18 11:00 UTC' })
    )
  })

  it('sourcesMissingNow counts NEW deletions only — creation-missing keeps its own warning', () => {
    const detail = makeDetail({
      sources: [
        { ...makeDetail().sources[0]!, key: 's1' },
        {
          ...makeDetail().sources[0]!,
          key: 's2',
          documentId: 'gone-at-creation',
          availabilityAtCreation: 'missing'
        }
      ]
    })
    const model = buildEvidencePackModel(detail, packOptions(), META, {
      reviewId: 'r1',
      outdated: false,
      answerState: 'unchanged',
      coverageState: 'unchanged',
      sources: [
        { key: 's1', state: 'missing' }, // NEW deletion
        { key: 's2', state: 'missing' } // was already missing at creation
      ],
      acknowledgedAt: null
    })
    expect(model.freshness).toMatchObject({ sourcesMissingNow: 1, outdated: false })
    const html = renderEvidencePackHtml(model)
    expect(html).toContain(t('en', 'packExport.coverage.sourcesMissingNow.one', { count: 1 }))
    // Per-card: the NEW deletion carries §15.4 copy; the creation-missing card keeps ONLY
    // its original warning (no duplicate).
    expect(html.match(new RegExp(escapeForRegex(t('en', 'packExport.evidence.missingNow')), 'g'))).toHaveLength(1)
    expect(html).toContain(t('en', 'packExport.evidence.missingAtCreation'))
    // A deleted source never makes the pack outdated (spec §28.7) — no cover warning.
    expect(html).not.toContain(t('en', 'packExport.coverage.outdated'))
  })

  // #839 P1e (spec §28.6): the pack records every mismatch, the answer's and the coverage's too, not only sources.
  it.each([
    ['answer', { answerState: 'changed' as const }, 'packExport.coverage.answerChangedNow', 'packExport.coverage.coverageChangedNow'],
    ['coverage', { coverageState: 'changed' as const }, 'packExport.coverage.coverageChangedNow', 'packExport.coverage.answerChangedNow']
  ] as const)('a changed %s since creation is recorded as a warning', (_what, verdict, shown, notShown) => {
    const html = renderEvidencePackHtml(
      buildEvidencePackModel(makeDetail(), packOptions(), META, makeFreshness({ outdated: true, ...verdict }))
    )
    expect(html).toContain(t('en', shown))
    expect(html).not.toContain(t('en', notShown))
  })

  it('a source key absent from the verdict degrades to unverifiable, never to a claim', () => {
    const model = buildEvidencePackModel(makeDetail(), packOptions(), META, {
      reviewId: 'r1',
      outdated: false,
      answerState: 'unchanged',
      coverageState: 'unchanged',
      sources: [], // verdict lists nothing for s1
      acknowledgedAt: null
    })
    expect(model.evidence[0]!.currentState).toBe('unverifiable')
    expect(renderEvidencePackHtml(model)).toContain(
      t('en', 'packExport.sources.availabilityUnknown')
    )
  })
})

function escapeForRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

describe('determinism (plan §8 boundary)', () => {
  it('only packId + generatedAt vary between two exports of the same review', () => {
    const detail = makeDetail()
    const a = renderEvidencePackHtml(buildEvidencePackModel(detail, packOptions(), META))
    const b = renderEvidencePackHtml(
      buildEvidencePackModel(detail, packOptions(), {
        packId: '00000000-0000-4000-8000-000000000002',
        generatedAt: '2026-07-19T00:01:00.000Z',
        format: 'html'
      })
    )
    const normalize = (s: string): string =>
      s
        .replaceAll('00000000-0000-4000-8000-000000000001', 'PACK_ID')
        .replaceAll('00000000-0000-4000-8000-000000000002', 'PACK_ID')
        .replace(/\b\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\b/g, 'TS')
    expect(normalize(a)).toBe(normalize(b))
    // …and the same inputs render byte-identically (determinism, no hidden clock or randomness).
    expect(a).toBe(renderEvidencePackHtml(buildEvidencePackModel(detail, packOptions(), META)))
  })
})

describe('P6 format line (FIX-1 — the ONE model-format-dependent line)', () => {
  const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1

  it('format "pdf" states the printed-rendition wording on cover AND integrity; "html" keeps the P3 line — and NOTHING else differs', () => {
    const detail = makeDetail()
    const pdfLine = t('en', 'packExport.meta.formatValuePdf', { version: 1 })
    const htmlLine = t('en', 'packExport.meta.formatValue', { version: 1 })
    const asPdf = renderEvidencePackHtml(
      buildEvidencePackModel(detail, packOptions(), { ...META, format: 'pdf' })
    )
    const asHtml = renderEvidencePackHtml(buildEvidencePackModel(detail, packOptions(), META))
    // A .pdf artifact never self-describes as "Self-contained HTML" (cover + integrity —
    // the section a verifier reads next to the hash note).
    expect(count(asPdf, pdfLine)).toBe(2)
    expect(asPdf).not.toContain(htmlLine)
    expect(count(asHtml, htmlLine)).toBe(2)
    expect(asHtml).not.toContain(pdfLine)
    // The strong pin: swapping that one line converts one output into the other byte-for-
    // byte — the format branches exactly one line, so the HTML goldens stay green.
    expect(asHtml.replaceAll(htmlLine, pdfLine)).toBe(asPdf)
  })
})
