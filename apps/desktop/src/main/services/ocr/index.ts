// OCR contract (wave-3 plan §11). Turns a page IMAGE (PNG/JPEG bytes) into
// recognized text — fully local: tesseract.js (WASM) with the language files on the
// drive (`ocr/`). The recognizer never fetches anything; the files are vendored at
// drive-build time or installed by the user-confirmed in-app OCR installer (#410,
// `services/ocr-install.ts` — code-pinned hashes, fixed destination).
//
// Recognition ALWAYS runs in the MAIN process via tesseract.js
// Node mode, which consumes image-file Buffers with no canvas and loads its worker
// script + WASM core from the app's own node_modules. Only PDF page RASTERIZATION
// needs a canvas, so only that step runs in a hidden renderer (`rasterizer.ts`);
// photos never touch a renderer at all.
//
// Graceful-fallback rule (the reranker/transcriber pattern): there is NO mock OCR
// engine. When the drive carries no language files the factory returns null — a photo
// import fails per-file with friendly copy and a detected scan shows the notice
// without the "Make searchable" offer. A mock would invent text and silently corrupt
// the corpus.

import type { OcrTurn } from './orientation'

/** One recognized image: the text plus tesseract's 0–100 mean confidence. */
export interface OcrResult {
  text: string
  /** Mean word confidence (0–100) as tesseract reports it, or null when unknown. */
  confidence: number | null
}

export interface OcrRecognizeOptions {
  /** Abort between/before recognitions (a recognition in flight finishes its page). */
  signal?: AbortSignal
  /**
   * Read the image turned this far clockwise first (#538; default 0). Composed with the image's own
   * EXIF orientation, so a photo is always read the way its camera said to show it.
   */
  turn?: OcrTurn
}

/** What orientation detection (Tesseract OSD) found: the clockwise turn that makes the page upright. */
export interface OcrOrientation {
  turn: OcrTurn
  /** OSD's own confidence — informational only; it is often near 0 when the answer is right. */
  confidence: number
}

/**
 * Whether the engine can actually run here (#232). Asset presence decides whether an
 * engine exists (the factory's null rule); this decides whether it is honest to offer:
 *   - `'available'`   — last worker start was healthy (dev builds start here; packaged builds
 *                       reach it when the startup probe passes);
 *   - `'probing'`     — packaged build, probe not settled yet (recognitions still attempt);
 *   - `'unavailable'` — the worker could not start: a gap in this build, or a damaged language
 *                       file on the drive (#1049, #1137). Recognitions are skipped with the
 *                       per-document "could not run in this build" note.
 */
export type OcrAvailability = 'available' | 'probing' | 'unavailable'

/** The contract an OCR backend implements (mirrors `Embedder`/`Transcriber`). */
export interface OcrEngine {
  /** Engine id for diagnostics/metadata (e.g. 'tesseract.js-7.0.0') — never content. */
  readonly id: string
  /** Traineddata languages this engine recognizes with (e.g. ['deu', 'eng']); a start may leave out one that was added by
   *  hand and holds no data (#1137), so read it after a recognition, not before. */
  readonly languages: readonly string[]
  /** Recognize one image (PNG/JPEG file bytes). Reuses one warm worker across calls. */
  recognize(image: Buffer, opts?: OcrRecognizeOptions): Promise<OcrResult>
  /**
   * Which way up the image's text is (#538), or null when the engine cannot tell (no orientation
   * file on the drive, too little text, or detection failed). Optional: an engine without it reads
   * every page as it comes. Never throws for a detection failure — null instead.
   */
  detectOrientation?(image: Buffer, opts?: { signal?: AbortSignal }): Promise<OcrOrientation | null>
  /**
   * Execution state (#232). `ocrAvailable` in the app status, the image parser and the OCR task
   * read this, never mere presence.
   */
  availability(): OcrAvailability
  /**
   * Packaged-mode execution probe (#232): start the worker once, bounded, and settle the
   * availability. Resolves `true` when the engine proved it can run. The startup wiring calls it.
   */
  probe(): Promise<boolean>
  /** Release the backend permanently (terminates the worker). On `will-quit`. */
  stop(): Promise<void>
  /**
   * Non-latching teardown for the workspace lock (BE-5): terminate the warm worker so no decoded
   * page bytes linger across the vault re-encrypt, but let the next recognition lazily respawn
   * (unlike `stop()`, which latches permanently). On `lock`.
   */
  suspend(): Promise<void>
}

/** A page of persisted recognition output (the `documents.ocr_json` content shape). */
export interface OcrPage {
  /** 1-based page number (photos: 1). */
  pageNumber: number
  text: string
  /** The reading's mean confidence (0–100) — absent on recognitions stored before #538. */
  confidence?: number | null
  /** The clockwise turn the page was read at (#538) — absent means 0. */
  turn?: OcrTurn
}

export type { OcrTurn } from './orientation'
export { TesseractOcrEngine, createTesseractOcrEngine } from './tesseract'
export type { TesseractOcrEngineOptions } from './tesseract'
export {
  createSelectedOcrEngine,
  listOcrLanguages,
  ocrAssetsDir
} from './factory'
export type { OcrSelectionDeps } from './factory'
