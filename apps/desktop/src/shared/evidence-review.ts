import type {
  Citation,
  CoverageInfo,
  EvidencePackLanguage,
  EvidencePackOptions,
  EvidenceReadyGate,
  EvidenceReviewItem,
  EvidenceSourceSnapshot,
  Message
} from './types'
import type { MessageKey, UiLanguageInfo } from './i18n'

// Evidence Pack / Review Mode — the entry-point eligibility rule (spec §9.1), as ONE pure
// shared predicate so the renderer action row, the sources-disclosure footer (Phase 2) and
// any main-side guard can never disagree about which answers offer a review. Phase 3 adds
// the shared honesty-mode mapping and the pack-export option defaults (plan §8). The D-7 ready
// gate lives here too, one implementation for main and the renderer (#839).

/**
 * Whether an answer can offer "Review evidence" (spec §9.1): it must be an ASSISTANT
 * message with something to review — it carries citations or coverage metadata. #976
 * (follow-ups wave 6, owner call G-7) dropped the spec's third leg, "or lives in a documents
 * conversation": a small-talk reply, the fixed no-context reply, a routing answer and a
 * refusal sit in a documents conversation too, and a review of them has no sources to check.
 * The deterministic list answer is the same: it carries coverage since #1152, for its label only.
 * An answer that already HAS a review keeps its entry whatever it carries (the renderer's
 * `reviewSummary != null`, not this predicate), so no existing review is orphaned.
 *
 * The spec's third condition — "persisted and no longer streaming" — is the CALLER's
 * state: a still-streaming reply has no persisted row yet, so the renderer must gate on
 * its own streaming flag before consulting this predicate (Phase 2 wires that).
 */
export function isReviewEligible(message: Pick<Message, 'role' | 'citations' | 'coverage'>): boolean {
  if (message.role !== 'assistant') return false
  if (message.citations && message.citations.length > 0) return true
  return message.coverage != null && !isListingCoverage(message.coverage)
}

/**
 * Is this the coverage of a deterministic list answer ("list all invoices", #1152)? It is the one answer that counts
 * the sections its extract pass could not read, so the stored count tells it from a skill's answer, which has mode
 * `extract` too. A list answer stored before #1152 has no coverage at all.
 */
export function isListingCoverage(coverage: CoverageInfo | null | undefined): coverage is CoverageInfo {
  return coverage?.mode === 'extract' && typeof coverage.unparsedChunks === 'number'
}

/**
 * #643: did this answer's ONE grounded turn show the model every cited section under its `[Sn]`
 * label (a whole document read in order, or the compare whole read)? Then its citations are
 * labelled excerpts, like a relevance answer's, not whole-document provenance. Honoured for
 * `capped` only — no other mode can mint labels. The one reading of `coverage.labelledExcerpts`
 * shared by the chat Sources disclosure, the evidence snapshot and the review caption.
 */
export function hasLabelledExcerpts(
  coverage: Pick<CoverageInfo, 'mode' | 'labelledExcerpts'> | null | undefined
): boolean {
  return coverage?.mode === 'capped' && coverage.labelledExcerpts === true
}

/**
 * The D-7 ready gate over a review's items: required = block items that are not headings
 * (`blockKind === 'heading'` exempt; null/unknown counts as REQUIRED — an unclassified block
 * never silently skips review); selections never gate. Decided = any decision other than
 * 'not_reviewed' ('not_applicable' COUNTS as decided — headings arrive defaulted to it, spec
 * §12.2). `eligible` = every required item decided (vacuously true for an item-less review —
 * there is nothing to review).
 *
 * Main derives the AUTHORITATIVE gate from persisted rows (every detail read, and
 * `markEvidenceReviewReady`); the renderer's review store runs the same function over its
 * optimistic items for live progress while edits are still unsaved. One function, so the two
 * cannot drift (it was two byte-identical copies under an equivalence matrix until #839).
 */
export function deriveReadyGate(
  items: ReadonlyArray<Pick<EvidenceReviewItem, 'kind' | 'blockKind' | 'decision'>>
): EvidenceReadyGate {
  let requiredTotal = 0
  let decidedTotal = 0
  for (const item of items) {
    if (item.kind !== 'block' || item.blockKind === 'heading') continue
    requiredTotal += 1
    if (item.decision !== 'not_reviewed') decidedTotal += 1
  }
  return { eligible: decidedTotal === requiredTotal, requiredTotal, decidedTotal }
}

/** The honesty-caption classes an answer's evidence presents as (spec §11.4/§24.3). */
export type EvidencePaneMode = 'relevance' | 'whole_doc' | 'beginning' | 'structured'

/**
 * Whether the answer's stored coverage says that the end did not reach it: one document read only up to a point, one of
 * two compared documents cut, or a shortened list of changes. An answer stored before the app recorded this has no flag
 * and reads as covering everything; nothing in its record tells it apart.
 */
export function coversOnlyBeginning(coverage: Pick<CoverageInfo, 'truncated'> | null | undefined): boolean {
  return coverage?.truncated === true
}

/**
 * Whether the sources name more than one document (a comparison), so that "the document" would be wrong. By id: two
 * versions of a document often share their title. An old source without an id counts by its title.
 */
export function namesSeveralDocuments(
  sources: ReadonlyArray<Pick<EvidenceSourceSnapshot, 'documentId' | 'documentTitle'>>
): boolean {
  return new Set(sources.map((source) => source.documentId ?? source.documentTitle)).size > 1
}

/** `namesSeveralDocuments` for the sources of an answer in the chat, which the review copies into its own. */
export function citesSeveralDocuments(citations: ReadonlyArray<Pick<Citation, 'documentId' | 'sourceTitle'>>): boolean {
  return namesSeveralDocuments(citations.map((c) => ({ documentId: c.documentId, documentTitle: c.sourceTitle })))
}

/** What one source is called: its stored kind, or a plain section of the document (`evidenceSourceClaim`). */
export type EvidenceSourceClaim = EvidenceSourceSnapshot['kind'] | 'document_section'

/**
 * What the review and the pack call one source (#1140/#1154). Its kind is stored when the review is made, and the list
 * of an answer that covers only the beginning can hold every section of the document: none of them is "whole-document
 * provenance" then.
 */
export function evidenceSourceClaim(
  kind: EvidenceSourceSnapshot['kind'],
  coverage: Pick<CoverageInfo, 'truncated'> | null | undefined
): EvidenceSourceClaim {
  return kind === 'whole_document_provenance' && coversOnlyBeginning(coverage) ? 'document_section' : kind
}

/**
 * Map a snapshotted coverage mode to its honesty class — THE one mapping shared by the
 * review workspace's evidence pane (Phase 2) and the pack's coverage/limitations section
 * (Phase 3), mirroring the Phase-1 snapshot builder (`sourceKindForMode`): relevance/ABSENT
 * → relevance (those citations are labeled excerpts, the renderer `isProvenance`
 * precedent); extract → structured; tree/capped and any UNKNOWN-but-present mode →
 * whole-document — always degrading toward the WEAKER claim (an unknown mode must never
 * present provenance as citations). Moved here from renderer/review/EvidencePane.tsx in
 * Phase 3 so main-side pack building reuses it instead of re-deriving the kind map.
 * #643: a `capped` answer stamped `labelledExcerpts` (one grounded turn over the whole
 * document, its sections shown as `[Sn]` excerpts) reads as relevance too — its sources ARE
 * the excerpts supplied to the model, and the snapshot made them direct excerpts.
 * #1140/#1154: a whole-document answer that covers only the beginning is `beginning`. The pack, the review screen and
 * the chat's source list all choose their sentence by this one answer.
 */
export function evidencePaneMode(
  coverage: Pick<CoverageInfo, 'mode' | 'truncated' | 'labelledExcerpts'> | null | undefined
): EvidencePaneMode {
  const mode = coverage?.mode
  if (mode == null || mode === 'relevance') return 'relevance'
  if (hasLabelledExcerpts(coverage)) return 'relevance'
  if (mode === 'extract') return 'structured'
  return coversOnlyBeginning(coverage) ? 'beginning' : 'whole_doc'
}

/**
 * Pack-export option defaults (spec §16.2, plan §8.1) — shared so the renderer's export
 * panel and main's `resolveEvidencePackOptions` can never disagree. §16.1-mandated content
 * (notes, excerpts, hashes, unreviewed items) defaults ON; the extra technical subsection
 * defaults OFF. Privacy-sensitive data has no flag at all: the snapshot carries no file
 * paths, so paths are structurally absent from every pack.
 */
export const EVIDENCE_PACK_OPTION_DEFAULTS: Omit<EvidencePackOptions, 'language'> = {
  includeReviewerNotes: true,
  includeSourceExcerpts: true,
  includeDocumentHashes: true,
  includeUnreviewedItems: true,
  includeTechnicalDetails: false
}

/**
 * The export dialog's line per pack language (i18n record D-L11): one full sentence per
 * language, never a sentence with the language name interpolated, because a language name
 * inside a sentence needs case and lower-casing in Russian, French, Spanish and Italian.
 * Its keys are also the set of pack languages: adding one is a compile error here until
 * its sentence exists.
 */
const PACK_LANGUAGE_LINE = {
  en: 'review.export.packLanguage.en',
  de: 'review.export.packLanguage.de'
} as const satisfies Record<EvidencePackLanguage, MessageKey>

/** Whether `value` is a language evidence packs can be written in (the export boundary's
 *  guard: anything else exports in English). */
export function isPackLanguage(value: unknown): value is EvidencePackLanguage {
  return typeof value === 'string' && Object.hasOwn(PACK_LANGUAGE_LINE, value)
}

/**
 * The language a pack exported from this UI language is written in
 * (UI-languages owner call D-5 (b), 2026-11-11): the UI language itself when its registry
 * entry writes evidence packs (`evidencePack`), English otherwise. Production passes the
 * real registry entry (`uiLanguageInfo(lang)`).
 */
export function packLanguageFor(
  info: Pick<UiLanguageInfo, 'code' | 'evidencePack'>
): EvidencePackLanguage {
  return info.evidencePack && isPackLanguage(info.code) ? info.code : 'en'
}

/**
 * The key of the export dialog's pack-language line for this UI language, or null when
 * the pack is written in the UI language itself (there is nothing to point out).
 */
export function packLanguageLineKey(
  info: Pick<UiLanguageInfo, 'code' | 'evidencePack'>
): MessageKey | null {
  const pack = packLanguageFor(info)
  return pack === info.code ? null : PACK_LANGUAGE_LINE[pack]
}
