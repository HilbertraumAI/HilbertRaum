import type { Db } from '../db'
import type { MessageKey, MessageParams } from '../../../shared/i18n'
import type { CoverageInfo, ExtractionListing, ExtractRecordType } from '../../../shared/types'

// Render a precomputed "list every X" aggregation into the deterministic chat answer
// (whole-document-analysis plan §4.2 step 2/3, Phase 3). ZERO model calls — the text is built
// from `aggregateExtractions` output. Honesty (H7): the answer leads with the coverage line
// ("across N sections scanned (k unparsed)"), labels itself exhaustive-over-sections — NOT
// complete, and gates the "whole document" wording (`readsWholeDocument`, RAG-1/#1152): a legacy truncated doc, a
// scan that did not reach every section, OR several documents say "sections scanned", never "whole document".
// `listingCoverage` is what the answer stores for its label, by the same rule.
// Per-item provenance is the source sections each item came from. The values are CONTENT and live
// only in the persisted message (never logged/audited).

const KIND_KEY: Record<ExtractRecordType, MessageKey> = {
  generic: 'analysis.kind.generic',
  date: 'analysis.kind.date',
  amount: 'analysis.kind.amount',
  party: 'analysis.kind.party',
  obligation: 'analysis.kind.obligation'
}

interface ChunkRef {
  page_number: number | null
  section_label: string | null
  chunk_index: number
}

/** A readable per-item provenance label from its source section ids (page / section / index). */
function sectionRefs(
  db: Db,
  chunkIds: string[],
  tr: (key: MessageKey, params?: MessageParams) => string
): string {
  if (chunkIds.length === 0) return ''
  const rows = db
    .prepare(
      `SELECT page_number, section_label, chunk_index FROM chunks
       WHERE id IN (${chunkIds.map(() => '?').join(', ')})`
    )
    .all(...chunkIds) as unknown as ChunkRef[]
  const labels: string[] = []
  const seen = new Set<string>()
  const ordered = rows.sort((a, b) => a.chunk_index - b.chunk_index)
  for (const r of ordered) {
    const label =
      r.page_number != null
        ? tr('analysis.listing.refPage', { n: r.page_number })
        : r.section_label && r.section_label.trim().length > 0
          ? r.section_label.trim()
          : tr('analysis.listing.refSection', { n: r.chunk_index + 1 })
    if (!seen.has(label)) {
      seen.add(label)
      labels.push(label)
    }
    if (labels.length >= 4) break
  }
  const more = chunkIds.length > labels.length ? '…' : ''
  return labels.length > 0 ? ` (${labels.join(', ')}${more})` : ''
}

/** Rendering options (additive). */
export interface ListingAnswerOptions {
  /**
   * Issue #54: the question matched the #37 AGGREGATION lexicon (categorize / group by /
   * sum per …), not just a plain list/count trigger. This engine can only list values with
   * counts — it cannot categorize or sum — so a non-empty answer LEADS with an honest
   * shape hint (+ the bank-statement-skill pointer for `amount`) instead of presenting the
   * frequency list as if it were the requested categories/sums.
   */
  aggregationAsk?: boolean
}

/**
 * May this listing say that it read the whole document? RAG-1 (backend audit 2026-06-27) asked for the chunking
 * invariant (`fullyChunked`) AND actual scan coverage (every in-scope section carries a `__scan__` marker): with
 * extraction run on only some documents of a scope, or cancelled part-way, the first alone would over-claim (H7).
 * #1152 added the rest: one document, because the sentence names one, and at least one section that could be read.
 */
function readsWholeDocument(listing: ExtractionListing): boolean {
  return (
    listing.documents === 1 &&
    listing.fullyChunked &&
    listing.scannedChunks >= listing.totalChunks &&
    listing.unparsedChunks < listing.scannedChunks
  )
}

/** What the answer stores about how much was read (#1152). The coverage label under it reads this and nothing else, so
 *  the label and the first line go by one rule. */
export function listingCoverage(listing: ExtractionListing): CoverageInfo {
  return {
    mode: 'extract',
    chunksCovered: listing.scannedChunks,
    chunksTotal: listing.totalChunks,
    unparsedChunks: listing.unparsedChunks,
    fullyChunked: readsWholeDocument(listing)
  }
}

/** Build the full deterministic listing answer (Markdown). Scope is already applied by
 *  `aggregateExtractions`, so this only formats the result + resolves provenance labels. */
export function buildListingAnswer(
  db: Db,
  listing: ExtractionListing,
  tr: (key: MessageKey, params?: MessageParams) => string,
  opts: ListingAnswerOptions = {}
): string {
  const kind = tr(KIND_KEY[listing.recordType])
  const unparsed =
    listing.unparsedChunks > 0 ? tr('analysis.listing.unparsedSuffix', { k: listing.unparsedChunks }) : ''
  const headParams: MessageParams = {
    kind,
    count: listing.items.length,
    scanned: listing.scannedChunks,
    unparsed
  }

  if (listing.items.length === 0) {
    let answer = tr('analysis.listing.empty', headParams)
    // #50: an empty listing where at least half the scanned sections were unreadable is far
    // more likely a failed extract pass than a document with genuinely nothing to list. Say
    // so ACTIVELY (the wholeDocHint precedent) and point at the fixes: re-running the deep
    // index retries unreadable sections; for amounts the bank-statement skill reads exactly.
    if (listing.unparsedChunks > 0 && listing.unparsedChunks * 2 >= listing.scannedChunks) {
      answer += `\n\n${tr('analysis.listing.unparsedHint')}`
      if (listing.recordType === 'amount') {
        answer += ` ${tr('analysis.listing.unparsedHintAmountSkill')}`
      }
    }
    return answer
  }

  const headKey: MessageKey = readsWholeDocument(listing)
    ? 'analysis.listing.coverageWhole'
    : 'analysis.listing.coverageSections'
  const lines: string[] = []
  // #54: an aggregation-shaped ask (categorize / group by / sum per …) served by this engine
  // gets an answer of the WRONG SHAPE — say so FIRST, before the list, and point at the engine
  // that can actually do it (the bank-statement skill's category totals) for `amount`. The
  // empty branch above deliberately keeps its own #50 hint pair instead (no double pointer).
  if (opts.aggregationAsk) {
    let hint = tr('analysis.listing.aggregationHint')
    if (listing.recordType === 'amount') {
      hint += ` ${tr('analysis.listing.aggregationHintAmountSkill')}`
    }
    lines.push(hint, '')
  }
  lines.push(tr(headKey, headParams), '')
  for (const item of listing.items) {
    const refs = sectionRefs(db, item.sourceChunkIds, tr)
    lines.push(tr('analysis.listing.item', { value: item.value, count: item.count }) + refs)
  }
  lines.push('', tr('analysis.listing.caveat'))
  return lines.join('\n')
}
